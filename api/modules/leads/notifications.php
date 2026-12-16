<?php
// notifications.php - High-End In-App Notification Center API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/../../core/approval_helper.php';
require_once __DIR__ . '/../hrms/work_updates_helper.php';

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

            // Opportunistically evaluate periodic HRMS Work Update overdue reminders for this user
            evaluateAndEmitWorkUpdateNotification($pdo, $tenant_id, $userId, $userRole);

            // Opportunistically sync real records if user has zero notifications
            $chkCountStmt = $pdo->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ?");
            $chkCountStmt->execute([$userId]);
            if (intval($chkCountStmt->fetchColumn()) === 0) {
                syncRealNotificationsForUser($pdo, $tenant_id, $userId, $userRole, $userFullName);
            }

            // Category classification mapping
            $categoryTypeMap = [
                'approvals' => ['approval_required', 'approval_decision'],
                'leads' => ['lead_assigned', 'stage_change', 'delegation_request', 'web_lead'],
                'payments' => ['payment_received'],
                'tasks' => ['overdue_task', 'task_reminder', 'work_update_due']
            ];

            // 1. Fetch counts across categories
            $counts = [
                'all' => 0,
                'unread' => 0,
                'approvals' => 0,
                'leads' => 0,
                'payments' => 0,
                'tasks' => 0
            ];

            $allRowsStmt = $pdo->prepare("SELECT id, type, is_read FROM notifications WHERE user_id = ?");
            $allRowsStmt->execute([$userId]);
            $allRows = $allRowsStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($allRows as $row) {
                $counts['all']++;
                if (!$row['is_read']) {
                    $counts['unread']++;
                }
                $t = $row['type'];
                if (in_array($t, $categoryTypeMap['approvals'])) $counts['approvals']++;
                if (in_array($t, $categoryTypeMap['leads'])) $counts['leads']++;
                if (in_array($t, $categoryTypeMap['payments'])) $counts['payments']++;
                if (in_array($t, $categoryTypeMap['tasks'])) $counts['tasks']++;
            }

            // 2. Fetch notifications list according to filter
            $conditions = ["user_id = ?"];
            $params = [$userId];

            if ($unreadOnly || $category === 'unread') {
                $conditions[] = "is_read = 0";
            }

            if (!empty($category) && $category !== 'all' && $category !== 'unread' && isset($categoryTypeMap[$category])) {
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

                if (!$requestId) {
                    // Try to infer request_id from entity_id if not explicitly provided
                    if ($notifId) {
                        $nstmt = $pdo->prepare("SELECT entity_type, entity_id FROM notifications WHERE id = ? AND user_id = ?");
                        $nstmt->execute([$notifId, $userId]);
                        $nRow = $nstmt->fetch(PDO::FETCH_ASSOC);
                        if ($nRow && $nRow['entity_type'] === 'approval') {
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
                    $tenant_id, 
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
