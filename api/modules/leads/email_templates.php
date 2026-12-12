<?php
// email_templates.php - Template Engine & Customer Email Notifications
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/mailer.php';
require_once __DIR__ . '/../../core/auth_middleware.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = isset($_GET['action']) ? $_GET['action'] : '';

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

// Default built-in template definitions
function getDefaultTemplates() {
    return [
        'lead_activity_update' => [
            'name' => 'Lead Remark / Activity Update',
            'description' => 'Sent to client when an agent logs a remark, note, or follow-up activity.',
            'subject' => 'Update regarding your inquiry with {{company_name}}',
            'body_html' => '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
  <div style="background: #0f172a; padding: 24px; color: #ffffff;">
    <h1 style="margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -0.02em;">{{company_name}}</h1>
    <p style="margin: 4px 0 0; font-size: 13px; color: #94a3b8;">Client Communication & Status Notification</p>
  </div>
  <div style="padding: 24px 28px;">
    <p style="font-size: 15px; color: #1e293b; margin: 0 0 16px;">Hello <strong>{{client_name}}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 20px;">
      Our team has logged an update regarding your inquiry <strong>{{deal_title}}</strong>.
    </p>
    <div style="background: #f8fafc; border-left: 4px solid #3b82f6; padding: 16px 20px; border-radius: 0 8px 8px 0; margin-bottom: 24px;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #3b82f6; letter-spacing: 0.05em; margin-bottom: 6px;">{{activity_type}} Update</div>
      <div style="font-size: 14px; color: #1e293b; line-height: 1.5;">{{details}}</div>
    </div>
    <p style="font-size: 13px; color: #64748b; margin: 0 0 8px;">
      Logged by: <strong>{{agent_name}}</strong> on {{date}}
    </p>
    <p style="font-size: 13px; color: #64748b; margin: 0;">
      If you have any questions or require additional details, please simply reply to this email.
    </p>
  </div>
  <div style="background: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
    &copy; {{company_name}} • Unified Operations Portal
  </div>
</div>'
        ],
        'lead_status_changed' => [
            'name' => 'Pipeline Stage Change Notification',
            'description' => 'Sent when a lead transitions across pipeline stages (e.g., Contacted, Qualified, Closed-Won).',
            'subject' => 'Status Update: Your inquiry has moved to {{new_status}}',
            'body_html' => '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
  <div style="background: #0f172a; padding: 24px; color: #ffffff;">
    <h1 style="margin: 0; font-size: 18px; font-weight: 600;">{{company_name}}</h1>
    <p style="margin: 4px 0 0; font-size: 13px; color: #94a3b8;">Sales Pipeline Milestone Notification</p>
  </div>
  <div style="padding: 24px 28px;">
    <p style="font-size: 15px; color: #1e293b; margin: 0 0 16px;">Hello <strong>{{client_name}}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 20px;">
      We are pleased to inform you that the status of your inquiry <strong>{{deal_title}}</strong> has been updated.
    </p>
    <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <table style="width: 100%; border-collapse: collapse;">
        <tr>
          <td style="width: 45%;">
            <span style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; display: block;">Previous Stage</span>
            <span style="font-size: 14px; font-weight: 600; color: #475569;">{{old_status}}</span>
          </td>
          <td style="text-align: center; font-size: 18px; color: #94a3b8;">➔</td>
          <td style="width: 45%; text-align: right;">
            <span style="font-size: 11px; text-transform: uppercase; color: #10b981; font-weight: 600; display: block;">Current Stage</span>
            <span style="font-size: 15px; font-weight: 700; color: #047857;">{{new_status}}</span>
          </td>
        </tr>
      </table>
    </div>
    <div style="background: #f8fafc; border-left: 4px solid #10b981; padding: 14px 18px; border-radius: 0 8px 8px 0; margin-bottom: 20px;">
      <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #10b981; display: block; margin-bottom: 4px;">Milestone Remarks</span>
      <span style="font-size: 13.5px; color: #1e293b; line-height: 1.5;">{{remarks}}</span>
    </div>
    <p style="font-size: 13px; color: #64748b; margin: 20px 0 8px;">
      Representative Assigned: <strong>{{agent_name}}</strong>
    </p>
    <p style="font-size: 13px; color: #64748b; margin: 0;">
      Thank you for your continued partnership with {{company_name}}.
    </p>
  </div>
  <div style="background: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
    &copy; {{company_name}} • All rights reserved.
  </div>
</div>'
        ],
        'payment_receipt' => [
            'name' => 'Official Payment Installment Receipt',
            'description' => 'Sent to client immediately when an installment or full payment is recorded.',
            'subject' => 'Payment Receipt: {{currency_symbol}}{{amount}} received for {{deal_title}}',
            'body_html' => '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
  <div style="background: #064e3b; padding: 24px; color: #ffffff;">
    <table style="width: 100%;">
      <tr>
        <td>
          <h1 style="margin: 0; font-size: 18px; font-weight: 600;">{{company_name}}</h1>
          <p style="margin: 4px 0 0; font-size: 13px; color: #a7f3d0;">Official Payment Acknowledgment & Receipt</p>
        </td>
        <td style="text-align: right;">
          <span style="background: #047857; padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 700; color: #ecfdf5;">
            {{payment_status}}
          </span>
        </td>
      </tr>
    </table>
  </div>
  <div style="padding: 24px 28px;">
    <p style="font-size: 15px; color: #1e293b; margin: 0 0 16px;">Dear <strong>{{client_name}}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 20px;">
      We have successfully received and processed your payment installment for <strong>{{deal_title}}</strong>.
    </p>
    <div style="border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
      <div style="background: #f8fafc; padding: 12px 16px; border-bottom: 1px solid #e2e8f0; font-size: 13px; font-weight: 700; color: #0f172a;">
        Transaction Summary
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Amount Received</td>
          <td style="padding: 10px 16px; text-align: right; font-weight: 700; color: #059669; font-size: 15px;">{{currency_symbol}}{{amount}}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Payment Method</td>
          <td style="padding: 10px 16px; text-align: right; font-weight: 600; color: #1e293b;">{{payment_method}}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Reference / UTR ID</td>
          <td style="padding: 10px 16px; text-align: right; font-family: monospace; font-weight: 600; color: #1e293b;">{{transaction_ref}}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Date Received</td>
          <td style="padding: 10px 16px; text-align: right; color: #1e293b;">{{payment_date}}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Total Deal Value</td>
          <td style="padding: 10px 16px; text-align: right; color: #1e293b;">{{currency_symbol}}{{deal_value}}</td>
        </tr>
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 10px 16px; color: #64748b;">Total Paid to Date</td>
          <td style="padding: 10px 16px; text-align: right; font-weight: 600; color: #059669;">{{currency_symbol}}{{total_paid}}</td>
        </tr>
        <tr style="background: #fafafa;">
          <td style="padding: 10px 16px; font-weight: 700; color: #1e293b;">Outstanding Due Balance</td>
          <td style="padding: 10px 16px; text-align: right; font-weight: 700; color: #d97706;">{{currency_symbol}}{{balance}}</td>
        </tr>
      </table>
    </div>
    <p style="font-size: 13px; color: #64748b; margin: 0;">
      This is an electronically generated payment receipt for your records.
    </p>
  </div>
  <div style="background: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
    &copy; {{company_name}} • Financial Accounting Department
  </div>
</div>'
        ],
        'sales_fulfillment_update' => [
            'name' => 'Service Fulfillment & Delivery Update',
            'description' => 'Sent when deal execution status changes (Pending, In Progress, Delivered, etc.).',
            'subject' => 'Service Delivery Update: {{sales_status}} - {{deal_title}}',
            'body_html' => '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
  <div style="background: #0f172a; padding: 24px; color: #ffffff;">
    <h1 style="margin: 0; font-size: 18px; font-weight: 600;">{{company_name}}</h1>
    <p style="margin: 4px 0 0; font-size: 13px; color: #94a3b8;">Fulfillment & Operations Milestone Notification</p>
  </div>
  <div style="padding: 24px 28px;">
    <p style="font-size: 15px; color: #1e293b; margin: 0 0 16px;">Hello <strong>{{client_name}}</strong>,</p>
    <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 20px;">
      The execution and fulfillment status for your project/order <strong>{{deal_title}}</strong> has been updated:
    </p>
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">Fulfillment Status</div>
      <div style="font-size: 16px; font-weight: 700; color: #0284c7;">{{sales_status}}</div>
      <div style="font-size: 13.5px; color: #334155; margin-top: 8px; line-height: 1.5;">{{remarks}}</div>
    </div>
    <p style="font-size: 13px; color: #64748b; margin: 0;">
      Our team is actively attending to your project. Please reach out if you need anything further.
    </p>
  </div>
  <div style="background: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
    &copy; {{company_name}} • Client Fulfillment Operations
  </div>
</div>'
        ]
    ];
}

