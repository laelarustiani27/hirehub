# Pengujian End-to-End (E2E) HireHub

Folder ini berisi skrip pengujian **frontend HireHub di browser Chrome sungguhan**
menggunakan [Playwright-core](https://www.npmjs.com/package/playwright-core). Skrip
menjalankan aplikasi seperti pengguna nyata: mengisi form, klik tombol, mengunduh CV,
membaca notifikasi, memeriksa request jaringan (`Authorization: Bearer <token>`, tidak ada
panggilan langsung ke Emsifa/Nominatim, token tidak disimpan di `localStorage`), hingga
memeriksa tampilan responsif.

> Pengujian ini **tidak** memakai server tiruan (mock). Semua request dikirim ke aplikasi
> yang benar-benar berjalan di Apache Laragon/XAMPP dengan database MySQL `lowongan_db`.

## Prasyarat

1. Aplikasi sudah berjalan (Apache + MySQL aktif) dan dapat dibuka di
   `http://localhost/uts-loker-laelarustiani-23670004/client/index.html`.
2. Database berada pada **kondisi baseline UTS**:
   - 5 pengguna: `admin` (admin), `laela` (pelamar), `perekrut` (perekrut, id 3),
     `perekrut2` (perekrut, id 4), `pelamar` (pelamar, id 5).
   - 8 lowongan: id 1–5 dan 8 warisan UTS (tanpa pemilik), id 9 milik `perekrut`, id 10 milik `perekrut2`.
   - 0 lamaran dan folder `server/uploads/cv/` hanya berisi `.htaccess`.
3. Google Chrome terpasang, Node.js ≥ 20, dan MySQL CLI tersedia.
4. Kuota rate limit cukup. Batas global adalah 120 request/menit per IP; setiap skrip
   memanggil `siapkanKuota()` yang menunggu otomatis bila kuota 60 detik terakhir sudah
   hampir penuh. Jalankan skrip **satu per satu** (tidak paralel).

## Instalasi

```bash
cd tests/e2e
npm install
```

## Menjalankan

Dari folder `tests/e2e`:

```bash
node e2e-landing.mjs # Landing page publik HireHub (tanpa login): hero, statistik nyata, lowongan terbaru, pencarian, detail, navigasi, responsif
node e2e-1.mjs      # Auth (login, register, logout, token kedaluwarsa, sessionStorage) + Admin (pengguna, log API, log eksternal)
node e2e-2.mjs      # Perekrut (dashboard, buat/edit lowongan, peta & wilayah) + Pelamar (cari lowongan, lamar, unggah CV, unduh CV, tarik lamaran)
node e2e-3.mjs      # Lanjutan state e2e-2: perekrut memproses lamaran, pelamar memantau status, admin mengelola lamaran & CRUD lowongan
node e2e-4.mjs      # Responsif (mobile 375px, tablet 768px, desktop 1366px) + tangkapan layar
node docs-test.mjs  # Swagger UI /docs: render OpenAPI, Try it out login, aset lokal tanpa request eksternal
```

atau sekaligus: `npm test`.

Urutan wajib: **e2e-landing → e2e-1 → e2e-2 → e2e-3 → e2e-4 → docs-test**. `e2e-2.mjs` menulis
`state.json` (ID lowongan & lamaran uji) yang dibaca oleh `e2e-3.mjs`.

## Konfigurasi lewat environment variable

Semua nilai default sesuai lingkungan Laragon Windows di komputer pengembang. Ubah bila
lokasi folder/MySQL/Chrome Anda berbeda:

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `JC_BASE` | `http://localhost/uts-loker-laelarustiani-23670004` | URL dasar aplikasi |
| `JC_WWW` | `C:/laragon/www/uts-loker-laelarustiani-23670004` | Folder web yang disajikan Apache (untuk memeriksa file CV terunggah) |
| `JC_CHROME` | `C:/Program Files/Google/Chrome/Application/chrome.exe` | Lokasi executable Chrome |
| `JC_MYSQL` | `C:/laragon/bin/mysql/mysql-8.0.30-winx64/bin/mysql.exe` | Lokasi MySQL CLI (untuk cek kuota & pembersihan data uji) |
| `JC_DB` | `lowongan_db` | Nama database |

Contoh (PowerShell):

```powershell
$env:JC_CHROME = 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
node e2e-1.mjs
```

## Data uji & pembersihan

- `e2e-1.mjs` membuat akun `e2e_<acak>` lalu menghapusnya sendiri lewat SQL di akhir skrip.
- `e2e-2.mjs` menghapus lowongan `E2E-LKR-01` / `E2E-ADM-01` di awal, membuat lowongan
  `E2E-LKR-01`, lalu pelamar mengirim lamaran + CV. `e2e-3.mjs` menghapus lowongan uji
  (lamaran & file CV ikut terhapus karena `ON DELETE CASCADE`) dan mengembalikan role
  pengguna yang sempat diubah.
- Bila pengujian dihentikan di tengah jalan, bersihkan sisa data uji dengan:

```sql
DELETE FROM lowongan WHERE kode_lowongan IN ('E2E-LKR-01', 'E2E-ADM-01');
DELETE FROM users WHERE username LIKE 'e2e\_%';
```

- Artefak lokal (tidak perlu di-commit, sudah ada di `.gitignore`):
  `node_modules/`, `shots/` (tangkapan layar e2e-4), `.tmp/` (hasil unduhan CV), `state.json`.

## Cakupan pengujian

| Skrip | Cakupan utama |
| --- | --- |
| `e2e-landing.mjs` | Landing page publik tanpa login: judul & deskripsi hero persis, logo resmi HireHub termuat, statistik sesuai database, 6 kategori, lowongan terbaru dari API, Mengapa Memilih, Cara Kerja, CTA, footer, pencarian + filter + reset + empty state, detail publik, navigasi Login/Daftar, rute terproteksi, responsif 375/768/1366 px |
| `e2e-1.mjs` | Landing page untuk pengunjung baru lalu Login/Logout, token di `sessionStorage`, redirect & proteksi rute, sesi kedaluwarsa, registrasi + validasi, kelola pengguna & role (admin), log API & log eksternal (admin), header `Authorization` di semua request terproteksi (endpoint publik `/publik/*` memang tanpa token), tanpa request eksternal |
| `e2e-2.mjs` | Dashboard perekrut, filter/pencarian/paginasi lowongan, form lowongan + peta Leaflet + dropdown wilayah bertingkat, CRUD lowongan milik sendiri, pencarian lowongan oleh pelamar, form lamaran (validasi PDF/DOCX/ukuran), unduh CV ber-JWT, tarik lamaran |
| `e2e-3.mjs` | Perekrut melihat & memproses lamaran + unduh CV, pelamar memantau perubahan status, admin melihat semua lamaran & menghapus, admin CRUD lowongan termasuk lowongan warisan UTS |
| `e2e-4.mjs` | Tidak ada overflow horizontal di 375/768/1366 px pada halaman utama tiap role, navigasi mobile, tangkapan layar |
| `docs-test.mjs` | Swagger UI `/docs/` memuat 31 operasi dari `docs/openapi.yaml`, eksekusi `POST /auth/login` lewat Try it out berhasil (HTTP 200 + token JWT), aset 100% lokal tanpa request eksternal, tanpa error JavaScript |
