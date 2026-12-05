const VERSI_MINIMAL = 11; // versi Code.gs yang dibutuhkan halaman ini
let pendingId = null; // dipakai ulang jika pengiriman gagal, agar tidak dobel

// ---------- Penanda member ----------
// Warna tetap untuk satu No Member, sehingga transaksi member yang sama mudah dikenali
function warnaMember(no) {
  let h = 2166136261;
  for (const c of String(no)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); // FNV-1a: nomor mirip tetap beda warna
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return `hsl(${(h >>> 0) % 360} 72% 44%)`;
}
function buatLencana(jenis, teks) {
  const s = document.createElement('span');
  s.className = 'lencana ' + jenis;
  s.textContent = teks;
  return s;
}
const teksUrutan = (ke) => (ke <= 1 ? 'MEMBER BARU' : `MEMBER TERDAFTAR · transaksi ke-${ke}`);

// ---------- Form input ----------
$('nominal').addEventListener('input', (e) => {
  const digit = e.target.value.replace(/\D/g, '');
  e.target.value = digit ? Number(digit).toLocaleString('id-ID') : '';
});
// Jika isian diubah, anggap sebagai transaksi baru
['nama', 'nominal', 'noMember'].forEach((f) => $(f).addEventListener('input', () => { pendingId = null; }));

// Cek No Member: isi nama otomatis dan tunjukkan total yang akan bertambah
let infoMember = null;
let tokenCek = 0;
let timerCek;
function tampilInfoMember() {
  const el = $('infoMember');
  el.replaceChildren();
  if (!infoMember) { el.className = 'infoMember'; return; }
  const nom = Number($('nominal').value.replace(/\D/g, '')) || 0;
  const lama = infoMember.found;
  el.className = 'infoMember ' + (lama ? 'lama' : 'baru');
  const atas = document.createElement('div');
  atas.className = 'atas2';
  const ke = typeof infoMember.transaksi === 'number' ? infoMember.transaksi + 1 : 0;
  atas.append(buatLencana(lama ? 'lama' : 'baru', lama ? (ke ? teksUrutan(ke) : 'MEMBER TERDAFTAR') : 'MEMBER BARU'));
  const baris = document.createElement('p');
  if (lama) {
    baris.textContent = `${infoMember.nama} · total saat ini ${rupiah(infoMember.total)}` + (nom ? `, menjadi ${rupiah(infoMember.total + nom)} setelah transaksi ini.` : '. Nominal baru ditambahkan ke total ini.');
  } else {
    baris.textContent = 'Belum ada belanja tercatat. Isi nama member.';
  }
  el.append(atas, baris);
}
function resetMember() {
  infoMember = null;
  $('nama').readOnly = false;
  tampilInfoMember();
}
$('noMember').addEventListener('input', () => {
  clearTimeout(timerCek);
  resetMember();
  const no = $('noMember').value.trim();
  if (!no || !Sesi.token) return;
  const token = ++tokenCek;
  timerCek = setTimeout(async () => {
    try {
      const hasil = await api({ action: 'member', noMember: no });
      if (token !== tokenCek || $('noMember').value.trim() !== no) return; // jawaban usang
      infoMember = hasil;
      if (hasil.found) { $('nama').value = hasil.nama; $('nama').readOnly = true; }
      tampilInfoMember();
    } catch (err) { /* pemeriksaan gagal: simpan tetap bisa, server yang menolak jika nama tidak cocok */ }
  }, 450);
});
$('nominal').addEventListener('input', tampilInfoMember);

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('simpan').disabled) return;
  const data = {
    nama: $('nama').value.trim(),
    noMember: $('noMember').value.trim(),
    nominal: Number($('nominal').value.replace(/\D/g, ''))
  };
  const lama = Boolean(infoMember && infoMember.found);
  const ke = lama && typeof infoMember.transaksi === 'number' ? infoMember.transaksi + 1 : 0;
  const rincian = [['No Member', data.noMember.toUpperCase()], ['Nama', data.nama], ['Nominal', rupiah(data.nominal)]];
  if (lama) rincian.push(['Total saat ini', rupiah(infoMember.total)], ['Total menjadi', rupiah(infoMember.total + data.nominal)]);
  const setuju = await popup({
    tipe: 'tanya', judul: 'Simpan transaksi ini?', ya: 'Simpan', tidak: 'Periksa lagi', rincian,
    lencana: infoMember ? { jenis: lama ? 'lama' : 'baru', teks: lama ? (ke ? teksUrutan(ke) : 'MEMBER TERDAFTAR') : 'MEMBER BARU' } : null
  });
  if (!setuju) return;
  // Simpan di latar belakang: formulir langsung kosong agar kasir bisa lanjut input, hasilnya muncul sebagai notifikasi
  const id = crypto.randomUUID();
  const tinjau = toast({ tipe: 'proses', judul: 'Menyimpan transaksi...', isi: `${data.noMember.toUpperCase()} · ${data.nama} · ${rupiah(data.nominal)}` });
  ['nama', 'nominal', 'noMember'].forEach((f) => { $(f).value = ''; });
  resetMember();
  $('noMember').focus();
  antreanSimpan = antreanSimpan.then(() => kirimTransaksi(id, data, tinjau));
});

