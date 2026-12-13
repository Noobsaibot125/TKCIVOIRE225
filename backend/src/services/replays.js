// Rediffusions des tournois terminés : lien direct vers la vidéo du tournoi.
//   - YouTube : flux public de la chaîne (aucune clé nécessaire), vidéos publiées autour du tournoi.
//   - Twitch  : API Twitch « videos » (TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET, gratuit) ; sans clés,
//               la recherche Twitch est ignorée et le site propose la page des rediffusions de la chaîne.
//   - Lien saisi à la main par l'organisateur (tournaments.replay_url) : toujours prioritaire.
// start.gg ne fournit pas de rediffusion (les liens « vodUrl » des matchs sont presque toujours vides).
import { query } from '../db.js';
import { config } from '../config.js';
import * as startgg from '../integrations/startgg.js';
import { normalizeStreams } from './streams.js';
import { startggTokenFor } from './importer.js';

const HOUR = 3600 * 1000;
// Vidéos du direct : publiées de 3 h avant le début prévu jusqu'à 40 h après (tournoi long, fuseaux, mise en ligne tardive)
export const replayWindow = (t) => {
  const start = new Date(t.starts_at).getTime();
  return { from: start - 3 * HOUR, to: start + 40 * HOUR };
};

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Lit un flux Atom YouTube → [{ id, title, published }] */
export function parseYoutubeFeed(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = /<yt:videoId>([^<]+)<\/yt:videoId>/.exec(e)?.[1];
    const title = /<title>([^<]*)<\/title>/.exec(e)?.[1];
    const published = /<published>([^<]+)<\/published>/.exec(e)?.[1];
    if (id && published) out.push({ id, title: decode(title || ''), published: new Date(published).getTime() });
  }
  return out;
}

const words = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4);

/** Garde les vidéos de la fenêtre du tournoi ; si certaines citent le tournoi dans leur titre, seulement celles-ci. */
export function pickReplays(t, candidates) {
  const { from, to } = replayWindow(t);
  const inWindow = candidates.filter((c) => c.published >= from && c.published <= to);
  const tw = new Set(words(t.title));
  const named = inWindow.filter((c) => words(c.title).some((w) => tw.has(w) && !['tournoi', 'tekken', 'cote', 'ivoire'].includes(w)));
  return (named.length ? named : inWindow).sort((a, b) => a.published - b.published);
}

async function youtubeReplays(t, channel, fetchImpl) {
  const res = await fetchImpl(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel.id)}`, { headers: { 'user-agent': 'TekkenCI/1.0' } });
  if (!res.ok) throw new Error(`YouTube ${res.status}`);
  const vids = pickReplays(t, parseYoutubeFeed(await res.text()));
  return vids.map((v) => ({ url: `https://www.youtube.com/watch?v=${v.id}`, title: v.title, source: 'youtube', channel: channel.name }));
}

let twitchToken = null;
async function twitchAccessToken(fetchImpl) {
  if (twitchToken && twitchToken.exp > Date.now() + 60000) return twitchToken.value;
  const { clientId, clientSecret } = config.integrations.twitch;
  const res = await fetchImpl(`https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`, { method: 'POST' });
  if (!res.ok) throw new Error(`Twitch auth ${res.status}`);
  const j = await res.json();
  twitchToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return twitchToken.value;
}

async function twitchReplays(t, channel, fetchImpl) {
  if (!config.integrations.twitch.clientId || !config.integrations.twitch.clientSecret || !channel.id) return [];
  const token = await twitchAccessToken(fetchImpl);
  const res = await fetchImpl(`https://api.twitch.tv/helix/videos?user_id=${encodeURIComponent(channel.id)}&type=archive&first=40`, {
    headers: { 'client-id': config.integrations.twitch.clientId, authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Twitch ${res.status}`);
  const j = await res.json();
  const vids = pickReplays(t, (j.data || []).map((v) => ({ id: v.id, title: v.title, published: new Date(v.created_at).getTime(), url: v.url })));
  const byId = Object.fromEntries((j.data || []).map((v) => [v.id, v.url]));
  return vids.map((v) => ({ url: byId[v.id] || `https://www.twitch.tv/videos/${v.id}`, title: v.title, source: 'twitch', channel: channel.name }));
}

/** Recherche les rediffusions d'un tournoi à partir de ses chaînes. Retourne [{ url, title, source, channel }]. */
export async function findReplays(t, streams, fetchImpl = fetch) {
  const found = [];
  const errors = [];
  for (const ch of streams) {
    try {
      found.push(...(ch.source === 'youtube' ? await youtubeReplays(t, ch, fetchImpl) : await twitchReplays(t, ch, fetchImpl)));
    } catch (e) {
      errors.push(`${ch.name} : ${e.message}`);
    }
  }
  const seen = new Set();
  return { replays: found.filter((r) => !seen.has(r.url) && seen.add(r.url)), errors };
}

/**
 * Passage automatique (toutes les 10 min) : tournois start.gg terminés des 60 derniers jours sans
 * rediffusion trouvée. Nouveau tournoi (< 5 jours) : nouvel essai toutes les 30 min (la vidéo
 * apparaît souvent après la fin du direct) ; plus ancien : une fois par jour. 6 tournois par passage.
 */
export async function refreshReplays({ fetchImpl = fetch, fetchRemote = null } = {}) {
  const rows = await query(
    `SELECT * FROM tournaments
      WHERE source = 'startgg' AND status = 'completed' AND is_demo = 0 AND external_slug IS NOT NULL
        AND starts_at >= UTC_TIMESTAMP() - INTERVAL 60 DAY
        AND (replays IS NULL OR JSON_LENGTH(replays) = 0) AND replay_url IS NULL
        AND (replays_checked_at IS NULL OR replays_checked_at < UTC_TIMESTAMP() - INTERVAL IF(starts_at > UTC_TIMESTAMP() - INTERVAL 5 DAY, 30, 1440) MINUTE)
      ORDER BY replays_checked_at IS NOT NULL, starts_at DESC LIMIT 6`,
  );
  const stats = { checked: 0, found: 0 };
  for (const t of rows) {
    try {
      let streams = typeof t.streams === 'string' ? JSON.parse(t.streams) : t.streams;
      if (!streams) {
        // Tournoi terminé avant l'arrivée des streams : chaînes récupérées une fois sur start.gg
        const remote = fetchRemote ? await fetchRemote(t) : await startgg.getTournament(t.external_slug, await startggTokenFor(t.created_by));
        streams = normalizeStreams(remote.streams);
        await query('UPDATE tournaments SET streams = ? WHERE id = ?', [JSON.stringify(streams), t.id]);
      }
      const { replays, errors } = await findReplays(t, streams, fetchImpl);
      if (errors.length) console.error('[rediffusion]', t.title, errors.join(' | '));
      await query('UPDATE tournaments SET replays = ?, replays_checked_at = UTC_TIMESTAMP() WHERE id = ?', [JSON.stringify(replays), t.id]);
      stats.checked++;
      if (replays.length) stats.found++;
    } catch (e) {
      await query('UPDATE tournaments SET replays_checked_at = UTC_TIMESTAMP() WHERE id = ?', [t.id]).catch(() => {});
      console.error('[rediffusion]', t.title, ':', e.message);
    }
  }
  return stats;
}
