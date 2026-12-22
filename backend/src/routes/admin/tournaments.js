import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import { optimizeUpload } from '../../utils/images.js';
import { z } from 'zod';
import { config } from '../../config.js';
import { query, one, json } from '../../db.js';
import { ah, badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { audit, slugify, randomToken, toCsv } from '../../utils/misc.js';
import { localToUtc, utcToLocalInput, toSqlDate } from '../../utils/time.js';
import { assertTournamentAccess, can, isAdmin, requirePermission, requireRole } from '../../middleware/auth.js';
import {
  STATUS_TRANSITIONS,
  STATUS_LABELS,
  serializeTournament,
  registrationCounts,
  setRegistrationStatus,
  registrationFields,
} from '../../services/tournaments.js';
import { ensureDefaultReminders, syncReminderJobs } from '../../services/reminders.js';
import { createJob, resolveRecipients, runJob } from '../../services/notifier.js';
import { announceNewTournament, announcementText } from '../../services/announce.js';
import { withPersonalResults } from '../../services/resultsNotify.js';
import { applyTournamentPoints, removeTournamentPoints } from '../../services/ranking.js';
import { linkTournamentToIvoire } from '../../services/ivoire.js';

const router = Router();

// ---------- Validation ------------------------------------------------------

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Date/heure invalide.');
const optText = (max) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const fieldMode = z.enum(['required', 'optional', 'hidden']);

const tournamentSchema = z
  .object({
    title: z.string().trim().min(3, 'Le nom doit contenir au moins 3 caractères.').max(160),
    subtitle: optText(200),
    description: optText(10000),
    rules_text: optText(20000),
    game_version: optText(60),
    poster_url: optText(255),
    starts_at: localDateTime,
    ends_at: localDateTime.optional().nullable().or(z.literal('')),
    venue: optText(160),
    address: optText(255),
    practical_info: optText(5000),
    organizer_name: optText(160),
    format: optText(255),
    entry_fee: optText(120),
    payment_instructions: optText(2000),
    rewards: optText(2000),
    contact: optText(255),
    external_link: z.string().trim().url('Lien invalide.').max(255).optional().nullable().or(z.literal('')),
    stream_url: z.string().trim().url('Lien du stream invalide.').max(255).optional().nullable().or(z.literal('')),
    replay_url: z.string().trim().url('Lien de la rediffusion invalide.').max(255).optional().nullable().or(z.literal('')),
    registration_url: z.string().trim().url("Lien d'inscription invalide (il doit commencer par https://).").max(255).optional().nullable().or(z.literal('')),
    registration_deadline: localDateTime.optional().nullable().or(z.literal('')),
    capacity: z.coerce.number().int().min(1).max(10000).optional().nullable().or(z.literal('')),
    waitlist_enabled: z.boolean().optional(),
    allow_unregister: z.boolean().optional(),
    is_featured: z.boolean().optional(),
    visibility: z.enum(['public', 'private']).optional(),
    registration_fields: z
      .object({ display_name: fieldMode, discord: fieldMode, phone: fieldMode, note: fieldMode })
      .partial()
      .optional()
      .nullable(),
    ranking_ids: z.array(z.number().int()).optional(),
    // Notification de modification importante (date, lieu)
    notify_change: z.boolean().optional(),
    change_message: optText(400),
  })
  .superRefine((d, ctx) => {
    if (d.ends_at && d.ends_at < d.starts_at) ctx.addIssue({ path: ['ends_at'], code: 'custom', message: 'La fin doit être après le début.' });
    if (d.registration_deadline && d.registration_deadline > d.starts_at)
      ctx.addIssue({ path: ['registration_deadline'], code: 'custom', message: 'La date limite doit précéder le début du tournoi.' });
  });

function toDbFields(d) {
  return {
    title: d.title,
    subtitle: d.subtitle,
    description: d.description,
    rules_text: d.rules_text,
    game_version: d.game_version,
    poster_url: d.poster_url,
    starts_at: toSqlDate(localToUtc(d.starts_at)),
    ends_at: d.ends_at ? toSqlDate(localToUtc(d.ends_at)) : null,
    venue: d.venue,
    address: d.address,
    practical_info: d.practical_info,
    organizer_name: d.organizer_name,
    format: d.format,
    entry_fee: d.entry_fee,
    payment_instructions: d.payment_instructions,
    rewards: d.rewards,
    contact: d.contact,
    external_link: d.external_link || null,
    stream_url: d.stream_url || null,
    replay_url: d.replay_url || null,
    registration_url: d.registration_url || null,
    registration_deadline: d.registration_deadline ? toSqlDate(localToUtc(d.registration_deadline)) : null,
    capacity: d.capacity === '' || d.capacity == null ? null : d.capacity,
    waitlist_enabled: d.waitlist_enabled ? 1 : 0,
    allow_unregister: d.allow_unregister === false ? 0 : 1,
    is_featured: d.is_featured ? 1 : 0,
    visibility: d.visibility === 'private' ? 'private' : 'public',
    registration_fields: d.registration_fields ? JSON.stringify(d.registration_fields) : null,
  };
}

async function uniqueSlug(title, exceptId = 0) {
  const base = slugify(title);
  let slug = base;
  for (let i = 2; await one('SELECT id FROM tournaments WHERE slug = ? AND id <> ?', [slug, exceptId]); i++) slug = `${base}-${i}`;
  return slug;
}

async function setRankings(tournamentId, ids) {
  await query('DELETE FROM tournament_rankings WHERE tournament_id = ?', [tournamentId]);
  for (const sid of ids) await query('INSERT IGNORE INTO tournament_rankings (tournament_id, season_id) VALUES (?,?)', [tournamentId, sid]);
  // Le Ranking Ivoire ne se coche pas : il dépend uniquement de l'homologation
  await linkTournamentToIvoire(tournamentId);
}

async function adminTournament(t) {
  const counts = await registrationCounts([t.id]);
  const out = serializeTournament(t, counts[t.id]);
  out.local = {
    starts_at: utcToLocalInput(t.starts_at),
    ends_at: utcToLocalInput(t.ends_at),
    registration_deadline: utcToLocalInput(t.registration_deadline),
  };
  out.registration_fields = await registrationFields(t);
  out.ranking_ids = (await query('SELECT season_id FROM tournament_rankings WHERE tournament_id = ?', [t.id])).map((r) => r.season_id);
  out.staff = await query(
    `SELECT u.id, u.email, u.role, p.gamertag FROM tournament_staff s JOIN users u ON u.id = s.user_id JOIN profiles p ON p.user_id = u.id
      WHERE s.tournament_id = ?`,
    [t.id],
  );
  const att = await one(
    "SELECT SUM(status='present') AS present, SUM(status='absent') AS absent, SUM(status='to_verify') AS to_verify FROM attendance WHERE tournament_id = ?",
    [t.id],
  );
  out.attendance_counts = { present: Number(att.present || 0), absent: Number(att.absent || 0), to_verify: Number(att.to_verify || 0) };
  out.allowed_transitions = STATUS_TRANSITIONS[t.status] || [];
  return out;
}

// ---------- Liste / création / édition --------------------------------------

router.get(
  '/',
  ah(async (req, res) => {
    const { status, q } = z.object({ status: z.string().optional(), q: z.string().max(80).optional() }).parse(req.query);
    const where = [];
    const params = [];
    if (!isAdmin(req.user)) {
      where.push('t.id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?)');
      params.push(req.user.id);
    }
    if (status && status !== 'all') {
      where.push('t.status = ?');
      params.push(status);
    }
    if (q) {
      where.push('t.title LIKE ?');
      params.push(`%${q}%`);
    }
    const rows = await query(
      `SELECT t.*,
              (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'present') AS present_count
         FROM tournaments t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY (t.status IN ('completed','cancelled')), t.starts_at ${status === 'completed' ? 'DESC' : 'ASC'} LIMIT 1000`,
      params,
    );
    const counts = await registrationCounts(rows.map((r) => r.id));
    res.json({
      tournaments: rows.map((t) => ({ ...serializeTournament(t, counts[t.id]), present_count: Number(t.present_count) })),
      status_labels: STATUS_LABELS,
    });
  }),
);

router.post(
  '/',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const d = tournamentSchema.parse(req.body);
    if (!d.poster_url) throw badRequest('Ajoute une image pour ton tournoi.', { poster_url: "L'image du tournoi est obligatoire." });
    const f = toDbFields(d);
    if (!f.organizer_name) {
      const me = await one('SELECT gamertag, organization_name FROM profiles WHERE user_id = ?', [req.user.id]);
      f.organizer_name = me?.organization_name || me?.gamertag || null;
    }
    // Mise en avant sur l'accueil : réservée à l'administrateur
    if (!isAdmin(req.user)) f.is_featured = 0;
    f.slug = await uniqueSlug(d.title);
    f.created_by = req.user.id;
    f.status = 'draft';
    const cols = Object.keys(f);
    const r = await query(`INSERT INTO tournaments (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, Object.values(f));
    const id = r.insertId;
    await query('INSERT IGNORE INTO tournament_staff (tournament_id, user_id, added_by) VALUES (?,?,?)', [id, req.user.id, req.user.id]);
    await ensureDefaultReminders(id);
    if (d.ranking_ids && isAdmin(req.user)) await setRankings(id, d.ranking_ids);
    await audit(req, 'tournament.created', 'tournament', id, { title: d.title });
    const t = await one('SELECT * FROM tournaments WHERE id = ?', [id]);
    res.status(201).json({ tournament: await adminTournament(t) });
  }),
);

router.get(
  '/:id',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    res.json({ tournament: await adminTournament(t) });
  }),
);

router.put(
  '/:id',
  ah(async (req, res) => {
    const before = await assertTournamentAccess(req.user, req.params.id);
    if (!can(req.user, 'create_tournaments')) throw forbidden("Tu n'as pas l'autorisation de modifier les tournois.");
    const d = tournamentSchema.parse(req.body);
    // Un tournoi créé sur le site garde obligatoirement une image (les imports start.gg/Challonge peuvent ne pas en avoir)
    if (!d.poster_url && (before.poster_url || (before.source || 'manual') === 'manual'))
      throw badRequest('Ajoute une image pour ton tournoi.', { poster_url: "L'image du tournoi est obligatoire." });
    const f = toDbFields(d);
    if (before.title !== d.title && before.status === 'draft') f.slug = await uniqueSlug(d.title, before.id);
    if (!isAdmin(req.user)) f.is_featured = before.is_featured ? 1 : 0;
    await query(`UPDATE tournaments SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), before.id]);
    if (d.ranking_ids && isAdmin(req.user)) await setRankings(before.id, d.ranking_ids);

    const after = await one('SELECT * FROM tournaments WHERE id = ?', [before.id]);
    const changed = [];
    if (new Date(before.starts_at).getTime() !== new Date(after.starts_at).getTime()) changed.push('date');
    if ((before.venue || '') !== (after.venue || '') || (before.address || '') !== (after.address || '')) changed.push('lieu');
    const sync = await syncReminderJobs(after.id, req.user.id);
    await audit(req, 'tournament.updated', 'tournament', after.id, { changed, reminders: sync });

    // Modification importante : notification immédiate aux inscrits si demandé
    let notified = false;
    if (d.notify_change && ['open', 'closed'].includes(after.status)) {
      const msg = d.change_message || `Le tournoi a été modifié (${changed.join(', ') || 'informations'}). Consulte la fiche à jour.`;
      await createJob({
        tournamentId: after.id,
        kind: 'change',
        category: 'changes',
        target: 'tournament_registrants',
        title: `Modification : ${after.title}`,
        body: msg,
        url: `/tournois/${after.slug}`,
        createdBy: req.user.id,
      });
      notified = true;
    }
    res.json({ tournament: await adminTournament(after), changed, reminders: sync, notified });
  }),
);

