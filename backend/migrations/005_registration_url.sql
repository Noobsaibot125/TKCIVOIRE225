-- Lien d'inscription externe (start.gg, Challonge, formulaire…) pour les tournois créés à la main.
-- Quand il est renseigné, le bouton « S'inscrire » de la fiche renvoie vers ce lien.
ALTER TABLE tournaments
  ADD COLUMN registration_url VARCHAR(255) NULL AFTER external_link;

CREATE OR REPLACE VIEW public_tournaments AS
  SELECT id, slug, title, subtitle, description, rules_text, game_version, poster_url,
         starts_at, ends_at, timezone, venue, address, practical_info, organizer_name,
         format, entry_fee, payment_instructions, rewards, contact, external_link, registration_url,
         registration_deadline, capacity, waitlist_enabled, allow_unregister,
         registration_fields, status, source, external_url, external_entrants, last_synced_at,
         is_featured, results_published_at, cancelled_reason, is_demo, created_at, updated_at
  FROM tournaments
  WHERE status <> 'draft';
