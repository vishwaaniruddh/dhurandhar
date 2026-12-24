<?php
// HRMS Interactive Org Chart, HR Policy Handbook & Training Hub API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/org_policies_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsOrgAndPolicySchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

function handleOrgAssetUpload($fieldName, $subFolder) {
    if (!isset($_FILES[$fieldName]) || $_FILES[$fieldName]['error'] === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    if ($_FILES[$fieldName]['error'] !== UPLOAD_ERR_OK) {
        return ["error" => "File upload failed (error code " . intval($_FILES[$fieldName]['error']) . ")."];
    }
    $size = intval($_FILES[$fieldName]['size'] ?? 0);
    if ($size <= 0 || $size > 12 * 1024 * 1024) {
        return ["error" => "File must be under 12 MB."];
    }
    $origName = basename((string)$_FILES[$fieldName]['name']);
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    $allowed = ['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp'];
    if (!in_array($ext, $allowed, true)) {
        return ["error" => "Unsupported file format. Allowed: PDF, DOC, DOCX, JPG, PNG, WEBP."];
    }
    $uploadDir = __DIR__ . '/../../uploads/' . $subFolder . '/';
    if (!is_dir($uploadDir)) mkdir($uploadDir, 0777, true);
    $cleanName = preg_replace('/[^a-zA-Z0-9._-]/', '_', $origName);
    $destFile = uniqid('hr_', true) . '_' . $cleanName;
    if (!move_uploaded_file($_FILES[$fieldName]['tmp_name'], $uploadDir . $destFile)) {
        return ["error" => "Failed to save uploaded file."];
    }
    return [
        'path' => 'uploads/' . $subFolder . '/' . $destFile,
        'name' => mb_substr($origName, 0, 180),
    ];
}

switch ($method) {
    case 'GET':
        if ($action === 'org_chart' || $action === '') {
            $deptFilter = !empty($_GET['department_id']) ? intval($_GET['department_id']) : null;
            $sql = "SELECT e.id, e.emp_code, e.first_name, e.last_name, e.email, e.phone, e.profile_photo,
                           e.department_id, e.designation_id, e.office_id, e.reporting_manager_id, e.status, e.employment_type,
                           d.name AS department_name,
                           des.name AS designation_name,
                           o.name AS office_name,
                           u.role AS user_role
                    FROM hrms_employees e
                    LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = e.tenant_id
                    LEFT JOIN hrms_designations des ON e.designation_id = des.id
                    LEFT JOIN hrms_offices o ON e.office_id = o.id AND o.tenant_id = e.tenant_id
                    LEFT JOIN users u ON e.user_id = u.id
                    WHERE e.tenant_id = ? AND e.status IN ('Active', 'On Probation')";
            $params = [$tenant_id];
            if ($deptFilter) {
                $sql .= " AND e.department_id = ?";
                $params[] = $deptFilter;
            }
            $sql .= " ORDER BY e.first_name ASC";

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $nodes = $stmt->fetchAll(PDO::FETCH_ASSOC);
            $tree = buildOrgChartTree($nodes);

            echo json_encode([
                "success" => true,
                "data" => [
                    "tree" => $tree,
                    "nodes" => $nodes,
                    "total_staff" => count($nodes),
                    "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
                ]
            ]);
            exit;
        }

        if ($action === 'policies') {
            $activeEmpStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_employees WHERE tenant_id = ? AND status IN ('Active', 'On Probation')");
            $activeEmpStmt->execute([$tenant_id]);
            $totalActiveStaff = intval($activeEmpStmt->fetchColumn());

            $sql = "SELECT p.*,
                        (SELECT COUNT(*) FROM hrms_policy_acks a WHERE a.policy_id = p.id AND a.tenant_id = p.tenant_id) AS ack_count
                    FROM hrms_policies p
                    WHERE p.tenant_id = ?";
            $params = [$tenant_id];
            if (!$is_admin_or_manager) {
                $sql .= " AND p.status = 'Published'";
            }
            if (!empty($_GET['category']) && $_GET['category'] !== 'All') {
                $sql .= " AND p.category = ?";
                $params[] = $_GET['category'];
            }
            $sql .= " ORDER BY p.updated_at DESC, p.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $policies = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $myAcks = [];
            if ($current_emp_id) {
                $aStmt = $pdo->prepare("SELECT policy_id, policy_version, acknowledged_at FROM hrms_policy_acks WHERE tenant_id = ? AND employee_id = ?");
                $aStmt->execute([$tenant_id, $current_emp_id]);
                foreach ($aStmt->fetchAll(PDO::FETCH_ASSOC) as $ar) {
                    $myAcks[intval($ar['policy_id'])] = $ar;
                }
            }

            foreach ($policies as &$pol) {
                $pid = intval($pol['id']);
                $myA = $myAcks[$pid] ?? null;
                $pol['my_acknowledged'] = (bool)$myA;
                $pol['my_acknowledged_at'] = $myA['acknowledged_at'] ?? null;
                $pol['total_active_staff'] = $totalActiveStaff;
            }

            echo json_encode([
                "success" => true,
                "data" => $policies,
                "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
                "total_active_staff" => $totalActiveStaff,
            ]);
            exit;
        }

        if ($action === 'trainings') {
            $sql = "SELECT t.*,
                        (SELECT COUNT(*) FROM hrms_training_enrollments te WHERE te.training_id = t.id AND te.tenant_id = t.tenant_id) AS enrolled_count,
                        (SELECT COUNT(*) FROM hrms_training_enrollments te WHERE te.training_id = t.id AND te.tenant_id = t.tenant_id AND te.status = 'Completed') AS completed_count
                    FROM hrms_trainings t
                    WHERE t.tenant_id = ?";
            $params = [$tenant_id];
            if (!$is_admin_or_manager) {
                $sql .= " AND t.status = 'Active'";
            }
            if (!empty($_GET['category']) && $_GET['category'] !== 'All') {
                $sql .= " AND t.category = ?";
                $params[] = $_GET['category'];
            }
            $sql .= " ORDER BY t.is_mandatory DESC, t.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $trainings = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $myMap = [];
            if ($current_emp_id) {
                $mStmt = $pdo->prepare("SELECT training_id, status, progress, completed_at FROM hrms_training_enrollments WHERE tenant_id = ? AND employee_id = ?");
                $mStmt->execute([$tenant_id, $current_emp_id]);
                foreach ($mStmt->fetchAll(PDO::FETCH_ASSOC) as $mr) {
                    $myMap[intval($mr['training_id'])] = $mr;
                }
            }

            foreach ($trainings as &$tr) {
                $tidKey = intval($tr['id']);
                $mine = $myMap[$tidKey] ?? null;
                $tr['my_status'] = $mine['status'] ?? 'Not Started';
                $tr['my_progress'] = intval($mine['progress'] ?? 0);
                $tr['my_completed_at'] = $mine['completed_at'] ?? null;
            }

            echo json_encode([
                "success" => true,
                "data" => $trainings,
                "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
            ]);
            exit;
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Unknown action."]);
        break;

    case 'POST':
    case 'PUT':
        $contentType = strtolower($_SERVER['CONTENT_TYPE'] ?? '');
        $isMultipart = strpos($contentType, 'multipart/form-data') !== false || !empty($_POST) || !empty($_FILES);
        $input = $isMultipart ? $_POST : (json_decode(file_get_contents("php://input"), true) ?: []);

        if ($action === 'assign_manager') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can update reporting lines."]);
                exit;
            }
            $empId = intval($input['employee_id'] ?? 0);
            $mgrId = !empty($input['reporting_manager_id']) ? intval($input['reporting_manager_id']) : null;
            $chk = validateManagerAssignment($pdo, $tenant_id, $empId, $mgrId);
            if (!$chk['success']) {
                http_response_code($chk['status_code'] ?? 400);
                echo json_encode($chk);
                exit;
            }
            $upd = $pdo->prepare("UPDATE hrms_employees SET reporting_manager_id = ? WHERE id = ? AND tenant_id = ?");
            $upd->execute([$chk['manager_id'], $empId, $tenant_id]);

            // Sync users.reports_to_user_id too
            try {
                $eUidStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
                $eUidStmt->execute([$empId, $tenant_id]);
                $empUid = $eUidStmt->fetchColumn();
                if ($empUid) {
                    $mgrUid = null;
                    if (!empty($chk['manager_id'])) {
                        $mUidStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
                        $mUidStmt->execute([intval($chk['manager_id']), $tenant_id]);
                        $foundMUid = $mUidStmt->fetchColumn();
                        if ($foundMUid && intval($foundMUid) !== intval($empUid)) {
                            $mgrUid = intval($foundMUid);
                        }
                    }
                    $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?")
                        ->execute([$mgrUid, intval($empUid), $tenant_id]);
                }
            } catch (\Throwable $e) {}

            echo json_encode(["success" => true, "message" => "Reporting manager updated."]);
            exit;
        }

        if ($action === 'policy') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can publish HR policies."]);
                exit;
            }
            $id = intval($input['id'] ?? 0);
            $title = trim((string)($input['title'] ?? ''));
            if ($title === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Policy title is required."]);
                exit;
            }
            $category = trim((string)($input['category'] ?? 'HR Policy')) ?: 'HR Policy';
            $version = trim((string)($input['version'] ?? '1.0')) ?: '1.0';
            $summaryText = trim((string)($input['summary'] ?? '')) ?: null;
            $content = $input['content'] ?? '';
            $requiresAck = !empty($input['requires_ack']) ? 1 : 0;
            $status = trim((string)($input['status'] ?? 'Published')) ?: 'Published';

            $upload = handleOrgAssetUpload('attachment', 'hrms_policies');
            if (is_array($upload) && isset($upload['error'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => $upload['error']]);
                exit;
            }

            if ($id > 0) {
                $sqlUpd = "UPDATE hrms_policies SET title = ?, category = ?, version = ?, summary = ?, content = ?, requires_ack = ?, status = ?";
                $params = [$title, $category, $version, $summaryText, $content, $requiresAck, $status];
                if ($upload) {
                    $sqlUpd .= ", attachment_path = ?, attachment_name = ?";
                    $params[] = $upload['path'];
                    $params[] = $upload['name'];
                }
                $sqlUpd .= " WHERE id = ? AND tenant_id = ?";
                $params[] = $id;
                $params[] = $tenant_id;
                $pdo->prepare($sqlUpd)->execute($params);
                echo json_encode(["success" => true, "id" => $id, "message" => "Policy updated."]);
            } else {
                $ins = $pdo->prepare("INSERT INTO hrms_policies
                    (tenant_id, title, category, version, summary, content, attachment_path, attachment_name, requires_ack, status, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $ins->execute([
                    $tenant_id, $title, $category, $version, $summaryText, $content,
                    $upload['path'] ?? null, $upload['name'] ?? null,
                    $requiresAck, $status, $current_user_id ?: null
                ]);
                echo json_encode(["success" => true, "id" => $pdo->lastInsertId(), "message" => "HR Policy published."]);
            }
            exit;
        }

        if ($action === 'ack_policy') {
            $empId = (!$is_admin_or_manager || empty($input['employee_id'])) ? $current_emp_id : intval($input['employee_id']);
            if (!$empId) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to your account."]);
                exit;
            }
            $res = acknowledgeHrmsPolicy($pdo, $tenant_id, $input['policy_id'] ?? 0, $empId);
            if (!$res['success']) http_response_code($res['status_code'] ?? 400);
            echo json_encode($res);
            exit;
        }

        if ($action === 'training') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can create training modules."]);
                exit;
            }
            $id = intval($input['id'] ?? 0);
            $title = trim((string)($input['title'] ?? ''));
            if ($title === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Training title is required."]);
                exit;
            }
            $category = trim((string)($input['category'] ?? 'Onboarding')) ?: 'Onboarding';
            $desc = $input['description'] ?? '';
            $contentUrl = trim((string)($input['content_url'] ?? '')) ?: null;
            $duration = max(5, intval($input['duration_minutes'] ?? 30));
            $mandatory = !empty($input['is_mandatory']) ? 1 : 0;
            $status = trim((string)($input['status'] ?? 'Active')) ?: 'Active';

            $upload = handleOrgAssetUpload('attachment', 'hrms_trainings');
            if (is_array($upload) && isset($upload['error'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => $upload['error']]);
                exit;
            }

            if ($id > 0) {
                $sqlUpd = "UPDATE hrms_trainings SET title = ?, category = ?, description = ?, content_url = ?, duration_minutes = ?, is_mandatory = ?, status = ?";
                $params = [$title, $category, $desc, $contentUrl, $duration, $mandatory, $status];
                if ($upload) {
                    $sqlUpd .= ", attachment_path = ?, attachment_name = ?";
                    $params[] = $upload['path'];
                    $params[] = $upload['name'];
                }
                $sqlUpd .= " WHERE id = ? AND tenant_id = ?";
                $params[] = $id;
                $params[] = $tenant_id;
                $pdo->prepare($sqlUpd)->execute($params);
                echo json_encode(["success" => true, "id" => $id, "message" => "Training course updated."]);
            } else {
                $ins = $pdo->prepare("INSERT INTO hrms_trainings
                    (tenant_id, title, category, description, content_url, attachment_path, attachment_name, duration_minutes, is_mandatory, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $ins->execute([
                    $tenant_id, $title, $category, $desc, $contentUrl,
                    $upload['path'] ?? null, $upload['name'] ?? null,
                    $duration, $mandatory, $status
                ]);
                $newId = intval($pdo->lastInsertId());
                $enrolled = 0;
                if (!empty($input['enroll_all'])) {
                    $enrolled = assignTrainingToEmployees($pdo, $tenant_id, $newId, []);
                }
                echo json_encode([
                    "success" => true,
                    "id" => $newId,
                    "enrolled_count" => $enrolled,
                    "message" => $enrolled > 0 ? "Training created & {$enrolled} staff enrolled." : "Training course created."
                ]);
            }
            exit;
        }

        if ($action === 'assign_training') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized."]);
                exit;
            }
            $trId = intval($input['training_id'] ?? 0);
            $cnt = assignTrainingToEmployees($pdo, $tenant_id, $trId, $input['employee_ids'] ?? []);
            echo json_encode(["success" => true, "count" => $cnt, "message" => "Enrolled {$cnt} employee(s)."]);
            exit;
        }

        if ($action === 'training_progress') {
            $empId = (!$is_admin_or_manager || empty($input['employee_id'])) ? $current_emp_id : intval($input['employee_id']);
            if (!$empId) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to your account."]);
                exit;
            }
            $res = updateHrmsTrainingProgress($pdo, $tenant_id, $input['training_id'] ?? 0, $empId, $input['progress'] ?? 100, $input['status'] ?? null);
            if (!$res['success']) http_response_code($res['status_code'] ?? 400);
            echo json_encode($res);
            exit;
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Unknown action."]);
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized."]);
            exit;
        }
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }
        if ($action === 'policy') {
            $pdo->prepare("DELETE FROM hrms_policy_acks WHERE policy_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            $pdo->prepare("DELETE FROM hrms_policies WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Policy deleted."]);
            exit;
        }
        if ($action === 'training') {
            $pdo->prepare("DELETE FROM hrms_training_enrollments WHERE training_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            $pdo->prepare("DELETE FROM hrms_trainings WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Training course deleted."]);
            exit;
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
