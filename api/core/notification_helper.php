<?php
// notification_helper.php - Reusable enterprise helper to emit, broadcast, and sync in-app notifications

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
            return $stmt->execute([
                $tenant_id,
                $userId,
                $type,
                $title,
                $message,
                $link,
                $entityType,
                $entityId ? intval($entityId) : null
            ]);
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
            return $del->rowCount();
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
                        $l['created_at'] ?: date('Y-m-d H:i:s')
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

            // 3. Check for real recent payments
            try {
                $payStmt = $pdo->prepare("
                    SELECT p.id, p.lead_id, p.amount, p.payment_method, p.payment_date, l.name as lead_name
                    FROM lead_payments p
                    LEFT JOIN leads l ON l.id = p.lead_id
                    WHERE p.tenant_id = ?
                    ORDER BY p.id DESC
                    LIMIT 3
                ");
                $payStmt->execute([$tenant_id]);
                $recentPayments = $payStmt->fetchAll(PDO::FETCH_ASSOC);

                foreach ($recentPayments as $p) {
                    $chk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND entity_type = 'payment' AND entity_id = ? LIMIT 1");
                    $chk->execute([$userId, $p['id']]);
                    if (!$chk->fetchColumn()) {
                        $amtFmt = number_format(floatval($p['amount']), 2);
                        $dealName = $p['lead_name'] ?: "Lead #{$p['lead_id']}";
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
                            $p['payment_date'] ?: date('Y-m-d H:i:s')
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
