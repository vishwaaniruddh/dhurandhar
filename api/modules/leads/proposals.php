<?php
// proposals.php - Proposal & Quote Builder API with Itemized Pricing & Status Flow
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);
$userFullName = $user['full_name'];

switch ($method) {
    case 'GET':
        $leadId = isset($_GET['lead_id']) ? intval($_GET['lead_id']) : 0;
        try {
            if ($leadId > 0) {
                $stmt = $pdo->prepare("SELECT * FROM lead_proposals WHERE lead_id = ? AND tenant_id = ? ORDER BY created_at DESC");
                $stmt->execute([$leadId, $tenant_id]);
            } else {
                $stmt = $pdo->prepare("
                    SELECT p.*, l.name as client_name, l.email as client_email, l.contact_number as client_phone 
                    FROM lead_proposals p
                    LEFT JOIN leads l ON p.lead_id = l.id
                    WHERE p.tenant_id = ? 
                    ORDER BY p.created_at DESC
                ");
                $stmt->execute([$tenant_id]);
            }
            $proposals = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Parse JSON items
            foreach ($proposals as &$prop) {
                if (!empty($prop['items']) && is_string($prop['items'])) {
                    $prop['items'] = json_decode($prop['items'], true);
                }
            }

            echo json_encode(["success" => true, "data" => $proposals]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'POST':
        $data = json_decode(file_get_contents("php://input"), true);
        $leadId = isset($data['lead_id']) ? intval($data['lead_id']) : 0;
        $title = !empty($data['title']) ? trim($data['title']) : 'Official Commercial Proposal';
        $items = isset($data['items']) && is_array($data['items']) ? $data['items'] : [];
        $subtotal = isset($data['subtotal']) ? floatval($data['subtotal']) : 0.00;
        $discount = isset($data['discount']) ? floatval($data['discount']) : 0.00;
        $tax = isset($data['tax']) ? floatval($data['tax']) : 0.00;
        $totalAmount = isset($data['total_amount']) ? floatval($data['total_amount']) : 0.00;
        $currency = !empty($data['currency']) ? trim($data['currency']) : '₹';
        $terms = !empty($data['terms']) ? trim($data['terms']) : 'Payment due within 15 days of invoice. Deliverables commence upon signing.';

        if (!$leadId || empty($items)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Valid lead_id and at least one proposal item are required."]);
            exit();
        }

        try {
            // Verify lead belongs to tenant
            $chkLead = $pdo->prepare("SELECT name, agent FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
            $chkLead->execute([$leadId, $tenant_id]);
            $lead = $chkLead->fetch(PDO::FETCH_ASSOC);

            if (!$lead) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Linked lead not found."]);
                exit();
            }

            // Generate Proposal Number: e.g. PROP-2026-0042
            $countStmt = $pdo->prepare("SELECT COUNT(*) FROM lead_proposals WHERE tenant_id = ?");
            $countStmt->execute([$tenant_id]);
            $seq = intval($countStmt->fetchColumn()) + 1;
            $proposalNumber = sprintf("PROP-%s-%04d", date('Y'), $seq);

            $stmt = $pdo->prepare("
                INSERT INTO lead_proposals (lead_id, tenant_id, proposal_number, title, items, subtotal, discount, tax, total_amount, currency, terms, status, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?)
            ");
            $stmt->execute([
                $leadId,
                $tenant_id,
                $proposalNumber,
                $title,
                json_encode($items),
                $subtotal,
                $discount,
                $tax,
                $totalAmount,
                $currency,
                $terms,
                $userFullName
            ]);
            $newId = $pdo->lastInsertId();

            // Log activity to lead timeline
            $actStmt = $pdo->prepare("
                INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                VALUES (?, ?, 'Proposal Created', ?, ?)
            ");
            $actStmt->execute([
                $leadId,
                $userFullName,
                "Proposal #{$proposalNumber} ('{$title}') for {$currency}{$totalAmount} generated by {$userFullName}.",
                $tenant_id
            ]);

            $leadOwnerUid = !empty($lead['agent']) && $lead['agent'] !== 'Unassigned'
                ? intval(findUserIdByAgentName($pdo, $tenant_id, $lead['agent']) ?: 0)
                : 0;
            if ($leadOwnerUid > 0 && $leadOwnerUid !== intval($user['id'] ?? 0)) {
                emitInAppNotification(
                    $pdo,
                    $tenant_id,
                    $leadOwnerUid,
                    'stage_change',
                    "Proposal Created: {$proposalNumber}",
                    "{$userFullName} created proposal '{$title}' ({$currency}{$totalAmount}) for '{$lead['name']}'.",
                    "/feature/leads/leads?lead_id={$leadId}",
                    'proposal',
                    $newId
                );
            }
            emitNotificationToRoles(
                $pdo,
                $tenant_id,
                ['Admin', 'Manager'],
                'stage_change',
                "New Proposal: {$proposalNumber}",
                "{$userFullName} generated {$proposalNumber} ({$currency}{$totalAmount}) for '{$lead['name']}'.",
                "/feature/leads/leads?lead_id={$leadId}",
                'proposal',
                $newId,
                intval($user['id'] ?? 0)
            );

            echo json_encode([
                "success" => true,
                "message" => "Proposal created successfully",
                "id" => $newId,
                "proposal_number" => $proposalNumber
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to generate proposal: " . $e->getMessage()]);
        }
        break;

    case 'PUT':
        $data = json_decode(file_get_contents("php://input"), true);
        $id = isset($data['id']) ? intval($data['id']) : 0;
        $status = !empty($data['status']) ? trim($data['status']) : null;

        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Proposal ID required."]);
            exit();
        }

        try {
            $chk = $pdo->prepare("SELECT * FROM lead_proposals WHERE id = ? AND tenant_id = ?");
            $chk->execute([$id, $tenant_id]);
            $existing = $chk->fetch(PDO::FETCH_ASSOC);

            if (!$existing) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Proposal not found."]);
                exit();
            }

            if ($status) {
                $up = $pdo->prepare("UPDATE lead_proposals SET status = ? WHERE id = ? AND tenant_id = ?");
                $up->execute([$status, $id, $tenant_id]);

                // Log status change
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Proposal Status', ?, ?)");
                $actStmt->execute([
                    $existing['lead_id'],
                    $userFullName,
                    "Proposal #{$existing['proposal_number']} marked as {$status} by {$userFullName}.",
                    $tenant_id
                ]);

                $leadMetaStmt = $pdo->prepare("SELECT name, agent FROM leads WHERE id = ? AND tenant_id = ?");
                $leadMetaStmt->execute([$existing['lead_id'], $tenant_id]);
                $leadMeta = $leadMetaStmt->fetch(PDO::FETCH_ASSOC);
                $leadTitle = $leadMeta['name'] ?? ("Lead #" . $existing['lead_id']);
                $ownerUid = (!empty($leadMeta['agent']) && $leadMeta['agent'] !== 'Unassigned')
                    ? intval(findUserIdByAgentName($pdo, $tenant_id, $leadMeta['agent']) ?: 0)
                    : 0;
                if ($ownerUid > 0 && $ownerUid !== intval($user['id'] ?? 0)) {
                    emitInAppNotification(
                        $pdo,
                        $tenant_id,
                        $ownerUid,
                        'stage_change',
                        "Proposal {$status}: {$existing['proposal_number']}",
                        "Proposal for '{$leadTitle}' marked as {$status} by {$userFullName}.",
                        "/feature/leads/leads?lead_id={$existing['lead_id']}",
                        'proposal',
                        $id
                    );
                }
                emitNotificationToRoles(
                    $pdo,
                    $tenant_id,
                    ['Admin', 'Manager'],
                    'stage_change',
                    "Proposal {$status}: {$existing['proposal_number']}",
                    "Proposal #{$existing['proposal_number']} ('{$leadTitle}') marked {$status} by {$userFullName}.",
                    "/feature/leads/leads?lead_id={$existing['lead_id']}",
                    'proposal',
                    $id,
                    intval($user['id'] ?? 0)
                );
            }

            echo json_encode(["success" => true, "message" => "Proposal updated successfully."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    case 'DELETE':
        $id = isset($_GET['id']) ? intval($_GET['id']) : 0;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Proposal ID required."]);
            exit();
        }

        try {
            $del = $pdo->prepare("DELETE FROM lead_proposals WHERE id = ? AND tenant_id = ?");
            $del->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Proposal deleted."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}

