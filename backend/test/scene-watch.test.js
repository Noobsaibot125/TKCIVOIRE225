// Délai de 15 minutes avant l'ajout automatique d'un tournoi start.gg
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readyToImport, IMPORT_DELAY_MS } from '../src/services/sceneWatch.js';

const MIN = 60 * 1000;

test('tournoi créé il y a 5 min : attendu', () => {
  const now = Date.now();
  assert.equal(readyToImport({ id: 'a', createdAt: new Date(now - 5 * MIN) }, now), false);
  assert.equal(readyToImport({ id: 'a', createdAt: new Date(now - 5 * MIN) }, now + 10 * MIN), false);
  assert.equal(readyToImport({ id: 'a', createdAt: new Date(now - 5 * MIN) }, now + 15 * MIN), true);
});

test('créé il y a longtemps mais publié maintenant : 15 min après sa première détection', () => {
  const now = Date.now();
  const t = { id: 'b', createdAt: new Date(now - 30 * 86400000) };
  assert.equal(readyToImport(t, now), false);
  assert.equal(readyToImport(t, now + 14 * MIN), false);
  assert.equal(readyToImport(t, now + IMPORT_DELAY_MS), true);
});
