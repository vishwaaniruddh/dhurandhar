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
        } catch (\Throwable $e) {
            error_log('ensureHrmsOfficesAndGeofenceSchema error: ' . $e->getMessage());
        }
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
                (tenant_id, shift_start, shift_end, grace_minutes, half_day_hours, full_day_hours, overtime_threshold, biometric_device_brand, biometric_device_ip, biometric_device_port, biometric_device_key, auto_sync_enabled, webhook_secret, geofence_enabled, geofence_radius_meters, allow_wfh)
                VALUES (?, '09:30:00', '18:30:00', 15, 4.50, 8.00, 9.00, 'ZKTeco', '192.168.1.201', 4370, '', 0, ?, 0, 100, 1)");
            $insert->execute([$tid, $defaultSecret]);

            $stmt->execute([$tid]);
            $settings = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        return $settings;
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
