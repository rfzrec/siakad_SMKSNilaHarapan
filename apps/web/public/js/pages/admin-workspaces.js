import { api } from '../api.js';
import { esc, icon, toast, withLoading, attachPasswordToggles, icons, openModal, showErrors, fmtDateTime, chip, empty, confirmDialog, $$ } from '../ui.js';
import { WORKSPACE_FEATURES } from './dashboard.js';

const dashHead = (title, sub, eyebrow = 'Admin Sekolah') => `<div class="dash-head"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1><p class="muted dash-sub">${esc(sub)}</p></div></div>`;
const descriptions = {
  operator: 'Akademik & kesiswaan, buku induk, verifikasi nilai rapor (e-Rapor), validasi presensi murid, audit selfie presensi guru, revisi presensi, PKL, bantuan, dan kelulusan.',
  tu: 'Tata usaha: Website & Branding, pengumuman, keuangan murid (SPP), inventaris, surat & rapat, serta operasional dan honor guru.',
  admin_ppdb: 'Sistem Penerimaan Murid Baru (SPMB): pendaftar, verifikasi berkas, periode, jalur & kuota, seleksi, pengumuman, dan FAQ.',
};
const ICON = { operator: 'briefcase', tu: 'landmark', admin_ppdb: 'user-plus' };
const pw = (name, label, auto = 'current-password', extra = '') => `<label class="field"><span>${esc(label)}</span><input class="input" type="password" name="${name}" autocomplete="${auto}" required ${extra}></label>`;
const NEW_PW_HELP = '<span class="help">Minimal 8 karakter, mengandung huruf dan angka. Jangan gunakan sandi yang sama dengan ruang kerja lain.</span>';

function dialogForm(title, html, onSubmit, submitText = 'Simpan') {
  const d = openModal(title, `<form novalidate class="ws-dialog">${html}<div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">${submitText}</button></div></form>`);
  const f = d.querySelector('form'); d.querySelector('[data-x]').onclick = () => d.close();
  attachPasswordToggles(d);
  f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => { try { await onSubmit(f, d); } catch (err) { showErrors(f, err); } }); };
  icons();
  return d;
}

