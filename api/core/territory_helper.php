<?php
// territory_helper.php - Territory routing and auto-assignment rules engine

if (!function_exists('resolveLeadTerritory')) {
    function resolveLeadTerritory($pdo, $tenant_id, $explicitTerritory = null, $phone = '', $email = '', $remarks = '') {
        $tenant_id = intval($tenant_id);

        if (is_array($explicitTerritory)) {
            $data = $explicitTerritory;
            $explicitTerritory = $data['territory'] ?? null;
            $phone = $data['contact_number'] ?? $data['phone'] ?? '';
            $email = $data['email'] ?? '';
            $remarks = $data['remarks'] ?? '';
        }

        // 1. If user explicitly provided a territory, check if it matches an existing territory
        if (!empty($explicitTerritory) && is_string($explicitTerritory)) {
            $stmt = $pdo->prepare("SELECT name FROM territories WHERE tenant_id = ? AND (name = ? OR code = ?) AND is_active = 1 LIMIT 1");
            $stmt->execute([$tenant_id, trim($explicitTerritory), trim($explicitTerritory)]);
            $matched = $stmt->fetchColumn();
            if ($matched) return $matched;
            return trim($explicitTerritory);
        }

        // 2. Infer from Phone Country Code
        $phoneTrimmed = trim($phone ?? '');
        if (strpos($phoneTrimmed, '+1') === 0 || strpos($phoneTrimmed, '1-') === 0) {
            $t = findTerritoryByKeywordOrCode($pdo, $tenant_id, 'US', 'North America');
            if ($t) return $t;
        } elseif (strpos($phoneTrimmed, '+44') === 0 || strpos($phoneTrimmed, '+49') === 0 || strpos($phoneTrimmed, '+33') === 0) {
            $t = findTerritoryByKeywordOrCode($pdo, $tenant_id, 'GB', 'EMEA');
            if ($t) return $t;
        } elseif (strpos($phoneTrimmed, '+91') === 0) {
            $t = findTerritoryByKeywordOrCode($pdo, $tenant_id, 'IN', 'APAC');
            if ($t) return $t;
        }

        // 3. Infer from Country / State keywords in remarks or address
        if (!empty($remarks)) {
            $stmt = $pdo->prepare("SELECT name, state_or_city_keywords FROM territories WHERE tenant_id = ? AND is_active = 1");
            $stmt->execute([$tenant_id]);
            $allTerritories = $stmt->fetchAll(PDO::FETCH_ASSOC);

            foreach ($allTerritories as $row) {
                if (!empty($row['state_or_city_keywords'])) {
                    $keywords = array_map('trim', explode(',', $row['state_or_city_keywords']));
                    foreach ($keywords as $kw) {
                        if (!empty($kw) && stripos($remarks, $kw) !== false) {
                            return $row['name'];
                        }
                    }
                }
            }
        }

        // 4. Fallback to first active territory or default
        $fallback = $pdo->prepare("SELECT name FROM territories WHERE tenant_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 1");
        $fallback->execute([$tenant_id]);
        return $fallback->fetchColumn() ?: 'General';
    }
}

if (!function_exists('findTerritoryByKeywordOrCode')) {
    function findTerritoryByKeywordOrCode($pdo, $tenant_id, $code, $keyword) {
        $stmt = $pdo->prepare("
            SELECT name FROM territories 
            WHERE tenant_id = ? AND is_active = 1 
              AND (code LIKE ? OR name LIKE ? OR country_codes LIKE ?)
            LIMIT 1
        ");
        $stmt->execute([$tenant_id, "%{$code}%", "%{$keyword}%", "%{$code}%"]);
        return $stmt->fetchColumn() ?: null;
    }
}

if (!function_exists('applyTerritoryAutoAssignment')) {
    function applyTerritoryAutoAssignment($pdo, $tenant_id, $leadId, $territoryName, $userFullName = 'Territory Engine') {
        if (empty($territoryName) || empty($leadId)) return null;

        try {
            $stmt = $pdo->prepare("
                SELECT assigned_agent, name 
                FROM territories 
                WHERE tenant_id = ? AND (name = ? OR code = ?) AND is_active = 1 
                LIMIT 1
            ");
            $stmt->execute([$tenant_id, $territoryName, $territoryName]);
            $t = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($t && !empty($t['assigned_agent']) && $t['assigned_agent'] !== 'Unassigned') {
                $agent = $t['assigned_agent'];

                // Update lead with territory and assigned agent
                $up = $pdo->prepare("
                    UPDATE leads 
                    SET agent = ?, delegation_status = 'Pending' 
                    WHERE id = ? AND tenant_id = ?
                ");
                $up->execute([$agent, $leadId, $tenant_id]);

                // Log audit activity
                $act = $pdo->prepare("
                    INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                    VALUES (?, ?, 'Note', ?, ?)
                ");
                $act->execute([
                    $leadId,
                    $userFullName,
                    "Lead auto-assigned to {$agent} based on territory routing rule: [{$t['name']}].",
                    $tenant_id
                ]);

                // Emit in-app notification if helper exists
                if (function_exists('findUserIdByAgentName') && function_exists('emitInAppNotification')) {
                    $targetUid = findUserIdByAgentName($pdo, $tenant_id, $agent);
                    if ($targetUid) {
                        emitInAppNotification(
                            $pdo,
                            $tenant_id,
                            $targetUid,
                            'lead_assigned',
                            "Territory Lead Assigned: [{$t['name']}]",
                            "New lead auto-assigned to your pipeline from territory '{$t['name']}'.",
                            "/feature/leads/leads?lead_id={$leadId}",
                            'lead',
                            $leadId
                        );
                    }
                }

                return $agent;
            }
        } catch (Exception $e) {
            error_log("applyTerritoryAutoAssignment error: " . $e->getMessage());
        }

        return null;
    }
}
