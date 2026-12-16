<?php
// HRMS Offices API (Multi-office locations & coordinates for attendance geofencing)
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/sync_helper.php';
require_once __DIR__ . '/offices_helper.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenant_id = getTenantId();
ensureHrmsOfficesAndGeofenceSchema($pdo);

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'] ?? '', ['Admin', 'Manager', 'Superadmin'], true);

if (!$is_admin_or_manager && $method !== 'GET') {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Only Admin or Manager can modify office locations."]);
    exit;
}

function validateOfficeCoordinates($lat, $lng) {
    if ($lat === null || $lat === '' || $lng === null || $lng === '') {
        return ["valid" => false, "error" => "Latitude and Longitude are required."];
    }
    if (!is_numeric($lat) || !is_numeric($lng)) {
        return ["valid" => false, "error" => "Latitude and Longitude must be valid numbers."];
    }
    $latF = floatval($lat);
    $lngF = floatval($lng);
    if ($latF < -90 || $latF > 90 || $lngF < -180 || $lngF > 180) {
        return ["valid" => false, "error" => "Coordinates out of range (Lat: -90..90, Lng: -180..180)."];
    }
    if (abs($latF) < 0.000001 && abs($lngF) < 0.000001) {
        return ["valid" => false, "error" => "Please provide valid non-zero office coordinates."];
    }
    return ["valid" => true, "lat" => round($latF, 7), "lng" => round($lngF, 7)];
}

