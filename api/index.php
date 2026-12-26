<?php
// index.php - Central API Gateway Router

$request_uri = $_SERVER['REQUEST_URI'];
$path = parse_url($request_uri, PHP_URL_PATH);

// Normalize path by stripping base directory (e.g. /lead/api)
$base_paths = ['/lead/api/', '/api/'];
$route = $path;
foreach ($base_paths as $bp) {
    if (strpos($path, $bp) === 0) {
        $route = substr($path, strlen($bp));
        break;
    }
}

$route = trim($route, '/');
// Strip index.php/ prefix if request passed through index.php directly
if (strpos($route, 'index.php/') === 0) {
    $route = substr($route, strlen('index.php/'));
} elseif ($route === 'index.php') {
    $route = '';
}
$route = trim($route, '/');

require_once __DIR__ . '/core/db.php';
require_once __DIR__ . '/core/jwt.php';
require_once __DIR__ . '/core/device_security.php';
require_once __DIR__ . '/core/trial_helper.php';

if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// Global check: Block all non-exempt requests if the tenant is soft-deleted (suspended)
$route_exempt = ['auth', 'change-password', 'reset-password', 'tenants', 'superadmin/analytics', 'superadmin/apps', 'superadmin/db-sync', 'superadmin/app-releases', 'superadmin/trial-controls', 'app-version', 'app-notices', 'app-notice', 'apps', 'settings', 'subscriptions/plans', 'subscriptions/tenant_billing', 'trial-status', 'public/signup', 'public/pricing', 'payments/razorpay', 'payments/razorpay/webhook', 'web-to-lead', 'webtolead', 'w2l'];
if (!in_array($route, $route_exempt)) {
    $tid = getTenantId();
    $chk = $pdo->prepare("SELECT is_deleted FROM tenants WHERE id = ?");
    $chk->execute([$tid]);
    $is_deleted = $chk->fetchColumn();
    if ($is_deleted == 1) {
        http_response_code(403);
        echo json_encode(["success" => false, "error" => "This organization workspace has been suspended. Please contact system administrator."]);
        exit();
    }

    // Expired trial read-only guard for mutating requests (non-Superadmin)
    $reqMethod = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (in_array($reqMethod, ['POST', 'PUT', 'PATCH', 'DELETE'], true) && !in_array($route, ['me', 'user-language', 'language'], true)) {
        $bearerTokTrial = getBearerToken();
        $decTrial = $bearerTokTrial ? jwt_decode($bearerTokTrial) : null;
        $isSuperadminReq = ($decTrial && ($decTrial['role'] ?? '') === 'Superadmin');
        if (!$isSuperadminReq && $tid > 0) {
            $tState = evaluateTenantTrialState($pdo, $tid);
            if ($tState && !empty($tState['is_readonly'])) {
                http_response_code(402);
                echo json_encode([
                    "success" => false,
                    "code" => "TRIAL_EXPIRED",
                    "error_code" => "TRIAL_EXPIRED",
                    "error" => "Your free trial has expired. Your workspace is in read-only mode — please upgrade your plan to continue adding or editing records."
                ]);
                exit();
            }
        }
    }

    // Single active session enforcement: check if current device session was revoked by a newer login or device reset
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    $headersLower = is_array($headers) ? array_change_key_case($headers, CASE_LOWER) : [];
    $sessionId = trim((string)($headersLower['x-session-id'] ?? ($_SERVER['HTTP_X_SESSION_ID'] ?? '')));
    if ($sessionId !== '') {
        $chkSess = $pdo->prepare("SELECT status FROM login_activities WHERE session_id = ? ORDER BY id DESC LIMIT 1");
        $chkSess->execute([$sessionId]);
        $sessStatus = $chkSess->fetchColumn();
        if ($sessStatus === 'revoked') {
            http_response_code(401);
            echo json_encode([
                "success" => false,
                "code" => "SESSION_REVOKED",
                "error_code" => "SESSION_REVOKED",
                "error" => "Your session was terminated because your account was signed in elsewhere or reset by an administrator."
            ]);
            exit();
        }
    }

    // Enforce mobile device binding/unlinking/blocking across ALL authenticated endpoints
    $bearerToken = getBearerToken();
    $devMeta = extractIncomingDeviceMeta();
    if ($bearerToken && !empty($devMeta['device_id'])) {
        $decodedTok = jwt_decode($bearerToken);
        if ($decodedTok && !empty($decodedTok['user_id'])) {
            $tokUid = intval($decodedTok['user_id']);
            $tokRole = (string)($decodedTok['role'] ?? '');
            $tokTid = !empty($decodedTok['tenant_id']) ? intval($decodedTok['tenant_id']) : 0;
            $polTid = ($tokRole === 'Superadmin' || $tokTid <= 0) ? 0 : $tokTid;
            $devErr = verifyActiveMobileDeviceAccess($pdo, $tokUid, $polTid, $devMeta['device_id']);
            if ($devErr !== null) {
                http_response_code(intval($devErr['http'] ?? 401));
                echo json_encode([
                    "success" => false,
                    "code" => $devErr['code'],
                    "error_code" => $devErr['code'],
                    "error" => $devErr['error'],
                ]);
                exit();
            }
        }
    }
}

