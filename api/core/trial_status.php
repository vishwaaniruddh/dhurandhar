<?php
// Tenant Trial Status, Onboarding Progress & Self-Service Plan Upgrade Inquiry API
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth_middleware.php';
require_once __DIR__ . '/trial_helper.php';

header('Content-Type: application/json');

$user = requireAuth();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$tenantId = ($user['role'] === 'Superadmin')
    ? intval($_GET['tenant_id'] ?? $user['tenant_id'] ?? 1)
    : intval($user['tenant_id'] ?? 1);

ensureSaaSTrialSchema($pdo);

switch ($method) {
    case 'GET':
        $trialState = evaluateTenantTrialState($pdo, $tenantId);
        $bundles = getBundlePlans($pdo, true);
        $cfg = getSaasTrialConfig($pdo);
        echo json_encode([
            "success" => true,
            "data" => [
                "trial" => $trialState,
                "bundle_plans" => $bundles,
                "support_email" => $cfg['support_email'],
                "support_whatsapp" => $cfg['support_whatsapp'],
            ],
        ]);
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $action = trim((string)($input['action'] ?? $_GET['action'] ?? 'update_step'));

        $curStmt = $pdo->prepare("SELECT trial_onboard, trial_onboard_steps, trial_onboarded_at FROM tenants WHERE id = ? LIMIT 1");
        $curStmt->execute([$tenantId]);
        $cur = $curStmt->fetch(PDO::FETCH_ASSOC);
        if (!$cur) {
            http_response_code(404);
            echo json_encode(["success" => false, "error" => "Workspace not found."]);
            exit();
        }

        $steps = json_decode((string)($cur['trial_onboard_steps'] ?? '{}'), true);
        if (!is_array($steps)) $steps = [];

        if ($action === 'complete_onboard') {
            $steps['completed'] = true;
            $pdo->prepare("
                UPDATE tenants
                SET trial_onboard = 1,
                    trial_onboarded_at = COALESCE(trial_onboarded_at, NOW()),
                    trial_onboard_steps = ?
                WHERE id = ?
            ")->execute([json_encode($steps), $tenantId]);
        } elseif ($action === 'update_step') {
            $allowedKeys = ['office_added', 'team_added', 'module_explored', 'completed'];
            foreach ($allowedKeys as $k) {
                if (array_key_exists($k, $input)) {
                    $steps[$k] = !empty($input[$k]);
                }
            }
            $allDone = !empty($steps['completed'])
                || (!empty($steps['office_added']) && !empty($steps['team_added']) && !empty($steps['module_explored']));
            if ($allDone) {
                $steps['completed'] = true;
            }
            $pdo->prepare("
                UPDATE tenants
                SET trial_onboard = CASE WHEN ? = 1 THEN 1 ELSE trial_onboard END,
                    trial_onboarded_at = CASE WHEN ? = 1 THEN COALESCE(trial_onboarded_at, NOW()) ELSE trial_onboarded_at END,
                    trial_onboard_steps = ?
                WHERE id = ?
            ")->execute([$allDone ? 1 : 0, $allDone ? 1 : 0, json_encode($steps), $tenantId]);
        } elseif ($action === 'request_upgrade') {
            if (!in_array($user['role'], ['Admin', 'Manager', 'Superadmin'], true)) {
                http_response_code(403);
                echo json_encode(["success" => false, "error" => "Only workspace Admins can request plan upgrades."]);
                exit();
            }
            $tierKey = trim((string)($input['plan_tier'] ?? 'growth'));
            $cycle = in_array(($input['billing_cycle'] ?? ''), ['Monthly', 'Yearly'], true) ? $input['billing_cycle'] : 'Monthly';
            $notes = trim((string)($input['notes'] ?? ''));

            // Notify Superadmin via mailer / notifications if available
            try {
                $cfg = getSaasTrialConfig($pdo);
                if (!empty($cfg['support_email'])) {
                    require_once __DIR__ . '/mailer.php';
                    $mail = getMailer($pdo, null);
                    $mail->addAddress($cfg['support_email'], 'SAR SaaS Sales');
                    $mail->isHTML(true);
                    $mail->Subject = "Upgrade Request: Tenant #{$tenantId} -> {$tierKey} ({$cycle})";
                    $mail->Body = "<p>User <strong>" . htmlspecialchars($user['email']) . "</strong> requested plan upgrade for Tenant #{$tenantId}: <strong>{$tierKey}</strong> ({$cycle}).</p><p>Notes: " . htmlspecialchars($notes) . "</p>";
                    $mail->send();
                }
            } catch (\Throwable $e) {}

            echo json_encode([
                "success" => true,
                "message" => "Upgrade request submitted! Our team will activate your {$tierKey} ({$cycle}) plan shortly.",
                "data" => evaluateTenantTrialState($pdo, $tenantId),
            ]);
            exit();
        }

        echo json_encode([
            "success" => true,
            "data" => evaluateTenantTrialState($pdo, $tenantId),
        ]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
?>
