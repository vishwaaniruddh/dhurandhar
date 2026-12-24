<?php
// HRMS Expense Claims & Travel Reimbursements API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/expenses_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsExpensesSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

function handleExpenseReceiptUpload() {
    if (!isset($_FILES['receipt']) || $_FILES['receipt']['error'] === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    if ($_FILES['receipt']['error'] !== UPLOAD_ERR_OK) {
        return ["error" => "Receipt upload failed (error code " . intval($_FILES['receipt']['error']) . ")."];
    }
    $size = intval($_FILES['receipt']['size'] ?? 0);
    if ($size <= 0 || $size > 8 * 1024 * 1024) {
        return ["error" => "Receipt file must be under 8 MB."];
    }

    $origName = basename((string)$_FILES['receipt']['name']);
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    $allowedExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf'];
    if (!in_array($ext, $allowedExt, true)) {
        return ["error" => "Unsupported receipt format. Allowed: JPG, PNG, WEBP, GIF, PDF."];
    }

    $uploadDir = __DIR__ . '/../../uploads/hrms_expenses/';
    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0777, true);
    }

    $cleanName = preg_replace('/[^a-zA-Z0-9._-]/', '_', $origName);
    $destFile = uniqid('exp_', true) . '_' . $cleanName;
    $destPath = $uploadDir . $destFile;
    if (!move_uploaded_file($_FILES['receipt']['tmp_name'], $destPath)) {
        return ["error" => "Failed to save uploaded receipt file."];
    }

    return [
        'path' => 'uploads/hrms_expenses/' . $destFile,
        'name' => mb_substr($origName, 0, 180),
    ];
}

