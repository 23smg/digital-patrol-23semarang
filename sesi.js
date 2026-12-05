// Dipakai bersama oleh semua peran (satu halaman index.html):
// sesi login (email + password), pop up, dialog isian, dan menu akun di header.
const $ = (id) => document.getElementById(id);
const rupiah = (n) => 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
const KUNCI_SESI = 'sesiAdmin';
const Sesi = { token: '', user: null, opsi: {} };
const NAMA_PERAN = { it: 'Admin IT', staff: 'Staff' };

/** Memanggil Code.gs sebagai pengguna yang sedang masuk. Jika sesi habis, kembali ke layar masuk. */
async function api(body) {
  if (!Sesi.token) throw new Error('Sesi habis. Silakan masuk lagi.');
  try {
    return (await panggilApi({ ...body, token: Sesi.token })).data;
  } catch (err) {
    if (/^Sesi habis/.test(err.message)) {
      keluarLokal(); // pesan "Sesi habis" ditampilkan oleh pemanggil lewat pop up galat
    }
    // Code.gs versi lama tidak mengenal aksi baru
    if (err.message === 'Aksi tidak dikenal') throw new Error('Code.gs di Google belum versi terbaru. Tempel Code.gs terbaru, lalu Deploy > Manage deployments > Edit > New version > Deploy.');
    throw err;
  }
}

// ---------- Pop up ----------
const IKON = {
  sukses: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  galat: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  tanya: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9.2a3 3 0 1 1 4.6 2.5c-1 .6-1.6 1.2-1.6 2.3"/><path d="M12 17.6v.1"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 11v6M12 7.2v.1"/></svg>'
};
let antreanPopup = Promise.resolve();

/**
 * Menampilkan pop up. Mengembalikan Promise<boolean>: true jika tombol utama ditekan atau tertutup otomatis,
 * false jika dibatalkan (tombol kedua, Esc, atau klik di luar). Pop up ditampilkan satu per satu.
 */
function popup(opsi) {
  const hasil = antreanPopup.then(() => tampilPopup(opsi));
  antreanPopup = hasil.then(() => {}, () => {});
  return hasil;
}

function tampilPopup({ tipe = 'info', judul, isi = '', rincian = [], lencana = null, ya = 'OK', tidak = '', bahaya = false, otomatis = 0 }) {
  return new Promise((selesai) => {
    const d = $('popup');
    d.dataset.tipe = tipe;
    d.setAttribute('role', tipe === 'galat' || tipe === 'tanya' ? 'alertdialog' : 'dialog');
    $('popupIkon').innerHTML = IKON[tipe] || IKON.info;
    $('popupJudul').textContent = judul;
    $('popupIsi').textContent = isi;
    $('popupIsi').hidden = !isi;
    $('popupLencana').hidden = !lencana;
    if (lencana) { $('popupLencana').textContent = lencana.teks; $('popupLencana').className = 'lencana ' + lencana.jenis; }
    $('popupRincian').replaceChildren(...rincian.map(([k, v]) => {
      const baris = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      baris.append(dt, dd);
      return baris;
    }));
    $('popupRincian').hidden = rincian.length === 0;
    $('popupTidak').hidden = !tidak;
    $('popupTidak').textContent = tidak;
    $('popupYa').textContent = ya;
    $('popupYa').classList.toggle('bahaya', bahaya);
    const bar = $('popupWaktu');
    bar.hidden = !otomatis;
    bar.style.animation = 'none';
    if (otomatis) { void bar.offsetWidth; bar.style.animation = `habis ${otomatis}ms linear forwards`; }

    let nilai = false;
    let timer = 0;
    const ac = new AbortController();
    const tutup = (v) => { nilai = v; if (d.open) d.close(); };
    $('popupYa').addEventListener('click', () => tutup(true), { signal: ac.signal });
    $('popupTidak').addEventListener('click', () => tutup(false), { signal: ac.signal });
    d.addEventListener('click', (e) => { if (e.target === d) tutup(false); }, { signal: ac.signal }); // klik di luar kotak
    d.addEventListener('close', () => { clearTimeout(timer); ac.abort(); selesai(nilai); }, { once: true });
    d.showModal();
    (bahaya && tidak ? $('popupTidak') : $('popupYa')).focus();
    if (otomatis) timer = setTimeout(() => tutup(true), otomatis);
  });
}


