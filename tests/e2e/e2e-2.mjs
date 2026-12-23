import { readFileSync, writeFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bukaBrowser, konteksBaru, loginUI, siapkanKuota, tracker, sql, sleep, CLIENT, tungguToast, toastTerakhir, konfirmasi, tungguSelesai, cekHeaderApi, fieldMsg, BASE, UPLOAD_DIR, STATE_FILE, TMP } from './lib.mjs';
const t = tracker();
const browser = await bukaBrowser();
await siapkanKuota(105, 'Bagian 2 (Perekrut buat lowongan + Pelamar melamar)');
sql("DELETE FROM lowongan WHERE kode_lowongan IN ('E2E-LKR-01','E2E-ADM-01')");
const pdfKecil = Buffer.from('%PDF-1.4\n% HireHub E2E test CV\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

function jumlahUpload() {
  if (!existsSync(UPLOAD_DIR)) return 0;
  return readdirSync(UPLOAD_DIR).filter((n) => n !== '.htaccess').length;
}

// =====================================================================
// FASE C -- PEREKRUT: dashboard, cakupan, buat/edit lowongan, peta, wilayah
// =====================================================================
console.log('\n===== FASE C: PEREKRUT (lowongan) =====');
const idBaru = { lowongan: 0 };
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'perekrut', 'perekrut123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  const stat = async (label) => (await page.locator(`.kartu-stat:has(.kartu-stat-label:text-is("${label}")) .kartu-stat-nilai`).first().innerText()).trim();
  t.cek('C1 Dashboard perekrut: Lowongan Saya = 1, Lamaran Masuk = 0', (await stat('Lowongan Saya')) === '1' && (await stat('Lamaran Masuk')) === '0', `${await stat('Lowongan Saya')} / ${await stat('Lamaran Masuk')}`);
  const nav = await page.locator('#sidebar .nav-link').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav')));
  t.cek('C2 Menu perekrut tanpa Pengguna & Log (khusus admin)', !nav.includes('pengguna') && !nav.includes('log') && nav.includes('lowongan'), nav.join(','));

  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForSelector('#lowongan-hasil .kartu-lowongan', { timeout: 20000 });
  await page.waitForTimeout(400);
  t.cek('C3 Default cakupan "Hanya milik saya" -> 1 lowongan (Laravel Developer) dengan Edit & Hapus', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 1 && (await page.locator('#lowongan-hasil').innerText()).includes('Laravel Developer') && (await page.locator('#lowongan-hasil [data-aksi="edit-lowongan"]').count()) === 1 && (await page.locator('#lowongan-hasil [data-aksi="hapus-lowongan"]').count()) === 1);
  t.cek('C4 Toolbar perekrut menampilkan select Cakupan', (await page.locator('#f-milik').count()) === 1);

  await page.selectOption('#f-milik', '0');
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 8, null, { timeout: 15000 });
  t.cek('C5 Cakupan "Semua lowongan" -> 8 kartu; hanya lowongan milik sendiri (Laravel Developer) yang punya tombol kelola', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 8 && (await page.locator('#lowongan-hasil [data-aksi="edit-lowongan"]').count()) === 1 && (await page.locator('#lowongan-hasil [data-aksi="hapus-lowongan"]').count()) === 1 && /Laravel Developer/.test(await page.locator('#lowongan-hasil [data-aksi="edit-lowongan"]').first().locator('xpath=ancestor::article').innerText()));
  await page.selectOption('#f-milik', '1');
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 1, null, { timeout: 15000 });

  // ---- form tambah ----
  await page.click('#lowongan-kepala [data-aksi="tambah-lowongan"]');
  await page.waitForSelector('#form-lowongan', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#fl-provinsi option').length > 30, null, { timeout: 15000 });
  t.cek('C6 Form tambah terbuka: kode disarankan & dropdown provinsi terisi (34 provinsi)', /^LOKER-/.test(await page.inputValue('#fl-kode')) && (await page.locator('#fl-provinsi option').count()) === 35, 'kode=' + (await page.inputValue('#fl-kode')));

  // validasi klien: kosongkan field wajib
  await page.fill('#fl-kode', '');
  await page.fill('#fl-posisi', '');
  await page.fill('#fl-perusahaan', '');
  await page.fill('#fl-lokasi', '');
  await page.click('#fl-submit');
  const mKode = await fieldMsg(page, '#fl-kode');
  const mPosisi = await fieldMsg(page, '#fl-posisi');
  const mPerus = await fieldMsg(page, '#fl-perusahaan');
  const mLokasi = await fieldMsg(page, '#fl-lokasi');
  t.cek('C7 Validasi klien form lowongan: kode, posisi, perusahaan, lokasi wajib diisi', /wajib diisi/i.test(mKode) && /wajib diisi/i.test(mPosisi) && /wajib diisi/i.test(mPerus) && /wajib diisi/i.test(mLokasi), `${mKode} | ${mPosisi} | ${mPerus} | ${mLokasi}`);
  t.cek('C8 Validasi klien gagal tidak mengirim POST /lowongan', !log.api.some((a) => a.method === 'POST' && /\/lowongan$/.test(a.url)));
  await page.fill('#fl-kode', 'kode tidak valid!');
  await page.click('#fl-submit');
  t.cek('C9 Validasi format kode lowongan (huruf/angka/-/_)', /huruf, angka/i.test(await fieldMsg(page, '#fl-kode')), await fieldMsg(page, '#fl-kode'));

  // ---- dropdown bertingkat provinsi -> kabupaten/kota lewat proxy ----
  await page.selectOption('#fl-provinsi', { label: 'JAWA TENGAH' });
  await page.waitForFunction(() => { const s = document.querySelector('#fl-kabupaten'); return s && !s.disabled && s.options.length > 5; }, null, { timeout: 20000 });
  const jmlKab = await page.locator('#fl-kabupaten option').count();
  t.cek('C10 Pilih provinsi JAWA TENGAH -> kabupaten/kota termuat via /wilayah/kabupaten/{id}', jmlKab > 20, 'opsi=' + jmlKab);
  await page.selectOption('#fl-kabupaten', { label: 'KOTA SEMARANG' });
  t.cek('C11 Pilih kabupaten/kota -> label lokasi terisi otomatis', (await page.inputValue('#fl-lokasi')) === 'KOTA SEMARANG', await page.inputValue('#fl-lokasi'));

  // ---- pencarian geocode lewat proxy /wilayah/cari ----
  await page.fill('#fl-geo-cari', 'Simpang Lima Semarang');
  let geoOk = false;
  for (let coba = 0; coba < 2 && !geoOk; coba++) {
    await page.click('#fl-geo-tombol');
    try {
      await page.waitForSelector('#fl-geo-hasil .geo-item', { timeout: 30000 });
      geoOk = true;
    } catch (e) {
      const isiGeo = (await page.locator('#fl-geo-hasil').innerText()).replace(/\s+/g, ' ').slice(0, 200);
      console.log('  (geocode belum berhasil, coba lagi) ' + isiGeo);
      await page.waitForTimeout(1500);
    }
  }
  const jmlGeo = await page.locator('#fl-geo-hasil .geo-item').count();
  t.cek('C12 Pencarian lokasi via proxy /wilayah/cari mengembalikan hasil (Nominatim)', geoOk && jmlGeo > 0, 'hasil=' + jmlGeo);
  if (geoOk) {
    const itemPertama = (await page.locator('#fl-geo-hasil .geo-item').first().innerText()).replace(/\s+/g, ' ');
    await page.locator('#fl-geo-hasil .geo-item').first().click();
    const latAsli = await page.inputValue('#fl-lat');
    const lonAsli = await page.inputValue('#fl-lon');
    const latN = Number(latAsli), lonN = Number(lonAsli);
    t.cek('C13 Pilih hasil geocode -> latitude/longitude terisi & peta pratinjau tampil', latN > -90 && latN < 90 && lonN > -180 && lonN < 180 && latN < 0 && lonN > 100 && (await page.locator('#fl-peta-pratinjau .peta-mini > svg').count()) === 1, `${latAsli}, ${lonAsli} | ${itemPertama.slice(0, 70)}`);

    // validasi koordinat di luar rentang
    await page.fill('#fl-lat', '123');
    await page.fill('#fl-kode', 'E2E-LKR-01');
    await page.fill('#fl-posisi', 'Quality Engineer E2E');
    await page.fill('#fl-perusahaan', 'PT Uji Otomatis Nusantara');
    await page.fill('#fl-alamat', 'Jl. Simpang Lima No. 1');
    await page.fill('#fl-deskripsi', 'Menguji kualitas aplikasi web dan API.');
    await page.fill('#fl-persyaratan', 'Pendidikan minimal S1\nMenguasai pengujian API');
    await page.click('#fl-submit');
    const mGeo = await fieldMsg(page, '#fl-lat');
    t.cek('C14 Validasi rentang latitude (-90 s.d. 90) di klien', /di antara -90 dan 90/i.test(mGeo), mGeo);
    await page.fill('#fl-lat', latAsli);
    t.cek('C15 Peta pratinjau kembali tampil setelah koordinat diperbaiki', (await page.locator('#fl-peta-pratinjau .peta-mini > svg').count()) === 1);
  } else {
    t.cek('C13 Pilih hasil geocode', false, 'tidak ada hasil geocode');
    t.cek('C14 Validasi rentang latitude', false, 'dilewati');
    t.cek('C15 Peta pratinjau', false, 'dilewati');
    await page.fill('#fl-kode', 'E2E-LKR-01');
    await page.fill('#fl-posisi', 'Quality Engineer E2E');
    await page.fill('#fl-perusahaan', 'PT Uji Otomatis Nusantara');
    await page.fill('#fl-alamat', 'Jl. Simpang Lima No. 1');
    await page.fill('#fl-deskripsi', 'Menguji kualitas aplikasi web dan API.');
    await page.fill('#fl-persyaratan', 'Pendidikan minimal S1\nMenguasai pengujian API');
    await page.fill('#fl-lat', '-6.990000');
    await page.fill('#fl-lon', '110.420000');
  }

  // simpan sebagai JSON lewat request halaman (memastikan payload JSON + JWT)
  await page.click('#fl-submit');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 20000 });
  const toastSimpan = await tungguToast(page, 'lowongan');
  t.cek('C16 Simpan lowongan baru -> notifikasi sukses "Data lowongan ditambahkan"', /data lowongan ditambahkan/i.test(toastSimpan), toastSimpan);
  await page.waitForFunction(() => { const k = document.querySelectorAll('#lowongan-hasil .kartu-lowongan'); return k.length === 2 && document.querySelector('#lowongan-hasil').innerText.includes('Quality Engineer E2E'); }, null, { timeout: 20000 });
  const reqPost = log.api.filter((a) => a.method === 'POST' && /\/lowongan$/.test(a.url));
  t.cek('C17 POST /lowongan dikirim dengan JWT + Application/JSON', reqPost.length === 1 && reqPost[0].auth === 'Bearer ' + token);

  const kartuBaru = page.locator('#lowongan-hasil .kartu-lowongan', { hasText: 'Quality Engineer E2E' });
  t.cek('C18 Kartu lowongan baru memuat kode, tipe, dan wilayah', /E2E-LKR-01/.test(await kartuBaru.innerText()) && /KOTA SEMARANG/i.test(await kartuBaru.innerText()), (await kartuBaru.innerText()).replace(/\s+/g, ' ').slice(0, 150));
  const hrefDetail = await kartuBaru.locator('a.btn[href^="#/lowongan/"]').first().getAttribute('href');
  idBaru.lowongan = Number(hrefDetail.split('/').pop());

  const cekDb = sql("SELECT CONCAT_WS('|', user_id, IFNULL(provinsi_id,'-'), IFNULL(provinsi_nama,'-'), IFNULL(kota_nama,'-'), IF(latitude IS NULL,'TANPA_KOORD','ADA'), kode_lowongan) FROM lowongan WHERE kode_lowongan='E2E-LKR-01'");
  t.cek('C19 Data tersimpan di DB: milik perekrut (user_id 3), wilayah & koordinat tersimpan', /^3\|/.test(cekDb) && /KOTA SEMARANG/i.test(cekDb) && /ADA\|E2E-LKR-01$/.test(cekDb), cekDb);

  // ---- edit lowongan ----
  await kartuBaru.locator('[data-aksi="edit-lowongan"]').click();
  await page.waitForSelector('#form-lowongan[data-mode="edit"]', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#fl-kabupaten option').length > 5, null, { timeout: 15000 });
  t.cek('C20 Form edit terisi data existing (posisi, provinsi, kabupaten, koordinat)', (await page.inputValue('#fl-posisi')) === 'Quality Engineer E2E' && (await page.inputValue('#fl-provinsi')) !== '' && (await page.inputValue('#fl-kabupaten')) !== '' && (await page.inputValue('#fl-lat')) !== '', `posisi=${await page.inputValue('#fl-posisi')} lat=${await page.inputValue('#fl-lat')}`);
  await page.fill('#fl-posisi', 'Quality Engineer E2E (Edit)');
  await page.click('#fl-submit');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 20000 });
  const toastEdit = await tungguToast(page, 'diubah');
  t.cek('C21 Simpan perubahan (PUT /lowongan/{id}) -> notifikasi "Data lowongan diubah"', /data lowongan diubah/i.test(toastEdit), toastEdit);
  await page.waitForFunction(() => document.querySelector('#lowongan-hasil') && document.querySelector('#lowongan-hasil').innerText.includes('Quality Engineer E2E (Edit)'), null, { timeout: 20000 });
  t.cek('C22 Perubahan posisi tampil di daftar & tersimpan di DB', sql('SELECT posisi FROM lowongan WHERE id=' + idBaru.lowongan) === 'Quality Engineer E2E (Edit)', sql('SELECT posisi FROM lowongan WHERE id=' + idBaru.lowongan));
  t.cek('C23 Saat edit, data wilayah & koordinat tidak hilang (update parsial tetap aman)', /ADA$/.test(sql("SELECT IF(latitude IS NULL,'HILANG','ADA') FROM lowongan WHERE id=" + idBaru.lowongan)) && sql('SELECT IFNULL(kota_nama,"-") FROM lowongan WHERE id=' + idBaru.lowongan) !== '-', sql("SELECT CONCAT_WS('|', IFNULL(provinsi_nama,'-'), IFNULL(kota_nama,'-'), IF(latitude IS NULL,'HILANG','ADA')) FROM lowongan WHERE id=" + idBaru.lowongan));

  // ---- detail lowongan oleh perekrut ----
  await page.goto(CLIENT + '#/lowongan/' + idBaru.lowongan, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const k = document.querySelector('#konten'); return k && k.innerText.includes('Quality Engineer E2E (Edit)') && !k.querySelector('.skeleton'); }, null, { timeout: 20000 });
  await page.waitForFunction(() => { const e = document.querySelector('[data-reverse-geo]'); return e && !/Mencari alamat/i.test(e.innerText); }, null, { timeout: 20000 });
  const dTeks = await page.locator('#konten').innerText();
  t.cek('C24 Detail lowongan (perekrut): peta SVG, koordinat, tombol Edit/Hapus, tanpa tombol Lamar', (await page.locator('#konten .peta-mini > svg').count()) === 1 && /-6\.9\d+,\s*110\.4\d+/.test(dTeks) && (await page.locator('#konten [data-aksi="edit-lowongan"]').count()) === 1 && (await page.locator('#konten [data-aksi="hapus-lowongan"]').count()) === 1 && (await page.locator('#konten [data-aksi="lamar"]').count()) === 0);
  t.cek('C25 Reverse geocode menampilkan alamat dari koordinat (atau pesan fallback yang jelas)', /Alamat terdeteksi:|Alamat dari koordinat tidak tersedia|tidak dapat dimuat/i.test((await page.locator('[data-reverse-geo]').innerText()).replace(/\s+/g, ' ')), (await page.locator('[data-reverse-geo]').innerText()).replace(/\s+/g, ' ').slice(0, 140));

  // ---- lamaran masuk (masih kosong) ----
  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector('#lamaran-hasil .kosong', { timeout: 15000 });
  t.cek('C26 Halaman Lamaran Masuk perekrut: empty state sebelum ada lamaran', /Belum ada lamaran masuk/i.test(await page.locator('#lamaran-hasil').innerText()));

  cekHeaderApi(t, log, token, 'C');
  const ceC = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('C27 Tidak ada error JavaScript pada alur perekrut', ceC.length === 0 && log.pageErrors.length === 0, [...ceC, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

// =====================================================================
// FASE D -- PELAMAR: cari lowongan, detail+peta, validasi lamaran, upload CV,
//           status, unduh CV, tarik lamaran, melamar ulang
// =====================================================================
console.log('\n===== FASE D: PELAMAR =====');
await siapkanKuota(55, 'Fase D');
const lamaranBaru = { id: 0 };
{
  const { ctx, page, log } = await konteksBaru(browser);
  await loginUI(page, 'pelamar', 'pelamar123');
  const token = await page.evaluate(() => sessionStorage.getItem('jc_token'));
  const stat = async (label) => (await page.locator(`.kartu-stat:has(.kartu-stat-label:text-is("${label}")) .kartu-stat-nilai`).first().innerText()).trim();
  t.cek('D1 Dashboard pelamar: Lowongan Tersedia = 9, Lamaran Terkirim = 0', (await stat('Lowongan Tersedia')) === '9' && (await stat('Lamaran Terkirim')) === '0', `${await stat('Lowongan Tersedia')} / ${await stat('Lamaran Terkirim')}`);
  const nav = await page.locator('#sidebar .nav-link').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav')));
  t.cek('D2 Menu pelamar tanpa Pengguna & Log', !nav.includes('pengguna') && !nav.includes('log'), nav.join(','));

  await page.click('#sidebar [data-nav="lowongan"]');
  await page.waitForSelector('#lowongan-hasil .kartu-lowongan', { timeout: 20000 });
  await page.waitForTimeout(400);
  t.cek('D3 Pelamar melihat 9 lowongan pada halaman pertama (per_page=9)', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 9, 'kartu=' + (await page.locator('#lowongan-hasil .kartu-lowongan').count()));
  t.cek('D4 Pelamar tidak melihat tombol kelola (Edit/Hapus) maupun select Cakupan', (await page.locator('#lowongan-hasil [data-aksi="edit-lowongan"]').count()) === 0 && (await page.locator('#lowongan-hasil [data-aksi="hapus-lowongan"]').count()) === 0 && (await page.locator('#f-milik').count()) === 0);

  // filter tipe pekerjaan
  await page.selectOption('#f-tipe', 'Internship');
  await page.click('#filter-submit');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 2, null, { timeout: 15000 });
  const teksIntern = await page.locator('#lowongan-hasil').innerText();
  t.cek('D5 Filter tipe Internship -> 2 lowongan (Quality Assurance Intern & SALES)', (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 2 && /Quality Assurance Intern/.test(teksIntern) && /SALES/.test(teksIntern));
  await page.click('[data-aksi="reset-filter"]');
  await page.waitForFunction(() => document.querySelectorAll('#lowongan-hasil .kartu-lowongan').length === 9, null, { timeout: 15000 });

  // pencarian kata kunci
  await page.fill('#f-q', 'Quality Engineer E2E');
  await page.click('#filter-submit');
  await page.waitForFunction(() => { const k = document.querySelectorAll('#lowongan-hasil .kartu-lowongan'); return k.length === 1 && k[0].innerText.includes('Quality Engineer E2E (Edit)'); }, null, { timeout: 15000 });
  t.cek('D6 Pencarian kata kunci "Quality Engineer E2E" -> 1 hasil', true);
  await page.locator('#lowongan-hasil .kartu-lowongan a.btn[href^="#/lowongan/"]').click();
  await page.waitForFunction(() => { const k = document.querySelector('#konten'); return k && k.innerText.includes('Quality Engineer E2E (Edit)') && !k.querySelector('.skeleton'); }, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const detail = await page.locator('#konten').innerText();
  t.cek('D7 Detail lowongan pelamar: peta, koordinat, tombol "Lamar Sekarang"', (await page.locator('#konten .peta-mini > svg').count()) === 1 && /-6\.9\d+,\s*110\.4\d+/.test(detail) && (await page.locator('#konten [data-aksi="lamar"]').count()) === 1 && /Lamar Sekarang/.test(detail));
  t.cek('D8 Detail pelamar tanpa tombol Edit/Hapus', (await page.locator('#konten [data-aksi="edit-lowongan"]').count()) === 0 && (await page.locator('#konten [data-aksi="hapus-lowongan"]').count()) === 0);

  // ---- modal lamaran: validasi file ----
  await page.click('#konten [data-aksi="lamar"]');
  await page.waitForSelector('#form-lamar', { timeout: 8000 });
  await page.click('#lamar-submit');
  t.cek('D9 Lamar tanpa file -> validasi "File CV wajib dipilih"', /wajib dipilih/i.test(await fieldMsg(page, '#lamar-cv')), await fieldMsg(page, '#lamar-cv'));
  await page.setInputFiles('#lamar-cv', { name: 'cv_e2e.txt', mimeType: 'text/plain', buffer: Buffer.from('bukan pdf') });
  await page.click('#lamar-submit');
  t.cek('D10 Format file tidak didukung -> validasi "PDF, DOC, atau DOCX"', /PDF, DOC, atau DOCX/i.test(await fieldMsg(page, '#lamar-cv')), await fieldMsg(page, '#lamar-cv'));
  t.cek('D11 Validasi file gagal tidak mengirim POST /lamaran', !log.api.some((a) => a.method === 'POST' && /\/lamaran$/.test(a.url)));

  await page.setInputFiles('#lamar-cv', { name: 'cv_e2e.pdf', mimeType: 'application/pdf', buffer: pdfKecil });
  await page.click('#lamar-submit');
  const toastLamar = await tungguToast(page, 'lamaran berhasil dikirim');
  t.cek('D12 Kirim lamaran valid -> notifikasi "Lamaran berhasil dikirim"', /lamaran berhasil dikirim/i.test(toastLamar), toastLamar);
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 15000 });
  await page.waitForFunction(() => { const k = document.querySelector('#konten'); return k && /sudah pernah melamar/i.test(k.innerText); }, null, { timeout: 20000 });
  t.cek('D13 Setelah melamar, detail menampilkan status sudah melamar (tombol Lamar hilang)', (await page.locator('#konten [data-aksi="lamar"]').count()) === 0 && /sudah pernah melamar/i.test(await page.locator('#konten').innerText()));
  t.cek('D14 Lamaran tersimpan di DB (pelamar id 5, status Menunggu) & file CV tersimpan', sql("SELECT CONCAT_WS('|', user_id, lowongan_id, status) FROM lamaran ORDER BY id DESC LIMIT 1") === `5|${idBaru.lowongan}|Menunggu` && jumlahUpload() === 1, sql("SELECT CONCAT_WS('|', user_id, lowongan_id, status) FROM lamaran ORDER BY id DESC LIMIT 1") + ' | upload=' + jumlahUpload());
  const reqLamar = log.api.filter((a) => a.method === 'POST' && /\/lamaran$/.test(a.url));
  t.cek('D15 POST /lamaran (multipart) membawa JWT', reqLamar.length === 1 && reqLamar[0].auth === 'Bearer ' + token);

  // ---- halaman lamaran pelamar ----
  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector('#lamaran-hasil [data-kartu-lamaran]', { timeout: 20000 });
  await page.waitForTimeout(350);
  const kartu = page.locator('#lamaran-hasil [data-kartu-lamaran]').first();
  const teksKartu = (await kartu.innerText()).replace(/\s+/g, ' ');
  t.cek('D16 Lamaran Saya: 1 kartu berisi posisi, status Menunggu, tanpa kontrol ubah status/hapus', (await page.locator('#lamaran-hasil [data-kartu-lamaran]').count()) === 1 && /Quality Engineer E2E \(Edit\)/.test(teksKartu) && /Menunggu/.test(teksKartu) && (await page.locator('#konten [data-aksi="ubah-status"]').count()) === 0 && (await page.locator('#konten [data-aksi="hapus-lamaran"]').count()) === 0);
  t.cek('D17 Tombol "Tarik Lamaran" & "Unduh CV" tersedia untuk lamaran berstatus Menunggu', (await kartu.locator('[data-aksi="tarik-lamaran"]').count()) === 1 && (await kartu.locator('[data-aksi="unduh-cv"]').count()) === 1);
  const linkLow = await kartu.locator('a[href^="#/lowongan/"]').count();
  t.cek('D18 Kartu lamaran pelamar tertaut ke detail lowongan', linkLow >= 1);

  // unduh CV
  const [unduhan] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), kartu.locator('[data-aksi="unduh-cv"]').click()]);
  const namaUnduh = unduhan.suggestedFilename();
  const pathUnduh = join(TMP, 'unduh_' + Date.now() + '.pdf');
  await unduhan.saveAs(pathUnduh);
  const isiUnduh = readFileSync(pathUnduh);
  t.cek('D19 Unduh CV ber-JWT: file PDF terunduh dengan nama benar', /^cv_.*\.pdf$/i.test(namaUnduh) && isiUnduh.length === pdfKecil.length && isiUnduh.slice(0, 5).toString() === '%PDF-', `${namaUnduh} (${isiUnduh.length} byte)`);
  await tungguToast(page, 'CV berhasil diunduh');
  t.cek('D20 Notifikasi unduh CV tampil', true);

  // tarik lamaran (status Menunggu)
  await kartu.locator('[data-aksi="tarik-lamaran"]').click();
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]');
  t.cek('D21 Dialog konfirmasi tarik lamaran tampil', /Tarik lamaran\?/i.test(await page.locator('#modal-root .modal-backdrop').innerText()));
  await konfirmasi(page);
  const toastTarik = await tungguToast(page, 'lamaran dihapus');
  await page.waitForSelector('#lamaran-hasil .kosong', { timeout: 15000 });
  t.cek('D22 Tarik lamaran berhasil -> toast, empty state, data & file CV terhapus', /lamaran dihapus/i.test(toastTarik) && sql('SELECT COUNT(*) FROM lamaran') === '0' && jumlahUpload() === 0, JSON.stringify({ db: sql('SELECT COUNT(*) FROM lamaran'), upload: jumlahUpload() }));

  // melamar ulang (untuk diuji perekrut)
  await page.goto(CLIENT + '#/lowongan/' + idBaru.lowongan, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#konten [data-aksi="lamar"]', { timeout: 20000 });
  await page.click('#konten [data-aksi="lamar"]');
  await page.waitForSelector('#form-lamar', { timeout: 8000 });
  await page.setInputFiles('#lamar-cv', { name: 'cv_e2e_laela.pdf', mimeType: 'application/pdf', buffer: pdfKecil });
  await page.click('#lamar-submit');
  await tungguToast(page, 'lamaran berhasil dikirim');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 15000 });
  await page.click('#sidebar [data-nav="lamaran"]');
  await page.waitForSelector('#lamaran-hasil [data-kartu-lamaran]', { timeout: 20000 });
  lamaranBaru.id = Number(await page.locator('#lamaran-hasil [data-kartu-lamaran]').first().getAttribute('data-kartu-lamaran'));
  t.cek('D23 Melamar ulang berhasil (lamaran baru id ' + lamaranBaru.id + ', status Menunggu, 1 file CV)', lamaranBaru.id > 0 && sql('SELECT status FROM lamaran WHERE id=' + lamaranBaru.id) === 'Menunggu' && jumlahUpload() === 1);

  cekHeaderApi(t, log, token, 'D');
  const ceD = log.consoleErrors.filter((x) => !/Failed to load resource/.test(x));
  t.cek('D24 Tidak ada error JavaScript pada alur pelamar', ceD.length === 0 && log.pageErrors.length === 0, [...ceD, ...log.pageErrors].join(' | ').slice(0, 300));
  await ctx.close();
}

writeFileSync(STATE_FILE, JSON.stringify({ idLowongan: idBaru.lowongan, idLamaran: lamaranBaru.id }, null, 2));
const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
