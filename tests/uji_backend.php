<?php
// =====================================================================
// tests/uji_backend.php -- Pengujian otomatis backend HireHub (Tahap 3)
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Menguji lewat HTTP nyata ke server:
//   - Register & login JWT (semua role) + token palsu/kedaluwarsa
//   - Otorisasi role & kepemilikan data (401, 403, 404, 409, 422)
//   - CRUD lowongan + pencarian, filter, urutan, paginasi
//   - CRUD lamaran + upload CV (valid / tipe salah / palsu / terlalu besar)
//   - Logging /logs + filter + durasi + tidak membocorkan rahasia
//   - Rate limiting login
//
// Cara menjalankan (dari root proyek):
//   php tests/uji_backend.php
//   php tests/uji_backend.php http://localhost/uts-loker-laelarustiani-23670004/server
// =====================================================================

$base = $argv[1] ?? 'http://localhost/uts-loker-laelarustiani-23670004/server';
$base = rtrim($base, '/');

$lulus = 0;
$gagal = 0;
$jumlahRequest = 0;
$daftarGagal = [];

// ---------------------------------------------------------------------
// Helper HTTP
// ---------------------------------------------------------------------
function kirim_request(string $method, string $path, $body = null, ?string $token = null, bool $multipart = false, bool $autoRetry = true): array
{
    global $base, $jumlahRequest;

    for ($percobaan = 1; $percobaan <= 2; $percobaan++) {
        $ch = curl_init($base . $path);
        $headers = [];
        if ($token !== null) {
            $headers[] = 'Authorization: Bearer ' . $token;
        }

        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 25);
        curl_setopt($ch, CURLOPT_HEADER, true);

        if ($body !== null) {
            if ($multipart) {
                // $body = ['fields' => [...], 'files' => ['cv' => '/path/file.pdf']]
                $post = $body['fields'] ?? [];
                foreach (($body['files'] ?? []) as $namaField => $pathFile) {
                    $post[$namaField] = new CURLFile($pathFile, 'application/octet-stream', basename($pathFile));
                }
                curl_setopt($ch, CURLOPT_POSTFIELDS, $post);
            } else {
                $headers[] = 'Content-Type: application/json';
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
            }
        }

        if ($headers) {
            curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        }

        $respons = curl_exec($ch);
        $ukuranHeader = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $error = curl_error($ch);
        curl_close($ch);
        $jumlahRequest++;

        $rawHeader = $respons === false ? '' : substr($respons, 0, $ukuranHeader);
        $rawBody   = $respons === false ? '' : substr($respons, $ukuranHeader);

        // Rate limit global (bukan rate limit login): tunggu 62 detik lalu ulangi sekali
        if ($autoRetry && $status === 429 && stripos($rawBody, 'Terlalu banyak request') !== false && $percobaan === 1) {
            echo "   [info] Rate limit global terpicu, menunggu 62 detik lalu mencoba ulang...\n";
            sleep(62);
            continue;
        }

        return [
            'status'       => $status,
            'json'         => json_decode($rawBody, true),
            'raw'          => $rawBody,
            'content_type' => $contentType,
            'headers'      => $rawHeader,
            'error'        => $error,
        ];
    }

    return ['status' => 0, 'json' => null, 'raw' => '', 'content_type' => '', 'headers' => '', 'error' => 'retry habis'];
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

function jwt_payload(string $token): array
{
    $bagian = explode('.', $token);
    if (count($bagian) !== 3) {
        return [];
    }
    $isi = base64_decode(strtr($bagian[1], '-_', '+/'));
    $data = json_decode((string) $isi, true);
    return is_array($data) ? $data : [];
}

function login(string $username, string $password): array
{
    $r = kirim_request('POST', '/auth/login', ['username' => $username, 'password' => $password]);
    return [$r, $r['json']['token'] ?? null];
}

echo "===============================================================\n";
echo "PENGUJIAN BACKEND HIREHUB - TAHAP 3\n";
echo "Target: $base\n";
echo "===============================================================\n";

// Folder file uji CV
$dirUji = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'jc_cv_uji_' . getmypid();
@mkdir($dirUji, 0777, true);

$filePdfValid = $dirUji . DIRECTORY_SEPARATOR . 'cv_valid.pdf';
file_put_contents($filePdfValid, "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");

$filePdfPalsu = $dirUji . DIRECTORY_SEPARATOR . 'cv_palsu.pdf';
file_put_contents($filePdfPalsu, "ini cuma teks biasa yang diberi nama .pdf, bukan dokumen PDF sungguhan.\n");

$fileTxt = $dirUji . DIRECTORY_SEPARATOR . 'cv_skrip.txt';
file_put_contents($fileTxt, "bukan dokumen cv\n");

$filePdfBesar = $dirUji . DIRECTORY_SEPARATOR . 'cv_besar.pdf';
file_put_contents($filePdfBesar, "%PDF-1.4\n" . str_repeat("A", 2 * 1024 * 1024 + 200000) . "\n%%EOF\n");

$acak = (string) random_int(100000, 999999);
$usernameBaru = 'uji' . $acak;
$emailBaru = 'uji' . $acak . '@contoh.test';

// =====================================================================
judul('1. HEALTH CHECK, CORS, ROUTING');
$r = kirim_request('GET', '/');
cek('GET / -> 200 dan aplikasi HireHub', $r['status'] === 200 && ($r['json']['aplikasi'] ?? '') === 'HireHub', 'status=' . $r['status']);

