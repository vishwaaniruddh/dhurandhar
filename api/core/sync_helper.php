<?php
// api/core/sync_helper.php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/mailer.php';

/**
 * Canonical ERP system roles supported across Web, Mobile, and API.
 */
function getAllowedErpRoles() {
    return ['Superadmin', 'Admin', 'Manager', 'Sales Associate', 'Employee'];
}

function normalizeErpRole($role, $fallback = 'Employee') {
    $candidate = strtolower(trim((string)$role));
    $map = [
        'superadmin' => 'Superadmin',
        'admin' => 'Admin',
        'manager' => 'Manager',
        'sales associate' => 'Sales Associate',
        'sales_associate' => 'Sales Associate',
        'sa' => 'Sales Associate',
        'employee' => 'Employee',
        'staff' => 'Employee',
    ];
    return $map[$candidate] ?? $fallback;
}

function getAllowedAppIds() {
    return ['crm', 'hrms', 'accounting', 'inventory', 'servicedesk', 'messaging'];
}

function sanitizeAssignedApps($rawApps, $defaultApps = ['hrms']) {
    $allowed = getAllowedAppIds();
    $clean = [];
    if (is_array($rawApps)) {
        foreach ($rawApps as $app) {
            $id = strtolower(trim((string)$app));
            if ($id !== '' && in_array($id, $allowed, true) && !in_array($id, $clean, true)) {
                $clean[] = $id;
            }
        }
    }
    return !empty($clean) ? $clean : $defaultApps;
}

function generateReadableTempPassword($length = 10) {
    $upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    $lower = 'abcdefghijkmnopqrstuvwxyz';
    $digits = '23456789';
    $symbols = '@#$!';
    $all = $upper . $lower . $digits;

    $chars = [
        $upper[random_int(0, strlen($upper) - 1)],
        $lower[random_int(0, strlen($lower) - 1)],
        $digits[random_int(0, strlen($digits) - 1)],
        $symbols[random_int(0, strlen($symbols) - 1)],
    ];
    for ($i = 4; $i < $length; $i++) {
        $chars[] = $all[random_int(0, strlen($all) - 1)];
    }
    shuffle($chars);
    return implode('', $chars);
}

/**
 * Backfill NULL hrms_employees.user_id links from matching users rows by email within tenant (or Superadmin).
 */
