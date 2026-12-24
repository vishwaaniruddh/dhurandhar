<?php
// HRMS Dedicated Employee Settings, Profile & Cross-Module Customization API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/validation.php';
require_once __DIR__ . '/../../core/sync_helper.php';
require_once __DIR__ . '/offices_helper.php';
require_once __DIR__ . '/shifts_helper.php';
require_once __DIR__ . '/overtime_helper.php';
require_once __DIR__ . '/employee_settings_helper.php';
require_once __DIR__ . '/payroll_lock_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

ensureUserEmployeeSyncSchema($pdo);
ensureHrmsOfficesAndGeofenceSchema($pdo);
ensureHrmsShiftsSchema($pdo);
ensureOvertimePolicySchema($pdo);
ensureEmployeeModuleSettingsSchema($pdo);
ensureHrmsRevisionAndLockSchema($pdo);

$caller = getCurrentUserContext();
$callerRole = $caller['role'] ?? '';
$callerUid = intval($caller['user_id'] ?? 0);
$is_admin_or_manager = isManagementRole($callerRole);
$is_admin = in_array($callerRole, ['Admin', 'Superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

if (!function_exists('ensureUserLocationSettingsTableStandalone')) {
    function ensureUserLocationSettingsTableStandalone($pdo) {
        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS `user_location_settings` (
                    `user_id` INT PRIMARY KEY,
                    `tenant_id` INT NOT NULL,
                    `tracking_interval_seconds` INT NULL,
                    `min_distance_meters` INT NULL,
                    `tracking_enabled` TINYINT(1) NOT NULL DEFAULT 1,
                    `ping_request_id` VARCHAR(64) NULL,
                    `ping_requested_by` INT NULL,
                    `ping_requested_at` DATETIME NULL,
                    `ping_fulfilled_at` DATETIME NULL,
                    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX `idx_uls_tenant` (`tenant_id`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) {}
    }
}

if (!function_exists('fetchEmployeeAppsForUser')) {
    function fetchEmployeeAppsForUser($pdo, $tenant_id, $uid, $userRole) {
        if (!$uid) return [];
        if ($userRole === 'Superadmin') {
            return ['crm', 'hrms', 'accounting', 'inventory', 'servicedesk'];
        }
        if ($userRole === 'Admin') {
            $tStmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ?");
            $tStmt->execute([$tenant_id]);
            return $tStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
        }
        $aStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ?");
        $aStmt->execute([$uid]);
        return $aStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
    }
}

if (!function_exists('loadEmployeeSettingsBundle')) {
    function loadEmployeeSettingsBundle($pdo, $tenant_id, $empId) {
        $stmt = $pdo->prepare("
            SELECT e.*,
                   d.name AS department_name,
                   des.name AS designation_name,
                   o.name AS office_name,
                   o.address AS office_address,
                   o.radius_meters AS office_radius_meters,
                   u.role AS user_role,
                   COALESCE(u.is_active, 1) AS user_is_active,
                   (SELECT CONCAT(m.first_name, ' ', m.last_name) FROM hrms_employees m WHERE m.id = e.reporting_manager_id LIMIT 1) AS manager_name
            FROM hrms_employees e
            LEFT JOIN hrms_departments d ON e.department_id = d.id
            LEFT JOIN hrms_designations des ON e.designation_id = des.id
            LEFT JOIN hrms_offices o ON e.office_id = o.id AND o.tenant_id = e.tenant_id
            LEFT JOIN users u ON e.user_id = u.id
            WHERE e.id = ? AND e.tenant_id = ? AND (u.id IS NULL OR u.tenant_id = e.tenant_id)
            LIMIT 1
        ");
        $stmt->execute([$empId, $tenant_id]);
        $employee = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$employee) {
            return null;
        }

        $uid = !empty($employee['user_id']) ? intval($employee['user_id']) : null;
        $employee['user_id'] = $uid;
        $employee['has_login'] = ($uid !== null);
        $employee['user_is_active'] = isset($employee['user_is_active']) ? intval($employee['user_is_active']) : ($uid ? 1 : 0);
        $employee['user_apps'] = fetchEmployeeAppsForUser($pdo, $tenant_id, $uid, $employee['user_role'] ?? '');

        $bankStmt = $pdo->prepare("SELECT * FROM hrms_employee_bank_details WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
        $bankStmt->execute([$empId, $tenant_id]);
        $employee['bank_details'] = $bankStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        $policy = getOvertimePolicy($pdo, $tenant_id);
        $otSettings = getEmployeeOvertimeSettings($pdo, $tenant_id, $empId, $policy);
        $otEligibility = evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, $empId, date('Y-m-d'), $policy);
        $moduleSettings = getEmployeeModuleSettings($pdo, $tenant_id, $empId);
        $effectiveShift = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $empId, date('Y-m-d'));

        $rostersStmt = $pdo->prepare("
            SELECT r.*, s.name AS shift_name, s.code AS shift_code, s.start_time, s.end_time, s.grace_minutes, s.weekly_offs
            FROM hrms_shift_rosters r
            JOIN hrms_shifts s ON r.shift_id = s.id AND s.tenant_id = r.tenant_id
            WHERE r.tenant_id = ? AND r.employee_id = ?
            ORDER BY r.effective_from DESC, r.id DESC
        ");
        $rostersStmt->execute([$tenant_id, $empId]);
        $rosters = $rostersStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        ensureUserLocationSettingsTableStandalone($pdo);
        $locationSettings = [
            'tracking_interval_seconds' => null,
            'min_distance_meters' => null,
            'tracking_enabled' => true,
        ];
        if ($uid) {
            try {
                $uls = $pdo->prepare("SELECT tracking_interval_seconds, min_distance_meters, tracking_enabled FROM user_location_settings WHERE user_id = ? AND tenant_id = ? LIMIT 1");
                $uls->execute([$uid, $tenant_id]);
                $uRow = $uls->fetch(PDO::FETCH_ASSOC);
                if ($uRow) {
                    $locationSettings = [
                        'tracking_interval_seconds' => $uRow['tracking_interval_seconds'] !== null ? intval($uRow['tracking_interval_seconds']) : null,
                        'min_distance_meters' => $uRow['min_distance_meters'] !== null ? intval($uRow['min_distance_meters']) : null,
                        'tracking_enabled' => !isset($uRow['tracking_enabled']) || !empty($uRow['tracking_enabled']),
                    ];
                }
            } catch (\Throwable $e) {}
        }

        $tenantTracking = [
            'tracking_interval_seconds' => 300,
            'min_distance_meters' => 25,
            'gps_mandatory' => true,
            'working_hours_only' => true,
            'working_hours_start' => '09:30:00',
            'working_hours_end' => '18:30:00',
        ];
        try {
            $tls = $pdo->prepare("SELECT tracking_interval_seconds, min_distance_meters, gps_mandatory, working_hours_only, working_hours_start, working_hours_end FROM tenant_location_settings WHERE tenant_id = ? LIMIT 1");
            $tls->execute([$tenant_id]);
            $tRow = $tls->fetch(PDO::FETCH_ASSOC);
            if ($tRow) {
                $tenantTracking = [
                    'tracking_interval_seconds' => intval($tRow['tracking_interval_seconds'] ?? 300),
                    'min_distance_meters' => intval($tRow['min_distance_meters'] ?? 25),
                    'gps_mandatory' => !empty($tRow['gps_mandatory']),
                    'working_hours_only' => !empty($tRow['working_hours_only']),
                    'working_hours_start' => $tRow['working_hours_start'] ?: '09:30:00',
                    'working_hours_end' => $tRow['working_hours_end'] ?: '18:30:00',
                ];
            }
        } catch (\Throwable $e) {}

        $curYear = intval(date('Y'));
        try {
            $colPaid = $pdo->query("SHOW COLUMNS FROM hrms_leave_types LIKE 'is_paid'")->fetch();
            if (!$colPaid) {
                $pdo->exec("ALTER TABLE hrms_leave_types ADD COLUMN is_paid TINYINT(1) NOT NULL DEFAULT 1 AFTER default_days");
            }
        } catch (\Throwable $e) {}
        $leaveStmt = $pdo->prepare("
            SELECT lt.id AS leave_type_id, lt.name AS leave_type_name, lt.default_days,
                   1 AS is_paid,
                   MAX(lb.id) AS balance_id,
                   COALESCE(MAX(lb.allocated), lt.default_days) AS allocated,
                   COALESCE(MAX(lb.used), 0) AS used,
                   COALESCE(MAX(lb.remaining), lt.default_days) AS remaining
            FROM hrms_leave_types lt
            LEFT JOIN hrms_leave_balances lb
              ON lb.leave_type_id = lt.id AND lb.employee_id = ? AND lb.year = ? AND lb.tenant_id = lt.tenant_id
            WHERE lt.tenant_id = ?
            GROUP BY lt.id, lt.name, lt.default_days
            ORDER BY lt.name ASC
        ");
        $leaveStmt->execute([$empId, $curYear, $tenant_id]);
        $leaveBalances = $leaveStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $salaryStmt = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
        $salaryStmt->execute([$empId, $tenant_id]);
        $salaryStructure = $salaryStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        $revisions = [];
        try {
            $revStmt = $pdo->prepare("SELECT * FROM hrms_salary_revisions WHERE employee_id = ? AND tenant_id = ? ORDER BY effective_date DESC, id DESC LIMIT 10");
            $revStmt->execute([$empId, $tenant_id]);
            $revisions = $revStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {}

        $assignedAssets = [];
        try {
            $assetStmt = $pdo->prepare("
                SELECT aa.id AS assignment_id, aa.asset_id, aa.assigned_date, aa.expected_return_date, aa.actual_return_date, aa.ack_status,
                       a.asset_code, a.brand_model AS asset_name, a.category, a.serial_number, a.status AS asset_status
                FROM hrms_asset_assignments aa
                JOIN hrms_assets a ON aa.asset_id = a.id
                WHERE aa.employee_id = ? AND aa.tenant_id = ? AND aa.actual_return_date IS NULL
                ORDER BY aa.assigned_date DESC, aa.id DESC
            ");
            $assetStmt->execute([$empId, $tenant_id]);
            $assignedAssets = $assetStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {}

        $offices = $pdo->prepare("SELECT id, name, address, radius_meters FROM hrms_offices WHERE tenant_id = ? ORDER BY name ASC");
        $offices->execute([$tenant_id]);
        $depts = $pdo->prepare("SELECT id, name FROM hrms_departments WHERE tenant_id = ? ORDER BY name ASC");
        $depts->execute([$tenant_id]);
        $desigs = $pdo->prepare("SELECT id, name, department_id FROM hrms_designations WHERE tenant_id = ? ORDER BY name ASC");
        $desigs->execute([$tenant_id]);
        $shifts = $pdo->prepare("SELECT id, name, code, start_time, end_time, grace_minutes, weekly_offs FROM hrms_shifts WHERE tenant_id = ? AND is_active = 1 ORDER BY name ASC");
        $shifts->execute([$tenant_id]);
        $mgrs = $pdo->prepare("SELECT id, emp_code, first_name, last_name FROM hrms_employees WHERE tenant_id = ? AND COALESCE(status, 'Active') != 'Terminated' AND id != ? ORDER BY first_name ASC");
        $mgrs->execute([$tenant_id, $empId]);

        return [
            'employee' => $employee,
            'module_settings' => $moduleSettings,
            'overtime_settings' => $otSettings,
            'overtime_policy' => $policy,
            'overtime_eligibility' => $otEligibility,
            'effective_shift' => $effectiveShift,
            'rosters' => $rosters,
            'location_settings' => $locationSettings,
            'tenant_tracking_defaults' => $tenantTracking,
            'leave_balances' => $leaveBalances,
            'leave_year' => $curYear,
            'salary_structure' => $salaryStructure,
            'salary_revisions' => $revisions,
            'assigned_assets' => $assignedAssets,
            'references' => [
                'offices' => $offices->fetchAll(PDO::FETCH_ASSOC) ?: [],
                'departments' => $depts->fetchAll(PDO::FETCH_ASSOC) ?: [],
                'designations' => $desigs->fetchAll(PDO::FETCH_ASSOC) ?: [],
                'shifts' => $shifts->fetchAll(PDO::FETCH_ASSOC) ?: [],
                'managers' => $mgrs->fetchAll(PDO::FETCH_ASSOC) ?: [],
            ],
        ];
    }
}

switch ($method) {
    case 'GET':
        $empId = intval($_GET['employee_id'] ?? $_GET['id'] ?? 0);
        if ($empId <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "employee_id is required."]);
            exit;
        }
        if (!$is_admin_or_manager && $empId !== $current_emp_id) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to view another employee's settings."]);
            exit;
        }

        $bundle = loadEmployeeSettingsBundle($pdo, $tenant_id, $empId);
        if (!$bundle) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found."]);
            exit;
        }

        echo json_encode(["success" => true, "data" => $bundle]);
        break;

    case 'POST':
    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins or Managers can modify employee settings."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $empId = intval($input['employee_id'] ?? $_GET['employee_id'] ?? $_GET['id'] ?? 0);
        if ($empId <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "employee_id is required."]);
            exit;
        }

        $curStmt = $pdo->prepare("SELECT * FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $curStmt->execute([$empId, $tenant_id]);
        $curEmp = $curStmt->fetch(PDO::FETCH_ASSOC);
        if (!$curEmp) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found."]);
            exit;
        }

        // Handle dedicated roster deletion action
        if ($action === 'delete_roster' || !empty($input['delete_roster_id'])) {
            $rid = intval($input['delete_roster_id'] ?? $_GET['roster_id'] ?? 0);
            if ($rid > 0) {
                $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE id = ? AND employee_id = ? AND tenant_id = ?")
                    ->execute([$rid, $empId, $tenant_id]);
            }
            $bundle = loadEmployeeSettingsBundle($pdo, $tenant_id, $empId);
            echo json_encode(["success" => true, "message" => "Shift roster assignment removed.", "data" => $bundle]);
            exit;
        }

        // 1. Profile & Bank & Access updates (if profile / access fields sent)
        $profileData = isset($input['profile']) && is_array($input['profile']) ? $input['profile'] : $input;
        $allowedProfile = ['first_name', 'last_name', 'email', 'phone', 'gender', 'dob', 'blood_group', 'address', 'department_id', 'office_id', 'designation_id', 'date_of_joining', 'employment_type', 'reporting_manager_id', 'status'];

        $hasProfileField = false;
        foreach ($allowedProfile as $pf) {
            if (array_key_exists($pf, $profileData)) {
                $hasProfileField = true;
                break;
            }
        }

        if ($hasProfileField) {
            if (array_key_exists('email', $profileData) && trim((string)$profileData['email']) !== '') {
                $incomingEmail = trim((string)$profileData['email']);
                if (!filter_var($incomingEmail, FILTER_VALIDATE_EMAIL)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid Email address format."]);
                    exit;
                }
                $dupEmp = $pdo->prepare("SELECT id, emp_code, first_name, last_name FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND tenant_id = ? AND id != ? LIMIT 1");
                $dupEmp->execute([$incomingEmail, $tenant_id, $empId]);
                if ($dup = $dupEmp->fetch(PDO::FETCH_ASSOC)) {
                    http_response_code(409);
                    echo json_encode(["success" => false, "error" => "Email already assigned to {$dup['emp_code']} — {$dup['first_name']} {$dup['last_name']}."]);
                    exit;
                }
                $uEmailStmt = $pdo->prepare("SELECT id, tenant_id, role FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1");
                $uEmailStmt->execute([$incomingEmail]);
                if ($uRow = $uEmailStmt->fetch(PDO::FETCH_ASSOC)) {
                    $curUid = intval($curEmp['user_id'] ?? 0);
                    $uTid = $uRow['tenant_id'] !== null ? intval($uRow['tenant_id']) : null;
                    if (!($uRow['role'] === 'Superadmin' && $uTid === null) && $uTid !== null && $uTid !== intval($tenant_id)) {
                        http_response_code(409);
                        echo json_encode(["success" => false, "error" => "This email belongs to another workspace."]);
                        exit;
                    }
                    if ($curUid > 0 && intval($uRow['id']) !== $curUid) {
                        http_response_code(409);
                        echo json_encode(["success" => false, "error" => "This email belongs to another user account."]);
                        exit;
                    }
                }
            }

            if (array_key_exists('phone', $profileData) && trim((string)$profileData['phone']) !== '' && !isValidPhone($profileData['phone'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Phone Number format. Must be 7-15 digits."]);
                exit;
            }

            $fields = [];
            $params = [];
            foreach ($allowedProfile as $pf) {
                if (array_key_exists($pf, $profileData)) {
                    $val = $profileData[$pf];
                    if (in_array($pf, ['dob', 'department_id', 'office_id', 'designation_id', 'date_of_joining', 'reporting_manager_id', 'email', 'phone'], true) && ($val === '' || $val === null)) {
                        $val = null;
                    }
                    if ($pf === 'reporting_manager_id' && $val !== null && intval($val) === $empId) {
                        $val = null;
                    }
                    if ($pf === 'office_id' && $val !== null) {
                        $oChk = $pdo->prepare("SELECT id FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
                        $oChk->execute([intval($val), $tenant_id]);
                        $val = $oChk->fetch() ? intval($val) : null;
                    }
                    $fields[] = "$pf = ?";
                    $params[] = $val;
                }
            }
            if (!empty($fields)) {
                $params[] = $empId;
                $params[] = $tenant_id;
                $pdo->prepare("UPDATE hrms_employees SET " . implode(', ', $fields) . " WHERE id = ? AND tenant_id = ?")->execute($params);
            }
        }

        // Bank details
        $bankData = isset($profileData['bank_details']) && is_array($profileData['bank_details']) ? $profileData['bank_details'] : $profileData;
        if (array_key_exists('bank_name', $bankData) || array_key_exists('account_number', $bankData) || array_key_exists('ifsc_code', $bankData) || array_key_exists('pan_number', $bankData)) {
            $chkBank = $pdo->prepare("SELECT id FROM hrms_employee_bank_details WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $chkBank->execute([$empId, $tenant_id]);
            if ($chkBank->fetch()) {
                $pdo->prepare("UPDATE hrms_employee_bank_details SET bank_name = ?, account_number = ?, ifsc_code = ?, pan_number = ? WHERE employee_id = ? AND tenant_id = ?")
                    ->execute([$bankData['bank_name'] ?? '', $bankData['account_number'] ?? '', $bankData['ifsc_code'] ?? '', $bankData['pan_number'] ?? '', $empId, $tenant_id]);
            } else {
                $pdo->prepare("INSERT INTO hrms_employee_bank_details (employee_id, bank_name, account_number, ifsc_code, pan_number, tenant_id) VALUES (?, ?, ?, ?, ?, ?)")
                    ->execute([$empId, $bankData['bank_name'] ?? '', $bankData['account_number'] ?? '', $bankData['ifsc_code'] ?? '', $bankData['pan_number'] ?? '', $tenant_id]);
            }
        }

        // Login / Role / App Permissions
        $accessData = isset($input['access']) && is_array($input['access']) ? $input['access'] : $profileData;
        if (!empty($accessData['user_password']) && strlen((string)$accessData['user_password']) < 6) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Login password must be at least 6 characters."]);
            exit;
        }
        $hasAccessChange = array_key_exists('create_login', $accessData)
            || array_key_exists('user_role', $accessData)
            || array_key_exists('assigned_apps', $accessData)
            || array_key_exists('user_is_active', $accessData)
            || !empty($accessData['user_password'])
            || array_key_exists('status', $profileData)
            || array_key_exists('reporting_manager_id', $profileData);

        if ($hasAccessChange) {
            $eFreshStmt = $pdo->prepare("SELECT id, user_id, first_name, last_name, email, phone, gender, status, reporting_manager_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
            $eFreshStmt->execute([$empId, $tenant_id]);
            $empFresh = $eFreshStmt->fetch(PDO::FETCH_ASSOC);

            if ($empFresh) {
                $wantsCreateLogin = !empty($accessData['create_login']);
                $hasRoleOrAppEdits = array_key_exists('user_role', $accessData) || array_key_exists('assigned_apps', $accessData) || !empty($accessData['user_password']);

                $explicitIsActive = null;
                if (array_key_exists('user_is_active', $accessData)) {
                    $explicitIsActive = !empty($accessData['user_is_active']);
                } elseif (array_key_exists('status', $profileData)) {
                    $explicitIsActive = !in_array($empFresh['status'], ['Terminated', 'Resigned'], true);
                }

                if ($wantsCreateLogin && empty($empFresh['email'])) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Work Email is required before enabling portal login."]);
                    exit;
                }

                if ($wantsCreateLogin || $hasRoleOrAppEdits || $explicitIsActive !== null) {
                    $prov = provisionEmployeeUserAccount(
                        $pdo,
                        $tenant_id,
                        $empFresh['id'],
                        $empFresh['email'],
                        $empFresh['first_name'],
                        $empFresh['last_name'],
                        $empFresh['phone'],
                        $empFresh['gender'],
                        [
                            'create_login' => $wantsCreateLogin,
                            'sync_role_and_apps' => $hasRoleOrAppEdits,
                            'role' => $accessData['user_role'] ?? 'Employee',
                            'assigned_apps' => $accessData['assigned_apps'] ?? null,
                            'password' => $accessData['user_password'] ?? '',
                            'caller_role' => $callerRole,
                            'is_active' => $explicitIsActive,
                        ]
                    );
                    if (!empty($prov['status']) && $prov['status'] === 'conflict_other_tenant') {
                        http_response_code(409);
                        echo json_encode(["success" => false, "error" => $prov['error']]);
                        exit;
                    }
                    if ($explicitIsActive === false) {
                        setEmployeeLinkedUserActiveState($pdo, $tenant_id, $empFresh['id'], false);
                    }
                }

                if (array_key_exists('reporting_manager_id', $profileData) && !empty($empFresh['user_id'])) {
                    $mgrUid = null;
                    if (!empty($empFresh['reporting_manager_id'])) {
                        $mUidStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
                        $mUidStmt->execute([intval($empFresh['reporting_manager_id']), $tenant_id]);
                        $foundMUid = $mUidStmt->fetchColumn();
                        if ($foundMUid && intval($foundMUid) !== intval($empFresh['user_id'])) {
                            $mgrUid = intval($foundMUid);
                        }
                    }
                    $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?")
                        ->execute([$mgrUid, intval($empFresh['user_id']), $tenant_id]);
                }
            }
        }

        // 2. Overtime Custom Multiplier & Eligibility Overrides
        if (isset($input['overtime']) && is_array($input['overtime'])) {
            $ot = $input['overtime'];
            $eligOv = in_array($ot['ot_eligible_override'] ?? 'inherit', ['inherit', 'allow', 'block'], true)
                ? $ot['ot_eligible_override']
                : 'inherit';

            $toNullablePositiveFloat = function ($val, $min = 0.01) {
                if ($val === '' || $val === null) return null;
                $f = floatval($val);
                return ($f >= $min) ? round($f, 2) : null;
            };
            $toNullableNonNegFloat = function ($val) {
                if ($val === '' || $val === null) return null;
                return max(0.0, round(floatval($val), 2));
            };

            $stdMult = $toNullablePositiveFloat($ot['ot_standard_multiplier'] ?? null, 0.1);
            $wkdMult = $toNullablePositiveFloat($ot['ot_weekend_holiday_multiplier'] ?? null, 0.1);
            $hourlyOv = $toNullablePositiveFloat($ot['ot_hourly_rate_override'] ?? null, 1.0);
            $maxDaily = $toNullableNonNegFloat($ot['ot_max_daily_hours'] ?? null);
            $maxMonthly = $toNullableNonNegFloat($ot['ot_max_monthly_hours'] ?? null);
            $otNotes = trim((string)($ot['notes'] ?? ''));

            $pdo->prepare("
                INSERT INTO hrms_overtime_employee_settings
                    (tenant_id, employee_id, ot_eligible_override, ot_standard_multiplier, ot_weekend_holiday_multiplier,
                     ot_hourly_rate_override, ot_max_daily_hours, ot_max_monthly_hours, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    ot_eligible_override = VALUES(ot_eligible_override),
                    ot_standard_multiplier = VALUES(ot_standard_multiplier),
                    ot_weekend_holiday_multiplier = VALUES(ot_weekend_holiday_multiplier),
                    ot_hourly_rate_override = VALUES(ot_hourly_rate_override),
                    ot_max_daily_hours = VALUES(ot_max_daily_hours),
                    ot_max_monthly_hours = VALUES(ot_max_monthly_hours),
                    notes = VALUES(notes)
            ")->execute([$tenant_id, $empId, $eligOv, $stdMult, $wkdMult, $hourlyOv, $maxDaily, $maxMonthly, $otNotes]);
        }

        // 3. Cross-Module Policies (Geofence / WFH / Work Updates / Payroll Hold / Auto OT)
        if (isset($input['module_policies']) && is_array($input['module_policies'])) {
            $mp = $input['module_policies'];
            $geofenceExempt = !empty($mp['geofence_exempt']) ? 1 : 0;
            $wfhOverride = in_array($mp['wfh_allowed_override'] ?? 'inherit', ['inherit', 'allow', 'block'], true)
                ? $mp['wfh_allowed_override']
                : 'inherit';
            $wuExempt = !empty($mp['work_updates_exempt']) ? 1 : 0;
            $wuInterval = ($mp['work_update_interval_override'] !== '' && $mp['work_update_interval_override'] !== null && intval($mp['work_update_interval_override']) > 0)
                ? intval($mp['work_update_interval_override'])
                : null;
            $payrollHold = !empty($mp['payroll_hold']) ? 1 : 0;
            $autoDetectExempt = !empty($mp['auto_detect_ot_exempt']) ? 1 : 0;
            $mpNotes = trim((string)($mp['notes'] ?? ''));

            $pdo->prepare("
                INSERT INTO hrms_employee_module_settings
                    (tenant_id, employee_id, geofence_exempt, wfh_allowed_override, work_updates_exempt,
                     work_update_interval_override, payroll_hold, auto_detect_ot_exempt, notes, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    geofence_exempt = VALUES(geofence_exempt),
                    wfh_allowed_override = VALUES(wfh_allowed_override),
                    work_updates_exempt = VALUES(work_updates_exempt),
                    work_update_interval_override = VALUES(work_update_interval_override),
                    payroll_hold = VALUES(payroll_hold),
                    auto_detect_ot_exempt = VALUES(auto_detect_ot_exempt),
                    notes = VALUES(notes),
                    updated_by = VALUES(updated_by)
            ")->execute([$tenant_id, $empId, $geofenceExempt, $wfhOverride, $wuExempt, $wuInterval, $payrollHold, $autoDetectExempt, $mpNotes, $callerUid ?: null]);
        }

        // 4. Shift Roster Assignment
        if (isset($input['shift_assignment']) && is_array($input['shift_assignment']) && !empty($input['shift_assignment']['shift_id'])) {
            $sa = $input['shift_assignment'];
            $shiftId = intval($sa['shift_id']);
            $effFrom = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($sa['effective_from'] ?? '')) ? $sa['effective_from'] : date('Y-m-d');
            $effTo = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($sa['effective_to'] ?? '')) ? $sa['effective_to'] : null;
            $dow = trim((string)($sa['day_of_week'] ?? '')) ?: null;
            $sNotes = trim((string)($sa['notes'] ?? 'Assigned from Employee Settings'));

            $chkShift = $pdo->prepare("SELECT id FROM hrms_shifts WHERE id = ? AND tenant_id = ? LIMIT 1");
            $chkShift->execute([$shiftId, $tenant_id]);
            if ($chkShift->fetch()) {
                $pdo->prepare("
                    INSERT INTO hrms_shift_rosters (tenant_id, employee_id, shift_id, effective_from, effective_to, day_of_week, notes)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                ")->execute([$tenant_id, $empId, $shiftId, $effFrom, $effTo, $dow, $sNotes]);
            }
        }

        // 5. GPS Tracking Schedule Override
        if (isset($input['tracking']) && is_array($input['tracking'])) {
            $tr = $input['tracking'];
            $uStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
            $uStmt->execute([$empId, $tenant_id]);
            $targetUid = intval($uStmt->fetchColumn() ?: 0);
            if ($targetUid > 0) {
                ensureUserLocationSettingsTableStandalone($pdo);
                $interval = ($tr['tracking_interval_seconds'] !== '' && $tr['tracking_interval_seconds'] !== null && intval($tr['tracking_interval_seconds']) > 0)
                    ? max(10, intval($tr['tracking_interval_seconds']))
                    : null;
                $minDist = ($tr['min_distance_meters'] !== '' && $tr['min_distance_meters'] !== null && intval($tr['min_distance_meters']) >= 0)
                    ? intval($tr['min_distance_meters'])
                    : null;
                $enabled = array_key_exists('tracking_enabled', $tr) ? (!empty($tr['tracking_enabled']) ? 1 : 0) : 1;

                $pdo->prepare("
                    INSERT INTO user_location_settings (user_id, tenant_id, tracking_interval_seconds, min_distance_meters, tracking_enabled)
                    VALUES (?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                        tracking_interval_seconds = VALUES(tracking_interval_seconds),
                        min_distance_meters = VALUES(min_distance_meters),
                        tracking_enabled = VALUES(tracking_enabled)
                ")->execute([$targetUid, $tenant_id, $interval, $minDist, $enabled]);
            }
        }

        // 6. Leave Balances Adjustments
        if (isset($input['leave_balances']) && is_array($input['leave_balances'])) {
            $curYear = intval($input['leave_year'] ?? date('Y'));
            $chkLb = $pdo->prepare("SELECT id FROM hrms_leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = ? AND tenant_id = ? LIMIT 1");
            $updLb = $pdo->prepare("UPDATE hrms_leave_balances SET allocated = ?, used = ?, remaining = ? WHERE id = ? AND tenant_id = ?");
            $insLb = $pdo->prepare("INSERT INTO hrms_leave_balances (employee_id, leave_type_id, year, allocated, used, remaining, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");

            foreach ($input['leave_balances'] as $lb) {
                $ltId = intval($lb['leave_type_id'] ?? 0);
                if ($ltId <= 0) continue;
                $allocated = max(0, floatval($lb['allocated'] ?? 0));
                $used = max(0, floatval($lb['used'] ?? 0));
                $remaining = max(0, $allocated - $used);
                $chkLb->execute([$empId, $ltId, $curYear, $tenant_id]);
                $existId = $chkLb->fetchColumn();
                if ($existId) {
                    $updLb->execute([$allocated, $used, $remaining, $existId, $tenant_id]);
                } else {
                    $insLb->execute([$empId, $ltId, $curYear, $allocated, $used, $remaining, $tenant_id]);
                }
            }
        }

        // 7. Salary Structure Update + Revision Audit
        if (isset($input['salary']) && is_array($input['salary'])) {
            $sal = $input['salary'];
            $basic = max(0, floatval($sal['basic'] ?? 0));
            $hra = max(0, floatval($sal['hra'] ?? 0));
            $da = max(0, floatval($sal['da'] ?? 0));
            $special = max(0, floatval($sal['special_allowance'] ?? 0));
            $pf = max(0, floatval($sal['pf_deduction'] ?? 0));
            $esi = max(0, floatval($sal['esi_deduction'] ?? 0));
            $tax = max(0, floatval($sal['tax_deduction'] ?? 0));
            $otherDed = max(0, floatval($sal['other_deductions'] ?? 0));

            $gross = $basic + $hra + $da + $special;
            $netSalary = max(0, round($gross - ($pf + $esi + $tax + $otherDed), 2));
            $ctcMonthly = (!empty($sal['ctc_monthly']) && floatval($sal['ctc_monthly']) > 0) ? round(floatval($sal['ctc_monthly']), 2) : round($gross, 2);
            $ctcAnnual = (!empty($sal['ctc_annual']) && floatval($sal['ctc_annual']) > 0) ? round(floatval($sal['ctc_annual']), 2) : round($ctcMonthly * 12, 2);

            $existStmt = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $existStmt->execute([$empId, $tenant_id]);
            $existingStruct = $existStmt->fetch(PDO::FETCH_ASSOC);

            $revMeta = [
                'effective_date' => $sal['effective_date'] ?? date('Y-m-d'),
                'revision_type' => $sal['revision_type'] ?? '',
                'reason' => $sal['reason'] ?? 'Updated from Employee Settings',
            ];
            $newStructData = [
                'ctc_annual' => $ctcAnnual,
                'net_salary' => $netSalary,
                'breakdown_json' => $existingStruct['breakdown_json'] ?? null,
            ];

            if ($existingStruct) {
                $pdo->prepare("
                    UPDATE hrms_salary_structures
                    SET ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?,
                        pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ?
                    WHERE id = ? AND tenant_id = ?
                ")->execute([$ctcAnnual, $ctcMonthly, $basic, $hra, $da, $special, $pf, $esi, $tax, $otherDed, $netSalary, $existingStruct['id'], $tenant_id]);
                recordSalaryRevisionIfChanged($pdo, $tenant_id, $empId, $existingStruct, $newStructData, $callerUid, $revMeta);
            } else {
                $pdo->prepare("
                    INSERT INTO hrms_salary_structures
                        (employee_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance,
                         pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, tenant_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ")->execute([$empId, $ctcAnnual, $ctcMonthly, $basic, $hra, $da, $special, $pf, $esi, $tax, $otherDed, $netSalary, $tenant_id]);
                recordSalaryRevisionIfChanged($pdo, $tenant_id, $empId, null, $newStructData, $callerUid, $revMeta);
            }
        }

        $bundle = loadEmployeeSettingsBundle($pdo, $tenant_id, $empId);
        echo json_encode([
            "success" => true,
            "message" => "Employee settings saved.",
            "data" => $bundle,
        ]);
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins or Managers can delete employees."]);
            exit;
        }

        $empId = intval($_GET['employee_id'] ?? $_GET['id'] ?? 0);
        $mode = strtolower(trim((string)($_GET['mode'] ?? 'soft')));
        $deleteUser = !empty($_GET['delete_user']);

        if ($empId <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "employee_id is required."]);
            exit;
        }

        if ($empId === $current_emp_id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "You cannot delete or terminate your own employee profile."]);
            exit;
        }

        $empStmt = $pdo->prepare("SELECT id, user_id, first_name, last_name FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $empStmt->execute([$empId, $tenant_id]);
        $empRow = $empStmt->fetch(PDO::FETCH_ASSOC);
        if (!$empRow) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee not found."]);
            exit;
        }

        if ($mode !== 'permanent') {
            $pdo->prepare("UPDATE hrms_employees SET status = 'Terminated' WHERE id = ? AND tenant_id = ?")
                ->execute([$empId, $tenant_id]);
            setEmployeeLinkedUserActiveState($pdo, $tenant_id, $empId, false);
            echo json_encode([
                "success" => true,
                "mode" => "soft",
                "message" => "Employee terminated and login deactivated.",
            ]);
            exit;
        }

        if (!$is_admin) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins can permanently delete employee records."]);
            exit;
        }

        $linkedUid = !empty($empRow['user_id']) ? intval($empRow['user_id']) : 0;
        $pdo->beginTransaction();
        try {
            // Unlink subordinates first
            $pdo->prepare("UPDATE hrms_employees SET reporting_manager_id = NULL WHERE reporting_manager_id = ? AND tenant_id = ?")
                ->execute([$empId, $tenant_id]);

            // Remove employee-scoped HRMS tables cleanly
            $empTables = [
                'hrms_employee_bank_details',
                'hrms_employee_module_settings',
                'hrms_overtime_employee_settings',
                'hrms_shift_rosters',
                'hrms_leave_balances',
                'hrms_leave_requests',
                'hrms_attendance',
                'hrms_attendance_regularizations',
                'hrms_overtime',
                'hrms_expenses',
                'hrms_loans',
                'hrms_salary_structures',
                'hrms_salary_revisions',
                'hrms_payroll_runs',
                'hrms_asset_assignments',
                'hrms_work_updates',
            ];
            foreach ($empTables as $tbl) {
                try {
                    $pdo->prepare("DELETE FROM `$tbl` WHERE employee_id = ? AND tenant_id = ?")->execute([$empId, $tenant_id]);
                } catch (\Throwable $e) {}
            }

            if ($linkedUid > 0) {
                try {
                    $pdo->prepare("DELETE FROM user_location_settings WHERE user_id = ? AND tenant_id = ?")->execute([$linkedUid, $tenant_id]);
                } catch (\Throwable $e) {}
                $pdo->prepare("UPDATE users SET reports_to_user_id = NULL WHERE reports_to_user_id = ? AND tenant_id = ?")
                    ->execute([$linkedUid, $tenant_id]);
                if ($deleteUser && $linkedUid !== $callerUid) {
                    $uChk = $pdo->prepare("SELECT role FROM users WHERE id = ? AND tenant_id = ? LIMIT 1");
                    $uChk->execute([$linkedUid, $tenant_id]);
                    $uRole = $uChk->fetchColumn();
                    if ($uRole && $uRole !== 'Superadmin') {
                        try {
                            $pdo->prepare("DELETE FROM user_apps WHERE user_id = ?")->execute([$linkedUid]);
                        } catch (\Throwable $e) {}
                        $pdo->prepare("DELETE FROM users WHERE id = ? AND tenant_id = ?")->execute([$linkedUid, $tenant_id]);
                    }
                } else {
                    $pdo->prepare("UPDATE users SET is_active = 0 WHERE id = ? AND tenant_id = ?")->execute([$linkedUid, $tenant_id]);
                }
            }

            $pdo->prepare("DELETE FROM hrms_employees WHERE id = ? AND tenant_id = ?")->execute([$empId, $tenant_id]);
            $pdo->commit();

            echo json_encode([
                "success" => true,
                "mode" => "permanent",
                "message" => "Employee record permanently deleted.",
            ]);
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Permanent delete failed: " . $e->getMessage()]);
        }
        break;
}
?>
