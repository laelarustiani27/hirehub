<?php
// =====================================================================
// server/controllers/LamaranController.php -- Resource /lamaran
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// ---------------------------------------------------------------------
// Aturan akses:
//   - PELAMAR  : hanya melihat lamaran miliknya, mengirim lamaran atas
//                namanya sendiri (user_id dari token), menarik lamaran
//                sendiri selama status masih "Menunggu".
//   - PEREKRUT : hanya melihat & mengubah status lamaran pada lowongan
//                miliknya.
//   - ADMIN    : mengelola seluruh data lamaran.
// =====================================================================

const LAMARAN_STATUS = ['Menunggu', 'Diproses', 'Diterima', 'Ditolak'];

// Ekstensi CV yang diizinkan dan MIME yang diharapkan (diperiksa dengan finfo).
const CV_EKSTENSI = ['pdf', 'doc', 'docx'];
const CV_MIME = [
    'pdf'  => ['application/pdf'],
    'doc'  => ['application/msword', 'application/vnd.ms-office', 'application/CDFV2', 'application/x-ole-storage'],
    'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
];

function lamaran_format(array $baris): array
{
    $baris['id'] = (int) $baris['id'];
    $baris['lowongan_id'] = (int) $baris['lowongan_id'];
    $baris['user_id'] = (int) $baris['user_id'];
    if (isset($baris['pemilik_lowongan_id'])) {
        $baris['pemilik_lowongan_id'] = (int) $baris['pemilik_lowongan_id'];
    }
    return $baris;
}

// Mengambil satu lamaran + info lowongan & pelamar.
function lamaran_ambil_satu(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT lm.*,
                l.kode_lowongan, l.posisi, l.perusahaan, l.lokasi, l.tipe,
                l.user_id AS pemilik_lowongan_id,
                u.username, u.nama AS nama_pelamar, u.email AS email_pelamar
         FROM lamaran lm
         JOIN lowongan l ON l.id = lm.lowongan_id
         JOIN users u ON u.id = lm.user_id
         WHERE lm.id = ?'
    );
    $stmt->execute([$id]);
    $baris = $stmt->fetch();
    return $baris ?: null;
}

// Apakah pengguna berhak MELIHAT / MENGUNDUH lamaran ini?
function lamaran_boleh_lihat(array $lamaran, array $user): bool
{
    if ($user['role'] === 'admin') {
        return true;
    }
    if ($user['role'] === 'pelamar') {
        return (int) $lamaran['user_id'] === $user['id'];
    }
    if ($user['role'] === 'perekrut') {
        return (int) $lamaran['pemilik_lowongan_id'] === $user['id'];
    }
    return false;
}

// ---------------------------------------------------------------------
// GET /lamaran  (semua role, data dibatasi sesuai role)
// Query: status, lowongan_id, page, per_page
// ---------------------------------------------------------------------
function lamaran_index(): void
{
    $user = pengguna();
    [$page, $perPage, $offset] = parameter_paginasi(10, 100);

    $where  = [];
    $params = [];

    // --- Pembatasan data berdasarkan role ---
    if ($user['role'] === 'pelamar') {
        $where[] = 'lm.user_id = ?';
        $params[] = $user['id'];
    } elseif ($user['role'] === 'perekrut') {
        $where[] = 'l.user_id = ?';
        $params[] = $user['id'];
    }
    // admin: tidak dibatasi

    // --- Filter status ---
    $status = query_teks('status');
    if ($status !== '') {
        $status = ucfirst(strtolower($status));
        if (!in_array($status, LAMARAN_STATUS, true)) {
            kirim(['status' => 'error', 'pesan' => 'Filter status tidak valid. Pilihan: ' . implode(', ', LAMARAN_STATUS)], 422);
        }
        $where[] = 'lm.status = ?';
        $params[] = $status;
    }

    // --- Filter lowongan_id ---
    $lowonganId = query_teks('lowongan_id');
    if ($lowonganId !== '') {
        if (!ctype_digit($lowonganId) || (int) $lowonganId < 1) {
            kirim(['status' => 'error', 'pesan' => 'Parameter lowongan_id harus berupa angka'], 422);
        }
        $where[] = 'lm.lowongan_id = ?';
        $params[] = (int) $lowonganId;
    }

    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $pdo = db();

    $stmt = $pdo->prepare(
        "SELECT COUNT(*) FROM lamaran lm JOIN lowongan l ON l.id = lm.lowongan_id $whereSql"
    );
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    $sql = "SELECT lm.*,
                   l.kode_lowongan, l.posisi, l.perusahaan, l.lokasi, l.tipe,
                   l.user_id AS pemilik_lowongan_id,
                   u.username, u.nama AS nama_pelamar, u.email AS email_pelamar
            FROM lamaran lm
            JOIN lowongan l ON l.id = lm.lowongan_id
            JOIN users u ON u.id = lm.user_id
            $whereSql
            ORDER BY lm.created_at DESC, lm.id DESC
            LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = array_map('lamaran_format', $stmt->fetchAll());

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Daftar lamaran',
        'data'   => $data,
        'meta'   => meta_paginasi($page, $perPage, $total),
    ]);
}

