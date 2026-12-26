<?php
// api/core/org_setup.php - Unified Organization Setup Wizard API (works across CRM, HRMS & Multi-App Tenants)
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/validation.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/sync_helper.php';
require_once __DIR__ . '/trial_helper.php';
require_once __DIR__ . '/../modules/hrms/offices_helper.php';
require_once __DIR__ . '/../modules/hrms/shifts_helper.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception as PHPMailerException;

header('Content-Type: application/json');

$token = getBearerToken();
$caller = $token ? jwt_decode($token) : null;
if (!$caller || empty($caller['user_id'])) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Unauthorized access."]);
    exit();
}

$callerRole = (string)($caller['role'] ?? '');
$isSuperadmin = ($callerRole === 'Superadmin');
$isAdminOrManager = in_array($callerRole, ['Admin', 'Manager', 'Superadmin'], true);

if (!$isAdminOrManager) {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Only workspace administrators or managers can access Organization Setup."]);
    exit();
}

$method = $_SERVER['REQUEST_METHOD'];
$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = $_POST;

$tenant_id = $isSuperadmin && !empty($_GET['tenant_id'])
    ? intval($_GET['tenant_id'])
    : ($isSuperadmin && !empty($input['tenant_id']) ? intval($input['tenant_id']) : getTenantId());
$tenant_id = max(1, intval($tenant_id));

// Ensure base setup schemas exist even on CRM-only or fresh tenants
ensureUserEmployeeSyncSchema($pdo);
ensureHrmsOfficesAndGeofenceSchema($pdo);
ensureHrmsShiftsSchema($pdo);
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_departments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL DEFAULT 1,
        name VARCHAR(150) NOT NULL,
        description TEXT NULL,
        head_employee_id INT NULL DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_dept_tenant (tenant_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
} catch (\Throwable $e) {}

function getTenantLicensedAppsClean($pdo, $tenant_id) {
    $stmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
    $stmt->execute([$tenant_id]);
    $raw = $stmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
    $allowed = getAllowedAppIds();
    $clean = [];
    foreach ($raw as $a) {
        $id = strtolower(trim((string)$a));
        if ($id !== '' && in_array($id, $allowed, true) && !in_array($id, $clean, true)) {
            $clean[] = $id;
        }
    }
    return $clean;
}

