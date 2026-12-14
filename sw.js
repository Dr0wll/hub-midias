/* Service worker do Hub: abre offline e atualiza sozinho.
   Estratégia: rede primeiro para a página (versão nova chega rápido),
   cache como reserva offline; arquivos do app em cache com atualização
   em segundo plano. Ao publicar uma versão, suba o número do CACHE. */
const CACHE = 'hub-v12';
const ARQUIVOS = [
  './', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png',
  'css/base.css', 'css/social.css', 'css/temas.css', 'css/conquistas.css', 'css/extras.css',
  'js/core.js', 'js/catalogo.js', 'js/midias.js', 'js/firebase.js', 'js/concluidas.js',
  'js/social.js', 'js/conquistas.js', 'js/ids.js', 'js/syncmerge.js', 'js/extras.js', 'js/app.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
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
    e.respondWith(
      fetch(e.request)
        .then(resp => {
          const copia = resp.clone();
          caches.open(CACHE).then(c => c.put('index.html', copia));
          return resp;
        })
        .catch(() => caches.match('index.html', {ignoreSearch: true}))
    );
    return;
  }
  if (url.searchParams.has('v')) {
    e.respondWith(
      caches.match(e.request).then(exato => {
        if (exato) return exato;
        return fetch(e.request).then(resp => {
          if (resp.ok) {
            const copia = resp.clone();
            caches.open(CACHE).then(async c => {
              const keys = await c.keys();
              await Promise.all(keys.filter(k => new URL(k.url).pathname === url.pathname).map(k => c.delete(k)));
              await c.put(e.request, copia);
            });
          }
          return resp;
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
          caches.open(CACHE).then(c => c.put(e.request, copia));
        }
        return resp;
      }).catch(() => cacheado);
      return cacheado || rede;
    })
  );
});
