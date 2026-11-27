// Codes à usage unique (6 chiffres) envoyés par e-mail.
import crypto from 'node:crypto';

export const OTP_TTL_MINUTES = 15;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_SECONDS = 60;

/** Code à 6 chiffres tiré uniformément (crypto). */
export const generateCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
export const newSalt = () => crypto.randomBytes(16).toString('hex');
export const hashCode = (code, salt) => crypto.createHash('sha256').update(`${salt}:${String(code).trim()}`).digest('hex');

/** Comparaison à temps constant. */
export function codeMatches(code, salt, expectedHash) {
  if (!/^\d{6}$/.test(String(code || '').trim())) return false;
  const a = Buffer.from(hashCode(code, salt), 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
