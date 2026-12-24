<?php
// HRMS Attendance API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';
require_once __DIR__ . '/shifts_helper.php';
require_once __DIR__ . '/attendance_alerts_helper.php';
require_once __DIR__ . '/employee_settings_helper.php';
require_once __DIR__ . '/work_updates_helper.php';

if (!function_exists('formatAttendanceReportTime')) {
    function formatAttendanceReportTime($timeStr, $mode = '12h') {
        $raw = trim((string)($timeStr ?? ''));
        if ($raw === '' || $raw === '00:00:00') return null;
        $ts = strtotime("2000-01-01 " . $raw);
        if ($ts === false) return $raw;
        if ($mode === '24h') {
            return date('H:i', $ts);
        }
        return strtolower(date('h:i a', $ts));
    }
}

if (!function_exists('computeReportDurationMinutes')) {
    function computeReportDurationMinutes($clockIn, $clockOut, $workingHours = null) {
        $inStr = trim((string)($clockIn ?? ''));
        $outStr = trim((string)($clockOut ?? ''));
        if ($inStr !== '' && $outStr !== '' && $inStr !== '00:00:00' && $outStr !== '00:00:00') {
            $inTs = strtotime("2000-01-01 " . $inStr);
            $outTs = strtotime("2000-01-01 " . $outStr);
            if ($inTs !== false && $outTs !== false) {
                if ($outTs < $inTs) {
                    $outTs += 86400; // Overnight logout past midnight
                }
                return max(0, intval(round(($outTs - $inTs) / 60)));
            }
        }
        if ($workingHours !== null && floatval($workingHours) > 0) {
            return intval(round(floatval($workingHours) * 60));
        }
        return null;
    }
}

if (!function_exists('formatDurationHrsMins')) {
    function formatDurationHrsMins($mins) {
        if ($mins === null || $mins < 0) return null;
        $h = intdiv($mins, 60);
        $m = $mins % 60;
        return sprintf('%02d hrs %02d mins', $h, $m);
    }
}

