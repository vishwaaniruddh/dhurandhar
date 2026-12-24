<?php
// Pure Multi-Shift Roster + Auto-Late / Half-Day Timekeeping Helpers (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsShiftsSchema')) {
    function ensureHrmsShiftsSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_shifts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                name VARCHAR(100) NOT NULL,
                code VARCHAR(30) NULL DEFAULT NULL,
                start_time TIME NOT NULL DEFAULT '09:30:00',
                end_time TIME NOT NULL DEFAULT '18:30:00',
                grace_minutes INT NOT NULL DEFAULT 15,
                half_day_hours DECIMAL(4,2) NOT NULL DEFAULT 4.50,
                full_day_hours DECIMAL(4,2) NOT NULL DEFAULT 8.00,
                weekly_offs VARCHAR(60) NOT NULL DEFAULT 'Sun',
                is_night_shift TINYINT(1) NOT NULL DEFAULT 0,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_hrms_shifts_tenant (tenant_id, is_active)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_shift_rosters (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                shift_id INT NOT NULL,
                effective_from DATE NOT NULL,
                effective_to DATE NULL DEFAULT NULL,
                day_of_week VARCHAR(12) NULL DEFAULT NULL,
                notes VARCHAR(255) NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_hrms_roster_emp_dates (tenant_id, employee_id, effective_from, effective_to)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsShiftsSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('parseTimeToSecondsOfDay')) {
    function parseTimeToSecondsOfDay($timeStr) {
        if (empty($timeStr)) return null;
        $clean = trim((string)$timeStr);
        if (preg_match('/^(\d{1,2}):(\d{2})(?::(\d{2}))?/', $clean, $m)) {
            return (intval($m[1]) * 3600) + (intval($m[2]) * 60) + intval($m[3] ?? 0);
        }
        return null;
    }
}

if (!function_exists('getEmployeeEffectiveShiftForDate')) {
    function getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $employee_id, $date, $fallbackSettings = null) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $d = $date ?: date('Y-m-d');
        $dow = date('D', strtotime($d));

        try {
            $stmt = $pdo->prepare("
                SELECT r.id AS roster_id, r.day_of_week, s.id AS shift_id, s.name AS shift_name, s.code AS shift_code,
                       s.start_time, s.end_time, s.grace_minutes, s.half_day_hours, s.full_day_hours, s.weekly_offs, s.is_night_shift
                FROM hrms_shift_rosters r
                JOIN hrms_shifts s ON r.shift_id = s.id AND s.tenant_id = r.tenant_id
                WHERE r.tenant_id = ?
                  AND r.employee_id = ?
                  AND s.is_active = 1
                  AND r.effective_from <= ?
                  AND (r.effective_to IS NULL OR r.effective_to = '' OR r.effective_to >= ?)
                  AND (r.day_of_week IS NULL OR r.day_of_week = '' OR LOWER(TRIM(r.day_of_week)) = LOWER(?))
                ORDER BY CASE WHEN r.day_of_week IS NOT NULL AND r.day_of_week != '' THEN 0 ELSE 1 END ASC,
                         r.effective_from DESC, r.id DESC
                LIMIT 1
            ");
            $stmt->execute([$tid, $empId, $d, $d, $dow]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                return [
                    'shift_id' => intval($row['shift_id']),
                    'shift_name' => $row['shift_name'],
                    'shift_start' => $row['start_time'],
                    'shift_end' => $row['end_time'],
                    'grace_minutes' => intval($row['grace_minutes']),
                    'half_day_hours' => floatval($row['half_day_hours']),
                    'full_day_hours' => floatval($row['full_day_hours']),
                    'weekly_offs' => $row['weekly_offs'] ?: 'Sun',
                    'is_night_shift' => !empty($row['is_night_shift']),
                ];
            }
        } catch (\Throwable $e) {}

        $cfg = is_array($fallbackSettings) ? $fallbackSettings : [];
        return [
            'shift_id' => null,
            'shift_name' => 'Default Shift',
            'shift_start' => $cfg['shift_start'] ?? '09:30:00',
            'shift_end' => $cfg['shift_end'] ?? '18:30:00',
            'grace_minutes' => intval($cfg['grace_minutes'] ?? 15),
            'half_day_hours' => floatval($cfg['half_day_hours'] ?? 4.5),
            'full_day_hours' => floatval($cfg['full_day_hours'] ?? 8.0),
            'weekly_offs' => 'Sun',
            'is_night_shift' => false,
        ];
    }
}

if (!function_exists('computeSelfPunchStatusAndHours')) {
    /**
     * Automatically compute Present / Late / Half Day status & working hours on self-punch.
     */
    function computeSelfPunchStatusAndHours($clockIn, $clockOut, $shiftCfg, $punchType = 'in', $existingStatus = null) {
        $shiftStartSec = parseTimeToSecondsOfDay($shiftCfg['shift_start'] ?? '09:30:00') ?? (9 * 3600 + 30 * 60);
        $graceMin = max(0, intval($shiftCfg['grace_minutes'] ?? 15));
        $halfDayHrs = max(0.5, floatval($shiftCfg['half_day_hours'] ?? 4.5));
        $isNight = !empty($shiftCfg['is_night_shift']);

        $inSec = parseTimeToSecondsOfDay($clockIn);
        $isLate = false;
        if ($inSec !== null) {
            if ($isNight && $shiftStartSec >= 18 * 3600 && $inSec < 12 * 3600) {
                $inSec += 86400; // crossed midnight cleanly
            }
            $cutoff = $shiftStartSec + ($graceMin * 60);
            if ($inSec > $cutoff) {
                $isLate = true;
            }
        }

        $workingHours = null;
        if (!empty($clockIn) && !empty($clockOut)) {
            $inS = parseTimeToSecondsOfDay($clockIn);
            $outS = parseTimeToSecondsOfDay($clockOut);
            if ($inS !== null && $outS !== null) {
                if ($outS < $inS) {
                    $outS += 86400;
                }
                $workingHours = round(max(0, $outS - $inS) / 3600, 2);
            }
        }

        if ($punchType === 'out') {
            if ($workingHours !== null && $workingHours < $halfDayHrs) {
                return [
                    'status' => 'Half Day',
                    'working_hours' => $workingHours,
                    'auto_note' => "Worked {$workingHours}h (< {$halfDayHrs}h half-day threshold)",
                ];
            }
            $kept = $existingStatus && in_array($existingStatus, ['Late', 'Present'], true)
                ? $existingStatus
                : ($isLate ? 'Late' : 'Present');
            return [
                'status' => $kept,
                'working_hours' => $workingHours,
                'auto_note' => $kept === 'Late' ? "Late arrival preserved on clock-out" : null,
            ];
        }

        return [
            'status' => $isLate ? 'Late' : 'Present',
            'working_hours' => $workingHours,
            'auto_note' => $isLate ? "Clock-in passed shift start ({$shiftCfg['shift_start']}) + {$graceMin}m grace" : null,
        ];
    }
}
