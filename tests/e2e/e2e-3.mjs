import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bukaBrowser, konteksBaru, loginUI, siapkanKuota, tracker, sql, sleep, CLIENT, tungguToast, toastTerakhir, konfirmasi, tungguSelesai, cekHeaderApi, fieldMsg, UPLOAD_DIR, STATE_FILE, TMP } from './lib.mjs';

const state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
const ID_LOW = state.idLowongan, ID_LAM = state.idLamaran;
const t = tracker();
const browser = await bukaBrowser();
const jumlahUpload = () => (existsSync(UPLOAD_DIR) ? readdirSync(UPLOAD_DIR).filter((n) => n !== '.htaccess').length : 0);
const stat = async (page, label) => (await page.locator(`.kartu-stat:has(.kartu-stat-label:text-is("${label}")) .kartu-stat-nilai`).first().innerText()).trim();

console.log(`\nState: lowongan uji id=${ID_LOW}, lamaran uji id=${ID_LAM}`);
if (!sql('SELECT COUNT(*) FROM lowongan WHERE id=' + ID_LOW) || Number(sql('SELECT COUNT(*) FROM lowongan WHERE id=' + ID_LOW)) !== 1) {
  console.log('Data uji lowongan tidak ditemukan. Jalankan e2e-2.mjs terlebih dahulu.');
  process.exit(2);
}

