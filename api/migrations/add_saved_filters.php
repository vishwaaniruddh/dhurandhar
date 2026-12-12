<?php
// add_saved_filters.php - Migration to create saved_filters table and default presets
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Add Saved Filters...\n";

try {
    // 1. Create saved_filters table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS saved_filters (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NULL DEFAULT 1,
            user_id INT NOT NULL,
            module VARCHAR(50) NOT NULL DEFAULT 'leads',
            name VARCHAR(100) NOT NULL,
            filter_criteria JSON NOT NULL,
            is_default TINYINT(1) NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_sf_tenant_user (tenant_id, user_id, module)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");

    // In case table was created with NOT NULL, alter it
    $pdo->exec("ALTER TABLE saved_filters MODIFY tenant_id INT NULL DEFAULT 1");
    echo "✓ Checked/Created 'saved_filters' table.\n";

    // 2. Fetch all users to seed standard starter presets if they have none
    $usersStmt = $pdo->query("SELECT id, COALESCE(tenant_id, 1) as tenant_id FROM users");
    $allUsers = $usersStmt->fetchAll(PDO::FETCH_ASSOC);

    $starterPresets = [
        [
            'name' => 'Hot Leads (Score ≥ 70)',
            'criteria' => json_encode([
                'status' => 'All',
                'lead_score_filter' => 'Hot',
                'date_range_preset' => 'all',
                'stale_only' => false
            ]),
            'is_default' => 0
        ],
        [
            'name' => 'High-Value Deals (≥ ₹50K)',
            'criteria' => json_encode([
                'status' => 'All',
                'lead_score_filter' => 'All',
                'min_value' => 50000,
                'date_range_preset' => 'all',
                'stale_only' => false
            ]),
            'is_default' => 0
        ],
        [
            'name' => 'Stale Deals (Needs Attention)',
            'criteria' => json_encode([
                'status' => 'All',
                'lead_score_filter' => 'All',
                'date_range_preset' => 'all',
                'stale_only' => true
            ]),
            'is_default' => 0
        ],
        [
            'name' => 'VIP & Enterprise Accounts',
            'criteria' => json_encode([
                'status' => 'All',
                'lead_score_filter' => 'All',
                'tags' => ['VIP', 'Enterprise'],
                'date_range_preset' => 'all',
                'stale_only' => false
            ]),
            'is_default' => 0
        ]
    ];

    $checkExisting = $pdo->prepare("SELECT COUNT(*) FROM saved_filters WHERE user_id = ? AND module = 'leads'");
    $insertFilter = $pdo->prepare("
        INSERT INTO saved_filters (tenant_id, user_id, module, name, filter_criteria, is_default)
        VALUES (?, ?, 'leads', ?, ?, ?)
    ");

    foreach ($allUsers as $u) {
        $checkExisting->execute([$u['id']]);
        $count = (int)$checkExisting->fetchColumn();
        if ($count === 0) {
            foreach ($starterPresets as $p) {
                $insertFilter->execute([
                    $u['tenant_id'],
                    $u['id'],
                    $p['name'],
                    $p['criteria'],
                    $p['is_default']
                ]);
            }
        }
    }
    echo "✓ Seeded starter presets for existing users.\n";

    echo "Migration completed successfully.\n";
} catch (Exception $e) {
    echo "Error running migration: " . $e->getMessage() . "\n";
    exit(1);
}
