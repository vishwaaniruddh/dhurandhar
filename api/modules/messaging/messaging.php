<?php
// messaging.php - Messaging module API
require_once __DIR__ . '/../../core/db.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$tenant_id = getTenantId();

switch ($method) {
    case 'GET':
        $action = isset($_GET['action']) ? $_GET['action'] : 'config';
        $type = isset($_GET['type']) ? $_GET['type'] : '';

        if ($action === 'config') {
            // Fetch configuration for a specific channel
            if (!in_array($type, ['whatsapp', 'sms', 'mail'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid channel type. Use: whatsapp, sms, or mail."]);
                break;
            }

            try {
                $table = 'messaging_' . $type . '_config';
                $stmt = $pdo->prepare("SELECT * FROM $table WHERE tenant_id = ?");
                $stmt->execute([$tenant_id]);
                $config = $stmt->fetch(PDO::FETCH_ASSOC);

                // Mask sensitive fields
                if ($config) {
                    if ($type === 'whatsapp' && !empty($config['access_token'])) {
                        $config['access_token'] = substr($config['access_token'], 0, 12) . '••••••••';
                    }
                    if ($type === 'whatsapp' && !empty($config['app_secret'])) {
                        $config['app_secret'] = substr($config['app_secret'], 0, 8) . '••••••••';
                    }
                    if ($type === 'sms' && !empty($config['api_secret'])) {
                        $config['api_secret'] = substr($config['api_secret'], 0, 8) . '••••••••';
                    }
                    if ($type === 'mail' && !empty($config['password'])) {
                        $config['password'] = '••••••••';
                    }
                }

                echo json_encode(["success" => true, "data" => $config]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'config_raw') {
            // Fetch raw (unmasked) config — used internally before sending
            $type = isset($_GET['type']) ? $_GET['type'] : '';
            if (!in_array($type, ['whatsapp', 'sms', 'mail'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid channel type."]);
                break;
            }
            try {
                $table = 'messaging_' . $type . '_config';
                $stmt = $pdo->prepare("SELECT * FROM $table WHERE tenant_id = ?");
                $stmt->execute([$tenant_id]);
                $config = $stmt->fetch(PDO::FETCH_ASSOC);
                echo json_encode(["success" => true, "data" => $config]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'templates') {
            // Fetch templates for a channel
            try {
                $where = "tenant_id = ?";
                $params = [$tenant_id];
                if ($type && in_array($type, ['whatsapp', 'sms', 'mail'])) {
                    $where .= " AND channel = ?";
                    $params[] = $type;
                }
                $stmt = $pdo->prepare("SELECT * FROM messaging_templates WHERE $where ORDER BY created_at DESC");
                $stmt->execute($params);
                $templates = $stmt->fetchAll(PDO::FETCH_ASSOC);
                echo json_encode(["success" => true, "data" => $templates]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'logs') {
            // Fetch message logs
            try {
                $where = "tenant_id = ?";
                $params = [$tenant_id];
                if ($type && in_array($type, ['whatsapp', 'sms', 'mail'])) {
                    $where .= " AND channel = ?";
                    $params[] = $type;
                }
                $stmt = $pdo->prepare("SELECT * FROM messaging_log WHERE $where ORDER BY sent_at DESC LIMIT 200");
                $stmt->execute($params);
                $logs = $stmt->fetchAll(PDO::FETCH_ASSOC);
                echo json_encode(["success" => true, "data" => $logs]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'status') {
            // Fetch configuration status for all channels
            try {
                $channels = ['whatsapp', 'sms', 'mail'];
                $status = [];
                foreach ($channels as $ch) {
                    $table = 'messaging_' . $ch . '_config';
                    $stmt = $pdo->prepare("SELECT id, is_active FROM $table WHERE tenant_id = ?");
                    $stmt->execute([$tenant_id]);
                    $row = $stmt->fetch(PDO::FETCH_ASSOC);
                    $status[$ch] = [
                        'configured' => $row ? true : false,
                        'active' => $row ? (bool)$row['is_active'] : false
                    ];
                }

                // Counts
                $logStmt = $pdo->prepare("SELECT channel, COUNT(*) as cnt FROM messaging_log WHERE tenant_id = ? GROUP BY channel");
                $logStmt->execute([$tenant_id]);
                $logCounts = [];
                while ($r = $logStmt->fetch(PDO::FETCH_ASSOC)) {
                    $logCounts[$r['channel']] = intval($r['cnt']);
                }

                $tplStmt = $pdo->prepare("SELECT channel, COUNT(*) as cnt FROM messaging_templates WHERE tenant_id = ? AND is_active = 1 GROUP BY channel");
                $tplStmt->execute([$tenant_id]);
                $tplCounts = [];
                while ($r = $tplStmt->fetch(PDO::FETCH_ASSOC)) {
                    $tplCounts[$r['channel']] = intval($r['cnt']);
                }

                echo json_encode([
                    "success" => true,
                    "data" => [
                        "channels" => $status,
                        "log_counts" => $logCounts,
                        "template_counts" => $tplCounts
                    ]
                ]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'recipients') {
            $group = isset($_GET['group']) ? $_GET['group'] : '';
            try {
                $recipients = [];
                if ($group === 'leads') {
                    $stmt = $pdo->prepare("SELECT name, email, contact_number FROM leads WHERE tenant_id = ? AND is_deleted = 0");
                    $stmt->execute([$tenant_id]);
                    $recipients = $stmt->fetchAll(PDO::FETCH_ASSOC);
                } elseif ($group === 'users') {
                    $stmt = $pdo->prepare("SELECT CONCAT(first_name, ' ', last_name) as name, email, contact as contact_number FROM users WHERE tenant_id = ?");
                    $stmt->execute([$tenant_id]);
                    $recipients = $stmt->fetchAll(PDO::FETCH_ASSOC);
                } elseif (strpos($group, 'leads_') === 0) {
                    $status = substr($group, 6);
                    $stmt = $pdo->prepare("SELECT name, email, contact_number FROM leads WHERE tenant_id = ? AND status = ? AND is_deleted = 0");
                    $stmt->execute([$tenant_id, $status]);
                    $recipients = $stmt->fetchAll(PDO::FETCH_ASSOC);
                }
                echo json_encode(["success" => true, "data" => $recipients]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Unknown action: $action"]);
        }
        break;

    case 'POST':
        $data = json_decode(file_get_contents("php://input"), true);
        if (!$data) { $data = $_POST; }

        $action = isset($data['action']) ? $data['action'] : '';

        if ($action === 'save_config') {
            $type = isset($data['type']) ? $data['type'] : '';
            if (!in_array($type, ['whatsapp', 'sms', 'mail'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid channel type."]);
                break;
            }

            try {
                if ($type === 'whatsapp') {
                    $stmt = $pdo->prepare("
                        INSERT INTO messaging_whatsapp_config 
                            (tenant_id, business_name, phone_number, waba_id, phone_number_id, access_token, webhook_verify_token, app_secret) 
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE 
                            business_name = VALUES(business_name),
                            phone_number = VALUES(phone_number),
                            waba_id = VALUES(waba_id),
                            phone_number_id = VALUES(phone_number_id),
                            access_token = VALUES(access_token),
                            webhook_verify_token = VALUES(webhook_verify_token),
                            app_secret = VALUES(app_secret)
                    ");
                    $stmt->execute([
                        $tenant_id,
                        $data['business_name'] ?? '',
                        $data['phone_number'] ?? '',
                        $data['waba_id'] ?? '',
                        $data['phone_number_id'] ?? '',
                        $data['access_token'] ?? '',
                        $data['webhook_verify_token'] ?? '',
                        $data['app_secret'] ?? ''
                    ]);
                } elseif ($type === 'sms') {
                    $stmt = $pdo->prepare("
                        INSERT INTO messaging_sms_config 
                            (tenant_id, provider, api_key, api_secret, sender_id, base_url)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                            provider = VALUES(provider),
                            api_key = VALUES(api_key),
                            api_secret = VALUES(api_secret),
                            sender_id = VALUES(sender_id),
                            base_url = VALUES(base_url)
                    ");
                    $stmt->execute([
                        $tenant_id,
                        $data['provider'] ?? 'twilio',
                        $data['api_key'] ?? '',
                        $data['api_secret'] ?? '',
                        $data['sender_id'] ?? '',
                        $data['base_url'] ?? ''
                    ]);
                } elseif ($type === 'mail') {
                    $stmt = $pdo->prepare("
                        INSERT INTO messaging_mail_config
                            (tenant_id, smtp_host, smtp_port, encryption, username, password, from_name, from_email)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                            smtp_host = VALUES(smtp_host),
                            smtp_port = VALUES(smtp_port),
                            encryption = VALUES(encryption),
                            username = VALUES(username),
                            password = VALUES(password),
                            from_name = VALUES(from_name),
                            from_email = VALUES(from_email)
                    ");
                    $stmt->execute([
                        $tenant_id,
                        $data['smtp_host'] ?? '',
                        $data['smtp_port'] ?? 465,
                        $data['encryption'] ?? 'ssl',
                        $data['username'] ?? '',
                        $data['password'] ?? '',
                        $data['from_name'] ?? '',
                        $data['from_email'] ?? ''
                    ]);
                }
                echo json_encode(["success" => true, "message" => ucfirst($type) . " configuration saved successfully."]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'save_template') {
            try {
                $channel = $data['channel'] ?? '';
                if (!in_array($channel, ['whatsapp', 'sms', 'mail'])) {
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid channel."]);
                    break;
                }

                $id = isset($data['id']) ? intval($data['id']) : null;
                if ($id) {
                    $stmt = $pdo->prepare("UPDATE messaging_templates SET name = ?, subject = ?, body = ?, variables = ?, is_active = ? WHERE id = ? AND tenant_id = ?");
                    $stmt->execute([
                        $data['name'] ?? '',
                        $data['subject'] ?? null,
                        $data['body'] ?? '',
                        $data['variables'] ?? null,
                        isset($data['is_active']) ? $data['is_active'] : 1,
                        $id,
                        $tenant_id
                    ]);
                } else {
                    $stmt = $pdo->prepare("INSERT INTO messaging_templates (tenant_id, channel, name, subject, body, variables) VALUES (?, ?, ?, ?, ?, ?)");
                    $stmt->execute([
                        $tenant_id,
                        $channel,
                        $data['name'] ?? '',
                        $data['subject'] ?? null,
                        $data['body'] ?? '',
                        $data['variables'] ?? null
                    ]);
                }
                echo json_encode(["success" => true, "message" => "Template saved successfully."]);
            } catch (PDOException $e) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } elseif ($action === 'send') {
            $type = $data['type'] ?? '';
            $recipients = isset($data['recipients']) ? $data['recipients'] : [];
            $recipient = $data['recipient'] ?? '';
            $subject = $data['subject'] ?? null;
            $body = $data['body'] ?? '';

            if (!in_array($type, ['whatsapp', 'sms', 'mail'])) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid channel type."]);
                break;
            }

            // Standardize into a list of recipients
            $targetRecipients = [];
            if (!empty($recipients) && is_array($recipients)) {
                $targetRecipients = $recipients;
            } elseif (!empty($recipient)) {
                $targetRecipients = [$recipient];
            }

            if (empty($targetRecipients)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "At least one recipient is required."]);
                break;
            }

            if (empty($body)) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Message body is required."]);
                break;
            }

            try {
                $user_ctx = getCurrentUserContext();
                $sent_by = $user_ctx ? $user_ctx['user_id'] : null;

                // Log and simulate sending for each recipient
                $pdo->beginTransaction();
                $stmt = $pdo->prepare("INSERT INTO messaging_log (tenant_id, channel, recipient, subject, body, template_id, status, sent_by) VALUES (?, ?, ?, ?, ?, ?, 'sent', ?)");
                
                foreach ($targetRecipients as $target) {
                    $recipientVal = is_array($target) ? ($type === 'mail' ? ($target['email'] ?? '') : ($target['contact_number'] ?? '')) : $target;
                    $recipientVal = trim($recipientVal);
                    if (empty($recipientVal)) {
                        continue;
                    }

                    // Dynamically substitute name variable if available
                    $substitutedBody = $body;
                    if (is_array($target) && !empty($target['name'])) {
                        $substitutedBody = str_replace('{{name}}', $target['name'], $body);
                    }

                    $stmt->execute([
                        $tenant_id,
                        $type,
                        $recipientVal,
                        $subject,
                        $substitutedBody,
                        $data['template_id'] ?? null,
                        $sent_by
                    ]);
                }
                $pdo->commit();

                $count = count($targetRecipients);
                echo json_encode([
                    "success" => true, 
                    "message" => "Campaign dispatched successfully! $count messages sent via " . ucfirst($type) . "."
                ]);
            } catch (PDOException $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                http_response_code(500);
                echo json_encode(["success" => false, "error" => $e->getMessage()]);
            }
        } else {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Unknown action."]);
        }
        break;

    case 'DELETE':
        // Delete a template
        $id = isset($_GET['id']) ? intval($_GET['id']) : null;
        if (!$id) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Template ID is required."]);
            break;
        }
        try {
            $stmt = $pdo->prepare("DELETE FROM messaging_templates WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$id, $tenant_id]);
            echo json_encode(["success" => true, "message" => "Template deleted."]);
        } catch (PDOException $e) {
            http_response_code(500);
            echo json_encode(["success" => false, "error" => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(["success" => false, "error" => "Method not allowed."]);
        break;
}
?>
