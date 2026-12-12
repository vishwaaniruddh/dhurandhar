<?php
// web_to_lead.php - Public Web-to-Lead Ingestion, Form Renderer & Admin Management
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/territory_helper.php';
require_once __DIR__ . '/../../core/notification_helper.php';
require_once __DIR__ . '/workflow_engine.php';
require_once __DIR__ . '/delegation_engine.php';

// Allow CORS for external websites, landing pages, and embed iframes
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS, DELETE');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-Form-Key');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

// Helper to determine if request is AJAX/JSON
function isJsonRequest() {
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    $accept = $_SERVER['HTTP_ACCEPT'] ?? '';
    return (stripos($contentType, 'application/json') !== false || stripos($accept, 'application/json') !== false);
}

// --------------------------------------------------------------------------
// 1. PUBLIC ACTION: RENDER STANDALONE / IFRAME FORM (GET ?action=render&key=...)
// --------------------------------------------------------------------------
if ($method === 'GET' && ($action === 'render' || $action === 'view')) {
    $formKey = trim($_GET['key'] ?? $_GET['form_key'] ?? '');
    if (empty($formKey)) {
        header('Content-Type: text/html');
        echo "<h3>Error: Form key is required.</h3>";
        exit;
    }

    $stmt = $pdo->prepare("SELECT * FROM web_to_lead_forms WHERE form_key = ? AND is_active = 1 LIMIT 1");
    $stmt->execute([$formKey]);
    $form = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$form) {
        header('Content-Type: text/html');
        echo "<h3>Error: Form not found or inactive.</h3>";
        exit;
    }

    $fields = json_decode($form['fields_config'], true) ?: [];
    $themeColor = htmlspecialchars($form['theme_color'] ?: '#2563eb');
    $btnText = htmlspecialchars($form['submit_button_text'] ?: 'Submit Inquiry');
    $formName = htmlspecialchars($form['name']);
    $successMsg = htmlspecialchars($form['success_message'] ?: 'Thank you! Your inquiry has been received.');
    $scriptDir = dirname($_SERVER['SCRIPT_NAME'] ?? '/api');
    $scriptDir = rtrim(str_replace('\\', '/', $scriptDir), '/');
    if (preg_match('/\.php$/i', $scriptDir)) {
        $scriptDir = dirname($scriptDir);
        $scriptDir = rtrim(str_replace('\\', '/', $scriptDir), '/');
    }
    $proto = (isset($_SERVER['HTTPS']) && ($_SERVER['HTTPS'] === 'on' || $_SERVER['HTTPS'] === 1) || isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https') ? "https" : "http";
    $apiUrl = $proto . "://" . $_SERVER['HTTP_HOST'] . $scriptDir;

    header('Content-Type: text/html; charset=utf-8');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title><?= $formName ?></title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background-color: transparent; padding: 16px; color: #1e293b; }
    .w2l-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; max-width: 540px; margin: 0 auto; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .w2l-title { font-size: 18px; font-weight: 700; margin-bottom: 6px; color: #0f172a; }
    .w2l-desc { font-size: 13px; color: #64748b; margin-bottom: 20px; }
    .w2l-group { margin-bottom: 16px; }
    .w2l-label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 6px; }
    .w2l-label span.req { color: #ef4444; margin-left: 2px; }
    .w2l-input, .w2l-textarea, .w2l-select { width: 100%; padding: 10px 12px; font-size: 13px; border: 1px solid #cbd5e1; border-radius: 8px; outline: none; transition: all 0.15s; background: #fff; }
    .w2l-input:focus, .w2l-textarea:focus { border-color: <?= $themeColor ?>; box-shadow: 0 0 0 3px rgba(37,99,235,0.15); }
    .w2l-textarea { resize: vertical; min-height: 80px; }
    .w2l-btn { width: 100%; background-color: <?= $themeColor ?>; color: #ffffff; border: none; padding: 12px; font-size: 14px; font-weight: 600; border-radius: 8px; cursor: pointer; transition: opacity 0.15s; }
    .w2l-btn:hover { opacity: 0.92; }
    .w2l-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .w2l-hp { display: none !important; }
    .w2l-success { display: none; padding: 24px; text-align: center; }
    .w2l-success-icon { width: 48px; height: 48px; background: #dcfce7; color: #16a34a; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 24px; }
    .w2l-error { color: #dc2626; font-size: 12px; margin-top: 4px; display: none; }
  </style>
</head>
<body>
  <div class="w2l-card">
    <div id="w2l-form-container">
      <h3 class="w2l-title"><?= $formName ?></h3>
      <p class="w2l-desc">Please complete the form below. Our sales team will get back to you promptly.</p>

      <form id="w2l-form" action="<?= $apiUrl ?>/web-to-lead" method="POST">
        <input type="hidden" name="form_key" value="<?= htmlspecialchars($form['form_key']) ?>">
        <!-- Anti-spam honeypot -->
        <input type="text" name="hp_check" class="w2l-hp" tabindex="-1" autocomplete="off">

        <?php foreach ($fields as $f): 
          if (isset($f['enabled']) && !$f['enabled']) continue;
          $key = htmlspecialchars($f['field_key']);
          $label = htmlspecialchars($f['label']);
          $type = htmlspecialchars($f['type'] ?? 'text');
          $req = !empty($f['required']);
        ?>
          <div class="w2l-group">
            <label class="w2l-label" for="field_<?= $key ?>">
              <?= $label ?><?= $req ? '<span class="req">*</span>' : '' ?>
            </label>
            <?php if ($type === 'textarea'): ?>
              <textarea id="field_<?= $key ?>" name="<?= $key ?>" class="w2l-textarea" <?= $req ? 'required' : '' ?> placeholder="Enter details here..."></textarea>
            <?php else: ?>
              <input type="<?= $type ?>" id="field_<?= $key ?>" name="<?= $key ?>" class="w2l-input" <?= $req ? 'required' : '' ?> placeholder="Enter <?= strtolower($label) ?>...">
            <?php endif; ?>
          </div>
        <?php endforeach; ?>

        <button type="submit" id="w2l-submit-btn" class="w2l-btn"><?= $btnText ?></button>
        <div id="w2l-general-error" class="w2l-error" style="text-align:center; margin-top:10px;"></div>
      </form>
    </div>

    <!-- Success Screen -->
    <div id="w2l-success-screen" class="w2l-success">
      <div class="w2l-success-icon">&#10003;</div>
      <h3 class="w2l-title" style="color:#16a34a;">Thank You!</h3>
      <p class="w2l-desc" style="margin-bottom:0;"><?= $successMsg ?></p>
    </div>
  </div>

  <script>
    const form = document.getElementById('w2l-form');
    const container = document.getElementById('w2l-form-container');
    const successScreen = document.getElementById('w2l-success-screen');
    const submitBtn = document.getElementById('w2l-submit-btn');
    const errorDiv = document.getElementById('w2l-general-error');

    form.addEventListener('submit', async function(e) {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.innerText = 'Submitting...';
      errorDiv.style.display = 'none';

      const formData = new FormData(form);
      const data = Object.fromEntries(formData.entries());

      try {
        const res = await fetch('<?= $apiUrl ?>/web-to-lead', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(data)
        });

        const json = await res.json();
        if (json.success) {
          if (json.redirect_url) {
            window.top.location.href = json.redirect_url;
          } else {
            container.style.display = 'none';
            successScreen.style.display = 'block';
          }
        } else {
          errorDiv.innerText = json.error || 'Failed to submit inquiry. Please try again.';
          errorDiv.style.display = 'block';
          submitBtn.disabled = false;
          submitBtn.innerText = '<?= $btnText ?>';
        }
      } catch (err) {
        errorDiv.innerText = 'Network error. Please try again later.';
        errorDiv.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.innerText = '<?= $btnText ?>';
      }
    });
  </script>
</body>
</html>
<?php
    exit;
}

// --------------------------------------------------------------------------
// 2. PUBLIC ACTION: INGEST WEB SUBMISSION (POST /api/web-to-lead)
// --------------------------------------------------------------------------
// Determine if this is a public submission by checking for form_key
$rawInput = file_get_contents('php://input');
$jsonBody = json_decode($rawInput, true) ?: [];
$formKey = trim($jsonBody['form_key'] ?? $_POST['form_key'] ?? $_GET['form_key'] ?? $_SERVER['HTTP_X_FORM_KEY'] ?? '');

if ($method === 'POST' && !empty($formKey) && ($action === '' || $action === 'submit')) {
    // 1. Fetch active form
    $stmt = $pdo->prepare("SELECT * FROM web_to_lead_forms WHERE form_key = ? AND is_active = 1 LIMIT 1");
    $stmt->execute([$formKey]);
    $form = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$form) {
        http_response_code(404);
        header('Content-Type: application/json');
        echo json_encode(["success" => false, "error" => "Invalid or inactive Web-to-Lead form key."]);
        exit;
    }

    $tenant_id = intval($form['tenant_id']);
    $data = !empty($jsonBody) ? $jsonBody : $_POST;

    // 2. Anti-spam Honeypot Check
    if (!empty($data['hp_check']) || !empty($data['website_url_hp'])) {
        // Silently accept spam bot to avoid informing the bot
        header('Content-Type: application/json');
        echo json_encode(["success" => true, "message" => $form['success_message'] ?: "Inquiry received."]);
        exit;
    }

    // 3. Extract and sanitize lead attributes
    $name = trim($data['name'] ?? trim(($data['first_name'] ?? '') . ' ' . ($data['last_name'] ?? '')));
    $email = trim($data['email'] ?? '');
    $phone = trim($data['contact_number'] ?? $data['phone'] ?? $data['mobile'] ?? '');
    $companyName = trim($data['company_name'] ?? $data['company'] ?? '');
    $remarks = trim($data['remarks'] ?? $data['message'] ?? $data['requirements'] ?? '');
    $value = isset($data['value']) ? floatval($data['value']) : (isset($data['budget']) ? floatval($data['budget']) : 0.00);

    if (empty($name)) {
        http_response_code(400);
        header('Content-Type: application/json');
        echo json_encode(["success" => false, "error" => "Name is required."]);
        exit;
    }

    if (empty($email) && empty($phone)) {
        http_response_code(400);
        header('Content-Type: application/json');
        echo json_encode(["success" => false, "error" => "Please provide either an Email Address or Contact Number."]);
        exit;
    }

    $clientIp = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? 'Unknown';
    $userAgent = $_SERVER['HTTP_USER_AGENT'] ?? 'Unknown';
    $referer = $_SERVER['HTTP_REFERER'] ?? '';

    $status = 'Success';
    $leadId = null;

    // 4. Lead Deduplication: Check if lead with matching email or phone already exists
    $existing = null;
    if (!empty($email) || !empty($phone)) {
        $dupStmt = $pdo->prepare("
            SELECT id, name, status, agent, remarks 
            FROM leads 
            WHERE tenant_id = ? AND is_deleted = 0 
              AND (
                (email IS NOT NULL AND email != '' AND email = ?) 
                OR 
                (contact_number IS NOT NULL AND contact_number != '' AND contact_number = ?)
              )
            LIMIT 1
        ");
        $dupStmt->execute([$tenant_id, $email, $phone]);
        $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);
    }

    if ($existing) {
        $leadId = intval($existing['id']);
        $status = 'Duplicate_Merged';

        // Enrich existing lead with note
        $newNote = "[Web Form Submission - {$form['name']}]: " . ($remarks ?: 'Customer re-submitted inquiry.') . ($companyName ? " (Company: {$companyName})" : '');
        $up = $pdo->prepare("
            UPDATE leads 
            SET remarks = CASE 
                WHEN remarks IS NULL OR remarks = '' THEN ? 
                ELSE CONCAT(remarks, ' | ', ?) 
            END
            WHERE id = ? AND tenant_id = ?
        ");
        $up->execute([$newNote, $newNote, $leadId, $tenant_id]);

        // Log interaction activity
        try {
            $act = $pdo->prepare("
                INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                VALUES (?, 'Web Form Engine', 'Note', ?, ?)
            ");
            $act->execute([
                $leadId,
                "Inquiry re-submitted via Web-to-Lead Form '{$form['name']}'. Referer: {$referer}",
                $tenant_id
            ]);
        } catch (Exception $e) {}
    } else {
        // 5. Create new lead
        $source = $form['lead_source'] ?: 'Website Form';
        
        // Resolve territory (form default or infer from phone/location)
        $territory = resolveLeadTerritory($pdo, $tenant_id, $form['default_territory'], $phone, $email, $remarks);

        // Assign agent (form designated or auto-route via territory/round-robin)
        $agent = ($form['assigned_agent'] && $form['assigned_agent'] !== 'Unassigned') ? $form['assigned_agent'] : 'Unassigned';
        $delegationStatus = ($agent !== 'Unassigned') ? 'Pending' : 'None';

        // Pack custom fields if any extra data submitted
        $customFields = [];
        if (!empty($companyName)) $customFields['company_name'] = $companyName;
        $customJson = !empty($customFields) ? json_encode($customFields) : null;

        // Automated lead score baseline for web forms: 50 + 15 (valid email) + 15 (valid phone) = 80 Hot
        $leadScore = 50 + (!empty($email) ? 15 : 0) + (!empty($phone) ? 15 : 0);

        $insLead = $pdo->prepare("
            INSERT INTO leads (
                tenant_id, name, email, contact_number, source, territory, status, 
                value, agent, delegation_status, remarks, lead_score, custom_fields, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'New', ?, ?, ?, ?, ?, ?, NOW())
        ");
        $insLead->execute([
            $tenant_id,
            $name,
            $email ?: null,
            $phone ?: null,
            $source,
            $territory,
            $value,
            $agent,
            $delegationStatus,
            $remarks ?: null,
            $leadScore,
            $customJson
        ]);
        $leadId = intval($pdo->lastInsertId());

        // Log initial activity
        try {
            $act = $pdo->prepare("
                INSERT INTO lead_activities (lead_id, agent_name, activity_type, details, tenant_id)
                VALUES (?, 'Web Form Engine', 'Note', ?, ?)
            ");
            $act->execute([
                $leadId,
                "Lead captured via Web-to-Lead form '{$form['name']}' from IP {$clientIp}. (Region: {$territory})",
                $tenant_id
            ]);
        } catch (Exception $e) {}

        // Auto-assign rep via Territory routing if unassigned
        if ($agent === 'Unassigned') {
            $territoryAgent = applyTerritoryAutoAssignment($pdo, $tenant_id, $leadId, $territory, 'Web Form Engine');
            if ($territoryAgent) {
                $agent = $territoryAgent;
            } elseif (function_exists('runLeadAutoAssignment')) {
                $autoAgent = runLeadAutoAssignment($leadId, $tenant_id, $pdo, 'Web Form Engine');
                if ($autoAgent) $agent = $autoAgent;
            }
        }

        // Notify assigned agent & managers
        try {
            if ($agent && $agent !== 'Unassigned') {
                $targetUid = findUserIdByAgentName($pdo, $tenant_id, $agent);
                if ($targetUid) {
                    emitInAppNotification(
                        $pdo,
                        $tenant_id,
                        $targetUid,
                        'web_lead',
                        "New Web Lead: {$name}",
                        "New web lead captured from '{$form['name']}'. Contact: " . ($email ?: $phone),
                        "/feature/leads/leads?lead_id={$leadId}",
                        'lead',
                        $leadId
                    );
                }
            }

            // Notify tenant managers
            $mgrStmt = $pdo->prepare("SELECT id FROM users WHERE (tenant_id = ? OR tenant_id IS NULL) AND role IN ('Manager', 'Admin')");
            $mgrStmt->execute([$tenant_id]);
            $mgrIds = $mgrStmt->fetchAll(PDO::FETCH_COLUMN);
            foreach ($mgrIds as $mId) {
                emitInAppNotification(
                    $pdo,
                    $tenant_id,
                    $mId,
                    'web_lead',
                    "New Web Lead Captured: {$name}",
                    "Captured via form '{$form['name']}'. Assigned to: {$agent}.",
                    "/feature/leads/leads?lead_id={$leadId}",
                    'lead',
                    $leadId
                );
            }
        } catch (Exception $e) {}

        // Dispatch Welcome Email workflow trigger if email was provided
        if (!empty($email) && function_exists('dispatchWorkflowTriggerEmail')) {
            try {
                dispatchWorkflowTriggerEmail('lead_created', [
                    'id' => $leadId,
                    'name' => $name,
                    'email' => $email,
                    'agent' => $agent,
                    'value' => $value
                ], $tenant_id, $pdo);
            } catch (Exception $e) {}
        }
    }

    // 6. Record submission log
    try {
        $insSub = $pdo->prepare("
            INSERT INTO web_to_lead_submissions (
                tenant_id, form_id, lead_id, submitted_data, ip_address, user_agent, referer, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
        ");
        $insSub->execute([
            $tenant_id,
            intval($form['id']),
            $leadId,
            json_encode($data),
            $clientIp,
            substr($userAgent, 0, 250),
            substr($referer, 0, 250),
            $status
        ]);

        // Update form submission counter
        $pdo->prepare("
            UPDATE web_to_lead_forms 
            SET submissions_count = submissions_count + 1, last_submission_at = NOW() 
            WHERE id = ?
        ")->execute([$form['id']]);
    } catch (Exception $e) {}

    // 7. Response formatting (HTML redirect or JSON)
    if (!isJsonRequest()) {
        if (!empty($form['redirect_url'])) {
            header("Location: " . $form['redirect_url']);
            exit();
        } else {
            header('Content-Type: text/html; charset=utf-8');
            echo "<div style='font-family:sans-serif; text-align:center; padding:40px;'>";
            echo "<h2 style='color:#16a34a;'>✓ Thank You!</h2>";
            echo "<p>" . htmlspecialchars($form['success_message'] ?: 'Your inquiry has been received. Our team will contact you shortly.') . "</p>";
            echo "</div>";
            exit();
        }
    }

    header('Content-Type: application/json');
    echo json_encode([
        "success" => true,
        "message" => $form['success_message'] ?: "Thank you! Your inquiry has been received.",
        "lead_id" => $leadId,
        "status" => $status,
        "redirect_url" => $form['redirect_url'] ?: null
    ]);
    exit();
}

// --------------------------------------------------------------------------
// 3. AUTHENTICATED ADMIN MANAGEMENT ROUTES
// --------------------------------------------------------------------------
$user = requireAuth();
$tenant_id = ($user['role'] === 'Superadmin' && isset($_GET['tenant_id'])) 
    ? intval($_GET['tenant_id']) 
    : intval($user['tenant_id']);

header('Content-Type: application/json');

// List Forms (GET /api/web-to-lead)
if ($method === 'GET' && ($action === '' || $action === 'forms')) {
    $stmt = $pdo->prepare("SELECT * FROM web_to_lead_forms WHERE tenant_id = ? ORDER BY id DESC");
    $stmt->execute([$tenant_id]);
    $forms = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Attach decoded JSON fields
    foreach ($forms as &$f) {
        $f['fields_config'] = json_decode($f['fields_config'], true) ?: [];
    }

    // Calculate overall stats
    $statsStmt = $pdo->prepare("
        SELECT 
            COUNT(id) as total_forms,
            SUM(submissions_count) as total_submissions
        FROM web_to_lead_forms 
        WHERE tenant_id = ?
    ");
    $statsStmt->execute([$tenant_id]);
    $stats = $statsStmt->fetch(PDO::FETCH_ASSOC);

    echo json_encode([
        "success" => true,
        "data" => $forms,
        "stats" => [
            "total_forms" => intval($stats['total_forms'] ?? 0),
            "total_submissions" => intval($stats['total_submissions'] ?? 0)
        ]
    ]);
    exit();
}

// View Submissions Log (GET /api/web-to-lead?action=submissions&form_id=...)
if ($method === 'GET' && $action === 'submissions') {
    $formId = intval($_GET['form_id'] ?? 0);
    $where = ["s.tenant_id = ?"];
    $params = [$tenant_id];

    if ($formId > 0) {
        $where[] = "s.form_id = ?";
        $params[] = $formId;
    }

    $whereClause = implode(" AND ", $where);
    $sql = "
        SELECT 
            s.*,
            f.name as form_name,
            l.name as lead_name,
            l.status as lead_status,
            l.agent as lead_agent
        FROM web_to_lead_submissions s
        JOIN web_to_lead_forms f ON s.form_id = f.id
        LEFT JOIN leads l ON s.lead_id = l.id
        WHERE {$whereClause}
        ORDER BY s.created_at DESC
        LIMIT 100
    ";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $submissions = $stmt->fetchAll(PDO::FETCH_ASSOC);

    foreach ($submissions as &$sub) {
        $sub['submitted_data'] = json_decode($sub['submitted_data'], true) ?: [];
    }

    echo json_encode(["success" => true, "data" => $submissions]);
    exit();
}

// Create or Update Form (POST /api/web-to-lead?action=save or POST /api/web-to-lead)
if ($method === 'POST') {
    requireRole(['Superadmin', 'Admin', 'Manager'], $user);

    $input = json_decode(file_get_contents('php://input'), true) ?? $_POST;
    $formId = isset($input['id']) ? intval($input['id']) : null;
    $name = trim($input['name'] ?? '');
    $leadSource = trim($input['lead_source'] ?? 'Website Form');
    $defaultTerritory = !empty($input['default_territory']) ? trim($input['default_territory']) : null;
    $assignedAgent = !empty($input['assigned_agent']) ? trim($input['assigned_agent']) : 'Unassigned';
    $fieldsConfig = isset($input['fields_config']) ? json_encode($input['fields_config']) : json_encode([]);
    $successMessage = trim($input['success_message'] ?? 'Thank you! Your inquiry has been received.');
    $redirectUrl = !empty($input['redirect_url']) ? trim($input['redirect_url']) : null;
    $submitBtnText = trim($input['submit_button_text'] ?? 'Submit Inquiry');
    $themeColor = trim($input['theme_color'] ?? '#2563eb');
    $isActive = isset($input['is_active']) ? intval($input['is_active']) : 1;

    if (empty($name)) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Form Name is required."]);
        exit();
    }

    if ($formId) {
        $up = $pdo->prepare("
            UPDATE web_to_lead_forms 
            SET name = ?, lead_source = ?, default_territory = ?, assigned_agent = ?, 
                fields_config = ?, success_message = ?, redirect_url = ?, 
                submit_button_text = ?, theme_color = ?, is_active = ?
            WHERE id = ? AND tenant_id = ?
        ");
        $up->execute([
            $name, $leadSource, $defaultTerritory, $assignedAgent,
            $fieldsConfig, $successMessage, $redirectUrl,
            $submitBtnText, $themeColor, $isActive,
            $formId, $tenant_id
        ]);
        $newId = $formId;
    } else {
        $formKey = 'w2l_' . bin2hex(random_bytes(12));
        $ins = $pdo->prepare("
            INSERT INTO web_to_lead_forms (
                tenant_id, name, form_key, lead_source, default_territory, assigned_agent, 
                fields_config, success_message, redirect_url, submit_button_text, theme_color, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $ins->execute([
            $tenant_id, $name, $formKey, $leadSource, $defaultTerritory, $assignedAgent,
            $fieldsConfig, $successMessage, $redirectUrl, $submitBtnText, $themeColor, $isActive
        ]);
        $newId = $pdo->lastInsertId();
    }

    echo json_encode([
        "success" => true,
        "message" => "Web-to-Lead form saved successfully.",
        "form_id" => $newId
    ]);
    exit();
}

// Delete Form (DELETE /api/web-to-lead?id=...)
if ($method === 'DELETE') {
    requireRole(['Superadmin', 'Admin', 'Manager'], $user);
    $formId = intval($_GET['id'] ?? 0);

    if ($formId <= 0) {
        http_response_code(400);
        echo json_encode(["success" => false, "error" => "Valid Form ID is required."]);
        exit();
    }

    $del = $pdo->prepare("DELETE FROM web_to_lead_forms WHERE id = ? AND tenant_id = ?");
    $del->execute([$formId, $tenant_id]);

    echo json_encode(["success" => true, "message" => "Web-to-Lead form deleted successfully."]);
    exit();
}

http_response_code(405);
echo json_encode(["success" => false, "error" => "Method not allowed."]);
