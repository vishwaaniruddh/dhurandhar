<?php
// me.php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/language_helper.php';
require_once __DIR__ . '/location_tracking.php';
require_once __DIR__ . '/device_security.php';
require_once __DIR__ . '/trial_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

if ($method !== 'GET') {
    http_response_code(405);
    echo json_encode(["success" => false, "error" => "Method not allowed"]);
    exit();
}

$token = getBearerToken();
if (!$token) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Unauthorized - No token provided"]);
    exit();
}

$decoded = jwt_decode($token);
if (!$decoded) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Unauthorized - Invalid or expired token"]);
    exit();
}

$user_id = $decoded['user_id'];

try {
    ensureUserEmployeeSyncSchema($pdo);
    ensureUserPreferredLanguageColumn($pdo);
    $stmt = $pdo->prepare("SELECT u.*, t.name as tenant_name, t.currency_name, t.currency_symbol, t.is_deleted as tenant_deleted FROM users u LEFT JOIN tenants t ON u.tenant_id = t.id WHERE u.id = ? LIMIT 1");
    $stmt->execute([$user_id]);
    $user = $stmt->fetch();

    if (!$user) {
        http_response_code(404);
        echo json_encode(["success" => false, "error" => "User not found"]);
        exit();
    }

    if (isset($user['is_active']) && intval($user['is_active']) === 0) {
        http_response_code(403);
        echo json_encode(["success" => false, "code" => "ACCOUNT_DISABLED", "error" => "This account has been deactivated. Please contact your administrator."]);
        exit();
    }

    if ($user['role'] !== 'Superadmin' && isset($user['tenant_deleted']) && intval($user['tenant_deleted']) === 1) {
        http_response_code(403);
        echo json_encode(["success" => false, "error" => "This organization workspace has been suspended. Please contact system administrator."]);
        exit();
    }

    // Enforce session revocation & bound mobile device lock on /me
    $hdrs = getHttpHeadersLower();
    $reqSessId = trim((string)($hdrs['x-session-id'] ?? ($_SERVER['HTTP_X_SESSION_ID'] ?? '')));
    if ($reqSessId !== '') {
        $sStmt = $pdo->prepare("SELECT status FROM login_activities WHERE session_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1");
        $sStmt->execute([$reqSessId, intval($user['id'])]);
        if ($sStmt->fetchColumn() === 'revoked') {
            http_response_code(401);
            echo json_encode([
                "success" => false,
                "code" => "SESSION_REVOKED",
                "error_code" => "SESSION_REVOKED",
                "error" => "Your session was terminated because your account was signed in elsewhere or reset by an administrator."
            ]);
            exit();
        }
    }

    $devMeta = extractIncomingDeviceMeta();
    if (!empty($devMeta['device_id'])) {
        $polTid = ($user['role'] === 'Superadmin' || empty($user['tenant_id'])) ? 0 : intval($user['tenant_id']);
        $devErr = verifyActiveMobileDeviceAccess($pdo, intval($user['id']), $polTid, $devMeta['device_id']);
        if ($devErr !== null) {
            http_response_code(intval($devErr['http'] ?? 401));
            echo json_encode([
                "success" => false,
                "code" => $devErr['code'],
                "error_code" => $devErr['code'],
                "error" => $devErr['error'],
            ]);
            exit();
        }
    }

    unset($user['password']); // security
    $user['location_config'] = getEffectiveUserLocationConfig($pdo, intval($user['id']), intval($user['tenant_id'] ?: 1));

    // Fetch allowed apps (and full tenant licensed modules)
    if ($user['role'] === 'Superadmin') {
        $allApps = ['crm', 'hrms', 'accounting', 'inventory', 'servicedesk'];
        $user['tenant_apps'] = $allApps;
        $user['apps'] = $allApps;
    } else {
        $tastmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
        $tastmt->execute([$user['tenant_id']]);
        $tenantApps = array_values(array_unique(array_map('strtolower', $tastmt->fetchAll(PDO::FETCH_COLUMN) ?: [])));
        $user['tenant_apps'] = $tenantApps;

        if ($user['role'] === 'Admin') {
            $user['apps'] = $tenantApps;
        } else {
            $astmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
            $astmt->execute([$user['id']]);
            $uApps = array_values(array_unique(array_map('strtolower', $astmt->fetchAll(PDO::FETCH_COLUMN) ?: [])));
            $user['apps'] = !empty($tenantApps) ? array_values(array_intersect($uApps, $tenantApps)) : $uApps;
        }
    }

    $user['tenant_trial'] = (!empty($user['tenant_id']) && ($user['role'] ?? '') !== 'Superadmin')
        ? evaluateTenantTrialState($pdo, intval($user['tenant_id']))
        : null;

    echo json_encode([
        "success" => true,
        "user" => $user
    ]);

} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Database error"]);
}
