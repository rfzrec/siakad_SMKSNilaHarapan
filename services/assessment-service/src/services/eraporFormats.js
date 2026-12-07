// Format resmi e-rapor sekolah: Daftar Nilai (impor/template) dan Leger (f_leger).
// Murni fungsi (tanpa akses database) agar mudah diuji.
const { parseWorkbook } = require('#core/utils/xlsx');
const { colName } = require('#core/utils/xlsxWriter');

const cellText = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const normName = (s) => cellText(s).toUpperCase().normalize('NFKD').replace(/[^A-Z0-9]+/g, ' ').trim();
// No. Induk dari Excel bisa berupa angka "732" / "732.0" atau teks "0732".
const normInduk = (s) => { const t = cellText(s).replace(/\.0+$/, '').replace(/\s+/g, ''); return t && t !== '-' ? t.toUpperCase() : ''; };
const round2 = (n) => Math.round(Number(n) * 100) / 100;

function toScore(v) {
  const t = cellText(v).replace(',', '.');
  if (!t || t === '-') return { value: null, error: null };
  const n = Number(t);
  if (!Number.isFinite(n)) return { value: null, error: `"${cellText(v)}" bukan angka` };
  if (n < 0 || n > 100) return { value: null, error: `${n} di luar rentang 0–100` };
  return { value: round2(n), error: null };
}

// Predikat berbasis interval KKM (pedoman e-Rapor SMK): interval = (100 - KKM) / 3.
function predicateFor(score, kkm) {
  if (score === null || score === undefined) return null;
  const k = Number.isFinite(Number(kkm)) ? Number(kkm) : 75;
  const step = (100 - k) / 3;
  if (score >= k + 2 * step) return 'A';
  if (score >= k + step) return 'B';
  if (score >= k) return 'C';
  return 'D';
}
const PREDICATE_RE = /^[A-E][+-]?$/;

function afterColon(s) { const t = cellText(s); const i = t.indexOf(':'); return i >= 0 ? t.slice(i + 1).trim() : ''; }
const blankish = (s) => !s || /^[_.\s-]+$/.test(s);

function headerAt(row) {
  if (!row) return null;
  const cells = row.map(cellText);
  const noCol = cells.findIndex((c) => /^no\.?$/i.test(c));
  const indukCol = cells.findIndex((c) => /induk|^nis$|^nis\s*\/|^nisn$/i.test(c));
  const nameCol = cells.findIndex((c) => /nama/i.test(c));
  if (noCol < 0 || indukCol < 0 || nameCol < 0) return null;
  return { noCol, indukCol, nameCol, kkmCol: cells.findIndex((c) => /^(kkm|kktp)$/i.test(c)) };
}

function columnPlan(rows, i, h) {
  const r1 = (rows[i + 1] || []).map(cellText); const r2 = (rows[i + 2] || []).map(cellText);
  const pCol = r1.findIndex((c) => /pengetahuan/i.test(c));
  const sCol = r1.findIndex((c) => /keterampilan|ketrampilan/i.test(c));
  const plan = { knowledge: {}, skill: {} };
  r2.forEach((c, idx) => {
    const kind = /angka|^nilai$/i.test(c) ? 'score' : /predikat/i.test(c) ? 'pred' : /deskripsi|capaian/i.test(c) ? 'desc' : null;
    if (!kind) return;
    const group = sCol >= 0 && idx >= sCol ? 'skill' : 'knowledge';
    if (plan[group][kind] === undefined) plan[group][kind] = idx;
  });
  if (plan.knowledge.score !== undefined || plan.skill.score !== undefined) return { plan, dataStart: i + 3, pCol };
  // Cadangan: tata letak template baku (KKM lalu 3 kolom pengetahuan dan 3 kolom keterampilan).
  const base = (h.kkmCol >= 0 ? h.kkmCol : Math.max(h.nameCol, h.indukCol)) + 1;
  return { plan: { knowledge: { score: base, pred: base + 1, desc: base + 2 }, skill: { score: base + 3, pred: base + 4, desc: base + 5 } }, dataStart: i + (r2.some(Boolean) ? 3 : r1.some(Boolean) ? 2 : 1), pCol };
}

