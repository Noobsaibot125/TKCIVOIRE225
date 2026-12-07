// Tests unitaires de la logique métier (sans base de données) : node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localToUtc, utcToLocalInput, computeReminderSendAt, addDaysToDateString } from '../src/utils/time.js';
import { buildReminderPlan } from '../src/services/reminders.js';
import { computeTournamentPoints, normalizeRuleConfig } from '../src/services/ranking.js';
import { registrationState, STATUS_TRANSITIONS } from '../src/services/tournaments.js';

test('Abidjan : conversion locale ↔ UTC (UTC+0)', () => {
  assert.equal(localToUtc('2026-11-29T10:00').toISOString(), '2026-11-29T10:00:00.000Z');
  assert.equal(utcToLocalInput(new Date('2026-11-29T10:00:00Z')), '2026-11-29T10:00');
  assert.equal(addDaysToDateString('2026-03-01', -1), '2026-02-28');
});

test('Rappel J-7 calculé dans le fuseau Africa/Abidjan', () => {
  const start = new Date('2026-11-29T10:00:00Z');
  assert.equal(computeReminderSendAt(start, 7, '10:00').toISOString(), '2026-11-22T10:00:00.000Z');
  // Jour J à 08:00 pour un tournoi à 07:00 → avancé à 1 h avant le début
  const early = new Date('2026-11-29T07:00:00Z');
  assert.equal(computeReminderSendAt(early, 0, '08:00').toISOString(), '2026-11-29T06:00:00.000Z');
});

const reminders = [
  { id: 1, offset_days: 7, send_time: '10:00', enabled: 1 },
  { id: 2, offset_days: 3, send_time: '10:00', enabled: 1 },
  { id: 3, offset_days: 1, send_time: '10:00', enabled: 0 },
  { id: 4, offset_days: 0, send_time: '08:00', enabled: 1 },
];

test('Plan de rappels : désactivés ignorés, rappels passés marqués expirés', () => {
  const t = { id: 9, status: 'open', starts_at: '2026-11-29T10:00:00Z' };
  const plan = buildReminderPlan(t, reminders, new Date('2026-11-25T00:00:00Z'));
  assert.equal(plan.length, 3);
  assert.deepEqual(plan.map((p) => p.status), ['expired', 'pending', 'pending']);
  assert.match(plan[0].key, /^reminder:t9:r1:2026-11-22T10:00:00.000Z$/);
});

test('Plan de rappels : la clé change si la date du tournoi change (anti-rappel obsolète)', () => {
  const now = new Date('2026-11-01T00:00:00Z');
  const a = buildReminderPlan({ id: 1, status: 'open', starts_at: '2026-11-29T10:00:00Z' }, reminders, now);
  const b = buildReminderPlan({ id: 1, status: 'open', starts_at: '2026-12-06T10:00:00Z' }, reminders, now);
  for (let i = 0; i < a.length; i++) assert.notEqual(a[i].key, b[i].key);
});

test('Plan de rappels vide pour un tournoi annulé, brouillon ou terminé', () => {
  for (const status of ['cancelled', 'draft', 'completed']) {
    assert.equal(buildReminderPlan({ id: 1, status, starts_at: '2030-01-01T10:00:00Z' }, reminders).length, 0);
  }
});

const rule = {
  points_by_position: [
    { from: 1, to: 1, points: 100 },
    { from: 2, to: 2, points: 70 },
    { from: 3, to: 4, points: 50 },
  ],
  default_points: 10,
  participation_points: 5,
  require_verified_attendance: true,
  min_present_players: 3,
};

test('Points : barème par position, présence vérifiée obligatoire', () => {
  const results = [
    { user_id: 1, position: 1 },
    { user_id: 2, position: 2 },
    { user_id: 3, position: 3 },
    { user_id: 4, position: 6 },
    { user_id: 5, position: 4 }, // classé mais absent → aucun point
  ];
  const { awards, skipped } = computeTournamentPoints(rule, results, new Set([1, 2, 3, 4, 6]));
  const byUser = Object.fromEntries(awards.map((a) => [a.user_id, a.points]));
  assert.deepEqual(byUser, { 1: 100, 2: 70, 3: 50, 4: 10, 6: 5 });
  assert.deepEqual(skipped, [{ user_id: 5, reason: 'Présence non vérifiée' }]);
  assert.equal(awards.find((a) => a.user_id === 1).detail.present_players, 5);
});

test("Points : une inscription seule ne rapporte rien et le seuil de présents s'applique", () => {
  const r = computeTournamentPoints(rule, [{ user_id: 1, position: 1 }], new Set([1, 2]));
  assert.equal(r.awards.length, 0);
  assert.match(r.reason, /Moins de 3 joueurs présents/);
});

