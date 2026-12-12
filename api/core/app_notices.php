<?php
// app_notices.php - Server-pushed Mobile Header Banners, Urgent Notices & Quick Actions
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth_middleware.php';

function ensureAppNoticesTable(PDO $pdo): void {
    static $ready = false;
    if ($ready) {
        return;
    }
    $ready = true;
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `app_notices` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `tenant_id` INT NOT NULL DEFAULT 0,
            `target_roles` VARCHAR(160) NULL,
            `title` VARCHAR(120) NOT NULL,
            `message` VARCHAR(280) NOT NULL DEFAULT '',
            `tone` VARCHAR(24) NOT NULL DEFAULT 'info',
            `action_type` VARCHAR(24) NOT NULL DEFAULT 'none',
            `action_label` VARCHAR(48) NULL,
            `action_target` VARCHAR(255) NULL,
            `dismissible` TINYINT(1) NOT NULL DEFAULT 1,
            `priority` INT NOT NULL DEFAULT 0,
            `is_active` TINYINT(1) NOT NULL DEFAULT 1,
            `expires_at` DATETIME NULL,
            `created_by` INT NULL,
            `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX `idx_an_active_tenant` (`is_active`, `tenant_id`, `priority`, `id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ");
}

function triggerAppSocketBroadcast(string $eventName, array $payload = []): void {
    if (!function_exists('curl_init')) {
        return;
    }
    try {
        $ch = curl_init('http://localhost:3001/api/webhook/app-broadcast');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode([
                'secret' => 'dhurandhar_webhook_secret_handshake_2026!',
                'event' => $eventName,
                'tenant_id' => $payload['tenant_id'] ?? 0,
                'payload' => $payload,
            ]),
            CURLOPT_CONNECTTIMEOUT => 1,
            CURLOPT_TIMEOUT => 1,
        ]);
        @curl_exec($ch);
    } catch (Throwable $e) {
        // Non-fatal if socket node process is stopped
    }
}

