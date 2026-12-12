<?php
// attachments.php - Lead File Attachments API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

// Helper to format bytes to human readable string
function formatBytes($bytes, $precision = 1) {
    $units = ['B', 'KB', 'MB', 'GB'];
    $bytes = max($bytes, 0);
    $pow = floor(($bytes ? log($bytes) : 0) / log(1024));
    $pow = min($pow, count($units) - 1);
    $bytes /= pow(1024, $pow);
    return round($bytes, $precision) . ' ' . $units[$pow];
}

$upload_dir = __DIR__ . '/../../../uploads/leads/';
if (!is_dir($upload_dir)) {
    mkdir($upload_dir, 0777, true);
}

// Download action can stream file directly
if ($method === 'GET' && $action === 'download') {
    // Authenticate via token header or query parameter
    $token = null;
    $headers = getallheaders();
    if (isset($headers['Authorization']) && preg_match('/Bearer\s(\S+)/', $headers['Authorization'], $matches)) {
        $token = $matches[1];
    } elseif (isset($_GET['token'])) {
        $token = $_GET['token'];
    }

    if (!$token) {
        http_response_code(401);
        echo "Unauthorized";
        exit;
    }

    try {
        $user = verifyJWT($token);
    } catch (Exception $e) {
        http_response_code(401);
        echo "Unauthorized: Invalid token";
        exit;
    }

    $tenant_id = intval($user['tenant_id']);
    $attId = intval($_GET['id'] ?? 0);

    $stmt = $pdo->prepare("SELECT * FROM lead_attachments WHERE id = ? AND tenant_id = ?");
    $stmt->execute([$attId, $tenant_id]);
    $att = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$att) {
        http_response_code(404);
        echo "Attachment not found.";
        exit;
    }

    $full_path = __DIR__ . '/../../../' . $att['file_path'];
    if (!file_exists($full_path)) {
        http_response_code(404);
        echo "File does not exist on disk.";
        exit;
    }

    header('Content-Description: File Transfer');
    header('Content-Type: ' . ($att['file_type'] ?: 'application/octet-stream'));
    header('Content-Disposition: attachment; filename="' . basename($att['file_name']) . '"');
    header('Expires: 0');
    header('Cache-Control: must-revalidate');
    header('Pragma: public');
    header('Content-Length: ' . filesize($full_path));
    readfile($full_path);
    exit;
}

// All other API endpoints return JSON
header('Content-Type: application/json');
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$userFullName = $user['full_name'] ?? 'System';

try {
    switch ($method) {
        case 'GET':
            $leadId = intval($_GET['lead_id'] ?? 0);
            if (!$leadId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "lead_id is required"]);
                exit;
            }

            $stmt = $pdo->prepare("
                SELECT id, lead_id, tenant_id, file_name, stored_name, file_path, 
                       file_type, file_size, document_type, description, uploaded_by, created_at
                FROM lead_attachments
                WHERE lead_id = ? AND tenant_id = ?
                ORDER BY id DESC
            ");
            $stmt->execute([$leadId, $tenant_id]);
            $attachments = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($attachments as &$att) {
                $att['file_size_formatted'] = formatBytes((int)$att['file_size']);
                $att['download_url'] = "api/lead-attachments?action=download&id=" . $att['id'];
            }
            unset($att);

            echo json_encode(["success" => true, "data" => $attachments, "total" => count($attachments)]);
            exit;

        case 'POST':
            $leadId = intval($_POST['lead_id'] ?? 0);
            $docType = trim($_POST['document_type'] ?? 'General');
            $description = !empty($_POST['description']) ? trim($_POST['description']) : null;

            if (!$leadId || !isset($_FILES['file'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "lead_id and file are required."]);
                exit;
            }

            // Verify lead belongs to tenant
            $chkLead = $pdo->prepare("SELECT id, name FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
            $chkLead->execute([$leadId, $tenant_id]);
            $lead = $chkLead->fetch(PDO::FETCH_ASSOC);
            if (!$lead) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                exit;
            }

            $file = $_FILES['file'];
            if ($file['error'] !== UPLOAD_ERR_OK) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "File upload error code: " . $file['error']]);
                exit;
            }

            $maxSize = 25 * 1024 * 1024; // 25 MB
            if ($file['size'] > $maxSize) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "File exceeds 25MB maximum size limit."]);
                exit;
            }

            $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
            $allowedExts = [
                'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx',
                'jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'txt', 'zip', 'rar'
            ];

            if (!in_array($ext, $allowedExts)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "File type .$ext is not supported. Allowed: PDF, DOC, XLS, PPT, images, TXT, ZIP."]);
                exit;
            }

            $safeStoredName = 'lead_' . $leadId . '_' . time() . '_' . substr(md5(uniqid()), 0, 8) . '.' . $ext;
            $destPath = $upload_dir . $safeStoredName;

            if (!move_uploaded_file($file['tmp_name'], $destPath)) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to save uploaded file to disk."]);
                exit;
            }

            $relPath = 'uploads/leads/' . $safeStoredName;
            $mimeType = $file['type'] ?: mime_content_type($destPath) ?: 'application/octet-stream';
            $fileSize = (int)$file['size'];

            $insertStmt = $pdo->prepare("
                INSERT INTO lead_attachments 
                (lead_id, tenant_id, file_name, stored_name, file_path, file_type, file_size, document_type, description, uploaded_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insertStmt->execute([
                $leadId,
                $tenant_id,
                $file['name'],
                $safeStoredName,
                $relPath,
                $mimeType,
                $fileSize,
                $docType,
                $description,
                $userFullName
            ]);
            $newId = (int)$pdo->lastInsertId();

            // Log activity in timeline
            $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Document Attached', ?, ?)");
            $actStmt->execute([
                $leadId,
                $userFullName,
                "Attached document: " . $file['name'] . " (" . $docType . ", " . formatBytes($fileSize) . ")" . ($description ? " - $description" : ""),
                $tenant_id
            ]);

            echo json_encode([
                "success" => true,
                "message" => "File uploaded and attached to lead successfully.",
                "data" => [
                    "id" => $newId,
                    "lead_id" => $leadId,
                    "file_name" => $file['name'],
                    "file_path" => $relPath,
                    "file_type" => $mimeType,
                    "file_size" => $fileSize,
                    "file_size_formatted" => formatBytes($fileSize),
                    "document_type" => $docType,
                    "description" => $description,
                    "uploaded_by" => $userFullName,
                    "download_url" => "api/lead-attachments?action=download&id=" . $newId,
                    "created_at" => date('Y-m-d H:i:s')
                ]
            ]);
            exit;

        case 'DELETE':
            $id = intval($_GET['id'] ?? 0);
            if (!$id) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $id = intval($input['id'] ?? 0);
            }

            if (!$id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Attachment ID required."]);
                exit;
            }

            $stmt = $pdo->prepare("SELECT * FROM lead_attachments WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            $att = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$att) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Attachment not found."]);
                exit;
            }

            $full_path = __DIR__ . '/../../../' . $att['file_path'];
            if (file_exists($full_path)) {
                unlink($full_path);
            }

            $pdo->prepare("DELETE FROM lead_attachments WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);

            // Log activity
            $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
            $actStmt->execute([
                $att['lead_id'],
                $userFullName,
                "Deleted document attachment: " . $att['file_name'],
                $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Attachment deleted successfully."]);
            exit;

        default:
            http_response_code(405);
            echo json_encode(["success" => false, "error" => "Method not allowed"]);
            exit;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => "Server error: " . $e->getMessage()]);
    exit;
}

