<?php
// add_lead_visit_evidence.php - Migration to add visit & location evidence fields to leads table
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Add Lead Visit & Location Evidence Columns...\n";

try {
    $columns = [
        "visited_client_place" => "TINYINT(1) DEFAULT 0",
        "visit_address" => "VARCHAR(255) NULL",
        "visit_latitude" => "DECIMAL(10, 8) NULL",
        "visit_longitude" => "DECIMAL(11, 8) NULL",
        "visit_location_name" => "VARCHAR(255) NULL",
        "visit_timestamp" => "DATETIME NULL",
        "visit_person_met" => "VARCHAR(150) NULL",
        "visit_notes" => "TEXT NULL"
    ];

    // Check existing columns
    $existing = [];
    $stmt = $pdo->query("DESCRIBE leads");
    while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
        $existing[] = strtolower($row['Field']);
    }

    foreach ($columns as $col => $typeDef) {
        if (!in_array(strtolower($col), $existing)) {
            $pdo->exec("ALTER TABLE leads ADD COLUMN `$col` $typeDef");
            echo "✓ Added column '$col' to leads table.\n";
        } else {
            echo "• Column '$col' already exists.\n";
        }
    }

    echo "🎉 Visit Evidence Migration completed successfully!\n";
} catch (Exception $e) {
    echo "❌ Migration error: " . $e->getMessage() . "\n";
    exit(1);
}
