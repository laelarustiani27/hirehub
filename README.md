# HireHub — Portal Lowongan Kerja & Rekrutmen

> **Proyek Akhir Teknologi Web Service** — PHP Native + MySQL (PDO) tanpa framework, REST API ber-JWT, dan antarmuka SPA (Vanilla JavaScript).

| | |
| --- | --- |
| **Nama** | LAELA RUSTIANI |
| **NIM** | 23670004 |
| **Kelas** | R7D |
| **Tema** | Lowongan Kerja / Rekrutmen |
| **Nama Aplikasi** | HireHub |
| **Database** | `lowongan_db` |

HireHub menghubungkan **pelamar** dengan **perekrut** dalam satu portal: perekrut memasang lowongan
lengkap dengan wilayah (dropdown bertingkat provinsi → kabupaten/kota → kecamatan → kelurahan) dan titik
koordinat di peta; pelamar mencari lowongan, melamar dengan mengunggah CV, lalu memantau status
lamarannya; admin mengelola pengguna, seluruh data, serta memantau audit log API dan log pemanggilan
API eksternal. Proyek ini merupakan kelanjutan dari UTS dan **seluruh data asli UTS tetap dipertahankan**
(5 pengguna, 8 lowongan, 0 lamaran).

---

## Daftar Isi

