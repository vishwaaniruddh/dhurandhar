<?php
// approvals.php - API module for Deal Approvals, Rules Governance & Review Flow
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/approval_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';
$tenant_id = intval($_GET['tenant_id'] ?? 1);

// Optional authentication resolution
$currentUser = null;
if (function_exists('getAuthenticatedUser')) {
    $currentUser = getAuthenticatedUser($pdo);
    if ($currentUser && isset($currentUser['tenant_id'])) {
        $tenant_id = intval($currentUser['tenant_id']);
    }
}

$userRole = $currentUser['role'] ?? 'Manager';
$userName = ($currentUser) ? trim(($currentUser['first_name'] ?? '') . ' ' . ($currentUser['last_name'] ?? '')) : 'Admin User';
if (empty($userName)) $userName = 'Admin User';
$userId = $currentUser['id'] ?? 1;

try {
    // -------------------------------------------------------------
    // ROUTE: Approval Governance Rules Management (?action=rules)
    // -------------------------------------------------------------
    if ($action === 'rules') {
        if ($method === 'GET') {
            $stmt = $pdo->prepare("SELECT * FROM approval_rules WHERE tenant_id = ? ORDER BY id ASC");
            $stmt->execute([$tenant_id]);
            $rules = $stmt->fetchAll(PDO::FETCH_ASSOC);

            echo json_encode(['success' => true, 'data' => $rules]);
            exit;
        }

        if ($method === 'POST') {
            $input = json_decode(file_get_contents('php://input'), true) ?? $_POST;
            $ruleId = isset($input['id']) ? intval($input['id']) : null;
            $name = trim($input['name'] ?? '');
            $triggerType = trim($input['trigger_type'] ?? 'deal_value');
            $threshold = isset($input['threshold_value']) ? floatval($input['threshold_value']) : 0;
            $role = trim($input['required_role'] ?? 'Manager');
            $description = trim($input['description'] ?? '');
            $isActive = isset($input['is_active']) ? intval($input['is_active']) : 1;

            if (empty($name)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Rule name is required.']);
                exit;
            }

            if ($ruleId) {
                $up = $pdo->prepare("
                    UPDATE approval_rules 
                    SET name = ?, trigger_type = ?, threshold_value = ?, required_role = ?, description = ?, is_active = ?
                    WHERE id = ? AND tenant_id = ?
                ");
                $up->execute([$name, $triggerType, $threshold, $role, $description, $isActive, $ruleId, $tenant_id]);
            } else {
                $ins = $pdo->prepare("
                    INSERT INTO approval_rules (tenant_id, name, trigger_type, threshold_value, required_role, description, is_active)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                ");
                $ins->execute([$tenant_id, $name, $triggerType, $threshold, $role, $description, $isActive]);
                $ruleId = $pdo->lastInsertId();
            }

            echo json_encode(['success' => true, 'message' => 'Rule saved successfully.', 'rule_id' => $ruleId]);
            exit;
        }

        if ($method === 'DELETE') {
            $ruleId = intval($_GET['id'] ?? 0);
            if ($ruleId) {
                $del = $pdo->prepare("DELETE FROM approval_rules WHERE id = ? AND tenant_id = ?");
                $del->execute([$ruleId, $tenant_id]);
                echo json_encode(['success' => true, 'message' => 'Rule deleted.']);
            } else {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Invalid rule id.']);
            }
            exit;
        }
    }

    // -------------------------------------------------------------
    // ROUTE: Check Trigger Status for a Lead (?action=check)
    // -------------------------------------------------------------
    if ($action === 'check') {
        $leadId = intval($_GET['lead_id'] ?? 0);
        if (!$leadId) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'lead_id is required.']);
            exit;
        }

        $stmt = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$leadId, $tenant_id]);
        $lead = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$lead) {
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'Lead not found.']);
            exit;
        }

        $check = checkLeadApprovalTriggers($pdo, $tenant_id, $lead);
        echo json_encode(['success' => true, 'data' => $check, 'current_approval_status' => $lead['approval_status'] ?? 'None']);
        exit;
    }

    // -------------------------------------------------------------
    // ROUTE: Review Request (Approve or Reject) (?action=review)
    // -------------------------------------------------------------
    if ($action === 'review' || $action === 'approve' || $action === 'reject') {
        if ($method !== 'POST') {
            http_response_code(405);
            echo json_encode(['success' => false, 'error' => 'Method not allowed. Use POST.']);
            exit;
        }

        $input = json_decode(file_get_contents('php://input'), true) ?? $_POST;
        $requestId = intval($input['request_id'] ?? $_GET['request_id'] ?? 0);
        $decision = ($action === 'reject' || ($input['decision'] ?? '') === 'reject') ? 'reject' : 'approve';
        $notes = trim($input['notes'] ?? $input['approver_notes'] ?? '');

        if (!$requestId) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'request_id is required.']);
            exit;
        }

        // Permission check: Staff & Sales associates cannot approve deals
        if (isRestrictedStaffRole($userRole)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Permission denied: Only Managers and Administrators can review deal approval requests.']);
            exit;
        }

        $reviewResult = reviewApprovalRequest($pdo, $tenant_id, $requestId, $decision, $userName, $userId, $notes);

        if (!$reviewResult['success']) {
            http_response_code(400);
            echo json_encode($reviewResult);
            exit;
        }

        echo json_encode([
            'success' => true,
            'message' => "Approval request has been {$reviewResult['status']}.",
            'data' => $reviewResult
        ]);
        exit;
    }

    // -------------------------------------------------------------
    // ROUTE: Submit / Request Approval (POST /api/approvals)
    // -------------------------------------------------------------
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true) ?? $_POST;
        $leadId = intval($input['lead_id'] ?? 0);
        $dealValue = isset($input['deal_value']) ? floatval($input['deal_value']) : null;
        $discount = isset($input['discount_percent']) ? floatval($input['discount_percent']) : 0;
        $creditTerms = trim($input['credit_terms'] ?? 'Standard (Net 30)');
        $reason = trim($input['reason'] ?? '');
        $ruleId = isset($input['rule_id']) ? intval($input['rule_id']) : null;

        if (!$leadId) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'lead_id is required.']);
            exit;
        }

        // Fetch lead record if values not supplied
        $lstmt = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ?");
        $lstmt->execute([$leadId, $tenant_id]);
        $lead = $lstmt->fetch(PDO::FETCH_ASSOC);

        if (!$lead) {
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'Lead not found.']);
            exit;
        }

        if ($dealValue === null) $dealValue = floatval($lead['value'] ?? 0);
        if ($discount === 0 && isset($lead['discount_percent'])) $discount = floatval($lead['discount_percent']);
        if ($creditTerms === 'Standard (Net 30)' && !empty($lead['credit_terms'])) $creditTerms = $lead['credit_terms'];

        if (empty($reason)) {
            $triggerCheck = checkLeadApprovalTriggers($pdo, $tenant_id, [
                'value' => $dealValue,
                'discount_percent' => $discount,
                'credit_terms' => $creditTerms
            ]);
            $reason = $triggerCheck['summary'] ?: 'Standard managerial sign-off requested.';
        }

        $requestId = submitApprovalRequest(
            $pdo,
            $tenant_id,
            $leadId,
            $userName,
            $userId,
            $dealValue,
            $discount,
            $creditTerms,
            $reason,
            $ruleId
        );

        echo json_encode([
            'success' => true,
            'message' => 'Approval request submitted successfully. Managers have been notified.',
            'request_id' => $requestId,
            'status' => 'Pending'
        ]);
        exit;
    }

    // -------------------------------------------------------------
    // ROUTE: List Approvals & KPI Dashboard (GET /api/approvals)
    // -------------------------------------------------------------
    if ($method === 'GET') {
        $statusFilter = trim($_GET['status'] ?? '');
        $leadFilter = intval($_GET['lead_id'] ?? 0);
        $scope = trim($_GET['scope'] ?? ''); // 'my_requests', 'pending_review'

        $where = ["ar.tenant_id = ?"];
        $params = [$tenant_id];

        if (!empty($statusFilter) && $statusFilter !== 'All') {
            $where[] = "ar.status = ?";
            $params[] = $statusFilter;
        }

        if ($leadFilter > 0) {
            $where[] = "ar.lead_id = ?";
            $params[] = $leadFilter;
        }

        if ($scope === 'my_requests') {
            $where[] = "(ar.requested_by_id = ? OR ar.requested_by = ?)";
            $params[] = $userId;
            $params[] = $userName;
        }

        $whereClause = implode(" AND ", $where);

        $sql = "
            SELECT 
                ar.*,
                l.name as lead_name,
                l.email as lead_email,
                l.contact_number as lead_phone,
                l.agent as lead_agent,
                l.status as lead_status,
                l.source as lead_source,
                rl.name as rule_name
            FROM approval_requests ar
            JOIN leads l ON ar.lead_id = l.id
            LEFT JOIN approval_rules rl ON ar.rule_id = rl.id
            WHERE {$whereClause}
            ORDER BY ar.created_at DESC
        ";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $requests = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Calculate KPI Counts
        $kpiStmt = $pdo->prepare("
            SELECT 
                COUNT(*) as total_requests,
                SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending_count,
                SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) as approved_count,
                SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) as rejected_count,
                SUM(CASE WHEN status = 'Pending' THEN COALESCE(deal_value, 0) ELSE 0 END) as pending_value
            FROM approval_requests
            WHERE tenant_id = ?
        ");
        $kpiStmt->execute([$tenant_id]);
        $kpi = $kpiStmt->fetch(PDO::FETCH_ASSOC);

        echo json_encode([
            'success' => true,
            'data' => $requests,
            'kpis' => [
                'total_requests' => intval($kpi['total_requests'] ?? 0),
                'pending_count' => intval($kpi['pending_count'] ?? 0),
                'approved_count' => intval($kpi['approved_count'] ?? 0),
                'rejected_count' => intval($kpi['rejected_count'] ?? 0),
                'pending_value' => floatval($kpi['pending_value'] ?? 0)
            ]
        ]);
        exit;
    }

    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Approval system error: ' . $e->getMessage()]);
}

