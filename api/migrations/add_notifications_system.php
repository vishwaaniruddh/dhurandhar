<?php
// add_notifications_system.php - Migration to create notifications table and seed initial notifications
require_once __DIR__ . '/../core/db.php';

echo "Running Migration: Add Notifications System...\n";

try {
    // 1. Create notifications table
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NULL DEFAULT 1,
            user_id INT NOT NULL,
            type VARCHAR(50) NOT NULL DEFAULT 'system',
            title VARCHAR(255) NOT NULL,
            message TEXT NOT NULL,
            link VARCHAR(255) NULL,
            entity_type VARCHAR(50) NULL,
            entity_id INT NULL,
            is_read TINYINT(1) NOT NULL DEFAULT 0,
            read_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_notif_user_unread (tenant_id, user_id, is_read),
            INDEX idx_notif_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    ");
    echo "✓ Checked/Created 'notifications' table.\n";

    // 2. Fetch users to seed starter notifications
    $users = $pdo->query("SELECT id, COALESCE(tenant_id, 1) as tenant_id, role, first_name, last_name, email FROM users")->fetchAll(PDO::FETCH_ASSOC);

    $checkExisting = $pdo->prepare("SELECT COUNT(*) FROM notifications WHERE user_id = ?");
    $insertNotif = $pdo->prepare("
        INSERT INTO notifications (tenant_id, user_id, type, title, message, link, entity_type, entity_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");

    $sampleTemplates = [
        [
            'type' => 'lead_assigned',
            'title' => 'New Lead Assigned: Acme Corp',
            'message' => 'You have been assigned to high-value enterprise opportunity "Acme Corp" ($5,000.00).',
            'link' => '/feature/leads/table',
            'entity_type' => 'lead',
            'entity_id' => 1,
            'is_read' => 0,
            'created_at' => date('Y-m-d H:i:s', strtotime('-15 minutes'))
        ],
        [
            'type' => 'delegation_request',
            'title' => 'Delegation Request: TechFlow Solutions',
            'message' => 'Emily Davis requested to delegate deal "TechFlow Solutions" to your queue for review.',
            'link' => '/feature/leads/pipeline',
            'entity_type' => 'lead',
            'entity_id' => 2,
            'is_read' => 0,
            'created_at' => date('Y-m-d H:i:s', strtotime('-2 hours'))
        ],
        [
            'type' => 'payment_received',
            'title' => 'Payment Received: ₹45,000.00',
            'message' => 'Payment milestone was verified and recorded for deal "Global Logistics Ltd".',
            'link' => '/feature/leads/table',
            'entity_type' => 'payment',
            'entity_id' => 1,
            'is_read' => 0,
            'created_at' => date('Y-m-d H:i:s', strtotime('-5 hours'))
        ],
        [
            'type' => 'stage_change',
            'title' => 'Pipeline Advance: Closed-Won',
            'message' => 'Deal "Stark Global Technologies" advanced to Stage: Closed-Won.',
            'link' => '/feature/leads/pipeline',
            'entity_type' => 'lead',
            'entity_id' => 3,
            'is_read' => 1,
            'created_at' => date('Y-m-d H:i:s', strtotime('-1 day'))
        ],
        [
            'type' => 'overdue_task',
            'title' => 'Overdue Follow-up Task',
            'message' => 'Follow-up call with procurement director was due yesterday. Please update task status.',
            'link' => '/feature/leads/table',
            'entity_type' => 'task',
            'entity_id' => 1,
            'is_read' => 1,
            'created_at' => date('Y-m-d H:i:s', strtotime('-2 days'))
        ]
    ];

    foreach ($users as $u) {
        $checkExisting->execute([$u['id']]);
        if ((int)$checkExisting->fetchColumn() === 0) {
            foreach ($sampleTemplates as $tmpl) {
                $insertNotif->execute([
                    $u['tenant_id'],
                    $u['id'],
                    $tmpl['type'],
                    $tmpl['title'],
                    $tmpl['message'],
                    $tmpl['link'],
                    $tmpl['entity_type'],
                    $tmpl['entity_id'],
                    $tmpl['is_read'],
                    $tmpl['created_at']
                ]);
            }
        }
    }
    echo "✓ Seeded starter notifications for users.\n";

    echo "Migration completed successfully.\n";
} catch (Exception $e) {
    echo "Error running migration: " . $e->getMessage() . "\n";
    exit(1);
}