// Changement de statut avec contrôle des transitions et de leurs effets
router.post(
  '/:id/status',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (!can(req.user, 'create_tournaments')) throw forbidden("Tu n'as pas l'autorisation de changer le statut des tournois.");
    const { status, reason, notify } = z
      .object({
        status: z.enum(['draft', 'open', 'closed', 'completed', 'cancelled']),
        reason: optText(255),
        notify: z.boolean().optional(),
      })
      .parse(req.body);
    if (!(STATUS_TRANSITIONS[t.status] || []).includes(status)) {
      throw conflict(`Transition impossible : « ${STATUS_LABELS[t.status]} » → « ${STATUS_LABELS[status]} ».`);
    }
    if (t.status === 'completed' && t.results_published_at) {
      throw conflict("Dépublie d'abord les résultats avant de rouvrir ce tournoi.");
    }
    await query('UPDATE tournaments SET status = ?, cancelled_reason = ? WHERE id = ?', [status, status === 'cancelled' ? reason : null, t.id]);
    if (status === 'open') await ensureDefaultReminders(t.id);
    const sync = await syncReminderJobs(t.id, req.user.id);
    await audit(req, 'tournament.status_changed', 'tournament', t.id, { from: t.status, to: status, reason });

    let notified = false;
    if (status === 'cancelled' && notify !== false && ['open', 'closed'].includes(t.status)) {
      await createJob({
        tournamentId: t.id,
        kind: 'change',
        category: 'changes',
        target: 'tournament_registrants',
        title: `Annulation : ${t.title}`,
        body: reason ? `Le tournoi est annulé. Motif : ${reason}` : "Le tournoi est annulé. Consulte l'application pour plus d'informations.",
        url: `/tournois/${t.slug}`,
        createdBy: req.user.id,
      });
      notified = true;
    }
    // Publication (inscriptions ouvertes) : « Nouveau tournoi » envoyé tout de suite aux gamers
    let announced = false;
    if (status === 'open') {
      announced = await announceNewTournament(t.id).catch((e) => {
        console.error('[annonces]', e.message);
        return false;
      });
    }
    const after = await one('SELECT * FROM tournaments WHERE id = ?', [t.id]);
    res.json({ tournament: await adminTournament(after), reminders: sync, notified, announced });
  }),
);

