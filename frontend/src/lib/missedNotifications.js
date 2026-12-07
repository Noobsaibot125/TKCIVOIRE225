// Rattrapage des notifications manquées DU JOUR.
// Quand le gamer ouvre l'application ou retrouve internet, les notifications d'aujourd'hui
// qu'il n'a pas encore lues et qui ne se sont jamais affichées sur cet appareil apparaissent
// en notifications flottantes. Celles de la veille ne sont jamais réaffichées (le serveur ne
// renvoie que les notifications du jour, Abidjan = UTC+0).
import { api } from './api.js';

// Partagé avec le service worker (sw.js) : notifications déjà affichées sur cet appareil
const SHOWN_CACHE = 'tci-shown';
const shownKey = (jobId) => `/__shown/${jobId}`;

let running = false;
let lastRun = 0;

export async function catchUpMissedNotifications({ minIntervalMs = 60000 } = {}) {
  if (running || Date.now() - lastRun < minIntervalMs) return 0;
  if (!('serviceWorker' in navigator) || !('caches' in window) || typeof Notification === 'undefined') return 0;
  if (Notification.permission !== 'granted' || !navigator.onLine) return 0;
  running = true;
  try {
    const reg = await navigator.serviceWorker.ready;
    const { notifications = [] } = await api.get('/me/notifications/missed');
    lastRun = Date.now();
    const cache = await caches.open(SHOWN_CACHE);
    let shown = 0;
    for (const n of notifications) {
      if (await cache.match(shownKey(n.jobId))) continue; // déjà reçue par push sur cet appareil
      const open = await reg.getNotifications({ tag: n.tag }).catch(() => []);
      if (open.length) continue;
      await reg.showNotification(n.title || "Tekken Côte d'Ivoire", {
        body: n.body || '',
        icon: n.icon || '/icons/icon-192.png?v=2',
        ...(n.image ? { image: n.image } : {}),
        badge: '/icons/badge-96.png?v=2',
        vibrate: [200, 100, 200],
        tag: n.tag,
        timestamp: new Date(n.created_at).getTime(),
        data: { url: n.url || '/' },
        lang: 'fr',
      });
      await cache.put(shownKey(n.jobId), new Response(String(Date.now())));
      shown++;
    }
    // Ménage : on oublie les notifications affichées il y a plus de 2 jours
    for (const req of await cache.keys()) {
      const at = Number(await (await cache.match(req))?.text());
      if (!at || Date.now() - at > 2 * 86400000) await cache.delete(req);
    }
    return shown;
  } catch {
    return 0; // hors connexion, session expirée… : nouvel essai au prochain retour
  } finally {
    running = false;
  }
}