1. [Fitur Utama](#1-fitur-utama)
2. [Arsitektur & Teknologi](#2-arsitektur--teknologi)
3. [Struktur Folder](#3-struktur-folder)
4. [Kebutuhan Sistem](#4-kebutuhan-sistem)
5. [Instalasi & Konfigurasi `.env`](#5-instalasi--konfigurasi-env)
6. [Database](#6-database)
7. [Cara Menjalankan Aplikasi](#7-cara-menjalankan-aplikasi)
8. [Akun Demo](#8-akun-demo)
9. [Pembagian Role & Hak Akses](#9-pembagian-role--hak-akses)
10. [Daftar Endpoint API](#10-daftar-endpoint-api)
11. [Format Respons & Kode Status](#11-format-respons--kode-status)
12. [Integrasi API Eksternal](#12-integrasi-api-eksternal)
13. [Dokumentasi API (Swagger UI & OpenAPI)](#13-dokumentasi-api-swagger-ui--openapi)
14. [Koleksi Postman & Newman](#14-koleksi-postman--newman)
15. [Pengujian](#15-pengujian)
16. [Keamanan](#16-keamanan)
17. [Troubleshooting](#17-troubleshooting)

---

## 1. Fitur Utama

**Landing Page Publik HireHub (tanpa login)**
- Halaman pertama saat membuka aplikasi adalah landing page publik `#/beranda` dengan navbar (logo lengkap HireHub, Beranda, Cari Lowongan, Tentang Kami, Login, Daftar).
- Hero "Temukan Karier Impianmu Bersama HireHub" dengan pencarian posisi/kata kunci + lokasi, statistik platform nyata dari database (`GET /publik/statistik`), 6 kategori pekerjaan berikon, lowongan terbaru dari API (`GET /publik/lowongan`), bagian "Mengapa Memilih HireHub?", "Cara Kerja HireHub", CTA daftar, dan footer lengkap.
- Halaman cari lowongan publik `#/cari` (kata kunci, lokasi, provinsi, tipe, urutan, paginasi) dan detail lowongan publik `#/lowongan/{id}`; tombol lamar mengarah ke login.
- Logo resmi HireHub (`client/assets/hirehub-logo.png` dan favicon `client/assets/hirehub-icon.png`) dipakai di landing page, halaman login/registrasi, sidebar dashboard, footer, dan dokumentasi API.

**Autentikasi & Otorisasi**
- Registrasi akun pelamar (username unik, email unik, password di-hash Bcrypt).
- Login dengan **JWT (HS256)** masa berlaku maksimal 1 jam; token dikirim lewat header `Authorization: Bearer <token>`.
- Otorisasi berbasis role (`admin`, `perekrut`, `pelamar`) dan kepemilikan data.
- Frontend menyimpan token di **`sessionStorage`** (bukan `localStorage`), dan otomatis logout saat token kedaluwarsa.

**Manajemen Lowongan**
- CRUD lowongan: perekrut mengelola lowongan miliknya, admin mengelola semua lowongan (termasuk lowongan warisan UTS yang `user_id`-nya `NULL`).
- Pencarian & filter: kata kunci (`q`), lokasi, tipe pekerjaan, provinsi, `milik_saya`; pengurutan whitelist (`sort`, `order`); paginasi.
- Wilayah bertingkat (provinsi/kabupaten/kecamatan/kelurahan) dan koordinat peta (Leaflet, ubin peta dimuat dari layanan peta publik; data wilayah & geocode selalu lewat proxy server `/wilayah/*`).

**Lamaran & CV**
- Pelamar melamar lowongan dengan unggah CV (PDF/DOC/DOCX, maksimal 2 MB); satu lamaran per lowongan per pelamar.
- Validasi file di server: ekstensi, ukuran, file kosong, dan **kecocokan isi file dengan ekstensi (finfo/MIME)**.
- File CV disimpan dengan nama acak di `server/uploads/cv/` (tidak dapat diakses langsung dari web) dan diunduh melalui endpoint ber-JWT.
- Alur status lamaran: `Menunggu` → `Diproses` → `Diterima` / `Ditolak`.
- Pelamar dapat menarik lamarannya sendiri selama status masih `Menunggu`; perekrut pemilik lowongan / admin dapat mengubah status; admin dapat menghapus lamaran. Penghapusan lowongan ikut menghapus lamaran dan file CV (cascade).

**Admin & Audit Log**
- Manajemen pengguna: daftar, filter role/pencarian, ringkasan jumlah per role, ubah role (admin tidak dapat menurunkan role akunnya sendiri).
- **Log API** (`log_api`): setiap request tercatat (method, path tanpa query string, status, IP, username, pesan, durasi ms) dengan filter status/method/username/rentang tanggal dan paginasi.
- **Log eksternal** (`log_eksternal`): setiap panggilan Emsifa/Nominatim tercatat (layanan, endpoint, status HTTP, durasi, sukses/gagal, pesan) beserta ringkasan.

**Integrasi API Eksternal (via proxy server)**
- Data wilayah Indonesia dari **Emsifa API** dan pencarian/reverse geocode dari **Nominatim (OpenStreetMap)**.
- Frontend **tidak pernah** memanggil penyedia eksternal secara langsung.
- Cache file di `server/storage/cache/`, jeda aman 1,1 detik antar panggilan Nominatim, timeout maksimal 5 detik, serta fallback bercabang (`cache` → `cache_lama` → `fallback`).

**Antarmuka & Dokumentasi**
- SPA responsif (mobile/tablet/desktop) dengan tema terang, notifikasi toast, modal konfirmasi, skeleton loading, peta SVG sederhana pada daftar lowongan dan peta Leaflet interaktif pada detail.
- Dokumentasi OpenAPI 3.0.3 + **Swagger UI** di `/docs/` (aset lokal, tanpa CDN).
- Koleksi **Postman** (92 request, 446 assertion) siap dijalankan manual maupun dengan **Newman**.

---

## 2. Arsitektur & Teknologi

| Lapisan | Teknologi |
| --- | --- |
| Frontend | HTML5, CSS3 (custom properties, responsif), Vanilla JavaScript (ES modules, hash routing, SPA) |
| Backend | PHP 8 Native (procedural + controller per resource), PDO MySQL, tanpa Composer/framework |
| Autentikasi | JWT HS256 buatan sendiri (`server/services/jwt_service.php`), `password_hash()` Bcrypt |
| Database | MySQL 8 (`lowongan_db`, 5 tabel: `users`, `lowongan`, `lamaran`, `log_api`, `log_eksternal`) |
| API Eksternal | Emsifa Wilayah Indonesia, Nominatim OpenStreetMap (melalui proxy `/wilayah/*`) |
| Dokumentasi | OpenAPI 3.0.3 (`docs/openapi.yaml`), Swagger UI 5.36.0 (di-vendor lokal di `docs/swagger/`) |
| Pengujian | Suite PHP CLI kustom (`tests/`), Playwright-core E2E (`tests/e2e/`), Newman (`postman/`) |

Alur request: `Browser (client/)` → `Apache /docs` → `server/index.php` → middleware CORS, rate limit, autentikasi JWT, otorisasi role → controller → model/PDO → respons JSON. Setiap request melewati logger (`helpers/logger.php`) yang mencatat ke `log_api` setelah respons terkirim.

---

## 3. Struktur Folder

```text
uts-loker-laelarustiani-23670004/
├── .env                          # Konfigurasi rahasia (TIDAK ikut git; buat dari .env.example)
├── .env.example                  # Contoh konfigurasi tanpa rahasia asli
├── .gitignore
├── .htaccess                     # Proteksi Apache: tolak dotfile, folder backup/database/tests, file .sql/.md
├── README.md                     # Dokumen ini
├── CHEATSHEET_PRESENTASI.md      # Catatan ringkas untuk presentasi
│
├── client/                       # FRONTEND SPA (Vanilla JS)
│   ├── index.html                #   Satu halaman, memuat CSS & main.js
│   ├── assets/
│   │   ├── hirehub-logo.png      #   Logo lengkap resmi HireHub (navbar, footer, auth, sidebar)
│   │   └── hirehub-icon.png      #   Ikon resmi HireHub (favicon, boot loading)
│   ├── css/style.css
│   ├── js/main.js                #   Seluruh logika frontend: API/JWT, UI, views, landing publik, router & state
│   └── test_client.php           #   Arsip penguji API era UTS (tidak dipakai aplikasi)
│
├── server/                       # BACKEND REST API (PHP Native)
│   ├── .htaccess                 #   Rewrite semua request ke index.php + tolak akses folder internal
│   ├── index.php                 #   Front controller: autoload ringan, CORS, dispatch rute, error handler
│   ├── router.php                #   Router untuk "php -S" (tanpa Apache)
│   ├── koneksi.php               #   Koneksi PDO MySQL
│   ├── jwt.php / fungsi.php      #   Shim kompatibilitas fungsi era UTS
│   ├── config/
│   │   ├── env.php               #   Pembaca .env sederhana + fungsi env()
│   │   ├── app.php               #   Konstanta: JWT, rate limit, path upload, cache, timeout, TTL
│   │   └── database.php          #   Koneksi database + helper
│   ├── routes/api.php            #   Tabel rute (31 operasi) + alias UTS (/login, /me, /log)
│   ├── middleware/
│   │   ├── cors.php              #   Header CORS & preflight OPTIONS
│   │   ├── rate_limit.php        #   Rate limit global 120 req/menit/IP + login gagal 5/menit
│   │   ├── auth.php              #   wajib_login(): verifikasi JWT dari header Authorization
│   │   └── role.php              #   wajib_role(): batasi role
│   ├── controllers/
│   │   ├── AuthController.php    #   register, login, me
│   │   ├── UserController.php    #   index, update role (admin)
│   │   ├── LowonganController.php#   CRUD + filter + sort + paginasi (wajib login)
│   │   ├── PublikController.php  #   Endpoint publik landing page: statistik, daftar & detail lowongan
│   │   ├── LamaranController.php #   kirim, daftar, detail, ubah status, hapus, unduh CV
│   │   ├── LogController.php     #   logs, logs/eksternal, alias /log
│   │   └── WilayahController.php #   proxy wilayah & geocode
│   ├── helpers/
│   │   ├── request.php           #   Pembaca body JSON, query, parameter path
│   │   ├── response.php          #   kirim() JSON seragam
│   │   ├── validator.php         #   Validasi input & pesan kesalahan
│   │   ├── cache.php             #   Cache file + TTL + cache lama
│   │   └── logger.php            #   Pencatatan log_api & log_eksternal
│   ├── services/
│   │   ├── jwt_service.php       #   encode/decode JWT HS256
│   │   ├── http_client.php       #   HTTP client cURL (timeout 5 dtk, User-Agent, throttle)
│   │   ├── wilayah_service.php   #   Emsifa + cache + fallback 34 provinsi & data terbatas
│   │   └── geocode_service.php   #   Nominatim search/reverse + cache + fallback
│   ├── storage/
│   │   ├── cache/                #   Cache JSON (dibuat otomatis, tidak di-commit)
│   │   └── logs/                 #   Log internal (tidak di-commit)
│   └── uploads/
│       └── cv/                   #   File CV terunggah (.htaccess menolak akses langsung)
│
├── database/
│   ├── database.sql              # SKEMA LENGKAP untuk instalasi BARU (idempoten, CREATE IF NOT EXISTS + INSERT IGNORE)
│   ├── migrate_from_uts.sql      # Migrasi non-destruktif dari database UTS (aman untuk data lama)
│   ├── migrate_tahap4.sql        # Migrasi tahap 4: tabel log_eksternal
│   ├── lowongan.sql              # Arsip skema UTS asli
│   └── mhs.sql                   # Arsip tugas Pertemuan 7 (tidak dipakai HireHub)
│
├── docs/                         # DOKUMENTASI API
│   ├── index.html                #   Halaman Swagger UI (memuat openapi.yaml)
│   ├── openapi.yaml              #   Spesifikasi OpenAPI 3.0.3 (31 operasi, 6 tag)
│   ├── .htaccess                 #   DirectoryIndex + MIME YAML + tolak dotfile
│   └── swagger/                  #   Aset Swagger UI 5.36.0 lokal (tanpa CDN)
│
├── postman/
│   ├── collection.json           # Koleksi Postman v2.1.0: 7 folder, 92 request, semua ber-test
│   └── files/                    # Berkas contoh unggahan: cv_contoh.pdf, cv_salah.txt, cv_palsu.pdf
│
├── tests/
│   ├── uji_backend.php           # 138 pengujian backend (HTTP nyata)
│   ├── uji_eksternal.php         # 62 pengujian integrasi API eksternal (jaringan, cache, fallback, timeout)
│   ├── server_lambat.php         # Server tiruan lambat 10 dtk untuk menguji timeout 5 dtk
│   └── e2e/                      # Pengujian end-to-end Playwright (lihat tests/e2e/README.md)
│       ├── lib.mjs               #   Helper bersama (browser, login UI, kuota, SQL)
│       ├── e2e-landing.mjs #   Landing page publik HireHub (tanpa login): hero, statistik DB nyata, lowongan terbaru, pencarian, detail, responsif
│       │   ├── e2e-1.mjs … e2e-4.mjs #   Auth+Admin, Perekrut+Pelamar, proses lamaran+CRUD admin, responsif
│       ├── docs-test.mjs         #   Uji Swagger UI /docs
│       ├── package.json
│       └── README.md
│
├── latihan/                      # Materi latihan Pertemuan 8 (tidak dipakai aplikasi)
└── backup/                       # Cadangan lokal pengembang (tidak ikut git, diblokir web)
```

> **Catatan:** folder `tests/`, `database/`, `backup/`, file `.env`, `.htaccess`, `.md`, `.sql` sudah diblokir dari akses web oleh `.htaccess` root, dan folder internal server (`config`, `controllers`, `storage`, `uploads`, dll.) diblokir oleh `server/.htaccess`.

---

## 4. Kebutuhan Sistem

**Wajib**
- **PHP 8.0 atau lebih baru** (diuji di PHP 8.2.30) dengan ekstensi: `pdo_mysql`, `curl`, `fileinfo`, `mbstring`, `openssl`.
- **MySQL 5.7+ / 8.0** (diuji di MySQL 8.0.30) atau MariaDB yang kompatibel. MySQL CLI (`mysql`) diperlukan untuk menjalankan pengujian otomatis E2E.
- **Apache** dengan `mod_rewrite` aktif — paling mudah lewat **Laragon** (diuji) atau **XAMPP**.
- Browser modern (Chrome, Edge, Firefox). Diuji dengan Google Chrome.

**Opsional (untuk pengujian & dokumentasi)**
- **Node.js ≥ 20** (diuji di Node 24) untuk E2E Playwright-core dan Newman.
- Koneksi internet untuk memanggil Emsifa/Nominatim saat cache belum ada (tanpa internet, aplikasi tetap berjalan dengan `fallback`).

---

## 5. Instalasi & Konfigurasi `.env`

### 5.1 Salin proyek ke folder web

Salin seluruh folder proyek ke `DocumentRoot` Apache dengan nama **`uts-loker-laelarustiani-23670004`**:

- Laragon: `C:\laragon\www\uts-loker-laelarustiani-23670004`
- XAMPP: `C:\xampp\htdocs\uts-loker-laelarustiani-23670004`

Nama folder tersebut dipakai pada contoh URL dan konfigurasi pengujian. Bila Anda memakai nama lain, sesuaikan URL (dan variabel `baseUrl` Postman / `JC_BASE` E2E).

### 5.2 Buat file `.env`

Salin `.env.example` menjadi `.env`, lalu isi minimal `DB_*` dan `JWT_SECRET`:

```powershell
Copy-Item .env.example .env
php -r "echo bin2hex(random_bytes(32));"   # contoh membuat JWT_SECRET acak 64 karakter
```

| Variabel | Contoh / Default | Keterangan |
| --- | --- | --- |
| `APP_NAME` | `HireHub` | Nama aplikasi |
| `APP_ENV` | `local` | Lingkungan |
| `APP_TIMEZONE` | `Asia/Jakarta` | Zona waktu PHP |
| `DB_HOST` | `127.0.0.1` | Host MySQL |
| `DB_PORT` | `3306` | Port MySQL |
| `DB_NAME` | `lowongan_db` | Nama database |
| `DB_USER` | `root` | Pengguna MySQL |
| `DB_PASS` | *(kosong)* | Password MySQL (Laragon default kosong) |
| `JWT_SECRET` | *(wajib diisi, acak panjang)* | Kunci tanda tangan JWT. **Jangan bagikan nilai asli.** Bila kosong, API menjawab 500. |
| `JWT_EXPIRE` | `3600` | Masa berlaku token (detik), dibatasi server 60–3600 |
| `RATE_LIMIT_LOGIN` | `5` | Maks percobaan login **gagal** per username+IP per menit |
| `RATE_LIMIT_GENERAL` | `120` | Maks seluruh request API per IP per menit |
| `CORS_ORIGIN` | `*` | Origin yang diizinkan |
| `UPLOAD_MAX_SIZE` | `2097152` | Ukuran maksimal CV (byte), 2 MB |
| `EMSIFA_BASE_URL` | `https://www.emsifa.com/api-wilayah-indonesia/api` | Base URL Emsifa |
| `NOMINATIM_BASE_URL` | `https://nominatim.openstreetmap.org` | Base URL Nominatim |
| `NOMINATIM_USER_AGENT` | `HireHub-TA-23670004/1.0 (emailanda@example.com)` | **Wajib** diisi User-Agent yang menyertakan kontak; kebijakan Nominatim |
| `HTTP_TIMEOUT` | `5` | Timeout panggilan keluar (detik), dibatasi 1–5 |
| `CACHE_TTL_WILAYAH` | `86400` | TTL cache wilayah (detik) |
| `CACHE_TTL_GEOCODE` | `2592000` | TTL cache geocode (detik) |

> `.env` berisi rahasia sehingga tidak boleh di-commit (sudah ada di `.gitignore`) dan otomatis ditolak Apache.

---

## 6. Database

Database `lowongan_db` berisi 5 tabel:

| Tabel | Isi |
| --- | --- |
| `users` | Akun: `id`, `username` (unik), `nama`, `email`, `password` (hash Bcrypt), `role` (`admin`/`perekrut`/`pelamar`), `created_at` |
| `lowongan` | Lowongan: `id`, `kode_lowongan` (unik), `posisi`, `perusahaan`, `lokasi`, `tipe`, `user_id` (pemilik; `NULL` untuk data warisan UTS), `deskripsi`, `persyaratan`, `alamat`, `provinsi_id`, `provinsi_nama`, `kota_id`, `kota_nama`, `latitude`, `longitude`, `created_at`, `updated_at` |
| `lamaran` | Lamaran: `id`, `lowongan_id`, `user_id`, `cv`, `status` (`Menunggu`/`Diproses`/`Diterima`/`Ditolak`), `created_at`, `updated_at`; unik per (`lowongan_id`, `user_id`); `ON DELETE CASCADE` ke `lowongan` |
| `log_api` | Audit log request API: `waktu`, `method`, `path`, `status`, `ip`, `username`, `pesan`, `durasi_ms` |
| `log_eksternal` | Audit log panggilan API eksternal: `waktu`, `layanan`, `endpoint`, `status_http`, `durasi_ms`, `sukses`, `pesan` |

### 6.1 Instalasi database baru

Jika database belum ada (komputer baru), impor `database/database.sql`. File ini **idempoten** (tanpa `DROP TABLE`, memakai `CREATE TABLE IF NOT EXISTS` dan `INSERT IGNORE`) dan sudah berisi akun demo serta 8 lowongan contoh:

```powershell
# dari root proyek (cmd/PowerShell dengan mysql di PATH; sesuaikan path mysql.exe bila perlu)
Get-Content database\database.sql -Raw | & "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysql.exe" -uroot
# atau: mysql -u root -h 127.0.0.1 < database/database.sql
# atau via phpMyAdmin: tab Import -> pilih database/database.sql -> Go
```

### 6.2 Migrasi dari database UTS (mempertahankan data lama)

Jika Anda sudah memiliki database UTS `lowongan_db` dan ingin **mempertahankan seluruh datanya** (tidak ada `DROP`/`DELETE`/`TRUNCATE`), jalankan berurutan:

```powershell
Get-Content database\migrate_from_uts.sql -Raw | & "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysql.exe" -uroot lowongan_db
Get-Content database\migrate_tahap4.sql   -Raw | & "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysql.exe" -uroot lowongan_db
```

Kedua file aman dijalankan berulang (idempoten). **Backup database terlebih dahulu** sebelum migrasi.

### 6.3 Kondisi data baseline (kondisi bersih yang diharapkan)

| Data | Jumlah / Nilai |
| --- | --- |
| `users` | 5 akun (lihat [Akun Demo](#8-akun-demo)) |
| `lowongan` | 8 baris: id `1–5` dan `8` (`LOKER-001`…`LOKER-006`, `user_id NULL`, warisan UTS); id `9` `LOKER-007` Laravel Developer milik `perekrut` (id 3); id `10` `LOKER-008` Mobile Developer (Flutter) milik `perekrut2` (id 4) |
| `lamaran` | 0 baris |
| `server/uploads/cv/` | hanya `.htaccess` |
| `log_api`, `log_eksternal` | terisi riwayat pemakaian/pengujian (bukan data inti) |

Data uji dari pengujian otomatis dibersihkan kembali oleh masing-masing skrip (lihat bagian [Pengujian](#15-pengujian)).

---

## 7. Cara Menjalankan Aplikasi

### 7.1 Apache (Laragon — cara yang dipakai & diuji)

1. Jalankan Laragon → **Start All** (Apache + MySQL aktif).
2. Pastikan proyek berada di `C:\laragon\www\uts-loker-laelarustiani-23670004`.
3. Buka di browser:
   - **Aplikasi:** <http://localhost/uts-loker-laelarustiani-23670004/client/index.html>
   - **Dokumentasi API (Swagger UI):** <http://localhost/uts-loker-laelarustiani-23670004/docs/>
   - **Health check API:** <http://localhost/uts-loker-laelarustiani-23670004/server/>

### 7.2 XAMPP

Sama seperti Laragon, letakkan proyek di `C:\xampp\htdocs\uts-loker-laelarustiani-23670004`, aktifkan Apache + MySQL, lalu akses `http://localhost/uts-loker-laelarustiani-23670004/client/index.html` dan `.../docs/`. Pastikan `mod_rewrite` aktif dan `AllowOverride All` diizinkan untuk folder `htdocs` (default XAMPP sudah demikian).

### 7.3 Tanpa Apache (`php -S`, untuk pengembangan cepat)

`.htaccess` tidak dibaca oleh server bawaan PHP, jadi gunakan `server/router.php`:

```powershell
# Terminal 1 — API
cd server
php -S localhost:8000 router.php
```

Lalu buka:
- Frontend: <http://localhost:8000/client/index.html> (dari root proyek; PHP built-in menyajikan file statis relatif terhadap folder kerja) — atau lebih mudah gunakan Apache untuk frontend.
- API: `http://localhost:8000/`
- Swagger UI di `/docs/` juga membutuhkan Apache (karena `.htaccess`); untuk `php -S` buka `docs/index.html` lewat server statis dan arahkan `servers` ke `http://localhost:8000`.

> Mode `php -S` hanya untuk kemudahan pengembangan. Konfigurasi resmi dan seluruh pengujian pada proyek ini dijalankan melalui **Apache Laragon**.

---

## 8. Akun Demo

Semua akun menggunakan password yang di-hash Bcrypt di database.

| Role | Username | Password | ID | Nama | Keterangan |
| --- | --- | --- | --- | --- | --- |
| admin | `admin` | `admin123` | 1 | admin | Kelola pengguna & role, semua lowongan, semua lamaran, log API & log eksternal |
| pelamar | `laela` | `laela123` | 2 | laela | Akun pelamar asli UTS |
| perekrut | `perekrut` | `perekrut123` | 3 | Tim Rekrutmen Nusantara | Pemilik lowongan id 9 (`LOKER-007`) |
| perekrut | `perekrut2` | `perekrut123` | 4 | Tim Rekrutmen Sentosa | Pemilik lowongan id 10 (`LOKER-008`) |
| pelamar | `pelamar` | `pelamar123` | 5 | Budi Pelamar | Akun pelamar demo |

Akun `laela` dan `pelamar` sama-sama ber-role **pelamar**; dua akun pelamar ini berguna untuk menguji bahwa pelamar tidak dapat melihat/mengunduh lamaran milik pelamar lain (403).

Akun baru hasil registrasi dari halaman aplikasi selalu ber-role **pelamar**.

---

## 9. Pembagian Role & Hak Akses

| Kemampuan | admin | perekrut | pelamar |
| --- | :---: | :---: | :---: |
| Health check, registrasi, login | ✅ publik | ✅ publik | ✅ publik |
| `/wilayah/*` (provinsi, kabupaten, kecamatan, kelurahan, cari, reverse) | ✅ publik | ✅ publik | ✅ publik |
| Lihat profil sendiri (`/auth/me`) | ✅ | ✅ | ✅ |
| Lihat daftar & detail lowongan | ✅ | ✅ | ✅ |
| Filter `milik_saya=1` pada daftar lowongan | ✅ (semua dianggap milik sendiri) | ✅ (hanya miliknya) | ❌ 403 |
| Tambah lowongan | ✅ | ✅ | ❌ 403 |
| Ubah / hapus lowongan | ✅ semua | ✅ hanya miliknya (`user_id` = dirinya) | ❌ 403 |
| Kirim lamaran + unggah CV | ❌ 403 | ❌ 403 | ✅ (selalu atas namanya sendiri) |
| Lihat daftar & detail lamaran | ✅ semua | ✅ hanya untuk lowongan miliknya | ✅ hanya miliknya |
| Unduh CV lamaran | ✅ semua | ✅ hanya lowongan miliknya | ✅ hanya lamaran sendiri |
| Ubah status lamaran | ✅ semua | ✅ hanya lowongan miliknya | ❌ 403 |
| Hapus lamaran | ✅ semua | ❌ 403 | ✅ hanya miliknya & status `Menunggu` (tarik lamaran) |
| Daftar pengguna & ubah role | ✅ | ❌ 403 | ❌ 403 |
| Log API (`/logs`, `/logs/eksternal`, `/log`) | ✅ | ❌ 403 | ❌ 403 |

Catatan kepemilikan:
- Lowongan warisan UTS (`user_id NULL`, id 1–5 dan 8) **hanya admin** yang dapat mengubah/menghapus. Perekrut yang mencoba mendapat 403 `Akses ditolak: lowongan ini bukan milik Anda`.
- Admin tidak dapat mengubah role akunnya sendiri (422 `Role akun sendiri tidak dapat diubah`) untuk mencegah terkunci dari sistem.
- Perubahan role oleh admin berlaku pada data pengguna; token JWT yang sudah diterbitkan tetap membawa role lama sampai masa berlakunya habis atau pengguna login ulang. Frontend selalu memverifikasi ulang profil via `GET /auth/me` saat memuat sesi.

---

## 10. Daftar Endpoint API

Base URL (Laragon): `http://localhost/uts-loker-laelarustiani-23670004/server`

Legenda akses: **Publik** = tanpa token; **Login** = semua role yang sudah login; **Admin** / **Perekrut** / **Pelamar** = role tersebut (plus admin untuk fitur pengelolaan sesuai kolom hak akses).

### Publik & Autentikasi

| Method | Path | Akses | Keterangan | Sukses |
| --- | --- | --- | --- | --- |
| GET | `/` | Publik | Health check (`aplikasi: HireHub`) | 200 |
| POST | `/auth/register` | Publik | Registrasi akun pelamar baru (`nama`, `username`, `email`, `password`) | 201 |
| POST | `/auth/login` | Publik | Login → token JWT (`username`, `password`) | 200 |
| POST | `/login` | Publik (alias UTS) | Sama dengan `/auth/login` | 200 |
| GET | `/auth/me` | Login | Profil pengguna saat ini + `token_habis_pada` | 200 |
| GET | `/me` | Login (alias UTS) | Sama dengan `/auth/me` | 200 |
| GET | `/publik/statistik` | Publik | Statistik nyata landing page: `total_lowongan`, `total_perusahaan`, `total_perekrut`, `total_pelamar`, `total_lamaran` | 200 |
| GET | `/publik/lowongan` | Publik | Daftar lowongan landing/cari publik; query `q`, `lokasi`, `tipe`, `provinsi_id`, `sort`, `order`, `page`, `per_page` (maks 50); tanpa kolom kepemilikan | 200 |
| GET | `/publik/lowongan/{id}` | Publik | Detail satu lowongan untuk halaman publik; tanpa kolom kepemilikan | 200 |

### Pengguna (khusus admin)

| Method | Path | Akses | Keterangan | Sukses |
| --- | --- | --- | --- | --- |
| GET | `/users` | Admin | Daftar pengguna + `meta` + `ringkasan {admin, perekrut, pelamar}`; query `role`, `q`, `page`, `per_page` | 200 |
| PATCH | `/users/{id}` | Admin | Ubah role pengguna (`{ "role": "admin"\|"perekrut"\|"pelamar" }`) | 200 |

### Lowongan

| Method | Path | Akses | Keterangan | Sukses |
| --- | --- | --- | --- | --- |
| GET | `/lowongan` | Login | Daftar lowongan; query `q`, `lokasi`, `tipe`, `provinsi_id`, `milik_saya=1`, `sort` (`id`, `kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`, `created_at`), `order` (`asc`/`desc`), `page`, `per_page` (maks 100) | 200 |
| POST | `/lowongan` | Admin, Perekrut | Tambah lowongan; wajib `kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`; opsional `deskripsi`, `persyaratan`, `alamat`, `provinsi_id`, `provinsi_nama`, `kota_id`, `kota_nama`, `latitude`, `longitude` (berpasangan) | 201 |
| GET | `/lowongan/{id}` | Login | Detail lowongan + `pemilik_username`, `pemilik_nama`, `jumlah_lamaran`, `sudah_melamar` | 200 |
| PUT | `/lowongan/{id}` | Admin, Perekrut pemilik | Ubah lowongan (replace penuh) | 200 |
| DELETE | `/lowongan/{id}` | Admin, Perekrut pemilik | Hapus lowongan (lamaran & file CV ikut terhapus) | 200 |

Field lowongan pada respons: `id`, `kode_lowongan`, `posisi`, `perusahaan`, `lokasi`, `tipe`, `user_id`, `deskripsi`, `persyaratan`, `alamat`, `provinsi_id`, `provinsi_nama`, `kota_id`, `kota_nama`, `latitude`, `longitude`, `created_at`, `updated_at`, `pemilik_username`, `pemilik_nama`, `jumlah_lamaran` (+ `sudah_melamar` pada detail).

### Lamaran

| Method | Path | Akses | Keterangan | Sukses |
| --- | --- | --- | --- | --- |
| GET | `/lamaran` | Login | Daftar lamaran sesuai scope role; query `status` (tidak peka huruf besar/kecil), `lowongan_id`, `page`, `per_page` | 200 |
| POST | `/lamaran` | Pelamar | Kirim lamaran `multipart/form-data`: `lowongan_id` + file `cv` (PDF/DOC/DOCX, maks 2 MB, isi diperiksa `finfo`) | 201 |
| GET | `/lamaran/{id}` | Admin, Perekrut pemilik lowongan, Pelamar pemilik | Detail lamaran + data lowongan & pelamar | 200 |
| PATCH | `/lamaran/{id}` | Admin, Perekrut pemilik lowongan | Ubah status: `Menunggu`, `Diproses`, `Diterima`, `Ditolak` | 200 |
| DELETE | `/lamaran/{id}` | Admin; Pelamar pemilik saat `Menunggu` | Hapus / tarik lamaran (file CV ikut dihapus). Perekrut selalu 403. | 200 |
| GET | `/lamaran/{id}/cv` | Admin, Perekrut pemilik lowongan, Pelamar pemilik | Unduh file CV asli (`Content-Type` sesuai ekstensi, `Content-Disposition: inline; filename="CV_Lamaran_{id}.{ext}"`, `X-Content-Type-Options: nosniff`) | 200 (biner) |

### Log (khusus admin)

| Method | Path | Akses | Keterangan | Sukses |
| --- | --- | --- | --- | --- |
| GET | `/logs` | Admin | Audit log request API; query `status` (100–599), `username`, `method` (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`), `dari`/`sampai` (`YYYY-MM-DD`), `page`, `per_page` (default 20, maks 100) | 200 |
| GET | `/logs/eksternal` | Admin | Log panggilan Emsifa/Nominatim + `ringkasan {total, berhasil, gagal, emsifa, nominatim, rata_durasi_ms}`; query `layanan` (`emsifa`/`nominatim`), `sukses` (`1`/`0`), `page`, `per_page` | 200 |
| GET | `/log` | Admin (alias UTS) | 20 catatan log API terakhir | 200 |

### Wilayah & Geocode (proxy publik, tanpa token)

| Method | Path | Keterangan | Sukses |
| --- | --- | --- | --- |
| GET | `/wilayah/provinsi` | Daftar 34 provinsi | 200 |
| GET | `/wilayah/kabupaten/{provinsi_id}` | Kabupaten/kota dalam provinsi | 200 |
| GET | `/wilayah/kecamatan/{kabupaten_id}` | Kecamatan dalam kabupaten/kota | 200 |
| GET | `/wilayah/kelurahan/{kecamatan_id}` | Kelurahan/desa dalam kecamatan | 200 |
| GET | `/wilayah/cari?q=...&limit=5` | Pencarian tempat/alamat → koordinat (`q` 2–120 karakter, `limit` 1–10) | 200 |
| GET | `/wilayah/reverse?lat=...&lon=...` | Koordinat → alamat (`lat` −90..90, `lon` −180..180) | 200 |

Total: **31 operasi** pada 6 tag (`Publik`, `Autentikasi`, `Pengguna`, `Lowongan`, `Lamaran`, `Log`). Kontrak lengkap (skema, contoh, semua kode error) ada di [`docs/openapi.yaml`](docs/openapi.yaml).

---

## 11. Format Respons & Kode Status

Respons sukses selalu memuat `status: "sukses"` dan `pesan`:

```json
{ "status": "sukses", "pesan": "Daftar lowongan kerja", "data": [ ... ], "meta": { "page": 1, "per_page": 10, "total": 8, "total_halaman": 1 } }
```

Respons error selalu berbentuk `{ "status": "error", "pesan": "..." }` (tanpa membocorkan detail internal):

| Kode | Makna | Contoh `pesan` |
| --- | --- | --- |
| 400 | Format JSON tidak valid / ID di URL bukan angka | `ID harus berupa angka`, `Format JSON tidak valid` |
| 401 | Token tidak ada / tidak valid / kedaluwarsa, atau kredensial salah | `Token tidak ada, tidak valid, atau sudah kedaluwarsa`, `Username atau password salah` |
| 403 | Role atau kepemilikan tidak mengizinkan | `Akses ditolak: fitur ini hanya untuk role admin` |
| 404 | Data / alamat / file tidak ditemukan | `Lowongan kerja tidak ditemukan`, `Alamat tidak ditemukan` |
| 405 | Method tidak diizinkan untuk endpoint | `Method tidak diizinkan untuk endpoint ini` |
| 409 | Konflik data | `Username sudah digunakan`, `Kode lowongan sudah terdaftar`, `Anda sudah pernah melamar lowongan ini` |
| 422 | Validasi input gagal | `Field posisi wajib diisi`, `Format CV harus PDF, DOC, atau DOCX` |
| 429 | Melebihi rate limit | `Terlalu banyak request. Coba lagi 1 menit lagi` (global) / `Terlalu banyak percobaan login...` + header `Retry-After: 60` |
| 500 | Kesalahan server (mis. `JWT_SECRET` kosong) | `JWT_SECRET belum diatur di file .env` |

**Rate limit**
- Global: `RATE_LIMIT_GENERAL` (120) request/menit per IP dihitung dari tabel `log_api`. Request ke-121 dalam 60 detik terakhir dibalas 429.
- Login: maksimal `RATE_LIMIT_LOGIN` (5) percobaan **gagal** per username + IP dalam 60 detik; percobaan berikutnya 429 + `Retry-After: 60`. Akun yang sah tetap bisa login dari IP yang sama karena kuncinya username+IP.
- Saat menjalankan pengujian otomatis berurutan, tunggu ±60 detik atau pakai jeda yang disediakan skrip.

---

## 12. Integrasi API Eksternal

Frontend **hanya** memanggil endpoint proxy milik sendiri di bawah `/wilayah/*`; tidak ada request langsung dari browser ke `emsifa.com` atau `nominatim.openstreetmap.org` (diverifikasi di pengujian E2E).

| Layanan | Dipakai untuk | Endpoint eksternal | Cache | Fallback bila gagal |
| --- | --- | --- | --- | --- |
| **Emsifa** — API Wilayah Indonesia | Provinsi, kabupaten/kota, kecamatan, kelurahan | `GET {EMSIFA_BASE_URL}/provinsi.json`, `.../regencies/{id}.json`, `.../districts/{id}.json`, `.../villages/{id}.json` | `server/storage/cache/wilayah_*.json`, TTL `CACHE_TTL_WILAYAH` (default 24 jam) | 1) cache lama (`sumber: cache_lama`); 2) data cadangan statis (`sumber: fallback`): 34 provinsi + kabupaten/kota terbatas untuk beberapa provinsi (31, 32, 33, 34, 35) |
| **Nominatim** — OpenStreetMap | Pencarian lokasi (`/wilayah/cari`) & reverse geocode (`/wilayah/reverse`) | `GET {NOMINATIM_BASE_URL}/search?format=jsonv2&addressdetails=1&countrycodes=id&q=...&limit=...`, `GET /reverse?format=jsonv2&addressdetails=1&lat=...&lon=...` | `server/storage/cache/geocode_*.json`, TTL `CACHE_TTL_GEOCODE` (default 30 hari) | 1) cache lama; 2) `data: []` (cari) / `data: null` (reverse) dengan `sumber: fallback` |

Ketentuan yang diterapkan server (`server/services/http_client.php`, `wilayah_service.php`, `geocode_service.php`):
- **User-Agent** `NOMINATIM_USER_AGENT` selalu dikirim (kebijakan Nominatim mewajibkan identitas aplikasi + kontak).
- **Throttle**: jeda minimal **1,1 detik** antar panggilan keluar ke Nominatim (maksimal 1 request/detik).
- **Timeout**: maksimal **5 detik** per panggilan (`HTTP_TIMEOUT`, dibatasi 1–5).
- **Cache**: cache HIT tidak memanggil API dan tidak dicatat di `log_eksternal`; kegagalan dicatat (`sukses = 0`).
- Setiap respons `/wilayah/*` untuk input valid berstatus **HTTP 200** dengan field `sumber`: `jaringan`, `cache`, `cache_lama`, atau `fallback`; bila memakai `cache_lama`/`fallback` disertakan `peringatan`. Input tidak valid (mis. ID bukan angka, `q` terlalu pendek, `lat` di luar rentang) dibalas **422**.
- Pada formulir lowongan, hasil pencarian alamat yang gagal tidak memblokir: koordinat dan alamat tetap dapat diisi manual, dan seluruh dropdown wilayah tetap dapat dipakai berkat fallback.

---

## 13. Dokumentasi API (Swagger UI & OpenAPI)

- **Swagger UI:** <http://localhost/uts-loker-laelarustiani-23670004/docs/> (tanpa garis miring di akhir akan diarahkan 301 ke `/docs/`).
- **Spesifikasi:** [`docs/openapi.yaml`](docs/openapi.yaml) (OpenAPI 3.0.3, 31 operasi, seluruh skema & contoh respons/error).
- Aset Swagger UI (JS, CSS, favicon) di-vendor di `docs/swagger/` sehingga halaman berjalan **tanpa CDN / tanpa request ke internet**.
- Server pada spesifikasi memakai URL relatif `../server` (sehingga tetap benar bila folder proyek diganti nama) serta contoh absolut `http://localhost/uts-loker-laelarustiani-23670004/server`.

**Mencoba endpoint lewat Swagger UI:**
1. Buka `/docs/`, pilih `POST /auth/login` → **Try it out** → isi `{"username":"admin","password":"admin123"}` → **Execute** → salin nilai `token` dari respons.
2. Klik tombol **Authorize** di kanan atas, tempel token (tanpa kata `Bearer`), klik **Authorize** lalu **Close**.
3. Pilih endpoint terproteksi (mis. `GET /auth/me` atau `GET /lowongan`) → **Try it out** → **Execute**.
4. Otorisasi disimpan di browser (`persistAuthorization: true`) sampai tab ditutup.

Validasi spesifikasi (opsional, butuh Node):

```bash
npx --yes @apidevtools/swagger-cli validate docs/openapi.yaml
```

---

## 14. Koleksi Postman & Newman

Berkas: [`postman/collection.json`](postman/collection.json) (Postman Collection v2.1.0), dengan berkas contoh di `postman/files/`.

- **7 folder, 92 request, 446 assertion** — setiap request memiliki skrip pengujian (`pm.test` / `pm.expect`).
- Variabel koleksi: `baseUrl` (default `http://localhost/uts-loker-laelarustiani-23670004/server`), `token`, `tokenPerekrut`, `tokenPelamar`, `tokenLain`, `tokenPerekrut2`, `adminId`, `perekrutId`, `perekrut2Id`, `pelamarId`, `regUser`, `regEmail`, `regId`, `lowonganKode`, `lowonganId`, `lamaranId`, `lamaranId2`, `hariIni`, `kecamatanId`, `geoLat`, `geoLon`.
- **Otomatisasi token:** request **Login admin** menyimpan `token` secara otomatis (`pm.collectionVariables.set`); login `perekrut`, `perekrut2`, `pelamar`, `laela` menyimpan `tokenPerekrut`, `tokenPerekrut2`, `tokenPelamar`, `tokenLain`. Request tambah lowongan & kirim lamaran menyimpan `lowonganId` / `lamaranId` untuk request selanjutnya.
- File CV pada request multipart dirujuk relatif terhadap **root proyek** (`postman/files/cv_contoh.pdf`, `cv_salah.txt`, `cv_palsu.pdf`), sehingga koleksi dijalankan dari root proyek.

| Folder | Isi | Request |
| --- | --- | ---: |
| 01 — Publik & Autentikasi | Health check, statistik publik, daftar & detail lowongan publik (tanpa token, tanpa kolom kepemilikan), registrasi sukses/duplikat/password lemah, login 5 akun + password salah, profil (`/auth/me`) 200/401/401 | 16 |
| 02 — Pengguna (Admin) | Daftar + filter + ringkasan, RBAC pelamar 403, ubah role bolak-balik, role tidak valid 422, role sendiri 422, perekrut 403 | 8 |
| 03 — Lowongan Kerja | Daftar/paginasi, cari & urutkan, `milik_saya`, 403/422, detail 200/404/400, tambah 201 (simpan `lowonganId`), 403/409/422, ubah 200, bukan milik 403, pelamar 403, detail hasil tambah | 17 |
| 04 — Lamaran, CV & Status | Kirim + CV 201 (simpan `lamaranId`), ganda 409, tanpa CV 422, `.txt` 422, PDF palsu 422, perekrut 403, daftar pelamar/perekrut/filter/422, detail 200, pelamar lain 403, unduh CV 200 (cek `%PDF-`), CV pelamar lain 403, ubah status `Diproses` 200, status invalid 422, pelamar 403, perekrut lain 403, admin `Diterima` 200, tarik saat diproses 403, perekrut hapus 403, admin hapus 200, 404, lamaran kedua ke lowongan 9 lalu ditarik sendiri 200, 404 | 26 |
| 05 — Log API & Log Eksternal | `/logs` + paginasi, filter method/status, filter username & tanggal, 422 method/tanggal, perekrut 403, `/logs/eksternal` + ringkasan, filter layanan & sukses, 422, pelamar 403, alias `/log` | 11 |
| 06 — Wilayah & Geocode | provinsi, kabupaten/33, kecamatan/3374, kelurahan (ID dari respons), ID bukan angka 422, cari (simpan `geoLat`/`geoLon`), `q` pendek 422, `limit` 99 422, reverse 200, reverse tanpa parameter 422, `lat` 999 422 | 11 |
| 07 — Pembersihan Data Uji | Hapus lowongan uji oleh pelamar 403, oleh perekrut 200, lalu 404 | 3 |

**Cara menjalankan:**
1. **Postman:** Import `postman/collection.json` → pastikan variabel `baseUrl` benar → buka Collection Runner → jalankan seluruh folder berurutan 01 → 07.
2. **Newman (CLI):** dari **root proyek** (butuh Node):

```bash
npx --yes newman run postman/collection.json --reporters cli
```

**Catatan penting setelah menjalankan:**
- Koleksi membuat 1 lowongan uji (dihapus lagi di folder 07), 2 lamaran (keduanya dihapus, file CV ikut terhapus), dan 1 akun uji `uji<angka>` (API tidak menyediakan hapus pengguna). Bersihkan akun uji lewat SQL:

```sql
DELETE FROM users WHERE username LIKE 'uji%';
```

- Koleksi mengirim 92 request; jalankan terpisah dari pengujian lain karena batas global 120 request/menit per IP.
- Hasil run terakhir: **92 request, 446 assertion, 0 gagal** (± 12 detik).

---

## 15. Pengujian

Seluruh pengujian di bawah ini menggunakan aplikasi yang **benar-benar berjalan** (Apache + MySQL). Hasil yang tercatat adalah hasil nyata dari run terakhir.

### 15.1 Ringkasan hasil

| Pengujian | Berkas | Hasil |
| --- | --- | --- |
| Backend (HTTP nyata) | `tests/uji_backend.php` | **147 / 147 LULUS** (146 request) |
| Integrasi API eksternal (jaringan, cache, fallback, timeout, log) | `tests/uji_eksternal.php` + `tests/server_lambat.php` | **62 / 62 LULUS** (54 request) |
| Postman/Newman | `postman/collection.json` | **92 request, 446 assertion, 0 gagal** |
| E2E Playwright — Landing page publik | `tests/e2e/e2e-landing.mjs` | **93 / 93 PASS** |
| E2E Playwright #1 — Auth + Admin | `tests/e2e/e2e-1.mjs` | **67 / 67 PASS** |
| E2E Playwright #2 — Perekrut + Pelamar | `tests/e2e/e2e-2.mjs` | **57 / 57 PASS** |
| E2E Playwright #3 — Proses lamaran + CRUD admin | `tests/e2e/e2e-3.mjs` | **57 / 57 PASS** |
| E2E Playwright #4 — Responsif (375/768/1366 px) | `tests/e2e/e2e-4.mjs` | **52 / 52 PASS** |
| Swagger UI `/docs/` | `tests/e2e/docs-test.mjs` | **13 / 13 PASS** |

Total: **209 pengujian PHP + 339 pemeriksaan E2E browser + 446 assertion Newman** (dalam 92 request), semuanya lulus.

### 15.2 Backend — `tests/uji_backend.php`

Menguji: health check, endpoint publik landing page (`/publik/statistik`, `/publik/lowongan`, `/publik/lowongan/{id}` tanpa token, tanpa kolom kepemilikan), autentikasi (register/login/me, JWT palsu/kedaluwarsa, header Authorization), otorisasi RBAC & kepemilikan (403), CRUD lowongan, lamaran + validasi + unduh CV, manajemen pengguna & role, log API & privasi, rate limit login (401×5 → 429 + `Retry-After: 60`), pembersihan data uji. Skrip otomatis menunggu 62 detik bila terkena rate limit global dan membersihkan data ujinya sendiri.

```powershell
php tests/uji_backend.php http://localhost/uts-loker-laelarustiani-23670004/server
```

### 15.3 Integrasi API eksternal — `tests/uji_eksternal.php`

Menguji: pengambilan data wilayah & geocode dari jaringan, cache HIT (tidak memanggil API lagi), cache lama saat API gagal, fallback saat API mati/timeout, timeout maksimal 5 detik (memakai `tests/server_lambat.php` yang tidur 10 detik), pencatatan `log_eksternal` + filter + ringkasan, serta pemulihan konfigurasi.

Skrip **sementara** mengubah `EMSIFA_BASE_URL` dan `NOMINATIM_BASE_URL` di file `.env` yang ditunjuk lalu **selalu mengembalikannya** (shutdown handler). Jalankan server lambat terlebih dahulu:

```powershell
# Terminal 1 — dari root proyek: server tiruan lambat di port 8013
php -S 127.0.0.1:8013 tests\server_lambat.php

# Terminal 2 — dari root proyek (butuh koneksi internet untuk Emsifa/Nominatim)
php tests/uji_eksternal.php http://localhost/uts-loker-laelarustiani-23670004/server C:\laragon\www\uts-loker-laelarustiani-23670004\.env
```

Hentikan server lambat (Ctrl+C) setelah selesai. Setelah run, cache di `server/storage/cache/` terisi ulang dan `.env` kembali seperti semula.

### 15.4 Pengujian End-to-End (Playwright)

Ada di `tests/e2e/` — lihat panduan lengkap di [`tests/e2e/README.md`](tests/e2e/README.md). Ringkasnya:

```powershell
cd tests\e2e
npm install
node e2e-landing.mjs # Landing page publik HireHub (tanpa login)
node e2e-1.mjs      # Auth + Admin
node e2e-2.mjs      # Perekrut + Pelamar (menulis state.json)
node e2e-3.mjs      # Proses lamaran + CRUD admin (membaca state.json)
node e2e-4.mjs      # Responsif + tangkapan layar ke shots/
node docs-test.mjs  # Swagger UI /docs
```

Prasyarat: database pada kondisi baseline, Chrome terpasang, MySQL CLI tersedia, serta kuota rate limit cukup (skrip menunggu otomatis bila perlu). Lokasi Chrome/MySQL/URL/folder web dapat diubah lewat environment variable (`JC_CHROME`, `JC_MYSQL`, `JC_BASE`, `JC_WWW`, `JC_DB`).

Cakupan E2E antara lain: landing page publik HireHub tanpa login (hero, statistik nyata, lowongan terbaru, pencarian, detail, CTA), token hanya di `sessionStorage` (bukan `localStorage`), semua request API terproteksi membawa `Authorization: Bearer <token>` (endpoint publik `/publik/*`, login, dan register memang tanpa token), tidak ada panggilan langsung ke Emsifa/Nominatim, redirect & proteksi rute per role, sesi kedaluwarsa, validasi form di klien dan server, dropdown wilayah bertingkat, peta & reverse geocode, unggah/unduh/tarik lamaran, perubahan status oleh perekrut/admin, CRUD admin termasuk lowongan warisan UTS, tampilan responsif tanpa overflow horizontal, serta Swagger UI memuat 31 operasi dan berhasil mengeksekusi `POST /auth/login` (HTTP 200 + token JWT).

### 15.5 Kondisi database setelah pengujian

Semua pengujian membersihkan data ujinya. Kondisi akhir yang diverifikasi: `users` = 5 akun asli dengan role semula, `lowongan` = 8 baris (id 1–5, 8, 9, 10; isi lowongan 9 & 10 tidak berubah), `lamaran` = 0, `server/uploads/cv/` hanya `.htaccess`. `log_api` dan `log_eksternal` bertambah sebagai riwayat audit (wajar).

---

## 16. Keamanan

- **Password** disimpan sebagai hash Bcrypt (`password_hash`) dan tidak pernah dikembalikan API. Kolom password tidak muncul di log.
- **JWT HS256** ditandatangani `JWT_SECRET`; klaim `exp` dibatasi maksimal 1 jam; token tidak valid/kedaluwarsa → 401.
- **Frontend** menyimpan token di `sessionStorage` (hilang saat tab ditutup), tidak di `localStorage`/cookie; keluar (logout) menghapus sesi.
- **Otorisasi berlapis**: cek role di rute/controller dan cek kepemilikan data (lowongan milik perekrut, lamaran milik pelamar / lowongan milik perekrut).
- **SQL Injection**: seluruh query memakai PDO prepared statement; parameter `sort`/`order` memakai whitelist.
- **XSS**: seluruh nilai dinamis di frontend dirender melalui helper escaping `esc()` (`client/js/main.js`), tidak menyisipkan HTML mentah dari input.
- **Upload CV**: ekstensi di-whitelist (pdf/doc/docx), ukuran dibatasi (`UPLOAD_MAX_SIZE`), file kosong ditolak, isi file diperiksa dengan `finfo` agar ekstensi tidak dipalsukan, disimpan dengan nama acak di folder yang diblokir Apache (`server/uploads`), dan hanya dapat diunduh lewat endpoint ber-JWT yang memeriksa hak akses; unduhan menyertakan `X-Content-Type-Options: nosniff`.
- **Rate limiting**: global 120 req/menit/IP dan login gagal 5/menit per username+IP dengan `Retry-After: 60`.
- **Pesan error** seragam dan tidak membocorkan stack trace/detail SQL; detail kesalahan dicatat di log server.
- **Privasi log**: query string (mis. kata kunci pencarian) tidak disimpan di kolom `path`; pesan log tidak memuat token/password.
- **Proteksi berkas**: `.htaccess` root menolak dotfile (`.env`, `.gitignore`), folder `backup`, `database`, `tests`, dan berkas `.sql`/`.md`; `server/.htaccess` menolak akses langsung ke folder internal; `docs/.htaccess` menolak dotfile.
- **CORS** dapat dibatasi lewat `CORS_ORIGIN` (default `*` untuk kemudahan pengembangan lokal).
- **API eksternal** hanya dipanggil dari server dengan timeout, identitas User-Agent, jeda aman, dan cache sehingga kunci/kuota bersama tidak terekspos ke browser.

---

## 17. Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| Respons 500 `JWT_SECRET belum diatur di file .env` | File `.env` belum ada atau `JWT_SECRET` kosong. Salin `.env.example` → `.env`, isi `JWT_SECRET`, pastikan `.env` berada di root proyek (dua tingkat di atas `server/config`). |
| `404 Alamat tidak ditemukan` untuk semua endpoint | `mod_rewrite` Apache tidak aktif, `AllowOverride All` tidak diizinkan, atau proyek tidak berada di bawah `DocumentRoot`. Pastikan `.htaccess` ikut tersalin (file tersembunyi) dan URL memakai `/server/`. |
| `403` saat membuka file langsung (mis. `/.env`, `/database/...`) | Itu disengaja oleh `.htaccess` (proteksi). Gunakan phpMyAdmin/CLI untuk mengimpor database. |
| `502`/`500` tanpa pesan JSON | Cek log Apache/PHP (`C:\laragon\logs\` atau `php_error.log`). Pastikan ekstensi `pdo_mysql`, `curl`, `fileinfo` aktif. |
| `Class "Pdo\Mysql" not found` atau `could not find driver` | Ekstensi `pdo_mysql` belum aktif di `php.ini`. Aktifkan lalu restart Apache. |
| Respons 429 saat menguji beruntun | Rate limit global 120 request/menit per IP. Tunggu ±60 detik atau jalankan suite satu per satu (skrip uji sudah menunggu otomatis). |
| `/wilayah/*` mengembalikan `sumber: fallback` terus-menerus | Tidak ada koneksi internet, `EMSIFA_BASE_URL`/`NOMINATIM_BASE_URL` salah, atau `NOMINATIM_USER_AGENT` diblokir. Aplikasi tetap berfungsi dengan data cadangan. Periksa `GET /logs/eksternal` (admin) untuk detail kegagalan. |
| Data wilayah/geocode tidak berubah setelah API pulih | Hapus file terkait di `server/storage/cache/` (aman, akan diisi ulang) atau tunggu TTL habis. |
| Swagger UI kosong atau gagal memuat `openapi.yaml` | Pastikan seluruh isi `docs/` (termasuk `docs/swagger/` dan `docs/openapi.yaml`) tersalin dan dibuka lewat Apache di `/docs/` (bukan `file://`). |
| Upload CV ditolak padahal PDF valid | Pastikan ukuran ≤ 2 MB (`UPLOAD_MAX_SIZE`) dan isi file benar-benar PDF (diawali `%PDF-`). Server memeriksa MIME asli dengan `finfo`. |
| E2E gagal karena Chrome/MySQL tidak ditemukan | Set environment variable `JC_CHROME` / `JC_MYSQL` sesuai lokasi di komputer Anda (lihat `tests/e2e/README.md`). |
| E2E gagal karena data uji tersisa | Kembalikan baseline: `DELETE FROM lowongan WHERE kode_lowongan IN ('E2E-LKR-01','E2E-ADM-01'); DELETE FROM users WHERE username LIKE 'e2e\_%';` lalu jalankan ulang dari `e2e-1.mjs`. |
| `php -S` tidak menemukan rute / `/docs` tidak jalan | Untuk `php -S` jalankan dari folder `server` dengan `php -S localhost:8000 router.php`; Swagger UI membutuhkan Apache. |

---

## 18. Catatan Pengembangan

- Proyek dikembangkan bertahap: **Tahap 1–3** (auth JWT, role, CRUD lowongan & pengguna, log, rate limit), **Tahap 4** (integrasi wilayah & geocode, cache, fallback, log eksternal), **Tahap 5** (frontend SPA), **Tahap 6** (OpenAPI/Swagger UI, koleksi Postman, README), **Tahap 7** (pengujian menyeluruh & verifikasi akhir).
- Data asli UTS tidak diubah: 5 pengguna, 8 lowongan (`LOKER-001`…`LOKER-008`), 0 lamaran.
- Identitas proyek dipertahankan pada health check (`API Lowongan Kerja aktif - LAELA RUSTIANI (23670004)`), dokumentasi OpenAPI, dan berkas SQL.
"# hirehub" 
