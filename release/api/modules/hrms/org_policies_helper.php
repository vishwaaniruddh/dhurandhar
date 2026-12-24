<?php
// Pure Interactive Org Chart, HR Policy Handbook & Training Hub Helpers (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsOrgAndPolicySchema')) {
    function ensureHrmsOrgAndPolicySchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_policies (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                title VARCHAR(180) NOT NULL,
                category VARCHAR(60) NOT NULL DEFAULT 'HR Policy',
                version VARCHAR(20) NOT NULL DEFAULT '1.0',
                summary VARCHAR(255) NULL DEFAULT NULL,
                content LONGTEXT NULL,
                attachment_path VARCHAR(255) NULL DEFAULT NULL,
                attachment_name VARCHAR(180) NULL DEFAULT NULL,
                requires_ack TINYINT(1) NOT NULL DEFAULT 1,
                status VARCHAR(25) NOT NULL DEFAULT 'Published',
                created_by INT NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_pol_tenant_status (tenant_id, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_policy_acks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                policy_id INT NOT NULL,
                employee_id INT NOT NULL,
                policy_version VARCHAR(20) NOT NULL DEFAULT '1.0',
                acknowledged_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_pol_ack_emp (tenant_id, policy_id, employee_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_trainings (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                title VARCHAR(180) NOT NULL,
                category VARCHAR(60) NOT NULL DEFAULT 'Onboarding',
                description TEXT NULL,
                content_url VARCHAR(500) NULL DEFAULT NULL,
                attachment_path VARCHAR(255) NULL DEFAULT NULL,
                attachment_name VARCHAR(180) NULL DEFAULT NULL,
                duration_minutes INT NOT NULL DEFAULT 30,
                is_mandatory TINYINT(1) NOT NULL DEFAULT 0,
                status VARCHAR(25) NOT NULL DEFAULT 'Active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_trn_tenant_status (tenant_id, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_training_enrollments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                training_id INT NOT NULL,
                employee_id INT NOT NULL,
                status VARCHAR(25) NOT NULL DEFAULT 'Assigned',
                progress INT NOT NULL DEFAULT 0,
                score DECIMAL(5,2) NULL DEFAULT NULL,
                completed_at DATETIME NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_trn_emp (tenant_id, training_id, employee_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsOrgAndPolicySchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('validateManagerAssignment')) {
    /**
     * Ensure assigning $managerId to $employeeId will not create a self-loop or circular hierarchy.
     */
    function validateManagerAssignment($pdo, $tenant_id, $employee_id, $manager_id) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $mgrId = $manager_id ? intval($manager_id) : null;

        if ($empId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Employee ID is required."];
        }
        if ($mgrId === null || $mgrId <= 0) {
            return ["success" => true, "manager_id" => null];
        }
        if ($mgrId === $empId) {
            return ["success" => false, "status_code" => 400, "code" => "SELF_MANAGER", "error" => "An employee cannot report to themselves."];
        }

        // Load tenant employee manager links to walk ancestors cleanly
        $stmt = $pdo->prepare("SELECT id, reporting_manager_id FROM hrms_employees WHERE tenant_id = ?");
        $stmt->execute([$tid]);
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $map[intval($r['id'])] = !empty($r['reporting_manager_id']) ? intval($r['reporting_manager_id']) : null;
        }
        if (!array_key_exists($empId, $map) || !array_key_exists($mgrId, $map)) {
            return ["success" => false, "status_code" => 404, "error" => "Employee or manager not found in this organization."];
        }

        // Walk upward from $mgrId: if we reach $empId, assigning $mgrId creates a cycle!
        $cursor = $mgrId;
        $visited = [];
        while ($cursor !== null) {
            if ($cursor === $empId) {
                return [
                    "success" => false,
                    "status_code" => 400,
                    "code" => "CIRCULAR_MANAGER",
                    "error" => "Circular reporting hierarchy detected: this employee already manages the selected manager."
                ];
            }
            if (isset($visited[$cursor])) break;
            $visited[$cursor] = true;
            $cursor = $map[$cursor] ?? null;
        }

        return ["success" => true, "manager_id" => $mgrId];
    }
}

if (!function_exists('buildOrgChartTree')) {
    function buildOrgChartTree($employees) {
        $byId = [];
        foreach ($employees as $e) {
            $id = intval($e['id']);
            $e['id'] = $id;
            $e['reporting_manager_id'] = !empty($e['reporting_manager_id']) ? intval($e['reporting_manager_id']) : null;
            $e['full_name'] = trim(($e['first_name'] ?? '') . ' ' . ($e['last_name'] ?? '')) ?: ($e['email'] ?? "Emp #{$id}");
            $e['children'] = [];
            $e['direct_reports_count'] = 0;
            $e['total_team_size'] = 0;
            $byId[$id] = $e;
        }

        $roots = [];
        foreach ($byId as $id => &$node) {
            $mgrId = $node['reporting_manager_id'];
            if ($mgrId && $mgrId !== $id && isset($byId[$mgrId])) {
                $byId[$mgrId]['children'][] = $id;
            } else {
                $roots[] = $id;
            }
        }
        unset($node);

        $buildRecursive = function ($nodeId, $ancestors = []) use (&$buildRecursive, &$byId) {
            if (isset($ancestors[$nodeId])) {
                return null;
            }
            $ancestors[$nodeId] = true;
            $n = $byId[$nodeId];
            $childIds = $n['children'];
            $n['children'] = [];
            $teamSize = 0;
            foreach ($childIds as $cid) {
                $childNode = $buildRecursive($cid, $ancestors);
                if ($childNode !== null) {
                    $n['children'][] = $childNode;
                    $teamSize += 1 + intval($childNode['total_team_size']);
                }
            }
            $n['direct_reports_count'] = count($n['children']);
            $n['total_team_size'] = $teamSize;
            return $n;
        };

        $tree = [];
        foreach ($roots as $rid) {
            $built = $buildRecursive($rid, []);
            if ($built !== null) {
                $tree[] = $built;
            }
        }

        return $tree;
    }
}

if (!function_exists('acknowledgeHrmsPolicy')) {
    function acknowledgeHrmsPolicy($pdo, $tenant_id, $policy_id, $employee_id) {
        $tid = intval($tenant_id ?: 1);
        $pid = intval($policy_id);
        $empId = intval($employee_id);
        if ($pid <= 0 || $empId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Policy ID and Employee ID are required."];
        }

        $pStmt = $pdo->prepare("SELECT id, version FROM hrms_policies WHERE id = ? AND tenant_id = ? LIMIT 1");
        $pStmt->execute([$pid, $tid]);
        $pol = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$pol) {
            return ["success" => false, "status_code" => 404, "error" => "Policy not found."];
        }

        $chk = $pdo->prepare("SELECT id FROM hrms_policy_acks WHERE tenant_id = ? AND policy_id = ? AND employee_id = ? LIMIT 1");
        $chk->execute([$tid, $pid, $empId]);
        $exId = $chk->fetchColumn();
        $ver = $pol['version'] ?: '1.0';

        if ($exId) {
            $upd = $pdo->prepare("UPDATE hrms_policy_acks SET policy_version = ?, acknowledged_at = CURRENT_TIMESTAMP WHERE id = ?");
            $upd->execute([$ver, $exId]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_policy_acks (tenant_id, policy_id, employee_id, policy_version, acknowledged_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)");
            $ins->execute([$tid, $pid, $empId, $ver]);
        }

        return ["success" => true, "policy_version" => $ver, "message" => "Policy acknowledged successfully."];
    }
}

if (!function_exists('assignTrainingToEmployees')) {
    function assignTrainingToEmployees($pdo, $tenant_id, $training_id, $employeeIds = []) {
        $tid = intval($tenant_id ?: 1);
        $trId = intval($training_id);
        if ($trId <= 0) return 0;

        if (!empty($employeeIds) && is_array($employeeIds)) {
            $ids = array_values(array_unique(array_filter(array_map('intval', $employeeIds))));
        } else {
            $eStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND status IN ('Active', 'On Probation')");
            $eStmt->execute([$tid]);
            $ids = array_map('intval', $eStmt->fetchAll(PDO::FETCH_COLUMN));
        }

        $chk = $pdo->prepare("SELECT id FROM hrms_training_enrollments WHERE tenant_id = ? AND training_id = ? AND employee_id = ? LIMIT 1");
        $ins = $pdo->prepare("INSERT INTO hrms_training_enrollments (tenant_id, training_id, employee_id, status, progress) VALUES (?, ?, ?, 'Assigned', 0)");

        $count = 0;
        foreach ($ids as $eid) {
            if ($eid <= 0) continue;
            $chk->execute([$tid, $trId, $eid]);
            if ($chk->fetchColumn()) continue;
            $ins->execute([$tid, $trId, $eid]);
            $count++;
        }
        return $count;
    }
}

if (!function_exists('updateHrmsTrainingProgress')) {
    function updateHrmsTrainingProgress($pdo, $tenant_id, $training_id, $employee_id, $progress, $status = null) {
        $tid = intval($tenant_id ?: 1);
        $trId = intval($training_id);
        $empId = intval($employee_id);
        if ($trId <= 0 || $empId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Training ID and Employee ID are required."];
        }

        $pct = max(0, min(100, intval(round(floatval($progress)))));
        $finalStatus = $status && in_array($status, ['Assigned', 'In Progress', 'Completed'], true)
            ? $status
            : ($pct >= 100 ? 'Completed' : ($pct > 0 ? 'In Progress' : 'Assigned'));
        if ($finalStatus === 'Completed') $pct = 100;

        $chk = $pdo->prepare("SELECT id FROM hrms_training_enrollments WHERE tenant_id = ? AND training_id = ? AND employee_id = ? LIMIT 1");
        $chk->execute([$tid, $trId, $empId]);
        $exId = $chk->fetchColumn();

        $completedAt = $finalStatus === 'Completed' ? date('Y-m-d H:i:s') : null;
        if ($exId) {
            $upd = $pdo->prepare("UPDATE hrms_training_enrollments SET status = ?, progress = ?, completed_at = COALESCE(?, completed_at) WHERE id = ?");
            $upd->execute([$finalStatus, $pct, $completedAt, $exId]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_training_enrollments (tenant_id, training_id, employee_id, status, progress, completed_at) VALUES (?, ?, ?, ?, ?, ?)");
            $ins->execute([$tid, $trId, $empId, $finalStatus, $pct, $completedAt]);
        }

        return [
            "success" => true,
            "status" => $finalStatus,
            "progress" => $pct,
            "message" => $finalStatus === 'Completed' ? "Training marked as Completed." : "Training progress updated to {$pct}%."
        ];
    }
}
