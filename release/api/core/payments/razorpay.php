<?php
// Razorpay Gateway Configuration, Order Creation, Signature Verification & Ledger API

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../auth_middleware.php';
require_once __DIR__ . '/../payment_helper.php';

header('Content-Type: application/json');

$user = requireAuth();
ensureSaaSPaymentSchema($pdo);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = trim((string)($_GET['action'] ?? ''));
$isSuperadmin = ($user['role'] ?? '') === 'Superadmin';
$tenantId = intval($user['tenant_id'] ?? 0);

switch ($method) {
    case 'GET':
        $cfg = getRazorpayConfig($pdo, false);
        $bundles = getBundlePlans($pdo, true);

        // Compute webhook URL cleanly from current request
        $proto = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = $_SERVER['HTTP_HOST'] ?? 'workforce.sarsspl.com';
        $scriptDir = rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'), '/\\');
        $webhookUrl = $proto . '://' . $host . $scriptDir . '/payments/razorpay/webhook';

        if ($isSuperadmin) {
            $ordersStmt = $pdo->query("
                SELECT o.*, t.name AS tenant_name,
                       CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')) AS user_name,
                       u.email AS user_email
                FROM saas_payment_orders o
                LEFT JOIN tenants t ON o.tenant_id = t.id
                LEFT JOIN users u ON o.user_id = u.id
                ORDER BY o.id DESC
                LIMIT 100
            ");
            $orders = $ordersStmt ? $ordersStmt->fetchAll(PDO::FETCH_ASSOC) : [];

            $sumInr = 0;
            $sumUsd = 0;
            $paidCount = 0;
            foreach ($orders as &$o) {
                $o['id'] = intval($o['id']);
                $o['tenant_id'] = intval($o['tenant_id']);
                $o['amount_minor'] = intval($o['amount_minor']);
                $o['amount_display'] = (float)$o['amount_display'];
                if ($o['status'] === 'paid') {
                    $paidCount++;
                    if (strtoupper($o['currency']) === 'USD') $sumUsd += $o['amount_display'];
                    else $sumInr += $o['amount_display'];
                }
            }
            unset($o);

            echo json_encode([
                'success' => true,
                'data' => [
                    'gateway' => $cfg,
                    'webhook_url' => $webhookUrl,
                    'bundle_plans' => $bundles,
                    'orders' => $orders,
                    'summary' => [
                        'paid_count' => $paidCount,
                        'total_inr' => $sumInr,
                        'total_usd' => $sumUsd,
                    ],
                ],
            ]);
            exit();
        }

        // Tenant Admin / Staff view (NO secrets exposed)
        $tOrdersStmt = $pdo->prepare("
            SELECT id, gateway_order_id, gateway_payment_id, plan_tier, billing_cycle, currency,
                   amount_display, seat_count, status, receipt, paid_at, created_at
            FROM saas_payment_orders
            WHERE tenant_id = ?
            ORDER BY id DESC
            LIMIT 30
        ");
        $tOrdersStmt->execute([$tenantId]);
        $tOrders = $tOrdersStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $trialCfg = getSaasTrialConfig($pdo);
        $pricingVisible = !empty($trialCfg['public_pricing_visible']);

        echo json_encode([
            'success' => true,
            'data' => [
                'pricing_visible' => $pricingVisible,
                'gateway' => [
                    'is_enabled' => $pricingVisible && $cfg['is_enabled'] && $cfg['key_id'] !== '' && $cfg['has_key_secret'],
                    'mode' => $cfg['mode'],
                    'key_id' => $pricingVisible ? $cfg['key_id'] : '',
                    'business_name' => $cfg['business_name'],
                    'theme_color' => $cfg['theme_color'],
                ],
                'bundle_plans' => $pricingVisible ? $bundles : [],
                'orders' => $tOrders,
                'trial' => evaluateTenantTrialState($pdo, $tenantId),
            ],
        ]);
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $act = trim((string)($input['action'] ?? $action));

        // 1. SUPERADMIN: SAVE RAZORPAY CONFIG
        if ($act === 'save_config') {
            if (!$isSuperadmin) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only Superadmin can configure payment gateways.']);
                exit();
            }

            $existing = getRazorpayConfig($pdo, true);
            $isEnabled = !empty($input['is_enabled']) ? 1 : 0;
            $mode = strtolower(trim((string)($input['mode'] ?? 'test'))) === 'live' ? 'live' : 'test';
            $keyId = trim((string)($input['key_id'] ?? $existing['key_id']));
            $newKeySecret = trim((string)($input['key_secret'] ?? ''));
            $newWhSecret = trim((string)($input['webhook_secret'] ?? ''));
            $bizName = trim((string)($input['business_name'] ?? 'SAR Workforce ERP')) ?: 'SAR Workforce ERP';
            $themeColor = trim((string)($input['theme_color'] ?? '#2563EB')) ?: '#2563EB';

            $finalSecret = $newKeySecret !== '' ? $newKeySecret : $existing['key_secret'];
            $finalWh = $newWhSecret !== '' ? $newWhSecret : $existing['webhook_secret'];

            if ($isEnabled) {
                if ($keyId === '' || $finalSecret === '') {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'Razorpay Key ID and Key Secret are required when enabling checkout.']);
                    exit();
                }
                if ($mode === 'live' && stripos($keyId, 'rzp_live_') !== 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'Live mode requires a Key ID starting with rzp_live_.']);
                    exit();
                }
                if ($mode === 'test' && stripos($keyId, 'rzp_test_') !== 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'Test mode requires a Key ID starting with rzp_test_.']);
                    exit();
                }
            }

            $pdo->prepare("
                UPDATE saas_payment_gateways
                SET is_enabled = ?,
                    mode = ?,
                    key_id = ?,
                    key_secret = ?,
                    webhook_secret = ?,
                    business_name = ?,
                    theme_color = ?
                WHERE provider = 'razorpay'
            ")->execute([$isEnabled, $mode, $keyId, $finalSecret, $finalWh, $bizName, $themeColor]);

            echo json_encode([
                'success' => true,
                'message' => 'Razorpay configuration saved.',
                'data' => getRazorpayConfig($pdo, false),
            ]);
            exit();
        }

        // 2. SUPERADMIN: TEST RAZORPAY CREDENTIALS
        if ($act === 'test_connection') {
            if (!$isSuperadmin) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Forbidden.']);
                exit();
            }

            $existing = getRazorpayConfig($pdo, true);
            $testKeyId = trim((string)($input['key_id'] ?? $existing['key_id']));
            $testSecret = trim((string)($input['key_secret'] ?? '')) ?: $existing['key_secret'];

            if ($testKeyId === '' || $testSecret === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Enter Key ID and Key Secret first.']);
                exit();
            }

            $resp = razorpayApiRequest('GET', '/orders?count=1', $testKeyId, $testSecret);
            if ($resp['ok']) {
                echo json_encode([
                    'success' => true,
                    'message' => 'Razorpay API authentication verified successfully!',
                ]);
            } else {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'error' => $resp['error'] ?? 'Razorpay API rejected these credentials.',
                ]);
            }
            exit();
        }

        // 3. TENANT / ADMIN: CREATE AUTHORITATIVE RAZORPAY ORDER
        if ($act === 'create_order') {
            if (!in_array($user['role'] ?? '', ['Admin', 'Manager', 'Superadmin'], true)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only workspace Administrators or Managers can initiate subscription payments.']);
                exit();
            }

            $targetTenantId = $isSuperadmin && !empty($input['tenant_id']) ? intval($input['tenant_id']) : $tenantId;
            if ($targetTenantId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Valid tenant workspace required.']);
                exit();
            }

            $cfg = getRazorpayConfig($pdo, true);
            if (!$cfg['is_enabled'] || $cfg['key_id'] === '' || $cfg['key_secret'] === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Razorpay online checkout is not configured yet. Please use assisted upgrade or ask Superadmin to configure Razorpay.']);
                exit();
            }

            $tierKey = trim((string)($input['plan_tier'] ?? 'growth'));
            $cycle = (string)($input['billing_cycle'] ?? 'Monthly') === 'Yearly' ? 'Yearly' : 'Monthly';
            $currency = strtoupper(trim((string)($input['currency'] ?? 'INR'))) === 'USD' ? 'USD' : 'INR';

            $bStmt = $pdo->prepare("SELECT * FROM saas_bundle_plans WHERE tier_key = ? AND is_active = 1 LIMIT 1");
            $bStmt->execute([$tierKey]);
            $bundle = $bStmt->fetch(PDO::FETCH_ASSOC);
            if (!$bundle) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Selected subscription plan not found.']);
                exit();
            }

            // Yearly price fields represent per-month rate billed annually (x12 months)
            if ($cycle === 'Yearly') {
                $monthlyEq = $currency === 'USD' ? (float)$bundle['yearly_price_usd'] : (float)$bundle['yearly_price_inr'];
                $amountDisplay = round($monthlyEq * 12, 2);
            } else {
                $amountDisplay = $currency === 'USD' ? (float)$bundle['monthly_price_usd'] : (float)$bundle['monthly_price_inr'];
            }

            $amountMinor = intval(round($amountDisplay * 100));
            if ($amountMinor < 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Plan amount must be at least 1 unit to create a Razorpay order.']);
                exit();
            }

            $tStmt = $pdo->prepare("SELECT id, name FROM tenants WHERE id = ? LIMIT 1");
            $tStmt->execute([$targetTenantId]);
            $tenantRow = $tStmt->fetch(PDO::FETCH_ASSOC);
            $tenantName = $tenantRow['name'] ?? ('Tenant #' . $targetTenantId);

            $receipt = 'sar_' . $targetTenantId . '_' . $tierKey . '_' . time();
            $rzpPayload = [
                'amount' => $amountMinor,
                'currency' => $currency,
                'receipt' => substr($receipt, 0, 40),
                'notes' => [
                    'tenant_id' => (string)$targetTenantId,
                    'tenant_name' => substr($tenantName, 0, 60),
                    'plan_tier' => $tierKey,
                    'billing_cycle' => $cycle,
                    'user_id' => (string)($user['id'] ?? ''),
                ],
            ];

            $resp = razorpayApiRequest('POST', '/orders', $cfg['key_id'], $cfg['key_secret'], $rzpPayload);
            if (!$resp['ok'] || empty($resp['data']['id'])) {
                http_response_code(502);
                echo json_encode(['success' => false, 'error' => $resp['error'] ?? 'Could not create Razorpay order.']);
                exit();
            }

            $rzpOrder = $resp['data'];
            $gatewayOrderId = (string)$rzpOrder['id'];
            $seats = intval($bundle['included_users'] ?? 5);

            $pdo->prepare("
                INSERT INTO saas_payment_orders
                    (tenant_id, user_id, gateway, gateway_order_id, payment_type, plan_tier, billing_cycle, currency,
                     amount_minor, amount_display, seat_count, status, receipt, notes_json)
                VALUES (?, ?, 'razorpay', ?, 'bundle', ?, ?, ?, ?, ?, ?, 'created', ?, ?)
            ")->execute([
                $targetTenantId,
                intval($user['id'] ?? 0) ?: null,
                $gatewayOrderId,
                $tierKey,
                $cycle,
                $currency,
                $amountMinor,
                $amountDisplay,
                $seats,
                substr($receipt, 0, 40),
                json_encode($rzpPayload['notes']),
            ]);

            echo json_encode([
                'success' => true,
                'data' => [
                    'key_id' => $cfg['key_id'],
                    'mode' => $cfg['mode'],
                    'business_name' => $cfg['business_name'],
                    'theme_color' => $cfg['theme_color'],
                    'order_id' => $gatewayOrderId,
                    'amount' => $amountMinor,
                    'amount_display' => $amountDisplay,
                    'currency' => $currency,
                    'plan_name' => $bundle['plan_name'],
                    'billing_cycle' => $cycle,
                    'description' => $bundle['plan_name'] . ' (' . $cycle . ') — ' . $tenantName,
                    'prefill' => [
                        'name' => trim(($user['first_name'] ?? '') . ' ' . ($user['last_name'] ?? '')) ?: $tenantName,
                        'email' => (string)($user['email'] ?? ''),
                        'contact' => (string)($user['contact'] ?? ''),
                    ],
                ],
            ]);
            exit();
        }

        // 4. TENANT / ADMIN: VERIFY RAZORPAY PAYMENT SIGNATURE & ACTIVATE SUBSCRIPTION
        if ($act === 'verify') {
            $orderId = trim((string)($input['razorpay_order_id'] ?? ''));
            $paymentId = trim((string)($input['razorpay_payment_id'] ?? ''));
            $signature = trim((string)($input['razorpay_signature'] ?? ''));

            if ($orderId === '' || $paymentId === '' || $signature === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Missing Razorpay payment verification parameters.']);
                exit();
            }

            $cfg = getRazorpayConfig($pdo, true);
            if ($cfg['key_secret'] === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Razorpay secret not configured.']);
                exit();
            }

            $expectedSig = hash_hmac('sha256', $orderId . '|' . $paymentId, $cfg['key_secret']);
            if (!hash_equals($expectedSig, $signature)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Invalid Razorpay signature. Payment verification failed.']);
                exit();
            }

            $oStmt = $pdo->prepare("SELECT * FROM saas_payment_orders WHERE gateway_order_id = ? LIMIT 1");
            $oStmt->execute([$orderId]);
            $orderRow = $oStmt->fetch(PDO::FETCH_ASSOC);
            if (!$orderRow) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Order record not found on server.']);
                exit();
            }

            if (!$isSuperadmin && intval($orderRow['tenant_id']) !== $tenantId) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Order does not belong to your workspace.']);
                exit();
            }

            activateTenantSubscriptionFromOrder($pdo, $orderRow, $paymentId, $signature);

            echo json_encode([
                'success' => true,
                'message' => 'Payment verified and subscription activated!',
                'data' => [
                    'order_id' => $orderId,
                    'payment_id' => $paymentId,
                    'plan_tier' => $orderRow['plan_tier'],
                    'billing_cycle' => $orderRow['billing_cycle'],
                    'trial' => evaluateTenantTrialState($pdo, intval($orderRow['tenant_id'])),
                ],
            ]);
            exit();
        }

        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Unknown payment action.']);
        break;

    default:
        http_response_code(405);
        echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
        break;
}
?>
