// Espace organisateur : bracket d'un tournoi créé sur la plateforme.
import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../../db.js';
import { ah, badRequest, conflict } from '../../utils/errors.js';
import { audit } from '../../utils/misc.js';
import { assertTournamentAccess, requirePermission } from '../../middleware/auth.js';
import { applyTournamentPoints } from '../../services/ranking.js';
import { withPersonalResults } from '../../services/resultsNotify.js';
import {
  addParticipant,
  assertSetup,
  bracketState,
  candidates,
  clearMatch,
  createBracket,
  getBracket,
  removeParticipant,
  reorderParticipants,
  reportMatch,
  writeResults,
} from '../../services/brackets.js';

const router = Router();
const typeSchema = z.enum(['single', 'double', 'round_robin']);

async function payload(t) {
  const b = await getBracket(t.id);
  const regs = await candidates(t.id);
  if (!b) return { bracket: null, candidates: regs, source: t.source || 'manual', tournament_status: t.status };
  const state = await bracketState(b);
  const inBracket = new Set(state.participants.map((p) => p.id));
  delete state._stale;
  return { ...state, candidates: regs.filter((r) => !inBracket.has(r.user_id)), source: t.source || 'manual', tournament_status: t.status, results_published_at: t.results_published_at };
}

router.get(
  '/:id/bracket',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    res.json(await payload(t));
  }),
);

router.post(
  '/:id/bracket',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (['draft', 'cancelled', 'completed'].includes(t.status)) throw conflict('Publie le tournoi (inscriptions ouvertes) avant de créer son bracket.');
    const d = z.object({ type: typeSchema, grand_final_reset: z.boolean().optional(), only_present: z.boolean().optional() }).parse(req.body);
    await createBracket(t, { type: d.type, grandFinalReset: d.grand_final_reset !== false, onlyPresent: Boolean(d.only_present) }, req.user.id);
    await audit(req, 'bracket.created', 'tournament', t.id, { type: d.type });
    res.status(201).json(await payload(t));
  }),
);

router.put(
  '/:id/bracket/settings',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const b = await getBracket(t.id);
    assertSetup(b);
    const d = z.object({ type: typeSchema, grand_final_reset: z.boolean().optional() }).parse(req.body);
    await query('UPDATE brackets SET type = ?, grand_final_reset = ? WHERE id = ?', [d.type, d.grand_final_reset === false ? 0 : 1, b.id]);
    res.json(await payload(t));
  }),
);

router.put(
  '/:id/bracket/participants',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const { user_ids } = z.object({ user_ids: z.array(z.number().int()).max(256) }).parse(req.body);
    await reorderParticipants(await getBracket(t.id), user_ids);
    res.json(await payload(t));
  }),
);

router.post(
  '/:id/bracket/participants',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const d = z
      .object({ user_id: z.number().int().optional(), user_ids: z.array(z.number().int()).max(256).optional(), gamertag: z.string().trim().max(40).optional() })
      .parse(req.body);
    const b = await getBracket(t.id);
    // Plusieurs joueurs d'un coup (inscrits au tournoi ou membres du site)
    if (d.user_ids?.length) {
      const rows = await query(
        `SELECT p.user_id, p.gamertag FROM profiles p JOIN users u ON u.id = p.user_id AND u.status IN ('active','unclaimed')
          WHERE p.user_id IN (${d.user_ids.map(() => '?').join(',')})`,
        d.user_ids,
      );
      const inBracket = new Set((await query('SELECT user_id FROM bracket_participants WHERE bracket_id = ?', [b?.id || 0])).map((r) => r.user_id));
      let added = 0;
      for (const r of rows) {
        if (inBracket.has(r.user_id)) continue;
        await addParticipant(b, t, r.gamertag, req.user.id);
        added++;
      }
      await audit(req, 'bracket.participants_added', 'tournament', t.id, { added });
      return res.json({ ...(await payload(t)), added: { count: added } });
    }
    let gamertag = d.gamertag;
    if (d.user_id) gamertag = (await one('SELECT gamertag FROM profiles WHERE user_id = ?', [d.user_id]))?.gamertag;
    if (!gamertag) throw badRequest('Indique un pseudo.', { gamertag: 'Obligatoire' });
    const r = await addParticipant(b, t, gamertag, req.user.id);
    await audit(req, 'bracket.participant_added', 'tournament', t.id, r);
    res.json({ ...(await payload(t)), added: r });
  }),
);