// ---------------------------------------------------------------------
// GET /lamaran/{id}
// ---------------------------------------------------------------------
function lamaran_show(string $rawId): void
{
    $id   = id_url($rawId);
    $user = pengguna();

    $lamaran = lamaran_ambil_satu($id);
    if (!$lamaran) {
        kirim(['status' => 'error', 'pesan' => 'Lamaran tidak ditemukan'], 404);
    }
    if (!lamaran_boleh_lihat($lamaran, $user)) {
        kirim(['status' => 'error', 'pesan' => 'Akses ditolak: Anda tidak berhak mengakses lamaran ini'], 403);
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Detail lamaran',
        'data'   => lamaran_format($lamaran),
    ]);
}

// ---------------------------------------------------------------------
// POST /lamaran  (KHUSUS pelamar)
// Content-Type: multipart/form-data
//   - lowongan_id : ID lowongan yang dilamar
//   - cv          : file CV (pdf / doc / docx, maksimal 2 MB)
// user_id SELALU diambil dari token (tidak bisa dimanipulasi dari body).
// Lamaran ganda pada lowongan yang sama -> 409.
// ---------------------------------------------------------------------
function lamaran_store(): void
{
    wajib_role(['pelamar']);

    $user = pengguna();
    $pdo  = db();

    // --- Validasi lowongan_id ---
    $lowonganId = $_POST['lowongan_id'] ?? null;
    if ($lowonganId === null || $lowonganId === '') {
        kirim(['status' => 'error', 'pesan' => 'Field lowongan_id wajib diisi'], 422);
    }
    if (!is_string($lowonganId) || !ctype_digit(trim($lowonganId)) || (int) $lowonganId < 1) {
        kirim(['status' => 'error', 'pesan' => 'Field lowongan_id harus berupa angka'], 422);
    }
    $lowonganId = (int) $lowonganId;

    $stmt = $pdo->prepare('SELECT id FROM lowongan WHERE id = ?');
    $stmt->execute([$lowonganId]);
    if (!$stmt->fetch()) {
        kirim(['status' => 'error', 'pesan' => 'Lowongan kerja tidak ditemukan'], 404);
    }

    // --- Cegah lamaran ganda (diperiksa juga oleh UNIQUE di database) ---
    $stmt = $pdo->prepare('SELECT id FROM lamaran WHERE lowongan_id = ? AND user_id = ?');
    $stmt->execute([$lowonganId, $user['id']]);
    if ($stmt->fetch()) {
        kirim(['status' => 'error', 'pesan' => 'Anda sudah pernah melamar lowongan ini'], 409);
    }

    // --- Validasi file CV ---
    if (empty($_FILES['cv']) || !isset($_FILES['cv']['error'])) {
        kirim(['status' => 'error', 'pesan' => 'File CV wajib diunggah (field: cv)'], 422);
    }
    $file = $_FILES['cv'];

    if (is_array($file['error'])) {
        kirim(['status' => 'error', 'pesan' => 'Unggah satu file CV saja'], 422);
    }

    $kodeError = (int) $file['error'];
    if ($kodeError === UPLOAD_ERR_NO_FILE) {
        kirim(['status' => 'error', 'pesan' => 'File CV wajib diunggah (field: cv)'], 422);
    }
    if ($kodeError === UPLOAD_ERR_INI_SIZE || $kodeError === UPLOAD_ERR_FORM_SIZE) {
        kirim(['status' => 'error', 'pesan' => 'Ukuran file CV terlalu besar (maksimal 2 MB)'], 422);
    }
    if ($kodeError !== UPLOAD_ERR_OK) {
        kirim(['status' => 'error', 'pesan' => 'Gagal mengunggah file CV'], 422);
    }
    if (!is_uploaded_file($file['tmp_name'])) {
        kirim(['status' => 'error', 'pesan' => 'File CV tidak valid'], 422);
    }

    $ukuran = (int) $file['size'];
    if ($ukuran <= 0) {
        kirim(['status' => 'error', 'pesan' => 'File CV kosong'], 422);
    }
    if ($ukuran > UPLOAD_MAX_SIZE) {
        kirim(['status' => 'error', 'pesan' => 'Ukuran file CV terlalu besar (maksimal 2 MB)'], 422);
    }

    $ext = strtolower(pathinfo((string) $file['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, CV_EKSTENSI, true)) {
        kirim(['status' => 'error', 'pesan' => 'Format CV harus PDF, DOC, atau DOCX'], 422);
    }

    // Periksa isi file (MIME asli), bukan hanya nama ekstensinya.
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime  = (string) $finfo->file($file['tmp_name']);
    if (!in_array($mime, CV_MIME[$ext], true)) {
        kirim(['status' => 'error', 'pesan' => 'Isi file CV tidak sesuai dengan ekstensi .' . $ext], 422);
    }

    // --- Simpan file dengan nama acak agar aman ---
    if (!is_dir(UPLOAD_PATH) && !mkdir(UPLOAD_PATH, 0775, true) && !is_dir(UPLOAD_PATH)) {
        kirim(['status' => 'error', 'pesan' => 'Folder penyimpanan CV tidak dapat dibuat'], 500);
    }

    $namaSimpan = 'cv_' . date('Ymd_His') . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
    $tujuan     = UPLOAD_PATH . '/' . $namaSimpan;

    if (!move_uploaded_file($file['tmp_name'], $tujuan)) {
        kirim(['status' => 'error', 'pesan' => 'Gagal menyimpan file CV'], 500);
    }

    $pathRelatif = 'uploads/cv/' . $namaSimpan;

    try {
        $stmt = $pdo->prepare('INSERT INTO lamaran (lowongan_id, user_id, cv, status) VALUES (?, ?, ?, ?)');
        $stmt->execute([$lowonganId, $user['id'], $pathRelatif, 'Menunggu']);
    } catch (PDOException $e) {
        @unlink($tujuan); // jangan tinggalkan file yatim jika insert gagal
        if ($e->getCode() === '23000') {
            kirim(['status' => 'error', 'pesan' => 'Anda sudah pernah melamar lowongan ini'], 409);
        }
        throw $e;
    }

    $id = (int) $pdo->lastInsertId();

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Lamaran berhasil dikirim',
        'id'     => $id,
        'data'   => lamaran_format(lamaran_ambil_satu($id)),
    ], 201);
}

