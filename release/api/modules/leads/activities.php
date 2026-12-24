<?php
// activities.php - Secure Lead Activities Audit Log with Auth, Reporting Team Scope & Rich Updates
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/timeline_helper.php';
require_once __DIR__ . '/../../core/crm_team_helper.php';
require_once __DIR__ . '/../../core/notification_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

ensureCrmVisitsAndTeamSchema($pdo);
$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];
$callerUid = intval($user['user_id']);
$scopeInfo = getCrmTeamAccessScope($pdo, $tenant_id, $user);

switch ($method) {
    case 'GET':
        // Optional filters: ?lead_id=X, ?agent_name=Y, ?user_id=Z, ?date_from=, ?date_to=, ?activity_type=
        $lead_id = isset($_GET['lead_id']) ? intval($_GET['lead_id']) : null;
        $agent_name = isset($_GET['agent_name']) ? trim($_GET['agent_name']) : null;
        $filterUserId = !empty($_GET['user_id']) ? intval($_GET['user_id']) : null;
        $dateFrom = trim((string)($_GET['date_from'] ?? ''));
        $dateTo = trim((string)($_GET['date_to'] ?? ''));
        $actType = trim((string)($_GET['activity_type'] ?? ''));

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

                // If SA without team access to this lead's owner, verify access (allows supervisor to view direct reports' leads!)
                $allowedNamesLower = array_map('strtolower', array_merge($scopeInfo['visible_names'], $scopeInfo['visible_first_names']));
                $leadAgentLower = strtolower(trim((string)($lead['agent'] ?? '')));
                if ($isSA && $leadAgentLower !== 'unassigned' && !in_array($leadAgentLower, $allowedNamesLower, true)) {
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
            } else {
                $conds = ["a.tenant_id = ?"];
                $params = [$tenant_id];

                if ($isSA) {
                    // Self + any reporting associates assigned to this user
                    $visUids = $scopeInfo['visible_user_ids'];
                    $visNames = $scopeInfo['visible_names'];
                    if ($filterUserId && in_array($filterUserId, $visUids, true)) {
                        $targetName = $scopeInfo['users_by_id'][$filterUserId]['full_name'] ?? '';
                        if ($targetName !== '') {
                            $conds[] = "(a.actor_user_id = ? OR (a.actor_user_id IS NULL AND a.agent_name = ?))";
                            $params[] = $filterUserId;
                            $params[] = $targetName;
                        } else {
                            $conds[] = "a.actor_user_id = ?";
                            $params[] = $filterUserId;
                        }
                    } elseif ($agent_name !== null && in_array(strtolower($agent_name), array_map('strtolower', $visNames), true)) {
                        $conds[] = "a.agent_name = ?";
                        $params[] = $agent_name;
                    } else {
                        $uidPh = implode(',', array_fill(0, count($visUids), '?'));
                        if (!empty($visNames)) {
                            $nmPh = implode(',', array_fill(0, count($visNames), '?'));
                            $conds[] = "(a.actor_user_id IN ($uidPh) OR (a.actor_user_id IS NULL AND a.agent_name IN ($nmPh)))";
                            $params = array_merge($params, $visUids, $visNames);
                        } else {
                            $conds[] = "a.actor_user_id IN ($uidPh)";
                            $params = array_merge($params, $visUids);
                        }
                    }
                } else {
                    if ($filterUserId && isset($scopeInfo['users_by_id'][$filterUserId])) {
                        $targetName = $scopeInfo['users_by_id'][$filterUserId]['full_name'];
                        $conds[] = "(a.actor_user_id = ? OR (a.actor_user_id IS NULL AND a.agent_name = ?))";
                        $params[] = $filterUserId;
                        $params[] = $targetName;
                    } elseif ($agent_name !== null && $agent_name !== '') {
                        $conds[] = "a.agent_name = ?";
                        $params[] = $agent_name;
                    }
                }

                if ($dateFrom !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
                    $conds[] = "DATE(a.logged_at) >= ?";
                    $params[] = $dateFrom;
                }
                if ($dateTo !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
                    $conds[] = "DATE(a.logged_at) <= ?";
                    $params[] = $dateTo;
                }
                if ($actType !== '' && strtolower($actType) !== 'all') {
                    $conds[] = "a.activity_type = ?";
                    $params[] = $actType;
                }

                $sql = "
                    SELECT a.*, l.name AS lead_name, l.company_name AS lead_company_name, l.status AS lead_status
                    FROM lead_activities a
                    LEFT JOIN leads l ON a.lead_id = l.id AND l.tenant_id = a.tenant_id
                    WHERE " . implode(' AND ', $conds) . "
                    ORDER BY a.logged_at DESC, a.id DESC
                ";
                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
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

            $lat = (isset($data['latitude']) && is_numeric($data['latitude'])) ? round(floatval($data['latitude']), 7) : null;
            $lng = (isset($data['longitude']) && is_numeric($data['longitude'])) ? round(floatval($data['longitude']), 7) : null;
            $locAddr = !empty($data['location_address']) ? mb_substr(trim((string)$data['location_address']), 0, 255) : null;
            $outcome = !empty($data['outcome']) ? mb_substr(trim((string)$data['outcome']), 0, 80) : null;
            $nextFollowup = !empty($data['next_followup_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim((string)$data['next_followup_date']))
                ? trim((string)$data['next_followup_date'])
                : null;

            try {
                // Verify lead exists and belongs to this tenant
                $chkLead = $pdo->prepare("SELECT id, name FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chkLead->execute([$lead_id, $tenant_id]);
                $leadRow = $chkLead->fetch(PDO::FETCH_ASSOC);
                if (!$leadRow) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                    exit();
                }

                $stmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id, actor_user_id, latitude, longitude, location_address, outcome, next_followup_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([
                    $lead_id,
                    $agent_name,
                    $activity_type,
                    $details,
                    $tenant_id,
                    $callerUid,
                    $lat,
                    $lng,
                    $locAddr,
                    $outcome,
                    $nextFollowup,
                ]);
                $id = $pdo->lastInsertId();

                // Notify direct supervisor (if configured) on Calls/Meetings/Visits/Updates
                $callerMeta = $scopeInfo['users_by_id'][$callerUid] ?? null;
                $supUid = $callerMeta['reports_to_user_id'] ?? null;
                if ($supUid && intval($supUid) !== $callerUid) {
                    emitInAppNotification(
                        $pdo,
                        $tenant_id,
                        intval($supUid),
                        'crm_activity',
                        "{$activity_type} Update by {$agent_name}",
                        "{$agent_name} logged {$activity_type} on {$leadRow['name']}: " . mb_substr($details, 0, 120),
                        "/feature/leads/visits-activity",
                        'lead',
                        $lead_id
                    );
                }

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
