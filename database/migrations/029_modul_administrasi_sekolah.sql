-- 029 · Modul administrasi sekolah hasil audit kesenjangan (analisis delapan modul)
-- Aditif: tidak menghapus maupun mengubah data yang sudah ada.
-- Cakupan:
--   1. Keuangan murid (SPP/iuran): kunci periode tagihan agar pembuatan tagihan massal tidak ganda.
--      Tabel fee_types, student_invoices, payment_records sudah tersedia sejak migrasi 003.
--   2. Inventaris & fasilitas operasional: aset, peminjaman, pemeliharaan, laporan kerusakan dari guru.
--   3. Surat masuk/keluar (nomor agenda, disposisi Kepala Sekolah, persetujuan surat keluar) dan
--      rapat/notulen beserta tindak lanjut.
--   4. Pembinaan siswa (catatan BK/wali kelas) dengan akses terbatas.
--   5. Bukti pelaksanaan pada realisasi program kerja Kepala Sekolah.

-- ===== 1. Keuangan murid =====
ALTER TABLE student_invoices
  ADD COLUMN class_id INT UNSIGNED NULL AFTER academic_year_id,
  ADD COLUMN period_key VARCHAR(20) NULL AFTER description,
  ADD COLUMN cancel_reason VARCHAR(300) NULL AFTER status,
  ADD UNIQUE KEY uq_invoice_student_fee_period (student_record_id, fee_type_id, period_key),
  ADD INDEX idx_invoice_period (period_key, status),
  ADD CONSTRAINT fk_invoice_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL;

ALTER TABLE payment_records
  ADD COLUMN receipt_number VARCHAR(40) NULL AFTER reference_number,
  ADD UNIQUE KEY uq_payment_receipt (receipt_number);

ALTER TABLE fee_types
  ADD COLUMN default_amount DECIMAL(12,2) NULL AFTER description,
  ADD COLUMN billing_cycle ENUM('monthly','semester','yearly','once') NOT NULL DEFAULT 'monthly' AFTER default_amount;

INSERT INTO fee_types (code, name, description, default_amount, billing_cycle) VALUES
 ('SPP', 'SPP Bulanan', 'Sumbangan Pembinaan Pendidikan per bulan', NULL, 'monthly')
ON DUPLICATE KEY UPDATE name = name;

