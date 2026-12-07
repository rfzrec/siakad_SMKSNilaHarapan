#!/usr/bin/env node
// Penjaga batas antar-layanan (`npm run check:boundaries`). Tanpa dependensi; bisa dijalankan di CI.
//
// Aturan:
//   1. services/A tidak boleh mengimpor services/B (komunikasi lintas layanan lewat HTTP/DB, bukan kode).
//   2. services/* mengakses kode bersama hanya lewat alias #core/* dan #domain/* (bukan ../../packages).
//   3. packages/* dan database/* tidak boleh mengimpor services/*, tools/*, atau tests/*.
//   4. packages/core (platform) tidak boleh mengimpor packages/domain (aturan bisnis).
//   5. Setiap require relatif / alias harus menunjuk berkas yang ada.
//   6. services/A hanya boleh MENULIS (INSERT/UPDATE/DELETE/REPLACE) tabel milik A menurut
//      database/table-ownership.json (plus tabel platform). Data milik layanan lain diubah lewat RPC internal
//      (#core/http/internalRpc). packages/domain dikecualikan (lihat STRUKTUR_PROYEK.md §6.2).
//   7. Setiap tabel di database/migrations punya tepat satu pemilik di database/table-ownership.json.
//
// Opsi: --graph  mencetak modul #domain yang dipakai tiap layanan.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SCAN = ['services', 'packages', 'database', 'tools', 'tests'];
const ALIASES = { '#core/': 'packages/core/src/', '#domain/': 'packages/domain/src/' };

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

function resolveFile(base) {
  for (const c of [base, `${base}.js`, path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

// Pemilik sebuah berkas: "service:<nama>", "core", "domain", "database", "tools", "tests".
function ownerOf(file) {
  const parts = rel(file).split('/');
  if (parts[0] === 'services') return `service:${parts[1]}`;
  if (parts[0] === 'packages') return parts[1];
  return parts[0];
}

const SPEC_RE = /(?:require\(\s*|from\s+|import\s*\(\s*)(['"`])([^'"`]+)\1/g;
const violations = [];
const domainUse = {};

for (const file of SCAN.flatMap((d) => walk(path.join(ROOT, d)))) {
  const from = ownerOf(file);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(SPEC_RE)) {
    const spec = m[2];
    if (spec.includes('${')) continue; // require dinamis (mis. dev-server) diperiksa manual
    const alias = Object.keys(ALIASES).find((a) => spec.startsWith(a));
    let target = null;
    if (alias) target = resolveFile(path.join(ROOT, ALIASES[alias], spec.slice(alias.length)));
    else if (spec.startsWith('.')) target = resolveFile(path.resolve(path.dirname(file), spec));
    else continue; // paket npm / modul bawaan Node

    const where = `${rel(file)} → '${spec}'`;
    if (!target) { violations.push(`[tidak ditemukan] ${where}`); continue; }
    const to = ownerOf(target);

    if (from.startsWith('service:') && to.startsWith('service:') && from !== to) violations.push(`[lintas layanan] ${where}`);
    if (from.startsWith('service:') && (to === 'core' || to === 'domain') && !alias) violations.push(`[pakai alias #${to}/] ${where}`);
    if (['core', 'domain', 'database'].includes(from) && (to.startsWith('service:') || to === 'tools' || to === 'tests')) violations.push(`[kode bersama bergantung ke ${to}] ${where}`);
    if (from === 'core' && to === 'domain') violations.push(`[core tidak boleh ke domain] ${where}`);

    if (from.startsWith('service:') && to === 'domain') {
      (domainUse[from.slice(8)] ||= new Set()).add(spec.slice('#domain/'.length));
    }
  }
}

// ---- Aturan 6 & 7: kepemilikan data -------------------------------------------------------------
const ownership = JSON.parse(fs.readFileSync(path.join(ROOT, 'database/table-ownership.json'), 'utf8'));
const ownerOfTable = new Map();
for (const [svc, tables] of Object.entries(ownership.owners)) {
  for (const t of tables) {
    if (ownerOfTable.has(t)) violations.push(`[tabel punya dua pemilik] ${t}: ${ownerOfTable.get(t)} & ${svc}`);
    else ownerOfTable.set(t, svc);
  }
}
const platformTables = new Set(ownership.platform || []);
const migrationTables = new Set();
for (const f of fs.readdirSync(path.join(ROOT, 'database/migrations')).filter((n) => n.endsWith('.sql'))) {
  const sql = fs.readFileSync(path.join(ROOT, 'database/migrations', f), 'utf8');
  for (const m of sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+`?(\w+)`?/gi)) migrationTables.add(m[1]);
}
for (const t of migrationTables) if (!ownerOfTable.has(t)) violations.push(`[tabel tanpa pemilik] ${t} → daftarkan di database/table-ownership.json`);
for (const t of ownerOfTable.keys()) if (!migrationTables.has(t)) violations.push(`[tabel tidak ada di migrasi] ${t} (database/table-ownership.json)`);

const WRITE_RE = /\b(INSERT\s+(?:IGNORE\s+)?INTO|REPLACE\s+INTO|UPDATE|DELETE\s+(?:\w+\s+)?FROM)\s+`?(\w+)`?/gi;
for (const file of walk(path.join(ROOT, 'services'))) {
  const svc = rel(file).split('/')[1];
  if (!ownership.owners[svc] && svc !== 'notification-worker') continue; // mis. liveness-service (Python)
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(WRITE_RE)) {
    const table = m[2];
    const owner = ownerOfTable.get(table);
    if (!owner || owner === svc || platformTables.has(table)) continue;
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    if (/^\s*(\/\/|\*)/.test(src.slice(lineStart, m.index))) continue; // di dalam komentar
    const lineNo = src.slice(0, m.index).split('\n').length;
    violations.push(`[tulis tabel milik ${owner}] ${rel(file)}:${lineNo} → ${m[1].split(/\s+/)[0].toUpperCase()} ${table} (pakai RPC internal ${owner})`);
  }
}

if (process.argv.includes('--graph')) {
  console.log('Modul #domain yang dipakai tiap layanan:');
  for (const [svc, mods] of Object.entries(domainUse).sort()) console.log(`  ${svc.padEnd(24)} ${[...mods].sort().join(', ')}`);
  console.log('');
}

if (violations.length) {
  console.error(`✗ ${violations.length} pelanggaran batas:\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.log('✓ Batas antar-layanan terjaga (services ↛ services lain, packages ↛ services, core ↛ domain).');
console.log(`✓ Kepemilikan data terjaga: ${ownerOfTable.size} tabel, masing-masing satu pemilik; layanan hanya menulis tabel miliknya.`);
