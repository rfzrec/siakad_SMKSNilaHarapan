-- 028 · Revisi SIAKAD November 2026
-- Aditif dan berversi. Tidak menghapus data operasional (nilai, absensi, PKL lama tetap tersimpan).
-- Cakupan:
--   1. Notifikasi berbasis aksi (kategori, ruang kerja tujuan, label aksi).
--   2. Lembar nilai model e-Rapor (TP, sumatif lingkup materi, SAS non-tes/tes, nilai akhir, capaian kompetensi)
--      dengan alur Guru -> verifikasi Operator -> ekspor XLSX/CSV.
--   3. Pengajuan revisi presensi guru/murid dengan toleransi 7 hari setelah status ditampilkan.
--   4. PKL berbasis kunjungan guru pembina (instansi, penempatan, kartu kunjungan digital).
--   5. Buku induk digital dan program kerja Kepala Sekolah.
--   6. Status kepegawaian GTY/GTT, penggabungan Kepala Yayasan ke Kepala Sekolah, penghapusan jabatan Staff
--      dan jabatan rangkap, serta penonaktifan presensi Kepala Sekolah/Staff.
--   7. Istilah publik PPDB -> SPMB pada konten CMS.

-- ===== 1. Notifikasi =====
ALTER TABLE notifications
  ADD COLUMN category VARCHAR(40) NULL AFTER type,
  ADD COLUMN workspace_code VARCHAR(20) NULL AFTER category,
  ADD COLUMN action_label VARCHAR(60) NULL AFTER link,
  ADD COLUMN read_at DATETIME NULL AFTER is_read,
  ADD INDEX idx_notifications_user_unread (user_id, is_read, id);

-- ===== 2. e-Rapor =====
-- Periode rapor semester memakai tabel assessment_periods agar siklus draf/buka/tutup/kunci tetap sama.
-- task_weight = bobot rata-rata Sumatif Lingkup Materi; exam_weight = bobot Sumatif Akhir Semester.
ALTER TABLE assessment_periods MODIFY period_type ENUM('monthly','uts','uas','semester') NOT NULL;

