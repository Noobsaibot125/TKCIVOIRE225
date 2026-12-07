import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, one, json } from '../db.js';
import { ah, badRequest, notFound } from '../utils/errors.js';
import { sha256 } from '../utils/misc.js';
import { requireAuth } from '../middleware/auth.js';
import { gamertagSchema, gamertagTaken, releaseImportedGamertag, meResponse, avatarUpload, removeUpload } from './auth.js';
import { registerPlayer, unregisterPlayer, findPublicTournament, registrationFields } from '../services/tournaments.js';
import { getStandings } from '../services/ranking.js';
import * as startgg from '../integrations/startgg.js';
import { utcToLocalParts } from '../utils/time.js';
import { jobVisuals } from '../services/notifThumb.js';
import { normalizePhone } from '../utils/phone.js';
import { discoverForUser } from '../services/discovery.js';
import { syncTournament, recheckImportedResults } from '../services/importer.js';
import { optimizeUpload } from '../utils/images.js';

const router = Router();
router.use(requireAuth);

const opt = (max) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

// ---------- Profil -------------------------------------------------------

const profileSchema = z.object({
  gamertag: gamertagSchema,
  display_name: opt(80),
  main_character: opt(60),
  city: opt(80),
  commune: opt(80),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .nullable()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = normalizePhone(v);
      if (!n) ctx.addIssue({ code: 'custom', message: 'Numéro invalide : 10 chiffres (ex. 07 07 07 07 07) ou format international +XXX…' });
      return n;
    }),
  discord: opt(60),
  notification_prefs: z
    .object({ reminders: z.boolean(), announcements: z.boolean(), changes: z.boolean() })
    .partial()
    .optional(),
});

router.put(
  '/profile',
  ah(async (req, res) => {
    const data = profileSchema.parse(req.body);
    if (await gamertagTaken(data.gamertag, req.user.id)) {
      throw badRequest('Ce gamertag est déjà utilisé.', { gamertag: 'Ce gamertag est déjà utilisé.' });
    }
    const current = await one('SELECT notification_prefs FROM profiles WHERE user_id = ?', [req.user.id]);
    const prefs = { reminders: true, announcements: true, changes: true, ...(json(current?.notification_prefs, {}) || {}), ...(data.notification_prefs || {}) };
    // Les annonces de la communauté (nouveaux tournois, annonces) ne peuvent pas être désactivées
    prefs.announcements = true;
    await releaseImportedGamertag(data.gamertag);
    await query(
      'UPDATE profiles SET gamertag = ?, display_name = ?, main_character = ?, city = ?, commune = ?, phone = ?, discord = ?, notification_prefs = ? WHERE user_id = ?',
      [data.gamertag, data.display_name, data.main_character, data.city, data.commune, data.phone, data.discord, JSON.stringify(prefs), req.user.id],
    );
    res.json({ user: await meResponse(req.user.id) });
  }),
);

// Photo de profil (5 Mo max, JPG / PNG / WebP)
router.post(
  '/avatar',
  (req, res, next) =>
    avatarUpload.single('avatar')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return next(badRequest('La photo dépasse 5 Mo.', { avatar: 'Photo trop lourde (5 Mo max)' }));
      next(err);
    }),
  optimizeUpload('avatar'),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('Aucune photo reçue.');
    const prev = await one('SELECT avatar_url FROM profiles WHERE user_id = ?', [req.user.id]);
    await query('UPDATE profiles SET avatar_url = ? WHERE user_id = ?', [`/uploads/avatars/${req.file.filename}`, req.user.id]);
    removeUpload(prev?.avatar_url);
    res.json({ user: await meResponse(req.user.id) });
  }),
);

router.delete(
  '/avatar',
  ah(async (req, res) => {
    const prev = await one('SELECT avatar_url FROM profiles WHERE user_id = ?', [req.user.id]);
    await query('UPDATE profiles SET avatar_url = NULL WHERE user_id = ?', [req.user.id]);
    removeUpload(prev?.avatar_url);
    res.json({ user: await meResponse(req.user.id) });
  }),
);

// ---------- Participations start.gg de l'année (profil lié) ---------------

const participationsCache = new Map(); // userId → { at, events }
const CACHE_MS = 10 * 60 * 1000;

