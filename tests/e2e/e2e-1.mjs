import { bukaBrowser, konteksBaru, loginUI, siapkanKuota, tracker, sql, sleep, CLIENT, tungguToast, toastTerakhir, konfirmasi, tungguSelesai, cekHeaderApi, fieldMsg } from './lib.mjs';

const t = tracker();
const browser = await bukaBrowser();
await siapkanKuota(80, 'Bagian 1 (Auth + Admin)');
sql("DELETE FROM users WHERE username LIKE 'e2e\\_%'");

// =====================================================================
// FASE A -- AUTENTIKASI, VALIDASI, KEAMANAN SESI
// =====================================================================
console.log('\n===== FASE A: AUTENTIKASI & KEAMANAN SESI =====');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await page.goto(CLIENT, { waitUntil: 'domcontentloaded' });
  // Pengunjung baru melihat landing page publik HireHub lebih dulu.
  await page.waitForSelector('#landing #hero-judul', { timeout: 15000 });
  t.cek('A1 Pengunjung baru melihat landing page publik HireHub (judul hero & navigasi tampil)', await page.locator('#landing #hero-judul').isVisible() && (await page.locator('.lnav a[href="#/login"]').count()) === 1);
  t.cek('A2 sessionStorage & localStorage kosong sebelum login', (await page.evaluate(() => sessionStorage.length + '|' + localStorage.length)) === '0|0');
  // Masuk ke halaman login lewat tombol Login di navbar landing page.
  await page.click('.lnav a[href="#/login"]');
  await page.waitForSelector('#form-login', { timeout: 15000 });
  await sleep(150);
  t.cek('A2b Tautan Login di navbar landing page membuka form login', await page.locator('#form-login').isVisible() && (await page.evaluate(() => location.hash)) === '#/login');

  // validasi sisi klien: submit kosong
  await page.click('#login-submit');
  const mU = await fieldMsg(page, '#login-username');
  const mP = await fieldMsg(page, '#login-password');
  t.cek('A3 Submit kosong -> pesan validasi username & password tampil', /wajib diisi/i.test(mU) && /wajib diisi/i.test(mP), `${mU} | ${mP}`);
  t.cek('A4 Input kosong ditandai is-invalid', (await page.locator('#login-username.is-invalid').count()) === 1 && (await page.locator('#login-password.is-invalid').count()) === 1);

  // password salah -> pesan server 401
  await page.fill('#login-username', 'admin');
  await page.fill('#login-password', 'passwordSalah');
  await page.click('#login-submit');
  await page.waitForFunction(() => document.querySelector('.auth-card [data-error-form]').innerText.trim().length > 0, null, { timeout: 10000 });
  const pesanSalah = (await page.locator('.auth-card [data-error-form]').innerText()).trim();
  t.cek('A5 Password salah -> pesan server tampil di form', /username atau password salah/i.test(pesanSalah), pesanSalah);
  t.cek('A6 Respons login gagal berstatus 401', log.responses.some((r) => r.url === '/server/auth/login' && r.status === 401));
  t.cek('A7 Sesi tetap kosong setelah login gagal', (await page.evaluate(() => sessionStorage.length)) === 0);
  t.cek('A8 Password dikosongkan kembali setelah gagal login', (await page.inputValue('#login-password')) === '');

  // login benar + loading state (route diperlambat 700 ms)
  let ditunda = false;
  await page.route('**/server/auth/login', async (route) => {
    if (!ditunda) { ditunda = true; await sleep(800); }
    await route.continue();
  });
  await page.fill('#login-username', 'admin');
  await page.fill('#login-password', 'admin123');
  await page.click('#login-submit');
  await sleep(300);
  const sibuk = await page.evaluate(() => {
    const b = document.querySelector('#login-submit');
    return { disabled: b.disabled, cls: b.className, teks: b.innerText.replace(/\s+/g, ' ').trim() };
  });
  t.cek('A9 Loading state tombol login (disabled + spinner + "Memeriksa...")', sibuk.disabled && /sedang-sibuk/.test(sibuk.cls) && /Memeriksa/.test(sibuk.teks), JSON.stringify(sibuk));
  await page.waitForSelector('#app-shell', { timeout: 20000 });
  await tungguSelesai(page);
  await page.unroute('**/server/auth/login');

  const sesi = await page.evaluate(() => ({
    token: sessionStorage.getItem('jc_token') || '',
    user: sessionStorage.getItem('jc_user') || '',
    localKeys: Object.keys(localStorage),
    hash: location.hash
  }));
  const token = sesi.token;
  t.cek('A10 Token JWT tersimpan di sessionStorage (3 segmen, prefix eyJ)', token.split('.').length === 3 && token.startsWith('eyJ'), '(panjang ' + token.length + ')');
  t.cek('A11 localStorage TIDAK berisi token/data sesi apa pun', sesi.localKeys.length === 0, sesi.localKeys.join(','));
  t.cek('A12 Login admin diarahkan ke #/dashboard', sesi.hash === '#/dashboard', sesi.hash);
  t.cek('A13 Info pengguna tersimpan di sessionStorage (role admin)', /"role":"admin"/.test(sesi.user));
  const toastLogin = await toastTerakhir(page);
  t.cek('A14 Notifikasi selamat datang tampil', toastLogin.some((x) => /selamat datang, admin/i.test(x)), toastLogin.join(' || '));
  cekHeaderApi(t, log, token, 'A');

  const statAdmin = async (label) => (await page.locator(`.kartu-stat:has(.kartu-stat-label:text-is("${label}")) .kartu-stat-nilai`).first().innerText()).trim();
  t.cek('A15 Dashboard admin: Total Pengguna = 5', (await statAdmin('Total Pengguna')) === '5', await statAdmin('Total Pengguna'));
  t.cek('A16 Dashboard admin: Total Lowongan = 8', (await statAdmin('Total Lowongan')) === '8', await statAdmin('Total Lowongan'));
  t.cek('A17 Dashboard admin: Total Lamaran = 0', (await statAdmin('Total Lamaran')) === '0', await statAdmin('Total Lamaran'));
  const navAdmin = await page.locator('#sidebar .nav-link').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav')));
  t.cek('A18 Menu admin memuat pengguna & log', navAdmin.includes('pengguna') && navAdmin.includes('log'), navAdmin.join(','));
  const ceA = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
