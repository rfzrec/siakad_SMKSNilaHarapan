-- Revisi 2026-12 (lihat docs/REVISI_2026-12_PRESENSI_HONOR_TEMA_ERAPOR.md)
-- 1) Presensi guru harian (masuk/keluar sekali sehari) + foto kegiatan per pertemuan.
-- 2) Honor terintegrasi presensi: komponen gaji, tarif terbit, honor harian, slip.
-- 3) E-rapor berbasis template resmi Daftar Nilai, leger, dan rapor murid.
-- Migration additive: tabel lama tidak dihapus.

-- ---------------------------------------------------------------------------
-- 1. Kebijakan presensi harian
-- ---------------------------------------------------------------------------
ALTER TABLE school_attendance_policy
  ADD COLUMN check_in_opens_at TIME NOT NULL DEFAULT '05:00:00',
  ADD COLUMN check_in_deadline TIME NOT NULL DEFAULT '07:30:00',
  ADD COLUMN jp_minutes TINYINT UNSIGNED NOT NULL DEFAULT 45,
  ADD COLUMN late_deduction_jp DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  ADD COLUMN activity_photo_lead_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 15;
ALTER TABLE school_attendance_policy
  ADD CONSTRAINT chk_policy_jp_minutes CHECK (jp_minutes BETWEEN 20 AND 90),
  ADD CONSTRAINT chk_policy_late_deduction CHECK (late_deduction_jp BETWEEN 0 AND 8),
  ADD CONSTRAINT chk_policy_photo_lead CHECK (activity_photo_lead_minutes BETWEEN 0 AND 120);

