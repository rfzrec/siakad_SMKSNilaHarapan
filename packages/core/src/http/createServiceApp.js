// Kerangka HTTP bersama untuk setiap layanan Node.
// Menyediakan lapisan yang sama di semua layanan: helmet/CSP, JSON body, sesi MySQL, /api/health,
// guard ruang kerja Admin Sekolah & sandi sementara, 404 API, dan penangan galat.
// Rute bisnis TIDAK didefinisikan di sini: setiap layanan memasangnya lewat definisi
// `services/<nama>/src/index.js` → { name, mount(app), publicRoutes?(app), internal?, clearExpiredSessions? }.
const express = require('express');
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const helmet = require('helmet');
const env = require('#core/config/env');
const { pool } = require('#core/config/db');
const { loadUser } = require('#core/middleware/auth');
const { csrfProtection } = require('#core/middleware/security');
const { notFoundApi, errorHandler } = require('#core/middleware/errorHandler');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { isUnlocked } = require('#core/utils/workspaceCredentials');
const { internalRouter } = require('#core/http/internalRpc');

const MySQLStore = MySQLStoreFactory(session);

// Admin Sekolah membuka ruang kerja Operator, TU, atau Admin SPMB dengan kata sandi terpisah.
// Pemetaan fitur: Operator = akademik, nilai rapor, presensi, PKL, buku induk; TU = Website & Branding (CMS)
// dan honor, keuangan murid (SPP), inventaris, surat & rapat; Admin SPMB = penerimaan murid baru.
// Pengumuman dapat dikelola TU atau Admin SPMB.
function workspacesFor(p) {
  if (['/masters', '/academics', '/administration', '/teacher-attendance', '/audit-logs', '/assessments', '/erapor', '/attendance-revisions', '/pkl', '/records'].some((x) => p.startsWith(x))) return ['operator'];
  if (['/payroll', '/finance', '/inventory', '/correspondence'].some((x) => p.startsWith(x))) return ['tu'];
  if (p.startsWith('/admissions/integrations') || p.startsWith('/admissions/reports')) return ['operator'];
  if (p.startsWith('/cms/announcements') || p.startsWith('/cms/uploads')) return ['tu', 'admin_ppdb'];
  if (p.startsWith('/cms')) return ['tu'];
  if (p.startsWith('/admissions') && !p.startsWith('/admissions/public')) return ['admin_ppdb'];
  return null;
}

/**
 * @param {object} def
 * @param {string} def.name                  Nama layanan (muncul di /api/health).
 * @param {(app: import('express').Express) => void} def.mount         Memasang rute /api milik layanan.
 * @param {(app: import('express').Express) => void} [def.publicRoutes] Rute non-API (mis. /vendor, statis).
 * @param {boolean} [def.clearExpiredSessions] Hanya satu layanan yang membersihkan sesi kedaluwarsa.
 * @param {Record<string, Function>} [def.internal] Handler RPC internal milik layanan ini (lihat #core/http/internalRpc).
 * @param {Record<string, Record<string, Function>>} [def.internalServices] Handler RPC beberapa layanan (dev-server).
 */
function createServiceApp({ name, mount, publicRoutes, internal, internalServices, clearExpiredSessions = false }) {
  if (typeof mount !== 'function') throw new Error(`Layanan ${name || '?'} tidak memiliki fungsi mount()`);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy === 'true' ? true : Number(env.trustProxy) || env.trustProxy);

  app.use(helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        styleSrcAttr: ["'unsafe-inline'"],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        frameSrc: ['https://www.google.com', 'https://maps.google.com', 'https://challenges.cloudflare.com'],
        connectSrc: ["'self'", 'https://challenges.cloudflare.com'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: env.isProduction ? [] : null,
      },
    },
  }));

  app.use(express.json({ limit: '1mb' }));

  // RPC internal antar-layanan (token X-Internal-Token; tidak diteruskan gateway). Dipasang sebelum sesi.
  app.use(internalRouter(internalServices || (internal ? { [name]: internal } : {})));

  const store = new MySQLStore({ createDatabaseTable: false, clearExpired: !env.isTest && clearExpiredSessions, checkExpirationInterval: 15 * 60 * 1000, schema: { tableName: 'sessions' } }, pool);
  app.use(session({
    name: 'nh.sid',
    secret: env.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure === 'auto' ? 'auto' : env.cookieSecure === 'true',
      maxAge: env.sessionMaxAgeMs,
    },
  }));

  app.get('/api/health', asyncHandler(async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', service: name, database: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', service: name, database: 'error' });
    }
  }));

  app.use('/api', loadUser, csrfProtection, asyncHandler(async (req, _res, next) => {
    if (req.user?.role === 'admin') {
      const workspaces = workspacesFor(req.path || '');
      let open = false;
      if (workspaces) for (const w of workspaces) { if (await isUnlocked(req.session, w)) { open = true; break; } }
      if (workspaces && !open) {
        const label = { operator: 'OPERATOR', tu: 'TATA USAHA', admin_ppdb: 'ADMIN SPMB' };
        return next(new HttpError(423, `Ruang kerja ${workspaces.map((w) => label[w]).join(' atau ')} terkunci. Buka melalui menu Ruang Kerja Admin Sekolah.`, 'WORKSPACE_LOCKED', { workspaces }));
      }
    }
    // Temporary credentials cannot call business APIs until the user changes the password.
    if (!req.user || !req.user.must_change_password) return next();
    const allowed = (req.method === 'GET' && ['/auth/me', '/auth/csrf'].includes(req.path))
      || (req.method === 'PUT' && req.path === '/auth/password')
      || (req.method === 'POST' && req.path === '/auth/logout');
    if (allowed) return next();
    return next(new HttpError(423, 'Akun menggunakan sandi sementara. Ganti kata sandi sebelum menggunakan fitur lain.', 'PASSWORD_CHANGE_REQUIRED'));
  }));

  // Rute bisnis milik layanan ini saja.
  mount(app);
  app.use('/api', notFoundApi);

  if (publicRoutes) publicRoutes(app);

  app.use(errorHandler);
  return app;
}

module.exports = { createServiceApp };
