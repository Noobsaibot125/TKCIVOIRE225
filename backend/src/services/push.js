import webpush from 'web-push';
import { config, pushEnabled } from '../config.js';

let configured = false;
function ensureConfigured() {
  if (!configured && pushEnabled()) {
    webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
    configured = true;
  }
  return configured;
}

/**
 * Durée de conservation d'une notification par le service push (Google, Apple…) quand le
 * téléphone est éteint ou hors connexion : jusqu'à minuit (Abidjan = UTC+0). À la reconnexion,
 * le téléphone reçoit les notifications manquées DU JOUR ; celles de la veille sont abandonnées.
 */
export function ttlUntilEndOfDay(now = new Date()) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.floor((midnight - now.getTime()) / 1000));
}

/**
 * Envoie une notification Web Push.
 * @returns {{ ok: boolean, statusCode?: number, gone?: boolean, error?: string }}
 */
export async function sendPush(subscription, payload) {
  if (!ensureConfigured()) return { ok: false, skipped: true, error: 'VAPID non configuré' };
  try {
    const res = await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(payload),
      { TTL: ttlUntilEndOfDay(), urgency: 'high' },
    );
    return { ok: true, statusCode: res.statusCode };
  } catch (err) {
    const statusCode = err.statusCode || null;
    return {
      ok: false,
      statusCode,
      // 404/410 : abonnement expiré ou révoqué côté navigateur
      gone: statusCode === 404 || statusCode === 410,
      error: (err.body || err.message || 'Erreur inconnue').toString().slice(0, 480),
    };
  }
}
