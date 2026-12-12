<?php
// security_policies.php - Admin Login Security Configuration
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/device_security.php';
ensureDeviceSecurityTables($pdo);

header('Content-Type: application/json');

// Verify Admin / Manager authorization
$token = getBearerToken();

if (!$token) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Authentication required."]);
    exit();
}

$payload = jwt_decode($token);
if (!$payload || !isset($payload['user_id'])) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Invalid session token."]);
    exit();
}

$role = $payload['role'] ?? 'Sales Associate';
$method = $_SERVER['REQUEST_METHOD'];

// Determine target policy scope:
// - Regular Tenant Admins/Managers: strictly their own tenant_id
// - Superadmin: explicit ?tenant_id=X (when configuring a tenant) OR 0 (System/Superadmin users policy)
if ($role === 'Superadmin') {
    $requestedTid = isset($_GET['tenant_id']) && $_GET['tenant_id'] !== '' ? intval($_GET['tenant_id']) : null;
    if ($requestedTid === null && in_array($method, ['POST', 'PUT'])) {
        $rawBody = json_decode(file_get_contents("php://input"), true);
        if (is_array($rawBody) && isset($rawBody['tenant_id']) && $rawBody['tenant_id'] !== '') {
            $requestedTid = intval($rawBody['tenant_id']);
        }
    }
    $tenantId = ($requestedTid !== null && $requestedTid > 0) ? $requestedTid : 0;
} else {
    $tenantId = !empty($payload['tenant_id']) ? intval($payload['tenant_id']) : getTenantId();
}

switch ($method) {
    case 'GET':
        try {
            $stmt = $pdo->prepare("SELECT * FROM tenant_security_policies WHERE tenant_id = ?");
            $stmt->execute([$tenantId]);
            $policy = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$policy) {
                // Initialize default policy if none exists
                $ins = $pdo->prepare("
                    INSERT INTO tenant_security_policies (tenant_id, enforce_2fa, single_session_only, strict_device_lock, new_device_alert, max_failed_attempts, lockout_duration_mins)
                    VALUES (?, 0, 1, 1, 1, 5, 15)
                ");
                $ins->execute([$tenantId]);

                $policy = [
                    'tenant_id' => $tenantId,
                    'enforce_2fa' => 0,
                    'single_session_only' => 1,
                    'strict_device_lock' => 1,
                    'new_device_alert' => 1,
                    'max_failed_attempts' => 5,
                    'lockout_duration_mins' => 15
                ];
            }

            echo json_encode([
                "success" => true,
                "data" => [
                    "enforce_2fa" => (int)$policy['enforce_2fa'] === 1,
                    "single_session_only" => (int)$policy['single_session_only'] === 1,
                    "strict_device_lock" => !isset($policy['strict_device_lock']) || (int)$policy['strict_device_lock'] === 1,
                    "new_device_alert" => (int)$policy['new_device_alert'] === 1,
                    "max_failed_attempts" => (int)($policy['max_failed_attempts'] ?? 5),
                    "lockout_duration_mins" => (int)($policy['lockout_duration_mins'] ?? 15),
                    "updated_at" => $policy['updated_at'] ?? null
                ]
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'POST':
    case 'PUT':
        if (!in_array($role, ['Admin', 'Manager', 'Superadmin'])) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins and Managers can update login security policies."]);
            exit();
        }

        $data = json_decode(file_get_contents("php://input"), true) ?: $_POST;

        $enforce2fa = isset($data['enforce_2fa']) ? ($data['enforce_2fa'] ? 1 : 0) : 0;
        $singleSession = isset($data['single_session_only']) ? ($data['single_session_only'] ? 1 : 0) : 1;
        $strictDeviceLock = isset($data['strict_device_lock']) ? ($data['strict_device_lock'] ? 1 : 0) : 1;
        $newDeviceAlert = isset($data['new_device_alert']) ? ($data['new_device_alert'] ? 1 : 0) : 1;
        $maxFailedAttempts = isset($data['max_failed_attempts']) ? max(3, min(20, intval($data['max_failed_attempts']))) : 5;
        $lockoutMins = isset($data['lockout_duration_mins']) ? max(5, min(1440, intval($data['lockout_duration_mins']))) : 15;

        try {
            $stmt = $pdo->prepare("
                INSERT INTO tenant_security_policies 
                    (tenant_id, enforce_2fa, single_session_only, strict_device_lock, new_device_alert, max_failed_attempts, lockout_duration_mins)
                VALUES 
                    (?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE 
                    enforce_2fa = VALUES(enforce_2fa),
                    single_session_only = VALUES(single_session_only),
                    strict_device_lock = VALUES(strict_device_lock),
                    new_device_alert = VALUES(new_device_alert),
                    max_failed_attempts = VALUES(max_failed_attempts),
                    lockout_duration_mins = VALUES(lockout_duration_mins)
            ");
            $stmt->execute([
                $tenantId,
                $enforce2fa,
                $singleSession,
                $strictDeviceLock,
                $newDeviceAlert,
                $maxFailedAttempts,
                $lockoutMins
            ]);

            echo json_encode([
                "success" => true,
                "message" => "Login security policy updated successfully.",
                "data" => [
                    "enforce_2fa" => $enforce2fa === 1,
                    "single_session_only" => $singleSession === 1,
                    "strict_device_lock" => $strictDeviceLock === 1,
                    "new_device_alert" => $newDeviceAlert === 1,
                    "max_failed_attempts" => $maxFailedAttempts,
                    "lockout_duration_mins" => $lockoutMins
                ]
            ]);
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

