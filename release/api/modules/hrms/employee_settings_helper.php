<?php
// HRMS Employee Module Settings Schema Helper (Per-Employee Overrides across HRMS)

if (!function_exists('ensureEmployeeModuleSettingsSchema')) {
    function ensureEmployeeModuleSettingsSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS hrms_employee_module_settings (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    employee_id INT NOT NULL,
                    geofence_exempt TINYINT(1) NOT NULL DEFAULT 0,
                    wfh_allowed_override VARCHAR(16) NOT NULL DEFAULT 'inherit',
                    work_updates_exempt TINYINT(1) NOT NULL DEFAULT 0,
                    work_update_interval_override INT NULL DEFAULT NULL,
                    payroll_hold TINYINT(1) NOT NULL DEFAULT 0,
                    auto_detect_ot_exempt TINYINT(1) NOT NULL DEFAULT 0,
                    notes VARCHAR(255) NULL DEFAULT NULL,
                    updated_by INT NULL DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uniq_emp_mod_settings (tenant_id, employee_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) {
            error_log('ensureEmployeeModuleSettingsSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getEmployeeModuleSettings')) {
    function getEmployeeModuleSettings($pdo, $tenant_id, $employee_id) {
        ensureEmployeeModuleSettingsSchema($pdo);
        $tid = max(1, intval($tenant_id));
        $empId = intval($employee_id);
        $defaults = [
            'geofence_exempt' => false,
            'wfh_allowed_override' => 'inherit', // inherit | allow | block
            'work_updates_exempt' => false,
            'work_update_interval_override' => null,
            'payroll_hold' => false,
            'auto_detect_ot_exempt' => false,
            'notes' => '',
        ];
        if ($empId <= 0) return $defaults;

        try {
            $stmt = $pdo->prepare("SELECT * FROM hrms_employee_module_settings WHERE tenant_id = ? AND employee_id = ? LIMIT 1");
            $stmt->execute([$tid, $empId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                return [
                    'geofence_exempt' => !empty($row['geofence_exempt']),
                    'wfh_allowed_override' => in_array($row['wfh_allowed_override'] ?? 'inherit', ['inherit', 'allow', 'block'], true)
                        ? $row['wfh_allowed_override']
                        : 'inherit',
                    'work_updates_exempt' => !empty($row['work_updates_exempt']),
                    'work_update_interval_override' => ($row['work_update_interval_override'] !== null && intval($row['work_update_interval_override']) > 0)
                        ? intval($row['work_update_interval_override'])
                        : null,
                    'payroll_hold' => !empty($row['payroll_hold']),
                    'auto_detect_ot_exempt' => !empty($row['auto_detect_ot_exempt']),
                    'notes' => (string)($row['notes'] ?? ''),
                ];
            }
        } catch (\Throwable $e) {}
        return $defaults;
    }
}
