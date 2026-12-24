<?php
// apps.php - Enterprise App Catalog, Usage Stats & Module Controls
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

switch ($method) {
    case 'GET':
        try {
            $viewer = requireAuth(['allow_unauthenticated' => true]);
            $isSuperadmin = $viewer && (($viewer['role'] ?? '') === 'Superadmin');

            $sql = $isSuperadmin
                ? "SELECT id, name, description, category, is_active, weight FROM apps ORDER BY weight ASC, name ASC"
                : "SELECT id, name, description, category, is_active, weight FROM apps WHERE is_active = 1 ORDER BY weight ASC, name ASC";
            $stmt = $pdo->query($sql);
            $apps = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $tenantCounts = [];
            $userCounts = [];
            $plansByApp = [];

            if ($isSuperadmin) {
                try {
                    $tcStmt = $pdo->query("SELECT app_id, COUNT(DISTINCT tenant_id) AS cnt FROM tenant_apps WHERE COALESCE(status, 'Active') = 'Active' GROUP BY app_id");
                    foreach ($tcStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
                        $tenantCounts[$r['app_id']] = intval($r['cnt']);
                    }
                } catch (Throwable $e) {}

                try {
                    $ucStmt = $pdo->query("SELECT app_id, COUNT(DISTINCT user_id) AS cnt FROM user_apps GROUP BY app_id");
                    foreach ($ucStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
                        $userCounts[$r['app_id']] = intval($r['cnt']);
                    }
                } catch (Throwable $e) {}

                try {
                    $plStmt = $pdo->query("SELECT id, app_id, plan_name, base_fee, included_users, additional_user_fee, billing_cycle FROM app_subscription_plans WHERE is_active = 1 ORDER BY base_fee ASC, id ASC");
                    foreach ($plStmt->fetchAll(PDO::FETCH_ASSOC) as $p) {
                        $p['id'] = intval($p['id']);
                        $p['base_fee'] = floatval($p['base_fee']);
                        $p['included_users'] = intval($p['included_users']);
                        $p['additional_user_fee'] = floatval($p['additional_user_fee']);
                        $plansByApp[$p['app_id']][] = $p;
                    }
                } catch (Throwable $e) {}
            }

            foreach ($apps as &$app) {
                $aid = $app['id'];
                $app['is_active'] = intval($app['is_active'] ?? 1);
                if ($isSuperadmin) {
                    $app['tenant_count'] = $tenantCounts[$aid] ?? 0;
                    $app['user_count'] = $userCounts[$aid] ?? 0;
                    $app['plans'] = $plansByApp[$aid] ?? [];
                    $app['plans_count'] = count($app['plans']);
                }
            }
            unset($app);

            echo json_encode(["success" => true, "data" => $apps]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'PUT':
    case 'POST':
        requireRole(['Superadmin']);
        $input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $appId = trim((string)($input['id'] ?? ''));
        if ($appId === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Module ID is required."]);
            exit;
        }

        $fields = [];
        $params = [];
        if (array_key_exists('name', $input) && trim((string)$input['name']) !== '') {
            $fields[] = "name = ?";
            $params[] = trim((string)$input['name']);
        }
        if (array_key_exists('description', $input)) {
            $fields[] = "description = ?";
            $params[] = trim((string)$input['description']);
        }
        if (array_key_exists('category', $input) && trim((string)$input['category']) !== '') {
            $fields[] = "category = ?";
            $params[] = trim((string)$input['category']);
        }
        if (array_key_exists('is_active', $input)) {
            $fields[] = "is_active = ?";
            $params[] = !empty($input['is_active']) ? 1 : 0;
        }

        if (empty($fields)) {
            echo json_encode(["success" => true, "message" => "No changes specified."]);
            exit;
        }

        $params[] = $appId;
        try {
            $stmt = $pdo->prepare("UPDATE apps SET " . implode(', ', $fields) . " WHERE id = ?");
            $stmt->execute($params);
            echo json_encode(["success" => true, "message" => "Module updated successfully."]);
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
?>
