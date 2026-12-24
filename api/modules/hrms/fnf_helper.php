<?php
// Pure Full & Final (F&F) Exit Settlement Calculator (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsFnfSchema')) {
    function ensureHrmsFnfSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_fnf_settlements (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                resignation_id INT NULL DEFAULT NULL,
                employee_id INT NOT NULL,
                last_working_date DATE NOT NULL,
                monthly_gross DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                worked_days INT NOT NULL DEFAULT 0,
                prorata_salary DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                unused_leave_days DECIMAL(6,1) NOT NULL DEFAULT 0.0,
                leave_encashment DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                pending_reimbursements DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                pending_overtime DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                bonus_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                notice_shortfall_days INT NOT NULL DEFAULT 0,
                notice_recovery DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                loan_recovery DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                asset_recovery DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                other_deductions DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                net_settlement DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                pending_assets_count INT NOT NULL DEFAULT 0,
                status VARCHAR(25) NOT NULL DEFAULT 'Draft',
                settlement_mode VARCHAR(40) NULL DEFAULT NULL,
                settled_on DATE NULL DEFAULT NULL,
                notes TEXT NULL,
                settled_by INT NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_fnf_emp_res (tenant_id, resignation_id),
                KEY idx_fnf_tenant_emp (tenant_id, employee_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsFnfSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('calculateFnfPreviewForEmployee')) {
    function calculateFnfPreviewForEmployee($pdo, $tenant_id, $employee_id, $lastWorkingDate, $resignation = null, $overrides = []) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $lwd = trim((string)($lastWorkingDate ?: date('Y-m-d')));

        // 1. Monthly Gross Salary
        $monthlyGross = 0.0;
        try {
            $sStmt = $pdo->prepare("SELECT gross_salary FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? ORDER BY id DESC LIMIT 1");
            $sStmt->execute([$empId, $tid]);
            $monthlyGross = floatval($sStmt->fetchColumn() ?: 0);
        } catch (\Throwable $e) {}

        // 2. Exit-month pro-rata salary (unless that month is already Paid in payroll)
        $tsLwd = strtotime($lwd) ?: time();
        $exitYear = intval(date('Y', $tsLwd));
        $exitMonth = intval(date('n', $tsLwd));
        $daysInExitMonth = intval(date('t', $tsLwd)) ?: 30;
        $workedDays = intval(date('j', $tsLwd));

        $alreadyPaid = false;
        try {
            $pStmt = $pdo->prepare("SELECT id FROM hrms_payroll_runs WHERE employee_id = ? AND tenant_id = ? AND month = ? AND year = ? AND status = 'Paid' LIMIT 1");
            $pStmt->execute([$empId, $tid, $exitMonth, $exitYear]);
            $alreadyPaid = (bool)$pStmt->fetchColumn();
        } catch (\Throwable $e) {}

        $prorataSalary = $alreadyPaid ? 0.0 : round(($monthlyGross / $daysInExitMonth) * $workedDays, 2);

        // 3. Unused Paid Leave Encashment
        $unusedPaidLeave = 0.0;
        try {
            $lbStmt = $pdo->prepare("SELECT COALESCE(SUM(lb.remaining), 0)
                FROM hrms_leave_balances lb
                JOIN hrms_leave_types lt ON lb.leave_type_id = lt.id AND lt.tenant_id = lb.tenant_id
                WHERE lb.tenant_id = ? AND lb.employee_id = ? AND lb.year = ? AND COALESCE(lt.is_paid, 1) = 1 AND lb.remaining > 0");
            $lbStmt->execute([$tid, $empId, $exitYear]);
            $unusedPaidLeave = round(floatval($lbStmt->fetchColumn() ?: 0), 1);
        } catch (\Throwable $e) {}
        $leaveEncashment = round($unusedPaidLeave * ($monthlyGross / 30.0), 2);

        // 4. Pending Approved Expenses & Overtime
        $pendingReimb = 0.0;
        try {
            $eStmt = $pdo->prepare("SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) FROM hrms_expense_claims WHERE tenant_id = ? AND employee_id = ? AND status = 'Approved'");
            $eStmt->execute([$tid, $empId]);
            $pendingReimb = round(floatval($eStmt->fetchColumn() ?: 0), 2);
        } catch (\Throwable $e) {}

        $pendingOt = 0.0;
        try {
            $oStmt = $pdo->prepare("SELECT COALESCE(SUM(payout_amount), 0) FROM hrms_overtime_records WHERE tenant_id = ? AND employee_id = ? AND status = 'Approved'");
            $oStmt->execute([$tid, $empId]);
            $pendingOt = round(floatval($oStmt->fetchColumn() ?: 0), 2);
        } catch (\Throwable $e) {}

        // 5. Pending Active Loans Recovery
        $loanRecovery = 0.0;
        try {
            $lnStmt = $pdo->prepare("SELECT COALESCE(SUM(remaining_balance), 0) FROM hrms_loans WHERE tenant_id = ? AND employee_id = ? AND status IN ('Approved', 'Active') AND remaining_balance > 0");
            $lnStmt->execute([$tid, $empId]);
            $loanRecovery = round(floatval($lnStmt->fetchColumn() ?: 0), 2);
        } catch (\Throwable $e) {}

        // 6. Notice Period Shortfall Calculation
        $shortfallDays = 0;
        if (is_array($resignation) && !empty($resignation['resignation_date']) && !empty($resignation['notice_period_days'])) {
            $reqNoticeDays = intval($resignation['notice_period_days']);
            $servedDays = max(0, intval(floor(($tsLwd - strtotime($resignation['resignation_date'])) / 86400)));
            $shortfallDays = max(0, $reqNoticeDays - $servedDays);
        }
        $calcNoticeRecovery = $shortfallDays > 0 ? round($shortfallDays * ($monthlyGross / 30.0), 2) : 0.0;

        // 7. Unreturned Assets Count
        $pendingAssets = 0;
        try {
            $aStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_asset_assignments WHERE employee_id = ? AND actual_return_date IS NULL AND tenant_id = ?");
            $aStmt->execute([$empId, $tid]);
            $pendingAssets = intval($aStmt->fetchColumn() ?: 0);
        } catch (\Throwable $e) {}

        $finalProrata = array_key_exists('prorata_salary', $overrides) ? floatval($overrides['prorata_salary']) : $prorataSalary;
        $finalLeaveEnc = array_key_exists('leave_encashment', $overrides) ? floatval($overrides['leave_encashment']) : $leaveEncashment;
        $bonus = floatval($overrides['bonus_amount'] ?? 0);
        $noticeRec = array_key_exists('notice_recovery', $overrides) ? floatval($overrides['notice_recovery']) : $calcNoticeRecovery;
        $finalLoanRec = array_key_exists('loan_recovery', $overrides) ? floatval($overrides['loan_recovery']) : $loanRecovery;
        $assetRec = floatval($overrides['asset_recovery'] ?? 0);
        $otherDed = floatval($overrides['other_deductions'] ?? 0);

        $totalEarnings = round($finalProrata + $finalLeaveEnc + $pendingReimb + $pendingOt + $bonus, 2);
        $totalRecoveries = round($noticeRec + $finalLoanRec + $assetRec + $otherDed, 2);
        $netSettlement = round($totalEarnings - $totalRecoveries, 2);

        return [
            'employee_id' => $empId,
            'last_working_date' => $lwd,
            'monthly_gross' => round($monthlyGross, 2),
            'worked_days' => $alreadyPaid ? 0 : $workedDays,
            'already_paid_exit_month' => $alreadyPaid,
            'prorata_salary' => $finalProrata,
            'unused_leave_days' => $unusedPaidLeave,
            'leave_encashment' => $finalLeaveEnc,
            'pending_reimbursements' => $pendingReimb,
            'pending_overtime' => $pendingOt,
            'bonus_amount' => round($bonus, 2),
            'notice_shortfall_days' => $shortfallDays,
            'notice_recovery' => round($noticeRec, 2),
            'loan_recovery' => round($finalLoanRec, 2),
            'asset_recovery' => round($assetRec, 2),
            'other_deductions' => round($otherDed, 2),
            'total_earnings' => $totalEarnings,
            'total_recoveries' => $totalRecoveries,
            'net_settlement' => $netSettlement,
            'pending_assets_count' => $pendingAssets,
        ];
    }
}
