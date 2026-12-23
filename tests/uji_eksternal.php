<?php
// =====================================================================
// tests/uji_eksternal.php -- Pengujian Tahap 4: Integrasi API Eksternal
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Menguji lewat HTTP nyata:
//   A. Sukses  : Emsifa (provinsi/kabupaten/kecamatan/kelurahan) &
//                Nominatim (search/reverse), cache, jeda 1 req/detik.
//   B. Gagal   : koneksi ditolak, cache lama, fallback statis, timeout 5 dtk.
//   C. Log     : setiap pemanggilan API tercatat di log_eksternal,
//                cache HIT tidak menambah log, endpoint admin aman.
//   D. Aplikasi inti tetap berjalan saat API eksternal mati.
//
// Cara menjalankan (dari root proyek):
//   php tests/uji_eksternal.php <base_url> <path_.env> [--slow=http://127.0.0.1:8013]
// Contoh (Apache Laragon):
//   php tests/uji_eksternal.php http://localhost/uts-loker-laelarustiani-23670004/server C:\laragon\www\uts-loker-laelarustiani-23670004\.env
//
// CATATAN: skrip ini SEMENTARA mengubah baris EMSIFA_BASE_URL dan
// NOMINATIM_BASE_URL di file .env yang diberikan, lalu SELALU
// mengembalikannya seperti semula saat selesai (shutdown function).
// =====================================================================

$base     = rtrim($argv[1] ?? 'http://localhost/uts-loker-laelarustiani-23670004/server', '/');
$envPath  = $argv[2] ?? realpath(__DIR__ . '/../.env');
$slowBase = 'http://127.0.0.1:8013';
foreach ($argv as $a) {
    if (str_starts_with($a, '--slow=')) {
        $slowBase = rtrim(substr($a, 7), '/');
    }
}
$projectDir = dirname($envPath);
$cacheDir   = $projectDir . '/server/storage/cache';

if (!is_file($envPath)) {
    fwrite(STDERR, "File .env tidak ditemukan: $envPath\n");
    exit(2);
}

$envAsli = file_get_contents($envPath);
// Selalu kembalikan .env seperti semula, apa pun yang terjadi.
register_shutdown_function(function () use ($envPath, $envAsli) {
    @file_put_contents($envPath, $envAsli);
    @chmod($envPath, 0644);
});

$lulus = 0;
$gagal = 0;
$jumlahRequest = 0;
$daftarGagal = [];

// ---------------------------------------------------------------------
// Helper HTTP
// ---------------------------------------------------------------------
function req(string $method, string $path, $body = null, ?string $token = null): array
{
    global $base, $jumlahRequest;
    for ($percobaan = 1; $percobaan <= 2; $percobaan++) {
        $ch = curl_init($base . $path);
        $headers = ['Accept: application/json'];
        if ($token !== null) {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 25,
            CURLOPT_HEADER         => true,
        ]);
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        }
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        $respons = curl_exec($ch);
        $ukuranHeader = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        $jumlahRequest++;

        $rawHeader = $respons === false ? '' : substr($respons, 0, $ukuranHeader);
        $rawBody   = $respons === false ? '' : substr($respons, $ukuranHeader);
        $json      = json_decode($rawBody, true);

        // Rate limit global (bukan yang diuji di sini): tunggu lalu ulangi sekali
        if ($percobaan === 1 && $status === 429 && is_array($json) && str_contains((string) ($json['pesan'] ?? ''), 'Terlalu banyak request')) {
            echo "   [info] Rate limit global terpicu, menunggu 62 detik...\n";
            sleep(62);
            continue;
        }
        return ['status' => $status, 'json' => $json, 'raw' => $rawBody, 'headers' => $rawHeader];
    }
    return ['status' => 0, 'json' => null, 'raw' => '', 'headers' => ''];
}

function cek(string $nama, bool $kondisi, string $detail = ''): void
{
    global $lulus, $gagal, $daftarGagal;
    if ($kondisi) {
        $lulus++;
        echo "  [PASS] $nama\n";
    } else {
        $gagal++;
        $daftarGagal[] = $nama;
        echo "  [FAIL] $nama" . ($detail !== '' ? "  << $detail" : '') . "\n";
    }
}

function judul(string $teks): void
{
    echo "\n" . $teks . "\n";
}

