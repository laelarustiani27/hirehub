import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Folder tempat skrip ini berada (tests/e2e). Semua artefak uji disimpan di sini
// agar pengujian dapat dijalankan dari mana saja tanpa path temp yang di-hardcode.
export const DIR_E2E = dirname(fileURLToPath(import.meta.url));
export const SHOTS = join(DIR_E2E, 'shots');
export const TMP = join(DIR_E2E, '.tmp');
export const STATE_FILE = join(DIR_E2E, 'state.json');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(TMP, { recursive: true });

// Semua dapat diubah lewat environment variable (lihat tests/e2e/README.md).
export const BASE = (process.env.JC_BASE || 'http://localhost/uts-loker-laelarustiani-23670004').replace(/\/+$/, '');
export const CLIENT = BASE + '/client/index.html';
export const DOCS = BASE + '/docs/';
export const CHROME = process.env.JC_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const MYSQL = process.env.JC_MYSQL || 'C:/laragon/bin/mysql/mysql-8.0.30-winx64/bin/mysql.exe';
export const DB = process.env.JC_DB || 'lowongan_db';
// Folder web yang disajikan Apache (untuk memeriksa file CV yang diunggah).
export const WWW = (process.env.JC_WWW || 'C:/laragon/www/' + BASE.split('/').pop()).replace(/\/+$/, '');
export const UPLOAD_DIR = WWW + '/server/uploads/cv';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function sql(q) {
  // Normalisasi akhir baris: mysql.exe di Windows mengeluarkan \r\n.
  return execFileSync(MYSQL, ['-uroot', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim().replace(/\r\n/g, '\n');
}
export function kuota() {
  return Number(sql("SELECT COUNT(*) FROM log_api WHERE ip='::1' AND waktu >= DATE_SUB(NOW(), INTERVAL 60 SECOND)"));
}
export async function siapkanKuota(n, label) {
  const batas = 118 - n;
  let c = kuota();
  if (c > batas) {
    console.log(`  [kuota] ${label || ''} terpakai ${c}/120 dalam 60 dtk terakhir, menunggu kuota...`);
    let t = 0;
    while (c > batas && t < 120000) { await sleep(4000); t += 4000; c = kuota(); }
    console.log(`  [kuota] lanjut (terpakai ${c}).`);
  }
}

export function tracker() {
  const rows = [];
  let gagal = 0;
  return {
    cek(nama, kondisi, detail) {
      rows.push({ nama, lulus: !!kondisi });
      if (!kondisi) gagal++;
      console.log(`${kondisi ? 'PASS' : 'FAIL'}  ${nama}${detail !== undefined && detail !== '' ? '  -> ' + detail : ''}`);
      return !!kondisi;
    },
    ringkas() {
      console.log(`\n=== RINGKASAN: ${rows.length - gagal}/${rows.length} PASS, ${gagal} FAIL ===`);
      if (gagal) rows.filter((r) => !r.lulus).forEach((r) => console.log('  GAGAL: ' + r.nama));
      return gagal === 0;
    }
  };
}

export async function bukaBrowser() {
  return chromium.launch({ executablePath: CHROME, headless: true });
}

export async function konteksBaru(browser, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1366, height: 900 }, acceptDownloads: true }, opts || {}));
  const page = await ctx.newPage();
  const log = { consoleErrors: [], pageErrors: [], api: [], external: [], status429: [], responses: [] };
  page.on('console', (m) => { if (m.type() === 'error') log.consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => log.pageErrors.push(String(e)));
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return;
    if (u.includes('/server/')) log.api.push({ method: r.method(), url: u.replace(BASE, ''), auth: r.headers()['authorization'] || '' });
    else if (!u.startsWith(BASE) && !u.startsWith('http://localhost')) log.external.push(u);
  });
  page.on('response', (r) => {
    const u = r.url();
    if (u.includes('/server/')) {
      log.responses.push({ status: r.status(), url: u.replace(BASE, '') });
      if (r.status() === 429) { log.status429.push(u.replace(BASE, '')); console.log('  !! HTTP 429 pada ' + u.replace(BASE, '')); }
    }
  });
  return { ctx, page, log };
}

export async function loginUI(page, username, password, opsi) {
  const o = opsi || {};
  if (o.fresh !== false) {
    // Buka langsung #/login agar tidak memuat landing page (menghemat kuota API).
    await page.goto(CLIENT + '#/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { try { sessionStorage.clear(); } catch (e) {} });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.waitForSelector('#form-login', { timeout: 15000 });
  await page.fill('#login-username', username);
  await page.fill('#login-password', password);
  await page.click('#login-submit');
  await page.waitForSelector('#app-shell', { timeout: 20000 });
  await page.waitForFunction(() => {
    const k = document.querySelector('#konten');
    return k && k.innerText.trim().length > 30 && !k.querySelector('.skeleton');
  }, null, { timeout: 25000 });
  await page.waitForTimeout(350);
}

export async function tungguToast(page, teks, timeout = 15000) {
  await page.waitForFunction((t) => Array.from(document.querySelectorAll('#toast-root .toast')).some((e) => e.innerText.toLowerCase().includes(t.toLowerCase())), teks, { timeout });
  return (await page.locator('#toast-root .toast').last().innerText()).replace(/\s+/g, ' ').trim();
}
export async function toastTerakhir(page) {
  const vals = await page.locator('#toast-root .toast').allInnerTexts();
  return vals.map((s) => s.replace(/\s+/g, ' ').trim());
}
export async function konfirmasi(page) {
  await page.waitForSelector('#modal-root .modal-backdrop [data-ya]', { timeout: 8000 });
  await page.click('#modal-root .modal-backdrop [data-ya]');
  await page.waitForFunction(() => !document.querySelector('#modal-root .modal-backdrop'), null, { timeout: 8000 });
}
export async function tungguSelesai(page, ms = 350) {
  await page.waitForFunction(() => {
    const k = document.querySelector('#konten');
    return k && !k.querySelector('.skeleton') && !k.querySelector('.boot-loading');
  }, null, { timeout: 25000 });
  await page.waitForTimeout(ms);
}
export function cekHeaderApi(t, log, token, label) {
  // Endpoint publik (/publik/*) memang dipanggil landing page tanpa token.
  const tanpaAuth = log.api.filter((a) => !/\/auth\/(login|register)/.test(a.url) && !/\/publik\//.test(a.url));
  const salah = tanpaAuth.filter((a) => a.auth !== 'Bearer ' + token);
  const pakaiAuth = log.api.filter((a) => /\/auth\/(login|register)/.test(a.url) && a.auth);
  t.cek(label + ': semua request API membawa Authorization: Bearer <token>', tanpaAuth.length > 0 && salah.length === 0,
    `${tanpaAuth.length} request, ${salah.length} salah` + (salah.length ? ' | contoh: ' + salah[0].method + ' ' + salah[0].url + ' header=' + (salah[0].auth || '(kosong)') : ''));
  t.cek(label + ': request login/register tidak membawa token', pakaiAuth.length === 0);
  t.cek(label + ': tidak ada panggilan langsung ke API eksternal (Emsifa/Nominatim)', log.external.length === 0, log.external.join(', '));
}
export function fieldMsg(page, inputSel) {
  return page.locator(`.field:has(${inputSel}) .field-msg`).first().innerText();
}
