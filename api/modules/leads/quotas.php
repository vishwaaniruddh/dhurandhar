<?php
// quotas.php - Forecasting & Quota Management API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

$user = requireAuth();
$userId = intval($user['id']);
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id'] ?? 1);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? ''));

function parsePeriodDateRange($periodType, $periodLabel) {
    if ($periodType === 'quarterly') {
        // e.g. 2026-Q4
        $parts = explode('-Q', $periodLabel);
        $year = intval($parts[0] ?? date('Y'));
        $q = intval($parts[1] ?? 1);
        switch ($q) {
            case 1:
                return ["{$year}-01-01 00:00:00", "{$year}-03-31 23:59:59"];
            case 2:
                return ["{$year}-04-01 00:00:00", "{$year}-06-30 23:59:59"];
            case 3:
                return ["{$year}-07-01 00:00:00", "{$year}-09-30 23:59:59"];
            case 4:
            default:
                return ["{$year}-10-01 00:00:00", "{$year}-12-31 23:59:59"];
        }
    }

    if ($periodType === 'annual') {
        $year = intval($periodLabel ?: date('Y'));
        return ["{$year}-01-01 00:00:00", "{$year}-12-31 23:59:59"];
    }

    // Default monthly: e.g. '2026-10'
    $mStr = trim($periodLabel);
    if (!preg_match('/^\d{4}-\d{2}$/', $mStr)) {
        $mStr = date('Y-m');
    }
    $startDate = "{$mStr}-01 00:00:00";
    $daysInMonth = date('t', strtotime("{$mStr}-01"));
    $endDate = "{$mStr}-{$daysInMonth} 23:59:59";
    return [$startDate, $endDate];
}

