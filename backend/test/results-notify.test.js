// Texte de la notification de résultat personnalisée
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personalMessage, ordinal } from '../src/services/resultsNotify.js';

const base = { tournamentTitle: 'AFFRONTEMENTS', players: 24, seasonName: 'Saison 2026' };

test('ordinal français', () => {
  assert.equal(ordinal(1), '1er');
  assert.equal(ordinal(2), '2e');
  assert.equal(ordinal(13), '13e');
});

test('podium : médaille et progression', () => {
  const m = personalMessage({ ...base, position: 2, points: 80, before: 7, after: 4 });
  assert.equal(m.title, '🥈 2e à AFFRONTEMENTS');
  assert.equal(m.body, '+80 pts · Tu passes 4e au classement Saison 2026 (▲3).');
});

test('entrée au classement, maintien et recul', () => {
  assert.equal(personalMessage({ ...base, position: 9, points: 10, before: null, after: 30 }).body, '+10 pts · Tu entres au classement Saison 2026 à la 30e place.');
  assert.equal(personalMessage({ ...base, position: 1, points: 100, before: 1, after: 1 }).body, '+100 pts · Tu restes 1er au classement Saison 2026.');
  assert.equal(personalMessage({ ...base, position: 17, points: 0, before: 10, after: 12 }).body, 'Tu es 12e au classement Saison 2026 (▼2).');
});

test('joueur non classé (étranger, sans points)', () => {
  const m = personalMessage({ ...base, position: 5, points: 0, before: null, after: null });
  assert.equal(m.title, '5e à AFFRONTEMENTS');
  assert.equal(m.body, 'Classé parmi 24 joueurs. Bravo pour ta participation !');
});
