<?php
// Public Self-Serve ERP Free Trial Signup & Pricing Catalog API
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/validation.php';
require_once __DIR__ . '/ua_parser.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/sync_helper.php';
require_once __DIR__ . '/trial_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = trim((string)($_GET['action'] ?? ''));

ensureSaaSTrialSchema($pdo);
ensureUserEmployeeSyncSchema($pdo);

$ALLOWED_PUBLIC_APPS = ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'];

switch ($method) {
    case 'GET':
        $cfg = getSaasTrialConfig($pdo);
        $bundles = getBundlePlans($pdo, true);

        $apps = [];
        try {
            $apps = $pdo->query("SELECT id, name, description, category FROM apps WHERE is_active = 1 ORDER BY weight ASC, name ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {}

        $modulePlans = [];
        try {
            $plStmt = $pdo->query("SELECT id, app_id, plan_name, base_fee, included_users, additional_user_fee, billing_cycle FROM app_subscription_plans WHERE is_active = 1 ORDER BY base_fee ASC, id ASC");
            foreach ($plStmt->fetchAll(PDO::FETCH_ASSOC) as $p) {
                $modulePlans[$p['app_id']][] = [
                    'id' => intval($p['id']),
                    'app_id' => $p['app_id'],
                    'plan_name' => $p['plan_name'],
                    'base_fee' => floatval($p['base_fee']),
                    'included_users' => intval($p['included_users']),
                    'additional_user_fee' => floatval($p['additional_user_fee']),
                    'billing_cycle' => $p['billing_cycle'],
                ];
            }
        } catch (\Throwable $e) {}

        echo json_encode([
            "success" => true,
            "data" => [
                "trial_config" => [
                    "self_serve_enabled" => $cfg['self_serve_enabled'],
                    "public_trial_visible" => $cfg['public_trial_visible'],
                    "public_pricing_visible" => $cfg['public_pricing_visible'],
                    "default_trial_days" => $cfg['default_trial_days'],
                    "default_trial_user_limit" => $cfg['default_trial_user_limit'],
                    "default_trial_apps" => $cfg['default_trial_apps'],
                    "require_email_otp" => $cfg['require_email_otp'],
                    "promo_badge_text" => $cfg['promo_badge_text'],
                    "default_apk_url" => $cfg['default_apk_url'],
                    "support_email" => $cfg['support_email'],
                    "support_whatsapp" => $cfg['support_whatsapp'],
                ],
                "apps" => $apps,
                "bundle_plans" => $bundles,
                "module_plans" => $modulePlans,
            ],
        ]);
        break;

    case 'POST':
        $cfg = getSaasTrialConfig($pdo);
        if (!$cfg['self_serve_enabled'] || !$cfg['public_trial_visible']) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Public free trial signups are currently restricted. Please contact sales or your workspace administrator."]);
            exit();
        }

        $input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $clientIp = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';

        // 1. Optional Email OTP Verification Step
        if ($action === 'send_otp') {
            $email = strtolower(trim((string)($input['email'] ?? '')));
            $firstName = trim((string)($input['first_name'] ?? 'There'));
            if (!isValidEmail($email)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Please enter a valid work email address."]);
                exit();
            }

            $dupStmt = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1");
            $dupStmt->execute([$email]);
            if ($dupStmt->fetch()) {
                http_response_code(409);
                echo json_encode(["success" => false, "error" => "An account with this email already exists. Please sign in instead."]);
                exit();
            }

            $rateStmt = $pdo->prepare("SELECT COUNT(*) FROM saas_signup_otps WHERE (email = ? OR ip_address = ?) AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)");
            $rateStmt->execute([$email, $clientIp]);
            if (intval($rateStmt->fetchColumn()) >= 6) {
                http_response_code(429);
                echo json_encode(["success" => false, "error" => "Too many verification attempts. Please wait a bit before trying again."]);
                exit();
            }

            $otp = str_pad((string)random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
            $pdo->prepare("INSERT INTO saas_signup_otps (email, otp_code, ip_address, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))")
                ->execute([$email, $otp, $clientIp]);

            $sent = false;
            try {
                $mail = getMailer($pdo, null);
                $mail->addAddress($email, $firstName);
                $mail->isHTML(true);
                $mail->Subject = "Your Free Trial Verification Code: {$otp}";
                $mail->Body = "<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:12px;'>
                    <h2 style='margin:0 0 12px;color:#09090b;'>Verify Your Work Email</h2>
                    <p style='color:#52525b;font-size:14px;'>Use this 6-digit code to activate your {$cfg['default_trial_days']}-day free ERP workspace:</p>
                    <div style='background:#f4f4f5;padding:18px;border-radius:8px;text-align:center;font-size:30px;font-weight:800;letter-spacing:6px;margin:16px 0;'>{$otp}</div>
                    <p style='color:#71717a;font-size:12px;'>Expires in 15 minutes.</p>
                </div>";
                $mail->send();
                $sent = true;
            } catch (\Throwable $e) {}

            echo json_encode([
                "success" => true,
                "message" => $sent ? "Verification code sent to {$email}." : "Verification code generated. Check email or contact support if SMTP is inactive.",
                "email_sent" => $sent,
            ]);
            exit();
        }

        // 2. Provision New Trial Organization + Tenant Admin User
        $companyName = trim((string)($input['company_name'] ?? $input['tenant_name'] ?? ''));
        $fullName = trim((string)($input['full_name'] ?? ''));
        $firstName = trim((string)($input['first_name'] ?? ''));
        $lastName = trim((string)($input['last_name'] ?? ''));
        if ($firstName === '' && $fullName !== '') {
            $parts = preg_split('/\s+/', $fullName, 2);
            $firstName = $parts[0] ?? '';
            $lastName = $parts[1] ?? '';
        }
        $email = strtolower(trim((string)($input['email'] ?? '')));
        $password = (string)($input['password'] ?? '');
        $phone = trim((string)($input['phone'] ?? $input['contact'] ?? ''));
        $currencyChoice = strtoupper(trim((string)($input['currency'] ?? 'INR')));
        $currencyName = ($currencyChoice === 'USD') ? 'US Dollar' : 'Indian Rupee';
        $currencySymbol = ($currencyChoice === 'USD') ? '$' : '₹';
        $companySize = trim((string)($input['company_size'] ?? ''));
        $industry = trim((string)($input['industry'] ?? ''));
        $loadSampleData = array_key_exists('load_sample_data', $input) ? !empty($input['load_sample_data']) : !empty($cfg['auto_seed_starter_data']);
        $otpInput = trim((string)($input['otp_code'] ?? ''));

        $utmSource = mb_substr(trim((string)($input['utm_source'] ?? '')), 0, 80);
        $utmMedium = mb_substr(trim((string)($input['utm_medium'] ?? '')), 0, 80);
        $utmCampaign = mb_substr(trim((string)($input['utm_campaign'] ?? '')), 0, 80);

        if ($companyName === '' || $firstName === '' || $email === '' || $password === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Company name, your name, work email, and password are required."]);
            exit();
        }
        if (!isValidEmail($email)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Please enter a valid email address."]);
            exit();
        }
        if (strlen($password) < 6) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Password must be at least 6 characters long."]);
            exit();
        }
        if ($phone !== '' && !isValidPhone($phone)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Please enter a valid phone number (7-15 digits)."]);
            exit();
        }

        // Rate limit per IP on non-local environments
        if (!in_array($clientIp, ['127.0.0.1', '::1'], true)) {
            $ipChk = $pdo->prepare("SELECT COUNT(*) FROM tenants WHERE signup_source = 'self_serve' AND created_at > DATE_SUB(NOW(), INTERVAL 24 HOUR) AND utm_campaign = ?");
            // Light guard using OTP table or recent users
            $recentIpUsers = $pdo->prepare("SELECT COUNT(*) FROM login_activities WHERE ip_address = ? AND login_time > DATE_SUB(NOW(), INTERVAL 24 HOUR) AND device_name = 'Trial Signup'");
            $recentIpUsers->execute([$clientIp]);
            if (intval($recentIpUsers->fetchColumn()) >= 12) {
                http_response_code(429);
                echo json_encode(["success" => false, "error" => "Daily signup limit reached from this network. Please contact support."]);
                exit();
            }
        }

        if (!empty($cfg['require_email_otp'])) {
            if ($otpInput === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "code" => "OTP_REQUIRED", "error" => "Email verification code is required."]);
                exit();
            }
            $otpStmt = $pdo->prepare("SELECT id FROM saas_signup_otps WHERE email = ? AND otp_code = ? AND expires_at >= NOW() AND verified_at IS NULL ORDER BY id DESC LIMIT 1");
            $otpStmt->execute([$email, $otpInput]);
            $otpRow = $otpStmt->fetch(PDO::FETCH_ASSOC);
            if (!$otpRow) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid or expired verification code."]);
                exit();
            }
            $pdo->prepare("UPDATE saas_signup_otps SET verified_at = NOW() WHERE id = ?")->execute([$otpRow['id']]);
        }

        $dupUser = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1");
        $dupUser->execute([$email]);
        if ($dupUser->fetch()) {
            http_response_code(409);
            echo json_encode(["success" => false, "error" => "This email is already registered. Please sign in or reset your password."]);
            exit();
        }

        $requestedApps = isset($input['apps']) && is_array($input['apps']) ? $input['apps'] : $cfg['default_trial_apps'];
        $selectedApps = array_values(array_unique(array_filter(array_map(function ($a) use ($ALLOWED_PUBLIC_APPS) {
            $id = strtolower(trim((string)(is_array($a) ? ($a['app_id'] ?? '') : $a)));
            return in_array($id, $ALLOWED_PUBLIC_APPS, true) ? $id : null;
        }, $requestedApps))));
        if (empty($selectedApps)) {
            $selectedApps = $cfg['default_trial_apps'];
        }

        $trialDays = max(1, intval($cfg['default_trial_days'] ?? 14));
        $trialUserLimit = max(1, intval($cfg['default_trial_user_limit'] ?? 5));
        $trialStartDate = date('Y-m-d H:i:s');
        $trialEndDate = date('Y-m-d H:i:s', strtotime("+{$trialDays} days"));
        $initialStepsJson = json_encode([
            'office_added' => false,
            'team_added' => false,
            'module_explored' => false,
            'completed' => false,
        ]);

        try {
            $pdo->beginTransaction();

            // 1. Insert Tenant with exact trial columns
            $tStmt = $pdo->prepare("
                INSERT INTO tenants
                    (name, currency_name, currency_symbol, is_deleted,
                     trial_start_date, trial_end_date, trial_onboard, trial_onboard_steps,
                     subscription_status, plan_tier, trial_user_limit, signup_source, billing_cycle,
                     company_size, industry, utm_source, utm_medium, utm_campaign)
                VALUES (?, ?, ?, 0, ?, ?, 0, ?, 'trialing', 'trial', ?, 'self_serve', 'Monthly', ?, ?, ?, ?, ?)
            ");
            $tStmt->execute([
                $companyName,
                $currencyName,
                $currencySymbol,
                $trialStartDate,
                $trialEndDate,
                $initialStepsJson,
                $trialUserLimit,
                $companySize ?: null,
                $industry ?: null,
                $utmSource ?: null,
                $utmMedium ?: null,
                $utmCampaign ?: null,
            ]);
            $tenantId = intval($pdo->lastInsertId());

            // 2. Insert Tenant Admin User (STRICTLY role = 'Admin', NEVER 'Superadmin')
            $hashedPassword = password_hash($password, PASSWORD_BCRYPT);
            $uStmt = $pdo->prepare("
                INSERT INTO users
                    (first_name, last_name, email, contact, gender, password, role, tenant_id, is_first_login, is_active)
                VALUES (?, ?, ?, ?, 'Other', ?, 'Admin', ?, 1, 1)
            ");
            $uStmt->execute([$firstName, $lastName ?: 'Admin', $email, $phone, $hashedPassword, $tenantId]);
            $adminUserId = intval($pdo->lastInsertId());

            // 3. Provision Selected Apps as Trial + User Apps
            $taStmt = $pdo->prepare("INSERT INTO tenant_apps (tenant_id, app_id, plan_id, status, billing_start_date) VALUES (?, ?, NULL, 'Trial', CURRENT_DATE)");
            $uaStmt = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
            foreach ($selectedApps as $aid) {
                $taStmt->execute([$tenantId, $aid]);
                $uaStmt->execute([$adminUserId, $aid, $tenantId]);
            }

            $pdo->commit();

            // 4. Seed starter master data & sync Admin to HRMS
            if (!empty($cfg['auto_seed_starter_data'])) {
                seedTrialTenantStarterData($pdo, $tenantId, $adminUserId, $firstName, $lastName ?: 'Admin', $email, $phone, $selectedApps, $loadSampleData);
            }

            // 5. Issue active session + JWT so trial user enters workspace immediately
            $sessionId = bin2hex(random_bytes(16));
            $parsedUA = parse_user_agent();
            try {
                $pdo->prepare("
                    INSERT INTO login_activities
                        (user_id, tenant_id, session_id, ip_address, user_agent, browser, os, device_type, device_name, client_type, location, status, login_time, last_active_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Trial Signup', 'web', 'Self-Serve Signup', 'active', NOW(), NOW())
                ")->execute([
                    $adminUserId,
                    $tenantId,
                    $sessionId,
                    $clientIp,
                    $_SERVER['HTTP_USER_AGENT'] ?? '',
                    $parsedUA['browser'],
                    $parsedUA['os'],
                    $parsedUA['device_type'],
                ]);
            } catch (\Throwable $e) {}

            $token = jwt_encode([
                'user_id' => $adminUserId,
                'tenant_id' => $tenantId,
                'role' => 'Admin',
            ]);

            // 6. Send Welcome Email (non-blocking)
            $emailSent = false;
            try {
                $mail = getMailer($pdo, null);
                $mail->addAddress($email, trim("$firstName $lastName"));
                $mail->isHTML(true);
                $mail->Subject = "Welcome to SAR Workforce — Your {$trialDays}-Day Free Trial is Live!";
                $apkLink = htmlspecialchars($cfg['default_apk_url'] ?: 'https://workforce.sarsspl.com/api/uploads/releases/dhurandhar.apk');
                $mail->Body = "<div style='font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;border:1px solid #e4e4e7;border-radius:12px;'>
                    <h2 style='margin:0 0 8px;color:#09090b;'>Welcome aboard, " . htmlspecialchars($firstName) . "!</h2>
                    <p style='color:#52525b;font-size:14px;'>Your organization workspace <strong>" . htmlspecialchars($companyName) . "</strong> is active with a <strong>{$trialDays}-day full-access free trial</strong> until <strong>" . date('d M Y', strtotime($trialEndDate)) . "</strong>.</p>
                    <p style='color:#52525b;font-size:13px;'>Android Field App APK: <a href='{$apkLink}'>Download APK</a></p>
                </div>";
                $mail->send();
                $emailSent = true;
            } catch (\Throwable $e) {}

            $trialState = evaluateTenantTrialState($pdo, $tenantId);

            echo json_encode([
                "success" => true,
                "message" => "Free trial workspace created successfully!",
                "token" => $token,
                "session_id" => $sessionId,
                "tenant_id" => $tenantId,
                "email_sent" => $emailSent,
                "tenant_trial" => $trialState,
            ]);
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Could not provision workspace: " . $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
?>
