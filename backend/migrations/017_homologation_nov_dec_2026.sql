-- =====================================================================
-- 017 - Homologation en « Mineur » décidée par l'organisation (décembre 2026).
--       Ne modifie pas un tournoi déjà traité par un administrateur.
--       Les points sont calculés au démarrage du serveur (syncIvoire).
-- =====================================================================
UPDATE tournaments SET homologation = 'mineur', homologated_at = UTC_TIMESTAMP()
 WHERE source = 'startgg' AND homologation = 'pending' AND external_id IN (
   '1750529',  -- Nightwolf (22 novembre 2026)
   '1762444',  -- Affrontements (6 décembre 2026)
   '1760274'   -- Ultimate Fighting Series 2026 #2 (13 décembre 2026)
 );
