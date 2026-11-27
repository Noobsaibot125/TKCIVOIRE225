// Classement annuel : une saison « Saison AAAA » par année civile, alimentée
// automatiquement par tous les tournois de l'année.
import { query, one, json } from '../db.js';
import { getSetting } from './settings.js';
import { utcToLocalParts } from '../utils/time.js';

export async function ensureYearSeason(year) {
  const name = `Saison ${year}`;
  const existing = await one("SELECT * FROM ranking_seasons WHERE type = 'season' AND name = ? AND starts_on = ?", [name, `${year}-01-01`]);
  if (existing) return existing;
  const r = await query(
    "INSERT INTO ranking_seasons (name, type, description, starts_on, ends_on, status) VALUES (?, 'season', ?, ?, ?, 'active')",
    [name, `Classement annuel : tous les tournois de ${year} sont comptabilisés.`, `${year}-01-01`, `${year}-12-31`],
  );
  // Barème : celui de la saison annuelle précédente, sinon le barème par défaut des paramètres
  const prev = await one(
    "SELECT rr.name, rr.config FROM ranking_rules rr JOIN ranking_seasons s ON s.id = rr.season_id WHERE s.type = 'season' AND s.name = ? AND rr.is_active = 1",
    [`Saison ${year - 1}`],
  );
  const annual = await getSetting('annual_ranking');
  const cfg = prev ? json(prev.config, {}) : annual?.default_rule;
  if (cfg) {
    await query('INSERT INTO ranking_rules (season_id, name, config, is_active) VALUES (?,?,?,1)', [
      r.insertId,
      prev ? prev.name : `Barème ${year} (provisoire)`,
      JSON.stringify(cfg),
    ]);
  }
  return one('SELECT * FROM ranking_seasons WHERE id = ?', [r.insertId]);
}

/** Rattache un tournoi à la saison annuelle de sa date (fuseau Abidjan). */
export async function linkTournamentToAnnualSeason(tournamentId) {
  const annual = await getSetting('annual_ranking');
  if (annual?.enabled === false) return null;
  const t = await one('SELECT id, starts_at FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t) return null;
  const year = Number(utcToLocalParts(t.starts_at).date.slice(0, 4));
  const season = await ensureYearSeason(year);
  await query('INSERT IGNORE INTO tournament_rankings (tournament_id, season_id) VALUES (?,?)', [t.id, season.id]);
  return season;
}
