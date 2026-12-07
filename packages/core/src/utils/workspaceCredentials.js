// Versi kredensial ruang kerja Admin Sekolah. Setiap ganti/pulihkan sandi menaikkan credential_version;
// sesi yang membuka ruang kerja dengan versi lama dianggap terkunci (sandi lama tidak lagi berlaku).
const { query } = require('#core/config/db');

const TTL_MS = 5000;
let cache = { at: 0, versions: null };

async function workspaceVersions() {
  if (cache.versions && Date.now() - cache.at < TTL_MS) return cache.versions;
  let rows = [];
  try { rows = await query('SELECT workspace_code, credential_version FROM admin_workspace_credentials'); } catch (e) {
    // Migrasi 030 belum dijalankan: kolom versi belum ada, gunakan versi 1 agar perilaku lama tetap berlaku.
    if (e.code !== 'ER_BAD_FIELD_ERROR') throw e;
    rows = (await query('SELECT workspace_code FROM admin_workspace_credentials')).map((r) => ({ ...r, credential_version: 1 }));
  }
  cache = { at: Date.now(), versions: Object.fromEntries(rows.map((r) => [r.workspace_code, Number(r.credential_version || 1)])) };
  return cache.versions;
}

function invalidateWorkspaceVersions() { cache = { at: 0, versions: null }; }

// true bila sesi masih membuka ruang kerja dengan versi kredensial yang berlaku.
async function isUnlocked(session, code) {
  const exp = Number(session?.workspaceUnlocks?.[code] || 0);
  if (exp <= Date.now()) return false;
  const versions = await workspaceVersions();
  const v = Number(session.workspaceUnlockVersions?.[code] || 1);
  if (versions[code] && v !== versions[code]) {
    delete session.workspaceUnlocks[code];
    if (session.workspaceUnlockVersions) delete session.workspaceUnlockVersions[code];
    return false;
  }
  return true;
}

function markUnlocked(session, code, version, minutes = 30) {
  session.workspaceUnlocks = session.workspaceUnlocks || {};
  session.workspaceUnlockVersions = session.workspaceUnlockVersions || {};
  session.workspaceUnlocks[code] = Date.now() + minutes * 60 * 1000;
  session.workspaceUnlockVersions[code] = Number(version || 1);
}

module.exports = { workspaceVersions, invalidateWorkspaceVersions, isUnlocked, markUnlocked };
