// Import de tournois start.gg / Challonge (organisateurs) + validation des réclamations (admins).
import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../../db.js';
import { ah, badRequest, conflict, notFound } from '../../utils/errors.js';
import { audit } from '../../utils/misc.js';
import { assertTournamentAccess, requirePermission, requireRole } from '../../middleware/auth.js';
import * as startgg from '../../integrations/startgg.js';
import * as challonge from '../../integrations/challonge.js';
import { excludeRemote, excludeTournament, listExclusions, removeExclusion } from '../../services/exclusions.js';
import { listSceneTournaments, startSceneImport, startRecheckAll, currentJob } from '../../services/sceneImport.js';
import { approveClaim, challongeKeyFor, importTournament, previewFromUrl, startggTokenFor, syncAll, syncTournament } from '../../services/importer.js';

const router = Router();
const urlSchema = z.object({ url: z.string().trim().min(8, 'Colle le lien du tournoi.').max(400) });

router.post(
  '/preview',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    res.json(await previewFromUrl(urlSchema.parse(req.body).url, req.user));
  }),
);

router.post(
  '/import',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const { url, event_id } = urlSchema.extend({ event_id: z.string().max(80).optional().nullable() }).parse(req.body);
    const r = await importTournament(req.user, { url, eventId: event_id }, req);
    res.status(201).json(r);
  }),
);

// Tournois du compte connecté (start.gg OAuth / clé Challonge personnelle)
router.get(
  '/mine/:provider',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const provider = z.enum(['startgg', 'challonge']).parse(req.params.provider);
    let list;
    if (provider === 'startgg') {
      const token = await startggTokenFor(req.user.id);
      if (!token) throw badRequest("Connecte d'abord ton compte start.gg.");
      list = (await startgg.getCurrentUser(token, { withTournaments: true })).tournaments;
    } else {
      const key = await challongeKeyFor(req.user.id);
      if (!key) throw badRequest("Enregistre d'abord ta clé API Challonge.");
      list = await challonge.listMyTournaments(key);
    }
    const ids = list.flatMap((t) => t.events.map((e) => e.id));
    const imported = ids.length ? await query('SELECT id, external_id FROM tournaments WHERE source = ? AND external_id IN (?)', [provider, ids]) : [];
    const map = Object.fromEntries(imported.map((i) => [i.external_id, i.id]));
    res.json({
      tournaments: list
        .sort((a, b) => (b.startsAt?.getTime() || 0) - (a.startsAt?.getTime() || 0))
        .map((t) => ({ ...t, participants: undefined, events: t.events.map((e) => ({ ...e, imported_tournament_id: map[e.id] || null })) })),
    });
  }),
);

// Synchronisation manuelle d'un tournoi importé
router.post(
  '/tournaments/:id/sync',
  ah(async (req, res) => {
    await assertTournamentAccess(req.user, req.params.id);
    const r = await syncTournament(Number(req.params.id));
    await audit(req, 'tournament.synced', 'tournament', req.params.id, r);
    res.json(r);
  }),
);

router.patch(
  '/tournaments/:id/auto-sync',
  ah(async (req, res) => {
    await assertTournamentAccess(req.user, req.params.id);
    const { auto_sync } = z.object({ auto_sync: z.boolean() }).parse(req.body);
    await query('UPDATE tournaments SET auto_sync = ? WHERE id = ?', [auto_sync ? 1 : 0, req.params.id]);
    res.json({ ok: true });
  }),
);

// ---------- Scène ivoirienne : tous les tournois TEKKEN de Côte d'Ivoire sur start.gg (admins) ----------

const yearSchema = z.coerce.number().int().min(2020).max(2100);

router.get(
  '/scene',
  requireRole('admin'),
  ah(async (req, res) => {
    const year = yearSchema.parse(req.query.year ?? new Date().getUTCFullYear());
    res.json({ year, items: await listSceneTournaments(year), job: currentJob() });
  }),
);

