// Menu "Iklan layar": daftar gambar dan video yang diputar bergantian di layar monitor.
// Khusus admin IT. Gambar diunggah (dikecilkan dulu); video memakai file di folder iklan/ atau link https langsung.
let iklan = { aktif: false, papan: true, jeda: 60, item: [] };
let iklanKotor = false;                 // ada perubahan yang belum disimpan
const tertunda = {};                    // id sementara -> { jenis, data (base64 gambar) atau berkas (video), pratinjau }
const NAMA_JENIS = { gambar: 'Gambar', video: 'Video', youtube: 'YouTube' };
const VIDEO_MAKS_MB = 15;

const PANDUAN = {
  gambar: '<b>Ukuran ideal 1920 × 1080 px</b> (landscape 16:9), JPG atau PNG. Gambar dikecilkan otomatis agar cepat tampil.',
  video: `Video <b>mp4 (H.264), 1920 × 1080, maksimal ${VIDEO_MAKS_MB} MB</b>. Diputar tanpa suara sampai selesai. Untuk video yang lebih besar, kecilkan dulu dengan aplikasi kompres video.`
};

function aturFormMedia() {
  const j = $('mJenis').value;
  $('mBerkasLabel').textContent = j === 'gambar' ? 'Pilih gambar' : 'Pilih video';
  $('mBerkas').accept = j === 'gambar' ? 'image/jpeg,image/png,image/webp' : 'video/mp4';
  $('mBerkas').value = '';
  $('mDurasiBox').hidden = j === 'video';
  $('mPanduan').innerHTML = PANDUAN[j];
}

function ketMode() {
  const p = iklan.papan, i = iklan.aktif;
  $('ketPapan').textContent = p ? 'Aktif' : 'Mati';
  $('ketIklan').textContent = i ? 'Aktif' : 'Tidak aktif';
  $('jedaBox').hidden = !(p && i);
  $('ketMode').textContent = p && i ? 'Papan peringkat dan iklan tampil bergantian.'
    : p ? 'Layar hanya menampilkan papan peringkat.'
    : 'Layar hanya memutar iklan terus-menerus.';
}

function tandaiKotor(nilai = true) {
  iklanKotor = nilai;
  $('iklanSimpan').disabled = !nilai;
  $('iklanStatus').textContent = nilai ? 'Ada perubahan yang belum disimpan.' : '';
}

function urlMini(m) {
  if (m.sumber.startsWith('baru:')) return tertunda[m.sumber.slice(5)].pratinjau || '';
  if (m.jenis === 'gambar' && !m.sumber.startsWith('upload:')) return m.sumber;
  if (m.jenis === 'youtube') return 'https://img.youtube.com/vi/' + m.sumber + '/mini.jpg';
  return '';
}

function gambarIklan() {
  $('iklanAktif').checked = iklan.aktif;
  $('papanAktif').checked = iklan.papan;
  ketMode();
  $('iklanJeda').value = iklan.jeda;
  $('iklanKosong').hidden = iklan.item.length > 0;
  const n = iklan.item.length;
  $('iklanHitung').textContent = n ? `${n} dari 20 media` : '';
  const ul = $('iklanDaftar');
  ul.replaceChildren(...iklan.item.map((m, i) => {
    const li = document.createElement('li');
    li.className = m.aktif === false ? 'mati' : '';
    const mini = document.createElement('div');
    mini.className = 'mini';
    const u = urlMini(m);
    if (u) mini.style.backgroundImage = `url(${JSON.stringify(u)})`;
    else mini.textContent = m.jenis === 'video' ? 'VIDEO' : m.sumber.startsWith('upload:') ? 'GAMBAR' : '';
    const info = document.createElement('div');
    const nama = document.createElement('div');
    nama.className = 'nama';
    nama.textContent = m.nama || (m.jenis === 'youtube' ? 'Video YouTube' : m.jenis === 'video' ? 'Video' : 'Gambar');
    const meta = document.createElement('div');
    meta.className = 'meta';
    const jenis = document.createElement('span');
    jenis.textContent = NAMA_JENIS[m.jenis] + ' ·';
    const dur = document.createElement('input');
    dur.type = 'number'; dur.min = 3; dur.max = 600; dur.value = m.durasi; dur.setAttribute('aria-label', 'Lama tampil dalam detik');
    dur.addEventListener('change', () => { m.durasi = Math.min(600, Math.max(3, Math.round(Number(dur.value) || 10))); dur.value = m.durasi; tandaiKotor(); });
    const det = document.createElement('span');
    det.textContent = m.jenis === 'video' ? 'detik maks.' : 'detik';
    if (m.jenis === 'video') meta.append(jenis, Object.assign(document.createElement('span'), { textContent: 'sampai selesai' }));
    else meta.append(jenis, dur, det);
    if (m.sumber.startsWith('baru:')) { const st = tertunda[m.sumber.slice(5)].status || ''; const t = document.createElement('span'); t.className = st === 'Siap' ? 'siap' : 'tunda'; t.textContent = st === 'Siap' ? 'siap' : st.toLowerCase(); meta.append(t); }
    info.append(nama, meta);
    const ctrl = document.createElement('div');
    ctrl.className = 'ctrl';
    const tombol = (teks, fn, mati, cls = 'tombol garis', label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.textContent = teks; b.disabled = !!mati;
      if (label) b.setAttribute('aria-label', label);
      b.addEventListener('click', fn);
      return b;
    };
    const pindah = (arah) => { const t = iklan.item.splice(i, 1)[0]; iklan.item.splice(i + arah, 0, t); tandaiKotor(); gambarIklan(); };
    ctrl.append(
      tombol('↑', () => pindah(-1), i === 0, 'tombol garis', 'Naikkan'),
      tombol('↓', () => pindah(1), i === n - 1, 'tombol garis', 'Turunkan'),
      tombol(m.aktif === false ? 'Aktifkan' : 'Jeda', () => { m.aktif = m.aktif === false; tandaiKotor(); gambarIklan(); }),
      tombol('Hapus', () => { iklan.item.splice(i, 1); tandaiKotor(); gambarIklan(); }, false, 'tombol bahaya')
    );
    li.append(mini, info, ctrl);
    return li;
  }));
}

