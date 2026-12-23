<?php
// =====================================================================
// server/controllers/LowonganController.php
// CRUD /lowongan + pencarian, filter, pengurutan, paginasi, kepemilikan
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Aturan akses:
//   - Semua role login boleh MELIHAT daftar & detail lowongan.
//   - Membuat lowongan  : admin & perekrut. Pemilik = pembuat (user_id).
//   - Mengubah/menghapus: admin (semua) atau perekrut (hanya miliknya).
//   - Lowongan lama UTS (user_id NULL) hanya dapat diubah/dihapus admin.
// =====================================================================

const LOWONGAN_KOLOM_SORT = ['id', 'kode_lowongan', 'posisi', 'perusahaan', 'lokasi', 'tipe', 'created_at'];

// Menyeragamkan tipe data hasil query sebelum dikirim sebagai JSON.
function lowongan_format(array $baris): array
{
    $baris['id'] = (int) $baris['id'];
    $baris['user_id'] = $baris['user_id'] === null ? null : (int) $baris['user_id'];
    if (isset($baris['jumlah_lamaran'])) {
        $baris['jumlah_lamaran'] = (int) $baris['jumlah_lamaran'];
    }
    $baris['latitude']  = (isset($baris['latitude']) && $baris['latitude'] !== null) ? (float) $baris['latitude'] : null;
    $baris['longitude'] = (isset($baris['longitude']) && $baris['longitude'] !== null) ? (float) $baris['longitude'] : null;
    if (isset($baris['sudah_melamar'])) {
        $baris['sudah_melamar'] = (bool) $baris['sudah_melamar'];
    }
    return $baris;
}

// Validasi & ambil data lowongan dari body JSON (dipakai POST dan PUT).
function lowongan_validasi_input(array $input): array
{
    $data = [];

    $data['kode_lowongan'] = teks($input, 'kode_lowongan', 1, 20);
    if (!preg_match('/^[A-Za-z0-9_-]+$/', $data['kode_lowongan'])) {
        kirim([
            'status' => 'error',
            'pesan'  => 'kode_lowongan hanya boleh berisi huruf, angka, tanda hubung (-), dan garis bawah (_)',
        ], 422);
    }

    $data['posisi']     = teks($input, 'posisi', 1, 100);
    $data['perusahaan'] = teks($input, 'perusahaan', 1, 100);
    $data['lokasi']     = teks($input, 'lokasi', 1, 50);
    $data['tipe']       = teks($input, 'tipe', 1, 30);

    // Field baru (opsional)
    $data['deskripsi']     = teks($input, 'deskripsi', 1, 5000, false);
    $data['persyaratan']   = teks($input, 'persyaratan', 1, 5000, false);
    $data['alamat']        = teks($input, 'alamat', 1, 255, false);
    $data['provinsi_id']   = teks($input, 'provinsi_id', 1, 10, false);
    $data['provinsi_nama'] = teks($input, 'provinsi_nama', 1, 100, false);
    $data['kota_id']       = teks($input, 'kota_id', 1, 10, false);
    $data['kota_nama']     = teks($input, 'kota_nama', 1, 100, false);

    $lat = angka_opsional($input, 'latitude', -90, 90);
    $lng = angka_opsional($input, 'longitude', -180, 180);
    if (($lat === null) !== ($lng === null)) {
        kirim(['status' => 'error', 'pesan' => 'Field latitude dan longitude harus diisi bersamaan'], 422);
    }
    $data['latitude']  = $lat;
    $data['longitude'] = $lng;

    return $data;
}

// Mengambil satu lowongan lengkap dengan info pemilik & jumlah lamaran.
function lowongan_ambil_satu(int $id): ?array
{
    $stmt = db()->prepare(
        "SELECT l.*, u.username AS pemilik_username, u.nama AS pemilik_nama,
                (SELECT COUNT(*) FROM lamaran lm WHERE lm.lowongan_id = l.id) AS jumlah_lamaran
         FROM lowongan l
         LEFT JOIN users u ON u.id = l.user_id
         WHERE l.id = ?"
    );
    $stmt->execute([$id]);
    $baris = $stmt->fetch();
    return $baris ?: null;
}

// Memastikan lowongan ada & pengguna berhak mengubah/menghapusnya.
function lowongan_ambil_untuk_kelola(string $rawId): array
{
    $id  = id_url($rawId);
    $user = pengguna();
    $pdo = db();

    $stmt = $pdo->prepare('SELECT id, user_id FROM lowongan WHERE id = ?');
    $stmt->execute([$id]);
    $lowongan = $stmt->fetch();

    if (!$lowongan) {
        kirim(['status' => 'error', 'pesan' => 'Lowongan kerja tidak ditemukan'], 404);
    }

    // Admin boleh semua; perekrut hanya lowongan miliknya (user_id = id dirinya).
    if ($user['role'] !== 'admin') {
        if ($lowongan['user_id'] === null || (int) $lowongan['user_id'] !== $user['id']) {
            kirim(['status' => 'error', 'pesan' => 'Akses ditolak: lowongan ini bukan milik Anda'], 403);
        }
    }

    return ['id' => $id];
}

