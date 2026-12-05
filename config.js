// URL Web App Google Apps Script (berakhiran /exec)
const API_URL = 'https://script.google.com/macros/s/AKfycbyBh1mQmEoJ0p2m3O2LU6esBo6idIp8bDpVsOY9zXV88YBHjtnUyNRMqMbn6VOV--Otdg/exec';

// Teks di layar monitor
const EVENT = {
  // Judul dan teks di bawahnya diedit dari dashboard admin (tab Tampilan monitor).
  // Dua baris ini hanya dipakai jika Code.gs di Google belum versi terbaru.
  judul: 'TOP SPENDER',
  mall: 'Magical Midnight Shopping',
  tampilkanNominal: true, // false = angka belanja tidak ditulis di layar
  tampilkanQr: true, // false = sembunyikan kode QR cek peringkat
  ukuranQr: 5 // piksel per kotak QR: 4 = lebih kecil, 6 = lebih besar
  // urlCek: 'https://...' // isi jika alamat halaman cek berbeda dari otomatis
};
