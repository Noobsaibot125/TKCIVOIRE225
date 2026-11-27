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
 * Envoie une notification Web Push.
 * @returns {{ ok: boolean, statusCode?: number, gone?: boolean, error?: string }}
 */
export async function sendPush(subscription, payload) {
  if (!ensureConfigured()) return { ok: false, skipped: true, error: 'VAPID non configuré' };
  try {
    const res = await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(payload),
      { TTL: 24 * 3600, urgency: 'high' },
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
