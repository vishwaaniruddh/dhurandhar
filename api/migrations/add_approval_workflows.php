<?php
// add_approval_workflows.php - Migration for Approval Workflows (Discounts, Large Deals, Credit Terms)
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_approval_workflows...\n";

    // 1. Add approval columns to leads table if they don't exist
    $cols = $pdo->query("DESCRIBE leads")->fetchAll(PDO::FETCH_COLUMN);

    if (!in_array('approval_status', $cols)) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN approval_status VARCHAR(50) NOT NULL DEFAULT 'None' AFTER delegation_status");
        echo "Added 'approval_status' column to leads table.\n";
    }

    if (!in_array('discount_percent', $cols)) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER value");
        echo "Added 'discount_percent' column to leads table.\n";
    }

    if (!in_array('credit_terms', $cols)) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN credit_terms VARCHAR(100) NULL DEFAULT 'Standard (Net 30)' AFTER discount_percent");
        echo "Added 'credit_terms' column to leads table.\n";
    }

    try {
        $pdo->exec("CREATE INDEX idx_leads_approval_status ON leads (tenant_id, approval_status)");
    } catch (Exception $e) {}

    // 2. Create approval_rules table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS approval_rules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            trigger_type VARCHAR(50) NOT NULL, -- 'deal_value', 'discount_percent', 'credit_terms', 'manual'
            threshold_value DECIMAL(15,2) NULL,
            required_role VARCHAR(50) NOT NULL DEFAULT 'Manager',
            description TEXT NULL,
            is_active TINYINT NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_approval_rules_tenant (tenant_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "Created/verified 'approval_rules' table.\n";

    // 3. Create approval_requests table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS approval_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            lead_id INT NOT NULL,
            rule_id INT NULL,
            request_type VARCHAR(50) NOT NULL DEFAULT 'deal_value',
            requested_by VARCHAR(150) NOT NULL,
            requested_by_id INT NULL,
            deal_value DECIMAL(15,2) NULL,
            discount_percent DECIMAL(5,2) NULL DEFAULT 0.00,
            credit_terms VARCHAR(100) NULL,
            reason TEXT NULL,
            status VARCHAR(50) NOT NULL DEFAULT 'Pending', -- 'Pending', 'Approved', 'Rejected', 'Cancelled'
            approver_name VARCHAR(150) NULL,
            approver_id INT NULL,
            approver_notes TEXT NULL,
            reviewed_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_approvals_tenant_status (tenant_id, status),
            INDEX idx_approvals_lead (lead_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "Created/verified 'approval_requests' table.\n";

    // 4. Seed default approval governance rules for tenant 1 & 2
    $tenants = [1, 2];
    foreach ($tenants as $tid) {
        $check = $pdo->prepare("SELECT COUNT(*) FROM approval_rules WHERE tenant_id = ?");
        $check->execute([$tid]);
        if ($check->fetchColumn() == 0) {
            $ins = $pdo->prepare("
                INSERT INTO approval_rules (tenant_id, name, trigger_type, threshold_value, required_role, description, is_active)
                VALUES 
                (?, 'High-Value Deal Governance', 'deal_value', 100000.00, 'Manager', 'Deals exceeding ₹1,00,000 / $10,000 require Sales Manager sign-off before closing.', 1),
                (?, 'Excessive Discount Review', 'discount_percent', 15.00, 'Manager', 'Discounts exceeding 15% require managerial review and margin sign-off.', 1),
                (?, 'Extended Credit Terms', 'credit_terms', 60.00, 'Manager', 'Custom payment credit terms (Net 60 / Net 90) require financial manager approval.', 1)
            ");
            $ins->execute([$tid, $tid, $tid]);
            echo "Seeded default approval rules for Tenant {$tid}.\n";
        }
    }

    echo "add_approval_workflows migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

