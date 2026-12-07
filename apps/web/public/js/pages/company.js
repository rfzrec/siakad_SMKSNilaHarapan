import { api } from '../api.js';
import { esc, icon, paragraphs, isPlaceholder, fmtDate, empty } from '../ui.js';

const COLL = {
  programs: { title: 'Program Keahlian', base: '/program-keahlian', ic: 'cpu', intro: 'Program keahlian yang diselenggarakan sekolah.' },
  facilities: { title: 'Fasilitas Sekolah', base: '/fasilitas', ic: 'building-2', intro: 'Sarana dan prasarana pendukung pembelajaran.' },
  news: { title: 'Berita & Artikel', base: '/berita', ic: 'newspaper', intro: 'Kabar terbaru dan tulisan dari lingkungan sekolah.' },
  announcements: { title: 'Pengumuman Umum', base: '/pengumuman', ic: 'megaphone', intro: 'Pengumuman resmi sekolah untuk masyarakat.' },
  gallery: { title: 'Galeri Foto', base: '/galeri', ic: 'image', intro: 'Dokumentasi kegiatan sekolah.' },
  achievements: { title: 'Prestasi', base: '/prestasi', ic: 'trophy', intro: 'Capaian siswa dan sekolah.' },
  extracurriculars: { title: 'Ekstrakurikuler', base: '/ekstrakurikuler', ic: 'users', intro: 'Kegiatan pengembangan minat dan bakat siswa.' },
  events: { title: 'Kegiatan Sekolah', base: '/kegiatan', ic: 'calendar-days', intro: 'Agenda dan dokumentasi kegiatan resmi sekolah.' },
  staff_profiles: { title: 'Kepala Sekolah, Guru & Staf', base: '/guru-staf', ic: 'graduation-cap', intro: 'Informasi publik pimpinan, guru, dan staf sekolah.' },
};
const ADDRESS = 'Jl. Binjai Km 11,2, Mulyorejo, Sunggal, Deli Serdang, Sumatera Utara';

const pageHead = (title, crumb, lead) => `<section class="page-head company-page-head"><div class="container"><nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Company Profile</a><span aria-hidden="true">/</span><span>${esc(crumb)}</span></nav><h1 data-testid="page-title" data-split>${esc(title)}</h1>${lead ? `<p class="muted prose" data-reveal>${esc(lead)}</p>` : ''}</div></section>`;
const placeholderNote = `<div class="placeholder-note mb" data-testid="placeholder-note">${icon('info')}<span>Sebagian informasi resmi belum dilengkapi. Konten akan diperbarui oleh pihak sekolah melalui CMS.</span></div>`;

const profile = async () => (await api('/public/profile')).data;
const listOf = async (c, n = 6, extra = '') => (await api(`/public/content/${c}?page_size=${n}${extra}`)).data;
// Varian yang juga mengembalikan jumlah total (untuk statistik beranda).
const listWithTotal = async (c, n, extra = '') => {
  const r = await api(`/public/content/${c}?page_size=${n}${extra}`);
  return { items: r.data || [], total: Number(r.meta?.total ?? (r.data || []).length) };
};

function card(c, item) {
  const meta = COLL[c];
  return `<a class="card hover card-link spotlight" href="${meta.base}/${esc(item.slug)}" data-reveal data-testid="content-card-${esc(item.slug)}">
    <div class="thumb">${item.image_path ? `<img src="${esc(item.image_path)}" alt="${esc(item.title)}" loading="lazy">` : icon(meta.ic)}</div>
    ${item.published_at && c !== 'programs' && c !== 'facilities' ? `<div class="subtle">${fmtDate(item.published_at)}</div>` : ''}
    <h3>${esc(item.title)}</h3>${item.staff_role ? `<p class="subtle">${esc(({principal:'Kepala Sekolah',teacher:'Guru',staff:'Staf',organization:'Struktur Organisasi'})[item.staff_role] || item.staff_role)}</p>` : ''}${item.starts_at ? `<p class="subtle">${fmtDate(item.starts_at)}${item.location ? ` · ${esc(item.location)}` : ''}</p>` : ''}<p class="muted">${esc(item.summary || '')}</p></a>`;
}

