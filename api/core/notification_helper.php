<?php
// notification_helper.php - Reusable enterprise helper to emit, broadcast, and sync in-app notifications
require_once __DIR__ . '/fcm_helper.php';
require_once __DIR__ . '/socket_helper.php';

if (!function_exists('emitInAppNotification')) {
    /**
     * Emits a real-time notification to a specific user.
     * Prevents exact duplicate notifications within a 10-minute window.
     */
    function emitInAppNotification($pdo, $tenant_id, $userId, $type, $title, $message, $link = null, $entityType = null, $entityId = null) {
        if (!$userId) return false;
        try {
            $tenant_id = intval($tenant_id ?: 1);
            $userId = intval($userId);

            // Deduplication check: prevent identical notification within 10 minutes
            $chk = $pdo->prepare("
                SELECT id FROM notifications 
                WHERE user_id = ? AND type = ? AND title = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)
                LIMIT 1
            ");
            $chk->execute([$userId, $type, $title]);
            if ($chk->fetchColumn()) {
                return true; // Already emitted recently
            }

            $stmt = $pdo->prepare("
                INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NOW())
            ");
            $ok = $stmt->execute([
                $tenant_id,
                $userId,
                $type,
                $title,
                $message,
                $link,
                $entityType,
                $entityId ? intval($entityId) : null
            ]);

            if ($ok) {
                $mobileRoute = null;
                $cleanLink = trim((string)($link ?? ''));
                if ($cleanLink !== '') {
                    $cleanLink = explode('#', explode('?', $cleanLink)[0])[0];
                    $routeMap = [
                        '/feature/hrms/attendance' => 'hrms/attendance',
                        '/feature/hrms/leaves' => 'hrms/leaves',
                        '/feature/hrms/overtime' => 'hrms/overtime',
                        '/feature/hrms/expenses' => 'hrms/expenses',
                        '/feature/hrms/payroll' => 'hrms/payroll',
                        '/feature/hrms/work-updates' => 'hrms/work-updates',
                        '/feature/leads/visits-activity' => 'leads/visits-activity',
                        '/feature/leads/pipeline' => 'leads/pipeline',
                        '/feature/leads/approvals' => 'leads/approvals',
                        '/feature/leads/sales' => 'leads/sales',
                        '/feature/leads/tasks' => 'leads/tasks',
                        '/feature/leads/leads' => 'leads/leads',
                        '/feature/leads' => 'leads',
                        '/leads' => 'leads/leads',
                        '/approvals' => 'leads/approvals',
                        '/tasks' => 'leads/tasks',
                    ];
                    foreach ($routeMap as $prefix => $target) {
                        if (strpos($cleanLink, $prefix) === 0) {
                            $mobileRoute = $target;
                            break;
                        }
                    }
                }
                $newNotifId = intval($pdo->lastInsertId());
                if (function_exists('sendFcmPushToUsers')) {
                    sendFcmPushToUsers($pdo, [$userId], [
                        'type' => 'notification',
                        'notif_type' => (string)$type,
                        'title' => (string)$title,
                        'body' => (string)$message,
                        'route' => $mobileRoute ?: '',
                    ]);
                }
                if (function_exists('triggerSocketWebhook')) {
                    triggerSocketWebhook('app-broadcast', [
                        'event' => 'notification:new',
                        'tenant_id' => $tenant_id,
                        'payload' => [
                            'id' => $newNotifId,
                            'user_id' => $userId,
                            'type' => (string)$type,
                            'title' => (string)$title,
                            'message' => (string)$message,
                            'link' => $link,
                            'entity_type' => $entityType,
                            'entity_id' => $entityId ? intval($entityId) : null,
                            'is_read' => 0,
                            'created_at' => date('Y-m-d H:i:s'),
                        ],
                    ]);
                }
            }

            return $ok;
        } catch (Exception $e) {
            error_log("emitInAppNotification error: " . $e->getMessage());
            return false;
        }
    }
}

