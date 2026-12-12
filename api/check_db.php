<?php
require 'core/db.php';
$stmt = $pdo->query("DESCRIBE hrms_employees");
print_r($stmt->fetchAll(PDO::FETCH_ASSOC));
