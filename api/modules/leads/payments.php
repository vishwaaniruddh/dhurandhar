<?php
// payments.php - Secure Payment Installments Tracking with Auth & RBAC
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

switch ($method) {
    case 'GET':
        // Retrieve payments for a specific lead
        $lead_id = isset($_GET['lead_id']) ? intval($_GET['lead_id']) : null;
        if ($lead_id === null) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing lead_id parameter"]);
            break;
        }

        try {
            // Verify lead belongs to this tenant
            $chkLead = $pdo->prepare("SELECT id, agent FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
            $chkLead->execute([$lead_id, $tenant_id]);
            $lead = $chkLead->fetch(PDO::FETCH_ASSOC);

            if (!$lead) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                break;
            }

            // SAs can only view payments for their assigned leads
            if ($isSA && $lead['agent'] !== $userFullName && $lead['agent'] !== $user['first_name'] && $lead['agent'] !== 'Unassigned') {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Access denied: Lead is assigned to another representative."]);
                break;
            }

            $stmt = $pdo->prepare("SELECT * FROM lead_payments WHERE lead_id = ? AND tenant_id = ? ORDER BY payment_date DESC, id DESC");
            $stmt->execute([$lead_id, $tenant_id]);
            $payments = $stmt->fetchAll(PDO::FETCH_ASSOC);
            echo json_encode(["success" => true, "data" => $payments]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to fetch payments: " . $e->getMessage()]);
        }
        break;

    case 'POST':
        // Add a new payment installment
        $data = json_decode(file_get_contents("php://input"), true);
        if (
            isset($data['lead_id']) && 
            isset($data['amount']) && 
            isset($data['payment_method']) && 
            isset($data['transaction_reference']) && 
            isset($data['payment_date'])
        ) {
            $lead_id = intval($data['lead_id']);
            $amount = floatval($data['amount']);
            $payment_method = trim($data['payment_method']);
            $transaction_reference = trim($data['transaction_reference']);
            $payment_date = trim($data['payment_date']);
            $remarks = isset($data['remarks']) ? trim($data['remarks']) : '';
            $agent_name = !empty($data['agent_name']) ? trim($data['agent_name']) : $userFullName;

            if ($isSA) {
                $agent_name = $userFullName;
            }

            if ($amount <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Payment amount must be greater than zero."]);
                break;
            }

            try {
                // Fetch lead details within this tenant
                $stmt = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $stmt->execute([$lead_id, $tenant_id]);
                $lead = $stmt->fetch(PDO::FETCH_ASSOC);

                if (!$lead) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                    break;
                }

                // If SA, verify lead assignment
                if ($isSA && $lead['agent'] !== $userFullName && $lead['agent'] !== $user['first_name'] && $lead['agent'] !== 'Unassigned') {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Access denied: Lead is assigned to another representative."]);
                    break;
                }

                $lead_value = floatval($lead['value']);

                // Calculate current sum of payments with tenant isolation
                $stmt = $pdo->prepare("SELECT SUM(amount) FROM lead_payments WHERE lead_id = ? AND tenant_id = ?");
                $stmt->execute([$lead_id, $tenant_id]);
                $current_paid = floatval($stmt->fetchColumn() ?: 0);

                $outstanding = $lead_value - $current_paid;

                // Let's add a small decimal tolerance for comparison
                if ($amount > ($outstanding + 0.01)) {
                    http_response_code(400);
                    echo json_encode([
                        "success" => false, 
                        "error" => "Payment amount (" . number_format($amount, 2) . ") exceeds outstanding balance (" . number_format($outstanding, 2) . ")."
                    ]);
                    break;
                }

                // Insert payment record
                $stmt = $pdo->prepare("INSERT INTO lead_payments (lead_id, amount, payment_method, transaction_reference, payment_date, remarks, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([
                    $lead_id,
                    $amount,
                    $payment_method,
                    $transaction_reference,
                    $payment_date,
                    $remarks ?: null,
                    $tenant_id
                ]);
                $payment_id = $pdo->lastInsertId();

                // Recalculate total payments with tenant isolation
                $stmt = $pdo->prepare("SELECT SUM(amount) FROM lead_payments WHERE lead_id = ? AND tenant_id = ?");
                $stmt->execute([$lead_id, $tenant_id]);
                $total_paid = floatval($stmt->fetchColumn() ?: 0);

                // Auto determine payment status
                if ($total_paid >= $lead_value) {
                    $payment_status = 'Fully Paid';
                } elseif ($total_paid > 0) {
                    $payment_status = 'Partially Paid';
                } else {
                    $payment_status = 'Unpaid';
                }

                // Update leads table with aggregate payment details
                $stmt = $pdo->prepare("UPDATE leads SET received_payment = ?, payment_status = ?, payment_method = ?, transaction_reference = ?, payment_date = ?, finalization_remarks = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([
                    $total_paid,
                    $payment_status,
                    $payment_method,
                    $transaction_reference,
                    $payment_date,
                    $remarks ?: null,
                    $lead_id,
                    $tenant_id
                ]);

                // Log an activity for this payment installment
                $currency_symbol = isset($data['currency_symbol']) ? $data['currency_symbol'] : ($user['currency_symbol'] ?? '₹');
                $activity_details = "Recorded installment of " . $currency_symbol . number_format($amount, 2) . " via " . $payment_method . " (Ref: " . $transaction_reference . "). Total collected: " . $currency_symbol . number_format($total_paid, 2) . " / " . $currency_symbol . number_format($lead_value, 2) . ". Outstanding balance: " . $currency_symbol . number_format(max(0, $lead_value - $total_paid), 2) . ".";
                if ($remarks) {
                    $activity_details .= " Remarks: " . $remarks;
                }

                $stmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
                $stmt->execute([
                    $lead_id,
                    $agent_name,
                    $activity_details,
                    $tenant_id
                ]);

                // In-App & Push Notification: Notify assigned agent + Admin/Manager on payment received
                $agentUid = 0;
                if (!empty($lead['agent']) && $lead['agent'] !== 'Unassigned') {
                    $agentUid = intval(findUserIdByAgentName($pdo, $tenant_id, $lead['agent']) ?: 0);
                    if ($agentUid > 0) {
                        emitInAppNotification(
                            $pdo,
                            $tenant_id,
                            $agentUid,
                            'payment_received',
                            'Payment Recorded: ' . $lead['name'],
                            "Installment of {$currency_symbol}" . number_format($amount, 2) . " received for '{$lead['name']}' ({$payment_status}).",
                            "/feature/leads/leads?lead_id={$lead_id}",
                            'payment',
                            $payment_id
                        );
                    }
                }
                emitNotificationToRoles(
                    $pdo,
                    $tenant_id,
                    ['Admin', 'Manager'],
                    'payment_received',
                    'Payment Collected: ' . $lead['name'],
                    "{$userFullName} recorded {$currency_symbol}" . number_format($amount, 2) . " for '{$lead['name']}' ({$payment_status}).",
                    "/feature/leads/sales",
                    'payment',
                    $payment_id,
                    $agentUid > 0 ? $agentUid : intval($user['id'] ?? 0)
                );

                http_response_code(201);
                echo json_encode([
                    "success" => true, 
                    "message" => "Payment recorded successfully", 
                    "payment_id" => $payment_id,
                    "total_paid" => $total_paid,
                    "payment_status" => $payment_status
                ]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to record payment: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing required fields"]);
        }
        break;

    case 'DELETE':
        // Financial Audit Rule: Only Admin, Manager, Superadmin can delete recorded payments
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if ($id === null) {
            $json = json_decode(file_get_contents("php://input"), true);
            $id = isset($json['id']) ? intval($json['id']) : null;
        }

        if ($id === null) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing payment ID"]);
            break;
        }

        try {
            // Fetch payment to check existence and find lead_id within tenant
            $stmt = $pdo->prepare("SELECT * FROM lead_payments WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            $payment = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$payment) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Payment record not found."]);
                break;
            }

            $lead_id = intval($payment['lead_id']);
            $amount = floatval($payment['amount']);

            // Fetch lead
            $stmt = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$lead_id, $tenant_id]);
            $lead = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$lead) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Associated lead not found."]);
                break;
            }

            $lead_value = floatval($lead['value']);

            // Delete payment record
            $stmt = $pdo->prepare("DELETE FROM lead_payments WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);

            // Recalculate remaining payments with tenant isolation
            $stmt = $pdo->prepare("SELECT SUM(amount) FROM lead_payments WHERE lead_id = ? AND tenant_id = ?");
            $stmt->execute([$lead_id, $tenant_id]);
            $total_paid = floatval($stmt->fetchColumn() ?: 0);

            // Fetch the latest payment to populate active columns
            $stmt = $pdo->prepare("SELECT * FROM lead_payments WHERE lead_id = ? AND tenant_id = ? ORDER BY payment_date DESC, id DESC LIMIT 1");
            $stmt->execute([$lead_id, $tenant_id]);
            $latest_payment = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($total_paid >= $lead_value) {
                $payment_status = 'Fully Paid';
            } elseif ($total_paid > 0) {
                $payment_status = 'Partially Paid';
            } else {
                $payment_status = 'Unpaid';
            }

            // Sync leads table columns
            if ($latest_payment) {
                $stmt = $pdo->prepare("UPDATE leads SET received_payment = ?, payment_status = ?, payment_method = ?, transaction_reference = ?, payment_date = ?, finalization_remarks = ? WHERE id = ? AND tenant_id = ?");
                $stmt->execute([
                    $total_paid,
                    $payment_status,
                    $latest_payment['payment_method'],
                    $latest_payment['transaction_reference'],
                    $latest_payment['payment_date'],
                    $latest_payment['remarks'] ?: null,
                    $lead_id,
                    $tenant_id
                ]);
            } else {
                $stmt = $pdo->prepare("UPDATE leads SET received_payment = 0.00, payment_status = 'Unpaid', payment_method = NULL, transaction_reference = NULL, payment_date = NULL, finalization_remarks = NULL WHERE id = ? AND tenant_id = ?");
                $stmt->execute([$lead_id, $tenant_id]);
            }

            // Log an activity for deletion
            $agent_name = $userFullName;
            $activity_details = "Deleted payment installment of amount " . number_format($amount, 2) . ". New total paid: " . number_format($total_paid, 2) . " / " . number_format($lead_value, 2) . ".";

            $stmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
            $stmt->execute([
                $lead_id,
                $agent_name,
                $activity_details,
                $tenant_id
            ]);

            echo json_encode([
                "success" => true, 
                "message" => "Payment deleted successfully", 
                "total_paid" => $total_paid,
                "payment_status" => $payment_status
            ]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to delete payment: " . $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
