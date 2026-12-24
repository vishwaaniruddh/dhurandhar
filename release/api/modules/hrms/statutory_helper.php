<?php
// Pure Indian Statutory Compliance & Tax Engine (PF / ESIC / PT / TDS) — MySQL & SQLite compatible

if (!function_exists('ensureStatutoryColumn')) {
    function ensureStatutoryColumn($pdo, $table, $col, $definition) {
        try {
            $exists = $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$col'")->fetch();
            if (!$exists) {
                $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$col` $definition");
            }
        } catch (\Throwable $e) {}
    }
}

if (!function_exists('getStatePtPresets')) {
    function getStatePtPresets() {
        return [
            'Maharashtra' => [
                ['min_gross' => 0, 'max_gross' => 7500, 'tax_amount' => 0],
                ['min_gross' => 7500.01, 'max_gross' => 10000, 'tax_amount' => 175],
                ['min_gross' => 10000.01, 'max_gross' => 99999999, 'tax_amount' => 200, 'feb_tax_amount' => 300],
            ],
            'Karnataka' => [
                ['min_gross' => 0, 'max_gross' => 24999.99, 'tax_amount' => 0],
                ['min_gross' => 25000, 'max_gross' => 99999999, 'tax_amount' => 200],
            ],
            'Gujarat' => [
                ['min_gross' => 0, 'max_gross' => 12000, 'tax_amount' => 0],
                ['min_gross' => 12000.01, 'max_gross' => 99999999, 'tax_amount' => 200],
            ],
            'Tamil Nadu' => [
                ['min_gross' => 0, 'max_gross' => 3500, 'tax_amount' => 0],
                ['min_gross' => 3500.01, 'max_gross' => 5000, 'tax_amount' => 22],
                ['min_gross' => 5000.01, 'max_gross' => 7500, 'tax_amount' => 52],
                ['min_gross' => 7500.01, 'max_gross' => 10000, 'tax_amount' => 115],
                ['min_gross' => 10000.01, 'max_gross' => 12500, 'tax_amount' => 171],
                ['min_gross' => 12500.01, 'max_gross' => 99999999, 'tax_amount' => 208],
            ],
            'Telangana' => [
                ['min_gross' => 0, 'max_gross' => 15000, 'tax_amount' => 0],
                ['min_gross' => 15000.01, 'max_gross' => 20000, 'tax_amount' => 150],
                ['min_gross' => 20000.01, 'max_gross' => 99999999, 'tax_amount' => 200],
            ],
            'West Bengal' => [
                ['min_gross' => 0, 'max_gross' => 10000, 'tax_amount' => 0],
                ['min_gross' => 10000.01, 'max_gross' => 15000, 'tax_amount' => 110],
                ['min_gross' => 15000.01, 'max_gross' => 25000, 'tax_amount' => 130],
                ['min_gross' => 25000.01, 'max_gross' => 40000, 'tax_amount' => 150],
                ['min_gross' => 40000.01, 'max_gross' => 99999999, 'tax_amount' => 200],
            ],
            'Madhya Pradesh' => [
                ['min_gross' => 0, 'max_gross' => 18750, 'tax_amount' => 0],
                ['min_gross' => 18750.01, 'max_gross' => 25000, 'tax_amount' => 125],
                ['min_gross' => 25000.01, 'max_gross' => 33333, 'tax_amount' => 166],
                ['min_gross' => 33333.01, 'max_gross' => 99999999, 'tax_amount' => 208],
            ],
            'Exempt' => [
                ['min_gross' => 0, 'max_gross' => 99999999, 'tax_amount' => 0],
            ],
        ];
    }
}

if (!function_exists('ensureHrmsStatutorySchema')) {
    function ensureHrmsStatutorySchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_statutory_settings (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL,
                pf_enabled TINYINT(1) NOT NULL DEFAULT 1,
                pf_employee_rate DECIMAL(5,2) NOT NULL DEFAULT 12.00,
                pf_employer_rate DECIMAL(5,2) NOT NULL DEFAULT 12.00,
                pf_wage_ceiling DECIMAL(10,2) NOT NULL DEFAULT 15000.00,
                pf_cap_at_ceiling TINYINT(1) NOT NULL DEFAULT 1,
                esi_enabled TINYINT(1) NOT NULL DEFAULT 1,
                esi_employee_rate DECIMAL(5,2) NOT NULL DEFAULT 0.75,
                esi_employer_rate DECIMAL(5,2) NOT NULL DEFAULT 3.25,
                esi_wage_limit DECIMAL(10,2) NOT NULL DEFAULT 21000.00,
                pt_enabled TINYINT(1) NOT NULL DEFAULT 1,
                pt_state VARCHAR(60) NOT NULL DEFAULT 'Maharashtra',
                pt_slabs_json TEXT NULL,
                tds_enabled TINYINT(1) NOT NULL DEFAULT 1,
                default_tax_regime VARCHAR(20) NOT NULL DEFAULT 'new',
                financial_year VARCHAR(15) NOT NULL DEFAULT '2026-27',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_stat_settings_tenant (tenant_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_employee_tax_declarations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                financial_year VARCHAR(15) NOT NULL DEFAULT '2026-27',
                tax_regime VARCHAR(20) NOT NULL DEFAULT 'new',
                pan_number VARCHAR(20) NULL DEFAULT NULL,
                uan_number VARCHAR(30) NULL DEFAULT NULL,
                esic_number VARCHAR(30) NULL DEFAULT NULL,
                pf_applicable TINYINT(1) NOT NULL DEFAULT 1,
                esi_applicable TINYINT(1) NOT NULL DEFAULT 1,
                pt_applicable TINYINT(1) NOT NULL DEFAULT 1,
                pf_restrict_to_ceiling TINYINT(1) NULL DEFAULT NULL,
                sec_80c DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                sec_80d DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                hra_exemption_annual DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                other_exemptions_annual DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                previous_employer_taxable DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                previous_employer_tds DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                tds_override_monthly DECIMAL(10,2) NULL DEFAULT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'Approved',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_emp_tax_fy (tenant_id, employee_id, financial_year)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'pf_employee', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'pf_employer', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'esi_employee', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'esi_employer', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'pt_tax', 'DECIMAL(10,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'tds_tax', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
            ensureStatutoryColumn($pdo, 'hrms_payroll_runs', 'tax_regime_used', 'VARCHAR(20) NULL DEFAULT NULL');
        } catch (\Throwable $e) {
            error_log('ensureHrmsStatutorySchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getTenantStatutorySettings')) {
    function getTenantStatutorySettings($pdo, $tenant_id) {
        $tid = intval($tenant_id ?: 1);
        $presets = getStatePtPresets();
        $stmt = $pdo->prepare("SELECT * FROM hrms_statutory_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            $defaultSlabs = json_encode($presets['Maharashtra']);
            $ins = $pdo->prepare("INSERT INTO hrms_statutory_settings
                (tenant_id, pf_enabled, pf_employee_rate, pf_employer_rate, pf_wage_ceiling, pf_cap_at_ceiling,
                 esi_enabled, esi_employee_rate, esi_employer_rate, esi_wage_limit,
                 pt_enabled, pt_state, pt_slabs_json, tds_enabled, default_tax_regime, financial_year)
                VALUES (?, 1, 12.00, 12.00, 15000.00, 1, 1, 0.75, 3.25, 21000.00, 1, 'Maharashtra', ?, 1, 'new', '2026-27')");
            $ins->execute([$tid, $defaultSlabs]);
            $stmt->execute([$tid]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        $ptState = $row['pt_state'] ?? 'Maharashtra';
        $slabs = !empty($row['pt_slabs_json']) ? json_decode($row['pt_slabs_json'], true) : null;
        if (!is_array($slabs) || empty($slabs)) {
            $slabs = $presets[$ptState] ?? $presets['Maharashtra'];
        }

        return [
            'tenant_id' => $tid,
            'pf_enabled' => intval($row['pf_enabled'] ?? 1),
            'pf_employee_rate' => floatval($row['pf_employee_rate'] ?? 12.0),
            'pf_employer_rate' => floatval($row['pf_employer_rate'] ?? 12.0),
            'pf_wage_ceiling' => floatval($row['pf_wage_ceiling'] ?? 15000.0),
            'pf_cap_at_ceiling' => intval($row['pf_cap_at_ceiling'] ?? 1),
            'esi_enabled' => intval($row['esi_enabled'] ?? 1),
            'esi_employee_rate' => floatval($row['esi_employee_rate'] ?? 0.75),
            'esi_employer_rate' => floatval($row['esi_employer_rate'] ?? 3.25),
            'esi_wage_limit' => floatval($row['esi_wage_limit'] ?? 21000.0),
            'pt_enabled' => intval($row['pt_enabled'] ?? 1),
            'pt_state' => $ptState,
            'pt_slabs' => $slabs,
            'tds_enabled' => intval($row['tds_enabled'] ?? 1),
            'default_tax_regime' => strtolower($row['default_tax_regime'] ?? 'new') === 'old' ? 'old' : 'new',
            'financial_year' => $row['financial_year'] ?? '2026-27',
        ];
    }
}

if (!function_exists('saveTenantStatutorySettings')) {
    function saveTenantStatutorySettings($pdo, $tenant_id, $input) {
        $tid = intval($tenant_id ?: 1);
        $presets = getStatePtPresets();

        $pfEnabled = !empty($input['pf_enabled']) ? 1 : 0;
        $pfEmpRate = max(0, min(25, round(floatval($input['pf_employee_rate'] ?? 12.0), 2)));
        $pfErRate = max(0, min(25, round(floatval($input['pf_employer_rate'] ?? 12.0), 2)));
        $pfCeiling = max(0, round(floatval($input['pf_wage_ceiling'] ?? 15000.0), 2));
        $pfCap = array_key_exists('pf_cap_at_ceiling', $input) ? (!empty($input['pf_cap_at_ceiling']) ? 1 : 0) : 1;

        $esiEnabled = !empty($input['esi_enabled']) ? 1 : 0;
        $esiEmpRate = max(0, min(10, round(floatval($input['esi_employee_rate'] ?? 0.75), 2)));
        $esiErRate = max(0, min(15, round(floatval($input['esi_employer_rate'] ?? 3.25), 2)));
        $esiLimit = max(0, round(floatval($input['esi_wage_limit'] ?? 21000.0), 2));

        $ptEnabled = !empty($input['pt_enabled']) ? 1 : 0;
        $ptState = trim((string)($input['pt_state'] ?? 'Maharashtra')) ?: 'Maharashtra';
        if (isset($input['pt_slabs']) && is_array($input['pt_slabs']) && count($input['pt_slabs']) > 0) {
            $slabsJson = json_encode($input['pt_slabs']);
        } else {
            $slabsJson = json_encode($presets[$ptState] ?? $presets['Maharashtra']);
        }

        $tdsEnabled = !empty($input['tds_enabled']) ? 1 : 0;
        $regime = strtolower(trim((string)($input['default_tax_regime'] ?? 'new'))) === 'old' ? 'old' : 'new';
        $fy = trim((string)($input['financial_year'] ?? '2026-27')) ?: '2026-27';

        $chk = $pdo->prepare("SELECT id FROM hrms_statutory_settings WHERE tenant_id = ? LIMIT 1");
        $chk->execute([$tid]);
        if ($exId = $chk->fetchColumn()) {
            $upd = $pdo->prepare("UPDATE hrms_statutory_settings
                SET pf_enabled = ?, pf_employee_rate = ?, pf_employer_rate = ?, pf_wage_ceiling = ?, pf_cap_at_ceiling = ?,
                    esi_enabled = ?, esi_employee_rate = ?, esi_employer_rate = ?, esi_wage_limit = ?,
                    pt_enabled = ?, pt_state = ?, pt_slabs_json = ?,
                    tds_enabled = ?, default_tax_regime = ?, financial_year = ?
                WHERE id = ?");
            $upd->execute([
                $pfEnabled, $pfEmpRate, $pfErRate, $pfCeiling, $pfCap,
                $esiEnabled, $esiEmpRate, $esiErRate, $esiLimit,
                $ptEnabled, $ptState, $slabsJson,
                $tdsEnabled, $regime, $fy, $exId
            ]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_statutory_settings
                (tenant_id, pf_enabled, pf_employee_rate, pf_employer_rate, pf_wage_ceiling, pf_cap_at_ceiling,
                 esi_enabled, esi_employee_rate, esi_employer_rate, esi_wage_limit,
                 pt_enabled, pt_state, pt_slabs_json, tds_enabled, default_tax_regime, financial_year)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([
                $tid, $pfEnabled, $pfEmpRate, $pfErRate, $pfCeiling, $pfCap,
                $esiEnabled, $esiEmpRate, $esiErRate, $esiLimit,
                $ptEnabled, $ptState, $slabsJson,
                $tdsEnabled, $regime, $fy
            ]);
        }

        return getTenantStatutorySettings($pdo, $tid);
    }
}

if (!function_exists('getEmployeeTaxDeclaration')) {
    function getEmployeeTaxDeclaration($pdo, $tenant_id, $employee_id, $financial_year = '2026-27') {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        if ($empId <= 0) return null;

        $stmt = $pdo->prepare("SELECT * FROM hrms_employee_tax_declarations
            WHERE tenant_id = ? AND employee_id = ? AND financial_year = ? LIMIT 1");
        $stmt->execute([$tid, $empId, $financial_year]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }
}

if (!function_exists('computeAnnualIncomeTax')) {
    /**
     * Compute Indian Income Tax (New Regime FY 2025-26/2026-27 & Old Regime) including
     * Standard Deduction, Chapter VI-A deductions (Old), Sec 87A Rebate + Marginal Relief, and 4% Cess.
     */
    function computeAnnualIncomeTax($annualGross, $regime = 'new', $decl = null, $empPfAnnual = 0.0) {
        $gross = max(0.0, floatval($annualGross));
        $reg = strtolower(trim((string)$regime)) === 'old' ? 'old' : 'new';
        $prevTaxable = max(0.0, floatval($decl['previous_employer_taxable'] ?? 0));
        $prevTds = max(0.0, floatval($decl['previous_employer_tds'] ?? 0));
        $totalAnnualGross = $gross + $prevTaxable;

        if ($reg === 'new') {
            $stdDeduction = min($totalAnnualGross, 75000.0);
            $exemptions = 0.0;
            $taxableIncome = max(0.0, $totalAnnualGross - $stdDeduction);

            $slabs = [
                [400000.0, 0.00],
                [800000.0, 0.05],
                [1200000.0, 0.10],
                [1600000.0, 0.15],
                [2000000.0, 0.20],
                [2400000.0, 0.25],
                [INF, 0.30],
            ];
            $baseTax = 0.0;
            $prevLimit = 0.0;
            foreach ($slabs as $s) {
                if ($taxableIncome <= $prevLimit) break;
                $slice = min($taxableIncome, $s[0]) - $prevLimit;
                if ($slice > 0) $baseTax += $slice * $s[1];
                $prevLimit = $s[0];
            }

            // Sec 87A Rebate under New Regime: Zero tax up to 12L taxable income + marginal relief
            $rebate87a = 0.0;
            if ($taxableIncome <= 1200000.0) {
                $rebate87a = $baseTax;
                $baseTax = 0.0;
            } elseif ($taxableIncome <= 1275000.0) {
                $excess = $taxableIncome - 1200000.0;
                if ($baseTax > $excess) {
                    $rebate87a = $baseTax - $excess;
                    $baseTax = $excess;
                }
            }
        } else {
            $stdDeduction = min($totalAnnualGross, 50000.0);
            $raw80c = floatval($decl['sec_80c'] ?? 0) + floatval($empPfAnnual);
            $cap80c = min(150000.0, max(0.0, $raw80c));
            $sec80d = min(100000.0, max(0.0, floatval($decl['sec_80d'] ?? 0)));
            $hraEx = max(0.0, floatval($decl['hra_exemption_annual'] ?? 0));
            $otherEx = max(0.0, floatval($decl['other_exemptions_annual'] ?? 0));
            $exemptions = $cap80c + $sec80d + $hraEx + $otherEx;

            $taxableIncome = max(0.0, $totalAnnualGross - $stdDeduction - $exemptions);

            $slabs = [
                [250000.0, 0.00],
                [500000.0, 0.05],
                [1000000.0, 0.20],
                [INF, 0.30],
            ];
            $baseTax = 0.0;
            $prevLimit = 0.0;
            foreach ($slabs as $s) {
                if ($taxableIncome <= $prevLimit) break;
                $slice = min($taxableIncome, $s[0]) - $prevLimit;
                if ($slice > 0) $baseTax += $slice * $s[1];
                $prevLimit = $s[0];
            }

            // Old Regime Sec 87A Rebate up to 5L taxable income (max Rs. 12,500)
            $rebate87a = 0.0;
            if ($taxableIncome <= 500000.0) {
                $rebate87a = $baseTax;
                $baseTax = 0.0;
            }
        }

        $cess = round($baseTax * 0.04, 2);
        $totalAnnualTax = round($baseTax + $cess, 2);
        $netPayableAnnualTax = max(0.0, round($totalAnnualTax - $prevTds, 2));
        $monthlyTds = round($netPayableAnnualTax / 12.0, 2);

        return [
            'regime' => $reg,
            'annual_gross' => round($totalAnnualGross, 2),
            'standard_deduction' => round($stdDeduction, 2),
            'chapter6a_exemptions' => round($exemptions, 2),
            'taxable_income' => round($taxableIncome, 2),
            'slab_tax_after_rebate' => round($baseTax, 2),
            'rebate_87a' => round($rebate87a, 2),
            'health_education_cess' => $cess,
            'annual_tax' => $totalAnnualTax,
            'net_annual_tax' => $netPayableAnnualTax,
            'monthly_tds' => $monthlyTds,
        ];
    }
}

if (!function_exists('calculateMonthlyStatutoryForEmployee')) {
    function calculateMonthlyStatutoryForEmployee($settings, $empDecl, $params) {
        $paidDays = floatval($params['paid_days'] ?? 30);
        $regime = strtolower(trim((string)($empDecl['tax_regime'] ?? $settings['default_tax_regime'] ?? 'new'))) === 'old' ? 'old' : 'new';

        if ($paidDays <= 0) {
            return [
                'pf_employee' => 0.0,
                'pf_employer' => 0.0,
                'esi_employee' => 0.0,
                'esi_employer' => 0.0,
                'pt_tax' => 0.0,
                'tds_tax' => 0.0,
                'tax_regime_used' => $regime,
                'total_employee_statutory' => 0.0,
                'total_employer_statutory' => 0.0,
                'tax_details' => computeAnnualIncomeTax(0, $regime, $empDecl, 0),
            ];
        }

        $earnedBasic = max(0.0, floatval($params['earned_basic'] ?? 0));
        $earnedDa = max(0.0, floatval($params['earned_da'] ?? 0));
        $baseGross = max(0.0, floatval($params['base_gross'] ?? 0));
        $earnedGross = max(0.0, floatval($params['earned_gross'] ?? $baseGross));
        $otPay = max(0.0, floatval($params['ot_pay'] ?? 0));
        $month = intval($params['month'] ?? date('n'));

        // 1. Provident Fund (PF)
        $pfApplicable = !empty($settings['pf_enabled']) && (!isset($empDecl['pf_applicable']) || !empty($empDecl['pf_applicable']));
        $pfEmployee = 0.0;
        $pfEmployer = 0.0;
        if ($pfApplicable) {
            $pfWages = $earnedBasic + $earnedDa;
            $capCeiling = isset($empDecl['pf_restrict_to_ceiling']) && $empDecl['pf_restrict_to_ceiling'] !== null && $empDecl['pf_restrict_to_ceiling'] !== ''
                ? !empty($empDecl['pf_restrict_to_ceiling'])
                : !empty($settings['pf_cap_at_ceiling']);
            $ceilingAmt = floatval($settings['pf_wage_ceiling'] ?? 15000.0);
            if ($capCeiling && $ceilingAmt > 0) {
                $pfWages = min($pfWages, $ceilingAmt);
            }
            $pfEmployee = round($pfWages * (floatval($settings['pf_employee_rate'] ?? 12.0) / 100.0), 2);
            $pfEmployer = round($pfWages * (floatval($settings['pf_employer_rate'] ?? 12.0) / 100.0), 2);
        }

        // 2. ESIC (Applicable when monthly base gross <= esi_wage_limit, standard Rs. 21,000)
        $esiLimit = floatval($settings['esi_wage_limit'] ?? 21000.0);
        $esiApplicable = !empty($settings['esi_enabled'])
            && (!isset($empDecl['esi_applicable']) || !empty($empDecl['esi_applicable']))
            && $baseGross > 0
            && ($esiLimit <= 0 || $baseGross <= $esiLimit);
        $esiEmployee = 0.0;
        $esiEmployer = 0.0;
        if ($esiApplicable) {
            $esiBase = $earnedGross + $otPay;
            $esiEmployee = round($esiBase * (floatval($settings['esi_employee_rate'] ?? 0.75) / 100.0), 2);
            $esiEmployer = round($esiBase * (floatval($settings['esi_employer_rate'] ?? 3.25) / 100.0), 2);
        }

        // 3. Professional Tax (PT) state slabs
        $ptApplicable = !empty($settings['pt_enabled']) && (!isset($empDecl['pt_applicable']) || !empty($empDecl['pt_applicable']));
        $ptTax = 0.0;
        if ($ptApplicable) {
            $ptGross = $earnedGross + $otPay;
            $slabs = $settings['pt_slabs'] ?? [];
            foreach ($slabs as $slab) {
                $minG = floatval($slab['min_gross'] ?? 0);
                $maxG = floatval($slab['max_gross'] ?? 99999999);
                if ($ptGross >= $minG && $ptGross <= $maxG) {
                    if ($month === 2 && isset($slab['feb_tax_amount'])) {
                        $ptTax = round(floatval($slab['feb_tax_amount']), 2);
                    } else {
                        $ptTax = round(floatval($slab['tax_amount'] ?? 0), 2);
                    }
                    break;
                }
            }
        }

        // 4. Income Tax (TDS)
        $tdsEnabled = !empty($settings['tds_enabled']);
        $tdsTax = 0.0;
        $taxDetails = computeAnnualIncomeTax($baseGross * 12.0, $regime, $empDecl, $pfEmployee * 12.0);
        if ($tdsEnabled) {
            if (isset($empDecl['tds_override_monthly']) && $empDecl['tds_override_monthly'] !== null && $empDecl['tds_override_monthly'] !== '' && is_numeric($empDecl['tds_override_monthly'])) {
                $tdsTax = max(0.0, round(floatval($empDecl['tds_override_monthly']), 2));
            } else {
                $tdsTax = $taxDetails['monthly_tds'];
            }
        }

        $totalEmpStat = round($pfEmployee + $esiEmployee + $ptTax + $tdsTax, 2);
        $totalErStat = round($pfEmployer + $esiEmployer, 2);

        return [
            'pf_employee' => $pfEmployee,
            'pf_employer' => $pfEmployer,
            'esi_employee' => $esiEmployee,
            'esi_employer' => $esiEmployer,
            'pt_tax' => $ptTax,
            'tds_tax' => $tdsTax,
            'tax_regime_used' => $regime,
            'total_employee_statutory' => $totalEmpStat,
            'total_employer_statutory' => $totalErStat,
            'tax_details' => $taxDetails,
        ];
    }
}