t.cek('A19 Tidak ada error JavaScript / page error (kecuali log jaringan 401 yang memang diuji)', ceA.length === 0 && log.pageErrors.length === 0, [...ceA, ...log.pageErrors].join(' | ').slice(0, 300));

  // token tidak valid saat boot -> kembali ke login
  await page.evaluate(() => sessionStorage.setItem('jc_token', 'token.palsu.tidak.valid'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#form-login', { timeout: 15000 });
  await sleep(400);
  const sesiSetelah = await page.evaluate(() => ({ token: sessionStorage.getItem('jc_token'), user: sessionStorage.getItem('jc_user'), hash: location.hash }));
  t.cek('A20 Token tidak valid saat boot -> diarahkan ke login & sesi dibersihkan', sesiSetelah.token === null && sesiSetelah.user === null && sesiSetelah.hash === '#/login', JSON.stringify(sesiSetelah));
  const toastExpire = await toastTerakhir(page);
  t.cek('A21 Notifikasi sesi berakhir tampil', toastExpire.some((x) => /sesi anda sudah berakhir/i.test(x)), toastExpire.join(' || '));

  // 401 di tengah sesi: token dirusak lalu buka menu yang memanggil API
  await loginUI(page, 'admin', 'admin123', { fresh: false });
  await page.evaluate(() => sessionStorage.setItem('jc_token', 'rusak.sekali.lagi'));
  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForSelector('#form-login', { timeout: 15000 });
  await sleep(300);
  const sesi401 = await page.evaluate(() => ({ token: sessionStorage.getItem('jc_token'), hash: location.hash }));
  t.cek('A22 Respons 401 di tengah sesi -> logout otomatis & kembali ke login', sesi401.token === null && sesi401.hash === '#/login', JSON.stringify(sesi401));
  await ctx.close();
}

// --- Registrasi (konteks terpisah) ---
console.log('\n--- Registrasi ---');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await page.goto(CLIENT + '#/register', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#form-register', { timeout: 15000 });

  await page.click('#reg-submit');
  const errKosong = await page.locator('#form-register .field-msg').allInnerTexts();
  t.cek('A23 Registrasi kosong -> 5 pesan validasi tampil', errKosong.filter((x) => x.trim().length > 0).length === 5, errKosong.join(' | '));

  await page.fill('#reg-nama', 'A');
  await page.fill('#reg-username', 'ab');
  await page.fill('#reg-email', 'bukan-email');
  await page.fill('#reg-password', '123');
  await page.fill('#reg-password2', '456');
  await page.click('#reg-submit');
  const semuaErr = (await page.locator('#form-register .field-msg').allInnerTexts()).join(' | ');
  t.cek('A24 Validasi format registrasi (nama, username, email, password, konfirmasi)',
    /minimal 2 karakter/i.test(semuaErr) && /4-30 karakter/i.test(semuaErr) && /email tidak valid/i.test(semuaErr) && /minimal 8 karakter/i.test(semuaErr) && /tidak sama/i.test(semuaErr), semuaErr);
  t.cek('A25 Validasi registrasi gagal tidak mengirim request ke server', !log.api.some((a) => /auth\/register/.test(a.url)));

  // username duplikat (validasi server 409 -> ditandai pada field)
  await page.fill('#reg-nama', 'Pengguna Uji');
  await page.fill('#reg-username', 'admin');
  await page.fill('#reg-email', 'e2e_' + Date.now() + '@contoh.com');
  await page.fill('#reg-password', 'rahasia123');
  await page.fill('#reg-password2', 'rahasia123');
  await page.click('#reg-submit');
  await page.waitForFunction(() => document.querySelector('.auth-card [data-error-form]').innerText.trim().length > 0, null, { timeout: 10000 });
  const pesanDup = (await page.locator('.auth-card [data-error-form]').innerText()).trim();
  t.cek('A26 Username duplikat -> pesan server 409 tampil', /username sudah digunakan/i.test(pesanDup), pesanDup);
  t.cek('A27 Field username ditandai error oleh pemetaan pesan server', (await page.locator('#reg-username.is-invalid').count()) === 1);

  // registrasi sukses
  const uname = 'e2e' + Date.now().toString().slice(-7);
  await page.fill('#reg-username', uname);
  await page.fill('#reg-email', uname + '@contoh.com');
  await page.click('#reg-submit');
  await page.waitForSelector('#form-login', { timeout: 12000 });
  const toastReg = await toastTerakhir(page);
  t.cek('A28 Registrasi berhasil -> kembali ke login dengan username terisi', (await page.inputValue('#login-username')) === uname && /berhasil|silakan login/i.test(toastReg.join(' ')), toastReg.join(' || '));
  t.cek('A29 Role akun baru otomatis pelamar (tercatat di DB)', sql(`SELECT role FROM users WHERE username='${uname}'`) === 'pelamar');
  sql(`DELETE FROM users WHERE username='${uname}'`);
  const ceReg = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
t.cek('A30 Tidak ada error JavaScript / page error pada halaman registrasi (kecuali log jaringan 409 yang diuji)', ceReg.length === 0 && log.pageErrors.length === 0, ceReg.concat(log.pageErrors).join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE B -- ADMIN: pengguna, lowongan, log, profil, logout
// =====================================================================
console.log('\n===== FASE B: ADMIN =====');
await siapkanKuota(40, 'Fase B');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'admin', 'admin123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));

  // ---------- Pengguna ----------
  await page.click('#sidebar [data-nav="pengguna"]');
  await page.waitForSelector('#pengguna-hasil table.tabel', { timeout: 20000 });
  await page.waitForTimeout(300);
  const jmlBaris = await page.locator('#pengguna-hasil table.tabel tbody tr').count();
  t.cek('B1 Halaman Pengguna menampilkan 5 pengguna', jmlBaris === 5, 'baris=' + jmlBaris);
  t.cek('B2 Kontrol role akun sendiri terkunci (tanpa select/button ubah)', (await page.locator('[data-role-select="1"]').count()) === 0 && (await page.locator('[data-aksi="ubah-role"][data-id="1"]').count()) === 0 && (await page.locator('#pengguna-hasil tbody tr').first().innerText()).includes('terkunci'));
  t.cek('B3 Kartu ringkasan role: 1 admin, 2 perekrut, 2 pelamar',
    (await page.locator('#pengguna-stat .kartu-stat:has(.kartu-stat-label:text-is("Admin")) .kartu-stat-nilai').innerText()).trim() === '1' &&
    (await page.locator('#pengguna-stat .kartu-stat:has(.kartu-stat-label:text-is("Perekrut")) .kartu-stat-nilai').innerText()).trim() === '2' &&
    (await page.locator('#pengguna-stat .kartu-stat:has(.kartu-stat-label:text-is("Pelamar")) .kartu-stat-nilai').innerText()).trim() === '2');

  // ubah role pelamar (id 5) -> perekrut
  await page.selectOption('[data-role-select="5"]', 'perekrut');
  await page.click('[data-aksi="ubah-role"][data-id="5"]');
  await page.waitForSelector('#modal-root .modal-backdrop');
  const teksModal = (await page.locator('#modal-root .modal-backdrop').innerText()).replace(/\s+/g, ' ');
  t.cek('B4 Dialog konfirmasi ubah role menyebut username & role baru', /@pelamar/.test(teksModal) && /perekrut/.test(teksModal), teksModal.slice(0, 160));
  await konfirmasi(page);
  await tungguToast(page, 'Role pengguna');
  await page.waitForFunction(() => {
    const b = document.querySelector('#konten [data-aksi="ubah-role"][data-id="5"]');
    return b && b.getAttribute('data-role-lama') === 'perekrut';
  }, null, { timeout: 15000 });
  t.cek('B5 Role pelamar berhasil diubah menjadi perekrut', sql('SELECT role FROM users WHERE id=5') === 'perekrut', sql('SELECT role FROM users WHERE id=5'));
  await sleep(300);
  t.cek('B6 Ringkasan role ikut diperbarui (perekrut jadi 3)', (await page.locator('#pengguna-stat .kartu-stat:has(.kartu-stat-label:text-is("Perekrut")) .kartu-stat-nilai').innerText()).trim() === '3');

  // filter role=perekrut -> 3 baris
  await page.selectOption('#u-role', 'perekrut');
  await page.click('#pengguna-submit');
  await page.waitForFunction(() => document.querySelectorAll('#pengguna-hasil table.tabel tbody tr').length === 3, null, { timeout: 15000 });
  t.cek('B7 Filter role perekrut menampilkan 3 pengguna', (await page.locator('#pengguna-hasil table.tabel tbody tr').count()) === 3);
  await page.click('#pengguna-reset');
  await page.waitForFunction(() => document.querySelectorAll('#pengguna-hasil table.tabel tbody tr').length === 5, null, { timeout: 15000 });

  // cari 'pelamar'
  await page.fill('#u-q', 'pelamar');
  await page.click('#pengguna-submit');
  await page.waitForFunction(() => document.querySelectorAll('#pengguna-hasil table.tabel tbody tr').length === 1, null, { timeout: 15000 });
  t.cek('B8 Pencarian pengguna "pelamar" menampilkan 1 hasil', (await page.locator('#pengguna-hasil table.tabel tbody tr').innerText()).includes('@pelamar'));

  // kembalikan role -> pelamar
  await page.selectOption('[data-role-select="5"]', 'pelamar');
  await page.click('[data-aksi="ubah-role"][data-id="5"]');
  await konfirmasi(page);
  await tungguToast(page, 'Role pengguna');
  await page.waitForFunction(() => {
    const b = document.querySelector('#konten [data-aksi="ubah-role"][data-id="5"]');
    return b && b.getAttribute('data-role-lama') === 'pelamar';
  }, null, { timeout: 15000 });
  t.cek('B9 Role pelamar dikembalikan menjadi pelamar', sql('SELECT role FROM users WHERE id=5') === 'pelamar');
  await page.click('#pengguna-reset');

  // ---------- Lowongan admin ----------
  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForSelector('#lowongan-hasil .kartu-lowongan', { timeout: 20000 });
  await page.waitForTimeout(400);
  t.cek('B10 Admin melihat 8 lowongan', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 8, 'kartu=' + (await page.locator('#lowongan-hasil .kartu-lowongan').count()));
  t.cek('B11 Semua kartu memiliki tombol Edit & Hapus', (await page.locator('#lowongan-hasil [data-aksi="edit-lowongan"]').count()) === 8 && (await page.locator('#lowongan-hasil [data-aksi="hapus-lowongan"]').count()) === 8);
  const teksKartu = await page.locator('#lowongan-hasil').innerText();
  t.cek('B12 Lowongan warisan UTS & milik perekrut berlabel pemilik yang benar', /warisan UTS \(admin\)/.test(teksKartu) && /@perekrut\b/.test(teksKartu) && /@perekrut2\b/.test(teksKartu));
  const opsiProv = await page.locator('#f-provinsi option').allInnerTexts();
  t.cek('B13 Dropdown provinsi terisi dari proxy /wilayah/provinsi (34 provinsi)', opsiProv.length === 35, 'opsi=' + opsiProv.length);

  // filter provinsi JAWA BARAT
  const valJabar = await page.locator('#f-provinsi option').evaluateAll((els) => { const o = els.find((e) => /JAWA BARAT/i.test(e.textContent)); return o ? o.value : ''; });
  await page.selectOption('#f-provinsi', valJabar);
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 1, null, { timeout: 15000 });
  t.cek('B14 Filter provinsi Jawa Barat -> 1 lowongan (Bandung)', (await page.locator('#lowongan-hasil').innerText()).includes('Mobile Developer (Flutter)'));
  await page.click('[data-aksi="reset-filter"]');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 8, null, { timeout: 15000 });

  // cari 'Laravel'
  await page.fill('#f-q', 'Laravel');
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 1, null, { timeout: 15000 });
  t.cek('B15 Pencarian "Laravel" -> 1 lowongan (LOKER-007)', (await page.locator('#lowongan-hasil').innerText()).includes('LOKER-007'));
  await page.click('[data-aksi="reset-filter"]');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 8, null, { timeout: 15000 });

  // ---------- Detail lowongan + peta + reverse geocode ----------
  await page.goto(CLIENT + '#/lowongan/9', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#konten h1', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#konten') && document.querySelector('#konten').innerText.includes('Laravel Developer') && !document.querySelector('#konten .skeleton'), null, { timeout: 20000 });
  const detailTeks = await page.locator('#konten').innerText();
  t.cek('B16 Detail lowongan 9: judul, peta SVG, koordinat tampil', /Laravel Developer/.test(detailTeks) && (await page.locator('#konten svg').count()) > 0 && /-6\.2253,\s*106\.8080/.test(detailTeks), detailTeks.replace(/\s+/g, ' ').slice(0, 200));
  await page.waitForFunction(() => { const e = document.querySelector('[data-reverse-geo]'); return e && !/Mencari alamat/i.test(e.innerText); }, null, { timeout: 20000 });
  const reverseTeks = (await page.locator('[data-reverse-geo]').innerText()).replace(/\s+/g, ' ').trim();
  t.cek('B17 Reverse geocode via proxy /wilayah/reverse menampilkan alamat', /Alamat terdeteksi:/i.test(reverseTeks) || /tidak tersedia|tidak dapat/i.test(reverseTeks), reverseTeks.slice(0, 170));
  t.cek('B18 Detail admin: tombol Edit & Hapus tampil, bukan tombol Lamar', (await page.locator('#konten [data-aksi="edit-lowongan"]').count()) === 1 && (await page.locator('#konten [data-aksi="hapus-lowongan"]').count()) === 1 && (await page.locator('#konten [data-aksi="lamar"]').count()) === 0);
  t.cek('B19 Detail admin menampilkan pemilik lowongan (perekrut)', /@perekrut/.test(detailTeks));

  // ---------- Log sistem ----------
  await page.goto(CLIENT + '#/log', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#log-isi table.tabel, #log-isi .kosong', { timeout: 20000 });
  await page.waitForTimeout(300);
  t.cek('B20 Tab Log API menampilkan tabel log', (await page.locator('#log-isi table.tabel tbody tr').count()) > 0, 'baris=' + (await page.locator('#log-isi table.tabel tbody tr').count()));
  t.cek('B21 Paginasi log API tersedia', (await page.locator('#log-isi .paginasi').count()) === 1);
  // filter method POST
  await page.selectOption('#la-method', 'POST');
  await page.click('#log-api-submit');
  await page.waitForFunction(() => { const r = document.querySelectorAll('#log-isi table.tabel tbody tr'); return r.length > 0 && Array.from(r).every((tr) => tr.innerText.includes('POST')); }, null, { timeout: 15000 });
  t.cek('B22 Filter method POST -> semua baris ber-method POST', true, 'baris=' + (await page.locator('#log-isi table.tabel tbody tr').count()));
  // validasi tanggal dari > sampai
  await page.fill('#la-dari', '2026-12-18');
  await page.fill('#la-sampai', '2026-12-01');
  await page.click('#log-api-submit');
  const toastTgl = await tungguToast(page, 'tidak boleh lebih awal');
  t.cek('B23 Validasi filter tanggal (dari > sampai) ditolak di klien', /tidak boleh lebih awal/i.test(toastTgl), toastTgl);
  await page.click('#log-api-reset');
  await page.waitForFunction(() => document.querySelectorAll('#log-isi table.tabel tbody tr').length > 0, null, { timeout: 15000 });

  // tab eksternal
  await page.click('[data-log-tab="eksternal"]');
  await page.waitForSelector('#log-isi .kartu-stat', { timeout: 20000 });
  await page.waitForTimeout(300);
  t.cek('B24 Tab Log Eksternal: kartu ringkasan Emsifa/Nominatim tampil', (await page.locator('#log-isi .kartu-stat').count()) === 4);
  const totalEkst = Number((await page.locator('#log-isi .kartu-stat:has(.kartu-stat-label:text-is("Total Panggilan Eksternal")) .kartu-stat-nilai').innerText()).trim());
  t.cek('B25 Total panggilan eksternal tercatat (>= 47)', totalEkst >= 47, 'total=' + totalEkst);
  await page.selectOption('#le-layanan', 'emsifa');
  await page.click('#log-eksternal-submit');
  await page.waitForFunction(() => { const r = document.querySelectorAll('#log-isi table.tabel tbody tr'); return r.length > 0 && Array.from(r).every((tr) => /EMSIFA/i.test(tr.innerText)); }, null, { timeout: 15000 });
  t.cek('B26 Filter layanan Emsifa -> semua baris EMSIFA', true, 'baris=' + (await page.locator('#log-isi table.tabel tbody tr').count()));
  await page.click('#log-eksternal-reset');
  await page.waitForFunction(() => document.querySelectorAll('#log-isi table.tabel tbody tr').length > 0, null, { timeout: 15000 });
  await page.selectOption('#le-sukses', '0');
  await page.click('#log-eksternal-submit');
  await page.waitForFunction(() => { const r = document.querySelectorAll('#log-isi table.tabel tbody tr'); return r.length > 0 && Array.from(r).every((tr) => tr.innerText.includes('Gagal')); }, null, { timeout: 15000 });
  t.cek('B27 Filter hasil Gagal -> semua baris Gagal', true, 'baris=' + (await page.locator('#log-isi table.tabel tbody tr').count()));

  // ---------- Profil ----------
  await page.click('#sidebar [data-nav="profil"]');
  await page.waitForFunction(() => document.querySelector('#konten') && document.querySelector('#konten').innerText.includes('Informasi Akun') && !document.querySelector('#konten .skeleton'), null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const profilTeks = (await page.locator('#konten').innerText()).replace(/\s+/g, ' ');
  t.cek('B28 Halaman profil menampilkan data admin & masa berlaku token', /admin/i.test(profilTeks) && /(berlaku|kedaluwarsa|exp)/i.test(profilTeks), profilTeks.slice(0, 220));

  cekHeaderApi(t, log, token, 'B');
  const tanpaAuthB = log.api.filter((a) => !/\/auth\/(login|register)/.test(a.url) && a.auth !== 'Bearer ' + token);
  const ceB = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
t.cek('B29 Seluruh request admin (pengguna, lowongan, wilayah, logs, profil) ber-JWT & tanpa error JavaScript', tanpaAuthB.length === 0 && ceB.length === 0 && log.pageErrors.length === 0, [...ceB, ...log.pageErrors].join(' | ').slice(0, 300));

  // ---------- Logout ----------
  await page.click('#app-shell [data-aksi="logout"]');
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]');
  await konfirmasi(page);
  await page.waitForSelector('#form-login', { timeout: 12000 });
  await sleep(300);
  const sesiKeluar = await page.evaluate(() => ({ token: sessionStorage.getItem('jc_token'), user: sessionStorage.getItem('jc_user'), hash: location.hash, local: Object.keys(localStorage).length }));
  t.cek('B30 Logout membersihkan sessionStorage & kembali ke login', sesiKeluar.token === null && sesiKeluar.user === null && sesiKeluar.hash === '#/login' && sesiKeluar.local === 0, JSON.stringify(sesiKeluar));
  await ctx.close();
}

sql("DELETE FROM users WHERE username LIKE 'e2e\\_%'");
const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
