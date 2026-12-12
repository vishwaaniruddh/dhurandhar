<?php
// auth.php - Multi-tenant Authentication with 2FA OTP & Google-grade Login Security
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/ua_parser.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/device_security.php';

header('Content-Type: application/json');

function mask_email($email) {
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) return $email;
    $parts = explode('@', $email);
    $name = $parts[0];
    $domain = $parts[1];
    $len = strlen($name);
    if ($len <= 2) {
        $maskedName = substr($name, 0, 1) . '*';
    } else {
        $maskedName = substr($name, 0, 1) . str_repeat('*', max(1, $len - 2)) . substr($name, -1);
    }
    return $maskedName . '@' . $domain;
}

function send_otp_email($pdo, $tenantId, $email, $firstName, $otpCode) {
    try {
        require_once __DIR__ . '/mailer.php';
        $mail = getMailer($pdo, $tenantId);
        $mail->addAddress($email, $firstName);
        $mail->Subject = "Your Verification Code: {$otpCode}";
        $mail->isHTML(true);

        $mail->Body = "
        <div style='font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,sans-serif;max-width:540px;margin:0 auto;padding:32px 24px;border:1px solid #e4e4e7;border-radius:12px;background:#ffffff;'>
            <div style='display:flex;align-items:center;gap:8px;margin-bottom:24px;'>
                <div style='background:#18181b;color:#ffffff;width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:14px;line-height:32px;text-align:center;'>SAR</div>
                <span style='font-size:16px;font-weight:700;color:#18181b;margin-left:8px;'>Security Verification</span>
            </div>
            
            <p style='font-size:14px;color:#3f3f46;line-height:1.6;margin-bottom:20px;'>
                Hello <strong>{$firstName}</strong>,<br>
                A sign-in attempt to your account requires two-step verification. Use the single-use code below to complete your login:
            </p>

            <div style='background:#f4f4f5;border:1px solid #e4e4e7;border-radius:10px;padding:20px;text-align:center;margin-bottom:24px;'>
                <div style='font-size:11px;font-weight:600;letter-spacing:0.08em;color:#71717a;text-transform:uppercase;margin-bottom:8px;'>Verification Code</div>
                <div style='font-size:32px;font-weight:800;letter-spacing:0.25em;color:#09090b;font-family:monospace;'>{$otpCode}</div>
                <div style='font-size:11px;color:#a1a1aa;margin-top:8px;'>Expires in 10 minutes • Do not share this code with anyone</div>
            </div>

            <p style='font-size:12px;color:#71717a;line-height:1.5;margin-bottom:0;'>
                If you did not initiate this login request, please change your password immediately or contact your system administrator.
            </p>
        </div>";

        $mail->send();
        if (function_exists('logEmailAttempt')) {
            logEmailAttempt($pdo, $email, $mail->Subject, 'Success');
        }
        return true;
    } catch (\Exception $e) {
        error_log("Failed to send 2FA OTP email: " . $e->getMessage());
        if (function_exists('logEmailAttempt')) {
            logEmailAttempt($pdo, $email, "Your Verification Code: {$otpCode}", 'Failed', $e->getMessage());
        }
        return false;
    }
}

