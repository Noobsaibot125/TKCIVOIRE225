// Moteur de bracket (sans base de données) : élimination simple, double élimination, poule (round robin).
//
// L'état d'un bracket est entièrement recalculé à partir de :
//   - la liste des participants avec leur tête de série (seed 1 = meilleur) ;
//   - les résultats saisis, indexés par la clé du match (ex. « W1-3 », « L2-1 », « GF1 », « RR2-4 »).
// Un résultat n'est appliqué que si les deux joueurs du match sont toujours ceux pour lesquels il a été
// saisi : corriger un score en amont invalide donc proprement les résultats qui en dépendaient.

export const BRACKET_TYPES = {
  single: 'Élimination simple',
  double: 'Double élimination',
  round_robin: 'Poule (round robin)',
};

const nextPow2 = (n) => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

/** Ordre de placement standard des têtes de série (1 et 2 ne se croisent qu'en finale). */
export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const len = order.length * 2;
    order = order.flatMap((s) => [s, len + 1 - s]);
  }
  return order;
}

const seedSrc = (seed) => ({ seed });
const fromW = (key) => ({ from: key, take: 'W' });
const fromL = (key) => ({ from: key, take: 'L' });

function mk(key, side, round, index, a, b, stage, extra = {}) {
  return { key, side, round, index, src: [a, b], stage, ...extra };
}

/** Structure (sans joueurs) d'un tableau à élimination simple ou double pour n participants. */
export function buildElimination(n, { double = false, grandFinalReset = true } = {}) {
  const S = Math.max(2, nextPow2(n));
  const k = Math.log2(S);
  const order = seedOrder(S);
  const out = [];
  // Tableau principal (winners)
  for (let r = 1; r <= k; r++) {
    const count = S / 2 ** r;
    for (let i = 1; i <= count; i++) {
      const a = r === 1 ? seedSrc(order[2 * i - 2]) : fromW(`W${r - 1}-${2 * i - 1}`);
      const b = r === 1 ? seedSrc(order[2 * i - 1]) : fromW(`W${r - 1}-${2 * i}`);
      out.push(mk(`W${r}-${i}`, 'W', r, i, a, b, r));
    }
  }
  if (!double) return out;

  // Tableau des perdants (losers) : 2(k-1) tours
  const lbRounds = 2 * (k - 1);
  for (let j = 1; j <= lbRounds; j++) {
    if (j === 1) {
      const count = S / 4;
      for (let i = 1; i <= count; i++) out.push(mk(`L1-${i}`, 'L', 1, i, fromL(`W1-${2 * i - 1}`), fromL(`W1-${2 * i}`), 1));
    } else if (j % 2 === 0) {
      const t = j / 2;
      const count = S / 2 ** (t + 1);
      for (let i = 1; i <= count; i++) {
        // Ordre inversé un tour sur deux pour éviter de rejouer trop vite le même adversaire
        const wi = t % 2 === 1 ? count + 1 - i : i;
        out.push(mk(`L${j}-${i}`, 'L', j, i, fromW(`L${j - 1}-${i}`), fromL(`W${t + 1}-${wi}`), j));
      }
    } else {
      const t = (j - 1) / 2;
      const count = S / 2 ** (t + 2);
      for (let i = 1; i <= count; i++) out.push(mk(`L${j}-${i}`, 'L', j, i, fromW(`L${j - 1}-${2 * i - 1}`), fromW(`L${j - 1}-${2 * i}`), j));
    }
  }
  // Grande finale : vainqueur du winners contre vainqueur du losers
  const lbChampion = lbRounds ? fromW(`L${lbRounds}-1`) : fromL(`W${k}-1`);
  out.push(mk('GF1', 'GF', 1, 1, fromW(`W${k}-1`), lbChampion, 100));
  // Revanche (bracket reset) si le joueur venu du losers gagne la première finale
  if (grandFinalReset) out.push(mk('GF2', 'GF', 2, 1, fromW('GF1'), fromL('GF1'), 101, { resetOf: 'GF1' }));
  return out;
}

