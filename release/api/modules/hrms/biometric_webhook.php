<?php
// HRMS Biometric Cloud Webhook Endpoint
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';
ensureHrmsOfficesAndGeofenceSchema($pdo);

$tenant_id = intval($_GET['tenant_id'] ?? 1);
$secret = trim($_GET['secret'] ?? '');
$serial = trim($_GET['sn'] ?? $_GET['serial_number'] ?? '');

// Verify tenant & secret or device serial
$stmt = $pdo->prepare("SELECT * FROM hrms_attendance_settings WHERE tenant_id = ?");
$stmt->execute([$tenant_id]);
$settings = $stmt->fetch(PDO::FETCH_ASSOC);

// Check device by serial if provided
$device = null;
if (!empty($serial)) {
    $devStmt = $pdo->prepare("SELECT * FROM hrms_biometric_devices WHERE tenant_id = ? AND serial_number = ? AND status != 'Inactive'");
    $devStmt->execute([$tenant_id, $serial]);
    $device = $devStmt->fetch(PDO::FETCH_ASSOC);
}

if (!$settings || (!empty($settings['webhook_secret']) && $settings['webhook_secret'] !== $secret && !$device)) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Invalid biometric webhook credentials."]);
    exit;
}

// Update device heartbeat if device identified
if ($device) {
    $pdo->prepare("UPDATE hrms_biometric_devices SET status = 'Online', last_heartbeat = NOW() WHERE id = ?")->execute([$device['id']]);
}

$input = json_decode(file_get_contents("php://input"), true) ?? $_POST;
$punches = $input['punches'] ?? $input['logs'] ?? [$input];

// If payload is empty or simple ping
if (empty($punches) || (count($punches) === 1 && empty($punches[0]))) {
    echo json_encode([
        "success" => true,
        "message" => "Heartbeat acknowledged. Terminal online.",
        "device_id" => $device['id'] ?? null,
        "server_time" => date('Y-m-d H:i:s')
    ]);
    exit;
}

$bioTerminalName = trim((string)($device['device_name'] ?? ''));
$bioSerial = trim((string)($device['serial_number'] ?? $serial));
$bioPunchDevice = $bioTerminalName !== ''
    ? ($bioSerial !== '' ? "{$bioTerminalName} ({$bioSerial})" : $bioTerminalName)
    : ($bioSerial !== '' ? "Terminal {$bioSerial}" : 'Biometric Terminal');

