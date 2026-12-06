// Découverte automatique des tournois des organisateurs.
// Un organisateur qui a relié son profil start.gg (ou sa clé Challonge) n'a plus besoin
// d'importer ses tournois : toutes les 15 minutes, ses tournois Tekken (passés et à venir)
// sont recherchés et publiés sur le site, puis annoncés aux gamers s'ils sont à venir.
import { query, one } from '../db.js';
import * as startgg from '../integrations/startgg.js';
import * as challonge from '../integrations/challonge.js';
import { decrypt } from '../utils/crypto.js';
import { importRemoteEvent, startggTokenFor } from './importer.js';
import { excludedIds } from './exclusions.js';

const DISCOVERY_EVERY_MINUTES = 15;

/** Identifiant utilisateur start.gg d'un compte lié par code de bio (complété si absent). */
async function startggUserId(acc) {
  if (acc.external_user_id) return acc.external_user_id;
  if (!acc.slug) return null;
  const u = await startgg.getUserBySlug(acc.slug);
  await query('UPDATE external_accounts SET external_user_id = ? WHERE id = ?', [u.userId, acc.id]);
  return u.userId;
}

/** Déjà importés, ou exclus par l'administrateur (tournoi mal détecté) : ignorés. */
async function alreadyImported(provider, eventIds) {
  if (!eventIds.length) return new Set();
  const rows = await query('SELECT external_id FROM tournaments WHERE source = ? AND external_id IN (?)', [provider, eventIds]);
  const done = new Set(rows.map((r) => String(r.external_id)));
  for (const id of await excludedIds(provider)) done.add(id);
  return done;
}

/** Seuls les tableaux Tekken sont publiés (s'il n'y en a aucun, le tournoi est ignoré). */
const tekkenEvents = (remote) => remote.events.filter((e) => e.isTekken);

async function discoverStartgg(user, acc) {
  const uid = await startggUserId(acc);
  if (!uid) return [];
  const token = (await startggTokenFor(user.id)) || null;
  const remotes = await startgg.getTournamentsByOwner(uid, token);
  const out = [];
  for (const remote of remotes) {
    const events = tekkenEvents(remote);
    const done = await alreadyImported('startgg', events.map((e) => e.id));
    for (const event of events) {
      if (done.has(event.id)) continue;
      try {
        const r = await importRemoteEvent(user, 'startgg', remote, event, { via: 'startgg_account', auto: true });
        out.push({ provider: 'startgg', id: r.id, title: remote.name });
      } catch (e) {
        if (e.status !== 409) out.push({ provider: 'startgg', title: remote.name, error: e.message });
      }
    }
  }
  return out;
}

async function discoverChallonge(user, acc) {
  const key = decrypt(acc.api_key);
  const mine = (await challonge.listMyTournaments(key)).filter((t) => t.events[0]?.isTekken);
  const done = await alreadyImported('challonge', mine.map((t) => t.id));
  const out = [];
  for (const t of mine) {
    if (done.has(t.id)) continue;
    try {
      const remote = await challonge.getTournament(t.id, key);
      const r = await importRemoteEvent(user, 'challonge', remote, remote.events[0], { via: 'challonge_account', auto: true });
      out.push({ provider: 'challonge', id: r.id, title: remote.name });
    } catch (e) {
      if (e.status !== 409) out.push({ provider: 'challonge', title: t.name, error: e.message });
    }
  }
  return out;
}

/** Recherche les tournois d'un organisateur sur ses comptes reliés. */
export async function discoverForUser(userId) {
  const user = await one("SELECT id, email, role FROM users WHERE id = ? AND status = 'active' AND role IN ('organizer','admin')", [userId]);
  if (!user) return { imported: [], skipped: true };
  const accounts = await query(
    `SELECT * FROM external_accounts WHERE user_id = ?
        AND ((provider = 'startgg' AND (external_user_id IS NOT NULL OR slug IS NOT NULL)) OR (provider = 'challonge' AND api_key IS NOT NULL))`,
    [userId],
  );
  const imported = [];
  for (const acc of accounts) {
    try {
      const found = acc.provider === 'startgg' ? await discoverStartgg(user, acc) : await discoverChallonge(user, acc);
      imported.push(...found);
      await query('UPDATE external_accounts SET discovered_at = UTC_TIMESTAMP(), discovery_error = NULL WHERE id = ?', [acc.id]);
    } catch (e) {
      await query('UPDATE external_accounts SET discovered_at = UTC_TIMESTAMP(), discovery_error = ? WHERE id = ?', [String(e.message).slice(0, 250), acc.id]);
    }
  }
  return { imported };
}

/** Passage périodique : tous les organisateurs ayant un compte relié. */
export async function discoverAll() {
  const rows = await query(
    `SELECT DISTINCT a.user_id FROM external_accounts a JOIN users u ON u.id = a.user_id
      WHERE u.status = 'active' AND u.role IN ('organizer','admin')
        AND ((a.provider = 'startgg' AND (a.external_user_id IS NOT NULL OR a.slug IS NOT NULL)) OR (a.provider = 'challonge' AND a.api_key IS NOT NULL))
        AND (a.discovered_at IS NULL OR a.discovered_at < UTC_TIMESTAMP() - INTERVAL ? MINUTE)`,
    [DISCOVERY_EVERY_MINUTES - 1],
  );
  const imported = [];
  for (const { user_id } of rows) imported.push(...(await discoverForUser(user_id)).imported);
  return imported;
}