// Recherche d'un membre du site (pseudo) à ajouter au bracket
router.get(
  '/:id/bracket/members',
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const { q } = z.object({ q: z.string().trim().min(1).max(40) }).parse(req.query);
    const b = await getBracket(t.id);
    const like = `${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = await query(
      `SELECT p.user_id, p.gamertag, p.avatar_url, p.city FROM profiles p JOIN users u ON u.id = p.user_id
        WHERE u.status = 'active' AND u.role = 'player' AND p.gamertag LIKE ?
          AND p.user_id NOT IN (SELECT user_id FROM bracket_participants WHERE bracket_id = ?)
        ORDER BY p.gamertag LIMIT 8`,
      [like, b?.id || 0],
    );
    res.json({ members: rows });
  }),
);

router.delete(
  '/:id/bracket/participants/:userId',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    await removeParticipant(await getBracket(t.id), Number(req.params.userId));
    res.json(await payload(t));
  }),
);

router.post(
  '/:id/bracket/start',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const b = await getBracket(t.id);
    assertSetup(b);
    const n = await one('SELECT COUNT(*) AS n FROM bracket_participants WHERE bracket_id = ?', [b.id]);
    if (n.n < 2) throw badRequest('Il faut au moins 2 participants pour lancer le bracket.');
    await query("UPDATE brackets SET status = 'underway', started_at = UTC_TIMESTAMP() WHERE id = ?", [b.id]);
    // Le tournoi commence : inscriptions closes
    if (t.status === 'open') await query("UPDATE tournaments SET status = 'closed' WHERE id = ?", [t.id]);
    await audit(req, 'bracket.started', 'tournament', t.id, { participants: n.n });
    res.json(await payload(await one('SELECT * FROM tournaments WHERE id = ?', [t.id])));
  }),
);

router.post(
  '/:id/bracket/reset',
  requirePermission('create_tournaments'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (t.results_published_at) throw conflict('Résultats déjà publiés : un administrateur doit les dépublier avant de réinitialiser le bracket.');
    const b = await getBracket(t.id);
    if (!b) throw badRequest('Aucun bracket.');
    const { remove } = z.object({ remove: z.boolean().optional() }).parse(req.body || {});
    if (remove) await query('DELETE FROM brackets WHERE id = ?', [b.id]);
    else {
      await query('DELETE FROM bracket_results WHERE bracket_id = ?', [b.id]);
      await query("UPDATE brackets SET status = 'setup', started_at = NULL, completed_at = NULL WHERE id = ?", [b.id]);
    }
    await query("DELETE FROM tournament_results WHERE tournament_id = ? AND note = 'Bracket'", [t.id]);
    await audit(req, remove ? 'bracket.deleted' : 'bracket.reset', 'tournament', t.id);
    res.json(await payload(t));
  }),
);

const scoreSchema = z.object({
  winner_id: z.number().int(),
  score1: z.number().int().min(0).max(99).nullable().optional(),
  score2: z.number().int().min(0).max(99).nullable().optional(),
});

router.put(
  '/:id/bracket/matches/:key',
  requirePermission('enter_results'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (t.results_published_at) throw conflict('Résultats déjà publiés : un administrateur doit les dépublier avant de modifier un score.');
    const b = await getBracket(t.id);
    if (!b) throw badRequest('Aucun bracket.');
    await reportMatch(b, req.params.key, scoreSchema.parse(req.body), req.user.id);
    res.json(await payload(t));
  }),
);

router.delete(
  '/:id/bracket/matches/:key',
  requirePermission('enter_results'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    if (t.results_published_at) throw conflict('Résultats déjà publiés.');
    const b = await getBracket(t.id);
    if (!b) throw badRequest('Aucun bracket.');
    await clearMatch(b, req.params.key);
    res.json(await payload(t));
  }),
);

// Bracket terminé : tournoi « Terminé » + publication des résultats (points du classement)
router.post(
  '/:id/bracket/publish',
  requirePermission('enter_results'),
  ah(async (req, res) => {
    const t = await assertTournamentAccess(req.user, req.params.id);
    const b = await getBracket(t.id);
    const state = b && (await bracketState(b));
    if (!state?.complete) throw conflict("Le bracket n'est pas terminé : il reste des matchs à jouer.");
    if (t.results_published_at) throw conflict('Résultats déjà publiés.');
    await writeResults(t.id, state.standings);
    await query("UPDATE tournaments SET status = 'completed', results_published_at = UTC_TIMESTAMP() WHERE id = ?", [t.id]);
    const points = await withPersonalResults(t.id, () => applyTournamentPoints(t.id, req.user.id));
    await audit(req, 'results.published', 'tournament', t.id, { via: 'bracket', points });
    res.json({ ...(await payload(await one('SELECT * FROM tournaments WHERE id = ?', [t.id]))), points });
  }),
);

export default router;