router.delete(
  '/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const t = await one('SELECT * FROM tournaments WHERE id = ?', [req.params.id]);
    if (!t) throw notFound('Tournoi introuvable.');
    if (t.status !== 'draft') throw conflict('Seul un tournoi en brouillon peut être supprimé. Annule-le plutôt.');
    await query('DELETE FROM tournaments WHERE id = ?', [t.id]);
    await audit(req, 'tournament.deleted', 'tournament', t.id, { title: t.title });
    res.json({ ok: true });
  }),
);

// ---------- Affiche -----------------------------------------------------------

fs.mkdirSync(config.uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${randomToken(8)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: config.uploadMaxMb * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype) && ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : badRequest('Format accepté : JPG, PNG ou WebP.'), ok);
  },
});

router.post(
  '/upload/poster',
  requirePermission('create_tournaments'),
  upload.single('file'),
  optimizeUpload('poster'),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('Aucun fichier reçu.');
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  }),
);

// ---------- Staff (périmètre des organisateurs) ----------------------------------

router.post(
  '/:id/staff',
  requireRole('admin'),
  ah(async (req, res) => {
    const { user_id } = z.object({ user_id: z.number().int() }).parse(req.body);
    const u = await one("SELECT id, role FROM users WHERE id = ? AND role IN ('organizer','admin')", [user_id]);
    if (!u) throw badRequest("Seul un organisateur ou administrateur peut être ajouté à l'équipe.");
    await query('INSERT IGNORE INTO tournament_staff (tournament_id, user_id, added_by) VALUES (?,?,?)', [req.params.id, user_id, req.user.id]);
    await audit(req, 'tournament.staff_added', 'tournament', req.params.id, { user_id });
    res.json({ ok: true });
  }),
);