// ---------- Halaman daftar (pager) ----------
/** awal: awalan id ('p' atau 'l'). state: { hal, ukuran }. gambar: fungsi yang menggambar ulang daftar. */
function pasangPager(awal, state, gambar) {
  const ke = (n) => { state.hal = n; gambar(); const area = $(awal + 'Pager').parentElement.querySelector('.scroll'); if (area) area.scrollTop = 0; };
  $(awal + 'Sebelum').addEventListener('click', () => ke(state.hal - 1));
  $(awal + 'Berikut').addEventListener('click', () => ke(state.hal + 1));
  $(awal + 'Ukuran').addEventListener('change', () => { state.ukuran = Number($(awal + 'Ukuran').value); ke(0); });
}
/** Memotong daftar sesuai halaman aktif dan memperbarui tombol. Mengembalikan { potong, dari, sampai }. */
function potongHalaman(awal, state, list) {
  const jml = Math.max(1, Math.ceil(list.length / state.ukuran));
  state.hal = Math.min(Math.max(state.hal, 0), jml - 1);
  const dari = state.hal * state.ukuran;
  const potong = list.slice(dari, dari + state.ukuran);
  $(awal + 'Pager').hidden = list.length === 0;
  $(awal + 'Info').textContent = `Halaman ${state.hal + 1} dari ${jml}`;
  $(awal + 'Sebelum').disabled = state.hal === 0;
  $(awal + 'Berikut').disabled = state.hal >= jml - 1;
  return { potong, dari: potong.length ? dari + 1 : 0, sampai: dari + potong.length };
}

// ---------- Notifikasi kecil (tidak menghalangi layar) ----------
function toast({ tipe = 'info', judul = '', isi = '', otomatis = 0 }) {
  let area = $('toastArea');
  if (!area) {
    area = document.createElement('div');
    area.id = 'toastArea';
    area.setAttribute('aria-live', 'polite');
    document.body.appendChild(area);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = '<span class="ikonToast" aria-hidden="true"></span><div class="isiToast"><strong></strong><p></p></div><button type="button" aria-label="Tutup">×</button>';
  area.appendChild(el);
  let timer;
  const h = {
    ubah(o) {
      if (o.tipe) el.dataset.tipe = o.tipe;
      if (o.judul !== undefined) el.querySelector('strong').textContent = o.judul;
      if (o.isi !== undefined) { const p = el.querySelector('p'); p.textContent = o.isi; p.hidden = !o.isi; }
      clearTimeout(timer);
      if (o.otomatis) timer = setTimeout(h.tutup, o.otomatis);
    },
    tutup() { clearTimeout(timer); el.remove(); }
  };
  el.querySelector('button').onclick = h.tutup;
  h.ubah({ tipe, judul, isi, otomatis });
  return h;
}

// ---------- Dialog isian ----------
(function suntikDialog() {
  const d = document.createElement('dialog');
  d.id = 'dlgForm';
  d.className = 'popup dlgForm';
  d.setAttribute('aria-labelledby', 'dlgJudul');
  d.innerHTML = '<form id="dlgFormEl" novalidate><div class="badan kiri"><h3 id="dlgJudul"></h3><p id="dlgKet" class="ketForm" hidden></p>' +
    '<div id="dlgIsi"></div><p id="dlgGalat" class="galatForm" role="alert" hidden></p></div>' +
    '<div class="aksi"><button type="button" id="dlgTidak" class="tidak">Batal</button><button type="submit" id="dlgYa" class="ya">Simpan</button></div></form>';
  document.body.appendChild(d);
})();

function passwordAcak() {
  const huruf = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ', angka = '23456789';
  const semua = huruf + angka;
  for (;;) {
    const b = crypto.getRandomValues(new Uint32Array(12));
    const p = Array.from(b, (x) => semua[x % semua.length]).join('');
    if (/[A-Za-z]/.test(p) && /[0-9]/.test(p)) return p;
  }
}

/**
 * Dialog dengan isian. kolom: [{ id, label, tipe: 'text'|'email'|'password'|'select', nilai, pilihan: [[nilai, teks]], acak, bantuan, wajib, panjang }]
 * Jika `kirim` diberikan, dialog tetap terbuka dan menampilkan pesan bila kirim melempar galat. Mengembalikan true jika berhasil, false jika dibatalkan.
 */
function formDialog({ judul, ket = '', kolom, ya = 'Simpan', tidak = 'Batal', kirim }) {
  return new Promise((selesai) => {
    const d = $('dlgForm'), f = $('dlgFormEl');
    $('dlgJudul').textContent = judul;
    $('dlgKet').textContent = ket;
    $('dlgKet').hidden = !ket;
    $('dlgGalat').hidden = true;
    $('dlgYa').textContent = ya;
    $('dlgTidak').textContent = tidak;
    $('dlgIsi').replaceChildren(...kolom.map((k) => {
      const w = document.createElement('div');
      w.className = 'kolomForm';
      const lb = document.createElement('label');
      lb.htmlFor = 'dlg_' + k.id;
      lb.textContent = k.label;
      let el;
      if (k.tipe === 'select') {
        el = document.createElement('select');
        k.pilihan.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; el.appendChild(o); });
      } else {
        el = document.createElement('input');
        el.type = k.tipe || 'text';
        el.autocomplete = k.tipe === 'password' ? 'new-password' : 'off';
        if (k.panjang) el.maxLength = k.panjang;
        if (k.tipe === 'password') el.minLength = 8;
      }
      el.id = 'dlg_' + k.id;
      el.value = k.nilai || '';
      el.required = k.wajib !== false;
      w.append(lb, el);
      if (k.tipe === 'password') {
        const bar = document.createElement('div');
        bar.className = 'alatPw';
        const lihat = document.createElement('button');
        lihat.type = 'button'; lihat.className = 'tautan'; lihat.textContent = 'Tampilkan';
        lihat.onclick = () => { const t = el.type === 'password'; el.type = t ? 'text' : 'password'; lihat.textContent = t ? 'Sembunyikan' : 'Tampilkan'; };
        bar.appendChild(lihat);
        if (k.acak) {
          const ac = document.createElement('button');
          ac.type = 'button'; ac.className = 'tautan'; ac.textContent = 'Buat acak';
          ac.onclick = () => { el.value = passwordAcak(); el.type = 'text'; lihat.textContent = 'Sembunyikan'; };
          bar.appendChild(ac);
        }
        w.appendChild(bar);
      }
      if (k.bantuan) { const p = document.createElement('p'); p.className = 'bantuan'; p.textContent = k.bantuan; w.appendChild(p); }
      return w;
    }));
    const ac = new AbortController();
    let hasil = false;
    const tutup = (v) => { hasil = v; if (d.open) d.close(); };
    $('dlgTidak').addEventListener('click', () => tutup(false), { signal: ac.signal });
    d.addEventListener('click', (e) => { if (e.target === d) tutup(false); }, { signal: ac.signal });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.reportValidity()) return;
      const nilai = {};
      kolom.forEach((k) => { nilai[k.id] = $('dlg_' + k.id).value; });
      if (!kirim) { tutup(true); return; }
      $('dlgYa').disabled = true;
      $('dlgGalat').hidden = true;
      try {
        await kirim(nilai);
        tutup(true);
      } catch (err) {
        $('dlgGalat').textContent = err.message;
        $('dlgGalat').hidden = false;
      } finally {
        $('dlgYa').disabled = false;
      }
    }, { signal: ac.signal });
    d.addEventListener('close', () => { ac.abort(); $('dlgIsi').replaceChildren(); selesai(hasil); }, { once: true });
    d.showModal();
    const pertama = $('dlgIsi').querySelector('input,select');
    if (pertama) pertama.focus();
  });
}

