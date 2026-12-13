// Import et synchronisation automatique des tournois start.gg / Challonge.
import { announceNewTournament } from './announce.js';
import { createJob } from './notifier.js';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { query, one, tx } from '../db.js';
import { HttpError, badRequest, conflict } from '../utils/errors.js';
import { audit, randomToken, slugify } from '../utils/misc.js';
import { toSqlDate } from '../utils/time.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import * as startgg from '../integrations/startgg.js';
import * as challonge from '../integrations/challonge.js';
import { ensureDefaultReminders, syncReminderJobs } from './reminders.js';
import { applyTournamentPoints } from './ranking.js';
import { withPersonalResults } from './resultsNotify.js';
import { setPlayerCountry } from './countries.js';
import { linkTournamentToAnnualSeason } from './seasons.js';
import { getSetting } from './settings.js';

export const PROVIDER_LABEL = { startgg: 'start.gg', challonge: 'Challonge' };
const SYSTEM = { user: null, ip: null };

export function detectProvider(url) {
  if (startgg.parseStartggUrl(url)) return 'startgg';
  if (challonge.parseChallongeUrl(url)) return 'challonge';
  return null;
}

// ---------------------------------------------------------------------------
// Comptes liés
// ---------------------------------------------------------------------------

export const getAccount = (userId, provider) => one('SELECT * FROM external_accounts WHERE user_id = ? AND provider = ?', [userId, provider]);

export function redirectUri() {
  return `${config.appUrl}/api/integrations/startgg/callback`;
}

/** Jeton start.gg de l'utilisateur (rafraîchi si besoin), ou null. */
export async function startggTokenFor(userId) {
  if (!userId) return null;
  const acc = await getAccount(userId, 'startgg');
  if (!acc?.access_token) return null;
  if (acc.token_expires_at && new Date(acc.token_expires_at).getTime() < Date.now() + 5 * 60 * 1000 && acc.refresh_token) {
    try {
      const t = await startgg.refreshToken(decrypt(acc.refresh_token), redirectUri());
      await query('UPDATE external_accounts SET access_token = ?, refresh_token = COALESCE(?, refresh_token), token_expires_at = ? WHERE id = ?', [
        encrypt(t.accessToken), t.refreshToken ? encrypt(t.refreshToken) : null, toSqlDate(t.expiresAt), acc.id,
      ]);
      return t.accessToken;
    } catch {
      return null;
    }
  }
  return decrypt(acc.access_token);
}

export async function challongeKeyFor(userId) {
  if (!userId) return null;
  const acc = await getAccount(userId, 'challonge');
  return acc?.api_key ? decrypt(acc.api_key) : null;
}

export async function saveStartggAccount(userId, tokens, me) {
  await query(
    `INSERT INTO external_accounts (user_id, provider, external_user_id, external_player_id, slug, display_name, access_token, refresh_token, token_expires_at)
     VALUES (?, 'startgg', ?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE external_user_id = VALUES(external_user_id), external_player_id = VALUES(external_player_id), slug = VALUES(slug),
       display_name = VALUES(display_name), access_token = VALUES(access_token), refresh_token = VALUES(refresh_token), token_expires_at = VALUES(token_expires_at)`,
    [userId, me.userId, me.playerId, me.slug, me.gamerTag, encrypt(tokens.accessToken), encrypt(tokens.refreshToken), toSqlDate(tokens.expiresAt)],
  );
  if (me.country !== undefined) await setPlayerCountry(userId, me.country);
}

// ---------------------------------------------------------------------------
// Joueurs importés (profils « non réclamés ») et fusion
// ---------------------------------------------------------------------------

async function uniqueGamertag(name) {
  const base = String(name || 'Joueur').replace(/[^\p{L}\p{N} _.\-|]/gu, '').trim().slice(0, 34) || 'Joueur';
  let tag = base;
  for (let i = 2; await one('SELECT user_id FROM profiles WHERE gamertag = ?', [tag]); i++) tag = `${base} (${i})`;
  return tag;
}

async function createImportedPlayer(provider, standing) {
  const gamertag = await uniqueGamertag(standing.name);
  const hash = await bcrypt.hash(randomToken(24), 4); // mot de passe inutilisable : le compte ne peut pas se connecter
  const r = await query("INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'player', 'unclaimed')", [
    `importe-${provider}-${randomToken(9)}@import.invalid`,
    hash,
  ]);
  await query('INSERT INTO profiles (user_id, gamertag, notification_prefs) VALUES (?,?,?)', [
    r.insertId, gamertag, JSON.stringify({ reminders: true, announcements: true, changes: true }),
  ]);
  return r.insertId;
}

