// =====================================================================
// client/js/main.js -- Seluruh logika frontend HireHub dalam satu berkas
// ---------------------------------------------------------------------
// Berkas ini menggabungkan bagian API, UI, views, landing page publik,
// dan logika aplikasi utama agar frontend hanya memuat satu file JavaScript.
// Urutan bagian:
//   1. API & JWT
//   2. Komponen UI
//   3. Views (HTML builder)
//   4. Landing page publik & halaman cari/detail
//   5. Router, state, event handler, dan inisialisasi aplikasi
// =====================================================================

// =====================================================================
// BAGIAN 1 -- KOMUNIKASI API, JWT, DAN PENANGANAN ERROR
// =====================================================================

// =====================================================================
// client/js/main.js -- Komunikasi dengan REST API HireHub (backend PHP)
// ---------------------------------------------------------------------
// Prinsip keamanan di sisi frontend:
//   1. Token JWT disimpan di sessionStorage (BUKAN localStorage), sehingga
//      otomatis hilang saat tab/browser ditutup.
//   2. SETIAP request melewati JC.api.request() yang menyisipkan header
//      "Authorization: Bearer <token>" bila sesi tersedia.
//   3. Frontend TIDAK memanggil API eksternal (Emsifa/Nominatim) langsung;
//      semua lewat proxy backend /wilayah/*.
//   4. Jika server menjawab 401, sesi dihapus dan pengguna diarahkan
//      kembali ke halaman login (JC.onUnauthorized).
// =====================================================================
(function () {
  'use strict';

  const JC = (window.JC = window.JC || {});
  const KUNCI_TOKEN = 'jc_token';
  const KUNCI_USER = 'jc_user';

  // Menentukan alamat dasar API dari lokasi halaman.
  // Contoh: http://localhost/uts-loker-xxx/client/index.html -> .../server
  // Dapat dioverride lewat query string ?api=http://127.0.0.1:8001 (untuk php -S).
  function deteksiApiBase() {
    try {
      const parameter = new URLSearchParams(window.location.search);
      const dariQuery = parameter.get('api');
      if (dariQuery) {
        return dariQuery.replace(/\/+$/, '');
      }
    } catch (e) { /* abaikan */ }

    const path = window.location.pathname;
    const posisiClient = path.indexOf('/client/');
    if (posisiClient >= 0) {
      return path.slice(0, posisiClient) + '/server';
    }
    if (path.endsWith('/client')) {
      return path.slice(0, -'/client'.length) + '/server';
    }
    return '../server';
  }

  const BASE = deteksiApiBase();

  // ---------------- Manajemen sesi (sessionStorage) ----------------
  function token() {
    try { return window.sessionStorage.getItem(KUNCI_TOKEN) || ''; } catch (e) { return ''; }
  }

  function user() {
    try {
      const mentah = window.sessionStorage.getItem(KUNCI_USER);
      return mentah ? JSON.parse(mentah) : null;
    } catch (e) { return null; }
  }

  function simpanSesi(tokenBaru, userBaru) {
    window.sessionStorage.setItem(KUNCI_TOKEN, tokenBaru);
    window.sessionStorage.setItem(KUNCI_USER, JSON.stringify(userBaru));
  }

  function hapusSesi() {
    try {
      window.sessionStorage.removeItem(KUNCI_TOKEN);
      window.sessionStorage.removeItem(KUNCI_USER);
    } catch (e) { /* abaikan */ }
  }

  // ---------------- Request helper ----------------
  // opsi: { method, body (objek JSON), formData (FormData), responsTipe: 'json'|'blob', auth }
  // Melempar objek error { status, pesan, data } bila gagal.
  async function request(path, opsi) {
    const o = opsi || {};
    const method = o.method || 'GET';
    const headers = {};
    headers['Accept'] = o.responsTipe === 'blob' ? '*/*' : 'application/json';

    // Selalu sertakan JWT bila ada (termasuk endpoint publik /wilayah agar konsisten).
    const t = token();
    if (t) {
      headers['Authorization'] = 'Bearer ' + t;
    }

    let body;
    if (o.formData) {
      body = o.formData; // browser mengatur Content-Type multipart + boundary
    } else if (o.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(o.body);
    }

    let res;
    try {
      res = await fetch(BASE + path, { method: method, headers: headers, body: body });
    } catch (e) {
      throw {
        status: 0,
        pesan: 'Tidak dapat terhubung ke server API. Pastikan Apache/MySQL berjalan lalu coba lagi.',
        data: null
      };
    }

    // ---- Unduhan file (blob), mis. CV ----
    if (o.responsTipe === 'blob') {
      if (!res.ok) {
        let data = null;
        try { data = await res.json(); } catch (e) { /* bukan JSON */ }
        throw {
          status: res.status,
          pesan: (data && data.pesan) || ('Gagal mengunduh file (HTTP ' + res.status + ')'),
          data: data
        };
      }
      return await res.blob();
    }

    // ---- Respons JSON ----
    let data = null;
    try { data = await res.json(); } catch (e) { /* body kosong / bukan JSON */ }

    if (!res.ok) {
      const err = {
        status: res.status,
        pesan: (data && data.pesan) || ('Terjadi kesalahan pada server (HTTP ' + res.status + ')'),
        data: data
      };

      // Sesi tidak valid / kedaluwarsa -> beri tahu aplikasi utama.
      // (Kegagalan login biasa tidak memicu logout paksa.)
      const bukanLogin = !path.startsWith('/auth/login') && !path.startsWith('/login');
      if (res.status === 401 && bukanLogin && o.auth !== false) {
        if (typeof JC.onUnauthorized === 'function') {
          JC.onUnauthorized(err);
        }
      }
      throw err;
    }

    return data;
  }

  // Mengunduh file dari endpoint ber-JWT lalu menyimpannya lewat browser.
  async function unduh(path, namaFile) {
    const blob = await request(path, { responsTipe: 'blob' });
    const url = URL.createObjectURL(blob);
    const tautan = document.createElement('a');
    tautan.href = url;
    tautan.download = namaFile;
    document.body.appendChild(tautan);
    tautan.click();
    tautan.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  // Menyusun query string dari objek; nilai kosong/null/undefined dilewati.
  function query(params) {
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(function (kunci) {
      const nilai = params[kunci];
      if (nilai === '' || nilai === null || nilai === undefined || nilai === false) {
        return;
      }
      q.append(kunci, nilai === true ? '1' : nilai);
    });
    const hasil = q.toString();
    return hasil ? '?' + hasil : '';
  }

  JC.api = {
    base: BASE,
    token: token,
    user: user,
    simpanSesi: simpanSesi,
    hapusSesi: hapusSesi,
    request: request,
    unduh: unduh,
    query: query
  };
})();

// =====================================================================
// BAGIAN 2 -- KOMPONEN UI YANG DIPAKAI ULANG
// =====================================================================

// =====================================================================
// client/js/main.js -- Komponen tampilan yang dipakai ulang
// ---------------------------------------------------------------------
// Berisi: ikon SVG, escape HTML (anti-XSS), toast, modal, konfirmasi,
// format tanggal, badge, skeleton loading, empty state, dan peta
// skematis Indonesia untuk menampilkan koordinat lowongan (tanpa
// memanggil layanan peta eksternal dari browser).
// =====================================================================
(function () {
  'use strict';

  const JC = (window.JC = window.JC || {});

  // ---------------- Escape HTML ----------------
  function esc(nilai) {
    return String(nilai === null || nilai === undefined ? '' : nilai)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------------- Ikon SVG (gaya garis, mewarisi warna teks) ----------------
  const JALUR_IKON = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    briefcase: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M2.5 12.5h19"/>',
    file: '<path d="M14 2.5H7A2 2 0 0 0 5 4.5v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5z"/><path d="M14 2.5v5h5"/><path d="M9 13h6M9 17h6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    pin: '<path d="M21 10c0 7-9 12-9 12S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
    left: '<path d="M15 18l-6-6 6-6"/>',
    right: '<path d="M9 18l6-6-6-6"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01M12 6h.01M12 10h.01M12 14h.01"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>'
  };

  function ikon(nama, ukuran) {
    const isi = JALUR_IKON[nama] || JALUR_IKON.info;
    const s = ukuran || 18;
    return '<svg class="ikon" xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      isi + '</svg>';
  }

  // ---------------- Format tanggal Indonesia ----------------
  const NAMA_BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function formatTanggal(nilai, denganJam) {
    if (!nilai) { return '-'; }
    const teks = String(nilai).replace(' ', 'T');
    const d = new Date(teks);
    if (isNaN(d.getTime())) { return String(nilai); }
    let hasil = d.getDate() + ' ' + NAMA_BULAN[d.getMonth()] + ' ' + d.getFullYear();
    if (denganJam !== false) {
      const jam = String(d.getHours()).padStart(2, '0');
      const menit = String(d.getMinutes()).padStart(2, '0');
      hasil += ', ' + jam + '.' + menit;
    }
    return hasil;
  }

  function inisial(nama) {
    const bagian = String(nama || '?').trim().split(/\s+/).filter(Boolean);
    if (!bagian.length) { return '?'; }
    const a = bagian[0].charAt(0);
    const b = bagian.length > 1 ? bagian[bagian.length - 1].charAt(0) : '';
    return (a + b).toUpperCase();
  }

  // ---------------- Badge ----------------
  function badge(teks, kelas) {
    return '<span class="badge ' + (kelas || 'badge-netral') + '">' + esc(teks) + '</span>';
  }

  function badgeRole(role) {
    const peta = { admin: 'badge-ungu', perekrut: 'badge-biru', pelamar: 'badge-teal' };
    return badge(role, peta[role] || 'badge-netral');
  }

  function kelasStatusLamaran(status) {
    return {
      Menunggu: 'badge-kuning',
      Diproses: 'badge-biru',
      Diterima: 'badge-hijau',
      Ditolak: 'badge-merah'
    }[status] || 'badge-netral';
  }

  function badgeStatus(status) {
    return badge(status, kelasStatusLamaran(status));
  }

  function kelasTipe(tipe) {
    return {
      'Full-time': 'badge-biru',
      'Part-time': 'badge-netral',
      'Internship': 'badge-kuning',
      'Remote': 'badge-teal',
      'Hybrid': 'badge-ungu',
      'Kontrak': 'badge-kuning'
    }[tipe] || 'badge-netral';
  }

  function kelasStatusHttp(status) {
    if (status >= 200 && status < 300) { return 'badge-hijau'; }
    if (status >= 300 && status < 400) { return 'badge-biru'; }
    if (status >= 400 && status < 500) { return 'badge-kuning'; }
    return 'badge-merah';
  }

  // ---------------- Toast (notifikasi mengambang) ----------------
  const IKON_TOAST = { sukses: 'check', gagal: 'alert', peringatan: 'alert', info: 'info' };

  function toast(pesan, tipe, durasi) {
    const root = document.getElementById('toast-root');
    if (!root) { return; }
    const t = tipe || 'info';
    const el = document.createElement('div');
    el.className = 'toast toast-' + t;
    el.setAttribute('role', t === 'gagal' ? 'alert' : 'status');
    el.innerHTML = '<span class="toast-ikon">' + ikon(IKON_TOAST[t] || 'info', 18) + '</span>' +
      '<span class="toast-pesan">' + esc(pesan) + '</span>' +
      '<button type="button" class="toast-tutup" aria-label="Tutup notifikasi">' + ikon('x', 14) + '</button>';

    root.appendChild(el);
    window.requestAnimationFrame(function () { el.classList.add('tampil'); });

    let timer = null;
    function tutup() {
      window.clearTimeout(timer);
      el.classList.add('keluar');
      window.setTimeout(function () { el.remove(); }, 220);
    }
    el.querySelector('.toast-tutup').addEventListener('click', tutup);
    timer = window.setTimeout(tutup, durasi || (t === 'gagal' ? 6000 : 4200));
  }

  // ---------------- Modal ----------------
  // Parameter: { judul, isi (HTML), footer (HTML), lebar (css), saatTutup (fn) }
  function modal(opsi) {
    const o = opsi || {};
    const root = document.getElementById('modal-root');
    const bungkus = document.createElement('div');
    bungkus.className = 'modal-backdrop';
    bungkus.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(o.judul || 'Dialog') + '" style="max-width:' + (o.lebar || '560px') + '">' +
        '<div class="modal-head">' +
          '<h3 class="modal-judul">' + esc(o.judul || '') + '</h3>' +
          '<button type="button" class="btn-ikon" data-tutup-modal aria-label="Tutup dialog">' + ikon('x', 18) + '</button>' +
        '</div>' +
        '<div class="modal-body">' + (o.isi || '') + '</div>' +
        (o.footer ? '<div class="modal-foot">' + o.footer + '</div>' : '') +
      '</div>';

    root.appendChild(bungkus);
    document.body.classList.add('modal-terbuka');
    window.requestAnimationFrame(function () { bungkus.classList.add('tampil'); });

    let sudahTutup = false;
    function tutup() {
      if (sudahTutup) { return; }
      sudahTutup = true;
      bungkus.classList.remove('tampil');
      document.removeEventListener('keydown', saatEscape);
      window.setTimeout(function () {
        bungkus.remove();
        if (!root.querySelector('.modal-backdrop')) { document.body.classList.remove('modal-terbuka'); }
      }, 180);
      if (typeof o.saatTutup === 'function') { o.saatTutup(); }
    }

    function saatEscape(ev) {
      if (ev.key === 'Escape') { tutup(); }
    }
    document.addEventListener('keydown', saatEscape);

    bungkus.addEventListener('mousedown', function (ev) {
      if (ev.target === bungkus) { tutup(); }
    });
    bungkus.querySelector('[data-tutup-modal]').addEventListener('click', tutup);

    // Fokus ke elemen pertama yang bisa diisi/diklik di dalam modal.
    const fokusPertama = bungkus.querySelector('input:not([type="hidden"]), select, textarea, button:not([data-tutup-modal])');
    if (fokusPertama) { window.setTimeout(function () { fokusPertama.focus(); }, 60); }

    return { bungkus: bungkus, tutup: tutup, body: bungkus.querySelector('.modal-body') };
  }

  // Dialog konfirmasi -> Promise<boolean>
  function konfirmasi(opsi) {
    const o = opsi || {};
    return new Promise(function (selesai) {
      let dijawab = false;
      const m = modal({
        judul: o.judul || 'Konfirmasi',
        lebar: '440px',
        isi: '<p class="modal-teks">' + esc(o.pesan || 'Lanjutkan aksi ini?') + '</p>',
        footer: '<button type="button" class="btn btn-outline" data-batal>Batal</button>' +
          '<button type="button" class="btn ' + (o.tipe === 'utama' ? 'btn-primary' : 'btn-danger') + '" data-ya>' + esc(o.tombol || 'Ya, lanjutkan') + '</button>',
        saatTutup: function () { if (!dijawab) { selesai(false); } }
      });
      m.bungkus.querySelector('[data-batal]').addEventListener('click', function () { m.tutup(); });
      m.bungkus.querySelector('[data-ya]').addEventListener('click', function () {
        dijawab = true;
        m.tutup();
        selesai(true);
      });
    });
  }

  // ---------------- Status tombol & form ----------------
  function tombolSibuk(btn, sibuk, teksSibuk) {
    if (!btn) { return; }
    if (sibuk) {
      if (!btn.dataset.asli) { btn.dataset.asli = btn.innerHTML; }
      btn.disabled = true;
      btn.classList.add('sedang-sibuk');
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>' + esc(teksSibuk || 'Memproses...') + '</span>';
    } else {
      if (btn.dataset.asli) {
        btn.innerHTML = btn.dataset.asli;
        delete btn.dataset.asli;
      }
      btn.disabled = false;
      btn.classList.remove('sedang-sibuk');
    }
  }

  function bersihkanError(form) {
    if (!form) { return; }
    form.querySelectorAll('.is-invalid').forEach(function (el) { el.classList.remove('is-invalid'); });
    form.querySelectorAll('.field-msg').forEach(function (el) { el.textContent = ''; });
    const kotak = form.querySelector('[data-error-form]');
    if (kotak) { kotak.textContent = ''; kotak.classList.remove('tampil'); }
  }

  function errorField(input, pesan) {
    if (!input) { return; }
    input.classList.add('is-invalid');
    const field = input.closest('.field');
    const kotak = field ? field.querySelector('.field-msg') : null;
    if (kotak) { kotak.textContent = pesan; }
    if (!input.dataset.fokusTertunda) {
      input.dataset.fokusTertunda = '1';
      window.setTimeout(function () { input.focus(); delete input.dataset.fokusTertunda; }, 10);
    }
  }

  function tampilkanErrorForm(kotak, pesan) {
    if (!kotak) { return; }
    kotak.textContent = pesan || '';
    kotak.classList.toggle('tampil', Boolean(pesan));
  }

  // ---------------- Skeleton & empty state ----------------
  function skeleton(baris) {
    let html = '<div class="skeleton-wrap" aria-label="Memuat data">';
    for (let i = 0; i < (baris || 3); i++) {
      html += '<div class="skeleton-kartu"><div class="skeleton sk-garis sk-pendek"></div>' +
        '<div class="skeleton sk-garis sk-judul"></div>' +
        '<div class="skeleton sk-garis"></div>' +
        '<div class="skeleton sk-garis sk-sedang"></div></div>';
    }
    return html + '</div>';
  }

  function kosong(ikonNama, judul, pesan, aksiHtml) {
    return '<div class="kosong">' +
      '<div class="kosong-ikon">' + ikon(ikonNama || 'info', 28) + '</div>' +
      '<h3>' + esc(judul || 'Belum ada data') + '</h3>' +
      '<p>' + esc(pesan || '') + '</p>' +
      (aksiHtml || '') + '</div>';
  }

  function panelKesalahan(pesan) {
    return '<div class="panel-kesalahan">' +
      '<div class="kosong-ikon">' + ikon('alert', 28) + '</div>' +
      '<h3>Terjadi kendala</h3><p>' + esc(pesan || 'Data tidak dapat dimuat.') + '</p>' +
      '<button type="button" class="btn btn-primary" data-aksi="muat-ulang">' + ikon('refresh', 16) + ' Coba Lagi</button>' +
      '</div>';
  }

  // ---------------- Peta skematis Indonesia ----------------
  // Menggambar siluet kepulauan sederhana (SVG) dan menandai posisi
  // koordinat lowongan. Tidak ada request ke layanan peta eksternal.
  function batasi(nilai, min, max) {
    return Math.max(min, Math.min(max, nilai));
  }

  function petaMini(lat, lon, label) {
    const la = Number(lat);
    const lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo) || lat === null || lon === null || lat === '' || lon === '') {
      return '';
    }
    // Batas kasar wilayah Indonesia: lon 94..142, lat 6..-11
    const x = batasi(12 + ((lo - 94) / (142 - 94)) * 456, 10, 470);
    const y = batasi(12 + ((6 - la) / (6 - (-11))) * 216, 10, 230);
    const koordinat = la.toFixed(5) + ', ' + lo.toFixed(5);
    const urlOsm = 'https://www.openstreetmap.org/?mlat=' + encodeURIComponent(la) +
      '&mlon=' + encodeURIComponent(lo) + '#map=14/' + encodeURIComponent(la) + '/' + encodeURIComponent(lo);

    return '<div class="peta-mini">' +
      '<svg viewBox="0 0 480 252" role="img" aria-label="Peta skematis lokasi ' + esc(label || 'lowongan') + '">' +
        '<defs>' +
          '<linearGradient id="laut-jc" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="#dbeafe"/><stop offset="1" stop-color="#ccfbf1"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<rect x="0" y="0" width="480" height="252" rx="16" fill="url(#laut-jc)"/>' +
        // Garis lintang/bujur dekoratif
        '<g stroke="#93c5fd" stroke-width="1" stroke-dasharray="3 5" opacity=".55">' +
          '<path d="M0 63h480M0 126h480M0 189h480M96 0v252M192 0v252M288 0v252M384 0v252"/>' +
        '</g>' +
        // Siluet kepulauan (penyederhanaan visual)
        '<g fill="#ffffff" fill-opacity=".72" stroke="#60a5fa" stroke-width="1.4" stroke-linejoin="round">' +
          '<path d="M28 58 L64 32 L108 44 L118 80 L96 112 L102 148 L72 166 L52 122 L36 92 Z"/>' +        // Sumatra
          '<path d="M124 176 L176 170 L238 180 L268 190 L238 198 L176 190 L130 190 Z"/>' +             // Jawa
          '<path d="M152 68 L186 46 L224 52 L234 86 L222 122 L194 142 L166 122 L150 96 Z"/>' +        // Kalimantan
          '<path d="M258 62 L272 46 L284 62 L282 84 L300 88 L308 108 L284 112 L268 138 L256 118 L250 94 Z"/>' + // Sulawesi
          '<path d="M282 196 L300 190 L324 194 L328 204 L304 208 L284 206 Z"/>' +                       // Nusa Tenggara
          '<path d="M362 82 L398 68 L440 72 L458 92 L444 118 L408 126 L376 112 L356 98 Z"/>' +         // Papua
          '<circle cx="266" cy="198" r="8"/>' +                                                          // Bali
        '</g>' +
        // Penanda lokasi
        '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')">' +
          '<circle r="17" fill="#2f5bea" opacity=".16"/>' +
          '<circle r="10" fill="#2f5bea" opacity=".26"/>' +
          '<path d="M0 -13 C-7 -13 -12 -8 -12 -1 C-12 8 0 20 0 20 C0 20 12 8 12 -1 C12 -8 7 -13 0 -13 Z" fill="#2f5bea" stroke="#ffffff" stroke-width="2.2"/>' +
          '<circle cy="-1" r="4" fill="#ffffff"/>' +
        '</g>' +
        '<text x="16" y="240" class="peta-kredit" font-size="11" fill="#1e3a8a" opacity=".7">Peta skematis Indonesia — bukan skala sebenarnya</text>' +
      '</svg>' +
      '<div class="peta-kaki">' +
        '<span class="peta-koordinat">' + ikon('pin', 15) + ' ' + esc(koordinat) + '</span>' +
        '<a class="peta-tautan" href="' + urlOsm + '" target="_blank" rel="noopener noreferrer">Lihat di OpenStreetMap ' + ikon('globe', 14) + '</a>' +
      '</div>' +
    '</div>';
  }

  JC.ui = {
    esc: esc,
    ikon: ikon,
    formatTanggal: formatTanggal,
    inisial: inisial,
    badge: badge,
    badgeRole: badgeRole,
    badgeStatus: badgeStatus,
    kelasStatusLamaran: kelasStatusLamaran,
    kelasTipe: kelasTipe,
    kelasStatusHttp: kelasStatusHttp,
    toast: toast,
    modal: modal,
    konfirmasi: konfirmasi,
    tombolSibuk: tombolSibuk,
    bersihkanError: bersihkanError,
    errorField: errorField,
    tampilkanErrorForm: tampilkanErrorForm,
    skeleton: skeleton,
    kosong: kosong,
    panelKesalahan: panelKesalahan,
    petaMini: petaMini
  };
})();

// =====================================================================
// BAGIAN 3 -- HTML BUILDER / TAMPILAN PER HALAMAN
// =====================================================================

