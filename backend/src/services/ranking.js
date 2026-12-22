import { query, one, json, tx } from '../db.js';
import { linkTournamentToAnnualSeason } from './seasons.js';
import { nationalRankingSql, rankingCountryOptions } from './countries.js';
import { categoryConfig, linkTournamentToIvoire } from './ivoire.js';

export const DEFAULT_RULE_CONFIG = {
  points_by_position: [],
  default_points: 0,
  participation_points: 0,
  require_verified_attendance: true,
  min_present_players: 0,
};

const normalizeTiers = (list) =>
  (list || [])
    .map((r) => ({ from: Number(r.from), to: Number(r.to ?? r.from), points: Number(r.points) }))
    .filter((r) => r.from >= 1 && r.to >= r.from && Number.isFinite(r.points))
    .sort((a, b) => a.from - b.from);

export function normalizeRuleConfig(cfg) {
  const c = { ...DEFAULT_RULE_CONFIG, ...(cfg || {}) };
  c.points_by_position = normalizeTiers(c.points_by_position);
  // Ranking Ivoire : un barème par catégorie de tournoi
  if (c.categories) c.categories = Object.fromEntries(Object.entries(c.categories).map(([k, v]) => [k, normalizeTiers(v)]));
  c.default_points = Number(c.default_points) || 0;
  c.participation_points = Number(c.participation_points) || 0;
  c.require_verified_attendance = c.require_verified_attendance !== false;
  c.min_present_players = Math.max(0, Number(c.min_present_players) || 0);
  return c;
}

/**
 * Calcul pur des points d'un tournoi pour un barème donné.
 * @param cfg       barème (voir ranking_rules.config)
 * @param results   [{ user_id, position }]
 * @param presentIds ensemble des joueurs dont la présence est vérifiée
 * @returns { awards: [{user_id, points, detail}], skipped: [{user_id, reason}], reason? }
 */
export function computeTournamentPoints(cfg, results, presentIds) {
  const c = normalizeRuleConfig(cfg);
  const present = presentIds instanceof Set ? presentIds : new Set(presentIds);
  const presentCount = present.size;
  if (presentCount < c.min_present_players) {
    return { awards: [], skipped: [], reason: `Moins de ${c.min_present_players} joueurs présents (${presentCount}) : aucun point attribué.` };
  }
  const awards = [];
  const skipped = [];
  const withResult = new Set();
  for (const r of results) {
    withResult.add(r.user_id);
    if (c.require_verified_attendance && !present.has(r.user_id)) {
      skipped.push({ user_id: r.user_id, reason: 'Présence non vérifiée' });
      continue;
    }
    const tier = c.points_by_position.find((t) => r.position >= t.from && r.position <= t.to);
    const points = tier ? tier.points : c.default_points;
    awards.push({
      user_id: r.user_id,
      points,
      detail: {
        position: r.position,
        present_players: presentCount,
        rule: tier ? `Position ${tier.from === tier.to ? tier.from : `${tier.from}-${tier.to}`} : ${tier.points} pts` : `Points par défaut : ${c.default_points} pts`,
      },
    });
  }
  if (c.participation_points) {
    for (const uid of present) {
      if (withResult.has(uid)) continue;
      awards.push({
        user_id: uid,
        points: c.participation_points,
        detail: { position: null, present_players: presentCount, rule: `Participation (présence vérifiée) : ${c.participation_points} pts` },
      });
    }
  }
  return { awards, skipped };
}

export async function getActiveRule(seasonId) {
  const rule = await one('SELECT * FROM ranking_rules WHERE season_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1', [seasonId]);
  if (!rule) return null;
  return { ...rule, config: normalizeRuleConfig(json(rule.config, {})) };
}

/**
 * (Re)calcule les points d'un tournoi pour chaque classement lié (non clos).
 * Les anciennes lignes calculées de ce tournoi sont remplacées ; les ajustements manuels sont conservés.
 * @param type limite le calcul à un type de classement (ex. 'ivoire')
 */
