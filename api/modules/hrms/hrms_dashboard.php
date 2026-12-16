<?php
// HRMS Dashboard API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/offices_helper.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
ensureHrmsOfficesAndGeofenceSchema($pdo);

if ($method !== 'GET') {
    echo json_encode(["success" => false, "error" => "Only GET method is supported."]);
    exit;
}

$today = !empty($_GET['date']) ? $_GET['date'] : date('Y-m-d');
$current_month = date('n', strtotime($today));
$current_year = date('Y', strtotime($today));

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_ess = isset($_GET['ess']) || in_array($role, ['employee', 'staff']);

$attSettingsRow = getTenantAttendanceSettingsRow($pdo, $tenant_id);
$attendance_policy = [
    "geofence_enabled" => !empty($attSettingsRow['geofence_enabled']) ? 1 : 0,
    "geofence_radius_meters" => max(10, intval($attSettingsRow['geofence_radius_meters'] ?? 100)),
    "allow_wfh" => !array_key_exists('allow_wfh', $attSettingsRow) || !empty($attSettingsRow['allow_wfh']) ? 1 : 0,
];

if ($is_ess) {
    $current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
    if (!$current_emp_id) {
        echo json_encode(["success" => true, "data" => ["is_ess" => true, "attendance_policy" => $attendance_policy, "error" => "No employee record linked to your user account."]]);
        exit;
    }
    
    // ESS Dashboard Data
    // My Attendance today
    $att = $pdo->prepare("SELECT a.status, a.work_mode, a.office_id, a.clock_in, a.clock_out, a.clock_in_distance_m, a.clock_out_distance_m, o.name as office_name
        FROM hrms_attendance a
        LEFT JOIN hrms_offices o ON a.office_id = o.id
        WHERE a.employee_id = ? AND a.date = ? AND a.tenant_id = ?");
    $att->execute([$current_emp_id, $today, $tenant_id]);
    $my_attendance = $att->fetch();
    $my_office = getEmployeeAssignedOffice($pdo, $tenant_id, $current_emp_id);
    
    // My Leave Balances
    $lb = $pdo->prepare("SELECT lb.*, lt.name as leave_type_name FROM hrms_leave_balances lb JOIN hrms_leave_types lt ON lb.leave_type_id = lt.id WHERE lb.employee_id = ? AND lb.year = ? AND lb.tenant_id = ?");
    $lb->execute([$current_emp_id, $current_year, $tenant_id]);
    $my_leaves = $lb->fetchAll();
    
    // My Recent Payslips
    $ps = $pdo->prepare("SELECT month, year, net_salary, status FROM hrms_payroll_runs WHERE employee_id = ? AND tenant_id = ? ORDER BY year DESC, month DESC LIMIT 3");
    $ps->execute([$current_emp_id, $tenant_id]);
    $my_payslips = $ps->fetchAll();
    
    // Upcoming Holidays
    $hol = $pdo->prepare("SELECT name as title, date as from_date, date as to_date FROM hrms_holidays WHERE date >= ? AND tenant_id = ? ORDER BY date ASC LIMIT 3");
    $hol->execute([$today, $tenant_id]);
    $upcoming_holidays = $hol->fetchAll();

    echo json_encode([
        "success" => true,
        "data" => [
            "is_ess" => true,
            "my_employee_id" => intval($current_emp_id),
            "my_attendance" => $my_attendance,
            "my_office" => $my_office,
            "attendance_policy" => $attendance_policy,
            "my_leaves" => $my_leaves,
            "my_payslips" => $my_payslips,
            "upcoming_holidays" => $upcoming_holidays
        ]
    ]);
    exit;
}

// Total employees
$total_emp = $pdo->prepare("SELECT COUNT(*) as count FROM hrms_employees WHERE tenant_id = ? AND status = 'Active'");
$total_emp->execute([$tenant_id]);
$total_employees = $total_emp->fetch()['count'];

// Department breakdown
$dept_breakdown = $pdo->prepare("SELECT d.name, COUNT(e.id) as count FROM hrms_departments d LEFT JOIN hrms_employees e ON d.id = e.department_id AND e.tenant_id = d.tenant_id AND e.status = 'Active' WHERE d.tenant_id = ? GROUP BY d.id, d.name ORDER BY count DESC");
$dept_breakdown->execute([$tenant_id]);
$departments = $dept_breakdown->fetchAll();

// Today's attendance summary
$att_today = $pdo->prepare("SELECT status, COUNT(*) as count FROM hrms_attendance WHERE date = ? AND tenant_id = ? GROUP BY status");
$att_today->execute([$today, $tenant_id]);
$attendance_today = [];
$total_marked = 0;
foreach ($att_today->fetchAll() as $a) {
    $attendance_today[$a['status']] = (int)$a['count'];
    $total_marked += (int)$a['count'];
}
$attendance_today['Not Marked'] = max(0, $total_employees - $total_marked);

// Structured attendance counts for dashboard metrics
$half_day = ($attendance_today['Half-Day'] ?? 0) + ($attendance_today['Half Day'] ?? 0);
$on_leave = ($attendance_today['On Leave'] ?? 0) + ($attendance_today['Leave'] ?? 0);

$attendance_summary = [
    'present_count' => (int)($attendance_today['Present'] ?? 0),
    'late_count' => (int)($attendance_today['Late'] ?? 0),
    'on_leave_count' => (int)$on_leave,
    'half_day_count' => (int)$half_day,
    'absent_count' => (int)($attendance_today['Absent'] ?? 0),
    'not_marked_count' => (int)($attendance_today['Not Marked'] ?? 0),
    'total_marked' => (int)$total_marked
];

// Pending leave requests
$pending_leaves = $pdo->prepare("SELECT COUNT(*) as count FROM hrms_leave_requests WHERE status = 'Pending' AND tenant_id = ?");
$pending_leaves->execute([$tenant_id]);
$pending_leave_count = $pending_leaves->fetch()['count'];

// Recent leave requests
$recent_leaves = $pdo->prepare("SELECT lr.*, lt.name as leave_type_name, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code
    FROM hrms_leave_requests lr
    JOIN hrms_leave_types lt ON lr.leave_type_id = lt.id
    JOIN hrms_employees e ON lr.employee_id = e.id
    WHERE lr.tenant_id = ? ORDER BY lr.created_at DESC LIMIT 5");
$recent_leaves->execute([$tenant_id]);
$recent_leave_requests = $recent_leaves->fetchAll();

// Upcoming birthdays (this week)
$week_start = date('m-d');
$week_end = date('m-d', strtotime('+7 days'));
$birthdays = $pdo->prepare("SELECT first_name, last_name, emp_code, dob FROM hrms_employees WHERE tenant_id = ? AND status = 'Active' AND dob IS NOT NULL AND DATE_FORMAT(dob, '%m-%d') BETWEEN ? AND ? ORDER BY DATE_FORMAT(dob, '%m-%d') ASC LIMIT 5");
$birthdays->execute([$tenant_id, $week_start, $week_end]);
$upcoming_birthdays = $birthdays->fetchAll();

// Recent hires (last 30 days)
$recent_hires = $pdo->prepare("SELECT first_name, last_name, emp_code, department_id, date_of_joining, (SELECT name FROM hrms_departments WHERE id = e.department_id) as department_name FROM hrms_employees e WHERE e.tenant_id = ? AND e.date_of_joining >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) ORDER BY e.date_of_joining DESC LIMIT 5");
$recent_hires->execute([$tenant_id]);
$new_hires = $recent_hires->fetchAll();

// Employee status breakdown
$status_breakdown = $pdo->prepare("SELECT status, COUNT(*) as count FROM hrms_employees WHERE tenant_id = ? GROUP BY status");
$status_breakdown->execute([$tenant_id]);
$employee_statuses = $status_breakdown->fetchAll();

// Monthly payroll summary
$payroll_summary = $pdo->prepare("SELECT SUM(net_salary) as total_payroll, COUNT(*) as employee_count, status FROM hrms_payroll_runs WHERE month = ? AND year = ? AND tenant_id = ? GROUP BY status");
$payroll_summary->execute([$current_month, $current_year, $tenant_id]);
$payroll_data = $payroll_summary->fetchAll();

// Recruitment ATS stats
$active_jobs = $pdo->prepare("SELECT COUNT(*) as count FROM hrms_job_openings WHERE tenant_id = ? AND status = 'Open'");
$active_jobs->execute([$tenant_id]);
$active_jobs_count = $active_jobs->fetch()['count'];

$candidates = $pdo->prepare("SELECT COUNT(*) as count FROM hrms_candidates WHERE tenant_id = ? AND stage NOT IN ('Hired', 'Rejected')");
$candidates->execute([$tenant_id]);
$candidates_count = $candidates->fetch()['count'];

$interviews = $pdo->prepare("SELECT COUNT(*) as count FROM hrms_interviews WHERE tenant_id = ? AND status = 'Scheduled'");
$interviews->execute([$tenant_id]);
$interviews_count = $interviews->fetch()['count'];

$recent_cands = $pdo->prepare("SELECT c.id, c.first_name, c.last_name, c.email, c.stage, c.experience_years, j.title as job_title 
    FROM hrms_candidates c 
    JOIN hrms_job_openings j ON c.job_opening_id = j.id AND c.tenant_id = j.tenant_id
    WHERE c.tenant_id = ? 
    ORDER BY c.created_at DESC LIMIT 5");
$recent_cands->execute([$tenant_id]);
$recent_candidates = $recent_cands->fetchAll();

// Attendance velocity (past 14 days)
$att_history = $pdo->prepare("SELECT date, status, COUNT(*) as count 
    FROM hrms_attendance 
    WHERE tenant_id = ? AND date >= DATE_SUB(?, INTERVAL 14 DAY) 
    GROUP BY date, status 
    ORDER BY date ASC");
$att_history->execute([$tenant_id, $today]);
$dailyMap = [];
foreach ($att_history->fetchAll(PDO::FETCH_ASSOC) as $row) {
    $d = $row['date'];
    if (!isset($dailyMap[$d])) {
        $dailyMap[$d] = ['date' => $d, 'present' => 0, 'late' => 0, 'on_leave' => 0, 'absent' => 0, 'half_day' => 0, 'total' => 0];
    }
    $st = $row['status'];
    $cnt = (int)$row['count'];
    if ($st === 'Present') $dailyMap[$d]['present'] += $cnt;
    elseif ($st === 'Late') $dailyMap[$d]['late'] += $cnt;
    elseif (in_array($st, ['On Leave', 'Leave'])) $dailyMap[$d]['on_leave'] += $cnt;
    elseif (in_array($st, ['Half-Day', 'Half Day'])) $dailyMap[$d]['half_day'] += $cnt;
    elseif ($st === 'Absent') $dailyMap[$d]['absent'] += $cnt;
    $dailyMap[$d]['total'] += $cnt;
}
$attendance_trend = array_values($dailyMap);

// Overtime velocity (past 6 months)
$ot_velocity = [];
try {
    $otStmt = $pdo->prepare("SELECT DATE_FORMAT(date, '%Y-%m') as ym, DATE_FORMAT(date, '%b') as month_name, 
            SUM(overtime_hours) as total_hours, SUM(payout_amount) as total_payout, COUNT(*) as total_claims
        FROM hrms_overtime_records
        WHERE tenant_id = ? AND date >= DATE_SUB(?, INTERVAL 6 MONTH)
        GROUP BY ym, month_name
        ORDER BY ym ASC");
    $otStmt->execute([$tenant_id, $today]);
    $ot_velocity = $otStmt->fetchAll(PDO::FETCH_ASSOC);
} catch (Exception $e) {}

// Diversity analytics (gender & employment type)
$genStmt = $pdo->prepare("SELECT gender, COUNT(*) as count FROM hrms_employees WHERE tenant_id = ? AND status = 'Active' GROUP BY gender");
$genStmt->execute([$tenant_id]);
$gender_distribution = $genStmt->fetchAll(PDO::FETCH_ASSOC);

$typeStmt = $pdo->prepare("SELECT employment_type, COUNT(*) as count FROM hrms_employees WHERE tenant_id = ? AND status = 'Active' GROUP BY employment_type");
$typeStmt->execute([$tenant_id]);
$employment_types = $typeStmt->fetchAll(PDO::FETCH_ASSOC);

// Tenure brackets
$tenureStmt = $pdo->prepare("SELECT 
    SUM(CASE WHEN DATEDIFF(CURDATE(), date_of_joining) < 180 THEN 1 ELSE 0 END) as under_6m,
    SUM(CASE WHEN DATEDIFF(CURDATE(), date_of_joining) BETWEEN 180 AND 365 THEN 1 ELSE 0 END) as m6_to_1y,
    SUM(CASE WHEN DATEDIFF(CURDATE(), date_of_joining) BETWEEN 366 AND 730 THEN 1 ELSE 0 END) as y1_to_2y,
    SUM(CASE WHEN DATEDIFF(CURDATE(), date_of_joining) > 730 THEN 1 ELSE 0 END) as over_2y
    FROM hrms_employees WHERE tenant_id = ? AND status = 'Active' AND date_of_joining IS NOT NULL");
$tenureStmt->execute([$tenant_id]);
$tenure_distribution = $tenureStmt->fetch(PDO::FETCH_ASSOC);

// Department payroll & budget distribution
$deptPay = $pdo->prepare("SELECT d.name as department_name, SUM(COALESCE(ss.net_salary, 0)) as total_payroll, COUNT(e.id) as headcount
    FROM hrms_departments d
    JOIN hrms_employees e ON d.id = e.department_id AND e.tenant_id = d.tenant_id AND e.status = 'Active'
    LEFT JOIN hrms_salary_structures ss ON e.id = ss.employee_id AND ss.tenant_id = e.tenant_id
    WHERE d.tenant_id = ?
    GROUP BY d.id, d.name
    ORDER BY total_payroll DESC");
$deptPay->execute([$tenant_id]);
$department_budget = $deptPay->fetchAll(PDO::FETCH_ASSOC);

// Contractors & Vendor Workforce Summary
$contractors_summary = [
    'active_contractors' => 0,
    'active_vendors' => 0,
    'pending_invoices_count' => 0,
    'pending_invoices_amount' => 0.0
];
try {
    $conStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_contractor_deployments WHERE tenant_id = ? AND status = 'Active'");
    $conStmt->execute([$tenant_id]);
    $contractors_summary['active_contractors'] = (int)$conStmt->fetchColumn();

    $venStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_staffing_vendors WHERE tenant_id = ? AND status = 'Active'");
    $venStmt->execute([$tenant_id]);
    $contractors_summary['active_vendors'] = (int)$venStmt->fetchColumn();

    $invStmt = $pdo->prepare("SELECT COUNT(*) as pending_count, COALESCE(SUM(net_payable), 0) as pending_amount FROM hrms_contractor_invoices WHERE tenant_id = ? AND status IN ('Draft', 'Submitted')");
    $invStmt->execute([$tenant_id]);
    $invD = $invStmt->fetch(PDO::FETCH_ASSOC);
    if ($invD) {
        $contractors_summary['pending_invoices_count'] = (int)$invD['pending_count'];
        $contractors_summary['pending_invoices_amount'] = floatval($invD['pending_amount']);
    }
} catch (Exception $e) {}

$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);
$my_attendance = null;
$my_office = null;
if ($current_emp_id) {
    $myAttStmt = $pdo->prepare("SELECT a.status, a.work_mode, a.office_id, a.clock_in, a.clock_out, a.clock_in_distance_m, a.clock_out_distance_m, a.working_hours, o.name as office_name
        FROM hrms_attendance a
        LEFT JOIN hrms_offices o ON a.office_id = o.id
        WHERE a.employee_id = ? AND a.date = ? AND a.tenant_id = ? LIMIT 1");
    $myAttStmt->execute([$current_emp_id, $today, $tenant_id]);
    $my_attendance = $myAttStmt->fetch(PDO::FETCH_ASSOC) ?: null;
    $my_office = getEmployeeAssignedOffice($pdo, $tenant_id, $current_emp_id);
}

echo json_encode([
    "success" => true,
    "data" => [
        "my_employee_id" => $current_emp_id ? (int)$current_emp_id : null,
        "my_attendance" => $my_attendance,
        "my_office" => $my_office,
        "attendance_policy" => $attendance_policy,
        "total_employees" => (int)$total_employees,
        "departments" => $departments,
        "attendance_today" => $attendance_today,
        "attendance" => $attendance_summary,
        "attendance_trend" => $attendance_trend,
        "overtime_velocity" => $ot_velocity,
        "gender_distribution" => $gender_distribution,
        "employment_types" => $employment_types,
        "tenure_distribution" => $tenure_distribution,
        "department_budget" => $department_budget,
        "contractors_summary" => $contractors_summary,
        "pending_leave_count" => (int)$pending_leave_count,
        "recent_leave_requests" => $recent_leave_requests,
        "upcoming_birthdays" => $upcoming_birthdays,
        "recent_hires" => $new_hires,
        "employee_statuses" => $employee_statuses,
        "payroll_summary" => $payroll_data,
        "recruitment" => [
            "active_jobs_count" => (int)$active_jobs_count,
            "candidates_count" => (int)$candidates_count,
            "interviews_count" => (int)$interviews_count,
            "recent_candidates" => $recent_candidates
        ]
    ]
]);
?>
