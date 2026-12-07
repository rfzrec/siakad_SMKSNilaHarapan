// Pembaca XLSX tanpa dependensi (unzip memakai zlib bawaan Node).
const zlib = require('zlib');

const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

function unzipEntries(buffer) {
  const eocdSig = 0x06054b50; let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) if (buffer.readUInt32LE(i) === eocdSig) { eocd = i; break; }
  if (eocd < 0) throw new Error('Berkas bukan XLSX yang valid.');
  const count = buffer.readUInt16LE(eocd + 10); let offset = buffer.readUInt32LE(eocd + 16); const out = new Map();
  for (let n = 0; n < count; n++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Struktur XLSX rusak.');
    const method = buffer.readUInt16LE(offset + 10), compressed = buffer.readUInt32LE(offset + 20), nameLen = buffer.readUInt16LE(offset + 28), extraLen = buffer.readUInt16LE(offset + 30), commentLen = buffer.readUInt16LE(offset + 32), localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString();
    if (localOffset + 30 > buffer.length) throw new Error('Struktur XLSX rusak.');
    const localNameLen = buffer.readUInt16LE(localOffset + 26), localExtraLen = buffer.readUInt16LE(localOffset + 28), start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buffer.subarray(start, start + compressed);
    let data = Buffer.alloc(0);
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
    out.set(name, data);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const decode = (s) => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function columnIndex(ref) { let n = 0; for (const c of ref.replace(/[0-9]/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; }
// Teks dalam <t>, tanpa teks fonetik (<rPh>) yang kadang disisipkan Excel.
const textOf = (xml) => [...String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => decode(x[1])).join('');

function sharedStrings(files) {
  const ss = files.get('xl/sharedStrings.xml')?.toString() || '';
  return [...ss.matchAll(/<si\b[\s\S]*?<\/si>/g)].map((m) => textOf(m[0]));
}

// Sel kosong bergaya (<c r="A1" s="3"/>) ditangani terpisah agar tidak menelan sel berikutnya.
const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
function cellValue(attrs, body, shared) {
  const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
  if (!body) return '';
  if (type === 'inlineStr') return textOf(body);
  const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
  if (v === undefined) return '';
  if (type === 's') return shared[Number(v)] || '';
  if (type === 'b') return v === '1' ? 'TRUE' : 'FALSE';
  return decode(v);
}

function sheetRows(xml, shared, { keepRowIndex = false } = {}) {
  const rows = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    for (const cm of String(rm[2] || '').matchAll(CELL_RE)) {
      const ref = (cm[1].match(/\br="([A-Z]+\d+)"/) || [])[1]; if (!ref) continue;
      row[columnIndex(ref)] = cellValue(cm[1], cm[2], shared);
    }
    const dense = Array.from({ length: row.length }, (_, i) => row[i] ?? '');
    if (keepRowIndex) {
      const r = Number((rm[1].match(/\br="(\d+)"/) || [])[1] || rows.length + 1);
      rows[r - 1] = dense;
    } else rows.push(dense);
  }
  return keepRowIndex ? Array.from({ length: rows.length }, (_, i) => rows[i] || []) : rows;
}

// Lembar pertama (perilaku lama, dipakai impor data siswa).
function parseXlsx(buffer) {
  const files = unzipEntries(buffer); const shared = sharedStrings(files);
  const first = workbookSheets(files)[0];
  const sheet = (first && files.get(first.path)?.toString()) || files.get('xl/worksheets/sheet1.xml')?.toString();
  if (!sheet) throw new Error('Workbook tidak memiliki worksheet pertama yang dapat dibaca.');
  return sheetRows(sheet, shared);
}

function workbookSheets(files) {
  const wb = files.get('xl/workbook.xml')?.toString() || '';
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString() || '';
  const relMap = new Map([...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => [(m[1].match(/\bId="([^"]+)"/) || [])[1], (m[1].match(/\bTarget="([^"]+)"/) || [])[1]]));
  return [...wb.matchAll(/<sheet\b([^>]*)\/?>/g)].map((m) => {
    const name = decode((m[1].match(/\bname="([^"]*)"/) || [])[1] || '');
    const rid = (m[1].match(/\br:id="([^"]+)"/) || m[1].match(/\bid="([^"]+)"/) || [])[1];
    let target = relMap.get(rid) || '';
    target = target.replace(/^\//, '');
    if (target && !target.startsWith('xl/')) target = `xl/${target}`;
    return { name, path: target, hidden: /\bstate="(hidden|veryHidden)"/.test(m[1]) };
  }).filter((s) => s.path);
}

// Seluruh worksheet dengan nomor baris asli (indeks 0 = baris 1) untuk pesan galat yang tepat.
function parseWorkbook(buffer) {
  const files = unzipEntries(buffer); const shared = sharedStrings(files);
  return workbookSheets(files).filter((s) => !s.hidden).map((s) => {
    const xml = files.get(s.path)?.toString();
    return xml ? { name: s.name, rows: sheetRows(xml, shared, { keepRowIndex: true }) } : null;
  }).filter(Boolean);
}

const isZip = (buffer) => !!buffer && buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;

module.exports = { parseXlsx, parseWorkbook, isZip };