export async function applyTournamentPoints(tournamentId, actorId, { type = null } = {}) {
  // Tout tournoi alimente automatiquement le classement annuel de son année…
  if (!type || type === 'season') await linkTournamentToAnnualSeason(tournamentId);
  // … et le Ranking Ivoire seulement s'il est homologué
  await linkTournamentToIvoire(tournamentId);
  const t = await one('SELECT homologation FROM tournaments WHERE id = ?', [tournamentId]);
  const all = await query(
    `SELECT s.* FROM tournament_rankings tr JOIN ranking_seasons s ON s.id = tr.season_id
      WHERE tr.tournament_id = ? AND s.status <> 'closed'`,
    [tournamentId],
  );
  const seasons = type ? all.filter((s) => s.type === type) : all;
  const results = await query('SELECT user_id, position FROM tournament_results WHERE tournament_id = ? ORDER BY position', [tournamentId]);
  const presentRows = await query("SELECT user_id FROM attendance WHERE tournament_id = ? AND status = 'present'", [tournamentId]);
  const present = new Set(presentRows.map((r) => r.user_id));

  const summary = [];
  for (const season of seasons) {
    const rule = await getActiveRule(season.id);
    if (!rule) {
      summary.push({ season_id: season.id, season: season.name, error: 'Aucun barème actif : points non calculés.' });
      continue;
    }
    const ivoire = season.type === 'ivoire';
    const config = ivoire ? categoryConfig(rule.config, t.homologation) : rule.config;
    if (!config) continue;
    const { awards, skipped, reason } = computeTournamentPoints(config, results, present);
    await tx(async (conn) => {
      await conn.query("DELETE FROM ranking_points WHERE season_id = ? AND tournament_id = ? AND source = 'computed'", [season.id, tournamentId]);
      for (const a of awards) {
        await conn.query(
          'INSERT INTO ranking_points (season_id, tournament_id, user_id, rule_id, source, points, detail, created_by) VALUES (?,?,?,?,?,?,?,?)',
          [season.id, tournamentId, a.user_id, rule.id, 'computed', a.points, JSON.stringify({ ...a.detail, rule_name: rule.name, ...(ivoire ? { category: t.homologation } : {}) }), actorId],
        );
      }
    });
    summary.push({ season_id: season.id, season: season.name, rule: rule.name, awarded: awards.length, skipped: skipped.length, reason });
  }
  return summary;
}

export async function removeTournamentPoints(tournamentId) {
  await query(
    `DELETE rp FROM ranking_points rp JOIN ranking_seasons s ON s.id = rp.season_id
      WHERE rp.tournament_id = ? AND rp.source = 'computed' AND s.status <> 'closed'`,
    [tournamentId],
  );
}

/**
 * Classement d'une saison/circuit : rang « 1, 2, 2, 4 » en cas d'égalité.
 * Réservé aux joueurs de Côte d'Ivoire (pays start.gg ou décision de l'administrateur) :
 * les joueurs étrangers gardent leurs résultats de tournoi mais ne sont pas classés.
 * Les membres du site ayant relié leur compte start.gg exposent le lien de leur profil.
 */
export async function getStandings(seasonId, limit = 5000) {
  const national = nationalRankingSql('pr', { memberSql: 'pp.is_unclaimed = 0', ...(await rankingCountryOptions()) });
  const rows = await query(
    `SELECT pp.user_id, pp.gamertag, pp.display_name, pp.avatar_url, pp.main_character, pp.is_unclaimed,
            CASE WHEN pp.is_unclaimed = 0 AND ea.slug IS NOT NULL THEN CONCAT('https://www.start.gg/', ea.slug) END AS startgg_url,
            SUM(rp.points) AS points,
            COUNT(DISTINCT rp.tournament_id) AS tournaments
       FROM ranking_points rp
       JOIN public_players pp ON pp.user_id = rp.user_id
       JOIN profiles pr ON pr.user_id = rp.user_id
       LEFT JOIN external_accounts ea ON ea.user_id = rp.user_id AND ea.provider = 'startgg'
      WHERE rp.season_id = ? AND ${national}
      GROUP BY pp.user_id, pp.gamertag, pp.display_name, pp.avatar_url, pp.main_character, pp.is_unclaimed, ea.slug
      HAVING points <> 0
      ORDER BY points DESC, pp.gamertag ASC
      LIMIT ?`,
    [seasonId, limit],
  );
  let rank = 0;
  let prev = null;
  return rows.map((r, i) => {
    const pts = Number(r.points);
    if (pts !== prev) rank = i + 1;
    prev = pts;
    return { ...r, is_unclaimed: Boolean(r.is_unclaimed), points: pts, tournaments: Number(r.tournaments), rank };
  });
}
