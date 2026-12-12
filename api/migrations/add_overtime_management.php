<?php
// Migration: Add Overtime Management Tables and Columns
require_once __DIR__ . '/../core/db.php';

try {
    // 1. Create hrms_overtime_records table
    $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_overtime_records (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL,
        employee_id INT NOT NULL,
        attendance_id INT NULL,
        date DATE NOT NULL,
        clock_in TIME NULL,
        clock_out TIME NULL,
        total_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        overtime_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        ot_multiplier DECIMAL(3,2) NOT NULL DEFAULT 1.50,
        hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        payout_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        status ENUM('Pending', 'Approved', 'Rejected', 'Paid') NOT NULL DEFAULT 'Pending',
        reason TEXT NULL,
        reviewer_notes TEXT NULL,
        approved_by INT NULL,
        approved_at DATETIME NULL,
        payroll_run_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_tenant_emp_date (tenant_id, employee_id, date),
        KEY idx_tenant_status (tenant_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    echo "Table 'hrms_overtime_records' ensured.\n";

    // 2. Add OT configuration columns to hrms_attendance_settings
    $settingsCols = [
        'ot_calculation_basis' => "VARCHAR(20) DEFAULT 'basic'",
        'ot_standard_multiplier' => "DECIMAL(3,2) DEFAULT 1.50",
        'ot_weekend_holiday_multiplier' => "DECIMAL(3,2) DEFAULT 2.00",
        'ot_auto_detect' => "TINYINT(1) DEFAULT 1",
        'ot_min_minutes' => "INT DEFAULT 30"
    ];

    foreach ($settingsCols as $col => $definition) {
        $check = $pdo->query("SHOW COLUMNS FROM hrms_attendance_settings LIKE '{$col}'");
        if (!$check->fetch()) {
            $pdo->exec("ALTER TABLE hrms_attendance_settings ADD COLUMN {$col} {$definition}");
            echo "Added column '{$col}' to hrms_attendance_settings.\n";
        }
    }

    // 3. Add OT columns to hrms_payroll_runs
    $payrollCols = [
        'overtime_hours' => "DECIMAL(6,2) DEFAULT 0.00",
        'overtime_pay' => "DECIMAL(10,2) DEFAULT 0.00"
    ];

    foreach ($payrollCols as $col => $definition) {
        $check = $pdo->query("SHOW COLUMNS FROM hrms_payroll_runs LIKE '{$col}'");
        if (!$check->fetch()) {
            $pdo->exec("ALTER TABLE hrms_payroll_runs ADD COLUMN {$col} {$definition}");
            echo "Added column '{$col}' to hrms_payroll_runs.\n";
        }
    }

    echo "Overtime migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
}
