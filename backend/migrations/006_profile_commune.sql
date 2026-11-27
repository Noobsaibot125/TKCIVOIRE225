-- Commune du joueur (ex. Abidjan → Yopougon), demandée à l'inscription avec la ville et le téléphone.
ALTER TABLE profiles ADD COLUMN commune VARCHAR(80) NULL AFTER city;