function metaAbove(rows, i) {
  const meta = { class_label: '', subject_label: '', semester_label: '', year_label: '', school_label: '' };
  for (let r = Math.max(0, i - 8); r < i; r += 1) {
    for (const raw of rows[r] || []) {
      const c = cellText(raw); if (!c.includes(':')) continue;
      const v = afterColon(c); if (blankish(v)) continue;
      if (/^kelas\b/i.test(c)) meta.class_label = v;
      else if (/bid\.?\s*stud|mata\s*pelajaran|^mapel/i.test(c)) meta.subject_label = v;
      else if (/^semester/i.test(c)) meta.semester_label = v;
      else if (/tahun\s*(ajaran|pelajaran)/i.test(c)) meta.year_label = v;
      else if (/sekolah/i.test(c)) meta.school_label = v;
    }
  }
  return meta;
}

const STOP_RE = /mengetahui|kepala\s+(smk|sekolah)|guru\s+mata\s+pelajaran|petunjuk\s+pengisian/i;

// Seluruh blok "Daftar Nilai" di semua sheet (satu berkas sekolah biasanya memuat banyak kelas).
function parseDaftarNilai(buffer) {
  let sheets;
  try { sheets = parseWorkbook(buffer); } catch (err) { const e = new Error(`Berkas tidak dapat dibaca sebagai Excel (.xlsx): ${err.message}`); e.code = 'XLSX_INVALID'; throw e; }
  const blocks = [];
  for (const sheet of sheets) {
    const { rows } = sheet; let i = 0;
    while (i < rows.length) {
      const h = headerAt(rows[i]);
      if (!h) { i += 1; continue; }
      const { plan, dataStart } = columnPlan(rows, i, h);
      const meta = metaAbove(rows, i);
      const data = []; let blank = 0; let j = dataStart;
      for (; j < rows.length; j += 1) {
        const row = rows[j] || [];
        if (headerAt(row)) break;
        if (row.some((c) => STOP_RE.test(cellText(c)))) break;
        const name = cellText(row[h.nameCol]); const induk = cellText(row[h.indukCol]);
        if (!name && !induk) { blank += 1; if (blank >= 2) break; continue; }
        blank = 0;
        const pick = (g, k) => (plan[g][k] === undefined ? '' : row[plan[g][k]]);
        data.push({
          excel_row: j + 1, no: cellText(row[h.noCol]), induk, name,
          kkm: h.kkmCol >= 0 ? row[h.kkmCol] : '',
          knowledge: { score: pick('knowledge', 'score'), pred: pick('knowledge', 'pred'), desc: pick('knowledge', 'desc') },
          skill: { score: pick('skill', 'score'), pred: pick('skill', 'pred'), desc: pick('skill', 'desc') },
        });
      }
      if (data.length) blocks.push({ sheet: sheet.name, header_row: i + 1, ...meta, has_skill: plan.skill.score !== undefined, rows: data });
      i = Math.max(j, i + 1);
    }
  }
  return blocks;
}

function rosterIndex(roster) {
  const byInduk = new Map(); const byNisn = new Map(); const byName = new Map();
  for (const st of roster) {
    const nis = normInduk(st.student_number); if (nis) byInduk.set(nis, st);
    const nisn = normInduk(st.nisn); if (nisn) byNisn.set(nisn, st);
    const nm = normName(st.full_name); if (nm) byName.set(nm, [...(byName.get(nm) || []), st]);
  }
  return { byInduk, byNisn, byName };
}

function locate(row, idx) {
  const key = normInduk(row.induk);
  if (key && idx.byInduk.has(key)) return { st: idx.byInduk.get(key), how: 'No. Induk' };
  if (key && idx.byNisn.has(key)) return { st: idx.byNisn.get(key), how: 'NISN' };
  const cands = idx.byName.get(normName(row.name)) || [];
  if (cands.length === 1) return { st: cands[0], how: 'Nama' };
  return { st: null, how: cands.length > 1 ? 'Nama ganda' : null };
}

