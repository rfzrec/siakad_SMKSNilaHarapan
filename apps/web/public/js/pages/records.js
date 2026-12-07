// Buku induk digital & program kerja Kepala Sekolah.
import { api } from '../api.js';
import { esc, icon, icons, $, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, pageHead, kpi, chip, openModal, todayJakarta, formDialog } from '../ui.js';

// =====================================================================
// BUKU INDUK PESERTA DIDIK
// =====================================================================
const LEDGER_GROUPS = [
  ['A. Keterangan murid (tambahan)', [['nickname', 'Nama panggilan'], ['citizenship', 'Kewarganegaraan'], ['child_order', 'Anak ke'], ['siblings_biological', 'Saudara kandung'], ['siblings_step', 'Saudara tiri'], ['siblings_adopted', 'Saudara angkat'], ['home_language', 'Bahasa sehari-hari'], ['blood_type', 'Golongan darah']]],
  ['Alamat saat diterima', [['rt_rw', 'RT/RW'], ['village', 'Desa/Kelurahan'], ['district', 'Kecamatan'], ['regency', 'Kabupaten/Kota'], ['province', 'Provinsi'], ['postal_code', 'Kode pos'], ['living_with', 'Bertempat tinggal pada'], ['distance_to_school', 'Jarak ke sekolah']]],
  ['B. Orang tua / wali (tambahan)', [['father_education', 'Pendidikan terakhir ayah'], ['mother_education', 'Pendidikan terakhir ibu'], ['guardian_relation', 'Hubungan wali'], ['guardian_education', 'Pendidikan terakhir wali']]],
  ['C. Perkembangan · pendidikan sebelumnya', [['previous_certificate_date', 'Tanggal ijazah/STTB'], ['previous_certificate_number', 'Nomor ijazah/STTB'], ['transfer_from_school', 'Pindahan dari sekolah'], ['transfer_from_grade', 'Dari tingkat'], ['transfer_accepted_on', 'Diterima tanggal'], ['transfer_letter_number', 'No. surat keterangan pindah']]],
  ['D. Meninggalkan sekolah', [['graduation_year', 'Tamat belajar/lulus tahun'], ['diploma_number', 'Nomor ijazah'], ['continued_to', 'Melanjutkan ke'], ['moved_from_grade', 'Pindah dari tingkat/kelas'], ['moved_to_school', 'Pindah ke sekolah'], ['moved_to_grade', 'Ke tingkat'], ['left_reason', 'Alasan keluar'], ['left_on', 'Tanggal keluar']]],
];
const ARRAYS = {
  health: { title: 'E.1 Tinggi & berat badan / kesehatan', cols: [['academic_year', 'Tahun pelajaran'], ['semester', 'Semester'], ['height_cm', 'Tinggi (cm)'], ['weight_kg', 'Berat (kg)'], ['hearing', 'Pendengaran'], ['vision', 'Penglihatan'], ['teeth', 'Gigi']] },
  achievements: { title: 'E.2 Prestasi peserta didik', cols: [['type', 'Jenis prestasi'], ['level', 'Tingkat'], ['name', 'Nama prestasi'], ['year', 'Tahun'], ['organizer', 'Penyelenggara'], ['rank', 'Peringkat']] },
  scholarships: { title: 'E.3 Beasiswa', cols: [['type', 'Jenis beasiswa'], ['notes', 'Keterangan'], ['year_start', 'Tahun mulai'], ['year_end', 'Tahun selesai']] },
  extracurriculars: { title: 'Ekstrakurikuler', cols: [['academic_year', 'Tahun pelajaran'], ['semester', 'Semester'], ['name', 'Kegiatan'], ['notes', 'Keterangan']] },
};

