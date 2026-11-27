-- =====================================================================
-- 010 - Liaison start.gg des gamers : confirmation par mot de passe + code e-mail
--       (au lieu du code à coller dans la bio start.gg)
-- =====================================================================
ALTER TABLE identity_claims
  MODIFY COLUMN method ENUM('admin','bio_code','oauth','password_otp') NULL,
  ADD COLUMN otp_hash       CHAR(64) NULL AFTER verify_code,
  ADD COLUMN otp_salt       CHAR(32) NULL AFTER otp_hash,
  ADD COLUMN otp_attempts   TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER otp_salt,
  ADD COLUMN otp_expires_at DATETIME NULL AFTER otp_attempts,
  ADD COLUMN otp_sent_at    DATETIME NULL AFTER otp_expires_at;