// =====================================================================
// client/js/main.js -- Komponen tampilan (HTML builder) HireHub
// ---------------------------------------------------------------------
// Semua fungsi di sini murni menghasilkan string HTML. Logika data &
// event ada di bagian aplikasi. Setiap nilai dinamis WAJIB melewati esc() agar
// aman dari XSS.
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// =====================================================================
(function () {
  'use strict';

  const JC = (window.JC = window.JC || {});
  const U = JC.ui;
  const esc = U.esc;
  const ikon = U.ikon;

  const TIPE_PEKERJAAN = ['Full-time', 'Part-time', 'Kontrak', 'Internship', 'Remote', 'Hybrid'];
  const STATUS_LAMARAN = ['Menunggu', 'Diproses', 'Diterima', 'Ditolak'];

  const LABEL_SUMBER = {
    jaringan: 'data langsung dari layanan',
    cache: 'data cache tersimpan',
    cache_lama: 'cache lama (layanan sedang gangguan)',
    fallback: 'data cadangan'
  };

  // Membuat daftar <option> dari array string sederhana.
  function opsi(daftar, terpilih) {
    return daftar.map(function (nilai) {
      return '<option value="' + esc(nilai) + '"' + (String(nilai) === String(terpilih) ? ' selected' : '') + '>' + esc(nilai) + '</option>';
    }).join('');
  }

  // Membuat <option> wilayah {id, nama} dari backend /wilayah/*.
  function opsiWilayah(daftar, terpilih) {
    return (daftar || []).map(function (w) {
      return '<option value="' + esc(w.id) + '"' + (String(w.id) === String(terpilih) ? ' selected' : '') + '>' + esc(w.nama) + '</option>';
    }).join('');
  }

  // ------------------------------------------------------------------
  // Halaman autentikasi
  // ------------------------------------------------------------------
  function heroAuth() {
    const fitur = [
      ['search', 'Cari lowongan dengan filter kata kunci, wilayah, tipe, dan lokasi'],
      ['upload', 'Pelamar mengunggah CV dan memantau status lamaran secara langsung'],
      ['briefcase', 'Perekrut mengelola lowongan serta menyeleksi lamaran yang masuk'],
      ['pin', 'Lokasi lowongan ditampilkan pada peta beserta koordinatnya']
    ];
    return `
      <section class="auth-hero">
        <a class="brand-plate auth-brand" href="#/beranda" aria-label="HireHub - Beranda" title="Kembali ke beranda HireHub">
          <img src="assets/hirehub-logo.png" alt="HireHub" width="848" height="264">
        </a>
        <div>
          <h1 class="auth-hero-judul">Temukan pekerjaan impian, <span>hubungkan talenta</span> dengan peluang.</h1>
          <p class="auth-hero-sub">HireHub mempertemukan pelamar, perekrut, dan admin dalam satu portal rekrutmen: pencarian lowongan, pengiriman lamaran, hingga pemantauan log API.</p>
          <ul class="auth-fitur">
            ${fitur.map(function (f) {
              return '<li><span class="fitur-ikon">' + ikon(f[0], 16) + '</span>' + esc(f[1]) + '</li>';
            }).join('')}
          </ul>
        </div>
        <div class="auth-hero-kaki">Proyek Akhir Teknologi Web Service<br>Laela Rustiani (23670004) &middot; Kelas R7D</div>
      </section>`;
  }

  function halamanLogin(prefill) {
    const p = prefill || {};
    return `
      <div class="auth-layout">
        ${heroAuth()}
        <section class="auth-panel">
          <div class="auth-card">
            <p class="auth-kembali"><a href="#/beranda">${ikon('left', 14)} Kembali ke Beranda</a></p>
            <h2 class="auth-judul">Masuk ke akun Anda</h2>
            <p class="auth-sub">Gunakan username dan password yang terdaftar untuk mengakses dashboard HireHub.</p>
            <div class="form-error" data-error-form role="alert"></div>
            <form id="form-login" novalidate>
              <div class="field">
                <label for="login-username">Username</label>
                <div class="input-grup">
                  <span class="ikon-kiri">${ikon('user', 17)}</span>
                  <input class="input" id="login-username" name="username" type="text" autocomplete="username" placeholder="Masukkan username" maxlength="50" value="${esc(p.username || '')}">
                </div>
                <span class="field-msg"></span>
              </div>
              <div class="field">
                <label for="login-password">Password</label>
                <div class="input-grup">
                  <span class="ikon-kiri">${ikon('lock', 17)}</span>
                  <input class="input ber-ikon-kanan" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Masukkan password" maxlength="72" value="${esc(p.password || '')}">
                  <button type="button" class="tombol-lihat" data-lihat-password="login-password" aria-label="Tampilkan atau sembunyikan password">${ikon('eye', 17)}</button>
                </div>
                <span class="field-msg"></span>
              </div>
              <button type="submit" class="btn btn-primary btn-lg btn-blok" id="login-submit">${ikon('logout', 18)} Masuk</button>
            </form>
            <p class="auth-alt">Belum punya akun? <a href="#/register">Registrasi sebagai pelamar</a></p>
            <div class="demo-akun">
              <div class="demo-akun-judul">Akun demo (klik untuk mengisi)</div>
              <div class="demo-akun-daftar">
                <button type="button" class="chip-demo" data-demo-username="admin" data-demo-password="admin123">${ikon('lock', 13)} Admin</button>
                <button type="button" class="chip-demo" data-demo-username="perekrut" data-demo-password="perekrut123">${ikon('lock', 13)} Perekrut</button>
                <button type="button" class="chip-demo" data-demo-username="pelamar" data-demo-password="pelamar123">${ikon('lock', 13)} Pelamar</button>
              </div>
            </div>
          </div>
        </section>
      </div>`;
  }

  function halamanRegister() {
    return `
      <div class="auth-layout">
        ${heroAuth()}
        <section class="auth-panel">
          <div class="auth-card">
            <p class="auth-kembali"><a href="#/beranda">${ikon('left', 14)} Kembali ke Beranda</a></p>
            <h2 class="auth-judul">Daftar akun pelamar</h2>
            <p class="auth-sub">Buat akun untuk mulai mencari lowongan dan mengirim lamaran. Akun baru otomatis memiliki role <strong>Pelamar</strong>.</p>
            <div class="form-error" data-error-form role="alert"></div>
            <form id="form-register" novalidate>
              <div class="field">
                <label for="reg-nama">Nama Lengkap</label>
                <div class="input-grup">
                  <span class="ikon-kiri">${ikon('user', 17)}</span>
                  <input class="input" id="reg-nama" name="nama" type="text" autocomplete="name" placeholder="Contoh: Budi Santoso" maxlength="100">
                </div>
                <span class="field-msg"></span>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="reg-username">Username</label>
                  <input class="input" id="reg-username" name="username" type="text" autocomplete="username" placeholder="4-30 huruf/angka" maxlength="30">
                  <span class="field-msg"></span>
                </div>
                <div class="field">
                  <label for="reg-email">Email</label>
                  <input class="input" id="reg-email" name="email" type="email" autocomplete="email" placeholder="nama@email.com" maxlength="100">
                  <span class="field-msg"></span>
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="reg-password">Password</label>
                  <input class="input" id="reg-password" name="password" type="password" autocomplete="new-password" placeholder="Minimal 8 karakter" maxlength="72">
                  <span class="field-msg"></span>
                </div>
                <div class="field">
                  <label for="reg-password2">Ulangi Password</label>
                  <input class="input" id="reg-password2" name="password2" type="password" autocomplete="new-password" placeholder="Ketik ulang password" maxlength="72">
                  <span class="field-msg"></span>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-lg btn-blok" id="reg-submit">${ikon('check', 18)} Daftar Sekarang</button>
            </form>
            <p class="auth-alt">Sudah punya akun? <a href="#/login">Masuk di sini</a></p>
            <div class="demo-akun">
              <div class="demo-akun-judul">Informasi</div>
              <p class="teks-kecil muted" style="margin:0;line-height:1.55">Role <strong>Perekrut</strong> atau <strong>Admin</strong> diberikan oleh Admin melalui menu <em>Pengguna</em>. Jangan bagikan password Anda kepada siapa pun.</p>
            </div>
          </div>
        </section>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Kerangka aplikasi (sidebar + topbar) setelah login
  // ------------------------------------------------------------------
  function appShell(user) {
    const menu = [
      { kunci: 'dashboard', label: 'Dashboard', ikon: 'dashboard', href: '#/dashboard', semua: true },
      { kunci: 'lowongan', label: user.role === 'perekrut' ? 'Lowongan Saya' : (user.role === 'pelamar' ? 'Cari Lowongan' : 'Kelola Lowongan'), ikon: 'briefcase', href: '#/lowongan', semua: true },
      { kunci: 'lamaran', label: user.role === 'pelamar' ? 'Lamaran Saya' : (user.role === 'perekrut' ? 'Lamaran Masuk' : 'Semua Lamaran'), ikon: 'file', href: '#/lamaran', semua: true },
      { kunci: 'pengguna', label: 'Pengguna', ikon: 'users', href: '#/pengguna', hanya: ['admin'] },
      { kunci: 'log', label: 'Log Sistem', ikon: 'activity', href: '#/log', hanya: ['admin'] }
    ];
    const item = function (m) {
      return '<a class="nav-link" data-nav="' + m.kunci + '" href="' + m.href + '">' + ikon(m.ikon, 18) + '<span>' + esc(m.label) + '</span></a>';
    };
    const utama = menu.filter(function (m) { return m.semua || (m.hanya && m.hanya.indexOf(user.role) >= 0); });

    return `
      <div class="app-shell" id="app-shell">
        <aside class="sidebar" id="sidebar" aria-label="Navigasi utama">
          <a class="brand-plate brand-plate-sidebar" href="#/dashboard" aria-label="HireHub - Dashboard">
            <img src="assets/hirehub-logo.png" alt="HireHub" width="848" height="264">
          </a>
          <div class="nav-label">Menu Utama</div>
          <nav class="nav">
            ${utama.map(item).join('')}
          </nav>
          <div class="nav-label">Akun</div>
          <nav class="nav">
            <a class="nav-link" data-nav="profil" href="#/profil">${ikon('user', 18)}<span>Profil Saya</span></a>
          </nav>
          <div class="sidebar-foot">
            <div class="proyek-kartu">
              <strong>HireHub</strong>
              Portal Lowongan Kerja &amp; Rekrutmen<br>
              Proyek Akhir Teknologi Web Service
            </div>
          </div>
        </aside>
        <div class="sidebar-overlay" data-aksi="tutup-sidebar"></div>
        <div class="main-area">
          <header class="topbar">
            <button type="button" class="btn-ikon hamburger" data-aksi="buka-sidebar" aria-label="Buka menu navigasi">${ikon('menu', 22)}</button>
            <div class="topbar-judul" id="judul-halaman">Dashboard</div>
            <div class="topbar-aksi">
              <div class="topbar-user">
                <span class="avatar" aria-hidden="true">${esc(U.inisial(user.nama))}</span>
                <span class="topbar-user-teks">
                  <strong>${esc(user.nama)}</strong>
                  <small>${esc(user.username)} &middot; ${esc(user.role)}</small>
                </span>
              </div>
              <button type="button" class="btn btn-outline btn-sm" data-aksi="logout" title="Keluar dari akun">${ikon('logout', 16)} <span class="sembunyi-xs">Keluar</span></button>
            </div>
          </header>
          <main class="konten" id="konten"></main>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Komponen umum halaman
  // ------------------------------------------------------------------
  function kepala(opsi) {
    const o = opsi || {};
    return `
      <div class="kepala-halaman">
        <div>
          <h1>${esc(o.judul || '')}</h1>
          ${o.sub ? '<p>' + esc(o.sub) + '</p>' : ''}
        </div>
        ${o.aksi ? '<div class="kepala-aksi">' + o.aksi + '</div>' : ''}
      </div>`;
  }

  function sambutan(judul, teks, aksiHtml) {
    return `
      <section class="sambutan">
        <div>
          <h1>${esc(judul)}</h1>
          <p>${esc(teks)}</p>
        </div>
        ${aksiHtml ? '<div class="sambutan-aksi">' + aksiHtml + '</div>' : ''}
      </section>`;
  }

  function kartuStat(ikonNama, warna, label, nilai, sub) {
    return `
      <div class="kartu-stat">
        <span class="kartu-stat-ikon var-${esc(warna)}">${ikon(ikonNama, 21)}</span>
        <div class="kartu-stat-isi">
          <div class="kartu-stat-label">${esc(label)}</div>
          <div class="kartu-stat-nilai">${esc(nilai)}</div>
          ${sub ? '<div class="kartu-stat-sub">' + esc(sub) + '</div>' : ''}
        </div>
      </div>`;
  }

  function catatanApi(teks, jenis) {
    if (!teks) { return ''; }
    return '<div class="catatan-api ' + (jenis || '') + '">' + ikon(jenis === 'sukses' ? 'check' : 'alert', 16) + '<span>' + esc(teks) + '</span></div>';
  }

  function pesanSumber(sumber, peringatan) {
    if (peringatan) { return catatanApi(peringatan, 'peringatan'); }
    if (sumber && sumber !== 'jaringan') {
      return catatanApi('Sumber data wilayah: ' + (LABEL_SUMBER[sumber] || sumber) + '.', 'info');
    }
    return '';
  }

  function paginasi(meta, satuan) {
    if (!meta || !meta.total) { return ''; }
    const page = Number(meta.page) || 1;
    const totalHalaman = Number(meta.total_halaman) || 0;
    const perPage = Number(meta.per_page) || 0;
    const awal = (page - 1) * perPage + 1;
    const akhir = Math.min(meta.total, page * perPage);
    const nama = satuan || 'data';
    return `
      <div class="paginasi">
        <div class="paginasi-info">Menampilkan <strong>${awal}&ndash;${akhir}</strong> dari <strong>${meta.total}</strong> ${esc(nama)} &middot; Halaman ${page} dari ${Math.max(totalHalaman, 1)}</div>
        <div class="paginasi-tombol">
          <button type="button" class="btn btn-outline btn-sm" data-aksi="halaman" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${ikon('left', 15)} Sebelumnya</button>
          <button type="button" class="btn btn-outline btn-sm" data-aksi="halaman" data-page="${page + 1}" ${page >= totalHalaman ? 'disabled' : ''}>Berikutnya ${ikon('right', 15)}</button>
        </div>
      </div>`;
  }

  function badgeSumber(sumber) {
    const peta = { jaringan: 'badge-hijau', cache: 'badge-biru', cache_lama: 'badge-kuning', fallback: 'badge-merah' };
    return U.badge(sumber || '-', peta[sumber] || 'badge-netral');
  }

  function durasi(ms) {
    if (ms === null || ms === undefined) { return '-'; }
    if (ms >= 1000) { return (ms / 1000).toFixed(2).replace('.', ',') + ' dtk'; }
    return ms + ' ms';
  }

  // ------------------------------------------------------------------
  // Lowongan: toolbar filter, kartu, detail, form
  // ------------------------------------------------------------------
  function toolbarLowongan(masukan) {
    const o = masukan || {};
    const f = o.filter || {};
    const provinsi = o.provinsi || [];
    const peran = o.peran || 'pelamar';
    const urut = String(f.urut || 'created_at|desc');

    const opsiUrut = [
      ['created_at|desc', 'Terbaru'],
      ['created_at|asc', 'Terlama'],
      ['posisi|asc', 'Posisi (A-Z)'],
      ['perusahaan|asc', 'Perusahaan (A-Z)'],
      ['lokasi|asc', 'Lokasi (A-Z)']
    ];

    let pilihProvinsi = '<option value="">' + (o.memuatProvinsi ? 'Memuat provinsi...' : 'Semua provinsi') + '</option>' + opsiWilayah(provinsi, f.provinsi_id);

    let kontrolMilik = '';
    if (peran === 'perekrut') {
      kontrolMilik = `
        <div class="field">
          <label for="f-milik">Cakupan</label>
          <select class="select" id="f-milik" name="milik_saya">
            <option value="1" ${String(f.milik_saya || '1') === '1' ? 'selected' : ''}>Hanya milik saya</option>
            <option value="0" ${String(f.milik_saya) === '0' ? 'selected' : ''}>Semua lowongan</option>
          </select>
        </div>`;
    }

    return `
      <form class="toolbar" id="form-filter-lowongan" novalidate>
        <div class="field cari">
          <label for="f-q">Cari Lowongan</label>
          <input class="input" id="f-q" name="q" type="search" placeholder="Posisi, perusahaan, lokasi..." maxlength="100" value="${esc(f.q || '')}">
        </div>
        <div class="field">
          <label for="f-provinsi">Provinsi</label>
          <select class="select" id="f-provinsi" name="provinsi_id">${pilihProvinsi}</select>
        </div>
        <div class="field sempit">
          <label for="f-tipe">Tipe</label>
          <select class="select" id="f-tipe" name="tipe">
            <option value="">Semua tipe</option>
            ${opsi(TIPE_PEKERJAAN, f.tipe || '')}
          </select>
        </div>
        <div class="field sempit">
          <label for="f-urut">Urutkan</label>
          <select class="select" id="f-urut" name="urut">
            ${opsiUrut.map(function (u) {
              return '<option value="' + u[0] + '"' + (urut === u[0] ? ' selected' : '') + '>' + esc(u[1]) + '</option>';
            }).join('')}
          </select>
        </div>
        ${kontrolMilik}
        <div class="toolbar-aksi">
          <button type="submit" class="btn btn-primary" id="filter-submit">${ikon('search', 16)} Terapkan</button>
          <button type="button" class="btn btn-outline" data-aksi="reset-filter">Reset</button>
        </div>
      </form>
      ${o.peringatanProvinsi ? catatanApi(o.peringatanProvinsi, 'peringatan') : ''}`;
  }

  function kartuLowongan(item, opsi) {
    const o = opsi || {};
    const wilayah = [item.kota_nama, item.provinsi_nama].filter(Boolean).join(', ');
    const deskripsi = item.deskripsi ? String(item.deskripsi).replace(/\s+/g, ' ').trim() : '';
    const potongan = deskripsi.length > 150 ? deskripsi.slice(0, 150).trim() + '...' : deskripsi;

    let pemilik = '';
    if (o.peran === 'admin' && o.tampilkanPemilik) {
      pemilik = '<span>' + ikon('user', 13) + ' ' + esc(item.pemilik_username ? '@' + item.pemilik_username : 'warisan UTS (admin)') + '</span>';
    }

    let aksiKelola = '';
    if (o.bisaKelola) {
      aksiKelola =
        '<button type="button" class="btn btn-outline btn-sm" data-aksi="edit-lowongan" data-id="' + item.id + '">' + ikon('edit', 14) + ' Edit</button>' +
        '<button type="button" class="btn btn-danger-soft btn-sm" data-aksi="hapus-lowongan" data-id="' + item.id + '" data-judul="' + esc(item.posisi) + '">' + ikon('trash', 14) + ' Hapus</button>';
    }

    return `
      <article class="kartu-lowongan">
        <div class="kl-atas">
          <h3 class="kl-posisi">${esc(item.posisi)}</h3>
          ${U.badge(item.tipe, U.kelasTipe(item.tipe))}
        </div>
        <div class="kl-perusahaan">${ikon('building', 15)} ${esc(item.perusahaan)}</div>
        <div class="kl-meta">
          <span>${ikon('pin', 14)} ${esc(item.lokasi)}${wilayah ? ' &middot; ' + esc(wilayah) : ''}</span>
        </div>
        <p class="kl-deskripsi">${potongan ? esc(potongan) : '<span class="muted">Belum ada deskripsi pekerjaan.</span>'}</p>
        <div class="kl-kaki">
          <div class="kl-info-kaki">
            <span class="kl-kode">${esc(item.kode_lowongan)}</span>
            <span>${ikon('file', 13)} ${Number(item.jumlah_lamaran) || 0} pelamar</span>
            <span>${ikon('clock', 13)} ${esc(U.formatTanggal(item.created_at, false))}</span>
            ${pemilik}
          </div>
          <div class="kl-aksi">
            <a class="btn btn-outline btn-sm" href="#/lowongan/${item.id}">${ikon('eye', 14)} Detail</a>
            ${aksiKelola}
          </div>
        </div>
      </article>`;
  }

  // Isi bagian detail lowongan (kolom kiri).
  function detailLowongan(data, opsi) {
    const o = opsi || {};
    const wilayah = [data.kota_nama, data.provinsi_nama].filter(Boolean).join(', ');
    const adaKoordinat = data.latitude !== null && data.latitude !== undefined && data.longitude !== null && data.longitude !== undefined;

    // Paragraf deskripsi
    let isiDeskripsi;
    if (data.deskripsi && String(data.deskripsi).trim()) {
      isiDeskripsi = String(data.deskripsi).split(/\n{2,}/).map(function (p) {
        return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>';
      }).join('');
    } else {
      isiDeskripsi = '<p class="muted">Belum ada deskripsi pekerjaan untuk lowongan ini.</p>';
    }

    // Daftar persyaratan (satu poin per baris)
    let isiPersyaratan;
    const poin = data.persyaratan ? String(data.persyaratan).split(/\r?\n/).map(function (s) { return s.replace(/^[\s\-•*]+/, '').trim(); }).filter(Boolean) : [];
    if (poin.length) {
      isiPersyaratan = '<ul class="daftar-syarat">' + poin.map(function (p) {
        return '<li><span class="poin-ikon">' + ikon('check', 16) + '</span><span>' + esc(p) + '</span></li>';
      }).join('') + '</ul>';
    } else {
      isiPersyaratan = '<p class="muted">Belum ada persyaratan khusus yang dicantumkan.</p>';
    }

    // Tombol aksi di panel samping
    let aksi;
    if (o.peran === 'pelamar') {
      if (data.sudah_melamar) {
        aksi = `
          <div class="catatan-api sukses">${ikon('check', 16)}<span>Anda sudah pernah melamar lowongan ini. Pantau statusnya di menu Lamaran Saya.</span></div>
          <a class="btn btn-outline" href="#/lamaran">${ikon('file', 17)} Lihat Lamaran Saya</a>`;
      } else {
        aksi = `
          <button type="button" class="btn btn-primary btn-lg" data-aksi="lamar" data-id="${data.id}" data-judul="${esc(data.posisi)}" data-perusahaan="${esc(data.perusahaan)}" data-kode="${esc(data.kode_lowongan)}">${ikon('send', 17)} Lamar Sekarang</button>
          <p class="teks-kecil muted" style="margin:0">Siapkan CV berformat PDF, DOC, atau DOCX (maksimal 2 MB). Data lamaran atas nama akun Anda.</p>`;
      }
    } else {
      if (o.bisaKelola) {
        aksi = `
          <button type="button" class="btn btn-primary" data-aksi="edit-lowongan" data-id="${data.id}">${ikon('edit', 16)} Edit Lowongan</button>
          <button type="button" class="btn btn-danger-soft" data-aksi="hapus-lowongan" data-id="${data.id}" data-judul="${esc(data.posisi)}">${ikon('trash', 16)} Hapus Lowongan</button>`;
      } else {
        aksi = '<p class="teks-kecil muted" style="margin:0">Lowongan ini milik perekrut lain. Anda hanya dapat melihat detailnya.</p>';
      }
    }

    const infoPemilik = (o.peran === 'admin' && o.tampilkanPemilik)
      ? `<div class="info-baris"><span class="info-ikon">${ikon('user', 16)}</span><div><div class="info-label">Dipublikasikan oleh</div><div class="info-nilai">${esc(data.pemilik_nama ? data.pemilik_nama + ' (@' + data.pemilik_username + ')' : 'Data lama UTS (dikelola admin)')}</div></div></div>`
      : '';

    const peta = adaKoordinat ? `
      <div class="panel">
        <div class="panel-head"><h2>Lokasi di Peta</h2>${U.badge(data.latitude.toFixed(4) + ', ' + data.longitude.toFixed(4), 'badge-biru')}</div>
        <div class="panel-body">
          ${U.petaMini(data.latitude, data.longitude, data.posisi)}
          <div class="mt-10 teks-kecil muted" data-reverse-geo>${ikon('pin', 14)} Mencari alamat dari koordinat...</div>
        </div>
      </div>` : '';

    return `
      <div class="remah"><a href="#/lowongan">Lowongan</a><span>/</span><span>${esc(data.kode_lowongan)}</span></div>
      <div class="detail-grid">
        <section class="panel">
          <div class="panel-body">
            <div class="flex-antara wrap" style="align-items:flex-start">
              <div style="min-width:0">
                <h1 class="detail-judul">${esc(data.posisi)}</h1>
                <div class="detail-meta">
                  ${U.badge(data.tipe, U.kelasTipe(data.tipe))}
                  <span class="kl-kode">${esc(data.kode_lowongan)}</span>
                  ${U.badge((Number(data.jumlah_lamaran) || 0) + ' pelamar', 'badge-netral')}
                </div>
              </div>
            </div>
            <div class="detail-perusahaan">${ikon('building', 17)} ${esc(data.perusahaan)}</div>
            <div class="info-list" style="margin-bottom:6px">
              <div class="info-baris">
                <span class="info-ikon">${ikon('pin', 16)}</span>
                <div><div class="info-label">Lokasi</div><div class="info-nilai">${esc(data.lokasi)}${wilayah ? ' &middot; ' + esc(wilayah) : ''}</div></div>
              </div>
              ${data.alamat ? `<div class="info-baris"><span class="info-ikon">${ikon('building', 16)}</span><div><div class="info-label">Alamat</div><div class="info-nilai">${esc(data.alamat)}</div></div></div>` : ''}
              <div class="info-baris">
                <span class="info-ikon">${ikon('clock', 16)}</span>
                <div><div class="info-label">Dipublikasikan</div><div class="info-nilai">${esc(U.formatTanggal(data.created_at))}</div></div>
              </div>
              ${infoPemilik}
            </div>
            <div class="detail-bagian">
              <h2>Deskripsi Pekerjaan</h2>
              <div class="prosa">${isiDeskripsi}</div>
            </div>
            <div class="detail-bagian">
              <h2>Persyaratan</h2>
              ${isiPersyaratan}
            </div>
          </div>
        </section>
        <aside class="detail-sisi">
          <div class="panel">
            <div class="panel-head"><h2>Aksi</h2></div>
            <div class="panel-body aksi-kartu">${aksi}</div>
          </div>
          ${peta}
          <div class="panel">
            <div class="panel-head"><h2>Informasi Lowongan</h2></div>
            <div class="panel-body">
              <div class="info-list">
                <div class="info-baris"><span class="info-ikon">${ikon('file', 16)}</span><div><div class="info-label">Kode Lowongan</div><div class="info-nilai">${esc(data.kode_lowongan)}</div></div></div>
                <div class="info-baris"><span class="info-ikon">${ikon('briefcase', 16)}</span><div><div class="info-label">Tipe Pekerjaan</div><div class="info-nilai">${esc(data.tipe)}</div></div></div>
                <div class="info-baris"><span class="info-ikon">${ikon('pin', 16)}</span><div><div class="info-label">Wilayah</div><div class="info-nilai">${esc(wilayah || data.lokasi || '-')}</div></div></div>
                <div class="info-baris"><span class="info-ikon">${ikon('clock', 16)}</span><div><div class="info-label">Terakhir Diperbarui</div><div class="info-nilai">${esc(U.formatTanggal(data.updated_at || data.created_at))}</div></div></div>
              </div>
            </div>
          </div>
        </aside>
      </div>`;
  }

  // Form tambah / edit lowongan (di dalam modal). opsi:
  // { data, mode, provinsi: {daftar, memuat, peringatan}, kabupaten: {daftar, memuat, peringatan} }
  function formLowongan(masukan) {
    const o = masukan || {};
    const d = o.data || {};
    const mode = o.mode === 'edit' ? 'edit' : 'tambah';
    const wProv = o.provinsi || {};
    const wKab = o.kabupaten || {};

    const daftarTipe = TIPE_PEKERJAAN.slice();
    if (d.tipe && daftarTipe.indexOf(d.tipe) < 0) { daftarTipe.push(d.tipe); }

    // --- Opsi provinsi ---
    let opsiProvinsi;
    if (wProv.memuat && !(wProv.daftar && wProv.daftar.length)) {
      opsiProvinsi = '<option value="">Memuat data provinsi...</option>';
    } else {
      opsiProvinsi = '<option value="">-- Pilih provinsi (opsional) --</option>' + opsiWilayah(wProv.daftar, d.provinsi_id || '');
      if (d.provinsi_id && d.provinsi_nama && !(wProv.daftar || []).some(function (w) { return String(w.id) === String(d.provinsi_id); })) {
        opsiProvinsi += '<option value="' + esc(d.provinsi_id) + '" selected>' + esc(d.provinsi_nama) + '</option>';
      }
    }
    const infoProvinsi = wProv.peringatan
      ? 'Data provinsi memakai cadangan: ' + wProv.peringatan
      : (wProv.daftar && wProv.daftar.length ? 'Sumber: proxy backend /wilayah/provinsi (' + (LABEL_SUMBER[wProv.sumber] || '-') + ').' : '');

    // --- Opsi kabupaten/kota ---
    let opsiKabupaten;
    if (!d.provinsi_id) {
      opsiKabupaten = '<option value="">-- Pilih provinsi terlebih dahulu --</option>';
    } else if (wKab.memuat) {
      opsiKabupaten = '<option value="">Memuat kabupaten/kota...</option>';
    } else {
      opsiKabupaten = '<option value="">-- Pilih kabupaten/kota (opsional) --</option>' + opsiWilayah(wKab.daftar, d.kota_id || '');
      if (d.kota_id && d.kota_nama && !(wKab.daftar || []).some(function (w) { return String(w.id) === String(d.kota_id); })) {
        opsiKabupaten += '<option value="' + esc(d.kota_id) + '" selected>' + esc(d.kota_nama) + '</option>';
      }
      if (!(wKab.daftar || []).length) {
        opsiKabupaten += '<option value="" disabled>Data kabupaten/kota tidak tersedia — isi label lokasi manual</option>';
      }
    }
    const infoKabupaten = wKab.peringatan ? wKab.peringatan : '';

    const lat = d.latitude === null || d.latitude === undefined ? '' : d.latitude;
    const lon = d.longitude === null || d.longitude === undefined ? '' : d.longitude;

    return `
      <form id="form-lowongan" novalidate data-mode="${mode}" data-id="${d.id || ''}">
        <div class="form-error" data-error-form role="alert"></div>
        <div class="form-grid">
          <div class="field">
            <label for="fl-kode">Kode Lowongan</label>
            <input class="input" id="fl-kode" name="kode_lowongan" type="text" maxlength="20" autocomplete="off" placeholder="Contoh: LOKER-009" value="${esc(d.kode_lowongan || '')}">
            <span class="field-msg"></span>
            <span class="field-catatan">Huruf, angka, tanda hubung (-), atau garis bawah (_). Harus unik.</span>
          </div>
          <div class="field">
            <label for="fl-tipe">Tipe Pekerjaan</label>
            <select class="select" id="fl-tipe" name="tipe">${opsi(daftarTipe, d.tipe || 'Full-time')}</select>
            <span class="field-msg"></span>
          </div>
          <div class="field">
            <label for="fl-posisi">Posisi</label>
            <input class="input" id="fl-posisi" name="posisi" type="text" maxlength="100" placeholder="Contoh: Laravel Developer" value="${esc(d.posisi || '')}">
            <span class="field-msg"></span>
          </div>
          <div class="field">
            <label for="fl-perusahaan">Perusahaan</label>
            <input class="input" id="fl-perusahaan" name="perusahaan" type="text" maxlength="100" placeholder="Nama perusahaan" value="${esc(d.perusahaan || '')}">
            <span class="field-msg"></span>
          </div>
          <div class="field">
            <label for="fl-provinsi">Provinsi</label>
            <select class="select" id="fl-provinsi" name="provinsi_id">${opsiProvinsi}</select>
            <span class="field-msg"></span>
            <span class="field-catatan" id="fl-info-provinsi">${esc(infoProvinsi)}</span>
          </div>
          <div class="field">
            <label for="fl-kabupaten">Kabupaten / Kota</label>
            <select class="select" id="fl-kabupaten" name="kota_id">${opsiKabupaten}</select>
            <span class="field-msg"></span>
            <span class="field-catatan" id="fl-info-kabupaten">${esc(infoKabupaten)}</span>
          </div>
          <div class="field">
            <label for="fl-lokasi">Label Lokasi <span class="petunjuk">(tampil di kartu, maks 50)</span></label>
            <input class="input" id="fl-lokasi" name="lokasi" type="text" maxlength="50" placeholder="Contoh: Jakarta Selatan" value="${esc(d.lokasi || '')}">
            <span class="field-msg"></span>
            <span class="field-catatan">Terisi otomatis dari kabupaten/kota yang dipilih, masih bisa diubah manual.</span>
          </div>
          <div class="field">
            <label for="fl-alamat">Alamat Lengkap <span class="petunjuk">(opsional)</span></label>
            <input class="input" id="fl-alamat" name="alamat" type="text" maxlength="255" placeholder="Nama jalan, gedung, nomor" value="${esc(d.alamat || '')}">
            <span class="field-msg"></span>
          </div>
          <div class="field penuh">
            <label for="fl-deskripsi">Deskripsi Pekerjaan <span class="petunjuk">(opsional, maks 5000)</span></label>
            <textarea class="textarea" id="fl-deskripsi" name="deskripsi" maxlength="5000" placeholder="Uraian pekerjaan, tanggung jawab, dan benefit...">${esc(d.deskripsi || '')}</textarea>
            <span class="field-msg"></span>
          </div>
          <div class="field penuh">
            <label for="fl-persyaratan">Persyaratan <span class="petunjuk">(opsional, satu poin per baris)</span></label>
            <textarea class="textarea" id="fl-persyaratan" name="persyaratan" maxlength="5000" placeholder="Contoh:&#10;Pendidikan minimal S1 Teknik Informatika&#10;Menguasai PHP dan MySQL">${esc(d.persyaratan || '')}</textarea>
            <span class="field-msg"></span>
          </div>
          <div class="field penuh">
            <label for="fl-geo-cari">Koordinat Lokasi <span class="petunjuk">(opsional — untuk menampilkan peta)</span></label>
            <div class="geo-kotak">
              <div class="input-grup">
                <span class="ikon-kiri">${ikon('search', 16)}</span>
                <input class="input" id="fl-geo-cari" type="text" autocomplete="off" maxlength="120" placeholder="Cari tempat, mis. Monas Jakarta">
              </div>
              <button type="button" class="btn btn-outline" id="fl-geo-tombol">${ikon('search', 16)} Cari Lokasi</button>
            </div>
            <div class="daftar-geo" id="fl-geo-hasil" hidden></div>
            <span class="field-catatan" id="fl-info-geo">Pencarian lokasi melalui proxy backend /wilayah/cari (Nominatim, jeda minimal 1 detik antar permintaan). Bila layanan gangguan, isi koordinat manual.</span>
            <div class="koordinat-grid mt-10">
              <div class="field" style="margin-bottom:0">
                <label for="fl-lat">Latitude (-90 s.d. 90)</label>
                <input class="input" id="fl-lat" name="latitude" type="text" inputmode="decimal" autocomplete="off" placeholder="-6.1754" value="${lat === '' ? '' : esc(lat)}">
                <span class="field-msg"></span>
              </div>
              <div class="field" style="margin-bottom:0">
                <label for="fl-lon">Longitude (-180 s.d. 180)</label>
                <input class="input" id="fl-lon" name="longitude" type="text" inputmode="decimal" autocomplete="off" placeholder="106.8272" value="${lon === '' ? '' : esc(lon)}">
                <span class="field-msg"></span>
              </div>
            </div>
            <div id="fl-peta-pratinjau" class="peta-pratinjau"></div>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" data-aksi="batal-form-lowongan">Batal</button>
          <button type="submit" class="btn btn-primary" id="fl-submit">${ikon('check', 17)} ${mode === 'edit' ? 'Simpan Perubahan' : 'Simpan Lowongan'}</button>
        </div>
      </form>`;
  }

  // Form lamaran (modal) untuk pelamar
  function modalLamar(data) {
    return `
      <form id="form-lamar" novalidate data-id="${esc(data.id)}">
        <div class="form-error" data-error-form role="alert"></div>
        <p class="form-catatan">Anda akan melamar posisi <strong>${esc(data.posisi)}</strong> di <strong>${esc(data.perusahaan)}</strong> (${esc(data.kode_lowongan)}). Pastikan CV yang diunggah sudah benar.</p>
        <div class="field">
          <label for="lamar-cv">File CV</label>
          <div class="berkas">
            <input type="file" id="lamar-cv" name="cv" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document">
            <span class="berkas-info">Format PDF, DOC, atau DOCX &middot; ukuran maksimal 2 MB</span>
          </div>
          <span class="field-msg"></span>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" data-aksi="batal-lamar">Batal</button>
          <button type="submit" class="btn btn-primary" id="lamar-submit">${ikon('send', 16)} Kirim Lamaran</button>
        </div>
      </form>`;
  }

  // ------------------------------------------------------------------
  // Lamaran: kartu (role-aware)
  // ------------------------------------------------------------------
  function kartuLamaran(item, opsi) {
    const o = opsi || {};
    const peran = o.peran;
    const lowongan = {
      posisi: item.posisi, perusahaan: item.perusahaan, kode: item.kode_lowongan,
      lokasi: item.lokasi, tipe: item.tipe, id: item.lowongan_id
    };
    const statusBadge = U.badgeStatus(item.status);
    const tanggal = esc(U.formatTanggal(item.created_at));

    const infoLowongan = `
      <div class="klam-meta">
        <span>${ikon('briefcase', 14)} <strong>${esc(lowongan.posisi)}</strong>&nbsp;di ${esc(lowongan.perusahaan)}</span>
        <span>${ikon('file', 14)} ${esc(lowongan.kode)} &middot; ${esc(lowongan.tipe)}</span>
        <span>${ikon('pin', 14)} ${esc(lowongan.lokasi)}</span>
      </div>`;

    const extCv = String(item.cv || '').split('.').pop().toLowerCase();
    const namaFileCv = 'CV_' + String(item.nama_pelamar || item.username || 'pelamar').replace(/\s+/g, '_') + '_' + lowongan.kode + (extCv ? '.' + extCv : '');
    const tombolCv = '<button type="button" class="btn btn-outline btn-sm" data-aksi="unduh-cv" data-id="' + item.id + '" data-nama="' + esc(namaFileCv) + '">' + ikon('download', 14) + ' Unduh CV</button>';

    if (peran === 'pelamar') {
      return `
        <article class="kartu-lamaran" data-kartu-lamaran="${item.id}">
          <div class="klam-head">
            <div class="klam-orang">
              <span class="ringkas-ikon">${ikon('briefcase', 17)}</span>
              <div>
                <h3 class="klam-judul">${esc(lowongan.posisi)}</h3>
                <div class="klam-sub">${esc(lowongan.perusahaan)} &middot; ${esc(lowongan.kode)}</div>
              </div>
            </div>
            ${statusBadge}
          </div>
          ${infoLowongan}
          <div class="klam-meta"><span>${ikon('clock', 14)} Dilamar ${tanggal}</span><span>${ikon('file', 14)} CV: ${esc(String(item.cv || '').split('/').pop())}</span></div>
          <div class="klam-kaki">
            <div class="klam-kontrol">
              <a class="btn btn-outline btn-sm" href="#/lowongan/${lowongan.id}">${ikon('eye', 14)} Lihat Lowongan</a>
              ${tombolCv}
            </div>
            <div class="klam-kontrol">
              ${item.status === 'Menunggu'
                ? '<button type="button" class="btn btn-danger-soft btn-sm" data-aksi="tarik-lamaran" data-id="' + item.id + '" data-judul="' + esc(lowongan.posisi) + '">' + ikon('trash', 14) + ' Tarik Lamaran</button>'
                : '<span class="teks-kecil muted">Lamaran sudah diproses sehingga tidak dapat ditarik.</span>'}
            </div>
          </div>
        </article>`;
    }

    // Perekrut / Admin
    const nama = item.nama_pelamar || item.username || 'Pelamar';
    const pilihanStatus = STATUS_LAMARAN.map(function (s) {
      return '<option value="' + s + '"' + (item.status === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('');
    const bolehUbah = peran === 'admin' || peran === 'perekrut';

    return `
      <article class="kartu-lamaran" data-kartu-lamaran="${item.id}">
        <div class="klam-head">
          <div class="klam-orang">
            <span class="avatar avatar-kecil">${esc(U.inisial(nama))}</span>
            <div>
              <h3 class="klam-judul">${esc(nama)}</h3>
              <div class="klam-sub">@${esc(item.username || '-')}${item.email_pelamar ? ' &middot; ' + esc(item.email_pelamar) : ''}</div>
            </div>
          </div>
          <div data-badge-status="${item.id}">${statusBadge}</div>
        </div>
        ${infoLowongan}
        <div class="klam-meta"><span>${ikon('clock', 14)} Melamar ${tanggal}</span></div>
        <div class="klam-kaki">
          <div class="klam-kontrol">
            ${tombolCv}
          </div>
          <div class="klam-kontrol">
            ${bolehUbah ? `
              <select class="select" data-status-select="${item.id}" aria-label="Pilih status lamaran ${esc(nama)}">${pilihanStatus}</select>
              <button type="button" class="btn btn-primary btn-sm" data-aksi="ubah-status" data-id="${item.id}">${ikon('check', 14)} Simpan Status</button>` : ''}
            ${peran === 'admin' ? '<button type="button" class="btn btn-danger-soft btn-sm" data-aksi="hapus-lamaran" data-id="' + item.id + '" data-judul="' + esc(nama) + '">' + ikon('trash', 14) + ' Hapus</button>' : ''}
          </div>
        </div>
      </article>`;
  }

  // ------------------------------------------------------------------
  // Pengguna (admin)
  // ------------------------------------------------------------------
  function tabelPengguna(daftar, adminId) {
    const baris = daftar.map(function (u) {
      const sendiri = Number(u.id) === Number(adminId);
      const pilihan = ['admin', 'perekrut', 'pelamar'].map(function (r) {
        return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + r + '</option>';
      }).join('');
      const kontrol = sendiri
        ? '<span class="teks-kecil muted">Akun Anda (role terkunci)</span>'
        : '<div class="tabel-kontrol"><select class="select" data-role-select="' + u.id + '" aria-label="Role untuk ' + esc(u.username) + '">' + pilihan + '</select>' +
          '<button type="button" class="btn btn-outline btn-sm" data-aksi="ubah-role" data-id="' + u.id + '" data-username="' + esc(u.username) + '" data-role-lama="' + esc(u.role) + '">' + ikon('check', 14) + ' Ubah</button></div>';

      return `
        <tr>
          <td>
            <div class="tabel-orang">
              <span class="avatar avatar-kecil">${esc(U.inisial(u.nama))}</span>
              <div><strong>${esc(u.nama)}</strong><small>@${esc(u.username)}</small></div>
            </div>
          </td>
          <td>${esc(u.email || '-')}</td>
          <td>${U.badgeRole(u.role)}</td>
          <td class="teks-kecil">${esc(U.formatTanggal(u.created_at, false))}</td>
          <td>${kontrol}</td>
        </tr>`;
    }).join('');

    return `
      <div class="panel">
        <div class="tabel-wrap">
          <table class="tabel">
            <thead><tr><th>Pengguna</th><th>Email</th><th>Role</th><th>Terdaftar</th><th>Ubah Role</th></tr></thead>
            <tbody>${baris}</tbody>
          </table>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Log API & Log Eksternal (admin)
  // ------------------------------------------------------------------
  function tabelLogApi(daftar) {
    const baris = daftar.map(function (l) {
      return `
        <tr>
          <td class="sel-sempit teks-kecil">${esc(U.formatTanggal(l.waktu))}</td>
          <td>${U.badge(l.method, 'badge-netral')}</td>
          <td><div class="path-log">${esc(l.path)}</div></td>
          <td>${U.badge(String(l.status), U.kelasStatusHttp(Number(l.status)))}</td>
          <td class="sel-sempit teks-kecil">${esc(durasi(l.durasi_ms))}</td>
          <td class="teks-kecil">${esc(l.username || '-')}<br><span class="muted">${esc(l.ip || '-')}</span></td>
          <td><div class="pesan-log">${esc(l.pesan || '-')}</div></td>
        </tr>`;
    }).join('');
    return `
      <div class="panel">
        <div class="tabel-wrap">
          <table class="tabel">
            <thead><tr><th>Waktu</th><th>Method</th><th>Path</th><th>Status</th><th>Durasi</th><th>Pengguna / IP</th><th>Pesan</th></tr></thead>
            <tbody>${baris}</tbody>
          </table>
        </div>
      </div>`;
  }

  function tabelLogEksternal(daftar) {
    const baris = daftar.map(function (l) {
      const statusHttp = l.status_http === null || l.status_http === undefined ? '-' : String(l.status_http);
      return `
        <tr>
          <td class="sel-sempit teks-kecil">${esc(U.formatTanggal(l.waktu))}</td>
          <td>${U.badge(l.layanan, l.layanan === 'emsifa' ? 'badge-biru' : 'badge-teal')}</td>
          <td><div class="path-log">${esc(l.endpoint || '-')}</div></td>
          <td class="sel-sempit teks-kecil">${esc(statusHttp)}</td>
          <td class="sel-sempit teks-kecil">${esc(durasi(l.durasi_ms))}</td>
          <td>${U.badge(l.sukses ? 'Berhasil' : 'Gagal', l.sukses ? 'badge-hijau' : 'badge-merah')}</td>
          <td><div class="pesan-log">${esc(l.pesan || '-')}</div></td>
        </tr>`;
    }).join('');
    return `
      <div class="panel">
        <div class="tabel-wrap">
          <table class="tabel">
            <thead><tr><th>Waktu</th><th>Layanan</th><th>Endpoint</th><th>HTTP</th><th>Durasi</th><th>Hasil</th><th>Pesan</th></tr></thead>
            <tbody>${baris}</tbody>
          </table>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Profil
  // ------------------------------------------------------------------
  function profil(user, me) {
    const m = me || {};
    const daftarPeran = {
      admin: 'Admin — mengelola pengguna, lowongan, lamaran, dan memantau log API.',
      perekrut: 'Perekrut — mengelola lowongan milik sendiri dan menyeleksi lamaran yang masuk.',
      pelamar: 'Pelamar — mencari lowongan, mengirim lamaran dengan CV, dan memantau statusnya.'
    };
    return `
      <div class="profil-grid">
        <section class="panel profil-kartu">
          <span class="avatar avatar-besar">${esc(U.inisial(user.nama))}</span>
          <h2 class="profil-nama">${esc(user.nama)}</h2>
          <p class="profil-username">@${esc(user.username)}</p>
          <div>${U.badgeRole(user.role)}</div>
          <p class="teks-kecil muted" style="margin:14px 0 0;line-height:1.55">${esc(daftarPeran[user.role] || '')}</p>
        </section>
        <div style="display:flex;flex-direction:column;gap:18px">
          <section class="panel">
            <div class="panel-head"><h2>Informasi Akun</h2></div>
            <div class="panel-body">
              <div class="profil-daftar">
                <div class="profil-item"><div class="pi-label">Nama Lengkap</div><div class="pi-nilai">${esc(user.nama)}</div></div>
                <div class="profil-item"><div class="pi-label">Username</div><div class="pi-nilai">${esc(user.username)}</div></div>
                <div class="profil-item"><div class="pi-label">Email</div><div class="pi-nilai">${esc(user.email || '-')}</div></div>
                <div class="profil-item"><div class="pi-label">Role</div><div class="pi-nilai">${U.badgeRole(user.role)}</div></div>
                <div class="profil-item"><div class="pi-label">ID Pengguna</div><div class="pi-nilai">#${esc(user.id)}</div></div>
                <div class="profil-item"><div class="pi-label">Terdaftar Sejak</div><div class="pi-nilai">${esc(U.formatTanggal(m.created_at || user.created_at))}</div></div>
              </div>
            </div>
          </section>
          <section class="panel">
            <div class="panel-head"><h2>Keamanan Sesi</h2></div>
            <div class="panel-body">
              <div class="catatan-api info">${ikon('lock', 16)}<span>Token JWT disimpan di <strong>sessionStorage</strong> browser (bukan localStorage) dan otomatis hilang saat tab ditutup. Setiap permintaan API mengirim header <span class="mono">Authorization: Bearer &lt;token&gt;</span>. Token berlaku maksimal 1 jam.</span></div>
              <div class="profil-daftar mt-16">
                <div class="profil-item"><div class="pi-label">Token Kedaluwarsa</div><div class="pi-nilai">${esc(U.formatTanggal(m.token_habis_pada))}</div></div>
                <div class="profil-item"><div class="pi-label">Penyimpanan Token</div><div class="pi-nilai">sessionStorage</div></div>
              </div>
              <div class="mt-16">
                <button type="button" class="btn btn-danger-soft" data-aksi="logout">${ikon('logout', 16)} Keluar dari Akun</button>
              </div>
            </div>
          </section>
        </div>
      </div>`;
  }

  // Skeleton daftar (dipakai saat memuat)
  function skeletonDaftar(jumlah) {
    let html = '<div class="skeleton-wrap">';
    for (let i = 0; i < (jumlah || 3); i++) {
      html += '<div class="skeleton-kartu"><div class="skeleton sk-pendek"></div><div class="skeleton sk-judul"></div><div class="skeleton"></div><div class="skeleton sk-sedang"></div></div>';
    }
    return html + '</div>';
  }

  JC.views = {
    TIPE_PEKERJAAN: TIPE_PEKERJAAN,
    STATUS_LAMARAN: STATUS_LAMARAN,
    opsi: opsi,
    opsiWilayah: opsiWilayah,
    halamanLogin: halamanLogin,
    halamanRegister: halamanRegister,
    appShell: appShell,
    kepala: kepala,
    sambutan: sambutan,
    kartuStat: kartuStat,
    catatanApi: catatanApi,
    pesanSumber: pesanSumber,
    paginasi: paginasi,
    badgeSumber: badgeSumber,
    durasi: durasi,
    toolbarLowongan: toolbarLowongan,
    kartuLowongan: kartuLowongan,
    detailLowongan: detailLowongan,
    formLowongan: formLowongan,
    modalLamar: modalLamar,
    kartuLamaran: kartuLamaran,
    tabelPengguna: tabelPengguna,
    tabelLogApi: tabelLogApi,
    tabelLogEksternal: tabelLogEksternal,
    profil: profil,
    skeletonDaftar: skeletonDaftar
  };
})();

// =====================================================================
// BAGIAN 4 -- LANDING PAGE PUBLIK, CARI LOWONGAN, DAN DETAIL PUBLIK
// =====================================================================

// =====================================================================
// client/js/main.js -- Halaman publik HireHub (tanpa login)
// ---------------------------------------------------------------------
// Tanggung jawab:
//   - Beranda publik: hero + pencarian, statistik nyata dari API
//     (/publik/statistik), kategori, lowongan terbaru (/publik/lowongan),
//     keunggulan, cara kerja, CTA, dan footer.
//   - Cari Lowongan publik (#/cari?q=...): filter + hasil + paginasi.
//   - Detail lowongan publik (#/lowongan/{id}): info lengkap + ajakan
//     login untuk melamar.
// Semua data lowongan/statistik diambil dari endpoint publik backend
// (server/controllers/PublikController.php). Semua nilai dinamis
// di-escape dengan U.esc() agar aman dari XSS.
// =====================================================================
(function () {
  'use strict';

  const JC = (window.JC = window.JC || {});
  const U = JC.ui;
  const api = JC.api;
  const esc = U.esc;
  const ikon = U.ikon;

  // Urutan & label sama dengan backend/frontend dashboard.
  const DAFTAR_TIPE = ['Full-time', 'Part-time', 'Kontrak', 'Internship', 'Remote', 'Hybrid'];
  const DAFTAR_URUT = [
    ['created_at|desc', 'Terbaru'],
    ['created_at|asc', 'Terlama'],
    ['posisi|asc', 'Posisi (A-Z)'],
    ['perusahaan|asc', 'Perusahaan (A-Z)'],
    ['lokasi|asc', 'Lokasi (A-Z)']
  ];

  const KATEGORI = [
    { nama: 'Teknologi Informasi', ikon: 'briefcase', warna: 'biru', ket: 'Developer, IT Support, Data' },
    { nama: 'Administrasi', ikon: 'file', warna: 'teal', ket: 'Admin, Sekretaris, Operasional' },
    { nama: 'Keuangan', ikon: 'activity', warna: 'hijau', ket: 'Akuntansi, Pajak, Audit' },
    { nama: 'Marketing', ikon: 'send', warna: 'kuning', ket: 'Digital Marketing, Sales' },
    { nama: 'Desain', ikon: 'edit', warna: 'ungu', ket: 'UI/UX, Grafis, Kreatif' },
    { nama: 'Pendidikan', ikon: 'user', warna: 'merah', ket: 'Guru, Tutor, Pengajar' }
  ];

  const KEUNGGULAN = [
    {
      ikon: 'search', warna: 'biru', judul: 'Pencarian Cepat & Tepat',
      teks: 'Temukan lowongan berdasarkan posisi, kata kunci, lokasi, provinsi, dan tipe pekerjaan dalam satu kali pencarian.'
    },
    {
      ikon: 'send', warna: 'teal', judul: 'Lamaran Online Terintegrasi',
      teks: 'Kirim lamaran langsung dari aplikasi dengan CV PDF, DOC, atau DOCX, lalu pantau prosesnya tanpa berkas fisik.'
    },
    {
      ikon: 'eye', warna: 'ungu', judul: 'Status Lamaran Transparan',
      teks: 'Pantau status lamaran secara langsung: Menunggu, Diproses, Diterima, atau Ditolak, beserta riwayat waktunya.'
    },
    {
      ikon: 'pin', warna: 'kuning', judul: 'Jangkauan Wilayah Akurat',
      teks: 'Data provinsi dan kabupaten/kota serta peta lokasi membantu kamu menemukan peluang kerja di wilayah yang tepat.'
    }
  ];

  const LANGKAH = [
    {
      ikon: 'user', judul: 'Buat Akun Gratis',
      teks: 'Daftar sebagai pelamar dalam hitungan detik, lengkapi data diri, lalu mulai jelajahi lowongan yang tersedia.'
    },
    {
      ikon: 'search', judul: 'Cari & Temukan Lowongan',
      teks: 'Gunakan kata kunci, lokasi, provinsi, dan tipe pekerjaan untuk menemukan posisi yang paling sesuai denganmu.'
    },
    {
      ikon: 'send', judul: 'Kirim Lamaran & Pantau Status',
      teks: 'Unggah CV terbaikmu, kirim lamaran, lalu pantau perkembangannya hingga mendapatkan keputusan dari perekrut.'
    }
  ];

  let seqBeranda = 0;
  let seqCari = 0;
  let seqDetail = 0;
  let targetGulirTertunda = '';
  let hasilCariTerakhir = null;

  // ------------------------------------------------------------------
  // Utilitas
  // ------------------------------------------------------------------
  function elApp() {
    return document.getElementById('app');
  }

  function segHash() {
    const h = (window.location.hash || '').replace(/^#\/?/, '');
    return h.split('?')[0].split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (e) { return s; }
    });
  }

  function queryHash() {
    const h = window.location.hash || '';
    const i = h.indexOf('?');
    try { return new URLSearchParams(i >= 0 ? h.slice(i + 1) : ''); } catch (e) { return new URLSearchParams(''); }
  }

  function formatAngka(n) {
    const x = Number(n);
    if (!isFinite(x)) { return '0'; }
    try { return x.toLocaleString('id-ID'); } catch (e) { return String(x); }
  }

  function potongTeks(teks, maks) {
    const bersih = String(teks || '').replace(/\s+/g, ' ').trim();
    if (!bersih) { return ''; }
    return bersih.length > maks ? bersih.slice(0, maks).trim() + '...' : bersih;
  }

  function navigasi(hash) {
    if (window.location.hash === hash) {
      if (typeof JC.renderHalaman === 'function') { JC.renderHalaman(); }
      else { window.dispatchEvent(new HashChangeEvent('hashchange')); }
    } else {
      window.location.hash = hash;
    }
  }

  function gulirKe(id) {
    const target = document.getElementById(id);
    if (!target) { return false; }
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  // Delegasi global: tombol menu ponsel, tautan gulir (Tentang Kami /
  // Lihat Peluang Kerja), menutup menu saat tautan diklik, dan tombol
  // "Coba Lagi" pada konten yang gagal dimuat.
  document.addEventListener('click', function (ev) {
    const t = ev.target.closest ? ev.target : null;
    if (!t) { return; }

    const toggle = t.closest('[data-aksi="toggle-nav"]');
    if (toggle) {
      const header = document.getElementById('lheader');
      if (header) {
        const buka = header.classList.toggle('lnav-terbuka');
        toggle.setAttribute('aria-expanded', buka ? 'true' : 'false');
      }
      return;
    }

    const gulir = t.closest('[data-gulir]');
    if (gulir) {
      ev.preventDefault();
      const id = gulir.getAttribute('data-gulir');
      const header = document.getElementById('lheader');
      if (header) {
        header.classList.remove('lnav-terbuka');
        const tb = header.querySelector('[data-aksi="toggle-nav"]');
        if (tb) { tb.setAttribute('aria-expanded', 'false'); }
      }
      if (!gulirKe(id)) {
        targetGulirTertunda = id;
        if (/^#\/beranda/.test(window.location.hash || '') || !window.location.hash) {
          if (typeof JC.renderHalaman === 'function') { JC.renderHalaman(); }
        } else {
          window.location.hash = '#/beranda';
        }
      }
      return;
    }

    const tautanNav = t.closest('.lnav a, .lfooter a');
    if (tautanNav) {
      const header = document.getElementById('lheader');
      if (header) {
        header.classList.remove('lnav-terbuka');
        const tb = header.querySelector('[data-aksi="toggle-nav"]');
        if (tb) { tb.setAttribute('aria-expanded', 'false'); }
      }
      return;
    }

    const cobaLagi = t.closest('[data-coba-lagi]');
    if (cobaLagi) {
      const jenis = cobaLagi.getAttribute('data-coba-lagi');
      if (jenis === 'beranda') { muatDataBeranda(); }
      else if (jenis === 'cari') { if (hasilCariTerakhir) { muatHasilCari(hasilCariTerakhir); } }
      else if (jenis.indexOf('detail:') === 0) { tampilkanDetailLowongan(jenis.slice(7)); }
    }
  });

  // ------------------------------------------------------------------
  // Kerangka publik: header (navbar) + footer
  // ------------------------------------------------------------------
  function headerPublik(aktif) {
    function tautan(kunci, label, href) {
      return '<a class="lnav-link' + (aktif === kunci ? ' aktif' : '') + '" href="' + href + '"' +
        (aktif === kunci ? ' aria-current="page"' : '') + '>' + esc(label) + '</a>';
    }
    return `
      <header class="lheader" id="lheader">
        <div class="lheader-in">
          <a class="lbrand" href="#/beranda" aria-label="HireHub - Beranda">
            <img src="assets/hirehub-logo.png" alt="HireHub" width="848" height="264">
          </a>
          <button type="button" class="lnav-toggle" data-aksi="toggle-nav" aria-label="Buka atau tutup menu navigasi" aria-expanded="false" aria-controls="lnav-menu">${ikon('menu', 24)}</button>
          <nav class="lnav" id="lnav-menu" aria-label="Navigasi utama HireHub">
            ${tautan('beranda', 'Beranda', '#/beranda')}
            ${tautan('cari', 'Cari Lowongan', '#/cari')}
            <a class="lnav-link" href="#/beranda" data-gulir="tentang-kami">Tentang Kami</a>
            <span class="lnav-pemisah" aria-hidden="true"></span>
            <a class="btn btn-outline btn-sm lnav-login" href="#/login">${ikon('logout', 15)} Login</a>
            <a class="btn btn-primary btn-sm lnav-daftar" href="#/register">${ikon('user', 15)} Daftar</a>
          </nav>
        </div>
      </header>`;
  }

  function footerPublik() {
    const tahun = new Date().getFullYear();
    const kategori = KATEGORI.map(function (k) {
      return '<a href="#/cari?q=' + encodeURIComponent(k.nama) + '">' + esc(k.nama) + '</a>';
    }).join('');
    return `
      <footer class="lfooter" aria-label="Footer HireHub">
        <div class="lfooter-in">
          <div class="lfooter-brand">
            <a class="lfooter-logo" href="#/beranda" aria-label="HireHub - Beranda">
              <img src="assets/hirehub-logo.png" alt="HireHub" width="848" height="264">
            </a>
            <p>HireHub adalah portal pencarian kerja yang menghubungkan pencari kerja berbakat dengan perusahaan terpercaya di seluruh Indonesia.</p>
          </div>
          <div class="lfooter-kolom">
            <h4>Jelajahi</h4>
            <a href="#/beranda">Beranda</a>
            <a href="#/cari">Cari Lowongan</a>
            <a href="#/beranda" data-gulir="tentang-kami">Tentang Kami</a>
            <a href="#/login">Login</a>
            <a href="#/register">Daftar</a>
          </div>
          <div class="lfooter-kolom">
            <h4>Kategori Pekerjaan</h4>
            ${kategori}
          </div>
          <div class="lfooter-kolom">
            <h4>Untuk Anda</h4>
            <a href="#/register">Daftar sebagai Pelamar</a>
            <a href="#/login">Masuk ke Dashboard</a>
            <a href="#/beranda" data-gulir="lowongan-terbaru">Lowongan Terbaru</a>
            <a href="#/cari">Semua Lowongan</a>
          </div>
        </div>
        <div class="lfooter-bawah">
          <span>&copy; ${tahun} HireHub. Hak cipta dilindungi.</span>
          <span>Portal Lowongan Kerja &amp; Rekrutmen</span>
        </div>
      </footer>`;
  }

  function bungkusPublik(aktif, isi) {
    return '<div class="landing" id="landing">' + headerPublik(aktif) + '<main class="lmain">' + isi + '</main>' + footerPublik() + '</div>';
  }

  // ------------------------------------------------------------------
  // Komponen kartu lowongan publik
  // ------------------------------------------------------------------
  function kartuLowonganPublik(item) {
    const wilayah = [item.kota_nama, item.provinsi_nama].filter(Boolean).join(', ');
    const ringkas = potongTeks(item.deskripsi, 140);
    return `
      <article class="llow-kartu">
        <div class="llow-atas">
          <span class="llow-ikon">${ikon('briefcase', 20)}</span>
          ${U.badge(item.tipe || '-', U.kelasTipe(item.tipe))}
        </div>
        <h3 class="llow-posisi">${esc(item.posisi)}</h3>
        <div class="llow-perusahaan">${ikon('building', 15)} <span>${esc(item.perusahaan)}</span></div>
        <div class="llow-meta">
          <span>${ikon('pin', 14)} ${esc(item.lokasi)}${wilayah ? ' &middot; ' + esc(wilayah) : ''}</span>
          <span>${ikon('clock', 14)} ${esc(U.formatTanggal(item.created_at, false))}</span>
        </div>
        <p class="llow-deskripsi">${ringkas ? esc(ringkas) : '<span class="muted">Belum ada deskripsi pekerjaan.</span>'}</p>
        <div class="llow-kaki">
          <span class="llow-kode">${esc(item.kode_lowongan)}</span>
          <a class="btn btn-primary btn-sm" href="#/lowongan/${encodeURIComponent(item.id)}">Lihat Detail ${ikon('right', 14)}</a>
        </div>
      </article>`;
  }

  function kartuLowonganSkeleton(jumlah) {
    let html = '';
    for (let i = 0; i < jumlah; i++) {
      html += '<div class="llow-kartu llow-skeleton" aria-hidden="true">' +
        '<div class="skeleton sk-pendek"></div>' +
        '<div class="skeleton sk-judul"></div>' +
        '<div class="skeleton"></div>' +
        '<div class="skeleton sk-sedang"></div>' +
        '<div class="skeleton"></div>' +
        '</div>';
    }
    return html;
  }

  function kartuStatistik(d) {
    const item = [
      ['briefcase', 'biru', 'Lowongan Tersedia', d.total_lowongan, 'lowongan aktif di HireHub'],
      ['building', 'teal', 'Perusahaan Perekrut', d.total_perusahaan, 'perusahaan dengan lowongan'],
      ['users', 'ungu', 'Perekrut Terdaftar', d.total_perekrut, 'siap menyeleksi lamaran'],
      ['user', 'kuning', 'Pelamar Terdaftar', d.total_pelamar, 'pencari kerja bergabung']
    ];
    return item.map(function (x) {
      return `
        <div class="lstat-kartu">
          <span class="lstat-ikon lvar-${x[1]}">${ikon(x[0], 22)}</span>
          <div class="lstat-isi">
            <div class="lstat-nilai">${esc(formatAngka(x[3]))}</div>
            <div class="lstat-label">${esc(x[2])}</div>
            <div class="lstat-sub">${esc(x[4])}</div>
          </div>
        </div>`;
    }).join('');
  }

  function kotakGagal(teks, jenis) {
    return '<div class="lkotak-gagal">' +
      '<span class="lkotak-gagal-ikon">' + ikon('alert', 20) + '</span>' +
      '<div><strong>' + esc(teks) + '</strong><p>Periksa koneksi ke server lalu coba lagi.</p></div>' +
      '<button type="button" class="btn btn-outline btn-sm" data-coba-lagi="' + esc(jenis || 'beranda') + '">' + ikon('refresh', 15) + ' Coba Lagi</button>' +
      '</div>';
  }

  function kotakKosong(ikonNama, judul, pesan) {
    return '<div class="lkosong">' +
      '<span class="lkosong-ikon">' + ikon(ikonNama || 'search', 26) + '</span>' +
      '<h3>' + esc(judul) + '</h3><p>' + esc(pesan) + '</p></div>';
  }

  // ------------------------------------------------------------------
  // BERANDA PUBLIK (#/beranda)
  // ------------------------------------------------------------------
  function htmlBeranda() {
    const kategori = KATEGORI.map(function (k) {
      return `
        <a class="lkategori-kartu" href="#/cari?q=${encodeURIComponent(k.nama)}">
          <span class="lkategori-ikon lvar-${k.warna}">${ikon(k.ikon, 22)}</span>
          <span class="lkategori-teks">
            <strong>${esc(k.nama)}</strong>
            <small>${esc(k.ket)}</small>
          </span>
          <span class="lkategori-panah">${ikon('right', 16)}</span>
        </a>`;
    }).join('');

    const keunggulan = KEUNGGULAN.map(function (k, i) {
      return `
        <article class="lkenapa-kartu">
          <span class="lkenapa-nomor">0${i + 1}</span>
          <span class="lkenapa-ikon lvar-${k.warna}">${ikon(k.ikon, 24)}</span>
          <h3>${esc(k.judul)}</h3>
          <p>${esc(k.teks)}</p>
        </article>`;
    }).join('');

    const langkah = LANGKAH.map(function (l, i) {
      return `
        <article class="lcara-langkah">
          <div class="lcara-atas">
            <span class="lcara-nomor">${i + 1}</span>
            <span class="lcara-ikon">${ikon(l.ikon, 24)}</span>
          </div>
          <h3>${esc(l.judul)}</h3>
          <p>${esc(l.teks)}</p>
        </article>`;
    }).join('');

    return bungkusPublik('beranda', `
      <section class="lhero" aria-labelledby="hero-judul">
        <div class="lhero-latar" aria-hidden="true"></div>
        <div class="lwadah lhero-in">
          <div class="lhero-teks">
            <span class="lhero-lencana">${ikon('briefcase', 14)} Portal Lowongan Kerja Terpercaya</span>
            <h1 class="lhero-judul" id="hero-judul">Temukan Karier Impianmu Bersama <span class="lhero-sorot">HireHub</span></h1>
            <p class="lhero-sub">Platform pencarian kerja yang membantu kamu menemukan peluang karier terbaik dan menghubungkan pencari kerja dengan perusahaan terpercaya.</p>
            <form class="lhero-cari" id="form-cari-hero" role="search" novalidate>
              <div class="lhero-field lhero-field-q">
                <label for="hero-q">Posisi / Kata Kunci</label>
                <div class="lhero-input">
                  ${ikon('search', 17)}
                  <input id="hero-q" name="q" type="search" placeholder="Contoh: Developer, Marketing, Admin" maxlength="100" autocomplete="off">
                </div>
              </div>
              <div class="lhero-field lhero-field-lokasi">
                <label for="hero-lokasi">Lokasi</label>
                <div class="lhero-input">
                  ${ikon('pin', 17)}
                  <input id="hero-lokasi" name="lokasi" type="search" placeholder="Contoh: Jakarta, Bandung, Remote" maxlength="50" autocomplete="off">
                </div>
              </div>
              <div class="lhero-tombol">
                <button type="submit" class="btn btn-primary btn-lg" id="hero-cari-btn">${ikon('search', 17)} Cari Lowongan</button>
                <button type="button" class="btn btn-outline btn-lg" data-gulir="lowongan-terbaru">Lihat Peluang Kerja ${ikon('right', 16)}</button>
              </div>
            </form>
            <div class="lhero-tanda">
              <span>${ikon('check', 15)} Tanpa biaya pendaftaran</span>
              <span>${ikon('check', 15)} Lowongan dari perusahaan terpercaya</span>
            </div>
          </div>
          <div class="lhero-visual" aria-hidden="true">
            <img class="lhero-man" src="assets/hidu.png" alt="">
          </div>
        </div>
      </section>

      <section class="lstats" aria-label="Statistik platform HireHub">
        <div class="lwadah">
          <div class="lstats-grid" id="statistik-beranda">
            <div class="lstat-kartu lstat-skeleton"><div class="skeleton sk-pendek"></div><div class="skeleton sk-judul"></div><div class="skeleton sk-sedang"></div></div>
            <div class="lstat-kartu lstat-skeleton"><div class="skeleton sk-pendek"></div><div class="skeleton sk-judul"></div><div class="skeleton sk-sedang"></div></div>
            <div class="lstat-kartu lstat-skeleton"><div class="skeleton sk-pendek"></div><div class="skeleton sk-judul"></div><div class="skeleton sk-sedang"></div></div>
            <div class="lstat-kartu lstat-skeleton"><div class="skeleton sk-pendek"></div><div class="skeleton sk-judul"></div><div class="skeleton sk-sedang"></div></div>
          </div>
        </div>
      </section>

      <section class="lseksi" id="kategori" aria-labelledby="kategori-judul">
        <div class="lwadah">
          <div class="lseksi-kepala">
            <span class="lseksi-label">Kategori Pekerjaan</span>
            <h2 id="kategori-judul">Jelajahi Pekerjaan Sesuai Bidangmu</h2>
            <p>Pilih bidang yang paling dekat dengan keahlianmu, lalu temukan lowongan yang relevan.</p>
          </div>
          <div class="lkategori-grid">${kategori}</div>
        </div>
      </section>

      <section class="lseksi lseksi-alt" id="lowongan-terbaru" aria-labelledby="lowongan-judul">
        <div class="lwadah">
          <div class="lseksi-kepala lseksi-kepala-baris">
            <div>
              <span class="lseksi-label">Lowongan Terbaru</span>
              <h2 id="lowongan-judul">Peluang Kerja yang Sedang Dibuka</h2>
              <p>Lowongan terbaru dari perusahaan yang bergabung di HireHub, diperbarui langsung dari database.</p>
            </div>
            <a class="btn btn-outline" href="#/cari">Lihat Semua Lowongan ${ikon('right', 16)}</a>
          </div>
          <div class="llow-grid" id="lowongan-beranda-grid">${kartuLowonganSkeleton(6)}</div>
        </div>
      </section>

      <section class="lseksi lkenapa" id="tentang-kami" aria-labelledby="kenapa-judul">
        <div class="lwadah">
          <div class="lseksi-kepala">
            <span class="lseksi-label">Tentang Kami</span>
            <h2 id="kenapa-judul">Mengapa Memilih HireHub?</h2>
            <p>HireHub dirancang untuk membuat proses mencari kerja dan merekrut menjadi lebih sederhana, transparan, dan terpercaya.</p>
          </div>
          <div class="lkenapa-grid">${keunggulan}</div>
        </div>
      </section>

      <section class="lseksi lseksi-alt" id="cara-kerja" aria-labelledby="cara-judul">
        <div class="lwadah">
          <div class="lseksi-kepala">
            <span class="lseksi-label">Cara Kerja HireHub</span>
            <h2 id="cara-judul">Tiga Langkah Menuju Karier Baru</h2>
            <p>Mulai dari membuat akun hingga memantau lamaran, semuanya bisa dilakukan dalam satu platform.</p>
          </div>
          <div class="lcara-grid">${langkah}</div>
        </div>
      </section>

      <section class="lcta-seksi" aria-labelledby="cta-judul">
        <div class="lwadah">
          <div class="lcta">
            <div class="lcta-teks">
              <h2 id="cta-judul">Mulai Perjalanan Kariermu Bersama HireHub!</h2>
              <p>Buat akun pelamar sekarang, temukan lowongan yang sesuai, dan kirim lamaran terbaikmu hari ini.</p>
            </div>
            <div class="lcta-aksi">
              <a class="btn btn-terang btn-lg" href="#/register">${ikon('user', 17)} Daftar Sekarang</a>
              <a class="btn btn-garis-terang btn-lg" href="#/login">${ikon('logout', 17)} Login</a>
            </div>
          </div>
        </div>
      </section>
    `);
  }

  async function muatDataBeranda() {
    const gridStat = document.getElementById('statistik-beranda');
    const gridLow = document.getElementById('lowongan-beranda-grid');
    if (!gridStat || !gridLow) { return; }
    const seq = ++seqBeranda;

    const hasil = await Promise.allSettled([
      api.request('/publik/statistik'),
      api.request('/publik/lowongan?per_page=6&sort=created_at&order=desc')
    ]);
    if (seq !== seqBeranda || !document.getElementById('landing')) { return; }

    const stat = hasil[0];
    const low = hasil[1];

    if (stat.status === 'fulfilled' && stat.value && stat.value.data) {
      gridStat.innerHTML = kartuStatistik(stat.value.data);
    } else {
      gridStat.innerHTML = kotakGagal('Statistik platform belum dapat dimuat.', 'beranda');
    }

    if (low.status === 'fulfilled' && low.value && Array.isArray(low.value.data)) {
      const data = low.value.data;
      gridLow.innerHTML = data.length
        ? data.map(kartuLowonganPublik).join('')
        : kotakKosong('briefcase', 'Belum ada lowongan', 'Lowongan yang dipublikasikan akan tampil di halaman ini.');
    } else {
      gridLow.innerHTML = kotakGagal('Lowongan terbaru belum dapat dimuat.', 'beranda');
    }
  }

  function tampilkanBeranda() {
    const app = elApp();
    if (!app) { return; }
    document.title = 'HireHub - Temukan Karier Impianmu';
    app.innerHTML = htmlBeranda();

    // Bind form pencarian hero
    const form = document.getElementById('form-cari-hero');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const q = (form.querySelector('#hero-q').value || '').trim().slice(0, 100);
        const lokasi = (form.querySelector('#hero-lokasi').value || '').trim().slice(0, 50);
        const p = new URLSearchParams();
        if (q) { p.set('q', q); }
        if (lokasi) { p.set('lokasi', lokasi); }
        const s = p.toString();
        navigasi('#/cari' + (s ? '?' + s : ''));
      });
    }

    muatDataBeranda();

    // Gulir ke bagian yang tertunda (mis. klik "Tentang Kami" dari halaman lain)
    if (targetGulirTertunda) {
      const id = targetGulirTertunda;
      targetGulirTertunda = '';
      window.setTimeout(function () { gulirKe(id); }, 80);
    }
  }

  // ------------------------------------------------------------------
  // CARI LOWONGAN PUBLIK (#/cari?q=...&lokasi=...&tipe=...&provinsi_id=...&sort=...&page=...)
  // ------------------------------------------------------------------
  function sortValid(nilai) {
    const v = String(nilai || '');
    return DAFTAR_URUT.some(function (u) { return u[0] === v; }) ? v : 'created_at|desc';
  }

  function bacaParamCari() {
    const p = queryHash();
    const tipe = p.get('tipe') || '';
    return {
      q: (p.get('q') || '').trim().slice(0, 100),
      lokasi: (p.get('lokasi') || '').trim().slice(0, 50),
      tipe: DAFTAR_TIPE.indexOf(tipe) >= 0 ? tipe : '',
      provinsi_id: (p.get('provinsi_id') || '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, 10),
      sort: sortValid(p.get('sort')),
      page: Math.max(1, parseInt(p.get('page') || '1', 10) || 1)
    };
  }

  function buatHashCari(f) {
    const p = new URLSearchParams();
    if (f.q) { p.set('q', f.q); }
    if (f.lokasi) { p.set('lokasi', f.lokasi); }
    if (f.tipe) { p.set('tipe', f.tipe); }
    if (f.provinsi_id) { p.set('provinsi_id', f.provinsi_id); }
    if (f.sort && f.sort !== 'created_at|desc') { p.set('sort', f.sort); }
    if (f.page && f.page > 1) { p.set('page', String(f.page)); }
    const s = p.toString();
    return '#/cari' + (s ? '?' + s : '');
  }

  function opsiHtml(daftar, terpilih) {
    return daftar.map(function (x) {
      const nilai = Array.isArray(x) ? x[0] : x;
      const label = Array.isArray(x) ? x[1] : x;
      return '<option value="' + esc(nilai) + '"' + (String(nilai) === String(terpilih) ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }

  function htmlCari(f) {
    return bungkusPublik('cari', `
      <section class="lcari-kepala">
        <div class="lwadah">
          <nav class="lremah" aria-label="Remah roti"><a href="#/beranda">Beranda</a><span>/</span><span>Cari Lowongan</span></nav>
          <h1>Cari Lowongan Kerja</h1>
          <p>Temukan peluang karier yang sesuai dengan posisi, lokasi, dan tipe pekerjaan yang kamu inginkan.</p>
        </div>
      </section>
      <section class="lseksi lseksi-rapat">
        <div class="lwadah">
          <form class="lcari-form" id="form-cari-publik" role="search" novalidate>
            <div class="lcari-field lcari-field-q">
              <label for="cari-q">Posisi / Kata Kunci</label>
              <div class="lcari-input">${ikon('search', 16)}<input id="cari-q" name="q" type="search" placeholder="Posisi, perusahaan, lokasi..." maxlength="100" value="${esc(f.q)}" autocomplete="off"></div>
            </div>
            <div class="lcari-field">
              <label for="cari-lokasi">Lokasi</label>
              <div class="lcari-input">${ikon('pin', 16)}<input id="cari-lokasi" name="lokasi" type="search" placeholder="Contoh: Jakarta" maxlength="50" value="${esc(f.lokasi)}" autocomplete="off"></div>
            </div>
            <div class="lcari-field">
              <label for="cari-provinsi">Provinsi</label>
              <select class="select" id="cari-provinsi" name="provinsi_id"><option value="">Semua provinsi</option></select>
            </div>
            <div class="lcari-field">
              <label for="cari-tipe">Tipe Pekerjaan</label>
              <select class="select" id="cari-tipe" name="tipe"><option value="">Semua tipe</option>${opsiHtml(DAFTAR_TIPE, f.tipe)}</select>
            </div>
            <div class="lcari-field">
              <label for="cari-urut">Urutkan</label>
              <select class="select" id="cari-urut" name="urut">${opsiHtml(DAFTAR_URUT, f.sort)}</select>
            </div>
            <div class="lcari-aksi">
              <button type="submit" class="btn btn-primary" id="cari-submit">${ikon('search', 16)} Cari Lowongan</button>
              <button type="button" class="btn btn-outline" id="cari-reset">${ikon('refresh', 15)} Reset</button>
            </div>
          </form>
          <div class="lcari-ringkasan" id="cari-ringkasan" aria-live="polite"></div>
          <div class="llow-grid" id="cari-hasil">${kartuLowonganSkeleton(6)}</div>
          <div class="lpaginasi" id="cari-paginasi"></div>
        </div>
      </section>
    `);
  }

  function renderPaginasiCari(f, meta) {
    const totalHalaman = Number(meta.total_halaman) || 0;
    const page = Number(meta.page) || 1;
    if (totalHalaman <= 1) { return ''; }

    function tautan(target, label, nonaktif, ikonNama, posisiIkon) {
      if (nonaktif) {
        return '<span class="btn btn-outline btn-sm lpaginasi-nonaktif" aria-disabled="true">' +
          (posisiIkon === 'kiri' ? ikon(ikonNama, 15) + ' ' : '') + esc(label) + (posisiIkon === 'kanan' ? ' ' + ikon(ikonNama, 15) : '') + '</span>';
      }
      const tujuan = Object.assign({}, f, { page: target });
      return '<a class="btn ' + (target === page ? 'btn-primary' : 'btn-outline') + ' btn-sm" href="' + buatHashCari(tujuan) + '"' +
        (target === page ? ' aria-current="page"' : '') + '>' +
        (posisiIkon === 'kiri' ? ikon(ikonNama, 15) + ' ' : '') + esc(label) + (posisiIkon === 'kanan' ? ' ' + ikon(ikonNama, 15) : '') + '</a>';
    }

    let nomor = '';
    let mulai = Math.max(1, page - 2);
    let akhir = Math.min(totalHalaman, mulai + 4);
    mulai = Math.max(1, akhir - 4);
    for (let i = mulai; i <= akhir; i++) {
      nomor += tautan(i, String(i), false);
    }

    return '<div class="lpaginasi-info">Halaman <strong>' + page + '</strong> dari <strong>' + totalHalaman + '</strong></div>' +
      '<div class="lpaginasi-tombol">' +
      tautan(page - 1, 'Sebelumnya', page <= 1, 'left', 'kiri') +
      nomor +
      tautan(page + 1, 'Berikutnya', page >= totalHalaman, 'right', 'kanan') +
      '</div>';
  }

  async function muatHasilCari(f) {
    const kotakHasil = document.getElementById('cari-hasil');
    const kotakRingkasan = document.getElementById('cari-ringkasan');
    const kotakPaginasi = document.getElementById('cari-paginasi');
    if (!kotakHasil) { return; }
    const seq = ++seqCari;

    // Muat daftar provinsi untuk dropdown (gagal pun pencarian tetap jalan).
    api.request('/wilayah/provinsi').then(function (res) {
      if (seq !== seqCari) { return; }
      const sel = document.getElementById('cari-provinsi');
      if (!sel) { return; }
      const daftar = res && Array.isArray(res.data) ? res.data : [];
      let html = '<option value="">Semua provinsi</option>' + daftar.map(function (w) {
        return '<option value="' + esc(w.id) + '"' + (String(w.id) === String(f.provinsi_id) ? ' selected' : '') + '>' + esc(w.nama) + '</option>';
      }).join('');
      if (f.provinsi_id && !daftar.some(function (w) { return String(w.id) === String(f.provinsi_id); })) {
        html += '<option value="' + esc(f.provinsi_id) + '" selected>Provinsi #' + esc(f.provinsi_id) + '</option>';
      }
      sel.innerHTML = html;
    }).catch(function () { /* dropdown tetap "Semua provinsi" */ });

    const bagianSort = f.sort.split('|');
    const parameter = {
      q: f.q, lokasi: f.lokasi, tipe: f.tipe, provinsi_id: f.provinsi_id,
      sort: bagianSort[0] || 'created_at', order: bagianSort[1] || 'desc',
      page: f.page, per_page: 9
    };

    let res = null;
    let err = null;
    try {
      res = await api.request('/publik/lowongan' + api.query(parameter));
    } catch (e) {
      err = e;
    }
    if (seq !== seqCari || !document.getElementById('cari-hasil')) { return; }

    if (err || !res || !Array.isArray(res.data)) {
      kotakRingkasan.innerHTML = '';
      kotakPaginasi.innerHTML = '';
      kotakHasil.innerHTML = '<div class="lgrid-penuh">' + kotakGagal('Lowongan belum dapat dimuat.', 'cari') + '</div>';
      return;
    }

    const meta = res.meta || { page: f.page, per_page: 9, total: res.data.length, total_halaman: 1 };
    const total = Number(meta.total) || 0;

    // Jika halaman melebihi total halaman (mis. data berkurang), arahkan ke halaman terakhir.
    if (!res.data.length && f.page > 1 && total > 0 && meta.total_halaman) {
      const tujuan = Object.assign({}, f, { page: Number(meta.total_halaman) || 1 });
      navigasi(buatHashCari(tujuan));
      return;
    }

    const kataFilter = [];
    if (f.q) { kataFilter.push('kata kunci "' + f.q + '"'); }
    if (f.lokasi) { kataFilter.push('lokasi "' + f.lokasi + '"'); }
    if (f.tipe) { kataFilter.push('tipe ' + f.tipe); }
    if (f.provinsi_id) {
      const sel = document.getElementById('cari-provinsi');
      let namaProvinsi = '';
      if (sel) {
        const opsi = Array.prototype.find.call(sel.options, function (o) { return o.value === f.provinsi_id; });
        if (opsi) { namaProvinsi = opsi.textContent; }
      }
      kataFilter.push(namaProvinsi ? 'provinsi ' + namaProvinsi : 'provinsi #' + f.provinsi_id);
    }

    kotakRingkasan.innerHTML = total > 0
      ? '<span class="lhasil-jumlah">' + ikon('briefcase', 16) + ' Menampilkan <strong>' + formatAngka(total) + '</strong> lowongan' +
        (kataFilter.length ? ' untuk ' + esc(kataFilter.join(', ')) : '') + '</span>'
      : '';

    if (!res.data.length) {
      kotakHasil.innerHTML = '<div class="lgrid-penuh">' +
        kotakKosong('search', 'Lowongan tidak ditemukan',
          'Tidak ada lowongan yang cocok dengan pencarianmu. Coba ubah kata kunci, lokasi, atau filter lainnya.') +
        '<div class="lkosong-aksi"><button type="button" class="btn btn-primary" id="cari-kosong-reset">' + ikon('refresh', 15) + ' Reset Pencarian</button></div>' +
        '</div>';
      kotakPaginasi.innerHTML = '';
      const btnResetKosong = document.getElementById('cari-kosong-reset');
      if (btnResetKosong) { btnResetKosong.addEventListener('click', function () { navigasi('#/cari'); }); }
      return;
    }

    kotakHasil.innerHTML = res.data.map(kartuLowonganPublik).join('');
    kotakPaginasi.innerHTML = renderPaginasiCari(f, meta);
  }

  function tampilkanCariLowongan() {
    const app = elApp();
    if (!app) { return; }
    const f = bacaParamCari();
    hasilCariTerakhir = f;
    document.title = 'Cari Lowongan - HireHub';
    app.innerHTML = htmlCari(f);
    window.scrollTo(0, 0);

    const form = document.getElementById('form-cari-publik');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const baru = {
          q: (form.querySelector('#cari-q').value || '').trim().slice(0, 100),
          lokasi: (form.querySelector('#cari-lokasi').value || '').trim().slice(0, 50),
          tipe: form.querySelector('#cari-tipe').value,
          provinsi_id: form.querySelector('#cari-provinsi').value,
          sort: sortValid(form.querySelector('#cari-urut').value),
          page: 1
        };
        navigasi(buatHashCari(baru));
      });
    }
    const reset = document.getElementById('cari-reset');
    if (reset) {
      reset.addEventListener('click', function () { navigasi('#/cari'); });
    }

    muatHasilCari(f);
  }

  // ------------------------------------------------------------------
  // DETAIL LOWONGAN PUBLIK (#/lowongan/{id})
  // ------------------------------------------------------------------
  function paragrafDeskripsi(teks) {
    if (!teks || !String(teks).trim()) {
      return '<p class="muted">Belum ada deskripsi pekerjaan untuk lowongan ini.</p>';
    }
    return String(teks).split(/\n{2,}/).map(function (p) {
      return '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function daftarPersyaratan(teks) {
    const poin = teks
      ? String(teks).split(/\r?\n/).map(function (s) { return s.replace(/^[\s\-•*]+/, '').trim(); }).filter(Boolean)
      : [];
    if (!poin.length) {
      return '<p class="muted">Belum ada persyaratan khusus yang dicantumkan.</p>';
    }
    return '<ul class="ldetail-syarat">' + poin.map(function (p) {
      return '<li><span class="ldetail-cek">' + ikon('check', 15) + '</span><span>' + esc(p) + '</span></li>';
    }).join('') + '</ul>';
  }

  function htmlDetail(d) {
    const wilayah = [d.kota_nama, d.provinsi_nama].filter(Boolean).join(', ');
    return `
      <nav class="lremah" aria-label="Remah roti">
        <a href="#/beranda">Beranda</a><span>/</span>
        <a href="#/cari">Cari Lowongan</a><span>/</span>
        <span>${esc(d.posisi)}</span>
      </nav>
      <div class="ldetail-grid">
        <section class="ldetail-utama">
          <div class="ldetail-kepala">
            <span class="ldetail-ikon">${ikon('briefcase', 26)}</span>
            <div class="ldetail-kepala-teks">
              <div class="ldetail-badge">${U.badge(d.tipe || '-', U.kelasTipe(d.tipe))} <span class="llow-kode">${esc(d.kode_lowongan)}</span></div>
              <h1>${esc(d.posisi)}</h1>
              <div class="ldetail-perusahaan">${ikon('building', 17)} <span>${esc(d.perusahaan)}</span></div>
            </div>
          </div>
          <div class="ldetail-info">
            <div class="ldetail-info-item">
              <span class="ldetail-info-ikon">${ikon('pin', 17)}</span>
              <div><small>Lokasi</small><strong>${esc(d.lokasi)}${wilayah ? ' &middot; ' + esc(wilayah) : ''}</strong></div>
            </div>
            <div class="ldetail-info-item">
              <span class="ldetail-info-ikon">${ikon('briefcase', 17)}</span>
              <div><small>Tipe Pekerjaan</small><strong>${esc(d.tipe || '-')}</strong></div>
            </div>
            <div class="ldetail-info-item">
              <span class="ldetail-info-ikon">${ikon('clock', 17)}</span>
              <div><small>Dipublikasikan</small><strong>${esc(U.formatTanggal(d.created_at, false))}</strong></div>
            </div>
          </div>
          ${d.alamat ? '<div class="ldetail-alamat">' + ikon('building', 16) + ' <span>' + esc(d.alamat) + '</span></div>' : ''}
          <div class="ldetail-bagian">
            <h2>Deskripsi Pekerjaan</h2>
            <div class="ldetail-prosa">${paragrafDeskripsi(d.deskripsi)}</div>
          </div>
          <div class="ldetail-bagian">
            <h2>Persyaratan</h2>
            ${daftarPersyaratan(d.persyaratan)}
          </div>
        </section>
        <aside class="ldetail-sisi">
          <div class="ldetail-aksi">
            <h3>Tertarik dengan posisi ini?</h3>
            <p>Masuk atau daftar akun pelamar untuk mengirim lamaran dan memantau statusnya.</p>
            <a class="btn btn-primary btn-lg btn-blok" href="#/login">${ikon('send', 17)} Lamar Sekarang</a>
            <a class="btn btn-outline btn-blok" href="#/register">${ikon('user', 16)} Daftar sebagai Pelamar</a>
            <p class="ldetail-aksi-catatan">${ikon('lock', 13)} Data lamaran hanya dapat dikirim setelah login.</p>
          </div>
          <div class="ldetail-ringkas">
            <h3>Informasi Lowongan</h3>
            <dl>
              <div><dt>Kode Lowongan</dt><dd>${esc(d.kode_lowongan)}</dd></div>
              <div><dt>Perusahaan</dt><dd>${esc(d.perusahaan)}</dd></div>
              <div><dt>Tipe</dt><dd>${esc(d.tipe || '-')}</dd></div>
              <div><dt>Lokasi</dt><dd>${esc(d.lokasi)}</dd></div>
              <div><dt>Wilayah</dt><dd>${esc(wilayah || '-')}</dd></div>
              <div><dt>Dipublikasikan</dt><dd>${esc(U.formatTanggal(d.created_at, false))}</dd></div>
            </dl>
          </div>
          <a class="ldetail-kembali" href="#/cari">${ikon('left', 15)} Lihat Lowongan Lainnya</a>
        </aside>
      </div>`;
  }

  async function tampilkanDetailLowongan(rawId) {
    const app = elApp();
    if (!app) { return; }
    const id = String(rawId || '').trim();
    document.title = 'Detail Lowongan - HireHub';
    app.innerHTML = bungkusPublik('cari', `
      <section class="lseksi lseksi-rapat">
        <div class="lwadah">
          <div id="ldetail-isi">${kartuLowonganSkeleton(2)}</div>
        </div>
      </section>`);
    window.scrollTo(0, 0);

    const seq = ++seqDetail;
    let res = null;
    let err = null;
    try {
      res = await api.request('/publik/lowongan/' + encodeURIComponent(id));
    } catch (e) {
      err = e;
    }
    if (seq !== seqDetail || !document.getElementById('ldetail-isi')) { return; }
    const isi = document.getElementById('ldetail-isi');

    if (err && err.status === 404) {
      isi.innerHTML = '<div class="lkosong lkosong-besar">' +
        '<span class="lkosong-ikon">' + ikon('briefcase', 28) + '</span>' +
        '<h3>Lowongan tidak ditemukan</h3>' +
        '<p>Lowongan mungkin sudah dihapus atau alamatnya tidak benar. Cari lowongan lain yang tersedia.</p>' +
        '<a class="btn btn-primary" href="#/cari">' + ikon('search', 16) + ' Cari Lowongan Lain</a>' +
        '</div>';
      return;
    }
    if (err || !res || !res.data) {
      isi.innerHTML = kotakGagal('Detail lowongan belum dapat dimuat.', 'detail:' + id);
      return;
    }

    const d = res.data;
    document.title = d.posisi + ' - HireHub';
    isi.innerHTML = htmlDetail(d);
  }

  // ------------------------------------------------------------------
  // Router publik (dipanggil bagian aplikasi saat pengunjung belum login)
  // ------------------------------------------------------------------
  function route() {
    const seg = segHash();
    const halaman = seg[0] || 'beranda';
    if (halaman === 'lowongan' && seg[1]) {
      tampilkanDetailLowongan(seg[1]);
      return;
    }
    if (halaman === 'cari') {
      tampilkanCariLowongan();
      return;
    }
    tampilkanBeranda();
  }

  JC.landing = {
    route: route,
    tampilkanBeranda: tampilkanBeranda,
    tampilkanCariLowongan: tampilkanCariLowongan,
    tampilkanDetailLowongan: tampilkanDetailLowongan
  };
})();

// =====================================================================
// BAGIAN 5 -- ROUTER HASH, STATE, EVENT HANDLER, DAN INISIALISASI
// =====================================================================

// =====================================================================
// client/js/main.js -- Logika utama aplikasi HireHub (SPA)
// ---------------------------------------------------------------------
// Tanggung jawab:
//   - Autentikasi: login, registrasi, sesi JWT di sessionStorage, logout.
//   - Router berbasis hash:
//       publik (tanpa login): #/beranda, #/cari, #/lowongan/{id},
//                             #/login, #/register (bagian landing)
//       setelah login       : #/dashboard, #/lowongan, #/lowongan/{id},
//                             #/lamaran, #/pengguna [admin], #/log [admin],
//                             #/profil.
//   - Dashboard berbeda untuk 3 role: admin, perekrut, pelamar.
//   - CRUD lowongan + form wilayah (dropdown provinsi/kabupaten via proxy
//     backend /wilayah/*) + pencarian koordinat & peta skematis.
//   - Lamaran: kirim lamaran (multipart CV), ubah status, unduh CV,
//     tarik lamaran (pelamar), hapus (admin).
//   - Kelola pengguna (admin) dan log API + log eksternal (admin).
//   - Validasi form, notifikasi (toast), loading state, konfirmasi modal.
// Nama : LAELA RUSTIANI  |  NIM : 23670004  |  Kelas : R7D
// =====================================================================
(function () {
  'use strict';

  const JC = window.JC;
  const U = JC.ui;
  const V = JC.views;
  const api = JC.api;
  const app = document.getElementById('app');

  // Komponen empty-state & panel kesalahan ada di JC.ui; disalin ke V agar
  // pemanggilan di bawah konsisten (V.kosong / V.panelKesalahan).
  V.kosong = U.kosong;
  V.panelKesalahan = U.panelKesalahan;

  // ------------------------------------------------------------------
  // State aplikasi
  // ------------------------------------------------------------------
  const state = {
    user: null,
    renderSeq: 0,
    sedangKeluar: false,
    filterLowongan: { q: '', provinsi_id: '', tipe: '', urut: 'created_at|desc', milik_saya: '1', page: 1 },
    filterLamaran: { status: '', page: 1 },
    filterPengguna: { q: '', role: '', page: 1 },
    log: {
      tab: 'api',
      api: { status: '', method: '', username: '', dari: '', sampai: '', page: 1 },
      eksternal: { layanan: '', sukses: '', page: 1 }
    },
    provinsi: { daftar: null, memuat: false, peringatan: '', sumber: '', error: '' },
    kabupatenCache: {}
  };

  function resetStatePengguna() {
    state.filterLowongan = { q: '', provinsi_id: '', tipe: '', urut: 'created_at|desc', milik_saya: '1', page: 1 };
    state.filterLamaran = { status: '', page: 1 };
    state.filterPengguna = { q: '', role: '', page: 1 };
    state.log = {
      tab: 'api',
      api: { status: '', method: '', username: '', dari: '', sampai: '', page: 1 },
      eksternal: { layanan: '', sukses: '', page: 1 }
    };
    state.kabupatenCache = {};
  }

  // ------------------------------------------------------------------
  // Utilitas umum
  // ------------------------------------------------------------------
  function segmenHash() {
    const h = (window.location.hash || '').replace(/^#\/?/, '');
    return h.split('?')[0].split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (e) { return s; }
    });
  }

  function setNav(kunci, judul) {
    document.querySelectorAll('#sidebar .nav-link').forEach(function (a) {
      a.classList.toggle('aktif', a.getAttribute('data-nav') === kunci);
    });
    const j = document.getElementById('judul-halaman');
    if (j) { j.textContent = judul || ''; }
    document.title = (judul ? judul + ' - ' : '') + 'HireHub';
  }

  function tutupSidebar() {
    const sh = document.getElementById('app-shell');
    if (sh) { sh.classList.remove('sidebar-terbuka'); }
  }

  function pesanError(err, cadangan) {
    if (!err) { return cadangan || 'Terjadi kesalahan.'; }
    if (err.status === 0) { return 'Tidak dapat terhubung ke server API. Periksa koneksi lalu coba lagi.'; }
    return err.pesan || cadangan || 'Terjadi kesalahan.';
  }

  // Apakah operasi async yang dimulai pada urutan seq masih relevan?
  function bolehLanjut(seq) {
    return seq === state.renderSeq && !!state.user && !!document.getElementById('konten');
  }

  function parseDesimal(teks) {
    const t = String(teks === null || teks === undefined ? '' : teks).trim().replace(',', '.');
    if (t === '') { return null; }
    const n = Number(t);
    return isFinite(n) ? n : null;
  }

  // Menyamakan data pengguna di state & sessionStorage dengan respons /auth/me.
  // Mengembalikan true bila role berubah (shell perlu dibangun ulang).
  function sinkronUser(me) {
    if (!me || !me.data || !state.user) { return false; }
    const baru = Object.assign({}, state.user, me.data);
    const roleBerubah = baru.role !== state.user.role;
    state.user = baru;
    api.simpanSesi(api.token(), baru);
    if (roleBerubah) {
      app.innerHTML = V.appShell(baru);
      bindShell();
    }
    return roleBerubah;
  }

  // ------------------------------------------------------------------
  // Delegasi klik global untuk aksi yang ada di banyak halaman
  // ------------------------------------------------------------------
  document.addEventListener('click', function (ev) {
    const el = ev.target.closest ? ev.target.closest('[data-aksi]') : null;
    if (!el) { return; }
    const aksi = el.getAttribute('data-aksi');
    if (aksi === 'logout') { ev.preventDefault(); aksiLogout(); }
    else if (aksi === 'muat-ulang') { renderHalaman(); }
    else if (aksi === 'tambah-lowongan') { bukaFormLowongan('tambah', null); }
    else if (aksi === 'edit-lowongan') { bukaFormLowongan('edit', el.getAttribute('data-id')); }
    else if (aksi === 'hapus-lowongan') { hapusLowongan(el.getAttribute('data-id'), el.getAttribute('data-judul')); }
  });

  // ------------------------------------------------------------------
  // AUTENTIKASI
  // ------------------------------------------------------------------
  function pasangLihatPassword(akar) {
    akar.querySelectorAll('[data-lihat-password]').forEach(function (b) {
      b.addEventListener('click', function () {
        const inp = document.getElementById(b.getAttribute('data-lihat-password'));
        if (!inp) { return; }
        inp.type = inp.type === 'password' ? 'text' : 'password';
      });
    });
  }

  // Kotak error form bisa berada di dalam <form> (form modal) atau tepat di atasnya
  // (form login/registrasi di dalam kartu auth), jadi dicari di induk terdekat.
  function kotakErrorForm(form) {
    if (!form) { return null; }
    return form.querySelector('[data-error-form]') || (form.parentElement ? form.parentElement.querySelector('[data-error-form]') : null);
  }

  function bersihkanErrorForm(form) {
    if (!form) { return; }
    U.bersihkanError(form);
    const kotak = kotakErrorForm(form);
    if (kotak && !form.contains(kotak)) {
      kotak.textContent = '';
      kotak.classList.remove('tampil');
    }
  }

  function tandaiField(input, pesan) {
    if (!input) { return; }
    input.classList.add('is-invalid');
    const field = input.closest('.field');
    const kotak = field ? field.querySelector('.field-msg') : null;
    if (kotak) { kotak.textContent = pesan; }
  }

  function tampilkanLogin(prefill) {
    state.renderSeq++;
    state.halaman = 'login';
    document.title = 'Login - HireHub';
    app.innerHTML = V.halamanLogin(prefill || {});
    const form = app.querySelector('#form-login');
    if (!form) { return; }
    pasangLihatPassword(app);

    app.querySelectorAll('.chip-demo').forEach(function (chip) {
      chip.addEventListener('click', function () {
        form.querySelector('#login-username').value = chip.getAttribute('data-demo-username');
        form.querySelector('#login-password').value = chip.getAttribute('data-demo-password');
        bersihkanErrorForm(form);
        form.querySelector('#login-submit').focus();
      });
    });

    let sedang = false;
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (sedang) { return; }
      bersihkanErrorForm(form);
      const inpU = form.querySelector('#login-username');
      const inpP = form.querySelector('#login-password');
      const username = inpU.value.trim();
      const password = inpP.value;
      let pertama = null;
      if (!username) { tandaiField(inpU, 'Username wajib diisi'); pertama = pertama || inpU; }
      if (!password) { tandaiField(inpP, 'Password wajib diisi'); pertama = pertama || inpP; }
      if (pertama) { pertama.focus(); return; }

      const btn = form.querySelector('#login-submit');
      U.tombolSibuk(btn, true, 'Memeriksa...');
      sedang = true;
      try {
        const res = await api.request('/auth/login', { method: 'POST', body: { username: username, password: password }, auth: false });
        if (!res || !res.token) { throw { status: 500, pesan: 'Respons login dari server tidak lengkap.' }; }
        let user = res.user;
        api.simpanSesi(res.token, user);
        try {
          const me = await api.request('/auth/me');
          if (me && me.data) {
            user = Object.assign({}, user, me.data);
            api.simpanSesi(res.token, user);
          }
        } catch (e) { /* data dari respons login sudah cukup */ }
        state.user = user;
        resetStatePengguna();
        U.toast('Selamat datang, ' + user.nama + '! Anda masuk sebagai ' + user.role + '.', 'sukses');
        masukAplikasi();
      } catch (err) {
        if (!document.body.contains(form)) { return; }
        U.tombolSibuk(btn, false);
        sedang = false;
        const pesan = (err && err.pesan) || 'Login gagal. Silakan coba lagi.';
        U.tampilkanErrorForm(kotakErrorForm(form), pesan);
        if (err && err.status === 401) {
          inpP.value = '';
          inpP.focus();
        }
      }
    });
  }

  function tampilkanRegister() {
    state.renderSeq++;
    state.halaman = 'register';
    document.title = 'Daftar Akun - HireHub';
    app.innerHTML = V.halamanRegister();
    const form = app.querySelector('#form-register');
    if (!form) { return; }
    pasangLihatPassword(app);

    let sedang = false;
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (sedang) { return; }
      bersihkanErrorForm(form);
      const inpNama = form.querySelector('#reg-nama');
      const inpUser = form.querySelector('#reg-username');
      const inpEmail = form.querySelector('#reg-email');
      const inpPass = form.querySelector('#reg-password');
      const inpPass2 = form.querySelector('#reg-password2');
      const nama = inpNama.value.trim();
      const username = inpUser.value.trim();
      const email = inpEmail.value.trim();
      const password = inpPass.value;
      const password2 = inpPass2.value;
      let pertama = null;
      function gagal(input, pesan) { tandaiField(input, pesan); pertama = pertama || input; }

      if (nama.length < 2) { gagal(inpNama, 'Nama lengkap minimal 2 karakter'); }
      else if (nama.length > 100) { gagal(inpNama, 'Nama lengkap maksimal 100 karakter'); }
      if (!/^[A-Za-z0-9]{4,30}$/.test(username)) { gagal(inpUser, 'Username harus 4-30 karakter huruf/angka tanpa spasi'); }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { gagal(inpEmail, 'Format email tidak valid'); }
      else if (email.length > 100) { gagal(inpEmail, 'Email maksimal 100 karakter'); }
      if (password.length < 8) { gagal(inpPass, 'Password minimal 8 karakter'); }
      else if (password.length > 72) { gagal(inpPass, 'Password maksimal 72 karakter'); }
      if (!password2 || password2 !== password) { gagal(inpPass2, 'Konfirmasi password tidak sama dengan password'); }
      if (pertama) { pertama.focus(); return; }

      const btn = form.querySelector('#reg-submit');
      U.tombolSibuk(btn, true, 'Mendaftarkan...');
      sedang = true;
      try {
        const res = await api.request('/auth/register', { method: 'POST', body: { nama: nama, username: username, email: email, password: password }, auth: false });
        U.toast((res && res.pesan) || 'Registrasi berhasil. Silakan login.', 'sukses');
        tampilkanLogin({ username: username });
        history.replaceState(null, '', '#/login');
      } catch (err) {
        if (!document.body.contains(form)) { return; }
        U.tombolSibuk(btn, false);
        sedang = false;
        const pesan = (err && err.pesan) || 'Registrasi gagal. Silakan coba lagi.';
        U.tampilkanErrorForm(kotakErrorForm(form), pesan);
        const kecil = String(pesan).toLowerCase();
        if (kecil.indexOf('username') >= 0) { tandaiField(inpUser, pesan); inpUser.focus(); }
        else if (kecil.indexOf('email') >= 0) { tandaiField(inpEmail, pesan); inpEmail.focus(); }
        else if (kecil.indexOf('password') >= 0) { tandaiField(inpPass, pesan); inpPass.focus(); }
      }
    });
  }

  async function aksiLogout() {
    const ya = await U.konfirmasi({
      judul: 'Keluar dari akun?',
      pesan: 'Token sesi akan dihapus dari sessionStorage. Anda perlu login kembali untuk mengakses data HireHub.',
      tombol: 'Ya, keluar',
      tipe: 'utama'
    });
    if (!ya) { return; }
    keluarAplikasi();
  }

  function keluarAplikasi() {
    state.renderSeq++;
    api.hapusSesi();
    state.user = null;
    resetStatePengguna();
    document.querySelectorAll('#modal-root .modal-backdrop').forEach(function (el) { el.remove(); });
    document.body.classList.remove('modal-terbuka');
    U.toast('Anda telah keluar dari akun.', 'info');
    tampilkanLogin();
    history.replaceState(null, '', '#/login');
  }

  // Dipanggil dari bagian API saat server menjawab 401 (token tidak valid/kedaluwarsa)
  JC.onUnauthorized = function (err) {
    if (!state.user) { return; }
    state.renderSeq++;
    api.hapusSesi();
    state.user = null;
    resetStatePengguna();
    document.querySelectorAll('#modal-root .modal-backdrop').forEach(function (el) { el.remove(); });
    document.body.classList.remove('modal-terbuka');
    const pesan = (err && err.pesan) ? err.pesan : 'Sesi Anda telah berakhir';
    U.toast(pesan + '. Silakan masuk kembali.', 'peringatan');
    tampilkanLogin();
    history.replaceState(null, '', '#/login');
  };

  // ------------------------------------------------------------------
  // KERANGKA APLIKASI, ROUTER, DAN BOOT
  // ------------------------------------------------------------------
  function bindShell() {
    const shell = document.getElementById('app-shell');
    if (!shell) { return; }
    const buka = shell.querySelector('[data-aksi="buka-sidebar"]');
    if (buka) { buka.addEventListener('click', function () { shell.classList.add('sidebar-terbuka'); }); }
    const tutup = shell.querySelector('[data-aksi="tutup-sidebar"]');
    if (tutup) { tutup.addEventListener('click', function () { shell.classList.remove('sidebar-terbuka'); }); }
    shell.querySelectorAll('.nav-link').forEach(function (a) {
      a.addEventListener('click', function () { shell.classList.remove('sidebar-terbuka'); });
    });
  }

  function masukAplikasi() {
    app.innerHTML = V.appShell(state.user);
    bindShell();
    const seg = segmenHash();
    if (!seg[0] || seg[0] === 'login' || seg[0] === 'register') {
      if (window.location.hash === '#/dashboard') { renderHalaman(); } else { window.location.hash = '#/dashboard'; }
      return;
    }
    renderHalaman();
  }

  // Rute yang boleh dilihat pengunjung tanpa login (ditangani bagian landing).
  function rutePublikGuest(halaman, seg) {
    if (halaman === '' || halaman === 'beranda' || halaman === 'cari') { return true; }
    return halaman === 'lowongan' && Boolean(seg[1]);
  }

  function renderHalaman() {
    const seg = segmenHash();
    const halaman = seg[0] || 'dashboard';

    if (!state.user) {
      if (halaman === 'register') {
        tampilkanRegister();
        return;
      }
      if (halaman === 'login') {
        tampilkanLogin();
        return;
      }
      if (rutePublikGuest(halaman, seg) && JC.landing) {
        if (halaman === '') { history.replaceState(null, '', '#/beranda'); }
        JC.landing.route();
        return;
      }
      // Rute terproteksi / tidak dikenal -> halaman login.
      tampilkanLogin();
      if (window.location.hash !== '#/login') { history.replaceState(null, '', '#/login'); }
      return;
    }

    if (halaman === 'login' || halaman === 'register' || halaman === 'beranda' || halaman === 'cari' || halaman === '') {
      if (window.location.hash === '#/dashboard') { renderHalaman(); } else { window.location.hash = '#/dashboard'; }
      return;
    }

    if (!document.getElementById('app-shell')) {
      app.innerHTML = V.appShell(state.user);
      bindShell();
    }
    tutupSidebar();

    const khususAdmin = halaman === 'pengguna' || halaman === 'log';
    if (khususAdmin && state.user.role !== 'admin') {
      U.toast('Akses ditolak: halaman ini khusus admin.', 'peringatan');
      if (window.location.hash === '#/dashboard') { renderHalaman(); } else { window.location.hash = '#/dashboard'; }
      return;
    }

    switch (halaman) {
      case 'dashboard': halamanDashboard(); break;
      case 'lowongan':
        if (seg[1]) { halamanDetailLowongan(seg[1]); } else { halamanLowongan(); }
        break;
      case 'lamaran': halamanLamaran(); break;
      case 'pengguna': halamanPengguna(); break;
      case 'log': halamanLog(); break;
      case 'profil': halamanProfil(); break;
      default:
        U.toast('Halaman tidak ditemukan.', 'peringatan');
        if (window.location.hash === '#/dashboard') { renderHalaman(); } else { window.location.hash = '#/dashboard'; }
    }
  }

  async function boot() {
    const token = api.token();
    if (!token) {
      // Pengunjung tanpa sesi: landing page publik adalah halaman pertama.
      // Tautan langsung ke #/login, #/register, #/cari, atau #/lowongan/{id}
      // tetap dihormati; rute terproteksi diarahkan ke halaman login.
      const h = window.location.hash || '';
      const seg = segmenHash();
      const halaman = seg[0] || '';
      if (halaman === 'register') {
        tampilkanRegister();
        return;
      }
      if (halaman === 'login') {
        tampilkanLogin();
        return;
      }
      if (rutePublikGuest(halaman, seg) && JC.landing) {
        if (halaman === '') { history.replaceState(null, '', '#/beranda'); }
        JC.landing.route();
        return;
      }
      tampilkanLogin();
      if (h !== '#/login') { history.replaceState(null, '', '#/login'); }
      return;
    }
    app.innerHTML = '<div class="boot-loading"><img src="assets/hirehub-icon.png" alt="" width="52" height="52"><p>Memeriksa sesi Anda...</p></div>';
    try {
      const res = await api.request('/auth/me');
      if (!res || !res.data) { throw { status: 500, pesan: 'Data sesi tidak lengkap.' }; }
      state.user = res.data;
      api.simpanSesi(token, res.data);
      resetStatePengguna();
      masukAplikasi();
    } catch (err) {
      if (err && err.status === 401) {
        api.hapusSesi();
        tampilkanLogin();
        history.replaceState(null, '', '#/login');
        U.toast('Sesi Anda sudah berakhir. Silakan masuk kembali.', 'info');
      } else {
        app.innerHTML =
          '<div class="auth-panel" style="min-height:100vh"><div class="auth-card">' +
            '<div class="kosong" style="border:none;background:transparent;padding:8px 0 0">' +
              '<div class="kosong-ikon" style="background:var(--danger-50);color:var(--danger)">' + U.ikon('alert', 28) + '</div>' +
              '<h3>Tidak dapat terhubung ke server</h3>' +
              '<p>' + U.esc(pesanError(err, 'Pastikan Apache dan MySQL sudah berjalan, lalu coba lagi.')) + '</p>' +
              '<button type="button" class="btn btn-primary" id="boot-retry">' + U.ikon('refresh', 16) + ' Coba Lagi</button>' +
            '</div>' +
            '<p class="auth-alt"><a href="#/login" id="boot-login">Masuk dengan akun lain</a></p>' +
          '</div></div>';
        const b = document.getElementById('boot-retry');
        if (b) { b.addEventListener('click', boot); }
        const l = document.getElementById('boot-login');
        if (l) {
          l.addEventListener('click', function (ev) {
            ev.preventDefault();
            api.hapusSesi();
            state.user = null;
            tampilkanLogin();
            history.replaceState(null, '', '#/login');
          });
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // PROXY WILAYAH (backend /wilayah/*) -- selalu lewat API sendiri
  // ------------------------------------------------------------------
  async function muatProvinsi(paksa) {
    if (state.provinsi.daftar && !paksa) { return state.provinsi; }
    try {
      const res = await api.request('/wilayah/provinsi');
      state.provinsi = {
        daftar: Array.isArray(res.data) ? res.data : [],
        memuat: false,
        peringatan: res.peringatan || '',
        sumber: res.sumber || '',
        error: ''
      };
    } catch (e) {
      if (e && e.status === 401) { throw e; }
      state.provinsi = {
        daftar: [],
        memuat: false,
        peringatan: (e && e.status === 0) ? 'Tidak dapat terhubung ke server untuk memuat data provinsi.' : ((e && e.pesan) || 'Gagal memuat data provinsi.'),
        sumber: '',
        error: (e && e.pesan) || 'Gagal memuat data provinsi.'
      };
    }
    return state.provinsi;
  }

  async function ambilKabupatenAman(provId, paksa) {
    if (!provId) { return { daftar: [], peringatan: '', sumber: '' }; }
    if (!paksa && state.kabupatenCache[provId]) { return state.kabupatenCache[provId]; }
    try {
      const res = await api.request('/wilayah/kabupaten/' + encodeURIComponent(provId));
      const hasil = {
        daftar: Array.isArray(res.data) ? res.data : [],
        peringatan: res.peringatan || '',
        sumber: res.sumber || ''
      };
      if (hasil.daftar.length) { state.kabupatenCache[provId] = hasil; }
      return hasil;
    } catch (e) {
      return {
        daftar: [],
        peringatan: (e && e.status === 0) ? 'Tidak dapat terhubung ke server.' : ((e && e.pesan) || 'Gagal memuat kabupaten/kota.'),
        sumber: ''
      };
    }
  }


  // ------------------------------------------------------------------
  // KOMPONEN BANTU DASHBOARD
  // ------------------------------------------------------------------
  function barisRingkas(href, ikonNama, kelasIkon, judul, sub, kanan) {
    return '<a class="baris-ringkas" href="' + href + '">' +
      '<span class="ringkas-ikon ' + (kelasIkon || '') + '">' + U.ikon(ikonNama, 17) + '</span>' +
      '<div class="br-isi"><div class="br-judul">' + U.esc(judul) + '</div><div class="br-sub">' + U.esc(sub) + '</div></div>' +
      (kanan || '') + '</a>';
  }

  function panelDaftar(judul, tautanHref, tautanTeks, isi, kepalaKanan) {
    const kanan = kepalaKanan || (tautanHref ? '<a class="panel-tautan" href="' + tautanHref + '">' + U.esc(tautanTeks || 'Lihat semua') + ' &rarr;</a>' : '');
    return '<section class="panel"><div class="panel-head"><h2>' + U.esc(judul) + '</h2>' + kanan + '</div><div class="panel-body">' + isi + '</div></section>';
  }

  // ------------------------------------------------------------------
  // DASHBOARD (berbeda untuk admin, perekrut, pelamar)
  // ------------------------------------------------------------------
  async function halamanDashboard() {
    if (!state.user) { return; }
    const peran = state.user.role;
    setNav('dashboard', 'Dashboard');
    const konten = document.getElementById('konten');
    konten.innerHTML = V.skeletonDaftar(2);
    const seq = ++state.renderSeq;

    const minta = [api.request('/auth/me')];
    if (peran === 'admin') {
      minta.push(api.request('/lowongan?per_page=5&sort=created_at&order=desc'));
      minta.push(api.request('/lamaran?per_page=5'));
      minta.push(api.request('/users?per_page=1'));
      minta.push(api.request('/logs/eksternal?per_page=5'));
    } else if (peran === 'perekrut') {
      minta.push(api.request('/lowongan?milik_saya=1&per_page=5&sort=created_at&order=desc'));
      minta.push(api.request('/lamaran?per_page=5'));
      minta.push(api.request('/lamaran?status=Menunggu&per_page=1'));
      minta.push(api.request('/lamaran?status=Diterima&per_page=1'));
    } else {
      minta.push(api.request('/lowongan?per_page=5&sort=created_at&order=desc'));
      minta.push(api.request('/lamaran?per_page=100'));
    }

    const hasil = await Promise.allSettled(minta);
    if (!bolehLanjut(seq)) { return; }
    const nilai = function (i) { return hasil[i] && hasil[i].status === 'fulfilled' ? hasil[i].value : null; };
    const alasan = function (i) { return hasil[i] && hasil[i].status === 'rejected' ? hasil[i].reason : null; };

    // Bila role pengguna berubah (diubah admin), bangun ulang shell & muat ulang.
    if (sinkronUser(nilai(0))) { return renderHalaman(); }
    if (!state.user) { return; }
    const nama = state.user.nama;

    // ================= ADMIN =================
    if (peran === 'admin') {
      const low = nilai(1), lam = nilai(2), usr = nilai(3), log = nilai(4);
      if (!low || !lam || !usr || !log) {
        konten.innerHTML = V.panelKesalahan(pesanError(alasan(1) || alasan(2) || alasan(3) || alasan(4), 'Sebagian data dashboard gagal dimuat.'));
        return;
      }
      const rk = usr.ringkasan || { admin: 0, perekrut: 0, pelamar: 0 };
      const lr = log.ringkasan || { total: 0, berhasil: 0, gagal: 0, emsifa: 0, nominatim: 0, rata_durasi_ms: 0 };

      const daftarLow = low.data.length
        ? '<div class="daftar-ringkas">' + low.data.map(function (l) {
            return barisRingkas('#/lowongan/' + l.id, 'briefcase', '', l.posisi,
              l.perusahaan + ' · ' + l.lokasi + ' · ' + l.kode_lowongan + ' · ' + l.jumlah_lamaran + ' pelamar',
              U.badge(l.tipe, U.kelasTipe(l.tipe)));
          }).join('') + '</div>'
        : '<p class="muted teks-kecil" style="margin:0">Belum ada data lowongan.</p>';

      const daftarLam = lam.data.length
        ? '<div class="daftar-ringkas">' + lam.data.map(function (x) {
            return barisRingkas('#/lamaran', 'user', 'teal', (x.nama_pelamar || x.username) + ' → ' + x.posisi,
              x.perusahaan + ' · ' + x.kode_lowongan + ' · ' + U.formatTanggal(x.created_at, false),
              U.badgeStatus(x.status));
          }).join('') + '</div>'
        : '<p class="muted teks-kecil" style="margin:0">Belum ada lamaran masuk.</p>';

      const daftarLog = log.data.length
        ? '<div class="daftar-ringkas">' + log.data.map(function (g) {
            return barisRingkas('#/log', 'globe', g.sukses ? '' : 'kuning',
              String(g.layanan || '').toUpperCase() + ' · ' + (g.endpoint || '-'),
              U.formatTanggal(g.waktu) + ' · ' + V.durasi(g.durasi_ms) + (g.status_http ? ' · HTTP ' + g.status_http : ''),
              U.badge(g.sukses ? 'Berhasil' : 'Gagal', g.sukses ? 'badge-hijau' : 'badge-merah'));
          }).join('') + '</div>'
        : '<p class="muted teks-kecil" style="margin:0">Belum ada panggilan API eksternal yang tercatat.</p>';

      konten.innerHTML =
        V.sambutan('Halo, ' + nama + '!', 'Ini ringkasan aktivitas HireHub. Kelola pengguna, pantau lowongan dan lamaran, serta periksa kesehatan integrasi API eksternal.',
          '<a class="btn btn-terang" href="#/pengguna">' + U.ikon('users', 17) + ' Kelola Pengguna</a>' +
          '<a class="btn btn-garis-terang" href="#/lowongan">' + U.ikon('briefcase', 17) + ' Kelola Lowongan</a>' +
          '<a class="btn btn-garis-terang" href="#/log">' + U.ikon('activity', 17) + ' Log Sistem</a>') +
        '<div class="grid-stat">' +
          V.kartuStat('users', 'biru', 'Total Pengguna', usr.meta.total, rk.admin + ' admin · ' + rk.perekrut + ' perekrut · ' + rk.pelamar + ' pelamar') +
          V.kartuStat('briefcase', 'teal', 'Total Lowongan', low.meta.total, 'seluruh lowongan tersimpan') +
          V.kartuStat('file', 'ungu', 'Total Lamaran', lam.meta.total, 'lamaran dari pelamar') +
          V.kartuStat('globe', 'kuning', 'Panggilan API Eksternal', lr.total, lr.berhasil + ' berhasil · ' + lr.gagal + ' gagal · rata-rata ' + lr.rata_durasi_ms + ' ms') +
        '</div>' +
        '<div class="grid-dua">' +
          panelDaftar('Lowongan Terbaru', '#/lowongan', 'Kelola lowongan', daftarLow) +
          panelDaftar('Lamaran Terbaru', '#/lamaran', 'Lihat semua lamaran', daftarLam) +
        '</div>' +
        '<div class="mt-20">' +
          panelDaftar('Aktivitas API Eksternal Terbaru', '#/log', 'Buka log sistem', daftarLog,
            '<span class="teks-kecil muted">Emsifa ' + lr.emsifa + ' · Nominatim ' + lr.nominatim + '</span>') +
        '</div>';
      return;
    }

    // ================= PEREKRUT =================
    if (peran === 'perekrut') {
      const low = nilai(1), lam = nilai(2), menunggu = nilai(3), diterima = nilai(4);
      if (!low || !lam) {
        konten.innerHTML = V.panelKesalahan(pesanError(alasan(1) || alasan(2), 'Data dashboard gagal dimuat.'));
        return;
      }
      const jmlMenunggu = menunggu && menunggu.meta ? menunggu.meta.total : 0;
      const jmlDiterima = diterima && diterima.meta ? diterima.meta.total : 0;

      const daftarLow = low.data.length
        ? '<div class="daftar-ringkas">' + low.data.map(function (l) {
            return barisRingkas('#/lowongan/' + l.id, 'briefcase', '', l.posisi,
              l.perusahaan + ' · ' + l.lokasi + ' · ' + l.kode_lowongan + ' · ' + l.jumlah_lamaran + ' pelamar',
              U.badge(l.tipe, U.kelasTipe(l.tipe)));
          }).join('') + '</div>'
        : V.kosong('briefcase', 'Belum ada lowongan', 'Buat lowongan pertama Anda agar pelamar dapat mulai melamar.',
            '<button type="button" class="btn btn-primary" data-aksi="tambah-lowongan">' + U.ikon('plus', 16) + ' Tambah Lowongan</button>');

      const daftarLam = lam.data.length
        ? '<div class="daftar-ringkas">' + lam.data.map(function (x) {
            return barisRingkas('#/lamaran', 'user', 'teal', (x.nama_pelamar || x.username) + ' → ' + x.posisi,
              x.perusahaan + ' · ' + x.kode_lowongan + ' · ' + U.formatTanggal(x.created_at, false),
              U.badgeStatus(x.status));
          }).join('') + '</div>'
        : '<p class="muted teks-kecil" style="margin:0">Belum ada lamaran yang masuk ke lowongan Anda.</p>';

      konten.innerHTML =
        V.sambutan('Halo, ' + nama + '!', 'Kelola lowongan milik Anda dan proses lamaran yang masuk. Perbarui status lamaran agar pelamar mendapat kepastian.',
          '<button type="button" class="btn btn-terang" data-aksi="tambah-lowongan">' + U.ikon('plus', 17) + ' Tambah Lowongan</button>' +
          '<a class="btn btn-garis-terang" href="#/lamaran">' + U.ikon('file', 17) + ' Lihat Lamaran Masuk</a>') +
        '<div class="grid-stat">' +
          V.kartuStat('briefcase', 'biru', 'Lowongan Saya', low.meta.total, 'lowongan yang Anda kelola') +
          V.kartuStat('file', 'teal', 'Lamaran Masuk', lam.meta.total, 'lamaran pada lowongan Anda') +
          V.kartuStat('clock', 'kuning', 'Menunggu Ditinjau', jmlMenunggu, 'perlu segera diproses') +
          V.kartuStat('check', 'hijau', 'Diterima', jmlDiterima, 'pelamar lolos seleksi') +
        '</div>' +
        '<div class="grid-dua">' +
          panelDaftar('Lowongan Saya Terbaru', '#/lowongan', 'Kelola lowongan', daftarLow) +
          panelDaftar('Lamaran Terbaru', '#/lamaran', 'Lihat lamaran masuk', daftarLam) +
        '</div>';
      return;
    }

    // ================= PELAMAR =================
    const low = nilai(1), lam = nilai(2);
    if (!low || !lam) {
      konten.innerHTML = V.panelKesalahan(pesanError(alasan(1) || alasan(2), 'Data dashboard gagal dimuat.'));
      return;
    }
    const semuaLamaran = Array.isArray(lam.data) ? lam.data : [];
    const totalLamaran = lam.meta ? lam.meta.total : semuaLamaran.length;
    const hitung = function (s) { return semuaLamaran.filter(function (x) { return x.status === s; }).length; };
    const jmlMenunggu = hitung('Menunggu'), jmlDiproses = hitung('Diproses'), jmlDiterima = hitung('Diterima'), jmlDitolak = hitung('Ditolak');

    const daftarLow = low.data.length
      ? '<div class="daftar-ringkas">' + low.data.map(function (l) {
          return barisRingkas('#/lowongan/' + l.id, 'briefcase', '', l.posisi,
            l.perusahaan + ' · ' + l.lokasi + ' · ' + l.kode_lowongan,
            U.badge(l.tipe, U.kelasTipe(l.tipe)));
        }).join('') + '</div>'
      : '<p class="muted teks-kecil" style="margin:0">Belum ada lowongan tersedia.</p>';

    const daftarLam = semuaLamaran.length
      ? '<div class="daftar-ringkas">' + semuaLamaran.slice(0, 5).map(function (x) {
          return barisRingkas('#/lamaran', 'briefcase', '', x.posisi,
            x.perusahaan + ' · ' + x.kode_lowongan + ' · dilamar ' + U.formatTanggal(x.created_at, false),
            U.badgeStatus(x.status));
        }).join('') + '</div>'
      : '<p class="muted teks-kecil" style="margin:0">Anda belum mengirim lamaran.</p>';

    konten.innerHTML =
      V.sambutan('Halo, ' + nama + '!', 'Temukan lowongan yang sesuai dengan keahlian Anda, kirim lamaran dengan CV terbaik, lalu pantau statusnya di sini.',
        '<a class="btn btn-terang" href="#/lowongan">' + U.ikon('search', 17) + ' Cari Lowongan</a>' +
        '<a class="btn btn-garis-terang" href="#/lamaran">' + U.ikon('file', 17) + ' Lamaran Saya</a>') +
      '<div class="grid-stat">' +
        V.kartuStat('briefcase', 'biru', 'Lowongan Tersedia', low.meta.total, 'lowongan aktif di HireHub') +
        V.kartuStat('file', 'teal', 'Lamaran Terkirim', totalLamaran, jmlDiproses + ' sedang diproses') +
        V.kartuStat('clock', 'kuning', 'Menunggu', jmlMenunggu, 'menunggu keputusan perekrut') +
        V.kartuStat('check', 'hijau', 'Diterima', jmlDiterima, jmlDitolak + ' lamaran ditolak') +
      '</div>' +
      '<div class="grid-dua">' +
        panelDaftar('Lowongan Terbaru', '#/lowongan', 'Lihat semua lowongan', daftarLow) +
        panelDaftar('Lamaran Terbaru', '#/lamaran', 'Lihat semua lamaran', daftarLam) +
      '</div>';
  }

  // ------------------------------------------------------------------
  // LOWONGAN: daftar + filter + paginasi
  // ------------------------------------------------------------------
  function judulHalamanLowongan() {
    const peran = state.user.role;
    return peran === 'perekrut' ? 'Lowongan Saya' : (peran === 'pelamar' ? 'Cari Lowongan' : 'Kelola Lowongan');
  }

  function buildQueryLowongan() {
    const f = state.filterLowongan;
    const bagian = String(f.urut || 'created_at|desc').split('|');
    const q = { page: f.page || 1, per_page: 9, sort: bagian[0] || 'created_at', order: bagian[1] || 'desc' };
    if (f.q) { q.q = f.q; }
    if (f.provinsi_id) { q.provinsi_id = f.provinsi_id; }
    if (f.tipe) { q.tipe = f.tipe; }
    if (state.user && state.user.role === 'perekrut' && String(f.milik_saya) !== '0') { q.milik_saya = '1'; }
    return api.query(q);
  }

  function bindFilterLowongan() {
    const form = document.getElementById('form-filter-lowongan');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const f = state.filterLowongan;
        f.q = form.querySelector('#f-q').value.trim();
        f.provinsi_id = form.querySelector('#f-provinsi').value;
        f.tipe = form.querySelector('#f-tipe').value;
        f.urut = form.querySelector('#f-urut').value;
        const milik = form.querySelector('#f-milik');
        if (milik) { f.milik_saya = milik.value; }
        f.page = 1;
        renderHalaman();
        window.scrollTo({ top: 0 });
      });
    }
    document.querySelectorAll('#konten [data-aksi="reset-filter"]').forEach(function (b) {
      b.addEventListener('click', function () {
        const milik = state.filterLowongan.milik_saya;
        state.filterLowongan = { q: '', provinsi_id: '', tipe: '', urut: 'created_at|desc', milik_saya: milik, page: 1 };
        renderHalaman();
      });
    });
    document.querySelectorAll('#konten .paginasi [data-aksi="halaman"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        state.filterLowongan.page = Number(b.getAttribute('data-page')) || 1;
        renderHalaman();
        window.scrollTo({ top: 0 });
      });
    });
  }

  async function halamanLowongan() {
    if (!state.user) { return; }
    const peran = state.user.role;
    setNav('lowongan', judulHalamanLowongan());
    const konten = document.getElementById('konten');
    konten.innerHTML = '<div id="lowongan-kepala"></div><div id="lowongan-toolbar"></div><div id="lowongan-hasil">' + V.skeletonDaftar(3) + '</div>';
    const seq = ++state.renderSeq;
    const f = state.filterLowongan;

    const hasil = await Promise.allSettled([muatProvinsi(false), api.request('/lowongan' + buildQueryLowongan())]);
    if (!bolehLanjut(seq)) { return; }
    const res = hasil[1].status === 'fulfilled' ? hasil[1].value : null;
    const err = hasil[1].status === 'rejected' ? hasil[1].reason : null;
    const prov = state.provinsi || { daftar: [], memuat: false, peringatan: '', sumber: '' };

    const tombolTambah = (peran === 'admin' || peran === 'perekrut')
      ? '<button type="button" class="btn btn-primary" data-aksi="tambah-lowongan">' + U.ikon('plus', 17) + ' Tambah Lowongan</button>'
      : '';
    const sub = peran === 'admin'
      ? 'Kelola seluruh lowongan kerja, termasuk data lama UTS. Lowongan milik perekrut tertentu dapat diubah oleh pemiliknya atau admin.'
      : (peran === 'perekrut'
        ? 'Buat dan kelola lowongan milik Anda. Pilih cakupan "Semua lowongan" untuk melihat lowongan perekrut lain (hanya baca).'
        : 'Temukan lowongan yang sesuai. Gunakan filter kata kunci, provinsi, tipe pekerjaan, dan urutan.');

    document.getElementById('lowongan-kepala').innerHTML = V.kepala({ judul: judulHalamanLowongan(), sub: sub, aksi: tombolTambah });
    document.getElementById('lowongan-toolbar').innerHTML = V.toolbarLowongan({
      filter: f,
      provinsi: prov.daftar || [],
      memuatProvinsi: false,
      peringatanProvinsi: prov.peringatan || '',
      peran: peran
    });

    const isi = document.getElementById('lowongan-hasil');
    if (err) {
      isi.innerHTML = V.panelKesalahan(pesanError(err));
    } else if (!res.data.length && f.page > 1 && res.meta && res.meta.total > 0) {
      state.filterLowongan.page = res.meta.total_halaman || 1;
      return halamanLowongan();
    } else if (!res.data.length) {
      const adaFilter = Boolean(f.q || f.provinsi_id || f.tipe);
      const milikSayaAktif = peran === 'perekrut' && String(f.milik_saya) !== '0';
      if (milikSayaAktif && !adaFilter) {
        isi.innerHTML = V.kosong('briefcase', 'Anda belum memiliki lowongan',
          'Tambahkan lowongan pertama agar pelamar dapat melihat dan melamar posisi dari perusahaan Anda.',
          '<button type="button" class="btn btn-primary" data-aksi="tambah-lowongan">' + U.ikon('plus', 16) + ' Tambah Lowongan</button>');
      } else {
        isi.innerHTML = V.kosong('search', 'Lowongan tidak ditemukan',
          'Tidak ada lowongan yang cocok dengan filter yang dipilih. Coba ubah kata kunci atau reset filter.',
          '<button type="button" class="btn btn-outline" data-aksi="reset-filter">' + U.ikon('refresh', 16) + ' Reset Filter</button>');
      }
    } else {
      isi.innerHTML = '<div class="grid-lowongan">' + res.data.map(function (item) {
        const bisaKelola = peran === 'admin' || (peran === 'perekrut' && Number(item.user_id) === Number(state.user.id));
        return V.kartuLowongan(item, { bisaKelola: bisaKelola, peran: peran, tampilkanPemilik: peran === 'admin' });
      }).join('') + '</div>' + V.paginasi(res.meta, 'lowongan');
    }
    bindFilterLowongan();
  }

  // ------------------------------------------------------------------
  // LOWONGAN: detail + peta + reverse geocode + tombol lamar
  // ------------------------------------------------------------------
  async function muatAlamatReverse(el, lat, lon) {
    try {
      const res = await api.request('/wilayah/reverse?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon));
      if (!document.body.contains(el)) { return; }
      const data = res.data;
      if (data && data.nama) {
        el.innerHTML = U.ikon('check', 15) + ' Alamat terdeteksi: ' + U.esc(data.nama) + ' ' + V.badgeSumber(res.sumber) +
          (res.peringatan ? '<div class="mt-10">' + V.catatanApi(res.peringatan, 'peringatan') + '</div>' : '');
      } else {
        el.innerHTML = U.ikon('alert', 15) + ' ' + U.esc(res.peringatan || 'Alamat dari koordinat tidak tersedia. Gunakan koordinat di atas.');
      }
    } catch (e) {
      if (!document.body.contains(el)) { return; }
      el.innerHTML = U.ikon('alert', 15) + ' Alamat dari koordinat tidak dapat dimuat saat ini. Koordinat tetap ditampilkan di atas.';
    }
  }

  async function halamanDetailLowongan(id) {
    if (!state.user) { return; }
    setNav('lowongan', 'Detail Lowongan');
    const konten = document.getElementById('konten');
    konten.innerHTML = V.skeletonDaftar(2);
    const seq = ++state.renderSeq;
    let res;
    try {
      res = await api.request('/lowongan/' + encodeURIComponent(id));
    } catch (err) {
      if (!bolehLanjut(seq)) { return; }
      if (err && err.status === 404) {
        konten.innerHTML = V.kosong('briefcase', 'Lowongan tidak ditemukan',
          'Lowongan mungkin sudah dihapus atau alamatnya tidak benar.',
          '<a class="btn btn-primary" href="#/lowongan">' + U.ikon('left', 16) + ' Kembali ke Daftar Lowongan</a>');
      } else {
        konten.innerHTML = V.panelKesalahan(pesanError(err));
      }
      return;
    }
    if (!bolehLanjut(seq)) { return; }
    const data = res.data;
    const peran = state.user.role;
    const bisaKelola = peran === 'admin' || (peran === 'perekrut' && Number(data.user_id) === Number(state.user.id));

    konten.innerHTML = V.detailLowongan(data, { peran: peran, bisaKelola: bisaKelola, tampilkanPemilik: peran === 'admin' });

    const btnLamar = konten.querySelector('[data-aksi="lamar"]');
    if (btnLamar) {
      btnLamar.addEventListener('click', function () { bukaModalLamar(data); });
    }
    const elReverse = konten.querySelector('[data-reverse-geo]');
    if (elReverse && data.latitude !== null && data.latitude !== undefined && data.longitude !== null && data.longitude !== undefined) {
      muatAlamatReverse(elReverse, data.latitude, data.longitude);
    }
  }

  function bukaModalLamar(lowongan) {
    if (document.querySelector('#modal-root .modal-backdrop')) { return; }
    const m = U.modal({ judul: 'Kirim Lamaran', lebar: '520px', isi: V.modalLamar(lowongan) });
    const form = m.body.querySelector('#form-lamar');
    if (!form) { return; }
    m.body.querySelectorAll('[data-aksi="batal-lamar"]').forEach(function (b) { b.addEventListener('click', m.tutup); });

    let sedang = false;
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (sedang) { return; }
      bersihkanErrorForm(form);
      const inpFile = form.querySelector('#lamar-cv');
      const file = inpFile.files && inpFile.files[0];
      if (!file) { U.errorField(inpFile, 'File CV wajib dipilih'); return; }
      const ext = String(file.name.split('.').pop() || '').toLowerCase();
      if (['pdf', 'doc', 'docx'].indexOf(ext) < 0) { U.errorField(inpFile, 'Format CV harus PDF, DOC, atau DOCX'); return; }
      if (file.size === 0) { U.errorField(inpFile, 'File CV kosong (0 byte). Pilih file lain.'); return; }
      if (file.size > 2 * 1024 * 1024) { U.errorField(inpFile, 'Ukuran file CV terlalu besar (maksimal 2 MB)'); return; }

      const fd = new FormData();
      fd.append('lowongan_id', String(lowongan.id));
      fd.append('cv', file);
      const btn = form.querySelector('#lamar-submit');
      U.tombolSibuk(btn, true, 'Mengirim lamaran...');
      sedang = true;
      try {
        const res = await api.request('/lamaran', { method: 'POST', formData: fd });
        if (document.body.contains(m.bungkus)) { m.tutup(); }
        U.toast((res && res.pesan) || 'Lamaran berhasil dikirim.', 'sukses');
        renderHalaman();
      } catch (err) {
        if (!document.body.contains(form)) { return; }
        U.tombolSibuk(btn, false);
        sedang = false;
        if (err && err.status === 401) { return; }
        const pesan = (err && err.pesan) || 'Gagal mengirim lamaran.';
        U.tampilkanErrorForm(kotakErrorForm(form), pesan);
        U.errorField(inpFile, pesan);
      }
    });
  }


  // ------------------------------------------------------------------
  // LOWONGAN: form tambah / edit (modal) + wilayah + geocode + peta
  // ------------------------------------------------------------------
  function sarankanKode() {
    return 'LOKER-' + Date.now().toString(36).toUpperCase().slice(-5);
  }

  function tampilkanErrorServerLowongan(form, err) {
    const pesan = (err && err.pesan) || 'Gagal menyimpan data lowongan.';
    U.tampilkanErrorForm(kotakErrorForm(form), pesan);
    const kecil = pesan.toLowerCase();
    const peta = [
      ['#fl-kode', ['kode_lowongan', 'kode lowongan']],
      ['#fl-tipe', ['tipe']],
      ['#fl-posisi', ['field posisi', 'posisi ']],
      ['#fl-perusahaan', ['perusahaan']],
      ['#fl-lokasi', ['field lokasi']],
      ['#fl-alamat', ['alamat']],
      ['#fl-deskripsi', ['deskripsi']],
      ['#fl-persyaratan', ['persyaratan']],
      ['#fl-lat', ['latitude']],
      ['#fl-lon', ['longitude']],
      ['#fl-provinsi', ['provinsi']],
      ['#fl-kabupaten', ['kota']]
    ];
    for (let i = 0; i < peta.length; i++) {
      const cocok = peta[i][1].some(function (k) { return kecil.indexOf(k) >= 0; });
      if (cocok) {
        const input = form.querySelector(peta[i][0]);
        if (input) { input.classList.add('is-invalid'); break; }
      }
    }
  }

  async function bukaFormLowongan(mode, id) {
    if (!state.user || (state.user.role !== 'admin' && state.user.role !== 'perekrut')) {
      U.toast('Akses ditolak: hanya admin atau perekrut yang dapat mengelola lowongan.', 'gagal');
      return;
    }
    if (document.querySelector('#modal-root .modal-backdrop')) { return; }

    const m = U.modal({
      judul: mode === 'edit' ? 'Edit Lowongan' : 'Tambah Lowongan Baru',
      lebar: '900px',
      isi: '<div class="geo-kosong" style="padding:28px 0;text-align:center">Memuat formulir...</div>'
    });

    let data = null;
    let prov = null;
    let kab = null;
    try {
      if (mode === 'edit') {
        const res = await api.request('/lowongan/' + encodeURIComponent(id));
        data = res.data;
      }
      prov = await muatProvinsi(false);
      if (data && data.provinsi_id) { kab = await ambilKabupatenAman(data.provinsi_id, true); }
    } catch (err) {
      if (!document.body.contains(m.bungkus)) { return; }
      if (err && err.status === 401) { m.tutup(); return; }
      m.body.innerHTML =
        '<div class="form-error tampil" role="alert">' + U.esc(pesanError(err, 'Gagal memuat data formulir.')) + '</div>' +
        '<div class="form-actions"><button type="button" class="btn btn-outline" data-tutup-body>Tutup</button></div>';
      const tb = m.body.querySelector('[data-tutup-body]');
      if (tb) { tb.addEventListener('click', m.tutup); }
      return;
    }
    if (!document.body.contains(m.bungkus)) { return; }

    if (!data) {
      data = { kode_lowongan: sarankanKode(), tipe: 'Full-time', lokasi: '' };
    }

    m.body.innerHTML = V.formLowongan({
      data: data,
      mode: mode,
      provinsi: {
        daftar: (prov && prov.daftar) || [],
        memuat: false,
        peringatan: (prov && prov.peringatan) || '',
        sumber: (prov && prov.sumber) || ''
      },
      kabupaten: {
        daftar: (kab && kab.daftar) || [],
        memuat: false,
        peringatan: (kab && kab.peringatan) || ''
      }
    });
    bindFormLowongan(m, data, mode);
  }

  function bindFormLowongan(m, dataAwal, mode) {
    const form = m.body.querySelector('#form-lowongan');
    if (!form) { return; }

    const selProv = form.querySelector('#fl-provinsi');
    const selKab = form.querySelector('#fl-kabupaten');
    const inpLokasi = form.querySelector('#fl-lokasi');
    const infoKab = form.querySelector('#fl-info-kabupaten');
    const inpLat = form.querySelector('#fl-lat');
    const inpLon = form.querySelector('#fl-lon');
    const kotakPeta = form.querySelector('#fl-peta-pratinjau');
    const inpCari = form.querySelector('#fl-geo-cari');
    const btnCari = form.querySelector('#fl-geo-tombol');
    const kotakHasil = form.querySelector('#fl-geo-hasil');
    const infoGeo = form.querySelector('#fl-info-geo');

    let lokasiOtomatis = !dataAwal.lokasi || dataAwal.lokasi === (dataAwal.kota_nama || '');
    let geoSeq = 0;

    m.body.querySelectorAll('[data-aksi="batal-form-lowongan"]').forEach(function (b) {
      b.addEventListener('click', m.tutup);
    });

    function bersihkanTanda(input) {
      if (!input) { return; }
      input.classList.remove('is-invalid');
      const field = input.closest('.field');
      const msg = field ? field.querySelector('.field-msg') : null;
      if (msg) { msg.textContent = ''; }
    }

    function isiPilihanKab(kab, kotaId, kotaNama) {
      const daftar = (kab && kab.daftar) || [];
      let html = '<option value="">-- Pilih kabupaten/kota (opsional) --</option>';
      html += V.opsiWilayah(daftar, kotaId || '');
      if (kotaId && kotaNama && !daftar.some(function (w) { return String(w.id) === String(kotaId); })) {
        html += '<option value="' + U.esc(kotaId) + '" selected>' + U.esc(kotaNama) + '</option>';
      }
      if (!daftar.length) {
        html += '<option value="" disabled>Data kabupaten/kota tidak tersedia — isi label lokasi manual</option>';
      }
      selKab.innerHTML = html;
      infoKab.textContent = (kab && kab.peringatan) ? kab.peringatan : '';
    }

    // ---- Provinsi berubah -> muat kabupaten/kota lewat proxy /wilayah/kabupaten/{id} ----
    selProv.addEventListener('change', async function () {
      const provId = selProv.value;
      bersihkanTanda(selProv);
      if (!provId) {
        selKab.innerHTML = '<option value="">-- Pilih provinsi terlebih dahulu --</option>';
        infoKab.textContent = '';
        return;
      }
      selKab.disabled = true;
      selKab.innerHTML = '<option value="">Memuat kabupaten/kota...</option>';
      infoKab.textContent = 'Memuat data kabupaten/kota...';
      const kab = await ambilKabupatenAman(provId, false);
      if (!document.body.contains(form) || selProv.value !== provId) { return; }
      selKab.disabled = false;
      isiPilihanKab(kab, '', '');
    });

    // ---- Kabupaten/kota berubah -> isi otomatis label lokasi bila belum diubah manual ----
    selKab.addEventListener('change', function () {
      const nama = selKab.value ? selKab.options[selKab.selectedIndex].textContent.trim() : '';
      if (nama && (lokasiOtomatis || inpLokasi.value.trim() === '')) {
        inpLokasi.value = nama.slice(0, 50);
        bersihkanTanda(inpLokasi);
      }
    });

    inpLokasi.addEventListener('input', function () {
      lokasiOtomatis = inpLokasi.value.trim() === '';
    });

    // ---- Pratinjau peta dari koordinat ----
    function perbaruiPeta() {
      const la = parseDesimal(inpLat.value);
      const lo = parseDesimal(inpLon.value);
      const valid = la !== null && lo !== null && la >= -90 && la <= 90 && lo >= -180 && lo <= 180;
      kotakPeta.innerHTML = valid ? U.petaMini(la, lo, 'lowongan') : '';
    }
    inpLat.addEventListener('input', function () { bersihkanTanda(inpLat); perbaruiPeta(); });
    inpLon.addEventListener('input', function () { bersihkanTanda(inpLon); perbaruiPeta(); });
    perbaruiPeta();

    // ---- Pencarian lokasi (proxy backend /wilayah/cari -> Nominatim) ----
    async function jalankanCariGeo() {
      const q = inpCari.value.trim();
      if (q.length < 2) {
        tandaiField(inpCari, 'Kata kunci lokasi minimal 2 karakter');
        inpCari.focus();
        return;
      }
      bersihkanTanda(inpCari);
      const seq = ++geoSeq;
      kotakHasil.hidden = false;
      kotakHasil.innerHTML = '<div class="geo-kosong">Mencari lokasi "' + U.esc(q) + '"... (maksimal 5 detik)</div>';
      U.tombolSibuk(btnCari, true, 'Mencari...');
      try {
        const res = await api.request('/wilayah/cari?q=' + encodeURIComponent(q) + '&limit=5');
        if (seq !== geoSeq || !document.body.contains(form)) { return; }
        const daftar = Array.isArray(res.data) ? res.data : [];
        const catatan = res.peringatan ? String(res.peringatan) + ' ' : '';
        if (!daftar.length) {
          kotakHasil.innerHTML = '<div class="geo-kosong">' + U.esc(catatan || 'Lokasi tidak ditemukan. Coba kata kunci lain atau isi koordinat secara manual.') + '</div>';
          infoGeo.textContent = catatan ? catatan.trim() : 'Tidak ada hasil. Isi koordinat secara manual bila perlu.';
          return;
        }
        kotakHasil.innerHTML = daftar.map(function (g, i) {
          return '<button type="button" class="geo-item" data-geo-idx="' + i + '">' +
            '<span class="geo-nama">' + U.esc(g.nama || '') + '<br><span class="muted">' + Number(g.lat).toFixed(5) + ', ' + Number(g.lon).toFixed(5) + '</span></span>' +
            '<span class="geo-pilih">Pilih</span></button>';
        }).join('');
        infoGeo.textContent = (catatan ? catatan : '') + 'Klik salah satu hasil untuk mengisi koordinat (sumber: ' + (res.sumber || 'jaringan') + ').';
        kotakHasil.querySelectorAll('.geo-item').forEach(function (b) {
          b.addEventListener('click', function () {
            const g = daftar[Number(b.getAttribute('data-geo-idx'))];
            if (!g) { return; }
            inpLat.value = Number(g.lat).toFixed(6);
            inpLon.value = Number(g.lon).toFixed(6);
            bersihkanTanda(inpLat);
            bersihkanTanda(inpLon);
            perbaruiPeta();
            kotakHasil.hidden = true;
            infoGeo.textContent = 'Koordinat dipilih dari: ' + String(g.nama || '').slice(0, 140);
          });
        });
      } catch (err) {
        if (seq !== geoSeq || !document.body.contains(form)) { return; }
        kotakHasil.innerHTML = '<div class="geo-kosong">' + U.esc((err && err.pesan) || 'Pencarian lokasi gagal. Isi koordinat secara manual.') + '</div>';
      } finally {
        if (seq === geoSeq && document.body.contains(form)) { U.tombolSibuk(btnCari, false); }
      }
    }
    btnCari.addEventListener('click', jalankanCariGeo);
    inpCari.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); jalankanCariGeo(); }
    });

    // ---- Kumpulkan + validasi data form ----
    function kumpulkan() {
      bersihkanErrorForm(form);
      let pertama = null;
      function gagal(input, pesan) {
        if (!input) { return; }
        tandaiField(input, pesan);
        if (!pertama) { pertama = input; }
      }

      const kode = form.querySelector('#fl-kode').value.trim();
      const tipe = form.querySelector('#fl-tipe').value;
      const posisi = form.querySelector('#fl-posisi').value.trim();
      const perusahaan = form.querySelector('#fl-perusahaan').value.trim();
      const lokasi = inpLokasi.value.trim();
      const alamat = form.querySelector('#fl-alamat').value.trim();
      const deskripsi = form.querySelector('#fl-deskripsi').value.trim();
      const persyaratan = form.querySelector('#fl-persyaratan').value.trim();
      const latTeks = inpLat.value.trim();
      const lonTeks = inpLon.value.trim();

      if (!kode) { gagal(form.querySelector('#fl-kode'), 'Kode lowongan wajib diisi'); }
      else if (kode.length > 20) { gagal(form.querySelector('#fl-kode'), 'Kode lowongan maksimal 20 karakter'); }
      else if (!/^[A-Za-z0-9_-]+$/.test(kode)) { gagal(form.querySelector('#fl-kode'), 'Hanya boleh huruf, angka, tanda hubung (-), dan garis bawah (_)'); }

      if (!tipe) { gagal(form.querySelector('#fl-tipe'), 'Tipe pekerjaan wajib dipilih'); }

      if (!posisi) { gagal(form.querySelector('#fl-posisi'), 'Posisi wajib diisi'); }
      else if (posisi.length > 100) { gagal(form.querySelector('#fl-posisi'), 'Posisi maksimal 100 karakter'); }

      if (!perusahaan) { gagal(form.querySelector('#fl-perusahaan'), 'Nama perusahaan wajib diisi'); }
      else if (perusahaan.length > 100) { gagal(form.querySelector('#fl-perusahaan'), 'Nama perusahaan maksimal 100 karakter'); }

      if (!lokasi) { gagal(inpLokasi, 'Label lokasi wajib diisi'); }
      else if (lokasi.length > 50) { gagal(inpLokasi, 'Label lokasi maksimal 50 karakter'); }

      let latitude = null;
      let longitude = null;
      if (latTeks !== '' || lonTeks !== '') {
        if (latTeks === '') { gagal(inpLat, 'Latitude wajib diisi bila longitude diisi'); }
        else {
          latitude = parseDesimal(latTeks);
          if (latitude === null) { gagal(inpLat, 'Latitude harus berupa angka'); }
          else if (latitude < -90 || latitude > 90) { gagal(inpLat, 'Latitude harus di antara -90 dan 90'); }
        }
        if (lonTeks === '') { gagal(inpLon, 'Longitude wajib diisi bila latitude diisi'); }
        else {
          longitude = parseDesimal(lonTeks);
          if (longitude === null) { gagal(inpLon, 'Longitude harus berupa angka'); }
          else if (longitude < -180 || longitude > 180) { gagal(inpLon, 'Longitude harus di antara -180 dan 180'); }
        }
      }

      if (pertama) { pertama.focus(); return null; }

      const provOpt = (selProv.value && selProv.selectedIndex >= 0) ? selProv.options[selProv.selectedIndex] : null;
      const kabOpt = (selKab.value && selKab.selectedIndex >= 0) ? selKab.options[selKab.selectedIndex] : null;

      return {
        kode_lowongan: kode,
        posisi: posisi,
        perusahaan: perusahaan,
        lokasi: lokasi,
        tipe: tipe,
        deskripsi: deskripsi || null,
        persyaratan: persyaratan || null,
        alamat: alamat || null,
        provinsi_id: selProv.value || null,
        provinsi_nama: provOpt ? provOpt.textContent.trim() : null,
        kota_id: selKab.value || null,
        kota_nama: kabOpt ? kabOpt.textContent.trim() : null,
        latitude: latitude,
        longitude: longitude
      };
    }

    // ---- Simpan (POST untuk tambah, PUT untuk edit) ----
    let sedang = false;
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (sedang) { return; }
      const payload = kumpulkan();
      if (!payload) { return; }
      const btn = form.querySelector('#fl-submit');
      U.tombolSibuk(btn, true, 'Menyimpan...');
      sedang = true;
      try {
        const res = mode === 'edit'
          ? await api.request('/lowongan/' + encodeURIComponent(dataAwal.id), { method: 'PUT', body: payload })
          : await api.request('/lowongan', { method: 'POST', body: payload });
        if (document.body.contains(m.bungkus)) { m.tutup(); }
        U.toast((res && res.pesan) || 'Data lowongan tersimpan.', 'sukses');
        renderHalaman();
      } catch (err) {
        if (!document.body.contains(form)) { return; }
        U.tombolSibuk(btn, false);
        sedang = false;
        if (err && err.status === 401) { return; }
        if (err && err.status === 0) {
          U.tampilkanErrorForm(kotakErrorForm(form), err.pesan || 'Tidak dapat terhubung ke server.');
          return;
        }
        tampilkanErrorServerLowongan(form, err);
      }
    });
  }

  async function hapusLowongan(id, judul) {
    const ya = await U.konfirmasi({
      judul: 'Hapus lowongan?',
      pesan: 'Lowongan "' + (judul || '') + '" akan dihapus permanen. Lamaran pada lowongan ini beserta file CV-nya ikut terhapus. Tindakan ini tidak dapat dibatalkan.',
      tombol: 'Ya, hapus',
      tipe: 'bahaya'
    });
    if (!ya) { return; }
    try {
      const res = await api.request('/lowongan/' + encodeURIComponent(id), { method: 'DELETE' });
      U.toast((res && res.pesan) || 'Lowongan dihapus.', 'sukses');
      const seg = segmenHash();
      if (seg[0] === 'lowongan' && seg[1]) {
        if (window.location.hash === '#/lowongan') { renderHalaman(); } else { window.location.hash = '#/lowongan'; }
      } else {
        renderHalaman();
      }
    } catch (err) {
      if (err && err.status === 401) { return; }
      U.toast((err && err.pesan) || 'Gagal menghapus lowongan.', 'gagal');
    }
  }

  // ------------------------------------------------------------------
  // LAMARAN (role-aware): kartu, ubah status, unduh CV, tarik, hapus
  // ------------------------------------------------------------------
  function bindKartuLamaran(daftar) {
    const peta = {};
    (daftar || []).forEach(function (d) { peta[String(d.id)] = d; });

    document.querySelectorAll('#konten [data-aksi="unduh-cv"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.getAttribute('data-id');
        const nama = btn.getAttribute('data-nama') || ('CV_lamaran_' + id);
        U.tombolSibuk(btn, true, 'Mengunduh...');
        try {
          await api.unduh('/lamaran/' + encodeURIComponent(id) + '/cv', nama);
          U.toast('File CV berhasil diunduh.', 'sukses');
        } catch (err) {
          U.toast((err && err.pesan) || 'Gagal mengunduh CV.', 'gagal');
        } finally {
          if (document.body.contains(btn)) { U.tombolSibuk(btn, false); }
        }
      });
    });

    document.querySelectorAll('#konten [data-aksi="tarik-lamaran"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.getAttribute('data-id');
        const ya = await U.konfirmasi({
          judul: 'Tarik lamaran?',
          pesan: 'Lamaran untuk posisi "' + (btn.getAttribute('data-judul') || '') + '" akan dihapus beserta file CV yang diunggah. Lamaran hanya dapat ditarik selama berstatus Menunggu.',
          tombol: 'Ya, tarik lamaran',
          tipe: 'bahaya'
        });
        if (!ya) { return; }
        U.tombolSibuk(btn, true, 'Menarik...');
        try {
          const res = await api.request('/lamaran/' + encodeURIComponent(id), { method: 'DELETE' });
          U.toast((res && res.pesan) || 'Lamaran berhasil ditarik.', 'sukses');
          renderHalaman();
        } catch (err) {
          if (!document.body.contains(btn)) { return; }
          U.tombolSibuk(btn, false);
          if (!err || err.status !== 401) { U.toast((err && err.pesan) || 'Gagal menarik lamaran.', 'gagal'); }
        }
      });
    });

    document.querySelectorAll('#konten [data-aksi="ubah-status"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.getAttribute('data-id');
        const sel = document.querySelector('#konten [data-status-select="' + id + '"]');
        if (!sel) { return; }
        const item = peta[String(id)] || {};
        const statusBaru = sel.value;
        if (statusBaru === item.status) {
          U.toast('Status lamaran tidak berubah.', 'info');
          return;
        }
        U.tombolSibuk(btn, true, 'Menyimpan...');
        sel.disabled = true;
        try {
          const res = await api.request('/lamaran/' + encodeURIComponent(id), { method: 'PATCH', body: { status: statusBaru } });
          U.toast((res && res.pesan) || 'Status lamaran diperbarui.', 'sukses');
          renderHalaman();
        } catch (err) {
          if (!document.body.contains(btn)) { return; }
          U.tombolSibuk(btn, false);
          if (document.body.contains(sel)) { sel.disabled = false; sel.value = item.status || sel.value; }
          if (!err || err.status !== 401) { U.toast((err && err.pesan) || 'Gagal memperbarui status lamaran.', 'gagal'); }
        }
      });
    });

    document.querySelectorAll('#konten [data-aksi="hapus-lamaran"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.getAttribute('data-id');
        const ya = await U.konfirmasi({
          judul: 'Hapus lamaran?',
          pesan: 'Lamaran dari ' + (btn.getAttribute('data-judul') || 'pelamar') + ' akan dihapus permanen beserta file CV-nya. Tindakan ini tidak dapat dibatalkan.',
          tombol: 'Ya, hapus',
          tipe: 'bahaya'
        });
        if (!ya) { return; }
        U.tombolSibuk(btn, true, 'Menghapus...');
        try {
          const res = await api.request('/lamaran/' + encodeURIComponent(id), { method: 'DELETE' });
          U.toast((res && res.pesan) || 'Lamaran dihapus.', 'sukses');
          renderHalaman();
        } catch (err) {
          if (!document.body.contains(btn)) { return; }
          U.tombolSibuk(btn, false);
          if (!err || err.status !== 401) { U.toast((err && err.pesan) || 'Gagal menghapus lamaran.', 'gagal'); }
        }
      });
    });
  }

  async function halamanLamaran() {
    if (!state.user) { return; }
    const peran = state.user.role;
    const judulNav = peran === 'pelamar' ? 'Lamaran Saya' : (peran === 'perekrut' ? 'Lamaran Masuk' : 'Semua Lamaran');
    setNav('lamaran', judulNav);
    const f = state.filterLamaran;
    const konten = document.getElementById('konten');
    const sub = peran === 'pelamar'
      ? 'Pantau status lamaran yang telah Anda kirim. Lamaran berstatus Menunggu masih dapat ditarik.'
      : (peran === 'perekrut'
        ? 'Lamaran yang masuk ke lowongan milik Anda. Perbarui status untuk memberi kepastian kepada pelamar.'
        : 'Seluruh lamaran dari semua lowongan. Admin dapat mengubah status dan menghapus lamaran.');

    konten.innerHTML = V.kepala({ judul: judulNav, sub: sub }) +
      '<div id="lamaran-toolbar"></div><div id="lamaran-hasil">' + V.skeletonDaftar(3) + '</div>';
    const seq = ++state.renderSeq;

    let res;
    try {
      res = await api.request('/lamaran' + api.query({ status: f.status, page: f.page, per_page: 8 }));
    } catch (err) {
      if (!bolehLanjut(seq)) { return; }
      const isi0 = document.getElementById('lamaran-hasil');
      if (isi0) { isi0.innerHTML = V.panelKesalahan(pesanError(err)); }
      return;
    }
    if (!bolehLanjut(seq)) { return; }
    if (!res.data.length && f.page > 1 && res.meta && res.meta.total > 0) {
      state.filterLamaran.page = res.meta.total_halaman || 1;
      return halamanLamaran();
    }

    const tb = document.getElementById('lamaran-toolbar');
    const totalTeks = 'Total ' + (res.meta ? res.meta.total : res.data.length) + ' lamaran' + (f.status ? ' berstatus ' + f.status : '');
    tb.innerHTML =
      '<form class="toolbar" id="form-filter-lamaran" novalidate>' +
        '<div class="field sempit"><label for="l-status">Filter Status</label>' +
          '<select class="select" id="l-status" name="status"><option value="">Semua status</option>' + V.opsi(V.STATUS_LAMARAN, f.status) + '</select>' +
        '</div>' +
        '<div class="toolbar-aksi"><span class="teks-kecil muted" style="padding:8px 4px">' + U.esc(totalTeks) + '</span></div>' +
      '</form>';
    const selStatus = document.getElementById('l-status');
    selStatus.addEventListener('change', function () {
      state.filterLamaran.status = selStatus.value;
      state.filterLamaran.page = 1;
      renderHalaman();
    });
    document.querySelectorAll('#konten .paginasi [data-aksi="halaman"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        state.filterLamaran.page = Number(b.getAttribute('data-page')) || 1;
        renderHalaman();
        window.scrollTo({ top: 0 });
      });
    });

    const isi = document.getElementById('lamaran-hasil');
    if (!res.data.length) {
      const judulKosong = f.status
        ? 'Tidak ada lamaran berstatus ' + f.status
        : (peran === 'pelamar' ? 'Belum ada lamaran' : 'Belum ada lamaran masuk');
      const pesanKosong = f.status
        ? 'Coba pilih status lain untuk melihat lamaran Anda.'
        : (peran === 'pelamar'
          ? 'Anda belum mengirim lamaran. Cari lowongan yang cocok lalu kirim lamaran dengan CV terbaik Anda.'
          : (peran === 'perekrut'
            ? 'Lamaran dari pelamar akan muncul di sini setelah mereka melamar lowongan Anda.'
            : 'Lamaran dari pelamar akan muncul di sini.'));
      const aksiKosong = peran === 'pelamar' && !f.status
        ? '<a class="btn btn-primary" href="#/lowongan">' + U.ikon('search', 16) + ' Cari Lowongan</a>'
        : (f.status ? '<button type="button" class="btn btn-outline" data-aksi-kosong="reset-status">' + U.ikon('refresh', 16) + ' Tampilkan Semua</button>' : '');
      isi.innerHTML = V.kosong('file', judulKosong, pesanKosong, aksiKosong);
      const rb = isi.querySelector('[data-aksi-kosong="reset-status"]');
      if (rb) {
        rb.addEventListener('click', function () {
          state.filterLamaran.status = '';
          state.filterLamaran.page = 1;
          renderHalaman();
        });
      }
      return;
    }

    isi.innerHTML = '<div class="daftar-kartu">' + res.data.map(function (item) {
      return V.kartuLamaran(item, { peran: peran });
    }).join('') + '</div>' + V.paginasi(res.meta, 'lamaran');
    bindKartuLamaran(res.data);
  }


  // ------------------------------------------------------------------
  // PENGGUNA (khusus admin): daftar, cari/filter, ubah role
  // ------------------------------------------------------------------
  async function halamanPengguna() {
    if (!state.user) { return; }
    if (state.user.role !== 'admin') {
      U.toast('Akses ditolak: halaman ini khusus admin.', 'peringatan');
      window.location.hash = '#/dashboard';
      return;
    }
    setNav('pengguna', 'Kelola Pengguna');
    const f = state.filterPengguna;
    const konten = document.getElementById('konten');
    konten.innerHTML = V.kepala({
      judul: 'Kelola Pengguna',
      sub: 'Ubah role pengguna antara admin, perekrut, dan pelamar. Role akun Anda sendiri tidak dapat diubah agar tidak terkunci.'
    }) + '<div id="pengguna-stat">' + V.skeletonDaftar(1) + '</div><div id="pengguna-toolbar"></div><div id="pengguna-hasil">' + V.skeletonDaftar(2) + '</div>';
    const seq = ++state.renderSeq;

    let res;
    try {
      res = await api.request('/users' + api.query({ q: f.q, role: f.role, page: f.page, per_page: 10 }));
    } catch (err) {
      if (!bolehLanjut(seq)) { return; }
      const isi0 = document.getElementById('pengguna-hasil');
      if (isi0) { isi0.innerHTML = V.panelKesalahan(pesanError(err)); }
      return;
    }
    if (!bolehLanjut(seq)) { return; }
    if (!res.data.length && f.page > 1 && res.meta && res.meta.total > 0) {
      state.filterPengguna.page = res.meta.total_halaman || 1;
      return halamanPengguna();
    }

    const rk = res.ringkasan || { admin: 0, perekrut: 0, pelamar: 0 };
    const totalSemua = Number(rk.admin || 0) + Number(rk.perekrut || 0) + Number(rk.pelamar || 0);
    document.getElementById('pengguna-stat').innerHTML =
      '<div class="grid-stat">' +
        V.kartuStat('users', 'biru', 'Total Pengguna', totalSemua, 'seluruh akun terdaftar') +
        V.kartuStat('lock', 'ungu', 'Admin', rk.admin, 'pengelola sistem') +
        V.kartuStat('briefcase', 'teal', 'Perekrut', rk.perekrut, 'pengelola lowongan') +
        V.kartuStat('user', 'kuning', 'Pelamar', rk.pelamar, 'pencari kerja') +
      '</div>';

    document.getElementById('pengguna-toolbar').innerHTML =
      '<form class="toolbar" id="form-filter-pengguna" novalidate>' +
        '<div class="field cari"><label for="u-q">Cari Pengguna</label>' +
          '<input class="input" id="u-q" name="q" type="search" maxlength="100" placeholder="Nama, username, atau email..." value="' + U.esc(f.q || '') + '">' +
        '</div>' +
        '<div class="field sempit"><label for="u-role">Role</label>' +
          '<select class="select" id="u-role" name="role"><option value="">Semua role</option>' +
            ['admin', 'perekrut', 'pelamar'].map(function (r) {
              return '<option value="' + r + '"' + (f.role === r ? ' selected' : '') + '>' + r + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        '<div class="toolbar-aksi">' +
          '<button type="submit" class="btn btn-primary" id="pengguna-submit">' + U.ikon('search', 16) + ' Terapkan</button>' +
          '<button type="button" class="btn btn-outline" id="pengguna-reset">Reset</button>' +
        '</div>' +
      '</form>';

    const formFilter = document.getElementById('form-filter-pengguna');
    formFilter.addEventListener('submit', function (ev) {
      ev.preventDefault();
      state.filterPengguna.q = formFilter.querySelector('#u-q').value.trim();
      state.filterPengguna.role = formFilter.querySelector('#u-role').value;
      state.filterPengguna.page = 1;
      renderHalaman();
    });
    document.getElementById('pengguna-reset').addEventListener('click', function () {
      state.filterPengguna = { q: '', role: '', page: 1 };
      renderHalaman();
    });

    const isi = document.getElementById('pengguna-hasil');
    if (!res.data.length) {
      isi.innerHTML = V.kosong('users', 'Pengguna tidak ditemukan',
        'Tidak ada pengguna yang cocok dengan kata kunci atau filter role yang dipilih.',
        '<button type="button" class="btn btn-outline" id="pengguna-reset-kosong">' + U.ikon('refresh', 16) + ' Reset Filter</button>');
      const rb = document.getElementById('pengguna-reset-kosong');
      if (rb) {
        rb.addEventListener('click', function () {
          state.filterPengguna = { q: '', role: '', page: 1 };
          renderHalaman();
        });
      }
      return;
    }

    isi.innerHTML = V.tabelPengguna(res.data, state.user.id) + V.paginasi(res.meta, 'pengguna');

    document.querySelectorAll('#konten .paginasi [data-aksi="halaman"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        state.filterPengguna.page = Number(b.getAttribute('data-page')) || 1;
        renderHalaman();
        window.scrollTo({ top: 0 });
      });
    });

    document.querySelectorAll('#konten [data-aksi="ubah-role"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const id = btn.getAttribute('data-id');
        const username = btn.getAttribute('data-username');
        const roleLama = btn.getAttribute('data-role-lama');
        const sel = document.querySelector('#konten [data-role-select="' + id + '"]');
        if (!sel) { return; }
        const roleBaru = sel.value;
        if (roleBaru === roleLama) {
          U.toast('Role pengguna tidak berubah.', 'info');
          return;
        }
        const ya = await U.konfirmasi({
          judul: 'Ubah role pengguna?',
          pesan: 'Ubah role @' + username + ' dari "' + roleLama + '" menjadi "' + roleBaru + '"? Pengguna perlu login ulang agar menu dan hak aksesnya mengikuti role baru.',
          tombol: 'Ya, ubah role',
          tipe: 'utama'
        });
        if (!ya) { sel.value = roleLama; return; }
        U.tombolSibuk(btn, true, 'Menyimpan...');
        sel.disabled = true;
        try {
          const res = await api.request('/users/' + encodeURIComponent(id), { method: 'PATCH', body: { role: roleBaru } });
          U.toast((res && res.pesan) || 'Role pengguna diperbarui.', 'sukses');
          renderHalaman();
        } catch (err) {
          if (!document.body.contains(btn)) { return; }
          U.tombolSibuk(btn, false);
          if (document.body.contains(sel)) { sel.disabled = false; sel.value = roleLama; }
          if (!err || err.status !== 401) { U.toast((err && err.pesan) || 'Gagal mengubah role pengguna.', 'gagal'); }
        }
      });
    });
  }

  // ------------------------------------------------------------------
  // LOG SISTEM (khusus admin): tab Log API + Log API Eksternal
  // ------------------------------------------------------------------
  function formFilterLogApi(f) {
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
    return '<form class="toolbar" id="form-filter-log-api" novalidate>' +
      '<div class="field sempit"><label for="la-status">Status HTTP</label>' +
        '<input class="input" id="la-status" name="status" type="text" inputmode="numeric" maxlength="3" placeholder="mis. 200" value="' + U.esc(f.status || '') + '">' +
      '</div>' +
      '<div class="field sempit"><label for="la-method">Method</label>' +
        '<select class="select" id="la-method" name="method"><option value="">Semua</option>' + V.opsi(methods, f.method || '') + '</select>' +
      '</div>' +
      '<div class="field"><label for="la-username">Username</label>' +
        '<input class="input" id="la-username" name="username" type="text" maxlength="50" placeholder="Cari username..." value="' + U.esc(f.username || '') + '">' +
      '</div>' +
      '<div class="field"><label for="la-dari">Dari Tanggal</label>' +
        '<input class="input" id="la-dari" name="dari" type="date" value="' + U.esc(f.dari || '') + '">' +
      '</div>' +
      '<div class="field"><label for="la-sampai">Sampai Tanggal</label>' +
        '<input class="input" id="la-sampai" name="sampai" type="date" value="' + U.esc(f.sampai || '') + '">' +
      '</div>' +
      '<div class="toolbar-aksi">' +
        '<button type="submit" class="btn btn-primary" id="log-api-submit">' + U.ikon('search', 16) + ' Terapkan</button>' +
        '<button type="button" class="btn btn-outline" id="log-api-reset">Reset</button>' +
      '</div>' +
    '</form>';
  }

  function bindLogApi(f) {
    const form = document.getElementById('form-filter-log-api');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const status = form.querySelector('#la-status').value.trim();
        const dari = form.querySelector('#la-dari').value;
        const sampai = form.querySelector('#la-sampai').value;
        if (status && (!/^\d{3}$/.test(status) || Number(status) < 100 || Number(status) > 599)) {
          U.toast('Filter status harus berupa kode HTTP 3 digit (100-599).', 'gagal');
          form.querySelector('#la-status').focus();
          return;
        }
        if (dari && sampai && dari > sampai) {
          U.toast('Tanggal "sampai" tidak boleh lebih awal dari tanggal "dari".', 'gagal');
          form.querySelector('#la-sampai').focus();
          return;
        }
        f.status = status;
        f.method = form.querySelector('#la-method').value;
        f.username = form.querySelector('#la-username').value.trim();
        f.dari = dari;
        f.sampai = sampai;
        f.page = 1;
        halamanLog();
      });
      const reset = form.querySelector('#log-api-reset');
      reset.addEventListener('click', function () {
        Object.assign(f, { status: '', method: '', username: '', dari: '', sampai: '', page: 1 });
        halamanLog();
      });
    }
    document.querySelectorAll('#log-isi .paginasi [data-aksi="halaman"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        f.page = Number(b.getAttribute('data-page')) || 1;
        halamanLog();
        window.scrollTo({ top: 0 });
      });
    });
  }

  function formFilterLogEksternal(f) {
    return '<form class="toolbar" id="form-filter-log-eksternal" novalidate>' +
      '<div class="field sempit"><label for="le-layanan">Layanan</label>' +
        '<select class="select" id="le-layanan" name="layanan"><option value="">Semua layanan</option>' + V.opsi(['emsifa', 'nominatim'], f.layanan || '') + '</select>' +
      '</div>' +
      '<div class="field sempit"><label for="le-sukses">Hasil</label>' +
        '<select class="select" id="le-sukses" name="sukses"><option value="">Semua hasil</option>' +
          '<option value="1"' + (String(f.sukses) === '1' ? ' selected' : '') + '>Berhasil</option>' +
          '<option value="0"' + (String(f.sukses) === '0' ? ' selected' : '') + '>Gagal</option>' +
        '</select>' +
      '</div>' +
      '<div class="toolbar-aksi">' +
        '<button type="submit" class="btn btn-primary" id="log-eksternal-submit">' + U.ikon('search', 16) + ' Terapkan</button>' +
        '<button type="button" class="btn btn-outline" id="log-eksternal-reset">Reset</button>' +
      '</div>' +
    '</form>';
  }

  function bindLogEksternal(f) {
    const form = document.getElementById('form-filter-log-eksternal');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        f.layanan = form.querySelector('#le-layanan').value;
        f.sukses = form.querySelector('#le-sukses').value;
        f.page = 1;
        halamanLog();
      });
      const reset = form.querySelector('#log-eksternal-reset');
      reset.addEventListener('click', function () {
        Object.assign(f, { layanan: '', sukses: '', page: 1 });
        halamanLog();
      });
    }
    document.querySelectorAll('#log-isi .paginasi [data-aksi="halaman"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        f.page = Number(b.getAttribute('data-page')) || 1;
        halamanLog();
        window.scrollTo({ top: 0 });
      });
    });
  }

  async function halamanLog() {
    if (!state.user) { return; }
    if (state.user.role !== 'admin') {
      U.toast('Akses ditolak: halaman ini khusus admin.', 'peringatan');
      window.location.hash = '#/dashboard';
      return;
    }
    setNav('log', 'Log Sistem');
    const konten = document.getElementById('konten');
    const tab = state.log.tab === 'eksternal' ? 'eksternal' : 'api';

    konten.innerHTML = V.kepala({
      judul: 'Log Sistem',
      sub: 'Pantau lalu lintas API aplikasi dan setiap pemanggilan API eksternal (Emsifa & Nominatim). Halaman ini khusus admin.'
    }) +
      '<div class="tab" role="tablist">' +
        '<button type="button" role="tab" data-log-tab="api" class="' + (tab === 'api' ? 'aktif' : '') + '" aria-selected="' + (tab === 'api' ? 'true' : 'false') + '">' + U.ikon('activity', 16) + ' Log API Aplikasi</button>' +
        '<button type="button" role="tab" data-log-tab="eksternal" class="' + (tab === 'eksternal' ? 'aktif' : '') + '" aria-selected="' + (tab === 'eksternal' ? 'true' : 'false') + '">' + U.ikon('globe', 16) + ' Log API Eksternal</button>' +
      '</div>' +
      '<div id="log-isi">' + V.skeletonDaftar(2) + '</div>';

    konten.querySelectorAll('[data-log-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        const t = b.getAttribute('data-log-tab');
        if (state.log.tab === t) { return; }
        state.log.tab = t;
        halamanLog();
      });
    });

    const seq = ++state.renderSeq;

    if (tab === 'api') {
      const f = state.log.api;
      let res;
      try {
        res = await api.request('/logs' + api.query({ status: f.status, method: f.method, username: f.username, dari: f.dari, sampai: f.sampai, page: f.page, per_page: 15 }));
      } catch (err) {
        if (!bolehLanjut(seq)) { return; }
        const isi0 = document.getElementById('log-isi');
        if (isi0) { isi0.innerHTML = V.panelKesalahan(pesanError(err)); }
        return;
      }
      if (!bolehLanjut(seq)) { return; }
      if (!res.data.length && f.page > 1 && res.meta && res.meta.total > 0) {
        state.log.api.page = res.meta.total_halaman || 1;
        return halamanLog();
      }
      const isi = document.getElementById('log-isi');
      isi.innerHTML = formFilterLogApi(f) +
        (res.data.length
          ? V.tabelLogApi(res.data)
          : V.kosong('activity', 'Belum ada log API', 'Tidak ada catatan log yang cocok dengan filter yang dipilih.')) +
        V.paginasi(res.meta, 'catatan log');
      bindLogApi(f);
      return;
    }

    const f = state.log.eksternal;
    let res;
    try {
      res = await api.request('/logs/eksternal' + api.query({ layanan: f.layanan, sukses: f.sukses, page: f.page, per_page: 15 }));
    } catch (err) {
      if (!bolehLanjut(seq)) { return; }
      const isi0 = document.getElementById('log-isi');
      if (isi0) { isi0.innerHTML = V.panelKesalahan(pesanError(err)); }
      return;
    }
    if (!bolehLanjut(seq)) { return; }
    if (!res.data.length && f.page > 1 && res.meta && res.meta.total > 0) {
      state.log.eksternal.page = res.meta.total_halaman || 1;
      return halamanLog();
    }

    const rk = res.ringkasan || { total: 0, berhasil: 0, gagal: 0, emsifa: 0, nominatim: 0, rata_durasi_ms: 0 };
    const persenBerhasil = rk.total ? Math.round((rk.berhasil / rk.total) * 100) : 0;
    const isi = document.getElementById('log-isi');
    isi.innerHTML =
      '<div class="grid-stat">' +
        V.kartuStat('globe', 'biru', 'Total Panggilan Eksternal', rk.total, 'Emsifa ' + rk.emsifa + ' · Nominatim ' + rk.nominatim) +
        V.kartuStat('check', 'hijau', 'Berhasil', rk.berhasil, persenBerhasil + '% dari total panggilan') +
        V.kartuStat('alert', 'merah', 'Gagal', rk.gagal, rk.total ? (100 - persenBerhasil) + '% dari total panggilan' : 'belum ada kegagalan') +
        V.kartuStat('clock', 'kuning', 'Rata-rata Durasi', rk.rata_durasi_ms + ' ms', 'waktu respons layanan eksternal') +
      '</div>' +
      formFilterLogEksternal(f) +
      (res.data.length
        ? V.tabelLogEksternal(res.data)
        : V.kosong('activity', 'Belum ada log eksternal',
            (f.layanan || f.sukses !== '')
              ? 'Tidak ada catatan yang cocok dengan filter yang dipilih.'
              : 'Catatan muncul setiap kali backend memanggil Emsifa atau Nominatim. Pengambilan dari cache tidak dicatat.')) +
      V.paginasi(res.meta, 'catatan log');
    bindLogEksternal(f);
  }

  // ------------------------------------------------------------------
  // PROFIL
  // ------------------------------------------------------------------
  async function halamanProfil() {
    if (!state.user) { return; }
    setNav('profil', 'Profil Saya');
    const konten = document.getElementById('konten');
    konten.innerHTML = V.skeletonDaftar(2);
    const seq = ++state.renderSeq;
    let res;
    try {
      res = await api.request('/auth/me');
    } catch (err) {
      if (!bolehLanjut(seq)) { return; }
      konten.innerHTML = V.panelKesalahan(pesanError(err));
      return;
    }
    if (!bolehLanjut(seq)) { return; }
    sinkronUser({ data: res.data });
    setNav('profil', 'Profil Saya');
    konten.innerHTML = V.kepala({ judul: 'Profil Saya', sub: 'Informasi akun dan keamanan sesi Anda di HireHub.' }) +
      V.profil(state.user, res.data);
  }

  // ------------------------------------------------------------------
  // INISIALISASI
  // ------------------------------------------------------------------
  // Diekspos agar modul landing bisa memicu render ulang pada hash yang sama.
  JC.renderHalaman = renderHalaman;
  window.addEventListener('hashchange', function () { renderHalaman(); });
  boot();
})();
