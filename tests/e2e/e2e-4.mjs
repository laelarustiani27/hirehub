import { statSync } from 'node:fs';
import { bukaBrowser, konteksBaru, loginUI, siapkanKuota, tracker, sleep, CLIENT, tungguSelesai, SHOTS } from './lib.mjs';
const t = tracker();
const browser = await bukaBrowser();
await siapkanKuota(80, 'Bagian 4 (Responsif)');

const VIEWPORTS = [
  { nama: 'mobile', w: 375, h: 812 },
  { nama: 'tablet', w: 768, h: 1024 },
  { nama: 'desktop', w: 1366, h: 768 }
];

async function cekOverflow(t, page, label) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
  t.cek(`${label}: tidak ada overflow horizontal (scrollWidth <= innerWidth)`, m.sw <= m.iw + 1 && m.bw <= m.iw + 1, `scrollWidth=${m.sw}, body=${m.bw}, innerWidth=${m.iw}`);
}
async function foto(page, nama, fullPage = false) {
  const p = `${SHOTS}/${nama}.png`;
  await page.screenshot({ path: p, fullPage });
  return p;
}
async function bukaNavMobile(page, kunci) {
  const lebar = page.viewportSize().width;
  if (lebar <= 960) {
    await page.click('[data-aksi="buka-sidebar"]');
    await page.waitForFunction(() => document.querySelector('#app-shell').classList.contains('sidebar-terbuka'));
    await page.click(`#sidebar [data-nav="${kunci}"]`);
  } else {
    await page.click(`#sidebar [data-nav="${kunci}"]`);
  }
}

