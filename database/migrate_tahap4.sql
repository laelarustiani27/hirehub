-- =====================================================================
-- database/migrate_tahap4.sql
-- Migrasi TAHAP 4: tabel audit log pemanggilan API eksternal
-- Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
-- ---------------------------------------------------------------------
-- KAPAN MEMAKAI FILE INI?
--   Database `lowongan_db` yang sudah berisi data dari Tahap 2/3.
--   File ini HANYA menambah tabel baru; tidak mengubah/menghapus data lama.
--   Aman dijalankan berulang kali (CREATE TABLE IF NOT EXISTS).
--
-- CARA MENJALANKAN (dari root proyek):
--   mysql -u root -h 127.0.0.1 lowongan_db < database/migrate_tahap4.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- TABEL: log_eksternal
-- Mencatat SETIAP percobaan pemanggilan API eksternal (Emsifa/Nominatim):
-- layanan, endpoint, status HTTP, durasi, berhasil/gagal, dan pesan error.
-- Cache HIT tidak dicatat di sini karena tidak memanggil API eksternal.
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
