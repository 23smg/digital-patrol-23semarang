/**
 * Pembuat file Excel (.xlsx) sederhana tanpa pustaka luar.
 * buatXlsx([{ nama, kolom: [{ judul, lebar, tipe }], baris: [[...]] }]) mengembalikan Uint8Array.
 * tipe kolom: 'teks' (bawaan), 'uang', 'angka', 'tengah'. Teks selalu disimpan sebagai teks,
 * jadi No Member berawalan 0 tidak berubah dan isi yang berawalan "=" tidak pernah dibaca sebagai rumus.
 */
(function () {
  var NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var KOP = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  // Indeks gaya di styles.xml
  var GAYA = { teks: 0, kepala: 1, uang: 2, angka: 3, tengah: 4 };

  function esc(s) {
    // buang karakter kontrol yang tidak boleh ada di XML, lalu escape
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function huruf(i) { // 0 -> A, 26 -> AA
    var s = '';
    for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  function sel(ref, nilai, tipe) {
    var s = GAYA[tipe] || 0;
    if (nilai === null || nilai === undefined || nilai === '') return '';
    if ((tipe === 'uang' || tipe === 'angka' || tipe === 'tengah') && typeof nilai === 'number' && isFinite(nilai)) {
      return '<c r="' + ref + '" s="' + s + '"><v>' + nilai + '</v></c>';
    }
    return '<c r="' + ref + '" t="inlineStr" s="' + (tipe === 'tengah' ? s : 0) + '"><is><t xml:space="preserve">' + esc(nilai) + '</t></is></c>';
  }

  function lembar(def) {
    var kolom = def.kolom, n = kolom.length;
    var cols = kolom.map(function (k, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (k.lebar || 14) + '" customWidth="1"/>';
    }).join('');
    var kepala = '<row r="1" ht="22" customHeight="1">' + kolom.map(function (k, i) {
      return '<c r="' + huruf(i) + '1" t="inlineStr" s="' + GAYA.kepala + '"><is><t>' + esc(k.judul) + '</t></is></c>';
    }).join('') + '</row>';
    var isi = def.baris.map(function (b, r) {
      var no = r + 2;
      return '<row r="' + no + '">' + kolom.map(function (k, i) { return sel(huruf(i) + no, b[i], k.tipe); }).join('') + '</row>';
    }).join('');
    var akhir = huruf(n - 1) + (def.baris.length + 1);
    return KOP + '<worksheet xmlns="' + NS + '"><dimension ref="A1:' + akhir + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/><cols>' + cols + '</cols><sheetData>' + kepala + isi + '</sheetData>' +
      '<autoFilter ref="A1:' + akhir + '"/></worksheet>';
  }

  var STYLES = KOP + '<styleSheet xmlns="' + NS + '">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rp&quot;\\ #,##0"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1F2A5A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="5">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  // ---- ZIP tanpa kompresi (metode "store") ----
  var TABEL = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t.push(c >>> 0);
    }
    return t;
  })();
  function crc32(b) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) c = TABEL[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function zip(berkas) {
    var enc = new TextEncoder();
    var now = new Date();
    var tgl = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    var jam = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var bagian = [], pusat = [], offset = 0;
    function u16(v, a) { a.push(v & 255, (v >>> 8) & 255); }
    function u32(v, a) { a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
    berkas.forEach(function (f) {
      var nama = enc.encode(f.nama), data = enc.encode(f.isi), crc = crc32(data);
      var h = [];
      u32(0x04034B50, h); u16(20, h); u16(0x0800, h); u16(0, h); u16(jam, h); u16(tgl, h);
      u32(crc, h); u32(data.length, h); u32(data.length, h); u16(nama.length, h); u16(0, h);
      bagian.push(new Uint8Array(h), nama, data);
      var c = [];
      u32(0x02014B50, c); u16(20, c); u16(20, c); u16(0x0800, c); u16(0, c); u16(jam, c); u16(tgl, c);
      u32(crc, c); u32(data.length, c); u32(data.length, c); u16(nama.length, c); u16(0, c); u16(0, c);
      u16(0, c); u16(0, c); u32(0, c); u32(offset, c);
      pusat.push(new Uint8Array(c), nama);
      offset += h.length + nama.length + data.length;
    });
    var ukuranPusat = 0;
    pusat.forEach(function (p) { ukuranPusat += p.length; });
    var e = [];
    u32(0x06054B50, e); u16(0, e); u16(0, e); u16(berkas.length, e); u16(berkas.length, e);
    u32(ukuranPusat, e); u32(offset, e); u16(0, e);
    var semua = bagian.concat(pusat, [new Uint8Array(e)]);
    var total = 0;
    semua.forEach(function (p) { total += p.length; });
    var hasil = new Uint8Array(total), pos = 0;
    semua.forEach(function (p) { hasil.set(p, pos); pos += p.length; });
    return hasil;
  }

  window.buatXlsx = function (daftar) {
    var berkas = [];
    var tipe = '', rel = '', buku = '';
    daftar.forEach(function (d, i) {
      var no = i + 1;
      tipe += '<Override PartName="/xl/worksheets/sheet' + no + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      rel += '<Relationship Id="rId' + no + '" Type="' + REL + '/worksheet" Target="worksheets/sheet' + no + '.xml"/>';
      buku += '<sheet name="' + esc(d.nama) + '" sheetId="' + no + '" r:id="rId' + no + '"/>';
      berkas.push({ nama: 'xl/worksheets/sheet' + no + '.xml', isi: lembar(d) });
    });
    var idGaya = daftar.length + 1;
    berkas.unshift(
      { nama: '[Content_Types].xml', isi: KOP + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + tipe + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { nama: '_rels/.rels', isi: KOP + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { nama: 'xl/workbook.xml', isi: KOP + '<workbook xmlns="' + NS + '" xmlns:r="' + REL + '"><sheets>' + buku + '</sheets></workbook>' },
      { nama: 'xl/_rels/workbook.xml.rels', isi: KOP + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rel + '<Relationship Id="rId' + idGaya + '" Type="' + REL + '/styles" Target="styles.xml"/></Relationships>' },
      { nama: 'xl/styles.xml', isi: STYLES }
    );
    return zip(berkas);
  };
})();
