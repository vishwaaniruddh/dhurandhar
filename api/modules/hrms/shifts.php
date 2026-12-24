<?php
// HRMS Multi-Shift & Employee Roster API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';
require_once __DIR__ . '/shifts_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsOfficesAndGeofenceSchema($pdo);
ensureHrmsShiftsSchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        if ($action === 'rosters') {
            $empFilter = (!$is_admin_or_manager || isset($_GET['ess']))
                ? $current_emp_id
                : (!empty($_GET['employee_id']) ? intval($_GET['employee_id']) : null);
            $date = $_GET['date'] ?? date('Y-m-d');

            $sql = "SELECT r.*, s.name AS shift_name, s.code AS shift_code, s.start_time, s.end_time,
                           s.grace_minutes, s.half_day_hours, s.full_day_hours, s.weekly_offs, s.is_night_shift,
                           CONCAT(e.first_name, ' ', e.last_name) AS employee_name, e.emp_code,
                           d.name AS department_name
                    FROM hrms_shift_rosters r
                    JOIN hrms_shifts s ON r.shift_id = s.id AND s.tenant_id = r.tenant_id
                    JOIN hrms_employees e ON r.employee_id = e.id AND e.tenant_id = r.tenant_id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = r.tenant_id
                    WHERE r.tenant_id = ?";
            $params = [$tenant_id];
            if ($empFilter) {
                $sql .= " AND r.employee_id = ?";
                $params[] = $empFilter;
            }
            $sql .= " ORDER BY r.effective_from DESC, r.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rosters = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $effective = null;
            if ($current_emp_id) {
                $fallback = getTenantAttendanceSettingsRow($pdo, $tenant_id);
                $effective = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $empFilter ?: $current_emp_id, $date, $fallback);
            }

            echo json_encode([
                "success" => true,
                "data" => $rosters,
                "effective_shift" => $effective,
            ]);
            exit;
        }

        if ($action === 'weekly_matrix') {
            $rawStart = trim((string)($_GET['week_start'] ?? ''));
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawStart)) {
                $baseTs = strtotime($rawStart);
            } else {
                // Default to Monday of current week
                $todayTs = time();
                $dowN = intval(date('N', $todayTs)); // 1=Mon..7=Sun
                $baseTs = strtotime('-' . ($dowN - 1) . ' days', $todayTs);
            }

            $days = [];
            for ($i = 0; $i < 7; $i++) {
                $dTs = strtotime("+{$i} days", $baseTs);
                $days[] = [
                    'date' => date('Y-m-d', $dTs),
                    'day_of_week' => date('D', $dTs),
                    'label' => date('D d M', $dTs),
                ];
            }

            $fallback = getTenantAttendanceSettingsRow($pdo, $tenant_id);

            $shStmt = $pdo->prepare("SELECT * FROM hrms_shifts WHERE tenant_id = ? AND is_active = 1 ORDER BY start_time ASC, id ASC");
            $shStmt->execute([$tenant_id]);
            $activeShifts = $shStmt->fetchAll(PDO::FETCH_ASSOC);

            $empSql = "SELECT e.id, e.emp_code, e.first_name, e.last_name, e.department_id,
                              d.name AS department_name, des.name AS designation
                       FROM hrms_employees e
                       LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = e.tenant_id
                       LEFT JOIN hrms_designations des ON e.designation_id = des.id
                       WHERE e.tenant_id = ? AND COALESCE(e.status, 'Active') != 'Terminated'";
            $empParams = [$tenant_id];
            if (!$is_admin_or_manager || isset($_GET['ess'])) {
                $empSql .= " AND e.id = ?";
                $empParams[] = intval($current_emp_id ?: 0);
            } elseif (!empty($_GET['department_id'])) {
                $empSql .= " AND e.department_id = ?";
                $empParams[] = intval($_GET['department_id']);
            }
            $empSql .= " ORDER BY e.first_name ASC, e.last_name ASC";
            $empStmt = $pdo->prepare($empSql);
            $empStmt->execute($empParams);
            $emps = $empStmt->fetchAll(PDO::FETCH_ASSOC);

            $matrix = [];
            foreach ($emps as $e) {
                $eid = intval($e['id']);
                $cells = [];
                foreach ($days as $d) {
                    $eff = getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $eid, $d['date'], $fallback);
                    $offs = array_filter(array_map('trim', explode(',', (string)($eff['weekly_offs'] ?? 'Sun'))));
                    $isOff = in_array($d['day_of_week'], $offs, true);
                    $cells[] = [
                        'date' => $d['date'],
                        'day_of_week' => $d['day_of_week'],
                        'shift_id' => $eff['shift_id'],
                        'shift_name' => $eff['shift_name'],
                        'start_time' => substr((string)$eff['shift_start'], 0, 5),
                        'end_time' => substr((string)$eff['shift_end'], 0, 5),
                        'grace_minutes' => $eff['grace_minutes'],
                        'is_night_shift' => !empty($eff['is_night_shift']),
                        'is_weekly_off' => $isOff,
                        'source' => !empty($eff['shift_id']) ? 'roster' : 'default',
                    ];
                }
                $matrix[] = [
                    'employee_id' => $eid,
                    'emp_code' => $e['emp_code'],
                    'full_name' => trim(($e['first_name'] ?? '') . ' ' . ($e['last_name'] ?? '')),
                    'department_name' => $e['department_name'],
                    'designation' => $e['designation'],
                    'cells' => $cells,
                ];
            }

            echo json_encode([
                "success" => true,
                "data" => [
                    "week_start" => $days[0]['date'],
                    "week_end" => $days[6]['date'],
                    "days" => $days,
                    "shifts" => $activeShifts,
                    "rows" => $matrix,
                ],
            ]);
            exit;
        }

        if ($action === 'my_shift') {
            $empId = (!empty($_GET['employee_id']) && $is_admin_or_manager) ? intval($_GET['employee_id']) : $current_emp_id;
            $date = $_GET['date'] ?? date('Y-m-d');
            $fallback = getTenantAttendanceSettingsRow($pdo, $tenant_id);
            $effective = $empId
                ? getEmployeeEffectiveShiftForDate($pdo, $tenant_id, $empId, $date, $fallback)
                : getEmployeeEffectiveShiftForDate($pdo, $tenant_id, 0, $date, $fallback);
            echo json_encode(["success" => true, "data" => $effective]);
            exit;
        }

        // Default GET: list shifts
        $stmt = $pdo->prepare("SELECT s.*,
                (SELECT COUNT(DISTINCT r.employee_id) FROM hrms_shift_rosters r WHERE r.shift_id = s.id AND r.tenant_id = s.tenant_id AND (r.effective_to IS NULL OR r.effective_to >= CURDATE())) AS assigned_count
            FROM hrms_shifts s
            WHERE s.tenant_id = ?
            ORDER BY s.is_active DESC, s.start_time ASC, s.id DESC");
        $stmt->execute([$tenant_id]);
        echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        break;

    case 'POST':
    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Only Admin or Manager can manage shifts and rosters."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'bulk_assign_week') {
            $shiftId = intval($input['shift_id'] ?? 0);
            $empIds = !empty($input['employee_ids']) && is_array($input['employee_ids'])
                ? array_values(array_unique(array_filter(array_map('intval', $input['employee_ids']))))
                : (!empty($input['employee_id']) ? [intval($input['employee_id'])] : []);
            $daysArr = (!empty($input['days']) && is_array($input['days']))
                ? array_values(array_unique(array_filter(array_map('trim', $input['days']))))
                : [null];
            $effFrom = trim((string)($input['effective_from'] ?? date('Y-m-d')));
            $effTo = !empty($input['effective_to']) ? trim((string)$input['effective_to']) : null;
            $notes = trim((string)($input['notes'] ?? '')) ?: null;

            if ($shiftId <= 0 || empty($empIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Select a shift and at least one employee."]);
                exit;
            }

            $chkS = $pdo->prepare("SELECT id FROM hrms_shifts WHERE id = ? AND tenant_id = ? LIMIT 1");
            $chkS->execute([$shiftId, $tenant_id]);
            if (!$chkS->fetchColumn()) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Shift not found."]);
                exit;
            }

            $delExact = $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE tenant_id = ? AND employee_id = ? AND effective_from = ? AND COALESCE(day_of_week, '') = COALESCE(?, '')");
            $ins = $pdo->prepare("INSERT INTO hrms_shift_rosters (tenant_id, employee_id, shift_id, effective_from, effective_to, day_of_week, notes) VALUES (?, ?, ?, ?, ?, ?, ?)");

            $cnt = 0;
            foreach ($empIds as $eid) {
                foreach ($daysArr as $dowItem) {
                    $dowVal = ($dowItem !== null && $dowItem !== '') ? $dowItem : null;
                    $delExact->execute([$tenant_id, $eid, $effFrom, $dowVal]);
                    $ins->execute([$tenant_id, $eid, $shiftId, $effFrom, $effTo, $dowVal, $notes]);
                    $cnt++;
                }
            }
            echo json_encode(["success" => true, "count" => $cnt, "message" => "Updated {$cnt} roster rule(s)."]);
            exit;
        }

        if ($action === 'assign_roster') {
            $shiftId = intval($input['shift_id'] ?? 0);
            $empIds = !empty($input['employee_ids']) && is_array($input['employee_ids'])
                ? array_values(array_unique(array_filter(array_map('intval', $input['employee_ids']))))
                : (!empty($input['employee_id']) ? [intval($input['employee_id'])] : []);
            $effFrom = trim((string)($input['effective_from'] ?? date('Y-m-d')));
            $effTo = !empty($input['effective_to']) ? trim((string)$input['effective_to']) : null;
            $dow = !empty($input['day_of_week']) ? trim((string)$input['day_of_week']) : null;
            $notes = trim((string)($input['notes'] ?? '')) ?: null;

            if ($shiftId <= 0 || empty($empIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Select a shift and at least one employee."]);
                exit;
            }

            $chkS = $pdo->prepare("SELECT id FROM hrms_shifts WHERE id = ? AND tenant_id = ? LIMIT 1");
            $chkS->execute([$shiftId, $tenant_id]);
            if (!$chkS->fetchColumn()) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Shift not found."]);
                exit;
            }

            // Close any previous open-ended default assignment when assigning a full-week roster from $effFrom
            $closePrev = $pdo->prepare("UPDATE hrms_shift_rosters
                SET effective_to = DATE_SUB(?, INTERVAL 1 DAY)
                WHERE tenant_id = ? AND employee_id = ? AND effective_to IS NULL AND effective_from < ? AND (? IS NULL AND (day_of_week IS NULL OR day_of_week = ''))");
            $ins = $pdo->prepare("INSERT INTO hrms_shift_rosters (tenant_id, employee_id, shift_id, effective_from, effective_to, day_of_week, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?)");

            $cnt = 0;
            foreach ($empIds as $eid) {
                $closePrev->execute([$effFrom, $tenant_id, $eid, $effFrom, $dow]);
                $ins->execute([$tenant_id, $eid, $shiftId, $effFrom, $effTo, $dow, $notes]);
                $cnt++;
            }
            echo json_encode(["success" => true, "count" => $cnt, "message" => "Assigned shift to {$cnt} employee(s)."]);
            exit;
        }

        // Create or Update Shift
        $id = intval($input['id'] ?? 0);
        $name = trim((string)($input['name'] ?? ''));
        if ($name === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Shift name is required."]);
            exit;
        }
        $code = trim((string)($input['code'] ?? '')) ?: null;
        $startTime = trim((string)($input['start_time'] ?? '09:30:00'));
        if (strlen($startTime) === 5) $startTime .= ':00';
        $endTime = trim((string)($input['end_time'] ?? '18:30:00'));
        if (strlen($endTime) === 5) $endTime .= ':00';
        $graceMin = max(0, intval($input['grace_minutes'] ?? 15));
        $halfHrs = max(0.5, floatval($input['half_day_hours'] ?? 4.5));
        $fullHrs = max($halfHrs, floatval($input['full_day_hours'] ?? 8.0));
        $weeklyOffs = trim((string)($input['weekly_offs'] ?? 'Sun')) ?: 'Sun';
        $isNight = !empty($input['is_night_shift']) ? 1 : 0;
        $isActive = array_key_exists('is_active', $input) ? (!empty($input['is_active']) ? 1 : 0) : 1;

        if ($id > 0) {
            $upd = $pdo->prepare("UPDATE hrms_shifts
                SET name = ?, code = ?, start_time = ?, end_time = ?, grace_minutes = ?, half_day_hours = ?, full_day_hours = ?, weekly_offs = ?, is_night_shift = ?, is_active = ?
                WHERE id = ? AND tenant_id = ?");
            $upd->execute([$name, $code, $startTime, $endTime, $graceMin, $halfHrs, $fullHrs, $weeklyOffs, $isNight, $isActive, $id, $tenant_id]);
            echo json_encode(["success" => true, "id" => $id, "message" => "Shift updated."]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_shifts
                (tenant_id, name, code, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, weekly_offs, is_night_shift, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([$tenant_id, $name, $code, $startTime, $endTime, $graceMin, $halfHrs, $fullHrs, $weeklyOffs, $isNight, $isActive]);
            echo json_encode(["success" => true, "id" => intval($pdo->lastInsertId()), "message" => "Shift created."]);
        }
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized."]);
            exit;
        }
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }
        if ($action === 'roster') {
            $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Roster assignment removed."]);
        } else {
            $pdo->prepare("DELETE FROM hrms_shift_rosters WHERE shift_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            $pdo->prepare("DELETE FROM hrms_shifts WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Shift deleted."]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
