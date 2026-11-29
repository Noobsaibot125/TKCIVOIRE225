// Optimisation des images envoyées (avatars, affiches, visuels d'annonce).
// La limite d'envoi reste celle de multer (5 Mo par défaut) : on accepte toujours les
// grosses photos de téléphone, mais on stocke une version WebP légère et nettoyée.
//  - redressement selon l'orientation EXIF puis suppression de toutes les métadonnées (GPS…)
//  - redimensionnement sans agrandissement
//  - ré-encodage : un fichier qui n'est pas vraiment une image est refusé
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { badRequest } from './errors.js';

// Pas de cache de fichiers : sous Windows il garde les images ouvertes et empêche leur suppression
sharp.cache(false);

export const IMAGE_PRESETS = {
  // Photo de profil : affichée au plus en 104 px (×2 pour les écrans rétina)
  avatar: { width: 512, height: 512, quality: 82 },
  // Affiche de tournoi : bandeaux et fonds de carte
  poster: { width: 1600, height: 1600, quality: 82 },
  // Visuel d'annonce / classement : souvent du texte, on garde plus de détail
  announcement: { width: 2000, height: 2600, quality: 88 },
};

/** Convertit le fichier reçu par multer en WebP optimisé et met à jour req.file. */
export async function optimizeImage(file, preset) {
  const p = IMAGE_PRESETS[preset];
  if (!p) throw new Error(`Préréglage d'image inconnu : ${preset}`);
  const dir = path.dirname(file.path);
  const base = path.basename(file.filename, path.extname(file.filename));
  // sharp ne peut pas écrire dans son fichier source (cas d'un .webp déjà envoyé)
  const filename = file.filename === `${base}.webp` ? `${base}-o.webp` : `${base}.webp`;
  const target = path.join(dir, filename);
  try {
    await sharp(file.path, { failOn: 'error' })
      .rotate()
      .resize({ width: p.width, height: p.height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: p.quality, effort: 4 })
      .toFile(target);
  } catch {
    await fs.unlink(file.path).catch(() => {});
    await fs.unlink(target).catch(() => {});
    throw badRequest('Image illisible ou endommagée : essaie une autre photo (JPG, PNG ou WebP).');
  }
  if (target !== file.path) await fs.unlink(file.path).catch(() => {});
  const { size } = await fs.stat(target);
  Object.assign(file, { filename, path: target, mimetype: 'image/webp', size });
  return file;
}

/** Middleware à placer juste après multer. */
export const optimizeUpload = (preset) => async (req, res, next) => {
  if (!req.file) return next();
  try {
    await optimizeImage(req.file, preset);
    next();
  } catch (err) {
    next(err);
  }
};