/** Poule : chaque joueur rencontre tous les autres (méthode du cercle). */
export function buildRoundRobin(n) {
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  if (ids.length % 2) ids.push(null);
  const m = ids.length;
  const out = [];
  let arr = [...ids];
  for (let r = 1; r < m; r++) {
    let idx = 0;
    for (let i = 0; i < m / 2; i++) {
      const a = arr[i];
      const b = arr[m - 1 - i];
      if (a == null || b == null) continue;
      idx++;
      out.push(mk(`RR${r}-${idx}`, 'RR', r, idx, seedSrc(Math.min(a, b)), seedSrc(Math.max(a, b)), r));
    }
    arr = [arr[0], arr[m - 1], ...arr.slice(1, m - 1)];
  }
  return out;
}

/**
 * Calcule l'état complet d'un bracket.
 * @param {object} p
 * @param {'single'|'double'|'round_robin'} p.type
 * @param {{id:number, seed:number, name?:string}[]} p.participants
 * @param {Record<string,{p1:number,p2:number,winner:number,score1?:number|null,score2?:number|null}>} p.results
 */
export function computeBracket({ type, participants, results = {}, grandFinalReset = true }) {
  const n = participants.length;
  const bySeed = new Map(participants.map((x) => [x.seed, x.id]));
  const structure =
    type === 'round_robin' ? buildRoundRobin(n) : buildElimination(n, { double: type === 'double', grandFinalReset });
  const byKey = new Map();
  const consumers = new Map(); // "clé:W|L" → matchs qui reçoivent ce joueur
  for (const m of structure) {
    for (const s of m.src) if (s.from) consumers.set(`${s.from}:${s.take}`, [...(consumers.get(`${s.from}:${s.take}`) || []), m.key]);
  }

  const matches = [];
  const applied = new Set();
  for (const def of structure) {
    const m = { ...def, p1: null, p2: null, winner: null, loser: null, score1: null, score2: null, state: 'pending', bye: false };
    const resolved = def.src.map((s, i) => {
      if (s.seed != null) {
        m[i ? 'p2' : 'p1'] = bySeed.get(s.seed) ?? null;
        return true;
      }
      const prev = byKey.get(s.from);
      if (!prev || !['complete', 'skipped'].includes(prev.state)) return false;
      if (prev.state === 'skipped') return true;
      m[i ? 'p2' : 'p1'] = s.take === 'W' ? prev.winner : prev.loser;
      return true;
    });
    // Revanche de grande finale : seulement si le joueur venu du losers a gagné la 1re finale
    if (def.resetOf) {
      const gf = byKey.get(def.resetOf);
      if (gf?.state === 'complete' && gf.winner === gf.p1) {
        m.state = 'skipped';
        byKey.set(m.key, m);
        matches.push(m);
        continue;
      }
    }
    if (resolved[0] && resolved[1]) {
      if (m.p1 != null && m.p2 != null) {
        const r = results[m.key];
        if (r && ((r.p1 === m.p1 && r.p2 === m.p2) || (r.p1 === m.p2 && r.p2 === m.p1)) && [m.p1, m.p2].includes(r.winner)) {
          // Scores ramenés à l'ordre p1 / p2 du match
          const same = r.p1 === m.p1;
          m.score1 = same ? r.score1 ?? null : r.score2 ?? null;
          m.score2 = same ? r.score2 ?? null : r.score1 ?? null;
          m.winner = r.winner;
          m.loser = r.winner === m.p1 ? m.p2 : m.p1;
          m.state = 'complete';
          applied.add(m.key);
        } else {
          m.state = 'open';
        }
      } else {
        // Exemption (bye) : le joueur présent passe directement ; aucun joueur → match vide
        m.bye = true;
        m.winner = m.p1 ?? m.p2;
        m.state = 'complete';
      }
    }
    byKey.set(m.key, m);
    matches.push(m);
  }

  const standings = type === 'round_robin' ? roundRobinStandings(participants, matches) : eliminationStandings(participants, matches, consumers, byKey);
  const playable = matches.filter((m) => !m.bye && m.state !== 'skipped');
  const complete = playable.length > 0 && playable.every((m) => m.state === 'complete');
  return {
    type,
    matches,
    standings,
    complete: type === 'round_robin' ? complete : complete && standings.some((s) => s.rank === 1),
    stale: Object.keys(results).filter((k) => !applied.has(k)),
  };
}

