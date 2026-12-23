-- =====================================================================
-- database/migrate_from_uts.sql
-- Migrasi database UTS  ->  Proyek Akhir "JobConnect"
-- Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
-- ---------------------------------------------------------------------
-- SIFAT MIGRASI:
--   * NON-DESTRUKTIF : TIDAK ada DROP TABLE / DELETE / TRUNCATE data lama.
--   * Hanya MENAMBAH kolom, index, foreign key, tabel `lamaran`, dan
--     akun/demo baru (memakai INSERT IGNORE sehingga data lama aman).
--   * IDEMPOTEN : aman dijalankan lebih dari satu kali.
--
-- CARA MENJALANKAN (pilih salah satu):
--   1) Terminal / Command Prompt:
--        mysql -u root -h 127.0.0.1 < database/migrate_from_uts.sql
--   2) phpMyAdmin:
--        pilih database `lowongan_db` -> tab Import -> pilih file ini -> Go
--
-- CATATAN: Sebelum menjalankan, WAJIB backup database terlebih dahulu!
-- =====================================================================

USE lowongan_db;

-- ---------------------------------------------------------------------
-- Prosedur bantu: hanya menjalankan ALTER jika objek belum ada.
-- (MySQL 8 belum mendukung "ADD COLUMN IF NOT EXISTS" secara native.)
-- ---------------------------------------------------------------------
DROP PROCEDURE IF EXISTS jc_add_column;
DROP PROCEDURE IF EXISTS jc_add_index;
DROP PROCEDURE IF EXISTS jc_add_fk;

DELIMITER $$

CREATE PROCEDURE jc_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_ddl TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @jc_sql = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN ', p_ddl);
    PREPARE jc_stmt FROM @jc_sql;
    EXECUTE jc_stmt;
    DEALLOCATE PREPARE jc_stmt;
  END IF;
END$$

CREATE PROCEDURE jc_add_index(IN p_table VARCHAR(64), IN p_index VARCHAR(64), IN p_ddl TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND INDEX_NAME = p_index
  ) THEN
    SET @jc_sql = CONCAT('ALTER TABLE `', p_table, '` ADD ', p_ddl);
    PREPARE jc_stmt FROM @jc_sql;
    EXECUTE jc_stmt;
    DEALLOCATE PREPARE jc_stmt;
  END IF;
END$$

CREATE PROCEDURE jc_add_fk(IN p_table VARCHAR(64), IN p_fk VARCHAR(64), IN p_ddl TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table
      AND CONSTRAINT_NAME = p_fk AND CONSTRAINT_TYPE = 'FOREIGN KEY'
  ) THEN
    SET @jc_sql = CONCAT('ALTER TABLE `', p_table, '` ADD ', p_ddl);
    PREPARE jc_stmt FROM @jc_sql;
    EXECUTE jc_stmt;
    DEALLOCATE PREPARE jc_stmt;
  END IF;
END$$

DELIMITER ;

-- =====================================================================
-- 1. TABEL users : tambah nama, email, created_at; perluas role
-- =====================================================================
CALL jc_add_column('users', 'nama',       '`nama` VARCHAR(100) NULL AFTER `username`');
CALL jc_add_column('users', 'email',      '`email` VARCHAR(100) NULL AFTER `nama`');
CALL jc_add_column('users', 'created_at', '`created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP');

-- role lama: admin / user. Role baru: admin / perekrut / pelamar.
ALTER TABLE `users` MODIFY COLUMN `role` VARCHAR(20) NOT NULL DEFAULT 'pelamar';

-- Akun lama tetap ada (id, username, password hash tidak diubah).
-- Role 'user' dipetakan menjadi 'pelamar' (hak baca + melamar).
UPDATE `users` SET `role` = 'pelamar' WHERE `role` = 'user';

-- Lengkapi kolom baru untuk akun lama agar tidak ada nilai kosong.
UPDATE `users` SET `nama`  = `username` WHERE `nama` IS NULL OR `nama` = '';
UPDATE `users` SET `email` = CONCAT(`username`, '@jobconnect.local') WHERE `email` IS NULL OR `email` = '';

CALL jc_add_index('users', 'uq_users_email', 'UNIQUE KEY `uq_users_email` (`email`)');