function formatAppNoticeRow(array $row): array {
    return [
        'id' => intval($row['id']),
        'tenant_id' => intval($row['tenant_id'] ?? 0),
        'target_roles' => $row['target_roles'] ?? '',
        'title' => (string)($row['title'] ?? ''),
        'message' => (string)($row['message'] ?? ''),
        'tone' => in_array(($row['tone'] ?? ''), ['info', 'success', 'warning', 'danger', 'update'], true)
            ? $row['tone']
            : 'info',
        'action_type' => in_array(($row['action_type'] ?? ''), ['none', 'app_update', 'route', 'url'], true)
            ? $row['action_type']
            : 'none',
        'action_label' => (string)($row['action_label'] ?? ''),
        'action_target' => (string)($row['action_target'] ?? ''),
        'dismissible' => intval($row['dismissible'] ?? 1) === 1,
        'priority' => intval($row['priority'] ?? 0),
        'is_active' => intval($row['is_active'] ?? 1) === 1,
        'expires_at' => $row['expires_at'] ?? null,
        'created_by' => $row['created_by'] !== null ? intval($row['created_by']) : null,
        'created_at' => $row['created_at'] ?? null,
        'updated_at' => $row['updated_at'] ?? null,
    ];
}

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'app_notices.php' || in_array(($route ?? ''), ['app-notices', 'app-notice'], true)) {
    header('Content-Type: application/json');
    ensureAppNoticesTable($pdo);

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    try {
        if ($method === 'GET') {
            $mode = strtolower(trim((string)($_GET['mode'] ?? 'active')));
            if ($mode === 'manage') {
                $caller = requireRole(['Superadmin', 'Admin']);
                $isSuper = ($caller['role'] ?? '') === 'Superadmin';
                $tid = intval($caller['tenant_id'] ?? 0);
                if ($isSuper) {
                    $stmt = $pdo->query("SELECT * FROM app_notices ORDER BY is_active DESC, priority DESC, id DESC LIMIT 100");
                    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
                } else {
                    $stmt = $pdo->prepare("SELECT * FROM app_notices WHERE tenant_id = ? OR tenant_id = 0 ORDER BY is_active DESC, priority DESC, id DESC LIMIT 100");
                    $stmt->execute([$tid]);
                    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
                }
                echo json_encode([
                    'success' => true,
                    'notices' => array_map('formatAppNoticeRow', $rows),
                ]);
                exit();
            }

            // Active feed for Mobile / Web top banner
            $caller = requireAuth(true);
            $tid = $caller ? intval($caller['tenant_id'] ?? 0) : intval($_GET['tenant_id'] ?? 0);
            $role = $caller ? (string)($caller['role'] ?? '') : '';

            $stmt = $pdo->prepare("
                SELECT * FROM app_notices
                WHERE is_active = 1
                  AND (tenant_id = 0 OR tenant_id = ?)
                  AND (expires_at IS NULL OR expires_at > NOW())
                ORDER BY priority DESC, id DESC
                LIMIT 20
            ");
            $stmt->execute([$tid]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $filtered = [];
            foreach ($rows as $r) {
                $rolesCsv = trim((string)($r['target_roles'] ?? ''));
                if ($rolesCsv !== '' && $role !== '') {
                    $allowedRoles = array_map('trim', explode(',', $rolesCsv));
                    if (!in_array($role, $allowedRoles, true)) {
                        continue;
                    }
                }
                $filtered[] = formatAppNoticeRow($r);
            }

            echo json_encode([
                'success' => true,
                'notices' => $filtered,
                'server_time' => date('Y-m-d H:i:s'),
            ]);
            exit();
        }

        if ($method === 'POST') {
            $caller = requireRole(['Superadmin', 'Admin']);
            $isSuper = ($caller['role'] ?? '') === 'Superadmin';
            $callerTid = intval($caller['tenant_id'] ?? 0);
            $callerUid = intval($caller['user_id'] ?? 0);

            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $action = strtolower(trim((string)($body['action'] ?? ($_GET['action'] ?? 'create'))));

            if ($action === 'toggle') {
                $id = intval($body['id'] ?? 0);
                if ($id <= 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'Valid notice id required.']);
                    exit();
                }
                $chk = $pdo->prepare("SELECT tenant_id, is_active FROM app_notices WHERE id = ? LIMIT 1");
                $chk->execute([$id]);
                $existing = $chk->fetch(PDO::FETCH_ASSOC);
                if (!$existing) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'error' => 'Banner notice not found.']);
                    exit();
                }
                if (!$isSuper && intval($existing['tenant_id']) !== $callerTid) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                    exit();
                }
                $nextState = isset($body['is_active']) ? (intval($body['is_active']) ? 1 : 0) : (intval($existing['is_active']) ? 0 : 1);
                $pdo->prepare("UPDATE app_notices SET is_active = ? WHERE id = ?")->execute([$nextState, $id]);
                triggerAppSocketBroadcast('app:notices-updated', ['tenant_id' => intval($existing['tenant_id']), 'id' => $id]);
                echo json_encode(['success' => true, 'message' => $nextState ? 'Banner activated and pushed to devices.' : 'Banner paused.']);
                exit();
            }

            $title = substr(trim((string)($body['title'] ?? '')), 0, 120);
            $message = substr(trim((string)($body['message'] ?? '')), 0, 280);
            $tone = in_array(($body['tone'] ?? ''), ['info', 'success', 'warning', 'danger', 'update'], true)
                ? $body['tone']
                : 'info';
            $actionType = in_array(($body['action_type'] ?? ''), ['none', 'app_update', 'route', 'url'], true)
                ? $body['action_type']
                : 'none';
            $actionLabel = substr(trim((string)($body['action_label'] ?? '')), 0, 48);
            $actionTarget = substr(trim((string)($body['action_target'] ?? '')), 0, 255);
            $dismissible = isset($body['dismissible']) ? (intval($body['dismissible']) ? 1 : 0) : 1;
            $priority = intval($body['priority'] ?? 0);
            $isActive = isset($body['is_active']) ? (intval($body['is_active']) ? 1 : 0) : 1;
            $targetRoles = substr(trim((string)($body['target_roles'] ?? '')), 0, 160);
            $targetTid = $isSuper ? max(0, intval($body['tenant_id'] ?? 0)) : $callerTid;

            $expiresAt = null;
            if (!empty($body['expires_at'])) {
                $ts = strtotime((string)$body['expires_at']);
                if ($ts !== false) {
                    $expiresAt = date('Y-m-d H:i:s', $ts);
                }
            }

            if ($title === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Notice title is required.']);
                exit();
            }

            if ($actionType === 'app_update' && $actionLabel === '') {
                $actionLabel = 'Update Now';
            }

            if ($action === 'update') {
                $id = intval($body['id'] ?? 0);
                $chk = $pdo->prepare("SELECT tenant_id FROM app_notices WHERE id = ? LIMIT 1");
                $chk->execute([$id]);
                $existing = $chk->fetch(PDO::FETCH_ASSOC);
                if (!$existing) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'error' => 'Banner notice not found.']);
                    exit();
                }
                if (!$isSuper && intval($existing['tenant_id']) !== $callerTid) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                    exit();
                }
                $pdo->prepare("
                    UPDATE app_notices
                    SET title = ?, message = ?, tone = ?, action_type = ?, action_label = ?, action_target = ?,
                        dismissible = ?, priority = ?, is_active = ?, target_roles = ?, expires_at = ?
                    WHERE id = ?
                ")->execute([
                    $title, $message, $tone, $actionType, $actionLabel ?: null, $actionTarget ?: null,
                    $dismissible, $priority, $isActive, $targetRoles ?: null, $expiresAt, $id
                ]);
                triggerAppSocketBroadcast('app:notices-updated', ['tenant_id' => intval($existing['tenant_id']), 'id' => $id]);
                echo json_encode(['success' => true, 'message' => 'Push banner updated.']);
                exit();
            }

            $ins = $pdo->prepare("
                INSERT INTO app_notices (
                    tenant_id, target_roles, title, message, tone, action_type, action_label,
                    action_target, dismissible, priority, is_active, expires_at, created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $ins->execute([
                $targetTid,
                $targetRoles ?: null,
                $title,
                $message,
                $tone,
                $actionType,
                $actionLabel ?: null,
                $actionTarget ?: null,
                $dismissible,
                $priority,
                $isActive,
                $expiresAt,
                $callerUid ?: null,
            ]);
            $newId = intval($pdo->lastInsertId());
            $get = $pdo->prepare("SELECT * FROM app_notices WHERE id = ? LIMIT 1");
            $get->execute([$newId]);
            $row = $get->fetch(PDO::FETCH_ASSOC);

            triggerAppSocketBroadcast('app:notices-updated', ['tenant_id' => $targetTid, 'id' => $newId]);

            echo json_encode([
                'success' => true,
                'message' => 'Header banner pushed to mobile app.',
                'data' => $row ? formatAppNoticeRow($row) : null,
            ]);
            exit();
        }

        if ($method === 'DELETE') {
            $caller = requireRole(['Superadmin', 'Admin']);
            $isSuper = ($caller['role'] ?? '') === 'Superadmin';
            $callerTid = intval($caller['tenant_id'] ?? 0);
            $id = intval($_GET['id'] ?? 0);
            if ($id <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Valid notice id required.']);
                exit();
            }
            $chk = $pdo->prepare("SELECT tenant_id FROM app_notices WHERE id = ? LIMIT 1");
            $chk->execute([$id]);
            $existing = $chk->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Banner notice not found.']);
                exit();
            }
            if (!$isSuper && intval($existing['tenant_id']) !== $callerTid) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                exit();
            }
            $pdo->prepare("DELETE FROM app_notices WHERE id = ?")->execute([$id]);
            triggerAppSocketBroadcast('app:notices-updated', ['tenant_id' => intval($existing['tenant_id']), 'deleted_id' => $id]);
            echo json_encode(['success' => true, 'message' => 'Push banner deleted.']);
            exit();
        }

        http_response_code(405);
        echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => $e->getMessage()]);
    }
}
