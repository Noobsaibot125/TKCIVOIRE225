// Client de l'API GraphQL start.gg (https://developer.start.gg/docs/intro)
import { config } from '../config.js';
import { HttpError } from '../utils/errors.js';

const cfg = () => config.integrations.startgg;

export const startggOAuthEnabled = () => Boolean(cfg().clientId && cfg().clientSecret);
export const startggTokenAvailable = () => Boolean(cfg().apiToken);

/**
 * Extrait le slug d'un lien start.gg.
 * https://www.start.gg/tournament/mon-tournoi/event/tekken-8/overview
 *  → { tournamentSlug: "tournament/mon-tournoi", eventSlug: "tournament/mon-tournoi/event/tekken-8" }
 */
export function parseStartggUrl(input) {
  const s = String(input || '').trim();
  const m = /(?:start\.gg|smash\.gg)\/(tournament\/[a-z0-9_-]+)(?:\/event\/([a-z0-9_-]+))?/i.exec(s) || /^(tournament\/[a-z0-9_-]+)(?:\/event\/([a-z0-9_-]+))?/i.exec(s);
  if (!m) return null;
  const tournamentSlug = m[1].toLowerCase();
  return { tournamentSlug, eventSlug: m[2] ? `${tournamentSlug}/event/${m[2].toLowerCase()}` : null };
}

export function parseStartggUserUrl(input) {
  const m = /(?:start\.gg\/)?(user\/[a-z0-9]+)/i.exec(String(input || '').trim());
  return m ? m[1].toLowerCase() : null;
}

// start.gg limite à ~80 requêtes / minute : au plus une requête toutes les 800 ms pour tout le serveur
const MIN_INTERVAL_MS = 800;
let nextSlot = 0;
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
}

