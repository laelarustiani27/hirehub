<?php
// =====================================================================
// latihan/uji_rate_limit.php  --  Uji Beban Rate Limiting Global (IP)
// Nama : LAELA RUSTIANI
// NIM  : 23670004
// Objek: Lowongan Kerja
//
// Jalankan:   php latihan/uji_rate_limit.php http://localhost:8000
// =====================================================================

$base  = isset($argv[1]) ? rtrim($argv[1], '/') : 'http://localhost/uts-loker-laelarustiani-23670004/client/index.html';
$total = 140;                       // Mengirim request melebihi batas 120/menit
$hitung = [];

echo "Menguji Rate Limiting Global ke $base ($total request)...\n";

for ($i = 1; $i <= $total; $i++) {
    $ch = curl_init($base . '/');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 5);
    curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    if (!isset($hitung[$status])) $hitung[$status] = 0;
    $hitung[$status]++;
}

echo "Hasil rekapitulasi status code:\n";
foreach ($hitung as $status => $jumlah) {
    echo "  Status $status : $jumlah kali\n";
}
if (isset($hitung[429])) {
    echo "Sukses: Rate limiting bekerja (status 429 Too Many Requests terdeteksi).\n";
} else {
    echo "Perhatian: Belum terpicu 429. Pastikan batas request terlampaui.\n";
}