$r = kirim_request('OPTIONS', '/lowongan');
cek('OPTIONS /lowongan (preflight CORS) -> 204', $r['status'] === 204, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan');
cek('GET /lowongan tanpa token -> 401', $r['status'] === 401, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan', null, 'token.asal.asalan');
cek('GET /lowongan dengan token asal-asalan -> 401', $r['status'] === 401, 'status=' . $r['status']);

$r = kirim_request('GET', '/auth/me');
cek('GET /auth/me tanpa token -> 401', $r['status'] === 401, 'status=' . $r['status']);

$r = kirim_request('GET', '/endpoint-tidak-ada', null, 'x');
cek('GET /endpoint-tidak-ada -> 401 dulu (tanpa token) atau 404 setelah login', in_array($r['status'], [401, 404], true), 'status=' . $r['status']);

$r = kirim_request('DELETE', '/auth/login');
cek('DELETE /auth/login (method salah) -> 405', $r['status'] === 405, 'status=' . $r['status']);

// =====================================================================
judul('1b. ENDPOINT PUBLIK LANDING PAGE (TANPA TOKEN)');
$r = kirim_request('GET', '/publik/statistik');
$stat = $r['json']['data'] ?? [];
cek('GET /publik/statistik tanpa token -> 200 + angka nyata dari DB',
    $r['status'] === 200 && ($r['json']['status'] ?? '') === 'sukses'
    && ($stat['total_lowongan'] ?? -1) >= 8 && ($stat['total_perusahaan'] ?? -1) >= 6
    && ($stat['total_perekrut'] ?? -1) >= 2 && ($stat['total_pelamar'] ?? -1) >= 2
    && ($stat['total_lamaran'] ?? -1) >= 0,
    'status=' . $r['status'] . ' data=' . json_encode($stat));

$r = kirim_request('GET', '/publik/lowongan?per_page=50');
$dataPublik = $r['json']['data'] ?? [];
$tanpaKepemilikan = true;
foreach ($dataPublik as $it) {
    if (array_key_exists('user_id', $it) || array_key_exists('pemilik_username', $it) || array_key_exists('pemilik_nama', $it) || array_key_exists('sudah_melamar', $it)) {
        $tanpaKepemilikan = false;
    }
}
cek('GET /publik/lowongan tanpa token -> 200 + daftar lowongan + meta paginasi',
    $r['status'] === 200 && count($dataPublik) >= 8 && isset($r['json']['meta']['total'], $r['json']['meta']['total_halaman'], $r['json']['meta']['per_page']),
    'status=' . $r['status'] . ' jumlah=' . count($dataPublik));
cek('GET /publik/lowongan tidak membocorkan kolom kepemilikan', $tanpaKepemilikan && count($dataPublik) > 0);

$r = kirim_request('GET', '/publik/lowongan?q=Frontend&tipe=Full-time&sort=posisi&order=asc');
$filterCocok = $r['status'] === 200 && ($r['json']['meta']['total'] ?? 0) >= 1;
foreach (($r['json']['data'] ?? []) as $it) {
    if (($it['tipe'] ?? '') !== 'Full-time') { $filterCocok = false; }
}
cek('GET /publik/lowongan?q=Frontend&tipe=Full-time (filter + sort) -> 200', $filterCocok, 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 140));

$r = kirim_request('GET', '/publik/lowongan?sort=password');
cek('GET /publik/lowongan?sort=password -> 422 (whitelist)', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/publik/lowongan/1');
cek('GET /publik/lowongan/1 tanpa token -> 200 + detail tanpa kolom kepemilikan',
    $r['status'] === 200 && (int) ($r['json']['data']['id'] ?? 0) === 1 && !array_key_exists('user_id', $r['json']['data'] ?? []) && !array_key_exists('pemilik_username', $r['json']['data'] ?? []),
    'status=' . $r['status']);

$r = kirim_request('GET', '/publik/lowongan/999999');
cek('GET /publik/lowongan/999999 -> 404', $r['status'] === 404, 'status=' . $r['status']);

$r = kirim_request('GET', '/publik/lowongan/abc');
cek('GET /publik/lowongan/abc -> 400', $r['status'] === 400, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran');
cek('GET /lamaran tanpa token tetap -> 401 (endpoint lama tetap terproteksi)', $r['status'] === 401, 'status=' . $r['status']);

// =====================================================================
judul('2. REGISTER (POST /auth/register)');
$r = kirim_request('POST', '/auth/register', [
    'nama' => 'Pengguna Uji', 'username' => $usernameBaru, 'email' => $emailBaru,
    'password' => 'Rahasia123!', 'role' => 'admin', // percobaan eskalasi role
]);
cek('Register valid -> 201 dan role tetap pelamar (role dari server)', $r['status'] === 201 && ($r['json']['data']['role'] ?? '') === 'pelamar', 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 160));
cek('Respons register tidak memuat password/hash', !str_contains($r['raw'], 'Rahasia123!') && !str_contains($r['raw'], '$2y$'));
$idUserBaru = (int) ($r['json']['data']['id'] ?? 0);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Duplikat', 'username' => $usernameBaru, 'email' => 'lain' . $acak . '@contoh.test', 'password' => 'Rahasia123!']);
cek('Register username duplikat -> 409', $r['status'] === 409, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Duplikat', 'username' => 'lain' . $acak, 'email' => $emailBaru, 'password' => 'Rahasia123!']);
cek('Register email duplikat -> 409', $r['status'] === 409, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Salah', 'username' => 'ab', 'email' => 'ab' . $acak . '@contoh.test', 'password' => 'Rahasia123!']);
cek('Register username < 4 karakter -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Salah', 'username' => 'pakai_spasi', 'email' => 'sp' . $acak . '@contoh.test', 'password' => 'Rahasia123!']);
cek('Register username dengan karakter terlarang -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Salah', 'username' => 'valid' . $acak, 'email' => 'bukan-email', 'password' => 'Rahasia123!']);
cek('Register email tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['nama' => 'Salah', 'username' => 'valid' . $acak, 'email' => 'v' . $acak . '@contoh.test', 'password' => 'pendek']);
cek('Register password < 8 karakter -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/register', ['username' => 'hanya' . $acak]);
cek('Register field tidak lengkap -> 422', $r['status'] === 422, 'status=' . $r['status']);

// JSON rusak (pakai curl manual karena helper selalu meng-encode)
$ch = curl_init($base . '/auth/register');
curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => 'POST', CURLOPT_POSTFIELDS => '{"nama": "rusak", ', CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
curl_exec($ch);
$statusRusak = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
curl_close($ch);
$jumlahRequest++;
cek('Register body JSON rusak -> 400', $statusRusak === 400, 'status=' . $statusRusak);

// =====================================================================
judul('3. LOGIN JWT, KLAIM TOKEN, /auth/me');
[$r, $tokenBaru]  = login($usernameBaru, 'Rahasia123!');
cek('Login user baru hasil register -> 200 + token', $r['status'] === 200 && is_string($tokenBaru) && count(explode('.', $tokenBaru)) === 3, 'status=' . $r['status']);

[$r, $tokenAdmin] = login('admin', 'admin123');
cek('Login admin/admin123 -> 200, role admin', $r['status'] === 200 && ($r['json']['user']['role'] ?? '') === 'admin', 'status=' . $r['status']);
$payload = jwt_payload((string) $tokenAdmin);
cek('Payload JWT berisi sub, username, role, iat, exp', isset($payload['sub'], $payload['username'], $payload['role'], $payload['iat'], $payload['exp']));
cek('Masa berlaku JWT <= 3600 detik (1 jam)', isset($payload['exp'], $payload['iat']) && ($payload['exp'] - $payload['iat']) <= 3600 && ($payload['exp'] - $payload['iat']) > 0, 'selisih=' . (($payload['exp'] ?? 0) - ($payload['iat'] ?? 0)));

[$r, $tokenPerekrut]  = login('perekrut', 'perekrut123');
cek('Login perekrut/perekrut123 -> 200, role perekrut', $r['status'] === 200 && ($r['json']['user']['role'] ?? '') === 'perekrut', 'status=' . $r['status']);

[$r, $tokenPerekrut2] = login('perekrut2', 'perekrut123');
cek('Login perekrut2/perekrut123 -> 200, role perekrut', $r['status'] === 200 && ($r['json']['user']['role'] ?? '') === 'perekrut', 'status=' . $r['status']);

[$r, $tokenPelamar]   = login('pelamar', 'pelamar123');
cek('Login pelamar/pelamar123 -> 200, role pelamar', $r['status'] === 200 && ($r['json']['user']['role'] ?? '') === 'pelamar', 'status=' . $r['status']);

[$r, $tokenLaela]     = login('laela', 'laela123');
cek('Login akun lama laela/laela123 -> 200, role pelamar (dimigrasi dari user)', $r['status'] === 200 && ($r['json']['user']['role'] ?? '') === 'pelamar', 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/login', ['username' => 'admin', 'password' => 'password-salah']);
cek('Login password salah -> 401 pesan seragam', $r['status'] === 401 && ($r['json']['pesan'] ?? '') === 'Username atau password salah', 'status=' . $r['status'] . ' pesan=' . ($r['json']['pesan'] ?? ''));

$r = kirim_request('POST', '/auth/login', ['username' => 'tidak_ada_' . $acak, 'password' => 'apapun123']);
cek('Login username tidak ada -> 401 pesan sama (tidak bocorkan username)', $r['status'] === 401 && ($r['json']['pesan'] ?? '') === 'Username atau password salah', 'status=' . $r['status']);

$r = kirim_request('POST', '/auth/login', ['username' => 'admin']);
cek('Login tanpa password -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/login', ['username' => 'admin', 'password' => 'admin123']);
cek('Alias lama POST /login tetap berfungsi -> 200 + token', $r['status'] === 200 && !empty($r['json']['token']), 'status=' . $r['status']);

$r = kirim_request('GET', '/auth/me', null, $tokenAdmin);
cek('GET /auth/me (admin) -> 200, role admin, ada email', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'admin' && !empty($r['json']['data']['email']), 'status=' . $r['status']);

$r = kirim_request('GET', '/me', null, $tokenPelamar);
cek('Alias lama GET /me (pelamar) -> 200, role pelamar', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'pelamar', 'status=' . $r['status']);

// Token palsu: payload diubah jadi admin
[$h, $p, $s] = explode('.', (string) $tokenPelamar);
$payloadPalsu = rtrim(strtr(base64_encode(json_encode(['sub' => 1, 'username' => 'admin', 'role' => 'admin', 'iat' => time(), 'exp' => time() + 3600])), '+/', '-_'), '=');
$r = kirim_request('GET', '/auth/me', null, "$h.$payloadPalsu.$s");
cek('Token dengan payload diubah (pelamar -> admin) -> 401', $r['status'] === 401, 'status=' . $r['status']);

// Token kedaluwarsa & token dengan kunci rahasia salah (dibuat lokal memakai jwt.php + .env)
$envTeks = (string) @file_get_contents(__DIR__ . '/../.env');
preg_match('/^JWT_SECRET=(.+)$/m', $envTeks, $m);
$secretAsli = trim($m[1] ?? '');
require_once __DIR__ . '/../server/jwt.php';
$tokenKedaluwarsa = buat_token(['sub' => 1, 'username' => 'admin', 'role' => 'admin'], $secretAsli, -10);
$r = kirim_request('GET', '/auth/me', null, $tokenKedaluwarsa);
cek('Token sudah kedaluwarsa (exp lewat) -> 401', $r['status'] === 401, 'status=' . $r['status']);
$tokenKunciSalah = buat_token(['sub' => 1, 'username' => 'admin', 'role' => 'admin'], 'kunci-rahasia-yang-salah', 3600);
$r = kirim_request('GET', '/auth/me', null, $tokenKunciSalah);
cek('Token ditandatangani kunci rahasia lain -> 401', $r['status'] === 401, 'status=' . $r['status']);

// =====================================================================
judul('4. KELOLA PENGGUNA (GET /users, PATCH /users/{id})');
$r = kirim_request('GET', '/users', null, $tokenAdmin);
$users = $r['json']['data'] ?? [];
$tanpaPassword = true;
foreach ($users as $u) {
    if (array_key_exists('password', $u)) {
        $tanpaPassword = false;
    }
}
cek('Admin GET /users -> 200, data pengguna + meta + ringkasan', $r['status'] === 200 && count($users) >= 5 && isset($r['json']['meta']['total'], $r['json']['ringkasan']['pelamar']), 'status=' . $r['status']);
cek('Respons GET /users tidak memuat kolom password', $tanpaPassword);

$r = kirim_request('GET', '/users?role=pelamar&per_page=50', null, $tokenAdmin);
$semuaPelamar = true;
foreach (($r['json']['data'] ?? []) as $u) {
    if ($u['role'] !== 'pelamar') {
        $semuaPelamar = false;
    }
}
cek('GET /users?role=pelamar -> 200, semua role pelamar', $r['status'] === 200 && $semuaPelamar && count($r['json']['data']) >= 2, 'status=' . $r['status']);

$r = kirim_request('GET', '/users?q=perekrut', null, $tokenAdmin);
cek('GET /users?q=perekrut -> 200, menemukan 2 akun perekrut', $r['status'] === 200 && count($r['json']['data'] ?? []) === 2, 'jumlah=' . count($r['json']['data'] ?? []));

$r = kirim_request('GET', '/users', null, $tokenPerekrut);
cek('Perekrut GET /users -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/users', null, $tokenPelamar);
cek('Pelamar GET /users -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/users/' . $idUserBaru, ['role' => 'perekrut'], $tokenAdmin);
cek('Admin PATCH /users/{id} role -> perekrut: 200', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'perekrut', 'status=' . $r['status']);

$r = kirim_request('GET', '/auth/me', null, $tokenBaru);
cek('Perubahan role langsung berlaku pada token yang sama (role dari DB) -> perekrut', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'perekrut', 'role=' . ($r['json']['data']['role'] ?? ''));

$r = kirim_request('PATCH', '/users/' . $idUserBaru, ['role' => 'pelamar'], $tokenAdmin);
cek('Admin PATCH /users/{id} kembali -> pelamar: 200', $r['status'] === 200 && ($r['json']['data']['role'] ?? '') === 'pelamar', 'status=' . $r['status']);

$r = kirim_request('PATCH', '/users/1', ['role' => 'pelamar'], $tokenAdmin);
cek('Admin mengubah role akun sendiri -> 422 (cegah terkunci)', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/users/' . $idUserBaru, ['role' => 'superadmin'], $tokenAdmin);
cek('Admin PATCH role tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/users/999999', ['role' => 'pelamar'], $tokenAdmin);
cek('Admin PATCH pengguna tidak ada -> 404', $r['status'] === 404, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/users/' . $idUserBaru, ['role' => 'admin'], $tokenPerekrut);
cek('Perekrut PATCH /users/{id} -> 403', $r['status'] === 403, 'status=' . $r['status']);

// =====================================================================
judul('5. LOWONGAN: BACA, CARI, FILTER, URUTAN, PAGINASI');
$r = kirim_request('GET', '/lowongan', null, $tokenPelamar);
$totalAwal = (int) ($r['json']['meta']['total'] ?? 0);
cek('Pelamar GET /lowongan -> 200, data + meta paginasi', $r['status'] === 200 && $totalAwal >= 8 && isset($r['json']['meta']['total_halaman']), 'status=' . $r['status'] . ' total=' . $totalAwal);

$r = kirim_request('GET', '/lowongan?per_page=3&page=2&sort=posisi&order=asc', null, $tokenPelamar);
$data = $r['json']['data'] ?? [];
$posisi = array_column($data, 'posisi');
$terurut = $posisi;
sort($terurut, SORT_STRING | SORT_FLAG_CASE);
cek('Paginasi per_page=3&page=2 + sort=posisi&order=asc -> 3 data terurut', $r['status'] === 200 && count($data) === 3 && (($r['json']['meta']['page'] ?? 0) === 2) && $posisi === $terurut, 'status=' . $r['status'] . ' data=' . implode(' | ', $posisi));

$r = kirim_request('GET', '/lowongan?q=Laravel', null, $tokenPelamar);
$adaLaravel = false;
foreach (($r['json']['data'] ?? []) as $l) {
    if ($l['kode_lowongan'] === 'LOKER-007') {
        $adaLaravel = true;
    }
}
cek('Pencarian q=Laravel -> menemukan LOKER-007', $r['status'] === 200 && $adaLaravel, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?lokasi=Bandung&per_page=50', null, $tokenPelamar);
$cocok = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $l) {
    if (stripos($l['lokasi'], 'Bandung') === false) {
        $cocok = false;
    }
}
cek('Filter lokasi=Bandung -> hanya lowongan berlokasi Bandung', $r['status'] === 200 && $cocok, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?tipe=Remote&per_page=50', null, $tokenPelamar);
$cocok = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $l) {
    if ($l['tipe'] !== 'Remote') {
        $cocok = false;
    }
}
cek('Filter tipe=Remote -> hanya lowongan Remote', $r['status'] === 200 && $cocok, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?provinsi_id=31&per_page=50', null, $tokenPelamar);
$cocok = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $l) {
    if ($l['provinsi_id'] !== '31') {
        $cocok = false;
    }
}
cek('Filter provinsi_id=31 (DKI Jakarta) -> hanya lowongan provinsi tsb', $r['status'] === 200 && $cocok, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?sort=password', null, $tokenPelamar);
cek('Sort tidak valid (bukan whitelist) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?order=sideways', null, $tokenPelamar);
cek('Order tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?milik_saya=1&per_page=50', null, $tokenPerekrut);
$semuaMilik = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $l) {
    if ((int) $l['user_id'] !== 3) {
        $semuaMilik = false;
    }
}
cek('Perekrut GET /lowongan?milik_saya=1 -> hanya lowongan miliknya (user_id=3)', $r['status'] === 200 && $semuaMilik, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan?milik_saya=1', null, $tokenPelamar);
cek('Pelamar GET /lowongan?milik_saya=1 -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan/1', null, $tokenPelamar);
cek('GET /lowongan/1 -> 200 detail (LOKER-001) + jumlah_lamaran + sudah_melamar', $r['status'] === 200 && ($r['json']['data']['kode_lowongan'] ?? '') === 'LOKER-001' && array_key_exists('jumlah_lamaran', $r['json']['data'] ?? []) && array_key_exists('sudah_melamar', $r['json']['data'] ?? []), 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan/999999', null, $tokenPelamar);
cek('GET /lowongan/999999 -> 404', $r['status'] === 404, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan/abc', null, $tokenPelamar);
cek('GET /lowongan/abc -> 400 (ID harus angka)', $r['status'] === 400, 'status=' . $r['status']);

// =====================================================================
judul('6. LOWONGAN: TULIS, VALIDASI, KEPEMILIKAN');
$kodeUji = 'UJI-' . $acak;
$dataLowongan = [
    'kode_lowongan' => $kodeUji,
    'posisi'        => 'QA Engineer (Uji Otomatis)',
    'perusahaan'    => 'PT Pengujian Nusantara',
    'lokasi'        => 'Jakarta Selatan',
    'tipe'          => 'Full-time',
    'deskripsi'     => 'Lowongan dibuat oleh pengujian otomatis Tahap 3.',
    'persyaratan'   => "- Menguasai pengujian API\n- Teliti",
    'alamat'        => 'Jl. Contoh No. 10, Jakarta Selatan',
    'provinsi_id'   => '31',
    'provinsi_nama' => 'DKI JAKARTA',
    'kota_id'       => '3171',
    'kota_nama'     => 'KOTA JAKARTA SELATAN',
];

$r = kirim_request('POST', '/lowongan', $dataLowongan, $tokenPelamar);
cek('Pelamar POST /lowongan -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('POST', '/lowongan', $dataLowongan, $tokenAdmin);
cek('Admin POST /lowongan (lengkap) -> 201, pemilik = admin', $r['status'] === 201 && (int) ($r['json']['data']['user_id'] ?? 0) === 1, 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 200));
$idLowonganAdmin = (int) ($r['json']['id'] ?? 0);

$r = kirim_request('POST', '/lowongan', $dataLowongan, $tokenPerekrut);
cek('Perekrut POST /lowongan dengan kode sama -> 409', $r['status'] === 409, 'status=' . $r['status']);

$dataBuat = $dataLowongan;
unset($dataBuat['kode_lowongan']);
$r = kirim_request('POST', '/lowongan', $dataBuat, $tokenPerekrut);
cek('Perekrut POST tanpa kode_lowongan (field lama wajib) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$dataBuat = $dataLowongan;
$dataBuat['kode_lowongan'] = 'UJI-ARR-' . $acak;
$dataBuat['posisi'] = ['bukan', 'teks'];
$r = kirim_request('POST', '/lowongan', $dataBuat, $tokenPerekrut);
cek('POST posisi berupa array (bukan teks) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$dataBuat = $dataLowongan;
$dataBuat['kode_lowongan'] = 'UJI-LAT-' . $acak;
$dataBuat['latitude'] = -6.2;
$r = kirim_request('POST', '/lowongan', $dataBuat, $tokenPerekrut);
cek('POST hanya latitude tanpa longitude -> 422', $r['status'] === 422, 'status=' . $r['status']);

$dataBuat = $dataLowongan;
$dataBuat['kode_lowongan'] = 'UJI-LAT2-' . $acak;
$dataBuat['latitude'] = 123;
$dataBuat['longitude'] = 106;
$r = kirim_request('POST', '/lowongan', $dataBuat, $tokenPerekrut);
cek('POST latitude di luar rentang (-90..90) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$dataPerekrut = $dataLowongan;
$dataPerekrut['kode_lowongan'] = $kodeUji . '-P';
$r = kirim_request('POST', '/lowongan', $dataPerekrut, $tokenPerekrut);
cek('Perekrut POST /lowongan lengkap -> 201, pemilik = perekrut (id 3)', $r['status'] === 201 && (int) ($r['json']['data']['user_id'] ?? 0) === 3, 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 200));
$idLowonganPerekrut = (int) ($r['json']['id'] ?? 0);

$r = kirim_request('PUT', '/lowongan/' . $idLowonganPerekrut, $dataPerekrut, $tokenPerekrut2);
cek('Perekrut2 PUT lowongan milik perekrut -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('PUT', '/lowongan/' . $idLowonganPerekrut, $dataPerekrut, $tokenPelamar);
cek('Pelamar PUT lowongan -> 403', $r['status'] === 403, 'status=' . $r['status']);

$dataEdit = $dataPerekrut;
$dataEdit['posisi'] = 'Senior QA Engineer (Uji Otomatis)';
$dataEdit['latitude'] = -6.2253;
$dataEdit['longitude'] = 106.8080;
$r = kirim_request('PUT', '/lowongan/' . $idLowonganPerekrut, $dataEdit, $tokenPerekrut);
cek('Perekrut (pemilik) PUT lowongan sendiri -> 200, data & koordinat tersimpan', $r['status'] === 200 && ($r['json']['data']['posisi'] ?? '') === 'Senior QA Engineer (Uji Otomatis)' && ($r['json']['data']['latitude'] ?? null) === -6.2253, 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 200));

$dataEdit = $dataPerekrut;
$dataEdit['kode_lowongan'] = 'LOKER-001';
$r = kirim_request('PUT', '/lowongan/' . $idLowonganPerekrut, $dataEdit, $tokenPerekrut);
cek('Perekrut PUT ubah kode ke kode milik lowongan lain -> 409', $r['status'] === 409, 'status=' . $r['status']);

$dataEdit = $dataPerekrut;
$dataEdit['kode_lowongan'] = $kodeUji; // kode milik lowongan yang diedit admin
$dataEdit['posisi'] = 'Diubah Admin';
$r = kirim_request('PUT', '/lowongan/' . $idLowonganAdmin, $dataEdit, $tokenAdmin);
cek('Admin PUT lowongan apa pun -> 200', $r['status'] === 200 && ($r['json']['data']['posisi'] ?? '') === 'Diubah Admin', 'status=' . $r['status']);

$r = kirim_request('PUT', '/lowongan/1', [
    'kode_lowongan' => 'LOKER-001', 'posisi' => 'Coba Edit', 'perusahaan' => 'X', 'lokasi' => 'Jakarta', 'tipe' => 'Full-time',
], $tokenPerekrut);
cek('Perekrut PUT lowongan lama UTS (user_id NULL, milik admin) -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lowongan/' . $idLowonganAdmin, null, $tokenPerekrut2);
cek('Perekrut2 DELETE lowongan milik orang lain -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lowongan/' . $idLowonganAdmin, null, $tokenAdmin);
cek('Admin DELETE lowongan -> 200', $r['status'] === 200, 'status=' . $r['status']);

$r = kirim_request('GET', '/lowongan/' . $idLowonganAdmin, null, $tokenAdmin);
cek('GET lowongan yang sudah dihapus -> 404', $r['status'] === 404, 'status=' . $r['status']);

// =====================================================================
judul('7. LAMARAN: KIRIM + UPLOAD CV');
$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfValid]], $tokenPerekrut, true);
cek('Perekrut POST /lamaran -> 403 (hanya pelamar)', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfValid]], $tokenAdmin, true);
cek('Admin POST /lamaran -> 403 (hanya pelamar)', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfValid]], $tokenPelamar, true);
cek('Pelamar POST /lamaran dengan CV PDF valid -> 201, status Menunggu, user_id = pelamar (5)', $r['status'] === 201 && ($r['json']['data']['status'] ?? '') === 'Menunggu' && (int) ($r['json']['data']['user_id'] ?? 0) === 5 && str_starts_with((string) ($r['json']['data']['cv'] ?? ''), 'uploads/cv/'), 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 240));
$idLamaran1 = (int) ($r['json']['id'] ?? 0);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfValid]], $tokenPelamar, true);
cek('Pelamar melamar lowongan yang sama 2x -> 409', $r['status'] === 409, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut]], $tokenLaela, true);
cek('POST /lamaran tanpa file CV -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $fileTxt]], $tokenLaela, true);
cek('POST /lamaran file .txt (ekstensi salah) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfPalsu]], $tokenLaela, true);
cek('POST /lamaran file teks berekstensi .pdf (isi tidak sesuai) -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfBesar]], $tokenLaela, true);
cek('POST /lamaran file CV > 2 MB -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => '999999'], 'files' => ['cv' => $filePdfValid]], $tokenLaela, true);
cek('POST /lamaran ke lowongan tidak ada -> 404', $r['status'] === 404, 'status=' . $r['status']);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => 'abc'], 'files' => ['cv' => $filePdfValid]], $tokenLaela, true);
cek('POST /lamaran lowongan_id bukan angka -> 422', $r['status'] === 422, 'status=' . $r['status']);

// Percobaan IDOR: pelamar mengirim user_id = 1 (admin) di body -> harus diabaikan
$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => '1', 'user_id' => '1'], 'files' => ['cv' => $filePdfValid]], $tokenPelamar, true);
cek('Pelamar POST dengan user_id=1 di body -> tetap tercatat atas dirinya sendiri (id 5)', $r['status'] === 201 && (int) ($r['json']['data']['user_id'] ?? 0) === 5, 'status=' . $r['status'] . ' body=' . substr($r['raw'], 0, 200));
$idLamaran2 = (int) ($r['json']['id'] ?? 0);

