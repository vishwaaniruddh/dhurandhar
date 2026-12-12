<?php
// add_lead_workflows.php - Migration to create Automated Workflow Engine tables
require_once __DIR__ . '/../core/db.php';

header('Content-Type: application/json');

try {
    // 1. Create lead_workflows table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS lead_workflows (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description VARCHAR(255) NULL,
            workflow_type ENUM('auto_reminder', 'assignment_rule', 'trigger_email') NOT NULL,
            trigger_event VARCHAR(100) NOT NULL,
            conditions_json JSON NULL,
            action_type VARCHAR(100) NOT NULL,
            action_payload JSON NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            execution_count INT NOT NULL DEFAULT 0,
            last_run_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_lw_tenant_type (tenant_id, workflow_type, is_active),
            INDEX idx_lw_trigger (tenant_id, trigger_event, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");

    // 2. Create lead_workflow_logs table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS lead_workflow_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            workflow_id INT NOT NULL,
            workflow_name VARCHAR(150) NULL,
            lead_id INT NULL,
            action_taken VARCHAR(255) NOT NULL,
            status ENUM('Success', 'Failed', 'Skipped') NOT NULL DEFAULT 'Success',
            details TEXT NULL,
            executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_lwl_tenant (tenant_id, executed_at),
            INDEX idx_lwl_workflow (workflow_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");

    // 3. Seed default 3-phase workflows for all existing tenants
    $tStmt = $pdo->query("SELECT id FROM tenants WHERE is_deleted = 0");
    $tenants = $tStmt->fetchAll(PDO::FETCH_COLUMN);
    if (empty($tenants)) {
        $tenants = [1];
    }

    $seedStmt = $pdo->prepare("
        INSERT INTO lead_workflows (tenant_id, name, description, workflow_type, trigger_event, conditions_json, action_type, action_payload, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    ");

    foreach ($tenants as $tid) {
        $chk = $pdo->prepare("SELECT COUNT(*) FROM lead_workflows WHERE tenant_id = ?");
        $chk->execute([$tid]);
        if ($chk->fetchColumn() == 0) {
            // Phase 1: Auto-Reminder
            $seedStmt->execute([
                $tid,
                "Inactivity Stale Deal Auto-Reminder",
                "Automatically creates a high-priority follow-up task for the assigned agent when a deal has no activity for 3+ days.",
                "auto_reminder",
                "inactivity_days",
                json_encode(["inactivity_days" => 3, "task_priority" => "High", "due_in_days" => 1]),
                "create_task",
                json_encode(["task_title" => "Follow up with {{name}} (No activity in {{days}} days)", "priority" => "High"])
            ]);

            // Phase 2: Round-Robin Lead Assignment
            $seedStmt->execute([
                $tid,
                "Round-Robin Auto-Assignment",
                "Automatically distributes unassigned new leads equally across all active sales associates in a circular rotation.",
                "assignment_rule",
                "lead_created",
                json_encode(["mode" => "round_robin"]),
                "assign_agent",
                json_encode(["delegation_status" => "Pending"])
            ]);

            // Phase 3: Instant Welcome Email
            $seedStmt->execute([
                $tid,
                "New Lead Instant Welcome Email",
                "Sends an automated welcome email with initial introduction upon registering a new prospect.",
                "trigger_email",
                "lead_created",
                json_encode(["send_immediate" => true]),
                "send_email",
                json_encode([
                    "subject" => "Thank you for connecting with us!",
                    "body_template" => "Hi {{name}},\n\nThank you for reaching out to us. We have received your inquiry and our dedicated product specialist will review your requirements and reach out to you within 24 hours.\n\nWarm regards,\nSales & Client Solutions Team"
                ])
            ]);

            // Phase 3: Closed-Won Congratulatory Email
            $seedStmt->execute([
                $tid,
                "Closed-Won Welcome & Onboarding Email",
                "Sends a congratulatory welcome and onboarding message to client as soon as deal reaches Closed-Won.",
                "trigger_email",
                "lead_won",
                json_encode(["send_immediate" => true]),
                "send_email",
                json_encode([
                    "subject" => "Welcome aboard! Let's get started",
                    "body_template" => "Dear {{name}},\n\nCongratulations and welcome aboard! We are thrilled to partner with your organization. Our onboarding team is preparing your welcome kit and next steps.\n\nWarm regards,\nCustomer Success Team"
                ])
            ]);
        }
    }

    echo json_encode([
        "success" => true,
        "message" => "Automated Workflow Engine tables (lead_workflows, lead_workflow_logs) created and initialized successfully."
    ]);
} catch (Exception $e) {
    echo json_encode([
        "success" => false,
        "error" => $e->getMessage()
    ]);
}

