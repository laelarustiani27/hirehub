<?php
// =====================================================================
// server/index.php -- FRONT CONTROLLER API HireHub (Proyek Akhir)
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Alur satu request:
//   1. Catat waktu mulai (untuk durasi_ms di log).
//   2. Muat konfigurasi (.env), helper, service, middleware, controller.
//   3. Pasang header CORS (preflight OPTIONS -> 204).
//   4. Rate limiting global per IP.
//   5. Cocokkan path + method ke tabel rute (routes/api.php):
//        - rute publik langsung dijalankan
//        - rute lain: wajib_login() (JWT) -> handler (cek role & validasi)
//   6. Semua error tak terduga ditangkap -> respons JSON 500 yang aman.
//
// Daftar endpoint lengkap ada di server/routes/api.php dan README.md.
// =====================================================================

define('REQUEST_START', microtime(true));

// Tampilkan error hanya di log file, bukan di respons JSON
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');
$folderLog = __DIR__ . '/storage/logs';
if (!is_dir($folderLog)) {
    @mkdir($folderLog, 0775, true);
}
ini_set('error_log', $folderLog . '/php_error.log');

// ---------------- Konfigurasi & helper ----------------
require_once __DIR__ . '/config/env.php';
require_once __DIR__ . '/config/app.php';
require_once __DIR__ . '/helpers/response.php';
require_once __DIR__ . '/helpers/request.php';
require_once __DIR__ . '/helpers/validator.php';
require_once __DIR__ . '/helpers/logger.php';
require_once __DIR__ . '/helpers/cache.php';
require_once __DIR__ . '/config/database.php';

// ---------------- Service JWT & API eksternal (Tahap 4) ----------------
require_once __DIR__ . '/jwt.php';
require_once __DIR__ . '/services/jwt_service.php';
require_once __DIR__ . '/services/http_client.php';
require_once __DIR__ . '/services/wilayah_service.php';
require_once __DIR__ . '/services/geocode_service.php';

// ---------------- Middleware ----------------
require_once __DIR__ . '/middleware/cors.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/role.php';

// ---------------- Controller ----------------
require_once __DIR__ . '/controllers/AuthController.php';
require_once __DIR__ . '/controllers/UserController.php';
require_once __DIR__ . '/controllers/LowonganController.php';
require_once __DIR__ . '/controllers/PublikController.php';
require_once __DIR__ . '/controllers/LamaranController.php';
require_once __DIR__ . '/controllers/WilayahController.php';
require_once __DIR__ . '/controllers/LogController.php';

// ---------------- Rute ----------------
require_once __DIR__ . '/routes/api.php';

// ---------------- Eksekusi ----------------
atur_cors();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path   = path_request();

try {
    batasi_request(); // rate limiting global per IP (RATE_LIMIT_GENERAL)
    jalankan_rute($path, $method);
} catch (PDOException $e) {
    error_log('[DB] ' . $e->getMessage());
    kirim(['status' => 'error', 'pesan' => 'Terjadi kesalahan pada database'], 500);
} catch (Throwable $e) {
    error_log('[ERROR] ' . $e->getMessage() . ' di ' . $e->getFile() . ':' . $e->getLine());
    kirim(['status' => 'error', 'pesan' => 'Terjadi kesalahan pada server'], 500);
}
