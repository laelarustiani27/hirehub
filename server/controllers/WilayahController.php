<?php
// =====================================================================
// server/controllers/WilayahController.php
// Proxy API eksternal: wilayah Indonesia (Emsifa) + geocoding (Nominatim)
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Semua endpoint di sini PUBLIK (tanpa token) agar halaman pencarian
// lowongan bisa menampilkan pilihan wilayah sebelum pengguna login.
// Frontend TIDAK memanggil Emsifa/Nominatim langsung; selalu lewat API ini.
//
// Bentuk respons (selalu 200 bila input valid, walau API luar gagal):
//   { status, pesan, sumber: "jaringan"|"cache"|"cache_lama"|"fallback",
//     data: ..., peringatan?: "..." }
// Field "sumber" & "peringatan" memberi tahu frontend asal data.
// =====================================================================

// Mengirim hasil layanan eksternal sebagai respons JSON.
function wilayah_kirim(string $pesan, array $hasil): void
{
    $body = [
        'status' => 'sukses',
        'pesan'  => $pesan,
        'sumber' => $hasil['sumber'],
        'data'   => $hasil['data'],
    ];
    if (!empty($hasil['peringatan'])) {
        $body['peringatan'] = $hasil['peringatan'];
    }
    kirim($body, 200);
}

// ID wilayah dari URL harus berupa angka (contoh: 31, 3171).
function wilayah_id_valid(string $raw): string
{
    $id = rawurldecode($raw);
    if (!preg_match('/^\d{1,10}$/', $id)) {
        kirim(['status' => 'error', 'pesan' => 'ID wilayah harus berupa angka'], 422);
    }
    return $id;
}

// GET /wilayah/provinsi
function wilayah_provinsi(): void
{
    wilayah_kirim('Daftar provinsi', wilayah_ambil('provinsi'));
}

// GET /wilayah/kabupaten/{provinsi_id}
function wilayah_kabupaten(string $rawId): void
{
    $id = wilayah_id_valid($rawId);
    wilayah_kirim('Daftar kabupaten/kota', wilayah_ambil('kabupaten', $id));
}

// GET /wilayah/kecamatan/{kabupaten_id}
function wilayah_kecamatan(string $rawId): void
{
    $id = wilayah_id_valid($rawId);
    wilayah_kirim('Daftar kecamatan', wilayah_ambil('kecamatan', $id));
}

// GET /wilayah/kelurahan/{kecamatan_id}
function wilayah_kelurahan(string $rawId): void
{
    $id = wilayah_id_valid($rawId);
    wilayah_kirim('Daftar kelurahan/desa', wilayah_ambil('kelurahan', $id));
}

// GET /wilayah/cari?q=nama tempat&limit=5
function wilayah_cari(): void
{
    $q = query_teks('q');
    $panjang = mb_strlen($q);
    if ($panjang < 2 || $panjang > 120) {
        kirim(['status' => 'error', 'pesan' => 'Parameter q wajib diisi (2-120 karakter)'], 422);
    }

    $limit = 5;
    if (isset($_GET['limit']) && $_GET['limit'] !== '') {
        if (!ctype_digit((string) $_GET['limit']) || (int) $_GET['limit'] < 1 || (int) $_GET['limit'] > 10) {
            kirim(['status' => 'error', 'pesan' => 'Parameter limit harus angka 1-10'], 422);
        }
        $limit = (int) $_GET['limit'];
    }

    wilayah_kirim('Hasil pencarian lokasi', geocode_cari($q, $limit));
}

// GET /wilayah/reverse?lat=-6.2&lon=106.8
function wilayah_reverse(): void
{
    $lat = $_GET['lat'] ?? '';
    $lon = $_GET['lon'] ?? '';

    if ($lat === '' || $lon === '') {
        kirim(['status' => 'error', 'pesan' => 'Parameter lat dan lon wajib diisi'], 422);
    }
    if (!is_numeric($lat) || !is_numeric($lon)) {
        kirim(['status' => 'error', 'pesan' => 'Parameter lat dan lon harus berupa angka'], 422);
    }

    $lat = (float) $lat;
    $lon = (float) $lon;
    if ($lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) {
        kirim(['status' => 'error', 'pesan' => 'lat harus -90..90 dan lon harus -180..180'], 422);
    }

    wilayah_kirim('Alamat dari koordinat', geocode_reverse($lat, $lon));
}
