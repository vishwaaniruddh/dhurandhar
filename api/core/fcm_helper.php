<?php
// fcm_helper.php - Zero-dependency pure PHP Firebase Cloud Messaging (HTTP v1) helper

if (!function_exists('ensureFcmTokensTable')) {
    function ensureFcmTokensTable(PDO $pdo): void {
        static $ready = false;
        if ($ready) {
            return;
        }
        $ready = true;
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `user_fcm_tokens` (
                `id` INT AUTO_INCREMENT PRIMARY KEY,
                `user_id` INT NOT NULL,
                `tenant_id` INT NOT NULL DEFAULT 1,
                `token` VARCHAR(512) NOT NULL,
                `platform` VARCHAR(24) NOT NULL DEFAULT 'android',
                `device_id` VARCHAR(128) NULL,
                `device_name` VARCHAR(128) NULL,
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY `uniq_fcm_token` (`token`),
                INDEX `idx_fcm_user` (`user_id`),
                INDEX `idx_fcm_tenant_user` (`tenant_id`, `user_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
    }
}

if (!function_exists('registerUserFcmToken')) {
    function registerUserFcmToken(
        PDO $pdo,
        int $userId,
        int $tenantId,
        string $token,
        string $platform = 'android',
        ?string $deviceId = null,
        ?string $deviceName = null
    ): bool {
        $token = trim($token);
        if ($userId <= 0 || $token === '') {
            return false;
        }
        ensureFcmTokensTable($pdo);

        // If same device previously logged into another account, replace old token owner cleanly
        $stmt = $pdo->prepare("
            INSERT INTO `user_fcm_tokens` (`user_id`, `tenant_id`, `token`, `platform`, `device_id`, `device_name`)
            VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                `user_id` = VALUES(`user_id`),
                `tenant_id` = VALUES(`tenant_id`),
                `platform` = VALUES(`platform`),
                `device_id` = COALESCE(VALUES(`device_id`), `device_id`),
                `device_name` = COALESCE(VALUES(`device_name`), `device_name`),
                `updated_at` = CURRENT_TIMESTAMP
        ");
        return $stmt->execute([
            $userId,
            max(1, $tenantId),
            $token,
            substr($platform ?: 'android', 0, 24),
            $deviceId ? substr($deviceId, 0, 128) : null,
            $deviceName ? substr($deviceName, 0, 128) : null,
        ]);
    }
}

if (!function_exists('unregisterUserFcmToken')) {
    function unregisterUserFcmToken(PDO $pdo, int $userId, string $token): void {
        $token = trim($token);
        if ($userId <= 0 || $token === '') {
            return;
        }
        ensureFcmTokensTable($pdo);
        $stmt = $pdo->prepare("DELETE FROM `user_fcm_tokens` WHERE `user_id` = ? AND `token` = ?");
        $stmt->execute([$userId, $token]);
    }
}

if (!function_exists('fcmBase64UrlEncode')) {
    function fcmBase64UrlEncode(string $data): string {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }
}

if (!function_exists('getFcmConfigAndAccessToken')) {
    function getFcmConfigAndAccessToken(): ?array {
        $serviceAccountPath = __DIR__ . '/../config/firebase-service-account.json';
        if (!file_exists($serviceAccountPath)) {
            return null;
        }

        $sa = json_decode((string)file_get_contents($serviceAccountPath), true);
        if (!is_array($sa) || empty($sa['project_id']) || empty($sa['client_email']) || empty($sa['private_key'])) {
            return null;
        }

        $cacheFile = rtrim(sys_get_temp_dir(), '/\\') . '/dhurandhar_fcm_oauth_' . md5($sa['project_id']) . '.json';
        $now = time();
        if (file_exists($cacheFile)) {
            $cached = json_decode((string)@file_get_contents($cacheFile), true);
            if (is_array($cached) && !empty($cached['access_token']) && intval($cached['expires_at'] ?? 0) > ($now + 120)) {
                return [
                    'project_id' => $sa['project_id'],
                    'access_token' => $cached['access_token'],
                ];
            }
        }

        if (!function_exists('openssl_sign') || !function_exists('curl_init')) {
            return null;
        }

        $header = fcmBase64UrlEncode(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
        $claims = fcmBase64UrlEncode(json_encode([
            'iss' => $sa['client_email'],
            'scope' => 'https://www.googleapis.com/auth/firebase.messaging',
            'aud' => $sa['token_uri'] ?? 'https://oauth2.googleapis.com/token',
            'iat' => $now,
            'exp' => $now + 3600,
        ]));
        $signingInput = $header . '.' . $claims;
        $signature = '';
        if (!@openssl_sign($signingInput, $signature, $sa['private_key'], OPENSSL_ALGO_SHA256)) {
            return null;
        }
        $jwt = $signingInput . '.' . fcmBase64UrlEncode($signature);

        $tokenUrl = $sa['token_uri'] ?? 'https://oauth2.googleapis.com/token';
        $ch = curl_init($tokenUrl);
        if (!$ch) {
            return null;
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => http_build_query([
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $jwt,
            ]),
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT => 5,
        ]);
        $resp = @curl_exec($ch);
        $code = intval(curl_getinfo($ch, CURLINFO_HTTP_CODE));
        curl_close($ch);

        if ($code !== 200 || !$resp) {
            return null;
        }
        $tokenJson = json_decode($resp, true);
        if (empty($tokenJson['access_token'])) {
            return null;
        }

        $expiresIn = intval($tokenJson['expires_in'] ?? 3600);
        @file_put_contents($cacheFile, json_encode([
            'access_token' => $tokenJson['access_token'],
            'expires_at' => $now + $expiresIn,
        ]));

        return [
            'project_id' => $sa['project_id'],
            'access_token' => $tokenJson['access_token'],
        ];
    }
}

if (!function_exists('sendFcmPushToUsers')) {
    /**
     * Dispatches high-priority data-only FCM v1 push to all registered devices for the target users.
     * Note: Android DhurandharMessagingService handles rendering heads-up/lock-screen notifications cleanly.
     */
    function sendFcmPushToUsers(PDO $pdo, array $userIds, array $dataPayload): int {
        $cleanIds = array_values(array_unique(array_filter(array_map('intval', $userIds), fn($id) => $id > 0)));
        if (empty($cleanIds) || !function_exists('curl_init')) {
            return 0;
        }

        try {
            ensureFcmTokensTable($pdo);
            $placeholders = implode(',', array_fill(0, count($cleanIds), '?'));
            $stmt = $pdo->prepare("SELECT `token` FROM `user_fcm_tokens` WHERE `user_id` IN ($placeholders)");
            $stmt->execute($cleanIds);
            $tokens = $stmt->fetchAll(PDO::FETCH_COLUMN);
            if (empty($tokens)) {
                return 0;
            }

            $auth = getFcmConfigAndAccessToken();
            if (!$auth) {
                return 0;
            }

            // FCM data values must all be strings
            $stringData = [];
            foreach ($dataPayload as $k => $v) {
                if ($v === null) continue;
                $stringData[(string)$k] = is_bool($v) ? ($v ? '1' : '0') : (string)$v;
            }

            $endpoint = 'https://fcm.googleapis.com/v1/projects/' . rawurlencode($auth['project_id']) . '/messages:send';
            $isCall = (($stringData['type'] ?? '') === 'incoming_call');
            $sent = 0;

            foreach ($tokens as $tok) {
                $body = json_encode([
                    'message' => [
                        'token' => $tok,
                        'data' => $stringData,
                        'android' => [
                            'priority' => 'HIGH',
                            'ttl' => $isCall ? '30s' : '86400s',
                        ],
                    ],
                ]);

                $ch = curl_init($endpoint);
                if (!$ch) continue;
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_POST => true,
                    CURLOPT_HTTPHEADER => [
                        'Content-Type: application/json',
                        'Authorization: Bearer ' . $auth['access_token'],
                    ],
                    CURLOPT_POSTFIELDS => $body,
                    CURLOPT_CONNECTTIMEOUT => 2,
                    CURLOPT_TIMEOUT => 4,
                ]);
                $resp = @curl_exec($ch);
                $httpCode = intval(curl_getinfo($ch, CURLINFO_HTTP_CODE));
                curl_close($ch);

                if ($httpCode >= 200 && $httpCode < 300) {
                    $sent++;
                } elseif ($httpCode === 404 || ($httpCode === 400 && is_string($resp) && stripos($resp, 'UNREGISTERED') !== false)) {
                    // Clean up expired/uninstalled app token
                    $del = $pdo->prepare("DELETE FROM `user_fcm_tokens` WHERE `token` = ?");
                    $del->execute([$tok]);
                }
            }

            return $sent;
        } catch (Throwable $e) {
            return 0;
        }
    }
}
