<?php
// HRMS Attendance API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureHrmsOfficesAndGeofenceSchema($pdo);

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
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
        echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true);
        
        // Support bulk attendance
        $entries = $input['entries'] ?? null;
        
        if ($entries && is_array($entries)) {
            // Bulk insert
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "No employee record linked to your user account."]);
                    exit;
                }
                $filtered_entries = [];
                foreach ($entries as $entry) {
                    if ($entry['employee_id'] == $current_emp_id) {
                        $filtered_entries[] = $entry;
                    }
                }
                if (empty($filtered_entries)) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "You can only update your own attendance."]);
                    exit;
                }
                $entries = $filtered_entries;
            }
            $default_date = $input['date'] ?? date('Y-m-d');
            $inserted = 0;
            
            // Prepare lookups for employee code or email if employee_id not provided
            $findEmp = $pdo->prepare("SELECT id FROM hrms_employees WHERE tenant_id = ? AND (emp_code = ? OR biometric_id = ? OR email = ?) LIMIT 1");
            
            $check = $pdo->prepare("SELECT id FROM hrms_attendance WHERE employee_id = ? AND date = ? AND tenant_id = ?");
            $insert = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, remarks, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
            $update = $pdo->prepare("UPDATE hrms_attendance SET status = ?, clock_in = ?, clock_out = ?, working_hours = ?, remarks = ? WHERE employee_id = ? AND date = ? AND tenant_id = ?");
            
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

                $entry_date = !empty($entry['date']) ? $entry['date'] : $default_date;
                $status = $entry['status'] ?? 'Present';
                $clock_in = !empty($entry['clock_in']) ? $entry['clock_in'] : null;
                $clock_out = !empty($entry['clock_out']) ? $entry['clock_out'] : null;
                $remarks = $entry['remarks'] ?? '';
                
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
                if ($check->fetch()) {
                    $update->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $emp_id, $entry_date, $tenant_id]);
                } else {
                    $insert->execute([$emp_id, $entry_date, $status, $clock_in, $clock_out, $working_hours, $remarks, $tenant_id]);
                }
                $inserted++;
            }
            
            echo json_encode(["success" => true, "message" => "$inserted attendance records processed successfully.", "count" => $inserted]);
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
                $geofenceEnabled = !empty($settings['geofence_enabled']);
                $defaultRadiusM = max(10, intval($settings['geofence_radius_meters'] ?? 100));
                $allowWfh = !array_key_exists('allow_wfh', $settings) || !empty($settings['allow_wfh']);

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

                $lat = (isset($input['latitude']) && is_numeric($input['latitude'])) ? round(floatval($input['latitude']), 7) : null;
                $lng = (isset($input['longitude']) && is_numeric($input['longitude'])) ? round(floatval($input['longitude']), 7) : null;
                $addr = isset($input['address']) ? mb_substr(trim((string)$input['address']), 0, 255) : null;
                if ($addr === '') $addr = null;

                $office = getEmployeeAssignedOffice($pdo, $tenant_id, $employee_id, $existing['office_id'] ?? null);
                $officeId = ($workMode === 'office' && $office) ? intval($office['id']) : ($existing['office_id'] ? intval($existing['office_id']) : null);
                $distanceM = null;
                $allowedRadiusM = $defaultRadiusM;

                if ($office) {
                    $allowedRadiusM = (!empty($office['radius_meters']) && intval($office['radius_meters']) > 0)
                        ? intval($office['radius_meters'])
                        : $defaultRadiusM;
                    if ($lat !== null && $lng !== null) {
                        $distanceM = intval(round(calculateDistanceMeters($lat, $lng, $office['latitude'], $office['longitude'])));
                    }
                }

                if ($workMode === 'office' && $geofenceEnabled) {
                    if (!$office) {
                        http_response_code(400);
                        echo json_encode([
                            "success" => false,
                            "code" => "NO_OFFICE_ASSIGNED",
                            "error" => "No office location is assigned to your profile. Please ask HR/Admin to assign an office in Team" . ($allowWfh ? ", or select Work From Home." : ".")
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

                if ($punchType === 'in') {
                    $finalRemarks = $remarks !== '' ? $remarks : ($workMode === 'wfh' ? 'WFH self clock-in' : 'Office self clock-in');
                    if ($existing) {
                        $stmt = $pdo->prepare("UPDATE hrms_attendance
                            SET status = ?, work_mode = ?, office_id = ?, clock_in = ?, clock_in_lat = ?, clock_in_lng = ?, clock_in_distance_m = ?, clock_in_address = ?, remarks = ?
                            WHERE id = ? AND tenant_id = ?");
                        $stmt->execute([$status, $workMode, $officeId, $clock_in, $lat, $lng, $distanceM, $addr, $finalRemarks, $existing['id'], $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked in (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ").",
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null
                        ]);
                    } else {
                        $stmt = $pdo->prepare("INSERT INTO hrms_attendance
                            (employee_id, date, status, work_mode, office_id, clock_in, clock_in_lat, clock_in_lng, clock_in_distance_m, clock_in_address, remarks, tenant_id)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                        $stmt->execute([$employee_id, $date, $status, $workMode, $officeId, $clock_in, $lat, $lng, $distanceM, $addr, $finalRemarks, $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked in (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ").",
                            "id" => $pdo->lastInsertId(),
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null
                        ]);
                    }
                } else {
                    $effectiveClockIn = ($existing && !empty($existing['clock_in'])) ? $existing['clock_in'] : $clock_in;
                    $effectiveStatus = ($existing && !empty($existing['status'])) ? $existing['status'] : $status;
                    $working_hours = $input['working_hours'] ?? null;
                    if ($working_hours === null && $effectiveClockIn && $clock_out) {
                        try {
                            $in = new DateTime($effectiveClockIn);
                            $out = new DateTime($clock_out);
                            $diff = $in->diff($out);
                            $working_hours = round($diff->h + ($diff->i / 60), 2);
                        } catch (Exception $e) {}
                    }
                    $finalRemarks = ($existing && !empty($existing['remarks']))
                        ? $existing['remarks']
                        : ($remarks !== '' ? $remarks : ($workMode === 'wfh' ? 'WFH self clock-out' : 'Office self clock-out'));

                    if ($existing) {
                        $stmt = $pdo->prepare("UPDATE hrms_attendance
                            SET status = ?, work_mode = COALESCE(work_mode, ?), office_id = COALESCE(office_id, ?), clock_out = ?, clock_out_lat = ?, clock_out_lng = ?, clock_out_distance_m = ?, clock_out_address = ?, working_hours = ?, remarks = ?
                            WHERE id = ? AND tenant_id = ?");
                        $stmt->execute([$effectiveStatus, $workMode, $officeId, $clock_out, $lat, $lng, $distanceM, $addr, $working_hours, $finalRemarks, $existing['id'], $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked out (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ").",
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null
                        ]);
                    } else {
                        $stmt = $pdo->prepare("INSERT INTO hrms_attendance
                            (employee_id, date, status, work_mode, office_id, clock_in, clock_out, clock_out_lat, clock_out_lng, clock_out_distance_m, clock_out_address, working_hours, remarks, tenant_id)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                        $stmt->execute([$employee_id, $date, $effectiveStatus, $workMode, $officeId, $effectiveClockIn, $clock_out, $lat, $lng, $distanceM, $addr, $working_hours, $finalRemarks, $tenant_id]);
                        echo json_encode([
                            "success" => true,
                            "message" => "Clocked out (" . ($workMode === 'wfh' ? 'WFH' : 'Office') . ").",
                            "id" => $pdo->lastInsertId(),
                            "work_mode" => $workMode,
                            "distance_meters" => $distanceM,
                            "office_name" => $office['name'] ?? null
                        ]);
                    }
                }
                exit;
            }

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
                $stmt = $pdo->prepare("UPDATE hrms_attendance SET status = ?, clock_in = ?, clock_out = ?, working_hours = ?, remarks = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $existing['id'], $tenant_id]);
                echo json_encode(["success" => true, "message" => "Attendance updated."]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO hrms_attendance (employee_id, date, status, clock_in, clock_out, working_hours, remarks, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([$employee_id, $date, $status, $clock_in, $clock_out, $working_hours, $remarks, $tenant_id]);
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
            // Employees can only edit their own attendance
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized"]);
                exit;
            }
            $check = $pdo->prepare("SELECT id FROM hrms_attendance WHERE id = ? AND employee_id = ?");
            $check->execute([$id, $current_emp_id]);
            if (!$check->fetch()) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized to edit this record."]);
                exit;
            }
        }
        
        $status = $input['status'] ?? null;
        $clock_in = $input['clock_in'] ?? null;
        $clock_out = $input['clock_out'] ?? null;
        $remarks = $input['remarks'] ?? null;
        
        // Calculate working hours if both clock_in and clock_out are provided
        $working_hours = null;
        if ($clock_in && $clock_out) {
            $in = new DateTime($clock_in);
            $out = new DateTime($clock_out);
            $diff = $in->diff($out);
            $working_hours = round($diff->h + ($diff->i / 60), 2);
        }
        
        $stmt = $pdo->prepare("UPDATE hrms_attendance SET status = COALESCE(?, status), clock_in = COALESCE(?, clock_in), clock_out = COALESCE(?, clock_out), working_hours = COALESCE(?, working_hours), remarks = COALESCE(?, remarks) WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$status, $clock_in, $clock_out, $working_hours, $remarks, $id, $tenant_id]);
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
