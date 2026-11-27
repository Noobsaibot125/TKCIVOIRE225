import { query, one, json, tx } from '../db.js';
import { getSetting } from './settings.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';

export const STATUS_LABELS = {
  draft: 'Brouillon',
  open: 'Inscriptions ouvertes',
  closed: 'Inscriptions closes',
  completed: 'Terminé',
  cancelled: 'Annulé',
};

/** Transitions de statut autorisées (contrôle des effets associés côté API). */
export const STATUS_TRANSITIONS = {
  draft: ['open', 'cancelled'],
  open: ['closed', 'cancelled', 'draft'],
  closed: ['open', 'completed', 'cancelled'],
  completed: ['closed'],
  cancelled: ['draft'],
};

export async function registrationCounts(ids) {
  if (!ids.length) return {};
  const rows = await query(
    `SELECT tournament_id,
            SUM(status = 'confirmed') AS confirmed,
            SUM(status = 'waitlisted') AS waitlisted,
            SUM(status = 'pending') AS pending
       FROM registrations WHERE tournament_id IN (${ids.map(() => '?').join(',')}) GROUP BY tournament_id`,
    ids,
  );
  const out = {};
  for (const r of rows) out[r.tournament_id] = { confirmed: Number(r.confirmed), waitlisted: Number(r.waitlisted), pending: Number(r.pending) };
  return out;
}

/** État d'inscription affiché au joueur. */
export function registrationState(t, counts = { confirmed: 0 }, now = new Date()) {
  if (t.status === 'cancelled') return 'cancelled';
  if (t.status === 'completed') return 'completed';
  if (t.status !== 'open') return 'closed';
  if (t.registration_deadline && new Date(t.registration_deadline) < now) return 'closed';
  if (new Date(t.starts_at) < now) return 'closed';
  if (t.capacity && counts.confirmed >= t.capacity) return t.waitlist_enabled ? 'waitlist' : 'full';
  return 'open';
}

export async function registrationFields(t) {
  const defaults = await getSetting('default_registration_fields');
  return { ...defaults, ...(json(t.registration_fields, {}) || {}) };
}

/** Nom lisible du site d'inscription externe (start.gg, Challonge…), d'après l'URL. */
export function providerOf(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host.endsWith('start.gg') || host.endsWith('smash.gg')) return 'start.gg';
    if (host.endsWith('challonge.com')) return 'Challonge';
    if (host.endsWith('tonamel.com')) return 'Tonamel';
    if (host.includes('google.com') || host === 'forms.gle') return 'Google Forms';
    return host;
  } catch {
    return null;
  }
}

export function serializeTournament(t, counts = {}) {
  const c = { confirmed: 0, waitlisted: 0, pending: 0, ...(counts || {}) };
  return {
    ...t,
    registration_fields: json(t.registration_fields, null),
    waitlist_enabled: Boolean(t.waitlist_enabled),
    allow_unregister: Boolean(t.allow_unregister),
    is_featured: Boolean(t.is_featured),
    is_demo: Boolean(t.is_demo),
    auto_sync: t.auto_sync === undefined ? undefined : Boolean(t.auto_sync),
    is_external: Boolean(t.source && t.source !== 'manual'),
    registration_provider: providerOf(t.registration_url),
    counts: c,
    spots_left: t.capacity ? Math.max(0, t.capacity - c.confirmed) : null,
    registration_state: registrationState(t, c),
  };
}

async function logHistory(conn, registrationId, actorId, action, from, to, details = null) {
  await conn.query(
    'INSERT INTO registration_history (registration_id, actor_id, action, from_status, to_status, details) VALUES (?,?,?,?,?,?)',
    [registrationId, actorId, action, from, to, details ? JSON.stringify(details) : null],
  );
}

