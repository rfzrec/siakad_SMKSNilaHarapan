-- Multi-penugasan pegawai tanpa menambah role utama; setiap penugasan tetap memetakan ke enam role inti.
ALTER TABLE student_records MODIFY source_application_id INT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS employee_positions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  role_code VARCHAR(40) NOT NULL,
  position_code VARCHAR(40) NOT NULL,
  position_name VARCHAR(120) NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_employee_position (user_id, role_code, position_code),
  INDEX idx_employee_positions_user (user_id, is_active),
  CONSTRAINT fk_employee_position_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_employee_position_role FOREIGN KEY (role_code) REFERENCES roles(code) ON UPDATE CASCADE,
  CONSTRAINT fk_employee_position_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO employee_positions (user_id,role_code,position_code,position_name,is_primary)
SELECT u.id,r.code,COALESCE(NULLIF(u.position_code,''),r.code),COALESCE(NULLIF(u.position_name,''),r.name),1
FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
WHERE r.code IN ('guru','school_leader','admin');

CREATE TABLE IF NOT EXISTS staff_work_schedules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_record_id INT UNSIGNED NOT NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  effective_from DATE NOT NULL,
  effective_until DATE NULL,
  notes VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_staff_schedule_day (teacher_record_id,is_active,day_of_week,effective_from,effective_until),
  CONSTRAINT fk_staff_schedule_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_staff_schedule_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_staff_schedule_day CHECK (day_of_week BETWEEN 1 AND 7),
  CONSTRAINT chk_staff_schedule_time CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_workspace_credentials (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  workspace_code ENUM('operator','tu','admin_ppdb') NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  updated_by INT UNSIGNED NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_workspace_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO permissions (code,description) VALUES
 ('students.import','Mengimpor data siswa melalui berkas Excel'),
 ('staff.schedule.manage','Mengatur jadwal kerja pegawai non-pengajar'),
 ('staff.attendance.view','Melihat presensi kerja pegawai non-pengajar')
ON DUPLICATE KEY UPDATE description=VALUES(description);

INSERT IGNORE INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('students.import','staff.schedule.manage','staff.attendance.view') WHERE r.code IN ('admin','superadmin');
INSERT IGNORE INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code='staff.attendance.view' WHERE r.code='school_leader';

-- Pastikan pimpinan yang sudah ada memiliki profil pegawai agar presensi wajah dapat digunakan.
INSERT INTO teacher_records (user_id,teacher_code,full_name,employment_status)
SELECT u.id,CONCAT('PIM-',LPAD(u.id,6,'0')),u.full_name,'active'
FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id AND r.code='school_leader'
LEFT JOIN teacher_records t ON t.user_id=u.id WHERE t.id IS NULL;

INSERT IGNORE INTO role_permissions (role_id,permission_id) SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code='attendance.face.enroll' WHERE r.code='school_leader';