// Réparation automatique : tournoi du site où le joueur a joué sur start.gg mais où sa place
// manque (profil importé supprimé, import incomplet…). Le classement du tournoi est réimporté
// depuis start.gg : sa place et ses points reviennent sur son compte. Une tentative par tournoi
// toutes les 6 h au plus.
const repairTried = new Map(); // id du tournoi → date de la dernière tentative
const REPAIR_EVERY_MS = 6 * 3600 * 1000;

async function repairMissingResults(userId, events) {
  const played = events.filter((e) => e.placement && e.completed);
  if (!played.length) return 0;
  const missing = await query(
    `SELECT t.id FROM tournaments t
      WHERE t.source = 'startgg' AND t.external_id IN (?) AND t.results_imported_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM tournament_results r WHERE r.tournament_id = t.id AND r.user_id = ?)`,
    [played.map((e) => e.id), userId],
  );
  const todo = missing.filter((m) => Date.now() - (repairTried.get(m.id) || 0) > REPAIR_EVERY_MS);
  if (!todo.length) return 0;
  todo.forEach((m) => repairTried.set(m.id, Date.now()));
  (async () => {
    for (const m of todo) {
      try {
        await recheckImportedResults(m.id);
      } catch (e) {
        console.error('[résultats]', `réparation du tournoi ${m.id} :`, e.message);
      }
    }
    participationsCache.delete(userId);
  })();
  return todo.length;
}

router.get(
  '/participations',
  ah(async (req, res) => {
    const acc = await one(
      "SELECT slug, display_name FROM external_accounts WHERE user_id = ? AND provider = 'startgg' AND external_player_id IS NOT NULL AND slug IS NOT NULL",
      [req.user.id],
    );
    if (!acc) return res.json({ linked: false });
    const refresh = req.query.refresh === '1';
    let cached = participationsCache.get(req.user.id);
    if (!cached || refresh || Date.now() - cached.at > CACHE_MS || cached.slug !== acc.slug) {
      cached = { at: Date.now(), slug: acc.slug, events: await startgg.getUserEvents(acc.slug) };
      participationsCache.set(req.user.id, cached);
    }
    const yearOf = (d) => Number(utcToLocalParts(d).date.slice(0, 4));
    const events = cached.events.filter((e) => e.startsAt);
    const years = [...new Set(events.map((e) => yearOf(e.startsAt)))].sort((a, b) => b - a);
    const current = new Date().getUTCFullYear();
    const year = Number(req.query.year) || (years.includes(current) ? current : years[0] || current);
    const list = events.filter((e) => yearOf(e.startsAt) === year).sort((a, b) => b.startsAt - a.startsAt);

    // Tournois aussi publiés sur le site + points gagnés
    const ids = list.map((e) => e.id);
    const local = ids.length
      ? await query(
          `SELECT t.id, t.slug, t.external_id,
                  (SELECT COALESCE(SUM(rp.points), 0) FROM ranking_points rp WHERE rp.tournament_id = t.id AND rp.user_id = ?) AS points
             FROM tournaments t WHERE t.source = 'startgg' AND t.external_id IN (?)`,
          [req.user.id, ids],
        )
      : [];
    const byExt = Object.fromEntries(local.map((l) => [l.external_id, l]));
    const items = list.map((e) => ({
      ...e,
      site: byExt[e.id] ? { slug: byExt[e.id].slug, points: Number(byExt[e.id].points) } : null,
    }));
    // Places manquantes sur le site (toutes années) : récupérées en arrière-plan
    const repairing = await repairMissingResults(req.user.id, cached.events).catch(() => 0);
    const played = items.filter((e) => e.placement);
    const best = played.reduce((m, e) => (m == null || e.placement < m ? e.placement : m), null);
    res.json({
      linked: true,
      gamertag: acc.display_name,
      profile_url: `https://www.start.gg/${acc.slug}`,
      years,
      year,
      summary: {
        events: items.length,
        best_placement: best,
        podiums: played.filter((e) => e.placement <= 3).length,
        top8: played.filter((e) => e.placement <= 8).length,
        tekken: items.filter((e) => e.isTekken).length,
      },
      events: items,
      repairing,
      updated_at: new Date(cached.at).toISOString(),
    });
  }),
);

// ---------- Tournois de l'organisateur (publiés automatiquement) --------------