function buildOrgSetupState($pdo, $tenant_id) {
    $tenantStmt = $pdo->prepare("SELECT id, name, currency_name, currency_symbol FROM tenants WHERE id = ? LIMIT 1");
    $tenantStmt->execute([$tenant_id]);
    $company = $tenantStmt->fetch(PDO::FETCH_ASSOC) ?: [
        'id' => $tenant_id,
        'name' => '',
        'currency_name' => 'Indian Rupee',
        'currency_symbol' => '₹',
    ];

    try {
        $tsStmt = $pdo->prepare("SELECT software_name, title, description FROM tenant_settings WHERE tenant_id = ? LIMIT 1");
        $tsStmt->execute([$tenant_id]);
        $tsRow = $tsStmt->fetch(PDO::FETCH_ASSOC);
        $company['software_name'] = $tsRow['software_name'] ?? '';
    } catch (\Throwable $e) {
        $company['software_name'] = '';
    }

    $smtp = [
        'host' => '',
        'port' => 465,
        'encryption' => 'ssl',
        'username' => '',
        'password' => '',
        'from_name' => $company['name'] ?: 'SAR CRM Support',
        'from_email' => '',
        'configured' => false,
    ];
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS smtp_settings (
            tenant_id INT NOT NULL PRIMARY KEY,
            host VARCHAR(255) NOT NULL DEFAULT '',
            port INT NOT NULL DEFAULT 465,
            encryption VARCHAR(20) NOT NULL DEFAULT 'ssl',
            username VARCHAR(255) NOT NULL DEFAULT '',
            password VARCHAR(255) NOT NULL DEFAULT '',
            from_name VARCHAR(255) NOT NULL DEFAULT '',
            from_email VARCHAR(255) NOT NULL DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $sStmt = $pdo->prepare("SELECT host, port, encryption, username, password, from_name, from_email FROM smtp_settings WHERE tenant_id = ? LIMIT 1");
        $sStmt->execute([$tenant_id]);
        $sRow = $sStmt->fetch(PDO::FETCH_ASSOC);
        if ($sRow) {
            $smtp = array_merge($smtp, $sRow);
            $smtp['port'] = intval($smtp['port'] ?: 465);
            $smtp['configured'] = (!empty(trim((string)$smtp['host'])) && (!empty(trim((string)$smtp['username'])) || !empty(trim((string)$smtp['from_email']))));
        }
    } catch (\Throwable $e) {}

    $deptStmt = $pdo->prepare("
        SELECT d.*,
               (SELECT COUNT(*) FROM hrms_employees e WHERE e.tenant_id = d.tenant_id AND e.department_id = d.id) AS employee_count
        FROM hrms_departments d
        WHERE d.tenant_id = ?
        ORDER BY d.name ASC
    ");
    $deptStmt->execute([$tenant_id]);
    $departments = $deptStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $officeStmt = $pdo->prepare("
        SELECT o.*,
               (SELECT COUNT(*) FROM hrms_employees e WHERE e.tenant_id = o.tenant_id AND e.office_id = o.id AND COALESCE(e.status, 'Active') IN ('Active', 'On Probation')) AS employee_count
        FROM hrms_offices o
        WHERE o.tenant_id = ? AND o.is_active = 1
        ORDER BY o.is_default DESC, o.name ASC
    ");
    $officeStmt->execute([$tenant_id]);
    $offices = $officeStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $shiftStmt = $pdo->prepare("
        SELECT s.*,
               (SELECT COUNT(DISTINCT r.employee_id) FROM hrms_shift_rosters r WHERE r.tenant_id = s.tenant_id AND r.shift_id = s.id) AS assigned_count
        FROM hrms_shifts s
        WHERE s.tenant_id = ? AND s.is_active = 1
        ORDER BY s.name ASC
    ");
    $shiftStmt->execute([$tenant_id]);
    $shifts = $shiftStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $userStmt = $pdo->prepare("
        SELECT u.id, u.first_name, u.last_name, u.email, u.contact, u.role, COALESCE(u.is_active, 1) AS is_active,
               e.id AS employee_id, e.emp_code, e.office_id, o.name AS office_name, d.name AS department_name
        FROM users u
        LEFT JOIN hrms_employees e ON e.id = (SELECT he.id FROM hrms_employees he WHERE he.user_id = u.id ORDER BY he.id ASC LIMIT 1)
        LEFT JOIN hrms_offices o ON e.office_id = o.id
        LEFT JOIN hrms_departments d ON e.department_id = d.id
        WHERE u.tenant_id = ? AND u.role != 'Superadmin'
        ORDER BY u.id DESC
    ");
    $userStmt->execute([$tenant_id]);
    $users = $userStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $uAppsStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
    foreach ($users as &$uRow) {
        $uAppsStmt->execute([$uRow['id']]);
        $uRow['assigned_apps'] = $uAppsStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
    }
    unset($uRow);

    $tenantApps = getTenantLicensedAppsClean($pdo, $tenant_id);
    $trialState = evaluateTenantTrialState($pdo, $tenant_id);
    $hasHrms = in_array('hrms', $tenantApps, true);

    $companyDone = !empty(trim((string)($company['name'] ?? '')));
    $smtpDone = !empty($smtp['configured']);
    $deptDone = count($departments) > 0;
    $officeDone = count($offices) > 0;
    $shiftDone = count($shifts) > 0;
    $teamDone = count($users) > 1;

    $totalSteps = 5;
    $completedCount = ($companyDone && $smtpDone ? 1 : 0)
        + ($deptDone ? 1 : 0)
        + ($officeDone ? 1 : 0)
        + ($shiftDone ? 1 : 0)
        + ($teamDone ? 1 : 0);

    // Essential baseline readiness (used to decide whether to show subtle setup reminder card)
    $needsSetup = (!$smtpDone || !$officeDone || !$deptDone || ($hasHrms && !$shiftDone));

    return [
        'company' => $company,
        'smtp' => $smtp,
        'departments' => $departments,
        'offices' => $offices,
        'shifts' => $shifts,
        'users' => $users,
        'tenant_apps' => $tenantApps,
        'has_hrms' => $hasHrms,
        'trial_state' => $trialState,
        'completion' => [
            'company_done' => $companyDone,
            'smtp_done' => $smtpDone,
            'departments_done' => $deptDone,
            'offices_done' => $officeDone,
            'shifts_done' => $shiftDone,
            'team_done' => $teamDone,
            'completed_steps' => $completedCount,
            'total_steps' => $totalSteps,
            'percent' => intval(round(($completedCount / $totalSteps) * 100)),
            'needs_setup' => $needsSetup,
        ],
    ];
}

function validateAndParseBulkUsers($pdo, $tenant_id, $rows, $options = []) {
    $tenantApps = getTenantLicensedAppsClean($pdo, $tenant_id);
    if (empty($tenantApps)) $tenantApps = ['crm'];

    $defaultRole = normalizeErpRole($options['default_role'] ?? 'Employee', 'Employee');
    if ($defaultRole === 'Superadmin') $defaultRole = 'Employee';

    $optApps = is_array($options['default_apps'] ?? null)
        ? array_values(array_intersect(sanitizeAssignedApps($options['default_apps'], $tenantApps), $tenantApps))
        : $tenantApps;
    if (empty($optApps)) $optApps = $tenantApps;

    // Office lookup
    $officeMap = [];
    $oStmt = $pdo->prepare("SELECT id, name FROM hrms_offices WHERE tenant_id = ? AND is_active = 1");
    $oStmt->execute([$tenant_id]);
    foreach ($oStmt->fetchAll(PDO::FETCH_ASSOC) as $o) {
        $officeMap[strtolower(trim($o['name']))] = intval($o['id']);
    }
    $defaultOfficeId = null;
    if (!empty($options['default_office_id'])) {
        $defaultOfficeId = intval($options['default_office_id']);
    } else {
        $defStmt = $pdo->prepare("SELECT id FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1");
        $defStmt->execute([$tenant_id]);
        $defCol = $defStmt->fetchColumn();
        $defaultOfficeId = $defCol ? intval($defCol) : null;
    }

    $seenEmails = [];
    $results = [];
    $validCount = 0;
    $errorCount = 0;

    foreach ($rows as $idx => $raw) {
        $rowNum = $idx + 1;
        $first = trim((string)($raw['first_name'] ?? ''));
        $last = trim((string)($raw['last_name'] ?? ''));
        $email = trim((string)($raw['email'] ?? ''));
        $phone = trim((string)($raw['phone'] ?? $raw['contact'] ?? ''));
        $roleRaw = trim((string)($raw['role'] ?? ''));
        $role = $roleRaw !== '' ? normalizeErpRole($roleRaw, '__INVALID__') : $defaultRole;
        $dept = trim((string)($raw['department'] ?? ''));
        $desg = trim((string)($raw['designation'] ?? ''));
        $officeName = trim((string)($raw['office_name'] ?? $raw['office'] ?? ''));
        $password = trim((string)($raw['password'] ?? ''));
        $gender = trim((string)($raw['gender'] ?? 'Other')) ?: 'Other';
        if (!in_array($gender, ['Male', 'Female', 'Other'], true)) $gender = 'Other';

        $errs = [];
        if ($first === '' || $last === '') {
            $errs[] = 'first_name and last_name are required.';
        }
        if ($email === '' || !isValidEmail($email)) {
            $errs[] = 'Valid email address is required.';
        } else {
            $ek = strtolower($email);
            if (isset($seenEmails[$ek])) {
                $errs[] = "Duplicate email '{$email}' in sheet.";
            } else {
                $seenEmails[$ek] = true;
                $uChk = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1");
                $uChk->execute([$email]);
                if ($uChk->fetchColumn()) {
                    $errs[] = "Email '{$email}' is already registered.";
                }
            }
        }

        if ($role === '__INVALID__' || $role === 'Superadmin') {
            $errs[] = "Invalid role '{$roleRaw}' (use Admin, Manager, Sales Associate, or Employee).";
        }
        if ($phone !== '' && !preg_match('/^[+0-9\s\-()]{7,18}$/', $phone)) {
            $errs[] = "Invalid phone format '{$phone}'.";
        }

        $officeId = $defaultOfficeId;
        if ($officeName !== '') {
            $oKey = strtolower($officeName);
            if (isset($officeMap[$oKey])) {
                $officeId = $officeMap[$oKey];
            } else {
                $errs[] = "Office '{$officeName}' not found (configure it in Step 3 or leave blank).";
            }
        }

        // Apps strictly scoped to tenant's licensed apps
        $rowAppsRaw = trim((string)($raw['apps'] ?? $raw['assigned_apps'] ?? ''));
        $rowApps = $optApps;
        if ($rowAppsRaw !== '') {
            $parsed = array_filter(array_map(fn($x) => strtolower(trim($x)), explode(',', $rowAppsRaw)));
            $rowApps = array_values(array_intersect($parsed, $tenantApps));
            if (empty($rowApps)) {
                $errs[] = 'Requested apps are not licensed to this workspace (' . implode(', ', $tenantApps) . ').';
            }
        }

        if ($password !== '' && strlen($password) < 6) {
            $errs[] = 'Password must be at least 6 characters (or leave blank to auto-generate).';
        }

        $isValid = empty($errs);
        if ($isValid) $validCount++;
        else $errorCount++;

        $results[] = [
            'row_num' => $rowNum,
            'valid' => $isValid,
            'errors' => $errs,
            'summary' => "{$first} {$last} · {$email} · {$role}",
            'normalized' => [
                'first_name' => $first,
                'last_name' => $last,
                'email' => $email,
                'phone' => $phone,
                'role' => $role === '__INVALID__' ? $defaultRole : $role,
                'department' => $dept,
                'designation' => $desg,
                'office_id' => $officeId,
                'office_name' => $officeName,
                'gender' => $gender,
                'password' => $password,
                'assigned_apps' => $rowApps,
            ],
        ];
    }

    return [
        'total_rows' => count($rows),
        'valid_rows' => $validCount,
        'error_rows' => $errorCount,
        'rows' => $results,
    ];
}

try {
    if ($method === 'GET') {
        $action = trim((string)($_GET['action'] ?? 'summary'));
        if ($action === 'bulk_template') {
            $tenantApps = getTenantLicensedAppsClean($pdo, $tenant_id);
            $officesStmt = $pdo->prepare("SELECT name FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 ORDER BY is_default DESC, name ASC LIMIT 1");
            $officesStmt->execute([$tenant_id]);
            $sampleOffice = $officesStmt->fetchColumn() ?: '';
            echo json_encode([
                'success' => true,
                'columns' => ['first_name', 'last_name', 'email', 'phone', 'role', 'department', 'designation', 'office_name', 'apps', 'password'],
                'sample_rows' => [
                    ['Aarav', 'Sharma', 'aarav@company.com', '+919876543210', 'Sales Associate', 'Sales & Business Dev', 'Business Executive', $sampleOffice, implode(',', $tenantApps ?: ['crm']), 'Welcome@123'],
                    ['Priya', 'Verma', 'priya@company.com', '+919811223344', 'Manager', 'Operations', 'Operations Manager', $sampleOffice, implode(',', $tenantApps ?: ['crm']), ''],
                ],
                'licensed_apps' => $tenantApps,
            ]);
            exit();
        }

        echo json_encode(["success" => true, "data" => buildOrgSetupState($pdo, $tenant_id)]);
        exit();
    }

    if ($method === 'POST') {
        $action = trim((string)($input['action'] ?? ''));
        if ($action === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Action is required."]);
            exit();
        }

        switch ($action) {
            case 'save_company':
                $name = trim((string)($input['name'] ?? ''));
                $currencyName = trim((string)($input['currency_name'] ?? 'Indian Rupee')) ?: 'Indian Rupee';
                $currencySymbol = trim((string)($input['currency_symbol'] ?? '₹')) ?: '₹';
                $softwareName = trim((string)($input['software_name'] ?? ''));

                if ($name === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Organization name is required."]);
                    exit();
                }

                $upd = $pdo->prepare("UPDATE tenants SET name = ?, currency_name = ?, currency_symbol = ? WHERE id = ?");
                $upd->execute([$name, $currencyName, $currencySymbol, $tenant_id]);

                if ($softwareName !== '') {
                    $chkTs = $pdo->prepare("SELECT COUNT(*) FROM tenant_settings WHERE tenant_id = ?");
                    $chkTs->execute([$tenant_id]);
                    if (intval($chkTs->fetchColumn()) > 0) {
                        $pdo->prepare("UPDATE tenant_settings SET software_name = ? WHERE tenant_id = ?")->execute([$softwareName, $tenant_id]);
                    } else {
                        $pdo->prepare("INSERT INTO tenant_settings (tenant_id, software_name) VALUES (?, ?)")->execute([$tenant_id, $softwareName]);
                    }
                }

                echo json_encode(["success" => true, "message" => "Organization profile saved.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'save_smtp':
                $host = trim((string)($input['host'] ?? ''));
                $port = intval($input['port'] ?? 465) ?: 465;
                $encryption = strtolower(trim((string)($input['encryption'] ?? 'ssl')));
                $username = trim((string)($input['username'] ?? ''));
                $password = (string)($input['password'] ?? '');
                $fromName = trim((string)($input['from_name'] ?? ''));
                $fromEmail = trim((string)($input['from_email'] ?? ''));

                if ($host === '' || ($username === '' && $fromEmail === '')) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "SMTP host and username/sender email are required."]);
                    exit();
                }

                $stmt = $pdo->prepare("SELECT tenant_id, password FROM smtp_settings WHERE tenant_id = ? LIMIT 1");
                $stmt->execute([$tenant_id]);
                $existing = $stmt->fetch(PDO::FETCH_ASSOC);
                $finalPass = ($password !== '') ? $password : ($existing['password'] ?? '');
                if ($finalPass === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "SMTP password is required."]);
                    exit();
                }

                if ($existing) {
                    $upd = $pdo->prepare("UPDATE smtp_settings SET host = ?, port = ?, encryption = ?, username = ?, password = ?, from_name = ?, from_email = ? WHERE tenant_id = ?");
                    $upd->execute([$host, $port, $encryption, $username, $finalPass, $fromName, $fromEmail, $tenant_id]);
                } else {
                    $ins = $pdo->prepare("
                        INSERT INTO smtp_settings (tenant_id, host, port, encryption, username, password, from_name, from_email)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                        host = VALUES(host), port = VALUES(port), encryption = VALUES(encryption),
                        username = VALUES(username), password = VALUES(password),
                        from_name = VALUES(from_name), from_email = VALUES(from_email)
                    ");
                    $ins->execute([$tenant_id, $host, $port, $encryption, $username, $finalPass, $fromName, $fromEmail]);
                }

                echo json_encode(["success" => true, "message" => "Organization mail server configured.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'test_smtp':
                $host = trim((string)($input['host'] ?? ''));
                $port = intval($input['port'] ?? 465) ?: 465;
                $encryption = strtolower(trim((string)($input['encryption'] ?? 'ssl')));
                $username = trim((string)($input['username'] ?? ''));
                $password = (string)($input['password'] ?? '');

                if ($password === '') {
                    $pStmt = $pdo->prepare("SELECT password FROM smtp_settings WHERE tenant_id = ? LIMIT 1");
                    $pStmt->execute([$tenant_id]);
                    $savedPass = $pStmt->fetchColumn();
                    if ($savedPass) $password = (string)$savedPass;
                }

                $mail = new PHPMailer(true);
                $mail->isSMTP();
                $mail->Host = $host;
                $mail->SMTPAuth = true;
                $mail->Username = $username;
                $mail->Password = $password;
                if ($encryption === 'ssl' || $port === 465) {
                    $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
                } elseif ($encryption === 'tls' || $port === 587) {
                    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
                } else {
                    $mail->SMTPAutoTLS = false;
                    $mail->SMTPSecure = '';
                }
                $mail->SMTPOptions = [
                    'ssl' => [
                        'verify_peer' => false,
                        'verify_peer_name' => false,
                        'allow_self_signed' => true,
                    ],
                ];
                $mail->Port = $port;
                $mail->Timeout = 10;

                try {
                    if ($mail->smtpConnect()) {
                        $mail->smtpClose();
                        echo json_encode(["success" => true, "message" => "SMTP connection verified successfully."]);
                    } else {
                        http_response_code(400);
                        echo json_encode(["success" => false, "error" => "Unable to connect to SMTP host ({$host}:{$port})."]);
                    }
                } catch (\Throwable $smtpErr) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => $smtpErr->getMessage() ?: "SMTP connection failed."]);
                }
                break;

            case 'send_test_smtp':
                $toEmail = trim((string)($input['to_email'] ?? ''));
                if (!isValidEmail($toEmail)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Enter a valid recipient email address."]);
                    exit();
                }
                try {
                    $mail = getMailer($pdo, $tenant_id);
                    $mail->addAddress($toEmail);
                    $mail->Subject = 'Organization Mail Setup Verified';
                    $mail->isHTML(true);
                    $mail->Body = "<div style='font-family:sans-serif;padding:16px'><h3>Mail Setup Confirmed</h3><p>Your outgoing organization SMTP configuration is working properly.</p></div>";
                    $mail->send();
                    echo json_encode(["success" => true, "message" => "Test email sent to {$toEmail}."]);
                } catch (\Throwable $mailErr) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => $mailErr->getMessage() ?: "Failed to send test email."]);
                }
                break;

            case 'save_department':
                $id = intval($input['id'] ?? 0);
                $name = trim((string)($input['name'] ?? ''));
                $desc = trim((string)($input['description'] ?? ''));
                if ($name === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Department name is required."]);
                    exit();
                }
                $dupStmt = $pdo->prepare("SELECT id FROM hrms_departments WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(?) AND id != ? LIMIT 1");
                $dupStmt->execute([$tenant_id, $name, $id]);
                if ($dupStmt->fetchColumn()) {
                    http_response_code(409);
                    echo json_encode(["success" => false, "error" => "Department '{$name}' already exists."]);
                    exit();
                }
                if ($id > 0) {
                    $pdo->prepare("UPDATE hrms_departments SET name = ?, description = ? WHERE id = ? AND tenant_id = ?")->execute([$name, $desc, $id, $tenant_id]);
                } else {
                    $pdo->prepare("INSERT INTO hrms_departments (tenant_id, name, description) VALUES (?, ?, ?)")->execute([$tenant_id, $name, $desc]);
                }
                echo json_encode(["success" => true, "message" => "Department saved.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'seed_default_departments':
                $names = is_array($input['names'] ?? null) ? $input['names'] : ['Sales & Business Dev', 'Operations', 'Human Resources', 'Finance & Accounts'];
                $chk = $pdo->prepare("SELECT id FROM hrms_departments WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(?) LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO hrms_departments (tenant_id, name, description) VALUES (?, ?, ?)");
                $added = 0;
                foreach ($names as $n) {
                    $clean = trim((string)$n);
                    if ($clean === '') continue;
                    $chk->execute([$tenant_id, $clean]);
                    if (!$chk->fetchColumn()) {
                        $ins->execute([$tenant_id, $clean, 'Added via Organization Setup Wizard']);
                        $added++;
                    }
                }
                echo json_encode(["success" => true, "message" => $added > 0 ? "{$added} starter department(s) added." : "Departments already present.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'delete_department':
                $id = intval($input['id'] ?? 0);
                $pdo->prepare("UPDATE hrms_employees SET department_id = NULL WHERE department_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                $pdo->prepare("DELETE FROM hrms_departments WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                echo json_encode(["success" => true, "message" => "Department removed.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'save_office':
                $id = intval($input['id'] ?? 0);
                $name = trim((string)($input['name'] ?? ''));
                $code = trim((string)($input['code'] ?? '')) ?: null;
                $address = trim((string)($input['address'] ?? '')) ?: null;
                $city = trim((string)($input['city'] ?? '')) ?: null;
                $stateName = trim((string)($input['state'] ?? '')) ?: null;
                $country = trim((string)($input['country'] ?? 'India')) ?: 'India';
                $radius = isset($input['radius_meters']) && $input['radius_meters'] !== '' ? max(10, min(50000, intval($input['radius_meters']))) : 150;
                $isDefault = !empty($input['is_default']) ? 1 : 0;
                $assignUnassigned = !empty($input['assign_unassigned']);

                if ($name === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Office name is required."]);
                    exit();
                }

                $lat = isset($input['latitude']) && $input['latitude'] !== '' ? floatval($input['latitude']) : 28.6139;
                $lng = isset($input['longitude']) && $input['longitude'] !== '' ? floatval($input['longitude']) : 77.2090;
                if (!is_finite($lat) || $lat < -90 || $lat > 90 || !is_finite($lng) || $lng < -180 || $lng > 180) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Valid latitude (-90..90) and longitude (-180..180) are required."]);
                    exit();
                }

                $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_offices WHERE tenant_id = ? AND is_active = 1");
                $cntStmt->execute([$tenant_id]);
                if (intval($cntStmt->fetchColumn()) === 0) {
                    $isDefault = 1;
                }

                if ($isDefault) {
                    $pdo->prepare("UPDATE hrms_offices SET is_default = 0 WHERE tenant_id = ?")->execute([$tenant_id]);
                }

                if ($id > 0) {
                    $upd = $pdo->prepare("UPDATE hrms_offices SET name = ?, code = ?, address = ?, city = ?, state = ?, country = ?, latitude = ?, longitude = ?, radius_meters = ?, is_default = ? WHERE id = ? AND tenant_id = ?");
                    $upd->execute([$name, $code, $address, $city, $stateName, $country, $lat, $lng, $radius, $isDefault, $id, $tenant_id]);
                    $officeId = $id;
                } else {
                    $ins = $pdo->prepare("INSERT INTO hrms_offices (tenant_id, name, code, address, city, state, country, latitude, longitude, radius_meters, is_active, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)");
                    $ins->execute([$tenant_id, $name, $code, $address, $city, $stateName, $country, $lat, $lng, $radius, $isDefault]);
                    $officeId = intval($pdo->lastInsertId());
                }

                if ($assignUnassigned && $officeId > 0) {
                    $pdo->prepare("UPDATE hrms_employees SET office_id = ? WHERE tenant_id = ? AND (office_id IS NULL OR office_id = 0)")->execute([$officeId, $tenant_id]);
                }

                echo json_encode(["success" => true, "message" => "Office location saved.", "office_id" => $officeId, "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'delete_office':
                $id = intval($input['id'] ?? 0);
                $pdo->prepare("UPDATE hrms_offices SET is_active = 0, is_default = 0 WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                $pdo->prepare("UPDATE hrms_employees SET office_id = NULL WHERE office_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                echo json_encode(["success" => true, "message" => "Office location removed.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'save_shift':
                $id = intval($input['id'] ?? 0);
                $name = trim((string)($input['name'] ?? ''));
                if ($name === '') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Shift name is required."]);
                    exit();
                }
                $code = trim((string)($input['code'] ?? '')) ?: strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $name), 0, 6));
                $startTime = trim((string)($input['start_time'] ?? '09:30:00'));
                if (strlen($startTime) === 5) $startTime .= ':00';
                $endTime = trim((string)($input['end_time'] ?? '18:30:00'));
                if (strlen($endTime) === 5) $endTime .= ':00';
                $graceMin = max(0, intval($input['grace_minutes'] ?? 15));
                $halfHrs = max(0.5, floatval($input['half_day_hours'] ?? 4.5));
                $fullHrs = max($halfHrs, floatval($input['full_day_hours'] ?? 8.0));
                $weeklyOffs = trim((string)($input['weekly_offs'] ?? 'Sun')) ?: 'Sun';
                $isNight = !empty($input['is_night_shift']) ? 1 : 0;

                if ($id > 0) {
                    $pdo->prepare("UPDATE hrms_shifts SET name = ?, code = ?, start_time = ?, end_time = ?, grace_minutes = ?, half_day_hours = ?, full_day_hours = ?, weekly_offs = ?, is_night_shift = ?, is_active = 1 WHERE id = ? AND tenant_id = ?")
                        ->execute([$name, $code, $startTime, $endTime, $graceMin, $halfHrs, $fullHrs, $weeklyOffs, $isNight, $id, $tenant_id]);
                } else {
                    $pdo->prepare("INSERT INTO hrms_shifts (tenant_id, name, code, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, weekly_offs, is_night_shift, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
                        ->execute([$tenant_id, $name, $code, $startTime, $endTime, $graceMin, $halfHrs, $fullHrs, $weeklyOffs, $isNight]);
                }
                echo json_encode(["success" => true, "message" => "Work shift saved.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'delete_shift':
                $id = intval($input['id'] ?? 0);
                $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE shift_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                $pdo->prepare("DELETE FROM hrms_shifts WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                echo json_encode(["success" => true, "message" => "Shift deleted.", "state" => buildOrgSetupState($pdo, $tenant_id)]);
                break;

            case 'create_user':
                $first = trim((string)($input['first_name'] ?? ''));
                $last = trim((string)($input['last_name'] ?? ''));
                $email = trim((string)($input['email'] ?? ''));
                $contact = trim((string)($input['contact'] ?? $input['phone'] ?? ''));
                $role = normalizeErpRole($input['role'] ?? 'Employee', 'Employee');
                if ($role === 'Superadmin') $role = 'Employee';
                $password = trim((string)($input['password'] ?? ''));
                $gender = trim((string)($input['gender'] ?? 'Other')) ?: 'Other';
                $officeId = !empty($input['office_id']) ? intval($input['office_id']) : null;
                $deptId = !empty($input['department_id']) ? intval($input['department_id']) : null;
                $sendEmail = !empty($input['send_welcome_email']);

                if ($first === '' || $last === '' || !isValidEmail($email)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "First name, last name, and a valid email are required."]);
                    exit();
                }

                $dup = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1");
                $dup->execute([$email]);
                if ($dup->fetchColumn()) {
                    http_response_code(409);
                    echo json_encode(["success" => false, "error" => "A user with email '{$email}' already exists."]);
                    exit();
                }

                $tState = evaluateTenantTrialState($pdo, $tenant_id);
                if ($tState && $tState['subscription_status'] === 'trialing' && !empty($tState['trial_user_limit']) && $tState['active_users_count'] >= intval($tState['trial_user_limit'])) {
                    http_response_code(402);
                    echo json_encode(["success" => false, "error" => "Free trial seat limit ({$tState['trial_user_limit']}) reached. Please upgrade your plan to add more members."]);
                    exit();
                }

                if ($password === '') $password = generateReadableTempPassword(10);
                $hashed = password_hash($password, PASSWORD_BCRYPT);

                $tenantApps = getTenantLicensedAppsClean($pdo, $tenant_id);
                if (empty($tenantApps)) $tenantApps = ['crm'];
                $requestedApps = is_array($input['assigned_apps'] ?? null) ? sanitizeAssignedApps($input['assigned_apps'], $tenantApps) : $tenantApps;
                $scopedApps = array_values(array_intersect($requestedApps, $tenantApps));
                if (empty($scopedApps)) $scopedApps = $tenantApps;

                $insUser = $pdo->prepare("INSERT INTO users (first_name, last_name, email, contact, gender, password, role, is_active, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)");
                $insUser->execute([$first, $last, $email, $contact, $gender, $hashed, $role, $tenant_id]);
                $newUserId = intval($pdo->lastInsertId());

                $insApp = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
                foreach ($scopedApps as $appId) {
                    $insApp->execute([$newUserId, $appId, $tenant_id]);
                }

                $empId = syncUserToHRMS($pdo, $tenant_id, $email, $first, $last, $contact, $gender, $scopedApps, $newUserId, true, $officeId);
                if ($empId && $deptId) {
                    $pdo->prepare("UPDATE hrms_employees SET department_id = ? WHERE id = ? AND tenant_id = ?")->execute([$deptId, $empId, $tenant_id]);
                }

                $mailSent = false;
                if ($sendEmail) {
                    $resMail = sendWelcomeEmail($pdo, $email, $first, $last, $password, $tenant_id);
                    $mailSent = !empty($resMail['sent']);
                }

                echo json_encode([
                    "success" => true,
                    "message" => "Team member added successfully." . ($mailSent ? " Welcome email sent." : ""),
                    "generated_password" => $password,
                    "state" => buildOrgSetupState($pdo, $tenant_id),
                ]);
                break;

            case 'bulk_users_validate':
                $rows = is_array($input['rows'] ?? null) ? $input['rows'] : [];
                $options = is_array($input['options'] ?? null) ? $input['options'] : [];
                if (empty($rows)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "No rows supplied for validation."]);
                    exit();
                }
                echo json_encode(["success" => true, "data" => validateAndParseBulkUsers($pdo, $tenant_id, $rows, $options)]);
                break;

            case 'bulk_users_commit':
                $rows = is_array($input['rows'] ?? null) ? $input['rows'] : [];
                $options = is_array($input['options'] ?? null) ? $input['options'] : [];
                $sendEmails = !empty($options['send_welcome_emails']);
                if (empty($rows)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "No rows supplied for import."]);
                    exit();
                }

                $parsed = validateAndParseBulkUsers($pdo, $tenant_id, $rows, $options);
                if ($parsed['error_rows'] > 0 && !empty($options['strict_atomic'])) {
                    http_response_code(422);
                    echo json_encode([
                        "success" => false,
                        "error" => "Validation failed on {$parsed['error_rows']} row(s). Fix errors before importing.",
                        "data" => $parsed,
                    ]);
                    exit();
                }

                $validRows = array_values(array_filter($parsed['rows'], fn($r) => !empty($r['valid'])));
                if (empty($validRows)) {
                    http_response_code(422);
                    echo json_encode(["success" => false, "error" => "No valid rows to import.", "data" => $parsed]);
                    exit();
                }

                $tState = evaluateTenantTrialState($pdo, $tenant_id);
                if ($tState && $tState['subscription_status'] === 'trialing' && !empty($tState['trial_user_limit'])) {
                    $remainingSeats = max(0, intval($tState['trial_user_limit']) - intval($tState['active_users_count']));
                    if (count($validRows) > $remainingSeats) {
                        http_response_code(402);
                        echo json_encode(["success" => false, "error" => "Import requires " . count($validRows) . " seat(s), but your trial has only {$remainingSeats} seat(s) remaining."]);
                        exit();
                    }
                }

                $pdo->beginTransaction();
                $createdCount = 0;
                $emailedCount = 0;
                $stmtFindDept = $pdo->prepare("SELECT id FROM hrms_departments WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(?) LIMIT 1");
                $stmtInsDept = $pdo->prepare("INSERT INTO hrms_departments (tenant_id, name, description) VALUES (?, ?, 'Created via Setup Wizard Bulk Import')");
                $stmtFindDesg = $pdo->prepare("SELECT id FROM hrms_designations WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(?) LIMIT 1");
                $stmtInsDesg = $pdo->prepare("INSERT INTO hrms_designations (tenant_id, name, department_id) VALUES (?, ?, ?)");
                $stmtInsUser = $pdo->prepare("INSERT INTO users (first_name, last_name, email, contact, gender, password, role, is_active, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)");
                $stmtInsApp = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");

                foreach ($validRows as $vr) {
                    $d = $vr['normalized'];
                    $plainPwd = $d['password'] !== '' ? $d['password'] : generateReadableTempPassword(10);
                    $hashedPwd = password_hash($plainPwd, PASSWORD_BCRYPT);

                    $stmtInsUser->execute([$d['first_name'], $d['last_name'], $d['email'], $d['phone'], $d['gender'], $hashedPwd, $d['role'], $tenant_id]);
                    $uid = intval($pdo->lastInsertId());

                    foreach ($d['assigned_apps'] as $appId) {
                        $stmtInsApp->execute([$uid, $appId, $tenant_id]);
                    }

                    $deptId = null;
                    if ($d['department'] !== '') {
                        $stmtFindDept->execute([$tenant_id, $d['department']]);
                        $deptId = $stmtFindDept->fetchColumn() ?: null;
                        if (!$deptId) {
                            $stmtInsDept->execute([$tenant_id, $d['department']]);
                            $deptId = intval($pdo->lastInsertId());
                        }
                    }
                    $desgId = null;
                    if ($d['designation'] !== '') {
                        $stmtFindDesg->execute([$tenant_id, $d['designation']]);
                        $desgId = $stmtFindDesg->fetchColumn() ?: null;
                        if (!$desgId) {
                            $stmtInsDesg->execute([$tenant_id, $d['designation'], $deptId]);
                            $desgId = intval($pdo->lastInsertId());
                        }
                    }

                    $empId = syncUserToHRMS($pdo, $tenant_id, $d['email'], $d['first_name'], $d['last_name'], $d['phone'], $d['gender'], $d['assigned_apps'], $uid, true, $d['office_id']);
                    if ($empId && ($deptId || $desgId)) {
                        $pdo->prepare("UPDATE hrms_employees SET department_id = COALESCE(?, department_id), designation_id = COALESCE(?, designation_id) WHERE id = ? AND tenant_id = ?")
                            ->execute([$deptId, $desgId, $empId, $tenant_id]);
                    }

                    $createdCount++;
                    if ($sendEmails) {
                        $mRes = sendWelcomeEmail($pdo, $d['email'], $d['first_name'], $d['last_name'], $plainPwd, $tenant_id);
                        if (!empty($mRes['sent'])) $emailedCount++;
                    }
                }

                $pdo->commit();
                echo json_encode([
                    "success" => true,
                    "message" => "Imported {$createdCount} team member(s) successfully." . ($sendEmails ? " Sent {$emailedCount} welcome email(s)." : ""),
                    "created_count" => $createdCount,
                    "state" => buildOrgSetupState($pdo, $tenant_id),
                ]);
                break;

            default:
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Unsupported setup action '{$action}'."]);
                break;
        }
        exit();
    }

    http_response_code(405);
    echo json_encode(["success" => false, "error" => "Method not allowed."]);
} catch (\Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
}
?>