let antreanSimpan = Promise.resolve(); // transaksi dikirim berurutan agar urutannya sama dengan input

async function kirimTransaksi(id, data, tinjau) {
  try {
    let hasil;
    try {
      hasil = await api({ action: 'add', id, ...data });
    } catch (err) {
      if (!/^Tidak bisa tersambung/.test(err.message)) throw err;
      await new Promise((r) => setTimeout(r, 1200));
      hasil = await api({ action: 'add', id, ...data }); // id sama, jadi tidak tercatat dobel
    }
    muat().catch(() => {});
    if (hasil.duplicate) {
      tinjau.ubah({ tipe: 'info', judul: 'Sudah tersimpan sebelumnya', isi: 'Transaksi ini tidak dicatat dua kali.', otomatis: 6000 });
      return;
    }
    // Code.gs versi lama tidak mengirim total member, jadi bagian ini dibuat tahan data kosong
    const baru = hasil.baru === true;
    const urut = typeof hasil.ke === 'number' ? hasil.ke : 0;
    const baris = [`${data.noMember.toUpperCase()} · ${hasil.nama || data.nama} · +${rupiah(data.nominal)}`];
    if (typeof hasil.total === 'number') baris.push(`Total member ${rupiah(hasil.total)}`);
    if (typeof hasil.baru === 'boolean') baris.push(baru ? 'MEMBER BARU' : (urut ? teksUrutan(urut) : 'MEMBER TERDAFTAR'));
    tinjau.ubah({ tipe: 'sukses', judul: 'Transaksi tersimpan', isi: baris.join('\n'), otomatis: 7000 });
  } catch (err) {
    tinjau.tutup();
    const ulang = await popup({
      tipe: 'tanya', judul: 'Transaksi gagal disimpan', isi: err.message, ya: 'Isi ulang formulir', tidak: 'Tutup', bahaya: true,
      rincian: [['No Member', data.noMember.toUpperCase()], ['Nama', data.nama], ['Nominal', rupiah(data.nominal)]]
    });
    if (ulang && !$('noMember').value && !$('nama').value && !$('nominal').value) {
      $('noMember').value = data.noMember; $('nama').value = data.nama; $('nominal').value = String(data.nominal).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      $('noMember').dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}

// ---------- Daftar transaksi ----------
function jamTransaksi(waktu) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(waktu || '');
  return m ? `${m[3]}/${m[2]} ${m[4]}` : '';
}

let semuaTx = [];
const pg = { hal: 0, ukuran: 20 };
const saring = { q: '', dari: '', sampai: '' };

async function muat() {
  semuaTx = await api({ action: 'recent', semua: true });
  gambarDaftar();
}

function hasilSaring() {
  const q = saring.q.trim().toLowerCase();
  let list = semuaTx.filter((t) => {
    if (q && !(String(t.noMember).toLowerCase().includes(q) || String(t.nama).toLowerCase().includes(q))) return false;
    const tgl = String(t.waktu || '').slice(0, 10);
    if (saring.dari && tgl < saring.dari) return false;
    if (saring.sampai && tgl > saring.sampai) return false;
    return true;
  });
  return list;
}

// ---------- Ringkasan hari ini di beranda ----------
const tglKunci = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rupiahSingkat(n) {
  if (n >= 1e9) return `Rp ${(n / 1e9).toFixed(1).replace('.', ',')} M`;
  if (n >= 1e6) return `Rp ${(n / 1e6).toFixed(1).replace('.', ',')} jt`;
  if (n >= 1e5) return `Rp ${Math.round(n / 1e3)} rb`;
  return rupiah(n);
}
function gambarRingkas() {
  const hari = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); hari.push(tglKunci(d)); }
  const per = Object.fromEntries(hari.map((k) => [k, { tx: 0, nom: 0, mem: new Set(), baru: 0 }]));
  const aktifTx = semuaTx.filter((t) => t.status !== 'BATAL');
  aktifTx.forEach((t) => {
    const p = per[String(t.waktu || '').slice(0, 10)];
    if (!p) return;
    p.tx++; p.nom += Number(t.nominal) || 0; p.mem.add(t.noMember); if (t.ke === 1) p.baru++;
  });
  const hs = hari.map((k) => per[k]);
  const kini = hs[6], lalu = hs[5];
  $('sTx').textContent = kini.tx; $('sMem').textContent = kini.mem.size;
  $('sNom').textContent = rupiahSingkat(kini.nom); $('sBaru').textContent = kini.baru;
  $('sNomBesar').textContent = rupiah(kini.nom);
  const delta = $('sDelta');
  if (lalu.nom) { const p = Math.round(((kini.nom - lalu.nom) / lalu.nom) * 100); delta.textContent = `${p >= 0 ? '+' : ''}${p}% dari kemarin`; delta.className = p >= 0 ? 'naik' : 'turun'; }
  else { delta.textContent = kini.nom ? 'Belum ada pembanding kemarin' : ''; delta.className = ''; }
  // garis kecil belanja 7 hari
  const maks = Math.max(1, ...hs.map((x) => x.nom));
  const titik = hs.map((x, i) => `${(i / 6) * 120},${30 - (x.nom / maks) * 26}`);
  $('spark').innerHTML = `<path d="M${titik.join(' L')}" />`;
  const t = aktifTx[0]; // daftar terbaru lebih dulu
  $('lastNama').textContent = t ? t.nama : '-';
  $('lastNominal').textContent = t ? rupiah(t.nominal) : '';
  $('lastWaktu').textContent = t ? `${t.noMember} · ${jamTransaksi(t.waktu)}` : 'Belum ada transaksi';
}

