import { api } from './api.js';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /android/i.test(ua) ? 'Android' : isIos() ? 'iPhone/iPad' : /windows/i.test(ua) ? 'Windows' : /mac/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : 'Appareil';
  const br = /edg\//i.test(ua) ? 'Edge' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox|fxios/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'Navigateur';
  return `${br} · ${os}`;
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Demande l'autorisation (suite à une action de l'utilisateur) puis enregistre l'appareil. */
export async function enablePush(vapidPublicKey) {
  if (!pushSupported()) throw new Error("Ce navigateur ne prend pas en charge les notifications push.");
  if (!vapidPublicKey) throw new Error("Les notifications push ne sont pas encore configurées sur le serveur.");
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications bloquées. Autorise-les dans les réglages du navigateur pour ce site.'
        : 'Autorisation non accordée.',
    );
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) });
  }
  const json = sub.toJSON();
  await api.post('/me/push-subscriptions', { endpoint: json.endpoint, keys: json.keys, device_label: deviceLabel() });
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api.post('/me/push-subscriptions/revoke', { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/**
 * Autorisation déjà accordée sur ce navigateur : (ré)enregistre l'appareil sans rien demander
 * (nouvelle connexion, autre compte sur le même téléphone, abonnement expiré côté navigateur).
 */
export async function ensurePushRegistered(vapidPublicKey) {
  if (!pushSupported() || !vapidPublicKey || Notification.permission !== 'granted') return null;
  return enablePush(vapidPublicKey);
}
