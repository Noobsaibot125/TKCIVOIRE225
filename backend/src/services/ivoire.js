// Ranking Ivoire : classement national officiel. Contrairement à la « Saison » (tous les tournois,
// même barème), seuls les tournois homologués par l'organisation comptent et les points dépendent
// de la catégorie du tournoi (Mineur / Standard / Majeur).
// Sources : Charte d'homologation Tekken CI 2026 et Barème officiel Tekken CI 2026.
import { query, one, json } from '../db.js';
import { utcToLocalParts } from '../utils/time.js';
import { nationalRankingSql, rankingCountryOptions } from './countries.js';
import { asEntry } from './ivoireOfficial.js';

export const FIRST_YEAR = 2026; // entrée en vigueur de la charte : 1er janvier 2026

/** Catégories de la charte ; min_players = effectif minimum demandé (indicatif : l'admin décide). */
export const CATEGORIES = {
  mineur: { label: 'Mineur', min_players: 8 },
  standard: { label: 'Standard', min_players: 16 },
  majeur: { label: 'Majeur', min_players: 32 },
};
export const isHomologated = (h) => Object.hasOwn(CATEGORIES, h || '');

const tiers = (p1, p2, p3, p4, p5, p7, p9) => [
  { from: 1, to: 1, points: p1 },
  { from: 2, to: 2, points: p2 },
  { from: 3, to: 3, points: p3 },
  { from: 4, to: 4, points: p4 },
  { from: 5, to: 6, points: p5 },
  { from: 7, to: 8, points: p7 },
  { from: 9, to: 16, points: p9 },
];

/** Barème officiel Tekken CI 2026 (modifiable dans Administration → Saisons & barèmes). */
export const OFFICIAL_CONFIG = {
  points_by_position: [],
  categories: {
    mineur: tiers(15, 10, 8, 7, 5, 3, 1),
    standard: tiers(25, 18, 14, 12, 9, 6, 2),
    majeur: tiers(45, 32, 26, 22, 16, 10, 4),
  },
  default_points: 0,
  participation_points: 0,
  require_verified_attendance: true,
  min_present_players: 0,
};

/** Barème à appliquer à un tournoi selon sa catégorie (null si le tournoi n'est pas homologué). */
export function categoryConfig(config, homologation) {
  if (!isHomologated(homologation)) return null;
  return { ...config, points_by_position: config.categories?.[homologation] || [] };
}

export async function ensureIvoireSeason(year) {
  const name = `Ranking Ivoire ${year}`;
  const existing = await one("SELECT * FROM ranking_seasons WHERE type = 'ivoire' AND starts_on = ? ORDER BY id LIMIT 1", [`${year}-01-01`]);
  if (existing) return existing;
  const prev = await one(
    "SELECT rr.name, rr.config FROM ranking_rules rr JOIN ranking_seasons s ON s.id = rr.season_id WHERE s.type = 'ivoire' AND s.starts_on = ? AND rr.is_active = 1 ORDER BY rr.id DESC LIMIT 1",
    [`${year - 1}-01-01`],
  );
  const r = await query(
    "INSERT INTO ranking_seasons (name, type, description, starts_on, ends_on, status) VALUES (?, 'ivoire', ?, ?, ?, 'active')",
    [name, `Classement national officiel ${year} : uniquement les tournois homologués, points selon la catégorie.`, `${year}-01-01`, `${year}-12-31`],
  );
  await query('INSERT INTO ranking_rules (season_id, name, config, is_active) VALUES (?,?,?,1)', [
    r.insertId,
    prev?.name || `Barème officiel Tekken CI ${year}`,
    JSON.stringify(prev ? json(prev.config, OFFICIAL_CONFIG) : OFFICIAL_CONFIG),
  ]);
  return one('SELECT * FROM ranking_seasons WHERE id = ?', [r.insertId]);
}

/**
 * Aligne le rattachement du tournoi au Ranking Ivoire de son année sur son homologation.
 * Refusé ou en attente : détaché et points retirés (sauf classement clos, figé).
 */
