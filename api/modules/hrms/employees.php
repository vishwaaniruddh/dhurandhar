<?php
// HRMS Employees API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/validation.php';
require_once __DIR__ . '/../../core/sync_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureUserEmployeeSyncSchema($pdo);
backfillEmployeeUserLinks($pdo, $tenant_id);

function attachEmployeeUserMetadata(&$rows, $pdo, $tenant_id) {
    if (empty($rows)) return;
    $userIds = [];
    foreach ($rows as $r) {
        if (!empty($r['user_id'])) {
            $userIds[] = intval($r['user_id']);
        }
    }
    $userIds = array_values(array_unique($userIds));
    $appsByUser = [];
    $tenantApps = null;

    if (!empty($userIds)) {
        $placeholders = implode(',', array_fill(0, count($userIds), '?'));
        $appStmt = $pdo->prepare("SELECT user_id, app_id FROM user_apps WHERE user_id IN ($placeholders)");
        $appStmt->execute($userIds);
        foreach ($appStmt->fetchAll() as $ua) {
            $appsByUser[intval($ua['user_id'])][] = $ua['app_id'];
        }
    }

    foreach ($rows as &$r) {
        $uid = !empty($r['user_id']) ? intval($r['user_id']) : null;
        $r['user_id'] = $uid;
        $r['has_login'] = ($uid !== null);
        $r['user_is_active'] = isset($r['user_is_active']) ? intval($r['user_is_active']) : ($uid ? 1 : 0);

        if (!$uid) {
            $r['user_apps'] = [];
        } elseif (($r['user_role'] ?? '') === 'Superadmin') {
            $r['user_apps'] = ['crm', 'hrms', 'accounting', 'inventory', 'servicedesk'];
        } elseif (($r['user_role'] ?? '') === 'Admin') {
            if ($tenantApps === null) {
                $tStmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ?");
                $tStmt->execute([$tenant_id]);
                $tenantApps = $tStmt->fetchAll(PDO::FETCH_COLUMN);
            }
            $r['user_apps'] = $tenantApps;
        } else {
            $r['user_apps'] = $appsByUser[$uid] ?? [];
        }
    }
}

