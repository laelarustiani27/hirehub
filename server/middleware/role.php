<?php
// =====================================================================
// server/middleware/role.php -- Otorisasi role ("Bolehkah kamu?")
// =====================================================================

// Hanya role yang termasuk daftar $roles yang boleh melanjutkan.
// Selain itu -> 403 Forbidden.
function wajib_role(array $roles): void
{
    $user = pengguna();

    if (!in_array($user['role'] ?? '', $roles, true)) {
        kirim([
            'status' => 'error',
            'pesan'  => 'Akses ditolak: fitur ini hanya untuk role ' . implode(', ', $roles),
        ], 403);
    }
}

// Kompatibilitas nama fungsi lama UTS (dipakai bila kode lama memanggilnya).
function wajib_admin(array $pengguna): void
{
    if (($pengguna['role'] ?? '') !== 'admin') {
        kirim(['status' => 'error', 'pesan' => 'Akses ditolak: hanya admin yang boleh'], 403);
    }
}
