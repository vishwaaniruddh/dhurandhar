<?php
require_once __DIR__ . '/../core/db.php';

try {
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS auto_delegation_settings (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL UNIQUE,
            is_enabled TINYINT DEFAULT 1,
            algorithm ENUM('round_robin', 'load_balanced', 'territory_based', 'performance_weighted') DEFAULT 'round_robin',
            auto_delegate_leads TINYINT DEFAULT 1,
            auto_delegate_sales TINYINT DEFAULT 1,
            auto_accept TINYINT DEFAULT 1,
            max_active_cap INT DEFAULT 0,
            eligible_agents TEXT NULL,
            last_assigned_user_id INT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tenant (tenant_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    // Seed default settings for all existing tenants if not present
    $pdo->exec("
        INSERT IGNORE INTO auto_delegation_settings (tenant_id, is_enabled, algorithm, auto_delegate_leads, auto_delegate_sales, auto_accept, max_active_cap)
        SELECT id, 1, 'round_robin', 1, 1, 1, 0 FROM tenants;
    ");

    echo "Auto delegation settings table created successfully.\n";
} catch (PDOException $e) {
    echo "Error: " . $e->getMessage() . "\n";
    exit(1);
}
