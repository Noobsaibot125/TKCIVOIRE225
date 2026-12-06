import { Router } from 'express';
import { z } from 'zod';
import { query, one, json } from '../../db.js';
import { ah, badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { audit } from '../../utils/misc.js';
import { localToUtc } from '../../utils/time.js';
import { canManageTournament, isAdmin, requirePermission } from '../../middleware/auth.js';
import { createJob, runJob, TARGETS } from '../../services/notifier.js';

const router = Router();

router.get(
  '/',
  ah(async (req, res) => {
    const { status, tournament_id } = z
      .object({ status: z.string().optional(), tournament_id: z.coerce.number().int().optional() })
      .parse(req.query);
    const where = [];
    const params = [];
    if (!isAdmin(req.user)) {
      where.push('(j.created_by = ? OR j.tournament_id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?))');
      params.push(req.user.id, req.user.id);
    }
    if (status && status !== 'all') {
      where.push('j.status = ?');
      params.push(status);
    }
    if (tournament_id) {
      where.push('j.tournament_id = ?');
      params.push(tournament_id);
    }
    const rows = await query(
      `SELECT j.*, t.title AS tournament_title, p.gamertag AS created_by_gamertag
         FROM notification_jobs j
         LEFT JOIN tournaments t ON t.id = j.tournament_id
         LEFT JOIN profiles p ON p.user_id = j.created_by
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY (j.status = 'pending') DESC, IF(j.status = 'pending', j.send_at, NULL) ASC, j.send_at DESC
        LIMIT 300`,
      params,
    );
    const subs = await one("SELECT COUNT(*) AS active, COUNT(DISTINCT user_id) AS users FROM push_subscriptions WHERE status = 'active'");
    res.json({
      jobs: rows.map((j) => ({ ...j, stats: json(j.stats, null) })),
      targets: TARGETS,
      push: { active_subscriptions: Number(subs.active), subscribed_users: Number(subs.users) },
    });
  }),
);

const createSchema = z
  .object({
    title: z.string().trim().min(1, 'Titre requis.').max(120),
    body: z.string().trim().min(1, 'Message requis.').max(500),
    // « Joueurs classés » est réservé au message de résultat automatique
    target: z.enum(Object.keys(TARGETS).filter((k) => k !== 'tournament_results')),
    tournament_id: z.number().int().optional().nullable(),
    url: z.string().trim().max(255).optional().nullable(),
    category: z.enum(['announcements', 'changes', 'reminders']).default('announcements'),
    // Programmation en heure locale Africa/Abidjan ; absent = envoi immédiat
    send_at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional().nullable().or(z.literal('')),
  })
  .superRefine((d, ctx) => {
    if (['tournament_registrants', 'tournament_present'].includes(d.target) && !d.tournament_id) {
      ctx.addIssue({ path: ['tournament_id'], code: 'custom', message: 'Choisis le tournoi concerné.' });
    }
  });

router.post(
  '/',
  requirePermission('send_notifications'),
  ah(async (req, res) => {
    const d = createSchema.parse(req.body);
    // Un organisateur ne cible que les inscrits/présents de ses tournois
    if (!isAdmin(req.user)) {
      if (!d.tournament_id || !['tournament_registrants', 'tournament_present'].includes(d.target)) {
        throw forbidden('En tant qu’organisateur, tu peux uniquement notifier les joueurs de tes tournois.');
      }
      if (!(await canManageTournament(req.user, d.tournament_id))) throw forbidden("Ce tournoi n'est pas dans ton périmètre.");
    }
    let url = d.url || null;
    if (d.tournament_id) {
      const t = await one('SELECT slug, status FROM tournaments WHERE id = ?', [d.tournament_id]);
      if (!t) throw notFound('Tournoi introuvable.');
      if (t.status === 'draft' && d.target !== 'organizers' && d.target !== 'admins') throw badRequest('Ce tournoi est encore en brouillon.');
      url = url || `/tournois/${t.slug}`;
    }
    const sendAt = d.send_at ? localToUtc(d.send_at) : new Date();
    if (d.send_at && sendAt < new Date(Date.now() - 60 * 1000)) throw badRequest("La date d'envoi est déjà passée.", { send_at: 'Date passée' });
    const id = await createJob({
      tournamentId: d.tournament_id || null,
      kind: 'manual',
      category: d.category,
      target: d.target,
      title: d.title,
      body: d.body,
      url,
      sendAt,
      createdBy: req.user.id,
    });
    await audit(req, d.send_at ? 'notification.scheduled' : 'notification.sent_now', 'notification_job', id, { target: d.target, title: d.title });
    // Envoi immédiat : traité tout de suite (le planificateur reste le filet de sécurité)
    let stats = null;
    if (!d.send_at) stats = await runJob(id);
    const job = await one('SELECT * FROM notification_jobs WHERE id = ?', [id]);
    res.status(201).json({ job: { ...job, stats: json(job.stats, stats) } });
  }),
);

async function loadJobForUser(req) {
  const job = await one('SELECT * FROM notification_jobs WHERE id = ?', [req.params.id]);
  if (!job) throw notFound('Notification introuvable.');
  if (!isAdmin(req.user) && job.created_by !== req.user.id && !(job.tournament_id && (await canManageTournament(req.user, job.tournament_id)))) {
    throw forbidden();
  }
  return job;
}

router.post(
  '/:id/cancel',
  requirePermission('send_notifications'),
  ah(async (req, res) => {
    const job = await loadJobForUser(req);
    const r = await query("UPDATE notification_jobs SET status = 'cancelled', cancelled_reason = ? WHERE id = ? AND status = 'pending'", [
      'Annulée manuellement',
      job.id,
    ]);
    if (!r.affectedRows) throw conflict('Seule une notification en attente peut être annulée.');
    await audit(req, 'notification.cancelled', 'notification_job', job.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/send-now',
  requirePermission('send_notifications'),
  ah(async (req, res) => {
    const job = await loadJobForUser(req);
    if (job.status !== 'pending') throw conflict('Seule une notification en attente peut être envoyée.');
    await query('UPDATE notification_jobs SET send_at = UTC_TIMESTAMP() WHERE id = ?', [job.id]);
    const stats = await runJob(job.id);
    await audit(req, 'notification.forced', 'notification_job', job.id, { stats });
    res.json({ ok: true, stats });
  }),
);

router.get(
  '/:id/logs',
  ah(async (req, res) => {
    const job = await loadJobForUser(req);
    const logs = await query(
      `SELECT l.id, l.status, l.status_code, l.error, l.created_at, p.gamertag, s.device_label, s.user_agent
         FROM notification_logs l
         JOIN profiles p ON p.user_id = l.user_id
         JOIN push_subscriptions s ON s.id = l.subscription_id
        WHERE l.job_id = ? ORDER BY l.created_at DESC LIMIT 500`,
      [job.id],
    );
    const inbox = await one('SELECT COUNT(*) AS n, SUM(read_at IS NOT NULL) AS read_count FROM user_notifications WHERE job_id = ?', [job.id]);
    res.json({ job: { ...job, stats: json(job.stats, null) }, logs, inbox: { delivered: Number(inbox.n), read: Number(inbox.read_count || 0) } });
  }),
);

export default router;
