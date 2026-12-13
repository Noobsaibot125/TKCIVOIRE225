// Streams des tournois start.gg : chaînes, direct et notification « Le tournoi est en direct ».
//
// Règle anti-faux-départ : une chaîne « en ligne » ne suffit PAS. Les organisateurs testent souvent
// leur stream la veille ou avant le début. Le tournoi n'est « en direct » que si, EN PLUS :
//   - le tournoi est publié et pas terminé (statut open/closed, événement start.gg non COMPLETED) ;
//   - il a réellement commencé : l'organisateur a lancé le bracket (événement ACTIVE) OU l'heure
//     de début prévue est passée ;
//   - le début date de moins de 24 h.
// Le direct d'une chaîne qui n'a aucun rapport (autre événement, test) ne déclenche donc rien.
import { query, one, json } from '../db.js';
import * as startgg from '../integrations/startgg.js';

export const normalizeStreams = startgg.normalizeStreams;
import { createJob } from './notifier.js';
import { audit } from '../utils/misc.js';
import { startggTokenFor } from './importer.js';

const LIVE_MAX_AGE_MS = 24 * 3600 * 1000;
const SYSTEM = { user: null, ip: null };

/**
 * Le tournoi est-il réellement en cours (et pas seulement une chaîne allumée pour un test) ?
 * eventState : CREATED | ACTIVE | COMPLETED (état de l'événement start.gg).
 */
export function isLivePhase(t, eventState, now = Date.now()) {
  if (!['open', 'closed'].includes(t.status) || eventState === 'COMPLETED') return false;
  const start = new Date(t.starts_at).getTime();
  if (now - start > LIVE_MAX_AGE_MS) return false;
  return eventState === 'ACTIVE' || now >= start;
}

/** Une chaîne du tournoi diffuse-t-elle pendant que le tournoi est réellement en cours ? */
export function isLiveNow(t, streams, eventState, now = Date.now()) {
  return isLivePhase(t, eventState, now) && (streams || []).some((s) => s.online);
}

/** Notification unique « en direct » à tous les gamers (clé stream:<id>, jamais deux fois par tournoi). */
export async function notifyLive(t, streams) {
  const key = `stream:${t.id}`;
  if (await one('SELECT id FROM notification_jobs WHERE idempotency_key = ?', [key])) return false;
  const live = streams.find((s) => s.online) || streams[0];
  try {
    await createJob({
      tournamentId: t.id,
      kind: 'change',
      category: 'reminders',
      target: 'all_players',
      title: `🔴 En direct : ${t.title}`.slice(0, 120),
      body: `Le tournoi a commencé ! Suis-le en direct sur ${live.label} (${live.name}).`,
      url: `/tournois/${t.slug}`,
      key,
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return false;
    throw e;
  }
  await audit(SYSTEM, 'tournament.stream_live', 'tournament', t.id, { channel: live.name, source: live.source });
  return true;
}

/**
 * Passage de surveillance (toutes les 2 min) : tournois start.gg qui commencent dans l'heure ou
 * qui ont commencé il y a moins de 30 h. Met à jour les chaînes, le statut « en direct » et envoie
 * la notification une seule fois. Retourne { checked, live, notified }.
 */
export async function watchLiveStreams({ now = Date.now(), fetchRemote = null } = {}) {
  // Plus de direct : statut remis à zéro (tournoi terminé, annulé ou trop ancien)
  await query(
    `UPDATE tournaments SET live_since = NULL
      WHERE live_since IS NOT NULL AND (status NOT IN ('open','closed') OR starts_at < UTC_TIMESTAMP() - INTERVAL 30 HOUR)`,
  );
  const rows = await query(
    `SELECT * FROM tournaments
      WHERE source = 'startgg' AND status IN ('open','closed') AND is_demo = 0 AND external_slug IS NOT NULL
        AND starts_at <= UTC_TIMESTAMP() + INTERVAL 1 HOUR AND starts_at >= UTC_TIMESTAMP() - INTERVAL 30 HOUR`,
  );
  const stats = { checked: 0, live: 0, notified: 0 };
  for (const t of rows) {
    try {
      const remote = fetchRemote
        ? await fetchRemote(t)
        : await startgg.getTournament(t.external_slug, await startggTokenFor(t.created_by));
      const event = remote.events.find((e) => e.id === t.external_id);
      const streams = normalizeStreams(remote.streams);
      const live = isLiveNow(t, streams, event?.state, now);
      await query(
        'UPDATE tournaments SET streams = ?, live_since = IF(?, COALESCE(live_since, UTC_TIMESTAMP()), NULL) WHERE id = ?',
        [JSON.stringify(streams), live ? 1 : 0, t.id],
      );
      stats.checked++;
      if (live) {
        stats.live++;
        if (t.visibility !== 'private' && (await notifyLive(t, streams))) stats.notified++;
      }
    } catch (e) {
      console.error('[stream]', t.title, ':', e.message);
    }
  }
  return stats;
}

/** Chaînes (ou liens manuels) et direct d'une liste de tournois, pour l'API publique. */
export async function streamInfo(ids) {
  if (!ids.length) return {};
  const rows = await query(
    `SELECT id, status, streams, live_since, replays, replay_url, stream_url FROM tournaments WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
  const out = {};
  for (const r of rows) {
    const channels = json(r.streams, []) || [];
    const manual = r.stream_url ? { source: 'lien', label: 'Stream', name: hostOf(r.stream_url), id: null, url: r.stream_url, videos_url: null, online: false } : null;
    const replays = [
      ...(r.replay_url ? [{ url: r.replay_url, title: 'Rediffusion du tournoi', source: 'manuel' }] : []),
      ...(json(r.replays, []) || []).filter((x) => x.url !== r.replay_url),
    ];
    out[r.id] = {
      is_live: Boolean(r.live_since) && ['open', 'closed'].includes(r.status),
      channels: manual && !channels.length ? [manual] : channels,
      replays,
    };
  }
  return out;
}

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};
