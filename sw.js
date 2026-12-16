/* Service worker do Hub: abre offline e atualiza sozinho.
   Estratégia: rede primeiro para a página; pré-cache exato com ?v= dos
   CSS/JS para abrir offline na primeira visita.
   JS/CSS de OUTRA versão nunca é servido (sem ignoreSearch): misturar
   core antigo com index novo já abriu o Hub vazio em silêncio. Sem a
   versão exata no cache e sem rede, a falha é visível (504) — o index
   mostra o erro e bloqueia o sync em vez de fingir biblioteca vazia. */
const CACHE = 'hub-v48';
const ARQUIVOS = [
  './', 'index.html', 'manifest.json?v=2',
  'css/base.css?v=59', 'css/conquistas.css?v=9', 'css/extras.css?v=5',
  'js/persistencia.js?v=7', 'js/core.js?v=35', 'js/catalogo.js?v=60', 'js/midias.js?v=27',
  'js/firebase.js?v=54', 'js/concluidas.js?v=32', 'js/conquistas.js?v=37', 'js/ids.js?v=10',
  'js/syncmerge.js?v=32', 'js/extras.js?v=28', 'js/app.js?v=11'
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
      /* So apaga caches do Hub: outro projeto no mesmo dominio mantem os seus. */
      .then(chaves => Promise.all(chaves
        .filter(k => k !== CACHE && /^hub-v\d+$/.test(k))
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
function respostaVersaoIndisponivel(url){
  return new Response(
    'Versão exata de ' + url.pathname + ' indisponível offline. Recarregue com conexão.',
    {status: 504, headers: {'Content-Type': 'text/plain; charset=utf-8'}}
  );
}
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
        /* HTTP 500 nao mascara com index velho: erro do servidor aparece. */
        return resp.status >= 500 ? resp : ((await caches.match('index.html', {ignoreSearch: true})) || resp);
      } catch {
        if (timer) clearTimeout(timer);
        return caches.match('index.html', {ignoreSearch: true});
      }
    })());
    return;
  }
  const ehCodigo = /\.(?:js|css)$/.test(url.pathname);
  if (/manifest\.json$/.test(url.pathname)) {
    /* Manifest: rede primeiro (runtime novo nao fica preso no cache
       exato antigo); offline, so a versao exata pedida. */
    e.respondWith(
      fetch(e.request).then(resp => {
        if (resp.ok) {
          const copia = resp.clone();
          e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)));
        }
        return resp;
      }).catch(() => caches.match(e.request)
        .then(exato => exato || respostaVersaoIndisponivel(url)))
    );
    return;
  }
  if (url.searchParams.has('v') || ehCodigo) {
    // Código versionado: cache EXATO ou rede. Nunca outra versão.
    e.respondWith(
      caches.match(e.request).then(exato => {
        if (exato) return exato;
        return fetch(e.request).then(resp => {
          if (resp.ok) {
            /* So guarda se a URL exata e da lista DESTE SW; nunca apaga
               outras versoes (SW velho servindo apagava a versao nova
               do cache e o offline quebrava). */
            const caminho = url.pathname.split('/').slice(-2).join('/');
            const naLista = ARQUIVOS.some(a => a === caminho + url.search);
            if (naLista) {
              const copia = resp.clone();
              e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)));
            }
            return resp;
          }
          return ehCodigo ? respostaVersaoIndisponivel(url) : resp;
        }).catch(() => ehCodigo ? respostaVersaoIndisponivel(url) : caches.match(e.request, {ignoreSearch: true}));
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
