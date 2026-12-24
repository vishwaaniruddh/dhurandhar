<?php
// location_tracking.php - Precision GPS tracking, per-user schedule overrides, on-demand pings, and travel stop analysis
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/device_security.php';
require_once __DIR__ . '/socket_helper.php';
if (file_exists(__DIR__ . '/../modules/hrms/shifts_helper.php')) {
    require_once __DIR__ . '/../modules/hrms/shifts_helper.php';
}

function ensureLocationTrackingTables(PDO $pdo): void {
    static $ready = false;
    if ($ready) {
        return;
    }
    $ready = true;
    try {
        ensureDeviceSecurityTables($pdo);

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_location_logs` (
                `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
                `tenant_id` INT NOT NULL,
                `user_id` INT NOT NULL,
                `device_id` VARCHAR(128) NOT NULL DEFAULT '',
                `latitude` DECIMAL(10, 7) NOT NULL,
                `longitude` DECIMAL(11, 7) NOT NULL,
                `accuracy` DECIMAL(8, 2) NULL,
                `altitude` DECIMAL(8, 2) NULL,
                `speed` DECIMAL(8, 2) NULL,
                `heading` DECIMAL(6, 2) NULL,
                `address` VARCHAR(255) NULL,
                `source` VARCHAR(32) NOT NULL DEFAULT 'foreground',
                `request_id` VARCHAR(64) NULL,
                `app_state` VARCHAR(32) NULL,
                `device_os` VARCHAR(32) NULL,
                `device_name` VARCHAR(160) NULL,
                `permission_mode` VARCHAR(24) NULL,
                `captured_at` DATETIME NOT NULL,
                `dwell_until` DATETIME NULL,
                `heartbeat_count` INT NOT NULL DEFAULT 1,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX `idx_loc_tenant_user_time` (`tenant_id`, `user_id`, `captured_at`),
                INDEX `idx_loc_user_device_time` (`user_id`, `device_id`, `captured_at`),
                INDEX `idx_loc_tenant_time` (`tenant_id`, `captured_at`),
                INDEX `idx_loc_user_id_desc` (`user_id`, `id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $alterCols = [
            'device_id' => "ALTER TABLE `user_location_logs` ADD COLUMN `device_id` VARCHAR(128) NOT NULL DEFAULT '' AFTER `user_id`",
            'device_name' => "ALTER TABLE `user_location_logs` ADD COLUMN `device_name` VARCHAR(160) NULL AFTER `device_os`",
            'request_id' => "ALTER TABLE `user_location_logs` ADD COLUMN `request_id` VARCHAR(64) NULL AFTER `source`",
            'permission_mode' => "ALTER TABLE `user_location_logs` ADD COLUMN `permission_mode` VARCHAR(24) NULL AFTER `device_os`",
            'dwell_until' => "ALTER TABLE `user_location_logs` ADD COLUMN `dwell_until` DATETIME NULL AFTER `captured_at`",
            'heartbeat_count' => "ALTER TABLE `user_location_logs` ADD COLUMN `heartbeat_count` INT NOT NULL DEFAULT 1 AFTER `dwell_until`",
        ];
        foreach ($alterCols as $col => $ddl) {
            $colStmt = $pdo->query("SHOW COLUMNS FROM `user_location_logs` LIKE '$col'");
            if (!$colStmt || !$colStmt->fetch()) {
                $pdo->exec($ddl);
            }
        }
        $idxStmt = $pdo->query("SHOW INDEX FROM `user_location_logs` WHERE Key_name = 'idx_loc_user_device_time'");
        if (!$idxStmt || !$idxStmt->fetch()) {
            $pdo->exec("ALTER TABLE `user_location_logs` ADD INDEX `idx_loc_user_device_time` (`user_id`, `device_id`, `captured_at`)");
        }

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_location_current` (
                `user_id` INT NOT NULL,
                `device_id` VARCHAR(128) NOT NULL DEFAULT '',
                `tenant_id` INT NOT NULL,
                `last_log_id` BIGINT NULL,
                `latitude` DECIMAL(10, 7) NOT NULL,
                `longitude` DECIMAL(11, 7) NOT NULL,
                `accuracy` DECIMAL(8, 2) NULL,
                `altitude` DECIMAL(8, 2) NULL,
                `speed` DECIMAL(8, 2) NULL,
                `heading` DECIMAL(6, 2) NULL,
                `address` VARCHAR(255) NULL,
                `source` VARCHAR(32) NOT NULL DEFAULT 'foreground',
                `app_state` VARCHAR(32) NULL,
                `device_os` VARCHAR(32) NULL,
                `device_name` VARCHAR(160) NULL,
                `permission_mode` VARCHAR(24) NOT NULL DEFAULT 'unknown',
                `services_enabled` TINYINT(1) NOT NULL DEFAULT 1,
                `is_moving` TINYINT(1) NOT NULL DEFAULT 0,
                `heartbeat_count` INT NOT NULL DEFAULT 1,
                `first_seen_at_spot` DATETIME NOT NULL,
                `last_captured_at` DATETIME NOT NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`user_id`, `device_id`),
                INDEX `idx_ulc_tenant` (`tenant_id`, `last_captured_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $ulcCols = [
            'device_id' => "ALTER TABLE `user_location_current` ADD COLUMN `device_id` VARCHAR(128) NOT NULL DEFAULT '' AFTER `user_id`",
            'device_name' => "ALTER TABLE `user_location_current` ADD COLUMN `device_name` VARCHAR(160) NULL AFTER `device_os`",
            'services_enabled' => "ALTER TABLE `user_location_current` ADD COLUMN `services_enabled` TINYINT(1) NOT NULL DEFAULT 1 AFTER `permission_mode`",
        ];
        foreach ($ulcCols as $col => $ddl) {
            $cStmt = $pdo->query("SHOW COLUMNS FROM `user_location_current` LIKE '$col'");
            if (!$cStmt || !$cStmt->fetch()) {
                $pdo->exec($ddl);
            }
        }
        $pkUlc = $pdo->query("SHOW INDEX FROM `user_location_current` WHERE Key_name = 'PRIMARY'")->fetchAll(PDO::FETCH_ASSOC);
        if (count($pkUlc) < 2) {
            $pdo->exec("ALTER TABLE `user_location_current` DROP PRIMARY KEY, ADD PRIMARY KEY (`user_id`, `device_id`)");
        }

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_daily_location_summary` (
                `user_id` INT NOT NULL,
                `device_id` VARCHAR(128) NOT NULL DEFAULT '',
                `log_date` DATE NOT NULL,
                `tenant_id` INT NOT NULL,
                `pings_count` INT NOT NULL DEFAULT 0,
                `heartbeats_collapsed` INT NOT NULL DEFAULT 0,
                `distance_km` DECIMAL(10, 3) NOT NULL DEFAULT 0.000,
                `last_lat` DECIMAL(10, 7) NULL,
                `last_lng` DECIMAL(11, 7) NULL,
                `last_ts` DATETIME NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (`user_id`, `device_id`, `log_date`),
                INDEX `idx_udls_tenant_date` (`tenant_id`, `log_date`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $udlsDevCol = $pdo->query("SHOW COLUMNS FROM `user_daily_location_summary` LIKE 'device_id'");
        if (!$udlsDevCol || !$udlsDevCol->fetch()) {
            $pdo->exec("ALTER TABLE `user_daily_location_summary` ADD COLUMN `device_id` VARCHAR(128) NOT NULL DEFAULT '' AFTER `user_id`");
        }
        $pkUdls = $pdo->query("SHOW INDEX FROM `user_daily_location_summary` WHERE Key_name = 'PRIMARY'")->fetchAll(PDO::FETCH_ASSOC);
        if (count($pkUdls) < 3) {
            $pdo->exec("ALTER TABLE `user_daily_location_summary` DROP PRIMARY KEY, ADD PRIMARY KEY (`user_id`, `device_id`, `log_date`)");
        }

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `tenant_location_settings` (
                `tenant_id` INT PRIMARY KEY,
                `tracking_interval_seconds` INT NOT NULL DEFAULT 300,
                `min_distance_meters` INT NOT NULL DEFAULT 25,
                `require_background` TINYINT(1) NOT NULL DEFAULT 1,
                `gps_mandatory` TINYINT(1) NOT NULL DEFAULT 1,
                `working_hours_only` TINYINT(1) NOT NULL DEFAULT 1,
                `working_hours_start` TIME NULL DEFAULT '09:30:00',
                `working_hours_end` TIME NULL DEFAULT '18:30:00',
                `working_days` VARCHAR(64) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat',
                `updated_by` INT NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");

        $tlsExtraCols = [
            'gps_mandatory' => "ALTER TABLE `tenant_location_settings` ADD COLUMN `gps_mandatory` TINYINT(1) NOT NULL DEFAULT 1 AFTER `require_background`",
            'working_hours_only' => "ALTER TABLE `tenant_location_settings` ADD COLUMN `working_hours_only` TINYINT(1) NOT NULL DEFAULT 1 AFTER `gps_mandatory`",
            'working_hours_start' => "ALTER TABLE `tenant_location_settings` ADD COLUMN `working_hours_start` TIME NULL DEFAULT '09:30:00' AFTER `working_hours_only`",
            'working_hours_end' => "ALTER TABLE `tenant_location_settings` ADD COLUMN `working_hours_end` TIME NULL DEFAULT '18:30:00' AFTER `working_hours_start`",
            'working_days' => "ALTER TABLE `tenant_location_settings` ADD COLUMN `working_days` VARCHAR(64) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat' AFTER `working_hours_end`",
        ];
        foreach ($tlsExtraCols as $tCol => $tAlterSql) {
            try {
                $chk = $pdo->query("SHOW COLUMNS FROM `tenant_location_settings` LIKE '{$tCol}'");
                if (!$chk || !$chk->fetch()) {
                    $pdo->exec($tAlterSql);
                }
            } catch (\Throwable $e) {}
        }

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

        $uleCols = [
            'device_id' => "ALTER TABLE `user_location_events` ADD COLUMN `device_id` VARCHAR(128) NULL AFTER `user_id`",
            'device_name' => "ALTER TABLE `user_location_events` ADD COLUMN `device_name` VARCHAR(160) NULL AFTER `device_id`",
        ];
        foreach ($uleCols as $col => $ddl) {
            $cStmt = $pdo->query("SHOW COLUMNS FROM `user_location_events` LIKE '$col'");
            if (!$cStmt || !$cStmt->fetch()) {
                $pdo->exec($ddl);
            }
        }

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_location_settings` (
                `user_id` INT PRIMARY KEY,
                `tenant_id` INT NOT NULL,
                `tracking_interval_seconds` INT NULL,
                `min_distance_meters` INT NULL,
                `tracking_enabled` TINYINT(1) NOT NULL DEFAULT 1,
                `ping_request_id` VARCHAR(64) NULL,
                `ping_requested_by` INT NULL,
                `ping_requested_at` DATETIME NULL,
                `ping_fulfilled_at` DATETIME NULL,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX `idx_uls_tenant` (`tenant_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
    } catch (Throwable $e) {
        // Non-fatal if already up to date
    }
}

function syncLocationHotStateBackfill(PDO $pdo, array $missingUserIds, string $dateStr): void {
    if (empty($missingUserIds)) {
        return;
    }
    $uids = array_values(array_unique(array_map('intval', $missingUserIds)));
    $placeholders = implode(',', array_fill(0, count($uids), '?'));

    // Seed missing user_location_current rows from latest log row per (user_id, device_id)
    $stmt = $pdo->prepare("
        SELECT l.*
        FROM user_location_logs l
        INNER JOIN (
            SELECT user_id, COALESCE(device_id, '') AS dev_id, MAX(id) AS max_id
            FROM user_location_logs
            WHERE user_id IN ($placeholders)
            GROUP BY user_id, COALESCE(device_id, '')
        ) m ON m.max_id = l.id
    ");
    $stmt->execute($uids);
    $latestRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    if (!empty($latestRows)) {
        $addrStmt = $pdo->prepare("
            SELECT latitude, longitude, address
            FROM user_location_logs
            WHERE user_id = ? AND address IS NOT NULL AND address != ''
            ORDER BY id DESC LIMIT 1
        ");
        $insCur = $pdo->prepare("
            INSERT INTO user_location_current
                (user_id, device_id, tenant_id, last_log_id, latitude, longitude, accuracy, altitude, speed, heading, address, source, app_state, device_os, device_name, permission_mode, is_moving, heartbeat_count, first_seen_at_spot, last_captured_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                last_log_id = VALUES(last_log_id),
                device_name = COALESCE(NULLIF(VALUES(device_name), ''), device_name)
        ");

        foreach ($latestRows as $r) {
            $addr = $r['address'];
            if (empty($addr)) {
                $addrStmt->execute([intval($r['user_id'])]);
                $aRow = $addrStmt->fetch(PDO::FETCH_ASSOC);
                if ($aRow && haversineKm(floatval($r['latitude']), floatval($r['longitude']), floatval($aRow['latitude']), floatval($aRow['longitude'])) <= 0.1) {
                    $addr = $aRow['address'];
                }
            }
            $cap = $r['dwell_until'] ?: $r['captured_at'];
            $insCur->execute([
                intval($r['user_id']),
                trim((string)($r['device_id'] ?? '')),
                intval($r['tenant_id']),
                intval($r['id']),
                floatval($r['latitude']),
                floatval($r['longitude']),
                $r['accuracy'] !== null ? floatval($r['accuracy']) : null,
                $r['altitude'] !== null ? floatval($r['altitude']) : null,
                $r['speed'] !== null ? floatval($r['speed']) : null,
                $r['heading'] !== null ? floatval($r['heading']) : null,
                $addr ?: null,
                $r['source'] ?: 'foreground',
                $r['app_state'] ?: null,
                $r['device_os'] ?: null,
                $r['device_name'] ?: null,
                $r['permission_mode'] ?: 'unknown',
                max(1, intval($r['heartbeat_count'] ?? 1)),
                $r['captured_at'],
                $cap,
            ]);
        }
    }

    rebuildDailySummaryFromLogs($pdo, $uids, $dateStr);
}

function rebuildDailySummaryFromLogs(PDO $pdo, array $userIds, string $dateStr): void {
    $uids = array_values(array_unique(array_filter(array_map('intval', $userIds), fn($v) => $v > 0)));
    if (empty($uids)) {
        return;
    }
    $placeholders = implode(',', array_fill(0, count($uids), '?'));
    $dStmt = $pdo->prepare("
        SELECT user_id, COALESCE(device_id, '') AS device_id, tenant_id, latitude, longitude, accuracy, captured_at, dwell_until, heartbeat_count
        FROM user_location_logs
        WHERE user_id IN ($placeholders) AND captured_at >= ? AND captured_at <= ?
        ORDER BY user_id ASC, COALESCE(device_id, '') ASC, captured_at ASC, id ASC
    ");
    $dStmt->execute([...$uids, $dateStr . ' 00:00:00', $dateStr . ' 23:59:59']);
    $dayStats = [];
    $prevPts = [];
    while ($pt = $dStmt->fetch(PDO::FETCH_ASSOC)) {
        $uid = intval($pt['user_id']);
        $devId = trim((string)($pt['device_id'] ?? ''));
        $sKey = $uid . '|' . $devId;
        $lat = floatval($pt['latitude']);
        $lng = floatval($pt['longitude']);
        $acc = $pt['accuracy'] !== null ? floatval($pt['accuracy']) : null;
        $ts = strtotime($pt['captured_at']) ?: 0;
        $hb = max(1, intval($pt['heartbeat_count'] ?? 1));
        if (!isset($dayStats[$sKey])) {
            $dayStats[$sKey] = [
                'user_id' => $uid,
                'device_id' => $devId,
                'tenant_id' => intval($pt['tenant_id']),
                'pings' => 0,
                'collapsed' => 0,
                'km' => 0.0,
                'last_lat' => $lat,
                'last_lng' => $lng,
                'last_ts' => $pt['dwell_until'] ?: $pt['captured_at'],
            ];
        }
        $dayStats[$sKey]['pings']++;
        $dayStats[$sKey]['collapsed'] += max(0, $hb - 1);
        $dayStats[$sKey]['last_lat'] = $lat;
        $dayStats[$sKey]['last_lng'] = $lng;
        $dayStats[$sKey]['last_ts'] = $pt['dwell_until'] ?: $pt['captured_at'];
        if (isset($prevPts[$sKey])) {
            $seg = haversineKm($prevPts[$sKey][0], $prevPts[$sKey][1], $lat, $lng);
            $dtHrs = max(1, $ts - $prevPts[$sKey][2]) / 3600.0;
            $impKmh = $seg / $dtHrs;
            if (!($seg > 0.5 && $impKmh > 220 && ($acc === null || $acc > 120)) && !($seg > 1.0 && $impKmh > 350)) {
                if ($seg >= 0.015) {
                    $dayStats[$sKey]['km'] += $seg;
                }
                $prevPts[$sKey] = [$lat, $lng, $ts];
            }
        } else {
            $prevPts[$sKey] = [$lat, $lng, $ts];
        }
    }

    if (!empty($dayStats)) {
        $insDay = $pdo->prepare("
            INSERT INTO user_daily_location_summary
                (user_id, device_id, log_date, tenant_id, pings_count, heartbeats_collapsed, distance_km, last_lat, last_lng, last_ts)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                pings_count = VALUES(pings_count),
                heartbeats_collapsed = VALUES(heartbeats_collapsed),
                distance_km = VALUES(distance_km),
                last_lat = VALUES(last_lat),
                last_lng = VALUES(last_lng),
                last_ts = VALUES(last_ts)
        ");
        foreach ($dayStats as $st) {
            $insDay->execute([
                $st['user_id'],
                $st['device_id'],
                $dateStr,
                $st['tenant_id'],
                $st['pings'],
                $st['collapsed'],
                round($st['km'], 3),
                $st['last_lat'],
                $st['last_lng'],
                $st['last_ts'],
            ]);
        }
    }
}

function getTenantLocationConfig(PDO $pdo, int $tenantId): array {
    ensureLocationTrackingTables($pdo);
    $tid = max(1, $tenantId);
    $stmt = $pdo->prepare("
        SELECT tenant_id, tracking_interval_seconds, min_distance_meters, require_background,
               COALESCE(gps_mandatory, 1) AS gps_mandatory,
               COALESCE(working_hours_only, 1) AS working_hours_only,
               working_hours_start,
               working_hours_end,
               COALESCE(NULLIF(working_days, ''), 'Mon,Tue,Wed,Thu,Fri,Sat') AS working_days,
               updated_at
        FROM tenant_location_settings
        WHERE tenant_id = ?
        LIMIT 1
    ");
    $stmt->execute([$tid]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    $fallbackStart = '09:30:00';
    $fallbackEnd = '18:30:00';
    try {
        $as = $pdo->prepare("SELECT shift_start, shift_end FROM hrms_attendance_settings WHERE tenant_id = ? LIMIT 1");
        $as->execute([$tid]);
        $asRow = $as->fetch(PDO::FETCH_ASSOC);
        if ($asRow) {
            if (!empty($asRow['shift_start'])) $fallbackStart = substr((string)$asRow['shift_start'], 0, 8);
            if (!empty($asRow['shift_end'])) $fallbackEnd = substr((string)$asRow['shift_end'], 0, 8);
        }
    } catch (\Throwable $e) {}

    if (!$row) {
        return [
            'tenant_id' => $tid,
            'tracking_interval_seconds' => 300,
            'min_distance_meters' => 25,
            'require_background' => 1,
            'gps_mandatory' => 1,
            'working_hours_only' => 1,
            'working_hours_start' => substr($fallbackStart, 0, 5),
            'working_hours_end' => substr($fallbackEnd, 0, 5),
            'working_days' => 'Mon,Tue,Wed,Thu,Fri,Sat',
            'updated_at' => null,
        ];
    }
    return [
        'tenant_id' => intval($row['tenant_id']),
        'tracking_interval_seconds' => max(15, intval($row['tracking_interval_seconds'])),
        'min_distance_meters' => max(0, intval($row['min_distance_meters'])),
        'require_background' => intval($row['require_background']) ? 1 : 0,
        'gps_mandatory' => intval($row['gps_mandatory']) ? 1 : 0,
        'working_hours_only' => intval($row['working_hours_only']) ? 1 : 0,
        'working_hours_start' => substr($row['working_hours_start'] ?: $fallbackStart, 0, 5),
        'working_hours_end' => substr($row['working_hours_end'] ?: $fallbackEnd, 0, 5),
        'working_days' => $row['working_days'] ?: 'Mon,Tue,Wed,Thu,Fri,Sat',
        'updated_at' => $row['updated_at'],
    ];
}

function evaluateUserLocationTrackingWindow(
    PDO $pdo,
    int $userId,
    int $tenantId,
    array $tenantCfg,
    ?int $atTimestamp = null,
    array &$dayCache = []
): array {
    $ts = $atTimestamp ?: time();
    $dateStr = date('Y-m-d', $ts);
    $dow = date('D', $ts);
    $startHm = substr((string)($tenantCfg['working_hours_start'] ?? '09:30'), 0, 5);
    $endHm = substr((string)($tenantCfg['working_hours_end'] ?? '18:30'), 0, 5);
    $daysStr = (string)($tenantCfg['working_days'] ?? 'Mon,Tue,Wed,Thu,Fri,Sat');
    $onlyWh = !array_key_exists('working_hours_only', $tenantCfg) || !empty($tenantCfg['working_hours_only']);

    if (!$onlyWh) {
        return [
            'allowed' => true,
            'reason' => 'ok',
            'working_hours_only' => false,
            'window_start' => $startHm,
            'window_end' => $endHm,
            'working_days' => $daysStr,
            'server_time' => date('Y-m-d H:i:s'),
        ];
    }

    $cacheKey = "{$tenantId}:{$userId}:{$dateStr}";
    if (!isset($dayCache[$cacheKey])) {
        $info = [
            'is_holiday' => false,
            'on_leave' => false,
            'is_absent' => false,
            'clock_in_ts' => null,
            'clock_out_ts' => null,
            'shift_id' => null,
            'shift_name' => null,
            'window_start' => $startHm,
            'window_end' => $endHm,
            'working_days' => $daysStr,
            'weekly_offs' => null,
        ];
        try {
            $holStmt = $pdo->prepare("SELECT id FROM hrms_holidays WHERE tenant_id = ? AND date = ? LIMIT 1");
            $holStmt->execute([$tenantId, $dateStr]);
            if ($holStmt->fetchColumn()) {
                $info['is_holiday'] = true;
            }

            $empStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND user_id = ? LIMIT 1");
            $empStmt->execute([$tenantId, $userId]);
            $empId = intval($empStmt->fetchColumn());

            if ($empId > 0) {
                if (function_exists('getEmployeeEffectiveShiftForDate')) {
                    ensureHrmsShiftsSchema($pdo);
                    $effShift = getEmployeeEffectiveShiftForDate($pdo, $tenantId, $empId, $dateStr, [
                        'shift_start' => $startHm . ':00',
                        'shift_end' => $endHm . ':00',
                    ]);
                    if (!empty($effShift['shift_id'])) {
                        $info['shift_id'] = intval($effShift['shift_id']);
                        $info['shift_name'] = (string)($effShift['shift_name'] ?? 'Assigned Shift');
                        $info['window_start'] = substr((string)($effShift['shift_start'] ?? $startHm), 0, 5);
                        $info['window_end'] = substr((string)($effShift['shift_end'] ?? $endHm), 0, 5);
                        $offs = array_filter(array_map('trim', explode(',', (string)($effShift['weekly_offs'] ?? 'Sun'))));
                        $info['weekly_offs'] = implode(',', $offs);
                        $allWeekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                        $info['working_days'] = implode(',', array_values(array_diff($allWeekDays, $offs)));
                    }
                }

                $lvStmt = $pdo->prepare("
                    SELECT id FROM hrms_leave_requests
                    WHERE tenant_id = ? AND employee_id = ? AND status = 'Approved'
                      AND ? BETWEEN from_date AND to_date
                    LIMIT 1
                ");
                $lvStmt->execute([$tenantId, $empId, $dateStr]);
                if ($lvStmt->fetchColumn()) {
                    $info['on_leave'] = true;
                }

                $attStmt = $pdo->prepare("
                    SELECT status, clock_in, clock_out
                    FROM hrms_attendance
                    WHERE tenant_id = ? AND employee_id = ? AND date = ?
                    LIMIT 1
                ");
                $attStmt->execute([$tenantId, $empId, $dateStr]);
                $att = $attStmt->fetch(PDO::FETCH_ASSOC);
                if ($att) {
                    $stLower = strtolower(trim((string)($att['status'] ?? '')));
                    $ciRaw = trim((string)($att['clock_in'] ?? ''));
                    $coRaw = trim((string)($att['clock_out'] ?? ''));
                    $hasCi = ($ciRaw !== '' && $ciRaw !== '00:00:00' && $ciRaw !== '00:00');
                    $hasCo = ($hasCi && $coRaw !== '' && $coRaw !== '00:00:00' && $coRaw !== '00:00');

                    if ($hasCi) {
                        $ciTs = strtotime(strlen($ciRaw) > 8 ? $ciRaw : "{$dateStr} {$ciRaw}");
                        if ($ciTs !== false) $info['clock_in_ts'] = $ciTs;
                    }
                    if ($hasCo) {
                        $coTs = strtotime(strlen($coRaw) > 8 ? $coRaw : "{$dateStr} {$coRaw}");
                        if ($coTs !== false) $info['clock_out_ts'] = $coTs;
                    }
                    if (!$hasCi) {
                        if (in_array($stLower, ['on leave', 'leave'], true)) $info['on_leave'] = true;
                        elseif ($stLower === 'holiday') $info['is_holiday'] = true;
                        elseif ($stLower === 'absent') $info['is_absent'] = true;
                    }
                }
            }
        } catch (\Throwable $e) {
            // fail open if HRMS tables aren't present
        }
        $dayCache[$cacheKey] = $info;
    }
    $day = $dayCache[$cacheKey];
    $effStartHm = $day['window_start'] ?: $startHm;
    $effEndHm = $day['window_end'] ?: $endHm;
    $effDaysStr = $day['working_days'] ?: $daysStr;

    // Check leave / holiday first (unless employee actively clocked in without clocking out)
    $activelyPunchedAtTs = ($day['clock_in_ts'] !== null && $ts >= $day['clock_in_ts'] && ($day['clock_out_ts'] === null || $ts < $day['clock_out_ts']));
    if ($day['on_leave'] && !$activelyPunchedAtTs) {
        return [
            'allowed' => false,
            'reason' => 'on_leave',
            'working_hours_only' => true,
            'window_start' => $effStartHm,
            'window_end' => $effEndHm,
            'working_days' => $effDaysStr,
            'shift_id' => $day['shift_id'],
            'shift_name' => $day['shift_name'],
            'server_time' => date('Y-m-d H:i:s'),
        ];
    }
    if ($day['is_holiday'] && !$activelyPunchedAtTs) {
        return [
            'allowed' => false,
            'reason' => 'holiday',
            'working_hours_only' => true,
            'window_start' => $effStartHm,
            'window_end' => $effEndHm,
            'working_days' => $effDaysStr,
            'shift_id' => $day['shift_id'],
            'shift_name' => $day['shift_name'],
            'server_time' => date('Y-m-d H:i:s'),
        ];
    }

    // Check if employee already clocked out prior to $ts
    if ($day['clock_out_ts'] !== null && $day['clock_in_ts'] !== null && $day['clock_out_ts'] >= $day['clock_in_ts'] && $ts >= $day['clock_out_ts']) {
        return [
            'allowed' => false,
            'reason' => 'clocked_out',
            'working_hours_only' => true,
            'window_start' => $effStartHm,
            'window_end' => $effEndHm,
            'working_days' => $effDaysStr,
            'shift_id' => $day['shift_id'],
            'shift_name' => $day['shift_name'],
            'server_time' => date('Y-m-d H:i:s'),
        ];
    }

    $allowedDays = array_filter(array_map('trim', explode(',', $effDaysStr)));
    if (!$activelyPunchedAtTs && !empty($allowedDays) && !in_array($dow, $allowedDays, true)) {
        return [
            'allowed' => false,
            'reason' => 'non_working_day',
            'working_hours_only' => true,
            'window_start' => $effStartHm,
            'window_end' => $effEndHm,
            'working_days' => $effDaysStr,
            'shift_id' => $day['shift_id'],
            'shift_name' => $day['shift_name'],
            'server_time' => date('Y-m-d H:i:s'),
        ];
    }

    $sTime = strlen($effStartHm) === 5 ? "{$effStartHm}:00" : $effStartHm;
    $eTime = strlen($effEndHm) === 5 ? "{$effEndHm}:00" : $effEndHm;
    $startTs = strtotime("{$dateStr} {$sTime}");
    $endTs = strtotime("{$dateStr} {$eTime}");
    $withinHours = true;
    if ($startTs !== false && $endTs !== false) {
        if ($endTs > $startTs) {
            $withinHours = ($ts >= $startTs && $ts <= $endTs);
        } elseif ($endTs < $startTs) {
            // Night shift crossing midnight
            $withinHours = ($ts >= $startTs || $ts <= $endTs);
        }
    }

    return [
        'allowed' => $withinHours,
        'reason' => $withinHours ? 'ok' : 'outside_hours',
        'working_hours_only' => true,
        'window_start' => $effStartHm,
        'window_end' => $effEndHm,
        'working_days' => $effDaysStr,
        'shift_id' => $day['shift_id'],
        'shift_name' => $day['shift_name'],
        'server_time' => date('Y-m-d H:i:s'),
    ];
}

function getEffectiveUserLocationConfig(PDO $pdo, int $userId, int $tenantId): array {
    $tenantCfg = getTenantLocationConfig($pdo, $tenantId);
    $uStmt = $pdo->prepare("SELECT tracking_interval_seconds, min_distance_meters, tracking_enabled, ping_request_id, ping_requested_at, ping_fulfilled_at FROM user_location_settings WHERE user_id = ? LIMIT 1");
    $uStmt->execute([$userId]);
    $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);

    $userOverride = ($uRow && $uRow['tracking_interval_seconds'] !== null) ? max(15, intval($uRow['tracking_interval_seconds'])) : null;
    $userMinDist = ($uRow && $uRow['min_distance_meters'] !== null) ? max(0, intval($uRow['min_distance_meters'])) : null;
    $trackingEnabled = $uRow ? (intval($uRow['tracking_enabled']) ? 1 : 0) : 1;

    $pendingPing = null;
    if ($uRow && !empty($uRow['ping_request_id']) && !empty($uRow['ping_requested_at']) && empty($uRow['ping_fulfilled_at'])) {
        $reqTs = strtotime($uRow['ping_requested_at']);
        if ($reqTs !== false && $reqTs >= (time() - 300)) {
            $pendingPing = [
                'request_id' => $uRow['ping_request_id'],
                'requested_at' => $uRow['ping_requested_at'],
            ];
        }
    }

    $whStatus = evaluateUserLocationTrackingWindow($pdo, $userId, $tenantCfg['tenant_id'], $tenantCfg);

    return [
        'tenant_id' => $tenantCfg['tenant_id'],
        'user_id' => $userId,
        'tracking_interval_seconds' => $userOverride ?? $tenantCfg['tracking_interval_seconds'],
        'tenant_default_interval_seconds' => $tenantCfg['tracking_interval_seconds'],
        'user_override_interval_seconds' => $userOverride,
        'min_distance_meters' => $userMinDist ?? $tenantCfg['min_distance_meters'],
        'user_override_min_distance_meters' => $userMinDist,
        'require_background' => $tenantCfg['require_background'],
        'gps_mandatory' => $tenantCfg['gps_mandatory'],
        'working_hours_only' => $tenantCfg['working_hours_only'],
        'working_hours_start' => $tenantCfg['working_hours_start'],
        'working_hours_end' => $tenantCfg['working_hours_end'],
        'working_days' => $tenantCfg['working_days'],
        'working_hours_status' => $whStatus,
        'tracking_enabled' => $trackingEnabled,
        'pending_ping_request' => $pendingPing,
        'updated_at' => $tenantCfg['updated_at'],
    ];
}

function haversineKm(float $lat1, float $lon1, float $lat2, float $lon2): float {
    $earthRadius = 6371.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLon = deg2rad($lon2 - $lon1);
    $a = sin($dLat / 2) * sin($dLat / 2)
        + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) * sin($dLon / 2);
    $c = 2 * atan2(sqrt($a), sqrt(1 - $a));
    return $earthRadius * $c;
}

function computeBearingDeg(float $lat1, float $lon1, float $lat2, float $lon2): float {
    $phi1 = deg2rad($lat1);
    $phi2 = deg2rad($lat2);
    $dLon = deg2rad($lon2 - $lon1);
    $y = sin($dLon) * cos($phi2);
    $x = cos($phi1) * sin($phi2) - sin($phi1) * cos($phi2) * cos($dLon);
    $deg = rad2deg(atan2($y, $x));
    return fmod($deg + 360.0, 360.0);
}

if (basename(__FILE__) === basename($_SERVER['SCRIPT_FILENAME'] ?? '') || defined('API_ROUTER_DISPATCH')) {
    header('Content-Type: application/json');

    $token = getBearerToken();
    if (!$token) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Unauthorized - No token provided']);
        exit();
    }

    $decoded = jwt_decode($token);
    if (!$decoded || empty($decoded['user_id'])) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Unauthorized - Invalid or expired token']);
        exit();
    }

    $callerId = intval($decoded['user_id']);
    $callerRole = (string) ($decoded['role'] ?? 'Employee');
    $rawTenantId = intval($decoded['tenant_id'] ?? 0);
    $policyTenantId = ($callerRole === 'Superadmin' || $rawTenantId <= 0) ? 0 : $rawTenantId;
    $callerTenantId = $rawTenantId > 0 ? $rawTenantId : 1;
    $isManager = in_array($callerRole, ['Admin', 'Manager', 'Superadmin'], true);
    $isSuperadmin = $callerRole === 'Superadmin';

    ensureLocationTrackingTables($pdo);

    $reqSessionId = trim((string)($_SERVER['HTTP_X_SESSION_ID'] ?? ''));
    if ($reqSessionId !== '') {
        try {
            $sChk = $pdo->prepare("SELECT status FROM login_activities WHERE user_id = ? AND session_id = ? ORDER BY id DESC LIMIT 1");
            $sChk->execute([$callerId, $reqSessionId]);
            $sStatus = $sChk->fetchColumn();
            if ($sStatus === 'revoked') {
                http_response_code(401);
                echo json_encode(['success' => false, 'error' => 'Your session has been revoked. Please log in again.', 'code' => 'SESSION_REVOKED', 'error_code' => 'SESSION_REVOKED']);
                exit();
            }
        } catch (Throwable $e) {
            // Non-fatal if login_activities missing
        }
    }

    $reqDeviceMeta = extractIncomingDeviceMeta([]);
    if ($reqDeviceMeta['device_id'] !== '') {
        $devBlock = verifyActiveMobileDeviceAccess($pdo, $callerId, $policyTenantId, $reqDeviceMeta['device_id']);
        if ($devBlock !== null) {
            http_response_code(intval($devBlock['http'] ?? 401));
            echo json_encode([
                'success' => false,
                'error' => $devBlock['error'],
                'code' => $devBlock['code'],
                'error_code' => $devBlock['code'],
            ]);
            exit();
        }
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $action = strtolower(trim((string) ($_GET['action'] ?? '')));

    try {
        if ($method === 'GET' && ($action === 'config' || $action === 'settings')) {
            $targetUserId = ($isManager && !empty($_GET['user_id'])) ? intval($_GET['user_id']) : $callerId;
            $reqTenant = ($isSuperadmin && !empty($_GET['tenant_id'])) ? intval($_GET['tenant_id']) : $callerTenantId;
            if ($reqTenant <= 0) $reqTenant = $callerTenantId;

            echo json_encode([
                'success' => true,
                'config' => getEffectiveUserLocationConfig($pdo, $targetUserId, $reqTenant),
                'tenant_config' => getTenantLocationConfig($pdo, $reqTenant),
            ]);
            exit();
        }

        if (($method === 'POST' || $method === 'PUT') && ($action === 'config' || $action === 'settings')) {
            if (!$isManager) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only Managers, Admins, or Superadmins can update tracking frequency.']);
                exit();
            }

            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $targetTenant = ($isSuperadmin && !empty($body['tenant_id'])) ? intval($body['tenant_id']) : $callerTenantId;
            if ($targetTenant <= 0) $targetTenant = 1;

            $interval = isset($body['tracking_interval_seconds']) ? intval($body['tracking_interval_seconds']) : 300;
            $interval = max(15, min(86400, $interval));

            $distance = isset($body['min_distance_meters']) ? intval($body['min_distance_meters']) : 25;
            $distance = max(0, min(5000, $distance));

            $requireBg = isset($body['require_background']) ? (intval($body['require_background']) ? 1 : 0) : 1;
            $gpsMandatory = array_key_exists('gps_mandatory', $body) ? (!empty($body['gps_mandatory']) ? 1 : 0) : 1;

            $existingCfg = getTenantLocationConfig($pdo, $targetTenant);
            $workingHoursOnly = array_key_exists('working_hours_only', $body)
                ? (!empty($body['working_hours_only']) ? 1 : 0)
                : intval($existingCfg['working_hours_only'] ?? 1);

            $whStart = trim((string)($body['working_hours_start'] ?? $existingCfg['working_hours_start'] ?? '09:30'));
            if (preg_match('/^\d{2}:\d{2}$/', $whStart)) $whStart .= ':00';
            if (!preg_match('/^\d{2}:\d{2}:\d{2}$/', $whStart)) $whStart = '09:30:00';

            $whEnd = trim((string)($body['working_hours_end'] ?? $existingCfg['working_hours_end'] ?? '18:30'));
            if (preg_match('/^\d{2}:\d{2}$/', $whEnd)) $whEnd .= ':00';
            if (!preg_match('/^\d{2}:\d{2}:\d{2}$/', $whEnd)) $whEnd = '18:30:00';

            $whDays = trim((string)($body['working_days'] ?? $existingCfg['working_days'] ?? 'Mon,Tue,Wed,Thu,Fri,Sat'));
            if ($whDays === '') $whDays = 'Mon,Tue,Wed,Thu,Fri,Sat';

            $stmt = $pdo->prepare("
                INSERT INTO tenant_location_settings
                    (tenant_id, tracking_interval_seconds, min_distance_meters, require_background, gps_mandatory, working_hours_only, working_hours_start, working_hours_end, working_days, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    tracking_interval_seconds = VALUES(tracking_interval_seconds),
                    min_distance_meters = VALUES(min_distance_meters),
                    require_background = VALUES(require_background),
                    gps_mandatory = VALUES(gps_mandatory),
                    working_hours_only = VALUES(working_hours_only),
                    working_hours_start = VALUES(working_hours_start),
                    working_hours_end = VALUES(working_hours_end),
                    working_days = VALUES(working_days),
                    updated_by = VALUES(updated_by)
            ");
            $stmt->execute([$targetTenant, $interval, $distance, $requireBg, $gpsMandatory, $workingHoursOnly, $whStart, $whEnd, $whDays, $callerId]);

            $effCfg = getEffectiveUserLocationConfig($pdo, $callerId, $targetTenant);
            $tenantCfg = getTenantLocationConfig($pdo, $targetTenant);

            triggerSocketWebhook('app-broadcast', [
                'event' => 'location:config-updated',
                'tenant_id' => $targetTenant,
                'payload' => [
                    'tenant_id' => $targetTenant,
                    'gps_mandatory' => $tenantCfg['gps_mandatory'],
                    'require_background' => $tenantCfg['require_background'],
                    'tracking_interval_seconds' => $tenantCfg['tracking_interval_seconds'],
                    'min_distance_meters' => $tenantCfg['min_distance_meters'],
                    'working_hours_only' => $tenantCfg['working_hours_only'],
                    'working_hours_start' => $tenantCfg['working_hours_start'],
                    'working_hours_end' => $tenantCfg['working_hours_end'],
                    'working_days' => $tenantCfg['working_days'],
                ],
            ]);

            echo json_encode([
                'success' => true,
                'message' => 'Tenant default tracking policy updated.',
                'config' => $effCfg,
                'tenant_config' => $tenantCfg,
            ]);
            exit();
        }

        // Per-User schedule override (Admin / Manager / Superadmin decides interval per employee)
        if (($method === 'POST' || $method === 'PUT') && $action === 'user-config') {
            if (!$isManager) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only Managers or Admins can update per-user tracking schedules.']);
                exit();
            }

            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $targetUserId = intval($body['user_id'] ?? 0);
            if ($targetUserId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Valid user_id is required.']);
                exit();
            }

            $uStmt = $pdo->prepare("SELECT id, tenant_id FROM users WHERE id = ? LIMIT 1");
            $uStmt->execute([$targetUserId]);
            $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$uRow) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'User not found.']);
                exit();
            }
            $uTenantId = intval($uRow['tenant_id'] ?: $callerTenantId);
            if (!$isSuperadmin && intval($uRow['tenant_id']) !== $callerTenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant schedule update denied.']);
                exit();
            }

            $rawInterval = $body['tracking_interval_seconds'] ?? null;
            $overrideInterval = ($rawInterval === null || $rawInterval === '' || intval($rawInterval) <= 0)
                ? null
                : max(15, min(86400, intval($rawInterval)));

            $rawDist = $body['min_distance_meters'] ?? null;
            $overrideDist = ($rawDist === null || $rawDist === '')
                ? null
                : max(0, min(5000, intval($rawDist)));

            $enabled = isset($body['tracking_enabled']) ? (intval($body['tracking_enabled']) ? 1 : 0) : 1;

            $stmt = $pdo->prepare("
                INSERT INTO user_location_settings (user_id, tenant_id, tracking_interval_seconds, min_distance_meters, tracking_enabled)
                VALUES (?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    tenant_id = VALUES(tenant_id),
                    tracking_interval_seconds = VALUES(tracking_interval_seconds),
                    min_distance_meters = VALUES(min_distance_meters),
                    tracking_enabled = VALUES(tracking_enabled)
            ");
            $stmt->execute([$targetUserId, $uTenantId, $overrideInterval, $overrideDist, $enabled]);

            echo json_encode([
                'success' => true,
                'message' => 'User tracking schedule saved.',
                'config' => getEffectiveUserLocationConfig($pdo, $targetUserId, $uTenantId),
            ]);
            exit();
        }

        // On-Demand Live Location Ping Trigger (Admin clicks -> requests instant fix from target user's device)
        if ($method === 'POST' && $action === 'request-ping') {
            if (!$isManager) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only Managers or Admins can request live user location.']);
                exit();
            }

            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $targetUserId = intval($body['user_id'] ?? 0);
            if ($targetUserId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Valid user_id is required.']);
                exit();
            }

            $uStmt = $pdo->prepare("SELECT id, first_name, last_name, tenant_id FROM users WHERE id = ? LIMIT 1");
            $uStmt->execute([$targetUserId]);
            $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$uRow) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'User not found.']);
                exit();
            }
            $uTenantId = intval($uRow['tenant_id'] ?: $callerTenantId);
            if (!$isSuperadmin && intval($uRow['tenant_id']) !== $callerTenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant live ping denied.']);
                exit();
            }

            $requestId = bin2hex(random_bytes(8));
            $nowStr = date('Y-m-d H:i:s');

            $stmt = $pdo->prepare("
                INSERT INTO user_location_settings (user_id, tenant_id, ping_request_id, ping_requested_by, ping_requested_at, ping_fulfilled_at)
                VALUES (?, ?, ?, ?, ?, NULL)
                ON DUPLICATE KEY UPDATE
                    ping_request_id = VALUES(ping_request_id),
                    ping_requested_by = VALUES(ping_requested_by),
                    ping_requested_at = VALUES(ping_requested_at),
                    ping_fulfilled_at = NULL
            ");
            $stmt->execute([$targetUserId, $uTenantId, $requestId, $callerId, $nowStr]);

            echo json_encode([
                'success' => true,
                'user_id' => $targetUserId,
                'user_name' => trim(($uRow['first_name'] ?? '') . ' ' . ($uRow['last_name'] ?? '')),
                'request_id' => $requestId,
                'requested_at' => $nowStr,
            ]);
            exit();
        }

        // Check fulfillment status of an On-Demand Live Location Ping
        if ($method === 'GET' && $action === 'ping-status') {
            if (!$isManager) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Access denied.']);
                exit();
            }

            $targetUserId = intval($_GET['user_id'] ?? 0);
            $requestId = trim((string) ($_GET['request_id'] ?? ''));
            if ($targetUserId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'user_id required.']);
                exit();
            }

            $uStmt = $pdo->prepare("
                SELECT u.id, u.tenant_id, uls.ping_request_id, uls.ping_requested_at, uls.ping_fulfilled_at
                FROM users u
                LEFT JOIN user_location_settings uls ON uls.user_id = u.id
                WHERE u.id = ? LIMIT 1
            ");
            $uStmt->execute([$targetUserId]);
            $row = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$row) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'User not found.']);
                exit();
            }
            if (!$isSuperadmin && intval($row['tenant_id']) !== $callerTenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Cross-tenant access denied.']);
                exit();
            }

            $fulfilled = false;
            $point = null;
            if (!empty($row['ping_fulfilled_at']) && ($requestId === '' || $row['ping_request_id'] === $requestId)) {
                $fulfilled = true;
                $pStmt = $pdo->prepare("
                    SELECT id, latitude, longitude, accuracy, altitude, speed, heading, address, source, request_id, captured_at
                    FROM user_location_logs
                    WHERE user_id = ? AND (request_id = ? OR captured_at >= ?)
                    ORDER BY id DESC LIMIT 1
                ");
                $pStmt->execute([$targetUserId, $requestId ?: '__none__', $row['ping_requested_at'] ?? date('Y-m-d H:i:s')]);
                $pt = $pStmt->fetch(PDO::FETCH_ASSOC);
                if ($pt) {
                    $spdMs = $pt['speed'] !== null ? floatval($pt['speed']) : null;
                    $point = [
                        'id' => intval($pt['id']),
                        'latitude' => floatval($pt['latitude']),
                        'longitude' => floatval($pt['longitude']),
                        'accuracy' => $pt['accuracy'] !== null ? floatval($pt['accuracy']) : null,
                        'speed' => $spdMs,
                        'speed_kmh' => $spdMs !== null ? round($spdMs * 3.6, 1) : null,
                        'address' => $pt['address'],
                        'source' => $pt['source'],
                        'captured_at' => $pt['captured_at'],
                    ];
                }
            }

            echo json_encode([
                'success' => true,
                'fulfilled' => $fulfilled,
                'request_id' => $row['ping_request_id'],
                'requested_at' => $row['ping_requested_at'],
                'fulfilled_at' => $row['ping_fulfilled_at'],
                'point' => $point,
            ]);
            exit();
        }

        // Ingest GPS fix(es) and/or offline telemetry events from Mobile App DB with deduplication, heartbeat collapse, and chronological backfill
        if ($method === 'POST') {
            $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
            $bodyDeviceMeta = extractIncomingDeviceMeta($body);
            $batchDevId = $bodyDeviceMeta['device_id'];
            $batchDevName = $bodyDeviceMeta['device_name'];

            if ($batchDevId !== '' && $reqDeviceMeta['device_id'] === '') {
                $devBlock = verifyActiveMobileDeviceAccess($pdo, $callerId, $policyTenantId, $batchDevId);
                if ($devBlock !== null) {
                    http_response_code(intval($devBlock['http'] ?? 401));
                    echo json_encode([
                        'success' => false,
                        'error' => $devBlock['error'],
                        'error_code' => $devBlock['code'],
                    ]);
                    exit();
                }
            }

            if ($batchDevId !== '') {
                // Bind first active device transparently for users who upgraded APK while logged in (respects strict lock if another approved device exists)
                verifyOrBindMobileDevice(
                    $pdo,
                    ['user_id' => $callerId, 'tenant_id' => $rawTenantId, 'role' => $callerRole],
                    $bodyDeviceMeta,
                    $_SERVER['REMOTE_ADDR'] ?? 'unknown',
                    $reqSessionId ?: null,
                    false
                );
            }

            if ($action === 'permission-status') {
                $permMode = substr(trim((string) ($body['permission_mode'] ?? 'unknown')), 0, 24);
                $svcEnabled = isset($body['services_enabled']) ? (intval($body['services_enabled']) ? 1 : 0) : 1;
                if ($batchDevId !== '') {
                    $updPerm = $pdo->prepare("UPDATE user_location_current SET permission_mode = ?, services_enabled = ?, device_name = COALESCE(NULLIF(?, ''), device_name) WHERE user_id = ? AND device_id = ?");
                    $updPerm->execute([$permMode, $svcEnabled, $batchDevName, $callerId, $batchDevId]);
                } else {
                    $updPerm = $pdo->prepare("UPDATE user_location_current SET permission_mode = ?, services_enabled = ? WHERE user_id = ?");
                    $updPerm->execute([$permMode, $svcEnabled, $callerId]);
                }
                echo json_encode(['success' => true, 'permission_mode' => $permMode, 'services_enabled' => $svcEnabled, 'device_id' => $batchDevId]);
                exit();
            }

            $rawPoints = isset($body['points']) && is_array($body['points'])
                ? $body['points']
                : (isset($body['latitude']) && isset($body['longitude']) ? [$body] : []);
            $rawEvents = isset($body['events']) && is_array($body['events']) ? $body['events'] : [];

            if (empty($rawPoints) && empty($rawEvents)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'No location coordinates or telemetry events supplied.']);
                exit();
            }

            $eventsInserted = 0;
            if (!empty($rawEvents)) {
                usort($rawEvents, fn($a, $b) => strcmp((string) ($a['occurred_at'] ?? ''), (string) ($b['occurred_at'] ?? '')));
                $chkEv = $pdo->prepare("SELECT id FROM user_location_events WHERE user_id = ? AND event_type = ? AND occurred_at = ? LIMIT 1");
                $insEv = $pdo->prepare("
                    INSERT INTO user_location_events (tenant_id, user_id, device_id, device_name, event_type, permission_mode, services_enabled, details, occurred_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $nowUnixEv = time();
                foreach (array_slice($rawEvents, 0, 100) as $ev) {
                    if (!is_array($ev) || empty($ev['event_type'])) continue;
                    $evType = substr(trim((string) $ev['event_type']), 0, 40);
                    $evPerm = substr(trim((string) ($ev['permission_mode'] ?? 'unknown')), 0, 24) ?: 'unknown';
                    $evSvc = isset($ev['services_enabled']) ? (intval($ev['services_enabled']) ? 1 : 0) : 1;
                    $evDetails = isset($ev['details']) ? substr(trim((string) $ev['details']), 0, 255) : null;
                    $evDevId = substr(trim((string) ($ev['device_id'] ?? $batchDevId)), 0, 128) ?: null;
                    $evDevName = substr(trim((string) ($ev['device_name'] ?? $batchDevName)), 0, 160) ?: null;
                    $evTs = $nowUnixEv;
                    if (!empty($ev['occurred_at'])) {
                        $parsedEvTs = strtotime((string) $ev['occurred_at']);
                        if ($parsedEvTs !== false && $parsedEvTs > 1577836800) {
                            $evTs = ($parsedEvTs > $nowUnixEv + 120) ? $nowUnixEv : $parsedEvTs;
                        }
                    }
                    $evAtStr = date('Y-m-d H:i:s', $evTs);
                    $chkEv->execute([$callerId, $evType, $evAtStr]);
                    if (!$chkEv->fetchColumn()) {
                        $insEv->execute([$callerTenantId, $callerId, $evDevId, $evDevName, $evType, $evPerm, $evSvc, $evDetails ?: null, $evAtStr]);
                        $eventsInserted++;
                    }
                    if ($evDevId) {
                        $pdo->prepare("UPDATE user_location_current SET permission_mode = ?, services_enabled = ? WHERE user_id = ? AND device_id = ?")
                            ->execute([$evPerm, $evSvc, $callerId, $evDevId]);
                    } else {
                        $pdo->prepare("UPDATE user_location_current SET permission_mode = ?, services_enabled = ? WHERE user_id = ?")
                            ->execute([$evPerm, $evSvc, $callerId]);
                    }
                }
            }

            if (empty($rawPoints)) {
                echo json_encode([
                    'success' => true,
                    'inserted' => 0,
                    'events_inserted' => $eventsInserted,
                    'config' => getEffectiveUserLocationConfig($pdo, $callerId, $callerTenantId),
                ]);
                exit();
            }

            $effCfg = getEffectiveUserLocationConfig($pdo, $callerId, $callerTenantId);
            $collapseRadiusM = max(15.0, min(35.0, floatval($effCfg['min_distance_meters'] ?: 20)));

            // Pre-normalize and sort chronologically so heartbeat collapse works smoothly on batched offline uploads
            $normalized = [];
            $nowUnix = time();
            foreach (array_slice($rawPoints, 0, 200) as $idx => $pt) {
                if (!is_array($pt) || !isset($pt['latitude']) || !isset($pt['longitude'])) {
                    continue;
                }
                $lat = floatval($pt['latitude']);
                $lng = floatval($pt['longitude']);
                if (
                    !is_finite($lat) || !is_finite($lng)
                    || $lat < -90 || $lat > 90
                    || $lng < -180 || $lng > 180
                    || (abs($lat) < 0.0001 && abs($lng) < 0.0001)
                ) {
                    continue;
                }
                $ts = $nowUnix;
                if (!empty($pt['captured_at'])) {
                    $parsedTs = strtotime((string) $pt['captured_at']);
                    if ($parsedTs !== false && $parsedTs > 1577836800) {
                        $ts = ($parsedTs > $nowUnix + 120) ? $nowUnix : $parsedTs;
                    }
                }
                $ptDevId = substr(trim((string) ($pt['device_id'] ?? $batchDevId)), 0, 128);
                $ptDevName = substr(trim((string) ($pt['device_name'] ?? $batchDevName)), 0, 160);
                $normalized[] = [
                    'idx' => $idx,
                    'devId' => $ptDevId,
                    'devName' => $ptDevName ?: null,
                    'lat' => round($lat, 7),
                    'lng' => round($lng, 7),
                    'acc' => isset($pt['accuracy']) && is_numeric($pt['accuracy']) ? round(floatval($pt['accuracy']), 2) : null,
                    'alt' => isset($pt['altitude']) && is_numeric($pt['altitude']) ? round(floatval($pt['altitude']), 2) : null,
                    'spd' => isset($pt['speed']) && is_numeric($pt['speed']) ? round(max(0, floatval($pt['speed'])), 2) : null,
                    'hdg' => isset($pt['heading']) && is_numeric($pt['heading']) ? round(floatval($pt['heading']), 2) : null,
                    'addr' => isset($pt['address']) ? (substr(trim((string) $pt['address']), 0, 255) ?: null) : null,
                    'src' => (isset($pt['source']) ? substr(trim((string) $pt['source']), 0, 32) : 'foreground') ?: 'foreground',
                    'reqId' => !empty($pt['request_id']) ? substr(trim((string) $pt['request_id']), 0, 64) : null,
                    'appState' => isset($pt['app_state']) ? substr(trim((string) $pt['app_state']), 0, 32) : null,
                    'devOs' => isset($pt['device_os']) ? substr(trim((string) $pt['device_os']), 0, 32) : ($bodyDeviceMeta['os_name'] ?: null),
                    'permMode' => isset($pt['permission_mode']) ? substr(trim((string) $pt['permission_mode']), 0, 24) : null,
                    'ts' => $ts,
                    'capTime' => date('Y-m-d H:i:s', $ts),
                    'logDate' => date('Y-m-d', $ts),
                ];
            }

            if (empty($normalized)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Invalid latitude or longitude coordinates.']);
                exit();
            }

            usort($normalized, fn($a, $b) => ($a['ts'] <=> $b['ts']) ?: ($a['idx'] <=> $b['idx']));

            $pdo->beginTransaction();

            $curStmt = $pdo->prepare("SELECT * FROM user_location_current WHERE user_id = ? AND device_id = ? LIMIT 1 FOR UPDATE");
            $curByDev = [];
            $cleanedLegacyCurrent = false;

            $insLog = $pdo->prepare("
                INSERT INTO user_location_logs
                    (tenant_id, user_id, device_id, latitude, longitude, accuracy, altitude, speed, heading, address, source, request_id, app_state, device_os, device_name, permission_mode, captured_at, dwell_until, heartbeat_count)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            ");
            $updLogDwell = $pdo->prepare("
                UPDATE user_location_logs
                SET dwell_until = GREATEST(COALESCE(dwell_until, captured_at), ?),
                    heartbeat_count = heartbeat_count + 1,
                    address = COALESCE(NULLIF(address, ''), ?),
                    accuracy = CASE
                        WHEN ? IS NOT NULL AND (accuracy IS NULL OR ? < accuracy) THEN ?
                        ELSE accuracy
                    END
                WHERE id = ?
            ");
            $updLogAddrAcc = $pdo->prepare("
                UPDATE user_location_logs
                SET address = COALESCE(NULLIF(address, ''), ?),
                    accuracy = CASE
                        WHEN ? IS NOT NULL AND (accuracy IS NULL OR ? < accuracy) THEN ?
                        ELSE accuracy
                    END,
                    permission_mode = COALESCE(?, permission_mode)
                WHERE id = ?
            ");
            $upsertCur = $pdo->prepare("
                INSERT INTO user_location_current
                    (user_id, device_id, tenant_id, last_log_id, latitude, longitude, accuracy, altitude, speed, heading, address, source, app_state, device_os, device_name, permission_mode, is_moving, heartbeat_count, first_seen_at_spot, last_captured_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    tenant_id = VALUES(tenant_id),
                    last_log_id = VALUES(last_log_id),
                    latitude = VALUES(latitude),
                    longitude = VALUES(longitude),
                    accuracy = VALUES(accuracy),
                    altitude = VALUES(altitude),
                    speed = VALUES(speed),
                    heading = VALUES(heading),
                    address = VALUES(address),
                    source = VALUES(source),
                    app_state = VALUES(app_state),
                    device_os = VALUES(device_os),
                    device_name = COALESCE(NULLIF(VALUES(device_name), ''), device_name),
                    permission_mode = VALUES(permission_mode),
                    is_moving = VALUES(is_moving),
                    heartbeat_count = VALUES(heartbeat_count),
                    first_seen_at_spot = VALUES(first_seen_at_spot),
                    last_captured_at = VALUES(last_captured_at)
            ");
            $upsertDay = $pdo->prepare("
                INSERT INTO user_daily_location_summary
                    (user_id, device_id, log_date, tenant_id, pings_count, heartbeats_collapsed, distance_km, last_lat, last_lng, last_ts)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    pings_count = pings_count + VALUES(pings_count),
                    heartbeats_collapsed = heartbeats_collapsed + VALUES(heartbeats_collapsed),
                    distance_km = distance_km + VALUES(distance_km),
                    last_lat = COALESCE(VALUES(last_lat), last_lat),
                    last_lng = COALESCE(VALUES(last_lng), last_lng),
                    last_ts = CASE
                        WHEN last_ts IS NULL OR VALUES(last_ts) >= last_ts THEN VALUES(last_ts)
                        ELSE last_ts
                    END
            ");

            $inserted = 0;
            $collapsed = 0;
            $duplicatesDropped = 0;
            $outliersSkipped = 0;
            $outsideHoursSkipped = 0;
            $whDayCache = [];
            $reqIdsSeen = [];
            $dirtyDates = [];

            $retryDupStmt = $pdo->prepare("
                SELECT id FROM user_location_logs
                WHERE user_id = ?
                  AND device_id = ?
                  AND captured_at BETWEEN DATE_SUB(?, INTERVAL 3 SECOND) AND DATE_ADD(?, INTERVAL 3 SECOND)
                  AND ABS(latitude - ?) < 0.0001
                  AND ABS(longitude - ?) < 0.0001
                LIMIT 1
            ");

            foreach ($normalized as $item) {
                if ($item['reqId']) {
                    $reqIdsSeen[] = $item['reqId'];
                }

                // Working-hours-only enforcement for passive telemetry (allow manual / on_demand admin pings)
                if (!empty($effCfg['working_hours_only']) && !in_array($item['src'], ['manual', 'on_demand'], true)) {
                    $ptWindow = evaluateUserLocationTrackingWindow(
                        $pdo,
                        $callerId,
                        $callerTenantId,
                        $effCfg,
                        $item['ts'],
                        $whDayCache
                    );
                    if (empty($ptWindow['allowed'])) {
                        $outsideHoursSkipped++;
                        continue;
                    }
                }

                $devId = $item['devId'];
                $devName = $item['devName'];
                if ($devId !== '' && !$cleanedLegacyCurrent) {
                    $pdo->prepare("DELETE FROM user_location_current WHERE user_id = ? AND device_id = ''")->execute([$callerId]);
                    $cleanedLegacyCurrent = true;
                }
                if (!array_key_exists($devId, $curByDev)) {
                    $curStmt->execute([$callerId, $devId]);
                    $curByDev[$devId] = $curStmt->fetch(PDO::FETCH_ASSOC) ?: null;
                }
                $cur = $curByDev[$devId];

                $lat = $item['lat'];
                $lng = $item['lng'];
                $acc = $item['acc'];
                $ts = $item['ts'];
                $capTime = $item['capTime'];
                $logDate = $item['logDate'];

                // Retry-safe dedupe for offline batch uploads
                if ($item['src'] === 'offline_sync') {
                    $retryDupStmt->execute([$callerId, $devId, $capTime, $capTime, $lat, $lng]);
                    if ($retryDupStmt->fetchColumn()) {
                        $duplicatesDropped++;
                        continue;
                    }
                }

                $prevLat = $cur ? floatval($cur['latitude']) : null;
                $prevLng = $cur ? floatval($cur['longitude']) : null;
                $prevTs = $cur && !empty($cur['last_captured_at']) ? (strtotime($cur['last_captured_at']) ?: 0) : 0;
                $prevDate = $cur && !empty($cur['last_captured_at']) ? substr($cur['last_captured_at'], 0, 10) : null;
                $prevLogId = $cur && !empty($cur['last_log_id']) ? intval($cur['last_log_id']) : null;
                $prevAddr = $cur && !empty($cur['address']) ? $cur['address'] : null;
                $prevAcc = $cur && $cur['accuracy'] !== null ? floatval($cur['accuracy']) : null;
                $permMode = $item['permMode'] ?: ($cur['permission_mode'] ?? 'unknown');

                $distM = ($prevLat !== null && $prevLng !== null) ? haversineKm($prevLat, $prevLng, $lat, $lng) * 1000.0 : 0.0;
                $dtSec = $prevTs > 0 ? abs($ts - $prevTs) : 999999;

                // Reject wild low-accuracy cell-tower jumps when a good recent GPS fix already exists
                if ($cur && $acc !== null && $acc > 300 && ($prevAcc === null || $prevAcc <= 100) && $ts >= $prevTs && ($ts - $prevTs) <= 600) {
                    $outliersSkipped++;
                    continue;
                }

                // Rule 1: Drop near-simultaneous fg + bg duplicate fixes (<= 12s & < 25m) unless explicit on_demand ping
                if ($cur && !$item['reqId'] && $dtSec <= 12 && $distM < 25.0) {
                    $mergedAddr = $prevAddr ?: $item['addr'];
                    if ($prevLogId && ($item['addr'] || $acc !== null || $item['permMode'])) {
                        $updLogAddrAcc->execute([$item['addr'], $acc, $acc, $acc, $item['permMode'], $prevLogId]);
                    }
                    if ($mergedAddr !== $prevAddr || $permMode !== ($cur['permission_mode'] ?? 'unknown')) {
                        $pdo->prepare("UPDATE user_location_current SET address = COALESCE(?, address), permission_mode = ? WHERE user_id = ? AND device_id = ?")
                            ->execute([$mergedAddr, $permMode, $callerId, $devId]);
                        $curByDev[$devId]['address'] = $mergedAddr;
                        $curByDev[$devId]['permission_mode'] = $permMode;
                    }
                    $duplicatesDropped++;
                    continue;
                }

                // Rule 2: Heartbeat collapse when user stays stationary (< collapseRadiusM) on the same date & non-forced ping
                $isChronological = !$cur || $ts >= $prevTs;
                if ($cur && $prevLogId && $isChronological && $logDate === $prevDate && !$item['reqId'] && $distM < $collapseRadiusM) {
                    $effAddr = $item['addr'] ?: $prevAddr;
                    $updLogDwell->execute([$capTime, $effAddr, $acc, $acc, $acc, $prevLogId]);

                    $hbNext = intval($cur['heartbeat_count'] ?? 1) + 1;
                    $firstAtSpot = $cur['first_seen_at_spot'] ?: $cur['last_captured_at'];
                    $bestAcc = ($acc !== null && ($prevAcc === null || $acc < $prevAcc)) ? $acc : $prevAcc;
                    $bestLat = ($acc !== null && $prevAcc !== null && $acc + 5 < $prevAcc) ? $lat : $prevLat;
                    $bestLng = ($acc !== null && $prevAcc !== null && $acc + 5 < $prevAcc) ? $lng : $prevLng;

                    $upsertCur->execute([
                        $callerId,
                        $devId,
                        $callerTenantId,
                        $prevLogId,
                        $bestLat,
                        $bestLng,
                        $bestAcc,
                        $item['alt'],
                        0.0,
                        $item['hdg'],
                        $effAddr,
                        $item['src'],
                        $item['appState'],
                        $item['devOs'],
                        $devName,
                        $permMode,
                        0,
                        $hbNext,
                        $firstAtSpot,
                        $capTime,
                    ]);
                    $upsertDay->execute([$callerId, $devId, $logDate, $callerTenantId, 0, 1, 0.0, null, null, $capTime]);

                    $curByDev[$devId]['latitude'] = $bestLat;
                    $curByDev[$devId]['longitude'] = $bestLng;
                    $curByDev[$devId]['accuracy'] = $bestAcc;
                    $curByDev[$devId]['address'] = $effAddr;
                    $curByDev[$devId]['permission_mode'] = $permMode;
                    $curByDev[$devId]['heartbeat_count'] = $hbNext;
                    $curByDev[$devId]['last_captured_at'] = $capTime;
                    $collapsed++;
                    continue;
                }

                // Rule 3: Genuine movement / first point / day boundary / on-demand ping -> append breadcrumb
                $effAddr = $item['addr'] ?: (($prevAddr && $distM <= 80.0) ? $prevAddr : null);
                $insLog->execute([
                    $callerTenantId,
                    $callerId,
                    $devId,
                    $lat,
                    $lng,
                    $acc,
                    $item['alt'],
                    $item['spd'],
                    $item['hdg'],
                    $effAddr,
                    $item['src'],
                    $item['reqId'],
                    $item['appState'],
                    $item['devOs'],
                    $devName,
                    $permMode,
                    $capTime,
                    $capTime,
                ]);
                $newLogId = intval($pdo->lastInsertId());

                $segKm = 0.0;
                if ($cur && $isChronological && $logDate === $prevDate && $distM >= 15.0) {
                    $dtHrs = max(1, $ts - $prevTs) / 3600.0;
                    $km = $distM / 1000.0;
                    $impKmh = $km / $dtHrs;
                    if (!(($km > 0.5 && $impKmh > 220 && ($acc === null || $acc > 120)) || ($km > 1.0 && $impKmh > 350))) {
                        $segKm = round($km, 3);
                    }
                }

                $upsertDay->execute([$callerId, $devId, $logDate, $callerTenantId, 1, 0, $segKm, $lat, $lng, $capTime]);
                if ($cur && !$isChronological) {
                    $dirtyDates[$logDate] = true;
                }

                if (!$cur || $ts >= $prevTs) {
                    $isMovingNow = ($cur && $distM >= $collapseRadiusM) ? 1 : 0;
                    $upsertCur->execute([
                        $callerId,
                        $devId,
                        $callerTenantId,
                        $newLogId,
                        $lat,
                        $lng,
                        $acc,
                        $item['alt'],
                        $item['spd'],
                        $item['hdg'],
                        $effAddr,
                        $item['src'],
                        $item['appState'],
                        $item['devOs'],
                        $devName,
                        $permMode,
                        $isMovingNow,
                        1,
                        $capTime,
                        $capTime,
                    ]);
                    $curByDev[$devId] = [
                        'user_id' => $callerId,
                        'device_id' => $devId,
                        'tenant_id' => $callerTenantId,
                        'last_log_id' => $newLogId,
                        'latitude' => $lat,
                        'longitude' => $lng,
                        'accuracy' => $acc,
                        'address' => $effAddr,
                        'device_name' => $devName,
                        'permission_mode' => $permMode,
                        'heartbeat_count' => 1,
                        'first_seen_at_spot' => $capTime,
                        'last_captured_at' => $capTime,
                    ];
                }
                $inserted++;
            }

            if ($inserted > 0 || $collapsed > 0 || $duplicatesDropped > 0) {
                $nowFulfill = date('Y-m-d H:i:s');
                if (!empty($reqIdsSeen)) {
                    $upd = $pdo->prepare("UPDATE user_location_settings SET ping_fulfilled_at = ? WHERE user_id = ? AND ping_request_id = ?");
                    $upd->execute([$nowFulfill, $callerId, end($reqIdsSeen)]);
                } else {
                    $upd = $pdo->prepare("UPDATE user_location_settings SET ping_fulfilled_at = ? WHERE user_id = ? AND ping_fulfilled_at IS NULL AND ping_requested_at IS NOT NULL");
                    $upd->execute([$nowFulfill, $callerId]);
                }
            }

            foreach (array_keys($dirtyDates) as $dirtyDate) {
                rebuildDailySummaryFromLogs($pdo, [$callerId], $dirtyDate);
            }

            $pdo->commit();

            echo json_encode([
                'success' => true,
                'inserted' => $inserted,
                'collapsed' => $collapsed,
                'duplicates_dropped' => $duplicatesDropped,
                'outliers_skipped' => $outliersSkipped,
                'outside_hours_skipped' => $outsideHoursSkipped,
                'events_inserted' => $eventsInserted,
                'config' => getEffectiveUserLocationConfig($pdo, $callerId, $callerTenantId),
            ]);
            exit();
        }

        // Precision Travel Trail + Stationary Stops + Speed Analytics
        if ($method === 'GET' && $action === 'trail') {
            $targetUserId = isset($_GET['user_id']) ? intval($_GET['user_id']) : $callerId;
            $targetDeviceId = trim((string)($_GET['device_id'] ?? ''));
            $hasExplicitDeviceFilter = ($targetDeviceId !== '');
            if (!$isManager && $targetUserId !== $callerId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Access denied to another user location trail.']);
                exit();
            }

            $dateStr = isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'])
                ? $_GET['date']
                : date('Y-m-d');
            $fromDate = isset($_GET['from_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from_date'])
                ? $_GET['from_date']
                : $dateStr;
            $toDate = isset($_GET['to_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to_date'])
                ? $_GET['to_date']
                : $fromDate;
            if ($toDate < $fromDate) {
                $toDate = $fromDate;
            }
            $spanDays = intval(((strtotime($toDate) ?: 0) - (strtotime($fromDate) ?: 0)) / 86400);
            if ($spanDays > 31) {
                $fromDate = date('Y-m-d', strtotime($toDate . ' -30 days'));
            }

            $rawFromTime = trim((string)($_GET['from_time'] ?? '00:00:00'));
            $rawToTime = trim((string)($_GET['to_time'] ?? '23:59:59'));
            $fromTime = preg_match('/^\d{2}:\d{2}(:\d{2})?$/', $rawFromTime)
                ? (strlen($rawFromTime) === 5 ? $rawFromTime . ':00' : $rawFromTime)
                : '00:00:00';
            $toTime = preg_match('/^\d{2}:\d{2}(:\d{2})?$/', $rawToTime)
                ? (strlen($rawToTime) === 5 ? $rawToTime . ':59' : $rawToTime)
                : '23:59:59';
            if ($fromDate === $toDate && $toTime < $fromTime) {
                $toTime = $fromTime;
            }
            $startDt = $fromDate . ' ' . $fromTime;
            $endDt = $toDate . ' ' . $toTime;

            $defaultLimit = ($fromDate !== $toDate) ? 2500 : 1500;
            $limit = isset($_GET['limit']) ? max(1, min(5000, intval($_GET['limit']))) : $defaultLimit;

            $uStmt = $pdo->prepare("SELECT id, first_name, last_name, email, role, contact, tenant_id FROM users WHERE id = ? LIMIT 1");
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

            // Also include legacy device_id = '' logs when no OTHER named device owns logs in this date/time range
            $includeLegacyInTrail = false;
            $otherNamedDevId = null;
            if ($hasExplicitDeviceFilter) {
                $otherDevChk = $pdo->prepare("
                    SELECT device_id FROM user_location_logs
                    WHERE user_id = ? AND device_id <> '' AND device_id <> ? AND captured_at >= ? AND captured_at <= ?
                    LIMIT 1
                ");
                $otherDevChk->execute([$targetUserId, $targetDeviceId, $startDt, $endDt]);
                $otherNamedDevId = $otherDevChk->fetchColumn() ?: null;
                if (!$otherNamedDevId) {
                    $includeLegacyInTrail = true;
                }
            }

            $trailSql = "
                SELECT id, device_id, device_name, latitude, longitude, accuracy, altitude, speed, heading, address, source, request_id, app_state, device_os, permission_mode, captured_at, dwell_until, heartbeat_count
                FROM user_location_logs
                WHERE user_id = ? " . ($hasExplicitDeviceFilter ? ($includeLegacyInTrail ? "AND (device_id = ? OR device_id = '') " : "AND device_id = ? ") : "") . "AND captured_at >= ? AND captured_at <= ?
                ORDER BY captured_at ASC, id ASC
                LIMIT $limit
            ";
            $trailParams = $hasExplicitDeviceFilter
                ? [$targetUserId, $targetDeviceId, $startDt, $endDt]
                : [$targetUserId, $startDt, $endDt];
            $qStmt = $pdo->prepare($trailSql);
            $qStmt->execute($trailParams);
            $rows = $qStmt->fetchAll(PDO::FETCH_ASSOC);

            $resolvedDevName = null;
            if ($targetDeviceId !== '') {
                $dnStmt = $pdo->prepare("SELECT device_name FROM user_devices WHERE user_id = ? AND device_id = ? LIMIT 1");
                $dnStmt->execute([$targetUserId, $targetDeviceId]);
                $resolvedDevName = $dnStmt->fetchColumn() ?: null;
            }

            $distanceKm = 0.0;
            $maxSpeedKmh = 0.0;
            $speedSamples = [];
            $prevClean = null;
            $points = [];

            // Stationary dwell stop detection state (respecting collapsed dwell_until spans)
            $stops = [];
            $cluster = null;

            foreach ($rows as $r) {
                $lat = floatval($r['latitude']);
                $lng = floatval($r['longitude']);
                $acc = $r['accuracy'] !== null ? floatval($r['accuracy']) : null;
                $ts = strtotime($r['captured_at']) ?: 0;
                $dwellStr = $r['dwell_until'] ?: $r['captured_at'];
                $dwellTs = max($ts, strtotime($dwellStr) ?: $ts);
                $hbCount = max(1, intval($r['heartbeat_count'] ?? 1));
                $spdMs = $r['speed'] !== null ? floatval($r['speed']) : null;
                $spdKmh = $spdMs !== null ? round($spdMs * 3.6, 1) : null;

                // Collapse legacy pre-dedupe burst duplicates (<= 12s & < 25m from previous point) on read
                if (!empty($points)) {
                    $lastIdx = count($points) - 1;
                    $prevRaw = $points[$lastIdx];
                    $prevTsRaw = strtotime($prevRaw['captured_at']) ?: 0;
                    $rawDistM = haversineKm($prevRaw['latitude'], $prevRaw['longitude'], $lat, $lng) * 1000.0;
                    if (abs($ts - $prevTsRaw) <= 12 && $rawDistM < 25.0 && empty($r['request_id'])) {
                        if (empty($points[$lastIdx]['address']) && !empty($r['address'])) {
                            $points[$lastIdx]['address'] = $r['address'];
                        }
                        if ($dwellTs > (strtotime($points[$lastIdx]['dwell_until']) ?: 0)) {
                            $points[$lastIdx]['dwell_until'] = $dwellStr;
                        }
                        $points[$lastIdx]['heartbeat_count'] += $hbCount;
                        if ($cluster !== null) {
                            if ($dwellTs > $cluster['end_ts']) {
                                $cluster['end_ts'] = $dwellTs;
                                $cluster['end_str'] = $dwellStr;
                            }
                            $cluster['count'] += $hbCount;
                        }
                        continue;
                    }
                }

                $isOutlier = false;
                $bearing = null;
                if ($prevClean !== null) {
                    $segKm = haversineKm($prevClean['lat'], $prevClean['lng'], $lat, $lng);
                    $dtHrs = max(1, $ts - $prevClean['ts']) / 3600.0;
                    $impliedKmh = $segKm / $dtHrs;
                    // Reject impossible cell-tower jumps (>220 km/h with >120m inaccuracy) or physical teleports (>350 km/h)
                    if (($segKm > 0.5 && $impliedKmh > 220 && ($acc === null || $acc > 120)) || ($segKm > 1.0 && $impliedKmh > 350)) {
                        $isOutlier = true;
                    } else {
                        if ($segKm >= 0.015) { // ignore <15m GPS stationary wander
                            $distanceKm += $segKm;
                            $bearing = round(computeBearingDeg($prevClean['lat'], $prevClean['lng'], $lat, $lng), 1);
                            if ($spdKmh === null && $dtHrs > 0) {
                                $spdKmh = round(min(180, $segKm / $dtHrs), 1);
                            }
                        }
                    }
                }

                if ($spdKmh !== null && !$isOutlier) {
                    if ($spdKmh > $maxSpeedKmh && $spdKmh <= 200) {
                        $maxSpeedKmh = $spdKmh;
                    }
                    if ($spdKmh >= 1.5 && $spdKmh <= 200) {
                        $speedSamples[] = $spdKmh;
                    }
                }

                if (!$isOutlier) {
                    $prevClean = ['lat' => $lat, 'lng' => $lng, 'ts' => $dwellTs];

                    // Cluster points within 60m radius to detect stationary stops (>= 120s dwell)
                    if ($cluster === null) {
                        $cluster = [
                            'lat' => $lat,
                            'lng' => $lng,
                            'address' => $r['address'],
                            'start_ts' => $ts,
                            'end_ts' => $dwellTs,
                            'start_str' => $r['captured_at'],
                            'end_str' => $dwellStr,
                            'count' => $hbCount,
                        ];
                    } else {
                        $distFromAnchorM = haversineKm($cluster['lat'], $cluster['lng'], $lat, $lng) * 1000.0;
                        if ($distFromAnchorM <= 60.0) {
                            if ($dwellTs >= $cluster['end_ts']) {
                                $cluster['end_ts'] = $dwellTs;
                                $cluster['end_str'] = $dwellStr;
                            }
                            $cluster['count'] += $hbCount;
                            if (empty($cluster['address']) && !empty($r['address'])) {
                                $cluster['address'] = $r['address'];
                            }
                        } else {
                            $dwellSecs = $cluster['end_ts'] - $cluster['start_ts'];
                            if ($dwellSecs >= 120) {
                                $stops[] = [
                                    'index' => count($stops) + 1,
                                    'latitude' => $cluster['lat'],
                                    'longitude' => $cluster['lng'],
                                    'address' => $cluster['address'],
                                    'arrived_at' => $cluster['start_str'],
                                    'departed_at' => $cluster['end_str'],
                                    'duration_minutes' => round($dwellSecs / 60.0, 1),
                                    'ping_count' => $cluster['count'],
                                ];
                            }
                            $cluster = [
                                'lat' => $lat,
                                'lng' => $lng,
                                'address' => $r['address'],
                                'start_ts' => $ts,
                                'end_ts' => $dwellTs,
                                'start_str' => $r['captured_at'],
                                'end_str' => $dwellStr,
                                'count' => $hbCount,
                            ];
                        }
                    }
                }

                if (!$resolvedDevName && !empty($r['device_name'])) {
                    $resolvedDevName = $r['device_name'];
                }
                $points[] = [
                    'id' => intval($r['id']),
                    'device_id' => $r['device_id'] ?? '',
                    'device_name' => $r['device_name'] ?? $resolvedDevName,
                    'latitude' => $lat,
                    'longitude' => $lng,
                    'accuracy' => $acc,
                    'altitude' => $r['altitude'] !== null ? floatval($r['altitude']) : null,
                    'speed' => $spdMs,
                    'speed_kmh' => $spdKmh,
                    'heading' => $r['heading'] !== null ? floatval($r['heading']) : $bearing,
                    'bearing_deg' => $bearing,
                    'address' => $r['address'],
                    'source' => $r['source'],
                    'request_id' => $r['request_id'],
                    'is_outlier' => $isOutlier,
                    'is_low_accuracy' => $acc !== null && $acc > 100,
                    'device_os' => $r['device_os'],
                    'permission_mode' => $r['permission_mode'],
                    'captured_at' => $r['captured_at'],
                    'dwell_until' => $dwellStr,
                    'heartbeat_count' => $hbCount,
                ];
            }

            if ($cluster !== null) {
                $dwellSecs = $cluster['end_ts'] - $cluster['start_ts'];
                if ($dwellSecs >= 120) {
                    $stops[] = [
                        'index' => count($stops) + 1,
                        'latitude' => $cluster['lat'],
                        'longitude' => $cluster['lng'],
                        'address' => $cluster['address'],
                        'arrived_at' => $cluster['start_str'],
                        'departed_at' => $cluster['end_str'],
                        'duration_minutes' => round($dwellSecs / 60.0, 1),
                        'ping_count' => $cluster['count'],
                    ];
                }
            }

            $cleanPoints = array_values(array_filter($points, fn($p) => !$p['is_outlier']));
            $stopMinutes = array_reduce($stops, fn($s, $st) => $s + $st['duration_minutes'], 0.0);
            $lastCleanEndStr = !empty($cleanPoints) ? ($cleanPoints[count($cleanPoints) - 1]['dwell_until'] ?? $cleanPoints[count($cleanPoints) - 1]['captured_at']) : null;
            $totalSpanMinutes = (count($cleanPoints) >= 1 && $lastCleanEndStr)
                ? max(0, round(((strtotime($lastCleanEndStr) ?: 0) - (strtotime($cleanPoints[0]['captured_at']) ?: 0)) / 60.0, 1))
                : 0.0;
            $travelMinutes = max(0, round($totalSpanMinutes - $stopMinutes, 1));
            $avgSpeedKmh = !empty($speedSamples) ? round(array_sum($speedSamples) / count($speedSamples), 1) : 0.0;

            $evSql = "
                SELECT id, device_id, device_name, event_type, permission_mode, services_enabled, details, occurred_at
                FROM user_location_events
                WHERE user_id = ? " . ($hasExplicitDeviceFilter ? "AND (device_id = ? OR device_id IS NULL) " : "") . "AND occurred_at >= ? AND occurred_at <= ?
                ORDER BY occurred_at DESC, id DESC
                LIMIT 200
            ";
            $evParams = $hasExplicitDeviceFilter
                ? [$targetUserId, $targetDeviceId, $startDt, $endDt]
                : [$targetUserId, $startDt, $endDt];
            $evStmt = $pdo->prepare($evSql);
            $evStmt->execute($evParams);
            $eventsList = $evStmt->fetchAll(PDO::FETCH_ASSOC);

            $tId = intval($targetUser['tenant_id'] ?: $callerTenantId);
            echo json_encode([
                'success' => true,
                'user' => $targetUser,
                'device_id' => $targetDeviceId,
                'short_device_id' => getShortDeviceId($targetDeviceId),
                'device_name' => $resolvedDevName,
                'device_label' => formatDeviceLabel($resolvedDevName, $targetDeviceId),
                'date' => $dateStr,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'from_time' => substr($fromTime, 0, 5),
                'to_time' => substr($toTime, 0, 5),
                'points' => $cleanPoints,
                'stops' => $stops,
                'events' => $eventsList,
                'ping_count' => count($cleanPoints),
                'distance_km' => round($distanceKm, 2),
                'travel_minutes' => $travelMinutes,
                'stop_minutes' => round($stopMinutes, 1),
                'max_speed_kmh' => round($maxSpeedKmh, 1),
                'avg_speed_kmh' => $avgSpeedKmh,
                'first_ping' => $points[0]['captured_at'] ?? null,
                'last_ping' => $lastCleanEndStr ?: ($points[count($points) - 1]['captured_at'] ?? null),
                'config' => getEffectiveUserLocationConfig($pdo, $targetUserId, $tId),
            ]);
            exit();
        }

        // Default / action=latest: O(1) read from user_location_current + user_daily_location_summary (with date/time range support)
        if ($method === 'GET') {
            $dateStr = isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'])
                ? $_GET['date']
                : date('Y-m-d');
            $fromDate = isset($_GET['from_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from_date'])
                ? $_GET['from_date']
                : $dateStr;
            $toDate = isset($_GET['to_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to_date'])
                ? $_GET['to_date']
                : $fromDate;
            if ($toDate < $fromDate) {
                $toDate = $fromDate;
            }
            $spanDays = intval(((strtotime($toDate) ?: 0) - (strtotime($fromDate) ?: 0)) / 86400);
            if ($spanDays > 31) {
                $fromDate = date('Y-m-d', strtotime($toDate . ' -30 days'));
            }

            $rawFromTime = trim((string)($_GET['from_time'] ?? '00:00:00'));
            $rawToTime = trim((string)($_GET['to_time'] ?? '23:59:59'));
            $fromTime = preg_match('/^\d{2}:\d{2}(:\d{2})?$/', $rawFromTime)
                ? (strlen($rawFromTime) === 5 ? $rawFromTime . ':00' : $rawFromTime)
                : '00:00:00';
            $toTime = preg_match('/^\d{2}:\d{2}(:\d{2})?$/', $rawToTime)
                ? (strlen($rawToTime) === 5 ? $rawToTime . ':59' : $rawToTime)
                : '23:59:59';
            if ($fromDate === $toDate && $toTime < $fromTime) {
                $toTime = $fromTime;
            }
            $isFullDayTime = (substr($fromTime, 0, 5) === '00:00' && substr($toTime, 0, 5) === '23:59');
            $isSingleFullDay = ($fromDate === $toDate && $isFullDayTime);

            $tenantFilter = ($isSuperadmin && !isset($_GET['tenant_id']))
                ? 'all'
                : (($isSuperadmin && isset($_GET['tenant_id'])) ? $_GET['tenant_id'] : $callerTenantId);

            $whereSql = "1=1";
            $baseParams = [];
            if (!$isManager) {
                $whereSql = "u.id = ?";
                $baseParams[] = $callerId;
            } elseif (!($isSuperadmin && $tenantFilter === 'all')) {
                $tid = intval($tenantFilter) ?: $callerTenantId;
                $whereSql = "u.tenant_id = ?";
                $baseParams[] = $tid;
            }

            $baseSql = "
                SELECT
                    u.id, u.first_name, u.last_name, u.email, u.role, u.contact, u.tenant_id,
                    t.name AS tenant_name,
                    uls.tracking_interval_seconds AS user_interval_override,
                    uls.min_distance_meters AS user_dist_override,
                    uls.tracking_enabled AS user_tracking_enabled,
                    uls.ping_request_id, uls.ping_requested_at, uls.ping_fulfilled_at
                FROM users u
                LEFT JOIN tenants t ON u.tenant_id = t.id
                LEFT JOIN user_location_settings uls ON uls.user_id = u.id
                WHERE $whereSql
                ORDER BY u.first_name ASC, u.id ASC
            ";
            $stmt = $pdo->prepare($baseSql);
            $stmt->execute($baseParams);
            $baseUsers = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $tenantConfig = getTenantLocationConfig($pdo, is_numeric($tenantFilter) && intval($tenantFilter) > 0 ? intval($tenantFilter) : $callerTenantId);

            if (empty($baseUsers)) {
                echo json_encode([
                    'success' => true,
                    'date' => $dateStr,
                    'from_date' => $fromDate,
                    'to_date' => $toDate,
                    'from_time' => substr($fromTime, 0, 5),
                    'to_time' => substr($toTime, 0, 5),
                    'users' => [],
                    'config' => $tenantConfig,
                ]);
                exit();
            }

            $userIdsAll = array_map(fn($uRow) => intval($uRow['id']), $baseUsers);
            $uPh = implode(',', array_fill(0, count($userIdsAll), '?'));

            // Load current GPS state per (user_id, device_id)
            $loadCurByUser = function () use ($pdo, $uPh, $userIdsAll): array {
                $cStmt = $pdo->prepare("SELECT * FROM user_location_current WHERE user_id IN ($uPh)");
                $cStmt->execute($userIdsAll);
                $map = [];
                foreach ($cStmt->fetchAll(PDO::FETCH_ASSOC) as $cRow) {
                    $cUid = intval($cRow['user_id']);
                    $cDev = trim((string)($cRow['device_id'] ?? ''));
                    $map[$cUid][$cDev] = $cRow;
                }
                return $map;
            };

            $curByUser = $loadCurByUser();

            // Auto-backfill hot tables lazily for users who have historical logs without user_location_current
            $needBackfillIds = [];
            foreach ($userIdsAll as $uidChk) {
                if (empty($curByUser[$uidChk])) {
                    $needBackfillIds[] = $uidChk;
                }
            }
            if (!empty($needBackfillIds)) {
                $bPh = implode(',', array_fill(0, count($needBackfillIds), '?'));
                $hasLogsStmt = $pdo->prepare("SELECT DISTINCT user_id FROM user_location_logs WHERE user_id IN ($bPh)");
                $hasLogsStmt->execute($needBackfillIds);
                $toSeed = array_map('intval', $hasLogsStmt->fetchAll(PDO::FETCH_COLUMN));
                if (!empty($toSeed)) {
                    syncLocationHotStateBackfill($pdo, $toSeed, $dateStr);
                    $curByUser = $loadCurByUser();
                }
            }

            // Load summary telemetry per (user_id, device_id) for requested date/time window
            $sumByUser = [];
            if ($isSingleFullDay) {
                $sStmt = $pdo->prepare("
                    SELECT user_id, COALESCE(device_id, '') AS device_id, pings_count, heartbeats_collapsed, distance_km
                    FROM user_daily_location_summary
                    WHERE user_id IN ($uPh) AND log_date = ?
                ");
                $sStmt->execute([...$userIdsAll, $fromDate]);
            } elseif ($isFullDayTime) {
                $sStmt = $pdo->prepare("
                    SELECT user_id, COALESCE(device_id, '') AS device_id,
                           SUM(pings_count) AS pings_count,
                           SUM(heartbeats_collapsed) AS heartbeats_collapsed,
                           SUM(distance_km) AS distance_km
                    FROM user_daily_location_summary
                    WHERE user_id IN ($uPh) AND log_date >= ? AND log_date <= ?
                    GROUP BY user_id, COALESCE(device_id, '')
                ");
                $sStmt->execute([...$userIdsAll, $fromDate, $toDate]);
            } else {
                $sStmt = $pdo->prepare("
                    SELECT user_id, COALESCE(device_id, '') AS device_id,
                           COUNT(*) AS pings_count,
                           SUM(GREATEST(1, COALESCE(heartbeat_count, 1)) - 1) AS heartbeats_collapsed,
                           0 AS distance_km
                    FROM user_location_logs
                    WHERE user_id IN ($uPh) AND captured_at >= ? AND captured_at <= ?
                    GROUP BY user_id, COALESCE(device_id, '')
                ");
                $sStmt->execute([...$userIdsAll, $fromDate . ' ' . $fromTime, $toDate . ' ' . $toTime]);
            }
            foreach ($sStmt->fetchAll(PDO::FETCH_ASSOC) as $sRow) {
                $sUid = intval($sRow['user_id']);
                $sDev = trim((string)($sRow['device_id'] ?? ''));
                $sumByUser[$sUid][$sDev] = $sRow;
            }

            // Load registered/blocked mobile devices per user
            $devByUser = [];
            $blockedByUser = [];
            $dStmt = $pdo->prepare("
                SELECT id, user_id, device_id, device_name, device_brand, device_model, os_name, os_version, app_version, status, is_primary, blocked_attempts, blocked_reason, last_seen_at
                FROM user_devices
                WHERE user_id IN ($uPh)
                ORDER BY (status = 'approved') DESC, is_primary DESC, last_seen_at DESC
            ");
            $dStmt->execute($userIdsAll);
            foreach ($dStmt->fetchAll(PDO::FETCH_ASSOC) as $dRow) {
                $dUid = intval($dRow['user_id']);
                $dId = trim((string)($dRow['device_id'] ?? ''));
                if ($dId === '') continue;
                $devByUser[$dUid][$dId] = $dRow;
                if ($dRow['status'] === 'blocked') {
                    $blockedByUser[$dUid][] = [
                        'device_id' => $dId,
                        'short_device_id' => getShortDeviceId($dId),
                        'device_name' => $dRow['device_name'],
                        'device_label' => formatDeviceLabel($dRow['device_name'], $dId),
                        'blocked_attempts' => intval($dRow['blocked_attempts'] ?? 1),
                        'blocked_reason' => $dRow['blocked_reason'],
                        'last_seen_at' => $dRow['last_seen_at'],
                    ];
                }
            }

            $nowTs = time();
            $tenantDefaultSecs = intval($tenantConfig['tracking_interval_seconds']);

            // Compute exact time-window distances per (user_id, device_id) when custom from_time/to_time filter is active
            $windowDistByKey = [];
            if (!$isFullDayTime) {
                $wStmt = $pdo->prepare("
                    SELECT user_id, COALESCE(device_id, '') AS device_id, latitude, longitude, accuracy, captured_at
                    FROM user_location_logs
                    WHERE user_id IN ($uPh) AND captured_at >= ? AND captured_at <= ?
                    ORDER BY user_id ASC, COALESCE(device_id, '') ASC, captured_at ASC, id ASC
                ");
                $wStmt->execute(array_merge($userIdsAll, [$fromDate . ' ' . $fromTime, $toDate . ' ' . $toTime]));
                $prevByK = [];
                foreach ($wStmt->fetchAll(PDO::FETCH_ASSOC) as $wRow) {
                    $wKey = intval($wRow['user_id']) . '|' . trim((string)($wRow['device_id'] ?? ''));
                    $wLat = floatval($wRow['latitude']);
                    $wLng = floatval($wRow['longitude']);
                    $wAcc = $wRow['accuracy'] !== null ? floatval($wRow['accuracy']) : null;
                    $wTs = strtotime($wRow['captured_at']) ?: 0;
                    $prev = $prevByK[$wKey] ?? null;
                    if ($prev !== null) {
                        $segKm = haversineKm($prev['lat'], $prev['lng'], $wLat, $wLng);
                        $dtHrs = max(1, $wTs - $prev['ts']) / 3600.0;
                        $impKmh = $segKm / $dtHrs;
                        if (($segKm > 0.5 && $impKmh > 220 && ($wAcc === null || $wAcc > 120)) || ($segKm > 1.0 && $impKmh > 350)) {
                            continue;
                        }
                        if ($segKm >= 0.015) {
                            $windowDistByKey[$wKey] = ($windowDistByKey[$wKey] ?? 0.0) + $segKm;
                        }
                    }
                    $prevByK[$wKey] = ['lat' => $wLat, 'lng' => $wLng, 'ts' => $wTs];
                }
            }

            // Fetch latest telemetry event per (user_id, COALESCE(device_id, ''))
            $latestEventsByKey = [];
            $leStmt = $pdo->prepare("
                SELECT e.user_id, COALESCE(e.device_id, '') AS device_id, e.event_type, e.permission_mode, e.services_enabled, e.details, e.occurred_at
                FROM user_location_events e
                INNER JOIN (
                    SELECT user_id, COALESCE(device_id, '') AS dev_id, MAX(id) AS max_id
                    FROM user_location_events
                    WHERE user_id IN ($uPh)
                    GROUP BY user_id, COALESCE(device_id, '')
                ) m ON m.max_id = e.id
            ");
            $leStmt->execute($userIdsAll);
            foreach ($leStmt->fetchAll(PDO::FETCH_ASSOC) as $evRow) {
                $eKey = intval($evRow['user_id']) . '|' . trim((string)($evRow['device_id'] ?? ''));
                $latestEventsByKey[$eKey] = $evRow;
            }

            $out = [];
            foreach ($baseUsers as $u) {
                $uid = intval($u['id']);
                $userOverride = $u['user_interval_override'] !== null ? max(15, intval($u['user_interval_override'])) : null;
                $effectiveSecs = $userOverride ?? $tenantDefaultSecs;
                $onlineThreshold = max(180, $effectiveSecs * 2 + 60);

                $pendingPingId = (!empty($u['ping_request_id']) && empty($u['ping_fulfilled_at']) && !empty($u['ping_requested_at']) && strtotime($u['ping_requested_at']) >= ($nowTs - 300))
                    ? $u['ping_request_id']
                    : null;

                $userCurMap = $curByUser[$uid] ?? [];
                $userDevMap = $devByUser[$uid] ?? [];
                $userSumMap = $sumByUser[$uid] ?? [];
                $userBlockedList = $blockedByUser[$uid] ?? [];
                $blockedAttemptsTotal = 0;
                foreach ($userBlockedList as $blkItem) {
                    $blockedAttemptsTotal += intval($blkItem['blocked_attempts'] ?? 0);
                }

                // Determine all device slots to show on the roster for this user
                $candidateKeys = [];
                foreach (array_keys($userCurMap) as $dk) {
                    $candidateKeys[$dk] = true;
                }
                foreach ($userDevMap as $dk => $dMetaRow) {
                    if ($dMetaRow['status'] === 'approved') {
                        $candidateKeys[$dk] = true;
                    }
                }
                foreach ($userSumMap as $dk => $sMetaRow) {
                    if (intval($sMetaRow['pings_count'] ?? 0) > 0) {
                        $candidateKeys[$dk] = true;
                    }
                }

                $nonEmptyKeys = array_values(array_filter(array_keys($candidateKeys), fn($k) => $k !== ''));
                $namedKeysWithWindowPings = 0;
                foreach ($nonEmptyKeys as $nek) {
                    if (intval($userSumMap[$nek]['pings_count'] ?? 0) > 0) {
                        $namedKeysWithWindowPings++;
                    }
                }
                $legacyPings = intval($userSumMap['']['pings_count'] ?? 0);
                // Roll legacy device_id='' stats onto the user's primary device when at most 1 named device is active in the window
                $primaryLegacyRollupKey = ($legacyPings > 0 && !empty($nonEmptyKeys) && $namedKeysWithWindowPings <= 1)
                    ? reset($nonEmptyKeys)
                    : null;
                if ($primaryLegacyRollupKey !== null) {
                    // Prefer the named device that actually has window pings if there are multiple bound devices
                    foreach ($nonEmptyKeys as $nek) {
                        if (intval($userSumMap[$nek]['pings_count'] ?? 0) > 0) {
                            $primaryLegacyRollupKey = $nek;
                            break;
                        }
                    }
                }
                if (!empty($nonEmptyKeys)) {
                    $hasLegacyCur = isset($userCurMap['']);
                    if (!$hasLegacyCur && ($primaryLegacyRollupKey !== null || $namedKeysWithWindowPings > 0 || $legacyPings === 0)) {
                        unset($candidateKeys['']);
                    } elseif ($primaryLegacyRollupKey !== null) {
                        // Avoid duplicating the user with both a named device row and an empty legacy row
                        unset($candidateKeys['']);
                    }
                }

                if (empty($candidateKeys)) {
                    $candidateKeys[''] = true;
                }

                foreach (array_keys($candidateKeys) as $devId) {
                    $cur = $userCurMap[$devId] ?? null;
                    $devMeta = $userDevMap[$devId] ?? null;
                    $dsRow = $userSumMap[$devId] ?? null;
                    $latEv = $latestEventsByKey[$uid . '|' . $devId] ?? ($latestEventsByKey[$uid . '|'] ?? null);

                    $capTime = $cur['last_captured_at'] ?? null;
                    $capTs = !empty($capTime) ? strtotime($capTime) : false;
                    $secsAgo = $capTs ? max(0, $nowTs - $capTs) : null;
                    $spdMs = ($cur && $cur['speed'] !== null) ? floatval($cur['speed']) : null;

                    $storedPings = intval($dsRow['pings_count'] ?? 0);
                    $collapsedHb = intval($dsRow['heartbeats_collapsed'] ?? 0);
                    $distVal = !$isFullDayTime
                        ? floatval($windowDistByKey[$uid . '|' . $devId] ?? 0.0)
                        : floatval($dsRow['distance_km'] ?? 0.0);

                    if ($primaryLegacyRollupKey !== null && $devId === $primaryLegacyRollupKey) {
                        $legSum = $userSumMap[''] ?? null;
                        if ($legSum) {
                            $storedPings += intval($legSum['pings_count'] ?? 0);
                            $collapsedHb += intval($legSum['heartbeats_collapsed'] ?? 0);
                            $legDist = !$isFullDayTime
                                ? floatval($windowDistByKey[$uid . '|'] ?? 0.0)
                                : floatval($legSum['distance_km'] ?? 0.0);
                            $distVal += $legDist;
                        }
                    }

                    $curPerm = $cur['permission_mode'] ?? null;
                    $effPermMode = ($curPerm && $curPerm !== 'unknown')
                        ? $curPerm
                        : ($latEv['permission_mode'] ?? 'unknown');
                    $effServicesEnabled = ($cur && $cur['services_enabled'] !== null)
                        ? intval($cur['services_enabled'])
                        : ($latEv ? intval($latEv['services_enabled']) : 1);

                    $devName = ($devMeta['device_name'] ?? null) ?: ($cur['device_name'] ?? null);
                    $devOs = ($devMeta['os_name'] ?? null) ?: ($cur['device_os'] ?? null);
                    $shortDevId = getShortDeviceId($devId);
                    $devLabel = formatDeviceLabel($devName, $devId);

                    $out[] = [
                        'id' => $uid,
                        'row_key' => $uid . ':' . $devId,
                        'device_id' => $devId,
                        'short_device_id' => $shortDevId,
                        'device_name' => $devName,
                        'device_label' => $devLabel,
                        'device_status' => $devMeta['status'] ?? ($devId !== '' ? 'approved' : null),
                        'device_brand' => $devMeta['device_brand'] ?? null,
                        'device_model' => $devMeta['device_model'] ?? null,
                        'app_version' => $devMeta['app_version'] ?? null,
                        'bound_devices_count' => count($userDevMap),
                        'blocked_attempts_count' => $blockedAttemptsTotal,
                        'blocked_devices' => $userBlockedList,
                        'first_name' => $u['first_name'],
                        'last_name' => $u['last_name'],
                        'email' => $u['email'],
                        'role' => $u['role'],
                        'contact' => $u['contact'],
                        'tenant_id' => intval($u['tenant_id']),
                        'tenant_name' => $u['tenant_name'],
                        'log_id' => $cur && !empty($cur['last_log_id']) ? intval($cur['last_log_id']) : null,
                        'latitude' => ($cur && $cur['latitude'] !== null) ? floatval($cur['latitude']) : null,
                        'longitude' => ($cur && $cur['longitude'] !== null) ? floatval($cur['longitude']) : null,
                        'accuracy' => ($cur && $cur['accuracy'] !== null) ? floatval($cur['accuracy']) : null,
                        'speed' => $spdMs,
                        'speed_kmh' => $spdMs !== null ? round($spdMs * 3.6, 1) : null,
                        'address' => $cur['address'] ?? null,
                        'source' => $cur['source'] ?? null,
                        'device_os' => $devOs,
                        'permission_mode' => $effPermMode,
                        'services_enabled' => $effServicesEnabled,
                        'last_event_type' => $latEv['event_type'] ?? null,
                        'last_event_details' => $latEv['details'] ?? null,
                        'last_event_at' => $latEv['occurred_at'] ?? null,
                        'is_moving' => intval($cur['is_moving'] ?? 0),
                        'spot_heartbeats' => intval($cur['heartbeat_count'] ?? 1),
                        'captured_at' => $capTime,
                        'seconds_ago' => $secsAgo,
                        'is_live' => $secsAgo !== null && $secsAgo <= $onlineThreshold,
                        'pings_today' => $storedPings,
                        'heartbeats_today' => $storedPings + $collapsedHb,
                        'distance_today_km' => round($distVal, 2),
                        'tracking_interval_seconds' => $effectiveSecs,
                        'user_override_interval_seconds' => $userOverride,
                        'min_distance_meters' => $u['user_dist_override'] !== null ? intval($u['user_dist_override']) : intval($tenantConfig['min_distance_meters']),
                        'tracking_enabled' => $u['user_tracking_enabled'] !== null ? (intval($u['user_tracking_enabled']) ? 1 : 0) : 1,
                        'pending_ping_request_id' => $pendingPingId,
                        'pending_ping_requested_at' => $pendingPingId ? $u['ping_requested_at'] : null,
                    ];
                }
            }

            usort($out, function ($a, $b) {
                $aNull = $a['captured_at'] === null ? 1 : 0;
                $bNull = $b['captured_at'] === null ? 1 : 0;
                if ($aNull !== $bNull) return $aNull <=> $bNull;
                if ($a['captured_at'] !== $b['captured_at']) {
                    return strcmp((string)$b['captured_at'], (string)$a['captured_at']);
                }
                $cmpName = strcasecmp((string)$a['first_name'], (string)$b['first_name']);
                if ($cmpName !== 0) return $cmpName;
                return strcmp((string)$a['row_key'], (string)$b['row_key']);
            });

            echo json_encode([
                'success' => true,
                'date' => $dateStr,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'from_time' => substr($fromTime, 0, 5),
                'to_time' => substr($toTime, 0, 5),
                'users' => $out,
                'config' => $tenantConfig,
            ]);
            exit();
        }

        http_response_code(405);
        echo json_encode(['success' => false, 'error' => 'Method not allowed']);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Database error']);
    }
}
