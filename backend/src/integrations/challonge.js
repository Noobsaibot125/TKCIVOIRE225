// Client de l'API Challonge v1 (https://api.challonge.com/v1)
import { config } from '../config.js';
import { HttpError } from '../utils/errors.js';

const cfg = () => config.integrations.challonge;
export const challongeKeyAvailable = () => Boolean(cfg().apiKey);

/**
 * https://challonge.com/fr/mon_tournoi       → "mon_tournoi"
 * https://ma-commu.challonge.com/mon_tournoi → "ma-commu-mon_tournoi"
 */
export function parseChallongeUrl(input) {
  const s = String(input || '').trim();
  const m = /^(?:https?:\/\/)?(?:([a-z0-9-]+)\.)?challonge\.com\/(?:[a-z]{2}\/)?([a-z0-9_]+)/i.exec(s);
  if (!m) return null;
  const sub = m[1] && m[1].toLowerCase() !== 'www' ? m[1].toLowerCase() : null;
  return { id: sub ? `${sub}-${m[2]}` : m[2] };
}

async function call(path, apiKey) {
  const key = apiKey || cfg().apiKey;
  if (!key) {
    throw new HttpError(503, "L'import Challonge n'est pas encore activé sur la plateforme. Relie ta clé API Challonge ci-dessous, ou demande à l'administrateur de configurer la clé du serveur.");
  }
  const sep = path.includes('?') ? '&' : '?';
  let res;
  try {
    res = await fetch(`${cfg().apiUrl}${path}${sep}api_key=${encodeURIComponent(key)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'TekkenCI-App' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new HttpError(502, `Challonge injoignable : ${e.message}`);
  }
  if (res.status === 401) throw new HttpError(502, 'Clé API Challonge invalide.');
  if (res.status === 404) throw new HttpError(404, 'Tournoi introuvable sur Challonge (vérifie le lien, ou il est privé).');
  if (!res.ok) throw new HttpError(502, `Erreur Challonge (${res.status}).`);
  return res.json();
}

export function normalizeTournament(raw) {
  const t = raw.tournament || raw;
  const id = t.subdomain ? `${t.subdomain}-${t.url}` : t.url;
  const completed = t.state === 'complete';
  return {
    provider: 'challonge',
    id: String(t.id),
    slug: id,
    name: t.name,
    url: t.full_challonge_url || `https://challonge.com/${t.url}`,
    startsAt: t.start_at ? new Date(t.start_at) : t.started_at ? new Date(t.started_at) : null,
    endsAt: t.completed_at ? new Date(t.completed_at) : null,
    venue: null,
    address: null,
    image: null,
    entrants: t.participants_count ?? null,
    // Challonge : un tournoi = un seul tableau
    events: [{ id: String(t.id), name: t.game_name || t.name, slug: id, state: t.state, completed, startsAt: null, entrants: t.participants_count ?? null, game: t.game_name || null, isTekken: /tekken/i.test(t.game_name || '') }],
    participants: (t.participants || []).map((p) => p.participant || p),
    completed,
  };
}

export async function getTournament(id, apiKey) {
  return normalizeTournament(await call(`/tournaments/${encodeURIComponent(id)}.json?include_participants=1`, apiKey));
}

export async function listMyTournaments(apiKey) {
  const rows = await call('/tournaments.json', apiKey);
  return rows.map(normalizeTournament);
}

export function standingsFrom(t) {
  return t.participants
    .filter((p) => p.final_rank)
    .map((p) => {
      const name = p.display_name || p.name || p.challonge_username || 'Joueur';
      return {
        placement: p.final_rank,
        name,
        key: p.challonge_username ? `user:${p.challonge_username.toLowerCase()}` : `name:${name.toLowerCase()}`,
      };
    });
}
