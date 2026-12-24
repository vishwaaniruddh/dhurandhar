<?php
// HRMS Attendance Regularization & WFH Approval API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';
require_once __DIR__ . '/regularizations_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureHrmsOfficesAndGeofenceSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

switch ($method) {
    case 'GET':
        if (!$is_admin_or_manager && !$current_emp_id) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "No employee profile linked to your user account."]);
            exit;
        }

        $sql = "SELECT r.*,
                    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                    e.emp_code,
                    d.name AS department_name
                FROM hrms_attendance_requests r
                JOIN hrms_employees e ON r.employee_id = e.id AND e.tenant_id = r.tenant_id
                LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = r.tenant_id
                WHERE r.tenant_id = ?";
        $params = [$tenant_id];

        if (!$is_admin_or_manager || isset($_GET['ess'])) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => [], "summary" => ["pending_count" => 0, "pending_regularizations" => 0, "pending_wfh" => 0]]);
                exit;
            }
            $sql .= " AND r.employee_id = ?";
            $params[] = $current_emp_id;
        } elseif (!empty($_GET['employee_id'])) {
            $sql .= " AND r.employee_id = ?";
            $params[] = intval($_GET['employee_id']);
        }

        if (!empty($_GET['request_type'])) {
            $sql .= " AND r.request_type = ?";
            $params[] = $_GET['request_type'];
        }
        if (!empty($_GET['status'])) {
            $sql .= " AND r.status = ?";
            $params[] = $_GET['status'];
        }
        if (!empty($_GET['date'])) {
            $sql .= " AND r.from_date <= ? AND r.to_date >= ?";
            $params[] = $_GET['date'];
            $params[] = $_GET['date'];
        }

        $sql .= " ORDER BY CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Summary counts (tenant-wide for Admin/Manager, personal for ESS)
        $sumSql = "SELECT
                SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN status = 'Pending' AND request_type = 'Regularization' THEN 1 ELSE 0 END) AS pending_regularizations,
                SUM(CASE WHEN status = 'Pending' AND request_type = 'WFH' THEN 1 ELSE 0 END) AS pending_wfh,
                SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved_count,
                SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected_count
            FROM hrms_attendance_requests WHERE tenant_id = ?";
        $sumParams = [$tenant_id];
        if ((!$is_admin_or_manager || isset($_GET['ess'])) && $current_emp_id) {
            $sumSql .= " AND employee_id = ?";
            $sumParams[] = $current_emp_id;
        }
        $sumStmt = $pdo->prepare($sumSql);
        $sumStmt->execute($sumParams);
        $sumRow = $sumStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $settings = getTenantAttendanceSettingsRow($pdo, $tenant_id);
        $today = date('Y-m-d');

        echo json_encode([
            "success" => true,
            "data" => $rows,
            "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
            "today_wfh_approved" => $current_emp_id ? hasApprovedWfhForDate($pdo, $tenant_id, $current_emp_id, $today) : false,
            "policy" => [
                "allow_wfh" => !array_key_exists('allow_wfh', $settings) || !empty($settings['allow_wfh']) ? 1 : 0,
                "wfh_requires_approval" => !empty($settings['wfh_requires_approval']) ? 1 : 0,
            ],
            "summary" => [
                "pending_count" => intval($sumRow['pending_count'] ?? 0),
                "pending_regularizations" => intval($sumRow['pending_regularizations'] ?? 0),
                "pending_wfh" => intval($sumRow['pending_wfh'] ?? 0),
                "approved_count" => intval($sumRow['approved_count'] ?? 0),
                "rejected_count" => intval($sumRow['rejected_count'] ?? 0),
            ],
        ]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $targetEmpId = $input['employee_id'] ?? null;

        if (!$is_admin_or_manager || empty($targetEmpId) || strtolower(trim((string)$targetEmpId)) === 'me') {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to your user account."]);
                exit;
            }
            $targetEmpId = $current_emp_id;
        }

        // Verify employee belongs to tenant
        $chkEmp = $pdo->prepare("SELECT id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $chkEmp->execute([intval($targetEmpId), $tenant_id]);
        if (!$chkEmp->fetch()) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found in this organization."]);
            exit;
        }

        $res = submitHrmsAttendanceRequest($pdo, $tenant_id, $targetEmpId, $input);
        if (!$res['success']) {
            http_response_code($res['status_code'] ?? 400);
        } else {
            http_response_code(201);
        }
        echo json_encode($res);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admin or Manager can approve or reject attendance requests."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $reqId = $input['id'] ?? null;
        $status = trim((string)($input['status'] ?? ''));
        $notes = $input['reviewer_notes'] ?? '';

        $res = reviewHrmsAttendanceRequest($pdo, $tenant_id, $reqId, $current_user_id, $status, $notes);
        if (!$res['success']) {
            http_response_code($res['status_code'] ?? 400);
        }
        echo json_encode($res);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            $input = json_decode(file_get_contents("php://input"), true) ?: [];
            $id = intval($input['id'] ?? 0);
        }
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Request ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("SELECT * FROM hrms_attendance_requests WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$id, $tenant_id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Request not found."]);
            exit;
        }
        if (!$is_admin_or_manager && intval($row['employee_id']) !== intval($current_emp_id)) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to cancel this request."]);
            exit;
        }
        if ($row['status'] !== 'Pending') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Only Pending requests can be cancelled."]);
            exit;
        }

        $del = $pdo->prepare("DELETE FROM hrms_attendance_requests WHERE id = ? AND tenant_id = ?");
        $del->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Request cancelled."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
