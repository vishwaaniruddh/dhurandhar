<?php
// approval_helper.php - Core helper for Deal Approval Workflows & Governance
require_once __DIR__ . '/notification_helper.php';

if (!function_exists('checkLeadApprovalTriggers')) {
    /**
     * Checks if lead values (deal value, discount, credit terms) trigger approval governance rules.
     */
    function checkLeadApprovalTriggers($pdo, $tenant_id, $leadData) {
        $tenant_id = intval($tenant_id);
        $dealValue = floatval($leadData['value'] ?? 0);
        $discount = floatval($leadData['discount_percent'] ?? 0);
        $creditTerms = trim($leadData['credit_terms'] ?? 'Standard (Net 30)');

        $stmt = $pdo->prepare("SELECT * FROM approval_rules WHERE tenant_id = ? AND is_active = 1");
        $stmt->execute([$tenant_id]);
        $rules = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $matchingRules = [];
        $reasons = [];

        foreach ($rules as $rule) {
            $type = $rule['trigger_type'];
            $threshold = floatval($rule['threshold_value'] ?? 0);

            if ($type === 'deal_value' && $threshold > 0 && $dealValue > $threshold) {
                $matchingRules[] = $rule;
                $reasons[] = "Deal value (" . number_format($dealValue, 2) . ") exceeds threshold of " . number_format($threshold, 2);
            } elseif ($type === 'discount_percent' && $threshold > 0 && $discount > $threshold) {
                $matchingRules[] = $rule;
                $reasons[] = "Discount ({$discount}%) exceeds maximum permitted discount of {$threshold}%";
            } elseif ($type === 'credit_terms') {
                if ($creditTerms !== 'Standard (Net 30)' && !empty($creditTerms)) {
                    if (stripos($creditTerms, 'Net 60') !== false || stripos($creditTerms, 'Net 90') !== false || stripos($creditTerms, 'Custom') !== false) {
                        $matchingRules[] = $rule;
                        $reasons[] = "Extended credit terms '{$creditTerms}' requires finance approval";
                    }
                }
            }
        }

        return [
            'requires_approval' => count($matchingRules) > 0,
            'rules' => $matchingRules,
            'reasons' => $reasons,
            'summary' => implode('; ', $reasons)
        ];
    }
}

