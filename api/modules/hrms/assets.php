<?php
// HRMS Asset Management API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/validation.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        $id = $_GET['id'] ?? null;
        $employee_id = $_GET['employee_id'] ?? null;
        $action = $_GET['action'] ?? null;

        if ($action === 'stats') {
            $stmt = $pdo->prepare("SELECT 
                COUNT(*) as total_assets,
                SUM(CASE WHEN status = 'Assigned' THEN 1 ELSE 0 END) as assigned_assets,
                SUM(CASE WHEN status = 'Available' THEN 1 ELSE 0 END) as available_assets,
                SUM(CASE WHEN status = 'Under Repair' THEN 1 ELSE 0 END) as under_repair_assets,
                SUM(CASE WHEN status = 'Scrapped' THEN 1 ELSE 0 END) as scrapped_assets
                FROM hrms_assets WHERE tenant_id = ?");
            $stmt->execute([$tenant_id]);
            $stats = $stmt->fetch();
            echo json_encode(["success" => true, "data" => $stats]);
            exit;
        }

        if ($id) {
            // Get single asset with active assignment and assignment history
            $stmt = $pdo->prepare("SELECT a.*,
                (SELECT CONCAT(e.first_name, ' ', e.last_name) FROM hrms_asset_assignments aa 
                 JOIN hrms_employees e ON aa.employee_id = e.id 
                 WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as current_assigned_employee,
                (SELECT e.emp_code FROM hrms_asset_assignments aa 
                 JOIN hrms_employees e ON aa.employee_id = e.id 
                 WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as current_assigned_emp_code,
                (SELECT aa.employee_id FROM hrms_asset_assignments aa 
                 WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as current_assigned_emp_id
                FROM hrms_assets a
                WHERE a.id = ? AND a.tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            $asset = $stmt->fetch();

            if ($asset) {
                // Fetch assignment history
                $histStmt = $pdo->prepare("SELECT aa.*, 
                    CONCAT(e.first_name, ' ', e.last_name) as employee_name,
                    e.emp_code,
                    d.name as department_name
                    FROM hrms_asset_assignments aa
                    JOIN hrms_employees e ON aa.employee_id = e.id
                    LEFT JOIN hrms_departments d ON e.department_id = d.id
                    WHERE aa.asset_id = ? AND aa.tenant_id = ?
                    ORDER BY aa.assigned_date DESC, aa.id DESC");
                $histStmt->execute([$id, $tenant_id]);
                $asset['assignment_history'] = $histStmt->fetchAll();
            }

            echo json_encode(["success" => true, "data" => $asset]);
            exit;
        }

        if ($employee_id) {
            // Enforce ESS isolation: regular employees can only see their own assigned assets
            if (!$is_admin_or_manager && $employee_id != $current_emp_id) {
                $employee_id = $current_emp_id;
            }

            $sql = "SELECT aa.*, 
                a.asset_code, a.category, a.brand_model, a.serial_number, a.warranty_end_date, a.location, a.asset_condition, a.status as asset_status,
                CONCAT(e.first_name, ' ', e.last_name) as employee_name
                FROM hrms_asset_assignments aa
                JOIN hrms_assets a ON aa.asset_id = a.id
                JOIN hrms_employees e ON aa.employee_id = e.id
                WHERE aa.employee_id = ? AND aa.tenant_id = ?
                ORDER BY (aa.actual_return_date IS NULL) DESC, aa.assigned_date DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([$employee_id, $tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
            exit;
        }

        // List assets with filters
        $search = $_GET['search'] ?? '';
        $category = $_GET['category'] ?? '';
        $status = $_GET['status'] ?? '';

        $sql = "SELECT a.*,
            (SELECT CONCAT(e.first_name, ' ', e.last_name) FROM hrms_asset_assignments aa 
             JOIN hrms_employees e ON aa.employee_id = e.id 
             WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as assigned_employee_name,
            (SELECT aa.employee_id FROM hrms_asset_assignments aa 
             WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as assigned_employee_id,
            (SELECT aa.ack_status FROM hrms_asset_assignments aa 
             WHERE aa.asset_id = a.id AND aa.actual_return_date IS NULL ORDER BY aa.id DESC LIMIT 1) as ack_status
            FROM hrms_assets a
            WHERE a.tenant_id = ?";
        $params = [$tenant_id];

        if (!empty($search)) {
            $sql .= " AND (a.asset_code LIKE ? OR a.brand_model LIKE ? OR a.serial_number LIKE ? OR a.location LIKE ?)";
            $searchTerm = "%$search%";
            $params = array_merge($params, [$searchTerm, $searchTerm, $searchTerm, $searchTerm]);
        }

        if (!empty($category)) {
            $sql .= " AND a.category = ?";
            $params[] = $category;
        }

        if (!empty($status)) {
            $sql .= " AND a.status = ?";
            $params[] = $status;
        }

        $sql .= " ORDER BY a.id DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        break;

    case 'POST':
        $action = $_GET['action'] ?? null;
        $input = json_decode(file_get_contents("php://input"), true);

        if ($action === 'assign') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized to assign assets."]);
                exit;
            }

            $asset_id = $input['asset_id'] ?? null;
            $employee_id = $input['employee_id'] ?? null;
            $assigned_date = $input['assigned_date'] ?? date('Y-m-d');
            $expected_return_date = !empty($input['expected_return_date']) ? $input['expected_return_date'] : null;
            $assignment_condition = $input['assignment_condition'] ?? 'Good';
            $notes = $input['notes'] ?? '';

            if (!$asset_id || !$employee_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Asset ID and Employee ID are required."]);
                exit;
            }

            // Verify asset is available
            $checkStmt = $pdo->prepare("SELECT status FROM hrms_assets WHERE id = ? AND tenant_id = ?");
            $checkStmt->execute([$asset_id, $tenant_id]);
            $assetObj = $checkStmt->fetch();

            if (!$assetObj) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Asset not found."]);
                exit;
            }

            if ($assetObj['status'] === 'Assigned') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Asset is already assigned to another employee."]);
                exit;
            }

            // Insert assignment record
            $assignStmt = $pdo->prepare("INSERT INTO hrms_asset_assignments 
                (asset_id, employee_id, assigned_date, expected_return_date, assignment_condition, ack_status, notes, assigned_by, tenant_id)
                VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, ?)");
            $assignStmt->execute([
                $asset_id,
                $employee_id,
                $assigned_date,
                $expected_return_date,
                $assignment_condition,
                $notes,
                $user_context['user_id'] ?? null,
                $tenant_id
            ]);

            // Update asset status
            $updateAsset = $pdo->prepare("UPDATE hrms_assets SET status = 'Assigned' WHERE id = ? AND tenant_id = ?");
            $updateAsset->execute([$asset_id, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Asset assigned successfully."]);
            exit;
        }

        // Add New Asset
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to create assets."]);
            exit;
        }

        $category = $input['category'] ?? 'Laptop';
        $brand_model = trim($input['brand_model'] ?? '');
        $serial_number = trim($input['serial_number'] ?? '');
        $purchase_date = !empty($input['purchase_date']) ? $input['purchase_date'] : null;
        $purchase_cost = !empty($input['purchase_cost']) ? floatval($input['purchase_cost']) : null;
        $invoice_doc = $input['invoice_doc'] ?? null;
        $warranty_end_date = !empty($input['warranty_end_date']) ? $input['warranty_end_date'] : null;
        $amc_details = $input['amc_details'] ?? null;
        $location = $input['location'] ?? 'Head Office';
        $asset_condition = $input['asset_condition'] ?? 'Good';
        $status = $input['status'] ?? 'Available';

        if (empty($brand_model)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Brand & Model is required."]);
            exit;
        }

        // Generate asset code if not supplied
        $asset_code = trim($input['asset_code'] ?? '');
        if (empty($asset_code)) {
            $prefix = strtoupper(substr($category, 0, 3));
            $countStmt = $pdo->prepare("SELECT COUNT(*) as cnt FROM hrms_assets WHERE tenant_id = ?");
            $countStmt->execute([$tenant_id]);
            $cnt = $countStmt->fetch()['cnt'] ?? 0;
            $asset_code = $prefix . '-' . str_pad($cnt + 101, 4, '0', STR_PAD_LEFT);
        }

        $insertStmt = $pdo->prepare("INSERT INTO hrms_assets 
            (asset_code, category, brand_model, serial_number, purchase_date, purchase_cost, invoice_doc, warranty_end_date, amc_details, location, asset_condition, status, tenant_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $insertStmt->execute([
            $asset_code,
            $category,
            $brand_model,
            $serial_number,
            $purchase_date,
            $purchase_cost,
            $invoice_doc,
            $warranty_end_date,
            $amc_details,
            $location,
            $asset_condition,
            $status,
            $tenant_id
        ]);

        echo json_encode(["success" => true, "message" => "Asset created successfully.", "id" => $pdo->lastInsertId()]);
        break;

    case 'PUT':
        $action = $_GET['action'] ?? null;
        $input = json_decode(file_get_contents("php://input"), true);

        if ($action === 'acknowledge') {
            $assignment_id = $input['assignment_id'] ?? null;
            if (!$assignment_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Assignment ID is required."]);
                exit;
            }

            // Verify assignment belongs to current employee or admin
            $checkAssign = $pdo->prepare("SELECT employee_id FROM hrms_asset_assignments WHERE id = ? AND tenant_id = ?");
            $checkAssign->execute([$assignment_id, $tenant_id]);
            $assignRow = $checkAssign->fetch();

            if (!$assignRow) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Assignment record not found."]);
                exit;
            }

            if (!$is_admin_or_manager && $assignRow['employee_id'] != $current_emp_id) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "You can only acknowledge your own assigned assets."]);
                exit;
            }

            $updateAck = $pdo->prepare("UPDATE hrms_asset_assignments SET ack_status = 'Acknowledged' WHERE id = ? AND tenant_id = ?");
            $updateAck->execute([$assignment_id, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Asset receipt acknowledged successfully."]);
            exit;
        }

        if ($action === 'return') {
            if (!$is_admin_or_manager) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Unauthorized to process asset returns."]);
                exit;
            }

            $assignment_id = $input['assignment_id'] ?? null;
            $actual_return_date = !empty($input['actual_return_date']) ? $input['actual_return_date'] : date('Y-m-d');
            $return_condition = $input['return_condition'] ?? 'Good';
            $notes = $input['notes'] ?? '';

            if (!$assignment_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Assignment ID is required."]);
                exit;
            }

            // Get asset_id
            $getAssign = $pdo->prepare("SELECT asset_id FROM hrms_asset_assignments WHERE id = ? AND tenant_id = ?");
            $getAssign->execute([$assignment_id, $tenant_id]);
            $assignRow = $getAssign->fetch();

            if (!$assignRow) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Assignment record not found."]);
                exit;
            }

            $asset_id = $assignRow['asset_id'];

            // Update assignment record
            $updateAssign = $pdo->prepare("UPDATE hrms_asset_assignments 
                SET actual_return_date = ?, return_condition = ?, notes = CONCAT(COALESCE(notes, ''), '\nReturn note: ', ?)
                WHERE id = ? AND tenant_id = ?");
            $updateAssign->execute([$actual_return_date, $return_condition, $notes, $assignment_id, $tenant_id]);

            // Update asset status to Available and update asset_condition
            $updateAsset = $pdo->prepare("UPDATE hrms_assets SET status = 'Available', asset_condition = ? WHERE id = ? AND tenant_id = ?");
            $updateAsset->execute([$return_condition, $asset_id, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Asset marked as returned."]);
            exit;
        }

        // Edit Asset Details
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to edit assets."]);
            exit;
        }

        $id = $input['id'] ?? null;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Asset ID is required for editing."]);
            exit;
        }

        $asset_code = trim($input['asset_code'] ?? '');
        $category = $input['category'] ?? 'Laptop';
        $brand_model = trim($input['brand_model'] ?? '');
        $serial_number = trim($input['serial_number'] ?? '');
        $purchase_date = !empty($input['purchase_date']) ? $input['purchase_date'] : null;
        $purchase_cost = !empty($input['purchase_cost']) ? floatval($input['purchase_cost']) : null;
        $invoice_doc = $input['invoice_doc'] ?? null;
        $warranty_end_date = !empty($input['warranty_end_date']) ? $input['warranty_end_date'] : null;
        $amc_details = $input['amc_details'] ?? null;
        $location = $input['location'] ?? 'Head Office';
        $asset_condition = $input['asset_condition'] ?? 'Good';
        $status = $input['status'] ?? 'Available';

        $updateStmt = $pdo->prepare("UPDATE hrms_assets SET 
            asset_code = ?, category = ?, brand_model = ?, serial_number = ?, 
            purchase_date = ?, purchase_cost = ?, invoice_doc = ?, warranty_end_date = ?, 
            amc_details = ?, location = ?, asset_condition = ?, status = ?
            WHERE id = ? AND tenant_id = ?");
        $updateStmt->execute([
            $asset_code,
            $category,
            $brand_model,
            $serial_number,
            $purchase_date,
            $purchase_cost,
            $invoice_doc,
            $warranty_end_date,
            $amc_details,
            $location,
            $asset_condition,
            $status,
            $id,
            $tenant_id
        ]);

        echo json_encode(["success" => true, "message" => "Asset updated successfully."]);
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to delete assets."]);
            exit;
        }

        $id = $_GET['id'] ?? null;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Asset ID is required."]);
            exit;
        }

        // Check if currently assigned
        $checkAssign = $pdo->prepare("SELECT status FROM hrms_assets WHERE id = ? AND tenant_id = ?");
        $checkAssign->execute([$id, $tenant_id]);
        $assetObj = $checkAssign->fetch();

        if ($assetObj && $assetObj['status'] === 'Assigned') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Cannot delete asset while it is currently assigned to an employee. Return the asset first."]);
            exit;
        }

        $delStmt = $pdo->prepare("DELETE FROM hrms_assets WHERE id = ? AND tenant_id = ?");
        $delStmt->execute([$id, $tenant_id]);

        echo json_encode(["success" => true, "message" => "Asset deleted successfully."]);
        break;
}