// ---------- Sesi: masuk, keluar, menu akun ----------
function simpanSesi() {
  try { sessionStorage.setItem(KUNCI_SESI, Sesi.token); } catch (e) { /* abaikan */ }
}
function hapusSesi() {
  try { sessionStorage.removeItem(KUNCI_SESI); } catch (e) { /* abaikan */ }
}

function tampilHeader(user) {
  $('salam').hidden = !user;
  if (user) {
    $('salamNama').textContent = user.nama;
    $('salamPeran').textContent = NAMA_PERAN[user.peran] || user.peran;
    $('salamPeran').className = 'lencana peran ' + user.peran;
    $('salamEmail').textContent = user.email;
    $('salamAvatar').textContent = user.nama.split(/\s+/).filter(Boolean).slice(0, 2).map((k) => k[0]).join('').toUpperCase();
  }
}

/** Menyiapkan layar setelah login berhasil. */
function masukSebagai(user) {
  Sesi.user = user;
  tampilHeader(user);
  const wajib = Sesi.opsi.peranWajib;
  if (wajib && user.peran !== wajib) {
    $('login').hidden = false;
    $('app').hidden = true; $('tab').hidden = true;
    if ($('setup')) $('setup').hidden = true;
    popup({ tipe: 'galat', judul: 'Akses ditolak', isi: 'Halaman ini khusus admin IT. Gunakan akun admin IT, atau kembali ke halaman input belanja.' });
    return;
  }
  $('login').hidden = true;
  if ($('setup')) $('setup').hidden = true;
  $('app').hidden = false; $('tab').hidden = false;
  if (Sesi.opsi.saatMasuk) Sesi.opsi.saatMasuk(user);
}