// ---------- Pratinjau layar monitor di beranda ----------
function skalaPratinjau() {
  document.querySelectorAll('.pvLayar').forEach((el) => {
    const f = el.querySelector('iframe');
    if (f && el.clientWidth) f.style.transform = `scale(${el.clientWidth / 1920})`;
  });
}
window.addEventListener('resize', skalaPratinjau);

async function muatPratinjau() {
  // Iframe dimuat sekali per login; memakai halaman monitor yang sama persis dengan layar aslinya
  const papan = $('pvPapanFrame'), iklanF = $('pvIklanFrame');
  if (!papan.getAttribute('src')) { papan.src = 'display.html?iklan=mati'; iklanF.src = 'display.html?iklan=terus'; }
  skalaPratinjau();
  const json = await panggilApi();
  const c = json.iklan || { aktif: false, papan: true, item: [] };
  const n = (c.item || []).filter((m) => m.aktif !== false).length;
  const papanHidup = c.papan !== false;
  $('pvPapanStatus').textContent = papanHidup ? (c.aktif && n ? 'Tampil bergantian dengan iklan' : 'Tampil terus') : 'Mati';
  $('pvPapanStatus').className = 'pvLencana' + (papanHidup ? ' hidup' : '');
  $('pvIklanStatus').textContent = c.aktif && n ? `${n} media aktif` : 'Mati';
  $('pvIklanStatus').className = 'pvLencana' + (c.aktif && n ? ' hidup' : '');
  $('pvIklanKosong').hidden = n > 0;
  $('pvIklanFrame').hidden = n === 0;
}

