import { query, one, json } from '../db.js';
import { config, pushEnabled } from '../config.js';
import { sendPush } from './push.js';
import { jobVisuals } from './notifThumb.js';
import { REMINDER_ACTIVE_STATUSES } from './reminders.js';
import { randomToken } from '../utils/misc.js';
import { toSqlDate } from '../utils/time.js';

export const TARGETS = {
  all_members: 'Tous les membres',
  all_subscribers: 'Tous les abonnés push',
  all_players: 'Tous les gamers',
  players_not_registered: 'Membres pas encore inscrits au tournoi',
  tournament_registrants: 'Inscrits au tournoi',
  tournament_present: 'Présents validés au tournoi',
  tournament_results: 'Joueurs classés (message personnel)',
  organizers: 'Organisateurs et administrateurs',
  admins: 'Administrateurs',
};

/** Crée une tâche de notification (immédiate ou programmée). */
export async function createJob({ tournamentId = null, kind = 'manual', category = 'announcements', target, title, body, url = null, personal = null, sendAt = new Date(), createdBy = null, key = null }) {
  const idem = key || `${kind}:${Date.now()}:${randomToken(6)}`;
  const r = await query(
    `INSERT INTO notification_jobs (tournament_id, kind, category, target, title, body, url, personal, send_at, status, idempotency_key, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?)`,
    [tournamentId, kind, category, target, title.slice(0, 120), body.slice(0, 500), url, personal ? JSON.stringify(personal) : null, toSqlDate(sendAt), idem, createdBy],
  );
  return r.insertId;
}

/** Résout la liste des destinataires (ids utilisateur) d'une tâche. */
export async function resolveRecipients(job) {
  let rows;
  switch (job.target) {
    case 'all_members':
      rows = await query("SELECT id FROM users WHERE status = 'active'");
      break;
    case 'all_players':
      rows = await query("SELECT id FROM users WHERE status = 'active' AND role = 'player'");
      break;
    case 'players_not_registered':
      // Tous les membres (gamers, organisateurs, admins : ils jouent aussi) pas encore inscrits,
      // sauf l'organisateur qui a créé ce tournoi (inutile de l'inviter à son propre tournoi)
      rows = await query(
        `SELECT u.id FROM users u WHERE u.status = 'active' AND u.role IN ('player','organizer','admin')
            AND u.id NOT IN (SELECT r.user_id FROM registrations r WHERE r.tournament_id = ? AND r.status IN ('confirmed','waitlisted','pending'))
            AND u.id NOT IN (SELECT t.created_by FROM tournaments t JOIN users c ON c.id = t.created_by AND c.role = 'organizer' WHERE t.id = ?)`,
        [job.tournament_id, job.tournament_id],
      );
      break;
    case 'all_subscribers':
      rows = await query(
        "SELECT DISTINCT u.id FROM users u JOIN push_subscriptions s ON s.user_id = u.id AND s.status = 'active' WHERE u.status = 'active'",
      );
      break;
    case 'tournament_registrants':
      rows = await query(
        "SELECT r.user_id AS id FROM registrations r JOIN users u ON u.id = r.user_id AND u.status = 'active' WHERE r.tournament_id = ? AND r.status IN ('confirmed','waitlisted','pending')",
        [job.tournament_id],
      );
      break;
    case 'tournament_present':
      rows = await query(
        "SELECT a.user_id AS id FROM attendance a JOIN users u ON u.id = a.user_id AND u.status = 'active' WHERE a.tournament_id = ? AND a.status = 'present'",
        [job.tournament_id],
      );
      break;
    case 'tournament_results': {
      // Message personnel : uniquement les joueurs prévus dans « personal » (comptes actifs)
      const ids = Object.keys(json(job.personal, {}) || {}).map(Number).filter(Boolean);
      rows = ids.length ? await query(`SELECT id FROM users WHERE status = 'active' AND id IN (${ids.map(() => '?').join(',')})`, ids) : [];
      break;
    }
    case 'organizers':
      rows = await query("SELECT id FROM users WHERE status = 'active' AND role IN ('organizer','admin')");
      break;
    case 'admins':
      rows = await query("SELECT id FROM users WHERE status = 'active' AND role = 'admin'");
      break;
    default:
      rows = [];
  }
  return [...new Set(rows.map((r) => r.id))];
}

