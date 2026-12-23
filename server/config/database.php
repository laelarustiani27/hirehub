<?php
// =====================================================================
// server/config/database.php -- Koneksi PDO tunggal ke MySQL/MariaDB
// ---------------------------------------------------------------------
// db() membuat koneksi SEKALI saja (singleton), lalu memakainya ulang.
// Semua query di proyek ini memakai PDO Prepared Statement.
// =====================================================================

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = (string) env('DB_HOST', '127.0.0.1');
    $port = (string) env('DB_PORT', '3306');
    $nama = (string) env('DB_NAME', 'lowongan_db');
    $user = (string) env('DB_USER', 'root');
    $pass = (string) env('DB_PASS', '');

    // Coba host dari .env dulu, lalu fallback 127.0.0.1 / localhost
    $daftarHost = array_values(array_unique([$host, '127.0.0.1', 'localhost']));

    foreach ($daftarHost as $h) {
        try {
            $pdo = new PDO(
                "mysql:host=$h;port=$port;dbname=$nama;charset=utf8mb4",
                $user,
                $pass,
                [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                ]
            );
            return $pdo;
        } catch (PDOException $e) {
            // Coba host berikutnya
        }
    }

    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'status' => 'error',
        'pesan'  => 'Tidak bisa terhubung ke database. Pastikan MySQL aktif dan database sudah dimigrasi (database/migrate_from_uts.sql).',
    ], JSON_PRETTY_PRINT);
    exit;
}
