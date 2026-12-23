<?php
// =====================================================================
// server/controllers/LogController.php -- Log API (khusus admin)
// =====================================================================

function log_format(array $baris): array
{
    $baris['id'] = (int) $baris['id'];
    $baris['status'] = (int) $baris['status'];
    $baris['durasi_ms'] = $baris['durasi_ms'] === null ? null : (int) $baris['durasi_ms'];
    return $baris;
}

// ---------------------------------------------------------------------
// GET /logs  (khusus admin)
// Query: status, username, method, dari (YYYY-MM-DD), sampai (YYYY-MM-DD),
//        page, per_page
// ---------------------------------------------------------------------
function logs_index(): void
{
    wajib_role(['admin']);

    [$page, $perPage, $offset] = parameter_paginasi(20, 100);

    $where  = [];
    $params = [];

    // Filter status (kode HTTP 3 digit)
    $status = query_teks('status');
    if ($status !== '') {
        if (!ctype_digit($status) || (int) $status < 100 || (int) $status > 599) {
            kirim(['status' => 'error', 'pesan' => 'Filter status harus berupa kode status HTTP 3 digit (100-599)'], 422);
        }
        $where[] = 'status = ?';
        $params[] = (int) $status;
    }

    // Filter username (sebagian teks)
    $username = query_teks('username');
    if ($username !== '') {
        $where[] = 'username LIKE ?';
        $params[] = '%' . $username . '%';
    }

    // Filter method
    $method = strtoupper(query_teks('method'));
    if ($method !== '') {
        if (!in_array($method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], true)) {
            kirim(['status' => 'error', 'pesan' => 'Filter method tidak valid. Pilihan: GET, POST, PUT, PATCH, DELETE'], 422);
        }
        $where[] = 'method = ?';
        $params[] = $method;
    }

    // Filter rentang tanggal
    $dari = query_teks('dari');
    if ($dari !== '') {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dari)) {
            kirim(['status' => 'error', 'pesan' => 'Format tanggal dari harus YYYY-MM-DD'], 422);
        }
        $where[] = 'waktu >= ?';
        $params[] = $dari . ' 00:00:00';
    }

    $sampai = query_teks('sampai');
    if ($sampai !== '') {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $sampai)) {
            kirim(['status' => 'error', 'pesan' => 'Format tanggal sampai harus YYYY-MM-DD'], 422);
        }
        $where[] = 'waktu <= ?';
        $params[] = $sampai . ' 23:59:59';
    }

    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $pdo = db();

    $stmt = $pdo->prepare("SELECT COUNT(*) FROM log_api $whereSql");
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    $sql = "SELECT id, waktu, method, path, status, ip, username, pesan, durasi_ms
            FROM log_api $whereSql
            ORDER BY id DESC
            LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = array_map('log_format', $stmt->fetchAll());

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Daftar log API',
        'data'   => $data,
        'meta'   => meta_paginasi($page, $perPage, $total),
    ]);
}

// ---------------------------------------------------------------------
// GET /logs/eksternal  (khusus admin)
// Menampilkan audit log pemanggilan API eksternal (Emsifa & Nominatim).
// Query: layanan (emsifa|nominatim), sukses (1|0), page, per_page
// ---------------------------------------------------------------------
function log_eksternal_format(array $baris): array
{
    $baris['id'] = (int) $baris['id'];
    $baris['status_http'] = $baris['status_http'] === null ? null : (int) $baris['status_http'];
    $baris['durasi_ms'] = $baris['durasi_ms'] === null ? null : (int) $baris['durasi_ms'];
    $baris['sukses'] = ((int) $baris['sukses']) === 1;
    return $baris;
}

function logs_eksternal(): void
{
    wajib_role(['admin']);

    [$page, $perPage, $offset] = parameter_paginasi(20, 100);

    $where  = [];
    $params = [];

    $layanan = strtolower(query_teks('layanan'));
    if ($layanan !== '') {
        if (!in_array($layanan, ['emsifa', 'nominatim'], true)) {
            kirim(['status' => 'error', 'pesan' => 'Filter layanan tidak valid. Pilihan: emsifa, nominatim'], 422);
        }
        $where[] = 'layanan = ?';
        $params[] = $layanan;
    }

    $sukses = query_teks('sukses');
    if ($sukses !== '') {
        if (!in_array($sukses, ['0', '1'], true)) {
            kirim(['status' => 'error', 'pesan' => 'Filter sukses harus 1 (berhasil) atau 0 (gagal)'], 422);
        }
        $where[] = 'sukses = ?';
        $params[] = (int) $sukses;
    }

    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $pdo = db();

    $stmt = $pdo->prepare("SELECT COUNT(*) FROM log_eksternal $whereSql");
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    $stmt = $pdo->prepare(
        "SELECT id, waktu, layanan, endpoint, status_http, durasi_ms, sukses, pesan
         FROM log_eksternal $whereSql
         ORDER BY id DESC
         LIMIT $perPage OFFSET $offset"
    );
    $stmt->execute($params);
    $data = array_map('log_eksternal_format', $stmt->fetchAll());

    // Ringkasan keseluruhan (tanpa filter) untuk kartu statistik dashboard admin.
    $ringkasan = ['total' => 0, 'berhasil' => 0, 'gagal' => 0, 'emsifa' => 0, 'nominatim' => 0, 'rata_durasi_ms' => 0];
    $baris = $pdo->query(
        "SELECT COUNT(*) AS total,
                SUM(sukses = 1) AS berhasil,
                SUM(sukses = 0) AS gagal,
                SUM(layanan = 'emsifa') AS emsifa,
                SUM(layanan = 'nominatim') AS nominatim,
                ROUND(AVG(durasi_ms)) AS rata_durasi
         FROM log_eksternal"
    )->fetch();
    if ($baris) {
        $ringkasan = [
            'total'         => (int) $baris['total'],
            'berhasil'      => (int) $baris['berhasil'],
            'gagal'         => (int) $baris['gagal'],
            'emsifa'        => (int) $baris['emsifa'],
            'nominatim'     => (int) $baris['nominatim'],
            'rata_durasi_ms'=> (int) ($baris['rata_durasi'] ?? 0),
        ];
    }

    kirim([
        'status'    => 'sukses',
        'pesan'     => 'Daftar log pemanggilan API eksternal',
        'data'      => $data,
        'meta'      => meta_paginasi($page, $perPage, $total),
        'ringkasan' => $ringkasan,
    ]);
}

// ---------------------------------------------------------------------
// GET /log  (khusus admin) -- kompatibilitas UTS: 20 log terakhir
// ---------------------------------------------------------------------
function logs_legacy(): void
{
    wajib_role(['admin']);

    $hasil = db()->query('SELECT * FROM log_api ORDER BY id DESC LIMIT 20')->fetchAll();
    $hasil = array_map('log_format', $hasil);

    kirim(['status' => 'sukses', 'pesan' => '20 catatan log terakhir', 'data' => $hasil]);
}
