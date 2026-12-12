<?php
// delegation_engine.php - Enterprise Auto-Delegation & Sales Assignment Algorithm Engine
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/notification_helper.php';

/**
 * Retrieve or initialize auto-delegation settings for a tenant.
 */
function getAutoDelegationSettings($pdo, $tenant_id) {
    $tenant_id = intval($tenant_id ?: 1);
    try {
        $stmt = $pdo->prepare("SELECT * FROM auto_delegation_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tenant_id]);
        $settings = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$settings) {
            // Seed defaults
            $ins = $pdo->prepare("
                INSERT INTO auto_delegation_settings 
                (tenant_id, is_enabled, algorithm, auto_delegate_leads, auto_delegate_sales, auto_accept, max_active_cap)
                VALUES (?, 1, 'round_robin', 1, 1, 1, 0)
            ");
            $ins->execute([$tenant_id]);
            
            $stmt->execute([$tenant_id]);
            $settings = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        // Parse eligible agents
        if (!empty($settings['eligible_agents'])) {
            $decoded = json_decode($settings['eligible_agents'], true);
            $settings['eligible_agents_parsed'] = is_array($decoded) ? $decoded : array_filter(array_map('intval', explode(',', $settings['eligible_agents'])));
        } else {
            $settings['eligible_agents_parsed'] = [];
        }

        return $settings;
    } catch (Exception $e) {
        error_log("getAutoDelegationSettings error: " . $e->getMessage());
        return [
            'is_enabled' => 1,
            'algorithm' => 'round_robin',
            'auto_delegate_leads' => 1,
            'auto_delegate_sales' => 1,
            'auto_accept' => 1,
            'max_active_cap' => 0,
            'eligible_agents_parsed' => []
        ];
    }
}

/**
 * Fetch eligible active agents in tenant.
 */
function getEligibleDelegationAgents($pdo, $tenant_id, $settings = null) {
    $tenant_id = intval($tenant_id ?: 1);
    if (!$settings) {
        $settings = getAutoDelegationSettings($pdo, $tenant_id);
    }

    $eligibleIds = $settings['eligible_agents_parsed'] ?? [];

    if (!empty($eligibleIds)) {
        $placeholders = implode(',', array_fill(0, count($eligibleIds), '?'));
        $stmt = $pdo->prepare("
            SELECT u.id, u.first_name, u.last_name, u.email, u.role 
            FROM users u
            WHERE u.tenant_id = ?
              AND COALESCE(u.is_active, 1) = 1
              AND u.role IN ('Sales Associate', 'Manager', 'Admin')
              AND u.id IN ($placeholders)
            ORDER BY u.id ASC
        ");
        $params = array_merge([$tenant_id], $eligibleIds);
        $stmt->execute($params);
    } else {
        $stmt = $pdo->prepare("
            SELECT u.id, u.first_name, u.last_name, u.email, u.role 
            FROM users u
            WHERE u.tenant_id = ?
              AND COALESCE(u.is_active, 1) = 1
              AND u.role IN ('Sales Associate', 'Manager', 'Admin')
              AND (u.role IN ('Admin', 'Superadmin') OR EXISTS (SELECT 1 FROM user_apps ua WHERE ua.user_id = u.id AND ua.app_id = 'crm'))
            ORDER BY u.id ASC
        ");
        $stmt->execute([$tenant_id]);
    }

    $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $agents = [];
    foreach ($users as $u) {
        $name = trim($u['first_name'] . ' ' . $u['last_name']);
        if (empty($name)) {
            $name = $u['email'];
        }
        $u['full_name'] = $name;
        $agents[] = $u;
    }

    return $agents;
}

/**
 * Auto-delegate a Lead or Sales Deal based on the tenant's configured algorithm.
 *
 * @param PDO $pdo
 * @param int $tenant_id
 * @param int $leadId
 * @param string $entityType 'lead' or 'sale'
 * @param string $triggerSource E.g. 'Lead Creation', 'Web Form', 'CSV Import', 'Deal Conversion', 'Batch Engine'
 * @param bool $forceReassign If true, reassigns even if lead already has an agent
 * @return array|false Returns assignment details or false
 */
function autoDelegateLeadOrSale($pdo, $tenant_id, $leadId, $entityType = 'lead', $triggerSource = 'Auto-Engine', $forceReassign = false) {
    $tenant_id = intval($tenant_id ?: 1);
    $leadId = intval($leadId);

    if (!$leadId) {
        return false;
    }

    $settings = getAutoDelegationSettings($pdo, $tenant_id);

    // Check if auto-delegation is globally enabled
    if (empty($settings['is_enabled'])) {
        return false;
    }

    // Check entity-type specific toggle
    if ($entityType === 'lead' && empty($settings['auto_delegate_leads'])) {
        return false;
    }
    if ($entityType === 'sale' && empty($settings['auto_delegate_sales'])) {
        return false;
    }

    // Fetch lead details
    $chkStmt = $pdo->prepare("SELECT id, name, email, territory, agent, delegation_status, status, value, remarks FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
    $chkStmt->execute([$leadId, $tenant_id]);
    $lead = $chkStmt->fetch(PDO::FETCH_ASSOC);

    if (!$lead) {
        return false;
    }

    // If lead is already assigned and not forcing reassign, keep current agent
    $currentAgent = trim($lead['agent'] ?? '');
    if (!$forceReassign && !empty($currentAgent) && strtolower($currentAgent) !== 'unassigned') {
        return false;
    }

    $eligibleAgents = getEligibleDelegationAgents($pdo, $tenant_id, $settings);
    if (empty($eligibleAgents)) {
        return false;
    }

    $algorithm = $settings['algorithm'] ?? 'round_robin';
    $selectedAgent = null;
    $algorithmLabel = 'Round Robin';

    switch ($algorithm) {
        case 'load_balanced':
            $algorithmLabel = 'Load Balanced';
            $selectedAgent = delegateLoadBalanced($pdo, $tenant_id, $eligibleAgents, $settings);
            break;

        case 'territory_based':
            $algorithmLabel = 'Territory Based';
            $selectedAgent = delegateTerritoryBased($pdo, $tenant_id, $lead, $eligibleAgents, $settings);
            break;

        case 'performance_weighted':
            $algorithmLabel = 'Performance Weighted';
            $selectedAgent = delegatePerformanceWeighted($pdo, $tenant_id, $eligibleAgents, $settings);
            break;

        case 'round_robin':
        default:
            $algorithmLabel = 'Round Robin';
            $selectedAgent = delegateRoundRobin($pdo, $tenant_id, $eligibleAgents, $settings);
            break;
    }

    // If selected agent is null (e.g., all over capacity), fallback to simple round robin without cap
    if (!$selectedAgent) {
        $selectedAgent = delegateRoundRobin($pdo, $tenant_id, $eligibleAgents, $settings, true);
    }

    if (!$selectedAgent) {
        return false;
    }

    $agentName = $selectedAgent['full_name'];
    $agentUserId = intval($selectedAgent['id']);

    // Determine delegation status: auto_accept 1 => 'Accepted', 0 => 'Pending'
    $autoAccept = !empty($settings['auto_accept']);
    $newDelegationStatus = $autoAccept ? 'Accepted' : 'Pending';

    // Update lead
    $upStmt = $pdo->prepare("
        UPDATE leads 
        SET agent = ?, delegation_status = ? 
        WHERE id = ? AND tenant_id = ?
    ");
    $upStmt->execute([$agentName, $newDelegationStatus, $leadId, $tenant_id]);

    // Update last_assigned_user_id in settings
    $pdo->prepare("UPDATE auto_delegation_settings SET last_assigned_user_id = ? WHERE tenant_id = ?")->execute([$agentUserId, $tenant_id]);

    // Log Activity in lead_activities
    $statusNotice = $autoAccept ? "assigned and auto-accepted" : "delegated for review";
    $actStmt = $pdo->prepare("
        INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
        VALUES (?, ?, 'Status Change', ?, ?)
    ");
    $actStmt->execute([
        $leadId,
        $triggerSource,
        "Auto-Delegation Engine: Lead {$statusNotice} to {$agentName} via {$algorithmLabel} algorithm ({$triggerSource}).",
        $tenant_id
    ]);

    // Emit in-app notification to the assigned user
    $notifTitle = $autoAccept ? "New Lead Auto-Assigned" : "New Lead Delegated to You";
    $notifMsg = $autoAccept 
        ? "Lead '{$lead['name']}' has been automatically assigned to you via {$algorithmLabel} distribution."
        : "Lead '{$lead['name']}' has been delegated to you for acceptance.";
    
    emitInAppNotification(
        $pdo,
        $tenant_id,
        $agentUserId,
        'lead_assigned',
        $notifTitle,
        $notifMsg,
        "/feature/leads/leads?id={$leadId}",
        'lead',
        $leadId
    );

    return [
        'success' => true,
        'lead_id' => $leadId,
        'agent_name' => $agentName,
        'agent_user_id' => $agentUserId,
        'algorithm' => $algorithm,
        'algorithm_label' => $algorithmLabel,
        'delegation_status' => $newDelegationStatus,
        'trigger_source' => $triggerSource
    ];
}

/**
 * Algorithm 1: Round Robin sequential assignment.
 */
function delegateRoundRobin($pdo, $tenant_id, array $agents, $settings, $ignoreCap = false) {
    if (empty($agents)) return null;

    $lastUserId = intval($settings['last_assigned_user_id'] ?? 0);
    $agentIds = array_column($agents, 'id');
    $agentMap = [];
    foreach ($agents as $a) {
        $agentMap[$a['id']] = $a;
    }

    $lastIndex = array_search($lastUserId, $agentIds);
    $total = count($agents);

    $maxCap = intval($settings['max_active_cap'] ?? 0);
    $agentCounts = [];
    if (!$ignoreCap && $maxCap > 0) {
        $agentCounts = getAgentActiveCounts($pdo, $tenant_id);
    }

    // Try sequential scan starting from next agent
    for ($i = 1; $i <= $total; $i++) {
        $candidateIndex = ($lastIndex === false) ? ($i - 1) : (($lastIndex + $i) % $total);
        $candidate = $agents[$candidateIndex];

        if (!$ignoreCap && $maxCap > 0) {
            $currentCount = $agentCounts[$candidate['full_name']] ?? 0;
            if ($currentCount >= $maxCap) {
                continue; // Skip because agent reached cap
            }
        }

        return $candidate;
    }

    // If all capped and cap not ignored, return first agent if ignoring cap
    return $ignoreCap ? $agents[0] : null;
}

/**
 * Algorithm 2: Load Balanced (Capacity based - fewest active open leads).
 */
function delegateLoadBalanced($pdo, $tenant_id, array $agents, $settings) {
    if (empty($agents)) return null;

    $counts = getAgentActiveCounts($pdo, $tenant_id);
    $maxCap = intval($settings['max_active_cap'] ?? 0);

    $candidates = [];
    foreach ($agents as $a) {
        $name = $a['full_name'];
        $openCount = $counts[$name] ?? 0;

        if ($maxCap > 0 && $openCount >= $maxCap) {
            continue; // Exceeded active capacity
        }

        $candidates[] = [
            'agent' => $a,
            'count' => $openCount
        ];
    }

    if (empty($candidates)) {
        return null;
    }

    // Sort by open deal count ascending
    usort($candidates, function($x, $y) {
        return $x['count'] <=> $y['count'];
    });

    // Return the agent with least active leads
    return $candidates[0]['agent'];
}

/**
 * Algorithm 3: Territory Based routing with automatic Round-Robin fallback.
 */
function delegateTerritoryBased($pdo, $tenant_id, $lead, array $agents, $settings) {
    $leadTerritory = trim($lead['territory'] ?? '');
    $remarks = strtolower($lead['remarks'] ?? '');

    $matchedAgentName = null;

    if (!empty($leadTerritory)) {
        $tStmt = $pdo->prepare("
            SELECT name, code, assigned_agent, backup_agent 
            FROM territories 
            WHERE tenant_id = ? AND (name = ? OR code = ?) AND is_active = 1
            LIMIT 1
        ");
        $tStmt->execute([$tenant_id, $leadTerritory, $leadTerritory]);
        $tRow = $tStmt->fetch(PDO::FETCH_ASSOC);

        if ($tRow) {
            $matchedAgentName = $tRow['assigned_agent'] ?: $tRow['backup_agent'];
        }
    }

    // If not matched by explicit territory, inspect remarks / keywords
    if (!$matchedAgentName) {
        $allTStmt = $pdo->prepare("
            SELECT name, code, assigned_agent, backup_agent, country_codes, state_or_city_keywords 
            FROM territories 
            WHERE tenant_id = ? AND is_active = 1
        ");
        $allTStmt->execute([$tenant_id]);
        $allTerritories = $allTStmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($allTerritories as $t) {
            $keywords = array_filter(array_map('trim', explode(',', strtolower($t['state_or_city_keywords'] ?? ''))));
            foreach ($keywords as $kw) {
                if (!empty($kw) && strpos($remarks, $kw) !== false) {
                    $matchedAgentName = $t['assigned_agent'] ?: $t['backup_agent'];
                    break 2;
                }
            }
        }
    }

    if ($matchedAgentName && strtolower($matchedAgentName) !== 'unassigned') {
        // Find matching agent in eligible list
        foreach ($agents as $a) {
            if (strcasecmp($a['full_name'], $matchedAgentName) === 0 || strcasecmp($a['first_name'], $matchedAgentName) === 0) {
                return $a;
            }
        }
    }

    // Fallback: round robin among eligible agents
    return delegateRoundRobin($pdo, $tenant_id, $agents, $settings);
}

/**
 * Algorithm 4: Performance Weighted (proportional to recent win count/attainment).
 */
function delegatePerformanceWeighted($pdo, $tenant_id, array $agents, $settings) {
    if (empty($agents)) return null;

    // Fetch closed-won deals count per agent over the last 90 days
    $perfStmt = $pdo->prepare("
        SELECT agent, COUNT(*) as won_count, COALESCE(SUM(value), 0) as won_val 
        FROM leads 
        WHERE tenant_id = ? AND is_deleted = 0 
          AND status IN ('Closed-Won', 'Won', 'Closed')
          AND created_at >= DATE_SUB(NOW(), INTERVAL 90 DAY)
        GROUP BY agent
    ");
    $perfStmt->execute([$tenant_id]);
    $perfMap = $perfStmt->fetchAll(PDO::FETCH_KEY_PAIR);

    $weightedPool = [];
    foreach ($agents as $a) {
        $name = $a['full_name'];
        $won = isset($perfMap[$name]) ? intval($perfMap[$name]) : 0;
        // Base weight is 1 so everyone gets a chance, plus won count
        $weight = max(1, min(20, $won + 1));

        for ($w = 0; $w < $weight; $w++) {
            $weightedPool[] = $a;
        }
    }

    if (empty($weightedPool)) {
        return $agents[0];
    }

    // Shuffle/pick weighted random choice
    $randomIndex = mt_rand(0, count($weightedPool) - 1);
    return $weightedPool[$randomIndex];
}

/**
 * Helper to count active (open) leads per agent.
 */
function getAgentActiveCounts($pdo, $tenant_id) {
    $capStmt = $pdo->prepare("
        SELECT agent, COUNT(*) as open_deals 
        FROM leads 
        WHERE tenant_id = ? AND is_deleted = 0 
          AND status NOT IN ('Closed-Won', 'Won', 'Lost', 'Closed') 
          AND agent != 'Unassigned' AND agent != '' AND agent IS NOT NULL
        GROUP BY agent
    ");
    $capStmt->execute([$tenant_id]);
    return $capStmt->fetchAll(PDO::FETCH_KEY_PAIR);
}

/**
 * Batch Auto-Delegate all currently unassigned leads/sales.
 */
function batchAutoDelegateUnassigned($pdo, $tenant_id, $entityType = 'lead', $triggerSource = 'Batch Auto-Engine') {
    $tenant_id = intval($tenant_id ?: 1);

    $stmt = $pdo->prepare("
        SELECT id, name, status, value 
        FROM leads 
        WHERE tenant_id = ? AND is_deleted = 0 
          AND (agent = 'Unassigned' OR agent IS NULL OR agent = '')
        ORDER BY id ASC
    ");
    $stmt->execute([$tenant_id]);
    $unassignedLeads = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $delegatedCount = 0;
    $results = [];

    foreach ($unassignedLeads as $l) {
        $res = autoDelegateLeadOrSale($pdo, $tenant_id, $l['id'], $entityType, $triggerSource, true);
        if ($res && !empty($res['success'])) {
            $delegatedCount++;
            $results[] = [
                'lead_id' => $l['id'],
                'name' => $l['name'],
                'assigned_agent' => $res['agent_name'],
                'algorithm' => $res['algorithm_label']
            ];
        }
    }

    return [
        'total_found' => count($unassignedLeads),
        'delegated_count' => $delegatedCount,
        'results' => $results
    ];
}

/**
 * Backward-compatibility wrapper for existing territory assignment calls.
 */
if (!function_exists('applyTerritoryAutoAssignment')) {
    function applyTerritoryAutoAssignment($pdo, $tenant_id, $leadId, $territory, $triggerSource = 'Territory Engine') {
        $res = autoDelegateLeadOrSale($pdo, $tenant_id, $leadId, 'lead', $triggerSource);
        return ($res && !empty($res['agent_name'])) ? $res['agent_name'] : false;
    }
}
