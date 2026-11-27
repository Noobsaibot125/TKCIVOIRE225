// Faux serveur start.gg (GraphQL) + Challonge (REST) pour les tests d'intégration.
// Données entièrement fictives.  Usage : node test/mock-providers.mjs [port]
import http from 'node:http';

const PORT = Number(process.argv[2] || 4555);
const sec = (d) => Math.floor(d.getTime() / 1000);
const DAY = 86400000;
const state = { upcomingCompleted: false, contact: 'orga-mock@test.local', bios: {} };

const players = Array.from({ length: 9 }, (_, i) => ({ id: 501 + i, tag: `SGG Fighter ${i + 1}` }));

function tournaments() {
  return {
    'tournament/abidjan-fight-night': {
      id: 1001, slug: 'tournament/abidjan-fight-night', name: 'Abidjan Fight Night (test)',
      startAt: sec(new Date('2026-11-08T14:00:00Z')), endAt: sec(new Date('2026-11-08T22:00:00Z')), timezone: 'Africa/Abidjan',
      city: 'Abidjan', venueAddress: 'Cocody', venueName: 'Salle test', countryCode: 'CI', isOnline: false, numAttendees: 8, primaryContact: state.contact, primaryContactType: 'email', owner: { id: 1 }, admins: [{ id: 1 }],
      images: [{ url: 'https://images.start.gg/test-banner.png', type: 'banner' }],
      events: [
        { id: 9001, name: 'Tekken 8', slug: 'tournament/abidjan-fight-night/event/tekken-8', state: 'COMPLETED', startAt: sec(new Date('2026-11-08T14:00:00Z')), numEntrants: 8, videogame: { id: 49783, name: 'TEKKEN 8', displayName: 'TEKKEN 8' } },
        { id: 9002, name: 'Street Fighter 6', slug: 'tournament/abidjan-fight-night/event/sf6', state: 'COMPLETED', startAt: sec(new Date('2026-11-08T14:00:00Z')), numEntrants: 4, videogame: { id: 43868, name: 'Street Fighter 6', displayName: 'Street Fighter 6' } },
      ],
    },
    'tournament/ci-weekly-upcoming': {
      id: 1002, slug: 'tournament/ci-weekly-upcoming', name: 'CI Weekly (test)',
      startAt: sec(new Date(Date.now() + 10 * DAY)), endAt: null, timezone: 'Africa/Abidjan',
      city: null, venueAddress: null, venueName: null, countryCode: 'CI', isOnline: true, numAttendees: 5, primaryContact: state.contact, primaryContactType: 'email', owner: { id: 1 }, admins: [{ id: 1 }],
      images: [],
      events: [{ id: 9100, name: 'Tekken 8', slug: 'tournament/ci-weekly-upcoming/event/tekken-8', state: state.upcomingCompleted ? 'COMPLETED' : 'CREATED', startAt: sec(new Date(Date.now() + 10 * DAY)), numEntrants: 5, videogame: { id: 49783, name: 'TEKKEN 8', displayName: 'TEKKEN 8' } }],
    },
    // Tournoi à venir dont les inscriptions sont déjà closes (comme NIGHTWOLF la veille)
    'tournament/ci-closed-soon': {
      id: 1003, slug: 'tournament/ci-closed-soon', name: 'CI Closed (test)',
      startAt: sec(new Date(Date.now() + 1 * DAY)), endAt: sec(new Date(Date.now() + 2 * DAY)), registrationClosesAt: sec(new Date(Date.now() - 2 * 3600 * 1000)),
      timezone: 'Africa/Abidjan', city: 'Abidjan', venueAddress: 'Plateau, Abidjan', venueName: null, countryCode: 'CI', isOnline: false, numAttendees: 4,
      primaryContact: state.contact, primaryContactType: 'email', owner: { id: 1 }, admins: [{ id: 1 }], images: [],
      events: [{ id: 9200, name: 'Tekken 8', slug: 'tournament/ci-closed-soon/event/tekken-8', state: 'CREATED', startAt: sec(new Date(Date.now() + 1 * DAY)), numEntrants: 4, videogame: { id: 49783, name: 'TEKKEN 8', displayName: 'TEKKEN 8' } }],
    },
  };
}