-- =====================================================================
-- 2. TABEL lowongan : kepemilikan perekrut, detail, alamat & koordinat
--    Kolom lama (kode_lowongan, posisi, perusahaan, lokasi, tipe,
--    created_at) TIDAK diubah dan datanya TIDAK disentuh.
-- =====================================================================
CALL jc_add_column('lowongan', 'user_id',       '`user_id` INT NULL AFTER `tipe`');
CALL jc_add_column('lowongan', 'deskripsi',     '`deskripsi` TEXT NULL AFTER `user_id`');
CALL jc_add_column('lowongan', 'persyaratan',   '`persyaratan` TEXT NULL AFTER `deskripsi`');
CALL jc_add_column('lowongan', 'alamat',        '`alamat` VARCHAR(255) NULL AFTER `persyaratan`');
CALL jc_add_column('lowongan', 'provinsi_id',   '`provinsi_id` VARCHAR(10) NULL AFTER `alamat`');
CALL jc_add_column('lowongan', 'provinsi_nama', '`provinsi_nama` VARCHAR(100) NULL AFTER `provinsi_id`');
CALL jc_add_column('lowongan', 'kota_id',       '`kota_id` VARCHAR(10) NULL AFTER `provinsi_nama`');
CALL jc_add_column('lowongan', 'kota_nama',     '`kota_nama` VARCHAR(100) NULL AFTER `kota_id`');
CALL jc_add_column('lowongan', 'latitude',      '`latitude` DECIMAL(10,7) NULL AFTER `kota_nama`');
CALL jc_add_column('lowongan', 'longitude',     '`longitude` DECIMAL(10,7) NULL AFTER `latitude`');
CALL jc_add_column('lowongan', 'updated_at',    '`updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

CALL jc_add_index('lowongan', 'idx_lowongan_pemilik', 'KEY `idx_lowongan_pemilik` (`user_id`)');
CALL jc_add_index('lowongan', 'idx_lowongan_lokasi',  'KEY `idx_lowongan_lokasi` (`lokasi`)');
CALL jc_add_index('lowongan', 'idx_lowongan_tipe',    'KEY `idx_lowongan_tipe` (`tipe`)');
CALL jc_add_index('lowongan', 'idx_lowongan_created', 'KEY `idx_lowongan_created` (`created_at`)');

-- Relasi kepemilikan: jika akun perekrut dihapus, lowongan tetap ada (user_id NULL).
CALL jc_add_fk('lowongan', 'fk_lowongan_pemilik',
  'CONSTRAINT `fk_lowongan_pemilik` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE');

-- =====================================================================
-- 3. TABEL BARU lamaran : relasi users & lowongan
--    UNIQUE(lowongan_id, user_id) mencegah lamaran ganda pada lowongan sama.
-- =====================================================================
CREATE TABLE IF NOT EXISTS `lamaran` (
  `id`          INT AUTO_INCREMENT PRIMARY KEY,
  `lowongan_id` INT NOT NULL,
  `user_id`     INT NOT NULL,
  `cv`          VARCHAR(255) NOT NULL,
  `status`      ENUM('Menunggu','Diproses','Diterima','Ditolak') NOT NULL DEFAULT 'Menunggu',
  `created_at`  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_lamaran_lowongan_user` (`lowongan_id`, `user_id`),
  KEY `idx_lamaran_user` (`user_id`),
  KEY `idx_lamaran_status` (`status`),
  CONSTRAINT `fk_lamaran_lowongan` FOREIGN KEY (`lowongan_id`) REFERENCES `lowongan` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_lamaran_user`     FOREIGN KEY (`user_id`)     REFERENCES `users` (`id`)    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 4. TABEL log_api : tambah durasi_ms + index filter
--    Baris log lama TIDAK diubah (durasi_ms berisi NULL).
-- =====================================================================
CALL jc_add_column('log_api', 'durasi_ms', '`durasi_ms` INT UNSIGNED NULL AFTER `pesan`');
CALL jc_add_index('log_api', 'idx_log_status',   'KEY `idx_log_status` (`status`)');
CALL jc_add_index('log_api', 'idx_log_username', 'KEY `idx_log_username` (`username`)');
CALL jc_add_index('log_api', 'idx_log_waktu',    'KEY `idx_log_waktu` (`waktu`)');

-- =====================================================================
-- 5. SEED AKUN BARU (INSERT IGNORE: akun yang sudah ada TIDAK ditimpa)
--    Password di-hash dengan password_hash() (Bcrypt).
--      perekrut  / perekrut123   (role perekrut)
--      perekrut2 / perekrut123   (role perekrut, untuk uji kepemilikan)
--      pelamar   / pelamar123    (role pelamar)
-- =====================================================================
INSERT IGNORE INTO `users` (`username`, `password`, `role`, `nama`, `email`) VALUES
  ('perekrut',  '$2y$10$vmbnO5an7a8sUwE/UtOGFevC8O/Z6V4cC7WUAy2OBLiQVk32QLq9K', 'perekrut', 'Tim Rekrutmen Nusantara', 'perekrut@jobconnect.local'),
  ('perekrut2', '$2y$10$vmbnO5an7a8sUwE/UtOGFevC8O/Z6V4cC7WUAy2OBLiQVk32QLq9K', 'perekrut', 'Tim Rekrutmen Sentosa',   'perekrut2@jobconnect.local'),
  ('pelamar',   '$2y$10$f72YRbyuzCv9nXEfhMQdkeiP6UjLcGbzvPFwP5vZSqUIFVGMv45Oe', 'pelamar',  'Budi Pelamar',            'pelamar@jobconnect.local');

-- =====================================================================
-- 6. DATA DEMO TAMBAHAN (opsional, hanya ditambahkan bila kode belum ada)
--    Lowongan lama LOKER-001 s/d LOKER-006 tetap utuh dengan user_id NULL
--    (dikelola admin). Dua lowongan berikut dimiliki akun perekrut.
-- =====================================================================
INSERT IGNORE INTO `lowongan`
  (`kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`, `user_id`,
   `deskripsi`, `persyaratan`, `alamat`, `provinsi_id`, `provinsi_nama`,
   `kota_id`, `kota_nama`, `latitude`, `longitude`)
SELECT
  'LOKER-007', 'Laravel Developer', 'PT Inovasi Digital Nusantara', 'Jakarta Selatan', 'Full-time', `id`,
  'Mengembangkan aplikasi web portal rekrutmen dan layanan internal perusahaan menggunakan PHP, Laravel, dan MySQL. Bekerja sama dengan tim produk dan desain untuk menghadirkan fitur baru.',
  '- Minimal S1 Teknik Informatika / Sistem Informasi\n- Menguasai PHP, Laravel, MySQL, dan Git\n- Mampu bekerja dalam tim dan komunikatif',
  'Jl. Jenderal Sudirman No. 1, Jakarta Selatan', '31', 'DKI JAKARTA', '3171', 'KOTA JAKARTA SELATAN',
  -6.2253000, 106.8080000
FROM `users` WHERE `username` = 'perekrut' LIMIT 1;

INSERT IGNORE INTO `lowongan`
  (`kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`, `user_id`,
   `deskripsi`, `persyaratan`, `alamat`, `provinsi_id`, `provinsi_nama`,
   `kota_id`, `kota_nama`, `latitude`, `longitude`)
SELECT
  'LOKER-008', 'Mobile Developer (Flutter)', 'PT Solusi Teknologi Bersama', 'Bandung', 'Hybrid', `id`,
  'Membangun aplikasi mobile Android dan iOS menggunakan Flutter untuk produk rekrutmen. Melakukan integrasi dengan REST API dan menjaga kualitas kode.',
  '- Menguasai Dart dan Flutter\n- Memahami REST API, Git, serta state management\n- Memiliki portofolio aplikasi mobile menjadi nilai tambah',
  'Jl. Asia Afrika, Bandung', '32', 'JAWA BARAT', '3273', 'KOTA BANDUNG',
  -6.9175000, 107.6191000
FROM `users` WHERE `username` = 'perekrut2' LIMIT 1;

-- =====================================================================
-- 7. Bersihkan prosedur bantu agar database tetap rapi
-- =====================================================================
DROP PROCEDURE IF EXISTS jc_add_column;
DROP PROCEDURE IF EXISTS jc_add_index;
DROP PROCEDURE IF EXISTS jc_add_fk;
