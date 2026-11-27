-- =====================================================================
-- 002 - Comptes organisateurs, import start.gg / Challonge,
--       joueurs importés automatiquement, classement annuel
-- =====================================================================

-- Joueurs créés automatiquement à partir des résultats importés (« non réclamés ») :
-- ils n'ont ni e-mail réel ni mot de passe utilisable et ne peuvent pas se connecter.
ALTER TABLE users
  MODIFY status ENUM('active','suspended','deleted','unclaimed') NOT NULL DEFAULT 'active';

ALTER TABLE profiles
  ADD COLUMN organization_name VARCHAR(120) NULL AFTER city;

-- Comptes externes liés à un utilisateur (OAuth start.gg, clé API Challonge).
-- Les jetons et clés sont chiffrés (AES-256-GCM, clé INTEGRATIONS_SECRET).
CREATE TABLE external_accounts (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id            INT UNSIGNED NOT NULL,
  provider           ENUM('startgg','challonge') NOT NULL,
  external_user_id   VARCHAR(64) NULL,
  external_player_id VARCHAR(64) NULL,
  slug               VARCHAR(160) NULL,
  display_name       VARCHAR(120) NULL,
  access_token       TEXT NULL,
  refresh_token      TEXT NULL,
  token_expires_at   DATETIME NULL,
  api_key            TEXT NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ext_account (user_id, provider),
  KEY ix_ext_player (provider, external_player_id),
  CONSTRAINT fk_ext_acc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Correspondance « joueur sur start.gg / Challonge » → utilisateur (réel ou importé)
-- external_key : "player:<id start.gg>" | "user:<pseudo challonge>" | "name:<nom en minuscules>"
CREATE TABLE external_identities (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider      ENUM('startgg','challonge') NOT NULL,
  external_key  VARCHAR(160) NOT NULL,
  display_name  VARCHAR(120) NULL,
  user_id       INT UNSIGNED NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_identity (provider, external_key),
  KEY ix_identity_user (user_id),
  CONSTRAINT fk_identity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Demandes de rattachement d'un profil importé à un compte joueur (validées par un admin
-- lorsque l'identité n'a pas pu être prouvée par OAuth)
CREATE TABLE identity_claims (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED NOT NULL,
  provider        ENUM('startgg','challonge') NOT NULL,
  external_key    VARCHAR(160) NOT NULL,
  profile_ref     VARCHAR(255) NULL,
  target_user_id  INT UNSIGNED NULL,
  status          ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by     INT UNSIGNED NULL,
  reviewed_at     DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_claims_status (status),
  CONSTRAINT fk_claim_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tournois importés : source et synchronisation
ALTER TABLE tournaments
  ADD COLUMN source              ENUM('manual','startgg','challonge') NOT NULL DEFAULT 'manual' AFTER status,
  ADD COLUMN external_id         VARCHAR(80) NULL AFTER source,
  ADD COLUMN external_slug       VARCHAR(190) NULL AFTER external_id,
  ADD COLUMN external_url        VARCHAR(255) NULL AFTER external_slug,
  ADD COLUMN external_entrants   INT UNSIGNED NULL AFTER external_url,
  ADD COLUMN auto_sync           TINYINT(1) NOT NULL DEFAULT 1 AFTER external_entrants,
  ADD COLUMN last_synced_at      DATETIME NULL AFTER auto_sync,
  ADD COLUMN sync_error          VARCHAR(500) NULL AFTER last_synced_at,
  ADD COLUMN results_imported_at DATETIME NULL AFTER sync_error,
  ADD UNIQUE KEY uq_tournament_external (source, external_id);

-- Vues publiques mises à jour
CREATE OR REPLACE VIEW public_players AS
  SELECT u.id AS user_id, p.gamertag, p.display_name, p.avatar_url, p.main_character, p.city,
         (u.status = 'unclaimed') AS is_unclaimed
  FROM users u JOIN profiles p ON p.user_id = u.id
  WHERE u.status IN ('active','unclaimed');

CREATE OR REPLACE VIEW public_tournaments AS
  SELECT id, slug, title, subtitle, description, rules_text, game_version, poster_url,
         starts_at, ends_at, timezone, venue, address, practical_info, organizer_name,
         format, entry_fee, payment_instructions, rewards, contact, external_link,
         registration_deadline, capacity, waitlist_enabled, allow_unregister,
         registration_fields, status, source, external_url, external_entrants, last_synced_at,
         is_featured, results_published_at, cancelled_reason, is_demo, created_at, updated_at
  FROM tournaments
  WHERE status <> 'draft';

-- Paramètres : publication automatique des résultats importés + classement annuel.
-- Le barème ci-dessous est PROVISOIRE (aucun barème officiel fourni) et modifiable
-- dans Admin → Saisons & barèmes.
INSERT INTO platform_settings (`key`, value) VALUES
('integrations', JSON_OBJECT('auto_publish_imported_results', true, 'sync_interval_minutes', 15)),
('annual_ranking', JSON_OBJECT(
  'enabled', true,
  'default_rule', JSON_OBJECT(
    'points_by_position', JSON_ARRAY(
      JSON_OBJECT('from',1,'to',1,'points',100), JSON_OBJECT('from',2,'to',2,'points',80),
      JSON_OBJECT('from',3,'to',3,'points',65),  JSON_OBJECT('from',4,'to',4,'points',55),
      JSON_OBJECT('from',5,'to',6,'points',45),  JSON_OBJECT('from',7,'to',8,'points',35),
      JSON_OBJECT('from',9,'to',12,'points',25), JSON_OBJECT('from',13,'to',16,'points',15),
      JSON_OBJECT('from',17,'to',24,'points',10),JSON_OBJECT('from',25,'to',32,'points',5)),
    'default_points', 2, 'participation_points', 0,
    'require_verified_attendance', true, 'min_present_players', 0)))
ON DUPLICATE KEY UPDATE value = value;
