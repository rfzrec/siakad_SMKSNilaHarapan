-- 024: Replace QR-based teacher attendance with face/liveness/location evidence.
-- Legacy QR records/tables are intentionally retained for historical audit; all active QR permissions are revoked.

DELETE rp FROM role_permissions rp
JOIN permissions p ON p.id=rp.permission_id
WHERE p.code IN ('attendance.qr.manage','attendance.qr.self');

CREATE TABLE IF NOT EXISTS teacher_face_enrollments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_record_id INT UNSIGNED NOT NULL,
  compreface_subject VARCHAR(120) NOT NULL,
  compreface_image_id CHAR(36) NOT NULL,
  status ENUM('active','revoked') NOT NULL DEFAULT 'active',
  consent_recorded_at DATETIME NOT NULL,
  enrolled_by INT UNSIGNED NOT NULL,
  enrolled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  UNIQUE KEY uq_teacher_face_enrollment (teacher_record_id),
  UNIQUE KEY uq_teacher_face_image (compreface_image_id),
  CONSTRAINT fk_teacher_face_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT,
  CONSTRAINT fk_teacher_face_enroller FOREIGN KEY (enrolled_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teacher_attendance_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  teacher_record_id INT UNSIGNED NOT NULL,
  event_type ENUM('check_in','activity_selfie','check_out') NOT NULL,
  event_status ENUM('accepted','manual_review','rejected') NOT NULL,
  face_verified TINYINT(1) NOT NULL DEFAULT 0,
  face_similarity DECIMAL(7,5) NULL,
  liveness_status ENUM('live','spoof','unavailable','not_required') NOT NULL,
  liveness_score DECIMAL(7,5) NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  accuracy_m DECIMAL(8,2) NULL,
  distance_m DECIMAL(9,2) NULL,
  location_risk ENUM('low','medium','high','unknown') NOT NULL DEFAULT 'unknown',
  location_signals_json JSON NULL,
  evidence_path VARCHAR(255) NULL,
  evidence_expires_at DATETIME NULL,
  captured_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_attendance_event (session_id, teacher_record_id, event_type),
  INDEX idx_teacher_event_date (teacher_record_id, captured_at),
  INDEX idx_teacher_event_review (event_status, created_at),
  INDEX idx_teacher_event_expiry (evidence_expires_at),
  CONSTRAINT fk_teacher_event_session FOREIGN KEY (session_id) REFERENCES attendance_sessions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_teacher_event_teacher FOREIGN KEY (teacher_record_id) REFERENCES teacher_records(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE teacher_session_attendance
  MODIFY source ENUM('physical_verification','manual_admin','assignment','face_biometric') NOT NULL,
  ADD COLUMN teacher_acknowledged_at DATETIME NULL,
  ADD COLUMN teacher_acknowledgement_notes VARCHAR(500) NULL;

UPDATE teacher_qr_challenges SET status='revoked', revoked_at=COALESCE(revoked_at,NOW()) WHERE status='active';

INSERT INTO permissions (code,description) VALUES
 ('attendance.face.enroll','Mendaftarkan biometrik wajah guru dengan persetujuan'),
 ('attendance.face.manage','Mengelola status pendaftaran biometrik guru')
ON DUPLICATE KEY UPDATE description=VALUES(description);

INSERT IGNORE INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code='attendance.face.enroll' WHERE r.code='guru';
INSERT IGNORE INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('attendance.face.manage','attendance.view') WHERE r.code='admin';
