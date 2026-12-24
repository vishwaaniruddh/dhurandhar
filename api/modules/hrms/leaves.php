<?php
// HRMS Leave Management API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

try {
    $colPaid = $pdo->query("SHOW COLUMNS FROM hrms_leave_types LIKE 'is_paid'")->fetch();
    if (!$colPaid) {
        $pdo->exec("ALTER TABLE hrms_leave_types ADD COLUMN is_paid TINYINT(1) NOT NULL DEFAULT 1 AFTER default_days");
    }
    $pdo->exec("UPDATE hrms_leave_types SET is_paid = 0 WHERE LOWER(TRIM(name)) IN ('unpaid leave', 'lwp', 'lop', 'leave without pay', 'loss of pay')");
} catch (\Throwable $e) {}

if (!function_exists('getTenantLeaveWorkingDays')) {
    function getTenantLeaveWorkingDays($pdo, $tenant_id) {
        $default = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        try {
            $stmt = $pdo->prepare("SELECT working_days FROM hrms_work_update_settings WHERE tenant_id = ? LIMIT 1");
            $stmt->execute([$tenant_id]);
            $raw = trim((string)($stmt->fetchColumn() ?: ''));
            if ($raw !== '') {
                $parts = array_values(array_filter(array_map(function ($d) {
                    return substr(ucfirst(strtolower(trim($d))), 0, 3);
                }, explode(',', $raw))));
                if (!empty($parts)) return $parts;
            }
        } catch (\Throwable $e) {}
        return $default;
    }
}

if (!function_exists('computeWorkingLeaveDates')) {
    function computeWorkingLeaveDates($pdo, $tenant_id, $from_date, $to_date) {
        $holStmt = $pdo->prepare("SELECT date FROM hrms_holidays WHERE tenant_id = ? AND date BETWEEN ? AND ?");
        $holStmt->execute([$tenant_id, $from_date, $to_date]);
        $holMap = [];
        foreach ($holStmt->fetchAll(PDO::FETCH_COLUMN) as $hd) {
            $holMap[$hd] = true;
        }
        $workingDays = getTenantLeaveWorkingDays($pdo, $tenant_id);

        $dates = [];
        $cur = strtotime($from_date);
        $end = strtotime($to_date);
        while ($cur !== false && $end !== false && $cur <= $end) {
            $d = date('Y-m-d', $cur);
            $dayName = date('D', $cur);
            if (!isset($holMap[$d]) && in_array($dayName, $workingDays, true)) {
                $dates[] = $d;
            }
            $cur = strtotime('+1 day', $cur);
        }
        return $dates;
    }
}

