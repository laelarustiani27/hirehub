<?php
// =====================================================================
// server/controllers/PublikController.php
// Endpoint baca-saja (tanpa login) untuk landing page publik HireHub:
//   - GET /publik/statistik        -> angka nyata dari database
//   - GET /publik/lowongan         -> daftar lowongan + filter + paginasi
//   - GET /publik/lowongan/{id}    -> detail satu lowongan
// ---------------------------------------------------------------------
// Hanya data lowongan yang memang publik yang dikembalikan. Kolom
// kepemilikan (user_id, username/nama pemilik) tidak pernah dikirim.
// Endpoint /lowongan yang lama tetap terproteksi JWT (tidak diubah).
// =====================================================================

const PUBLIK_KOLOM_SORT = ['id', 'kode_lowongan', 'posisi', 'perusahaan', 'lokasi', 'tipe', 'created_at'];

// Buang kolom internal/kepemilikan sebelum data dikirim ke pengunjung publik.
function publik_format_lowongan(array $baris): array
{
    $item = lowongan_format($baris);
    unset($item['user_id'], $item['pemilik_username'], $item['pemilik_nama'], $item['sudah_melamar']);
    return $item;
}

// ---------------------------------------------------------------------
// GET /publik/statistik
// Semua angka dihitung langsung dari database (bukan angka statis).
// ---------------------------------------------------------------------
function publik_statistik(): void
{
    $pdo = db();

    $totalLowongan   = (int) $pdo->query('SELECT COUNT(*) FROM lowongan')->fetchColumn();
    $totalPerusahaan = (int) $pdo->query('SELECT COUNT(DISTINCT perusahaan) FROM lowongan')->fetchColumn();
    $totalLamaran    = (int) $pdo->query('SELECT COUNT(*) FROM lamaran')->fetchColumn();

    $stmt = $pdo->query("SELECT role, COUNT(*) AS jumlah FROM users WHERE role IN ('perekrut', 'pelamar') GROUP BY role");
    $perRole = ['perekrut' => 0, 'pelamar' => 0];
    foreach ($stmt->fetchAll() as $baris) {
        $role = (string) ($baris['role'] ?? '');
        if (array_key_exists($role, $perRole)) {
            $perRole[$role] = (int) $baris['jumlah'];
        }
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Statistik platform HireHub',
        'data'   => [
            'total_lowongan'   => $totalLowongan,
            'total_perusahaan' => $totalPerusahaan,
            'total_perekrut'   => $perRole['perekrut'],
            'total_pelamar'    => $perRole['pelamar'],
            'total_lamaran'    => $totalLamaran,
        ],
    ]);
}

// ---------------------------------------------------------------------
// GET /publik/lowongan
// Query: q, lokasi, tipe, provinsi_id, sort, order, page, per_page
// ---------------------------------------------------------------------
function publik_lowongan_index(): void
{
    [$page, $perPage, $offset] = parameter_paginasi(6, 50);
    if (!isset($_GET['per_page']) || (int) $_GET['per_page'] < 1) {
        $perPage = 6;
        $offset = ($page - 1) * $perPage;
    }

    $where  = [];
    $params = [];

    // Pencarian umum: posisi / perusahaan / lokasi / wilayah
    $q = query_teks('q');
    if ($q !== '') {
        $where[] = '(l.posisi LIKE ? OR l.perusahaan LIKE ? OR l.lokasi LIKE ? OR l.provinsi_nama LIKE ? OR l.kota_nama LIKE ?)';
        $like = '%' . $q . '%';
        array_push($params, $like, $like, $like, $like, $like);
    }

    // Filter lokasi (sebagian teks)
    $lokasi = query_teks('lokasi');
    if ($lokasi !== '') {
        $where[] = '(l.lokasi LIKE ? OR l.kota_nama LIKE ? OR l.provinsi_nama LIKE ?)';
        $likeLokasi = '%' . $lokasi . '%';
        array_push($params, $likeLokasi, $likeLokasi, $likeLokasi);
    }

    // Filter tipe pekerjaan (persis)
    $tipe = query_teks('tipe');
    if ($tipe !== '') {
        $where[] = 'l.tipe = ?';
        $params[] = $tipe;
    }

    // Filter provinsi (ID wilayah Emsifa)
    $provinsiId = query_teks('provinsi_id');
    if ($provinsiId !== '') {
        $where[] = 'l.provinsi_id = ?';
        $params[] = $provinsiId;
    }

    // Pengurutan (whitelist kolom agar aman dari SQL Injection)
    $sort = query_teks('sort');
    if ($sort === '') {
        $sort = 'created_at';
    }
    if (!in_array($sort, PUBLIK_KOLOM_SORT, true)) {
        kirim(['status' => 'error', 'pesan' => 'Parameter sort tidak valid. Pilihan: ' . implode(', ', PUBLIK_KOLOM_SORT)], 422);
    }

    $order = strtoupper(query_teks('order'));
    if ($order === '') {
        $order = 'DESC';
    }
    if (!in_array($order, ['ASC', 'DESC'], true)) {
        kirim(['status' => 'error', 'pesan' => 'Parameter order harus asc atau desc'], 422);
    }

    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $pdo = db();

    $stmt = $pdo->prepare("SELECT COUNT(*) FROM lowongan l $whereSql");
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    $sql = "SELECT l.*,
                   (SELECT COUNT(*) FROM lamaran lm WHERE lm.lowongan_id = l.id) AS jumlah_lamaran
            FROM lowongan l
            $whereSql
            ORDER BY l.$sort $order, l.id $order
            LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = array_map('publik_format_lowongan', $stmt->fetchAll());

    $meta = meta_paginasi($page, $perPage, $total);
    $meta['sort']  = $sort;
    $meta['order'] = strtolower($order);

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Daftar lowongan kerja publik',
        'data'   => $data,
        'meta'   => $meta,
    ]);
}

// ---------------------------------------------------------------------
// GET /publik/lowongan/{id}
// ---------------------------------------------------------------------
function publik_lowongan_show(string $rawId): void
{
    $id = id_url($rawId);
    $baris = lowongan_ambil_satu($id);
    if (!$baris) {
        kirim(['status' => 'error', 'pesan' => 'Lowongan kerja tidak ditemukan'], 404);
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Detail lowongan kerja',
        'data'   => publik_format_lowongan($baris),
    ]);
}
