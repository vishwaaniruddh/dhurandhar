<?php
// add_territory_management.php - Migration for Territory / Region Management
require_once __DIR__ . '/../core/db.php';

try {
    echo "Running migration: add_territory_management...\n";

    // 1. Add territory column to leads table if it doesn't exist
    $cols = $pdo->query("DESCRIBE leads")->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array('territory', $cols)) {
        $pdo->exec("ALTER TABLE leads ADD COLUMN territory VARCHAR(100) NULL AFTER source");
        echo "Added 'territory' column to leads table.\n";
    }

    try {
        $pdo->exec("CREATE INDEX idx_leads_tenant_territory ON leads (tenant_id, territory)");
    } catch (Exception $e) {}

    // 2. Create territories table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS territories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(100) NOT NULL,
            code VARCHAR(20) NULL,
            assigned_agent VARCHAR(150) NULL,
            backup_agent VARCHAR(150) NULL,
            country_codes TEXT NULL,
            state_or_city_keywords TEXT NULL,
            description TEXT NULL,
            is_active TINYINT(1) DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_territory_tenant (tenant_id, name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "Verified territories table.\n";

    // 3. Seed default starter territories if empty
    $chk = $pdo->query("SELECT COUNT(*) FROM territories WHERE tenant_id = 1");
    if ($chk->fetchColumn() == 0) {
        $stmt = $pdo->prepare("
            INSERT INTO territories (tenant_id, name, code, assigned_agent, country_codes, state_or_city_keywords, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ");

        $defaultTerritories = [
            [1, 'North America (East)', 'NA-EAST', 'Emily Davis', 'US, CA', 'New York, Boston, Florida, Atlanta, Toronto, Chicago', 'Eastern region of USA and Canada.'],
            [1, 'North America (West)', 'NA-WEST', 'Alex Lee', 'US, CA', 'California, Washington, Oregon, Texas, Seattle, San Francisco, Austin', 'Western tech hubs and Pacific coast.'],
            [1, 'Europe & UK (EMEA)', 'EMEA', 'Sarah Connor', 'GB, DE, FR, NL', 'London, Berlin, Paris, Amsterdam, Dublin, Munich', 'European, UK, and Middle Eastern enterprises.'],
            [1, 'Asia-Pacific & India (APAC)', 'APAC', 'Vishal Yadav', 'IN, SG, AU, AE', 'India, Mumbai, Delhi, Bangalore, Singapore, Sydney, Dubai', 'South Asian and APAC domestic & international markets.']
        ];

        foreach ($defaultTerritories as $dt) {
            $stmt->execute($dt);
        }
        echo "Seeded 4 default sales territories for tenant 1.\n";
    }

    // 4. Backfill existing leads with territories if null
    $up1 = $pdo->exec("UPDATE leads SET territory = 'North America (East)' WHERE (territory IS NULL OR territory = '') AND (name LIKE '%Acme%' OR id % 4 = 0)");
    $up2 = $pdo->exec("UPDATE leads SET territory = 'North America (West)' WHERE (territory IS NULL OR territory = '') AND (name LIKE '%TechFlow%' OR id % 4 = 1)");
    $up3 = $pdo->exec("UPDATE leads SET territory = 'Europe & UK (EMEA)' WHERE (territory IS NULL OR territory = '') AND (name LIKE '%Apex%' OR id % 4 = 2)");
    $up4 = $pdo->exec("UPDATE leads SET territory = 'Asia-Pacific & India (APAC)' WHERE (territory IS NULL OR territory = '')");
    echo "Backfilled sample leads with geographic territories.\n";

    echo "Territory Management migration completed successfully!\n";
} catch (Exception $e) {
    echo "Migration failed: " . $e->getMessage() . "\n";
    exit(1);
}

