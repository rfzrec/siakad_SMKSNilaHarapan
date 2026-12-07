// `npm start` — menjalankan seluruh sistem dalam satu proses (lokal, tanpa Docker), termasuk job latar.
const { startService } = require('#core/http/startService');
const { startJobs } = require('../../services/notification-worker/src/jobs/scheduler');
const { createApp } = require('./app');

startService({ name: 'dev-server (all-in-one)', createApp, jobs: startJobs, runJobs: true });
