<?php
// Migration: Add Third-Party & Contractor Workforce Management
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_third_party_contractors...\n";

    // 1. hrms_staffing_vendors
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_staffing_vendors` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `name` VARCHAR(150) NOT NULL,
        `code` VARCHAR(50) NOT NULL,
        `contact_person` VARCHAR(100) NULL,
        `email` VARCHAR(120) NULL,
        `phone` VARCHAR(30) NULL,
        `address` TEXT NULL,
        `gstin` VARCHAR(30) NULL,
        `pan_number` VARCHAR(30) NULL,
        `billing_terms` VARCHAR(50) DEFAULT 'Net 30',
        `agency_fee_percent` DECIMAL(5,2) DEFAULT 8.50,
        `agreement_start` DATE NULL,
        `agreement_end` DATE NULL,
        `status` ENUM('Active', 'Suspended', 'Inactive') DEFAULT 'Active',
        `notes` TEXT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`code`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_staffing_vendors' created or verified.\n";

    // 2. hrms_contractor_deployments
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_contractor_deployments` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `employee_id` INT NULL,
        `vendor_id` INT NOT NULL,
        `contractor_name` VARCHAR(120) NOT NULL,
        `contractor_code` VARCHAR(50) NOT NULL,
        `email` VARCHAR(120) NULL,
        `phone` VARCHAR(30) NULL,
        `department_id` INT NULL,
        `designation` VARCHAR(100) NULL,
        `work_order_po` VARCHAR(100) NULL,
        `start_date` DATE NOT NULL,
        `end_date` DATE NOT NULL,
        `billing_rate_type` ENUM('Hourly', 'Daily', 'Monthly Fixed') DEFAULT 'Daily',
        `billing_rate` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        `agency_fee_percent` DECIMAL(5,2) DEFAULT 0.00,
        `status` ENUM('Active', 'Expired', 'Terminated', 'Renewed') DEFAULT 'Active',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`vendor_id`),
        INDEX (`contractor_code`),
        INDEX (`status`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_contractor_deployments' created or verified.\n";

    // 3. hrms_contractor_invoices
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_contractor_invoices` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `tenant_id` INT DEFAULT 1,
        `vendor_id` INT NOT NULL,
        `invoice_number` VARCHAR(80) NOT NULL,
        `invoice_date` DATE NOT NULL,
        `due_date` DATE NOT NULL,
        `billing_month` INT NOT NULL,
        `billing_year` INT NOT NULL,
        `contractor_count` INT DEFAULT 0,
        `billable_units` DECIMAL(10,2) DEFAULT 0.00,
        `base_payout` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `agency_margin` DECIMAL(12,2) DEFAULT 0.00,
        `tax_amount` DECIMAL(12,2) DEFAULT 0.00,
        `tds_amount` DECIMAL(12,2) DEFAULT 0.00,
        `net_payable` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `status` ENUM('Draft', 'Submitted', 'Approved', 'Paid', 'Disputed') DEFAULT 'Draft',
        `paid_on` DATE NULL,
        `notes` TEXT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (`tenant_id`),
        INDEX (`vendor_id`),
        INDEX (`status`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_contractor_invoices' created or verified.\n";

    // 4. hrms_contractor_invoice_items
    $pdo->exec("CREATE TABLE IF NOT EXISTS `hrms_contractor_invoice_items` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `invoice_id` INT NOT NULL,
        `deployment_id` INT NOT NULL,
        `contractor_name` VARCHAR(120) NOT NULL,
        `days_worked` DECIMAL(6,2) DEFAULT 0.00,
        `rate_per_unit` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        `tenant_id` INT DEFAULT 1,
        INDEX (`invoice_id`),
        INDEX (`deployment_id`),
        INDEX (`tenant_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;");
    echo "Table 'hrms_contractor_invoice_items' created or verified.\n";

    // 5. Seed staffing agencies and contractors for Tenant 1
    $tenants = $pdo->query("SELECT id FROM tenants")->fetchAll(PDO::FETCH_COLUMN);
    if (empty($tenants)) $tenants = [1];

    $chkVendor = $pdo->prepare("SELECT id FROM hrms_staffing_vendors WHERE tenant_id = ? AND code = ?");
    $insVendor = $pdo->prepare("INSERT INTO hrms_staffing_vendors (tenant_id, name, code, contact_person, email, phone, address, gstin, pan_number, billing_terms, agency_fee_percent, agreement_start, agreement_end, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')");

    $sampleVendors = [
        ['name' => 'TeamLease Services Ltd', 'code' => 'TL-001', 'person' => 'Rajesh Sharma', 'email' => 'rajesh.sharma@teamlease.test', 'phone' => '+91 98201 12345', 'address' => '6th Floor, BMTC Complex, Koramangala, Bengaluru', 'gstin' => '29AABCT1332L1Z3', 'pan' => 'AABCT1332L', 'terms' => 'Net 30', 'fee' => 8.50, 'start' => '2026-01-01', 'end' => '2026-12-31'],
        ['name' => 'Quess Corp Global Staffing', 'code' => 'QC-002', 'person' => 'Neha Deshmukh', 'email' => 'neha.deshmukh@quesscorp.test', 'phone' => '+91 98450 67890', 'address' => '34/1 Sarjapur Outer Ring Road, Bengaluru', 'gstin' => '27AABCQ9876R1Z5', 'pan' => 'AABCQ9876R', 'terms' => 'Net 15', 'fee' => 7.50, 'start' => '2026-03-01', 'end' => '2027-02-28'],
        ['name' => 'Randstad India Workforce Solutions', 'code' => 'RI-003', 'person' => 'Vikram Singhania', 'email' => 'vikram.s@randstad.test', 'phone' => '+91 99102 34567', 'address' => 'Tower B, Cyber City, DLF Phase 2, Gurugram', 'gstin' => '33AABCR4567M1Z1', 'pan' => 'AABCR4567M', 'terms' => 'Net 30', 'fee' => 9.00, 'start' => '2026-04-15', 'end' => '2027-04-14']
    ];

    $insCon = $pdo->prepare("INSERT INTO hrms_contractor_deployments (tenant_id, vendor_id, contractor_name, contractor_code, email, phone, designation, work_order_po, start_date, end_date, billing_rate_type, billing_rate, agency_fee_percent, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')");
    $chkCon = $pdo->prepare("SELECT id FROM hrms_contractor_deployments WHERE tenant_id = ? AND contractor_code = ?");

    foreach ($tenants as $tId) {
        $vendorIds = [];
        foreach ($sampleVendors as $v) {
            $chkVendor->execute([$tId, $v['code']]);
            $existingId = $chkVendor->fetchColumn();
            if (!$existingId) {
                $insVendor->execute([$tId, $v['name'], $v['code'], $v['person'], $v['email'], $v['phone'], $v['address'], $v['gstin'], $v['pan'], $v['terms'], $v['fee'], $v['start'], $v['end']]);
                $vendorIds[$v['code']] = $pdo->lastInsertId();
            } else {
                $vendorIds[$v['code']] = $existingId;
            }
        }

        // Seed Deployments for Tenant 1
        if (isset($vendorIds['TL-001'])) {
            $sampleDeployments = [
                ['name' => 'Arun Sundaram', 'code' => 'CON-001', 'vcode' => 'TL-001', 'email' => 'arun.sundaram@tl-contractor.test', 'phone' => '+91 97111 22334', 'role' => 'L2 Technical Support Specialist', 'po' => 'PO-2026-TL-01', 'rate_type' => 'Daily', 'rate' => 2400.00, 'fee' => 8.50, 'start' => '2026-06-01', 'end' => '2026-12-31'],
                ['name' => 'Pooja Verma', 'code' => 'CON-002', 'vcode' => 'TL-001', 'email' => 'pooja.verma@tl-contractor.test', 'phone' => '+91 98222 33445', 'role' => 'QA Automation Tester', 'po' => 'PO-2026-TL-02', 'rate_type' => 'Monthly Fixed', 'rate' => 55000.00, 'fee' => 8.50, 'start' => '2026-07-01', 'end' => '2026-12-15'],
                ['name' => 'Sanjay Patil', 'code' => 'CON-003', 'vcode' => 'QC-002', 'email' => 'sanjay.patil@quess-contractor.test', 'phone' => '+91 99333 44556', 'role' => 'DevOps Cloud Contractor', 'po' => 'PO-2026-QC-08', 'rate_type' => 'Hourly', 'rate' => 650.00, 'fee' => 7.50, 'start' => '2026-05-01', 'end' => '2027-01-31'],
                ['name' => 'Kavita Nair', 'code' => 'CON-004', 'vcode' => 'RI-003', 'email' => 'kavita.nair@randstad-contractor.test', 'phone' => '+91 98444 55667', 'role' => 'UI/UX Visual Contractor', 'po' => 'PO-2026-RI-14', 'rate_type' => 'Daily', 'rate' => 3200.00, 'fee' => 9.00, 'start' => '2026-08-01', 'end' => '2026-12-30']
            ];

            foreach ($sampleDeployments as $dep) {
                $chkCon->execute([$tId, $dep['code']]);
                if (!$chkCon->fetch()) {
                    $vId = $vendorIds[$dep['vcode']] ?? $vendorIds['TL-001'];
                    $insCon->execute([$tId, $vId, $dep['name'], $dep['code'], $dep['email'], $dep['phone'], $dep['role'], $dep['po'], $dep['start'], $dep['end'], $dep['rate_type'], $dep['rate'], $dep['fee']]);
                }
            }
        }
    }

    echo "Sample staffing vendors and contractors seeded successfully.\n";
    echo "Migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}
