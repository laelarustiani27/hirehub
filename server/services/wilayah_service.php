<?php
// =====================================================================
// server/services/wilayah_service.php -- Integrasi API wilayah Emsifa
// ---------------------------------------------------------------------
// Alur satu permintaan data wilayah:
//   1. Cek cache (server/storage/cache/wilayah). Bila masih segar
//      (TTL CACHE_TTL_WILAYAH) -> langsung pakai, TANPA memanggil API.
//   2. Panggil API Emsifa lewat http_get_json() (cURL, timeout <= 5 dtk).
//      Setiap panggilan tercatat di tabel log_eksternal.
//   3. Bila berhasil -> simpan ke cache, kembalikan data (sumber "jaringan").
//   4. Bila gagal -> pakai cache lama bila ada (sumber "cache_lama").
//   5. Bila tidak ada cache sama sekali -> pakai data cadangan statis
//      (sumber "fallback") agar aplikasi tetap bisa dipakai.
//
// Sumber hasil selalu disertakan supaya frontend bisa memberi tahu
// pengguna apakah data berasal dari jaringan, cache, atau cadangan.
// =====================================================================

const WILAYAH_JENIS = ['provinsi', 'kabupaten', 'kecamatan', 'kelurahan'];

// Daftar 34 provinsi Indonesia (data cadangan bila API mati & cache kosong).
function wilayah_provinsi_fallback(): array
{
    return [
        ['id' => '11', 'nama' => 'ACEH'],
        ['id' => '12', 'nama' => 'SUMATERA UTARA'],
        ['id' => '13', 'nama' => 'SUMATERA BARAT'],
        ['id' => '14', 'nama' => 'RIAU'],
        ['id' => '15', 'nama' => 'JAMBI'],
        ['id' => '16', 'nama' => 'SUMATERA SELATAN'],
        ['id' => '17', 'nama' => 'BENGKULU'],
        ['id' => '18', 'nama' => 'LAMPUNG'],
        ['id' => '19', 'nama' => 'KEPULAUAN BANGKA BELITUNG'],
        ['id' => '21', 'nama' => 'KEPULAUAN RIAU'],
        ['id' => '31', 'nama' => 'DKI JAKARTA'],
        ['id' => '32', 'nama' => 'JAWA BARAT'],
        ['id' => '33', 'nama' => 'JAWA TENGAH'],
        ['id' => '34', 'nama' => 'DI YOGYAKARTA'],
        ['id' => '35', 'nama' => 'JAWA TIMUR'],
        ['id' => '36', 'nama' => 'BANTEN'],
        ['id' => '51', 'nama' => 'BALI'],
        ['id' => '52', 'nama' => 'NUSA TENGGARA BARAT'],
        ['id' => '53', 'nama' => 'NUSA TENGGARA TIMUR'],
        ['id' => '61', 'nama' => 'KALIMANTAN BARAT'],
        ['id' => '62', 'nama' => 'KALIMANTAN TENGAH'],
        ['id' => '63', 'nama' => 'KALIMANTAN SELATAN'],
        ['id' => '64', 'nama' => 'KALIMANTAN TIMUR'],
        ['id' => '65', 'nama' => 'KALIMANTAN UTARA'],
        ['id' => '71', 'nama' => 'SULAWESI UTARA'],
        ['id' => '72', 'nama' => 'SULAWESI TENGAH'],
        ['id' => '73', 'nama' => 'SULAWESI SELATAN'],
        ['id' => '74', 'nama' => 'SULAWESI TENGGARA'],
        ['id' => '75', 'nama' => 'GORONTALO'],
        ['id' => '76', 'nama' => 'SULAWESI BARAT'],
        ['id' => '81', 'nama' => 'MALUKU'],
        ['id' => '82', 'nama' => 'MALUKU UTARA'],
        ['id' => '91', 'nama' => 'PAPUA BARAT'],
        ['id' => '94', 'nama' => 'PAPUA'],
    ];
}

// Data cadangan kabupaten/kota untuk provinsi yang dipakai data demo.
// Sengaja terbatas; data lengkap diambil dari API/cache.
function wilayah_kabupaten_fallback(): array
{
    return [
        '31' => [
            ['id' => '3171', 'nama' => 'KOTA JAKARTA SELATAN', 'induk' => '31'],
            ['id' => '3172', 'nama' => 'KOTA JAKARTA TIMUR', 'induk' => '31'],
            ['id' => '3173', 'nama' => 'KOTA JAKARTA PUSAT', 'induk' => '31'],
            ['id' => '3174', 'nama' => 'KOTA JAKARTA BARAT', 'induk' => '31'],
            ['id' => '3175', 'nama' => 'KOTA JAKARTA UTARA', 'induk' => '31'],
            ['id' => '3176', 'nama' => 'KABUPATEN KEPULAUAN SERIBU', 'induk' => '31'],
        ],
        '32' => [
            ['id' => '3204', 'nama' => 'KABUPATEN BANDUNG', 'induk' => '32'],
            ['id' => '3273', 'nama' => 'KOTA BANDUNG', 'induk' => '32'],
        ],
        '33' => [
            ['id' => '3374', 'nama' => 'KOTA SEMARANG', 'induk' => '33'],
        ],
        '34' => [
            ['id' => '3471', 'nama' => 'KOTA YOGYAKARTA', 'induk' => '34'],
        ],
        '35' => [
            ['id' => '3573', 'nama' => 'KOTA MALANG', 'induk' => '35'],
            ['id' => '3578', 'nama' => 'KOTA SURABAYA', 'induk' => '35'],
            ['id' => '3579', 'nama' => 'KOTA BATU', 'induk' => '35'],
        ],
    ];
}

