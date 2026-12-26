<?php
// Pure HRMS Attendance Notifications Helper:
// 1. Immediate HR alert when an employee clocks in (validate attendance & location)
// 2. Missed-attendance alert 15+ minutes past shift start if an employee has not clocked in

require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/shifts_helper.php';

if (!function_exists('notifyHrOnEmployeeClockIn')) {
    function notifyHrOnEmployeeClockIn($pdo, $tenant_id, $employee_id, $status, $workMode, $clockInTime, $officeName = null, $distanceM = null) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        if ($empId <= 0) return 0;

        try {
            $eStmt = $pdo->prepare("SELECT first_name, last_name, emp_code, user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
            $eStmt->execute([$empId, $tid]);
            $emp = $eStmt->fetch(PDO::FETCH_ASSOC);
            if (!$emp) return 0;

            $name = trim(($emp['first_name'] ?? '') . ' ' . ($emp['last_name'] ?? '')) ?: ("Employee #{$empId}");
            $code = !empty($emp['emp_code']) ? " ({$emp['emp_code']})" : '';
            $modeLabel = ($workMode === 'wfh') ? 'WFH' : ($officeName ? "Office: {$officeName}" : 'Office');
            $distLabel = ($distanceM !== null && $workMode !== 'wfh') ? " · {$distanceM}m from office" : '';
            $timeShort = substr((string)$clockInTime, 0, 5);

            $title = "Clock-In Validation: {$name} ({$status})";
            $message = "{$name}{$code} clocked in at {$timeShort} ({$modeLabel}{$distLabel}). Status: {$status}. Please validate attendance.";
            $excludeUserId = !empty($emp['user_id']) ? intval($emp['user_id']) : null;

            $todayDate = date('Y-m-d');
            return emitNotificationToRoles(
                $pdo,
                $tid,
                ['Admin', 'Manager'],
                'attendance_punch',
                $title,
                $message,
                "/feature/hrms/attendance?employee_id={$empId}&date={$todayDate}&highlight=validate",
                'hrms_attendance',
                $empId,
                $excludeUserId
            );
        } catch (\Throwable $e) {
            error_log('notifyHrOnEmployeeClockIn error: ' . $e->getMessage());
            return 0;
        }
    }
}

