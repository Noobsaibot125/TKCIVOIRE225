// Ranking Ivoire : barème officiel par catégorie, homologation, départage et évolution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_CONFIG, categoryConfig, rankEntries, withEvolution } from '../src/services/ivoire.js';
import { OFFICIAL_EVENTS, asEntry } from '../src/services/ivoireOfficial.js';
import { computeTournamentPoints, normalizeRuleConfig } from '../src/services/ranking.js';

const award = (category, positions) => {
  const results = positions.map((position, i) => ({ user_id: i + 1, position }));
  const { awards } = computeTournamentPoints(categoryConfig(OFFICIAL_CONFIG, category), results, new Set(results.map((r) => r.user_id)));
  return awards.map((a) => a.points);
};

test('barème officiel 2026 : Mineur, Standard, Majeur', () => {
  const pos = [1, 2, 3, 4, 5, 7, 9, 13, 17];
  assert.deepEqual(award('mineur', pos), [15, 10, 8, 7, 5, 3, 1, 1, 0]);
  assert.deepEqual(award('standard', pos), [25, 18, 14, 12, 9, 6, 2, 2, 0]);
  assert.deepEqual(award('majeur', pos), [45, 32, 26, 22, 16, 10, 4, 4, 0]);
});

test('tournoi non homologué ou refusé : aucun barème', () => {
  for (const h of ['pending', 'refused', null, undefined, 'toString']) assert.equal(categoryConfig(OFFICIAL_CONFIG, h), null);
});

test('le barème par catégorie survit à la normalisation', () => {
  assert.deepEqual(normalizeRuleConfig(OFFICIAL_CONFIG).categories, OFFICIAL_CONFIG.categories);
  assert.equal(normalizeRuleConfig({}).categories, undefined);
});

const day = (n) => new Date(Date.UTC(2026, 0, n));
const e = (user_id, tournament_id, points) => ({ user_id, tournament_id, points, starts_at: day(tournament_id) });

test('départage : résultat récent, puis participations, sinon même rang', () => {
  const r = rankEntries([
    e(1, 1, 10), e(1, 2, 5), // 15, récent 5
    e(2, 1, 5), e(2, 2, 10), // 15, récent 10
    e(3, 2, 2), // 2, 1 participation
    e(4, 1, 0), e(4, 2, 2), // 2, 2 participations
    e(5, 2, 2), // identique à 3
  ]);
  assert.deepEqual(r.map((x) => [x.user_id, x.rank]), [[2, 1], [1, 2], [4, 3], [3, 4], [5, 4]]);
});

test('évolution par rapport au classement avant le dernier tournoi', () => {
  // Chiffres du Ranking Ivoire du 9 août 2026 : Shaoling 2e → 1er grâce au dernier tournoi
  const r = withEvolution([e(1, 1, 89), e(2, 1, 94), e(1, 2, 25), e(3, 2, 18)]);
  assert.deepEqual(r.map((x) => [x.user_id, x.points, x.rank, x.previous_rank, x.is_new]), [
    [1, 114, 1, 2, false],
    [2, 94, 2, 1, false],
    [3, 18, 3, null, true],
  ]);
  assert.equal(r[0].average, 57);
});

test('un seul tournoi : ni évolution ni « nouveau » ; ajustement manuel hors participations', () => {
  const r = withEvolution([e(1, 1, 15), { user_id: 1, tournament_id: null, points: 3, starts_at: null }]);
  assert.deepEqual([r[0].points, r[0].tournaments, r[0].is_new], [18, 1, false]);
});

test('tournois repris du classement officiel : points conformes au barème, sans doublon', () => {
  for (const ev of OFFICIAL_EVENTS) {
    const allowed = new Set([0, ...OFFICIAL_CONFIG.categories[ev.category].map((t) => t.points)]);
    assert.ok(ev.points.every(([, p]) => allowed.has(p)), ev.title);
    assert.equal(new Set(ev.points.map(([id]) => id)).size, ev.points.length);
  }
});

test('une ligne reprise compte comme une participation, un ajustement manuel non', () => {
  const rows = [e(1, 1, 6), { user_id: 1, tournament_id: null, points: 10, official_event: 'gaming-chill-2026' }, { user_id: 1, tournament_id: null, points: 2, official_event: null }];
  const [r] = rankEntries(rows.map(asEntry));
  assert.deepEqual([r.points, r.tournaments, r.last_points], [18, 2, 10]);
});