router.delete(
  '/:id/staff/:userId',
  requireRole('admin'),
  ah(async (req, res) => {
    await query('DELETE FROM tournament_staff WHERE tournament_id = ? AND user_id = ?', [req.params.id, req.params.userId]);
    await audit(req, 'tournament.staff_removed', 'tournament', req.params.id, { user_id: Number(req.params.userId) });
    res.json({ ok: true });
  }),
);

// ---------- Rappels ---------------------------------------------------------------

const reminderSchema = z.object({
  id: z.number().int().optional(),
  label: z.string().trim().min(1).max(20),
  offset_days: z.coerce.number().int().min(0).max(60),
  send_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide (HH:MM).'),
  target: z.enum(['tournament_registrants', 'all_subscribers']),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(400),
  enabled: z.boolean(),
});

router.get(
  '/:id/reminders',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const reminders = await query('SELECT * FROM tournament_reminders WHERE tournament_id = ? ORDER BY offset_days DESC, id', [t.id]);
    const jobs = await query(
      'SELECT id, reminder_id, kind, title, target, send_at, status, stats, sent_at, cancelled_reason FROM notification_jobs WHERE tournament_id = ? ORDER BY send_at DESC',
      [t.id],
    );
    res.json({
      reminders: reminders.map((r) => ({ ...r, enabled: Boolean(r.enabled) })),
      jobs: jobs.map((j) => ({ ...j, stats: json(j.stats, null) })),
    });
  }),
);