/** Kembali ke layar masuk tanpa memanggil server. Isian di halaman dibiarkan agar tidak hilang. */
function keluarLokal() {
  Sesi.token = '';
  Sesi.user = null;
  hapusSesi();
  tampilHeader(null);
  $('app').hidden = true; $('tab').hidden = true;
  $('login').hidden = false;
  if (Sesi.opsi.saatKeluar) Sesi.opsi.saatKeluar();
}

async function kirimLogin(e) {
  e.preventDefault();
  const tombol = $('masuk');
  tombol.disabled = true;
  try {
    const h = (await panggilApi({ action: 'login', email: $('email').value, password: $('password').value })).data;
    Sesi.token = h.token;
    simpanSesi();
    $('password').value = '';
    masukSebagai(h.user);
  } catch (err) {
    await popup({ tipe: 'galat', judul: 'Tidak bisa masuk', isi: err.message });
    $('password').select();
  } finally {
    tombol.disabled = false;
  }
}

async function kirimSetup(e) {
  e.preventDefault();
  $('setupSimpan').disabled = true;
  try {
    const h = (await panggilApi({ action: 'setup', kode: $('setupKode').value, email: $('setupEmail').value, nama: $('setupNama').value, password: $('setupPassword').value })).data;
    Sesi.token = h.token;
    simpanSesi();
    $('setupPassword').value = ''; $('setupKode').value = '';
    masukSebagai(h.user);
    popup({ tipe: 'sukses', judul: 'Akun admin IT dibuat', isi: 'Anda sudah masuk. Sekarang tambahkan akun untuk staff di tab Pengguna.', otomatis: 3500 });
  } catch (err) {
    popup({ tipe: 'galat', judul: 'Akun belum bisa dibuat', isi: err.message });
  } finally {
    $('setupSimpan').disabled = false;
  }
}

async function keluarAkun() {
  const token = Sesi.token;
  keluarLokal();
  try { await panggilApi({ action: 'logout', token }); } catch (e) { /* sesi tetap dihapus di perangkat ini */ }
  $('email').focus();
}

function gantiPasswordSendiri() {
  return formDialog({
    judul: 'Ganti password',
    ket: 'Setelah diganti, Anda tetap masuk di perangkat ini, dan sesi di perangkat lain berakhir.',
    kolom: [
      { id: 'lama', label: 'Password saat ini', tipe: 'password' },
      { id: 'baru', label: 'Password baru', tipe: 'password', bantuan: 'Minimal 8 karakter, berisi huruf dan angka.' },
      { id: 'ulang', label: 'Ulangi password baru', tipe: 'password' }
    ],
    ya: 'Ganti password',
    kirim: async (v) => {
      if (v.baru !== v.ulang) throw new Error('Password baru dan pengulangannya tidak sama');
      const h = await api({ action: 'gantiPassword', lama: v.lama, baru: v.baru });
      Sesi.token = h.token;
      simpanSesi();
    }
  }).then((ok) => { if (ok) popup({ tipe: 'sukses', judul: 'Password diganti', isi: 'Gunakan password baru saat masuk berikutnya.', otomatis: 3000 }); });
}

/** Dipanggil sekali oleh tiap halaman. opsi: { peranWajib, setup, saatMasuk(user), saatKeluar() } */
async function mulaiSesi(opsi = {}) {
  Sesi.opsi = opsi;
  $('login').addEventListener('submit', kirimLogin);
  $('keluar').addEventListener('click', keluarAkun);
  $('gantiPw').addEventListener('click', gantiPasswordSendiri);
  if (opsi.setup && $('setup')) $('setup').addEventListener('submit', kirimSetup);
  if (masalahConfig()) return;
  let tersimpan = '';
  try { tersimpan = sessionStorage.getItem(KUNCI_SESI) || ''; } catch (e) { /* abaikan */ }
  if (tersimpan) {
    try {
      Sesi.token = tersimpan;
      masukSebagai((await panggilApi({ action: 'saya', token: tersimpan })).data);
      return;
    } catch (err) { Sesi.token = ''; hapusSesi(); }
  }
  // Belum ada pengguna sama sekali: halaman IT menawarkan pembuatan akun admin IT pertama
  if (opsi.setup && $('setup')) {
    try {
      const h = (await panggilApi(null, '?awal=1')).data;
      if (h.kosong) { $('login').hidden = true; $('setup').hidden = false; }
    } catch (e) { /* tetap tampilkan layar masuk */ }
  }
}
