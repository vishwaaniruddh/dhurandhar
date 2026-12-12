<?php
// email_tracker.php - Smart Email Open Tracker with 1x1 Transparent Pixel
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $token = isset($_GET['token']) ? trim($_GET['token']) : '';

    if (!empty($token)) {
        try {
            $stmt = $pdo->prepare("SELECT id, lead_id, tenant_id, subject, open_count, recipient_email FROM lead_email_tracking WHERE tracking_token = ?");
            $stmt->execute([$token]);
            $tracking = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($tracking) {
                $now = date('Y-m-d H:i:s');
                $ip = $_SERVER['REMOTE_ADDR'] ?? 'Unknown';
                $ua = $_SERVER['HTTP_USER_AGENT'] ?? 'Unknown';

                // Update email tracking record
                $update = $pdo->prepare("
                    UPDATE lead_email_tracking 
                    SET open_count = open_count + 1, opened_at = IFNULL(opened_at, ?), ip_address = ?, user_agent = ?
                    WHERE id = ?
                ");
                $update->execute([$now, $ip, $ua, $tracking['id']]);

                // Append activity log to lead timeline
                $actDetails = "Email '" . ($tracking['subject'] ?: 'Outreach') . "' opened by recipient ({$tracking['recipient_email']}) [Open #" . ($tracking['open_count'] + 1) . "]";
                $actStmt = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    VALUES (?, 'Email Tracking System', 'Email Opened', ?, ?)
                ");
                $actStmt->execute([$tracking['lead_id'], $actDetails, $tracking['tenant_id']]);
            }
        } catch (Exception $e) {
            // Silently fail to avoid breaking image load in client email reader
        }
    }

    // Serve 1x1 transparent GIF
    header('Content-Type: image/gif');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    header('Pragma: no-cache');
    header('Expires: 0');
    echo base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
    exit();
}

if ($method === 'POST') {
    require_once __DIR__ . '/../../core/auth_middleware.php';
    header('Content-Type: application/json');
    $user = requireAuth();
    $tenant_id = intval($user['tenant_id']);

    $data = json_decode(file_get_contents("php://input"), true);
    $lead_id = isset($data['lead_id']) ? intval($data['lead_id']) : 0;
    $subject = !empty($data['subject']) ? trim($data['subject']) : 'CRM Communication';
    $email = !empty($data['email']) ? trim($data['email']) : '';

    if (!$lead_id || !$email) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => "lead_id and recipient email are required."]);
        exit();
    }

    try {
        $token = bin2hex(random_bytes(16));
        $stmt = $pdo->prepare("
            INSERT INTO lead_email_tracking (lead_id, tracking_token, subject, recipient_email, tenant_id)
            VALUES (?, ?, ?, ?, ?)
        ");
        $stmt->execute([$lead_id, $token, $subject, $email, $tenant_id]);

        $baseUrl = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? "https" : "http") . "://$_SERVER[HTTP_HOST]";
        $trackingUrl = "$baseUrl/api/modules/leads/email_tracker.php?token=$token";

        echo json_encode([
            "success" => true,
            "tracking_token" => $token,
            "tracking_url" => $trackingUrl,
            "pixel_html" => "<img src=\"$trackingUrl\" width=\"1\" height=\"1\" alt=\"\" style=\"display:none;\" />"
        ]);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
}

