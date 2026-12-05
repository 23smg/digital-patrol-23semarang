const $ = (id) => document.getElementById(id);
const rupiah = (n) => 'Rp ' + n.toLocaleString('id-ID');

function tampilkan(h) {
  $('hasil').hidden = false;
  if (!h.found) {
    $('rank').textContent = '-';
    $('dari').textContent = '';
    $('nama').textContent = 'Belum ada di peringkat';
    $('total').textContent = '';
    $('pesan').textContent = 'No Member ini belum punya belanja tercatat. Periksa lagi nomornya, atau mulai berbelanja untuk masuk peringkat.';
    return;
  }
  $('rank').textContent = '#' + h.rank;
  $('dari').textContent = `dari ${h.peserta} member`;
  $('nama').textContent = h.nama;
  $('total').textContent = rupiah(h.total);
  let pesan;
  if (h.rank === 1) pesan = 'Selamat, Anda sedang di peringkat 1.';
  else if (h.rank <= 10) pesan = `Anda masuk 10 besar. Belanja minimal ${rupiah(h.kurangNaik)} lagi untuk naik ke peringkat ${h.rank - 1}.`;
  else pesan = `Belanja minimal ${rupiah(h.kurangTop10)} lagi untuk masuk 10 besar.`;
  $('pesan').textContent = pesan;
}

async function cek(nomor) {
  $('galat').textContent = '';
  $('cek').disabled = true;
  $('cek').textContent = 'Memeriksa...';
  try {
    const json = await panggilApi(null, '?cek=' + encodeURIComponent(nomor.trim()));
    tampilkan(json.data);
  } catch (err) {
    $('hasil').hidden = true;
    $('galat').textContent = err.message;
  } finally {
    $('cek').disabled = false;
    $('cek').textContent = 'Cek peringkat';
  }
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); cek($('no').value); });
// Alamat dengan ?m=NOMOR langsung menampilkan hasil
const awal = new URLSearchParams(location.search).get('m');
if (awal) { $('no').value = awal; cek(awal); }
