-- =====================================================================
-- 004 - Liaison instantanée d'un profil start.gg :
--       le joueur colle un code dans la bio de son profil start.gg,
--       l'application le lit via l'API et valide la liaison sans administrateur.
-- =====================================================================
ALTER TABLE identity_claims
  ADD COLUMN verify_code VARCHAR(20) NULL AFTER profile_ref,
  ADD COLUMN method ENUM('admin','bio_code','oauth') NULL AFTER status;