switch ($method) {
    case 'GET':
        if ($action === 'settings') {
            echo json_encode([
                "success" => true,
                "data" => getTenantExpenseSettings($pdo, $tenant_id)
            ]);
            exit;
        }

        if ($action === 'gps_mileage') {
            $empId = (!$is_admin_or_manager || empty($_GET['employee_id']))
                ? $current_emp_id
                : intval($_GET['employee_id']);
            if (!$empId) {
                echo json_encode(["success" => true, "data" => ["distance_km" => 0, "points_count" => 0, "suggested_amount" => 0]]);
                exit;
            }
            $date = $_GET['date'] ?? date('Y-m-d');
            $data = computeGpsMileageForDate($pdo, $tenant_id, $empId, $date);
            echo json_encode(["success" => true, "data" => $data]);
            exit;
        }

        if ($action === 'summary') {
            if (!$is_admin_or_manager && !$current_emp_id) {
                echo json_encode([
                    "success" => true,
                    "data" => [
                        "metrics" => [
                            "total_claims" => 0, "total_claimed_amount" => 0,
                            "pending_count" => 0, "pending_amount" => 0,
                            "approved_count" => 0, "approved_amount" => 0,
                            "paid_count" => 0, "paid_amount" => 0, "rejected_count" => 0
                        ],
                        "category_breakdown" => []
                    ]
                ]);
                exit;
            }

            $month = isset($_GET['month']) && $_GET['month'] !== '' ? intval($_GET['month']) : null;
            $year = isset($_GET['year']) && $_GET['year'] !== '' ? intval($_GET['year']) : null;
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);

            $where = "WHERE c.tenant_id = ?";
            $params = [$tenant_id];
            if ($month && $year) {
                $mStart = sprintf('%04d-%02d-01', $year, $month);
                $mEnd = sprintf('%04d-%02d-%02d', $year, $month, intval(date('t', strtotime($mStart))));
                $where .= " AND c.expense_date BETWEEN ? AND ?";
                $params[] = $mStart;
                $params[] = $mEnd;
            }
            if ($empFilter) {
                $where .= " AND c.employee_id = ?";
                $params[] = $empFilter;
            }

            $sumStmt = $pdo->prepare("
                SELECT
                    COUNT(*) AS total_claims,
                    COALESCE(SUM(amount), 0) AS total_claimed_amount,
                    COALESCE(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0) AS pending_count,
                    COALESCE(SUM(CASE WHEN status = 'Pending' THEN amount ELSE 0 END), 0) AS pending_amount,
                    COALESCE(SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END), 0) AS approved_count,
                    COALESCE(SUM(CASE WHEN status = 'Approved' THEN COALESCE(approved_amount, amount) ELSE 0 END), 0) AS approved_amount,
                    COALESCE(SUM(CASE WHEN status = 'Paid' THEN 1 ELSE 0 END), 0) AS paid_count,
                    COALESCE(SUM(CASE WHEN status = 'Paid' THEN COALESCE(approved_amount, amount) ELSE 0 END), 0) AS paid_amount,
                    COALESCE(SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END), 0) AS rejected_count
                FROM hrms_expense_claims c
                $where
            ");
            $sumStmt->execute($params);
            $metrics = $sumStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            $catStmt = $pdo->prepare("
                SELECT c.category,
                    COUNT(*) AS claim_count,
                    COALESCE(SUM(CASE WHEN c.status IN ('Approved', 'Paid') THEN COALESCE(c.approved_amount, c.amount) ELSE c.amount END), 0) AS total_amount
                FROM hrms_expense_claims c
                $where
                GROUP BY c.category
                ORDER BY total_amount DESC
            ");
            $catStmt->execute($params);

            echo json_encode([
                "success" => true,
                "data" => [
                    "metrics" => $metrics,
                    "category_breakdown" => $catStmt->fetchAll(PDO::FETCH_ASSOC),
                    "settings" => getTenantExpenseSettings($pdo, $tenant_id),
                ]
            ]);
            exit;
        }

        if (!$is_admin_or_manager && !$current_emp_id) {
            echo json_encode(["success" => true, "data" => [], "settings" => getTenantExpenseSettings($pdo, $tenant_id)]);
            exit;
        }

        $month = isset($_GET['month']) && $_GET['month'] !== '' ? intval($_GET['month']) : null;
        $year = isset($_GET['year']) && $_GET['year'] !== '' ? intval($_GET['year']) : null;
        $status = $_GET['status'] ?? 'All';
        $category = $_GET['category'] ?? '';
        $claimType = $_GET['claim_type'] ?? '';
        $empId = (!$is_admin_or_manager || isset($_GET['ess']))
            ? $current_emp_id
            : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);

        $sql = "SELECT c.*,
                    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                    e.emp_code,
                    d.name AS department_name
                FROM hrms_expense_claims c
                JOIN hrms_employees e ON c.employee_id = e.id AND e.tenant_id = c.tenant_id
                LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = c.tenant_id
                WHERE c.tenant_id = ?";
        $params = [$tenant_id];

        if ($empId) {
            $sql .= " AND c.employee_id = ?";
            $params[] = $empId;
        }
        if ($month && $year) {
            $mStart = sprintf('%04d-%02d-01', $year, $month);
            $mEnd = sprintf('%04d-%02d-%02d', $year, $month, intval(date('t', strtotime($mStart))));
            $sql .= " AND c.expense_date BETWEEN ? AND ?";
            $params[] = $mStart;
            $params[] = $mEnd;
        }
        if ($status && $status !== 'All') {
            $sql .= " AND c.status = ?";
            $params[] = $status;
        }
        if ($category !== '' && $category !== 'All') {
            $sql .= " AND c.category = ?";
            $params[] = $category;
        }
        if ($claimType !== '' && $claimType !== 'All') {
            $sql .= " AND c.claim_type = ?";
            $params[] = $claimType;
        }

        $sql .= " ORDER BY CASE WHEN c.status = 'Pending' THEN 0 ELSE 1 END, c.expense_date DESC, c.id DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);

        echo json_encode([
            "success" => true,
            "data" => $stmt->fetchAll(PDO::FETCH_ASSOC),
            "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
            "settings" => getTenantExpenseSettings($pdo, $tenant_id),
        ]);
        break;

    case 'POST':
        $contentType = strtolower($_SERVER['CONTENT_TYPE'] ?? '');
        $isMultipart = strpos($contentType, 'multipart/form-data') !== false || !empty($_POST) || !empty($_FILES);
        $input = $isMultipart ? $_POST : (json_decode(file_get_contents("php://input"), true) ?: []);

        if ($action === 'settings') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can update expense policies."]);
                exit;
            }
            $saved = saveTenantExpenseSettings($pdo, $tenant_id, $input);
            echo json_encode(["success" => true, "data" => $saved, "message" => "Expense & travel policy saved."]);
            exit;
        }

        if ($action === 'bulk_action') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized for bulk review."]);
                exit;
            }
            $ids = $input['ids'] ?? [];
            $targetStatus = trim((string)($input['status'] ?? 'Approved'));
            $notes = $input['reviewer_notes'] ?? '';
            $payoutMode = $input['payout_mode'] ?? 'Direct Bank';
            if (!is_array($ids) || empty($ids)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Select at least one claim."]);
                exit;
            }
            $updated = 0;
            $errors = [];
            foreach ($ids as $cid) {
                $r = reviewExpenseClaim($pdo, $tenant_id, $cid, $current_user_id, $targetStatus, null, $notes, $payoutMode);
                if ($r['success']) $updated++;
                else $errors[] = $r['error'];
            }
            echo json_encode([
                "success" => $updated > 0,
                "count" => $updated,
                "message" => "{$updated} expense claim(s) marked {$targetStatus}.",
                "error" => $updated === 0 ? ($errors[0] ?? "No claims updated.") : null
            ]);
            exit;
        }

        // Submit new Expense / Travel / Mileage Claim
        $targetEmpId = $input['employee_id'] ?? null;
        if (!$is_admin_or_manager || empty($targetEmpId) || strtolower(trim((string)$targetEmpId)) === 'me') {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee profile linked to your user account."]);
                exit;
            }
            $targetEmpId = $current_emp_id;
        }

        $chkEmp = $pdo->prepare("SELECT id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $chkEmp->execute([intval($targetEmpId), $tenant_id]);
        if (!$chkEmp->fetch()) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found in this organization."]);
            exit;
        }

        $receiptInfo = handleExpenseReceiptUpload();
        if (is_array($receiptInfo) && isset($receiptInfo['error'])) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => $receiptInfo['error']]);
            exit;
        }

        if (!$is_admin_or_manager) {
            unset($input['auto_approve'], $input['bypass_receipt_check']);
        }

        $res = submitExpenseClaim($pdo, $tenant_id, $targetEmpId, $input, $receiptInfo);
        if (!$res['success']) {
            if ($receiptInfo && !empty($receiptInfo['path'])) {
                $full = __DIR__ . '/../../' . $receiptInfo['path'];
                if (file_exists($full)) @unlink($full);
            }
            http_response_code($res['status_code'] ?? 400);
        } else {
            http_response_code(201);
        }
        echo json_encode($res);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admin or Manager can review or settle claims."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = $input['id'] ?? null;
        $status = trim((string)($input['status'] ?? 'Approved'));
        $approvedAmt = array_key_exists('approved_amount', $input) ? $input['approved_amount'] : null;
        $notes = $input['reviewer_notes'] ?? '';
        $payoutMode = $input['payout_mode'] ?? null;
        $paidOn = $input['paid_on'] ?? null;

        $res = reviewExpenseClaim($pdo, $tenant_id, $id, $current_user_id, $status, $approvedAmt, $notes, $payoutMode, $paidOn);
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
            echo json_encode(["success" => false, "error" => "Claim ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("SELECT * FROM hrms_expense_claims WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$id, $tenant_id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Expense claim not found."]);
            exit;
        }
        if (!$is_admin_or_manager && intval($row['employee_id']) !== intval($current_emp_id)) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to delete this claim."]);
            exit;
        }
        if (!in_array($row['status'], ['Pending', 'Rejected'], true)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Only Pending or Rejected claims can be deleted."]);
            exit;
        }
        if (!$is_admin_or_manager && $row['status'] !== 'Pending') {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Employees can only withdraw Pending claims."]);
            exit;
        }

        if (!empty($row['receipt_path'])) {
            $full = __DIR__ . '/../../' . $row['receipt_path'];
            if (file_exists($full)) @unlink($full);
        }
        $del = $pdo->prepare("DELETE FROM hrms_expense_claims WHERE id = ? AND tenant_id = ?");
        $del->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Expense claim removed."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
