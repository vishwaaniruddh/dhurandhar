<?php
// HRMS Overtime Eligibility Policy & Rate Engine Helper

if (file_exists(__DIR__ . '/offices_helper.php')) {
    require_once __DIR__ . '/offices_helper.php';
}
if (file_exists(__DIR__ . '/shifts_helper.php')) {
    require_once __DIR__ . '/shifts_helper.php';
}

if (!function_exists('ensureOvertimePolicySchema')) {
    function ensureOvertimePolicySchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            if (function_exists('ensureHrmsOfficesAndGeofenceSchema')) {
                ensureHrmsOfficesAndGeofenceSchema($pdo);
            }

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS hrms_overtime_policies (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    ot_enabled TINYINT(1) NOT NULL DEFAULT 1,
                    allow_self_claim TINYINT(1) NOT NULL DEFAULT 1,
                    exclude_probation TINYINT(1) NOT NULL DEFAULT 1,
                    exclude_vendor_contractors TINYINT(1) NOT NULL DEFAULT 1,
                    allowed_employment_types VARCHAR(150) NOT NULL DEFAULT 'Full-time',
                    excluded_roles VARCHAR(150) NOT NULL DEFAULT '',
                    eligible_department_ids VARCHAR(255) NOT NULL DEFAULT '',
                    min_tenure_days INT NOT NULL DEFAULT 0,
                    max_daily_ot_hours DECIMAL(4,2) NOT NULL DEFAULT 6.00,
                    max_monthly_ot_hours DECIMAL(5,2) NOT NULL DEFAULT 40.00,
                    updated_by INT NULL DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uniq_ot_policy_tenant (tenant_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS hrms_overtime_employee_settings (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    employee_id INT NOT NULL,
                    ot_eligible_override VARCHAR(16) NOT NULL DEFAULT 'inherit',
                    ot_standard_multiplier DECIMAL(4,2) NULL DEFAULT NULL,
                    ot_weekend_holiday_multiplier DECIMAL(4,2) NULL DEFAULT NULL,
                    ot_hourly_rate_override DECIMAL(10,2) NULL DEFAULT NULL,
                    ot_max_daily_hours DECIMAL(4,2) NULL DEFAULT NULL,
                    ot_max_monthly_hours DECIMAL(5,2) NULL DEFAULT NULL,
                    notes VARCHAR(255) NULL DEFAULT NULL,
                    updated_by INT NULL DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uniq_ot_emp_settings (tenant_id, employee_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            // Ensure OT rate columns exist on hrms_attendance_settings
            if (function_exists('ensureHrmsColumn')) {
                ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'ot_calculation_basis', "VARCHAR(20) DEFAULT 'basic'");
                ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'ot_standard_multiplier', "DECIMAL(3,2) DEFAULT 1.50");
                ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'ot_weekend_holiday_multiplier', "DECIMAL(3,2) DEFAULT 2.00");
                ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'ot_auto_detect', "TINYINT(1) DEFAULT 1");
                ensureHrmsColumn($pdo, 'hrms_attendance_settings', 'ot_min_minutes', "INT DEFAULT 30");
            }
        } catch (\Throwable $e) {
            error_log('ensureOvertimePolicySchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getOvertimePolicy')) {
    function getOvertimePolicy($pdo, $tenant_id) {
        ensureOvertimePolicySchema($pdo);
        $tid = max(1, intval($tenant_id));

        $stmt = $pdo->prepare("SELECT * FROM hrms_overtime_policies WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tid]);
        $pRow = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$pRow) {
            try {
                $ins = $pdo->prepare("
                    INSERT INTO hrms_overtime_policies
                        (tenant_id, ot_enabled, allow_self_claim, exclude_probation, exclude_vendor_contractors, allowed_employment_types, excluded_roles, eligible_department_ids, min_tenure_days, max_daily_ot_hours, max_monthly_ot_hours)
                    VALUES (?, 1, 1, 1, 1, 'Full-time', '', '', 0, 6.00, 40.00)
                ");
                $ins->execute([$tid]);
                $stmt->execute([$tid]);
                $pRow = $stmt->fetch(PDO::FETCH_ASSOC);
            } catch (\Throwable $e) {}
        }

        $attSettings = function_exists('getTenantAttendanceSettingsRow')
            ? getTenantAttendanceSettingsRow($pdo, $tid)
            : [];

        return [
            'tenant_id' => $tid,
            'ot_enabled' => $pRow ? (bool)intval($pRow['ot_enabled']) : true,
            'allow_self_claim' => $pRow ? (bool)intval($pRow['allow_self_claim']) : true,
            'exclude_probation' => $pRow ? (bool)intval($pRow['exclude_probation']) : true,
            'exclude_vendor_contractors' => $pRow ? (bool)intval($pRow['exclude_vendor_contractors']) : true,
            'allowed_employment_types' => $pRow ? (string)($pRow['allowed_employment_types'] ?? 'Full-time') : 'Full-time',
            'excluded_roles' => $pRow ? (string)($pRow['excluded_roles'] ?? '') : '',
            'eligible_department_ids' => $pRow ? (string)($pRow['eligible_department_ids'] ?? '') : '',
            'min_tenure_days' => $pRow ? max(0, intval($pRow['min_tenure_days'])) : 0,
            'max_daily_ot_hours' => $pRow ? max(0, floatval($pRow['max_daily_ot_hours'])) : 6.0,
            'max_monthly_ot_hours' => $pRow ? max(0, floatval($pRow['max_monthly_ot_hours'])) : 40.0,
            // Rate & calculation fields from hrms_attendance_settings
            'overtime_threshold' => floatval($attSettings['overtime_threshold'] ?? 9.0),
            'ot_min_minutes' => intval($attSettings['ot_min_minutes'] ?? 30),
            'ot_calculation_basis' => $attSettings['ot_calculation_basis'] ?? 'basic',
            'ot_standard_multiplier' => floatval($attSettings['ot_standard_multiplier'] ?? 1.5),
            'ot_weekend_holiday_multiplier' => floatval($attSettings['ot_weekend_holiday_multiplier'] ?? 2.0),
            'ot_auto_detect' => isset($attSettings['ot_auto_detect']) ? (bool)intval($attSettings['ot_auto_detect']) : true,
        ];
    }
}

if (!function_exists('getEmployeeOvertimeSettings')) {
    function getEmployeeOvertimeSettings($pdo, $tenant_id, $employee_id, $policy = null) {
        ensureOvertimePolicySchema($pdo);
        $tid = max(1, intval($tenant_id));
        $empId = intval($employee_id);
        if (!$policy) {
            $policy = getOvertimePolicy($pdo, $tid);
        }

        $row = null;
        if ($empId > 0) {
            try {
                $stmt = $pdo->prepare("SELECT * FROM hrms_overtime_employee_settings WHERE tenant_id = ? AND employee_id = ? LIMIT 1");
                $stmt->execute([$tid, $empId]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
            } catch (\Throwable $e) {}
        }

        $overrideElig = $row && in_array($row['ot_eligible_override'] ?? 'inherit', ['inherit', 'allow', 'block'], true)
            ? $row['ot_eligible_override']
            : 'inherit';
        $stdMultOverride = ($row && $row['ot_standard_multiplier'] !== null && floatval($row['ot_standard_multiplier']) > 0)
            ? round(floatval($row['ot_standard_multiplier']), 2)
            : null;
        $wkdMultOverride = ($row && $row['ot_weekend_holiday_multiplier'] !== null && floatval($row['ot_weekend_holiday_multiplier']) > 0)
            ? round(floatval($row['ot_weekend_holiday_multiplier']), 2)
            : null;
        $hourlyOverride = ($row && $row['ot_hourly_rate_override'] !== null && floatval($row['ot_hourly_rate_override']) > 0)
            ? round(floatval($row['ot_hourly_rate_override']), 2)
            : null;
        $maxDailyOverride = ($row && $row['ot_max_daily_hours'] !== null)
            ? max(0.0, round(floatval($row['ot_max_daily_hours']), 2))
            : null;
        $maxMonthlyOverride = ($row && $row['ot_max_monthly_hours'] !== null)
            ? max(0.0, round(floatval($row['ot_max_monthly_hours']), 2))
            : null;

        return [
            'ot_eligible_override' => $overrideElig,
            'ot_standard_multiplier' => $stdMultOverride,
            'ot_weekend_holiday_multiplier' => $wkdMultOverride,
            'ot_hourly_rate_override' => $hourlyOverride,
            'ot_max_daily_hours' => $maxDailyOverride,
            'ot_max_monthly_hours' => $maxMonthlyOverride,
            'notes' => $row ? (string)($row['notes'] ?? '') : '',
            'effective_standard_multiplier' => $stdMultOverride ?? floatval($policy['ot_standard_multiplier'] ?? 1.50),
            'effective_weekend_multiplier' => $wkdMultOverride ?? floatval($policy['ot_weekend_holiday_multiplier'] ?? 2.00),
            'effective_max_daily_hours' => $maxDailyOverride !== null ? $maxDailyOverride : floatval($policy['max_daily_ot_hours'] ?? 6.0),
            'effective_max_monthly_hours' => $maxMonthlyOverride !== null ? $maxMonthlyOverride : floatval($policy['max_monthly_ot_hours'] ?? 40.0),
            'has_custom_ot_config' => ($overrideElig !== 'inherit' || $stdMultOverride !== null || $wkdMultOverride !== null || $hourlyOverride !== null || $maxDailyOverride !== null || $maxMonthlyOverride !== null),
        ];
    }
}

if (!function_exists('evaluateEmployeeOvertimeEligibility')) {
    /**
     * Checks whether a given employee is eligible for Overtime under tenant policy.
     */
    function evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, $employee_id, $targetDate = null, $policy = null) {
        ensureOvertimePolicySchema($pdo);
        $tid = max(1, intval($tenant_id));
        $empId = intval($employee_id);
        $dateStr = $targetDate ?: date('Y-m-d');
        if (!$policy) {
            $policy = getOvertimePolicy($pdo, $tid);
        }

        $base = [
            'eligible' => false,
            'reason_code' => 'inactive',
            'reason' => 'Employee profile not found.',
            'is_probation' => false,
            'is_vendor_contractor' => false,
            'employment_type' => null,
            'employee_status' => null,
            'monthly_used_hours' => 0.0,
            'max_daily_ot_hours' => floatval($policy['max_daily_ot_hours'] ?? 6.0),
            'max_monthly_ot_hours' => floatval($policy['max_monthly_ot_hours'] ?? 40.0),
        ];

        if ($empId <= 0) {
            return $base;
        }

        $stmt = $pdo->prepare("
            SELECT e.id, e.first_name, e.last_name, e.status, e.employment_type,
                   e.date_of_joining, e.department_id, e.user_id,
                   u.role AS user_role
            FROM hrms_employees e
            LEFT JOIN users u ON e.user_id = u.id
            WHERE e.id = ? AND e.tenant_id = ?
            LIMIT 1
        ");
        $stmt->execute([$empId, $tid]);
        $emp = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$emp) {
            return $base;
        }

        $empStatus = trim((string)($emp['status'] ?? 'Active'));
        $empType = trim((string)($emp['employment_type'] ?? 'Full-time')) ?: 'Full-time';
        $isProbation = (strcasecmp($empStatus, 'On Probation') === 0 || strcasecmp($empType, 'On Probation') === 0 || stripos($empStatus, 'probation') !== false);

        // Check vendor/contractor linkage in hrms_contractor_deployments as well as employment_type
        $isVendorContractor = in_array(strtolower($empType), ['vendor', 'contractor'], true);
        if (!$isVendorContractor) {
            try {
                $vcStmt = $pdo->prepare("
                    SELECT id FROM hrms_contractor_deployments
                    WHERE tenant_id = ? AND employee_id = ? AND status IN ('Active', 'Renewed')
                    LIMIT 1
                ");
                $vcStmt->execute([$tid, $empId]);
                if ($vcStmt->fetchColumn()) {
                    $isVendorContractor = true;
                }
            } catch (\Throwable $e) {
                // ignore if contractor table hasn't been created yet
            }
        }

        // Compute current month used non-rejected OT hours
        $monthNum = intval(date('n', strtotime($dateStr)));
        $yearNum = intval(date('Y', strtotime($dateStr)));
        $usedStmt = $pdo->prepare("
            SELECT COALESCE(SUM(overtime_hours), 0)
            FROM hrms_overtime_records
            WHERE tenant_id = ? AND employee_id = ?
              AND MONTH(date) = ? AND YEAR(date) = ?
              AND status IN ('Pending', 'Approved', 'Paid')
        ");
        $usedStmt->execute([$tid, $empId, $monthNum, $yearNum]);
        $monthlyUsed = round(floatval($usedStmt->fetchColumn()), 2);

        $empOv = getEmployeeOvertimeSettings($pdo, $tid, $empId, $policy);

        $base['is_probation'] = $isProbation;
        $base['is_vendor_contractor'] = $isVendorContractor;
        $base['employment_type'] = $empType;
        $base['employee_status'] = $empStatus;
        $base['monthly_used_hours'] = $monthlyUsed;
        $base['ot_eligible_override'] = $empOv['ot_eligible_override'];
        $base['effective_standard_multiplier'] = $empOv['effective_standard_multiplier'];
        $base['effective_weekend_multiplier'] = $empOv['effective_weekend_multiplier'];
        $base['ot_hourly_rate_override'] = $empOv['ot_hourly_rate_override'];
        $base['max_daily_ot_hours'] = $empOv['effective_max_daily_hours'];
        $base['max_monthly_ot_hours'] = $empOv['effective_max_monthly_hours'];
        $base['has_custom_ot_config'] = $empOv['has_custom_ot_config'];

        if (empty($policy['ot_enabled'])) {
            $base['reason_code'] = 'disabled';
            $base['reason'] = 'Overtime logging is currently disabled by your organization policy.';
            return $base;
        }

        if (in_array(strtolower($empStatus), ['resigned', 'terminated', 'inactive'], true)) {
            $base['reason_code'] = 'inactive';
            $base['reason'] = "Inactive employees ({$empStatus}) are not eligible for overtime.";
            return $base;
        }

        if ($empOv['ot_eligible_override'] === 'block') {
            $base['reason_code'] = 'employee_blocked';
            $base['reason'] = 'Overtime is individually disabled for this employee in Employee Settings.';
            return $base;
        }

        if ($empOv['ot_eligible_override'] === 'allow') {
            $base['eligible'] = true;
            $base['reason_code'] = 'employee_override';
            $base['reason'] = 'Explicitly enabled in Employee Settings.';
            return $base;
        }

        if (!empty($policy['exclude_probation']) && $isProbation) {
            $base['reason_code'] = 'probation';
            $base['reason'] = 'Employees on probation are not eligible to log or claim overtime under company policy.';
            return $base;
        }

        if (!empty($policy['exclude_vendor_contractors']) && $isVendorContractor) {
            $base['reason_code'] = 'vendor_contractor';
            $base['reason'] = 'Vendor / contractor staff are not eligible for internal overtime claims.';
            return $base;
        }

        // Allowed employment types whitelist
        $allowedTypesRaw = trim((string)($policy['allowed_employment_types'] ?? 'Full-time'));
        if ($allowedTypesRaw !== '') {
            $allowedTypes = array_filter(array_map('trim', explode(',', $allowedTypesRaw)));
            $matchedType = false;
            foreach ($allowedTypes as $at) {
                if (strcasecmp($at, $empType) === 0) {
                    $matchedType = true;
                    break;
                }
            }
            if (!$matchedType) {
                $base['reason_code'] = 'employment_type';
                $base['reason'] = "Employment type '{$empType}' is not included in the overtime policy (Allowed: {$allowedTypesRaw}).";
                return $base;
            }
        }

        // Excluded roles check
        $excludedRolesRaw = trim((string)($policy['excluded_roles'] ?? ''));
        if ($excludedRolesRaw !== '' && !empty($emp['user_role'])) {
            $exRoles = array_filter(array_map('trim', explode(',', $excludedRolesRaw)));
            foreach ($exRoles as $xr) {
                if (strcasecmp($xr, (string)$emp['user_role']) === 0) {
                    $base['reason_code'] = 'role';
                    $base['reason'] = "Role '{$emp['user_role']}' is exempt from overtime logging under policy.";
                    return $base;
                }
            }
        }

        // Department restriction (if specified)
        $deptIdsRaw = trim((string)($policy['eligible_department_ids'] ?? ''));
        if ($deptIdsRaw !== '') {
            $allowedDepts = array_values(array_filter(array_map('intval', explode(',', $deptIdsRaw))));
            $empDeptId = intval($emp['department_id'] ?? 0);
            if (!empty($allowedDepts) && !in_array($empDeptId, $allowedDepts, true)) {
                $base['reason_code'] = 'department';
                $base['reason'] = 'Your department is not enabled for overtime claims under the current policy.';
                return $base;
            }
        }

        // Minimum tenure days check
        $minTenure = max(0, intval($policy['min_tenure_days'] ?? 0));
        if ($minTenure > 0 && !empty($emp['date_of_joining'])) {
            $joinTs = strtotime((string)$emp['date_of_joining']);
            $targetTs = strtotime($dateStr);
            if ($joinTs !== false && $targetTs !== false) {
                $tenureDays = floor(($targetTs - $joinTs) / 86400);
                if ($tenureDays < $minTenure) {
                    $base['reason_code'] = 'tenure';
                    $base['reason'] = "Minimum {$minTenure} days of tenure required before overtime eligibility (currently {$tenureDays} days).";
                    return $base;
                }
            }
        }

        $base['eligible'] = true;
        $base['reason_code'] = 'ok';
        $base['reason'] = 'Eligible for overtime.';
        return $base;
    }
}

if (!function_exists('isEmployeeWeekendOrHolidayForOT')) {
    function isEmployeeWeekendOrHolidayForOT($pdo, $tenant_id, $employee_id, $dateStr) {
        $hol = $pdo->prepare("SELECT COUNT(*) FROM hrms_holidays WHERE tenant_id = ? AND date = ?");
        $hol->execute([$tenant_id, $dateStr]);
        if (intval($hol->fetchColumn()) > 0) {
            return true;
        }

        $dow = date('D', strtotime($dateStr));
        if ($employee_id > 0 && function_exists('getEmployeeEffectiveShiftForDate')) {
            $shift = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $employee_id, $dateStr);
            $offs = array_filter(array_map('trim', explode(',', (string)($shift['weekly_offs'] ?? 'Sun'))));
            if (!empty($offs)) {
                return in_array($dow, $offs, true);
            }
        }

        return ($dow === 'Sun' || $dow === 'Sat');
    }
}
