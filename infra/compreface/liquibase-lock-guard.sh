#!/bin/sh
# Penjaga lock Liquibase untuk compreface-admin.
#
# compreface-admin menjalankan migrasi Liquibase setiap kali start dan mengunci
# baris databasechangeloglock selama migrasi. Kalau container dibunuh di tengah
# migrasi (misalnya WSL/Docker di-restart), lock tertinggal. Admin lalu gagal
# start terus-menerus ("Could not acquire change log lock") dan UI CompreFace di
# port 8000 membalas 502 untuk /admin/*.
#
# Skrip ini memeriksa lock secara berkala dan hanya melepas lock yang BASI:
# lock yang pemegangnya (IP di kolom lockedby) tidak lagi punya koneksi Postgres
# yang sudah terbuka sebelum lock diambil. Lock milik migrasi yang sedang
# berjalan tidak disentuh.
#
# Asumsi: lockgranted ditulis dalam waktu UTC (zona waktu default container
# compreface-admin). Jika admin diberi TZ di depan UTC (mis. Asia/Jakarta),
# skrip menjadi lebih hati-hati, bukan lebih agresif.
#
# Lingkungan: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE (dibaca psql),
# LOCK_GUARD_INTERVAL dalam detik (default 15).

interval="${LOCK_GUARD_INTERVAL:-15}"

# psql dan sleep dijalankan di background lalu ditunggu dengan `wait`, supaya
# sinyal stop dari Docker langsung ditangani. Kalau dijalankan di foreground,
# sh menunda trap sampai psql selesai (bisa lama saat host DB tidak terjangkau)
# dan Docker akhirnya membunuh container secara paksa.
child=
trap 'kill $child 2>/dev/null; exit 0' TERM INT

echo "liquibase-lock-guard: memantau ${PGHOST:-localhost}:${PGPORT:-5432}/${PGDATABASE} setiap ${interval} detik"

while :; do
  psql -X -q -v ON_ERROR_STOP=1 <<'SQL' &
SET client_min_messages = notice;
DO $$
DECLARE
  holder text;
BEGIN
  IF to_regclass('public.databasechangeloglock') IS NULL THEN
    RETURN; -- admin belum pernah migrasi (instalasi baru)
  END IF;

  UPDATE public.databasechangeloglock l
     SET locked = false, lockgranted = NULL, lockedby = NULL
    FROM (SELECT id, lockedby FROM public.databasechangeloglock) old
   WHERE l.id = old.id
     AND l.locked
     AND NOT EXISTS (
       SELECT 1
         FROM pg_stat_activity a
        WHERE a.client_addr IS NOT NULL
          AND host(a.client_addr) = substring(l.lockedby FROM '\(([0-9A-Fa-f:.]+)\)\s*$')
          AND a.backend_start <= (l.lockgranted AT TIME ZONE 'UTC') + interval '5 seconds'
     )
  RETURNING old.lockedby INTO holder;

  IF FOUND THEN
    RAISE NOTICE 'liquibase-lock-guard: lock basi dilepas (pemegang lama: %)', holder;
  END IF;
END
$$;
SQL
  child=$!
  wait $child

  sleep "$interval" &
  child=$!
  wait $child
done