function sapaan(user) {
  const jam = new Date().getHours();
  const waktu = jam < 11 ? 'pagi' : jam < 15 ? 'siang' : jam < 18 ? 'sore' : 'malam';
  $('sapaJudul').textContent = `Selamat ${waktu}, ${String(user.nama || '').split(' ')[0]}.`;
  $('sapaSub').textContent = 'Berikut pratinjau layar monitor.';
}

function gambarDaftar() {
  gambarRingkas();
  const semuaHasil = hasilSaring();
  const { potong: list, dari, sampai } = potongHalaman('p', pg, semuaHasil);
  const aktif = saring.q || saring.dari || saring.sampai;
  $('kosong').textContent = semuaTx.length ? 'Tidak ada transaksi yang cocok dengan pencarian atau filter.' : 'Belum ada transaksi.';
  $('kosong').hidden = list.length > 0;
  $('infoDaftar').textContent = semuaTx.length ? `Menampilkan ${dari}–${sampai} dari ${semuaHasil.length} transaksi` + (aktif ? ` (total ${semuaTx.length})` : '') : '';
  $('resetFilter').hidden = !aktif;
  $('recent').replaceChildren(...list.map((t) => {
    const tr = document.createElement('tr');
    const batal = t.status === 'BATAL';
    tr.dataset.no = t.noMember;
    tr.style.setProperty('--warna', warnaMember(t.noMember));
    if (batal) tr.className = 'batal';

    const cNo = tr.insertCell();
    cNo.className = 'tdNo';
    const no = document.createElement('span');
    no.textContent = t.noMember;
    cNo.append(no);
    const jam = jamTransaksi(t.waktu);
    if (jam) { const j = document.createElement('small'); j.textContent = jam; cNo.append(j); }

    const cNama = tr.insertCell();
    const nama = document.createElement('span');
    nama.textContent = t.nama;
    cNama.append(nama);
    if (batal) cNama.append(' ', buatLencana('batal', 'Batal'));
    else if (t.ke) cNama.append(' ', buatLencana(t.ke === 1 ? 'baru' : 'lama', t.ke === 1 ? 'Baru' : 'Ke-' + t.ke));

    tr.insertCell().textContent = rupiah(t.nominal);

    const cTotal = tr.insertCell();
    if (!batal && typeof t.totalMember === 'number') {
      cTotal.textContent = rupiah(t.totalMember);
      const n = document.createElement('small');
      n.textContent = `${t.jumlah} transaksi`;
      cTotal.append(n);
    }

    const aksi = tr.insertCell();
    if (!batal) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kecil';
      btn.textContent = 'Batalkan';
      btn.onclick = async () => {
        const ya = await popup({
          tipe: 'tanya', judul: 'Batalkan transaksi ini?', ya: 'Ya, batalkan', tidak: 'Jangan', bahaya: true,
          isi: 'Transaksi tidak dihapus, hanya ditandai Batal dan tidak dihitung di peringkat.',
          rincian: [['No Member', t.noMember], ['Nama', t.nama], ['Nominal', rupiah(t.nominal)]]
        });
        if (!ya) return;
        try {
          await api({ action: 'cancel', id: t.id });
          await muat();
          popup({ tipe: 'sukses', judul: 'Transaksi dibatalkan', isi: `${t.nama} · ${rupiah(t.nominal)}`, otomatis: 2500 });
        } catch (err) {
          popup({ tipe: 'galat', judul: 'Gagal membatalkan', isi: err.message });
        }
      };
      aksi.appendChild(btn);
    }
    return tr;
  }));
}
// Sorot semua baris milik member yang sama saat kursor atau fokus berada di salah satunya
function sorot(no) {
  document.querySelectorAll('#recent tr').forEach((tr) => tr.classList.toggle('sorot', no !== '' && tr.dataset.no === no));
}
$('recent').addEventListener('mouseover', (e) => { const tr = e.target.closest('tr'); sorot(tr ? tr.dataset.no : ''); });
$('recent').addEventListener('mouseleave', () => sorot(''));
$('recent').addEventListener('focusin', (e) => { const tr = e.target.closest('tr'); sorot(tr ? tr.dataset.no : ''); });
$('recent').addEventListener('focusout', () => sorot(''));

