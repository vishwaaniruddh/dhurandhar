<?php
// territories.php - Sales Territory / Region Management & Reporting API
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

try {
    switch ($method) {
        case 'GET':
            // Action: Territory-based Reporting & Analytics
            if ($action === 'report') {
                // 1. Fetch performance metrics aggregated by territory
                $repStmt = $pdo->prepare("
                    SELECT 
                        COALESCE(territory, 'Unassigned Territory') as territory_name,
                        COUNT(*) as total_leads,
                        SUM(CASE WHEN status IN ('New', 'Contacted', 'Qualified') THEN 1 ELSE 0 END) as open_deals_count,
                        SUM(CASE WHEN status IN ('New', 'Contacted', 'Qualified') THEN value ELSE 0 END) as open_pipeline_value,
                        SUM(CASE WHEN status IN ('Closed', 'Won') THEN 1 ELSE 0 END) as won_deals_count,
                        SUM(CASE WHEN status IN ('Closed', 'Won') THEN value ELSE 0 END) as won_revenue,
                        SUM(CASE WHEN status IN ('Lost') THEN 1 ELSE 0 END) as lost_deals_count,
                        AVG(value) as avg_deal_size
                    FROM leads
                    WHERE tenant_id = ? AND is_deleted = 0
                    GROUP BY territory_name
                    ORDER BY won_revenue DESC, total_leads DESC
                ");
                $repStmt->execute([$tenant_id]);
                $territoryStats = $repStmt->fetchAll(PDO::FETCH_ASSOC);

                // Fetch configured territories to pair with assigned agents
                $tConfigStmt = $pdo->prepare("SELECT name, code, assigned_agent FROM territories WHERE tenant_id = ?");
                $tConfigStmt->execute([$tenant_id]);
                $configs = $tConfigStmt->fetchAll(PDO::FETCH_ASSOC);
                $configMap = [];
                foreach ($configs as $c) {
                    $configMap[$c['name']] = $c;
                }

                $formattedReport = [];
                $totalRevenue = 0;
                $totalWonDeals = 0;
                $totalClosedAttempts = 0;

                foreach ($territoryStats as $ts) {
                    $name = $ts['territory_name'];
                    $won = floatval($ts['won_revenue'] ?? 0);
                    $wonCount = intval($ts['won_deals_count'] ?? 0);
                    $lostCount = intval($ts['lost_deals_count'] ?? 0);
                    $closedAttempts = $wonCount + $lostCount;
                    $winRate = $closedAttempts > 0 ? round(($wonCount / $closedAttempts) * 100, 1) : 0;

                    $totalRevenue += $won;
                    $totalWonDeals += $wonCount;
                    $totalClosedAttempts += $closedAttempts;

                    $formattedReport[] = [
                        'territory_name' => $name,
                        'code' => $configMap[$name]['code'] ?? '',
                        'assigned_agent' => $configMap[$name]['assigned_agent'] ?? 'Unassigned',
                        'total_leads' => intval($ts['total_leads']),
                        'open_deals_count' => intval($ts['open_deals_count']),
                        'open_pipeline_value' => floatval($ts['open_pipeline_value']),
                        'won_deals_count' => $wonCount,
                        'won_revenue' => $won,
                        'lost_deals_count' => $lostCount,
                        'win_rate' => $winRate,
                        'avg_deal_size' => round(floatval($ts['avg_deal_size'] ?? 0), 2)
                    ];
                }

                $overallWinRate = $totalClosedAttempts > 0 ? round(($totalWonDeals / $totalClosedAttempts) * 100, 1) : 0;

                echo json_encode([
                    "success" => true,
                    "summary" => [
                        "total_territories" => count($formattedReport),
                        "total_revenue" => $totalRevenue,
                        "total_won_deals" => $totalWonDeals,
                        "overall_win_rate" => $overallWinRate
                    ],
                    "report" => $formattedReport
                ]);
                exit;
            }

            // Default GET: List all territories configured for this tenant
            $stmt = $pdo->prepare("
                SELECT t.*,
                       COUNT(l.id) as total_leads,
                       SUM(CASE WHEN l.status IN ('New', 'Contacted', 'Qualified') THEN l.value ELSE 0 END) as active_pipeline_value,
                       SUM(CASE WHEN l.status IN ('Closed', 'Won') THEN l.value ELSE 0 END) as won_revenue
                FROM territories t
                LEFT JOIN leads l ON l.territory = t.name AND l.tenant_id = t.tenant_id AND l.is_deleted = 0
                WHERE t.tenant_id = ?
                GROUP BY t.id
                ORDER BY t.name ASC
            ");
            $stmt->execute([$tenant_id]);
            $territories = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($territories as &$t) {
                $t['id'] = intval($t['id']);
                $t['is_active'] = (bool)$t['is_active'];
                $t['total_leads'] = intval($t['total_leads']);
                $t['active_pipeline_value'] = floatval($t['active_pipeline_value'] ?? 0);
                $t['won_revenue'] = floatval($t['won_revenue'] ?? 0);
            }
            unset($t);

            echo json_encode([
                "success" => true,
                "data" => $territories,
                "total" => count($territories)
            ]);
            exit;

        case 'POST':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);

            $data = json_decode(file_get_contents('php://input'), true) ?: [];
            $territoryId = !empty($data['id']) ? intval($data['id']) : (!empty($_GET['id']) ? intval($_GET['id']) : 0);

            $name = trim($data['name'] ?? '');
            $code = !empty($data['code']) ? trim($data['code']) : null;
            $assignedAgent = !empty($data['assigned_agent']) ? trim($data['assigned_agent']) : null;
            $backupAgent = !empty($data['backup_agent']) ? trim($data['backup_agent']) : null;
            $countryCodes = !empty($data['country_codes']) ? trim($data['country_codes']) : null;
            $keywords = !empty($data['state_or_city_keywords']) ? trim($data['state_or_city_keywords']) : null;
            $description = !empty($data['description']) ? trim($data['description']) : null;
            $isActive = isset($data['is_active']) ? ($data['is_active'] ? 1 : 0) : 1;

            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Territory name is required."]);
                exit;
            }

            if ($territoryId > 0) {
                // Update territory
                $stmt = $pdo->prepare("
                    UPDATE territories 
                    SET name = ?, code = ?, assigned_agent = ?, backup_agent = ?, country_codes = ?, state_or_city_keywords = ?, description = ?, is_active = ?, updated_at = NOW()
                    WHERE id = ? AND tenant_id = ?
                ");
                $stmt->execute([$name, $code, $assignedAgent, $backupAgent, $countryCodes, $keywords, $description, $isActive, $territoryId, $tenant_id]);

                echo json_encode(["success" => true, "message" => "Territory '{$name}' updated successfully."]);
                exit;
            } else {
                // Insert territory
                $stmt = $pdo->prepare("
                    INSERT INTO territories (tenant_id, name, code, assigned_agent, backup_agent, country_codes, state_or_city_keywords, description, is_active)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([$tenant_id, $name, $code, $assignedAgent, $backupAgent, $countryCodes, $keywords, $description, $isActive]);
                $newId = $pdo->lastInsertId();

                http_response_code(201);
                echo json_encode(["success" => true, "message" => "Territory '{$name}' created successfully.", "id" => $newId]);
                exit;
            }

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);

            $territoryId = intval($_GET['id'] ?? 0);
            if (!$territoryId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Territory ID is required."]);
                exit;
            }

            $del = $pdo->prepare("DELETE FROM territories WHERE id = ? AND tenant_id = ?");
            $del->execute([$territoryId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Territory removed successfully."]);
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

