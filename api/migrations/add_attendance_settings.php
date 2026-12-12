<?php
require_once __DIR__ . '/../core/db.php';

try {
    // 1. Add biometric_id column to hrms_employees if it doesn't exist
    $checkCol = $pdo->query("SHOW COLUMNS FROM hrms_employees LIKE 'biometric_id'");
    if (!$checkCol->fetch()) {
        $pdo->exec("ALTER TABLE hrms_employees ADD COLUMN biometric_id VARCHAR(50) DEFAULT NULL AFTER emp_code");
        echo "Added biometric_id column to hrms_employees.\n";
    } else {
        echo "biometric_id column already exists in hrms_employees.\n";
    }

    // 2. Create hrms_attendance_settings table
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
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_tenant (tenant_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    echo "hrms_attendance_settings table ensured.\n";

} catch (Exception $e) {
    echo "Error: " . $e->getMessage() . "\n";
}
