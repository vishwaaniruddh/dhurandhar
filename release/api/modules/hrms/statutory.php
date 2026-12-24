<?php
// HRMS Statutory Compliance & Tax Engine API (PF / ESIC / PT / TDS)
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/statutory_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';
ensureHrmsStatutorySchema($pdo);

$user_context = getCurrentUserContext();
$role = strtolower($user_context['role'] ?? ($_SESSION['role'] ?? 'admin'));
$is_admin_or_manager = in_array($role, ['admin', 'manager', 'superadmin'], true);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

$settings = getTenantStatutorySettings($pdo, $tenant_id);
$fy = trim((string)($_GET['financial_year'] ?? $settings['financial_year'] ?? '2026-27'));

switch ($method) {
    case 'GET':
        if ($action === 'settings') {
            echo json_encode([
                "success" => true,
                "data" => $settings,
                "pt_presets" => getStatePtPresets()
            ]);
            exit;
        }

        if ($action === 'tax_calculator') {
            $annualGross = floatval($_GET['annual_gross'] ?? 0);
            if ($annualGross <= 0 && !empty($_GET['ctc_monthly'])) {
                $annualGross = floatval($_GET['ctc_monthly']) * 12.0;
            }
            $decl = [
                'sec_80c' => floatval($_GET['sec_80c'] ?? 0),
                'sec_80d' => floatval($_GET['sec_80d'] ?? 0),
                'hra_exemption_annual' => floatval($_GET['hra_exemption_annual'] ?? 0),
                'other_exemptions_annual' => floatval($_GET['other_exemptions_annual'] ?? 0),
                'previous_employer_taxable' => floatval($_GET['previous_employer_taxable'] ?? 0),
                'previous_employer_tds' => floatval($_GET['previous_employer_tds'] ?? 0),
            ];
            $empPfAnnual = floatval($_GET['emp_pf_annual'] ?? 0);

            $newRes = computeAnnualIncomeTax($annualGross, 'new', $decl, $empPfAnnual);
            $oldRes = computeAnnualIncomeTax($annualGross, 'old', $decl, $empPfAnnual);
            $recommended = $newRes['net_annual_tax'] <= $oldRes['net_annual_tax'] ? 'new' : 'old';

            echo json_encode([
                "success" => true,
                "data" => [
                    "new_regime" => $newRes,
                    "old_regime" => $oldRes,
                    "recommended" => $recommended,
                    "annual_savings" => round(abs($newRes['net_annual_tax'] - $oldRes['net_annual_tax']), 2)
                ]
            ]);
            exit;
        }

        if ($action === 'compliance_report') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can view compliance challan reports."]);
                exit;
            }
            $month = intval($_GET['month'] ?? date('n'));
            $year = intval($_GET['year'] ?? date('Y'));

            $stmt = $pdo->prepare("
                SELECT pr.id, pr.employee_id, pr.month, pr.year, pr.gross_salary, pr.net_salary, pr.status,
                       pr.pf_employee, pr.pf_employer, pr.esi_employee, pr.esi_employer, pr.pt_tax, pr.tds_tax, pr.tax_regime_used,
                       CONCAT(e.first_name, ' ', e.last_name) AS employee_name, e.emp_code,
                       d.name AS department_name,
                       td.pan_number, td.uan_number, td.esic_number,
                       bd.pan_number AS bank_pan_number
                FROM hrms_payroll_runs pr
                JOIN hrms_employees e ON pr.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_employee_tax_declarations td ON td.employee_id = pr.employee_id AND td.tenant_id = pr.tenant_id AND td.financial_year = ?
                LEFT JOIN hrms_employee_bank_details bd ON bd.employee_id = pr.employee_id
                WHERE pr.tenant_id = ? AND pr.month = ? AND pr.year = ?
                ORDER BY e.first_name ASC
            ");
            $stmt->execute([$fy, $tenant_id, $month, $year]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $totals = [
                'employees_count' => count($rows),
                'pf_employee_total' => 0.0,
                'pf_employer_total' => 0.0,
                'esi_employee_total' => 0.0,
                'esi_employer_total' => 0.0,
                'pt_total' => 0.0,
                'tds_total' => 0.0,
            ];
            foreach ($rows as &$r) {
                $r['pan_number'] = $r['pan_number'] ?: ($r['bank_pan_number'] ?: null);
                $totals['pf_employee_total'] += floatval($r['pf_employee'] ?? 0);
                $totals['pf_employer_total'] += floatval($r['pf_employer'] ?? 0);
                $totals['esi_employee_total'] += floatval($r['esi_employee'] ?? 0);
                $totals['esi_employer_total'] += floatval($r['esi_employer'] ?? 0);
                $totals['pt_total'] += floatval($r['pt_tax'] ?? 0);
                $totals['tds_total'] += floatval($r['tds_tax'] ?? 0);
            }
            foreach ($totals as $k => $v) {
                if ($k !== 'employees_count') $totals[$k] = round($v, 2);
            }

            echo json_encode([
                "success" => true,
                "data" => [
                    "month" => $month,
                    "year" => $year,
                    "financial_year" => $fy,
                    "pt_state" => $settings['pt_state'],
                    "totals" => $totals,
                    "rows" => $rows,
                ]
            ]);
            exit;
        }

        // List Employee Tax Declarations + Statutory Flags
        if (!$is_admin_or_manager && !$current_emp_id) {
            echo json_encode(["success" => true, "data" => [], "settings" => $settings]);
            exit;
        }

        $sql = "SELECT e.id AS employee_id,
                    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
                    e.emp_code,
                    d.name AS department_name,
                    COALESCE(ss.ctc_annual, COALESCE(ss.net_salary, 0) * 12) AS ctc_annual,
                    COALESCE(ss.basic, 0) AS basic,
                    COALESCE(ss.da, 0) AS da,
                    (COALESCE(ss.basic, 0) + COALESCE(ss.hra, 0) + COALESCE(ss.da, 0) + COALESCE(ss.special_allowance, 0)) AS monthly_gross,
                    bd.pan_number AS bank_pan_number,
                    td.id AS declaration_id,
                    COALESCE(td.financial_year, ?) AS financial_year,
                    COALESCE(td.tax_regime, ?) AS tax_regime,
                    COALESCE(td.pan_number, bd.pan_number) AS pan_number,
                    td.uan_number,
                    td.esic_number,
                    COALESCE(td.pf_applicable, 1) AS pf_applicable,
                    COALESCE(td.esi_applicable, 1) AS esi_applicable,
                    COALESCE(td.pt_applicable, 1) AS pt_applicable,
                    td.pf_restrict_to_ceiling,
                    COALESCE(td.sec_80c, 0) AS sec_80c,
                    COALESCE(td.sec_80d, 0) AS sec_80d,
                    COALESCE(td.hra_exemption_annual, 0) AS hra_exemption_annual,
                    COALESCE(td.other_exemptions_annual, 0) AS other_exemptions_annual,
                    COALESCE(td.previous_employer_taxable, 0) AS previous_employer_taxable,
                    COALESCE(td.previous_employer_tds, 0) AS previous_employer_tds,
                    td.tds_override_monthly
                FROM hrms_employees e
                LEFT JOIN hrms_departments d ON e.department_id = d.id AND d.tenant_id = e.tenant_id
                LEFT JOIN hrms_salary_structures ss ON e.id = ss.employee_id AND ss.tenant_id = e.tenant_id
                LEFT JOIN hrms_employee_bank_details bd ON e.id = bd.employee_id
                LEFT JOIN hrms_employee_tax_declarations td ON e.id = td.employee_id AND td.tenant_id = e.tenant_id AND td.financial_year = ?
                WHERE e.tenant_id = ? AND e.status IN ('Active', 'On Probation')";
        $params = [$fy, $settings['default_tax_regime'], $fy, $tenant_id];

        if (!$is_admin_or_manager || isset($_GET['ess'])) {
            $sql .= " AND e.id = ?";
            $params[] = intval($current_emp_id);
        } elseif (!empty($_GET['employee_id'])) {
            $sql .= " AND e.id = ?";
            $params[] = intval($_GET['employee_id']);
        }
        $sql .= " ORDER BY e.first_name ASC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $list = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($list as &$row) {
            $mGross = floatval($row['monthly_gross'] ?? 0);
            if ($mGross <= 0 && floatval($row['ctc_annual'] ?? 0) > 0) {
                $mGross = round(floatval($row['ctc_annual']) / 12.0, 2);
            }
            $preview = calculateMonthlyStatutoryForEmployee($settings, $row, [
                'base_basic' => floatval($row['basic'] ?? 0),
                'base_da' => floatval($row['da'] ?? 0),
                'base_gross' => $mGross,
                'earned_basic' => floatval($row['basic'] ?? 0),
                'earned_da' => floatval($row['da'] ?? 0),
                'earned_gross' => $mGross,
                'ot_pay' => 0.0,
                'month' => intval(date('n')),
                'paid_days' => 30,
            ]);
            $row['preview'] = $preview;
        }

        echo json_encode([
            "success" => true,
            "data" => $list,
            "my_employee_id" => $current_emp_id ? intval($current_emp_id) : null,
            "settings" => $settings,
            "pt_presets" => getStatePtPresets()
        ]);
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'settings') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only Admin or Manager can update statutory rules."]);
                exit;
            }
            $saved = saveTenantStatutorySettings($pdo, $tenant_id, $input);
            echo json_encode(["success" => true, "data" => $saved, "message" => "Statutory & tax settings updated."]);
            exit;
        }

        // Save Employee Tax Declaration & Statutory Flags
        $empId = $input['employee_id'] ?? null;
        if (!$is_admin_or_manager || empty($empId) || strtolower(trim((string)$empId)) === 'me') {
            if (!$current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "No employee record linked to your account."]);
                exit;
            }
            $empId = $current_emp_id;
        } else {
            $empId = intval($empId);
        }

        $declFy = trim((string)($input['financial_year'] ?? $settings['financial_year'] ?? '2026-27')) ?: '2026-27';
        $regime = strtolower(trim((string)($input['tax_regime'] ?? $settings['default_tax_regime'] ?? 'new'))) === 'old' ? 'old' : 'new';
        $pan = isset($input['pan_number']) ? strtoupper(trim((string)$input['pan_number'])) : null;
        if ($pan === '') $pan = null;
        $uan = isset($input['uan_number']) ? trim((string)$input['uan_number']) : null;
        if ($uan === '') $uan = null;
        $esic = isset($input['esic_number']) ? trim((string)$input['esic_number']) : null;
        if ($esic === '') $esic = null;

        $sec80c = max(0.0, round(floatval($input['sec_80c'] ?? 0), 2));
        $sec80d = max(0.0, round(floatval($input['sec_80d'] ?? 0), 2));
        $hraEx = max(0.0, round(floatval($input['hra_exemption_annual'] ?? 0), 2));
        $otherEx = max(0.0, round(floatval($input['other_exemptions_annual'] ?? 0), 2));
        $prevTaxable = max(0.0, round(floatval($input['previous_employer_taxable'] ?? 0), 2));
        $prevTds = max(0.0, round(floatval($input['previous_employer_tds'] ?? 0), 2));

        $existing = getEmployeeTaxDeclaration($pdo, $tenant_id, $empId, $declFy);

        if ($is_admin_or_manager) {
            $pfApp = array_key_exists('pf_applicable', $input) ? (!empty($input['pf_applicable']) ? 1 : 0) : intval($existing['pf_applicable'] ?? 1);
            $esiApp = array_key_exists('esi_applicable', $input) ? (!empty($input['esi_applicable']) ? 1 : 0) : intval($existing['esi_applicable'] ?? 1);
            $ptApp = array_key_exists('pt_applicable', $input) ? (!empty($input['pt_applicable']) ? 1 : 0) : intval($existing['pt_applicable'] ?? 1);
            $pfCap = array_key_exists('pf_restrict_to_ceiling', $input)
                ? ($input['pf_restrict_to_ceiling'] === null || $input['pf_restrict_to_ceiling'] === '' ? null : (!empty($input['pf_restrict_to_ceiling']) ? 1 : 0))
                : ($existing['pf_restrict_to_ceiling'] ?? null);
            $tdsOvr = array_key_exists('tds_override_monthly', $input)
                ? ($input['tds_override_monthly'] === null || $input['tds_override_monthly'] === '' ? null : round(max(0, floatval($input['tds_override_monthly'])), 2))
                : ($existing['tds_override_monthly'] ?? null);
        } else {
            // Non-admin employees can only declare regime/PAN/80C/80D/HRA; Admin retains applicability overrides
            $pfApp = intval($existing['pf_applicable'] ?? 1);
            $esiApp = intval($existing['esi_applicable'] ?? 1);
            $ptApp = intval($existing['pt_applicable'] ?? 1);
            $pfCap = $existing['pf_restrict_to_ceiling'] ?? null;
            $tdsOvr = $existing['tds_override_monthly'] ?? null;
            $uan = $existing['uan_number'] ?? $uan;
            $esic = $existing['esic_number'] ?? $esic;
        }

        if ($existing) {
            $upd = $pdo->prepare("UPDATE hrms_employee_tax_declarations
                SET tax_regime = ?, pan_number = ?, uan_number = ?, esic_number = ?,
                    pf_applicable = ?, esi_applicable = ?, pt_applicable = ?, pf_restrict_to_ceiling = ?,
                    sec_80c = ?, sec_80d = ?, hra_exemption_annual = ?, other_exemptions_annual = ?,
                    previous_employer_taxable = ?, previous_employer_tds = ?, tds_override_monthly = ?
                WHERE id = ? AND tenant_id = ?");
            $upd->execute([
                $regime, $pan, $uan, $esic,
                $pfApp, $esiApp, $ptApp, $pfCap,
                $sec80c, $sec80d, $hraEx, $otherEx,
                $prevTaxable, $prevTds, $tdsOvr,
                $existing['id'], $tenant_id
            ]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_employee_tax_declarations
                (tenant_id, employee_id, financial_year, tax_regime, pan_number, uan_number, esic_number,
                 pf_applicable, esi_applicable, pt_applicable, pf_restrict_to_ceiling,
                 sec_80c, sec_80d, hra_exemption_annual, other_exemptions_annual,
                 previous_employer_taxable, previous_employer_tds, tds_override_monthly)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([
                $tenant_id, $empId, $declFy, $regime, $pan, $uan, $esic,
                $pfApp, $esiApp, $ptApp, $pfCap,
                $sec80c, $sec80d, $hraEx, $otherEx,
                $prevTaxable, $prevTds, $tdsOvr
            ]);
        }

        echo json_encode(["success" => true, "message" => "Tax declaration & statutory profile saved."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
