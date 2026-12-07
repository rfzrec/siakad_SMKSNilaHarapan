// Entrypoint container payroll-service (CMD di infra/docker/node-service.Dockerfile).
const { startService } = require('#core/http/startService');

startService(require('./index'));
