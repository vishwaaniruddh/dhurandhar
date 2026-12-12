<?php
// add_lead_attachments.php - Migration to create lead_attachments table
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Add Lead Attachments Table...\n";

try {
    // 1. Create uploads/leads folder
    $uploadDir = __DIR__ . '/../../uploads/leads';
    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0777, true);
        echo "✓ Created directory: uploads/leads\n";
    }

    // 2. Create lead_attachments table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS lead_attachments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            lead_id INT NOT NULL,
            tenant_id INT NOT NULL DEFAULT 1,
            file_name VARCHAR(255) NOT NULL,
            stored_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(255) NOT NULL,
            file_type VARCHAR(100) NOT NULL,
            file_size INT NOT NULL DEFAULT 0,
            document_type VARCHAR(50) DEFAULT 'General',
            description VARCHAR(255) NULL,
            uploaded_by VARCHAR(150) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_lead_att_lead (tenant_id, lead_id),
            INDEX idx_lead_att_created (created_at),
            CONSTRAINT fk_lead_attachments_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'lead_attachments' table.\n";
    echo "🎉 Lead Attachments Migration Completed Successfully!\n";

} catch (Exception $e) {
    echo "❌ Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

