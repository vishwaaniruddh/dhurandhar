<?php
// Migration: add_lead_imports.php
// Creates lead_imports table and adds import_batch_id to leads table

require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_lead_imports...\n";

    // 1. Add import_batch_id column to leads table if it doesn't exist
    $checkCol = $pdo->query("SHOW COLUMNS FROM leads LIKE 'import_batch_id'");
    if ($checkCol->rowCount() === 0) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN import_batch_id VARCHAR(64) NULL AFTER lead_score");
        $pdo->exec("CREATE INDEX idx_leads_import_batch ON leads (tenant_id, import_batch_id)");
        echo "Added 'import_batch_id' column and index to 'leads' table.\n";
    } else {
        echo "'import_batch_id' column already exists in 'leads'.\n";
    }

    // 2. Create lead_imports table
    $sql = "
    CREATE TABLE IF NOT EXISTS lead_imports (
        id INT AUTO_INCREMENT PRIMARY KEY,
        batch_uuid VARCHAR(64) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        total_rows INT DEFAULT 0,
        imported_count INT DEFAULT 0,
        skipped_count INT DEFAULT 0,
        duplicate_count INT DEFAULT 0,
        imported_lead_ids LONGTEXT NULL,
        created_by VARCHAR(150) NOT NULL,
        status ENUM('Completed', 'Reverted') DEFAULT 'Completed',
        tenant_id INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        reverted_at TIMESTAMP NULL,
        INDEX idx_tenant_batch (tenant_id, batch_uuid),
        INDEX idx_tenant_status (tenant_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ";

    $pdo->exec($sql);
    echo "Table 'lead_imports' verified/created successfully.\n";

    echo "Migration completed successfully!\n";
} catch (PDOException $e) {
    echo "Migration Error: " . $e->getMessage() . "\n";
    exit(1);
}