// Cocokkan blok terbaik dengan roster kelas lalu validasi tiap baris.
function matchDaftarNilai(blocks, roster, { defaultKkm = 75 } = {}) {
  if (!blocks.length) {
    const e = new Error('Tabel Daftar Nilai tidak ditemukan. Pastikan baris judul memuat kolom NO, No. Induk, dan NAMA SISWA seperti template.'); e.code = 'TEMPLATE_NOT_FOUND'; throw e;
  }
  const idx = rosterIndex(roster);
  let best = null;
  for (const b of blocks) {
    const hits = b.rows.filter((r) => locate(r, idx).st).length;
    if (!best || hits > best.hits) best = { block: b, hits };
  }
  if (!best.hits) {
    const e = new Error('Tidak ada murid pada berkas yang cocok dengan roster kelas ini. Periksa kolom No. Induk atau pilih kelas/mapel yang sesuai.'); e.code = 'NO_STUDENT_MATCH'; throw e;
  }
  const { block } = best;
  const kkmValues = block.rows.map((r) => toScore(r.kkm).value).filter((x) => x !== null);
  const blockKkm = kkmValues.length ? mode(kkmValues) : defaultKkm;
  const seen = new Map();
  const rows = block.rows.map((r) => {
    const errors = []; const warnings = [];
    const { st, how } = locate(r, idx);
    if (!st) warnings.push(how === 'Nama ganda' ? 'Nama sama dengan lebih dari satu murid; isi No. Induk.' : 'Murid tidak ditemukan pada kelas ini; baris dilewati.');
    else if (seen.has(st.student_record_id)) errors.push(`Murid yang sama juga ada di baris ${seen.get(st.student_record_id)}.`);
    else seen.set(st.student_record_id, r.excel_row);
    if (st && how !== 'Nama' && normName(r.name) && normName(r.name) !== normName(st.full_name)
      && !normName(st.full_name).includes(normName(r.name)) && !normName(r.name).includes(normName(st.full_name))) {
      warnings.push(`Nama di berkas "${r.name}" berbeda dengan data murid "${st.full_name}".`);
    }
    const kkmParsed = toScore(r.kkm); const kkm = kkmParsed.value ?? blockKkm;
    if (kkmParsed.error) warnings.push(`KKM ${kkmParsed.error}; memakai ${blockKkm}.`);
    const part = (g, label) => {
      const sc = toScore(r[g].score);
      if (sc.error) errors.push(`Angka ${label} ${sc.error}.`);
      const rawPred = cellText(r[g].pred).toUpperCase();
      let pred = rawPred; let auto = false;
      if (sc.value !== null && (!rawPred || !PREDICATE_RE.test(rawPred))) {
        if (rawPred) warnings.push(`Predikat ${label} "${rawPred}" tidak dikenal; dihitung otomatis.`);
        pred = predicateFor(sc.value, kkm); auto = true;
      } else if (sc.value !== null) {
        const calc = predicateFor(sc.value, kkm);
        if (rawPred.charAt(0) !== calc) warnings.push(`Predikat ${label} "${rawPred}" berbeda dengan hitungan KKM ${kkm} (${calc}); tetap memakai isi berkas.`);
      }
      if (sc.value === null && rawPred && PREDICATE_RE.test(rawPred)) warnings.push(`Predikat ${label} terisi tanpa angka.`);
      return { score: sc.value, predicate: sc.value === null ? null : pred, predicate_auto: auto, desc: cellText(r[g].desc).slice(0, 1000) || null };
    };
    const k = part('knowledge', 'pengetahuan'); const s = part('skill', 'keterampilan');
    const vals = [k.score, s.score].filter((x) => x !== null);
    if (st && !vals.length && !errors.length) warnings.push('Nilai masih kosong.');
    if (vals.length && !k.desc && !s.desc) warnings.push('Deskripsi capaian kosong.');
    const final = vals.length ? round2(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    return {
      excel_row: r.excel_row, no: r.no, induk: r.induk, name: r.name, kkm,
      student_record_id: st ? Number(st.student_record_id) : null, student_name: st ? st.full_name : null, student_number: st ? st.student_number : null, matched_by: st ? how : null,
      knowledge_score: k.score, knowledge_predicate: k.predicate, knowledge_predicate_auto: k.predicate_auto, knowledge_desc: k.desc,
      skill_score: s.score, skill_predicate: s.predicate, skill_predicate_auto: s.predicate_auto, skill_desc: s.desc,
      final_score: final, rapor_score: final === null ? null : Math.round(final), errors, warnings,
    };
  });
  const matchedIds = new Set(rows.filter((r) => r.student_record_id && !r.errors.length).map((r) => r.student_record_id));
  const missing = roster.filter((st) => !matchedIds.has(Number(st.student_record_id))).map((st) => ({ student_record_id: Number(st.student_record_id), student_number: st.student_number, full_name: st.full_name }));
  const summary = {
    rows: rows.length, matched: matchedIds.size, unmatched: rows.filter((r) => !r.student_record_id).length,
    errors: rows.reduce((n, r) => n + r.errors.length, 0), warnings: rows.reduce((n, r) => n + r.warnings.length, 0),
    missing: missing.length, roster: roster.length, filled: rows.filter((r) => r.student_record_id && r.final_score !== null && !r.errors.length).length,
  };
  return {
    block: { sheet: block.sheet, header_row: block.header_row, class_label: block.class_label, subject_label: block.subject_label, semester_label: block.semester_label, year_label: block.year_label, has_skill: block.has_skill },
    blocks_found: blocks.length, kktp: blockKkm, rows, missing, summary,
  };
}

function mode(list) {
  const counts = new Map(); list.forEach((x) => counts.set(x, (counts.get(x) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

const semesterName = (n) => (Number(n) === 2 ? 'GENAP' : 'GANJIL');
const pad = (label, width) => `${label}${' '.repeat(Math.max(1, width - label.length))}: `;

// Template Daftar Nilai satu kelas-mapel (tata letak sama dengan berkas sekolah, kolom A–J).
function daftarNilaiSheet({ schoolName, academicYear, semester, className, subjectName, kktp, roster, values = new Map(), teacherName, principalName }) {
  const th = (v) => ({ v, s: 'th' });
  const rows = [[], [{ v: 'DAFTAR NILAI RAPORT KURMER', s: 'title' }], [],
    [{ v: `${pad('NAMA SEKOLAH', 15)}${schoolName}`, s: 'label' }, '', '', '', '', '', { v: `${pad('TAHUN AJARAN', 15)}${academicYear}`, s: 'label' }],
    [{ v: `${pad('KELAS', 15)}${className}`, s: 'label' }, '', '', '', '', '', { v: `${pad('SEMESTER', 15)}${semesterName(semester)}`, s: 'label' }],
    [{ v: `${pad('BID. STUDY', 15)}${subjectName}`, s: 'label' }], [],
    [th('NO'), th('No. Induk'), th('NAMA SISWA'), th('KKM'), th('Nilai Raport'), th(''), th(''), th(''), th(''), th('')],
    [th(''), th(''), th(''), th(''), th('Pengetahuan'), th(''), th(''), th('Keterampilan'), th(''), th('')],
    [th(''), th(''), th(''), th(''), th('Angka'), th('Predikat'), th('Deskripsi'), th('Angka'), th('Predikat'), th('Deskripsi')],
  ];
  roster.forEach((st, i) => {
    const v = values.get(Number(st.student_record_id)) || {};
    const n = (x) => (x === null || x === undefined || x === '' ? '' : Number(x));
    rows.push([{ v: `${i + 1}.`, s: 'tdc' }, { v: st.student_number || '', s: 'tdc' }, { v: st.full_name, s: 'td' }, { v: n(v.kkm ?? kktp), s: 'tdc' },
      { v: n(v.knowledge_score), s: 'tdc' }, { v: v.knowledge_predicate || '', s: 'tdc' }, { v: v.knowledge_desc || '', s: 'tdwrap' },
      { v: n(v.skill_score), s: 'tdc' }, { v: v.skill_predicate || '', s: 'tdc' }, { v: v.skill_desc || '', s: 'tdwrap' }]);
  });
  const sign = rows.length + 2;
  rows.push([]);
  rows.push(['', 'Mengetahui;', '', '', '', '', '', 'Guru Mata Pelajaran,']);
  rows.push(['', `Kepala ${schoolName},`]);
  rows.push([], [], []);
  rows.push(['', { v: principalName || '……………………..', s: 'bold' }, '', '', '', '', '', { v: teacherName || '……………………..', s: 'bold' }]);
  rows.push([]);
  rows.push([{ v: 'Petunjuk pengisian: isi Angka 0–100. Predikat (A/B/C/D) boleh dikosongkan karena dihitung otomatis dari KKM. Jangan mengubah kolom No. Induk agar murid tercocokkan otomatis saat diimpor.', s: 'note' }]);
  return {
    rows, headerRows: 0, freeze: false,
    widths: [5.3, 11, 30, 7, 8, 9, 38, 8, 9, 38],
    merges: ['A2:J2', 'A8:A10', 'B8:B10', 'C8:C10', 'D8:D10', 'E8:J8', 'E9:G9', 'H9:J9', `A${rows.length}:J${rows.length}`],
    signRow: sign,
  };
}

// Leger format f_leger: identitas, nilai per kode mapel, ketidakhadiran, dan ekstrakurikuler.
function legerSheet({ schoolName, academicYear, semester, className, subjects, students, extracurriculars }) {
  const ekskul = extracurriculars.length ? extracurriculars : [''];
  const S0 = 4; const nSub = Math.max(subjects.length, 1);
  const attCol = S0 + nSub; const exCol = attCol + 3; const last = exCol + ekskul.length - 1;
  const width = last + 1;
  const blankRow = () => Array.from({ length: width }, () => ({ v: '', s: 'th' }));
  const r4 = blankRow(); const r5 = blankRow(); const r6 = blankRow(); const r7 = blankRow();
  r4[0].v = 'NO'; r4[1].v = 'NAMA SISWA'; r4[2].v = 'NISN'; r4[3].v = 'NIS'; r4[S0].v = 'MATA PELAJARAN';
  subjects.forEach((s, i) => { r5[S0 + i].v = s.code; r7[S0 + i].v = 'Reg'; });
  r4[attCol].v = 'Ketidakhadiran'; r7[attCol].v = 'Sakit'; r7[attCol + 1].v = 'Izin'; r7[attCol + 2].v = 'Alpa';
  r4[exCol].v = 'Ekstra Kurikuler'; ekskul.forEach((e, i) => { r5[exCol + i].v = e; });
  const rows = [
    [{ v: `LEGER NILAI RAPOR SISWA TAHUN PELAJARAN ${academicYear} ${semesterName(semester)}`, s: 'bold' }],
    [{ v: 'SEKOLAH', s: 'label' }, '', `:  ${schoolName}`],
    [{ v: 'Kelas', s: 'label' }, '', `:  ${className}`],
    r4, r5, r6, r7,
  ];
  students.forEach((st, i) => {
    const row = [{ v: i + 1, s: 'tdc' }, { v: st.full_name, s: 'td' }, { v: st.nisn || '-', s: 'tdc' }, { v: st.student_number || '-', s: 'tdc' }];
    for (let k = 0; k < nSub; k += 1) { const v = st.scores[k]; row.push({ v: v === null || v === undefined ? '' : Number(v), s: 'tdc' }); }
    row.push({ v: Number(st.sick || 0), s: 'tdc' }, { v: Number(st.permission || 0), s: 'tdc' }, { v: Number(st.absent || 0), s: 'tdc' });
    ekskul.forEach((e) => { row.push({ v: (e && st.extracurricular?.[e]) || '', s: 'tdc' }); });
    rows.push(row);
  });
  rows.push([]);
  rows.push([{ v: 'KETERANGAN MAPEL :', s: 'bold' }]);
  subjects.forEach((s) => rows.push(['', `${s.code} : ${s.name}`]));
  const c = (i) => colName(i);
  const merges = ['A4:A7', 'B4:B7', 'C4:C7', 'D4:D7', `${c(attCol)}4:${c(attCol + 2)}6`];
  if (nSub > 1) merges.push(`${c(S0)}4:${c(S0 + nSub - 1)}4`);
  subjects.forEach((_, i) => merges.push(`${c(S0 + i)}5:${c(S0 + i)}6`));
  if (ekskul.length > 1) merges.push(`${c(exCol)}4:${c(last)}4`);
  ekskul.forEach((_, i) => merges.push(`${c(exCol + i)}5:${c(exCol + i)}7`));
  return { rows, headerRows: 0, freeze: false, merges, widths: [4, 34, 14, 12, ...Array.from({ length: nSub }, () => 7), 7, 7, 7, ...ekskul.map(() => 12)] };
}

module.exports = { parseDaftarNilai, matchDaftarNilai, predicateFor, daftarNilaiSheet, legerSheet, normName, normInduk, toScore, semesterName };
