<?php
// =====================================================================
// server/services/geocode_service.php -- Integrasi Nominatim (OpenStreetMap)
// ---------------------------------------------------------------------
// Dua layanan:
//   - geocode_cari($q)        : pencarian tempat/alamat -> daftar koordinat
//   - geocode_reverse($lat,$lon): koordinat -> alamat lengkap
//
// Aturan yang dipatuhi (kebijakan Nominatim):
//   - User-Agent jelas & unik (dari .env NOMINATIM_USER_AGENT).
//   - Maksimal 1 request per detik (dijaga dengan file jeda + flock).
//   - Hasil di-cache (TTL CACHE_TTL_GEOCODE) agar tidak memanggil berulang.
//   - Timeout <= 5 detik lewat http_get_json().
//   - Bila API gagal: pakai cache lama, atau kembalikan data kosong dengan
//     "peringatan" (aplikasi tetap berjalan, pencarian teks tetap bisa).
// =====================================================================

// Menjaga jarak minimal NOMINATIM_MIN_INTERVAL (1,1 detik) antar panggilan.
// Memakai file + flock agar aman saat ada dua request bersamaan.
function nominatim_jeda(): void
{
    $file = cache_folder('geocode') . '/_jeda_nominatim.txt';
    $fh = @fopen($file, 'c+');
    if ($fh === false) {
        return;
    }

    if (flock($fh, LOCK_EX)) {
        $isi      = stream_get_contents($fh);
        $terakhir = (float) trim((string) $isi);
        $sekarang = microtime(true);
        $tunggu   = NOMINATIM_MIN_INTERVAL - ($sekarang - $terakhir);

        if ($terakhir > 0 && $tunggu > 0) {
            // Dibatasi maksimal 1,5 detik agar tidak pernah menggantung lama.
            usleep((int) ceil(min($tunggu, 1.5) * 1000000));
        }

        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, (string) microtime(true));
        fflush($fh);
        flock($fh, LOCK_UN);
    }

    fclose($fh);
}

// Menyeragamkan hasil pencarian Nominatim.
function geocode_normalisasi_cari($data): array
{
    if (!is_array($data)) {
        return [];
    }
    $hasil = [];
    foreach ($data as $item) {
        if (!is_array($item) || !isset($item['lat'], $item['lon'])) {
            continue;
        }
        $hasil[] = [
            'nama'   => (string) ($item['display_name'] ?? ''),
            'lat'    => (float) $item['lat'],
            'lon'    => (float) $item['lon'],
            'tipe'   => (string) ($item['type'] ?? ''),
            'alamat' => is_array($item['address'] ?? null) ? $item['address'] : [],
        ];
    }
    return $hasil;
}

// ---------------------------------------------------------------------
// Pencarian tempat/alamat: GET /wilayah/cari?q=...
// Hasil: ['data' => array, 'sumber' => ..., 'peringatan' => ?string]
// ---------------------------------------------------------------------
function geocode_cari(string $q, int $limit = 5): array
{
    $q = trim($q);
    $cacheKey = 'cari_' . md5(mb_strtolower($q) . '|' . $limit);

    $cache = cache_baca('geocode', $cacheKey);
    if ($cache !== null && $cache['masih_segar']) {
        return ['data' => $cache['data'], 'sumber' => 'cache', 'peringatan' => null];
    }

    $query = http_build_query([
        'format'         => 'jsonv2',
        'q'              => $q,
        'addressdetails' => 1,
        'limit'          => $limit,
        'countrycodes'   => 'id', // batasi hasil di Indonesia
        'accept-language'=> 'id',
    ]);
    $url = NOMINATIM_BASE_URL . '/search?' . $query;

    nominatim_jeda(); // patuhi batas 1 request/detik
    $http = http_get_json($url, 'nominatim', 'search', NOMINATIM_USER_AGENT);

    if ($http['sukses'] && is_array($http['data']) && !isset($http['data']['error'])) {
        $data = geocode_normalisasi_cari($http['data']);
        cache_tulis('geocode', $cacheKey, $data, CACHE_TTL_GEOCODE);
        return ['data' => $data, 'sumber' => 'jaringan', 'peringatan' => null];
    }

    if ($cache !== null) {
        return [
            'data'       => $cache['data'],
            'sumber'     => 'cache_lama',
            'peringatan' => 'Layanan pencarian lokasi (Nominatim) sedang tidak dapat diakses. Menampilkan hasil cache terakhir.',
        ];
    }

    return [
        'data'       => [],
        'sumber'     => 'fallback',
        'peringatan' => 'Layanan pencarian lokasi (Nominatim) sedang tidak dapat diakses. Anda tetap dapat mengisi alamat secara manual.',
    ];
}

// ---------------------------------------------------------------------
// Reverse geocoding: GET /wilayah/reverse?lat=...&lon=...
// Hasil: ['data' => array|null, 'sumber' => ..., 'peringatan' => ?string]
// ---------------------------------------------------------------------
function geocode_reverse(float $lat, float $lon): array
{
    $cacheKey = 'reverse_' . md5(sprintf('%.5f,%.5f', $lat, $lon));

    $cache = cache_baca('geocode', $cacheKey);
    if ($cache !== null && $cache['masih_segar']) {
        return ['data' => $cache['data'], 'sumber' => 'cache', 'peringatan' => null];
    }

    $query = http_build_query([
        'format'         => 'jsonv2',
        'lat'            => sprintf('%.7F', $lat),
        'lon'            => sprintf('%.7F', $lon),
        'addressdetails' => 1,
        'accept-language'=> 'id',
    ]);
    $url = NOMINATIM_BASE_URL . '/reverse?' . $query;

    nominatim_jeda();
    $http = http_get_json($url, 'nominatim', 'reverse', NOMINATIM_USER_AGENT);

    if ($http['sukses'] && is_array($http['data']) && !isset($http['data']['error']) && isset($http['data']['display_name'])) {
        $item = $http['data'];
        $data = [
            'nama'   => (string) $item['display_name'],
            'lat'    => isset($item['lat']) ? (float) $item['lat'] : $lat,
            'lon'    => isset($item['lon']) ? (float) $item['lon'] : $lon,
            'tipe'   => (string) ($item['type'] ?? ''),
            'alamat' => is_array($item['address'] ?? null) ? $item['address'] : [],
        ];
        cache_tulis('geocode', $cacheKey, $data, CACHE_TTL_GEOCODE);
        return ['data' => $data, 'sumber' => 'jaringan', 'peringatan' => null];
    }

    if ($cache !== null) {
        return [
            'data'       => $cache['data'],
            'sumber'     => 'cache_lama',
            'peringatan' => 'Layanan pencarian lokasi (Nominatim) sedang tidak dapat diakses. Menampilkan hasil cache terakhir.',
        ];
    }

    return [
        'data'       => null,
        'sumber'     => 'fallback',
        'peringatan' => 'Layanan pencarian lokasi (Nominatim) sedang tidak dapat diakses. Koordinat tetap dapat diisi manual.',
    ];
}
