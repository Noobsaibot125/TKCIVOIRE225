-- =====================================================================
-- 011 : Classements visuels (images de ranking par circuit) dans les annonces
-- Permet aux administrateurs et organisateurs de publier et mettre à jour
-- un visuel de classement sur l'accueil (Annonces) et dans Classements.
-- =====================================================================

ALTER TABLE announcements
  ADD COLUMN kind ENUM('general','ranking') NOT NULL DEFAULT 'general' AFTER id,
  ADD COLUMN circuit_name VARCHAR(120) NULL AFTER title,
  ADD COLUMN image_url VARCHAR(255) NULL AFTER link,
  ADD COLUMN image_updated_at DATETIME NULL AFTER image_url;

CREATE INDEX ix_announcements_kind_pub ON announcements (kind, is_published, is_pinned, published_at);
