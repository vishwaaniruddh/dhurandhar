<?php
// Pure schema + business logic helpers for Expense Claims & Travel Reimbursements (MySQL + SQLite compatible)

if (!function_exists('ensureHrmsExpensesSchema')) {
    function ensureHrmsExpensesSchema($pdo) {
        static $ensured = false;
        if ($ensured) return;
        $ensured = true;

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_expense_settings (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL,
                mileage_rate_per_km DECIMAL(8,2) NOT NULL DEFAULT 10.00,
                per_diem_limit DECIMAL(10,2) NOT NULL DEFAULT 1500.00,
                require_receipt_above DECIMAL(10,2) NOT NULL DEFAULT 500.00,
                auto_sync_to_payroll TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_exp_settings_tenant (tenant_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

            $pdo->exec("CREATE TABLE IF NOT EXISTS hrms_expense_claims (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tenant_id INT NOT NULL DEFAULT 1,
                employee_id INT NOT NULL,
                claim_number VARCHAR(40) NULL,
                claim_type VARCHAR(30) NOT NULL DEFAULT 'Expense',
                category VARCHAR(60) NOT NULL DEFAULT 'General',
                title VARCHAR(150) NOT NULL,
                expense_date DATE NOT NULL,
                travel_from VARCHAR(120) NULL DEFAULT NULL,
                travel_to VARCHAR(120) NULL DEFAULT NULL,
                distance_km DECIMAL(8,2) NULL DEFAULT NULL,
                mileage_rate DECIMAL(8,2) NULL DEFAULT NULL,
                amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                approved_amount DECIMAL(12,2) NULL DEFAULT NULL,
                currency VARCHAR(10) NOT NULL DEFAULT 'INR',
                merchant VARCHAR(120) NULL DEFAULT NULL,
                description TEXT NULL,
                receipt_path VARCHAR(255) NULL DEFAULT NULL,
                receipt_name VARCHAR(180) NULL DEFAULT NULL,
                status VARCHAR(25) NOT NULL DEFAULT 'Pending',
                reviewed_by INT NULL DEFAULT NULL,
                reviewed_at DATETIME NULL DEFAULT NULL,
                reviewer_notes VARCHAR(255) NULL DEFAULT NULL,
                payout_mode VARCHAR(30) NULL DEFAULT NULL,
                paid_on DATE NULL DEFAULT NULL,
                payroll_run_id INT NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_exp_tenant_status (tenant_id, status),
                KEY idx_exp_emp_date (tenant_id, employee_id, expense_date),
                KEY idx_exp_payroll (tenant_id, payroll_run_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {
            error_log('ensureHrmsExpensesSchema error: ' . $e->getMessage());
        }
    }
}

if (!function_exists('getTenantExpenseSettings')) {
    function getTenantExpenseSettings($pdo, $tenant_id) {
        $tid = intval($tenant_id ?: 1);
        $stmt = $pdo->prepare("SELECT * FROM hrms_expense_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tid]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            $ins = $pdo->prepare("INSERT INTO hrms_expense_settings (tenant_id, mileage_rate_per_km, per_diem_limit, require_receipt_above, auto_sync_to_payroll) VALUES (?, 10.00, 1500.00, 500.00, 1)");
            $ins->execute([$tid]);
            $stmt->execute([$tid]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
        }
        return [
            'tenant_id' => $tid,
            'mileage_rate_per_km' => floatval($row['mileage_rate_per_km'] ?? 10.0),
            'per_diem_limit' => floatval($row['per_diem_limit'] ?? 1500.0),
            'require_receipt_above' => floatval($row['require_receipt_above'] ?? 500.0),
            'auto_sync_to_payroll' => isset($row['auto_sync_to_payroll']) ? intval($row['auto_sync_to_payroll']) : 1,
        ];
    }
}

if (!function_exists('saveTenantExpenseSettings')) {
    function saveTenantExpenseSettings($pdo, $tenant_id, $input) {
        $tid = intval($tenant_id ?: 1);
        $mileageRate = max(0, round(floatval($input['mileage_rate_per_km'] ?? 10), 2));
        $perDiem = max(0, round(floatval($input['per_diem_limit'] ?? 1500), 2));
        $reqReceipt = max(0, round(floatval($input['require_receipt_above'] ?? 500), 2));
        $autoSync = array_key_exists('auto_sync_to_payroll', $input) ? (!empty($input['auto_sync_to_payroll']) ? 1 : 0) : 1;

        $chk = $pdo->prepare("SELECT id FROM hrms_expense_settings WHERE tenant_id = ? LIMIT 1");
        $chk->execute([$tid]);
        if ($exId = $chk->fetchColumn()) {
            $upd = $pdo->prepare("UPDATE hrms_expense_settings SET mileage_rate_per_km = ?, per_diem_limit = ?, require_receipt_above = ?, auto_sync_to_payroll = ? WHERE id = ?");
            $upd->execute([$mileageRate, $perDiem, $reqReceipt, $autoSync, $exId]);
        } else {
            $ins = $pdo->prepare("INSERT INTO hrms_expense_settings (tenant_id, mileage_rate_per_km, per_diem_limit, require_receipt_above, auto_sync_to_payroll) VALUES (?, ?, ?, ?, ?)");
            $ins->execute([$tid, $mileageRate, $perDiem, $reqReceipt, $autoSync]);
        }
        return getTenantExpenseSettings($pdo, $tid);
    }
}

if (!function_exists('submitExpenseClaim')) {
    function submitExpenseClaim($pdo, $tenant_id, $employee_id, $input, $receipt = null) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        if ($empId <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Employee ID is required."];
        }

        $rawType = strtolower(trim((string)($input['claim_type'] ?? 'expense')));
        $typeMap = [
            'expense' => 'Expense',
            'travel' => 'Travel',
            'mileage' => 'Mileage',
        ];
        if (!isset($typeMap[$rawType])) {
            return ["success" => false, "status_code" => 400, "error" => "Invalid claim_type. Allowed: Expense, Travel, Mileage."];
        }
        $claimType = $typeMap[$rawType];

        $title = trim((string)($input['title'] ?? ''));
        if ($title === '') {
            return ["success" => false, "status_code" => 400, "error" => "Expense title is required."];
        }
        $title = mb_substr($title, 0, 150);

        $expenseDate = trim((string)($input['expense_date'] ?? $input['date'] ?? date('Y-m-d')));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $expenseDate)) {
            return ["success" => false, "status_code" => 400, "error" => "Valid expense_date (YYYY-MM-DD) is required."];
        }

        $category = trim((string)($input['category'] ?? ($claimType === 'Mileage' ? 'Mileage' : ($claimType === 'Travel' ? 'Travel' : 'General'))));
        if ($category === '') $category = 'General';
        $category = mb_substr($category, 0, 60);

        $settings = getTenantExpenseSettings($pdo, $tid);
        $travelFrom = isset($input['travel_from']) && trim((string)$input['travel_from']) !== '' ? mb_substr(trim((string)$input['travel_from']), 0, 120) : null;
        $travelTo = isset($input['travel_to']) && trim((string)$input['travel_to']) !== '' ? mb_substr(trim((string)$input['travel_to']), 0, 120) : null;
        $distanceKm = (isset($input['distance_km']) && $input['distance_km'] !== '' && is_numeric($input['distance_km']))
            ? round(max(0, floatval($input['distance_km'])), 2)
            : null;
        $mileageRate = (isset($input['mileage_rate']) && $input['mileage_rate'] !== '' && is_numeric($input['mileage_rate']))
            ? round(max(0, floatval($input['mileage_rate'])), 2)
            : ($claimType === 'Mileage' ? $settings['mileage_rate_per_km'] : null);

        $amount = (isset($input['amount']) && $input['amount'] !== '' && is_numeric($input['amount']))
            ? round(floatval($input['amount']), 2)
            : 0.0;

        if ($claimType === 'Mileage' && $distanceKm !== null && $distanceKm > 0) {
            $effRate = $mileageRate !== null && $mileageRate > 0 ? $mileageRate : $settings['mileage_rate_per_km'];
            $mileageRate = $effRate;
            if ($amount <= 0) {
                $amount = round($distanceKm * $effRate, 2);
            }
        }

        if ($claimType === 'Mileage' && ($distanceKm === null || $distanceKm <= 0) && $amount <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Enter distance (km) or claim amount for Mileage claims."];
        }
        if ($amount <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Claim amount must be greater than zero."];
        }

        $receiptPath = $receipt['path'] ?? (isset($input['receipt_path']) && trim((string)$input['receipt_path']) !== '' ? trim((string)$input['receipt_path']) : null);
        $receiptName = $receipt['name'] ?? (isset($input['receipt_name']) && trim((string)$input['receipt_name']) !== '' ? trim((string)$input['receipt_name']) : null);

        $reqThreshold = floatval($settings['require_receipt_above'] ?? 500);
        $bypassReceipt = !empty($input['bypass_receipt_check']);
        if (!$bypassReceipt && $claimType !== 'Mileage' && $reqThreshold > 0 && $amount > $reqThreshold && empty($receiptPath)) {
            return [
                "success" => false,
                "status_code" => 400,
                "code" => "RECEIPT_REQUIRED",
                "error" => "Receipt attachment is required for claims above " . number_format($reqThreshold, 0) . "."
            ];
        }

        $merchant = isset($input['merchant']) && trim((string)$input['merchant']) !== '' ? mb_substr(trim((string)$input['merchant']), 0, 120) : null;
        $description = isset($input['description']) && trim((string)$input['description']) !== '' ? trim((string)$input['description']) : null;
        $currency = mb_substr(trim((string)($input['currency'] ?? 'INR')) ?: 'INR', 0, 10);

        $autoApprove = !empty($input['auto_approve']);
        $initStatus = $autoApprove ? 'Approved' : 'Pending';
        $approvedAmt = $autoApprove ? $amount : null;

        $ins = $pdo->prepare("INSERT INTO hrms_expense_claims
            (tenant_id, employee_id, claim_type, category, title, expense_date, travel_from, travel_to, distance_km, mileage_rate, amount, approved_amount, currency, merchant, description, receipt_path, receipt_name, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $ins->execute([
            $tid, $empId, $claimType, $category, $title, $expenseDate,
            $travelFrom, $travelTo, $distanceKm, $mileageRate,
            $amount, $approvedAmt, $currency, $merchant, $description,
            $receiptPath, $receiptName, $initStatus
        ]);
        $newId = intval($pdo->lastInsertId());
        $claimNumber = sprintf('EXP-%s-%04d', date('Y', strtotime($expenseDate)), $newId);
        $updNum = $pdo->prepare("UPDATE hrms_expense_claims SET claim_number = ? WHERE id = ?");
        $updNum->execute([$claimNumber, $newId]);

        return [
            "success" => true,
            "id" => $newId,
            "claim_number" => $claimNumber,
            "amount" => $amount,
            "status" => $initStatus,
            "message" => "{$claimType} claim {$claimNumber} submitted."
        ];
    }
}

if (!function_exists('reviewExpenseClaim')) {
    function reviewExpenseClaim($pdo, $tenant_id, $claim_id, $reviewer_user_id, $target_status, $approved_amount = null, $reviewer_notes = '', $payout_mode = null, $paid_on = null) {
        $tid = intval($tenant_id ?: 1);
        $cid = intval($claim_id);
        if ($cid <= 0) {
            return ["success" => false, "status_code" => 400, "error" => "Claim ID is required."];
        }

        $allowed = ['Approved', 'Rejected', 'Paid'];
        if (!in_array($target_status, $allowed, true)) {
            return ["success" => false, "status_code" => 400, "error" => "Status must be Approved, Rejected, or Paid."];
        }

        $stmt = $pdo->prepare("SELECT * FROM hrms_expense_claims WHERE id = ? AND tenant_id = ? LIMIT 1");
        $stmt->execute([$cid, $tid]);
        $claim = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$claim) {
            return ["success" => false, "status_code" => 404, "error" => "Expense claim not found."];
        }

        if ($claim['status'] === 'Paid' && $target_status !== 'Paid') {
            return ["success" => false, "status_code" => 400, "error" => "Already reimbursed claims cannot be reverted."];
        }
        if ($target_status === 'Paid' && $claim['status'] === 'Rejected') {
            return ["success" => false, "status_code" => 400, "error" => "Rejected claims cannot be marked Paid."];
        }

        $revBy = $reviewer_user_id ? intval($reviewer_user_id) : null;
        $notesClean = trim((string)$reviewer_notes);
        $notesVal = $notesClean !== '' ? mb_substr($notesClean, 0, 255) : ($claim['reviewer_notes'] ?? null);

        $finalApprovedAmt = $claim['approved_amount'];
        if ($target_status === 'Approved') {
            $cand = ($approved_amount !== null && $approved_amount !== '' && is_numeric($approved_amount))
                ? round(floatval($approved_amount), 2)
                : floatval($claim['amount']);
            if ($cand <= 0) {
                return ["success" => false, "status_code" => 400, "error" => "Approved amount must be greater than zero."];
            }
            $finalApprovedAmt = $cand;
        } elseif ($target_status === 'Paid') {
            if ($finalApprovedAmt === null || floatval($finalApprovedAmt) <= 0) {
                $finalApprovedAmt = ($approved_amount !== null && $approved_amount !== '' && is_numeric($approved_amount))
                    ? round(floatval($approved_amount), 2)
                    : floatval($claim['amount']);
            }
        } elseif ($target_status === 'Rejected') {
            $finalApprovedAmt = 0.00;
        }

        $finalPayoutMode = $claim['payout_mode'] ?? null;
        $finalPaidOn = $claim['paid_on'] ?? null;
        if ($target_status === 'Paid') {
            $finalPayoutMode = trim((string)($payout_mode ?: 'Direct Bank'));
            $finalPaidOn = ($paid_on && preg_match('/^\d{4}-\d{2}-\d{2}$/', $paid_on)) ? $paid_on : date('Y-m-d');
        }

        $upd = $pdo->prepare("UPDATE hrms_expense_claims
            SET status = ?, approved_amount = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
                reviewer_notes = ?, payout_mode = ?, paid_on = ?
            WHERE id = ? AND tenant_id = ?");
        $upd->execute([
            $target_status,
            $finalApprovedAmt,
            $revBy,
            $notesVal,
            $finalPayoutMode,
            $finalPaidOn,
            $cid,
            $tid
        ]);

        return [
            "success" => true,
            "id" => $cid,
            "status" => $target_status,
            "approved_amount" => floatval($finalApprovedAmt),
            "message" => "Expense claim {$target_status}."
        ];
    }
}

if (!function_exists('getPayrollExpenseTotalsForEmployee')) {
    function getPayrollExpenseTotalsForEmployee($pdo, $tenant_id, $employee_id, $month, $year, $existing_run_id = null) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $monthStart = sprintf('%04d-%02d-01', intval($year), intval($month));
        $daysInMonth = intval(date('t', strtotime($monthStart)));
        $monthEnd = sprintf('%04d-%02d-%02d', intval($year), intval($month), $daysInMonth);

        $settings = getTenantExpenseSettings($pdo, $tid);
        if (empty($settings['auto_sync_to_payroll'])) {
            return ['count' => 0, 'amount' => 0.0];
        }

        if ($existing_run_id) {
            $stmt = $pdo->prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(COALESCE(approved_amount, amount)), 0) AS total_amt
                FROM hrms_expense_claims
                WHERE tenant_id = ? AND employee_id = ? AND expense_date BETWEEN ? AND ?
                  AND (status = 'Approved' OR (status = 'Paid' AND payroll_run_id = ?))");
            $stmt->execute([$tid, $empId, $monthStart, $monthEnd, intval($existing_run_id)]);
        } else {
            $stmt = $pdo->prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(COALESCE(approved_amount, amount)), 0) AS total_amt
                FROM hrms_expense_claims
                WHERE tenant_id = ? AND employee_id = ? AND expense_date BETWEEN ? AND ?
                  AND status = 'Approved'");
            $stmt->execute([$tid, $empId, $monthStart, $monthEnd]);
        }
        $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
        return [
            'count' => intval($row['cnt'] ?? 0),
            'amount' => round(floatval($row['total_amt'] ?? 0), 2),
        ];
    }
}

if (!function_exists('haversineKmForExpense')) {
    function haversineKmForExpense($lat1, $lng1, $lat2, $lng2) {
        $earthKm = 6371.0;
        $dLat = deg2rad(floatval($lat2) - floatval($lat1));
        $dLng = deg2rad(floatval($lng2) - floatval($lng1));
        $a = sin($dLat / 2) * sin($dLat / 2)
            + cos(deg2rad(floatval($lat1))) * cos(deg2rad(floatval($lat2)))
            * sin($dLng / 2) * sin($dLng / 2);
        return $earthKm * (2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a))));
    }
}

