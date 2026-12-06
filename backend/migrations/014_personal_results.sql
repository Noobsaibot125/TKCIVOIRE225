-- =====================================================================
-- 014 - Notification de résultat personnalisée : après la publication
--       des résultats d'un tournoi, chaque joueur classé reçoit SA place,
--       ses points et son évolution au classement annuel.
--       Une seule tâche par tournoi ; le texte propre à chaque joueur est
--       stocké dans « personal » ({ user_id: { title, body, url } }).
-- =====================================================================

ALTER TABLE notification_jobs
  MODIFY kind ENUM('reminder','manual','change','new_tournament','result') NOT NULL,
  MODIFY target ENUM('all_subscribers','all_members','all_players','players_not_registered','tournament_registrants','tournament_present','tournament_results','organizers','admins') NOT NULL,
  ADD COLUMN personal JSON NULL AFTER url;
