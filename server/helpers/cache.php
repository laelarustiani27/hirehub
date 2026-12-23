<?php
// =====================================================================
// server/helpers/cache.php -- Cache berbasis file JSON di server/storage/cache
// ---------------------------------------------------------------------
// Struktur satu file cache:
//   { "dibuat": 1700000000, "kedaluwarsa": 1700086400, "data": ... }
//
// Fungsi:
//   cache_baca()  -> membaca cache (fresh maupun kedaluwarsa) + statusnya
//   cache_tulis() -> menyimpan data dengan masa berlaku (TTL) tertentu
//   cache_hapus() -> menghapus satu file cache
// =====================================================================

// Pastikan folder cache ada, lalu kembalikan path-nya.
function cache_folder(string $folder): string
{
    $path = CACHE_PATH . '/' . trim($folder, '/');
    if (!is_dir($path)) {
        @mkdir($path, 0775, true);
    }
    return $path;
}

// Nama file cache yang aman dari path traversal.
function cache_file(string $folder, string $key): string
{
    $keyAman = preg_replace('/[^A-Za-z0-9_\-]/', '_', $key);
    return cache_folder($folder) . '/' . $keyAman . '.json';
}

// Membaca cache.
// Hasil: null (tidak ada / rusak) atau
//   ['data' => mixed, 'dibuat' => int, 'kedaluwarsa' => int, 'masih_segar' => bool]
function cache_baca(string $folder, string $key): ?array
{
    $file = cache_file($folder, $key);
    if (!is_file($file)) {
        return null;
    }

    $isi = @file_get_contents($file);
    if ($isi === false) {
        return null;
    }

    $obj = json_decode($isi, true);
    if (!is_array($obj) || !array_key_exists('data', $obj) || !isset($obj['kedaluwarsa'])) {
        return null;
    }

    return [
        'data'         => $obj['data'],
        'dibuat'       => (int) ($obj['dibuat'] ?? 0),
        'kedaluwarsa'  => (int) $obj['kedaluwarsa'],
        'masih_segar'  => time() < (int) $obj['kedaluwarsa'],
    ];
}

// Menulis cache secara atomik (tulis file sementara lalu rename).
function cache_tulis(string $folder, string $key, $data, int $ttl): void
{
    $file = cache_file($folder, $key);
    $isi  = json_encode([
        'dibuat'      => time(),
        'kedaluwarsa' => time() + $ttl,
        'data'        => $data,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    if ($isi === false) {
        return;
    }

    $sementara = $file . '.' . getmypid() . '.tmp';
    if (@file_put_contents($sementara, $isi, LOCK_EX) !== false) {
        @rename($sementara, $file);
    } else {
        @unlink($sementara);
    }
}

// Menghapus satu file cache (dipakai untuk pengujian / pemeliharaan).
function cache_hapus(string $folder, string $key): void
{
    $file = cache_file($folder, $key);
    if (is_file($file)) {
        @unlink($file);
    }
}
