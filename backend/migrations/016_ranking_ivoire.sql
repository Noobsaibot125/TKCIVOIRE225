-- =====================================================================
-- 016 - Ranking Ivoire : seuls les tournois homologués comptent, avec un
--       barème par catégorie (Mineur / Standard / Majeur).
--       Charte d'homologation Tekken CI 2026 + barème officiel 2026.
-- =====================================================================

ALTER TABLE ranking_seasons
  MODIFY COLUMN type ENUM('general','season','circuit','ivoire') NOT NULL DEFAULT 'season';

-- pending : pas encore décidé ; refused : évènement communautaire hors ranking (art. 12)
ALTER TABLE tournaments
  ADD COLUMN homologation    ENUM('pending','mineur','standard','majeur','refused') NOT NULL DEFAULT 'pending',
  ADD COLUMN homologated_at  DATETIME NULL,
  ADD COLUMN homologated_by  INT UNSIGNED NULL;

-- Tournois déjà homologués par l'organisation (Ranking Ivoire officiel du 9 août 2026).
-- external_id = identifiant de l'évènement start.gg ; sans effet si le tournoi n'est pas sur le site.
UPDATE tournaments SET homologation = 'standard', homologated_at = UTC_TIMESTAMP()
 WHERE source = 'startgg' AND external_id IN (
   '1533926',  -- King of the Hill 2026 ETC Dojo #1 (EMEA)
   '1609314',  -- King of the Hill 2026 TWT Dojo #1
   '1624514',  -- King of the Hill 2026 TWT Dojo #2
   '1677109'   -- King of the Hill 2026 TWT Dojo #5
 );
UPDATE tournaments SET homologation = 'mineur', homologated_at = UTC_TIMESTAMP()
 WHERE source = 'startgg' AND external_id IN (
   '1547463',  -- Sud Showdown
   '1644444',  -- King of the Hill 2026 TWT Dojo #3
   '1663061'   -- King of the Hill 2026 TWT Dojo #4
 );