async function muatIklan() {
  const json = await panggilApi();
  if (!json.iklan) { $('iklanStatus').textContent = 'Code.gs belum versi terbaru. Tempel versi terbaru lalu deploy versi baru.'; return; }
  iklan = JSON.parse(JSON.stringify(json.iklan));
  if (iklan.papan === undefined) iklan.papan = true;
  tandaiKotor(false);
  gambarIklan();
}

$('mJenis').addEventListener('change', aturFormMedia);
$('papanAktif').addEventListener('change', () => {
  iklan.papan = $('papanAktif').checked;
  if (!iklan.papan && !iklan.aktif) { iklan.aktif = true; $('iklanAktif').checked = true; } // salah satu harus tetap hidup
  ketMode(); tandaiKotor();
});
$('iklanAktif').addEventListener('change', () => {
  iklan.aktif = $('iklanAktif').checked;
  if (!iklan.aktif && !iklan.papan) { iklan.papan = true; $('papanAktif').checked = true; }
  ketMode(); tandaiKotor();
});
$('iklanJeda').addEventListener('change', () => { iklan.jeda = Math.min(3600, Math.max(10, Math.round(Number($('iklanJeda').value) || 60))); $('iklanJeda').value = iklan.jeda; tandaiKotor(); });

// Gambar dikecilkan di browser; video diambil apa adanya dan diunggah per potongan saat disimpan
function mintaPratinjauVideo(berkas) {
  return new Promise((ok) => {
    const url = URL.createObjectURL(berkas);
    const v = document.createElement('video');
    v.muted = true; v.preload = 'metadata'; v.src = url;
    const selesai = (hasil) => { URL.revokeObjectURL(url); ok(hasil); };
    v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => { const k = document.createElement('canvas'); k.width = 192; k.height = 108; try { k.getContext('2d').drawImage(v, 0, 0, 192, 108); selesai(k.toDataURL('image/jpeg', .7)); } catch (e) { selesai(''); } };
    v.onerror = () => selesai('');
    setTimeout(() => selesai(''), 4000);
  });
}

