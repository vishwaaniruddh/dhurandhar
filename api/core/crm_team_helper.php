<?php
// crm_team_helper.php - Shared CRM Team Reporting Hierarchy & Field Visits Schema Helpers

require_once __DIR__ . '/db.php';

if (!function_exists('ensureCrmVisitsAndTeamSchema')) {
    function ensureCrmVisitsAndTeamSchema(PDO $pdo): void
    {
        static $ensured = false;
        if ($ensured) {
            return;
        }
        $ensured = true;

        ensureUserEmployeeSyncSchema($pdo);

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS `crm_visits` (
                    `id` INT AUTO_INCREMENT PRIMARY KEY,
                    `tenant_id` INT NOT NULL DEFAULT 1,
                    `user_id` INT NOT NULL,
                    `employee_id` INT NULL DEFAULT NULL,
                    `agent_name` VARCHAR(160) NOT NULL,
                    `lead_id` INT NULL DEFAULT NULL,
                    `lead_name` VARCHAR(200) NULL DEFAULT NULL,
                    `client_company` VARCHAR(200) NULL DEFAULT NULL,
                    `contact_person` VARCHAR(160) NULL DEFAULT NULL,
                    `contact_phone` VARCHAR(60) NULL DEFAULT NULL,
                    `visit_type` VARCHAR(50) NOT NULL DEFAULT 'Site Visit',
                    `visit_status` VARCHAR(30) NOT NULL DEFAULT 'Checked In',
                    `outcome` VARCHAR(80) NULL DEFAULT NULL,
                    `summary` TEXT NULL,
                    `next_followup_date` DATE NULL DEFAULT NULL,
                    `checkin_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    `checkout_at` DATETIME NULL DEFAULT NULL,
                    `duration_minutes` INT NULL DEFAULT NULL,
                    `checkin_lat` DECIMAL(10,7) NULL DEFAULT NULL,
                    `checkin_lng` DECIMAL(10,7) NULL DEFAULT NULL,
                    `checkin_address` VARCHAR(255) NULL DEFAULT NULL,
                    `checkout_lat` DECIMAL(10,7) NULL DEFAULT NULL,
                    `checkout_lng` DECIMAL(10,7) NULL DEFAULT NULL,
                    `checkout_address` VARCHAR(255) NULL DEFAULT NULL,
                    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    KEY `idx_crm_visits_tenant_user` (`tenant_id`, `user_id`, `checkin_at`),
                    KEY `idx_crm_visits_tenant_lead` (`tenant_id`, `lead_id`),
                    KEY `idx_crm_visits_status` (`tenant_id`, `visit_status`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            $actCols = [
                'actor_user_id' => 'INT NULL DEFAULT NULL AFTER tenant_id',
                'latitude' => 'DECIMAL(10,7) NULL DEFAULT NULL AFTER actor_user_id',
                'longitude' => 'DECIMAL(10,7) NULL DEFAULT NULL AFTER latitude',
                'location_address' => 'VARCHAR(255) NULL DEFAULT NULL AFTER longitude',
                'outcome' => 'VARCHAR(80) NULL DEFAULT NULL AFTER location_address',
                'next_followup_date' => 'DATE NULL DEFAULT NULL AFTER outcome',
            ];
            foreach ($actCols as $col => $ddl) {
                $chk = $pdo->query("SHOW COLUMNS FROM `lead_activities` LIKE '{$col}'");
                if ($chk && !$chk->fetch()) {
                    $pdo->exec("ALTER TABLE `lead_activities` ADD COLUMN `{$col}` {$ddl}");
                }
            }
        } catch (\Throwable $e) {
            error_log('ensureCrmVisitsAndTeamSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getTenantCrmUsersWithHierarchy')) {
    /**
     * Returns active tenant users enriched with employee_id, emp_code, and effective reports_to_user_id.
     */
    function getTenantCrmUsersWithHierarchy(PDO $pdo, int $tenantId): array
    {
        ensureCrmVisitsAndTeamSchema($pdo);
        $stmt = $pdo->prepare("
            SELECT u.id AS user_id,
                   u.first_name,
                   u.last_name,
                   CONCAT(TRIM(COALESCE(u.first_name, '')), ' ', TRIM(COALESCE(u.last_name, ''))) AS full_name,
                   u.email,
                   u.contact,
                   u.role,
                   COALESCE(u.is_active, 1) AS is_active,
                   u.reports_to_user_id,
                   e.id AS employee_id,
                   e.emp_code,
                   e.reporting_manager_id,
                   mgr.user_id AS hrms_manager_user_id
            FROM users u
            LEFT JOIN hrms_employees e ON e.id = (
                SELECT he.id FROM hrms_employees he
                WHERE he.user_id = u.id AND he.tenant_id = u.tenant_id
                ORDER BY he.id ASC LIMIT 1
            )
            LEFT JOIN hrms_employees mgr ON e.reporting_manager_id = mgr.id AND mgr.tenant_id = u.tenant_id
            WHERE u.tenant_id = ?
              AND COALESCE(u.is_active, 1) = 1
            ORDER BY u.first_name ASC, u.last_name ASC
        ");
        $stmt->execute([$tenantId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $byUid = [];
        foreach ($rows as &$r) {
            $r['user_id'] = intval($r['user_id']);
            $r['employee_id'] = !empty($r['employee_id']) ? intval($r['employee_id']) : null;
            $effectiveMgr = !empty($r['reports_to_user_id'])
                ? intval($r['reports_to_user_id'])
                : (!empty($r['hrms_manager_user_id']) ? intval($r['hrms_manager_user_id']) : null);
            if ($effectiveMgr === $r['user_id']) {
                $effectiveMgr = null;
            }
            $r['reports_to_user_id'] = $effectiveMgr;
            $r['full_name'] = trim((string)$r['full_name']) ?: $r['email'];
            $byUid[$r['user_id']] = $r;
        }
        unset($r);

        foreach ($rows as &$r) {
            $mgrId = $r['reports_to_user_id'];
            $r['reports_to_name'] = ($mgrId && isset($byUid[$mgrId])) ? $byUid[$mgrId]['full_name'] : null;
        }
        unset($r);

        return $rows;
    }
}

if (!function_exists('getReportingSubordinateUserIds')) {
    /**
     * Collects all direct & nested user IDs reporting to $managerUserId (cycle-safe BFS).
     */
    function getReportingSubordinateUserIds(array $allUsers, int $managerUserId, bool $recursive = true): array
    {
        $childrenByMgr = [];
        foreach ($allUsers as $u) {
            $mgrId = !empty($u['reports_to_user_id']) ? intval($u['reports_to_user_id']) : 0;
            if ($mgrId > 0) {
                $childrenByMgr[$mgrId][] = intval($u['user_id']);
            }
        }

        $result = [];
        $visited = [$managerUserId => true];
        $queue = [$managerUserId];
        $depth = 0;

        while (!empty($queue)) {
            $cur = array_shift($queue);
            $direct = $childrenByMgr[$cur] ?? [];
            foreach ($direct as $childUid) {
                if (isset($visited[$childUid])) {
                    continue;
                }
                $visited[$childUid] = true;
                $result[] = $childUid;
                if ($recursive) {
                    $queue[] = $childUid;
                }
            }
            $depth++;
            if (!$recursive && $depth >= 1) {
                break;
            }
        }

        return $result;
    }
}

if (!function_exists('getCrmTeamAccessScope')) {
    /**
     * Resolves what team members / names the current user is allowed to track in Leads & Sales CRM.
     * Supports:
     * - Admin / Superadmin: whole tenant (or filterable to any manager's direct/nested reports)
     * - Manager: whole tenant (or their own reporting team via scope=my_team)
     * - Sales Associate / Employee: themselves + any associates reporting to them (if 4-5 SAs report to them!)
     */
    function getCrmTeamAccessScope(PDO $pdo, int $tenantId, array $user): array
    {
        $callerUid = intval($user['user_id'] ?? ($user['id'] ?? 0));
        $role = (string)($user['role'] ?? 'Sales Associate');
        $allUsers = getTenantCrmUsersWithHierarchy($pdo, $tenantId);

        $byUid = [];
        $byNameLower = [];
        foreach ($allUsers as $u) {
            $byUid[$u['user_id']] = $u;
            $fullLower = strtolower(trim($u['full_name']));
            if ($fullLower !== '') {
                $byNameLower[$fullLower] = $u['user_id'];
            }
        }

        $directAndNestedIds = $callerUid > 0 ? getReportingSubordinateUserIds($allUsers, $callerUid, true) : [];
        $directReportIds = $callerUid > 0 ? getReportingSubordinateUserIds($allUsers, $callerUid, false) : [];

        $isAdmin = in_array($role, ['Admin', 'Superadmin'], true);
        $isManager = ($role === 'Manager');
        $isFullOrgViewer = ($isAdmin || $isManager);
        $hasTeam = count($directAndNestedIds) > 0;

        $visibleUserIds = [];
        if ($isFullOrgViewer) {
            foreach ($allUsers as $u) {
                $visibleUserIds[] = $u['user_id'];
            }
        } else {
            if ($callerUid > 0) {
                $visibleUserIds[] = $callerUid;
            }
            foreach ($directAndNestedIds as $subId) {
                if (!in_array($subId, $visibleUserIds, true)) {
                    $visibleUserIds[] = $subId;
                }
            }
        }

        $visibleNames = [];
        $visibleFirstNames = [];
        foreach ($visibleUserIds as $uid) {
            if (!isset($byUid[$uid])) {
                continue;
            }
            $uRow = $byUid[$uid];
            if (!empty($uRow['full_name'])) {
                $visibleNames[] = $uRow['full_name'];
            }
            if (!empty($uRow['first_name'])) {
                $visibleFirstNames[] = trim($uRow['first_name']);
            }
        }

        return [
            'caller_user_id' => $callerUid,
            'role' => $role,
            'is_admin' => $isAdmin,
            'is_manager' => $isManager,
            'is_full_org_viewer' => $isFullOrgViewer,
            'has_team' => $hasTeam,
            'all_users' => $allUsers,
            'users_by_id' => $byUid,
            'user_ids_by_name_lower' => $byNameLower,
            'direct_report_ids' => $directReportIds,
            'team_member_ids' => $directAndNestedIds,
            'visible_user_ids' => $visibleUserIds,
            'visible_names' => array_values(array_unique($visibleNames)),
            'visible_first_names' => array_values(array_unique($visibleFirstNames)),
        ];
    }
}

if (!function_exists('validateUserReportingAssignment')) {
    function validateUserReportingAssignment(PDO $pdo, int $tenantId, int $associateUserId, ?int $supervisorUserId): array
    {
        if ($associateUserId <= 0) {
            return ['success' => false, 'error' => 'Associate user ID is required.'];
        }
        if ($supervisorUserId === null || $supervisorUserId <= 0) {
            return ['success' => true, 'supervisor_user_id' => null];
        }
        if ($supervisorUserId === $associateUserId) {
            return ['success' => false, 'error' => 'A user cannot report to themselves.'];
        }

        $stmt = $pdo->prepare("SELECT id, reports_to_user_id FROM users WHERE tenant_id = ?");
        $stmt->execute([$tenantId]);
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $map[intval($r['id'])] = !empty($r['reports_to_user_id']) ? intval($r['reports_to_user_id']) : null;
        }
        if (!array_key_exists($associateUserId, $map) || !array_key_exists($supervisorUserId, $map)) {
            return ['success' => false, 'error' => 'User or supervisor does not belong to this workspace.'];
        }

        $cursor = $supervisorUserId;
        $visited = [];
        while ($cursor !== null) {
            if ($cursor === $associateUserId) {
                return ['success' => false, 'error' => 'Circular reporting line detected: supervisor already reports to this user.'];
            }
            if (isset($visited[$cursor])) {
                break;
            }
            $visited[$cursor] = true;
            $cursor = $map[$cursor] ?? null;
        }

        return ['success' => true, 'supervisor_user_id' => $supervisorUserId];
    }
}

if (!function_exists('syncEmployeeReportingManagerFromUser')) {
    /**
     * Syncs users.reports_to_user_id <-> hrms_employees.reporting_manager_id when linking or updating either record.
     */
    function syncEmployeeReportingManagerFromUser(PDO $pdo, int $tenantId, int $userId, ?int $supervisorUserId): void
    {
        try {
            $mgrEmpId = null;
            if ($supervisorUserId && $supervisorUserId > 0) {
                $mStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE user_id = ? AND tenant_id = ? ORDER BY id ASC LIMIT 1");
                $mStmt->execute([$supervisorUserId, $tenantId]);
                $found = $mStmt->fetchColumn();
                if ($found) {
                    $mgrEmpId = intval($found);
                }
            }
            $pdo->prepare("UPDATE hrms_employees SET reporting_manager_id = ? WHERE user_id = ? AND tenant_id = ?")
                ->execute([$mgrEmpId, $userId, $tenantId]);
        } catch (\Throwable $e) {
            // Non-fatal
        }
    }
}
