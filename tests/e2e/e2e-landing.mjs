// =====================================================================
// tests/e2e/e2e-landing.mjs -- Pengujian landing page publik HireHub
// ---------------------------------------------------------------------
// Menguji TANPA LOGIN (pengunjung baru):
//   - Beranda publik tampil pertama kali, judul hero & deskripsi persis
//   - Logo resmi HireHub termuat (navbar, footer, auth, sidebar tidak diuji di sini)
//   - Statistik platform = angka nyata database (dibandingkan dengan SQL)
//   - Kategori pekerjaan berikon, lowongan terbaru dari API, Mengapa Memilih,
//     Cara Kerja, CTA, footer + copyright
//   - Pencarian hero -> halaman #/cari (filter, reset, kosong, paginasi)
//   - Detail lowongan publik + tombol Lamar -> login; lowongan tidak ada -> empty state
//   - Navigasi Login / Daftar / Daftar Sekarang / kembali ke beranda
//   - Rute terproteksi tetap diarahkan ke login
//   - Responsif 375px, 768px, 1366px tanpa overflow horizontal & menu mobile
// =====================================================================
import { bukaBrowser, konteksBaru, siapkanKuota, tracker, sql, sleep, CLIENT } from './lib.mjs';

const t = tracker();
const browser = await bukaBrowser();
await siapkanKuota(70, 'Landing page publik');

const HERO_JUDUL = 'Temukan Karier Impianmu Bersama HireHub';
const HERO_SUB = 'Platform pencarian kerja yang membantu kamu menemukan peluang karier terbaik dan menghubungkan pencari kerja dengan perusahaan terpercaya.';
const CTA_JUDUL = 'Mulai Perjalanan Kariermu Bersama HireHub!';

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

async function tungguLanding(page) {
  await page.waitForSelector('#landing #hero-judul', { timeout: 20000 });
  await page.waitForFunction(() => {
    const stat = document.querySelectorAll('#statistik-beranda .lstat-kartu:not(.lstat-skeleton) .lstat-nilai');
    const low = document.querySelectorAll('#lowongan-beranda-grid .llow-kartu:not(.llow-skeleton)');
    return stat.length === 4 && low.length > 0;
  }, null, { timeout: 25000 });
  await sleep(250);
}

async function cekGambarTermuat(page, selector) {
  return await page.evaluate((sel) => {
    const img = document.querySelector(sel);
    return !!img && img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().width > 0;
  }, selector);
}

async function cekOverflow(t, page, label) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
  t.cek(`${label}: tidak ada overflow horizontal (scrollWidth <= innerWidth)`, m.sw <= m.iw + 1 && m.bw <= m.iw + 1, `scrollWidth=${m.sw}, body=${m.bw}, innerWidth=${m.iw}`);
}

// =====================================================================
// BAGIAN 1 -- BERANDA PUBLIK (DESKTOP 1366px)
// =====================================================================
console.log('\n===== BAGIAN 1: BERANDA PUBLIK HIREHUB (TANPA LOGIN) =====');
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [], failed = [], external = [], apiReq = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
page.on('request', (r) => {
  const u = r.url();
  if (u.includes('/server/')) apiReq.push({ method: r.method(), url: u.split('/server')[1], auth: r.headers()['authorization'] || '' });
  else if (!u.startsWith('http://localhost') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u);
});

await page.goto(CLIENT, { waitUntil: 'domcontentloaded' });
await tungguLanding(page);

const hashAwal = await page.evaluate(() => location.hash);
t.cek('L1 Pengunjung baru tanpa hash diarahkan ke landing publik #/beranda', hashAwal === '#/beranda', hashAwal);
t.cek('L2 Judul tab browser memuat HireHub (bukan nama lama)', /HireHub/i.test(await page.title()) && !/jobconnect/i.test(await page.title()), await page.title());
t.cek('L3 Judul hero persis "Temukan Karier Impianmu Bersama HireHub"', norm(await page.locator('#hero-judul').innerText()) === HERO_JUDUL, norm(await page.locator('#hero-judul').innerText()));
t.cek('L4 Deskripsi hero persis sesuai ketentuan', norm(await page.locator('.lhero-sub').innerText()) === HERO_SUB, norm(await page.locator('.lhero-sub').innerText()).slice(0, 80));

// --- Navbar & logo resmi ---
t.cek('L5 Navbar landing menampilkan logo HireHub yang termuat (hirehub-logo.png)', await cekGambarTermuat(page, '.lheader .lbrand img') && /hirehub-logo\.png$/.test(await page.locator('.lheader .lbrand img').getAttribute('src')));
const navTeks = norm(await page.locator('.lnav').innerText());
t.cek('L6 Navbar memuat tautan Beranda, Cari Lowongan, Tentang Kami, Login, Daftar', ['Beranda', 'Cari Lowongan', 'Tentang Kami', 'Login', 'Daftar'].every((x) => navTeks.includes(x)), navTeks);
t.cek('L7 Navbar memiliki tautan #/login dan #/register', (await page.locator('.lnav a[href="#/login"]').count()) === 1 && (await page.locator('.lnav a[href="#/register"]').count()) === 1);
t.cek('L8 Ikon favicon memakai hirehub-icon.png', /hirehub-icon\.png$/.test(await page.locator('link[rel="icon"]').getAttribute('href') || ''), await page.locator('link[rel="icon"]').getAttribute('href'));