// ---------------------------------------------------------------------
// GET /lowongan  (semua role yang sudah login)
// Query: q, lokasi, tipe, provinsi_id, milik_saya=1 (perekrut/admin),
//        sort, order, page, per_page
// ---------------------------------------------------------------------
function lowongan_index(): void
{
    $user = pengguna();
    [$page, $perPage, $offset] = parameter_paginasi(10, 100);

    $where  = [];
    $params = [];

    // --- Pencarian umum: posisi / perusahaan / lokasi / wilayah ---
    $q = query_teks('q');
    if ($q !== '') {
        $where[] = '(l.posisi LIKE ? OR l.perusahaan LIKE ? OR l.lokasi LIKE ? OR l.provinsi_nama LIKE ? OR l.kota_nama LIKE ?)';
        $like = '%' . $q . '%';
        array_push($params, $like, $like, $like, $like, $like);
    }

    // --- Filter lokasi (sebagian teks) ---
    $lokasi = query_teks('lokasi');
    if ($lokasi !== '') {
        $where[] = 'l.lokasi LIKE ?';
        $params[] = '%' . $lokasi . '%';
    }

    // --- Filter tipe pekerjaan (persis) ---
    $tipe = query_teks('tipe');
    if ($tipe !== '') {
        $where[] = 'l.tipe = ?';
        $params[] = $tipe;
    }

    // --- Filter provinsi (ID wilayah Emsifa) ---
    $provinsiId = query_teks('provinsi_id');
    if ($provinsiId !== '') {
        $where[] = 'l.provinsi_id = ?';
        $params[] = $provinsiId;
    }

    // --- Filter milik sendiri (khusus perekrut / admin) ---
    $milikSaya = strtolower(query_teks('milik_saya'));
    if ($milikSaya === '1' || $milikSaya === 'true') {
        if (!in_array($user['role'], ['perekrut', 'admin'], true)) {
            kirim(['status' => 'error', 'pesan' => 'Akses ditolak: filter milik_saya hanya untuk perekrut'], 403);
        }
        $where[] = 'l.user_id = ?';
        $params[] = $user['id'];
    }

    // --- Pengurutan (whitelist kolom agar aman dari SQL Injection) ---
    $sort = query_teks('sort');
    if ($sort === '') {
        $sort = 'created_at';
    }
    if (!in_array($sort, LOWONGAN_KOLOM_SORT, true)) {
        kirim(['status' => 'error', 'pesan' => 'Parameter sort tidak valid. Pilihan: ' . implode(', ', LOWONGAN_KOLOM_SORT)], 422);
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

    // Hitung total data (untuk meta paginasi)
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM lowongan l $whereSql");
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    // $perPage & $offset sudah dipastikan berupa integer oleh parameter_paginasi()
    $sql = "SELECT l.*, u.username AS pemilik_username, u.nama AS pemilik_nama,
                   (SELECT COUNT(*) FROM lamaran lm WHERE lm.lowongan_id = l.id) AS jumlah_lamaran
            FROM lowongan l
            LEFT JOIN users u ON u.id = l.user_id
            $whereSql
            ORDER BY l.$sort $order, l.id $order
            LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = array_map('lowongan_format', $stmt->fetchAll());

    $meta = meta_paginasi($page, $perPage, $total);
    $meta['sort']  = $sort;
    $meta['order'] = strtolower($order);

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Daftar lowongan kerja',
        'data'   => $data,
        'meta'   => $meta,
    ]);
}

// ---------------------------------------------------------------------
// GET /lowongan/{id}  (semua role yang sudah login)
// ---------------------------------------------------------------------
function lowongan_show(string $rawId): void
{
    $id   = id_url($rawId);
    $user = pengguna();

    $baris = lowongan_ambil_satu($id);
    if (!$baris) {
        kirim(['status' => 'error', 'pesan' => 'Lowongan kerja tidak ditemukan'], 404);
    }

    // Apakah pengguna saat ini (pelamar) sudah pernah melamar lowongan ini?
    $stmt = db()->prepare('SELECT COUNT(*) FROM lamaran WHERE lowongan_id = ? AND user_id = ?');
    $stmt->execute([$id, $user['id']]);
    $baris['sudah_melamar'] = ((int) $stmt->fetchColumn()) > 0;

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Detail lowongan kerja',
        'data'   => lowongan_format($baris),
    ]);
}