try {
    switch ($method) {
        case 'GET':
            $periodType = isset($_GET['period_type']) ? trim($_GET['period_type']) : 'monthly';
            $periodLabel = isset($_GET['period_label']) ? trim($_GET['period_label']) : ($periodType === 'quarterly' ? date('Y') . '-Q' . ceil(date('n') / 3) : date('Y-m'));
            $filterAgent = isset($_GET['agent_name']) ? trim($_GET['agent_name']) : null;

            if ($isSA) {
                $filterAgent = $userFullName;
            }

            list($startDate, $endDate) = parsePeriodDateRange($periodType, $periodLabel);

            // 1. Fetch Quotas configured for this tenant & period
            $quotaConditions = ["tenant_id = ?", "period_type = ?", "period_label = ?"];
            $quotaParams = [$tenant_id, $periodType, $periodLabel];

            if ($filterAgent) {
                $quotaConditions[] = "agent_name = ?";
                $quotaParams[] = $filterAgent;
            }

            $quotaSql = "SELECT * FROM sales_quotas WHERE " . implode(" AND ", $quotaConditions);
            $qStmt = $pdo->prepare($quotaSql);
            $qStmt->execute($quotaParams);
            $quotas = $qStmt->fetchAll(PDO::FETCH_ASSOC);

            $quotaByAgent = [];
            foreach ($quotas as $q) {
                $quotaByAgent[$q['agent_name']] = [
                    'id' => intval($q['id']),
                    'target_amount' => floatval($q['target_amount']),
                    'target_deals_count' => intval($q['target_deals_count'] ?? 0),
                    'notes' => $q['notes'],
                    'updated_at' => $q['updated_at']
                ];
            }

            // 2. Fetch active CRM sales agents in the system (exclude HR-only Employees & disabled users)
            $agentsStmt = $pdo->prepare("
                SELECT DISTINCT CONCAT(u.first_name, ' ', u.last_name) as name, u.role 
                FROM users u
                WHERE (u.tenant_id = ? OR u.tenant_id IS NULL)
                  AND COALESCE(u.is_active, 1) = 1
                  AND u.role IN ('Sales Associate', 'Manager', 'Admin')
                  AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
                ORDER BY u.first_name ASC
            ");
            $agentsStmt->execute([$tenant_id]);
            $allAgents = $agentsStmt->fetchAll(PDO::FETCH_ASSOC);

            // Also include any agent already in leads or quotas
            $leadAgentsStmt = $pdo->prepare("SELECT DISTINCT agent FROM leads WHERE tenant_id = ? AND is_deleted = 0 AND agent IS NOT NULL AND agent != 'Unassigned'");
            $leadAgentsStmt->execute([$tenant_id]);
            $existingLeadAgents = $leadAgentsStmt->fetchAll(PDO::FETCH_COLUMN);

            $agentNameSet = [];
            foreach ($allAgents as $a) {
                $n = trim($a['name']);
                if ($n) $agentNameSet[$n] = true;
            }
            foreach ($existingLeadAgents as $n) {
                $n = trim($n);
                if ($n) $agentNameSet[$n] = true;
            }
            foreach (array_keys($quotaByAgent) as $n) {
                $n = trim($n);
                if ($n) $agentNameSet[$n] = true;
            }

            // 3. Compute Actual Closed-Won deals in this period
            // In CRM, a deal is Won if status IN ('Closed', 'Won')
            $wonStmt = $pdo->prepare("
                SELECT agent, SUM(value) as total_won, COUNT(*) as deals_won
                FROM leads
                WHERE tenant_id = ? AND is_deleted = 0 
                  AND status IN ('Closed', 'Won')
                  AND created_at BETWEEN ? AND ?
                GROUP BY agent
            ");
            $wonStmt->execute([$tenant_id, $startDate, $endDate]);
            $wonData = [];
            while ($row = $wonStmt->fetch(PDO::FETCH_ASSOC)) {
                $wonData[$row['agent']] = [
                    'total_won' => floatval($row['total_won'] ?? 0),
                    'deals_won' => intval($row['deals_won'] ?? 0)
                ];
            }

            // 4. Compute Active Weighted Pipeline for open deals
            // New = 10%, Contacted = 30%, Qualified = 60%
            $pipeStmt = $pdo->prepare("
                SELECT agent,
                       SUM(CASE 
                            WHEN status = 'New' THEN value * 0.10 
                            WHEN status = 'Contacted' THEN value * 0.30 
                            WHEN status = 'Qualified' THEN value * 0.60 
                            ELSE 0 
                           END) as weighted_val,
                       SUM(value) as unweighted_val,
                       COUNT(*) as open_deals_count
                FROM leads
                WHERE tenant_id = ? AND is_deleted = 0 
                  AND status IN ('New', 'Contacted', 'Qualified')
                GROUP BY agent
            ");
            $pipeStmt->execute([$tenant_id]);
            $pipeData = [];
            while ($row = $pipeStmt->fetch(PDO::FETCH_ASSOC)) {
                $pipeData[$row['agent']] = [
                    'weighted_pipeline' => floatval($row['weighted_val'] ?? 0),
                    'open_pipeline' => floatval($row['unweighted_val'] ?? 0),
                    'open_deals_count' => intval($row['open_deals_count'] ?? 0)
                ];
            }

            // 5. Build Agent Quota Progress List
            $agentList = [];
            $teamTarget = 0;
            $teamWon = 0;
            $teamDealsTarget = 0;
            $teamDealsWon = 0;
            $teamWeightedPipe = 0;

            $activeAgentsToProcess = $filterAgent ? [$filterAgent] : array_keys($agentNameSet);

            foreach ($activeAgentsToProcess as $agent) {
                $qInfo = $quotaByAgent[$agent] ?? [
                    'id' => null,
                    'target_amount' => 0.00,
                    'target_deals_count' => 0,
                    'notes' => null,
                    'updated_at' => null
                ];

                $wonInfo = $wonData[$agent] ?? ['total_won' => 0.00, 'deals_won' => 0];
                $pipeInfo = $pipeData[$agent] ?? ['weighted_pipeline' => 0.00, 'open_pipeline' => 0.00, 'open_deals_count' => 0];

                $targetAmt = floatval($qInfo['target_amount']);
                $wonAmt = floatval($wonInfo['total_won']);
                $weightedAmt = floatval($pipeInfo['weighted_pipeline']);
                $projectedAmt = $wonAmt + $weightedAmt;

                $attainmentPct = $targetAmt > 0 ? round(($wonAmt / $targetAmt) * 100, 1) : 0;
                $projectedPct = $targetAmt > 0 ? round(($projectedAmt / $targetAmt) * 100, 1) : 0;

                // Status classification
                $statusBadge = 'behind';
                if ($attainmentPct >= 100) {
                    $statusBadge = 'exceeded';
                } elseif ($attainmentPct >= 75 || $projectedPct >= 90) {
                    $statusBadge = 'on_track';
                } elseif ($attainmentPct >= 40 || $projectedPct >= 60) {
                    $statusBadge = 'at_risk';
                }

                $agentList[] = [
                    'id' => $qInfo['id'],
                    'agent_name' => $agent,
                    'target_amount' => $targetAmt,
                    'actual_won_amount' => $wonAmt,
                    'attainment_percentage' => $attainmentPct,
                    'weighted_pipeline' => $weightedAmt,
                    'projected_amount' => $projectedAmt,
                    'projected_attainment_percentage' => $projectedPct,
                    'target_deals_count' => intval($qInfo['target_deals_count']),
                    'actual_deals_count' => intval($wonInfo['deals_won']),
                    'open_deals_count' => intval($pipeInfo['open_deals_count']),
                    'status' => $statusBadge,
                    'notes' => $qInfo['notes']
                ];

                $teamTarget += $targetAmt;
                $teamWon += $wonAmt;
                $teamDealsTarget += intval($qInfo['target_deals_count']);
                $teamDealsWon += intval($wonInfo['deals_won']);
                $teamWeightedPipe += $weightedAmt;
            }

            // Sort agents by attainment percentage descending
            usort($agentList, function($a, $b) {
                if ($a['attainment_percentage'] == $b['attainment_percentage']) {
                    return $b['actual_won_amount'] <=> $a['actual_won_amount'];
                }
                return $b['attainment_percentage'] <=> $a['attainment_percentage'];
            });

            $teamAttainment = $teamTarget > 0 ? round(($teamWon / $teamTarget) * 100, 1) : 0;
            $teamProjected = $teamTarget > 0 ? round((($teamWon + $teamWeightedPipe) / $teamTarget) * 100, 1) : 0;

            echo json_encode([
                "success" => true,
                "period" => [
                    "type" => $periodType,
                    "label" => $periodLabel,
                    "start_date" => $startDate,
                    "end_date" => $endDate
                ],
                "summary" => [
                    "team_target" => $teamTarget,
                    "team_won" => $teamWon,
                    "team_gap" => max(0, $teamTarget - $teamWon),
                    "team_attainment_percentage" => $teamAttainment,
                    "team_weighted_pipeline" => $teamWeightedPipe,
                    "team_projected_percentage" => $teamProjected,
                    "team_deals_target" => $teamDealsTarget,
                    "team_deals_won" => $teamDealsWon,
                    "total_agents" => count($agentList),
                    "agents_on_track" => count(array_filter($agentList, fn($a) => in_array($a['status'], ['on_track', 'exceeded'])))
                ],
                "agents" => $agentList
            ]);
            exit;

        case 'POST':
            // Only Admin, Manager, or Superadmin can configure quotas
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);

            $data = json_decode(file_get_contents('php://input'), true) ?: [];

            // Support setting multiple agent quotas at once (Batch)
            if (!empty($data['quotas']) && is_array($data['quotas'])) {
                $periodType = trim($data['period_type'] ?? 'monthly');
                $periodLabel = trim($data['period_label'] ?? date('Y-m'));

                $stmt = $pdo->prepare("
                    INSERT INTO sales_quotas (tenant_id, agent_name, period_type, period_label, target_amount, target_deals_count, notes, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE 
                        target_amount = VALUES(target_amount),
                        target_deals_count = VALUES(target_deals_count),
                        notes = VALUES(notes),
                        updated_at = NOW()
                ");

                $savedCount = 0;
                foreach ($data['quotas'] as $q) {
                    $aName = trim($q['agent_name'] ?? '');
                    if (!$aName) continue;
                    $targetAmt = floatval($q['target_amount'] ?? 0);
                    $targetDeals = intval($q['target_deals_count'] ?? 0);
                    $notes = !empty($q['notes']) ? trim($q['notes']) : null;

                    $stmt->execute([
                        $tenant_id,
                        $aName,
                        $periodType,
                        $periodLabel,
                        $targetAmt,
                        $targetDeals,
                        $notes,
                        $userFullName
                    ]);
                    $savedCount++;
                }

                echo json_encode(["success" => true, "message" => "Updated quotas for {$savedCount} sales representatives.", "saved_count" => $savedCount]);
                exit;
            }

            // Single quota set / update
            $agentName = trim($data['agent_name'] ?? '');
            $periodType = trim($data['period_type'] ?? 'monthly');
            $periodLabel = trim($data['period_label'] ?? date('Y-m'));
            $targetAmt = floatval($data['target_amount'] ?? 0);
            $targetDeals = intval($data['target_deals_count'] ?? 0);
            $notes = !empty($data['notes']) ? trim($data['notes']) : null;

            if (empty($agentName)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Sales agent name is required."]);
                exit;
            }

            $stmt = $pdo->prepare("
                INSERT INTO sales_quotas (tenant_id, agent_name, period_type, period_label, target_amount, target_deals_count, notes, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE 
                    target_amount = VALUES(target_amount),
                    target_deals_count = VALUES(target_deals_count),
                    notes = VALUES(notes),
                    updated_at = NOW()
            ");

            $stmt->execute([
                $tenant_id,
                $agentName,
                $periodType,
                $periodLabel,
                $targetAmt,
                $targetDeals,
                $notes,
                $userFullName
            ]);

            echo json_encode(["success" => true, "message" => "Quota for {$agentName} saved successfully."]);
            exit;

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $quotaId = intval($_GET['id'] ?? 0);
            if (!$quotaId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Quota ID is required."]);
                exit;
            }

            $del = $pdo->prepare("DELETE FROM sales_quotas WHERE id = ? AND tenant_id = ?");
            $del->execute([$quotaId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Quota removed successfully."]);
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Server error: " . $e->getMessage()]);
    exit;
}

