<?php
// Strict Multi-Module HRMS Bulk Operations Engine (Dry-Run Validation + Atomic Commit)

require_once __DIR__ . '/../../core/validation.php';
require_once __DIR__ . '/../../core/sync_helper.php';
require_once __DIR__ . '/offices_helper.php';
require_once __DIR__ . '/shifts_helper.php';
require_once __DIR__ . '/overtime_helper.php';
require_once __DIR__ . '/payroll_lock_helper.php';
require_once __DIR__ . '/expenses_helper.php';
require_once __DIR__ . '/work_updates_helper.php';

if (!function_exists('bulkNormalizeDate')) {
    function bulkNormalizeDate($raw) {
        $v = trim((string)($raw ?? ''));
        if ($v === '') return null;

        // Numeric Excel serial date (days since 1899-12-30)
        if (is_numeric($v) && floatval($v) > 25000 && floatval($v) < 80000) {
            $unix = (intval(floor(floatval($v))) - 25569) * 86400;
            return gmdate('Y-m-d', $unix);
        }

        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) {
            return checkdate(intval($m[2]), intval($m[3]), intval($m[1])) ? $v : null;
        }
        if (preg_match('/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/', $v, $m)) {
            $d = intval($m[1]);
            $mo = intval($m[2]);
            $y = intval($m[3]);
            return checkdate($mo, $d, $y) ? sprintf('%04d-%02d-%02d', $y, $mo, $d) : null;
        }
        $ts = strtotime($v);
        return ($ts !== false && $ts > 0) ? date('Y-m-d', $ts) : null;
    }
}

if (!function_exists('bulkNormalizeTime')) {
    function bulkNormalizeTime($raw) {
        $v = trim((string)($raw ?? ''));
        if ($v === '' || $v === '--:--' || $v === '--:-- --') return null;

        // Excel fractional day time (0 <= v < 1)
        if (is_numeric($v) && floatval($v) >= 0 && floatval($v) < 1) {
            $secs = intval(round(floatval($v) * 86400));
            $h = intdiv($secs, 3600) % 24;
            $m = intdiv($secs % 3600, 60);
            $s = $secs % 60;
            return sprintf('%02d:%02d:%02d', $h, $m, $s);
        }

        if (preg_match('/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/', $v, $m)) {
            $h = intval($m[1]);
            $min = intval($m[2]);
            $sec = intval($m[3] ?? 0);
            if ($h >= 0 && $h <= 23 && $min >= 0 && $min <= 59 && $sec >= 0 && $sec <= 59) {
                return sprintf('%02d:%02d:%02d', $h, $min, $sec);
            }
            return null;
        }

        $ts = strtotime("1970-01-01 {$v}");
        return ($ts !== false) ? date('H:i:s', $ts) : null;
    }
}

if (!function_exists('bulkNormalizeDateTime')) {
    function bulkNormalizeDateTime($raw, $defaultTime = '18:00:00') {
        $v = trim((string)($raw ?? ''));
        if ($v === '') return null;
        if (is_numeric($v) && floatval($v) > 25000 && floatval($v) < 80000) {
            $unix = intval(round((floatval($v) - 25569) * 86400));
            return gmdate('Y-m-d H:i:s', $unix);
        }
        $dOnly = bulkNormalizeDate($v);
        if ($dOnly !== null && strlen($v) <= 10) {
            return "{$dOnly} {$defaultTime}";
        }
        $ts = strtotime($v);
        return ($ts !== false && $ts > 0) ? date('Y-m-d H:i:s', $ts) : null;
    }
}

