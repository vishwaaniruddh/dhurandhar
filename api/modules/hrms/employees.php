<?php
// HRMS Employees API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/validation.php';
require_once __DIR__ . '/../../core/sync_helper.php';
require_once __DIR__ . '/offices_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureUserEmployeeSyncSchema($pdo);
ensureHrmsOfficesAndGeofenceSchema($pdo);
backfillEmployeeUserLinks($pdo, $tenant_id);
ensureAllTenantUsersSyncedToEmployees($pdo, $tenant_id);

function reassignIdColumnSafely($pdo, $table, $column, $sourceId, $targetId, $whereExtra = '', $extraParams = []) {
    try {
        $sqlUpd = "UPDATE IGNORE `$table` SET `$column` = ? WHERE `$column` = ?" . ($whereExtra ? " AND $whereExtra" : "");
        $pdo->prepare($sqlUpd)->execute(array_merge([$targetId, $sourceId], $extraParams));

        // Clean up any rows blocked by a UNIQUE constraint on $targetId
        $sqlDel = "DELETE FROM `$table` WHERE `$column` = ?" . ($whereExtra ? " AND $whereExtra" : "");
        $pdo->prepare($sqlDel)->execute(array_merge([$sourceId], $extraParams));
    } catch (\Throwable $e) {
        // Optional or missing table in older schemas
    }
}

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
        $caller = getCurrentUserContext();
        $callerRole = $caller['role'] ?? '';
        $callerUid = intval($caller['user_id'] ?? 0);
        $isCallerAdmin = isManagementRole($callerRole);

        $id = $_GET['id'] ?? null;

        if ($id) {
            $stmt = $pdo->prepare("SELECT e.*, 
                d.name as department_name, 
                des.name as designation_name,
                o.name as office_name,
                o.address as office_address,
                o.latitude as office_latitude,
                o.longitude as office_longitude,
                o.radius_meters as office_radius_meters,
                u.role as user_role,
                COALESCE(u.is_active, 1) as user_is_active,
                (SELECT CONCAT(m.first_name, ' ', m.last_name) FROM hrms_employees m WHERE m.id = e.reporting_manager_id) as manager_name
                FROM hrms_employees e
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN hrms_offices o ON e.office_id = o.id AND o.tenant_id = e.tenant_id
                LEFT JOIN users u ON e.user_id = u.id
                WHERE e.id = ? AND e.tenant_id = ? AND (u.id IS NULL OR u.tenant_id = e.tenant_id)");
            $stmt->execute([$id, $tenant_id]);
            $employee = $stmt->fetch();

            if ($employee) {
                $isSelfRow = ($callerUid > 0 && intval($employee['user_id'] ?? 0) === $callerUid);
                if ($isCallerAdmin || $isSelfRow) {
                    $bank = $pdo->prepare("SELECT * FROM hrms_employee_bank_details WHERE employee_id = ? AND tenant_id = ?");
                    $bank->execute([$id, $tenant_id]);
                    $employee['bank_details'] = $bank->fetch() ?: null;
                } else {
                    $employee['bank_details'] = null;
                    $employee['address'] = null;
                    $employee['dob'] = null;
                    $employee['blood_group'] = null;
                }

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
                o.name as office_name,
                o.address as office_address,
                o.latitude as office_latitude,
                o.longitude as office_longitude,
                o.radius_meters as office_radius_meters,
                u.role as user_role,
                COALESCE(u.is_active, 1) as user_is_active
                FROM hrms_employees e
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN hrms_offices o ON e.office_id = o.id AND o.tenant_id = e.tenant_id
                LEFT JOIN users u ON e.user_id = u.id
                WHERE e.tenant_id = ? AND (u.id IS NULL OR u.tenant_id = e.tenant_id)";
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

            if (!empty($_GET['ess'])) {
                $essEmpId = getCurrentEmployeeId($pdo, $tenant_id);
                if ($essEmpId) {
                    $sql .= " AND e.id = ?";
                    $params[] = $essEmpId;
                } else {
                    $sql .= " AND 1 = 0";
                }
            }

            $sql .= " ORDER BY e.first_name ASC";

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();
            attachEmployeeUserMetadata($rows, $pdo, $tenant_id);
            if (!$isCallerAdmin) {
                foreach ($rows as &$r) {
                    if ($callerUid <= 0 || intval($r['user_id'] ?? 0) !== $callerUid) {
                        $r['address'] = null;
                        $r['dob'] = null;
                        $r['blood_group'] = null;
                    }
                }
                unset($r);
            }
            echo json_encode(["success" => true, "data" => $rows]);
        }
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $caller = getCurrentUserContext();
        $callerRole = $caller['role'] ?? '';
        $callerUid = intval($caller['user_id'] ?? 0);
        $action = trim((string)($input['action'] ?? ''));

        if ($action === 'sync_users') {
            if (!isManagementRole($callerRole)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admins or Managers can sync users to employees."]);
                exit;
            }
            $res = ensureAllTenantUsersSyncedToEmployees($pdo, $tenant_id, true);
            $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_employees WHERE tenant_id = ?");
            $cntStmt->execute([$tenant_id]);
            $totalEmps = intval($cntStmt->fetchColumn());
            echo json_encode([
                "success" => true,
                "synced" => intval($res['synced'] ?? 0),
                "total_employees" => $totalEmps,
                "message" => intval($res['synced'] ?? 0) > 0
                    ? ("Synced " . intval($res['synced']) . " user account(s) into Employees.")
                    : "All tenant users are already mapped to Employees."
            ]);
            exit;
        }

        if ($action === 'merge') {
            if (!isManagementRole($callerRole)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admins or Managers can merge duplicate employee records."]);
                exit;
            }

            $targetId = intval($input['target_employee_id'] ?? 0);
            $sourceId = intval($input['source_employee_id'] ?? 0);
            if ($targetId <= 0 || $sourceId <= 0 || $targetId === $sourceId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Select two different employee records (Primary to keep and Duplicate to merge)."]);
                exit;
            }

            try {
                $pdo->beginTransaction();

                $tStmt = $pdo->prepare("SELECT * FROM hrms_employees WHERE id = ? AND tenant_id = ? FOR UPDATE");
                $tStmt->execute([$targetId, $tenant_id]);
                $target = $tStmt->fetch();

                $sStmt = $pdo->prepare("SELECT * FROM hrms_employees WHERE id = ? AND tenant_id = ? FOR UPDATE");
                $sStmt->execute([$sourceId, $tenant_id]);
                $source = $sStmt->fetch();

                if (!$target || !$source) {
                    $pdo->rollBack();
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "One or both employee records were not found in this organization."]);
                    exit;
                }

                $targetUserId = !empty($target['user_id']) ? intval($target['user_id']) : null;
                $sourceUserId = !empty($source['user_id']) ? intval($source['user_id']) : null;

                if ($sourceUserId && $callerUid > 0 && $sourceUserId === $callerUid) {
                    $pdo->rollBack();
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Cannot remove the login account you are currently signed in with. Select your current account as Primary instead."]);
                    exit;
                }

                if ($sourceUserId) {
                    $suStmt = $pdo->prepare("SELECT id, role, tenant_id FROM users WHERE id = ? LIMIT 1");
                    $suStmt->execute([$sourceUserId]);
                    $sourceUser = $suStmt->fetch();
                    if ($sourceUser && ($sourceUser['role'] ?? '') === 'Superadmin' && $callerRole !== 'Superadmin') {
                        $pdo->rollBack();
                        http_response_code(403);
                        echo json_encode(["success" => false, "error" => "Cannot merge a Superadmin login into another employee."]);
                        exit;
                    }
                }

                // Clear source's email/user_id only after copying missing profile details onto target
                $fillCols = ['email', 'phone', 'gender', 'dob', 'blood_group', 'address', 'department_id', 'office_id', 'designation_id', 'date_of_joining', 'reporting_manager_id'];
                $fillUpdates = [];
                $fillParams = [];
                foreach ($fillCols as $col) {
                    $tVal = $target[$col] ?? null;
                    $sVal = $source[$col] ?? null;
                    if (($tVal === null || trim((string)$tVal) === '') && $sVal !== null && trim((string)$sVal) !== '') {
                        $fillUpdates[] = "`$col` = ?";
                        $fillParams[] = $sVal;
                    }
                }
                if (!empty($fillUpdates)) {
                    $fillParams[] = $targetId;
                    $fillParams[] = $tenant_id;
                    $pdo->prepare("UPDATE hrms_employees SET " . implode(', ', $fillUpdates) . " WHERE id = ? AND tenant_id = ?")
                        ->execute($fillParams);
                }

                // Move all employee_id references from source employee to target employee
                $empTables = [
                    'hrms_attendance' => 'employee_id',
                    'hrms_leave_balances' => 'employee_id',
                    'hrms_leave_requests' => 'employee_id',
                    'hrms_overtime_records' => 'employee_id',
                    'hrms_payroll_runs' => 'employee_id',
                    'hrms_documents' => 'employee_id',
                    'hrms_employee_bank_details' => 'employee_id',
                    'hrms_employee_salary_components' => 'employee_id',
                    'hrms_salary_structures' => 'employee_id',
                    'hrms_onboarding_checklists' => 'employee_id',
                    'hrms_employee_transfers' => 'employee_id',
                    'hrms_resignations' => 'employee_id',
                    'hrms_asset_assignments' => 'employee_id',
                    'hrms_offer_letters' => 'employee_id',
                    'hrms_work_updates' => 'employee_id',
                    'hrms_contractor_deployments' => 'employee_id',
                    'hrms_biometric_punch_logs' => 'employee_id',
                    'hrms_departments' => 'head_employee_id',
                    'hrms_interviews' => 'interviewer_employee_id',
                ];
                foreach ($empTables as $tbl => $col) {
                    reassignIdColumnSafely($pdo, $tbl, $col, $sourceId, $targetId);
                }
                $pdo->prepare("UPDATE hrms_employees SET reporting_manager_id = ? WHERE reporting_manager_id = ? AND tenant_id = ?")
                    ->execute([$targetId, $sourceId, $tenant_id]);

                // Transfer or merge linked user accounts cleanly
                if (!$targetUserId && $sourceUserId) {
                    $pdo->prepare("UPDATE hrms_employees SET user_id = NULL WHERE id = ? AND tenant_id = ?")
                        ->execute([$sourceId, $tenant_id]);
                    $pdo->prepare("UPDATE hrms_employees SET user_id = ? WHERE id = ? AND tenant_id = ?")
                        ->execute([$sourceUserId, $targetId, $tenant_id]);
                } elseif ($targetUserId && $sourceUserId && $targetUserId !== $sourceUserId) {
                    $userTables = [
                        'user_apps' => 'user_id',
                        'user_devices' => 'user_id',
                        'user_location_logs' => 'user_id',
                        'user_location_events' => 'user_id',
                        'user_daily_location_summary' => 'user_id',
                        'user_location_current' => 'user_id',
                        'user_location_settings' => 'user_id',
                        'user_login_otps' => 'user_id',
                        'login_activities' => 'user_id',
                        'notifications' => 'user_id',
                        'saved_filters' => 'user_id',
                        'chat_messages' => 'sender_id',
                        'meeting_participants' => 'user_id',
                        'meetings' => 'created_by',
                        'accounts' => 'created_by',
                        'contacts' => 'created_by',
                        'lead_imports' => 'created_by',
                        'lead_proposals' => 'created_by',
                        'sales_quotas' => 'created_by',
                        'servicedesk_tickets' => 'assigned_to',
                        'hrms_work_updates' => 'user_id',
                        'hrms_leave_requests' => 'approved_by',
                        'hrms_overtime_records' => 'approved_by',
                        'app_notices' => 'created_by',
                        'tenant_location_settings' => 'updated_by',
                        'hrms_work_update_settings' => 'updated_by',
                        'auto_delegation_settings' => 'last_assigned_user_id',
                    ];
                    foreach ($userTables as $tbl => $col) {
                        reassignIdColumnSafely($pdo, $tbl, $col, $sourceUserId, $targetUserId);
                    }
                    reassignIdColumnSafely($pdo, 'chat_messages', 'receiver_id', $sourceUserId, $targetUserId);

                    // Update name-based CRM assignments if source and target names differ
                    $sourceName = trim(($source['first_name'] ?? '') . ' ' . ($source['last_name'] ?? ''));
                    $targetName = trim(($target['first_name'] ?? '') . ' ' . ($target['last_name'] ?? ''));
                    if ($sourceName !== '' && $targetName !== '' && strcasecmp($sourceName, $targetName) !== 0) {
                        try {
                            $pdo->prepare("UPDATE leads SET agent = ? WHERE agent = ? AND tenant_id = ?")->execute([$targetName, $sourceName, $tenant_id]);
                            $pdo->prepare("UPDATE leads SET converted_by = ? WHERE converted_by = ? AND tenant_id = ?")->execute([$targetName, $sourceName, $tenant_id]);
                            $pdo->prepare("UPDATE tasks SET agent_name = ? WHERE agent_name = ? AND tenant_id = ?")->execute([$targetName, $sourceName, $tenant_id]);
                            $pdo->prepare("UPDATE lead_activities SET agent_name = ? WHERE agent_name = ? AND tenant_id = ?")->execute([$targetName, $sourceName, $tenant_id]);
                        } catch (\Throwable $e) {}
                    }

                    // Detach and remove the merged duplicate login user row
                    $pdo->prepare("UPDATE hrms_employees SET user_id = NULL WHERE id = ? AND tenant_id = ?")
                        ->execute([$sourceId, $tenant_id]);
                    $pdo->prepare("DELETE FROM users WHERE id = ? AND tenant_id = ?")
                        ->execute([$sourceUserId, $tenant_id]);
                }

                // Remove the merged duplicate employee record
                $pdo->prepare("DELETE FROM hrms_employees WHERE id = ? AND tenant_id = ?")
                    ->execute([$sourceId, $tenant_id]);

                $pdo->commit();
                echo json_encode([
                    "success" => true,
                    "message" => "Merged {$source['emp_code']} into {$target['emp_code']} successfully."
                ]);
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to merge employee records: " . $e->getMessage()]);
            }
            exit;
        }

        $first_name = trim((string)($input['first_name'] ?? ''));
        $last_name = trim((string)($input['last_name'] ?? ''));
        $email = trim((string)($input['email'] ?? ''));
        $phone = trim((string)($input['phone'] ?? ''));
        $gender = $input['gender'] ?? '';
        $dob = !empty($input['dob']) ? $input['dob'] : null;
        $blood_group = $input['blood_group'] ?? '';
        $address = $input['address'] ?? '';
        $department_id = !empty($input['department_id']) ? $input['department_id'] : null;
        $office_id = !empty($input['office_id']) ? intval($input['office_id']) : null;
        if ($office_id) {
            $oChk = $pdo->prepare("SELECT id FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
            $oChk->execute([$office_id, $tenant_id]);
            if (!$oChk->fetch()) $office_id = null;
        }
        if ($office_id === null) {
            $defOff = $pdo->prepare("SELECT id FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1");
            $defOff->execute([$tenant_id]);
            $defOffId = $defOff->fetchColumn();
            if ($defOffId) $office_id = intval($defOffId);
        }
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

        // Prevent duplicate employee email inside the same tenant
        if ($email !== '') {
            $dupEmpStmt = $pdo->prepare("SELECT id, emp_code, first_name, last_name FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND tenant_id = ? LIMIT 1");
            $dupEmpStmt->execute([$email, $tenant_id]);
            $dupEmp = $dupEmpStmt->fetch();
            if ($dupEmp) {
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "error" => "An employee with this email already exists ({$dupEmp['emp_code']} — {$dupEmp['first_name']} {$dupEmp['last_name']}). Edit or merge the existing record instead."
                ]);
                exit;
            }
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

        $stmt = $pdo->prepare("INSERT INTO hrms_employees (emp_code, first_name, last_name, email, phone, gender, dob, blood_group, address, department_id, office_id, designation_id, date_of_joining, employment_type, reporting_manager_id, status, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$emp_code, $first_name, $last_name, $email !== '' ? $email : null, $phone !== '' ? $phone : null, $gender, $dob, $blood_group, $address, $department_id, $office_id, $designation_id, $date_of_joining, $employment_type, $reporting_manager_id, $status, $tenant_id]);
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

        if (!empty($userAccount['user_id']) && !empty($reporting_manager_id)) {
            $mUidStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
            $mUidStmt->execute([intval($reporting_manager_id), $tenant_id]);
            $mgrUid = $mUidStmt->fetchColumn();
            if ($mgrUid && intval($mgrUid) !== intval($userAccount['user_id'])) {
                $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?")
                    ->execute([intval($mgrUid), intval($userAccount['user_id']), $tenant_id]);
            }
        }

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

        // Prevent duplicate email when editing an employee
        $curEmpStmt = $pdo->prepare("SELECT id, user_id, email FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $curEmpStmt->execute([$id, $tenant_id]);
        $curEmpRow = $curEmpStmt->fetch();
        if (!$curEmpRow) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Employee record not found."]);
            exit;
        }

        if (array_key_exists('email', $input) && trim((string)$input['email']) !== '') {
            $incomingEmail = trim((string)$input['email']);
            $dupEmpStmt = $pdo->prepare("SELECT id, emp_code, first_name, last_name FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND tenant_id = ? AND id != ? LIMIT 1");
            $dupEmpStmt->execute([$incomingEmail, $tenant_id, $id]);
            $dupEmp = $dupEmpStmt->fetch();
            if ($dupEmp) {
                http_response_code(409);
                echo json_encode([
                    "success" => false,
                    "error" => "Another employee already uses this email ({$dupEmp['emp_code']} — {$dupEmp['first_name']} {$dupEmp['last_name']})."
                ]);
                exit;
            }

            $uEmailStmt = $pdo->prepare("SELECT id, tenant_id, role FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1");
            $uEmailStmt->execute([$incomingEmail]);
            $uEmailRow = $uEmailStmt->fetch();
            if ($uEmailRow) {
                $existingOwnerUid = intval($uEmailRow['id']);
                $curUid = !empty($curEmpRow['user_id']) ? intval($curEmpRow['user_id']) : 0;
                $uTid = $uEmailRow['tenant_id'] !== null ? intval($uEmailRow['tenant_id']) : null;
                $isSuper = (($uEmailRow['role'] ?? '') === 'Superadmin' && $uTid === null);
                if (!$isSuper && $uTid !== null && $uTid !== intval($tenant_id)) {
                    http_response_code(409);
                    echo json_encode([
                        "success" => false,
                        "error" => "This email address is already registered to another organization workspace."
                    ]);
                    exit;
                }
                if ($curUid > 0 && $existingOwnerUid !== $curUid) {
                    http_response_code(409);
                    echo json_encode([
                        "success" => false,
                        "error" => "This email address is already registered to another user account."
                    ]);
                    exit;
                }
            }
        }

        $fields = [];
        $params = [];
        $allowed = ['first_name', 'last_name', 'email', 'phone', 'gender', 'dob', 'blood_group', 'address', 'department_id', 'office_id', 'designation_id', 'date_of_joining', 'employment_type', 'reporting_manager_id', 'status'];

        foreach ($allowed as $field) {
            if (array_key_exists($field, $input)) {
                $val = $input[$field];
                if (in_array($field, ['dob', 'department_id', 'office_id', 'designation_id', 'date_of_joining', 'reporting_manager_id', 'email', 'phone'], true) && ($val === '' || $val === null)) {
                    $val = null;
                }
                if ($field === 'office_id' && $val !== null) {
                    $oChk = $pdo->prepare("SELECT id FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
                    $oChk->execute([intval($val), $tenant_id]);
                    $val = $oChk->fetch() ? intval($val) : null;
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

            // Keep users.reports_to_user_id synchronized with hrms_employees.reporting_manager_id
            if (array_key_exists('reporting_manager_id', $input)) {
                $uidRow = $pdo->prepare("SELECT user_id, reporting_manager_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
                $uidRow->execute([$emp['id'], $tenant_id]);
                $empMgr = $uidRow->fetch(PDO::FETCH_ASSOC);
                if ($empMgr && !empty($empMgr['user_id'])) {
                    $mgrUid = null;
                    if (!empty($empMgr['reporting_manager_id'])) {
                        $mUidStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
                        $mUidStmt->execute([intval($empMgr['reporting_manager_id']), $tenant_id]);
                        $foundMUid = $mUidStmt->fetchColumn();
                        if ($foundMUid && intval($foundMUid) !== intval($empMgr['user_id'])) {
                            $mgrUid = intval($foundMUid);
                        }
                    }
                    $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?")
                        ->execute([$mgrUid, intval($empMgr['user_id']), $tenant_id]);
                }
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
