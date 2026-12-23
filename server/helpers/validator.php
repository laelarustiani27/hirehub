<?php
// =====================================================================
// server/helpers/validator.php -- Validasi input yang dipakai ulang
// ---------------------------------------------------------------------
// Semua fungsi di sini langsung mengirim respons error (422/400) dan
// menghentikan request bila input tidak valid.
// =====================================================================

// Membaca field teks dari array input.
// - $wajib = true  : kosong/tidak ada -> 422 "Field X wajib diisi"
// - $wajib = false : kosong/tidak ada -> null (field opsional)
function teks(array $data, string $key, int $min = 1, int $max = 255, bool $wajib = true): ?string
{
    if (!array_key_exists($key, $data) || $data[$key] === null) {
        if ($wajib) {
            kirim(['status' => 'error', 'pesan' => "Field $key wajib diisi"], 422);
        }
        return null;
    }

    if (!is_string($data[$key])) {
        kirim(['status' => 'error', 'pesan' => "Field $key harus berupa teks"], 422);
    }

    $nilai = trim($data[$key]);
    if ($nilai === '') {
        if ($wajib) {
            kirim(['status' => 'error', 'pesan' => "Field $key wajib diisi"], 422);
        }
        return null;
    }

    $panjang = mb_strlen($nilai);
    if ($panjang < $min || $panjang > $max) {
        kirim(['status' => 'error', 'pesan' => "Field $key harus {$min}-{$max} karakter"], 422);
    }
    return $nilai;
}

// Mengubah ID dari URL menjadi angka bulat positif.
// Contoh: "12" -> 12 ; "abc" / "1 OR 1=1" -> 400 "ID harus berupa angka".
function id_url(string $raw): int
{
    $id = rawurldecode($raw);
    if (!ctype_digit($id) || (int) $id < 1) {
        kirim(['status' => 'error', 'pesan' => 'ID harus berupa angka'], 400);
    }
    return (int) $id;
}

// Membaca angka opsional (mis. latitude/longitude) dengan batas min..max.
function angka_opsional(array $data, string $key, float $min, float $max): ?float
{
    if (!array_key_exists($key, $data) || $data[$key] === null || $data[$key] === '') {
        return null;
    }
    if (!is_numeric($data[$key])) {
        kirim(['status' => 'error', 'pesan' => "Field $key harus berupa angka"], 422);
    }

    $nilai = (float) $data[$key];
    if ($nilai < $min || $nilai > $max) {
        kirim(['status' => 'error', 'pesan' => "Field $key harus di antara $min dan $max"], 422);
    }
    return $nilai;
}
