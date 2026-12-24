<?php
// HRMS Periodic Work Updates API (Settings, Submission w/ Image/Video & GPS, Team Feed & Overdue Compliance)
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/work_updates_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
$routePath = $_GET['route'] ?? '';

$user = requireAuth();
$userId = intval($user['id']);
$userRole = $user['role'] ?? 'Employee';
$isAdminOrManager = in_array($userRole, ['Admin', 'Manager', 'Superadmin'], true);

$tenant_id = ($userRole === 'Superadmin' && isset($_GET['tenant_id']))
    ? intval($_GET['tenant_id'])
    : intval($user['tenant_id'] ?: getTenantId());

ensureWorkUpdatesSchema($pdo);
$currentEmpId = getCurrentEmployeeId($pdo, $tenant_id);

if (strpos($routePath, 'work-updates/settings') !== false && empty($action)) {
    $action = 'settings';
}

try {
    switch ($method) {
        case 'GET':
            if ($action === 'settings') {
                $settings = getWorkUpdateSettings($pdo, $tenant_id);
                echo json_encode(["success" => true, "data" => $settings]);
                exit;
            }

            if ($action === 'status') {
                $settings = getWorkUpdateSettings($pdo, $tenant_id);
                $status = computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings, true);
                echo json_encode(["success" => true, "data" => $status]);
                exit;
            }

            if ($action === 'compliance') {
                if (!$isAdminOrManager) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Admin or Manager access required."]);
                    exit;
                }

                $settings = getWorkUpdateSettings($pdo, $tenant_id);
                $targetDate = $_GET['date'] ?? date('Y-m-d');
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) {
                    $targetDate = date('Y-m-d');
                }
                $isToday = ($targetDate === date('Y-m-d'));

                // Fetch active users in tenant (joined optionally with employee profile)
                $uStmt = $pdo->prepare("
                    SELECT u.id AS user_id, u.first_name, u.last_name, u.email, u.role, u.profile_photo,
                           COALESCE(u.is_active, 1) AS is_active,
                           e.id AS employee_id, e.emp_code, des.name AS designation, d.name AS department_name
                    FROM users u
                    LEFT JOIN hrms_employees e ON e.user_id = u.id AND e.tenant_id = ?
                    LEFT JOIN hrms_departments d ON e.department_id = d.id
                    LEFT JOIN hrms_designations des ON e.designation_id = des.id
                    WHERE u.tenant_id = ?
                      AND u.role != 'Superadmin'
                      AND COALESCE(u.is_active, 1) = 1
                    ORDER BY u.first_name ASC, u.last_name ASC
                ");
                $uStmt->execute([$tenant_id, $tenant_id]);
                $usersList = $uStmt->fetchAll(PDO::FETCH_ASSOC);

                // Fetch all updates on target date for tenant
                $upStmt = $pdo->prepare("
                    SELECT * FROM hrms_work_updates
                    WHERE tenant_id = ? AND DATE(submitted_at) = ?
                    ORDER BY submitted_at DESC, id DESC
                ");
                $upStmt->execute([$tenant_id, $targetDate]);
                $dayUpdates = $upStmt->fetchAll(PDO::FETCH_ASSOC);

                $byUser = [];
                foreach ($dayUpdates as $uRow) {
                    $uidKey = intval($uRow['user_id']);
                    if (!isset($byUser[$uidKey])) {
                        $byUser[$uidKey] = [];
                    }
                    $byUser[$uidKey][] = $uRow;
                }

                $staffRows = [];
                $compliantCount = 0;
                $overdueCount = 0;
                $submittedStaffCount = 0;
                $totalUpdates = 0;

                foreach ($usersList as $u) {
                    $uidVal = intval($u['user_id']);
                    if (!isWorkUpdateApplicableToRole($u['role'], $settings['applies_to'])) {
                        continue;
                    }

                    $listForUser = $byUser[$uidVal] ?? [];
                    $countForUser = count($listForUser);
                    $latestForUser = $countForUser > 0 ? $listForUser[0] : null;
                    $totalUpdates += $countForUser;
                    if ($countForUser > 0) $submittedStaffCount++;

                    $dayCtx = getUserWorkDayAttendanceContext($pdo, $tenant_id, $uidVal, $targetDate);
                    $skipLeave = !array_key_exists('skip_on_leave_holiday', $settings) || !empty($settings['skip_on_leave_holiday']);
                    $reqClockIn = !array_key_exists('require_clockin', $settings) || !empty($settings['require_clockin']);

                    if ($isToday) {
                        // Evaluate without spamming notifications during passive compliance view
                        $eval = computeUserWorkUpdateStatus($pdo, $tenant_id, $uidVal, $u['role'], $settings, false);
                        $stCode = $eval['status_code'];
                        $minsOverdue = $eval['minutes_overdue'];
                        $minsRem = $eval['minutes_remaining'];
                        $nextDue = $eval['next_due_at'];
                    } else {
                        if ($countForUser > 0) {
                            $stCode = 'submitted';
                        } elseif ($skipLeave && $dayCtx['on_leave'] && !$dayCtx['clocked_in']) {
                            $stCode = 'on_leave';
                        } elseif ($skipLeave && $dayCtx['is_holiday'] && !$dayCtx['clocked_in']) {
                            $stCode = 'holiday';
                        } elseif ($skipLeave && ($dayCtx['is_absent'] || $dayCtx['is_week_off']) && !$dayCtx['clocked_in']) {
                            $stCode = $dayCtx['is_week_off'] ? 'non_working_day' : 'absent';
                        } elseif ($reqClockIn && !$dayCtx['clocked_in'] && !$dayCtx['is_marked_present']) {
                            $stCode = 'not_clocked_in';
                        } else {
                            $stCode = 'missed';
                        }
                        $minsOverdue = 0;
                        $minsRem = null;
                        $nextDue = null;
                    }

                    if ($stCode === 'overdue' || $stCode === 'missed') {
                        $overdueCount++;
                    } elseif ($countForUser > 0 || $stCode === 'up_to_date' || $stCode === 'clocked_out') {
                        $compliantCount++;
                    }

                    $staffRows[] = [
                        'user_id' => $uidVal,
                        'employee_id' => $u['employee_id'] ? intval($u['employee_id']) : null,
                        'full_name' => trim(($u['first_name'] ?? '') . ' ' . ($u['last_name'] ?? '')) ?: ($u['email'] ?? "User #$uidVal"),
                        'email' => $u['email'],
                        'role' => $u['role'],
                        'emp_code' => $u['emp_code'],
                        'designation' => $u['designation'],
                        'department_name' => $u['department_name'],
                        'profile_photo' => $u['profile_photo'],
                        'updates_count' => $countForUser,
                        'status_code' => $stCode,
                        'on_leave' => (bool)$dayCtx['on_leave'],
                        'leave_reason' => $dayCtx['leave_reason'],
                        'is_holiday' => (bool)$dayCtx['is_holiday'],
                        'clocked_in' => (bool)($dayCtx['clocked_in'] || $dayCtx['is_marked_present']),
                        'clocked_out' => (bool)$dayCtx['clocked_out'],
                        'clock_in_time' => $dayCtx['clock_in_time'],
                        'clock_out_time' => $dayCtx['clock_out_time'],
                        'minutes_overdue' => $minsOverdue,
                        'minutes_remaining' => $minsRem,
                        'next_due_at' => $nextDue,
                        'latest_update' => $latestForUser,
                    ];
                }

                echo json_encode([
                    "success" => true,
                    "data" => [
                        "date" => $targetDate,
                        "settings" => $settings,
                        "summary" => [
                            "total_staff" => count($staffRows),
                            "submitted_staff_count" => $submittedStaffCount,
                            "compliant_count" => $compliantCount,
                            "overdue_count" => $overdueCount,
                            "total_updates" => $totalUpdates,
                        ],
                        "staff" => $staffRows,
                    ]
                ]);
                exit;
            }

            // Default GET: Feed of work updates with filters
            $date = $_GET['date'] ?? '';
            $fromDate = $_GET['from_date'] ?? '';
            $toDate = $_GET['to_date'] ?? '';
            $filterUserId = isset($_GET['user_id']) && $_GET['user_id'] !== '' ? intval($_GET['user_id']) : 0;
            $filterEmpId = isset($_GET['employee_id']) && $_GET['employee_id'] !== '' ? intval($_GET['employee_id']) : 0;
            $mediaType = trim($_GET['media_type'] ?? '');
            $search = trim($_GET['search'] ?? '');
            $mineOnly = !empty($_GET['mine']) && $_GET['mine'] !== '0';
            $limit = isset($_GET['limit']) ? min(200, max(1, intval($_GET['limit']))) : 60;

            $conditions = ["w.tenant_id = ?"];
            $params = [$tenant_id];

            if (!$isAdminOrManager || $mineOnly) {
                $conditions[] = "w.user_id = ?";
                $params[] = $userId;
            } elseif ($filterUserId > 0) {
                $conditions[] = "w.user_id = ?";
                $params[] = $filterUserId;
            } elseif ($filterEmpId > 0) {
                $conditions[] = "w.employee_id = ?";
                $params[] = $filterEmpId;
            }

            if (!empty($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
                $conditions[] = "DATE(w.submitted_at) = ?";
                $params[] = $date;
            } else {
                if (!empty($fromDate) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fromDate)) {
                    $conditions[] = "DATE(w.submitted_at) >= ?";
                    $params[] = $fromDate;
                }
                if (!empty($toDate) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $toDate)) {
                    $conditions[] = "DATE(w.submitted_at) <= ?";
                    $params[] = $toDate;
                }
            }

            if ($mediaType === 'image' || $mediaType === 'video') {
                $conditions[] = "w.media_type = ?";
                $params[] = $mediaType;
            } elseif ($mediaType === 'any') {
                $conditions[] = "w.media_path IS NOT NULL AND w.media_path != ''";
            } elseif ($mediaType === 'location') {
                $conditions[] = "w.latitude IS NOT NULL AND w.longitude IS NOT NULL";
            }

            if (!empty($search)) {
                $conditions[] = "(w.note_text LIKE ? OR w.address LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ? OR e.emp_code LIKE ?)";
                $like = "%{$search}%";
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
            }

            $whereSql = implode(' AND ', $conditions);
            $stmt = $pdo->prepare("
                SELECT w.*,
                       CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')) AS user_name,
                       u.email AS user_email,
                       u.role AS user_role,
                       u.profile_photo,
                       e.emp_code,
                       des.name AS designation,
                       d.name AS department_name
                FROM hrms_work_updates w
                LEFT JOIN users u ON w.user_id = u.id
                LEFT JOIN hrms_employees e ON w.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                WHERE {$whereSql}
                ORDER BY w.submitted_at DESC, w.id DESC
                LIMIT {$limit}
            ");
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($rows as &$r) {
                $r['user_name'] = trim($r['user_name'] ?? '') ?: ($r['user_email'] ?? "User #{$r['user_id']}");
                $r['is_late'] = (bool)intval($r['is_late']);
                $r['is_mandatory_snapshot'] = (bool)intval($r['is_mandatory_snapshot']);
                $r['media_url'] = $r['media_path'] ?: null;
            }
            unset($r);

            $settings = getWorkUpdateSettings($pdo, $tenant_id);
            $myStatus = computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings, true);

            echo json_encode([
                "success" => true,
                "data" => $rows,
                "settings" => $settings,
                "my_status" => $myStatus,
            ]);
            break;

        case 'POST':
        case 'PUT':
            if ($action === 'settings') {
                if (!$isAdminOrManager) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Only Admins or Managers can update Work Update policies."]);
                    exit;
                }

                $input = json_decode(file_get_contents('php://input'), true);
                if (!is_array($input)) {
                    $input = $_POST;
                }

                // Ensure row exists first
                getWorkUpdateSettings($pdo, $tenant_id);

                $enabled = !empty($input['enabled']) ? 1 : 0;
                $intervalMinutes = max(1, min(1440, intval($input['interval_minutes'] ?? 120)));
                $isMandatory = isset($input['is_mandatory']) ? (!empty($input['is_mandatory']) ? 1 : 0) : 1;
                $requireText = isset($input['require_text']) ? (!empty($input['require_text']) ? 1 : 0) : 1;
                $allowMedia = isset($input['allow_media']) ? (!empty($input['allow_media']) ? 1 : 0) : 1;
                $requireMedia = ($allowMedia && !empty($input['require_media'])) ? 1 : 0;
                $allowedMediaTypes = in_array(($input['allowed_media_types'] ?? 'image,video'), ['image,video', 'image', 'video'], true)
                    ? $input['allowed_media_types']
                    : 'image,video';
                $requireLocation = isset($input['require_location']) ? (!empty($input['require_location']) ? 1 : 0) : 1;

                $workStart = trim($input['work_start_time'] ?? '09:30');
                if (preg_match('/^\d{2}:\d{2}$/', $workStart)) $workStart .= ':00';
                if (!preg_match('/^\d{2}:\d{2}:\d{2}$/', $workStart)) $workStart = '09:30:00';

                $workEnd = trim($input['work_end_time'] ?? '18:30');
                if (preg_match('/^\d{2}:\d{2}$/', $workEnd)) $workEnd .= ':00';
                if (!preg_match('/^\d{2}:\d{2}:\d{2}$/', $workEnd)) $workEnd = '18:30:00';

                $workingDays = trim($input['working_days'] ?? 'Mon,Tue,Wed,Thu,Fri,Sat');
                if (empty($workingDays)) $workingDays = 'Mon,Tue,Wed,Thu,Fri,Sat';

                $appliesTo = in_array(($input['applies_to'] ?? 'everyone'), ['everyone', 'staff_and_managers', 'employees_only'], true)
                    ? $input['applies_to']
                    : 'everyone';
                $notifyOnOverdue = isset($input['notify_on_overdue']) ? (!empty($input['notify_on_overdue']) ? 1 : 0) : 1;
                $graceMinutes = max(0, min(180, intval($input['grace_minutes'] ?? 0)));
                $requireClockin = isset($input['require_clockin']) ? (!empty($input['require_clockin']) ? 1 : 0) : 1;
                $skipOnLeaveHoliday = isset($input['skip_on_leave_holiday']) ? (!empty($input['skip_on_leave_holiday']) ? 1 : 0) : 1;

                $upd = $pdo->prepare("
                    UPDATE hrms_work_update_settings
                    SET enabled = ?,
                        interval_minutes = ?,
                        is_mandatory = ?,
                        require_text = ?,
                        allow_media = ?,
                        require_media = ?,
                        allowed_media_types = ?,
                        require_location = ?,
                        work_start_time = ?,
                        work_end_time = ?,
                        working_days = ?,
                        applies_to = ?,
                        notify_on_overdue = ?,
                        grace_minutes = ?,
                        require_clockin = ?,
                        skip_on_leave_holiday = ?,
                        updated_by = ?
                    WHERE tenant_id = ?
                ");
                $upd->execute([
                    $enabled,
                    $intervalMinutes,
                    $isMandatory,
                    $requireText,
                    $allowMedia,
                    $requireMedia,
                    $allowedMediaTypes,
                    $requireLocation,
                    $workStart,
                    $workEnd,
                    $workingDays,
                    $appliesTo,
                    $notifyOnOverdue,
                    $graceMinutes,
                    $requireClockin,
                    $skipOnLeaveHoliday,
                    $userId,
                    $tenant_id,
                ]);

                $saved = getWorkUpdateSettings($pdo, $tenant_id);
                echo json_encode([
                    "success" => true,
                    "message" => "Work Update policy saved successfully.",
                    "data" => $saved,
                ]);
                exit;
            }

            if ($action === 'nudge') {
                if (!$isAdminOrManager) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Admin or Manager access required."]);
                    exit;
                }

                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $targetUserId = isset($input['user_id']) ? intval($input['user_id']) : 0;
                $settings = getWorkUpdateSettings($pdo, $tenant_id);

                if ($targetUserId > 0) {
                    $targets = [$targetUserId];
                } else {
                    $uStmt = $pdo->prepare("
                        SELECT id, role FROM users
                        WHERE tenant_id = ? AND role != 'Superadmin' AND COALESCE(is_active, 1) = 1
                    ");
                    $uStmt->execute([$tenant_id]);
                    $targets = [];
                    foreach ($uStmt->fetchAll(PDO::FETCH_ASSOC) as $u) {
                        if (!isWorkUpdateApplicableToRole($u['role'], $settings['applies_to'])) continue;
                        $st = computeUserWorkUpdateStatus($pdo, $tenant_id, $u['id'], $u['role'], $settings, false);
                        if (in_array($st['status_code'], ['on_leave', 'holiday', 'absent', 'non_working_day', 'not_clocked_in', 'clocked_out', 'outside_hours', 'disabled', 'not_applicable'], true)) {
                            continue;
                        }
                        if (!empty($st['is_due']) || intval($st['today_count']) === 0) {
                            $targets[] = intval($u['id']);
                        }
                    }
                }

                $sent = 0;
                $intervalLabel = $settings['interval_label'] ?? formatWorkUpdateIntervalLabel($settings['interval_minutes'] ?? 120);
                $senderName = trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? '')) ?: 'HR Admin';

                foreach ($targets as $uidTarget) {
                    $ins = $pdo->prepare("
                        INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                        VALUES (?, ?, 'work_update_due', ?, ?, '/feature/hrms/work-updates', 'hrms_work_update_nudge', NULL, 0, NOW())
                    ");
                    $ins->execute([
                        $tenant_id,
                        $uidTarget,
                        !empty($settings['is_mandatory']) ? 'Mandatory Work Update Requested' : 'Work Update Requested',
                        "{$senderName} reminded you to submit your periodic work update ({$intervalLabel}). Please share your progress now."
                    ]);
                    $sent++;
                }

                echo json_encode([
                    "success" => true,
                    "notified_count" => $sent,
                    "message" => $sent > 0 ? "Reminder sent to {$sent} staff member(s)." : "All eligible staff are up to date."
                ]);
                exit;
            }

            // Default POST: Submit a Work Update (supports multipart/form-data and JSON)
            $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
            $isJson = stripos($contentType, 'application/json') !== false;
            $input = $isJson ? (json_decode(file_get_contents('php://input'), true) ?: []) : $_POST;

            $settings = getWorkUpdateSettings($pdo, $tenant_id);
            $statusBefore = computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings, false);

            $noteText = trim((string)($input['note_text'] ?? $input['note'] ?? $input['description'] ?? ''));
            $latRaw = $input['latitude'] ?? $input['lat'] ?? null;
            $lngRaw = $input['longitude'] ?? $input['lng'] ?? null;
            $accRaw = $input['accuracy'] ?? null;
            $address = trim((string)($input['address'] ?? ''));
            $source = in_array(($input['source'] ?? 'web'), ['web', 'mobile'], true) ? $input['source'] : 'web';

            $latitude = ($latRaw !== null && $latRaw !== '' && is_numeric($latRaw)) ? round(floatval($latRaw), 7) : null;
            $longitude = ($lngRaw !== null && $lngRaw !== '' && is_numeric($lngRaw)) ? round(floatval($lngRaw), 7) : null;
            $accuracy = ($accRaw !== null && $accRaw !== '' && is_numeric($accRaw)) ? floatval($accRaw) : null;

            // Inspect uploaded media file (field 'media' or 'file')
            $uploadedFile = null;
            if (!empty($_FILES['media']['name'])) {
                $uploadedFile = $_FILES['media'];
            } elseif (!empty($_FILES['file']['name'])) {
                $uploadedFile = $_FILES['file'];
            }

            $mediaPath = null;
            $mediaType = null;
            $mediaName = null;
            $mediaMime = null;
            $mediaSize = null;

            if ($uploadedFile) {
                $errCode = intval($uploadedFile['error'] ?? UPLOAD_ERR_NO_FILE);
                if ($errCode === UPLOAD_ERR_INI_SIZE || $errCode === UPLOAD_ERR_FORM_SIZE) {
                    http_response_code(400);
                    echo json_encode([
                        "success" => false,
                        "error" => "Uploaded media exceeds server size limit. Please choose a shorter video or compressed image."
                    ]);
                    exit;
                }
                if ($errCode !== UPLOAD_ERR_OK) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "File upload failed (error code {$errCode})."]);
                    exit;
                }

                if (empty($settings['allow_media'])) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Media attachments are disabled by tenant policy."]);
                    exit;
                }

                $origName = basename($uploadedFile['name']);
                $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
                $imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'];
                $videoExts = ['mp4', 'mov', 'webm', 'm4v', '3gp', 'mkv', 'avi'];

                $detectedMime = $uploadedFile['type'] ?? '';
                if (function_exists('finfo_open') && is_uploaded_file($uploadedFile['tmp_name'])) {
                    $finfo = @finfo_open(FILEINFO_MIME_TYPE);
                    if ($finfo) {
                        $m = @finfo_file($finfo, $uploadedFile['tmp_name']);
                        if ($m) $detectedMime = $m;
                        @finfo_close($finfo);
                    }
                }

                if (in_array($ext, $imageExts, true) || stripos($detectedMime, 'image/') === 0) {
                    $mediaType = 'image';
                } elseif (in_array($ext, $videoExts, true) || stripos($detectedMime, 'video/') === 0) {
                    $mediaType = 'video';
                } else {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Only image and video files are supported for work updates."]);
                    exit;
                }

                $allowedTypes = array_map('trim', explode(',', $settings['allowed_media_types'] ?? 'image,video'));
                if (!in_array($mediaType, $allowedTypes, true)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Only {$settings['allowed_media_types']} attachments are allowed by policy."]);
                    exit;
                }

                $uploadDir = __DIR__ . '/../../uploads/hrms_work_updates/';
                if (!is_dir($uploadDir)) {
                    mkdir($uploadDir, 0775, true);
                }

                $safeExt = preg_replace('/[^a-z0-9]/', '', $ext) ?: ($mediaType === 'video' ? 'mp4' : 'jpg');
                $newFileName = 'wu_' . $tenant_id . '_' . $userId . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $safeExt;
                $destPath = $uploadDir . $newFileName;

                if (!move_uploaded_file($uploadedFile['tmp_name'], $destPath)) {
                    http_response_code(500);
                    echo json_encode(["success" => false, "error" => "Failed to save uploaded media on server."]);
                    exit;
                }

                $mediaPath = 'uploads/hrms_work_updates/' . $newFileName;
                $mediaName = substr($origName, 0, 250);
                $mediaMime = substr((string)$detectedMime, 0, 120);
                $mediaSize = intval($uploadedFile['size'] ?? filesize($destPath));
            }

            // Enforce configurable policy rules cleanly
            if (!empty($settings['require_text']) && $noteText === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Please enter a work update note."]);
                exit;
            }
            if (!empty($settings['allow_media']) && !empty($settings['require_media']) && !$mediaPath) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Photo or video proof is required by your organization policy."]);
                exit;
            }
            if (!empty($settings['require_location']) && ($latitude === null || $longitude === null)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "GPS location is required for submitting a work update."]);
                exit;
            }
            if ($noteText === '' && !$mediaPath && ($latitude === null || $longitude === null)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Please provide a work note, media upload, or GPS location."]);
                exit;
            }

            $submittedAt = date('Y-m-d H:i:s');
            $isLate = !empty($statusBefore['is_due']) ? 1 : 0;
            $slotLabel = date('H:i', strtotime($submittedAt));

            $ins = $pdo->prepare("
                INSERT INTO hrms_work_updates
                (tenant_id, user_id, employee_id, note_text, media_path, media_type, media_name, media_mime, media_size, latitude, longitude, accuracy, address, is_mandatory_snapshot, interval_minutes_snapshot, slot_label, is_late, source, submitted_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $ins->execute([
                $tenant_id,
                $userId,
                $currentEmpId,
                $noteText !== '' ? $noteText : null,
                $mediaPath,
                $mediaType,
                $mediaName,
                $mediaMime,
                $mediaSize,
                $latitude,
                $longitude,
                $accuracy,
                $address !== '' ? substr($address, 0, 495) : null,
                !empty($settings['is_mandatory']) ? 1 : 0,
                intval($settings['interval_minutes'] ?? 120),
                $slotLabel,
                $isLate,
                $source,
                $submittedAt,
            ]);

            $newId = intval($pdo->lastInsertId());

            // Clear unread overdue reminders once user submits update
            markWorkUpdateNotificationsRead($pdo, $tenant_id, $userId);

            $rowStmt = $pdo->prepare("
                SELECT w.*,
                       CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')) AS user_name,
                       u.email AS user_email,
                       u.role AS user_role,
                       e.emp_code
                FROM hrms_work_updates w
                LEFT JOIN users u ON w.user_id = u.id
                LEFT JOIN hrms_employees e ON w.employee_id = e.id
                WHERE w.id = ?
            ");
            $rowStmt->execute([$newId]);
            $savedRow = $rowStmt->fetch(PDO::FETCH_ASSOC);
            if ($savedRow) {
                $savedRow['user_name'] = trim($savedRow['user_name'] ?? '') ?: ($savedRow['user_email'] ?? "User #{$userId}");
                $savedRow['media_url'] = $savedRow['media_path'] ?: null;
                $savedRow['is_late'] = (bool)intval($savedRow['is_late']);
            }

            $freshStatus = computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings, false);

            echo json_encode([
                "success" => true,
                "message" => "Work update posted successfully.",
                "data" => $savedRow,
                "my_status" => $freshStatus,
            ]);
            break;

        case 'DELETE':
            $id = intval($_GET['id'] ?? 0);
            if ($id <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Work update ID required."]);
                exit;
            }

            $chk = $pdo->prepare("SELECT id, user_id, media_path FROM hrms_work_updates WHERE id = ? AND tenant_id = ? LIMIT 1");
            $chk->execute([$id, $tenant_id]);
            $existing = $chk->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Work update not found."]);
                exit;
            }

            if (!$isAdminOrManager && intval($existing['user_id']) !== $userId) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "You can only delete your own work updates."]);
                exit;
            }

            if (!empty($existing['media_path'])) {
                $fileOnDisk = __DIR__ . '/../../' . ltrim($existing['media_path'], '/');
                if (is_file($fileOnDisk)) {
                    @unlink($fileOnDisk);
                }
            }

            $pdo->prepare("DELETE FROM hrms_work_updates WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Work update removed."]);
            break;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed."]);
            break;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
}
