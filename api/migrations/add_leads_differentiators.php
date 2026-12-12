<?php
// add_leads_differentiators.php
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running Leads Differentiators Migration...\n";

    // 1. Add indexes to leads table
    $indexesToAdd = [
        'idx_leads_tenant_status' => 'tenant_id, status',
        'idx_leads_tenant_agent' => 'tenant_id, agent',
        'idx_leads_email' => 'email',
        'idx_leads_contact_number' => 'contact_number',
        'idx_leads_created_at' => 'created_at',
        'idx_leads_score' => 'lead_score',
        'idx_leads_is_deleted' => 'is_deleted'
    ];

    $existingIndexesStmt = $pdo->query("SHOW INDEX FROM leads");
    $existingIndexes = array_column($existingIndexesStmt->fetchAll(PDO::FETCH_ASSOC), 'Key_name');

    foreach ($indexesToAdd as $indexName => $columns) {
        if (!in_array($indexName, $existingIndexes)) {
            $pdo->exec("ALTER TABLE `leads` ADD INDEX `{$indexName}` ({$columns})");
            echo "Added index {$indexName} on leads({$columns})\n";
        } else {
            echo "Index {$indexName} already exists.\n";
        }
    }

    // 2. Add competitor column to leads table if not exists
    $colsStmt = $pdo->query("DESCRIBE leads");
    $cols = array_column($colsStmt->fetchAll(PDO::FETCH_ASSOC), 'Field');

    if (!in_array('competitor', $cols)) {
        $pdo->exec("ALTER TABLE `leads` ADD COLUMN `competitor` VARCHAR(150) NULL DEFAULT NULL AFTER `remarks`");
        echo "Added column competitor to leads table.\n";
    }

    if (!in_array('lost_reason', $cols)) {
        $pdo->exec("ALTER TABLE `leads` ADD COLUMN `lost_reason` VARCHAR(255) NULL DEFAULT NULL AFTER `competitor`");
        echo "Added column lost_reason to leads table.\n";
    }

    // 3. Create lead_email_tracking table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `lead_email_tracking` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `lead_id` INT NOT NULL,
            `tracking_token` VARCHAR(64) UNIQUE NOT NULL,
            `subject` VARCHAR(255) NULL,
            `recipient_email` VARCHAR(150) NOT NULL,
            `sent_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            `opened_at` TIMESTAMP NULL DEFAULT NULL,
            `open_count` INT DEFAULT 0,
            `ip_address` VARCHAR(50) NULL,
            `user_agent` TEXT NULL,
            `tenant_id` INT NOT NULL,
            INDEX (`lead_id`),
            INDEX (`tracking_token`),
            INDEX (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    echo "Ensured lead_email_tracking table exists.\n";

    // 4. Create lead_webhooks table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `lead_webhooks` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `tenant_id` INT NOT NULL,
            `name` VARCHAR(150) NOT NULL,
            `target_url` TEXT NOT NULL,
            `secret_key` VARCHAR(100) NULL,
            `event_type` VARCHAR(50) NOT NULL,
            `is_active` TINYINT DEFAULT 1,
            `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    echo "Ensured lead_webhooks table exists.\n";

    // 5. Create lead_proposals table (Quote / Proposal Builder)
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `lead_proposals` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `lead_id` INT NOT NULL,
            `tenant_id` INT NOT NULL,
            `proposal_number` VARCHAR(50) NOT NULL,
            `title` VARCHAR(255) NOT NULL,
            `items` JSON NULL,
            `subtotal` DECIMAL(10,2) DEFAULT 0,
            `discount` DECIMAL(10,2) DEFAULT 0,
            `tax` DECIMAL(10,2) DEFAULT 0,
            `total_amount` DECIMAL(10,2) DEFAULT 0,
            `currency` VARCHAR(10) DEFAULT '₹',
            `terms` TEXT NULL,
            `status` VARCHAR(50) DEFAULT 'Draft',
            `created_by` VARCHAR(150) NULL,
            `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX (`lead_id`),
            INDEX (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    echo "Ensured lead_proposals table exists.\n";

    echo "Migration completed successfully!\n";
} catch (Exception $e) {
    echo "Migration Error: " . $e->getMessage() . "\n";
    exit(1);
}

