<?php
// =====================================================================
// server/helpers/response.php -- Mengirim respons JSON & file
// =====================================================================

// Mengirim respons JSON, mencatat log (durasi, status, username), lalu berhenti.
function kirim(array $data, int $status = 200): void
{
    $pesan = isset($data['pesan']) ? (string) $data['pesan'] : 'OK';
    catat_log($status, $pesan);

    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

// Mengirim file (dipakai untuk unduh CV). Akses sudah diperiksa oleh pemanggil.
function kirim_file(string $path, string $mime, string $namaUnduhan): void
{
    catat_log(200, 'File diunduh: ' . $namaUnduhan);

    http_response_code(200);
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: inline; filename="' . $namaUnduhan . '"');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    exit;
}
