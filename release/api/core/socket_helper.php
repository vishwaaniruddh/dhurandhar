<?php
// socket_helper.php - Shared webhook dispatcher to the Dhurandhar Socket.IO server

function getSocketServerBaseUrl(): string {
    $envUrl = getenv('SOCKET_SERVER_URL');
    if (is_string($envUrl) && trim($envUrl) !== '') {
        return rtrim(trim($envUrl), '/');
    }

    $host = $_SERVER['HTTP_HOST'] ?? ($_SERVER['SERVER_NAME'] ?? '');
    $host = strtolower(explode(':', trim((string)$host))[0]);

    if ($host === '' || $host === 'localhost' || $host === '127.0.0.1' || $host === '::1') {
        return 'http://localhost:3001';
    }

    return 'https://dhurandhar-socket.sarsspl.com';
}

function triggerSocketWebhook(string $endpoint, array $payload = []): void {
    if (!function_exists('curl_init')) {
        return;
    }

    try {
        $url = getSocketServerBaseUrl() . '/api/webhook/' . ltrim($endpoint, '/');
        $payload['secret'] = getenv('SOCKET_WEBHOOK_SECRET') ?: 'dhurandhar_webhook_secret_handshake_2026!';

        $ch = curl_init($url);
        if (!$ch) {
            return;
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode($payload),
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT => 3,
        ]);
        @curl_exec($ch);
        curl_close($ch);
    } catch (Throwable $e) {
        // Non-fatal if socket node process is unreachable or restarting
    }
}