function send_device_alert_email($pdo, $tenantId, $email, $firstName, $deviceInfo, $clientIp) {
    try {
        $mail = getMailer($pdo, $tenantId);
        $mail->addAddress($email, $firstName);
        $mail->Subject = "Security Alert: New Sign-in Detected";
        $mail->isHTML(true);

        $now = date('Y-m-d H:i:s T');
        $browser = htmlspecialchars($deviceInfo['browser'] ?? 'Unknown Browser');
        $os = htmlspecialchars($deviceInfo['os'] ?? 'Unknown OS');

        $mail->Body = "
        <div style='font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,sans-serif;max-width:540px;margin:0 auto;padding:32px 24px;border:1px solid #e4e4e7;border-radius:12px;background:#ffffff;'>
            <div style='margin-bottom:20px;'>
                <span style='background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:4px 10px;border-radius:9999px;font-size:11px;font-weight:600;'>New Device Sign-in</span>
            </div>
            
            <h3 style='font-size:18px;font-weight:700;color:#09090b;margin-top:0;margin-bottom:12px;'>Was this you?</h3>
            
            <p style='font-size:14px;color:#3f3f46;line-height:1.6;margin-bottom:18px;'>
                Your SAR account was just signed in to from a new device or browser:
            </p>

            <div style='background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;font-size:13px;line-height:1.6;color:#334155;margin-bottom:20px;'>
                <div><strong>Device:</strong> {$browser} on {$os}</div>
                <div><strong>IP Address:</strong> {$clientIp}</div>
                <div><strong>Time:</strong> {$now}</div>
            </div>

            <p style='font-size:13px;color:#64748b;line-height:1.5;'>
                If this was you, you can ignore this email. If you did not sign in, another session may be active. Please sign in and choose <em>Log Out Other Sessions</em> from Settings.
            </p>
        </div>";

        $mail->send();
        return true;
    } catch (\Exception $e) {
        error_log("Failed to send device alert email: " . $e->getMessage());
        return false;
    }
}

$method = $_SERVER['REQUEST_METHOD'];
ensureUserEmployeeSyncSchema($pdo);