if (!function_exists('normalizeAttendanceTimeHHMM')) {
    function normalizeAttendanceTimeHHMM($val) {
        $s = trim((string)($val ?? ''));
        if ($s === '' || $s === '--:--' || $s === '--:-- --') return '';
        return substr($s, 0, 5);
    }
}

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureHrmsOfficesAndGeofenceSchema($pdo);
ensureHrmsShiftsSchema($pdo);

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        $action = strtolower(trim((string)($_GET['action'] ?? '')));

        if ($action === 'daily_report') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "HR/Manager access required to view daily report."]);
                exit;
            }

            $reportDate = trim((string)($_GET['date'] ?? date('Y-m-d')));
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $reportDate)) {
                $reportDate = date('Y-m-d');
            }
            $deptFilter = trim((string)($_GET['department'] ?? ''));

            ensureWorkUpdatesSchema($pdo);
            $attSettings = getTenantAttendanceSettingsRow($pdo, $tenant_id);
            $wuSettings = getWorkUpdateSettings($pdo, $tenant_id);

            $reqUpdates = max(0, intval($attSettings['daily_report_required_updates'] ?? 4));
            $reportNote = trim((string)($attSettings['daily_report_note'] ?? ''));
            if ($reportNote === '') {
                $reportNote = "(Total Work updates required - {$reqUpdates} (including logout))";
            }
            $reportConfig = [
                'required_work_updates' => $reqUpdates,
                'header_note' => $reportNote,
                'show_work_updates' => !isset($attSettings['daily_report_show_work_updates']) || intval($attSettings['daily_report_show_work_updates']) === 1,
                'half_day_on_single_update' => !isset($attSettings['daily_report_half_day_single_update']) || intval($attSettings['daily_report_half_day_single_update']) === 1,
                'include_absent' => !isset($attSettings['daily_report_include_absent']) || intval($attSettings['daily_report_include_absent']) === 1,
                'short_names' => !isset($attSettings['daily_report_short_names']) || intval($attSettings['daily_report_short_names']) === 1,
                'time_format' => in_array(($attSettings['daily_report_time_format'] ?? '12h'), ['12h', '24h'], true) ? $attSettings['daily_report_time_format'] : '12h',
            ];

            // Active employees
            $empSql = "SELECT e.id, e.emp_code, e.first_name, e.last_name, e.user_id, e.status AS emp_status,
                              d.name AS department_name, o.name AS office_name
                       FROM hrms_employees e
                       LEFT JOIN hrms_departments d ON e.department_id = d.id
                       LEFT JOIN hrms_offices o ON e.office_id = o.id
                       WHERE e.tenant_id = ? AND e.status IN ('Active', 'On Probation')";
            $empParams = [$tenant_id];
            if ($deptFilter !== '') {
                $empSql .= " AND d.name = ?";
                $empParams[] = $deptFilter;
            }
            $empSql .= " ORDER BY e.first_name ASC, e.last_name ASC";
            $empStmt = $pdo->prepare($empSql);
            $empStmt->execute($empParams);
            $empList = $empStmt->fetchAll(PDO::FETCH_ASSOC);

            // Attendance records for date
            $attMap = [];
            $attStmt = $pdo->prepare("SELECT a.*, o.name AS punch_office_name
                FROM hrms_attendance a
                LEFT JOIN hrms_offices o ON a.office_id = o.id
                WHERE a.tenant_id = ? AND a.date = ?");
            $attStmt->execute([$tenant_id, $reportDate]);
            foreach ($attStmt->fetchAll(PDO::FETCH_ASSOC) as $ar) {
                $attMap[intval($ar['employee_id'])] = $ar;
            }

            // Approved leave requests covering date
            $leaveMap = [];
            try {
                $lvStmt = $pdo->prepare("SELECT lr.employee_id, lt.name AS leave_type_name
                    FROM hrms_leave_requests lr
                    LEFT JOIN hrms_leave_types lt ON lr.leave_type_id = lt.id
                    WHERE lr.tenant_id = ? AND lr.status = 'Approved' AND ? BETWEEN lr.from_date AND lr.to_date");
                $lvStmt->execute([$tenant_id, $reportDate]);
                foreach ($lvStmt->fetchAll(PDO::FETCH_ASSOC) as $lr) {
                    $leaveMap[intval($lr['employee_id'])] = $lr['leave_type_name'] ?: 'Leave';
                }
            } catch (\Throwable $e) {}

            // Holiday check
            $holidayName = null;
            try {
                $hStmt = $pdo->prepare("SELECT name FROM hrms_holidays WHERE tenant_id = ? AND date = ? LIMIT 1");
                $hStmt->execute([$tenant_id, $reportDate]);
                $holidayName = $hStmt->fetchColumn() ?: null;
            } catch (\Throwable $e) {}

            // Work updates submitted on date (indexed by employee_id and user_id)
            $wuByEmp = [];
            $wuByUser = [];
            try {
                $wuStmt = $pdo->prepare("SELECT employee_id, user_id, COUNT(*) AS cnt
                    FROM hrms_work_updates
                    WHERE tenant_id = ? AND DATE(submitted_at) = ?
                    GROUP BY employee_id, user_id");
                $wuStmt->execute([$tenant_id, $reportDate]);
                foreach ($wuStmt->fetchAll(PDO::FETCH_ASSOC) as $wr) {
                    $c = intval($wr['cnt']);
                    if (!empty($wr['employee_id'])) {
                        $eidKey = intval($wr['employee_id']);
                        $wuByEmp[$eidKey] = ($wuByEmp[$eidKey] ?? 0) + $c;
                    }
                    if (!empty($wr['user_id'])) {
                        $uidKey = intval($wr['user_id']);
                        $wuByUser[$uidKey] = ($wuByUser[$uidKey] ?? 0) + $c;
                    }
                }
            } catch (\Throwable $e) {}

            $rows = [];
            $summary = [
                'total' => 0,
                'present' => 0,
                'late' => 0,
                'half_day' => 0,
                'wfh' => 0,
                'on_leave' => 0,
                'absent' => 0,
                'not_marked' => 0,
                'updates_met' => 0,
            ];

            $waLines = [];
            $dateObj = new DateTime($reportDate);
            $waLines[] = '*' . $dateObj->format('d.m.y') . ' - ' . $dateObj->format('l') . '*';
            if ($reportConfig['header_note'] !== '') {
                $waLines[] = ' ' . $reportConfig['header_note'];
            }
            if ($holidayName) {
                $waLines[] = "_Holiday: {$holidayName}_";
            }
            $waLines[] = '';

            foreach ($empList as $emp) {
                $eid = intval($emp['id']);
                $uid = !empty($emp['user_id']) ? intval($emp['user_id']) : null;
                $firstName = trim((string)($emp['first_name'] ?? ''));
                $lastName = trim((string)($emp['last_name'] ?? ''));
                $fullName = trim($firstName . ' ' . $lastName) ?: ("Employee #{$eid}");
                $displayName = ($reportConfig['short_names'] && $firstName !== '') ? $firstName : $fullName;

                $attRow = $attMap[$eid] ?? null;
                $leaveType = $leaveMap[$eid] ?? null;
                $wuCount = isset($wuByEmp[$eid]) ? $wuByEmp[$eid] : ($uid && isset($wuByUser[$uid]) ? $wuByUser[$uid] : 0);

                $rawStatus = $attRow['status'] ?? '';
                if ($rawStatus === '' && $leaveType !== null) {
                    $rawStatus = 'On Leave';
                }
                if ($rawStatus === '') {
                    $rawStatus = 'Not Marked';
                }

                $workMode = $attRow['work_mode'] ?? '';
                $clockInRaw = $attRow['clock_in'] ?? null;
                $clockOutRaw = $attRow['clock_out'] ?? null;
                $durMins = computeReportDurationMinutes($clockInRaw, $clockOutRaw, $attRow['working_hours'] ?? null);
                $durLabel = formatDurationHrsMins($durMins);
                $loginFmt = formatAttendanceReportTime($clockInRaw, $reportConfig['time_format']);
                $logoutFmt = formatAttendanceReportTime($clockOutRaw, $reportConfig['time_format']);

                $flags = [];
                if ($rawStatus === 'Late') {
                    $flags[] = 'Late Login';
                }
                if ($rawStatus === 'Half-Day' || $rawStatus === 'Half Day') {
                    $flags[] = 'Half Day';
                } elseif (
                    $reportConfig['half_day_on_single_update'] &&
                    $wuCount === 1 &&
                    ($loginFmt !== null || in_array($rawStatus, ['Present', 'Late'], true))
                ) {
                    $flags[] = 'Half Day for one update in a day';
                }
                if ($workMode === 'wfh') {
                    $flags[] = 'WFH';
                }

                $summary['total']++;
                if ($rawStatus === 'Present') $summary['present']++;
                elseif ($rawStatus === 'Late') { $summary['present']++; $summary['late']++; }
                elseif ($rawStatus === 'Half-Day' || $rawStatus === 'Half Day') { $summary['half_day']++; }
                elseif ($rawStatus === 'On Leave' || $rawStatus === 'Leave') { $summary['on_leave']++; }
                elseif ($rawStatus === 'Absent') { $summary['absent']++; }
                else { $summary['not_marked']++; }
                if ($workMode === 'wfh') $summary['wfh']++;
                if ($reqUpdates > 0 && $wuCount >= $reqUpdates) $summary['updates_met']++;

                $rows[] = [
                    'employee_id' => $eid,
                    'emp_code' => $emp['emp_code'] ?? '',
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'full_name' => $fullName,
                    'short_name' => $displayName,
                    'department_name' => $emp['department_name'] ?? '',
                    'office_name' => $attRow['punch_office_name'] ?? ($emp['office_name'] ?? ''),
                    'status' => $rawStatus,
                    'leave_type' => $leaveType,
                    'work_mode' => $workMode,
                    'clock_in' => $clockInRaw,
                    'clock_out' => $clockOutRaw,
                    'login_formatted' => $loginFmt,
                    'logout_formatted' => $logoutFmt,
                    'total_minutes' => $durMins,
                    'total_hours' => $durMins !== null ? round($durMins / 60, 2) : null,
                    'total_time_label' => $durLabel,
                    'work_updates_count' => $wuCount,
                    'required_work_updates' => $reqUpdates,
                    'flags' => $flags,
                    'remarks' => $attRow['remarks'] ?? '',
                    'source' => $attRow['source'] ?? null,
                    'marked_by_name' => $attRow['marked_by_name'] ?? null,
                    'marked_at' => $attRow['marked_at'] ?? null,
                    'punch_device' => $attRow['punch_device'] ?? null,
                ];

                // WhatsApp Block Formatting
                $skipInWa = !$reportConfig['include_absent'] && in_array($rawStatus, ['Absent', 'Not Marked'], true);
                if (!$skipInWa) {
                    $block = ["{$displayName} -"];
                    if ($rawStatus === 'On Leave' || $rawStatus === 'Leave') {
                        $block[] = 'LEAVE';
                    } elseif ($rawStatus === 'Absent') {
                        $block[] = 'ABSENT';
                    } elseif ($rawStatus === 'Not Marked') {
                        $block[] = 'NOT MARKED';
                    } elseif ($loginFmt === null && $logoutFmt === null) {
                        $block[] = strtoupper($rawStatus);
                    } else {
                        $block[] = 'Login - ' . ($loginFmt ?: 'Pending');
                        $block[] = 'Logout - ' . ($logoutFmt ?: 'Pending');
                        if ($durLabel !== null) {
                            $block[] = 'Total Time - ' . $durLabel;
                        }
                        if ($reportConfig['show_work_updates'] && $reqUpdates > 0) {
                            $block[] = "Work Updates - {$wuCount}/{$reqUpdates}";
                        }
                    }
                    foreach ($flags as $fl) {
                        $block[] = "({$fl})";
                    }
                    $waLines[] = implode("\n", $block);
                    $waLines[] = '';
                }
            }

            echo json_encode([
                "success" => true,
                "data" => [
                    "date" => $reportDate,
                    "day_name" => $dateObj->format('l'),
                    "holiday_name" => $holidayName,
                    "config" => $reportConfig,
                    "work_update_policy_enabled" => !empty($wuSettings['enabled']),
                    "summary" => $summary,
                    "rows" => $rows,
                    "whatsapp_text" => rtrim(implode("\n", $waLines)),
                ]
            ]);
            exit;
        }

        $employee_id = $_GET['employee_id'] ?? null;
        
        // Enforce ESS isolation or resolve 'me' for Admin/Manager self-service
        if (!$is_admin_or_manager || strtolower(trim((string)$employee_id)) === 'me') {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $employee_id = $current_emp_id;
        }
        $date = $_GET['date'] ?? null;
        $from_date = $_GET['from_date'] ?? null;
        $to_date = $_GET['to_date'] ?? null;
        $month = $_GET['month'] ?? null;
        $year = $_GET['year'] ?? null;
        
        $sql = "SELECT a.*, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, d.name as department_name,
            o.name as office_name
            FROM hrms_attendance a
            JOIN hrms_employees e ON a.employee_id = e.id
            LEFT JOIN hrms_departments d ON e.department_id = d.id
            LEFT JOIN hrms_offices o ON COALESCE(a.office_id, e.office_id) = o.id
            WHERE a.tenant_id = ?";
        $params = [$tenant_id];
        
        if ($employee_id) {
            $sql .= " AND a.employee_id = ?";
            $params[] = $employee_id;
        }
        
        if ($date) {
            $sql .= " AND a.date = ?";
            $params[] = $date;
        }
        
        if ($from_date && $to_date) {
            $sql .= " AND a.date BETWEEN ? AND ?";
            $params[] = $from_date;
            $params[] = $to_date;
        }
        
        if ($month && $year) {
            $sql .= " AND MONTH(a.date) = ? AND YEAR(a.date) = ?";
            $params[] = $month;
            $params[] = $year;
        }
        
        $sql .= " ORDER BY a.date DESC, e.first_name ASC";
        
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $attRows = $stmt->fetchAll();

        if ($is_admin_or_manager && (!$date || $date === date('Y-m-d'))) {
            evaluateMissedAttendanceAlertsForTenant($pdo, $tenant_id, $user_context['user_id'] ?? null, $user_context['role'] ?? null);
        }

        echo json_encode(["success" => true, "data" => $attRows]);
        break;

    case 'POST':
        $action = strtolower(trim((string)($_GET['action'] ?? '')));
        $input = json_decode(file_get_contents("php://input"), true);

        if ($action === 'daily_report_config') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "HR/Manager access required to configure daily report settings."]);
                exit;
            }
            $reqUpdates = max(0, min(24, intval($input['required_work_updates'] ?? 4)));
            $headerNote = trim((string)($input['header_note'] ?? ''));
            if ($headerNote === '') {
                $headerNote = "(Total Work updates required - {$reqUpdates} (including logout))";
            }
            $showWu = !empty($input['show_work_updates']) ? 1 : 0;
            $halfDaySingle = !empty($input['half_day_on_single_update']) ? 1 : 0;
            $includeAbsent = !empty($input['include_absent']) ? 1 : 0;
            $shortNames = !empty($input['short_names']) ? 1 : 0;
            $timeFormat = in_array(($input['time_format'] ?? '12h'), ['12h', '24h'], true) ? $input['time_format'] : '12h';

            // Ensure settings row exists first
            getTenantAttendanceSettingsRow($pdo, $tenant_id);
            $upd = $pdo->prepare("UPDATE hrms_attendance_settings
                SET daily_report_required_updates = ?,
                    daily_report_note = ?,
                    daily_report_show_work_updates = ?,
                    daily_report_half_day_single_update = ?,
                    daily_report_include_absent = ?,
                    daily_report_short_names = ?,
                    daily_report_time_format = ?
                WHERE tenant_id = ?");
            $upd->execute([$reqUpdates, $headerNote, $showWu, $halfDaySingle, $includeAbsent, $shortNames, $timeFormat, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Daily HR report configuration saved.",
            ]);
            exit;
        }
        
        // Support bulk attendance
        $entries = $input['entries'] ?? null;
        
        if ($entries && is_array($entries)) {
            // Bulk insert restricted to Admin/Manager
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode([
                    "success" => false,
                    "code" => "REGULARIZATION_REQUIRED",
                    "error" => "Direct bulk attendance edits are restricted to HR/Managers. Please submit an Attendance Regularization request."
                ]);
                exit;
            }
            $default_date = $input['date'] ?? date('Y-m-d');
            $inserted = 0;
            
            $actor = resolveAttendanceActorMeta($pdo, $user_context, $input, null);
            $batchSource = $actor['source'];
            $batchUserId = $actor['user_id'];
            $batchUserName = $actor['user_name'];
            $batchDevice = $actor['punch_device'];

            // Prepare lookups for employee code or email if employee_id not provided
            $findEmp = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND (emp_code = ? OR biometric_id = ? OR email = ?) LIMIT 1");
            
            $check = $pdo->prepare("SELECT id, status, clock_in, clock_out, remarks FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? LIMIT 1");
            $insert = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)");
            $update = $pdo->prepare("UPDATE hrms_attendance SET status = ?, clock_in = ?, clock_out = ?, working_hours = ?, remarks = ?, source = ?, marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = ? WHERE employee_id = ? AND date = ? AND tenant_id = ?");
            
            $skippedEmpty = 0;
            $skippedUnchanged = 0;
            foreach ($entries as $entry) {
                $emp_id = $entry['employee_id'] ?? null;
                
                // If employee_id is not specified directly, try resolving from emp_code, biometric_id, or email
                if (!$emp_id && (!empty($entry['emp_code']) || !empty($entry['biometric_id']) || !empty($entry['email']))) {
                    $code = $entry['emp_code'] ?? ($entry['biometric_id'] ?? '');
                    $bio = $entry['biometric_id'] ?? $code;
                    $mail = $entry['email'] ?? '';
                    $findEmp->execute([$tenant_id, $code, $bio, $mail]);
                    $emp_id = $findEmp->fetchColumn();
                }

                if (!$emp_id) {
                    continue; // Skip unknown employee row
                }

                $status = trim((string)($entry['status'] ?? ''));
                if ($status === '') {
                    // Never silently coerce unmarked employees to Present
                    $skippedEmpty++;
                    continue;
                }

                $entry_date = !empty($entry['date']) ? $entry['date'] : $default_date;
                $rawClockIn = trim((string)($entry['clock_in'] ?? ''));
                $rawClockOut = trim((string)($entry['clock_out'] ?? ''));
                $clock_in = ($rawClockIn !== '' && $rawClockIn !== '--:--' && $rawClockIn !== '--:-- --') ? $rawClockIn : null;
                $clock_out = ($rawClockOut !== '' && $rawClockOut !== '--:--' && $rawClockOut !== '--:-- --') ? $rawClockOut : null;
                $remarks = trim((string)($entry['remarks'] ?? ''));
                
                $working_hours = $entry['working_hours'] ?? null;
                if ($working_hours === null && $clock_in && $clock_out) {
                    try {
                        $in = new DateTime($clock_in);
                        $out = new DateTime($clock_out);
                        $diff = $in->diff($out);
                        $working_hours = round($diff->h + ($diff->i / 60), 2);
                    } catch (Exception $e) {}
                }
                
                $check->execute([$emp_id, $entry_date, $tenant_id]);
                $existingRow = $check->fetch(PDO::FETCH_ASSOC);
                if ($existingRow) {
                    $sameStatus = trim((string)($existingRow['status'] ?? '')) === $status;
                    $sameIn = normalizeAttendanceTimeHHMM($existingRow['clock_in'] ?? '') === normalizeAttendanceTimeHHMM($clock_in ?? '');
                    $sameOut = normalizeAttendanceTimeHHMM($existingRow['clock_out'] ?? '') === normalizeAttendanceTimeHHMM($clock_out ?? '');
                    $sameRemarks = trim((string)($existingRow['remarks'] ?? '')) === $remarks;
                    if ($sameStatus && $sameIn && $sameOut && $sameRemarks) {
                        // Preserve original audit fields (mobile app / biometric / earlier manual mark)
                        $skippedUnchanged++;
                        continue;
                    }
                    $update->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $batchSource, $batchUserId, $batchUserName, $batchDevice, $emp_id, $entry_date, $tenant_id]);
                } else {
                    $insert->execute([$emp_id, $entry_date, $status, $clock_in, $clock_out, $working_hours, $remarks, $batchSource, $batchUserId, $batchUserName, $batchDevice, $tenant_id]);
                }
                $inserted++;
            }
            
            echo json_encode([
                "success" => true,
                "message" => "$inserted attendance record(s) saved" . ($skippedUnchanged > 0 ? " ($skippedUnchanged unchanged skipped)" : "") . ".",
                "count" => $inserted,
                "skipped_unchanged" => $skippedUnchanged,
                "skipped_empty" => $skippedEmpty
            ]);
        } else {
            // Single entry (supports ESS and Admin/Manager self-punch via employee_id='me', self_punch=true, or punch_type)
            $employee_id = $input['employee_id'] ?? null;
            $isSelfPunch = !$is_admin_or_manager
                || !empty($input['self_punch'])
                || !empty($input['punch_type'])
                || strtolower(trim((string)$employee_id)) === 'me'
                || empty($employee_id);

            if (!$is_admin_or_manager || strtolower(trim((string)$employee_id)) === 'me' || empty($employee_id)) {
                if (!$current_emp_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "No employee record linked to your user account."]);
                    exit;
                }
                $employee_id = $current_emp_id;
            }

            $date = $input['date'] ?? date('Y-m-d');
            $status = $input['status'] ?? 'Present';
            $clock_in = $input['clock_in'] ?? null;
            $clock_out = $input['clock_out'] ?? null;
            $remarks = $input['remarks'] ?? '';

            if (!$employee_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Employee ID is required."]);
                exit;
            }

            // Check if record already exists for this employee on this date
            $check = $pdo->prepare("SELECT * FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? LIMIT 1");
            $check->execute([$employee_id, $date, $tenant_id]);
            $existing = $check->fetch(PDO::FETCH_ASSOC);

            if ($isSelfPunch) {
                $settings = getTenantAttendanceSettingsRow($pdo, $tenant_id);
                $empModSettings = function_exists('getEmployeeModuleSettings')
                    ? getEmployeeModuleSettings($pdo, $tenant_id, intval($employee_id))
                    : ['geofence_exempt' => false, 'wfh_allowed_override' => 'inherit'];
                $geofenceEnabled = !empty($settings['geofence_enabled']) && empty($empModSettings['geofence_exempt']);
                $defaultRadiusM = max(10, intval($settings['geofence_radius_meters'] ?? 100));
                $wfhOverride = $empModSettings['wfh_allowed_override'] ?? 'inherit';
                $allowWfh = $wfhOverride === 'allow'
                    ? true
                    : ($wfhOverride === 'block' ? false : (!array_key_exists('allow_wfh', $settings) || !empty($settings['allow_wfh'])));
                $wfhRequiresApproval = ($wfhOverride === 'allow') ? false : !empty($settings['wfh_requires_approval']);

                $punchType = strtolower(trim((string)($input['punch_type'] ?? '')));
                if (!in_array($punchType, ['in', 'out'], true)) {
                    $punchType = ($existing && !empty($existing['clock_in']) && !empty($clock_out)) ? 'out' : 'in';
                }

                $workMode = strtolower(trim((string)($input['work_mode'] ?? '')));
                if ($punchType === 'out' && $existing && !empty($existing['work_mode'])) {
                    $workMode = strtolower(trim((string)$existing['work_mode']));
                }
                if ($workMode === '') {
                    $workMode = 'office';
                }
                if (!in_array($workMode, ['office', 'wfh'], true)) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid work mode. Select Office or WFH."]);
                    exit;
                }

                if ($punchType === 'in' && $workMode === 'wfh' && !$allowWfh) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Work From Home (WFH) clock-in is disabled by your organization settings."]);
                    exit;
                }

                if ($punchType === 'in' && $workMode === 'wfh' && $wfhRequiresApproval && !hasApprovedWfhForDate($pdo, $tenant_id, $employee_id, $date)) {
                    http_response_code(403);
                    echo json_encode([
                        "success" => false,
                        "code" => "WFH_APPROVAL_REQUIRED",
                        "error" => "WFH requires manager pre-approval for {$date}. Please submit a WFH request first and wait for approval."
                    ]);
                    exit;
                }

                $lat = (isset($input['latitude']) && is_numeric($input['latitude'])) ? round(floatval($input['latitude']), 7) : null;
                $lng = (isset($input['longitude']) && is_numeric($input['longitude'])) ? round(floatval($input['longitude']), 7) : null;
                $addr = isset($input['address']) ? mb_substr(trim((string)$input['address']), 0, 255) : null;
                if ($addr === '') $addr = null;

                $office = getEmployeeAssignedOffice($pdo, $tenant_id, $employee_id, $existing['office_id'] ?? null);
                $officeId = ($workMode === 'office' && $office) ? intval($office['id']) : ($existing['office_id'] ? intval($existing['office_id']) : null);
                $distanceM = null;
                $allowedRadiusM = $defaultRadiusM;

                $hasOfficeCoords = $office
                    && isset($office['latitude'], $office['longitude'])
                    && is_numeric($office['latitude']) && is_numeric($office['longitude'])
                    && (abs(floatval($office['latitude'])) > 0.0001 || abs(floatval($office['longitude'])) > 0.0001);

                if ($hasOfficeCoords) {
                    $allowedRadiusM = (!empty($office['radius_meters']) && intval($office['radius_meters']) > 0)
                        ? intval($office['radius_meters'])
                        : $defaultRadiusM;
                    if ($lat !== null && $lng !== null) {
                        $distanceM = intval(round(calculateDistanceMeters($lat, $lng, $office['latitude'], $office['longitude'])));
                    }
                }

                // Strictly enforce office radius whenever From Office is selected and an office with GPS coordinates exists OR geofence is enabled (unless employee is geofence-exempt)
                if ($workMode === 'office' && empty($empModSettings['geofence_exempt']) && ($geofenceEnabled || $hasOfficeCoords)) {
                    if (!$office || !$hasOfficeCoords) {
                        http_response_code(400);
                        echo json_encode([
                            "success" => false,
                            "code" => "NO_OFFICE_ASSIGNED",
                            "error" => "No office location with GPS coordinates is assigned to your profile. Please ask HR/Admin to assign an office" . ($allowWfh ? ", or select Work From Home." : ".")
                        ]);
                        exit;
                    }
                    if ($lat === null || $lng === null) {
                        http_response_code(400);
                        echo json_encode([
                            "success" => false,
                            "code" => "LOCATION_REQUIRED",
                            "error" => "GPS location is required to clock " . ($punchType === 'out' ? 'out' : 'in') . " from office. Please enable location access and try again."
                        ]);
                        exit;
                    }
                    if ($distanceM > $allowedRadiusM) {
                        http_response_code(403);
                        echo json_encode([
                            "success" => false,
                            "code" => "OUTSIDE_GEOFENCE",
                            "error" => "You are {$distanceM}m away from {$office['name']}. You must be within {$allowedRadiusM}m to clock " . ($punchType === 'out' ? 'out' : 'in') . ".",
                            "distance_meters" => $distanceM,
                            "allowed_radius_meters" => $allowedRadiusM,
                            "office_name" => $office['name']
                        ]);
                        exit;
                    }
                }

                $effectiveShift = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $employee_id, $date, $settings);
                $actor = resolveAttendanceActorMeta($pdo, $user_context, $input, null);
                $punchSource = ($actor['client_type'] === 'mobile') ? 'mobile_app' : 'web_self_punch';
                $punchUserId = $actor['user_id'];
                $punchUserName = $actor['user_name'];
                $punchDevice = $actor['punch_device'];

                $clockInTrim = trim((string)($clock_in ?? ''));
                $clockOutTrim = trim((string)($clock_out ?? ''));

                if ($punchType === 'in') {
                    // Always record a valid server time fallback on self clock-in so Present never saves with empty Clock In
                    if ($clockInTrim === '' || $clockInTrim === '00:00:00') {
                        $clockInTrim = date('H:i:s');
                    }
                    $clock_in = $clockInTrim;
                    $calc = computeSelfPunchStatusAndHours($clock_in, null, $effectiveShift, 'in', $existing['status'] ?? null);
                    $punchStatus = $calc['status'];
                    $defaultNote = $workMode === 'wfh' ? 'WFH self clock-in' : 'Office self clock-in';
                    if (!empty($calc['auto_note'])) $defaultNote .= ' · ' . $calc['auto_note'];
                    $finalRemarks = $remarks !== '' ? $remarks : $defaultNote;
                    if ($existing) {
                        $stmt = $pdo->prepare("UPDATE hrms_attendance
                            SET status = ?, work_mode = ?, office_id = ?, clock_in = ?, clock_in_lat = ?, clock_in_lng = ?, clock_in_distance_m = ?, clock_in_address = ?, remarks = ?,
                                source = ?, marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = ?
                            WHERE id = ? AND tenant_id = ?");
                        $stmt->execute([$punchStatus, $workMode, $officeId, $clock_in, $lat, $lng, $distanceM, $addr, $finalRemarks, $punchSource, $punchUserId, $punchUserName, $punchDevice, $existing['id'], $tenant_id]);
                        notifyHrOnEmployeeClockIn($pdo, $tenant_id, $employee_id, $punchStatus, $workMode, $clock_in, $office['name'] ?? null, $distanceM);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked in (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ") · {$punchStatus}.",
                            "status" => $punchStatus,
                            "clock_in" => $clock_in,
                            "shift_name" => $effectiveShift['shift_name'] ?? 'Default Shift',
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null,
                            "source" => $punchSource,
                            "marked_by_name" => $punchUserName,
                            "punch_device" => $punchDevice
                        ]);
                    } else {
                        $stmt = $pdo->prepare("INSERT INTO hrms_attendance
                            (employee_id, date, status, work_mode, office_id, clock_in, clock_in_lat, clock_in_lng, clock_in_distance_m, clock_in_address, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)");
                        $stmt->execute([$employee_id, $date, $punchStatus, $workMode, $officeId, $clock_in, $lat, $lng, $distanceM, $addr, $finalRemarks, $punchSource, $punchUserId, $punchUserName, $punchDevice, $tenant_id]);
                        $newPunchId = $pdo->lastInsertId();
                        notifyHrOnEmployeeClockIn($pdo, $tenant_id, $employee_id, $punchStatus, $workMode, $clock_in, $office['name'] ?? null, $distanceM);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked in (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ") · {$punchStatus}.",
                            "id" => $newPunchId,
                            "status" => $punchStatus,
                            "clock_in" => $clock_in,
                            "shift_name" => $effectiveShift['shift_name'] ?? 'Default Shift',
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null,
                            "source" => $punchSource,
                            "marked_by_name" => $punchUserName,
                            "punch_device" => $punchDevice
                        ]);
                    }
                } else {
                    if ($clockOutTrim === '' || $clockOutTrim === '00:00:00') {
                        $clockOutTrim = date('H:i:s');
                    }
                    $clock_out = $clockOutTrim;
                    $effectiveClockIn = ($existing && !empty($existing['clock_in']))
                        ? $existing['clock_in']
                        : (($clockInTrim !== '' && $clockInTrim !== '00:00:00') ? $clockInTrim : $clock_out);
                    $calcOut = computeSelfPunchStatusAndHours($effectiveClockIn, $clock_out, $effectiveShift, 'out', $existing['status'] ?? null);
                    $effectiveStatus = $calcOut['status'];
                    $working_hours = isset($input['working_hours']) && $input['working_hours'] !== '' ? floatval($input['working_hours']) : $calcOut['working_hours'];
                    $defaultOutNote = $workMode === 'wfh' ? 'WFH self clock-out' : 'Office self clock-out';
                    $finalRemarks = ($existing && !empty($existing['remarks']))
                        ? ($calcOut['status'] === 'Half Day' ? ($existing['remarks'] . ' · Auto Half Day (< ' . ($effectiveShift['half_day_hours'] ?? 4.5) . 'h)') : $existing['remarks'])
                        : ($remarks !== '' ? $remarks : $defaultOutNote);

                    if ($existing) {
                        $stmt = $pdo->prepare("UPDATE hrms_attendance
                            SET status = ?, work_mode = COALESCE(work_mode, ?), office_id = COALESCE(office_id, ?), clock_in = COALESCE(clock_in, ?), clock_out = ?, clock_out_lat = ?, clock_out_lng = ?, clock_out_distance_m = ?, clock_out_address = ?, working_hours = ?, remarks = ?,
                                source = COALESCE(source, ?), marked_by_user_id = COALESCE(marked_by_user_id, ?), marked_by_name = COALESCE(marked_by_name, ?), marked_at = NOW(), punch_device = COALESCE(punch_device, ?)
                            WHERE id = ? AND tenant_id = ?");
                        $stmt->execute([$effectiveStatus, $workMode, $officeId, $effectiveClockIn, $clock_out, $lat, $lng, $distanceM, $addr, $working_hours, $finalRemarks, $punchSource, $punchUserId, $punchUserName, $punchDevice, $existing['id'], $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked out (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ") · {$effectiveStatus}.",
                            "status" => $effectiveStatus,
                            "clock_in" => $effectiveClockIn,
                            "clock_out" => $clock_out,
                            "working_hours" => $working_hours,
                            "shift_name" => $effectiveShift['shift_name'] ?? 'Default Shift',
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null,
                            "source" => $punchSource,
                            "marked_by_name" => $punchUserName,
                            "punch_device" => $punchDevice
                        ]);
                    } else {
                        $stmt = $pdo->prepare("INSERT INTO hrms_attendance
                            (employee_id, date, status, work_mode, office_id, clock_in, clock_out, clock_out_lat, clock_out_lng, clock_out_distance_m, clock_out_address, working_hours, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)");
                        $stmt->execute([$employee_id, $date, $effectiveStatus, $workMode, $officeId, $effectiveClockIn, $clock_out, $lat, $lng, $distanceM, $addr, $working_hours, $finalRemarks, $punchSource, $punchUserId, $punchUserName, $punchDevice, $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked out (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ") · {$effectiveStatus}.",
                            "id" => $pdo->lastInsertId(),
                            "status" => $effectiveStatus,
                            "clock_in" => $effectiveClockIn,
                            "clock_out" => $clock_out,
                            "working_hours" => $working_hours,
                            "shift_name" => $effectiveShift['shift_name'] ?? 'Default Shift',
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null,
                            "source" => $punchSource,
                            "marked_by_name" => $punchUserName,
                            "punch_device" => $punchDevice
                        ]);
                    }
                }
                exit;
            }

            $actor = resolveAttendanceActorMeta($pdo, $user_context, $input, null);
            $clock_in = trim((string)($clock_in ?? '')) !== '' ? trim((string)$clock_in) : null;
            $clock_out = trim((string)($clock_out ?? '')) !== '' ? trim((string)$clock_out) : null;

            $working_hours = $input['working_hours'] ?? null;
            if ($working_hours === null && $clock_in && $clock_out) {
                try {
                    $in = new DateTime($clock_in);
                    $out = new DateTime($clock_out);
                    $diff = $in->diff($out);
                    $working_hours = round($diff->h + ($diff->i / 60), 2);
                } catch (Exception $e) {}
            }

            if ($existing) {
                $stmt = $pdo->prepare("UPDATE hrms_attendance SET status = ?, clock_in = ?, clock_out = ?, working_hours = ?, remarks = ?, source = ?, marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $actor['source'], $actor['user_id'], $actor['user_name'], $actor['punch_device'], $existing['id'], $tenant_id]);
                echo json_encode(["success" => true, "message" => "Attendance updated."]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)");
                $stmt->execute([$employee_id, $date, $status, $clock_in, $clock_out, $working_hours, $remarks, $actor['source'], $actor['user_id'], $actor['user_name'], $actor['punch_device'], $tenant_id]);
                echo json_encode(["success" => true, "message" => "Attendance marked.", "id" => $pdo->lastInsertId()]);
            }
        }
        break;

    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;
        
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Attendance ID is required."]);
            exit;
        }

        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode([
                "success" => false,
                "code" => "REGULARIZATION_REQUIRED",
                "error" => "Direct attendance edits are restricted to HR/Managers. Please submit an Attendance Regularization request."
            ]);
            exit;
        }
        
        $actor = resolveAttendanceActorMeta($pdo, $user_context, $input ?? [], null);
        $status = $input['status'] ?? null;
        $clock_in = isset($input['clock_in']) && trim((string)$input['clock_in']) !== '' ? trim((string)$input['clock_in']) : null;
        $clock_out = isset($input['clock_out']) && trim((string)$input['clock_out']) !== '' ? trim((string)$input['clock_out']) : null;
        $remarks = $input['remarks'] ?? null;
        
        // Calculate working hours if both clock_in and clock_out are provided
        $working_hours = null;
        if ($clock_in && $clock_out) {
            $in = new DateTime($clock_in);
            $out = new DateTime($clock_out);
            $diff = $in->diff($out);
            $working_hours = round($diff->h + ($diff->i / 60), 2);
        }
        
        $stmt = $pdo->prepare("UPDATE hrms_attendance SET status = COALESCE(?, status), clock_in = COALESCE(?, clock_in), clock_out = COALESCE(?, clock_out), working_hours = COALESCE(?, working_hours), remarks = COALESCE(?, remarks), source = ?, marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = ? WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $actor['source'], $actor['user_id'], $actor['user_name'], $actor['punch_device'], $id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Attendance updated."]);
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to delete attendance records."]);
            exit;
        }
        $id = $_GET['id'] ?? null;
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Attendance ID is required."]);
            exit;
        }
        $stmt = $pdo->prepare("DELETE FROM hrms_attendance WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Attendance record deleted."]);
        break;
}
?>
