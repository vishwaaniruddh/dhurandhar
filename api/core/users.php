<?php
// users.php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/sync_helper.php';
require_once __DIR__ . '/trial_helper.php';
require_once __DIR__ . '/crm_team_helper.php';
require_once __DIR__ . '/../modules/hrms/offices_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
ensureUserEmployeeSyncSchema($pdo);
ensureHrmsOfficesAndGeofenceSchema($pdo);

switch ($method) {
    case 'GET':
        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if ($id !== null) {
            try {
                $stmt = $pdo->prepare("
                    SELECT u.id, u.first_name, u.last_name, u.email, u.contact, u.gender, u.address, u.profile_photo,
                           u.role, COALESCE(u.is_active, 1) as is_active, u.tenant_id, u.reports_to_user_id, u.created_at,
                           t.name as tenant_name, t.currency_name, t.currency_symbol,
                           CONCAT(TRIM(COALESCE(mgr_u.first_name, '')), ' ', TRIM(COALESCE(mgr_u.last_name, ''))) as reports_to_name,
                           e.id as employee_id, e.emp_code, e.office_id, o.name as office_name
                    FROM users u
                    LEFT JOIN tenants t ON u.tenant_id = t.id
                    LEFT JOIN users mgr_u ON u.reports_to_user_id = mgr_u.id
                    LEFT JOIN hrms_employees e ON e.id = (
                        SELECT he.id FROM hrms_employees he WHERE he.user_id = u.id ORDER BY he.id ASC LIMIT 1
                    )
                    LEFT JOIN hrms_offices o ON e.office_id = o.id
                    WHERE u.id = ?
                ");
                $stmt->execute([$id]);
                $user = $stmt->fetch();
                if ($user) {
                    $astmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
                    $astmt->execute([$user['id']]);
                    $user['assigned_apps'] = $astmt->fetchAll(PDO::FETCH_COLUMN);

                    echo json_encode(["success" => true, "data" => $user]);
                } else {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "User not found"]);
                }
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
            break;
        }

        // Retrieve all users (Tenant admin sees own users, Superadmin sees all)
        try {
            $token = getBearerToken();
            $decoded = $token ? jwt_decode($token) : null;
            $role = $decoded['role'] ?? null;

            if ($role === 'Superadmin') {
                backfillEmployeeUserLinks($pdo, null);
                $stmt = $pdo->query("
                    SELECT u.id, u.first_name, u.last_name, u.email, u.contact, u.gender, u.address, u.profile_photo,
                           u.role, COALESCE(u.is_active, 1) as is_active, u.tenant_id, u.reports_to_user_id, u.created_at,
                           t.name as tenant_name,
                           CONCAT(TRIM(COALESCE(mgr_u.first_name, '')), ' ', TRIM(COALESCE(mgr_u.last_name, ''))) as reports_to_name,
                           e.id as employee_id, e.emp_code, e.office_id, o.name as office_name
                    FROM users u
                    LEFT JOIN tenants t ON u.tenant_id = t.id
                    LEFT JOIN users mgr_u ON u.reports_to_user_id = mgr_u.id
                    LEFT JOIN hrms_employees e ON e.id = (
                        SELECT he.id FROM hrms_employees he WHERE he.user_id = u.id ORDER BY he.id ASC LIMIT 1
                    )
                    LEFT JOIN hrms_offices o ON e.office_id = o.id
                    ORDER BY u.created_at DESC
                ");
                $users = $stmt->fetchAll();
            } else {
                $tenant_id = getTenantId();
                backfillEmployeeUserLinks($pdo, $tenant_id);
                $stmt = $pdo->prepare("
                    SELECT u.id, u.first_name, u.last_name, u.email, u.contact, u.gender, u.address, u.profile_photo,
                           u.role, COALESCE(u.is_active, 1) as is_active, u.reports_to_user_id, u.created_at,
                           CONCAT(TRIM(COALESCE(mgr_u.first_name, '')), ' ', TRIM(COALESCE(mgr_u.last_name, ''))) as reports_to_name,
                           e.id as employee_id, e.emp_code, e.office_id, o.name as office_name
                    FROM users u
                    LEFT JOIN users mgr_u ON u.reports_to_user_id = mgr_u.id
                    LEFT JOIN hrms_employees e ON e.id = (
                        SELECT he.id FROM hrms_employees he WHERE he.user_id = u.id ORDER BY he.id ASC LIMIT 1
                    )
                    LEFT JOIN hrms_offices o ON e.office_id = o.id
                    WHERE u.tenant_id = ?
                    ORDER BY u.created_at DESC
                ");
                $stmt->execute([$tenant_id]);
                $users = $stmt->fetchAll();
            }

            try {
                $pdo->exec("DELETE FROM user_apps WHERE LOWER(app_id) = 'array' OR TRIM(app_id) = ''");
            } catch (\Throwable $e) {}

            $astmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
            foreach ($users as &$u) {
                $astmt->execute([$u['id']]);
                $u['assigned_apps'] = $astmt->fetchAll(PDO::FETCH_COLUMN);
            }

            echo json_encode(["success" => true, "data" => $users]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;


    case 'POST':
    case 'PUT':
        $rawBody = file_get_contents("php://input") ?: '';
        $data = json_decode($rawBody, true);
        if (!is_array($data)) {
            $data = [];
        }

        // Handle User Impersonation (Admin impersonating employee)
        if ($method === 'POST' && isset($data['action']) && $data['action'] === 'impersonate') {
            $token = getBearerToken();
            if (!$token) {
                http_response_code(401);
                echo json_encode(["success" => false, "error" => "Unauthorized"]);
                exit();
            }
            $decoded = jwt_decode($token);
            if (!$decoded || ($decoded['role'] !== 'Admin' && $decoded['role'] !== 'Superadmin')) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin can impersonate users."]);
                exit();
            }

            $target_user_id = isset($data['user_id']) ? intval($data['user_id']) : 0;
            $ustmt = $pdo->prepare("SELECT id, role, tenant_id FROM users WHERE id = ? AND tenant_id = ? LIMIT 1");
            $ustmt->execute([$target_user_id, $decoded['tenant_id']]);
            $targetUser = $ustmt->fetch();

            if (!$targetUser) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "User not found or not in your tenant."]);
                exit();
            }

            // Create JWT for impersonated user
            $payload = [
                'user_id' => $targetUser['id'],
                'tenant_id' => $targetUser['tenant_id'],
                'role' => $targetUser['role'],
                'impersonator' => $decoded['user_id']
            ];
            
            $impersonate_token = jwt_encode($payload);
            echo json_encode(["success" => true, "token" => $impersonate_token]);
            exit();
        }

        // Handle Superadmin direct password reset (no current password needed)
        if (isset($data['action']) && $data['action'] === 'superadmin_reset_password') {
            $token = getBearerToken();
            if (!$token) {
                http_response_code(401);
                echo json_encode(["success" => false, "error" => "Unauthorized"]);
                exit();
            }
            $decoded = jwt_decode($token);
            if (!$decoded || $decoded['role'] !== 'Superadmin') {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Superadmin can reset user passwords without verification."]);
                exit();
            }

            $target_user_id = isset($data['user_id']) ? intval($data['user_id']) : 0;
            $new_password = isset($data['new_password']) ? trim($data['new_password']) : '';

            if (!$target_user_id || empty($new_password)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "User ID and new password are required."]);
                exit();
            }

            if (strlen($new_password) < 6) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Password must be at least 6 characters long."]);
                exit();
            }

            $hashed = password_hash($new_password, PASSWORD_BCRYPT);
            $stmt = $pdo->prepare("UPDATE users SET password = ? WHERE id = ?");
            $stmt->execute([$hashed, $target_user_id]);

            echo json_encode(["success" => true, "message" => "User password successfully reset."]);
            exit();
        }

        // Require authenticated caller for user create/update
        $token = getBearerToken();
        $decoded = $token ? jwt_decode($token) : null;
        if (!$decoded || empty($decoded['user_id'])) {
            http_response_code(401);
            echo json_encode(["success" => false, "error" => "Unauthorized - Please sign in again."]);
            exit();
        }
        $callerId = intval($decoded['user_id']);
        $callerRole = $decoded['role'] ?? '';
        $is_caller_superadmin = ($callerRole === 'Superadmin');
        $is_caller_manager = in_array($callerRole, ['Admin', 'Manager', 'Superadmin'], true);

        // Unify FormData ($_POST) and JSON ($data) inputs so both clients behave identically
        $src = !empty($_POST) ? $_POST : $data;

        $id = isset($src['id']) && $src['id'] !== '' ? intval($src['id']) : null;
        $first_name = trim((string) ($src['first_name'] ?? ''));
        $last_name = trim((string) ($src['last_name'] ?? ''));
        $email = trim((string) ($src['email'] ?? ''));
        $contact = trim((string) ($src['contact'] ?? ''));
        $gender = trim((string) ($src['gender'] ?? 'Other')) ?: 'Other';
        $address = trim((string) ($src['address'] ?? ''));
        $password = (string) ($src['password'] ?? '');
        $role = normalizeErpRole((string) ($src['role'] ?? ''), '');
        $sync_to_hrms = !empty($src['sync_to_hrms']) && $src['sync_to_hrms'] !== 'false' && $src['sync_to_hrms'] !== '0';
        $office_id = (isset($src['office_id']) && $src['office_id'] !== '' && $src['office_id'] !== 'null' && $src['office_id'] !== null)
            ? intval($src['office_id'])
            : null;
        if ($office_id) {
            $sync_to_hrms = true;
        }
        $has_is_active_param = array_key_exists('is_active', $src);
        $is_active_val = $has_is_active_param ? ((!empty($src['is_active']) && $src['is_active'] !== 'false' && $src['is_active'] !== '0') ? 1 : 0) : 1;
        $has_reports_to_param = array_key_exists('reports_to_user_id', $src);
        $reports_to_user_id = (isset($src['reports_to_user_id']) && $src['reports_to_user_id'] !== '' && $src['reports_to_user_id'] !== 'null' && $src['reports_to_user_id'] !== null)
            ? intval($src['reports_to_user_id'])
            : null;

        $rawApps = $src['assigned_apps'] ?? [];
        if (is_string($rawApps)) {
            $decodedApps = json_decode($rawApps, true);
            $rawAppsList = is_array($decodedApps) ? $decodedApps : [];
        } elseif (is_array($rawApps)) {
            $rawAppsList = $rawApps;
        } else {
            $rawAppsList = [];
        }

        // Normalize strictly to valid lowercase string app IDs (never insert PHP 'Array' strings)
        $assigned_apps = [];
        foreach ($rawAppsList as $item) {
            $aid = '';
            if (is_array($item)) {
                $aid = trim((string)($item['app_id'] ?? $item['id'] ?? ''));
            } elseif (is_string($item) || is_numeric($item)) {
                $aid = trim((string)$item);
            }
            $aid = strtolower($aid);
            if ($aid !== '' && $aid !== 'array' && preg_match('/^[a-z0-9_-]{2,32}$/', $aid)) {
                $assigned_apps[] = $aid;
            }
        }
        $assigned_apps = array_values(array_unique($assigned_apps));

        if (!$is_caller_manager && ($id === null || $id !== $callerId)) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins or Managers can manage user accounts."]);
            exit();
        }

        // Required fields validation
        if (empty($first_name) || empty($last_name) || empty($email) || empty($role)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing required fields (First Name, Last Name, Email, Role)"]);
            exit();
        }

        // Email validation
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid email address format."]);
            exit();
        }

        // Contact format validation if provided
        if (!empty($contact)) {
            $digitsOnly = preg_replace('/\D/', '', $contact);
            $digitCount = strlen($digitsOnly);
            if ($digitCount < 7 || $digitCount > 15 || !preg_match('/^\+?[0-9\s\-()]+$/', $contact)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Contact Number format. Must be between 7 and 15 digits."]);
                exit();
            }
        }

        // Role validation & privilege escalation guard
        if (!in_array($role, getAllowedErpRoles(), true)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid role specified."]);
            exit();
        }
        if ($role === 'Superadmin' && !$is_caller_superadmin) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Superadmin can assign the Superadmin role."]);
            exit();
        }
        if ($callerRole === 'Manager' && in_array($role, ['Admin', 'Superadmin'], true)) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Managers cannot create or elevate Admin accounts."]);
            exit();
        }

        // Handle Profile Photo Upload if exists
        $profile_photo_path = null;
        if (isset($_FILES['profile_photo']) && $_FILES['profile_photo']['error'] === UPLOAD_ERR_OK) {
            $file_tmp = $_FILES['profile_photo']['tmp_name'];
            $file_name = $_FILES['profile_photo']['name'];
            $file_ext = strtolower(pathinfo($file_name, PATHINFO_EXTENSION));
            
            // Validate extension
            $allowed_exts = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
            if (in_array($file_ext, $allowed_exts)) {
                $upload_dir = 'uploads';
                if (!file_exists($upload_dir)) {
                    mkdir($upload_dir, 0777, true);
                }
                
                $new_file_name = uniqid('user_', true) . '.' . $file_ext;
                $dest_path = $upload_dir . '/' . $new_file_name;
                
                if (move_uploaded_file($file_tmp, $dest_path)) {
                    $profile_photo_path = $dest_path;
                }
            }
        }

        if ($id !== null) {
            // PERFORM UPDATE
            try {
                if ($is_caller_manager) {
                    $fields = [
                        "`first_name` = ?",
                        "`last_name` = ?",
                        "`email` = ?",
                        "`contact` = ?",
                        "`gender` = ?",
                        "`address` = ?",
                        "`role` = ?"
                    ];
                    $params = [$first_name, $last_name, $email, $contact, $gender, $address, $role];

                    if ($has_is_active_param && intval($id) !== $callerId) {
                        $fields[] = "`is_active` = ?";
                        $params[] = $is_active_val;
                    }
                    if ($has_reports_to_param) {
                        $chkSupTid = getTenantId();
                        $repChk = validateUserReportingAssignment($pdo, intval($chkSupTid), intval($id), $reports_to_user_id);
                        if (!$repChk['success']) {
                            http_response_code(400);
                            echo json_encode(["success" => false, "error" => $repChk['error']]);
                            exit();
                        }
                        $fields[] = "`reports_to_user_id` = ?";
                        $params[] = $repChk['supervisor_user_id'];
                    }
                } else {
                    // Self-service profile update cannot escalate role
                    $fields = [
                        "`first_name` = ?",
                        "`last_name` = ?",
                        "`email` = ?",
                        "`contact` = ?",
                        "`gender` = ?",
                        "`address` = ?"
                    ];
                    $params = [$first_name, $last_name, $email, $contact, $gender, $address];
                }

                // If a new photo was uploaded, update path
                if ($profile_photo_path !== null) {
                    $fields[] = "`profile_photo` = ?";
                    $params[] = $profile_photo_path;
                }

                // If password was updated, hash and set it
                if (!empty($password)) {
                    $fields[] = "`password` = ?";
                    $params[] = password_hash($password, PASSWORD_BCRYPT);
                }

                if ($is_caller_superadmin && array_key_exists('tenant_id', $src)) {
                    $rawTid = $src['tenant_id'];
                    $tenant_id_to_set = ($rawTid === null || $rawTid === '' || intval($rawTid) <= 0) ? null : intval($rawTid);
                    $targetRoleForTenant = $role ?: null;
                    if ($tenant_id_to_set === null && $targetRoleForTenant !== 'Superadmin') {
                        http_response_code(400);
                        echo json_encode(["success" => false, "error" => "Only Superadmin accounts can be assigned to No Tenant (System Platform)."]);
                        exit();
                    }
                    $fields[] = "`tenant_id` = ?";
                    $params[] = $tenant_id_to_set;
                }

                $check_stmt = $pdo->prepare("SELECT role, tenant_id FROM users WHERE id = ?");
                $check_stmt->execute([$id]);
                $existing_user = $check_stmt->fetch();
                $prev_tenant_id = ($existing_user && $existing_user['tenant_id'] !== null) ? intval($existing_user['tenant_id']) : null;
                $tenant_changed = $is_caller_superadmin && array_key_exists('tenant_id', $src) && ($prev_tenant_id !== ($tenant_id_to_set ?? null));
                
                if ($is_caller_superadmin || ($existing_user && $existing_user['role'] === 'Superadmin')) {
                    $params[] = $id;
                    $sql = "UPDATE users SET " . implode(", ", $fields) . " WHERE id = ?";
                } else {
                    $tenant_id = getTenantId();
                    $params[] = $id;
                    $params[] = $tenant_id;
                    $sql = "UPDATE users SET " . implode(", ", $fields) . " WHERE id = ? AND tenant_id = ?";
                }
                
                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);

                // If Superadmin moved user away from a tenant (e.g. to System Platform NULL or another tenant), detach/clean old tenant employee row
                if ($tenant_changed && $prev_tenant_id !== null) {
                    $oldEmpStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE user_id = ? AND tenant_id = ?");
                    $oldEmpStmt->execute([$id, $prev_tenant_id]);
                    foreach ($oldEmpStmt->fetchAll(PDO::FETCH_COLUMN) as $oldEmpId) {
                        $oldEmpId = intval($oldEmpId);
                        $hasHistory = false;
                        foreach (['hrms_attendance', 'hrms_payroll_runs', 'hrms_leave_requests', 'hrms_overtime_records', 'hrms_asset_assignments', 'hrms_documents'] as $histTbl) {
                            try {
                                $hChk = $pdo->prepare("SELECT 1 FROM `$histTbl` WHERE employee_id = ? LIMIT 1");
                                $hChk->execute([$oldEmpId]);
                                if ($hChk->fetchColumn()) {
                                    $hasHistory = true;
                                    break;
                                }
                            } catch (\Throwable $e) {}
                        }
                        if ($hasHistory) {
                            $pdo->prepare("UPDATE hrms_employees SET user_id = NULL WHERE id = ? AND tenant_id = ?")->execute([$oldEmpId, $prev_tenant_id]);
                        } else {
                            try { $pdo->prepare("DELETE FROM hrms_leave_balances WHERE employee_id = ? AND tenant_id = ?")->execute([$oldEmpId, $prev_tenant_id]); } catch (\Throwable $e) {}
                            try { $pdo->prepare("DELETE FROM hrms_onboarding_checklists WHERE employee_id = ? AND tenant_id = ?")->execute([$oldEmpId, $prev_tenant_id]); } catch (\Throwable $e) {}
                            $pdo->prepare("DELETE FROM hrms_employees WHERE id = ? AND tenant_id = ?")->execute([$oldEmpId, $prev_tenant_id]);
                        }
                    }
                }

                $t_now_stmt = $pdo->prepare("SELECT tenant_id FROM users WHERE id = ?");
                $t_now_stmt->execute([$id]);
                $actual_tenant_id = $t_now_stmt->fetchColumn();
                $actual_tenant_id = $actual_tenant_id !== false && $actual_tenant_id !== null ? intval($actual_tenant_id) : null;

                if ($is_caller_manager && is_array($rawAppsList)) {
                    $delStmt = $pdo->prepare("DELETE FROM user_apps WHERE user_id = ?");
                    $delStmt->execute([$id]);

                    $scopedApps = $assigned_apps;
                    if ($actual_tenant_id && $role !== 'Superadmin') {
                        $taStmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
                        $taStmt->execute([$actual_tenant_id]);
                        $tenantAllowed = array_map('strtolower', $taStmt->fetchAll(PDO::FETCH_COLUMN) ?: []);
                        if (!empty($tenantAllowed)) {
                            $scopedApps = array_values(array_intersect($scopedApps, $tenantAllowed));
                        }
                    }

                    if (!empty($scopedApps) && $actual_tenant_id) {
                        $insStmt = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
                        foreach ($scopedApps as $app_id) {
                            $insStmt->execute([$id, $app_id, $actual_tenant_id]);
                        }
                    }
                    $assigned_apps = $scopedApps;
                }

                if ($actual_tenant_id) {
                    syncUserToHRMS($pdo, $actual_tenant_id, $email, $first_name, $last_name, $contact, $gender, $assigned_apps, $id, $sync_to_hrms, $office_id);
                    if ($is_caller_manager && $has_reports_to_param) {
                        syncEmployeeReportingManagerFromUser($pdo, $actual_tenant_id, intval($id), $reports_to_user_id);
                    }
                } elseif (isset($tenant_id) && $tenant_id && !$is_caller_superadmin) {
                    syncUserToHRMS($pdo, $tenant_id, $email, $first_name, $last_name, $contact, $gender, $assigned_apps, $id, $sync_to_hrms, $office_id);
                    if ($is_caller_manager && $has_reports_to_param) {
                        syncEmployeeReportingManagerFromUser($pdo, intval($tenant_id), intval($id), $reports_to_user_id);
                    }
                }

                echo json_encode([
                    "success" => true,
                    "message" => "User updated successfully",
                    "profile_photo" => $profile_photo_path
                ]);
            } catch (PDOException $e) {
                if ($e->getCode() == 23000) {
                    http_response_code(409);
                    echo json_encode(["success" => false, "error" => "Email address already registered"]);
                } else {
                    http_response_code(500);
                    echo json_encode(["success" => false, "error" => $e->getMessage()]);
                }
            }
        } else {
            // PERFORM INSERT
            if (empty($password)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Password is required for new accounts"]);
                exit();
            }

            $hashed_password = password_hash($password, PASSWORD_BCRYPT);

            try {
                $requested_tenant_id = isset($src['tenant_id']) && $src['tenant_id'] !== '' && $src['tenant_id'] !== null
                    ? intval($src['tenant_id'])
                    : null;

                if ($is_caller_superadmin) {
                    $tenant_id = ($role === 'Superadmin' && !$requested_tenant_id) ? null : ($requested_tenant_id ?: getTenantId());
                } else {
                    $tenant_id = getTenantId();
                }

                if ($tenant_id && $is_active_val === 1) {
                    $tState = evaluateTenantTrialState($pdo, $tenant_id);
                    if ($tState && $tState['subscription_status'] === 'trialing' && !empty($tState['trial_user_limit']) && $tState['active_users_count'] >= intval($tState['trial_user_limit'])) {
                        http_response_code(402);
                        echo json_encode([
                            "success" => false,
                            "code" => "TRIAL_USER_LIMIT_REACHED",
                            "error" => "Free trial user limit ({$tState['trial_user_limit']} active seats) reached. Upgrade your plan or ask Superadmin to increase your seat limit."
                        ]);
                        exit();
                    }
                }

                $stmt = $pdo->prepare("INSERT INTO users (first_name, last_name, email, contact, gender, address, profile_photo, password, role, is_active, tenant_id, reports_to_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([$first_name, $last_name, $email, $contact, $gender, $address, $profile_photo_path, $hashed_password, $role, $is_active_val, $tenant_id, $reports_to_user_id]);
                $newId = $pdo->lastInsertId();
                
                $scopedApps = $assigned_apps;
                if ($tenant_id && $role !== 'Superadmin') {
                    $taStmt = $pdo->prepare("SELECT app_id FROM tenant_apps WHERE tenant_id = ? AND LOWER(app_id) != 'array' AND TRIM(app_id) != ''");
                    $taStmt->execute([$tenant_id]);
                    $tenantAllowed = array_map('strtolower', $taStmt->fetchAll(PDO::FETCH_COLUMN) ?: []);
                    if (!empty($tenantAllowed)) {
                        $scopedApps = array_values(array_intersect($scopedApps, $tenantAllowed));
                        if (empty($scopedApps)) {
                            $scopedApps = $tenantAllowed;
                        }
                    }
                }
                if (!empty($scopedApps) && $tenant_id) {
                    $insStmt = $pdo->prepare("INSERT INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");
                    foreach ($scopedApps as $app_id) {
                        $insStmt->execute([$newId, $app_id, $tenant_id]);
                    }
                }
                $assigned_apps = $scopedApps;
                
                $linkedEmployeeId = null;
                if ($tenant_id) {
                    $linkedEmployeeId = syncUserToHRMS($pdo, $tenant_id, $email, $first_name, $last_name, $contact, $gender, $assigned_apps, $newId, $sync_to_hrms, $office_id);
                    if ($has_reports_to_param && $reports_to_user_id) {
                        syncEmployeeReportingManagerFromUser($pdo, intval($tenant_id), intval($newId), $reports_to_user_id);
                    }
                }
                
                // --- Send Welcome Email ---
                $mailResult = sendWelcomeEmail($pdo, $email, $first_name, $last_name, $password, $tenant_id ?: 1);
                $email_sent = $mailResult['sent'];
                $email_error = $mailResult['error'];

                echo json_encode([
                    "success" => true, 
                    "message" => "User created successfully", 
                    "id" => $newId,
                    "employee_id" => $linkedEmployeeId,
                    "profile_photo" => $profile_photo_path,
                    "email_sent" => $email_sent,
                    "email_error" => $email_error
                ]);
            } catch (PDOException $e) {
                $errMsg = $e->getMessage();
                if ($e->getCode() == 23000 && stripos($errMsg, 'Duplicate') !== false) {
                    http_response_code(409);
                    echo json_encode(["success" => false, "error" => "Email address already registered"]);
                } else {
                    http_response_code(500);
                    echo json_encode(["success" => false, "error" => $errMsg]);
                }
            }
        }
        break;

    case 'DELETE':
        $token = getBearerToken();
        $decoded = $token ? jwt_decode($token) : null;
        if (!$decoded || !in_array($decoded['role'] ?? '', ['Admin', 'Manager', 'Superadmin'], true)) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins or Managers can delete users."]);
            exit();
        }

        // Delete user account
        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if ($id === null) {
            $json = json_decode(file_get_contents("php://input"), true);
            $id = isset($json['id']) ? intval($json['id']) : null;
        }

        if ($id === null || $id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing user ID"]);
            exit();
        }

        try {
            if (($decoded['role'] ?? '') === 'Superadmin') {
                $pdo->prepare("UPDATE hrms_employees SET user_id = NULL WHERE user_id = ?")->execute([$id]);
                $stmt = $pdo->prepare("DELETE FROM users WHERE id = ?");
                $stmt->execute([$id]);
            } else {
                $tenant_id = getTenantId();
                $pdo->prepare("UPDATE hrms_employees SET user_id = NULL WHERE user_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
                $stmt = $pdo->prepare("DELETE FROM users WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$id, $tenant_id]);
            }
            echo json_encode(["success" => true, "message" => "User deleted successfully"]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
