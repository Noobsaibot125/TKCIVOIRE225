import { Router } from 'express';
import { z } from 'zod';
import { query, json } from '../../db.js';
import fs from 'node:fs';
import { ah, HttpError, notFound } from '../../utils/errors.js';
import { systemStatus } from '../../services/system.js';
import { createBackup, backupPath } from '../../services/backup.js';
import { audit } from '../../utils/misc.js';
import { requireRole } from '../../middleware/auth.js';
import { getAllSettings, setSetting } from '../../services/settings.js';
import { pushEnabled } from '../../config.js';
import { mailEnabled } from '../../services/mailer.js';

const router = Router();
router.use(requireRole('admin'));

// ---------- État du système et sauvegardes ----------------------------------------

router.get(
  '/system',
  ah(async (req, res) => {
    res.json(await systemStatus());
  }),
);

let backupRunning = false;
router.post(
  '/backups',
  ah(async (req, res) => {
    if (backupRunning) throw new HttpError(409, 'Une sauvegarde est déjà en cours.');
    backupRunning = true;
    try {
      const b = await createBackup();
      await audit(req, 'backup.created', 'backup', null, { name: b.name, size: b.size, rows: b.rows });
      res.status(201).json({ backup: b });
    } finally {
      backupRunning = false;
    }
  }),
);

// Téléchargement : copie hors serveur à conserver (ordinateur, Google Drive…)
router.get(
  '/backups/:name',
  ah(async (req, res) => {
    const file = backupPath(req.params.name);
    if (!file || !fs.existsSync(file)) throw notFound('Sauvegarde introuvable.');
    await audit(req, 'backup.downloaded', 'backup', null, { name: req.params.name });
    res.download(file, req.params.name);
  }),
);

// ---------- Paramètres ---------------------------------------------------------

const reminderDefault = z.object({
  label: z.string().trim().min(1).max(20),
  offset_days: z.number().int().min(0).max(60),
  send_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  target: z.enum(['tournament_registrants', 'all_subscribers']),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(400),
  enabled: z.boolean(),
});
const fieldMode = z.enum(['required', 'optional', 'hidden']);

const settingsSchema = z
  .object({
    default_reminders: z.array(reminderDefault).max(10),
    default_registration_fields: z.object({ display_name: fieldMode, discord: fieldMode, phone: fieldMode, note: fieldMode }),
    rankings: z.object({ general_enabled: z.boolean(), disclaimer: z.string().max(300), include_unknown_country: z.boolean().optional() }),
    privacy_text: z.string().max(10000),
    home: z.object({ eyebrow: z.string().max(80), title: z.string().max(80), subtitle: z.string().max(300) }),
  })
  .partial();

router.get(
  '/settings',
  ah(async (req, res) => {
    res.json({ settings: await getAllSettings(), services: { push: pushEnabled(), mail: mailEnabled() } });
  }),
);

router.put(
  '/settings',
  ah(async (req, res) => {
    const d = settingsSchema.parse(req.body);
    for (const [k, v] of Object.entries(d)) await setSetting(k, v, req.user.id);
    await audit(req, 'settings.updated', 'settings', null, { keys: Object.keys(d) });
    res.json({ settings: await getAllSettings() });
  }),
);

// ---------- Journal d'audit -----------------------------------------------------------

router.get(
  '/audit',
  ah(async (req, res) => {
    const { action, page } = z.object({ action: z.string().max(80).optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    const where = action ? 'WHERE a.action LIKE ?' : '';
    const rows = await query(
      `SELECT a.*, p.gamertag AS actor_gamertag FROM audit_logs a LEFT JOIN profiles p ON p.user_id = a.actor_id
        ${where} ORDER BY a.id DESC LIMIT 100 OFFSET ?`,
      action ? [`${action}%`, (page - 1) * 100] : [(page - 1) * 100],
    );
    res.json({ logs: rows.map((r) => ({ ...r, details: json(r.details, null) })), page });
  }),
);

export default router;