// =====================================================================
// FASE E -- PEREKRUT: lihat & proses lamaran masuk, unduh CV
// =====================================================================
console.log('\n===== FASE E: PEREKRUT (proses lamaran) =====');
await siapkanKuota(60, 'Fase E');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'perekrut', 'perekrut123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  t.cek('E1 Dashboard perekrut: Lowongan Saya = 2, Lamaran Masuk = 1, Menunggu Ditinjau = 1, Diterima = 0',
    (await stat(page, 'Lowongan Saya')) === '2' && (await stat(page, 'Lamaran Masuk')) === '1' && (await stat(page, 'Menunggu Ditinjau')) === '1' && (await stat(page, 'Diterima')) === '0',
    `${await stat(page, 'Lowongan Saya')}/${await stat(page, 'Lamaran Masuk')}/${await stat(page, 'Menunggu Ditinjau')}/${await stat(page, 'Diterima')}`);

  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`, { timeout: 20000 });
  await page.waitForTimeout(300);
  const kartu = page.locator(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`);
  const teks = (await kartu.innerText()).replace(/\s+/g, ' ');
  t.cek('E2 Kartu lamaran menampilkan identitas pelamar (Budi Pelamar, @pelamar, email), posisi & status Menunggu',
    /Budi Pelamar/.test(teks) && /@pelamar/.test(teks) && /pelamar@jobconnect\.local/.test(teks) && /Quality Engineer E2E \(Edit\)/.test(teks) && /Menunggu/.test(teks), teks.slice(0, 180));
  t.cek('E3 Perekrut punya select status + tombol Simpan Status, tanpa tombol Hapus', (await kartu.locator(`[data-status-select="${ID_LAM}"]`).count()) === 1 && (await kartu.locator(`[data-aksi="ubah-status"][data-id="${ID_LAM}"]`).count()) === 1 && (await kartu.locator('[data-aksi="hapus-lamaran"]').count()) === 0);

  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), kartu.locator('[data-aksi="unduh-cv"]').click()]);
  const pUnduh = join(TMP, 'unduh_perekrut.pdf');
  await dl.saveAs(pUnduh);
  const isi = readFileSync(pUnduh);
  t.cek('E4 Perekrut mengunduh CV pelamar (file PDF valid, nama sesuai)', /^CV_Budi_Pelamar_E2E-LKR-01\.pdf$/.test(dl.suggestedFilename()) && isi.slice(0, 5).toString() === '%PDF-', dl.suggestedFilename() + ' (' + isi.length + ' byte)');
  await tungguToast(page, 'CV berhasil diunduh');

  // ubah status -> Diproses
  await page.selectOption(`[data-status-select="${ID_LAM}"]`, 'Diproses');
  await page.click(`[data-aksi="ubah-status"][data-id="${ID_LAM}"]`);
  const toastStatus = await tungguToast(page, 'status lamaran diperbarui');
  t.cek('E5 Simpan status Diproses -> notifikasi "Status lamaran diperbarui"', /status lamaran diperbarui/i.test(toastStatus), toastStatus);
  await page.waitForFunction((id) => {
    const b = document.querySelector(`[data-kartu-lamaran="${id}"] [data-badge-status]`);
    return b && /Diproses/.test(b.innerText) && !document.querySelector('#lamaran-hasil .skeleton');
  }, ID_LAM, { timeout: 15000 });
  t.cek('E6 Badge status pada kartu berubah menjadi Diproses & DB ikut berubah', sql('SELECT status FROM lamaran WHERE id=' + ID_LAM) === 'Diproses', sql('SELECT status FROM lamaran WHERE id=' + ID_LAM));

  // filter status Menunggu -> kosong, lalu reset
  await page.selectOption('#l-status', 'Menunggu');
  await page.waitForSelector('#lamaran-hasil .kosong', { timeout: 15000 });
  t.cek('E7 Filter status Menunggu -> empty state yang jelas + tombol reset', /Tidak ada lamaran berstatus Menunggu/i.test(await page.locator('#lamaran-hasil').innerText()), (await page.locator('#lamaran-hasil').innerText()).replace(/\s+/g, ' ').slice(0, 120));
  await page.click('[data-aksi-kosong="reset-status"]');
  await page.waitForSelector(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`, { timeout: 15000 });
  await page.selectOption('#l-status', 'Diproses');
  await page.waitForFunction((id) => {
    const k = document.querySelectorAll('#lamaran-hasil [data-kartu-lamaran]');
    return k.length === 1 && k[0].getAttribute('data-kartu-lamaran') === String(id) && /Diproses/.test(k[0].innerText) && !document.querySelector('#lamaran-hasil .skeleton');
  }, ID_LAM, { timeout: 15000 });
  t.cek('E8 Filter status Diproses -> 1 kartu (lamaran uji)', true);

  cekHeaderApi(t, log, token, 'E');
  const ce = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('E9 Tidak ada error JavaScript pada alur perekrut memproses lamaran', ce.length === 0 && log.pageErrors.length === 0, [...ce, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE F -- PELAMAR: melihat status Diproses, tidak bisa tarik, proteksi halaman admin
// =====================================================================
console.log('\n===== FASE F: PELAMAR (pantau status & hak akses) =====');
await siapkanKuota(35, 'Fase F');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'pelamar', 'pelamar123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  const kartuTerkirim = (await page.locator('.kartu-stat:has(.kartu-stat-label:text-is("Lamaran Terkirim"))').first().innerText()).replace(/\s+/g, ' ');
  t.cek('F1 Dashboard pelamar: Lamaran Terkirim = 1 dengan keterangan "1 sedang diproses", Menunggu = 0', (await stat(page, 'Lamaran Terkirim')) === '1' && /1 sedang diproses/.test(kartuTerkirim) && (await stat(page, 'Menunggu')) === '0', kartuTerkirim.slice(0, 130));

  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`, { timeout: 20000 });
  await page.waitForTimeout(300);
  const kartu = page.locator(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`);
  const teks = (await kartu.innerText()).replace(/\s+/g, ' ');
  t.cek('F2 Pelamar melihat status terbaru "Diproses" pada kartunya', /Diproses/.test(teks) && /Quality Engineer E2E \(Edit\)/.test(teks), teks.slice(0, 140));
  t.cek('F3 Tombol Tarik Lamaran hilang saat status Diproses (hanya informasi tidak dapat ditarik)', (await kartu.locator('[data-aksi="tarik-lamaran"]').count()) === 0 && /tidak dapat ditarik/i.test(teks));
  t.cek('F4 Pelamar tetap dapat mengunduh CV-nya sendiri', (await kartu.locator('[data-aksi="unduh-cv"]').count()) === 1 && (await kartu.locator('[data-aksi="ubah-status"]').count()) === 0);

  // proteksi halaman khusus admin di sisi klien
  await page.evaluate(() => { window.location.hash = '#/pengguna'; });
  await tungguToast(page, 'Akses ditolak');
  await page.waitForFunction(() => location.hash === '#/dashboard');
  await tungguSelesai(page);
  t.cek('F5 Pelamar membuka #/pengguna -> ditolak & dialihkan ke dashboard', (await page.evaluate(() => location.hash)) === '#/dashboard' && (await page.locator('#konten').innerText()).includes('Halo, Budi Pelamar'));
  await page.evaluate(() => { window.location.hash = '#/log'; });
  await tungguToast(page, 'Akses ditolak');
  await page.waitForFunction(() => location.hash === '#/dashboard');
  await tungguSelesai(page);
  t.cek('F6 Pelamar membuka #/log -> ditolak & dialihkan ke dashboard', (await page.evaluate(() => location.hash)) === '#/dashboard');

  // proteksi sisi server (RBAC) untuk token pelamar
  await page.evaluate((id) => { window.__lamId = id; }, ID_LAM);
  const rbac = await page.evaluate(async () => {
    const coba = async (path, opsi) => { try { await JC.api.request(path, opsi); return 200; } catch (e) { return e.status; } };
    return {
      logs: await coba('/logs'),
      logEkst: await coba('/logs/eksternal'),
      users: await coba('/users'),
      ubahRole: await coba('/users/5', { method: 'PATCH', body: { role: 'admin' } }),
      hapusLamaran: await coba('/lamaran/' + (window.__lamId || 0), { method: 'DELETE' })
    };
  });
  t.cek('F7 Backend menolak (403) pelamar: /logs, /logs/eksternal, /users, PATCH /users/{id}, DELETE /lamaran/{id}', rbac.logs === 403 && rbac.logEkst === 403 && rbac.users === 403 && rbac.ubahRole === 403 && rbac.hapusLamaran === 403, JSON.stringify(rbac));
  t.cek('F8 Role pelamar di DB tetap pelamar setelah percobaan PATCH', sql('SELECT role FROM users WHERE id=5') === 'pelamar');
  t.cek('F9 Status lamaran tetap Diproses setelah percobaan akses tidak sah', sql('SELECT status FROM lamaran WHERE id=' + ID_LAM) === 'Diproses');

  cekHeaderApi(t, log, token, 'F');
  const ce = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('F10 Tidak ada error JavaScript pada alur pelamar memantau status', ce.length === 0 && log.pageErrors.length === 0, [...ce, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE G -- ADMIN: ubah status lamaran -> Diterima, lalu hapus lamaran
// =====================================================================
console.log('\n===== FASE G: ADMIN (kelola lamaran) =====');
await siapkanKuota(30, 'Fase G');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'admin', 'admin123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  const kartuStat = (await page.locator('.kartu-stat:has(.kartu-stat-label:text-is("Total Lamaran"))').first().innerText()).replace(/\s+/g, ' ');
  t.cek('G1 Dashboard admin: Total Lamaran = 1 setelah ada lamaran masuk', /Total Lamaran 1\b/.test(kartuStat), kartuStat.slice(0, 80));

  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`, { timeout: 20000 });
  await page.waitForTimeout(300);
  const kartu = page.locator(`#lamaran-hasil [data-kartu-lamaran="${ID_LAM}"]`);
  t.cek('G2 Admin melihat semua lamaran: select status, tombol Simpan Status, dan tombol Hapus', (await kartu.locator(`[data-status-select="${ID_LAM}"]`).count()) === 1 && (await kartu.locator('[data-aksi="ubah-status"]').count()) === 1 && (await kartu.locator(`[data-aksi="hapus-lamaran"][data-id="${ID_LAM}"]`).count()) === 1);

  await page.selectOption(`[data-status-select="${ID_LAM}"]`, 'Diterima');
  await page.click(`[data-aksi="ubah-status"][data-id="${ID_LAM}"]`);
  await tungguToast(page, 'status lamaran diperbarui');
  await page.waitForFunction((id) => {
    const b = document.querySelector(`[data-kartu-lamaran="${id}"] [data-badge-status]`);
    return b && /Diterima/.test(b.innerText) && !document.querySelector('#lamaran-hasil .skeleton');
  }, ID_LAM, { timeout: 15000 });
  t.cek('G3 Admin mengubah status lamaran menjadi Diterima', sql('SELECT status FROM lamaran WHERE id=' + ID_LAM) === 'Diterima', sql('SELECT status FROM lamaran WHERE id=' + ID_LAM));
  await tungguToast(page, 'status lamaran diperbarui');

  await page.click(`[data-aksi="hapus-lamaran"][data-id="${ID_LAM}"]`);
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]');
  t.cek('G4 Dialog konfirmasi hapus lamaran menyebut nama pelamar', /Budi Pelamar/.test(await page.locator('#modal-root .modal-backdrop').innerText()));
  await konfirmasi(page);
  const toastHapus = await tungguToast(page, 'lamaran dihapus');
  await page.waitForSelector('#lamaran-hasil .kosong', { timeout: 15000 });
  t.cek('G5 Hapus lamaran berhasil -> toast, empty state, DB 0 lamaran, file CV terhapus', /lamaran dihapus/i.test(toastHapus) && sql('SELECT COUNT(*) FROM lamaran') === '0' && jumlahUpload() === 0, JSON.stringify({ db: sql('SELECT COUNT(*) FROM lamaran'), upload: jumlahUpload(), toast: toastHapus }));

  cekHeaderApi(t, log, token, 'G');
  const ce = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('G6 Tidak ada error JavaScript pada alur admin mengelola lamaran', ce.length === 0 && log.pageErrors.length === 0, [...ce, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE H -- PEREKRUT: hapus lowongan uji (bersih-bersih data uji)
// =====================================================================
console.log('\n===== FASE H: PEREKRUT (hapus lowongan uji) =====');
await siapkanKuota(30, 'Fase H');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'perekrut', 'perekrut123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 2, null, { timeout: 20000 });
  t.cek('H1 Daftar lowongan perekrut menampilkan 2 lowongan miliknya', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 2);
  const kartu = page.locator('#lowongan-hasil .kartu-lowongan', { hasText: 'E2E-LKR-01' });
  await kartu.locator('[data-aksi="hapus-lowongan"]').click();
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]');
  const teksModal = (await page.locator('#modal-root .modal-backdrop').innerText()).replace(/\s+/g, ' ');
  t.cek('H2 Dialog konfirmasi hapus lowongan menjelaskan dampak pada lamaran & CV', /Quality Engineer E2E \(Edit\)/.test(teksModal) && /CV/i.test(teksModal), teksModal.slice(0, 150));
  await konfirmasi(page);
  const toastHapusLow = await tungguToast(page, 'data lowongan dihapus');
  await page.waitForFunction(() => { const k = document.querySelectorAll('#lowongan-hasil .kartu-lowongan'); return k.length === 1 && k[0].innerText.includes('Laravel Developer'); }, null, { timeout: 20000 });
  t.cek('H3 Hapus lowongan berhasil -> toast, daftar tinggal 1 lowongan, DB kembali 8 lowongan', /data lowongan dihapus/i.test(toastHapusLow) && sql('SELECT COUNT(*) FROM lowongan') === '8' && sql('SELECT COUNT(*) FROM lowongan WHERE id=' + ID_LOW) === '0');
  t.cek('H4 Setelah lowongan uji dihapus, tidak ada lamaran / file CV tersisa', sql('SELECT COUNT(*) FROM lamaran') === '0' && jumlahUpload() === 0);

  // lowongan milik perekrut lain tidak boleh dihapus lewat UI (Cakupan semua): tidak ada tombol
  await page.selectOption('#f-milik', '0');
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 8, null, { timeout: 15000 });
  const kartuOrangLain = page.locator('#lowongan-hasil .kartu-lowongan', { hasText: 'Mobile Developer (Flutter)' });
  t.cek('H5 Lowongan milik perekrut lain tidak memiliki tombol Edit/Hapus pada Cakupan "Semua lowongan"', (await kartuOrangLain.locator('[data-aksi="edit-lowongan"]').count()) === 0 && (await kartuOrangLain.locator('[data-aksi="hapus-lowongan"]').count()) === 0);
  await kartuOrangLain.locator('a.btn[href^="#/lowongan/"]').click();
  await page.waitForFunction(() => { const k = document.querySelector('#konten'); return k && k.innerText.includes('Mobile Developer (Flutter)') && !k.querySelector('.skeleton'); }, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  t.cek('H6 Detail lowongan milik perekrut lain: hanya baca (tanpa tombol kelola) + pesan penjelasan', (await page.locator('#konten [data-aksi="edit-lowongan"]').count()) === 0 && (await page.locator('#konten [data-aksi="hapus-lowongan"]').count()) === 0 && /milik perekrut lain/i.test(await page.locator('#konten').innerText()));

  cekHeaderApi(t, log, token, 'H');
  const ce = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('H7 Tidak ada error JavaScript pada alur hapus lowongan', ce.length === 0 && log.pageErrors.length === 0, [...ce, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE I -- ADMIN: tambah, edit, hapus lowongan sendiri (tanpa koordinat/wilayah)
// =====================================================================
console.log('\n===== FASE I: ADMIN (CRUD lowongan, field opsional) =====');
await siapkanKuota(35, 'Fase I');
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'admin', 'admin123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 8, null, { timeout: 20000 });
  await page.click('#lowongan-kepala [data-aksi="tambah-lowongan"]');
  await page.waitForSelector('#form-lowongan', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#fl-provinsi option').length > 30, null, { timeout: 15000 });
  await page.fill('#fl-kode', 'E2E-ADM-01');
  await page.selectOption('#fl-tipe', 'Kontrak');
  await page.fill('#fl-posisi', 'Staf Administrasi E2E');
  await page.fill('#fl-perusahaan', 'PT Uji Admin');
  await page.fill('#fl-lokasi', 'Jakarta Pusat');
  // deskripsi, persyaratan, alamat, provinsi, kabupaten, koordinat sengaja dikosongkan
  await page.click('#fl-submit');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 20000 });
  const ts = await tungguToast(page, 'data lowongan ditambahkan');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 9, null, { timeout: 20000 });
  const kartu = page.locator('#lowongan-hasil .kartu-lowongan', { hasText: 'E2E-ADM-01' });
  const idAdm = Number(await kartu.locator('[data-aksi="edit-lowongan"]').getAttribute('data-id'));
  const dbBaru = sql("SELECT CONCAT_WS('|', user_id, IFNULL(provinsi_id,'NULL'), IF(latitude IS NULL,'NULL','ADA'), IFNULL(deskripsi,'NULL'), tipe) FROM lowongan WHERE kode_lowongan='E2E-ADM-01'");
  t.cek('I1 Admin menambah lowongan dengan field opsional kosong (laravel validasi server): tersimpan & tampil 9 kartu', /data lowongan ditambahkan/i.test(ts) && idAdm > 0 && dbBaru === '1|NULL|NULL|NULL|Kontrak', `id=${idAdm} db=${dbBaru}`);
  t.cek('I2 Kartu lowongan tanpa koordinat tetap tampil normal (tanpa peta di daftar)', /Staf Administrasi E2E/.test(await kartu.innerText()) && (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 9);

  // edit
  await kartu.locator('[data-aksi="edit-lowongan"]').click();
  await page.waitForSelector('#form-lowongan[data-mode="edit"]', { timeout: 10000 });
  t.cek('I3 Form edit memuat data lowongan tanpa wilayah/koordinat', (await page.inputValue('#fl-posisi')) === 'Staf Administrasi E2E' && (await page.inputValue('#fl-kode')) === 'E2E-ADM-01' && (await page.inputValue('#fl-lat')) === '' && (await page.inputValue('#fl-provinsi')) === '');
  await page.fill('#fl-posisi', 'Staf Administrasi E2E (Edit)');
  await page.fill('#fl-deskripsi', 'Mengelola arsip dan administrasi kantor.');
  await page.click('#fl-submit');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 20000 });
  await tungguToast(page, 'data lowongan diubah');
  await page.waitForFunction(() => document.querySelector('#lowongan-hasil') && document.querySelector('#lowongan-hasil').innerText.includes('Staf Administrasi E2E (Edit)'), null, { timeout: 20000 });
  t.cek('I4 Admin mengubah lowongan via form edit (PUT) -> data di DB diperbarui tanpa mengubah field lain', sql(`SELECT CONCAT_WS('|', posisi, IFNULL(deskripsi,'-'), tipe, IF(latitude IS NULL,'NULL','ADA')) FROM lowongan WHERE id=${idAdm}`) === 'Staf Administrasi E2E (Edit)|Mengelola arsip dan administrasi kantor.|Kontrak|NULL');

  // hapus
  const kartuEdit = page.locator('#lowongan-hasil .kartu-lowongan', { hasText: 'E2E-ADM-01' });
  await kartuEdit.locator('[data-aksi="hapus-lowongan"]').click();
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]');
  await konfirmasi(page);
  await tungguToast(page, 'data lowongan dihapus');
  await page.waitForFunction(() => { const k = document.querySelectorAll('#lowongan-hasil .kartu-lowongan'); return k.length === 8 && !Array.from(k).some((x) => /E2E-ADM-01/.test(x.innerText)); }, null, { timeout: 20000 });
  t.cek('I5 Admin menghapus lowongan -> daftar & DB kembali 8 lowongan', sql('SELECT COUNT(*) FROM lowongan') === '8' && sql('SELECT COUNT(*) FROM lowongan WHERE id=' + idAdm) === '0');

  cekHeaderApi(t, log, token, 'I');
  const ce = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('I6 Tidak ada error JavaScript pada alur CRUD admin', ce.length === 0 && log.pageErrors.length === 0, [...ce, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE J -- VERIFIKASI AKHIR: data asli UTS utuh
// =====================================================================
console.log('\n===== FASE J: VERIFIKASI DATA AKHIR =====');
sql("DELETE FROM users WHERE username LIKE 'e2e\\_%'");
const ringkasUser = sql("SELECT GROUP_CONCAT(CONCAT(id,':',username,':',role) ORDER BY id SEPARATOR ', ') FROM users");
const ringkasLow = sql("SELECT GROUP_CONCAT(CONCAT(id,':',kode_lowongan,':',IFNULL(user_id,'NULL')) ORDER BY id SEPARATOR ', ') FROM lowongan");
t.cek('J1 Baseline pengguna utuh: 5 akun dengan role semula', ringkasUser === '1:admin:admin, 2:laela:pelamar, 3:perekrut:perekrut, 4:perekrut2:perekrut, 5:pelamar:pelamar', ringkasUser);
t.cek('J2 Baseline lowongan utuh: 8 lowongan (id 1-5,8 warisan UTS; 9,10 milik perekrut)', ringkasLow === '1:LOKER-001:NULL, 2:LOKER-002:NULL, 3:LOKER-003:NULL, 4:LOKER-004:NULL, 5:LOKER-005:NULL, 8:LOKER-006:NULL, 9:LOKER-007:3, 10:LOKER-008:4', ringkasLow);
t.cek('J3 Tidak ada lamaran / file CV / lowongan / pengguna sisa pengujian', sql('SELECT COUNT(*) FROM lamaran') === '0' && jumlahUpload() === 0 && sql("SELECT COUNT(*) FROM lowongan WHERE kode_lowongan LIKE 'E2E%'") === '0' && sql("SELECT COUNT(*) FROM users WHERE username LIKE 'e2e%'") === '0', `lamaran=${sql('SELECT COUNT(*) FROM lamaran')} upload=${jumlahUpload()}`);
const idAsli = sql('SELECT CONCAT(id, "|", kode_lowongan, "|", posisi, "|", IFNULL(user_id,"NULL")) FROM lowongan WHERE id IN (9,10) ORDER BY id');
t.cek('J4 Lowongan milik perekrut (LOKER-007 & LOKER-008) tidak berubah', idAsli === '9|LOKER-007|Laravel Developer|3\n10|LOKER-008|Mobile Developer (Flutter)|4', idAsli.replace(/\n/g, ' ; '));

const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
