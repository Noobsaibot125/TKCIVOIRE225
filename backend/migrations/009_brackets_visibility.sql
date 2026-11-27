-- Tournois publics / privés (un tournoi privé n'apparaît dans aucune liste publique :
-- il n'est accessible que par son lien) et brackets gérés directement sur la plateforme.
ALTER TABLE tournaments
  ADD COLUMN visibility ENUM('public','private') NOT NULL DEFAULT 'public' AFTER status;

CREATE TABLE brackets (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tournament_id      INT UNSIGNED NOT NULL,
  type               ENUM('single','double','round_robin') NOT NULL DEFAULT 'double',
  status             ENUM('setup','underway','complete') NOT NULL DEFAULT 'setup',
  grand_final_reset  TINYINT(1) NOT NULL DEFAULT 1,
  started_at         DATETIME NULL,
  completed_at       DATETIME NULL,
  created_by         INT UNSIGNED NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bracket_tournament (tournament_id),
  CONSTRAINT fk_bracket_t FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bracket_participants (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bracket_id  INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  seed        SMALLINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_bp_user (bracket_id, user_id),
  CONSTRAINT fk_bp_b FOREIGN KEY (bracket_id) REFERENCES brackets(id) ON DELETE CASCADE,
  CONSTRAINT fk_bp_u FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Résultats saisis (l'état du bracket est recalculé à partir d'eux)
CREATE TABLE bracket_results (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bracket_id   INT UNSIGNED NOT NULL,
  match_key    VARCHAR(20) NOT NULL,
  p1_id        INT UNSIGNED NOT NULL,
  p2_id        INT UNSIGNED NOT NULL,
  winner_id    INT UNSIGNED NOT NULL,
  score1       TINYINT UNSIGNED NULL,
  score2       TINYINT UNSIGNED NULL,
  reported_by  INT UNSIGNED NULL,
  reported_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_br_match (bracket_id, match_key),
  CONSTRAINT fk_br_b FOREIGN KEY (bracket_id) REFERENCES brackets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE OR REPLACE VIEW public_tournaments AS
  SELECT id, slug, title, subtitle, description, rules_text, game_version, poster_url,
         starts_at, ends_at, timezone, venue, address, practical_info, organizer_name,
         format, entry_fee, payment_instructions, rewards, contact, external_link, registration_url,
         registration_deadline, capacity, waitlist_enabled, allow_unregister,
         registration_fields, status, visibility, source, external_url, external_entrants, last_synced_at,
         is_featured, results_published_at, cancelled_reason, is_demo, created_at, updated_at
  FROM tournaments
  WHERE status <> 'draft';
