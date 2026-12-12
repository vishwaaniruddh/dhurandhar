<?php
// add_lead_tags_system.php - Migration to create tags and lead_tags junction table
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Add Lead Tags System...\n";

try {
    // 1. Create tags table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS tags (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(100) NOT NULL,
            color VARCHAR(30) NOT NULL DEFAULT '#3b82f6',
            bg_color VARCHAR(30) NOT NULL DEFAULT '#eff6ff',
            description VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_tenant_tag_name (tenant_id, name),
            INDEX idx_tag_tenant (tenant_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'tags' table.\n";

    // 2. Create lead_tags junction table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS lead_tags (
            lead_id INT NOT NULL,
            tag_id INT NOT NULL,
            tenant_id INT NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (lead_id, tag_id),
            INDEX idx_lt_tag (tag_id),
            INDEX idx_lt_tenant (tenant_id),
            CONSTRAINT fk_lead_tags_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
            CONSTRAINT fk_lead_tags_tag FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'lead_tags' junction table.\n";

    // 3. Preset color-coded tag definitions
    $presetTags = [
        ['name' => 'VIP', 'color' => '#dc2626', 'bg_color' => '#fef2f2', 'description' => 'High profile VIP accounts'],
        ['name' => 'Enterprise', 'color' => '#7c3aed', 'bg_color' => '#f5f3ff', 'description' => 'Large enterprise multi-seat client'],
        ['name' => 'Urgent', 'color' => '#ea580c', 'bg_color' => '#fff7ed', 'description' => 'Requires immediate turnaround within 24h'],
        ['name' => 'Follow-up', 'color' => '#2563eb', 'bg_color' => '#eff6ff', 'description' => 'Scheduled for regular re-engagement'],
        ['name' => 'High Budget', 'color' => '#059669', 'bg_color' => '#ecfdf5', 'description' => 'Budget > ₹100,000'],
        ['name' => 'Referral', 'color' => '#0891b2', 'bg_color' => '#ecfeff', 'description' => 'Warm referral through existing customer/partner'],
        ['name' => 'Decision Maker', 'color' => '#4f46e5', 'bg_color' => '#eef2ff', 'description' => 'Direct contact with CXO / Owner'],
        ['name' => 'Price Sensitive', 'color' => '#d97706', 'bg_color' => '#fffbeb', 'description' => 'Requires discounts or flexible milestones']
    ];

    // Seed preset tags for tenants 1 and 2
    $tenants = [1, 2];
    $insertTagStmt = $pdo->prepare("
        INSERT IGNORE INTO tags (tenant_id, name, color, bg_color, description)
        VALUES (?, ?, ?, ?, ?)
    ");

    foreach ($tenants as $tid) {
        foreach ($presetTags as $pt) {
            $insertTagStmt->execute([$tid, $pt['name'], $pt['color'], $pt['bg_color'], $pt['description']]);
        }
    }
    echo "✓ Seeded preset color-coded tags for tenants 1 and 2.\n";

    // 4. Backfill lead_tags junction table from existing comma-separated leads.tags
    $leadsStmt = $pdo->query("SELECT id, tenant_id, tags FROM leads WHERE tags IS NOT NULL AND TRIM(tags) != '' AND is_deleted = 0");
    $leads = $leadsStmt->fetchAll(PDO::FETCH_ASSOC);

    $findTagStmt = $pdo->prepare("SELECT id FROM tags WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
    $insertJunctionStmt = $pdo->prepare("INSERT IGNORE INTO lead_tags (lead_id, tag_id, tenant_id) VALUES (?, ?, ?)");

    $junctionCount = 0;
    foreach ($leads as $lead) {
        $tagsList = array_filter(array_map('trim', explode(',', $lead['tags'])));
        foreach ($tagsList as $tagName) {
            if (empty($tagName)) continue;

            // Find or create tag
            $findTagStmt->execute([$lead['tenant_id'], $tagName]);
            $existingTag = $findTagStmt->fetch(PDO::FETCH_ASSOC);

            if ($existingTag) {
                $tagId = $existingTag['id'];
            } else {
                $insertTagStmt->execute([$lead['tenant_id'], $tagName, '#475569', '#f8fafc', 'Auto-imported tag']);
                $tagId = $pdo->lastInsertId();
            }

            if ($tagId) {
                $insertJunctionStmt->execute([$lead['id'], $tagId, $lead['tenant_id']]);
                $junctionCount++;
            }
        }
    }
    echo "✓ Migrated existing lead tags: $junctionCount junction associations linked.\n";
    echo "🎉 Lead Tags System Migration Completed Successfully!\n";

} catch (Exception $e) {
    echo "❌ Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