// ---------------------------------------------------------------------
// POST /lowongan  (admin & perekrut)
// ---------------------------------------------------------------------
function lowongan_store(): void
{
    wajib_role(['admin', 'perekrut']);

    $user  = pengguna();
    $input = input_json();
    $data  = lowongan_validasi_input($input);
    $pdo   = db();

    // kode_lowongan harus unik
    $stmt = $pdo->prepare('SELECT id FROM lowongan WHERE kode_lowongan = ?');
    $stmt->execute([$data['kode_lowongan']]);
    if ($stmt->fetch()) {
        kirim(['status' => 'error', 'pesan' => 'Kode lowongan sudah terdaftar'], 409);
    }

    try {
        $stmt = $pdo->prepare(
            'INSERT INTO lowongan
             (kode_lowongan, posisi, perusahaan, lokasi, tipe, user_id,
              deskripsi, persyaratan, alamat, provinsi_id, provinsi_nama,
              kota_id, kota_nama, latitude, longitude)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $data['kode_lowongan'],
            $data['posisi'],
            $data['perusahaan'],
            $data['lokasi'],
            $data['tipe'],
            $user['id'], // pemilik lowongan = akun yang membuat
            $data['deskripsi'],
            $data['persyaratan'],
            $data['alamat'],
            $data['provinsi_id'],
            $data['provinsi_nama'],
            $data['kota_id'],
            $data['kota_nama'],
            $data['latitude'],
            $data['longitude'],
        ]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') {
            kirim(['status' => 'error', 'pesan' => 'Kode lowongan sudah terdaftar'], 409);
        }
        throw $e;
    }

    $id = (int) $pdo->lastInsertId();

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Data lowongan ditambahkan',
        'id'     => $id,
        'data'   => lowongan_format(lowongan_ambil_satu($id)),
    ], 201);
}

// ---------------------------------------------------------------------
// PUT /lowongan/{id}  (admin, atau perekrut pemilik lowongan)
// ---------------------------------------------------------------------
function lowongan_update(string $rawId): void
{
    wajib_role(['admin', 'perekrut']);

    $lowongan = lowongan_ambil_untuk_kelola($rawId); // cek ada (404) + kepemilikan (403)
    $id = $lowongan['id'];

    $data = lowongan_validasi_input(input_json());
    $pdo  = db();

    // Kode lowongan tidak boleh bentrok dengan data lain
    $stmt = $pdo->prepare('SELECT id FROM lowongan WHERE kode_lowongan = ? AND id <> ?');
    $stmt->execute([$data['kode_lowongan'], $id]);
    if ($stmt->fetch()) {
        kirim(['status' => 'error', 'pesan' => 'Kode lowongan sudah digunakan pada data lain'], 409);
    }

    try {
        $stmt = $pdo->prepare(
            'UPDATE lowongan SET
                kode_lowongan = ?, posisi = ?, perusahaan = ?, lokasi = ?, tipe = ?,
                deskripsi = ?, persyaratan = ?, alamat = ?,
                provinsi_id = ?, provinsi_nama = ?, kota_id = ?, kota_nama = ?,
                latitude = ?, longitude = ?
             WHERE id = ?'
        );
        $stmt->execute([
            $data['kode_lowongan'],
            $data['posisi'],
            $data['perusahaan'],
            $data['lokasi'],
            $data['tipe'],
            $data['deskripsi'],
            $data['persyaratan'],
            $data['alamat'],
            $data['provinsi_id'],
            $data['provinsi_nama'],
            $data['kota_id'],
            $data['kota_nama'],
            $data['latitude'],
            $data['longitude'],
            $id,
        ]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') {
            kirim(['status' => 'error', 'pesan' => 'Kode lowongan sudah digunakan pada data lain'], 409);
        }
        throw $e;
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Data lowongan diubah',
        'data'   => lowongan_format(lowongan_ambil_satu($id)),
    ]);
}

// ---------------------------------------------------------------------
// DELETE /lowongan/{id}  (admin, atau perekrut pemilik lowongan)
// Lamaran pada lowongan ini ikut terhapus (ON DELETE CASCADE),
// termasuk file CV-nya di folder upload.
// ---------------------------------------------------------------------
function lowongan_destroy(string $rawId): void
{
    wajib_role(['admin', 'perekrut']);

    $lowongan = lowongan_ambil_untuk_kelola($rawId);
    $id = $lowongan['id'];
    $pdo = db();

    // Kumpulkan file CV lamaran yang akan ikut terhapus
    $stmt = $pdo->prepare('SELECT cv FROM lamaran WHERE lowongan_id = ?');
    $stmt->execute([$id]);
    $daftarCv = $stmt->fetchAll(PDO::FETCH_COLUMN);

    $stmt = $pdo->prepare('DELETE FROM lowongan WHERE id = ?');
    $stmt->execute([$id]);

    foreach ($daftarCv as $cv) {
        $file = UPLOAD_PATH . '/' . basename((string) $cv);
        if (is_file($file)) {
            @unlink($file);
        }
    }

    kirim(['status' => 'sukses', 'pesan' => 'Data lowongan dihapus']);
}
