<?php
// HRMS Payroll API with Formula Engine & Custom Salary Structures
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/formula_engine.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        if ($action === 'structure') {
            // Get salary structures
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id;
            }

            $sql = "SELECT ss.*, t.name as template_name, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, d.name as department_name, des.name as designation_name
                FROM hrms_salary_structures ss
                JOIN hrms_employees e ON ss.employee_id = e.id
                LEFT JOIN hrms_salary_templates t ON ss.template_id = t.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                WHERE ss.tenant_id = ?";
            $params = [$tenant_id];
            
            if ($employee_id) {
                $sql .= " AND ss.employee_id = ?";
                $params[] = $employee_id;
            }
            
            $sql .= " ORDER BY e.first_name";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $structures = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Decode breakdown_json for frontend ease
            foreach ($structures as &$s) {
                if (!empty($s['breakdown_json'])) {
                    $s['breakdown'] = json_decode($s['breakdown_json'], true);
                } else {
                    $s['breakdown'] = null;
                }
            }

            echo json_encode(["success" => true, "data" => $structures]);
            
        } elseif ($action === 'payslip_items') {
            $payroll_run_id = intval($_GET['payroll_run_id'] ?? 0);
            if (!$payroll_run_id) {
                echo json_encode(["success" => false, "error" => "Payroll run ID is required."]);
                exit;
            }
            $stmt = $pdo->prepare("SELECT * FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ? ORDER BY type DESC, id ASC");
            $stmt->execute([$payroll_run_id, $tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            exit;

        } else {
            // Get payroll runs
            $month = $_GET['month'] ?? date('n');
            $year = $_GET['year'] ?? date('Y');
            $employee_id = $_GET['employee_id'] ?? null;
            
            // Enforce ESS isolation
            if (!$is_admin_or_manager) {
                if (!$current_emp_id) {
                    echo json_encode(["success" => true, "data" => []]);
                    exit;
                }
                $employee_id = $current_emp_id;
            }
            
            $id = $_GET['id'] ?? null;
            if ($id) {
                $sql = "SELECT pr.*, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, e.email, e.phone, e.date_of_joining,
                               d.name as department_name, des.name as designation_name,
                               ss.basic, ss.hra, ss.da, ss.special_allowance, ss.pf_deduction, ss.esi_deduction, ss.tax_deduction, ss.other_deductions,
                               ss.template_id, ss.ctc_annual, ss.ctc_monthly, ss.breakdown_json,
                               bd.bank_name, bd.account_number, bd.ifsc_code, bd.pan_number
                    FROM hrms_payroll_runs pr
                    JOIN hrms_employees e ON pr.employee_id = e.id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id
                    LEFT JOIN hrms_designations des ON e.designation_id = des.id
                    LEFT JOIN hrms_salary_structures ss ON pr.employee_id = ss.employee_id AND pr.tenant_id = ss.tenant_id
                    LEFT JOIN hrms_employee_bank_details bd ON e.id = bd.employee_id
                    WHERE pr.id = ? AND pr.tenant_id = ?";
                $stmt = $pdo->prepare($sql);
                $stmt->execute([$id, $tenant_id]);
                $item = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($item) {
                    // Fetch line items
                    $itemStmt = $pdo->prepare("SELECT * FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ? ORDER BY type DESC, id ASC");
                    $itemStmt->execute([$id, $tenant_id]);
                    $item['items'] = $itemStmt->fetchAll(PDO::FETCH_ASSOC);
                }

                echo json_encode(["success" => true, "data" => $item]);
                exit;
            }

            $sql = "SELECT pr.*, CONCAT(e.first_name, ' ', e.last_name) as employee_name, e.emp_code, e.email, e.phone, e.date_of_joining,
                           d.name as department_name, des.name as designation_name,
                           ss.basic, ss.hra, ss.da, ss.special_allowance, ss.pf_deduction, ss.esi_deduction, ss.tax_deduction, ss.other_deductions,
                           ss.template_id, ss.ctc_annual, ss.ctc_monthly, ss.breakdown_json,
                           bd.bank_name, bd.account_number, bd.ifsc_code, bd.pan_number
                FROM hrms_payroll_runs pr
                JOIN hrms_employees e ON pr.employee_id = e.id
                LEFT JOIN hrms_departments d ON e.department_id = d.id
                LEFT JOIN hrms_designations des ON e.designation_id = des.id
                LEFT JOIN hrms_salary_structures ss ON pr.employee_id = ss.employee_id AND pr.tenant_id = ss.tenant_id
                LEFT JOIN hrms_employee_bank_details bd ON e.id = bd.employee_id
                WHERE pr.tenant_id = ? AND pr.month = ? AND pr.year = ?";
            $params = [$tenant_id, $month, $year];
            
            if ($employee_id) {
                $sql .= " AND pr.employee_id = ?";
                $params[] = $employee_id;
            }
            
            $sql .= " ORDER BY e.first_name";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        }
        break;

    case 'POST':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to modify payroll data."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        
        if ($action === 'structure') {
            // Create/update salary structure
            $employee_id = $input['employee_id'] ?? null;
            $template_id = !empty($input['template_id']) ? intval($input['template_id']) : null;
            $ctc_annual = floatval($input['ctc_annual'] ?? 0);
            $ctc_monthly = floatval($input['ctc_monthly'] ?? 0);
            if (!$ctc_monthly && $ctc_annual > 0) $ctc_monthly = round($ctc_annual / 12, 2);
            if (!$ctc_annual && $ctc_monthly > 0) $ctc_annual = round($ctc_monthly * 12, 2);

            $breakdownArr = null;
            $breakdown_json = null;
            if (isset($input['breakdown']) && is_array($input['breakdown']) && count($input['breakdown']) > 0) {
                $breakdownArr = $input['breakdown'];
                $breakdown_json = json_encode($breakdownArr);
            } elseif (isset($input['breakdown_json']) && is_string($input['breakdown_json']) && !empty($input['breakdown_json'])) {
                $breakdown_json = $input['breakdown_json'];
                $decoded = json_decode($breakdown_json, true);
                if (is_array($decoded) && count($decoded) > 0) {
                    $breakdownArr = $decoded;
                }
            }

            if ($breakdownArr) {
                $gross = 0.0;
                $deductions = 0.0;
                $basic = 0.0; $hra = 0.0; $da = 0.0; $special_allowance = 0.0;
                $pf_deduction = 0.0; $esi_deduction = 0.0; $tax_deduction = 0.0; $other_deductions = 0.0;

                foreach ($breakdownArr as $bItem) {
                    $amt = floatval($bItem['amount'] ?? 0);
                    $bType = ($bItem['type'] ?? 'Earning') === 'Deduction' ? 'Deduction' : 'Earning';
                    $code = strtoupper(trim($bItem['code'] ?? ''));

                    if ($bType === 'Earning') {
                        $gross += $amt;
                        if ($code === 'BASIC') $basic += $amt;
                        elseif ($code === 'HRA') $hra += $amt;
                        elseif ($code === 'DA') $da += $amt;
                        else $special_allowance += $amt;
                    } else {
                        $deductions += $amt;
                        if ($code === 'PF' || $code === 'EPF') $pf_deduction += $amt;
                        elseif ($code === 'ESI') $esi_deduction += $amt;
                        elseif ($code === 'TDS' || $code === 'TAX') $tax_deduction += $amt;
                        else $other_deductions += $amt;
                    }
                }
                if ($ctc_monthly <= 0 && $gross > 0) {
                    $ctc_monthly = round($gross, 2);
                    $ctc_annual = round($gross * 12, 2);
                }
                $net_salary = max(0, round($gross - $deductions, 2));
            } else {
                $basic = floatval($input['basic'] ?? 0);
                $hra = floatval($input['hra'] ?? 0);
                $da = floatval($input['da'] ?? 0);
                $special_allowance = floatval($input['special_allowance'] ?? 0);
                $pf_deduction = floatval($input['pf_deduction'] ?? 0);
                $esi_deduction = floatval($input['esi_deduction'] ?? 0);
                $tax_deduction = floatval($input['tax_deduction'] ?? 0);
                $other_deductions = floatval($input['other_deductions'] ?? 0);
                
                $gross = $basic + $hra + $da + $special_allowance;
                $deductions = $pf_deduction + $esi_deduction + $tax_deduction + $other_deductions;
                $net_salary = max(0, $gross - $deductions);
            }
            
            if (!$employee_id) {
                echo json_encode(["success" => false, "error" => "Employee ID is required."]);
                exit;
            }
            
            // Check if structure exists
            $check = $pdo->prepare("SELECT id FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ?");
            $check->execute([$employee_id, $tenant_id]);
            
            if ($existing = $check->fetch()) {
                $stmt = $pdo->prepare("UPDATE hrms_salary_structures SET template_id = ?, ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?, pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ?, breakdown_json = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$template_id, $ctc_annual, $ctc_monthly, $basic, $hra, $da, $special_allowance, $pf_deduction, $esi_deduction, $tax_deduction, $other_deductions, $net_salary, $breakdown_json, $existing['id'], $tenant_id]);
                echo json_encode(["success" => true, "message" => "Salary structure updated successfully."]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO hrms_salary_structures (employee_id, template_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance, pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, breakdown_json, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([$employee_id, $template_id, $ctc_annual, $ctc_monthly, $basic, $hra, $da, $special_allowance, $pf_deduction, $esi_deduction, $tax_deduction, $other_deductions, $net_salary, $breakdown_json, $tenant_id]);
                echo json_encode(["success" => true, "message" => "Salary structure created successfully."]);
            }

        } elseif ($action === 'clone_structure') {
            $source_emp_id = intval($input['source_employee_id'] ?? 0);
            $target_ids = $input['target_employee_ids'] ?? [];
            if (!$source_emp_id || !is_array($target_ids) || count($target_ids) === 0) {
                echo json_encode(["success" => false, "error" => "Source employee and at least one target employee are required."]);
                exit;
            }

            $srcStmt = $pdo->prepare("SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ? LIMIT 1");
            $srcStmt->execute([$source_emp_id, $tenant_id]);
            $src = $srcStmt->fetch(PDO::FETCH_ASSOC);
            if (!$src) {
                echo json_encode(["success" => false, "error" => "Source salary structure not found."]);
                exit;
            }

            $check = $pdo->prepare("SELECT id FROM hrms_salary_structures WHERE employee_id = ? AND tenant_id = ?");
            $upd = $pdo->prepare("UPDATE hrms_salary_structures SET template_id = ?, ctc_annual = ?, ctc_monthly = ?, basic = ?, hra = ?, da = ?, special_allowance = ?, pf_deduction = ?, esi_deduction = ?, tax_deduction = ?, other_deductions = ?, net_salary = ?, breakdown_json = ? WHERE id = ? AND tenant_id = ?");
            $ins = $pdo->prepare("INSERT INTO hrms_salary_structures (employee_id, template_id, ctc_annual, ctc_monthly, basic, hra, da, special_allowance, pf_deduction, esi_deduction, tax_deduction, other_deductions, net_salary, breakdown_json, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

            $clonedCount = 0;
            $pdo->beginTransaction();
            try {
                foreach ($target_ids as $tid) {
                    $tid = intval($tid);
                    if ($tid <= 0 || $tid === $source_emp_id) continue;
                    $check->execute([$tid, $tenant_id]);
                    if ($ex = $check->fetch()) {
                        $upd->execute([
                            $src['template_id'], $src['ctc_annual'], $src['ctc_monthly'],
                            $src['basic'], $src['hra'], $src['da'], $src['special_allowance'],
                            $src['pf_deduction'], $src['esi_deduction'], $src['tax_deduction'], $src['other_deductions'],
                            $src['net_salary'], $src['breakdown_json'], $ex['id'], $tenant_id
                        ]);
                    } else {
                        $ins->execute([
                            $tid, $src['template_id'], $src['ctc_annual'], $src['ctc_monthly'],
                            $src['basic'], $src['hra'], $src['da'], $src['special_allowance'],
                            $src['pf_deduction'], $src['esi_deduction'], $src['tax_deduction'], $src['other_deductions'],
                            $src['net_salary'], $src['breakdown_json'], $tenant_id
                        ]);
                    }
                    $clonedCount++;
                }
                $pdo->commit();
                echo json_encode([
                    "success" => true,
                    "count" => $clonedCount,
                    "message" => "Salary structure assigned to {$clonedCount} employee(s) successfully."
                ]);
            } catch (Exception $e) {
                $pdo->rollBack();
                echo json_encode(["success" => false, "error" => "Failed to clone structure: " . $e->getMessage()]);
            }
            
        } elseif ($action === 'run') {
            // Run payroll for a month
            $month = intval($input['month'] ?? date('n'));
            $year = intval($input['year'] ?? date('Y'));
            
            // Get all employees with active salary structures
            $employees = $pdo->prepare("SELECT ss.*, e.id as emp_id FROM hrms_salary_structures ss JOIN hrms_employees e ON ss.employee_id = e.id WHERE ss.tenant_id = ? AND e.status = 'Active'");
            $employees->execute([$tenant_id]);
            
            $processed = 0;
            $skippedPaid = 0;
            $otStmt = $pdo->prepare("SELECT COALESCE(SUM(overtime_hours), 0) as ot_hours, COALESCE(SUM(payout_amount), 0) as ot_pay FROM hrms_overtime_records WHERE employee_id = ? AND tenant_id = ? AND MONTH(date) = ? AND YEAR(date) = ? AND status IN ('Approved', 'Paid')");
            $linkOT = $pdo->prepare("UPDATE hrms_overtime_records SET status = 'Paid', payroll_run_id = ? WHERE employee_id = ? AND tenant_id = ? AND MONTH(date) = ? AND YEAR(date) = ? AND status = 'Approved'");

            $checkExistingRun = $pdo->prepare("SELECT id, status, paid_on FROM hrms_payroll_runs WHERE employee_id = ? AND month = ? AND year = ? AND tenant_id = ? ORDER BY FIELD(status, 'Paid', 'Processed'), id DESC LIMIT 1");
            $delRunItems = $pdo->prepare("DELETE FROM hrms_payroll_run_items WHERE payroll_run_id = ? AND tenant_id = ?");
            $insRunItem = $pdo->prepare("INSERT INTO hrms_payroll_run_items (payroll_run_id, component_id, component_code, component_name, type, amount, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");

            foreach ($employees->fetchAll(PDO::FETCH_ASSOC) as $emp) {
                // Never overwrite or reset already-paid payroll slips
                $checkExistingRun->execute([$emp['employee_id'], $month, $year, $tenant_id]);
                $existing = $checkExistingRun->fetch(PDO::FETCH_ASSOC);
                if ($existing && strcasecmp((string)($existing['status'] ?? ''), 'Paid') === 0) {
                    $skippedPaid++;
                    continue;
                }

                // Fetch approved overtime for this employee
                $otStmt->execute([$emp['employee_id'], $tenant_id, $month, $year]);
                $otData = $otStmt->fetch(PDO::FETCH_ASSOC);
                $otHours = floatval($otData['ot_hours'] ?? 0);
                $otPay = floatval($otData['ot_pay'] ?? 0);

                $itemsToSave = [];
                $gross = 0.0;
                $deductions = 0.0;

                // Check if breakdown_json has itemized components
                $breakdown = !empty($emp['breakdown_json']) ? json_decode($emp['breakdown_json'], true) : null;
                if (!empty($breakdown) && is_array($breakdown)) {
                    foreach ($breakdown as $bItem) {
                        $amt = floatval($bItem['amount'] ?? 0);
                        if ($amt <= 0) continue;
                        $bType = $bItem['type'] === 'Deduction' ? 'Deduction' : 'Earning';
                        if ($bType === 'Earning') {
                            $gross += $amt;
                        } else {
                            $deductions += $amt;
                        }
                        $itemsToSave[] = [
                            'component_id' => !empty($bItem['component_id']) ? intval($bItem['component_id']) : null,
                            'component_code' => $bItem['code'] ?? 'HEAD',
                            'component_name' => $bItem['name'] ?? 'Allowance',
                            'type' => $bType,
                            'amount' => $amt
                        ];
                    }
                } else {
                    // Standard fallback
                    $gross = floatval($emp['basic']) + floatval($emp['hra']) + floatval($emp['da']) + floatval($emp['special_allowance']);
                    $deductions = floatval($emp['pf_deduction']) + floatval($emp['esi_deduction']) + floatval($emp['tax_deduction']) + floatval($emp['other_deductions']);

                    if (floatval($emp['basic']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'BASIC', 'component_name' => 'Basic Salary', 'type' => 'Earning', 'amount' => floatval($emp['basic'])];
                    if (floatval($emp['hra']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'HRA', 'component_name' => 'House Rent Allowance (HRA)', 'type' => 'Earning', 'amount' => floatval($emp['hra'])];
                    if (floatval($emp['da']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'DA', 'component_name' => 'Dearness Allowance (DA)', 'type' => 'Earning', 'amount' => floatval($emp['da'])];
                    if (floatval($emp['special_allowance']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'SPECIAL', 'component_name' => 'Special Allowance', 'type' => 'Earning', 'amount' => floatval($emp['special_allowance'])];

                    if (floatval($emp['pf_deduction']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'PF', 'component_name' => 'Provident Fund (PF)', 'type' => 'Deduction', 'amount' => floatval($emp['pf_deduction'])];
                    if (floatval($emp['esi_deduction']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'ESI', 'component_name' => 'ESI Contribution', 'type' => 'Deduction', 'amount' => floatval($emp['esi_deduction'])];
                    if (floatval($emp['tax_deduction']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'TDS', 'component_name' => 'Income Tax (TDS)', 'type' => 'Deduction', 'amount' => floatval($emp['tax_deduction'])];
                    if (floatval($emp['other_deductions']) > 0) $itemsToSave[] = ['component_id' => null, 'component_code' => 'OTHER', 'component_name' => 'Other Deductions', 'type' => 'Deduction', 'amount' => floatval($emp['other_deductions'])];
                }

                $net = max(0, round($gross + $otPay - $deductions, 2));

                if ($existing) {
                    $runId = $existing['id'];
                    $update = $pdo->prepare("UPDATE hrms_payroll_runs SET gross_salary = ?, overtime_hours = ?, overtime_pay = ?, total_deductions = ?, net_salary = ?, status = 'Processed' WHERE id = ?");
                    $update->execute([$gross, $otHours, $otPay, $deductions, $net, $runId]);
                } else {
                    $insert = $pdo->prepare("INSERT INTO hrms_payroll_runs (employee_id, month, year, gross_salary, overtime_hours, overtime_pay, total_deductions, net_salary, status, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Processed', ?)");
                    $insert->execute([$emp['employee_id'], $month, $year, $gross, $otHours, $otPay, $deductions, $net, $tenant_id]);
                    $runId = $pdo->lastInsertId();
                }

                if ($runId) {
                    // Update Overtime Records
                    if ($otPay > 0) {
                        $linkOT->execute([$runId, $emp['employee_id'], $tenant_id, $month, $year]);
                        $itemsToSave[] = [
                            'component_id' => null,
                            'component_code' => 'OVERTIME',
                            'component_name' => 'Overtime Pay (' . number_format($otHours, 1) . ' hrs)',
                            'type' => 'Earning',
                            'amount' => $otPay
                        ];
                    }

                    // Store itemized run items
                    $delRunItems->execute([$runId, $tenant_id]);
                    foreach ($itemsToSave as $sv) {
                        $insRunItem->execute([
                            $runId,
                            $sv['component_id'],
                            $sv['component_code'],
                            $sv['component_name'],
                            $sv['type'],
                            $sv['amount'],
                            $tenant_id
                        ]);
                    }
                }

                $processed++;
            }

            $msg = "Payroll processed for {$processed} employee(s).";
            if ($skippedPaid > 0) {
                $msg .= " {$skippedPaid} already-paid record(s) preserved unchanged.";
            }
            echo json_encode([
                "success" => true,
                "processed" => $processed,
                "skipped_paid" => $skippedPaid,
                "message" => $msg
            ]);
        }
        break;

    case 'PUT':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to modify payroll data."]);
            exit;
        }
        $input = json_decode(file_get_contents("php://input"), true);
        $id = $input['id'] ?? null;
        $status = $input['status'] ?? 'Paid';
        $paid_on = $input['paid_on'] ?? date('Y-m-d');
        
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Payroll ID is required."]);
            exit;
        }
        
        $stmt = $pdo->prepare("UPDATE hrms_payroll_runs SET status = ?, paid_on = ? WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$status, $paid_on, $id, $tenant_id]);
        
        echo json_encode(["success" => true, "message" => "Payroll status updated to $status."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
