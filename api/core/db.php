<?php
// db.php
date_default_timezone_set('Asia/Kolkata');
require_once __DIR__ . '/jwt.php';
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Headers: Content-Type, X-Tenant-ID, Authorization, X-Session-ID, x-session-id");
header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");

if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

$host = 'localhost';

// Auto-detect environment based on HTTP Host/Server Name
$server_name = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : (isset($_SERVER['SERVER_NAME']) ? $_SERVER['SERVER_NAME'] : '');

// Strip port number if any (e.g. localhost:8080)
$server_name = explode(':', $server_name)[0];

if ($server_name === 'workforce.sarsspl.com') {
    // Production Server Database Credentials
    $dbname = 'u444388293_crm_lead';
    $username = 'u444388293_crm_lead';
    $password = 'AVav@@2026';
} elseif ($server_name === 'workforce-dev.sarsspl.com') {
    // Development Server Database Credentials
    $dbname = 'u444388293_crm_lead_dev';
    $username = 'u444388293_crm_lead_dev';
    $password = 'AVav@@2026';
} else {
    // Local Testing Database Credentials (XAMPP)
    $dbname = 'crm_lead';
    $username = 'root';
    $password = '';
}


try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $username, $password);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec("SET time_zone = '+05:30'");
} catch (PDOException $e) {
    // If database doesn't exist, try connecting without dbname to create it
    if ($e->getCode() == 1049) {
        try {
            $pdo = new PDO("mysql:host=$host;charset=utf8mb4", $username, $password);
            $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            $pdo->exec("CREATE DATABASE IF NOT EXISTS `$dbname`");
            $pdo->exec("USE `$dbname`");
            $pdo->exec("SET time_zone = '+05:30'");
        } catch (PDOException $e2) {
            die(json_encode(["error" => "Database connection failed: " . $e2->getMessage()]));
        }
    } else {
        die(json_encode(["error" => "Database connection failed: " . $e->getMessage()]));
    }
}

// Global helper to get tenant ID dynamically
function getTenantId()
{
    // 1. Try to get it from JWT token (most secure)
    $token = getBearerToken();
    if ($token) {
        $decoded = jwt_decode($token);
        if ($decoded && isset($decoded['tenant_id'])) {
            return intval($decoded['tenant_id']);
        }
    }

    // 2. Fallbacks for existing un-migrated endpoints
    if (isset($_GET['tenant_id'])) {
        return intval($_GET['tenant_id']);
    }
    if (isset($_SERVER['HTTP_X_TENANT_ID'])) {
        return intval($_SERVER['HTTP_X_TENANT_ID']);
    }

    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (isset($headers['X-Tenant-ID'])) {
            return intval($headers['X-Tenant-ID']);
        }
        if (isset($headers['x-tenant-id'])) {
            return intval($headers['x-tenant-id']);
        }
    }

    // Check php://input fallback for JSON POST/PUT payloads
    $input = json_decode(file_get_contents("php://input"), true);
    if (isset($input['tenant_id'])) {
        return intval($input['tenant_id']);
    }

    return 1; // Fallback to Tenant 1
}

// Global helper to get the full decoded user token context
function getCurrentUserContext() {
    $token = getBearerToken();
    if ($token) {
        $decoded = jwt_decode($token);
        if ($decoded) {
            return $decoded;
        }
    }
    return null;
}

// Role classification helpers shared across CRM, HRMS, Inventory, and Core APIs
function isManagementRole($role) {
    return in_array((string)$role, ['Superadmin', 'Admin', 'Manager'], true);
}

function isRestrictedStaffRole($role) {
    return in_array((string)$role, ['Sales Associate', 'Employee'], true);
}

/**
 * Idempotently ensure schema columns & links exist for unified User <-> HRMS Employee sync.
 */
function ensureUserEmployeeSyncSchema($pdo) {
    static $ensured = false;
    if ($ensured) return;
    $ensured = true;

    try {
        $colUserActive = $pdo->query("SHOW COLUMNS FROM users LIKE 'is_active'")->fetch();
        if (!$colUserActive) {
            $pdo->exec("ALTER TABLE users ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER role");
        }

        $colEmpUser = $pdo->query("SHOW COLUMNS FROM hrms_employees LIKE 'user_id'")->fetch();
        if (!$colEmpUser) {
            $pdo->exec("ALTER TABLE hrms_employees ADD COLUMN user_id INT(11) DEFAULT NULL AFTER id");
        }

        $idxEmpUser = $pdo->query("SHOW INDEX FROM hrms_employees WHERE Key_name = 'idx_hrms_employees_user_id'")->fetch();
        if (!$idxEmpUser) {
            $pdo->exec("ALTER TABLE hrms_employees ADD INDEX idx_hrms_employees_user_id (user_id)");
        }
    } catch (\Throwable $e) {
        // Non-fatal on restricted DB permissions
    }
}

// Global helper to get the currently logged-in HRMS employee ID (prefers user_id, falls back to email & self-heals)
function getCurrentEmployeeId($pdo, $tenant_id) {
    $user = getCurrentUserContext();
    if (!$user || !isset($user['user_id'])) return null;

    ensureUserEmployeeSyncSchema($pdo);
    $uid = intval($user['user_id']);
    $tid = intval($tenant_id ?: 1);

    // 1. Primary lookup via foreign user_id link
    $stmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE user_id = ? AND tenant_id = ? ORDER BY FIELD(status, 'Active', 'On Probation', 'Resigned', 'Terminated'), id ASC LIMIT 1");
    $stmt->execute([$uid, $tid]);
    $emp = $stmt->fetch();
    if ($emp) {
        return intval($emp['id']);
    }

    // 2. Fallback via email match and self-heal user_id link
    $ustmt = $pdo->prepare("SELECT email FROM users WHERE id = ? LIMIT 1");
    $ustmt->execute([$uid]);
    $u = $ustmt->fetch();
    if (!$u || empty($u['email'])) return null;

    $stmt = $pdo->prepare("SELECT id, user_id FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND tenant_id = ? ORDER BY FIELD(status, 'Active', 'On Probation', 'Resigned', 'Terminated'), id ASC LIMIT 1");
    $stmt->execute([$u['email'], $tid]);
    $emp = $stmt->fetch();
    if ($emp) {
        if (empty($emp['user_id'])) {
            try {
                $pdo->prepare("UPDATE hrms_employees SET user_id = ? WHERE id = ? AND user_id IS NULL")->execute([$uid, $emp['id']]);
            } catch (\Throwable $e) {
                // Ignore race
            }
        }
        return intval($emp['id']);
    }

    return null;
}

// Function to handle preflight CORS requests
if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}
?>