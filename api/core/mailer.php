<?php
// mailer.php
require_once __DIR__ . '/../vendor/autoload.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

/**
 * Returns a configured PHPMailer instance using tenant-specific or global fallback SMTP settings.
 *
 * @param PDO $pdo The database connection
 * @param int|null $tenant_id The tenant ID. If null, tries to use the current session's tenant.
 * @return PHPMailer
 */
function getMailer($pdo, $tenant_id = null) {
    // SAR Master Default Fallback Credentials
    $sarMasterFallback = [
        'host'       => 'smtp.hostinger.com',
        'port'       => 465,
        'encryption' => 'ssl',
        'username'   => 'aniruddh@sarsspl.com',
        'password'   => 'AVav@@2022',
        'from_name'  => 'SAR Workforce',
        'from_email' => 'aniruddh@sarsspl.com'
    ];

    if ($tenant_id === null && function_exists('getTenantId')) {
        try {
            $tenant_id = getTenantId();
        } catch (\Exception $e) {
            $tenant_id = 1;
        }
    }
    
    // Default to Tenant 1 if still not resolved
    if (!$tenant_id) {
        $tenant_id = 1;
    }

    $config = null;

    try {
        // 1. Try to fetch the tenant's own custom SMTP configuration
        $stmt = $pdo->prepare("SELECT * FROM smtp_settings WHERE tenant_id = ?");
        $stmt->execute([$tenant_id]);
        $tenantConfig = $stmt->fetch();

        if ($tenantConfig && !empty($tenantConfig['host']) && !empty($tenantConfig['username'])) {
            $config = $tenantConfig;
        } else if ($tenant_id != 1) {
            // 2. If tenant hasn't configured theirs, check Tenant 1 (SAR default tenant in DB)
            $stmt->execute([1]);
            $defaultTenantConfig = $stmt->fetch();
            if ($defaultTenantConfig && !empty($defaultTenantConfig['host']) && !empty($defaultTenantConfig['username'])) {
                $config = $defaultTenantConfig;
            }
        }
    } catch (\Exception $e) {
        // If DB query fails, fall back to master credentials
        error_log("Failed querying smtp_settings: " . $e->getMessage());
    }

    // 3. Fallback to SAR Master credentials if no valid configuration in DB
    if (!$config) {
        $config = $sarMasterFallback;
    }

    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->Host       = $config['host'];
    $mail->SMTPAuth   = true;
    $mail->Username   = $config['username'];
    $mail->Password   = $config['password'];
    $mail->Port       = intval($config['port'] ?? 465);
    
    $encryption = strtolower($config['encryption'] ?? 'ssl');
    if ($encryption === 'ssl' || $mail->Port === 465) {
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
    } elseif ($encryption === 'tls' || $mail->Port === 587) {
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    } else {
        $mail->SMTPAutoTLS = false;
        $mail->SMTPSecure = '';
    }

    // SSL options to ensure no certificate handshake issues on local or production environments
    $mail->SMTPOptions = [
        'ssl' => [
            'verify_peer' => false,
            'verify_peer_name' => false,
            'allow_self_signed' => true
        ]
    ];

    $fromEmail = !empty($config['from_email']) ? $config['from_email'] : $config['username'];
    $fromName = !empty($config['from_name']) ? $config['from_name'] : 'SAR Workforce';
    $mail->setFrom($fromEmail, $fromName);

    return $mail;
}

/**
 * Logs an email attempt to the database.
 *
 * @param PDO $pdo The database connection
 * @param string $recipient_email The recipient's email address
 * @param string $subject The subject of the email
 * @param string $status 'Success' or 'Failed'
 * @param string|null $error_message Any error message if it failed
 */
function logEmailAttempt($pdo, $recipient_email, $subject, $status, $error_message = null) {
    try {
        $stmt = $pdo->prepare("INSERT INTO email_logs (recipient_email, subject, status, error_message) VALUES (?, ?, ?, ?)");
        $stmt->execute([$recipient_email, $subject, $status, $error_message]);
    } catch (\PDOException $e) {
        error_log("Failed to log email attempt: " . $e->getMessage());
    }
}
?>