// Ubah satu baris KEY=nilai di file .env (langsung dibaca PHP tiap request).
function env_ubah(string $key, string $nilai): void
{
    global $envPath;
    $isi  = file_get_contents($envPath);
    $pola = '/^' . preg_quote($key, '/') . '=.*$/m';
    $baru = preg_replace_callback($pola, function () use ($key, $nilai) {
        return $key . '=' . $nilai;
    }, $isi, 1, $jumlah);
    if ($jumlah === 0) {
        $baru = rtrim((string) $isi) . "\n" . $key . '=' . $nilai . "\n";
    }
    file_put_contents($envPath, $baru);
    clearstatcache(true, $envPath);
}

// Kosongkan isi folder cache (file saja).
function cache_kosongkan(string $folder): void
{
    global $cacheDir;
    $dir = $cacheDir . '/' . $folder;
    if (!is_dir($dir)) {
        return;
    }
    foreach (glob($dir . '/*') ?: [] as $f) {
        if (is_file($f) && basename($f) !== '_jeda_nominatim.txt') {
            @unlink($f);
        }
    }
}

// Buat satu file cache seolah sudah kedaluwarsa (untuk uji "cache_lama").
function cache_buat_kedaluwarsa(string $file, int $detikLalu = 120): bool
{
    if (!is_file($file)) {
        return false;
    }
    $obj = json_decode((string) file_get_contents($file), true);
    if (!is_array($obj)) {
        return false;
    }
    $obj['kedaluwarsa'] = time() - $detikLalu;
    file_put_contents($file, json_encode($obj));
    return true;
}

function ada_id(array $daftar, string $id): bool
{
    foreach ($daftar as $item) {
        if (isset($item['id']) && (string) $item['id'] === $id) {
            return true;
        }
    }
    return false;
}

function total_log_eksternal(string $token): int
{
    $r = req('GET', '/logs/eksternal?per_page=1', null, $token);
    return (int) ($r['json']['meta']['total'] ?? -1);
}

echo "===============================================================\n";
echo "PENGUJIAN TAHAP 4 - INTEGRASI API EKSTERNAL (EMSIFA + NOMINATIM)\n";
echo "Target   : $base\n";
echo "File .env: $envPath\n";
echo "Cache    : $cacheDir\n";
echo "===============================================================\n";

// ---------------------------------------------------------------------
// Persiapan: token admin, kosongkan cache agar panggilan jaringan nyata
// ---------------------------------------------------------------------
cache_kosongkan('wilayah');
cache_kosongkan('geocode');

$r = req('POST', '/auth/login', ['username' => 'admin', 'password' => 'admin123']);
$tokenAdmin = $r['json']['token'] ?? '';
cek('Login admin untuk pengujian -> 200 + token', $r['status'] === 200 && $tokenAdmin !== '', 'status=' . $r['status']);

$r = req('POST', '/auth/login', ['username' => 'perekrut', 'password' => 'perekrut123']);
$tokenPerekrut = $r['json']['token'] ?? '';
cek('Login perekrut untuk uji otorisasi log -> 200', $r['status'] === 200 && $tokenPerekrut !== '', 'status=' . $r['status']);

$r = req('POST', '/auth/login', ['username' => 'pelamar', 'password' => 'pelamar123']);
$tokenPelamar = $r['json']['token'] ?? '';
cek('Login pelamar untuk uji otorisasi log -> 200', $r['status'] === 200 && $tokenPelamar !== '', 'status=' . $r['status']);

$logAwal = total_log_eksternal($tokenAdmin);
cek('Endpoint GET /logs/eksternal admin dapat diakses (total awal >= 0)', $logAwal >= 0, 'total=' . $logAwal);

// =====================================================================
judul('A. EMSIFA - KONDISI SUKSES (akses publik / tanpa token)');

$r = req('GET', '/wilayah/provinsi');
$d = $r['json']['data'] ?? [];
cek('GET /wilayah/provinsi tanpa token -> 200, sumber=jaringan, 34 provinsi', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($d) === 34 && ada_id($d, '31'), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? '') . ' jumlah=' . count($d));
cek('Item provinsi berformat {id, nama}', isset($d[0]['id'], $d[0]['nama']) && $d[0]['nama'] === 'ACEH');
cek('Respons sukses tidak memuat peringatan', !isset($r['json']['peringatan']));

