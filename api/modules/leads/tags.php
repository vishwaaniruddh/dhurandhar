<?php
// tags.php - Lead Tags & Labels Management API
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

try {
    switch ($method) {
        case 'GET':
            // Fetch all tags for this tenant with associated lead counts
            $stmt = $pdo->prepare("
                SELECT t.id, t.tenant_id, t.name, t.color, t.bg_color, t.description, t.created_at,
                       COUNT(DISTINCT lt.lead_id) AS lead_count
                FROM tags t
                LEFT JOIN lead_tags lt ON t.id = lt.tag_id
                WHERE t.tenant_id = ?
                GROUP BY t.id, t.tenant_id, t.name, t.color, t.bg_color, t.description, t.created_at
                ORDER BY t.name ASC
            ");
            $stmt->execute([$tenant_id]);
            $tags = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Auto-seed standard preset tags if tenant has 0 tags
            if (empty($tags)) {
                $presets = [
                    ['name' => 'VIP', 'color' => '#dc2626', 'bg_color' => '#fef2f2', 'description' => 'High profile VIP accounts'],
                    ['name' => 'Enterprise', 'color' => '#7c3aed', 'bg_color' => '#f5f3ff', 'description' => 'Large enterprise multi-seat client'],
                    ['name' => 'Urgent', 'color' => '#ea580c', 'bg_color' => '#fff7ed', 'description' => 'Requires immediate turnaround within 24h'],
                    ['name' => 'Follow-up', 'color' => '#2563eb', 'bg_color' => '#eff6ff', 'description' => 'Scheduled for regular re-engagement'],
                    ['name' => 'High Budget', 'color' => '#059669', 'bg_color' => '#ecfdf5', 'description' => 'High value deal'],
                    ['name' => 'Referral', 'color' => '#0891b2', 'bg_color' => '#ecfeff', 'description' => 'Warm referral lead'],
                    ['name' => 'Decision Maker', 'color' => '#4f46e5', 'bg_color' => '#eef2ff', 'description' => 'Direct CXO / executive engagement'],
                    ['name' => 'Price Sensitive', 'color' => '#d97706', 'bg_color' => '#fffbeb', 'description' => 'Sensitive to quotation pricing']
                ];
                $seedStmt = $pdo->prepare("INSERT IGNORE INTO tags (tenant_id, name, color, bg_color, description) VALUES (?, ?, ?, ?, ?)");
                foreach ($presets as $p) {
                    $seedStmt->execute([$tenant_id, $p['name'], $p['color'], $p['bg_color'], $p['description']]);
                }
                // Refetch
                $stmt->execute([$tenant_id]);
                $tags = $stmt->fetchAll(PDO::FETCH_ASSOC);
            }

            echo json_encode(["success" => true, "data" => $tags]);
            exit;

        case 'POST':
            $input = json_decode(file_get_contents('php://input'), true) ?: [];

            // Action: Assign tags to a specific lead
            if ($action === 'assign') {
                $leadId = intval($input['lead_id'] ?? 0);
                if (!$leadId) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Missing lead_id"]);
                    exit;
                }

                // Verify lead belongs to tenant
                $checkLead = $pdo->prepare("SELECT id, name FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $checkLead->execute([$leadId, $tenant_id]);
                if (!$checkLead->fetch()) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace"]);
                    exit;
                }

                $tagIds = isset($input['tag_ids']) && is_array($input['tag_ids']) ? array_map('intval', $input['tag_ids']) : [];
                $tagNames = isset($input['tag_names']) && is_array($input['tag_names']) ? $input['tag_names'] : [];

                // If tag_names passed, resolve or create them
                if (!empty($tagNames)) {
                    $findStmt = $pdo->prepare("SELECT id FROM tags WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
                    $createStmt = $pdo->prepare("INSERT INTO tags (tenant_id, name, color, bg_color) VALUES (?, ?, '#3b82f6', '#eff6ff')");
                    foreach ($tagNames as $tn) {
                        $trimmedName = trim($tn);
                        if (empty($trimmedName)) continue;
                        $findStmt->execute([$tenant_id, $trimmedName]);
                        $foundId = $findStmt->fetchColumn();
                        if (!$foundId) {
                            $createStmt->execute([$tenant_id, $trimmedName]);
                            $foundId = $pdo->lastInsertId();
                        }
                        if ($foundId && !in_array((int)$foundId, $tagIds)) {
                            $tagIds[] = (int)$foundId;
                        }
                    }
                }

                // Update junction table
                $pdo->prepare("DELETE FROM lead_tags WHERE lead_id = ? AND tenant_id = ?")->execute([$leadId, $tenant_id]);
                $insJunc = $pdo->prepare("INSERT IGNORE INTO lead_tags (lead_id, tag_id, tenant_id) VALUES (?, ?, ?)");
                foreach ($tagIds as $tid) {
                    $insJunc->execute([$leadId, $tid, $tenant_id]);
                }

                // Re-sync comma-separated leads.tags string for backwards compatibility
                $namesStmt = $pdo->prepare("
                    SELECT t.name FROM tags t
                    JOIN lead_tags lt ON t.id = lt.tag_id
                    WHERE lt.lead_id = ?
                    ORDER BY t.name ASC
                ");
                $namesStmt->execute([$leadId]);
                $currentNames = $namesStmt->fetchAll(PDO::FETCH_COLUMN);
                $tagsString = !empty($currentNames) ? implode(', ', $currentNames) : null;

                $updateLead = $pdo->prepare("UPDATE leads SET tags = ? WHERE id = ?");
                $updateLead->execute([$tagsString, $leadId]);

                echo json_encode([
                    "success" => true,
                    "message" => "Tags updated for lead successfully",
                    "tags" => $tagsString,
                    "tag_ids" => $tagIds
                ]);
                exit;
            }

            // Action: Load standard presets
            if ($action === 'load_presets') {
                requireRole(['Superadmin', 'Admin', 'Manager'], $user);
                $presets = [
                    ['name' => 'VIP', 'color' => '#dc2626', 'bg_color' => '#fef2f2', 'description' => 'High profile VIP accounts'],
                    ['name' => 'Enterprise', 'color' => '#7c3aed', 'bg_color' => '#f5f3ff', 'description' => 'Large enterprise multi-seat client'],
                    ['name' => 'Urgent', 'color' => '#ea580c', 'bg_color' => '#fff7ed', 'description' => 'Requires immediate turnaround within 24h'],
                    ['name' => 'Follow-up', 'color' => '#2563eb', 'bg_color' => '#eff6ff', 'description' => 'Scheduled for regular re-engagement'],
                    ['name' => 'High Budget', 'color' => '#059669', 'bg_color' => '#ecfdf5', 'description' => 'High value deal'],
                    ['name' => 'Referral', 'color' => '#0891b2', 'bg_color' => '#ecfeff', 'description' => 'Warm referral lead'],
                    ['name' => 'Decision Maker', 'color' => '#4f46e5', 'bg_color' => '#eef2ff', 'description' => 'Direct CXO / executive engagement'],
                    ['name' => 'Price Sensitive', 'color' => '#d97706', 'bg_color' => '#fffbeb', 'description' => 'Sensitive to quotation pricing']
                ];
                $seedStmt = $pdo->prepare("INSERT IGNORE INTO tags (tenant_id, name, color, bg_color, description) VALUES (?, ?, ?, ?, ?)");
                $added = 0;
                foreach ($presets as $p) {
                    $seedStmt->execute([$tenant_id, $p['name'], $p['color'], $p['bg_color'], $p['description']]);
                    if ($seedStmt->rowCount() > 0) $added++;
                }
                echo json_encode(["success" => true, "message" => "Loaded standard sales tags ($added added)"]);
                exit;
            }

            // Standard Create Tag
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $name = trim($input['name'] ?? '');
            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Tag name is required"]);
                exit;
            }

            // Check duplicate name
            $dupCheck = $pdo->prepare("SELECT id FROM tags WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
            $dupCheck->execute([$tenant_id, $name]);
            if ($dupCheck->fetch()) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "A tag named '$name' already exists in this workspace."]);
                exit;
            }

            $color = !empty($input['color']) ? trim($input['color']) : '#3b82f6';
            $bgColor = !empty($input['bg_color']) ? trim($input['bg_color']) : '#eff6ff';
            $description = !empty($input['description']) ? trim($input['description']) : null;

            $insertStmt = $pdo->prepare("
                INSERT INTO tags (tenant_id, name, color, bg_color, description)
                VALUES (?, ?, ?, ?, ?)
            ");
            $insertStmt->execute([$tenant_id, $name, $color, $bgColor, $description]);
            $tagId = (int)$pdo->lastInsertId();

            echo json_encode([
                "success" => true,
                "message" => "Tag created successfully",
                "data" => [
                    "id" => $tagId,
                    "tenant_id" => $tenant_id,
                    "name" => $name,
                    "color" => $color,
                    "bg_color" => $bgColor,
                    "description" => $description,
                    "lead_count" => 0
                ]
            ]);
            exit;

        case 'PUT':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $input = json_decode(file_get_contents('php://input'), true) ?: [];
            $tagId = intval($input['id'] ?? 0);
            if (!$tagId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Tag ID is required for update"]);
                exit;
            }

            // Verify existence & ownership
            $getOld = $pdo->prepare("SELECT * FROM tags WHERE id = ? AND tenant_id = ?");
            $getOld->execute([$tagId, $tenant_id]);
            $oldTag = $getOld->fetch(PDO::FETCH_ASSOC);
            if (!$oldTag) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Tag not found"]);
                exit;
            }

            $name = trim($input['name'] ?? $oldTag['name']);
            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Tag name cannot be empty"]);
                exit;
            }

            // Check duplicate name on rename
            if (strtolower($name) !== strtolower($oldTag['name'])) {
                $dup = $pdo->prepare("SELECT id FROM tags WHERE tenant_id = ? AND LOWER(name) = LOWER(?) AND id != ? LIMIT 1");
                $dup->execute([$tenant_id, $name, $tagId]);
                if ($dup->fetch()) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Another tag with the name '$name' already exists."]);
                    exit;
                }
            }

            $color = !empty($input['color']) ? trim($input['color']) : $oldTag['color'];
            $bgColor = !empty($input['bg_color']) ? trim($input['bg_color']) : $oldTag['bg_color'];
            $description = isset($input['description']) ? trim($input['description']) : $oldTag['description'];

            $updateStmt = $pdo->prepare("
                UPDATE tags 
                SET name = ?, color = ?, bg_color = ?, description = ?
                WHERE id = ? AND tenant_id = ?
            ");
            $updateStmt->execute([$name, $color, $bgColor, $description, $tagId, $tenant_id]);

            // If name changed, synchronize comma-separated leads.tags
            if ($name !== $oldTag['name']) {
                $leadsWithTag = $pdo->prepare("
                    SELECT l.id, l.tags 
                    FROM leads l 
                    JOIN lead_tags lt ON l.id = lt.lead_id 
                    WHERE lt.tag_id = ?
                ");
                $leadsWithTag->execute([$tagId]);
                $rows = $leadsWithTag->fetchAll(PDO::FETCH_ASSOC);
                $upLead = $pdo->prepare("UPDATE leads SET tags = ? WHERE id = ?");
                foreach ($rows as $r) {
                    $tArr = array_filter(array_map('trim', explode(',', $r['tags'] ?? '')));
                    $idx = array_search($oldTag['name'], $tArr);
                    if ($idx !== false) {
                        $tArr[$idx] = $name;
                    }
                    $upLead->execute([implode(', ', array_unique($tArr)), $r['id']]);
                }
            }

            echo json_encode([
                "success" => true,
                "message" => "Tag updated successfully",
                "data" => [
                    "id" => $tagId,
                    "name" => $name,
                    "color" => $color,
                    "bg_color" => $bgColor,
                    "description" => $description
                ]
            ]);
            exit;

        case 'DELETE':
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $tagId = intval($_GET['id'] ?? 0);
            if (!$tagId) {
                $input = json_decode(file_get_contents('php://input'), true) ?: [];
                $tagId = intval($input['id'] ?? 0);
            }

            if (!$tagId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Tag ID is required for deletion"]);
                exit;
            }

            // Find tag
            $tagStmt = $pdo->prepare("SELECT * FROM tags WHERE id = ? AND tenant_id = ?");
            $tagStmt->execute([$tagId, $tenant_id]);
            $tag = $tagStmt->fetch(PDO::FETCH_ASSOC);
            if (!$tag) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Tag not found"]);
                exit;
            }

            // Remove tag from leads.tags comma string
            $leadsWithTag = $pdo->prepare("
                SELECT l.id, l.tags 
                FROM leads l 
                JOIN lead_tags lt ON l.id = lt.lead_id 
                WHERE lt.tag_id = ?
            ");
            $leadsWithTag->execute([$tagId]);
            $rows = $leadsWithTag->fetchAll(PDO::FETCH_ASSOC);
            $upLead = $pdo->prepare("UPDATE leads SET tags = ? WHERE id = ?");
            foreach ($rows as $r) {
                $tArr = array_filter(array_map('trim', explode(',', $r['tags'] ?? '')));
                $tArr = array_values(array_filter($tArr, function($x) use ($tag) {
                    return strtolower($x) !== strtolower($tag['name']);
                }));
                $upLead->execute([!empty($tArr) ? implode(', ', $tArr) : null, $r['id']]);
            }

            // Delete junction references and tag record
            $pdo->prepare("DELETE FROM lead_tags WHERE tag_id = ?")->execute([$tagId]);
            $pdo->prepare("DELETE FROM tags WHERE id = ? AND tenant_id = ?")->execute([$tagId, $tenant_id]);

            echo json_encode(["success" => true, "message" => "Tag '{$tag['name']}' deleted successfully"]);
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

