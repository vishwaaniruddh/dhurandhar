<?php
// timeline_helper.php - Reusable engine to assemble unified chronological activity stream for any lead

if (!function_exists('fetchUnifiedLeadTimeline')) {
    function fetchUnifiedLeadTimeline($pdo, $tenant_id, $lead_id) {
        $lead_id = intval($lead_id);
        $tenant_id = intval($tenant_id);
        if (!$lead_id) return [];

        $feed = [];

        // 1. Fetch Lead Activities (Notes, Calls, Meetings, Stage Changes, Status Transitions)
        try {
            $stmt = $pdo->prepare("SELECT * FROM lead_activities WHERE lead_id = ? AND tenant_id = ? ORDER BY logged_at DESC");
            $stmt->execute([$lead_id, $tenant_id]);
            $activities = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($activities as $act) {
                $type = $act['activity_type'];
                $details = $act['details'] ?? '';
                $cat = 'note';
                $tLower = strtolower($type);

                if ($tLower === 'stage change' || strpos(strtolower($details), 'moved stage from') !== false) {
                    $cat = 'stage_change';
                } elseif ($tLower === 'visit' || $tLower === 'field visit') {
                    $cat = 'visit';
                } elseif ($tLower === 'call') {
                    $cat = 'call';
                } elseif ($tLower === 'meeting') {
                    $cat = 'meeting';
                } elseif ($tLower === 'email') {
                    $cat = 'email';
                }

                // If this is an auto-logged payment summary, skip generic note in favor of the rich payment record below
                if (strpos($details, 'Recorded installment of') !== false) {
                    continue;
                }

                $feed[] = [
                    'id' => 'act_' . $act['id'],
                    'raw_id' => intval($act['id']),
                    'category' => $cat,
                    'type' => $type,
                    'title' => $type,
                    'details' => $details,
                    'actor' => $act['agent_name'] ?: 'System',
                    'timestamp' => $act['logged_at'],
                    'metadata' => [
                        'latitude' => isset($act['latitude']) && $act['latitude'] !== null ? floatval($act['latitude']) : null,
                        'longitude' => isset($act['longitude']) && $act['longitude'] !== null ? floatval($act['longitude']) : null,
                        'location_address' => $act['location_address'] ?? null,
                        'outcome' => $act['outcome'] ?? null,
                        'next_followup_date' => $act['next_followup_date'] ?? null,
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline activities error: " . $e->getMessage());
        }

        // 2. Fetch Lead Payments (Installments & Transactions)
        try {
            $payStmt = $pdo->prepare("SELECT * FROM lead_payments WHERE lead_id = ? AND tenant_id = ? ORDER BY payment_date DESC, id DESC");
            $payStmt->execute([$lead_id, $tenant_id]);
            $payments = $payStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($payments as $pay) {
                $payDate = !empty($pay['created_at']) ? $pay['created_at'] : ($pay['payment_date'] . ' 12:00:00');
                $feed[] = [
                    'id' => 'pay_' . $pay['id'],
                    'raw_id' => intval($pay['id']),
                    'category' => 'payment',
                    'type' => 'Payment Received',
                    'title' => 'Payment Received (' . $pay['payment_method'] . ')',
                    'details' => "Installment received via " . $pay['payment_method'] . " (Ref: " . $pay['transaction_reference'] . ")" . (!empty($pay['remarks']) ? " • Remarks: " . $pay['remarks'] : ""),
                    'actor' => 'Finance',
                    'timestamp' => $payDate,
                    'metadata' => [
                        'amount' => floatval($pay['amount']),
                        'payment_method' => $pay['payment_method'],
                        'transaction_reference' => $pay['transaction_reference'],
                        'payment_date' => $pay['payment_date'],
                        'remarks' => $pay['remarks']
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline payments error: " . $e->getMessage());
        }

        // 3. Fetch Lead Email Tracking Logs
        try {
            $emlStmt = $pdo->prepare("SELECT * FROM lead_email_tracking WHERE lead_id = ? AND tenant_id = ? ORDER BY sent_at DESC");
            $emlStmt->execute([$lead_id, $tenant_id]);
            $emails = $emlStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($emails as $eml) {
                $openedText = !empty($eml['opened_at']) 
                    ? "Opened " . intval($eml['open_count']) . " time(s), last viewed on " . date('M j, Y g:i A', strtotime($eml['opened_at']))
                    : "Delivered • Awaiting first open by recipient";

                $feed[] = [
                    'id' => 'eml_' . $eml['id'],
                    'raw_id' => intval($eml['id']),
                    'category' => 'email',
                    'type' => 'Email Sent',
                    'title' => !empty($eml['subject']) ? $eml['subject'] : 'Email Sent to Lead',
                    'details' => "Recipient: " . $eml['recipient_email'] . " • " . $openedText,
                    'actor' => $eml['recipient_email'],
                    'timestamp' => $eml['sent_at'],
                    'metadata' => [
                        'subject' => $eml['subject'],
                        'recipient' => $eml['recipient_email'],
                        'opened_at' => $eml['opened_at'],
                        'open_count' => intval($eml['open_count'])
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline emails error: " . $e->getMessage());
        }

        // 4. Fetch Lead Proposals
        try {
            $propStmt = $pdo->prepare("SELECT * FROM lead_proposals WHERE lead_id = ? AND tenant_id = ? ORDER BY created_at DESC");
            $propStmt->execute([$lead_id, $tenant_id]);
            $proposals = $propStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($proposals as $prop) {
                $cur = $prop['currency'] ?? '₹';
                $feed[] = [
                    'id' => 'prop_' . $prop['id'],
                    'raw_id' => intval($prop['id']),
                    'category' => 'proposal',
                    'type' => 'Proposal Generated',
                    'title' => !empty($prop['title']) ? $prop['title'] : ('Proposal #' . $prop['proposal_number']),
                    'details' => "Quote #" . $prop['proposal_number'] . " for " . $cur . number_format($prop['total_amount'], 2) . " (Status: " . $prop['status'] . ")",
                    'actor' => $prop['created_by'] ?: 'Sales',
                    'timestamp' => $prop['created_at'],
                    'metadata' => [
                        'proposal_number' => $prop['proposal_number'],
                        'total_amount' => floatval($prop['total_amount']),
                        'currency' => $cur,
                        'status' => $prop['status']
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline proposals error: " . $e->getMessage());
        }

        // 5. Fetch Lead Tasks
        try {
            $taskStmt = $pdo->prepare("SELECT * FROM tasks WHERE lead_id = ? AND tenant_id = ? ORDER BY created_at DESC");
            $taskStmt->execute([$lead_id, $tenant_id]);
            $tasks = $taskStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($tasks as $tsk) {
                $feed[] = [
                    'id' => 'tsk_' . $tsk['id'],
                    'raw_id' => intval($tsk['id']),
                    'category' => 'task',
                    'type' => 'Task',
                    'title' => 'Follow-up Task: ' . $tsk['title'],
                    'details' => "Action assigned to " . $tsk['agent_name'] . " • Due: " . date('M j, Y', strtotime($tsk['due_date'])) . " (Status: " . $tsk['status'] . ")",
                    'actor' => $tsk['agent_name'],
                    'timestamp' => $tsk['created_at'],
                    'metadata' => [
                        'due_date' => $tsk['due_date'],
                        'status' => $tsk['status']
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline tasks error: " . $e->getMessage());
        }

        // 6. Fetch Lead Attachments
        try {
            $attStmt = $pdo->prepare("SELECT * FROM lead_attachments WHERE lead_id = ? AND tenant_id = ? ORDER BY created_at DESC");
            $attStmt->execute([$lead_id, $tenant_id]);
            $attachments = $attStmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($attachments as $att) {
                $feed[] = [
                    'id' => 'att_' . $att['id'],
                    'raw_id' => intval($att['id']),
                    'category' => 'attachment',
                    'type' => 'File Uploaded',
                    'title' => 'Attached: ' . $att['file_name'],
                    'details' => "Document (" . round($att['file_size'] / 1024, 1) . " KB) uploaded by " . $att['uploaded_by'],
                    'actor' => $att['uploaded_by'],
                    'timestamp' => $att['created_at'],
                    'metadata' => [
                        'file_name' => $att['file_name'],
                        'file_size' => $att['file_size'],
                        'file_type' => $att['file_type']
                    ]
                ];
            }
        } catch (Exception $e) {
            error_log("fetchUnifiedLeadTimeline attachments error: " . $e->getMessage());
        }

        // 7. Sort all items chronologically (latest first)
        usort($feed, function($a, $b) {
            $tA = strtotime($a['timestamp']);
            $tB = strtotime($b['timestamp']);
            if ($tA == $tB) return 0;
            return ($tA > $tB) ? -1 : 1;
        });

        return $feed;
    }
}