/** Livre une tâche : boîte in-app pour chaque destinataire + Web Push sur chaque appareil actif. */
export async function deliverJob(job) {
  const stats = { recipients: 0, inbox: 0, push_sent: 0, push_failed: 0, push_expired: 0, push_skipped: 0, push_opted_out: 0 };
  const recipients = await resolveRecipients(job);
  stats.recipients = recipients.length;
  if (!recipients.length) return stats;

  // Texte propre à chaque destinataire (résultat personnel), sinon le texte commun de la tâche
  const personal = json(job.personal, {}) || {};
  const textFor = (userId) => ({ title: job.title, body: job.body, url: job.url, ...(personal[userId] || {}) });

  // 1) Boîte de notifications (anti-doublon : UNIQUE(job_id, user_id))
  for (const userId of recipients) {
    const m = textFor(userId);
    const r = await query('INSERT IGNORE INTO user_notifications (job_id, user_id, title, body, url) VALUES (?,?,?,?,?)', [
      job.id,
      userId,
      String(m.title).slice(0, 120),
      String(m.body).slice(0, 500),
      m.url,
    ]);
    stats.inbox += r.affectedRows;
  }

  // 2) Web Push
  const subs = await query(
    `SELECT s.*, p.notification_prefs FROM push_subscriptions s
       LEFT JOIN profiles p ON p.user_id = s.user_id
      WHERE s.status = 'active' AND s.user_id IN (${recipients.map(() => '?').join(',')})`,
    recipients,
  );
  // Miniature de l'affiche du tournoi concerné (logo du site par défaut, côté service worker)
  const visuals = await jobVisuals(job).catch(() => ({}));
  const payloadFor = (userId) => {
    const m = textFor(userId);
    return { title: m.title, body: m.body, url: m.url || '/', tag: `job-${job.id}`, jobId: job.id, ...visuals };
  };

  for (const sub of subs) {
    const prefs = json(sub.notification_prefs, {}) || {};
    // Annonces de la communauté : toujours envoyées (choix désactivé autrefois ignoré)
    if (job.category !== 'announcements' && prefs[job.category] === false) {
      stats.push_opted_out++;
      continue;
    }
    // Anti-doublon : une seule tentative par (tâche, appareil)
    const already = await one('SELECT id FROM notification_logs WHERE job_id = ? AND subscription_id = ?', [job.id, sub.id]);
    if (already) continue;

    if (!pushEnabled()) {
      stats.push_skipped++;
      await query('INSERT IGNORE INTO notification_logs (job_id, user_id, subscription_id, status, error) VALUES (?,?,?,?,?)', [
        job.id, sub.user_id, sub.id, 'skipped', 'Clés VAPID non configurées',
      ]);
      continue;
    }
    const res = await sendPush(sub, payloadFor(sub.user_id));
    let status;
    if (res.ok) {
      status = 'sent';
      stats.push_sent++;
      await query('UPDATE push_subscriptions SET last_success_at = UTC_TIMESTAMP(), failure_count = 0 WHERE id = ?', [sub.id]);
    } else if (res.gone) {
      status = 'expired';
      stats.push_expired++;
      await query("UPDATE push_subscriptions SET status = 'expired' WHERE id = ?", [sub.id]);
    } else {
      status = 'failed';
      stats.push_failed++;
      // Après 5 échecs consécutifs, l'abonnement est considéré comme expiré (pas de tentatives sans fin)
      await query(
        "UPDATE push_subscriptions SET failure_count = failure_count + 1, status = IF(failure_count + 1 >= 5, 'expired', status) WHERE id = ?",
        [sub.id],
      );
    }
    await query('INSERT IGNORE INTO notification_logs (job_id, user_id, subscription_id, status, status_code, error) VALUES (?,?,?,?,?,?)', [
      job.id, sub.user_id, sub.id, status, res.statusCode || null, res.error || null,
    ]);
  }
  return stats;
}

/** Traite une tâche précise (après l'avoir « réservée » de façon atomique). */
export async function runJob(jobId) {
  const claim = await query("UPDATE notification_jobs SET status = 'sending' WHERE id = ? AND status = 'pending'", [jobId]);
  if (claim.affectedRows !== 1) return null; // déjà traitée par un autre passage
  const job = await one('SELECT * FROM notification_jobs WHERE id = ?', [jobId]);
  try {
    const stats = await deliverJob(job);
    await query("UPDATE notification_jobs SET status = 'sent', sent_at = UTC_TIMESTAMP(), stats = ?, error = NULL WHERE id = ?", [
      JSON.stringify(stats),
      jobId,
    ]);
    return stats;
  } catch (err) {
    console.error(`[notifications] échec de la tâche ${jobId}`, err);
    await query("UPDATE notification_jobs SET status = 'failed', error = ? WHERE id = ?", [String(err.message).slice(0, 480), jobId]);
    return null;
  }
}

/** Passage du planificateur : expirations, annulations de sécurité, envois arrivés à échéance. */
export async function processDueJobs() {
  // Tâches restées bloquées en "sending" (crash) : on les remet en attente.
  // Les contraintes d'unicité empêchent tout doublon lors de la reprise.
  await query("UPDATE notification_jobs SET status = 'pending' WHERE status = 'sending' AND updated_at < UTC_TIMESTAMP() - INTERVAL 15 MINUTE");

  // Rappels d'un tournoi qui n'est plus actif : jamais envoyés
  await query(
    `UPDATE notification_jobs j JOIN tournaments t ON t.id = j.tournament_id
        SET j.status = 'cancelled', j.cancelled_reason = CONCAT('Tournoi au statut « ', t.status, ' »')
      WHERE j.kind = 'reminder' AND j.status = 'pending' AND t.status NOT IN (${REMINDER_ACTIVE_STATUSES.map(() => '?').join(',')})`,
    REMINDER_ACTIVE_STATUSES,
  );

  // Annonces d'un nouveau tournoi devenu inutile (annulé, terminé, déjà commencé)
  await query(
    `UPDATE notification_jobs j JOIN tournaments t ON t.id = j.tournament_id
        SET j.status = 'cancelled', j.cancelled_reason = 'Tournoi plus à venir'
      WHERE j.kind = 'new_tournament' AND j.status = 'pending' AND (t.status NOT IN ('open','closed') OR t.starts_at <= j.send_at)`,
  );

  // Rappels arrivés trop tard (serveur arrêté...) : expirés plutôt qu'envoyés hors contexte
  await query(
    "UPDATE notification_jobs SET status = 'expired' WHERE status = 'pending' AND send_at < UTC_TIMESTAMP() - INTERVAL ? HOUR",
    [config.scheduler.expiryHours],
  );

  const due = await query("SELECT id FROM notification_jobs WHERE status = 'pending' AND send_at <= UTC_TIMESTAMP() ORDER BY send_at LIMIT 50");
  const results = [];
  for (const { id } of due) results.push({ id, stats: await runJob(id) });
  return results;
}
