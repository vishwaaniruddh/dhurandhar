<?php
// notifications.php - High-End In-App Notification Center API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/../../core/fcm_helper.php';
require_once __DIR__ . '/../../core/approval_helper.php';
require_once __DIR__ . '/../hrms/work_updates_helper.php';
require_once __DIR__ . '/../hrms/attendance_alerts_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

$user = requireAuth();
$userId = intval($user['id']);
$userRole = $user['role'] ?? 'Sales Associate';
$userFullName = trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? ''));
if (empty($userFullName)) $userFullName = $user['email'] ?? "User #{$userId}";

$tenant_id = ($userRole === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id'] ?? 1);

try {
    switch ($method) {
        case 'GET':
            $unreadOnly = !empty($_GET['unread_only']) && $_GET['unread_only'] !== '0';
            $category = isset($_GET['category']) ? strtolower(trim($_GET['category'])) : 'all';
            $search = isset($_GET['search']) ? trim($_GET['search']) : '';
            $limit = isset($_GET['limit']) ? min(100, max(1, intval($_GET['limit']))) : 50;

            // Opportunistically purge any broken legacy mock notifications (e.g. referencing broken route /feature/leads/table)
            purgeLegacyDummyNotifications($pdo, $tenant_id, $userId);

            // Check whether tenant actually licenses HRMS; purge stale HRMS alerts for non-HRMS tenants
            $hrmsEnabledStmt = $pdo->prepare("SELECT 1 FROM tenant_apps WHERE tenant_id = ? AND LOWER(TRIM(app_id)) = 'hrms' LIMIT 1");
            $hrmsEnabledStmt->execute([$tenant_id]);
            $hasHrmsModule = (bool)$hrmsEnabledStmt->fetchColumn();
            if ($hasHrmsModule) {
                // Opportunistically evaluate periodic HRMS Work Update overdue reminders & +15m missed attendance alerts
                evaluateAndEmitWorkUpdateNotification($pdo, $tenant_id, $userId, $userRole);
                evaluateMissedAttendanceAlertsForTenant($pdo, $tenant_id, $userId, $userRole);
            } else {
                try {
                    $pdo->prepare("DELETE FROM notifications WHERE tenant_id = ? AND type IN ('attendance_missed', 'attendance_punch', 'work_update_due')")->execute([$tenant_id]);
                } catch (\Throwable $e) {}
            }

            // Opportunistically sync real records if user has zero notifications
            $chkCountStmt = $pdo->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ?");
            $chkCountStmt->execute([$userId]);
            if (intval($chkCountStmt->fetchColumn()) === 0) {
                syncRealNotificationsForUser($pdo, $tenant_id, $userId, $userRole, $userFullName);
            }

            // Category classification mapping (App-wise + HRMS / CRM sub-filters)
            $hrmsTypes = ['attendance_punch', 'attendance_missed', 'work_update_due', 'work_update_submitted'];
            $crmTypes = ['lead_assigned', 'stage_change', 'delegation_request', 'web_lead', 'approval_required', 'approval_decision', 'overdue_task', 'task_reminder', 'task_assigned'];
            $categoryTypeMap = [
                'hrms' => $hrmsTypes,
                'hrms_validate_punch' => ['attendance_punch'],
                'hrms_not_punched' => ['attendance_missed'],
                'hrms_work_updates' => ['work_update_due', 'work_update_submitted'],
                'crm' => $crmTypes,
                'approvals' => ['approval_required', 'approval_decision'],
                'leads' => ['lead_assigned', 'stage_change', 'delegation_request', 'web_lead'],
                'payments' => ['payment_received'],
                'tasks' => ['overdue_task', 'task_reminder', 'task_assigned'],
                'system' => ['system']
            ];

            // 1. Fetch counts across app-wise categories & sub-categories
            $counts = [
                'all' => 0,
                'unread' => 0,
                'hrms' => 0,
                'hrms_validate_punch' => 0,
                'hrms_not_punched' => 0,
                'hrms_work_updates' => 0,
                'crm' => 0,
                'approvals' => 0,
                'leads' => 0,
                'payments' => 0,
                'tasks' => 0,
                'system' => 0
            ];

            $allRowsStmt = $pdo->prepare("SELECT id, type, link, is_read FROM notifications WHERE user_id = ?");
            $allRowsStmt->execute([$userId]);
            $allRows = $allRowsStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($allRows as $row) {
                $counts['all']++;
                if (!$row['is_read']) {
                    $counts['unread']++;
                }
                $t = (string)($row['type'] ?? '');
                $lnk = (string)($row['link'] ?? '');
                $isHrms = in_array($t, $hrmsTypes, true) || strpos($lnk, '/feature/hrms/') === 0;
                $isCrm = in_array($t, $crmTypes, true) || strpos($lnk, '/feature/leads/') === 0 || strpos($lnk, '/leads') === 0 || strpos($lnk, '/approvals') === 0 || strpos($lnk, '/tasks') === 0;
                $isPay = in_array($t, $categoryTypeMap['payments'], true);

                if ($isHrms) $counts['hrms']++;
                if ($t === 'attendance_punch') $counts['hrms_validate_punch']++;
                if ($t === 'attendance_missed') $counts['hrms_not_punched']++;
                if (in_array($t, $categoryTypeMap['hrms_work_updates'], true)) $counts['hrms_work_updates']++;
                if ($isCrm) $counts['crm']++;
                if (in_array($t, $categoryTypeMap['approvals'], true)) $counts['approvals']++;
                if (in_array($t, $categoryTypeMap['leads'], true)) $counts['leads']++;
                if ($isPay) $counts['payments']++;
                if (in_array($t, $categoryTypeMap['tasks'], true)) $counts['tasks']++;
                if (!$isHrms && !$isCrm && !$isPay) $counts['system']++;
            }

            // 2. Fetch notifications list according to filter
            $conditions = ["user_id = ?"];
            $params = [$userId];

            if ($unreadOnly || $category === 'unread') {
                $conditions[] = "is_read = 0";
            }

            if ($category === 'hrms') {
                $placeholders = implode(',', array_fill(0, count($hrmsTypes), '?'));
                $conditions[] = "(type IN ($placeholders) OR link LIKE '/feature/hrms/%')";
                $params = array_merge($params, $hrmsTypes);
            } elseif ($category === 'crm') {
                $placeholders = implode(',', array_fill(0, count($crmTypes), '?'));
                $conditions[] = "(type IN ($placeholders) OR link LIKE '/feature/leads/%' OR link LIKE '/leads%' OR link LIKE '/approvals%' OR link LIKE '/tasks%')";
                $params = array_merge($params, $crmTypes);
            } elseif ($category === 'system') {
                $nonSystemTypes = array_merge($hrmsTypes, $crmTypes, $categoryTypeMap['payments']);
                $placeholders = implode(',', array_fill(0, count($nonSystemTypes), '?'));
                $conditions[] = "(type NOT IN ($placeholders) AND (link IS NULL OR (link NOT LIKE '/feature/hrms/%' AND link NOT LIKE '/feature/leads/%' AND link NOT LIKE '/leads%' AND link NOT LIKE '/approvals%' AND link NOT LIKE '/tasks%')))";
                $params = array_merge($params, $nonSystemTypes);
            } elseif (!empty($category) && $category !== 'all' && $category !== 'unread' && isset($categoryTypeMap[$category])) {
                $types = $categoryTypeMap[$category];
                $placeholders = implode(',', array_fill(0, count($types), '?'));
                $conditions[] = "type IN ($placeholders)";
                $params = array_merge($params, $types);
            }

            if (!empty($search)) {
                $conditions[] = "(title LIKE ? OR message LIKE ?)";
                $params[] = "%{$search}%";
                $params[] = "%{$search}%";
            }

            $whereSql = implode(" AND ", $conditions);

            $stmt = $pdo->prepare("
                SELECT id, tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, read_at, created_at
                FROM notifications
                WHERE $whereSql
                ORDER BY created_at DESC, id DESC
                LIMIT $limit
            ");
            $stmt->execute($params);
            $notifications = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($notifications as &$n) {
                $n['is_read'] = (bool)$n['is_read'];
                // Clean up any stale table links to /feature/leads/leads
                if (!empty($n['link']) && strpos($n['link'], '/feature/leads/table') !== false) {
                    $n['link'] = str_replace('/feature/leads/table', '/feature/leads/leads', $n['link']);
                }
            }
            unset($n);

            echo json_encode([
                "success" => true,
                "data" => $notifications,
                "unread_count" => $counts['unread'],
                "category_counts" => $counts,
                "total" => count($notifications)
            ]);
            exit;

        case 'POST':
            $input = json_decode(file_get_contents('php://input'), true) ?: [];

            // Action: Register mobile device FCM push token
            if ($action === 'register_fcm_token') {
                $fcmToken = trim((string)($input['token'] ?? ''));
                if ($fcmToken === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "FCM token is required."]);
                    exit;
                }
                $ok = registerUserFcmToken(
                    $pdo,
                    $userId,
                    $tenant_id,
                    $fcmToken,
                    (string)($input['platform'] ?? 'android'),
                    isset($input['device_id']) ? (string)$input['device_id'] : null,
                    isset($input['device_name']) ? (string)$input['device_name'] : null
                );
                echo json_encode(["success" => $ok]);
                exit;
            }

            // Action: Unregister mobile device FCM push token on logout
            if ($action === 'unregister_fcm_token') {
                $fcmToken = trim((string)($input['token'] ?? ''));
                if ($fcmToken !== '') {
                    unregisterUserFcmToken($pdo, $userId, $fcmToken);
                }
                echo json_encode(["success" => true]);
                exit;
            }

            // Action: Mark single notification as read
            if ($action === 'mark_read') {
                $notifId = intval($input['id'] ?? $_GET['id'] ?? 0);
                if (!$notifId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Notification ID required."]);
                    exit;
                }

                $up = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = NOW() WHERE id = ? AND user_id = ?");
                $up->execute([$notifId, $userId]);

                echo json_encode(["success" => true, "message" => "Marked as read."]);
                exit;
            }

            // Action: Mark all notifications as read
            if ($action === 'mark_all_read') {
                $up = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = NOW() WHERE user_id = ? AND is_read = 0");
                $up->execute([$userId]);
                $affected = $up->rowCount();

                echo json_encode(["success" => true, "message" => "All notifications marked as read.", "count" => $affected]);
                exit;
            }

            // Action: Delete a single notification
            if ($action === 'delete') {
                $notifId = intval($input['id'] ?? $_GET['id'] ?? 0);
                if (!$notifId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Notification ID required."]);
                    exit;
                }

                $del = $pdo->prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?");
                $del->execute([$notifId, $userId]);

                echo json_encode(["success" => true, "message" => "Notification deleted."]);
                exit;
            }

            // Action: Clear all notifications for user
            if ($action === 'clear_all') {
                $del = $pdo->prepare("DELETE FROM notifications WHERE user_id = ?");
                $del->execute([$userId]);

                echo json_encode(["success" => true, "message" => "Notification queue cleared."]);
                exit;
            }

            // Action: Inline Quick Approve (for deal approval requests)
            if ($action === 'quick_approve' || $action === 'quick_reject') {
                $notifId = intval($input['notification_id'] ?? 0);
                $requestId = intval($input['request_id'] ?? 0);
                $isApprove = ($action === 'quick_approve');

                $approvalTenantId = $tenant_id;
                if ($notifId > 0) {
                    $nstmt = $pdo->prepare("SELECT tenant_id, entity_type, entity_id FROM notifications WHERE id = ? AND user_id = ?");
                    $nstmt->execute([$notifId, $userId]);
                    $nRow = $nstmt->fetch(PDO::FETCH_ASSOC);
                    if ($nRow) {
                        if ($userRole === 'Superadmin' && !empty($nRow['tenant_id'])) {
                            $approvalTenantId = intval($nRow['tenant_id']);
                        }
                        if (!$requestId && $nRow['entity_type'] === 'approval') {
                            $requestId = intval($nRow['entity_id']);
                        }
                    }
                }

                if (!$requestId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Valid approval request ID required."]);
                    exit;
                }

                $res = reviewApprovalRequest(
                    $pdo, 
                    $approvalTenantId, 
                    $requestId, 
                    $isApprove ? 'approve' : 'reject', 
                    $userFullName, 
                    $userId, 
                    $isApprove ? 'Approved directly via Notification Center' : 'Rejected via Notification Center'
                );

                if ($res['success']) {
                    // Mark notification as read and update message
                    if ($notifId) {
                        $actionLabel = $isApprove ? 'Approved' : 'Rejected';
                        $upN = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = NOW(), title = CONCAT('[', ?, '] ', title) WHERE id = ?");
                        $upN->execute([$actionLabel, $notifId]);
                    }
                    echo json_encode(["success" => true, "message" => "Deal approval " . ($isApprove ? 'approved' : 'rejected') . " successfully."]);
                } else {
                    http_response_code(422);
                    echo json_encode($res);
                }
                exit;
            }

            // Action: Inline Quick Attendance Validation (from Clock-In / Missed Attendance alerts)
            if ($action === 'validate_attendance') {
                if (!in_array($userRole, ['Admin', 'Manager', 'Superadmin'], true)) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Only managers or admins can validate attendance."]);
                    exit;
                }

                $notifId = intval($input['notification_id'] ?? 0);
                $empId = intval($input['employee_id'] ?? 0);
                $status = trim((string)($input['status'] ?? 'Present'));
                if (!in_array($status, ['Present', 'Late', 'Half-Day', 'Absent', 'On Leave'], true)) {
                    $status = 'Present';
                }

                $targetTenantId = $tenant_id;
                $targetDate = trim((string)($input['date'] ?? ''));

                if ($notifId > 0) {
                    $nStmt = $pdo->prepare("SELECT tenant_id, entity_id, created_at FROM notifications WHERE id = ? AND user_id = ? LIMIT 1");
                    $nStmt->execute([$notifId, $userId]);
                    $nRow = $nStmt->fetch(PDO::FETCH_ASSOC);
                    if ($nRow) {
                        if ($userRole === 'Superadmin' && !empty($nRow['tenant_id'])) {
                            $targetTenantId = intval($nRow['tenant_id']);
                        }
                        if ($empId <= 0 && !empty($nRow['entity_id'])) {
                            $empId = intval($nRow['entity_id']);
                        }
                        if ($targetDate === '' && !empty($nRow['created_at'])) {
                            $targetDate = substr((string)$nRow['created_at'], 0, 10);
                        }
                    }
                }

                if ($empId <= 0) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Employee ID is required to validate attendance."]);
                    exit;
                }
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) {
                    $targetDate = date('Y-m-d');
                }

                require_once __DIR__ . '/../hrms/offices_helper.php';
                ensureHrmsOfficesAndGeofenceSchema($pdo);
                $actorMeta = resolveAttendanceActorMeta($pdo, ['user_id' => $userId], [], 'notification_validate');
                $actorName = $actorMeta['user_name'] ?: $userFullName;
                $actorDevice = $actorMeta['punch_device'] ?: 'Notification Center';

                $chkAtt = $pdo->prepare("SELECT id, remarks, clock_in, source FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? LIMIT 1");
                $chkAtt->execute([$empId, $targetDate, $targetTenantId]);
                $attRow = $chkAtt->fetch(PDO::FETCH_ASSOC);

                $note = "Validated as {$status} by {$actorName}";
                if ($attRow) {
                    $existingRemarks = trim((string)($attRow['remarks'] ?? ''));
                    $nextRemarks = $existingRemarks !== '' ? ($existingRemarks . ' · ' . $note) : $note;
                    $upAtt = $pdo->prepare("UPDATE hrms_attendance
                        SET status = ?, remarks = ?,
                            source = COALESCE(NULLIF(source, ''), 'notification_validate'),
                            marked_by_user_id = COALESCE(marked_by_user_id, ?),
                            marked_by_name = COALESCE(NULLIF(marked_by_name, ''), ?),
                            marked_at = COALESCE(marked_at, NOW()),
                            punch_device = COALESCE(NULLIF(punch_device, ''), ?)
                        WHERE id = ?");
                    $upAtt->execute([$status, $nextRemarks, $userId, $actorName, $actorDevice, $attRow['id']]);
                } else {
                    $insAtt = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id) VALUES (?, ?, ?, ?, 'notification_validate', ?, ?, NOW(), ?, ?)");
                    $insAtt->execute([$empId, $targetDate, $status, $note, $userId, $actorName, $actorDevice, $targetTenantId]);
                }

                if ($notifId > 0) {
                    $upN = $pdo->prepare("UPDATE notifications SET is_read = 1, read_at = NOW(), title = CONCAT('[Validated: ', ?, '] ', title) WHERE id = ? AND user_id = ?");
                    $upN->execute([$status, $notifId, $userId]);
                }

                echo json_encode([
                    "success" => true,
                    "message" => "Attendance validated as {$status}.",
                    "status" => $status,
                    "employee_id" => $empId,
                    "date" => $targetDate,
                    "tenant_id" => $targetTenantId
                ]);
                exit;
            }

            // Action: Sync real notifications from active DB records
            if ($action === 'sync_live') {
                purgeLegacyDummyNotifications($pdo, $tenant_id, $userId);
                $synced = syncRealNotificationsForUser($pdo, $tenant_id, $userId, $userRole, $userFullName);
                echo json_encode(["success" => true, "message" => "Synchronized notifications from live pipeline.", "created" => $synced]);
                exit;
            }

            // Action: Send test notification (to verify toast & audio chime)
            if ($action === 'test') {
                $testType = $input['type'] ?? 'lead_assigned';
                $testTitle = $input['title'] ?? 'Test Alert: Enterprise Lead Inbound';
                $testMsg = $input['message'] ?? 'Notification system is working properly with real-time audio and live toasts.';
                $testLink = '/feature/leads/leads';

                emitInAppNotification($pdo, $tenant_id, $userId, $testType, $testTitle, $testMsg, $testLink);
                echo json_encode(["success" => true, "message" => "Test notification emitted!"]);
                exit;
            }

            // Action: Team Broadcast (Admin / Superadmin only)
            if ($action === 'broadcast') {
                if (!in_array($userRole, ['Admin', 'Superadmin'])) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Unauthorized to broadcast announcements."]);
                    exit;
                }

                $title = trim($input['title'] ?? '');
                $msg = trim($input['message'] ?? '');
                $link = trim($input['link'] ?? '');

                if (empty($title) || empty($msg)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Broadcast title and message are required."]);
                    exit;
                }

                $sentCount = emitTenantBroadcast($pdo, $tenant_id, "[Announcement] " . $title, "{$msg} — by {$userFullName}", $link ?: null);
                echo json_encode(["success" => true, "message" => "Broadcast delivered to {$sentCount} team members.", "recipients" => $sentCount]);
                exit;
            }

            // Action: Manual notification emission
            $type = trim($input['type'] ?? 'system');
            $title = trim($input['title'] ?? '');
            $message = trim($input['message'] ?? '');
            $targetUserId = !empty($input['user_id']) ? intval($input['user_id']) : $userId;
            $link = !empty($input['link']) ? trim($input['link']) : null;
            $entityType = !empty($input['entity_type']) ? trim($input['entity_type']) : null;
            $entityId = !empty($input['entity_id']) ? intval($input['entity_id']) : null;

            if (empty($title)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Title is required."]);
                exit;
            }

            emitInAppNotification($pdo, $tenant_id, $targetUserId, $type, $title, $message, $link, $entityType, $entityId);

            echo json_encode(["success" => true, "message" => "Notification emitted successfully."]);
            exit;

        case 'DELETE':
            $notifId = intval($_GET['id'] ?? 0);
            if (!$notifId) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $notifId = intval($input['id'] ?? 0);
            }

            if (!$notifId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Notification ID required."]);
                exit;
            }

            $del = $pdo->prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?");
            $del->execute([$notifId, $userId]);

            echo json_encode(["success" => true, "message" => "Notification removed."]);
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Server error: " . $e->getMessage()]);
    exit;
}
