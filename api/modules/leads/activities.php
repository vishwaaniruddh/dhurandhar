<?php
// activities.php - Secure Lead Activities Audit Log with Auth & RBAC
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/timeline_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

switch ($method) {
    case 'GET':
        // Retrieve activities.
        // Optional filter: ?lead_id=X or ?agent_name=Y
        $lead_id = isset($_GET['lead_id']) ? intval($_GET['lead_id']) : null;
        $agent_name = isset($_GET['agent_name']) ? trim($_GET['agent_name']) : null;

        try {
            if ($lead_id !== null) {
                // Verify lead belongs to this tenant
                $chkLead = $pdo->prepare("SELECT agent FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chkLead->execute([$lead_id, $tenant_id]);
                $lead = $chkLead->fetch(PDO::FETCH_ASSOC);

                if (!$lead) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                    exit();
                }

                // If SA, verify they are assigned or have access
                if ($isSA && $lead['agent'] !== $userFullName && $lead['agent'] !== $user['first_name'] && $lead['agent'] !== 'Unassigned') {
                    // Check if they have logged activities on it
                    $chkAct = $pdo->prepare("SELECT id FROM lead_activities WHERE lead_id = ? AND agent_name = ? AND tenant_id = ? LIMIT 1");
                    $chkAct->execute([$lead_id, $userFullName, $tenant_id]);
                    if (!$chkAct->fetch()) {
                        http_response_code(403);
                        echo json_encode(["success" => false, "error" => "Access denied: Lead is assigned to another representative."]);
                        exit();
                    }
                }

                // Unified Timeline Feed Support
                if (isset($_GET['timeline']) || (isset($_GET['action']) && $_GET['action'] === 'timeline')) {
                    $unifiedTimeline = fetchUnifiedLeadTimeline($pdo, $tenant_id, $lead_id);
                    echo json_encode([
                        "success" => true, 
                        "data" => $unifiedTimeline, 
                        "is_unified" => true, 
                        "count" => count($unifiedTimeline)
                    ]);
                    exit();
                }

                $stmt = $pdo->prepare("SELECT * FROM lead_activities WHERE lead_id = ? AND tenant_id = ? ORDER BY logged_at DESC");
                $stmt->execute([$lead_id, $tenant_id]);
            } elseif ($agent_name !== null) {
                // If SA, they can only view their own activities
                if ($isSA) {
                    $agent_name = $userFullName;
                }
                $stmt = $pdo->prepare("SELECT * FROM lead_activities WHERE agent_name = ? AND tenant_id = ? ORDER BY logged_at DESC");
                $stmt->execute([$agent_name, $tenant_id]);
            } else {
                if ($isSA) {
                    $stmt = $pdo->prepare("SELECT * FROM lead_activities WHERE agent_name = ? AND tenant_id = ? ORDER BY logged_at DESC");
                    $stmt->execute([$userFullName, $tenant_id]);
                } else {
                    $stmt = $pdo->prepare("SELECT * FROM lead_activities WHERE tenant_id = ? ORDER BY logged_at DESC");
                    $stmt->execute([$tenant_id]);
                }
            }
            $activities = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $activities]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to retrieve activities: " . $e->getMessage()]);
        }
        break;

    case 'POST':
        // Log a new activity
        $data = json_decode(file_get_contents("php://input"), true);
        if (isset($data['lead_id']) && isset($data['activity_type']) && isset($data['details'])) {
            $lead_id = intval($data['lead_id']);
            $activity_type = trim($data['activity_type']);
            $details = trim($data['details']);
            $agent_name = !empty($data['agent_name']) ? trim($data['agent_name']) : $userFullName;

            if ($isSA) {
                $agent_name = $userFullName;
            }

            try {
                // Verify lead exists and belongs to this tenant
                $chkLead = $pdo->prepare("SELECT id FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chkLead->execute([$lead_id, $tenant_id]);
                if (!$chkLead->fetch()) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                    exit();
                }

                $stmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, ?, ?, ?)");
                $stmt->execute([
                    $lead_id,
                    $agent_name,
                    $activity_type,
                    $details,
                    $tenant_id
                ]);
                $id = $pdo->lastInsertId();

                http_response_code(201);
                echo json_encode(["success" => true, "message" => "Activity logged successfully", "id" => $id]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to log activity: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "lead_id, activity_type, and details are required"]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
