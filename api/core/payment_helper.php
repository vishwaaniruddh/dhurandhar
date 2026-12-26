<?php
// SaaS Razorpay Payment Gateway & Subscription Activation Helper

require_once __DIR__ . '/trial_helper.php';

if (!function_exists('ensureSaaSPaymentSchema')) {
    function ensureSaaSPaymentSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        ensureSaaSTrialSchema($pdo);

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS saas_payment_gateways (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    provider VARCHAR(32) NOT NULL UNIQUE,
                    is_enabled TINYINT(1) NOT NULL DEFAULT 0,
                    mode VARCHAR(16) NOT NULL DEFAULT 'test',
                    key_id VARCHAR(120) NULL DEFAULT NULL,
                    key_secret VARCHAR(180) NULL DEFAULT NULL,
                    webhook_secret VARCHAR(180) NULL DEFAULT NULL,
                    business_name VARCHAR(120) NULL DEFAULT 'SAR Workforce ERP',
                    theme_color VARCHAR(16) NULL DEFAULT '#2563EB',
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            $cnt = intval($pdo->query("SELECT COUNT(*) FROM saas_payment_gateways WHERE provider = 'razorpay'")->fetchColumn());
            if ($cnt === 0) {
                $pdo->prepare("
                    INSERT INTO saas_payment_gateways (provider, is_enabled, mode, business_name, theme_color)
                    VALUES ('razorpay', 0, 'test', 'SAR Workforce ERP', '#2563EB')
                ")->execute();
            }

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS saas_payment_orders (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    user_id INT NULL DEFAULT NULL,
                    gateway VARCHAR(32) NOT NULL DEFAULT 'razorpay',
                    gateway_order_id VARCHAR(100) NOT NULL UNIQUE,
                    gateway_payment_id VARCHAR(100) NULL DEFAULT NULL,
                    gateway_signature VARCHAR(255) NULL DEFAULT NULL,
                    payment_type VARCHAR(32) NOT NULL DEFAULT 'bundle',
                    plan_tier VARCHAR(40) NOT NULL DEFAULT 'growth',
                    billing_cycle VARCHAR(16) NOT NULL DEFAULT 'Monthly',
                    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
                    amount_minor BIGINT NOT NULL DEFAULT 0,
                    amount_display DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    seat_count INT NOT NULL DEFAULT 5,
                    status VARCHAR(32) NOT NULL DEFAULT 'created',
                    receipt VARCHAR(80) NULL DEFAULT NULL,
                    notes_json TEXT NULL,
                    paid_at DATETIME NULL DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_spo_tenant (tenant_id),
                    INDEX idx_spo_status (status),
                    INDEX idx_spo_payment (gateway_payment_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) {
            error_log('ensureSaaSPaymentSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getRazorpayConfig')) {
    function getRazorpayConfig($pdo, $includeSecrets = false) {
        ensureSaaSPaymentSchema($pdo);
        $stmt = $pdo->query("SELECT * FROM saas_payment_gateways WHERE provider = 'razorpay' LIMIT 1");
        $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : null;
        if (!$row) {
            $row = [
                'provider' => 'razorpay',
                'is_enabled' => 0,
                'mode' => 'test',
                'key_id' => '',
                'key_secret' => '',
                'webhook_secret' => '',
                'business_name' => 'SAR Workforce ERP',
                'theme_color' => '#2563EB',
            ];
        }

        $keySecret = (string)($row['key_secret'] ?? '');
        $whSecret = (string)($row['webhook_secret'] ?? '');

        $out = [
            'provider' => 'razorpay',
            'is_enabled' => intval($row['is_enabled'] ?? 0) === 1,
            'mode' => strtolower((string)($row['mode'] ?? 'test')) === 'live' ? 'live' : 'test',
            'key_id' => (string)($row['key_id'] ?? ''),
            'business_name' => (string)($row['business_name'] ?? 'SAR Workforce ERP'),
            'theme_color' => (string)($row['theme_color'] ?? '#2563EB'),
            'has_key_secret' => $keySecret !== '',
            'masked_key_secret' => $keySecret !== '' ? ('••••••••' . substr($keySecret, -4)) : '',
            'has_webhook_secret' => $whSecret !== '',
            'masked_webhook_secret' => $whSecret !== '' ? ('••••••••' . substr($whSecret, -4)) : '',
            'updated_at' => $row['updated_at'] ?? null,
        ];

        if ($includeSecrets) {
            $out['key_secret'] = $keySecret;
            $out['webhook_secret'] = $whSecret;
        }
        return $out;
    }
}

if (!function_exists('razorpayApiRequest')) {
    function razorpayApiRequest($method, $path, $keyId, $keySecret, $payload = null) {
        if (!function_exists('curl_init')) {
            return ['ok' => false, 'http_code' => 500, 'error' => 'PHP cURL extension is not enabled on server.'];
        }
        $url = 'https://api.razorpay.com/v1' . $path;
        $ch = curl_init($url);
        $opts = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_USERPWD => $keyId . ':' . $keySecret,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        ];
        $upper = strtoupper($method);
        if ($upper === 'POST') {
            $opts[CURLOPT_POST] = true;
            $opts[CURLOPT_POSTFIELDS] = json_encode($payload ?: new \stdClass());
        } elseif ($upper !== 'GET') {
            $opts[CURLOPT_CUSTOMREQUEST] = $upper;
            if ($payload !== null) {
                $opts[CURLOPT_POSTFIELDS] = json_encode($payload);
            }
        }

        curl_setopt_array($ch, $opts);
        $body = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = intval(curl_getinfo($ch, CURLINFO_HTTP_CODE));
        curl_close($ch);

        if ($body === false) {
            return ['ok' => false, 'http_code' => 0, 'error' => $curlErr ?: 'Unable to connect to Razorpay API.'];
        }

        $decoded = json_decode($body, true);
        if ($httpCode >= 200 && $httpCode < 300) {
            return ['ok' => true, 'http_code' => $httpCode, 'data' => $decoded];
        }

        $errMsg = $decoded['error']['description'] ?? $decoded['error']['code'] ?? "Razorpay HTTP $httpCode";
        return ['ok' => false, 'http_code' => $httpCode, 'error' => $errMsg, 'raw' => $decoded];
    }
}

if (!function_exists('activateTenantSubscriptionFromOrder')) {
    function activateTenantSubscriptionFromOrder($pdo, $order, $paymentId = null, $signature = null) {
        if (!$order) return false;
        ensureSaaSPaymentSchema($pdo);

        $orderId = intval($order['id']);
        $tenantId = intval($order['tenant_id']);
        $tierKey = trim((string)($order['plan_tier'] ?? 'growth'));
        $cycle = (string)($order['billing_cycle'] ?? 'Monthly') === 'Yearly' ? 'Yearly' : 'Monthly';
        $currency = strtoupper((string)($order['currency'] ?? 'INR')) === 'USD' ? 'USD' : 'INR';

        $alreadyPaid = strtolower((string)($order['status'] ?? '')) === 'paid';

        $pdo->prepare("
            UPDATE saas_payment_orders
            SET status = 'paid',
                gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
                gateway_signature = COALESCE(NULLIF(?, ''), gateway_signature),
                paid_at = COALESCE(paid_at, NOW())
            WHERE id = ?
        ")->execute([(string)$paymentId, (string)$signature, $orderId]);

        if ($alreadyPaid) {
            return true;
        }

        $bundleStmt = $pdo->prepare("SELECT * FROM saas_bundle_plans WHERE tier_key = ? LIMIT 1");
        $bundleStmt->execute([$tierKey]);
        $bundle = $bundleStmt->fetch(PDO::FETCH_ASSOC);

        $includedUsers = $bundle ? max(1, intval($bundle['included_users'])) : max(5, intval($order['seat_count'] ?? 5));
        $includedAppsRaw = $bundle ? (string)($bundle['included_apps'] ?? '') : 'crm,hrms,inventory,accounting,servicedesk';
        $apps = array_values(array_filter(array_map('trim', explode(',', $includedAppsRaw))));
        if (empty($apps)) {
            $apps = ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'];
        }

        $currName = $currency === 'USD' ? 'US Dollar' : 'Indian Rupee';
        $currSym = $currency === 'USD' ? '$' : '₹';

        $pdo->prepare("
            UPDATE tenants
            SET subscription_status = 'active',
                plan_tier = ?,
                billing_cycle = ?,
                trial_user_limit = ?,
                trial_onboard = 1,
                trial_onboarded_at = COALESCE(trial_onboarded_at, NOW()),
                is_deleted = 0,
                currency_name = COALESCE(NULLIF(currency_name, ''), ?),
                currency_symbol = COALESCE(NULLIF(currency_symbol, ''), ?)
            WHERE id = ?
        ")->execute([$tierKey, $cycle, $includedUsers, $currName, $currSym, $tenantId]);

        $days = ($cycle === 'Yearly') ? 365 : 30;
        $endDate = date('Y-m-d', strtotime("+{$days} days"));
        $chkApp = $pdo->prepare("SELECT id FROM tenant_apps WHERE tenant_id = ? AND app_id = ? LIMIT 1");
        $updApp = $pdo->prepare("UPDATE tenant_apps SET status = 'Active', billing_start_date = CURRENT_DATE, billing_end_date = ? WHERE id = ?");
        $insApp = $pdo->prepare("INSERT INTO tenant_apps (tenant_id, app_id, status, billing_start_date, billing_end_date) VALUES (?, ?, 'Active', CURRENT_DATE, ?)");

        foreach ($apps as $appId) {
            $chkApp->execute([$tenantId, $appId]);
            $existingId = $chkApp->fetchColumn();
            if ($existingId) {
                $updApp->execute([$endDate, $existingId]);
            } else {
                $insApp->execute([$tenantId, $appId, $endDate]);
            }
        }

        return true;
    }
}
?>
