<?php
// =====================================================================
// server/middleware/rate_limit.php -- Rate limiting global per IP
// ---------------------------------------------------------------------
// Menghitung jumlah request dari IP yang sama dalam 60 detik terakhir
// (diambil dari tabel log_api). Jika melewati batas -> 429.
// Batas diatur lewat RATE_LIMIT_GENERAL di .env (default 120/menit).
// =====================================================================

function batasi_request(): void
{
    global $batas_umum;

    $semenitLalu = date('Y-m-d H:i:s', time() - 60);
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';

    $stmt = db()->prepare('SELECT COUNT(*) FROM log_api WHERE ip = ? AND waktu >= ?');
    $stmt->execute([$ip, $semenitLalu]);
    $jumlah = (int) $stmt->fetchColumn();

    if ($jumlah >= $batas_umum) {
        header('Retry-After: 60');
        kirim([
            'status' => 'error',
            'pesan'  => 'Terlalu banyak request. Coba lagi 1 menit lagi',
        ], 429);
    }
}
