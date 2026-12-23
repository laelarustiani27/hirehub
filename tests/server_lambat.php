<?php
// =====================================================================
// tests/server_lambat.php -- Server tiruan yang SANGAT LAMBAT (10 detik)
// Dipakai HANYA oleh tests/uji_eksternal.php untuk menguji timeout 5 detik.
// Jalankan terpisah:  php -S 127.0.0.1:8013 tests/server_lambat.php
// =====================================================================
sleep(10);
header('Content-Type: application/json');
echo '{"ok":true,"pesan":"terlambat"}';
