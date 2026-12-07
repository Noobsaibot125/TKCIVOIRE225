import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import { optimizeUpload } from '../../utils/images.js';
import { z } from 'zod';
import { config } from '../../config.js';
import { query, one } from '../../db.js';
import { ah, badRequest, forbidden, notFound } from '../../utils/errors.js';
import { audit, randomToken } from '../../utils/misc.js';
import { isAdmin } from '../../middleware/auth.js';
import { removeUpload } from '../auth.js';
import { createJob, runJob } from '../../services/notifier.js';

const router = Router();

// ---------- Upload de visuel d'annonce / ranking (8 Mo max, JPG/PNG/WebP) ----------

const annDir = path.join(config.uploadDir, 'announcements');
fs.mkdirSync(annDir, { recursive: true });
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const MAX_IMAGE_MB = Math.max(config.uploadMaxMb || 5, 8);

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: annDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${randomToken(10)}${IMAGE_TYPES[file.mimetype] || '.img'}`),
  }),
  limits: { fileSize: MAX_IMAGE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    IMAGE_TYPES[file.mimetype]
      ? cb(null, true)
      : cb(badRequest('Image : formats acceptés JPG, PNG ou WebP.', { image: 'Format non accepté' })),
});

const withImage = (req, res, next) =>
  imageUpload.single('image')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(badRequest(`L'image dépasse ${MAX_IMAGE_MB} Mo.`, { image: `Image trop lourde (${MAX_IMAGE_MB} Mo max)` }));
    next(err);
  });

const annSchema = z
  .object({
    kind: z.enum(['general', 'ranking']).default('general'),
    title: z.string().trim().min(2, 'Le titre doit contenir au moins 2 caractères.').max(160),
    circuit_name: z.string().trim().max(120).optional().nullable(),
    body: z.string().trim().max(5000).optional().default(''),
    link: z.string().trim().max(255).optional().nullable(),
    image_url: z.string().trim().max(255).optional().nullable(),
    is_published: z.boolean().default(true),
    is_pinned: z.boolean().optional().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.kind === 'ranking' && !d.image_url) {
      ctx.addIssue({ path: ['image_url'], code: 'custom', message: 'Importe une image de classement.' });
    }
    if (d.kind === 'general' && (!d.body || d.body.length < 2) && !d.image_url) {
      ctx.addIssue({ path: ['body'], code: 'custom', message: 'Saisis un texte ou ajoute une image.' });
    }
    if (d.image_url && !d.image_url.startsWith('/uploads/') && !/^https?:\/\//i.test(d.image_url)) {
      ctx.addIssue({ path: ['image_url'], code: 'custom', message: "URL d'image invalide." });
    }
    if (d.link && !d.link.startsWith('/') && !/^https?:\/\//i.test(d.link)) {
      ctx.addIssue({ path: ['link'], code: 'custom', message: 'Lien invalide (chemin /... ou URL https://...).' });
    }
  });

const notifyKey = (id) => `announcement:${id}`;

/**
 * Notifie tous les membres d'une annonce publiée par un administrateur.
 *  - première publication : « Titre » (une seule fois par annonce) ;
 *  - mise à jour d'une annonce déjà notifiée : « Mise à jour : Titre », au plus une fois
 *    toutes les 10 minutes par annonce (plusieurs corrections d'affilée = une seule notification).
 * Retourne true si la notification part.
 */
async function notifyAnnouncement(req, id) {
  if (!isAdmin(req.user)) return false;
  const a = await one('SELECT * FROM announcements WHERE id = ? AND is_published = 1', [id]);
  if (!a) return false;
  const ranking = a.kind === 'ranking';
  const text = String(a.body || '').replace(/\s+/g, ' ').trim();
  const body =
    text.slice(0, 200) ||
    (ranking ? `Le classement${a.circuit_name ? ` ${a.circuit_name}` : ''} vient d'être publié.` : 'Nouvelle annonce de la communauté.');
  const first = !(await one('SELECT id FROM notification_jobs WHERE idempotency_key = ?', [notifyKey(a.id)]));
  const title = ranking ? `Classement : ${a.title}` : a.title;
  let jobId;
  try {
    jobId = await createJob({
      kind: 'manual',
      category: 'announcements',
      target: 'all_members',
      title: first ? title : `Mise à jour : ${title}`.slice(0, 120),
      body,
      // Lien interne de l'annonce, sinon l'accueil où défilent les annonces
      url: a.link && a.link.startsWith('/') ? a.link : '/',
      createdBy: req.user.id,
      key: first ? notifyKey(a.id) : `${notifyKey(a.id)}:maj:${Math.floor(Date.now() / 600000)}`,
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return false;
    throw e;
  }
  await audit(req, 'announcement.notified', 'announcement', a.id, { job_id: jobId, update: !first });
  // Envoi tout de suite, sans faire attendre l'administrateur (le planificateur reste le filet de sécurité)
  runJob(jobId).catch(() => {});
  return true;
}

function serialize(a) {
  return {
    ...a,
    notified: Boolean(a.notified),
    kind: a.kind || 'general',
    is_published: Boolean(a.is_published),
    is_pinned: Boolean(a.is_pinned),
    is_demo: Boolean(a.is_demo),
    author_name: a.organization_name || a.author_gamertag || null,
  };
}

// Upload d'une image de classement / annonce
router.post(
  '/upload',
  withImage,
  optimizeUpload('announcement'),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('Aucune image reçue.');
    const url = `/uploads/announcements/${req.file.filename}`;
    res.status(201).json({ url });
  }),
);