$logSetelahProvinsi = total_log_eksternal($tokenAdmin);
cek('Panggilan pertama ke Emsifa menambah 1 baris log_eksternal', $logSetelahProvinsi === $logAwal + 1, "sebelum=$logAwal sesudah=$logSetelahProvinsi");

$r = req('GET', '/wilayah/provinsi');
cek('GET /wilayah/provinsi kedua kali -> 200, sumber=cache (tanpa panggil API)', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'cache' && count($r['json']['data'] ?? []) === 34, 'sumber=' . ($r['json']['sumber'] ?? ''));
cek('Cache HIT tidak menambah baris log_eksternal', total_log_eksternal($tokenAdmin) === $logSetelahProvinsi);

$r = req('GET', '/wilayah/kabupaten/31');
$d = $r['json']['data'] ?? [];
$jaksel = null;
foreach ($d as $item) {
    if (($item['id'] ?? '') === '3171') {
        $jaksel = $item['nama'];
    }
}
cek('GET /wilayah/kabupaten/31 -> 200, sumber=jaringan, ada 3171 KOTA JAKARTA SELATAN', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && $jaksel === 'KOTA JAKARTA SELATAN' && isset($d[0]['induk']) && $d[0]['induk'] === '31', 'status=' . $r['status'] . ' nama=' . ($jaksel ?? 'null'));

$r = req('GET', '/wilayah/kabupaten/31');
cek('GET /wilayah/kabupaten/31 kedua kali -> sumber=cache', ($r['json']['sumber'] ?? '') === 'cache');

$r = req('GET', '/wilayah/kecamatan/3171');
$kec = $r['json']['data'] ?? [];
cek('GET /wilayah/kecamatan/3171 -> 200, sumber=jaringan, data kecamatan tidak kosong', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($kec) > 0 && isset($kec[0]['id'], $kec[0]['nama'], $kec[0]['induk']), 'status=' . $r['status'] . ' jumlah=' . count($kec));
$idKec = (string) ($kec[0]['id'] ?? '');

$r = req('GET', '/wilayah/kelurahan/' . $idKec);
$kel = $r['json']['data'] ?? [];
cek('GET /wilayah/kelurahan/' . $idKec . ' -> 200, sumber=jaringan, data kelurahan tidak kosong', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($kel) > 0 && isset($kel[0]['id'], $kel[0]['nama'], $kel[0]['induk']), 'status=' . $r['status'] . ' jumlah=' . count($kel));

