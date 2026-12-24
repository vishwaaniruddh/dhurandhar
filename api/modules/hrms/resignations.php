<?php
// HRMS Resignations, Offboarding & Full and Final (F&F) Settlement API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/fnf_helper.php';
require_once __DIR__ . '/loans_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsFnfSchema($pdo);
ensureHrmsLoansSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

function enrichResignationRow($pdo, $tenant_id, $resRow) {
    if (!$resRow) return null;
    $empId = intval($resRow['employee_id']);
    $resId = intval($resRow['id']);

    $assetStmt = $pdo->prepare("SELECT aa.id AS assignment_id, aa.assigned_date, aa.expected_return_date, aa.ack_status,
        a.id AS asset_id, a.asset_code, a.category, a.brand_model, a.serial_number
        FROM hrms_asset_assignments aa
        JOIN hrms_assets a ON aa.asset_id = a.id
        WHERE aa.employee_id = ? AND aa.actual_return_date IS NULL AND aa.tenant_id = ?");
    $assetStmt->execute([$empId, $tenant_id]);
    $pendingAssets = $assetStmt->fetchAll(PDO::FETCH_ASSOC);

    $fnfStmt = $pdo->prepare("SELECT * FROM hrms_fnf_settlements WHERE tenant_id = ? AND (resignation_id = ? OR employee_id = ?) ORDER BY id DESC LIMIT 1");
    $fnfStmt->execute([$tenant_id, $resId, $empId]);
    $savedFnf = $fnfStmt->fetch(PDO::FETCH_ASSOC) ?: null;

    $lwd = $resRow['approved_last_date'] ?: ($resRow['requested_last_date'] ?: date('Y-m-d'));
    $fnfPreview = calculateFnfPreviewForEmployee($pdo, $tenant_id, $empId, $lwd, $resRow);

    $resRow['pending_assets'] = $pendingAssets;
    $resRow['pending_assets_count'] = count($pendingAssets);
    $resRow['fnf_settlement'] = $savedFnf;
    $resRow['fnf_preview'] = $fnfPreview;
    return $resRow;
}

switch ($method) {
    case 'GET':
        if ($action === 'fnf_preview') {
            $resId = intval($_GET['resignation_id'] ?? 0);
            $empId = (!$is_admin_or_manager || empty($_GET['employee_id'])) ? $current_emp_id : intval($_GET['employee_id']);
            $resRow = null;
            if ($resId > 0) {
                $rStmt = $pdo->prepare("SELECT * FROM hrms_resignations WHERE id = ? AND tenant_id = ? LIMIT 1");
                $rStmt->execute([$resId, $tenant_id]);
                $resRow = $rStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                if ($resRow) $empId = intval($resRow['employee_id']);
            }
            if (!$empId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Employee ID is required."]);
                exit;
            }
            $lwd = $_GET['last_working_date'] ?? ($resRow['approved_last_date'] ?? ($resRow['requested_last_date'] ?? date('Y-m-d')));
            $preview = calculateFnfPreviewForEmployee($pdo, $tenant_id, $empId, $lwd, $resRow);
            echo json_encode(["success" => true, "data" => $preview]);
            exit;
        }

        $employee_id = $_GET['employee_id'] ?? null;
        if (!$is_admin_or_manager || isset($_GET['ess'])) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        if ($employee_id && !isset($_GET['list'])) {
            // Preserve backward-compatible single object when queried for specific employee without list=1
            $stmt = $pdo->prepare("SELECT r.*,
                e.first_name, e.last_name, e.emp_code, e.date_of_joining, e.status AS employee_status,
                d.name AS department_name, des.name AS designation_name
                FROM hrms_resignations r
                JOIN hrms_employees e ON r.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                WHERE r.employee_id = ? AND r.tenant_id = ?
                ORDER BY r.created_at DESC LIMIT 1");
            $stmt->execute([$employee_id, $tenant_id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $row ? enrichResignationRow($pdo, $tenant_id, $row) : null]);
            exit;
        }

        // Tenant-wide list for Offboarding & F&F console
        $sql = "SELECT r.*,
                e.first_name, e.last_name, e.emp_code, e.date_of_joining, e.status AS employee_status,
                d.name AS department_name, des.name AS designation_name
            FROM hrms_resignations r
            JOIN hrms_employees e ON r.employee_id = e.id
            LEFT JOIN hrms_departments d ON e.department_id = d.id
            LEFT JOIN hrms_designations des ON e.designation_id = des.id
            WHERE r.tenant_id = ?";
        $params = [$tenant_id];
        if ($employee_id) {
            $sql .= " AND r.employee_id = ?";
            $params[] = intval($employee_id);
        }
        $sql .= " ORDER BY FIELD(r.status, 'Pending', 'Approved', 'Completed', 'Rejected'), r.id DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r = enrichResignationRow($pdo, $tenant_id, $r);
        }
        echo json_encode(["success" => true, "data" => $rows, "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'fnf') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can process F&F settlements."]);
                exit;
            }
            $resId = !empty($input['resignation_id']) ? intval($input['resignation_id']) : null;
            $empId = intval($input['employee_id'] ?? 0);
            $resRow = null;
            if ($resId) {
                $rStmt = $pdo->prepare("SELECT * FROM hrms_resignations WHERE id = ? AND tenant_id = ? LIMIT 1");
                $rStmt->execute([$resId, $tenant_id]);
                $resRow = $rStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                if ($resRow) $empId = intval($resRow['employee_id']);
            }
            if ($empId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Employee or Resignation ID is required."]);
                exit;
            }

            $lwd = trim((string)($input['last_working_date'] ?? ($resRow['approved_last_date'] ?? ($resRow['requested_last_date'] ?? date('Y-m-d')))));
            $calc = calculateFnfPreviewForEmployee($pdo, $tenant_id, $empId, $lwd, $resRow, $input);
            $fnfStatus = trim((string)($input['status'] ?? 'Draft')) ?: 'Draft';
            $settlementMode = trim((string)($input['settlement_mode'] ?? 'Bank Transfer')) ?: 'Bank Transfer';
            $settledOn = $fnfStatus === 'Settled' ? ($input['settled_on'] ?? date('Y-m-d')) : null;
            $notes = trim((string)($input['notes'] ?? '')) ?: null;

            if ($fnfStatus === 'Settled' && $calc['pending_assets_count'] > 0 && empty($input['override_pending_assets'])) {
                http_response_code(400);
                echo json_encode([
                    "success" => false,
                    "error" => "Cannot settle F&F: Employee still has {$calc['pending_assets_count']} unreturned IT asset(s). Return assets or confirm override."
                ]);
                exit;
            }

            // Upsert settlement record
            $chk = $pdo->prepare("SELECT id FROM hrms_fnf_settlements WHERE tenant_id = ? AND ((? IS NOT NULL AND resignation_id = ?) OR (resignation_id IS NULL AND employee_id = ?)) LIMIT 1");
            $chk->execute([$tenant_id, $resId, $resId, $empId]);
            $exId = $chk->fetchColumn();

            if ($exId) {
                $pdo->prepare("UPDATE hrms_fnf_settlements SET
                    last_working_date = ?, monthly_gross = ?, worked_days = ?, prorata_salary = ?,
                    unused_leave_days = ?, leave_encashment = ?, pending_reimbursements = ?, pending_overtime = ?,
                    bonus_amount = ?, notice_shortfall_days = ?, notice_recovery = ?, loan_recovery = ?,
                    asset_recovery = ?, other_deductions = ?, net_settlement = ?, pending_assets_count = ?,
                    status = ?, settlement_mode = ?, settled_on = ?, notes = ?, settled_by = ?
                    WHERE id = ? AND tenant_id = ?")
                    ->execute([
                        $lwd, $calc['monthly_gross'], $calc['worked_days'], $calc['prorata_salary'],
                        $calc['unused_leave_days'], $calc['leave_encashment'], $calc['pending_reimbursements'], $calc['pending_overtime'],
                        $calc['bonus_amount'], $calc['notice_shortfall_days'], $calc['notice_recovery'], $calc['loan_recovery'],
                        $calc['asset_recovery'], $calc['other_deductions'], $calc['net_settlement'], $calc['pending_assets_count'],
                        $fnfStatus, $settlementMode, $settledOn, $notes, $current_user_id, $exId, $tenant_id
                    ]);
                $fnfId = intval($exId);
            } else {
                $pdo->prepare("INSERT INTO hrms_fnf_settlements
                    (tenant_id, resignation_id, employee_id, last_working_date, monthly_gross, worked_days, prorata_salary,
                     unused_leave_days, leave_encashment, pending_reimbursements, pending_overtime, bonus_amount,
                     notice_shortfall_days, notice_recovery, loan_recovery, asset_recovery, other_deductions, net_settlement,
                     pending_assets_count, status, settlement_mode, settled_on, notes, settled_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    ->execute([
                        $tenant_id, $resId, $empId, $lwd, $calc['monthly_gross'], $calc['worked_days'], $calc['prorata_salary'],
                        $calc['unused_leave_days'], $calc['leave_encashment'], $calc['pending_reimbursements'], $calc['pending_overtime'], $calc['bonus_amount'],
                        $calc['notice_shortfall_days'], $calc['notice_recovery'], $calc['loan_recovery'], $calc['asset_recovery'], $calc['other_deductions'], $calc['net_settlement'],
                        $calc['pending_assets_count'], $fnfStatus, $settlementMode, $settledOn, $notes, $current_user_id
                    ]);
                $fnfId = intval($pdo->lastInsertId());
            }

            if ($fnfStatus === 'Settled') {
                // Close active loans & record F&F recovery ledger
                $lnStmt = $pdo->prepare("SELECT id, remaining_balance FROM hrms_loans WHERE tenant_id = ? AND employee_id = ? AND status IN ('Approved', 'Active') AND remaining_balance > 0");
                $lnStmt->execute([$tenant_id, $empId]);
                foreach ($lnStmt->fetchAll(PDO::FETCH_ASSOC) as $ln) {
                    $bal = floatval($ln['remaining_balance']);
                    $pdo->prepare("INSERT INTO hrms_loan_repayments (tenant_id, loan_id, employee_id, amount, payment_source, paid_on, notes)
                        VALUES (?, ?, ?, ?, 'F&F Settlement', ?, 'Recovered in Full & Final Exit Settlement')")
                        ->execute([$tenant_id, $ln['id'], $empId, $bal, $settledOn]);
                    $pdo->prepare("UPDATE hrms_loans SET remaining_balance = 0, status = 'Settled' WHERE id = ? AND tenant_id = ?")
                        ->execute([$ln['id'], $tenant_id]);
                }
                // Mark pending approved expenses & overtime Paid
                $pdo->prepare("UPDATE hrms_expense_claims SET status = 'Paid', payout_mode = 'F&F Settlement', paid_on = ? WHERE tenant_id = ? AND employee_id = ? AND status = 'Approved'")
                    ->execute([$settledOn, $tenant_id, $empId]);
                $pdo->prepare("UPDATE hrms_overtime_records SET status = 'Paid' WHERE tenant_id = ? AND employee_id = ? AND status = 'Approved'")
                    ->execute([$tenant_id, $empId]);
                if ($resId) {
                    $pdo->prepare("UPDATE hrms_resignations SET status = 'Completed', approved_last_date = COALESCE(approved_last_date, ?), it_clearance = 1, finance_clearance = 1, hr_clearance = 1 WHERE id = ? AND tenant_id = ?")
                        ->execute([$lwd, $resId, $tenant_id]);
                }
                $pdo->prepare("UPDATE hrms_employees SET status = 'Resigned' WHERE id = ? AND tenant_id = ?")->execute([$empId, $tenant_id]);
            }

            echo json_encode([
                "success" => true,
                "id" => $fnfId,
                "status" => $fnfStatus,
                "net_settlement" => $calc['net_settlement'],
                "message" => $fnfStatus === 'Settled' ? "F&F settlement completed & employee offboarded." : "F&F settlement saved as {$fnfStatus}."
            ]);
            exit;
        }

        // Submit Resignation
        $employee_id = $input['employee_id'] ?? null;
        if (!$is_admin_or_manager || empty($employee_id)) {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to user."]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        $resignation_date = $input['resignation_date'] ?? date('Y-m-d');
        $notice_period_days = intval($input['notice_period_days'] ?? 30);
        $requested_last_date = !empty($input['requested_last_date'])
            ? $input['requested_last_date']
            : date('Y-m-d', strtotime("+{$notice_period_days} days", strtotime($resignation_date)));
        $reason = $input['reason'] ?? '';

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

        echo json_encode(["success" => true, "message" => "Resignation submitted successfully.", "id" => intval($pdo->lastInsertId())]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to manage offboarding."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = intval($input['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Resignation ID is required."]);
            exit;
        }

        $currStmt = $pdo->prepare("SELECT * FROM hrms_resignations WHERE id = ? AND tenant_id = ?");
        $currStmt->execute([$id, $tenant_id]);
        $current = $currStmt->fetch(PDO::FETCH_ASSOC);
        if (!$current) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Resignation record not found."]);
            exit;
        }

        $status = $input['status'] ?? $current['status'];
        $approved_last_date = array_key_exists('approved_last_date', $input) ? ($input['approved_last_date'] ?: null) : $current['approved_last_date'];
        $it_clearance = isset($input['it_clearance']) ? ($input['it_clearance'] ? 1 : 0) : $current['it_clearance'];
        $finance_clearance = isset($input['finance_clearance']) ? ($input['finance_clearance'] ? 1 : 0) : $current['finance_clearance'];
        $hr_clearance = isset($input['hr_clearance']) ? ($input['hr_clearance'] ? 1 : 0) : $current['hr_clearance'];
        $clearance_notes = array_key_exists('clearance_notes', $input) ? $input['clearance_notes'] : $current['clearance_notes'];
        $exit_interview_notes = array_key_exists('exit_interview_notes', $input) ? $input['exit_interview_notes'] : $current['exit_interview_notes'];
        $override_pending_assets = !empty($input['override_pending_assets']);

        if ($status === 'Completed' && !$override_pending_assets) {
            $assetCheck = $pdo->prepare("SELECT COUNT(*) FROM hrms_asset_assignments WHERE employee_id = ? AND actual_return_date IS NULL AND tenant_id = ?");
            $assetCheck->execute([$current['employee_id'], $tenant_id]);
            $pendingCount = intval($assetCheck->fetchColumn() ?: 0);
            if ($pendingCount > 0) {
                http_response_code(400);
                echo json_encode([
                    "success" => false,
                    "error" => "Cannot complete offboarding! Employee has {$pendingCount} unreturned asset(s).",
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

        if ($status === 'Completed') {
            $pdo->prepare("UPDATE hrms_employees SET status = 'Resigned' WHERE id = ? AND tenant_id = ?")->execute([$current['employee_id'], $tenant_id]);
        }

        echo json_encode(["success" => true, "message" => "Offboarding details updated successfully."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
