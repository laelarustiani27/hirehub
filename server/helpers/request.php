<?php
// =====================================================================
// server/helpers/request.php -- Membaca data request HTTP
// =====================================================================

// Mengambil path endpoint murni (tanpa query string & tanpa prefix folder server).
// Contoh: /uts-loker/server/lowongan/3?page=1  ->  "lowongan/3"
function path_request(): string
{
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    if ($path === null || $path === false) {
        $path = '/';
    }

    // SCRIPT_NAME = /uts-loker-xxx/server/index.php  -> folder = /uts-loker-xxx/server
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '');
    $folder = rtrim(str_replace('\\', '/', dirname($script)), '/');

    if ($folder !== '' && $folder !== '.' && $folder !== '/' && strpos($path, $folder) === 0) {
        $path = substr($path, strlen($folder));
    }

    return trim($path, '/');
}

// Membaca body JSON. Mengembalikan array; jika JSON rusak -> 400.
function input_json(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }

    $data = json_decode($raw, true);
    if (!is_array($data)) {
        kirim(['status' => 'error', 'pesan' => 'Format JSON tidak valid'], 400);
    }
    return $data;
}

// Membaca token dari header: Authorization: Bearer <token>
function ambil_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';

    if ($header === '') {
        if (function_exists('getallheaders')) {
            foreach (getallheaders() as $nama => $nilai) {
                if (strtolower($nama) === 'authorization') {
                    $header = $nilai;
                    break;
                }
            }
        } elseif (function_exists('apache_request_headers')) {
            foreach (apache_request_headers() as $nama => $nilai) {
                if (strtolower($nama) === 'authorization') {
                    $header = $nilai;
                    break;
                }
            }
        }
    }

    if (preg_match('/^Bearer\s+(\S+)$/i', trim($header), $cocok)) {
        return $cocok[1];
    }
    return null;
}

// Nilai query string (GET) yang sudah di-trim.
function query_teks(string $key): string
{
    $nilai = $_GET[$key] ?? '';
    return is_string($nilai) ? trim($nilai) : '';
}

// Membaca parameter paginasi: page (mulai 1) & per_page (dibatasi 1..$maxPerPage).
// Mengembalikan [halaman, perHalaman, offset].
function parameter_paginasi(int $defaultPerPage = 10, int $maxPerPage = 100): array
{
    $page = (int) ($_GET['page'] ?? 1);
    if ($page < 1) {
        $page = 1;
    }

    $perPage = (int) ($_GET['per_page'] ?? $defaultPerPage);
    if ($perPage < 1) {
        $perPage = $defaultPerPage;
    }
    if ($perPage > $maxPerPage) {
        $perPage = $maxPerPage;
    }

    return [$page, $perPage, ($page - 1) * $perPage];
}

// Info paginasi untuk ditaruh di response "meta".
function meta_paginasi(int $page, int $perPage, int $total): array
{
    return [
        'page'          => $page,
        'per_page'      => $perPage,
        'total'         => $total,
        'total_halaman' => $total > 0 ? (int) ceil($total / $perPage) : 0,
    ];
}
