// Brackets gérés sur la plateforme (sans start.gg ni Challonge) : participants, têtes de série,
// scores, classement final, puis publication des résultats (points du classement annuel).
import bcrypt from 'bcryptjs';
import { query, one } from '../db.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { randomToken } from '../utils/misc.js';
import { computeBracket, roundLabel, BRACKET_TYPES } from './bracketEngine.js';

export { BRACKET_TYPES };

export const getBracket = (tournamentId) => one('SELECT * FROM brackets WHERE tournament_id = ?', [tournamentId]);

async function participantsOf(bracketId) {
  return query(
    `SELECT bp.user_id AS id, bp.seed, p.gamertag, p.avatar_url, u.status = 'unclaimed' AS is_guest
       FROM bracket_participants bp JOIN profiles p ON p.user_id = bp.user_id JOIN users u ON u.id = bp.user_id
      WHERE bp.bracket_id = ? ORDER BY bp.seed`,
    [bracketId],
  );
}

async function resultsOf(bracketId) {
  const rows = await query('SELECT * FROM bracket_results WHERE bracket_id = ?', [bracketId]);
  return Object.fromEntries(
    rows.map((r) => [r.match_key, { p1: r.p1_id, p2: r.p2_id, winner: r.winner_id, score1: r.score1, score2: r.score2 }]),
  );
}

/** État complet (structure + scores + classement), prêt à afficher. */
export async function bracketState(b) {
  const participants = (await participantsOf(b.id)).map((p) => ({ ...p, is_guest: Boolean(p.is_guest) }));
  const results = b.status === 'setup' ? {} : await resultsOf(b.id);
  const c = participants.length >= 2 ? computeBracket({ type: b.type, participants, results, grandFinalReset: Boolean(b.grand_final_reset) }) : null;
  const totalW = c ? Math.max(0, ...c.matches.filter((m) => m.side === 'W').map((m) => m.round)) : 0;
  const totalL = c ? Math.max(0, ...c.matches.filter((m) => m.side === 'L').map((m) => m.round)) : 0;
  return {
    bracket: {
      id: b.id,
      type: b.type,
      type_label: BRACKET_TYPES[b.type],
      status: b.status,
      grand_final_reset: Boolean(b.grand_final_reset),
      started_at: b.started_at,
      completed_at: b.completed_at,
    },
    participants,
    matches: c
      ? c.matches
          .filter((m) => !(m.bye && m.p1 == null && m.p2 == null))
          .map((m) => ({
            key: m.key,
            side: m.side,
            round: m.round,
            index: m.index,
            label: roundLabel(m, { totalW, totalL }),
            p1: m.p1,
            p2: m.p2,
            score1: m.score1,
            score2: m.score2,
            winner: m.winner,
            state: m.state,
            bye: m.bye,
          }))
      : [],
    standings: c ? c.standings.map((s) => ({ id: s.id, seed: s.seed, rank: s.rank, wins: s.wins, losses: s.losses, gamesWon: s.gamesWon, gamesLost: s.gamesLost })) : [],
    complete: Boolean(c?.complete),
    _stale: c?.stale || [],
  };
}

/** Points de la saison en cours (sert à proposer les têtes de série). */
async function seasonPoints() {
  const season = await one("SELECT id FROM ranking_seasons WHERE type = 'season' AND name = ? AND status <> 'draft'", [`Saison ${new Date().getUTCFullYear()}`]);
  if (!season) return new Map();
  const rows = await query('SELECT user_id, SUM(points) AS pts FROM ranking_points WHERE season_id = ? GROUP BY user_id', [season.id]);
  return new Map(rows.map((r) => [r.user_id, Number(r.pts)]));
}

