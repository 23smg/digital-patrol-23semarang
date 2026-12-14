/* xlsx.js - membuat berkas Excel (.xlsx) sungguhan di peramban tanpa pustaka luar.
   Dipakai untuk ekspor laporan: kolom lebar pas, judul tebal berwarna, baris judul dibekukan, ada filter.
   Window.Xlsx.buat(namaSheet, kolom, baris) -> Blob.
   kolom: [{ j: "Judul", w: lebarKarakter (kosong = pas otomatis dari isi), n: true bila angka,
            t: "teks" | "tgl" (teks dd/MM/yyyy HH:mm:ss -> tanggal-jam Excel) | "hari" (dd/MM/yyyy -> tanggal) | "koord" (angka 6 desimal) | "bil" (bilangan bulat) | "persen" (0-1 -> 0%),
            wrap: true bila teks panjang boleh turun baris, tengah: true bila rata tengah, maks: lebar maksimal otomatis,
            sorot: fungsi(nilai) -> true untuk diberi warna merah muda }]; baris: array berisi array nilai. */
(function (w) {
  "use strict";

  var TABEL = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(b) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) c = TABEL[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function u16(a, v) { a.push(v & 255, (v >>> 8) & 255); }
  function u32(a, v) { a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }

  // ZIP tanpa kompresi (cukup untuk .xlsx; berkas tetap kecil karena isinya teks pendek).
  function zip(berkas) {
    var enc = new TextEncoder(), bagian = [], pusat = [], offset = 0, now = new Date();
    var dosJam = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosTgl = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    berkas.forEach(function (f) {
      var nama = enc.encode(f.n), data = enc.encode(f.d), crc = crc32(data), h = [];
      u32(h, 0x04034B50); u16(h, 20); u16(h, 0x0800); u16(h, 0); u16(h, dosJam); u16(h, dosTgl);
      u32(h, crc); u32(h, data.length); u32(h, data.length); u16(h, nama.length); u16(h, 0);
      bagian.push(new Uint8Array(h), nama, data);
      var c = [];
      u32(c, 0x02014B50); u16(c, 20); u16(c, 20); u16(c, 0x0800); u16(c, 0); u16(c, dosJam); u16(c, dosTgl);
      u32(c, crc); u32(c, data.length); u32(c, data.length); u16(c, nama.length); u16(c, 0); u16(c, 0);
      u16(c, 0); u16(c, 0); u32(c, 0); u32(c, offset);
      pusat.push(new Uint8Array(c), nama);
      offset += h.length + nama.length + data.length;
    });
    var ukuranPusat = 0;
    pusat.forEach(function (p) { ukuranPusat += p.length; });
    var akhir = [];
    u32(akhir, 0x06054B50); u16(akhir, 0); u16(akhir, 0); u16(akhir, berkas.length); u16(akhir, berkas.length);
    u32(akhir, ukuranPusat); u32(akhir, offset); u16(akhir, 0);
    return new Blob(bagian.concat(pusat, [new Uint8Array(akhir)]),
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  function esc(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function huruf(i) {
    var s = "";
    for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  function namaSheet(n) { return String(n || "Data").replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31) || "Data"; }

  // Perkiraan lebar teks dalam satuan lebar kolom Excel (huruf besar lebih lebar, spasi lebih sempit).
  function bobot(t) {
    var w = 0;
    for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); w += (c >= 65 && c <= 90) ? 1.25 : (c === 32 ? 0.7 : 1); }
    return w;
  }

  // "04/12/2026 06:57:19" -> nomor seri tanggal Excel (waktu apa adanya, tanpa konversi zona). Gagal -> null.
  function serialTanggal(t) {
    var m = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(t).trim());
    if (!m) return null;
    return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 86400000 + 25569;
  }

  // Lebar kolom: tetap bila k.w diisi, selain itu dipaskan ke isi (tidak lebih sempit dari judul + tombol filter).
  function lebarKolom(k, baris, i) {
    if (k.w) return k.w;
    var t = k.t || "teks", judul = bobot(String(k.j)) * 1.15 + 4;
    if (t === "tgl") return Math.max(19.5, judul);
    if (t === "hari") return Math.max(12.5, judul);
    if (t === "persen") return Math.max(10, judul);
    if (t === "koord") return Math.max(12.5, judul);
    var maks = k.maks || 60, lebar = 0;
    baris.forEach(function (b) {
      var v = b[i];
      if (v === null || v === undefined || v === "") return;
      String(v).split("\n").forEach(function (ln) { lebar = Math.max(lebar, bobot(ln)); });
    });
    return Math.round(Math.min(maks, Math.max(judul, lebar + 2)) * 10) / 10;
  }

  // XML satu lembar kerja (judul tebal di baris 1, filter, kolom dipaskan, cetak pas lebar halaman).
  function lembarXml(kolom, baris) {
    var xml = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="16"/>', "<cols>"];
    kolom.forEach(function (k, i) {
      xml.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + lebarKolom(k, baris, i) + '" customWidth="1"/>');
    });
    xml.push("</cols><sheetData>");
    xml.push('<row r="1" ht="24" customHeight="1">');
    kolom.forEach(function (k, i) { xml.push('<c r="' + huruf(i) + '1" s="1" t="inlineStr"><is><t>' + esc(k.j) + "</t></is></c>"); });
    xml.push("</row>");
    baris.forEach(function (b, r) {
      var no = r + 2;
      xml.push('<row r="' + no + '">');
      kolom.forEach(function (k, i) {
        var v = b[i], ref = huruf(i) + no;
        if (v === null || v === undefined || v === "") return;
        var tp = k.t || "teks", sr;
        if (tp === "tgl" && (sr = serialTanggal(v)) !== null) { xml.push('<c r="' + ref + '" s="6"><v>' + sr + "</v></c>"); return; }
        if (tp === "hari" && (sr = serialTanggal(v)) !== null) { xml.push('<c r="' + ref + '" s="10"><v>' + Math.floor(sr) + "</v></c>"); return; }
        if (tp === "persen" && isFinite(Number(v))) { xml.push('<c r="' + ref + '" s="11"><v>' + Number(v) + "</v></c>"); return; }
        if (tp === "koord" && isFinite(Number(v))) { xml.push('<c r="' + ref + '" s="7"><v>' + Number(v) + "</v></c>"); return; }
        if (tp === "bil" && isFinite(Number(v))) { xml.push('<c r="' + ref + '" s="8"><v>' + Number(v) + "</v></c>"); return; }
        if (k.n && isFinite(Number(v))) { xml.push('<c r="' + ref + '" s="3"><v>' + Number(v) + "</v></c>"); return; }
        var gaya = k.wrap ? 2 : (k.sorot && k.sorot(v) ? 9 : (k.tengah ? 5 : 4));
        xml.push('<c r="' + ref + '" s="' + gaya + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + "</t></is></c>");
      });
      xml.push("</row>");
    });
    xml.push("</sheetData>");
    if (baris.length) xml.push('<autoFilter ref="A1:' + huruf(kolom.length - 1) + (baris.length + 1) + '"/>');
    xml.push('<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>');

    return xml.join("");
  }

  function gayaXml() {
    var gaya = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="4"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm:ss"/><numFmt numFmtId="165" formatCode="0.000000"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/><numFmt numFmtId="167" formatCode="0.0%"/></numFmts>' +
      '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF9B1C31"/><name val="Calibri"/></font></fonts>' +
      '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF0E6B5C"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFDECEF"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left/><right/><top/><bottom style="thin"><color rgb="FFD5E1DD"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="right"/></xf>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="right"/></xf>' +
      '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>' +
      '<xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>' +
      '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>' +
      '<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

    return gaya;
  }

  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  // Satu berkas Excel dengan satu atau beberapa lembar: lembar = [{ nama, kolom, baris }].
  function bukuBanyak(lembar) {
    var dipakai = {}, nama = lembar.map(function (l) {
      var n = namaSheet(l.nama), c = n, k = 2;
      while (dipakai[c.toLowerCase()]) c = n.slice(0, 27) + " (" + (k++) + ")";
      dipakai[c.toLowerCase()] = 1;
      return esc(c);
    });
    var tipeLembar = lembar.map(function (l, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("");
    var daftarSheet = nama.map(function (n, i) { return '<sheet name="' + n + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("");
    var judulCetak = nama.map(function (n, i) { return '<definedName name="_xlnm.Print_Titles" localSheetId="' + i + '">&apos;' + n.replace(/&apos;/g, "") + '&apos;!$1:$1</definedName>'; }).join("");
    var relLembar = lembar.map(function (l, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + NS_REL + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("");
    var berkas = [
      { n: "[Content_Types].xml", d: HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + tipeLembar + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { n: "_rels/.rels", d: HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + NS_REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { n: "xl/workbook.xml", d: HEAD + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + NS_REL + '"><sheets>' + daftarSheet + '</sheets><definedNames>' + judulCetak + '</definedNames></workbook>' },
      { n: "xl/_rels/workbook.xml.rels", d: HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + relLembar + '<Relationship Id="rId' + (lembar.length + 1) + '" Type="' + NS_REL + '/styles" Target="styles.xml"/></Relationships>' },
      { n: "xl/styles.xml", d: gayaXml() }
    ];
    lembar.forEach(function (l, i) { berkas.push({ n: "xl/worksheets/sheet" + (i + 1) + ".xml", d: lembarXml(l.kolom, l.baris) }); });
    return zip(berkas);
  }

  function buat(nama, kolom, baris) { return bukuBanyak([{ nama: nama, kolom: kolom, baris: baris }]); }

  w.Xlsx = { buat: buat, bukuBanyak: bukuBanyak };
})(window);
