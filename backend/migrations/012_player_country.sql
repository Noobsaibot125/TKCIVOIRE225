-- =====================================================================
-- 012 - Pays des joueurs : les classements (saison, général, circuits)
--       sont réservés aux joueurs de Côte d'Ivoire.
--       Les résultats de tournoi restent ouverts à tous.
-- =====================================================================

ALTER TABLE profiles
  -- Pays indiqué sur le profil start.gg (« Ivory Coast »…), NULL si inconnu
  ADD COLUMN country            VARCHAR(80) NULL AFTER city,
  ADD COLUMN country_checked_at DATETIME NULL AFTER country,
  -- Décision de l'administrateur : auto = selon le pays start.gg ;
  -- include / exclude = forcé (Ivoirien de la diaspora, pays non renseigné, erreur…)
  ADD COLUMN national_ranking   ENUM('auto','include','exclude') NOT NULL DEFAULT 'auto' AFTER country_checked_at;