$('mTambah').addEventListener('click', async () => {
  try {
    if (iklan.item.length >= 20) throw new Error('Maksimal 20 media. Hapus salah satu dulu.');
    const jenis = $('mJenis').value;
    const berkas = $('mBerkas').files[0];
    if (!berkas) throw new Error(jenis === 'gambar' ? 'Pilih gambar dulu' : 'Pilih video dulu');
    $('mTambah').disabled = true;
    const id = Math.random().toString(36).slice(2, 10);
    const m = { id, jenis, nama: berkas.name.replace(/\.[^.]+$/, '').slice(0, 60), aktif: true, sumber: 'baru:' + id };
    if (jenis === 'gambar') {
      const durasi = Math.round(Number($('mDurasi').value));
      if (!(durasi >= 3 && durasi <= 600)) throw new Error('Lama tampil harus 3 sampai 600 detik');
      m.durasi = durasi;
      const data = await siapkanFoto(berkas); // JPEG, sisi terpanjang maks 1920 px
      tertunda[id] = { jenis, data: data.split(',')[1], pratinjau: data };
    } else {
      if (!/^video\/mp4$/.test(berkas.type) && !/\.mp4$/i.test(berkas.name)) throw new Error('Format video harus mp4');
      if (berkas.size > VIDEO_MAKS_MB * 1024 * 1024) throw new Error(`Video ${(berkas.size / 1048576).toFixed(1)} MB, melebihi batas ${VIDEO_MAKS_MB} MB. Kecilkan dulu videonya.`);
      m.durasi = 60;
      tertunda[id] = { jenis, berkas, pratinjau: await mintaPratinjauVideo(berkas) };
    }
    iklan.item.push(m);
    $('mBerkas').value = '';
    tandaiKotor(); gambarIklan();
    mulaiUnggah(m);
  } catch (err) {
    popup({ tipe: 'galat', judul: 'Media belum bisa ditambahkan', isi: err.message });
  } finally {
    $('mTambah').disabled = false;
  }
});

// Unggahan dimulai begitu media ditambahkan (di latar belakang), jadi saat Simpan hampir tidak perlu menunggu
function mulaiUnggah(m) {
  const t = tertunda[m.sumber.slice(5)];
  t.status = 'Mengunggah...';
  t.janji = (t.jenis === 'video'
    ? unggahVideo(t.berkas, (p) => { t.status = `Mengunggah ${p}%`; gambarIklan(); })
    : api({ action: 'uploadIklan', data: t.data }).then((r) => r.sumber)
  ).then((sumber) => { t.status = 'Siap'; gambarIklan(); return sumber; },
    (err) => { t.status = 'Gagal diunggah, akan dicoba lagi saat Simpan'; gambarIklan(); throw err; });
  t.janji.catch(() => {});
  gambarIklan();
}
function acakId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); }
function keBase64(buf) {
  let s = '';
  const blok = 0x8000;
  for (let i = 0; i < buf.length; i += blok) s += String.fromCharCode.apply(null, buf.subarray(i, i + blok));
  return btoa(s);
}
// Potongan sekitar 1 MB (kelipatan 3 byte) per permintaan: lebih sedikit permintaan, tetap di bawah batas Google
async function unggahVideo(berkas, lapor) {
  const id = acakId();
  const UKURAN = 1020 * 1024;
  const bagian = Math.ceil(berkas.size / UKURAN);
  for (let no = 0; no < bagian; no++) {
    const buf = new Uint8Array(await berkas.slice(no * UKURAN, (no + 1) * UKURAN).arrayBuffer());
    await api({ action: 'uploadIklanBagian', id, no, data: keBase64(buf) });
    lapor(Math.round(((no + 1) / bagian) * 100));
  }
  return 'upload:' + id;
}

$('iklanSimpan').addEventListener('click', async () => {
  const tombol = $('iklanSimpan');
  tombol.disabled = true;
  const teksAwal = tombol.textContent;
  try {
    for (const m of iklan.item) {
      if (!m.sumber.startsWith('baru:')) continue;
      const lokal = m.sumber.slice(5);
      const t = tertunda[lokal];
      tombol.textContent = 'Menyelesaikan unggah...';
      try { m.sumber = await t.janji; }
      catch (err) { mulaiUnggah(m); m.sumber = await t.janji; } // unggah di latar gagal: coba sekali lagi
      delete tertunda[lokal];
    }
    tombol.textContent = 'Menyimpan...';
    const h = await api({ action: 'setIklan', iklan: { aktif: iklan.aktif, papan: iklan.papan, jeda: iklan.jeda, item: iklan.item } });
    iklan = h;
    tandaiKotor(false);
    gambarIklan();
    popup({ tipe: 'sukses', judul: 'Pengaturan disimpan', isi: 'Layar monitor akan berubah dalam beberapa detik.', otomatis: 3000 });
  } catch (err) {
    tombol.disabled = false;
    popup({ tipe: 'galat', judul: 'Gagal menyimpan', isi: err.message });
  } finally {
    tombol.textContent = teksAwal;
  }
});

window.addEventListener('beforeunload', (e) => { if (iklanKotor) { e.preventDefault(); e.returnValue = ''; } });
aturFormMedia();
$('panelIklan').addEventListener('submit', (e) => e.preventDefault()); // Enter di kolom isian tidak menyimpan apa pun
