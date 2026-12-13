// Streams : lien des chaînes, règle anti-test (direct avant le tournoi) et choix des rediffusions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStreams, isLivePhase, isLiveNow } from '../src/services/streams.js';
import { parseYoutubeFeed, pickReplays } from '../src/services/replays.js';

const H = 3600 * 1000;
const T0 = Date.parse('2026-06-20T14:00:00Z');
const t = { title: 'Ultimate Fighting Series 2026 #2', status: 'open', starts_at: new Date(T0) };

test('chaînes : Twitch par nom, YouTube par identifiant de chaîne, le reste ignoré', () => {
  const out = normalizeStreams([
    { streamSource: 'TWITCH', streamName: 'esportsivoire', streamId: '937342971', isOnline: true },
    { streamSource: 'TWITCH', streamName: 'esportsivoire', isOnline: false },
    { streamSource: 'YOUTUBE', streamName: 'Tekken CI', streamId: 'UCsKMAHbXS0hErmfgSQgBHqw' },
    { streamSource: 'YOUTUBE', streamName: 'sans id', streamId: null },
    { streamSource: 'MIXER', streamName: 'x' },
    { streamSource: 'TWITCH', streamName: 'nom invalide !' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].url, 'https://www.twitch.tv/esportsivoire');
  assert.equal(out[0].online, true);
  assert.match(out[1].url, /youtube\.com\/channel\/UCsK/);
});

test('direct : un stream de test la veille ne compte PAS', () => {
  const on = [{ online: true }];
  assert.equal(isLiveNow(t, on, 'CREATED', T0 - 20 * H), false); // la veille
  assert.equal(isLiveNow(t, on, 'CREATED', T0 - 10 * 60000), false); // 10 min avant, bracket pas lancé
  assert.equal(isLiveNow(t, on, 'ACTIVE', T0 - 10 * 60000), true); // bracket lancé : le tournoi démarre
  assert.equal(isLiveNow(t, on, 'CREATED', T0 + 5 * 60000), true); // heure de début passée
  assert.equal(isLiveNow(t, [{ online: false }], 'ACTIVE', T0 + H), false); // aucune chaîne en ligne
});

test('direct : jamais pour un tournoi terminé, brouillon ou vieux de plus de 24 h', () => {
  assert.equal(isLivePhase(t, 'COMPLETED', T0 + H), false);
  assert.equal(isLivePhase({ ...t, status: 'draft' }, 'ACTIVE', T0 + H), false);
  assert.equal(isLivePhase({ ...t, status: 'completed' }, 'ACTIVE', T0 + H), false);
  assert.equal(isLivePhase(t, 'ACTIVE', T0 + 25 * H), false);
});

const feed = (items) => `<feed>${items.map((i) => `<entry><yt:videoId>${i.id}</yt:videoId><title>${i.title}</title><published>${new Date(i.at).toISOString()}</published></entry>`).join('')}</feed>`;

test('rediffusion : seules les vidéos de la fenêtre du tournoi, celles qui citent le tournoi en priorité', () => {
  const vids = parseYoutubeFeed(
    feed([
      { id: 'a', title: 'Test stream', at: T0 - 20 * H },
      { id: 'b', title: 'UFS 2026 #2 - Tekken 8 (partie 1)', at: T0 + 8 * H },
      { id: 'c', title: 'Autre événement', at: T0 + 9 * H },
      { id: 'd', title: 'Vieille vidéo', at: T0 - 200 * H },
    ]),
  );
  assert.equal(vids.length, 4);
  // titre sans mot en commun avec le tournoi : on garde toute la fenêtre, triée par date
  const all = pickReplays({ ...t, title: 'Zzzz Tournoi' }, vids);
  assert.deepEqual(all.map((v) => v.id), ['b', 'c']);
  // un titre qui cite le tournoi : seulement celui-là
  const named = pickReplays({ ...t, title: 'Ultimate Fighting Series 2026 #2' }, [
    { id: 'b', title: 'Ultimate Fighting Series finale', published: T0 + 8 * H },
    { id: 'c', title: 'Autre événement', published: T0 + 9 * H },
  ]);
  assert.deepEqual(named.map((v) => v.id), ['b']);
});
