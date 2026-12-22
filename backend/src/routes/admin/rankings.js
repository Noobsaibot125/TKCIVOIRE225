import { Router } from 'express';
import { z } from 'zod';
import { query, one, json } from '../../db.js';
import { ah, badRequest, notFound } from '../../utils/errors.js';
import { audit } from '../../utils/misc.js';
import { requireRole } from '../../middleware/auth.js';
import { normalizeRuleConfig, getStandings, applyTournamentPoints } from '../../services/ranking.js';
import { countryStats, nationalRankingSql, playersToReview, rankingCountryOptions, syncPlayerCountries } from '../../services/countries.js';
import { getSetting, setSetting } from '../../services/settings.js';
import { CATEGORIES, getIvoireStandings } from '../../services/ivoire.js';
import { homologate, listForHomologation } from '../../services/homologation.js';

const router = Router();

// ---------- Classement réservé aux joueurs de Côte d'Ivoire ----------

router.get(
  '/countries',
  requireRole('admin'),
  ah(async (req, res) => {
    const [stats, players, opts] = await Promise.all([countryStats(), playersToReview(), rankingCountryOptions()]);
    res.json({ stats, players, include_unknown_country: opts.includeUnknown });
  }),
);

// Relit le pays de tous les joueurs classés sur leur profil start.gg
router.post(
  '/countries/refresh',
  requireRole('admin'),
  ah(async (req, res) => {
    const result = await syncPlayerCountries({ staleDays: 0, limit: 3000 });
    await audit(req, 'ranking.countries_refreshed', 'ranking_season', null, result);
    res.json(result);
  }),
);

router.put(
  '/countries/options',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = z.object({ include_unknown_country: z.boolean() }).parse(req.body);
    const current = await getSetting('rankings');
    await setSetting('rankings', { ...current, include_unknown_country: d.include_unknown_country }, req.user.id);
    await audit(req, 'settings.updated', 'settings', null, { keys: ['rankings'], include_unknown_country: d.include_unknown_country });
    res.json({ ok: true });
  }),
);

router.patch(
  '/countries/:userId',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = z.object({ national_ranking: z.enum(['auto', 'include', 'exclude']) }).parse(req.body);
    const p = await one('SELECT user_id, gamertag, country, national_ranking FROM profiles WHERE user_id = ?', [req.params.userId]);
    if (!p) throw notFound('Joueur introuvable.');
    await query('UPDATE profiles SET national_ranking = ? WHERE user_id = ?', [d.national_ranking, p.user_id]);
    await audit(req, 'ranking.national_eligibility', 'user', p.user_id, { gamertag: p.gamertag, country: p.country, before: p.national_ranking, after: d.national_ranking });
    res.json({ ok: true });
  }),
);

// ---------- Homologation des tournois (Ranking Ivoire) ----------

router.get(
  '/homologation',
  requireRole('admin'),
  ah(async (req, res) => {
    res.json({ tournaments: await listForHomologation(), categories: CATEGORIES });
  }),
);

router.patch(
  '/homologation/:tournamentId',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = z.object({ homologation: z.enum(['pending', 'mineur', 'standard', 'majeur', 'refused']) }).parse(req.body);
    const t = await one('SELECT id, title, homologation, is_demo FROM tournaments WHERE id = ?', [req.params.tournamentId]);
    if (!t || t.is_demo) throw notFound('Tournoi introuvable.');
    const points = await homologate(t.id, d.homologation, req.user.id);
    await audit(req, 'tournament.homologated', 'tournament', t.id, { title: t.title, before: t.homologation, after: d.homologation });
    res.json({ ok: true, points });
  }),
);