$findEmp = $pdo->prepare("SELECT id, emp_code FROM hrms_employees WHERE tenant_id = ? AND (biometric_id = ? OR emp_code = ?) LIMIT 1");
$checkAtt = $pdo->prepare("SELECT id, clock_in, clock_out FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ?");
$insertAtt = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, remarks, source, marked_by_name, marked_at, punch_device, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'biometric_sync', ?, NOW(), ?, ?)");
$updateAtt = $pdo->prepare("UPDATE hrms_attendance SET clock_out = ?, working_hours = ?, remarks = ?, source = COALESCE(NULLIF(source, ''), 'biometric_sync'), marked_at = NOW(), punch_device = COALESCE(NULLIF(punch_device, ''), ?) WHERE id = ?");
$insLog = $pdo->prepare("INSERT INTO hrms_biometric_punch_logs (tenant_id, device_id, device_serial, biometric_user_id, employee_id, punch_time, punch_state, verify_type, sync_status, raw_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

$shiftStart = $settings['shift_start'] ?? '09:30:00';
$graceMinutes = intval($settings['grace_minutes'] ?? 15);
$halfDayHours = floatval($settings['half_day_hours'] ?? 4.5);
$fullDayHours = floatval($settings['full_day_hours'] ?? 8.0);

$count = 0;
foreach ($punches as $p) {
    if (!is_array($p)) continue;

    $enrollId = $p['enroll_id'] ?? $p['user_id'] ?? $p['badge_no'] ?? $p['emp_code'] ?? null;
    $timestamp = $p['timestamp'] ?? $p['datetime'] ?? $p['time'] ?? date('Y-m-d H:i:s');
    $verifyType = $p['verify_type'] ?? $p['verify'] ?? 'Fingerprint';
    $punchState = $p['punch_state'] ?? $p['state'] ?? 'Auto';

    if (!$enrollId) continue;

    $findEmp->execute([$tenant_id, $enrollId, $enrollId]);
    $empRow = $findEmp->fetch(PDO::FETCH_ASSOC);
    $empId = $empRow['id'] ?? null;
    $syncStatus = $empId ? 'Synced' : 'Unmatched';

    $date = date('Y-m-d', strtotime($timestamp));
    $time = date('H:i:s', strtotime($timestamp));

    // Audit log
    $insLog->execute([
        $tenant_id,
        $device['id'] ?? null,
        $device['serial_number'] ?? $serial,
        $enrollId,
        $empId,
        $timestamp,
        $punchState,
        $verifyType,
        $syncStatus,
        json_encode($p)
    ]);

    if (!$empId) {
        $count++;
        continue;
    }

    $checkAtt->execute([$empId, $date, $tenant_id]);
    $existing = $checkAtt->fetch(PDO::FETCH_ASSOC);

    if ($existing) {
        if (empty($existing['clock_in']) || $existing['clock_in'] === '00:00:00') {
            // First punch of the day
            $clockIn = $time;
            $status = 'Present';
            $shiftTime = new DateTime($shiftStart);
            $shiftTime->modify("+{$graceMinutes} minutes");
            if (new DateTime($clockIn) > $shiftTime) {
                $status = 'Late';
            }
            $remarks = "Biometric clock-in recorded at $time ({$verifyType})";
            $upd = $pdo->prepare("UPDATE hrms_attendance SET clock_in = ?, status = ?, remarks = ?, source = 'biometric_sync', marked_by_name = ?, marked_at = NOW(), punch_device = ? WHERE id = ?");
            $upd->execute([$clockIn, $status, $remarks, $bioPunchDevice, $bioPunchDevice, $existing['id']]);
        } else {
            // Checkout punch
            $clockIn = $existing['clock_in'];
            $clockOut = $time;
            
            $in = new DateTime($clockIn);
            $out = new DateTime($clockOut);
            $diff = $in->diff($out);
            $workingHours = round($diff->h + ($diff->i / 60), 2);
            
            $remarks = "Biometric clock-out auto-synced at $time ({$verifyType})";
            $upd = $pdo->prepare("UPDATE hrms_attendance SET clock_out = ?, working_hours = ?, remarks = ?, source = COALESCE(NULLIF(source, ''), 'biometric_sync'), marked_at = NOW(), punch_device = COALESCE(NULLIF(punch_device, ''), ?) WHERE id = ?");
            $upd->execute([$clockOut, $workingHours, $remarks, $bioPunchDevice, $existing['id']]);
        }
    } else {
        $clockIn = $time;
        $status = 'Present';
        
        // Check if late
        $shiftTime = new DateTime($shiftStart);
        $shiftTime->modify("+{$graceMinutes} minutes");
        if (new DateTime($clockIn) > $shiftTime) {
            $status = 'Late';
        }
        
        $remarks = "Biometric clock-in recorded at $time ({$verifyType})";
        $insertAtt->execute([$empId, $date, $status, $clockIn, null, null, $remarks, $bioPunchDevice, $bioPunchDevice, $tenant_id]);
    }

    $count++;
}

// Update device stats
if ($device && $count > 0) {
    $pdo->prepare("UPDATE hrms_biometric_devices SET total_punches_recorded = total_punches_recorded + ?, last_sync_time = NOW(), last_heartbeat = NOW(), status = 'Online' WHERE id = ?")->execute([$count, $device['id']]);
}

echo json_encode([
    "success" => true,
    "message" => "Processed $count punches from biometric terminal.",
    "synced_punches" => $count
]);
