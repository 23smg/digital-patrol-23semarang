/* kinerja.js - halaman "Zona tidak dipatroli": INDEKS KINERJA patroli.
   Setiap shift dibagi menjadi sesi (lama ronde, sama seperti Cakupan zona) dan semua zona aktif wajib dipatroli sekali
   per sesi. Indeks cakupan = zona yang dipatroli / zona wajib, dihitung dari sesi yang SUDAH SELESAI (sesi berjalan
   belum adil dinilai). Datanya dihitung server (aksi laporanTerlewat) untuk rentang tanggal halaman ini sendiri,
   sampai 92 hari, dan bisa difilter per shift lalu diunduh sebagai Excel. */
(function () {
  "use strict";
  var DB = window.DB, PC = window.PC, h = PC.h;

  var PER_HALAMAN = 20, MAKS_HARI = 92, TTL = 120000;
  var INDEKS_BAIK = 90, INDEKS_CUKUP = 75;   // ambang penilaian (persen): Baik >= 90, Cukup >= 75, selain itu Kurang

  var S = {
    tampil: false, wadah: null, isiEl: null,
    preset: "7", dari: "", sampai: "", shift: "",
    data: null, dataKunci: "", memuat: false, galat: "", galatUntuk: "", waktu: 0,
    tab: "daftar", halaman: 1, f: { lantai: "", jenis: "", cari: "", berjalan: false }
  };

  /* ------------------------------------------------------------ bantu */
  function tglWIB() { return PC.fmtWIB(new Date()).tgl.split("/").reverse().join("-"); }
  function geser(tgl, n) { return new Date(Date.parse(tgl + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10); }
  function fmtTgl(t) { var p = String(t).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : t; }
  function hariRentang() {
    var a = Date.parse(S.dari + "T00:00:00Z"), b = Date.parse(S.sampai + "T00:00:00Z");
    return isFinite(a) && isFinite(b) ? Math.round((b - a) / 86400000) + 1 : 1;
  }
  function kunciData() { return S.dari + "|" + S.sampai + "|" + S.shift; }
  function lencana(teks, kls) { return h("span", { class: "lencana " + kls, text: teks }); }
  function jamTitik(s) { return String(s || "").replace(/:/g, "."); }

  function persen(sudah, wajib) { return wajib > 0 ? sudah / wajib * 100 : null; }
  function fmtPersen(p) { return p === null ? "-" : (Math.round(p * 10) / 10).toFixed(1).replace(".", ",") + "%"; }
  function rating(p) { return p === null ? "" : (p >= INDEKS_BAIK ? "baik" : (p >= INDEKS_CUKUP ? "cukup" : "kurang")); }
  var RATING_TEKS = { baik: "Baik", cukup: "Cukup", kurang: "Kurang", "": "-" };
  var RATING_LENCANA = { baik: "l-ok", cukup: "l-warn", kurang: "l-bad" };

  function rentangPreset(p) {
    var hari = tglWIB();
    if (p === "hari") return [hari, hari];
    if (p === "kemarin") { var k = geser(hari, -1); return [k, k]; }
    if (p === "7") return [geser(hari, -6), hari];
    if (p === "30") return [geser(hari, -29), hari];
    if (p === "bulan") return [hari.slice(0, 8) + "01", hari];
    if (p === "bulanlalu") { var akhir = geser(hari.slice(0, 8) + "01", -1); return [akhir.slice(0, 8) + "01", akhir]; }
    return null;
  }
  var PRESET = [["hari", "Hari ini"], ["kemarin", "Kemarin"], ["7", "7 hari"], ["30", "30 hari"], ["bulan", "Bulan ini"], ["bulanlalu", "Bulan lalu"]];

  /* ------------------------------------------------------------ muat data */
  function lengkap(r) {
    return !!r && !!r.total && ["sesi", "baris", "hari", "perShift", "perLantai", "perZona", "perPetugas"].every(function (k) { return Array.isArray(r[k]); });
  }

  function muat() {
    if (!S.tampil || S.memuat || !DB.S.token) return;   // halaman sudah ditinggalkan: jangan memanggil server
    var kunci = kunciData();
    if (hariRentang() > MAKS_HARI) {
      S.galat = "Rentang laporan maksimal " + MAKS_HARI + " hari. Persempit tanggal Dari dan Sampai.";
      S.galatUntuk = kunci; render(); return;
    }
    S.galat = ""; S.galatUntuk = ""; S.memuat = true;
    var latar = S.dataKunci === kunci;      // data lama untuk rentang yang sama sudah tampil: segarkan tanpa mengosongkan layar
    if (!latar) render();
    var dari = S.dari, sampai = S.sampai, shift = S.shift;
    DB.panggil("laporanTerlewat", { dari: dari, sampai: sampai, shift: shift }, 120000, latar).then(function (r) {
      S.memuat = false;
      if (r.status === "SUCCESS" && lengkap(r)) { S.data = r; S.dataKunci = dari + "|" + sampai + "|" + shift; S.waktu = Date.now(); S.halaman = 1; }
      else if (r.status === "SUCCESS") {
        // Apps Script lama (tanpa agregat indeks): jangan tampilkan halaman rusak.
        S.galat = "Data dari server belum lengkap. Pasang Shift.gs dan Code.gs versi terbaru di Apps Script, lalu buat versi deployment baru.";
        S.galatUntuk = dari + "|" + sampai + "|" + shift;
      } else if (r.kode !== "SESI") { S.galat = r.message || "Gagal memuat laporan."; S.galatUntuk = dari + "|" + sampai + "|" + shift; }
      if (S.tampil) render();
    });
  }

  /* ------------------------------------------------------------ excel */
  function eksporLengkap() {
    var d = S.data, T = d.total, ind = T.wajib ? T.sudah / T.wajib : null, p = rating(ind === null ? null : ind * 100);
    var kosongAtau = function (s, w) { return w ? s / w : ""; };
    var statusSesi = function (x) { return x.berjalan ? "Masih berjalan" : "Selesai"; };
    var lembar = [
      { nama: "Ringkasan", kolom: [{ j: "Indikator", maks: 46 }, { j: "Nilai", n: true, tengah: true }, { j: "Satuan" }, { j: "Keterangan", wrap: true, maks: 70 }], baris: [
        ["Periode", fmtTgl(d.dari) + " - " + fmtTgl(d.sampai), "", ""],
        ["Shift", d.shift || "Semua shift", "", ""],
        ["Indeks cakupan patroli", ind === null ? "" : Math.round(ind * 1000) / 10, "%", "Zona dipatroli dibagi zona wajib pada sesi yang sudah selesai"],
        ["Penilaian", RATING_TEKS[p], "", "Baik >= " + INDEKS_BAIK + "%, Cukup >= " + INDEKS_CUKUP + "%, Kurang di bawahnya"],
        ["Zona wajib dipatroli (zona x sesi)", T.wajib, "zona-sesi", "Semua zona aktif (" + d.zonaAktif + ") sekali per sesi"],
        ["Zona dipatroli", T.sudah, "zona-sesi", ""],
        ["Zona terlewat", T.terlewat, "zona-sesi", "Lantai dipatroli, tetapi zona ini terlewat"],
        ["Zona di lantai yang tidak dipatroli", T.tanpaLantai, "zona-sesi", "Tidak ada satu pun zona di lantai itu yang dipatroli pada sesinya"],
        ["Sesi diperiksa", T.sesi, "sesi", "Sesi yang sudah selesai (sesi berjalan tidak dihitung)"],
        ["Sesi lengkap (tanpa zona terlewat)", T.sesiLengkap, "sesi", ""],
        ["Lama ronde", d.jam, "jam", "Panjang satu sesi"],
        ["Dibuat pada", PC.fmtWIB(new Date(d.waktuServer)).tgl + " " + PC.fmtWIB(new Date(d.waktuServer)).jam.slice(0, 5) + " WIB", "", ""]] },
      { nama: "Per hari", kolom: [{ j: "Tanggal", t: "hari" }, { j: "Sesi", t: "bil" }, { j: "Zona wajib", t: "bil" }, { j: "Dipatroli", t: "bil" }, { j: "Terlewat", t: "bil" }, { j: "Indeks", t: "persen" }],
        baris: d.hari.map(function (x) { return [fmtTgl(x.tgl), x.sesi, x.wajib, x.sudah, x.wajib - x.sudah, kosongAtau(x.sudah, x.wajib)]; }) },
      { nama: "Per shift", kolom: [{ j: "Shift" }, { j: "Sesi", t: "bil" }, { j: "Sesi lengkap", t: "bil" }, { j: "Zona wajib", t: "bil" }, { j: "Dipatroli", t: "bil" }, { j: "Terlewat", t: "bil" }, { j: "Indeks", t: "persen" }],
        baris: d.perShift.map(function (x) { return [x.shift, x.sesi, x.sesiLengkap, x.wajib, x.sudah, x.wajib - x.sudah, kosongAtau(x.sudah, x.wajib)]; }) },
      { nama: "Per lantai", kolom: [{ j: "Lantai" }, { j: "Jumlah zona", t: "bil" }, { j: "Sesi", t: "bil" }, { j: "Sesi lantai tidak dipatroli", t: "bil" }, { j: "Zona wajib", t: "bil" }, { j: "Dipatroli", t: "bil" }, { j: "Terlewat", t: "bil" }, { j: "Indeks", t: "persen" }],
        baris: d.perLantai.map(function (x) { return [x.lantai || "(tanpa lantai)", x.zona, x.sesi, x.sesiKosong, x.wajib, x.sudah, x.wajib - x.sudah, kosongAtau(x.sudah, x.wajib)]; }) },
      { nama: "Per zona", kolom: [{ j: "Zona" }, { j: "Lantai" }, { j: "Sesi wajib", t: "bil" }, { j: "Dipatroli", t: "bil" }, { j: "Terlewat", t: "bil" }, { j: "Indeks", t: "persen" }],
        baris: d.perZona.map(function (x) { return [x.zona, x.lantai || "(tanpa lantai)", x.wajib, x.sudah, x.wajib - x.sudah, kosongAtau(x.sudah, x.wajib)]; }) },
      { nama: "Per petugas", kolom: [{ j: "Petugas" }, { j: "Jumlah laporan", t: "bil" }, { j: "Zona-sesi terpatroli", t: "bil" }, { j: "Sesi terlibat", t: "bil" }],
        baris: d.perPetugas.map(function (x) { return [x.nama, x.laporan, x.zonaSesi, x.sesi]; }) },
      { nama: "Per sesi", kolom: [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Total zona", t: "bil" }, { j: "Dipatroli", t: "bil" }, { j: "Terlewat", t: "bil" },
          { j: "Zona di lantai tanpa patroli", t: "bil" }, { j: "Cakupan", t: "persen" }, { j: "Status sesi", tengah: true }],
        baris: d.sesi.map(function (x) { return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.zonaTotal, x.sudah, x.terlewat, x.tanpaLantai, kosongAtau(x.sudah, x.zonaTotal), statusSesi(x)]; }) },
      { nama: "Daftar terlewat", kolom: [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Lantai" }, { j: "Zona" }, { j: "Keterangan" }, { j: "Status sesi", tengah: true }],
        baris: d.baris.map(function (x) { return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.lantai || "(tanpa lantai)", x.zona, x.jenis === "ZONA" ? "Zona terlewat" : "Lantai tidak dipatroli", statusSesi(x)]; }) }
    ];
    unduh(Xlsx.bukuBanyak(lembar), "indeks-kinerja-patroli_" + d.dari + "_" + d.sampai + ".xlsx");
  }

  function eksporDaftar(daftar, ringkasan) {
    var d = S.data, blob;
    if (ringkasan) {
      blob = Xlsx.buat("Ringkasan sesi",
        [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Total zona", t: "bil" }, { j: "Zona dipatroli", t: "bil" },
         { j: "Zona terlewat", t: "bil" }, { j: "Zona di lantai tanpa patroli", t: "bil" }, { j: "Cakupan", t: "persen" }, { j: "Status sesi", tengah: true }],
        daftar.map(function (x) {
          return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.zonaTotal, x.sudah, x.terlewat, x.tanpaLantai, x.zonaTotal ? x.sudah / x.zonaTotal : "", x.berjalan ? "Masih berjalan" : "Selesai"];
        }));
      unduh(blob, "ringkasan-sesi_" + d.dari + "_" + d.sampai + ".xlsx");
    } else {
      blob = Xlsx.buat("Zona terlewat",
        [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Lantai" }, { j: "Zona" }, { j: "Keterangan" }, { j: "Status sesi", tengah: true }],
        daftar.map(function (x) {
          return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.lantai || "(tanpa lantai)", x.zona, x.jenis === "ZONA" ? "Zona terlewat" : "Lantai tidak dipatroli", x.berjalan ? "Masih berjalan" : "Selesai"];
        }));
      unduh(blob, "zona-terlewat_" + d.dari + "_" + d.sampai + ".xlsx");
    }
  }

  function unduh(blob, nama) {
    var a = h("a", { href: URL.createObjectURL(blob), download: nama });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* ------------------------------------------------------------ potongan tampilan */
  function selIndeks(sudah, wajib) {
    var p = persen(sudah, wajib), r = rating(p);
    return h("td", null, h("b", { class: "kj-nilai " + r, text: fmtPersen(p) }),
      h("span", { class: "kj-bar " + r }, h("i", { style: { width: (p === null ? 0 : Math.min(100, p)) + "%" } })));
  }

  function tabelPanel(judul, ket, kolom, baris, kosong) {
    var isi = baris.length
      ? h("table", null, h("thead", null, h("tr", null, kolom.map(function (k) { return h("th", { text: k }); }))), h("tbody", null, baris))
      : h("div", { class: "kosong-tabel", text: kosong });
    return h("div", { class: "panel" }, h("div", { class: "panel-kepala" }, h("h2", { text: judul }), ket ? h("span", { class: "oleh", text: ket }) : null), isi);
  }

  function buatGrafik(d) {
    var hari = d.hari;
    if (!hari.length) return h("div", { class: "kosong-tabel", text: "Belum ada sesi selesai pada rentang ini." });
    var tiap = Math.max(1, Math.ceil(hari.length / 14)), nilaiTampil = hari.length <= 16;
    var batang = [], label = [];
    hari.forEach(function (x, i) {
      var p = persen(x.sudah, x.wajib), r = rating(p), tgl = fmtTgl(x.tgl), tinggi = p === null ? 0 : Math.max(1.5, Math.min(100, p));
      batang.push(h("div", { class: "kj-kol", tabindex: "0", title: tgl + ": " + fmtPersen(p) + " (" + x.sudah + " dari " + x.wajib + " zona-sesi, " + x.sesi + " sesi)", "aria-label": tgl + " indeks " + fmtPersen(p) },
        nilaiTampil ? h("span", { class: "kj-kol-nilai", style: { bottom: "calc(" + tinggi + "% + 3px)" }, text: fmtPersen(p).replace(",0%", "%") }) : null,
        h("i", { class: r, style: { height: tinggi + "%" } })));
      label.push(h("span", { class: "kj-kol-tgl", text: i % tiap === 0 ? x.tgl.slice(8) + "/" + x.tgl.slice(5, 7) : "" }));
    });
    return h("div", { class: "kj-grafik-bungkus" },
      h("div", { class: "kj-grafik", role: "img", "aria-label": "Indeks cakupan patroli per hari" },
        h("div", { class: "kj-plot" },
          h("div", { class: "kj-garis", style: { bottom: INDEKS_BAIK + "%" } }, h("span", { text: INDEKS_BAIK + "%" })),
          h("div", { class: "kj-garis", style: { bottom: INDEKS_CUKUP + "%" } }, h("span", { text: INDEKS_CUKUP + "%" })),
          h("div", { class: "kj-batang-baris" }, batang)),
        h("div", { class: "kj-label-baris" }, label)));
  }

  /* ------------------------------------------------------------ halaman */
  function render() {
    if (!S.tampil || !S.wadah) return;
    var w = S.wadah; while (w.firstChild) w.removeChild(w.firstChild);
    var kunci = kunciData(), d = S.data, sama = !!d && S.dataKunci === kunci;
    var termasukHariIni = S.sampai >= tglWIB();
    if (!S.memuat && S.galatUntuk !== kunci && (!sama || (termasukHariIni && Date.now() - S.waktu > TTL))) setTimeout(muat, 0);

    // --- kontrol: rentang tanggal, shift, aksi
    var dari = h("input", { type: "date", id: "kj-dari", class: "input", value: S.dari, "aria-label": "Dari tanggal" });
    var sampai = h("input", { type: "date", id: "kj-sampai", class: "input", value: S.sampai, "aria-label": "Sampai tanggal" });
    var ubahTanggal = function () {
      if (!dari.value || !sampai.value) return;
      if (dari.value > sampai.value) { PC.toast("Tanggal Dari tidak boleh setelah Sampai.", "bad"); return; }
      S.dari = dari.value; S.sampai = sampai.value; S.preset = ""; S.halaman = 1; render();
    };
    dari.addEventListener("change", ubahTanggal); sampai.addEventListener("change", ubahTanggal);
    var daftarShift = [];
    if (d) d.sesi.forEach(function (x) { if (daftarShift.indexOf(x.shift) < 0) daftarShift.push(x.shift); });
    if (S.shift && daftarShift.indexOf(S.shift) < 0) daftarShift.push(S.shift);
    daftarShift.sort();
    var pilihShift = h("select", { id: "kj-shift", class: "input", "aria-label": "Shift" }, [h("option", { value: "", text: "Semua shift" })].concat(daftarShift.map(function (x) { return h("option", { value: x, text: x, selected: x === S.shift }); })));
    pilihShift.addEventListener("change", function () { S.shift = pilihShift.value; S.halaman = 1; render(); });
    var kontrol = h("div", { class: "kj-kontrol" },
      h("div", { class: "kj-medan" }, h("label", { for: "kj-dari", text: "Dari" }), dari),
      h("div", { class: "kj-medan" }, h("label", { for: "kj-sampai", text: "Sampai" }), sampai),
      h("div", { class: "grup", role: "group", "aria-label": "Rentang cepat" }, PRESET.map(function (p) {
        return h("button", { type: "button", class: "btn btn-kecil " + (S.preset === p[0] ? "btn-utama" : "btn-garis"), text: p[1], "aria-pressed": String(S.preset === p[0]),
          onclick: function () { var r = rentangPreset(p[0]); S.preset = p[0]; S.dari = r[0]; S.sampai = r[1]; S.halaman = 1; render(); } });
      })),
      h("div", { class: "kj-medan" }, h("label", { for: "kj-shift", text: "Shift" }), pilihShift),
      h("div", { class: "kj-aksi" },
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: S.memuat ? "Memuat..." : "Muat ulang", disabled: S.memuat, onclick: function () { S.galatUntuk = ""; S.dataKunci = ""; muat(); } }),
        h("button", { type: "button", class: "btn btn-kecil btn-utama", text: "Unduh laporan Excel", disabled: !sama, onclick: eksporLengkap })));
    w.appendChild(h("div", { class: "kj-pengantar", text: "Zona yang tidak dipatroli pada sesinya, dinilai sebagai indeks kinerja patroli. Tiap shift dibagi menjadi sesi sepanjang lama ronde dan semua zona aktif wajib dipatroli sekali per sesi. Sesi yang masih berjalan tidak dihitung dalam indeks." }));
    w.appendChild(kontrol);

    if (!sama) {
      w.appendChild(h("div", { class: "kosong-tabel kj-status", text: S.galat && S.galatUntuk === kunci ? S.galat : "Menghitung sesi dan zona. Rentang yang panjang bisa memakan beberapa detik..." }));
      return;
    }

    var T = d.total, p = persen(T.sudah, T.wajib), r = rating(p);
    var info = "Periode " + fmtTgl(d.dari) + (d.dari === d.sampai ? "" : " - " + fmtTgl(d.sampai)) + (d.shift ? " · Shift " + d.shift : " · Semua shift") + " · zona aktif " + d.zonaAktif + " · diperbarui " + PC.fmtWIB(new Date(S.waktu)).jam.slice(0, 5) + " WIB";
    w.appendChild(h("div", { class: "kj-info", text: info }));
    if (d.terpotong) w.appendChild(h("div", { class: "tl-peringatan", text: "Data sangat banyak: daftar zona terlewat dipotong pada batas maksimal. Indeks tetap dihitung dari seluruh data. Persempit rentang atau pilih satu shift untuk daftar lengkap." }));
    if (!T.sesi) {
      w.appendChild(h("div", { class: "kosong-tabel kj-status", text: "Belum ada sesi yang selesai pada rentang dan shift ini, jadi indeks belum bisa dihitung." }));
    }

    // --- kartu indeks
    var sesiBerjalan = d.sesi.filter(function (x) { return x.berjalan; }).length;
    w.appendChild(h("div", { class: "ringkas" },
      h("div", { class: r }, h("div", { class: "angka", text: fmtPersen(p) }), h("div", { class: "ket", text: "Indeks cakupan patroli" }),
        h("div", { class: "kj-sub" }, r ? lencana(RATING_TEKS[r], RATING_LENCANA[r]) : null, " " + T.sudah + " dari " + T.wajib + " zona-sesi dipatroli")),
      h("div", { class: (T.terlewat + T.tanpaLantai) ? "bad" : "" }, h("div", { class: "angka", text: String(T.terlewat + T.tanpaLantai) }), h("div", { class: "ket", text: "Zona tidak dipatroli" }),
        h("div", { class: "kj-sub", text: "Terlewat " + T.terlewat + " · di lantai tanpa patroli " + T.tanpaLantai })),
      h("div", null, h("div", { class: "angka" }, String(T.sesiLengkap), h("small", { text: " / " + T.sesi })), h("div", { class: "ket", text: "Sesi lengkap" }),
        h("div", { class: "kj-sub", text: T.sesi ? fmtPersen(persen(T.sesiLengkap, T.sesi)) + " sesi tanpa zona terlewat" : "-" })),
      h("div", null, h("div", { class: "angka", text: String(T.sesi) }), h("div", { class: "ket", text: "Sesi diperiksa" }),
        h("div", { class: "kj-sub", text: sesiBerjalan ? sesiBerjalan + " sesi berjalan belum dihitung" : "Semua sesi sudah selesai" }))));

    // --- tren harian
    w.appendChild(h("div", { class: "panel" },
      h("div", { class: "panel-kepala" }, h("h2", { text: "Indeks per hari" }), h("span", { class: "oleh", text: "Baik >= " + INDEKS_BAIK + "% · Cukup >= " + INDEKS_CUKUP + "% · Kurang di bawahnya" })),
      h("div", { class: "panel-isi" }, buatGrafik(d))));

    // --- per shift dan per lantai
    var barisShift = d.perShift.map(function (x) {
      return h("tr", null, h("td", { text: x.shift }), h("td", { text: String(x.sesi) }), h("td", { text: x.sesiLengkap + " / " + x.sesi }), h("td", { text: x.sudah + " / " + x.wajib }), selIndeks(x.sudah, x.wajib));
    });
    var barisLantai = d.perLantai.map(function (x) {
      return h("tr", null, h("td", { text: x.lantai || "(tanpa lantai)" }), h("td", { text: String(x.zona) }), h("td", { text: x.sesiKosong ? x.sesiKosong + " sesi tidak dipatroli" : "-" }), h("td", { text: x.sudah + " / " + x.wajib }), selIndeks(x.sudah, x.wajib));
    });
    w.appendChild(h("div", { class: "dua-kolom" },
      tabelPanel("Indeks per shift", "", ["Shift", "Sesi", "Sesi lengkap", "Dipatroli", "Indeks"], barisShift, "Belum ada sesi selesai."),
      tabelPanel("Indeks per lantai", "", ["Lantai", "Zona", "Lantai kosong", "Dipatroli", "Indeks"], barisLantai, "Belum ada sesi selesai.")));

    // --- zona paling sering terlewat dan kontribusi petugas
    var sering = d.perZona.filter(function (x) { return x.wajib > x.sudah; }).slice(0, 10).map(function (x) {
      return h("tr", null, h("td", { text: x.zona }), h("td", { text: x.lantai || "-" }), h("td", { text: (x.wajib - x.sudah) + " dari " + x.wajib + " sesi" }), selIndeks(x.sudah, x.wajib));
    });
    var petugas = d.perPetugas.slice(0, 15).map(function (x) {
      return h("tr", null, h("td", { text: x.nama }), h("td", { text: String(x.laporan) }), h("td", { text: String(x.zonaSesi) }), h("td", { text: String(x.sesi) }));
    });
    w.appendChild(h("div", { class: "dua-kolom" },
      tabelPanel("Zona paling sering terlewat", "10 teratas", ["Zona", "Lantai", "Terlewat", "Indeks zona"], sering, "Tidak ada zona yang terlewat pada rentang ini."),
      tabelPanel("Kontribusi patroli per petugas", d.perPetugas.length > 15 ? "15 teratas, lengkap di Excel" : "", ["Petugas", "Laporan", "Zona-sesi", "Sesi"], petugas, "Belum ada laporan pada sesi yang selesai.")));
    w.appendChild(h("div", { class: "kj-catatan", text: "Kontribusi petugas dihitung dari laporan pada sesi selesai (zona berbeda per sesi) dan bukan ukuran tanggung jawab per lantai, karena penugasan lantai tidak disimpan per sesi." }));

    // --- detail: daftar zona terlewat / ringkasan sesi
    w.appendChild(buatDetail(d));
  }

  function buatDetail(d) {
    var f = S.f, kotak = h("div", { class: "panel" });
    S.isiEl = h("div");
    var unik = function (a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return Object.keys(o).sort(function (p, q) { return p.localeCompare(q, "id", { numeric: true }); }); };
    var daftarLantai = unik(d.baris.map(function (x) { return x.lantai || "-"; }));
    var seg = function (id, teks) {
      return h("button", { type: "button", class: "btn btn-kecil " + (S.tab === id ? "btn-utama" : "btn-garis"), text: teks, "aria-pressed": String(S.tab === id),
        onclick: function () { S.tab = id; S.halaman = 1; render(); } });
    };
    var ringkasan = S.tab === "ringkasan";
    var pilih = function (id, label, opsi, nilai, saatUbah) {
      var sel = h("select", { id: id, class: "input" }, opsi.map(function (o) { return h("option", { value: o[0], text: o[1], selected: o[0] === nilai }); }));
      sel.addEventListener("change", function () { saatUbah(sel.value); S.halaman = 1; isiDetail(); });
      return h("div", { class: "kj-medan" }, h("label", { for: id, text: label }), sel);
    };
    var cari = h("input", { type: "search", id: "kj-cari", class: "input", placeholder: "Cari zona", "aria-label": "Cari zona", value: f.cari });
    cari.addEventListener("input", function () { f.cari = cari.value; S.halaman = 1; isiDetail(); });
    var cek = h("input", { type: "checkbox", checked: f.berjalan });
    cek.addEventListener("change", function () { f.berjalan = cek.checked; S.halaman = 1; isiDetail(); });
    kotak.appendChild(h("div", { class: "panel-kepala" }, h("h2", { text: "Rincian zona tidak dipatroli" }),
      h("div", { class: "grup", style: { marginLeft: "auto" } }, seg("daftar", "Daftar zona"), seg("ringkasan", "Ringkasan sesi"))));
    kotak.appendChild(h("div", { class: "tl-filter" },
      ringkasan ? null : pilih("kj-lantai", "Lantai", [["", "Semua lantai"]].concat(daftarLantai.map(function (x) { return [x, x === "-" ? "(tanpa lantai)" : x]; })), f.lantai, function (v) { f.lantai = v; }),
      ringkasan ? null : pilih("kj-jenis", "Keterangan", [["", "Semua"], ["ZONA", "Zona terlewat"], ["LANTAI", "Lantai tidak dipatroli"]], f.jenis, function (v) { f.jenis = v; }),
      ringkasan ? null : h("div", { class: "kj-medan" }, h("label", { for: "kj-cari", text: "Cari" }), cari),
      h("label", { class: "tl-cek" }, cek, "Termasuk sesi yang masih berjalan"),
      h("div", { style: { marginLeft: "auto" } }, h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Unduh tabel ini (Excel)", onclick: function () { var x = hitungDetail(d); eksporDaftar(ringkasan ? x.sesiF : x.barisF, ringkasan); } }))));
    kotak.appendChild(S.isiEl);
    isiDetailKe(kotak, S.isiEl, d);
    return kotak;
  }

  function hitungDetail(d) {
    var f = S.f;
    var lolos = function (x) { return f.berjalan || !x.berjalan; };
    return {
      sesiF: d.sesi.filter(lolos),
      barisF: d.baris.filter(function (x) {
        return lolos(x) && (!f.lantai || (f.lantai === "-" ? !x.lantai : x.lantai === f.lantai)) && (!f.jenis || x.jenis === f.jenis) &&
          (!f.cari || x.zona.toLowerCase().indexOf(f.cari.toLowerCase()) >= 0);
      })
    };
  }

  function isiDetail() { if (S.isiEl && S.data) isiDetailKe(null, S.isiEl, S.data); }

  function isiDetailKe(kotak, el, d) {
    while (el.firstChild) el.removeChild(el.firstChild);
    var x = hitungDetail(d), ringkasan = S.tab === "ringkasan", daftar = ringkasan ? x.sesiF : x.barisF;
    var total = daftar.length, halaman = Math.max(1, Math.ceil(total / PER_HALAMAN));
    if (S.halaman > halaman) S.halaman = halaman;
    var mulai = (S.halaman - 1) * PER_HALAMAN;
    el.appendChild(h("div", { class: "tl-ringkas" },
      h("span", null, h("b", { class: "tl-bad", text: String(x.barisF.length) }), " zona terlewat"),
      h("span", null, h("b", { text: String(x.sesiF.length) }), " sesi"),
      h("span", null, h("b", { text: String(x.sesiF.filter(function (s) { return !s.terlewat && !s.tanpaLantai; }).length) }), " sesi lengkap")));
    if (!total) {
      el.appendChild(h("div", { class: "kosong-tabel", text: ringkasan || !x.sesiF.length ? "Belum ada sesi pada rentang dan shift ini." : "Tidak ada zona terlewat untuk filter ini. Semua zona dipatroli pada sesinya." }));
      return;
    }
    var tbody = h("tbody"), kolom;
    if (ringkasan) {
      kolom = ["Tanggal", "Shift", "Sesi", "Jam sesi", "Dipatroli", "Terlewat", "Lantai tanpa patroli", "Status"];
      daftar.slice(mulai, mulai + PER_HALAMAN).forEach(function (s) {
        var pr = s.zonaTotal ? Math.round(s.sudah / s.zonaTotal * 100) : 0;
        tbody.appendChild(h("tr", null, h("td", { text: fmtTgl(s.tgl) }), h("td", { text: s.shift }), h("td", { text: s.ke + " dari " + s.total }), h("td", { text: jamTitik(s.jam) }),
          h("td", null, s.sudah + " / " + s.zonaTotal + " (" + pr + "%)", h("span", { class: "tl-bar" }, h("i", { style: { width: pr + "%" } }))),
          h("td", { text: s.terlewat ? s.terlewat + " zona" : "-" }),
          h("td", { text: s.tanpaLantai ? s.lantaiKosong + " lantai (" + s.tanpaLantai + " zona)" : "-" }),
          h("td", null, s.berjalan ? lencana("Berjalan", "l-proses") : (s.terlewat || s.tanpaLantai ? lencana("Ada yang terlewat", "l-bad") : lencana("Lengkap", "l-ok")))));
      });
    } else {
      kolom = ["Tanggal", "Shift", "Sesi", "Jam sesi", "Lantai", "Zona", "Keterangan"];
      daftar.slice(mulai, mulai + PER_HALAMAN).forEach(function (b) {
        tbody.appendChild(h("tr", null, h("td", { text: fmtTgl(b.tgl) }), h("td", { text: b.shift }), h("td", { text: b.ke + " dari " + b.total }), h("td", { text: jamTitik(b.jam) }),
          h("td", { text: b.lantai || "-" }), h("td", { text: b.zona }),
          h("td", null, b.jenis === "ZONA" ? lencana("Zona terlewat", "l-bad") : lencana("Lantai tidak dipatroli", "l-warn"), b.berjalan ? " " : null, b.berjalan ? lencana("Sesi berjalan", "l-proses") : null)));
      });
    }
    el.appendChild(h("table", null, h("thead", null, h("tr", null, kolom.map(function (k) { return h("th", { text: k }); }))), tbody));
    el.appendChild(h("div", { class: "halaman" },
      h("span", { text: "Menampilkan " + (mulai + 1) + "-" + Math.min(total, mulai + PER_HALAMAN) + " dari " + total }),
      h("div", { class: "grup", style: { alignItems: "center" } },
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Sebelumnya", disabled: S.halaman <= 1, onclick: function () { S.halaman--; isiDetail(); } }),
        h("span", { text: S.halaman + " / " + halaman }),
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Berikutnya", disabled: S.halaman >= halaman, onclick: function () { S.halaman++; isiDetail(); } }))));
  }

  function tampil(wadah) {
    S.tampil = true;
    if (S.preset) { var r = rentangPreset(S.preset); S.dari = r[0]; S.sampai = r[1]; }
    else if (!S.dari) { var r2 = rentangPreset("7"); S.dari = r2[0]; S.sampai = r2[1]; S.preset = "7"; }
    S.wadah = h("div", { id: "kinerja-isi" });
    wadah.appendChild(S.wadah);
    render();
  }
  function tinggalkan() { S.tampil = false; S.wadah = null; S.isiEl = null; }

  // Keluar dari akun: buang data supaya tidak terlihat oleh pengguna berikutnya.
  if (DB.saatKeluar) DB.saatKeluar(function () { S.data = null; S.dataKunci = ""; });

  DB.daftar({ id: "kinerja", judul: "Zona tidak dipatroli", grup: "pantau", izin: "semua", tampil: tampil, tinggalkan: tinggalkan });
})();
