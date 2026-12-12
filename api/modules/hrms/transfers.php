<?php
// HRMS Employee Transfers API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        $employee_id = $_GET['employee_id'] ?? null;

        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        if (!$employee_id) {
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        $sql = "SELECT t.*,
            fd.name as from_department_name,
            td.name as to_department_name,
            fdes.name as from_designation_name,
            tdes.name as to_designation_name,
            CONCAT(fm.first_name, ' ', fm.last_name) as from_manager_name,
            CONCAT(tm.first_name, ' ', tm.last_name) as to_manager_name
            FROM hrms_employee_transfers t
            LEFT JOIN hrms_departments fd ON t.from_department_id = fd.id
            LEFT JOIN hrms_departments td ON t.to_department_id = td.id
            LEFT JOIN hrms_designations fdes ON t.from_designation_id = fdes.id
            LEFT JOIN hrms_designations tdes ON t.to_designation_id = tdes.id
            LEFT JOIN hrms_employees fm ON t.from_manager_id = fm.id
            LEFT JOIN hrms_employees tm ON t.to_manager_id = tm.id
            WHERE t.employee_id = ? AND t.tenant_id = ?
            ORDER BY t.transfer_date DESC, t.created_at DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute([$employee_id, $tenant_id]);
        echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        break;

    case 'POST':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to execute employee transfers."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $employee_id = $input['employee_id'] ?? null;
        $to_department_id = !empty($input['to_department_id']) ? $input['to_department_id'] : null;
        $to_designation_id = !empty($input['to_designation_id']) ? $input['to_designation_id'] : null;
        $to_manager_id = !empty($input['to_manager_id']) ? $input['to_manager_id'] : null;
        $transfer_date = $input['transfer_date'] ?? date('Y-m-d');
        $reason = $input['reason'] ?? '';

        if (!$employee_id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        // Fetch current employee data
        $empStmt = $pdo->prepare("SELECT department_id, designation_id, reporting_manager_id FROM hrms_employees WHERE id = ? AND tenant_id = ?");
        $empStmt->execute([$employee_id, $tenant_id]);
        $emp = $empStmt->fetch();

        if (!$emp) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found."]);
            exit;
        }

        $from_department_id = $emp['department_id'];
        $from_designation_id = $emp['designation_id'];
        $from_manager_id = $emp['reporting_manager_id'];

        // If a field is not provided, retain current
        if ($to_department_id === null) $to_department_id = $from_department_id;
        if ($to_designation_id === null) $to_designation_id = $from_designation_id;
        if ($to_manager_id === null) $to_manager_id = $from_manager_id;

        $pdo->beginTransaction();
        try {
            // Log transfer
            $tStmt = $pdo->prepare("INSERT INTO hrms_employee_transfers 
                (employee_id, from_department_id, to_department_id, from_designation_id, to_designation_id, from_manager_id, to_manager_id, transfer_date, reason, status, tenant_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?)");
            $tStmt->execute([
                $employee_id, $from_department_id, $to_department_id, $from_designation_id, $to_designation_id, $from_manager_id, $to_manager_id, $transfer_date, $reason, $tenant_id
            ]);
            $transfer_id = $pdo->lastInsertId();

            // Update employee
            $upd = $pdo->prepare("UPDATE hrms_employees SET department_id = ?, designation_id = ?, reporting_manager_id = ? WHERE id = ? AND tenant_id = ?");
            $upd->execute([$to_department_id, $to_designation_id, $to_manager_id, $employee_id, $tenant_id]);

            $pdo->commit();
            echo json_encode(["success" => true, "message" => "Employee transferred successfully.", "id" => $transfer_id]);
        } catch (Exception $e) {
            $pdo->rollBack();
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