/** Inscrits pouvant entrer dans le bracket. */
export async function candidates(tournamentId, onlyPresent = false) {
  return query(
    `SELECT r.user_id, r.created_at, p.gamertag, a.status AS attendance
       FROM registrations r JOIN profiles p ON p.user_id = r.user_id
       LEFT JOIN attendance a ON a.tournament_id = r.tournament_id AND a.user_id = r.user_id
      WHERE r.tournament_id = ? AND r.status = 'confirmed' ${onlyPresent ? "AND a.status = 'present'" : ''}
      ORDER BY r.created_at`,
    [tournamentId],
  );
}

async function setSeeds(bracketId, userIds) {
  await query('DELETE FROM bracket_participants WHERE bracket_id = ?', [bracketId]);
  for (const [i, uid] of userIds.entries()) {
    await query('INSERT INTO bracket_participants (bracket_id, user_id, seed) VALUES (?,?,?)', [bracketId, uid, i + 1]);
  }
}

/** Crée le bracket : inscrits confirmés (ou seulement présents), triés par points de la saison. */
export async function createBracket(t, { type, grandFinalReset = true, onlyPresent = false }, userId) {
  if (t.source && t.source !== 'manual') throw conflict('Ce tournoi est géré sur start.gg / Challonge : son bracket se fait là-bas.');
  if (await getBracket(t.id)) throw conflict('Ce tournoi a déjà un bracket.');
  const r = await query('INSERT INTO brackets (tournament_id, type, grand_final_reset, created_by) VALUES (?,?,?,?)', [t.id, type, grandFinalReset ? 1 : 0, userId]);
  const pts = await seasonPoints();
  const list = await candidates(t.id, onlyPresent);
  const ordered = list
    .map((c, i) => ({ id: c.user_id, pts: pts.get(c.user_id) || 0, i }))
    .sort((a, b) => b.pts - a.pts || a.i - b.i)
    .map((c) => c.id);
  await setSeeds(r.insertId, ordered);
  return getBracket(t.id);
}

export function assertSetup(b) {
  if (!b) throw notFound("Ce tournoi n'a pas encore de bracket.");
  if (b.status !== 'setup') throw conflict('Le bracket est lancé : réinitialise-le pour modifier les participants ou le format.');
}

export async function reorderParticipants(b, userIds) {
  assertSetup(b);
  const current = new Set((await participantsOf(b.id)).map((p) => p.id));
  if (userIds.length !== current.size || userIds.some((id) => !current.has(id))) throw badRequest('Liste de participants incohérente : recharge la page.');
  await setSeeds(b.id, userIds);
}

export async function removeParticipant(b, userId) {
  assertSetup(b);
  const ids = (await participantsOf(b.id)).map((p) => p.id).filter((id) => id !== userId);
  await setSeeds(b.id, ids);
}

/** Ajoute un joueur : compte existant (gamertag) ou invité sans compte. Il est inscrit au tournoi. */
export async function addParticipant(b, t, gamertag, actorId) {
  assertSetup(b);
  const tag = String(gamertag || '').trim();
  if (tag.length < 2 || tag.length > 40) throw badRequest('Pseudo invalide (2 à 40 caractères).', { gamertag: 'Pseudo invalide' });
  let user = await one("SELECT u.id FROM users u JOIN profiles p ON p.user_id = u.id WHERE p.gamertag = ? AND u.status IN ('active','unclaimed')", [tag]);
  let created = false;
  if (!user) {
    // Joueur sans compte : profil « invité », qu'il pourra récupérer plus tard
    const hash = await bcrypt.hash(randomToken(24), 4);
    const r = await query("INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'player', 'unclaimed')", [`invite-${randomToken(9)}@bracket.invalid`, hash]);
    await query('INSERT INTO profiles (user_id, gamertag, notification_prefs) VALUES (?,?,?)', [r.insertId, tag, JSON.stringify({ reminders: false, announcements: false, changes: false })]);
    user = { id: r.insertId };
    created = true;
  }
  const reg = await one('SELECT id, status FROM registrations WHERE tournament_id = ? AND user_id = ?', [t.id, user.id]);
  if (!reg) {
    await query("INSERT INTO registrations (tournament_id, user_id, status, form_data) VALUES (?, ?, 'confirmed', ?)", [t.id, user.id, JSON.stringify({ added_by: actorId, via: 'bracket' })]);
  } else if (reg.status !== 'confirmed') {
    await query("UPDATE registrations SET status = 'confirmed', cancelled_at = NULL WHERE id = ?", [reg.id]);
  }
  const ids = (await participantsOf(b.id)).map((p) => p.id);
  if (ids.includes(user.id)) throw conflict('Ce joueur est déjà dans le bracket.');
  await setSeeds(b.id, [...ids, user.id]);
  return { user_id: user.id, created };
}

