<?php
// webhooks.php - Webhook Subscriptions & API Events Dispatcher
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

switch ($method) {
    case 'GET':
        try {
            $stmt = $pdo->prepare("SELECT id, name, target_url, event_type, is_active, created_at FROM lead_webhooks WHERE tenant_id = ? ORDER BY created_at DESC");
            $stmt->execute([$tenant_id]);
            $webhooks = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $webhooks]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'POST':
        requireRole(['Superadmin', 'Admin'], $user);
        $data = json_decode(file_get_contents("php://input"), true);
        $name = !empty($data['name']) ? trim($data['name']) : '';
        $targetUrl = !empty($data['target_url']) ? trim($data['target_url']) : '';
        $eventType = !empty($data['event_type']) ? trim($data['event_type']) : 'lead.created';
        $secretKey = !empty($data['secret_key']) ? trim($data['secret_key']) : bin2hex(random_bytes(16));

        if (empty($name) || empty($targetUrl) || !filter_var($targetUrl, FILTER_VALIDATE_URL)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Valid name and target HTTP/HTTPS URL are required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("INSERT INTO lead_webhooks (tenant_id, name, target_url, secret_key, event_type) VALUES (?, ?, ?, ?, ?)");
            $stmt->execute([$tenant_id, $name, $targetUrl, $secretKey, $eventType]);
            $newId = $pdo->lastInsertId();

            echo json_encode([
                "success" => true,
                "message" => "Webhook created successfully",
                "id" => $newId,
                "secret_key" => $secretKey
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'DELETE':
        requireRole(['Superadmin', 'Admin'], $user);
        $id = isset($_GET['id']) ? intval($_GET['id']) : 0;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Webhook ID required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("DELETE FROM lead_webhooks WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Webhook deleted successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}

