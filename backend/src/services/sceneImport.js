// Scène ivoirienne : tous les tournois TEKKEN 8 de Côte d'Ivoire publiés sur start.gg.
// Permet à l'admin de vérifier qu'aucun tournoi ne manque au classement, de les importer
// en une fois, et de revérifier les présences (DQ) des tournois déjà importés.
// Les traitements longs tournent en tâche de fond (une seule à la fois) ; l'interface suit leur avancement.
import { query } from '../db.js';
import { HttpError } from '../utils/errors.js';
import * as startgg from '../integrations/startgg.js';
import { importRemoteEvent, recheckImportedResults } from './importer.js';
import { excludedIds } from './exclusions.js';

const yearRange = (year) => ({ after: `${year}-01-01T00:00:00Z`, before: `${year}-12-31T23:59:59Z` });

/** Tournois TEKKEN de Côte d'Ivoire sur start.gg pour une année, avec leur état sur le site. */
export async function listSceneTournaments(year) {
  const remote = await startgg.searchTournamentsByCountry(yearRange(year));
  const items = [];
  for (const t of remote) {
    for (const e of t.events.filter((x) => x.isTekken)) {
      items.push({
        event_id: e.id,
        tournament: t.name,
        event: e.name,
        title: t.events.filter((x) => x.isTekken).length > 1 ? `${t.name} – ${e.name}` : t.name,
        url: e.slug ? `https://www.start.gg/${e.slug}` : t.url,
        starts_at: e.startsAt || t.startsAt,
        state: e.state,
        completed: e.completed,
        entrants: e.entrants,
        organizer: t.ownerName,
        venue: t.venue,
      });
    }
  }
  const ids = items.map((i) => i.event_id);
  const local = ids.length
    ? await query(
        `SELECT id, slug, external_id, status, results_imported_at, results_published_at FROM tournaments
          WHERE source = 'startgg' AND external_id IN (${ids.map(() => '?').join(',')})`,
        ids,
      )
    : [];
  const excluded = await excludedIds('startgg');
  for (const i of items) {
    i.excluded = excluded.has(i.event_id);
    const l = local.find((x) => String(x.external_id) === i.event_id);
    i.site = l ? { id: l.id, slug: l.slug, status: l.status, results: Boolean(l.results_published_at), imported_results: Boolean(l.results_imported_at) } : null;
  }
  return items.sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
}

// ---------- Tâche de fond ----------
let job = null;
export const currentJob = () => job;

function startJob(kind, label, steps) {
  if (job?.running) {
    throw new HttpError(409, 'Un traitement est déjà en cours : attends sa fin.');
  }
  job = { kind, label, running: true, started_at: new Date().toISOString(), finished_at: null, total: steps.length, done: 0, items: steps.map((s) => ({ label: s.label, status: 'pending', message: null })) };
  const current = job;
  (async () => {
    for (const [i, step] of steps.entries()) {
      current.items[i].status = 'running';
      try {
        current.items[i].message = (await step.run()) || null;
        current.items[i].status = 'ok';
      } catch (e) {
        current.items[i].status = 'error';
        current.items[i].message = e.message;
      }
      current.done = i + 1;
    }
    current.running = false;
    current.finished_at = new Date().toISOString();
  })();
  return job;
}

/** Importe les événements choisis (année donnée) au nom de l'admin. */
export async function startSceneImport(user, year, eventIds, req) {
  const remote = await startgg.searchTournamentsByCountry(yearRange(year));
  const steps = [];
  for (const id of eventIds) {
    const t = remote.find((r) => r.events.some((e) => e.id === String(id)));
    const e = t?.events.find((x) => x.id === String(id));
    if (!t || !e) continue;
    steps.push({
      label: t.name,
      run: async () => {
        const r = await importRemoteEvent(user, 'startgg', t, e, { via: 'scene', req, organizerName: t.ownerName });
        const res = r.results?.results;
        if (!res) return e.completed ? 'Importé (classement en attente de synchronisation)' : 'Importé (tournoi à venir)';
        return `Importé · ${res.imported} joueurs classés${res.dq ? ` · ${res.dq} DQ sans jouer exclus` : ''}`;
      },
    });
  }
  if (!steps.length) throw new HttpError(400, 'Aucun tournoi à importer.');
  return startJob('import', `Import de ${steps.length} tournoi(s) ${year}`, steps);
}

/** Revérifie (DQ / a réellement joué) tous les tournois start.gg déjà importés, puis recalcule les points. */
export async function startRecheckAll() {
  const rows = await query(
    "SELECT id, title FROM tournaments WHERE source = 'startgg' AND results_imported_at IS NOT NULL ORDER BY starts_at",
  );
  if (!rows.length) throw new HttpError(400, 'Aucun tournoi start.gg importé à revérifier.');
  return startJob(
    'recheck',
    `Revérification de ${rows.length} tournoi(s) importé(s)`,
    rows.map((t) => ({
      label: t.title,
      run: async () => {
        const r = await recheckImportedResults(t.id);
        if (!r.verified) return `${r.imported} joueurs · vérification impossible (aucun match enregistré sur start.gg)`;
        return `${r.imported} joueurs ont joué${r.dq ? ` · ${r.dq} DQ sans jouer exclus` : ' · aucun DQ'}`;
      },
    })),
  );
}