CREATE TABLE IF NOT EXISTS teacher_daily_attendance (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_record_id INT UNSIGNED NOT NULL,
  attendance_date DATE NOT NULL,
  check_in_at DATETIME NULL,
  check_out_at DATETIME NULL,
  late_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  early_checkout TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('present','late','permission','sick','duty','absent') NOT NULL DEFAULT 'present',
  source ENUM('biometric','operator') NOT NULL DEFAULT 'biometric',
  correction_category ENUM('network_failure','device_failure','system_error','official_duty','permission','sick','other') NULL,
  correction_reason VARCHAR(500) NULL,
  corrected_by INT UNSIGNED NULL,
  corrected_at DATETIME NULL,
  original_json JSON NULL,
  teacher_acknowledged_at DATETIME NULL,
  teacher_acknowledgement_notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_daily_attendance (teacher_record_id, attendance_date),
  INDEX idx_teacher_daily_date_status (attendance_date, status),
  CONSTRAINT fk_tda_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tda_corrector FOREIGN KEY (corrected_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_tda_checkout CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teacher_daily_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  daily_attendance_id BIGINT UNSIGNED NOT NULL,
  teacher_record_id INT UNSIGNED NOT NULL,
  event_type ENUM('check_in','check_out') NOT NULL,
  face_similarity DECIMAL(6,4) NULL,
  liveness_score DECIMAL(6,4) NULL,
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  accuracy_m DECIMAL(8,2) NOT NULL,
  distance_m DECIMAL(10,2) NOT NULL,
  location_risk ENUM('low','medium','high') NOT NULL DEFAULT 'medium',
  location_signals_json JSON NULL,
  evidence_path VARCHAR(255) NULL,
  evidence_expires_at DATETIME NULL,
  captured_at DATETIME NOT NULL,
  UNIQUE KEY uq_teacher_daily_event (daily_attendance_id, event_type),
  INDEX idx_teacher_daily_event_retention (evidence_expires_at),
  CONSTRAINT fk_tde_daily FOREIGN KEY (daily_attendance_id) REFERENCES teacher_daily_attendance(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tde_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teacher_activity_photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  teacher_record_id INT UNSIGNED NOT NULL,
  photo_kind ENUM('teacher','activity') NOT NULL,
  evidence_path VARCHAR(255) NULL,
  evidence_expires_at DATETIME NULL,
  client_captured_at DATETIME NULL,
  captured_at DATETIME NOT NULL,
  camera_facing ENUM('user','environment','unknown') NOT NULL DEFAULT 'unknown',
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  accuracy_m DECIMAL(8,2) NULL,
  distance_m DECIMAL(10,2) NULL,
  location_source VARCHAR(20) NULL,
  location_flag ENUM('inside','outside','low_accuracy','mock','unavailable') NOT NULL DEFAULT 'unavailable',
  stamp_text VARCHAR(400) NULL,
  UNIQUE KEY uq_teacher_activity_photo (session_id, teacher_record_id, photo_kind),
  INDEX idx_teacher_activity_retention (evidence_expires_at),
  CONSTRAINT fk_tap_session FOREIGN KEY (session_id) REFERENCES attendance_sessions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tap_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE teacher_session_attendance
  MODIFY source ENUM('physical_verification','manual_admin','assignment','face_biometric','activity_photo') NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Honor dan gaji
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payroll_components (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  kind ENUM('earning','deduction') NOT NULL DEFAULT 'earning',
  basis ENUM('per_jp','monthly') NOT NULL,
  description VARCHAR(300) NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO payroll_components (code, name, kind, basis, description, is_system, sort_order) VALUES
  ('HONOR_JP', 'Honor mengajar per JP', 'earning', 'per_jp', 'Dibayar per jam pelajaran (JP) yang disetujui Operator; terlambat dipotong sesuai kebijakan.', 1, 10),
  ('GAJI_POKOK', 'Gaji pokok', 'earning', 'monthly', 'Gaji bulanan pegawai/staf sesuai ketentuan yayasan.', 0, 20),
  ('TUNJ_JABFUNG', 'Tunjangan jabatan fungsional', 'earning', 'monthly', 'Tunjangan bulanan untuk jabatan fungsional.', 0, 30),
  ('TUNJ_WALI', 'Tunjangan wali kelas', 'earning', 'monthly', 'Tunjangan bulanan tugas tambahan wali kelas.', 0, 40),
  ('TUNJ_TRANSPORT', 'Tunjangan transport', 'earning', 'monthly', 'Tunjangan transport bulanan.', 0, 50),
  ('POT_LAIN', 'Potongan lain', 'deduction', 'monthly', 'Potongan bulanan berdasarkan ketentuan (misal koperasi).', 0, 90)
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);

CREATE TABLE IF NOT EXISTS employee_pay_rates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_record_id INT UNSIGNED NOT NULL,
  component_id INT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status ENUM('draft','active','cancelled') NOT NULL DEFAULT 'draft',
  basis_reference VARCHAR(200) NULL,
  notes VARCHAR(300) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  launched_by INT UNSIGNED NULL,
  launched_at DATETIME NULL,
  INDEX idx_pay_rate_lookup (teacher_record_id, component_id, status, effective_from),
  CONSTRAINT fk_epr_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_epr_component FOREIGN KEY (component_id) REFERENCES payroll_components(id) ON DELETE RESTRICT,
  CONSTRAINT fk_epr_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_epr_launcher FOREIGN KEY (launched_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_epr_amount CHECK (amount >= 0),
  CONSTRAINT chk_epr_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO employee_pay_rates (teacher_record_id, component_id, amount, effective_from, effective_to, status, notes, created_by, created_at, launched_by, launched_at)
SELECT r.teacher_record_id, c.id, r.hourly_rate, r.effective_from, r.effective_to, 'active', 'Dimigrasikan dari tarif honor per jam lama.', r.created_by, r.created_at, r.created_by, r.created_at
FROM teacher_hourly_rates r JOIN payroll_components c ON c.code = 'HONOR_JP';

CREATE TABLE IF NOT EXISTS teacher_daily_honor (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_record_id INT UNSIGNED NOT NULL,
  honor_date DATE NOT NULL,
  scheduled_jp DECIMAL(6,2) NOT NULL DEFAULT 0,
  approved_jp DECIMAL(6,2) NOT NULL DEFAULT 0,
  pending_jp DECIMAL(6,2) NOT NULL DEFAULT 0,
  deduction_jp DECIMAL(6,2) NOT NULL DEFAULT 0,
  payable_jp DECIMAL(6,2) NOT NULL DEFAULT 0,
  rate_per_jp DECIMAL(14,2) NULL,
  amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status ENUM('provisional','final') NOT NULL DEFAULT 'provisional',
  rate_missing TINYINT(1) NOT NULL DEFAULT 0,
  breakdown_json JSON NULL,
  payroll_period_id INT UNSIGNED NULL,
  calculated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_daily_honor (teacher_record_id, honor_date),
  INDEX idx_daily_honor_date (honor_date, status),
  CONSTRAINT fk_tdh_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tdh_period FOREIGN KEY (payroll_period_id) REFERENCES teacher_payroll_periods(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE teacher_payroll_details
  ADD COLUMN teaching_jp DECIMAL(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN deduction_jp DECIMAL(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN late_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN teaching_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN allowance_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN deduction_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN net_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN components_json JSON NULL;

-- Staf (Admin Sekolah, Pimpinan) yang memiliki profil pegawai dapat melihat slip gajinya sendiri.
INSERT INTO permissions (code, description) VALUES ('honor.self', 'Melihat honor, gaji, dan slip milik sendiri')
ON DUPLICATE KEY UPDATE description = VALUES(description);
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'honor.self' WHERE r.code IN ('guru', 'admin', 'school_leader');

-- ---------------------------------------------------------------------------
-- 3. E-rapor berbasis template resmi
-- ---------------------------------------------------------------------------
ALTER TABLE subjects
  ADD COLUMN rapor_code VARCHAR(20) NULL,
  ADD COLUMN rapor_group ENUM('umum','kejuruan','muatan_lokal') NULL,
  ADD COLUMN rapor_order SMALLINT UNSIGNED NULL;
UPDATE subjects SET rapor_group = IF(program_id IS NULL, 'umum', 'kejuruan') WHERE rapor_group IS NULL;

ALTER TABLE erapor_sheets
  ADD COLUMN input_mode ENUM('editor','import') NOT NULL DEFAULT 'editor',
  ADD COLUMN import_file_name VARCHAR(200) NULL,
  ADD COLUMN imported_by INT UNSIGNED NULL,
  ADD COLUMN imported_at DATETIME NULL,
  ADD COLUMN attachment_path VARCHAR(255) NULL,
  ADD COLUMN attachment_name VARCHAR(200) NULL;
ALTER TABLE erapor_sheets ADD CONSTRAINT fk_erapor_sheet_importer FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE erapor_results
  ADD COLUMN knowledge_score DECIMAL(5,2) NULL,
  ADD COLUMN knowledge_predicate VARCHAR(4) NULL,
  ADD COLUMN knowledge_desc VARCHAR(1000) NULL,
  ADD COLUMN skill_score DECIMAL(5,2) NULL,
  ADD COLUMN skill_predicate VARCHAR(4) NULL,
  ADD COLUMN skill_desc VARCHAR(1000) NULL;

CREATE TABLE IF NOT EXISTS erapor_student_semester (
  student_record_id INT UNSIGNED NOT NULL,
  period_id BIGINT UNSIGNED NOT NULL,
  class_id INT UNSIGNED NOT NULL,
  sick_days SMALLINT UNSIGNED NULL,
  permission_days SMALLINT UNSIGNED NULL,
  absent_days SMALLINT UNSIGNED NULL,
  extracurricular_json JSON NULL,
  cocurricular_text VARCHAR(1500) NULL,
  homeroom_note VARCHAR(1500) NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (student_record_id, period_id),
  INDEX idx_erapor_student_semester_class (class_id, period_id),
  CONSTRAINT fk_ess_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ess_period FOREIGN KEY (period_id) REFERENCES assessment_periods(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ess_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ess_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS erapor_period_settings (
  period_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  report_place VARCHAR(80) NULL,
  report_date DATE NULL,
  principal_name VARCHAR(150) NULL,
  principal_nip VARCHAR(40) NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_eps_period FOREIGN KEY (period_id) REFERENCES assessment_periods(id) ON DELETE RESTRICT,
  CONSTRAINT fk_eps_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
