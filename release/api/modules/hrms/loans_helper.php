<?php
// Pure Employee Loans & Salary Advances + Payroll Auto-EMI Helpers (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsLoansSchema')) {
    function ensureHrmsLoansSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_loans (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                loan_number VARCHAR(40) NULL,
                loan_type VARCHAR(40) NOT NULL DEFAULT 'Salary Advance',
                principal_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                interest_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                total_installments INT NOT NULL DEFAULT 1,
                emi_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                total_repayable DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                remaining_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                installments_paid INT NOT NULL DEFAULT 0,
                start_month INT NOT NULL,
                start_year INT NOT NULL,
                reason TEXT NULL,
                status VARCHAR(25) NOT NULL DEFAULT 'Pending',
                auto_deduct TINYINT(1) NOT NULL DEFAULT 1,
                disbursed_date DATE NULL DEFAULT NULL,
                approved_by INT NULL DEFAULT NULL,
                approved_at DATETIME NULL DEFAULT NULL,
                reviewer_notes VARCHAR(255) NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_loans_tenant_emp (tenant_id, employee_id, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_loan_repayments (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                loan_id INT NOT NULL,
                employee_id INT NOT NULL,
                payroll_run_id INT NULL DEFAULT NULL,
                month INT NULL DEFAULT NULL,
                year INT NULL DEFAULT NULL,
                amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                payment_source VARCHAR(30) NOT NULL DEFAULT 'Payroll EMI',
                paid_on DATE NOT NULL,
                notes VARCHAR(255) NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_loan_rep_run (tenant_id, payroll_run_id),
                KEY idx_loan_rep_loan (tenant_id, loan_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsLoansSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('calculateLoanTerms')) {
    function calculateLoanTerms($principal, $annualRatePct, $installments) {
        $p = max(0.0, round(floatval($principal), 2));
        $r = max(0.0, floatval($annualRatePct));
        $n = max(1, intval($installments));
        $totalRepayable = round($p * (1.0 + ($r / 100.0) * ($n / 12.0)), 2);
        $emi = round($totalRepayable / $n, 2);
        return [
            'principal' => $p,
            'interest_rate' => $r,
            'installments' => $n,
            'total_repayable' => $totalRepayable,
            'emi_amount' => $emi,
        ];
    }
}

if (!function_exists('rollbackLoanRepaymentsForPayrollRun')) {
    function rollbackLoanRepaymentsForPayrollRun($pdo, $tenant_id, $payroll_run_id) {
        $tid = intval($tenant_id ?: 1);
        $runId = intval($payroll_run_id);
        if ($runId <= 0) return;

        $rStmt = $pdo->prepare("SELECT id, loan_id, amount FROM hrms_loan_repayments WHERE tenant_id = ? AND payroll_run_id = ?");
        $rStmt->execute([$tid, $runId]);
        $rows = $rStmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($rows)) return;

        $restoreLoan = $pdo->prepare("UPDATE hrms_loans
            SET remaining_balance = remaining_balance + ?,
                installments_paid = CASE WHEN installments_paid > 0 THEN installments_paid - 1 ELSE 0 END,
                status = CASE WHEN status = 'Completed' THEN 'Active' ELSE status END
            WHERE id = ? AND tenant_id = ?");
        $delRep = $pdo->prepare("DELETE FROM hrms_loan_repayments WHERE id = ? AND tenant_id = ?");

        foreach ($rows as $row) {
            $restoreLoan->execute([floatval($row['amount']), intval($row['loan_id']), $tid]);
            $delRep->execute([intval($row['id']), $tid]);
        }
    }
}

if (!function_exists('getScheduledLoanEmiPlan')) {
    function getScheduledLoanEmiPlan($pdo, $tenant_id, $employee_id, $month, $year, $existing_run_id = null) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $m = intval($month);
        $y = intval($year);

        if ($existing_run_id) {
            rollbackLoanRepaymentsForPayrollRun($pdo, $tid, $existing_run_id);
        }

        $stmt = $pdo->prepare("SELECT id, loan_number, loan_type, emi_amount, remaining_balance
            FROM hrms_loans
            WHERE tenant_id = ? AND employee_id = ?
              AND status IN ('Approved', 'Active')
              AND auto_deduct = 1
              AND remaining_balance > 0
              AND (start_year < ? OR (start_year = ? AND start_month <= ?))
            ORDER BY id ASC");
        $stmt->execute([$tid, $empId, $y, $y, $m]);

        $items = [];
        $total = 0.0;
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $ln) {
            $bal = floatval($ln['remaining_balance']);
            $emi = floatval($ln['emi_amount']);
            $deduct = round(min($bal, $emi > 0 ? $emi : $bal), 2);
            if ($deduct <= 0) continue;
            $total += $deduct;
            $items[] = [
                'loan_id' => intval($ln['id']),
                'loan_number' => $ln['loan_number'] ?: ('LN-' . $ln['id']),
                'loan_type' => $ln['loan_type'],
                'amount' => $deduct,
            ];
        }

        return [
            'total_emi' => round($total, 2),
            'items' => $items,
        ];
    }
}

if (!function_exists('applyLoanRepaymentsForPayrollRun')) {
    function applyLoanRepaymentsForPayrollRun($pdo, $tenant_id, $employee_id, $payroll_run_id, $month, $year, $emiPlan) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $runId = intval($payroll_run_id);
        $m = intval($month);
        $y = intval($year);
        if ($runId <= 0 || empty($emiPlan['items'])) return;

        $ins = $pdo->prepare("INSERT INTO hrms_loan_repayments
            (tenant_id, loan_id, employee_id, payroll_run_id, month, year, amount, payment_source, paid_on, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'Payroll EMI', ?, ?)");
        $upd = $pdo->prepare("UPDATE hrms_loans
            SET remaining_balance = CASE WHEN remaining_balance - ? <= 0.01 THEN 0 ELSE ROUND(remaining_balance - ?, 2) END,
                installments_paid = installments_paid + 1,
                status = CASE WHEN remaining_balance - ? <= 0.01 THEN 'Completed' ELSE 'Active' END
            WHERE id = ? AND tenant_id = ?");

        $paidOn = date('Y-m-d');
        foreach ($emiPlan['items'] as $it) {
            $amt = floatval($it['amount']);
            $lid = intval($it['loan_id']);
            if ($amt <= 0) continue;
            $ins->execute([$tid, $lid, $empId, $runId, $m, $y, $amt, $paidOn, "Auto-deducted in {$m}/{$y} payroll"]);
            $upd->execute([$amt, $amt, $amt, $lid, $tid]);
        }
    }
}
