<?php
// =====================================================================
// server/controllers/AuthController.php -- Register, Login, Me
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// =====================================================================

// ---------------------------------------------------------------------
// POST /auth/register  (publik)
// Body JSON: nama, username, email, password
// - Username 4-30 karakter huruf/angka.
// - Password minimal 8 karakter, disimpan dengan password_hash().
// - Username & email tidak boleh duplikat.
// - Role SELALU ditentukan server: "pelamar".
// ---------------------------------------------------------------------
function auth_register(): void
{
    $input = input_json();

    $nama = teks($input, 'nama', 2, 100);

    $username = teks($input, 'username', 4, 30);
    if (!preg_match('/^[A-Za-z0-9]{4,30}$/', $username)) {
        kirim([
            'status' => 'error',
            'pesan'  => 'Username harus 4-30 karakter dan hanya boleh berisi huruf dan angka',
        ], 422);
    }

    $email = strtolower(teks($input, 'email', 5, 100));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        kirim(['status' => 'error', 'pesan' => 'Format email tidak valid'], 422);
    }

    // Password tidak di-trim karena spasi bisa menjadi bagian dari password.
    if (!array_key_exists('password', $input) || !is_string($input['password']) || $input['password'] === '') {
        kirim(['status' => 'error', 'pesan' => 'Field password wajib diisi'], 422);
    }
    $password = $input['password'];
    if (mb_strlen($password) < 8) {
        kirim(['status' => 'error', 'pesan' => 'Password minimal 8 karakter'], 422);
    }
    if (strlen($password) > 72) {
        kirim(['status' => 'error', 'pesan' => 'Password maksimal 72 karakter'], 422);
    }

    $pdo = db();

    // Cek duplikat username / email
    $stmt = $pdo->prepare('SELECT username, email FROM users WHERE username = ? OR email = ?');
    $stmt->execute([$username, $email]);
    foreach ($stmt->fetchAll() as $baris) {
        if (strcasecmp((string) $baris['username'], $username) === 0) {
            kirim(['status' => 'error', 'pesan' => 'Username sudah digunakan'], 409);
        }
        if (!empty($baris['email']) && strcasecmp((string) $baris['email'], $email) === 0) {
            kirim(['status' => 'error', 'pesan' => 'Email sudah terdaftar'], 409);
        }
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);

    try {
        $stmt = $pdo->prepare(
            'INSERT INTO users (username, nama, email, password, role) VALUES (?, ?, ?, ?, ?)'
        );
        // Role ditentukan server, bukan dari input pengguna.
        $stmt->execute([$username, $nama, $email, $hash, 'pelamar']);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') { // pelanggaran UNIQUE (balapan request)
            kirim(['status' => 'error', 'pesan' => 'Username atau email sudah terdaftar'], 409);
        }
        throw $e;
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Registrasi berhasil. Silakan login.',
        'data'   => [
            'id'       => (int) $pdo->lastInsertId(),
            'nama'     => $nama,
            'username' => $username,
            'email'    => $email,
            'role'     => 'pelamar',
        ],
    ], 201);
}

// ---------------------------------------------------------------------
// POST /auth/login  (publik)  -- juga melayani POST /login (kompatibilitas UTS)
// Body JSON: username, password
// - Rate limiting: maksimal RATE_LIMIT_LOGIN percobaan GAGAL per
//   username + IP dalam 60 detik -> 429 + Retry-After.
// - Pesan gagal SELALU sama: "Username atau password salah".
// - Sukses: JWT berisi sub, username, role, iat, exp (maks 1 jam).
// ---------------------------------------------------------------------
function auth_login(): void
{
    global $batas_login, $jwt_berlaku;

    $input = input_json();

    if (
        !isset($input['username'], $input['password'])
        || !is_string($input['username'])
        || !is_string($input['password'])
        || trim($input['username']) === ''
        || $input['password'] === ''
    ) {
        kirim(['status' => 'error', 'pesan' => 'username dan password wajib diisi'], 422);
    }

    $username = trim($input['username']);
    $usernameLog = mb_substr($username, 0, 50);
    $GLOBALS['username_log'] = $usernameLog; // agar percobaan login tercatat atas nama ini
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    $pdo = db();

    // --- Rate limiting login (berdasarkan log percobaan gagal 401) ---
    $semenitLalu = date('Y-m-d H:i:s', time() - 60);
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) FROM log_api
         WHERE ip = ? AND username = ? AND status = 401 AND waktu >= ? AND path LIKE '%/login'"
    );
    $stmt->execute([$ip, $usernameLog, $semenitLalu]);
    if ((int) $stmt->fetchColumn() >= $batas_login) {
        header('Retry-After: 60');
        kirim(['status' => 'error', 'pesan' => 'Terlalu banyak percobaan login. Coba lagi 1 menit lagi'], 429);
    }

    // --- Cari akun & verifikasi password ---
    $stmt = $pdo->prepare('SELECT id, username, nama, email, role, password FROM users WHERE username = ?');
    $stmt->execute([$username]);
    $akun = $stmt->fetch();

    if (!$akun || !password_verify($input['password'], $akun['password'])) {
        kirim(['status' => 'error', 'pesan' => 'Username atau password salah'], 401);
    }

    // Login berhasil: catat atas nama username kanonik dari database
    $GLOBALS['username_log'] = $akun['username'];

    $token = jwt_buat($akun);

    kirim([
        'status'        => 'sukses',
        'pesan'         => 'Login berhasil',
        'token'         => $token,
        'tipe'          => 'Bearer',
        'berlaku_detik' => $jwt_berlaku,
        'user'          => [
            'id'       => (int) $akun['id'],
            'nama'     => $akun['nama'],
            'username' => $akun['username'],
            'email'    => $akun['email'],
            'role'     => $akun['role'],
        ],
    ]);
}

// ---------------------------------------------------------------------
// GET /auth/me  (wajib login)  -- juga melayani GET /me (kompatibilitas UTS)
// Mengembalikan profil pengguna yang sedang login berdasarkan token.
// ---------------------------------------------------------------------
function auth_me(): void
{
    $user = pengguna();
    $exp  = $user['token_payload']['exp'] ?? null;

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Data profil pengguna',
        'data'   => [
            'id'                => $user['id'],
            'nama'              => $user['nama'],
            'username'          => $user['username'],
            'email'             => $user['email'],
            'role'              => $user['role'],
            'created_at'        => $user['created_at'],
            'token_habis_pada'  => $exp ? date('Y-m-d H:i:s', (int) $exp) : null,
        ],
    ]);
}
