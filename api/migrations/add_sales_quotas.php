<?php
// add_sales_quotas.php - Migration to create sales_quotas table
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_sales_quotas...\n";

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS sales_quotas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            agent_name VARCHAR(150) NOT NULL,
            period_type VARCHAR(20) NOT NULL DEFAULT 'monthly',
            period_label VARCHAR(50) NOT NULL,
            target_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            target_deals_count INT NULL DEFAULT 0,
            notes TEXT NULL,
            created_by VARCHAR(150) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_quota_agent_period (tenant_id, agent_name, period_type, period_label),
            INDEX idx_quota_tenant (tenant_id, period_label)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");

    // Seed default baseline quotas for current active agents if empty
    $chk = $pdo->query("SELECT COUNT(*) FROM sales_quotas");
    if ($chk->fetchColumn() == 0) {
        $curMonth = date('Y-m');
        $agents = ['Emily Davis', 'Alex Lee', 'Sarah Connor', 'Vishal Yadav'];
        $ins = $pdo->prepare("
            INSERT IGNORE INTO sales_quotas (tenant_id, agent_name, period_type, period_label, target_amount, target_deals_count, created_by)
            VALUES (1, ?, 'monthly', ?, ?, ?, 'System')
        ");
        $defaultTargets = [
            'Emily Davis' => [100000.00, 5],
            'Alex Lee' => [75000.00, 4],
            'Sarah Connor' => [60000.00, 3],
            'Vishal Yadav' => [80000.00, 4]
        ];

        foreach ($defaultTargets as $name => [$target, $deals]) {
            $ins->execute([$name, $curMonth, $target, $deals]);
        }
        echo "Seeded default monthly quotas for current month ({$curMonth}).\n";
    }

    echo "Migration completed successfully!\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

