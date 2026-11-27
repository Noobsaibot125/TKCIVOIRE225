// Tests du moteur de bracket : simulations complètes de 2 à 33 joueurs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBracket, seedOrder } from '../src/services/bracketEngine.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: 100 + i, seed: i + 1 }));

/** Joue tous les matchs jouables jusqu'à la fin ; pick(m) choisit le vainqueur. */
function playAll(type, n, pick, opts = {}) {
  const results = {};
  for (let guard = 0; guard < 500; guard++) {
    const b = computeBracket({ type, participants: players(n), results, ...opts });
    const open = b.matches.filter((m) => m.state === 'open');
    if (!open.length) return { b, results };
    for (const m of open) {
      const w = pick(m);
      results[m.key] = { p1: m.p1, p2: m.p2, winner: w, score1: w === m.p1 ? 2 : 0, score2: w === m.p2 ? 2 : 0 };
    }
  }
  throw new Error('boucle');
}
const favorite = (m) => Math.min(m.p1, m.p2); // la meilleure tête de série gagne
const underdog = (m) => Math.max(m.p1, m.p2);

test('Placement des têtes de série', () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

for (const type of ['single', 'double']) {
  test(`${type} : tous les effectifs de 2 à 33 se terminent avec un classement complet`, () => {
    for (let n = 2; n <= 33; n++) {
      for (const pick of [favorite, underdog, (m) => ((m.p1 + m.p2 + n) % 2 ? m.p1 : m.p2)]) {
        const { b } = playAll(type, n, pick);
        assert.ok(b.complete, `${type} n=${n} non terminé`);
        const ranks = b.standings.map((s) => s.rank);
        assert.ok(ranks.every((r) => r >= 1), `${type} n=${n} : joueur sans place`);
        assert.equal(ranks.filter((r) => r === 1).length, 1, `${type} n=${n} : un seul champion`);
        assert.equal(ranks.filter((r) => r === 2).length, 1, `${type} n=${n} : un seul 2e`);
        const played = b.matches.filter((m) => m.state === 'complete' && !m.bye).length;
        if (type === 'single') assert.equal(played, n - 1, `single n=${n} : ${played} matchs`);
        else assert.ok(played === 2 * n - 2 || played === 2 * n - 1, `double n=${n} : ${played} matchs`);
        for (const s of b.standings) assert.ok(s.losses <= (type === 'double' ? 2 : 1), `${type} n=${n} : trop de défaites`);
      }
    }
  });
}

test('single : favori champion, places 1, 2, 3, 3, 5…', () => {
  const { b } = playAll('single', 8, favorite);
  const rank = Object.fromEntries(b.standings.map((s) => [s.seed, s.rank]));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((s) => rank[s]), [1, 2, 3, 3, 5, 5, 5, 5]);
});

test('double : places 1, 2, 3, 4, 5, 5, 7, 7 ; revanche de grande finale', () => {
  const { b } = playAll('double', 8, favorite);
  const rank = Object.fromEntries(b.standings.map((s) => [s.seed, s.rank]));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((s) => rank[s]), [1, 2, 3, 4, 5, 5, 7, 7]);
  assert.equal(b.matches.find((m) => m.key === 'GF2').state, 'skipped');
  // Le joueur du losers gagne la 1re finale → revanche jouée
  const r2 = playAll('double', 4, (m) => (m.key === 'GF1' ? m.p2 : favorite(m)));
  assert.equal(r2.b.matches.find((m) => m.key === 'GF2').state, 'complete');
  assert.ok(r2.b.complete);
});

test('Correction d’un score en amont : les résultats dépendants sont invalidés', () => {
  const { results } = playAll('single', 4, favorite);
  const changed = { ...results, 'W1-1': { ...results['W1-1'], winner: results['W1-1'].p2 } };
  const b = computeBracket({ type: 'single', participants: players(4), results: changed });
  assert.deepEqual(b.stale, ['W2-1']);
  assert.equal(b.matches.find((m) => m.key === 'W2-1').state, 'open');
  assert.equal(b.complete, false);
});

test('round robin : chaque paire une fois, classement par victoires puis manches', () => {
  for (let n = 2; n <= 9; n++) {
    const { b } = playAll('round_robin', n, favorite);
    assert.equal(b.matches.length, (n * (n - 1)) / 2);
    const pairs = new Set(b.matches.map((m) => [m.p1, m.p2].sort().join('-')));
    assert.equal(pairs.size, b.matches.length);
    assert.ok(b.complete);
    assert.deepEqual(b.standings.map((s) => s.seed), Array.from({ length: n }, (_, i) => i + 1));
  }
});