switch ($method) {
    case 'POST':
        $data = json_decode(file_get_contents("php://input"), true) ?: $_POST;
        $action = $data['action'] ?? 'login';

        // ─────────────────────────────────────────────────────────────
        // 1. ACTION: RESEND 2FA OTP
        // ─────────────────────────────────────────────────────────────
        if ($action === 'resend_otp') {
            $tempToken = trim($data['temp_token'] ?? '');
            if (!$tempToken) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Temporary verification token required."]);
                exit();
            }

            try {
                $stmt = $pdo->prepare("
                    SELECT o.*, TIMESTAMPDIFF(SECOND, NOW(), o.expires_at) as remaining_seconds, u.email, u.first_name 
                    FROM user_login_otps o 
                    JOIN users u ON o.user_id = u.id 
                    WHERE o.temp_token = ? AND o.is_verified = 0 
                    LIMIT 1
                ");
                $stmt->execute([$tempToken]);
                $otpRow = $stmt->fetch();

                if (!$otpRow) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Verification request expired or invalid. Please sign in again."]);
                    exit();
                }

                $newOtp = str_pad(strval(random_int(100000, 999999)), 6, '0', STR_PAD_LEFT);
                $upd = $pdo->prepare("UPDATE user_login_otps SET otp_code = ?, attempts = 0, expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE) WHERE id = ?");
                $upd->execute([$newOtp, $otpRow['id']]);

                send_otp_email($pdo, $otpRow['tenant_id'], $otpRow['email'], $otpRow['first_name'], $newOtp);

                echo json_encode([
                    "success" => true,
                    "message" => "A new 6-digit verification code has been dispatched to your email."
                ]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
            exit();
        }

        // ─────────────────────────────────────────────────────────────
        // 2. ACTION: VERIFY 2FA OTP & FINALIZE LOGIN
        // ─────────────────────────────────────────────────────────────
        if ($action === 'verify_otp') {
            $tempToken = trim($data['temp_token'] ?? '');
            $otpCode = trim($data['otp_code'] ?? '');

            if (!$tempToken || !$otpCode) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Verification token and 6-digit OTP code are required."]);
                exit();
            }

            try {
                $stmt = $pdo->prepare("
                    SELECT o.*, TIMESTAMPDIFF(SECOND, NOW(), o.expires_at) as remaining_seconds, u.*, t.name as tenant_name, t.currency_name, t.currency_symbol, t.is_deleted as tenant_deleted 
                    FROM user_login_otps o 
                    JOIN users u ON o.user_id = u.id 
                    LEFT JOIN tenants t ON u.tenant_id = t.id 
                    WHERE o.temp_token = ? AND o.is_verified = 0 
                    LIMIT 1
                ");
                $stmt->execute([$tempToken]);
                $row = $stmt->fetch();

                if (!$row) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid or expired verification session. Please sign in again."]);
                    exit();
                }

                if ($row['remaining_seconds'] !== null && intval($row['remaining_seconds']) <= 0) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Verification code has expired. Click 'Resend Code' to request a new one."]);
                    exit();
                }

                if ($row['attempts'] >= 5) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Too many incorrect attempts. Please sign in again."]);
                    exit();
                }

                if ($row['otp_code'] !== $otpCode) {
                    $pdo->prepare("UPDATE user_login_otps SET attempts = attempts + 1 WHERE id = ?")->execute([$row['id']]);
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid verification code. Please check your email and enter the 6-digit code."]);
                    exit();
                }

                // OTP is correct! Mark verified
                $pdo->prepare("UPDATE user_login_otps SET is_verified = 1 WHERE id = ?")->execute([$row['id']]);

                $user = $row;
                if (isset($user['is_active']) && intval($user['is_active']) === 0) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "This account has been deactivated. Please contact your administrator."]);
                    exit();
                }
                $tenantId = !empty($user['tenant_id']) ? intval($user['tenant_id']) : 1;
                $policyTenantId = (($user['role'] ?? '') === 'Superadmin' || empty($user['tenant_id'])) ? 0 : intval($user['tenant_id']);

                $clientIp = get_client_ip();
                $deviceMeta = extractIncomingDeviceMeta($data);
                $sessionId = bin2hex(random_bytes(16));

                // Strict Hardware Device Lock check & binding for Mobile App
                $devCheck = verifyOrBindMobileDevice($pdo, $user, $deviceMeta, $clientIp, $sessionId, false);
                if (empty($devCheck['allowed'])) {
                    http_response_code(403);
                    echo json_encode([
                        "success" => false,
                        "code" => $devCheck['code'] ?? 'DEVICE_LOCKED',
                        "error_code" => $devCheck['code'] ?? 'DEVICE_LOCKED',
                        "error" => $devCheck['error'] ?? 'Device locked by administrator.',
                        "bound_device" => $devCheck['bound_device'] ?? null,
                        "attempted_device" => $devCheck['attempted_device'] ?? null,
                    ]);
                    exit();
                }

                // Load security policies for this tenant (or Superadmin system policy = 0)
                $polStmt = $pdo->prepare("SELECT * FROM tenant_security_policies WHERE tenant_id = ?");
                $polStmt->execute([$policyTenantId]);
                $policy = $polStmt->fetch();
                $singleSession = $policy ? (intval($policy['single_session_only']) === 1) : true;
                $newDeviceAlert = $policy ? (intval($policy['new_device_alert']) === 1) : true;

                // Strict single session per channel ('mobile' vs 'web'): Terminate prior sessions in same channel
                if ($singleSession) {
                    $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE user_id = ? AND status = 'active' AND COALESCE(client_type, 'web') = ?")
                        ->execute([$user['user_id'], $deviceMeta['client_type']]);
                }

                // Create JWT Payload
                $payload = [
                    'user_id' => $user['user_id'],
                    'tenant_id' => $user['tenant_id'],
                    'role' => $user['role']
                ];
                $token = jwt_encode($payload);

                // Record current login activity
                $parsedUA = parse_user_agent();
                $location = ($clientIp === '127.0.0.1' || $clientIp === '::1') ? 'Local Network / Host' : 'Remote Client';

                // Check if this device is new for this user
                $knownCheck = $pdo->prepare("SELECT COUNT(*) FROM login_activities WHERE user_id = ? AND browser = ? AND os = ?");
                $knownCheck->execute([$user['user_id'], $parsedUA['browser'], $parsedUA['os']]);
                $isNewDevice = ((int)$knownCheck->fetchColumn() === 0);

                $actStmt = $pdo->prepare("
                    INSERT INTO login_activities (user_id, tenant_id, session_id, ip_address, user_agent, browser, os, device_type, device_id, device_name, client_type, location, status, login_time, last_active_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW(), NOW())
                ");
                $actStmt->execute([
                    $user['user_id'],
                    $user['tenant_id'],
                    $sessionId,
                    $clientIp,
                    $_SERVER['HTTP_USER_AGENT'] ?? '',
                    $parsedUA['browser'],
                    $parsedUA['os'],
                    $deviceMeta['client_type'] === 'mobile' ? 'Mobile' : $parsedUA['device_type'],
                    $deviceMeta['device_id'] ?: null,
                    $deviceMeta['device_name'] ?: null,
                    $deviceMeta['client_type'],
                    $location
                ]);

                if ($newDeviceAlert && $isNewDevice) {
                    send_device_alert_email($pdo, $tenantId, $user['email'], $user['first_name'], $parsedUA, $clientIp);
                }

                // Clean sensitive fields
                unset($user['password'], $user['otp_code'], $user['temp_token']);

                echo json_encode([
                    "success" => true,
                    "message" => "Two-step verification successful. Welcome back!",
                    "token" => $token,
                    "session_id" => $sessionId,
                    "device" => $devCheck,
                    "user" => $user
                ]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
            exit();
        }

        // ─────────────────────────────────────────────────────────────
        // 3. ACTION: PRIMARY USER LOGIN (EMAIL & PASSWORD)
        // ─────────────────────────────────────────────────────────────
        $email = isset($data['email']) ? trim($data['email']) : '';
        $password = isset($data['password']) ? $data['password'] : '';

        if (empty($email) || empty($password)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Email and Password are required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("SELECT u.*, t.name as tenant_name, t.currency_name, t.currency_symbol, t.is_deleted as tenant_deleted FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.email = ? LIMIT 1");
            $stmt->execute([$email]);
            $user = $stmt->fetch();

            if (!$user) {
                http_response_code(401);
                echo json_encode(["success" => false, "error" => "Invalid email or password."]);
                exit();
            }

            // Check Account Lockout
            if (!empty($user['locked_until']) && strtotime($user['locked_until']) > time()) {
                $remMins = ceil((strtotime($user['locked_until']) - time()) / 60);
                http_response_code(429);
                echo json_encode([
                    "success" => false, 
                    "error" => "Account temporarily locked due to multiple failed sign-in attempts. Please try again in {$remMins} minute(s)."
                ]);
                exit();
            }

            // Validate Password
            if (!password_verify($password, $user['password'])) {
                // Increment failed attempts
                $failed = intval($user['failed_login_attempts'] ?? 0) + 1;
                $policyTenantId = (($user['role'] ?? '') === 'Superadmin' || empty($user['tenant_id'])) ? 0 : intval($user['tenant_id']);

                $polStmt = $pdo->prepare("SELECT max_failed_attempts, lockout_duration_mins FROM tenant_security_policies WHERE tenant_id = ?");
                $polStmt->execute([$policyTenantId]);
                $pol = $polStmt->fetch();
                $maxAttempts = $pol ? intval($pol['max_failed_attempts'] ?? 5) : 5;
                $lockoutMins = $pol ? intval($pol['lockout_duration_mins'] ?? 15) : 15;

                if ($failed >= $maxAttempts) {
                    $pdo->prepare("UPDATE users SET failed_login_attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?")
                        ->execute([$failed, $lockoutMins, $user['id']]);
                    http_response_code(429);
                    echo json_encode([
                        "success" => false,
                        "error" => "Account locked due to {$failed} consecutive failed attempts. Please wait {$lockoutMins} minutes before trying again."
                    ]);
                } else {
                    $pdo->prepare("UPDATE users SET failed_login_attempts = ? WHERE id = ?")->execute([$failed, $user['id']]);
                    $remaining = $maxAttempts - $failed;
                    http_response_code(401);
                    echo json_encode([
                        "success" => false, 
                        "error" => "Invalid email or password. ({$remaining} attempt" . ($remaining > 1 ? 's' : '') . " remaining before temporary lockout)"
                    ]);
                }
                exit();
            }

            // Reset failed login attempts on valid password
            $pdo->prepare("UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?")->execute([$user['id']]);

            // Check if user account is deactivated (e.g. terminated/disabled)
            if (isset($user['is_active']) && intval($user['is_active']) === 0) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "This account has been deactivated. Please contact your administrator."]);
                exit();
            }

            // Check organization suspension
            if ($user['role'] !== 'Superadmin' && isset($user['tenant_deleted']) && intval($user['tenant_deleted']) === 1) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "This organization workspace has been suspended. Please contact system administrator."]);
                exit();
            }

            $tenantId = !empty($user['tenant_id']) ? intval($user['tenant_id']) : 1;
            $policyTenantId = (($user['role'] ?? '') === 'Superadmin' || empty($user['tenant_id'])) ? 0 : intval($user['tenant_id']);

            $clientIp = get_client_ip();
            $deviceMeta = extractIncomingDeviceMeta($data);

            // Check strict hardware device lock immediately after password verification (even before sending 2FA OTP)
            $preDevCheck = verifyOrBindMobileDevice($pdo, $user, $deviceMeta, $clientIp, null, true);
            if (empty($preDevCheck['allowed'])) {
                http_response_code(403);
                echo json_encode([
                    "success" => false,
                    "code" => $preDevCheck['code'] ?? 'DEVICE_LOCKED',
                    "error_code" => $preDevCheck['code'] ?? 'DEVICE_LOCKED',
                    "error" => $preDevCheck['error'] ?? 'Device locked by administrator.',
                    "bound_device" => $preDevCheck['bound_device'] ?? null,
                    "attempted_device" => $preDevCheck['attempted_device'] ?? null,
                ]);
                exit();
            }

            // Load Tenant Security Policy (or Superadmin system policy = 0)
            $polStmt = $pdo->prepare("SELECT * FROM tenant_security_policies WHERE tenant_id = ?");
            $polStmt->execute([$policyTenantId]);
            $policy = $polStmt->fetch();

            $enforce2fa = $policy ? (intval($policy['enforce_2fa']) === 1) : false;
            $singleSession = $policy ? (intval($policy['single_session_only']) === 1) : true;
            $newDeviceAlert = $policy ? (intval($policy['new_device_alert']) === 1) : true;

            // ─────────────────────────────────────────────────────────
            // 2FA CHALLENGE IF ENFORCED BY ADMIN
            // ─────────────────────────────────────────────────────────
            if ($enforce2fa) {
                $otpCode = str_pad(strval(random_int(100000, 999999)), 6, '0', STR_PAD_LEFT);
                $tempToken = bin2hex(random_bytes(32));

                $insOtp = $pdo->prepare("
                    INSERT INTO user_login_otps (user_id, tenant_id, otp_code, temp_token, is_verified, attempts, expires_at)
                    VALUES (?, ?, ?, ?, 0, 0, DATE_ADD(NOW(), INTERVAL 10 MINUTE))
                ");
                $insOtp->execute([$user['id'], $tenantId, $otpCode, $tempToken]);

                // Dispatch Email OTP
                $mailSent = send_otp_email($pdo, $tenantId, $user['email'], $user['first_name'], $otpCode);

                $clientIp = get_client_ip();
                $isLocal = in_array($clientIp, ['127.0.0.1', '::1', 'localhost']);

                $res = [
                    "success" => true,
                    "requires_2fa" => true,
                    "temp_token" => $tempToken,
                    "email_masked" => mask_email($user['email']),
                    "message" => "Security verification required. A 6-digit code has been sent to your email."
                ];

                if (!$mailSent) {
                    $res['email_warning'] = "Email delivery is taking longer than expected or SMTP is misconfigured. Please check spam or contact system administrator.";
                    if ($isLocal) {
                        $res['dev_otp_hint'] = $otpCode;
                    }
                }

                echo json_encode($res);
                exit();
            }

            // ─────────────────────────────────────────────────────────
            // DIRECT LOGIN (WHEN 2FA IS NOT REQUIRED)
            // ─────────────────────────────────────────────────────────
            $sessionId = bin2hex(random_bytes(16));
            $devCheck = verifyOrBindMobileDevice($pdo, $user, $deviceMeta, $clientIp, $sessionId, false);
            if (empty($devCheck['allowed'])) {
                http_response_code(403);
                echo json_encode([
                    "success" => false,
                    "code" => $devCheck['code'] ?? 'DEVICE_LOCKED',
                    "error_code" => $devCheck['code'] ?? 'DEVICE_LOCKED',
                    "error" => $devCheck['error'] ?? 'Device locked by administrator.',
                    "bound_device" => $devCheck['bound_device'] ?? null,
                    "attempted_device" => $devCheck['attempted_device'] ?? null,
                ]);
                exit();
            }

            if ($singleSession) {
                // Strict Single Active Session per channel ('mobile' vs 'web')
                $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE user_id = ? AND status = 'active' AND COALESCE(client_type, 'web') = ?")
                    ->execute([$user['id'], $deviceMeta['client_type']]);
            }

            $payload = [
                'user_id' => $user['id'],
                'tenant_id' => $user['tenant_id'],
                'role' => $user['role']
            ];
            
            unset($user['password']);
            $token = jwt_encode($payload);

            $parsedUA = parse_user_agent();
            $location = ($clientIp === '127.0.0.1' || $clientIp === '::1') ? 'Local Network / Host' : 'Remote Client';

            // Check if new device
            $knownCheck = $pdo->prepare("SELECT COUNT(*) FROM login_activities WHERE user_id = ? AND browser = ? AND os = ?");
            $knownCheck->execute([$user['id'], $parsedUA['browser'], $parsedUA['os']]);
            $isNewDevice = ((int)$knownCheck->fetchColumn() === 0);

            $actStmt = $pdo->prepare("
                INSERT INTO login_activities (user_id, tenant_id, session_id, ip_address, user_agent, browser, os, device_type, device_id, device_name, client_type, location, status, login_time, last_active_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW(), NOW())
            ");
            $actStmt->execute([
                $user['id'],
                $user['tenant_id'],
                $sessionId,
                $clientIp,
                $_SERVER['HTTP_USER_AGENT'] ?? '',
                $parsedUA['browser'],
                $parsedUA['os'],
                $deviceMeta['client_type'] === 'mobile' ? 'Mobile' : $parsedUA['device_type'],
                $deviceMeta['device_id'] ?: null,
                $deviceMeta['device_name'] ?: null,
                $deviceMeta['client_type'],
                $location
            ]);

            if ($newDeviceAlert && $isNewDevice) {
                send_device_alert_email($pdo, $tenantId, $user['email'], $user['first_name'], $parsedUA, $clientIp);
            }

            echo json_encode([
                "success" => true,
                "message" => "Login successful",
                "token" => $token,
                "session_id" => $sessionId,
                "device" => $devCheck,
                "user" => $user
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'PUT':
        $data = json_decode(file_get_contents("php://input"), true) ?: $_POST;
        $user_id = isset($data['user_id']) ? intval($data['user_id']) : null;

        if ($user_id === null) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "User ID is required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("UPDATE users SET is_first_login = 0 WHERE id = ?");
            $stmt->execute([$user_id]);
            echo json_encode(["success" => true, "message" => "First login flag updated successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
