<?php
// leads.php - Hardened Leads Engine with JWT Auth, RBAC, Lead Scoring, Bulk Actions, Import & Deduplication
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/validation.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/../../core/timeline_helper.php';
require_once __DIR__ . '/../../core/pipeline_state_machine.php';
require_once __DIR__ . '/../../core/territory_helper.php';
require_once __DIR__ . '/../../core/approval_helper.php';
require_once __DIR__ . '/../../core/crm_team_helper.php';
require_once __DIR__ . '/workflow_engine.php';
require_once __DIR__ . '/delegation_engine.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];

// Enforce JWT Authentication
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

$isSA = isRestrictedStaffRole($user['role']);
$userFullName = $user['full_name'];

// Algorithmic Lead Scoring Rule Engine (0 - 100) with Activity-Based Decay
function computeLeadScore($value, $email, $phone, $source, $status, $daysSinceLastActivity = 0, $activityCount = 0) {
    $st = strtolower($status ?? '');
    if ($st === 'closed' || $st === 'won') return 100;
    if ($st === 'lost') return 0;

    $score = 30; // base baseline score

    // Deal Value Points (up to +25)
    $val = floatval($value);
    if ($val >= 50000) $score += 25;
    elseif ($val >= 20000) $score += 15;
    elseif ($val >= 5000) $score += 10;
    
    // Contact Information Completeness (up to +25)
    if (!empty($email) && filter_var($email, FILTER_VALIDATE_EMAIL)) $score += 10;
    if (!empty($phone)) $score += 15;
    
    // High-Intent Lead Sources (up to +15)
    $src = strtolower($source ?? '');
    if (strpos($src, 'referral') !== false || strpos($src, 'partner') !== false) $score += 15;
    elseif (strpos($src, 'inbound') !== false || strpos($src, 'website') !== false) $score += 10;
    elseif (strpos($src, 'linkedin') !== false) $score += 10;
    
    // Pipeline Stage Progression (up to +15)
    if ($st === 'qualified') $score += 15;
    elseif ($st === 'contacted') $score += 10;

    // Engagement Velocity Bonus (up to +10)
    if ($activityCount >= 3) $score += 10;
    elseif ($activityCount >= 1) $score += 5;

    // Activity-Based Decay: Subtract points if no activity in 7/14/30 days
    if ($daysSinceLastActivity >= 30) {
        $score -= 30;
    } elseif ($daysSinceLastActivity >= 14) {
        $score -= 20;
    } elseif ($daysSinceLastActivity >= 7) {
        $score -= 10;
    }
    
    return min(100, max(0, $score));
}

