<?php
// =====================================================================
// server/config/env.php -- Membaca file .env tanpa library tambahan
// ---------------------------------------------------------------------
// Cara kerja singkat:
//   1. File .env di root proyek dibaca baris per baris (KEY=VALUE).
//   2. Baris komentar (#) dan baris kosong dilewati.
//   3. Nilai disimpan di array global, lalu dibaca lewat fungsi env().
// =====================================================================

$GLOBALS['__env'] = [];

function env_muat(string $path): void
{
    if (!is_file($path)) {
        return;
    }

    $baris = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($baris as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') {
            continue;
        }
        $pos = strpos($line, '=');
        if ($pos === false) {
            continue;
        }

        $key = trim(substr($line, 0, $pos));
        $val = trim(substr($line, $pos + 1));

        // Buang tanda kutip pembungkus jika ada: "nilai" atau 'nilai'
        if (strlen($val) >= 2 && ($val[0] === '"' || $val[0] === "'") && substr($val, -1) === $val[0]) {
            $val = substr($val, 1, -1);
        }

        $GLOBALS['__env'][$key] = $val;
    }
}

// Ambil nilai konfigurasi dari .env. Jika tidak ada, pakai $default.
function env(string $key, $default = null)
{
    if (array_key_exists($key, $GLOBALS['__env'])) {
        return $GLOBALS['__env'][$key];
    }
    $dariSistem = getenv($key);
    return $dariSistem === false ? $default : $dariSistem;
}

// Lokasi .env = dua tingkat di atas folder server/config
env_muat(dirname(__DIR__, 2) . '/.env');
