<?php
// HRMS Third-Party & Contractor Workforce Management API
require_once __DIR__ . '/../../core/db.php';

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();
$action = $_GET['action'] ?? '';

$user_context = getCurrentUserContext();
$is_admin_or_manager = $user_context && in_array($user_context['role'], ['Admin', 'Manager', 'Superadmin']);

if (!$is_admin_or_manager && in_array($method, ['POST', 'PUT', 'DELETE'])) {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Access denied. Only HR Admins and Managers can manage third-party workforce."]);
    exit;
}

switch ($method) {
    case 'GET':
        if ($action === 'summary') {
            // High-level summary metrics
            $conCount = $pdo->prepare("SELECT COUNT(*) FROM hrms_contractor_deployments WHERE tenant_id = ? AND status = 'Active'");
            $conCount->execute([$tenant_id]);
            $activeContractors = (int)$conCount->fetchColumn();

            $venCount = $pdo->prepare("SELECT COUNT(*) FROM hrms_staffing_vendors WHERE tenant_id = ? AND status = 'Active'");
            $venCount->execute([$tenant_id]);
            $activeVendors = (int)$venCount->fetchColumn();

            // Total monthly billing commitment
            $deployments = $pdo->prepare("SELECT billing_rate_type, billing_rate, agency_fee_percent FROM hrms_contractor_deployments WHERE tenant_id = ? AND status = 'Active'");
            $deployments->execute([$tenant_id]);
            $monthlySpend = 0.0;
            foreach ($deployments->fetchAll(PDO::FETCH_ASSOC) as $d) {
                $rate = floatval($d['billing_rate']);
                $margin = floatval($d['agency_fee_percent'] ?? 0);
                $cost = 0;
                if ($d['billing_rate_type'] === 'Monthly Fixed') {
                    $cost = $rate;
                } elseif ($d['billing_rate_type'] === 'Daily') {
                    $cost = $rate * 22; // 22 standard working days
                } elseif ($d['billing_rate_type'] === 'Hourly') {
                    $cost = $rate * 176; // 176 hours/month
                }
                $cost += ($cost * $margin / 100);
                $monthlySpend += $cost;
            }

            // Invoices summary
            $invStmt = $pdo->prepare("SELECT COUNT(*) as pending_count, COALESCE(SUM(net_payable), 0) as pending_amount FROM hrms_contractor_invoices WHERE tenant_id = ? AND status IN ('Draft', 'Submitted')");
            $invStmt->execute([$tenant_id]);
            $invData = $invStmt->fetch(PDO::FETCH_ASSOC);

            echo json_encode([
                "success" => true,
                "data" => [
                    "active_contractors" => $activeContractors,
                    "active_vendors" => $activeVendors,
                    "estimated_monthly_spend" => round($monthlySpend, 2),
                    "pending_invoices_count" => (int)$invData['pending_count'],
                    "pending_invoices_amount" => floatval($invData['pending_amount'])
                ]
            ]);
            break;
        }

        if ($action === 'vendors') {
            $stmt = $pdo->prepare("SELECT v.*, COUNT(d.id) as deployed_count
                FROM hrms_staffing_vendors v
                LEFT JOIN hrms_contractor_deployments d ON v.id = d.vendor_id AND d.status = 'Active' AND d.tenant_id = v.tenant_id
                WHERE v.tenant_id = ?
                GROUP BY v.id
                ORDER BY v.name ASC");
            $stmt->execute([$tenant_id]);
            echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
            break;
        }

        if ($action === 'invoices') {
            $month = isset($_GET['month']) ? intval($_GET['month']) : null;
            $year = isset($_GET['year']) ? intval($_GET['year']) : null;
            $vendorId = isset($_GET['vendor_id']) ? intval($_GET['vendor_id']) : null;

            $sql = "SELECT inv.*, v.name as vendor_name, v.code as vendor_code
                FROM hrms_contractor_invoices inv
                JOIN hrms_staffing_vendors v ON inv.vendor_id = v.id
                WHERE inv.tenant_id = ?";
            $params = [$tenant_id];

            if ($month) { $sql .= " AND inv.billing_month = ?"; $params[] = $month; }
            if ($year) { $sql .= " AND inv.billing_year = ?"; $params[] = $year; }
            if ($vendorId) { $sql .= " AND inv.vendor_id = ?"; $params[] = $vendorId; }

            $sql .= " ORDER BY inv.invoice_date DESC, inv.id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $invoices = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $itemStmt = $pdo->prepare("SELECT * FROM hrms_contractor_invoice_items WHERE invoice_id = ? AND tenant_id = ?");
            foreach ($invoices as &$inv) {
                $itemStmt->execute([$inv['id'], $tenant_id]);
                $inv['items'] = $itemStmt->fetchAll(PDO::FETCH_ASSOC);
            }

            echo json_encode(["success" => true, "data" => $invoices]);
            break;
        }

        // Default: List Contractor Deployments
        $vendor_id = isset($_GET['vendor_id']) ? intval($_GET['vendor_id']) : null;
        $status = $_GET['status'] ?? null;
        $search = $_GET['search'] ?? null;

        $sql = "SELECT d.*, v.name as vendor_name, v.code as vendor_code, dept.name as department_name
            FROM hrms_contractor_deployments d
            JOIN hrms_staffing_vendors v ON d.vendor_id = v.id
            LEFT JOIN hrms_departments dept ON d.department_id = dept.id
            WHERE d.tenant_id = ?";
        $params = [$tenant_id];

        if ($vendor_id) {
            $sql .= " AND d.vendor_id = ?";
            $params[] = $vendor_id;
        }
        if ($status && $status !== 'All') {
            $sql .= " AND d.status = ?";
            $params[] = $status;
        }
        if ($search) {
            $sql .= " AND (d.contractor_name LIKE ? OR d.contractor_code LIKE ? OR d.work_order_po LIKE ?)";
            $params[] = "%$search%";
            $params[] = "%$search%";
            $params[] = "%$search%";
        }

        $sql .= " ORDER BY d.status ASC, d.contractor_name ASC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        echo json_encode(["success" => true, "data" => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        break;

    case 'POST':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'vendors') {
            $name = trim($input['name'] ?? '');
            $code = strtoupper(trim($input['code'] ?? ''));
            if (!$name || !$code) {
                echo json_encode(["success" => false, "error" => "Agency name and code are required."]);
                exit;
            }

            $stmt = $pdo->prepare("INSERT INTO hrms_staffing_vendors (tenant_id, name, code, contact_person, email, phone, address, gstin, pan_number, billing_terms, agency_fee_percent, agreement_start, agreement_end, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                $tenant_id,
                $name,
                $code,
                $input['contact_person'] ?? null,
                $input['email'] ?? null,
                $input['phone'] ?? null,
                $input['address'] ?? null,
                $input['gstin'] ?? null,
                $input['pan_number'] ?? null,
                $input['billing_terms'] ?? 'Net 30',
                floatval($input['agency_fee_percent'] ?? 8.5),
                $input['agreement_start'] ?? null,
                $input['agreement_end'] ?? null,
                $input['notes'] ?? null,
                $input['status'] ?? 'Active'
            ]);

            echo json_encode(["success" => true, "message" => "Staffing agency created successfully.", "id" => $pdo->lastInsertId()]);
            break;
        }

        if ($action === 'generate_invoice') {
            // Auto-generate vendor billing reconciliation invoice for a month
            $vendorId = intval($input['vendor_id'] ?? 0);
            $month = intval($input['month'] ?? date('n'));
            $year = intval($input['year'] ?? date('Y'));

            if (!$vendorId) {
                echo json_encode(["success" => false, "error" => "Vendor agency is required."]);
                exit;
            }

            $vStmt = $pdo->prepare("SELECT * FROM hrms_staffing_vendors WHERE id = ? AND tenant_id = ?");
            $vStmt->execute([$vendorId, $tenant_id]);
            $vendor = $vStmt->fetch(PDO::FETCH_ASSOC);
            if (!$vendor) {
                echo json_encode(["success" => false, "error" => "Vendor agency not found."]);
                exit;
            }

            // Get active deployments for this vendor
            $conStmt = $pdo->prepare("SELECT * FROM hrms_contractor_deployments WHERE vendor_id = ? AND tenant_id = ? AND status = 'Active'");
            $conStmt->execute([$vendorId, $tenant_id]);
            $contractors = $conStmt->fetchAll(PDO::FETCH_ASSOC);

            if (empty($contractors)) {
                echo json_encode(["success" => false, "error" => "No active contractor deployments found for this vendor."]);
                exit;
            }

            $basePayout = 0.0;
            $items = [];
            foreach ($contractors as $con) {
                $daysWorked = floatval($input['days_worked_' . $con['id']] ?? 22.0);
                $rate = floatval($con['billing_rate']);
                $lineTotal = 0.0;

                if ($con['billing_rate_type'] === 'Monthly Fixed') {
                    $lineTotal = $rate;
                } elseif ($con['billing_rate_type'] === 'Daily') {
                    $lineTotal = $rate * $daysWorked;
                } elseif ($con['billing_rate_type'] === 'Hourly') {
                    $hours = $daysWorked * 8;
                    $lineTotal = $rate * $hours;
                }

                $basePayout += $lineTotal;
                $items[] = [
                    'deployment_id' => $con['id'],
                    'contractor_name' => $con['contractor_name'],
                    'days_worked' => $daysWorked,
                    'rate_per_unit' => $rate,
                    'total_amount' => $lineTotal
                ];
            }

            $feePct = floatval($vendor['agency_fee_percent'] ?? 8.5);
            $agencyMargin = round(($basePayout * $feePct) / 100, 2);
            $taxable = $basePayout + $agencyMargin;
            $gst = round(($taxable * 18.0) / 100, 2); // 18% GST standard
            $tds = round(($taxable * 2.0) / 100, 2);  // 2% TDS u/s 194C
            $netPayable = round($taxable + $gst - $tds, 2);

            $invNumber = "INV-" . $vendor['code'] . "-" . $year . str_pad($month, 2, '0', STR_PAD_LEFT) . "-" . rand(100, 999);
            $invDate = date('Y-m-d');
            $dueDate = date('Y-m-d', strtotime('+30 days'));

            $pdo->beginTransaction();
            try {
                $insInv = $pdo->prepare("INSERT INTO hrms_contractor_invoices (tenant_id, vendor_id, invoice_number, invoice_date, due_date, billing_month, billing_year, contractor_count, billable_units, base_payout, agency_margin, tax_amount, tds_amount, net_payable, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft')");
                $insInv->execute([
                    $tenant_id, $vendorId, $invNumber, $invDate, $dueDate, $month, $year,
                    count($items), count($items) * 22, $basePayout, $agencyMargin, $gst, $tds, $netPayable
                ]);
                $invoiceId = $pdo->lastInsertId();

                $insItm = $pdo->prepare("INSERT INTO hrms_contractor_invoice_items (invoice_id, deployment_id, contractor_name, days_worked, rate_per_unit, total_amount, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)");
                foreach ($items as $it) {
                    $insItm->execute([$invoiceId, $it['deployment_id'], $it['contractor_name'], $it['days_worked'], $it['rate_per_unit'], $it['total_amount'], $tenant_id]);
                }

                $pdo->commit();
                echo json_encode(["success" => true, "message" => "Vendor invoice $invNumber generated successfully.", "invoice_id" => $invoiceId]);
            } catch (Exception $e) {
                $pdo->rollBack();
                echo json_encode(["success" => false, "error" => "Failed to generate invoice: " . $e->getMessage()]);
            }
            break;
        }

        // Create Contractor Deployment
        $vendor_id = intval($input['vendor_id'] ?? 0);
        $name = trim($input['contractor_name'] ?? '');
        $code = strtoupper(trim($input['contractor_code'] ?? ''));

        if (!$vendor_id || !$name || !$code) {
            echo json_encode(["success" => false, "error" => "Vendor, contractor name, and unique code are required."]);
            exit;
        }

        $stmt = $pdo->prepare("INSERT INTO hrms_contractor_deployments (tenant_id, vendor_id, employee_id, contractor_name, contractor_code, email, phone, department_id, designation, work_order_po, start_date, end_date, billing_rate_type, billing_rate, agency_fee_percent, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $tenant_id,
            $vendor_id,
            !empty($input['employee_id']) ? intval($input['employee_id']) : null,
            $name,
            $code,
            $input['email'] ?? null,
            $input['phone'] ?? null,
            !empty($input['department_id']) ? intval($input['department_id']) : null,
            $input['designation'] ?? 'Contractor',
            $input['work_order_po'] ?? null,
            $input['start_date'] ?? date('Y-m-d'),
            $input['end_date'] ?? date('Y-m-d', strtotime('+6 months')),
            $input['billing_rate_type'] ?? 'Daily',
            floatval($input['billing_rate'] ?? 2000),
            floatval($input['agency_fee_percent'] ?? 0),
            $input['status'] ?? 'Active'
        ]);

        echo json_encode(["success" => true, "message" => "Contractor deployment created successfully.", "id" => $pdo->lastInsertId()]);
        break;

    case 'PUT':
        $input = json_decode(file_get_contents("php://input"), true) ?: [];

        if ($action === 'invoices') {
            $id = intval($input['id'] ?? 0);
            $status = $input['status'] ?? 'Approved';
            $paid_on = ($status === 'Paid') ? ($input['paid_on'] ?? date('Y-m-d')) : null;

            if (!$id) {
                echo json_encode(["success" => false, "error" => "Invoice ID is required."]);
                exit;
            }

            $stmt = $pdo->prepare("UPDATE hrms_contractor_invoices SET status = ?, paid_on = ? WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$status, $paid_on, $id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Invoice status updated to $status."]);
            break;
        }

        if ($action === 'vendors') {
            $id = intval($input['id'] ?? 0);
            if (!$id) {
                echo json_encode(["success" => false, "error" => "Vendor ID is required."]);
                exit;
            }

            $stmt = $pdo->prepare("UPDATE hrms_staffing_vendors SET name = ?, code = ?, contact_person = ?, email = ?, phone = ?, address = ?, gstin = ?, pan_number = ?, billing_terms = ?, agency_fee_percent = ?, agreement_start = ?, agreement_end = ?, status = ? WHERE id = ? AND tenant_id = ?");
            $stmt->execute([
                trim($input['name'] ?? ''),
                strtoupper(trim($input['code'] ?? '')),
                $input['contact_person'] ?? null,
                $input['email'] ?? null,
                $input['phone'] ?? null,
                $input['address'] ?? null,
                $input['gstin'] ?? null,
                $input['pan_number'] ?? null,
                $input['billing_terms'] ?? 'Net 30',
                floatval($input['agency_fee_percent'] ?? 8.5),
                $input['agreement_start'] ?? null,
                $input['agreement_end'] ?? null,
                $input['status'] ?? 'Active',
                $id,
                $tenant_id
            ]);

            echo json_encode(["success" => true, "message" => "Vendor details updated successfully."]);
            break;
        }

        // Update contractor deployment
        $id = intval($input['id'] ?? 0);
        if (!$id) {
            echo json_encode(["success" => false, "error" => "Deployment ID is required."]);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE hrms_contractor_deployments SET
            vendor_id = ?,
            contractor_name = ?,
            email = ?,
            phone = ?,
            department_id = ?,
            designation = ?,
            work_order_po = ?,
            start_date = ?,
            end_date = ?,
            billing_rate_type = ?,
            billing_rate = ?,
            agency_fee_percent = ?,
            status = ?
            WHERE id = ? AND tenant_id = ?");
        $stmt->execute([
            intval($input['vendor_id']),
            trim($input['contractor_name'] ?? ''),
            $input['email'] ?? null,
            $input['phone'] ?? null,
            !empty($input['department_id']) ? intval($input['department_id']) : null,
            $input['designation'] ?? 'Contractor',
            $input['work_order_po'] ?? null,
            $input['start_date'] ?? date('Y-m-d'),
            $input['end_date'] ?? date('Y-m-d', strtotime('+6 months')),
            $input['billing_rate_type'] ?? 'Daily',
            floatval($input['billing_rate'] ?? 0),
            floatval($input['agency_fee_percent'] ?? 0),
            $input['status'] ?? 'Active',
            $id,
            $tenant_id
        ]);

        echo json_encode(["success" => true, "message" => "Contractor deployment updated successfully."]);
        break;

    case 'DELETE':
        $id = intval($_GET['id'] ?? 0);
        if (!$id) {
            echo json_encode(["success" => false, "error" => "ID is required."]);
            exit;
        }

        if ($action === 'vendors') {
            $pdo->prepare("UPDATE hrms_staffing_vendors SET status = 'Inactive' WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Vendor marked as Inactive."]);
            break;
        }

        if ($action === 'invoices') {
            $pdo->prepare("DELETE FROM hrms_contractor_invoice_items WHERE invoice_id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            $pdo->prepare("DELETE FROM hrms_contractor_invoices WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Invoice deleted successfully."]);
            break;
        }

        $pdo->prepare("UPDATE hrms_contractor_deployments SET status = 'Terminated' WHERE id = ? AND tenant_id = ?")->execute([$id, $tenant_id]);
        echo json_encode(["success" => true, "message" => "Contractor deployment marked as Terminated."]);
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed"]);
        break;
}
