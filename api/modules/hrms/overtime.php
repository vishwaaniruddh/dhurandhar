<?php
// HRMS Overtime (OT) Management & Payout Engine API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/overtime_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureOvertimePolicySchema($pdo);

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

// Helper function to resolve employee hourly rate
if (!function_exists('getEmployeeHourlyRate')) {
    function getEmployeeHourlyRate($pdo, $tenant_id, $employee_id, $calcBasis = 'basic') {
        // 1. Fetch employee's salary structure
        $stmt = $pdo->prepare("SELECT basic, hra, da, special_allowance FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ?");
        $stmt->execute([$employee_id, $tenant_id]);
        $ss = $stmt->fetch(PDO::FETCH_ASSOC);

        $baseSalary = 0;
        if ($ss) {
            if ($calcBasis === 'gross') {
                $baseSalary = floatval($ss['basic']) + floatval($ss['hra']) + floatval($ss['da']) + floatval($ss['special_allowance']);
            } else {
                $baseSalary = floatval($ss['basic']);
            }
        }

        if ($baseSalary <= 0) {
            // Fallback default: standard base salary 30,000 / month
            $baseSalary = 30000;
        }

        // Standard formula: 26 working days / month, 8 standard hours / day
        $dailyRate = $baseSalary / 26.0;
        $hourlyRate = round($dailyRate / 8.0, 2);
        return max(1.0, $hourlyRate);
    }
}

// Helper to check if a date is a weekend or company holiday
if (!function_exists('isWeekendOrHoliday')) {
    function isWeekendOrHoliday($pdo, $tenant_id, $dateStr) {
        $dayOfWeek = date('w', strtotime($dateStr)); // 0 = Sunday, 6 = Saturday
        if ($dayOfWeek == 0 || $dayOfWeek == 6) {
            return true;
        }

        $hol = $pdo->prepare("SELECT COUNT(*) FROM hrms_holidays WHERE tenant_id = ? AND date = ?");
        $hol->execute([$tenant_id, $dateStr]);
        return intval($hol->fetchColumn()) > 0;
    }
}