// Function to replace placeholders
function renderTemplate($templateStr, $variables) {
    foreach ($variables as $key => $val) {
        $placeholder = '{{' . $key . '}}';
        $templateStr = str_replace($placeholder, strval($val), $templateStr);
    }
    return $templateStr;
}

try {
    // Ensure templates table has default seeds for this tenant
    $defaults = getDefaultTemplates();
    foreach ($defaults as $key => $item) {
        $stmt = $pdo->prepare("INSERT IGNORE INTO email_templates (tenant_id, template_key, name, description, subject, body_html, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)");
        $stmt->execute([$tenant_id, $key, $item['name'], $item['description'], $item['subject'], $item['body_html']]);
    }

    if ($method === 'GET') {
        // Fetch templates for current tenant
        $stmt = $pdo->prepare("SELECT * FROM email_templates WHERE tenant_id = ? ORDER BY id ASC");
        $stmt->execute([$tenant_id]);
        $templates = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Fetch company / tenant name for preview context
        $stmtT = $pdo->prepare("SELECT name FROM tenants WHERE id = ?");
        $stmtT->execute([$tenant_id]);
        $tenantName = $stmtT->fetchColumn() ?: 'SAR Software';

        echo json_encode([
            "success" => true,
            "data" => $templates,
            "tenant_name" => $tenantName
        ]);
        exit;
    }

    if ($method === 'PUT') {
        // Only Admin, Manager, Superadmin can edit email templates
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        // Update template
        $input = json_decode(file_get_contents('php://input'), true);
        $template_key = $input['template_key'] ?? '';
        $subject = $input['subject'] ?? '';
        $body_html = $input['body_html'] ?? '';
        $is_active = isset($input['is_active']) ? intval($input['is_active']) : 1;

        if (!$template_key || !$subject || !$body_html) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Template key, subject, and body are required."]);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE email_templates SET subject = ?, body_html = ?, is_active = ?, updated_at = NOW() WHERE tenant_id = ? AND template_key = ?");
        $stmt->execute([$subject, $body_html, $is_active, $tenant_id, $template_key]);

        echo json_encode(["success" => true, "message" => "Email template saved successfully."]);
        exit;
    }

    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);

        // 1. Send live email update to customer
        if ($action === 'send_to_lead' || !empty($input['send_to_lead'])) {
            $lead_id = intval($input['lead_id'] ?? 0);
            $template_key = $input['template_key'] ?? 'lead_activity_update';
            $custom_vars = $input['variables'] ?? [];

            if ($lead_id <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid lead ID."]);
                exit;
            }

            // Fetch lead details
            $stmtL = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ?");
            $stmtL->execute([$lead_id, $tenant_id]);
            $lead = $stmtL->fetch(PDO::FETCH_ASSOC);

            if (!$lead || empty($lead['email'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead email address not found."]);
                exit;
            }

            // SAs can only send notifications to their assigned leads
            if ($isSA && $lead['agent'] !== $userFullName && $lead['agent'] !== $user['first_name'] && $lead['agent'] !== 'Unassigned') {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Access denied: Lead is assigned to another representative."]);
                exit;
            }

            // Fetch tenant name
            $stmtT = $pdo->prepare("SELECT name FROM tenants WHERE id = ?");
            $stmtT->execute([$tenant_id]);
            $companyName = $stmtT->fetchColumn() ?: 'SAR Software';

            // Fetch template
            $stmtTmp = $pdo->prepare("SELECT * FROM email_templates WHERE tenant_id = ? AND template_key = ?");
            $stmtTmp->execute([$tenant_id, $template_key]);
            $template = $stmtTmp->fetch(PDO::FETCH_ASSOC);

            if (!$template || !$template['is_active']) {
                // Return gracefully if deactivated
                echo json_encode(["success" => false, "error" => "Email template is currently inactive or not found."]);
                exit;
            }

            // Compile all variables
            $dealValue = floatval($lead['value'] ?? 0);
            $totalPaid = floatval($lead['received_payment'] ?? 0);
            $balance = max(0, $dealValue - $totalPaid);
            $currency = $input['currency_symbol'] ?? '₹';

            $variables = array_merge([
                'client_name'     => $lead['name'] ?: 'Valued Client',
                'company_name'    => $companyName,
                'deal_title'      => $lead['name'] ?: 'Inquiry',
                'activity_type'   => $input['activity_type'] ?? 'Note',
                'details'         => $input['details'] ?? ($input['remarks'] ?? 'No additional details.'),
                'remarks'         => $input['remarks'] ?? ($input['details'] ?? 'No remarks provided.'),
                'old_status'      => $input['old_status'] ?? ($lead['status'] ?? 'New'),
                'new_status'      => $input['new_status'] ?? ($lead['status'] ?? 'Contacted'),
                'amount'          => number_format(floatval($input['amount'] ?? 0), 2),
                'currency_symbol' => $currency,
                'payment_method'  => $input['payment_method'] ?? 'Bank Transfer',
                'transaction_ref' => $input['transaction_reference'] ?? ($input['transaction_ref'] ?? 'N/A'),
                'payment_date'    => $input['payment_date'] ?? date('Y-m-d'),
                'deal_value'      => number_format($dealValue, 2),
                'total_paid'      => number_format($totalPaid, 2),
                'balance'         => number_format($balance, 2),
                'payment_status'  => $lead['payment_status'] ?? 'Pending',
                'sales_status'    => $input['sales_status'] ?? ($lead['sales_status'] ?? 'Pending'),
                'agent_name'      => $input['agent_name'] ?? ($lead['agent'] ?? 'Support Team'),
                'date'            => date('M d, Y h:i A')
            ], $custom_vars);

            // Render subject & body
            $subject = renderTemplate($template['subject'], $variables);
            $bodyHtml = renderTemplate($template['body_html'], $variables);

            // Send via PHPMailer with fallback
            $mailer = getMailer($pdo, $tenant_id);
            $mailer->addAddress($lead['email'], $lead['name'] ?: 'Client');
            $mailer->isHTML(true);
            $mailer->Subject = $subject;
            $mailer->Body    = $bodyHtml;
            $mailer->AltBody = strip_tags($bodyHtml);

            $mailer->send();

            // Log activity that email was sent to customer
            $emailLogDetails = "Email notification sent to client (" . $lead['email'] . ") using template: " . $template['name'];
            $stmtAct = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Email', ?, ?)");
            $stmtAct->execute([$lead_id, $variables['agent_name'], $emailLogDetails, $tenant_id]);

            echo json_encode([
                "success" => true,
                "message" => "Email notification sent to " . $lead['email'] . " successfully.",
                "recipient" => $lead['email']
            ]);
            exit;
        }

        // 2. Send test email to verify template in inbox
        if ($action === 'send_test') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $test_email = $input['test_email'] ?? '';
            $template_key = $input['template_key'] ?? 'lead_activity_update';

            if (!filter_var($test_email, FILTER_VALIDATE_EMAIL)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Valid email address required."]);
                exit;
            }

            // Fetch template
            $stmtTmp = $pdo->prepare("SELECT * FROM email_templates WHERE tenant_id = ? AND template_key = ?");
            $stmtTmp->execute([$tenant_id, $template_key]);
            $template = $stmtTmp->fetch(PDO::FETCH_ASSOC);

            if (!$template) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Template not found."]);
                exit;
            }

            // Sample test variables
            $variables = [
                'client_name'     => 'Jane Doe',
                'company_name'    => 'SAR Software',
                'deal_title'      => 'Enterprise CRM Implementation',
                'activity_type'   => 'Meeting Follow-up',
                'details'         => 'We completed the solution design review and confirmed onboarding roadmap for next Monday.',
                'remarks'         => 'Client approved initial proposal and moved to final agreement stage.',
                'old_status'      => 'Contacted',
                'new_status'      => 'Qualified',
                'amount'          => '5,000.00',
                'currency_symbol' => '₹',
                'payment_method'  => 'Bank Transfer',
                'transaction_ref' => 'UTR982341209',
                'payment_date'    => date('Y-m-d'),
                'deal_value'      => '25,000.00',
                'total_paid'      => '15,000.00',
                'balance'         => '10,000.00',
                'payment_status'  => 'Partially Paid',
                'sales_status'    => 'In Progress',
                'agent_name'      => 'Emily Davis',
                'date'            => date('M d, Y h:i A')
            ];

            $subject = "[TEST] " . renderTemplate($template['subject'], $variables);
            $bodyHtml = renderTemplate($template['body_html'], $variables);

            $mailer = getMailer($pdo, $tenant_id);
            $mailer->addAddress($test_email);
            $mailer->isHTML(true);
            $mailer->Subject = $subject;
            $mailer->Body    = $bodyHtml;
            $mailer->AltBody = strip_tags($bodyHtml);

            $mailer->send();

            echo json_encode([
                "success" => true,
                "message" => "Test email successfully delivered to $test_email."
            ]);
            exit;
        }

        // 3. Reset template to system default
        if ($action === 'reset_default') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $template_key = $input['template_key'] ?? '';
            $defaults = getDefaultTemplates();

            if (isset($defaults[$template_key])) {
                $item = $defaults[$template_key];
                $stmt = $pdo->prepare("UPDATE email_templates SET subject = ?, body_html = ?, updated_at = NOW() WHERE tenant_id = ? AND template_key = ?");
                $stmt->execute([$item['subject'], $item['body_html'], $tenant_id, $template_key]);

                echo json_encode(["success" => true, "message" => "Template restored to system default."]);
                exit;
            } else {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Template default not found."]);
                exit;
            }
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Invalid POST action."]);
        exit;
    }

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
    exit;
}