/** Classement final d'un tableau à élimination : place = 1 + joueurs éliminés plus tard. */
function eliminationStandings(participants, matches, consumers, byKey) {
  const out = new Map(participants.map((p) => [p.id, { id: p.id, seed: p.seed, eliminatedAt: null, wins: 0, losses: 0 }]));
  let champion = null;
  for (const m of matches) {
    if (m.state !== 'complete' || m.bye) continue;
    out.get(m.winner).wins++;
    out.get(m.loser).losses++;
    const next = (consumers.get(`${m.key}:L`) || []).filter((k) => byKey.get(k)?.state !== 'skipped');
    if (!next.length) out.get(m.loser).eliminatedAt = m.stage;
    const goesOn = (consumers.get(`${m.key}:W`) || []).filter((k) => byKey.get(k)?.state !== 'skipped');
    if (!goesOn.length) champion = m.winner;
  }
  const list = [...out.values()];
  for (const s of list) {
    if (s.id === champion) s.rank = 1;
    else if (s.eliminatedAt != null) s.rank = 1 + list.filter((o) => o.id === champion || (o.eliminatedAt ?? Infinity) > s.eliminatedAt).length;
    else s.rank = null; // encore en course
  }
  return list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.seed - b.seed);
}

/** Classement d'une poule : victoires, puis différence de manches, puis manches gagnées. */
function roundRobinStandings(participants, matches) {
  const out = new Map(participants.map((p) => [p.id, { id: p.id, seed: p.seed, wins: 0, losses: 0, gamesWon: 0, gamesLost: 0, played: 0 }]));
  for (const m of matches) {
    if (m.state !== 'complete' || m.bye) continue;
    const w = out.get(m.winner);
    const l = out.get(m.loser);
    w.wins++;
    l.losses++;
    w.played++;
    l.played++;
    const ws = m.winner === m.p1 ? m.score1 : m.score2;
    const ls = m.winner === m.p1 ? m.score2 : m.score1;
    if (ws != null && ls != null) {
      w.gamesWon += ws;
      w.gamesLost += ls;
      l.gamesWon += ls;
      l.gamesLost += ws;
    }
  }
  const key = (s) => [s.wins, s.gamesWon - s.gamesLost, s.gamesWon];
  const cmp = (a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const list = [...out.values()].sort((a, b) => cmp(a, b) || a.seed - b.seed);
  list.forEach((s, i) => {
    s.rank = i > 0 && cmp(s, list[i - 1]) === 0 ? list[i - 1].rank : i + 1;
  });
  return list;
}

/** Libellé lisible d'un tour. */
export function roundLabel(m, { totalW, totalL } = {}) {
  if (m.side === 'RR') return `Tour ${m.round}`;
  if (m.side === 'GF') return m.round === 1 ? 'Grande finale' : 'Grande finale (revanche)';
  if (m.side === 'L') return m.round === totalL ? 'Finale losers' : m.round === totalL - 1 ? 'Demi-finale losers' : `Losers tour ${m.round}`;
  const fromEnd = totalW - m.round;
  return fromEnd === 0 ? 'Finale' : fromEnd === 1 ? 'Demi-finales' : fromEnd === 2 ? 'Quarts de finale' : `Tour ${m.round}`;
}