$r = kirim_request('POST', '/lamaran', ['fields' => ['lowongan_id' => (string) $idLowonganPerekrut], 'files' => ['cv' => $filePdfValid]], $tokenLaela, true);
cek('Pelamar lain (laela) melamar lowongan yang sama -> 201 (boleh, user berbeda)', $r['status'] === 201 && (int) ($r['json']['data']['user_id'] ?? 0) === 2, 'status=' . $r['status']);
$idLamaranLaela = (int) ($r['json']['id'] ?? 0);

// =====================================================================
judul('8. LAMARAN: AKSES PER ROLE, KEPEMILIKAN, STATUS, HAPUS');
$r = kirim_request('GET', '/lamaran?per_page=50', null, $tokenPelamar);
$semuaMilikSendiri = count($r['json']['data'] ?? []) === 2;
foreach (($r['json']['data'] ?? []) as $lm) {
    if ((int) $lm['user_id'] !== 5) {
        $semuaMilikSendiri = false;
    }
}
cek('Pelamar GET /lamaran -> hanya 2 lamaran miliknya sendiri', $r['status'] === 200 && $semuaMilikSendiri, 'status=' . $r['status'] . ' jumlah=' . count($r['json']['data'] ?? []));

$r = kirim_request('GET', '/lamaran', null, $tokenLaela);
cek('Laela GET /lamaran -> hanya 1 lamaran miliknya', $r['status'] === 200 && count($r['json']['data'] ?? []) === 1 && (int) ($r['json']['data'][0]['user_id'] ?? 0) === 2, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran?per_page=50', null, $tokenPerekrut);
$semuaUntukLowongannya = count($r['json']['data'] ?? []) === 2;
foreach (($r['json']['data'] ?? []) as $lm) {
    if ((int) $lm['pemilik_lowongan_id'] !== 3) {
        $semuaUntukLowongannya = false;
    }
}
cek('Perekrut GET /lamaran -> hanya 2 lamaran pada lowongan miliknya', $r['status'] === 200 && $semuaUntukLowongannya, 'status=' . $r['status'] . ' jumlah=' . count($r['json']['data'] ?? []));

$r = kirim_request('GET', '/lamaran', null, $tokenPerekrut2);
cek('Perekrut2 GET /lamaran -> 0 lamaran (tidak ada lowongannya yang dilamar)', $r['status'] === 200 && count($r['json']['data'] ?? []) === 0, 'status=' . $r['status'] . ' jumlah=' . count($r['json']['data'] ?? []));

$r = kirim_request('GET', '/lamaran?per_page=50', null, $tokenAdmin);
cek('Admin GET /lamaran -> melihat semua (>= 3)', $r['status'] === 200 && count($r['json']['data'] ?? []) >= 3, 'status=' . $r['status'] . ' jumlah=' . count($r['json']['data'] ?? []));

$r = kirim_request('GET', '/lamaran?status=Menunggu&per_page=50', null, $tokenAdmin);
cek('Filter status=Menunggu -> 200', $r['status'] === 200 && count($r['json']['data'] ?? []) >= 3, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran?status=Ngawur', null, $tokenAdmin);
cek('Filter status tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenPelamar);
cek('Pelamar GET /lamaran/{id} miliknya -> 200', $r['status'] === 200 && (int) ($r['json']['data']['id'] ?? 0) === $idLamaran1, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenLaela);
cek('Pelamar lain (laela) GET /lamaran/{id} milik pelamar -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenPerekrut);
cek('Perekrut pemilik lowongan GET /lamaran/{id} -> 200', $r['status'] === 200, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenPerekrut2);
cek('Perekrut lain GET /lamaran/{id} -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenAdmin);
cek('Admin GET /lamaran/{id} -> 200', $r['status'] === 200, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/999999', null, $tokenAdmin);
cek('GET /lamaran/999999 -> 404', $r['status'] === 404, 'status=' . $r['status']);

// Unduh CV
$r = kirim_request('GET', '/lamaran/' . $idLamaran1 . '/cv', null, $tokenPelamar);
cek('Pelamar pemilik unduh CV -> 200 application/pdf diawali %PDF', $r['status'] === 200 && str_contains($r['content_type'], 'application/pdf') && str_starts_with($r['raw'], '%PDF'), 'status=' . $r['status'] . ' type=' . $r['content_type']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1 . '/cv', null, $tokenLaela);
cek('Pelamar lain unduh CV -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1 . '/cv', null, $tokenPerekrut);
cek('Perekrut pemilik lowongan unduh CV -> 200', $r['status'] === 200 && str_starts_with($r['raw'], '%PDF'), 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1 . '/cv', null, $tokenPerekrut2);
cek('Perekrut lain unduh CV -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1 . '/cv', null, $tokenAdmin);
cek('Admin unduh CV -> 200', $r['status'] === 200 && str_starts_with($r['raw'], '%PDF'), 'status=' . $r['status']);

// Ubah status
$r = kirim_request('PATCH', '/lamaran/' . $idLamaran1, ['status' => 'Diterima'], $tokenPelamar);
cek('Pelamar PATCH status lamaran -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/lamaran/' . $idLamaran1, ['status' => 'Diterima'], $tokenPerekrut2);
cek('Perekrut lain PATCH status lamaran -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('PATCH', '/lamaran/' . $idLamaran1, ['status' => 'Diterima'], $tokenPerekrut);
cek('Perekrut pemilik PATCH status -> Diterima: 200', $r['status'] === 200 && ($r['json']['data']['status'] ?? '') === 'Diterima', 'status=' . $r['status']);

$r = kirim_request('PATCH', '/lamaran/' . $idLamaran1, ['status' => 'diproses'], $tokenPerekrut);
cek('PATCH status "diproses" (huruf kecil) dinormalkan -> Diproses: 200', $r['status'] === 200 && ($r['json']['data']['status'] ?? '') === 'Diproses', 'status=' . $r['status']);

$r = kirim_request('PATCH', '/lamaran/' . $idLamaran1, ['status' => 'Ditunda'], $tokenPerekrut);
cek('PATCH status tidak valid -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran1, null, $tokenPelamar);
cek('Pelamar melihat status lamarannya terbaru (Diproses) -> 200', $r['status'] === 200 && ($r['json']['data']['status'] ?? '') === 'Diproses', 'status=' . $r['status']);

$r = kirim_request('PATCH', '/lamaran/' . $idLamaranLaela, ['status' => 'Ditolak'], $tokenAdmin);
cek('Admin PATCH status lamaran siapa pun -> 200 Ditolak', $r['status'] === 200 && ($r['json']['data']['status'] ?? '') === 'Ditolak', 'status=' . $r['status']);

// Hapus lamaran
$r = kirim_request('DELETE', '/lamaran/' . $idLamaran1, null, $tokenPerekrut);
cek('Perekrut DELETE lamaran -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lamaran/' . $idLamaran1, null, $tokenPelamar);
cek('Pelamar tarik lamaran yang sudah Diproses -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lamaran/' . $idLamaran2, null, $tokenLaela);
cek('Pelamar lain DELETE lamaran milik orang lain -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lamaran/' . $idLamaranLaela, null, $tokenLaela);
cek('Laela tarik lamarannya yang berstatus Ditolak -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lamaran/' . $idLamaran2, null, $tokenPelamar);
cek('Pelamar tarik lamarannya sendiri yang masih Menunggu -> 200', $r['status'] === 200, 'status=' . $r['status']);

$r = kirim_request('GET', '/lamaran/' . $idLamaran2 . '/cv', null, $tokenAdmin);
cek('CV lamaran yang sudah dihapus tidak dapat diunduh -> 404', $r['status'] === 404, 'status=' . $r['status']);

$r = kirim_request('DELETE', '/lamaran/' . $idLamaranLaela, null, $tokenAdmin);
cek('Admin DELETE lamaran siapa pun -> 200', $r['status'] === 200, 'status=' . $r['status']);

// =====================================================================
judul('9. LOG API (GET /logs) + PRIVASI + DURASI');
$r = kirim_request('GET', '/logs?per_page=100', null, $tokenAdmin);
$logs = $r['json']['data'] ?? [];
$adaDurasi = false;
foreach ($logs as $log) {
    if (isset($log['durasi_ms']) && is_int($log['durasi_ms']) && $log['durasi_ms'] >= 0) {
        $adaDurasi = true;
    }
}
cek('Admin GET /logs -> 200, ada meta & total > 50', $r['status'] === 200 && (int) ($r['json']['meta']['total'] ?? 0) > 50, 'status=' . $r['status']);

$r2 = kirim_request('GET', '/logs?per_page=100', null, $tokenAdmin);
$logs2 = $r2['json']['data'] ?? [];
$adaDurasi = false;
foreach ($logs2 as $log) {
    if (isset($log['durasi_ms']) && is_int($log['durasi_ms']) && $log['durasi_ms'] >= 0) {
        $adaDurasi = true;
    }
}
cek('Log request baru mencatat durasi_ms (integer >= 0)', $adaDurasi);

$r = kirim_request('GET', '/logs?status=403&per_page=100', null, $tokenAdmin);
$semua403 = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $log) {
    if ($log['status'] !== 403) {
        $semua403 = false;
    }
}
cek('Filter GET /logs?status=403 -> hanya log berstatus 403', $r['status'] === 200 && $semua403, 'status=' . $r['status']);

$r = kirim_request('GET', '/logs?username=perekrut&per_page=100', null, $tokenAdmin);
$semuaPerekrut = count($r['json']['data'] ?? []) > 0;
foreach (($r['json']['data'] ?? []) as $log) {
    if (stripos((string) $log['username'], 'perekrut') === false) {
        $semuaPerekrut = false;
    }
}
cek('Filter GET /logs?username=perekrut -> hanya log username mengandung "perekrut"', $r['status'] === 200 && $semuaPerekrut, 'status=' . $r['status']);

$r = kirim_request('GET', '/logs?status=abc', null, $tokenAdmin);
cek('Filter status bukan angka -> 422', $r['status'] === 422, 'status=' . $r['status']);

$r = kirim_request('GET', '/logs?page=2&per_page=5', null, $tokenAdmin);
cek('Paginasi GET /logs?page=2&per_page=5 -> 5 data, meta page=2', $r['status'] === 200 && count($r['json']['data'] ?? []) === 5 && ($r['json']['meta']['page'] ?? 0) === 2, 'status=' . $r['status']);

$r = kirim_request('GET', '/logs', null, $tokenPerekrut);
cek('Perekrut GET /logs -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/logs', null, $tokenPelamar);
cek('Pelamar GET /logs -> 403', $r['status'] === 403, 'status=' . $r['status']);

$r = kirim_request('GET', '/log', null, $tokenAdmin);
cek('Alias lama GET /log (admin) -> 200, maksimal 20 baris', $r['status'] === 200 && count($r['json']['data'] ?? []) <= 20 && count($r['json']['data'] ?? []) > 0, 'status=' . $r['status']);

// Privasi: pastikan password/token tidak pernah masuk log
$r = kirim_request('GET', '/logs?per_page=100', null, $tokenAdmin);
$bocor = false;
$adaQueryDiPath = false;
foreach (($r['json']['data'] ?? []) as $log) {
    foreach (['admin123', 'perekrut123', 'pelamar123', 'Rahasia123!', 'Bearer '] as $rahasia) {
        if (stripos((string) $log['pesan'], $rahasia) !== false || stripos((string) $log['path'], $rahasia) !== false) {
            $bocor = true;
        }
    }
    if (str_contains((string) $log['path'], '?')) {
        $adaQueryDiPath = true;
    }
}
cek('Log tidak memuat password / token JWT', !$bocor);
cek('Path log tidak memuat query string (?...)', !$adaQueryDiPath);

// =====================================================================
judul('10. RATE LIMITING LOGIN');
$penyerang = 'hacker' . $acak;
$statusLogin = [];
$retryAfter = '';
for ($i = 1; $i <= 7; $i++) {
    $r = kirim_request('POST', '/auth/login', ['username' => $penyerang, 'password' => 'tebakan' . $i], null, false, false);
    $statusLogin[] = $r['status'];
    if ($i === 6) {
        if (preg_match('/Retry-After:\s*(\d+)/i', $r['headers'], $mm)) {
            $retryAfter = $mm[1];
        }
    }
}
echo '   Status 7 percobaan login gagal: ' . implode(', ', $statusLogin) . "\n";
cek('5 percobaan gagal pertama -> 401', array_slice($statusLogin, 0, 5) === [401, 401, 401, 401, 401]);
cek('Percobaan ke-6 dan ke-7 diblokir -> 429', $statusLogin[5] === 429 && $statusLogin[6] === 429);
cek('Header Retry-After: 60 disertakan pada 429', $retryAfter === '60', 'Retry-After=' . $retryAfter);

[$r, $tokenCek] = login('admin', 'admin123');
cek('Akun sah (admin) tetap bisa login setelah rate limit penyerang -> 200', $r['status'] === 200 && $tokenCek !== null, 'status=' . $r['status']);

// =====================================================================
judul('11. PEMBERSIHAN DATA UJI');
if ($idLamaran1 > 0) {
    $r = kirim_request('DELETE', '/lamaran/' . $idLamaran1, null, $tokenAdmin);
    cek('Hapus lamaran uji pertama (admin) -> 200', $r['status'] === 200, 'status=' . $r['status']);
}
if ($idLowonganPerekrut > 0) {
    $r = kirim_request('DELETE', '/lowongan/' . $idLowonganPerekrut, null, $tokenAdmin);
    cek('Hapus lowongan uji milik perekrut (admin) -> 200', $r['status'] === 200, 'status=' . $r['status']);
}

// Bersihkan file-file uji lokal & user uji (langsung ke database lewat PDO)
foreach (glob($dirUji . DIRECTORY_SEPARATOR . '*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($dirUji);
if ($idUserBaru > 0) {
    try {
        $pdo = new PDO('mysql:host=' . (trim((preg_match('/^DB_HOST=(.+)$/m', $envTeks, $x) ? $x[1] : '127.0.0.1'))) . ';dbname=' . (trim(preg_match('/^DB_NAME=(.+)$/m', $envTeks, $y) ? $y[1] : 'lowongan_db')) . ';charset=utf8mb4', trim(preg_match('/^DB_USER=(.+)$/m', $envTeks, $z) ? $z[1] : 'root'), trim(preg_match('/^DB_PASS=(.*)$/m', $envTeks, $w) ? $w[1] : ''));
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $stmt = $pdo->prepare('DELETE FROM users WHERE id = ? AND username = ?');
        $stmt->execute([$idUserBaru, $usernameBaru]);
        $stmt = $pdo->prepare('DELETE FROM log_api WHERE username LIKE ?');
        $stmt->execute([$penyerang . '%']);
        echo "  [info] Pengguna uji & log percobaan hacker dibersihkan dari database.\n";
    } catch (Throwable $e) {
        echo "  [info] Pembersihan DB terlewati: " . $e->getMessage() . "\n";
    }
}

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
echo "===============================================================\n";
exit($gagal === 0 ? 0 : 1);
