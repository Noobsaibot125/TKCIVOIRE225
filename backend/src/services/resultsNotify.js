// Notification de résultat personnalisée : à la publication des résultats d'un tournoi,
// chaque joueur classé reçoit SA place, les points gagnés et son évolution au classement annuel.
//   « 🥈 2e à AFFRONTEMENTS » — « +80 pts · Tu passes 4e au classement Saison 2026 (▲3). »
// Une seule fois par tournoi (une correction ou une republication ne renvoie rien), et seulement
// pour un tournoi récent : importer d'anciens tournois ne doit pas inonder les joueurs.
import { query, one } from '../db.js';
import { createJob, runJob } from './notifier.js';
import { getStandings } from './ranking.js';
import { linkTournamentToAnnualSeason } from './seasons.js';

const RECENT_DAYS = 10;

export const ordinal = (n) => (n === 1 ? '1er' : `${n}e`);
const MEDALS = { 1: '🥇 ', 2: '🥈 ', 3: '🥉 ' };

/** Rangs du classement annuel du tournoi, à prendre AVANT le calcul des points. */
export async function rankSnapshot(tournamentId) {
  try {
    const season = await linkTournamentToAnnualSeason(tournamentId);
    if (!season) return null;
    const standings = await getStandings(season.id);
    return { season, ranks: new Map(standings.map((s) => [s.user_id, s.rank])) };
  } catch (e) {
    console.error('[résultats perso]', e.message);
    return null;
  }
}

/** Texte personnel d'un joueur (fonction pure, testée). */
export function personalMessage({ tournamentTitle, position, players, points, before, after, seasonName }) {
  const title = `${MEDALS[position] || ''}${ordinal(position)} à ${tournamentTitle}`.slice(0, 120);
  const rankPart = (() => {
    if (!after) return null;
    if (!before) return `Tu entres au classement ${seasonName} à la ${ordinal(after)} place.`;
    if (after < before) return `Tu passes ${ordinal(after)} au classement ${seasonName} (▲${before - after}).`;
    if (after > before) return `Tu es ${ordinal(after)} au classement ${seasonName} (▼${after - before}).`;
    return `Tu restes ${ordinal(after)} au classement ${seasonName}.`;
  })();
  const parts = [];
  if (points > 0) parts.push(`+${points} pts`);
  if (rankPart) parts.push(rankPart);
  const body = parts.length ? parts.join(' · ') : `Classé parmi ${players} joueurs. Bravo pour ta participation !`;
  return { title, body };
}

/**
 * Programme le message personnel de chaque joueur classé (comptes actifs uniquement).
 * @param before instantané pris par rankSnapshot() avant applyTournamentPoints()
 * @returns true si la notification part
 */
export async function notifyPersonalResults(tournamentId, before) {
  const t = await one('SELECT id, slug, title, starts_at, ends_at, results_published_at, is_demo FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t || !t.results_published_at || t.is_demo) return false;
  const end = new Date(t.ends_at || t.starts_at);
  if (Date.now() - end.getTime() > RECENT_DAYS * 86400000) return false;

  const results = await query(
    `SELECT r.user_id, r.position FROM tournament_results r JOIN users u ON u.id = r.user_id AND u.status = 'active'
      WHERE r.tournament_id = ? ORDER BY r.position`,
    [t.id],
  );
  if (!results.length) return false;
  const players = (await one('SELECT COUNT(*) AS n FROM tournament_results WHERE tournament_id = ?', [t.id])).n;

  const season = before?.season || (await linkTournamentToAnnualSeason(t.id));
  const after = season ? new Map((await getStandings(season.id)).map((s) => [s.user_id, s.rank])) : new Map();
  const pts = season
    ? new Map(
        (await query('SELECT user_id, SUM(points) AS p FROM ranking_points WHERE season_id = ? AND tournament_id = ? GROUP BY user_id', [season.id, t.id])).map(
          (r) => [r.user_id, Number(r.p)],
        ),
      )
    : new Map();

  const personal = {};
  for (const r of results) {
    const rankAfter = after.get(r.user_id) || null;
    const m = personalMessage({
      tournamentTitle: t.title,
      position: r.position,
      players: Number(players),
      points: pts.get(r.user_id) || 0,
      before: before?.ranks.get(r.user_id) || null,
      after: rankAfter,
      seasonName: season?.name || '',
    });
    personal[r.user_id] = { ...m, url: rankAfter && season ? `/classements?id=${season.id}` : `/tournois/${t.slug}` };
  }

  let jobId;
  try {
    jobId = await createJob({
      tournamentId: t.id,
      kind: 'result',
      category: 'announcements',
      target: 'tournament_results',
      title: `Résultats : ${t.title}`,
      body: 'Ta place et tes points au classement.',
      url: `/tournois/${t.slug}`,
      personal,
      key: `results:${t.id}`,
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return false; // déjà envoyé pour ce tournoi
    throw e;
  }
  runJob(jobId).catch((e) => console.error('[résultats perso]', e.message));
  return true;
}

/** Enchaîne instantané → calcul des points → messages personnels (erreurs de notification sans effet sur la publication). */
export async function withPersonalResults(tournamentId, computePoints) {
  const before = await rankSnapshot(tournamentId);
  const points = await computePoints();
  await notifyPersonalResults(tournamentId, before).catch((e) => console.error('[résultats perso]', e.message));
  return points;
}
