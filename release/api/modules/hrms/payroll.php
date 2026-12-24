<?php
// HRMS Payroll API with Formula Engine & Custom Salary Structures
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/formula_engine.php';
require_once __DIR__ . '/expenses_helper.php';
require_once __DIR__ . '/statutory_helper.php';
require_once __DIR__ . '/payroll_lock_helper.php';
require_once __DIR__ . '/loans_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$current_user_id = intval($user_context['user_id'] ?? ($_SESSION['user_id'] ?? 0));

if (!function_exists('ensurePayrollColumn')) {
    function ensurePayrollColumn($pdo, $table, $col, $definition) {
        try {
            $exists = $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$col'")->fetch();
            if (!$exists) {
                $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$col` $definition");
            }
        } catch (\Throwable $e) {
            // Non-fatal on restricted DB permissions
        }
    }
}

if (!function_exists('ensurePayrollAttendanceSchema')) {
    function ensurePayrollAttendanceSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        ensurePayrollColumn($pdo, 'hrms_leave_types', 'is_paid', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER default_days');
        try {
            $pdo->exec("
                UPDATE hrms_leave_types
                SET is_paid = 0
                WHERE LOWER(TRIM(name)) IN ('unpaid leave', 'lwp', 'lop', 'leave without pay', 'loss of pay')
            ");
        } catch (\Throwable $e) {}

        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'total_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER net_salary');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'paid_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER total_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'present_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER paid_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'paid_leave_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER present_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'holiday_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER paid_leave_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'lop_days', 'DECIMAL(5,1) NOT NULL DEFAULT 0.0 AFTER holiday_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'lop_deduction', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER lop_days');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'loan_deduction', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER lop_deduction');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'base_gross_salary', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER gross_salary');
        ensurePayrollColumn($pdo, 'hrms_payroll_runs', 'reimbursement_pay', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER overtime_pay');
        ensureHrmsExpensesSchema($pdo);
        ensureHrmsStatutorySchema($pdo);
        ensureHrmsRevisionAndLockSchema($pdo);
        ensureHrmsLoansSchema($pdo);
    }
}

if (!function_exists('getTenantWorkingDayNames')) {
    function getTenantWorkingDayNames($pdo, $tenant_id) {
        $default = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        try {
            $stmt = $pdo->prepare("SELECT working_days FROM hrms_work_update_settings WHERE tenant_id = ? LIMIT 1");
            $stmt->execute([$tenant_id]);
            $raw = trim((string)($stmt->fetchColumn() ?: ''));
            if ($raw !== '') {
                $parts = array_values(array_filter(array_map(function ($d) {
                    return substr(ucfirst(strtolower(trim($d))), 0, 3);
                }, explode(',', $raw))));
                if (!empty($parts)) return $parts;
            }
        } catch (\Throwable $e) {}
        return $default;
    }
}

if (!function_exists('calculateAttendanceAndLopForEmployee')) {
    /**
     * Compute calendar days, holidays, weekly offs, attendance, paid/unpaid leaves,
     * joining/exit proration, and payable/LOP days for an employee in a billing month.
     */
    function calculateAttendanceAndLopForEmployee($pdo, $tenant_id, $emp, $month, $year, $holidayDates, $workingDayNames, $strictAttendance = false) {
        $empId = intval($emp['employee_id']);
        $monthStart = sprintf('%04d-%02d-01', $year, $month);
        $daysInMonth = intval(date('t', strtotime($monthStart)));
        $monthEnd = sprintf('%04d-%02d-%02d', $year, $month, $daysInMonth);
        $today = date('Y-m-d');

        $dojRaw = trim((string)($emp['date_of_joining'] ?? ''));
        $doj = ($dojRaw !== '' && $dojRaw !== '0000-00-00' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dojRaw)) ? $dojRaw : null;

        $exitDate = null;
        try {
            $resStmt = $pdo->prepare("SELECT approved_last_date, requested_last_date FROM hrms_resignations WHERE employee_id = ? AND tenant_id = ? AND status IN ('Approved', 'Completed') ORDER BY id DESC LIMIT 1");
            $resStmt->execute([$empId, $tenant_id]);
            $resRow = $resStmt->fetch(PDO::FETCH_ASSOC);
            if ($resRow) {
                $candExit = trim((string)($resRow['approved_last_date'] ?: ($resRow['requested_last_date'] ?? '')));
                if ($candExit !== '' && $candExit !== '0000-00-00' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $candExit)) {
                    $exitDate = $candExit;
                }
            }
        } catch (\Throwable $e) {}

        // Load employee attendance in this month
        $attStmt = $pdo->prepare("SELECT date, status FROM hrms_attendance WHERE employee_id = ? AND tenant_id = ? AND date BETWEEN ? AND ?");
        $attStmt->execute([$empId, $tenant_id, $monthStart, $monthEnd]);
        $attByDate = [];
        foreach ($attStmt->fetchAll(PDO::FETCH_ASSOC) as $ar) {
            $attByDate[$ar['date']] = $ar['status'];
        }

        // Load approved leaves overlapping this month
        $leaveStmt = $pdo->prepare("
            SELECT lr.from_date, lr.to_date, lr.days, lt.name AS leave_type_name, COALESCE(lt.is_paid, 1) AS is_paid
            FROM hrms_leave_requests lr
            JOIN hrms_leave_types lt ON lr.leave_type_id = lt.id
            WHERE lr.employee_id = ? AND lr.tenant_id = ? AND lr.status = 'Approved'
              AND lr.from_date <= ? AND lr.to_date >= ?
        ");
        $leaveStmt->execute([$empId, $tenant_id, $monthEnd, $monthStart]);
        $leaveMap = [];
        foreach ($leaveStmt->fetchAll(PDO::FETCH_ASSOC) as $lr) {
            $ltName = strtolower(trim((string)($lr['leave_type_name'] ?? '')));
            $isPaid = (intval($lr['is_paid'] ?? 1) === 1)
                && strpos($ltName, 'unpaid') === false
                && strpos($ltName, 'loss of pay') === false
                && $ltName !== 'lop'
                && $ltName !== 'lwp';

            $overlapStart = max($monthStart, $lr['from_date']);
            $overlapEnd = min($monthEnd, $lr['to_date']);
            $isSingleDayHalf = ($lr['from_date'] === $lr['to_date'] && abs(floatval($lr['days']) - 0.5) < 0.01);
            $weight = $isSingleDayHalf ? 0.5 : 1.0;

            $curTs = strtotime($overlapStart);
            $endTs = strtotime($overlapEnd);
            while ($curTs <= $endTs) {
                $dStr = date('Y-m-d', $curTs);
                $leaveMap[$dStr] = ['paid' => $isPaid, 'weight' => $weight];
                $curTs = strtotime('+1 day', $curTs);
            }
        }

        // Skip employee if their joining date is strictly after this month and they have no attendance/leaves in it
        if ($doj !== null && $doj > $monthEnd && empty($attByDate) && empty($leaveMap)) {
            return [
                'skip_not_joined' => true,
                'total_days' => floatval($daysInMonth),
                'paid_days' => 0.0,
                'present_days' => 0.0,
                'paid_leave_days' => 0.0,
                'holiday_days' => 0.0,
                'lop_days' => floatval($daysInMonth),
            ];
        }

        $presentDays = 0.0;
        $paidLeaveDays = 0.0;
        $holidayDays = 0.0;
        $prorationDays = 0.0;
        $absentDays = 0.0;
        $halfDayLopDays = 0.0;
        $unpaidLeaveDays = 0.0;
        $unmarkedAbsentDays = 0.0;

        for ($day = 1; $day <= $daysInMonth; $day++) {
            $d = sprintf('%04d-%02d-%02d', $year, $month, $day);

            if (($doj !== null && $d < $doj) || ($exitDate !== null && $d > $exitDate)) {
                $prorationDays += 1.0;
                continue;
            }

            $ts = strtotime($d);
            $isHoliday = isset($holidayDates[$d]);
            $isWeeklyOff = !in_array(date('D', $ts), $workingDayNames, true);
            $attStatus = $attByDate[$d] ?? null;
            $lv = $leaveMap[$d] ?? null;

            if ($attStatus !== null) {
                $st = strtolower(trim((string)$attStatus));
                if ($st === 'absent') {
                    $absentDays += 1.0;
                } elseif ($st === 'half-day' || $st === 'half day') {
                    $presentDays += 0.5;
                    if ($lv && $lv['paid']) {
                        $paidLeaveDays += 0.5;
                    } elseif ($lv && !$lv['paid']) {
                        $unpaidLeaveDays += 0.5;
                    } else {
                        $halfDayLopDays += 0.5;
                    }
                } elseif ($st === 'on leave' || $st === 'leave') {
                    if ($lv && !$lv['paid']) {
                        $unpaidLeaveDays += $lv['weight'];
                    } else {
                        $paidLeaveDays += ($lv ? $lv['weight'] : 1.0);
                    }
                } else {
                    // Present, Late, WFH, etc.
                    $presentDays += 1.0;
                }
            } elseif ($lv !== null) {
                if (!$isHoliday && !$isWeeklyOff) {
                    if ($lv['paid']) {
                        $paidLeaveDays += $lv['weight'];
                        if ($lv['weight'] < 1.0) {
                            $presentDays += (1.0 - $lv['weight']);
                        }
                    } else {
                        $unpaidLeaveDays += $lv['weight'];
                        if ($lv['weight'] < 1.0) {
                            $presentDays += (1.0 - $lv['weight']);
                        }
                    }
                } else {
                    $holidayDays += 1.0;
                }
            } elseif ($isHoliday || $isWeeklyOff) {
                $holidayDays += 1.0;
            } else {
                if ($strictAttendance && $d <= $today) {
                    $unmarkedAbsentDays += 1.0;
                } else {
                    $presentDays += 1.0;
                }
            }
        }

        $lopDays = round($prorationDays + $absentDays + $halfDayLopDays + $unpaidLeaveDays + $unmarkedAbsentDays, 1);
        $lopDays = min(floatval($daysInMonth), max(0.0, $lopDays));
        $paidDays = max(0.0, round(floatval($daysInMonth) - $lopDays, 1));

        return [
            'skip_not_joined' => false,
            'total_days' => floatval($daysInMonth),
            'paid_days' => $paidDays,
            'present_days' => round($presentDays, 1),
            'paid_leave_days' => round($paidLeaveDays, 1),
            'holiday_days' => round($holidayDays, 1),
            'lop_days' => $lopDays,
        ];
    }
}

ensurePayrollAttendanceSchema($pdo);

switch ($method) {
    case 'GET':
        if ($action === 'structure') {
            // Get salary structures
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id;
            }

            $sql = "SELECT ss.*, t.name as template_name, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, d.name as department_name, des.name as designation_name
                FROM hrms_salary_structures ss
                JOIN hrms_employees e ON ss.employee_id = e.id
                LEFT JOIN hrms_salary_templates t ON ss.template_id = t.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                WHERE ss.tenant_id = ?";
            $params = [$tenant_id];
            
            if ($employee_id) {
                $sql .= " AND ss.employee_id = ?";
                $params[] = $employee_id;
            }
            
            $sql .= " ORDER BY e.first_name";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $structures = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Decode breakdown_json for frontend ease
            foreach ($structures as &$s) {
                if (!empty($s['breakdown_json'])) {
                    $s['breakdown'] = json_decode($s['breakdown_json'], true);
                } else {
                    $s['breakdown'] = null;
                }
            }

            echo json_encode(["success" => true, "data" => $structures]);
            
        } elseif ($action === 'revisions') {
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            if (!$is_admin_or_manager && !$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $revSql = "SELECT sr.*,
                    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                    e.emp_code,
                    CONCAT(u.first_name, ' ', u.last_name) AS revised_by_name
                FROM hrms_salary_revisions sr
                JOIN hrms_employees e ON sr.employee_id = e.id AND e.tenant_id = sr.tenant_id
                LEFT JOIN users u ON sr.revised_by = u.id
                WHERE sr.tenant_id = ?";
            $revParams = [$tenant_id];
            if ($empFilter) {
                $revSql .= " AND sr.employee_id = ?";
                $revParams[] = $empFilter;
            }
            $revSql .= " ORDER BY sr.effective_date DESC, sr.id DESC";
            $revStmt = $pdo->prepare($revSql);
            $revStmt->execute($revParams);
            echo json_encode(["success" => true, "data" => $revStmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;

        } elseif ($action === 'lock_status') {
            $m = intval($_GET['month'] ?? date('n'));
            $y = intval($_GET['year'] ?? date('Y'));
            echo json_encode(["success" => true, "data" => getPayrollLockStatus($pdo, $tenant_id, $m, $y)]);
            exit;

        } elseif ($action === 'payslip_items') {
            $payroll_run_id = intval($_GET['payroll_run_id'] ?? 0);
            if (!$payroll_run_id) {
                echo json_encode(["success" => false, "error" => "Payroll run ID is required."]);
                exit;
            }
            $stmt = $pdo->prepare("SELECT * FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ? ORDER BY type DESC, id ASC");
            $stmt->execute([$payroll_run_id, $tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;

        } else {
            // Get payroll runs
            $month = $_GET['month'] ?? date('n');
            $year = $_GET['year'] ?? date('Y');
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id;
            }
            
            $id = $_GET['id'] ?? null;
            if ($id) {
                $sql = "SELECT pr.*, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, e.email, e.phone, e.date_of_joining,
                               d.name as department_name, des.name as designation_name,
                               ss.basic, ss.hra, ss.da, ss.special_allowance, ss.pf_deduction, ss.esi_deduction, ss.tax_deduction, ss.other_deductions,
                               ss.template_id, ss.ctc_annual, ss.ctc_monthly, ss.breakdown_json,
                               bd.bank_name, bd.account_number, bd.ifsc_code, bd.pan_number
                    FROM hrms_payroll_runs pr
                    JOIN hrms_employees e ON pr.employee_id = e.id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id
                    LEFT JOIN hrms_designations des ON e.designation_id = des.id
                    LEFT JOIN hrms_salary_structures ss ON pr.employee_id = ss.employee_id AND pr.tenant_id = ss.tenant_id
                    LEFT JOIN hrms_employee_bank_details bd ON e.id = bd.employee_id
                    WHERE pr.id = ? AND pr.tenant_id = ?";
                $stmt = $pdo->prepare($sql);
                $stmt->execute([$id, $tenant_id]);
                $item = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($item) {
                    // Fetch line items
                    $itemStmt = $pdo->prepare("SELECT * FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ? ORDER BY type DESC, id ASC");
                    $itemStmt->execute([$id, $tenant_id]);
                    $item['items'] = $itemStmt->fetchAll(PDO::FETCH_ASSOC);
                }

                echo json_encode(["success" => true, "data" => $item]);
                exit;
            }

            $sql = "SELECT pr.*, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, e.email, e.phone, e.date_of_joining,
                           d.name as department_name, des.name as designation_name,
                           ss.basic, ss.hra, ss.da, ss.special_allowance, ss.pf_deduction, ss.esi_deduction, ss.tax_deduction, ss.other_deductions,
                           ss.template_id, ss.ctc_annual, ss.ctc_monthly, ss.breakdown_json,
                           bd.bank_name, bd.account_number, bd.ifsc_code, bd.pan_number
                FROM hrms_payroll_runs pr
                JOIN hrms_employees e ON pr.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN hrms_salary_structures ss ON pr.employee_id = ss.employee_id AND pr.tenant_id = ss.tenant_id
                LEFT JOIN hrms_employee_bank_details bd ON e.id = bd.employee_id
                WHERE pr.tenant_id = ? AND pr.month = ? AND pr.year = ?";
            $params = [$tenant_id, $month, $year];
            
            if ($employee_id) {
                $sql .= " AND pr.employee_id = ?";
                $params[] = $employee_id;
            }
            
            $sql .= " ORDER BY e.first_name";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode([
                "success" => true,
                "data" => $stmt->fetchAll(PDO::FETCH_ASSOC),
                "lock_status" => getPayrollLockStatus($pdo, $tenant_id, $month, $year)
            ]);
        }
        break;

    case 'POST':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to modify payroll data."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        
        if ($action === 'structure') {
            // Create/update salary structure
            $employee_id = $input['employee_id'] ?? null;
            $template_id = !empty($input['template_id']) ? intval($input['template_id']) : null;
            $ctc_annual = floatval($input['ctc_annual'] ?? 0);
            $ctc_monthly = floatval($input['ctc_monthly'] ?? 0);
            if (!$ctc_monthly && $ctc_annual > 0) $ctc_monthly = round($ctc_annual / 12, 2);
            if (!$ctc_annual && $ctc_monthly > 0) $ctc_annual = round($ctc_monthly * 12, 2);

            $breakdownArr = null;
            $breakdown_json = null;
            if (isset($input['breakdown']) && is_array($input['breakdown']) && count($input['breakdown']) > 0) {
                $breakdownArr = $input['breakdown'];
                $breakdown_json = json_encode($breakdownArr);
            } elseif (isset($input['breakdown_json']) && is_string($input['breakdown_json']) && !empty($input['breakdown_json'])) {
                $breakdown_json = $input['breakdown_json'];
                $decoded = json_decode($breakdown_json, true);
                if (is_array($decoded) && count($decoded) > 0) {
                    $breakdownArr = $decoded;
                }
            }

            if ($breakdownArr) {
                $gross = 0.0;
                $deductions = 0.0;
                $basic = 0.0; $hra = 0.0; $da = 0.0; $special_allowance = 0.0;
                $pf_deduction = 0.0; $esi_deduction = 0.0; $tax_deduction = 0.0; $other_deductions = 0.0;

                foreach ($breakdownArr as $bItem) {
                    $amt = floatval($bItem['amount'] ?? 0);
                    $bType = ($bItem['type'] ?? 'Earning') === 'Deduction' ? 'Deduction' : 'Earning';
                    $code = strtoupper(trim($bItem['code'] ?? ''));

                    if ($bType === 'Earning') {
                        $gross += $amt;
                        if ($code === 'BASIC') $basic += $amt;
                        elseif ($code === 'HRA') $hra += $amt;
                        elseif ($code === 'DA') $da += $amt;
                        else $special_allowance += $amt;
                    } else {
                        $deductions += $amt;
                        if ($code === 'PF' || $code === 'EPF') $pf_deduction += $amt;
                        elseif ($code === 'ESI') $esi_deduction += $amt;
                        elseif ($code === 'TDS' || $code === 'TAX') $tax_deduction += $amt;
                        else $other_deductions += $amt;
                    }
                }
                if ($ctc_monthly <= 0 && $gross > 0) {
                    $ctc_monthly = round($gross, 2);
                    $ctc_annual = round($gross * 12, 2);
                }
                $net_salary = max(0, round($gross - $deductions, 2));
            } else {
                $basic = floatval($input['basic'] ?? 0);
                $hra = floatval($input['hra'] ?? 0);
                $da = floatval($input['da'] ?? 0);
                $special_allowance = floatval($input['special_allowance'] ?? 0);
                $pf_deduction = floatval($input['pf_deduction'] ?? 0);
                $esi_deduction = floatval($input['esi_deduction'] ?? 0);
                $tax_deduction = floatval($input['tax_deduction'] ?? 0);
                $other_deductions = floatval($input['other_deductions'] ?? 0);
                
                $gross = $basic + $hra + $da + $special_allowance;
                $deductions = $pf_deduction + $esi_deduction + $tax_deduction + $other_deductions;
                $net_salary = max(0, $gross - $deductions);
            }
            
            if (!$employee_id) {
                echo json_encode(["success" => false, "error" => "Employee ID is required."]);
                exit;
            }
            
            // Check if structure exists
            $check = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $check->execute([$employee_id, $tenant_id]);
            $existingStruct = $check->fetch(PDO::FETCH_ASSOC);

            $revMeta = [
                'effective_date' => $input['effective_date'] ?? date('Y-m-d'),
                'revision_type' => $input['revision_type'] ?? '',
                'reason' => $input['revision_reason'] ?? $input['reason'] ?? '',
            ];
            $newStructData = [
                'ctc_annual' => $ctc_annual,
                'net_salary' => $net_salary,
                'breakdown_json' => $breakdown_json,
            ];

            if ($existingStruct) {
                $stmt = $pdo->prepare("UPDATE hrms_salary_structures SET template_id = ?, ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?, pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ?, breakdown_json = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$template_id, $ctc_annual, $ctc_monthly, $basic, $hra, $da, $special_allowance, $pf_deduction, $esi_deduction, $tax_deduction, $other_deductions, $net_salary, $breakdown_json, $existingStruct['id'], $tenant_id]);
                recordSalaryRevisionIfChanged($pdo, $tenant_id, $employee_id, $existingStruct, $newStructData, $current_user_id, $revMeta);
                echo json_encode(["success" => true, "message" => "Salary structure updated and revision logged."]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO hrms_salary_structures (employee_id, template_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance, pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, breakdown_json, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([$employee_id, $template_id, $ctc_annual, $ctc_monthly, $basic, $hra, $da, $special_allowance, $pf_deduction, $esi_deduction, $tax_deduction, $other_deductions, $net_salary, $breakdown_json, $tenant_id]);
                recordSalaryRevisionIfChanged($pdo, $tenant_id, $employee_id, null, $newStructData, $current_user_id, $revMeta);
                echo json_encode(["success" => true, "message" => "Salary structure created and initial package logged."]);
            }

        } elseif ($action === 'clone_structure') {
            $source_emp_id = intval($input['source_employee_id'] ?? 0);
            $target_ids = $input['target_employee_ids'] ?? [];
            if (!$source_emp_id || !is_array($target_ids) || count($target_ids) === 0) {
                echo json_encode(["success" => false, "error" => "Source employee and at least one target employee are required."]);
                exit;
            }

            $srcStmt = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $srcStmt->execute([$source_emp_id, $tenant_id]);
            $src = $srcStmt->fetch(PDO::FETCH_ASSOC);
            if (!$src) {
                echo json_encode(["success" => false, "error" => "Source salary structure not found."]);
                exit;
            }

            $check = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $upd = $pdo->prepare("UPDATE hrms_salary_structures SET template_id = ?, ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?, pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ?, breakdown_json = ? WHERE id = ? AND tenant_id = ?");
            $ins = $pdo->prepare("INSERT INTO hrms_salary_structures (employee_id, template_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance, pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, breakdown_json, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

            $clonedCount = 0;
            $pdo->beginTransaction();
            try {
                foreach ($target_ids as $tid) {
                    $tid = intval($tid);
                    if ($tid <= 0 || $tid === $source_emp_id) continue;
                    $check->execute([$tid, $tenant_id]);
                    $ex = $check->fetch(PDO::FETCH_ASSOC);
                    if ($ex) {
                        $upd->execute([
                            $src['template_id'], $src['ctc_annual'], $src['ctc_monthly'],
                            $src['basic'], $src['hra'], $src['da'], $src['special_allowance'],
                            $src['pf_deduction'], $src['esi_deduction'], $src['tax_deduction'], $src['other_deductions'],
                            $src['net_salary'], $src['breakdown_json'], $ex['id'], $tenant_id
                        ]);
                    } else {
                        $ins->execute([
                            $tid, $src['template_id'], $src['ctc_annual'], $src['ctc_monthly'],
                            $src['basic'], $src['hra'], $src['da'], $src['special_allowance'],
                            $src['pf_deduction'], $src['esi_deduction'], $src['tax_deduction'], $src['other_deductions'],
                            $src['net_salary'], $src['breakdown_json'], $tenant_id
                        ]);
                    }
                    recordSalaryRevisionIfChanged($pdo, $tenant_id, $tid, $ex ?: null, $src, $current_user_id, [
                        'revision_type' => 'Structure Clone',
                        'reason' => 'Cloned salary package from employee #' . $source_emp_id,
                    ]);
                    $clonedCount++;
                }
                $pdo->commit();
                echo json_encode([
                    "success" => true,
                    "count" => $clonedCount,
                    "message" => "Salary structure assigned to {$clonedCount} employee(s) successfully."
                ]);
            } catch (Exception $e) {
                $pdo->rollBack();
                echo json_encode(["success" => false, "error" => "Failed to clone structure: " . $e->getMessage()]);
            }
            
        } elseif ($action === 'lock' || $action === 'unlock') {
            $m = intval($input['month'] ?? date('n'));
            $y = intval($input['year'] ?? date('Y'));
            $reason = $input['reason'] ?? '';
            $lockerName = 'HR Admin';
            if ($current_user_id > 0) {
                $uStmt = $pdo->prepare("SELECT CONCAT(first_name, ' ', last_name) FROM users WHERE id = ? LIMIT 1");
                $uStmt->execute([$current_user_id]);
                $nm = trim((string)($uStmt->fetchColumn() ?: ''));
                if ($nm !== '') $lockerName = $nm;
            }
            $res = setPayrollPeriodLock($pdo, $tenant_id, $m, $y, $action === 'lock', $current_user_id, $lockerName, $reason);
            if (!$res['success']) http_response_code($res['status_code'] ?? 400);
            echo json_encode($res);

        } elseif ($action === 'run') {
            // Run payroll for a month with Attendance, Holidays, Unpaid Leave (LOP) & Proration
            $month = intval($input['month'] ?? date('n'));
            $year = intval($input['year'] ?? date('Y'));
            if (isPayrollPeriodLocked($pdo, $tenant_id, $month, $year)) {
                http_response_code(423);
                echo json_encode([
                    "success" => false,
                    "code" => "PAYROLL_LOCKED",
                    "error" => "Payroll for {$month}/{$year} is locked. Unlock the period before re-running payroll."
                ]);
                exit;
            }
            $strictAttendance = !empty($input['strict_attendance']);

            $monthStart = sprintf('%04d-%02d-01', $year, $month);
            $daysInMonth = intval(date('t', strtotime($monthStart)));
            $monthEnd = sprintf('%04d-%02d-%02d', $year, $month, $daysInMonth);

            // Load tenant company holidays for the billing month
            $holStmt = $pdo->prepare("SELECT date FROM hrms_holidays WHERE tenant_id = ? AND date BETWEEN ? AND ?");
            $holStmt->execute([$tenant_id, $monthStart, $monthEnd]);
            $holidayDates = [];
            foreach ($holStmt->fetchAll(PDO::FETCH_COLUMN) as $hd) {
                $holidayDates[$hd] = true;
            }
            $workingDayNames = getTenantWorkingDayNames($pdo, $tenant_id);
            $statSettings = getTenantStatutorySettings($pdo, $tenant_id);
            $statFy = $statSettings['financial_year'] ?? '2026-27';

            // Get all employees with active/probation status and salary structures
            $employees = $pdo->prepare("
                SELECT ss.*, e.id as emp_id, e.date_of_joining, e.status as emp_status
                FROM hrms_salary_structures ss
                JOIN hrms_employees e ON ss.employee_id = e.id
                WHERE ss.tenant_id = ? AND e.status IN ('Active', 'On Probation')
            ");
            $employees->execute([$tenant_id]);

            $processed = 0;
            $skippedPaid = 0;
            $skippedNotJoined = 0;
            $lopImpacted = 0;
            $otStmt = $pdo->prepare("SELECT COALESCE(SUM(overtime_hours), 0) as ot_hours, COALESCE(SUM(payout_amount), 0) as ot_pay FROM hrms_overtime_records WHERE employee_id = ? AND tenant_id = ? AND MONTH(date) = ? AND YEAR(date) = ? AND status IN ('Approved', 'Paid')");
            $linkOT = $pdo->prepare("UPDATE hrms_overtime_records SET status = 'Paid', payroll_run_id = ? WHERE employee_id = ? AND tenant_id = ? AND MONTH(date) = ? AND YEAR(date) = ? AND status = 'Approved'");
            $linkExpenses = $pdo->prepare("UPDATE hrms_expense_claims SET status = 'Paid', payout_mode = 'Payroll', paid_on = CURDATE(), payroll_run_id = ? WHERE employee_id = ? AND tenant_id = ? AND expense_date BETWEEN ? AND ? AND status = 'Approved'");

            $checkExistingRun = $pdo->prepare("SELECT id, status, paid_on FROM hrms_payroll_runs WHERE employee_id = ? AND month = ? AND year = ? AND tenant_id = ? ORDER BY FIELD(status, 'Paid', 'Processed'), id DESC LIMIT 1");
            $delRunItems = $pdo->prepare("DELETE FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ?");
            $insRunItem = $pdo->prepare("INSERT INTO hrms_payroll_run_items (payroll_run_id, component_id, component_code, component_name, type, amount, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");

            foreach ($employees->fetchAll(PDO::FETCH_ASSOC) as $emp) {
                // Never overwrite or reset already-paid payroll slips
                $checkExistingRun->execute([$emp['employee_id'], $month, $year, $tenant_id]);
                $existing = $checkExistingRun->fetch(PDO::FETCH_ASSOC);
                if ($existing && strcasecmp((string)($existing['status'] ?? ''), 'Paid') === 0) {
                    $skippedPaid++;
                    continue;
                }

                $attMetrics = calculateAttendanceAndLopForEmployee(
                    $pdo,
                    $tenant_id,
                    $emp,
                    $month,
                    $year,
                    $holidayDates,
                    $workingDayNames,
                    $strictAttendance
                );
                if (!empty($attMetrics['skip_not_joined'])) {
                    $skippedNotJoined++;
                    continue;
                }

                $totalDays = floatval($attMetrics['total_days']);
                $paidDays = floatval($attMetrics['paid_days']);
                $presentDays = floatval($attMetrics['present_days']);
                $paidLeaveDays = floatval($attMetrics['paid_leave_days']);
                $holidayDays = floatval($attMetrics['holiday_days']);
                $lopDays = floatval($attMetrics['lop_days']);

                // Fetch approved overtime & reimbursements for this employee
                $otStmt->execute([$emp['employee_id'], $tenant_id, $month, $year]);
                $otData = $otStmt->fetch(PDO::FETCH_ASSOC);
                $otHours = floatval($otData['ot_hours'] ?? 0);
                $otPay = floatval($otData['ot_pay'] ?? 0);

                $expSummary = getPayrollExpenseTotalsForEmployee(
                    $pdo,
                    $tenant_id,
                    $emp['employee_id'],
                    $month,
                    $year,
                    $existing ? intval($existing['id']) : null
                );
                $reimbCount = intval($expSummary['count'] ?? 0);
                $reimbPay = floatval($expSummary['amount'] ?? 0);

                $earningItems = [];
                $deductionItems = [];
                $baseGross = 0.0;
                $baseDeductions = 0.0;

                // Check if breakdown_json has itemized components
                $breakdown = !empty($emp['breakdown_json']) ? json_decode($emp['breakdown_json'], true) : null;
                if (!empty($breakdown) && is_array($breakdown)) {
                    foreach ($breakdown as $bItem) {
                        $amt = floatval($bItem['amount'] ?? 0);
                        if ($amt <= 0) continue;
                        $bType = $bItem['type'] === 'Deduction' ? 'Deduction' : 'Earning';
                        $rowItem = [
                            'component_id' => !empty($bItem['component_id']) ? intval($bItem['component_id']) : null,
                            'component_code' => $bItem['code'] ?? 'HEAD',
                            'component_name' => $bItem['name'] ?? 'Allowance',
                            'type' => $bType,
                            'amount' => $amt
                        ];
                        if ($bType === 'Earning') {
                            $baseGross += $amt;
                            $earningItems[] = $rowItem;
                        } else {
                            $baseDeductions += $amt;
                            $deductionItems[] = $rowItem;
                        }
                    }
                } else {
                    // Standard fallback
                    $baseGross = floatval($emp['basic']) + floatval($emp['hra']) + floatval($emp['da']) + floatval($emp['special_allowance']);
                    $baseDeductions = floatval($emp['pf_deduction']) + floatval($emp['esi_deduction']) + floatval($emp['tax_deduction']) + floatval($emp['other_deductions']);

                    if (floatval($emp['basic']) > 0) $earningItems[] = ['component_id' => null, 'component_code' => 'BASIC', 'component_name' => 'Basic Salary', 'type' => 'Earning', 'amount' => floatval($emp['basic'])];
                    if (floatval($emp['hra']) > 0) $earningItems[] = ['component_id' => null, 'component_code' => 'HRA', 'component_name' => 'House Rent Allowance (HRA)', 'type' => 'Earning', 'amount' => floatval($emp['hra'])];
                    if (floatval($emp['da']) > 0) $earningItems[] = ['component_id' => null, 'component_code' => 'DA', 'component_name' => 'Dearness Allowance (DA)', 'type' => 'Earning', 'amount' => floatval($emp['da'])];
                    if (floatval($emp['special_allowance']) > 0) $earningItems[] = ['component_id' => null, 'component_code' => 'SPECIAL', 'component_name' => 'Special Allowance', 'type' => 'Earning', 'amount' => floatval($emp['special_allowance'])];

                    if (floatval($emp['pf_deduction']) > 0) $deductionItems[] = ['component_id' => null, 'component_code' => 'PF', 'component_name' => 'Provident Fund (PF)', 'type' => 'Deduction', 'amount' => floatval($emp['pf_deduction'])];
                    if (floatval($emp['esi_deduction']) > 0) $deductionItems[] = ['component_id' => null, 'component_code' => 'ESI', 'component_name' => 'ESI Contribution', 'type' => 'Deduction', 'amount' => floatval($emp['esi_deduction'])];
                    if (floatval($emp['tax_deduction']) > 0) $deductionItems[] = ['component_id' => null, 'component_code' => 'TDS', 'component_name' => 'Income Tax (TDS)', 'type' => 'Deduction', 'amount' => floatval($emp['tax_deduction'])];
                    if (floatval($emp['other_deductions']) > 0) $deductionItems[] = ['component_id' => null, 'component_code' => 'OTHER', 'component_name' => 'Other Deductions', 'type' => 'Deduction', 'amount' => floatval($emp['other_deductions'])];
                }

                // Compute Loss of Pay (LOP) & Proration deduction from absent/unpaid/non-active days
                $lopDeduction = 0.0;
                if ($lopDays > 0 && $totalDays > 0 && $baseGross > 0) {
                    $lopDeduction = ($paidDays <= 0)
                        ? round($baseGross, 2)
                        : round(($baseGross * $lopDays) / $totalDays, 2);
                }

                // Derive Basic & DA for PF wages
                $baseBasic = 0.0;
                $baseDa = 0.0;
                foreach ($earningItems as $ei) {
                    $ec = strtoupper(trim((string)($ei['component_code'] ?? '')));
                    if ($ec === 'BASIC') $baseBasic += floatval($ei['amount'] ?? 0);
                    elseif ($ec === 'DA') $baseDa += floatval($ei['amount'] ?? 0);
                }
                if ($baseBasic <= 0 && floatval($emp['basic'] ?? 0) > 0) $baseBasic = floatval($emp['basic']);
                if ($baseDa <= 0 && floatval($emp['da'] ?? 0) > 0) $baseDa = floatval($emp['da']);

                $ratio = ($totalDays > 0 && $paidDays > 0) ? min(1.0, $paidDays / $totalDays) : 0.0;
                $earnedBasic = round($baseBasic * $ratio, 2);
                $earnedDa = round($baseDa * $ratio, 2);
                $earnedGross = round(max(0.0, $baseGross - $lopDeduction), 2);

                $empDecl = getEmployeeTaxDeclaration($pdo, $tenant_id, $emp['employee_id'], $statFy);
                $statCalc = calculateMonthlyStatutoryForEmployee($statSettings, $empDecl, [
                    'base_basic' => $baseBasic,
                    'base_da' => $baseDa,
                    'base_gross' => $baseGross,
                    'earned_basic' => $earnedBasic,
                    'earned_da' => $earnedDa,
                    'earned_gross' => $earnedGross,
                    'ot_pay' => $otPay,
                    'month' => $month,
                    'paid_days' => $paidDays,
                ]);

                $loanPlan = getScheduledLoanEmiPlan(
                    $pdo,
                    $tenant_id,
                    $emp['employee_id'],
                    $month,
                    $year,
                    $existing['id'] ?? null
                );
                $loanDeduction = $paidDays > 0 ? floatval($loanPlan['total_emi']) : 0.0;

                if ($paidDays <= 0) {
                    // Zero out fixed statutory & loan deductions if employee had 0 payable days this month
                    $deductionItems = [];
                    $deductions = $lopDeduction;
                } else {
                    // Strip static structure statutory heads so live Compliance Engine values never double-count
                    $filteredDeductions = [];
                    $nonStatutorySum = 0.0;
                    foreach ($deductionItems as $di) {
                        $dc = strtoupper(trim((string)($di['component_code'] ?? '')));
                        if (in_array($dc, ['PF', 'EPF', 'ESI', 'ESIC', 'PT', 'TDS', 'TAX'], true)) {
                            continue;
                        }
                        $nonStatutorySum += floatval($di['amount'] ?? 0);
                        $filteredDeductions[] = $di;
                    }
                    $deductionItems = $filteredDeductions;

                    if ($statCalc['pf_employee'] > 0) {
                        $deductionItems[] = [
                            'component_id' => null,
                            'component_code' => 'EPF',
                            'component_name' => 'Provident Fund (EPF ' . number_format($statSettings['pf_employee_rate'], 1) . '%)',
                            'type' => 'Deduction',
                            'amount' => $statCalc['pf_employee']
                        ];
                    }
                    if ($statCalc['esi_employee'] > 0) {
                        $deductionItems[] = [
                            'component_id' => null,
                            'component_code' => 'ESI',
                            'component_name' => 'ESIC Contribution (' . number_format($statSettings['esi_employee_rate'], 2) . '%)',
                            'type' => 'Deduction',
                            'amount' => $statCalc['esi_employee']
                        ];
                    }
                    if ($statCalc['pt_tax'] > 0) {
                        $deductionItems[] = [
                            'component_id' => null,
                            'component_code' => 'PT',
                            'component_name' => 'Professional Tax (' . ($statSettings['pt_state'] ?? 'State') . ')',
                            'type' => 'Deduction',
                            'amount' => $statCalc['pt_tax']
                        ];
                    }
                    if ($statCalc['tds_tax'] > 0) {
                        $regLabel = strtoupper($statCalc['tax_regime_used'] === 'old' ? 'Old Regime' : 'New Regime');
                        $deductionItems[] = [
                            'component_id' => null,
                            'component_code' => 'TDS',
                            'component_name' => "Income Tax (TDS - {$regLabel})",
                            'type' => 'Deduction',
                            'amount' => $statCalc['tds_tax']
                        ];
                    }
                    if ($loanDeduction > 0 && !empty($loanPlan['items'])) {
                        foreach ($loanPlan['items'] as $li) {
                            $deductionItems[] = [
                                'component_id' => null,
                                'component_code' => 'LOAN',
                                'component_name' => $li['loan_type'] . ' EMI (' . $li['loan_number'] . ')',
                                'type' => 'Deduction',
                                'amount' => $li['amount']
                            ];
                        }
                    }

                    $deductions = round($nonStatutorySum + $statCalc['total_employee_statutory'] + $lopDeduction + $loanDeduction, 2);
                }

                $itemsToSave = array_merge($earningItems, $deductionItems);
                if ($lopDeduction > 0) {
                    $lopImpacted++;
                    $lopDaysFormatted = (fmod($lopDays, 1) == 0.0) ? intval($lopDays) : number_format($lopDays, 1);
                    $itemsToSave[] = [
                        'component_id' => null,
                        'component_code' => 'LOP',
                        'component_name' => "Loss of Pay / Proration ({$lopDaysFormatted} " . ($lopDays == 1.0 ? 'day' : 'days') . ")",
                        'type' => 'Deduction',
                        'amount' => $lopDeduction
                    ];
                }

                $gross = round($baseGross, 2);
                $net = max(0, round($gross + $otPay + $reimbPay - $deductions, 2));

                if ($existing) {
                    $runId = $existing['id'];
                    $update = $pdo->prepare("
                        UPDATE hrms_payroll_runs
                        SET base_gross_salary = ?, gross_salary = ?, overtime_hours = ?, overtime_pay = ?, reimbursement_pay = ?,
                            total_deductions = ?, lop_deduction = ?, loan_deduction = ?, net_salary = ?,
                            total_days = ?, paid_days = ?, present_days = ?, paid_leave_days = ?, holiday_days = ?, lop_days = ?,
                            pf_employee = ?, pf_employer = ?, esi_employee = ?, esi_employer = ?, pt_tax = ?, tds_tax = ?, tax_regime_used = ?,
                            status = 'Processed'
                        WHERE id = ?
                    ");
                    $update->execute([
                        $gross, $gross, $otHours, $otPay, $reimbPay,
                        $deductions, $lopDeduction, $loanDeduction, $net,
                        $totalDays, $paidDays, $presentDays, $paidLeaveDays, $holidayDays, $lopDays,
                        $statCalc['pf_employee'], $statCalc['pf_employer'], $statCalc['esi_employee'], $statCalc['esi_employer'],
                        $statCalc['pt_tax'], $statCalc['tds_tax'], $statCalc['tax_regime_used'],
                        $runId
                    ]);
                } else {
                    $insert = $pdo->prepare("
                        INSERT INTO hrms_payroll_runs (
                            employee_id, month, year, base_gross_salary, gross_salary, overtime_hours, overtime_pay, reimbursement_pay,
                            total_deductions, lop_deduction, loan_deduction, net_salary,
                            total_days, paid_days, present_days, paid_leave_days, holiday_days, lop_days,
                            pf_employee, pf_employer, esi_employee, esi_employer, pt_tax, tds_tax, tax_regime_used,
                            status, tenant_id
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Processed', ?)
                    ");
                    $insert->execute([
                        $emp['employee_id'], $month, $year, $gross, $gross, $otHours, $otPay, $reimbPay,
                        $deductions, $lopDeduction, $loanDeduction, $net,
                        $totalDays, $paidDays, $presentDays, $paidLeaveDays, $holidayDays, $lopDays,
                        $statCalc['pf_employee'], $statCalc['pf_employer'], $statCalc['esi_employee'], $statCalc['esi_employer'],
                        $statCalc['pt_tax'], $statCalc['tds_tax'], $statCalc['tax_regime_used'],
                        $tenant_id
                    ]);
                    $runId = $pdo->lastInsertId();
                }

                if ($runId) {
                    // Update Overtime Records
                    if ($otPay > 0) {
                        $linkOT->execute([$runId, $emp['employee_id'], $tenant_id, $month, $year]);
                        $itemsToSave[] = [
                            'component_id' => null,
                            'component_code' => 'OVERTIME',
                            'component_name' => 'Overtime Pay (' . number_format($otHours, 1) . ' hrs)',
                            'type' => 'Earning',
                            'amount' => $otPay
                        ];
                    }

                    // Link Approved Expense & Travel Reimbursements
                    if ($reimbPay > 0) {
                        $linkExpenses->execute([$runId, $emp['employee_id'], $tenant_id, $monthStart, $monthEnd]);
                        $itemsToSave[] = [
                            'component_id' => null,
                            'component_code' => 'REIMBURSEMENT',
                            'component_name' => 'Expense & Travel Reimbursements (' . $reimbCount . ')',
                            'type' => 'Earning',
                            'amount' => $reimbPay
                        ];
                    }

                    // Apply active Loan / Salary Advance EMIs cleanly
                    if ($loanDeduction > 0 && !empty($loanPlan['items'])) {
                        applyLoanRepaymentsForPayrollRun($pdo, $tenant_id, $emp['employee_id'], $runId, $month, $year, $loanPlan);
                    }

                    // Store itemized run items
                    $delRunItems->execute([$runId, $tenant_id]);
                    foreach ($itemsToSave as $sv) {
                        $insRunItem->execute([
                            $runId,
                            $sv['component_id'],
                            $sv['component_code'],
                            $sv['component_name'],
                            $sv['type'],
                            $sv['amount'],
                            $tenant_id
                        ]);
                    }
                }

                $processed++;
            }

            $msg = "Payroll processed for {$processed} employee(s).";
            if ($lopImpacted > 0) {
                $msg .= " LOP/proration applied to {$lopImpacted}.";
            }
            if ($skippedPaid > 0) {
                $msg .= " {$skippedPaid} already-paid record(s) preserved unchanged.";
            }
            echo json_encode([
                "success" => true,
                "processed" => $processed,
                "lop_impacted" => $lopImpacted,
                "skipped_paid" => $skippedPaid,
                "skipped_not_joined" => $skippedNotJoined,
                "message" => $msg
            ]);
        }
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to modify payroll data."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;
        $status = $input['status'] ?? 'Paid';
        $paid_on = $input['paid_on'] ?? date('Y-m-d');
        
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Payroll ID is required."]);
            exit;
        }

        $chkRun = $pdo->prepare("SELECT month, year FROM hrms_payroll_runs WHERE id = ? AND tenant_id = ? LIMIT 1");
        $chkRun->execute([$id, $tenant_id]);
        $runPeriod = $chkRun->fetch(PDO::FETCH_ASSOC);
        if (!$runPeriod) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Payroll record not found."]);
            exit;
        }
        if (isPayrollPeriodLocked($pdo, $tenant_id, $runPeriod['month'], $runPeriod['year'])) {
            http_response_code(423);
            echo json_encode([
                "success" => false,
                "code" => "PAYROLL_LOCKED",
                "error" => "Payroll for {$runPeriod['month']}/{$runPeriod['year']} is locked. Unlock the period to modify status."
            ]);
            exit;
        }
        
        $stmt = $pdo->prepare("UPDATE hrms_payroll_runs SET status = ?, paid_on = ? WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$status, $paid_on, $id, $tenant_id]);
        
        echo json_encode(["success" => true, "message" => "Payroll status updated to $status."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