if (!function_exists('emitNotificationToRoles')) {
    /**
     * Emits a notification to all active users matching specified roles within a tenant.
     * e.g., $roles = ['Admin', 'Manager']
     */
    function emitNotificationToRoles($pdo, $tenant_id, $roles, $type, $title, $message, $link = null, $entityType = null, $entityId = null, $excludeUserId = null) {
        try {
            $tenant_id = intval($tenant_id ?: 1);
            if (!is_array($roles)) $roles = [$roles];
            if (empty($roles)) return 0;

            $placeholders = implode(',', array_fill(0, count($roles), '?'));
            $params = array_merge([$tenant_id], $roles);

            $sql = "
                SELECT id FROM users 
                WHERE (tenant_id = ? OR tenant_id IS NULL)
                  AND role IN ($placeholders)
            ";
            if ($excludeUserId) {
                $sql .= " AND id != ?";
                $params[] = intval($excludeUserId);
            }

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $userIds = $stmt->fetchAll(PDO::FETCH_COLUMN);

            $emittedCount = 0;
            foreach ($userIds as $uid) {
                if (emitInAppNotification($pdo, $tenant_id, $uid, $type, $title, $message, $link, $entityType, $entityId)) {
                    $emittedCount++;
                }
            }
            return $emittedCount;
        } catch (Exception $e) {
            error_log("emitNotificationToRoles error: " . $e->getMessage());
            return 0;
        }
    }
}

if (!function_exists('emitTenantBroadcast')) {
    /**
     * Broadcasts an announcement or alert to all users in a tenant.
     */
    function emitTenantBroadcast($pdo, $tenant_id, $title, $message, $link = null) {
        try {
            $tenant_id = intval($tenant_id ?: 1);
            $stmt = $pdo->prepare("SELECT id FROM users WHERE (tenant_id = ? OR tenant_id IS NULL)");
            $stmt->execute([$tenant_id]);
            $userIds = $stmt->fetchAll(PDO::FETCH_COLUMN);

            $count = 0;
            foreach ($userIds as $uid) {
                if (emitInAppNotification($pdo, $tenant_id, $uid, 'system', $title, $message, $link)) {
                    $count++;
                }
            }
            return $count;
        } catch (Exception $e) {
            error_log("emitTenantBroadcast error: " . $e->getMessage());
            return 0;
        }
    }
}

if (!function_exists('findUserIdByAgentName')) {
    /**
     * Finds user ID by agent full name, first name, or email.
     */
    function findUserIdByAgentName($pdo, $tenant_id, $agentName) {
        if (empty($agentName) || $agentName === 'Unassigned') return null;
        try {
            $trimmed = trim($agentName);
            $stmt = $pdo->prepare("
                SELECT id FROM users 
                WHERE (tenant_id = ? OR tenant_id IS NULL)
                  AND (
                    TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))) = ? 
                    OR first_name = ? 
                    OR email = ?
                  )
                ORDER BY (tenant_id = ?) DESC, id ASC
                LIMIT 1
            ");
            $stmt->execute([$tenant_id, $trimmed, $trimmed, $trimmed, $tenant_id]);
            $uid = $stmt->fetchColumn();
            return $uid ? intval($uid) : null;
        } catch (Exception $e) {
            return null;
        }
    }
}

if (!function_exists('purgeLegacyDummyNotifications')) {
    /**
     * Purges old static mock notifications seeded from initial migrations.
     * Identifies dummy placeholders by broken route '/feature/leads/table' or legacy test titles.
     */
    function purgeLegacyDummyNotifications($pdo, $tenant_id = null, $userId = null) {
        try {
            $conditions = [
                "(link LIKE '%/feature/leads/table%' 
                  OR title LIKE '%Acme Corp%' 
                  OR title LIKE '%TechFlow Solutions%' 
                  OR title LIKE '%Stark Global%' 
                  OR message LIKE '%Stark Global Technologies%' 
                  OR message LIKE '%TechFlow Solutions%')"
            ];
            $params = [];

            if ($tenant_id) {
                $conditions[] = "tenant_id = ?";
                $params[] = intval($tenant_id);
            }
            if ($userId) {
                $conditions[] = "user_id = ?";
                $params[] = intval($userId);
            }

            $whereSql = implode(" AND ", $conditions);
            $del = $pdo->prepare("DELETE FROM notifications WHERE $whereSql");
            $del->execute($params);
            $deleted = $del->rowCount();

            // Also remove mis-seeded CRM payment_received notifications for non-CRM / non-owner staff
            if ($userId) {
                $roleStmt = $pdo->prepare("SELECT role, TRIM(CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,''))) AS full_name FROM users WHERE id = ? LIMIT 1");
                $roleStmt->execute([intval($userId)]);
                $uRow = $roleStmt->fetch(PDO::FETCH_ASSOC);
                $uRole = $uRow['role'] ?? '';
                $uFull = trim((string)($uRow['full_name'] ?? ''));

                if ($uRole === 'Employee') {
                    $delEmpPay = $pdo->prepare("DELETE FROM notifications WHERE user_id = ? AND entity_type = 'payment' AND type = 'payment_received'");
                    $delEmpPay->execute([intval($userId)]);
                    $deleted += $delEmpPay->rowCount();
                } elseif ($uRole === 'Sales Associate' && $uFull !== '') {
                    $delOtherPay = $pdo->prepare("
                        DELETE n FROM notifications n
                        JOIN lead_payments p ON n.entity_type = 'payment' AND n.entity_id = p.id
                        JOIN leads l ON l.id = p.lead_id
                        WHERE n.user_id = ? AND n.type = 'payment_received' AND COALESCE(l.agent, '') <> ?
                    ");
                    $delOtherPay->execute([intval($userId), $uFull]);
                    $deleted += $delOtherPay->rowCount();
                }
            }

            return $deleted;
        } catch (Exception $e) {
            error_log("purgeLegacyDummyNotifications error: " . $e->getMessage());
            return 0;
        }
    }
}

