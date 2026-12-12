<?php
// api/modules/superadmin/db_sync.php
require_once __DIR__ . '/../../core/db.php';
require_once __DIR__ . '/../../core/jwt.php';

header('Content-Type: application/json');

// Superadmin authentication check
$token = getBearerToken();
$isSuperadmin = false;

if ($token) {
    $decoded = jwt_decode($token);
    if ($decoded && isset($decoded['role']) && $decoded['role'] === 'Superadmin') {
        $isSuperadmin = true;
    }
}

// In local environment or when called by superadmin token
$server_name = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : (isset($_SERVER['SERVER_NAME']) ? $_SERVER['SERVER_NAME'] : '');
$isLocalhost = (strpos($server_name, 'localhost') !== false || strpos($server_name, '127.0.0.1') !== false || php_sapi_name() === 'cli');

if (!$isSuperadmin && !$isLocalhost) {
    http_response_code(403);
    echo json_encode(["success" => false, "error" => "Access denied. Superadmin privileges required."]);
    exit;
}

// Helper to get connection configs
function getDbConnections($targetEnv = 'dev', $custom = null) {
    // Local DB
    $localHost = 'localhost';
    $localUser = 'root';
    $localPass = '';
    $localDb   = 'crm_lead';

    // Remote DB defaults
    $remoteHost = '193.203.184.112';
    $remotePass = 'AVav@@2026';
    if ($targetEnv === 'prod') {
        $remoteDb   = 'u444388293_crm_lead';
        $remoteUser = 'u444388293_crm_lead';
    } else {
        $remoteDb   = 'u444388293_crm_lead_dev';
        $remoteUser = 'u444388293_crm_lead_dev';
    }

    if ($custom && is_array($custom)) {
        if (!empty($custom['remoteHost'])) $remoteHost = $custom['remoteHost'];
        if (!empty($custom['remoteUser'])) $remoteUser = $custom['remoteUser'];
        if (isset($custom['remotePass'])) $remotePass = $custom['remotePass'];
        if (!empty($custom['remoteDb']))   $remoteDb   = $custom['remoteDb'];
    }

    $localConn = @new mysqli($localHost, $localUser, $localPass, $localDb);
    $remoteConn = @new mysqli($remoteHost, $remoteUser, $remotePass, $remoteDb);

    return [
        'local' => [
            'conn' => $localConn,
            'host' => $localHost,
            'db' => $localDb,
            'user' => $localUser,
            'error' => $localConn->connect_error ? $localConn->connect_error : null
        ],
        'remote' => [
            'conn' => $remoteConn,
            'host' => $remoteHost,
            'db' => $remoteDb,
            'user' => $remoteUser,
            'env' => $targetEnv,
            'error' => $remoteConn->connect_error ? $remoteConn->connect_error : null
        ]
    ];
}

function getTablesList($conn) {
    if (!$conn || $conn->connect_error) return [];
    $tables = [];
    $res = $conn->query("SHOW TABLES");
    if ($res) {
        while ($row = $res->fetch_array()) {
            $tables[] = $row[0];
        }
    }
    return $tables;
}

function getColumnsMap($conn, $table) {
    if (!$conn || $conn->connect_error) return [];
    $cols = [];
    $res = $conn->query("SHOW FULL COLUMNS FROM `$table`");
    if ($res) {
        while ($row = $res->fetch_assoc()) {
            $cols[$row['Field']] = [
                'Type' => $row['Type'],
                'Collation' => $row['Collation'] ?? 'NULL',
                'Null' => $row['Null'] ?? 'YES',
                'Key' => $row['Key'] ?? '',
                'Default' => $row['Default'],
                'Extra' => $row['Extra'] ?? ''
            ];
        }
    }
    return $cols;
}

