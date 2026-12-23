<?php
// =====================================================================
// test_client.php  --  CLIENT penguji otomatis API Lowongan Kerja
// Nama : LAELA RUSTIANI
// NIM  : 23670004
// Kelas: R7D
//
// Menguji secara menyeluruh:
// 1. Autentikasi JWT (Login, verifikasi token, 401)
// 2. Otorisasi Role (Hak akses User vs Admin, 403)
// 3. CRUD Lengkap & Status Codes (200, 201, 400, 404, 409, 422)
// 4. Rate Limiting Login (429 + Retry-After)
// 5. Pencatatan Audit Log di Database
// =====================================================================

$base = $argv[1] ?? ($_GET['base'] ?? null);
if (!$base) {
    // Deteksi otomatis: Cek apakah port 8000 aktif, jika tidak gunakan path Apache XAMPP/Laragon
    $chCheck = curl_init('http://localhost:8000/');
    curl_setopt($chCheck, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($chCheck, CURLOPT_TIMEOUT, 1);
    curl_exec($chCheck);
    $codeCheck = curl_getinfo($chCheck, CURLINFO_RESPONSE_CODE);
    curl_close($chCheck);

    $base = ($codeCheck > 0) ? 'http://localhost:8000' : 'http://localhost/api-mhs-auth/server';
}
$base = rtrim($base, '/');
if (php_sapi_name() != 'cli') header('Content-Type: text/plain; charset=utf-8');

$lulus = 0;
$gagal = 0;

function panggil($method, $path, $data = null, $token = null)
{
    global $base;

    $header = [];
    if ($data !== null) {
        $header[] = 'Content-Type: application/json';
    }
    if ($token !== null) {
        $header[] = 'Authorization: Bearer ' . $token;
    }

    $ch = curl_init($base . $path);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $header);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 0);
    if ($data !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    }

    $isi    = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return [$status, json_decode($isi, true)];
}

function cek($nama, $kondisi)
{
    global $lulus, $gagal;
    if ($kondisi) {
        $lulus++;
        echo "  [PASS] $nama\n";
    } else {
        $gagal++;
        echo "  [FAIL] $nama\n";
    }
}

function login($username, $password)
{
    list($status, $json) = panggil('POST', '/login', ['username' => $username, 'password' => $password]);
    return ($status == 200) ? $json['token'] : null;
}

echo "===============================================================\n";
echo "PENGUJIAN API LOWONGAN KERJA - LAELA RUSTIANI (23670004)\n";
echo "Target Server: $base\n";
echo "===============================================================\n\n";

list($status, $json) = panggil('GET', '/');

if ($status == 0) {
    echo "Server tidak bisa dihubungi di $base. Pastikan web server sudah berjalan.\n";
    exit(2);
}

if ($status == 429) {
    echo "Server menolak (rate limiting aktif). Harap tunggu 1 menit lalu ulangi.\n";
    exit(3);
}

// ---------------------------------------------------------------------
echo "1. AUTENTIKASI: Pemeriksaan identitas & login\n";
list($status, $json) = panggil('GET', '/lowongan');
cek('GET /lowongan tanpa token -> 401 Unauthorized', $status == 401);

list($status, $json) = panggil('POST', '/login', ['username' => 'admin', 'password' => 'salah']);
cek('Login password salah -> 401', $status == 401);

list($status, $json) = panggil('POST', '/login', ['username' => 'tidak_ada', 'password' => 'apapun']);
cek('Login username tidak ada -> 401 (pesan seragam, tidak membocorkan)', $status == 401);

list($status, $json) = panggil('POST', '/login', ['username' => 'admin']);
cek('Login tanpa password -> 422 Unprocessable Content', $status == 422);

list($status, $json) = panggil('POST', '/login', ['username' => "' OR '1'='1", 'password' => "' OR '1'='1"]);
cek("Login dengan injeksi SQL -> 401 (aman dari SQL Injection)", $status == 401);

$tokenAdmin = login('admin', 'admin123');
cek('Login admin benar -> berhasil memperoleh token JWT', $tokenAdmin !== null);

$tokenUser = login('laela', 'laela123');
cek('Login user (laela) benar -> berhasil memperoleh token JWT', $tokenUser !== null);

if ($tokenAdmin === null || $tokenUser === null) {
    echo "\nLogin gagal. Pastikan database lowongan_db sudah diimpor.\n";
    exit(1);
}

cek('Token JWT terdiri dari 3 bagian (header.payload.signature)', count(explode('.', $tokenAdmin)) == 3);

list($status, $json) = panggil('GET', '/me', null, $tokenUser);
cek('GET /me dengan token -> 200 OK, identitas sesuai (username laela, role user)', $status == 200 && $json['data']['username'] == 'laela');

// ---------------------------------------------------------------------
echo "\n2. INTEGRITAS TOKEN: Penolakan token palsu / manipulasi\n";
list($status, $json) = panggil('GET', '/lowongan', null, 'token.asal.asalan');
cek('Token acak/malformed -> 401', $status == 401);

$rusak = substr($tokenUser, 0, -2) . (substr($tokenUser, -2) == 'AA' ? 'BB' : 'AA');
list($status, $json) = panggil('GET', '/lowongan', null, $rusak);
cek('Token dengan signature diubah -> 401', $status == 401);

list($h, $p, $t) = explode('.', $tokenUser);
$payloadPalsu = rtrim(strtr(base64_encode(json_encode(['sub' => 2, 'username' => 'laela', 'role' => 'admin', 'exp' => time() + 3600])), '+/', '-_'), '=');
list($status, $json) = panggil('GET', '/lowongan', null, "$h.$payloadPalsu.$t");
cek('Token dengan payload diubah jadi admin tanpa kunci rahasia -> 401', $status == 401);