async function organizedList(userId) {
  return query(
    `SELECT t.id, t.slug, t.title, t.status, t.starts_at, t.ends_at, t.poster_url, t.venue, t.source, t.external_url,
            t.external_entrants, t.auto_imported, t.results_published_at
       FROM tournaments t
      WHERE t.created_by = ? OR t.id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?)
      ORDER BY t.starts_at DESC LIMIT 200`,
    [userId, userId],
  );
}

router.get(
  '/organized',
  ah(async (req, res) => {
    if (!['organizer', 'admin'].includes(req.user.role)) return res.json({ organizer: false });
    const accounts = await query(
      `SELECT provider, slug, display_name, discovered_at, discovery_error,
              (provider = 'startgg' AND (external_user_id IS NOT NULL OR slug IS NOT NULL)) OR (provider = 'challonge' AND api_key IS NOT NULL) AS active
         FROM external_accounts WHERE user_id = ?`,
      [req.user.id],
    );
    res.json({
      organizer: true,
      accounts: accounts.filter((a) => a.active).map(({ active, ...a }) => a),
      tournaments: await organizedList(req.user.id),
    });
  }),
);

router.post(
  '/organized/discover',
  rateLimit({ windowMs: 60 * 1000, limit: 3, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Patiente une minute avant de relancer la recherche.' } }),
  ah(async (req, res) => {
    if (!['organizer', 'admin'].includes(req.user.role)) throw badRequest('Réservé aux organisateurs.');
    const { imported } = await discoverForUser(req.user.id);
    res.json({ imported: imported.filter((i) => !i.error), errors: imported.filter((i) => i.error) });
  }),
);

// ---------- Statistiques affichées en tête du profil ----------------------

router.get(
  '/stats',
  ah(async (req, res) => {
    const uid = req.user.id;
    const upcoming = await one(
      `SELECT COUNT(*) AS n FROM registrations r JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.user_id = ? AND r.status IN ('confirmed','waitlisted','pending') AND t.status IN ('open','closed')`,
      [uid],
    );
    const res1 = await one(
      `SELECT COUNT(*) AS played, SUM(r.position <= 3) AS podiums, SUM(r.position = 1) AS wins, MIN(r.position) AS best
         FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id AND t.results_published_at IS NOT NULL
        WHERE r.user_id = ?`,
      [uid],
    );
    // Saison annuelle en cours : points et rang
    const year = new Date().getUTCFullYear();
    const season = await one("SELECT id, name FROM ranking_seasons WHERE type = 'season' AND name = ? AND status <> 'draft'", [`Saison ${year}`]);
    let rank = null;
    let points = 0;
    let ranked = 0;
    if (season) {
      const standings = await getStandings(season.id, 1000);
      ranked = standings.length;
      const me = standings.find((s) => s.user_id === uid);
      if (me) {
        rank = me.rank;
        points = me.points;
      }
    }
    const sgg = await one(
      "SELECT slug, display_name FROM external_accounts WHERE user_id = ? AND provider = 'startgg' AND (external_player_id IS NOT NULL OR external_user_id IS NOT NULL)",
      [uid],
    );
    // Organisateur : statistiques de ses tournois
    let organizer = null;
    if (req.user.role === 'organizer') {
      const mine = 'FROM tournaments t WHERE (t.created_by = ? OR t.id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?))';
      const o = await one(
        `SELECT SUM(t.status <> 'draft') AS total,
                SUM(t.status IN ('open','closed') AND DATE(COALESCE(t.ends_at, t.starts_at)) + INTERVAL 1 DAY > UTC_TIMESTAMP()) AS upcoming,
                SUM(t.status = 'completed') AS completed,
                SUM(t.status = 'draft') AS drafts,
                SUM(t.visibility = 'private' AND t.status <> 'draft') AS private_count
           ${mine}`,
        [uid, uid],
      );
      const players = await one(
        `SELECT COALESCE(SUM(CASE WHEN t.source <> 'manual' AND t.external_entrants IS NOT NULL THEN t.external_entrants
                                  ELSE (SELECT COUNT(*) FROM registrations r WHERE r.tournament_id = t.id AND r.status = 'confirmed') END), 0) AS n
           ${mine} AND t.status <> 'draft' AND t.status <> 'cancelled'`,
        [uid, uid],
      );
      const next = await one(
        `SELECT t.title, t.slug, t.starts_at ${mine} AND t.status IN ('open','closed') AND t.starts_at > UTC_TIMESTAMP() ORDER BY t.starts_at LIMIT 1`,
        [uid, uid],
      );
      organizer = {
        total: Number(o.total || 0),
        upcoming: Number(o.upcoming || 0),
        completed: Number(o.completed || 0),
        drafts: Number(o.drafts || 0),
        private_count: Number(o.private_count || 0),
        players: Number(players.n || 0),
        next,
      };
    }
    // Administrateur : vue d'ensemble de la plateforme (il ne joue ni n'organise en propre)
    let admin = null;
    if (req.user.role === 'admin') {
      const u = await one(
        `SELECT SUM(role = 'player') AS players, SUM(role = 'player' AND created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS players_new,
                SUM(role = 'organizer') AS organizers
           FROM users WHERE status = 'active' AND is_demo = 0`,
      );
      const t = await one(
        `SELECT SUM(status IN ('open','closed') AND COALESCE(ends_at, starts_at) > UTC_TIMESTAMP() - INTERVAL 12 HOUR) AS upcoming,
                SUM(status = 'open') AS open_count,
                SUM(status = 'draft') AS drafts,
                SUM(sync_error IS NOT NULL AND status IN ('open','closed')) AS sync_errors
           FROM tournaments`,
      );
      const claims = await one("SELECT COUNT(*) AS n FROM identity_claims WHERE status = 'pending' AND provider <> 'startgg'");
      const push = await one("SELECT COUNT(*) AS n FROM push_subscriptions WHERE status = 'active'");
      const jobs = await one("SELECT COUNT(*) AS n FROM notification_jobs WHERE status = 'pending'");
      const actions = await query(
        `SELECT a.id, a.action, a.entity_type, a.entity_id, a.created_at, p.gamertag AS actor
           FROM audit_logs a LEFT JOIN profiles p ON p.user_id = a.actor_id ORDER BY a.id DESC LIMIT 5`,
      );
      admin = {
        players: Number(u.players || 0),
        players_new: Number(u.players_new || 0),
        organizers: Number(u.organizers || 0),
        upcoming: Number(t.upcoming || 0),
        open: Number(t.open_count || 0),
        drafts: Number(t.drafts || 0),
        sync_errors: Number(t.sync_errors || 0),
        claims_pending: Number(claims.n || 0),
        push_active: Number(push.n || 0),
        jobs_pending: Number(jobs.n || 0),
        actions,
      };
    }
    // Gamer pas encore relié à start.gg : un profil importé porte-t-il son pseudo ? (palmarès à récupérer)
    let importedMatch = null;
    if (!sgg && req.user.role === 'player') {
      const gt = req.user.gamertag;
      const m = await one(
        `SELECT p.user_id, p.gamertag, (SELECT COUNT(*) FROM tournament_results r WHERE r.user_id = p.user_id) AS tournaments
           FROM profiles p JOIN users u ON u.id = p.user_id AND u.status = 'unclaimed'
          WHERE p.gamertag = ? OR p.gamertag LIKE ? OR p.user_id IN (SELECT ei.user_id FROM external_identities ei WHERE ei.display_name = ?)
          ORDER BY tournaments DESC LIMIT 1`,
        [gt, `${gt} (start.gg%`, gt],
      );
      if (m && Number(m.tournaments) > 0) importedMatch = { gamertag: m.gamertag, tournaments: Number(m.tournaments) };
    }
    res.json({
      organizer,
      admin,
      imported_match: importedMatch,
      upcoming: Number(upcoming.n),
      played: Number(res1.played || 0),
      podiums: Number(res1.podiums || 0),
      wins: Number(res1.wins || 0),
      best_position: res1.best ? Number(res1.best) : null,
      season: season ? { id: season.id, name: season.name, points, rank, ranked } : null,
      startgg: sgg ? { slug: sgg.slug, gamertag: sgg.display_name, url: sgg.slug ? `https://www.start.gg/${sgg.slug}` : null } : null,
    });
  }),
);

// ---------- Inscriptions ---------------------------------------------------

router.get(
  '/registrations',
  ah(async (req, res) => {
    const rows = await query(
      `SELECT r.id, r.status, r.created_at, r.updated_at, r.cancelled_at,
              t.id AS tournament_id, t.slug, t.title, t.starts_at, t.venue, t.status AS tournament_status, t.is_demo, t.results_published_at,
              t.poster_url, t.source, t.external_url, t.game_version,
              a.status AS attendance_status,
              IF(t.results_published_at IS NOT NULL, res.position, NULL) AS position
         FROM registrations r
         JOIN tournaments t ON t.id = r.tournament_id
         LEFT JOIN attendance a ON a.tournament_id = t.id AND a.user_id = r.user_id
         LEFT JOIN tournament_results res ON res.tournament_id = t.id AND res.user_id = r.user_id
        WHERE r.user_id = ? AND t.status <> 'draft'
        ORDER BY t.starts_at DESC`,
      [req.user.id],
    );
    res.json({ registrations: rows.map((r) => ({ ...r, is_demo: Boolean(r.is_demo) })) });
  }),
);

const registerLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, message: { error: 'Trop de requêtes, patiente une minute.' } });