// Liste : tout pour l'administrateur, uniquement ses propres publications pour l'organisateur
router.get(
  '/',
  ah(async (req, res) => {
    const admin = isAdmin(req.user);
    const rows = await query(
      `SELECT a.*, p.gamertag AS author_gamertag, p.organization_name,
              EXISTS(SELECT 1 FROM notification_jobs j
                      WHERE j.idempotency_key = CONCAT('announcement:', a.id) COLLATE utf8mb4_unicode_ci) AS notified
         FROM announcements a
         LEFT JOIN profiles p ON p.user_id = a.created_by
        ${admin ? '' : 'WHERE a.created_by = ?'}
        ORDER BY a.is_pinned DESC, COALESCE(a.image_updated_at, a.published_at, a.created_at) DESC`,
      admin ? [] : [req.user.id],
    );
    res.json({ announcements: rows.map(serialize), can_pin: admin });
  }),
);

router.post(
  '/',
  ah(async (req, res) => {
    const d = annSchema.parse(req.body);
    const pinned = isAdmin(req.user) ? d.is_pinned : false;
    const r = await query(
      `INSERT INTO announcements (kind, title, circuit_name, body, link, image_url, image_updated_at, is_published, is_pinned, created_by, published_at)
       VALUES (?,?,?,?,?,?, IF(? IS NOT NULL, UTC_TIMESTAMP(), NULL), ?,?,?, IF(?, UTC_TIMESTAMP(), NULL))`,
      [
        d.kind,
        d.title,
        d.circuit_name || null,
        d.body || '',
        d.link || null,
        d.image_url || null,
        d.image_url || null,
        d.is_published,
        pinned,
        req.user.id,
        d.is_published,
      ],
    );
    await audit(req, d.kind === 'ranking' ? 'ranking_visual.created' : 'announcement.created', 'announcement', r.insertId, {
      kind: d.kind,
      title: d.title,
      circuit: d.circuit_name || null,
    });
    const notified = d.is_published ? await notifyAnnouncement(req, r.insertId) : false;
    res.status(201).json({ id: r.insertId, notified });
  }),
);

router.put(
  '/:id',
  ah(async (req, res) => {
    const d = annSchema.parse(req.body);
    const a = await one('SELECT * FROM announcements WHERE id = ?', [req.params.id]);
    if (!a) throw notFound('Annonce introuvable.');
    if (!isAdmin(req.user) && a.created_by !== req.user.id) {
      throw forbidden('Tu ne peux modifier que tes propres classements et annonces.');
    }
    const pinned = isAdmin(req.user) ? d.is_pinned : Boolean(a.is_pinned);
    const nextImage = d.image_url || null;
    const imageChanged = nextImage !== (a.image_url || null);
    await query(
      `UPDATE announcements
          SET kind = ?,
              title = ?,
              circuit_name = ?,
              body = ?,
              link = ?,
              image_url = ?,
              image_updated_at = IF(?, IF(? IS NOT NULL, UTC_TIMESTAMP(), NULL), image_updated_at),
              is_published = ?,
              is_pinned = ?,
              published_at = IF(?, COALESCE(published_at, UTC_TIMESTAMP()), NULL)
        WHERE id = ?`,
      [
        d.kind,
        d.title,
        d.circuit_name || null,
        d.body || '',
        d.link || null,
        nextImage,
        imageChanged,
        nextImage,
        d.is_published,
        pinned,
        d.is_published,
        a.id,
      ],
    );
    if (imageChanged && a.image_url) removeUpload(a.image_url);
    await audit(req, d.kind === 'ranking' ? 'ranking_visual.updated' : 'announcement.updated', 'announcement', a.id, {
      kind: d.kind,
      title: d.title,
      published: d.is_published,
      image_updated: imageChanged,
    });
    // Annonce en ligne : première publication ou mise à jour, tous les membres sont prévenus
    const notified = d.is_published ? await notifyAnnouncement(req, a.id) : false;
    res.json({ ok: true, notified });
  }),
);

router.delete(
  '/:id',
  ah(async (req, res) => {
    const a = await one('SELECT id, created_by, image_url, kind FROM announcements WHERE id = ?', [req.params.id]);
    if (!a) throw notFound('Annonce introuvable.');
    if (!isAdmin(req.user) && a.created_by !== req.user.id) {
      throw forbidden('Tu ne peux supprimer que tes propres classements et annonces.');
    }
    await query('DELETE FROM announcements WHERE id = ?', [a.id]);
    if (a.image_url) removeUpload(a.image_url);
    await audit(req, a.kind === 'ranking' ? 'ranking_visual.deleted' : 'announcement.deleted', 'announcement', a.id);
    res.json({ ok: true });
  }),
);

export default router;
