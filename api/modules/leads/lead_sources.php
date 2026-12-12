<?php
// lead_sources.php - Secure Lead Sources Management with JWT Auth & RBAC
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

switch ($method) {
    case 'GET':
        // All authenticated users in the tenant can view available lead sources
        try {
            $stmt = $pdo->prepare("SELECT id, name, tenant_id, created_at FROM lead_sources WHERE tenant_id = ? ORDER BY name ASC");
            $stmt->execute([$tenant_id]);
            $sources = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $sources]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to fetch lead sources: " . $e->getMessage()]);
        }
        break;

    case 'POST':
        // Only Admin, Manager, Superadmin can add lead sources
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        $input = json_decode(file_get_contents('php://input'), true);
        $name = isset($input['name']) ? trim($input['name']) : '';

        if (empty($name)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Source name is required."]);
            exit();
        }

        try {
            // Check for duplicate source name within this tenant
            $chk = $pdo->prepare("SELECT id FROM lead_sources WHERE tenant_id = ? AND LOWER(name) = LOWER(?)");
            $chk->execute([$tenant_id, $name]);
            if ($chk->fetch()) {
                http_response_code(409);
                echo json_encode(["success" => false, "error" => "A lead source with this name already exists."]);
                exit();
            }

            $stmt = $pdo->prepare("INSERT INTO lead_sources (name, tenant_id) VALUES (?, ?)");
            $stmt->execute([$name, $tenant_id]);
            $newId = $pdo->lastInsertId();

            http_response_code(201);
            echo json_encode(["success" => true, "message" => "Lead source added successfully.", "id" => $newId]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to add lead source: " . $e->getMessage()]);
        }
        break;

    case 'PUT':
        // Only Admin, Manager, Superadmin can edit lead sources
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        $input = json_decode(file_get_contents('php://input'), true);
        $id = isset($input['id']) ? intval($input['id']) : null;
        $name = isset($input['name']) ? trim($input['name']) : '';

        if (!$id || empty($name)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Source ID and new name are required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("UPDATE lead_sources SET name = ? WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$name, $id, $tenant_id]);

            if ($stmt->rowCount() === 0) {
                // Verify if it existed
                $check = $pdo->prepare("SELECT id FROM lead_sources WHERE id = ? AND tenant_id = ?");
                $check->execute([$id, $tenant_id]);
                if (!$check->fetch()) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead source not found in this tenant."]);
                    exit();
                }
            }

            echo json_encode(["success" => true, "message" => "Lead source updated successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to update lead source: " . $e->getMessage()]);
        }
        break;

    case 'DELETE':
        // Only Admin, Manager, Superadmin can delete lead sources
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if (!$id) {
            $input = json_decode(file_get_contents('php://input'), true);
            $id = isset($input['id']) ? intval($input['id']) : null;
        }

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Source ID is required."]);
            exit();
        }

        try {
            $stmt = $pdo->prepare("DELETE FROM lead_sources WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);

            if ($stmt->rowCount() === 0) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Lead source not found or already deleted."]);
                exit();
            }

            echo json_encode(["success" => true, "message" => "Lead source deleted successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to delete lead source: " . $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
