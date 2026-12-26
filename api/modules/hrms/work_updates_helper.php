<?php
// HRMS Work Updates Helper - Schema, Policy Evaluation & Overdue Notification Engine
if (file_exists(__DIR__ . '/shifts_helper.php')) {
    require_once __DIR__ . '/shifts_helper.php';
}
if (file_exists(__DIR__ . '/employee_settings_helper.php')) {
    require_once __DIR__ . '/employee_settings_helper.php';
}

if (!function_exists('ensureWorkUpdatesSchema')) {
    /**
     * Idempotently ensures hrms_work_update_settings and hrms_work_updates tables exist.
     */
    function ensureWorkUpdatesSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS hrms_work_update_settings (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    enabled TINYINT(1) NOT NULL DEFAULT 0,
                    interval_minutes INT NOT NULL DEFAULT 120,
                    is_mandatory TINYINT(1) NOT NULL DEFAULT 1,
                    require_text TINYINT(1) NOT NULL DEFAULT 1,
                    allow_media TINYINT(1) NOT NULL DEFAULT 1,
                    require_media TINYINT(1) NOT NULL DEFAULT 0,
                    allowed_media_types VARCHAR(32) NOT NULL DEFAULT 'image,video',
                    require_location TINYINT(1) NOT NULL DEFAULT 1,
                    work_start_time TIME NOT NULL DEFAULT '09:30:00',
                    work_end_time TIME NOT NULL DEFAULT '18:30:00',
                    working_days VARCHAR(64) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat',
                    applies_to VARCHAR(32) NOT NULL DEFAULT 'everyone',
                    notify_on_overdue TINYINT(1) NOT NULL DEFAULT 1,
                    grace_minutes INT NOT NULL DEFAULT 0,
                    require_clockin TINYINT(1) NOT NULL DEFAULT 1,
                    skip_on_leave_holiday TINYINT(1) NOT NULL DEFAULT 1,
                    updated_by INT DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uniq_wu_tenant (tenant_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            $pdo->exec("
                CREATE TABLE IF NOT EXISTS hrms_work_updates (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tenant_id INT NOT NULL,
                    user_id INT NOT NULL,
                    employee_id INT DEFAULT NULL,
                    note_text TEXT NULL,
                    media_path VARCHAR(512) NULL,
                    media_type VARCHAR(16) NULL,
                    media_name VARCHAR(255) NULL,
                    media_mime VARCHAR(128) NULL,
                    media_size BIGINT DEFAULT NULL,
                    latitude DECIMAL(10, 7) NULL,
                    longitude DECIMAL(10, 7) NULL,
                    accuracy FLOAT NULL,
                    address VARCHAR(500) NULL,
                    is_mandatory_snapshot TINYINT(1) NOT NULL DEFAULT 1,
                    interval_minutes_snapshot INT NOT NULL DEFAULT 120,
                    slot_label VARCHAR(64) NULL,
                    is_late TINYINT(1) NOT NULL DEFAULT 0,
                    source VARCHAR(32) NOT NULL DEFAULT 'web',
                    submitted_at DATETIME NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    KEY idx_wu_tenant_date (tenant_id, submitted_at),
                    KEY idx_wu_user_date (tenant_id, user_id, submitted_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $reqInCol = $pdo->query("SHOW COLUMNS FROM hrms_work_update_settings LIKE 'require_clockin'");
            if ($reqInCol && !$reqInCol->fetch()) {
                $pdo->exec("ALTER TABLE hrms_work_update_settings ADD COLUMN require_clockin TINYINT(1) NOT NULL DEFAULT 1 AFTER grace_minutes");
            }
            $skipLeaveCol = $pdo->query("SHOW COLUMNS FROM hrms_work_update_settings LIKE 'skip_on_leave_holiday'");
            if ($skipLeaveCol && !$skipLeaveCol->fetch()) {
                $pdo->exec("ALTER TABLE hrms_work_update_settings ADD COLUMN skip_on_leave_holiday TINYINT(1) NOT NULL DEFAULT 1 AFTER require_clockin");
            }
        } catch (\Throwable $e) {
            error_log('ensureWorkUpdatesSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('formatWorkUpdateIntervalLabel')) {
    function formatWorkUpdateIntervalLabel($minutes) {
        $mins = max(1, intval($minutes));
        if ($mins < 60) {
            return $mins === 1 ? 'Every 1 minute' : "Every {$mins} minutes";
        }
        $hrs = intdiv($mins, 60);
        $rem = $mins % 60;
        if ($rem === 0) {
            return $hrs === 1 ? 'Every 1 hour' : "Every {$hrs} hours";
        }
        return "Every {$hrs}h {$rem}m";
    }
}

if (!function_exists('getWorkUpdateSettings')) {
    function getWorkUpdateSettings($pdo, $tenant_id) {
        ensureWorkUpdatesSchema($pdo);
        $tid = intval($tenant_id ?: 1);

        $stmt = $pdo->prepare("SELECT * FROM hrms_work_update_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            try {
                $ins = $pdo->prepare("
                    INSERT INTO hrms_work_update_settings
                    (tenant_id, enabled, interval_minutes, is_mandatory, require_text, allow_media, require_media, allowed_media_types, require_location, work_start_time, work_end_time, working_days, applies_to, notify_on_overdue, grace_minutes, require_clockin, skip_on_leave_holiday)
                    VALUES (?, 0, 120, 1, 1, 1, 0, 'image,video', 1, '09:30:00', '18:30:00', 'Mon,Tue,Wed,Thu,Fri,Sat', 'everyone', 1, 0, 1, 1)
                ");
                $ins->execute([$tid]);
                $stmt->execute([$tid]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
            } catch (\Throwable $e) {
                $stmt->execute([$tid]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
            }
        }

        if (!$row) {
            $row = [
                'tenant_id' => $tid,
                'enabled' => 0,
                'interval_minutes' => 120,
                'is_mandatory' => 1,
                'require_text' => 1,
                'allow_media' => 1,
                'require_media' => 0,
                'allowed_media_types' => 'image,video',
                'require_location' => 1,
                'work_start_time' => '09:30:00',
                'work_end_time' => '18:30:00',
                'working_days' => 'Mon,Tue,Wed,Thu,Fri,Sat',
                'applies_to' => 'everyone',
                'notify_on_overdue' => 1,
                'grace_minutes' => 0,
                'require_clockin' => 1,
                'skip_on_leave_holiday' => 1,
            ];
        }

        return [
            'id' => isset($row['id']) ? intval($row['id']) : 0,
            'tenant_id' => intval($row['tenant_id']),
            'enabled' => (bool)intval($row['enabled']),
            'interval_minutes' => max(1, intval($row['interval_minutes'] ?? 120)),
            'interval_label' => formatWorkUpdateIntervalLabel($row['interval_minutes'] ?? 120),
            'is_mandatory' => (bool)intval($row['is_mandatory']),
            'require_text' => (bool)intval($row['require_text']),
            'allow_media' => (bool)intval($row['allow_media']),
            'require_media' => (bool)intval($row['require_media']),
            'allowed_media_types' => $row['allowed_media_types'] ?: 'image,video',
            'require_location' => (bool)intval($row['require_location']),
            'work_start_time' => substr($row['work_start_time'] ?: '09:30:00', 0, 5),
            'work_end_time' => substr($row['work_end_time'] ?: '18:30:00', 0, 5),
            'working_days' => $row['working_days'] ?: 'Mon,Tue,Wed,Thu,Fri,Sat',
            'applies_to' => $row['applies_to'] ?: 'everyone',
            'notify_on_overdue' => (bool)intval($row['notify_on_overdue']),
            'grace_minutes' => max(0, intval($row['grace_minutes'] ?? 0)),
            'require_clockin' => array_key_exists('require_clockin', $row) ? (bool)intval($row['require_clockin']) : true,
            'skip_on_leave_holiday' => array_key_exists('skip_on_leave_holiday', $row) ? (bool)intval($row['skip_on_leave_holiday']) : true,
        ];
    }
}

if (!function_exists('getUserWorkDayAttendanceContext')) {
    /**
     * Checks today's (or target date's) clock-in, clock-out, approved leave, and holiday status for a user.
     */
    function getUserWorkDayAttendanceContext($pdo, $tenant_id, $userId, $dateStr = null) {
        $tid = intval($tenant_id ?: 1);
        $uid = intval($userId);
        $date = $dateStr ?: date('Y-m-d');

        $ctx = [
            'employee_id' => null,
            'date' => $date,
            'on_leave' => false,
            'leave_reason' => null,
            'is_holiday' => false,
            'holiday_name' => null,
            'is_absent' => false,
            'is_week_off' => false,
            'clocked_in' => false,
            'clocked_out' => false,
            'clock_in_time' => null,
            'clock_out_time' => null,
            'clock_in_ts' => null,
            'clock_out_ts' => null,
            'attendance_status' => null,
            'is_marked_present' => false,
        ];

        try {
            // Check company holiday first (applies across the tenant)
            $holStmt = $pdo->prepare("SELECT name FROM hrms_holidays WHERE tenant_id = ? AND date = ? LIMIT 1");
            $holStmt->execute([$tid, $date]);
            $holName = $holStmt->fetchColumn();
            if ($holName !== false) {
                $ctx['is_holiday'] = true;
                $ctx['holiday_name'] = (string)$holName;
            }

            // Lookup linked employee profile
            $empStmt = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND user_id = ? LIMIT 1");
            $empStmt->execute([$tid, $uid]);
            $empId = intval($empStmt->fetchColumn());
            if ($empId <= 0) {
                return $ctx;
            }
            $ctx['employee_id'] = $empId;

            // Check attendance record for this date
            $attStmt = $pdo->prepare("
                SELECT status, clock_in, clock_out
                FROM hrms_attendance
                WHERE tenant_id = ? AND employee_id = ? AND date = ?
                LIMIT 1
            ");
            $attStmt->execute([$tid, $empId, $date]);
            $attRow = $attStmt->fetch(PDO::FETCH_ASSOC);

            if ($attRow) {
                $st = trim((string)($attRow['status'] ?? ''));
                $ctx['attendance_status'] = $st !== '' ? $st : null;
                $ciRaw = trim((string)($attRow['clock_in'] ?? ''));
                $coRaw = trim((string)($attRow['clock_out'] ?? ''));

                $hasCi = ($ciRaw !== '' && $ciRaw !== '00:00:00' && $ciRaw !== '00:00');
                $hasCo = ($hasCi && $coRaw !== '' && $coRaw !== '00:00:00' && $coRaw !== '00:00');

                if ($hasCi) {
                    $ctx['clocked_in'] = true;
                    $ctx['clock_in_time'] = substr($ciRaw, 0, 8);
                    $ciTs = strtotime(strlen($ciRaw) > 8 ? $ciRaw : ($date . ' ' . $ciRaw));
                    if ($ciTs !== false) $ctx['clock_in_ts'] = $ciTs;
                }
                if ($hasCo) {
                    $ctx['clocked_out'] = true;
                    $ctx['clock_out_time'] = substr($coRaw, 0, 8);
                    $coTs = strtotime(strlen($coRaw) > 8 ? $coRaw : ($date . ' ' . $coRaw));
                    if ($coTs !== false) $ctx['clock_out_ts'] = $coTs;
                }

                $stLower = strtolower($st);
                if (in_array($stLower, ['on leave', 'leave'], true)) {
                    $ctx['on_leave'] = true;
                } elseif ($stLower === 'holiday') {
                    $ctx['is_holiday'] = true;
                } elseif ($stLower === 'absent') {
                    $ctx['is_absent'] = true;
                } elseif (in_array($stLower, ['week off', 'week_off', 'weekly off'], true)) {
                    $ctx['is_week_off'] = true;
                } elseif (in_array($stLower, ['present', 'late', 'half day', 'half-day', 'wfh'], true)) {
                    $ctx['is_marked_present'] = true;
                }
            }

            // Check approved leave request covering this date
            $lvStmt = $pdo->prepare("
                SELECT lt.name AS leave_type_name
                FROM hrms_leave_requests lr
                LEFT JOIN hrms_leave_types lt ON lr.leave_type_id = lt.id
                WHERE lr.tenant_id = ?
                  AND lr.employee_id = ?
                  AND lr.status = 'Approved'
                  AND ? BETWEEN lr.from_date AND lr.to_date
                LIMIT 1
            ");
            $lvStmt->execute([$tid, $empId, $date]);
            $lvRow = $lvStmt->fetch(PDO::FETCH_ASSOC);
            if ($lvRow) {
                $ctx['on_leave'] = true;
                $ctx['leave_reason'] = $lvRow['leave_type_name'] ?: 'Approved Leave';
            }
        } catch (\Throwable $e) {
            error_log('getUserWorkDayAttendanceContext error: ' . $e->getMessage());
        }

        return $ctx;
    }
}

if (!function_exists('isWorkUpdateApplicableToRole')) {
    function isWorkUpdateApplicableToRole($role, $appliesTo) {
        if ($role === 'Superadmin') return false;
        $scope = $appliesTo ?: 'everyone';
        if ($scope === 'employees_only') {
            return in_array($role, ['Employee', 'Sales Associate'], true);
        }
        if ($scope === 'staff_and_managers') {
            return in_array($role, ['Manager', 'Employee', 'Sales Associate'], true);
        }
        // 'everyone': Admin, Manager, Sales Associate, Employee
        return in_array($role, ['Admin', 'Manager', 'Employee', 'Sales Associate'], true);
    }
}

if (!function_exists('isWithinWorkUpdateWindow')) {
    function isWithinWorkUpdateWindow($settings, $nowTs = null) {
        $ts = $nowTs ?: time();
        $dayShort = date('D', $ts); // Mon..Sun
        $daysRaw = array_filter(array_map('trim', explode(',', $settings['working_days'] ?? 'Mon,Tue,Wed,Thu,Fri,Sat')));
        if (!empty($daysRaw) && !in_array($dayShort, $daysRaw, true)) {
            return [
                'within' => false,
                'shift_start_ts' => null,
                'shift_end_ts' => null,
                'reason' => 'non_working_day',
            ];
        }

        $todayStr = date('Y-m-d', $ts);
        $startStr = $settings['work_start_time'] ?: '09:30';
        $endStr = $settings['work_end_time'] ?: '18:30';
        if (strlen($startStr) === 5) $startStr .= ':00';
        if (strlen($endStr) === 5) $endStr .= ':00';

        $startTs = strtotime("$todayStr $startStr");
        $endTs = strtotime("$todayStr $endStr");
        if (!$startTs || !$endTs) {
            return ['within' => true, 'shift_start_ts' => strtotime("$todayStr 09:30:00"), 'shift_end_ts' => strtotime("$todayStr 18:30:00"), 'reason' => 'ok'];
        }

        // Support overnight shift if end < start, otherwise same day
        if ($endTs <= $startTs) {
            // If current time is after start today OR before end today
            $curTime = date('H:i:s', $ts);
            if ($curTime >= $startStr) {
                $endTs += 86400;
            } elseif ($curTime <= $endStr) {
                $startTs -= 86400;
            } else {
                return [
                    'within' => false,
                    'shift_start_ts' => $startTs,
                    'shift_end_ts' => $endTs,
                    'reason' => 'outside_hours',
                ];
            }
            return [
                'within' => true,
                'shift_start_ts' => $startTs,
                'shift_end_ts' => $endTs,
                'reason' => 'ok',
            ];
        }

        $within = ($ts >= $startTs && $ts <= $endTs);
        return [
            'within' => $within,
            'shift_start_ts' => $startTs,
            'shift_end_ts' => $endTs,
            'reason' => $within ? 'ok' : 'outside_hours',
        ];
    }
}

if (!function_exists('emitWorkUpdateOverdueNotification')) {
    function emitWorkUpdateOverdueNotification($pdo, $tenant_id, $userId, $settings, $minutesOverdue = 0) {
        if (!$userId) return false;
        try {
            $tid = intval($tenant_id ?: 1);
            $uid = intval($userId);
            $dedupMinutes = max(5, min(intval($settings['interval_minutes'] ?? 120), 1440));

            // Deduplicate within current interval window so user gets one reminder per missed cycle
            $chk = $pdo->prepare("
                SELECT id FROM notifications
                WHERE user_id = ?
                  AND tenant_id = ?
                  AND type = 'work_update_due'
                  AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
                LIMIT 1
            ");
            $chk->execute([$uid, $tid, $dedupMinutes]);
            if ($chk->fetchColumn()) {
                return false;
            }

            $isMandatory = !empty($settings['is_mandatory']);
            $intervalLabel = $settings['interval_label'] ?? formatWorkUpdateIntervalLabel($settings['interval_minutes'] ?? 120);
            $reqs = [];
            if (!empty($settings['require_text'])) $reqs[] = 'progress note';
            if (!empty($settings['require_media'])) $reqs[] = 'photo/video';
            if (!empty($settings['require_location'])) $reqs[] = 'GPS location';
            $reqText = !empty($reqs) ? (' Required: ' . implode(', ', $reqs) . '.') : '';

            $title = $isMandatory ? 'Mandatory Work Update Due' : 'Work Update Reminder';
            $overdueSuffix = $minutesOverdue > 0 ? " ({$minutesOverdue}m overdue)" : '';
            $message = "Your periodic work update ({$intervalLabel}) is due{$overdueSuffix}.{$reqText} Tap to submit now.";

            $ins = $pdo->prepare("
                INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                VALUES (?, ?, 'work_update_due', ?, ?, '/feature/hrms/work-updates', 'hrms_work_update_slot', NULL, 0, NOW())
            ");
            $ins->execute([$tid, $uid, $title, $message]);
            return true;
        } catch (\Throwable $e) {
            error_log('emitWorkUpdateOverdueNotification error: ' . $e->getMessage());
            return false;
        }
    }
}

if (!function_exists('markWorkUpdateNotificationsRead')) {
    function markWorkUpdateNotificationsRead($pdo, $tenant_id, $userId) {
        if (!$userId) return;
        try {
            $stmt = $pdo->prepare("
                UPDATE notifications
                SET is_read = 1, read_at = NOW()
                WHERE user_id = ? AND tenant_id = ? AND type = 'work_update_due' AND is_read = 0
            ");
            $stmt->execute([intval($userId), intval($tenant_id ?: 1)]);
        } catch (\Throwable $e) {
            // Non-fatal
        }
    }
}

if (!function_exists('computeUserWorkUpdateStatus')) {
    function computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings = null, $emitNotification = true) {
        ensureWorkUpdatesSchema($pdo);
        $tid = intval($tenant_id ?: 1);
        $uid = intval($userId);

        if (!$settings) {
            $settings = getWorkUpdateSettings($pdo, $tid);
        }

        $nowTs = time();
        $todayDate = date('Y-m-d', $nowTs);
        $isApplicable = isWorkUpdateApplicableToRole($userRole, $settings['applies_to'] ?? 'everyone');

        // Fetch today's updates count + latest update (even outside hours or when disabled)
        $cntStmt = $pdo->prepare("
            SELECT COUNT(*) FROM hrms_work_updates
            WHERE tenant_id = ? AND user_id = ? AND DATE(submitted_at) = ?
        ");
        $cntStmt->execute([$tid, $uid, $todayDate]);
        $todayCount = intval($cntStmt->fetchColumn());

        $lastStmt = $pdo->prepare("
            SELECT * FROM hrms_work_updates
            WHERE tenant_id = ? AND user_id = ?
            ORDER BY submitted_at DESC, id DESC
            LIMIT 1
        ");
        $lastStmt->execute([$tid, $uid]);
        $lastRow = $lastStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        if ($lastRow && !empty($lastRow['media_path']) && strpos($lastRow['media_path'], 'http') !== 0) {
            $lastRow['media_url'] = $lastRow['media_path'];
        }

        $dayCtx = getUserWorkDayAttendanceContext($pdo, $tid, $uid, $todayDate);
        $empModSettings = (!empty($dayCtx['employee_id']) && function_exists('getEmployeeModuleSettings'))
            ? getEmployeeModuleSettings($pdo, $tid, intval($dayCtx['employee_id']))
            : ['work_updates_exempt' => false, 'work_update_interval_override' => null];
        if (!empty($empModSettings['work_update_interval_override'])) {
            $settings['interval_minutes'] = intval($empModSettings['work_update_interval_override']);
            $settings['interval_label'] = formatWorkUpdateIntervalLabel($settings['interval_minutes']);
        }
        $empShift = null;
        $effectiveWindowSettings = $settings;
        if (!empty($dayCtx['employee_id']) && function_exists('getEmployeeEffectiveShiftForDate')) {
            ensureHrmsShiftsSchema($pdo);
            $empShift = getEmployeeEffectiveShiftForDate($pdo, $tid, intval($dayCtx['employee_id']), $todayDate, [
                'shift_start' => ($settings['work_start_time'] ?: '09:30') . ':00',
                'shift_end' => ($settings['work_end_time'] ?: '18:30') . ':00',
            ]);
            if (!empty($empShift['shift_id'])) {
                $effectiveWindowSettings['work_start_time'] = substr((string)$empShift['shift_start'], 0, 5);
                $effectiveWindowSettings['work_end_time'] = substr((string)$empShift['shift_end'], 0, 5);
                $offs = array_filter(array_map('trim', explode(',', (string)($empShift['weekly_offs'] ?? 'Sun'))));
                $allWeekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                $effectiveWindowSettings['working_days'] = implode(',', array_values(array_diff($allWeekDays, $offs)));
            }
        }
        $window = isWithinWorkUpdateWindow($effectiveWindowSettings, $nowTs);
        $requireClockin = !array_key_exists('require_clockin', $settings) || !empty($settings['require_clockin']);
        $skipOnLeaveHoliday = !array_key_exists('skip_on_leave_holiday', $settings) || !empty($settings['skip_on_leave_holiday']);

        $intervalSec = max(60, intval($settings['interval_minutes']) * 60);
        $graceSec = max(0, intval($settings['grace_minutes']) * 60);

        $isDue = false;
        $statusCode = 'disabled';
        $nextDueAt = null;
        $minutesRemaining = null;
        $minutesOverdue = 0;
        $notificationEmitted = false;

        if (!$settings['enabled']) {
            $statusCode = 'disabled';
        } elseif (!empty($empModSettings['work_updates_exempt'])) {
            $statusCode = 'not_applicable';
            $isApplicable = false;
        } elseif (!$isApplicable) {
            $statusCode = 'not_applicable';
        } elseif ($skipOnLeaveHoliday && $dayCtx['on_leave'] && !$dayCtx['clocked_in']) {
            $statusCode = 'on_leave';
        } elseif ($skipOnLeaveHoliday && $dayCtx['is_holiday'] && !$dayCtx['clocked_in']) {
            $statusCode = 'holiday';
        } elseif ($skipOnLeaveHoliday && ($dayCtx['is_absent'] || $dayCtx['is_week_off']) && !$dayCtx['clocked_in']) {
            $statusCode = $dayCtx['is_week_off'] ? 'non_working_day' : 'absent';
        } elseif ($dayCtx['clocked_out']) {
            $statusCode = 'clocked_out';
        } elseif ($requireClockin && !$dayCtx['clocked_in'] && !$dayCtx['is_marked_present']) {
            $statusCode = 'not_clocked_in';
        } elseif (!$window['within']) {
            $statusCode = $window['reason'] ?: 'outside_hours';
        } else {
            // Start timer from clock-in time (or shift start if clocked in earlier) so newly clocked-in users aren't immediately overdue
            $shiftStartTs = $window['shift_start_ts'];
            if (!empty($dayCtx['clock_in_ts']) && $dayCtx['clock_in_ts'] > $shiftStartTs) {
                $shiftStartTs = $dayCtx['clock_in_ts'];
            }
            $dayMinTs = min($window['shift_start_ts'], $dayCtx['clock_in_ts'] ?: $window['shift_start_ts']);

            $lastSubmittedTodayTs = null;
            if ($lastRow && !empty($lastRow['submitted_at'])) {
                $tsVal = strtotime($lastRow['submitted_at']);
                if ($tsVal && $tsVal >= $dayMinTs && date('Y-m-d', $tsVal) === $todayDate) {
                    $lastSubmittedTodayTs = $tsVal;
                }
            }

            $baselineTs = $lastSubmittedTodayTs ? $lastSubmittedTodayTs : $shiftStartTs;
            $nextDueTs = $baselineTs + $intervalSec;
            $overdueAfterTs = $nextDueTs + $graceSec;
            $nextDueAt = date('Y-m-d H:i:s', $nextDueTs);

            if ($nowTs >= $overdueAfterTs) {
                $isDue = true;
                $minutesOverdue = max(1, (int)floor(($nowTs - $nextDueTs) / 60));
                $minutesRemaining = 0;
                $statusCode = 'overdue';

                if ($emitNotification && !empty($settings['notify_on_overdue'])) {
                    $notificationEmitted = emitWorkUpdateOverdueNotification($pdo, $tid, $uid, $settings, $minutesOverdue);
                }
            } else {
                $isDue = false;
                $minutesRemaining = max(0, (int)ceil(($nextDueTs - $nowTs) / 60));
                $minutesOverdue = 0;
                $statusCode = $lastSubmittedTodayTs ? 'up_to_date' : 'upcoming';
            }
        }

        return [
            'enabled' => (bool)$settings['enabled'],
            'is_applicable' => $isApplicable,
            'within_work_window' => (bool)$window['within'],
            'clocked_in' => (bool)($dayCtx['clocked_in'] || $dayCtx['is_marked_present']),
            'clocked_out' => (bool)$dayCtx['clocked_out'],
            'on_leave' => (bool)$dayCtx['on_leave'],
            'leave_reason' => $dayCtx['leave_reason'],
            'is_holiday' => (bool)$dayCtx['is_holiday'],
            'holiday_name' => $dayCtx['holiday_name'],
            'clock_in_time' => $dayCtx['clock_in_time'],
            'clock_out_time' => $dayCtx['clock_out_time'],
            'status_code' => $statusCode,
            'is_due' => $isDue,
            'is_mandatory' => (bool)$settings['is_mandatory'],
            'minutes_remaining' => $minutesRemaining,
            'minutes_overdue' => $minutesOverdue,
            'next_due_at' => $nextDueAt,
            'today_count' => $todayCount,
            'last_update' => $lastRow,
            'effective_shift' => $empShift,
            'settings' => $settings,
            'server_time' => date('Y-m-d H:i:s', $nowTs),
            'notification_emitted' => $notificationEmitted,
        ];
    }
}

if (!function_exists('evaluateAndEmitWorkUpdateNotification')) {
    function evaluateAndEmitWorkUpdateNotification($pdo, $tenant_id, $userId, $userRole) {
        try {
            $tid = intval($tenant_id ?: 1);
            $hrmsChk = $pdo->prepare("SELECT 1 FROM tenant_apps WHERE tenant_id = ? AND LOWER(TRIM(app_id)) = 'hrms' LIMIT 1");
            $hrmsChk->execute([$tid]);
            if (!$hrmsChk->fetchColumn()) {
                return false;
            }
            $settings = getWorkUpdateSettings($pdo, $tenant_id);
            if (!$settings['enabled'] || !$settings['notify_on_overdue']) {
                return false;
            }
            $status = computeUserWorkUpdateStatus($pdo, $tenant_id, $userId, $userRole, $settings, true);
            return !empty($status['notification_emitted']);
        } catch (\Throwable $e) {
            return false;
        }
    }
}