function pasangFilter() {
  let t;
  $('cari').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { saring.q = $('cari').value; pg.hal = 0; gambarDaftar(); }, 120); });
  [['fDari', 'dari'], ['fSampai', 'sampai']].forEach(([id, k]) => $(id).addEventListener('change', () => { saring[k] = $(id).value; pg.hal = 0; gambarDaftar(); }));
  pasangPager('p', pg, gambarDaftar);
  $('resetFilter').addEventListener('click', () => {
    Object.assign(saring, { q: '', dari: '', sampai: '' });
    $('cari').value = ''; $('fDari').value = ''; $('fSampai').value = '';
    pg.hal = 0; gambarDaftar();
  });
}
pasangFilter();

$('muat').onclick = () => muat().catch((err) => popup({ tipe: 'galat', judul: 'Gagal memuat transaksi', isi: err.message }));

// ---------- Unduh Excel ----------
function tanggalFile() {
  const n = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
}
$('unduh').addEventListener('click', async () => {
  const tombol = $('unduh');
  tombol.disabled = true;
  tombol.textContent = 'Menyiapkan...';
  try {
    const data = await api({ action: 'export' });
    const berkas = buatXlsx([
      { nama: 'Peringkat', kolom: [
        { judul: 'Peringkat', lebar: 11, tipe: 'tengah' }, { judul: 'No Member', lebar: 18 }, { judul: 'Nama', lebar: 28 },
        { judul: 'Jumlah Transaksi', lebar: 19, tipe: 'tengah' }, { judul: 'Total Belanja', lebar: 20, tipe: 'uang' }],
        baris: data.peringkat.map((m) => [m.rank, m.noMember, m.nama, m.jumlah, m.total]) },
      { nama: 'Transaksi', kolom: [
        { judul: 'No', lebar: 7, tipe: 'tengah' }, { judul: 'Waktu', lebar: 21 }, { judul: 'No Member', lebar: 18 }, { judul: 'Nama', lebar: 28 },
        { judul: 'Nominal', lebar: 20, tipe: 'uang' }, { judul: 'Status', lebar: 11, tipe: 'tengah' }, { judul: 'Transaksi ke', lebar: 14, tipe: 'tengah' }],
        baris: data.transaksi.map((t, i) => [i + 1, t.waktu, t.noMember, t.nama, t.nominal, t.status, t.ke]) }
    ]);
    const nama = `leaderboard-belanja-${tanggalFile()}.xlsx`;
    const url = URL.createObjectURL(new Blob([berkas], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nama;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    const aktif = data.transaksi.filter((t) => t.status === 'AKTIF').length;
    popup({
      tipe: 'sukses', judul: 'File Excel siap', isi: 'Cek folder Unduhan di perangkat Anda.', otomatis: 4000,
      rincian: [['Nama file', nama], ['Jumlah member', String(data.peringkat.length)], ['Transaksi aktif', String(aktif)], ['Seluruh transaksi', String(data.transaksi.length)]]
    });
  } catch (err) {
    popup({ tipe: 'galat', judul: 'Gagal membuat file Excel', isi: err.message });
  } finally {
    tombol.disabled = false;
    tombol.textContent = 'Unduh Excel';
  }
});

// ---------- Tampilan layar monitor ----------
let fotoUnggahan = ''; // foto unggahan yang sedang dipakai ("upload:...")
let ketFoto = '';
let fotoBaru = '';     // foto yang dipilih (base64), diunggah di latar belakang begitu dipilih
let janjiFoto = null;  // unggahan yang sedang/telah berjalan untuk fotoBaru

// Kecilkan di browser agar cepat diunggah dan dimuat monitor
async function siapkanFoto(file) {
  const bitmap = await createImageBitmap(file);
  for (const [lebar, mutu] of [[1920, .85], [1920, .72], [1600, .72], [1280, .7], [960, .65]]) {
    const skala = Math.min(1, lebar / Math.max(bitmap.width, bitmap.height));
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.round(bitmap.width * skala);
    kanvas.height = Math.round(bitmap.height * skala);
    const ctx = kanvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, kanvas.width, kanvas.height);
    ctx.drawImage(bitmap, 0, 0, kanvas.width, kanvas.height);
    const url = kanvas.toDataURL('image/jpeg', mutu);
    if (url.length <= 850000) return url;
  }
  throw new Error('Foto terlalu besar, pilih foto lain');
}
function resetFoto(keterangan) {
  fotoBaru = ''; janjiFoto = null;
  $('berkas').value = '';
  $('pratinjau').hidden = true;
  $('statusFoto').textContent = keterangan;
}
$('berkas').addEventListener('change', async () => {
  const file = $('berkas').files[0];
  if (!file) { resetFoto(''); return; }
  $('terapkan').dataset.sibuk = '1';
  try {
    const bm = await createImageBitmap(file);
    const asli = bm.width + ' × ' + bm.height + ' px';
    const nilai = bm.width >= 1920 && bm.height >= 1080 ? 'Resolusi sangat baik untuk Full HD.'
      : bm.width >= 1280 && bm.height >= 720 ? 'Resolusi cukup, tapi 1920 × 1080 lebih tajam.'
      : 'Resolusi terlalu kecil, kemungkinan tampak buram. Disarankan 1920 × 1080.';
    const rasio = Math.abs(bm.width / bm.height - 16 / 9) > 0.08 ? ' Rasio bukan 16:9, sebagian foto akan terpotong.' : '';
    bm.close && bm.close();
    const url = await siapkanFoto(file);
    fotoBaru = url.split(',')[1];
    const ini = fotoBaru;
    janjiFoto = api({ action: 'uploadFoto', data: ini }).then((r) => r.gambar); // mulai unggah sekarang agar tombol Terapkan langsung jadi
    janjiFoto.catch(() => {});
    ketFoto = 'Ukuran foto: ' + asli + '. ' + nilai + rasio;
    $('pratinjau').src = url;
    $('pratinjau').hidden = false;
    $('gambar').value = '';
    $('statusFoto').textContent = ketFoto + ' Klik Terapkan ke layar.';
  } catch (err) {
    resetFoto('');
    popup({ tipe: 'galat', judul: 'Foto tidak bisa dipakai', isi: err.message });
  } finally {
    delete $('terapkan').dataset.sibuk;
  }
});
$('gambar').addEventListener('input', () => { fotoUnggahan = ''; resetFoto(''); });
$('hapusFoto').addEventListener('click', () => {
  fotoUnggahan = '';
  $('gambar').value = '';
  resetFoto('Foto akan dihapus setelah klik Terapkan ke layar.');
});
const JUDUL_BAWAAN = 'TOP SPENDER';
const SUB_BAWAAN = 'Magical Midnight Shopping';
function pratinjauJudul() {
  $('pvJudul').textContent = $('judul').value.trim() || JUDUL_BAWAAN;
  $('pvSub').textContent = $('subjudul').value.trim();
}
$('judul').addEventListener('input', pratinjauJudul);
$('subjudul').addEventListener('input', pratinjauJudul);
function ketSamarkan() { $('ketSamarkan').textContent = $('samarkan').checked ? 'Aktif' : 'Tidak aktif'; }
$('samarkan').addEventListener('change', ketSamarkan);
function pilih(nama, nilai) {
  const radio = document.querySelector(`input[name="${nama}"][value="${nilai}"]`);
  if (radio) radio.checked = true;
}
const terpilih = (nama) => document.querySelector(`input[name="${nama}"]:checked`).value;
$('gelap').addEventListener('input', () => { $('nilaiGelap').textContent = $('gelap').value; });

const DASH_BAWAAN = 'Dashboard Admin';
function terapkanHeader(t) {
  const judul = typeof t.dash === 'string' && t.dash ? t.dash : DASH_BAWAAN;
  const sub = typeof t.dashSub === 'string' ? t.dashSub : '';
  $('judulDash').textContent = judul;
  document.title = judul;
  $('namaMall').textContent = sub;
  $('namaMall').hidden = !sub;
}

$('heroMulai').addEventListener('click', () => { $('noMember').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('noMember').focus({ preventScroll: true }); });
$('heroLanjut').addEventListener('click', () => $('kartuRiwayat').scrollIntoView({ behavior: 'smooth', block: 'start' }));

// Tombol aktif hanya setelah pengaturan saat ini terbaca, agar tidak tertimpa
async function muatTampilan() {
  try {
    const json = await panggilApi();
    if (!json.tampilan) throw new Error('Code.gs masih versi lama. Tempel versi terbaru, lalu deploy versi baru.');
    const t = json.tampilan;
    terapkanHeader(t);
    $('dash').value = typeof t.dash === 'string' && t.dash ? t.dash : DASH_BAWAAN;
    $('dashSub').value = typeof t.dashSub === 'string' ? t.dashSub : '';
    $('versiLama').hidden = (json.versi || 0) >= VERSI_MINIMAL; // Code.gs terbaru mengirim nomor versi
    pilih('tema', ['hangat', 'safir', 'zamrud', 'ungu'].includes(t.tema) ? t.tema : 'hangat');
    fotoUnggahan = t.gambar.startsWith('upload:') ? t.gambar : '';
    $('gambar').value = fotoUnggahan ? '' : t.gambar;
    $('statusFoto').textContent = fotoUnggahan ? 'Saat ini memakai foto unggahan.' : '';
    $('gelap').value = $('nilaiGelap').textContent = t.gelap;
    $('samarkan').checked = t.samarkan === true;
    ketSamarkan();
    // Code.gs lama tidak mengirim judul: pakai isi config.js atau nilai bawaan
    const cfg = typeof EVENT === 'object' ? EVENT : {};
    $('judul').value = typeof t.judul === 'string' ? t.judul : (cfg.judul || JUDUL_BAWAAN);
    $('subjudul').value = typeof t.subjudul === 'string' ? t.subjudul : (cfg.mall !== undefined ? cfg.mall : SUB_BAWAAN);
    pratinjauJudul();
    $('terapkan').disabled = false;
    statusKoneksi('');
  } catch (err) {
    $('terapkan').disabled = true;
    statusKoneksi(err.message);
  }
}

$('formTampilan').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('terapkan').dataset.sibuk) { popup({ tipe: 'info', judul: 'Foto masih diproses', isi: 'Tunggu sebentar, lalu klik Terapkan lagi.' }); return; }
  $('terapkan').disabled = true;
  $('terapkan').textContent = fotoBaru ? 'Menyelesaikan unggah foto...' : 'Menerapkan...';
  try {
    if (fotoBaru) {
      try { fotoUnggahan = await janjiFoto; }
      catch (err) { fotoUnggahan = (await api({ action: 'uploadFoto', data: fotoBaru })).gambar; } // unggah di latar gagal: coba sekali lagi
      fotoBaru = ''; janjiFoto = null;
      $('berkas').value = '';
      $('statusFoto').textContent = 'Foto terunggah.';
    }
    await api({ action: 'setTampilan', tampilan: {
      gaya: 'live', tema: terpilih('tema'), samarkan: $('samarkan').checked,
      gambar: fotoUnggahan || $('gambar').value.trim(), gelap: Number($('gelap').value),
      judul: $('judul').value.trim(), subjudul: $('subjudul').value.trim(),
      dash: $('dash').value.trim(), dashSub: $('dashSub').value.trim()
    } });
    terapkanHeader({ dash: $('dash').value.trim(), dashSub: $('dashSub').value.trim() });
    popup({ tipe: 'sukses', judul: 'Tampilan diterapkan', isi: 'Layar monitor akan berubah dalam beberapa detik.', otomatis: 3000 });
  } catch (err) {
    popup({ tipe: 'galat', judul: 'Tampilan gagal diterapkan', isi: err.message });
  } finally {
    $('terapkan').disabled = false;
    $('terapkan').textContent = 'Terapkan ke layar';
  }
});