if (!function_exists('evaluateMissedAttendanceAlertsForTenant')) {
    /**
     * Checks active employees today who are 15+ minutes past their shift start and haven't punched in or applied full-day leave.
     * Deduplicated once per employee per day per HR/Manager recipient.
     */
    function evaluateMissedAttendanceAlertsForTenant($pdo, $tenant_id, $viewerUserId = null, $viewerRole = null, $nowDate = null, $nowTime = null) {
        $tid = intval($tenant_id ?: 1);
        $roleLower = strtolower(trim((string)($viewerRole ?? '')));
        if ($viewerRole !== null && !in_array($roleLower, ['admin', 'manager', 'superadmin'], true)) {
            return 0;
        }

        $today = $nowDate ?: date('Y-m-d');
        $curTime = $nowTime ?: date('H:i:s');
        $curSec = parseTimeToSecondsOfDay($curTime);
        if ($curSec === null) return 0;

        try {
            // Only evaluate HRMS attendance alerts for tenants that actively license HRMS and have workspace setup (offices/shifts) configured
            $hrmsAppStmt = $pdo->prepare("SELECT 1 FROM tenant_apps WHERE tenant_id = ? AND LOWER(TRIM(app_id)) = 'hrms' LIMIT 1");
            $hrmsAppStmt->execute([$tid]);
            $hasHrmsApp = (bool)$hrmsAppStmt->fetchColumn();

            $hasConfiguredWorkspace = false;
            if ($hasHrmsApp) {
                $officeCnt = 0;
                $shiftCnt = 0;
                try {
                    $oStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_offices WHERE tenant_id = ? AND is_active = 1");
                    $oStmt->execute([$tid]);
                    $officeCnt = intval($oStmt->fetchColumn());
                } catch (\Throwable $e) {}
                try {
                    $sStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_shifts WHERE tenant_id = ? AND is_active = 1");
                    $sStmt->execute([$tid]);
                    $shiftCnt = intval($sStmt->fetchColumn());
                } catch (\Throwable $e) {}
                $hasConfiguredWorkspace = ($officeCnt > 0 || $shiftCnt > 0);
            }

            if (!$hasHrmsApp || !$hasConfiguredWorkspace) {
                try {
                    if (!$hasHrmsApp) {
                        $pdo->prepare("DELETE FROM notifications WHERE tenant_id = ? AND type IN ('attendance_missed', 'attendance_punch', 'work_update_due')")->execute([$tid]);
                    } else {
                        $pdo->prepare("DELETE FROM notifications WHERE tenant_id = ? AND type = 'attendance_missed' AND message LIKE '%Default Shift%'")->execute([$tid]);
                    }
                } catch (\Throwable $e) {}
                return 0;
            }

            // Skip holidays
            $hStmt = $pdo->prepare("SELECT id FROM hrms_holidays WHERE tenant_id = ? AND date = ? LIMIT 1");
            $hStmt->execute([$tid, $today]);
            if ($hStmt->fetchColumn()) return 0;

            // Default working days check (Mon-Sat unless configured)
            $dow = date('D', strtotime($today));
            $workingDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            try {
                $wdRaw = $pdo->prepare("SELECT working_days FROM hrms_work_update_settings WHERE tenant_id = ? LIMIT 1");
                $wdRaw->execute([$tid]);
                $raw = trim((string)($wdRaw->fetchColumn() ?: ''));
                if ($raw !== '') {
                    $parsed = array_values(array_filter(array_map(function ($d) {
                        return substr(ucfirst(strtolower(trim($d))), 0, 3);
                    }, explode(',', $raw))));
                    if (!empty($parsed)) $workingDays = $parsed;
                }
            } catch (\Throwable $e) {}

            $defaultSettings = function_exists('getTenantAttendanceSettingsRow')
                ? getTenantAttendanceSettingsRow($pdo, $tid)
                : ['shift_start' => '09:30:00', 'grace_minutes' => 15, 'half_day_hours' => 4.5, 'full_day_hours' => 8.0];

            // Active employees
            $empStmt = $pdo->prepare("SELECT id, first_name, last_name, emp_code, user_id, date_of_joining
                FROM hrms_employees
                WHERE tenant_id = ? AND status IN ('Active', 'On Probation')");
            $empStmt->execute([$tid]);
            $employees = $empStmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($employees)) return 0;

            // Marked today map
            $attStmt = $pdo->prepare("SELECT employee_id FROM hrms_attendance WHERE tenant_id = ? AND date = ?");
            $attStmt->execute([$tid, $today]);
            $markedIds = array_flip(array_map('intval', $attStmt->fetchAll(PDO::FETCH_COLUMN)));

            // On approved leave today map
            $lvIds = [];
            try {
                $lvStmt = $pdo->prepare("SELECT employee_id FROM hrms_leave_requests WHERE tenant_id = ? AND status = 'Approved' AND ? BETWEEN from_date AND to_date");
                $lvStmt->execute([$tid, $today]);
                $lvIds = array_flip(array_map('intval', $lvStmt->fetchAll(PDO::FETCH_COLUMN)));
            } catch (\Throwable $e) {}

            // HR/Manager recipient list
            $hrStmt = $pdo->prepare("SELECT id FROM users WHERE (tenant_id = ? OR tenant_id IS NULL) AND role IN ('Admin', 'Manager')");
            $hrStmt->execute([$tid]);
            $hrUserIds = array_map('intval', $hrStmt->fetchAll(PDO::FETCH_COLUMN));
            if ($viewerUserId && !in_array(intval($viewerUserId), $hrUserIds, true) && in_array($roleLower, ['admin', 'manager'], true)) {
                $hrUserIds[] = intval($viewerUserId);
            }
            if (empty($hrUserIds)) return 0;

            $entityKey = "attendance_missed_{$today}";
            $dedupeChk = $pdo->prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'attendance_missed' AND entity_type = ? AND entity_id = ? LIMIT 1");
            $insNotif = $pdo->prepare("INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
                VALUES (?, ?, 'attendance_missed', ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)");

            $emitted = 0;
            foreach ($employees as $emp) {
                $eid = intval($emp['id']);
                if (isset($markedIds[$eid]) || isset($lvIds[$eid])) continue;
                if (!empty($emp['date_of_joining']) && $emp['date_of_joining'] > $today) continue;

                $shift = getEmployeeEffectiveShiftForDate($pdo, $tid, $eid, $today, $defaultSettings);
                $shiftWeeklyOffs = array_values(array_filter(array_map(function ($d) {
                    return substr(ucfirst(strtolower(trim($d))), 0, 3);
                }, explode(',', (string)($shift['weekly_offs'] ?? '')))));
                if (!empty($shiftWeeklyOffs) && in_array($dow, $shiftWeeklyOffs, true)) continue;
                if (empty($shiftWeeklyOffs) && !in_array($dow, $workingDays, true)) continue;

                $shiftStartSec = parseTimeToSecondsOfDay($shift['shift_start'] ?? '09:30:00');
                if ($shiftStartSec === null) continue;

                // Strictly alert once 15 minutes past shift start have elapsed
                $alertCutoffSec = $shiftStartSec + (15 * 60);
                if ($curSec < $alertCutoffSec) continue;

                $name = trim(($emp['first_name'] ?? '') . ' ' . ($emp['last_name'] ?? '')) ?: ("Employee #{$eid}");
                $code = !empty($emp['emp_code']) ? " ({$emp['emp_code']})" : '';
                $shiftLabel = $shift['shift_name'] ?? 'Default Shift';
                $shiftTime = substr((string)($shift['shift_start'] ?? '09:30:00'), 0, 5);
                $title = "Late Alert: {$name} hasn't clocked in";
                $msg = "{$name}{$code} has not marked attendance today ({$today}) — more than 15 minutes past {$shiftLabel} ({$shiftTime}).";

                $empMissedLink = "/feature/hrms/attendance?employee_id={$eid}&date={$today}&highlight=missed";
                foreach ($hrUserIds as $hrUid) {
                    if (!empty($emp['user_id']) && intval($emp['user_id']) === $hrUid) continue;
                    $dedupeChk->execute([$hrUid, $entityKey, $eid]);
                    if ($dedupeChk->fetchColumn()) continue;
                    $insNotif->execute([$tid, $hrUid, $title, $msg, $empMissedLink, $entityKey, $eid]);
                    $emitted++;
                }
            }
            return $emitted;
        } catch (\Throwable $e) {
            error_log('evaluateMissedAttendanceAlertsForTenant error: ' . $e->getMessage());
            return 0;
        }
    }
}
