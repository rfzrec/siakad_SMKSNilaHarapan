const path = require('path');

function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`Environment variable ${name} wajib diisi`);
  return value;
}

// Akar monorepo (packages/core/src/config -> 4 tingkat ke atas). Di image Docker: /app.
const rootDir = path.resolve(__dirname, '../../../..');

const env = {
  rootDir,
  nodeEnv: process.env.NODE_ENV || 'development',
  // Informatif saja (log/health); rute tiap layanan ditentukan oleh services/<nama>/src/index.js.
  serviceDomain: process.env.SERVICE_DOMAIN || 'all',
  enableScheduler: process.env.ENABLE_SCHEDULER === 'true',
  internalServiceToken: process.env.INTERNAL_SERVICE_TOKEN || '',
  comprefaceUrl: process.env.COMPREFACE_URL || '',
  comprefaceApiKey: process.env.COMPREFACE_API_KEY || '',
  comprefaceSimilarityThreshold: Number(process.env.COMPREFACE_SIMILARITY_THRESHOLD || 0.82),
  livenessServiceUrl: process.env.LIVENESS_SERVICE_URL || '',
  livenessApiKey: process.env.LIVENESS_API_KEY || '',
  attendanceEvidenceRetentionDays: Math.max(7, Number(process.env.ATTENDANCE_EVIDENCE_RETENTION_DAYS || 90)),
  port: Number(required('APP_PORT')),
  db: {
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
  },
  sessionSecret: required('SESSION_SECRET'),
  sessionMaxAgeMs: Number(process.env.SESSION_MAX_AGE_MS || 2 * 60 * 60 * 1000),
  cookieSecure: process.env.COOKIE_SECURE || 'auto',
  trustProxy: process.env.TRUST_PROXY || '1',
  privateStorageDir: path.resolve(rootDir, required('PRIVATE_STORAGE_DIR')),
  publicUploadDir: path.resolve(rootDir, required('PUBLIC_UPLOAD_DIR')),
  appBaseUrl: required('APP_BASE_URL'),
  emailProvider: process.env.RESEND_API_KEY ? 'resend' : '',
  email: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || 'SMK SWASTA NILA HARAPAN <onboarding@resend.dev>',
    redirectTo: process.env.EMAIL_REDIRECT_TO || '',
  },
  rateLimit: {
    login: Number(process.env.RATE_LIMIT_LOGIN || 20),
    register: Number(process.env.RATE_LIMIT_REGISTER || 10),
    forgot: Number(process.env.RATE_LIMIT_FORGOT || 5),
  },
};

env.isProduction = env.nodeEnv === 'production';
env.isTest = env.nodeEnv === 'test';

module.exports = env;
