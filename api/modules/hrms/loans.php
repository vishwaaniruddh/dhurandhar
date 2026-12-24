<?php
// HRMS Employee Loans & Salary Advances API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/loans_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsLoansSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

switch ($method) {
    case 'GET':
        if ($action === 'repayments') {
            $loanId = intval($_GET['loan_id'] ?? 0);
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess'])) ? $current_emp_id : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            $sql = "SELECT r.*, l.loan_number, l.loan_type, CONCAT(e.first_name, ' ', e.last_name) AS employee_name
                    FROM hrms_loan_repayments r
                    JOIN hrms_loans l ON r.loan_id = l.id AND l.tenant_id = r.tenant_id
                    JOIN hrms_employees e ON r.employee_id = e.id AND e.tenant_id = r.tenant_id
                    WHERE r.tenant_id = ?";
            $params = [$tenant_id];
            if ($loanId > 0) {
                $sql .= " AND r.loan_id = ?";
                $params[] = $loanId;
            }
            if ($empFilter) {
                $sql .= " AND r.employee_id = ?";
                $params[] = $empFilter;
            }
            $sql .= " ORDER BY r.paid_on DESC, r.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;
        }

        $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
            ? $current_emp_id
            : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);

        if (!$is_admin_or_manager && !$empFilter) {
            echo json_encode(["success" => true, "data" => [], "summary" => ["active_count" => 0, "total_outstanding" => 0, "monthly_emi_exposure" => 0]]);
            exit;
        }

        $sql = "SELECT l.*, CONCAT(e.first_name, ' ', e.last_name) AS employee_name, e.emp_code, d.name AS department_name
                FROM hrms_loans l
                JOIN hrms_employees e ON l.employee_id = e.id AND e.tenant_id = l.tenant_id
                LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = l.tenant_id
                WHERE l.tenant_id = ?";
        $params = [$tenant_id];
        if ($empFilter) {
            $sql .= " AND l.employee_id = ?";
            $params[] = $empFilter;
        }
        if (!empty($_GET['status']) && $_GET['status'] !== 'All') {
            $sql .= " AND l.status = ?";
            $params[] = $_GET['status'];
        }
        $sql .= " ORDER BY FIELD(l.status, 'Pending', 'Active', 'Approved', 'Completed', 'Settled', 'Rejected'), l.id DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $activeCount = 0;
        $pendingCount = 0;
        $outstanding = 0.0;
        $monthlyEmi = 0.0;
        foreach ($rows as $r) {
            if ($r['status'] === 'Pending') $pendingCount++;
            if (in_array($r['status'], ['Approved', 'Active'], true)) {
                $activeCount++;
                $outstanding += floatval($r['remaining_balance']);
                if (!empty($r['auto_deduct']) && floatval($r['remaining_balance']) > 0) {
                    $monthlyEmi += min(floatval($r['emi_amount']), floatval($r['remaining_balance']));
                }
            }
        }

        echo json_encode([
            "success" => true,
            "data" => $rows,
            "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
            "summary" => [
                "pending_count" => $pendingCount,
                "active_count" => $activeCount,
                "total_outstanding" => round($outstanding, 2),
                "monthly_emi_exposure" => round($monthlyEmi, 2),
            ],
        ]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $empId = (!$is_admin_or_manager || empty($input['employee_id'])) ? $current_emp_id : intval($input['employee_id']);
        if (!$empId) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        $loanType = trim((string)($input['loan_type'] ?? 'Salary Advance')) ?: 'Salary Advance';
        $principal = floatval($input['principal_amount'] ?? 0);
        $rate = floatval($input['interest_rate'] ?? 0);
        $installments = max(1, intval($input['total_installments'] ?? ($loanType === 'Salary Advance' ? 1 : 6)));
        if ($principal <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Principal amount must be greater than zero."]);
            exit;
        }

        $terms = calculateLoanTerms($principal, $rate, $installments);
        $startMonth = max(1, min(12, intval($input['start_month'] ?? date('n'))));
        $startYear = max(2020, intval($input['start_year'] ?? date('Y')));
        $reason = trim((string)($input['reason'] ?? ''));
        $autoDeduct = array_key_exists('auto_deduct', $input) ? (!empty($input['auto_deduct']) ? 1 : 0) : 1;
        $autoApprove = $is_admin_or_manager && !empty($input['auto_approve']);
        $status = $autoApprove ? 'Active' : 'Pending';
        $disbursed = $autoApprove ? ($input['disbursed_date'] ?? date('Y-m-d')) : null;
        $loanNo = 'LN-' . date('ym') . '-' . str_pad((string)rand(100, 999), 3, '0', STR_PAD_LEFT);

        $ins = $pdo->prepare("INSERT INTO hrms_loans
            (tenant_id, employee_id, loan_number, loan_type, principal_amount, interest_rate, total_installments, emi_amount, total_repayable, remaining_balance, start_month, start_year, reason, status, auto_deduct, disbursed_date, approved_by, approved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $ins->execute([
            $tenant_id, $empId, $loanNo, $loanType,
            $terms['principal'], $terms['interest_rate'], $terms['installments'], $terms['emi_amount'],
            $terms['total_repayable'], $terms['total_repayable'],
            $startMonth, $startYear, $reason, $status, $autoDeduct,
            $disbursed, $autoApprove ? $current_user_id : null, $autoApprove ? date('Y-m-d H:i:s') : null
        ]);

        echo json_encode([
            "success" => true,
            "id" => intval($pdo->lastInsertId()),
            "loan_number" => $loanNo,
            "emi_amount" => $terms['emi_amount'],
            "message" => $autoApprove ? "Loan approved & active for EMI recovery." : "Loan / Advance request submitted for approval."
        ]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admin or Manager can approve loans or record repayments."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = intval($input['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Loan ID is required."]);
            exit;
        }

        $lStmt = $pdo->prepare("SELECT * FROM hrms_loans WHERE id = ? AND tenant_id = ? LIMIT 1");
        $lStmt->execute([$id, $tenant_id]);
        $loan = $lStmt->fetch(PDO::FETCH_ASSOC);
        if (!$loan) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Loan record not found."]);
            exit;
        }

        if ($action === 'repay') {
            $amt = floatval($input['amount'] ?? 0);
            if ($amt <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Repayment amount must be positive."]);
                exit;
            }
            $deduct = round(min(floatval($loan['remaining_balance']), $amt), 2);
            if ($deduct <= 0) {
                echo json_encode(["success" => true, "message" => "Loan is already fully repaid."]);
                exit;
            }
            $newBal = round(max(0.0, floatval($loan['remaining_balance']) - $deduct), 2);
            $newStatus = $newBal <= 0.01 ? 'Completed' : 'Active';
            $pdo->prepare("INSERT INTO hrms_loan_repayments (tenant_id, loan_id, employee_id, amount, payment_source, paid_on, notes)
                VALUES (?, ?, ?, ?, 'Manual', ?, ?)")
                ->execute([$tenant_id, $id, $loan['employee_id'], $deduct, $input['paid_on'] ?? date('Y-m-d'), trim((string)($input['notes'] ?? 'Manual repayment'))]);
            $pdo->prepare("UPDATE hrms_loans SET remaining_balance = ?, installments_paid = installments_paid + 1, status = ? WHERE id = ? AND tenant_id = ?")
                ->execute([$newBal <= 0.01 ? 0 : $newBal, $newStatus, $id, $tenant_id]);

            echo json_encode(["success" => true, "remaining_balance" => $newBal, "status" => $newStatus, "message" => "Repayment recorded."]);
            exit;
        }

        $status = $input['status'] ?? $loan['status'];
        $autoDeduct = array_key_exists('auto_deduct', $input) ? (!empty($input['auto_deduct']) ? 1 : 0) : intval($loan['auto_deduct']);
        $notes = array_key_exists('reviewer_notes', $input) ? trim((string)$input['reviewer_notes']) : $loan['reviewer_notes'];
        $disbursed = $loan['disbursed_date'] ?: (($status === 'Active' || $status === 'Approved') ? date('Y-m-d') : null);
        if ($status === 'Approved') $status = 'Active';

        $pdo->prepare("UPDATE hrms_loans
            SET status = ?, auto_deduct = ?, reviewer_notes = ?, disbursed_date = ?, approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, ?)
            WHERE id = ? AND tenant_id = ?")
            ->execute([$status, $autoDeduct, $notes, $disbursed, $current_user_id, date('Y-m-d H:i:s'), $id, $tenant_id]);

        echo json_encode(["success" => true, "status" => $status, "message" => "Loan updated to {$status}."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Loan ID is required."]);
            exit;
        }
        $lStmt = $pdo->prepare("SELECT employee_id, status FROM hrms_loans WHERE id = ? AND tenant_id = ? LIMIT 1");
        $lStmt->execute([$id, $tenant_id]);
        $loan = $lStmt->fetch(PDO::FETCH_ASSOC);
        if (!$loan) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Loan not found."]);
            exit;
        }
        if (!$is_admin_or_manager && (intval($loan['employee_id']) !== intval($current_emp_id) || $loan['status'] !== 'Pending')) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to delete this loan."]);
            exit;
        }
        $pdo->prepare("DELETE FROM hrms_loan_repayments WHERE loan_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
        $pdo->prepare("DELETE FROM hrms_loans WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Loan record deleted."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
