-- =====================================================================
-- 015 - Streams et rediffusions des tournois
--   streams            chaînes déclarées par l'organisateur sur start.gg (JSON)
--   live_since         début du direct constaté PENDANT le tournoi (NULL = pas en direct)
--   replays            rediffusions retrouvées automatiquement (JSON)
--   replays_checked_at dernière recherche automatique de rediffusion
--   stream_url         lien du stream saisi à la main (tournois hors start.gg, ou correction)
--   replay_url         lien de rediffusion saisi à la main (prioritaire sur l'automatique)
-- =====================================================================

ALTER TABLE tournaments
  ADD COLUMN streams            JSON NULL,
  ADD COLUMN live_since         DATETIME NULL,
  ADD COLUMN replays            JSON NULL,
  ADD COLUMN replays_checked_at DATETIME NULL,
  ADD COLUMN stream_url         VARCHAR(255) NULL,
  ADD COLUMN replay_url         VARCHAR(255) NULL;
