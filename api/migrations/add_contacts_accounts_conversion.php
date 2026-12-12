<?php
// add_contacts_accounts_conversion.php - Migration for Accounts, Contacts, and Lead Conversion
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Accounts, Contacts & Lead Conversion System...\n";

try {
    // 1. Create accounts (companies) table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS accounts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(255) NOT NULL,
            industry VARCHAR(100) NULL,
            website VARCHAR(255) NULL,
            phone VARCHAR(50) NULL,
            email VARCHAR(150) NULL,
            address TEXT NULL,
            city VARCHAR(100) NULL,
            state VARCHAR(100) NULL,
            country VARCHAR(100) DEFAULT 'India',
            annual_revenue DECIMAL(15,2) DEFAULT 0.00,
            employee_count VARCHAR(50) NULL,
            status ENUM('Active', 'Prospect', 'Customer', 'Inactive') DEFAULT 'Prospect',
            created_by VARCHAR(150) NOT NULL DEFAULT 'System',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_accounts_tenant (tenant_id, name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'accounts' (companies) table.\n";

    // 2. Create contacts table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS contacts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            account_id INT NULL,
            first_name VARCHAR(100) NOT NULL,
            last_name VARCHAR(100) NULL,
            email VARCHAR(150) NULL,
            phone VARCHAR(50) NULL,
            job_title VARCHAR(150) NULL,
            department VARCHAR(100) NULL,
            is_primary_contact TINYINT(1) DEFAULT 0,
            lead_source VARCHAR(100) NULL,
            status ENUM('Active', 'Inactive', 'Unsubscribed') DEFAULT 'Active',
            notes TEXT NULL,
            created_by VARCHAR(150) NOT NULL DEFAULT 'System',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_contacts_tenant (tenant_id, email),
            INDEX idx_contacts_account (account_id),
            CONSTRAINT fk_contacts_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'contacts' table.\n";

    // 3. Add conversion & company linkage columns to leads table
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS account_id INT NULL;");
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS contact_id INT NULL;");
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS company_name VARCHAR(255) NULL;");
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_converted TINYINT(1) DEFAULT 0;");
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS converted_at TIMESTAMP NULL;");
    $pdo->exec("ALTER TABLE leads ADD COLUMN IF NOT EXISTS converted_by VARCHAR(150) NULL;");
    echo "✓ Added conversion & company foreign keys to 'leads' table.\n";

    // 4. Seed initial accounts for Tenant 1 and Tenant 2
    $sampleAccounts = [
        ['tenant_id' => 1, 'name' => 'Acme Corporation', 'industry' => 'Technology', 'website' => 'https://acme.com', 'phone' => '+1 (555) 019-2834', 'email' => 'contact@acme.com', 'city' => 'Mumbai', 'status' => 'Customer', 'employee_count' => '50-200'],
        ['tenant_id' => 1, 'name' => 'TechFlow Solutions', 'industry' => 'Software & IT', 'website' => 'https://techflow.io', 'phone' => '+1 (555) 019-5847', 'email' => 'hello@techflow.io', 'city' => 'Bengaluru', 'status' => 'Prospect', 'employee_count' => '200-500'],
        ['tenant_id' => 1, 'name' => 'Stark Global Industries', 'industry' => 'Manufacturing', 'website' => 'https://starkglobal.in', 'phone' => '+91 98765 43210', 'email' => 'procurement@starkglobal.in', 'city' => 'Delhi', 'status' => 'Customer', 'employee_count' => '500+'],
        ['tenant_id' => 2, 'name' => 'Wayne Real Estate Holding', 'industry' => 'Real Estate', 'website' => 'https://wayneholdings.com', 'phone' => '+1 (555) 019-8888', 'email' => 'sales@wayneholdings.com', 'city' => 'Gotham', 'status' => 'Customer', 'employee_count' => '500+']
    ];

    $insAcc = $pdo->prepare("
        INSERT INTO accounts (tenant_id, name, industry, website, phone, email, city, status, employee_count)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(name) = LOWER(?))
    ");

    foreach ($sampleAccounts as $sa) {
        $insAcc->execute([
            $sa['tenant_id'], $sa['name'], $sa['industry'], $sa['website'], $sa['phone'], $sa['email'], $sa['city'], $sa['status'], $sa['employee_count'],
            $sa['tenant_id'], $sa['name']
        ]);
    }
    echo "✓ Seeded default accounts.\n";

    // 5. Seed initial contacts
    $getAcme = $pdo->query("SELECT id FROM accounts WHERE name = 'Acme Corporation' LIMIT 1")->fetchColumn();
    $getTechFlow = $pdo->query("SELECT id FROM accounts WHERE name = 'TechFlow Solutions' LIMIT 1")->fetchColumn();

    $sampleContacts = [
        ['tenant_id' => 1, 'account_id' => $getAcme ?: null, 'first_name' => 'Alice', 'last_name' => 'Smith', 'email' => 'alice@acme.com', 'phone' => '+1 (555) 019-2834', 'job_title' => 'Chief Technology Officer', 'department' => 'Engineering', 'is_primary' => 1],
        ['tenant_id' => 1, 'account_id' => $getTechFlow ?: null, 'first_name' => 'Bob', 'last_name' => 'Reynolds', 'email' => 'bob@techflow.io', 'phone' => '+1 (555) 019-5847', 'job_title' => 'VP of Sales', 'department' => 'Executive', 'is_primary' => 1],
        ['tenant_id' => 1, 'account_id' => null, 'first_name' => 'Priya', 'last_name' => 'Sharma', 'email' => 'priya.sharma@consultant.in', 'phone' => '+91 99887 76655', 'job_title' => 'Independent Strategic Advisor', 'department' => 'Advisory', 'is_primary' => 0]
    ];

    $insCon = $pdo->prepare("
        INSERT INTO contacts (tenant_id, account_id, first_name, last_name, email, phone, job_title, department, is_primary_contact)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT id FROM contacts WHERE tenant_id = ? AND LOWER(email) = LOWER(?))
    ");

    foreach ($sampleContacts as $sc) {
        $insCon->execute([
            $sc['tenant_id'], $sc['account_id'], $sc['first_name'], $sc['last_name'], $sc['email'], $sc['phone'], $sc['job_title'], $sc['department'], $sc['is_primary'],
            $sc['tenant_id'], $sc['email']
        ]);
    }
    echo "✓ Seeded default contacts.\n";
    echo "🎉 Contacts & Accounts Migration Completed Successfully!\n";

} catch (Exception $e) {
    echo "❌ Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

