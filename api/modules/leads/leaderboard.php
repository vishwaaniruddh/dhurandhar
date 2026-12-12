<?php
// leaderboard.php - Sales Associates Leaderboard & Performance Hub API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$user = requireAuth();
$userId = intval($user['id']);
$userRole = $user['role'] ?? 'Sales Associate';

$tenant_id = ($userRole === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id'] ?? 1);

try {
    if ($method !== 'GET') {
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        exit;
    }

    $timePeriod = isset($_GET['period']) ? strtolower(trim($_GET['period'])) : 'this_month'; // 'this_month' | 'this_quarter' | 'this_year' | 'all_time'
    $sortBy = isset($_GET['sort_by']) ? strtolower(trim($_GET['sort_by'])) : 'revenue'; // 'revenue' | 'win_rate' | 'deals_won' | 'quota_pct' | 'activities'

    // Compute date boundary based on period
    $dateCondition = "";
    $dateParams = [];

    switch ($timePeriod) {
        case 'this_month':
            $startOfMonth = date('Y-m-01 00:00:00');
            $dateCondition = "AND created_at >= ?";
            $dateParams = [$startOfMonth];
            $quotaPeriodType = 'monthly';
            $quotaPeriodLabel = date('Y-m');
            break;

        case 'this_quarter':
            $currentQuarter = ceil(date('n') / 3);
            $year = date('Y');
            $qStartMonth = sprintf('%02d', ($currentQuarter - 1) * 3 + 1);
            $startOfQuarter = "{$year}-{$qStartMonth}-01 00:00:00";
            $dateCondition = "AND created_at >= ?";
            $dateParams = [$startOfQuarter];
            $quotaPeriodType = 'quarterly';
            $quotaPeriodLabel = "{$year}-Q{$currentQuarter}";
            break;

        case 'this_year':
            $startOfYear = date('Y-01-01 00:00:00');
            $dateCondition = "AND created_at >= ?";
            $dateParams = [$startOfYear];
            $quotaPeriodType = 'annual';
            $quotaPeriodLabel = date('Y');
            break;

        case 'all_time':
        default:
            $dateCondition = "";
            $dateParams = [];
            $quotaPeriodType = 'monthly';
            $quotaPeriodLabel = date('Y-m');
            break;
    }

    // 1. Fetch active CRM team members for this tenant (exclude HR-only Employees & disabled users)
    $usersStmt = $pdo->prepare("
        SELECT u.id, u.first_name, u.last_name, u.email, u.role 
        FROM users u
        WHERE (u.tenant_id = ? OR u.tenant_id IS NULL)
          AND COALESCE(u.is_active, 1) = 1
          AND u.role IN ('Sales Associate', 'Manager', 'Admin')
          AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
        ORDER BY u.first_name ASC
    ");
    $usersStmt->execute([$tenant_id]);
    $teamUsers = $usersStmt->fetchAll(PDO::FETCH_ASSOC);

    // Also include any agent explicitly named in leads
    $leadAgentsStmt = $pdo->prepare("
        SELECT DISTINCT agent 
        FROM leads 
        WHERE tenant_id = ? AND is_deleted = 0 AND agent IS NOT NULL AND agent != '' AND agent != 'Unassigned'
    ");
    $leadAgentsStmt->execute([$tenant_id]);
    $leadAgents = $leadAgentsStmt->fetchAll(PDO::FETCH_COLUMN);

    // Map of reps
    $repsMap = [];
    foreach ($teamUsers as $u) {
        $name = trim(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? ''));
        if (empty($name)) $name = $u['email'];
        $repsMap[$name] = [
            'user_id' => intval($u['id']),
            'name' => $name,
            'role' => $u['role'],
            'email' => $u['email']
        ];
    }

    foreach ($leadAgents as $ag) {
        $ag = trim($ag);
        if ($ag && !isset($repsMap[$ag])) {
            $repsMap[$ag] = [
                'user_id' => null,
                'name' => $ag,
                'role' => 'Sales Associate',
                'email' => ''
            ];
        }
    }

    // 2. Fetch Quotas for current period
    $qStmt = $pdo->prepare("
        SELECT agent_name, target_amount, target_deals_count 
        FROM sales_quotas 
        WHERE tenant_id = ? AND period_type = ? AND period_label = ?
    ");
    $qStmt->execute([$tenant_id, $quotaPeriodType, $quotaPeriodLabel]);
    $quotas = $qStmt->fetchAll(PDO::FETCH_ASSOC);
    $quotaMap = [];
    foreach ($quotas as $q) {
        $quotaMap[$q['agent_name']] = [
            'target_amount' => floatval($q['target_amount']),
            'target_deals' => intval($q['target_deals_count'] ?? 0)
        ];
    }

    // 3. Aggregate Leads Data per Rep
    $leadSql = "
        SELECT 
            agent,
            COUNT(*) as total_leads,
            SUM(CASE WHEN status IN ('Closed', 'Won') THEN 1 ELSE 0 END) as deals_won,
            SUM(CASE WHEN status IN ('Closed', 'Won') THEN value ELSE 0 END) as won_revenue,
            SUM(CASE WHEN status = 'Lost' THEN 1 ELSE 0 END) as deals_lost,
            SUM(CASE WHEN status = 'Lost' THEN value ELSE 0 END) as lost_revenue,
            SUM(CASE WHEN status IN ('New', 'Contacted', 'Qualified') THEN 1 ELSE 0 END) as open_deals_count,
            SUM(CASE WHEN status IN ('New', 'Contacted', 'Qualified') THEN value ELSE 0 END) as pipeline_value
        FROM leads
        WHERE tenant_id = ? AND is_deleted = 0 AND agent IS NOT NULL AND agent != 'Unassigned'
        {$dateCondition}
        GROUP BY agent
    ";
    $lParams = array_merge([$tenant_id], $dateParams);
    $lStmt = $pdo->prepare($leadSql);
    $lStmt->execute($lParams);
    $leadStats = $lStmt->fetchAll(PDO::FETCH_ASSOC);

    $leadStatsMap = [];
    foreach ($leadStats as $ls) {
        $leadStatsMap[$ls['agent']] = $ls;
    }

    // 4. Activity Volume per Rep (Calls, Meetings, Emails, Notes)
    $actSql = "
        SELECT agent_name, COUNT(*) as activity_count
        FROM lead_activities
        WHERE tenant_id = ? AND agent_name IS NOT NULL
        {$dateCondition}
        GROUP BY agent_name
    ";
    $aParams = array_merge([$tenant_id], $dateParams);
    $aStmt = $pdo->prepare($actSql);
    $aStmt->execute($aParams);
    $actStats = $aStmt->fetchAll(PDO::FETCH_ASSOC);

    $actStatsMap = [];
    foreach ($actStats as $as) {
        $actStatsMap[$as['agent_name']] = intval($as['activity_count']);
    }

    // 5. Recent Won Deals per Rep (top 3)
    $recentWonStmt = $pdo->prepare("
        SELECT id, name, value, status, agent, created_at
        FROM leads
        WHERE tenant_id = ? AND is_deleted = 0 
          AND status IN ('Closed', 'Won')
          AND agent IS NOT NULL AND agent != 'Unassigned'
        ORDER BY id DESC
        LIMIT 25
    ");
    $recentWonStmt->execute([$tenant_id]);
    $allRecentWins = $recentWonStmt->fetchAll(PDO::FETCH_ASSOC);

    $recentWinsByAgent = [];
    foreach ($allRecentWins as $rw) {
        $ag = $rw['agent'];
        if (!isset($recentWinsByAgent[$ag])) {
            $recentWinsByAgent[$ag] = [];
        }
        if (count($recentWinsByAgent[$ag]) < 3) {
            $recentWinsByAgent[$ag][] = [
                'id' => intval($rw['id']),
                'name' => $rw['name'],
                'value' => floatval($rw['value']),
                'date' => $rw['created_at']
            ];
        }
    }

    // 6. Build final leaderboard rows
    $leaderboard = [];
    $teamTotalWon = 0;
    $teamTotalDealsWon = 0;
    $teamTotalDealsLost = 0;
    $teamTotalPipeline = 0;
    $teamTotalActivities = 0;

    foreach ($repsMap as $repName => $repInfo) {
        $stats = $leadStatsMap[$repName] ?? [];
        $wonRevenue = floatval($stats['won_revenue'] ?? 0);
        $dealsWon = intval($stats['deals_won'] ?? 0);
        $dealsLost = intval($stats['deals_lost'] ?? 0);
        $openDealsCount = intval($stats['open_deals_count'] ?? 0);
        $pipelineValue = floatval($stats['pipeline_value'] ?? 0);
        $activities = $actStatsMap[$repName] ?? 0;

        $closedDeals = $dealsWon + $dealsLost;
        $winRate = $closedDeals > 0 ? round(($dealsWon / $closedDeals) * 100, 1) : 0;
        $avgDealSize = $dealsWon > 0 ? round($wonRevenue / $dealsWon, 2) : 0;

        $targetAmount = $quotaMap[$repName]['target_amount'] ?? 0;
        $quotaAttainmentPct = $targetAmount > 0 ? round(($wonRevenue / $targetAmount) * 100, 1) : null;

        $teamTotalWon += $wonRevenue;
        $teamTotalDealsWon += $dealsWon;
        $teamTotalDealsLost += $dealsLost;
        $teamTotalPipeline += $pipelineValue;
        $teamTotalActivities += $activities;

        $leaderboard[] = [
            'user_id' => $repInfo['user_id'],
            'name' => $repName,
            'role' => $repInfo['role'],
            'email' => $repInfo['email'],
            'won_revenue' => $wonRevenue,
            'deals_won' => $dealsWon,
            'deals_lost' => $dealsLost,
            'closed_deals' => $closedDeals,
            'win_rate' => $winRate,
            'avg_deal_size' => $avgDealSize,
            'open_deals_count' => $openDealsCount,
            'pipeline_value' => $pipelineValue,
            'quota_target' => $targetAmount,
            'quota_attainment_pct' => $quotaAttainmentPct,
            'activities' => $activities,
            'recent_wins' => $recentWinsByAgent[$repName] ?? []
        ];
    }

    // 7. Sort Leaderboard
    usort($leaderboard, function($a, $b) use ($sortBy) {
        switch ($sortBy) {
            case 'win_rate':
                return $b['win_rate'] <=> $a['win_rate'];
            case 'deals_won':
                return $b['deals_won'] <=> $a['deals_won'];
            case 'quota_pct':
                return ($b['quota_attainment_pct'] ?? 0) <=> ($a['quota_attainment_pct'] ?? 0);
            case 'activities':
                return $b['activities'] <=> $a['activities'];
            case 'revenue':
            default:
                return $b['won_revenue'] <=> $a['won_revenue'];
        }
    });

    // Assign ranking position
    $rank = 1;
    foreach ($leaderboard as &$row) {
        $row['rank'] = $rank++;
    }
    unset($row);

    // Team Summary
    $teamClosed = $teamTotalDealsWon + $teamTotalDealsLost;
    $teamWinRate = $teamClosed > 0 ? round(($teamTotalDealsWon / $teamClosed) * 100, 1) : 0;
    $topPerformer = !empty($leaderboard) ? $leaderboard[0] : null;

    echo json_encode([
        "success" => true,
        "period" => $timePeriod,
        "sort_by" => $sortBy,
        "summary" => [
            "total_team_revenue" => $teamTotalWon,
            "total_deals_won" => $teamTotalDealsWon,
            "total_deals_lost" => $teamTotalDealsLost,
            "team_win_rate" => $teamWinRate,
            "total_pipeline_value" => $teamTotalPipeline,
            "total_activities" => $teamTotalActivities,
            "total_sales_reps" => count($leaderboard),
            "top_performer" => $topPerformer ? [
                "name" => $topPerformer['name'],
                "won_revenue" => $topPerformer['won_revenue'],
                "deals_won" => $topPerformer['deals_won']
            ] : null
        ],
        "leaderboard" => $leaderboard
    ]);
    exit;

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Server error: " . $e->getMessage()]);
    exit;
}

