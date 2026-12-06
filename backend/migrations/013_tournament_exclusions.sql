-- =====================================================================
-- 013 - Liste d'exclusion : tournois start.gg / Challonge mal détectés
--       (pas ivoiriens, doublon, test…) que l'ajout automatique ne doit
--       plus jamais reprendre. L'administrateur peut les réautoriser.
-- =====================================================================

CREATE TABLE tournament_exclusions (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source       VARCHAR(20)  NOT NULL,
  -- Identifiant de l'événement distant (même valeur que tournaments.external_id)
  external_id  VARCHAR(80)  NOT NULL,
  title        VARCHAR(200) NULL,
  url          VARCHAR(255) NULL,
  reason       VARCHAR(255) NULL,
  created_by   INT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_excl (source, external_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
