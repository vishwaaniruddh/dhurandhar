<?php
// hrms/bulk.php - Multi-Module Strict HRMS Bulk Operations API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/bulk_engine_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = strtolower(trim((string)($_GET['action'] ?? '')));
$operation = strtolower(trim((string)($_GET['operation'] ?? '')));

$caller = getCurrentUserContext();
$callerRole = $caller['role'] ?? ($_SESSION['role'] ?? '');
$isAdminOrManager = in_array($callerRole, ['Admin', 'Manager', 'Superadmin'], true);

if (!$isAdminOrManager) {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Only Admins or Managers can run Bulk Operations."]);
    exit;
}

if ($method === 'GET') {
    if ($action === 'catalog' || $action === '') {
        echo json_encode([
            "success" => true,
            "data" => getHrmsBulkCatalog($pdo, $tenant_id),
        ]);
        exit;
    }

    http_response_code(400);
    echo json_encode(["success" => false, "error" => "Invalid GET action."]);
    exit;
}

if ($method !== 'POST') {
    http_response_code(405);
    echo json_encode(["success" => false, "error" => "Method not allowed."]);
    exit;
}

$input = json_decode(file_get_contents("php://input"), true) ?: [];
$op = strtolower(trim((string)($input['operation'] ?? $operation)));

// Backwards compatibility for legacy callers posting { employees: [...] }
if ($op === '' && !empty($input['employees'])) {
    $op = 'employees';
}

$rows = $input['rows'] ?? ($input['employees'] ?? []);
$mode = ($action === 'validate' || ($input['mode'] ?? '') === 'validate') ? 'validate' : 'commit';

$options = [
    'strict_atomic' => array_key_exists('strict_atomic', $input) ? !empty($input['strict_atomic']) : true,
    'create_login' => !empty($input['create_login']),
    'user_role' => $input['user_role'] ?? 'Employee',
    'assigned_apps' => $input['assigned_apps'] ?? ['hrms'],
    'send_welcome_emails' => !empty($input['send_welcome_emails']),
    'caller' => $caller,
];

$result = processHrmsBulkOperation($pdo, $tenant_id, $op, $rows, $options, $mode);
if (!empty($result['status_code'])) {
    http_response_code(intval($result['status_code']));
}
echo json_encode($result);
