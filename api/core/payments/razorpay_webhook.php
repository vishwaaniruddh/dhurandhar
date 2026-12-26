<?php
// Razorpay Server Webhook Handler (payment.captured / order.paid / payment.failed)

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../payment_helper.php';

header('Content-Type: application/json');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'POST required.']);
    exit();
}

$rawBody = file_get_contents('php://input') ?: '';
$sigHeader = $_SERVER['HTTP_X_RAZORPAY_SIGNATURE'] ?? '';

$cfg = getRazorpayConfig($pdo, true);
$webhookSecret = (string)($cfg['webhook_secret'] ?? '');

if ($webhookSecret === '') {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'Webhook secret not configured.']);
    exit();
}

$expectedSig = hash_hmac('sha256', $rawBody, $webhookSecret);
if ($sigHeader === '' || !hash_equals($expectedSig, $sigHeader)) {
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Invalid webhook signature.']);
    exit();
}

$event = json_decode($rawBody, true);
$eventType = (string)($event['event'] ?? '');
$paymentEntity = $event['payload']['payment']['entity'] ?? null;
$orderEntity = $event['payload']['order']['entity'] ?? null;

$gatewayOrderId = (string)($paymentEntity['order_id'] ?? $orderEntity['id'] ?? '');
$gatewayPaymentId = (string)($paymentEntity['id'] ?? '');

if ($gatewayOrderId !== '') {
    $stmt = $pdo->prepare("SELECT * FROM saas_payment_orders WHERE gateway_order_id = ? LIMIT 1");
    $stmt->execute([$gatewayOrderId]);
    $orderRow = $stmt->fetch(PDO::FETCH_ASSOC);

    if ($orderRow) {
        if (in_array($eventType, ['payment.captured', 'order.paid'], true)) {
            activateTenantSubscriptionFromOrder($pdo, $orderRow, $gatewayPaymentId, $sigHeader);
        } elseif ($eventType === 'payment.failed' && strtolower((string)$orderRow['status']) !== 'paid') {
            $pdo->prepare("UPDATE saas_payment_orders SET status = 'failed', gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id) WHERE id = ?")
                ->execute([$gatewayPaymentId, intval($orderRow['id'])]);
        }
    }
}

echo json_encode(['success' => true, 'event' => $eventType]);
?>