switch ($method) {
    case 'GET':
        // -------------------------------------------------------------
        // 0. OVERTIME POLICY & CURRENT USER ELIGIBILITY
        // -------------------------------------------------------------
        if ($action === 'policy') {
            $policy = getOvertimePolicy($pdo, $tenant_id);
            $myEligibility = $current_emp_id
                ? evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, $current_emp_id, date('Y-m-d'), $policy)
                : null;

            $eligibilityMap = [];
            if ($is_admin_or_manager) {
                $eStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND COALESCE(status, 'Active') != 'Terminated'");
                $eStmt->execute([$tenant_id]);
                foreach ($eStmt->fetchAll(PDO::FETCH_COLUMN) as $eidVal) {
                    $ev = evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, intval($eidVal), date('Y-m-d'), $policy);
                    $eligibilityMap[intval($eidVal)] = [
                        'eligible' => $ev['eligible'],
                        'reason_code' => $ev['reason_code'],
                        'reason' => $ev['reason'],
                        'effective_standard_multiplier' => $ev['effective_standard_multiplier'],
                        'effective_weekend_multiplier' => $ev['effective_weekend_multiplier'],
                        'ot_hourly_rate_override' => $ev['ot_hourly_rate_override'],
                        'max_daily_ot_hours' => $ev['max_daily_ot_hours'],
                        'max_monthly_ot_hours' => $ev['max_monthly_ot_hours'],
                    ];
                }
            }

            echo json_encode([
                "success" => true,
                "data" => $policy,
                "my_eligibility" => $myEligibility,
                "employee_eligibility" => $eligibilityMap,
            ]);
            exit;
        }

        // -------------------------------------------------------------
        // 1. SUMMARY METRICS ACTION
        // -------------------------------------------------------------
        if ($action === 'summary') {
            $month = intval($_GET['month'] ?? date('n'));
            $year = intval($_GET['year'] ?? date('Y'));
            $empFilter = (!$is_admin_or_manager) ? $current_emp_id : (isset($_GET['employee_id']) ? intval($_GET['employee_id']) : null);

            $where = "WHERE ot.tenant_id = ? AND MONTH(ot.date) = ? AND YEAR(ot.date) = ?";
            $params = [$tenant_id, $month, $year];

            if ($empFilter) {
                $where .= " AND ot.employee_id = ?";
                $params[] = $empFilter;
            }

            // Metric totals
            $totalsStmt = $pdo->prepare("
                SELECT 
                    COUNT(*) as total_claims,
                    COALESCE(SUM(overtime_hours), 0) as total_ot_hours,
                    COALESCE(SUM(CASE WHEN status = 'Pending' THEN overtime_hours ELSE 0 END), 0) as pending_hours,
                    COALESCE(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0) as pending_count,
                    COALESCE(SUM(CASE WHEN status = 'Approved' THEN overtime_hours ELSE 0 END), 0) as approved_hours,
                    COALESCE(SUM(CASE WHEN status = 'Approved' THEN payout_amount ELSE 0 END), 0) as approved_payout,
                    COALESCE(SUM(CASE WHEN status = 'Paid' THEN overtime_hours ELSE 0 END), 0) as paid_hours,
                    COALESCE(SUM(CASE WHEN status = 'Paid' THEN payout_amount ELSE 0 END), 0) as paid_payout,
                    COALESCE(SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END), 0) as rejected_count
                FROM hrms_overtime_records ot
                $where
            ");
            $totalsStmt->execute($params);
            $metrics = $totalsStmt->fetch(PDO::FETCH_ASSOC);

            // Department breakdown
            $deptStmt = $pdo->prepare("
                SELECT d.name as department_name, 
                       COUNT(ot.id) as claim_count,
                       COALESCE(SUM(ot.overtime_hours), 0) as dept_ot_hours,
                       COALESCE(SUM(CASE WHEN ot.status IN ('Approved', 'Paid') THEN ot.payout_amount ELSE 0 END), 0) as dept_payout
                FROM hrms_overtime_records ot
                JOIN hrms_employees e ON ot.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                $where
                GROUP BY d.id, d.name
                ORDER BY dept_ot_hours DESC
            ");
            $deptStmt->execute($params);
            $deptBreakdown = $deptStmt->fetchAll(PDO::FETCH_ASSOC);

            echo json_encode([
                "success" => true,
                "data" => [
                    "month" => $month,
                    "year" => $year,
                    "metrics" => $metrics,
                    "department_breakdown" => $deptBreakdown
                ]
            ]);
            exit;
        }

        // -------------------------------------------------------------
        // 2. LIST OVERTIME RECORDS
        // -------------------------------------------------------------
        $month = isset($_GET['month']) && $_GET['month'] !== '' ? intval($_GET['month']) : null;
        $year = isset($_GET['year']) && $_GET['year'] !== '' ? intval($_GET['year']) : null;
        $status = $_GET['status'] ?? 'All';
        $employee_id = $_GET['employee_id'] ?? null;
        $date = $_GET['date'] ?? null;

        // Enforce ESS isolation
        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $employee_id = $current_emp_id;
        }

        $sql = "SELECT ot.*, 
                       CONCAT(e.first_name, ' ', e.last_name) as employee_name, 
                       e.emp_code, 
                       e.email,
                       d.name as department_name, 
                       des.name as designation_name,
                       u.email as approved_by_email
                FROM hrms_overtime_records ot
                JOIN hrms_employees e ON ot.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN users u ON ot.approved_by = u.id
                WHERE ot.tenant_id = ?";
        $params = [$tenant_id];

        if ($employee_id) {
            $sql .= " AND ot.employee_id = ?";
            $params[] = $employee_id;
        }

        if ($month && $year) {
            $sql .= " AND MONTH(ot.date) = ? AND YEAR(ot.date) = ?";
            $params[] = $month;
            $params[] = $year;
        } elseif ($year) {
            $sql .= " AND YEAR(ot.date) = ?";
            $params[] = $year;
        }

        if ($date) {
            $sql .= " AND ot.date = ?";
            $params[] = $date;
        }

        if ($status && $status !== 'All') {
            $sql .= " AND ot.status = ?";
            $params[] = $status;
        }

        $sql .= " ORDER BY ot.date DESC, ot.id DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $records = $stmt->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode(["success" => true, "data" => $records]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: $_POST;

        // -------------------------------------------------------------
        // ACTION: SAVE OVERTIME POLICY & MULTIPLIERS
        // -------------------------------------------------------------
        if ($action === 'policy') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admins or Managers can update Overtime Policy."]);
                exit;
            }

            $otEnabled = array_key_exists('ot_enabled', $input) ? (!empty($input['ot_enabled']) ? 1 : 0) : 1;
            $allowSelfClaim = array_key_exists('allow_self_claim', $input) ? (!empty($input['allow_self_claim']) ? 1 : 0) : 1;
            $excludeProbation = array_key_exists('exclude_probation', $input) ? (!empty($input['exclude_probation']) ? 1 : 0) : 1;
            $excludeVendor = array_key_exists('exclude_vendor_contractors', $input) ? (!empty($input['exclude_vendor_contractors']) ? 1 : 0) : 1;
            $allowedTypes = trim((string)($input['allowed_employment_types'] ?? 'Full-time'));
            $excludedRoles = trim((string)($input['excluded_roles'] ?? ''));
            $eligibleDeptIds = trim((string)($input['eligible_department_ids'] ?? ''));
            $minTenureDays = max(0, min(3650, intval($input['min_tenure_days'] ?? 0)));
            $maxDailyHours = max(0, min(24, floatval($input['max_daily_ot_hours'] ?? 6.0)));
            $maxMonthlyHours = max(0, min(500, floatval($input['max_monthly_ot_hours'] ?? 40.0)));

            $stmtPol = $pdo->prepare("
                INSERT INTO hrms_overtime_policies
                    (tenant_id, ot_enabled, allow_self_claim, exclude_probation, exclude_vendor_contractors, allowed_employment_types, excluded_roles, eligible_department_ids, min_tenure_days, max_daily_ot_hours, max_monthly_ot_hours, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    ot_enabled = VALUES(ot_enabled),
                    allow_self_claim = VALUES(allow_self_claim),
                    exclude_probation = VALUES(exclude_probation),
                    exclude_vendor_contractors = VALUES(exclude_vendor_contractors),
                    allowed_employment_types = VALUES(allowed_employment_types),
                    excluded_roles = VALUES(excluded_roles),
                    eligible_department_ids = VALUES(eligible_department_ids),
                    min_tenure_days = VALUES(min_tenure_days),
                    max_daily_ot_hours = VALUES(max_daily_ot_hours),
                    max_monthly_ot_hours = VALUES(max_monthly_ot_hours),
                    updated_by = VALUES(updated_by)
            ");
            $stmtPol->execute([
                $tenant_id,
                $otEnabled,
                $allowSelfClaim,
                $excludeProbation,
                $excludeVendor,
                $allowedTypes,
                $excludedRoles,
                $eligibleDeptIds,
                $minTenureDays,
                $maxDailyHours,
                $maxMonthlyHours,
                $user_context['user_id'] ?? null,
            ]);

            // Persist calculation rates safely onto hrms_attendance_settings without touching unrelated attendance fields
            $otThreshold = max(1.0, min(16.0, floatval($input['overtime_threshold'] ?? 9.0)));
            $otMinMinutes = max(0, min(240, intval($input['ot_min_minutes'] ?? 30)));
            $otBasis = in_array(($input['ot_calculation_basis'] ?? 'basic'), ['basic', 'gross'], true) ? $input['ot_calculation_basis'] : 'basic';
            $otStdMult = max(1.0, min(5.0, floatval($input['ot_standard_multiplier'] ?? 1.5)));
            $otWkdMult = max(1.0, min(5.0, floatval($input['ot_weekend_holiday_multiplier'] ?? 2.0)));
            $otAutoDetect = array_key_exists('ot_auto_detect', $input) ? (!empty($input['ot_auto_detect']) ? 1 : 0) : 1;

            if (function_exists('getTenantAttendanceSettingsRow')) {
                getTenantAttendanceSettingsRow($pdo, $tenant_id);
            }
            $updRates = $pdo->prepare("
                UPDATE hrms_attendance_settings
                SET overtime_threshold = ?,
                    ot_min_minutes = ?,
                    ot_calculation_basis = ?,
                    ot_standard_multiplier = ?,
                    ot_weekend_holiday_multiplier = ?,
                    ot_auto_detect = ?
                WHERE tenant_id = ?
            ");
            $updRates->execute([$otThreshold, $otMinMinutes, $otBasis, $otStdMult, $otWkdMult, $otAutoDetect, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Overtime policy and calculation rules saved successfully.",
                "data" => getOvertimePolicy($pdo, $tenant_id),
            ]);
            exit;
        }

        // -------------------------------------------------------------
        // ACTION: AUTO-DETECT OVERTIME FROM ATTENDANCE PUNCHES
        // -------------------------------------------------------------
        if ($action === 'auto_detect') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized to execute auto-detection."]);
                exit;
            }

            $policy = getOvertimePolicy($pdo, $tenant_id);
            if (empty($policy['ot_enabled'])) {
                echo json_encode([
                    "success" => false,
                    "error" => "Overtime is disabled in organization Overtime Policy.",
                ]);
                exit;
            }

            $scanDate = $input['date'] ?? date('Y-m-d');
            $scanMonth = $input['month'] ?? null;
            $scanYear = $input['year'] ?? null;

            $otThreshold = floatval($policy['overtime_threshold'] ?? 9.00);
            $otBasis = $policy['ot_calculation_basis'] ?? 'basic';
            $stdMultiplier = floatval($policy['ot_standard_multiplier'] ?? 1.50);
            $wkdMultiplier = floatval($policy['ot_weekend_holiday_multiplier'] ?? 2.00);
            $minMinutes = intval($policy['ot_min_minutes'] ?? 30);
            $minHoursFraction = round($minMinutes / 60.0, 2);
            $maxDailyOt = floatval($policy['max_daily_ot_hours'] ?? 0);
            $maxMonthlyOt = floatval($policy['max_monthly_ot_hours'] ?? 0);

            // Fetch attendance records exceeding threshold (per-row shift threshold checked below)
            $attSql = "SELECT a.* FROM hrms_attendance a
                       WHERE a.tenant_id = ? AND a.working_hours >= ?";
            $attParams = [$tenant_id, max(1.0, min($otThreshold, 6.0) + $minHoursFraction)];

            if ($scanMonth && $scanYear) {
                $attSql .= " AND MONTH(a.date) = ? AND YEAR(a.date) = ?";
                $attParams[] = $scanMonth;
                $attParams[] = $scanYear;
            } else {
                $attSql .= " AND a.date = ?";
                $attParams[] = $scanDate;
            }

            $attStmt = $pdo->prepare($attSql);
            $attStmt->execute($attParams);
            $punchRows = $attStmt->fetchAll(PDO::FETCH_ASSOC);

            $detectedCount = 0;
            $skippedIneligible = 0;
            $skippedCap = 0;
            $insCheck = $pdo->prepare("SELECT id FROM hrms_overtime_records WHERE tenant_id = ? AND employee_id = ? AND date = ?");
            $insertOT = $pdo->prepare("
                INSERT INTO hrms_overtime_records 
                    (tenant_id, employee_id, attendance_id, date, clock_in, clock_out, total_hours, overtime_hours, ot_multiplier, hourly_rate, payout_amount, status, reason)
                VALUES 
                    (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)
            ");
            $updateOT = $pdo->prepare("
                UPDATE hrms_overtime_records 
                SET attendance_id = ?, clock_in = ?, clock_out = ?, total_hours = ?, overtime_hours = ?, ot_multiplier = ?, hourly_rate = ?, payout_amount = ?
                WHERE id = ? AND status = 'Pending'
            ");

            foreach ($punchRows as $punch) {
                $empId = intval($punch['employee_id']);
                $pDate = $punch['date'];
                $totalHours = floatval($punch['working_hours']);

                $elig = evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, $empId, $pDate, $policy);
                if (empty($elig['eligible'])) {
                    $skippedIneligible++;
                    continue;
                }

                // Determine threshold (respect custom shift full_day_hours + buffer if larger, or tenant overtime_threshold)
                $rowThreshold = $otThreshold;
                if (function_exists('getEmployeeEffectiveShiftForDate')) {
                    $sh = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $empId, $pDate);
                    if (!empty($sh['shift_id']) && floatval($sh['full_day_hours'] ?? 0) > 0) {
                        $rowThreshold = max(floatval($sh['full_day_hours']), $otThreshold);
                    }
                }
                if ($totalHours < ($rowThreshold + $minHoursFraction)) {
                    continue;
                }

                $empMaxDaily = floatval($elig['max_daily_ot_hours'] ?? $maxDailyOt);
                $empMaxMonthly = floatval($elig['max_monthly_ot_hours'] ?? $maxMonthlyOt);

                $excessHours = round(max(0, $totalHours - $rowThreshold), 2);
                if ($empMaxDaily > 0 && $excessHours > $empMaxDaily) {
                    $excessHours = $empMaxDaily;
                }
                if ($empMaxMonthly > 0) {
                    $availMonth = max(0, round($empMaxMonthly - floatval($elig['monthly_used_hours']), 2));
                    if ($availMonth <= 0) {
                        $skippedCap++;
                        continue;
                    }
                    $excessHours = min($excessHours, $availMonth);
                }
                if ($excessHours <= 0) continue;

                // Shift-aware weekend/holiday multiplier (with subjective per-employee override)
                $isSpecialDay = isEmployeeWeekendOrHolidayForOT($pdo, $tenant_id, $empId, $pDate);
                $empStdMult = floatval($elig['effective_standard_multiplier'] ?? $stdMultiplier);
                $empWkdMult = floatval($elig['effective_weekend_multiplier'] ?? $wkdMultiplier);
                $multiplier = $isSpecialDay ? $empWkdMult : $empStdMult;

                $hourlyRate = !empty($elig['ot_hourly_rate_override'])
                    ? floatval($elig['ot_hourly_rate_override'])
                    : getEmployeeHourlyRate($pdo, $tenant_id, $empId, $otBasis);
                $payout = round($excessHours * $hourlyRate * $multiplier, 2);

                $insCheck->execute([$tenant_id, $empId, $pDate]);
                $existing = $insCheck->fetch(PDO::FETCH_ASSOC);

                if ($existing) {
                    $updateOT->execute([
                        $punch['id'], $punch['clock_in'], $punch['clock_out'],
                        $totalHours, $excessHours, $multiplier, $hourlyRate, $payout,
                        $existing['id']
                    ]);
                } else {
                    $reason = "Auto-detected from attendance punch (" . round($totalHours, 2) . "h logged, threshold: " . round($rowThreshold, 2) . "h).";
                    $insertOT->execute([
                        $tenant_id, $empId, $punch['id'], $pDate,
                        $punch['clock_in'], $punch['clock_out'], $totalHours, $excessHours,
                        $multiplier, $hourlyRate, $payout, $reason
                    ]);
                }
                $detectedCount++;
            }

            $msgParts = ["Processed {$detectedCount} overtime record(s)"];
            if ($skippedIneligible > 0) {
                $msgParts[] = "skipped {$skippedIneligible} ineligible staff (probation/vendor/policy)";
            }
            if ($skippedCap > 0) {
                $msgParts[] = "skipped {$skippedCap} at monthly OT cap";
            }

            echo json_encode([
                "success" => true,
                "message" => implode('; ', $msgParts) . '.',
                "detected_count" => $detectedCount,
                "skipped_ineligible_count" => $skippedIneligible,
                "skipped_cap_count" => $skippedCap,
            ]);
            exit;
        }

        // -------------------------------------------------------------
        // ACTION: MANUAL CLAIM / APPLY FOR OVERTIME
        // -------------------------------------------------------------
        $employee_id = $input['employee_id'] ?? null;
        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee profile linked to your user account."]);
                exit;
            }
            $employee_id = $current_emp_id; // Restrict ESS to own employee ID
        }

        if (!$employee_id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee is required."]);
            exit;
        }

        $date = !empty($input['date']) ? $input['date'] : date('Y-m-d');
        $policy = getOvertimePolicy($pdo, $tenant_id);

        if (!$is_admin_or_manager && empty($policy['allow_self_claim'])) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Employee self-claims for overtime are disabled. Only HR/Auto-Detect can log overtime."]);
            exit;
        }

        $elig = evaluateEmployeeOvertimeEligibility($pdo, $tenant_id, $employee_id, $date, $policy);
        if (empty($elig['eligible'])) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "error" => $elig['reason'] ?: "Employee is not eligible for Overtime under company policy.",
                "reason_code" => $elig['reason_code'],
            ]);
            exit;
        }

        $clock_in = !empty($input['clock_in']) ? $input['clock_in'] : null;
        $clock_out = !empty($input['clock_out']) ? $input['clock_out'] : null;
        $overtime_hours = floatval($input['overtime_hours'] ?? 0);
        $reason = trim($input['reason'] ?? '');

        if ($overtime_hours <= 0 && $clock_in && $clock_out) {
            try {
                $in = new DateTime($clock_in);
                $out = new DateTime($clock_out);
                $diff = $in->diff($out);
                $calculatedHours = round($diff->h + ($diff->i / 60), 2);
                $overtime_hours = max(0.5, $calculatedHours);
            } catch (Exception $e) {}
        }

        if ($overtime_hours <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Please specify valid overtime hours (e.g. 1.5, 2.0)."]);
            exit;
        }

        $maxDailyOt = floatval($elig['max_daily_ot_hours'] ?? ($policy['max_daily_ot_hours'] ?? 0));
        if ($maxDailyOt > 0 && $overtime_hours > $maxDailyOt) {
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "error" => "Daily overtime cap is {$maxDailyOt} hrs per policy (requested {$overtime_hours} hrs)."
            ]);
            exit;
        }

        $maxMonthlyOt = floatval($elig['max_monthly_ot_hours'] ?? ($policy['max_monthly_ot_hours'] ?? 0));
        if ($maxMonthlyOt > 0 && (floatval($elig['monthly_used_hours']) + $overtime_hours) > $maxMonthlyOt) {
            $rem = max(0, round($maxMonthlyOt - floatval($elig['monthly_used_hours']), 2));
            http_response_code(400);
            echo json_encode([
                "success" => false,
                "error" => "Monthly overtime limit of {$maxMonthlyOt} hrs exceeded (used: {$elig['monthly_used_hours']}h, remaining: {$rem}h)."
            ]);
            exit;
        }

        $otBasis = $policy['ot_calculation_basis'] ?? 'basic';
        $stdMultiplier = floatval($elig['effective_standard_multiplier'] ?? ($policy['ot_standard_multiplier'] ?? 1.50));
        $wkdMultiplier = floatval($elig['effective_weekend_multiplier'] ?? ($policy['ot_weekend_holiday_multiplier'] ?? 2.00));

        $isSpecial = isEmployeeWeekendOrHolidayForOT($pdo, $tenant_id, $employee_id, $date);
        $multiplier = !empty($input['ot_multiplier']) ? floatval($input['ot_multiplier']) : ($isSpecial ? $wkdMultiplier : $stdMultiplier);

        $hourlyRate = !empty($input['hourly_rate'])
            ? floatval($input['hourly_rate'])
            : (!empty($elig['ot_hourly_rate_override']) ? floatval($elig['ot_hourly_rate_override']) : getEmployeeHourlyRate($pdo, $tenant_id, $employee_id, $otBasis));
        $payout = round($overtime_hours * $hourlyRate * $multiplier, 2);

        $initialStatus = ($is_admin_or_manager && !empty($input['auto_approve'])) ? 'Approved' : 'Pending';
        $approvedBy = ($initialStatus === 'Approved') ? ($user_context['user_id'] ?? null) : null;
        $approvedAt = ($initialStatus === 'Approved') ? date('Y-m-d H:i:s') : null;

        $insStmt = $pdo->prepare("
            INSERT INTO hrms_overtime_records 
                (tenant_id, employee_id, date, clock_in, clock_out, total_hours, overtime_hours, ot_multiplier, hourly_rate, payout_amount, status, reason, approved_by, approved_at)
            VALUES 
                (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $insStmt->execute([
            $tenant_id, $employee_id, $date, $clock_in, $clock_out,
            $overtime_hours, $overtime_hours, $multiplier, $hourlyRate, $payout,
            $initialStatus, $reason, $approvedBy, $approvedAt
        ]);

        echo json_encode([
            "success" => true,
            "message" => ($initialStatus === 'Approved') ? "Overtime approved and logged successfully." : "Overtime request submitted for management approval.",
            "record_id" => $pdo->lastInsertId()
        ]);
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admins and Managers can review overtime."]);
            exit;
        }

        $input = json_decode(file_get_contents("php://input"), true) ?: $_POST;
        $action = $input['action'] ?? $action;
        $recordIds = $input['ids'] ?? (!empty($input['id']) ? [$input['id']] : []);
        $reviewerNotes = trim($input['reviewer_notes'] ?? '');

        if (empty($recordIds)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "No overtime records specified."]);
            exit;
        }

        if ($action === 'approve') {
            $inClause = implode(',', array_map('intval', $recordIds));
            $upd = $pdo->prepare("
                UPDATE hrms_overtime_records 
                SET status = 'Approved', 
                    approved_by = ?, 
                    approved_at = NOW(), 
                    reviewer_notes = COALESCE(NULLIF(?, ''), reviewer_notes)
                WHERE tenant_id = ? AND id IN ($inClause) AND status != 'Paid'
            ");
            $upd->execute([$user_context['user_id'] ?? null, $reviewerNotes, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Successfully approved " . count($recordIds) . " overtime record(s)."
            ]);
            exit;
        }

        if ($action === 'reject') {
            $inClause = implode(',', array_map('intval', $recordIds));
            $upd = $pdo->prepare("
                UPDATE hrms_overtime_records 
                SET status = 'Rejected', 
                    reviewer_notes = ?
                WHERE tenant_id = ? AND id IN ($inClause) AND status != 'Paid'
            ");
            $upd->execute([$reviewerNotes, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Overtime record(s) marked as Rejected."
            ]);
            exit;
        }

        if ($action === 'adjust') {
            $singleId = intval($input['id'] ?? 0);
            $newHours = floatval($input['overtime_hours'] ?? 0);
            $newMultiplier = floatval($input['ot_multiplier'] ?? 1.50);
            $newRate = floatval($input['hourly_rate'] ?? 0);

            if ($singleId <= 0 || $newHours <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid ID or hours."]);
                exit;
            }

            $newPayout = round($newHours * $newRate * $newMultiplier, 2);

            $upd = $pdo->prepare("
                UPDATE hrms_overtime_records 
                SET overtime_hours = ?, ot_multiplier = ?, hourly_rate = ?, payout_amount = ?, reviewer_notes = ?
                WHERE id = ? AND tenant_id = ? AND status != 'Paid'
            ");
            $upd->execute([$newHours, $newMultiplier, $newRate, $newPayout, $reviewerNotes, $singleId, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Overtime details updated successfully."
            ]);
            exit;
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Invalid action specified."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }

        // ESS can delete their own Pending claim; Admin can delete any non-Paid claim
        if (!$is_admin_or_manager) {
            $del = $pdo->prepare("DELETE FROM hrms_overtime_records WHERE id = ? AND tenant_id = ? AND employee_id = ? AND status = 'Pending'");
            $del->execute([$id, $tenant_id, $current_emp_id]);
        } else {
            $del = $pdo->prepare("DELETE FROM hrms_overtime_records WHERE id = ? AND tenant_id = ? AND status != 'Paid'");
            $del->execute([$id, $tenant_id]);
        }

        if ($del->rowCount() > 0) {
            echo json_encode(["success" => true, "message" => "Overtime claim deleted."]);
        } else {
            echo json_encode(["success" => false, "error" => "Record not found or already processed for payout."]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
?>