router.put(
  '/:id/reminders',
  requirePermission('send_notifications'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const { reminders } = z.object({ reminders: z.array(reminderSchema).max(10) }).parse(req.body);
    const keep = reminders.filter((r) => r.id).map((r) => r.id);
    await query(
      `DELETE FROM tournament_reminders WHERE tournament_id = ? ${keep.length ? `AND id NOT IN (${keep.map(() => '?').join(',')})` : ''}`,
      [t.id, ...keep],
    );
    for (const r of reminders) {
      if (r.id) {
        await query(
          'UPDATE tournament_reminders SET label=?, offset_days=?, send_time=?, target=?, title=?, body=?, enabled=? WHERE id = ? AND tournament_id = ?',
          [r.label, r.offset_days, r.send_time, r.target, r.title, r.body, r.enabled ? 1 : 0, r.id, t.id],
        );
      } else {
        await query(
          'INSERT INTO tournament_reminders (tournament_id, label, offset_days, send_time, target, title, body, enabled) VALUES (?,?,?,?,?,?,?,?)',
          [t.id, r.label, r.offset_days, r.send_time, r.target, r.title, r.body, r.enabled ? 1 : 0],
        );
      }
    }
    const sync = await syncReminderJobs(t.id, req.user.id);
    await audit(req, 'tournament.reminders_updated', 'tournament', t.id, { count: reminders.length, sync });
    res.json({ ok: true, sync });
  }),
);

// ---------- Annonce manuelle (administrateur) : tous les gamers pas encore inscrits ----------

