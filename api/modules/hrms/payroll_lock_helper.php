<?php
// Pure Salary Revision History & Payroll Lock Helpers (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsRevisionAndLockSchema')) {
    function ensureHrmsRevisionAndLockSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_salary_revisions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                effective_date DATE NOT NULL,
                revision_type VARCHAR(40) NOT NULL DEFAULT 'Appraisal',
                previous_ctc_annual DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                new_ctc_annual DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                previous_monthly_net DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                new_monthly_net DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                increment_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                increment_percent DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                reason VARCHAR(255) NULL DEFAULT NULL,
                breakdown_snapshot TEXT NULL,
                revised_by INT NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_sal_rev_tenant_emp (tenant_id, employee_id, effective_date)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_payroll_locks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                month INT NOT NULL,
                year INT NOT NULL,
                is_locked TINYINT(1) NOT NULL DEFAULT 1,
                locked_by INT NULL DEFAULT NULL,
                locked_by_name VARCHAR(120) NULL DEFAULT NULL,
                locked_at DATETIME NULL DEFAULT NULL,
                lock_reason VARCHAR(255) NULL DEFAULT NULL,
                unlocked_by INT NULL DEFAULT NULL,
                unlocked_at DATETIME NULL DEFAULT NULL,
                unlock_reason VARCHAR(255) NULL DEFAULT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_payroll_lock_period (tenant_id, month, year)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsRevisionAndLockSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('recordSalaryRevisionIfChanged')) {
    function recordSalaryRevisionIfChanged($pdo, $tenant_id, $employee_id, $oldStruct, $newStruct, $revisedByUserId = null, $meta = []) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        if ($empId <= 0) return null;

        $oldCtc = $oldStruct
            ? round(floatval($oldStruct['ctc_annual'] ?? (floatval($oldStruct['net_salary'] ?? 0) * 12)), 2)
            : 0.0;
        $oldNet = $oldStruct ? round(floatval($oldStruct['net_salary'] ?? 0), 2) : 0.0;

        $newCtc = round(floatval($newStruct['ctc_annual'] ?? (floatval($newStruct['net_salary'] ?? 0) * 12)), 2);
        $newNet = round(floatval($newStruct['net_salary'] ?? 0), 2);

        $oldJson = trim((string)($oldStruct['breakdown_json'] ?? ''));
        $newJson = trim((string)($newStruct['breakdown_json'] ?? ''));
        $explicitReason = trim((string)($meta['reason'] ?? ''));

        $changed = !$oldStruct
            || abs($newCtc - $oldCtc) > 0.01
            || abs($newNet - $oldNet) > 0.01
            || ($newJson !== '' && $oldJson !== $newJson)
            || $explicitReason !== '';

        if (!$changed) {
            return null;
        }

        $effectiveDate = trim((string)($meta['effective_date'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $effectiveDate)) {
            $effectiveDate = date('Y-m-d');
        }

        $revType = trim((string)($meta['revision_type'] ?? ''));
        if ($revType === '') {
            $revType = !$oldStruct ? 'Initial Setup' : ($newCtc >= $oldCtc ? 'Appraisal' : 'Adjustment');
        }

        $incAmount = round($newCtc - $oldCtc, 2);
        $incPercent = ($oldCtc > 0) ? round(($incAmount / $oldCtc) * 100, 2) : 0.0;
        $reasonVal = $explicitReason !== ''
            ? mb_substr($explicitReason, 0, 255)
            : (!$oldStruct ? 'Initial CTC structure configured' : 'Salary structure revised');

        $ins = $pdo->prepare("INSERT INTO hrms_salary_revisions
            (tenant_id, employee_id, effective_date, revision_type, previous_ctc_annual, new_ctc_annual,
             previous_monthly_net, new_monthly_net, increment_amount, increment_percent, reason, breakdown_snapshot, revised_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $ins->execute([
            $tid,
            $empId,
            $effectiveDate,
            mb_substr($revType, 0, 40),
            $oldCtc,
            $newCtc,
            $oldNet,
            $newNet,
            $incAmount,
            $incPercent,
            $reasonVal,
            $newJson !== '' ? $newJson : null,
            $revisedByUserId ? intval($revisedByUserId) : null
        ]);

        return intval($pdo->lastInsertId());
    }
}

if (!function_exists('getPayrollLockStatus')) {
    function getPayrollLockStatus($pdo, $tenant_id, $month, $year) {
        $tid = intval($tenant_id ?: 1);
        $m = intval($month);
        $y = intval($year);

        $stmt = $pdo->prepare("SELECT * FROM hrms_payroll_locks WHERE tenant_id = ? AND month = ? AND year = ? LIMIT 1");
        $stmt->execute([$tid, $m, $y]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return [
                'month' => $m,
                'year' => $y,
                'is_locked' => false,
                'locked_by' => null,
                'locked_by_name' => null,
                'locked_at' => null,
                'lock_reason' => null,
                'unlocked_at' => null,
                'unlock_reason' => null,
            ];
        }

        return [
            'month' => $m,
            'year' => $y,
            'is_locked' => !empty($row['is_locked']),
            'locked_by' => $row['locked_by'] ? intval($row['locked_by']) : null,
            'locked_by_name' => $row['locked_by_name'] ?? null,
            'locked_at' => $row['locked_at'] ?? null,
            'lock_reason' => $row['lock_reason'] ?? null,
            'unlocked_at' => $row['unlocked_at'] ?? null,
            'unlock_reason' => $row['unlock_reason'] ?? null,
        ];
    }
}

if (!function_exists('isPayrollPeriodLocked')) {
    function isPayrollPeriodLocked($pdo, $tenant_id, $month, $year) {
        $st = getPayrollLockStatus($pdo, $tenant_id, $month, $year);
        return !empty($st['is_locked']);
    }
}

if (!function_exists('setPayrollPeriodLock')) {
    function setPayrollPeriodLock($pdo, $tenant_id, $month, $year, $locked, $userId = null, $userName = null, $reason = '') {
        $tid = intval($tenant_id ?: 1);
        $m = intval($month);
        $y = intval($year);
        if ($m < 1 || $m > 12 || $y < 2000 || $y > 2100) {
            return ["success" => false, "status_code" => 400, "error" => "Valid month and year are required."];
        }

        $reasonClean = trim((string)$reason);
        $reasonVal = $reasonClean !== '' ? mb_substr($reasonClean, 0, 255) : null;
        $uid = $userId ? intval($userId) : null;
        $uName = trim((string)$userName) !== '' ? mb_substr(trim((string)$userName), 0, 120) : null;

        $chk = $pdo->prepare("SELECT id FROM hrms_payroll_locks WHERE tenant_id = ? AND month = ? AND year = ? LIMIT 1");
        $chk->execute([$tid, $m, $y]);
        $exId = $chk->fetchColumn();

        if ($locked) {
            if ($exId) {
                $upd = $pdo->prepare("UPDATE hrms_payroll_locks
                    SET is_locked = 1, locked_by = ?, locked_by_name = ?, locked_at = CURRENT_TIMESTAMP, lock_reason = ?
                    WHERE id = ?");
                $upd->execute([$uid, $uName, $reasonVal, $exId]);
            } else {
                $ins = $pdo->prepare("INSERT INTO hrms_payroll_locks
                    (tenant_id, month, year, is_locked, locked_by, locked_by_name, locked_at, lock_reason)
                    VALUES (?, ?, ?, 1, ?, ?, CURRENT_TIMESTAMP, ?)");
                $ins->execute([$tid, $m, $y, $uid, $uName, $reasonVal]);
            }
        } else {
            if ($exId) {
                $upd = $pdo->prepare("UPDATE hrms_payroll_locks
                    SET is_locked = 0, unlocked_by = ?, unlocked_at = CURRENT_TIMESTAMP, unlock_reason = ?
                    WHERE id = ?");
                $upd->execute([$uid, $reasonVal, $exId]);
            } else {
                $ins = $pdo->prepare("INSERT INTO hrms_payroll_locks
                    (tenant_id, month, year, is_locked, unlocked_by, unlocked_at, unlock_reason)
                    VALUES (?, ?, ?, 0, ?, CURRENT_TIMESTAMP, ?)");
                $ins->execute([$tid, $m, $y, $uid, $reasonVal]);
            }
        }

        $status = getPayrollLockStatus($pdo, $tid, $m, $y);
        return [
            "success" => true,
            "lock_status" => $status,
            "message" => $locked
                ? "Payroll period locked successfully."
                : "Payroll period unlocked."
        ];
    }
}