if (!function_exists('submitApprovalRequest')) {
    /**
     * Submits an approval request, notifies managers, and sets lead approval_status to 'Pending'.
     */
    function submitApprovalRequest($pdo, $tenant_id, $leadId, $requestedBy, $requestedById, $dealValue, $discountPercent, $creditTerms, $reason = '', $ruleId = null) {
        $tenant_id = intval($tenant_id);
        $leadId = intval($leadId);

        // Fetch lead name
        $lstmt = $pdo->prepare("SELECT name FROM leads WHERE id = ? AND tenant_id = ?");
        $lstmt->execute([$leadId, $tenant_id]);
        $leadName = $lstmt->fetchColumn() ?: "Lead #{$leadId}";

        // Cancel previous pending requests for this lead
        $cancelStmt = $pdo->prepare("UPDATE approval_requests SET status = 'Cancelled' WHERE lead_id = ? AND tenant_id = ? AND status = 'Pending'");
        $cancelStmt->execute([$leadId, $tenant_id]);

        // Insert new request
        $ins = $pdo->prepare("
            INSERT INTO approval_requests (
                tenant_id, lead_id, rule_id, request_type, requested_by, requested_by_id, 
                deal_value, discount_percent, credit_terms, reason, status, created_at
            ) VALUES (?, ?, ?, 'deal_governance', ?, ?, ?, ?, ?, ?, 'Pending', NOW())
        ");
        $ins->execute([
            $tenant_id,
            $leadId,
            $ruleId ? intval($ruleId) : null,
            $requestedBy ?: 'Sales Agent',
            $requestedById ? intval($requestedById) : null,
            floatval($dealValue),
            floatval($discountPercent),
            $creditTerms ?: 'Standard (Net 30)',
            $reason ?: 'Governance approval trigger'
        ]);
        $requestId = $pdo->lastInsertId();

        // Update lead status
        $upLead = $pdo->prepare("UPDATE leads SET approval_status = 'Pending' WHERE id = ? AND tenant_id = ?");
        $upLead->execute([$leadId, $tenant_id]);

        // Audit activity log
        try {
            $act = $pdo->prepare("
                INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                VALUES (?, ?, 'Note', ?, ?)
            ");
            $act->execute([
                $leadId,
                $requestedBy ?: 'Sales Rep',
                "Approval requested for deal [{$leadName}]. Reason: {$reason}",
                $tenant_id
            ]);
        } catch (Exception $e) {}

        // Notify Managers and Admins for this tenant
        try {
            $mgrStmt = $pdo->prepare("
                SELECT id FROM users 
                WHERE (tenant_id = ? OR tenant_id IS NULL) 
                  AND role IN ('Manager', 'Admin', 'Superadmin')
            ");
            $mgrStmt->execute([$tenant_id]);
            $mgrIds = $mgrStmt->fetchAll(PDO::FETCH_COLUMN);

            foreach ($mgrIds as $mId) {
                emitInAppNotification(
                    $pdo,
                    $tenant_id,
                    $mId,
                    'approval_required',
                    "Deal Approval Required: {$leadName}",
                    "{$requestedBy} requested approval for '{$leadName}' (Value: " . number_format($dealValue, 2) . ", Discount: {$discountPercent}%).",
                    "/feature/leads/approvals?request_id={$requestId}",
                    'lead',
                    $leadId
                );
            }
        } catch (Exception $e) {}

        return $requestId;
    }
}

if (!function_exists('reviewApprovalRequest')) {
    /**
     * Reviews (Approve or Reject) an approval request.
     */
    function reviewApprovalRequest($pdo, $tenant_id, $requestId, $action, $approverName, $approverId = null, $notes = '') {
        $tenant_id = intval($tenant_id);
        $requestId = intval($requestId);

        $stmt = $pdo->prepare("SELECT * FROM approval_requests WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$requestId, $tenant_id]);
        $req = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$req) {
            return ['success' => false, 'error' => 'Approval request not found.'];
        }

        if ($req['status'] !== 'Pending') {
            return ['success' => false, 'error' => "This request has already been {$req['status']}."];
        }

        $newStatus = ($action === 'approve') ? 'Approved' : 'Rejected';

        // Update approval request
        $up = $pdo->prepare("
            UPDATE approval_requests 
            SET status = ?, approver_name = ?, approver_id = ?, approver_notes = ?, reviewed_at = NOW() 
            WHERE id = ? AND tenant_id = ?
        ");
        $up->execute([$newStatus, $approverName, $approverId ? intval($approverId) : null, $notes, $requestId, $tenant_id]);

        // Update lead approval_status
        $leadId = intval($req['lead_id']);
        $leadUp = $pdo->prepare("UPDATE leads SET approval_status = ? WHERE id = ? AND tenant_id = ?");
        $leadUp->execute([$newStatus, $leadId, $tenant_id]);

        // Fetch lead name
        $lstmt = $pdo->prepare("SELECT name, agent FROM leads WHERE id = ? AND tenant_id = ?");
        $lstmt->execute([$leadId, $tenant_id]);
        $leadData = $lstmt->fetch(PDO::FETCH_ASSOC);
        $leadName = $leadData['name'] ?? "Lead #{$leadId}";

        // Audit activity log
        try {
            $act = $pdo->prepare("
                INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                VALUES (?, ?, 'Note', ?, ?)
            ");
            $actDetails = "Deal approval {$newStatus} by {$approverName}." . ($notes ? " Notes: {$notes}" : '');
            $act->execute([$leadId, $approverName, $actDetails, $tenant_id]);
        } catch (Exception $e) {}

        // Notify requesting agent
        try {
            $targetUserId = $req['requested_by_id'] ?: findUserIdByAgentName($pdo, $tenant_id, $leadData['agent'] ?? $req['requested_by']);
            if ($targetUserId) {
                emitInAppNotification(
                    $pdo,
                    $tenant_id,
                    $targetUserId,
                    'approval_decision',
                    "Deal {$newStatus}: {$leadName}",
                    "Your approval request for '{$leadName}' was {$newStatus} by {$approverName}." . ($notes ? " Notes: {$notes}" : ''),
                    "/feature/leads/leads?lead_id={$leadId}",
                    'lead',
                    $leadId
                );
            }
        } catch (Exception $e) {}

        return [
            'success' => true,
            'status' => $newStatus,
            'lead_id' => $leadId,
            'approver' => $approverName
        ];
    }
}

if (!function_exists('validateDealClosureApproval')) {
    /**
     * Checks if moving a lead to 'Closed' (Won) is blocked by pending approval governance.
     */
    function validateDealClosureApproval($pdo, $tenant_id, $leadId, $targetStage) {
        $norm = function_exists('normalizeLeadStage') ? normalizeLeadStage($targetStage) : $targetStage;
        if ($norm !== 'Closed') {
            return ['allowed' => true];
        }

        $stmt = $pdo->prepare("SELECT id, name, value, discount_percent, credit_terms, approval_status FROM leads WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$leadId, $tenant_id]);
        $lead = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$lead) return ['allowed' => true];

        // If explicitly pending approval, block closure
        if ($lead['approval_status'] === 'Pending') {
            return [
                'allowed' => false,
                'code' => 422,
                'error' => "Cannot close deal '{$lead['name']}': Manager approval request is currently PENDING. A Sales Manager or Admin must review and approve this deal first."
            ];
        }

        // If rejected, block closure
        if ($lead['approval_status'] === 'Rejected') {
            return [
                'allowed' => false,
                'code' => 422,
                'error' => "Cannot close deal '{$lead['name']}': Deal approval was REJECTED by management. Please revise deal terms or discount."
            ];
        }

        // If not already approved, check if current values exceed triggers
        if ($lead['approval_status'] !== 'Approved') {
            $triggers = checkLeadApprovalTriggers($pdo, $tenant_id, $lead);
            if ($triggers['requires_approval']) {
                return [
                    'allowed' => false,
                    'code' => 422,
                    'error' => "Cannot close deal '{$lead['name']}': This deal requires managerial approval ({$triggers['summary']}). Please submit an approval request before converting to Won."
                ];
            }
        }

        return ['allowed' => true];
    }
}

