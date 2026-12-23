<?php
// =====================================================================
// latihan/jwt_demo.php  --  Demo pengujian konsep JWT & Password Hashing
// Nama : LAELA RUSTIANI
// NIM  : 23670004
// Objek: Lowongan Kerja
//
// Jalankan:   php latihan/jwt_demo.php
// =====================================================================

require __DIR__ . '/../server/jwt.php';

$rahasia = 'kunci-rahasia-laela-rustiani-23670004-uts-lowongan-kerja-2026';

// ---------------------------------------------------------------------
echo "1) MEMBUAT TOKEN JWT\n";
$token = buat_token(['sub' => 2, 'username' => 'laela', 'role' => 'user'], $rahasia, 3600);
echo "   $token\n\n";

// ---------------------------------------------------------------------
echo "2) STRUKTUR TOKEN (Header, Payload, Signature)\n";
list($h, $p, $t) = explode('.', $token);
echo "   header    : " . base64url_decode($h) . "\n";
echo "   payload   : " . base64url_decode($p) . "\n";
echo "   signature : $t (HMAC-SHA256)\n\n";

// ---------------------------------------------------------------------
echo "3) MEMERIKSA TOKEN ASLI\n";
$hasil = cek_token($token, $rahasia);
echo "   " . ($hasil ? "SAH -> Username = {$hasil['username']}, Role = {$hasil['role']}" : "DITOLAK") . "\n\n";

// ---------------------------------------------------------------------
echo "4) SIMULASI PENYERANG MENGUBAH ROLE DARI 'user' MENJADI 'admin'\n";
$payloadPalsu = base64url_encode(json_encode(['sub' => 2, 'username' => 'laela', 'role' => 'admin', 'exp' => time() + 3600]));
$tokenPalsu   = "$h.$payloadPalsu.$t";
$hasil = cek_token($tokenPalsu, $rahasia);
echo "   " . ($hasil ? "SAH (BERBAHAYA)" : "DITOLAK -> Tanda tangan digital tidak cocok dengan isi baru") . "\n\n";

// ---------------------------------------------------------------------
echo "5) MEMERIKSA TOKEN DENGAN KUNCI RAHASIA BERBEDA\n";
$hasil = cek_token($token, 'kunci-rahasia-palsu');
echo "   " . ($hasil ? "SAH (BERBAHAYA)" : "DITOLAK -> Kunci rahasia tidak sesuai") . "\n\n";

// ---------------------------------------------------------------------
echo "6) MEMERIKSA TOKEN KEDALUWARSA (Expired)\n";
$kadaluwarsa = buat_token(['sub' => 2, 'username' => 'laela', 'role' => 'user'], $rahasia, -10);
$hasil = cek_token($kadaluwarsa, $rahasia);
echo "   " . ($hasil ? "SAH (BERBAHAYA)" : "DITOLAK -> Waktu exp sudah lewat") . "\n\n";

// ---------------------------------------------------------------------
echo "7) HASHING PASSWORD (Bcrypt)\n";
$hash = password_hash('laela123', PASSWORD_DEFAULT);
echo "   hash Bcrypt       : $hash\n";
echo "   cocok 'laela123'  ? " . (password_verify('laela123', $hash) ? 'YA (Cocok)' : 'TIDAK') . "\n";
echo "   cocok 'salah'     ? " . (password_verify('salah', $hash) ? 'YA' : 'TIDAK (Ditolak)') . "\n";
