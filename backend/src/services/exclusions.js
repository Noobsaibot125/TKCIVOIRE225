// Liste d'exclusion des tournois distants mal détectés par l'ajout automatique.
import { query, one } from '../db.js';
import { HttpError } from '../utils/errors.js';

/** Identifiants (external_id) exclus pour une source. */
export async function excludedIds(source) {
  const rows = await query('SELECT external_id FROM tournament_exclusions WHERE source = ?', [source]);
  return new Set(rows.map((r) => String(r.external_id)));
}

export async function isExcluded(source, externalId) {
  return Boolean(await one('SELECT id FROM tournament_exclusions WHERE source = ? AND external_id = ?', [source, String(externalId)]));
}

export function listExclusions() {
  return query(
    `SELECT e.*, p.gamertag AS author FROM tournament_exclusions e
       LEFT JOIN profiles p ON p.user_id = e.created_by ORDER BY e.id DESC`,
  );
}

async function addExclusion({ source, externalId, title, url, reason, userId }) {
  await query(
    `INSERT INTO tournament_exclusions (source, external_id, title, url, reason, created_by) VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE reason = VALUES(reason)`,
    [source, String(externalId), title?.slice(0, 200) || null, url?.slice(0, 255) || null, reason || null, userId],
  );
}

/**
 * Retire du site un tournoi importé mal détecté et l'exclut des prochains ajouts automatiques.
 * Refusé si des résultats sont publiés (ils comptent dans le classement : dépublier d'abord).
 */
export async function excludeTournament(tournamentId, reason, userId) {
  const t = await one('SELECT * FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t) throw new HttpError(404, 'Tournoi introuvable.');
  if (!t.source || t.source === 'manual' || !t.external_id) throw new HttpError(400, 'Seul un tournoi importé de start.gg ou Challonge peut être exclu.');
  if (t.results_published_at) throw new HttpError(409, 'Ses résultats sont publiés : dépublie-les d’abord.');
  await addExclusion({ source: t.source, externalId: t.external_id, title: t.title, url: t.external_url || t.external_link, reason, userId });
  await query('DELETE FROM tournaments WHERE id = ?', [t.id]);
  return t;
}

/** Exclut un événement distant pas (encore) présent sur le site. */
export async function excludeRemote({ source, externalId, title, url, reason }, userId) {
  const onSite = await one('SELECT id FROM tournaments WHERE source = ? AND external_id = ?', [source, String(externalId)]);
  if (onSite) return excludeTournament(onSite.id, reason, userId);
  await addExclusion({ source, externalId, title, url, reason, userId });
  return null;
}

export async function removeExclusion(id) {
  const e = await one('SELECT * FROM tournament_exclusions WHERE id = ?', [id]);
  if (!e) throw new HttpError(404, 'Exclusion introuvable.');
  await query('DELETE FROM tournament_exclusions WHERE id = ?', [id]);
  return e;
}
