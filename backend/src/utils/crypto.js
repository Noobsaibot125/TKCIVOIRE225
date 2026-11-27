// Chiffrement AES-256-GCM des jetons OAuth et clés API stockés en base.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from './errors.js';

function key() {
  const s = config.integrations.secret;
  if (!s) throw new HttpError(503, "INTEGRATIONS_SECRET n'est pas configuré sur le serveur : impossible d'enregistrer un compte lié.");
  return crypto.createHash('sha256').update(s).digest();
}

export function encrypt(plain) {
  if (plain == null || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function decrypt(payload) {
  if (!payload) return null;
  const [v, iv, tag, data] = String(payload).split(':');
  if (v !== 'v1') return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