// Simple router routing requests to modules or core
switch ($route) {
    case 'leads':
        require_once __DIR__ . '/modules/leads/leads.php';
        break;
    case 'payments':
        require_once __DIR__ . '/modules/leads/payments.php';
        break;
    case 'activities':
    case 'lead-activities':
        require_once __DIR__ . '/modules/leads/activities.php';
        break;
    case 'crm-visits':
    case 'visits':
    case 'team-activity':
    case 'crm/visits':
    case 'crm/team-activity':
        require_once __DIR__ . '/modules/leads/visits.php';
        break;
    case 'tasks':
        require_once __DIR__ . '/modules/leads/tasks.php';
        break;
    case 'lead-sources':
        require_once __DIR__ . '/modules/leads/lead_sources.php';
        break;
    case 'proposals':
        require_once __DIR__ . '/modules/leads/proposals.php';
        break;
    case 'email-tracker':
        require_once __DIR__ . '/modules/leads/email_tracker.php';
        break;
    case 'webhooks':
        require_once __DIR__ . '/modules/leads/webhooks.php';
        break;
    case 'workflows':
    case 'lead-workflows':
        require_once __DIR__ . '/modules/leads/workflows.php';
        break;
    case 'custom-fields':
    case 'lead-custom-fields':
        require_once __DIR__ . '/modules/leads/custom_fields.php';
        break;
    case 'tags':
    case 'lead-tags':
        require_once __DIR__ . '/modules/leads/tags.php';
        break;
    case 'lead-attachments':
    case 'attachments':
        require_once __DIR__ . '/modules/leads/attachments.php';
        break;
    case 'accounts':
    case 'companies':
        require_once __DIR__ . '/modules/leads/accounts.php';
        break;
    case 'contacts':
        require_once __DIR__ . '/modules/leads/contacts.php';
        break;
    case 'saved-filters':
    case 'filters':
        require_once __DIR__ . '/modules/leads/saved_filters.php';
        break;
    case 'notifications':
        require_once __DIR__ . '/modules/leads/notifications.php';
        break;
    case 'quotas':
    case 'sales-quotas':
        require_once __DIR__ . '/modules/leads/quotas.php';
        break;
    case 'leaderboard':
    case 'sales-leaderboard':
        require_once __DIR__ . '/modules/leads/leaderboard.php';
        break;
    case 'territories':
    case 'regions':
        require_once __DIR__ . '/modules/leads/territories.php';
        break;
    case 'approvals':
    case 'approval-requests':
    case 'approval-rules':
        require_once __DIR__ . '/modules/leads/approvals.php';
        break;
    case 'web-to-lead':
    case 'webtolead':
    case 'w2l':
    case 'index.php/web-to-lead':
        require_once __DIR__ . '/modules/leads/web_to_lead.php';
        break;
    case 'auth':
        require_once __DIR__ . '/core/auth.php';
        break;
    case 'me':
        require_once __DIR__ . '/core/me.php';
        break;
    case 'user-language':
    case 'language':
        require_once __DIR__ . '/core/language.php';
        break;
    case 'location-tracking':
    case 'locations':
        if (!defined('API_ROUTER_DISPATCH')) define('API_ROUTER_DISPATCH', true);
        require_once __DIR__ . '/core/location_tracking.php';
        break;
    case 'login-activity':
    case 'login-activities':
    case 'sessions':
        require_once __DIR__ . '/core/login_activity.php';
        break;
    case 'security-policies':
    case 'security-policy':
    case 'login-security':
        require_once __DIR__ . '/core/security_policies.php';
        break;
    case 'user-devices':
    case 'user-device':
        require_once __DIR__ . '/core/device_security.php';
        break;
    case 'auto-delegation-settings':
    case 'auto-delegation':
    case 'delegation-settings':
        require_once __DIR__ . '/modules/leads/auto_delegation_api.php';
        break;
    case 'change-password':
        require_once __DIR__ . '/core/change_password.php';
        break;
    case 'reset-password':
        require_once __DIR__ . '/core/reset_password.php';
        break;
    case 'smtp-config':
        require_once __DIR__ . '/core/smtp_config.php';
        break;
    case 'org-setup':
        require_once __DIR__ . '/core/org_setup.php';
        break;
    case 'email-templates':
    case 'send-lead-email':
        require_once __DIR__ . '/modules/leads/email_templates.php';
        break;
    case 'email-logs':
        require_once __DIR__ . '/core/email_logs.php';
        break;
    case 'users':
        require_once __DIR__ . '/core/users.php';
        break;
    case 'apps':
        require_once __DIR__ . '/core/apps.php';
        break;
    case 'settings':
        require_once __DIR__ . '/core/settings.php';
        break;
    case 'chat':
        require_once __DIR__ . '/modules/chat/chat.php';
        break;
    case 'tenants':
        require_once __DIR__ . '/modules/superadmin/tenants.php';
        break;
    case 'superadmin/analytics':
        require_once __DIR__ . '/modules/superadmin/superadmin_analytics.php';
        break;
    case 'superadmin/db-sync':
        require_once __DIR__ . '/modules/superadmin/db_sync.php';
        break;
    case 'superadmin/app-releases':
    case 'app-version':
        require_once __DIR__ . '/modules/superadmin/app_releases.php';
        break;
    case 'app-notices':
    case 'app-notice':
        require_once __DIR__ . '/core/app_notices.php';
        break;
    case 'public/signup':
    case 'public/pricing':
        require_once __DIR__ . '/core/public_signup.php';
        break;
    case 'trial-status':
        require_once __DIR__ . '/core/trial_status.php';
        break;
    case 'superadmin/trial-controls':
        require_once __DIR__ . '/modules/superadmin/trial_controls.php';
        break;
    case 'subscriptions/plans':
        require_once __DIR__ . '/core/subscriptions/plans.php';
        break;
    case 'subscriptions/tenant_billing':
        require_once __DIR__ . '/core/subscriptions/tenant_billing.php';
        break;
    case 'payments/razorpay':
        require_once __DIR__ . '/core/payments/razorpay.php';
        break;
    case 'payments/razorpay/webhook':
        require_once __DIR__ . '/core/payments/razorpay_webhook.php';
        break;
    // HRMS Module Routes
    case 'hrms/departments':
        require_once __DIR__ . '/modules/hrms/departments.php';
        break;
    case 'hrms/offices':
        require_once __DIR__ . '/modules/hrms/offices.php';
        break;
    case 'hrms/designations':
        require_once __DIR__ . '/modules/hrms/designations.php';
        break;
    case 'hrms/employees':
        require_once __DIR__ . '/modules/hrms/employees.php';
        break;
    case 'hrms/employee-settings':
        require_once __DIR__ . '/modules/hrms/employee_settings.php';
        break;
    case 'hrms/attendance':
        require_once __DIR__ . '/modules/hrms/attendance.php';
        break;
    case 'hrms/attendance/regularizations':
    case 'hrms/regularizations':
    case 'hrms/wfh-requests':
        require_once __DIR__ . '/modules/hrms/regularizations.php';
        break;
    case 'hrms/overtime':
    case 'hrms/ot':
        require_once __DIR__ . '/modules/hrms/overtime.php';
        break;
    case 'hrms/expenses':
    case 'hrms/reimbursements':
    case 'hrms/expense-claims':
        require_once __DIR__ . '/modules/hrms/expenses.php';
        break;
    case 'hrms/salary-components':
    case 'hrms/salary-templates':
    case 'hrms/components':
    case 'hrms/templates':
        require_once __DIR__ . '/modules/hrms/salary_components.php';
        break;
    case 'hrms/contractors':
    case 'hrms/staffing-vendors':
    case 'hrms/contractor-deployments':
    case 'hrms/contractor-invoices':
        require_once __DIR__ . '/modules/hrms/contractors.php';
        break;
    case 'hrms/attendance/settings':
    case 'hrms/attendance-settings':
        require_once __DIR__ . '/modules/hrms/attendance_settings.php';
        break;
    case 'hrms/biometric-devices':
    case 'hrms/biometric-machines':
    case 'hrms/biometric-punches':
    case 'hrms/biometric-logs':
    case 'hrms/devices':
        require_once __DIR__ . '/modules/hrms/biometric_devices.php';
        break;
    case 'hrms/biometric-webhook':
    case 'hrms/attendance/webhook':
        require_once __DIR__ . '/modules/hrms/biometric_webhook.php';
        break;
    case 'hrms/leaves':
        require_once __DIR__ . '/modules/hrms/leaves.php';
        break;
    case 'hrms/payroll':
        require_once __DIR__ . '/modules/hrms/payroll.php';
        break;
    case 'hrms/statutory':
    case 'hrms/tax':
        require_once __DIR__ . '/modules/hrms/statutory.php';
        break;
    case 'hrms/pms':
    case 'hrms/appraisals':
    case 'hrms/okrs':
        require_once __DIR__ . '/modules/hrms/pms.php';
        break;
    case 'hrms/org-chart':
    case 'hrms/policies':
    case 'hrms/trainings':
        require_once __DIR__ . '/modules/hrms/org_policies.php';
        break;
    case 'hrms/shifts':
    case 'hrms/rosters':
        require_once __DIR__ . '/modules/hrms/shifts.php';
        break;
    case 'hrms/loans':
        require_once __DIR__ . '/modules/hrms/loans.php';
        break;
    case 'hrms/holidays':
        require_once __DIR__ . '/modules/hrms/holidays.php';
        break;
    case 'hrms/dashboard':
        require_once __DIR__ . '/modules/hrms/hrms_dashboard.php';
        break;
    case 'hrms/bulk':
        require_once __DIR__ . '/modules/hrms/bulk.php';
        break;
    case 'hrms/jobs':
        require_once __DIR__ . '/modules/hrms/jobs.php';
        break;
    case 'hrms/candidates':
        require_once __DIR__ . '/modules/hrms/candidates.php';
        break;
    case 'hrms/interviews':
        require_once __DIR__ . '/modules/hrms/interviews.php';
        break;
    case 'hrms/assets':
        require_once __DIR__ . '/modules/hrms/assets.php';
        break;
    case 'hrms/documents':
        require_once __DIR__ . '/modules/hrms/documents.php';
        break;
    case 'hrms/onboarding':
        require_once __DIR__ . '/modules/hrms/onboarding.php';
        break;
    case 'hrms/resignations':
        require_once __DIR__ . '/modules/hrms/resignations.php';
        break;
    case 'hrms/transfers':
        require_once __DIR__ . '/modules/hrms/transfers.php';
        break;
    case 'hrms/offer_letters':
        require_once __DIR__ . '/modules/hrms/offer_letters.php';
        break;
    case 'hrms/work-updates':
    case 'hrms/work-updates/settings':
        require_once __DIR__ . '/modules/hrms/work_updates.php';
        break;
    // Inventory Module Routes
    case 'inventory/dashboard':
        require_once __DIR__ . '/modules/inventory/dashboard.php';
        break;
    case 'inventory/warehouses':
        require_once __DIR__ . '/modules/inventory/warehouses.php';
        break;
    case 'inventory/products':
        require_once __DIR__ . '/modules/inventory/products.php';
        break;
    case 'inventory/stock':
        require_once __DIR__ . '/modules/inventory/stock.php';
        break;
    case 'inventory/suppliers':
        require_once __DIR__ . '/modules/inventory/suppliers.php';
        break;
    case 'inventory/orders':
        require_once __DIR__ . '/modules/inventory/orders.php';
        break;
    case 'inventory/couriers':
        require_once __DIR__ . '/modules/inventory/couriers.php';
        break;
    case 'inventory/bulk':
        require_once __DIR__ . '/modules/inventory/bulk.php';
        break;
    case 'inventory/sales-orders':
        require_once __DIR__ . '/modules/inventory/sales_orders.php';
        break;
    case 'accounting/accounts':
        require_once __DIR__ . '/modules/accounting/accounts.php';
        break;
    case 'accounting/journal-entries':
        require_once __DIR__ . '/modules/accounting/journal_entries.php';
        break;
    case 'accounting/invoices':
        require_once __DIR__ . '/modules/accounting/invoices.php';
        break;
    case 'accounting/bills':
        require_once __DIR__ . '/modules/accounting/bills.php';
        break;
    case 'accounting/transactions':
        require_once __DIR__ . '/modules/accounting/transactions.php';
        break;
    case 'accounting/reports':
        require_once __DIR__ . '/modules/accounting/reports.php';
        break;
    // Service Desk Module Routes
    case 'servicedesk/tickets':
        require_once __DIR__ . '/modules/servicedesk/tickets.php';
        break;
    case 'servicedesk/comments':
        require_once __DIR__ . '/modules/servicedesk/comments.php';
        break;
    case 'servicedesk/attachments':
        require_once __DIR__ . '/modules/servicedesk/attachments.php';
        break;
    case 'servicedesk/categories':
        require_once __DIR__ . '/modules/servicedesk/categories.php';
        break;
    case 'servicedesk/sla':
        require_once __DIR__ . '/modules/servicedesk/sla.php';
        break;
    case 'servicedesk/dashboard':
        require_once __DIR__ . '/modules/servicedesk/dashboard.php';
        break;
    case 'servicedesk/activity':
        require_once __DIR__ . '/modules/servicedesk/activity.php';
        break;
    case 'servicedesk/materials':
        require_once __DIR__ . '/modules/servicedesk/materials.php';
        break;
    case 'servicedesk/funds':
        require_once __DIR__ . '/modules/servicedesk/funds.php';
        break;
    // Messaging Module Routes
    case 'messaging':
        require_once __DIR__ . '/modules/messaging/messaging.php';
        break;
    default:
        // Try fallback to root facades if route contains .php extension
        $file = __DIR__ . '/' . $route;
        if (file_exists($file) && is_file($file)) {
            require_once $file;
        } else {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Gateway: Route not found: " . $route]);
        }
        break;
}