router.post(
  '/tournaments/:idOrSlug/registration',
  registerLimiter,
  ah(async (req, res) => {
    const t = await findPublicTournament(req.params.idOrSlug);
    if (!t) throw notFound('Tournoi introuvable.');
    const fields = await registrationFields(t);
    const body = z
      .object({
        gamertag: gamertagSchema,
        display_name: opt(80),
        discord: opt(60),
        phone: opt(30),
        note: opt(300),
        rules_accepted: z.boolean(),
      })
      .parse(req.body);

    // Validation des champs configurés par l'organisateur (required / optional / hidden)
    const errors = {};
    const formData = {};
    for (const [field, mode] of Object.entries(fields)) {
      if (mode === 'hidden') continue;
      const value = body[field] ?? null;
      if (mode === 'required' && !value) errors[field] = 'Ce champ est obligatoire.';
      formData[field] = value;
    }
    if (Object.keys(errors).length) throw badRequest('Certains champs sont invalides.', errors);

    // Le gamertag est celui du profil : s'il est modifié dans le formulaire, le profil est mis à jour
    if (body.gamertag !== req.user.gamertag) {
      if (await gamertagTaken(body.gamertag, req.user.id)) {
        throw badRequest('Ce gamertag est déjà utilisé.', { gamertag: 'Ce gamertag est déjà utilisé.' });
      }
      await releaseImportedGamertag(body.gamertag);
      await query('UPDATE profiles SET gamertag = ? WHERE user_id = ?', [body.gamertag, req.user.id]);
    }
    formData.gamertag = body.gamertag;
    const reg = await registerPlayer(req.user, t.id, formData, body.rules_accepted);
    res.status(201).json({ registration: reg });
  }),
);