switch ($method) {
    case 'GET':
        $includeInactive = !empty($_GET['include_inactive']) && $is_admin_or_manager;
        $sql = "SELECT o.*,
            (SELECT COUNT(*) FROM hrms_employees e WHERE e.office_id = o.id AND e.tenant_id = o.tenant_id AND e.status != 'Terminated') as employee_count
            FROM hrms_offices o
            WHERE o.tenant_id = ?";
        $params = [$tenant_id];
        if (!$includeInactive) {
            $sql .= " AND o.is_active = 1";
        }
        $sql .= " ORDER BY o.is_default DESC, o.name ASC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $offices = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $unassignedStmt = $pdo->prepare("SELECT COUNT(*) FROM hrms_employees WHERE tenant_id = ? AND office_id IS NULL AND status != 'Terminated'");
        $unassignedStmt->execute([$tenant_id]);
        $unassignedCount = intval($unassignedStmt->fetchColumn());

        echo json_encode([
            "success" => true,
            "data" => $offices,
            "unassigned_employee_count" => $unassignedCount
        ]);
        break;

    case 'POST':
        $action = $_GET['action'] ?? '';
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'assign_members') {
            $officeId = intval($input['office_id'] ?? 0);
            if ($officeId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Valid office_id is required."]);
                exit;
            }
            $oChk = $pdo->prepare("SELECT id, name FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
            $oChk->execute([$officeId, $tenant_id]);
            $targetOffice = $oChk->fetch(PDO::FETCH_ASSOC);
            if (!$targetOffice) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Office not found."]);
                exit;
            }

            $empIds = is_array($input['employee_ids'] ?? null) ? array_values(array_filter(array_map('intval', $input['employee_ids']), fn($v) => $v > 0)) : [];
            $userIds = is_array($input['user_ids'] ?? null) ? array_values(array_filter(array_map('intval', $input['user_ids']), fn($v) => $v > 0)) : [];
            $updatedCount = 0;

            if (!empty($empIds)) {
                $placeholders = implode(',', array_fill(0, count($empIds), '?'));
                $upd = $pdo->prepare("UPDATE hrms_employees SET office_id = ? WHERE tenant_id = ? AND id IN ($placeholders)");
                $upd->execute(array_merge([$officeId, $tenant_id], $empIds));
                $updatedCount += $upd->rowCount();
            }

            if (!empty($userIds)) {
                $uPlaceholders = implode(',', array_fill(0, count($userIds), '?'));
                $uStmt = $pdo->prepare("SELECT id, email, first_name, last_name, contact, gender FROM users WHERE tenant_id = ? AND id IN ($uPlaceholders)");
                $uStmt->execute(array_merge([$tenant_id], $userIds));
                $appStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ?");
                foreach ($uStmt->fetchAll(PDO::FETCH_ASSOC) as $u) {
                    $appStmt->execute([$u['id']]);
                    $apps = $appStmt->fetchAll(PDO::FETCH_COLUMN);
                    $syncedEmpId = syncUserToHRMS(
                        $pdo,
                        $tenant_id,
                        $u['email'],
                        $u['first_name'],
                        $u['last_name'],
                        $u['contact'],
                        $u['gender'],
                        $apps,
                        intval($u['id']),
                        true,
                        $officeId
                    );
                    if ($syncedEmpId) $updatedCount++;
                }
            }

            $totalCount = count(array_unique(array_merge($empIds, $userIds)));
            echo json_encode([
                "success" => true,
                "message" => "Assigned {$totalCount} member(s) to {$targetOffice['name']}.",
                "assigned_count" => $totalCount
            ]);
            break;
        }

        if ($action === 'assign_unassigned') {
            $officeId = intval($input['office_id'] ?? 0);
            if ($officeId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Valid office_id is required."]);
                exit;
            }
            $oChk = $pdo->prepare("SELECT id, name FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
            $oChk->execute([$officeId, $tenant_id]);
            $targetOffice = $oChk->fetch(PDO::FETCH_ASSOC);
            if (!$targetOffice) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Office not found."]);
                exit;
            }

            $upd = $pdo->prepare("UPDATE hrms_employees SET office_id = ? WHERE tenant_id = ? AND office_id IS NULL AND status != 'Terminated'");
            $upd->execute([$officeId, $tenant_id]);
            $empAssigned = $upd->rowCount();

            $usersSynced = 0;
            $uStmt = $pdo->prepare("
                SELECT u.id, u.email, u.first_name, u.last_name, u.contact, u.gender
                FROM users u
                LEFT JOIN hrms_employees e ON e.user_id = u.id AND e.tenant_id = u.tenant_id
                WHERE u.tenant_id = ? AND COALESCE(u.is_active, 1) = 1 AND e.id IS NULL
            ");
            $uStmt->execute([$tenant_id]);
            $appStmt = $pdo->prepare("SELECT app_id FROM user_apps WHERE user_id = ?");
            foreach ($uStmt->fetchAll(PDO::FETCH_ASSOC) as $u) {
                $appStmt->execute([$u['id']]);
                $apps = $appStmt->fetchAll(PDO::FETCH_COLUMN);
                if (syncUserToHRMS($pdo, $tenant_id, $u['email'], $u['first_name'], $u['last_name'], $u['contact'], $u['gender'], $apps, intval($u['id']), true, $officeId)) {
                    $usersSynced++;
                }
            }

            $total = $empAssigned + $usersSynced;
            echo json_encode([
                "success" => true,
                "message" => "Linked {$total} unassigned staff/user(s) to {$targetOffice['name']}.",
                "assigned_count" => $total
            ]);
            break;
        }
        $name = trim((string)($input['name'] ?? ''));
        $code = trim((string)($input['code'] ?? ''));
        $address = trim((string)($input['address'] ?? ''));
        $city = trim((string)($input['city'] ?? ''));
        $state = trim((string)($input['state'] ?? ''));
        $country = trim((string)($input['country'] ?? ''));
        $radiusMeters = isset($input['radius_meters']) && $input['radius_meters'] !== '' && $input['radius_meters'] !== null
            ? max(10, min(50000, intval($input['radius_meters'])))
            : null;
        $isActive = array_key_exists('is_active', $input) ? (!empty($input['is_active']) ? 1 : 0) : 1;
        $isDefault = !empty($input['is_default']) ? 1 : 0;

        if ($name === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Office name is required."]);
            exit;
        }

        $coords = validateOfficeCoordinates($input['latitude'] ?? null, $input['longitude'] ?? null);
        if (!$coords['valid']) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => $coords['error']]);
            exit;
        }

        // Check duplicate name in tenant
        $dup = $pdo->prepare("SELECT id FROM hrms_offices WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND tenant_id = ? LIMIT 1");
        $dup->execute([$name, $tenant_id]);
        if ($dup->fetch()) {
            http_response_code(409);
            echo json_encode(["success" => false, "error" => "An office with this name already exists."]);
            exit;
        }

        if ($isDefault) {
            $pdo->prepare("UPDATE hrms_offices SET is_default = 0 WHERE tenant_id = ?")->execute([$tenant_id]);
        }

        $stmt = $pdo->prepare("INSERT INTO hrms_offices
            (tenant_id, name, code, address, city, state, country, latitude, longitude, radius_meters, is_active, is_default)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $tenant_id,
            $name,
            $code !== '' ? $code : null,
            $address !== '' ? $address : null,
            $city !== '' ? $city : null,
            $state !== '' ? $state : null,
            $country !== '' ? $country : null,
            $coords['lat'],
            $coords['lng'],
            $radiusMeters,
            $isActive,
            $isDefault
        ]);

        echo json_encode([
            "success" => true,
            "message" => "Office location created.",
            "id" => intval($pdo->lastInsertId())
        ]);
        break;

    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];
        $id = intval($input['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Office ID is required."]);
            exit;
        }

        $existStmt = $pdo->prepare("SELECT * FROM hrms_offices WHERE id = ? AND tenant_id = ? LIMIT 1");
        $existStmt->execute([$id, $tenant_id]);
        $existing = $existStmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Office not found."]);
            exit;
        }

        $name = trim((string)($input['name'] ?? $existing['name']));
        if ($name === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Office name is required."]);
            exit;
        }

        $coords = validateOfficeCoordinates(
            array_key_exists('latitude', $input) ? $input['latitude'] : $existing['latitude'],
            array_key_exists('longitude', $input) ? $input['longitude'] : $existing['longitude']
        );
        if (!$coords['valid']) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => $coords['error']]);
            exit;
        }

        $dup = $pdo->prepare("SELECT id FROM hrms_offices WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND tenant_id = ? AND id != ? LIMIT 1");
        $dup->execute([$name, $tenant_id, $id]);
        if ($dup->fetch()) {
            http_response_code(409);
            echo json_encode(["success" => false, "error" => "Another office with this name already exists."]);
            exit;
        }

        $code = array_key_exists('code', $input) ? trim((string)$input['code']) : ($existing['code'] ?? '');
        $address = array_key_exists('address', $input) ? trim((string)$input['address']) : ($existing['address'] ?? '');
        $city = array_key_exists('city', $input) ? trim((string)$input['city']) : ($existing['city'] ?? '');
        $state = array_key_exists('state', $input) ? trim((string)$input['state']) : ($existing['state'] ?? '');
        $country = array_key_exists('country', $input) ? trim((string)$input['country']) : ($existing['country'] ?? '');
        $radiusMeters = array_key_exists('radius_meters', $input)
            ? ($input['radius_meters'] !== '' && $input['radius_meters'] !== null ? max(10, min(50000, intval($input['radius_meters']))) : null)
            : ($existing['radius_meters'] !== null ? intval($existing['radius_meters']) : null);
        $isActive = array_key_exists('is_active', $input) ? (!empty($input['is_active']) ? 1 : 0) : intval($existing['is_active']);
        $isDefault = array_key_exists('is_default', $input) ? (!empty($input['is_default']) ? 1 : 0) : intval($existing['is_default']);

        if ($isDefault) {
            $pdo->prepare("UPDATE hrms_offices SET is_default = 0 WHERE tenant_id = ? AND id != ?")->execute([$tenant_id, $id]);
        }

        $stmt = $pdo->prepare("UPDATE hrms_offices
            SET name = ?, code = ?, address = ?, city = ?, state = ?, country = ?, latitude = ?, longitude = ?, radius_meters = ?, is_active = ?, is_default = ?
            WHERE id = ? AND tenant_id = ?");
        $stmt->execute([
            $name,
            $code !== '' ? $code : null,
            $address !== '' ? $address : null,
            $city !== '' ? $city : null,
            $state !== '' ? $state : null,
            $country !== '' ? $country : null,
            $coords['lat'],
            $coords['lng'],
            $radiusMeters,
            $isActive,
            $isDefault,
            $id,
            $tenant_id
        ]);

        echo json_encode(["success" => true, "message" => "Office location updated."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Office ID is required."]);
            exit;
        }

        $check = $pdo->prepare("SELECT COUNT(*) FROM hrms_employees WHERE office_id = ? AND tenant_id = ? AND status != 'Terminated'");
        $check->execute([$id, $tenant_id]);
        if (intval($check->fetchColumn()) > 0) {
            http_response_code(409);
            echo json_encode(["success" => false, "error" => "Cannot delete office with assigned employees. Reassign employees first."]);
            exit;
        }

        $stmt = $pdo->prepare("DELETE FROM hrms_offices WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Office deleted."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