export async function page(el) {
  let meta = {};
  const reload = async () => {
    const r = await api('/admin-workspaces'); meta = r.meta || {};
    const rows = r.data;
    el.innerHTML = `${dashHead('Ruang Kerja', 'Setiap ruang kerja dipegang petugas berbeda dan memiliki kata sandi tersendiri. Ruang kerja otomatis terkunci setelah 30 menit.')}
      <div class="grid g-3">${rows.map((x) => `<section class="card workspace-card ${x.unlocked ? 'is-open' : ''}" id="ws-${x.code}">
      <div class="row between"><div class="ws-title"><span class="ws-ic">${icon(ICON[x.code])}</span><h3>${esc(x.label)}</h3></div><span class="badge ${x.unlocked ? 'b-ok' : x.configured ? 'b-warn' : 'b-neutral'}">${icon(x.unlocked ? 'lock-open' : 'lock')} ${x.unlocked ? 'Terbuka' : x.configured ? 'Terkunci' : 'Belum disetel'}</span></div>
      <p class="muted">${esc(descriptions[x.code])}</p>
      ${x.configured ? `<dl class="ws-holder"><div><dt>Pemegang</dt><dd>${x.holder_name ? esc(x.holder_name) : '<span class="subtle">Belum dicatat</span>'}${x.holder_is_me ? ' · akun Anda' : ''}</dd></div><div><dt>Email pemulihan</dt><dd>${x.recovery_email ? `${esc(x.recovery_email)} ${x.recovery_verified ? chip('Terverifikasi', 'ok', 'badge-check') : chip('Belum diverifikasi', 'warn')}` : '<span class="subtle">Belum diisi</span>'}</dd></div>${x.password_changed_at ? `<div><dt>Sandi diperbarui</dt><dd>${fmtDateTime(x.password_changed_at)}</dd></div>` : ''}</dl>` : ''}
      ${x.recovery_request ? `<div class="notice ${x.recovery_request.status === 'approved' ? 'ok' : 'warn'}">${icon(x.recovery_request.status === 'approved' ? 'key-round' : 'hourglass')}<span>${x.recovery_request.status === 'approved' ? 'Permintaan pemulihan disetujui Superadmin. Minta kode langsung kepada Superadmin lalu masukkan di sini.' : 'Permintaan pemulihan menunggu verifikasi Superadmin.'}</span></div>` : ''}
      ${x.unlocked ? `<div class="ws-feature-list">${WORKSPACE_FEATURES[x.code].map(([route, label, ic]) => `<a href="/dashboard/${route}">${icon(ic)} ${esc(label)}</a>`).join('')}</div>`
        : x.configured ? `<form data-unlock="${x.code}">${pw('password', `Kata sandi ${x.label}`)}<button class="btn btn-primary" type="submit">${icon('lock-open')} Buka ruang kerja</button></form>`
          : `<form data-setup="${x.code}"><p class="subtle">Diisi oleh petugas yang akan memegang ruang kerja ini.</p><label class="field"><span>Nama lengkap pemegang</span><input class="input" name="holder_name" required minlength="3" maxlength="150"></label><label class="field"><span>Email pribadi pemegang (pemulihan)</span><input class="input" type="email" name="recovery_email" required autocomplete="email"></label>${pw('current_password', 'Kata sandi akun Admin Sekolah')}${pw('workspace_password', `Buat kata sandi ${x.label}`, 'new-password', 'minlength="8"')}${NEW_PW_HELP}<button class="btn btn-primary" type="submit">${icon('key-round')} Buat kata sandi & buka</button></form>`}
      ${x.configured ? `<div class="ws-actions">${x.unlocked ? `<button class="btn btn-outline btn-sm" data-lock="${x.code}">${icon('lock')} Kunci</button>` : ''}<button class="btn btn-outline btn-sm" data-change="${x.code}">${icon('key-round')} Ganti sandi</button><button class="btn btn-outline btn-sm" data-holder="${x.code}">${icon('user-check')} Data pemegang</button>${x.recovery_request?.status === 'approved' ? `<button class="btn btn-primary btn-sm" data-ticket="${x.code}">${icon('ticket')} Masukkan kode Superadmin</button>` : `<button class="btn btn-ghost btn-sm" data-forgot="${x.code}">${icon('life-buoy')} Lupa sandi</button>`}</div>` : ''}
      </section>`).join('')}</div>
      <section class="card mt ws-flow"><h3>${icon('shield-check')} Cara sistem memastikan pengganti sandi adalah pemegang yang sah</h3>
        <ol><li><strong>Ganti sandi</strong> — wajib sandi akun Admin <em>dan</em> sandi ruang kerja lama. Mengetahui sandi akun Admin saja tidak cukup.</li>
        <li><strong>Lupa sandi · OTP email</strong> — kode 6 digit dikirim ke email pribadi pemegang yang sudah diverifikasi (berlaku ${meta.otp_minutes || 10} menit, maks. 5 percobaan), harus diminta dari akun Admin milik pemegang.</li>
        <li><strong>Lupa sandi · verifikasi Superadmin</strong> — bila email tidak dapat diakses atau pemegang berganti: Superadmin memverifikasi identitas secara langsung, lalu menyerahkan kode sekali pakai (${meta.ticket_minutes || 30} menit). Superadmin tidak pernah mengetahui sandi baru.</li>
        <li>Setiap penggantian mengunci semua sesi yang sedang membuka ruang kerja tersebut, memberi notifikasi ke Admin Sekolah dan Superadmin, mengirim email peringatan ke pemegang, dan tercatat di audit log.</li></ol>
        ${meta.email_channel ? (meta.email_dev_log ? `<p class="subtle">${icon('info')} Mode pengembangan: layanan email belum dikonfigurasi, kode OTP ditulis pada log server (<code>docker compose logs identity-service</code>).</p>` : '') : `<p class="notice warn">${icon('mail-x')}<span>Layanan email (RESEND_API_KEY) belum dikonfigurasi, sehingga jalur OTP email tidak tersedia. Pemulihan menggunakan verifikasi Superadmin.</span></p>`}</section>`;
    attachPasswordToggles(el);
    const done = (msg) => { toast(msg); reload(); };
    $$('[data-unlock]', el).forEach((form) => { form.onsubmit = (e) => { e.preventDefault(); withLoading(form.querySelector('button[type=submit]'), async () => { try { const r = await api(`/admin-workspaces/${form.dataset.unlock}/unlock`, { method: 'POST', body: { password: form.password.value } }); done(r.message); } catch (err) { toast(err.message, 'error'); } }); }; });
    $$('[data-lock]', el).forEach((b) => { b.onclick = () => withLoading(b, async () => { try { const r = await api(`/admin-workspaces/${b.dataset.lock}/lock`, { method: 'POST', body: {} }); done(r.message); } catch (err) { toast(err.message, 'error'); } }); });
    $$('[data-setup]', el).forEach((form) => { form.onsubmit = (e) => { e.preventDefault(); withLoading(form.querySelector('button[type=submit]'), async () => {
      try {
        const code = form.dataset.setup;
        const r = await api(`/admin-workspaces/${code}/password`, { method: 'PUT', body: { holder_name: form.holder_name.value.trim(), recovery_email: form.recovery_email.value.trim(), current_password: form.current_password.value, workspace_password: form.workspace_password.value } });
        toast(r.message); await reload();
        if (r.data?.verification) verifyEmailDialog(code, r.data.verification);
      } catch (err) { showErrors(form, err); }
    }); }; });
    $$('[data-change]', el).forEach((b) => { b.onclick = () => { const x = rows.find((w) => w.code === b.dataset.change);
      dialogForm(`Ganti sandi ${x.label}`, `<p class="subtle">Hanya pemegang yang mengetahui sandi lama yang dapat mengganti sandi. Lupa sandi lama? Gunakan "Lupa sandi".</p>${pw('current_password', 'Kata sandi akun Admin Sekolah')}${pw('old_workspace_password', `Kata sandi ${x.label} saat ini`)}${pw('workspace_password', 'Kata sandi baru', 'new-password', 'minlength="8"')}${NEW_PW_HELP}${pw('confirm', 'Ulangi kata sandi baru', 'new-password')}`,
        async (f, d) => { if (f.workspace_password.value !== f.confirm.value) throw new Error('Konfirmasi kata sandi baru tidak sama.'); const r = await api(`/admin-workspaces/${x.code}/password`, { method: 'PUT', body: { current_password: f.current_password.value, old_workspace_password: f.old_workspace_password.value, workspace_password: f.workspace_password.value } }); d.close(); done(r.message); }, 'Ganti sandi'); }; });
    $$('[data-holder]', el).forEach((b) => { b.onclick = () => { const x = rows.find((w) => w.code === b.dataset.holder);
      dialogForm(`Data pemegang ${x.label}`, `<p class="subtle">Email pemulihan adalah email <strong>pribadi</strong> pemegang (bukan email bersama sekolah). Perubahan email wajib diverifikasi dengan kode.</p><label class="field"><span>Nama lengkap pemegang</span><input class="input" name="holder_name" value="${esc(x.holder_name || '')}" required minlength="3"></label><label class="field"><span>Email pemulihan</span><input class="input" type="email" name="recovery_email" placeholder="${esc(x.recovery_email || 'nama@email.com')}" required></label>${pw('workspace_password', `Kata sandi ${x.label} saat ini`)}`,
        async (f, d) => { const r = await api(`/admin-workspaces/${x.code}/holder`, { method: 'PUT', body: { holder_name: f.holder_name.value.trim(), recovery_email: f.recovery_email.value.trim(), workspace_password: f.workspace_password.value } }); d.close(); toast(r.message); await reload(); if (r.data?.verification) verifyEmailDialog(x.code, r.data.verification); }); }; });
    $$('[data-forgot]', el).forEach((b) => { b.onclick = () => forgotDialog(rows.find((w) => w.code === b.dataset.forgot)); });
    $$('[data-ticket]', el).forEach((b) => { b.onclick = () => resetDialog(rows.find((w) => w.code === b.dataset.ticket), 'superadmin_ticket'); });
    icons();
    const pre = new URLSearchParams(location.search).get('recover'); if (pre && rows.find((w) => w.code === pre && w.configured)) { history.replaceState(null, '', '/dashboard/workspaces'); forgotDialog(rows.find((w) => w.code === pre)); }
  };

  const verifyEmailDialog = (code, v) => {
    dialogForm('Verifikasi email pemulihan', `<p>${v.sent ? `Kode 6 digit dikirim ke <strong>${esc(v.email)}</strong>${v.channel === 'dev_log' ? ' (mode pengembangan: lihat log server)' : ''}. Berlaku ${v.expires_in_minutes} menit.` : 'Layanan email belum dikonfigurasi sehingga kode tidak dapat dikirim. Email tersimpan sebagai belum terverifikasi; pemulihan memakai verifikasi Superadmin.'}</p>${v.sent ? '<label class="field"><span>Kode verifikasi</span><input class="input mono" name="code" inputmode="numeric" maxlength="6" required autocomplete="one-time-code"></label>' : ''}`,
      async (f, d) => { if (!v.sent) { d.close(); return; } const r = await api(`/admin-workspaces/${code}/holder/verify`, { method: 'POST', body: { code: f.code.value } }); d.close(); toast(r.message); reload(); }, v.sent ? 'Verifikasi' : 'Tutup');
  };

  const forgotDialog = (x) => {
    const emailReady = x.recovery_email && x.recovery_verified && meta.email_channel;
    const d = openModal(`Lupa sandi ${x.label}`, `<p class="subtle">Pilih cara membuktikan bahwa Anda pemegang sah ruang kerja ${esc(x.label)}${x.holder_name ? ` (${esc(x.holder_name)})` : ''}.</p>
      <div class="ws-methods"><button type="button" class="ws-method" data-m="email" ${emailReady ? '' : 'disabled'}><span class="ws-ic">${icon('mail-check')}</span><span><strong>Kode OTP ke email pemegang</strong><span class="subtle">${emailReady ? `Dikirim ke ${esc(x.recovery_email)}. Harus dari akun Admin milik pemegang.` : 'Tidak tersedia: email pemulihan belum terverifikasi atau layanan email belum aktif.'}</span></span></button>
      <button type="button" class="ws-method" data-m="super"><span class="ws-ic">${icon('user-round-check')}</span><span><strong>Verifikasi oleh Superadmin</strong><span class="subtle">Untuk email hilang atau pemegang berganti. Superadmin memverifikasi identitas Anda secara langsung lalu menyerahkan kode sekali pakai.</span></span></button></div>`);
    d.querySelector('[data-m="email"]').onclick = () => { d.close(); dialogForm(`OTP pemulihan ${x.label}`, `<p class="subtle">Masukkan sandi akun Admin Sekolah untuk mengirim kode ke ${esc(x.recovery_email)}.</p>${pw('current_password', 'Kata sandi akun Admin Sekolah')}`,
      async (f, dd) => { const r = await api(`/admin-workspaces/${x.code}/recovery/email-otp`, { method: 'POST', body: { current_password: f.current_password.value } }); dd.close(); toast(r.message); resetDialog(x, 'email_otp'); }, 'Kirim kode'); };
    d.querySelector('[data-m="super"]').onclick = () => { d.close(); dialogForm(`Minta verifikasi Superadmin · ${x.label}`, `<p class="subtle">Superadmin akan menghubungi atau menemui Anda untuk memverifikasi identitas (mis. tatap muka dengan kartu identitas). Kode pemulihan hanya diserahkan langsung kepada pemegang.</p><label class="field"><span>Nama lengkap Anda (pemegang)</span><input class="input" name="holder_name" value="${esc(x.holder_name || '')}" required minlength="3"></label><label class="field"><span>Alasan</span><textarea class="input" name="reason" rows="3" minlength="10" required placeholder="Mis. lupa sandi setelah cuti; pemegang baru menggantikan petugas lama"></textarea></label>${pw('current_password', 'Kata sandi akun Admin Sekolah')}`,
      async (f, dd) => { const r = await api(`/admin-workspaces/${x.code}/recovery/request`, { method: 'POST', body: { holder_name: f.holder_name.value.trim(), reason: f.reason.value.trim(), current_password: f.current_password.value } }); dd.close(); done2(r.message); }, 'Kirim permintaan'); };
    icons();
  };
  const done2 = (msg) => { toast(msg); reload(); };

  const resetDialog = (x, method) => {
    dialogForm(`Tetapkan sandi baru ${x.label}`, `<p class="subtle">${method === 'email_otp' ? `Masukkan kode 6 digit dari email pemegang (berlaku ${meta.otp_minutes || 10} menit).` : 'Masukkan kode pemulihan yang diserahkan langsung oleh Superadmin (format XXXXX-XXXXX).'}</p>
      <label class="field"><span>${method === 'email_otp' ? 'Kode OTP' : 'Kode pemulihan'}</span><input class="input mono" name="code" required autocomplete="one-time-code" ${method === 'email_otp' ? 'inputmode="numeric" maxlength="6"' : 'maxlength="11"'}></label>${pw('current_password', 'Kata sandi akun Admin Sekolah')}${pw('workspace_password', 'Kata sandi baru', 'new-password', 'minlength="8"')}${NEW_PW_HELP}${pw('confirm', 'Ulangi kata sandi baru', 'new-password')}`,
    async (f, d) => { if (f.workspace_password.value !== f.confirm.value) throw new Error('Konfirmasi kata sandi baru tidak sama.'); const r = await api(`/admin-workspaces/${x.code}/recovery/reset`, { method: 'POST', body: { method, code: f.code.value.trim(), current_password: f.current_password.value, workspace_password: f.workspace_password.value } }); d.close(); done2(r.message); }, 'Pulihkan & buka');
  };
  await reload();
}