/** Trouve (ou crée) l'utilisateur correspondant à un joueur d'un classement importé. */
export async function resolvePlayer(provider, standing) {
  const id = await one('SELECT user_id FROM external_identities WHERE provider = ? AND external_key = ?', [provider, standing.key]);
  if (id) return id.user_id;
  let userId = null;
  // Joueur ayant déjà lié son compte start.gg (identité prouvée par OAuth)
  if (provider === 'startgg' && standing.key.startsWith('player:')) {
    const acc = await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ?", [standing.key.slice(7)]);
    userId = acc?.user_id || null;
  }
  if (!userId) userId = await createImportedPlayer(provider, standing);
  await query('INSERT IGNORE INTO external_identities (provider, external_key, display_name, user_id) VALUES (?,?,?,?)', [
    provider, standing.key, standing.name.slice(0, 120), userId,
  ]);
  const row = await one('SELECT user_id FROM external_identities WHERE provider = ? AND external_key = ?', [provider, standing.key]);
  return row.user_id;
}

/** Rattache toutes les données d'un profil importé au compte réel du joueur, puis supprime le profil importé. */
export async function mergeImportedPlayer(ghostId, realId, req = SYSTEM) {
  if (ghostId === realId) return;
  const ghost = await one('SELECT id, status FROM users WHERE id = ?', [ghostId]);
  if (!ghost || ghost.status !== 'unclaimed') throw badRequest("Ce profil n'est pas un profil importé.");
  await tx(async (conn) => {
    for (const table of ['registrations', 'attendance', 'tournament_results']) {
      // en cas de doublon sur un même tournoi, la donnée du compte réel est conservée
      await conn.query(
        `DELETE g FROM ${table} g JOIN ${table} r ON r.tournament_id = g.tournament_id AND r.user_id = ? WHERE g.user_id = ?`,
        [realId, ghostId],
      );
      await conn.query(`UPDATE ${table} SET user_id = ? WHERE user_id = ?`, [realId, ghostId]);
    }
    await conn.query('UPDATE ranking_points SET user_id = ? WHERE user_id = ?', [realId, ghostId]);
    await conn.query('UPDATE external_identities SET user_id = ? WHERE user_id = ?', [realId, ghostId]);
    // Pays start.gg connu sur le profil importé : conservé si le compte réel n'en a pas encore
    await conn.query(
      `UPDATE profiles r JOIN profiles g ON g.user_id = ?
          SET r.country = g.country, r.country_checked_at = g.country_checked_at
        WHERE r.user_id = ? AND r.country IS NULL AND g.country IS NOT NULL`,
      [ghostId, realId],
    );
    await conn.query('DELETE FROM users WHERE id = ?', [ghostId]);
  });
  await audit(req, 'player.merged', 'user', realId, { imported_profile: ghostId });
}

/**
 * Valide une demande de liaison (par un admin, ou automatiquement via le code dans la bio start.gg) :
 * fusionne un éventuel profil importé, puis mémorise le lien pour les inscriptions / résultats futurs.
 */
