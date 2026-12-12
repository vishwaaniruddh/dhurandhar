<?php
// HRMS Offer Letters API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);

switch ($method) {
    case 'GET':
        $candidate_id = $_GET['candidate_id'] ?? null;
        $employee_id = $_GET['employee_id'] ?? null;
        $id = $_GET['id'] ?? null;

        $sql = "SELECT ol.*, 
            d.name as department_name, 
            des.name as designation_name,
            c.first_name as cand_first_name, c.last_name as cand_last_name, c.email as cand_email, c.phone as cand_phone,
            e.first_name as emp_first_name, e.last_name as emp_last_name, e.email as emp_email
            FROM hrms_offer_letters ol
            LEFT JOIN hrms_departments d ON ol.department_id = d.id
            LEFT JOIN hrms_designations des ON ol.designation_id = des.id
            LEFT JOIN hrms_candidates c ON ol.candidate_id = c.id
            LEFT JOIN hrms_employees e ON ol.employee_id = e.id
            WHERE ol.tenant_id = ?";
        $params = [$tenant_id];

        if ($id) {
            $sql .= " AND ol.id = ?";
            $params[] = $id;
        } elseif ($candidate_id) {
            $sql .= " AND ol.candidate_id = ?";
            $params[] = $candidate_id;
        } elseif ($employee_id) {
            $sql .= " AND ol.employee_id = ?";
            $params[] = $employee_id;
        }

        $sql .= " ORDER BY ol.created_at DESC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);

        if ($id || $candidate_id || $employee_id) {
            $record = $stmt->fetch();
            echo json_encode(["success" => true, "data" => $record ?: null]);
        } else {
            echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        }
        break;

    case 'POST':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to create offer letters."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $candidate_id = $input['candidate_id'] ?? null;
        $employee_id = $input['employee_id'] ?? null;
        $job_title = $input['job_title'] ?? '';
        $department_id = $input['department_id'] ?? null;
        $designation_id = $input['designation_id'] ?? null;
        $joining_date = $input['joining_date'] ?? null;
        $annual_ctc = floatval($input['annual_ctc'] ?? 0);
        $basic_monthly = floatval($input['basic_monthly'] ?? 0);
        $hra_monthly = floatval($input['hra_monthly'] ?? 0);
        $allowances_monthly = floatval($input['allowances_monthly'] ?? 0);
        $deductions_monthly = floatval($input['deductions_monthly'] ?? 0);
        $net_monthly = floatval($input['net_monthly'] ?? 0);
        $work_location = $input['work_location'] ?? 'Headquarters';
        $terms = $input['terms'] ?? '';
        $status = $input['status'] ?? 'Issued';

        // Check if an offer letter already exists for this candidate
        $check = null;
        if ($candidate_id) {
            $chk = $pdo->prepare("SELECT id FROM hrms_offer_letters WHERE candidate_id = ? AND tenant_id = ?");
            $chk->execute([$candidate_id, $tenant_id]);
            $check = $chk->fetch();
        }

        if ($check) {
            $stmt = $pdo->prepare("UPDATE hrms_offer_letters SET 
                job_title = ?, department_id = ?, designation_id = ?, joining_date = ?,
                annual_ctc = ?, basic_monthly = ?, hra_monthly = ?, allowances_monthly = ?, deductions_monthly = ?, net_monthly = ?,
                work_location = ?, terms = ?, status = ?
                WHERE id = ? AND tenant_id = ?");
            $stmt->execute([
                $job_title, $department_id, $designation_id, $joining_date,
                $annual_ctc, $basic_monthly, $hra_monthly, $allowances_monthly, $deductions_monthly, $net_monthly,
                $work_location, $terms, $status, $check['id'], $tenant_id
            ]);
            $offer_id = $check['id'];
        } else {
            $stmt = $pdo->prepare("INSERT INTO hrms_offer_letters 
                (candidate_id, employee_id, job_title, department_id, designation_id, joining_date, annual_ctc, basic_monthly, hra_monthly, allowances_monthly, deductions_monthly, net_monthly, work_location, terms, status, tenant_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $candidate_id, $employee_id, $job_title, $department_id, $designation_id, $joining_date,
                $annual_ctc, $basic_monthly, $hra_monthly, $allowances_monthly, $deductions_monthly, $net_monthly,
                $work_location, $terms, $status, $tenant_id
            ]);
            $offer_id = $pdo->lastInsertId();
        }

        // Also if candidate_id is provided and status is Issued, update candidate stage to 'Offered'
        if ($candidate_id && in_array($status, ['Issued', 'Accepted'])) {
            $updCand = $pdo->prepare("UPDATE hrms_candidates SET stage = 'Offered' WHERE id = ? AND tenant_id = ?");
            $updCand->execute([$candidate_id, $tenant_id]);
        }

        echo json_encode(["success" => true, "message" => "Offer letter saved.", "id" => $offer_id]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;
        $status = $input['status'] ?? null;

        if (!$id || !$status) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "ID and status are required."]);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE hrms_offer_letters SET status = ? WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$status, $id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Offer letter status updated to $status."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