export async function gql(query, variables = {}, token = null, attempt = 0) {
  await throttle();
  const bearer = token || cfg().apiToken;
  if (!bearer) {
    throw new HttpError(
      503,
      "L'import start.gg n'est pas encore activé sur la plateforme (jeton d'accès à l'API start.gg manquant). L'administrateur doit le configurer.",
    );
  }
  let res;
  try {
    res = await fetch(cfg().apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new HttpError(502, `start.gg injoignable : ${e.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) throw new HttpError(502, 'start.gg a refusé le jeton (expiré ou invalide).');
  if (res.status === 429) {
    // Limite atteinte : on patiente puis on réessaie (2 fois au plus)
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 30000));
      return gql(query, variables, token, attempt + 1);
    }
    throw new HttpError(503, 'Limite de requêtes start.gg atteinte, réessaie dans une minute.');
  }
  if (!res.ok || body.errors?.length) {
    throw new HttpError(502, `Erreur start.gg : ${body.errors?.[0]?.message || body.message || res.status}`);
  }
  return body.data;
}

const BASE_FIELDS = `
  id slug name createdAt startAt endAt registrationClosesAt timezone city venueAddress venueName countryCode isOnline numAttendees
  primaryContact primaryContactType owner { id location { country } player { gamerTag } }
  images { url type }
  events { id name slug state startAt numEntrants videogame { id name displayName } }`;
// Chaînes de stream déclarées par l'organisateur (Twitch : nom ; YouTube : identifiant de chaîne UC…)
const STREAM_FIELDS = 'streams { id streamId streamName streamSource isOnline streamStatus }';
const TOURNAMENT_FIELDS = `${BASE_FIELDS} ${STREAM_FIELDS} admins { id }`;

const sec = (t) => (t ? new Date(t * 1000) : null);

export function normalizeTournament(t) {
  const image = (t.images || []).find((i) => i.type === 'banner') || (t.images || []).find((i) => i.type === 'profile');
  return {
    provider: 'startgg',
    id: String(t.id),
    slug: t.slug,
    name: t.name,
    url: `https://www.start.gg/${t.slug}`,
    createdAt: sec(t.createdAt),
    startsAt: sec(t.startAt),
    endsAt: sec(t.endAt),
    // Date limite d'inscription définie par l'organisateur sur start.gg
    registrationClosesAt: sec(t.registrationClosesAt),
    venue: t.isOnline ? 'En ligne' : t.venueName || t.city || null,
    // start.gg inclut souvent déjà la ville dans l'adresse : on évite le doublon
    address: t.isOnline
      ? null
      : t.venueAddress && t.city && t.venueAddress.toLowerCase().includes(t.city.toLowerCase())
        ? t.venueAddress
        : [t.venueAddress, t.city].filter(Boolean).join(', ') || null,
    image: image?.url || null,
    entrants: t.numAttendees ?? null,
    // Utilisé pour vérifier que l'organisateur qui importe est bien celui du tournoi
    contact: t.primaryContact ? { type: String(t.primaryContactType || '').toLowerCase(), value: String(t.primaryContact).trim() } : null,
    ownerIds: [t.owner?.id, ...(t.admins || []).map((a) => a?.id)].filter(Boolean).map(String),
    ownerName: t.owner?.player?.gamerTag || null,
    ownerId: t.owner?.id ? String(t.owner.id) : null,
    ownerCountry: t.owner?.location?.country || null,
    countryCode: t.countryCode || null,
    isOnline: Boolean(t.isOnline),
    streams: t.streams || [],
    events: (t.events || []).map((e) => ({
      id: String(e.id),
      name: e.name,
      slug: e.slug,
      state: e.state, // CREATED | ACTIVE | COMPLETED
      completed: e.state === 'COMPLETED',
      startsAt: sec(e.startAt),
      entrants: e.numEntrants ?? null,
      game: e.videogame?.displayName || e.videogame?.name || null,
      isTekken: /tekken/i.test(e.videogame?.displayName || e.videogame?.name || ''),
    })),
  };
}

const STREAM_SOURCES = {
  TWITCH: { key: 'twitch', label: 'Twitch' },
  YOUTUBE: { key: 'youtube', label: 'YouTube' },
};

/** Chaînes start.gg → { source, label, name, id, url, videos_url, online } (Twitch et YouTube uniquement). */
export function normalizeStreams(list) {
  const out = [];
  const seen = new Set();
  for (const s of list || []) {
    const src = STREAM_SOURCES[String(s.streamSource || '').toUpperCase()];
    const name = String(s.streamName || '').trim();
    const id = s.streamId ? String(s.streamId) : null;
    if (!src || !name) continue;
    let url;
    let videos;
    if (src.key === 'twitch') {
      if (!/^[A-Za-z0-9_]{2,40}$/.test(name)) continue;
      url = `https://www.twitch.tv/${name}`;
      videos = `${url}/videos?filter=archives&sort=time`;
    } else {
      // YouTube : l'identifiant de chaîne (UC…) donne un lien exact ; sinon on ignore (le nom seul est ambigu)
      if (!id || !/^UC[\w-]{20,}$/.test(id)) continue;
      url = `https://www.youtube.com/channel/${id}/live`;
      videos = `https://www.youtube.com/channel/${id}/streams`;
    }
    const key = `${src.key}:${(src.key === 'twitch' ? name : id).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: src.key, label: src.label, name, id, url, videos_url: videos, online: Boolean(s.isOnline) });
  }
  return out;
}

export async function getTournament(slug, token) {
  let data;
  try {
    data = await gql(`query($slug: String!) { tournament(slug: $slug) { ${TOURNAMENT_FIELDS} } }`, { slug }, token);
  } catch (e) {
    // La liste des admins peut être refusée selon les droits du jeton : on réessaie sans
    if (!/admins/i.test(e.message)) throw e;
    data = await gql(`query($slug: String!) { tournament(slug: $slug) { ${BASE_FIELDS} ${STREAM_FIELDS} } }`, { slug }, token);
  }
  if (!data?.tournament) throw new HttpError(404, 'Tournoi introuvable sur start.gg (vérifie le lien, ou le tournoi est privé).');
  return normalizeTournament(data.tournament);
}

/** Classement final d'un événement (toutes les pages). */
export async function getEventStandings(eventId, token) {
  const out = [];
  let state = null;
  for (let page = 1, total = 1; page <= total && page <= 20; page++) {
    const data = await gql(
      `query($id: ID!, $page: Int!) { event(id: $id) { id state numEntrants
         standings(query: { page: $page, perPage: 64 }) { pageInfo { totalPages }
           nodes { placement entrant { id name participants { gamerTag player { id gamerTag } user { id slug location { country } } } } } } } }`,
      { id: eventId, page },
      token,
    );
    if (!data?.event) throw new HttpError(404, 'Événement introuvable sur start.gg.');
    state = data.event.state;
    total = data.event.standings?.pageInfo?.totalPages || 1;
    for (const n of data.event.standings?.nodes || []) {
      const p = n.entrant?.participants?.[0] || {};
      const playerId = p.player?.id ? String(p.player.id) : null;
      out.push({
        placement: n.placement,
        name: p.player?.gamerTag || p.gamerTag || n.entrant?.name || 'Joueur',
        key: playerId ? `player:${playerId}` : `name:${String(n.entrant?.name || '').toLowerCase()}`,
        startggUserId: p.user?.id ? String(p.user.id) : null,
        // Pays du profil start.gg (null : non renseigné ou joueur sans compte start.gg)
        country: p.user?.location?.country || null,
      });
    }
  }
  return { completed: state === 'COMPLETED', state, standings: out };
}

/**
 * Joueurs ayant RÉELLEMENT joué dans un événement : au moins un set terminé, non DQ, face à un adversaire.
 * start.gg attribue une place finale aux joueurs disqualifiés (absents) : on ne doit pas leur donner de points.
 * @returns { played: Set<clé joueur>, dq: Set<clé joueur>, sets: nombre de sets terminés }
 */
export async function getEventPlayedPlayers(eventId, token) {
  const played = new Set();
  const dqKeys = new Set();
  let sets = 0;
  const keyOf = (slot) => {
    const p = slot?.entrant?.participants?.[0];
    if (p?.player?.id) return `player:${p.player.id}`;
    return slot?.entrant?.name ? `name:${String(slot.entrant.name).toLowerCase()}` : null;
  };
  for (let page = 1, total = 1; page <= total && page <= 60; page++) {
    const data = await gql(
      `query($id: ID!, $page: Int!) { event(id: $id) { sets(page: $page, perPage: 40, sortType: STANDARD, filters: { state: [3] }) {
         pageInfo { totalPages }
         nodes { id displayScore slots { entrant { id name participants { player { id } } } standing { stats { score { value } } } } } } } }`,
      { id: eventId, page },
      token,
    );
    const conn = data?.event?.sets;
    if (!conn) break;
    total = conn.pageInfo?.totalPages || 1;
    for (const set of conn.nodes || []) {
      const slots = (set.slots || []).filter((sl) => sl?.entrant);
      if (slots.length < 2) continue; // exemption (bye)
      sets++;
      const scores = slots.map((sl) => sl.standing?.stats?.score?.value);
      // « DQ » en mot entier dans le score affiché (pas dans un pseudo), ou score -1 côté start.gg
      const dqText = /(^| |-)DQ($| |-)/.test(set.displayScore || '');
      const realScores = scores.every((v) => typeof v === 'number' && v >= 0);
      const isDq = scores.some((v) => typeof v === 'number' && v < 0) || (dqText && !realScores);
      for (const [i, sl] of slots.entries()) {
        const k = keyOf(sl);
        if (!k) continue;
        if (!isDq) played.add(k);
        else if (typeof scores[i] === 'number' && scores[i] < 0) dqKeys.add(k);
        else if (dqText && scores.every((v) => v == null)) dqKeys.add(k);
      }
    }
  }
  for (const k of played) dqKeys.delete(k); // DQ en cours de tournoi après avoir joué : il a bien joué
  return { played, dq: dqKeys, sets };
}

/**
 * Tournois start.gg d'un pays pour un jeu (par défaut Tekken 8, Côte d'Ivoire) entre deux dates.
 * Sert à l'admin pour repérer les tournois de la scène qui ne sont pas encore sur le site.
 */
export const TEKKEN8_VIDEOGAME_ID = 49783;
export async function searchTournamentsByCountry({ countryCode = 'CI', videogameId = TEKKEN8_VIDEOGAME_ID, after, before, token = null } = {}) {
  const out = [];
  for (let page = 1, total = 1; page <= total && page <= 10; page++) {
    const data = await gql(
      `query($p: Int!, $cc: String, $vg: [ID], $a: Timestamp, $b: Timestamp) {
         tournaments(query: { page: $p, perPage: 40, sortBy: "startAt asc", filter: { countryCode: $cc, videogameIds: $vg, afterDate: $a, beforeDate: $b } }) {
           pageInfo { totalPages }
           nodes { ${BASE_FIELDS} } } }`,
      { p: page, cc: countryCode, vg: [videogameId], a: after ? Math.floor(new Date(after).getTime() / 1000) : null, b: before ? Math.floor(new Date(before).getTime() / 1000) : null },
      token,
    );
    const conn = data?.tournaments;
    if (!conn) break;
    total = conn.pageInfo?.totalPages || 1;
    out.push(...(conn.nodes || []).map(normalizeTournament));
  }
  return out;
}

/**
 * Tournois Tekken 8 À VENIR selon un filtre libre (pays, nom, propriétaire).
 * Une page suffit : la surveillance tourne toutes les 3 minutes.
 */
export async function searchUpcomingTournaments({ countryCode = null, name = null, ownerId = null, videogameId = TEKKEN8_VIDEOGAME_ID, perPage = 40, token = null } = {}) {
  // start.gg refuse les filtres à null : on n'envoie que ceux qui sont renseignés
  const vars = { vg: [videogameId], pp: perPage };
  const decl = ['$vg: [ID]', '$pp: Int!'];
  const filter = ['upcoming: true', 'videogameIds: $vg'];
  if (countryCode) (vars.cc = countryCode), decl.push('$cc: String'), filter.push('countryCode: $cc');
  if (name) (vars.name = name), decl.push('$name: String'), filter.push('name: $name');
  if (ownerId) (vars.owner = ownerId), decl.push('$owner: ID'), filter.push('ownerId: $owner');
  const data = await gql(
    `query(${decl.join(', ')}) {
       tournaments(query: { page: 1, perPage: $pp, sortBy: "startAt asc", filter: { ${filter.join(', ')} } }) {
         nodes { ${BASE_FIELDS} } } }`,
    vars,
    token,
  );
  return (data?.tournaments?.nodes || []).map(normalizeTournament);
}

/**
 * Le bracket de l'événement est-il publié ? (matchs générés ET au moins un joueur placé dans un
 * match : un tableau vide ou une simple liste d'inscrits ne compte pas).
 */
export async function isBracketPublished(eventId, token) {
  for (let page = 1, total = 1; page <= total && page <= 6; page++) {
    const data = await gql(
      `query($id: ID!, $page: Int!) { event(id: $id) { sets(page: $page, perPage: 40, sortType: STANDARD) {
         pageInfo { totalPages } nodes { slots { entrant { id } } } } } }`,
      { id: eventId, page },
      token,
    );
    const sets = data?.event?.sets;
    if (!sets?.nodes?.length) return false;
    total = sets.pageInfo?.totalPages || 1;
    if (sets.nodes.some((n) => (n.slots || []).some((sl) => sl?.entrant))) return true;
  }
  return false;
}

/** Inscrits d'un événement (toutes les pages) : sert à afficher « inscrit » dans le profil des joueurs liés. */
export async function getEventEntrants(eventId, token) {
  const out = [];
  for (let page = 1, total = 1; page <= total && page <= 30; page++) {
    const data = await gql(
      `query($id: ID!, $page: Int!) { event(id: $id) { entrants(query: { page: $page, perPage: 64 }) { pageInfo { totalPages }
         nodes { id name participants { gamerTag player { id gamerTag } user { id slug } } } } } }`,
      { id: eventId, page },
      token,
    );
    const e = data?.event?.entrants;
    if (!e) break;
    total = e.pageInfo?.totalPages || 1;
    for (const n of e.nodes || []) {
      const p = n.participants?.[0] || {};
      const playerId = p.player?.id ? String(p.player.id) : null;
      if (!playerId) continue;
      out.push({ key: `player:${playerId}`, name: p.player?.gamerTag || p.gamerTag || n.name, startggUserId: p.user?.id ? String(p.user.id) : null });
    }
  }
  return out;
}

/**
 * Tous les tournois dont un utilisateur start.gg est propriétaire ou administrateur
 * (passés et à venir). start.gg ne renvoie ici que les tournois publiés et référencés
 * dans sa recherche : un tournoi non répertorié s'importe par son lien.
 */
export async function getTournamentsByOwner(userId, token, { perPage = 25, maxPages = 4 } = {}) {
  const byId = new Map();
  for (let page = 1, total = 1; page <= total && page <= maxPages; page++) {
    const data = await gql(
      `query($owner: ID!, $page: Int!, $perPage: Int!) { tournaments(query: { page: $page, perPage: $perPage, sortBy: "startAt desc", filter: { ownerId: $owner } }) {
         pageInfo { totalPages } nodes { ${BASE_FIELDS} } } }`,
      { owner: userId, page, perPage },
      token,
    );
    total = data?.tournaments?.pageInfo?.totalPages || 1;
    for (const t of data?.tournaments?.nodes || []) byId.set(String(t.id), t);
  }
  // Tournois où il est seulement administrateur (co-organisation)
  try {
    const data = await gql(
      `query($id: ID!, $perPage: Int!) { user(id: $id) { tournaments(query: { page: 1, perPage: $perPage, filter: { tournamentView: "admin" } }) { nodes { ${BASE_FIELDS} } } } }`,
      { id: userId, perPage },
      token,
    );
    for (const t of data?.user?.tournaments?.nodes || []) byId.set(String(t.id), t);
  } catch {
    /* vue « admin » refusée : on garde les tournois dont il est propriétaire */
  }
  return [...byId.values()].map(normalizeTournament);
}

/** Compte connecté + tournois qu'il administre. */
export async function getCurrentUser(token, { withTournaments = false } = {}) {
  const data = await gql(
    `query { currentUser { id slug location { country } player { id gamerTag }
      ${withTournaments ? `tournaments(query: { perPage: 40, page: 1, filter: { tournamentView: "admin" } }) { nodes { ${BASE_FIELDS} } }` : ''} } }`,
    {},
    token,
  );
  const u = data?.currentUser;
  if (!u) throw new HttpError(502, 'Compte start.gg introuvable.');
  return {
    userId: String(u.id),
    slug: u.slug,
    playerId: u.player?.id ? String(u.player.id) : null,
    gamerTag: u.player?.gamerTag || null,
    country: u.location?.country || null,
    tournaments: (u.tournaments?.nodes || []).map(normalizeTournament),
  };
}

/**
 * Toutes les participations d'un joueur sur start.gg (événements joués), avec sa place finale.
 * Pagination limitée pour rester sous les quotas de l'API.
 */
export async function getUserEvents(slug, token, { perPage = 40, maxPages = 6 } = {}) {
  const u = await gql('query($slug: String!) { user(slug: $slug) { id } }', { slug }, token);
  if (!u?.user) throw new HttpError(404, 'Profil start.gg introuvable.');
  const out = [];
  for (let page = 1, total = 1; page <= total && page <= maxPages; page++) {
    const data = await gql(
      `query($slug: String!, $uid: ID!, $page: Int!, $perPage: Int!) { user(slug: $slug) {
         events(query: { page: $page, perPage: $perPage }) { pageInfo { totalPages }
           nodes { id name slug state startAt numEntrants isOnline videogame { displayName name }
             tournament { name slug city images { url type } }
             userEntrant(userId: $uid) { standing { placement } } } } } }`,
      { slug, uid: u.user.id, page, perPage },
      token,
    );
    const ev = data?.user?.events;
    if (!ev) break;
    total = ev.pageInfo?.totalPages || 1;
    for (const e of ev.nodes || []) {
      const imgs = e.tournament?.images || [];
      const image = imgs.find((i) => i.type === 'profile') || imgs.find((i) => i.type === 'banner');
      const game = e.videogame?.displayName || e.videogame?.name || null;
      out.push({
        id: String(e.id),
        name: e.name,
        url: e.slug ? `https://www.start.gg/${e.slug}` : null,
        startsAt: sec(e.startAt),
        state: e.state,
        completed: e.state === 'COMPLETED',
        entrants: e.numEntrants ?? null,
        online: Boolean(e.isOnline),
        game,
        isTekken: /tekken/i.test(game || ''),
        tournament: { name: e.tournament?.name || e.name, slug: e.tournament?.slug || null, city: e.tournament?.city || null, image: image?.url || null },
        placement: e.userEntrant?.standing?.placement ?? null,
      });
    }
  }
  return out;
}