async function blastContext(id) {
  const t = await one('SELECT * FROM tournaments WHERE id = ?', [id]);
  if (!t) throw notFound('Tournoi introuvable.');
  if (!['open', 'closed'].includes(t.status)) throw conflict('Seul un tournoi publié (inscriptions ouvertes ou en cours) peut être annoncé.');
  if (t.visibility === 'private') throw conflict("Tournoi privé : il n'est pas annoncé à tous les gamers. Passe-le en public pour l'annoncer.");
  const now = new Date();
  const def =
    t.status === 'open'
      ? announcementText(t, now)
      : { title: `${t.title} : c'est parti !`, body: 'Le tournoi est en cours : suis le bracket et les résultats en direct sur le site.' };
  const ids = await resolveRecipients({ target: 'players_not_registered', tournament_id: t.id });
  const recipients = ids.length;
  // Parmi eux, ceux qui ont activé les notifications sur au moins un appareil (les autres la verront dans la cloche du site)
  const withPush = ids.length
    ? Number((await one(`SELECT COUNT(DISTINCT user_id) AS n FROM push_subscriptions WHERE status = 'active' AND user_id IN (${ids.map(() => '?').join(',')})`, ids)).n)
    : 0;
  const last = await one(
    "SELECT created_at FROM notification_jobs WHERE tournament_id = ? AND idempotency_key LIKE 'blast:%' ORDER BY id DESC LIMIT 1",
    [t.id],
  );
  return { t, def, recipients, with_push: withPush, last_sent_at: last?.created_at || null };
}

router.get(
  '/:id/announce',
  requireRole('admin'),
  ah(async (req, res) => {
    const { def, recipients, with_push, last_sent_at } = await blastContext(req.params.id);
    res.json({ title: def.title, body: def.body, recipients, with_push, last_sent_at });
  }),
);

router.post(
  '/:id/announce',
  requireRole('admin'),
  ah(async (req, res) => {
    const { t, def, recipients } = await blastContext(req.params.id);
    const d = z.object({ title: optText(120), body: optText(500) }).parse(req.body || {});
    if (!recipients) throw conflict('Aucun gamer à prévenir : tous les gamers du site sont déjà inscrits.');
    // Anti double-clic / spam : une annonce manuelle par tournoi toutes les 10 minutes
    const slot = Math.floor(Date.now() / 600000);
    let jobId;
    try {
      jobId = await createJob({
        tournamentId: t.id,
        kind: 'manual',
        category: 'announcements',
        target: 'players_not_registered',
        title: d.title || def.title,
        body: d.body || def.body,
        url: `/tournois/${t.slug}`,
        createdBy: req.user.id,
        key: `blast:${t.id}:${slot}`,
      });
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw conflict('Une annonce vient déjà d’être envoyée pour ce tournoi. Réessaie dans quelques minutes.');
      throw e;
    }
    const stats = await runJob(jobId);
    await audit(req, 'tournament.announced', 'tournament', t.id, { recipients, stats });
    res.json({ ok: true, recipients, stats });
  }),
);

// ---------- Inscriptions ----------------------------------------------------------------

async function registrationsOf(tournamentId) {
  return query(
    `SELECT r.id, r.user_id, r.status, r.form_data, r.created_at, r.updated_at, r.cancelled_at,
            u.email, p.gamertag, p.display_name, p.discord, p.phone,
            a.status AS attendance_status, a.validated_at, a.note AS attendance_note, vp.gamertag AS validated_by_gamertag,
            res.position
       FROM registrations r
       JOIN users u ON u.id = r.user_id
       JOIN profiles p ON p.user_id = r.user_id
       LEFT JOIN attendance a ON a.tournament_id = r.tournament_id AND a.user_id = r.user_id
       LEFT JOIN profiles vp ON vp.user_id = a.validated_by
       LEFT JOIN tournament_results res ON res.tournament_id = r.tournament_id AND res.user_id = r.user_id
      WHERE r.tournament_id = ?
      ORDER BY FIELD(r.status,'confirmed','pending','waitlisted','cancelled'), r.created_at`,
    [tournamentId],
  );
}

router.get(
  '/:id/registrations',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const rows = await registrationsOf(t.id);
    res.json({ registrations: rows.map((r) => ({ ...r, form_data: json(r.form_data, {}) })) });
  }),
);

