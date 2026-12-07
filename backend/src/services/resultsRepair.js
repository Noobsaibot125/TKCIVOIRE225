// Réparation des places manquantes.
// Un joueur qui a relié start.gg peut avoir joué un tournoi du site sans y avoir de place
// (profil importé supprimé à la main dans la base, import incomplet…). Le classement de ces
// tournois est réimporté depuis start.gg : sa place, ses points et son rang reviennent.
//  - à l'ouverture de « Mes tournois » par le joueur ;
//  - automatiquement pour tous les joueurs reliés (au démarrage du serveur puis toutes les 6 h).
import { query } from '../db.js';
import * as startgg from '../integrations/startgg.js';
import { recheckImportedResults } from './importer.js';

const repairTried = new Map(); // id du tournoi → date de la dernière tentative
const REPAIR_EVERY_MS = 6 * 3600 * 1000;
let queue = Promise.resolve();

/** Tournois du site où le joueur a joué (d'après start.gg) mais n'a pas de place. */
export async function missingTournaments(userId, events) {
  const played = events.filter((e) => e.placement && e.completed);
  if (!played.length) return [];
  return query(
    `SELECT t.id FROM tournaments t
      WHERE t.source = 'startgg' AND t.external_id IN (?) AND t.results_imported_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM tournament_results r WHERE r.tournament_id = t.id AND r.user_id = ?)`,
    [played.map((e) => String(e.id)), userId],
  );
}

/**
 * Lance (en arrière-plan) la réimportation des tournois où la place du joueur manque.
 * Retourne le nombre de tournois en cours de récupération. onDone : appelé à la fin.
 */
export async function repairMissingResults(userId, events, onDone = null, { wait = false } = {}) {
  const missing = await missingTournaments(userId, events);
  const todo = missing.filter((m) => Date.now() - (repairTried.get(m.id) || 0) > REPAIR_EVERY_MS);
  if (!todo.length) return 0;
  todo.forEach((m) => repairTried.set(m.id, Date.now()));
  // File unique : jamais deux réimportations en parallèle
  queue = queue.then(async () => {
    for (const m of todo) {
      try {
        await recheckImportedResults(m.id);
      } catch (e) {
        console.error('[résultats]', `réparation du tournoi ${m.id} :`, e.message);
      }
    }
    onDone?.();
  });
  if (wait) await queue;
  return todo.length;
}

/** Passage complet : chaque joueur relié à start.gg. Retourne { players, tournaments }. */
export async function repairAllLinkedPlayers() {
  const accounts = await query(
    `SELECT a.user_id, a.slug FROM external_accounts a JOIN users u ON u.id = a.user_id AND u.status = 'active' AND u.role = 'player'
      WHERE a.provider = 'startgg' AND a.external_player_id IS NOT NULL AND a.slug IS NOT NULL`,
  );
  let tournaments = 0;
  let players = 0;
  for (const a of accounts) {
    try {
      const events = await startgg.getUserEvents(a.slug);
      const n = await repairMissingResults(a.user_id, events, null, { wait: true });
      if (n) {
        players++;
        tournaments += n;
      }
    } catch (e) {
      console.error('[résultats]', `joueur ${a.user_id} :`, e.message);
    }
  }
  return { players, tournaments };
}
