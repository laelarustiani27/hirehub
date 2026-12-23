<?php
// =====================================================================
// server/services/http_client.php -- HTTP client cURL + log eksternal
// ---------------------------------------------------------------------
// Semua panggilan ke API luar (Emsifa, Nominatim) WAJIB lewat http_get_json().
// Fitur:
//   - Timeout total maksimal 5 detik (HTTP_TIMEOUT, dibatasi di config/app.php).
//   - Connect timeout maksimal 3 detik.
//   - User-Agent jelas (wajib untuk Nominatim).
//   - Validasi SSL tetap aktif (tidak dimatikan).
//   - Setiap percobaan pemanggilan dicatat ke tabel log_eksternal.
//   - Kegagalan jaringan tidak pernah melempar exception ke pemanggil;
//     fungsi mengembalikan ['sukses' => false, ...] agar bisa fallback.
// =====================================================================

// Menyimpan satu baris audit ke tabel log_eksternal.
// Kegagalan menulis log tidak boleh menggagalkan respons utama.
function catat_log_eksternal(string $layanan, string $endpoint, ?int $statusHttp, int $durasiMs, bool $sukses, string $pesan = ''): void
{
    try {
        $stmt = db()->prepare(
            'INSERT INTO log_eksternal (waktu, layanan, endpoint, status_http, durasi_ms, sukses, pesan)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            date('Y-m-d H:i:s'),
            mb_substr($layanan, 0, 20),
            mb_substr($endpoint, 0, 255),
            $statusHttp,
            $durasiMs,
            $sukses ? 1 : 0,
            $pesan === '' ? null : mb_substr($pesan, 0, 255),
        ]);
    } catch (Throwable $e) {
        error_log('[LOG-EKSTERNAL] Gagal mencatat: ' . $e->getMessage());
    }
}

// Mengambil JSON dari URL lewat cURL (GET).
//
// Parameter:
//   $url         : URL lengkap (sudah di-encode)
//   $layanan     : 'emsifa' | 'nominatim' (untuk log)
//   $endpointLog : path layanan tanpa query string, mis. 'provinces.json'
//   $userAgent   : User-Agent yang dikirim (default: UA internal aplikasi)
//   $timeout     : batas waktu (detik), tetap dipaksa <= HTTP_TIMEOUT (5)
//
// Hasil:
//   ['sukses' => bool, 'status' => int|null, 'data' => mixed, 'error' => string|null, 'durasi_ms' => int]
function http_get_json(string $url, string $layanan, string $endpointLog, ?string $userAgent = null, ?int $timeout = null): array
{
    $batas = HTTP_TIMEOUT;
    if ($timeout !== null && $timeout > 0 && $timeout < $batas) {
        $batas = $timeout;
    }

    $mulai = microtime(true);
    $ch = curl_init($url);

    $opsi = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => $batas,              // timeout total
        CURLOPT_CONNECTTIMEOUT => min(3, $batas),      // timeout koneksi
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS      => 2,
        CURLOPT_ENCODING       => '',                  // terima gzip bila tersedia
        CURLOPT_USERAGENT      => $userAgent ?? 'HireHub-TA-23670004/1.0',
        CURLOPT_HTTPHEADER     => ['Accept: application/json'],
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_NOSIGNAL       => true,
    ];
    curl_setopt_array($ch, $opsi);

    $body   = curl_exec($ch);
    $errno  = curl_errno($ch);
    $error  = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    $durasi = (int) round((microtime(true) - $mulai) * 1000);

    // ---- Gagal di level jaringan (timeout, DNS, koneksi ditolak, dll.) ----
    if ($body === false || $errno !== 0) {
        $pesan = 'Koneksi gagal (cURL ' . $errno . '): ' . $error;
        catat_log_eksternal($layanan, $endpointLog, $status > 0 ? $status : null, $durasi, false, $pesan);
        return [
            'sukses'    => false,
            'status'    => $status > 0 ? $status : null,
            'data'      => null,
            'error'     => $pesan,
            'durasi_ms' => $durasi,
        ];
    }

    // ---- Gagal di level HTTP (4xx / 5xx) ----
    if ($status < 200 || $status >= 300) {
        $pesan = 'HTTP ' . $status . ' dari layanan eksternal';
        catat_log_eksternal($layanan, $endpointLog, $status, $durasi, false, $pesan);
        return [
            'sukses'    => false,
            'status'    => $status,
            'data'      => null,
            'error'     => $pesan,
            'durasi_ms' => $durasi,
        ];
    }

    // ---- Respons bukan JSON valid ----
    $data = json_decode((string) $body, true);
    if ($data === null && json_last_error() !== JSON_ERROR_NONE) {
        $pesan = 'Respons bukan JSON valid: ' . json_last_error_msg();
        catat_log_eksternal($layanan, $endpointLog, $status, $durasi, false, $pesan);
        return [
            'sukses'    => false,
            'status'    => $status,
            'data'      => null,
            'error'     => $pesan,
            'durasi_ms' => $durasi,
        ];
    }

    // ---- Berhasil ----
    catat_log_eksternal($layanan, $endpointLog, $status, $durasi, true, 'OK');
    return [
        'sukses'    => true,
        'status'    => $status,
        'data'      => $data,
        'error'     => null,
        'durasi_ms' => $durasi,
    ];
}
