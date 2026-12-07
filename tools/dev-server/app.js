// Dev-server all-in-one: menggabungkan seluruh layanan Node dalam SATU proses untuk pengembangan
// lokal tanpa Docker dan untuk tes integrasi. Produksi TIDAK memakai berkas ini — di sana setiap
// layanan berjalan di container sendiri dan gateway nginx yang menyajikan frontend.
const path = require('path');
const express = require('express');
const env = require('#core/config/env');
const { createServiceApp } = require('#core/http/createServiceApp');

// Urutan sama dengan pemasangan rute sebelum restrukturisasi.
const SERVICE_NAMES = [
  'identity-service',
  'cms-service',
  'admissions-service',
  'academic-service',
  'payroll-service',
  'administration-service',
  'assessment-service',
];

const WEB_DIR = path.join(env.rootDir, 'apps', 'web', 'public');

function createApp() {
  const services = SERVICE_NAMES.map((name) => require(`../../services/${name}/src/index`));
  return createServiceApp({
    name: 'dev-server',
    clearExpiredSessions: true,
    // Semua handler RPC internal terdaftar di proses ini → panggilan antar-layanan berjalan in-process.
    internalServices: Object.fromEntries(services.filter((s) => s.internal).map((s) => [s.name, s.internal])),
    mount: (app) => services.forEach((s) => s.mount(app)),
    publicRoutes: (app) => {
      services.forEach((s) => s.publicRoutes && s.publicRoutes(app));
      // Peran gateway nginx (infra/gateway/default.conf) saat berjalan tanpa Docker.
      app.use('/uploads', express.static(env.publicUploadDir, { dotfiles: 'deny', index: false, maxAge: '7d' }));
      app.use(express.static(WEB_DIR, { dotfiles: 'deny', index: false }));
      // Semua rute halaman dirender oleh router frontend; otorisasi data tetap di API.
      app.get('*', (req, res) => {
        if (path.extname(req.path)) return res.status(404).send('Not found');
        res.sendFile(path.join(WEB_DIR, 'index.html'));
      });
    },
  });
}

module.exports = { createApp, SERVICE_NAMES };