$r = req('GET', '/wilayah/kabupaten/abc');
cek('GET /wilayah/kabupaten/abc -> 422 (ID harus angka)', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/provinsi/extra');
cek('GET /wilayah/provinsi/extra -> 404 (alamat tidak ada)', $r['status'] === 404, 'status=' . $r['status']);

// =====================================================================
judul('B. NOMINATIM - KONDISI SUKSES (search + reverse)');

$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Monas Jakarta') . '&limit=3');
$cari = $r['json']['data'] ?? [];
$pertama = $cari[0] ?? [];
cek('GET /wilayah/cari?q=Monas Jakarta -> 200, sumber=jaringan, data berisi koordinat', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($cari) >= 1 && isset($pertama['nama'], $pertama['lat'], $pertama['lon']) && is_float($pertama['lat']) && is_float($pertama['lon']), 'status=' . $r['status'] . ' jumlah=' . count($cari));
cek('Koordinat Monas berada di sekitar Jakarta (-6.2..-6.1, 106.8..106.9)', ($pertama['lat'] ?? 0) > -6.3 && ($pertama['lat'] ?? 0) < -6.0 && ($pertama['lon'] ?? 0) > 106.7 && ($pertama['lon'] ?? 0) < 107.0, 'lat=' . ($pertama['lat'] ?? '') . ' lon=' . ($pertama['lon'] ?? ''));
$logSetelahCari = total_log_eksternal($tokenAdmin);

$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Monas Jakarta') . '&limit=3');
cek('Pencarian yang sama kedua kali -> sumber=cache, data sama', ($r['json']['sumber'] ?? '') === 'cache' && ($r['json']['data'][0]['nama'] ?? '') === ($pertama['nama'] ?? 'x'));
cek('Cache HIT geocode tidak menambah log_eksternal', total_log_eksternal($tokenAdmin) === $logSetelahCari);

$r = req('GET', '/wilayah/cari?q=a');
cek('GET /wilayah/cari?q=a (kurang dari 2 karakter) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/cari');
cek('GET /wilayah/cari tanpa q -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/cari?q=Monas&limit=99');
cek('GET /wilayah/cari limit=99 (di luar 1-10) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/reverse?lat=-6.1754&lon=106.8272');
$rev = $r['json']['data'] ?? null;
cek('GET /wilayah/reverse?lat=-6.1754&lon=106.8272 -> 200, sumber=jaringan, ada nama alamat', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && is_array($rev) && !empty($rev['nama']) && isset($rev['lat'], $rev['lon']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? '') . ' nama=' . substr((string) ($rev['nama'] ?? ''), 0, 80));
cek('Hasil reverse menyebut wilayah Jakarta (nama mengandung "Jakarta")', stripos((string) ($rev['nama'] ?? ''), 'Jakarta') !== false, 'nama=' . substr((string) ($rev['nama'] ?? ''), 0, 100));

$r = req('GET', '/wilayah/reverse?lat=-6.1754&lon=106.8272');
cek('Reverse dengan koordinat sama -> sumber=cache', ($r['json']['sumber'] ?? '') === 'cache');

$r = req('GET', '/wilayah/reverse?lat=abc&lon=106.8');
cek('Reverse lat bukan angka -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/reverse?lat=100&lon=106.8');
cek('Reverse lat=100 (di luar -90..90) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/wilayah/reverse?lat=-6.2');
cek('Reverse tanpa lon -> 422', $r['status'] === 422, 'status=' . $r['status']);

// --- Jeda minimum 1 request/detik ke Nominatim ---
$t0 = microtime(true);
$r1 = req('GET', '/wilayah/cari?q=' . rawurlencode('Stasiun Bandung'));
$r2 = req('GET', '/wilayah/cari?q=' . rawurlencode('Alun Alun Surabaya'));
$elapsed = microtime(true) - $t0;
cek('Dua pencarian baru berturut-turut -> keduanya 200 sumber=jaringan', $r1['status'] === 200 && $r2['status'] === 200 && ($r1['json']['sumber'] ?? '') === 'jaringan' && ($r2['json']['sumber'] ?? '') === 'jaringan', 'status=' . $r1['status'] . ',' . $r2['status']);
cek('Jeda antar panggilan Nominatim >= 1 detik (terukur ' . number_format($elapsed, 2) . ' dtk)', $elapsed >= 1.0, 'elapsed=' . $elapsed);

// =====================================================================
judul('C. KONDISI GAGAL - KONEKSI DITOLAK, CACHE LAMA, FALLBACK');

// Alihkan kedua layanan ke port yang tidak melayani apa pun (koneksi ditolak).
env_ubah('EMSIFA_BASE_URL', 'http://127.0.0.1:9/api');
env_ubah('NOMINATIM_BASE_URL', 'http://127.0.0.1:9');

// C1. Emsifa: kabupaten belum pernah di-cache -> fallback statis
$r = req('GET', '/wilayah/kabupaten/32');
$d = $r['json']['data'] ?? [];
cek('Emsifa mati + belum ada cache -> 200, sumber=fallback, tetap ada data cadangan (3273 KOTA BANDUNG)', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'fallback' && ada_id($d, '3273') && !empty($r['json']['peringatan']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? '') . ' jumlah=' . count($d));
echo '   peringatan: ' . ($r['json']['peringatan'] ?? '-') . "\n";

// C2. Emsifa: provinsi masih ada cache segar -> tetap terlayani dari cache
$r = req('GET', '/wilayah/provinsi');
cek('Emsifa mati + cache masih segar -> 200, sumber=cache, 34 provinsi tetap tersedia', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'cache' && count($r['json']['data'] ?? []) === 34, 'sumber=' . ($r['json']['sumber'] ?? ''));

// C3. Emsifa: cache kedaluwarsa -> pakai cache lama (bukan kosong)
$fileProvinsi = $cacheDir . '/wilayah/provinsi.json';
$okStale = cache_buat_kedaluwarsa($fileProvinsi);
$r = req('GET', '/wilayah/provinsi');
cek('Emsifa mati + cache kedaluwarsa -> 200, sumber=cache_lama, data lama tetap dipakai + peringatan', $okStale && $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'cache_lama' && count($r['json']['data'] ?? []) === 34 && !empty($r['json']['peringatan']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? '') . ' stale=' . ($okStale ? 'ya' : 'tidak'));
echo '   peringatan: ' . ($r['json']['peringatan'] ?? '-') . "\n";

// C4. Emsifa: tidak ada cache & tidak ada data cadangan (kode wilayah asing)
$r = req('GET', '/wilayah/kabupaten/999999');
cek('Emsifa mati + tanpa cache & tanpa data cadangan -> 200, sumber=fallback, data=[] + peringatan manual', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'fallback' && ($r['json']['data'] ?? null) === [] && !empty($r['json']['peringatan']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? ''));

// C5. Emsifa: kode error dari API? (disimulasikan lewat HTTP 500 nanti di server lokal)
// C6. Nominatim: pencarian baru saat API mati -> fallback kosong + peringatan
$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Kota Fiktif Uji Gagal'));
cek('Nominatim mati + belum ada cache -> 200, sumber=fallback, data=[], peringatan jelas', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'fallback' && ($r['json']['data'] ?? null) === [] && !empty($r['json']['peringatan']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? ''));
echo '   peringatan: ' . ($r['json']['peringatan'] ?? '-') . "\n";

// C7. Nominatim: cache masih segar -> tetap dilayani
$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Monas Jakarta') . '&limit=3');
cek('Nominatim mati + cache segar -> 200, sumber=cache, data Monas tetap ada', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'cache' && count($r['json']['data'] ?? []) >= 1, 'sumber=' . ($r['json']['sumber'] ?? ''));

// C8. Nominatim: cache kedaluwarsa -> cache lama
$keyMonas = 'cari_' . md5('monas jakarta|3');
$fileMonas = $cacheDir . '/geocode/' . $keyMonas . '.json';
$okStale = cache_buat_kedaluwarsa($fileMonas);
$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Monas Jakarta') . '&limit=3');
cek('Nominatim mati + cache kedaluwarsa -> 200, sumber=cache_lama, data Monas tetap ada + peringatan', $okStale && $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'cache_lama' && count($r['json']['data'] ?? []) >= 1 && !empty($r['json']['peringatan']), 'stale=' . ($okStale ? 'ya' : 'tidak') . ' sumber=' . ($r['json']['sumber'] ?? ''));

// C9. Nominatim: reverse tanpa cache saat API mati -> data null + peringatan
$r = req('GET', '/wilayah/reverse?lat=-7.0001&lon=110.0001');
cek('Nominatim mati + reverse tanpa cache -> 200, sumber=fallback, data=null + peringatan', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'fallback' && array_key_exists('data', $r['json'] ?? []) && $r['json']['data'] === null && !empty($r['json']['peringatan']), 'status=' . $r['status'] . ' sumber=' . ($r['json']['sumber'] ?? ''));

// C10. Aplikasi inti tetap dapat digunakan saat API eksternal mati
$r = req('GET', '/lowongan', null, $tokenPelamar);
cek('Saat API eksternal mati, GET /lowongan tetap 200 (total 8)', $r['status'] === 200 && (int) ($r['json']['meta']['total'] ?? 0) === 8, 'status=' . $r['status'] . ' total=' . ($r['json']['meta']['total'] ?? ''));
$r = req('GET', '/auth/me', null, $tokenAdmin);
cek('Saat API eksternal mati, GET /auth/me admin tetap 200', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'admin', 'status=' . $r['status']);
$r = req('GET', '/logs?per_page=5', null, $tokenAdmin);
cek('Saat API eksternal mati, GET /logs admin tetap 200', $r['status'] === 200 && count($r['json']['data'] ?? []) > 0, 'status=' . $r['status']);

// C11. Kegagalan tercatat di log_eksternal
$r = req('GET', '/logs/eksternal?sukses=0&per_page=100', null, $tokenAdmin);
$logGagal = $r['json']['data'] ?? [];
$adaEmsifaGagal = false;
$adaNominatimGagal = false;
foreach ($logGagal as $lg) {
    if ($lg['layanan'] === 'emsifa' && $lg['sukses'] === false && $lg['status_http'] === null) {
        $adaEmsifaGagal = true;
    }
    if ($lg['layanan'] === 'nominatim' && $lg['sukses'] === false) {
        $adaNominatimGagal = true;
    }
}
cek('Log eksternal mencatat kegagalan Emsifa (sukses=false, status_http=null, pesan cURL)', $adaEmsifaGagal && count($logGagal) >= 6, 'jumlah_gagal=' . count($logGagal));
cek('Log eksternal mencatat kegagalan Nominatim', $adaNominatimGagal);
echo '   contoh log gagal: ' . json_encode(array_slice($logGagal, 0, 2), JSON_UNESCAPED_UNICODE) . "\n";

// =====================================================================
judul('D. TIMEOUT MAKSIMAL 5 DETIK (server lambat ' . $slowBase . ')');

cache_kosongkan('wilayah');
// Hanya kabupaten_33 yang belum pernah di-cache? Bersihkan semua file kabupaten agar pasti belum ada.
env_ubah('EMSIFA_BASE_URL', $slowBase . '/api');
$t0 = microtime(true);
$r = req('GET', '/wilayah/kabupaten/33');
$elapsed = microtime(true) - $t0;
$d = $r['json']['data'] ?? [];
cek('API lambat 10 dtk -> request selesai <= 8 dtk (timeout 5 dtk dihormati), terukur ' . number_format($elapsed, 2) . ' dtk', $r['status'] === 200 && $elapsed >= 4.5 && $elapsed <= 8.5, 'elapsed=' . $elapsed . ' status=' . $r['status']);
cek('Hasil saat timeout -> 200, sumber=fallback, data cadangan (3374 KOTA SEMARANG) + peringatan', ($r['json']['sumber'] ?? '') === 'fallback' && ada_id($d, '3374') && !empty($r['json']['peringatan']), 'sumber=' . ($r['json']['sumber'] ?? '') . ' jumlah=' . count($d));

$r = req('GET', '/logs/eksternal?layanan=emsifa&sukses=0&per_page=1', null, $tokenAdmin);
$logTimeout = $r['json']['data'][0] ?? [];
cek('Log eksternal mencatat durasi timeout sekitar 5000 ms (>= 4500 ms)', isset($logTimeout['durasi_ms']) && $logTimeout['durasi_ms'] >= 4500 && $logTimeout['durasi_ms'] <= 6500 && !empty($logTimeout['pesan']), 'durasi=' . ($logTimeout['durasi_ms'] ?? 'null') . ' pesan=' . substr((string) ($logTimeout['pesan'] ?? ''), 0, 100));

// =====================================================================
judul('E. PENGEMBALIAN KONFIGURASI & PULIH KEMBALI');

env_ubah('EMSIFA_BASE_URL', 'https://www.emsifa.com/api-wilayah-indonesia/api');
env_ubah('NOMINATIM_BASE_URL', 'https://nominatim.openstreetmap.org');

// File cache provinsi & Monas tadi sengaja dibuat kedaluwarsa -> kini harus refresh.
$r = req('GET', '/wilayah/provinsi');
cek('Setelah konfigurasi dipulihkan: /wilayah/provinsi refresh dari jaringan (sumber=jaringan, 34)', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($r['json']['data'] ?? []) === 34, 'sumber=' . ($r['json']['sumber'] ?? ''));
$r = req('GET', '/wilayah/kabupaten/31');
cek('Setelah dipulihkan: /wilayah/kabupaten/31 tetap dapat diakses (cache/jaringan)', $r['status'] === 200 && count($r['json']['data'] ?? []) > 0 && in_array($r['json']['sumber'] ?? '', ['cache', 'jaringan'], true), 'sumber=' . ($r['json']['sumber'] ?? ''));
$r = req('GET', '/wilayah/cari?q=' . rawurlencode('Monas Jakarta') . '&limit=3');
cek('Setelah dipulihkan: pencarian Monas refresh dari jaringan (sumber=jaringan)', $r['status'] === 200 && ($r['json']['sumber'] ?? '') === 'jaringan' && count($r['json']['data'] ?? []) >= 1, 'sumber=' . ($r['json']['sumber'] ?? ''));

// =====================================================================
judul('F. OTORISASI & FILTER /logs/eksternal');

$r = req('GET', '/logs/eksternal');
cek('GET /logs/eksternal tanpa token -> 401', $r['status'] === 401, 'status=' . $r['status']);

$r = req('GET', '/logs/eksternal', null, $tokenPerekrut);
cek('GET /logs/eksternal oleh perekrut -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = req('GET', '/logs/eksternal', null, $tokenPelamar);
cek('GET /logs/eksternal oleh pelamar -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = req('GET', '/logs/eksternal?per_page=100', null, $tokenAdmin);
$semuaLog = $r['json']['data'] ?? [];
$ring = $r['json']['ringkasan'] ?? [];
cek('Admin GET /logs/eksternal -> 200, data + meta + ringkasan (total/berhasil/gagal/emsifa/nominatim/rata_durasi_ms)', $r['status'] === 200 && count($semuaLog) > 0 && isset($ring['total'], $ring['berhasil'], $ring['gagal'], $ring['emsifa'], $ring['nominatim'], $ring['rata_durasi_ms']), 'status=' . $r['status'] . ' ringkasan=' . json_encode($ring));
cek('Ringkasan: total = berhasil + gagal, berhasil > 0, gagal > 0, emsifa > 0, nominatim > 0', $ring['total'] === $ring['berhasil'] + $ring['gagal'] && $ring['berhasil'] > 0 && $ring['gagal'] > 0 && $ring['emsifa'] > 0 && $ring['nominatim'] > 0, 'ringkasan=' . json_encode($ring));

$r = req('GET', '/logs/eksternal?layanan=nominatim&per_page=100', null, $tokenAdmin);
$semuaNominatim = true;
foreach (($r['json']['data'] ?? []) as $lg) {
    if ($lg['layanan'] !== 'nominatim') {
        $semuaNominatim = false;
    }
}
cek('Filter layanan=nominatim -> hanya baris nominatim', $r['status'] === 200 && count($r['json']['data'] ?? []) > 0 && $semuaNominatim);

$r = req('GET', '/logs/eksternal?layanan=emsifa&sukses=1&per_page=100', null, $tokenAdmin);
$semuaSukses = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $lg) {
    if ($lg['layanan'] !== 'emsifa' || $lg['sukses'] !== true) {
        $semuaSukses = false;
    }
}
cek('Filter layanan=emsifa&sukses=1 -> hanya baris sukses Emsifa', $r['status'] === 200 && $semuaSukses);

$r = req('GET', '/logs/eksternal?layanan=lain', null, $tokenAdmin);
cek('Filter layanan tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/logs/eksternal?sukses=2', null, $tokenAdmin);
cek('Filter sukses tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = req('GET', '/logs/eksternal?page=2&per_page=5', null, $tokenAdmin);
cek('Paginasi /logs/eksternal?page=2&per_page=5 -> 5 data, meta page=2', $r['status'] === 200 && count($r['json']['data'] ?? []) === 5 && ($r['json']['meta']['page'] ?? 0) === 2, 'status=' . $r['status'] . ' jumlah=' . count($r['json']['data'] ?? []));

$adaQuery = false;
$bocorToken = false;
foreach ($semuaLog as $lg) {
    if (str_contains((string) $lg['endpoint'], '?') || str_contains((string) $lg['endpoint'], 'Monas')) {
        $adaQuery = true;
    }
    if (stripos((string) $lg['pesan'], 'Bearer ') !== false) {
        $bocorToken = true;
    }
}
cek('Kolom endpoint log tidak memuat query string/teks pencarian pengguna', !$adaQuery);
cek('Kolom pesan log tidak memuat token', !$bocorToken);

// =====================================================================
echo "\n===============================================================\n";
$total = $lulus + $gagal;
echo "HASIL: $lulus dari $total pengujian LULUS" . ($gagal > 0 ? ", $gagal GAGAL" : '') . "\n";
echo "Total request HTTP yang dikirim skrip ini: $jumlahRequest\n";
if ($gagal > 0) {
    echo "Daftar gagal:\n";
    foreach ($daftarGagal as $g) {
        echo "  - $g\n";
    }
}
echo "File .env dikembalikan otomatis saat skrip selesai.\n";
echo "===============================================================\n";
exit($gagal === 0 ? 0 : 1);
