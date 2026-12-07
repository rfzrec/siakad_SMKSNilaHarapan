# database

Skema dan data referensi MySQL 8.4 yang dipakai bersama oleh semua layanan.

```
database/
├── migrations/   NNN_deskripsi.sql — dijalankan berurutan, masing-masing sekali (dicatat di tabel schema_migrations)
└── scripts/
    ├── migrate.js   menjalankan migrasi yang belum diterapkan
    └── seed.js      data referensi (peran, izin, pengaturan) + akun demo bila SEED_DEMO=true
```

## Menjalankan

- **Docker:** job `migrate` di `docker-compose.yml` (image target `migrator`) menjalankan `migrate.js` lalu `seed.js`
  sebelum layanan lain mulai menerima trafik.
- **Lokal:** `npm run migrate` dan `npm run seed` (membaca `.env`).

## Aturan

- Perubahan skema = **berkas migrasi baru** dengan nomor berikutnya. Jangan mengedit migrasi yang sudah pernah dijalankan.
- Migrasi harus aman dijalankan pada data yang sudah ada (tanpa menghapus data produksi).
- Setiap tabel punya **satu layanan pemilik** (penulis utama). Tabel baru ditulis hanya oleh layanan pemiliknya; layanan lain
  membaca seperlunya atau memanggil API pemilik. Peta kepemilikan dan tabel yang masih ditulis lebih dari satu layanan:
  `docs/architecture/STRUKTUR_PROYEK.md` §6.
- Script di folder ini hanya boleh mengimpor `#core/*` dan `#domain/*` (dicek `npm run check:boundaries`).
