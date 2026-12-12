<?php
// workflows.php - Automated Workflow API Gateway (CRUD, Engine Runner & Logs)
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/workflow_engine.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$userFullName = $user['full_name'] ?? ($user['first_name'] . ' ' . $user['last_name']);

switch ($method) {
    case 'GET':
        $action = isset($_GET['action']) ? $_GET['action'] : '';

        // 1. GET WORKFLOW EXECUTION AUDIT LOGS
        if ($action === 'logs') {
            try {
                $stmt = $pdo->prepare("
                    SELECT l.*, w.name as workflow_name, ld.name as lead_name
                    FROM lead_workflow_logs l
                    LEFT JOIN lead_workflows w ON l.workflow_id = w.id
                    LEFT JOIN leads ld ON l.lead_id = ld.id
                    WHERE l.tenant_id = ?
                    ORDER BY l.executed_at DESC
                    LIMIT 100
                ");
                $stmt->execute([$tenant_id]);
                echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // 2. GET ACTIVE SALES AGENTS POOL
        if ($action === 'agents') {
            try {
                $stmt = $pdo->prepare("
                    SELECT u.id, u.first_name, u.last_name, u.role, u.email,
                           (SELECT COUNT(*) FROM leads l WHERE l.agent = CONCAT(u.first_name, ' ', u.last_name) AND l.tenant_id = u.tenant_id AND l.is_deleted = 0 AND l.status NOT IN ('Closed-Won', 'Lost')) as active_deals
                    FROM users u
                    WHERE u.tenant_id = ?
                      AND COALESCE(u.is_active, 1) = 1
                      AND u.role IN ('Sales Associate', 'Manager', 'Admin')
                      AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
                    ORDER BY u.first_name ASC
                ");
                $stmt->execute([$tenant_id]);
                echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // 3. GET ALL WORKFLOWS & SUMMARY STATS
        try {
            $stmt = $pdo->prepare("SELECT * FROM lead_workflows WHERE tenant_id = ? ORDER BY id ASC");
            $stmt->execute([$tenant_id]);
            $workflows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Format JSON fields
            foreach ($workflows as &$w) {
                $w['conditions'] = json_decode($w['conditions_json'] ?? '{}', true) ?: [];
                $w['payload'] = json_decode($w['action_payload'] ?? '{}', true) ?: [];
            }

            // Summary metrics
            $totalExecutions = array_sum(array_column($workflows, 'execution_count'));
            $activeCount = count(array_filter($workflows, function($w) { return intval($w['is_active']) === 1; }));

            // Recent execution log count in last 24 hours
            $logCountStmt = $pdo->prepare("SELECT COUNT(*) FROM lead_workflow_logs WHERE tenant_id = ? AND executed_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)");
            $logCountStmt->execute([$tenant_id]);
            $recent24hRuns = intval($logCountStmt->fetchColumn());

            echo json_encode([
                "success" => true,
                "data" => $workflows,
                "stats" => [
                    "total_workflows" => count($workflows),
                    "active_workflows" => $activeCount,
                    "total_executions" => $totalExecutions,
                    "recent_24h_runs" => $recent24hRuns
                ]
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'POST':
        $action = isset($_GET['action']) ? $_GET['action'] : '';
        $data = json_decode(file_get_contents("php://input"), true) ?: [];

        // 1. RUN WORKFLOW ENGINE ON-DEMAND (Phase 1 Inactivity Check + Reminders)
        if ($action === 'run_engine') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            try {
                $tasksCount = executeAutoReminderWorkflows($tenant_id, $pdo, $userFullName);
                echo json_encode([
                    "success" => true,
                    "message" => "Automated Workflow Engine executed: {$tasksCount} follow-up task(s) processed.",
                    "tasks_created" => $tasksCount
                ]);
                exit();
            } catch (\Exception $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Engine execution error: " . $e->getMessage()]);
                exit();
            }
        }

        // 2. CREATE NEW CUSTOM WORKFLOW
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);
        if (empty($data['name']) || empty($data['workflow_type']) || empty($data['trigger_event'])) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Name, workflow type, and trigger event are required."]);
            exit();
        }

        try {
            $name = trim($data['name']);
            $description = trim($data['description'] ?? '');
            $type = trim($data['workflow_type']);
            $trigger = trim($data['trigger_event']);
            $actionType = trim($data['action_type'] ?? 'create_task');
            $conditionsJson = json_encode($data['conditions'] ?? []);
            $payloadJson = json_encode($data['payload'] ?? []);
            $isActive = isset($data['is_active']) ? intval($data['is_active']) : 1;

            $insStmt = $pdo->prepare("
                INSERT INTO lead_workflows (tenant_id, name, description, workflow_type, trigger_event, conditions_json, action_type, action_payload, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insStmt->execute([$tenant_id, $name, $description, $type, $trigger, $conditionsJson, $actionType, $payloadJson, $isActive]);
            $newId = $pdo->lastInsertId();

            echo json_encode(["success" => true, "message" => "Workflow created successfully.", "id" => $newId]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'PUT':
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);
        $data = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = isset($data['id']) ? intval($data['id']) : 0;

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Workflow ID required."]);
            exit();
        }

        try {
            // Check workflow ownership
            $chk = $pdo->prepare("SELECT id FROM lead_workflows WHERE id = ? AND tenant_id = ?");
            $chk->execute([$id, $tenant_id]);
            if (!$chk->fetch()) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Workflow not found."]);
                exit();
            }

            // Quick toggle is_active
            if (isset($data['is_active']) && count($data) <= 2) {
                $up = $pdo->prepare("UPDATE lead_workflows SET is_active = ? WHERE id = ? AND tenant_id = ?");
                $up->execute([intval($data['is_active']), $id, $tenant_id]);
                echo json_encode(["success" => true, "message" => "Workflow status updated."]);
                exit();
            }

            // Full update
            $fields = [];
            $params = [];

            if (isset($data['name'])) { $fields[] = "name = ?"; $params[] = trim($data['name']); }
            if (isset($data['description'])) { $fields[] = "description = ?"; $params[] = trim($data['description']); }
            if (isset($data['conditions'])) { $fields[] = "conditions_json = ?"; $params[] = json_encode($data['conditions']); }
            if (isset($data['payload'])) { $fields[] = "action_payload = ?"; $params[] = json_encode($data['payload']); }
            if (isset($data['is_active'])) { $fields[] = "is_active = ?"; $params[] = intval($data['is_active']); }

            if (!empty($fields)) {
                $params[] = $id;
                $params[] = $tenant_id;
                $sql = "UPDATE lead_workflows SET " . implode(', ', $fields) . " WHERE id = ? AND tenant_id = ?";
                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
            }

            echo json_encode(["success" => true, "message" => "Workflow updated successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'DELETE':
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);
        $id = isset($_GET['id']) ? intval($_GET['id']) : 0;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Workflow ID required."]);
            exit();
        }

        try {
            $del = $pdo->prepare("DELETE FROM lead_workflows WHERE id = ? AND tenant_id = ?");
            $del->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Workflow deleted successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
