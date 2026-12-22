// Homologation des tournois (charte Tekken CI) : décision de l'administrateur, puis recalcul
// immédiat du Ranking Ivoire. Le classement « Saison » n'est jamais modifié.
import { query, one } from '../db.js';
import { applyTournamentPoints } from './ranking.js';
import { importOfficialResults } from './ivoireOfficial.js';
import { CATEGORIES, FIRST_YEAR, ensureIvoireSeason, linkTournamentToIvoire } from './ivoire.js';

export async function listForHomologation() {
  const rows = await query(
    `SELECT t.id, t.slug, t.title, t.starts_at, t.status, t.source, t.rewards, t.homologation, t.homologated_at, t.external_entrants,
            t.results_published_at IS NOT NULL AS has_results,
            (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'present') AS played,
            (SELECT COUNT(*) FROM registrations r WHERE r.tournament_id = t.id AND r.status = 'confirmed') AS registered
       FROM tournaments t
      WHERE t.is_demo = 0 AND t.status NOT IN ('draft','cancelled') AND t.starts_at >= ?
      ORDER BY t.starts_at DESC`,
    [`${FIRST_YEAR}-01-01 00:00:00`],
  );
  return rows.map(({ external_entrants, registered, ...t }) => {
    const played = Number(t.played);
    return { ...t, has_results: Boolean(t.has_results), played, players: played || Number(external_entrants) || Number(registered) || 0 };
  });
}

export async function homologate(tournamentId, homologation, actorId) {
  await query('UPDATE tournaments SET homologation = ?, homologated_at = ?, homologated_by = ? WHERE id = ?', [
    homologation,
    homologation === 'pending' ? null : new Date(),
    homologation === 'pending' ? null : actorId,
    tournamentId,
  ]);
  await linkTournamentToIvoire(tournamentId);
  const t = await one('SELECT results_published_at FROM tournaments WHERE id = ?', [tournamentId]);
  return t?.results_published_at ? applyTournamentPoints(tournamentId, actorId, { type: 'ivoire' }) : [];
}

/** Au démarrage : crée le classement et calcule les tournois homologués qui n'ont pas encore leurs points. */
export async function syncIvoire() {
  await importOfficialResults(await ensureIvoireSeason(FIRST_YEAR), FIRST_YEAR);
  const rows = await query(
    `SELECT t.id FROM tournaments t
      WHERE t.homologation IN (?) AND t.is_demo = 0 AND t.results_published_at IS NOT NULL AND t.starts_at >= ?
        AND NOT EXISTS (SELECT 1 FROM tournament_rankings tr JOIN ranking_seasons s ON s.id = tr.season_id AND s.type = 'ivoire' WHERE tr.tournament_id = t.id)`,
    [Object.keys(CATEGORIES), `${FIRST_YEAR}-01-01 00:00:00`],
  );
  for (const t of rows) await applyTournamentPoints(t.id, null, { type: 'ivoire' });
  return rows.length;
}
