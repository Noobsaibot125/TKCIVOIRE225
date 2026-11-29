import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'Connexion requise.') => new HttpError(401, msg);
export const forbidden = (msg = "Tu n'as pas l'autorisation d'effectuer cette action.") => new HttpError(403, msg);
export const notFound = (msg = 'Élément introuvable.') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);

/** Enveloppe un handler async pour transmettre les erreurs à Express. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// eslint-disable-next-line no-unused-vars
// Dernières erreurs serveur (en mémoire) : affichées dans Admin → Paramètres → État du système
const RECENT_MAX = 50;
const recent = [];
export function recordServerError(err, context = '') {
  recent.unshift({ at: new Date().toISOString(), context, message: String(err?.message || err).slice(0, 300) });
  recent.length = Math.min(recent.length, RECENT_MAX);
}
export const recentServerErrors = () => recent.slice();

export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    return res.status(400).json({ error: 'Certains champs sont invalides.', fields });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { fields: err.details } : {}) });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Fichier trop volumineux.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Requête mal formée.' });
  }
  console.error('[erreur]', err);
  recordServerError(err, `${req.method} ${req.originalUrl.split('?')[0]}`);
  return res.status(500).json({ error: 'Une erreur interne est survenue. Réessaie dans quelques instants.' });
}