test('Points : barème vide par défaut (aucune formule imposée)', () => {
  const c = normalizeRuleConfig({});
  assert.equal(c.points_by_position.length, 0);
  assert.equal(c.require_verified_attendance, true);
  const { awards } = computeTournamentPoints({}, [{ user_id: 1, position: 1 }], new Set([1]));
  assert.equal(awards[0].points, 0);
});

test('État des inscriptions : ouvert, complet, liste d’attente, échéance', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  const t = { status: 'open', starts_at: '2026-11-29T10:00:00Z', capacity: 2, waitlist_enabled: 0 };
  assert.equal(registrationState(t, { confirmed: 1 }, now), 'open');
  assert.equal(registrationState(t, { confirmed: 2 }, now), 'full');
  assert.equal(registrationState({ ...t, waitlist_enabled: 1 }, { confirmed: 2 }, now), 'waitlist');
  assert.equal(registrationState({ ...t, registration_deadline: '2026-11-19T00:00:00Z' }, { confirmed: 0 }, now), 'closed');
  assert.equal(registrationState({ ...t, status: 'cancelled' }, {}, now), 'cancelled');
});

test('Transitions de statut : un brouillon ne passe pas directement à « terminé »', () => {
  assert.ok(!STATUS_TRANSITIONS.draft.includes('completed'));
  assert.ok(STATUS_TRANSITIONS.closed.includes('completed'));
});

import { normalizePhone } from '../src/utils/phone.js';
test('normalizePhone : formats ivoiriens et internationaux', () => {
  assert.equal(normalizePhone('07 07 07 07 07'), '+225 07 07 07 07 07');
  assert.equal(normalizePhone('+225 0505050505'), '+225 05 05 05 05 05');
  assert.equal(normalizePhone('00225-01.02.03.04.05'), '+225 01 02 03 04 05');
  assert.equal(normalizePhone('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('abc'), null);
});

import { announcementText, ANNOUNCE_CRON, currentAnnounceSlot } from '../src/services/announce.js';
test('Annonces : 8 h / 14 h / 20 h, textes jusqu’à la clôture des inscriptions', () => {
  assert.equal(ANNOUNCE_CRON, '0 8,14,20 * * *');
  // Créneau rattrapable pendant toute l'heure (redémarrage du serveur pile à 14 h)
  assert.equal(currentAnnounceSlot(new Date('2026-12-07T14:00:00Z')), '2026-12-07T14:00:00.000Z');
  assert.equal(currentAnnounceSlot(new Date('2026-12-07T14:37:12Z')), '2026-12-07T14:00:00.000Z');
  assert.equal(currentAnnounceSlot(new Date('2026-12-07T15:00:00Z')), null);
  assert.equal(currentAnnounceSlot(new Date('2026-12-07T08:59:59Z')), '2026-12-07T08:00:00.000Z');
  assert.equal(currentAnnounceSlot(new Date('2026-12-07T00:30:00Z')), null);
  const t = { title: 'Dojo #8', venue: 'Cocody', starts_at: '2026-12-05T15:00:00Z', registration_deadline: '2026-12-03T22:00:00Z', announced_at: null };
  let a = announcementText(t, new Date('2026-11-22T08:00:00Z'));
  assert.equal(a.title, 'Nouveau tournoi : Dojo #8');
  assert.match(a.body, /^Samedi 5 décembre à 15:00 · Cocody. Inscriptions ouvertes jusqu'au 3 décembre/);
  a = announcementText({ ...t, announced_at: '2026-11-22T08:00:00Z' }, new Date('2026-12-02T14:00:00Z'));
  assert.equal(a.title, "N'oublie pas : Dojo #8");
  assert.match(a.body, /closes demain/);
  a = announcementText({ ...t, announced_at: '2026-11-22T08:00:00Z' }, new Date('2026-12-03T20:00:00Z'));
  assert.equal(a.title, 'Dernier jour : Dojo #8');
  assert.match(a.body, /clôture à 22:00/);
  // Sans date limite : la clôture est le début du tournoi
  a = announcementText({ ...t, registration_deadline: null, announced_at: 'x' }, new Date('2026-12-05T08:00:00Z'));
  assert.ok(a.body.includes("Dernier jour pour t'inscrire (clôture à 15:00) !"));
});

import { ttlUntilEndOfDay } from '../src/services/push.js';
test('Push : conservée jusqu’à minuit (Abidjan) pour les téléphones hors connexion', () => {
  assert.equal(ttlUntilEndOfDay(new Date('2026-12-07T20:00:00Z')), 4 * 3600);
  assert.equal(ttlUntilEndOfDay(new Date('2026-12-07T08:00:00Z')), 16 * 3600);
  assert.equal(ttlUntilEndOfDay(new Date('2026-12-07T23:59:50Z')), 60); // minimum 1 min
});
