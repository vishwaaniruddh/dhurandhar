<?php
// HRMS Offices & Geofence Attendance Schema + Distance Helpers

if (!function_exists('ensureHrmsColumn')) {
    function ensureHrmsColumn($pdo, $table, $column, $definition) {
        $stmt = $pdo->prepare("SHOW COLUMNS FROM `$table` LIKE ?");
        $stmt->execute([$column]);
        if (!$stmt->fetch()) {
            $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
        }
    }
}

if (!function_exists('ensureHrmsOfficesAndGeofenceSchema')) {
    function ensureHrmsOfficesAndGeofenceSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_offices (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                name VARCHAR(150) NOT NULL,
                code VARCHAR(50) NULL,
                address TEXT NULL,
                city VARCHAR(100) NULL,
                state VARCHAR(100) NULL,
                country VARCHAR(100) NULL,
                latitude DECIMAL(10,7) NOT NULL,
                longitude DECIMAL(10,7) NOT NULL,
                radius_meters INT NULL DEFAULT NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                is_default TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_hrms_offices_tenant (tenant_id, is_active)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_attendance_settings (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL,
                shift_start TIME DEFAULT '09:30:00',
                shift_end TIME DEFAULT '18:30:00',
                grace_minutes INT DEFAULT 15,
                half_day_hours DECIMAL(4,2) DEFAULT 4.50,
                full_day_hours DECIMAL(4,2) DEFAULT 8.00,
                overtime_threshold DECIMAL(4,2) DEFAULT 9.00,
                biometric_device_brand VARCHAR(50) DEFAULT 'ZKTeco',
                biometric_device_ip VARCHAR(100) DEFAULT '',
                biometric_device_port INT DEFAULT 4370,
                biometric_device_key VARCHAR(100) DEFAULT '',
                auto_sync_enabled TINYINT(1) DEFAULT 0,
                webhook_secret VARCHAR(100) DEFAULT '',
                geofence_enabled TINYINT(1) NOT NULL DEFAULT 0,
                geofence_radius_meters INT NOT NULL DEFAULT 100,
                allow_wfh TINYINT(1) NOT NULL DEFAULT 1,
                wfh_requires_approval TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_tenant (tenant_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            ensureHrmsColumn($pdo, 'hrms_employees', 'office_id', 'INT NULL DEFAULT NULL AFTER department_id');
            $idx = $pdo->query("SHOW INDEX FROM hrms_employees WHERE Key_name = 'idx_hrms_employees_office_id'")->fetch();
            if (!$idx) {
                $pdo->exec("ALTER TABLE hrms_employees ADD INDEX idx_hrms_employees_office_id (office_id)");
            }

            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'geofence_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'geofence_radius_meters', 'INT NOT NULL DEFAULT 100');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'allow_wfh', 'TINYINT(1) NOT NULL DEFAULT 1');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'wfh_requires_approval', 'TINYINT(1) NOT NULL DEFAULT 0');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_required_updates', 'INT NOT NULL DEFAULT 4');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_note', "VARCHAR(255) NOT NULL DEFAULT '(Total Work updates required - 4 (including logout))'");
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_show_work_updates', 'TINYINT(1) NOT NULL DEFAULT 1');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_half_day_single_update', 'TINYINT(1) NOT NULL DEFAULT 1');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_include_absent', 'TINYINT(1) NOT NULL DEFAULT 1');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_short_names', 'TINYINT(1) NOT NULL DEFAULT 1');
            ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'daily_report_time_format', "VARCHAR(16) NOT NULL DEFAULT '12h'");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_attendance_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                request_type VARCHAR(25) NOT NULL DEFAULT 'Regularization',
                from_date DATE NOT NULL,
                to_date DATE NOT NULL,
                requested_clock_in TIME NULL DEFAULT NULL,
                requested_clock_out TIME NULL DEFAULT NULL,
                requested_status VARCHAR(25) NULL DEFAULT NULL,
                requested_work_mode VARCHAR(20) NULL DEFAULT NULL,
                reason TEXT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'Pending',
                reviewed_by INT NULL DEFAULT NULL,
                reviewed_at DATETIME NULL DEFAULT NULL,
                reviewer_notes VARCHAR(255) NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_att_req_tenant_status (tenant_id, status, request_type),
                KEY idx_att_req_emp_dates (tenant_id, employee_id, from_date, to_date)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            ensureHrmsColumn($pdo, 'hrms_attendance', 'work_mode', 'VARCHAR(20) NULL DEFAULT NULL AFTER status');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'office_id', 'INT NULL DEFAULT NULL AFTER work_mode');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_in_lat', 'DECIMAL(10,7) NULL DEFAULT NULL AFTER clock_in');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_in_lng', 'DECIMAL(10,7) NULL DEFAULT NULL AFTER clock_in_lat');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_in_distance_m', 'INT NULL DEFAULT NULL AFTER clock_in_lng');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_in_address', 'VARCHAR(255) NULL DEFAULT NULL AFTER clock_in_distance_m');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_out_lat', 'DECIMAL(10,7) NULL DEFAULT NULL AFTER clock_out');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_out_lng', 'DECIMAL(10,7) NULL DEFAULT NULL AFTER clock_out_lat');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_out_distance_m', 'INT NULL DEFAULT NULL AFTER clock_out_lng');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'clock_out_address', 'VARCHAR(255) NULL DEFAULT NULL AFTER clock_out_distance_m');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'source', 'VARCHAR(32) NULL DEFAULT NULL AFTER remarks');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'marked_by_user_id', 'INT NULL DEFAULT NULL AFTER source');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'marked_by_name', 'VARCHAR(120) NULL DEFAULT NULL AFTER marked_by_user_id');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'marked_at', 'DATETIME NULL DEFAULT NULL AFTER marked_by_name');
            ensureHrmsColumn($pdo, 'hrms_attendance', 'punch_device', 'VARCHAR(160) NULL DEFAULT NULL AFTER marked_at');
        } catch (\Throwable $e) {
            error_log('ensureHrmsOfficesAndGeofenceSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('resolveAttendanceActorMeta')) {
    function resolveAttendanceActorMeta(PDO $pdo, ?array $userContext = null, array $body = [], ?string $defaultSource = null): array {
        $deviceSecurityPath = __DIR__ . '/../../core/device_security.php';
        if (file_exists($deviceSecurityPath)) {
            require_once $deviceSecurityPath;
        }
        $meta = function_exists('extractIncomingDeviceMeta')
            ? extractIncomingDeviceMeta($body)
            : [
                'device_name' => '',
                'app_version' => null,
                'client_type' => 'web',
            ];

        $userId = ($userContext && !empty($userContext['user_id'])) ? intval($userContext['user_id']) : null;
        $userName = null;
        if ($userId) {
            try {
                $uStmt = $pdo->prepare("SELECT first_name, last_name, email FROM users WHERE id = ? LIMIT 1");
                $uStmt->execute([$userId]);
                $uRow = $uStmt->fetch(PDO::FETCH_ASSOC);
                if ($uRow) {
                    $full = trim(((string)($uRow['first_name'] ?? '')) . ' ' . ((string)($uRow['last_name'] ?? '')));
                    $userName = $full !== '' ? $full : (trim((string)($uRow['email'] ?? '')) ?: null);
                }
            } catch (\Throwable $e) {
                $userName = null;
            }
        }
        if ($userName === null && $userId) {
            $userName = "User #{$userId}";
        }

        $clientType = ($meta['client_type'] ?? 'web') === 'mobile' ? 'mobile' : 'web';
        $allowedSources = [
            'mobile_app',
            'web_self_punch',
            'mobile_roster',
            'web_roster',
            'excel_import',
            'biometric_sync',
            'biometric_sim',
            'regularization',
            'notification_validate',
        ];
        $reqSource = strtolower(trim((string)($body['source'] ?? '')));
        if (in_array($reqSource, $allowedSources, true)) {
            $source = $reqSource;
        } elseif ($defaultSource !== null && in_array($defaultSource, $allowedSources, true)) {
            $source = $defaultSource;
        } else {
            $source = $clientType === 'mobile' ? 'mobile_roster' : 'web_roster';
        }

        $explicitDevice = trim((string)($body['punch_device'] ?? ''));
        if ($explicitDevice !== '') {
            $punchDevice = mb_substr($explicitDevice, 0, 160);
        } elseif ($clientType === 'mobile') {
            $devName = trim((string)($meta['device_name'] ?? ''));
            $appVer = trim((string)($meta['app_version'] ?? ''));
            $label = $devName !== '' ? $devName : 'Mobile App';
            if ($appVer !== '') {
                $label .= " (v{$appVer})";
            }
            $punchDevice = mb_substr($label, 0, 160);
        } else {
            $punchDevice = 'Web Browser';
        }

        return [
            'user_id' => $userId,
            'user_name' => $userName ? mb_substr($userName, 0, 120) : null,
            'client_type' => $clientType,
            'source' => $source,
            'punch_device' => $punchDevice,
        ];
    }
}

if (!function_exists('calculateDistanceMeters')) {
    function calculateDistanceMeters($lat1, $lng1, $lat2, $lng2) {
        $earthRadius = 6371000.0;
        $dLat = deg2rad(floatval($lat2) - floatval($lat1));
        $dLng = deg2rad(floatval($lng2) - floatval($lng1));
        $a = sin($dLat / 2) * sin($dLat / 2)
            + cos(deg2rad(floatval($lat1))) * cos(deg2rad(floatval($lat2)))
            * sin($dLng / 2) * sin($dLng / 2);
        $c = 2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
        return $earthRadius * $c;
    }
}

if (!function_exists('getTenantAttendanceSettingsRow')) {
    function getTenantAttendanceSettingsRow($pdo, $tenant_id) {
        ensureHrmsOfficesAndGeofenceSchema($pdo);
        $tid = intval($tenant_id ?: 1);
        $stmt = $pdo->prepare("SELECT * FROM hrms_attendance_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tid]);
        $settings = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$settings) {
            $defaultSecret = 'bio_' . bin2hex(random_bytes(12));
            $insert = $pdo->prepare("INSERT INTO hrms_attendance_settings
                (tenant_id, shift_start, shift_end, grace_minutes, half_day_hours, full_day_hours, overtime_threshold, biometric_device_brand, biometric_device_ip, biometric_device_port, biometric_device_key, auto_sync_enabled, webhook_secret, geofence_enabled, geofence_radius_meters, allow_wfh, wfh_requires_approval)
                VALUES (?, '09:30:00', '18:30:00', 15, 4.50, 8.00, 9.00, 'ZKTeco', '192.168.1.201', 4370, '', 0, ?, 0, 100, 1, 0)");
            $insert->execute([$tid, $defaultSecret]);

            $stmt->execute([$tid]);
            $settings = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        return $settings;
    }
}

if (!function_exists('hasApprovedWfhForDate')) {
    function hasApprovedWfhForDate($pdo, $tenant_id, $employee_id, $date) {
        if (!$employee_id || !$date) return false;
        try {
            $stmt = $pdo->prepare("SELECT id FROM hrms_attendance_requests
                WHERE tenant_id = ? AND employee_id = ? AND request_type = 'WFH' AND status = 'Approved'
                AND ? BETWEEN from_date AND to_date
                LIMIT 1");
            $stmt->execute([intval($tenant_id ?: 1), intval($employee_id), $date]);
            return (bool)$stmt->fetchColumn();
        } catch (\Throwable $e) {
            return false;
        }
    }
}

if (!function_exists('computeHrmsWorkingHours')) {
    function computeHrmsWorkingHours($clock_in, $clock_out) {
        if (empty($clock_in) || empty($clock_out)) return null;
        try {
            $in = new DateTime($clock_in);
            $out = new DateTime($clock_out);
            if ($out < $in) {
                $out->modify('+1 day');
            }
            $diffSec = $out->getTimestamp() - $in->getTimestamp();
            return round(max(0, $diffSec) / 3600, 2);
        } catch (\Throwable $e) {
            return null;
        }
    }
}

if (!function_exists('getEmployeeAssignedOffice')) {
    function getEmployeeAssignedOffice($pdo, $tenant_id, $employee_id, $override_office_id = null) {
        ensureHrmsOfficesAndGeofenceSchema($pdo);
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);

        if ($override_office_id) {
            $stmt = $pdo->prepare("SELECT * FROM hrms_offices WHERE id = ? AND tenant_id = ? AND is_active = 1 LIMIT 1");
            $stmt->execute([intval($override_office_id), $tid]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                $row['is_fallback_default'] = false;
                return $row;
            }
        }

        if ($empId > 0) {
            $stmt = $pdo->prepare("SELECT o.* FROM hrms_employees e
                JOIN hrms_offices o ON e.office_id = o.id
                WHERE e.id = ? AND e.tenant_id = ? AND o.tenant_id = ? AND o.is_active = 1
                LIMIT 1");
            $stmt->execute([$empId, $tid, $tid]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                $row['is_fallback_default'] = false;
                return $row;
            }
        }

        // Fallback to tenant's default office if employee has no explicit office_id
        $stmt = $pdo->prepare("SELECT * FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 AND is_default = 1 ORDER BY id ASC LIMIT 1");
        $stmt->execute([$tid]);
        $def = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($def) {
            $def['is_fallback_default'] = true;
            return $def;
        }

        return null;
    }
}
