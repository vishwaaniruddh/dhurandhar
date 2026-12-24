<?php
// visits.php - Sales Field Visits, GPS Check-In/Out, Team Hierarchy & Assigned Associate Activity Tracking
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/crm_team_helper.php';
require_once __DIR__ . '/../../core/notification_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id']))
    ? intval($_GET['tenant_id'])
    : intval($user['tenant_id']);

ensureCrmVisitsAndTeamSchema($pdo);

$callerUid = intval($user['user_id']);
$callerName = $user['full_name'];
$isAdmin = in_array($user['role'], ['Admin', 'Superadmin'], true);
$isManager = ($user['role'] === 'Manager');
$isFullOrgViewer = ($isAdmin || $isManager);

$scopeInfo = getCrmTeamAccessScope($pdo, $tenant_id, $user);
$allUsers = $scopeInfo['all_users'];
$usersById = $scopeInfo['users_by_id'];
$nameToUidLower = $scopeInfo['user_ids_by_name_lower'];

switch ($method) {
    case 'GET':
        $action = strtolower(trim((string)($_GET['action'] ?? 'overview')));
        $requestedScope = strtolower(trim((string)($_GET['scope'] ?? '')));
        $supervisorUid = !empty($_GET['supervisor_user_id']) ? intval($_GET['supervisor_user_id']) : null;
        $agentUserId = !empty($_GET['agent_user_id']) ? intval($_GET['agent_user_id']) : null;
        $leadIdFilter = !empty($_GET['lead_id']) ? intval($_GET['lead_id']) : null;
        $visitStatusFilter = trim((string)($_GET['visit_status'] ?? ''));
        $visitTypeFilter = trim((string)($_GET['visit_type'] ?? ''));
        $actTypeFilter = trim((string)($_GET['activity_type'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));
        $dateFrom = trim((string)($_GET['date_from'] ?? ''));
        $dateTo = trim((string)($_GET['date_to'] ?? ''));

        if ($dateFrom !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
            $dateFrom = '';
        }
        if ($dateTo !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
            $dateTo = '';
        }

        // Determine which user IDs are in the active tracking set
        $targetUserIds = [];
        $effectiveScopeMode = 'my_team';

        if ($isFullOrgViewer) {
            if ($supervisorUid && isset($usersById[$supervisorUid])) {
                $subs = getReportingSubordinateUserIds($allUsers, $supervisorUid, true);
                $targetUserIds = array_values(array_unique(array_merge([$supervisorUid], $subs)));
                $effectiveScopeMode = 'supervisor_team';
            } elseif ($requestedScope === 'my_team') {
                $subs = getReportingSubordinateUserIds($allUsers, $callerUid, true);
                $targetUserIds = !empty($subs) ? array_values(array_unique(array_merge([$callerUid], $subs))) : [$callerUid];
                $effectiveScopeMode = 'my_team';
            } else {
                // Default for Admin/Manager: all CRM-enabled reps (or active reps with visits/leads)
                foreach ($allUsers as $u) {
                    if (in_array($u['role'], ['Sales Associate', 'Manager', 'Admin'], true)) {
                        $targetUserIds[] = $u['user_id'];
                    }
                }
                if (!in_array($callerUid, $targetUserIds, true) && isset($usersById[$callerUid])) {
                    $targetUserIds[] = $callerUid;
                }
                $effectiveScopeMode = 'all';
            }
        } else {
            // Sales Associate / Employee: only self + assigned reporting team!
            $targetUserIds = $scopeInfo['visible_user_ids'];
            $effectiveScopeMode = $scopeInfo['has_team'] ? 'my_team' : 'self';
        }

        // Narrow to single selected associate if permitted
        if ($agentUserId && in_array($agentUserId, $scopeInfo['visible_user_ids'], true)) {
            if (!in_array($agentUserId, $targetUserIds, true)) {
                $targetUserIds[] = $agentUserId;
            }
            $filteredUserIds = [$agentUserId];
        } else {
            $filteredUserIds = $targetUserIds;
        }

        // Build lookup names for matching lead_activities (which historically keyed by agent_name)
        $targetNames = [];
        $filteredNames = [];
        foreach ($targetUserIds as $uid) {
            if (isset($usersById[$uid])) {
                $targetNames[] = $usersById[$uid]['full_name'];
            }
        }
        foreach ($filteredUserIds as $uid) {
            if (isset($usersById[$uid])) {
                $filteredNames[] = $usersById[$uid]['full_name'];
            }
        }

        try {
            // 1. Fetch Visits for the target team (within date range) so we can compute team summary cards + list
            $vCond = ["v.tenant_id = ?"];
            $vParams = [$tenant_id];

            if (!empty($targetUserIds)) {
                $ph = implode(',', array_fill(0, count($targetUserIds), '?'));
                $vCond[] = "v.user_id IN ($ph)";
                $vParams = array_merge($vParams, $targetUserIds);
            } else {
                $vCond[] = "1 = 0";
            }

            if ($dateFrom !== '') {
                $vCond[] = "DATE(v.checkin_at) >= ?";
                $vParams[] = $dateFrom;
            }
            if ($dateTo !== '') {
                $vCond[] = "DATE(v.checkin_at) <= ?";
                $vParams[] = $dateTo;
            }
            if ($leadIdFilter) {
                $vCond[] = "v.lead_id = ?";
                $vParams[] = $leadIdFilter;
            }

            $vSql = "
                SELECT v.*,
                       l.name AS linked_lead_name,
                       l.status AS lead_status,
                       l.value AS lead_value,
                       l.company_name AS lead_company_name
                FROM crm_visits v
                LEFT JOIN leads l ON v.lead_id = l.id AND l.tenant_id = v.tenant_id
                WHERE " . implode(' AND ', $vCond) . "
                ORDER BY v.checkin_at DESC, v.id DESC
                LIMIT 500
            ";
            $vStmt = $pdo->prepare($vSql);
            $vStmt->execute($vParams);
            $teamVisits = $vStmt->fetchAll(PDO::FETCH_ASSOC);

            // 2. Fetch Lead Activities for the target team (within date range)
            $aCond = ["a.tenant_id = ?"];
            $aParams = [$tenant_id];

            if (!empty($targetUserIds)) {
                $uidPh = implode(',', array_fill(0, count($targetUserIds), '?'));
                if (!empty($targetNames)) {
                    $nmPh = implode(',', array_fill(0, count($targetNames), '?'));
                    $aCond[] = "(a.actor_user_id IN ($uidPh) OR (a.actor_user_id IS NULL AND a.agent_name IN ($nmPh)))";
                    $aParams = array_merge($aParams, $targetUserIds, $targetNames);
                } else {
                    $aCond[] = "a.actor_user_id IN ($uidPh)";
                    $aParams = array_merge($aParams, $targetUserIds);
                }
            } else {
                $aCond[] = "1 = 0";
            }

            if ($dateFrom !== '') {
                $aCond[] = "DATE(a.logged_at) >= ?";
                $aParams[] = $dateFrom;
            }
            if ($dateTo !== '') {
                $aCond[] = "DATE(a.logged_at) <= ?";
                $aParams[] = $dateTo;
            }
            if ($leadIdFilter) {
                $aCond[] = "a.lead_id = ?";
                $aParams[] = $leadIdFilter;
            }

            $aSql = "
                SELECT a.*,
                       l.name AS lead_name,
                       l.status AS lead_status,
                       l.value AS lead_value,
                       l.company_name AS lead_company_name,
                       l.contact_number AS lead_phone
                FROM lead_activities a
                LEFT JOIN leads l ON a.lead_id = l.id AND l.tenant_id = a.tenant_id
                WHERE " . implode(' AND ', $aCond) . "
                ORDER BY a.logged_at DESC, a.id DESC
                LIMIT 600
            ";
            $aStmt = $pdo->prepare($aSql);
            $aStmt->execute($aParams);
            $teamActivities = $aStmt->fetchAll(PDO::FETCH_ASSOC);

            // Resolve actor_user_id on historical lead_activities rows via agent_name lookup
            foreach ($teamActivities as &$actRow) {
                $resolvedUid = !empty($actRow['actor_user_id']) ? intval($actRow['actor_user_id']) : null;
                if (!$resolvedUid && !empty($actRow['agent_name'])) {
                    $k = strtolower(trim((string)$actRow['agent_name']));
                    if (isset($nameToUidLower[$k])) {
                        $resolvedUid = $nameToUidLower[$k];
                    }
                }
                $actRow['actor_user_id'] = $resolvedUid;
            }
            unset($actRow);

            // 3. Fetch latest known live GPS coordinates from user_location_current (if table exists)
            $liveGpsByUid = [];
            try {
                if (!empty($targetUserIds)) {
                    $ph = implode(',', array_fill(0, count($targetUserIds), '?'));
                    $gStmt = $pdo->prepare("SELECT user_id, latitude, longitude, address, captured_at FROM user_location_current WHERE tenant_id = ? AND user_id IN ($ph)");
                    $gStmt->execute(array_merge([$tenant_id], $targetUserIds));
                    foreach ($gStmt->fetchAll(PDO::FETCH_ASSOC) as $gr) {
                        $liveGpsByUid[intval($gr['user_id'])] = $gr;
                    }
                }
            } catch (\Throwable $e) {
                // Table may not exist on fresh DBs before location ping
            }

            // 4. Compute per-associate metrics for the team selector strip & scorecard
            $statsByUid = [];
            foreach ($targetUserIds as $uid) {
                $statsByUid[$uid] = [
                    'visits_total' => 0,
                    'visits_checked_in' => 0,
                    'visits_completed' => 0,
                    'activities_count' => 0,
                    'calls_count' => 0,
                    'meetings_count' => 0,
                    'updates_count' => 0,
                    'lead_ids' => [],
                    'last_visit_at' => null,
                    'last_activity_at' => null,
                    'last_location_address' => null,
                    'last_lat' => null,
                    'last_lng' => null,
                ];
            }

            foreach ($teamVisits as $v) {
                $uid = intval($v['user_id']);
                if (!isset($statsByUid[$uid])) continue;
                $s = &$statsByUid[$uid];
                $s['visits_total']++;
                if ($v['visit_status'] === 'Checked In') $s['visits_checked_in']++;
                if ($v['visit_status'] === 'Completed') $s['visits_completed']++;
                if (!empty($v['lead_id'])) $s['lead_ids'][intval($v['lead_id'])] = true;
                if ($s['last_visit_at'] === null) {
                    $s['last_visit_at'] = $v['checkin_at'];
                    if (!empty($v['checkout_address']) || !empty($v['checkin_address'])) {
                        $s['last_location_address'] = $v['checkout_address'] ?: $v['checkin_address'];
                    }
                    if (!empty($v['checkout_lat']) || !empty($v['checkin_lat'])) {
                        $s['last_lat'] = $v['checkout_lat'] ?? $v['checkin_lat'];
                        $s['last_lng'] = $v['checkout_lng'] ?? $v['checkin_lng'];
                    }
                }
                unset($s);
            }

            foreach ($teamActivities as $a) {
                $uid = intval($a['actor_user_id'] ?? 0);
                if (!$uid || !isset($statsByUid[$uid])) continue;
                $s = &$statsByUid[$uid];
                $s['activities_count']++;
                $typeLow = strtolower(trim((string)($a['activity_type'] ?? '')));
                if ($typeLow === 'call') $s['calls_count']++;
                elseif ($typeLow === 'meeting') $s['meetings_count']++;
                elseif (!in_array($typeLow, ['visit', 'field visit'], true)) $s['updates_count']++;
                if (!empty($a['lead_id'])) $s['lead_ids'][intval($a['lead_id'])] = true;
                if ($s['last_activity_at'] === null) {
                    $s['last_activity_at'] = $a['logged_at'];
                }
                if ($s['last_location_address'] === null && !empty($a['location_address'])) {
                    $s['last_location_address'] = $a['location_address'];
                    $s['last_lat'] = $a['latitude'] ?? null;
                    $s['last_lng'] = $a['longitude'] ?? null;
                }
                unset($s);
            }

            $teamMembers = [];
            foreach ($targetUserIds as $uid) {
                if (!isset($usersById[$uid])) continue;
                $uInfo = $usersById[$uid];
                $st = $statsByUid[$uid];
                $gps = $liveGpsByUid[$uid] ?? null;
                $teamMembers[] = [
                    'user_id' => $uid,
                    'employee_id' => $uInfo['employee_id'],
                    'emp_code' => $uInfo['emp_code'],
                    'full_name' => $uInfo['full_name'],
                    'role' => $uInfo['role'],
                    'email' => $uInfo['email'],
                    'contact' => $uInfo['contact'],
                    'reports_to_user_id' => $uInfo['reports_to_user_id'],
                    'reports_to_name' => $uInfo['reports_to_name'],
                    'is_self' => ($uid === $callerUid),
                    'is_direct_report' => in_array($uid, $scopeInfo['direct_report_ids'], true),
                    'visits_total' => $st['visits_total'],
                    'visits_checked_in' => $st['visits_checked_in'],
                    'visits_completed' => $st['visits_completed'],
                    'activities_count' => $st['activities_count'],
                    'calls_count' => $st['calls_count'],
                    'meetings_count' => $st['meetings_count'],
                    'updates_count' => $st['updates_count'],
                    'leads_touched' => count($st['lead_ids']),
                    'last_visit_at' => $st['last_visit_at'],
                    'last_activity_at' => $st['last_activity_at'],
                    'last_location_address' => $st['last_location_address'] ?: ($gps['address'] ?? null),
                    'last_lat' => $st['last_lat'] ?? ($gps['latitude'] ?? null),
                    'last_lng' => $st['last_lng'] ?? ($gps['longitude'] ?? null),
                    'last_gps_at' => $gps['captured_at'] ?? null,
                ];
            }

            // 5. Filter output Visits & Activities for the selected individual / status / type / search
            $qLow = strtolower($search);
            $filteredVisits = array_values(array_filter($teamVisits, function($v) use ($agentUserId, $visitStatusFilter, $visitTypeFilter, $qLow) {
                if ($agentUserId && intval($v['user_id']) !== $agentUserId) return false;
                if ($visitStatusFilter !== '' && strtolower($visitStatusFilter) !== 'all' && strcasecmp($v['visit_status'], $visitStatusFilter) !== 0) return false;
                if ($visitTypeFilter !== '' && strtolower($visitTypeFilter) !== 'all' && strcasecmp($v['visit_type'], $visitTypeFilter) !== 0) return false;
                if ($qLow !== '') {
                    $hay = strtolower(implode(' ', [
                        $v['agent_name'] ?? '',
                        $v['lead_name'] ?? '',
                        $v['linked_lead_name'] ?? '',
                        $v['client_company'] ?? '',
                        $v['contact_person'] ?? '',
                        $v['summary'] ?? '',
                        $v['checkin_address'] ?? '',
                        $v['outcome'] ?? '',
                    ]));
                    if (strpos($hay, $qLow) === false) return false;
                }
                return true;
            }));

            $filteredActivities = array_values(array_filter($teamActivities, function($a) use ($agentUserId, $actTypeFilter, $qLow) {
                if ($agentUserId && intval($a['actor_user_id'] ?? 0) !== $agentUserId) return false;
                if ($actTypeFilter !== '' && strtolower($actTypeFilter) !== 'all' && strcasecmp($a['activity_type'], $actTypeFilter) !== 0) return false;
                if ($qLow !== '') {
                    $hay = strtolower(implode(' ', [
                        $a['agent_name'] ?? '',
                        $a['lead_name'] ?? '',
                        $a['lead_company_name'] ?? '',
                        $a['activity_type'] ?? '',
                        $a['details'] ?? '',
                        $a['location_address'] ?? '',
                    ]));
                    if (strpos($hay, $qLow) === false) return false;
                }
                return true;
            }));

            // 6. Compute filtered KPIs
            $kpis = [
                'total_visits' => count($filteredVisits),
                'active_checkins' => 0,
                'completed_visits' => 0,
                'total_activities' => count($filteredActivities),
                'calls_count' => 0,
                'meetings_count' => 0,
                'leads_touched' => 0,
                'team_size' => count($teamMembers),
                'assigned_reports_count' => count($scopeInfo['team_member_ids']),
            ];
            $touchedLeads = [];
            foreach ($filteredVisits as $fv) {
                if ($fv['visit_status'] === 'Checked In') $kpis['active_checkins']++;
                if ($fv['visit_status'] === 'Completed') $kpis['completed_visits']++;
                if (!empty($fv['lead_id'])) $touchedLeads[intval($fv['lead_id'])] = true;
            }
            foreach ($filteredActivities as $fa) {
                $tl = strtolower(trim((string)($fa['activity_type'] ?? '')));
                if ($tl === 'call') $kpis['calls_count']++;
                if ($tl === 'meeting') $kpis['meetings_count']++;
                if (!empty($fa['lead_id'])) $touchedLeads[intval($fa['lead_id'])] = true;
            }
            $kpis['leads_touched'] = count($touchedLeads);

            echo json_encode([
                'success' => true,
                'scope_mode' => $effectiveScopeMode,
                'has_team' => $scopeInfo['has_team'],
                'is_full_org_viewer' => $isFullOrgViewer,
                'caller_user_id' => $callerUid,
                'kpis' => $kpis,
                'team_members' => $teamMembers,
                'all_users' => $isFullOrgViewer ? $allUsers : $teamMembers,
                'visits' => $filteredVisits,
                'activities' => $filteredActivities,
            ]);
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['success' => false, 'error' => 'Failed to load team visits & activities: ' . $e->getMessage()]);
        }
        break;

    case 'POST':
    case 'PUT':
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = strtolower(trim((string)($_GET['action'] ?? ($input['action'] ?? ''))));

        // 1. Admin / Manager assigns which Sales Associates report to a Supervisor/User
        if ($action === 'assign_team') {
            if (!$isFullOrgViewer) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Only Admin or Manager can configure reporting teams.']);
                exit();
            }

            $supervisorUid = !empty($input['supervisor_user_id']) ? intval($input['supervisor_user_id']) : null;
            if (!$supervisorUid || !isset($usersById[$supervisorUid])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Please select a valid supervisor / reporting user.']);
                exit();
            }

            try {
                // Single associate update mode or batch mode for supervisor
                if (isset($input['associate_user_ids']) && is_array($input['associate_user_ids'])) {
                    $associateIds = array_values(array_unique(array_filter(array_map('intval', $input['associate_user_ids']))));
                    // Validate every assignment before committing
                    foreach ($associateIds as $aid) {
                        $chk = validateUserReportingAssignment($pdo, $tenant_id, $aid, $supervisorUid);
                        if (!$chk['success']) {
                            http_response_code(400);
                            echo json_encode(['success' => false, 'error' => $chk['error']]);
                            exit();
                        }
                    }

                    $pdo->beginTransaction();
                    // Detach previous direct reports of this supervisor that are no longer selected
                    $prevStmt = $pdo->prepare("SELECT id FROM users WHERE tenant_id = ? AND reports_to_user_id = ?");
                    $prevStmt->execute([$tenant_id, $supervisorUid]);
                    $prevIds = array_map('intval', $prevStmt->fetchAll(PDO::FETCH_COLUMN));

                    foreach ($prevIds as $pid) {
                        if (!in_array($pid, $associateIds, true)) {
                            $pdo->prepare("UPDATE users SET reports_to_user_id = NULL WHERE id = ? AND tenant_id = ?")->execute([$pid, $tenant_id]);
                            syncEmployeeReportingManagerFromUser($pdo, $tenant_id, $pid, null);
                        }
                    }

                    // Assign selected associates
                    $updStmt = $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?");
                    foreach ($associateIds as $aid) {
                        $updStmt->execute([$supervisorUid, $aid, $tenant_id]);
                        syncEmployeeReportingManagerFromUser($pdo, $tenant_id, $aid, $supervisorUid);
                    }
                    $pdo->commit();

                    $supName = $usersById[$supervisorUid]['full_name'] ?? 'Supervisor';
                    echo json_encode([
                        'success' => true,
                        'message' => count($associateIds) . " associate(s) assigned to report to {$supName}.",
                        'assigned_count' => count($associateIds),
                    ]);
                    exit();
                }

                // Single associate -> supervisor change
                $assocUid = intval($input['associate_user_id'] ?? 0);
                $targetSup = array_key_exists('supervisor_user_id', $input) ? $supervisorUid : null;
                $chk = validateUserReportingAssignment($pdo, $tenant_id, $assocUid, $targetSup);
                if (!$chk['success']) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => $chk['error']]);
                    exit();
                }
                $pdo->prepare("UPDATE users SET reports_to_user_id = ? WHERE id = ? AND tenant_id = ?")
                    ->execute([$chk['supervisor_user_id'], $assocUid, $tenant_id]);
                syncEmployeeReportingManagerFromUser($pdo, $tenant_id, $assocUid, $chk['supervisor_user_id']);
                echo json_encode(['success' => true, 'message' => 'Reporting manager updated.']);
                exit();
            } catch (\Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                http_response_code(500);
                echo json_encode(['success' => false, 'error' => 'Failed to assign reporting team: ' . $e->getMessage()]);
                exit();
            }
        }

        // 2. Check-Out / Complete an existing Visit
        if ($action === 'checkout' || ($method === 'PUT' && !empty($input['id']))) {
            $visitId = intval($input['id'] ?? ($input['visit_id'] ?? 0));
            if ($visitId <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'Visit ID is required.']);
                exit();
            }

            $vStmt = $pdo->prepare("SELECT * FROM crm_visits WHERE id = ? AND tenant_id = ? LIMIT 1");
            $vStmt->execute([$visitId, $tenant_id]);
            $visit = $vStmt->fetch(PDO::FETCH_ASSOC);
            if (!$visit) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Visit record not found.']);
                exit();
            }

            $ownerUid = intval($visit['user_id']);
            if (!$isFullOrgViewer && !in_array($ownerUid, $scopeInfo['visible_user_ids'], true)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'Not authorized to update this visit.']);
                exit();
            }

            $nextStatus = trim((string)($input['visit_status'] ?? 'Completed')) ?: 'Completed';
            $outcome = isset($input['outcome']) ? trim((string)$input['outcome']) : ($visit['outcome'] ?? null);
            $summary = isset($input['summary']) ? trim((string)$input['summary']) : ($visit['summary'] ?? '');
            $nextFollowup = !empty($input['next_followup_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim((string)$input['next_followup_date']))
                ? trim((string)$input['next_followup_date'])
                : ($visit['next_followup_date'] ?? null);

            $outLat = (isset($input['checkout_lat']) && is_numeric($input['checkout_lat'])) ? round(floatval($input['checkout_lat']), 7) : null;
            $outLng = (isset($input['checkout_lng']) && is_numeric($input['checkout_lng'])) ? round(floatval($input['checkout_lng']), 7) : null;
            $outAddr = !empty($input['checkout_address']) ? mb_substr(trim((string)$input['checkout_address']), 0, 255) : null;

            $checkinTs = strtotime((string)$visit['checkin_at']);
            $durationMins = $checkinTs ? max(1, intval(round((time() - $checkinTs) / 60))) : null;

            $upd = $pdo->prepare("
                UPDATE crm_visits
                SET visit_status = ?,
                    outcome = ?,
                    summary = ?,
                    next_followup_date = ?,
                    checkout_at = NOW(),
                    duration_minutes = COALESCE(duration_minutes, ?),
                    checkout_lat = COALESCE(?, checkout_lat),
                    checkout_lng = COALESCE(?, checkout_lng),
                    checkout_address = COALESCE(?, checkout_address)
                WHERE id = ? AND tenant_id = ?
            ");
            $upd->execute([
                $nextStatus,
                $outcome ?: null,
                $summary,
                $nextFollowup,
                $durationMins,
                $outLat,
                $outLng,
                $outAddr,
                $visitId,
                $tenant_id,
            ]);

            if (!empty($visit['lead_id'])) {
                $actDetails = "Visit {$nextStatus} ({$visit['visit_type']})"
                    . ($outcome ? " · Outcome: {$outcome}" : '')
                    . ($durationMins ? " · Duration: {$durationMins}m" : '')
                    . ($summary !== '' ? " — {$summary}" : '');
                $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id, actor_user_id, latitude, longitude, location_address, outcome, next_followup_date) VALUES (?, ?, 'Visit', ?, ?, ?, ?, ?, ?, ?, ?)")
                    ->execute([
                        intval($visit['lead_id']),
                        $visit['agent_name'] ?: $callerName,
                        $actDetails,
                        $tenant_id,
                        $callerUid,
                        $outLat ?? $visit['checkin_lat'],
                        $outLng ?? $visit['checkin_lng'],
                        $outAddr ?: $visit['checkin_address'],
                        $outcome ?: null,
                        $nextFollowup,
                    ]);
            }

            if ($nextFollowup && !empty($visit['lead_id'])) {
                try {
                    $taskTitle = 'Follow-up after Visit: ' . ($visit['lead_name'] ?: ($visit['client_company'] ?: 'Lead #' . $visit['lead_id']));
                    $pdo->prepare("INSERT INTO tasks (lead_id, agent_name, title, due_date, status, tenant_id) VALUES (?, ?, ?, ?, 'Pending', ?)")
                        ->execute([intval($visit['lead_id']), $visit['agent_name'] ?: $callerName, $taskTitle, $nextFollowup, $tenant_id]);
                } catch (\Throwable $e) {}
            }

            echo json_encode([
                'success' => true,
                'message' => "Visit marked {$nextStatus}.",
                'duration_minutes' => $durationMins,
            ]);
            exit();
        }

        // 3. Check-In / Log a new Field Visit
        $targetUserId = $callerUid;
        if ($isFullOrgViewer && !empty($input['user_id']) && isset($usersById[intval($input['user_id'])])) {
            $targetUserId = intval($input['user_id']);
        }
        $targetUser = $usersById[$targetUserId] ?? null;
        $agentName = $targetUser ? $targetUser['full_name'] : $callerName;
        $employeeId = $targetUser['employee_id'] ?? null;

        $leadId = !empty($input['lead_id']) ? intval($input['lead_id']) : null;
        $leadName = trim((string)($input['lead_name'] ?? ''));
        $clientCompany = trim((string)($input['client_company'] ?? ''));
        $contactPerson = trim((string)($input['contact_person'] ?? ''));
        $contactPhone = trim((string)($input['contact_phone'] ?? ''));

        if ($leadId) {
            $lStmt = $pdo->prepare("SELECT id, name, company_name, contact_number FROM leads WHERE id = ? AND tenant_id = ? AND is_deleted = 0 LIMIT 1");
            $lStmt->execute([$leadId, $tenant_id]);
            $leadRow = $lStmt->fetch(PDO::FETCH_ASSOC);
            if ($leadRow) {
                if ($leadName === '') $leadName = trim((string)($leadRow['name'] ?? ''));
                if ($clientCompany === '') $clientCompany = trim((string)($leadRow['company_name'] ?? $leadName));
                if ($contactPhone === '') $contactPhone = trim((string)($leadRow['contact_number'] ?? ''));
            } else {
                $leadId = null;
            }
        }

        if ($leadName === '' && $clientCompany === '' && $contactPerson === '') {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Select a Lead or enter Client / Company / Contact name for the visit.']);
            exit();
        }

        $visitType = trim((string)($input['visit_type'] ?? 'Site Visit')) ?: 'Site Visit';
        $visitStatus = trim((string)($input['visit_status'] ?? ($action === 'log_visit' ? 'Completed' : 'Checked In')));
        if (!in_array($visitStatus, ['Checked In', 'Completed', 'Cancelled', 'Missed'], true)) {
            $visitStatus = 'Checked In';
        }
        $outcome = trim((string)($input['outcome'] ?? ''));
        $summary = trim((string)($input['summary'] ?? ($input['details'] ?? '')));
        $nextFollowup = !empty($input['next_followup_date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim((string)$input['next_followup_date']))
            ? trim((string)$input['next_followup_date'])
            : null;

        $lat = (isset($input['checkin_lat']) && is_numeric($input['checkin_lat']))
            ? round(floatval($input['checkin_lat']), 7)
            : ((isset($input['latitude']) && is_numeric($input['latitude'])) ? round(floatval($input['latitude']), 7) : null);
        $lng = (isset($input['checkin_lng']) && is_numeric($input['checkin_lng']))
            ? round(floatval($input['checkin_lng']), 7)
            : ((isset($input['longitude']) && is_numeric($input['longitude'])) ? round(floatval($input['longitude']), 7) : null);
        $addr = trim((string)($input['checkin_address'] ?? ($input['location_address'] ?? '')));
        if ($addr !== '') $addr = mb_substr($addr, 0, 255);
        else $addr = null;

        $isCompletedNow = ($visitStatus === 'Completed');
        $ins = $pdo->prepare("
            INSERT INTO crm_visits (
                tenant_id, user_id, employee_id, agent_name,
                lead_id, lead_name, client_company, contact_person, contact_phone,
                visit_type, visit_status, outcome, summary, next_followup_date,
                checkin_at, checkout_at, duration_minutes,
                checkin_lat, checkin_lng, checkin_address,
                checkout_lat, checkout_lng, checkout_address
            ) VALUES (
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                NOW(), " . ($isCompletedNow ? 'NOW()' : 'NULL') . ", " . ($isCompletedNow ? '0' : 'NULL') . ",
                ?, ?, ?,
                " . ($isCompletedNow ? '?, ?, ?' : 'NULL, NULL, NULL') . "
            )
        ");
        $insParams = [
            $tenant_id,
            $targetUserId,
            $employeeId,
            $agentName,
            $leadId,
            $leadName !== '' ? $leadName : ($clientCompany ?: $contactPerson),
            $clientCompany !== '' ? $clientCompany : null,
            $contactPerson !== '' ? $contactPerson : null,
            $contactPhone !== '' ? $contactPhone : null,
            $visitType,
            $visitStatus,
            $outcome !== '' ? $outcome : null,
            $summary !== '' ? $summary : null,
            $nextFollowup,
            $lat,
            $lng,
            $addr,
        ];
        if ($isCompletedNow) {
            $insParams[] = $lat;
            $insParams[] = $lng;
            $insParams[] = $addr;
        }
        $ins->execute($insParams);
        $newVisitId = intval($pdo->lastInsertId());

        // Mirror to lead_activities when linked to a lead
        if ($leadId) {
            $actText = "{$visitType} ({$visitStatus})"
                . ($outcome !== '' ? " · Outcome: {$outcome}" : '')
                . ($addr ? " @ {$addr}" : '')
                . ($summary !== '' ? " — {$summary}" : '');
            $pdo->prepare("INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id, actor_user_id, latitude, longitude, location_address, outcome, next_followup_date) VALUES (?, ?, 'Visit', ?, ?, ?, ?, ?, ?, ?, ?)")
                ->execute([
                    $leadId,
                    $agentName,
                    $actText,
                    $tenant_id,
                    $targetUserId,
                    $lat,
                    $lng,
                    $addr,
                    $outcome !== '' ? $outcome : null,
                    $nextFollowup,
                ]);
        }

        // Create follow-up task if next_followup_date is provided
        if ($nextFollowup) {
            try {
                $tTitle = 'Follow-up after Visit: ' . ($leadName ?: ($clientCompany ?: $contactPerson));
                $pdo->prepare("INSERT INTO tasks (lead_id, agent_name, title, due_date, status, tenant_id) VALUES (?, ?, ?, ?, 'Pending', ?)")
                    ->execute([$leadId, $agentName, $tTitle, $nextFollowup, $tenant_id]);
            } catch (\Throwable $e) {}
        }

        // Notify assigned reporting manager (if any)
        $supUid = $targetUser['reports_to_user_id'] ?? null;
        if ($supUid && intval($supUid) !== $targetUserId) {
            $targetLabel = $clientCompany ?: ($leadName ?: $contactPerson);
            emitInAppNotification(
                $pdo,
                $tenant_id,
                intval($supUid),
                'sales_visit',
                "{$visitType}: {$agentName}",
                "{$agentName} logged {$visitStatus} at {$targetLabel}" . ($addr ? " ({$addr})" : '') . ($outcome !== '' ? " · {$outcome}" : ''),
                "/feature/leads/visits-activity",
                'visit',
                $newVisitId
            );
        }

        http_response_code(201);
        echo json_encode([
            'success' => true,
            'message' => $isCompletedNow ? 'Visit logged successfully.' : 'Checked in to visit.',
            'id' => $newVisitId,
            'visit_status' => $visitStatus,
        ]);
        break;

    case 'DELETE':
        $id = isset($_GET['id']) ? intval($_GET['id']) : 0;
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Visit ID is required.']);
            exit();
        }
        $vStmt = $pdo->prepare("SELECT user_id FROM crm_visits WHERE id = ? AND tenant_id = ? LIMIT 1");
        $vStmt->execute([$id, $tenant_id]);
        $ownerUid = $vStmt->fetchColumn();
        if (!$ownerUid) {
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'Visit not found.']);
            exit();
        }
        if (!$isFullOrgViewer && intval($ownerUid) !== $callerUid) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Only managers or the visit owner can delete this visit.']);
            exit();
        }
        $pdo->prepare("DELETE FROM crm_visits WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
        echo json_encode(['success' => true, 'message' => 'Visit deleted.']);
        break;

    default:
        http_response_code(405);
        echo json_encode(['success' => false, 'error' => 'Method not allowed']);
        break;
}
