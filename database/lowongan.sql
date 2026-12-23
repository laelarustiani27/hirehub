-- =====================================================================
-- database/lowongan.sql
-- Database API Lowongan Kerja + Autentikasi JWT & Otorisasi Role (UTS)
-- Nama : LAELA RUSTIANI
-- NIM  : 23670004
-- Kelas: R7D
-- =====================================================================

CREATE DATABASE IF NOT EXISTS lowongan_db CHARACTER SET utf8mb4;
USE lowongan_db;

-- ---------------------------------------------------------------------
-- TABEL 1: lowongan -> data lowongan pekerjaan
-- Kolom pertama setelah id adalah kode_lowongan yang bersifat UNIQUE
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS lowongan;
CREATE TABLE lowongan (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  kode_lowongan  VARCHAR(20)  NOT NULL UNIQUE,
  posisi         VARCHAR(100) NOT NULL,
  perusahaan     VARCHAR(100) NOT NULL,
  lokasi         VARCHAR(50)  NOT NULL,
  tipe           VARCHAR(30)  NOT NULL,
  created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- TABEL 2: users -> akun pengguna untuk autentikasi & otorisasi
-- Password di-hash menggunakan password_hash() (Bcrypt)
-- Role: 'admin' (akses penuh) atau 'user' (hanya membaca data)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS users;
CREATE TABLE users (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  username  VARCHAR(50)  NOT NULL UNIQUE,
  password  VARCHAR(255) NOT NULL,
  role      VARCHAR(10)  NOT NULL DEFAULT 'user'
);

-- ---------------------------------------------------------------------
-- TABEL 3: log_api -> audit log & pencatatan aktivitas request
-- Digunakan juga sebagai sumber data rate limiting
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS log_api;
CREATE TABLE log_api (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  waktu    DATETIME     NOT NULL,
  method   VARCHAR(10)  NOT NULL,
  path     VARCHAR(255) NOT NULL,
  status   INT          NOT NULL,
  ip       VARCHAR(45)  NOT NULL,
  username VARCHAR(50)  NULL,
  pesan    VARCHAR(255) NULL
);

-- ---------------------------------------------------------------------
-- Data Seed Pengguna:
-- 1. admin / admin123 (role: admin)
-- 2. laela / laela123 (role: user)
-- ---------------------------------------------------------------------
INSERT INTO users (username, password, role) VALUES
  ('admin', '$2y$12$RSFN3CSHltPzbLlK5EbxK.Sd5Wp27WCov9Y/6wkOuFziUCY0iI7iS', 'admin'),
  ('laela', '$2y$12$f.bPpyyZAq3boW4Cwpceius4oOIg8n0ZH2BZM9.cSOu2MXU9Av8zW', 'user');

-- ---------------------------------------------------------------------
-- Data Seed Lowongan Kerja (Minimal 5 baris sesuai rubrik penilaian)
-- ---------------------------------------------------------------------
INSERT INTO lowongan (kode_lowongan, posisi, perusahaan, lokasi, tipe) VALUES
  ('LOKER-001', 'Frontend Developer',        'PT Inovasi Digital Nusantara', 'Jakarta',    'Full-time'),
  ('LOKER-002', 'Backend Engineer (PHP)',    'PT Solusi Teknologi Bersama',  'Bandung',    'Full-time'),
  ('LOKER-003', 'UI/UX Designer',            'Creative Studio Nusantara',    'Yogyakarta', 'Remote'),
  ('LOKER-004', 'Quality Assurance Intern',  'PT Mega Aplikasi Sejahtera',   'Jakarta',    'Internship'),
  ('LOKER-005', 'Data Analyst',              'PT Global Data Analitika',     'Surabaya',   'Hybrid');