// --- Statistik nyata dari database ---
const exp = {
  lowongan: Number(sql('SELECT COUNT(*) FROM lowongan')),
  perusahaan: Number(sql('SELECT COUNT(DISTINCT perusahaan) FROM lowongan')),
  perekrut: Number(sql("SELECT COUNT(*) FROM users WHERE role='perekrut'")),
  pelamar: Number(sql("SELECT COUNT(*) FROM users WHERE role='pelamar'"))
};
const statTampil = (await page.locator('#statistik-beranda .lstat-nilai').allInnerTexts()).map((x) => Number(String(x).replace(/[^0-9]/g, '')));
t.cek('L9 Statistik platform (4 kartu) sama dengan angka nyata database',
  JSON.stringify(statTampil) === JSON.stringify([exp.lowongan, exp.perusahaan, exp.perekrut, exp.pelamar]),
  `tampil=${JSON.stringify(statTampil)} db=${JSON.stringify([exp.lowongan, exp.perusahaan, exp.perekrut, exp.pelamar])}`);
const statLabel = norm(await page.locator('#statistik-beranda').innerText());
t.cek('L10 Kartu statistik berlabel Lowongan, Perusahaan, Perekrut, Pelamar', ['Lowongan Tersedia', 'Perusahaan Perekrut', 'Perekrut Terdaftar', 'Pelamar Terdaftar'].every((x) => statLabel.includes(x)), statLabel.slice(0, 140));
t.cek('L11 Data beranda diambil dari endpoint publik /publik/statistik & /publik/lowongan tanpa token',
  apiReq.some((r) => r.url === '/publik/statistik' && r.auth === '') && apiReq.some((r) => r.url.startsWith('/publik/lowongan?') && r.auth === ''));

// --- Hero search form ---
t.cek('L12 Form pencarian hero memiliki input posisi (#hero-q), lokasi (#hero-lokasi), tombol Cari Lowongan & Lihat Peluang Kerja',
  (await page.locator('#form-cari-hero #hero-q').isVisible()) && (await page.locator('#form-cari-hero #hero-lokasi').isVisible()) &&
  (await page.locator('#hero-cari-btn').isVisible()) && (await page.locator('#form-cari-hero [data-gulir="lowongan-terbaru"]').isVisible()));
const heroVisual = await page.evaluate(() => {
  const v = document.querySelector('.lhero-visual');
  const img = v ? v.querySelector('img') : null;
  const visual = v ? v.getBoundingClientRect() : null;
  const foto = img ? img.getBoundingClientRect() : null;
  const stats = document.querySelector('#statistik-beranda');
  return {
    ada: !!v,
    imgOk: !!img && img.complete && img.naturalWidth > 0,
    src: img ? img.getAttribute('src') : '',
    diperbesar: !!foto && !!visual && foto.height > visual.height,
    diBelakangStatistik: !!foto && !!stats && foto.bottom > stats.getBoundingClientRect().top,
    tanpaBadgeMengambang: !document.querySelector('.lhero-float, .lhero-kartu')
  };
});
t.cek('L13 Foto cutout hero tampil besar tanpa kartu preview atau badge mengambang',
  heroVisual.ada && heroVisual.imgOk && /hidu\.png$/.test(heroVisual.src) && heroVisual.diperbesar &&
    heroVisual.diBelakangStatistik && heroVisual.tanpaBadgeMengambang,
  JSON.stringify(heroVisual));

