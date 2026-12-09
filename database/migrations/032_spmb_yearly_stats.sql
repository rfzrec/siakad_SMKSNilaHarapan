-- 032 · Statistik SPMB per tahun (grafik publik pada Beranda SPMB)
-- Data rekap tahunan dikelola Tata Usaha lewat Website & Branding (CMS). Tahun berikutnya cukup ditambahkan
-- satu baris; grafik di halaman SPMB bertambah otomatis. Pemilik tabel: cms-service.
-- opens_precision = 'month' bila hanya bulan dimulainya pendaftaran yang diketahui (ditampilkan "Maret 2024").
-- Aditif: tidak mengubah tabel lain.

CREATE TABLE IF NOT EXISTS spmb_yearly_stats (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  stat_year SMALLINT UNSIGNED NOT NULL,
  accepted_count INT UNSIGNED NOT NULL,
  applicant_count INT UNSIGNED NULL,
  opens_on DATE NOT NULL,
  opens_precision ENUM('day','month') NOT NULL DEFAULT 'day',
  closes_on DATE NOT NULL,
  notes VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_spmb_yearly_stats_year (stat_year),
  CONSTRAINT chk_spmb_yearly_period CHECK (closes_on >= opens_on),
  CONSTRAINT fk_spmb_stats_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_spmb_stats_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rekap resmi yang diserahkan sekolah (Des 2026).
INSERT IGNORE INTO spmb_yearly_stats (stat_year, accepted_count, opens_on, opens_precision, closes_on, notes) VALUES
  (2024, 95,  '2024-03-01', 'month', '2024-07-15', 'Pendaftaran dimulai Maret 2024'),
  (2025, 130, '2025-02-01', 'month', '2025-07-15', 'Pendaftaran dimulai Februari 2025'),
  (2026, 200, '2026-01-01', 'month', '2026-07-13', 'Pendaftaran dimulai Januari 2026');