if (!function_exists('bulkResolveEmployee')) {
    function bulkResolveEmployee($pdo, $tenant_id, $identifier) {
        $key = trim((string)$identifier);
        if ($key === '') return null;
        $stmt = $pdo->prepare("
            SELECT e.id, e.emp_code, e.first_name, e.last_name, e.email, e.user_id,
                   e.status, e.employment_type, e.department_id, e.biometric_id
            FROM hrms_employees e
            WHERE e.tenant_id = ?
              AND (LOWER(TRIM(e.emp_code)) = LOWER(?)
                   OR LOWER(TRIM(COALESCE(e.email, ''))) = LOWER(?)
                   OR LOWER(TRIM(COALESCE(e.biometric_id, ''))) = LOWER(?))
            LIMIT 1
        ");
        $stmt->execute([$tenant_id, $key, $key, $key]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }
}

if (!function_exists('getHrmsBulkCatalog')) {
    function getHrmsBulkCatalog($pdo, $tenant_id) {
        $tid = max(1, intval($tenant_id));
        ensureHrmsShiftsSchema($pdo);
        ensureHrmsOfficesAndGeofenceSchema($pdo);
        ensureOvertimePolicySchema($pdo);

        $shifts = [];
        try {
            $st = $pdo->prepare("SELECT id, name, code, start_time, end_time, weekly_offs FROM hrms_shifts WHERE tenant_id = ? AND is_active = 1 ORDER BY name ASC");
            $st->execute([$tid]);
            $shifts = $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (\Throwable $e) {}

        $offices = [];
        try {
            $st = $pdo->prepare("SELECT id, name, code FROM hrms_offices WHERE tenant_id = ? AND is_active = 1 ORDER BY name ASC");
            $st->execute([$tid]);
            $offices = $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (\Throwable $e) {}

        $leaveTypes = [];
        try {
            $st = $pdo->prepare("SELECT id, name, default_days, is_paid FROM hrms_leave_types WHERE tenant_id = ? ORDER BY name ASC");
            $st->execute([$tid]);
            $leaveTypes = $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (\Throwable $e) {}

        $sampleEmpCode = 'EMP001';
        try {
            $st = $pdo->prepare("SELECT emp_code FROM hrms_employees WHERE tenant_id = ? AND COALESCE(status, 'Active') = 'Active' ORDER BY id ASC LIMIT 1");
            $st->execute([$tid]);
            $foundCode = $st->fetchColumn();
            if ($foundCode) $sampleEmpCode = (string)$foundCode;
        } catch (\Throwable $e) {}

        $sampleShift = !empty($shifts[0]) ? ($shifts[0]['code'] ?: $shifts[0]['name']) : 'General Shift';
        $sampleLeave = !empty($leaveTypes[0]) ? $leaveTypes[0]['name'] : 'Casual Leave';
        $sampleOffice = !empty($offices[0]) ? $offices[0]['name'] : '';
        $today = date('Y-m-d');

        $operations = [
            [
                'key' => 'employees',
                'title' => 'Bulk Employee Onboarding',
                'module' => 'Employees',
                'description' => 'Onboard employees with strict email, IFSC/PAN, office, manager, employment type & optional login creation.',
                'strict_rules' => [
                    'Required: first_name, last_name, valid unique email',
                    'Strict formats: YYYY-MM-DD dates, IFSC (e.g. HDFC0000123), PAN (e.g. ABCDE1234F)',
                    'employment_type must be Full-time, Part-time, Contract, or Intern; status Active or On Probation',
                    'Validates office_name & reporting_manager if provided',
                ],
                'columns' => [
                    'first_name', 'last_name', 'email', 'phone', 'gender', 'dob', 'blood_group',
                    'date_of_joining', 'employment_type', 'status', 'department', 'designation',
                    'office_name', 'reporting_manager', 'address', 'bank_name', 'account_number',
                    'ifsc_code', 'pan_number', 'create_login', 'role'
                ],
                'sample_row' => [
                    'Aarav', 'Patel', 'aarav.patel@company.com', '+919876543210', 'Male', '1996-05-14', 'O+',
                    $today, 'Full-time', 'Active', 'Engineering', 'Software Engineer',
                    $sampleOffice, '', '123 Tech Park, Mumbai', 'HDFC Bank', '50100200300400',
                    'HDFC0000123', 'ABCDE1234F', 'yes', 'Employee'
                ],
            ],
            [
                'key' => 'rosters',
                'title' => 'Bulk Assign Shift Roster',
                'module' => 'Shifts & Rosters',
                'description' => 'Assign shifts (morning, evening, night) & weekday-specific rules to multiple employees via Excel.',
                'strict_rules' => [
                    'Employee must exist (matched by emp_code or email) and be Active / On Probation',
                    'Shift must match an active shift code or name configured in Shift Rosters',
                    'effective_to (if set) must be >= effective_from',
                    'day_of_week blank = All Days, or valid tokens: Mon,Tue,Wed,Thu,Fri,Sat,Sun',
                ],
                'columns' => ['emp_code_or_email', 'shift_code_or_name', 'effective_from', 'effective_to', 'day_of_week', 'notes'],
                'sample_row' => [$sampleEmpCode, $sampleShift, $today, '', 'Mon,Tue,Wed,Thu,Fri', 'Weekday shift schedule'],
            ],
            [
                'key' => 'attendance',
                'title' => 'Bulk Attendance & Punch Logs',
                'module' => 'Attendance',
                'description' => 'Import daily attendance with clock-in/clock-out times, work mode, and payroll-lock protection.',
                'strict_rules' => [
                    'Allowed status: Present, Late, Half Day, Absent, On Leave, Holiday, Week Off',
                    'Present, Late & Half Day strictly require clock_in time (HH:MM)',
                    'Blocks future dates and dates belonging to a Locked payroll month',
                    'Detects duplicate employee + date rows within the same sheet',
                ],
                'columns' => ['emp_code_or_email', 'date', 'status', 'clock_in', 'clock_out', 'work_mode', 'remarks'],
                'sample_row' => [$sampleEmpCode, $today, 'Present', '09:30', '18:35', 'office', 'Biometric/Excel batch sync'],
            ],
            [
                'key' => 'overtime',
                'title' => 'Bulk Overtime (OT) Entry',
                'module' => 'Overtime',
                'description' => 'Batch upload OT hours with automatic Probation, Vendor/Contractor & daily/monthly cap enforcement.',
                'strict_rules' => [
                    'Enforces Overtime Policy: Probation & Vendor/Contractor staff are strictly rejected',
                    'Blocks disallowed employment types, exempt roles, and tenure below minimum',
                    'Checks max daily OT cap and cumulative monthly OT cap across batch + database',
                    'Requires reason & prevents overwriting already Paid OT records',
                ],
                'columns' => ['emp_code_or_email', 'date', 'overtime_hours', 'clock_in', 'clock_out', 'reason', 'status'],
                'sample_row' => [$sampleEmpCode, $today, '2.5', '18:30', '21:00', 'Release deployment support', 'Pending'],
            ],
            [
                'key' => 'work_updates',
                'title' => 'Bulk Work Updates Log',
                'module' => 'Work Updates',
                'description' => 'Backfill or import periodic work updates for active employees with linked user accounts.',
                'strict_rules' => [
                    'Employee must exist and have a linked ERP user account',
                    'submitted_at (YYYY-MM-DD HH:MM) cannot be in the future',
                    'note_text must be at least 3 characters long',
                ],
                'columns' => ['emp_code_or_email', 'submitted_at', 'note_text', 'address', 'is_late'],
                'sample_row' => [$sampleEmpCode, "{$today} 13:30", 'Completed client onboarding call and sprint review', 'Mumbai Office', 'no'],
            ],
            [
                'key' => 'leaves',
                'title' => 'Bulk Leave Balance Adjustments',
                'module' => 'Leaves',
                'description' => 'Set, add, or deduct annual leave quotas across employees by leave type and year.',
                'strict_rules' => [
                    'leave_type must match a configured Leave Type in HRMS Leaves',
                    'mode must be set, add, or deduct; days must be >= 0',
                    'Cannot deduct below 0 remaining days; duplicate (employee, type, year) blocked',
                ],
                'columns' => ['emp_code_or_email', 'leave_type', 'year', 'mode', 'days'],
                'sample_row' => [$sampleEmpCode, $sampleLeave, date('Y'), 'add', '2'],
            ],
            [
                'key' => 'salaries',
                'title' => 'Bulk Salary Structures & Revisions',
                'module' => 'Payroll & Salaries',
                'description' => 'Set or revise monthly salary packages in bulk while automatically recording Salary Revision History.',
                'strict_rules' => [
                    'Employee must be Active or On Probation; basic salary must be > 0',
                    'Total deductions cannot exceed monthly gross salary (net_salary >= 0)',
                    'Blocked if current billing month payroll is Locked; logs revision audit trail',
                ],
                'columns' => [
                    'emp_code_or_email', 'basic', 'hra', 'da', 'special_allowance',
                    'pf_deduction', 'esi_deduction', 'tax_deduction', 'other_deductions', 'revision_reason'
                ],
                'sample_row' => [$sampleEmpCode, '25000', '10000', '0', '5000', '1800', '0', '500', '0', 'Annual increment FY'],
            ],
            [
                'key' => 'expenses',
                'title' => 'Bulk Expense & Travel Claims',
                'module' => 'Expenses & Travel',
                'description' => 'Import travel/expense claims with positive amount checks, future-date guard, and claim ID generation.',
                'strict_rules' => [
                    'claim_type: Expense, Travel, or Mileage; amount must be > 0',
                    'expense_date cannot be in the future; title & category are required',
                    'status must be Pending or Approved',
                ],
                'columns' => ['emp_code_or_email', 'expense_date', 'claim_type', 'category', 'title', 'amount', 'merchant', 'description', 'status'],
                'sample_row' => [$sampleEmpCode, $today, 'Travel', 'Fuel', 'Client site travel Mumbai', '1250', 'HP Petrol Pump', 'Site visit fuel receipt', 'Pending'],
            ],
            [
                'key' => 'holidays',
                'title' => 'Bulk Holiday Calendar Import',
                'module' => 'Holidays',
                'description' => 'Upload the annual holiday calendar in one sheet with duplicate-date prevention.',
                'strict_rules' => [
                    'Required: holiday name and valid YYYY-MM-DD date',
                    'Blocks duplicate dates inside the sheet or already saved in hrms_holidays',
                ],
                'columns' => ['name', 'date'],
                'sample_row' => ['Republic Day', date('Y') . '-01-26'],
            ],
            [
                'key' => 'assets',
                'title' => 'Bulk IT & Equipment Assets',
                'module' => 'Assets',
                'description' => 'Register laptops, phones, and equipment and optionally assign them directly to employees.',
                'strict_rules' => [
                    'Required: category and brand_model; duplicate asset_code blocked',
                    'assigned_to_emp_code_or_email (if given) must resolve to an active employee',
                    'asset_condition must be New, Good, Fair, or Damaged',
                ],
                'columns' => [
                    'asset_code', 'category', 'brand_model', 'serial_number',
                    'purchase_date', 'purchase_cost', 'location', 'asset_condition', 'assigned_to_emp_code_or_email'
                ],
                'sample_row' => ['LAP-0101', 'Laptop', 'Lenovo ThinkPad E14 Gen 5', 'SN-99887766', $today, '68000', 'Head Office', 'New', $sampleEmpCode],
            ],
        ];

        return [
            'operations' => $operations,
            'references' => [
                'shifts' => $shifts,
                'offices' => $offices,
                'leave_types' => $leaveTypes,
                'employment_types' => ['Full-time', 'Part-time', 'Contract', 'Intern'],
                'attendance_statuses' => ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Week Off'],
                'weekdays' => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            ],
        ];
    }
}

if (!function_exists('processHrmsBulkOperation')) {
    /**
     * Strictly validates (mode='validate') and optionally commits (mode='commit') any HRMS bulk operation.
     */
    function processHrmsBulkOperation($pdo, $tenant_id, $operation, $rows, $options = [], $mode = 'validate') {
        $tid = max(1, intval($tenant_id));
        $op = strtolower(trim((string)$operation));
        $strictAtomic = !array_key_exists('strict_atomic', $options) || !empty($options['strict_atomic']);
        $isCommit = ($mode === 'commit');

        if (!is_array($rows) || empty($rows)) {
            return ["success" => false, "status_code" => 400, "error" => "No rows provided in upload."];
        }
        if (count($rows) > 1000) {
            return ["success" => false, "status_code" => 400, "error" => "Maximum 1,000 rows per batch allowed."];
        }

        ensureUserEmployeeSyncSchema($pdo);
        ensureHrmsOfficesAndGeofenceSchema($pdo);
        ensureHrmsShiftsSchema($pdo);
        ensureOvertimePolicySchema($pdo);
        ensureHrmsRevisionAndLockSchema($pdo);
        ensureHrmsExpensesSchema($pdo);
        ensureWorkUpdatesSchema($pdo);

        $todayStr = date('Y-m-d');
        $tomorrowStr = date('Y-m-d', strtotime('+1 day'));
        $nowStr = date('Y-m-d H:i:s');
        $caller = is_array($options['caller'] ?? null) ? $options['caller'] : [];
        $callerUid = intval($caller['user_id'] ?? 0) ?: null;
        $callerName = trim((string)($caller['email'] ?? 'Admin'));

        $empCache = [];
        $getEmp = function ($identifier) use ($pdo, $tid, &$empCache) {
            $k = strtolower(trim((string)$identifier));
            if ($k === '') return null;
            if (!array_key_exists($k, $empCache)) {
                $empCache[$k] = bulkResolveEmployee($pdo, $tid, $identifier);
            }
            return $empCache[$k];
        };

        // Preload tenant reference caches
        $shiftByKey = [];
        foreach ($pdo->query("SELECT * FROM hrms_shifts WHERE tenant_id = {$tid} AND is_active = 1")->fetchAll(PDO::FETCH_ASSOC) as $sh) {
            if (!empty($sh['code'])) $shiftByKey[strtolower(trim($sh['code']))] = $sh;
            $shiftByKey[strtolower(trim($sh['name']))] = $sh;
        }

        $officeByName = [];
        foreach ($pdo->query("SELECT id, name, code FROM hrms_offices WHERE tenant_id = {$tid} AND is_active = 1")->fetchAll(PDO::FETCH_ASSOC) as $of) {
            $officeByName[strtolower(trim($of['name']))] = intval($of['id']);
            if (!empty($of['code'])) $officeByName[strtolower(trim($of['code']))] = intval($of['id']);
        }

        $leaveTypeByName = [];
        foreach ($pdo->query("SELECT id, name, default_days FROM hrms_leave_types WHERE tenant_id = {$tid}")->fetchAll(PDO::FETCH_ASSOC) as $lt) {
            $leaveTypeByName[strtolower(trim($lt['name']))] = $lt;
        }

        $otPolicy = getOvertimePolicy($pdo, $tid);
        $attSettings = getTenantAttendanceSettingsRow($pdo, $tid);

        $validatedRows = [];
        $validCount = 0;
        $errorCount = 0;

        // Batch duplicate trackers
        $seen = [];
        $batchOtHours = [];
        $lockCache = [];
        $isLockedPeriod = function ($m, $y) use ($pdo, $tid, &$lockCache) {
            $k = "{$y}-{$m}";
            if (!array_key_exists($k, $lockCache)) {
                $lockCache[$k] = isPayrollPeriodLocked($pdo, $tid, $m, $y);
            }
            return $lockCache[$k];
        };

        // ---------------- STRICT VALIDATION PHASE ----------------
        foreach ($rows as $idx => $raw) {
            $rowNum = isset($raw['_rowNum']) ? intval($raw['_rowNum']) : ($idx + 2);
            $r = is_array($raw) ? $raw : [];
            $errs = [];
            $warns = [];
            $norm = [];
            $summary = '';

            if ($op === 'employees') {
                $first = trim((string)($r['first_name'] ?? ''));
                $last = trim((string)($r['last_name'] ?? ''));
                $email = trim((string)($r['email'] ?? ''));
                $phone = trim((string)($r['phone'] ?? ''));
                $gender = trim((string)($r['gender'] ?? 'Other')) ?: 'Other';
                $dob = !empty($r['dob']) ? bulkNormalizeDate($r['dob']) : null;
                $doj = !empty($r['date_of_joining']) ? bulkNormalizeDate($r['date_of_joining']) : $todayStr;
                $empType = trim((string)($r['employment_type'] ?? 'Full-time')) ?: 'Full-time';
                $empStatus = trim((string)($r['status'] ?? 'Active')) ?: 'Active';
                $dept = trim((string)($r['department'] ?? ''));
                $desg = trim((string)($r['designation'] ?? ''));
                $officeName = trim((string)($r['office_name'] ?? ''));
                $mgrRaw = trim((string)($r['reporting_manager'] ?? ''));
                $ifsc = strtoupper(trim((string)($r['ifsc_code'] ?? '')));
                $pan = strtoupper(trim((string)($r['pan_number'] ?? '')));

                if ($first === '' || $last === '') $errs[] = 'first_name and last_name are required.';
                if ($email === '' || !isValidEmail($email)) {
                    $errs[] = 'Valid email is required.';
                } else {
                    $ek = strtolower($email);
                    if (isset($seen['email'][$ek])) {
                        $errs[] = "Duplicate email '{$email}' in upload.";
                    } else {
                        $seen['email'][$ek] = true;
                        $chk = $pdo->prepare("SELECT emp_code FROM hrms_employees WHERE LOWER(TRIM(email)) = LOWER(?) AND tenant_id = ? LIMIT 1");
                        $chk->execute([$email, $tid]);
                        if ($exCode = $chk->fetchColumn()) {
                            $errs[] = "Email '{$email}' already exists ({$exCode}).";
                        }
                    }
                }
                if ($phone !== '' && !preg_match('/^[+0-9\s\-()]{7,18}$/', $phone)) $errs[] = 'Invalid phone number format.';
                if (!empty($r['dob']) && $dob === null) $errs[] = 'Invalid dob (expected YYYY-MM-DD).';
                if (!empty($r['date_of_joining']) && $doj === null) $errs[] = 'Invalid date_of_joining (expected YYYY-MM-DD).';
                if (!in_array($empType, ['Full-time', 'Part-time', 'Contract', 'Intern'], true)) $errs[] = "Invalid employment_type '{$empType}'.";
                if (!in_array($empStatus, ['Active', 'On Probation'], true)) $errs[] = "Invalid status '{$empStatus}' (use Active or On Probation).";
                if (!in_array($gender, ['Male', 'Female', 'Other'], true)) $errs[] = "Invalid gender '{$gender}'.";
                if ($ifsc !== '' && !preg_match('/^[A-Z]{4}0[A-Z0-9]{6}$/', $ifsc)) $errs[] = "Invalid IFSC format '{$ifsc}'.";
                if ($pan !== '' && !preg_match('/^[A-Z]{5}[0-9]{4}[A-Z]$/', $pan)) $errs[] = "Invalid PAN format '{$pan}'.";

                $officeId = null;
                if ($officeName !== '') {
                    if (isset($officeByName[strtolower($officeName)])) {
                        $officeId = $officeByName[strtolower($officeName)];
                    } else {
                        $errs[] = "Unknown office '{$officeName}'.";
                    }
                }

                $mgrId = null;
                if ($mgrRaw !== '') {
                    $mgr = $getEmp($mgrRaw);
                    if ($mgr) $mgrId = intval($mgr['id']);
                    else $errs[] = "Reporting manager '{$mgrRaw}' not found.";
                }

                $norm = [
                    'first_name' => $first,
                    'last_name' => $last,
                    'email' => $email,
                    'phone' => $phone ?: null,
                    'gender' => $gender,
                    'dob' => $dob,
                    'blood_group' => trim((string)($r['blood_group'] ?? '')) ?: null,
                    'date_of_joining' => $doj ?: $todayStr,
                    'employment_type' => $empType,
                    'status' => $empStatus,
                    'department' => $dept,
                    'designation' => $desg,
                    'office_id' => $officeId,
                    'reporting_manager_id' => $mgrId,
                    'address' => trim((string)($r['address'] ?? '')) ?: null,
                    'bank_name' => trim((string)($r['bank_name'] ?? '')),
                    'account_number' => trim((string)($r['account_number'] ?? '')),
                    'ifsc_code' => $ifsc,
                    'pan_number' => $pan,
                    'create_login' => $r['create_login'] ?? null,
                    'role' => $r['role'] ?? null,
                ];
                $summary = "{$first} {$last} ({$email}) · {$empType} / {$empStatus}";

            } elseif ($op === 'rosters') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $shiftKey = trim((string)($r['shift_code_or_name'] ?? $r['shift'] ?? ''));
                $effFrom = bulkNormalizeDate($r['effective_from'] ?? '');
                $effTo = !empty($r['effective_to']) ? bulkNormalizeDate($r['effective_to']) : null;
                $dowRaw = trim((string)($r['day_of_week'] ?? ''));
                $notes = trim((string)($r['notes'] ?? '')) ?: null;

                $emp = $getEmp($empKey);
                if (!$emp) {
                    $errs[] = "Employee '{$empKey}' not found.";
                } elseif (in_array($emp['status'], ['Resigned', 'Terminated'], true)) {
                    $errs[] = "Employee {$emp['emp_code']} is {$emp['status']}.";
                }

                $sh = $shiftKey !== '' ? ($shiftByKey[strtolower($shiftKey)] ?? null) : null;
                if (!$sh) $errs[] = "Active shift '{$shiftKey}' not found.";
                if (!$effFrom) $errs[] = 'Valid effective_from date (YYYY-MM-DD) is required.';
                if (!empty($r['effective_to']) && !$effTo) $errs[] = 'Invalid effective_to date (YYYY-MM-DD).';
                if ($effFrom && $effTo && $effTo < $effFrom) $errs[] = 'effective_to must be on or after effective_from.';

                $daysList = [];
                if ($dowRaw !== '') {
                    $validDow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                    foreach (array_filter(array_map('trim', explode(',', $dowRaw))) as $dToken) {
                        $dNorm = ucfirst(strtolower(substr($dToken, 0, 3)));
                        if (!in_array($dNorm, $validDow, true)) {
                            $errs[] = "Invalid weekday '{$dToken}' (use Mon..Sun).";
                        } else {
                            $daysList[] = $dNorm;
                        }
                    }
                    $daysList = array_values(array_unique($daysList));
                } else {
                    $daysList = [null];
                }

                if ($emp && $effFrom) {
                    foreach ($daysList as $dItem) {
                        $dk = $emp['id'] . '|' . $effFrom . '|' . ($dItem ?? 'ALL');
                        if (isset($seen['roster'][$dk])) {
                            $errs[] = "Duplicate roster rule for {$emp['emp_code']} on {$effFrom} (" . ($dItem ?? 'All Days') . ").";
                        }
                        $seen['roster'][$dk] = true;
                    }
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'emp_code' => $emp['emp_code'] ?? $empKey,
                    'shift_id' => $sh ? intval($sh['id']) : 0,
                    'shift_name' => $sh['name'] ?? $shiftKey,
                    'effective_from' => $effFrom,
                    'effective_to' => $effTo,
                    'days' => $daysList,
                    'notes' => $notes,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " → " . ($sh['name'] ?? $shiftKey) . " (" . ($dowRaw ?: 'All Days') . " from {$effFrom})";

            } elseif ($op === 'attendance') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $attDate = bulkNormalizeDate($r['date'] ?? '');
                $attStatus = trim((string)($r['status'] ?? ''));
                $clockIn = bulkNormalizeTime($r['clock_in'] ?? '');
                $clockOut = bulkNormalizeTime($r['clock_out'] ?? '');
                $workMode = strtolower(trim((string)($r['work_mode'] ?? 'office'))) ?: 'office';
                $remarks = trim((string)($r['remarks'] ?? ''));

                $emp = $getEmp($empKey);
                if (!$emp) {
                    $errs[] = "Employee '{$empKey}' not found.";
                } elseif (in_array($emp['status'], ['Resigned', 'Terminated'], true)) {
                    $errs[] = "Employee {$emp['emp_code']} is {$emp['status']}.";
                }
                if (!$attDate) {
                    $errs[] = 'Valid attendance date (YYYY-MM-DD) is required.';
                } else {
                    if ($attDate > $tomorrowStr) $errs[] = "Attendance date {$attDate} cannot be in the future.";
                    $m = intval(date('n', strtotime($attDate)));
                    $y = intval(date('Y', strtotime($attDate)));
                    if ($isLockedPeriod($m, $y)) $errs[] = "Payroll period {$m}/{$y} is Locked.";
                }

                $allowedSt = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Week Off'];
                if (!in_array($attStatus, $allowedSt, true)) {
                    $errs[] = "Invalid status '{$attStatus}'.";
                }
                if (!empty($r['clock_in']) && $clockIn === null) $errs[] = 'Invalid clock_in format (use HH:MM).';
                if (!empty($r['clock_out']) && $clockOut === null) $errs[] = 'Invalid clock_out format (use HH:MM).';
                if (in_array($attStatus, ['Present', 'Late', 'Half Day'], true) && $clockIn === null) {
                    $errs[] = "clock_in is required when status is '{$attStatus}'.";
                }
                if (!in_array($workMode, ['office', 'wfh'], true)) {
                    $errs[] = "Invalid work_mode '{$workMode}' (use office or wfh).";
                }
                if ($emp && $attDate) {
                    $dk = $emp['id'] . '|' . $attDate;
                    if (isset($seen['att'][$dk])) $errs[] = "Duplicate attendance row for {$emp['emp_code']} on {$attDate}.";
                    $seen['att'][$dk] = true;
                }

                $workingHours = null;
                if ($clockIn && $clockOut) {
                    $s1 = strtotime("{$attDate} {$clockIn}");
                    $s2 = strtotime("{$attDate} {$clockOut}");
                    if ($s2 <= $s1) $s2 += 86400;
                    $workingHours = round(max(0, $s2 - $s1) / 3600, 2);
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'date' => $attDate,
                    'status' => $attStatus,
                    'clock_in' => $clockIn,
                    'clock_out' => $clockOut,
                    'working_hours' => $workingHours,
                    'work_mode' => $workMode,
                    'remarks' => $remarks,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · {$attDate} · {$attStatus}" . ($clockIn ? " ({$clockIn})" : '');

            } elseif ($op === 'overtime') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $otDate = bulkNormalizeDate($r['date'] ?? '');
                $otHours = floatval($r['overtime_hours'] ?? 0);
                $clockIn = bulkNormalizeTime($r['clock_in'] ?? '');
                $clockOut = bulkNormalizeTime($r['clock_out'] ?? '');
                $reason = trim((string)($r['reason'] ?? ''));
                $otStatus = trim((string)($r['status'] ?? 'Pending')) ?: 'Pending';

                $emp = $getEmp($empKey);
                if (!$emp) {
                    $errs[] = "Employee '{$empKey}' not found.";
                }
                if (!$otDate) {
                    $errs[] = 'Valid overtime date (YYYY-MM-DD) is required.';
                } elseif ($otDate > $todayStr) {
                    $errs[] = "Overtime date {$otDate} cannot be in the future.";
                }

                if ($otHours <= 0 && $clockIn && $clockOut && $otDate) {
                    $s1 = strtotime("{$otDate} {$clockIn}");
                    $s2 = strtotime("{$otDate} {$clockOut}");
                    if ($s2 <= $s1) $s2 += 86400;
                    $otHours = round(($s2 - $s1) / 3600, 2);
                }
                if ($otHours <= 0) $errs[] = 'overtime_hours must be > 0.';
                if ($reason === '') $errs[] = 'Overtime reason is required.';
                if (!in_array($otStatus, ['Pending', 'Approved'], true)) $errs[] = "Invalid status '{$otStatus}' (use Pending or Approved).";
                if (!empty($r['clock_in']) && $clockIn === null) $errs[] = 'Invalid clock_in format (use HH:MM).';
                if (!empty($r['clock_out']) && $clockOut === null) $errs[] = 'Invalid clock_out format (use HH:MM).';

                if ($emp && $otDate) {
                    $dk = $emp['id'] . '|' . $otDate;
                    if (isset($seen['ot'][$dk])) $errs[] = "Duplicate OT entry for {$emp['emp_code']} on {$otDate}.";
                    $seen['ot'][$dk] = true;

                    $elig = evaluateEmployeeOvertimeEligibility($pdo, $tid, intval($emp['id']), $otDate, $otPolicy);
                    if (empty($elig['eligible'])) {
                        $errs[] = $elig['reason'];
                    } else {
                        $maxD = floatval($elig['max_daily_ot_hours'] ?? ($otPolicy['max_daily_ot_hours'] ?? 0));
                        if ($maxD > 0 && $otHours > $maxD) {
                            $errs[] = "Exceeds max daily OT limit ({$maxD}h).";
                        }
                        $mk = $emp['id'] . '|' . date('Y-m', strtotime($otDate));
                        $prevBatch = floatval($batchOtHours[$mk] ?? 0);
                        $maxM = floatval($elig['max_monthly_ot_hours'] ?? ($otPolicy['max_monthly_ot_hours'] ?? 0));
                        if ($maxM > 0 && (floatval($elig['monthly_used_hours']) + $prevBatch + $otHours) > $maxM) {
                            $errs[] = "Exceeds monthly OT cap ({$maxM}h).";
                        }
                        $batchOtHours[$mk] = $prevBatch + $otHours;
                    }

                    $exSt = $pdo->prepare("SELECT status FROM hrms_overtime_records WHERE tenant_id = ? AND employee_id = ? AND date = ? LIMIT 1");
                    $exSt->execute([$tid, $emp['id'], $otDate]);
                    if ($exStatus = $exSt->fetchColumn()) {
                        if ($exStatus === 'Paid') $errs[] = "Paid OT already exists for {$otDate}.";
                        else $warns[] = "Will update existing {$exStatus} OT record on {$otDate}.";
                    }
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'date' => $otDate,
                    'overtime_hours' => round($otHours, 2),
                    'clock_in' => $clockIn,
                    'clock_out' => $clockOut,
                    'reason' => $reason,
                    'status' => $otStatus,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · {$otDate} · {$otHours}h · {$otStatus}";

            } elseif ($op === 'work_updates') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $subAt = bulkNormalizeDateTime($r['submitted_at'] ?? '');
                $note = trim((string)($r['note_text'] ?? ''));
                $addr = trim((string)($r['address'] ?? '')) ?: null;
                $isLate = in_array(strtolower(trim((string)($r['is_late'] ?? ''))), ['1', 'true', 'yes', 'y'], true) ? 1 : 0;

                $emp = $getEmp($empKey);
                if (!$emp) {
                    $errs[] = "Employee '{$empKey}' not found.";
                } elseif (empty($emp['user_id'])) {
                    $errs[] = "Employee {$emp['emp_code']} has no linked ERP user account.";
                }
                if (!$subAt) {
                    $errs[] = 'Valid submitted_at (YYYY-MM-DD HH:MM) is required.';
                } elseif ($subAt > date('Y-m-d H:i:s', strtotime('+5 minutes'))) {
                    $errs[] = "submitted_at '{$subAt}' cannot be in the future.";
                }
                if (strlen($note) < 3) $errs[] = 'note_text must be at least 3 characters.';

                if ($emp && !empty($emp['user_id']) && $subAt) {
                    $dCtx = getUserWorkDayAttendanceContext($pdo, $tid, intval($emp['user_id']), substr($subAt, 0, 10));
                    if ($dCtx['on_leave'] && !$dCtx['clocked_in']) $errs[] = 'Employee was On Approved Leave on that date.';
                    if ($dCtx['is_holiday'] && !$dCtx['clocked_in']) $errs[] = 'That date was a Company Holiday.';
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'user_id' => $emp ? intval($emp['user_id']) : 0,
                    'submitted_at' => $subAt,
                    'note_text' => $note,
                    'address' => $addr,
                    'is_late' => $isLate,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · {$subAt}";

            } elseif ($op === 'leaves') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $ltName = trim((string)($r['leave_type'] ?? ''));
                $year = intval($r['year'] ?? date('Y'));
                $adjMode = strtolower(trim((string)($r['mode'] ?? 'add')));
                $days = floatval($r['days'] ?? 0);

                $emp = $getEmp($empKey);
                if (!$emp) $errs[] = "Employee '{$empKey}' not found.";
                $lt = $ltName !== '' ? ($leaveTypeByName[strtolower($ltName)] ?? null) : null;
                if (!$lt) $errs[] = "Leave type '{$ltName}' not found.";
                if ($year < 2020 || $year > 2035) $errs[] = "Invalid year '{$year}'.";
                if (!in_array($adjMode, ['set', 'add', 'deduct'], true)) $errs[] = "Invalid mode '{$adjMode}' (use set, add, or deduct).";
                if (!is_numeric($r['days'] ?? '') || $days < 0) $errs[] = 'days must be a number >= 0.';

                if ($emp && $lt) {
                    $dk = $emp['id'] . '|' . $lt['id'] . '|' . $year;
                    if (isset($seen['leave'][$dk])) $errs[] = "Duplicate leave adjustment for {$emp['emp_code']} ({$lt['name']} {$year}).";
                    $seen['leave'][$dk] = true;

                    if ($adjMode === 'deduct') {
                        $bStmt = $pdo->prepare("SELECT remaining FROM hrms_leave_balances WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ? LIMIT 1");
                        $bStmt->execute([$tid, $emp['id'], $lt['id'], $year]);
                        $curRem = floatval($bStmt->fetchColumn() ?: 0);
                        if (($curRem - $days) < 0) {
                            $errs[] = "Cannot deduct {$days} days (only {$curRem} remaining).";
                        }
                    }
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'leave_type_id' => $lt ? intval($lt['id']) : 0,
                    'leave_type_name' => $lt['name'] ?? $ltName,
                    'year' => $year,
                    'mode' => $adjMode,
                    'days' => round($days, 1),
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · {$ltName} ({$year}) · {$adjMode} {$days}d";

            } elseif ($op === 'salaries') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $basic = floatval($r['basic'] ?? 0);
                $hra = max(0, floatval($r['hra'] ?? 0));
                $da = max(0, floatval($r['da'] ?? 0));
                $special = max(0, floatval($r['special_allowance'] ?? 0));
                $pf = max(0, floatval($r['pf_deduction'] ?? 0));
                $esi = max(0, floatval($r['esi_deduction'] ?? 0));
                $tax = max(0, floatval($r['tax_deduction'] ?? 0));
                $otherDed = max(0, floatval($r['other_deductions'] ?? 0));
                $revReason = trim((string)($r['revision_reason'] ?? 'Bulk Salary Revision')) ?: 'Bulk Salary Revision';

                $emp = $getEmp($empKey);
                if (!$emp) {
                    $errs[] = "Employee '{$empKey}' not found.";
                } elseif (!in_array($emp['status'], ['Active', 'On Probation'], true)) {
                    $errs[] = "Employee {$emp['emp_code']} is {$emp['status']}.";
                }
                if ($basic <= 0) $errs[] = 'basic salary must be > 0.';
                $gross = $basic + $hra + $da + $special;
                $totalDed = $pf + $esi + $tax + $otherDed;
                $net = round($gross - $totalDed, 2);
                if ($net < 0) $errs[] = "Deductions ({$totalDed}) exceed Gross ({$gross}).";

                $curMonth = intval(date('n'));
                $curYear = intval(date('Y'));
                if ($isLockedPeriod($curMonth, $curYear)) {
                    $errs[] = "Current payroll period {$curMonth}/{$curYear} is Locked.";
                }
                if ($emp) {
                    $dk = $emp['id'];
                    if (isset($seen['sal'][$dk])) $errs[] = "Duplicate salary row for {$emp['emp_code']}.";
                    $seen['sal'][$dk] = true;
                }

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'basic' => round($basic, 2),
                    'hra' => round($hra, 2),
                    'da' => round($da, 2),
                    'special_allowance' => round($special, 2),
                    'pf_deduction' => round($pf, 2),
                    'esi_deduction' => round($esi, 2),
                    'tax_deduction' => round($tax, 2),
                    'other_deductions' => round($otherDed, 2),
                    'ctc_monthly' => round($gross, 2),
                    'ctc_annual' => round($gross * 12, 2),
                    'net_salary' => $net,
                    'revision_reason' => $revReason,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · Gross {$gross} · Net {$net}";

            } elseif ($op === 'expenses') {
                $empKey = trim((string)($r['emp_code_or_email'] ?? $r['emp_code'] ?? $r['email'] ?? ''));
                $expDate = bulkNormalizeDate($r['expense_date'] ?? $r['date'] ?? '');
                $claimType = trim((string)($r['claim_type'] ?? 'Expense')) ?: 'Expense';
                $category = trim((string)($r['category'] ?? ''));
                $title = trim((string)($r['title'] ?? ''));
                $amount = floatval($r['amount'] ?? 0);
                $merchant = trim((string)($r['merchant'] ?? '')) ?: null;
                $desc = trim((string)($r['description'] ?? '')) ?: null;
                $expStatus = trim((string)($r['status'] ?? 'Pending')) ?: 'Pending';

                $emp = $getEmp($empKey);
                if (!$emp) $errs[] = "Employee '{$empKey}' not found.";
                if (!$expDate) $errs[] = 'Valid expense_date (YYYY-MM-DD) is required.';
                elseif ($expDate > $todayStr) $errs[] = "expense_date {$expDate} cannot be in the future.";
                if (!in_array($claimType, ['Expense', 'Travel', 'Mileage'], true)) $errs[] = "Invalid claim_type '{$claimType}'.";
                if ($category === '') $errs[] = 'category is required.';
                if ($title === '') $errs[] = 'title is required.';
                if ($amount <= 0 || $amount > 500000) $errs[] = 'amount must be > 0 and <= 500,000.';
                if (!in_array($expStatus, ['Pending', 'Approved'], true)) $errs[] = "Invalid status '{$expStatus}' (use Pending or Approved).";

                $norm = [
                    'employee_id' => $emp ? intval($emp['id']) : 0,
                    'expense_date' => $expDate,
                    'claim_type' => $claimType,
                    'category' => $category,
                    'title' => $title,
                    'amount' => round($amount, 2),
                    'merchant' => $merchant,
                    'description' => $desc,
                    'status' => $expStatus,
                ];
                $summary = ($emp['emp_code'] ?? $empKey) . " · {$title} · {$amount}";

            } elseif ($op === 'holidays') {
                $hName = trim((string)($r['name'] ?? ''));
                $hDate = bulkNormalizeDate($r['date'] ?? '');

                if ($hName === '') $errs[] = 'Holiday name is required.';
                if (!$hDate) {
                    $errs[] = 'Valid holiday date (YYYY-MM-DD) is required.';
                } else {
                    if (isset($seen['hol'][$hDate])) {
                        $errs[] = "Duplicate holiday date {$hDate} in sheet.";
                    } else {
                        $seen['hol'][$hDate] = true;
                        $chkH = $pdo->prepare("SELECT name FROM hrms_holidays WHERE tenant_id = ? AND date = ? LIMIT 1");
                        $chkH->execute([$tid, $hDate]);
                        if ($exH = $chkH->fetchColumn()) {
                            $errs[] = "Holiday already exists on {$hDate} ('{$exH}').";
                        }
                    }
                }
                $norm = ['name' => $hName, 'date' => $hDate];
                $summary = "{$hName} ({$hDate})";

            } elseif ($op === 'assets') {
                $assetCode = trim((string)($r['asset_code'] ?? ''));
                $category = trim((string)($r['category'] ?? 'Laptop')) ?: 'Laptop';
                $brandModel = trim((string)($r['brand_model'] ?? $r['name'] ?? ''));
                $serial = trim((string)($r['serial_number'] ?? ''));
                $pDate = !empty($r['purchase_date']) ? bulkNormalizeDate($r['purchase_date']) : null;
                $pCost = isset($r['purchase_cost']) && $r['purchase_cost'] !== '' ? floatval($r['purchase_cost']) : null;
                $loc = trim((string)($r['location'] ?? 'Head Office')) ?: 'Head Office';
                $cond = trim((string)($r['asset_condition'] ?? 'Good')) ?: 'Good';
                $assignKey = trim((string)($r['assigned_to_emp_code_or_email'] ?? $r['assigned_to'] ?? ''));

                if ($brandModel === '') $errs[] = 'brand_model is required.';
                if (!empty($r['purchase_date']) && !$pDate) $errs[] = 'Invalid purchase_date (YYYY-MM-DD).';
                if (!in_array($cond, ['New', 'Good', 'Fair', 'Damaged'], true)) $errs[] = "Invalid asset_condition '{$cond}'.";

                if ($assetCode !== '') {
                    $ak = strtolower($assetCode);
                    if (isset($seen['asset'][$ak])) {
                        $errs[] = "Duplicate asset_code '{$assetCode}' in sheet.";
                    } else {
                        $seen['asset'][$ak] = true;
                        $chkA = $pdo->prepare("SELECT id FROM hrms_assets WHERE tenant_id = ? AND LOWER(asset_code) = LOWER(?) LIMIT 1");
                        $chkA->execute([$tid, $assetCode]);
                        if ($chkA->fetchColumn()) $errs[] = "asset_code '{$assetCode}' already exists.";
                    }
                }

                $assignEmp = null;
                if ($assignKey !== '') {
                    $assignEmp = $getEmp($assignKey);
                    if (!$assignEmp) $errs[] = "Assigned employee '{$assignKey}' not found.";
                }

                $norm = [
                    'asset_code' => $assetCode,
                    'category' => $category,
                    'brand_model' => $brandModel,
                    'serial_number' => $serial,
                    'purchase_date' => $pDate,
                    'purchase_cost' => $pCost,
                    'location' => $loc,
                    'asset_condition' => $cond,
                    'assigned_employee_id' => $assignEmp ? intval($assignEmp['id']) : null,
                ];
                $summary = ($assetCode ?: 'AUTO') . " · {$category} · {$brandModel}";
            } else {
                return ["success" => false, "status_code" => 400, "error" => "Unsupported bulk operation '{$operation}'."];
            }

            $isValid = empty($errs);
            if ($isValid) $validCount++;
            else $errorCount++;

            $validatedRows[] = [
                'row_num' => $rowNum,
                'valid' => $isValid,
                'errors' => $errs,
                'warnings' => $warns,
                'summary' => $summary,
                'normalized' => $norm,
            ];
        }

        if (!$isCommit) {
            return [
                "success" => true,
                "mode" => "validate",
                "operation" => $op,
                "total_rows" => count($validatedRows),
                "valid_count" => $validCount,
                "error_count" => $errorCount,
                "rows" => $validatedRows,
            ];
        }

        if ($strictAtomic && $errorCount > 0) {
            return [
                "success" => false,
                "status_code" => 400,
                "error" => "Strict Validation failed: {$errorCount} row(s) have errors. Fix or disable strict atomic mode before committing.",
                "total_rows" => count($validatedRows),
                "valid_count" => $validCount,
                "error_count" => $errorCount,
                "rows" => $validatedRows,
            ];
        }

        if ($validCount === 0) {
            return [
                "success" => false,
                "status_code" => 400,
                "error" => "No valid rows to commit.",
                "total_rows" => count($validatedRows),
                "valid_count" => 0,
                "error_count" => $errorCount,
                "rows" => $validatedRows,
            ];
        }

        // ---------------- TRANSACTIONAL COMMIT PHASE ----------------
        $inserted = 0;
        $updated = 0;
        $usersCreated = 0;
        $usersLinked = 0;
        $commitWarnings = [];

        $pdo->beginTransaction();
        try {
            if ($op === 'employees') {
                $defaultCreateLogin = !empty($options['create_login']);
                $defaultRole = normalizeErpRole($options['user_role'] ?? 'Employee', 'Employee');
                if ($defaultRole === 'Superadmin') $defaultRole = 'Employee';
                $defaultApps = sanitizeAssignedApps($options['assigned_apps'] ?? ['hrms'], ['hrms']);
                $sendEmails = !empty($options['send_welcome_emails']);
                $callerRole = $caller['role'] ?? '';

                $stmtFindDept = $pdo->prepare("SELECT id FROM hrms_departments WHERE LOWER(name) = ? AND tenant_id = ?");
                $stmtCreateDept = $pdo->prepare("INSERT INTO hrms_departments (name, description, tenant_id) VALUES (?, ?, ?)");
                $stmtFindDesg = $pdo->prepare("SELECT id FROM hrms_designations WHERE LOWER(name) = ? AND tenant_id = ?");
                $stmtCreateDesg = $pdo->prepare("INSERT INTO hrms_designations (name, department_id, tenant_id) VALUES (?, ?, ?)");
                $stmtInsEmp = $pdo->prepare("INSERT INTO hrms_employees
                    (emp_code, first_name, last_name, email, phone, gender, dob, blood_group, address, department_id, office_id, designation_id, date_of_joining, employment_type, reporting_manager_id, status, tenant_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmtInsBank = $pdo->prepare("INSERT INTO hrms_employee_bank_details
                    (employee_id, bank_name, account_number, ifsc_code, pan_number, tenant_id)
                    VALUES (?, ?, ?, ?, ?, ?)");

                $stmtCnt = $pdo->prepare("SELECT COUNT(*) FROM hrms_employees WHERE tenant_id = ?");
                $stmtCnt->execute([$tid]);
                $seq = intval($stmtCnt->fetchColumn());
                $stmtChkCode = $pdo->prepare("SELECT id FROM hrms_employees WHERE emp_code = ? AND tenant_id = ? LIMIT 1");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];

                    $deptId = null;
                    if (!empty($d['department'])) {
                        $stmtFindDept->execute([strtolower($d['department']), $tid]);
                        $deptId = $stmtFindDept->fetchColumn() ?: null;
                        if (!$deptId) {
                            $stmtCreateDept->execute([$d['department'], 'Auto-created via bulk import.', $tid]);
                            $deptId = $pdo->lastInsertId();
                        }
                    }

                    $desgId = null;
                    if (!empty($d['designation'])) {
                        $stmtFindDesg->execute([strtolower($d['designation']), $tid]);
                        $desgId = $stmtFindDesg->fetchColumn() ?: null;
                        if (!$desgId) {
                            $stmtCreateDesg->execute([$d['designation'], $deptId, $tid]);
                            $desgId = $pdo->lastInsertId();
                        }
                    }

                    do {
                        $seq++;
                        $empCode = 'EMP' . str_pad($seq, 3, '0', STR_PAD_LEFT);
                        $stmtChkCode->execute([$empCode, $tid]);
                    } while ($stmtChkCode->fetchColumn());

                    $stmtInsEmp->execute([
                        $empCode, $d['first_name'], $d['last_name'], $d['email'],
                        $d['phone'], $d['gender'], $d['dob'], $d['blood_group'],
                        $d['address'], $deptId, $d['office_id'], $desgId,
                        $d['date_of_joining'], $d['employment_type'], $d['reporting_manager_id'],
                        $d['status'], $tid
                    ]);
                    $empId = intval($pdo->lastInsertId());

                    if (!empty($d['bank_name']) || !empty($d['account_number'])) {
                        $stmtInsBank->execute([$empId, $d['bank_name'], $d['account_number'], $d['ifsc_code'], $d['pan_number'], $tid]);
                    }

                    seedDefaultEmployeeData($pdo, $tid, $empId, false);

                    $rowLogin = ($d['create_login'] !== null && trim((string)$d['create_login']) !== '')
                        ? in_array(strtolower(trim((string)$d['create_login'])), ['1', 'true', 'yes', 'y'], true)
                        : $defaultCreateLogin;

                    if ($rowLogin) {
                        $ua = provisionEmployeeUserAccount($pdo, $tid, $empId, $d['email'], $d['first_name'], $d['last_name'], $d['phone'] ?? '', $d['gender'], [
                            'create_login' => true,
                            'role' => !empty($d['role']) ? $d['role'] : $defaultRole,
                            'assigned_apps' => $defaultApps,
                            'caller_role' => $callerRole,
                            'is_active' => true,
                            'send_welcome_email' => $sendEmails,
                        ]);
                        if (!empty($ua['created'])) $usersCreated++;
                        elseif (!empty($ua['linked'])) $usersLinked++;
                        elseif (!empty($ua['error'])) $commitWarnings[] = "Row {$vr['row_num']}: {$ua['error']}";
                    }
                    $inserted++;
                }

            } elseif ($op === 'rosters') {
                $delExact = $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE tenant_id = ? AND employee_id = ? AND effective_from = ? AND COALESCE(day_of_week, '') = COALESCE(?, '')");
                $closePrev = $pdo->prepare("UPDATE hrms_shift_rosters SET effective_to = DATE_SUB(?, INTERVAL 1 DAY) WHERE tenant_id = ? AND employee_id = ? AND effective_to IS NULL AND effective_from < ? AND (day_of_week IS NULL OR day_of_week = '')");
                $ins = $pdo->prepare("INSERT INTO hrms_shift_rosters (tenant_id, employee_id, shift_id, effective_from, effective_to, day_of_week, notes) VALUES (?, ?, ?, ?, ?, ?, ?)");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    foreach ($d['days'] as $dowItem) {
                        if ($dowItem === null) {
                            $closePrev->execute([$d['effective_from'], $tid, $d['employee_id'], $d['effective_from']]);
                        }
                        $delExact->execute([$tid, $d['employee_id'], $d['effective_from'], $dowItem]);
                        $ins->execute([$tid, $d['employee_id'], $d['shift_id'], $d['effective_from'], $d['effective_to'], $dowItem, $d['notes']]);
                        $inserted++;
                    }
                }

            } elseif ($op === 'attendance') {
                $chk = $pdo->prepare("SELECT id FROM hrms_attendance WHERE tenant_id = ? AND employee_id = ? AND date = ? LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, work_mode, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'bulk_excel', ?, ?, NOW(), 'Excel Bulk Import', ?)");
                $upd = $pdo->prepare("UPDATE hrms_attendance SET status = ?, clock_in = ?, clock_out = ?, working_hours = ?, work_mode = ?, remarks = ?, source = 'bulk_excel', marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = 'Excel Bulk Import' WHERE id = ?");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $chk->execute([$tid, $d['employee_id'], $d['date']]);
                    $exId = $chk->fetchColumn();
                    if ($exId) {
                        $upd->execute([$d['status'], $d['clock_in'], $d['clock_out'], $d['working_hours'], $d['work_mode'], $d['remarks'], $callerUid, $callerName, $exId]);
                        $updated++;
                    } else {
                        $ins->execute([$d['employee_id'], $d['date'], $d['status'], $d['clock_in'], $d['clock_out'], $d['working_hours'], $d['work_mode'], $d['remarks'], $callerUid, $callerName, $tid]);
                        $inserted++;
                    }
                }

            } elseif ($op === 'overtime') {
                $chk = $pdo->prepare("SELECT id, status FROM hrms_overtime_records WHERE tenant_id = ? AND employee_id = ? AND date = ? LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO hrms_overtime_records (tenant_id, employee_id, date, clock_in, clock_out, total_hours, overtime_hours, ot_multiplier, hourly_rate, payout_amount, status, reason, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $upd = $pdo->prepare("UPDATE hrms_overtime_records SET clock_in = ?, clock_out = ?, total_hours = ?, overtime_hours = ?, ot_multiplier = ?, hourly_rate = ?, payout_amount = ?, status = ?, reason = ?, approved_by = ?, approved_at = ? WHERE id = ?");

                $otBasis = $otPolicy['ot_calculation_basis'] ?? 'basic';
                $stdMult = floatval($otPolicy['ot_standard_multiplier'] ?? 1.5);
                $wkdMult = floatval($otPolicy['ot_weekend_holiday_multiplier'] ?? 2.0);

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $empOv = getEmployeeOvertimeSettings($pdo, $tid, intval($d['employee_id']), $otPolicy);
                    $isSpecial = isEmployeeWeekendOrHolidayForOT($pdo, $tid, $d['employee_id'], $d['date']);
                    $mult = $isSpecial
                        ? floatval($empOv['effective_weekend_multiplier'] ?? $wkdMult)
                        : floatval($empOv['effective_standard_multiplier'] ?? $stdMult);
                    $rate = !empty($empOv['ot_hourly_rate_override'])
                        ? floatval($empOv['ot_hourly_rate_override'])
                        : getEmployeeHourlyRateForBulk($pdo, $tid, $d['employee_id'], $otBasis);
                    $payout = round($d['overtime_hours'] * $rate * $mult, 2);
                    $appBy = $d['status'] === 'Approved' ? $callerUid : null;
                    $appAt = $d['status'] === 'Approved' ? $nowStr : null;

                    $chk->execute([$tid, $d['employee_id'], $d['date']]);
                    $ex = $chk->fetch(PDO::FETCH_ASSOC);
                    if ($ex) {
                        $upd->execute([$d['clock_in'], $d['clock_out'], $d['overtime_hours'], $d['overtime_hours'], $mult, $rate, $payout, $d['status'], $d['reason'], $appBy, $appAt, $ex['id']]);
                        $updated++;
                    } else {
                        $ins->execute([$tid, $d['employee_id'], $d['date'], $d['clock_in'], $d['clock_out'], $d['overtime_hours'], $d['overtime_hours'], $mult, $rate, $payout, $d['status'], $d['reason'], $appBy, $appAt]);
                        $inserted++;
                    }
                }

            } elseif ($op === 'work_updates') {
                $ins = $pdo->prepare("INSERT INTO hrms_work_updates (tenant_id, user_id, employee_id, note_text, address, is_mandatory_snapshot, interval_minutes_snapshot, is_late, source, submitted_at) VALUES (?, ?, ?, ?, ?, 1, 120, ?, 'web', ?)");
                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $ins->execute([$tid, $d['user_id'], $d['employee_id'], $d['note_text'], $d['address'], $d['is_late'], $d['submitted_at']]);
                    $inserted++;
                }

            } elseif ($op === 'leaves') {
                $chk = $pdo->prepare("SELECT id, allocated, used, remaining FROM hrms_leave_balances WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = ? LIMIT 1");
                $ins = $pdo->prepare("INSERT INTO hrms_leave_balances (employee_id, leave_type_id, allocated, used, remaining, year, tenant_id) VALUES (?, ?, ?, 0, ?, ?, ?)");
                $upd = $pdo->prepare("UPDATE hrms_leave_balances SET allocated = ?, remaining = ? WHERE id = ?");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $chk->execute([$tid, $d['employee_id'], $d['leave_type_id'], $d['year']]);
                    $ex = $chk->fetch(PDO::FETCH_ASSOC);
                    if ($ex) {
                        $curAlloc = floatval($ex['allocated']);
                        $curRem = floatval($ex['remaining']);
                        if ($d['mode'] === 'set') {
                            $newRem = $d['days'];
                            $newAlloc = max($newRem + floatval($ex['used']), $curAlloc);
                        } elseif ($d['mode'] === 'add') {
                            $newAlloc = $curAlloc + $d['days'];
                            $newRem = $curRem + $d['days'];
                        } else {
                            $newAlloc = max(floatval($ex['used']), $curAlloc - $d['days']);
                            $newRem = max(0, $curRem - $d['days']);
                        }
                        $upd->execute([$newAlloc, $newRem, $ex['id']]);
                        $updated++;
                    } else {
                        $initDays = $d['mode'] === 'deduct' ? 0 : $d['days'];
                        $ins->execute([$d['employee_id'], $d['leave_type_id'], $initDays, $initDays, $d['year'], $tid]);
                        $inserted++;
                    }
                }

            } elseif ($op === 'salaries') {
                $chk = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
                $upd = $pdo->prepare("UPDATE hrms_salary_structures SET ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?, pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ? WHERE id = ? AND tenant_id = ?");
                $ins = $pdo->prepare("INSERT INTO hrms_salary_structures (employee_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance, pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $chk->execute([$d['employee_id'], $tid]);
                    $ex = $chk->fetch(PDO::FETCH_ASSOC);
                    $newStruct = ['ctc_annual' => $d['ctc_annual'], 'net_salary' => $d['net_salary']];
                    $revMeta = ['revision_type' => 'Bulk Import', 'reason' => $d['revision_reason'], 'effective_date' => $todayStr];
                    if ($ex) {
                        $upd->execute([$d['ctc_annual'], $d['ctc_monthly'], $d['basic'], $d['hra'], $d['da'], $d['special_allowance'], $d['pf_deduction'], $d['esi_deduction'], $d['tax_deduction'], $d['other_deductions'], $d['net_salary'], $ex['id'], $tid]);
                        recordSalaryRevisionIfChanged($pdo, $tid, $d['employee_id'], $ex, $newStruct, $callerUid, $revMeta);
                        $updated++;
                    } else {
                        $ins->execute([$d['employee_id'], $d['ctc_annual'], $d['ctc_monthly'], $d['basic'], $d['hra'], $d['da'], $d['special_allowance'], $d['pf_deduction'], $d['esi_deduction'], $d['tax_deduction'], $d['other_deductions'], $d['net_salary'], $tid]);
                        recordSalaryRevisionIfChanged($pdo, $tid, $d['employee_id'], null, $newStruct, $callerUid, $revMeta);
                        $inserted++;
                    }
                }

            } elseif ($op === 'expenses') {
                $ins = $pdo->prepare("INSERT INTO hrms_expense_claims
                    (tenant_id, employee_id, claim_type, category, title, expense_date, amount, approved_amount, currency, merchant, description, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?)");
                $updNum = $pdo->prepare("UPDATE hrms_expense_claims SET claim_number = ? WHERE id = ?");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $appAmt = $d['status'] === 'Approved' ? $d['amount'] : null;
                    $ins->execute([$tid, $d['employee_id'], $d['claim_type'], $d['category'], $d['title'], $d['expense_date'], $d['amount'], $appAmt, $d['merchant'], $d['description'], $d['status']]);
                    $newId = intval($pdo->lastInsertId());
                    $claimNum = sprintf('EXP-%s-%04d', date('Y', strtotime($d['expense_date'])), $newId);
                    $updNum->execute([$claimNum, $newId]);
                    $inserted++;
                }

            } elseif ($op === 'holidays') {
                $ins = $pdo->prepare("INSERT INTO hrms_holidays (name, date, tenant_id) VALUES (?, ?, ?)");
                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $ins->execute([$d['name'], $d['date'], $tid]);
                    $inserted++;
                }

            } elseif ($op === 'assets') {
                $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_assets WHERE tenant_id = ?");
                $cntStmt->execute([$tid]);
                $cntSeq = intval($cntStmt->fetchColumn());

                $insA = $pdo->prepare("INSERT INTO hrms_assets (asset_code, category, brand_model, serial_number, purchase_date, purchase_cost, location, asset_condition, status, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $insAssign = $pdo->prepare("INSERT INTO hrms_asset_assignments (asset_id, employee_id, assigned_date, condition_on_assign, notes, assigned_by, tenant_id) VALUES (?, ?, ?, ?, 'Assigned via bulk import', ?, ?)");

                foreach ($validatedRows as $vr) {
                    if (!$vr['valid']) continue;
                    $d = $vr['normalized'];
                    $aCode = $d['asset_code'];
                    if ($aCode === '') {
                        $cntSeq++;
                        $aCode = strtoupper(substr($d['category'], 0, 3)) . '-' . str_pad($cntSeq + 100, 4, '0', STR_PAD_LEFT);
                    }
                    $aStatus = $d['assigned_employee_id'] ? 'Assigned' : 'Available';
                    $insA->execute([$aCode, $d['category'], $d['brand_model'], $d['serial_number'], $d['purchase_date'], $d['purchase_cost'], $d['location'], $d['asset_condition'], $aStatus, $tid]);
                    $assetId = intval($pdo->lastInsertId());

                    if ($d['assigned_employee_id']) {
                        $insAssign->execute([$assetId, $d['assigned_employee_id'], $todayStr, $d['asset_condition'], $callerUid, $tid]);
                    }
                    $inserted++;
                }
            }

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            return ["success" => false, "status_code" => 500, "error" => "Bulk commit failed: " . $e->getMessage()];
        }

        return [
            "success" => true,
            "mode" => "commit",
            "operation" => $op,
            "message" => "Bulk operation completed: {$inserted} inserted, {$updated} updated.",
            "imported" => $inserted + $updated,
            "inserted" => $inserted,
            "updated" => $updated,
            "users_created" => $usersCreated,
            "users_linked" => $usersLinked,
            "error_count" => $errorCount,
            "warnings" => $commitWarnings,
            "rows" => $validatedRows,
        ];
    }
}

if (!function_exists('getEmployeeHourlyRateForBulk')) {
    function getEmployeeHourlyRateForBulk($pdo, $tenant_id, $employee_id, $calcBasis = 'basic') {
        $stmt = $pdo->prepare("SELECT basic, hra, da, special_allowance FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$employee_id, $tenant_id]);
        $ss = $stmt->fetch(PDO::FETCH_ASSOC);
        $base = 0;
        if ($ss) {
            $base = ($calcBasis === 'gross')
                ? floatval($ss['basic']) + floatval($ss['hra']) + floatval($ss['da']) + floatval($ss['special_allowance'])
                : floatval($ss['basic']);
        }
        if ($base <= 0) $base = 30000;
        return max(1.0, round(($base / 26.0) / 8.0, 2));
    }
}
