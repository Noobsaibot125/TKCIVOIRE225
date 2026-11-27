-- Découverte automatique des tournois des organisateurs (start.gg / Challonge)
-- et annonce des nouveaux tournois à tous les gamers (8 h, 14 h, 20 h).
ALTER TABLE notification_jobs
  MODIFY kind ENUM('reminder','manual','change','new_tournament') NOT NULL,
  MODIFY target ENUM('all_subscribers','all_members','all_players','tournament_registrants','tournament_present','organizers','admins') NOT NULL;

ALTER TABLE tournaments
  ADD COLUMN auto_imported TINYINT(1) NOT NULL DEFAULT 0 AFTER auto_sync,
  ADD COLUMN announced_at DATETIME NULL AFTER auto_imported;

-- Dernière recherche de tournois pour chaque compte relié
ALTER TABLE external_accounts
  ADD COLUMN discovered_at DATETIME NULL AFTER api_key,
  ADD COLUMN discovery_error VARCHAR(255) NULL AFTER discovered_at;

-- Les tournois déjà publiés ne sont pas ré-annoncés
UPDATE tournaments SET announced_at = created_at WHERE status <> 'draft';