switch ($method) {
    case 'GET':
        $id = $_GET['id'] ?? null;

        if ($id) {
            $stmt = $pdo->prepare("SELECT e.*, 
                d.name as department_name, 
                des.name as designation_name,
                u.role as user_role,
                COALESCE(u.is_active, 1) as user_is_active,
                (SELECT CONCAT(m.first_name, ' ', m.last_name) FROM hrms_employees m WHERE m.id = e.reporting_manager_id) as manager_name
                FROM hrms_employees e
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN users u ON e.user_id = u.id
                WHERE e.id = ? AND e.tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            $employee = $stmt->fetch();

            if ($employee) {
                $bank = $pdo->prepare("SELECT * FROM hrms_employee_bank_details WHERE employee_id = ? AND tenant_id = ?");
                $bank->execute([$id, $tenant_id]);
                $employee['bank_details'] = $bank->fetch() ?: null;

                $list = [$employee];
                attachEmployeeUserMetadata($list, $pdo, $tenant_id);
                $employee = $list[0];
            }

            echo json_encode(["success" => true, "data" => $employee]);
        } else {
            $search = $_GET['search'] ?? '';
            $department_id = $_GET['department_id'] ?? null;
            $status = $_GET['status'] ?? null;

            $sql = "SELECT e.*, 
                d.name as department_name, 
                des.name as designation_name,
                u.role as user_role,
                COALESCE(u.is_active, 1) as user_is_active
                FROM hrms_employees e
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN users u ON e.user_id = u.id
                WHERE e.tenant_id = ?";
            $params = [$tenant_id];

            if (!empty($search)) {
                $sql .= " AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.email LIKE ? OR e.emp_code LIKE ?)";
                $searchTerm = "%$search%";
                $params = array_merge($params, [$searchTerm, $searchTerm, $searchTerm, $searchTerm]);
            }

            if ($department_id) {
                $sql .= " AND e.department_id = ?";
                $params[] = $department_id;
            }

            if ($status) {
                $sql .= " AND e.status = ?";
                $params[] = $status;
            }

            $sql .= " ORDER BY e.first_name ASC";

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();
            attachEmployeeUserMetadata($rows, $pdo, $tenant_id);
            echo json_encode(["success" => true, "data" => $rows]);
        }
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $caller = getCurrentUserContext();
        $callerRole = $caller['role'] ?? '';

        $first_name = trim((string)($input['first_name'] ?? ''));
        $last_name = trim((string)($input['last_name'] ?? ''));
        $email = trim((string)($input['email'] ?? ''));
        $phone = trim((string)($input['phone'] ?? ''));
        $gender = $input['gender'] ?? '';
        $dob = !empty($input['dob']) ? $input['dob'] : null;
        $blood_group = $input['blood_group'] ?? '';
        $address = $input['address'] ?? '';
        $department_id = !empty($input['department_id']) ? $input['department_id'] : null;
        $designation_id = !empty($input['designation_id']) ? $input['designation_id'] : null;
        $date_of_joining = !empty($input['date_of_joining']) ? $input['date_of_joining'] : null;
        $employment_type = $input['employment_type'] ?? 'Full-time';
        $reporting_manager_id = !empty($input['reporting_manager_id']) ? $input['reporting_manager_id'] : null;
        $status = $input['status'] ?? 'Active';

        $createLogin = array_key_exists('create_login', $input) ? !empty($input['create_login']) : true;
        $userRole = $input['user_role'] ?? 'Employee';
        $userPassword = (string)($input['user_password'] ?? '');
        $assignedApps = $input['assigned_apps'] ?? ['hrms'];

        if (empty($first_name) || empty($last_name)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "First name and last name are required."]);
            exit;
        }

        if ($createLogin && empty($email)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Work Email is required when granting system login access."]);
            exit;
        }

        if ($email !== '' && !isValidEmail($email)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid Email address format."]);
            exit;
        }

        if ($phone !== '' && !isValidPhone($phone)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid Phone Number format. Must be between 7 and 15 digits."]);
            exit;
        }

        if ($createLogin && $userPassword !== '' && strlen($userPassword) < 6) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Login password must be at least 6 characters long."]);
            exit;
        }

        // Prevent cross-tenant email conflict upfront before creating an employee row
        if ($createLogin && $email !== '') {
            $uConflictStmt = $pdo->prepare("SELECT id, tenant_id, role FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1");
            $uConflictStmt->execute([$email]);
            $uConflict = $uConflictStmt->fetch();
            if ($uConflict) {
                $conflictTid = $uConflict['tenant_id'] !== null ? intval($uConflict['tenant_id']) : null;
                $isSuper = ($uConflict['role'] === 'Superadmin' && $conflictTid === null);
                if (!$isSuper && $conflictTid !== null && $conflictTid !== intval($tenant_id)) {
                    http_response_code(409);
                    echo json_encode([
                        "success" => false,
                        "error" => "This email address is already registered to another organization workspace. Uncheck 'Grant System Login' or use a different email."
                    ]);
                    exit;
                }
            }
        }

        // Auto-generate employee code
        $count = $pdo->prepare("SELECT COUNT(*) as cnt FROM hrms_employees WHERE tenant_id = ?");
        $count->execute([$tenant_id]);
        $total = intval($count->fetch()['cnt']);
        $emp_code = 'EMP' . str_pad($total + 1, 3, '0', STR_PAD_LEFT);

        $check = $pdo->prepare("SELECT id FROM hrms_employees WHERE emp_code = ? AND tenant_id = ?");
        $check->execute([$emp_code, $tenant_id]);
        while ($check->fetch()) {
            $total++;
            $emp_code = 'EMP' . str_pad($total + 1, 3, '0', STR_PAD_LEFT);
            $check->execute([$emp_code, $tenant_id]);
        }

        $stmt = $pdo->prepare("INSERT INTO hrms_employees (emp_code, first_name, last_name, email, phone, gender, dob, blood_group, address, department_id, designation_id, date_of_joining, employment_type, reporting_manager_id, status, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$emp_code, $first_name, $last_name, $email !== '' ? $email : null, $phone !== '' ? $phone : null, $gender, $dob, $blood_group, $address, $department_id, $designation_id, $date_of_joining, $employment_type, $reporting_manager_id, $status, $tenant_id]);
        $employee_id = intval($pdo->lastInsertId());

        // Save bank details if provided
        $bank_name = $input['bank_name'] ?? '';
        $account_number = $input['account_number'] ?? '';
        $ifsc_code = $input['ifsc_code'] ?? '';
        $pan_number = $input['pan_number'] ?? '';

        if (!empty($bank_name) || !empty($account_number)) {
            $bank = $pdo->prepare("INSERT INTO hrms_employee_bank_details (employee_id, bank_name, account_number, ifsc_code, pan_number, tenant_id) VALUES (?, ?, ?, ?, ?, ?)");
            $bank->execute([$employee_id, $bank_name, $account_number, $ifsc_code, $pan_number, $tenant_id]);
        }

        // Seed leave balances + onboarding tasks via shared helper
        seedDefaultEmployeeData($pdo, $tenant_id, $employee_id, true);

        $isEmpActiveStatus = !in_array($status, ['Terminated', 'Resigned'], true);
        $userAccount = provisionEmployeeUserAccount(
            $pdo,
            $tenant_id,
            $employee_id,
            $email,
            $first_name,
            $last_name,
            $phone,
            $gender,
            [
                'create_login' => $createLogin,
                'role' => $userRole,
                'assigned_apps' => $assignedApps,
                'password' => $userPassword,
                'caller_role' => $callerRole,
                'is_active' => $isEmpActiveStatus,
                'send_welcome_email' => array_key_exists('send_welcome_email', $input) ? !empty($input['send_welcome_email']) : true,
            ]
        );

        echo json_encode([
            "success" => true,
            "message" => "Employee created.",
            "id" => $employee_id,
            "emp_code" => $emp_code,
            "user_account" => $userAccount
        ]);
        break;

    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = $input['id'] ?? null;
        $caller = getCurrentUserContext();
        $callerRole = $caller['role'] ?? '';

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        if (array_key_exists('email', $input) && trim((string)$input['email']) !== '' && !isValidEmail($input['email'])) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid Email address format."]);
            exit;
        }

        if (array_key_exists('phone', $input) && trim((string)$input['phone']) !== '' && !isValidPhone($input['phone'])) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid Phone Number format. Must be between 7 and 15 digits."]);
            exit;
        }

        if (!empty($input['user_password']) && strlen((string)$input['user_password']) < 6) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Login password must be at least 6 characters long."]);
            exit;
        }

        $fields = [];
        $params = [];
        $allowed = ['first_name', 'last_name', 'email', 'phone', 'gender', 'dob', 'blood_group', 'address', 'department_id', 'designation_id', 'date_of_joining', 'employment_type', 'reporting_manager_id', 'status'];

        foreach ($allowed as $field) {
            if (array_key_exists($field, $input)) {
                $val = $input[$field];
                if (in_array($field, ['dob', 'department_id', 'designation_id', 'date_of_joining', 'reporting_manager_id', 'email', 'phone'], true) && $val === '') {
                    $val = null;
                }
                $fields[] = "$field = ?";
                $params[] = $val;
            }
        }

        if (count($fields) > 0) {
            $params[] = $id;
            $params[] = $tenant_id;
            $sql = "UPDATE hrms_employees SET " . implode(', ', $fields) . " WHERE id = ? AND tenant_id = ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
        }

        // Update bank details if provided
        if (isset($input['bank_name']) || isset($input['account_number']) || isset($input['ifsc_code']) || isset($input['pan_number'])) {
            $check_bank = $pdo->prepare("SELECT id FROM hrms_employee_bank_details WHERE employee_id = ? AND tenant_id = ?");
            $check_bank->execute([$id, $tenant_id]);

            if ($check_bank->fetch()) {
                $bank = $pdo->prepare("UPDATE hrms_employee_bank_details SET bank_name = ?, account_number = ?, ifsc_code = ?, pan_number = ? WHERE employee_id = ? AND tenant_id = ?");
                $bank->execute([$input['bank_name'] ?? '', $input['account_number'] ?? '', $input['ifsc_code'] ?? '', $input['pan_number'] ?? '', $id, $tenant_id]);
            } else {
                $bank = $pdo->prepare("INSERT INTO hrms_employee_bank_details (employee_id, bank_name, account_number, ifsc_code, pan_number, tenant_id) VALUES (?, ?, ?, ?, ?, ?)");
                $bank->execute([$id, $input['bank_name'] ?? '', $input['account_number'] ?? '', $input['ifsc_code'] ?? '', $input['pan_number'] ?? '', $tenant_id]);
            }
        }

        $estmt = $pdo->prepare("SELECT id, user_id, first_name, last_name, email, phone, gender, status FROM hrms_employees WHERE id = ? AND tenant_id = ?");
        $estmt->execute([$id, $tenant_id]);
        $emp = $estmt->fetch();

        $userAccount = null;
        if ($emp) {
            $wantsCreateLogin = !empty($input['create_login']);
            $hasRoleOrAppEdits = array_key_exists('user_role', $input) || array_key_exists('assigned_apps', $input) || !empty($input['user_password']);

            $explicitIsActive = null;
            if (array_key_exists('user_is_active', $input)) {
                $explicitIsActive = !empty($input['user_is_active']);
            } elseif (array_key_exists('status', $input)) {
                $explicitIsActive = !in_array($emp['status'], ['Terminated', 'Resigned'], true);
            }

            if ($wantsCreateLogin && empty($emp['email'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Work Email is required to enable system login access."]);
                exit;
            }

            $userAccount = provisionEmployeeUserAccount(
                $pdo,
                $tenant_id,
                $emp['id'],
                $emp['email'],
                $emp['first_name'],
                $emp['last_name'],
                $emp['phone'],
                $emp['gender'],
                [
                    'create_login' => $wantsCreateLogin,
                    'sync_role_and_apps' => $hasRoleOrAppEdits,
                    'role' => $input['user_role'] ?? 'Employee',
                    'assigned_apps' => $input['assigned_apps'] ?? null,
                    'password' => $input['user_password'] ?? '',
                    'caller_role' => $callerRole,
                    'is_active' => $explicitIsActive,
                ]
            );

            if (!empty($userAccount['status']) && $userAccount['status'] === 'conflict_other_tenant') {
                http_response_code(409);
                echo json_encode(["success" => false, "error" => $userAccount['error']]);
                exit;
            }

            if ($explicitIsActive === false) {
                setEmployeeLinkedUserActiveState($pdo, $tenant_id, $emp['id'], false);
            }
        }

        echo json_encode([
            "success" => true,
            "message" => "Employee updated.",
            "user_account" => $userAccount
        ]);
        break;

    case 'DELETE':
        $id = $_GET['id'] ?? null;
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE hrms_employees SET status = 'Terminated' WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenant_id]);
        setEmployeeLinkedUserActiveState($pdo, $tenant_id, $id, false);

        echo json_encode(["success" => true, "message" => "Employee terminated and linked login deactivated."]);
        break;
}
?>