// ===== Beranda Company Profile =====
// Arah visual: diadaptasi dari landing page sinematik "Kage" (hero gelap berlapis foto, judul besar,
// kata raksasa di dasar hero, navigasi bab bernomor, baris statistik bergaris tipis, kartu bab, galeri
// bento) namun memakai palet sekolah (biru tua + emas) dan tetap mengikuti tema terang/gelap.
const no2 = (n) => String(n).padStart(2, '0');
const firstParagraph = (t, max = 360) => {
  const p = String(t || '').split(/\n{2,}|\n/).map((x) => x.trim()).find((x) => x && !isPlaceholder(x) && !/^\[/.test(x)) || '';
  return p.length > max ? `${p.slice(0, max).replace(/\s+\S*$/, '')}…` : p;
};
const PILLARS = [
  ['wrench', 'Kompetensi Kejuruan', 'Pembelajaran teori dan praktik yang terarah sesuai program keahlian yang diselenggarakan sekolah.'],
  ['shield-check', 'Pembentukan Karakter', 'Kedisiplinan, etika, dan tanggung jawab ditanamkan melalui keseharian dan budaya sekolah.'],
  ['briefcase-business', 'Praktik Kerja Lapangan', 'Pengalaman kerja nyata melalui program PKL/prakerin untuk mengenal dunia usaha dan industri.'],
  ['monitor-smartphone', 'Layanan Digital Terpadu', 'SPMB daring, presensi, e-rapor, dan informasi akademik tersedia dalam satu portal sekolah.'],
];
const VALUES = ['Pendidikan Kejuruan', 'Karakter', 'Kompetensi', 'Teknologi', 'Praktik Kerja', 'Siap Kerja & Berwirausaha'];

const sectionLabel = (n, text, light) => `<div class="kg-label${light ? ' is-light' : ''}" data-reveal><span class="kg-label-no">${no2(n)}</span><span class="kg-label-line" aria-hidden="true"></span><span>${esc(text)}</span></div>`;

function chapterCard(c, item, i) {
  const meta = COLL[c];
  return `<a class="kg-chapter spotlight" href="${meta.base}/${esc(item.slug)}" data-reveal data-testid="content-card-${esc(item.slug)}">
    <div class="kg-chapter-top"><span class="kg-no">${no2(i + 1)}</span><span class="kg-chapter-ic">${icon(meta.ic)}</span></div>
    ${item.image_path ? `<div class="kg-chapter-media"><img src="${esc(item.image_path)}" alt="${esc(item.title)}" loading="lazy"></div>` : ''}
    <h3>${esc(item.title)}</h3><p>${esc(item.summary || '')}</p>
    <span class="kg-chapter-foot">Selengkapnya ${icon('arrow-up-right')}</span></a>`;
}
function newsCard(item) {
  return `<a class="kg-news spotlight" href="/berita/${esc(item.slug)}" data-reveal data-testid="content-card-${esc(item.slug)}">
    <div class="kg-news-media">${item.image_path ? `<img src="${esc(item.image_path)}" alt="${esc(item.title)}" loading="lazy">` : icon('newspaper')}</div>
    <div class="kg-news-body"><span class="kg-meta">${item.published_at ? fmtDate(item.published_at) : 'Berita sekolah'}</span><h3>${esc(item.title)}</h3><p>${esc(item.summary || '')}</p><span class="kg-more">Baca selengkapnya ${icon('arrow-right')}</span></div></a>`;
}
const rowItem = (base, item, ic) => `<a class="kg-row" href="${base}/${esc(item.slug)}" data-reveal data-testid="content-card-${esc(item.slug)}"><span class="kg-row-ic">${icon(ic)}</span><span class="kg-row-body"><small>${item.published_at ? fmtDate(item.published_at) : (item.achievement_year ? esc(item.achievement_year) : '')}</small><strong>${esc(item.title)}</strong></span>${icon('arrow-up-right')}</a>`;
const softEmpty = (ic, title, text) => `<div class="kg-empty" data-testid="empty-state">${icon(ic)}<strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;

export async function home(main) {
  const [p, newsR, annR, adm, branding, progR, facR, achR] = await Promise.all([
    profile(), listWithTotal('news', 3), listWithTotal('announcements', 4, '&category=general'),
    api('/admissions/public').then((r) => r.data).catch(() => ({})),
    api('/public/branding').then((r) => r.data).catch(() => ({})),
    listWithTotal('programs', 4), listWithTotal('facilities', 4), listWithTotal('achievements', 4),
  ]);
  const news = newsR.items; const ann = annR.items; const programs = progR.items; const facilities = facR.items; const achievements = achR.items;
  const schoolName = 'SMK SWASTA NILA HARAPAN';
  const address = branding.address || ADDRESS;
  const estRaw = branding.established_on || '2002-05-21';
  const established = fmtDate(String(estRaw).slice(0, 10));
  const estYear = Number(String(estRaw).slice(0, 4)) || 2002;
  const age = Math.max(1, new Date().getFullYear() - estYear);
  const hero = p.beranda || { title: schoolName, content: '' };
  const lead = firstParagraph(hero.content, 260) || 'Membangun generasi terampil, berkarakter, dan siap menghadapi perkembangan dunia kerja serta teknologi.';
  const about = firstParagraph(p.profil?.content, 420) || `SMK Swasta Nila Harapan berdiri sejak ${established} di bawah Yayasan Perguruan Nila Harapan dan menyelenggarakan pendidikan kejuruan yang memadukan pembelajaran, praktik, dan pembentukan karakter.`;
  const open = !!adm.registration_open; const period = adm.period;

  // Bab beranda: hanya bagian yang benar-benar tampil yang diberi nomor.
  const chapters = [['profil', 'Profil'], ['pilar', 'Keunggulan']];
  if (programs.length) chapters.push(['program', 'Program']);
  if (facilities.length) chapters.push(['fasilitas', 'Fasilitas']);
  chapters.push(['kabar', 'Kabar'], ['spmb-cta', 'SPMB']);
  const num = (id) => chapters.findIndex(([k]) => k === id) + 1;

  const stats = [[estYear, 'Tahun berdiri', estYear - 14], [age, 'Tahun mendidik generasi']];
  if (progR.total) stats.push([progR.total, 'Program keahlian']);
  if (facR.total) stats.push([facR.total, 'Fasilitas pendukung']);
  if (achR.total && stats.length < 4) stats.push([achR.total, 'Prestasi tercatat']);
  if (stats.length < 4) stats.push([PILLARS.length, 'Pilar pendidikan']);

  const spmbLabel = period ? `${esc(period.academic_year)} · ${open ? 'Pendaftaran sedang dibuka' : 'Informasi periode pendaftaran'}` : 'Informasi penerimaan peserta didik baru';
  const n = facilities.length;

  main.innerHTML = `
  <section class="kg-hero" id="beranda" aria-labelledby="home-hero-title">
    <div class="kg-hero-media" aria-hidden="true"><div class="kg-hero-media-inner" data-parallax="0.16"><img src="/assets/company-profile-banner.jpg" alt="" fetchpriority="high" decoding="async"></div></div>
    <div class="kg-hero-veil" aria-hidden="true"></div>
    <div class="kg-hero-grid" aria-hidden="true"></div>
    <div class="container kg-hero-inner">
      <div class="kg-hero-copy">
        <p class="kg-eyebrow" data-reveal><span class="kg-dot" aria-hidden="true"></span>00 — Beranda Sekolah · Sejak ${estYear}</p>
        <h1 id="home-hero-title" class="kg-hero-title" data-testid="home-hero-title" data-split>${esc(hero.title || schoolName)}</h1>
        <p class="kg-hero-lead" data-reveal style="--d:4">${esc(lead)}</p>
        <div class="kg-hero-actions" data-reveal style="--d:5">
          <a class="kg-btn kg-btn-gold" href="/identitas" data-testid="home-profile-btn">${icon('book-open')} Jelajahi Identitas Sekolah</a>
          <a class="kg-btn kg-btn-glass" href="/spmb" data-testid="home-ppdb-btn">${icon('clipboard-list')} Informasi SPMB</a>
        </div>
        <ul class="kg-hero-assure" data-reveal style="--d:6"><li>${icon('badge-check')} Informasi resmi sekolah</li><li>${icon('calendar-check')} Berdiri sejak ${esc(established)}</li></ul>
      </div>
      <p class="kg-vertical" aria-hidden="true">Sekolah Menengah Kejuruan <span>·</span> Yayasan Perguruan Nila Harapan</p>
    </div>
    <div class="kg-hero-word" aria-hidden="true"><span data-parallax="-0.05">NILA HARAPAN</span></div>
    <div class="container kg-hero-foot">
      <a class="kg-scroll" href="#profil"><span>Gulir untuk menjelajah</span><i class="kg-scroll-line" aria-hidden="true"></i></a>
      <nav class="kg-chapters" aria-label="Bab beranda">${chapters.map(([id, label], i) => `<a href="#${id}"><b>${no2(i + 1)}</b><span>${esc(label)}</span></a>`).join('')}</nav>
      <a class="kg-hero-card" href="/spmb">
        <span class="kg-hero-card-top"><span class="kg-live${open ? ' is-open' : ''}" aria-hidden="true"></span>${open ? 'Pendaftaran dibuka' : 'Informasi SPMB'}</span>
        <strong>${period ? `SPMB T.A. ${esc(period.academic_year)}` : 'SPMB Online'}</strong>
        <small>${period ? esc(period.name) : 'Jadwal, jalur, dan persyaratan pendaftaran'}</small>
        <span class="kg-hero-card-go" aria-hidden="true">${icon('arrow-up-right')}</span>
      </a>
    </div>
  </section>

  <div class="kg-band" aria-label="Nilai sekolah"><div class="kg-band-track">${[0, 1].map((k) => `<ul ${k ? 'aria-hidden="true"' : ''}>${VALUES.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>`).join('')}</div></div>

  <section class="kg-section" id="profil">
    <div class="container">
      ${sectionLabel(num('profil'), 'Profil Sekolah')}
      <div class="kg-about">
        <h2 class="kg-display" data-split>Pendidikan kejuruan yang menumbuhkan karakter, kompetensi, dan kesiapan kerja.</h2>
        <div class="kg-about-copy" data-reveal>
          <p>${esc(about)}</p>
          <a class="kg-link" href="/identitas">Kenali identitas sekolah ${icon('arrow-up-right')}</a>
        </div>
      </div>
      <dl class="kg-stats" data-stagger>${stats.slice(0, 4).map(([v, l, from]) => `<div data-reveal><dt>${esc(l)}</dt><dd data-count="${Number(v)}"${from ? ` data-count-from="${Number(from)}"` : ''}>${Number(v)}</dd></div>`).join('')}</dl>
      <div class="kg-facts" data-testid="home-facts-panel" data-stagger>
        <div data-reveal><span class="kg-facts-ic">${icon('landmark')}</span><span><small>Yayasan</small><strong>Yayasan Perguruan Nila Harapan</strong></span></div>
        <div data-reveal><span class="kg-facts-ic">${icon('map-pin')}</span><span><small>Alamat</small><strong>${esc(address)}</strong></span></div>
        <div data-reveal><span class="kg-facts-ic">${icon('clipboard-list')}</span><span><small>SPMB</small><strong>${spmbLabel}</strong></span></div>
      </div>
    </div>
  </section>

  <section class="kg-section kg-alt" id="pilar">
    <div class="container">
      <header class="kg-head">
        <div>${sectionLabel(num('pilar'), 'Keunggulan Sekolah')}<h2 class="kg-title" data-split>Empat pilar yang membentuk lulusan siap kerja.</h2></div>
        <p class="kg-head-note" data-reveal>Arah pendidikan SMK Swasta Nila Harapan dirangkum dalam empat pilar yang saling menguatkan.</p>
      </header>
      <div class="kg-chapter-grid" data-stagger>${PILLARS.map(([ic, t, d], i) => `<article class="kg-chapter is-static spotlight" data-reveal><div class="kg-chapter-top"><span class="kg-no">${no2(i + 1)}</span><span class="kg-chapter-ic">${icon(ic)}</span></div><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join('')}</div>
    </div>
  </section>

  ${programs.length ? `<section class="kg-section" id="program">
    <div class="container">
      <header class="kg-head">
        <div>${sectionLabel(num('program'), 'Program Keahlian')}<h2 class="kg-title" data-split>Kompetensi yang disiapkan untuk dunia kerja.</h2></div>
        <a class="kg-btn-line" href="/program-keahlian" data-reveal>Semua program ${icon('arrow-up-right')}</a>
      </header>
      <div class="kg-chapter-grid" data-stagger>${programs.map((item, i) => chapterCard('programs', item, i)).join('')}</div>
    </div>
  </section>` : ''}

  ${n ? `<section class="kg-section ${programs.length ? 'kg-alt' : ''}" id="fasilitas">
    <div class="container">
      <header class="kg-head">
        <div>${sectionLabel(num('fasilitas'), 'Lingkungan Belajar')}<h2 class="kg-title" data-split>Ruang dan sarana pendukung pembelajaran.</h2></div>
        <a class="kg-btn-line" href="/fasilitas" data-reveal>Jelajahi fasilitas ${icon('arrow-up-right')}</a>
      </header>
      <div class="kg-bento n-${Math.min(n, 4)}" data-stagger>${facilities.slice(0, 4).map((f, i) => `<a class="kg-tile${i === 0 ? ' is-lead' : ''}" href="/fasilitas/${esc(f.slug)}" data-reveal data-testid="content-card-${esc(f.slug)}">
        ${f.image_path ? `<img src="${esc(f.image_path)}" alt="${esc(f.title)}" loading="lazy">` : `<span class="kg-tile-ph" aria-hidden="true">${icon('building-2')}</span>`}
        <span class="kg-tile-shade" aria-hidden="true"></span>
        <span class="kg-tile-label"><strong>${esc(f.title)}</strong>${f.summary ? `<small>${esc(f.summary)}</small>` : ''}</span>
        <span class="kg-tile-idx">${no2(i + 1)} / ${no2(Math.min(n, 4))}</span></a>`).join('')}</div>
    </div>
  </section>` : ''}

  <section class="kg-section ${(programs.length ? 1 : 0) + (n ? 1 : 0) === 1 ? 'kg-alt' : ''}" id="kabar">
    <div class="container">
      <header class="kg-head">
        <div>${sectionLabel(num('kabar'), 'Cerita & Informasi')}<h2 class="kg-title" data-split>Kabar terbaru dari lingkungan sekolah.</h2></div>
        <a class="kg-btn-line" href="/berita" data-reveal>Semua berita ${icon('arrow-up-right')}</a>
      </header>
      <div class="kg-news-layout">
        <div class="kg-news-grid" data-stagger>${news.length ? news.map(newsCard).join('') : softEmpty('newspaper', 'Belum ada berita', 'Berita dan artikel sekolah akan tampil di sini setelah diterbitkan melalui CMS.')}</div>
        <aside class="kg-side-list">
          <div class="kg-side-head" data-reveal><h3>${icon('megaphone')} Pengumuman</h3><a href="/pengumuman">Lihat semua</a></div>
          <div class="kg-rows" data-stagger>${ann.length ? ann.map((a) => rowItem('/pengumuman', a, 'megaphone')).join('') : softEmpty('megaphone', 'Belum ada pengumuman', 'Pengumuman resmi sekolah untuk masyarakat akan tampil di sini.')}</div>
          ${achievements.length ? `<div class="kg-side-head" data-reveal><h3>${icon('trophy')} Prestasi</h3><a href="/prestasi">Lihat semua</a></div><div class="kg-rows" data-stagger>${achievements.slice(0, 3).map((a) => rowItem('/prestasi', a, 'trophy')).join('')}</div>` : ''}
        </aside>
      </div>
    </div>
  </section>

  <section class="kg-cta" id="spmb-cta">
    <div class="kg-cta-word" aria-hidden="true">SPMB</div>
    <div class="container kg-cta-inner">
      ${sectionLabel(num('spmb-cta'), 'Penerimaan Peserta Didik Baru', true)}
      <h2 data-split>Mulai langkah masa depan bersama SMK Swasta Nila Harapan.</h2>
      <p data-reveal>${esc(period ? `Informasi tahun ajaran ${period.academic_year} — jalur, jadwal, persyaratan, dan pendaftaran daring — tersedia di halaman SPMB.` : 'Dapatkan informasi mengenai proses penerimaan peserta didik baru melalui kanal resmi sekolah.')}</p>
      <div class="kg-cta-actions" data-reveal>
        <a class="kg-btn kg-btn-gold" href="/spmb" data-testid="home-ppdb-cta">${icon('arrow-up-right')} Informasi SPMB</a>
        ${open ? `<a class="kg-btn kg-btn-glass" href="/portal/daftar">${icon('user-plus')} Registrasi Pendaftar</a>` : `<a class="kg-btn kg-btn-glass" href="/spmb/jadwal">${icon('calendar-days')} Lihat jadwal</a>`}
      </div>
    </div>
  </section>

  <nav class="kg-rail" data-spy aria-label="Navigasi bagian beranda">${[['beranda', 'Beranda'], ...chapters].map(([id, label], i) => `<a href="#${id}"><span class="kg-rail-label">${no2(i)} · ${esc(label)}</span><span class="kg-rail-tick" aria-hidden="true"></span></a>`).join('')}</nav>`;
}
// Identitas, profil, dan sejarah sekolah adalah satu kesatuan: ditampilkan terintegrasi dalam satu halaman.
export async function identity(main) {
  const [p, branding] = await Promise.all([profile(), api('/public/branding').then((r) => r.data).catch(() => ({}))]);
  const idt = p.identitas; const pro = p.profil; const sej = p.sejarah;
  const facts = [];
  String(idt?.content || '').split(/\n+/).forEach((line) => { const m = line.match(/^\s*([^:]{2,40}):\s*(.+)$/); if (m && !isPlaceholder(m[2])) facts.push([m[1].trim(), m[2].trim()]); });
  const has = (k) => facts.some(([x]) => x.toLowerCase().includes(k));
  if (!has('nama')) facts.unshift(['Nama sekolah', 'SMK SWASTA NILA HARAPAN']);
  if (!has('yayasan')) facts.push(['Yayasan', 'Yayasan Perguruan Nila Harapan']);
  if (!has('berdiri')) facts.push(['Tanggal berdiri', branding.established_on ? fmtDate(branding.established_on) : '21 Mei 2002']);
  if (!has('alamat')) facts.push(['Alamat', branding.address || ADDRESS]);
  if (branding.phone && !has('telepon')) facts.push(['Telepon', branding.phone]);
  if (branding.email && !has('email')) facts.push(['Email', branding.email]);
  const freeText = String(idt?.content || '').split(/\n+/).filter((line) => !/^\s*[^:]{2,40}:\s*.+$/.test(line)).join('\n');
  const block = (id, ic, title, s) => s ? `<section class="identity-block" data-reveal id="${id}"><div class="identity-block-head"><span class="identity-ic">${icon(ic)}</span><h2>${esc(s.title || title)}</h2></div>${isPlaceholder(s.content) ? placeholderNote : ''}${s.image_path ? `<img src="${esc(s.image_path)}" alt="${esc(s.title || title)}" class="identity-img" loading="lazy">` : ''}<div class="prose">${paragraphs(String(s.content || '').replace(/\[Belum dilengkapi\][^\n]*/gi, '').trim() || 'Konten sedang dilengkapi pihak sekolah.')}</div><p class="subtle">Diperbarui ${fmtDate(s.updated_at)}</p></section>` : '';
  main.innerHTML = `${pageHead('Identitas Sekolah', 'Identitas Sekolah', 'Identitas resmi, profil, dan perjalanan sejarah SMK Swasta Nila Harapan dalam satu halaman terpadu.')}
    <section class="section identity-page"><div class="container identity-layout">
      <aside class="identity-aside"><div class="card identity-card"><img src="${esc(branding.logo_path || '/assets/logo-sekolah.jpeg')}" alt="Logo SMK Swasta Nila Harapan" class="identity-logo"><h3>SMK SWASTA NILA HARAPAN</h3><p class="subtle">Sekolah Menengah Kejuruan · Yayasan Perguruan Nila Harapan</p>
</div>
        <nav class="identity-toc" aria-label="Isi halaman"><a href="#identitas">${icon('id-card')} Identitas</a><a href="#profil">${icon('building-2')} Profil</a><a href="#sejarah">${icon('landmark')} Sejarah</a><a href="/visi-misi">${icon('target')} Visi & Misi</a></nav></aside>
      <div class="identity-main">
        <section class="identity-block" data-reveal id="identitas"><div class="identity-block-head"><span class="identity-ic">${icon('id-card')}</span><h2>${esc(idt?.title || 'Identitas Sekolah')}</h2></div>
          <div class="identity-grid">${facts.map(([k, v]) => `<div class="identity-fact"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>${freeText.trim() ? `<div class="prose mt">${paragraphs(freeText)}</div>` : ''}</section>
        ${block('profil', 'building-2', 'Profil Sekolah', pro)}
        ${block('sejarah', 'landmark', 'Sejarah Sekolah', sej)}
        ${!pro && !sej ? empty('Profil dan sejarah sekolah belum diterbitkan melalui CMS.', 'book-open') : ''}
      </div></div></section>`;
  const target = { '/profil': 'profil', '/sejarah': 'sejarah' }[window.location.pathname] || window.location.hash.slice(1);
  if (target) setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

export const section = (key) => async (main) => {
  const p = await profile();
  const s = p[key];
  if (!s) { main.innerHTML = `${pageHead('Konten belum tersedia', key)}<section class="section"><div class="container">${empty('Bagian ini belum diterbitkan oleh pihak sekolah.')}</div></section>`; return; }
  main.innerHTML = `${pageHead(s.title, s.title)}<section class="section"><div class="container grid g-2" style="grid-template-columns:2fr 1fr;align-items:start">
    <article class="prose" data-testid="section-content">${isPlaceholder(s.content) ? placeholderNote : ''}${s.image_path ? `<img src="${esc(s.image_path)}" alt="${esc(s.title)}" class="mb" style="border-radius:var(--r-md)">` : ''}${paragraphs(s.content)}<p class="subtle">Diperbarui ${fmtDate(s.updated_at)}</p></article>
    <aside class="card"><div class="caption">Identitas Singkat</div><dl class="kv mt" style="grid-template-columns:1fr"><dt>Nama</dt><dd>SMK SWASTA NILA HARAPAN </dd><dt>Yayasan</dt><dd>Yayasan Perguruan Nila Harapan</dd><dt>Berdiri</dt><dd>21 Mei 2002</dd><dt>Alamat</dt><dd>${ADDRESS}</dd></dl></aside></div></section>`;
};

export const list = (c) => async (main) => {
  const meta = COLL[c];
  const items = await listOf(c, 24, c === 'announcements' ? '&category=general' : '');
  main.innerHTML = `${pageHead(meta.title, meta.title, meta.intro)}<section class="section"><div class="container">
    ${items.length ? `<div class="grid g-3" data-stagger data-testid="content-list">${items.map((i) => card(c, i)).join('')}</div>` : empty(`${meta.title} belum diterbitkan. Konten akan dilengkapi oleh pihak sekolah melalui CMS.`, meta.ic)}</div></section>`;
};

export const detail = (c) => async (main, { slug }) => {
  const meta = COLL[c];
  const item = (await api(`/public/content/${c}/${encodeURIComponent(slug)}`)).data;
  main.innerHTML = `${pageHead(item.title, meta.title)}<section class="section"><div class="container"><article class="prose" data-testid="content-detail">
    <p class="subtle">${item.published_at ? `Diterbitkan ${fmtDate(item.published_at)}` : ''}${item.author_name ? ` · ${esc(item.author_name)}` : ''}${item.achievement_year ? ` · ${esc(item.achievement_year)}` : ''}${item.achievement_level ? ` · Tingkat ${esc(item.achievement_level)}` : ''}</p>
    ${item.image_path ? `<img src="${esc(item.image_path)}" alt="${esc(item.title)}" class="mb" style="border-radius:var(--r-md)">` : ''}
    ${item.summary ? `<p><strong>${esc(item.summary)}</strong></p>` : ''}${item.education ? `<p><strong>Pendidikan:</strong> ${esc(item.education)}</p>` : ''}${item.subjects ? `<p><strong>Mata pelajaran/bidang:</strong> ${esc(item.subjects)}</p>` : ''}${item.staff_role ? `<p><strong>Peran:</strong> ${esc(({principal:'Kepala Sekolah',teacher:'Guru',staff:'Staf',organization:'Struktur Organisasi'})[item.staff_role] || item.staff_role)}</p>` : ''}${item.starts_at ? `<p><strong>Waktu:</strong> ${fmtDate(item.starts_at)}${item.ends_at ? ` — ${fmtDate(item.ends_at)}` : ''}</p>` : ''}${item.location ? `<p><strong>Lokasi:</strong> ${esc(item.location)}</p>` : ''}${paragraphs(item.body)}<a class="btn btn-outline mt" href="${meta.base}">${icon('arrow-left')} Kembali</a></article></div></section>`;
};

export async function contact(main) {
  const p = await profile();
  const k = p.kontak; const kp = p.kontak_panitia;
  main.innerHTML = `${pageHead('Kontak Sekolah', 'Kontak')}<section class="section"><div class="container grid g-2">
    <div class="card" data-testid="contact-school">${icon('building')}<h3 class="mt">${esc(k ? k.title : 'Kontak Sekolah')}</h3>${k && isPlaceholder(k.content) ? placeholderNote : ''}${paragraphs(k ? k.content : ADDRESS)}</div>
    <div class="card" data-testid="contact-ppdb">${icon('phone')}<h3 class="mt">${esc(kp ? kp.title : 'Kontak SPMB')}</h3>${paragraphs(kp ? kp.content : 'Belum dilengkapi.')}</div></div></section>`;
}

export async function location(main) {
  const p = await profile();
  const l = p.lokasi;
  const q = encodeURIComponent(`${l ? l.content : ADDRESS}`);
  main.innerHTML = `${pageHead('Lokasi Sekolah', 'Lokasi')}<section class="section"><div class="container"><p class="muted">${esc(l ? l.content : ADDRESS)}</p>
    <iframe class="map" title="Peta lokasi SMK SWASTA NILA HARAPAN" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${q}&output=embed" data-testid="location-map"></iframe>
    <a class="btn btn-outline mt" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener" data-testid="location-open-maps">${icon('map-pin')} Buka di Google Maps</a></div></section>`;
}
