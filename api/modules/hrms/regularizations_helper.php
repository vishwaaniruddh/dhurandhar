<?php
// Pure business logic helpers for Attendance Regularization & WFH Approval Workflow

if (!function_exists('normalizeHrmsTimeValue')) {
    function normalizeHrmsTimeValue($val) {
        if ($val === null) return null;
        $s = trim((string)$val);
        if ($s === '') return null;
        if (preg_match('/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/', $s, $m)) {
            $h = intval($m[1]);
            $i = intval($m[2]);
            $sec = isset($m[3]) ? intval($m[3]) : 0;
            if ($h >= 0 && $h <= 23 && $i >= 0 && $i <= 59 && $sec >= 0 && $sec <= 59) {
                return sprintf('%02d:%02d:%02d', $h, $i, $sec);
            }
        }
        return false;
    }
}

if (!function_exists('submitHrmsAttendanceRequest')) {
    function submitHrmsAttendanceRequest($pdo, $tenant_id, $employee_id, $input) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        if ($empId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Employee ID is required."];
        }

        $rawType = strtolower(trim((string)($input['request_type'] ?? 'regularization')));
        $typeMap = [
            'regularization' => 'Regularization',
            'wfh' => 'WFH',
            'on-duty' => 'On-Duty',
            'onduty' => 'On-Duty',
            'on_duty' => 'On-Duty',
        ];
        if (!isset($typeMap[$rawType])) {
            return ["success" => false, "status_code" => 400, "error" => "Invalid request type. Allowed: Regularization, WFH, On-Duty."];
        }
        $requestType = $typeMap[$rawType];

        $fromDate = trim((string)($input['from_date'] ?? $input['date'] ?? ''));
        $toDate = trim((string)($input['to_date'] ?? $fromDate));
        if ($requestType === 'Regularization') {
            $toDate = $fromDate;
        }
        if ($toDate === '') $toDate = $fromDate;

        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fromDate) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $toDate)) {
            return ["success" => false, "status_code" => 400, "error" => "Valid from_date / to_date (YYYY-MM-DD) is required."];
        }
        if (strtotime($toDate) < strtotime($fromDate)) {
            return ["success" => false, "status_code" => 400, "error" => "to_date cannot be earlier than from_date."];
        }
        $daysSpan = intval(floor((strtotime($toDate) - strtotime($fromDate)) / 86400)) + 1;
        if ($daysSpan > 60) {
            return ["success" => false, "status_code" => 400, "error" => "Request date range cannot exceed 60 days."];
        }

        $reason = trim((string)($input['reason'] ?? ''));
        if ($reason === '') {
            return ["success" => false, "status_code" => 400, "error" => "Reason is required."];
        }

        $clockIn = normalizeHrmsTimeValue($input['requested_clock_in'] ?? $input['clock_in'] ?? null);
        $clockOut = normalizeHrmsTimeValue($input['requested_clock_out'] ?? $input['clock_out'] ?? null);
        if ($clockIn === false || $clockOut === false) {
            return ["success" => false, "status_code" => 400, "error" => "Invalid time format. Use HH:MM or HH:MM:SS."];
        }

        $reqStatus = trim((string)($input['requested_status'] ?? ''));
        $allowedStatuses = ['Present', 'Late', 'Half-Day'];
        if ($reqStatus !== '' && !in_array($reqStatus, $allowedStatuses, true)) {
            return ["success" => false, "status_code" => 400, "error" => "Invalid requested_status. Allowed: Present, Late, Half-Day."];
        }

        $workMode = strtolower(trim((string)($input['requested_work_mode'] ?? $input['work_mode'] ?? '')));
        if ($workMode !== '' && !in_array($workMode, ['office', 'wfh'], true)) {
            return ["success" => false, "status_code" => 400, "error" => "Invalid requested_work_mode. Allowed: office, wfh."];
        }

        if ($requestType === 'Regularization') {
            if ($clockIn === null && $clockOut === null && $reqStatus === '') {
                return ["success" => false, "status_code" => 400, "error" => "Specify at least requested clock-in, clock-out, or attendance status."];
            }
            if ($reqStatus === '') $reqStatus = 'Present';
            if ($workMode === '') $workMode = 'office';
        } elseif ($requestType === 'WFH') {
            $workMode = 'wfh';
            if ($reqStatus === '') $reqStatus = 'Present';
        } else {
            if ($reqStatus === '') $reqStatus = 'Present';
            if ($workMode === '') $workMode = 'office';
        }

        // Prevent overlapping active (Pending or Approved) requests of same type
        $overlapStmt = $pdo->prepare("SELECT id, status, from_date, to_date
            FROM hrms_attendance_requests
            WHERE tenant_id = ? AND employee_id = ? AND request_type = ?
              AND status IN ('Pending', 'Approved')
              AND from_date <= ? AND to_date >= ?
            LIMIT 1");
        $overlapStmt->execute([$tid, $empId, $requestType, $toDate, $fromDate]);
        $existingOverlap = $overlapStmt->fetch(PDO::FETCH_ASSOC);
        if ($existingOverlap) {
            return [
                "success" => false,
                "status_code" => 409,
                "error" => "An active ({$existingOverlap['status']}) {$requestType} request already covers {$existingOverlap['from_date']} to {$existingOverlap['to_date']}."
            ];
        }

        $ins = $pdo->prepare("INSERT INTO hrms_attendance_requests
            (tenant_id, employee_id, request_type, from_date, to_date, requested_clock_in, requested_clock_out, requested_status, requested_work_mode, reason, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')");
        $ins->execute([
            $tid,
            $empId,
            $requestType,
            $fromDate,
            $toDate,
            $clockIn,
            $clockOut,
            $reqStatus !== '' ? $reqStatus : null,
            $workMode !== '' ? $workMode : null,
            $reason
        ]);

        return [
            "success" => true,
            "id" => $pdo->lastInsertId(),
            "message" => "{$requestType} request submitted successfully."
        ];
    }
}

if (!function_exists('reviewHrmsAttendanceRequest')) {
    function reviewHrmsAttendanceRequest($pdo, $tenant_id, $request_id, $reviewer_user_id, $target_status, $reviewer_notes = '') {
        $tid = intval($tenant_id ?: 1);
        $reqId = intval($request_id);
        if ($reqId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Request ID is required."];
        }

        if (!in_array($target_status, ['Approved', 'Rejected'], true)) {
            return ["success" => false, "status_code" => 400, "error" => "Status must be Approved or Rejected."];
        }

        $stmt = $pdo->prepare("SELECT * FROM hrms_attendance_requests WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$reqId, $tid]);
        $req = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$req) {
            return ["success" => false, "status_code" => 404, "error" => "Request not found."];
        }
        if ($req['status'] !== 'Pending') {
            return ["success" => false, "status_code" => 400, "error" => "Request is already {$req['status']}."];
        }

        $notesClean = trim((string)$reviewer_notes);
        $notesVal = $notesClean !== '' ? mb_substr($notesClean, 0, 255) : null;
        $revBy = $reviewer_user_id ? intval($reviewer_user_id) : null;

        $upd = $pdo->prepare("UPDATE hrms_attendance_requests
            SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, reviewer_notes = ?
            WHERE id = ? AND tenant_id = ?");
        $upd->execute([$target_status, $revBy, $notesVal, $reqId, $tid]);

        $attendanceSynced = false;
        if ($target_status === 'Approved') {
            $empId = intval($req['employee_id']);
            if ($req['request_type'] === 'Regularization' || $req['request_type'] === 'On-Duty') {
                $targetDate = $req['from_date'];
                $checkAtt = $pdo->prepare("SELECT * FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ? LIMIT 1");
                $checkAtt->execute([$empId, $targetDate, $tid]);
                $existing = $checkAtt->fetch(PDO::FETCH_ASSOC);

                $finalClockIn = !empty($req['requested_clock_in']) ? $req['requested_clock_in'] : ($existing['clock_in'] ?? null);
                $finalClockOut = !empty($req['requested_clock_out']) ? $req['requested_clock_out'] : ($existing['clock_out'] ?? null);
                $finalStatus = !empty($req['requested_status']) ? $req['requested_status'] : ($existing['status'] ?? 'Present');
                $finalMode = !empty($req['requested_work_mode']) ? $req['requested_work_mode'] : ($existing['work_mode'] ?? 'office');
                $hours = computeHrmsWorkingHours($finalClockIn, $finalClockOut);
                if ($hours === null && $existing && isset($existing['working_hours'])) {
                    $hours = $existing['working_hours'];
                }

                $tag = "[{$req['request_type']} #{$reqId}] " . mb_substr(trim((string)$req['reason']), 0, 140);
                $finalRemarks = $tag;

                require_once __DIR__ . '/offices_helper.php';
                $actor = resolveAttendanceActorMeta($pdo, $revBy ? ['user_id' => $revBy] : null, [], 'regularization');
                $regUserId = $actor['user_id'];
                $regUserName = $actor['user_name'];
                $regDevice = 'Regularization Approval';

                if ($existing) {
                    $updAtt = $pdo->prepare("UPDATE hrms_attendance
                        SET status = ?, work_mode = ?, clock_in = ?, clock_out = ?, working_hours = ?, remarks = ?,
                            source = 'regularization', marked_by_user_id = ?, marked_by_name = ?, marked_at = NOW(), punch_device = ?
                        WHERE id = ? AND tenant_id = ?");
                    $updAtt->execute([$finalStatus, $finalMode, $finalClockIn, $finalClockOut, $hours, $finalRemarks, $regUserId, $regUserName, $regDevice, $existing['id'], $tid]);
                } else {
                    $insAtt = $pdo->prepare("INSERT INTO hrms_attendance
                        (employee_id, date, status, work_mode, clock_in, clock_out, working_hours, remarks, source, marked_by_user_id, marked_by_name, marked_at, punch_device, tenant_id)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'regularization', ?, ?, NOW(), ?, ?)");
                    $insAtt->execute([$empId, $targetDate, $finalStatus, $finalMode, $finalClockIn, $finalClockOut, $hours, $finalRemarks, $regUserId, $regUserName, $regDevice, $tid]);
                }
                $attendanceSynced = true;
            } elseif ($req['request_type'] === 'WFH') {
                // Tag any existing attendance records within the approved WFH range as work_mode='wfh'
                $updExistingWfh = $pdo->prepare("UPDATE hrms_attendance
                    SET work_mode = 'wfh'
                    WHERE tenant_id = ? AND employee_id = ? AND date >= ? AND date <= ?");
                $updExistingWfh->execute([$tid, $empId, $req['from_date'], $req['to_date']]);
            }
        }

        return [
            "success" => true,
            "message" => "{$req['request_type']} request {$target_status}.",
            "status" => $target_status,
            "attendance_synced" => $attendanceSynced
        ];
    }
}
