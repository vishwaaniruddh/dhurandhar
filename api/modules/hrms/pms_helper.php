<?php
// Pure Performance Management (PMS / Appraisals / OKRs) Helpers (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsPmsSchema')) {
    function ensureHrmsPmsSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_appraisal_cycles (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                name VARCHAR(120) NOT NULL,
                period_type VARCHAR(30) NOT NULL DEFAULT 'Annual',
                start_date DATE NOT NULL,
                end_date DATE NOT NULL,
                self_review_deadline DATE NULL DEFAULT NULL,
                manager_review_deadline DATE NULL DEFAULT NULL,
                okr_weightage DECIMAL(5,2) NOT NULL DEFAULT 60.00,
                competency_weightage DECIMAL(5,2) NOT NULL DEFAULT 40.00,
                status VARCHAR(25) NOT NULL DEFAULT 'Active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_pms_cycle_tenant (tenant_id, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_okr_goals (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                cycle_id INT NULL DEFAULT NULL,
                employee_id INT NOT NULL,
                title VARCHAR(180) NOT NULL,
                description TEXT NULL,
                key_results_json TEXT NULL,
                category VARCHAR(50) NOT NULL DEFAULT 'Delivery',
                weightage DECIMAL(5,2) NOT NULL DEFAULT 25.00,
                progress INT NOT NULL DEFAULT 0,
                due_date DATE NULL DEFAULT NULL,
                status VARCHAR(25) NOT NULL DEFAULT 'In Progress',
                created_by INT NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_okr_tenant_emp (tenant_id, employee_id, cycle_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_appraisal_reviews (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                cycle_id INT NOT NULL,
                employee_id INT NOT NULL,
                reviewer_id INT NULL DEFAULT NULL,
                self_rating DECIMAL(3,2) NULL DEFAULT NULL,
                self_comments TEXT NULL,
                self_submitted_at DATETIME NULL DEFAULT NULL,
                okr_score_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                competencies_json TEXT NULL,
                manager_rating DECIMAL(3,2) NULL DEFAULT NULL,
                manager_comments TEXT NULL,
                strengths TEXT NULL,
                areas_of_improvement TEXT NULL,
                final_rating DECIMAL(3,2) NULL DEFAULT NULL,
                performance_band VARCHAR(40) NULL DEFAULT NULL,
                recommended_hike_pct DECIMAL(5,2) NULL DEFAULT NULL,
                promotion_recommended TINYINT(1) NOT NULL DEFAULT 0,
                status VARCHAR(30) NOT NULL DEFAULT 'Pending Self-Review',
                reviewed_at DATETIME NULL DEFAULT NULL,
                acknowledged_at DATETIME NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_pms_cycle_emp (tenant_id, cycle_id, employee_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_pms_feedback (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                author_user_id INT NULL DEFAULT NULL,
                author_name VARCHAR(120) NULL DEFAULT NULL,
                feedback_type VARCHAR(30) NOT NULL DEFAULT 'Kudos',
                message TEXT NOT NULL,
                is_private TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_pms_fb_tenant_emp (tenant_id, employee_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsPmsSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('computeOkrProgressFromKeyResults')) {
    function computeOkrProgressFromKeyResults($keyResults, $fallbackProgress = 0) {
        if (!is_array($keyResults) || count($keyResults) === 0) {
            return max(0, min(100, intval(round(floatval($fallbackProgress)))));
        }
        $sumPct = 0.0;
        $validCount = 0;
        foreach ($keyResults as &$kr) {
            if (!is_array($kr)) continue;
            $target = floatval($kr['target_val'] ?? 0);
            $current = floatval($kr['current_val'] ?? 0);
            if ($target > 0) {
                $pct = max(0, min(100, round(($current / $target) * 100.0)));
            } else {
                $pct = max(0, min(100, round(floatval($kr['progress'] ?? 0))));
            }
            $kr['progress'] = intval($pct);
            $sumPct += $pct;
            $validCount++;
        }
        if ($validCount === 0) {
            return max(0, min(100, intval(round(floatval($fallbackProgress)))));
        }
        return intval(round($sumPct / $validCount));
    }
}

if (!function_exists('computeWeightedCycleOkrScore')) {
    function computeWeightedCycleOkrScore($pdo, $tenant_id, $cycle_id, $employee_id) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $cid = $cycle_id ? intval($cycle_id) : null;

        if ($cid) {
            $stmt = $pdo->prepare("SELECT weightage, progress FROM hrms_okr_goals
                WHERE tenant_id = ? AND employee_id = ? AND cycle_id = ?");
            $stmt->execute([$tid, $empId, $cid]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        } else {
            $rows = [];
        }

        if (empty($rows)) {
            $stmtAll = $pdo->prepare("SELECT weightage, progress FROM hrms_okr_goals
                WHERE tenant_id = ? AND employee_id = ?");
            $stmtAll->execute([$tid, $empId]);
            $rows = $stmtAll->fetchAll(PDO::FETCH_ASSOC);
        }

        if (empty($rows)) return 0.0;

        $totalWeight = 0.0;
        $weightedSum = 0.0;
        foreach ($rows as $r) {
            $w = max(0.0, floatval($r['weightage'] ?? 0));
            $p = max(0.0, min(100.0, floatval($r['progress'] ?? 0)));
            if ($w > 0) {
                $weightedSum += ($p * $w);
                $totalWeight += $w;
            }
        }
        if ($totalWeight <= 0) {
            $avg = array_sum(array_map(function ($r) {
                return max(0.0, min(100.0, floatval($r['progress'] ?? 0)));
            }, $rows)) / count($rows);
            return round($avg, 2);
        }
        return round($weightedSum / $totalWeight, 2);
    }
}

if (!function_exists('computeFinalAppraisalOutcome')) {
    function computeFinalAppraisalOutcome($okrPct, $managerCompetencyRating, $okrWeight = 60.0, $compWeight = 40.0) {
        $pct = max(0.0, min(100.0, floatval($okrPct)));
        $compScore = max(1.0, min(5.0, floatval($managerCompetencyRating)));

        // Map 0-100% OKR score smoothly to a 1-5 scale (0% => 1.0, 100% => 5.0)
        $okrRating = round(1.0 + (4.0 * ($pct / 100.0)), 2);

        $wOkr = max(0.0, floatval($okrWeight));
        $wComp = max(0.0, floatval($compWeight));
        $wTotal = $wOkr + $wComp;
        if ($wTotal <= 0) {
            $finalRating = round($compScore, 2);
        } else {
            $finalRating = round((($okrRating * $wOkr) + ($compScore * $wComp)) / $wTotal, 2);
        }
        $finalRating = max(1.0, min(5.0, $finalRating));

        if ($finalRating >= 4.50) {
            $band = 'Outstanding';
            $hike = 15.0;
        } elseif ($finalRating >= 3.50) {
            $band = 'Exceeds Expectations';
            $hike = 10.0;
        } elseif ($finalRating >= 2.50) {
            $band = 'Meets Expectations';
            $hike = 5.0;
        } else {
            $band = 'Needs Improvement';
            $hike = 0.0;
        }

        return [
            'okr_score_pct' => round($pct, 2),
            'okr_rating' => $okrRating,
            'competency_rating' => round($compScore, 2),
            'final_rating' => $finalRating,
            'performance_band' => $band,
            'suggested_hike_pct' => $hike,
        ];
    }
}

if (!function_exists('initializeReviewsForCycle')) {
    function initializeReviewsForCycle($pdo, $tenant_id, $cycle_id, $employeeIds = []) {
        $tid = intval($tenant_id ?: 1);
        $cid = intval($cycle_id);
        if ($cid <= 0) return 0;

        if (!empty($employeeIds) && is_array($employeeIds)) {
            $ph = implode(',', array_fill(0, count($employeeIds), '?'));
            $stmt = $pdo->prepare("SELECT id, reporting_manager_id FROM hrms_employees WHERE tenant_id = ? AND id IN ($ph)");
            $stmt->execute(array_merge([$tid], array_map('intval', $employeeIds)));
        } else {
            $stmt = $pdo->prepare("SELECT id, reporting_manager_id FROM hrms_employees WHERE tenant_id = ? AND status IN ('Active', 'On Probation')");
            $stmt->execute([$tid]);
        }
        $emps = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $chk = $pdo->prepare("SELECT id FROM hrms_appraisal_reviews WHERE tenant_id = ? AND cycle_id = ? AND employee_id = ? LIMIT 1");
        $ins = $pdo->prepare("INSERT INTO hrms_appraisal_reviews (tenant_id, cycle_id, employee_id, reviewer_id, status) VALUES (?, ?, ?, ?, 'Pending Self-Review')");

        $created = 0;
        foreach ($emps as $e) {
            $empId = intval($e['id']);
            $chk->execute([$tid, $cid, $empId]);
            if ($chk->fetchColumn()) continue;
            $revId = !empty($e['reporting_manager_id']) ? intval($e['reporting_manager_id']) : null;
            $ins->execute([$tid, $cid, $empId, $revId]);
            $created++;
        }
        return $created;
    }
}