if (!function_exists('syncRealNotificationsForUser')) {
    /**
     * Scans real tenant leads, activities, payments, tasks, and approvals to seed real, authentic notifications.
     */
    function syncRealNotificationsForUser($pdo, $tenant_id, $userId, $userRole, $userName) {
        try {
            $tenant_id = intval($tenant_id ?: 1);
            $userId = intval($userId);
            $createdCount = 0;

            // Only seed CRM notifications for CRM users/managers (not HRMS-only Employees)
            $hasCrmAccess = in_array($userRole, ['Admin', 'Superadmin', 'Manager', 'Sales Associate'], true);
            if (!$hasCrmAccess) {
                return 0;
            }

            // 1. Check for real leads assigned to this user
            $leadStmt = $pdo->prepare("
                SELECT id, name, status, value, source, created_at 
                FROM leads 
                WHERE tenant_id = ? 
                  AND (agent = ? OR ? IN ('Admin', 'Superadmin', 'Manager')) 
                  AND is_deleted = 0
                ORDER BY id DESC
                LIMIT 4
            ");
            $leadStmt->execute([$tenant_id, $userName, $userRole]);
            $recentLeads = $leadStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($recentLeads as $l) {
                $chk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND entity_type = 'lead' AND entity_id = ? AND type = 'lead_assigned' LIMIT 1");
                $chk->execute([$userId, $l['id']]);
                if (!$chk->fetchColumn()) {
                    $valFormatted = number_format(floatval($l['value']), 2);
                    $leadCreatedAt = ($l['created_at'] && strtotime($l['created_at']) <= time()) ? $l['created_at'] : date('Y-m-d H:i:s');
                    $ins = $pdo->prepare("
                        INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                        VALUES (?, ?, 'lead_assigned', ?, ?, ?, 'lead', ?, 0, ?)
                    ");
                    $ins->execute([
                        $tenant_id,
                        $userId,
                        "Lead Assigned: {$l['name']}",
                        "Active lead '{$l['name']}' (Stage: {$l['status']}, Value: ₹{$valFormatted}, Source: {$l['source']}) in your pipeline.",
                        "/feature/leads/leads?lead_id={$l['id']}",
                        $l['id'],
                        $leadCreatedAt
                    ]);
                    $createdCount++;
                }
            }

            // 2. Check for real pending approval requests
            if (in_array($userRole, ['Admin', 'Superadmin', 'Manager'])) {
                $apprStmt = $pdo->prepare("
                    SELECT ar.id, ar.lead_id, ar.deal_value, ar.discount_percent, ar.requested_by, ar.reason, ar.created_at, l.name as lead_name
                    FROM approval_requests ar
                    LEFT JOIN leads l ON l.id = ar.lead_id
                    WHERE ar.tenant_id = ? AND ar.status = 'Pending'
                    ORDER BY ar.id DESC
                    LIMIT 3
                ");
                $apprStmt->execute([$tenant_id]);
                $pendingApprovals = $apprStmt->fetchAll(PDO::FETCH_ASSOC);

                foreach ($pendingApprovals as $ap) {
                    $chk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND entity_type = 'approval' AND entity_id = ? LIMIT 1");
                    $chk->execute([$userId, $ap['id']]);
                    if (!$chk->fetchColumn()) {
                        $valFmt = number_format(floatval($ap['deal_value']), 2);
                        $leadTitle = $ap['lead_name'] ?: "Lead #{$ap['lead_id']}";
                        $ins = $pdo->prepare("
                            INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                            VALUES (?, ?, 'approval_required', ?, ?, ?, 'approval', ?, 0, ?)
                        ");
                        $ins->execute([
                            $tenant_id,
                            $userId,
                            "Approval Required: {$leadTitle}",
                            "{$ap['requested_by']} submitted deal '{$leadTitle}' for review (₹{$valFmt}, Discount: {$ap['discount_percent']}%). Reason: {$ap['reason']}",
                            "/feature/leads/approvals?request_id={$ap['id']}",
                            $ap['id'],
                            $ap['created_at'] ?: date('Y-m-d H:i:s')
                        ]);
                        $createdCount++;
                    }
                }
            }

            // 3. Check for real recent payments (scoped strictly to lead owner or Admin/Manager)
            try {
                $payStmt = $pdo->prepare("
                    SELECT p.id, p.lead_id, p.amount, p.payment_method, p.payment_date, l.name as lead_name
                    FROM lead_payments p
                    LEFT JOIN leads l ON l.id = p.lead_id
                    WHERE p.tenant_id = ?
                      AND (l.agent = ? OR ? IN ('Admin', 'Superadmin', 'Manager'))
                    ORDER BY p.id DESC
                    LIMIT 3
                ");
                $payStmt->execute([$tenant_id, $userName, $userRole]);
                $recentPayments = $payStmt->fetchAll(PDO::FETCH_ASSOC);

                foreach ($recentPayments as $p) {
                    $chk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND entity_type = 'payment' AND entity_id = ? LIMIT 1");
                    $chk->execute([$userId, $p['id']]);
                    if (!$chk->fetchColumn()) {
                        $amtFmt = number_format(floatval($p['amount']), 2);
                        $dealName = $p['lead_name'] ?: "Lead #{$p['lead_id']}";
                        $payTs = $p['payment_date'] ? strtotime($p['payment_date']) : false;
                        $payCreatedAt = ($payTs !== false && $payTs <= time()) ? $p['payment_date'] : date('Y-m-d H:i:s');
                        $ins = $pdo->prepare("
                            INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                            VALUES (?, ?, 'payment_received', ?, ?, ?, 'payment', ?, 0, ?)
                        ");
                        $ins->execute([
                            $tenant_id,
                            $userId,
                            "Payment Verified: ₹{$amtFmt}",
                            "Payment installment of ₹{$amtFmt} verified for deal '{$dealName}' via {$p['payment_method']}.",
                            "/feature/leads/leads?lead_id={$p['lead_id']}",
                            $p['id'],
                            $payCreatedAt
                        ]);
                        $createdCount++;
                    }
                }
            } catch (Exception $pe) {
                // Ignore if lead_payments is empty
            }

            // 4. Check for overdue tasks
            $taskStmt = $pdo->prepare("
                SELECT id, title, due_date, agent_name 
                FROM tasks 
                WHERE tenant_id = ? 
                  AND (agent_name = ? OR ? IN ('Admin', 'Superadmin'))
                  AND due_date <= CURDATE()
                  AND status != 'Completed'
                ORDER BY due_date ASC
                LIMIT 2
            ");
            $taskStmt->execute([$tenant_id, $userName, $userRole]);
            $pendingTasks = $taskStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($pendingTasks as $t) {
                $chk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND entity_type = 'task' AND entity_id = ? LIMIT 1");
                $chk->execute([$userId, $t['id']]);
                if (!$chk->fetchColumn()) {
                    $dueFormatted = date('M j, Y', strtotime($t['due_date']));
                    $isOverdue = strtotime($t['due_date']) < strtotime(date('Y-m-d'));
                    $typeStr = $isOverdue ? 'overdue_task' : 'task_reminder';
                    $titlePrefix = $isOverdue ? 'Overdue Task' : 'Task Due Today';
                    $ins = $pdo->prepare("
                        INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, 'task', ?, 0, NOW())
                    ");
                    $ins->execute([
                        $tenant_id,
                        $userId,
                        $typeStr,
                        "{$titlePrefix}: {$t['title']}",
                        "Task '{$t['title']}' for {$t['agent_name']} is due on {$dueFormatted}.",
                        "/feature/leads/leads",
                        $t['id']
                    ]);
                    $createdCount++;
                }
            }

            return $createdCount;
        } catch (Exception $e) {
            error_log("syncRealNotificationsForUser error: " . $e->getMessage());
            return 0;
        }
    }
}
