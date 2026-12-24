<?php
// tasks.php - Secure Task Management with RBAC and Full CRUD (including DELETE)
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/../../core/crm_team_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

switch ($method) {
    case 'GET':
        // Retrieve tasks for this tenant.
        // If Sales Associate, restrict to their tasks. If Admin/Manager, allow optional ?agent_name filter.
        $agent_name = isset($_GET['agent_name']) ? trim($_GET['agent_name']) : null;
        $teamScope = getCrmTeamAccessScope($pdo, $tenant_id, $user);
        try {
            if ($isSA) {
                $visNames = $teamScope['visible_names'];
                if ($agent_name && in_array(strtolower($agent_name), array_map('strtolower', $visNames), true)) {
                    $stmt = $pdo->prepare("
                        SELECT t.*, l.name as lead_name, l.status as lead_status, l.value as deal_value
                        FROM tasks t
                        LEFT JOIN leads l ON t.lead_id = l.id
                        WHERE t.tenant_id = ? AND t.agent_name = ?
                        ORDER BY t.due_date ASC, t.created_at DESC
                    ");
                    $stmt->execute([$tenant_id, $agent_name]);
                } else {
                    $ph = implode(',', array_fill(0, count($visNames), '?'));
                    $stmt = $pdo->prepare("
                        SELECT t.*, l.name as lead_name, l.status as lead_status, l.value as deal_value
                        FROM tasks t
                        LEFT JOIN leads l ON t.lead_id = l.id
                        WHERE t.tenant_id = ? AND (t.agent_name IN ($ph) OR t.agent_name = ?)
                        ORDER BY t.due_date ASC, t.created_at DESC
                    ");
                    $stmt->execute(array_merge([$tenant_id], $visNames, [$user['first_name']]));
                }
            } elseif (!empty($agent_name)) {
                $stmt = $pdo->prepare("
                    SELECT t.*, l.name as lead_name, l.status as lead_status, l.value as deal_value
                    FROM tasks t 
                    LEFT JOIN leads l ON t.lead_id = l.id 
                    WHERE t.tenant_id = ? AND (t.agent_name = ? OR t.agent_name = ?)
                    ORDER BY t.due_date ASC, t.created_at DESC
                ");
                $stmt->execute([$tenant_id, $agent_name, $user['first_name']]);
            } else {
                $stmt = $pdo->prepare("
                    SELECT t.*, l.name as lead_name, l.status as lead_status, l.value as deal_value
                    FROM tasks t 
                    LEFT JOIN leads l ON t.lead_id = l.id 
                    WHERE t.tenant_id = ? 
                    ORDER BY t.due_date ASC, t.created_at DESC
                ");
                $stmt->execute([$tenant_id]);
            }
            $tasks = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $tasks]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to retrieve tasks: " . $e->getMessage()]);
        }
        break;

    case 'POST':
        // Create a new task
        $data = json_decode(file_get_contents("php://input"), true);
        if (!empty($data['title']) && !empty($data['due_date'])) {
            try {
                $lead_id = isset($data['lead_id']) && $data['lead_id'] !== '' ? intval($data['lead_id']) : null;
                $status = isset($data['status']) ? trim($data['status']) : 'Pending';

                // SA assigns tasks to themselves
                if ($isSA) {
                    $agent_name = $userFullName;
                } else {
                    $agent_name = !empty($data['agent_name']) ? trim($data['agent_name']) : $userFullName;
                }

                // If lead_id is provided, verify it belongs to this tenant
                if ($lead_id !== null) {
                    $chkLead = $pdo->prepare("SELECT id FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                    $chkLead->execute([$lead_id, $tenant_id]);
                    if (!$chkLead->fetch()) {
                        http_response_code(400);
                        echo json_encode(["success" => false, "error" => "Linked lead does not exist in this workspace."]);
                        exit();
                    }
                }

                $stmt = $pdo->prepare("INSERT INTO tasks (lead_id, agent_name, title, due_date, status, tenant_id) VALUES (?, ?, ?, ?, ?, ?)");
                $stmt->execute([
                    $lead_id,
                    $agent_name,
                    trim($data['title']),
                    trim($data['due_date']),
                    $status,
                    $tenant_id
                ]);
                $id = $pdo->lastInsertId();

                // In-App Notification: Notify assigned agent if assigned by someone else
                if ($agent_name !== $userFullName) {
                    $targetUid = findUserIdByAgentName($pdo, $tenant_id, $agent_name);
                    if ($targetUid) {
                        emitInAppNotification(
                            $pdo,
                            $tenant_id,
                            $targetUid,
                            'task_assigned',
                            'New Task: ' . trim($data['title']),
                            "{$userFullName} assigned task '" . trim($data['title']) . "' due on " . trim($data['due_date']) . ".",
                            "/feature/leads/tasks",
                            'task',
                            $id
                        );
                    }
                }

                http_response_code(201);
                echo json_encode(["success" => true, "message" => "Task created successfully", "id" => $id]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to create task: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Task title and due date are required."]);
        }
        break;

    case 'PUT':
        // Update task (status, title, due_date)
        $data = json_decode(file_get_contents("php://input"), true);
        if (isset($data['id'])) {
            $taskId = intval($data['id']);
            try {
                // Verify task exists and belongs to tenant
                $chk = $pdo->prepare("SELECT agent_name FROM tasks WHERE id = ? AND tenant_id = ?");
                $chk->execute([$taskId, $tenant_id]);
                $existing = $chk->fetch(PDO::FETCH_ASSOC);

                if (!$existing) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Task not found."]);
                    exit();
                }

                // SAs can only update their own tasks
                if ($isSA && $existing['agent_name'] !== $userFullName && $existing['agent_name'] !== $user['first_name']) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "You can only update tasks assigned to you."]);
                    exit();
                }

                $fields = [];
                $params = [];
                
                if (isset($data['status'])) {
                    $fields[] = "`status` = ?";
                    $params[] = trim($data['status']);
                }
                if (isset($data['title'])) {
                    $fields[] = "`title` = ?";
                    $params[] = trim($data['title']);
                }
                if (isset($data['due_date'])) {
                    $fields[] = "`due_date` = ?";
                    $params[] = trim($data['due_date']);
                }

                if (count($fields) > 0) {
                    $params[] = $taskId;
                    $params[] = $tenant_id;
                    $sql = "UPDATE tasks SET " . implode(", ", $fields) . " WHERE id = ? AND tenant_id = ?";
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute($params);
                    echo json_encode(["success" => true, "message" => "Task updated successfully"]);
                } else {
                    echo json_encode(["success" => false, "error" => "No fields to update"]);
                }
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to update task: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing task ID"]);
        }
        break;

    case 'DELETE':
        // Delete task with tenant isolation & RBAC
        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if (!$id) {
            $data = json_decode(file_get_contents("php://input"), true);
            $id = isset($data['id']) ? intval($data['id']) : null;
        }

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing task ID for deletion."]);
            exit();
        }

        try {
            // Check ownership
            $chk = $pdo->prepare("SELECT agent_name FROM tasks WHERE id = ? AND tenant_id = ?");
            $chk->execute([$id, $tenant_id]);
            $existing = $chk->fetch(PDO::FETCH_ASSOC);

            if (!$existing) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Task not found."]);
                exit();
            }

            // SAs can only delete their own tasks
            if ($isSA && $existing['agent_name'] !== $userFullName && $existing['agent_name'] !== $user['first_name']) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "You do not have permission to delete this task."]);
                exit();
            }

            $stmt = $pdo->prepare("DELETE FROM tasks WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Task deleted successfully"]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to delete task: " . $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