router.get(
  '/:id/registrations.csv',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const rows = await registrationsOf(t.id);
    const labels = { confirmed: 'Confirmée', pending: 'En attente', waitlisted: "Liste d'attente", cancelled: 'Annulée' };
    const att = { present: 'Présent', absent: 'Absent', to_verify: 'À vérifier' };
    const csv = toCsv(
      rows.map((r) => ({ ...r, form_data: json(r.form_data, {}) })),
      [
        { label: 'Gamertag', key: 'gamertag' },
        { label: "Nom d'affichage", value: (r) => r.form_data.display_name || r.display_name },
        { label: 'E-mail', key: 'email' },
        { label: 'Discord', value: (r) => r.form_data.discord || '' },
        { label: 'Téléphone', value: (r) => r.form_data.phone || '' },
        { label: 'Note', value: (r) => r.form_data.note || '' },
        { label: 'Statut inscription', value: (r) => labels[r.status] },
        { label: "Date d'inscription (UTC)", key: 'created_at' },
        { label: 'Présence', value: (r) => att[r.attendance_status] || 'Non pointé' },
        { label: 'Position finale', key: 'position' },
      ],
    );
    await audit(req, 'registrations.exported', 'tournament', t.id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="inscrits-${t.slug}.csv"`);
    res.send(csv);
  }),
);

router.patch(
  '/:id/registrations/:regId',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const { status } = z.object({ status: z.enum(['pending', 'confirmed', 'waitlisted', 'cancelled']) }).parse(req.body);
    const reg = await one('SELECT id FROM registrations WHERE id = ? AND tournament_id = ?', [req.params.regId, t.id]);
    if (!reg) throw notFound('Inscription introuvable.');
    await setRegistrationStatus(req.user, reg.id, status);
    await audit(req, 'registration.status_changed', 'registration', reg.id, { tournament_id: t.id, status });
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/registrations/:regId/history',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const rows = await query(
      `SELECT h.*, p.gamertag AS actor_gamertag FROM registration_history h
         JOIN registrations r ON r.id = h.registration_id AND r.tournament_id = ?
         LEFT JOIN profiles p ON p.user_id = h.actor_id
        WHERE h.registration_id = ? ORDER BY h.created_at, h.id`,
      [t.id, req.params.regId],
    );
    res.json({ history: rows });
  }),
);

// ---------- Check-in / présence réelle ---------------------------------------------------

router.put(
  '/:id/attendance/:userId',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const { status, note } = z
      .object({ status: z.enum(['present', 'absent', 'to_verify', 'clear']), note: optText(255) })
      .parse(req.body);
    const reg = await one("SELECT id FROM registrations WHERE tournament_id = ? AND user_id = ? AND status <> 'cancelled'", [t.id, req.params.userId]);
    if (!reg) throw badRequest("Ce joueur n'a pas d'inscription active à ce tournoi.");
    if (t.results_published_at) throw conflict('Résultats déjà publiés : dépublie-les avant de modifier les présences.');
    if (status === 'clear') {
      await query('DELETE FROM attendance WHERE tournament_id = ? AND user_id = ?', [t.id, req.params.userId]);
    } else {
      await query(
        `INSERT INTO attendance (tournament_id, user_id, status, validated_by, validated_at, note) VALUES (?,?,?,?,UTC_TIMESTAMP(),?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), validated_by = VALUES(validated_by), validated_at = UTC_TIMESTAMP(), note = VALUES(note)`,
        [t.id, req.params.userId, status, req.user.id, note],
      );
    }
    await audit(req, 'attendance.set', 'tournament', t.id, { user_id: Number(req.params.userId), status });
    res.json({ ok: true });
  }),
);

// ---------- Résultats ---------------------------------------------------------------------

router.get(
  '/:id/results',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const results = await query(
      `SELECT r.user_id, r.position, r.note, p.gamertag, a.status AS attendance_status
         FROM tournament_results r JOIN profiles p ON p.user_id = r.user_id
         LEFT JOIN attendance a ON a.tournament_id = r.tournament_id AND a.user_id = r.user_id
        WHERE r.tournament_id = ? ORDER BY r.position, p.gamertag`,
      [t.id],
    );
    const points = await query(
      `SELECT rp.season_id, s.name AS season_name, rp.user_id, p.gamertag, rp.points, rp.detail
         FROM ranking_points rp JOIN ranking_seasons s ON s.id = rp.season_id JOIN profiles p ON p.user_id = rp.user_id
        WHERE rp.tournament_id = ? ORDER BY s.name, rp.points DESC`,
      [t.id],
    );
    res.json({ results, published_at: t.results_published_at, points: points.map((p) => ({ ...p, detail: json(p.detail, {}) })) });
  }),
);

router.put(
  '/:id/results',
  requirePermission('enter_results'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (!['closed', 'completed'].includes(t.status)) throw conflict('Clôture les inscriptions (ou termine le tournoi) avant de saisir les résultats.');
    const { results } = z
      .object({
        results: z
          .array(z.object({ user_id: z.number().int(), position: z.number().int().min(1).max(1000), note: optText(255) }))
          .max(1000),
      })
      .parse(req.body);
    const ids = results.map((r) => r.user_id);
    if (new Set(ids).size !== ids.length) throw badRequest('Un joueur apparaît plusieurs fois dans les résultats.');
    if (ids.length) {
      const regs = await query(
        `SELECT user_id FROM registrations WHERE tournament_id = ? AND status <> 'cancelled' AND user_id IN (${ids.map(() => '?').join(',')})`,
        [t.id, ...ids],
      );
      if (regs.length !== ids.length) throw badRequest("Chaque joueur classé doit avoir une inscription active à ce tournoi.");
    }
    const previous = await query('SELECT user_id, position FROM tournament_results WHERE tournament_id = ?', [t.id]);
    await query('DELETE FROM tournament_results WHERE tournament_id = ?', [t.id]);
    for (const r of results) {
      await query('INSERT INTO tournament_results (tournament_id, user_id, position, note, entered_by) VALUES (?,?,?,?,?)', [
        t.id, r.user_id, r.position, r.note, req.user.id,
      ]);
    }
    let points = null;
    // Correction après publication : recalcul + journalisation (F-37)
    if (t.results_published_at) points = await applyTournamentPoints(t.id, req.user.id);
    await audit(req, t.results_published_at ? 'results.corrected' : 'results.saved', 'tournament', t.id, { previous, results, points });
    res.json({ ok: true, points });
  }),
);

router.post(
  '/:id/results/publish',
  requirePermission('enter_results'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (t.status !== 'completed') throw conflict('Passe le tournoi au statut « Terminé » avant de publier les résultats.');
    const n = await one('SELECT COUNT(*) AS n FROM tournament_results WHERE tournament_id = ?', [t.id]);
    if (!n.n) throw badRequest('Aucun résultat saisi.');
    await query('UPDATE tournaments SET results_published_at = UTC_TIMESTAMP() WHERE id = ?', [t.id]);
    // Points + message personnel à chaque joueur classé (place, points, évolution au classement)
    const points = await withPersonalResults(t.id, () => applyTournamentPoints(t.id, req.user.id));
    await audit(req, 'results.published', 'tournament', t.id, { points });
    res.json({ ok: true, points });
  }),
);

router.post(
  '/:id/results/unpublish',
  requireRole('admin'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    await query('UPDATE tournaments SET results_published_at = NULL WHERE id = ?', [t.id]);
    await removeTournamentPoints(t.id);
    await audit(req, 'results.unpublished', 'tournament', t.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/results/recompute',
  requireRole('admin'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (!t.results_published_at) throw conflict('Les résultats ne sont pas publiés.');
    const points = await applyTournamentPoints(t.id, req.user.id);
    await audit(req, 'results.recomputed', 'tournament', t.id, { points });
    res.json({ ok: true, points });
  }),
);

export default router;
