/* Service worker do Hub: abre offline e atualiza sozinho.
   Estratégia: rede primeiro para a página; pré-cache exato com ?v= dos
   CSS/JS para abrir offline na primeira visita. */
const CACHE = 'hub-v31';
const ARQUIVOS = [
  './', 'index.html', 'manifest.json?v=2',
  'css/base.css?v=56', 'css/conquistas.css?v=9', 'css/extras.css?v=3',
  'js/persistencia.js?v=1', 'js/core.js?v=29', 'js/catalogo.js?v=54', 'js/midias.js?v=25',
  'js/firebase.js?v=40', 'js/concluidas.js?v=19', 'js/conquistas.js?v=26', 'js/ids.js?v=5',
  'js/syncmerge.js?v=17', 'js/extras.js?v=21', 'js/app.js?v=9'
];
const ICONES = ['icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(async c => {
        await c.addAll(ARQUIVOS);
        await Promise.allSettled(ICONES.map(u => c.add(u)));
      })
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
      try {
        const resp = await fetch(e.request, ctrl ? {signal: ctrl.signal} : undefined);
        if (timer) clearTimeout(timer);
        if (resp.ok) {
          const copia = resp.clone();
          e.waitUntil(caches.open(CACHE).then(c => c.put('index.html', copia)));
          return resp;
        }
        return (await caches.match('index.html', {ignoreSearch: true})) || resp;
      } catch {
        if (timer) clearTimeout(timer);
        return caches.match('index.html', {ignoreSearch: true});
      }
    })());
    return;
  }
  if (url.searchParams.has('v')) {
    e.respondWith(
      caches.match(e.request).then(exato => {
        if (exato) return exato;
        return fetch(e.request).then(resp => {
          if (resp.ok) {
            const copia = resp.clone();
            e.waitUntil(caches.open(CACHE).then(async c => {
              const keys = await c.keys();
              await Promise.all(keys.filter(k => new URL(k.url).pathname === url.pathname).map(k => c.delete(k)));
              await c.put(e.request, copia);
            }));
            return resp;
          }
          return caches.match(e.request, {ignoreSearch: true}).then(cached => cached || resp);
        }).catch(() => caches.match(e.request, {ignoreSearch: true}));
      })
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(cacheado => {
      const rede = fetch(e.request).then(resp => {
        if (resp.ok) {
          const copia = resp.clone();
          e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)));
        }
        return resp;
      }).catch(() => cacheado);
      return cacheado || rede;
    })
  );
});
