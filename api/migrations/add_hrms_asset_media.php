<?php
require_once __DIR__ . '/../core/db.php';

try {
    $sql = "CREATE TABLE IF NOT EXISTS hrms_asset_media (
        id INT AUTO_INCREMENT PRIMARY KEY,
        asset_id INT NOT NULL,
        assignment_id INT NULL,
        media_stage ENUM('Assignment', 'Return', 'General') NOT NULL DEFAULT 'Assignment',
        file_name VARCHAR(255) NOT NULL,
        file_path VARCHAR(255) NOT NULL,
        file_type ENUM('image', 'video', 'document') NOT NULL DEFAULT 'image',
        mime_type VARCHAR(100) NULL,
        file_size INT NULL,
        caption VARCHAR(255) NULL,
        uploaded_by INT NULL,
        tenant_id INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_asset_id (asset_id),
        INDEX idx_assignment_id (assignment_id),
        INDEX idx_tenant (tenant_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;";

    $pdo->exec($sql);
    echo "SUCCESS: hrms_asset_media table verified/created.\n";
} catch (Exception $e) {
    echo "ERROR: " . $e->getMessage() . "\n";
}