// ---------------------------------------------------------------------
// PATCH /lamaran/{id}  (perekrut pemilik lowongan, atau admin)
// Body JSON: status -> Menunggu | Diproses | Diterima | Ditolak
// ---------------------------------------------------------------------
function lamaran_update_status(string $rawId): void
{
    $user = pengguna();
    $id   = id_url($rawId);
    $pdo  = db();

    $lamaran = lamaran_ambil_satu($id);
    if (!$lamaran) {
        kirim(['status' => 'error', 'pesan' => 'Lamaran tidak ditemukan'], 404);
    }

    // --- Otorisasi perubahan status ---
    if ($user['role'] === 'perekrut') {
        if ((int) $lamaran['pemilik_lowongan_id'] !== $user['id']) {
            kirim(['status' => 'error', 'pesan' => 'Akses ditolak: lamaran ini bukan untuk lowongan milik Anda'], 403);
        }
    } elseif ($user['role'] !== 'admin') {
        kirim(['status' => 'error', 'pesan' => 'Akses ditolak: hanya perekrut atau admin yang dapat mengubah status lamaran'], 403);
    }

    // --- Validasi status ---
    $input  = input_json();
    $status = teks($input, 'status', 1, 20);

    $statusBaku = null;
    foreach (LAMARAN_STATUS as $s) {
        if (strcasecmp($s, $status) === 0) {
            $statusBaku = $s;
            break;
        }
    }
    if ($statusBaku === null) {
        kirim(['status' => 'error', 'pesan' => 'Status tidak valid. Pilihan: ' . implode(', ', LAMARAN_STATUS)], 422);
    }

    $stmt = $pdo->prepare('UPDATE lamaran SET status = ? WHERE id = ?');
    $stmt->execute([$statusBaku, $id]);

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Status lamaran diperbarui',
        'data'   => lamaran_format(lamaran_ambil_satu($id)),
    ]);
}

