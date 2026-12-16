/* Service Worker autolimpante: remove caches antigos (hub-v*) e se desinstala. */
const CACHE = 'hub-v50';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves
        .filter(k => /^hub-v\d+$/.test(k))
        .map(k => caches.delete(k))))
      .then(() => self.registration.unregister())
  );
});
