<?php
// normalize_collations.php - Unify all database tables to utf8mb4_general_ci
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Normalizing all database table collations to utf8mb4_general_ci...\n";

try {
    $tables = $pdo->query("
        SELECT TABLE_NAME 
        FROM information_schema.TABLES 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_COLLATION LIKE '%unicode%'
    ")->fetchAll(PDO::FETCH_COLUMN);

    echo "Found " . count($tables) . " tables with unicode collation to normalize:\n";

    foreach ($tables as $table) {
        $pdo->exec("ALTER TABLE `{$table}` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci");
        echo "  ✓ Converted '{$table}' to utf8mb4_general_ci\n";
    }

    echo "Collation normalization completed successfully.\n";
} catch (Exception $e) {
    echo "Error normalizing collations: " . $e->getMessage() . "\n";
    exit(1);
}