// ---------- Status koneksi dan tab ----------
function statusKoneksi(masalah) {
  $('koneksi').textContent = masalah ? 'Belum tersambung' : 'Tersambung';
  $('koneksi').className = 'status ' + (masalah ? 'buruk' : 'baik');
  $('alasan').textContent = masalah;
  $('peringatan').hidden = !masalah;
}
$('cekUlang').addEventListener('click', () => {
  $('koneksi').textContent = 'Memeriksa koneksi...';
  $('koneksi').className = 'status';
  muatTampilan();
});
document.querySelectorAll('[data-tab]').forEach((tombol) => tombol.addEventListener('click', () => bukaTab(tombol.dataset.tab)));

// ---------- Sesi ----------
const sudahDimuat = new Set();
const muatTab = {
  panelUser: () => muatUser().catch((err) => popup({ tipe: 'galat', judul: 'Gagal memuat pengguna', isi: err.message })),
  panelLog: () => muatLog().catch(() => {}),
  panelIklan: () => muatIklan().catch(() => {})
};
function bukaTab(id) {
  if (muatTab[id] && !sudahDimuat.has(id)) { sudahDimuat.add(id); muatTab[id](); }
  document.querySelectorAll('[data-tab]').forEach((t) => {
    t.setAttribute('aria-pressed', String(t.dataset.tab === id));
    $(t.dataset.tab).hidden = t.dataset.tab !== id;
  });
  $('beranda').hidden = id !== 'panelInput';
  if (id === 'panelInput') skalaPratinjau();
}
mulaiSesi({
  setup: true,
  saatMasuk(user) {
    // Satu halaman untuk semua: menu yang tampil mengikuti level akun
    const it = user.peran === 'it';
    document.querySelectorAll('.khususIT').forEach((t) => { t.hidden = !it; });
    sapaan(user);
    bukaTab('panelInput');
    // Yang paling dibutuhkan lebih dulu (daftar transaksi); pratinjau layar menyusul agar tidak berebut dengan Google
    muat().catch(() => {}).finally(() => setTimeout(() => muatPratinjau().catch(() => {}), 200));
    sudahDimuat.clear(); // menu pengguna, log, dan iklan baru dimuat saat dibuka
  },
  saatKeluar() { document.querySelectorAll('.khususIT').forEach((t) => { t.hidden = true; }); }
});
muatTampilan();