function getIndexesMap($conn, $table) {
    if (!$conn || $conn->connect_error) return [];
    $indexes = [];
    $res = $conn->query("SHOW INDEX FROM `$table`");
    if ($res) {
        while ($row = $res->fetch_assoc()) {
            $keyName = $row['Key_name'];
            if (!isset($indexes[$keyName])) {
                $indexes[$keyName] = [
                    'unique' => ($row['Non_unique'] == 0 && $keyName !== 'PRIMARY'),
                    'isPrimary' => ($keyName === 'PRIMARY'),
                    'columns' => []
                ];
            }
            $indexes[$keyName]['columns'][$row['Seq_in_index']] = $row['Column_name'];
        }
    }
    foreach ($indexes as $k => &$idx) {
        ksort($idx['columns']);
        $idx['columns'] = array_values($idx['columns']);
    }
    return $indexes;
}

function syncSingleColumnDefinition($table, $col, $localConn, $remoteConn) {
    $res = $localConn->query("SHOW CREATE TABLE `$table`");
    if ($res && $row = $res->fetch_assoc()) {
        $createSQL = $row['Create Table'];
        $colEsc = preg_quote($col, '/');
        $pattern = "/^\s*`$colEsc`\s+(.*?),?$/m";

        if (preg_match($pattern, $createSQL, $matches)) {
            $fullDef = trim($matches[0]);
            if (substr($fullDef, -1) === ',') {
                $fullDef = substr($fullDef, 0, -1);
            }
            $alterSQL = "ALTER TABLE `$table` ADD $fullDef";
            return $remoteConn->query($alterSQL) ? true : $remoteConn->error;
        }
        return "Column definition not found in local table structure.";
    }
    return "Local table not found.";
}

function syncTableDataRows($table, $sourceConn, $destConn, $mode = 'insert_ignore') {
    $res = $sourceConn->query("SELECT * FROM `$table`");
    if (!$res) return "Failed to read data from source: " . $sourceConn->error;

    if ($mode === 'replace') {
        $destConn->query("SET FOREIGN_KEY_CHECKS = 0");
        $destConn->query("TRUNCATE TABLE `$table`");
    }

    $destCols = [];
    $cRes = $destConn->query("SHOW COLUMNS FROM `$table`");
    if ($cRes) {
        while ($c = $cRes->fetch_assoc()) {
            $destCols[] = $c['Field'];
        }
    }

    $inserted = 0;
    while ($row = $res->fetch_assoc()) {
        $fields = [];
        $values = [];
        foreach ($row as $k => $v) {
            if (in_array($k, $destCols)) {
                $fields[] = "`$k`";
                if ($v === null) {
                    $values[] = "NULL";
                } else {
                    $values[] = "'" . $destConn->real_escape_string($v) . "'";
                }
            }
        }
        if (!empty($fields)) {
            $sql = ($mode === 'replace' ? "INSERT INTO" : "INSERT IGNORE INTO") . " `$table` (" . implode(', ', $fields) . ") VALUES (" . implode(', ', $values) . ")";
            if ($destConn->query($sql)) {
                $inserted++;
            }
        }
    }

    if ($mode === 'replace') {
        $destConn->query("SET FOREIGN_KEY_CHECKS = 1");
    }

    return ['success' => true, 'rows_inserted' => $inserted];
}

// Dispatch actions
$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';
$rawInput = file_get_contents('php://input');
$body = json_decode($rawInput, true) ?: [];

$targetEnv = $_GET['env'] ?? $body['env'] ?? 'dev';
$customCredentials = $body['custom'] ?? null;

$connections = getDbConnections($targetEnv, $customCredentials);
$local = $connections['local'];
$remote = $connections['remote'];
$localConn = $local['conn'];
$remoteConn = $remote['conn'];

if ($action === 'test_connection') {
    $localStatus = [
        'connected' => !$local['error'],
        'host' => $local['host'],
        'database' => $local['db'],
        'user' => $local['user'],
        'error' => $local['error'],
        'tables_count' => 0
    ];
    if ($localConn && !$local['error']) {
        $res = $localConn->query("SHOW TABLES");
        $localStatus['tables_count'] = $res ? $res->num_rows : 0;
        $localStatus['version'] = $localConn->server_info;
    }

    $remoteStatus = [
        'connected' => !$remote['error'],
        'host' => $remote['host'],
        'database' => $remote['db'],
        'user' => $remote['user'],
        'env' => $remote['env'],
        'error' => $remote['error'],
        'tables_count' => 0
    ];
    if ($remoteConn && !$remote['error']) {
        $res = $remoteConn->query("SHOW TABLES");
        $remoteStatus['tables_count'] = $res ? $res->num_rows : 0;
        $remoteStatus['version'] = $remoteConn->server_info;
    }

    echo json_encode([
        'success' => true,
        'local' => $localStatus,
        'remote' => $remoteStatus
    ]);
    exit;
}

