<?php
// auto_delegation_api.php - Endpoint for configuring auto-delegation rules & batch delegation
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/delegation_engine.php';

header('Content-Type: application/json');

$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id']))
    ? intval($_GET['tenant_id'])
    : intval($user['tenant_id'] ?? 1);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? trim($_GET['action']) : '';

try {
    switch ($method) {
        case 'GET':
            $settings = getAutoDelegationSettings($pdo, $tenant_id);

            // Fetch active CRM reps in this tenant for selection (exclude HR-only Employees & disabled logins)
            $repStmt = $pdo->prepare("
                SELECT u.id, u.first_name, u.last_name, u.email, u.role 
                FROM users u
                WHERE u.tenant_id = ?
                  AND COALESCE(u.is_active, 1) = 1
                  AND u.role IN ('Sales Associate', 'Manager', 'Admin')
                  AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
                ORDER BY u.role DESC, u.first_name ASC
            ");
            $repStmt->execute([$tenant_id]);
            $rawUsers = $repStmt->fetchAll(PDO::FETCH_ASSOC);

            $allReps = [];
            foreach ($rawUsers as $ru) {
                $ru['id'] = intval($ru['id']);
                $ru['full_name'] = trim($ru['first_name'] . ' ' . $ru['last_name']) ?: $ru['email'];
                $allReps[] = $ru;
            }

            // Fetch statistics
            // 1. Unassigned leads count
            $unassignedStmt = $pdo->prepare("
                SELECT COUNT(*) 
                FROM leads 
                WHERE tenant_id = ? AND is_deleted = 0 
                  AND (agent = 'Unassigned' OR agent IS NULL OR agent = '')
            ");
            $unassignedStmt->execute([$tenant_id]);
            $unassignedCount = intval($unassignedStmt->fetchColumn());

            // 2. Total active leads count
            $totalActiveStmt = $pdo->prepare("
                SELECT COUNT(*) 
                FROM leads 
                WHERE tenant_id = ? AND is_deleted = 0 
                  AND status NOT IN ('Closed-Won', 'Won', 'Lost', 'Closed')
            ");
            $totalActiveStmt->execute([$tenant_id]);
            $totalActiveCount = intval($totalActiveStmt->fetchColumn());

            // 3. Current active load per rep
            $agentLoadMap = getAgentActiveCounts($pdo, $tenant_id);
            $repStats = [];
            foreach ($allReps as $rep) {
                $name = $rep['full_name'];
                $repStats[] = [
                    'id' => $rep['id'],
                    'name' => $name,
                    'role' => $rep['role'],
                    'active_leads' => intval($agentLoadMap[$name] ?? 0)
                ];
            }

            echo json_encode([
                "success" => true,
                "settings" => $settings,
                "all_reps" => $allReps,
                "stats" => [
                    "unassigned_leads" => $unassignedCount,
                    "total_active_leads" => $totalActiveCount,
                    "rep_distribution" => $repStats
                ]
            ]);
            exit;

        case 'POST':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);

            $data = json_decode(file_get_contents('php://input'), true) ?: [];

            // Action: Batch Auto-Delegate
            if ($action === 'batch_delegate' || (!empty($data['action']) && $data['action'] === 'batch_delegate')) {
                $entityType = !empty($data['entity_type']) ? trim($data['entity_type']) : 'lead';
                $trigger = "Manual Batch Triggered by " . trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? ''));
                $batchResult = batchAutoDelegateUnassigned($pdo, $tenant_id, $entityType, $trigger);

                echo json_encode([
                    "success" => true,
                    "message" => "Successfully processed batch auto-delegation.",
                    "data" => $batchResult
                ]);
                exit;
            }

            // Otherwise: Save settings
            $isEnabled = isset($data['is_enabled']) ? ($data['is_enabled'] ? 1 : 0) : 1;
            $algorithm = in_array($data['algorithm'] ?? '', ['round_robin', 'load_balanced', 'territory_based', 'performance_weighted'])
                ? $data['algorithm']
                : 'round_robin';
            $autoLeads = isset($data['auto_delegate_leads']) ? ($data['auto_delegate_leads'] ? 1 : 0) : 1;
            $autoSales = isset($data['auto_delegate_sales']) ? ($data['auto_delegate_sales'] ? 1 : 0) : 1;
            $autoAccept = isset($data['auto_accept']) ? ($data['auto_accept'] ? 1 : 0) : 1;
            $maxActiveCap = max(0, intval($data['max_active_cap'] ?? 0));

            $eligibleAgents = null;
            if (isset($data['eligible_agents']) && is_array($data['eligible_agents'])) {
                $eligibleAgents = !empty($data['eligible_agents']) ? json_encode(array_values(array_map('intval', $data['eligible_agents']))) : null;
            } elseif (isset($data['eligible_agents']) && is_string($data['eligible_agents'])) {
                $eligibleAgents = trim($data['eligible_agents']) ?: null;
            }

            $stmt = $pdo->prepare("
                INSERT INTO auto_delegation_settings 
                (tenant_id, is_enabled, algorithm, auto_delegate_leads, auto_delegate_sales, auto_accept, max_active_cap, eligible_agents)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    is_enabled = VALUES(is_enabled),
                    algorithm = VALUES(algorithm),
                    auto_delegate_leads = VALUES(auto_delegate_leads),
                    auto_delegate_sales = VALUES(auto_delegate_sales),
                    auto_accept = VALUES(auto_accept),
                    max_active_cap = VALUES(max_active_cap),
                    eligible_agents = VALUES(eligible_agents)
            ");
            $stmt->execute([
                $tenant_id,
                $isEnabled,
                $algorithm,
                $autoLeads,
                $autoSales,
                $autoAccept,
                $maxActiveCap,
                $eligibleAgents
            ]);

            $savedSettings = getAutoDelegationSettings($pdo, $tenant_id);

            echo json_encode([
                "success" => true,
                "message" => "Auto-delegation algorithm settings saved successfully.",
                "settings" => $savedSettings
            ]);
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
    exit;
}
