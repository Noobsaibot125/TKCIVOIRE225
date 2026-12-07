// Miniatures des notifications push : l'affiche du tournoi recadrée en carré,
// affichée à droite de la notification (comme la miniature d'une vidéo YouTube).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { one } from '../db.js';

const THUMB_DIR = path.join(config.uploadDir, 'notif');
const SIZE = 256;
const MAX_REMOTE_BYTES = 8 * 1024 * 1024;

async function readSource(src) {
  if (src.startsWith('/uploads/')) {
    const root = path.resolve(config.uploadDir);
    const file = path.resolve(root, src.slice('/uploads/'.length).split('?')[0]);
    if (!file.startsWith(root + path.sep)) return null;
    return fs.readFile(file);
  }
  if (/^https:\/\//i.test(src)) {
    const res = await fetch(src, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > MAX_REMOTE_BYTES ? null : buf;
  }
  return null;
}

/** Renvoie l'URL (/uploads/notif/…) d'une miniature carrée de l'image, ou null si impossible. */
export async function notificationThumb(src) {
  if (!src) return null;
  const name = `${crypto.createHash('sha1').update(src).digest('hex').slice(0, 20)}.jpg`;
  const out = path.join(THUMB_DIR, name);
  const url = `/uploads/notif/${name}`;
  try {
    await fs.access(out);
    return url;
  } catch {
    /* à générer */
  }
  try {
    const buf = await readSource(src);
    if (!buf) return null;
    await fs.mkdir(THUMB_DIR, { recursive: true });
    await sharp(buf).rotate().resize(SIZE, SIZE, { fit: 'cover', position: 'attention' }).flatten({ background: '#000' }).jpeg({ quality: 82 }).toFile(out);
    return url;
  } catch {
    return null;
  }
}

/** Visuels d'une tâche de notification : miniature (icon) + grande image (image) quand on la déplie. */
export async function jobVisuals(job) {
  let poster = null;
  const annId = /^announcement:(\d+)(?::maj:\d+)?$/.exec(job.idempotency_key || '')?.[1];
  if (annId) {
    poster = (await one('SELECT image_url FROM announcements WHERE id = ?', [annId]))?.image_url || null;
  } else if (job.tournament_id) {
    poster = (await one('SELECT poster_url FROM tournaments WHERE id = ?', [job.tournament_id]))?.poster_url || null;
  } else {
    const slug = /^\/tournois\/([^/?#]+)/.exec(job.url || '')?.[1];
    if (slug) poster = (await one('SELECT poster_url FROM tournaments WHERE slug = ?', [slug]))?.poster_url || null;
  }
  if (!poster) return {};
  const icon = await notificationThumb(poster);
  return { ...(icon ? { icon } : {}), image: poster };
}
