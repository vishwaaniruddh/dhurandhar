<?php
// device_security.php - Hardware Device Binding, Credential-Sharing Protection & Admin Device Control
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';

function ensureDeviceSecurityTables(PDO $pdo): void
{
    static $ready = false;
    if ($ready) {
        return;
    }
    $ready = true;
    try {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_devices` (
                `id` INT AUTO_INCREMENT PRIMARY KEY,
                `user_id` INT NOT NULL,
                `tenant_id` INT NOT NULL DEFAULT 0,
                `device_id` VARCHAR(128) NOT NULL,
                `device_name` VARCHAR(160) NOT NULL DEFAULT 'Unknown Device',
                `device_brand` VARCHAR(64) NULL,
                `device_model` VARCHAR(96) NULL,
                `os_name` VARCHAR(32) NULL,
                `os_version` VARCHAR(32) NULL,
                `app_version` VARCHAR(32) NULL,
                `status` VARCHAR(24) NOT NULL DEFAULT 'approved',
                `is_primary` TINYINT(1) NOT NULL DEFAULT 1,
                `last_ip` VARCHAR(45) NULL,
                `last_session_id` VARCHAR(64) NULL,
                `blocked_attempts` INT NOT NULL DEFAULT 0,
                `blocked_reason` VARCHAR(255) NULL,
                `first_seen_at` DATETIME NOT NULL,
                `last_seen_at` DATETIME NOT NULL,
                `reset_by` INT NULL,
                `reset_at` DATETIME NULL,
                UNIQUE KEY `uniq_user_device` (`user_id`, `device_id`),
                INDEX `idx_ud_tenant_user` (`tenant_id`, `user_id`, `status`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $colStmt = $pdo->query("SHOW COLUMNS FROM `tenant_security_policies` LIKE 'strict_device_lock'");
        if (!$colStmt || !$colStmt->fetch()) {
            $pdo->exec("ALTER TABLE `tenant_security_policies` ADD COLUMN `strict_device_lock` TINYINT(1) NOT NULL DEFAULT 1 AFTER `single_session_only`");
        }

        $laCols = [
            'device_id' => "ALTER TABLE `login_activities` ADD COLUMN `device_id` VARCHAR(128) NULL AFTER `device_type`",
            'device_name' => "ALTER TABLE `login_activities` ADD COLUMN `device_name` VARCHAR(160) NULL AFTER `device_id`",
            'client_type' => "ALTER TABLE `login_activities` ADD COLUMN `client_type` VARCHAR(20) NOT NULL DEFAULT 'web' AFTER `device_name`",
        ];
        foreach ($laCols as $col => $ddl) {
            $cChk = $pdo->query("SHOW COLUMNS FROM `login_activities` LIKE '$col'");
            if (!$cChk || !$cChk->fetch()) {
                $pdo->exec($ddl);
            }
        }
    } catch (Throwable $e) {
        // Non-fatal if tables already migrated or read-only snapshot
    }
}

function getHttpHeadersLower(): array
{
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    return is_array($headers) ? array_change_key_case($headers, CASE_LOWER) : [];
}

function extractIncomingDeviceMeta(array $body = []): array
{
    $h = getHttpHeadersLower();
    $rawId = trim((string) ($body['device_id'] ?? $h['x-device-id'] ?? ($_SERVER['HTTP_X_DEVICE_ID'] ?? '')));
    $deviceId = substr(preg_replace('/[^a-zA-Z0-9._:-]/', '', $rawId), 0, 128);

    $deviceBrand = substr(trim((string) ($body['device_brand'] ?? $h['x-device-brand'] ?? ($_SERVER['HTTP_X_DEVICE_BRAND'] ?? ''))), 0, 64);
    $deviceModel = substr(trim((string) ($body['device_model'] ?? $h['x-device-model'] ?? ($_SERVER['HTTP_X_DEVICE_MODEL'] ?? ''))), 0, 96);
    $deviceName = substr(trim((string) ($body['device_name'] ?? $h['x-device-name'] ?? ($_SERVER['HTTP_X_DEVICE_NAME'] ?? ''))), 0, 160);
    if ($deviceName === '') {
        $deviceName = trim($deviceBrand . ' ' . $deviceModel);
    }
    if ($deviceName === '' && $deviceId !== '') {
        $deviceName = 'Mobile Device';
    }

    $osName = substr(trim((string) ($body['os_name'] ?? ($body['device_os'] ?? ($h['x-device-os'] ?? '')))), 0, 32);
    $osVersion = substr(trim((string) ($body['os_version'] ?? ($h['x-os-version'] ?? ''))), 0, 32);
    $appVersion = substr(trim((string) ($body['app_version'] ?? ($h['x-app-version'] ?? ''))), 0, 32);
    $clientTypeRaw = strtolower(trim((string) ($body['client_type'] ?? $h['x-client-type'] ?? ($_SERVER['HTTP_X_CLIENT_TYPE'] ?? ''))));
    $clientType = ($clientTypeRaw === 'mobile' || $deviceId !== '') ? 'mobile' : 'web';

    return [
        'device_id' => $deviceId,
        'device_name' => $deviceName,
        'device_brand' => $deviceBrand ?: null,
        'device_model' => $deviceModel ?: null,
        'os_name' => $osName ?: null,
        'os_version' => $osVersion ?: null,
        'app_version' => $appVersion ?: null,
        'client_type' => $clientType,
    ];
}

function getDeviceStatusLabel(?string $status): string
{
    switch (strtolower(trim((string) $status))) {
        case 'approved':
            return 'Active';
        case 'blocked':
            return 'Blocked';
        default:
            return 'Inactive';
    }
}

function getShortDeviceId(string $deviceId): string
{
    $clean = preg_replace('/[^a-zA-Z0-9]/', '', $deviceId);
    if ($clean === '')
        return '';
    return strlen($clean) <= 6 ? $clean : substr($clean, -4);
}

function formatDeviceLabel(?string $deviceName, ?string $deviceId): string
{
    $name = trim((string) ($deviceName ?? ''));
    $short = getShortDeviceId((string) ($deviceId ?? ''));
    if ($name === '' && $short === '')
        return '';
    if ($name === '')
        return 'Device #' . $short;
    return $short !== '' ? ($name . ' (' . $short . ')') : $name;
}

function isStrictDeviceLockEnabled(PDO $pdo, int $policyTenantId): bool
{
    ensureDeviceSecurityTables($pdo);
    try {
        $stmt = $pdo->prepare("SELECT strict_device_lock FROM tenant_security_policies WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$policyTenantId]);
        $val = $stmt->fetchColumn();
        if ($val === false || $val === null) {
            return true; // Strict Block enabled by default
        }
        return intval($val) === 1;
    } catch (Throwable $e) {
        return true;
    }
}

function logDeviceSecurityEvent(PDO $pdo, int $tenantId, int $userId, string $eventType, string $details, ?string $deviceId = null, ?string $deviceName = null): void
{
    try {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_location_events` (
                `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
                `tenant_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `device_id` VARCHAR(128) NULL,
                `device_name` VARCHAR(160) NULL,
                `event_type` VARCHAR(40) NOT NULL,
                `permission_mode` VARCHAR(24) NOT NULL DEFAULT 'unknown',
                `services_enabled` TINYINT(1) NOT NULL DEFAULT 1,
                `details` VARCHAR(255) NULL,
                `occurred_at` DATETIME NOT NULL,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX `idx_ule_user_time` (`user_id`, `occurred_at`),
                INDEX `idx_ule_tenant_time` (`tenant_id`, `occurred_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
        $stmt = $pdo->prepare("
            INSERT INTO user_location_events (tenant_id, user_id, device_id, device_name, event_type, permission_mode, services_enabled, details, occurred_at)
            VALUES (?, ?, ?, ?, ?, 'unknown', 1, ?, NOW())
        ");
        $stmt->execute([
            max(0, $tenantId),
            $userId,
            $deviceId ?: null,
            $deviceName ?: null,
            substr($eventType, 0, 40),
            substr($details, 0, 255),
        ]);
    } catch (Throwable $e) {
        // Non-fatal logging
    }
}

function verifyOrBindMobileDevice(
    PDO $pdo,
    array $user,
    array $meta,
    string $clientIp,
    ?string $sessionId = null,
    bool $recordAttemptOnly = false
): array {
    ensureDeviceSecurityTables($pdo);

    $deviceId = $meta['device_id'] ?? '';
    if ($deviceId === '') {
        return ['allowed' => true, 'legacy' => true];
    }

    $userId = intval($user['user_id'] ?? ($user['id'] ?? 0));
    $tenantId = !empty($user['tenant_id']) ? intval($user['tenant_id']) : 0;
    $policyTenantId = (($user['role'] ?? '') === 'Superadmin' || empty($user['tenant_id'])) ? 0 : $tenantId;
    $strictLock = isStrictDeviceLockEnabled($pdo, $policyTenantId);
    $now = date('Y-m-d H:i:s');
    $attemptedLabel = formatDeviceLabel($meta['device_name'], $deviceId);

    $appStmt = $pdo->prepare("
        SELECT * FROM user_devices
        WHERE user_id = ? AND status = 'approved'
        ORDER BY is_primary DESC, id ASC
        LIMIT 1
    ");
    $appStmt->execute([$userId]);
    $approvedRow = $appStmt->fetch(PDO::FETCH_ASSOC) ?: null;

    $currStmt = $pdo->prepare("SELECT * FROM user_devices WHERE user_id = ? AND device_id = ? LIMIT 1");
    $currStmt->execute([$userId, $deviceId]);
    $currRow = $currStmt->fetch(PDO::FETCH_ASSOC) ?: null;

    if ($currRow && $currRow['status'] === 'blocked') {
        $pdo->prepare("UPDATE user_devices SET blocked_attempts = blocked_attempts + 1, last_seen_at = ?, last_ip = ? WHERE id = ?")
            ->execute([$now, $clientIp, intval($currRow['id'])]);
        return [
            'allowed' => false,
            'code' => 'DEVICE_BLOCKED',
            'error' => "Access Blocked: Device {$attemptedLabel} has been blocked by your administrator.",
            'bound_device' => $approvedRow ? [
                'device_id' => $approvedRow['device_id'],
                'device_name' => $approvedRow['device_name'],
                'device_label' => formatDeviceLabel($approvedRow['device_name'], $approvedRow['device_id']),
            ] : null,
            'attempted_device' => [
                'device_id' => $deviceId,
                'device_name' => $meta['device_name'],
                'device_label' => $attemptedLabel,
            ],
        ];
    }

    if ($strictLock && $approvedRow && $approvedRow['device_id'] !== $deviceId) {
        $boundLabel = formatDeviceLabel($approvedRow['device_name'], $approvedRow['device_id']);
        $reason = "Blocked sign-in from {$attemptedLabel}; account is bound to {$boundLabel}.";
        $insBlk = $pdo->prepare("
            INSERT INTO user_devices
                (user_id, tenant_id, device_id, device_name, device_brand, device_model, os_name, os_version, app_version, status, is_primary, last_ip, blocked_attempts, blocked_reason, first_seen_at, last_seen_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'blocked', 0, ?, 1, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                device_name = VALUES(device_name),
                device_brand = COALESCE(VALUES(device_brand), device_brand),
                device_model = COALESCE(VALUES(device_model), device_model),
                os_name = COALESCE(VALUES(os_name), os_name),
                os_version = COALESCE(VALUES(os_version), os_version),
                app_version = COALESCE(VALUES(app_version), app_version),
                status = 'blocked',
                is_primary = 0,
                last_ip = VALUES(last_ip),
                blocked_attempts = blocked_attempts + 1,
                blocked_reason = VALUES(blocked_reason),
                last_seen_at = VALUES(last_seen_at)
        ");
        $insBlk->execute([
            $userId,
            $tenantId,
            $deviceId,
            $meta['device_name'] ?: 'Unknown Device',
            $meta['device_brand'],
            $meta['device_model'],
            $meta['os_name'],
            $meta['os_version'],
            $meta['app_version'],
            $clientIp,
            $reason,
            $now,
            $now,
        ]);

        logDeviceSecurityEvent($pdo, $tenantId, $userId, 'unauthorized_device_login', $reason, $deviceId, $meta['device_name']);

        return [
            'allowed' => false,
            'code' => 'DEVICE_LOCKED',
            'error' => "Access Blocked: Account is locked to {$boundLabel}. Ask your Admin to reset your bound device before signing in on {$attemptedLabel}.",
            'bound_device' => [
                'device_id' => $approvedRow['device_id'],
                'device_name' => $approvedRow['device_name'],
                'device_label' => $boundLabel,
            ],
            'attempted_device' => [
                'device_id' => $deviceId,
                'device_name' => $meta['device_name'],
                'device_label' => $attemptedLabel,
            ],
        ];
    }

    if ($recordAttemptOnly) {
        return ['allowed' => true];
    }

    // Bind / refresh approved device record
    $insOk = $pdo->prepare("
        INSERT INTO user_devices
            (user_id, tenant_id, device_id, device_name, device_brand, device_model, os_name, os_version, app_version, status, is_primary, last_ip, last_session_id, blocked_attempts, blocked_reason, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 1, ?, ?, 0, NULL, ?, ?)
        ON DUPLICATE KEY UPDATE
            tenant_id = VALUES(tenant_id),
            device_name = CASE WHEN VALUES(device_name) <> '' THEN VALUES(device_name) ELSE device_name END,
            device_brand = COALESCE(VALUES(device_brand), device_brand),
            device_model = COALESCE(VALUES(device_model), device_model),
            os_name = COALESCE(VALUES(os_name), os_name),
            os_version = COALESCE(VALUES(os_version), os_version),
            app_version = COALESCE(VALUES(app_version), app_version),
            status = 'approved',
            is_primary = 1,
            last_ip = VALUES(last_ip),
            last_session_id = COALESCE(VALUES(last_session_id), last_session_id),
            blocked_reason = NULL,
            last_seen_at = VALUES(last_seen_at)
    ");
    $insOk->execute([
        $userId,
        $tenantId,
        $deviceId,
        $meta['device_name'] ?: 'Mobile Device',
        $meta['device_brand'],
        $meta['device_model'],
        $meta['os_name'],
        $meta['os_version'],
        $meta['app_version'],
        $clientIp,
        $sessionId,
        $now,
        $now,
    ]);

    return [
        'allowed' => true,
        'device_id' => $deviceId,
        'device_name' => $meta['device_name'],
        'device_label' => $attemptedLabel,
    ];
}

function verifyActiveMobileDeviceAccess(PDO $pdo, int $userId, int $policyTenantId, string $deviceId): ?array
{
    if ($deviceId === '' || $userId <= 0) {
        return null;
    }
    ensureDeviceSecurityTables($pdo);

    $stmt = $pdo->prepare("SELECT id, device_id, device_name, app_version, os_version, last_seen_at, status FROM user_devices WHERE user_id = ?");
    $stmt->execute([$userId]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (empty($rows)) {
        $meta = extractIncomingDeviceMeta();
        if (($meta['client_type'] ?? '') === 'mobile' && !empty($meta['device_id'])) {
            $now = date('Y-m-d H:i:s');
            try {
                $seed = $pdo->prepare("
                    INSERT IGNORE INTO user_devices
                        (user_id, tenant_id, device_id, device_name, device_brand, device_model, os_name, os_version, app_version, status, is_primary, last_ip, first_seen_at, last_seen_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 1, ?, ?, ?)
                ");
                $seed->execute([
                    $userId,
                    max(0, $policyTenantId),
                    $deviceId,
                    $meta['device_name'] ?: 'Mobile Device',
                    $meta['device_brand'],
                    $meta['device_model'],
                    $meta['os_name'],
                    $meta['os_version'],
                    $meta['app_version'],
                    $_SERVER['REMOTE_ADDR'] ?? null,
                    $now,
                    $now,
                ]);
            } catch (Throwable $e) {
                // Non-fatal
            }
        }
        return null;
    }

    $curr = null;
    $approved = null;
    foreach ($rows as $r) {
        if ($r['device_id'] === $deviceId) {
            $curr = $r;
        }
        if ($r['status'] === 'approved' && $approved === null) {
            $approved = $r;
        }
    }

    if ($curr && $curr['status'] === 'blocked') {
        $lbl = formatDeviceLabel($curr['device_name'], $curr['device_id']);
        return [
            'http' => 401,
            'code' => 'DEVICE_BLOCKED',
            'error' => "Your device ({$lbl}) has been blocked by an administrator.",
        ];
    }

    if ($curr && $curr['status'] === 'unbound') {
        return [
            'http' => 401,
            'code' => 'SESSION_REVOKED',
            'error' => 'Your device binding was reset by an administrator. Please sign in again.',
        ];
    }

    if (isStrictDeviceLockEnabled($pdo, $policyTenantId) && $approved && $approved['device_id'] !== $deviceId) {
        $boundLabel = formatDeviceLabel($approved['device_name'], $approved['device_id']);
        return [
            'http' => 401,
            'code' => 'DEVICE_LOCKED',
            'error' => "Access denied: Account is strictly locked to {$boundLabel}.",
        ];
    }

    if ($curr && $curr['status'] === 'approved') {
        $meta = extractIncomingDeviceMeta();
        $inVer = $meta['app_version'] ?? null;
        $inOsVer = $meta['os_version'] ?? null;
        $inOsName = $meta['os_name'] ?? null;
        $inName = $meta['device_name'] ?? null;
        $lastSeenTs = !empty($curr['last_seen_at']) ? strtotime((string)$curr['last_seen_at']) : 0;
        $verChanged = $inVer !== null && $inVer !== '' && $inVer !== (string)($curr['app_version'] ?? '');
        $osChanged = $inOsVer !== null && $inOsVer !== '' && $inOsVer !== (string)($curr['os_version'] ?? '');
        $staleSeen = !$lastSeenTs || (time() - $lastSeenTs) >= 300;
        if ($verChanged || $osChanged || $staleSeen) {
            try {
                $upd = $pdo->prepare("
                    UPDATE user_devices
                    SET app_version = COALESCE(NULLIF(?, ''), app_version),
                        os_name = COALESCE(NULLIF(?, ''), os_name),
                        os_version = COALESCE(NULLIF(?, ''), os_version),
                        device_name = CASE WHEN ? <> '' THEN ? ELSE device_name END,
                        last_ip = COALESCE(NULLIF(?, ''), last_ip),
                        last_seen_at = ?
                    WHERE id = ?
                ");
                $upd->execute([
                    $inVer ?: '',
                    $inOsName ?: '',
                    $inOsVer ?: '',
                    $inName ?: '',
                    $inName ?: '',
                    $_SERVER['REMOTE_ADDR'] ?? '',
                    date('Y-m-d H:i:s'),
                    intval($curr['id']),
                ]);
            } catch (Throwable $e) {
                // Non-fatal
            }
        }
    }

    return null;
}

// Direct API Endpoint (/api/user-devices)
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'device_security.php' || in_array(($route ?? ''), ['user-devices', 'user-device'], true)) {
    require_once __DIR__ . '/auth_middleware.php';
    header('Content-Type: application/json');
    ensureDeviceSecurityTables($pdo);

    $caller = requireRole(['Admin', 'Manager', 'Superadmin']);
    $callerId = intval($caller['user_id']);
    $callerTenantId = intval($caller['tenant_id'] ?? 0);
    $isSuperadmin = (($caller['role'] ?? '') === 'Superadmin');

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    try {
        if ($method === 'GET') {
            $targetUserId = intval($_GET['user_id'] ?? 0);
            if ($targetUserId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'user_id is required.']);
                exit();
            }

            $uStmt = $pdo->prepare("SELECT id, tenant_id, first_name, last_name, email, role FROM users WHERE id = ? LIMIT 1");
            $uStmt->execute([$targetUserId]);
            $targetUser = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$targetUser) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'User not found.']);
                exit();
            }
            if (!$isSuperadmin && intval($targetUser['tenant_id']) !== $callerTenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                exit();
            }

            $dStmt = $pdo->prepare("
                SELECT * FROM user_devices
                WHERE user_id = ?
                ORDER BY (status = 'approved') DESC, is_primary DESC, last_seen_at DESC
            ");
            $dStmt->execute([$targetUserId]);
            $devices = array_map(function ($d) {
                $d['id'] = intval($d['id']);
                $d['user_id'] = intval($d['user_id']);
                $d['is_primary'] = intval($d['is_primary']) === 1;
                $d['blocked_attempts'] = intval($d['blocked_attempts'] ?? 0);
                $d['short_device_id'] = getShortDeviceId((string) $d['device_id']);
                $d['device_label'] = formatDeviceLabel($d['device_name'], $d['device_id']);
                $d['status_label'] = getDeviceStatusLabel($d['status'] ?? 'unbound');
                return $d;
            }, $dStmt->fetchAll(PDO::FETCH_ASSOC));

            echo json_encode([
                'success' => true,
                'user' => $targetUser,
                'devices' => $devices,
            ]);
            exit();
        }

        if ($method === 'POST') {
            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $postAction = trim((string) ($body['action'] ?? ($_GET['action'] ?? '')));
            $targetUserId = intval($body['user_id'] ?? 0);
            $deviceId = trim((string) ($body['device_id'] ?? ''));

            if ($targetUserId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Valid user_id is required.']);
                exit();
            }

            $uStmt = $pdo->prepare("SELECT id, tenant_id, first_name, last_name FROM users WHERE id = ? LIMIT 1");
            $uStmt->execute([$targetUserId]);
            $targetUser = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$targetUser) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'User not found.']);
                exit();
            }
            if (!$isSuperadmin && intval($targetUser['tenant_id']) !== $callerTenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                exit();
            }
            $tId = intval($targetUser['tenant_id'] ?: $callerTenantId);
            $now = date('Y-m-d H:i:s');

            if ($postAction === 'reset_user_devices') {
                $pdo->prepare("
                    UPDATE user_devices
                    SET status = 'unbound', is_primary = 0, blocked_reason = NULL, reset_by = ?, reset_at = ?
                    WHERE user_id = ? AND status IN ('approved', 'blocked')
                ")->execute([$callerId, $now, $targetUserId]);

                $pdo->prepare("
                    UPDATE login_activities
                    SET status = 'revoked'
                    WHERE user_id = ? AND status = 'active' AND client_type = 'mobile'
                ")->execute([$targetUserId]);

                logDeviceSecurityEvent(
                    $pdo,
                    $tId,
                    $targetUserId,
                    'device_binding_reset',
                    "Admin reset mobile device lock; next mobile login will bind new phone."
                );

                echo json_encode([
                    'success' => true,
                    'message' => 'Device lock reset cleanly. The user can now bind a new mobile device on next sign-in.',
                ]);
                exit();
            }

            if ($postAction === 'block_device') {
                if ($deviceId === '') {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'device_id is required.']);
                    exit();
                }
                $pdo->prepare("
                    UPDATE user_devices
                    SET status = 'blocked', is_primary = 0, blocked_reason = 'Blocked by administrator', reset_by = ?, reset_at = ?
                    WHERE user_id = ? AND device_id = ?
                ")->execute([$callerId, $now, $targetUserId, $deviceId]);

                $pdo->prepare("
                    UPDATE login_activities
                    SET status = 'revoked'
                    WHERE user_id = ? AND device_id = ? AND status = 'active'
                ")->execute([$targetUserId, $deviceId]);

                logDeviceSecurityEvent(
                    $pdo,
                    $tId,
                    $targetUserId,
                    'device_blocked',
                    "Admin blocked device " . getShortDeviceId($deviceId),
                    $deviceId
                );

                echo json_encode(['success' => true, 'message' => 'Device blocked and active session revoked.']);
                exit();
            }

            if ($postAction === 'approve_device') {
                if ($deviceId === '') {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'device_id is required.']);
                    exit();
                }
                $pdo->prepare("
                    UPDATE user_devices
                    SET status = 'unbound', is_primary = 0, reset_by = ?, reset_at = ?
                    WHERE user_id = ? AND device_id <> ? AND status = 'approved'
                ")->execute([$callerId, $now, $targetUserId, $deviceId]);

                $pdo->prepare("
                    UPDATE user_devices
                    SET status = 'approved', is_primary = 1, blocked_reason = NULL, reset_by = ?, reset_at = ?
                    WHERE user_id = ? AND device_id = ?
                ")->execute([$callerId, $now, $targetUserId, $deviceId]);

                $pdo->prepare("
                    UPDATE login_activities
                    SET status = 'revoked'
                    WHERE user_id = ? AND client_type = 'mobile' AND COALESCE(device_id, '') <> ? AND status = 'active'
                ")->execute([$targetUserId, $deviceId]);

                logDeviceSecurityEvent(
                    $pdo,
                    $tId,
                    $targetUserId,
                    'device_approved',
                    "Admin activated & bound device " . getShortDeviceId($deviceId),
                    $deviceId
                );

                echo json_encode(['success' => true, 'message' => 'Device set to Active and bound cleanly.']);
                exit();
            }

            if ($postAction === 'deactivate_device') {
                if ($deviceId === '') {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'device_id is required.']);
                    exit();
                }
                $pdo->prepare("
                    UPDATE user_devices
                    SET status = 'unbound', is_primary = 0, blocked_reason = NULL, reset_by = ?, reset_at = ?
                    WHERE user_id = ? AND device_id = ?
                ")->execute([$callerId, $now, $targetUserId, $deviceId]);

                $pdo->prepare("
                    UPDATE login_activities
                    SET status = 'revoked'
                    WHERE user_id = ? AND device_id = ? AND status = 'active'
                ")->execute([$targetUserId, $deviceId]);

                logDeviceSecurityEvent(
                    $pdo,
                    $tId,
                    $targetUserId,
                    'device_deactivated',
                    "Admin set device " . getShortDeviceId($deviceId) . " to Inactive",
                    $deviceId
                );

                echo json_encode(['success' => true, 'message' => 'Device set to Inactive and active session ended.']);
                exit();
            }

            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Unknown action.']);
            exit();
        }

        http_response_code(405);
        echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => $e->getMessage()]);
    }
    exit();
}
