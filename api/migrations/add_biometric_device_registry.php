<?php
// Migration: Add Biometric Device Registry & Punch Audit Logs
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_biometric_device_registry...\n";

    // 1. Table: hrms_biometric_devices
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_biometric_devices` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `device_name` VARCHAR(150) NOT NULL,
        `serial_number` VARCHAR(100) NOT NULL,
        `model_name` VARCHAR(100) DEFAULT 'ZKTeco K40',
        `brand` VARCHAR(60) DEFAULT 'ZKTeco',
        `device_ip` VARCHAR(100) NULL,
        `device_port` INT DEFAULT 4370,
        `comm_key` VARCHAR(100) DEFAULT '0',
        `connection_type` ENUM('ADMS_Cloud_Push', 'Direct_TCP', 'REST_Webhook') DEFAULT 'ADMS_Cloud_Push',
        `location` VARCHAR(150) NULL,
        `status` ENUM('Online', 'Offline', 'Syncing', 'Inactive') DEFAULT 'Offline',
        `last_heartbeat` DATETIME NULL,
        `last_sync_time` DATETIME NULL,
        `total_punches_recorded` INT DEFAULT 0,
        `registered_users_count` INT DEFAULT 0,
        `auth_token` VARCHAR(120) NOT NULL,
        `notes` TEXT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`serial_number`),
        INDEX (`status`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_biometric_devices' created or verified.\n";

    // 2. Table: hrms_biometric_punch_logs
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_biometric_punch_logs` (
        `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `device_id` INT NULL,
        `device_serial` VARCHAR(100) NULL,
        `biometric_user_id` VARCHAR(60) NOT NULL,
        `employee_id` INT NULL,
        `punch_time` DATETIME NOT NULL,
        `punch_state` ENUM('Check-In', 'Check-Out', 'Auto', 'Break-Out', 'Break-In') DEFAULT 'Auto',
        `verify_type` ENUM('Fingerprint', 'Face', 'Card', 'Password', 'Palm', 'Manual') DEFAULT 'Fingerprint',
        `sync_status` ENUM('Synced', 'Unmatched', 'Duplicate', 'Failed') DEFAULT 'Synced',
        `error_message` VARCHAR(255) NULL,
        `raw_payload` TEXT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`device_id`),
        INDEX (`employee_id`),
        INDEX (`punch_time`),
        INDEX (`biometric_user_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_biometric_punch_logs' created or verified.\n";

    // 3. Ensure biometric_id exists on hrms_employees
    $checkCol = $pdo->query("SHOW COLUMNS FROM `hrms_employees` LIKE 'biometric_id'");
    if (!$checkCol->fetch()) {
        $pdo->exec("ALTER TABLE `hrms_employees` ADD COLUMN `biometric_id` VARCHAR(50) DEFAULT NULL AFTER `emp_code`");
        echo "Added 'biometric_id' column to hrms_employees.\n";
    }

    // Populate biometric_id with emp_code where empty for easy matching
    $pdo->exec("UPDATE `hrms_employees` SET `biometric_id` = `emp_code` WHERE `biometric_id` IS NULL OR `biometric_id` = ''");

    // 4. Seed sample biometric devices for existing tenants
    $tenants = $pdo->query("SELECT id FROM tenants")->fetchAll(PDO::FETCH_COLUMN);
    if (empty($tenants)) $tenants = [1];

    $chkDev = $pdo->prepare("SELECT id FROM hrms_biometric_devices WHERE tenant_id = ? AND serial_number = ?");
    $insDev = $pdo->prepare("INSERT INTO hrms_biometric_devices (tenant_id, device_name, serial_number, model_name, brand, device_ip, device_port, comm_key, connection_type, location, status, last_heartbeat, last_sync_time, total_punches_recorded, registered_users_count, auth_token, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), ?, ?, ?, ?)");

    $sampleDevices = [
        [
            'name' => 'Main Reception Turnstile Terminal',
            'serial' => 'ZK-SILK-0192',
            'model' => 'SilkBio-101TC Face & Fingerprint',
            'brand' => 'ZKTeco',
            'ip' => '192.168.1.201',
            'port' => 4370,
            'key' => '0',
            'conn' => 'ADMS_Cloud_Push',
            'location' => 'HQ Ground Floor Main Gate',
            'status' => 'Online',
            'punches' => 348,
            'users' => 19,
            'notes' => 'Primary access terminal with facial recognition and thermal scanner'
        ],
        [
            'name' => 'IT Engineering Floor 2 Bay',
            'serial' => 'ESSL-IN01-4412',
            'model' => 'eSSL IN01-A High Speed Biometric',
            'brand' => 'eSSL',
            'ip' => '192.168.1.202',
            'port' => 4370,
            'key' => '0',
            'conn' => 'Direct_TCP',
            'location' => '2nd Floor Dev Bay Entrance',
            'status' => 'Online',
            'punches' => 215,
            'users' => 15,
            'notes' => 'Internal engineering wing attendance punch'
        ],
        [
            'name' => 'Warehouse & Dispatch Gate 3',
            'serial' => 'RT-T52-9810',
            'model' => 'Realtime T52 AI Face Terminal',
            'brand' => 'Realtime',
            'ip' => '192.168.2.105',
            'port' => 5005,
            'key' => '8888',
            'conn' => 'REST_Webhook',
            'location' => 'Logistics Facility Gate 3',
            'status' => 'Offline',
            'punches' => 92,
            'users' => 8,
            'notes' => 'Cellular 4G IoT enabled terminal for remote warehouse'
        ]
    ];

    foreach ($tenants as $tId) {
        foreach ($sampleDevices as $dev) {
            $chkDev->execute([$tId, $dev['serial']]);
            if (!$chkDev->fetch()) {
                $authToken = 'bio_dev_' . bin2hex(random_bytes(16));
                $insDev->execute([
                    $tId,
                    $dev['name'],
                    $dev['serial'],
                    $dev['model'],
                    $dev['brand'],
                    $dev['ip'],
                    $dev['port'],
                    $dev['key'],
                    $dev['conn'],
                    $dev['location'],
                    $dev['status'],
                    $dev['punches'],
                    $dev['users'],
                    $authToken,
                    $dev['notes']
                ]);
            }
        }
    }

    echo "Sample biometric devices seeded successfully.\n";
    echo "Migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}
