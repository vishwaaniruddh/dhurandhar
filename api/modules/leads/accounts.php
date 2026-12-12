<?php
// accounts.php - B2B Accounts / Companies Management API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);
$userFullName = $user['full_name'] ?? 'System';

try {
    switch ($method) {
        case 'GET':
            $search = isset($_GET['search']) ? trim($_GET['search']) : '';
            $status = isset($_GET['status']) ? trim($_GET['status']) : '';

            $conditions = ["a.tenant_id = ?"];
            $params = [$tenant_id];

            if (!empty($search)) {
                $conditions[] = "(a.name LIKE ? OR a.city LIKE ? OR a.industry LIKE ? OR a.email LIKE ?)";
                $sTerm = '%' . $search . '%';
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
            }

            if (!empty($status) && $status !== 'All') {
                $conditions[] = "a.status = ?";
                $params[] = $status;
            }

            $whereSql = implode(" AND ", $conditions);

            $stmt = $pdo->prepare("
                SELECT a.*, 
                       COUNT(DISTINCT c.id) AS contacts_count,
                       COUNT(DISTINCT l.id) AS deals_count,
                       COALESCE(SUM(l.value), 0) AS total_deal_value
                FROM accounts a
                LEFT JOIN contacts c ON a.id = c.account_id AND c.tenant_id = a.tenant_id
                LEFT JOIN leads l ON a.id = l.account_id AND l.tenant_id = a.tenant_id AND l.is_deleted = 0
                WHERE $whereSql
                GROUP BY a.id
                ORDER BY a.name ASC
            ");
            $stmt->execute($params);
            $accounts = $stmt->fetchAll(PDO::FETCH_ASSOC);

            echo json_encode(["success" => true, "data" => $accounts, "total" => count($accounts)]);
            exit;

        case 'POST':
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $name = trim($input['name'] ?? '');

            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Company / Account Name is required."]);
                exit;
            }

            // Check duplicate name within tenant
            $dup = $pdo->prepare("SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
            $dup->execute([$tenant_id, $name]);
            if ($dup->fetch()) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "An account named '$name' already exists."]);
                exit;
            }

            $industry = !empty($input['industry']) ? trim($input['industry']) : null;
            $website = !empty($input['website']) ? trim($input['website']) : null;
            $phone = !empty($input['phone']) ? trim($input['phone']) : null;
            $email = !empty($input['email']) ? trim($input['email']) : null;
            $address = !empty($input['address']) ? trim($input['address']) : null;
            $city = !empty($input['city']) ? trim($input['city']) : null;
            $state = !empty($input['state']) ? trim($input['state']) : null;
            $country = !empty($input['country']) ? trim($input['country']) : 'India';
            $revenue = isset($input['annual_revenue']) ? floatval($input['annual_revenue']) : 0.00;
            $employees = !empty($input['employee_count']) ? trim($input['employee_count']) : null;
            $accStatus = !empty($input['status']) ? trim($input['status']) : 'Prospect';

            $insertStmt = $pdo->prepare("
                INSERT INTO accounts 
                (tenant_id, name, industry, website, phone, email, address, city, state, country, annual_revenue, employee_count, status, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insertStmt->execute([
                $tenant_id, $name, $industry, $website, $phone, $email, $address, $city, $state, $country, $revenue, $employees, $accStatus, $userFullName
            ]);
            $accountId = (int)$pdo->lastInsertId();

            echo json_encode([
                "success" => true,
                "message" => "Account created successfully.",
                "data" => [
                    "id" => $accountId,
                    "name" => $name,
                    "industry" => $industry,
                    "website" => $website,
                    "city" => $city,
                    "status" => $accStatus
                ]
            ]);
            exit;

        case 'PUT':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $accountId = intval($input['id'] ?? 0);

            if (!$accountId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Account ID required for update."]);
                exit;
            }

            $getOld = $pdo->prepare("SELECT * FROM accounts WHERE id = ? AND tenant_id = ?");
            $getOld->execute([$accountId, $tenant_id]);
            $old = $getOld->fetch(PDO::FETCH_ASSOC);
            if (!$old) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Account not found."]);
                exit;
            }

            $name = trim($input['name'] ?? $old['name']);
            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Account Name cannot be empty."]);
                exit;
            }

            $industry = isset($input['industry']) ? trim($input['industry']) : $old['industry'];
            $website = isset($input['website']) ? trim($input['website']) : $old['website'];
            $phone = isset($input['phone']) ? trim($input['phone']) : $old['phone'];
            $email = isset($input['email']) ? trim($input['email']) : $old['email'];
            $address = isset($input['address']) ? trim($input['address']) : $old['address'];
            $city = isset($input['city']) ? trim($input['city']) : $old['city'];
            $state = isset($input['state']) ? trim($input['state']) : $old['state'];
            $country = isset($input['country']) ? trim($input['country']) : $old['country'];
            $revenue = isset($input['annual_revenue']) ? floatval($input['annual_revenue']) : $old['annual_revenue'];
            $employees = isset($input['employee_count']) ? trim($input['employee_count']) : $old['employee_count'];
            $accStatus = isset($input['status']) ? trim($input['status']) : $old['status'];

            $upStmt = $pdo->prepare("
                UPDATE accounts 
                SET name = ?, industry = ?, website = ?, phone = ?, email = ?, address = ?, 
                    city = ?, state = ?, country = ?, annual_revenue = ?, employee_count = ?, status = ?
                WHERE id = ? AND tenant_id = ?
            ");
            $upStmt->execute([
                $name, $industry, $website, $phone, $email, $address, $city, $state, $country, $revenue, $employees, $accStatus, $accountId, $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Account updated successfully."]);
            exit;

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $accountId = intval($_GET['id'] ?? 0);
            if (!$accountId) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $accountId = intval($input['id'] ?? 0);
            }

            if (!$accountId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Account ID required."]);
                exit;
            }

            $pdo->prepare("UPDATE contacts SET account_id = NULL WHERE account_id = ? AND tenant_id = ?")->execute([$accountId, $tenant_id]);
            $pdo->prepare("UPDATE leads SET account_id = NULL WHERE account_id = ? AND tenant_id = ?")->execute([$accountId, $tenant_id]);
            $del = $pdo->prepare("DELETE FROM accounts WHERE id = ? AND tenant_id = ?");
            $del->execute([$accountId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Account removed successfully."]);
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