-- ===== 2. Inventaris =====
CREATE TABLE IF NOT EXISTS inventory_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  category VARCHAR(80) NOT NULL,
  location VARCHAR(120) NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  unit VARCHAR(30) NOT NULL DEFAULT 'unit',
  item_condition ENUM('baik','rusak_ringan','rusak_berat','hilang') NOT NULL DEFAULT 'baik',
  funding_source VARCHAR(80) NULL,
  acquired_on DATE NULL,
  unit_price DECIMAL(14,2) NULL,
  is_loanable TINYINT(1) NOT NULL DEFAULT 1,
  notes VARCHAR(1000) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_inventory_category (category, item_condition),
  CONSTRAINT fk_inventory_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_inventory_price CHECK (unit_price IS NULL OR unit_price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_loans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_id BIGINT UNSIGNED NOT NULL,
  borrower_name VARCHAR(150) NOT NULL,
  borrower_user_id INT UNSIGNED NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  purpose VARCHAR(300) NULL,
  loaned_on DATE NOT NULL,
  due_on DATE NOT NULL,
  returned_on DATE NULL,
  return_condition ENUM('baik','rusak_ringan','rusak_berat','hilang') NULL,
  return_notes VARCHAR(500) NULL,
  status ENUM('borrowed','returned') NOT NULL DEFAULT 'borrowed',
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_loan_status_due (status, due_on),
  CONSTRAINT fk_loan_item FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loan_borrower FOREIGN KEY (borrower_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_loan_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_loan_dates CHECK (due_on >= loaned_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_maintenance (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_id BIGINT UNSIGNED NULL,
  location_text VARCHAR(200) NULL,
  issue VARCHAR(1000) NOT NULL,
  priority ENUM('rendah','sedang','tinggi') NOT NULL DEFAULT 'sedang',
  status ENUM('reported','in_progress','done','cannot_fix') NOT NULL DEFAULT 'reported',
  action_taken VARCHAR(1000) NULL,
  cost DECIMAL(14,2) NULL,
  reported_by INT UNSIGNED NOT NULL,
  reported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_by INT UNSIGNED NULL,
  completed_on DATE NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_maintenance_status (status, priority),
  CONSTRAINT fk_maintenance_item FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE SET NULL,
  CONSTRAINT fk_maintenance_reporter FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_maintenance_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_maintenance_cost CHECK (cost IS NULL OR cost >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 3. Surat & rapat =====
CREATE TABLE IF NOT EXISTS letters (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  direction ENUM('in','out') NOT NULL,
  agenda_number VARCHAR(30) NOT NULL UNIQUE,
  letter_number VARCHAR(120) NULL,
  letter_date DATE NOT NULL,
  received_on DATE NULL,
  counterpart VARCHAR(200) NOT NULL,
  subject VARCHAR(300) NOT NULL,
  classification ENUM('biasa','penting','segera','rahasia') NOT NULL DEFAULT 'biasa',
  summary VARCHAR(2000) NULL,
  file_path VARCHAR(500) NULL,
  status ENUM('registered','awaiting_disposition','disposed','draft','awaiting_approval','approved','returned','sent','archived') NOT NULL,
  disposition_to VARCHAR(200) NULL,
  disposition_user_id INT UNSIGNED NULL,
  disposition_note VARCHAR(1000) NULL,
  disposition_due_on DATE NULL,
  decided_by INT UNSIGNED NULL,
  decided_at DATETIME NULL,
  sent_on DATE NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_letters_direction_status (direction, status, letter_date),
  CONSTRAINT fk_letters_disposition_user FOREIGN KEY (disposition_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_letters_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meetings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  meeting_type ENUM('dewan_guru','komite','yayasan','koordinasi','lainnya') NOT NULL DEFAULT 'dewan_guru',
  held_at DATETIME NOT NULL,
  place VARCHAR(150) NULL,
  chair_name VARCHAR(150) NULL,
  secretary_name VARCHAR(150) NULL,
  attendees TEXT NULL,
  agenda TEXT NULL,
  minutes MEDIUMTEXT NULL,
  share_with_teachers TINYINT(1) NOT NULL DEFAULT 0,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_meetings_held (held_at),
  CONSTRAINT fk_meetings_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meeting_actions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  meeting_id BIGINT UNSIGNED NOT NULL,
  action_text VARCHAR(500) NOT NULL,
  pic_name VARCHAR(150) NULL,
  due_on DATE NULL,
  status ENUM('open','done') NOT NULL DEFAULT 'open',
  done_on DATE NULL,
  done_note VARCHAR(500) NULL,
  INDEX idx_meeting_actions (meeting_id, status),
  CONSTRAINT fk_meeting_actions_meeting FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 4. Pembinaan siswa =====
-- Akses: pembuat catatan, wali kelas murid (kecuali "rahasia"), dan Kepala Sekolah.
-- Admin Sekolah tidak membaca isi catatan; murid tidak melihat catatan pembinaan.
CREATE TABLE IF NOT EXISTS counseling_cases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_record_id INT UNSIGNED NOT NULL,
  category ENUM('akademik','kehadiran','perilaku','pribadi','karier','lainnya') NOT NULL,
  title VARCHAR(200) NOT NULL,
  description VARCHAR(4000) NOT NULL,
  occurred_on DATE NOT NULL,
  confidentiality ENUM('normal','rahasia') NOT NULL DEFAULT 'normal',
  status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open',
  parent_contacted TINYINT(1) NOT NULL DEFAULT 0,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_counseling_student (student_record_id, status),
  CONSTRAINT fk_counseling_student FOREIGN KEY (student_record_id) REFERENCES student_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_counseling_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS counseling_notes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_id BIGINT UNSIGNED NOT NULL,
  note VARCHAR(4000) NOT NULL,
  action_taken VARCHAR(1000) NULL,
  next_follow_up_on DATE NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_counseling_notes_case (case_id, id),
  CONSTRAINT fk_counseling_notes_case FOREIGN KEY (case_id) REFERENCES counseling_cases(id) ON DELETE CASCADE,
  CONSTRAINT fk_counseling_notes_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== 5. Bukti realisasi program kerja =====
ALTER TABLE principal_work_program_logs ADD COLUMN evidence_path VARCHAR(500) NULL AFTER notes;

-- ===== Hak akses =====
INSERT INTO permissions (code, description) VALUES
 ('inventory.manage', 'Mengelola inventaris, peminjaman, dan pemeliharaan aset sekolah'),
 ('inventory.view', 'Melihat ringkasan inventaris dan pemeliharaan'),
 ('inventory.report', 'Melaporkan kerusakan sarana sekolah'),
 ('correspondence.manage', 'Mengelola surat masuk/keluar serta rapat dan notulen'),
 ('correspondence.decide', 'Memberi disposisi surat masuk dan persetujuan surat keluar'),
 ('counseling.manage', 'Mencatat dan menindaklanjuti pembinaan siswa sesuai kewenangan')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('inventory.manage','inventory.view','correspondence.manage') WHERE r.code = 'admin';
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('finance.view','inventory.view','correspondence.decide','counseling.manage') WHERE r.code = 'school_leader';
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('inventory.report','counseling.manage') WHERE r.code = 'guru';
