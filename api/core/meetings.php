<?php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'OPTIONS') {
    http_response_code(200);
    exit();
}

$token = getBearerToken();
if (!$token) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Unauthorized - No token provided"]);
    exit();
}

$decoded = jwt_decode($token);
if (!$decoded || !isset($decoded['user_id'])) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Unauthorized - Invalid token"]);
    exit();
}

$current_user_id = $decoded['user_id'];
$current_tenant_id = isset($decoded['tenant_id']) ? $decoded['tenant_id'] : null;

$action = isset($_GET['action']) ? $_GET['action'] : '';

/**
 * Generate a Google Meet-style meeting code: xxx-xxxx-xxx
 */
function generateMeetingCode() {
    $chars = 'abcdefghijklmnopqrstuvwxyz';
    $part1 = '';
    $part2 = '';
    $part3 = '';
    for ($i = 0; $i < 3; $i++) $part1 .= $chars[random_int(0, 25)];
    for ($i = 0; $i < 4; $i++) $part2 .= $chars[random_int(0, 25)];
    for ($i = 0; $i < 3; $i++) $part3 .= $chars[random_int(0, 25)];
    return "$part1-$part2-$part3";
}

switch ($method) {
    case 'GET':
        if ($action === 'list') {
            // List meetings created by user or where user participated
            try {
                $stmt = $pdo->prepare("
                    SELECT DISTINCT m.*, 
                        u.first_name as creator_first_name, 
                        u.last_name as creator_last_name,
                        (SELECT COUNT(*) FROM meeting_participants mp WHERE mp.meeting_id = m.id AND mp.status IN ('joined','admitted')) as participant_count
                    FROM meetings m
                    LEFT JOIN users u ON u.id = m.created_by
                    LEFT JOIN meeting_participants mp ON mp.meeting_id = m.id
                    WHERE m.created_by = ? OR mp.user_id = ?
                    ORDER BY m.created_at DESC
                    LIMIT 50
                ");
                $stmt->execute([$current_user_id, $current_user_id]);
                $meetings = $stmt->fetchAll();
                echo json_encode(["success" => true, "data" => $meetings]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }
        } elseif ($action === 'get') {
            // Get meeting by code
            $code = isset($_GET['code']) ? trim($_GET['code']) : '';
            if (empty($code)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Meeting code is required"]);
                exit();
            }
            try {
                $stmt = $pdo->prepare("SELECT m.*, u.first_name as creator_first_name, u.last_name as creator_last_name FROM meetings m LEFT JOIN users u ON u.id = m.created_by WHERE m.meeting_code = ?");
                $stmt->execute([$code]);
                $meeting = $stmt->fetch();
                if (!$meeting) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Meeting not found"]);
                    exit();
                }

                // Get participants
                $pStmt = $pdo->prepare("
                    SELECT mp.*, u.first_name, u.last_name, u.email, u.profile_photo
                    FROM meeting_participants mp
                    LEFT JOIN users u ON u.id = mp.user_id
                    WHERE mp.meeting_id = ? AND mp.status IN ('in_lobby','admitted','joined')
                    ORDER BY mp.created_at ASC
                ");
                $pStmt->execute([$meeting['id']]);
                $participants = $pStmt->fetchAll();

                $meeting['participants'] = $participants;
                echo json_encode(["success" => true, "data" => $meeting]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid action"]);
        }
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true);

        if ($action === 'create') {
            $title = isset($input['title']) ? trim($input['title']) : 'Untitled Meeting';
            $access_type = isset($input['access_type']) ? $input['access_type'] : 'organization';
            $scheduled_at = isset($input['scheduled_at']) ? $input['scheduled_at'] : null;

            if (!in_array($access_type, ['open', 'organization', 'invite_only'])) {
                $access_type = 'organization';
            }

            // Generate unique code
            $code = generateMeetingCode();
            $attempts = 0;
            while ($attempts < 10) {
                $checkStmt = $pdo->prepare("SELECT id FROM meetings WHERE meeting_code = ?");
                $checkStmt->execute([$code]);
                if (!$checkStmt->fetch()) break;
                $code = generateMeetingCode();
                $attempts++;
            }

            try {
                $stmt = $pdo->prepare("INSERT INTO meetings (meeting_code, title, created_by, tenant_id, access_type, scheduled_at) VALUES (?, ?, ?, ?, ?, ?)");
                $stmt->execute([$code, $title, $current_user_id, $current_tenant_id, $access_type, $scheduled_at]);
                $meeting_id = $pdo->lastInsertId();

                // Add creator as host participant
                $pStmt = $pdo->prepare("INSERT INTO meeting_participants (meeting_id, user_id, status, role) VALUES (?, ?, 'admitted', 'host')");
                $pStmt->execute([$meeting_id, $current_user_id]);

                // Fetch the created meeting
                $getStmt = $pdo->prepare("SELECT * FROM meetings WHERE id = ?");
                $getStmt->execute([$meeting_id]);
                $meeting = $getStmt->fetch();

                echo json_encode(["success" => true, "data" => $meeting]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'join') {
            $code = isset($input['code']) ? trim($input['code']) : '';
            if (empty($code)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Meeting code is required"]);
                exit();
            }

            try {
                $stmt = $pdo->prepare("SELECT * FROM meetings WHERE meeting_code = ?");
                $stmt->execute([$code]);
                $meeting = $stmt->fetch();

                if (!$meeting) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Meeting not found"]);
                    exit();
                }

                if ($meeting['status'] === 'ended') {
                    echo json_encode(["success" => false, "error" => "This meeting has ended"]);
                    exit();
                }

                if ($meeting['is_locked']) {
                    echo json_encode(["success" => false, "error" => "This meeting is locked"]);
                    exit();
                }

                // Check if user already has an active participant record
                $existCheck = $pdo->prepare("SELECT * FROM meeting_participants WHERE meeting_id = ? AND user_id = ? AND status IN ('in_lobby','admitted','joined')");
                $existCheck->execute([$meeting['id'], $current_user_id]);
                $existing = $existCheck->fetch();

                if ($existing) {
                    echo json_encode(["success" => true, "data" => $meeting, "participant_status" => $existing['status'], "participant" => $existing]);
                    exit();
                }

                // Determine access
                $is_host = ($meeting['created_by'] == $current_user_id);
                $is_same_tenant = (($current_tenant_id ?: null) === ($meeting['tenant_id'] ?: null));

                $participant_status = 'in_lobby'; // default: lobby

                if ($is_host) {
                    $participant_status = 'admitted';
                } elseif ($meeting['access_type'] === 'open') {
                    $participant_status = 'admitted';
                } elseif ($meeting['access_type'] === 'organization' && $is_same_tenant) {
                    $participant_status = 'admitted';
                }
                // invite_only or different tenant on 'organization' → stays in_lobby

                $pStmt = $pdo->prepare("INSERT INTO meeting_participants (meeting_id, user_id, status, role) VALUES (?, ?, ?, ?)");
                $pStmt->execute([$meeting['id'], $current_user_id, $participant_status, $is_host ? 'host' : 'participant']);

                $partId = $pdo->lastInsertId();
                $getP = $pdo->prepare("SELECT * FROM meeting_participants WHERE id = ?");
                $getP->execute([$partId]);
                $participant = $getP->fetch();

                echo json_encode(["success" => true, "data" => $meeting, "participant_status" => $participant_status, "participant" => $participant]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'admit') {
            $participant_id = isset($input['participant_id']) ? intval($input['participant_id']) : 0;
            if (!$participant_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Participant ID required"]);
                exit();
            }
            try {
                // Verify current user is host
                $pStmt = $pdo->prepare("
                    SELECT mp.*, m.created_by FROM meeting_participants mp
                    JOIN meetings m ON m.id = mp.meeting_id
                    WHERE mp.id = ?
                ");
                $pStmt->execute([$participant_id]);
                $part = $pStmt->fetch();

                if (!$part || $part['created_by'] != $current_user_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Only the host can admit participants"]);
                    exit();
                }

                $update = $pdo->prepare("UPDATE meeting_participants SET status = 'admitted' WHERE id = ?");
                $update->execute([$participant_id]);
                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'deny') {
            $participant_id = isset($input['participant_id']) ? intval($input['participant_id']) : 0;
            if (!$participant_id) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Participant ID required"]);
                exit();
            }
            try {
                $pStmt = $pdo->prepare("
                    SELECT mp.*, m.created_by FROM meeting_participants mp
                    JOIN meetings m ON m.id = mp.meeting_id
                    WHERE mp.id = ?
                ");
                $pStmt->execute([$participant_id]);
                $part = $pStmt->fetch();

                if (!$part || $part['created_by'] != $current_user_id) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Only the host can deny participants"]);
                    exit();
                }

                $update = $pdo->prepare("UPDATE meeting_participants SET status = 'denied' WHERE id = ?");
                $update->execute([$participant_id]);
                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'kick') {
            $user_id_to_kick = isset($input['user_id']) ? intval($input['user_id']) : 0;
            $meeting_code = isset($input['meeting_code']) ? trim($input['meeting_code']) : '';
            
            if (!$user_id_to_kick || empty($meeting_code)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "User ID and meeting code required"]);
                exit();
            }
            try {
                $mStmt = $pdo->prepare("SELECT * FROM meetings WHERE meeting_code = ? AND created_by = ?");
                $mStmt->execute([$meeting_code, $current_user_id]);
                if (!$mStmt->fetch()) {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Only the host can kick participants"]);
                    exit();
                }

                $update = $pdo->prepare("UPDATE meeting_participants SET status = 'left', left_at = NOW() WHERE meeting_id = (SELECT id FROM meetings WHERE meeting_code = ?) AND user_id = ?");
                $update->execute([$meeting_code, $user_id_to_kick]);
                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'lock') {
            $meeting_code = isset($input['meeting_code']) ? trim($input['meeting_code']) : '';
            $is_locked = isset($input['is_locked']) ? intval($input['is_locked']) : 0;

            try {
                $stmt = $pdo->prepare("UPDATE meetings SET is_locked = ? WHERE meeting_code = ? AND created_by = ?");
                $stmt->execute([$is_locked, $meeting_code, $current_user_id]);
                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'leave') {
            $meeting_code = isset($input['meeting_code']) ? trim($input['meeting_code']) : '';
            try {
                $stmt = $pdo->prepare("UPDATE meeting_participants SET status = 'left', left_at = NOW() WHERE meeting_id = (SELECT id FROM meetings WHERE meeting_code = ?) AND user_id = ?");
                $stmt->execute([$meeting_code, $current_user_id]);
                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } elseif ($action === 'end') {
            $meeting_code = isset($input['meeting_code']) ? trim($input['meeting_code']) : '';
            try {
                $stmt = $pdo->prepare("UPDATE meetings SET status = 'ended', ended_at = NOW() WHERE meeting_code = ? AND created_by = ?");
                $stmt->execute([$meeting_code, $current_user_id]);

                // Mark all participants as left
                $pStmt = $pdo->prepare("UPDATE meeting_participants SET status = 'left', left_at = NOW() WHERE meeting_id = (SELECT id FROM meetings WHERE meeting_code = ?) AND status IN ('in_lobby','admitted','joined')");
                $pStmt->execute([$meeting_code]);

                echo json_encode(["success" => true]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Database error: " . $e->getMessage()]);
            }

        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Invalid action"]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