export async function linkTournamentToIvoire(tournamentId) {
  const t = await one('SELECT id, starts_at, homologation, is_demo FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t) return null;
  const year = Number(utcToLocalParts(t.starts_at).date.slice(0, 4));
  const season = isHomologated(t.homologation) && !t.is_demo && year >= FIRST_YEAR ? await ensureIvoireSeason(year) : null;
  const keep = season?.id || 0;
  await query(
    `DELETE rp FROM ranking_points rp JOIN ranking_seasons s ON s.id = rp.season_id
      WHERE rp.tournament_id = ? AND rp.source = 'computed' AND s.type = 'ivoire' AND s.status <> 'closed' AND s.id <> ?`,
    [t.id, keep],
  );
  await query(
    `DELETE tr FROM tournament_rankings tr JOIN ranking_seasons s ON s.id = tr.season_id
      WHERE tr.tournament_id = ? AND s.type = 'ivoire' AND s.status <> 'closed' AND s.id <> ?`,
    [t.id, keep],
  );
  if (season) await query('INSERT IGNORE INTO tournament_rankings (tournament_id, season_id) VALUES (?,?)', [t.id, season.id]);
  return season;
}

/**
 * Classement à partir des lignes de points (calcul pur).
 * Départage officiel : 1. meilleur résultat récent (points du dernier tournoi homologué joué)
 * 2. plus de participations. Toujours à égalité : même rang (le face-à-face n'est pas enregistré).
 * @param entries [{ user_id, points, tournament_id, starts_at }] (tournament_id null = ajustement manuel)
 */
export function rankEntries(entries) {
  const byUser = new Map();
  for (const e of entries) {
    const u = byUser.get(e.user_id) || { user_id: e.user_id, points: 0, last_at: -Infinity, last_points: 0, seen: new Set() };
    u.points += Number(e.points);
    if (e.tournament_id) {
      u.seen.add(e.tournament_id);
      const at = new Date(e.starts_at).getTime();
      if (at > u.last_at) Object.assign(u, { last_at: at, last_points: Number(e.points) });
      else if (at === u.last_at) u.last_points = Math.max(u.last_points, Number(e.points));
    }
    byUser.set(e.user_id, u);
  }
  const list = [...byUser.values()].map((u) => ({ user_id: u.user_id, points: u.points, last_points: u.last_points, tournaments: u.seen.size }));
  const cmp = (a, b) => b.points - a.points || b.last_points - a.last_points || b.tournaments - a.tournaments;
  list.sort((a, b) => cmp(a, b) || a.user_id - b.user_id);
  list.forEach((u, i) => {
    u.rank = i && cmp(list[i - 1], u) === 0 ? list[i - 1].rank : i + 1;
  });
  return list;
}

/** Ajoute l'évolution : rang avant le dernier tournoi homologué (null = nouveau dans le classement). */
export function withEvolution(entries) {
  const dated = entries.filter((e) => e.tournament_id);
  const last = dated.reduce((m, e) => (!m || new Date(e.starts_at) > new Date(m.starts_at) ? e : m), null);
  const before = last ? entries.filter((e) => e.tournament_id !== last.tournament_id) : [];
  const prev = new Map(rankEntries(before).map((u) => [u.user_id, u.rank]));
  return rankEntries(entries).map((u) => ({
    ...u,
    average: u.tournaments ? Math.round((u.points / u.tournaments) * 10) / 10 : null,
    // Premier tournoi de la saison : pas de comparaison possible
    previous_rank: prev.get(u.user_id) ?? null,
    is_new: prev.size > 0 && !prev.has(u.user_id),
  }));
}

/** Classement Ranking Ivoire : joueurs de Côte d'Ivoire, y compris ceux à 0 point (participation affichée). */
export async function getIvoireStandings(seasonId) {
  const national = nationalRankingSql('pr', { memberSql: 'pp.is_unclaimed = 0', ...(await rankingCountryOptions()) });
  const rows = await query(
    `SELECT rp.user_id, rp.points, rp.tournament_id, t.starts_at, JSON_UNQUOTE(JSON_EXTRACT(rp.detail, '$.official_event')) AS official_event,
            pp.gamertag, pp.display_name, pp.avatar_url, pp.main_character, pp.is_unclaimed,
            CASE WHEN pp.is_unclaimed = 0 AND ea.slug IS NOT NULL THEN CONCAT('https://www.start.gg/', ea.slug) END AS startgg_url
       FROM ranking_points rp
       JOIN public_players pp ON pp.user_id = rp.user_id
       JOIN profiles pr ON pr.user_id = rp.user_id
       LEFT JOIN tournaments t ON t.id = rp.tournament_id
       LEFT JOIN external_accounts ea ON ea.user_id = rp.user_id AND ea.provider = 'startgg'
      WHERE rp.season_id = ? AND ${national}`,
    [seasonId],
  );
  const info = new Map(
    rows.map((r) => [
      r.user_id,
      { gamertag: r.gamertag, display_name: r.display_name, avatar_url: r.avatar_url, main_character: r.main_character, is_unclaimed: Boolean(r.is_unclaimed), startgg_url: r.startgg_url },
    ]),
  );
  return withEvolution(rows.map(asEntry))
    .map((u) => ({ ...info.get(u.user_id), ...u }))
    .sort((a, b) => a.rank - b.rank || a.gamertag.localeCompare(b.gamertag, 'fr'));
}