switch ($method) {
    case 'GET':
        if ($action === 'types') {
            // Get leave types
            $stmt = $pdo->prepare("SELECT * FROM hrms_leave_types WHERE tenant_id = ? ORDER BY name ASC");
            $stmt->execute([$tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
            
        } elseif ($action === 'balances') {
            // Get leave balances for an employee
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id; // Override
            }
            
            $year = $_GET['year'] ?? date('Y');
            
            $sql = "SELECT lb.*, lt.name as leave_type_name, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code
                FROM hrms_leave_balances lb
                JOIN hrms_leave_types lt ON lb.leave_type_id = lt.id
                JOIN hrms_employees e ON lb.employee_id = e.id
                WHERE lb.tenant_id = ? AND lb.year = ?";
            $params = [$tenant_id, $year];
            
            if ($employee_id) {
                $sql .= " AND lb.employee_id = ?";
                $params[] = $employee_id;
            }
            
            $sql .= " ORDER BY e.first_name, lt.name";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
            
        } else {
            // Get leave requests
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id; // Override
            }

            $status = $_GET['status'] ?? null;
            
            $sql = "SELECT lr.*, lt.name as leave_type_name, 
                CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code,
                d.name as department_name,
                (SELECT CONCAT(a.first_name, ' ', a.last_name) FROM hrms_employees a WHERE a.id = lr.approved_by) as approver_name
                FROM hrms_leave_requests lr
                JOIN hrms_leave_types lt ON lr.leave_type_id = lt.id
                JOIN hrms_employees e ON lr.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                WHERE lr.tenant_id = ?";
            $params = [$tenant_id];
            
            if ($employee_id) {
                $sql .= " AND lr.employee_id = ?";
                $params[] = $employee_id;
            }
            
            if ($status) {
                $sql .= " AND lr.status = ?";
                $params[] = $status;
            }
            
            $sql .= " ORDER BY lr.created_at DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        }
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true);
        
        if ($action === 'types') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized to create leave types."]);
                exit;
            }
            // Create leave type
            $name = trim((string)($input['name'] ?? ''));
            $default_days = intval($input['default_days'] ?? 12);
            $is_paid = array_key_exists('is_paid', $input)
                ? (!empty($input['is_paid']) ? 1 : 0)
                : ((stripos($name, 'unpaid') !== false || strcasecmp($name, 'LOP') === 0 || strcasecmp($name, 'LWP') === 0) ? 0 : 1);
            
            if (empty($name)) {
                echo json_encode(["success" => false, "error" => "Leave type name is required."]);
                exit;
            }
            
            $stmt = $pdo->prepare("INSERT INTO hrms_leave_types (name, default_days, is_paid, tenant_id) VALUES (?, ?, ?, ?)");
            $stmt->execute([$name, $default_days, $is_paid, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Leave type created.", "id" => $pdo->lastInsertId()]);
            
        } else {
            // Apply for leave
            $employee_id = $input['employee_id'] ?? null;
            
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => false, "error" => "No employee record linked to your user account."]);
                    exit;
                }
                $employee_id = $current_emp_id; // Override
            }

            $leave_type_id = $input['leave_type_id'] ?? null;
            $from_date = $input['from_date'] ?? null;
            $to_date = $input['to_date'] ?? null;
            $reason = $input['reason'] ?? '';
            
            if (!$employee_id || !$leave_type_id || !$from_date || !$to_date) {
                echo json_encode(["success" => false, "error" => "Employee, leave type, from date, and to date are required."]);
                exit;
            }
            
            // Calculate working days excluding holidays and weekly offs
            $workingDates = computeWorkingLeaveDates($pdo, $tenant_id, $from_date, $to_date);
            $days = count($workingDates) > 0 ? count($workingDates) : ((new DateTime($from_date))->diff(new DateTime($to_date))->days + 1);
            
            // Check leave balance
            $year = date('Y', strtotime($from_date));
            $balance = $pdo->prepare("SELECT remaining FROM hrms_leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND tenant_id = ?");
            $balance->execute([$employee_id, $leave_type_id, $year, $tenant_id]);
            $bal = $balance->fetch();
            
            // For Unpaid Leave / LOP, skip balance check
            $lt_check = $pdo->prepare("SELECT name, COALESCE(is_paid, 1) as is_paid FROM hrms_leave_types WHERE id = ? AND tenant_id = ?");
            $lt_check->execute([$leave_type_id, $tenant_id]);
            $ltRow = $lt_check->fetch();
            $lt_name = $ltRow['name'] ?? '';
            $isPaidType = !isset($ltRow['is_paid']) || intval($ltRow['is_paid']) === 1;
            $isUnpaid = !$isPaidType || stripos($lt_name, 'unpaid') !== false || strcasecmp(trim($lt_name), 'LOP') === 0 || strcasecmp(trim($lt_name), 'LWP') === 0;
            
            if (!$isUnpaid && $bal && floatval($bal['remaining']) < $days) {
                echo json_encode(["success" => false, "error" => "Insufficient leave balance. Available: {$bal['remaining']} days, Requested: $days days."]);
                exit;
            }
            
            $stmt = $pdo->prepare("INSERT INTO hrms_leave_requests (employee_id, leave_type_id, from_date, to_date, days, reason, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([$employee_id, $leave_type_id, $from_date, $to_date, $days, $reason, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Leave request submitted.", "id" => $pdo->lastInsertId()]);
        }
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to approve leaves or modify types."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true);
        
        if ($action === 'types') {
            // Update leave type
            $id = $input['id'] ?? null;
            $name = trim((string)($input['name'] ?? ''));
            $default_days = intval($input['default_days'] ?? 12);
            $is_paid = array_key_exists('is_paid', $input)
                ? (!empty($input['is_paid']) ? 1 : 0)
                : ((stripos($name, 'unpaid') !== false || strcasecmp($name, 'LOP') === 0 || strcasecmp($name, 'LWP') === 0) ? 0 : 1);
            
            $stmt = $pdo->prepare("UPDATE hrms_leave_types SET name = ?, default_days = ?, is_paid = ? WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$name, $default_days, $is_paid, $id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Leave type updated."]);
            
        } else {
            // Approve or reject leave
            $id = $input['id'] ?? null;
            $status = $input['status'] ?? null; // 'Approved' or 'Rejected'
            $approved_by = $input['approved_by'] ?? null;
            
            if (!$id || !$status) {
                echo json_encode(["success" => false, "error" => "Leave request ID and status are required."]);
                exit;
            }
            
            // Get the leave request details
            $req = $pdo->prepare("SELECT * FROM hrms_leave_requests WHERE id = ? AND tenant_id = ?");
            $req->execute([$id, $tenant_id]);
            $leave = $req->fetch();
            
            if (!$leave) {
                echo json_encode(["success" => false, "error" => "Leave request not found."]);
                exit;
            }
            
            $prevStatus = (string)($leave['status'] ?? '');
            if ($prevStatus === $status) {
                echo json_encode(["success" => true, "message" => "Leave request is already $status."]);
                exit;
            }

            // Update status
            $stmt = $pdo->prepare("UPDATE hrms_leave_requests SET status = ?, approved_by = ? WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$status, $approved_by, $id, $tenant_id]);
            
            $year = date('Y', strtotime($leave['from_date']));
            $workingDates = computeWorkingLeaveDates($pdo, $tenant_id, $leave['from_date'], $leave['to_date']);
            if (empty($workingDates)) {
                $cur = strtotime($leave['from_date']);
                $end = strtotime($leave['to_date']);
                while ($cur !== false && $end !== false && $cur <= $end) {
                    $workingDates[] = date('Y-m-d', $cur);
                    $cur = strtotime('+1 day', $cur);
                }
            }

            // Deduct or restore balance + sync hrms_attendance with 'On Leave'
            if ($status === 'Approved' && $prevStatus !== 'Approved') {
                $pdo->prepare("UPDATE hrms_leave_balances SET used = used + ?, remaining = remaining - ? WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND tenant_id = ?")
                    ->execute([$leave['days'], $leave['days'], $leave['employee_id'], $leave['leave_type_id'], $year, $tenant_id]);

                $chkAtt = $pdo->prepare("SELECT id, status FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? LIMIT 1");
                $insAtt = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, remarks, tenant_id) VALUES (?, ?, 'On Leave', ?, ?)");
                $updAtt = $pdo->prepare("UPDATE hrms_attendance SET status = 'On Leave', remarks = ? WHERE id = ?");
                foreach ($workingDates as $wd) {
                    $chkAtt->execute([$leave['employee_id'], $wd, $tenant_id]);
                    $attRow = $chkAtt->fetch();
                    if (!$attRow) {
                        $insAtt->execute([$leave['employee_id'], $wd, 'Approved leave', $tenant_id]);
                    } elseif (in_array(strtolower((string)$attRow['status']), ['absent', ''], true)) {
                        $updAtt->execute(['Approved leave', $attRow['id']]);
                    }
                }
            } elseif ($status === 'Rejected' && $prevStatus === 'Approved') {
                $pdo->prepare("UPDATE hrms_leave_balances SET used = GREATEST(0, used - ?), remaining = remaining + ? WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND tenant_id = ?")
                    ->execute([$leave['days'], $leave['days'], $leave['employee_id'], $leave['leave_type_id'], $year, $tenant_id]);
                foreach ($workingDates as $wd) {
                    $pdo->prepare("DELETE FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? AND status = 'On Leave' AND clock_in IS NULL")
                        ->execute([$leave['employee_id'], $wd, $tenant_id]);
                }
            }
            
            echo json_encode(["success" => true, "message" => "Leave request $status."]);
        }
        break;

    case 'DELETE':
        if ($action === 'types') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized"]);
                exit;
            }
            $id = $_GET['id'] ?? null;
            $stmt = $pdo->prepare("DELETE FROM hrms_leave_types WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Leave type deleted."]);
        } else {
            $id = $_GET['id'] ?? null;
            
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Unauthorized"]);
                    exit;
                }
                // Verify ownership
                $check = $pdo->prepare("SELECT id FROM hrms_leave_requests WHERE id = ? AND employee_id = ? AND tenant_id = ? AND status = 'Pending'");
                $check->execute([$id, $current_emp_id, $tenant_id]);
                if (!$check->fetch()) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Unauthorized to delete this request."]);
                    exit;
                }
            }
            
            // Can only delete pending requests
            $stmt = $pdo->prepare("DELETE FROM hrms_leave_requests WHERE id = ? AND tenant_id = ? AND status = 'Pending'");
            $stmt->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Leave request cancelled."]);
        }
        break;
}
?>
