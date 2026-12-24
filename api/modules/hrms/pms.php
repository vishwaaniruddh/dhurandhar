<?php
// HRMS Performance Management System (PMS / Appraisals / OKRs) API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/pms_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsPmsSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

function resolveCurrentUserName($pdo, $userId) {
    if ($userId <= 0) return 'Team Member';
    $stmt = $pdo->prepare("SELECT CONCAT(first_name, ' ', last_name) FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$userId]);
    return trim((string)($stmt->fetchColumn() ?: '')) ?: "User #{$userId}";
}

switch ($method) {
    case 'GET':
        if ($action === 'cycles') {
            $stmt = $pdo->prepare("
                SELECT c.*,
                    (SELECT COUNT(*) FROM hrms_appraisal_reviews r WHERE r.cycle_id = c.id AND r.tenant_id = c.tenant_id) AS total_reviews,
                    (SELECT COUNT(*) FROM hrms_appraisal_reviews r WHERE r.cycle_id = c.id AND r.tenant_id = c.tenant_id AND r.status IN ('Completed', 'Acknowledged')) AS completed_reviews,
                    (SELECT COUNT(*) FROM hrms_okr_goals g WHERE g.cycle_id = c.id AND g.tenant_id = c.tenant_id) AS goals_count
                FROM hrms_appraisal_cycles c
                WHERE c.tenant_id = ?
                ORDER BY c.start_date DESC, c.id DESC
            ");
            $stmt->execute([$tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;
        }

        if ($action === 'goals') {
            if (!$is_admin_or_manager && !$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            $cycleId = !empty($_GET['cycle_id']) ? intval($_GET['cycle_id']) : null;
            $statusFilter = $_GET['status'] ?? '';

            $sql = "SELECT g.*,
                        CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                        e.emp_code,
                        d.name AS department_name,
                        c.name AS cycle_name
                    FROM hrms_okr_goals g
                    JOIN hrms_employees e ON g.employee_id = e.id AND e.tenant_id = g.tenant_id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = g.tenant_id
                    LEFT JOIN hrms_appraisal_cycles c ON g.cycle_id = c.id AND c.tenant_id = g.tenant_id
                    WHERE g.tenant_id = ?";
            $params = [$tenant_id];

            if ($empFilter) {
                $sql .= " AND g.employee_id = ?";
                $params[] = $empFilter;
            }
            if ($cycleId) {
                $sql .= " AND g.cycle_id = ?";
                $params[] = $cycleId;
            }
            if ($statusFilter !== '' && $statusFilter !== 'All') {
                $sql .= " AND g.status = ?";
                $params[] = $statusFilter;
            }
            $sql .= " ORDER BY g.updated_at DESC, g.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as &$r) {
                $r['key_results'] = !empty($r['key_results_json']) ? (json_decode($r['key_results_json'], true) ?: []) : [];
            }
            echo json_encode(["success" => true, "data" => $rows, "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null]);
            exit;
        }

        if ($action === 'reviews') {
            if (!$is_admin_or_manager && !$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            $cycleId = !empty($_GET['cycle_id']) ? intval($_GET['cycle_id']) : null;
            $statusFilter = $_GET['status'] ?? '';

            $sql = "SELECT r.*,
                        CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                        e.emp_code,
                        des.name AS designation_name,
                        d.name AS department_name,
                        CONCAT(m.first_name, ' ', m.last_name) AS reviewer_name,
                        c.name AS cycle_name,
                        c.okr_weightage,
                        c.competency_weightage,
                        c.self_review_deadline,
                        c.manager_review_deadline
                    FROM hrms_appraisal_reviews r
                    JOIN hrms_employees e ON r.employee_id = e.id AND e.tenant_id = r.tenant_id
                    LEFT JOIN hrms_designations des ON e.designation_id = des.id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = r.tenant_id
                    LEFT JOIN hrms_employees m ON r.reviewer_id = m.id
                    JOIN hrms_appraisal_cycles c ON r.cycle_id = c.id AND c.tenant_id = r.tenant_id
                    WHERE r.tenant_id = ?";
            $params = [$tenant_id];

            if ($empFilter) {
                $sql .= " AND r.employee_id = ?";
                $params[] = $empFilter;
            }
            if ($cycleId) {
                $sql .= " AND r.cycle_id = ?";
                $params[] = $cycleId;
            }
            if ($statusFilter !== '' && $statusFilter !== 'All') {
                $sql .= " AND r.status = ?";
                $params[] = $statusFilter;
            }
            $sql .= " ORDER BY r.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as &$r) {
                $r['competencies'] = !empty($r['competencies_json']) ? (json_decode($r['competencies_json'], true) ?: []) : [];
                $r['live_okr_pct'] = computeWeightedCycleOkrScore($pdo, $tenant_id, $r['cycle_id'], $r['employee_id']);
            }
            echo json_encode(["success" => true, "data" => $rows, "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null]);
            exit;
        }

        if ($action === 'feedback') {
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            if (!$is_admin_or_manager && !$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }

            $sql = "SELECT f.*,
                        CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                        e.emp_code
                    FROM hrms_pms_feedback f
                    JOIN hrms_employees e ON f.employee_id = e.id AND e.tenant_id = f.tenant_id
                    WHERE f.tenant_id = ?";
            $params = [$tenant_id];
            if ($empFilter) {
                $sql .= " AND f.employee_id = ?";
                $params[] = $empFilter;
            }
            if (!$is_admin_or_manager) {
                $sql .= " AND (f.is_private = 0 OR f.author_user_id = ?)";
                $params[] = $current_user_id;
            }
            $sql .= " ORDER BY f.created_at DESC, f.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;
        }

        // Default: summary KPIs + active cycles
        $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
            ? $current_emp_id
            : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
        $cycleId = !empty($_GET['cycle_id']) ? intval($_GET['cycle_id']) : null;

        $goalWhere = "tenant_id = ?" . ($empFilter ? " AND employee_id = " . intval($empFilter) : "") . ($cycleId ? " AND cycle_id = " . intval($cycleId) : "");
        $gStmt = $pdo->prepare("SELECT COUNT(*) AS total_goals,
                COALESCE(AVG(progress), 0) AS avg_progress,
                COALESCE(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) AS completed_goals,
                COALESCE(SUM(CASE WHEN status = 'At Risk' THEN 1 ELSE 0 END), 0) AS at_risk_goals
            FROM hrms_okr_goals WHERE $goalWhere");
        $gStmt->execute([$tenant_id]);
        $goalStats = $gStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $revWhere = "tenant_id = ?" . ($empFilter ? " AND employee_id = " . intval($empFilter) : "") . ($cycleId ? " AND cycle_id = " . intval($cycleId) : "");
        $rStmt = $pdo->prepare("SELECT COUNT(*) AS total_reviews,
                COALESCE(SUM(CASE WHEN status = 'Pending Self-Review' THEN 1 ELSE 0 END), 0) AS pending_self_reviews,
                COALESCE(SUM(CASE WHEN status = 'Pending Manager Review' THEN 1 ELSE 0 END), 0) AS pending_manager_reviews,
                COALESCE(SUM(CASE WHEN status IN ('Completed', 'Acknowledged') THEN 1 ELSE 0 END), 0) AS completed_reviews,
                COALESCE(AVG(final_rating), 0) AS avg_final_rating
            FROM hrms_appraisal_reviews WHERE $revWhere");
        $rStmt->execute([$tenant_id]);
        $revStats = $rStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $cStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_appraisal_cycles WHERE tenant_id = ? AND status = 'Active'");
        $cStmt->execute([$tenant_id]);

        $fStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_pms_feedback WHERE tenant_id = ?" . ($empFilter ? " AND employee_id = " . intval($empFilter) : ""));
        $fStmt->execute([$tenant_id]);

        echo json_encode([
            "success" => true,
            "data" => [
                "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
                "active_cycles" => intval($cStmt->fetchColumn()),
                "total_goals" => intval($goalStats['total_goals'] ?? 0),
                "avg_okr_progress" => round(floatval($goalStats['avg_progress'] ?? 0), 1),
                "completed_goals" => intval($goalStats['completed_goals'] ?? 0),
                "at_risk_goals" => intval($goalStats['at_risk_goals'] ?? 0),
                "total_reviews" => intval($revStats['total_reviews'] ?? 0),
                "pending_self_reviews" => intval($revStats['pending_self_reviews'] ?? 0),
                "pending_manager_reviews" => intval($revStats['pending_manager_reviews'] ?? 0),
                "completed_reviews" => intval($revStats['completed_reviews'] ?? 0),
                "avg_final_rating" => round(floatval($revStats['avg_final_rating'] ?? 0), 2),
                "feedback_count" => intval($fStmt->fetchColumn()),
            ]
        ]);
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'cycle') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can manage appraisal cycles."]);
                exit;
            }
            $id = intval($input['id'] ?? 0);
            $name = trim((string)($input['name'] ?? ''));
            $periodType = trim((string)($input['period_type'] ?? 'Annual')) ?: 'Annual';
            $startDate = trim((string)($input['start_date'] ?? date('Y-01-01')));
            $endDate = trim((string)($input['end_date'] ?? date('Y-12-31')));
            $selfDl = !empty($input['self_review_deadline']) ? trim((string)$input['self_review_deadline']) : null;
            $mgrDl = !empty($input['manager_review_deadline']) ? trim((string)$input['manager_review_deadline']) : null;
            $okrW = max(0, min(100, round(floatval($input['okr_weightage'] ?? 60), 2)));
            $compW = max(0, min(100, round(floatval($input['competency_weightage'] ?? 40), 2)));
            $status = trim((string)($input['status'] ?? 'Active')) ?: 'Active';

            if ($name === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Appraisal cycle name is required."]);
                exit;
            }

            if ($id > 0) {
                $upd = $pdo->prepare("UPDATE hrms_appraisal_cycles
                    SET name = ?, period_type = ?, start_date = ?, end_date = ?, self_review_deadline = ?, manager_review_deadline = ?,
                        okr_weightage = ?, competency_weightage = ?, status = ?
                    WHERE id = ? AND tenant_id = ?");
                $upd->execute([$name, $periodType, $startDate, $endDate, $selfDl, $mgrDl, $okrW, $compW, $status, $id, $tenant_id]);
                echo json_encode(["success" => true, "id" => $id, "message" => "Appraisal cycle updated."]);
            } else {
                $ins = $pdo->prepare("INSERT INTO hrms_appraisal_cycles
                    (tenant_id, name, period_type, start_date, end_date, self_review_deadline, manager_review_deadline, okr_weightage, competency_weightage, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $ins->execute([$tenant_id, $name, $periodType, $startDate, $endDate, $selfDl, $mgrDl, $okrW, $compW, $status]);
                $newCycleId = intval($pdo->lastInsertId());
                $enrolled = 0;
                if (!empty($input['launch_reviews'])) {
                    $enrolled = initializeReviewsForCycle($pdo, $tenant_id, $newCycleId, $input['employee_ids'] ?? []);
                }
                echo json_encode([
                    "success" => true,
                    "id" => $newCycleId,
                    "enrolled_count" => $enrolled,
                    "message" => $enrolled > 0
                        ? "Appraisal cycle created & {$enrolled} staff enrolled."
                        : "Appraisal cycle created."
                ]);
            }
            exit;
        }

        if ($action === 'launch_reviews') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized."]);
                exit;
            }
            $cid = intval($input['cycle_id'] ?? 0);
            if ($cid <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Cycle ID is required."]);
                exit;
            }
            $cnt = initializeReviewsForCycle($pdo, $tenant_id, $cid, $input['employee_ids'] ?? []);
            echo json_encode(["success" => true, "count" => $cnt, "message" => "{$cnt} employee review(s) initialized for this cycle."]);
            exit;
        }

        if ($action === 'goal') {
            $id = intval($input['id'] ?? 0);
            $empId = $input['employee_id'] ?? null;
            if (!$is_admin_or_manager || empty($empId) || strtolower(trim((string)$empId)) === 'me') {
                if (!$current_emp_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "No employee record linked to your account."]);
                    exit;
                }
                $empId = $current_emp_id;
            } else {
                $empId = intval($empId);
            }

            if ($id > 0) {
                $chk = $pdo->prepare("SELECT * FROM hrms_okr_goals WHERE id = ? AND tenant_id = ? LIMIT 1");
                $chk->execute([$id, $tenant_id]);
                $existing = $chk->fetch(PDO::FETCH_ASSOC);
                if (!$existing) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Goal not found."]);
                    exit;
                }
                if (!$is_admin_or_manager && intval($existing['employee_id']) !== intval($current_emp_id)) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Unauthorized to edit another employee's goal."]);
                    exit;
                }

                $title = isset($input['title']) && trim((string)$input['title']) !== '' ? mb_substr(trim((string)$input['title']), 0, 180) : $existing['title'];
                $desc = array_key_exists('description', $input) ? $input['description'] : $existing['description'];
                $category = isset($input['category']) ? trim((string)$input['category']) : $existing['category'];
                $weight = isset($input['weightage']) ? max(0, min(100, floatval($input['weightage']))) : floatval($existing['weightage']);
                $dueDate = array_key_exists('due_date', $input) ? ($input['due_date'] ?: null) : $existing['due_date'];
                $cycleId = array_key_exists('cycle_id', $input) ? (!empty($input['cycle_id']) ? intval($input['cycle_id']) : null) : $existing['cycle_id'];

                $krs = isset($input['key_results']) && is_array($input['key_results'])
                    ? $input['key_results']
                    : (!empty($existing['key_results_json']) ? json_decode($existing['key_results_json'], true) : []);
                $progress = computeOkrProgressFromKeyResults($krs, $input['progress'] ?? $existing['progress']);
                $status = isset($input['status']) && trim((string)$input['status']) !== ''
                    ? trim((string)$input['status'])
                    : ($progress >= 100 ? 'Completed' : ($progress > 0 ? 'In Progress' : 'Not Started'));

                $upd = $pdo->prepare("UPDATE hrms_okr_goals
                    SET cycle_id = ?, title = ?, description = ?, key_results_json = ?, category = ?, weightage = ?, progress = ?, due_date = ?, status = ?
                    WHERE id = ? AND tenant_id = ?");
                $upd->execute([
                    $cycleId, $title, $desc, !empty($krs) ? json_encode($krs) : null,
                    $category, $weight, $progress, $dueDate, $status, $id, $tenant_id
                ]);
                echo json_encode(["success" => true, "progress" => $progress, "status" => $status, "message" => "OKR goal updated."]);
            } else {
                $title = trim((string)($input['title'] ?? ''));
                if ($title === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Objective title is required."]);
                    exit;
                }
                $krs = isset($input['key_results']) && is_array($input['key_results']) ? $input['key_results'] : [];
                $progress = computeOkrProgressFromKeyResults($krs, $input['progress'] ?? 0);
                $status = trim((string)($input['status'] ?? ($progress >= 100 ? 'Completed' : ($progress > 0 ? 'In Progress' : 'Not Started'))));
                $ins = $pdo->prepare("INSERT INTO hrms_okr_goals
                    (tenant_id, cycle_id, employee_id, title, description, key_results_json, category, weightage, progress, due_date, status, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $ins->execute([
                    $tenant_id,
                    !empty($input['cycle_id']) ? intval($input['cycle_id']) : null,
                    intval($empId),
                    mb_substr($title, 0, 180),
                    $input['description'] ?? null,
                    !empty($krs) ? json_encode($krs) : null,
                    trim((string)($input['category'] ?? 'Delivery')) ?: 'Delivery',
                    max(0, min(100, floatval($input['weightage'] ?? 25))),
                    $progress,
                    !empty($input['due_date']) ? $input['due_date'] : null,
                    $status,
                    $current_user_id ?: null
                ]);
                echo json_encode(["success" => true, "id" => $pdo->lastInsertId(), "message" => "OKR goal created."]);
            }
            exit;
        }

        if ($action === 'self_review') {
            $revId = intval($input['id'] ?? 0);
            if ($revId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Review ID is required."]);
                exit;
            }
            $stmt = $pdo->prepare("SELECT * FROM hrms_appraisal_reviews WHERE id = ? AND tenant_id = ? LIMIT 1");
            $stmt->execute([$revId, $tenant_id]);
            $rev = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$rev) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Appraisal review not found."]);
                exit;
            }
            if (!$is_admin_or_manager && intval($rev['employee_id']) !== intval($current_emp_id)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized."]);
                exit;
            }
            $selfRating = max(1.0, min(5.0, round(floatval($input['self_rating'] ?? 4.0), 2)));
            $selfComments = trim((string)($input['self_comments'] ?? ''));
            $compsJson = isset($input['competencies']) && is_array($input['competencies'])
                ? json_encode($input['competencies'])
                : ($rev['competencies_json'] ?? null);
            $nextStatus = in_array($rev['status'], ['Completed', 'Acknowledged'], true) ? $rev['status'] : 'Pending Manager Review';

            $upd = $pdo->prepare("UPDATE hrms_appraisal_reviews
                SET self_rating = ?, self_comments = ?, competencies_json = ?, self_submitted_at = CURRENT_TIMESTAMP, status = ?
                WHERE id = ? AND tenant_id = ?");
            $upd->execute([$selfRating, $selfComments, $compsJson, $nextStatus, $revId, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Self-appraisal submitted."]);
            exit;
        }

        if ($action === 'manager_review') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can complete manager evaluations."]);
                exit;
            }
            $revId = intval($input['id'] ?? 0);
            $stmt = $pdo->prepare("SELECT r.*, c.okr_weightage, c.competency_weightage
                FROM hrms_appraisal_reviews r
                JOIN hrms_appraisal_cycles c ON r.cycle_id = c.id
                WHERE r.id = ? AND r.tenant_id = ? LIMIT 1");
            $stmt->execute([$revId, $tenant_id]);
            $rev = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$rev) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Appraisal review not found."]);
                exit;
            }

            $mgrRating = max(1.0, min(5.0, round(floatval($input['manager_rating'] ?? 4.0), 2)));
            $okrPct = computeWeightedCycleOkrScore($pdo, $tenant_id, $rev['cycle_id'], $rev['employee_id']);
            $outcome = computeFinalAppraisalOutcome(
                $okrPct,
                $mgrRating,
                floatval($rev['okr_weightage'] ?? 60),
                floatval($rev['competency_weightage'] ?? 40)
            );

            $hikePct = (isset($input['recommended_hike_pct']) && $input['recommended_hike_pct'] !== '' && is_numeric($input['recommended_hike_pct']))
                ? round(max(0, floatval($input['recommended_hike_pct'])), 2)
                : $outcome['suggested_hike_pct'];
            $promo = !empty($input['promotion_recommended']) ? 1 : 0;
            $compsJson = isset($input['competencies']) && is_array($input['competencies'])
                ? json_encode($input['competencies'])
                : ($rev['competencies_json'] ?? null);

            $upd = $pdo->prepare("UPDATE hrms_appraisal_reviews
                SET reviewer_id = COALESCE(reviewer_id, ?), okr_score_pct = ?, competencies_json = ?,
                    manager_rating = ?, manager_comments = ?, strengths = ?, areas_of_improvement = ?,
                    final_rating = ?, performance_band = ?, recommended_hike_pct = ?, promotion_recommended = ?,
                    status = 'Completed', reviewed_at = CURRENT_TIMESTAMP
                WHERE id = ? AND tenant_id = ?");
            $upd->execute([
                $current_emp_id ?: null,
                $outcome['okr_score_pct'],
                $compsJson,
                $mgrRating,
                trim((string)($input['manager_comments'] ?? '')),
                trim((string)($input['strengths'] ?? '')),
                trim((string)($input['areas_of_improvement'] ?? '')),
                $outcome['final_rating'],
                $outcome['performance_band'],
                $hikePct,
                $promo,
                $revId,
                $tenant_id
            ]);

            echo json_encode([
                "success" => true,
                "outcome" => $outcome,
                "message" => "Manager review completed ({$outcome['final_rating']}/5 • {$outcome['performance_band']})."
            ]);
            exit;
        }

        if ($action === 'acknowledge') {
            $revId = intval($input['id'] ?? 0);
            $stmt = $pdo->prepare("SELECT * FROM hrms_appraisal_reviews WHERE id = ? AND tenant_id = ? LIMIT 1");
            $stmt->execute([$revId, $tenant_id]);
            $rev = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$rev) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Review not found."]);
                exit;
            }
            if (!$is_admin_or_manager && intval($rev['employee_id']) !== intval($current_emp_id)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized."]);
                exit;
            }
            $upd = $pdo->prepare("UPDATE hrms_appraisal_reviews SET status = 'Acknowledged', acknowledged_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?");
            $upd->execute([$revId, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Appraisal acknowledged."]);
            exit;
        }

        if ($action === 'feedback') {
            $empId = intval($input['employee_id'] ?? $current_emp_id ?? 0);
            $msg = trim((string)($input['message'] ?? ''));
            if ($empId <= 0 || $msg === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Employee and message are required."]);
                exit;
            }
            $fbType = trim((string)($input['feedback_type'] ?? 'Kudos')) ?: 'Kudos';
            $isPrivate = ($is_admin_or_manager && !empty($input['is_private'])) ? 1 : 0;
            $authorName = resolveCurrentUserName($pdo, $current_user_id);

            $ins = $pdo->prepare("INSERT INTO hrms_pms_feedback (tenant_id, employee_id, author_user_id, author_name, feedback_type, message, is_private)
                VALUES (?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([$tenant_id, $empId, $current_user_id ?: null, $authorName, $fbType, $msg, $isPrivate]);
            echo json_encode(["success" => true, "id" => $pdo->lastInsertId(), "message" => "{$fbType} posted."]);
            exit;
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Unknown PMS action."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }
        if ($action === 'goal') {
            $stmt = $pdo->prepare("SELECT employee_id FROM hrms_okr_goals WHERE id = ? AND tenant_id = ? LIMIT 1");
            $stmt->execute([$id, $tenant_id]);
            $empOwner = $stmt->fetchColumn();
            if (!$empOwner) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Goal not found."]);
                exit;
            }
            if (!$is_admin_or_manager && intval($empOwner) !== intval($current_emp_id)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized."]);
                exit;
            }
            $pdo->prepare("DELETE FROM hrms_okr_goals WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "OKR goal deleted."]);
            exit;
        }
        if ($action === 'feedback') {
            if (!$is_admin_or_manager) {
                $stmt = $pdo->prepare("SELECT author_user_id FROM hrms_pms_feedback WHERE id = ? AND tenant_id = ? LIMIT 1");
                $stmt->execute([$id, $tenant_id]);
                if (intval($stmt->fetchColumn()) !== $current_user_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Unauthorized."]);
                    exit;
                }
            }
            $pdo->prepare("DELETE FROM hrms_pms_feedback WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Feedback deleted."]);
            exit;
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