// Ensure both databases are connected for comparison and sync
if ($local['error'] || $remote['error']) {
    echo json_encode([
        'success' => false,
        'error' => "Database connection failure: " . ($local['error'] ? "Local: {$local['error']}. " : "") . ($remote['error'] ? "Remote: {$remote['error']}." : ""),
        'local' => $local,
        'remote' => $remote
    ]);
    exit;
}

if ($action === 'get_comparison') {
    $localTables = getTablesList($localConn);
    $remoteTables = getTablesList($remoteConn);

    $matchingTables = array_values(array_intersect($localTables, $remoteTables));
    $onlyLocal = array_values(array_diff($localTables, $remoteTables));
    $onlyRemote = array_values(array_diff($remoteTables, $localTables));

    $detailedTables = [];
    $tablesWithColDiffs = 0;
    $tablesWithIdxDiffs = 0;
    $tablesWithRowDiffs = 0;

    foreach ($matchingTables as $t) {
        $lCols = getColumnsMap($localConn, $t);
        $rCols = getColumnsMap($remoteConn, $t);

        // Columns only in local
        $colOnlyLocal = [];
        foreach ($lCols as $c => $meta) {
            if (!isset($rCols[$c])) {
                $colOnlyLocal[$c] = $meta;
            }
        }

        // Columns only in remote
        $colOnlyRemote = [];
        foreach ($rCols as $c => $meta) {
            if (!isset($lCols[$c])) {
                $colOnlyRemote[$c] = $meta;
            }
        }

        // Type / Collation mismatches
        $typeMismatch = [];
        $collationMismatch = [];
        foreach ($lCols as $c => $lMeta) {
            if (isset($rCols[$c])) {
                $rMeta = $rCols[$c];
                if ($lMeta['Type'] !== $rMeta['Type']) {
                    $typeMismatch[$c] = [
                        'local' => $lMeta['Type'],
                        'remote' => $rMeta['Type']
                    ];
                }
                if ($lMeta['Collation'] !== $rMeta['Collation'] && $lMeta['Collation'] !== 'NULL' && $rMeta['Collation'] !== 'NULL') {
                    $collationMismatch[$c] = [
                        'local' => $lMeta['Collation'],
                        'remote' => $rMeta['Collation']
                    ];
                }
            }
        }

        // Indexes comparison
        $lIdx = getIndexesMap($localConn, $t);
        $rIdx = getIndexesMap($remoteConn, $t);

        $idxOnlyLocal = [];
        foreach ($lIdx as $k => $idx) {
            if (!isset($rIdx[$k])) {
                $idxOnlyLocal[$k] = $idx;
            }
        }

        $idxOnlyRemote = [];
        foreach ($rIdx as $k => $idx) {
            if (!isset($lIdx[$k])) {
                $idxOnlyRemote[$k] = $idx;
            }
        }

        // Row count comparison
        $lCountRes = $localConn->query("SELECT COUNT(*) FROM `$t`");
        $lRows = $lCountRes ? (int)$lCountRes->fetch_row()[0] : 0;

        $rCountRes = $remoteConn->query("SELECT COUNT(*) FROM `$t`");
        $rRows = $rCountRes ? (int)$rCountRes->fetch_row()[0] : 0;

        $hasColDiff = (!empty($colOnlyLocal) || !empty($colOnlyRemote) || !empty($typeMismatch) || !empty($collationMismatch));
        $hasIdxDiff = (!empty($idxOnlyLocal) || !empty($idxOnlyRemote));
        $hasRowDiff = ($lRows !== $rRows);

        if ($hasColDiff) $tablesWithColDiffs++;
        if ($hasIdxDiff) $tablesWithIdxDiffs++;
        if ($hasRowDiff) $tablesWithRowDiffs++;

        $detailedTables[] = [
            'name' => $t,
            'status' => ($hasColDiff || $hasIdxDiff) ? 'mismatch' : 'synced',
            'has_col_diff' => $hasColDiff,
            'has_idx_diff' => $hasIdxDiff,
            'has_row_diff' => $hasRowDiff,
            'columns' => [
                'only_local' => $colOnlyLocal,
                'only_remote' => $colOnlyRemote,
                'type_mismatch' => $typeMismatch,
                'collation_mismatch' => $collationMismatch
            ],
            'indexes' => [
                'only_local' => $idxOnlyLocal,
                'only_remote' => $idxOnlyRemote
            ],
            'rows' => [
                'local' => $lRows,
                'remote' => $rRows,
                'diff' => $lRows - $rRows
            ]
        ];
    }

    echo json_encode([
        'success' => true,
        'env' => $targetEnv,
        'summary' => [
            'total_local_tables' => count($localTables),
            'total_remote_tables' => count($remoteTables),
            'matching_tables_count' => count($matchingTables),
            'missing_in_remote_count' => count($onlyLocal),
            'missing_in_local_count' => count($onlyRemote),
            'tables_with_column_diffs' => $tablesWithColDiffs,
            'tables_with_index_diffs' => $tablesWithIdxDiffs,
            'tables_with_row_diffs' => $tablesWithRowDiffs
        ],
        'missing_in_remote' => $onlyLocal,
        'missing_in_local' => $onlyRemote,
        'tables' => $detailedTables
    ]);
    exit;
}

