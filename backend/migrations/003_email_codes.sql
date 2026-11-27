-- =====================================================================
-- 003 - Vérification de l'e-mail par code à 6 chiffres (inscription)
--       et réinitialisation du mot de passe par code
-- =====================================================================

-- Inscription en attente : le compte n'est créé qu'après saisie du code reçu par e-mail.
-- payload : { password_hash, gamertag, account_type, organization_name, avatar_url }
CREATE TABLE pending_signups (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(190) NOT NULL,
  payload       JSON NOT NULL,
  code_hash     CHAR(64) NOT NULL,
  code_salt     CHAR(32) NOT NULL,
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at    DATETIME NOT NULL,
  last_sent_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pending_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Réinitialisation : lien (généré par un admin) ou code à 6 chiffres (envoyé par e-mail)
ALTER TABLE password_resets
  ADD COLUMN kind      ENUM('link','code') NOT NULL DEFAULT 'link' AFTER user_id,
  ADD COLUMN code_salt CHAR(32) NULL AFTER token_hash,
  ADD COLUMN attempts  TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER code_salt;
