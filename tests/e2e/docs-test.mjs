import { chromium } from 'playwright-core';
import { tracker, CHROME, DOCS } from './lib.mjs';

const URL_DOCS = DOCS;
const t = tracker();
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
const consoleErrors = [], pageErrors = [], failed = [], external = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
page.on('request', (r) => { const u = r.url(); if (!u.startsWith('http://localhost') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });

await page.goto(URL_DOCS, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.swagger-ui .info .title', { timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll('.swagger-ui .opblock').length >= 31, null, { timeout: 30000 });
await page.waitForTimeout(600);

const judul = (await page.locator('.swagger-ui .info .title').innerText()).replace(/\s+/g, ' ').trim();
t.cek('Swagger UI termuat: judul "HireHub API" versi 1.0.0 tampil', /HireHub API/i.test(judul) && /1\.0\.0/.test(judul), judul);
const jumlahOp = await page.locator('.swagger-ui .opblock').count();
t.cek('31 operasi endpoint tampil di Swagger UI', jumlahOp === 31, 'opblock=' + jumlahOp);
const tags = await page.locator('.swagger-ui .opblock-tag').evaluateAll((els) => els.map((e) => e.innerText.split('\n')[0].trim()));
t.cek('Tag kelompok endpoint lengkap (Publik, Autentikasi, Pengguna, Lowongan, Lamaran, Log)', ['Publik', 'Autentikasi', 'Pengguna', 'Lowongan', 'Lamaran', 'Log'].every((x) => tags.includes(x)), tags.join(', '));
const linkApp = await page.locator('.jc-topbar a.jc-utama').getAttribute('href');
t.cek('Topbar menyediakan tautan kembali ke aplikasi (../client/index.html)', linkApp === '../client/index.html', linkApp);
const htmlTeks = await page.locator('.jc-catatan').innerText();
t.cek('Petunjuk Authorize & akun demo tampil', /Authorize/.test(htmlTeks) && /admin\/admin123/.test(htmlTeks));

// ---- Coba eksekusi POST /auth/login langsung dari Swagger UI (Try it out) ----
const opLogin = page.locator('#operations-Autentikasi-post_auth_login');
await opLogin.locator('.opblock-summary').click();
await page.waitForTimeout(400);
await opLogin.locator('button.try-out__btn').click();
await page.waitForTimeout(300);
const bodyArea = opLogin.locator('textarea.body-param__text');
const bodyAsli = await bodyArea.inputValue();
t.cek('Contoh request body login terisi dari OpenAPI', bodyAsli.includes('"username"') && bodyAsli.includes('"password"'), bodyAsli.replace(/\s+/g, ' ').slice(0, 90));
await bodyArea.fill(JSON.stringify({ username: 'admin', password: 'admin123' }, null, 2));
await opLogin.locator('button.execute').click();
await page.waitForFunction(() => {
  const blok = document.querySelector('#operations-Autentikasi-post_auth_login');
  return blok && blok.querySelector('.live-responses-table .response-col_status');
}, null, { timeout: 30000 });
await page.waitForTimeout(500);
const liveTableTeks = (await opLogin.locator('.live-responses-table').innerText()).replace(/\s+/g, ' ').trim();
const statusLive = (await opLogin.locator('.live-responses-table tbody .response-col_status').first().innerText().catch(() => '')).trim() || (/200/.test(liveTableTeks) ? '200' : 'tidak terdeteksi');
const bodyLive = await opLogin.locator('.live-responses-table .response-col_links, .live-responses-table .response-body, .live-responses-table pre').first().innerText().catch(() => '');
const liveTeks = await opLogin.innerText();
t.cek('Try it out POST /auth/login berhasil -> HTTP 200 (server relatif ../server ter-resolve benar)', statusLive === '200', 'status=' + statusLive);
t.cek('Respons login dari server memuat token JWT', /"token"\s*:\s*"eyJ/.test(liveTeks) || /eyJ[a-zA-Z0-9_-]+\.eyJ/.test(bodyLive) || /eyJ[a-zA-Z0-9_-]+\.eyJ/.test(liveTeks), (bodyLive || liveTeks).replace(/\s+/g, ' ').slice(0, 100));

// ---- Validasi dokumen di dalam Swagger UI (tidak ada error validasi) ----
const errorsBox = await page.locator('.swagger-ui .errors-wrapper').count();
t.cek('Swagger UI tidak menampilkan kotak error validasi OpenAPI', errorsBox === 0, 'errors-wrapper=' + errorsBox);
t.cek('Tidak ada error JavaScript di halaman dokumentasi', pageErrors.length === 0 && consoleErrors.filter((x) => !/Failed to load resource/.test(x)).length === 0, [...pageErrors, ...consoleErrors].join(' | ').slice(0, 200));
t.cek('Tidak ada request gagal (4xx/5xx) saat memuat dokumentasi & eksekusi', failed.filter((x) => !x.includes('/auth/login')).length === 0 && failed.filter((x) => x.includes('/auth/login')).length <= 1, failed.join(' | ') || 'tidak ada');
t.cek('Swagger UI tidak memanggil sumber eksternal (aset lokal offline)', external.length === 0, external.join(', '));
const swaggerTitle = await page.title();
t.cek('Judul tab halaman: Dokumentasi API - HireHub', /Dokumentasi API - HireHub/.test(swaggerTitle), swaggerTitle);

const lulus = t.ringkas();
await browser.close();
process.exit(lulus ? 0 : 1);