router.get(
  '/',
  ah(async (req, res) => {
    const national = nationalRankingSql('pr', { memberSql: "u.status = 'active'", ...(await rankingCountryOptions()) });
    const seasons = await query(
      `SELECT s.*,
              (SELECT COUNT(*) FROM tournament_rankings tr WHERE tr.season_id = s.id) AS tournaments,
              (SELECT COUNT(DISTINCT rp.user_id) FROM ranking_points rp
                 JOIN profiles pr ON pr.user_id = rp.user_id
                 JOIN users u ON u.id = rp.user_id AND u.status IN ('active','unclaimed')
                WHERE rp.season_id = s.id AND ${national}) AS players
         FROM ranking_seasons s ORDER BY FIELD(s.status,'active','draft','closed'), s.id DESC`,
    );
    const rules = await query('SELECT * FROM ranking_rules WHERE is_active = 1');
    res.json({
      rankings: seasons.map((s) => {
        const r = rules.find((x) => x.season_id === s.id);
        return { ...s, is_demo: Boolean(s.is_demo), tournaments: Number(s.tournaments), players: Number(s.players), rule: r ? { ...r, config: normalizeRuleConfig(json(r.config, {})) } : null };
      }),
    });
  }),
);

const seasonSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['general', 'season', 'circuit', 'ivoire']),
  description: z.string().trim().max(2000).optional().nullable(),
  starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  ends_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  status: z.enum(['draft', 'active', 'closed']),
});

router.post(
  '/',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = seasonSchema.parse(req.body);
    const r = await query('INSERT INTO ranking_seasons (name, type, description, starts_on, ends_on, status) VALUES (?,?,?,?,?,?)', [
      d.name, d.type, d.description || null, d.starts_on || null, d.ends_on || null, d.status,
    ]);
    await audit(req, 'ranking.created', 'ranking_season', r.insertId, d);
    res.status(201).json({ id: r.insertId });
  }),
);

router.put(
  '/:id',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = seasonSchema.parse(req.body);
    const before = await one('SELECT * FROM ranking_seasons WHERE id = ?', [req.params.id]);
    if (!before) throw notFound('Classement introuvable.');
    await query('UPDATE ranking_seasons SET name=?, type=?, description=?, starts_on=?, ends_on=?, status=? WHERE id = ?', [
      d.name, d.type, d.description || null, d.starts_on || null, d.ends_on || null, d.status, before.id,
    ]);
    await audit(req, 'ranking.updated', 'ranking_season', before.id, { before, after: d });
    res.json({ ok: true });
  }),
);

const tiersSchema = z.array(z.object({ from: z.number().int().min(1), to: z.number().int().min(1), points: z.number().int().min(-10000).max(100000) })).max(100);
const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  config: z.object({
    points_by_position: tiersSchema,
    // Ranking Ivoire : un barème par catégorie de tournoi
    categories: z.object({ mineur: tiersSchema, standard: tiersSchema, majeur: tiersSchema }).optional(),
    default_points: z.number().int().min(-10000).max(100000),
    participation_points: z.number().int().min(-10000).max(100000),
    require_verified_attendance: z.boolean(),
    min_present_players: z.number().int().min(0).max(10000),
  }),
  recompute: z.boolean().optional(),
});

