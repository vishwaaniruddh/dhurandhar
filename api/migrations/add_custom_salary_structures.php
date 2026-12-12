<?php
// Migration: Add Custom Salary Structure, Components, Templates, and Formula Engine
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_custom_salary_structures...\n";

    // 1. hrms_salary_components (Salary Heads Master)
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_salary_components` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `name` VARCHAR(100) NOT NULL,
        `code` VARCHAR(50) NOT NULL,
        `type` ENUM('Earning', 'Deduction') NOT NULL,
        `calculation_type` ENUM('fixed', 'percentage_of_basic', 'percentage_of_ctc', 'percentage_of_gross', 'formula') NOT NULL DEFAULT 'fixed',
        `default_value` DECIMAL(12,2) DEFAULT 0.00,
        `formula` VARCHAR(255) NULL,
        `is_taxable` TINYINT(1) DEFAULT 1,
        `is_statutory` TINYINT(1) DEFAULT 0,
        `affects_gross` TINYINT(1) DEFAULT 1,
        `display_order` INT DEFAULT 0,
        `status` ENUM('Active', 'Inactive') DEFAULT 'Active',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`code`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_salary_components' created or verified.\n";

    // 2. hrms_salary_templates (Structure Templates / Grade Bands)
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_salary_templates` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `name` VARCHAR(100) NOT NULL,
        `code` VARCHAR(50) NULL,
        `description` TEXT NULL,
        `annual_ctc_default` DECIMAL(14,2) DEFAULT 0.00,
        `status` ENUM('Active', 'Inactive') DEFAULT 'Active',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_salary_templates' created or verified.\n";

    // 3. hrms_salary_template_items
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_salary_template_items` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `template_id` INT NOT NULL,
        `component_id` INT NOT NULL,
        `calculation_type` ENUM('fixed', 'percentage_of_basic', 'percentage_of_ctc', 'percentage_of_gross', 'formula') NOT NULL,
        `value` DECIMAL(12,2) DEFAULT 0.00,
        `formula` VARCHAR(255) NULL,
        `tenant_id` INT DEFAULT 1,
        INDEX (`template_id`),
        INDEX (`component_id`),
        INDEX (`tenant_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_salary_template_items' created or verified.\n";

    // 4. Upgrade hrms_salary_structures table
    $cols = $pdo->query("DESCRIBE `hrms_salary_structures`")->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array('template_id', $cols)) {
        $pdo->exec("ALTER TABLE `hrms_salary_structures` ADD COLUMN `template_id` INT NULL AFTER `employee_id`;");
        echo "Added column 'template_id' to 'hrms_salary_structures'.\n";
    }
    if (!in_array('ctc_annual', $cols)) {
        $pdo->exec("ALTER TABLE `hrms_salary_structures` ADD COLUMN `ctc_annual` DECIMAL(14,2) DEFAULT 0.00 AFTER `template_id`;");
        echo "Added column 'ctc_annual' to 'hrms_salary_structures'.\n";
    }
    if (!in_array('ctc_monthly', $cols)) {
        $pdo->exec("ALTER TABLE `hrms_salary_structures` ADD COLUMN `ctc_monthly` DECIMAL(12,2) DEFAULT 0.00 AFTER `ctc_annual`;");
        echo "Added column 'ctc_monthly' to 'hrms_salary_structures'.\n";
    }
    if (!in_array('breakdown_json', $cols)) {
        $pdo->exec("ALTER TABLE `hrms_salary_structures` ADD COLUMN `breakdown_json` LONGTEXT NULL AFTER `net_salary`;");
        echo "Added column 'breakdown_json' to 'hrms_salary_structures'.\n";
    }

    // 5. hrms_payroll_run_items (Payslip itemized breakdown)
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_payroll_run_items` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `payroll_run_id` INT NOT NULL,
        `component_id` INT NULL,
        `component_code` VARCHAR(50) NOT NULL,
        `component_name` VARCHAR(100) NOT NULL,
        `type` ENUM('Earning', 'Deduction') NOT NULL,
        `amount` DECIMAL(12,2) NOT NULL,
        `tenant_id` INT DEFAULT 1,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`payroll_run_id`),
        INDEX (`tenant_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_payroll_run_items' created or verified.\n";

    // 6. Seed standard components for all active tenants if missing
    $tenants = $pdo->query("SELECT id FROM tenants")->fetchAll(PDO::FETCH_COLUMN);
    if (empty($tenants)) $tenants = [1];

    $defaultComponents = [
        ['name' => 'Basic Salary', 'code' => 'BASIC', 'type' => 'Earning', 'calc' => 'percentage_of_ctc', 'val' => 50.00, 'formula' => '[CTC_MONTHLY] * 0.50', 'taxable' => 1, 'statutory' => 0, 'order' => 1],
        ['name' => 'House Rent Allowance (HRA)', 'code' => 'HRA', 'type' => 'Earning', 'calc' => 'percentage_of_basic', 'val' => 40.00, 'formula' => '[BASIC] * 0.40', 'taxable' => 1, 'statutory' => 0, 'order' => 2],
        ['name' => 'Dearness Allowance (DA)', 'code' => 'DA', 'type' => 'Earning', 'calc' => 'percentage_of_basic', 'val' => 10.00, 'formula' => '[BASIC] * 0.10', 'taxable' => 1, 'statutory' => 0, 'order' => 3],
        ['name' => 'Conveyance Allowance', 'code' => 'CONVEYANCE', 'type' => 'Earning', 'calc' => 'fixed', 'val' => 1600.00, 'formula' => '', 'taxable' => 0, 'statutory' => 0, 'order' => 4],
        ['name' => 'Medical Allowance', 'code' => 'MEDICAL', 'type' => 'Earning', 'calc' => 'fixed', 'val' => 1250.00, 'formula' => '', 'taxable' => 0, 'statutory' => 0, 'order' => 5],
        ['name' => 'Special Allowance', 'code' => 'SPECIAL', 'type' => 'Earning', 'calc' => 'formula', 'val' => 0.00, 'formula' => 'max(0, [GROSS_TARGET] - ([BASIC] + [HRA] + [DA] + [CONVEYANCE] + [MEDICAL]))', 'taxable' => 1, 'statutory' => 0, 'order' => 6],
        ['name' => 'Provident Fund (Employee)', 'code' => 'PF', 'type' => 'Deduction', 'calc' => 'percentage_of_basic', 'val' => 12.00, 'formula' => '[BASIC] * 0.12', 'taxable' => 0, 'statutory' => 1, 'order' => 7],
        ['name' => 'ESI Contribution (Employee)', 'code' => 'ESI', 'type' => 'Deduction', 'calc' => 'percentage_of_gross', 'val' => 0.75, 'formula' => '[GROSS] * 0.0075', 'taxable' => 0, 'statutory' => 1, 'order' => 8],
        ['name' => 'Professional Tax (PT)', 'code' => 'PT', 'type' => 'Deduction', 'calc' => 'fixed', 'val' => 200.00, 'formula' => '', 'taxable' => 0, 'statutory' => 1, 'order' => 9],
        ['name' => 'Income Tax (TDS)', 'code' => 'TDS', 'type' => 'Deduction', 'calc' => 'fixed', 'val' => 0.00, 'formula' => '', 'taxable' => 0, 'statutory' => 0, 'order' => 10],
    ];

    $insComp = $pdo->prepare("INSERT INTO `hrms_salary_components` (`tenant_id`, `name`, `code`, `type`, `calculation_type`, `default_value`, `formula`, `is_taxable`, `is_statutory`, `display_order`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $chkComp = $pdo->prepare("SELECT id FROM `hrms_salary_components` WHERE tenant_id = ? AND code = ?");

    foreach ($tenants as $tId) {
        foreach ($defaultComponents as $comp) {
            $chkComp->execute([$tId, $comp['code']]);
            if (!$chkComp->fetch()) {
                $insComp->execute([$tId, $comp['name'], $comp['code'], $comp['type'], $comp['calc'], $comp['val'], $comp['formula'], $comp['taxable'], $comp['statutory'], $comp['order']]);
            }
        }

        // Seed Default Standard Template
        $chkTpl = $pdo->prepare("SELECT id FROM `hrms_salary_templates` WHERE tenant_id = ? LIMIT 1");
        $chkTpl->execute([$tId]);
        if (!$chkTpl->fetch()) {
            $pdo->prepare("INSERT INTO `hrms_salary_templates` (`tenant_id`, `name`, `code`, `description`, `annual_ctc_default`) VALUES (?, 'Standard Corporate Package (50-40-10)', 'STD_CORP', 'Industry standard salary structure: 50% Basic, 40% HRA, 10% DA, statutory PF & ESI.', 600000.00)")->execute([$tId]);
            $tplId = $pdo->lastInsertId();

            // Link components to this template
            $allComps = $pdo->prepare("SELECT id, calculation_type, default_value, formula FROM `hrms_salary_components` WHERE tenant_id = ?");
            $allComps->execute([$tId]);
            $insTplItem = $pdo->prepare("INSERT INTO `hrms_salary_template_items` (`template_id`, `component_id`, `calculation_type`, `value`, `formula`, `tenant_id`) VALUES (?, ?, ?, ?, ?, ?)");
            foreach ($allComps->fetchAll(PDO::FETCH_ASSOC) as $c) {
                $insTplItem->execute([$tplId, $c['id'], $c['calculation_type'], $c['default_value'], $c['formula'], $tId]);
            }
        }
    }

    echo "Default salary components and standard template seeded successfully.\n";
    echo "Migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}
