<?php
// HRMS Custom Salary Components & Templates API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/formula_engine.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);

if (!$is_admin_or_manager && in_array($method, ['POST', 'PUT', 'DELETE'])) {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Access denied. Only HR Managers and Admins can configure salary structures."]);
    exit;
}

/**
 * Helper to compute full salary breakdown given CTC and template/components
 */
if (!function_exists('computeSalaryBreakdown')) {
    function computeSalaryBreakdown($pdo, $tenant_id, $ctcAnnual, $ctcMonthly = null, $templateId = null, $componentOverrides = []) {
    if (!$ctcMonthly) {
        $ctcMonthly = $ctcAnnual > 0 ? round($ctcAnnual / 12, 2) : 0;
    }
    if (!$ctcAnnual) {
        $ctcAnnual = round($ctcMonthly * 12, 2);
    }

    // Load components
    $items = [];
    if ($templateId) {
        $stmt = $pdo->prepare("SELECT c.*, ti.calculation_type as item_calc_type, ti.value as item_val, ti.formula as item_formula
            FROM hrms_salary_template_items ti
            JOIN hrms_salary_components c ON ti.component_id = c.id
            WHERE ti.template_id = ? AND ti.tenant_id = ? AND c.status = 'Active'
            ORDER BY c.type DESC, c.display_order ASC, c.id ASC");
        $stmt->execute([$templateId, $tenant_id]);
        $items = $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    if (empty($items)) {
        // Fallback to all active components
        $stmt = $pdo->prepare("SELECT *, calculation_type as item_calc_type, default_value as item_val, formula as item_formula
            FROM hrms_salary_components
            WHERE tenant_id = ? AND status = 'Active'
            ORDER BY type DESC, display_order ASC, id ASC");
        $stmt->execute([$tenant_id]);
        $items = $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    $variables = [
        'CTC_ANNUAL' => $ctcAnnual,
        'CTC_MONTHLY' => $ctcMonthly,
        'GROSS_TARGET' => $ctcMonthly,
        'BASIC' => 0.0,
        'GROSS' => 0.0
    ];

    $earnings = [];
    $deductions = [];
    $engine = new SalaryFormulaEngine($variables);

    // Pass 1: Calculate Basic Salary first (if present)
    foreach ($items as $item) {
        if ($item['code'] === 'BASIC' && $item['type'] === 'Earning') {
            $calcType = $item['item_calc_type'] ?: $item['calculation_type'];
            $val = floatval($item['item_val'] ?? $item['default_value']);
            $formula = $item['item_formula'] ?: $item['formula'];

            if (isset($componentOverrides['BASIC'])) {
                $amount = floatval($componentOverrides['BASIC']);
            } elseif ($calcType === 'percentage_of_ctc') {
                $amount = round(($ctcMonthly * $val) / 100, 2);
            } elseif ($calcType === 'formula' && !empty($formula)) {
                $amount = $engine->evaluate($formula);
            } else {
                $amount = $val;
            }

            $variables['BASIC'] = $amount;
            $engine->setVariable('BASIC', $amount);
            break;
        }
    }

    // Pass 2: Calculate other Earnings
    $totalGross = 0.0;
    foreach ($items as $item) {
        if ($item['type'] !== 'Earning') continue;

        $code = strtoupper($item['code']);
        if ($code === 'BASIC') {
            $amount = $variables['BASIC'];
        } elseif (isset($componentOverrides[$code])) {
            $amount = floatval($componentOverrides[$code]);
        } else {
            $calcType = $item['item_calc_type'] ?: $item['calculation_type'];
            $val = floatval($item['item_val'] ?? $item['default_value']);
            $formula = $item['item_formula'] ?: $item['formula'];

            if ($calcType === 'percentage_of_basic') {
                $amount = round(($variables['BASIC'] * $val) / 100, 2);
            } elseif ($calcType === 'percentage_of_ctc') {
                $amount = round(($ctcMonthly * $val) / 100, 2);
            } elseif ($calcType === 'formula' && !empty($formula)) {
                $amount = $engine->evaluate($formula);
            } else {
                $amount = $val;
            }
        }

        $amount = max(0, round($amount, 2));
        $variables[$code] = $amount;
        $engine->setVariable($code, $amount);

        if (!empty($item['affects_gross'])) {
            $totalGross += $amount;
        }

        $earnings[] = [
            'component_id' => $item['id'],
            'code' => $item['code'],
            'name' => $item['name'],
            'type' => 'Earning',
            'amount' => $amount,
            'is_taxable' => !empty($item['is_taxable']),
            'is_statutory' => !empty($item['is_statutory'])
        ];
    }

    $variables['GROSS'] = $totalGross;
    $engine->setVariable('GROSS', $totalGross);

    // Pass 3: Calculate Deductions
    $totalDeductions = 0.0;
    foreach ($items as $item) {
        if ($item['type'] !== 'Deduction') continue;

        $code = strtoupper($item['code']);
        if (isset($componentOverrides[$code])) {
            $amount = floatval($componentOverrides[$code]);
        } else {
            $calcType = $item['item_calc_type'] ?: $item['calculation_type'];
            $val = floatval($item['item_val'] ?? $item['default_value']);
            $formula = $item['item_formula'] ?: $item['formula'];

            if ($calcType === 'percentage_of_basic') {
                $amount = round(($variables['BASIC'] * $val) / 100, 2);
            } elseif ($calcType === 'percentage_of_gross') {
                $amount = round(($totalGross * $val) / 100, 2);
            } elseif ($calcType === 'formula' && !empty($formula)) {
                $amount = $engine->evaluate($formula);
            } else {
                $amount = $val;
            }
        }

        $amount = max(0, round($amount, 2));
        $variables[$code] = $amount;
        $engine->setVariable($code, $amount);
        $totalDeductions += $amount;

        $deductions[] = [
            'component_id' => $item['id'],
            'code' => $item['code'],
            'name' => $item['name'],
            'type' => 'Deduction',
            'amount' => $amount,
            'is_taxable' => !empty($item['is_taxable']),
            'is_statutory' => !empty($item['is_statutory'])
        ];
    }

    $netSalary = max(0, round($totalGross - $totalDeductions, 2));

    return [
        'ctc_annual' => $ctcAnnual,
        'ctc_monthly' => $ctcMonthly,
        'gross_salary' => $totalGross,
        'total_deductions' => $totalDeductions,
        'net_salary' => $netSalary,
        'earnings' => $earnings,
        'deductions' => $deductions,
        'breakdown_all' => array_merge($earnings, $deductions)
    ];
}
}

switch ($method) {
    case 'GET':
        if ($action === 'templates') {
            // Get templates and their configured items
            $stmt = $pdo->prepare("SELECT * FROM hrms_salary_templates WHERE tenant_id = ? ORDER BY id ASC");
            $stmt->execute([$tenant_id]);
            $templates = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $itemStmt = $pdo->prepare("SELECT ti.*, c.name as component_name, c.code as component_code, c.type as component_type, c.is_statutory, c.is_taxable
                FROM hrms_salary_template_items ti
                JOIN hrms_salary_components c ON ti.component_id = c.id
                WHERE ti.template_id = ? AND ti.tenant_id = ?
                ORDER BY c.type DESC, c.display_order ASC");

            foreach ($templates as &$tpl) {
                $itemStmt->execute([$tpl['id'], $tenant_id]);
                $tpl['items'] = $itemStmt->fetchAll(PDO::FETCH_ASSOC);
            }

            echo json_encode(["success" => true, "data" => $templates]);
            break;
        }

        // Default: Return all components
        $stmt = $pdo->prepare("SELECT * FROM hrms_salary_components WHERE tenant_id = ? ORDER BY type DESC, display_order ASC, id ASC");
        $stmt->execute([$tenant_id]);
        $components = $stmt->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode(["success" => true, "data" => $components]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'simulate' || $action === 'calculate') {
            // Live formula simulation
            $ctcAnnual = floatval($input['ctc_annual'] ?? 0);
            $ctcMonthly = floatval($input['ctc_monthly'] ?? 0);
            $templateId = !empty($input['template_id']) ? intval($input['template_id']) : null;
            $overrides = is_array($input['overrides'] ?? null) ? $input['overrides'] : [];

            $result = computeSalaryBreakdown($pdo, $tenant_id, $ctcAnnual, $ctcMonthly, $templateId, $overrides);
            echo json_encode(["success" => true, "data" => $result]);
            break;
        }

        if ($action === 'template') {
            // Create a new salary template
            $name = trim($input['name'] ?? '');
            if (!$name) {
                echo json_encode(["success" => false, "error" => "Template name is required."]);
                exit;
            }
            $code = trim($input['code'] ?? '') ?: strtoupper(preg_replace('/[^A-Za-z0-9]/', '_', $name));
            $desc = trim($input['description'] ?? '');
            $annualDefault = floatval($input['annual_ctc_default'] ?? 0);
            $items = $input['items'] ?? [];

            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare("INSERT INTO hrms_salary_templates (tenant_id, name, code, description, annual_ctc_default) VALUES (?, ?, ?, ?, ?)");
                $stmt->execute([$tenant_id, $name, $code, $desc, $annualDefault]);
                $tplId = $pdo->lastInsertId();

                if (!empty($items) && is_array($items)) {
                    $itemIns = $pdo->prepare("INSERT INTO hrms_salary_template_items (template_id, component_id, calculation_type, value, formula, tenant_id) VALUES (?, ?, ?, ?, ?, ?)");
                    foreach ($items as $it) {
                        $itemIns->execute([
                            $tplId,
                            intval($it['component_id']),
                            $it['calculation_type'] ?? 'fixed',
                            floatval($it['value'] ?? 0),
                            $it['formula'] ?? null,
                            $tenant_id
                        ]);
                    }
                }
                $pdo->commit();
                echo json_encode(["success" => true, "message" => "Salary structure template created successfully.", "template_id" => $tplId]);
            } catch (Exception $e) {
                $pdo->rollBack();
                echo json_encode(["success" => false, "error" => "Failed to create template: " . $e->getMessage()]);
            }
            break;
        }

        // Create component
        $name = trim($input['name'] ?? '');
        $code = strtoupper(trim($input['code'] ?? ''));
        $type = $input['type'] ?? 'Earning';

        if (!$name || !$code) {
            echo json_encode(["success" => false, "error" => "Component name and unique code are required."]);
            exit;
        }

        // Check code uniqueness
        $chk = $pdo->prepare("SELECT id FROM hrms_salary_components WHERE code = ? AND tenant_id = ?");
        $chk->execute([$code, $tenant_id]);
        if ($chk->fetch()) {
            echo json_encode(["success" => false, "error" => "A salary component with code '{$code}' already exists."]);
            exit;
        }

        $calcType = $input['calculation_type'] ?? 'fixed';
        $defVal = floatval($input['default_value'] ?? 0);
        $formula = trim($input['formula'] ?? '') ?: null;
        $isTaxable = isset($input['is_taxable']) ? intval($input['is_taxable']) : 1;
        $isStatutory = isset($input['is_statutory']) ? intval($input['is_statutory']) : 0;
        $affectsGross = isset($input['affects_gross']) ? intval($input['affects_gross']) : 1;
        $order = intval($input['display_order'] ?? 0);

        $stmt = $pdo->prepare("INSERT INTO hrms_salary_components (tenant_id, name, code, type, calculation_type, default_value, formula, is_taxable, is_statutory, affects_gross, display_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$tenant_id, $name, $code, $type, $calcType, $defVal, $formula, $isTaxable, $isStatutory, $affectsGross, $order]);

        echo json_encode(["success" => true, "message" => "Salary component '{$name}' created successfully.", "id" => $pdo->lastInsertId()]);
        break;

    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'template') {
            $id = intval($input['id'] ?? 0);
            if (!$id) {
                echo json_encode(["success" => false, "error" => "Template ID is required."]);
                exit;
            }

            $name = trim($input['name'] ?? '');
            $code = trim($input['code'] ?? '');
            $desc = trim($input['description'] ?? '');
            $annualDefault = floatval($input['annual_ctc_default'] ?? 0);
            $items = $input['items'] ?? [];

            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare("UPDATE hrms_salary_templates SET name = ?, code = ?, description = ?, annual_ctc_default = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$name, $code, $desc, $annualDefault, $id, $tenant_id]);

                if (isset($input['items']) && is_array($items)) {
                    $del = $pdo->prepare("DELETE FROM hrms_salary_template_items WHERE template_id = ? AND tenant_id = ?");
                    $del->execute([$id, $tenant_id]);

                    $itemIns = $pdo->prepare("INSERT INTO hrms_salary_template_items (template_id, component_id, calculation_type, value, formula, tenant_id) VALUES (?, ?, ?, ?, ?, ?)");
                    foreach ($items as $it) {
                        $itemIns->execute([
                            $id,
                            intval($it['component_id']),
                            $it['calculation_type'] ?? 'fixed',
                            floatval($it['value'] ?? 0),
                            $it['formula'] ?? null,
                            $tenant_id
                        ]);
                    }
                }
                $pdo->commit();
                echo json_encode(["success" => true, "message" => "Salary template updated successfully."]);
            } catch (Exception $e) {
                $pdo->rollBack();
                echo json_encode(["success" => false, "error" => "Failed to update template: " . $e->getMessage()]);
            }
            break;
        }

        // Update component
        $id = intval($input['id'] ?? 0);
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Component ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE hrms_salary_components SET
            name = ?,
            calculation_type = ?,
            default_value = ?,
            formula = ?,
            is_taxable = ?,
            is_statutory = ?,
            affects_gross = ?,
            display_order = ?,
            status = ?
            WHERE id = ? AND tenant_id = ?");
        $stmt->execute([
            trim($input['name'] ?? ''),
            $input['calculation_type'] ?? 'fixed',
            floatval($input['default_value'] ?? 0),
            trim($input['formula'] ?? '') ?: null,
            isset($input['is_taxable']) ? intval($input['is_taxable']) : 1,
            isset($input['is_statutory']) ? intval($input['is_statutory']) : 0,
            isset($input['affects_gross']) ? intval($input['affects_gross']) : 1,
            intval($input['display_order'] ?? 0),
            $input['status'] ?? 'Active',
            $id,
            $tenant_id
        ]);

        echo json_encode(["success" => true, "message" => "Salary component updated successfully."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if (!$id) {
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }

        if ($action === 'template') {
            $pdo->prepare("DELETE FROM hrms_salary_template_items WHERE template_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            $pdo->prepare("DELETE FROM hrms_salary_templates WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Salary template deleted successfully."]);
            break;
        }

        // Soft delete/deactivate component
        $pdo->prepare("UPDATE hrms_salary_components SET status = 'Inactive' WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Salary component marked as Inactive."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
