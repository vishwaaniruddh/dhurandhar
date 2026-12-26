<?php
// SaaS Trial, Onboarding & Bundle Pricing Helper (MySQL + MariaDB compatible)

if (!function_exists('ensureColumnExistsSafe')) {
    function ensureColumnExistsSafe($pdo, $table, $column, $definition) {
        try {
            $chk = $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$column'");
            if (!$chk || !$chk->fetch()) {
                $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
            }
        } catch (\Throwable $e) {
            error_log("ensureColumnExistsSafe($table.$column): " . $e->getMessage());
        }
    }
}

if (!function_exists('ensureSaaSTrialSchema')) {
    function ensureSaaSTrialSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            // 1. Exact Trial & Lifecycle columns on tenants
            $tenantCols = [
                'trial_start_date' => 'DATETIME NULL DEFAULT NULL',
                'trial_end_date' => 'DATETIME NULL DEFAULT NULL',
                'trial_onboard' => 'TINYINT(1) NOT NULL DEFAULT 0',
                'trial_onboarded_at' => 'DATETIME NULL DEFAULT NULL',
                'trial_onboard_steps' => 'TEXT NULL',
                'subscription_status' => "VARCHAR(32) NOT NULL DEFAULT 'active'",
                'plan_tier' => "VARCHAR(40) NOT NULL DEFAULT 'custom'",
                'trial_user_limit' => 'INT NULL DEFAULT NULL',
                'signup_source' => "VARCHAR(32) NOT NULL DEFAULT 'superadmin'",
                'billing_cycle' => "VARCHAR(16) NOT NULL DEFAULT 'Monthly'",
                'company_size' => 'VARCHAR(32) NULL DEFAULT NULL',
                'industry' => 'VARCHAR(80) NULL DEFAULT NULL',
                'utm_source' => 'VARCHAR(80) NULL DEFAULT NULL',
                'utm_medium' => 'VARCHAR(80) NULL DEFAULT NULL',
                'utm_campaign' => 'VARCHAR(80) NULL DEFAULT NULL',
            ];
            foreach ($tenantCols as $col => $def) {
                ensureColumnExistsSafe($pdo, 'tenants', $col, $def);
            }

            ensureColumnExistsSafe($pdo, 'tenant_apps', 'plan_id', 'INT NULL DEFAULT NULL');
            ensureColumnExistsSafe($pdo, 'tenant_apps', 'status', "VARCHAR(32) NOT NULL DEFAULT 'Active'");
            ensureColumnExistsSafe($pdo, 'tenant_apps', 'billing_start_date', 'DATE NULL DEFAULT NULL');

            // 2. Superadmin-controlled Global Trial Settings
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS saas_trial_config (
                    id INT PRIMARY KEY DEFAULT 1,
                    self_serve_enabled TINYINT(1) NOT NULL DEFAULT 1,
                    public_trial_visible TINYINT(1) NOT NULL DEFAULT 0,
                    public_pricing_visible TINYINT(1) NOT NULL DEFAULT 0,
                    default_trial_days INT NOT NULL DEFAULT 14,
                    default_trial_user_limit INT NOT NULL DEFAULT 5,
                    default_trial_apps VARCHAR(255) NOT NULL DEFAULT 'crm,hrms,inventory,accounting,servicedesk',
                    require_email_otp TINYINT(1) NOT NULL DEFAULT 0,
                    auto_seed_starter_data TINYINT(1) NOT NULL DEFAULT 1,
                    enforce_readonly_on_expiry TINYINT(1) NOT NULL DEFAULT 1,
                    promo_badge_text VARCHAR(160) NULL DEFAULT '14-Day Free Trial — Full ERP Access, No Credit Card',
                    default_apk_url VARCHAR(255) NULL DEFAULT 'https://workforce.sarsspl.com/api/uploads/releases/dhurandhar.apk',
                    support_email VARCHAR(160) NULL DEFAULT 'support@sarsspl.com',
                    support_whatsapp VARCHAR(40) NULL DEFAULT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            ensureColumnExistsSafe($pdo, 'saas_trial_config', 'public_trial_visible', 'TINYINT(1) NOT NULL DEFAULT 0');
            ensureColumnExistsSafe($pdo, 'saas_trial_config', 'public_pricing_visible', 'TINYINT(1) NOT NULL DEFAULT 0');

            // Auto-heal any legacy 'Array' entries written into user_apps / tenant_apps
            try {
                $pdo->exec("DELETE FROM user_apps WHERE LOWER(app_id) = 'array' OR TRIM(app_id) = ''");
                $pdo->exec("DELETE FROM tenant_apps WHERE LOWER(app_id) = 'array' OR TRIM(app_id) = ''");
            } catch (\Throwable $e) {}

            $cfgCnt = intval($pdo->query("SELECT COUNT(*) FROM saas_trial_config WHERE id = 1")->fetchColumn());
            if ($cfgCnt === 0) {
                $pdo->prepare("
                    INSERT INTO saas_trial_config
                        (id, self_serve_enabled, default_trial_days, default_trial_user_limit, default_trial_apps,
                         require_email_otp, auto_seed_starter_data, enforce_readonly_on_expiry, promo_badge_text,
                         default_apk_url, support_email)
                    VALUES (1, 1, 14, 5, 'crm,hrms,inventory,accounting,servicedesk', 0, 1, 1,
                            '14-Day Free Trial — All 5 ERP Apps Unlocked, No Credit Card Required',
                            'https://workforce.sarsspl.com/api/uploads/releases/dhurandhar.apk', 'support@sarsspl.com')
                ")->execute();
            }

            // 3. Public Signup OTP / Rate-limit Log
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS saas_signup_otps (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    email VARCHAR(190) NOT NULL,
                    otp_code VARCHAR(12) NOT NULL,
                    ip_address VARCHAR(64) NULL,
                    expires_at DATETIME NOT NULL,
                    verified_at DATETIME NULL DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_sso_email_created (email, created_at),
                    INDEX idx_sso_ip_created (ip_address, created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            // 4. All-in-One Bundle Pricing Tiers (Editable in Superadmin)
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS saas_bundle_plans (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tier_key VARCHAR(40) NOT NULL UNIQUE,
                    plan_name VARCHAR(100) NOT NULL,
                    tagline VARCHAR(200) NULL,
                    monthly_price_inr DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    yearly_price_inr DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    monthly_price_usd DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    yearly_price_usd DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    included_users INT NOT NULL DEFAULT 5,
                    extra_user_fee_inr DECIMAL(10,2) NOT NULL DEFAULT 199.00,
                    extra_user_fee_usd DECIMAL(10,2) NOT NULL DEFAULT 3.00,
                    included_apps VARCHAR(255) NOT NULL DEFAULT 'crm,hrms,inventory,accounting,servicedesk',
                    features_json TEXT NULL,
                    is_recommended TINYINT(1) NOT NULL DEFAULT 0,
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    sort_order INT NOT NULL DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");

            $bundleCnt = intval($pdo->query("SELECT COUNT(*) FROM saas_bundle_plans")->fetchColumn());
            if ($bundleCnt === 0) {
                $seedBundles = [
                    [
                        'starter', 'Starter ERP', 'Essential CRM, HRMS, Attendance & Billing for small teams',
                        1999, 1599, 29, 23, 5, 249, 4,
                        'crm,hrms,inventory,accounting,servicedesk',
                        json_encode(['All 5 Core ERP Apps Included', 'Up to 5 Team Seats Included', 'Android Mobile App + Live GPS', '14-Day Full-Feature Free Trial', '30-Day GPS Trail Retention', 'Standard Email Support']),
                        0, 1
                    ],
                    [
                        'growth', 'Growth ERP', 'Complete Workforce, Field Sales, Shifts, OT & Accounting Suite',
                        4999, 3999, 69, 55, 15, 199, 3,
                        'crm,hrms,inventory,accounting,servicedesk',
                        json_encode(['Everything in Starter', 'Up to 15 Team Seats Included', 'Multi-Shift Roster & Subjective OT Rates', 'Excel Bulk Operations & Custom Reports', '90-Day GPS Trail Retention', 'WebRTC Audio/Video Calls & Team Chat']),
                        1, 2
                    ],
                    [
                        'scale', 'Scale / Enterprise', 'High-volume operations with priority SLA & deep analytics',
                        11999, 9599, 149, 119, 50, 149, 2,
                        'crm,hrms,inventory,accounting,servicedesk',
                        json_encode(['Everything in Growth', 'Up to 50 Team Seats Included', '365-Day GPS History & Fleet Reports', 'Dedicated Onboarding & Migration Support', 'Custom Roles, Branches & 2FA Policies', 'Priority WhatsApp & SLA Support']),
                        0, 3
                    ],
                ];
                $insB = $pdo->prepare("
                    INSERT INTO saas_bundle_plans
                        (tier_key, plan_name, tagline, monthly_price_inr, yearly_price_inr, monthly_price_usd, yearly_price_usd,
                         included_users, extra_user_fee_inr, extra_user_fee_usd, included_apps, features_json, is_recommended, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                foreach ($seedBundles as $b) {
                    $insB->execute($b);
                }
            }
        } catch (\Throwable $e) {
            error_log('ensureSaaSTrialSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getSaasTrialConfig')) {
    function getSaasTrialConfig($pdo) {
        ensureSaaSTrialSchema($pdo);
        $row = $pdo->query("SELECT * FROM saas_trial_config WHERE id = 1 LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return [
                'self_serve_enabled' => true,
                'public_trial_visible' => false,
                'public_pricing_visible' => false,
                'default_trial_days' => 14,
                'default_trial_user_limit' => 5,
                'default_trial_apps' => ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'],
                'require_email_otp' => false,
                'auto_seed_starter_data' => true,
                'enforce_readonly_on_expiry' => true,
                'promo_badge_text' => '14-Day Free Trial — Full ERP Access, No Credit Card',
                'default_apk_url' => 'https://workforce.sarsspl.com/api/uploads/releases/dhurandhar.apk',
                'support_email' => 'support@sarsspl.com',
                'support_whatsapp' => '',
            ];
        }
        $appsArr = array_values(array_filter(array_map('trim', explode(',', (string)($row['default_trial_apps'] ?? 'crm,hrms')))));
        return [
            'self_serve_enabled' => !empty($row['self_serve_enabled']),
            'public_trial_visible' => !empty($row['public_trial_visible']),
            'public_pricing_visible' => !empty($row['public_pricing_visible']),
            'default_trial_days' => max(1, intval($row['default_trial_days'] ?? 14)),
            'default_trial_user_limit' => max(1, intval($row['default_trial_user_limit'] ?? 5)),
            'default_trial_apps' => $appsArr ?: ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'],
            'require_email_otp' => !empty($row['require_email_otp']),
            'auto_seed_starter_data' => !empty($row['auto_seed_starter_data']),
            'enforce_readonly_on_expiry' => !empty($row['enforce_readonly_on_expiry']),
            'promo_badge_text' => (string)($row['promo_badge_text'] ?? ''),
            'default_apk_url' => (string)($row['default_apk_url'] ?? ''),
            'support_email' => (string)($row['support_email'] ?? ''),
            'support_whatsapp' => (string)($row['support_whatsapp'] ?? ''),
        ];
    }
}

if (!function_exists('getBundlePlans')) {
    function getBundlePlans($pdo, $activeOnly = true) {
        ensureSaaSTrialSchema($pdo);
        $sql = "SELECT * FROM saas_bundle_plans" . ($activeOnly ? " WHERE is_active = 1" : "") . " ORDER BY sort_order ASC, monthly_price_inr ASC";
        $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($rows as &$r) {
            $r['id'] = intval($r['id']);
            $r['monthly_price_inr'] = floatval($r['monthly_price_inr']);
            $r['yearly_price_inr'] = floatval($r['yearly_price_inr']);
            $r['monthly_price_usd'] = floatval($r['monthly_price_usd']);
            $r['yearly_price_usd'] = floatval($r['yearly_price_usd']);
            $r['included_users'] = intval($r['included_users']);
            $r['extra_user_fee_inr'] = floatval($r['extra_user_fee_inr']);
            $r['extra_user_fee_usd'] = floatval($r['extra_user_fee_usd']);
            $r['is_recommended'] = !empty($r['is_recommended']);
            $r['is_active'] = !empty($r['is_active']);
            $r['sort_order'] = intval($r['sort_order']);
            $r['included_apps_list'] = array_values(array_filter(array_map('trim', explode(',', (string)($r['included_apps'] ?? '')))));
            $decoded = json_decode((string)($r['features_json'] ?? '[]'), true);
            $r['features'] = is_array($decoded) ? $decoded : [];
        }
        unset($r);
        return $rows;
    }
}

if (!function_exists('seedDefaultModulePricingPlans')) {
    function seedDefaultModulePricingPlans($pdo) {
        $defaults = [
            'hrms' => [
                ['Starter', 1199, 5, 129, 'Monthly'],
                ['Growth', 2499, 15, 99, 'Monthly'],
                ['Annual Pro', 11990, 5, 1190, 'Yearly'],
            ],
            'crm' => [
                ['Starter', 999, 5, 199, 'Monthly'],
                ['Growth', 2299, 15, 149, 'Monthly'],
                ['Annual Pro', 9990, 5, 1890, 'Yearly'],
            ],
            'inventory' => [
                ['Starter', 999, 5, 149, 'Monthly'],
                ['Growth', 1999, 15, 119, 'Monthly'],
            ],
            'accounting' => [
                ['Starter', 999, 5, 149, 'Monthly'],
                ['Growth', 1999, 15, 119, 'Monthly'],
            ],
            'servicedesk' => [
                ['Starter', 799, 5, 149, 'Monthly'],
                ['Growth', 1599, 15, 119, 'Monthly'],
            ],
        ];
        $inserted = 0;
        $chk = $pdo->prepare("SELECT COUNT(*) FROM app_subscription_plans WHERE app_id = ? AND is_active = 1");
        $ins = $pdo->prepare("INSERT INTO app_subscription_plans (app_id, plan_name, base_fee, included_users, additional_user_fee, billing_cycle, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)");
        foreach ($defaults as $appId => $plans) {
            $chk->execute([$appId]);
            if (intval($chk->fetchColumn()) === 0) {
                foreach ($plans as $p) {
                    $ins->execute([$appId, $p[0], $p[1], $p[2], $p[3], $p[4]]);
                    $inserted++;
                }
            }
        }
        return $inserted;
    }
}

if (!function_exists('evaluateTenantTrialState')) {
    function evaluateTenantTrialState($pdo, $tenant_id) {
        ensureSaaSTrialSchema($pdo);
        $tid = intval($tenant_id ?: 0);
        if ($tid <= 0) return null;

        $stmt = $pdo->prepare("
            SELECT id, name, is_deleted, trial_start_date, trial_end_date, trial_onboard, trial_onboarded_at,
                   trial_onboard_steps, subscription_status, plan_tier, trial_user_limit, signup_source, billing_cycle
            FROM tenants WHERE id = ? LIMIT 1
        ");
        $stmt->execute([$tid]);
        $t = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$t) return null;

        $cfg = getSaasTrialConfig($pdo);
        $status = strtolower(trim((string)($t['subscription_status'] ?: 'active')));
        $endDt = !empty($t['trial_end_date']) ? strtotime((string)$t['trial_end_date']) : null;
        $now = time();

        $daysLeft = null;
        $isExpired = false;
        if ($endDt !== null && $endDt !== false) {
            $diffSecs = $endDt - $now;
            $daysLeft = max(0, intval(ceil($diffSecs / 86400)));
            if ($diffSecs <= 0 && in_array($status, ['trialing', 'expired'], true)) {
                $isExpired = true;
                if ($status === 'trialing') {
                    $status = 'expired';
                    try {
                        $pdo->prepare("UPDATE tenants SET subscription_status = 'expired' WHERE id = ? AND subscription_status = 'trialing'")
                            ->execute([$tid]);
                    } catch (\Throwable $e) {}
                }
            }
        } elseif ($status === 'expired') {
            $isExpired = true;
            $daysLeft = 0;
        }

        $uCntStmt = $pdo->prepare("SELECT COUNT(*) FROM users WHERE tenant_id = ? AND COALESCE(is_active, 1) = 1");
        $uCntStmt->execute([$tid]);
        $activeUsers = intval($uCntStmt->fetchColumn());

        $steps = json_decode((string)($t['trial_onboard_steps'] ?? '{}'), true);
        if (!is_array($steps)) $steps = [];

        return [
            'tenant_id' => $tid,
            'subscription_status' => $status,
            'plan_tier' => (string)($t['plan_tier'] ?: 'custom'),
            'trial_start_date' => $t['trial_start_date'],
            'trial_end_date' => $t['trial_end_date'],
            'trial_onboard' => intval($t['trial_onboard'] ?? 0) === 1,
            'trial_onboarded_at' => $t['trial_onboarded_at'],
            'trial_onboard_steps' => $steps,
            'trial_days_left' => $daysLeft,
            'is_trial_expired' => $isExpired,
            'is_readonly' => ($isExpired && !empty($cfg['enforce_readonly_on_expiry'])),
            'trial_user_limit' => $t['trial_user_limit'] !== null ? intval($t['trial_user_limit']) : null,
            'active_users_count' => $activeUsers,
            'signup_source' => (string)($t['signup_source'] ?: 'superadmin'),
            'billing_cycle' => (string)($t['billing_cycle'] ?: 'Monthly'),
        ];
    }
}

if (!function_exists('seedTrialTenantStarterData')) {
    function seedTrialTenantStarterData($pdo, $tenant_id, $adminUserId, $firstName, $lastName, $email, $phone, $assignedApps = [], $includeDemoData = false) {
        $tid = intval($tenant_id);
        try {
            // 1. Default Lead Sources
            $lsChk = $pdo->prepare("SELECT COUNT(*) FROM lead_sources WHERE tenant_id = ?");
            $lsChk->execute([$tid]);
            if (intval($lsChk->fetchColumn()) === 0) {
                $insLs = $pdo->prepare("INSERT INTO lead_sources (name, tenant_id) VALUES (?, ?)");
                foreach (['Website', 'Referral', 'Cold Call', 'LinkedIn', 'Social Campaign'] as $src) {
                    $insLs->execute([$src, $tid]);
                }
            }
        } catch (\Throwable $e) {}

        try {
            // 2. Default HRMS Leave Types
            $ltChk = $pdo->prepare("SELECT COUNT(*) FROM hrms_leave_types WHERE tenant_id = ?");
            $ltChk->execute([$tid]);
            if (intval($ltChk->fetchColumn()) === 0) {
                $insLt = $pdo->prepare("INSERT INTO hrms_leave_types (name, default_days, tenant_id) VALUES (?, ?, ?)");
                foreach ([['Casual Leave', 12], ['Sick Leave', 10], ['Earned Leave', 18], ['Unpaid Leave', 30]] as $lt) {
                    $insLt->execute([$lt[0], $lt[1], $tid]);
                }
            }
        } catch (\Throwable $e) {}

        try {
            // 3. Default General Shift
            $shChk = $pdo->prepare("SELECT COUNT(*) FROM hrms_shifts WHERE tenant_id = ?");
            $shChk->execute([$tid]);
            if (intval($shChk->fetchColumn()) === 0) {
                $pdo->prepare("
                    INSERT INTO hrms_shifts (tenant_id, name, code, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, weekly_offs, is_night_shift, is_active)
                    VALUES (?, 'General Shift', 'GEN', '09:30:00', '18:30:00', 15, 4.50, 8.00, 'Sun', 0, 1)
                ")->execute([$tid]);
            }
        } catch (\Throwable $e) {}

        try {
            // 4. Default Departments
            $deptId = null;
            $dChk = $pdo->prepare("SELECT id FROM hrms_departments WHERE tenant_id = ? LIMIT 1");
            $dChk->execute([$tid]);
            $deptId = $dChk->fetchColumn();
            if (!$deptId) {
                $pdo->prepare("INSERT INTO hrms_departments (name, description, tenant_id) VALUES ('Operations & Admin', 'Default organization department', ?)")
                    ->execute([$tid]);
                $deptId = $pdo->lastInsertId();
            }

            if ($includeDemoData) {
                $pdo->prepare("INSERT INTO hrms_departments (name, description, tenant_id) VALUES ('Sales & Growth', 'Field and inside sales team', ?)")
                    ->execute([$tid]);
                if ($deptId) {
                    $pdo->prepare("INSERT INTO hrms_designations (name, department_id, tenant_id) VALUES ('Operations Manager', ?, ?)")
                        ->execute([$deptId, $tid]);
                }
                // Sample Lead if CRM selected
                if (in_array('crm', $assignedApps, true)) {
                    try {
                        $pdo->prepare("
                            INSERT INTO leads (name, email, contact, contact_number, company_name, source, status, value, remarks, tenant_id)
                            VALUES ('Aarav Mehta (Sample Lead)', 'aarav.demo@example.com', '+919800000001', '+919800000001', 'Horizon Logistics Pvt Ltd', 'Website', 'New', 85000, 'Sample trial lead — edit or convert to explore the CRM pipeline.', ?)
                        ")->execute([$tid]);
                    } catch (\Throwable $e) {}
                }
            }
        } catch (\Throwable $e) {}

        try {
            // 5. Sync Admin user into hrms_employees cleanly
            if (function_exists('syncUserToHRMS')) {
                syncUserToHRMS($pdo, $tid, $email, $firstName, $lastName, $phone, 'Other', $assignedApps, $adminUserId, true);
            }
        } catch (\Throwable $e) {}
    }
}
?>