// ===== Superadmin: antrean verifikasi pemulihan sandi ruang kerja =====
const RS = { pending: ['Menunggu verifikasi', 'warn'], approved: ['Disetujui · kode aktif', 'info'], used: ['Selesai', 'ok'], rejected: ['Ditolak', 'bad'], expired: ['Kedaluwarsa', 'neutral'], cancelled: ['Dibatalkan', 'neutral'] };
export async function recoveryRequestsPage(el) {
  const rows = (await api('/admin-workspaces/recovery-requests')).data;
  el.innerHTML = `${dashHead('Pemulihan Ruang Kerja', 'Verifikasi identitas pemegang ruang kerja Admin Sekolah sebelum menyetujui pemulihan kata sandi.', 'Superadmin · Keamanan')}
    <div class="notice mb">${icon('shield-alert')}<span><strong>Prosedur verifikasi:</strong> temui atau telepon langsung pemegang yang terdaftar (bukan nomor dari permintaan), cocokkan identitas resmi, lalu catat cara verifikasi. Kode pemulihan hanya tampil sekali dan wajib diserahkan langsung kepada pemegang — jangan dikirim lewat pesan grup.</span></div>
    ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Diajukan</th><th>Ruang kerja</th><th>Pemohon</th><th>Pemegang terdaftar</th><th>Alasan</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td>${fmtDateTime(r.created_at)}</td><td><strong>${esc(r.label)}</strong></td><td>${esc(r.claimed_holder_name || '—')}<div class="subtle">akun ${esc(r.requested_by_name)}</div></td><td>${esc(r.registered_holder || '—')}<div class="subtle">${esc(r.registered_email || 'email belum diisi')}</div></td><td>${esc(r.request_reason || '')}${r.decision_note ? `<div class="subtle">Catatan: ${esc(r.decision_note)}${r.decided_by_name ? ` — ${esc(r.decided_by_name)}` : ''}</div>` : ''}</td><td>${chip(RS[r.status][0], RS[r.status][1])}${r.status === 'approved' && r.expires_at ? `<div class="subtle">s.d. ${fmtDateTime(r.expires_at)}</div>` : ''}</td>
      <td>${r.status === 'pending' ? `<div class="row nowrap"><button class="btn btn-primary btn-sm" data-approve="${r.id}">${icon('badge-check')} Verifikasi & setujui</button><button class="btn btn-ghost btn-sm" data-reject="${r.id}">Tolak</button></div>` : r.status === 'approved' ? `<button class="btn btn-ghost btn-sm" data-reject="${r.id}">Batalkan kode</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Belum ada permintaan pemulihan.', 'shield-check')}</div>`}`;
  $$('[data-approve]', el).forEach((b) => { b.onclick = () => { const r = rows.find((x) => Number(x.id) === Number(b.dataset.approve));
    dialogForm(`Setujui pemulihan ${r.label}`, `<p>Pemohon: <strong>${esc(r.claimed_holder_name || '')}</strong> (akun ${esc(r.requested_by_name)}). Pemegang terdaftar: <strong>${esc(r.registered_holder || '—')}</strong>.</p>
      <label class="field"><span>Cara verifikasi identitas <span class="req">*</span></span><textarea class="input" name="verification_note" rows="3" minlength="10" required placeholder="Mis. tatap muka di ruang TU 12/11/2026 09.10, KTP dicocokkan dengan data pegawai"></textarea></label>
      <details class="mt"><summary>Pemegang berganti? Perbarui data pemegang</summary><label class="field mt"><span>Nama pemegang baru</span><input class="input" name="new_holder_name"></label><label class="field"><span>Email pemulihan baru (wajib diverifikasi ulang oleh pemegang)</span><input class="input" type="email" name="new_recovery_email"></label></details>
      ${pw('current_password', 'Kata sandi akun Superadmin Anda')}`,
    async (f, d) => {
      const res = await api(`/admin-workspaces/recovery-requests/${r.id}/approve`, { method: 'POST', body: { verification_note: f.verification_note.value.trim(), new_holder_name: f.new_holder_name.value.trim(), new_recovery_email: f.new_recovery_email.value.trim(), current_password: f.current_password.value } });
      d.close();
      openModal('Kode pemulihan sekali pakai', `<p>${esc(res.message)}</p><div class="ws-ticket mono" aria-label="Kode pemulihan">${esc(res.data.recovery_code)}</div><p class="subtle">Berlaku ${res.data.expires_in_minutes} menit. Pemegang memasukkannya pada menu Ruang Kerja → "Masukkan kode Superadmin" bersama sandi akun Admin dan sandi baru.</p>`);
      recoveryRequestsPage(el).catch(() => {});
    }, 'Setujui & buat kode'); }; });
  $$('[data-reject]', el).forEach((b) => { b.onclick = async () => { const c = await confirmDialog({ title: 'Tolak/batalkan permintaan?', message: 'Pemohon menerima notifikasi beserta alasan.', danger: true, confirmText: 'Tolak', notes: 'Alasan', notesRequired: true }); if (!c) return; try { const r = await api(`/admin-workspaces/recovery-requests/${b.dataset.reject}/reject`, { method: 'POST', body: { note: c.notes } }); toast(r.message); recoveryRequestsPage(el); } catch (e) { toast(e.message, 'error'); } }; });
  icons();
}