if (!function_exists('computeGpsMileageForDate')) {
    function computeGpsMileageForDate($pdo, $tenant_id, $employee_id, $date) {
        $tid = intval($tenant_id ?: 1);
        $empId = intval($employee_id);
        $d = trim((string)($date ?: date('Y-m-d')));
        $settings = getTenantExpenseSettings($pdo, $tid);
        $rate = floatval($settings['mileage_rate_per_km'] ?? 10.0);

        $uStmt = $pdo->prepare("SELECT user_id FROM hrms_employees WHERE id = ? AND tenant_id = ? LIMIT 1");
        $uStmt->execute([$empId, $tid]);
        $userId = intval($uStmt->fetchColumn() ?: 0);

        $points = [];
        if ($userId > 0) {
            try {
                $lStmt = $pdo->prepare("SELECT latitude, longitude, accuracy, address, captured_at
                    FROM user_location_logs
                    WHERE tenant_id = ? AND user_id = ? AND captured_at BETWEEN ? AND ?
                    ORDER BY captured_at ASC, id ASC");
                $lStmt->execute([$tid, $userId, $d . ' 00:00:00', $d . ' 23:59:59']);
                $points = $lStmt->fetchAll(PDO::FETCH_ASSOC);
            } catch (\Throwable $e) {
                $points = [];
            }
        }

        // Also incorporate attendance clock-in & clock-out coordinates if user_location_logs has < 2 points
        if (count($points) < 2) {
            try {
                $aStmt = $pdo->prepare("SELECT clock_in_lat, clock_in_lng, clock_in_address, clock_in,
                        clock_out_lat, clock_out_lng, clock_out_address, clock_out
                    FROM hrms_attendance
                    WHERE tenant_id = ? AND employee_id = ? AND date = ? LIMIT 1");
                $aStmt->execute([$tid, $empId, $d]);
                if ($ar = $aStmt->fetch(PDO::FETCH_ASSOC)) {
                    if ($ar['clock_in_lat'] !== null && $ar['clock_in_lng'] !== null) {
                        $points[] = [
                            'latitude' => $ar['clock_in_lat'],
                            'longitude' => $ar['clock_in_lng'],
                            'accuracy' => 25,
                            'address' => $ar['clock_in_address'],
                            'captured_at' => $d . ' ' . ($ar['clock_in'] ?: '09:00:00'),
                        ];
                    }
                    if ($ar['clock_out_lat'] !== null && $ar['clock_out_lng'] !== null) {
                        $points[] = [
                            'latitude' => $ar['clock_out_lat'],
                            'longitude' => $ar['clock_out_lng'],
                            'accuracy' => 25,
                            'address' => $ar['clock_out_address'],
                            'captured_at' => $d . ' ' . ($ar['clock_out'] ?: '18:00:00'),
                        ];
                    }
                }
            } catch (\Throwable $e) {}
        }

        $totalKm = 0.0;
        $prev = null;
        $usedCount = 0;
        $startAddr = null;
        $endAddr = null;

        foreach ($points as $pt) {
            if (!is_numeric($pt['latitude']) || !is_numeric($pt['longitude'])) continue;
            $acc = isset($pt['accuracy']) && is_numeric($pt['accuracy']) ? floatval($pt['accuracy']) : 50.0;
            if ($acc > 300.0) continue; // drop coarse tower noise

            if ($startAddr === null && !empty($pt['address'])) $startAddr = $pt['address'];
            if (!empty($pt['address'])) $endAddr = $pt['address'];

            if ($prev !== null) {
                $segKm = haversineKmForExpense($prev['latitude'], $prev['longitude'], $pt['latitude'], $pt['longitude']);
                if ($segKm >= 0.02) { // ignore < 20m GPS drift
                    $dtSec = abs(strtotime($pt['captured_at']) - strtotime($prev['captured_at']));
                    $speedKmh = $dtSec > 0 ? ($segKm / ($dtSec / 3600)) : 60.0;
                    if ($speedKmh <= 180.0 || $dtSec === 0) {
                        $totalKm += $segKm;
                        $prev = $pt;
                        $usedCount++;
                    }
                }
            } else {
                $prev = $pt;
                $usedCount++;
            }
        }

        $distKm = round($totalKm, 2);
        return [
            'distance_km' => $distKm,
            'mileage_rate' => $rate,
            'suggested_amount' => round($distKm * $rate, 2),
            'points_count' => $usedCount,
            'start_address' => $startAddr,
            'end_address' => $endAddr,
        ];
    }
}
