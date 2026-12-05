/* laporan.js - halaman Laporan: ringkasan, log patroli, log tenant, rekap tenant hari ini. */
(function () {
  "use strict";
  var DB = window.DB, PC = window.PC, h = PC.h, $ = DB.$;
  var PER_HALAMAN = 15;

  var S = {
    hariIni: "", patroli: [], tenant: [], master: { tenant: [], zona: [], petugas: 0 },
    tab: "patroli", hanyaTemuan: false, halaman: 1, sudahMuat: false, terlihat: {},
    timer: null, memuat: false, tindak: {}, terbuka: { patroli: [], tenant: [] },
    tlSemua: false, rincianAktif: null, aksiStatus: null, dari: "", sampai: "", cari: "", rentang: "hari", otoDetik: 30, tampil: false
  };
  var STATUS_LABEL = { BARU: "Baru", DITANGANI: "Diproses", SELESAI: "Selesai" };
  var STATUS_KLS = { BARU: "l-baru", DITANGANI: "l-proses", SELESAI: "l-ok" };
  var RANK_TINGKAT = { Tinggi: 0, Sedang: 1, Rendah: 2 };
  var RANK_STATUS = { BARU: 0, DITANGANI: 1 };
  var LABEL_FLAG = {
    WAKTU_TIDAK_SINKRON: "Jam foto tidak sinkron dengan server",
    DI_LUAR_AREA: "Di luar area mall",
    GPS_TIDAK_ADA: "Tanpa GPS",
    AKURASI_RENDAH: "GPS kurang akurat",
    FOTO_DARI_BERKAS: "Foto bukan dari kamera langsung",
    KIRIM_TERTUNDA: "Dikirim setelah offline",
    JAM_PERANGKAT: "Jam dari perangkat",
    ULANG_HARI_INI: "Laporan ulang hari ini",
    ZONA_QR: "Zona dipilih lewat QR di lokasi",
    ZONA_MANUAL: "Zona dipilih manual dari daftar (tanpa scan QR)",
    ISI_TERLALU_CEPAT: "Checklist diisi sangat cepat, periksa kemungkinan asal tandai"
  };
  var FLAG_PENTING = { WAKTU_TIDAK_SINKRON: 1, DI_LUAR_AREA: 1, FOTO_DARI_BERKAS: 1 };

  /* ---------------------------------------------------------- util */
  function tglWIB() { return PC.fmtWIB(new Date()).tgl.split("/").reverse().join("-"); }
  function geserHari(tgl, n) {
    var p = tgl.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
  }
  function isTemuan(x) { return /temuan/i.test(x.kondisi || x.hasil || ""); }
  // Foto bersifat privat di Drive: hanya ID yang dipakai, gambar dimuat lewat server dengan token sesi.
  function fotoList(s) {
    return String(s || "").split("|").map(function (u) { return u.trim(); }).map(function (u) {
      var m = u.match(/\/d\/([A-Za-z0-9_-]+)/) || u.match(/[?&]id=([A-Za-z0-9_-]+)/);
      return m ? { id: m[1] } : null;
    }).filter(Boolean);
  }
  var FOTO = { cache: {}, janji: {}, antre: { thumb: [], besar: [] }, timer: null, aktif: 0, MAKS_SERENTAK: 2, GRUP: 6 };
  function ambilFotoPrivat(id, ukuran) {
    var k = ukuran + ":" + id;
    if (FOTO.cache[k]) return Promise.resolve(FOTO.cache[k]);
    if (FOTO.janji[k]) return FOTO.janji[k];
    var p = new Promise(function (ok) { FOTO.antre[ukuran].push({ id: id, ok: ok, k: k }); });
    FOTO.janji[k] = p;
    if (!FOTO.timer) FOTO.timer = setTimeout(function () { FOTO.timer = null; jalankanFoto(); }, 40);
    return p;
  }
  function jalankanFoto() {
    ["thumb", "besar"].forEach(function (u) {
      while (FOTO.antre[u].length && FOTO.aktif < FOTO.MAKS_SERENTAK) {
        kirimGrupFoto(u, FOTO.antre[u].splice(0, FOTO.GRUP));
      }
    });
  }
  function kirimGrupFoto(ukuran, grup) {
    FOTO.aktif++;
    DB.panggil("ambilFoto", { ids: grup.map(function (g) { return g.id; }), ukuran: ukuran }, 90000).then(function (r) {
      grup.forEach(function (g) {
        var d = r && r.status === "SUCCESS" && r.foto ? r.foto[g.id] : null;
        if (d) FOTO.cache[g.k] = d;
        delete FOTO.janji[g.k];
        g.ok(d || "");
      });
    }).catch(function () {
      grup.forEach(function (g) { delete FOTO.janji[g.k]; g.ok(""); });
    }).then(function () { FOTO.aktif--; jalankanFoto(); });
  }
  // Pasang gambar ke <img>; dimuat saat mulai terlihat supaya satu halaman tabel tidak memuat semuanya sekaligus.
  function pasangFoto(img, id, ukuran) {
    img.classList.add("memuat");
    function muat() {
      ambilFotoPrivat(id, ukuran).then(function (d) {
        if (d) { img.src = d; img.classList.remove("memuat"); }
        else { img.classList.remove("memuat"); img.classList.add("gagal"); img.alt = "Foto tidak tersedia"; }
      });
    }
    if (!("IntersectionObserver" in window)) { muat(); return img; }
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); muat(); }
    }, { rootMargin: "120px" });
    io.observe(img);
    return img;
  }
  function flags(s) { return String(s || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean); }
  function lencana(teks, kls) { return h("span", { class: "lencana " + kls, text: teks }); }
  function lencanaTingkat(t) {
    if (!t || t === "-") return h("span", { class: "oleh", text: "-" });
    return lencana(t, { Tinggi: "l-tinggi", Sedang: "l-sedang", Rendah: "l-rendah" }[t] || "l-abu");
  }
  function lencanaFlag(arr) {
    var penting = arr.filter(function (f) { return FLAG_PENTING[f]; });
    if (!arr.length) return h("span", { class: "oleh", text: "-" });
    return h("span", { class: "lencana " + (penting.length ? "l-warn" : "l-abu"),
      title: arr.map(function (f) { return LABEL_FLAG[f] || f; }).join("\n"), text: arr.length + " catatan" });
  }
  function peta(lat, lng) {
    var a = parseFloat(lat), b = parseFloat(lng);
    return isFinite(a) && isFinite(b) ? "https://www.google.com/maps?q=" + a + "," + b : "";
  }
  function epoch(ts) {
    var m = String(ts || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/);
    return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4] - 7, +m[5], +m[6]) : 0;
  }
  function umur(ts) {
    var e = epoch(ts);
    if (!e) return "-";
    var d = Math.max(0, Math.round((Date.now() - e) / 1000));
    if (d < 3600) return Math.max(1, Math.round(d / 60)) + " menit lalu";
    if (d < 86400) return Math.floor(d / 3600) + " jam lalu";
    return Math.floor(d / 86400) + " hari lalu";
  }
  function statusTL(x) {
    if (!x.id) return "";
    var t = S.tindak[x.id];
    return t && t.status ? t.status : "BARU";
  }
  function bisaUbah() { return !!(DB.S.user && DB.S.user.bisaUbah); }
  function lencanaStatus(st) { return lencana(STATUS_LABEL[st], STATUS_KLS[st]); }
  function semuaTerbuka() {
    var a = (S.terbuka.patroli || []).map(function (x) { return { x: x, jenis: "patroli" }; })
      .concat((S.terbuka.tenant || []).map(function (x) { return { x: x, jenis: "tenant" }; }));
    return a.filter(function (o) { return statusTL(o.x) && statusTL(o.x) !== "SELESAI"; })
      .sort(function (p, q) {
        var rp = RANK_TINGKAT[p.x.tingkat] === undefined ? 3 : RANK_TINGKAT[p.x.tingkat];
        var rq = RANK_TINGKAT[q.x.tingkat] === undefined ? 3 : RANK_TINGKAT[q.x.tingkat];
        return rp - rq || RANK_STATUS[statusTL(p.x)] - RANK_STATUS[statusTL(q.x)] || epoch(q.x.ts) - epoch(p.x.ts);
      });
  }
  function dalamRentang(x) { return x.tgl >= S.dari && x.tgl <= S.sampai; }
  function cocokCari(vals) {
    var q = S.cari.toLowerCase().trim();
    return !q || vals.join(" ").toLowerCase().indexOf(q) >= 0;
  }
  function dataPatroli() {
    return S.patroli.filter(function (x) {
      return dalamRentang(x) && (!S.hanyaTemuan || isTemuan(x)) && cocokCari([x.nama, x.zona, x.kondisi, x.catatan, x.tingkat, x.flag]);
    });
  }
  function dataTenant() {
    return S.tenant.filter(function (x) {
      return dalamRentang(x) && (!S.hanyaTemuan || isTemuan(x)) &&
        cocokCari([x.tenant, x.petugas, x.kategori, x.hasil, x.ringkasan, x.catatan, x.tingkat, x.flag]);
    });
  }

  function kunciBaris(x) { return x.id || (x.ts + "|" + (x.nama || x.petugas) + "|" + (x.zona || x.tenant)); }
  function deteksiBaru(semua) {
    var baru = [];
    semua.forEach(function (x) {
      var k = kunciBaris(x);
      if (!S.terlihat[k]) { S.terlihat[k] = 1; if (S.sudahMuat && isTemuan(x)) baru.push(x); }
    });
    S.sudahMuat = true;
    if (baru.length) {
      var x = baru[0];
      PC.toast("Temuan baru: " + (x.zona || x.tenant) + (x.tingkat && x.tingkat !== "-" ? " (" + x.tingkat + ")" : ""), "bad");
    }
  }

  /* ---------------------------------------------------------- data */
  function setRentang(jenis) {
    var hari = tglWIB(), awal = hari;
    if (jenis === "7") awal = geserHari(hari, -6);
    else if (jenis === "90") awal = geserHari(hari, -89);
    else if (jenis === "bulan") awal = hari.slice(0, 8) + "01";
    S.rentang = jenis; S.dari = awal; S.sampai = hari;
  }

  function muatData(latar) {
    if (S.memuat || !DB.S.token) return;
    S.memuat = true;
    var st = $("status-muat");
    if (!latar && st) st.textContent = "Memuat...";
    var hari = tglWIB();
    var dari = S.dari < hari ? S.dari : hari;
    var sampai = S.sampai > hari ? S.sampai : hari;
    // Muat pertama: tampilkan data terakhir dari tab ini dulu (instan), lalu perbarui dari server.
    if (!S.hariIni) {
      var kc = bacaCacheData();
      if (kc && kc.dari === dari && kc.sampai === sampai) { terapkan(kc.r, true); if (S.tampil) render(); if (st) st.textContent = "Memperbarui..."; }
    }
    DB.panggil("ambilData", { dari: dari, sampai: sampai }, 60000, !!S.hariIni).then(function (r) {
      var st2 = $("status-muat");
      if (r.status !== "SUCCESS") { if (st2 && r.kode !== "SESI") st2.textContent = r.message || "Gagal memuat."; return; }
      S.terakhir = Date.now();
      simpanCacheData(dari, sampai, r);
      terapkan(r, false);
      if (S.tampil) render();
    }).then(function () { S.memuat = false; if (S.tampil && $("status-muat")) $("status-muat").textContent = ""; });
  }

  var KUNCI_CACHE = "dp_data_cache";
  function bacaCacheData() { try { return JSON.parse(sessionStorage.getItem(KUNCI_CACHE)); } catch (e) { return null; } }
  function simpanCacheData(dari, sampai, r) {
    try {
      var teks = JSON.stringify({ dari: dari, sampai: sampai, r: r });
      if (teks.length < 2500000) sessionStorage.setItem(KUNCI_CACHE, teks); else sessionStorage.removeItem(KUNCI_CACHE);
    } catch (e) { /* abaikan */ }
  }

  function terapkan(r, daricache) {
    {
      S.hariIni = r.hariIni; S.patroli = r.patroli; S.tenant = r.tenant; S.master = r.master;
      S.tindak = r.tindak || {}; S.terbuka = r.terbuka || { patroli: [], tenant: [] };
      S.tren = r.tren || [];
      DB.data = { hariIni: r.hariIni, cakupan: r.cakupan, tren: r.tren || [], pengaturan: r.pengaturan, terbuka: S.terbuka,
        tindak: S.tindak, patroli: r.patroli, tenant: r.tenant, master: r.master, waktu: Date.now() };
      if (r.user) { DB.S.user = r.user; DB.simpanSesi(); }
      if (!daricache) deteksiBaru(r.patroli.concat(r.tenant));
      if (!daricache) DB.info("Diperbarui " + PC.fmtWIB(new Date()).jam + " WIB");
      DB.umumkanData();
    }
  }

  // lewatBila20: dipakai saat pindah menu kembali ke Laporan. Data yang baru dimuat < 20 detik lalu dipakai langsung.
  function atur(lewatBila20) {
    clearInterval(S.timer);
    if (S.otoDetik > 0) S.timer = setInterval(function () { if (!document.hidden) muatData(true); }, S.otoDetik * 1000);
    if (lewatBila20 && S.hariIni && S.terakhir && Date.now() - S.terakhir < 20000) return;
    muatData(false);
  }

  /* ---------------------------------------------------------- kerangka halaman */
  function tampil(wadah) {
    S.tampil = true;
    if (!S.dari) setRentang("hari");
    function rentangBtn(id, teks) {
      return h("button", { type: "button", class: "btn btn-pilih", "data-rentang": id, text: teks,
        "aria-pressed": S.rentang === id ? "true" : "false",
        onclick: function () { setRentang(id); $("dari").value = S.dari; $("sampai").value = S.sampai; segarRentang(); S.halaman = 1; muatData(false); } });
    }
    function segarRentang() {
      Array.prototype.forEach.call(document.querySelectorAll("[data-rentang]"), function (b) {
        b.setAttribute("aria-pressed", b.getAttribute("data-rentang") === S.rentang ? "true" : "false");
      });
    }
    var inDari = h("input", { id: "dari", type: "date", class: "input" });
    var inSampai = h("input", { id: "sampai", type: "date", class: "input" });
    inDari.value = S.dari; inSampai.value = S.sampai;
    [inDari, inSampai].forEach(function (el) {
      el.addEventListener("change", function () {
        S.dari = inDari.value || S.dari; S.sampai = inSampai.value || S.sampai; S.rentang = "";
        segarRentang(); S.halaman = 1; muatData(false);
      });
    });
    var cari = h("input", { id: "cari", type: "search", class: "input", placeholder: "Nama, zona, tenant, temuan", style: { width: "100%" } });
    cari.value = S.cari;
    cari.addEventListener("input", function () { S.cari = cari.value; S.halaman = 1; render(); });
    var oto = h("select", { id: "oto", class: "input", "aria-label": "Muat ulang otomatis" },
      [["0", "Manual"], ["15", "15 detik"], ["30", "30 detik"], ["60", "1 menit"], ["300", "5 menit"]].map(function (p) {
        return h("option", { value: p[0], text: p[1], selected: String(S.otoDetik) === p[0] });
      }));
    oto.addEventListener("change", function () { S.otoDetik = parseInt(oto.value, 10) || 0; atur(); });

    var btnTemuan = h("button", { type: "button", class: "btn btn-pilih bahaya", id: "btn-temuan", text: "Temuan",
      "aria-pressed": S.hanyaTemuan ? "true" : "false",
      onclick: function () { S.hanyaTemuan = !S.hanyaTemuan; btnTemuan.setAttribute("aria-pressed", S.hanyaTemuan ? "true" : "false"); S.halaman = 1; render(); } });
    wadah.appendChild(h("div", { class: "filter" },
      h("div", { class: "grup" }, h("div", null, h("label", { for: "dari", text: "Dari" }), inDari), h("div", null, h("label", { for: "sampai", text: "Sampai" }), inSampai)),
      h("div", { class: "grup" }, rentangBtn("hari", "Hari ini"), rentangBtn("7", "7 hari"), rentangBtn("bulan", "Bulan ini"), rentangBtn("90", "90 hari")),
      h("div", { style: { flex: "1", minWidth: "200px", maxWidth: "340px" } }, h("label", { for: "cari", text: "Cari" }), cari),
      h("div", null, h("label", { for: "oto", text: "Otomatis" }), oto),
      h("div", { class: "grup" }, btnTemuan,
        h("button", { type: "button", class: "btn btn-utama btn-pilih", id: "btn-segarkan", text: "Muat ulang", onclick: function () { muatData(false); } })),
      h("span", { class: "status-muat", id: "status-muat" })));
    wadah.appendChild(h("div", { class: "ringkas", id: "ringkas" }));
    wadah.appendChild(h("section", { class: "panel" }, h("h2", { text: "14 hari terakhir" }), h("div", { class: "panel-isi", id: "tren" })));
    wadah.appendChild(h("div", { class: "dua-kolom" },
      h("div", { class: "panel" }, h("h2", { text: "Sesuai vs temuan" }), h("div", { class: "panel-isi", id: "donat" })),
      h("div", { class: "panel" }, h("h2", { text: "Temuan terbanyak" }), h("div", { class: "panel-isi", id: "top" }))));
    function tabBtn(id, teks, n) {
      return h("button", { type: "button", role: "tab", id: "tab-" + id, "data-tab": id, "aria-selected": "false",
        onclick: function () {
          S.tab = id; S.halaman = 1; renderPanel();
          // Tab Zona terlewat berisi filter dan tabel lebar: geser halaman agar tab ini langsung terlihat.
          if (id === "terlewat") { var tb = $("tab"); if (tb && tb.scrollIntoView) tb.scrollIntoView({ block: "start", behavior: "smooth" }); }
        } }, teks, n ? h("span", { class: "n", id: n, text: "0" }) : null);
    }
    wadah.appendChild(h("div", { class: "tab", role: "tablist", id: "tab" },
      tabBtn("patroli", "Patroli", "n-patroli"), tabBtn("tenant", "Checklist tenant", "n-tenant"), tabBtn("rekap", "Rekap hari ini"), tabBtn("terlewat", "Zona terlewat")));
    wadah.appendChild(h("div", { class: "tabel-wrap", id: "panel" }));

    if (S.hariIni) render();
    atur(true);
  }

  // Pemuatan data jalan terus di latar selama sesi (untuk lonceng notifikasi dan halaman Cakupan).
  DB.saatMulaiApp = function () { if (!S.dari) setRentang("hari"); atur(); };
  DB.muatUlang = function () { muatData(true); };

  function tinggalkan() {
    S.tampil = false;
    DB.tutupLapisan();
    S.rincianAktif = null;
  }
  DB.setelahKeluar = function () {
    clearInterval(S.timer); S.tampil = false; S.sudahMuat = false; S.terakhir = 0; S.terlihat = {};
    S.tren = [];
    S.patroli = []; S.tenant = []; S.tindak = {}; S.terbuka = { patroli: [], tenant: [] }; S.hariIni = ""; S.tl = tlBaru();
    DB.lencana = {};
  };

  /* ---------------------------------------------------------- render */
  function render() {
    if (!$("ringkas")) return;
    renderRingkas();
    renderTren();
    renderGrafik();
    renderPanel();
  }

  function renderRingkas() {
    var p = dataPatroli(), t = dataTenant();
    var tp = p.filter(isTemuan).length, tt = t.filter(isTemuan).length;
    var total = S.master.tenant.filter(function (x) { return x.aktif !== false; }).length || S.master.tenant.length;
    function hariIni(kat) {
      var set = {};
      S.tenant.forEach(function (x) { if (x.tgl === S.hariIni && x.kategori === kat) set[x.tenant] = 1; });
      return Object.keys(set).length;
    }
    var buka = hariIni("BUKA"), tutup = hariIni("TUTUP");
    function sel(angka, ket, kls, persen) {
      return h("div", { class: kls || "" },
        h("div", { class: "angka" }, angka),
        h("div", { class: "ket", text: ket }),
        persen === undefined ? null : h("div", { class: "bar-mini " + (kls || "") }, h("i", { style: { width: Math.min(100, persen) + "%" } })));
    }
    var w = $("ringkas");
    PC.kosongkan(w);
    w.appendChild(sel(String(p.length), "Laporan patroli"));
    w.appendChild(sel([String(buka), h("small", { text: " / " + total })], "Tenant buka", "buka", total ? Math.round(buka * 100 / total) : 0));
    w.appendChild(sel([String(tutup), h("small", { text: " / " + total })], "Tenant tutup", "", total ? Math.round(tutup * 100 / total) : 0));
    var np = $("n-patroli"), nt = $("n-tenant");
    if (np) { np.textContent = p.length; np.className = "n" + (tp ? " bad" : ""); }
    if (nt) { nt.textContent = t.length; nt.className = "n" + (tt ? " bad" : ""); }
  }

  function kontrolStatus(x, jenis) {
    if (!bisaUbah() || !x.id) return null;
    var st = statusTL(x);
    function tombol(label, baru, kls) {
      return h("button", { type: "button", class: "btn btn-kecil " + (kls || ""), text: label,
        onclick: function (e) { e.stopPropagation(); bukaStatus(x, jenis, baru); } });
    }
    if (st === "BARU") return [tombol("Proses", "DITANGANI"), tombol("Selesai", "SELESAI", "btn-utama")];
    if (st === "DITANGANI") return [tombol("Selesai", "SELESAI", "btn-utama")];
    return [tombol("Buka kembali", "BARU")];
  }

  /* ---------------------------------------------------------- ubah status temuan */
  var dlgS = $("dlg-status");
  function bukaStatus(x, jenis, baru) {
    S.aksiStatus = { x: x, jenis: jenis, baru: baru };
    $("st-judul").textContent = { DITANGANI: "Tandai sedang diproses", SELESAI: "Tandai selesai", BARU: "Buka kembali temuan" }[baru];
    $("st-info").textContent = (jenis === "patroli" ? x.zona : x.tenant) + ", " + x.ts;
    $("st-label").textContent = baru === "SELESAI" ? "Tindakan yang dilakukan (wajib)"
      : (baru === "DITANGANI" ? "Catatan, misalnya siapa yang memproses (opsional)" : "Alasan dibuka kembali (opsional)");
    $("st-catatan").value = "";
    $("g-status").hidden = true;
    if (dlgS.showModal) dlgS.showModal(); else dlgS.setAttribute("open", "");
    $("st-catatan").focus();
  }
  $("st-batal").addEventListener("click", function () { dlgS.close(); });
  $("form-status").addEventListener("submit", function (e) {
    e.preventDefault();
    var a = S.aksiStatus;
    if (!a) return;
    var cat = $("st-catatan").value.trim(), g = $("g-status"), btn = $("st-simpan");
    if (a.baru === "SELESAI" && cat.length < 3) { g.textContent = "Tuliskan tindakan yang dilakukan."; g.hidden = false; return; }
    btn.disabled = true;
    DB.panggil("ubahStatus", { id: a.x.id, jenis: a.jenis.toUpperCase(), status: a.baru, catatan: cat }, 30000).then(function (r) {
      if (r.status === "SUCCESS") {
        S.tindak[r.tindak.id] = r.tindak;
        dlgS.close();
        PC.toast("Status diperbarui: " + STATUS_LABEL[r.tindak.status] + ".", "ok");
        render();
        if (S.rincianAktif) rincian(S.rincianAktif.x, S.rincianAktif.jenis);
        muatData(true);
      } else if (r.kode !== "SESI") {
        g.textContent = r.message || "Gagal menyimpan status."; g.hidden = false;
      }
    }).then(function () { btn.disabled = false; });
  });

  /* ---------------------------------------------------------- tren 14 hari
     Dibuat mudah dibaca: tiga angka ringkas (7 hari terakhir dibanding 7 hari sebelumnya),
     lalu satu grafik batang per hari. Tinggi batang = jumlah laporan; hijau = sesuai, merah = temuan. */
  var HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  function namaHari(tgl) { var p = tgl.split("-"); return HARI[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()]; }
  function jumlahLap(x) { return (x.patroli || 0) + (x.tenant || 0); }
  function jumlah(arr, f) { return arr.reduce(function (a, x) { return a + f(x); }, 0); }
  function perubahan(skr, lalu, naikBaik) {
    if (!lalu && !skr) return { teks: "sama dengan minggu lalu", kelas: "" };
    if (!lalu) return { teks: "belum ada data minggu lalu", kelas: "" };
    var pct = Math.round((skr - lalu) * 100 / lalu);
    if (!pct) return { teks: "sama seperti minggu lalu", kelas: "" };
    var naik = pct > 0, baik = naik === naikBaik;
    return { teks: (naik ? "naik " : "turun ") + Math.abs(pct) + "% vs minggu lalu", kelas: baik ? "baik" : "buruk" };
  }
  function renderTren() {
    var w = $("tren");
    if (!w) return;
    PC.kosongkan(w);
    var d = S.tren || [];
    var total = jumlah(d, jumlahLap);
    if (!d.length || !total) { w.appendChild(h("div", { class: "kosong-info", text: "Belum ada laporan dalam 14 hari terakhir." })); return; }
    var lalu = d.slice(0, Math.max(0, d.length - 7)), skr = d.slice(-7);
    var lapS = jumlah(skr, jumlahLap), lapL = jumlah(lalu, jumlahLap);
    var temS = jumlah(skr, function (x) { return x.temuan || 0; }), temL = jumlah(lalu, function (x) { return x.temuan || 0; });
    var sesuaiPct = lapS ? Math.round((lapS - temS) * 100 / lapS) : 0;
    function kartu(judul, nilai, ket) {
      return h("div", { class: "tren-kartu" }, h("div", { class: "tk-judul", text: judul }), h("div", { class: "tk-nilai", text: nilai }),
        h("div", { class: "tk-ket " + (ket.kelas || ""), text: ket.teks }));
    }
    w.appendChild(h("div", { class: "tren-kartu-baris" },
      kartu("Laporan, 7 hari", String(lapS), perubahan(lapS, lapL, true)),
      kartu("Temuan, 7 hari", String(temS), perubahan(temS, temL, false)),
      kartu("Sesuai", sesuaiPct + "%", { teks: lapS ? (lapS - temS) + " dari " + lapS + " tanpa temuan" : "belum ada laporan", kelas: sesuaiPct >= 90 ? "baik" : (sesuaiPct >= 75 ? "" : "buruk") })));

    var maks = Math.max.apply(null, d.map(jumlahLap).concat([1]));
    var kolom = h("div", { class: "tren-kolom" });
    var hariIni = d[d.length - 1].tgl, terburuk = null;
    d.forEach(function (x) { if ((x.temuan || 0) > 0 && (!terburuk || x.temuan > terburuk.temuan)) terburuk = x; });
    d.forEach(function (x) {
      var n = jumlahLap(x), tem = Math.min(x.temuan || 0, n), ok = n - tem;
      var tgl = x.tgl.slice(8, 10) + "/" + x.tgl.slice(5, 7);
      var batang = h("div", { class: "tren-batang" });
      if (n) {
        batang.style.height = Math.max(6, Math.round(n * 100 / maks)) + "%";
        if (ok) { var a1 = h("div", { class: "tb-ok" }); a1.style.flexGrow = String(ok); batang.appendChild(a1); }
        if (tem) { var a2 = h("div", { class: "tb-temuan" }); a2.style.flexGrow = String(tem); batang.appendChild(a2); }
      } else batang.classList.add("kosong");
      kolom.appendChild(h("div", { class: "tren-hari" + (x.tgl === hariIni ? " ini" : "") + (namaHari(x.tgl) === "Min" ? " libur" : ""),
        title: namaHari(x.tgl) + " " + tgl + ": " + n + " laporan (" + x.patroli + " patroli, " + x.tenant + " tenant), " + tem + " temuan" },
        h("div", { class: "tren-angka", text: n ? String(n) : "\u2013" }),
        h("div", { class: "tren-area" }, batang),
        h("div", { class: "tren-tgl" }, h("b", { text: namaHari(x.tgl) }), h("span", { text: x.tgl.slice(8, 10) }))));
    });
    w.appendChild(kolom);
    w.appendChild(h("div", { class: "legenda tren-legenda" },
      h("div", null, h("i", { style: { background: "#3AC47D" } }), "Sesuai"),
      h("div", null, h("i", { style: { background: "#D92550" } }), "Temuan"),
      terburuk ? h("div", { class: "tren-catatan", text: "Terbanyak: " + namaHari(terburuk.tgl) + " " + terburuk.tgl.slice(8, 10) + "/" + terburuk.tgl.slice(5, 7) + " (" + terburuk.temuan + ")" })
        : h("div", { class: "tren-catatan", text: "Tidak ada temuan" })));
  }

  /* ---------------------------------------------------------- grafik */
  function renderGrafik() {
    var semua = dataPatroli().map(function (x) { return { t: isTemuan(x), lok: x.zona }; })
      .concat(dataTenant().map(function (x) { return { t: isTemuan(x), lok: x.tenant }; }));
    var temuan = semua.filter(function (x) { return x.t; }), aman = semua.length - temuan.length;
    var d = $("donat"); PC.kosongkan(d);
    if (!semua.length) d.appendChild(h("div", { class: "kosong-info", text: "Belum ada data pada periode ini." }));
    else {
      var pa = Math.round(aman * 360 / semua.length);
      d.appendChild(h("div", { class: "donat-wrap" },
        h("div", { class: "donat", role: "img", "aria-label": aman + " sesuai, " + temuan.length + " temuan",
          style: { background: "conic-gradient(#3AC47D 0 " + pa + "deg, #D92550 " + pa + "deg 360deg)" } }),
        h("div", { class: "legenda" },
          h("div", null, h("i", { style: { background: "#3AC47D" } }), "Sesuai: " + aman),
          h("div", null, h("i", { style: { background: "#D92550" } }), "Temuan: " + temuan.length))));
    }
    var hitung = {};
    temuan.forEach(function (x) { hitung[x.lok] = (hitung[x.lok] || 0) + 1; });
    var urut = Object.keys(hitung).map(function (k) { return { k: k, n: hitung[k] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
    var t = $("top"); PC.kosongkan(t);
    if (!urut.length) { t.appendChild(h("div", { class: "kosong-info", text: "Tidak ada temuan pada periode ini." })); return; }
    var maks = urut[0].n;
    urut.forEach(function (u) {
      t.appendChild(h("div", { class: "baris-bar" },
        h("div", { class: "nama", title: u.k, text: u.k }),
        h("div", null, h("div", { class: "batang", style: { width: Math.max(6, Math.round(u.n * 100 / maks)) + "%" } })),
        h("div", { class: "n", text: u.n })));
    });
  }

  /* ---------------------------------------------------------- tabel */
  function celTL(x) {
    var st = isTemuan(x) ? statusTL(x) : "";
    return h("td", null, st ? lencanaStatus(st) : h("span", { class: "oleh", text: "-" }));
  }

  function renderPanel() {
    Array.prototype.forEach.call(document.querySelectorAll("#tab button"), function (b) {
      b.setAttribute("aria-selected", b.getAttribute("data-tab") === S.tab ? "true" : "false");
    });
    var panel = $("panel");
    if (!panel) return;
    PC.kosongkan(panel);
    if (S.tab === "rekap") { panel.appendChild(buatRekap()); return; }
    if (S.tab === "terlewat") { panel.appendChild(buatTerlewat()); return; }
    var baris = S.tab === "patroli" ? dataPatroli() : dataTenant();
    var total = baris.length, halaman = Math.max(1, Math.ceil(total / PER_HALAMAN));
    if (S.halaman > halaman) S.halaman = halaman;
    var mulai = (S.halaman - 1) * PER_HALAMAN, potong = baris.slice(mulai, mulai + PER_HALAMAN);

    panel.appendChild(h("div", { class: "tools" }, h("span", { text: total + " laporan" }),
      h("div", { class: "rapat" }, h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Unduh Excel", onclick: function () { ekspor(baris); } }))));
    if (!total) { panel.appendChild(h("div", { class: "kosong-tabel", text: "Tidak ada laporan untuk filter ini." })); return; }

    var kolom = S.tab === "patroli"
      ? ["Waktu", "Petugas", "Zona", "Kondisi", "Tingkat", "Tindak lanjut", "Temuan", "Foto", "Catatan sistem"]
      : ["Waktu", "Kategori", "Tenant", "Petugas", "Hasil", "Tingkat", "Tindak lanjut", "Temuan", "Foto", "Catatan sistem"];
    var tbody = h("tbody");
    potong.forEach(function (x) {
      var f = fotoList(x.foto), fl = flags(x.flag);
      // Tabel tidak memuat gambar sama sekali (ringan). Foto baru diambil saat laporan diklik dan rincian dibuka.
      var thumb = f.length ? h("span", { class: "foto-jml", title: "Klik baris untuk melihat foto", text: f.length + " foto" })
        : h("span", { class: "oleh", text: "-" });
      var sel;
      if (S.tab === "patroli") {
        sel = [h("td", { class: "waktu", text: x.ts }), h("td", { text: x.nama }), h("td", { text: x.zona }),
          h("td", null, lencana(isTemuan(x) ? "Ada temuan" : "Aman", isTemuan(x) ? "l-bad" : "l-ok")),
          h("td", null, lencanaTingkat(x.tingkat)), celTL(x),
          h("td", { class: "ket", title: x.catatan, text: x.catatan }), h("td", null, thumb), h("td", null, lencanaFlag(fl))];
      } else {
        sel = [h("td", { class: "waktu", text: x.ts }),
          h("td", null, lencana(x.kategori, x.kategori === "BUKA" ? "l-buka" : "l-tutup")),
          h("td", { text: x.tenant }), h("td", { text: x.petugas }),
          h("td", null, lencana(isTemuan(x) ? "Ada temuan" : "Sesuai", isTemuan(x) ? "l-bad" : "l-ok")),
          h("td", null, lencanaTingkat(x.tingkat)), celTL(x),
          h("td", { class: "ket", title: x.ringkasan, text: x.ringkasan }), h("td", null, thumb), h("td", null, lencanaFlag(fl))];
      }
      tbody.appendChild(h("tr", { tabindex: "0", onclick: function () { rincian(x, S.tab); },
        onkeydown: function (e) { if (e.key === "Enter") rincian(x, S.tab); } }, sel));
    });
    panel.appendChild(h("table", null, h("thead", null, h("tr", null, kolom.map(function (k) { return h("th", { text: k }); }))), tbody));
    panel.appendChild(h("div", { class: "halaman" },
      h("span", { text: "Menampilkan " + (mulai + 1) + "-" + (mulai + potong.length) + " dari " + total }),
      h("div", { class: "grup", style: { alignItems: "center" } },
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Sebelumnya", disabled: S.halaman <= 1, onclick: function () { S.halaman--; renderPanel(); } }),
        h("span", { text: S.halaman + " / " + halaman }),
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Berikutnya", disabled: S.halaman >= halaman, onclick: function () { S.halaman++; renderPanel(); } }))));
  }

  /* ---------------------------------------------------------- Zona terlewat */
  // Zona yang TIDAK dipatroli pada sesinya, per tanggal dan shift. Dihitung server (aksi laporanTerlewat) untuk rentang
  // tanggal halaman ini. Sesi = potongan waktu sepanjang lama ronde dalam sebuah shift, sama seperti halaman Cakupan zona.
  var TL_PER_HALAMAN = 20;
  function tlBaru() {
    return { data: null, dari: "", sampai: "", waktu: 0, memuat: false, galat: "", galatUntuk: "", tampilan: "daftar",
      f: { shift: "", lantai: "", jenis: "", berjalan: false, cari: "" } };
  }
  S.tl = tlBaru();

  function fmtTgl(t) { var p = String(t).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : t; }
  function hariRentang() {
    var a = Date.parse(S.dari + "T00:00:00Z"), b = Date.parse(S.sampai + "T00:00:00Z");
    return isFinite(a) && isFinite(b) ? Math.round((b - a) / 86400000) + 1 : 1;
  }
  function renderPanelBila() { if (S.tampil && S.tab === "terlewat" && $("panel")) renderPanel(); }

  function muatTerlewat() {
    var t = S.tl, kunci = S.dari + "|" + S.sampai;
    if (t.memuat || !DB.S.token) return;
    if (hariRentang() > 31) {
      t.data = null; t.galat = "Laporan ini maksimal 31 hari. Persempit tanggal Dari dan Sampai di atas."; t.galatUntuk = kunci;
      renderPanelBila(); return;
    }
    t.galat = ""; t.galatUntuk = ""; t.memuat = true;
    if (!t.data) renderPanelBila();
    var dari = S.dari, sampai = S.sampai;
    DB.panggil("laporanTerlewat", { dari: dari, sampai: sampai }, 90000, !!t.data).then(function (r) {
      t.memuat = false;
      if (r.status !== "SUCCESS") { if (r.kode !== "SESI") { t.galat = r.message || "Gagal memuat laporan."; t.galatUntuk = dari + "|" + sampai; } }
      else { t.data = r; t.dari = dari; t.sampai = sampai; t.waktu = Date.now(); }
      renderPanelBila();
    });
  }

  function opsiPilih(id, label, opsi, nilai, saatUbah) {
    var sel = h("select", { id: id, class: "input" }, opsi.map(function (p) { return h("option", { value: p[0], text: p[1], selected: p[0] === nilai }); }));
    sel.addEventListener("change", function () { saatUbah(sel.value); S.halaman = 1; renderPanel(); });
    return h("div", null, h("label", { for: id, text: label }), sel);
  }

  function eksporTerlewat(daftar, ringkasan) {
    var d = S.tl.data, blob, nama;
    if (ringkasan) {
      blob = Xlsx.buat("Ringkasan sesi",
        [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Total zona", t: "bil" }, { j: "Zona dipatroli", t: "bil" },
         { j: "Zona terlewat", t: "bil" }, { j: "Zona di lantai tanpa patroli", t: "bil" }, { j: "Cakupan", t: "persen" }, { j: "Status sesi", tengah: true }],
        daftar.map(function (x) {
          return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.zonaTotal, x.sudah, x.terlewat, x.tanpaLantai,
            x.zonaTotal ? x.sudah / x.zonaTotal : "", x.berjalan ? "Masih berjalan" : "Selesai"];
        }));
      nama = "ringkasan-sesi_";
    } else {
      blob = Xlsx.buat("Zona terlewat",
        [{ j: "Tanggal", t: "hari" }, { j: "Shift" }, { j: "Sesi", tengah: true }, { j: "Jam sesi", tengah: true }, { j: "Lantai" }, { j: "Zona" },
         { j: "Keterangan" }, { j: "Status sesi", tengah: true }],
        daftar.map(function (x) {
          return [fmtTgl(x.tgl), x.shift, x.ke + " dari " + x.total, x.jam, x.lantai || "(tanpa lantai)", x.zona,
            x.jenis === "ZONA" ? "Zona terlewat" : "Lantai tidak dipatroli", x.berjalan ? "Masih berjalan" : "Selesai"];
        }));
      nama = "zona-terlewat_";
    }
    var a = h("a", { href: URL.createObjectURL(blob), download: "laporan-" + nama + d.dari + "_" + d.sampai + ".xlsx" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function buatTerlewat() {
    var t = S.tl, wadah = h("div"), kunci = S.dari + "|" + S.sampai;
    var sama = !!t.data && t.dari === S.dari && t.sampai === S.sampai;
    var termasukHariIni = S.sampai >= tglWIB();
    if (!t.memuat && t.galatUntuk !== kunci && (!sama || (termasukHariIni && Date.now() - t.waktu > 120000))) setTimeout(muatTerlewat, 0);

    function tombolMuat() {
      return h("button", { type: "button", class: "btn btn-kecil btn-garis", text: t.memuat ? "Memuat..." : "Muat ulang", disabled: t.memuat,
        onclick: function () { t.galatUntuk = ""; muatTerlewat(); } });
    }
    if (!sama) {
      wadah.appendChild(h("div", { class: "tools" }, h("span", { text: t.galat ? "" : "Memuat laporan zona terlewat..." }), h("div", { class: "rapat" }, tombolMuat())));
      wadah.appendChild(h("div", { class: "kosong-tabel", text: t.galat || "Menghitung sesi dan zona. Ini bisa memakan beberapa detik." }));
      return wadah;
    }
    var d = t.data, f = t.f;
    var unik = function (a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return Object.keys(o).sort(function (p, q) { return p.localeCompare(q, "id", { numeric: true }); }); };
    var daftarShift = unik(d.sesi.map(function (x) { return x.shift; }));
    var daftarLantai = unik(d.baris.map(function (x) { return x.lantai || "-"; }));
    var lolos = function (x) { return (!f.shift || x.shift === f.shift) && (f.berjalan || !x.berjalan); };
    var sesiF = d.sesi.filter(lolos);
    var barisF = d.baris.filter(function (x) {
      return lolos(x) && (!f.lantai || (f.lantai === "-" ? !x.lantai : x.lantai === f.lantai)) && (!f.jenis || x.jenis === f.jenis) &&
        (!f.cari || x.zona.toLowerCase().indexOf(f.cari.toLowerCase()) >= 0);
    });
    var ringkasan = t.tampilan === "ringkasan";
    var lengkap = sesiF.filter(function (x) { return !x.terlewat && !x.tanpaLantai; }).length;

    wadah.appendChild(h("div", { class: "tl-info", text: "Daftar zona yang tidak dipatroli pada sesinya. Sesi mengikuti shift dan lama ronde (" + d.jam +
      " jam) seperti di Cakupan zona; semua zona aktif (" + d.zonaAktif + ") dianggap wajib dipatroli sekali per sesi. Tanggal mengikuti rentang di atas." }));
    var cari = h("input", { type: "search", class: "input", placeholder: "Cari zona", "aria-label": "Cari zona", value: f.cari });
    cari.addEventListener("input", function () { f.cari = cari.value; S.halaman = 1; renderPanel(); var el = $("tl-cari"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
    cari.id = "tl-cari";
    var cek = h("input", { type: "checkbox", checked: f.berjalan });
    cek.addEventListener("change", function () { f.berjalan = cek.checked; S.halaman = 1; renderPanel(); });
    var seg = function (id, teks) {
      return h("button", { type: "button", class: "btn btn-kecil " + (t.tampilan === id ? "btn-utama" : "btn-garis"), text: teks, "aria-pressed": String(t.tampilan === id),
        onclick: function () { t.tampilan = id; S.halaman = 1; renderPanel(); } });
    };
    wadah.appendChild(h("div", { class: "tl-filter" },
      opsiPilih("tl-shift", "Shift", [["", "Semua shift"]].concat(daftarShift.map(function (x) { return [x, x]; })), f.shift, function (v) { f.shift = v; }),
      ringkasan ? null : opsiPilih("tl-lantai", "Lantai", [["", "Semua lantai"]].concat(daftarLantai.map(function (x) { return [x, x === "-" ? "(tanpa lantai)" : x]; })), f.lantai, function (v) { f.lantai = v; }),
      ringkasan ? null : opsiPilih("tl-jenis", "Keterangan", [["", "Semua"], ["ZONA", "Zona terlewat"], ["LANTAI", "Lantai tidak dipatroli"]], f.jenis, function (v) { f.jenis = v; }),
      ringkasan ? null : h("div", null, h("label", { for: "tl-cari", text: "Cari" }), cari),
      h("label", { class: "tl-cek" }, cek, "Termasuk sesi yang masih berjalan"),
      h("div", { class: "grup" }, seg("daftar", "Daftar zona"), seg("ringkasan", "Ringkasan sesi")),
      h("div", { class: "rapat", style: { marginLeft: "auto", display: "flex", gap: "8px" } }, tombolMuat(),
        h("button", { type: "button", class: "btn btn-kecil btn-utama", text: "Unduh Excel", onclick: function () { eksporTerlewat(ringkasan ? sesiF : barisF, ringkasan); } }))));
    wadah.appendChild(h("div", { class: "tl-ringkas" },
      h("span", null, h("b", { class: "tl-bad", text: String(barisF.length) }), " zona terlewat"),
      h("span", null, h("b", { text: String(sesiF.length) }), " sesi diperiksa"),
      h("span", null, h("b", { text: String(lengkap) }), " sesi lengkap"),
      h("span", { class: "oleh", text: "Diperbarui " + PC.fmtWIB(new Date(t.waktu)).jam.slice(0, 5) + " WIB" })));
    if (d.terpotong) wadah.appendChild(h("div", { class: "tl-peringatan", text: "Data sangat banyak: daftar dipotong pada batas maksimal. Persempit rentang tanggal atau pilih shift tertentu." }));

    var total = ringkasan ? sesiF.length : barisF.length, halaman = Math.max(1, Math.ceil(total / TL_PER_HALAMAN));
    if (S.halaman > halaman) S.halaman = halaman;
    var mulai = (S.halaman - 1) * TL_PER_HALAMAN;
    if (!total) {
      wadah.appendChild(h("div", { class: "kosong-tabel", text: ringkasan ? "Belum ada sesi pada rentang dan shift ini." : (sesiF.length ? "Tidak ada zona terlewat untuk filter ini. Semua zona dipatroli pada sesinya." : "Belum ada sesi pada rentang dan shift ini.") }));
      return wadah;
    }
    var tbody = h("tbody"), kolom;
    if (ringkasan) {
      kolom = ["Tanggal", "Shift", "Sesi", "Jam sesi", "Dipatroli", "Terlewat", "Lantai tanpa patroli", "Status"];
      sesiF.slice(mulai, mulai + TL_PER_HALAMAN).forEach(function (x) {
        var persen = x.zonaTotal ? Math.round(x.sudah / x.zonaTotal * 100) : 0;
        tbody.appendChild(h("tr", null,
          h("td", { text: fmtTgl(x.tgl) }), h("td", { text: x.shift }), h("td", { text: x.ke + " dari " + x.total }), h("td", { text: x.jam.replace(/:/g, ".") }),
          h("td", null, x.sudah + " / " + x.zonaTotal + " (" + persen + "%)", h("span", { class: "tl-bar" }, h("i", { style: { width: persen + "%" } }))),
          h("td", { text: x.terlewat ? x.terlewat + " zona" : "-" }),
          h("td", { text: x.tanpaLantai ? x.lantaiKosong + " lantai (" + x.tanpaLantai + " zona)" : "-" }),
          h("td", null, x.berjalan ? lencana("Berjalan", "l-proses") : (x.terlewat || x.tanpaLantai ? lencana("Ada yang terlewat", "l-bad") : lencana("Lengkap", "l-ok")))));
      });
    } else {
      kolom = ["Tanggal", "Shift", "Sesi", "Jam sesi", "Lantai", "Zona", "Keterangan"];
      barisF.slice(mulai, mulai + TL_PER_HALAMAN).forEach(function (x) {
        tbody.appendChild(h("tr", null,
          h("td", { text: fmtTgl(x.tgl) }), h("td", { text: x.shift }), h("td", { text: x.ke + " dari " + x.total }), h("td", { text: x.jam.replace(/:/g, ".") }),
          h("td", { text: x.lantai || "-" }), h("td", { text: x.zona }),
          h("td", null, x.jenis === "ZONA" ? lencana("Zona terlewat", "l-bad") : lencana("Lantai tidak dipatroli", "l-warn"), x.berjalan ? " " : null, x.berjalan ? lencana("Sesi berjalan", "l-proses") : null)));
      });
    }
    wadah.appendChild(h("table", null, h("thead", null, h("tr", null, kolom.map(function (k) { return h("th", { text: k }); }))), tbody));
    wadah.appendChild(h("div", { class: "halaman" },
      h("span", { text: "Menampilkan " + (mulai + 1) + "-" + Math.min(total, mulai + TL_PER_HALAMAN) + " dari " + total }),
      h("div", { class: "grup", style: { alignItems: "center" } },
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Sebelumnya", disabled: S.halaman <= 1, onclick: function () { S.halaman--; renderPanel(); } }),
        h("span", { text: S.halaman + " / " + halaman }),
        h("button", { type: "button", class: "btn btn-kecil btn-garis", text: "Berikutnya", disabled: S.halaman >= halaman, onclick: function () { S.halaman++; renderPanel(); } }))));
    return wadah;
  }

  function buatRekap() {
    var pt = {};
    S.tenant.forEach(function (x) {
      if (x.tgl !== S.hariIni) return;
      var k = x.tenant + "|" + x.kategori;
      if (!pt[k] || x.ts > pt[k].ts) pt[k] = x;
    });
    function sel(tenant, kat) {
      var x = pt[tenant + "|" + kat];
      if (!x) return h("td", { class: "sel" }, h("span", { class: "belum", text: "Belum dilaporkan" }));
      return h("td", { class: "sel" },
        h("div", null, h("span", { class: "jam", text: String(x.ts).slice(11, 16) }), " ", lencana(isTemuan(x) ? "Temuan" : "Sesuai", isTemuan(x) ? "l-bad" : "l-ok")),
        h("div", { class: "oleh", text: x.petugas }));
    }
    var daftar = S.master.tenant.slice().sort(function (a, b) {
      function skor(t) { return (pt[t.n + "|BUKA"] ? 1 : 0) + (pt[t.n + "|TUTUP"] ? 1 : 0); }
      return skor(a) - skor(b) || a.n.localeCompare(b.n);
    });
    var wadah = h("div");
    wadah.appendChild(h("div", { class: "tools" }, h("span", { text: "Tenant yang belum lengkap tampil paling atas. Data hari ini: " + S.hariIni })));
    if (!daftar.length) {
      wadah.appendChild(h("div", { class: "kosong-tabel", text: "Daftar tenant masih kosong. Isi lewat menu Tenant." }));
      return wadah;
    }
    wadah.appendChild(h("table", { class: "rekap" },
      h("thead", null, h("tr", null, ["Tenant", "Unit", "Buka", "Tutup"].map(function (k) { return h("th", { text: k }); }))),
      h("tbody", null, daftar.map(function (t) {
        return h("tr", null, h("td", { class: "nama", text: t.n }), h("td", { class: "unit", text: t.l || "-" }), sel(t.n, "BUKA"), sel(t.n, "TUTUP"));
      }))));
    return wadah;
  }

  /* ---------------------------------------------------------- rincian */
  function tutupRincian() { S.rincianAktif = null; DB.tutupLapisan(); }

  function rincian(x, jenis) {
    var fl = flags(x.flag), foto = fotoList(x.foto), detail = [];
    try { detail = JSON.parse(x.detail || "[]"); } catch (e) { detail = []; }
    S.rincianAktif = { x: x, jenis: jenis };
    var judul = jenis === "patroli" ? x.zona : (x.kategori + " - " + x.tenant);
    var petugas = jenis === "patroli" ? x.nama : x.petugas;
    var link = peta(x.lat, x.lng);

    var meta = [["Waktu server", x.ts], ["Waktu foto", x.waktuFoto || "-"], ["Petugas", petugas],
      ["Hasil", isTemuan(x) ? "Ada temuan" : "Sesuai"], ["Tingkat", x.tingkat || "-"],
      ["Akurasi GPS", x.akurasi ? "±" + x.akurasi + " m" : "-"], ["ID laporan", x.id || "-"]];
    var dl = h("dl", { class: "meta" });
    meta.forEach(function (m) { dl.appendChild(h("dt", { text: m[0] })); dl.appendChild(h("dd", { text: m[1] })); });

    function buatCl(daftarDetail) {
      var ul = h("ul", { class: "cl-hasil" });
      daftarDetail.forEach(function (d) {
        var st = d.s === "OK" ? ["Sesuai", "l-ok"] : (d.s === "TEMUAN" ? ["Temuan", "l-bad"] : ["N/A", "l-abu"]);
        ul.appendChild(h("li", null, h("span", { text: d.i }), lencana(st[0], st[1]), d.c ? h("div", { class: "cat", text: d.c }) : null));
      });
      return ul;
    }
    var wadahCl = h("div");
    function isiCl(daftarDetail) {
      PC.kosongkan(wadahCl);
      if (daftarDetail.length) { wadahCl.appendChild(h("h3", { text: "Checklist" })); wadahCl.appendChild(buatCl(daftarDetail)); }
    }

    var isi = h("div", { class: "rincian-isi" });
    isi.appendChild(h("h3", { text: "Ringkasan" }));
    isi.appendChild(dl);
    if (isTemuan(x)) {
      isi.appendChild(h("h3", { text: "Tindak lanjut" }));
      var stx = statusTL(x), tl = S.tindak[x.id] || {};
      if (!stx) isi.appendChild(h("div", { class: "oleh", text: "Laporan lama tanpa ID, tidak bisa dilacak." }));
      else {
        isi.appendChild(h("div", { class: "tl-drawer" }, lencanaStatus(stx),
          tl.oleh ? h("span", { class: "oleh", text: tl.oleh + ", " + tl.waktu }) : h("span", { class: "oleh", text: "Belum ada tindakan" })));
        if (tl.catatan) isi.appendChild(h("div", { style: { marginTop: "6px" }, text: tl.catatan }));
        var kk = kontrolStatus(x, jenis);
        if (kk) isi.appendChild(h("div", { class: "tl-aksi", style: { marginTop: "10px", justifyContent: "flex-start" } }, kk));
      }
    }
    if (x.catatan) { isi.appendChild(h("h3", { text: jenis === "patroli" ? "Temuan dan catatan" : "Catatan petugas" })); isi.appendChild(h("div", { text: x.catatan })); }
    isi.appendChild(wadahCl);
    if (x.detail !== undefined) isiCl(detail);
    else if (x.id) {
      // Checklist tidak ikut dimuat bersama daftar (supaya dashboard cepat); diambil saat rincian dibuka.
      wadahCl.appendChild(h("h3", { text: "Checklist" }));
      wadahCl.appendChild(h("p", { class: "oleh", text: "Memuat checklist..." }));
      DB.panggil("ambilDetail", { jenis: jenis === "patroli" ? "PATROLI" : "TENANT", id: x.id }, 30000).then(function (r) {
        if (r.status !== "SUCCESS") { PC.kosongkan(wadahCl); wadahCl.appendChild(h("h3", { text: "Checklist" })); wadahCl.appendChild(h("p", { class: "oleh", text: "Checklist gagal dimuat. Tutup lalu buka lagi rincian ini." })); return; }
        x.detail = r.detail || "[]";
        var dd = []; try { dd = JSON.parse(x.detail); } catch (e) { dd = []; }
        isiCl(dd);
      });
    }
    if (fl.length) {
      isi.appendChild(h("h3", { text: "Catatan sistem" }));
      isi.appendChild(h("div", { class: "flags" }, fl.map(function (f) { return lencana(LABEL_FLAG[f] || f, FLAG_PENTING[f] ? "l-warn" : "l-abu"); })));
    }
    isi.appendChild(h("h3", { text: "Foto (" + foto.length + ")" }));
    if (foto.length) {
      isi.appendChild(h("div", { class: "foto-besar" }, foto.map(function (f, i) {
        return h("button", { type: "button", "aria-label": "Perbesar foto " + (i + 1), onclick: function () { lightbox(f); } },
          pasangFoto(h("img", { alt: "Foto " + (i + 1) }), f.id, "thumb"));
      })));
    } else isi.appendChild(h("div", { class: "oleh", text: "Tidak ada foto." }));
    if (link) {
      isi.appendChild(h("h3", { text: "Lokasi" }));
      isi.appendChild(h("a", { class: "btn btn-utama", href: link, target: "_blank", rel: "noopener noreferrer", text: "Buka di Google Maps" }));
    }

    var lap = $("lapisan");
    PC.kosongkan(lap);
    lap.appendChild(h("div", { class: "tirai", onclick: tutupRincian }));
    lap.appendChild(h("aside", { class: "rincian", role: "dialog", "aria-modal": "true", "aria-label": "Detail laporan" },
      h("div", { class: "rincian-kepala" },
        h("div", null, h("h2", { text: judul }), h("div", { class: "sub", text: x.ts })),
        h("button", { type: "button", class: "btn btn-kecil btn-garis-terang", text: "Tutup", onclick: tutupRincian })),
      isi));
  }

  function lightbox(f) {
    var img = h("img", { alt: "Foto diperbesar" });
    var teks = h("div", { class: "lightbox-teks", text: "Memuat foto..." });
    var lb = h("div", { class: "lightbox", role: "dialog", "aria-modal": "true", onclick: function () { lb.remove(); } },
      img, teks,
      h("button", { type: "button", class: "btn btn-kuning", text: "Tutup", onclick: function () { lb.remove(); } }));
    document.body.appendChild(lb);
    ambilFotoPrivat(f.id, "besar").then(function (d) {
      if (!lb.isConnected) return;
      if (d) { img.src = d; teks.hidden = true; } else { teks.textContent = "Foto tidak bisa dimuat."; }
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var lb = document.querySelector(".lightbox");
    if (lb) lb.remove(); else if (S.rincianAktif) tutupRincian();
  });

  /* ---------------------------------------------------------- ekspor */
  // Berkas Excel (.xlsx) sungguhan: kolom langsung terpisah, lebar dipaskan ke isi, judul tebal, filter aktif.
  // Waktu jadi tanggal-jam Excel sungguhan, koordinat jadi angka, link foto (Google Drive) tidak ikut: diganti jumlah foto.
  // Kolom yang kosong semua (mis. Perhatian) tidak ditampilkan. Kode teknis (ID, akurasi, waktu foto) tidak ikut.
  var PEMISAH_CATATAN = " | Catatan: ";

  // Catatan patroli tersimpan sebagai "<temuan> | Catatan: <catatan>"; "Semua item sesuai" bukan temuan.
  function pisahCatatan(x) {
    var t = String(x.catatan || ""), i = t.indexOf(PEMISAH_CATATAN);
    var depan = (i >= 0 ? t.slice(0, i) : t).trim(), belakang = i >= 0 ? t.slice(i + PEMISAH_CATATAN.length).trim() : "";
    if (/^semua item sesuai$/i.test(depan)) depan = "";
    else if (!isTemuan(x) && i < 0) { belakang = depan; depan = ""; }   // bukan temuan dan bukan daftar item: ini catatan biasa
    return { temuan: depan, catatan: belakang };
  }

  function ekspor(baris0) {
    var patroli = S.tab === "patroli";
    var baris = baris0.map(function (x) {
      var t = S.tindak[x.id] || {};
      var penting = flags(x.flag).filter(function (f) { return FLAG_PENTING[f]; }).map(function (f) { return LABEL_FLAG[f] || f; }).join("; ");
      var p = patroli ? pisahCatatan(x) : null;
      return Object.assign({}, x, {
        tlStatus: isTemuan(x) && x.id ? STATUS_LABEL[statusTL(x)] : "", tlCatatan: t.catatan || "",
        jmlFoto: fotoList(x.foto).length || "", perhatian: penting,
        temuanTeks: x.tingkat && x.tingkat !== "-" && isTemuan(x) ? x.tingkat : "",
        temuanIsi: patroli ? p.temuan : x.ringkasan, catatanIsi: patroli ? p.catatan : x.catatan
      });
    });
    var sorot = function (v) { return /ada temuan/i.test(v); };
    var kolom = patroli
      ? [{ j: "Waktu", k: "ts", t: "tgl" }, { j: "Petugas", k: "nama" }, { j: "Zona", k: "zona" },
         { j: "Kondisi", k: "kondisi", tengah: true, sorot: sorot }, { j: "Tingkat", k: "temuanTeks", tengah: true, opsi: true },
         { j: "Temuan", k: "temuanIsi", wrap: true, maks: 36, opsi: true }, { j: "Catatan", k: "catatanIsi", wrap: true, maks: 48, opsi: true },
         { j: "Tindak lanjut", k: "tlStatus", tengah: true, opsi: true }, { j: "Catatan tindak lanjut", k: "tlCatatan", wrap: true, maks: 40, opsi: true },
         { j: "Perhatian", k: "perhatian", wrap: true, maks: 36, opsi: true },
         { j: "Latitude", k: "lat", t: "koord" }, { j: "Longitude", k: "lng", t: "koord" }, { j: "Jumlah foto", k: "jmlFoto", t: "bil" }]
      : [{ j: "Waktu", k: "ts", t: "tgl" }, { j: "Kategori", k: "kategori", tengah: true }, { j: "Tenant", k: "tenant" }, { j: "Petugas", k: "petugas" },
         { j: "Hasil", k: "hasil", tengah: true, sorot: sorot }, { j: "Tingkat", k: "temuanTeks", tengah: true, opsi: true },
         { j: "Temuan", k: "temuanIsi", wrap: true, maks: 36, opsi: true }, { j: "Catatan", k: "catatanIsi", wrap: true, maks: 48, opsi: true },
         { j: "Tindak lanjut", k: "tlStatus", tengah: true, opsi: true }, { j: "Catatan tindak lanjut", k: "tlCatatan", wrap: true, maks: 40, opsi: true },
         { j: "Perhatian", k: "perhatian", wrap: true, maks: 36, opsi: true },
         { j: "Latitude", k: "lat", t: "koord" }, { j: "Longitude", k: "lng", t: "koord" }, { j: "Jumlah foto", k: "jmlFoto", t: "bil" }];
    // Kolom opsional yang kosong di semua baris dibuang agar tabel ringkas.
    kolom = kolom.filter(function (c) { return !c.opsi || baris.some(function (x) { return x[c.k] !== "" && x[c.k] !== null && x[c.k] !== undefined; }); });
    var blob = Xlsx.buat(patroli ? "Patroli" : "Tenant",
      kolom,
      baris.map(function (x) { return kolom.map(function (c) { return x[c.k]; }); }));
    var a = h("a", { href: URL.createObjectURL(blob), download: (patroli ? "laporan-patroli_" : "laporan-tenant_") + S.dari + "_" + S.sampai + ".xlsx" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  DB.daftar({ id: "laporan", judul: "Laporan", grup: "pantau", izin: "semua", tampil: tampil, tinggalkan: tinggalkan });
})();