// Nouveau barème : l'ancien est désactivé (historique conservé)
router.put(
  '/:id/rule',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = ruleSchema.parse(req.body);
    for (const t of [...d.config.points_by_position, ...Object.values(d.config.categories || {}).flat()]) if (t.to < t.from) throw badRequest('Chaque tranche doit avoir « à » ≥ « de ».');
    const season = await one('SELECT * FROM ranking_seasons WHERE id = ?', [req.params.id]);
    if (!season) throw notFound('Classement introuvable.');
    if (season.type === 'ivoire' && !d.config.categories) throw badRequest('Le Ranking Ivoire demande un barème par catégorie.');
    const prev = await one('SELECT * FROM ranking_rules WHERE season_id = ? AND is_active = 1', [season.id]);
    await query('UPDATE ranking_rules SET is_active = 0 WHERE season_id = ?', [season.id]);
    const r = await query('INSERT INTO ranking_rules (season_id, name, config, is_active, created_by) VALUES (?,?,?,1,?)', [
      season.id, d.name, JSON.stringify(normalizeRuleConfig(d.config)), req.user.id,
    ]);
    let recomputed = [];
    if (d.recompute) {
      const ts = await query(
        'SELECT t.id FROM tournament_rankings tr JOIN tournaments t ON t.id = tr.tournament_id WHERE tr.season_id = ? AND t.results_published_at IS NOT NULL',
        [season.id],
      );
      for (const t of ts) recomputed.push({ tournament_id: t.id, summary: await applyTournamentPoints(t.id, req.user.id) });
    }
    await audit(req, 'ranking.rule_changed', 'ranking_season', season.id, { previous: prev ? json(prev.config) : null, next: d.config, recomputed: recomputed.length });
    res.json({ ok: true, rule_id: r.insertId, recomputed: recomputed.length });
  }),
);

router.get(
  '/:id/standings',
  ah(async (req, res) => {
    const season = await one('SELECT type FROM ranking_seasons WHERE id = ?', [req.params.id]);
    res.json({ standings: season?.type === 'ivoire' ? await getIvoireStandings(req.params.id) : await getStandings(req.params.id, 500) });
  }),
);

router.get(
  '/:id/entries',
  ah(async (req, res) => {
    const rows = await query(
      `SELECT rp.*, p.gamertag, t.title AS tournament_title, cp.gamertag AS created_by_gamertag
         FROM ranking_points rp JOIN profiles p ON p.user_id = rp.user_id
         LEFT JOIN tournaments t ON t.id = rp.tournament_id
         LEFT JOIN profiles cp ON cp.user_id = rp.created_by
        WHERE rp.season_id = ? ORDER BY rp.created_at DESC, rp.id DESC LIMIT 500`,
      [req.params.id],
    );
    res.json({ entries: rows.map((r) => ({ ...r, detail: json(r.detail, {}) })) });
  }),
);

// Ajustement manuel (correction), toujours motivé et journalisé
router.post(
  '/:id/adjustments',
  requireRole('admin'),
  ah(async (req, res) => {
    const d = z
      .object({ user_id: z.number().int(), points: z.number().int().min(-100000).max(100000).refine((v) => v !== 0, 'Valeur non nulle requise.'), reason: z.string().trim().min(3, 'Motif obligatoire.').max(255), tournament_id: z.number().int().optional().nullable() })
      .parse(req.body);
    const season = await one('SELECT id FROM ranking_seasons WHERE id = ?', [req.params.id]);
    if (!season) throw notFound('Classement introuvable.');
    if (!(await one('SELECT id FROM users WHERE id = ?', [d.user_id]))) throw notFound('Joueur introuvable.');
    const r = await query(
      "INSERT INTO ranking_points (season_id, tournament_id, user_id, source, points, detail, created_by) VALUES (?,?,?,'manual_adjustment',?,?,?)",
      [season.id, d.tournament_id || null, d.user_id, d.points, JSON.stringify({ rule: 'Ajustement manuel', reason: d.reason }), req.user.id],
    );
    await audit(req, 'ranking.adjustment', 'ranking_season', season.id, d);
    res.status(201).json({ id: r.insertId });
  }),
);

router.delete(
  '/:id/adjustments/:entryId',
  requireRole('admin'),
  ah(async (req, res) => {
    const e = await one("SELECT * FROM ranking_points WHERE id = ? AND season_id = ? AND source = 'manual_adjustment'", [req.params.entryId, req.params.id]);
    if (!e) throw notFound('Ajustement introuvable.');
    await query('DELETE FROM ranking_points WHERE id = ?', [e.id]);
    await audit(req, 'ranking.adjustment_removed', 'ranking_season', req.params.id, { entry: { ...e, detail: json(e.detail) } });
    res.json({ ok: true });
  }),
);

export default router;
