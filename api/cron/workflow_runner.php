<?php
// workflow_runner.php - Background CLI / Scheduled Task Runner for Automated Workflows
require_once __DIR__ . '/../core/db.php';
require_once __DIR__ . '/../modules/leads/workflow_engine.php';

$isCli = (php_sapi_name() === 'cli');

if (!$isCli) {
    header('Content-Type: application/json');
    // Basic secret token or local network protection for HTTP invocation
    $secret = $_GET['token'] ?? '';
    $expectedSecret = getenv('CRON_SECRET') ?: 'crm_workflow_secret_2026';
    if ($secret !== $expectedSecret && (!isset($_SERVER['REMOTE_ADDR']) || !in_array($_SERVER['REMOTE_ADDR'], ['127.0.0.1', '::1']))) {
        http_response_code(403);
        echo json_encode(["success" => false, "error" => "Unauthorized cron invocation."]);
        exit();
    }
}

$startTime = microtime(true);
$results = [];

try {
    $tStmt = $pdo->query("SELECT id, name FROM tenants WHERE is_deleted = 0");
    $tenants = $tStmt->fetchAll(PDO::FETCH_ASSOC);

    foreach ($tenants as $t) {
        $tid = intval($t['id']);
        $tasksCreated = executeAutoReminderWorkflows($tid, $pdo, 'Scheduled Workflow');
        $results[] = [
            "tenant_id" => $tid,
            "tenant_name" => $t['name'],
            "tasks_created" => $tasksCreated
        ];
    }

    $duration = round(microtime(true) - $startTime, 4);

    if ($isCli) {
        echo "====================================================\n";
        echo " CRM Automated Workflow Engine - Cron Run Complete\n";
        echo " Timestamp: " . date('Y-m-d H:i:s') . "\n";
        echo " Execution Time: {$duration}s\n";
        echo " Results:\n";
        foreach ($results as $res) {
            echo " - Tenant [{$res['tenant_id']}] {$res['tenant_name']}: {$res['tasks_created']} reminder task(s) created.\n";
        }
        echo "====================================================\n";
    } else {
        echo json_encode([
            "success" => true,
            "message" => "Workflow cron completed across " . count($tenants) . " tenant(s).",
            "duration_sec" => $duration,
            "results" => $results
        ]);
    }
} catch (Exception $e) {
    if ($isCli) {
        echo "CRON ERROR: " . $e->getMessage() . "\n";
    } else {
        http_response_code(500);
        echo json_encode(["success" => false, "error" => $e->getMessage()]);
    }
}