CREATE TABLE IF NOT EXISTS erapor_sheets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  period_id BIGINT UNSIGNED NOT NULL,
  teaching_assignment_id INT UNSIGNED NOT NULL,
  kktp DECIMAL(5,2) NOT NULL DEFAULT 75.00,
  slm_weight DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  sas_weight DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  status ENUM('draft','submitted','returned','verified') NOT NULL DEFAULT 'draft',
  version_no INT UNSIGNED NOT NULL DEFAULT 1,
  submitted_by INT UNSIGNED NULL,
  submitted_at DATETIME NULL,
  verified_by INT UNSIGNED NULL,
  verified_at DATETIME NULL,
  review_reason VARCHAR(1000) NULL,
  export_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_exported_at DATETIME NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_erapor_sheet (period_id, teaching_assignment_id),
  INDEX idx_erapor_sheet_status (status, period_id),
  CONSTRAINT fk_erapor_sheet_period FOREIGN KEY (period_id) REFERENCES assessment_periods(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_sheet_assignment FOREIGN KEY (teaching_assignment_id) REFERENCES teaching_assignments(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_sheet_submitter FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_erapor_sheet_verifier FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_erapor_sheet_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_erapor_weights CHECK (slm_weight >= 0 AND sas_weight >= 0 AND slm_weight + sas_weight = 100),
  CONSTRAINT chk_erapor_kktp CHECK (kktp >= 0 AND kktp <= 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS erapor_objectives (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sheet_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(20) NOT NULL,
  description VARCHAR(500) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_erapor_objective_code (sheet_id, code),
  CONSTRAINT fk_erapor_objective_sheet FOREIGN KEY (sheet_id) REFERENCES erapor_sheets(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- objective_key = id TP untuk komponen slm, 0 untuk SAS non-tes/tes.
CREATE TABLE IF NOT EXISTS erapor_scores (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sheet_id BIGINT UNSIGNED NOT NULL,
  student_record_id INT UNSIGNED NOT NULL,
  component ENUM('slm','sas_nontes','sas_tes') NOT NULL,
  objective_key BIGINT UNSIGNED NOT NULL DEFAULT 0,
  score DECIMAL(5,2) NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_erapor_score (sheet_id, student_record_id, component, objective_key),
  INDEX idx_erapor_score_student (student_record_id),
  CONSTRAINT fk_erapor_score_sheet FOREIGN KEY (sheet_id) REFERENCES erapor_sheets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_score_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_score_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_erapor_score_range CHECK (score IS NULL OR (score >= 0 AND score <= 100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS erapor_results (
  sheet_id BIGINT UNSIGNED NOT NULL,
  student_record_id INT UNSIGNED NOT NULL,
  slm_average DECIMAL(6,2) NULL,
  sas_score DECIMAL(6,2) NULL,
  final_score DECIMAL(6,2) NULL,
  rapor_score TINYINT UNSIGNED NULL,
  desc_achieved VARCHAR(1000) NULL,
  desc_improve VARCHAR(1000) NULL,
  desc_edited TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (sheet_id, student_record_id),
  INDEX idx_erapor_result_student (student_record_id),
  CONSTRAINT fk_erapor_result_sheet FOREIGN KEY (sheet_id) REFERENCES erapor_sheets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_result_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS erapor_sheet_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sheet_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(40) NOT NULL,
  actor_id INT UNSIGNED NULL,
  notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_erapor_log_sheet (sheet_id, id),
  CONSTRAINT fk_erapor_log_sheet FOREIGN KEY (sheet_id) REFERENCES erapor_sheets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_erapor_log_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 3. Revisi presensi (toleransi 7 hari) =====
CREATE TABLE IF NOT EXISTS attendance_revision_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  target_type ENUM('teacher_session','student_record') NOT NULL,
  session_id INT UNSIGNED NOT NULL,
  teacher_session_attendance_id BIGINT UNSIGNED NULL,
  attendance_record_id BIGINT UNSIGNED NULL,
  teacher_record_id INT UNSIGNED NULL,
  student_record_id INT UNSIGNED NULL,
  requested_by INT UNSIGNED NOT NULL,
  current_status VARCHAR(20) NULL,
  requested_status VARCHAR(20) NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  status ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  decided_by INT UNSIGNED NULL,
  decided_at DATETIME NULL,
  decision_notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_revision_status (status, target_type, created_at),
  INDEX idx_revision_requester (requested_by, created_at),
  INDEX idx_revision_session (session_id),
  CONSTRAINT fk_revision_session FOREIGN KEY (session_id) REFERENCES attendance_sessions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_tsa FOREIGN KEY (teacher_session_attendance_id) REFERENCES teacher_session_attendance(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_record FOREIGN KEY (attendance_record_id) REFERENCES attendance_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_revision_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 4. PKL berbasis kunjungan guru pembina =====
CREATE TABLE IF NOT EXISTS pkl_industries (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  business_field VARCHAR(160) NULL,
  address VARCHAR(500) NULL,
  city VARCHAR(120) NULL,
  contact_name VARCHAR(150) NULL,
  contact_phone VARCHAR(40) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pkl_industry_name (name),
  CONSTRAINT fk_pkl_industry_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pkl_placements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_record_id INT UNSIGNED NOT NULL,
  industry_id INT UNSIGNED NOT NULL,
  supervising_teacher_id INT UNSIGNED NOT NULL,
  industry_mentor_name VARCHAR(150) NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  letter_number VARCHAR(120) NULL,
  status ENUM('active','completed','withdrawn') NOT NULL DEFAULT 'active',
  notes VARCHAR(500) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pkl_placement_student (student_record_id, status),
  INDEX idx_pkl_placement_industry (industry_id, status),
  INDEX idx_pkl_placement_teacher (supervising_teacher_id, status),
  CONSTRAINT fk_pkl_placement_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_placement_industry FOREIGN KEY (industry_id) REFERENCES pkl_industries(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_placement_teacher FOREIGN KEY (supervising_teacher_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_placement_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_pkl_placement_dates CHECK (ends_on >= starts_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pkl_visits (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  industry_id INT UNSIGNED NOT NULL,
  supervising_teacher_id INT UNSIGNED NOT NULL,
  visit_date DATE NOT NULL,
  problems TEXT NULL,
  industry_suggestions TEXT NULL,
  industry_mentor_name VARCHAR(150) NULL,
  evidence_path VARCHAR(255) NULL,
  status ENUM('submitted','verified','returned') NOT NULL DEFAULT 'submitted',
  review_notes VARCHAR(1000) NULL,
  verified_by INT UNSIGNED NULL,
  verified_at DATETIME NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pkl_visit (industry_id, supervising_teacher_id, visit_date),
  INDEX idx_pkl_visit_status (status, visit_date),
  CONSTRAINT fk_pkl_visit_industry FOREIGN KEY (industry_id) REFERENCES pkl_industries(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_visit_teacher FOREIGN KEY (supervising_teacher_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_visit_verifier FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_pkl_visit_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pkl_visit_students (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  visit_id BIGINT UNSIGNED NOT NULL,
  placement_id BIGINT UNSIGNED NOT NULL,
  student_record_id INT UNSIGNED NOT NULL,
  status ENUM('present','absent','sick','permission') NOT NULL,
  notes VARCHAR(500) NULL,
  UNIQUE KEY uq_pkl_visit_student (visit_id, student_record_id),
  INDEX idx_pkl_visit_student (student_record_id),
  CONSTRAINT fk_pkl_vs_visit FOREIGN KEY (visit_id) REFERENCES pkl_visits(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_vs_placement FOREIGN KEY (placement_id) REFERENCES pkl_placements(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pkl_vs_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 5. Buku induk digital & program kerja Kepala Sekolah =====
CREATE TABLE IF NOT EXISTS student_ledger_profiles (
  student_record_id INT UNSIGNED NOT NULL PRIMARY KEY,
  data_json JSON NOT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_ledger_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ledger_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS principal_work_programs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  academic_year_id INT UNSIGNED NOT NULL,
  category ENUM('awal_tahun','harian','mingguan','bulanan','semester','akhir_tahun') NOT NULL,
  title VARCHAR(300) NOT NULL,
  schedule_json JSON NULL,
  target VARCHAR(300) NULL,
  executor VARCHAR(200) NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_work_program_year (academic_year_id, category, sort_order),
  CONSTRAINT fk_work_program_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE RESTRICT,
  CONSTRAINT fk_work_program_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS principal_work_program_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  program_id BIGINT UNSIGNED NOT NULL,
  executed_on DATE NOT NULL,
  status ENUM('done','partial','postponed') NOT NULL DEFAULT 'done',
  notes VARCHAR(1000) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_work_log_program (program_id, executed_on),
  CONSTRAINT fk_work_log_program FOREIGN KEY (program_id) REFERENCES principal_work_programs(id) ON DELETE RESTRICT,
  CONSTRAINT fk_work_log_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 6. Kepegawaian & role =====
-- Status kepegawaian GTY/GTT. Pemetaan data lama: permanent -> GTY, selain itu -> GTT.
ALTER TABLE teacher_records MODIFY employment_type ENUM('permanent','contract','honorary','other','gty','gtt') NOT NULL DEFAULT 'other';
UPDATE teacher_records SET employment_type = CASE WHEN employment_type = 'permanent' THEN 'gty' WHEN employment_type IN ('contract','honorary','other') THEN 'gtt' ELSE employment_type END;
ALTER TABLE teacher_records MODIFY employment_type ENUM('gty','gtt') NOT NULL DEFAULT 'gtt';

-- Kepala Sekolah dan Kepala Yayasan memakai satu dashboard bernama Kepala Sekolah.
UPDATE roles SET name = 'Kepala Sekolah', description = 'Dashboard pemantauan Kepala Sekolah (termasuk unsur yayasan); akses ringkasan baca-saja dan program kerja pribadi' WHERE code = 'school_leader';
DELETE ky FROM employee_positions ky
  JOIN employee_positions ks ON ks.user_id = ky.user_id AND ks.role_code = ky.role_code AND ks.position_code = 'kepala_sekolah'
  WHERE ky.position_code = 'kepala_yayasan';
UPDATE employee_positions SET position_code = 'kepala_sekolah', position_name = 'Kepala Sekolah' WHERE position_code = 'kepala_yayasan';
UPDATE users SET position_code = 'kepala_sekolah', position_name = 'Kepala Sekolah' WHERE position_code = 'kepala_yayasan';

-- Jabatan Staff dihapus (Staff = Tata Usaha pada ruang kerja Admin Sekolah). Akun yang hanya berjabatan Staff
-- dinonaktifkan (dapat diaktifkan kembali oleh Superadmin) dan dicatat pada audit log.
INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json)
SELECT NULL, 'migration.staff_account_deactivated', 'user', CAST(u.id AS CHAR), JSON_OBJECT('reason', 'Jabatan Staff dihapus; fungsi Staff dijalankan Tata Usaha pada ruang kerja Admin Sekolah', 'migration', '028')
FROM users u
WHERE u.position_code = 'staf' AND u.is_active = 1
  AND NOT EXISTS (SELECT 1 FROM teacher_records t JOIN teaching_assignments ta ON ta.teacher_record_id = t.id WHERE t.user_id = u.id);
UPDATE users u SET u.is_active = 0
WHERE u.position_code = 'staf'
  AND NOT EXISTS (SELECT 1 FROM teacher_records t JOIN teaching_assignments ta ON ta.teacher_record_id = t.id WHERE t.user_id = u.id);
UPDATE users SET position_code = 'guru', position_name = 'Guru' WHERE position_code = 'staf';
UPDATE employee_positions g JOIN employee_positions s ON s.user_id = g.user_id AND s.position_code = 'staf' AND s.is_primary = 1
  SET g.is_primary = 1, g.is_active = 1 WHERE g.position_code = 'guru';
DELETE s FROM employee_positions s JOIN employee_positions g ON g.user_id = s.user_id AND g.position_code = 'guru' WHERE s.position_code = 'staf';
UPDATE employee_positions SET position_code = 'guru', position_name = 'Guru', role_code = 'guru' WHERE position_code = 'staf';

-- Jabatan rangkap tidak lagi dipakai pada akun Guru/Kepala Sekolah: cukup satu jabatan dari dropdown.
UPDATE employee_positions ep
  JOIN user_roles ur ON ur.user_id = ep.user_id
  JOIN roles r ON r.id = ur.role_id AND r.code IN ('guru','school_leader')
  SET ep.is_active = 0
  WHERE ep.is_primary = 0;

-- Presensi Kepala Sekolah dan Staff dinonaktifkan; jadwal kerja non-pengajar disimpan sebagai histori.
INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json)
SELECT NULL, 'migration.staff_schedule_archived', 'staff_work_schedule', CAST(id AS CHAR), JSON_OBJECT('migration', '028')
FROM staff_work_schedules WHERE is_active = 1;
UPDATE staff_work_schedules SET is_active = 0 WHERE is_active = 1;

INSERT INTO permissions (code, description) VALUES
 ('erapor.verify', 'Memverifikasi lembar nilai rapor guru dan mengekspor ke format e-Rapor'),
 ('workprogram.manage', 'Mengelola program kerja Kepala Sekolah')
ON DUPLICATE KEY UPDATE description = VALUES(description);

DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
WHERE r.code = 'school_leader' AND p.code IN ('attendance.face.enroll','staff.attendance.view');
DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
WHERE p.code IN ('staff.schedule.manage','staff.attendance.view');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'erapor.verify' WHERE r.code = 'admin';
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('workprogram.manage','leadership.school.view','leadership.foundation.view') WHERE r.code = 'school_leader';

-- ===== 7. Istilah publik PPDB -> SPMB =====
UPDATE school_profiles SET title = REPLACE(title, 'PPDB', 'SPMB'), content = REPLACE(content, 'PPDB', 'SPMB')
  WHERE title LIKE '%PPDB%' OR content LIKE '%PPDB%';
UPDATE announcements SET title = REPLACE(title, 'PPDB', 'SPMB'), summary = REPLACE(summary, 'PPDB', 'SPMB'), body = REPLACE(body, 'PPDB', 'SPMB')
  WHERE title LIKE '%PPDB%' OR summary LIKE '%PPDB%' OR body LIKE '%PPDB%';
UPDATE ppdb_faqs SET question = REPLACE(question, 'PPDB', 'SPMB'), answer = REPLACE(answer, 'PPDB', 'SPMB')
  WHERE question LIKE '%PPDB%' OR answer LIKE '%PPDB%';
UPDATE admission_periods SET name = REPLACE(name, 'PPDB', 'SPMB'), description = REPLACE(description, 'PPDB', 'SPMB')
  WHERE name LIKE '%PPDB%' OR description LIKE '%PPDB%';
UPDATE admission_paths SET name = REPLACE(name, 'PPDB', 'SPMB'), description = REPLACE(description, 'PPDB', 'SPMB'), terms = REPLACE(terms, 'PPDB', 'SPMB')
  WHERE name LIKE '%PPDB%' OR description LIKE '%PPDB%' OR terms LIKE '%PPDB%';
UPDATE document_requirements SET name = REPLACE(name, 'PPDB', 'SPMB'), description = REPLACE(description, 'PPDB', 'SPMB')
  WHERE name LIKE '%PPDB%' OR description LIKE '%PPDB%';
UPDATE roles SET description = REPLACE(description, 'PPDB', 'SPMB') WHERE description LIKE '%PPDB%';
UPDATE permissions SET description = REPLACE(description, 'PPDB', 'SPMB') WHERE description LIKE '%PPDB%';
