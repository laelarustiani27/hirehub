<?php
// =====================================================================
// server/routes/api.php -- Tabel rute API HireHub
// ---------------------------------------------------------------------
// Setiap rute: [HTTP method, pola regex path, nama fungsi handler, publik?]
//   - publik = true  : boleh diakses tanpa token (register, login)
//   - publik = false : wajib JWT (wajib_login() dipanggil otomatis)
// Route lama UTS (/login, /me, /log) tetap tersedia sebagai alias.
// =====================================================================

function daftar_rute(): array
{
    return [
        // ---------------- Publik ----------------
        ['GET',  '#^$#',                  'health_check',        true],
        ['POST', '#^auth/register$#',     'auth_register',       true],
        ['POST', '#^auth/login$#',        'auth_login',          true],
        ['POST', '#^login$#',             'auth_login',          true],   // alias UTS

        // ----- Publik: data landing page HireHub (baca-saja, tanpa token) -----
        ['GET',  '#^publik/statistik$#',        'publik_statistik',        true],
        ['GET',  '#^publik/lowongan$#',         'publik_lowongan_index',   true],
        ['GET',  '#^publik/lowongan/([^/]+)$#', 'publik_lowongan_show',    true],

        // ---------------- Wajib login (semua role) ----------------
        ['GET',  '#^auth/me$#',           'auth_me',             false],
        ['GET',  '#^me$#',                'auth_me',             false],  // alias UTS

        // ---------------- Pengguna (khusus admin) ----------------
        ['GET',  '#^users$#',             'users_index',         false],
        ['PATCH', '#^users/([^/]+)$#',    'users_update_role',   false],

        // ---------------- Lowongan ----------------
        ['GET',  '#^lowongan$#',          'lowongan_index',      false],
        ['POST', '#^lowongan$#',          'lowongan_store',      false],
        ['GET',  '#^lowongan/([^/]+)$#',  'lowongan_show',       false],
        ['PUT',  '#^lowongan/([^/]+)$#',  'lowongan_update',     false],
        ['DELETE', '#^lowongan/([^/]+)$#', 'lowongan_destroy',   false],

        // ---------------- Lamaran ----------------
        ['GET',  '#^lamaran$#',           'lamaran_index',       false],
        ['POST', '#^lamaran$#',           'lamaran_store',       false],
        ['GET',  '#^lamaran/([^/]+)/cv$#', 'lamaran_unduh_cv',   false],
        ['GET',  '#^lamaran/([^/]+)$#',   'lamaran_show',        false],
        ['PATCH', '#^lamaran/([^/]+)$#',  'lamaran_update_status', false],
        ['DELETE', '#^lamaran/([^/]+)$#', 'lamaran_destroy',     false],

        // ---------------- Log API (khusus admin) ----------------
        ['GET',  '#^logs/eksternal$#',    'logs_eksternal',      false],
        ['GET',  '#^logs$#',              'logs_index',          false],
        ['GET',  '#^log$#',               'logs_legacy',         false],  // alias UTS
    ];
}

// Rute publik khusus proxy API eksternal (wilayah & geocode).
// Dipisah ke fungsi sendiri agar tabel rute utama tetap ringkas.
function daftar_rute_wilayah(): array
{
    return [
        ['GET', '#^wilayah/provinsi$#',            'wilayah_provinsi',  true],
        ['GET', '#^wilayah/kabupaten/([^/]+)$#',   'wilayah_kabupaten', true],
        ['GET', '#^wilayah/kecamatan/([^/]+)$#',   'wilayah_kecamatan', true],
        ['GET', '#^wilayah/kelurahan/([^/]+)$#',   'wilayah_kelurahan', true],
        ['GET', '#^wilayah/cari$#',                'wilayah_cari',      true],
        ['GET', '#^wilayah/reverse$#',             'wilayah_reverse',   true],
    ];
}

function health_check(): void
{
    kirim([
        'status'   => 'sukses',
        'pesan'    => 'API Lowongan Kerja HireHub aktif',
        'aplikasi' => 'HireHub',
    ]);
}

// Mencari rute yang cocok lalu menjalankan handler-nya.
function jalankan_rute(string $path, string $method): void
{
    $rute = array_merge(daftar_rute(), daftar_rute_wilayah());
    $pathAdaMethodSalah = false;

    foreach ($rute as $satu) {
        [$methodRute, $pola, $handler, $publik] = $satu;

        if (!preg_match($pola, $path, $cocok)) {
            continue;
        }

        // Path cocok tetapi method berbeda -> catat untuk jawaban 405
        if ($methodRute !== $method) {
            $pathAdaMethodSalah = true;
            continue;
        }

        // Rute dengan kurung tangkap (mis. wilayah/kabupaten/31) menerima
        // nilai tangkapan sebagai argumen; rute tanpa tangkapan dipanggil polos.
        $arg = $cocok[1] ?? null;

        if ($publik) {
            $arg === null ? $handler() : $handler($arg);
            return;
        }

        // Endpoint terproteksi: periksa JWT dulu, baru jalankan handler
        wajib_login();
        $arg === null ? $handler() : $handler($arg);
        return;
    }

    if ($pathAdaMethodSalah) {
        kirim(['status' => 'error', 'pesan' => 'Method tidak diizinkan untuk endpoint ini'], 405);
    }

    kirim(['status' => 'error', 'pesan' => 'Alamat tidak ditemukan'], 404);
}
