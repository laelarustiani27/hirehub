<?php
// =====================================================================
// server/services/jwt_service.php -- Pembungkus jwt.php
// ---------------------------------------------------------------------
// jwt.php berisi fungsi inti buat_token() & cek_token() (tidak diubah).
// File ini menyatukan cara membuat dan memeriksa token agar konsisten:
// payload berisi sub, username, role, iat, exp (masa berlaku dari .env).
// =====================================================================

require_once dirname(__DIR__) . '/jwt.php';

// Membuat JWT untuk akun yang sedang login.
function jwt_buat(array $user): string
{
    global $jwt_secret, $jwt_berlaku;

    return buat_token(
        [
            'sub'      => (int) $user['id'],
            'username' => $user['username'],
            'role'     => $user['role'],
        ],
        $jwt_secret,
        $jwt_berlaku
    );
}

// Memeriksa JWT: tanda tangan HMAC-SHA256 + masa berlaku exp.
// Mengembalikan payload (array) bila sah, atau null bila tidak.
function jwt_periksa(string $token): ?array
{
    global $jwt_secret;
    return cek_token($token, $jwt_secret);
}
