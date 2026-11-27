import { query } from '../db.js';
import { getSetting } from './settings.js';
import { computeReminderSendAt, toSqlDate } from '../utils/time.js';

/** Statuts de tournoi pour lesquels les rappels restent actifs. */
export const REMINDER_ACTIVE_STATUSES = ['open', 'closed'];

/**
 * Calcule (sans effet de bord) les rappels attendus pour un tournoi.
 * La clé idempotente dépend du tournoi, du rappel et de l'instant d'envoi :
 * si la date du tournoi change, l'ancienne tâche est annulée et une nouvelle est créée.
 */
export function buildReminderPlan(tournament, reminders, now = new Date()) {
  if (!REMINDER_ACTIVE_STATUSES.includes(tournament.status)) return [];
  const startsAt = new Date(tournament.starts_at);
  return reminders
    .filter((r) => r.enabled)
    .map((r) => {
      const sendAt = computeReminderSendAt(startsAt, r.offset_days, r.send_time, tournament.timezone || undefined);
      return {
        reminder: r,
        sendAt,
        key: `reminder:t${tournament.id}:r${r.id}:${sendAt.toISOString()}`,
        // un rappel dont l'heure est déjà passée lors de la programmation n'est pas envoyé
        status: sendAt.getTime() <= now.getTime() ? 'expired' : 'pending',
      };
    });
}

export async function ensureDefaultReminders(tournamentId, conn = null) {
  const run = conn ? (s, p) => conn.query(s, p).then(([r]) => r) : query;
  const existing = await run('SELECT COUNT(*) AS n FROM tournament_reminders WHERE tournament_id = ?', [tournamentId]);
  if (existing[0].n > 0) return;
  const defaults = await getSetting('default_reminders');
  for (const d of defaults || []) {
    await run(
      'INSERT INTO tournament_reminders (tournament_id, label, offset_days, send_time, target, title, body, enabled) VALUES (?,?,?,?,?,?,?,?)',
      [tournamentId, d.label, d.offset_days, d.send_time || '10:00', d.target || 'tournament_registrants', d.title, d.body, d.enabled === false ? 0 : 1],
    );
  }
}

/**
 * Synchronise les tâches de notification d'un tournoi avec sa configuration actuelle.
 * - crée les tâches manquantes (idempotent via idempotency_key) ;
 * - met à jour le contenu des tâches encore en attente ;
 * - annule les tâches en attente devenues obsolètes (date modifiée, rappel désactivé,
 *   tournoi annulé/terminé/repassé en brouillon).
 */
export async function syncReminderJobs(tournamentId, actorId = null) {
  const [tournament] = await query('SELECT id, slug, title, status, starts_at, timezone FROM tournaments WHERE id = ?', [tournamentId]);
  if (!tournament) return { created: 0, cancelled: 0 };
  const reminders = await query('SELECT * FROM tournament_reminders WHERE tournament_id = ? ORDER BY offset_days DESC', [tournamentId]);
  const plan = buildReminderPlan(tournament, reminders);
  const keys = plan.map((p) => p.key);

  let created = 0;
  for (const p of plan) {
    const url = `/tournois/${tournament.slug}`;
    const title = `${p.reminder.title}`.slice(0, 120);
    const body = `${tournament.title} · ${p.reminder.body}`.slice(0, 500);
    const r = await query(
      `INSERT INTO notification_jobs
         (tournament_id, reminder_id, kind, category, target, title, body, url, send_at, status, idempotency_key, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         title  = IF(status = 'pending', VALUES(title), title),
         body   = IF(status = 'pending', VALUES(body), body),
         target = IF(status = 'pending', VALUES(target), target)`,
      [tournament.id, p.reminder.id, 'reminder', 'reminders', p.reminder.target, title, body, url, toSqlDate(p.sendAt), p.status, p.key, actorId],
    );
    if (r.affectedRows === 1) created++;
  }

  const reason = REMINDER_ACTIVE_STATUSES.includes(tournament.status)
    ? 'Rappel recalculé suite à une modification du tournoi'
    : `Tournoi au statut « ${tournament.status} » : rappel annulé`;
  const params = [reason, tournament.id];
  let sql = `UPDATE notification_jobs SET status = 'cancelled', cancelled_reason = ?
              WHERE tournament_id = ? AND kind = 'reminder' AND status = 'pending'`;
  if (keys.length) {
    sql += ` AND idempotency_key NOT IN (${keys.map(() => '?').join(',')})`;
    params.push(...keys);
  }
  const c = await query(sql, params);
  return { created, cancelled: c.affectedRows };
}
