<?php
// HRMS Onboarding Checklists API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

function seedDefaultOnboardingTasks($pdo, $employee_id, $tenant_id) {
    $defaults = [
        ['Personal & Emergency Contact Verification', 'General'],
        ['Bank Account & PAN Information Submission', 'Finance'],
        ['Upload Identity & Address Proof (Aadhaar / Passport)', 'Documents'],
        ['Upload Educational & Experience Certificates', 'Documents'],
        ['Sign & Return Offer / Appointment Letter', 'HR'],
        ['IT Workstation, Work Email & Software Setup', 'IT'],
        ['Company Policy Orientation & Team Introduction', 'Orientation']
    ];

    $stmt = $pdo->prepare("INSERT INTO hrms_onboarding_checklists (employee_id, task_name, category, is_completed, tenant_id) VALUES (?, ?, ?, 0, ?)");
    foreach ($defaults as $d) {
        $stmt->execute([$employee_id, $d[0], $d[1], $tenant_id]);
    }
}

switch ($method) {
    case 'GET':
        $employee_id = $_GET['employee_id'] ?? null;

        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => ["tasks" => [], "progress" => 0]]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        if (!$employee_id) {
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        // Check if employee has tasks, if not, seed defaults
        $chk = $pdo->prepare("SELECT COUNT(*) as cnt FROM hrms_onboarding_checklists WHERE employee_id = ? AND tenant_id = ?");
        $chk->execute([$employee_id, $tenant_id]);
        if ($chk->fetch()['cnt'] == 0) {
            seedDefaultOnboardingTasks($pdo, $employee_id, $tenant_id);
        }

        $stmt = $pdo->prepare("SELECT * FROM hrms_onboarding_checklists WHERE employee_id = ? AND tenant_id = ? ORDER BY id ASC");
        $stmt->execute([$employee_id, $tenant_id]);
        $tasks = $stmt->fetchAll();

        $total = count($tasks);
        $completed = 0;
        foreach ($tasks as $t) {
            if ($t['is_completed']) $completed++;
        }
        $progress = $total > 0 ? round(($completed / $total) * 100) : 0;

        echo json_encode([
            "success" => true,
            "data" => [
                "tasks" => $tasks,
                "total" => $total,
                "completed" => $completed,
                "progress" => $progress
            ]
        ]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to modify onboarding tasks."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;
        $is_completed = isset($input['is_completed']) ? ($input['is_completed'] ? 1 : 0) : null;

        if (!$id || $is_completed === null) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Task ID and completion status are required."]);
            exit;
        }

        $completed_at = $is_completed ? date('Y-m-d H:i:s') : null;
        $completed_by = $user_context['user_id'] ?? null;

        $stmt = $pdo->prepare("UPDATE hrms_onboarding_checklists SET is_completed = ?, completed_at = ?, completed_by = ? WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$is_completed, $completed_at, $completed_by, $id, $tenant_id]);

        echo json_encode(["success" => true, "message" => "Onboarding task updated."]);
        break;

    case 'POST':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $employee_id = $input['employee_id'] ?? null;
        $task_name = trim($input['task_name'] ?? '');
        $category = $input['category'] ?? 'General';

        if (!$employee_id || empty($task_name)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID and task name are required."]);
            exit;
        }

        $stmt = $pdo->prepare("INSERT INTO hrms_onboarding_checklists (employee_id, task_name, category, is_completed, tenant_id) VALUES (?, ?, ?, 0, ?)");
        $stmt->execute([$employee_id, $task_name, $category, $tenant_id]);

        echo json_encode(["success" => true, "message" => "Custom onboarding task added.", "id" => $pdo->lastInsertId()]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
