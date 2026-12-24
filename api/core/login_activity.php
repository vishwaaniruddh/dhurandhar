<?php
// login_activity.php - User Login & Device Session Management
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/ua_parser.php';

header('Content-Type: application/json');

// Authenticate via JWT
$token = getBearerToken();

if (!$token) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Authorization token required."]);
    exit();
}

$payload = jwt_decode($token);
if (!$payload || !isset($payload['user_id'])) {
    http_response_code(401);
    echo json_encode(["success" => false, "error" => "Invalid or expired session token."]);
    exit();
}

$userId = intval($payload['user_id']);
$tenantId = isset($payload['tenant_id']) ? intval($payload['tenant_id']) : null;
$isImpersonating = !empty($payload['impersonator']);

// Read client session ID if provided by frontend
$headers = function_exists('getallheaders') ? getallheaders() : [];
$headersLower = array_change_key_case($headers, CASE_LOWER);
$currentSessionId = $headersLower['x-session-id'] ?? ($_SERVER['HTTP_X_SESSION_ID'] ?? ($_GET['session_id'] ?? null));

$clientIp = get_client_ip();
$parsedUA = parse_user_agent();
$location = ($clientIp === '127.0.0.1' || $clientIp === '::1') ? 'Localhost / Internal Network' : 'Remote Client';

$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'GET':
        try {
            // Never record or update login_activities when a Superadmin/Admin impersonates another user
            if (!$isImpersonating) {
                $countStmt = $pdo->prepare("SELECT COUNT(*) FROM login_activities WHERE user_id = ?");
                $countStmt->execute([$userId]);
                $totalCount = (int)$countStmt->fetchColumn();

                // Auto-seed current session if table is empty for this user or session is new
                if ($totalCount === 0 || ($currentSessionId && $totalCount > 0)) {
                    $sessionExists = false;
                    if ($currentSessionId) {
                        $chk = $pdo->prepare("SELECT id FROM login_activities WHERE user_id = ? AND session_id = ?");
                        $chk->execute([$userId, $currentSessionId]);
                        $sessionExists = (bool)$chk->fetchColumn();
                    }

                    if (!$sessionExists) {
                        if (!$currentSessionId) {
                            $currentSessionId = bin2hex(random_bytes(16));
                        }
                        $seed = $pdo->prepare("
                            INSERT INTO login_activities (user_id, tenant_id, session_id, ip_address, user_agent, browser, os, device_type, location, status, login_time, last_active_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW(), NOW())
                        ");
                        $seed->execute([
                            $userId,
                            $tenantId,
                            $currentSessionId,
                            $clientIp,
                            $_SERVER['HTTP_USER_AGENT'] ?? '',
                            $parsedUA['browser'],
                            $parsedUA['os'],
                            $parsedUA['device_type'],
                            $location
                        ]);
                    } else {
                        // Update last active
                        $upd = $pdo->prepare("UPDATE login_activities SET last_active_at = NOW(), ip_address = ? WHERE user_id = ? AND session_id = ?");
                        $upd->execute([$clientIp, $userId, $currentSessionId]);
                    }
                }
            }

            // Retrieve recent 50 login activities
            $stmt = $pdo->prepare("
                SELECT id, session_id, ip_address, user_agent, browser, os, device_type, location, status, login_time, last_active_at
                FROM login_activities
                WHERE user_id = ?
                ORDER BY login_time DESC
                LIMIT 50
            ");
            $stmt->execute([$userId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $activities = [];
            $foundCurrent = false;
            $currentSessionData = null;

            foreach ($rows as $row) {
                $isCurrent = false;
                if (!$isImpersonating && $currentSessionId && $row['session_id'] === $currentSessionId) {
                    $isCurrent = true;
                    $foundCurrent = true;
                }

                $item = [
                    'id' => (int)$row['id'],
                    'session_id' => $row['session_id'],
                    'ip_address' => $row['ip_address'],
                    'browser' => $row['browser'] ?: 'Unknown Browser',
                    'os' => $row['os'] ?: 'Unknown OS',
                    'device_type' => $row['device_type'] ?: 'Desktop',
                    'location' => $row['location'] ?: 'Unknown Location',
                    'status' => $row['status'],
                    'login_time' => $row['login_time'],
                    'last_active_at' => $row['last_active_at'],
                    'is_current' => $isCurrent
                ];

                if ($isCurrent) {
                    $currentSessionData = $item;
                }

                $activities[] = $item;
            }

            // If currentSessionId was not matched (and not impersonating), designate the first active as current
            if (!$isImpersonating && !$foundCurrent && !empty($activities)) {
                $activities[0]['is_current'] = true;
                $currentSessionData = $activities[0];
            }

            // Total active count
            $activeCount = count(array_filter($activities, fn($a) => $a['status'] === 'active'));

            echo json_encode([
                "success" => true,
                "is_impersonating" => $isImpersonating,
                "activities" => $activities,
                "current_session" => $currentSessionData,
                "current_session_id" => $isImpersonating ? null : $currentSessionId,
                "total_active" => $activeCount,
                "client_meta" => [
                    "ip" => $clientIp,
                    "browser" => $parsedUA['browser'],
                    "os" => $parsedUA['os'],
                    "device_type" => $parsedUA['device_type'],
                    "location" => $location
                ]
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'POST':
        // Session Revocation Actions
        $data = json_decode(file_get_contents("php://input"), true) ?: $_POST;
        $action = $data['action'] ?? 'revoke';

        try {
            if ($action === 'revoke') {
                $activityId = isset($data['activity_id']) ? intval($data['activity_id']) : null;
                $targetSessionId = $data['session_id'] ?? null;

                if (!$activityId && !$targetSessionId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "activity_id or session_id is required."]);
                    exit();
                }

                if ($activityId) {
                    $upd = $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE id = ? AND user_id = ?");
                    $upd->execute([$activityId, $userId]);
                } else {
                    $upd = $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE session_id = ? AND user_id = ?");
                    $upd->execute([$targetSessionId, $userId]);
                }

                echo json_encode([
                    "success" => true,
                    "message" => "Session has been successfully revoked and logged out."
                ]);
            } elseif ($action === 'revoke_all_others') {
                $keepSessionId = $data['current_session_id'] ?? $currentSessionId;

                if ($keepSessionId) {
                    $upd = $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE user_id = ? AND session_id != ? AND status = 'active'");
                    $upd->execute([$userId, $keepSessionId]);
                } else {
                    // Keep the latest 1 record
                    $latest = $pdo->prepare("SELECT id FROM login_activities WHERE user_id = ? ORDER BY login_time DESC LIMIT 1");
                    $latest->execute([$userId]);
                    $latestId = $latest->fetchColumn();

                    $upd = $pdo->prepare("UPDATE login_activities SET status = 'revoked' WHERE user_id = ? AND id != ? AND status = 'active'");
                    $upd->execute([$userId, $latestId]);
                }

                echo json_encode([
                    "success" => true,
                    "message" => "All other active device sessions have been successfully logged out."
                ]);
            } else {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Unsupported action."]);
            }
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}