router.delete(
  '/tournaments/:idOrSlug/registration',
  ah(async (req, res) => {
    const t = await findPublicTournament(req.params.idOrSlug);
    if (!t) throw notFound('Tournoi introuvable.');
    res.json({ registration: await unregisterPlayer(req.user, t.id) });
  }),
);

// Vérification immédiate de l'inscription start.gg (sans attendre la synchro des 15 min) :
// appelée par la fiche tournoi quand un gamer lié n'apparaît pas encore comme inscrit.
const checkLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, message: { error: 'Trop de requêtes, patiente une minute.' } });
const checking = new Map();

router.post(
  '/tournaments/:idOrSlug/startgg-check',
  checkLimiter,
  ah(async (req, res) => {
    const t = await findPublicTournament(req.params.idOrSlug);
    if (!t) throw notFound('Tournoi introuvable.');
    const linked = await one("SELECT 1 AS ok FROM external_accounts WHERE user_id = ? AND provider = 'startgg' AND external_player_id IS NOT NULL", [req.user.id]);
    const row = await one('SELECT source, status, last_synced_at, results_imported_at FROM tournaments WHERE id = ?', [t.id]);
    const eligible = linked && row.source === 'startgg' && ['open', 'closed'].includes(row.status) && !row.results_imported_at;
    const fresh = row.last_synced_at && Date.now() - new Date(row.last_synced_at).getTime() < 30 * 1000;
    let synced = false;
    if (eligible && !fresh) {
      // Une seule synchro à la fois par tournoi, partagée entre les gamers qui vérifient en même temps
      if (!checking.has(t.id)) {
        checking.set(
          t.id,
          syncTournament(t.id)
            .catch(() => null)
            .finally(() => checking.delete(t.id)),
        );
      }
      await checking.get(t.id);
      synced = true;
    }
    const reg = await one(
      "SELECT id, status, created_at, updated_at, JSON_UNQUOTE(JSON_EXTRACT(form_data, '$.gamertag')) AS form_gamertag FROM registrations WHERE tournament_id = ? AND user_id = ?",
      [t.id, req.user.id],
    );
    res.json({ synced, my_registration: reg && reg.status !== 'cancelled' ? reg : null });
  }),
);

