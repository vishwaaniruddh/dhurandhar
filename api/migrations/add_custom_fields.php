<?php
// Migration: add_custom_fields.php
// Adds custom_fields to leads and creates lead_custom_fields table

require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_custom_fields...\n";

    // 1. Add custom_fields column to leads table if it does not exist
    $chkCol = $pdo->query("SHOW COLUMNS FROM leads LIKE 'custom_fields'");
    if ($chkCol->rowCount() === 0) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN custom_fields JSON NULL AFTER remarks");
        echo "Added 'custom_fields' JSON column to 'leads' table.\n";
    } else {
        echo "'custom_fields' column already exists in 'leads'.\n";
    }

    // 2. Create lead_custom_fields definition table
    $sql = "
    CREATE TABLE IF NOT EXISTS lead_custom_fields (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL DEFAULT 1,
        field_key VARCHAR(64) NOT NULL,
        field_label VARCHAR(150) NOT NULL,
        field_type ENUM('text', 'number', 'date', 'select', 'multiselect', 'textarea', 'checkbox') NOT NULL DEFAULT 'text',
        options_json TEXT NULL,
        placeholder VARCHAR(255) NULL,
        is_required TINYINT(1) NOT NULL DEFAULT 0,
        sort_order INT NOT NULL DEFAULT 0,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_lcf_tenant (tenant_id, is_active, sort_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ";
    $pdo->exec($sql);
    echo "Table 'lead_custom_fields' verified/created.\n";

    // 3. Seed default custom fields if empty
    $chkSeed = $pdo->query("SELECT COUNT(*) FROM lead_custom_fields WHERE tenant_id = 1");
    if (intval($chkSeed->fetchColumn()) === 0) {
        $seedStmt = $pdo->prepare("
            INSERT INTO lead_custom_fields (tenant_id, field_key, field_label, field_type, options_json, placeholder, is_required, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ");

        // Tenant 1 Default Fields
        $seedStmt->execute([
            1, 'industry_sector', 'Industry Sector', 'select', 
            json_encode(['Software / IT', 'Healthcare', 'Manufacturing', 'Finance & Banking', 'E-commerce & Retail', 'Logistics']),
            'Select primary industry sector', 0, 1
        ]);
        $seedStmt->execute([
            1, 'company_size', 'Company Size', 'select',
            json_encode(['1-10 Employees', '11-50 Employees', '51-200 Employees', '201-500 Employees', '500+ Enterprise']),
            'Select organization size', 0, 2
        ]);
        $seedStmt->execute([
            1, 'target_go_live_date', 'Target Go-Live Date', 'date',
            null, 'Expected project launch date', 0, 3
        ]);

        // Tenant 2 Default Fields (Real Estate / Property)
        $seedStmt->execute([
            2, 'property_type', 'Property Type', 'select',
            json_encode(['Commercial Office', 'Residential Apartment', 'Industrial Warehouse', 'Retail Plot', 'Villa / Bungalow']),
            'Select desired property type', 0, 1
        ]);
        $seedStmt->execute([
            2, 'preferred_location', 'Preferred Location / City', 'text',
            null, 'e.g. Bandra West, Mumbai or Whitefield, Bangalore', 0, 2
        ]);
        $seedStmt->execute([
            2, 'budget_range', 'Budget Range', 'select',
            json_encode(['Under ₹50 Lakhs', '₹50 Lakhs - ₹1 Crore', '₹1 Crore - ₹2.5 Crores', '₹2.5 Crores - ₹5 Crores', 'Above ₹5 Crores']),
            'Select client budget range', 0, 3
        ]);

        echo "Seeded initial industry-standard custom fields for Tenant 1 & 2.\n";
    }

    echo "Migration completed successfully!\n";
} catch (PDOException $e) {
    echo "Migration Error: " . $e->getMessage() . "\n";
    exit(1);
}

