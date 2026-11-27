-- Annonces quotidiennes (8 h, 14 h, 20 h) jusqu'à la clôture des inscriptions,
-- envoyées seulement aux gamers qui ne sont pas encore inscrits au tournoi.
ALTER TABLE notification_jobs
  MODIFY target ENUM('all_subscribers','all_members','all_players','players_not_registered','tournament_registrants','tournament_present','organizers','admins') NOT NULL;