router.post(
  '/scene/import',
  requireRole('admin'),
  ah(async (req, res) => {
    const { year, event_ids } = z.object({ year: yearSchema, event_ids: z.array(z.string().max(40)).min(1).max(60) }).parse(req.body);
    const job = await startSceneImport(req.user, year, event_ids, req);
    await audit(req, 'scene.import_started', 'tournament', null, { year, count: job.total });
    res.status(202).json({ job });
  }),
);

router.post(
  '/scene/recheck',
  requireRole('admin'),
  ah(async (req, res) => {
    const job = await startRecheckAll();
    await audit(req, 'scene.recheck_started', 'tournament', null, { count: job.total });
    res.status(202).json({ job });
  }),
);

router.get(
  '/scene/job',
  requireRole('admin'),
  ah(async (req, res) => {
    res.json({ job: currentJob() });
  }),
);

// ---------- Liste d'exclusion : tournois mal détectés (admins) ----------

router.get(
  '/exclusions',
  requireRole('admin'),
  ah(async (req, res) => {
    res.json({ exclusions: await listExclusions() });
  }),
);

// Exclure : soit un tournoi du site (il est retiré), soit un événement start.gg pas encore ajouté
router.post(
  '/exclusions',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = z
      .object({
        tournament_id: z.number().int().optional(),
        source: z.enum(['startgg', 'challonge']).optional(),
        external_id: z.string().trim().max(80).optional(),
        title: z.string().trim().max(200).optional().nullable(),
        url: z.string().trim().max(255).optional().nullable(),
        reason: z.string().trim().max(255).optional().nullable(),
      })
      .parse(req.body);
    let removed = null;
    if (d.tournament_id) removed = await excludeTournament(d.tournament_id, d.reason, req.user.id);
    else if (d.source && d.external_id) removed = await excludeRemote({ source: d.source, externalId: d.external_id, title: d.title, url: d.url, reason: d.reason }, req.user.id);
    else throw badRequest('Indique le tournoi à exclure.');
    await audit(req, 'tournament.excluded', 'tournament', removed?.id ?? null, {
      title: removed?.title || d.title,
      source: removed?.source || d.source,
      external_id: removed?.external_id || d.external_id,
      reason: d.reason || null,
    });
    res.status(201).json({ ok: true, removed: Boolean(removed) });
  }),
);

router.delete(
  '/exclusions/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const e = await removeExclusion(req.params.id);
    await audit(req, 'tournament.exclusion_removed', 'tournament', null, { title: e.title, external_id: e.external_id });
    res.json({ ok: true });
  }),
);

// ---------- Réclamations de profils importés (admins) ----------

router.get(
  '/claims',
  requireRole('admin'),
  ah(async (req, res) => {
    const rows = await query(
      `SELECT c.*, p.gamertag AS claimant, u.email AS claimant_email, tp.gamertag AS target_gamertag,
              (SELECT COUNT(*) FROM tournament_results r WHERE r.user_id = c.target_user_id) AS target_results
         FROM identity_claims c
         JOIN profiles p ON p.user_id = c.user_id JOIN users u ON u.id = c.user_id
         LEFT JOIN profiles tp ON tp.user_id = c.target_user_id
        ORDER BY c.status = 'pending' DESC, c.id DESC LIMIT 200`,
    );
    res.json({ claims: rows });
  }),
);

router.post(
  '/claims/:id/:decision',
  requireRole('admin'),
  ah(async (req, res) => {
    const decision = z.enum(['approve', 'reject']).parse(req.params.decision);
    const c = await one('SELECT * FROM identity_claims WHERE id = ?', [req.params.id]);
    if (!c) throw notFound('Demande introuvable.');
    if (c.status !== 'pending') throw conflict('Cette demande a déjà été traitée.');
    if (decision === 'approve') {
      await approveClaim(c, req, 'admin');
      // Met tout de suite à jour les inscriptions du joueur sur les tournois importés en cours
      syncAll().catch((e) => console.error('[synchro après liaison]', e.message));
    } else {
      await query("UPDATE identity_claims SET status = 'rejected', method = 'admin', reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?", [
        req.user.id,
        c.id,
      ]);
      await audit(req, 'player.claim_rejected', 'identity_claim', c.id);
    }
    res.json({ ok: true });
  }),
);

export default router;