// ---------- Boîte de notifications ------------------------------------------

router.get(
  '/notifications',
  ah(async (req, res) => {
    const rows = await query(
      'SELECT id, title, body, url, read_at, created_at FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      [req.user.id],
    );
    res.json({ notifications: rows });
  }),
);

// Notifications du jour pas encore lues : réaffichées en notifications flottantes par
// l'application à l'ouverture / au retour de la connexion (celles jamais affichées sur l'appareil).
router.get(
  '/notifications/missed',
  ah(async (req, res) => {
    const rows = await query(
      `SELECT n.id, n.job_id, n.title, n.body, n.url, n.created_at, j.tournament_id, j.idempotency_key
         FROM user_notifications n JOIN notification_jobs j ON j.id = n.job_id
        WHERE n.user_id = ? AND n.read_at IS NULL AND n.created_at >= UTC_DATE()
        ORDER BY n.created_at ASC, n.id ASC LIMIT 10`,
      [req.user.id],
    );
    const notifications = [];
    for (const r of rows) {
      const visuals = await jobVisuals({ tournament_id: r.tournament_id, idempotency_key: r.idempotency_key, url: r.url }).catch(() => ({}));
      notifications.push({ id: r.id, jobId: r.job_id, title: r.title, body: r.body, url: r.url || '/', created_at: r.created_at, tag: `job-${r.job_id}`, ...visuals });
    }
    res.json({ notifications });
  }),
);

router.post(
  '/notifications/read-all',
  ah(async (req, res) => {
    await query('UPDATE user_notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  }),
);

router.post(
  '/notifications/:id/read',
  ah(async (req, res) => {
    await query('UPDATE user_notifications SET read_at = COALESCE(read_at, UTC_TIMESTAMP()) WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

// ---------- Abonnements Web Push (plusieurs appareils par compte) ------------

const subSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(255), auth: z.string().min(4).max(255) }),
  device_label: z.string().max(120).optional(),
});

router.get(
  '/push-subscriptions',
  ah(async (req, res) => {
    const rows = await query(
      "SELECT id, endpoint_hash, device_label, user_agent, status, created_at, last_success_at FROM push_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC",
      [req.user.id],
    );
    res.json({ subscriptions: rows });
  }),
);

router.post(
  '/push-subscriptions',
  ah(async (req, res) => {
    const s = subSchema.parse(req.body);
    const hash = sha256(s.endpoint);
    await query(
      `INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth, user_agent, device_label, status, failure_count)
       VALUES (?,?,?,?,?,?,?,'active',0)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth),
         user_agent = VALUES(user_agent), device_label = VALUES(device_label), status = 'active', failure_count = 0`,
      [req.user.id, s.endpoint, hash, s.keys.p256dh, s.keys.auth, (req.get('user-agent') || '').slice(0, 255), s.device_label || null],
    );
    res.status(201).json({ ok: true, endpoint_hash: hash });
  }),
);

// Révocation : par endpoint (appareil courant) ou par identifiant (autre appareil)
router.post(
  '/push-subscriptions/revoke',
  ah(async (req, res) => {
    const { endpoint, id } = z.object({ endpoint: z.string().optional(), id: z.number().int().optional() }).parse(req.body);
    if (!endpoint && !id) throw badRequest('Abonnement non précisé.');
    const r = endpoint
      ? await query("UPDATE push_subscriptions SET status = 'revoked' WHERE endpoint_hash = ? AND user_id = ?", [sha256(endpoint), req.user.id])
      : await query("UPDATE push_subscriptions SET status = 'revoked' WHERE id = ? AND user_id = ?", [id, req.user.id]);
    res.json({ ok: true, revoked: r.affectedRows });
  }),
);

export default router;
