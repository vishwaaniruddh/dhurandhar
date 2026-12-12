<?php
// workflow_engine.php - Core Automated Workflow Evaluation & Execution Engine
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/mailer.php';

/**
 * Phase 2 — Assignment Rules (Round-Robin or Capacity-based auto assignment)
 *
 * @param int $leadId
 * @param int $tenantId
 * @param PDO $pdo
 * @param string $triggeredBy
 * @return string|false Assigned agent name or false
 */
function runLeadAutoAssignment($leadId, $tenantId, $pdo, $triggeredBy = 'System Workflow') {
    try {
        // Check for active assignment rule workflow
        $wfStmt = $pdo->prepare("SELECT * FROM lead_workflows WHERE tenant_id = ? AND workflow_type = 'assignment_rule' AND is_active = 1 LIMIT 1");
        $wfStmt->execute([$tenantId]);
        $wf = $wfStmt->fetch(PDO::FETCH_ASSOC);

        if (!$wf) {
            return false;
        }

        $conditions = json_decode($wf['conditions_json'] ?? '{}', true) ?: [];
        $mode = $conditions['mode'] ?? 'round_robin'; // 'round_robin' or 'capacity'

        // Fetch eligible active CRM agents in this tenant
        $agentStmt = $pdo->prepare("
            SELECT u.id, u.first_name, u.last_name, u.role 
            FROM users u
            WHERE u.tenant_id = ?
              AND COALESCE(u.is_active, 1) = 1
              AND u.role IN ('Sales Associate', 'Manager', 'Admin')
              AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
            ORDER BY u.id ASC
        ");
        $agentStmt->execute([$tenantId]);
        $agents = $agentStmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($agents)) {
            return false;
        }

        $assignedAgentName = null;

        if ($mode === 'capacity') {
            // Find agent with lowest count of active open deals (status NOT IN ('Closed-Won', 'Lost'))
            $capStmt = $pdo->prepare("
                SELECT agent, COUNT(*) as open_deals 
                FROM leads 
                WHERE tenant_id = ? AND is_deleted = 0 AND status NOT IN ('Closed-Won', 'Lost') AND agent != 'Unassigned'
                GROUP BY agent
            ");
            $capStmt->execute([$tenantId]);
            $counts = $capStmt->fetchAll(PDO::FETCH_KEY_PAIR);

            $minDeals = PHP_INT_MAX;
            foreach ($agents as $ag) {
                $fullName = trim($ag['first_name'] . ' ' . $ag['last_name']);
                $deals = isset($counts[$fullName]) ? intval($counts[$fullName]) : 0;
                if ($deals < $minDeals) {
                    $minDeals = $deals;
                    $assignedAgentName = $fullName;
                }
            }
        } else {
            // Round-robin rotation
            // Find last assigned lead's agent
            $lastLeadStmt = $pdo->prepare("
                SELECT agent 
                FROM leads 
                WHERE tenant_id = ? AND is_deleted = 0 AND agent != 'Unassigned' 
                ORDER BY id DESC LIMIT 1
            ");
            $lastLeadStmt->execute([$tenantId]);
            $lastAgent = $lastLeadStmt->fetchColumn();

            $agentNames = array_map(function($a) {
                return trim($a['first_name'] . ' ' . $a['last_name']);
            }, $agents);

            $lastIndex = array_search($lastAgent, $agentNames);
            if ($lastIndex === false || $lastIndex >= count($agentNames) - 1) {
                $assignedAgentName = $agentNames[0];
            } else {
                $assignedAgentName = $agentNames[$lastIndex + 1];
            }
        }

        if ($assignedAgentName) {
            $upStmt = $pdo->prepare("UPDATE leads SET agent = ?, delegation_status = 'Pending' WHERE id = ? AND tenant_id = ?");
            $upStmt->execute([$assignedAgentName, $leadId, $tenantId]);

            // Log activity
            $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Status Change', ?, ?)");
            $actStmt->execute([
                $leadId,
                $triggeredBy,
                "Workflow Engine: Lead automatically assigned to {$assignedAgentName} via {$wf['name']} ({$mode}).",
                $tenantId
            ]);

            // Log execution audit
            $logStmt = $pdo->prepare("INSERT INTO lead_workflow_logs (tenant_id, workflow_id, workflow_name, lead_id, action_taken, status, details) VALUES (?, ?, ?, ?, ?, 'Success', ?)");
            $logStmt->execute([
                $tenantId,
                $wf['id'],
                $wf['name'],
                $leadId,
                "Assigned lead to {$assignedAgentName}",
                "Automated rule: {$mode} assignment among " . count($agents) . " active reps."
            ]);

            // Increment execution count
            $pdo->prepare("UPDATE lead_workflows SET execution_count = execution_count + 1, last_run_at = NOW() WHERE id = ?")->execute([$wf['id']]);

            return $assignedAgentName;
        }
    } catch (\Exception $e) {
        error_log("runLeadAutoAssignment error: " . $e->getMessage());
    }
    return false;
}

/**
 * Phase 3 — Trigger-Based Automated Emails
 *
 * @param string $triggerEvent 'lead_created', 'lead_won', 'inactivity_days'
 * @param array $lead
 * @param int $tenantId
 * @param PDO $pdo
 * @return bool
 */
function dispatchWorkflowTriggerEmail($triggerEvent, $lead, $tenantId, $pdo) {
    try {
        if (empty($lead['email'])) {
            return false;
        }

        $wfStmt = $pdo->prepare("SELECT * FROM lead_workflows WHERE tenant_id = ? AND workflow_type = 'trigger_email' AND trigger_event = ? AND is_active = 1 LIMIT 1");
        $wfStmt->execute([$tenantId, $triggerEvent]);
        $wf = $wfStmt->fetch(PDO::FETCH_ASSOC);

        if (!$wf) {
            return false;
        }

        $payload = json_decode($wf['action_payload'] ?? '{}', true) ?: [];
        $subject = $payload['subject'] ?? 'Update regarding your inquiry';
        $bodyTemplate = $payload['body_template'] ?? '';

        // Token replacements
        $replacements = [
            '{{name}}' => $lead['name'] ?? 'Valued Prospect',
            '{{email}}' => $lead['email'] ?? '',
            '{{agent}}' => $lead['agent'] ?? 'Sales Representative',
            '{{value}}' => number_format(floatval($lead['value'] ?? 0), 2),
            '{{days}}' => strval($lead['days_inactive'] ?? 3)
        ];

        $subject = str_replace(array_keys($replacements), array_values($replacements), $subject);
        $body = str_replace(array_keys($replacements), array_values($replacements), $bodyTemplate);

        // Attempt SMTP dispatch
        $sentSuccessfully = false;
        $errorMsg = null;
        try {
            $mailer = getMailer($pdo, $tenantId);
            $mailer->addAddress($lead['email'], $lead['name'] ?? '');
            $mailer->isHTML(false);
            $mailer->Subject = $subject;
            $mailer->Body = $body;
            $mailer->send();
            $sentSuccessfully = true;
            logEmailAttempt($pdo, $lead['email'], $subject, 'Success');
        } catch (\Exception $me) {
            $errorMsg = $me->getMessage();
            logEmailAttempt($pdo, $lead['email'], $subject, 'Failed', $errorMsg);
        }

        // Log timeline activity
        $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Email', ?, ?)");
        $statusLabel = $sentSuccessfully ? 'Dispatched' : 'Queued/Attempted';
        $actStmt->execute([
            $lead['id'],
            'Workflow Engine',
            "Automated Trigger ({$triggerEvent}): {$statusLabel} email '{$subject}' to {$lead['email']}.",
            $tenantId
        ]);

        // Log workflow audit
        $logStmt = $pdo->prepare("INSERT INTO lead_workflow_logs (tenant_id, workflow_id, workflow_name, lead_id, action_taken, status, details) VALUES (?, ?, ?, ?, ?, ?, ?)");
        $logStmt->execute([
            $tenantId,
            $wf['id'],
            $wf['name'],
            $lead['id'],
            "Dispatched trigger email '{$subject}'",
            $sentSuccessfully ? 'Success' : 'Failed',
            $sentSuccessfully ? "Recipient: {$lead['email']}" : "SMTP notice: {$errorMsg}"
        ]);

        // Increment count
        $pdo->prepare("UPDATE lead_workflows SET execution_count = execution_count + 1, last_run_at = NOW() WHERE id = ?")->execute([$wf['id']]);

        return true;
    } catch (\Exception $e) {
        error_log("dispatchWorkflowTriggerEmail error: " . $e->getMessage());
    }
    return false;
}

/**
 * Phase 1 — Auto-Reminders Engine (Checks stale leads and auto-creates follow-up tasks)
 *
 * @param int $tenantId
 * @param PDO $pdo
 * @param string $fallbackAgentName
 * @return int Number of follow-up reminder tasks created
 */
function executeAutoReminderWorkflows($tenantId, $pdo, $fallbackAgentName = 'System Workflow') {
    $executedTasks = 0;
    try {
        $remStmt = $pdo->prepare("SELECT * FROM lead_workflows WHERE tenant_id = ? AND workflow_type = 'auto_reminder' AND is_active = 1");
        $remStmt->execute([$tenantId]);
        $remWorkflows = $remStmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($remWorkflows as $rw) {
            $cond = json_decode($rw['conditions_json'] ?? '{}', true) ?: [];
            $inactivityDays = intval($cond['inactivity_days'] ?? 3);
            $taskPriority = $cond['task_priority'] ?? 'High';
            $dueInDays = intval($cond['due_in_days'] ?? 1);

            // Find leads with no activity in >= X days
            $leadsStmt = $pdo->prepare("
                SELECT l.id, l.name, l.email, l.status, l.agent, l.value, l.created_at,
                       COALESCE(MAX(a.logged_at), l.created_at) as last_activity
                FROM leads l
                LEFT JOIN lead_activities a ON l.id = a.lead_id
                WHERE l.tenant_id = ? AND l.is_deleted = 0 AND l.status NOT IN ('Closed-Won', 'Lost')
                GROUP BY l.id
                HAVING DATEDIFF(NOW(), last_activity) >= ?
            ");
            $leadsStmt->execute([$tenantId, $inactivityDays]);
            $staleLeads = $leadsStmt->fetchAll(PDO::FETCH_ASSOC);

            $wfTasks = 0;
            foreach ($staleLeads as $sl) {
                $daysDiff = max($inactivityDays, floor((time() - strtotime($sl['last_activity'])) / 86400));

                // Check if an open/pending follow-up task already exists for this lead
                $chkTask = $pdo->prepare("
                    SELECT COUNT(*) FROM tasks 
                    WHERE tenant_id = ? AND lead_id = ? AND status = 'Pending' AND title LIKE 'Auto-Reminder%'
                ");
                $chkTask->execute([$tenantId, $sl['id']]);
                if ($chkTask->fetchColumn() > 0) {
                    continue;
                }

                $taskTitle = "Auto-Reminder: Follow up with {$sl['name']} (Inactive for {$daysDiff} days)";
                $targetAgent = (!empty($sl['agent']) && $sl['agent'] !== 'Unassigned') ? $sl['agent'] : $fallbackAgentName;
                $dueDate = date('Y-m-d', strtotime("+{$dueInDays} days"));

                // Insert Task
                $insTask = $pdo->prepare("
                    INSERT INTO tasks (lead_id, agent_name, title, due_date, status, tenant_id)
                    VALUES (?, ?, ?, ?, 'Pending', ?)
                ");
                $insTask->execute([
                    $sl['id'],
                    $targetAgent,
                    $taskTitle,
                    $dueDate,
                    $tenantId
                ]);

                // Log activity
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Task', ?, ?)");
                $actStmt->execute([
                    $sl['id'],
                    'Workflow Engine',
                    "Automated follow-up task created for {$targetAgent} due to {$daysDiff} days of inactivity.",
                    $tenantId
                ]);

                // Log audit
                $logStmt = $pdo->prepare("INSERT INTO lead_workflow_logs (tenant_id, workflow_id, workflow_name, lead_id, action_taken, status, details) VALUES (?, ?, ?, ?, ?, 'Success', ?)");
                $logStmt->execute([
                    $tenantId,
                    $rw['id'],
                    $rw['name'],
                    $sl['id'],
                    "Created follow-up task for {$targetAgent}",
                    "Lead inactive for {$daysDiff} days. Task due {$dueDate}."
                ]);

                $wfTasks++;
                $executedTasks++;
            }

            // Update workflow run stats
            $pdo->prepare("UPDATE lead_workflows SET execution_count = execution_count + ?, last_run_at = NOW() WHERE id = ?")
                ->execute([$wfTasks, $rw['id']]);
        }
    } catch (\Exception $e) {
        error_log("executeAutoReminderWorkflows error: " . $e->getMessage());
    }
    return $executedTasks;
}
