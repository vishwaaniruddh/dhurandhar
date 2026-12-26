<?php
// Superadmin Full SaaS Trial, Pricing Bundles & Tenant Lifecycle Control API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/trial_helper.php';

header('Content-Type: application/json');

$adminUser = requireRole(['Superadmin']);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = trim((string)($_GET['action'] ?? ''));

ensureSaaSTrialSchema($pdo);

switch ($method) {
    case 'GET':
        $cfg = getSaasTrialConfig($pdo);
        $bundles = getBundlePlans($pdo, false);

        $rows = $pdo->query("
            SELECT t.id, t.name, t.currency_name, t.currency_symbol, t.is_deleted, t.created_at,
                   t.trial_start_date, t.trial_end_date, t.trial_onboard, t.trial_onboarded_at,
                   t.trial_onboard_steps, t.subscription_status, t.plan_tier, t.trial_user_limit,
                   t.signup_source, t.billing_cycle, t.company_size, t.industry,
                   t.utm_source, t.utm_medium, t.utm_campaign,
                   (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND COALESCE(u.is_active, 1) = 1) AS active_users_count,
                   (SELECT u.email FROM users u WHERE u.tenant_id = t.id AND u.role = 'Admin' ORDER BY u.id ASC LIMIT 1) AS admin_email,
                   (SELECT u.contact FROM users u WHERE u.tenant_id = t.id AND u.role = 'Admin' ORDER BY u.id ASC LIMIT 1) AS admin_phone
            FROM tenants t
            ORDER BY t.created_at DESC
        ")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $summary = [
            'total_tenants' => count($rows),
            'self_serve_signups' => 0,
            'trialing' => 0,
            'onboarded' => 0,
            'expired' => 0,
            'paid_active' => 0,
        ];

        $now = time();
        foreach ($rows as &$r) {
            $r['id'] = intval($r['id']);
            $r['trial_onboard'] = intval($r['trial_onboard'] ?? 0) === 1;
            $r['trial_user_limit'] = $r['trial_user_limit'] !== null ? intval($r['trial_user_limit']) : null;
            $r['active_users_count'] = intval($r['active_users_count'] ?? 0);
            $r['is_deleted'] = intval($r['is_deleted'] ?? 0);

            $status = strtolower((string)($r['subscription_status'] ?: 'active'));
            $endTs = !empty($r['trial_end_date']) ? strtotime((string)$r['trial_end_date']) : null;
            $daysLeft = null;
            if ($endTs) {
                $diff = $endTs - $now;
                $daysLeft = max(0, intval(ceil($diff / 86400)));
                if ($diff <= 0 && $status === 'trialing') {
                    $status = 'expired';
                    $pdo->prepare("UPDATE tenants SET subscription_status = 'expired' WHERE id = ?")->execute([$r['id']]);
                }
            }
            $r['subscription_status'] = $status;
            $r['trial_days_left'] = $daysLeft;

            if ($r['signup_source'] === 'self_serve') $summary['self_serve_signups']++;
            if ($status === 'trialing') $summary['trialing']++;
            if ($status === 'expired') $summary['expired']++;
            if ($status === 'active' && !$r['is_deleted']) $summary['paid_active']++;
            if ($r['trial_onboard']) $summary['onboarded']++;
        }
        unset($r);

        echo json_encode([
            "success" => true,
            "data" => [
                "config" => $cfg,
                "bundle_plans" => $bundles,
                "summary" => $summary,
                "tenants" => $rows,
            ],
        ]);
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        $act = trim((string)($input['action'] ?? $action));

        if ($act === 'save_config') {
            $selfServe = !empty($input['self_serve_enabled']) ? 1 : 0;
            $pubTrial = !empty($input['public_trial_visible']) ? 1 : 0;
            $pubPricing = !empty($input['public_pricing_visible']) ? 1 : 0;
            $days = max(1, min(365, intval($input['default_trial_days'] ?? 14)));
            $limit = max(1, min(500, intval($input['default_trial_user_limit'] ?? 5)));
            $appsRaw = is_array($input['default_trial_apps'] ?? null)
                ? implode(',', $input['default_trial_apps'])
                : trim((string)($input['default_trial_apps'] ?? 'crm,hrms,inventory,accounting,servicedesk'));
            $reqOtp = !empty($input['require_email_otp']) ? 1 : 0;
            $autoSeed = !empty($input['auto_seed_starter_data']) ? 1 : 0;
            $readonlyExp = !empty($input['enforce_readonly_on_expiry']) ? 1 : 0;
            $badge = trim((string)($input['promo_badge_text'] ?? ''));
            $apkUrl = trim((string)($input['default_apk_url'] ?? ''));
            $supEmail = trim((string)($input['support_email'] ?? ''));
            $supWa = trim((string)($input['support_whatsapp'] ?? ''));

            $pdo->prepare("
                UPDATE saas_trial_config
                SET self_serve_enabled = ?,
                    public_trial_visible = ?,
                    public_pricing_visible = ?,
                    default_trial_days = ?,
                    default_trial_user_limit = ?,
                    default_trial_apps = ?,
                    require_email_otp = ?,
                    auto_seed_starter_data = ?,
                    enforce_readonly_on_expiry = ?,
                    promo_badge_text = ?,
                    default_apk_url = ?,
                    support_email = ?,
                    support_whatsapp = ?
                WHERE id = 1
            ")->execute([$selfServe, $pubTrial, $pubPricing, $days, $limit, $appsRaw, $reqOtp, $autoSeed, $readonlyExp, $badge, $apkUrl, $supEmail, $supWa]);

            echo json_encode(["success" => true, "message" => "Global trial & visibility settings saved.", "data" => getSaasTrialConfig($pdo)]);
            exit();
        }

        if ($act === 'save_bundle_plan') {
            $id = !empty($input['id']) ? intval($input['id']) : 0;
            $tierKey = preg_replace('/[^a-z0-9_-]/', '', strtolower(trim((string)($input['tier_key'] ?? ''))));
            $planName = trim((string)($input['plan_name'] ?? ''));
            if ($tierKey === '' || $planName === '') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "tier_key and plan_name are required."]);
                exit();
            }
            $tagline = trim((string)($input['tagline'] ?? ''));
            $mInr = max(0, floatval($input['monthly_price_inr'] ?? 0));
            $yInr = max(0, floatval($input['yearly_price_inr'] ?? 0));
            $mUsd = max(0, floatval($input['monthly_price_usd'] ?? 0));
            $yUsd = max(0, floatval($input['yearly_price_usd'] ?? 0));
            $incUsers = max(1, intval($input['included_users'] ?? 5));
            $exInr = max(0, floatval($input['extra_user_fee_inr'] ?? 0));
            $exUsd = max(0, floatval($input['extra_user_fee_usd'] ?? 0));
            $appsStr = is_array($input['included_apps_list'] ?? null)
                ? implode(',', $input['included_apps_list'])
                : trim((string)($input['included_apps'] ?? 'crm,hrms,inventory,accounting,servicedesk'));
            $featuresArr = is_array($input['features'] ?? null) ? $input['features'] : [];
            $featuresJson = json_encode(array_values(array_filter(array_map('trim', $featuresArr))));
            $isRec = !empty($input['is_recommended']) ? 1 : 0;
            $isAct = array_key_exists('is_active', $input) ? (!empty($input['is_active']) ? 1 : 0) : 1;
            $sortOrder = intval($input['sort_order'] ?? 1);

            if ($id > 0) {
                $pdo->prepare("
                    UPDATE saas_bundle_plans
                    SET tier_key = ?, plan_name = ?, tagline = ?, monthly_price_inr = ?, yearly_price_inr = ?,
                        monthly_price_usd = ?, yearly_price_usd = ?, included_users = ?, extra_user_fee_inr = ?,
                        extra_user_fee_usd = ?, included_apps = ?, features_json = ?, is_recommended = ?, is_active = ?, sort_order = ?
                    WHERE id = ?
                ")->execute([$tierKey, $planName, $tagline, $mInr, $yInr, $mUsd, $yUsd, $incUsers, $exInr, $exUsd, $appsStr, $featuresJson, $isRec, $isAct, $sortOrder, $id]);
            } else {
                $pdo->prepare("
                    INSERT INTO saas_bundle_plans
                        (tier_key, plan_name, tagline, monthly_price_inr, yearly_price_inr, monthly_price_usd, yearly_price_usd,
                         included_users, extra_user_fee_inr, extra_user_fee_usd, included_apps, features_json, is_recommended, is_active, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                        plan_name = VALUES(plan_name), tagline = VALUES(tagline),
                        monthly_price_inr = VALUES(monthly_price_inr), yearly_price_inr = VALUES(yearly_price_inr),
                        monthly_price_usd = VALUES(monthly_price_usd), yearly_price_usd = VALUES(yearly_price_usd),
                        included_users = VALUES(included_users), extra_user_fee_inr = VALUES(extra_user_fee_inr),
                        extra_user_fee_usd = VALUES(extra_user_fee_usd), included_apps = VALUES(included_apps),
                        features_json = VALUES(features_json), is_recommended = VALUES(is_recommended),
                        is_active = VALUES(is_active), sort_order = VALUES(sort_order)
                ")->execute([$tierKey, $planName, $tagline, $mInr, $yInr, $mUsd, $yUsd, $incUsers, $exInr, $exUsd, $appsStr, $featuresJson, $isRec, $isAct, $sortOrder]);
            }

            echo json_encode(["success" => true, "message" => "Bundle plan saved.", "data" => getBundlePlans($pdo, false)]);
            exit();
        }

        if ($act === 'seed_module_plans') {
            $count = seedDefaultModulePricingPlans($pdo);
            echo json_encode(["success" => true, "message" => "Seeded {$count} default module plans."]);
            exit();
        }

        if ($act === 'update_tenant_trial') {
            $tenantId = intval($input['tenant_id'] ?? 0);
            if ($tenantId <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "tenant_id is required."]);
                exit();
            }

            $cur = $pdo->prepare("SELECT * FROM tenants WHERE id = ? LIMIT 1");
            $cur->execute([$tenantId]);
            $row = $cur->fetch(PDO::FETCH_ASSOC);
            if (!$row) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Tenant not found."]);
                exit();
            }

            $extendDays = isset($input['extend_days']) ? intval($input['extend_days']) : 0;
            $startDate = array_key_exists('trial_start_date', $input)
                ? ($input['trial_start_date'] ? date('Y-m-d H:i:s', strtotime($input['trial_start_date'])) : null)
                : $row['trial_start_date'];
            $endDate = array_key_exists('trial_end_date', $input)
                ? ($input['trial_end_date'] ? date('Y-m-d H:i:s', strtotime($input['trial_end_date'])) : null)
                : $row['trial_end_date'];

            if ($extendDays !== 0) {
                $baseTs = (!empty($endDate) && strtotime($endDate) > time()) ? strtotime($endDate) : time();
                $endDate = date('Y-m-d H:i:s', strtotime("+{$extendDays} days", $baseTs));
                if (!$startDate) {
                    $startDate = date('Y-m-d H:i:s');
                }
            }

            $trialOnboard = array_key_exists('trial_onboard', $input)
                ? (!empty($input['trial_onboard']) ? 1 : 0)
                : intval($row['trial_onboard'] ?? 0);
            $onboardedAt = $trialOnboard ? ($row['trial_onboarded_at'] ?: date('Y-m-d H:i:s')) : null;

            $subStatus = isset($input['subscription_status']) && in_array($input['subscription_status'], ['trialing', 'active', 'expired', 'suspended'], true)
                ? $input['subscription_status']
                : ($extendDays > 0 && ($row['subscription_status'] ?? '') === 'expired' ? 'trialing' : ($row['subscription_status'] ?: 'active'));

            $planTier = isset($input['plan_tier']) && trim((string)$input['plan_tier']) !== ''
                ? trim((string)$input['plan_tier'])
                : ($row['plan_tier'] ?: 'custom');
            $userLimit = array_key_exists('trial_user_limit', $input)
                ? ($input['trial_user_limit'] === '' || $input['trial_user_limit'] === null ? null : max(1, intval($input['trial_user_limit'])))
                : ($row['trial_user_limit'] !== null ? intval($row['trial_user_limit']) : null);
            $billingCycle = isset($input['billing_cycle']) && in_array($input['billing_cycle'], ['Monthly', 'Yearly'], true)
                ? $input['billing_cycle']
                : ($row['billing_cycle'] ?: 'Monthly');

            $isDeleted = ($subStatus === 'suspended') ? 1 : 0;

            $pdo->prepare("
                UPDATE tenants
                SET trial_start_date = ?,
                    trial_end_date = ?,
                    trial_onboard = ?,
                    trial_onboarded_at = ?,
                    subscription_status = ?,
                    plan_tier = ?,
                    trial_user_limit = ?,
                    billing_cycle = ?,
                    is_deleted = ?
                WHERE id = ?
            ")->execute([$startDate, $endDate, $trialOnboard, $onboardedAt, $subStatus, $planTier, $userLimit, $billingCycle, $isDeleted, $tenantId]);

            // Sync tenant_apps status when transitioning Trial <-> Active
            if ($subStatus === 'active') {
                $pdo->prepare("UPDATE tenant_apps SET status = 'Active' WHERE tenant_id = ? AND status = 'Trial'")->execute([$tenantId]);
            } elseif ($subStatus === 'trialing') {
                $pdo->prepare("UPDATE tenant_apps SET status = 'Trial' WHERE tenant_id = ? AND status = 'Active'")->execute([$tenantId]);
            }

            echo json_encode([
                "success" => true,
                "message" => "Tenant trial & subscription state updated.",
                "data" => evaluateTenantTrialState($pdo, $tenantId),
            ]);
            exit();
        }

        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Unsupported action."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
?>