function backfillEmployeeUserLinks($pdo, $tenant_id = null) {
    ensureUserEmployeeSyncSchema($pdo);
    static $ranFor = [];
    $key = $tenant_id === null ? 'all' : strval(intval($tenant_id));
    if (isset($ranFor[$key])) return;
    $ranFor[$key] = true;

    try {
        if ($tenant_id !== null) {
            $stmt = $pdo->prepare("
                UPDATE hrms_employees e
                JOIN users u ON LOWER(TRIM(e.email)) = LOWER(TRIM(u.email))
                  AND u.tenant_id = e.tenant_id
                SET e.user_id = u.id
                WHERE e.tenant_id = ? AND e.user_id IS NULL AND e.email IS NOT NULL AND e.email != ''
            ");
            $stmt->execute([intval($tenant_id)]);
        } else {
            $pdo->exec("
                UPDATE hrms_employees e
                JOIN users u ON LOWER(TRIM(e.email)) = LOWER(TRIM(u.email))
                  AND u.tenant_id = e.tenant_id
                SET e.user_id = u.id
                WHERE e.user_id IS NULL AND e.email IS NOT NULL AND e.email != ''
            ");
        }
    } catch (\Throwable $e) {
        // Non-fatal
    }
}

/**
 * Shared seeder for default leave types, leave balances, and optional onboarding tasks.
 */
function seedDefaultEmployeeData($pdo, $tenant_id, $employee_id, $include_onboarding = false) {
    $tenant_id = intval($tenant_id ?: 1);
    $employee_id = intval($employee_id);
    if ($employee_id <= 0) return;

    $leave_types_stmt = $pdo->prepare("SELECT id, default_days FROM hrms_leave_types WHERE tenant_id = ?");
    $leave_types_stmt->execute([$tenant_id]);
    $leave_types = $leave_types_stmt->fetchAll();

    if (empty($leave_types)) {
        $defaults = [
            ['Casual Leave', 12],
            ['Sick Leave', 10],
            ['Earned Leave', 15],
            ['Unpaid Leave', 0]
        ];
        $insert_type = $pdo->prepare("INSERT INTO hrms_leave_types (name, default_days, tenant_id) VALUES (?, ?, ?)");
        foreach ($defaults as $def) {
            $insert_type->execute([$def[0], $def[1], $tenant_id]);
        }
        $leave_types_stmt->execute([$tenant_id]);
        $leave_types = $leave_types_stmt->fetchAll();
    }

    $year = intval(date('Y'));
    $existingLb = $pdo->prepare("SELECT COUNT(*) FROM hrms_leave_balances WHERE employee_id = ? AND year = ? AND tenant_id = ?");
    $existingLb->execute([$employee_id, $year, $tenant_id]);
    if (intval($existingLb->fetchColumn()) === 0) {
        $bl_stmt = $pdo->prepare("INSERT INTO hrms_leave_balances (employee_id, leave_type_id, allocated, used, remaining, year, tenant_id) VALUES (?, ?, ?, 0, ?, ?, ?)");
        foreach ($leave_types as $lt) {
            $days = intval($lt['default_days']);
            $bl_stmt->execute([$employee_id, $lt['id'], $days, $days, $year, $tenant_id]);
        }
    }

    if ($include_onboarding) {
        $existingOnb = $pdo->prepare("SELECT COUNT(*) FROM hrms_onboarding_checklists WHERE employee_id = ? AND tenant_id = ?");
        $existingOnb->execute([$employee_id, $tenant_id]);
        if (intval($existingOnb->fetchColumn()) === 0) {
            $onboarding_defaults = [
                ['Personal & Emergency Contact Verification', 'General'],
                ['Bank Account & PAN Information Submission', 'Finance'],
                ['Upload Identity & Address Proof (Aadhaar / Passport)', 'Documents'],
                ['Upload Educational & Experience Certificates', 'Documents'],
                ['Sign & Return Offer / Appointment Letter', 'HR'],
                ['IT Workstation, Work Email & Software Setup', 'IT'],
                ['Company Policy Orientation & Team Introduction', 'Orientation']
            ];
            $stmtOnboard = $pdo->prepare("INSERT INTO hrms_onboarding_checklists (employee_id, task_name, category, is_completed, tenant_id) VALUES (?, ?, ?, 0, ?)");
            foreach ($onboarding_defaults as $od) {
                $stmtOnboard->execute([$employee_id, $od[0], $od[1], $tenant_id]);
            }
        }
    }
}

/**
 * Ensure every tenant user (with a non-null tenant_id) has a corresponding hrms_employees row.
 */
function ensureAllTenantUsersSyncedToEmployees($pdo, $tenant_id = null, $forceRun = false) {
    ensureUserEmployeeSyncSchema($pdo);
    backfillEmployeeUserLinks($pdo, $tenant_id);

    static $syncedFor = [];
    $key = $tenant_id === null ? 'all' : strval(intval($tenant_id));
    if (!$forceRun && isset($syncedFor[$key])) {
        return ['synced' => 0];
    }
    $syncedFor[$key] = true;

    $created = 0;
    try {
        if ($tenant_id !== null) {
            $stmt = $pdo->prepare("
                SELECT u.id, u.tenant_id, u.email, u.first_name, u.last_name, u.contact, u.gender
                FROM users u
                WHERE u.tenant_id = ?
                  AND u.email IS NOT NULL AND u.email != ''
                  AND NOT EXISTS (
                      SELECT 1 FROM hrms_employees e
                      WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id
                  )
                ORDER BY u.id ASC
            ");
            $stmt->execute([intval($tenant_id)]);
        } else {
            $stmt = $pdo->query("
                SELECT u.id, u.tenant_id, u.email, u.first_name, u.last_name, u.contact, u.gender
                FROM users u
                WHERE u.tenant_id IS NOT NULL
                  AND u.email IS NOT NULL AND u.email != ''
                  AND NOT EXISTS (
                      SELECT 1 FROM hrms_employees e
                      WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id
                  )
                ORDER BY u.id ASC
            ");
        }
        $rows = $stmt->fetchAll();
        foreach ($rows as $u) {
            $uid = intval($u['id']);
            $tid = intval($u['tenant_id']);
            $appsStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ?");
            $appsStmt->execute([$uid]);
            $apps = $appsStmt->fetchAll(PDO::FETCH_COLUMN);
            $empId = syncUserToHRMS(
                $pdo,
                $tid,
                $u['email'],
                $u['first_name'] ?: 'Staff',
                $u['last_name'] ?: 'Member',
                $u['contact'] ?? '',
                $u['gender'] ?? 'Other',
                $apps,
                $uid,
                true,
                null
            );
            if ($empId) {
                $created++;
            }
        }
    } catch (\Throwable $e) {
        // Non-fatal
    }

    return ['synced' => $created];
}

/**
 * Synchronize a System User to the HRMS Employees table using user_id as primary key.
 * Keeps every tenant user represented as a unified Employee record across all modules.
 */
function syncUserToHRMS($pdo, $tenant_id, $email, $first_name, $last_name, $phone, $gender, $assigned_apps, $user_id = null, $force_create = false, $office_id = null) {
    ensureUserEmployeeSyncSchema($pdo);
    $tenant_id = intval($tenant_id ?: 1);

    $validOfficeId = null;
    if ($office_id !== null && intval($office_id) > 0) {
        $oChk = $pdo->prepare("SELECT id FROM hrms_offices WHERE id = ? AND tenant_id = ? AND is_active = 1 LIMIT 1");
        $oChk->execute([intval($office_id), $tenant_id]);
        $foundOffice = $oChk->fetchColumn();
        if ($foundOffice) $validOfficeId = intval($foundOffice);
    }

    $fallbackOfficeId = $validOfficeId;
    if ($fallbackOfficeId === null) {
        try {
            $defStmt = $pdo->prepare("SELECT id FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1");
            $defStmt->execute([$tenant_id]);
            $defId = $defStmt->fetchColumn();
            if ($defId) $fallbackOfficeId = intval($defId);
        } catch (\Throwable $e) {}
    }

    if ($user_id === null && !empty($email)) {
        $uStmt = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1");
        $uStmt->execute([$email]);
        $foundUid = $uStmt->fetchColumn();
        $user_id = $foundUid ? intval($foundUid) : null;
    } elseif ($user_id !== null) {
        $user_id = intval($user_id);
    }

    $has_hrms = $force_create || ($tenant_id > 0);
    if (!$has_hrms && is_array($assigned_apps)) {
        foreach ($assigned_apps as $app) {
            if (strtolower((string)$app) === 'hrms') {
                $has_hrms = true;
                break;
            }
        }
    }

    $emp_id = null;
    if ($user_id) {
        $stmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE user_id = ? AND tenant_id = ? ORDER BY id ASC LIMIT 1");
        $stmt->execute([$user_id, $tenant_id]);
        $emp_id = $stmt->fetchColumn();
    }

    if (!$emp_id && !empty($email)) {
        $stmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND tenant_id = ? ORDER BY id ASC LIMIT 1");
        $stmt->execute([$email, $tenant_id]);
        $emp_id = $stmt->fetchColumn();
    }

    if ($emp_id) {
        if ($validOfficeId !== null) {
            $upd = $pdo->prepare("UPDATE hrms_employees SET user_id = COALESCE(user_id, ?), office_id = ?, first_name = ?, last_name = ?, email = ?, phone = COALESCE(NULLIF(?, ''), phone), gender = COALESCE(NULLIF(?, ''), gender) WHERE id = ?");
            $upd->execute([$user_id, $validOfficeId, $first_name, $last_name, $email, (string)$phone, (string)$gender, $emp_id]);
        } else {
            $upd = $pdo->prepare("UPDATE hrms_employees SET user_id = COALESCE(user_id, ?), office_id = COALESCE(office_id, ?), first_name = ?, last_name = ?, email = ?, phone = COALESCE(NULLIF(?, ''), phone), gender = COALESCE(NULLIF(?, ''), gender) WHERE id = ?");
            $upd->execute([$user_id, $fallbackOfficeId, $first_name, $last_name, $email, (string)$phone, (string)$gender, $emp_id]);
        }
        return intval($emp_id);
    }

    if (!$has_hrms || empty($email)) {
        return null;
    }

    // Generate unique emp_code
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

    $ins = $pdo->prepare("INSERT INTO hrms_employees (user_id, emp_code, first_name, last_name, email, phone, gender, office_id, status, tenant_id, employment_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, 'Full-time')");
    $ins->execute([$user_id, $emp_code, $first_name, $last_name, $email, (string)$phone, (string)($gender ?: 'Other'), $fallbackOfficeId, $tenant_id]);
    $new_emp_id = intval($pdo->lastInsertId());

    seedDefaultEmployeeData($pdo, $tenant_id, $new_emp_id, true);
    return $new_emp_id;
}

/**
 * Provision or update a System User account linked to an HRMS Employee record.
 */
function provisionEmployeeUserAccount($pdo, $tenant_id, $employee_id, $email, $first_name, $last_name, $phone, $gender, $options = []) {
    ensureUserEmployeeSyncSchema($pdo);
    $tenant_id = intval($tenant_id ?: 1);
    $employee_id = intval($employee_id);
    $email = trim((string)$email);

    $createLoginProvided = array_key_exists('create_login', $options) && $options['create_login'] !== null;
    $createLogin = $createLoginProvided ? !empty($options['create_login']) : true;
    $callerRole = (string)($options['caller_role'] ?? '');
    $requestedPassword = trim((string)($options['password'] ?? ''));

    // Fetch current employee link if available
    $linkedUserId = null;
    if ($employee_id > 0) {
        $empStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $empStmt->execute([$employee_id, $tenant_id]);
        $empRow = $empStmt->fetch();
        if ($empRow && !empty($empRow['user_id'])) {
            $linkedUserId = intval($empRow['user_id']);
        }
    }

    if (!$createLogin && !$linkedUserId) {
        return [
            'status' => 'hr_only',
            'linked' => false,
            'created' => false,
            'user_id' => null,
        ];
    }

    // Check if an existing user matches linked user_id or email
    $existingUser = null;
    if ($linkedUserId) {
        $uStmt = $pdo->prepare("SELECT id, email, role, tenant_id, COALESCE(is_active, 1) as is_active FROM users WHERE id = ? LIMIT 1");
        $uStmt->execute([$linkedUserId]);
        $existingUser = $uStmt->fetch() ?: null;
    }
    if (!$existingUser && $email !== '') {
        $uStmt = $pdo->prepare("SELECT id, email, role, tenant_id, COALESCE(is_active, 1) as is_active FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1");
        $uStmt->execute([$email]);
        $existingUser = $uStmt->fetch() ?: null;
    }

    if ($existingUser) {
        $existingTenantId = $existingUser['tenant_id'] !== null ? intval($existingUser['tenant_id']) : null;
        $isSuperadminUser = (($existingUser['role'] ?? '') === 'Superadmin' && $existingTenantId === null);

        if (!$isSuperadminUser && $existingTenantId !== null && $existingTenantId !== $tenant_id) {
            return [
                'status' => 'conflict_other_tenant',
                'linked' => false,
                'created' => false,
                'user_id' => null,
                'error' => "Email '{$email}' already belongs to a user in another organization workspace.",
            ];
        }

        $targetUid = intval($existingUser['id']);
        if ($employee_id > 0) {
            $otherEmpChk = $pdo->prepare("SELECT id, emp_code FROM hrms_employees WHERE user_id = ? AND tenant_id = ? AND id != ? LIMIT 1");
            $otherEmpChk->execute([$targetUid, $tenant_id, $employee_id]);
            if ($otherEmp = $otherEmpChk->fetch()) {
                return [
                    'status' => 'conflict_other_tenant',
                    'linked' => false,
                    'created' => false,
                    'user_id' => null,
                    'error' => "Email '{$email}' is already linked to employee {$otherEmp['emp_code']}.",
                ];
            }
            $pdo->prepare("UPDATE hrms_employees SET user_id = ? WHERE id = ? AND tenant_id = ?")->execute([$targetUid, $employee_id, $tenant_id]);
        }

        $updFields = ["first_name = ?", "last_name = ?", "contact = ?", "gender = ?"];
        $updParams = [$first_name, $last_name, (string)$phone, (string)($gender ?: 'Other')];

        if ($email !== '' && strtolower($email) !== strtolower((string)$existingUser['email'])) {
            $dupEmail = $pdo->prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND id != ? LIMIT 1");
            $dupEmail->execute([$email, $targetUid]);
            if (!$dupEmail->fetch()) {
                $updFields[] = "email = ?";
                $updParams[] = $email;
            }
        }

        if (array_key_exists('is_active', $options) && $options['is_active'] !== null && ($existingUser['role'] ?? '') !== 'Superadmin') {
            $updFields[] = "is_active = ?";
            $updParams[] = !empty($options['is_active']) ? 1 : 0;
        }

        if (!empty($options['sync_role_and_apps']) && ($existingUser['role'] ?? '') !== 'Superadmin') {
            if (!empty($options['role'])) {
                $targetRole = normalizeErpRole($options['role'], $existingUser['role'] ?: 'Employee');
                if ($targetRole === 'Superadmin') $targetRole = $existingUser['role'] ?: 'Employee';
                if ($callerRole === 'Manager' && $targetRole === 'Admin') $targetRole = $existingUser['role'] ?: 'Employee';
                $updFields[] = "role = ?";
                $updParams[] = $targetRole;
            }
            if ($requestedPassword !== '' && strlen($requestedPassword) >= 6) {
                $updFields[] = "password = ?";
                $updParams[] = password_hash($requestedPassword, PASSWORD_BCRYPT);
            }
        }

        $updParams[] = $targetUid;
        $pdo->prepare("UPDATE users SET " . implode(', ', $updFields) . " WHERE id = ?")->execute($updParams);

        $tenantAppsStmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
        $tenantAppsStmt->execute([$tenant_id]);
        $tenantGrantedApps = array_values(array_unique(array_map('strtolower', $tenantAppsStmt->fetchAll(PDO::FETCH_COLUMN) ?: [])));

        if (!empty($options['sync_role_and_apps']) && isset($options['assigned_apps']) && is_array($options['assigned_apps']) && !$isSuperadminUser) {
            $fallbackApps = !empty($tenantGrantedApps) ? $tenantGrantedApps : ['hrms'];
            $validApps = sanitizeAssignedApps($options['assigned_apps'], $fallbackApps);
            if (!empty($tenantGrantedApps)) {
                $scoped = array_values(array_intersect($validApps, $tenantGrantedApps));
                $validApps = !empty($scoped) ? $scoped : $tenantGrantedApps;
            }
            $pdo->prepare("DELETE FROM user_apps WHERE user_id = ?")->execute([$targetUid]);
            $insApp = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
            foreach ($validApps as $aid) {
                $insApp->execute([$targetUid, $aid, $tenant_id]);
            }
        }

        $reStmt = $pdo->prepare("SELECT role, COALESCE(is_active, 1) as is_active FROM users WHERE id = ? LIMIT 1");
        $reStmt->execute([$targetUid]);
        $curUser = $reStmt->fetch();
        $appStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ?");
        $appStmt->execute([$targetUid]);

        return [
            'status' => $linkedUserId ? 'synced_existing' : 'linked_existing',
            'linked' => true,
            'created' => false,
            'user_id' => $targetUid,
            'email' => $email ?: $existingUser['email'],
            'role' => $curUser ? $curUser['role'] : $existingUser['role'],
            'is_active' => $curUser ? intval($curUser['is_active']) : intval($existingUser['is_active']),
            'assigned_apps' => $appStmt->fetchAll(PDO::FETCH_COLUMN),
        ];
    }

    if (!$createLogin || empty($email)) {
        return [
            'status' => 'hr_only',
            'linked' => false,
            'created' => false,
            'user_id' => null,
        ];
    }

    $role = normalizeErpRole($options['role'] ?? 'Employee', 'Employee');
    if ($role === 'Superadmin') {
        $role = 'Employee';
    }
    if ($callerRole === 'Manager' && $role === 'Admin') {
        $role = 'Manager';
    }

    $tenantAppsStmtNew = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
    $tenantAppsStmtNew->execute([$tenant_id]);
    $tenantGrantedNew = array_values(array_unique(array_map('strtolower', $tenantAppsStmtNew->fetchAll(PDO::FETCH_COLUMN) ?: [])));
    $defaultFallbackApps = !empty($tenantGrantedNew) ? $tenantGrantedNew : ['hrms'];

    $assignedApps = sanitizeAssignedApps($options['assigned_apps'] ?? $defaultFallbackApps, $defaultFallbackApps);
    if (!empty($tenantGrantedNew)) {
        $scopedNew = array_values(array_intersect($assignedApps, $tenantGrantedNew));
        $assignedApps = !empty($scopedNew) ? $scopedNew : $tenantGrantedNew;
    }
    $isGeneratedPassword = false;
    if ($requestedPassword !== '') {
        $plainPassword = $requestedPassword;
    } else {
        $plainPassword = generateReadableTempPassword(10);
        $isGeneratedPassword = true;
    }
    $hashedPassword = password_hash($plainPassword, PASSWORD_BCRYPT);
    $isActive = array_key_exists('is_active', $options) && $options['is_active'] !== null
        ? (!empty($options['is_active']) ? 1 : 0)
        : 1;

    if ($isActive === 1) {
        try {
            $limStmt = $pdo->prepare("SELECT subscription_status, trial_user_limit FROM tenants WHERE id = ? LIMIT 1");
            $limStmt->execute([$tenant_id]);
            $tLimRow = $limStmt->fetch(PDO::FETCH_ASSOC);
            if ($tLimRow && strtolower((string)($tLimRow['subscription_status'] ?? '')) === 'trialing' && !empty($tLimRow['trial_user_limit'])) {
                $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM users WHERE tenant_id = ? AND COALESCE(is_active, 1) = 1");
                $cntStmt->execute([$tenant_id]);
                if (intval($cntStmt->fetchColumn()) >= intval($tLimRow['trial_user_limit'])) {
                    return [
                        'status' => 'conflict_other_tenant',
                        'linked' => false,
                        'created' => false,
                        'user_id' => null,
                        'error' => "Free trial active seat limit ({$tLimRow['trial_user_limit']} users) reached. Upgrade your plan to provision more login accounts.",
                    ];
                }
            }
        } catch (\Throwable $e) {}
    }

    $ins = $pdo->prepare("INSERT INTO users (first_name, last_name, email, contact, gender, address, password, role, is_active, tenant_id, is_first_login) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, 1)");
    $ins->execute([$first_name, $last_name, $email, (string)$phone, (string)($gender ?: 'Other'), $hashedPassword, $role, $isActive, $tenant_id]);
    $newUserId = intval($pdo->lastInsertId());

    if ($employee_id > 0) {
        $pdo->prepare("UPDATE hrms_employees SET user_id = ? WHERE id = ? AND tenant_id = ?")->execute([$newUserId, $employee_id, $tenant_id]);
    }

    $insApp = $pdo->prepare("INSERT IGNORE INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
    foreach ($assignedApps as $appId) {
        $insApp->execute([$newUserId, $appId, $tenant_id]);
    }

    $mailResult = ['sent' => false, 'error' => ''];
    if (!array_key_exists('send_welcome_email', $options) || !empty($options['send_welcome_email'])) {
        $mailResult = sendWelcomeEmail($pdo, $email, $first_name, $last_name, $plainPassword, $tenant_id);
    }

    $out = [
        'status' => 'created',
        'linked' => true,
        'created' => true,
        'user_id' => $newUserId,
        'email' => $email,
        'role' => $role,
        'is_active' => $isActive,
        'assigned_apps' => $assignedApps,
        'email_sent' => $mailResult['sent'],
        'email_error' => $mailResult['error'],
    ];
    if ($isGeneratedPassword) {
        $out['generated_password'] = $plainPassword;
    }
    return $out;
}

/**
 * Update login active status on the user linked to an HRMS employee (and revoke sessions when disabled).
 */
function setEmployeeLinkedUserActiveState($pdo, $tenant_id, $employee_id, $is_active) {
    ensureUserEmployeeSyncSchema($pdo);
    $stmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
    $stmt->execute([intval($employee_id), intval($tenant_id)]);
    $uid = $stmt->fetchColumn();
    if (!$uid) return false;

    $uid = intval($uid);
    $activeInt = $is_active ? 1 : 0;
    $pdo->prepare("UPDATE users SET is_active = ? WHERE id = ? AND role != 'Superadmin'")->execute([$activeInt, $uid]);

    if (!$is_active) {
        try {
            $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE user_id = ? AND status = 'active'")->execute([$uid]);
        } catch (\Throwable $e) {
            // Optional table guard
        }
    }
    return true;
}

/**
 * Backward-compatible wrapper defaulting new accounts to 'Employee' with HRMS access.
 */
function syncHRMSToUser($pdo, $tenant_id, $email, $first_name, $last_name, $phone, $gender, $employee_id = 0, $options = []) {
    return provisionEmployeeUserAccount($pdo, $tenant_id, $employee_id, $email, $first_name, $last_name, $phone, $gender, $options);
}

/**
 * Send Welcome Email to newly provisioned user with credentials.
 */
function sendWelcomeEmail($pdo, $email, $first_name, $last_name, $password, $tenant_id = 1) {
    try {
        $protocol = 'http';
        if (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') {
            $protocol = 'https';
        } elseif (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
            $protocol = 'https';
        } elseif (isset($_SERVER['SERVER_PORT']) && $_SERVER['SERVER_PORT'] == 443) {
            $protocol = 'https';
        }

        $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'localhost';
        $request_uri = isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/api/users.php';
        $request_path = explode('?', $request_uri)[0];
        $base_path = preg_replace('/(\/api)?(\/modules\/hrms\/employees|\/core\/users|\/core\/sync_helper|\/users)(\.php)?$/i', '', rtrim($request_path, '/'));
        $base_path = rtrim($base_path, '/') . '/';
        $login_link = $protocol . "://" . $host . $base_path . "login";

        $mail = getMailer($pdo, $tenant_id ?: 1);
        $mail->addAddress($email, "$first_name $last_name");
        $mail->isHTML(true);
        $mail->Subject = 'Welcome to SAR Workforce - Your Account Details';
        $mail->Body    = "
            <html>
            <head>
                <style>
                    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333333; }
                    .container { padding: 20px; border: 1px solid #dddddd; border-radius: 8px; max-width: 600px; margin: 0 auto; background-color: #f9f9f9; }
                    .header { font-size: 18px; font-weight: bold; color: #0f1425; margin-bottom: 20px; }
                    .credentials { background-color: #e2e8f0; padding: 15px; border-radius: 6px; font-family: monospace; margin: 15px 0; }
                    .button { display: inline-block; padding: 10px 20px; background-color: #3b82f6; color: #ffffff !important; text-decoration: none; border-radius: 5px; font-weight: bold; margin-top: 15px; }
                    .footer { font-size: 12px; color: #888888; margin-top: 25px; border-top: 1px solid #dddddd; padding-top: 10px; }
                </style>
            </head>
            <body>
                <div class='container'>
                    <div class='header'>Welcome, $first_name!</div>
                    <p>Your user account has been successfully created by your administrator.</p>
                    <p>Use the credentials below to log in:</p>
                    
                    <div class='credentials'>
                        <strong>Login URL:</strong> <a href='$login_link'>$login_link</a><br/>
                        <strong>Email:</strong> $email<br/>
                        <strong>Password:</strong> $password
                    </div>
                    
                    <a href='$login_link' class='button'>Log In Now</a>
                    
                    <div class='footer'>
                        This is an automated system email. Please do not reply directly.
                    </div>
                </div>
            </body>
            </html>
        ";
        $mail->send();
        if (function_exists('logEmailAttempt')) {
            logEmailAttempt($pdo, $email, $mail->Subject, 'Success');
        }
        return ['sent' => true, 'error' => ''];
    } catch (\Throwable $e) {
        $email_error = isset($mail) ? ($mail->ErrorInfo ?: $e->getMessage()) : $e->getMessage();
        if (function_exists('logEmailAttempt')) {
            logEmailAttempt($pdo, $email, 'Welcome to SAR Workforce - Your Account Details', 'Failed', $email_error);
        }
        return ['sent' => false, 'error' => $email_error];
    }
}
?>