export async function ledgerPage(el) {
  el.innerHTML = `${pageHead('Buku Induk Murid', 'Lembar buku induk digital: identitas dari SPMB, data tambahan buku induk, riwayat kelas, nilai rapor terverifikasi, ketidakhadiran, PKL, prestasi, beasiswa, kesehatan, dan status meninggalkan sekolah. Dapat dicetak.', '', 'Operator · Data induk')}
    <div class="card mb toolbar"><div class="search grow">${icon('search')}<input class="input" id="lg-q" type="search" placeholder="Cari nama atau nomor induk"></div></div><div id="lg-list"></div><div id="lg-detail"></div>`;
  let timer;
  const list = async () => {
    const rows = (await api(`/records/ledger/students?q=${encodeURIComponent($('#lg-q', el).value.trim())}`)).data;
    $('#lg-list', el).innerHTML = rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Nomor induk</th><th>Nama</th><th>Kelas</th><th>Angkatan</th><th>Buku induk</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono">${esc(r.student_number)}</td><td>${esc(r.full_name)}</td><td>${esc(r.class_name || '—')}</td><td>${esc(r.entry_year)}</td><td>${r.ledger_updated_at ? chip(`Diperbarui ${fmtDate(r.ledger_updated_at)}`, 'ok') : chip('Belum dilengkapi', 'neutral')}</td><td><button class="btn btn-outline btn-sm" data-open="${Number(r.id)}">${icon('book-user')} Buka</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Tidak ada murid.', 'users')}</div>`;
    el.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => detail(Number(b.dataset.open)); });
    icons();
  };
  const detail = async (id) => {
    const host = $('#lg-detail', el); host.innerHTML = '<div class="skeleton"></div>';
    const d = (await api(`/records/ledger/${id}`)).data;
    const L = d.ledger || {}; const I = d.identity;
    const g = (rel) => d.guardians.find((x) => x.relation === rel) || {};
    const semesters = [...new Set(d.grades.map((x) => `${x.academic_year}|${x.semester}`))];
    host.innerHTML = `<section class="card mt ledger" id="ledger-print">
      <div class="row between wrap no-print"><h2>${icon('book-user')} ${esc(I.full_name)}</h2><div class="row"><button class="btn btn-outline" data-print>${icon('printer')} Cetak buku induk</button>${d.can_edit ? `<button class="btn btn-primary" data-edit>${icon('pencil')} Lengkapi data buku induk</button>` : ''}</div></div>
      <div class="ledger-sheet"><h3 class="center">LEMBAR BUKU INDUK PESERTA DIDIK</h3><p class="center subtle">Nomor induk: <strong class="mono">${esc(I.student_number)}</strong> · NISN: <strong class="mono">${esc(I.nisn || '—')}</strong>${d.ledger_updated_at ? ` · diperbarui ${fmtDateTime(d.ledger_updated_at)}` : ''}</p>
      <h4>A. Keterangan murid</h4><dl class="kv two">${[['Nama lengkap', I.full_name], ['Nama panggilan', L.nickname], ['Jenis kelamin', I.gender === 'L' ? 'Laki-laki' : I.gender === 'P' ? 'Perempuan' : ''], ['Tempat, tanggal lahir', `${I.birth_place || ''}${I.birth_date ? `, ${fmtDate(I.birth_date)}` : ''}`], ['Agama', I.religion], ['Kewarganegaraan', L.citizenship], ['Anak ke', L.child_order], ['Saudara kandung/tiri/angkat', [L.siblings_biological, L.siblings_step, L.siblings_adopted].map((x) => x || '0').join(' / ')], ['Bahasa sehari-hari', L.home_language], ['Golongan darah', L.blood_type], ['Alamat', I.address], ['RT/RW · Desa · Kecamatan', [L.rt_rw, L.village, L.district].filter(Boolean).join(' · ')], ['Kab/Kota · Provinsi · Kode pos', [L.regency, L.province, L.postal_code].filter(Boolean).join(' · ')], ['Telepon', I.phone], ['Bertempat tinggal pada', L.living_with], ['Jarak ke sekolah', L.distance_to_school], ['Program keahlian', `${I.program_code || ''} ${I.program_title || ''}`]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>
      <h4>B. Orang tua / wali</h4><dl class="kv two">${[['Nama ayah', g('ayah').full_name], ['Pendidikan ayah', L.father_education], ['Pekerjaan ayah', g('ayah').occupation], ['Nama ibu', g('ibu').full_name], ['Pendidikan ibu', L.mother_education], ['Pekerjaan ibu', g('ibu').occupation], ['Nama wali', g('wali').full_name], ['Hubungan wali', L.guardian_relation], ['Pendidikan wali', L.guardian_education], ['Pekerjaan wali', g('wali').occupation]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>
      <h4>C. Perkembangan peserta didik</h4><dl class="kv two">${[['Asal sekolah', I.previous_school], ['NPSN asal', I.previous_school_npsn], ['Tanggal & nomor ijazah', [L.previous_certificate_date, L.previous_certificate_number].filter(Boolean).join(' · ')], ['Pindahan dari', [L.transfer_from_school, L.transfer_from_grade].filter(Boolean).join(' · ')], ['Diterima tanggal', L.transfer_accepted_on], ['No. surat pindah', L.transfer_letter_number], ['Masuk tahun', I.entry_year]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>
      <h5>Riwayat kelas</h5>${d.enrollments.length ? `<table class="data compact"><thead><tr><th>Tahun ajaran</th><th>Kelas</th><th>Mulai</th><th>Selesai</th><th>Status</th></tr></thead><tbody>${d.enrollments.map((e) => `<tr><td>${esc(e.academic_year)}</td><td>${esc(e.class_name)}</td><td>${fmtDate(e.enrolled_on)}</td><td>${e.ended_on ? fmtDate(e.ended_on) : '—'}</td><td>${esc(e.status)}</td></tr>`).join('')}</tbody></table>` : '<p class="subtle">—</p>'}
      <h4>Laporan hasil capaian pembelajaran (nilai akhir terverifikasi)</h4>${semesters.length ? semesters.map((key) => { const [y, s] = key.split('|'); const rows = d.grades.filter((x) => x.academic_year === y && String(x.semester) === s); const abs = d.absences.find((a) => a.academic_year === y && String(a.semester) === s) || {}; return `<h5>${esc(y)} · Semester ${esc(s)} · Kelas ${esc(rows[0]?.grade_level || '')}</h5><table class="data compact"><thead><tr><th>Mata pelajaran</th><th>Nilai akhir</th><th>Capaian pembelajaran</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.subject_name)}</td><td class="mono">${r.rapor_score ?? '—'}</td><td>${esc(r.desc_achieved || '')} ${esc(r.desc_improve || '')}</td></tr>`).join('')}</tbody></table><p class="subtle">Ketidakhadiran: Sakit ${abs.sick_days || 0} hari · Izin ${abs.permission_days || 0} hari · Tanpa keterangan ${abs.absent_days || 0} hari</p>`; }).join('') : '<p class="subtle">Belum ada nilai rapor terverifikasi.</p>'}
      <h4>Praktik Kerja Lapangan</h4>${d.pkl.length ? `<table class="data compact"><thead><tr><th>Instansi</th><th>Periode</th><th>Guru pembina</th><th>Kehadiran kunjungan</th></tr></thead><tbody>${d.pkl.map((p) => `<tr><td>${esc(p.industry_name)}</td><td>${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)}</td><td>${esc(p.teacher_name)}</td><td>${p.present_visits}/${p.total_visits}</td></tr>`).join('')}</tbody></table>` : '<p class="subtle">—</p>'}
      ${Object.entries(ARRAYS).map(([key, def]) => `<h4>${esc(def.title)}</h4>${(L[key] || []).length ? `<table class="data compact"><thead><tr>${def.cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}</tr></thead><tbody>${L[key].map((r) => `<tr>${def.cols.map(([k]) => `<td>${esc(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="subtle">—</p>'}`).join('')}
      <h4>D. Meninggalkan sekolah</h4><dl class="kv two">${[['Tamat/lulus tahun', L.graduation_year], ['Nomor ijazah', L.diploma_number], ['Melanjutkan ke', L.continued_to], ['Pindah sekolah', [L.moved_to_school, L.moved_to_grade].filter(Boolean).join(' · ')], ['Keluar sekolah', [L.left_reason, L.left_on].filter(Boolean).join(' · ')], ['Keputusan kelulusan', d.graduation.map((x) => `${x.academic_year}: ${x.status}`).join('; ')]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl></div></section>`;
    host.querySelector('[data-print]').onclick = () => window.print();
    const edit = host.querySelector('[data-edit]'); if (edit) edit.onclick = () => editLedger(id, L);
    host.scrollIntoView({ behavior: 'smooth' }); icons();
  };
  const editLedger = (id, L) => {
    const arrTable = (key, def) => `<fieldset class="ledger-array" data-array="${key}"><legend>${esc(def.title)}</legend><div data-rows>${(L[key] || []).map((r) => rowHtml(def, r)).join('')}</div><button type="button" class="btn btn-outline btn-sm" data-add="${key}">${icon('plus')} Tambah baris</button></fieldset>`;
    const rowHtml = (def, r = {}) => `<div class="ledger-row">${def.cols.map(([k, l]) => `<input class="input" data-col="${k}" placeholder="${esc(l)}" value="${esc(r[k] || '')}" maxlength="200">`).join('')}<button type="button" class="icon-btn icon-btn-sm" data-del aria-label="Hapus baris">${icon('x')}</button></div>`;
    const dlg = openModal('Lengkapi data buku induk', `<form id="ledger-form">${LEDGER_GROUPS.map(([title, fields]) => `<fieldset><legend>${esc(title)}</legend><div class="form-grid">${fields.map(([k, l]) => `<label class="field"><span>${esc(l)}</span><input class="input" name="${k}" value="${esc(L[k] || '')}" maxlength="300"></label>`).join('')}</div></fieldset>`).join('')}${Object.entries(ARRAYS).map(([k, def]) => arrTable(k, def)).join('')}<div class="form-actions"><button class="btn btn-primary">${icon('save')} Simpan buku induk</button></div></form>`);
    dlg.classList.add('modal-wide');
    const f = dlg.querySelector('form');
    const bindRows = () => { f.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => b.closest('.ledger-row').remove(); }); };
    f.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => { b.previousElementSibling.insertAdjacentHTML('beforeend', rowHtml(ARRAYS[b.dataset.add])); bindRows(); icons(); }; });
    bindRows(); icons();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('.form-actions button'), async () => {
      const body = {}; LEDGER_GROUPS.forEach(([, fields]) => fields.forEach(([k]) => { body[k] = f.elements[k].value.trim(); }));
      Object.keys(ARRAYS).forEach((k) => { body[k] = [...f.querySelectorAll(`[data-array="${k}"] .ledger-row`)].map((row) => Object.fromEntries([...row.querySelectorAll('[data-col]')].map((i) => [i.dataset.col, i.value.trim()]))).filter((r) => Object.values(r).some(Boolean)); });
      try { const r = await api(`/records/ledger/${id}`, { method: 'PUT', body }); toast(r.message); dlg.close(); detail(id); list(); } catch (err) { toast(err.message, 'error'); }
    }); };
  };
  $('#lg-q', el).oninput = () => { clearTimeout(timer); timer = setTimeout(list, 300); };
  await list();
}

// =====================================================================
// PROGRAM KERJA KEPALA SEKOLAH
// =====================================================================
const CAT = { awal_tahun: ['Kegiatan Awal Tahun Pelajaran', 'flag'], harian: ['Kegiatan Harian', 'sun'], mingguan: ['Kegiatan Mingguan', 'calendar-range'], bulanan: ['Kegiatan Bulanan', 'calendar-days'], semester: ['Kegiatan Semester', 'book-open'], akhir_tahun: ['Kegiatan Akhir Tahun Pelajaran', 'graduation-cap'] };
const MONTHS = [[7, 'Jul'], [8, 'Agt'], [9, 'Sep'], [10, 'Okt'], [11, 'Nov'], [12, 'Des'], [1, 'Jan'], [2, 'Feb'], [3, 'Mar'], [4, 'Apr'], [5, 'Mei'], [6, 'Jun']];
const DAYS = [[1, 'Sen'], [2, 'Sel'], [3, 'Rab'], [4, 'Kam'], [5, 'Jum'], [6, 'Sab']];
export async function workProgramPage(el, yearOverride) {
  const d = (await api(`/records/work-programs${yearOverride ? `?academic_year_id=${yearOverride}` : ''}`)).data;
  const today = todayJakarta(); const thisMonth = Number(today.slice(5, 7)); const dow = ((new Date(`${today}T00:00:00`).getDay() + 6) % 7) + 1;
  const done = (p, pred) => p.logs.some((l) => pred(String(l.executed_on).slice(0, 10)));
  const todayList = d.programs.filter((p) => p.category === 'harian' && (p.schedule.days || []).includes(dow));
  const monthList = d.programs.filter((p) => (p.schedule.months || []).includes(thisMonth));
  const realizedToday = todayList.filter((p) => done(p, (x) => x === today)).length;
  const realizedMonth = monthList.filter((p) => done(p, (x) => x.slice(0, 7) === today.slice(0, 7))).length;
  el.innerHTML = `${pageHead('Program Kerja Kepala Sekolah', 'Digitalisasi papan jadwal program kerja: rencana kegiatan awal tahun, harian, mingguan, bulanan, semester, dan akhir tahun beserta catatan realisasinya.', `<select class="input" id="wp-year">${d.years.map((y) => `<option value="${Number(y.id)}" ${Number(y.id) === Number(d.academic_year_id) ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}</select><button class="btn btn-outline" id="wp-eval" ${d.programs.length ? '' : 'disabled'}>${icon('clipboard-check')} Evaluasi</button><button class="btn btn-primary" id="wp-new" ${d.academic_year_id ? '' : 'disabled'}>${icon('plus')} Kegiatan</button>`, 'Kepala Sekolah')}
    ${!d.academic_year_id ? `<div class="card">${empty('Belum ada tahun ajaran. Operator perlu membuat tahun ajaran terlebih dahulu.', 'calendar-x')}</div>` : !d.programs.length ? `<div class="card empty-cta"><h3>Mulai dari papan program kerja sekolah</h3><p class="muted">Gunakan template yang ditranskripsi dari papan "Jadwal Program Kerja Kepala Sekolah" (40 kegiatan), lalu sesuaikan.</p><button class="btn btn-primary" id="wp-template">${icon('wand-sparkles')} Pakai template papan program kerja</button></div>` : `
    <div class="kpi-grid mb">${kpi('sun', 'Kegiatan harian hari ini', `${realizedToday}/${todayList.length}`, 'terealisasi', realizedToday === todayList.length && todayList.length ? 'ok' : '')}${kpi('calendar-days', 'Rencana bulan ini', `${realizedMonth}/${monthList.length}`, 'terealisasi')}${kpi('list-checks', 'Total kegiatan', d.programs.length)}${kpi('history', 'Catatan realisasi', d.programs.reduce((n, p) => n + p.logs.length, 0))}</div>
    ${Object.entries(CAT).map(([cat, [title, ic]]) => { const list = d.programs.filter((p) => p.category === cat); if (!list.length) return ''; const isDaily = cat === 'harian'; const isWeekly = cat === 'mingguan'; const isSem = cat === 'semester';
      const heads = isDaily ? DAYS.map(([, l]) => l) : isWeekly ? ['I', 'II', 'III', 'IV', 'V'] : isSem ? ['Sem I', 'Sem II'] : MONTHS.map(([, l]) => l);
      return `<section class="card mb wp-section wp-${cat}"><h3>${icon(ic)} ${esc(title)}</h3><div class="table-wrap"><table class="data compact wp-matrix"><thead><tr><th class="wp-title">Kegiatan</th>${heads.map((h) => `<th>${h}</th>`).join('')}<th>Realisasi</th></tr></thead><tbody>${list.map((p) => {
        const sched = p.schedule || {};
        const cells = isDaily ? DAYS.map(([n]) => [sched.days?.includes(n), n === dow && done(p, (x) => x === today)]) : isWeekly ? [1, 2, 3, 4, 5].map((w) => [sched.weeks?.includes(w), done(p, (x) => x.slice(0, 7) === today.slice(0, 7) && Math.ceil(Number(x.slice(8, 10)) / 7) === w)]) : isSem ? [1, 2].map((s) => [sched.semesters?.includes(s), done(p, (x) => (Number(x.slice(5, 7)) >= 7 ? 1 : 2) === s)]) : MONTHS.map(([m]) => [sched.months?.includes(m), done(p, (x) => Number(x.slice(5, 7)) === m)]);
        const last = p.logs[0];
        return `<tr><td class="wp-title">${esc(p.title)}${p.target ? `<div class="subtle">Sasaran: ${esc(p.target)}</div>` : ''}<div class="wp-row-actions"><button class="btn btn-primary btn-xs" data-log="${Number(p.id)}">${icon('check')} Catat realisasi</button><button class="btn btn-outline btn-xs" data-edit="${Number(p.id)}" aria-label="Ubah kegiatan" title="Ubah">${icon('pencil')}</button><button class="btn btn-ghost btn-xs" data-hist="${Number(p.id)}" aria-label="Riwayat realisasi" title="Riwayat">${icon('history')}</button></div></td>${cells.map(([plan, real]) => `<td class="wp-cell ${plan ? 'is-plan' : ''} ${real ? 'is-done' : ''}">${real ? icon('check') : plan ? '•' : ''}</td>`).join('')}<td class="subtle">${last ? `${fmtDate(last.executed_on)}<br>${esc({ done: 'Terlaksana', partial: 'Sebagian', postponed: 'Ditunda' }[last.status])}` : '—'}</td></tr>`; }).join('')}</tbody></table></div></section>`; }).join('')}`}`;
  const year = Number(d.academic_year_id);
  $('#wp-year', el).onchange = (e) => workProgramPage(el, Number(e.target.value));
  const tpl = $('#wp-template', el); if (tpl) tpl.onclick = () => withLoading(tpl, async () => { try { const r = await api('/records/work-programs/template', { method: 'POST', body: { academic_year_id: year } }); toast(r.message); workProgramPage(el, year); } catch (err) { toast(err.message, 'error'); } });
  const form = (p) => {
    const s = p?.schedule || {};
    const dlg = openModal(p ? 'Ubah kegiatan' : 'Tambah kegiatan program kerja', `<form id="wp-form"><div class="form-grid"><label class="field"><span>Kategori</span><select class="input" name="category">${Object.entries(CAT).map(([k, [l]]) => `<option value="${k}" ${p?.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="field"><span>Urutan</span><input class="input" type="number" name="sort_order" min="0" max="999" value="${Number(p?.sort_order || 0)}"></label>
      <label class="field full"><span>Kegiatan</span><textarea class="input" name="title" rows="2" minlength="5" maxlength="300" required>${esc(p?.title || '')}</textarea></label><label class="field"><span>Sasaran</span><input class="input" name="target" maxlength="300" value="${esc(p?.target || '')}"></label><label class="field"><span>Tugas/pelaksana</span><input class="input" name="executor" maxlength="200" value="${esc(p?.executor || 'Kepala Sekolah')}"></label></div>
      <fieldset class="mt"><legend>Jadwal pelaksanaan</legend><div class="checks"><strong class="subtle">Bulan:</strong>${MONTHS.map(([m, l]) => `<label class="check"><input type="checkbox" name="months" value="${m}" ${(s.months || []).includes(m) ? 'checked' : ''}> ${l}</label>`).join('')}</div><div class="checks mt"><strong class="subtle">Hari:</strong>${DAYS.map(([n, l]) => `<label class="check"><input type="checkbox" name="days" value="${n}" ${(s.days || []).includes(n) ? 'checked' : ''}> ${l}</label>`).join('')}</div><div class="checks mt"><strong class="subtle">Minggu ke:</strong>${[1, 2, 3, 4, 5].map((w) => `<label class="check"><input type="checkbox" name="weeks" value="${w}" ${(s.weeks || []).includes(w) ? 'checked' : ''}> ${w}</label>`).join('')}</div><div class="checks mt"><strong class="subtle">Semester:</strong>${[1, 2].map((x) => `<label class="check"><input type="checkbox" name="semesters" value="${x}" ${(s.semesters || []).includes(x) ? 'checked' : ''}> ${x === 1 ? 'Ganjil' : 'Genap'}</label>`).join('')}</div></fieldset>
      <div class="form-actions">${p ? `<button type="button" class="btn btn-danger" data-archive>${icon('archive')} Arsipkan</button>` : ''}<button class="btn btn-primary" type="submit">${icon('save')} Simpan</button></div></form>`);
    const f = dlg.querySelector('form');
    const vals = (n) => [...f.querySelectorAll(`[name="${n}"]:checked`)].map((i) => Number(i.value));
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => { try { const body = { academic_year_id: year, category: f.category.value, title: f.title.value.trim(), target: f.target.value.trim(), executor: f.executor.value.trim(), sort_order: Number(f.sort_order.value || 0), schedule: { months: vals('months'), days: vals('days'), weeks: vals('weeks'), semesters: vals('semesters') } }; const r = await api(`/records/work-programs${p ? `/${p.id}` : ''}`, { method: p ? 'PUT' : 'POST', body }); toast(r.message); dlg.close(); workProgramPage(el, year); } catch (err) { toast(err.message, 'error'); } }); };
    const ar = f.querySelector('[data-archive]'); if (ar) ar.onclick = async () => { if (!(await confirmDialog({ title: 'Arsipkan kegiatan?', message: 'Kegiatan tidak tampil lagi; riwayat realisasi tetap tersimpan.', confirmText: 'Arsipkan', danger: true }))) return; try { const r = await api(`/records/work-programs/${p.id}`, { method: 'DELETE' }); toast(r.message); workProgramPage(el, year); } catch (err) { toast(err.message, 'error'); } };
    icons();
  };
  const nb = $('#wp-new', el); if (nb) nb.onclick = () => form(null);
  el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => form(d.programs.find((p) => Number(p.id) === Number(b.dataset.edit))); });
  el.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => {
    const p = d.programs.find((x) => Number(x.id) === Number(b.dataset.log));
    const dlg = openModal('Catat realisasi kegiatan', `<p class="subtle">${esc(p?.title || '')}</p><form id="wl-form" novalidate><div class="form-grid">
      <label class="field"><span>Tanggal pelaksanaan <span class="req">*</span></span><input class="input" type="date" name="executed_on" value="${today}" max="${today}" required></label>
      <label class="field"><span>Status</span><select class="input" name="status"><option value="done">Terlaksana</option><option value="partial">Terlaksana sebagian</option><option value="postponed">Ditunda</option></select></label>
      <label class="field full"><span>Catatan / hasil / tindak lanjut</span><textarea class="input" name="notes" rows="3" maxlength="1000"></textarea></label>
      <label class="field full"><span>Bukti pelaksanaan (opsional · JPG/PNG/WEBP/PDF ≤ 4 MB)</span><input class="input" type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf"><span class="help">Mis. foto kegiatan, daftar hadir rapat, atau dokumen hasil.</span></label></div>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">${icon('save')} Simpan</button></div></form>`);
    const f = dlg.querySelector('form'); dlg.querySelector('[data-x]').onclick = () => dlg.close();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      const fd = new FormData(f); if (!f.file.files.length) fd.delete('file');
      try { const r = await api(`/records/work-programs/${b.dataset.log}/logs`, { method: 'POST', form: fd }); toast(r.message); dlg.close(); workProgramPage(el, year); } catch (err) { toast(err.message, 'error'); }
    }); };
    icons();
  }; });
  el.querySelectorAll('[data-hist]').forEach((b) => { b.onclick = () => { const p = d.programs.find((x) => Number(x.id) === Number(b.dataset.hist)); openModal('Riwayat realisasi', `<p><strong>${esc(p.title)}</strong></p>${p.logs.length ? `<ol class="timeline">${p.logs.map((l) => `<li><strong>${fmtDate(l.executed_on)} · ${esc({ done: 'Terlaksana', partial: 'Sebagian', postponed: 'Ditunda' }[l.status])}</strong><span class="subtle">${esc(l.created_by_name)} · ${fmtDateTime(l.created_at)}</span>${l.notes ? `<p>${esc(l.notes)}</p>` : ''}${l.has_evidence ? `<a class="btn btn-outline btn-xs" href="/api/records/work-programs/logs/${Number(l.id)}/evidence" target="_blank" rel="noopener">${icon('paperclip')} Bukti pelaksanaan</a>` : ''}</li>`).join('')}</ol>` : empty('Belum ada realisasi.', 'history')}`); }; });
  const ev = $('#wp-eval', el); if (ev) ev.onclick = () => withLoading(ev, () => workProgramEvaluation(year).catch((err) => toast(err.message, 'error')));
  icons();
}

// Evaluasi pelaksanaan program kerja (dasar laporan akhir tahun Kepala Sekolah).
const CAT_LABEL = { awal_tahun: 'Awal tahun pelajaran', harian: 'Harian (30 hari terakhir)', mingguan: 'Mingguan', bulanan: 'Bulanan', semester: 'Semester', akhir_tahun: 'Akhir tahun pelajaran' };
const pctTxt = (n) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`);
async function workProgramEvaluation(yearId) {
  const e = (await api(`/records/work-programs/evaluation?academic_year_id=${yearId}`)).data;
  const rateChip = (r) => (r === null ? '<span class="subtle">belum jatuh tempo</span>' : r >= 80 ? chip(pctTxt(r), 'ok') : r >= 50 ? chip(pctTxt(r), 'warn') : chip(pctTxt(r), 'bad'));
  const table = `<table class="data compact"><thead><tr><th>Kelompok kegiatan</th><th class="num">Kegiatan</th><th class="num">Jadwal jatuh tempo</th><th class="num">Terealisasi</th><th>Tingkat realisasi</th></tr></thead><tbody>${e.by_category.map((c) => `<tr><td>${esc(CAT_LABEL[c.category] || c.category)}</td><td class="num">${c.programs}</td><td class="num">${c.planned}</td><td class="num">${String(c.realized).replace('.', ',')}</td><td>${rateChip(c.rate)}</td></tr>`).join('')}</tbody></table>`;
  const attention = e.attention.length ? `<table class="data compact"><thead><tr><th>Kegiatan</th><th>Kelompok</th><th class="num">Realisasi</th><th>Catatan terakhir</th></tr></thead><tbody>${e.attention.map((i) => `<tr><td>${esc(i.title)}</td><td>${esc(CAT_LABEL[i.category] || i.category)}</td><td class="num">${String(i.realized).replace('.', ',')}/${i.planned} · ${pctTxt(i.rate)}</td><td class="subtle">${i.last_log ? `${fmtDate(i.last_log.executed_on)} · ${esc(i.last_log.notes || '')}` : 'Belum ada realisasi'}</td></tr>`).join('')}</tbody></table>` : '<p class="subtle">Tidak ada kegiatan dengan realisasi di bawah 50%.</p>';
  const dlg = openModal(`Evaluasi Program Kerja · ${e.year.name}`, `<p class="subtle">Per ${fmtDate(e.as_of)}. Dihitung dari jadwal yang sudah jatuh tempo dibandingkan catatan realisasi (terlaksana = 1, sebagian = 0,5, ditunda = 0).</p>
    <div class="kpi-grid mb">${kpi('gauge', 'Tingkat realisasi', pctTxt(e.overall_rate), `${String(e.realized).replace('.', ',')} dari ${e.planned} jadwal`, e.overall_rate !== null && e.overall_rate < 70 ? 'warn' : 'ok')}</div>
    <h4>Rekap per kelompok</h4><div class="table-wrap mb">${table}</div><h4>Perlu perhatian (realisasi &lt; 50%)</h4><div class="table-wrap">${attention}</div>
    <div class="form-actions"><button class="btn btn-outline" data-print>${icon('printer')} Cetak laporan evaluasi</button></div>`);
  dlg.querySelector('[data-print]').onclick = () => {
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) { toast('Izinkan pop-up untuk mencetak laporan.', 'error'); return; }
    w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Evaluasi Program Kerja ${esc(e.year.name)}</title><link rel="stylesheet" href="/css/app.css"></head><body class="print-body"><h2>LAPORAN EVALUASI PROGRAM KERJA KEPALA SEKOLAH</h2><p>Tahun pelajaran ${esc(e.year.name)} · per ${fmtDate(e.as_of)} · tingkat realisasi ${pctTxt(e.overall_rate)}</p><h3>Rekap per kelompok</h3>${table}<h3>Kegiatan yang perlu perhatian</h3>${attention}
      <h3>Rincian kegiatan</h3><table class="data compact"><thead><tr><th>No</th><th>Kegiatan</th><th>Kelompok</th><th class="num">Realisasi</th></tr></thead><tbody>${e.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.title)}</td><td>${esc(CAT_LABEL[i.category] || i.category)}</td><td class="num">${i.planned ? `${String(i.realized).replace('.', ',')}/${i.planned} · ${pctTxt(i.rate)}` : '—'}</td></tr>`).join('')}</tbody></table>
      <div class="receipt-sign"><div>Kepala Sekolah<br><br><br><strong>&nbsp;</strong></div></div></body></html>`);
    w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch { /* cetak manual */ } }, 600);
  };
  icons();
}
