<?php
// app_releases.php - Mobile APK Release Hosting, Chunked Upload, and In-App Update Version API
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/auth_middleware.php';
require_once __DIR__ . '/../../core/app_notices.php';
require_once __DIR__ . '/../../core/device_security.php';

function ensureAppReleasesTable(PDO $pdo): void {
    static $ready = false;
    if ($ready) {
        return;
    }
    $ready = true;
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `mobile_app_releases` (
            `id` INT AUTO_INCREMENT PRIMARY KEY,
            `platform` VARCHAR(20) NOT NULL DEFAULT 'android',
            `version_code` INT NOT NULL,
            `version_name` VARCHAR(32) NOT NULL,
            `min_supported_version_code` INT NOT NULL DEFAULT 1,
            `force_update` TINYINT(1) NOT NULL DEFAULT 0,
            `is_active` TINYINT(1) NOT NULL DEFAULT 1,
            `apk_url` VARCHAR(512) NOT NULL,
            `file_path` VARCHAR(512) NULL,
            `file_name` VARCHAR(255) NULL,
            `file_size_bytes` BIGINT NULL,
            `sha256` VARCHAR(64) NULL,
            `release_notes` TEXT NULL,
            `uploaded_by` INT NULL,
            `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX `idx_releases_platform_active` (`platform`, `is_active`, `version_code`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ");
}

function getReleaseUploadDir(): string {
    $dir = __DIR__ . '/../../uploads/releases';
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    $htaccessPath = $dir . '/.htaccess';
    $desiredHtaccess = "<FilesMatch \"\\.(php|php[0-9]|phtml|phar|cgi|pl)$\">\n"
                     . "  Require all denied\n"
                     . "</FilesMatch>\n"
                     . "<IfModule mod_mime.c>\n"
                     . "  AddType application/vnd.android.package-archive .apk\n"
                     . "</IfModule>\n"
                     . "<IfModule mod_headers.c>\n"
                     . "  <FilesMatch \"\\.apk$\">\n"
                     . "    Header set Cache-Control \"no-cache, no-store, must-revalidate\"\n"
                     . "    Header set Pragma \"no-cache\"\n"
                     . "    Header set Expires \"0\"\n"
                     . "  </FilesMatch>\n"
                     . "</IfModule>\n";
    if (!file_exists($htaccessPath) || stripos((string)@file_get_contents($htaccessPath), 'Cache-Control') === false) {
        @file_put_contents($htaccessPath, $desiredHtaccess);
    }
    return $dir;
}

function getApiBaseOriginAndPrefix(): string {
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $hostOnly = explode(':', $host)[0];
    $proto = 'http';
    if (
        (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
        (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower($_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') ||
        (isset($_SERVER['HTTP_X_FORWARDED_SSL']) && strtolower($_SERVER['HTTP_X_FORWARDED_SSL']) === 'on') ||
        (isset($_SERVER['HTTP_CF_VISITOR']) && stripos($_SERVER['HTTP_CF_VISITOR'], 'https') !== false) ||
        (isset($_SERVER['SERVER_PORT']) && intval($_SERVER['SERVER_PORT']) === 443) ||
        in_array($hostOnly, ['workforce.sarsspl.com', 'workforce-dev.sarsspl.com'], true)
    ) {
        $proto = 'https';
    }
    $scriptName = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/api/index.php');
    $apiPrefix = rtrim(dirname($scriptName), '/');
    return $proto . '://' . $host . $apiPrefix;
}

function resolveReleaseApkUrl(?string $rawUrlOrPath): string {
    $val = trim((string)($rawUrlOrPath ?? ''));
    if ($val === '') {
        return '';
    }
    if (preg_match('#^https?://#i', $val)) {
        return $val;
    }
    $clean = ltrim(str_replace('\\', '/', $val), '/');
    return getApiBaseOriginAndPrefix() . '/' . $clean;
}

function formatReleaseRow(array $row): array {
    $resolvedUrl = resolveReleaseApkUrl($row['apk_url'] ?: ($row['file_path'] ?? ''));
    return [
        'id' => intval($row['id']),
        'platform' => $row['platform'] ?: 'android',
        'version_code' => intval($row['version_code']),
        'version_name' => (string)$row['version_name'],
        'min_supported_version_code' => intval($row['min_supported_version_code'] ?? 1),
        'force_update' => intval($row['force_update'] ?? 0) === 1,
        'is_active' => intval($row['is_active'] ?? 1) === 1,
        'apk_url' => $resolvedUrl,
        'raw_apk_url' => (string)($row['apk_url'] ?? ''),
        'file_path' => $row['file_path'] ?? null,
        'file_name' => $row['file_name'] ?? null,
        'file_size_bytes' => $row['file_size_bytes'] !== null ? intval($row['file_size_bytes']) : null,
        'sha256' => $row['sha256'] ?? null,
        'release_notes' => $row['release_notes'] ?? '',
        'uploaded_by' => $row['uploaded_by'] !== null ? intval($row['uploaded_by']) : null,
        'created_at' => $row['created_at'] ?? null,
        'updated_at' => $row['updated_at'] ?? null,
    ];
}

function parseIniBytes(string $val): int {
    $val = trim($val);
    if ($val === '') return 0;
    $unit = strtolower($val[strlen($val) - 1]);
    $num = intval($val);
    switch ($unit) {
        case 'g': $num *= 1024;
        case 'm': $num *= 1024;
        case 'k': $num *= 1024;
    }
    return $num;
}

function cleanupDirectoryRecursive(string $dir): void {
    if (!is_dir($dir)) return;
    $items = @scandir($dir);
    if ($items === false) return;
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') continue;
        $full = $dir . '/' . $item;
        if (is_dir($full)) {
            cleanupDirectoryRecursive($full);
        } else {
            @unlink($full);
        }
    }
    @rmdir($dir);
}

function buildUniqueArchiveApkName(string $uploadDir, ?array $relRow, ?string $fallbackStamp = null): string {
    $rawVer = $relRow ? trim((string)($relRow['version_name'] ?? '')) : '';
    $safeVer = preg_replace('/[^a-zA-Z0-9._-]/', '_', $rawVer);
    $verCode = $relRow ? intval($relRow['version_code'] ?? 0) : 0;

    if ($safeVer !== '') {
        $candidate = 'dhurandhar_' . $safeVer . '.apk';
        if (!file_exists($uploadDir . '/' . $candidate)) {
            return $candidate;
        }
        if ($verCode > 0) {
            $withBuild = 'dhurandhar_' . $safeVer . '_b' . $verCode . '.apk';
            if (!file_exists($uploadDir . '/' . $withBuild)) {
                return $withBuild;
            }
        }
    } elseif ($verCode > 0) {
        $candidate = 'dhurandhar_b' . $verCode . '.apk';
        if (!file_exists($uploadDir . '/' . $candidate)) {
            return $candidate;
        }
    }

    $stamp = $fallbackStamp ?: date('Ymd_His');
    $base = $safeVer !== '' ? ('dhurandhar_' . $safeVer . '_' . $stamp) : ('dhurandhar_' . $stamp);
    $candidate = $base . '.apk';
    $counter = 1;
    while (file_exists($uploadDir . '/' . $candidate)) {
        $candidate = $base . '_' . $counter . '.apk';
        $counter++;
    }
    return $candidate;
}

function archiveExistingReleaseApk(PDO $pdo, string $uploadDir, string $relPath = 'uploads/releases/dhurandhar.apk'): ?array {
    $relPath = ltrim(str_replace('\\', '/', $relPath), '/');
    $fullPath = $uploadDir . '/' . basename($relPath);
    if (!is_file($fullPath)) {
        return null;
    }

    $stmt = $pdo->prepare("
        SELECT id, version_code, version_name, apk_url, file_path
        FROM mobile_app_releases
        WHERE file_path = ?
           OR apk_url = ?
           OR apk_url LIKE ?
        ORDER BY is_active DESC, version_code DESC, id DESC
        LIMIT 1
    ");
    $stmt->execute([$relPath, $relPath, '%/' . $relPath]);
    $prevRow = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;

    $mtime = @filemtime($fullPath) ?: time();
    $archiveName = buildUniqueArchiveApkName($uploadDir, $prevRow, date('Ymd_His', $mtime));
    $archiveFullPath = $uploadDir . '/' . $archiveName;
    $archiveRelPath = 'uploads/releases/' . $archiveName;

    if (!@rename($fullPath, $archiveFullPath)) {
        return null;
    }

    $upd = $pdo->prepare("
        UPDATE mobile_app_releases
        SET apk_url = CASE
                WHEN apk_url = ? OR apk_url LIKE ? OR apk_url = '' OR apk_url IS NULL
                THEN ?
                ELSE apk_url
            END,
            file_path = ?,
            file_name = ?
        WHERE file_path = ?
           OR apk_url = ?
           OR apk_url LIKE ?
    ");
    $upd->execute([
        $relPath,
        '%/' . $relPath,
        $archiveRelPath,
        $archiveRelPath,
        $archiveName,
        $relPath,
        $relPath,
        '%/' . $relPath,
    ]);

    return [
        'previous_file' => basename($relPath),
        'archived_file_name' => $archiveName,
        'archived_file_path' => $archiveRelPath,
        'archived_apk_url' => resolveReleaseApkUrl($archiveRelPath),
    ];
}

/**
 * Pure-PHP parser for compiled AndroidManifest.xml (AXML) inside a .apk zip archive.
 * Extracts the exact baked-in versionCode and versionName without requiring aapt2.
 */
function parseApkManifestMetadata(string $apkFullPath): ?array {
    if (!is_file($apkFullPath) || !class_exists('ZipArchive')) {
        return null;
    }
    $zip = new ZipArchive();
    if ($zip->open($apkFullPath) !== true) {
        return null;
    }
    $bin = $zip->getFromName('AndroidManifest.xml');
    $zip->close();
    if (!is_string($bin) || strlen($bin) < 24) {
        return null;
    }

    $hdr = unpack('vtype/vhdrSize/VfileSize', substr($bin, 0, 8));
    if (!$hdr || intval($hdr['type']) !== 0x0003) {
        return null;
    }

    $len = strlen($bin);
    $offset = intval($hdr['hdrSize']);
    $strings = [];
    $resIds = [];

    $readU16 = function (int $pos) use (&$bin, $len): int {
        if ($pos + 2 > $len) return 0;
        $u = unpack('vval', substr($bin, $pos, 2));
        return $u ? intval($u['val']) : 0;
    };
    $readU32 = function (int $pos) use (&$bin, $len): int {
        if ($pos + 4 > $len) return 0;
        $u = unpack('Vval', substr($bin, $pos, 4));
        return $u ? intval($u['val']) : 0;
    };

    while ($offset + 8 <= $len) {
        $cType = $readU16($offset);
        $cHdrSize = $readU16($offset + 2);
        $cSize = $readU32($offset + 4);
        if ($cSize < 8 || $offset + $cSize > $len) {
            break;
        }

        if ($cType === 0x0001 && empty($strings)) {
            $strCount = $readU32($offset + 8);
            $flags = $readU32($offset + 16);
            $stringsStart = $readU32($offset + 20);
            $isUtf8 = ($flags & 0x100) !== 0;
            $offsetsBase = $offset + $cHdrSize;
            $poolBase = $offset + $stringsStart;

            for ($i = 0; $i < $strCount; $i++) {
                $strOff = $readU32($offsetsBase + ($i * 4));
                $p = $poolBase + $strOff;
                if ($p >= $len) {
                    $strings[$i] = '';
                    continue;
                }
                if ($isUtf8) {
                    $b = ord($bin[$p++]);
                    if (($b & 0x80) !== 0 && $p < $len) $p++;
                    $byteLen = ord($bin[$p++]);
                    if (($byteLen & 0x80) !== 0 && $p < $len) {
                        $byteLen = (($byteLen & 0x7f) << 8) | ord($bin[$p++]);
                    }
                    $strings[$i] = ($p + $byteLen <= $len) ? substr($bin, $p, $byteLen) : '';
                } else {
                    $charLen = $readU16($p);
                    $p += 2;
                    if (($charLen & 0x8000) !== 0) {
                        $low = $readU16($p);
                        $p += 2;
                        $charLen = (($charLen & 0x7fff) << 16) | $low;
                    }
                    $byteLen = $charLen * 2;
                    $raw16 = ($p + $byteLen <= $len) ? substr($bin, $p, $byteLen) : '';
                    if ($raw16 === '') {
                        $strings[$i] = '';
                    } elseif (function_exists('mb_convert_encoding')) {
                        $strings[$i] = mb_convert_encoding($raw16, 'UTF-8', 'UTF-16LE');
                    } elseif (function_exists('iconv')) {
                        $strings[$i] = (string)@iconv('UTF-16LE', 'UTF-8//IGNORE', $raw16);
                    } else {
                        $strings[$i] = preg_replace('/\x00/', '', $raw16);
                    }
                }
            }
        } elseif ($cType === 0x0180 && empty($resIds)) {
            $count = intval(($cSize - $cHdrSize) / 4);
            $base = $offset + $cHdrSize;
            for ($i = 0; $i < $count; $i++) {
                $resIds[$i] = $readU32($base + ($i * 4));
            }
        } elseif ($cType === 0x0102 && $offset + 36 <= $offset + $cSize) {
            $elemNameIdx = $readU32($offset + 20);
            $elemName = $strings[$elemNameIdx] ?? '';
            if ($elemName === 'manifest') {
                $attrStart = $readU16($offset + 24);
                $attrSize = max(20, $readU16($offset + 26));
                $attrCount = $readU16($offset + 28);
                // attrStart is relative to the end of node header (offset + cHdrSize)
                $attrsBase = $offset + $cHdrSize + $attrStart;
                if ($attrsBase + ($attrCount * $attrSize) > $offset + $cSize) {
                    // Fallback standard offset (36 bytes from start-tag chunk start)
                    $attrsBase = $offset + 36;
                }

                $foundCode = null;
                $foundName = null;
                for ($a = 0; $a < $attrCount; $a++) {
                    $ap = $attrsBase + ($a * $attrSize);
                    if ($ap + 20 > $offset + $cSize) break;
                    $nameIdx = $readU32($ap + 4);
                    $rawValIdx = $readU32($ap + 8);
                    $dataType = ($ap + 15 < $len) ? ord($bin[$ap + 15]) : 0;
                    $dataVal = $readU32($ap + 16);

                    $resId = $resIds[$nameIdx] ?? 0;
                    $attrName = $strings[$nameIdx] ?? '';
                    if ($resId === 0x0101021b || $attrName === 'versionCode') {
                        if ($dataType === 0x10 || $dataType === 0x11) {
                            $foundCode = $dataVal;
                        }
                    } elseif ($resId === 0x0101021c || $attrName === 'versionName') {
                        if ($dataType === 0x03 && isset($strings[$dataVal])) {
                            $foundName = $strings[$dataVal];
                        } elseif ($rawValIdx !== 0xFFFFFFFF && isset($strings[$rawValIdx])) {
                            $foundName = $strings[$rawValIdx];
                        }
                    }
                }

                if ($foundCode !== null || $foundName !== null) {
                    return [
                        'version_code' => $foundCode !== null ? intval($foundCode) : null,
                        'version_name' => $foundName !== null ? trim((string)$foundName) : null,
                    ];
                }
            }
        }

        $offset += $cSize;
    }

    return null;
}

function fetchUserAppVersionsReport(PDO $pdo, array $releases, int $scopeTenantId = 0): array {
    ensureDeviceSecurityTables($pdo);

    $latestActiveRelease = null;
    $versionCodeByName = [];
    foreach ($releases as $rel) {
        $vName = trim((string)($rel['version_name'] ?? ''));
        $vCode = intval($rel['version_code'] ?? 0);
        if ($vName !== '' && $vCode > 0 && !isset($versionCodeByName[$vName])) {
            $versionCodeByName[$vName] = $vCode;
        }
        if ($latestActiveRelease === null && !empty($rel['is_active']) && ($rel['platform'] ?? 'android') === 'android') {
            $latestActiveRelease = $rel;
        }
    }
    $latestVerName = $latestActiveRelease ? trim((string)($latestActiveRelease['version_name'] ?? '')) : '';

    $sql = "
        SELECT ud.id, ud.user_id, ud.tenant_id, ud.device_id, ud.device_name, ud.device_brand, ud.device_model,
               ud.os_name, ud.os_version, ud.app_version, ud.status, ud.is_primary, ud.last_ip,
               ud.first_seen_at, ud.last_seen_at,
               u.first_name, u.last_name, u.email, u.role, COALESCE(u.is_active, 1) AS user_active,
               COALESCE(NULLIF(t.name, ''), CASE WHEN u.tenant_id = 0 OR u.role = 'Superadmin' THEN 'System / Platform' ELSE CONCAT('Tenant #', ud.tenant_id) END) AS tenant_name
        FROM user_devices ud
        INNER JOIN users u ON u.id = ud.user_id
        LEFT JOIN tenants t ON t.id = COALESCE(NULLIF(u.tenant_id, 0), ud.tenant_id)
        WHERE COALESCE(ud.status, 'approved') <> 'unbound'
    ";
    $params = [];
    if ($scopeTenantId > 0) {
        $sql .= " AND (u.tenant_id = ? OR ud.tenant_id = ?) ";
        $params[] = $scopeTenantId;
        $params[] = $scopeTenantId;
    }
    $sql .= " ORDER BY (ud.status = 'approved') DESC, ud.last_seen_at DESC, ud.id DESC ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rawRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $summaryBuckets = [];
    $outdatedUsersCount = 0;
    $latestUsersCount = 0;
    $unknownUsersCount = 0;
    $seenUsersForSummary = [];

    $items = [];
    foreach ($rawRows as $r) {
        $uid = intval($r['user_id']);
        $appVer = trim((string)($r['app_version'] ?? ''));
        $matchedCode = ($appVer !== '' && isset($versionCodeByName[$appVer])) ? $versionCodeByName[$appVer] : null;

        $versionStatus = 'unknown';
        if ($appVer !== '' && $latestVerName !== '') {
            $cleanUserVer = ltrim($appVer, 'vV ');
            $cleanLatestVer = ltrim($latestVerName, 'vV ');
            $versionStatus = version_compare($cleanUserVer, $cleanLatestVer, '>=') ? 'latest' : 'outdated';
        } elseif ($appVer !== '') {
            $versionStatus = 'recorded';
        }

        if (!isset($seenUsersForSummary[$uid]) && ($r['status'] ?? '') === 'approved') {
            $seenUsersForSummary[$uid] = true;
            $bucketKey = $appVer !== '' ? $appVer : 'Unknown';
            if (!isset($summaryBuckets[$bucketKey])) {
                $summaryBuckets[$bucketKey] = [
                    'app_version' => $bucketKey,
                    'version_code' => $matchedCode,
                    'user_count' => 0,
                    'is_latest' => $versionStatus === 'latest',
                ];
            }
            $summaryBuckets[$bucketKey]['user_count']++;
            if ($versionStatus === 'latest') $latestUsersCount++;
            elseif ($versionStatus === 'outdated') $outdatedUsersCount++;
            else $unknownUsersCount++;
        }

        $items[] = [
            'id' => intval($r['id']),
            'user_id' => $uid,
            'full_name' => trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? '')) ?: ($r['email'] ?? "User #{$uid}"),
            'email' => (string)($r['email'] ?? ''),
            'role' => (string)($r['role'] ?? ''),
            'user_active' => intval($r['user_active']) === 1,
            'tenant_id' => intval($r['tenant_id'] ?? 0),
            'tenant_name' => (string)($r['tenant_name'] ?? ''),
            'device_id' => (string)($r['device_id'] ?? ''),
            'short_device_id' => getShortDeviceId((string)($r['device_id'] ?? '')),
            'device_name' => (string)($r['device_name'] ?? ''),
            'device_label' => formatDeviceLabel($r['device_name'], $r['device_id']),
            'os_name' => (string)($r['os_name'] ?? ''),
            'os_version' => (string)($r['os_version'] ?? ''),
            'app_version' => $appVer !== '' ? $appVer : null,
            'version_code' => $matchedCode,
            'version_status' => $versionStatus,
            'device_status' => (string)($r['status'] ?? 'approved'),
            'device_status_label' => getDeviceStatusLabel($r['status'] ?? 'approved'),
            'is_primary' => intval($r['is_primary'] ?? 0) === 1,
            'last_ip' => (string)($r['last_ip'] ?? ''),
            'first_seen_at' => $r['first_seen_at'] ?? null,
            'last_seen_at' => $r['last_seen_at'] ?? null,
        ];
    }

    $summaryList = array_values($summaryBuckets);
    usort($summaryList, function ($a, $b) {
        if ($a['app_version'] === 'Unknown') return 1;
        if ($b['app_version'] === 'Unknown') return -1;
        return version_compare(ltrim($b['app_version'], 'vV '), ltrim($a['app_version'], 'vV '));
    });

    return [
        'latest_version_name' => $latestVerName ?: null,
        'latest_version_code' => $latestActiveRelease ? intval($latestActiveRelease['version_code']) : null,
        'total_devices' => count($items),
        'total_users' => count($seenUsersForSummary),
        'latest_users' => $latestUsersCount,
        'outdated_users' => $outdatedUsersCount,
        'unknown_users' => $unknownUsersCount,
        'version_summary' => $summaryList,
        'devices' => $items,
    ];
}

function archiveLegacyAppReleaseApks(PDO $pdo, string $uploadDir): void {
    // Also convert older legacy timestamped uploads (e.g. app-release_20261211_182959.apk) to dhurandhar_{version}.apk
    $stmt = $pdo->query("
        SELECT DISTINCT file_path
        FROM mobile_app_releases
        WHERE file_path LIKE 'uploads/releases/app-release%'
          AND file_path <> 'uploads/releases/dhurandhar.apk'
    ");
    $paths = $stmt ? $stmt->fetchAll(PDO::FETCH_COLUMN) : [];
    if (!is_array($paths)) return;
    foreach ($paths as $legacyRelPath) {
        if ($legacyRelPath) {
            archiveExistingReleaseApk($pdo, $uploadDir, (string)$legacyRelPath);
        }
    }
}

try {
    ensureAppReleasesTable($pdo);

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $action = $_GET['action'] ?? '';
    $gatewayRoute = isset($route) ? $route : '';

    // 1. Direct APK download stream (optional fallback URL)
    if ($method === 'GET' && $action === 'download') {
        $id = intval($_GET['id'] ?? 0);
        if ($id > 0) {
            $stmt = $pdo->prepare("SELECT * FROM mobile_app_releases WHERE id = ? LIMIT 1");
            $stmt->execute([$id]);
        } else {
            $platform = $_GET['platform'] ?? 'android';
            $stmt = $pdo->prepare("SELECT * FROM mobile_app_releases WHERE platform = ? AND is_active = 1 ORDER BY version_code DESC, id DESC LIMIT 1");
            $stmt->execute([$platform]);
        }
        $rel = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$rel || empty($rel['file_path'])) {
            http_response_code(404);
            header('Content-Type: application/json');
            echo json_encode(["success" => false, "error" => "APK file not found."]);
            exit();
        }
        $fullPath = realpath(__DIR__ . '/../../' . ltrim($rel['file_path'], '/'));
        $allowedRoot = realpath(getReleaseUploadDir());
        if (!$fullPath || !$allowedRoot || strpos($fullPath, $allowedRoot) !== 0 || !is_file($fullPath)) {
            http_response_code(404);
            header('Content-Type: application/json');
            echo json_encode(["success" => false, "error" => "APK missing from server storage."]);
            exit();
        }
        $fileName = $rel['file_name'] ?: basename($fullPath);
        header('Content-Description: File Transfer');
        header('Content-Type: application/vnd.android.package-archive');
        header('Content-Disposition: attachment; filename="' . basename($fileName) . '"');
        header('Content-Length: ' . filesize($fullPath));
        header('Cache-Control: no-cache, must-revalidate');
        readfile($fullPath);
        exit();
    }

    header('Content-Type: application/json');

    // 2. Public App Version Check (exempt from tenant/session blocking so mobile can check anytime)
    if ($method === 'GET' && ($gatewayRoute === 'app-version' || $action === 'check')) {
        $platform = strtolower(trim($_GET['platform'] ?? 'android'));
        $currentCode = intval($_GET['current_version_code'] ?? 0);

        $stmt = $pdo->prepare("
            SELECT * FROM mobile_app_releases
            WHERE platform = ? AND is_active = 1
            ORDER BY version_code DESC, id DESC
            LIMIT 1
        ");
        $stmt->execute([$platform]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            echo json_encode([
                "success" => true,
                "data" => null,
                "update_available" => false,
                "must_update" => false,
            ]);
            exit();
        }

        $formatted = formatReleaseRow($row);
        // Never report an update if the APK file on disk does not actually have a newer compiled versionCode
        $effectiveReleaseCode = intval($formatted['version_code']);
        if (!empty($formatted['file_path']) && strpos($formatted['file_path'], 'uploads/releases/') === 0) {
            $diskFull = __DIR__ . '/../../' . ltrim($formatted['file_path'], '/');
            if (is_file($diskFull)) {
                $diskMeta = parseApkManifestMetadata($diskFull);
                if ($diskMeta && !empty($diskMeta['version_code'])) {
                    $effectiveReleaseCode = intval($diskMeta['version_code']);
                    $formatted['version_code'] = $effectiveReleaseCode;
                    if (!empty($diskMeta['version_name'])) {
                        $formatted['version_name'] = (string)$diskMeta['version_name'];
                    }
                }
            }
        }
        $updateAvailable = $currentCode > 0 ? ($effectiveReleaseCode > $currentCode) : false;
        $mustUpdate = $updateAvailable && (
            $formatted['force_update'] ||
            ($currentCode > 0 && $currentCode < $formatted['min_supported_version_code'])
        );

        $formatted['update_available'] = $updateAvailable;
        $formatted['must_update'] = $mustUpdate;
        $formatted['download_endpoint'] = getApiBaseOriginAndPrefix() . '/app-version?action=download&id=' . $formatted['id'];

        echo json_encode([
            "success" => true,
            "data" => $formatted,
            "update_available" => $updateAvailable,
            "must_update" => $mustUpdate,
        ]);
        exit();
    }

    if ($method === 'GET' && $action === 'user_versions') {
        $viewer = requireRole(['Superadmin', 'Admin']);
        $isViewerSuper = (($viewer['role'] ?? '') === 'Superadmin');
        $scopeTid = $isViewerSuper ? intval($_GET['tenant_id'] ?? 0) : intval($viewer['tenant_id'] ?? 0);

        $relStmt = $pdo->query("SELECT * FROM mobile_app_releases ORDER BY version_code DESC, id DESC");
        $relRows = $relStmt->fetchAll(PDO::FETCH_ASSOC);
        $formattedRels = array_map('formatReleaseRow', $relRows);

        echo json_encode([
            "success" => true,
            "data" => fetchUserAppVersionsReport($pdo, $formattedRels, $scopeTid),
        ]);
        exit();
    }

    // All remaining endpoints require Superadmin authentication
    $user = requireRole(['Superadmin']);

    if ($method === 'GET') {
        $stmt = $pdo->query("SELECT * FROM mobile_app_releases ORDER BY version_code DESC, id DESC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $releases = array_map('formatReleaseRow', $rows);
        $userVersionsReport = fetchUserAppVersionsReport($pdo, $releases, 0);

        $uploadDir = getReleaseUploadDir();
        $diskFiles = [];
        $entries = @scandir($uploadDir);
        if (is_array($entries)) {
            foreach ($entries as $entry) {
                if ($entry === '.' || $entry === '..' || $entry[0] === '.') continue;
                $full = $uploadDir . '/' . $entry;
                if (is_file($full) && strtolower(pathinfo($entry, PATHINFO_EXTENSION)) === 'apk') {
                    $relPath = 'uploads/releases/' . $entry;
                    $meta = parseApkManifestMetadata($full);
                    $diskFiles[] = [
                        'file_name' => $entry,
                        'file_path' => $relPath,
                        'apk_url' => resolveReleaseApkUrl($relPath),
                        'file_size_bytes' => filesize($full),
                        'modified_at' => date('Y-m-d H:i:s', filemtime($full)),
                        'detected_version_code' => $meta['version_code'] ?? null,
                        'detected_version_name' => $meta['version_name'] ?? null,
                    ];
                }
            }
        }

        $maxVersionCode = 1;
        foreach ($releases as $r) {
            if ($r['version_code'] > $maxVersionCode) {
                $maxVersionCode = $r['version_code'];
            }
        }

        $uploadMax = parseIniBytes((string)ini_get('upload_max_filesize'));
        $postMax = parseIniBytes((string)ini_get('post_max_size'));
        $limitCandidates = array_filter([$uploadMax, $postMax], function ($v) { return $v > 0; });
        $effectiveMax = !empty($limitCandidates) ? min($limitCandidates) : (2 * 1024 * 1024);
        // Keep chunks strictly <= 1.5 MB so even default 2M PHP servers accept every slice
        $recommendedChunk = max(512 * 1024, min(2 * 1024 * 1024, intval($effectiveMax * 0.7)));

        echo json_encode([
            "success" => true,
            "data" => [
                "releases" => $releases,
                "disk_apks" => $diskFiles,
                "user_versions" => $userVersionsReport,
                "permanent_apk_url" => resolveReleaseApkUrl('uploads/releases/dhurandhar.apk'),
                "suggested_next_version_code" => $maxVersionCode + 1,
                "server_limits" => [
                    "upload_max_filesize" => ini_get('upload_max_filesize'),
                    "post_max_size" => ini_get('post_max_size'),
                    "recommended_chunk_bytes" => $recommendedChunk,
                ],
            ],
        ]);
        exit();
    }

    if ($method === 'POST') {
        // Chunked APK Upload Handler
        if ($action === 'upload_chunk') {
            $uploadId = preg_replace('/[^a-zA-Z0-9_-]/', '', $_POST['upload_id'] ?? ($_GET['upload_id'] ?? ''));
            $chunkIndex = intval($_POST['chunk_index'] ?? ($_GET['chunk_index'] ?? -1));
            $totalChunks = intval($_POST['total_chunks'] ?? ($_GET['total_chunks'] ?? 0));
            $origFileName = basename($_POST['file_name'] ?? ($_GET['file_name'] ?? 'app-release.apk'));

            if ($uploadId === '' || $chunkIndex < 0 || $totalChunks <= 0 || $chunkIndex >= $totalChunks) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Invalid upload chunk metadata."]);
                exit();
            }

            if (strtolower(pathinfo($origFileName, PATHINFO_EXTENSION)) !== 'apk') {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Only .apk files are allowed."]);
                exit();
            }

            if (!isset($_FILES['chunk']) || $_FILES['chunk']['error'] !== UPLOAD_ERR_OK) {
                $errCode = $_FILES['chunk']['error'] ?? 'missing';
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Chunk upload failed (error code: $errCode)."]);
                exit();
            }

            $uploadDir = getReleaseUploadDir();
            $tmpJobDir = $uploadDir . '/.tmp/' . $uploadId;
            if (!is_dir($tmpJobDir)) {
                mkdir($tmpJobDir, 0775, true);
            }

            $partPath = $tmpJobDir . '/part_' . str_pad((string)$chunkIndex, 6, '0', STR_PAD_LEFT);
            if (!move_uploaded_file($_FILES['chunk']['tmp_name'], $partPath)) {
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Could not save uploaded chunk to disk."]);
                exit();
            }

            // Validate APK ZIP magic bytes on first chunk
            if ($chunkIndex === 0) {
                $fh = @fopen($partPath, 'rb');
                $magic = $fh ? fread($fh, 4) : '';
                if ($fh) fclose($fh);
                if ($magic !== "PK\x03\x04") {
                    cleanupDirectoryRecursive($tmpJobDir);
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Invalid APK file signature (expected Android APK archive)."]);
                    exit();
                }
            }

            if ($chunkIndex < $totalChunks - 1) {
                echo json_encode([
                    "success" => true,
                    "completed" => false,
                    "chunk_index" => $chunkIndex,
                    "total_chunks" => $totalChunks,
                ]);
                exit();
            }

            // Assemble into temporary staging file first so dhurandhar.apk stays intact until rotation succeeds
            $tmpAssembledPath = $tmpJobDir . '/assembled.apk';
            $out = @fopen($tmpAssembledPath, 'wb');
            if (!$out) {
                cleanupDirectoryRecursive($tmpJobDir);
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Could not create staged APK file on server."]);
                exit();
            }

            for ($i = 0; $i < $totalChunks; $i++) {
                $p = $tmpJobDir . '/part_' . str_pad((string)$i, 6, '0', STR_PAD_LEFT);
                if (!is_file($p)) {
                    fclose($out);
                    @unlink($tmpAssembledPath);
                    cleanupDirectoryRecursive($tmpJobDir);
                    http_response_code(400);
                    echo json_encode(["success" => false, "error" => "Missing chunk #$i during assembly."]);
                    exit();
                }
                $in = fopen($p, 'rb');
                stream_copy_to_stream($in, $out);
                fclose($in);
            }
            fclose($out);

            // Archive any previous dhurandhar.apk as dhurandhar_{version}.apk (and migrate legacy app-release_*.apk names)
            $archivedPrev = archiveExistingReleaseApk($pdo, $uploadDir, 'uploads/releases/dhurandhar.apk');
            archiveLegacyAppReleaseApks($pdo, $uploadDir);

            // Always publish canonical latest filename so team download URL never changes
            $finalFileName = 'dhurandhar.apk';
            $finalFullPath = $uploadDir . '/' . $finalFileName;
            if (!@rename($tmpAssembledPath, $finalFullPath)) {
                cleanupDirectoryRecursive($tmpJobDir);
                http_response_code(500);
                echo json_encode(["success" => false, "error" => "Could not place dhurandhar.apk into releases folder."]);
                exit();
            }
            @chmod($finalFullPath, 0644);
            cleanupDirectoryRecursive($tmpJobDir);

            $relPath = 'uploads/releases/' . $finalFileName;
            $sizeBytes = filesize($finalFullPath);
            $sha256 = hash_file('sha256', $finalFullPath);
            $apkMeta = parseApkManifestMetadata($finalFullPath);

            echo json_encode([
                "success" => true,
                "completed" => true,
                "data" => [
                    "file_name" => $finalFileName,
                    "file_path" => $relPath,
                    "apk_url" => resolveReleaseApkUrl($relPath),
                    "file_size_bytes" => $sizeBytes,
                    "sha256" => $sha256,
                    "detected_version_code" => $apkMeta['version_code'] ?? null,
                    "detected_version_name" => $apkMeta['version_name'] ?? null,
                    "archived_previous" => $archivedPrev,
                ],
            ]);
            exit();
        }

        $input = json_decode(file_get_contents('php://input'), true);
        if (!is_array($input)) {
            $input = $_POST;
        }
        $postAction = $input['action'] ?? ($action ?: 'create');

        if ($postAction === 'toggle_active' || $postAction === 'toggle_force' || $postAction === 'update') {
            $id = intval($input['id'] ?? 0);
            if ($id <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Valid release id is required."]);
                exit();
            }

            if ($postAction === 'toggle_active') {
                $active = !empty($input['is_active']) ? 1 : 0;
                $stmt = $pdo->prepare("UPDATE mobile_app_releases SET is_active = ? WHERE id = ?");
                $stmt->execute([$active, $id]);
            } elseif ($postAction === 'toggle_force') {
                $force = !empty($input['force_update']) ? 1 : 0;
                $stmt = $pdo->prepare("UPDATE mobile_app_releases SET force_update = ? WHERE id = ?");
                $stmt->execute([$force, $id]);
            } else {
                $editCode = intval($input['version_code'] ?? 0);
                $editName = trim((string)($input['version_name'] ?? ''));

                $curRowStmt = $pdo->prepare("SELECT file_path FROM mobile_app_releases WHERE id = ? LIMIT 1");
                $curRowStmt->execute([$id]);
                $curFilePath = $curRowStmt->fetchColumn();
                if ($curFilePath && strpos((string)$curFilePath, 'uploads/releases/') === 0) {
                    $diskPath = __DIR__ . '/../../' . ltrim((string)$curFilePath, '/');
                    $apkMeta = parseApkManifestMetadata($diskPath);
                    if ($apkMeta && !empty($apkMeta['version_code'])) {
                        // Always keep DB version_code synced to the real APK manifest so phones never loop
                        $editCode = intval($apkMeta['version_code']);
                        if (!empty($apkMeta['version_name']) && $editName === '') {
                            $editName = (string)$apkMeta['version_name'];
                        }
                    }
                }

                $stmt = $pdo->prepare("
                    UPDATE mobile_app_releases
                    SET version_code = COALESCE(NULLIF(?, 0), version_code),
                        version_name = COALESCE(NULLIF(?, ''), version_name),
                        min_supported_version_code = ?,
                        force_update = ?,
                        is_active = ?,
                        release_notes = ?
                    WHERE id = ?
                ");
                $stmt->execute([
                    $editCode,
                    $editName,
                    max(1, intval($input['min_supported_version_code'] ?? 1)),
                    !empty($input['force_update']) ? 1 : 0,
                    isset($input['is_active']) ? (!empty($input['is_active']) ? 1 : 0) : 1,
                    trim((string)($input['release_notes'] ?? '')),
                    $id,
                ]);
            }

            $fetch = $pdo->prepare("SELECT * FROM mobile_app_releases WHERE id = ?");
            $fetch->execute([$id]);
            $updated = $fetch->fetch(PDO::FETCH_ASSOC);
            triggerAppSocketBroadcast('app:release-updated', [
                'action' => $postAction,
                'release_id' => $id,
                'version_code' => $updated ? intval($updated['version_code']) : null,
            ]);
            echo json_encode([
                "success" => true,
                "data" => $updated ? formatReleaseRow($updated) : null,
            ]);
            exit();
        }

        if ($postAction === 'delete') {
            $id = intval($input['id'] ?? 0);
            if ($id <= 0) {
                http_response_code(400);
                echo json_encode(["success" => false, "error" => "Release id is required."]);
                exit();
            }
            deleteReleaseById($pdo, $id, !empty($input['delete_file']));
            triggerAppSocketBroadcast('app:release-updated', ['action' => 'delete', 'release_id' => $id]);
            echo json_encode(["success" => true, "message" => "Release deleted."]);
            exit();
        }

        // Default: Create / publish a new release
        $platform = strtolower(trim((string)($input['platform'] ?? 'android')));
        $versionCode = intval($input['version_code'] ?? 0);
        $versionName = trim((string)($input['version_name'] ?? ''));
        $minSupported = max(1, intval($input['min_supported_version_code'] ?? 1));
        $forceUpdate = !empty($input['force_update']) ? 1 : 0;
        $isActive = array_key_exists('is_active', $input) ? (!empty($input['is_active']) ? 1 : 0) : 1;
        $apkUrl = trim((string)($input['apk_url'] ?? ''));
        $filePath = isset($input['file_path']) ? trim((string)$input['file_path']) : null;
        $fileName = isset($input['file_name']) ? trim((string)$input['file_name']) : null;
        $fileSizeBytes = isset($input['file_size_bytes']) && $input['file_size_bytes'] !== '' ? intval($input['file_size_bytes']) : null;
        $sha256 = isset($input['sha256']) ? trim((string)$input['sha256']) : null;
        $releaseNotes = trim((string)($input['release_notes'] ?? ''));

        if ($versionCode < 1 || $versionName === '') {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Version Code (>= 1) and Version Name are required."]);
            exit();
        }
        if ($apkUrl === '' && empty($filePath)) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Please upload an APK file or provide a valid APK download URL."]);
            exit();
        }

        if ($filePath && $apkUrl === '') {
            $apkUrl = $filePath;
        }
        if (!$fileName && $apkUrl !== '') {
            $parsedPath = parse_url($apkUrl, PHP_URL_PATH);
            $fileName = $parsedPath ? basename($parsedPath) : null;
        }

        // If URL points to a relative file inside uploads/releases/, normalize stored relative apk_url and auto-sync versionCode from APK
        if ($filePath && strpos($filePath, 'uploads/releases/') === 0) {
            $full = __DIR__ . '/../../' . $filePath;
            if (is_file($full)) {
                $apkMeta = parseApkManifestMetadata($full);
                if ($apkMeta && !empty($apkMeta['version_code'])) {
                    $versionCode = intval($apkMeta['version_code']);
                    if (!empty($apkMeta['version_name'])) {
                        $versionName = (string)$apkMeta['version_name'];
                    }
                }
                if (!$fileSizeBytes) $fileSizeBytes = filesize($full);
                if (!$sha256) $sha256 = hash_file('sha256', $full);
            }
        }

        $stmt = $pdo->prepare("
            INSERT INTO mobile_app_releases (
                platform, version_code, version_name, min_supported_version_code,
                force_update, is_active, apk_url, file_path, file_name,
                file_size_bytes, sha256, release_notes, uploaded_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $platform,
            $versionCode,
            $versionName,
            $minSupported,
            $forceUpdate,
            $isActive,
            $filePath && strpos($filePath, 'uploads/releases/') === 0 ? $filePath : $apkUrl,
            $filePath ?: null,
            $fileName ?: null,
            $fileSizeBytes,
            $sha256 ?: null,
            $releaseNotes,
            $user['user_id'] ?? null,
        ]);
        $newId = intval($pdo->lastInsertId());
        $fetch = $pdo->prepare("SELECT * FROM mobile_app_releases WHERE id = ?");
        $fetch->execute([$newId]);
        $created = $fetch->fetch(PDO::FETCH_ASSOC);

        triggerAppSocketBroadcast('app:release-updated', [
            'action' => 'publish',
            'release_id' => $newId,
            'version_code' => $versionCode,
            'version_name' => $versionName,
        ]);

        echo json_encode([
            "success" => true,
            "message" => "Mobile release v{$versionName} (Build {$versionCode}) published.",
            "data" => $created ? formatReleaseRow($created) : null,
        ]);
        exit();
    }

    if ($method === 'DELETE') {
        $id = intval($_GET['id'] ?? 0);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(["success" => false, "error" => "Release id is required."]);
            exit();
        }
        $deleteFile = !empty($_GET['delete_file']);
        deleteReleaseById($pdo, $id, $deleteFile);
        triggerAppSocketBroadcast('app:release-updated', ['action' => 'delete', 'release_id' => $id]);
        echo json_encode(["success" => true, "message" => "Release deleted."]);
        exit();
    }

    http_response_code(405);
    echo json_encode(["success" => false, "error" => "Method not allowed."]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["success" => false, "error" => $e->getMessage()]);
}

function deleteReleaseById(PDO $pdo, int $id, bool $deleteFile): void {
    $stmt = $pdo->prepare("SELECT file_path FROM mobile_app_releases WHERE id = ?");
    $stmt->execute([$id]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    $del = $pdo->prepare("DELETE FROM mobile_app_releases WHERE id = ?");
    $del->execute([$id]);

    if ($deleteFile && $row && !empty($row['file_path'])) {
        $chk = $pdo->prepare("SELECT COUNT(*) FROM mobile_app_releases WHERE file_path = ?");
        $chk->execute([$row['file_path']]);
        if (intval($chk->fetchColumn()) === 0) {
            $full = realpath(__DIR__ . '/../../' . ltrim($row['file_path'], '/'));
            $allowed = realpath(getReleaseUploadDir());
            if ($full && $allowed && strpos($full, $allowed) === 0 && is_file($full)) {
                @unlink($full);
            }
        }
    }
}
