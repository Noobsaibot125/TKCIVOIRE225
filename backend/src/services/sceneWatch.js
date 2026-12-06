// Surveillance de la scène ivoirienne sur start.gg (recherche toutes les 3 minutes, ajout 15 min après publication).
// Ajoute automatiquement au site les tournois TEKKEN 8 À VENIR (jamais ceux passés ou en cours) qui concernent la Côte d'Ivoire,
// même si l'organisateur a oublié de les importer ou n'a pas de compte sur le site :
//   1. tournois situés en Côte d'Ivoire (pays du lieu = CI) ;
//   2. tournois en ligne d'organisateurs ivoiriens connus (déjà organisé en CI, ou profil start.gg « Ivory Coast ») ;
//   3. tournois dont le nom évoque la Côte d'Ivoire (Ivoire, Abidjan…), sauf organisateur d'un autre pays.
// Chaque tournoi ajouté avec des inscriptions ouvertes est annoncé aux gamers (notification « Nouveau tournoi »).
import { query, one } from '../db.js';
import * as startgg from '../integrations/startgg.js';
import { importRemoteEvent } from './importer.js';
import { excludedIds } from './exclusions.js';

const NAME_QUERIES = ['ivoire', 'abidjan', 'ivory coast'];
const CI_NAME = /ivoir|ivory|abidjan|yamoussoukro|bouak[eé]|\bCIV\b/i;
const CI_COUNTRY = /ivory|ivoire/i;
const OWNERS_REFRESH_MS = 6 * 3600 * 1000;
// Délai avant l'ajout : 15 min après la création ET après sa première apparition dans la recherche
// (= publication sur start.gg). L'organisateur a le temps de finir sa fiche (affiche, horaires, lieu).
export const IMPORT_DELAY_MS = 15 * 60 * 1000;
const firstSeen = new Map(); // id du tournoi start.gg → date de première détection

/** Le tournoi est-il en ligne sur start.gg depuis assez longtemps pour être ajouté ? */
export function readyToImport(t, now = Date.now()) {
  if (!firstSeen.has(t.id)) firstSeen.set(t.id, now);
  const created = t.createdAt ? new Date(t.createdAt).getTime() : 0;
  return now - created >= IMPORT_DELAY_MS && now - firstSeen.get(t.id) >= IMPORT_DELAY_MS;
}

// Organisateurs ivoiriens connus (id utilisateur start.gg → pseudo), rafraîchis toutes les 6 h
const knownOwners = new Map();
let ownersRefreshedAt = 0;

async function refreshKnownOwners() {
  if (Date.now() - ownersRefreshedAt < OWNERS_REFRESH_MS && knownOwners.size) return;
  const from = new Date();
  from.setUTCFullYear(from.getUTCFullYear() - 2);
  const past = await startgg.searchTournamentsByCountry({ after: from.toISOString(), before: new Date().toISOString() });
  for (const t of past) if (t.ownerId) knownOwners.set(t.ownerId, t.ownerName);
  ownersRefreshedAt = Date.now();
}

/** Le tournoi concerne-t-il la scène ivoirienne ? */
export function isIvorian(t) {
  if (t.countryCode) return t.countryCode === 'CI'; // tournoi en présentiel : seul le pays du lieu compte
  if (t.ownerCountry && CI_COUNTRY.test(t.ownerCountry)) return true;
  if (t.ownerId && knownOwners.has(t.ownerId)) return true;
  // Nom évocateur (Ivoire, Abidjan…) : accepté sauf si l'organisateur déclare un autre pays
  return CI_NAME.test(t.name || '') && !t.ownerCountry;
}

/** Compte au nom duquel les tournois trouvés sont créés : le premier administrateur actif. */
async function systemAdmin() {
  return one("SELECT id, email, role FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id LIMIT 1");
}

/** Déjà sur le site : importé (même événement) ou créé à la main avec le lien start.gg du tournoi. */
async function alreadyOnSite(remote, event) {
  if (await one("SELECT id FROM tournaments WHERE source = 'startgg' AND external_id = ?", [event.id])) return true;
  const slug = String(remote.slug || '').replace(/^tournament\//, '');
  if (!slug) return false;
  const like = `%start.gg/tournament/${slug}%`;
  return Boolean(await one('SELECT id FROM tournaments WHERE external_link LIKE ? OR registration_url LIKE ? OR external_url LIKE ? LIMIT 1', [like, like, like]));
}

/**
 * Un passage de surveillance. Retourne les tournois ajoutés.
 * dryRun : ne crée rien, renvoie seulement ce qui serait ajouté.
 */
export async function watchIvorianScene({ dryRun = false } = {}) {
  await refreshKnownOwners().catch((e) => console.error('[scène]', 'organisateurs :', e.message));

  const found = new Map();
  const add = (list) => list.forEach((t) => found.set(t.id, t));
  add(await startgg.searchUpcomingTournaments({ countryCode: 'CI' }));
  for (const name of NAME_QUERIES) add(await startgg.searchUpcomingTournaments({ name }).catch(() => []));
  for (const t of found.values()) if (t.ownerId && isIvorian(t)) knownOwners.set(t.ownerId, t.ownerName);
  for (const ownerId of knownOwners.keys()) add(await startgg.searchUpcomingTournaments({ ownerId }).catch(() => []));

  const admin = dryRun ? null : await systemAdmin();
  if (!dryRun && !admin) return [];
  const excluded = await excludedIds('startgg');
  const out = [];
  for (const remote of found.values()) {
    if (!isIvorian(remote)) continue;
    // Uniquement À VENIR : le filtre « upcoming » de start.gg renvoie aussi les tournois du jour
    // déjà commencés. On exige un tableau pas encore lancé (CREATED) et un début dans le futur.
    const upcoming = (e) => {
      const start = e.startsAt || remote.startsAt;
      return e.isTekken && e.state === 'CREATED' && start && new Date(start).getTime() > Date.now();
    };
    for (const event of remote.events.filter(upcoming)) {
      if (excluded.has(event.id) || (await alreadyOnSite(remote, event))) continue;
      if (!readyToImport(remote)) continue; // trop récent : repris à un prochain passage
      if (dryRun) {
        out.push({ title: remote.name, event: event.name, starts_at: event.startsAt || remote.startsAt, organizer: remote.ownerName, url: remote.url });
        continue;
      }
      try {
        const r = await importRemoteEvent(admin, 'startgg', remote, event, { via: 'scene_watch', auto: true, organizerName: remote.ownerName });
        out.push({ id: r.id, title: remote.name });
      } catch (e) {
        if (e.status !== 409) console.error('[scène]', remote.name, ':', e.message);
      }
    }
  }
  return out;
}