// ---------------------------------------------------------------------
// DELETE /lamaran/{id}
// - Admin  : boleh menghapus semua lamaran.
// - Pelamar: hanya lamaran miliknya & hanya saat status "Menunggu".
// - Perekrut: tidak diizinkan (403).
// ---------------------------------------------------------------------
function lamaran_destroy(string $rawId): void
{
    $user = pengguna();
    $id   = id_url($rawId);
    $pdo  = db();

    $lamaran = lamaran_ambil_satu($id);
    if (!$lamaran) {
        kirim(['status' => 'error', 'pesan' => 'Lamaran tidak ditemukan'], 404);
    }

    if ($user['role'] === 'admin') {
        // boleh menghapus semua
    } elseif ($user['role'] === 'pelamar') {
        if ((int) $lamaran['user_id'] !== $user['id']) {
            kirim(['status' => 'error', 'pesan' => 'Akses ditolak: lamaran ini bukan milik Anda'], 403);
        }
        if ($lamaran['status'] !== 'Menunggu') {
            kirim(['status' => 'error', 'pesan' => 'Lamaran yang sudah diproses tidak dapat ditarik'], 403);
        }
    } else {
        kirim(['status' => 'error', 'pesan' => 'Akses ditolak: perekrut tidak dapat menghapus lamaran'], 403);
    }

    $stmt = $pdo->prepare('DELETE FROM lamaran WHERE id = ?');
    $stmt->execute([$id]);

    // Hapus file CV terkait
    $file = UPLOAD_PATH . '/' . basename((string) $lamaran['cv']);
    if (is_file($file)) {
        @unlink($file);
    }

    kirim(['status' => 'sukses', 'pesan' => 'Lamaran dihapus']);
}

// ---------------------------------------------------------------------
// GET /lamaran/{id}/cv  (unduh / lihat file CV)
// Hak akses sama dengan melihat detail lamaran.
// ---------------------------------------------------------------------
function lamaran_unduh_cv(string $rawId): void
{
    $id   = id_url($rawId);
    $user = pengguna();

    $lamaran = lamaran_ambil_satu($id);
    if (!$lamaran) {
        kirim(['status' => 'error', 'pesan' => 'Lamaran tidak ditemukan'], 404);
    }
    if (!lamaran_boleh_lihat($lamaran, $user)) {
        kirim(['status' => 'error', 'pesan' => 'Akses ditolak: Anda tidak berhak mengunduh CV lamaran ini'], 403);
    }

    $namaFile = basename((string) $lamaran['cv']);
    $path     = UPLOAD_PATH . '/' . $namaFile;

    if ($namaFile === '' || !is_file($path)) {
        kirim(['status' => 'error', 'pesan' => 'File CV tidak ditemukan di server'], 404);
    }

    $ext  = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $mime = [
        'pdf'  => 'application/pdf',
        'doc'  => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ][$ext] ?? 'application/octet-stream';

    kirim_file($path, $mime, 'CV_Lamaran_' . $id . '.' . $ext);
}