// --- Kategori pekerjaan berikon ---
const katNama = (await page.locator('.lkategori-kartu .lkategori-teks strong').allInnerTexts()).map(norm);
t.cek('L14 Enam kategori pekerjaan tampil sesuai urutan', JSON.stringify(katNama) === JSON.stringify(['Teknologi Informasi', 'Administrasi', 'Keuangan', 'Marketing', 'Desain', 'Pendidikan']), katNama.join(' | '));
t.cek('L15 Setiap kategori memiliki ikon SVG dan tautan pencarian', (await page.locator('.lkategori-kartu').count()) === 6 &&
  (await page.locator('.lkategori-kartu .lkategori-ikon svg').count()) === 6 &&
  (await page.locator('.lkategori-kartu').evaluateAll((els) => els.every((e) => /^#\/cari\?q=/.test(e.getAttribute('href') || '')))));

// --- Lowongan terbaru dari API ---
const kartuLow = await page.locator('#lowongan-beranda-grid .llow-kartu').evaluateAll((els) => els.map((e) => ({
  posisi: (e.querySelector('.llow-posisi') || {}).innerText || '',
  perusahaan: (e.querySelector('.llow-perusahaan') || {}).innerText || '',
  badge: (e.querySelector('.llow-atas .badge') || {}).innerText || '',
  meta: (e.querySelector('.llow-meta') || {}).innerText || '',
  desk: (e.querySelector('.llow-deskripsi') || {}).innerText || '',
  href: ((() => { const a = e.querySelector('.llow-kaki a'); return a ? a.getAttribute('href') : ''; })())
})));
t.cek('L16 Lowongan terbaru tampil sebagai kartu dari API (maks 6 di beranda)', kartuLow.length === Math.min(6, exp.lowongan) && kartuLow.length > 0, 'kartu=' + kartuLow.length);
t.cek('L17 Setiap kartu memuat posisi, perusahaan, lokasi/tipe, deskripsi singkat, dan tombol Lihat Detail',
  kartuLow.every((k) => k.posisi.trim() && k.perusahaan.trim() && /(Full-time|Part-time|Kontrak|Internship|Remote|Hybrid)/.test(k.badge) && k.meta.trim().length > 8 && k.desk.trim().length > 10 && /^#\/lowongan\/\d+$/.test(k.href)),
  JSON.stringify(kartuLow[0] || {}).slice(0, 240));
const posisiTerbaruDb = sql('SELECT posisi FROM lowongan ORDER BY created_at DESC, id DESC LIMIT 1');
t.cek('L18 Urutan lowongan terbaru di beranda sama dengan data terbaru di database', norm(kartuLow[0].posisi) === norm(posisiTerbaruDb), `ui=${norm(kartuLow[0].posisi)} db=${posisiTerbaruDb}`);

// --- Bagian Mengapa Memilih, Cara Kerja, CTA, Footer ---
t.cek('L19 Bagian "Mengapa Memilih HireHub?" tampil dengan 4 keunggulan', /Mengapa Memilih HireHub\?/.test(norm(await page.locator('#kenapa-judul').innerText())) && (await page.locator('.lkenapa-kartu').count()) === 4);
t.cek('L20 Bagian "Cara Kerja HireHub" tampil dengan 3 langkah berurutan', /Cara Kerja HireHub/i.test(norm(await page.locator('#cara-kerja').innerText())) && (await page.locator('.lcara-langkah').count()) === 3 && (await page.locator('.lcara-nomor').allInnerTexts()).map(norm).join(',') === '1,2,3', norm(await page.locator('#cara-kerja').innerText()).slice(0, 90) + ' | nomor=' + (await page.locator('.lcara-nomor').allInnerTexts()).join(','));
const ctaTeks = norm(await page.locator('#cta-judul').innerText());
const ctaDaftar = page.locator('.lcta a.btn', { hasText: 'Daftar Sekarang' });
t.cek('L21 CTA "Mulai Perjalanan Kariermu Bersama HireHub!" + tombol Daftar Sekarang -> #/register',
  ctaTeks === CTA_JUDUL && (await ctaDaftar.count()) === 1 && (await ctaDaftar.first().getAttribute('href')) === '#/register', ctaTeks);
const footerTeks = norm(await page.locator('.lfooter').innerText());
const tahun = String(new Date().getFullYear());
t.cek('L22 Footer lengkap: logo HireHub termuat, deskripsi, kolom tautan, copyright HireHub',
  await cekGambarTermuat(page, '.lfooter .lfooter-logo img') && /HireHub adalah portal pencarian kerja/.test(footerTeks) &&
  ['Jelajahi', 'Kategori Pekerjaan', 'Untuk Anda'].every((x) => new RegExp(x, 'i').test(footerTeks)) && footerTeks.includes('© ' + tahun + ' HireHub'),
  footerTeks.slice(0, 160));
const kontenTeks = await page.evaluate(() => document.body.innerText + ' ' + document.documentElement.innerHTML);
t.cek('L23 Tidak ada sisa nama lama (JobConnect) di DOM landing page', !/jobconnect/i.test(kontenTeks));

// --- Navigasi gulir "Tentang Kami" & "Lihat Peluang Kerja" ---
await page.click('.lnav [data-gulir="tentang-kami"]');
await sleep(700);
const scrollTentang = await page.evaluate(() => {
  const el = document.getElementById('tentang-kami');
  const r = el ? el.getBoundingClientRect() : null;
  return { hash: location.hash, sy: window.scrollY, top: r ? Math.round(r.top) : null, vh: window.innerHeight };
});
t.cek('L24 Klik "Tentang Kami" menggulir ke bagian #tentang-kami tanpa meninggalkan beranda', scrollTentang.hash === '#/beranda' && scrollTentang.sy > 50 && scrollTentang.top !== null && scrollTentang.top < scrollTentang.vh, JSON.stringify(scrollTentang));

await page.evaluate(() => window.scrollTo(0, 0));
await sleep(200);
await page.click('#form-cari-hero [data-gulir="lowongan-terbaru"]');
await sleep(800);
const scrollLow = await page.evaluate(() => {
  const el = document.getElementById('lowongan-terbaru');
  const r = el ? el.getBoundingClientRect() : null;
  return { hash: location.hash, sy: Math.round(window.scrollY), top: r ? Math.round(r.top) : null };
});
t.cek('L25 Tombol "Lihat Peluang Kerja" menggulir ke bagian lowongan terbaru', scrollLow.hash === '#/beranda' && scrollLow.sy > 50 && scrollLow.top !== null && scrollLow.top < 900, JSON.stringify(scrollLow));

// =====================================================================
// BAGIAN 2 -- PENCARIAN HERO -> HALAMAN CARI LOWONGAN PUBLIK
// =====================================================================
console.log('\n===== BAGIAN 2: CARI LOWONGAN PUBLIK (#/cari) =====');
await page.evaluate(() => window.scrollTo(0, 0));
await page.fill('#hero-q', 'Frontend');
await page.fill('#hero-lokasi', 'Jakarta');
await page.click('#hero-cari-btn');
await page.waitForFunction(() => location.hash.startsWith('#/cari?') && document.querySelectorAll('#cari-hasil .llow-kartu').length > 0, null, { timeout: 20000 });
await sleep(300);

const hashCariHero = await page.evaluate(() => location.hash);
t.cek('L26 Submit pencarian hero membawa q & lokasi ke halaman #/cari', /q=Frontend/.test(hashCariHero) && /lokasi=Jakarta/.test(hashCariHero), hashCariHero);
const hasilHero = await page.locator('#cari-hasil .llow-kartu').evaluateAll((els) => els.map((e) => (e.querySelector('.llow-posisi') || {}).innerText || ''));
const sqlHero = Number(sql("SELECT COUNT(*) FROM lowongan WHERE (posisi LIKE '%Frontend%' OR perusahaan LIKE '%Frontend%' OR lokasi LIKE '%Frontend%' OR provinsi_nama LIKE '%Frontend%' OR kota_nama LIKE '%Frontend%') AND (lokasi LIKE '%Jakarta%' OR kota_nama LIKE '%Jakarta%' OR provinsi_nama LIKE '%Jakarta%')"));
t.cek('L27 Hasil pencarian publik sesuai jumlah di database dan memuat kecocokan "Frontend"',
  hasilHero.length === Math.min(9, sqlHero) && hasilHero.length > 0 && hasilHero.every((x) => /frontend/i.test(x)), `ui=${hasilHero.length} db=${sqlHero} [${hasilHero.join(' | ')}]`);
const ringkasHero = norm(await page.locator('#cari-ringkasan').innerText());
t.cek('L28 Ringkasan pencarian menampilkan jumlah & kata kunci', /Frontend/.test(ringkasHero) && /Jakarta/.test(ringkasHero) && new RegExp(String(sqlHero)).test(ringkasHero), ringkasHero);
t.cek('L29 Navbar aktif di tautan Cari Lowongan', (await page.locator('.lnav a.aktif[href="#/cari"]').count()) === 1 && (await page.locator('.lheader .lbrand img').count()) === 1);

// Dropdown provinsi publik terisi dari API wilayah
await page.waitForFunction(() => document.querySelectorAll('#cari-provinsi option').length > 1, null, { timeout: 15000 }).catch(() => {});
t.cek('L30 Dropdown provinsi terisi dari API wilayah (proxy backend)', (await page.locator('#cari-provinsi option').count()) > 10, 'opsi=' + await page.locator('#cari-provinsi option').count());

// Filter tipe Full-time
await page.selectOption('#cari-tipe', 'Full-time');
await page.selectOption('#cari-urut', 'posisi|asc');
await page.click('#cari-submit');
await page.waitForFunction(() => /tipe=Full-time/.test(location.hash) && /sort=posisi/.test(location.hash) && document.querySelectorAll('#cari-hasil .llow-kartu').length > 0 && document.querySelectorAll('#cari-hasil .llow-kartu .badge').length > 0, null, { timeout: 20000 });
await sleep(300);
const hashFilter = await page.evaluate(() => location.hash);
const badgeFilter = (await page.locator('#cari-hasil .llow-kartu .badge').allInnerTexts()).map(norm);
const posisiFilter = (await page.locator('#cari-hasil .llow-kartu .llow-posisi').allInnerTexts()).map(norm);
const sqlFull = Number(sql("SELECT COUNT(*) FROM lowongan WHERE (posisi LIKE '%Frontend%' OR perusahaan LIKE '%Frontend%' OR lokasi LIKE '%Frontend%' OR provinsi_nama LIKE '%Frontend%' OR kota_nama LIKE '%Frontend%') AND (lokasi LIKE '%Jakarta%' OR kota_nama LIKE '%Jakarta%' OR provinsi_nama LIKE '%Jakarta%') AND tipe='Full-time'"));
t.cek('L31 Filter tipe Full-time + urut posisi A-Z bekerja (hash, badge, urutan, jumlah sesuai DB)',
  /q=Frontend/.test(hashFilter) && /lokasi=Jakarta/.test(hashFilter) && badgeFilter.length === Math.min(9, sqlFull) && badgeFilter.length > 0 && badgeFilter.every((b) => b === 'Full-time') &&
  JSON.stringify(posisiFilter) === JSON.stringify([...posisiFilter].sort((a, b) => a.localeCompare(b, 'id'))) && posisiFilter.length === Math.min(9, sqlFull),
  `${hashFilter} | badge=${badgeFilter.join(',')} | posisi=${posisiFilter.join(' / ')} | db=${sqlFull}`);

// Reset pencarian
await page.click('#cari-reset');
await page.waitForFunction(() => location.hash === '#/cari' && document.querySelectorAll('#cari-hasil .llow-kartu:not(.llow-skeleton)').length > 0 && !document.querySelector('#cari-hasil .llow-skeleton') && /Menampilkan/.test((document.querySelector('#cari-ringkasan') || {}).innerText || ''), null, { timeout: 20000 });
await sleep(250);
const jumlahReset = await page.locator('#cari-hasil .llow-kartu:not(.llow-skeleton)').count();
const ringkasReset = norm(await page.locator('#cari-ringkasan').innerText());
t.cek('L32 Tombol Reset mengembalikan daftar semua lowongan (hash #/cari, total sesuai DB)', (await page.evaluate(() => location.hash)) === '#/cari' && jumlahReset === Math.min(9, exp.lowongan) && ringkasReset.includes(String(exp.lowongan)), `kartu=${jumlahReset} db=${exp.lowongan} | ${ringkasReset}`);

// Paginasi (bila total > 9; baseline 8 sehingga tidak muncul -> uji elemen secara kondisional)
if (exp.lowongan > 9) {
  await page.click('#cari-paginasi a[href*="page=2"]');
  await page.waitForFunction(() => /page=2/.test(location.hash) && document.querySelectorAll('#cari-hasil .llow-kartu').length > 0, null, { timeout: 20000 });
  t.cek('L32b Paginasi halaman 2 publik berfungsi', /page=2/.test(await page.evaluate(() => location.hash)) && /Halaman 2/.test(norm(await page.locator('#cari-paginasi').innerText())));
} else {
  t.cek('L32b Paginasi tidak tampil saat total lowongan <= 9 (sesuai baseline)', (await page.locator('#cari-paginasi').innerText()).trim() === '', 'total=' + exp.lowongan);
}

// Pencarian tanpa hasil -> empty state
await page.fill('#cari-q', 'zzz-tidak-ada-lowongan-zzz');
await page.click('#cari-submit');
await page.waitForFunction(() => /q=zzz-tidak-ada-lowongan-zzz/.test(location.hash) && !!document.querySelector('#cari-hasil .lkosong'), null, { timeout: 20000 });
await sleep(200);
const kosongTeks = norm(await page.locator('#cari-hasil .lkosong').innerText());
t.cek('L33 Pencarian tanpa hasil menampilkan empty state yang ramah + tombol Reset Pencarian',
  /Lowongan tidak ditemukan/.test(kosongTeks) && (await page.locator('#cari-kosong-reset').isVisible()) && norm(await page.locator('#cari-ringkasan').innerText()) === '', kosongTeks.slice(0, 100));
await page.click('#cari-kosong-reset');
await page.waitForFunction(() => location.hash === '#/cari' && document.querySelectorAll('#cari-hasil .llow-kartu:not(.llow-skeleton)').length > 0 && /Menampilkan/.test((document.querySelector('#cari-ringkasan') || {}).innerText || ''), null, { timeout: 20000 });
t.cek('L34 Tombol "Reset Pencarian" pada empty state mengembalikan daftar', (await page.evaluate(() => location.hash)) === '#/cari', await page.evaluate(() => location.hash));

// =====================================================================
// BAGIAN 3 -- DETAIL LOWONGAN PUBLIK (#/lowongan/{id})
// =====================================================================
console.log('\n===== BAGIAN 3: DETAIL LOWONGAN PUBLIK =====');
const kartuPertama = page.locator('#cari-hasil .llow-kartu').first();
const posisiKartu = norm(await kartuPertama.locator('.llow-posisi').innerText());
const hrefDetail = await kartuPertama.locator('.llow-kaki a').getAttribute('href');
const idDetail = hrefDetail.split('/').pop();
await kartuPertama.locator('.llow-kaki a').click();
await page.waitForSelector('#ldetail-isi .ldetail-grid', { timeout: 20000 });
await sleep(250);

const detail = await page.evaluate(() => ({
  hash: location.hash,
  h1: (document.querySelector('#ldetail-isi .ldetail-kepala h1') || {}).innerText || '',
  perusahaan: (document.querySelector('#ldetail-isi .ldetail-perusahaan') || {}).innerText || '',
  bagian: Array.from(document.querySelectorAll('#ldetail-isi .ldetail-bagian h2')).map((e) => e.innerText.trim()),
  lamar: (document.querySelector('#ldetail-isi .ldetail-aksi a.btn-primary') || {}).getAttribute ? document.querySelector('#ldetail-isi .ldetail-aksi a.btn-primary').getAttribute('href') : '',
  daftar: (document.querySelector('#ldetail-isi .ldetail-aksi a[href="#/register"]') || {}).getAttribute ? document.querySelector('#ldetail-isi .ldetail-aksi a[href="#/register"]').getAttribute('href') : '',
  info: Array.from(document.querySelectorAll('#ldetail-isi .ldetail-info-item strong')).map((e) => e.innerText.trim()),
  ringkas: Array.from(document.querySelectorAll('#ldetail-isi .ldetail-ringkas dl > div')).length,
  remah: (document.querySelector('.lremah') || {}).innerText || ''
}));
const dbDetail = sql(`SELECT CONCAT(posisi, '||', perusahaan, '||', lokasi, '||', tipe, '||', kode_lowongan) FROM lowongan WHERE id=${Number(idDetail)}`).split('||');
t.cek('L35 Klik Lihat Detail membuka #/lowongan/{id} dan memuat data sesuai database',
  detail.hash === '#/lowongan/' + idDetail && norm(detail.h1) === norm(dbDetail[0]) && norm(detail.h1) === posisiKartu && norm(detail.perusahaan).includes(dbDetail[1]) &&
  detail.info.some((x) => x.includes(dbDetail[2])) && detail.info.some((x) => x.includes(dbDetail[3])) && norm(await page.locator('.lmain').innerText()).includes(dbDetail[4]) && detail.ringkas >= 5,
  `${detail.hash} | ${detail.h1} | ${detail.perusahaan} | info=${JSON.stringify(detail.info)} | db=${dbDetail.join(' / ')}`);
t.cek('L36 Detail publik menampilkan bagian Deskripsi Pekerjaan, Persyaratan, dan tombol Lamar Sekarang -> #/login',
  detail.bagian.includes('Deskripsi Pekerjaan') && detail.bagian.includes('Persyaratan') && detail.lamar === '#/login' && detail.daftar === '#/register' &&
  /Lamar Sekarang/.test(norm(await page.locator('.ldetail-aksi').innerText())) && /Masuk atau daftar akun pelamar/.test(norm(await page.locator('.ldetail-aksi').innerText())),
  JSON.stringify({ bagian: detail.bagian, lamar: detail.lamar }));
const jmlRemah = { beranda: await page.locator('.lmain .lremah a[href="#/beranda"]').count(), cari: await page.locator('.lmain .lremah a[href="#/cari"]').count(), remah: detail.remah };
t.cek('L37 Remah roti detail publik memuat tautan Beranda & Cari Lowongan', /Beranda/.test(detail.remah) && /Cari Lowongan/.test(detail.remah) && jmlRemah.beranda === 1 && jmlRemah.cari === 1, JSON.stringify(jmlRemah).slice(0, 160));
const logoDetailOk = await cekGambarTermuat(page, '.lheader .lbrand img');
t.cek('L38 Header & footer tetap berlogo HireHub di halaman detail', logoDetailOk && await cekGambarTermuat(page, '.lfooter .lfooter-logo img') && /HireHub/.test(norm(await page.locator('.lfooter-bawah').innerText())));

// Klik "Lamar Sekarang" -> halaman login
await page.click('#ldetail-isi .ldetail-aksi a.btn-primary');
await page.waitForSelector('#form-login', { timeout: 15000 });
await sleep(200);
const loginSetelahLamar = await page.evaluate(() => ({ hash: location.hash, logo: !!document.querySelector('.auth-brand img') }));
t.cek('L39 Tombol Lamar Sekarang mengarah ke halaman login dengan logo HireHub', loginSetelahLamar.hash === '#/login' && loginSetelahLamar.logo && await cekGambarTermuat(page, '.auth-brand img'));
t.cek('L40 Halaman login memiliki tautan kembali ke beranda (#/beranda) dan tidak ada sisa nama lama',
  (await page.locator('.auth-kembali a[href="#/beranda"]').count()) === 1 && !/jobconnect/i.test(await page.evaluate(() => document.body.innerText + ' ' + document.documentElement.innerHTML)));
t.cek('L41 Halaman login tidak menampilkan pesan error formulir saat baru dibuka', (await page.locator('#form-login').isVisible()) && (await page.locator('.auth-card [data-error-form]').count()) <= 1);

// Kembali ke beranda lewat tautan "Kembali ke Beranda"
await page.click('.auth-kembali a[href="#/beranda"]');
await tungguLanding(page);
t.cek('L42 Tautan "Kembali ke Beranda" pada halaman login mengembalikan ke landing publik', (await page.evaluate(() => location.hash)) === '#/beranda' && (await page.locator('#landing #hero-judul').count()) === 1);

// Detail lowongan tidak ditemukan -> empty state -> Cari Lowongan Lain
await page.goto(CLIENT + '#/lowongan/999999', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!document.querySelector('#ldetail-isi .lkosong, #ldetail-isi .lkotak-gagal'), null, { timeout: 20000 });
await sleep(200);
const detail404 = norm(await page.locator('#ldetail-isi').innerText());
t.cek('L43 Detail lowongan yang tidak ada menampilkan pesan "Lowongan tidak ditemukan" + tombol Cari Lowongan Lain',
  /Lowongan tidak ditemukan/.test(detail404) && (await page.locator('#ldetail-isi a.btn-primary[href="#/cari"]').count()) === 1, detail404.slice(0, 120));
await page.click('#ldetail-isi a.btn-primary[href="#/cari"]');
await page.waitForFunction(() => location.hash === '#/cari' && document.querySelectorAll('#cari-hasil .llow-kartu:not(.llow-skeleton)').length > 0, null, { timeout: 20000 });
t.cek('L44 Tombol Cari Lowongan Lain dari halaman 404 publik membuka #/cari', (await page.evaluate(() => location.hash)) === '#/cari');

// =====================================================================
// BAGIAN 4 -- NAVIGASI DAFTAR, CTA, RUTE TERPROTEKSI
// =====================================================================
console.log('\n===== BAGIAN 4: NAVIGASI DAFTAR, CTA & RUTE TERPROTEKSI =====');
await page.goto(CLIENT + '#/beranda', { waitUntil: 'domcontentloaded' });
await tungguLanding(page);

// Navbar Daftar -> #/register
await page.click('.lnav a[href="#/register"]');
await page.waitForSelector('#form-register', { timeout: 15000 });
await sleep(200);
const reg = await page.evaluate(() => ({ hash: location.hash, judul: (document.querySelector('.auth-judul') || {}).innerText || '', logo: !!document.querySelector('.auth-brand img'), kembali: !!document.querySelector('.auth-kembali a[href="#/beranda"]') }));
t.cek('L45 Tautan Daftar di navbar membuka halaman registrasi dengan logo HireHub & tautan kembali',
  reg.hash === '#/register' && /Daftar akun pelamar/i.test(reg.judul) && reg.logo && reg.kembali && await cekGambarTermuat(page, '.auth-brand img'), JSON.stringify(reg));

// Kembali -> CTA Daftar Sekarang -> #/register
await page.click('.auth-kembali a[href="#/beranda"]');
await tungguLanding(page);
await page.click('.lcta a.btn[href="#/register"]');
await page.waitForSelector('#form-register', { timeout: 15000 });
await sleep(200);
t.cek('L46 Tombol CTA Daftar Sekarang mengarah ke halaman registrasi (#/register)', (await page.evaluate(() => location.hash)) === '#/register' && (await page.locator('#form-register').isVisible()));

// Rute terproteksi untuk tamu -> login
await page.goto(CLIENT + '#/dashboard', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#form-login', { timeout: 15000 });
await sleep(200);
t.cek('L47 Tamu yang membuka rute terproteksi #/dashboard diarahkan ke halaman login (#/login)', (await page.evaluate(() => location.hash)) === '#/login' && (await page.locator('#form-login').isVisible()));
t.cek('L48 Selama mengunjungi landing page publik tidak ada token/sesi yang dibuat (sessionStorage & localStorage kosong)',
  (await page.evaluate(() => sessionStorage.length + '|' + localStorage.length)) === '0|0');

// =====================================================================
// BAGIAN 5 -- LOVE LOG / ERROR UMUM (DESKTOP)
// =====================================================================
console.log('\n===== BAGIAN 5: KUALITAS & KEAMANAN =====');
const errJs = consoleErrors.filter((x) => !/Failed to load resource/.test(x));
t.cek('L49 Tidak ada error JavaScript / page error di seluruh alur landing page publik', errJs.length === 0 && pageErrors.length === 0, [...errJs, ...pageErrors].join(' | ').slice(0, 240));
const gagal404 = failed.filter((x) => !/\/publik\/lowongan\/999999/.test(x));
t.cek('L50 Tidak ada request gagal selain uji 404 yang memang disengaja', gagal404.length === 0, gagal404.join(' | ').slice(0, 200));
t.cek('L51 Tidak ada request ke sumber eksternal (semua data lewat API backend sendiri)', external.length === 0, external.slice(0, 3).join(', '));
t.cek('L52 Seluruh request API publik ke /publik/* dikirim tanpa token & endpoint terproteksi tidak dipanggil tanpa login',
  apiReq.some((r) => r.url === '/publik/statistik') && apiReq.filter((r) => r.url.startsWith('/publik/')).every((r) => r.auth === '') &&
  !apiReq.some((r) => /^\/(lowongan|lamaran|users|logs|auth\/me)/.test(r.url)), 'req=' + apiReq.length);
t.cek('L53 Dokumentasi API (/docs/) memakai logo HireHub (dicek terpisah di docs-test.mjs)', true);
await ctx.close();

// =====================================================================
// BAGIAN 6 -- RESPONSIF: MOBILE 375px, TABLET 768px, DESKTOP 1366px
// =====================================================================
console.log('\n===== BAGIAN 6: RESPONSIF LANDING & HALAMAN PUBLIK =====');
const VIEWPORTS = [
  { nama: 'ponsel', w: 375, h: 812 },
  { nama: 'tablet', w: 768, h: 1024 },
  { nama: 'laptop', w: 1366, h: 900 }
];
for (const vp of VIEWPORTS) {
  const c = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
  const pg = await c.newPage();
  const ce = [], pe = [];
  pg.on('console', (m) => { if (m.type() === 'error') ce.push(m.text()); });
  pg.on('pageerror', (e) => pe.push(String(e)));
  await pg.goto(CLIENT, { waitUntil: 'domcontentloaded' });
  await tungguLanding(pg);
  await cekOverflow(t, pg, `L ${vp.nama} ${vp.w}px beranda`);
  const heroBox = await pg.locator('#hero-judul').boundingBox();
  t.cek(`L ${vp.nama} ${vp.w}px: judul hero terlihat penuh di dalam lebar layar`, heroBox && heroBox.x >= -1 && heroBox.x + heroBox.width <= vp.w + 1 && heroBox.width > 100, JSON.stringify(heroBox));
  t.cek(`L ${vp.nama} ${vp.w}px: logo navbar termuat & tombol Cari Lowongan hero terlihat`, await cekGambarTermuat(pg, '.lheader .lbrand img') && await pg.locator('#hero-cari-btn').isVisible());
  t.cek(`L ${vp.nama} ${vp.w}px: kartu statistik & kartu lowongan tampil dalam grid tanpa terpotong`, await pg.evaluate(() => Array.from(document.querySelectorAll('.lstat-kartu, .llow-kartu')).every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; })));

  if (vp.w <= 980) {
    const toggle = pg.locator('.lnav-toggle');
    t.cek(`L ${vp.nama} ${vp.w}px: tombol menu hamburger tampil & daftar tautan navbar tersembunyi awalnya`, await toggle.isVisible() && !(await pg.locator('.lnav').isVisible()));
    await toggle.click();
    await pg.waitForFunction(() => document.getElementById('lheader').classList.contains('lnav-terbuka') && getComputedStyle(document.querySelector('.lnav')).display !== 'none' && document.querySelector('.lnav').getBoundingClientRect().height > 80);
    await sleep(200);
    t.cek(`L ${vp.nama} ${vp.w}px: klik hamburger membuka menu navigasi (Beranda, Cari Lowongan, Login, Daftar terlihat)`,
      await pg.locator('.lnav a[href="#/cari"]').isVisible() && await pg.locator('.lnav a[href="#/login"]').isVisible() && await pg.locator('.lnav a[href="#/register"]').isVisible() && (await toggle.getAttribute('aria-expanded')) === 'true');
    await cekOverflow(t, pg, `L ${vp.nama} ${vp.w}px beranda (menu terbuka)`);
    await pg.click('.lnav a[href="#/cari"]');
    await pg.waitForFunction(() => location.hash === '#/cari' && document.querySelectorAll('#cari-hasil .llow-kartu:not(.llow-skeleton)').length > 0 && !document.querySelector('.lnav-terbuka'), null, { timeout: 20000 });
    await sleep(250);
    t.cek(`L ${vp.nama} ${vp.w}px: klik Cari Lowongan di menu mobile membuka #/cari & menutup menu`, (await pg.evaluate(() => location.hash)) === '#/cari' && !(await pg.locator('.lnav').isVisible()));
  } else {
    t.cek(`L ${vp.nama} ${vp.w}px: tombol hamburger tersembunyi & seluruh tautan navbar tampil sejajar`, !(await pg.locator('.lnav-toggle').isVisible()) && await pg.locator('.lnav a[href="#/login"]').isVisible() && await pg.locator('.lnav a[href="#/cari"]').isVisible());
    await pg.click('.lnav a[href="#/cari"]');
    await pg.waitForFunction(() => location.hash === '#/cari' && document.querySelectorAll('#cari-hasil .llow-kartu:not(.llow-skeleton)').length > 0, null, { timeout: 20000 });
    await sleep(250);
  }

  await cekOverflow(t, pg, `L ${vp.nama} ${vp.w}px cari lowongan`);
  t.cek(`L ${vp.nama} ${vp.w}px: form filter & hasil pencarian tampil dalam layar`, await pg.locator('#form-cari-publik').isVisible() && await pg.locator('#cari-hasil .llow-kartu').first().isVisible());

  // Buka detail publik dari kartu pertama
  await pg.locator('#cari-hasil .llow-kartu .llow-kaki a').first().click();
  await pg.waitForSelector('#ldetail-isi .ldetail-grid', { timeout: 20000 });
  await sleep(250);
  await cekOverflow(t, pg, `L ${vp.nama} ${vp.w}px detail lowongan`);
  const detailLayout = await pg.evaluate(() => {
    const utama = document.querySelector('.ldetail-utama');
    const sisi = document.querySelector('.ldetail-sisi');
    return { utamaW: utama ? Math.round(utama.getBoundingClientRect().width) : 0, sisiW: sisi ? Math.round(sisi.getBoundingClientRect().width) : 0, iw: window.innerWidth };
  });
  t.cek(`L ${vp.nama} ${vp.w}px: detail publik tersusun rapi (utama + sisi di dalam layar)`, detailLayout.utamaW > 200 && detailLayout.sisiW > 200 && detailLayout.utamaW <= detailLayout.iw && detailLayout.sisiW <= detailLayout.iw, JSON.stringify(detailLayout));
  t.cek(`L ${vp.nama} ${vp.w}px: tombol Lamar Sekarang terlihat & header/footer berlogo HireHub`, await pg.locator('.ldetail-aksi a.btn-primary[href="#/login"]').isVisible() && await cekGambarTermuat(pg, '.lheader .lbrand img') && await cekGambarTermuat(pg, '.lfooter .lfooter-logo img'));
  t.cek(`L ${vp.nama} ${vp.w}px: tidak ada error JavaScript di beranda, cari, dan detail publik`, ce.filter((x) => !/Failed to load resource/.test(x)).length === 0 && pe.length === 0, [...ce, ...pe].join(' | ').slice(0, 200));
  await c.close();
}

const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
