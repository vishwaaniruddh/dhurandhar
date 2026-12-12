<?php
// saved_filters.php - Advanced Filter Presets Management API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

$user = requireAuth();
$userId = intval($user['id']);
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id'] ?? 1);
$module = isset($_GET['module']) ? trim($_GET['module']) : 'leads';

try {
    switch ($method) {
        case 'GET':
            $stmt = $pdo->prepare("
                SELECT id, tenant_id, user_id, module, name, filter_criteria, is_default, created_at, updated_at
                FROM saved_filters
                WHERE user_id = ? AND module = ?
                ORDER BY is_default DESC, name ASC
            ");
            $stmt->execute([$userId, $module]);
            $filters = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Decode filter_criteria JSON
            foreach ($filters as &$f) {
                $f['is_default'] = (bool)$f['is_default'];
                if (is_string($f['filter_criteria'])) {
                    $decoded = json_decode($f['filter_criteria'], true);
                    $f['filter_criteria'] = is_array($decoded) ? $decoded : [];
                }
            }
            unset($f);

            echo json_encode(["success" => true, "data" => $filters, "total" => count($filters)]);
            exit;

        case 'POST':
            $input = json_decode(file_get_contents('php://input'), true) ?: [];

            // Action: Set Default Preset
            if ($action === 'set_default') {
                $filterId = intval($input['id'] ?? $_GET['id'] ?? 0);
                if (!$filterId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Filter ID required"]);
                    exit;
                }

                // Unset all defaults for this user & module
                $pdo->prepare("UPDATE saved_filters SET is_default = 0 WHERE user_id = ? AND module = ?")->execute([$userId, $module]);
                
                // Set the specified one
                $up = $pdo->prepare("UPDATE saved_filters SET is_default = 1 WHERE id = ? AND user_id = ? AND module = ?");
                $up->execute([$filterId, $userId, $module]);

                echo json_encode(["success" => true, "message" => "Default filter preset updated."]);
                exit;
            }

            // Action: Clear Default Preset
            if ($action === 'clear_default') {
                $pdo->prepare("UPDATE saved_filters SET is_default = 0 WHERE user_id = ? AND module = ?")->execute([$userId, $module]);
                echo json_encode(["success" => true, "message" => "Default filter preset cleared."]);
                exit;
            }

            $name = trim($input['name'] ?? '');
            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Preset name is required."]);
                exit;
            }

            $criteria = $input['filter_criteria'] ?? $input['criteria'] ?? [];
            if (!is_string($criteria)) {
                $criteria = json_encode($criteria);
            }

            $isDefault = !empty($input['is_default']) ? 1 : 0;

            if ($isDefault) {
                // Reset other defaults
                $pdo->prepare("UPDATE saved_filters SET is_default = 0 WHERE user_id = ? AND module = ?")->execute([$userId, $module]);
            }

            // Check if preset with same name exists for user
            $dupStmt = $pdo->prepare("SELECT id FROM saved_filters WHERE user_id = ? AND module = ? AND LOWER(name) = LOWER(?) LIMIT 1");
            $dupStmt->execute([$userId, $module, $name]);
            $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);

            if ($existing) {
                // Update existing
                $upStmt = $pdo->prepare("
                    UPDATE saved_filters 
                    SET filter_criteria = ?, is_default = ?, tenant_id = ?
                    WHERE id = ?
                ");
                $upStmt->execute([$criteria, $isDefault, $tenant_id, $existing['id']]);
                $presetId = (int)$existing['id'];
                $msg = "Preset '$name' updated.";
            } else {
                $insertStmt = $pdo->prepare("
                    INSERT INTO saved_filters (tenant_id, user_id, module, name, filter_criteria, is_default)
                    VALUES (?, ?, ?, ?, ?, ?)
                ");
                $insertStmt->execute([$tenant_id, $userId, $module, $name, $criteria, $isDefault]);
                $presetId = (int)$pdo->lastInsertId();
                $msg = "Filter preset '$name' saved.";
            }

            echo json_encode([
                "success" => true,
                "message" => $msg,
                "preset_id" => $presetId
            ]);
            exit;

        case 'PUT':
            $filterId = intval($_GET['id'] ?? 0);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            if (!$filterId) {
                $filterId = intval($input['id'] ?? 0);
            }

            if (!$filterId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Filter ID required"]);
                exit;
            }

            $chk = $pdo->prepare("SELECT * FROM saved_filters WHERE id = ? AND user_id = ?");
            $chk->execute([$filterId, $userId]);
            $old = $chk->fetch(PDO::FETCH_ASSOC);

            if (!$old) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Filter preset not found or access denied."]);
                exit;
            }

            $name = isset($input['name']) ? trim($input['name']) : $old['name'];
            $criteria = isset($input['filter_criteria']) 
                ? (is_string($input['filter_criteria']) ? $input['filter_criteria'] : json_encode($input['filter_criteria'])) 
                : $old['filter_criteria'];
            $isDefault = isset($input['is_default']) ? (int)$input['is_default'] : $old['is_default'];

            if ($isDefault && !$old['is_default']) {
                $pdo->prepare("UPDATE saved_filters SET is_default = 0 WHERE user_id = ? AND module = ?")->execute([$userId, $module]);
            }

            $up = $pdo->prepare("
                UPDATE saved_filters
                SET name = ?, filter_criteria = ?, is_default = ?
                WHERE id = ? AND user_id = ?
            ");
            $up->execute([$name, $criteria, $isDefault, $filterId, $userId]);

            echo json_encode(["success" => true, "message" => "Filter preset updated successfully."]);
            exit;

        case 'DELETE':
            $filterId = intval($_GET['id'] ?? 0);
            if (!$filterId) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $filterId = intval($input['id'] ?? 0);
            }

            if (!$filterId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Filter ID required"]);
                exit;
            }

            $del = $pdo->prepare("DELETE FROM saved_filters WHERE id = ? AND user_id = ?");
            $del->execute([$filterId, $userId]);

            if ($del->rowCount() > 0) {
                echo json_encode(["success" => true, "message" => "Filter preset deleted."]);
            } else {
                echo json_encode(["success" => false, "error" => "Filter preset not found."]);
            }
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Server error: " . $e->getMessage()]);
    exit;
}

