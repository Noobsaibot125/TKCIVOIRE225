import { config } from '../config.js';
import { query, one, json } from '../db.js';
import { sha256, randomToken } from '../utils/misc.js';
import { unauthorized, forbidden, notFound } from '../utils/errors.js';

export const SESSION_COOKIE = 'tci_session';

export const ORGANIZER_PERMISSIONS = ['create_tournaments', 'enter_results', 'send_notifications'];

export function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 3600 * 1000,
  };
}

export async function createSession(res, req, userId) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionTtlDays * 24 * 3600 * 1000);
  await query('INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at) VALUES (?,?,?,?,?)', [
    userId,
    sha256(token),
    (req.get('user-agent') || '').slice(0, 255),
    req.ip,
    expires,
  ]);
  await query('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [userId]);
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

/** Charge l'utilisateur courant (si session valide) dans req.user. */
export async function loadUser(req, res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return next();
    const row = await one(
      `SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.role, u.permissions, u.status, p.gamertag, p.display_name
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN profiles p ON p.user_id = u.id
        WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP()`,
      [sha256(token)],
    );
    if (!row || row.status !== 'active') {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return next();
    }
    req.user = {
      id: row.id,
      email: row.email,
      role: row.role,
      permissions: json(row.permissions, {}) || {},
      gamertag: row.gamertag,
      displayName: row.display_name,
      sessionId: row.session_id,
    };
    if (Date.now() - new Date(row.last_seen_at).getTime() > 10 * 60 * 1000) {
      query('UPDATE sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [row.session_id]).catch(() => {});
    }
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Protection CSRF simple : les requêtes qui modifient des données doivent
 * porter l'en-tête X-Requested-With (impossible à poser depuis un formulaire
 * tiers sans pré-vol CORS, lui-même limité à APP_URL).
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'tci') {
    return res.status(403).json({ error: 'Requête refusée (protection CSRF).' });
  }
  next();
}

export const requireAuth = (req, res, next) => (req.user ? next() : next(unauthorized()));

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden());
  next();
};

export const isAdmin = (user) => user?.role === 'admin';
export const isStaff = (user) => user?.role === 'admin' || user?.role === 'organizer';

/** Vérifie une permission d'organisateur (toujours vraie pour un admin). */
export function can(user, permission) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'organizer') return false;
  return Boolean(user.permissions?.[permission]);
}

export const requirePermission = (permission) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!can(req.user, permission)) return next(forbidden());
  next();
};

/** Un organisateur ne peut agir que sur les tournois dont il fait partie du staff. */
export async function canManageTournament(user, tournamentId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'organizer') return false;
  const row = await one('SELECT 1 AS ok FROM tournament_staff WHERE tournament_id = ? AND user_id = ?', [tournamentId, user.id]);
  return Boolean(row);
}

/** Charge le tournoi et vérifie le périmètre ; renvoie la ligne. */
export async function assertTournamentAccess(user, tournamentId) {
  const t = await one('SELECT * FROM tournaments WHERE id = ?', [tournamentId]);
  if (!t) throw notFound('Tournoi introuvable.');
  if (!(await canManageTournament(user, t.id))) throw forbidden("Ce tournoi n'est pas dans ton périmètre.");
  return t;
}
