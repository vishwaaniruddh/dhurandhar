<?php
// custom_fields.php - Dynamic Schema & Custom Attribute Manager
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

// Slugify helper
function slugifyFieldKey($label) {
    $key = strtolower(trim($label));
    $key = preg_replace('/[^a-z0-9]+/', '_', $key);
    $key = trim($key, '_');
    return $key ?: 'custom_field_' . time();
}

try {
    switch ($method) {
        case 'GET':
            // Fetch custom field definitions for this tenant
            $stmt = $pdo->prepare("
                SELECT id, tenant_id, field_key, field_label, field_type, 
                       options_json, placeholder, is_required, sort_order, is_active, 
                       created_at, updated_at
                FROM lead_custom_fields
                WHERE tenant_id = ? AND is_active = 1
                ORDER BY sort_order ASC, id ASC
            ");
            $stmt->execute([$tenant_id]);
            $fields = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($fields as &$f) {
                $f['is_required'] = (bool)$f['is_required'];
                $f['options'] = !empty($f['options_json']) ? json_decode($f['options_json'], true) : [];
                if (!is_array($f['options'])) {
                    $f['options'] = [];
                }
            }

            echo json_encode(["success" => true, "data" => $fields]);
            exit;

        case 'POST':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];

            // Preset Template Loader
            if ($action === 'load_preset') {
                $preset = !empty($input['preset']) ? trim($input['preset']) : 'saas';
                
                $presets = [
                    'real_estate' => [
                        ['field_key' => 'property_type', 'field_label' => 'Property Type', 'field_type' => 'select', 'options' => ['Commercial Office', 'Residential Apartment', 'Industrial Warehouse', 'Retail Plot', 'Villa / Bungalow'], 'placeholder' => 'Select property type', 'is_required' => 0],
                        ['field_key' => 'bhk_config', 'field_label' => 'BHK Configuration', 'field_type' => 'select', 'options' => ['1 BHK', '2 BHK', '3 BHK', '4+ BHK / Penthouse', 'Commercial Bare Shell'], 'placeholder' => 'Select configuration', 'is_required' => 0],
                        ['field_key' => 'budget_range', 'field_label' => 'Budget Range', 'field_type' => 'select', 'options' => ['Under ₹50L', '₹50L - ₹1Cr', '₹1Cr - ₹2.5Cr', '₹2.5Cr - ₹5Cr', 'Above ₹5Cr'], 'placeholder' => 'Select budget', 'is_required' => 0],
                        ['field_key' => 'possession_timeline', 'field_label' => 'Possession Timeline', 'field_type' => 'select', 'options' => ['Ready to Move', 'Under Construction (< 1 yr)', 'Under Construction (1-2 yrs)', 'Investment / Pre-launch'], 'placeholder' => 'Select possession', 'is_required' => 0],
                        ['field_key' => 'preferred_location', 'field_label' => 'Preferred Location', 'field_type' => 'text', 'options' => [], 'placeholder' => 'e.g. Bandra West or Whitefield', 'is_required' => 0]
                    ],
                    'automobile' => [
                        ['field_key' => 'vehicle_model', 'field_label' => 'Interested Vehicle Model', 'field_type' => 'text', 'options' => [], 'placeholder' => 'e.g. Model X, Sedan GT', 'is_required' => 0],
                        ['field_key' => 'fuel_type', 'field_label' => 'Fuel / Powertrain', 'field_type' => 'select', 'options' => ['Electric (EV)', 'Hybrid', 'Petrol', 'Diesel'], 'placeholder' => 'Select powertrain', 'is_required' => 0],
                        ['field_key' => 'test_drive_requested', 'field_label' => 'Test Drive Requested', 'field_type' => 'checkbox', 'options' => [], 'placeholder' => '', 'is_required' => 0],
                        ['field_key' => 'trade_in_exchange', 'field_label' => 'Trade-in / Exchange Old Car', 'field_type' => 'checkbox', 'options' => [], 'placeholder' => '', 'is_required' => 0]
                    ],
                    'saas' => [
                        ['field_key' => 'industry_sector', 'field_label' => 'Industry Sector', 'field_type' => 'select', 'options' => ['Software / SaaS', 'Healthcare & Biotech', 'Manufacturing', 'Finance & FinTech', 'Retail & E-commerce', 'Consulting & Services'], 'placeholder' => 'Select sector', 'is_required' => 0],
                        ['field_key' => 'company_size', 'field_label' => 'Company Size', 'field_type' => 'select', 'options' => ['1-10 Employees', '11-50 Employees', '51-200 Employees', '201-500 Employees', '500+ Enterprise'], 'placeholder' => 'Select company size', 'is_required' => 0],
                        ['field_key' => 'target_go_live_date', 'field_label' => 'Target Implementation Date', 'field_type' => 'date', 'options' => [], 'placeholder' => '', 'is_required' => 0],
                        ['field_key' => 'tech_stack_requirements', 'field_label' => 'Tech Stack & Integrations', 'field_type' => 'textarea', 'options' => [], 'placeholder' => 'e.g. Needs SAP ERP & Slack integration', 'is_required' => 0]
                    ]
                ];

                $templateFields = $presets[$preset] ?? $presets['saas'];
                $insStmt = $pdo->prepare("
                    INSERT INTO lead_custom_fields (tenant_id, field_key, field_label, field_type, options_json, placeholder, is_required, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE field_label = VALUES(field_label), options_json = VALUES(options_json)
                ");

                $addedCount = 0;
                foreach ($templateFields as $idx => $tf) {
                    $insStmt->execute([
                        $tenant_id,
                        $tf['field_key'],
                        $tf['field_label'],
                        $tf['field_type'],
                        !empty($tf['options']) ? json_encode($tf['options']) : null,
                        $tf['placeholder'],
                        $tf['is_required'],
                        $idx + 1
                    ]);
                    $addedCount++;
                }

                echo json_encode(["success" => true, "message" => "Loaded {$addedCount} standard custom fields for preset '{$preset}'.", "count" => $addedCount]);
                exit;
            }

            // Normal Single Custom Field Creation
            $label = trim($input['field_label'] ?? '');
            if (empty($label)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Field label is required."]);
                exit;
            }

            $key = !empty($input['field_key']) ? slugifyFieldKey($input['field_key']) : slugifyFieldKey($label);
            $type = !empty($input['field_type']) ? trim($input['field_type']) : 'text';
            $validTypes = ['text', 'number', 'date', 'select', 'multiselect', 'textarea', 'checkbox'];
            if (!in_array($type, $validTypes)) {
                $type = 'text';
            }

            $placeholder = !empty($input['placeholder']) ? trim($input['placeholder']) : null;
            $isRequired = !empty($input['is_required']) ? 1 : 0;
            $sortOrder = isset($input['sort_order']) ? intval($input['sort_order']) : 0;

            $options = [];
            if (isset($input['options'])) {
                if (is_array($input['options'])) {
                    $options = array_values(array_filter(array_map('trim', $input['options'])));
                } elseif (is_string($input['options'])) {
                    $options = array_values(array_filter(array_map('trim', explode(',', $input['options']))));
                }
            }
            $optionsJson = !empty($options) ? json_encode($options) : null;

            // Check if key already exists in this tenant
            $chkStmt = $pdo->prepare("SELECT id FROM lead_custom_fields WHERE tenant_id = ? AND field_key = ?");
            $chkStmt->execute([$tenant_id, $key]);
            if ($chkStmt->fetch()) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "A custom field with key '{$key}' already exists."]);
                exit;
            }

            $insStmt = $pdo->prepare("
                INSERT INTO lead_custom_fields (tenant_id, field_key, field_label, field_type, options_json, placeholder, is_required, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insStmt->execute([
                $tenant_id, $key, $label, $type, $optionsJson, $placeholder, $isRequired, $sortOrder
            ]);
            $newId = $pdo->lastInsertId();

            echo json_encode([
                "success" => true,
                "message" => "Custom field '{$label}' defined successfully.",
                "field_id" => $newId,
                "field_key" => $key
            ]);
            exit;

        case 'PUT':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $fieldId = isset($input['id']) ? intval($input['id']) : 0;

            if ($fieldId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Custom field ID is required."]);
                exit;
            }

            $label = trim($input['field_label'] ?? '');
            if (empty($label)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Field label cannot be empty."]);
                exit;
            }

            $type = !empty($input['field_type']) ? trim($input['field_type']) : 'text';
            $placeholder = !empty($input['placeholder']) ? trim($input['placeholder']) : null;
            $isRequired = !empty($input['is_required']) ? 1 : 0;
            $sortOrder = isset($input['sort_order']) ? intval($input['sort_order']) : 0;

            $options = [];
            if (isset($input['options'])) {
                if (is_array($input['options'])) {
                    $options = array_values(array_filter(array_map('trim', $input['options'])));
                } elseif (is_string($input['options'])) {
                    $options = array_values(array_filter(array_map('trim', explode(',', $input['options']))));
                }
            }
            $optionsJson = !empty($options) ? json_encode($options) : null;

            $upStmt = $pdo->prepare("
                UPDATE lead_custom_fields 
                SET field_label = ?, field_type = ?, options_json = ?, placeholder = ?, is_required = ?, sort_order = ?
                WHERE id = ? AND tenant_id = ?
            ");
            $upStmt->execute([
                $label, $type, $optionsJson, $placeholder, $isRequired, $sortOrder, $fieldId, $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Custom field '{$label}' updated successfully."]);
            exit;

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $fieldId = isset($_GET['id']) ? intval($_GET['id']) : 0;

            if ($fieldId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Field ID is required for deletion."]);
                exit;
            }

            $delStmt = $pdo->prepare("DELETE FROM lead_custom_fields WHERE id = ? AND tenant_id = ?");
            $delStmt->execute([$fieldId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Custom field removed."]);
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
    exit;
}

