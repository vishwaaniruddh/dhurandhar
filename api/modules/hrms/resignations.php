<?php
// HRMS Resignations & Offboarding API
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
                echo json_encode(["success" => true, "data" => null]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        if (!$employee_id) {
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("SELECT r.*,
            e.first_name, e.last_name, e.emp_code, e.date_of_joining, e.status as employee_status,
            d.name as department_name, des.name as designation_name
            FROM hrms_resignations r
            JOIN hrms_employees e ON r.employee_id = e.id
            LEFT JOIN hrms_departments d ON e.department_id = d.id
            LEFT JOIN hrms_designations des ON e.designation_id = des.id
            WHERE r.employee_id = ? AND r.tenant_id = ?
            ORDER BY r.created_at DESC LIMIT 1");
        $stmt->execute([$employee_id, $tenant_id]);
        $resignation = $stmt->fetch();

        if ($resignation) {
            // Fetch unreturned assets for this employee
            $assetStmt = $pdo->prepare("SELECT aa.id as assignment_id, aa.assigned_date, aa.expected_return_date, aa.ack_status,
                a.id as asset_id, a.asset_code, a.category, a.brand_model, a.serial_number
                FROM hrms_asset_assignments aa
                JOIN hrms_assets a ON aa.asset_id = a.id
                WHERE aa.employee_id = ? AND aa.actual_return_date IS NULL AND aa.tenant_id = ?");
            $assetStmt->execute([$employee_id, $tenant_id]);
            $pending_assets = $assetStmt->fetchAll();
            
            $resignation['pending_assets'] = $pending_assets;
            $resignation['pending_assets_count'] = count($pending_assets);
        }

        echo json_encode(["success" => true, "data" => $resignation ?: null]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true);
        $employee_id = $input['employee_id'] ?? null;

        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to user."]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        $resignation_date = $input['resignation_date'] ?? date('Y-m-d');
        $notice_period_days = intval($input['notice_period_days'] ?? 30);
        $requested_last_date = $input['requested_last_date'] ?? date('Y-m-d', strtotime("+$notice_period_days days", strtotime($resignation_date)));
        $reason = $input['reason'] ?? '';

        if (!$employee_id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        // Check if pending resignation exists
        $check = $pdo->prepare("SELECT id FROM hrms_resignations WHERE employee_id = ? AND status IN ('Pending', 'Approved') AND tenant_id = ?");
        $check->execute([$employee_id, $tenant_id]);
        if ($check->fetch()) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "An active resignation or offboarding process already exists for this employee."]);
            exit;
        }

        $stmt = $pdo->prepare("INSERT INTO hrms_resignations 
            (employee_id, resignation_date, requested_last_date, notice_period_days, reason, status, tenant_id)
            VALUES (?, ?, ?, ?, ?, 'Pending', ?)");
        $stmt->execute([$employee_id, $resignation_date, $requested_last_date, $notice_period_days, $reason, $tenant_id]);
        $res_id = $pdo->lastInsertId();

        echo json_encode(["success" => true, "message" => "Resignation submitted successfully.", "id" => $res_id]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to manage offboarding."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Resignation ID is required."]);
            exit;
        }

        // Fetch current record
        $currStmt = $pdo->prepare("SELECT * FROM hrms_resignations WHERE id = ? AND tenant_id = ?");
        $currStmt->execute([$id, $tenant_id]);
        $current = $currStmt->fetch();

        if (!$current) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Resignation record not found."]);
            exit;
        }

        $status = $input['status'] ?? $current['status'];
        $approved_last_date = array_key_exists('approved_last_date', $input) ? $input['approved_last_date'] : $current['approved_last_date'];
        $it_clearance = isset($input['it_clearance']) ? ($input['it_clearance'] ? 1 : 0) : $current['it_clearance'];
        $finance_clearance = isset($input['finance_clearance']) ? ($input['finance_clearance'] ? 1 : 0) : $current['finance_clearance'];
        $hr_clearance = isset($input['hr_clearance']) ? ($input['hr_clearance'] ? 1 : 0) : $current['hr_clearance'];
        $clearance_notes = array_key_exists('clearance_notes', $input) ? $input['clearance_notes'] : $current['clearance_notes'];
        $exit_interview_notes = array_key_exists('exit_interview_notes', $input) ? $input['exit_interview_notes'] : $current['exit_interview_notes'];
        $override_pending_assets = !empty($input['override_pending_assets']);

        // Offboarding Guard: Check for unreturned assets when completing offboarding
        if ($status === 'Completed' && !$override_pending_assets) {
            $assetCheck = $pdo->prepare("SELECT COUNT(*) as cnt FROM hrms_asset_assignments WHERE employee_id = ? AND actual_return_date IS NULL AND tenant_id = ?");
            $assetCheck->execute([$current['employee_id'], $tenant_id]);
            $pendingCount = $assetCheck->fetch()['cnt'] ?? 0;

            if ($pendingCount > 0) {
                http_response_code(400);
                echo json_encode([
                    "success" => false, 
                    "error" => "Cannot complete offboarding! Employee has $pendingCount unreturned asset(s). Return all assigned IT assets before final clearance.",
                    "pending_assets_count" => $pendingCount
                ]);
                exit;
            }
        }

        $stmt = $pdo->prepare("UPDATE hrms_resignations SET 
            status = ?, approved_last_date = ?, it_clearance = ?, finance_clearance = ?, hr_clearance = ?,
            clearance_notes = ?, exit_interview_notes = ?
            WHERE id = ? AND tenant_id = ?");
        $stmt->execute([
            $status, $approved_last_date, $it_clearance, $finance_clearance, $hr_clearance,
            $clearance_notes, $exit_interview_notes, $id, $tenant_id
        ]);

        // If status completed or all cleared, update employee status to Resigned
        if ($status === 'Completed') {
            $updEmp = $pdo->prepare("UPDATE hrms_employees SET status = 'Resigned' WHERE id = ? AND tenant_id = ?");
            $updEmp->execute([$current['employee_id'], $tenant_id]);
        }

        echo json_encode(["success" => true, "message" => "Offboarding details updated successfully."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
