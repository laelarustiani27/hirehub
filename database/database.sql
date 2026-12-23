-- =====================================================================
-- database/database.sql
-- Skema LENGKAP Proyek Akhir "JobConnect" (instalasi BARU)
-- Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
-- ---------------------------------------------------------------------
-- KAPAN MEMAKAI FILE INI?
--   * Instalasi BARU / database belum ada  -> import file ini.
--   * Database UTS `lowongan_db` yang SUDAH BERISI DATA -> JANGAN import
--     file ini; gunakan `database/migrate_from_uts.sql` agar data lama aman.
--
-- File ini TIDAK memakai DROP TABLE. Gunakan CREATE TABLE IF NOT EXISTS
-- dan INSERT IGNORE sehingga aman untuk database yang sudah berisi.
--
-- CARA MENJALANKAN:
--   mysql -u root -h 127.0.0.1 < database/database.sql
--   atau phpMyAdmin -> tab Import -> pilih file ini -> Go
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `lowongan_db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `lowongan_db`;

-- ---------------------------------------------------------------------
-- TABEL 1: users -> akun pengguna (admin / perekrut / pelamar)
-- Password disimpan sebagai hash Bcrypt hasil password_hash().
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id`         INT AUTO_INCREMENT PRIMARY KEY,
  `username`   VARCHAR(50)  NOT NULL,
  `nama`       VARCHAR(100) NULL,
  `email`      VARCHAR(100) NULL,
  `password`   VARCHAR(255) NOT NULL,
  `role`       VARCHAR(20)  NOT NULL DEFAULT 'pelamar',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `username` (`username`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- TABEL 2: lowongan -> data lowongan pekerjaan
--   user_id = pemilik lowongan (akun perekrut). NULL = data lama yang
--   dikelola admin. kode_lowongan tetap UNIQUE seperti pada UTS.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `lowongan` (
  `id`             INT AUTO_INCREMENT PRIMARY KEY,
  `kode_lowongan`  VARCHAR(20)  NOT NULL,
  `posisi`         VARCHAR(100) NOT NULL,
  `perusahaan`     VARCHAR(100) NOT NULL,
  `lokasi`         VARCHAR(50)  NOT NULL,
  `tipe`           VARCHAR(30)  NOT NULL,
  `user_id`        INT NULL,
  `deskripsi`      TEXT NULL,
  `persyaratan`    TEXT NULL,
  `alamat`         VARCHAR(255) NULL,
  `provinsi_id`    VARCHAR(10)  NULL,
  `provinsi_nama`  VARCHAR(100) NULL,
  `kota_id`        VARCHAR(10)  NULL,
  `kota_nama`      VARCHAR(100) NULL,
  `latitude`       DECIMAL(10,7) NULL,
  `longitude`      DECIMAL(10,7) NULL,
  `created_at`     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `kode_lowongan` (`kode_lowongan`),
  KEY `idx_lowongan_pemilik` (`user_id`),
  KEY `idx_lowongan_lokasi` (`lokasi`),
  KEY `idx_lowongan_tipe` (`tipe`),
  KEY `idx_lowongan_created` (`created_at`),
  CONSTRAINT `fk_lowongan_pemilik` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- TABEL 3: lamaran -> lamaran pekerjaan dari pelamar
--   UNIQUE(lowongan_id, user_id) mencegah lamaran ganda.
--   status: Menunggu -> Diproses -> Diterima / Ditolak.
-- ---------------------------------------------------------------------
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
  CONSTRAINT `fk_lamaran_lowongan` FOREIGN KEY (`lowongan_id`) REFERENCES `lowongan` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_lamaran_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- TABEL 4: log_api -> audit log request API + durasi (ms)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_api` (
  `id`        INT AUTO_INCREMENT PRIMARY KEY,
  `waktu`     DATETIME     NOT NULL,
  `method`    VARCHAR(10)  NOT NULL,
  `path`      VARCHAR(255) NOT NULL,
  `status`    INT          NOT NULL,
  `ip`        VARCHAR(45)  NOT NULL,
  `username`  VARCHAR(50)  NULL,
  `pesan`     VARCHAR(255) NULL,
  `durasi_ms` INT UNSIGNED NULL,
  KEY `idx_log_status` (`status`),
  KEY `idx_log_username` (`username`),
  KEY `idx_log_waktu` (`waktu`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- TABEL 5: log_eksternal -> audit log pemanggilan API eksternal
--   (Emsifa wilayah & Nominatim geocode). Cache HIT tidak dicatat karena
--   tidak memanggil API. Lihat juga database/migrate_tahap4.sql.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_eksternal` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `waktu`       DATETIME        NOT NULL,
  `layanan`     VARCHAR(20)     NOT NULL,
  `endpoint`    VARCHAR(255)    NOT NULL,
  `status_http` INT             NULL,
  `durasi_ms`   INT UNSIGNED    NULL,
  `sukses`      TINYINT(1)      NOT NULL DEFAULT 0,
  `pesan`       VARCHAR(255)    NULL,
  PRIMARY KEY (`id`),
  KEY `idx_logek_waktu` (`waktu`),
  KEY `idx_logek_layanan` (`layanan`),
  KEY `idx_logek_sukses` (`sukses`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- SEED AKUN (INSERT IGNORE: tidak menimpa akun yang sudah ada)
--   admin     / admin123    -> admin     (hash asli dari database UTS)
--   laela     / laela123    -> pelamar   (hash asli dari database UTS)
--   perekrut  / perekrut123 -> perekrut
--   perekrut2 / perekrut123 -> perekrut
--   pelamar   / pelamar123  -> pelamar
-- =====================================================================
INSERT IGNORE INTO `users` (`username`, `password`, `role`, `nama`, `email`) VALUES
  ('admin',     '$2y$12$RSFN3CSHltPzbLlK5EbxK.Sd5Wp27WCov9Y/6wkOuFziUCY0iI7iS', 'admin',    'Administrator JobConnect', 'admin@jobconnect.local'),
  ('laela',     '$2y$12$f.bPpyyZAq3boW4Cwpceius4oOIg8n0ZH1BZM9.cSOu2MXU9Av8zW', 'pelamar',  'Laela Rustiani',           'laela@jobconnect.local'),
  ('perekrut',  '$2y$10$vmbnO5an7a8sUwE/UtOGFevC8O/Z6V4cC7WUAy2OBLiQVk32QLq9K', 'perekrut', 'Tim Rekrutmen Nusantara',  'perekrut@jobconnect.local'),
  ('perekrut2', '$2y$10$vmbnO5an7a8sUwE/UtOGFevC8O/Z6V4cC7WUAy2OBLiQVk32QLq9K', 'perekrut', 'Tim Rekrutmen Sentosa',    'perekrut2@jobconnect.local'),
  ('pelamar',   '$2y$10$f72YRbyuzCv9nXEfhMQdkeiP6UjLcGbzvPFwP5vZSqUIFVGMv45Oe', 'pelamar',  'Budi Pelamar',             'pelamar@jobconnect.local');

-- =====================================================================
-- SEED LOWONGAN
-- LOKER-001 s/d LOKER-006 = data UTS (dikelola admin, user_id NULL)
-- =====================================================================
INSERT IGNORE INTO `lowongan` (`kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`) VALUES
  ('LOKER-001', 'Frontend Developer',        'PT Inovasi Digital Nusantara', 'Jakarta',    'Full-time'),
  ('LOKER-002', 'Backend Engineer (PHP)',    'PT Solusi Teknologi Bersama',  'Bandung',    'Full-time'),
  ('LOKER-003', 'UI/UX Designer',            'Creative Studio Nusantara',    'Yogyakarta', 'Remote'),
  ('LOKER-004', 'Quality Assurance Intern',  'PT Mega Aplikasi Sejahtera',   'Jakarta',    'Internship'),
  ('LOKER-005', 'Data Analyst',              'PT Global Data Analitika',     'Surabaya',   'Hybrid'),
  ('LOKER-006', 'SALES',                     'PT KAWAN LAMA',                'MALANG',     'Internship');

-- Lowongan demo milik akun perekrut / perekrut2 (lengkap dengan alamat & koordinat)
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