// ---------- Halaman login (tanpa sesi) ----------
for (const vp of VIEWPORTS) {
  const { ctx, page, log } = await konteksBaru(browser, { viewport: { width: vp.w, height: vp.h } });
  await page.goto(CLIENT + '#/login', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#form-login', { timeout: 15000 });
  await page.waitForTimeout(300);
  await cekOverflow(t, page, `R login ${vp.nama} ${vp.w}px`);
  const p = await foto(page, `01-login-${vp.nama}`, false);
  t.cek(`R login ${vp.nama}: tombol submit & form terlihat dalam viewport`, await page.locator('#login-submit').isVisible() && (await page.locator('#login-submit').boundingBox()).y + 48 <= vp.h, p);
  await ctx.close();
}

// ---------- PELAMAR: dashboard, lowongan, detail (peta), lamaran ----------
for (const vp of VIEWPORTS) {
  const { ctx, page, log } = await konteksBaru(browser, { viewport: { width: vp.w, height: vp.h } });
  await loginUI(page, 'pelamar', 'pelamar123');
  await page.waitForTimeout(350);
  await cekOverflow(t, page, `R dashboard pelamar ${vp.nama} ${vp.w}px`);
  await foto(page, `02-dashboard-pelamar-${vp.nama}`, true);

  if (vp.nama !== 'desktop') {
    const bbox = await page.locator('#sidebar').boundingBox();
    t.cek(`R ${vp.nama} (${vp.w}px): sidebar tersembunyi di luar layar pada tampilan awal`, !bbox || bbox.x + bbox.width <= 1, JSON.stringify(bbox));
    t.cek(`R ${vp.nama} (${vp.w}px): tombol hamburger tampil di topbar`, await page.locator('[data-aksi="buka-sidebar"]').isVisible());
    await page.click('[data-aksi="buka-sidebar"]');
    await page.waitForFunction(() => document.querySelector('#app-shell').classList.contains('sidebar-terbuka'));
    await page.waitForTimeout(350);
    const bboxBuka = await page.locator('#sidebar').boundingBox();
    t.cek(`R ${vp.nama} (${vp.w}px): klik hamburger membuka sidebar (drawer) di dalam layar`, bboxBuka && bboxBuka.x >= -1, JSON.stringify(bboxBuka));
    await foto(page, `03-sidebar-terbuka-${vp.nama}`, false);
    await page.click('[data-aksi="tutup-sidebar"]', { position: { x: vp.w - 15, y: 400 } });
    await page.waitForFunction(() => !document.querySelector('#app-shell').classList.contains('sidebar-terbuka'));
    t.cek(`R ${vp.nama} (${vp.w}px): klik overlay menutup kembali sidebar`, true);
  } else {
    const bbox = await page.locator('#sidebar').boundingBox();
    t.cek(`R ${vp.nama}: sidebar tampil permanen di sisi kiri`, bbox && bbox.x >= 0 && bbox.width > 200, JSON.stringify(bbox));
  }

  // loading state skeleton saat memuat daftar lowongan (hanya desktop, route diperlambat)
  if (vp.nama === 'desktop') {
    let tunda = false;
    await page.route('**/server/lowongan?*', async (route) => {
      if (!tunda) { tunda = true; await sleep(700); }
      await route.continue();
    });
  }
  await bukaNavMobile(page, 'lowongan');
  if (vp.nama === 'desktop') {
    await sleep(250);
    const adaSkeleton = await page.locator('#lowongan-hasil .skeleton').count();
    t.cek('R desktop: loading state skeleton tampil saat daftar lowongan dimuat', adaSkeleton > 0, 'elemen skeleton=' + adaSkeleton);
  }
  await page.waitForSelector('#lowongan-hasil .kartu-lowongan', { timeout: 20000 });
  await page.waitForTimeout(400);
  if (vp.nama === 'desktop') { await page.unroute('**/server/lowongan?*'); }
  t.cek(`R lowongan ${vp.nama}: 8 kartu tampil & sidebar otomatis tertutup di mobile/tablet`, (await page.locator('#lowongan-hasil .kartu-lowongan').count()) === 8 && !(await page.locator('#app-shell').evaluate((el) => el.classList.contains('sidebar-terbuka'))), 'kartu=' + (await page.locator('#lowongan-hasil .kartu-lowongan').count()));
  await cekOverflow(t, page, `R lowongan ${vp.nama} ${vp.w}px`);
  await foto(page, `04-lowongan-${vp.nama}`, true);

  // detail lowongan dengan peta & koordinat
  await page.goto(CLIENT + '#/lowongan/9', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const k = document.querySelector('#konten'); return k && k.innerText.includes('Laravel Developer') && !k.querySelector('.skeleton'); }, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  t.cek(`R detail ${vp.nama}: judul, peta skematis (.peta-mini), koordinat tampil`, (await page.locator('#konten .peta-mini > svg').count()) === 1 && /-6\.2253,\s*106\.8080/.test(await page.locator('#konten').innerText()));
  const ikonKaki = await page.locator('#konten .peta-kaki svg').first().boundingBox();
  const svgPeta = await page.locator('#konten .peta-mini > svg').first().boundingBox();
  t.cek(`R detail ${vp.nama}: ikon kaki peta berukuran normal (<= 20px) & svg peta mengisi panel`, ikonKaki && ikonKaki.width <= 20 && ikonKaki.height <= 20 && svgPeta && svgPeta.width > 200, `ikon=${JSON.stringify(ikonKaki && { w: Math.round(ikonKaki.width), h: Math.round(ikonKaki.height) })} peta=${JSON.stringify(svgPeta && { w: Math.round(svgPeta.width), h: Math.round(svgPeta.height) })}`);
  await cekOverflow(t, page, `R detail lowongan ${vp.nama} ${vp.w}px`);
  await foto(page, `05-detail-lowongan-${vp.nama}`, true);

  // halaman lamaran pelamar (empty state pada baseline)
  await bukaNavMobile(page, 'lamaran');
  await page.waitForSelector('#lamaran-hasil .kosong, #lamaran-hasil [data-kartu-lamaran]', { timeout: 20000 });
  await page.waitForTimeout(300);
  await cekOverflow(t, page, `R lamaran ${vp.nama} ${vp.w}px`);
  await foto(page, `06-lamaran-pelamar-${vp.nama}`, true);
  await ctx.close();
}

// ---------- ADMIN: dashboard, pengguna, log (API & eksternal) ----------
await siapkanKuota(50, 'Bagian 4 admin');
for (const vp of VIEWPORTS) {
  const { ctx, page, log } = await konteksBaru(browser, { viewport: { width: vp.w, height: vp.h } });
  await loginUI(page, 'admin', 'admin123');
  await page.waitForTimeout(350);
  await cekOverflow(t, page, `R dashboard admin ${vp.nama} ${vp.w}px`);
  await foto(page, `07-dashboard-admin-${vp.nama}`, true);

  await bukaNavMobile(page, 'pengguna');
  await page.waitForSelector('#pengguna-hasil table.tabel tbody tr', { timeout: 20000 });
  await page.waitForTimeout(350);
  t.cek(`R pengguna ${vp.nama}: tabel 5 baris tampil (scroll horizontal di dalam panel pada layar kecil)`, (await page.locator('#pengguna-hasil table.tabel tbody tr').count()) === 5);
  await cekOverflow(t, page, `R pengguna ${vp.nama} ${vp.w}px`);
  await foto(page, `08-pengguna-admin-${vp.nama}`, true);

  await bukaNavMobile(page, 'log');
  await page.waitForSelector('#log-isi table.tabel tbody tr', { timeout: 20000 });
  await page.waitForTimeout(350);
  await cekOverflow(t, page, `R log API ${vp.nama} ${vp.w}px`);
  await foto(page, `09-log-api-${vp.nama}`, true);

  await page.click('[data-log-tab="eksternal"]');
  await page.waitForSelector('#log-isi .kartu-stat', { timeout: 20000 });
  await page.waitForTimeout(400);
  await cekOverflow(t, page, `R log eksternal ${vp.nama} ${vp.w}px`);
  await foto(page, `10-log-eksternal-${vp.nama}`, true);
  await ctx.close();
}

console.log('\nFile screenshot:');
const { readdirSync } = await import('node:fs');
readdirSync(SHOTS).sort().forEach((n) => console.log('  ' + n + ' (' + Math.round(statSync(`${SHOTS}/${n}`).size / 1024) + ' KB)'));
const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