export async function approveClaim(c, req, method) {
  // Organisateur : le profil start.gg sert seulement à retrouver les tournois qu'il organise (passés et à venir).
  // Aucun résultat, inscription ou point de joueur n'est rattaché à son compte.
  const claimant = await one('SELECT role FROM users WHERE id = ?', [c.user_id]);
  if (claimant?.role === 'organizer') {
    if (c.provider !== 'startgg' || !c.external_key.startsWith('player:')) throw conflict('Un organisateur ne peut lier que son compte start.gg.');
    const other = await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ? AND user_id <> ?", [c.external_key.slice(7), c.user_id]);
    if (other) throw conflict('Ce profil start.gg est déjà relié à un autre compte.');
    const slug = /start\.gg\/(user\/[a-z0-9]+)/i.exec(c.profile_ref || '')?.[1] || null;
    await query(
      `INSERT INTO external_accounts (user_id, provider, external_user_id, external_player_id, slug, display_name) VALUES (?, 'startgg', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE external_user_id = COALESCE(VALUES(external_user_id), external_user_id), external_player_id = VALUES(external_player_id),
         slug = COALESCE(VALUES(slug), slug), display_name = COALESCE(VALUES(display_name), display_name)`,
      [c.user_id, c.startgg_user_id || null, c.external_key.slice(7), slug, c.gamertag || slug],
    );
    await query("UPDATE identity_claims SET status = 'approved', method = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?", [method, req?.user?.id || null, c.id]);
    await query("UPDATE identity_claims SET status = 'rejected' WHERE user_id = ? AND provider = ? AND status = 'pending' AND id <> ?", [c.user_id, c.provider, c.id]);
    await audit(req, `organizer.startgg_linked_${method}`, 'identity_claim', c.id, { external_key: c.external_key });
    return;
  }
  const owner = await one('SELECT i.user_id, u.status FROM external_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.external_key = ?', [
    c.provider,
    c.external_key,
  ]);
  if (owner && owner.user_id !== c.user_id && owner.status !== 'unclaimed') throw conflict('Ce profil est déjà lié à un autre compte.');
  // Résultats déjà importés sous un profil automatique → rattachés au compte du joueur
  if (owner && owner.status === 'unclaimed') await mergeImportedPlayer(owner.user_id, c.user_id, req);
  await query(
    'INSERT INTO external_identities (provider, external_key, display_name, user_id) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)',
    [c.provider, c.external_key, c.profile_ref?.slice(0, 120) || null, c.user_id],
  );
  if (c.provider === 'startgg' && c.external_key.startsWith('player:')) {
    const slug = /start\.gg\/(user\/[a-z0-9]+)/i.exec(c.profile_ref || '')?.[1] || null;
    await query(
      `INSERT INTO external_accounts (user_id, provider, external_user_id, external_player_id, slug, display_name) VALUES (?, 'startgg', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE external_user_id = COALESCE(VALUES(external_user_id), external_user_id), external_player_id = VALUES(external_player_id),
         slug = COALESCE(VALUES(slug), slug), display_name = COALESCE(VALUES(display_name), display_name)`,
      [c.user_id, c.startgg_user_id || null, c.external_key.slice(7), slug, c.gamertag || slug],
    );
    if (c.country !== undefined) await setPlayerCountry(c.user_id, c.country);
  }
  await query("UPDATE identity_claims SET status = 'approved', method = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?", [
    method,
    req?.user?.id || null,
    c.id,
  ]);
  // Les autres demandes en attente du même joueur pour la même plateforme deviennent inutiles
  await query("UPDATE identity_claims SET status = 'rejected' WHERE user_id = ? AND provider = ? AND status = 'pending' AND id <> ?", [c.user_id, c.provider, c.id]);
  await audit(req, `player.claim_approved_${method}`, 'identity_claim', c.id, { external_key: c.external_key });
}

/** Après liaison OAuth start.gg : récupère automatiquement les résultats importés du joueur. */
export async function claimByStartggPlayer(userId, playerId, req) {
  if (!playerId) return 0;
  const id = await one("SELECT user_id FROM external_identities WHERE provider = 'startgg' AND external_key = ?", [`player:${playerId}`]);
  if (!id) {
    await query("INSERT IGNORE INTO external_identities (provider, external_key, user_id) VALUES ('startgg', ?, ?)", [`player:${playerId}`, userId]);
    return 0;
  }
  if (id.user_id === userId) return 0;
  const owner = await one('SELECT status FROM users WHERE id = ?', [id.user_id]);
  if (owner?.status !== 'unclaimed') throw conflict('Ce profil start.gg est déjà rattaché à un autre compte. Contacte un administrateur.');
  await mergeImportedPlayer(id.user_id, userId, req);
  return 1;
}

// ---------------------------------------------------------------------------
// Récupération des données distantes
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Contrôle de propriété : seul le vrai organisateur d'un tournoi peut l'importer
// ---------------------------------------------------------------------------

const maskEmail = (e) => String(e).replace(/^(.)[^@]*(@.*)$/, '$1•••$2');

/**
 * Autorisé si :
 *  - l'utilisateur est administrateur de la plateforme ;
 *  - start.gg : son e-mail de compte = e-mail de contact du tournoi, ou son compte start.gg
 *    relié (OAuth) est propriétaire / admin du tournoi ;
 *  - Challonge : le tournoi appartient au compte Challonge relié par l'organisateur.
 */
