// Kelola pengguna dan log aktivitas (tab khusus admin IT di halaman yang sama)
const waktuTampil = (w) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}(?::\d{2})?)/.exec(w || '');
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : (w || '');
};
const tglFile = () => { const n = new Date(), p = (x) => String(x).padStart(2, '0'); return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`; };
const lencana = (jenis, teks) => { const s = document.createElement('span'); s.className = 'lencana ' + jenis; s.textContent = teks; return s; };
const galatPopup = (judul) => (err) => popup({ tipe: 'galat', judul, isi: err.message });

// ---------- Pengguna ----------
let daftarUser = [];
async function muatUser() {
  daftarUser = await api({ action: 'userList' });
  gambarUser();
}
function gambarUser() {
  const saya = Sesi.user ? Sesi.user.email : '';
  const aktif = daftarUser.filter((u) => u.aktif).length;
  const jmlIT = daftarUser.filter((u) => u.peran === 'it' && u.aktif).length;
  $('uRingkas').textContent = `${daftarUser.length} pengguna · ${aktif} aktif · ${jmlIT} admin IT aktif`;
  $('uKosong').hidden = daftarUser.length > 0;
  $('uDaftar').replaceChildren(...daftarUser.map((u) => {
    const tr = document.createElement('tr');
    if (!u.aktif) tr.className = 'nonaktif';
    const c1 = tr.insertCell();
    const n = document.createElement('span'); n.className = 'namaUser'; n.textContent = u.nama;
    const e = document.createElement('small'); e.textContent = u.email;
    c1.append(n);
    if (u.email === saya) c1.append(' ', lencana('baru', 'Anda'));
    const w = document.createElement('small'); w.textContent = 'Terakhir masuk: ' + (u.loginTerakhir ? waktuTampil(u.loginTerakhir) : 'belum pernah');
    c1.append(e, w);
    tr.insertCell().append(lencana(u.peran === 'it' ? 'lama' : 'netral', u.peran === 'it' ? 'Admin IT' : 'Staff'));
    tr.insertCell().append(lencana(u.aktif ? 'baru' : 'batal', u.aktif ? 'Aktif' : 'Nonaktif'));
    const aksi = document.createElement('div');
    aksi.className = 'aksiUser';
    tr.insertCell().appendChild(aksi);
    const tombol = (teks, fn, bahaya) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'kecil' + (bahaya ? '' : ' netral'); b.textContent = teks; b.onclick = fn; aksi.appendChild(b); };
    tombol('Edit', () => editUser(u));
    if (u.email !== saya) {
      tombol('Reset password', () => resetUser(u));
      tombol(u.aktif ? 'Nonaktifkan' : 'Aktifkan', () => toggleUser(u), u.aktif);
    }
    return tr;
  }));
}

function editUser(u) {
  const saya = Sesi.user && u.email === Sesi.user.email;
  formDialog({
    judul: 'Edit pengguna', ket: u.email,
    kolom: [
      { id: 'nama', label: 'Nama', nilai: u.nama, panjang: 50 },
      { id: 'peran', label: 'Peran', tipe: 'select', nilai: u.peran, pilihan: [['staff', 'Staff (input transaksi)'], ['it', 'Admin IT (semua fitur)']], bantuan: saya ? 'Peran akun Anda sendiri tidak bisa diturunkan.' : 'Jika peran diubah, pengguna perlu masuk lagi.' }
    ],
    kirim: async (v) => { await api({ action: 'userUbah', email: u.email, nama: v.nama, peran: v.peran }); await muatUser(); }
  }).then((ok) => { if (ok) popup({ tipe: 'sukses', judul: 'Perubahan disimpan', isi: u.email, otomatis: 2500 }); });
}

function resetUser(u) {
  formDialog({
    judul: 'Reset password', ket: `${u.nama} (${u.email}). Semua sesi masuk pengguna ini akan berakhir.`,
    kolom: [{ id: 'password', label: 'Password baru', tipe: 'password', acak: true, bantuan: 'Minimal 8 karakter, berisi huruf dan angka. Sampaikan langsung ke pengguna.' }],
    ya: 'Reset password',
    kirim: async (v) => { await api({ action: 'userReset', email: u.email, password: v.password }); }
  }).then((ok) => { if (ok) popup({ tipe: 'sukses', judul: 'Password direset', isi: `Sampaikan password baru ke ${u.nama}.`, otomatis: 3500 }); });
}

async function toggleUser(u) {
  const mati = u.aktif;
  const ya = await popup({
    tipe: 'tanya', judul: mati ? 'Nonaktifkan pengguna ini?' : 'Aktifkan pengguna ini?', ya: mati ? 'Ya, nonaktifkan' : 'Ya, aktifkan', tidak: 'Batal', bahaya: mati,
    isi: mati ? 'Pengguna langsung keluar dan tidak bisa masuk lagi sampai diaktifkan kembali. Riwayat tetap tersimpan.' : 'Pengguna bisa masuk lagi dengan password yang berlaku.',
    rincian: [['Nama', u.nama], ['Email', u.email]]
  });
  if (!ya) return;
  try {
    await api({ action: 'userUbah', email: u.email, aktif: !mati });
    await muatUser();
    popup({ tipe: 'sukses', judul: mati ? 'Pengguna dinonaktifkan' : 'Pengguna diaktifkan', isi: u.email, otomatis: 2500 });
  } catch (err) { galatPopup('Gagal mengubah pengguna')(err); }
}

$('uAcak').addEventListener('click', () => { $('uPassword').value = passwordAcak(); });
$('formUser').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('uSimpan').disabled = true;
  const data = { email: $('uEmail').value, nama: $('uNama').value, peran: $('uPeran').value, password: $('uPassword').value };
  try {
    await api({ action: 'userTambah', ...data });
    $('formUser').reset();
    await muatUser();
    popup({ tipe: 'sukses', judul: 'Pengguna ditambahkan', otomatis: 4000,
      isi: 'Sampaikan email dan password awal ke pengguna.',
      rincian: [['Email', data.email.trim().toLowerCase()], ['Nama', data.nama.trim()], ['Peran', data.peran === 'it' ? 'Admin IT' : 'Staff']] });
  } catch (err) { galatPopup('Pengguna belum bisa ditambahkan')(err); }
  finally { $('uSimpan').disabled = false; }
});
$('uMuat').addEventListener('click', () => muatUser().catch(galatPopup('Gagal memuat pengguna')));

// ---------- Log aktivitas ----------
let semuaLog = [];
const pgLog = { hal: 0, ukuran: 50 };
const saringLog = { q: '', aksi: '', user: '', tgl: '' };
const JENIS_AKSI = {
  'Gagal masuk': 'batal', 'Batalkan transaksi': 'batal', 'Input transaksi': 'baru',
  'Masuk': 'netral', 'Keluar': 'netral'
};
async function muatLog() {
  semuaLog = await api({ action: 'logList', batas: 2000 });
  isiPilihanLog();
  gambarLog();
}
function isiPilihanLog() {
  const isi = (el, nilai, semua, label) => {
    const kini = el.value;
    el.replaceChildren(new Option(semua, ''), ...nilai.map(([v, t]) => new Option(t, v)));
    el.value = nilai.some(([v]) => v === kini) ? kini : '';
  };
  const unik = (f) => [...new Set(semuaLog.map(f).filter(Boolean))].sort();
  isi($('lAksi'), unik((l) => l.aksi).map((a) => [a, a]), 'Semua aksi');
  const users = new Map();
  semuaLog.forEach((l) => { if (l.email) users.set(l.email, l.nama ? `${l.nama} (${l.email})` : l.email); });
  isi($('lUser'), [...users].sort((a, b) => a[1].localeCompare(b[1])), 'Semua pengguna');
}
function hasilLog() {
  const q = saringLog.q.trim().toLowerCase();
  return semuaLog.filter((l) =>
    (!saringLog.aksi || l.aksi === saringLog.aksi) && (!saringLog.user || l.email === saringLog.user) &&
    (!saringLog.tgl || l.waktu.startsWith(saringLog.tgl)) &&
    (!q || `${l.nama} ${l.email} ${l.aksi} ${l.rincian}`.toLowerCase().includes(q)));
}
function gambarLog() {
  const hasil = hasilLog();
  const { potong: tampil, dari, sampai } = potongHalaman('l', pgLog, hasil);
  const aktif = saringLog.q || saringLog.aksi || saringLog.user || saringLog.tgl;
  $('lKosong').textContent = semuaLog.length ? 'Tidak ada aktivitas yang cocok dengan pencarian atau filter.' : 'Belum ada aktivitas tercatat.';
  $('lKosong').hidden = tampil.length > 0;
  $('lInfo').textContent = semuaLog.length ? `Menampilkan ${dari}–${sampai} dari ${hasil.length} aktivitas` + (aktif ? ` (total ${semuaLog.length})` : '') : '';
  $('lReset').hidden = !aktif;
  $('lDaftar').replaceChildren(...tampil.map((l) => {
    const tr = document.createElement('tr');
    const c0 = tr.insertCell(); c0.className = 'tdWaktu'; c0.textContent = waktuTampil(l.waktu);
    const c1 = tr.insertCell();
    const n = document.createElement('span'); n.textContent = l.nama || (l.email ? '(tidak dikenal)' : '-');
    c1.append(n);
    if (l.email) { const e = document.createElement('small'); e.textContent = l.email; c1.append(e); }
    tr.insertCell().append(lencana(JENIS_AKSI[l.aksi] || 'lama', l.aksi));
    tr.insertCell().textContent = l.rincian;
    return tr;
  }));
}
(function pasangFilterLog() {
  let t;
  $('lCari').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { saringLog.q = $('lCari').value; pgLog.hal = 0; gambarLog(); }, 120); });
  [['lAksi', 'aksi'], ['lUser', 'user'], ['lTanggal', 'tgl']].forEach(([id, k]) => $(id).addEventListener('change', () => { saringLog[k] = $(id).value; pgLog.hal = 0; gambarLog(); }));
  pasangPager('l', pgLog, gambarLog);
  $('lReset').addEventListener('click', () => {
    Object.assign(saringLog, { q: '', aksi: '', user: '', tgl: '' });
    ['lCari', 'lAksi', 'lUser', 'lTanggal'].forEach((id) => { $(id).value = ''; });
    pgLog.hal = 0; gambarLog();
  });
})();
$('lMuat').addEventListener('click', () => muatLog().catch(galatPopup('Gagal memuat log')));
$('lUnduh').addEventListener('click', () => {
  try {
    const data = hasilLog();
    const berkas = buatXlsx([{ nama: 'Log aktivitas', kolom: [
      { judul: 'Waktu', lebar: 21 }, { judul: 'Email', lebar: 28 }, { judul: 'Nama', lebar: 24 }, { judul: 'Aksi', lebar: 24 }, { judul: 'Rincian', lebar: 70 }],
      baris: data.map((l) => [l.waktu, l.email, l.nama, l.aksi, l.rincian]) }]);
    const nama = `log-aktivitas-${tglFile()}.xlsx`;
    const url = URL.createObjectURL(new Blob([berkas], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a'); a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    popup({ tipe: 'sukses', judul: 'File Excel siap', isi: 'Cek folder Unduhan di perangkat Anda.', otomatis: 3500, rincian: [['Nama file', nama], ['Jumlah baris', String(data.length)]] });
  } catch (err) { galatPopup('Gagal membuat file Excel')(err); }
});