// ---------------------------------------------------------------------
echo "\n3. OTORISASI ROLE: Hak akses User vs Admin (laela = role user)\n";
list($status, $json) = panggil('GET', '/lowongan', null, $tokenUser);
cek('user: GET /lowongan -> 200 OK (role user berhak membaca data)', $status == 200);

$dataBaru = [
    'kode_lowongan' => 'LOKER-TEST-' . rand(100, 999),
    'posisi'        => 'Mobile Flutter Developer',
    'perusahaan'    => 'PT Digital Sukses',
    'lokasi'        => 'Jakarta',
    'tipe'          => 'Full-time'
];
list($status, $json) = panggil('POST', '/lowongan', $dataBaru, $tokenUser);
cek('user: POST /lowongan -> 403 Forbidden (user dilarang menambah data)', $status == 403);

list($status, $json) = panggil('DELETE', '/lowongan/1', null, $tokenUser);
cek('user: DELETE /lowongan/1 -> 403 Forbidden', $status == 403);

list($status, $json) = panggil('GET', '/log', null, $tokenUser);
cek('user: GET /log -> 403 Forbidden (log hanya untuk admin)', $status == 403);

// ---------------------------------------------------------------------
echo "\n4. CRUD LENGKAP & VALIDASI (Role Admin)\n";
list($status, $json) = panggil('POST', '/lowongan', $dataBaru, $tokenAdmin);
cek('admin: POST /lowongan -> 201 Created', $status == 201);
$idBaru = $json['id'] ?? 0;

list($status, $json) = panggil('POST', '/lowongan', $dataBaru, $tokenAdmin);
cek('admin: POST dengan kode_lowongan kembar -> 409 Conflict', $status == 409);

list($status, $json) = panggil('POST', '/lowongan', ['kode_lowongan' => 'LOKER-X'], $tokenAdmin);
cek('admin: POST field tidak lengkap -> 422 Unprocessable Content', $status == 422);

list($status, $json) = panggil('GET', "/lowongan/$idBaru", null, $tokenAdmin);
cek('admin: GET /lowongan/:id -> 200 OK detail data', $status == 200 && $json['data']['id'] == $idBaru);

$dataUpdate = $dataBaru;
$dataUpdate['posisi'] = 'Senior Mobile Flutter Developer';
list($status, $json) = panggil('PUT', "/lowongan/$idBaru", $dataUpdate, $tokenAdmin);
cek('admin: PUT /lowongan/:id -> 200 OK update data', $status == 200);

list($status, $json) = panggil('GET', '/lowongan/' . rawurlencode('1 OR 1=1'), null, $tokenAdmin);
cek('admin: GET ID tidak valid ("1 OR 1=1") -> 400 Bad Request', $status == 400);

list($status, $json) = panggil('DELETE', "/lowongan/$idBaru", null, $tokenAdmin);
cek('admin: DELETE /lowongan/:id -> 200 OK berhasil dihapus', $status == 200);

list($status, $json) = panggil('GET', "/lowongan/$idBaru", null, $tokenAdmin);
cek('admin: GET data yang sudah dihapus -> 404 Not Found', $status == 404);

// ---------------------------------------------------------------------
echo "\n5. RATE LIMITING: Percobaan Login Brute-Force\n";
$penyerang = 'hacker_' . rand(1000, 9999);
$statusArr = [];
for ($i = 1; $i <= 7; $i++) {
    list($st, $js) = panggil('POST', '/login', ['username' => $penyerang, 'password' => 'tebak' . $i]);
    $statusArr[] = $st;
}
echo "   Status 7 percobaan login berturut-turut: " . implode(', ', $statusArr) . "\n";
cek('5 percobaan pertama menghasilkan status 401 Unauthorized', array_slice($statusArr, 0, 5) == [401, 401, 401, 401, 401]);
cek('Percobaan ke-6 dan ke-7 diblokir dengan 429 Too Many Requests', $statusArr[5] == 429 && $statusArr[6] == 429);

$tokenAdminRecheck = login('admin', 'admin123');
cek('Akun admin yang sah tetap dapat login (tidak terkunci)', $tokenAdminRecheck !== null);

// ---------------------------------------------------------------------
echo "\n6. AUDIT LOGGING: Pencatatan ke tabel log_api\n";
list($status, $json) = panggil('GET', '/log', null, $tokenAdmin);
cek('admin: GET /log -> 200 OK berhasil membaca log', $status == 200);

$adaAdminLog = false;
$ada401Log   = false;
$ada403Log   = false;
$ada429Log   = false;

if (isset($json['data']) && is_array($json['data'])) {
    foreach ($json['data'] as $b) {
        if (($b['username'] ?? '') === 'admin') $adaAdminLog = true;
        if ($b['status'] == 401) $ada401Log = true;
        if ($b['status'] == 403) $ada403Log = true;
        if ($b['status'] == 429) $ada429Log = true;
    }
}

cek('Log mencatat aktivitas username pengguna yang terautentikasi', $adaAdminLog);
cek('Log mencatat upaya akses yang ditolak (401 / 403 / 429)', $ada401Log || $ada403Log || $ada429Log);

echo "\n===============================================================\n";
$total = $lulus + $gagal;
echo "HASIL PENGUJIAN: $lulus dari $total pengujian LULUS (PASS)\n";
echo "===============================================================\n";
exit($gagal == 0 ? 0 : 1);
