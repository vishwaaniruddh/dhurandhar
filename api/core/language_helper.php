<?php
// language_helper.php - Shared helpers for multi-language user preference persistence

function getSupportedLanguageCodes(): array {
    return ['en', 'hi', 'mr', 'gu', 'ar', 'pa', 'ta', 'te', 'kn', 'ml', 'mwr', 'bn'];
}

function normalizeSupportedLanguage(?string $code): string {
    $clean = strtolower(trim((string) $code));
    if (in_array($clean, getSupportedLanguageCodes(), true)) {
        return $clean;
    }
    return 'en';
}

function ensureUserPreferredLanguageColumn(PDO $pdo): void {
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;
    try {
        $stmt = $pdo->query("SHOW COLUMNS FROM `users` LIKE 'preferred_language'");
        if (!$stmt || !$stmt->fetch()) {
            $pdo->exec("ALTER TABLE `users` ADD COLUMN `preferred_language` VARCHAR(16) NOT NULL DEFAULT 'en'");
        }
    } catch (Throwable $e) {
        // Non-fatal if column already added concurrently or permissions restrict DDL
    }
}
