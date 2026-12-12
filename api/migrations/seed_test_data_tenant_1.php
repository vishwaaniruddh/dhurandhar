<?php
// seed_test_data_tenant_1.php - Rich seed dataset for Tenant 1 (newaniruddh7@gmail.com)
require_once __DIR__ . '/../core/db.php';

try {
    $tenant_id = 1;

    // Verify tenant exists
    $tCheck = $pdo->prepare("SELECT * FROM tenants WHERE id = ?");
    $tCheck->execute([$tenant_id]);
    $tenant = $tCheck->fetch(PDO::FETCH_ASSOC);

    if (!$tenant) {
        die("Tenant 1 not found.\n");
    }

    echo "Seeding test data for Tenant #{$tenant_id} ({$tenant['name']})...\n";

    // --------------------------------------------------------------------------
    // 1. SEED USERS (Sales Associates & Managers)
    // --------------------------------------------------------------------------
    $newUsers = [
        [
            'first_name' => 'Priya',
            'last_name' => 'Sharma',
            'email' => 'priya.sharma@sars.test',
            'contact' => '+91 98765 43210',
            'gender' => 'Female',
            'address' => 'Andheri East, Mumbai, India',
            'role' => 'Sales Associate'
        ],
        [
            'first_name' => 'Rohan',
            'last_name' => 'Verma',
            'email' => 'rohan.verma@sars.test',
            'contact' => '+91 98234 56789',
            'gender' => 'Male',
            'address' => 'Koramangala, Bangalore, India',
            'role' => 'Sales Associate'
        ],
        [
            'first_name' => 'David',
            'last_name' => 'Chen',
            'email' => 'david.chen@sars.test',
            'contact' => '+1 415 555 0192',
            'gender' => 'Male',
            'address' => 'Market Street, San Francisco, CA',
            'role' => 'Manager'
        ],
        [
            'first_name' => 'Sarah',
            'last_name' => 'Connor',
            'email' => 'sarah.connor@sars.test',
            'contact' => '+44 20 7946 0912',
            'gender' => 'Female',
            'address' => 'Canary Wharf, London, UK',
            'role' => 'Sales Associate'
        ]
    ];

    $hashedPassword = password_hash('password123', PASSWORD_BCRYPT);
    $userStmt = $pdo->prepare("
        INSERT INTO users (first_name, last_name, email, contact, gender, address, password, role, is_first_login, tenant_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    ");
    $appStmt = $pdo->prepare("INSERT IGNORE INTO user_apps (user_id, app_id, tenant_id) VALUES (?, ?, ?)");

    $seededUserIds = [];
    foreach ($newUsers as $u) {
        $check = $pdo->prepare("SELECT id FROM users WHERE email = ? AND tenant_id = ?");
        $check->execute([$u['email'], $tenant_id]);
        $existingId = $check->fetchColumn();

        if ($existingId) {
            $seededUserIds[$u['first_name'] . ' ' . $u['last_name']] = intval($existingId);
            echo "  User {$u['first_name']} {$u['last_name']} already exists (#{$existingId})\n";
        } else {
            $userStmt->execute([
                $u['first_name'],
                $u['last_name'],
                $u['email'],
                $u['contact'],
                $u['gender'],
                $u['address'],
                $hashedPassword,
                $u['role'],
                $tenant_id
            ]);
            $uid = intval($pdo->lastInsertId());
            $seededUserIds[$u['first_name'] . ' ' . $u['last_name']] = $uid;

            // Grant crm and hrms apps
            $appStmt->execute([$uid, 'crm', $tenant_id]);
            $appStmt->execute([$uid, 'hrms', $tenant_id]);
            echo "  Created User: {$u['first_name']} {$u['last_name']} (#{$uid}) - {$u['role']}\n";
        }
    }

    // --------------------------------------------------------------------------
    // 2. SEED ACTIVE PIPELINE LEADS (New, Contacted, Qualified, Unassigned & Assigned)
    // --------------------------------------------------------------------------
    $leadsToSeed = [
        // UNASSIGNED LEADS (For testing Auto-Delegation & Manual Delegation)
        [
            'name' => 'Acme Cloud Solutions',
            'email' => 'sales@acmecloud.io',
            'contact_number' => '+1 415 890 1234',
            'source' => 'Website',
            'territory' => 'North America (West)',
            'status' => 'New',
            'value' => 24500.00,
            'agent' => 'Unassigned',
            'delegation_status' => 'None',
            'lead_score' => 85,
            'tags' => 'Enterprise, SaaS, High Priority',
            'remarks' => 'Inbound inquiry requesting enterprise demo for 200 seat cloud deployment.'
        ],
        [
            'name' => 'Nexis BioTech Labs',
            'email' => 'contact@nexisbio.de',
            'contact_number' => '+49 30 123456',
            'source' => 'Google Ads',
            'territory' => 'Europe & UK (EMEA)',
            'status' => 'New',
            'value' => 18000.00,
            'agent' => 'Unassigned',
            'delegation_status' => 'None',
            'lead_score' => 78,
            'tags' => 'BioTech, Compliance, Inbound',
            'remarks' => 'European lab looking for compliance & workflow tracking solution.'
        ],
        [
            'name' => 'Quantum FinTech Global',
            'email' => 'procure@quantumfin.sg',
            'contact_number' => '+65 6789 0123',
            'source' => 'Web-to-Lead',
            'territory' => 'Asia-Pacific & India (APAC)',
            'status' => 'New',
            'value' => 42000.00,
            'agent' => 'Unassigned',
            'delegation_status' => 'None',
            'lead_score' => 92,
            'tags' => 'Finance, Hot Deal, Urgent',
            'remarks' => 'Submitted via web form. Needs immediate proposal for payment automation.'
        ],

        // CONTACTED LEADS
        [
            'name' => 'Starlight Logistics Corp',
            'email' => 'ops@starlightlog.com',
            'contact_number' => '+1 212 555 7890',
            'source' => 'LinkedIn',
            'territory' => 'North America (East)',
            'status' => 'Contacted',
            'value' => 15000.00,
            'agent' => 'Priya Sharma',
            'delegation_status' => 'Accepted',
            'lead_score' => 65,
            'tags' => 'Logistics, Mid-Market',
            'remarks' => 'Initial discovery call held. Scheduling deep-dive technical demo.'
        ],
        [
            'name' => 'Apex Retail Systems',
            'email' => 'contact@apexretail.in',
            'contact_number' => '+91 22 2456 7890',
            'source' => 'Referral',
            'territory' => 'Asia-Pacific & India (APAC)',
            'status' => 'Contacted',
            'value' => 9500.00,
            'agent' => 'Vishal Yadav',
            'delegation_status' => 'Accepted',
            'lead_score' => 58,
            'tags' => 'Retail, POS, Referral',
            'remarks' => 'Referred by existing client. Needs multi-store inventory sync.'
        ],
        [
            'name' => 'BlueWave Telecom UK',
            'email' => 'infrastructure@bluewave.co.uk',
            'contact_number' => '+44 20 8912 3456',
            'source' => 'Trade Show',
            'territory' => 'Europe & UK (EMEA)',
            'status' => 'Contacted',
            'value' => 31000.00,
            'agent' => 'Sarah Connor',
            'delegation_status' => 'Accepted',
            'lead_score' => 72,
            'tags' => 'Telecom, Infrastructure',
            'remarks' => 'Met at London Tech Summit. Exploring annual enterprise contract.'
        ],

        // QUALIFIED / NEGOTIATION LEADS
        [
            'name' => 'Horizon Health Technologies',
            'email' => 'it-procure@horizonhealth.org',
            'contact_number' => '+1 206 555 4321',
            'source' => 'Cold Call',
            'territory' => 'North America (West)',
            'status' => 'Qualified',
            'value' => 36000.00,
            'agent' => 'Alex Lee',
            'delegation_status' => 'Accepted',
            'lead_score' => 88,
            'tags' => 'Healthcare, High Priority, Contract Sent',
            'remarks' => 'Proposal approved by VP IT. Contract currently under legal review.'
        ],
        [
            'name' => 'Vanguard Renewable Energy',
            'email' => 'exec@vanguardrenew.com',
            'contact_number' => '+1 617 555 9012',
            'source' => 'Website',
            'territory' => 'North America (East)',
            'status' => 'Qualified',
            'value' => 55000.00,
            'agent' => 'Emily Davis',
            'delegation_status' => 'Accepted',
            'lead_score' => 95,
            'tags' => 'CleanTech, Enterprise, Board Approval',
            'remarks' => 'Final presentation scheduled for upcoming board meeting on Tuesday.'
        ],
        [
            'name' => 'Zenith Media Group',
            'email' => 'finance@zenithmedia.in',
            'contact_number' => '+91 11 4123 4567',
            'source' => 'Google Ads',
            'territory' => 'Asia-Pacific & India (APAC)',
            'status' => 'Qualified',
            'value' => 22500.00,
            'agent' => 'Rohan Verma',
            'delegation_status' => 'Accepted',
            'lead_score' => 70,
            'tags' => 'Media, Multi-User',
            'remarks' => 'Selected product tier. Reviewing custom field requirements.'
        ],
        [
            'name' => 'Matrix Cyber Defense',
            'email' => 'security@matrixdefense.com',
            'contact_number' => '+1 408 555 6789',
            'source' => 'Referral',
            'territory' => 'North America (West)',
            'status' => 'Qualified',
            'value' => 28000.00,
            'agent' => 'Aniruddh Vishwakarma',
            'delegation_status' => 'Accepted',
            'lead_score' => 82,
            'tags' => 'Security, Direct Referral',
            'remarks' => 'Executive sponsor committed. Finalizing discount and payment schedule.'
        ]
    ];

    $leadIns = $pdo->prepare("
        INSERT INTO leads 
        (name, email, contact_number, source, territory, status, value, agent, delegation_status, lead_score, tags, remarks, tenant_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $actIns = $pdo->prepare("
        INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
        VALUES (?, ?, ?, ?, ?)
    ");

    foreach ($leadsToSeed as $ld) {
        // Prevent exact duplicate insertion if re-run
        $chkLead = $pdo->prepare("SELECT id FROM leads WHERE email = ? AND tenant_id = ? AND is_deleted = 0");
        $chkLead->execute([$ld['email'], $tenant_id]);
        $existingLeadId = $chkLead->fetchColumn();

        if ($existingLeadId) {
            echo "  Lead {$ld['name']} already exists (#{$existingLeadId})\n";
            continue;
        }

        $leadIns->execute([
            $ld['name'],
            $ld['email'],
            $ld['contact_number'],
            $ld['source'],
            $ld['territory'],
            $ld['status'],
            $ld['value'],
            $ld['agent'],
            $ld['delegation_status'],
            $ld['lead_score'],
            $ld['tags'],
            $ld['remarks'],
            $tenant_id
        ]);
        $leadId = intval($pdo->lastInsertId());

        // Log initial activity
        $actIns->execute([
            $leadId,
            $ld['agent'] !== 'Unassigned' ? $ld['agent'] : 'System Ingestion',
            'Note',
            "Lead created via {$ld['source']} in region {$ld['territory']}. Score: {$ld['lead_score']}.",
            $tenant_id
        ]);

        if ($ld['status'] !== 'New') {
            $actIns->execute([
                $leadId,
                $ld['agent'],
                'Call',
                "Discovery consultation completed. Client confirmed project scope and allocated budget.",
                $tenant_id
            ]);
        }

        echo "  Created Lead: {$ld['name']} (#{$leadId}) - Status: {$ld['status']} - \${$ld['value']} (Agent: {$ld['agent']})\n";
    }

    // --------------------------------------------------------------------------
    // 3. SEED CLOSED WON DEALS & SALES (With Converted Accounts, Contacts & Payments)
    // --------------------------------------------------------------------------
    $salesDeals = [
        [
            'lead_name' => 'CloudScale Infrastructure Ltd',
            'email' => 'finance@cloudscale.net',
            'phone' => '+1 415 780 4321',
            'deal_value' => 45000.00,
            'received' => 45000.00,
            'agent' => 'Vishal Yadav',
            'territory' => 'North America (West)',
            'company_name' => 'CloudScale Infrastructure Ltd',
            'industry' => 'Cloud Hosting & DevOps',
            'contact_first' => 'Marcus',
            'contact_last' => 'Vance',
            'contact_title' => 'VP of Engineering',
            'payment_method' => 'Wire Transfer',
            'payment_ref' => 'WT-2026-98124',
            'payment_date' => '2026-10-15',
            'remarks' => 'Annual enterprise license with 24/7 dedicated SLA support.'
        ],
        [
            'lead_name' => 'Silverline Logistics Inc',
            'email' => 'accounting@silverlinelog.com',
            'phone' => '+1 312 555 8920',
            'deal_value' => 28500.00,
            'received' => 28500.00,
            'agent' => 'Alex Lee',
            'territory' => 'North America (East)',
            'company_name' => 'Silverline Logistics Inc',
            'industry' => 'Freight & Supply Chain',
            'contact_first' => 'Elena',
            'contact_last' => 'Rostova',
            'contact_title' => 'Chief Operating Officer',
            'payment_method' => 'Bank Transfer',
            'payment_ref' => 'ACH-884210',
            'payment_date' => '2026-10-20',
            'remarks' => 'Custom fleet dispatch integration package fully deployed.'
        ],
        [
            'lead_name' => 'Aura Health Analytics',
            'email' => 'dr.arthur@aurahealth.org',
            'phone' => '+1 617 555 4410',
            'deal_value' => 62000.00,
            'received' => 62000.00,
            'agent' => 'Emily Davis',
            'territory' => 'North America (East)',
            'company_name' => 'Aura Health Analytics',
            'industry' => 'Healthcare & Diagnostics',
            'contact_first' => 'Arthur',
            'contact_last' => 'Pendelton',
            'contact_title' => 'Chief Medical Officer',
            'payment_method' => 'Direct Deposit',
            'payment_ref' => 'DEP-441092',
            'payment_date' => '2026-10-25',
            'remarks' => 'Enterprise HIPAA-compliant analytics platform onboarding completed.'
        ],
        [
            'lead_name' => 'OmniCorp Global Financial',
            'email' => 'procure@omnicorp-finance.com',
            'phone' => '+1 212 555 0199',
            'deal_value' => 80000.00,
            'received' => 80000.00,
            'agent' => 'Aniruddh Vishwakarma',
            'territory' => 'North America (East)',
            'company_name' => 'OmniCorp Global Financial',
            'industry' => 'Banking & Asset Management',
            'contact_first' => 'Sophia',
            'contact_last' => 'Sterling',
            'contact_title' => 'Head of Strategic Procurement',
            'payment_method' => 'Swift Wire',
            'payment_ref' => 'SWIFT-770311',
            'payment_date' => '2026-10-28',
            'remarks' => 'Multi-branch core banking CRM implementation contract.'
        ],
        [
            'lead_name' => 'Pulse Robotics & Automation',
            'email' => 'k.takahashi@pulserobotics.jp',
            'phone' => '+81 3 5555 8899',
            'deal_value' => 34000.00,
            'received' => 17000.00,
            'agent' => 'Priya Sharma',
            'territory' => 'Asia-Pacific & India (APAC)',
            'company_name' => 'Pulse Robotics & Automation',
            'industry' => 'Industrial Robotics',
            'contact_first' => 'Kenji',
            'contact_last' => 'Takahashi',
            'contact_title' => 'Director of Technology',
            'payment_method' => 'Credit Card',
            'payment_ref' => 'STRIPE-PI-99302',
            'payment_date' => '2026-10-29',
            'remarks' => '50% upfront payment received for robotics telemetry integration.'
        ]
    ];

    $accIns = $pdo->prepare("
        INSERT INTO accounts 
        (tenant_id, name, industry, email, phone, status, created_by)
        VALUES (?, ?, ?, ?, ?, 'Customer', ?)
    ");
    $cntIns = $pdo->prepare("
        INSERT INTO contacts 
        (tenant_id, account_id, first_name, last_name, email, phone, job_title, is_primary_contact, status, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'Active', ?)
    ");
    $dealIns = $pdo->prepare("
        INSERT INTO leads 
        (name, email, contact_number, source, territory, status, value, sales_status, received_payment, payment_status, payment_method, transaction_reference, payment_date, finalization_remarks, agent, delegation_status, is_converted, converted_at, converted_by, account_id, contact_id, company_name, lead_score, tags, remarks, tenant_id)
        VALUES (?, ?, ?, 'Website', ?, 'Closed', ?, 'Completed', ?, ?, ?, ?, ?, ?, ?, 'Accepted', 1, NOW(), ?, ?, ?, ?, 100, 'Won Deal, Converted, Client', ?, ?)
    ");
    $payIns = $pdo->prepare("
        INSERT INTO lead_payments 
        (lead_id, amount, payment_method, transaction_reference, payment_date, remarks, tenant_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ");

    foreach ($salesDeals as $sd) {
        $chkSale = $pdo->prepare("SELECT id FROM leads WHERE email = ? AND tenant_id = ? AND is_deleted = 0");
        $chkSale->execute([$sd['email'], $tenant_id]);
        $existingSaleId = $chkSale->fetchColumn();

        if ($existingSaleId) {
            echo "  Sale {$sd['company_name']} already exists (#{$existingSaleId})\n";
            continue;
        }

        // 1. Create linked Account
        $accIns->execute([
            $tenant_id,
            $sd['company_name'],
            $sd['industry'],
            $sd['email'],
            $sd['phone'],
            $sd['agent']
        ]);
        $accId = intval($pdo->lastInsertId());

        // 2. Create linked Contact
        $cntIns->execute([
            $tenant_id,
            $accId,
            $sd['contact_first'],
            $sd['contact_last'],
            $sd['email'],
            $sd['phone'],
            $sd['contact_title'],
            $sd['agent']
        ]);
        $cntId = intval($pdo->lastInsertId());

        // 3. Create Won Deal record in leads table
        $paymentStatus = ($sd['received'] >= $sd['deal_value']) ? 'Paid' : 'Partial';

        $dealIns->execute([
            $sd['lead_name'],
            $sd['email'],
            $sd['phone'],
            $sd['territory'],
            $sd['deal_value'],
            $sd['received'],
            $paymentStatus,
            $sd['payment_method'],
            $sd['payment_ref'],
            $sd['payment_date'],
            $sd['remarks'],
            $sd['agent'],
            $sd['agent'],
            $accId,
            $cntId,
            $sd['company_name'],
            $sd['remarks'],
            $tenant_id
        ]);
        $dealId = intval($pdo->lastInsertId());

        // 4. Create Payment ledger entry
        if ($sd['received'] > 0) {
            $payIns->execute([
                $dealId,
                $sd['received'],
                $sd['payment_method'],
                $sd['payment_ref'],
                $sd['payment_date'],
                "Initial contract payment ({$paymentStatus})",
                $tenant_id
            ]);
        }

        // 5. Activity log
        $actIns->execute([
            $dealId,
            $sd['agent'],
            'Lead Converted',
            "Deal finalized and closed-won by {$sd['agent']}. Received payment of \${$sd['received']} via {$sd['payment_method']}.",
            $tenant_id
        ]);

        echo "  Created Closed-Won Sale: {$sd['company_name']} (#{$dealId}) - Value: \${$sd['deal_value']} (Received: \${$sd['received']}, Agent: {$sd['agent']})\n";
    }

    echo "\nTest dataset seeding completed successfully for Tenant 1!\n";

} catch (Exception $e) {
    echo "Error during seeding: " . $e->getMessage() . "\n";
    exit(1);
}

