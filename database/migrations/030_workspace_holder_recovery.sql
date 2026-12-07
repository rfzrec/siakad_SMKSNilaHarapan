-- 030 · Pemegang ruang kerja Admin Sekolah dan pemulihan kata sandi terverifikasi
-- Setiap ruang kerja (Operator, TU, Admin SPMB) dipegang orang yang berbeda. Penggantian/pemulihan kata sandi
-- wajib membuktikan bahwa pelakunya adalah pemegang sah:
--   - Ganti sandi  : sandi akun Admin + sandi ruang kerja lama.
--   - Lupa sandi A : sandi akun Admin + kode OTP ke email pemulihan pemegang yang sudah terverifikasi.
--   - Lupa sandi B : permintaan -> Superadmin memverifikasi identitas pemegang di luar sistem -> kode pemulihan
--                    sekali pakai (30 menit) diserahkan langsung kepada pemegang. Superadmin tidak pernah
--                    mengetahui sandi baru.
-- Setiap penggantian menaikkan credential_version sehingga sesi yang sedang membuka ruang kerja otomatis terkunci.
-- Aditif: tidak mengubah sandi ruang kerja yang sudah ada.

ALTER TABLE admin_workspace_credentials
  ADD COLUMN holder_name VARCHAR(150) NULL AFTER password_hash,
  ADD COLUMN holder_user_id INT UNSIGNED NULL AFTER holder_name,
  ADD COLUMN recovery_email VARCHAR(190) NULL AFTER holder_user_id,
  ADD COLUMN recovery_email_verified_at DATETIME NULL AFTER recovery_email,
  ADD COLUMN credential_version INT UNSIGNED NOT NULL DEFAULT 1 AFTER recovery_email_verified_at,
  ADD COLUMN password_changed_at DATETIME NULL AFTER credential_version,
  ADD CONSTRAINT fk_workspace_holder_user FOREIGN KEY (holder_user_id) REFERENCES users(id) ON DELETE SET NULL;

UPDATE admin_workspace_credentials SET password_changed_at = updated_at WHERE password_changed_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_workspace_recovery (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  workspace_code ENUM('operator','tu','admin_ppdb') NOT NULL,
  purpose ENUM('verify_email','reset_email_otp','superadmin_ticket') NOT NULL,
  status ENUM('pending','approved','used','expired','rejected','cancelled') NOT NULL DEFAULT 'pending',
  code_hash CHAR(64) NULL,
  target_email VARCHAR(190) NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NULL,
  request_reason VARCHAR(500) NULL,
  claimed_holder_name VARCHAR(150) NULL,
  requested_by INT UNSIGNED NOT NULL,
  decided_by INT UNSIGNED NULL,
  decided_at DATETIME NULL,
  decision_note VARCHAR(500) NULL,
  new_holder_name VARCHAR(150) NULL,
  new_recovery_email VARCHAR(190) NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_workspace_recovery (workspace_code, purpose, status, created_at),
  CONSTRAINT fk_workspace_recovery_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_recovery_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
