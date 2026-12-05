// Penghubung ke Google Apps Script, dipakai halaman admin dan layar monitor
const alamatApi = typeof API_URL === 'string' ? API_URL.trim() : '';

/** Mengembalikan penjelasan jika isi config.js bermasalah, atau '' jika formatnya benar. */
function masalahConfig() {
  if (typeof API_URL !== 'string') return 'File config.js tidak ditemukan atau penulisannya rusak. Pastikan URL diapit tanda kutip lurus.';
  if (!alamatApi || alamatApi.includes('PASTE_URL')) return 'URL Web App belum diisi. Buka config.js di GitHub, lalu isi API_URL dengan URL yang berakhiran /exec.';
  if (/\/dev$/.test(alamatApi)) return 'URL di config.js berakhiran /dev. Pakai URL dari menu Deploy yang berakhiran /exec.';
  if (!/^https:\/\/script\.google\.com\/(macros|a\/macros\/[^/]+|a\/[^/]+\/macros)\/s\/[\w-]+\/exec$/.test(alamatApi)) {
    return 'URL di config.js bukan URL Web App. Formatnya: https://script.google.com/macros/s/KODE/exec';
  }
  return '';
}

/** Memanggil GAS. Tanpa isi = ambil data publik (GET), dengan isi = kirim (POST). */
let getTerbaru = null; // { janji, waktu }: GET publik yang diminta berdekatan memakai satu permintaan yang sama
function panggilApi(isi, query = '') {
  if (isi || query) return panggilApiAsli(isi, query);
  if (getTerbaru && Date.now() - getTerbaru.waktu < 3000) return getTerbaru.janji;
  const janji = panggilApiAsli(isi, query);
  getTerbaru = { janji, waktu: Date.now() };
  janji.catch(() => { if (getTerbaru && getTerbaru.janji === janji) getTerbaru = null; });
  return janji;
}
async function panggilApiAsli(isi, query = '') {
  const masalah = masalahConfig();
  if (masalah) throw new Error(masalah);
  const batas = new AbortController();
  const timer = setTimeout(() => batas.abort(), 45000);
  let teks;
  try {
    // text/plain menghindari preflight CORS yang tidak didukung GAS
    const res = await fetch(alamatApi + query, isi
      ? { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(isi), signal: batas.signal }
      : { cache: 'no-store', signal: batas.signal });
    teks = await res.text();
  } catch (err) {
    throw new Error('Tidak bisa tersambung ke Google. Cek internet, lalu pastikan deployment memakai "Who has access: Anyone".');
  } finally {
    clearTimeout(timer);
  }
  let json;
  try {
    json = JSON.parse(teks);
  } catch (err) {
    throw new Error('Google membalas halaman web, bukan data. Cek: URL /exec benar, "Who has access: Anyone", sudah deploy versi baru, dan fungsi setup sudah dijalankan.');
  }
  if (!json.ok) throw new Error(json.error);
  return json;
}