export async function checkOwnership(user, provider, remote) {
  if (user.role === 'admin') return { allowed: true, via: 'admin', message: 'Administrateur de la plateforme.' };
  const me = await one('SELECT email FROM users WHERE id = ?', [user.id]);
  if (provider === 'startgg') {
    const c = remote.contact;
    if (c?.type === 'email' && c.value.toLowerCase() === String(me.email).toLowerCase()) {
      return { allowed: true, via: 'email', message: "Ton e-mail correspond à l'e-mail de contact du tournoi sur start.gg." };
    }
    const acc = await one("SELECT external_user_id FROM external_accounts WHERE user_id = ? AND provider = 'startgg'", [user.id]);
    if (acc?.external_user_id && remote.ownerIds?.includes(String(acc.external_user_id))) {
      return { allowed: true, via: 'startgg_account', message: 'Ton compte start.gg relié est administrateur de ce tournoi.' };
    }
    return {
      allowed: false,
      message:
        c?.type === 'email'
          ? `Seul l'organisateur de ce tournoi peut l'importer : l'e-mail de contact sur start.gg (${maskEmail(c.value)}) ne correspond pas à l'e-mail de ton compte. Utilise le compte créé avec cette adresse, ou demande à l'administrateur de Tekken Côte d'Ivoire de l'importer pour toi.`
          : "Seul l'organisateur de ce tournoi peut l'importer. Sur start.gg, indique ton e-mail comme contact principal du tournoi (Settings → Contact), avec la même adresse que ton compte ici, ou demande à l'administrateur de l'importer pour toi.",
    };
  }
  // Challonge : l'API n'expose pas l'e-mail du créateur ; la preuve est la clé API de son compte
  const key = await challongeKeyFor(user.id);
  if (key) {
    try {
      const mine = await challonge.listMyTournaments(key);
      if (mine.some((t) => t.id === remote.id)) return { allowed: true, via: 'challonge_account', message: 'Ce tournoi appartient à ton compte Challonge relié.' };
    } catch {
      /* clé invalide : traité comme non propriétaire */
    }
  }
  return {
    allowed: false,
    message:
      "Seul l'organisateur de ce tournoi peut l'importer. Relie ta clé API Challonge (option ci-dessous) pour prouver que le tournoi t'appartient, ou demande à l'administrateur de l'importer pour toi.",
  };
}

async function fetchRemote(provider, ref, userId) {
  if (provider === 'startgg') {
    const token = (await startggTokenFor(userId)) || null;
    return startgg.getTournament(ref.tournamentSlug, token);
  }
  const key = (await challongeKeyFor(userId)) || null;
  return challonge.getTournament(ref.id, key);
}

function parse(url) {
  const provider = detectProvider(url);
  if (!provider) throw badRequest('Lien non reconnu. Colle un lien de tournoi start.gg ou Challonge.', { url: 'Lien non reconnu' });
  const ref = provider === 'startgg' ? startgg.parseStartggUrl(url) : challonge.parseChallongeUrl(url);
  return { provider, ref };
}

export async function previewFromUrl(url, user) {
  const { provider, ref } = parse(url);
  const remote = await fetchRemote(provider, ref, user.id);
  const imported = await query(
    'SELECT id, title, external_id FROM tournaments WHERE source = ? AND external_id IN (?)',
    [provider, remote.events.map((e) => e.id).concat('-')],
  );
  const suggested =
    remote.events.find((e) => ref.eventSlug && e.slug === ref.eventSlug) || remote.events.find((e) => e.isTekken) || remote.events[0] || null;
  const ownership = await checkOwnership(user, provider, remote);
  return {
    provider,
    ownership,
    // l'e-mail de contact et les identifiants du propriétaire ne sont pas renvoyés au navigateur
    tournament: { ...remote, participants: undefined, contact: undefined, ownerIds: undefined },
    suggested_event_id: suggested?.id || null,
    already_imported: imported.map((i) => ({ event_id: i.external_id, tournament_id: i.id, title: i.title })),
  };
}

async function uniqueSlug(title) {
  const base = slugify(title);
  let slug = base;
  for (let i = 2; await one('SELECT id FROM tournaments WHERE slug = ?', [slug]); i++) slug = `${base}-${i}`;
  return slug;
}

/** Crée un tournoi local à partir d'un tournoi (et d'un événement) start.gg / Challonge. */
export async function importTournament(user, { url, eventId }, req) {
  const { provider, ref } = parse(url);
  const remote = await fetchRemote(provider, ref, user.id);
  const ownership = await checkOwnership(user, provider, remote);
  if (!ownership.allowed) throw new HttpError(403, ownership.message);
  const event = remote.events.find((e) => e.id === String(eventId)) || (remote.events.length === 1 ? remote.events[0] : null);
  if (!event) throw badRequest('Choisis l’événement (le tableau) à importer.');
  return importRemoteEvent(user, provider, remote, event, { via: ownership.via, req });
}