// Data cadangan statis sesuai jenis wilayah yang diminta.
function wilayah_fallback(string $jenis, string $id = ''): array
{
    if ($jenis === 'provinsi') {
        return wilayah_provinsi_fallback();
    }
    if ($jenis === 'kabupaten') {
        return wilayah_kabupaten_fallback()[$id] ?? [];
    }
    return []; // kecamatan & kelurahan: tidak ada data cadangan statis
}

// Menyeragamkan item dari Emsifa {id, name, province_id/...} menjadi {id, nama, induk?}.
function wilayah_normalisasi(array $daftar, string $jenis): array
{
    $kolomInduk = [
        'kabupaten' => 'province_id',
        'kecamatan' => 'regency_id',
        'kelurahan' => 'district_id',
    ][$jenis] ?? '';

    $hasil = [];
    foreach ($daftar as $item) {
        if (!is_array($item)) {
            continue;
        }
        $id   = isset($item['id']) ? (string) $item['id'] : '';
        $nama = isset($item['name']) ? (string) $item['name'] : '';
        if ($id === '' || $nama === '') {
            continue;
        }
        $baris = ['id' => $id, 'nama' => $nama];
        if ($kolomInduk !== '' && isset($item[$kolomInduk])) {
            $baris['induk'] = (string) $item[$kolomInduk];
        }
        $hasil[] = $baris;
    }
    return $hasil;
}

// Mengambil daftar wilayah: provinsi | kabupaten | kecamatan | kelurahan.
// Hasil: ['data' => array, 'sumber' => 'jaringan'|'cache'|'cache_lama'|'fallback', 'peringatan' => ?string]
function wilayah_ambil(string $jenis, string $id = ''): array
{
    switch ($jenis) {
        case 'provinsi':
            $path       = '/provinces.json';
            $endpointLog = 'provinces.json';
            $cacheKey   = 'provinsi';
            break;
        case 'kabupaten':
            $path       = '/regencies/' . $id . '.json';
            $endpointLog = 'regencies/' . $id . '.json';
            $cacheKey   = 'kabupaten_' . $id;
            break;
        case 'kecamatan':
            $path       = '/districts/' . $id . '.json';
            $endpointLog = 'districts/' . $id . '.json';
            $cacheKey   = 'kecamatan_' . $id;
            break;
        case 'kelurahan':
            $path       = '/villages/' . $id . '.json';
            $endpointLog = 'villages/' . $id . '.json';
            $cacheKey   = 'kelurahan_' . $id;
            break;
        default:
            return ['data' => [], 'sumber' => 'fallback', 'peringatan' => 'Jenis wilayah tidak dikenal'];
    }

    // 1) Cache masih segar -> langsung pakai (tanpa panggil API).
    $cache = cache_baca('wilayah', $cacheKey);
    if ($cache !== null && $cache['masih_segar']) {
        return ['data' => $cache['data'], 'sumber' => 'cache', 'peringatan' => null];
    }

    // 2) Panggil API Emsifa lewat cURL (timeout maks 5 detik, tercatat di log).
    $http = http_get_json(EMSIFA_BASE_URL . $path, 'emsifa', $endpointLog);

    if ($http['sukses'] && is_array($http['data'])) {
        $data = wilayah_normalisasi($http['data'], $jenis);
        if (count($data) > 0) {
            cache_tulis('wilayah', $cacheKey, $data, CACHE_TTL_WILAYAH);
            return ['data' => $data, 'sumber' => 'jaringan', 'peringatan' => null];
        }
    }

    // 3) API gagal -> cache lama (kedaluwarsa) masih lebih baik daripada kosong.
    if ($cache !== null) {
        return [
            'data'       => $cache['data'],
            'sumber'     => 'cache_lama',
            'peringatan' => 'API wilayah sedang tidak dapat diakses. Menampilkan data cache terakhir.',
        ];
    }

    // 4) Tidak ada cache -> data cadangan statis.
    $fallback = wilayah_fallback($jenis, $id);
    $peringatan = count($fallback) > 0
        ? 'API wilayah sedang tidak dapat diakses. Menampilkan data cadangan terbatas.'
        : 'API wilayah sedang tidak dapat diakses dan data cadangan untuk wilayah ini belum tersedia. Silakan isi lokasi secara manual.';

    return ['data' => $fallback, 'sumber' => 'fallback', 'peringatan' => $peringatan];
}