/** Inscription d'un joueur (transactionnelle : verrou sur le tournoi pour la capacité). */
export async function registerPlayer(user, tournamentId, formData, rulesAccepted) {
  if (!rulesAccepted) throw badRequest('Tu dois accepter le règlement du tournoi.', { rules_accepted: 'Obligatoire' });
  return tx(async (conn) => {
    const [[t]] = await conn.query('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [tournamentId]);
    if (!t || t.status === 'draft') throw notFound('Tournoi introuvable.');
    // Un organisateur n'est jamais joueur : ni à son tournoi, ni ailleurs. L'équipe d'un tournoi ne peut pas s'y inscrire.
    const [[staff]] = await conn.query('SELECT 1 AS ok FROM tournament_staff WHERE tournament_id = ? AND user_id = ?', [t.id, user.id]);
    if (staff) throw forbidden("Tu fais partie de l'organisation de ce tournoi : tu ne peux pas t'y inscrire comme joueur.");
    if (user.role === 'organizer') throw forbidden("Les comptes organisateur ne peuvent pas s'inscrire aux tournois : crée un compte gamer pour jouer.");
    if (user.role === 'admin') throw forbidden("Les comptes administrateur ne peuvent pas s'inscrire aux tournois : crée un compte gamer pour jouer.");
    if (t.source && t.source !== 'manual') {
      throw conflict(`Les inscriptions à ce tournoi se font directement sur ${t.source === 'startgg' ? 'start.gg' : 'Challonge'}.`);
    }
    const [[cnt]] = await conn.query("SELECT COUNT(*) AS n FROM registrations WHERE tournament_id = ? AND status = 'confirmed'", [t.id]);
    const state = registrationState(t, { confirmed: Number(cnt.n) });
    if (state === 'full') throw conflict('Ce tournoi est complet.');
    if (!['open', 'waitlist'].includes(state)) throw conflict('Les inscriptions à ce tournoi ne sont pas ouvertes.');

    const newStatus = state === 'waitlist' ? 'waitlisted' : 'confirmed';
    const [[existing]] = await conn.query('SELECT * FROM registrations WHERE tournament_id = ? AND user_id = ? FOR UPDATE', [t.id, user.id]);
    if (existing && existing.status !== 'cancelled') {
      throw conflict('Tu es déjà inscrit à ce tournoi.');
    }
    let regId;
    if (existing) {
      await conn.query(
        'UPDATE registrations SET status = ?, form_data = ?, rules_accepted_at = UTC_TIMESTAMP(), cancelled_at = NULL WHERE id = ?',
        [newStatus, JSON.stringify(formData), existing.id],
      );
      regId = existing.id;
      await logHistory(conn, regId, user.id, 'reinscription', 'cancelled', newStatus);
    } else {
      try {
        const [r] = await conn.query(
          'INSERT INTO registrations (tournament_id, user_id, status, form_data, rules_accepted_at) VALUES (?,?,?,?,UTC_TIMESTAMP())',
          [t.id, user.id, newStatus, JSON.stringify(formData)],
        );
        regId = r.insertId;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw conflict('Tu es déjà inscrit à ce tournoi.');
        throw err;
      }
      await logHistory(conn, regId, user.id, 'inscription', null, newStatus);
    }
    return { id: regId, status: newStatus };
  });
}

/** Promeut le premier joueur en liste d'attente si une place se libère. */
async function promoteWaitlist(conn, t, actorId) {
  if (!t.capacity) return null;
  const [[cnt]] = await conn.query("SELECT COUNT(*) AS n FROM registrations WHERE tournament_id = ? AND status = 'confirmed'", [t.id]);
  if (Number(cnt.n) >= t.capacity) return null;
  const [[next]] = await conn.query(
    "SELECT * FROM registrations WHERE tournament_id = ? AND status = 'waitlisted' ORDER BY created_at, id LIMIT 1 FOR UPDATE",
    [t.id],
  );
  if (!next) return null;
  await conn.query("UPDATE registrations SET status = 'confirmed' WHERE id = ?", [next.id]);
  await logHistory(conn, next.id, actorId, 'promotion_liste_attente', 'waitlisted', 'confirmed');
  return next.user_id;
}

export async function unregisterPlayer(user, tournamentId) {
  return tx(async (conn) => {
    const [[t]] = await conn.query('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [tournamentId]);
    if (!t) throw notFound('Tournoi introuvable.');
    const [[reg]] = await conn.query('SELECT * FROM registrations WHERE tournament_id = ? AND user_id = ? FOR UPDATE', [t.id, user.id]);
    if (!reg || reg.status === 'cancelled') throw notFound("Tu n'es pas inscrit à ce tournoi.");
    if (!t.allow_unregister) throw forbidden("La désinscription n'est pas autorisée pour ce tournoi. Contacte l'organisation.");
    if (!['open', 'closed'].includes(t.status) || new Date(t.starts_at) <= new Date()) {
      throw forbidden('Il est trop tard pour se désinscrire de ce tournoi.');
    }
    await conn.query("UPDATE registrations SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP() WHERE id = ?", [reg.id]);
    await logHistory(conn, reg.id, user.id, 'desinscription', reg.status, 'cancelled');
    if (reg.status === 'confirmed') await promoteWaitlist(conn, t, user.id);
    return { id: reg.id, status: 'cancelled' };
  });
}

/** Changement de statut d'une inscription par l'organisation. */
export async function setRegistrationStatus(actor, registrationId, status) {
  return tx(async (conn) => {
    const [[reg]] = await conn.query('SELECT * FROM registrations WHERE id = ? FOR UPDATE', [registrationId]);
    if (!reg) throw notFound('Inscription introuvable.');
    if (reg.status === status) return reg;
    const [[t]] = await conn.query('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [reg.tournament_id]);
    if (status === 'confirmed' && t.capacity) {
      const [[cnt]] = await conn.query("SELECT COUNT(*) AS n FROM registrations WHERE tournament_id = ? AND status = 'confirmed'", [t.id]);
      if (Number(cnt.n) >= t.capacity) throw conflict('Capacité maximale atteinte : impossible de confirmer cette inscription.');
    }
    await conn.query("UPDATE registrations SET status = ?, cancelled_at = IF(? = 'cancelled', UTC_TIMESTAMP(), NULL) WHERE id = ?", [
      status,
      status,
      reg.id,
    ]);
    await logHistory(conn, reg.id, actor.id, 'modification_organisateur', reg.status, status);
    if (reg.status === 'confirmed' && status !== 'confirmed') await promoteWaitlist(conn, t, actor.id);
    return { ...reg, status };
  });
}

export async function findPublicTournament(idOrSlug) {
  const isId = /^\d+$/.test(String(idOrSlug));
  return one(`SELECT * FROM public_tournaments WHERE ${isId ? 'id' : 'slug'} = ?`, [idOrSlug]);
}
