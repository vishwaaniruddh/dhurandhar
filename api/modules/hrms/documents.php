<?php
// HRMS Documents API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);
$current_emp_id = getCurrentEmployeeId($pdo, $tenant_id);

switch ($method) {
    case 'GET':
        $employee_id = $_GET['employee_id'] ?? null;

        if (!$is_admin_or_manager) {
            if (!$current_emp_id) {
                echo json_encode(["success" => true, "data" => []]);
                exit;
            }
            $employee_id = $current_emp_id; // Restrict employee to self
        }

        if (!$employee_id) {
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("SELECT id, employee_id, category, file_name, file_path, created_at 
            FROM hrms_documents 
            WHERE employee_id = ? AND tenant_id = ? 
            ORDER BY created_at DESC");
        $stmt->execute([$employee_id, $tenant_id]);
        echo json_encode(["success" => true, "data" => $stmt->fetchAll()]);
        break;

    case 'POST':
        if (!$is_admin_or_manager && !$current_emp_id) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to upload documents."]);
            exit;
        }

        $employee_id = $_POST['employee_id'] ?? null;
        if (!$is_admin_or_manager) {
            $employee_id = $current_emp_id;
        }

        $category = $_POST['category'] ?? 'Other';

        if (!$employee_id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Employee ID is required."]);
            exit;
        }

        if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "File upload error or no file provided."]);
            exit;
        }

        $upload_dir = __DIR__ . '/../../uploads/hrms_documents/';
        if (!is_dir($upload_dir)) {
            mkdir($upload_dir, 0777, true);
        }

        $orig_name = $_FILES['file']['name'];
        $clean_name = preg_replace('/[^a-zA-Z0-9._-]/', '_', $orig_name);
        $file_name = uniqid('doc_', true) . '_' . $clean_name;
        $dest_path = $upload_dir . $file_name;

        if (move_uploaded_file($_FILES['file']['tmp_name'], $dest_path)) {
            $rel_path = 'uploads/hrms_documents/' . $file_name;
            $stmt = $pdo->prepare("INSERT INTO hrms_documents (employee_id, category, file_name, file_path, tenant_id) VALUES (?, ?, ?, ?, ?)");
            $stmt->execute([$employee_id, $category, $orig_name, $rel_path, $tenant_id]);
            $doc_id = $pdo->lastInsertId();

            // Check if there is an onboarding task for documents and mark it done
            $stmtTask = $pdo->prepare("UPDATE hrms_onboarding_checklists SET is_completed = 1, completed_at = NOW() WHERE employee_id = ? AND category = 'Documents' AND tenant_id = ?");
            $stmtTask->execute([$employee_id, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Document uploaded successfully.",
                "data" => [
                    "id" => $doc_id,
                    "category" => $category,
                    "file_name" => $orig_name,
                    "file_path" => $rel_path
                ]
            ]);
        } else {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to save uploaded file."]);
        }
        break;

    case 'DELETE':
        if (!$is_admin_or_manager) {
            http_response_code(403);
            echo json_encode(["success" => false, "error" => "Unauthorized to delete documents."]);
            exit;
        }

        $id = $_GET['id'] ?? null;
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Document ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("SELECT file_path FROM hrms_documents WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenant_id]);
        $doc = $stmt->fetch();

        if ($doc) {
            $full_path = __DIR__ . '/../../' . $doc['file_path'];
            if (file_exists($full_path)) {
                @unlink($full_path);
            }
            $del = $pdo->prepare("DELETE FROM hrms_documents WHERE id = ? AND tenant_id = ?");
            $del->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Document deleted successfully."]);
        } else {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Document not found."]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