// Synchronize lead tags with junction table and tags directory
function syncLeadTagsJunction($leadId, $tagsInput, $tenant_id, $pdo) {
    if (empty($leadId) || empty($tenant_id)) return;
    
    $tagNames = [];
    if (is_array($tagsInput)) {
        $tagNames = $tagsInput;
    } elseif (is_string($tagsInput)) {
        $tagNames = array_filter(array_map('trim', explode(',', $tagsInput)));
    }
    
    // Clear old associations
    $pdo->prepare("DELETE FROM lead_tags WHERE lead_id = ? AND tenant_id = ?")->execute([$leadId, $tenant_id]);
    
    if (empty($tagNames)) return;

    $findTag = $pdo->prepare("SELECT id FROM tags WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
    $insertTag = $pdo->prepare("INSERT INTO tags (tenant_id, name, color, bg_color) VALUES (?, ?, '#3b82f6', '#eff6ff')");
    $insertJunc = $pdo->prepare("INSERT IGNORE INTO lead_tags (lead_id, tag_id, tenant_id) VALUES (?, ?, ?)");

    foreach ($tagNames as $tn) {
        $name = trim($tn);
        if (empty($name)) continue;
        
        $findTag->execute([$tenant_id, $name]);
        $tid = $findTag->fetchColumn();
        if (!$tid) {
            $insertTag->execute([$tenant_id, $name]);
            $tid = $pdo->lastInsertId();
        }
        if ($tid) {
            $insertJunc->execute([$leadId, $tid, $tenant_id]);
        }
    }
}

// Enrich lead records with structured color-coded tag objects
function enrichLeadsWithTags(&$leads, $tenant_id, $pdo) {
    if (empty($leads)) return;

    $tagMapStmt = $pdo->prepare("SELECT id, name, color, bg_color FROM tags WHERE tenant_id = ?");
    $tagMapStmt->execute([$tenant_id]);
    $allTenantTags = $tagMapStmt->fetchAll(PDO::FETCH_ASSOC);
    $tagsByName = [];
    foreach ($allTenantTags as $tObj) {
        $tagsByName[strtolower(trim($tObj['name']))] = $tObj;
    }

    $accMapStmt = $pdo->prepare("SELECT id, name FROM accounts WHERE tenant_id = ?");
    $accMapStmt->execute([$tenant_id]);
    $allAccounts = $accMapStmt->fetchAll(PDO::FETCH_KEY_PAIR) ?: [];

    // Activity map for last activity timestamp, total count, and latest touchpoint preview
    $actMapStmt = $pdo->prepare("
        SELECT lead_id, MAX(logged_at) AS last_activity_at, COUNT(*) AS act_count
        FROM lead_activities
        WHERE tenant_id = ?
        GROUP BY lead_id
    ");
    $actMapStmt->execute([$tenant_id]);
    $allActivities = [];
    while ($row = $actMapStmt->fetch(PDO::FETCH_ASSOC)) {
        $allActivities[intval($row['lead_id'])] = $row;
    }

    $latestActByLead = [];
    try {
        $latActStmt = $pdo->prepare("
            SELECT a.lead_id, a.activity_type, a.agent_name, a.details, a.logged_at
            FROM lead_activities a
            INNER JOIN (
                SELECT lead_id, MAX(id) AS max_id
                FROM lead_activities
                WHERE tenant_id = ?
                GROUP BY lead_id
            ) m ON a.id = m.max_id
            WHERE a.tenant_id = ?
        ");
        $latActStmt->execute([$tenant_id, $tenant_id]);
        while ($lr = $latActStmt->fetch(PDO::FETCH_ASSOC)) {
            $latestActByLead[intval($lr['lead_id'])] = $lr;
        }
    } catch (\Throwable $e) {}

    $openTasksByLead = [];
    try {
        $tskStmt = $pdo->prepare("
            SELECT lead_id, COUNT(*) AS open_cnt, MIN(due_date) AS next_due
            FROM tasks
            WHERE tenant_id = ? AND lead_id IS NOT NULL AND status != 'Completed'
            GROUP BY lead_id
        ");
        $tskStmt->execute([$tenant_id]);
        while ($tr = $tskStmt->fetch(PDO::FETCH_ASSOC)) {
            $openTasksByLead[intval($tr['lead_id'])] = $tr;
        }
    } catch (\Throwable $e) {}

    $visitsByLead = [];
    try {
        $visStmt = $pdo->prepare("
            SELECT lead_id, COUNT(*) AS visit_cnt, MAX(checkin_at) AS last_visit_at
            FROM crm_visits
            WHERE tenant_id = ? AND lead_id IS NOT NULL
            GROUP BY lead_id
        ");
        $visStmt->execute([$tenant_id]);
        while ($vr = $visStmt->fetch(PDO::FETCH_ASSOC)) {
            $visitsByLead[intval($vr['lead_id'])] = $vr;
        }
    } catch (\Throwable $e) {}

    $now = time();
    foreach ($leads as &$ld) {
        $leadId = intval($ld['id']);
        $actInfo = $allActivities[$leadId] ?? null;
        $latestAct = $latestActByLead[$leadId] ?? null;
        $tskInfo = $openTasksByLead[$leadId] ?? null;
        $visInfo = $visitsByLead[$leadId] ?? null;

        $lastAct = $actInfo['last_activity_at'] ?? $ld['updated_at'] ?? $ld['created_at'];
        if (!empty($visInfo['last_visit_at']) && (!$lastAct || strtotime($visInfo['last_visit_at']) > strtotime($lastAct))) {
            $lastAct = $visInfo['last_visit_at'];
        }
        $ld['last_activity_at'] = $lastAct;
        $ld['activities_count'] = intval($actInfo['act_count'] ?? 0);
        $ld['visits_count'] = intval($visInfo['visit_cnt'] ?? 0);
        $ld['open_tasks_count'] = intval($tskInfo['open_cnt'] ?? 0);
        $ld['next_followup_date'] = $tskInfo['next_due'] ?? null;
        $ld['last_activity_type'] = $latestAct['activity_type'] ?? null;
        $ld['last_activity_by'] = $latestAct['agent_name'] ?? null;
        $ld['last_activity_summary'] = !empty($latestAct['details']) ? mb_substr(trim((string)$latestAct['details']), 0, 120) : null;

        if ($lastAct) {
            $lastTime = strtotime($lastAct);
            $diffSeconds = max(0, $now - $lastTime);
            $days = (int)floor($diffSeconds / 86400);
            $ld['days_since_last_activity'] = $days;
        } else {
            $ld['days_since_last_activity'] = 0;
        }

        // Color-coded Aging Tier: green (<3d), yellow (3-7d), red (>7d)
        if ($ld['status'] === 'Closed' || $ld['status'] === 'Won' || $ld['status'] === 'Lost') {
            $ld['aging_tier'] = 'completed';
        } elseif ($ld['days_since_last_activity'] < 3) {
            $ld['aging_tier'] = 'fresh'; // <3d (green)
        } elseif ($ld['days_since_last_activity'] <= 7) {
            $ld['aging_tier'] = 'warning'; // 3-7d (yellow)
        } else {
            $ld['aging_tier'] = 'stale'; // >7d (red)
        }
        $ld['is_stale'] = ($ld['aging_tier'] === 'stale');

        if (isset($ld['custom_fields']) && is_string($ld['custom_fields'])) {
            $ld['custom_fields'] = json_decode($ld['custom_fields'], true) ?: [];
        }

        if (!empty($ld['account_id']) && isset($allAccounts[$ld['account_id']])) {
            $ld['account_name'] = $allAccounts[$ld['account_id']];
        } else {
            $ld['account_name'] = $ld['company_name'] ?? null;
        }

        $tagNames = !empty($ld['tags']) ? array_filter(array_map('trim', explode(',', $ld['tags']))) : [];
        $ld['tags_list'] = [];
        foreach ($tagNames as $tName) {
            $k = strtolower($tName);
            if (isset($tagsByName[$k])) {
                $ld['tags_list'][] = $tagsByName[$k];
            } else {
                $ld['tags_list'][] = [
                    'id' => null,
                    'name' => $tName,
                    'color' => '#475569',
                    'bg_color' => '#f8fafc'
                ];
            }
        }
    }
    unset($ld);
}

switch ($method) {
    case 'GET':
        // Import History Log endpoint: GET /api/leads?action=import_history
        if (isset($_GET['action']) && $_GET['action'] === 'import_history') {
            try {
                $histStmt = $pdo->prepare("
                    SELECT 
                        id, batch_uuid, file_name, total_rows, imported_count, 
                        skipped_count, duplicate_count, created_by, status, created_at, reverted_at
                    FROM lead_imports 
                    WHERE tenant_id = ? 
                    ORDER BY id DESC LIMIT 50
                ");
                $histStmt->execute([$tenant_id]);
                $history = $histStmt->fetchAll(PDO::FETCH_ASSOC);

                // Fetch live active leads count for each batch
                $batchStatsStmt = $pdo->prepare("
                    SELECT import_batch_id, COUNT(*) as active_leads
                    FROM leads
                    WHERE tenant_id = ? AND is_deleted = 0 AND import_batch_id IS NOT NULL
                    GROUP BY import_batch_id
                ");
                $batchStatsStmt->execute([$tenant_id]);
                $activeMap = [];
                while ($r = $batchStatsStmt->fetch(PDO::FETCH_ASSOC)) {
                    $activeMap[$r['import_batch_id']] = intval($r['active_leads']);
                }

                foreach ($history as &$item) {
                    $item['current_active_leads'] = $activeMap[$item['batch_uuid']] ?? 0;
                }

                echo json_encode(["success" => true, "data" => $history]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to fetch import history: " . $e->getMessage()]);
                exit();
            }
        }

        // Find Duplicates Scanner: GET /api/leads?action=find_duplicates
        if (isset($_GET['action']) && $_GET['action'] === 'find_duplicates') {
            try {
                $matchBy = isset($_GET['match_by']) ? trim($_GET['match_by']) : 'all'; // 'all', 'email', 'phone', 'name'

                // Fetch all non-deleted leads for this tenant
                $allStmt = $pdo->prepare("
                    SELECT 
                        id, name, email, contact_number, status, source, value, agent, 
                        lead_score, tags, remarks, created_at
                    FROM leads 
                    WHERE tenant_id = ? AND is_deleted = 0 
                    ORDER BY id DESC
                ");
                $allStmt->execute([$tenant_id]);
                $leads = $allStmt->fetchAll(PDO::FETCH_ASSOC);

                // Fetch activities count for all leads in tenant
                $actStmt = $pdo->prepare("
                    SELECT lead_id, COUNT(*) as act_count 
                    FROM lead_activities 
                    WHERE tenant_id = ? 
                    GROUP BY lead_id
                ");
                $actStmt->execute([$tenant_id]);
                $actMap = [];
                while ($r = $actStmt->fetch(PDO::FETCH_ASSOC)) {
                    $actMap[intval($r['lead_id'])] = intval($r['act_count']);
                }

                // Attach activities_count to each lead
                foreach ($leads as &$ld) {
                    $ld['activities_count'] = $actMap[intval($ld['id'])] ?? 0;
                }
                unset($ld);

                // Grouping maps
                $emailGroups = [];
                $phoneGroups = [];
                $nameGroups = [];

                foreach ($leads as $lead) {
                    $email = !empty($lead['email']) ? strtolower(trim($lead['email'])) : null;
                    if ($email && filter_var($email, FILTER_VALIDATE_EMAIL)) {
                        $emailGroups[$email][] = $lead;
                    }

                    $rawPhone = !empty($lead['contact_number']) ? preg_replace('/[^0-9]/', '', $lead['contact_number']) : null;
                    if ($rawPhone && strlen($rawPhone) >= 7) {
                        // Use last 10 digits to normalize area/country codes
                        $phoneKey = substr($rawPhone, -10);
                        $phoneGroups[$phoneKey][] = $lead;
                    }

                    $nameKey = !empty($lead['name']) ? strtolower(trim($lead['name'])) : null;
                    if ($nameKey && strlen($nameKey) >= 3) {
                        $nameGroups[$nameKey][] = $lead;
                    }
                }

                $clusters = [];
                $seenLeadPairs = []; // avoid duplicate clusters

                // Helper to add a cluster
                $addCluster = function($field, $val, $groupedLeads) use (&$clusters, &$seenLeadPairs) {
                    if (count($groupedLeads) < 2) return;
                    $ids = array_map(function($l) { return $l['id']; }, $groupedLeads);
                    sort($ids);
                    $pairKey = implode('-', $ids);
                    if (isset($seenLeadPairs[$pairKey])) return;
                    $seenLeadPairs[$pairKey] = true;

                    $clusters[] = [
                        "cluster_id" => $field . '_' . md5($val),
                        "match_field" => $field,
                        "match_value" => $val,
                        "count" => count($groupedLeads),
                        "leads" => $groupedLeads
                    ];
                };

                if ($matchBy === 'all' || $matchBy === 'email') {
                    foreach ($emailGroups as $val => $grp) {
                        $addCluster('email', $val, $grp);
                    }
                }
                if ($matchBy === 'all' || $matchBy === 'phone') {
                    foreach ($phoneGroups as $val => $grp) {
                        $addCluster('phone', $val, $grp);
                    }
                }
                if ($matchBy === 'name') {
                    foreach ($nameGroups as $val => $grp) {
                        $addCluster('name', $val, $grp);
                    }
                }

                // Sort clusters by count descending
                usort($clusters, function($a, $b) {
                    return $b['count'] - $a['count'];
                });

                $totalRedundant = 0;
                foreach ($clusters as $c) {
                    $totalRedundant += ($c['count'] - 1);
                }

                $totalLeadsCount = count($leads);
                $healthScore = $totalLeadsCount > 0 
                    ? max(0, round((($totalLeadsCount - $totalRedundant) / $totalLeadsCount) * 100)) 
                    : 100;

                echo json_encode([
                    "success" => true,
                    "total_leads_scanned" => $totalLeadsCount,
                    "total_clusters" => count($clusters),
                    "total_redundant_leads" => $totalRedundant,
                    "workspace_health_score" => $healthScore,
                    "clusters" => $clusters
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Duplicate scan failed: " . $e->getMessage()]);
                exit();
            }
        }

        // AI-Powered Insights & Predictive Win Probability endpoint: GET /api/leads?action=ai_insights&id=X
        if (isset($_GET['action']) && $_GET['action'] === 'ai_insights' && !empty($_GET['id'])) {
            $insightLeadId = intval($_GET['id']);
            try {
                $leadStmt = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $leadStmt->execute([$insightLeadId, $tenant_id]);
                $leadData = $leadStmt->fetch(PDO::FETCH_ASSOC);

                if (!$leadData) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found."]);
                    exit();
                }

                if ($isSA && $leadData['agent'] !== $userFullName && $leadData['agent'] !== $user['first_name'] && $leadData['agent'] !== 'Unassigned') {
                    http_response_code(403);
                    echo json_encode(["success" => false, "error" => "Access denied to lead insights."]);
                    exit();
                }

                $actCountStmt = $pdo->prepare("SELECT COUNT(*) as total_acts, MAX(logged_at) as last_act FROM lead_activities WHERE lead_id = ? AND tenant_id = ?");
                $actCountStmt->execute([$insightLeadId, $tenant_id]);
                $actInfo = $actCountStmt->fetch(PDO::FETCH_ASSOC);
                $actCount = intval($actInfo['total_acts'] ?? 0);
                $lastAct = $actInfo['last_act'];

                $createdTs = strtotime($leadData['created_at']);
                $daysSinceCreated = max(0, floor((time() - $createdTs) / 86400));
                $daysSinceLastAct = $lastAct ? max(0, floor((time() - strtotime($lastAct)) / 86400)) : $daysSinceCreated;

                // Predictive Win Probability Engine
                $st = strtolower($leadData['status']);
                if ($st === 'closed' || $st === 'won') {
                    $winProb = 100;
                } elseif ($st === 'lost') {
                    $winProb = 0;
                } else {
                    $winProb = 20;
                    if ($st === 'qualified') $winProb += 40;
                    elseif ($st === 'contacted') $winProb += 15;

                    $src = strtolower($leadData['source'] ?? '');
                    if (strpos($src, 'referral') !== false || strpos($src, 'partner') !== false) $winProb += 15;
                    elseif (strpos($src, 'inbound') !== false || strpos($src, 'website') !== false) $winProb += 10;

                    if ($actCount >= 4) $winProb += 15;
                    elseif ($actCount >= 2) $winProb += 10;
                    elseif ($actCount === 0) $winProb -= 10;

                    if ($daysSinceLastAct > 7) $winProb -= 15;
                    elseif ($daysSinceLastAct <= 2) $winProb += 5;

                    $val = floatval($leadData['value']);
                    if ($val >= 50000 && $actCount >= 2) $winProb += 10;

                    $winProb = max(5, min(95, $winProb));
                }

                // Best Next Action
                $bestAction = "Conduct discovery call to understand client budget and technical scope.";
                if ($st === 'qualified') {
                    $bestAction = "Generate and present custom commercial proposal with itemized pricing.";
                } elseif ($st === 'contacted') {
                    $bestAction = "Schedule interactive product demo and align with senior stakeholders.";
                } elseif ($daysSinceLastAct > 5) {
                    $bestAction = "Send re-engagement touchpoint highlighting recent success case studies.";
                }

                $recommendedWindow = "Tuesday or Thursday, 10:30 AM – 12:30 PM (Peak response window for decision makers)";

                $risks = [];
                $signals = [];

                if ($daysSinceLastAct >= 7) $risks[] = "Deal stagnant for {$daysSinceLastAct} days without recorded touchpoints.";
                if (empty($leadData['email'])) $risks[] = "Missing verified email address for automated outreach.";
                if (empty($leadData['contact_number'])) $risks[] = "No direct phone contact available.";
                if (!empty($leadData['competitor'])) $risks[] = "Active competitor competition identified: " . $leadData['competitor'];

                if ($actCount >= 3) $signals[] = "High engagement velocity: {$actCount} interactions logged.";
                if (floatval($leadData['value']) >= 20000) $signals[] = "Significant commercial value ({$leadData['value']}).";
                if (!empty($leadData['email']) && !empty($leadData['contact_number'])) $signals[] = "Full multi-channel contact info available.";
                if (strpos(strtolower($leadData['source']), 'referral') !== false) $signals[] = "High-conversion referral origin channel.";

                $similarStmt = $pdo->prepare("
                    SELECT id, name, value, source, created_at 
                    FROM leads 
                    WHERE tenant_id = ? AND status IN ('Closed', 'Won') AND id != ? 
                    ORDER BY id DESC LIMIT 3
                ");
                $similarStmt->execute([$tenant_id, $insightLeadId]);
                $similarWon = $similarStmt->fetchAll(PDO::FETCH_ASSOC);

                echo json_encode([
                    "success" => true,
                    "lead_id" => $insightLeadId,
                    "lead_name" => $leadData['name'],
                    "predictive_win_probability" => $winProb,
                    "best_next_action" => $bestAction,
                    "recommended_contact_window" => $recommendedWindow,
                    "engagement_count" => $actCount,
                    "days_since_last_activity" => $daysSinceLastAct,
                    "risk_factors" => $risks,
                    "positive_signals" => $signals,
                    "similar_converted_deals" => $similarWon
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // Unified Lead Activity Timeline endpoint: GET /api/leads?action=timeline&lead_id=X
        if (isset($_GET['action']) && $_GET['action'] === 'timeline') {
            $leadId = isset($_GET['lead_id']) ? intval($_GET['lead_id']) : 0;
            if (!$leadId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead ID is required for timeline."]);
                exit();
            }
            $timeline = fetchUnifiedLeadTimeline($pdo, $tenant_id, $leadId);
            echo json_encode(["success" => true, "data" => $timeline, "is_unified" => true, "count" => count($timeline)]);
            exit();
        }

        // Stale Leads & Aging Dashboard Summary endpoint: GET /api/leads?action=stale_summary
        if (isset($_GET['action']) && $_GET['action'] === 'stale_summary') {
            try {
                $leadsStmt = $pdo->prepare("
                    SELECT id, name, value, email, contact_number, status, agent, source, created_at, updated_at
                    FROM leads
                    WHERE tenant_id = ? AND is_deleted = 0 AND status NOT IN ('Closed', 'Won', 'Lost')
                    ORDER BY value DESC
                ");
                $leadsStmt->execute([$tenant_id]);
                $openLeads = $leadsStmt->fetchAll(PDO::FETCH_ASSOC);

                enrichLeadsWithTags($openLeads, $tenant_id, $pdo);

                $freshCount = 0;
                $warningCount = 0;
                $staleCount = 0;
                $staleValue = 0;
                $staleLeads = [];

                foreach ($openLeads as $ol) {
                    if ($ol['aging_tier'] === 'fresh') {
                        $freshCount++;
                    } elseif ($ol['aging_tier'] === 'warning') {
                        $warningCount++;
                    } elseif ($ol['aging_tier'] === 'stale') {
                        $staleCount++;
                        $staleValue += floatval($ol['value'] ?? 0);
                        $staleLeads[] = [
                            'id' => $ol['id'],
                            'name' => $ol['name'],
                            'account_name' => $ol['account_name'] ?? null,
                            'value' => floatval($ol['value'] ?? 0),
                            'status' => $ol['status'],
                            'agent' => $ol['agent'],
                            'days_since_last_activity' => $ol['days_since_last_activity'],
                            'last_activity_at' => $ol['last_activity_at'],
                            'aging_tier' => $ol['aging_tier']
                        ];
                    }
                }

                // Sort stale leads by days inactive descending
                usort($staleLeads, function($a, $b) {
                    return $b['days_since_last_activity'] - $a['days_since_last_activity'];
                });

                echo json_encode([
                    "success" => true,
                    "data" => [
                        "total_open" => count($openLeads),
                        "fresh_count" => $freshCount,
                        "warning_count" => $warningCount,
                        "stale_count" => $staleCount,
                        "stale_pipeline_value" => $staleValue,
                        "top_stale_leads" => array_slice($staleLeads, 0, 10)
                    ]
                ]);
                exit();
            } catch (Exception $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // Retrieve leads with optional search, filtering, and pagination
        try {
            $conditions = ["is_deleted = 0", "tenant_id = ?"];
            $params = [$tenant_id];

            // RBAC: Sales Associates see their own assigned leads + leads of any associates reporting to them
            if ($isSA) {
                $teamScope = getCrmTeamAccessScope($pdo, $tenant_id, $user);
                $allowedFullNames = $teamScope['visible_names'];
                if (!empty($allowedFullNames)) {
                    $ph = implode(',', array_fill(0, count($allowedFullNames), '?'));
                    $conditions[] = "(agent IN ($ph) OR agent = ?)";
                    $params = array_merge($params, $allowedFullNames, [$user['first_name']]);
                } else {
                    $conditions[] = "(agent = ? OR agent = ? OR (delegation_status = 'Pending' AND agent = ?))";
                    $params[] = $userFullName;
                    $params[] = $user['first_name'];
                    $params[] = $userFullName;
                }
            } elseif (!empty($_GET['agent'])) {
                // Admin/Manager filter by agent
                $conditions[] = "agent = ?";
                $params[] = trim($_GET['agent']);
            }

            // Filter by Status
            if (!empty($_GET['status']) && strtolower($_GET['status']) !== 'all') {
                $conditions[] = "status = ?";
                $params[] = trim($_GET['status']);
            }

            // Filter by Source
            if (!empty($_GET['source']) && strtolower($_GET['source']) !== 'all') {
                $conditions[] = "source = ?";
                $params[] = trim($_GET['source']);
            }

            // Filter by Delegation Status
            if (!empty($_GET['delegation_status']) && strtolower($_GET['delegation_status']) !== 'all') {
                $conditions[] = "delegation_status = ?";
                $params[] = trim($_GET['delegation_status']);
            }

            // Filter by Lead Score Tier (hot >= 70, warm >= 40, cold < 40)
            if (!empty($_GET['score_tier']) && strtolower($_GET['score_tier']) !== 'all') {
                $tier = strtolower($_GET['score_tier']);
                if ($tier === 'hot') {
                    $conditions[] = "lead_score >= 70";
                } elseif ($tier === 'warm') {
                    $conditions[] = "lead_score >= 40 AND lead_score < 70";
                } elseif ($tier === 'cold') {
                    $conditions[] = "lead_score < 40";
                }
            }

            // Filter by Tag
            if (!empty($_GET['tag']) && strtolower($_GET['tag']) !== 'all') {
                $conditions[] = "tags LIKE ?";
                $params[] = '%' . trim($_GET['tag']) . '%';
            }

            // Filter by Territory / Region
            if (!empty($_GET['territory']) && strtolower($_GET['territory']) !== 'all') {
                $conditions[] = "territory = ?";
                $params[] = trim($_GET['territory']);
            }

            // Server-side keyword search (across name, email, phone, source, remarks, tags)
            if (!empty($_GET['search'])) {
                $searchTerm = '%' . trim($_GET['search']) . '%';
                $conditions[] = "(name LIKE ? OR email LIKE ? OR contact_number LIKE ? OR source LIKE ? OR remarks LIKE ? OR tags LIKE ?)";
                $params[] = $searchTerm;
                $params[] = $searchTerm;
                $params[] = $searchTerm;
                $params[] = $searchTerm;
                $params[] = $searchTerm;
                $params[] = $searchTerm;
            }

            $whereSql = implode(" AND ", $conditions);

            // Sorting
            $allowedSorts = ['created_at', 'name', 'value', 'status', 'lead_score'];
            $sortBy = isset($_GET['sort_by']) && in_array($_GET['sort_by'], $allowedSorts) ? $_GET['sort_by'] : 'created_at';
            $sortOrder = isset($_GET['order']) && strtoupper($_GET['order']) === 'ASC' ? 'ASC' : 'DESC';

            // Check if pagination is requested
            $isPaginated = isset($_GET['page']) || isset($_GET['per_page']) || isset($_GET['limit']);

            if ($isPaginated) {
                // Get total count
                $countStmt = $pdo->prepare("SELECT COUNT(*) FROM leads WHERE $whereSql");
                $countStmt->execute($params);
                $totalCount = intval($countStmt->fetchColumn());

                $page = max(1, isset($_GET['page']) ? intval($_GET['page']) : 1);
                $perPage = max(1, min(200, isset($_GET['per_page']) ? intval($_GET['per_page']) : (isset($_GET['limit']) ? intval($_GET['limit']) : 25)));
                $offset = ($page - 1) * $perPage;

                $querySql = "SELECT * FROM leads WHERE $whereSql ORDER BY $sortBy $sortOrder LIMIT $perPage OFFSET $offset";
                $stmt = $pdo->prepare($querySql);
                $stmt->execute($params);
                $leads = $stmt->fetchAll(PDO::FETCH_ASSOC);

                enrichLeadsWithTags($leads, $tenant_id, $pdo);

                echo json_encode([
                    "success" => true,
                    "data" => $leads,
                    "pagination" => [
                        "page" => $page,
                        "per_page" => $perPage,
                        "total" => $totalCount,
                        "total_pages" => ceil($totalCount / $perPage)
                    ]
                ]);
            } else {
                // Unpaginated full fetch (maintains backward compatibility with all legacy views)
                $querySql = "SELECT * FROM leads WHERE $whereSql ORDER BY $sortBy $sortOrder";
                $stmt = $pdo->prepare($querySql);
                $stmt->execute($params);
                $leads = $stmt->fetchAll(PDO::FETCH_ASSOC);

                enrichLeadsWithTags($leads, $tenant_id, $pdo);

                echo json_encode([
                    "success" => true,
                    "data" => $leads,
                    "total" => count($leads)
                ]);
            }
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to fetch leads: " . $e->getMessage()]);
        }
        break;
        
    case 'POST':
        $action = isset($_GET['action']) ? $_GET['action'] : '';
        $data = json_decode(file_get_contents("php://input"), true);

        // 0. LEAD CONVERSION WIZARD: POST /api/leads?action=convert
        if ($action === 'convert') {
            requireRole(['Superadmin', 'Admin', 'Manager', 'Sales Associate'], $user);
            $leadId = isset($data['lead_id']) ? intval($data['lead_id']) : 0;
            if (!$leadId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead ID is required for conversion."]);
                exit();
            }

            try {
                $chk = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chk->execute([$leadId, $tenant_id]);
                $lead = $chk->fetch(PDO::FETCH_ASSOC);

                if (!$lead) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found."]);
                    exit();
                }

                $pdo->beginTransaction();

                // 1. Account / Company Resolution
                $accountId = !empty($data['account_id']) ? intval($data['account_id']) : null;
                $companyName = !empty($data['company_name']) ? trim($data['company_name']) : '';

                if (!$accountId && !empty($companyName)) {
                    $findAcc = $pdo->prepare("SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(name) = LOWER(?) LIMIT 1");
                    $findAcc->execute([$tenant_id, $companyName]);
                    $existingAccId = $findAcc->fetchColumn();

                    if ($existingAccId) {
                        $accountId = (int)$existingAccId;
                    } else {
                        $insAcc = $pdo->prepare("
                            INSERT INTO accounts 
                            (tenant_id, name, industry, phone, email, status, created_by)
                            VALUES (?, ?, ?, ?, ?, 'Customer', ?)
                        ");
                        $insAcc->execute([
                            $tenant_id,
                            $companyName,
                            $data['industry'] ?? null,
                            $lead['contact_number'],
                            $lead['email'],
                            $userFullName
                        ]);
                        $accountId = (int)$pdo->lastInsertId();
                    }
                }

                // 2. Contact Resolution
                $contactId = !empty($data['contact_id']) ? intval($data['contact_id']) : null;
                if (!$contactId) {
                    $firstName = !empty($data['contact_first_name']) ? trim($data['contact_first_name']) : '';
                    $lastName = !empty($data['contact_last_name']) ? trim($data['contact_last_name']) : '';
                    
                    if (empty($firstName)) {
                        $parts = preg_split('/\s+/', trim($lead['name']), 2);
                        $firstName = $parts[0] ?: 'Contact';
                        $lastName = $parts[1] ?? '';
                    }

                    $contactEmail = !empty($data['contact_email']) ? trim($data['contact_email']) : $lead['email'];
                    $contactPhone = !empty($data['contact_phone']) ? trim($data['contact_phone']) : $lead['contact_number'];
                    $jobTitle = !empty($data['job_title']) ? trim($data['job_title']) : 'Decision Maker';

                    if (!empty($contactEmail)) {
                        $findContact = $pdo->prepare("SELECT id FROM contacts WHERE tenant_id = ? AND LOWER(email) = LOWER(?) LIMIT 1");
                        $findContact->execute([$tenant_id, $contactEmail]);
                        $existingConId = $findContact->fetchColumn();
                        if ($existingConId) {
                            $contactId = (int)$existingConId;
                            if ($accountId) {
                                $pdo->prepare("UPDATE contacts SET account_id = COALESCE(account_id, ?) WHERE id = ?")->execute([$accountId, $contactId]);
                            }
                        }
                    }

                    if (!$contactId) {
                        $insContact = $pdo->prepare("
                            INSERT INTO contacts 
                            (tenant_id, account_id, first_name, last_name, email, phone, job_title, lead_source, is_primary_contact, created_by)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                        ");
                        $insContact->execute([
                            $tenant_id,
                            $accountId,
                            $firstName,
                            $lastName,
                            $contactEmail,
                            $contactPhone,
                            $jobTitle,
                            $lead['source'],
                            $userFullName
                        ]);
                        $contactId = (int)$pdo->lastInsertId();
                    }
                }

                // 3. Update Lead as Converted Opportunity / Deal
                $targetStage = !empty($data['deal_stage']) ? trim($data['deal_stage']) : 'Closed';
                $dealValue = isset($data['deal_value']) ? floatval($data['deal_value']) : floatval($lead['value']);
                $dealName = !empty($data['deal_name']) ? trim($data['deal_name']) : $lead['name'];

                $upLead = $pdo->prepare("
                    UPDATE leads 
                    SET status = ?, 
                        value = ?, 
                        name = ?, 
                        account_id = ?, 
                        contact_id = ?, 
                        company_name = ?,
                        is_converted = 1, 
                        converted_at = NOW(), 
                        converted_by = ?,
                        lead_score = 100
                    WHERE id = ? AND tenant_id = ?
                ");
                $upLead->execute([
                    $targetStage,
                    $dealValue,
                    $dealName,
                    $accountId,
                    $contactId,
                    $companyName ?: $lead['company_name'],
                    $userFullName,
                    $leadId,
                    $tenant_id
                ]);

                // 4. Log conversion activity
                $actStmt = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    VALUES (?, ?, 'Lead Converted', ?, ?)
                ");
                $details = "Lead successfully converted by {$userFullName}. Created/Linked Account #" . ($accountId ?: 'None') . " (" . ($companyName ?: 'Individual') . ") and Contact #" . ($contactId ?: 'None') . ". Deal Stage set to {$targetStage}.";
                $actStmt->execute([$leadId, $userFullName, $details, $tenant_id]);

                // Auto-delegate converted deal/sale if currently unassigned
                if (empty($lead['agent']) || strtolower($lead['agent']) === 'unassigned') {
                    autoDelegateLeadOrSale($pdo, $tenant_id, $leadId, 'sale', 'Deal Conversion');
                }

                $pdo->commit();

                echo json_encode([
                    "success" => true,
                    "message" => "Lead converted successfully into Contact and Account!",
                    "data" => [
                        "lead_id" => $leadId,
                        "account_id" => $accountId,
                        "company_name" => $companyName,
                        "contact_id" => $contactId,
                        "deal_stage" => $targetStage,
                        "deal_value" => $dealValue
                    ]
                ]);
                exit();
            } catch (Exception $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Conversion failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 0. LEAD RECYCLING ACTION: POST /api/leads?action=recycle_lead
        if ($action === 'recycle_lead') {
            requireRole(['Superadmin', 'Admin', 'Manager', 'Sales Associate'], $user);
            $leadId = isset($data['lead_id']) ? intval($data['lead_id']) : 0;
            if (!$leadId) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead ID required for recycling."]);
                exit();
            }

            try {
                $chk = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chk->execute([$leadId, $tenant_id]);
                $lead = $chk->fetch(PDO::FETCH_ASSOC);

                if (!$lead) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found."]);
                    exit();
                }

                $currentTags = array_filter(array_map('trim', explode(',', $lead['tags'] ?? '')));
                if (!in_array('Recycled', $currentTags)) {
                    $currentTags[] = 'Recycled';
                }
                $newTags = implode(', ', $currentTags);

                $newScore = computeLeadScore($lead['value'], $lead['email'], $lead['contact_number'], $lead['source'], 'New');

                $upStmt = $pdo->prepare("
                    UPDATE leads 
                    SET status = 'New', delegation_status = 'Pending', tags = ?, lead_score = ?, competitor = NULL, lost_reason = NULL
                    WHERE id = ? AND tenant_id = ?
                ");
                $upStmt->execute([$newTags, $newScore, $leadId, $tenant_id]);

                $actStmt = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    VALUES (?, ?, 'Stage Change', ?, ?)
                ");
                $actStmt->execute([
                    $leadId,
                    $userFullName,
                    "Lead recycled from '{$lead['status']}' back to 'New' nurture pool by {$userFullName}.",
                    $tenant_id
                ]);

                echo json_encode([
                    "success" => true,
                    "message" => "Lead successfully recycled to nurture pool.",
                    "new_score" => $newScore
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // 0.1 BATCH RECALCULATE DECAY-ADJUSTED SCORES: POST /api/leads?action=recalculate_all_scores
        if ($action === 'recalculate_all_scores') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            try {
                $allStmt = $pdo->prepare("SELECT id, value, email, contact_number, source, status, created_at FROM leads WHERE tenant_id = ? AND is_deleted = 0");
                $allStmt->execute([$tenant_id]);
                $allLeads = $allStmt->fetchAll(PDO::FETCH_ASSOC);

                $updatedCount = 0;
                $upScoreStmt = $pdo->prepare("UPDATE leads SET lead_score = ? WHERE id = ? AND tenant_id = ?");

                foreach ($allLeads as $ld) {
                    $actStmt = $pdo->prepare("SELECT COUNT(*) as act_count, MAX(logged_at) as last_act FROM lead_activities WHERE lead_id = ? AND tenant_id = ?");
                    $actStmt->execute([$ld['id'], $tenant_id]);
                    $actData = $actStmt->fetch(PDO::FETCH_ASSOC);
                    $actCount = intval($actData['act_count'] ?? 0);
                    $lastAct = $actData['last_act'] ?: $ld['created_at'];

                    $daysSinceLastAct = max(0, floor((time() - strtotime($lastAct)) / 86400));
                    $newScore = computeLeadScore($ld['value'], $ld['email'], $ld['contact_number'], $ld['source'], $ld['status'], $daysSinceLastAct, $actCount);

                    $upScoreStmt->execute([$newScore, $ld['id'], $tenant_id]);
                    $updatedCount++;
                }

                echo json_encode([
                    "success" => true,
                    "message" => "Recalculated decay-adjusted scores for {$updatedCount} leads.",
                    "updated_count" => $updatedCount
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // 1. DUPLICATE CHECK UTILITY: POST /api/leads?action=check_duplicate
        if ($action === 'check_duplicate') {
            $checkEmail = !empty($data['email']) ? trim($data['email']) : null;
            $checkPhone = !empty($data['contact_number']) ? trim($data['contact_number']) : null;
            $excludeId = !empty($data['exclude_id']) ? intval($data['exclude_id']) : 0;

            if (!$checkEmail && !$checkPhone) {
                echo json_encode(["success" => true, "is_duplicate" => false]);
                exit();
            }

            try {
                $dupQuery = "SELECT id, name, email, contact_number, status, source, value, agent, created_at, tags, remarks FROM leads WHERE tenant_id = ? AND is_deleted = 0 AND id != ? AND (";
                $dupParams = [$tenant_id, $excludeId];
                $orClauses = [];
                if ($checkEmail) {
                    $orClauses[] = "LOWER(email) = LOWER(?)";
                    $dupParams[] = $checkEmail;
                }
                if ($checkPhone) {
                    $orClauses[] = "contact_number = ?";
                    $dupParams[] = $checkPhone;
                }
                $dupQuery .= implode(" OR ", $orClauses) . ") LIMIT 1";

                $dupStmt = $pdo->prepare($dupQuery);
                $dupStmt->execute($dupParams);
                $match = $dupStmt->fetch(PDO::FETCH_ASSOC);

                echo json_encode([
                    "success" => true,
                    "is_duplicate" => !!$match,
                    "existing_lead" => $match ?: null
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
                exit();
            }
        }

        // 1.1 MERGE LEADS WIZARD ACTION: POST /api/leads?action=merge_leads
        if ($action === 'merge_leads') {
            requireRole(['Superadmin', 'Admin', 'Manager', 'Sales Associate'], $user);
            $primaryLeadId = isset($data['primary_lead_id']) ? intval($data['primary_lead_id']) : 0;
            $duplicateLeadIds = isset($data['duplicate_lead_ids']) && is_array($data['duplicate_lead_ids']) 
                ? array_map('intval', array_diff($data['duplicate_lead_ids'], [$primaryLeadId])) 
                : [];
            $mergedFields = isset($data['merged_fields']) && is_array($data['merged_fields']) ? $data['merged_fields'] : [];

            if ($primaryLeadId <= 0 || empty($duplicateLeadIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Primary lead ID and at least one duplicate lead ID are required."]);
                exit();
            }

            try {
                $pdo->beginTransaction();

                // Verify primary lead exists and belongs to tenant
                $chkPrimary = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chkPrimary->execute([$primaryLeadId, $tenant_id]);
                $primaryLead = $chkPrimary->fetch(PDO::FETCH_ASSOC);

                if (!$primaryLead) {
                    $pdo->rollBack();
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Primary lead record not found or has been deleted."]);
                    exit();
                }

                // Verify duplicate leads belong to tenant
                $inDupPlaceholders = implode(',', array_fill(0, count($duplicateLeadIds), '?'));
                $chkDups = $pdo->prepare("SELECT id, name, value, tags, remarks FROM leads WHERE id IN ($inDupPlaceholders) AND tenant_id = ? AND is_deleted = 0");
                $chkDups->execute(array_merge($duplicateLeadIds, [$tenant_id]));
                $dupsFound = $chkDups->fetchAll(PDO::FETCH_ASSOC);

                if (count($dupsFound) === 0) {
                    $pdo->rollBack();
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "None of the specified duplicate leads were found."]);
                    exit();
                }

                // Extract final merged attributes
                $finalName = !empty($mergedFields['name']) ? trim($mergedFields['name']) : $primaryLead['name'];
                $finalEmail = isset($mergedFields['email']) ? (trim($mergedFields['email']) ?: null) : $primaryLead['email'];
                $finalPhone = isset($mergedFields['contact_number']) ? (trim($mergedFields['contact_number']) ?: null) : $primaryLead['contact_number'];
                $finalSource = !empty($mergedFields['source']) ? trim($mergedFields['source']) : $primaryLead['source'];
                $finalStatus = !empty($mergedFields['status']) ? trim($mergedFields['status']) : $primaryLead['status'];
                $finalValue = isset($mergedFields['value']) ? floatval($mergedFields['value']) : floatval($primaryLead['value']);
                $finalAgent = !empty($mergedFields['agent']) ? trim($mergedFields['agent']) : $primaryLead['agent'];
                $finalRemarks = isset($mergedFields['remarks']) ? trim($mergedFields['remarks']) : $primaryLead['remarks'];
                $finalTags = isset($mergedFields['tags']) ? trim($mergedFields['tags']) : $primaryLead['tags'];

                // Calculate updated score for primary lead
                $newScore = computeLeadScore($finalValue, $finalEmail, $finalPhone, $finalSource, $finalStatus);

                // 1. Update Primary Lead record
                $upPrimaryStmt = $pdo->prepare("
                    UPDATE leads 
                    SET name = ?, email = ?, contact_number = ?, source = ?, status = ?, 
                        value = ?, agent = ?, remarks = ?, tags = ?, lead_score = ?
                    WHERE id = ? AND tenant_id = ?
                ");
                $upPrimaryStmt->execute([
                    $finalName, $finalEmail, $finalPhone, $finalSource, $finalStatus,
                    $finalValue, $finalAgent, $finalRemarks, $finalTags, $newScore,
                    $primaryLeadId, $tenant_id
                ]);

                // 2. Re-assign all related activities, tasks, proposals, payments, and tracking
                $relinkTables = [
                    'lead_activities' => 'lead_id',
                    'tasks' => 'lead_id',
                    'lead_payments' => 'lead_id',
                    'lead_proposals' => 'lead_id',
                    'lead_email_tracking' => 'lead_id'
                ];

                $relinkedSummary = [];
                foreach ($relinkTables as $tbl => $col) {
                    $relinkSql = "UPDATE {$tbl} SET {$col} = ? WHERE {$col} IN ($inDupPlaceholders) AND tenant_id = ?";
                    $relinkStmt = $pdo->prepare($relinkSql);
                    $relinkStmt->execute(array_merge([$primaryLeadId], $duplicateLeadIds, [$tenant_id]));
                    $relinkedSummary[$tbl] = $relinkStmt->rowCount();
                }

                // 3. Log audit entry on the primary lead
                $dupNames = array_map(function($d) { return "#{$d['id']} ({$d['name']})"; }, $dupsFound);
                $logDetails = "Merged " . count($dupsFound) . " duplicate lead(s) [" . implode(', ', $dupNames) . "] into this primary record by " . $userFullName . ". All associated touchpoints, tasks, and proposals transferred.";
                
                $actStmt = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    VALUES (?, ?, 'Status Change', ?, ?)
                ");
                $actStmt->execute([$primaryLeadId, $userFullName, $logDetails, $tenant_id]);

                // 4. Soft-delete the duplicate leads
                $delDupsStmt = $pdo->prepare("UPDATE leads SET is_deleted = 1 WHERE id IN ($inDupPlaceholders) AND tenant_id = ?");
                $delDupsStmt->execute(array_merge($duplicateLeadIds, [$tenant_id]));

                $pdo->commit();

                echo json_encode([
                    "success" => true,
                    "message" => "Successfully merged " . count($dupsFound) . " duplicate record(s) into Master Lead #{$primaryLeadId}.",
                    "primary_lead_id" => $primaryLeadId,
                    "relinked_data" => $relinkedSummary
                ]);
                exit();
            } catch (PDOException $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Lead merge failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 2. BULK ASSIGN AGENT: POST /api/leads?action=bulk_assign
        if ($action === 'bulk_assign') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $leadIds = isset($data['lead_ids']) && is_array($data['lead_ids']) ? array_map('intval', $data['lead_ids']) : [];
            $agentName = !empty($data['agent']) ? trim($data['agent']) : 'Unassigned';

            if (empty($leadIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "No leads selected for assignment."]);
                exit();
            }

            try {
                $inQuery = implode(',', array_fill(0, count($leadIds), '?'));
                $stmt = $pdo->prepare("UPDATE leads SET agent = ?, delegation_status = 'Pending' WHERE id IN ($inQuery) AND tenant_id = ?");
                $params = array_merge([$agentName], $leadIds, [$tenant_id]);
                $stmt->execute($params);
                $affected = $stmt->rowCount();

                // Log audit for bulk assign
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
                foreach ($leadIds as $lid) {
                    $actStmt->execute([$lid, $userFullName, "Lead delegated in bulk to " . $agentName . " by " . $userFullName . ".", $tenant_id]);
                }

                // In-App Notification: Alert agent of bulk assignment
                if ($agentName !== 'Unassigned') {
                    $targetUid = findUserIdByAgentName($pdo, $tenant_id, $agentName);
                    if ($targetUid) {
                        emitInAppNotification(
                            $pdo,
                            $tenant_id,
                            $targetUid,
                            'lead_assigned',
                            "Mass Lead Assignment: {$affected} Leads",
                            "{$userFullName} assigned {$affected} leads to your pipeline.",
                            "/feature/leads/leads",
                            'lead',
                            null
                        );
                    }
                }

                echo json_encode(["success" => true, "message" => "Successfully assigned {$affected} leads to {$agentName}.", "affected" => $affected]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Bulk assign failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 3. BULK STATUS UPDATE: POST /api/leads?action=bulk_status
        if ($action === 'bulk_status') {
            $leadIds = isset($data['lead_ids']) && is_array($data['lead_ids']) ? array_map('intval', $data['lead_ids']) : [];
            $newStatus = !empty($data['status']) ? trim($data['status']) : '';

            if (empty($leadIds) || empty($newStatus)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead IDs and target status are required."]);
                exit();
            }

            $targetNorm = normalizeLeadStage($newStatus);
            if (!$targetNorm) {
                http_response_code(422);
                echo json_encode(["success" => false, "error" => "Invalid pipeline stage: '{$newStatus}'. Allowed stages are: New, Contacted, Qualified, Closed (Won), Lost."]);
                exit();
            }

            try {
                // Validate state machine transitions for all selected leads
                $inQueryCheck = implode(',', array_fill(0, count($leadIds), '?'));
                $statusStmt = $pdo->prepare("SELECT id, name, status FROM leads WHERE id IN ($inQueryCheck) AND tenant_id = ?");
                $statusStmt->execute(array_merge($leadIds, [$tenant_id]));
                $leadStatuses = $statusStmt->fetchAll(PDO::FETCH_ASSOC);

                $invalidTransitions = [];
                foreach ($leadStatuses as $ls) {
                    $res = validateStageTransition($ls['status'], $targetNorm);
                    if (!$res['valid']) {
                        $invalidTransitions[] = "Lead #{$ls['id']} ('{$ls['name']}') is currently in stage '{$ls['status']}' and cannot transition directly to '{$targetNorm}'.";
                    } elseif ($targetNorm === 'Closed') {
                        $closureCheck = validateDealClosureApproval($pdo, $tenant_id, $ls['id'], 'Closed');
                        if (!$closureCheck['allowed']) {
                            $invalidTransitions[] = $closureCheck['error'];
                        }
                    }
                }

                if (!empty($invalidTransitions)) {
                    http_response_code(422);
                    echo json_encode([
                        "success" => false,
                        "error" => "Bulk transition rejected: " . implode(" ", array_slice($invalidTransitions, 0, 3)),
                        "details" => $invalidTransitions
                    ]);
                    exit();
                }

                $newStatus = $targetNorm;
                // If SA, verify they only update their own leads
                if ($isSA) {
                    $inQuery = implode(',', array_fill(0, count($leadIds), '?'));
                    $chkStmt = $pdo->prepare("SELECT id FROM leads WHERE id IN ($inQuery) AND tenant_id = ? AND (agent = ? OR agent = ?)");
                    $chkParams = array_merge($leadIds, [$tenant_id, $userFullName, $user['first_name']]);
                    $chkStmt->execute($chkParams);
                    $allowedIds = $chkStmt->fetchAll(PDO::FETCH_COLUMN);
                    if (count($allowedIds) !== count($leadIds)) {
                        http_response_code(403);
                        echo json_encode(["success" => false, "error" => "You can only change status on leads assigned to you."]);
                        exit();
                    }
                }

                $inQuery = implode(',', array_fill(0, count($leadIds), '?'));
                $stmt = $pdo->prepare("UPDATE leads SET status = ? WHERE id IN ($inQuery) AND tenant_id = ?");
                $params = array_merge([$newStatus], $leadIds, [$tenant_id]);
                $stmt->execute($params);
                $affected = $stmt->rowCount();

                // Re-calculate scores and log activities
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Stage Change', ?, ?)");
                foreach ($leadIds as $lid) {
                    $actStmt->execute([$lid, $userFullName, "Bulk stage change to " . $newStatus . " by " . $userFullName . ".", $tenant_id]);
                }

                echo json_encode(["success" => true, "message" => "Updated status for {$affected} leads to {$newStatus}.", "affected" => $affected]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Bulk status change failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 4. BULK DELETE: POST /api/leads?action=bulk_delete
        if ($action === 'bulk_delete') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $leadIds = isset($data['lead_ids']) && is_array($data['lead_ids']) ? array_map('intval', $data['lead_ids']) : [];

            if (empty($leadIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "No leads selected for deletion."]);
                exit();
            }

            try {
                $inQuery = implode(',', array_fill(0, count($leadIds), '?'));
                $stmt = $pdo->prepare("UPDATE leads SET is_deleted = 1 WHERE id IN ($inQuery) AND tenant_id = ?");
                $params = array_merge($leadIds, [$tenant_id]);
                $stmt->execute($params);
                $affected = $stmt->rowCount();

                // Log audit trail
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
                foreach ($leadIds as $lid) {
                    $actStmt->execute([$lid, $userFullName, "Lead soft-deleted via bulk action by " . $userFullName . ".", $tenant_id]);
                }

                echo json_encode(["success" => true, "message" => "Successfully deleted {$affected} leads.", "affected" => $affected]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Bulk delete failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 4.1 BULK EMAIL ENGINE: POST /api/leads?action=bulk_email
        if ($action === 'bulk_email') {
            requireRole(['Superadmin', 'Admin', 'Manager', 'Sales Associate'], $user);
            $leadIds = isset($data['lead_ids']) && is_array($data['lead_ids']) ? array_map('intval', $data['lead_ids']) : [];
            $subjectTpl = !empty($data['subject']) ? trim($data['subject']) : '';
            $bodyTpl = !empty($data['body_html']) ? trim($data['body_html']) : '';

            if (empty($leadIds)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "No leads selected for bulk email."]);
                exit();
            }

            if (empty($subjectTpl) || empty($bodyTpl)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Subject and email body are required."]);
                exit();
            }

            try {
                $placeholders = implode(',', array_fill(0, count($leadIds), '?'));
                $stmt = $pdo->prepare("
                    SELECT id, name, email, contact_number, source, status, value, agent 
                    FROM leads 
                    WHERE id IN ($placeholders) AND tenant_id = ? AND is_deleted = 0
                ");
                $stmt->execute(array_merge($leadIds, [$tenant_id]));
                $recipients = $stmt->fetchAll(PDO::FETCH_ASSOC);

                $sentCount = 0;
                $skippedCount = 0;
                $errors = [];

                require_once __DIR__ . '/../../core/mailer.php';

                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Email', ?, ?)");
                
                $trackStmt = $pdo->prepare("INSERT INTO lead_email_tracking (tracking_hash, lead_id, subject, recipient_email, tenant_id) VALUES (?, ?, ?, ?, ?)");

                foreach ($recipients as $recipient) {
                    $recipientEmail = trim($recipient['email'] ?? '');
                    if (empty($recipientEmail) || !filter_var($recipientEmail, FILTER_VALIDATE_EMAIL)) {
                        $skippedCount++;
                        continue;
                    }

                    // Token interpolation
                    $trackingHash = bin2hex(random_bytes(16));
                    $trackingPixel = '<img src="' . (isset($_SERVER['HTTP_HOST']) ? (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? 'https' : 'http') . '://' . $_SERVER['HTTP_HOST'] : '') . '/lead/api/email-tracker?t=' . $trackingHash . '" width="1" height="1" style="display:none;" alt="" />';

                    $replaceMap = [
                        '{{name}}' => $recipient['name'],
                        '{{client_name}}' => $recipient['name'],
                        '{{email}}' => $recipientEmail,
                        '{{phone}}' => $recipient['contact_number'] ?: '',
                        '{{agent}}' => $recipient['agent'] ?: $userFullName,
                        '{{agent_name}}' => $recipient['agent'] ?: $userFullName,
                        '{{value}}' => number_format(floatval($recipient['value']), 2),
                        '{{status}}' => $recipient['status'],
                        '{{source}}' => $recipient['source'],
                        '{{date}}' => date('M d, Y')
                    ];

                    $subject = str_replace(array_keys($replaceMap), array_values($replaceMap), $subjectTpl);
                    $bodyHtml = str_replace(array_keys($replaceMap), array_values($replaceMap), $bodyTpl) . $trackingPixel;

                    try {
                        $mailer = getMailer($pdo, $tenant_id);
                        $mailer->addAddress($recipientEmail, $recipient['name']);
                        $mailer->isHTML(true);
                        $mailer->Subject = $subject;
                        $mailer->Body = $bodyHtml;
                        $mailer->AltBody = strip_tags($bodyHtml);

                        $mailer->send();

                        // Log activity
                        $actStmt->execute([
                            $recipient['id'],
                            $userFullName,
                            "Bulk email dispatched: '{$subject}' to {$recipientEmail}",
                            $tenant_id
                        ]);

                        // Log tracking
                        try {
                            $trackStmt->execute([$trackingHash, $recipient['id'], $subject, $recipientEmail, $tenant_id]);
                        } catch (\Exception $te) {}

                        $sentCount++;
                    } catch (\Exception $me) {
                        $errors[] = "Failed sending to {$recipient['name']} ({$recipientEmail}): " . $me->getMessage();
                        $skippedCount++;
                    }
                }

                echo json_encode([
                    "success" => true,
                    "message" => "Bulk email processed: {$sentCount} dispatched successfully, {$skippedCount} skipped/failed.",
                    "sent_count" => $sentCount,
                    "skipped_count" => $skippedCount,
                    "errors" => $errors
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Bulk email failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 5. VALIDATE IMPORT: POST /api/leads?action=validate_import
        if ($action === 'validate_import') {
            $leadsList = isset($data['leads']) && is_array($data['leads']) ? $data['leads'] : [];
            if (empty($leadsList)) {
                echo json_encode(["success" => true, "total" => 0, "duplicates" => 0, "invalid_names" => 0, "valid_count" => 0]);
                exit();
            }

            try {
                $existingStmt = $pdo->prepare("SELECT email, contact_number FROM leads WHERE tenant_id = ? AND is_deleted = 0");
                $existingStmt->execute([$tenant_id]);
                $existingRows = $existingStmt->fetchAll(PDO::FETCH_ASSOC);

                $existingEmails = [];
                $existingPhones = [];
                foreach ($existingRows as $row) {
                    if (!empty($row['email'])) $existingEmails[strtolower(trim($row['email']))] = true;
                    if (!empty($row['contact_number'])) $existingPhones[trim($row['contact_number'])] = true;
                }

                $duplicatesCount = 0;
                $invalidNamesCount = 0;
                $validCount = 0;
                $sampleDuplicates = [];

                foreach ($leadsList as $idx => $row) {
                    $name = !empty($row['name']) ? trim($row['name']) : '';
                    if (empty($name)) {
                        $invalidNamesCount++;
                        continue;
                    }
                    $email = !empty($row['email']) ? strtolower(trim($row['email'])) : null;
                    $phone = !empty($row['contact_number']) ? trim($row['contact_number']) : (!empty($row['phone']) ? trim($row['phone']) : null);

                    $isDup = false;
                    $matchedOn = null;
                    if ($email && isset($existingEmails[$email])) {
                        $isDup = true;
                        $matchedOn = "Email: " . $email;
                    } elseif ($phone && isset($existingPhones[$phone])) {
                        $isDup = true;
                        $matchedOn = "Phone: " . $phone;
                    }

                    if ($isDup) {
                        $duplicatesCount++;
                        if (count($sampleDuplicates) < 5) {
                            $sampleDuplicates[] = [
                                "row" => $idx + 1,
                                "name" => $name,
                                "match" => $matchedOn
                            ];
                        }
                    } else {
                        $validCount++;
                    }
                }

                echo json_encode([
                    "success" => true,
                    "total" => count($leadsList),
                    "valid_count" => $validCount,
                    "duplicates" => $duplicatesCount,
                    "invalid_names" => $invalidNamesCount,
                    "sample_duplicates" => $sampleDuplicates
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Validation check failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 5.1 UNDO IMPORT BATCH: POST /api/leads?action=undo_import
        if ($action === 'undo_import') {
            requireRole(['Superadmin', 'Admin', 'Manager'], $user);
            $batchUuid = !empty($data['batch_uuid']) ? trim($data['batch_uuid']) : '';
            $importId = !empty($data['import_id']) ? intval($data['import_id']) : 0;

            if (empty($batchUuid) && empty($importId)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Batch UUID or Import ID is required to undo an import."]);
                exit();
            }

            try {
                // Find import record
                if (!empty($batchUuid)) {
                    $chkStmt = $pdo->prepare("SELECT * FROM lead_imports WHERE batch_uuid = ? AND tenant_id = ?");
                    $chkStmt->execute([$batchUuid, $tenant_id]);
                } else {
                    $chkStmt = $pdo->prepare("SELECT * FROM lead_imports WHERE id = ? AND tenant_id = ?");
                    $chkStmt->execute([$importId, $tenant_id]);
                }
                $importRecord = $chkStmt->fetch(PDO::FETCH_ASSOC);

                if (!$importRecord) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Import batch not found."]);
                    exit();
                }

                if ($importRecord['status'] === 'Reverted') {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "This import batch has already been reverted."]);
                    exit();
                }

                $batchUuid = $importRecord['batch_uuid'];
                $fileName = $importRecord['file_name'];

                // Soft-delete all leads belonging to this import batch
                $delStmt = $pdo->prepare("UPDATE leads SET is_deleted = 1 WHERE import_batch_id = ? AND tenant_id = ?");
                $delStmt->execute([$batchUuid, $tenant_id]);
                $revertedLeadsCount = $delStmt->rowCount();

                // If import_batch_id matched 0 rows, fallback to imported_lead_ids JSON
                if ($revertedLeadsCount === 0 && !empty($importRecord['imported_lead_ids'])) {
                    $leadIds = json_decode($importRecord['imported_lead_ids'], true);
                    if (!empty($leadIds) && is_array($leadIds)) {
                        $inPlaceholders = implode(',', array_fill(0, count($leadIds), '?'));
                        $fbStmt = $pdo->prepare("UPDATE leads SET is_deleted = 1 WHERE id IN ($inPlaceholders) AND tenant_id = ?");
                        $params = array_merge($leadIds, [$tenant_id]);
                        $fbStmt->execute($params);
                        $revertedLeadsCount = $fbStmt->rowCount();
                    }
                }

                // Update import status to Reverted
                $upStmt = $pdo->prepare("UPDATE lead_imports SET status = 'Reverted', reverted_at = NOW() WHERE id = ? AND tenant_id = ?");
                $upStmt->execute([$importRecord['id'], $tenant_id]);

                // Record audit activity log for workspace
                $actStmt = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    SELECT id, ?, 'Status Change', ?, ?
                    FROM leads WHERE import_batch_id = ? AND tenant_id = ? LIMIT 1
                ");
                $actStmt->execute([
                    $userFullName,
                    "Import batch '{$fileName}' ({$batchUuid}) reverted by {$userFullName}. {$revertedLeadsCount} leads removed.",
                    $tenant_id,
                    $batchUuid,
                    $tenant_id
                ]);

                echo json_encode([
                    "success" => true,
                    "message" => "Import batch '{$fileName}' successfully reverted. {$revertedLeadsCount} leads removed.",
                    "reverted_count" => $revertedLeadsCount,
                    "batch_uuid" => $batchUuid
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Undo import failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 5.2 BULK IMPORT ENGINE: POST /api/leads?action=bulk_import
        if ($action === 'bulk_import') {
            $leadsList = isset($data['leads']) && is_array($data['leads']) ? $data['leads'] : [];
            $skipDuplicates = !empty($data['skip_duplicates']);
            $duplicateMode = !empty($data['duplicate_mode']) ? trim($data['duplicate_mode']) : ($skipDuplicates ? 'skip' : 'allow');
            $defaultAgent = !empty($data['default_agent']) ? trim($data['default_agent']) : ($isSA ? $userFullName : 'Unassigned');
            $fileName = !empty($data['file_name']) ? trim($data['file_name']) : 'leads_import.csv';

            if (empty($leadsList)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "No lead rows provided for import."]);
                exit();
            }

            try {
                $batchUuid = 'imp_' . substr(bin2hex(random_bytes(6)), 0, 12) . '_' . time();
                $importedCount = 0;
                $updatedCount = 0;
                $skippedCount = 0;
                $duplicateCount = 0;
                $createdLeadIds = [];
                $errors = [];

                // Pre-fetch existing emails and phones for fast deduplication check
                $existingStmt = $pdo->prepare("SELECT id, email, contact_number FROM leads WHERE tenant_id = ? AND is_deleted = 0");
                $existingStmt->execute([$tenant_id]);
                $existingRows = $existingStmt->fetchAll(PDO::FETCH_ASSOC);

                $existingEmails = [];
                $existingPhones = [];
                foreach ($existingRows as $row) {
                    if (!empty($row['email'])) $existingEmails[strtolower(trim($row['email']))] = intval($row['id']);
                    if (!empty($row['contact_number'])) $existingPhones[trim($row['contact_number'])] = intval($row['id']);
                }

                $insertStmt = $pdo->prepare("
                    INSERT INTO leads (name, email, contact_number, source, status, value, agent, delegation_status, remarks, tags, lead_score, import_batch_id, tenant_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");

                $updateStmt = $pdo->prepare("
                    UPDATE leads 
                    SET name = ?, source = ?, status = ?, value = ?, remarks = ?, tags = ?, lead_score = ?
                    WHERE id = ? AND tenant_id = ?
                ");

                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");

                foreach ($leadsList as $idx => $row) {
                    $name = !empty($row['name']) ? trim($row['name']) : '';
                    if (empty($name)) {
                        $errors[] = "Row #" . ($idx + 1) . ": Lead name is missing.";
                        $skippedCount++;
                        continue;
                    }

                    $source = !empty($row['source']) ? trim($row['source']) : 'Import';
                    $status = !empty($row['status']) ? trim($row['status']) : 'New';
                    $email = !empty($row['email']) ? trim($row['email']) : null;
                    $phone = !empty($row['contact_number']) ? trim($row['contact_number']) : (!empty($row['phone']) ? trim($row['phone']) : null);
                    $value = isset($row['value']) ? floatval($row['value']) : 0.00;
                    $agent = !empty($row['agent']) ? trim($row['agent']) : $defaultAgent;
                    $remarks = !empty($row['remarks']) ? trim($row['remarks']) : null;
                    $tags = !empty($row['tags']) ? trim($row['tags']) : 'Imported';

                    // Duplicate check
                    $existingLeadId = null;
                    if ($email && isset($existingEmails[strtolower($email)])) {
                        $existingLeadId = $existingEmails[strtolower($email)];
                    } elseif ($phone && isset($existingPhones[$phone])) {
                        $existingLeadId = $existingPhones[$phone];
                    }

                    if ($existingLeadId) {
                        $duplicateCount++;
                        if ($duplicateMode === 'skip') {
                            $skippedCount++;
                            continue;
                        } elseif ($duplicateMode === 'update') {
                            $leadScore = computeLeadScore($value, $email, $phone, $source, $status);
                            $updateStmt->execute([
                                $name,
                                $source,
                                $status,
                                $value,
                                $remarks,
                                $tags,
                                $leadScore,
                                $existingLeadId,
                                $tenant_id
                            ]);
                            $actStmt->execute([
                                $existingLeadId,
                                $userFullName,
                                "Lead details enriched via bulk import file '{$fileName}' by {$userFullName}.",
                                $tenant_id
                            ]);
                            $updatedCount++;
                            continue;
                        }
                        // If 'allow', falls through to insert
                    }

                    $leadScore = computeLeadScore($value, $email, $phone, $source, $status);
                    $delegationStatus = ($agent !== 'Unassigned') ? 'Accepted' : 'None';

                    $insertStmt->execute([
                        $name,
                        $email,
                        $phone,
                        $source,
                        $status,
                        $value,
                        $agent,
                        $delegationStatus,
                        $remarks,
                        $tags,
                        $leadScore,
                        $batchUuid,
                        $tenant_id
                    ]);
                    $newId = $pdo->lastInsertId();
                    $createdLeadIds[] = intval($newId);

                    // Auto-delegate unassigned imported lead if enabled
                    if ($agent === 'Unassigned' || empty($agent)) {
                        autoDelegateLeadOrSale($pdo, $tenant_id, $newId, 'lead', 'Bulk CSV Import');
                    }

                    // Register existing to prevent internal batch duplicates
                    if ($email) $existingEmails[strtolower($email)] = intval($newId);
                    if ($phone) $existingPhones[$phone] = intval($newId);

                    $actStmt->execute([
                        $newId,
                        $userFullName,
                        "Lead registered via bulk import '{$fileName}' [Batch: {$batchUuid}] by {$userFullName}.",
                        $tenant_id
                    ]);

                    $importedCount++;
                }

                // Log the import batch into lead_imports table
                $insImpStmt = $pdo->prepare("
                    INSERT INTO lead_imports (
                        batch_uuid, file_name, total_rows, imported_count, 
                        skipped_count, duplicate_count, imported_lead_ids, created_by, status, tenant_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Completed', ?)
                ");
                $insImpStmt->execute([
                    $batchUuid,
                    $fileName,
                    count($leadsList),
                    $importedCount,
                    $skippedCount,
                    $duplicateCount,
                    json_encode($createdLeadIds),
                    $userFullName,
                    $tenant_id
                ]);

                echo json_encode([
                    "success" => true,
                    "message" => "Batch import completed: {$importedCount} leads created, {$updatedCount} updated, {$skippedCount} skipped ({$duplicateCount} duplicates detected).",
                    "batch_uuid" => $batchUuid,
                    "imported" => $importedCount,
                    "updated" => $updatedCount,
                    "skipped" => $skippedCount,
                    "duplicates" => $duplicateCount,
                    "errors" => $errors
                ]);
                exit();
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Import processing failed: " . $e->getMessage()]);
                exit();
            }
        }

        // 6. STANDARD SINGLE LEAD CREATION
        if (isset($data['name']) && isset($data['source'])) {
            $name = trim($data['name']);
            $source = trim($data['source']);
            $email = isset($data['email']) && trim($data['email']) !== '' ? trim($data['email']) : null;
            $contact_number = isset($data['contact_number']) && trim($data['contact_number']) !== '' ? trim($data['contact_number']) : null;

            if (empty($name)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Lead name is required."]);
                break;
            }

            if (!isValidEmail($email)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Email format."]);
                break;
            }
            if (!isValidPhone($contact_number)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Contact Number format. Must be between 7 and 15 digits."]);
                break;
            }

            try {
                $rawStatus = isset($data['status']) ? trim($data['status']) : 'New';
                $initStageCheck = validateInitialLeadStage($rawStatus);
                if (!$initStageCheck['valid']) {
                    http_response_code(422);
                    echo json_encode(["success" => false, "error" => $initStageCheck['error']]);
                    break;
                }
                $status = $initStageCheck['normalized'];

                $value = isset($data['value']) ? floatval($data['value']) : 0.00;
                $remarks = isset($data['remarks']) ? $data['remarks'] : null;
                $tags = isset($data['tags']) ? trim($data['tags']) : null;

                // RBAC: If created by a Sales Associate, auto-assign to them
                if ($isSA) {
                    $agent = $userFullName;
                    $delegation_status = 'Accepted';
                } else {
                    $agent = !empty($data['agent']) ? trim($data['agent']) : 'Unassigned';
                    $delegation_status = isset($data['delegation_status']) ? trim($data['delegation_status']) : ($agent !== 'Unassigned' ? 'Pending' : 'None');
                }

                // Compute automated lead score
                $leadScore = isset($data['lead_score']) ? intval($data['lead_score']) : computeLeadScore($value, $email, $contact_number, $source, $status);

                // If merge with existing lead was requested
                if (!empty($data['merge_with_existing']) && !empty($data['existing_lead_id'])) {
                    $existingId = intval($data['existing_lead_id']);
                    $enrichRemarks = $remarks ? "Additional merged note: " . $remarks : "";
                    $upStmt = $pdo->prepare("
                        UPDATE leads 
                        SET value = GREATEST(value, ?),
                            remarks = CASE 
                                WHEN remarks IS NULL OR remarks = '' THEN ? 
                                WHEN ? != '' THEN CONCAT(remarks, ' | ', ?) 
                                ELSE remarks 
                            END
                        WHERE id = ? AND tenant_id = ? AND is_deleted = 0
                    ");
                    $upStmt->execute([$value, $enrichRemarks, $enrichRemarks, $enrichRemarks, $existingId, $tenant_id]);

                    // Add activity note
                    $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Status Change', ?, ?)");
                    $actStmt->execute([
                        $existingId,
                        $userFullName,
                        "Inquiry for '{$name}' merged into existing lead record by {$userFullName}.",
                        $tenant_id
                    ]);

                    echo json_encode([
                        "success" => true,
                        "merged" => true,
                        "lead_id" => $existingId,
                        "message" => "Successfully merged inquiry into existing lead #{$existingId}."
                    ]);
                    break;
                }

                $territoryInput = isset($data['territory']) && trim($data['territory']) !== '' ? trim($data['territory']) : null;
                $territory = resolveLeadTerritory($pdo, $tenant_id, $territoryInput, $contact_number, $email, $remarks);

                $customFields = isset($data['custom_fields']) ? (is_array($data['custom_fields']) ? json_encode($data['custom_fields']) : $data['custom_fields']) : null;

                $discountPercent = isset($data['discount_percent']) ? floatval($data['discount_percent']) : 0.00;
                $creditTerms = !empty($data['credit_terms']) ? trim($data['credit_terms']) : 'Standard (Net 30)';

                // Check deal approval triggers on creation
                $approvalStatus = 'None';
                $approvalCheck = checkLeadApprovalTriggers($pdo, $tenant_id, [
                    'value' => $value,
                    'discount_percent' => $discountPercent,
                    'credit_terms' => $creditTerms
                ]);

                if ($approvalCheck['requires_approval']) {
                    if (in_array($user['role'], ['Manager', 'Admin', 'Superadmin'])) {
                        $approvalStatus = 'Approved';
                    } else {
                        $approvalStatus = 'Pending';
                    }
                }

                $stmt = $pdo->prepare("INSERT INTO leads (name, email, contact_number, source, territory, status, value, discount_percent, credit_terms, approval_status, agent, delegation_status, remarks, tags, lead_score, custom_fields, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
                $stmt->execute([$name, $email, $contact_number, $source, $territory, $status, $value, $discountPercent, $creditTerms, $approvalStatus, $agent, $delegation_status, $remarks, $tags, $leadScore, $customFields, $tenant_id]);
                $id = $pdo->lastInsertId();
                
                if (!empty($tags)) {
                    syncLeadTagsJunction($id, $tags, $tenant_id, $pdo);
                }

                if ($approvalStatus === 'Pending') {
                    submitApprovalRequest(
                        $pdo,
                        $tenant_id,
                        $id,
                        $userFullName,
                        $user['id'] ?? null,
                        $value,
                        $discountPercent,
                        $creditTerms,
                        $approvalCheck['summary']
                    );
                }
                
                // Auto-log initial creation activity
                $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
                $actStmt->execute([
                    $id,
                    $userFullName,
                    "Lead registered via " . $source . " (Region: " . ($territory ?: 'General') . ", Score: " . $leadScore . ") with status: " . $status . ".",
                    $tenant_id
                ]);

                // Phase 2: If lead is unassigned, trigger Auto-Delegation Algorithm Engine
                if (!$isSA && ($agent === 'Unassigned' || empty($agent))) {
                    $delRes = autoDelegateLeadOrSale($pdo, $tenant_id, $id, 'lead', 'Lead Creation');
                    if ($delRes && !empty($delRes['agent_name'])) {
                        $agent = $delRes['agent_name'];
                    } else {
                        $autoAgent = runLeadAutoAssignment($id, $tenant_id, $pdo, $userFullName);
                        if ($autoAgent) {
                            $agent = $autoAgent;
                        }
                    }
                }

                // Phase 3: Trigger-based email automation on lead creation (Welcome Email)
                dispatchWorkflowTriggerEmail('lead_created', [
                    'id' => $id,
                    'name' => $name,
                    'email' => $email,
                    'agent' => $agent,
                    'value' => $value
                ], $tenant_id, $pdo);

                // In-App & Push Notification: Notify assigned agent + leadership on unassigned/new SA leads
                $creatorId = intval($user['id'] ?? 0);
                $assignedUid = 0;
                if ($agent && $agent !== 'Unassigned') {
                    $assignedUid = intval(findUserIdByAgentName($pdo, $tenant_id, $agent) ?: 0);
                    if ($assignedUid > 0) {
                        emitInAppNotification(
                            $pdo,
                            $tenant_id,
                            $assignedUid,
                            'lead_assigned',
                            'New Lead Assigned: ' . $name,
                            "{$userFullName} assigned lead '{$name}' (Value: " . number_format(floatval($value), 0) . ") to you.",
                            "/feature/leads/leads?lead_id={$id}",
                            'lead',
                            $id
                        );
                    }
                }
                if ($isSA || $assignedUid <= 0) {
                    emitNotificationToRoles(
                        $pdo,
                        $tenant_id,
                        ['Admin', 'Manager'],
                        'lead_assigned',
                        $assignedUid > 0 ? ('New Lead Added: ' . $name) : ('Unassigned New Lead: ' . $name),
                        $assignedUid > 0
                            ? "{$userFullName} added lead '{$name}' (Source: {$source}, Value: " . number_format(floatval($value), 0) . ")."
                            : "New unassigned lead '{$name}' created by {$userFullName} via {$source}.",
                        "/feature/leads/leads?lead_id={$id}",
                        'lead',
                        $id,
                        $assignedUid > 0 ? $assignedUid : $creatorId
                    );
                }

                http_response_code(201);
                echo json_encode(["success" => true, "message" => "Lead added successfully", "id" => $id, "lead_score" => $leadScore, "agent" => $agent]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to add lead: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Lead name and source are required."]);
        }
        break;

    case 'PUT':
        // Update an existing lead
        $data = json_decode(file_get_contents("php://input"), true);
        if (isset($data['id'])) {
            $leadId = intval($data['id']);
            $email = isset($data['email']) && trim($data['email']) !== '' ? trim($data['email']) : null;
            $contact_number = isset($data['contact_number']) && trim($data['contact_number']) !== '' ? trim($data['contact_number']) : null;

            if (array_key_exists('email', $data) && !isValidEmail($email)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Email format."]);
                break;
            }
            if (array_key_exists('contact_number', $data) && !isValidPhone($contact_number)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid Contact Number format. Must be between 7 and 15 digits."]);
                break;
            }

            try {
                // Verify lead exists and belongs to this tenant
                $chkLead = $pdo->prepare("SELECT * FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
                $chkLead->execute([$leadId, $tenant_id]);
                $existingLead = $chkLead->fetch(PDO::FETCH_ASSOC);

                if (!$existingLead) {
                    http_response_code(404);
                    echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                    break;
                }

                // RBAC: Sales Associates can only modify leads assigned to them
                if ($isSA) {
                    $isAssignedToMe = ($existingLead['agent'] === $userFullName || $existingLead['agent'] === $user['first_name']);
                    if (!$isAssignedToMe && $existingLead['agent'] !== 'Unassigned') {
                        http_response_code(403);
                        echo json_encode(["success" => false, "error" => "Access denied: You can only update leads assigned to you."]);
                        break;
                    }
                    // SA cannot re-assign the lead to a different agent
                    if (isset($data['agent']) && $data['agent'] !== $existingLead['agent'] && $data['agent'] !== $userFullName) {
                        http_response_code(403);
                        echo json_encode(["success" => false, "error" => "Only administrators and managers can delegate leads to other agents."]);
                        break;
                    }
                }

                // Enforce Pipeline Stage State Machine: Reject invalid transitions or statuses with HTTP 422
                if (isset($data['status'])) {
                    $transitionCheck = validateStageTransition($existingLead['status'], $data['status'], $user['role'] ?? null);
                    if (!$transitionCheck['valid']) {
                        http_response_code(422);
                        echo json_encode(["success" => false, "error" => $transitionCheck['error']]);
                        break;
                    }
                    $data['status'] = $transitionCheck['target'];

                    // Enforce Deal Approval Governance: Cannot close/win deal if pending approval or exceeds policy
                    $closureApprovalCheck = validateDealClosureApproval($pdo, $tenant_id, $leadId, $data['status']);
                    if (!$closureApprovalCheck['allowed']) {
                        http_response_code(422);
                        echo json_encode(["success" => false, "error" => $closureApprovalCheck['error']]);
                        break;
                    }
                }

                // Check if deal value, discount, or credit terms trigger approval rules
                $mergedLead = array_merge($existingLead, $data);
                $evalTriggers = checkLeadApprovalTriggers($pdo, $tenant_id, $mergedLead);
                if ($evalTriggers['requires_approval']) {
                    // If values were modified and user is not manager/admin, flag as Pending and submit request
                    $valuesChanged = (isset($data['value']) && floatval($data['value']) != floatval($existingLead['value'])) ||
                                     (isset($data['discount_percent']) && floatval($data['discount_percent']) != floatval($existingLead['discount_percent'] ?? 0)) ||
                                     (isset($data['credit_terms']) && trim($data['credit_terms']) != trim($existingLead['credit_terms'] ?? ''));
                    if ($valuesChanged && !in_array($user['role'], ['Manager', 'Admin', 'Superadmin'])) {
                        $data['approval_status'] = 'Pending';
                        submitApprovalRequest(
                            $pdo,
                            $tenant_id,
                            $leadId,
                            $userFullName,
                            $user['id'] ?? null,
                            $mergedLead['value'] ?? 0,
                            $mergedLead['discount_percent'] ?? 0,
                            $mergedLead['credit_terms'] ?? 'Standard (Net 30)',
                            $evalTriggers['summary']
                        );
                    }
                }

                // Auto-recalculate lead score if relevant fields change and lead_score is not explicitly provided
                if (!isset($data['lead_score'])) {
                    $targetVal = isset($data['value']) ? $data['value'] : $existingLead['value'];
                    $targetEmail = array_key_exists('email', $data) ? $email : $existingLead['email'];
                    $targetPhone = array_key_exists('contact_number', $data) ? $contact_number : $existingLead['contact_number'];
                    $targetSource = isset($data['source']) ? $data['source'] : $existingLead['source'];
                    $targetStatus = isset($data['status']) ? $data['status'] : $existingLead['status'];
                    $data['lead_score'] = computeLeadScore($targetVal, $targetEmail, $targetPhone, $targetSource, $targetStatus);
                }

                $fields = [];
                $params = [];
                $allowedFields = [
                    'name', 'email', 'contact_number', 'source', 'territory', 'status', 'value',
                    'discount_percent', 'credit_terms', 'approval_status',
                    'agent', 'delegation_status', 'remarks', 'sales_status',
                    'received_payment', 'payment_status', 'payment_method',
                    'transaction_reference', 'payment_date', 'finalization_remarks',
                    'lead_score', 'tags', 'competitor', 'lost_reason', 'custom_fields'
                ];

                foreach ($allowedFields as $field) {
                    if (array_key_exists($field, $data)) {
                        $fields[] = "`$field` = ?";
                        if ($field === 'custom_fields' && is_array($data[$field])) {
                            $params[] = json_encode($data[$field]);
                        } else {
                            $params[] = $data[$field];
                        }
                    }
                }
                
                if (count($fields) > 0) {
                    $params[] = $leadId;
                    $params[] = $tenant_id;
                    $sql = "UPDATE leads SET " . implode(", ", $fields) . " WHERE id = ? AND tenant_id = ?";
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute($params);

                    if (array_key_exists('tags', $data)) {
                        syncLeadTagsJunction($leadId, $data['tags'], $tenant_id, $pdo);
                    }

                    // Check if agent changed (reassignment)
                    if (isset($data['agent']) && $data['agent'] !== $existingLead['agent'] && $data['agent'] !== 'Unassigned') {
                        $targetUid = findUserIdByAgentName($pdo, $tenant_id, $data['agent']);
                        if ($targetUid) {
                            $leadName = $data['name'] ?? $existingLead['name'];
                            emitInAppNotification(
                                $pdo,
                                $tenant_id,
                                $targetUid,
                                'lead_assigned',
                                'Lead Reassigned: ' . $leadName,
                                "{$userFullName} assigned lead '{$leadName}' to you.",
                                "/feature/leads/leads?lead_id={$leadId}",
                                'lead',
                                $leadId
                            );
                        }
                    }

                    // Check if status changed and log transition
                    if (isset($data['status']) && $data['status'] !== $existingLead['status']) {
                        $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Stage Change', ?, ?)");
                        $actStmt->execute([
                            $leadId,
                            $userFullName,
                            "Moved stage from " . $existingLead['status'] . " to " . $data['status'] . ".",
                            $tenant_id
                        ]);

                        // In-App Notification: Notify assigned agent of stage change if done by someone else
                        $assignedAgent = $data['agent'] ?? $existingLead['agent'];
                        if ($assignedAgent && $assignedAgent !== 'Unassigned') {
                            $targetUid = findUserIdByAgentName($pdo, $tenant_id, $assignedAgent);
                            if ($targetUid) {
                                $leadName = $data['name'] ?? $existingLead['name'];
                                emitInAppNotification(
                                    $pdo,
                                    $tenant_id,
                                    $targetUid,
                                    'stage_change',
                                    'Stage Changed: ' . $leadName,
                                    "Stage moved from '{$existingLead['status']}' to '{$data['status']}' by {$userFullName}.",
                                    "/feature/leads/pipeline",
                                    'lead',
                                    $leadId
                                );
                            }
                        }

                        // Phase 3: Trigger-based automation & Sales leadership push when deal reaches Closed-Won / Closed-Lost
                        $newStatusLower = strtolower(trim((string)$data['status']));
                        if ($data['status'] === 'Closed-Won' || $newStatusLower === 'won') {
                            $leadWonData = $existingLead;
                            $leadWonData['status'] = $data['status'];
                            if (isset($data['name'])) $leadWonData['name'] = $data['name'];
                            if (isset($data['email'])) $leadWonData['email'] = $data['email'];
                            if (isset($data['agent'])) $leadWonData['agent'] = $data['agent'];
                            if (isset($data['value'])) $leadWonData['value'] = $data['value'];

                            dispatchWorkflowTriggerEmail('lead_won', $leadWonData, $tenant_id, $pdo);

                            $wonTitle = 'Deal Won: ' . ($leadWonData['name'] ?? 'Lead #' . $leadId);
                            $wonValue = number_format(floatval($leadWonData['value'] ?? 0), 0);
                            $wonOwner = $leadWonData['agent'] ?: $userFullName;
                            emitNotificationToRoles(
                                $pdo,
                                $tenant_id,
                                ['Admin', 'Manager'],
                                'stage_change',
                                $wonTitle,
                                "Closed-Won deal worth {$wonValue} closed by {$wonOwner}.",
                                "/feature/leads/sales",
                                'lead',
                                $leadId
                            );
                        } elseif ($data['status'] === 'Closed-Lost' || $newStatusLower === 'lost') {
                            $lostName = $data['name'] ?? $existingLead['name'];
                            emitNotificationToRoles(
                                $pdo,
                                $tenant_id,
                                ['Admin', 'Manager'],
                                'stage_change',
                                'Deal Marked Lost: ' . $lostName,
                                "'{$lostName}' was moved to {$data['status']} by {$userFullName}.",
                                "/feature/leads/pipeline",
                                'lead',
                                $leadId,
                                intval($user['id'] ?? 0)
                            );
                        }
                    }

                    // Check if delegation changed
                    if (isset($data['delegation_status']) && $data['delegation_status'] !== $existingLead['delegation_status']) {
                        $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
                        $actStmt->execute([
                            $leadId,
                            $userFullName,
                            "Delegation status updated to " . $data['delegation_status'] . " (Assigned to: " . ($data['agent'] ?? $existingLead['agent']) . ").",
                            $tenant_id
                        ]);

                        // In-App Notification: Notify agent of delegation update
                        $assignedAgent = $data['agent'] ?? $existingLead['agent'];
                        if ($assignedAgent && $assignedAgent !== 'Unassigned') {
                            $targetUid = findUserIdByAgentName($pdo, $tenant_id, $assignedAgent);
                            if ($targetUid) {
                                $leadName = $data['name'] ?? $existingLead['name'];
                                emitInAppNotification(
                                    $pdo,
                                    $tenant_id,
                                    $targetUid,
                                    'delegation_request',
                                    'Delegation: ' . $leadName,
                                    "Delegation status for '{$leadName}' changed to '{$data['delegation_status']}'.",
                                    "/feature/leads/pipeline",
                                    'lead',
                                    $leadId
                                );
                            }
                        }
                    }

                    echo json_encode(["success" => true, "message" => "Lead updated successfully", "lead_score" => $data['lead_score'] ?? null]);
                } else {
                    echo json_encode(["success" => false, "error" => "No valid fields to update"]);
                }
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Failed to update lead: " . $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing lead ID"]);
        }
        break;

    case 'DELETE':
        // RBAC: Only Admin, Manager, and Superadmin can soft-delete leads
        requireRole(['Superadmin', 'Admin', 'Manager'], $user);

        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if ($id === null) {
            $json = json_decode(file_get_contents("php://input"), true);
            $id = isset($json['id']) ? intval($json['id']) : null;
        }

        if ($id === null) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Missing lead ID for deletion"]);
            exit();
        }

        try {
            // Verify existence
            $chk = $pdo->prepare("SELECT id, name FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0");
            $chk->execute([$id, $tenant_id]);
            $lead = $chk->fetch(PDO::FETCH_ASSOC);

            if (!$lead) {
                http_response_code(404);
                echo json_encode(["success" => false, "error" => "Lead not found in this workspace."]);
                exit();
            }

            $stmt = $pdo->prepare("UPDATE leads SET is_deleted = 1 WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);

            // Log activity
            $actStmt = $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id) VALUES (?, ?, 'Note', ?, ?)");
            $actStmt->execute([
                $id,
                $userFullName,
                "Lead was moved to trash (soft-deleted) by " . $userFullName . ".",
                $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Lead soft-deleted successfully"]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => "Failed to delete lead: " . $e->getMessage()]);
        }
        break;
        
    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
?>