// SYNC ACTIONS (POST)
if ($method === 'POST') {
    $syncAction = $body['action'] ?? $action;

    // 1. Sync Table Schema (Local -> Remote)
    if ($syncAction === 'sync_table') {
        $table = $body['table'] ?? '';
        if (!$table) {
            echo json_encode(['success' => false, 'error' => 'Table name is required']);
            exit;
        }

        $res = $localConn->query("SHOW CREATE TABLE `$table`");
        if ($res && $row = $res->fetch_assoc()) {
            $createSQL = $row['Create Table'];
            if ($remoteConn->query($createSQL)) {
                echo json_encode(['success' => true, 'message' => "Table `$table` created successfully on remote server."]);
            } else {
                echo json_encode(['success' => false, 'error' => "Remote execution error: " . $remoteConn->error]);
            }
        } else {
            echo json_encode(['success' => false, 'error' => "Failed to fetch local create table schema: " . $localConn->error]);
        }
        exit;
    }

    // 2. Sync All Missing Tables (Local -> Remote)
    if ($syncAction === 'sync_all_missing_tables') {
        $localTables = getTablesList($localConn);
        $remoteTables = getTablesList($remoteConn);
        $missing = array_values(array_diff($localTables, $remoteTables));

        $created = [];
        $failed = [];

        foreach ($missing as $t) {
            $res = $localConn->query("SHOW CREATE TABLE `$t`");
            if ($res && $row = $res->fetch_assoc()) {
                if ($remoteConn->query($row['Create Table'])) {
                    $created[] = $t;
                } else {
                    $failed[] = "$t: " . $remoteConn->error;
                }
            } else {
                $failed[] = "$t: Could not read local definition";
            }
        }

        echo json_encode([
            'success' => count($failed) === 0,
            'created' => $created,
            'failed' => $failed,
            'message' => "Created " . count($created) . " tables." . (count($failed) ? " Failed: " . count($failed) : "")
        ]);
        exit;
    }

    // 3. Sync Single Column (Local -> Remote)
    if ($syncAction === 'sync_column') {
        $table = $body['table'] ?? '';
        $col = $body['column'] ?? '';
        if (!$table || !$col) {
            echo json_encode(['success' => false, 'error' => 'Table and column are required']);
            exit;
        }

        $res = syncSingleColumnDefinition($table, $col, $localConn, $remoteConn);
        if ($res === true) {
            echo json_encode(['success' => true, 'message' => "Column `$col` on `$table` added successfully."]);
        } else {
            echo json_encode(['success' => false, 'error' => $res]);
        }
        exit;
    }

    // 4. Sync All Columns For A Table (Local -> Remote)
    if ($syncAction === 'sync_all_columns') {
        $table = $body['table'] ?? '';
        $columns = $body['columns'] ?? [];
        if (!$table) {
            echo json_encode(['success' => false, 'error' => 'Table is required']);
            exit;
        }

        if (empty($columns)) {
            // Auto detect missing
            $lCols = getColumnsMap($localConn, $table);
            $rCols = getColumnsMap($remoteConn, $table);
            foreach ($lCols as $c => $m) {
                if (!isset($rCols[$c])) $columns[] = $c;
            }
        }

        $successCount = 0;
        $errors = [];
        foreach ($columns as $c) {
            $res = syncSingleColumnDefinition($table, $c, $localConn, $remoteConn);
            if ($res === true) {
                $successCount++;
            } else {
                $errors[] = "$c: $res";
            }
        }

        echo json_encode([
            'success' => count($errors) === 0,
            'synced_count' => $successCount,
            'errors' => $errors,
            'message' => "Synced $successCount column(s)." . (count($errors) ? " Errors: " . implode('; ', $errors) : "")
        ]);
        exit;
    }

    // 5. Sync Index (Local -> Remote)
    if ($syncAction === 'sync_index') {
        $table = $body['table'] ?? '';
        $idxKey = $body['index_key'] ?? '';
        if (!$table || !$idxKey) {
            echo json_encode(['success' => false, 'error' => 'Table and index_key are required']);
            exit;
        }

        $res = $localConn->query("SHOW INDEX FROM `$table` WHERE Key_name = '" . $localConn->real_escape_string($idxKey) . "'");
        $cols = [];
        $isUnique = false;
        while ($r = $res->fetch_assoc()) {
            $cols[$r['Seq_in_index']] = '`' . $r['Column_name'] . '`';
            if ($r['Non_unique'] == 0 && $r['Key_name'] !== 'PRIMARY') {
                $isUnique = true;
            }
        }
        ksort($cols);
        $colList = implode(', ', $cols);

        if ($idxKey === 'PRIMARY') {
            $sql = "ALTER TABLE `$table` ADD PRIMARY KEY ($colList)";
        } elseif ($isUnique) {
            $sql = "ALTER TABLE `$table` ADD UNIQUE KEY `$idxKey` ($colList)";
        } else {
            $sql = "ALTER TABLE `$table` ADD INDEX `$idxKey` ($colList)";
        }

        if ($remoteConn->query($sql)) {
            echo json_encode(['success' => true, 'message' => "Index `$idxKey` added to `$table` on remote."]);
        } else {
            echo json_encode(['success' => false, 'error' => $remoteConn->error]);
        }
        exit;
    }

    // 6. Sync Table Data (Bi-directional)
    if ($syncAction === 'sync_data') {
        $table = $body['table'] ?? '';
        $direction = $body['direction'] ?? 'remote_to_local'; // 'remote_to_local' or 'local_to_remote'
        $mode = $body['mode'] ?? 'insert_ignore'; // 'insert_ignore' or 'replace'

        if (!$table) {
            echo json_encode(['success' => false, 'error' => 'Table name is required for data sync.']);
            exit;
        }

        if ($direction === 'remote_to_local') {
            $res = syncTableDataRows($table, $remoteConn, $localConn, $mode);
        } else {
            $res = syncTableDataRows($table, $localConn, $remoteConn, $mode);
        }

        if (is_array($res) && isset($res['success'])) {
            echo json_encode([
                'success' => true,
                'rows_synced' => $res['rows_inserted'],
                'message' => "Successfully synced {$res['rows_inserted']} records for `$table` ($direction)."
            ]);
        } else {
            echo json_encode(['success' => false, 'error' => is_string($res) ? $res : 'Unknown sync error.']);
        }
        exit;
    }
}

echo json_encode(['success' => false, 'error' => 'Invalid action or request method']);
