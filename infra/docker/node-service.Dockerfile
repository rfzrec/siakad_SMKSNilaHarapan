# Satu Dockerfile untuk semua layanan Node. Setiap layanan menjadi image TERPISAH yang hanya berisi
# kode bersama (packages/) dan folder layanannya sendiri (services/<SERVICE>), sehingga perubahan pada
# satu layanan tidak mengubah image layanan lain.
#
#   Layanan : docker build -f infra/docker/node-service.Dockerfile --target service --build-arg SERVICE=payroll-service .
#   Migrasi : docker build -f infra/docker/node-service.Dockerfile --target migrator .
#   (Biasanya cukup lewat docker compose; lihat docker-compose.yml.)

# ---- Dependensi npm produksi (layer dibagi semua layanan lewat cache) ----
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production && yarn cache clean

# ---- Basis runtime: node_modules + package.json (alias #core/#domain) + packages/ ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages ./packages
RUN mkdir -p storage/private storage/public-uploads && chown -R app:app /app/storage

# ---- Job migrasi skema + seed referensi (tanpa kode layanan) ----
FROM runtime AS migrator
COPY database ./database
USER app
CMD ["sh", "-c", "node database/scripts/migrate.js && node database/scripts/seed.js"]

# ---- Image satu layanan ----
FROM runtime AS service
ARG SERVICE
RUN test -n "$SERVICE" || { echo "build-arg SERVICE wajib diisi (mis. payroll-service)"; exit 1; }
COPY services/${SERVICE} ./services/${SERVICE}
ENV SERVICE_NAME=${SERVICE}
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.APP_PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# exec → node menjadi PID 1 sehingga SIGTERM diterima dan shutdown berjalan rapi.
CMD ["sh", "-c", "exec node services/${SERVICE_NAME}/src/server.js"]
