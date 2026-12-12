<?php
// messaging_setup.php - Create Messaging module tables and seed app
require_once __DIR__ . '/core/db.php';

header('Content-Type: application/json');

try {
    // ============================================
    // MESSAGING MODULE TABLES
    // ============================================

    // WhatsApp Business API configuration per tenant
    $pdo->exec("CREATE TABLE IF NOT EXISTS messaging_whatsapp_config (
        id              INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id       INT NOT NULL,
        business_name   VARCHAR(255) NULL,
        phone_number    VARCHAR(50) NULL,
        waba_id         VARCHAR(255) NULL COMMENT 'WhatsApp Business Account ID',
        phone_number_id VARCHAR(255) NULL,
        access_token    TEXT NULL,
        webhook_verify_token VARCHAR(255) NULL,
        app_secret      VARCHAR(255) NULL,
        is_active       TINYINT DEFAULT 1,
        created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_wa_tenant (tenant_id)
    )");

    // SMS Gateway configuration per tenant
    $pdo->exec("CREATE TABLE IF NOT EXISTS messaging_sms_config (
        id              INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id       INT NOT NULL,
        provider        VARCHAR(100) DEFAULT 'twilio' COMMENT 'twilio, msg91, textlocal, custom',
        api_key         VARCHAR(255) NULL,
        api_secret      VARCHAR(255) NULL,
        sender_id       VARCHAR(50) NULL,
        base_url        VARCHAR(255) NULL COMMENT 'For custom providers',
        is_active       TINYINT DEFAULT 1,
        created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_sms_tenant (tenant_id)
    )");

    // Mail configuration per tenant (separate from system SMTP for marketing/bulk mail)
    $pdo->exec("CREATE TABLE IF NOT EXISTS messaging_mail_config (
        id              INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id       INT NOT NULL,
        smtp_host       VARCHAR(255) NULL,
        smtp_port       INT DEFAULT 465,
        encryption      VARCHAR(10) DEFAULT 'ssl' COMMENT 'none, ssl, tls',
        username        VARCHAR(255) NULL,
        password        VARCHAR(255) NULL,
        from_name       VARCHAR(255) NULL,
        from_email      VARCHAR(255) NULL,
        is_active       TINYINT DEFAULT 1,
        created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mail_tenant (tenant_id)
    )");

    // Reusable message templates per channel per tenant
    $pdo->exec("CREATE TABLE IF NOT EXISTS messaging_templates (
        id              INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id       INT NOT NULL,
        channel         VARCHAR(20) NOT NULL COMMENT 'mail, whatsapp, sms',
        name            VARCHAR(255) NOT NULL,
        subject         VARCHAR(255) NULL COMMENT 'For mail only',
        body            TEXT NOT NULL,
        variables       TEXT NULL COMMENT 'JSON array of variable placeholders',
        is_active       TINYINT DEFAULT 1,
        created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_tpl_tenant_channel (tenant_id, channel)
    )");

    // Audit log of all sent messages
    $pdo->exec("CREATE TABLE IF NOT EXISTS messaging_log (
        id              INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id       INT NOT NULL,
        channel         VARCHAR(20) NOT NULL COMMENT 'mail, whatsapp, sms',
        recipient       VARCHAR(255) NOT NULL,
        subject         VARCHAR(255) NULL,
        body            TEXT NULL,
        template_id     INT NULL,
        status          VARCHAR(50) DEFAULT 'queued' COMMENT 'queued, sent, delivered, failed',
        error_message   TEXT NULL,
        sent_by         INT NULL COMMENT 'user ID who triggered the send',
        sent_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_log_tenant (tenant_id),
        INDEX idx_log_channel (tenant_id, channel)
    )");

    // Seed messaging app into apps catalog
    $pdo->exec("INSERT IGNORE INTO apps (id, name, description, category, weight) VALUES 
    ('messaging', 'Messaging & Outreach Hub', 'Multi-channel communication center for Mail, WhatsApp, and SMS outreach with template management and delivery tracking.', 'Communication', 6)");

    // Provision messaging app for existing tenants
    $pdo->exec("INSERT IGNORE INTO tenant_apps (tenant_id, app_id) VALUES (1, 'messaging'), (2, 'messaging')");

    echo json_encode(["success" => true, "message" => "Messaging module tables created and app seeded successfully."]);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
}
?>
