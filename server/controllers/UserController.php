<?php
// =====================================================================
// server/controllers/UserController.php -- Kelola pengguna (khusus admin)
// =====================================================================

const DAFTAR_ROLE = ['admin', 'perekrut', 'pelamar'];

function user_format(array $baris): array
{
    $baris['id'] = (int) $baris['id'];
    return $baris;
}

// ---------------------------------------------------------------------
// GET /users  (khusus admin)
// Query opsional: role (admin|perekrut|pelamar), q (cari nama/username/email),
//                 page, per_page
// Tidak pernah mengembalikan kolom password.
// ---------------------------------------------------------------------
function users_index(): void
{
    wajib_role(['admin']);

    [$page, $perPage, $offset] = parameter_paginasi(10, 100);

    $where  = [];
    $params = [];

    $role = query_teks('role');
    if ($role !== '') {
        $role = strtolower($role);
        if (!in_array($role, DAFTAR_ROLE, true)) {
            kirim(['status' => 'error', 'pesan' => 'Filter role tidak valid. Pilihan: ' . implode(', ', DAFTAR_ROLE)], 422);
        }
        $where[] = 'role = ?';
        $params[] = $role;
    }

    $q = query_teks('q');
    if ($q !== '') {
        $where[] = '(username LIKE ? OR nama LIKE ? OR email LIKE ?)';
        $like = '%' . $q . '%';
        array_push($params, $like, $like, $like);
    }

    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $pdo = db();

    $stmt = $pdo->prepare("SELECT COUNT(*) FROM users $whereSql");
    $stmt->execute($params);
    $total = (int) $stmt->fetchColumn();

    $sql = "SELECT id, username, nama, email, role, created_at
            FROM users $whereSql
            ORDER BY id ASC
            LIMIT $perPage OFFSET $offset";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $data = array_map('user_format', $stmt->fetchAll());

    // Ringkasan jumlah pengguna per role (untuk kartu statistik dashboard admin)
    $ringkasan = ['admin' => 0, 'perekrut' => 0, 'pelamar' => 0];
    foreach ($pdo->query('SELECT role, COUNT(*) AS jumlah FROM users GROUP BY role')->fetchAll() as $r) {
        if (array_key_exists($r['role'], $ringkasan)) {
            $ringkasan[$r['role']] = (int) $r['jumlah'];
        }
    }

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Daftar pengguna',
        'data'   => $data,
        'meta'   => meta_paginasi($page, $perPage, $total),
        'ringkasan' => $ringkasan,
    ]);
}

// ---------------------------------------------------------------------
// PATCH /users/{id}  (khusus admin)
// Body JSON: role  ->  admin | perekrut | pelamar
// Admin tidak boleh mengubah role akunnya sendiri (agar tidak terkunci).
// ---------------------------------------------------------------------
function users_update_role(string $rawId): void
{
    wajib_role(['admin']);

    $idAdmin = id_url($rawId);
    $admin   = pengguna();
    $pdo     = db();

    $stmt = $pdo->prepare('SELECT id, username, nama, email, role, created_at FROM users WHERE id = ?');
    $stmt->execute([$idAdmin]);
    $target = $stmt->fetch();

    if (!$target) {
        kirim(['status' => 'error', 'pesan' => 'Pengguna tidak ditemukan'], 404);
    }

    if ((int) $target['id'] === $admin['id']) {
        kirim(['status' => 'error', 'pesan' => 'Role akun sendiri tidak dapat diubah'], 422);
    }

    $input = input_json();
    $role  = strtolower(teks($input, 'role', 4, 10));

    if (!in_array($role, DAFTAR_ROLE, true)) {
        kirim([
            'status' => 'error',
            'pesan'  => 'Role tidak valid. Pilihan: admin, perekrut, pelamar',
        ], 422);
    }

    $stmt = $pdo->prepare('UPDATE users SET role = ? WHERE id = ?');
    $stmt->execute([$role, $idAdmin]);

    $stmt = $pdo->prepare('SELECT id, username, nama, email, role, created_at FROM users WHERE id = ?');
    $stmt->execute([$idAdmin]);
    $baru = user_format($stmt->fetch());

    kirim([
        'status' => 'sukses',
        'pesan'  => 'Role pengguna berhasil diperbarui',
        'data'   => $baru,
    ]);
}