/** Enregistre le score d'un match puis recalcule tout le bracket. */
export async function reportMatch(b, key, { winner_id, score1, score2 }, actorId) {
  if (b.status === 'setup') throw conflict("Lance d'abord le bracket.");
  const state = await bracketState(b);
  const m = state.matches.find((x) => x.key === key);
  if (!m) throw notFound('Match introuvable.');
  if (m.bye || m.state === 'pending' || m.p1 == null || m.p2 == null) throw conflict("Ce match n'est pas encore jouable (adversaire inconnu).");
  if (![m.p1, m.p2].includes(winner_id)) throw badRequest('Le vainqueur doit être un des deux joueurs du match.');
  const s1 = score1 ?? null;
  const s2 = score2 ?? null;
  if (s1 != null && s2 != null) {
    if (s1 === s2) throw badRequest('Égalité impossible : indique le vainqueur avec un score différent.');
    if ((s1 > s2 ? m.p1 : m.p2) !== winner_id) throw badRequest('Le score ne correspond pas au vainqueur choisi.');
  }
  await query(
    `INSERT INTO bracket_results (bracket_id, match_key, p1_id, p2_id, winner_id, score1, score2, reported_by) VALUES (?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE p1_id = VALUES(p1_id), p2_id = VALUES(p2_id), winner_id = VALUES(winner_id), score1 = VALUES(score1),
       score2 = VALUES(score2), reported_by = VALUES(reported_by), reported_at = UTC_TIMESTAMP()`,
    [b.id, key, m.p1, m.p2, winner_id, s1, s2, actorId],
  );
  return refresh(b);
}

export async function clearMatch(b, key) {
  if (b.status === 'setup') throw conflict("Le bracket n'est pas lancé.");
  await query('DELETE FROM bracket_results WHERE bracket_id = ? AND match_key = ?', [b.id, key]);
  return refresh(b);
}

/**
 * Recalcule : supprime les scores devenus invalides (correction en amont), met à jour le statut,
 * et écrit le classement final dans les résultats du tournoi dès que le bracket est terminé.
 */
async function refresh(b) {
  let state = await bracketState(b);
  if (state._stale.length) {
    await query(`DELETE FROM bracket_results WHERE bracket_id = ? AND match_key IN (${state._stale.map(() => '?').join(',')})`, [b.id, ...state._stale]);
    state = await bracketState(b);
  }
  const status = state.complete ? 'complete' : 'underway';
  if (status !== b.status) {
    await query(`UPDATE brackets SET status = ?, completed_at = ${status === 'complete' ? 'UTC_TIMESTAMP()' : 'NULL'} WHERE id = ?`, [status, b.id]);
  }
  if (state.complete) await writeResults(b.tournament_id, state.standings);
  return { ...state, bracket: { ...state.bracket, status } };
}

/** Classement final → résultats du tournoi (base des points du classement). */
export async function writeResults(tournamentId, standings) {
  const ranked = standings.filter((s) => s.rank);
  await query('DELETE FROM tournament_results WHERE tournament_id = ?', [tournamentId]);
  for (const s of ranked) {
    await query('INSERT INTO tournament_results (tournament_id, user_id, position, note) VALUES (?,?,?,?)', [tournamentId, s.id, s.rank, 'Bracket']);
  }
  return ranked.length;
}
