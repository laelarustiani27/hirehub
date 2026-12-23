<?php
// =====================================================================
// server/middleware/auth.php -- Autentikasi JWT ("Siapa kamu?")
// ---------------------------------------------------------------------
// Alur wajib_login():
//   1. Ambil token dari header Authorization: Bearer <token>.
//   2. Periksa tanda tangan & masa berlaku lewat jwt_periksa().
//   3. Ambil ulang data user dari database berdasarkan klaim "sub".
//      -> Jika akun sudah dihapus / role diubah, efeknya langsung terasa
//         tanpa menunggu token kedaluwarsa.
//   4. Simpan user aktif & username untuk kebutuhan otorisasi dan log.
// =====================================================================

function wajib_login(): array
{
    $token   = ambil_token();
    $payload = $token ? jwt_periksa($token) : null;

    if (!$payload || empty($payload['sub'])) {
        header('WWW-Authenticate: Bearer');
        kirim([
            'status' => 'error',
            'pesan'  => 'Token tidak ada, tidak valid, atau sudah kedaluwarsa',
        ], 401);
    }

    $stmt = db()->prepare('SELECT id, username, nama, email, role, created_at FROM users WHERE id = ?');
    $stmt->execute([(int) $payload['sub']]);
    $user = $stmt->fetch();

    if (!$user) {
        header('WWW-Authenticate: Bearer');
        kirim(['status' => 'error', 'pesan' => 'Token tidak valid: akun tidak ditemukan'], 401);
    }

    $user['id'] = (int) $user['id'];
    $user['token_payload'] = $payload;

    $GLOBALS['pengguna_aktif'] = $user;
    $GLOBALS['username_log']   = $user['username'];

    return $user;
}

// Data pengguna yang sedang login (diisi oleh wajib_login()).
function pengguna(): array
{
    return $GLOBALS['pengguna_aktif'] ?? [];
}
