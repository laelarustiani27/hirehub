<?php
// =====================================================================
// server/config/app.php -- Konfigurasi umum aplikasi (dibaca dari .env)
// =====================================================================

date_default_timezone_set((string) env('APP_TIMEZONE', 'Asia/Jakarta'));

// ---------------- JWT ----------------
$jwt_secret = (string) env('JWT_SECRET', '');
if ($jwt_secret === '') {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['status' => 'error', 'pesan' => 'JWT_SECRET belum diatur di file .env']);
    exit;
}

// Masa berlaku token: minimal 60 detik, MAKSIMAL 3600 detik (1 jam).
$jwt_berlaku = (int) env('JWT_EXPIRE', 3600);
if ($jwt_berlaku < 60) {
    $jwt_berlaku = 60;
}
if ($jwt_berlaku > 3600) {
    $jwt_berlaku = 3600;
}

// ---------------- Rate limiting ----------------
$batas_login = max(1, (int) env('RATE_LIMIT_LOGIN', 5));     // gagal login / menit
$batas_umum  = max(1, (int) env('RATE_LIMIT_GENERAL', 120)); // semua request / menit / IP

// ---------------- Lokasi folder ----------------
define('BASE_PATH', dirname(__DIR__, 2));         // root proyek
define('SERVER_PATH', dirname(__DIR__));           // folder server
define('UPLOAD_PATH', SERVER_PATH . '/uploads/cv'); // penyimpanan file CV
define('UPLOAD_MAX_SIZE', (int) env('UPLOAD_MAX_SIZE', 2 * 1024 * 1024)); // 2 MB
define('CORS_ORIGIN', (string) env('CORS_ORIGIN', '*'));

// ---------------- API eksternal & cache (Tahap 4) ----------------
// Timeout setiap panggilan HTTP keluar: WAJIB maksimal 5 detik.
define('HTTP_TIMEOUT', min(5, max(1, (int) env('HTTP_TIMEOUT', 5))));

define('EMSIFA_BASE_URL', rtrim((string) env('EMSIFA_BASE_URL', 'https://www.emsifa.com/api-wilayah-indonesia/api'), '/'));
define('NOMINATIM_BASE_URL', rtrim((string) env('NOMINATIM_BASE_URL', 'https://nominatim.openstreetmap.org'), '/'));
define('NOMINATIM_USER_AGENT', (string) env('NOMINATIM_USER_AGENT', 'HireHub-TA-23670004/1.0'));

// Lokasi file cache (di luar folder yang bisa diakses browser).
define('CACHE_PATH', SERVER_PATH . '/storage/cache');
define('CACHE_TTL_WILAYAH', max(60, (int) env('CACHE_TTL_WILAYAH', 86400)));     // 24 jam
define('CACHE_TTL_GEOCODE', max(60, (int) env('CACHE_TTL_GEOCODE', 2592000)));   // 30 hari

// Jeda minimum antar panggilan ke Nominatim (kebijakan resmi: maks 1 request/detik).
define('NOMINATIM_MIN_INTERVAL', 1.1);
