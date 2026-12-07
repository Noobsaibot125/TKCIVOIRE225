/* Service worker - Tekken Côte d'Ivoire
 * - Met en cache le shell de l'application et les fichiers statiques (ouverture rapide).
 * - Ne met JAMAIS en cache les appels /api : une inscription exige le réseau (pas de simulation hors ligne).
 * - Reçoit et affiche les notifications Web Push.
 */
const VERSION = 'tci-v7';
// Notifications déjà affichées sur cet appareil (partagé avec src/lib/missedNotifications.js)
const SHOWN_CACHE = 'tci-shown';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png?v=2', '/icons/icon-512.png?v=2'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== SHOWN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // toujours réseau

  // Navigation : réseau d'abord, shell en cache si hors ligne
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }

  // Fichiers statiques (assets versionnés, icônes, affiches) : cache d'abord
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/uploads/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Tekken Côte d'Ivoire", body: event.data ? event.data.text() : '' };
  }
  // Mémorise la notification comme affichée : l'application ne la réaffichera pas au rattrapage
  const remember = data.jobId
    ? caches.open(SHOWN_CACHE).then((c) => c.put(`/__shown/${data.jobId}`, new Response(String(Date.now())))).catch(() => {})
    : Promise.resolve();
  event.waitUntil(Promise.all([remember,
    self.registration.showNotification(data.title || "Tekken Côte d'Ivoire", {
      body: data.body || '',
      // Miniature à droite : affiche du tournoi concerné, sinon le logo du site
      icon: data.icon || '/icons/icon-192.png?v=2',
      // Grande image quand on déplie la notification (Android)
      ...(data.image ? { image: data.image } : {}),
      // Petite icône en haut à gauche : silhouette blanche sur transparent (Android la colorise)
      badge: '/icons/badge-96.png?v=2',
      // Son + vibration et maintien à l'écran : le téléphone la traite comme une notification importante
      vibrate: [200, 100, 200, 100, 300],
      silent: false,
      requireInteraction: true,
      timestamp: Date.now(),
      // Même tag (ex. même tournoi) : la nouvelle remplace l'ancienne mais sonne et s'affiche à nouveau
      ...(data.tag ? { tag: data.tag, renotify: true } : {}),
      data: { url: data.url || '/' },
      lang: 'fr',
    }),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) {
          w.navigate(target);
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