function entrants(eventId) {
  const list = eventId === '9200' ? [...players.slice(0, 3), players[8]] : players.slice(2, 7);
  return list.map((p) => ({ id: 80000 + p.id, name: p.tag, participants: [{ gamerTag: p.tag, player: { id: p.id, gamerTag: p.tag }, user: { id: 30000 + p.id, slug: `user/u${p.id}` } }] }));
}

function standings(eventId) {
  const list = eventId === '9100' ? players.slice(2, 7) : players.slice(0, 8);
  return list.map((p, i) => ({
    placement: i + 1,
    entrant: { id: 70000 + p.id, name: p.tag, participants: [{ gamerTag: p.tag, player: { id: p.id, gamerTag: p.tag }, user: { id: 30000 + p.id, slug: `user/u${p.id}` } }] },
  }));
}

function graphql(body) {
  const { query, variables = {} } = body;
  if (query.includes('currentUser')) {
    return { currentUser: { id: 1, slug: 'user/organizer', player: { id: 400, gamerTag: 'Orga Test' }, tournaments: { nodes: Object.values(tournaments()) } } };
  }
  if (query.includes('tournament(slug')) return { tournament: tournaments()[variables.slug] || null };
  if (query.includes('event(id')) {
    const all = Object.values(tournaments()).flatMap((t) => t.events);
    const e = all.find((x) => String(x.id) === String(variables.id));
    if (!e) return { event: null };
    if (query.includes('entrants(')) {
      return { event: { entrants: { pageInfo: { totalPages: 1 }, nodes: entrants(String(variables.id)) } } };
    }
    const nodes = standings(String(variables.id));
    return { event: { id: e.id, state: e.state, numEntrants: nodes.length, standings: { pageInfo: { totalPages: 1 }, nodes } } };
  }
  if (query.includes('user(slug')) {
    const id = Number(String(variables.slug).replace('user/u', ''));
    const p = players.find((x) => x.id === id);
    return { user: p ? { id: 30000 + p.id, slug: variables.slug, bio: state.bios[variables.slug] || null, player: { id: p.id, gamerTag: p.tag } } : null };
  }
  return {};
}

const challongeT = {
  id: 555, name: 'Yopougon Clash (test)', url: 'yop_clash', subdomain: null, state: 'complete', game_name: 'Tekken 8',
  start_at: '2026-10-20T15:00:00.000+00:00', completed_at: '2026-10-20T20:00:00.000+00:00', participants_count: 4,
  full_challonge_url: 'https://challonge.com/yop_clash',
  participants: [
    { participant: { id: 1, name: 'Chal Alpha', display_name: 'Chal Alpha', final_rank: 1, challonge_username: 'chalalpha' } },
    { participant: { id: 2, name: 'Chal Beta', display_name: 'Chal Beta', final_rank: 2, challonge_username: null } },
    { participant: { id: 3, name: 'SGG Fighter 1', display_name: 'SGG Fighter 1', final_rank: 3, challonge_username: null } },
    { participant: { id: 4, name: 'Chal Delta', display_name: 'Chal Delta', final_rank: 4, challonge_username: null } },
  ],
};

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (code, obj) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      const url = new URL(req.url, 'http://x');
      if (req.method === 'POST' && url.pathname === '/gql') {
        if (!req.headers.authorization?.startsWith('Bearer ')) return send(401, { message: 'no token' });
        return send(200, { data: graphql(JSON.parse(raw || '{}')) });
      }
      if (req.method === 'POST' && url.pathname === '/__set-bio') {
        state.bios[url.searchParams.get('slug')] = url.searchParams.get('bio');
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/__set-contact') {
        state.contact = url.searchParams.get('email');
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/__complete-upcoming') {
        state.upcomingCompleted = true;
        return send(200, { ok: true });
      }
      if (url.pathname.startsWith('/challonge/')) {
        if (!url.searchParams.get('api_key')) return send(401, {});
        if (url.pathname === '/challonge/tournaments.json') return send(200, [{ tournament: { ...challongeT, participants: undefined } }]);
        if (url.pathname === '/challonge/tournaments/yop_clash.json') return send(200, { tournament: challongeT });
        return send(404, {});
      }
      send(404, {});
    });
  })
  .listen(PORT, () => console.log(`mock start.gg/Challonge sur http://localhost:${PORT}`));
