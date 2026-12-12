<?php
// language.php - Get or update the authenticated user's preferred UI language
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/language_helper.php';

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$token = getBearerToken();

if (!$token) {
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Unauthorized - No token provided']);
    exit();
}

$decoded = jwt_decode($token);
if (!$decoded || empty($decoded['user_id'])) {
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Unauthorized - Invalid or expired token']);
    exit();
}

$userId = intval($decoded['user_id']);
ensureUserPreferredLanguageColumn($pdo);

try {
    if ($method === 'GET') {
        $stmt = $pdo->prepare("SELECT preferred_language FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$userId]);
        $lang = $stmt->fetchColumn();
        if ($lang === false) {
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'User not found']);
            exit();
        }
        echo json_encode([
            'success' => true,
            'language' => normalizeSupportedLanguage((string) $lang),
        ]);
        exit();
    }

    if ($method === 'POST' || $method === 'PUT') {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw ?: '{}', true);
        $requested = $data['language'] ?? '';
        $clean = strtolower(trim((string) $requested));

        if (!in_array($clean, getSupportedLanguageCodes(), true)) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'error' => 'Unsupported language code.',
                'supported' => getSupportedLanguageCodes(),
            ]);
            exit();
        }

        $upd = $pdo->prepare("UPDATE users SET preferred_language = ? WHERE id = ?");
        $upd->execute([$clean, $userId]);

        echo json_encode([
            'success' => true,
            'language' => $clean,
        ]);
        exit();
    }

    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error']);
}
