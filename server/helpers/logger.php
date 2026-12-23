<?php
// =====================================================================
// server/helpers/logger.php -- Pencatatan log_api (audit trail + durasi)
// ---------------------------------------------------------------------
// Yang dicatat: waktu, method, path (TANPA query string), status, IP,
// username, pesan singkat, dan durasi request (milidetik).
// Yang TIDAK PERNAH dicatat: password, token JWT, isi body request.
// =====================================================================

function catat_log(int $status, string $pesan = ''): void
{
    try {
        $pdo = db();

        $waktu   = date('Y-m-d H:i:s');
        $method  = $_SERVER['REQUEST_METHOD'] ?? 'CLI';
        $path    = '/' . path_request(); // path endpoint saja, tanpa ?query
        $ip      = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
        $username = $GLOBALS['username_log'] ?? null;
        if ($username !== null) {
            $username = mb_substr((string) $username, 0, 50);
        }

        // REQUEST_START didefinisikan di index.php sebagai konstanta (define).
        $durasi = defined('REQUEST_START')
            ? (int) round((microtime(true) - REQUEST_START) * 1000)
            : null;

        $stmt = $pdo->prepare(
            'INSERT INTO log_api (waktu, method, path, status, ip, username, pesan, durasi_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $waktu,
            mb_substr($method, 0, 10),
            mb_substr($path, 0, 255),
            $status,
            $ip,
            $username,
            mb_substr($pesan, 0, 255),
            $durasi,
        ]);
    } catch (Throwable $e) {
        // Logging tidak boleh menggagalkan respons utama.
        error_log('[LOG] Gagal mencatat log_api: ' . $e->getMessage());
    }
}
