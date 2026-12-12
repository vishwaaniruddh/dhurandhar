<?php
require_once __DIR__ . '/../core/db.php';

try {
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS login_activities (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            tenant_id INT NULL,
            session_id VARCHAR(64) NULL,
            ip_address VARCHAR(45) NOT NULL,
            user_agent TEXT NULL,
            browser VARCHAR(100) NULL,
            os VARCHAR(100) NULL,
            device_type VARCHAR(50) DEFAULT 'Desktop',
            location VARCHAR(255) DEFAULT 'Local Network',
            status ENUM('active', 'logged_out', 'revoked') DEFAULT 'active',
            login_time DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_user (user_id),
            INDEX idx_tenant (tenant_id),
            INDEX idx_session (session_id),
            INDEX idx_login_time (login_time)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    echo "Table login_activities created or verified successfully.\n";
} catch (PDOException $e) {
    echo "Error: " . $e->getMessage() . "\n";
    exit(1);
}

