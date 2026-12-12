<?php
require_once __DIR__ . '/../core/db.php';

try {
    // 1. Table for tenant security policies
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS tenant_security_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL UNIQUE,
            enforce_2fa TINYINT DEFAULT 0,
            single_session_only TINYINT DEFAULT 1,
            new_device_alert TINYINT DEFAULT 1,
            max_failed_attempts INT DEFAULT 5,
            lockout_duration_mins INT DEFAULT 15,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tenant (tenant_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    // 2. Table for 2FA Email Login OTPs
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS user_login_otps (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            tenant_id INT NULL,
            otp_code VARCHAR(6) NOT NULL,
            temp_token VARCHAR(64) NOT NULL UNIQUE,
            is_verified TINYINT DEFAULT 0,
            attempts INT DEFAULT 0,
            expires_at DATETIME NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_temp_token (temp_token),
            INDEX idx_user (user_id),
            INDEX idx_expires (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    ");

    // 3. Add failed login attempts and lockout columns to users table if they don't exist
    $pdo->exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT DEFAULT 0;");
    $pdo->exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until DATETIME NULL;");

    // 4. Seed default policies for existing tenants (single_session_only = 1, new_device_alert = 1)
    $pdo->exec("
        INSERT IGNORE INTO tenant_security_policies (tenant_id, enforce_2fa, single_session_only, new_device_alert, max_failed_attempts, lockout_duration_mins)
        SELECT id, 0, 1, 1, 5, 15 FROM tenants;
    ");

    echo "Security policies and OTP tables created successfully.\n";
} catch (PDOException $e) {
    echo "Error: " . $e->getMessage() . "\n";
    exit(1);
}

