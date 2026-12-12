<?php
// add_web_to_lead.php - Migration for Web-to-Lead Embeddable Forms & Ingestion
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_web_to_lead...\n";

    // 1. Create web_to_lead_forms table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS web_to_lead_forms (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            form_key VARCHAR(64) UNIQUE NOT NULL,
            lead_source VARCHAR(100) NOT NULL DEFAULT 'Website Form',
            default_territory VARCHAR(100) NULL,
            assigned_agent VARCHAR(150) NULL DEFAULT 'Unassigned',
            fields_config JSON NOT NULL,
            success_message TEXT NULL,
            redirect_url VARCHAR(255) NULL,
            submit_button_text VARCHAR(100) NOT NULL DEFAULT 'Submit Inquiry',
            theme_color VARCHAR(50) NOT NULL DEFAULT '#2563eb',
            submissions_count INT NOT NULL DEFAULT 0,
            last_submission_at DATETIME NULL,
            is_active TINYINT NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_w2l_tenant (tenant_id, is_active),
            INDEX idx_w2l_key (form_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "Created/verified 'web_to_lead_forms' table.\n";

    // 2. Create web_to_lead_submissions table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS web_to_lead_submissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            form_id INT NOT NULL,
            lead_id INT NULL,
            submitted_data JSON NOT NULL,
            ip_address VARCHAR(45) NULL,
            user_agent TEXT NULL,
            referer VARCHAR(255) NULL,
            status VARCHAR(50) NOT NULL DEFAULT 'Success',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_w2l_sub_form (form_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "Created/verified 'web_to_lead_submissions' table.\n";

    // 3. Seed default Web-to-Lead forms for tenant 1 and 2
    $tenants = [1, 2];
    $defaultFields = json_encode([
        ['field_key' => 'name', 'label' => 'Full Name', 'type' => 'text', 'required' => true, 'enabled' => true],
        ['field_key' => 'email', 'label' => 'Business Email', 'type' => 'email', 'required' => true, 'enabled' => true],
        ['field_key' => 'contact_number', 'label' => 'Phone / Mobile', 'type' => 'tel', 'required' => false, 'enabled' => true],
        ['field_key' => 'company_name', 'label' => 'Company / Organization', 'type' => 'text', 'required' => false, 'enabled' => true],
        ['field_key' => 'remarks', 'label' => 'Project Requirements / Message', 'type' => 'textarea', 'required' => false, 'enabled' => true]
    ]);

    foreach ($tenants as $tid) {
        $check = $pdo->prepare("SELECT COUNT(*) FROM web_to_lead_forms WHERE tenant_id = ?");
        $check->execute([$tid]);
        if ($check->fetchColumn() == 0) {
            $key = 'w2l_' . bin2hex(random_bytes(12));
            $name = $tid === 1 ? 'Primary Website Contact Form' : 'Globex Solution Inquiries';
            $ins = $pdo->prepare("
                INSERT INTO web_to_lead_forms (
                    tenant_id, name, form_key, lead_source, default_territory, assigned_agent, 
                    fields_config, success_message, submit_button_text, theme_color, is_active
                ) VALUES (?, ?, ?, 'Website Form', NULL, 'Unassigned', ?, 'Thank you! Your inquiry has been received. Our team will contact you shortly.', 'Request Consultation', '#2563eb', 1)
            ");
            $ins->execute([$tid, $name, $key, $defaultFields]);
            echo "Seeded default Web-to-Lead form for Tenant {$tid} (key: {$key}).\n";
        }
    }

    echo "add_web_to_lead migration completed successfully.\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

