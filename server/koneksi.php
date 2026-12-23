<?php
// =====================================================================
// server/koneksi.php -- Kompatibilitas file lama UTS
// ---------------------------------------------------------------------
// Sejak Proyek Akhir, konfigurasi dipecah menjadi:
//   - server/config/env.php       (membaca .env)
//   - server/config/app.php       (JWT, rate limit, folder upload)
//   - server/config/database.php  (fungsi db() -> koneksi PDO)
// File ini dipertahankan agar kode lama yang membutuhkan koneksi.php
// tetap berjalan. Variabel lama ($db, $jwt_secret, $jwt_berlaku,
// $batas_login, $batas_umum) tetap tersedia.
// =====================================================================

require_once __DIR__ . '/config/env.php';
require_once __DIR__ . '/config/app.php';
require_once __DIR__ . '/config/database.php';

$db = db();
