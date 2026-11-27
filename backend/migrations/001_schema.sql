-- =====================================================================
-- Tekken Côte d'Ivoire - schéma initial (MySQL 8+, InnoDB, utf8mb4)
-- Toutes les colonnes DATETIME sont en UTC. L'affichage se fait en
-- Africa/Abidjan (UTC+0, sans heure d'été) côté application.
-- =====================================================================

-- ---------- Comptes, rôles et sessions --------------------------------

CREATE TABLE users (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email           VARCHAR(190) NOT NULL,
  password_hash   VARCHAR(100) NOT NULL,
  -- Le rôle par défaut est TOUJOURS "player". Seul un administrateur
  -- peut attribuer "organizer" ou "admin" (contrôlé côté API).
  role            ENUM('player','organizer','admin') NOT NULL DEFAULT 'player',
  -- Périmètre d'un organisateur : {"create_tournaments":bool,"enter_results":bool,"send_notifications":bool}
  permissions     JSON NULL,
  status          ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active',
  is_demo         TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at   DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profiles (
  user_id         INT UNSIGNED PRIMARY KEY,
  gamertag        VARCHAR(40) NOT NULL,
  display_name    VARCHAR(80) NULL,
  avatar_url      VARCHAR(255) NULL,
  main_character  VARCHAR(60) NULL,
  city            VARCHAR(80) NULL,
  -- Données privées : jamais exposées publiquement
  phone           VARCHAR(30) NULL,
  discord         VARCHAR(60) NULL,
  -- Préférences de notification : {"reminders":true,"announcements":true,"changes":true}
  notification_prefs JSON NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- Contrôle anti-doublon du gamertag (collation insensible à la casse)
  UNIQUE KEY uq_profiles_gamertag (gamertag),
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED NOT NULL,
  token_hash      CHAR(64) NOT NULL,
  user_agent      VARCHAR(255) NULL,
  ip              VARCHAR(64) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at      DATETIME NOT NULL,
  revoked_at      DATETIME NULL,
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY ix_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_resets (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED NOT NULL,
  token_hash      CHAR(64) NOT NULL,
  created_by      INT UNSIGNED NULL,
  expires_at      DATETIME NOT NULL,
  used_at         DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_resets_token (token_hash),
  CONSTRAINT fk_resets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Classements (saisons / circuits / général) -----------------

CREATE TABLE ranking_seasons (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  type            ENUM('general','season','circuit') NOT NULL DEFAULT 'season',
  description     TEXT NULL,
  starts_on       DATE NULL,
  ends_on         DATE NULL,
  -- draft : non visible ; active : visible et alimenté ; closed : visible, figé
  status          ENUM('draft','active','closed') NOT NULL DEFAULT 'draft',
  is_demo         TINYINT(1) NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Barème configurable par saison/circuit. Une seule règle active par classement.
-- config = {
--   "points_by_position": [{"from":1,"to":1,"points":0}, ...],
--   "default_points": 0,               -- position classée non couverte par la table
--   "participation_points": 0,         -- présent vérifié sans position classée
--   "require_verified_attendance": true,
--   "min_present_players": 0           -- en dessous, le tournoi ne rapporte aucun point
-- }
CREATE TABLE ranking_rules (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  season_id       INT UNSIGNED NOT NULL,
  name            VARCHAR(120) NOT NULL,
  config          JSON NOT NULL,
  is_active       TINYINT(1) NOT NULL DEFAULT 1,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_rules_season (season_id),
  CONSTRAINT fk_rules_season FOREIGN KEY (season_id) REFERENCES ranking_seasons(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Tournois -------------------------------------------------

CREATE TABLE tournaments (
  id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug                  VARCHAR(160) NOT NULL,
  title                 VARCHAR(160) NOT NULL,
  subtitle              VARCHAR(200) NULL,
  description           TEXT NULL,
  rules_text            TEXT NULL,
  game_version          VARCHAR(60) NULL,
  poster_url            VARCHAR(255) NULL,
  starts_at             DATETIME NOT NULL,
  ends_at               DATETIME NULL,
  timezone              VARCHAR(40) NOT NULL DEFAULT 'Africa/Abidjan',
  venue                 VARCHAR(160) NULL,
  address               VARCHAR(255) NULL,
  practical_info        TEXT NULL,
  organizer_name        VARCHAR(160) NULL,
  format                VARCHAR(255) NULL,
  entry_fee             VARCHAR(120) NULL,
  payment_instructions  TEXT NULL,
  rewards               TEXT NULL,
  contact               VARCHAR(255) NULL,
  external_link         VARCHAR(255) NULL,
  registration_deadline DATETIME NULL,
  capacity              INT UNSIGNED NULL,
  waitlist_enabled      TINYINT(1) NOT NULL DEFAULT 0,
  allow_unregister      TINYINT(1) NOT NULL DEFAULT 1,
  -- Configuration du formulaire d'inscription :
  -- {"display_name":"optional","discord":"optional","phone":"hidden","note":"hidden"}
  -- valeurs possibles : "required" | "optional" | "hidden"
  registration_fields   JSON NULL,
  status                ENUM('draft','open','closed','completed','cancelled') NOT NULL DEFAULT 'draft',
  is_featured           TINYINT(1) NOT NULL DEFAULT 0,
  results_published_at  DATETIME NULL,
  cancelled_reason      VARCHAR(255) NULL,
  is_demo               TINYINT(1) NOT NULL DEFAULT 0,
  created_by            INT UNSIGNED NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tournaments_slug (slug),
  KEY ix_tournaments_status_start (status, starts_at),
  CONSTRAINT fk_tournaments_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Périmètre des organisateurs : un organisateur n'agit que sur ses tournois
CREATE TABLE tournament_staff (
  tournament_id   INT UNSIGNED NOT NULL,
  user_id         INT UNSIGNED NOT NULL,
  added_by        INT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tournament_id, user_id),
  CONSTRAINT fk_staff_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_staff_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Classements auxquels un tournoi contribue
CREATE TABLE tournament_rankings (
  tournament_id   INT UNSIGNED NOT NULL,
  season_id       INT UNSIGNED NOT NULL,
  PRIMARY KEY (tournament_id, season_id),
  CONSTRAINT fk_tr_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_tr_s FOREIGN KEY (season_id) REFERENCES ranking_seasons(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Inscriptions et présence ------------------------------------

CREATE TABLE registrations (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id     INT UNSIGNED NOT NULL,
  user_id           INT UNSIGNED NOT NULL,
  status            ENUM('pending','confirmed','waitlisted','cancelled') NOT NULL DEFAULT 'confirmed',
  form_data         JSON NULL,
  rules_accepted_at DATETIME NULL,
  cancelled_at      DATETIME NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- Empêche toute inscription en double d'un joueur à un même tournoi
  UNIQUE KEY uq_registration (tournament_id, user_id),
  KEY ix_reg_user (user_id),
  CONSTRAINT fk_reg_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_reg_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE registration_history (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  registration_id  INT UNSIGNED NOT NULL,
  actor_id         INT UNSIGNED NULL,
  action           VARCHAR(40) NOT NULL,
  from_status      VARCHAR(20) NULL,
  to_status        VARCHAR(20) NULL,
  details          JSON NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_rh_reg (registration_id),
  CONSTRAINT fk_rh_reg FOREIGN KEY (registration_id) REFERENCES registrations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- La présence est distincte de l'inscription et n'est jamais déduite automatiquement
CREATE TABLE attendance (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id    INT UNSIGNED NOT NULL,
  user_id          INT UNSIGNED NOT NULL,
  status           ENUM('present','absent','to_verify') NOT NULL,
  validated_by     INT UNSIGNED NULL,
  validated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note             VARCHAR(255) NULL,
  UNIQUE KEY uq_attendance (tournament_id, user_id),
  CONSTRAINT fk_att_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_v FOREIGN KEY (validated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Résultats et points -------------------------------------------

CREATE TABLE tournament_results (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id    INT UNSIGNED NOT NULL,
  user_id          INT UNSIGNED NOT NULL,
  position         INT UNSIGNED NOT NULL,
  note             VARCHAR(255) NULL,
  entered_by       INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_result (tournament_id, user_id),
  KEY ix_result_user (user_id),
  CONSTRAINT fk_res_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_res_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Détail auditable de chaque attribution de points
CREATE TABLE ranking_points (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  season_id        INT UNSIGNED NOT NULL,
  tournament_id    INT UNSIGNED NULL,       -- NULL pour un ajustement manuel hors tournoi
  user_id          INT UNSIGNED NOT NULL,
  rule_id          INT UNSIGNED NULL,
  source           ENUM('computed','manual_adjustment') NOT NULL DEFAULT 'computed',
  points           INT NOT NULL,
  detail           JSON NULL,              -- position, présents, règle appliquée, motif...
  created_by       INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_points_season_user (season_id, user_id),
  KEY ix_points_tournament (tournament_id),
  CONSTRAINT fk_pts_s FOREIGN KEY (season_id) REFERENCES ranking_seasons(id) ON DELETE CASCADE,
  CONSTRAINT fk_pts_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_pts_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_pts_r FOREIGN KEY (rule_id) REFERENCES ranking_rules(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Notifications ---------------------------------------------------

CREATE TABLE push_subscriptions (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          INT UNSIGNED NOT NULL,
  endpoint         TEXT NOT NULL,
  endpoint_hash    CHAR(64) NOT NULL,
  p256dh           VARCHAR(255) NOT NULL,
  auth             VARCHAR(255) NOT NULL,
  user_agent       VARCHAR(255) NULL,
  device_label     VARCHAR(120) NULL,
  status           ENUM('active','expired','revoked') NOT NULL DEFAULT 'active',
  failure_count    INT UNSIGNED NOT NULL DEFAULT 0,
  last_success_at  DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_push_endpoint (endpoint_hash),
  KEY ix_push_user (user_id, status),
  CONSTRAINT fk_push_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rappels configurés par tournoi (J-7, J-3, J-1, Jour J par défaut)
CREATE TABLE tournament_reminders (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id    INT UNSIGNED NOT NULL,
  label            VARCHAR(20) NOT NULL,          -- "J-7", "J-3", "J-1", "Jour J"...
  offset_days      INT UNSIGNED NOT NULL,         -- nombre de jours avant le début
  send_time        CHAR(5) NOT NULL DEFAULT '10:00', -- heure locale Africa/Abidjan
  target           ENUM('tournament_registrants','all_subscribers') NOT NULL DEFAULT 'tournament_registrants',
  title            VARCHAR(120) NOT NULL,
  body             VARCHAR(500) NOT NULL,
  enabled          TINYINT(1) NOT NULL DEFAULT 1,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_rem_t (tournament_id),
  CONSTRAINT fk_rem_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notification_jobs (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id    INT UNSIGNED NULL,
  reminder_id      INT UNSIGNED NULL,
  kind             ENUM('reminder','manual','change') NOT NULL,
  category         ENUM('reminders','announcements','changes') NOT NULL DEFAULT 'announcements',
  target           ENUM('all_subscribers','all_members','tournament_registrants','tournament_present','organizers','admins') NOT NULL,
  title            VARCHAR(120) NOT NULL,
  body             VARCHAR(500) NOT NULL,
  url              VARCHAR(255) NULL,
  send_at          DATETIME NOT NULL,
  status           ENUM('pending','sending','sent','failed','cancelled','expired') NOT NULL DEFAULT 'pending',
  -- Clé anti-doublon : un même rappel n'est programmé qu'une fois
  idempotency_key  VARCHAR(190) NOT NULL,
  stats            JSON NULL,
  error            VARCHAR(500) NULL,
  created_by       INT UNSIGNED NULL,
  sent_at          DATETIME NULL,
  cancelled_reason VARCHAR(255) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_job_idem (idempotency_key),
  KEY ix_job_due (status, send_at),
  KEY ix_job_t (tournament_id),
  CONSTRAINT fk_job_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
  CONSTRAINT fk_job_rem FOREIGN KEY (reminder_id) REFERENCES tournament_reminders(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Boîte de notifications in-app : un message par tâche et par destinataire (anti-doublon)
CREATE TABLE user_notifications (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id           INT UNSIGNED NOT NULL,
  user_id          INT UNSIGNED NOT NULL,
  title            VARCHAR(120) NOT NULL,
  body             VARCHAR(500) NOT NULL,
  url              VARCHAR(255) NULL,
  read_at          DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_un_job_user (job_id, user_id),
  KEY ix_un_user (user_id, created_at),
  CONSTRAINT fk_un_job FOREIGN KEY (job_id) REFERENCES notification_jobs(id) ON DELETE CASCADE,
  CONSTRAINT fk_un_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Journal d'envoi push : une tentative par tâche et par appareil (anti-doublon)
CREATE TABLE notification_logs (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id           INT UNSIGNED NOT NULL,
  user_id          INT UNSIGNED NOT NULL,
  subscription_id  INT UNSIGNED NOT NULL,
  status           ENUM('sent','failed','expired','skipped') NOT NULL,
  status_code      INT NULL,
  error            VARCHAR(500) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_log_job_sub (job_id, subscription_id),
  KEY ix_log_job (job_id),
  CONSTRAINT fk_log_job FOREIGN KEY (job_id) REFERENCES notification_jobs(id) ON DELETE CASCADE,
  CONSTRAINT fk_log_sub FOREIGN KEY (subscription_id) REFERENCES push_subscriptions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Contenus, paramètres et audit -----------------------------------

CREATE TABLE announcements (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title            VARCHAR(160) NOT NULL,
  body             TEXT NOT NULL,
  link             VARCHAR(255) NULL,
  is_published     TINYINT(1) NOT NULL DEFAULT 0,
  is_pinned        TINYINT(1) NOT NULL DEFAULT 0,
  is_demo          TINYINT(1) NOT NULL DEFAULT 0,
  created_by       INT UNSIGNED NULL,
  published_at     DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE platform_settings (
  `key`            VARCHAR(80) PRIMARY KEY,
  value            JSON NOT NULL,
  updated_by       INT UNSIGNED NULL,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id         INT UNSIGNED NULL,
  action           VARCHAR(80) NOT NULL,
  entity_type      VARCHAR(40) NULL,
  entity_id        VARCHAR(40) NULL,
  details          JSON NULL,
  ip               VARCHAR(64) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_audit_created (created_at),
  KEY ix_audit_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Vues publiques (aucune donnée privée) --------------------------
-- Équivalent MySQL des politiques RLS : l'API publique ne lit que ces vues.

CREATE VIEW public_players AS
  SELECT u.id AS user_id, p.gamertag, p.display_name, p.avatar_url, p.main_character, p.city
  FROM users u JOIN profiles p ON p.user_id = u.id
  WHERE u.status = 'active';

CREATE VIEW public_tournaments AS
  SELECT id, slug, title, subtitle, description, rules_text, game_version, poster_url,
         starts_at, ends_at, timezone, venue, address, practical_info, organizer_name,
         format, entry_fee, payment_instructions, rewards, contact, external_link,
         registration_deadline, capacity, waitlist_enabled, allow_unregister,
         registration_fields, status, is_featured, results_published_at,
         cancelled_reason, is_demo, created_at, updated_at
  FROM tournaments
  WHERE status <> 'draft';

-- ---------- Paramètres par défaut ------------------------------------------

INSERT INTO platform_settings (`key`, value) VALUES
('default_reminders', JSON_ARRAY(
  JSON_OBJECT('label','J-7','offset_days',7,'send_time','10:00','target','tournament_registrants','enabled',true,
    'title','Plus qu''une semaine !','body','Plus qu''une semaine avant le tournoi ! Consulte les informations et finalise ton inscription.'),
  JSON_OBJECT('label','J-3','offset_days',3,'send_time','10:00','target','tournament_registrants','enabled',true,
    'title','Le tournoi approche','body','Le tournoi approche. Vérifie ton inscription et les informations pratiques.'),
  JSON_OBJECT('label','J-1','offset_days',1,'send_time','10:00','target','tournament_registrants','enabled',true,
    'title','Rendez-vous demain !','body','Rendez-vous demain ! Retrouve l''adresse et l''heure de début dans l''application.'),
  JSON_OBJECT('label','Jour J','offset_days',0,'send_time','08:00','target','tournament_registrants','enabled',true,
    'title','C''est aujourd''hui !','body','C''est aujourd''hui ! Le tournoi commence bientôt.')
)),
('default_registration_fields', JSON_OBJECT('display_name','optional','discord','optional','phone','hidden','note','hidden')),
('rankings', JSON_OBJECT('general_enabled', true, 'disclaimer', 'Barème de points défini par l''organisation.')),
('privacy_text', JSON_QUOTE('Tekken Côte d''Ivoire collecte uniquement les données nécessaires à la gestion des comptes, des inscriptions, des présences et des classements : adresse e-mail, gamertag, nom d''affichage et, si tu les fournis, ton identifiant Discord ou ton téléphone. Ces coordonnées ne sont jamais affichées publiquement. Seuls ton gamertag, ton nom d''affichage, tes résultats et tes points sont publics. Tu peux modifier ton profil à tout moment et demander la suppression de ton compte auprès de l''organisation. La politique de conservation des données doit être validée par l''organisation avant le lancement public.')),
('home', JSON_OBJECT('eyebrow','La communauté en mouvement','title','Le combat continue.','subtitle','Retrouve les prochains tournois, inscris-toi et suis les performances de la communauté.'));