/**
 * Crée le tournoi local d'un événement distant déjà récupéré (import par lien ou découverte
 * automatique). Les nouveaux tournois à venir sont ensuite annoncés à tous les gamers.
 */
export async function importRemoteEvent(user, provider, remote, event, { via = 'auto', req = SYSTEM, auto = false, organizerName = null } = {}) {
  if (await one('SELECT id FROM tournaments WHERE source = ? AND external_id = ?', [provider, event.id])) {
    throw conflict('Ce tournoi a déjà été importé.');
  }
  const startsAt = event.startsAt || remote.startsAt || new Date();
  const deadline = remote.registrationClosesAt || null;
  const status = event.completed ? 'completed' : registrationsClosed(startsAt, deadline) ? 'closed' : 'open';
  const title = remote.events.length > 1 && !remote.name.toLowerCase().includes(event.name.toLowerCase()) ? `${remote.name} – ${event.name}` : remote.name;
  const profile = await one('SELECT gamertag, organization_name FROM profiles WHERE user_id = ?', [user.id]);

  const f = {
    slug: await uniqueSlug(title),
    title: title.slice(0, 160),
    subtitle: `Tournoi ${PROVIDER_LABEL[provider]}${event.game ? ` · ${event.game}` : ''}`.slice(0, 200),
    description: `Tournoi géré sur ${PROVIDER_LABEL[provider]}. Les inscriptions et le tableau se font sur ${PROVIDER_LABEL[provider]} ; les résultats sont récupérés automatiquement à la fin du tournoi.`,
    game_version: event.game ? event.game.slice(0, 60) : null,
    poster_url: remote.image,
    starts_at: toSqlDate(startsAt),
    ends_at: toSqlDate(remote.endsAt && remote.endsAt > startsAt ? remote.endsAt : null),
    registration_deadline: toSqlDate(deadline),
    venue: remote.venue,
    address: remote.address,
    organizer_name: (organizerName || profile?.organization_name || profile?.gamertag || '').slice(0, 120) || null,
    external_link: remote.url,
    status,
    source: provider,
    external_id: event.id,
    external_slug: provider === 'startgg' ? remote.slug : remote.slug,
    external_url: provider === 'startgg' && event.slug ? `https://www.start.gg/${event.slug}` : remote.url,
    external_entrants: event.entrants ?? remote.entrants,
    last_synced_at: toSqlDate(new Date()),
    allow_unregister: 0,
    created_by: user.id,
    auto_imported: auto ? 1 : 0,
  };
  const cols = Object.keys(f);
  let id;
  try {
    const r = await query(`INSERT INTO tournaments (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, Object.values(f));
    id = r.insertId;
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw conflict('Ce tournoi a déjà été importé.');
    throw e;
  }
  await query('INSERT IGNORE INTO tournament_staff (tournament_id, user_id, added_by) VALUES (?,?,?)', [id, user.id, user.id]);
  await ensureDefaultReminders(id);
  await linkTournamentToAnnualSeason(id);
  await syncReminderJobs(id, user.id);
  await audit(req, auto ? 'tournament.auto_imported' : 'tournament.imported', 'tournament', id, { provider, url: f.external_url, ownership: via });
  // Tournoi à venir, inscriptions ouvertes : « Nouveau tournoi » envoyé tout de suite aux gamers
  if (status === 'open') {
    await announceNewTournament(id).catch((e) => console.error('[annonces]', e.message));
  }
  // Première synchronisation : inscrits déjà connus (joueurs liés) ou classement final si terminé
  let results = null;
  try {
    results = await syncTournament(id);
  } catch (e) {
    if (event.completed && !auto) throw e;
  }
  return { id, results };
}

/** Inscriptions closes : date limite start.gg dépassée, ou tournoi déjà commencé. */
export function registrationsClosed(startsAt, deadline, now = Date.now()) {
  if (deadline && new Date(deadline).getTime() <= now) return true;
  return Boolean(startsAt && new Date(startsAt).getTime() <= now);
}

/**
 * Rapproche les inscrits start.gg des comptes de l'application : un joueur qui a lié son profil
 * start.gg voit automatiquement le tournoi dans « Mes inscriptions ».
 * Aucun profil importé n'est créé ici (seulement à l'import du classement final).
 */
async function syncEntrants(t, entrants) {
  if (!entrants) return null;
  const matched = new Set();
  for (const e of entrants) {
    const ident = await one(
      "SELECT i.user_id FROM external_identities i JOIN users u ON u.id = i.user_id AND u.status = 'active' WHERE i.provider = ? AND i.external_key = ?",
      [t.source, e.key],
    );
    let userId = ident?.user_id;
    if (!userId && e.key.startsWith('player:')) {
      const acc = await one(
        "SELECT a.user_id FROM external_accounts a JOIN users u ON u.id = a.user_id AND u.status = 'active' WHERE a.provider = 'startgg' AND a.external_player_id = ?",
        [e.key.slice(7)],
      );
      userId = acc?.user_id;
    }
    if (!userId || matched.has(userId)) continue;
    matched.add(userId);
    await query(
      `INSERT INTO registrations (tournament_id, user_id, status, form_data, rules_accepted_at) VALUES (?,?, 'confirmed', ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE status = 'confirmed', cancelled_at = NULL, form_data = VALUES(form_data)`,
      [t.id, userId, JSON.stringify({ source: t.source, gamertag: e.name })],
    );
  }
  // Désinscrit sur start.gg depuis la dernière synchro → inscription annulée ici aussi
  const current = await query(
    "SELECT id, user_id FROM registrations WHERE tournament_id = ? AND status = 'confirmed' AND JSON_UNQUOTE(JSON_EXTRACT(form_data, '$.source')) = ?",
    [t.id, t.source],
  );
  for (const r of current) {
    if (!matched.has(r.user_id)) await query("UPDATE registrations SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP() WHERE id = ?", [r.id]);
  }
  return matched.size;
}

// ---------------------------------------------------------------------------
// Synchronisation (planificateur + bouton « Synchroniser »)
// ---------------------------------------------------------------------------

/** Utilisateur déjà connu pour un joueur importé (sans créer de profil). */
async function findPlayer(provider, standing) {
  const id = await one('SELECT user_id FROM external_identities WHERE provider = ? AND external_key = ?', [provider, standing.key]);
  if (id) return id.user_id;
  if (provider === 'startgg' && standing.key.startsWith('player:')) {
    const acc = await one("SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ?", [standing.key.slice(7)]);
    if (acc) return acc.user_id;
  }
  return null;
}

/**
 * Enregistre le classement final importé.
 * Règle : seuls les joueurs qui ont RÉELLEMENT joué (au moins un match non DQ) sont classés, marqués
 * présents et donc éligibles aux points. Un joueur DQ sans avoir joué est marqué absent, sans résultat.
 * (standing.played === undefined : vérification impossible, par ex. Challonge → comportement inchangé)
 */
async function importResults(t, standings, provider, { republish = false } = {}) {
  if (!standings.length) return { imported: 0 };
  const label = PROVIDER_LABEL[provider];
  const rows = [];
  const absent = [];
  for (const s of standings) {
    if (s.played === false) {
      const uid = await findPlayer(provider, s);
      absent.push({ userId: uid, name: s.name, placement: s.placement });
    } else {
      rows.push({ userId: await resolvePlayer(provider, s), placement: s.placement, country: s.country });
    }
  }
  await tx(async (conn) => {
    await conn.query('DELETE FROM tournament_results WHERE tournament_id = ?', [t.id]);
    for (const r of rows) {
      await conn.query(
        `INSERT INTO registrations (tournament_id, user_id, status, form_data, rules_accepted_at) VALUES (?,?, 'confirmed', ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE status = 'confirmed', cancelled_at = NULL`,
        [t.id, r.userId, JSON.stringify({ source: provider })],
      );
      // A joué au moins un match sur start.gg / Challonge = présence effective au tournoi
      await conn.query(
        `INSERT INTO attendance (tournament_id, user_id, status, validated_by, validated_at, note) VALUES (?,?, 'present', NULL, UTC_TIMESTAMP(), ?)
         ON DUPLICATE KEY UPDATE status = 'present', note = VALUES(note)`,
        [t.id, r.userId, `A joué sur ${label}`],
      );
      await conn.query('INSERT IGNORE INTO tournament_results (tournament_id, user_id, position) VALUES (?,?,?)', [t.id, r.userId, r.placement]);
    }
    // Inscrit mais disqualifié sans jouer : absent, aucun résultat, aucun point
    for (const a of absent) {
      if (!a.userId) continue;
      await conn.query(
        `INSERT INTO attendance (tournament_id, user_id, status, validated_by, validated_at, note) VALUES (?,?, 'absent', NULL, UTC_TIMESTAMP(), ?)
         ON DUPLICATE KEY UPDATE status = 'absent', note = VALUES(note)`,
        [t.id, a.userId, `DQ sur ${label} sans avoir joué`],
      );
    }
    await conn.query(
      "UPDATE tournaments SET status = 'completed', results_imported_at = UTC_TIMESTAMP() WHERE id = ?",
      [t.id],
    );
  });
  await syncReminderJobs(t.id);
  // Pays start.gg de chaque joueur : seuls les joueurs de Côte d'Ivoire figurent dans les classements
  if (provider === 'startgg') {
    for (const r of rows) await setPlayerCountry(r.userId, r.country);
  }
  const settings = await getSetting('integrations');
  let points = null;
  if (republish || settings?.auto_publish_imported_results !== false) {
    await query('UPDATE tournaments SET results_published_at = COALESCE(results_published_at, UTC_TIMESTAMP()) WHERE id = ?', [t.id]);
    await linkTournamentToAnnualSeason(t.id);
    // Points + message personnel à chaque joueur classé (une seule fois par tournoi, tournois récents)
    points = await withPersonalResults(t.id, () => applyTournamentPoints(t.id, null));
  }
  await audit(SYSTEM, 'results.imported', 'tournament', t.id, {
    provider,
    players: rows.length,
    dq_without_playing: absent.length,
    dq_names: absent.slice(0, 40).map((a) => a.name),
    published: Boolean(points),
    points,
  });
  return { imported: rows.length, dq: absent.length, published: Boolean(points) };
}

/** Classement final start.gg annoté : played = a joué au moins un match (undefined si invérifiable). */
async function startggStandingsWithPlay(eventId, token) {
  const s = await startgg.getEventStandings(eventId, token);
  const p = await startgg.getEventPlayedPlayers(eventId, token);
  // Aucun set enregistré (bracket tenu hors start.gg) : impossible de vérifier, on garde tout le monde
  if (!p.sets) return { ...s, verified: false };
  return { ...s, verified: true, standings: s.standings.map((x) => ({ ...x, played: p.played.has(x.key) })) };
}

/**
 * Revérifie un tournoi start.gg déjà importé avec la règle « a réellement joué » :
 * résultats, présences et points recalculés. Les tournois saisis à la main ne sont pas concernés.
 */
export async function recheckImportedResults(tournamentId) {
  const t = await one('SELECT * FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t || t.source !== 'startgg') throw badRequest("Ce tournoi n'est pas un tournoi start.gg.");
  if (!t.results_imported_at) throw badRequest("Le classement de ce tournoi n'a pas encore été importé.");
  const token = await startggTokenFor(t.created_by);
  const s = await startggStandingsWithPlay(t.external_id, token);
  if (!s.completed) throw badRequest("Ce tournoi n'est pas terminé sur start.gg.");
  const r = await importResults(t, s.standings, 'startgg', { republish: Boolean(t.results_published_at) });
  return { ...r, verified: s.verified };
}

/** Met à jour un tournoi importé ; importe le classement final dès que le tournoi est terminé. */
export async function syncTournament(tournamentId) {
  const t = await one('SELECT * FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t || t.source === 'manual') throw badRequest("Ce tournoi n'est pas lié à start.gg ou Challonge.");
  try {
    let event;
    let standings = null;
    let entrants = null;
    let deadline = t.registration_deadline;
    let streamsJson = null;
    if (t.source === 'startgg') {
      const token = await startggTokenFor(t.created_by);
      const remote = await startgg.getTournament(t.external_slug, token);
      event = remote.events.find((e) => e.id === t.external_id);
      if (!event) throw new HttpError(404, "L'événement n'existe plus sur start.gg.");
      deadline = remote.registrationClosesAt;
      streamsJson = JSON.stringify(startgg.normalizeStreams(remote.streams));
      if (event.completed && !t.results_imported_at && !t.results_published_at) {
        const s = await startggStandingsWithPlay(t.external_id, token);
        standings = s.standings;
      } else if (!event.completed) {
        entrants = await startgg.getEventEntrants(t.external_id, token);
      }
      event = { ...event, startsAt: event.startsAt || remote.startsAt };
    } else {
      const remote = await challonge.getTournament(t.external_slug, await challongeKeyFor(t.created_by));
      event = { ...remote.events[0], startsAt: remote.startsAt };
      if (remote.completed && !t.results_imported_at && !t.results_published_at) standings = challonge.standingsFrom(remote);
    }
    const newStart = event.startsAt ? toSqlDate(event.startsAt) : null;
    const dateChanged = newStart && toSqlDate(t.starts_at) !== newStart;
    await query(
      `UPDATE tournaments SET starts_at = COALESCE(?, starts_at), registration_deadline = ?, external_entrants = ?,
              last_synced_at = UTC_TIMESTAMP(), sync_error = NULL, streams = COALESCE(?, streams) WHERE id = ?`,
      [newStart, toSqlDate(deadline), event.entrants ?? t.external_entrants, streamsJson, t.id],
    );
    // Date limite dépassée (ou tournoi commencé) : inscriptions closes automatiquement
    let closed = false;
    if (t.status === 'open' && !event.completed && registrationsClosed(event.startsAt || t.starts_at, deadline)) {
      await query("UPDATE tournaments SET status = 'closed' WHERE id = ? AND status = 'open'", [t.id]);
      await audit(SYSTEM, 'tournament.status_changed', 'tournament', t.id, { from: 'open', to: 'closed', reason: `Clôture des inscriptions sur ${PROVIDER_LABEL[t.source]}` });
      closed = true;
    }
    if (dateChanged || closed) await syncReminderJobs(t.id);
    const linked = await syncEntrants(t, entrants);
    const bracket =
      t.source === 'startgg' && !event.completed
        ? await notifyBracketPublished(t).catch((e) => {
            console.error('[bracket]', t.title, ':', e.message);
            return false;
          })
        : false;
    let results = null;
    if (standings) results = await importResults(t, standings, t.source);
    return {
      ok: true,
      completed: Boolean(event.completed),
      entrants: event.entrants ?? null,
      linked_players: linked,
      registrations_closed: closed || registrationsClosed(event.startsAt || t.starts_at, deadline),
      date_changed: Boolean(dateChanged),
      bracket_notified: bracket,
      results,
    };
  } catch (err) {
    await query('UPDATE tournaments SET sync_error = ?, last_synced_at = UTC_TIMESTAMP() WHERE id = ?', [String(err.message).slice(0, 490), t.id]);
    throw err;
  }
}

/**
 * Bracket publié sur start.gg : notification « Bracket disponible » à tous les gamers, une
 * seule fois (clé bracket:<id>). Vérifié à chaque synchronisation (toutes les 15 min) pour les
 * tournois publiés qui commencent dans moins de 7 jours ou sont en cours.
 */
export async function notifyBracketPublished(t) {
  if (!['open', 'closed'].includes(t.status) || t.is_demo || t.visibility === 'private') return false;
  if (new Date(t.starts_at).getTime() > Date.now() + 7 * 86400000) return false;
  const key = `bracket:${t.id}`;
  if (await one('SELECT id FROM notification_jobs WHERE idempotency_key = ?', [key])) return false;
  if (!(await startgg.isBracketPublished(t.external_id, await startggTokenFor(t.created_by)))) return false;
  try {
    await createJob({
      tournamentId: t.id,
      kind: 'change',
      category: 'reminders',
      // Tous les gamers : les inscrits start.gg n'ont pas tous relié leur compte au site
      target: 'all_players',
      title: `Bracket disponible : ${t.title}`.slice(0, 120),
      body: 'Le bracket est en ligne : découvre les affiches du premier tour et l’heure des matchs.',
      url: `/tournois/${t.slug}`,
      key,
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return false;
    throw e;
  }
  await audit(SYSTEM, 'tournament.bracket_published', 'tournament', t.id, {});
  return true;
}

/** Passage automatique : tous les tournois importés encore en attente de résultats. */
export async function syncAll() {
  const rows = await query(
    `SELECT id FROM tournaments
      WHERE source <> 'manual' AND auto_sync = 1 AND status IN ('open','closed','completed')
        AND results_imported_at IS NULL AND results_published_at IS NULL
        AND starts_at < UTC_TIMESTAMP() + INTERVAL 120 DAY
      ORDER BY last_synced_at IS NOT NULL, last_synced_at LIMIT 30`,
  );
  const out = [];
  for (const { id } of rows) {
    try {
      out.push({ id, ...(await syncTournament(id)) });
    } catch (e) {
      out.push({ id, error: e.message });
    }
  }
  return out;
}
