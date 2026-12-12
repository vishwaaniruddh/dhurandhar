<?php
// contacts.php - Contacts Management API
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
            $accountId = isset($_GET['account_id']) ? intval($_GET['account_id']) : 0;
            $status = isset($_GET['status']) ? trim($_GET['status']) : '';

            $conditions = ["c.tenant_id = ?"];
            $params = [$tenant_id];

            if ($accountId > 0) {
                $conditions[] = "c.account_id = ?";
                $params[] = $accountId;
            }

            if (!empty($status) && $status !== 'ALL') {
                $conditions[] = "c.status = ?";
                $params[] = $status;
            }

            if (!empty($search)) {
                $sTerm = '%' . $search . '%';
                $conditions[] = "(c.first_name LIKE ? OR c.last_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR c.job_title LIKE ? OR a.name LIKE ?)";
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
                $params[] = $sTerm;
            }

            $whereSql = implode(" AND ", $conditions);

            $stmt = $pdo->prepare("
                SELECT c.*, 
                       a.name AS company_name, 
                       a.industry AS company_industry,
                       a.city AS company_city
                FROM contacts c
                LEFT JOIN accounts a ON c.account_id = a.id AND a.tenant_id = c.tenant_id
                WHERE $whereSql
                ORDER BY c.first_name ASC, c.last_name ASC
            ");
            $stmt->execute($params);
            $contacts = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Compute full_name and avatar initials for convenience
            foreach ($contacts as &$ct) {
                $ct['full_name'] = trim($ct['first_name'] . ' ' . ($ct['last_name'] ?? ''));
                $ct['is_primary_contact'] = (bool)$ct['is_primary_contact'];
            }
            unset($ct);

            echo json_encode(["success" => true, "data" => $contacts, "total" => count($contacts)]);
            exit;

        case 'POST':
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $firstName = trim($input['first_name'] ?? '');

            if (empty($firstName)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "First Name is required."]);
                exit;
            }

            $lastName = !empty($input['last_name']) ? trim($input['last_name']) : null;
            $email = !empty($input['email']) ? trim($input['email']) : null;
            $phone = !empty($input['phone']) ? trim($input['phone']) : null;
            $jobTitle = !empty($input['job_title']) ? trim($input['job_title']) : null;
            $department = !empty($input['department']) ? trim($input['department']) : null;
            $accountId = !empty($input['account_id']) ? intval($input['account_id']) : null;
            $isPrimary = !empty($input['is_primary_contact']) ? 1 : 0;
            $leadSource = !empty($input['lead_source']) ? trim($input['lead_source']) : 'Manual';
            $status = !empty($input['status']) ? trim($input['status']) : 'Active';
            $notes = !empty($input['notes']) ? trim($input['notes']) : null;

            // Check duplicate email within tenant if email provided
            if ($email) {
                $chkEmail = $pdo->prepare("SELECT id FROM contacts WHERE tenant_id = ? AND LOWER(email) = LOWER(?) LIMIT 1");
                $chkEmail->execute([$tenant_id, $email]);
                if ($chkEmail->fetch()) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "A contact with the email '$email' already exists."]);
                    exit;
                }
            }

            $insertStmt = $pdo->prepare("
                INSERT INTO contacts 
                (tenant_id, account_id, first_name, last_name, email, phone, job_title, department, is_primary_contact, lead_source, status, notes, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insertStmt->execute([
                $tenant_id, $accountId, $firstName, $lastName, $email, $phone, $jobTitle, $department, $isPrimary, $leadSource, $status, $notes, $userFullName
            ]);
            $contactId = (int)$pdo->lastInsertId();

            echo json_encode([
                "success" => true,
                "message" => "Contact created successfully.",
                "data" => [
                    "id" => $contactId,
                    "first_name" => $firstName,
                    "last_name" => $lastName,
                    "full_name" => trim($firstName . ' ' . ($lastName ?? '')),
                    "email" => $email,
                    "phone" => $phone,
                    "job_title" => $jobTitle
                ]
            ]);
            exit;

        case 'PUT':
            requireRole(['Superadmin', 'Admin', 'Manager', 'Sales Associate'], $user);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $contactId = intval($input['id'] ?? 0);

            if (!$contactId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Contact ID required for update."]);
                exit;
            }

            $chk = $pdo->prepare("SELECT * FROM contacts WHERE id = ? AND tenant_id = ?");
            $chk->execute([$contactId, $tenant_id]);
            $old = $chk->fetch(PDO::FETCH_ASSOC);
            if (!$old) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Contact not found."]);
                exit;
            }

            $firstName = trim($input['first_name'] ?? $old['first_name']);
            if (empty($firstName)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "First Name cannot be empty."]);
                exit;
            }

            $lastName = isset($input['last_name']) ? trim($input['last_name']) : $old['last_name'];
            $email = isset($input['email']) ? trim($input['email']) : $old['email'];
            $phone = isset($input['phone']) ? trim($input['phone']) : $old['phone'];
            $jobTitle = isset($input['job_title']) ? trim($input['job_title']) : $old['job_title'];
            $department = isset($input['department']) ? trim($input['department']) : $old['department'];
            $accountId = array_key_exists('account_id', $input) ? (!empty($input['account_id']) ? intval($input['account_id']) : null) : $old['account_id'];
            $isPrimary = isset($input['is_primary_contact']) ? (int)$input['is_primary_contact'] : $old['is_primary_contact'];
            $status = isset($input['status']) ? trim($input['status']) : $old['status'];
            $notes = isset($input['notes']) ? trim($input['notes']) : $old['notes'];

            $upStmt = $pdo->prepare("
                UPDATE contacts 
                SET first_name = ?, last_name = ?, email = ?, phone = ?, job_title = ?, department = ?,
                    account_id = ?, is_primary_contact = ?, status = ?, notes = ?
                WHERE id = ? AND tenant_id = ?
            ");
            $upStmt->execute([
                $firstName, $lastName, $email, $phone, $jobTitle, $department, $accountId, $isPrimary, $status, $notes, $contactId, $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Contact updated successfully."]);
            exit;

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $contactId = intval($_GET['id'] ?? 0);
            if (!$contactId) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $contactId = intval($input['id'] ?? 0);
            }

            if (!$contactId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Contact ID required."]);
                exit;
            }

            $pdo->prepare("UPDATE leads SET contact_id = NULL WHERE contact_id = ? AND tenant_id = ?")->execute([$contactId, $tenant_id]);
            $del = $pdo->prepare("DELETE FROM contacts WHERE id = ? AND tenant_id = ?");
            $del->execute([$contactId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Contact removed successfully."]);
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