/** Bio publique d'un profil (sert à vérifier le code de liaison). */
export async function getUserBio(slug, token) {
  const data = await gql(`query($slug: String!) { user(slug: $slug) { id bio player { id } } }`, { slug }, token);
  if (!data?.user) throw new HttpError(404, 'Profil start.gg introuvable.');
  return { bio: data.user.bio || '', playerId: data.user.player?.id ? String(data.user.player.id) : null };
}

export async function getUserBySlug(slug, token) {
  const data = await gql(`query($slug: String!) { user(slug: $slug) { id slug location { country } player { id gamerTag } } }`, { slug }, token);
  if (!data?.user) throw new HttpError(404, 'Profil start.gg introuvable.');
  return {
    userId: String(data.user.id),
    playerId: data.user.player?.id ? String(data.user.player.id) : null,
    gamerTag: data.user.player?.gamerTag,
    country: data.user.location?.country || null,
  };
}

// ---------- OAuth ----------

export const OAUTH_SCOPES = 'user.identity user.email tournament.manager';

export function authorizeUrl(state, redirectUri) {
  const q = new URLSearchParams({ response_type: 'code', client_id: cfg().clientId, scope: OAUTH_SCOPES, redirect_uri: redirectUri, state });
  return `${cfg().authorizeUrl}?${q}`;
}

async function tokenRequest(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, client_id: cfg().clientId, client_secret: cfg().clientSecret, scope: OAUTH_SCOPES }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new HttpError(502, `Connexion start.gg refusée : ${body.error_description || body.error || res.status}`);
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || null,
    expiresAt: body.expires_in ? new Date(Date.now() + body.expires_in * 1000) : null,
  };
}

export const exchangeCode = (code, redirectUri) => tokenRequest(cfg().tokenUrl, { grant_type: 'authorization_code', code, redirect_uri: redirectUri });
export const refreshToken = (refresh, redirectUri) => tokenRequest(cfg().refreshUrl, { grant_type: 'refresh_token', refresh_token: refresh, redirect_uri: redirectUri });
