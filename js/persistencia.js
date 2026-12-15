/* ---------- persistência local: IndexedDB com fallback localStorage ----------
   O localStorage tem teto de ~5-10 MB e a biblioteca já passa de 3,7 MB.
   As chaves grandes (dados, conquistas, base/carimbos de sync, registros
   de envio, caches) moram no IndexedDB (centenas de MB); chaves pequenas
   e segredos de aparelho (prefs, vistas, chaves de API, psnKey/origem,
   flags) continuam no localStorage, como sempre.

   Como funciona:
   - Este script carrega ANTES de todos os outros e o index.html só carrega
     o resto do app depois que hubPersistenciaPronto resolve. Assim o app
     inteiro continua síncrono (lerJSON/gravarJSON) sobre um cache em
     memória hidratado do IndexedDB — sem reescrever o app.
   - Migração na primeira abertura: lê as chaves grandes do localStorage,
     grava tudo numa transação só no IndexedDB, relê e confere byte a
     byte, grava o marcador no localStorage e só então limpa as chaves
     grandes de lá. Qualquer falha antes do marcador = continua no
     localStorage, sem tocar em nada (o que ficou no IndexedDB é ignorado
     até uma migração completa; antes do marcador o localStorage manda,
     depois dele o IndexedDB manda).
   - Escrita: atualiza o cache na hora e enfileira a transação (serial,
     coalescendo escritas repetidas da mesma chave). Quem precisa de
     confirmação antes de avançar a base de sync (INV-2) chama
     persistenciaConfirmar(), que só resolve true quando a transação
     commitou e o valor persistido é o valor atual do cache. Falha de
     quota/erro marca a chave (hook pro core avisar no Diagnóstico) e a
     próxima escrita bem-sucedida limpa o aviso.
   - IndexedDB indisponível/bloqueado/erro antes da migração: modo
     localStorage integral, igual ao comportamento antigo. Depois da
     migração, se o IndexedDB sumir, o modo é 'erro' (visível no
     Diagnóstico) em vez de fingir uma biblioteca vazia do localStorage
     limpo — a guarda de sync protege a nuvem nesse estado.
   - Isto é só armazenamento local: o formato de sync não muda, então
     aparelho antigo não apaga dado novo nem vice-versa. */

var PERSISTENCIA_DB = 'hub-midias-persistencia-v1';
var PERSISTENCIA_STORE = 'kv';
var PERSISTENCIA_MARCADOR = 'hub-persistencia-idb-v1';
var CHAVES_PERSISTENCIA_IDB = [
  'hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
  'hub-midias-fundos-v1', 'hub-midias-colecoes-v1', 'hub-midias-perfil-v1',
  'hub-midias-fontes-v1', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1',
  'hub-midias-notif-v1', 'hub-midias-saiu-v1', 'hub-steam-headers-v1',
  'hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-carimbos-v1',
  'hub-sync-conflitos-v1', 'hub-sync-relogio-v1', 'hub-guarda-destrave-v1',
  'hub-conq-enviadas-v1', 'hub-conq-del-enviados-v1', 'hub-itens-enviados-v1'
];

var _pers = {
  modo: 'carregando', // 'indexeddb' | 'localStorage' | 'erro'
  db: null,
  cache: new Map(),      // chave -> string crua (valor atual, pode estar em voo)
  persistido: new Map(), // chave -> string crua confirmada no IndexedDB
  fila: [],              // jobs {k, iniciado, resolvers, promise}
  processando: false,
  falhas: new Map(),     // chave -> mensagem da última falha não recuperada
  erro: null,
  migradoEm: null,
  cancelado: false,
  hooksFalha: [],
  hooksRecuperacao: []
};

function persistenciaModo(){ return _pers.modo; }
function ehChavePersistenciaIdb(k){ return CHAVES_PERSISTENCIA_IDB.includes(k); }
function persistenciaAoFalhar(fn){ if (typeof fn === 'function') _pers.hooksFalha.push(fn); }
function persistenciaAoRecuperar(fn){ if (typeof fn === 'function') _pers.hooksRecuperacao.push(fn); }

function _persLsGet(k){ try { return localStorage.getItem(k); } catch { return null; } }
function _persBytes(s){
  const txt = String(s ?? '');
  try { return new TextEncoder().encode(txt).length; } catch { return txt.length; }
}
function _persRegistrarFalha(k, err){
  const msg = (err && err.message) || String(err || 'erro de armazenamento');
  _pers.falhas.set(k, msg);
  if (typeof window !== 'undefined') {
    window.__erroArmazenamento = _pers.modo === 'indexeddb'
      ? 'Armazenamento local cheio (IndexedDB). Exporte um backup e libere espaço.'
      : 'Armazenamento local cheio (localStorage). Exporte um backup e libere espaço.';
  }
  _pers.hooksFalha.forEach(fn => { try { fn(k, err); } catch {} });
}
function _persLimparFalha(k){
  if (!_pers.falhas.delete(k)) return;
  if (_pers.falhas.size === 0 && typeof window !== 'undefined') delete window.__erroArmazenamento;
  _pers.hooksRecuperacao.forEach(fn => { try { fn(k); } catch {} });
}

/* Leitura crua síncrona (cache em memória quando a chave mora no IDB). */
function persistenciaLerRaw(k){
  if (ehChavePersistenciaIdb(k)) {
    if (_pers.modo === 'indexeddb') return _pers.cache.has(k) ? _pers.cache.get(k) : null;
    if (_pers.modo === 'erro') return null;
  }
  return _persLsGet(k);
}

/* Escrita crua: true = aceita (no IDB, enfileirada; confirmação via
   persistenciaConfirmar). false = falhou já (localStorage cheio ou modo
   erro) e a chave ficou marcada como não persistida. */
function persistenciaGravarRaw(k, raw){
  const valor = String(raw);
  if (ehChavePersistenciaIdb(k) && _pers.modo === 'indexeddb') {
    _pers.cache.set(k, valor);
    _persEnfileirar(k);
    return true;
  }
  if (ehChavePersistenciaIdb(k) && _pers.modo === 'erro') {
    _persRegistrarFalha(k, new Error('IndexedDB indisponível depois da migração'));
    return false;
  }
  try {
    localStorage.setItem(k, valor);
    _persLimparFalha(k);
    return true;
  } catch (e) {
    _persRegistrarFalha(k, e);
    return false;
  }
}
function persistenciaRemoverRaw(k){
  if (ehChavePersistenciaIdb(k) && _pers.modo === 'indexeddb') {
    _pers.cache.delete(k);
    _persEnfileirar(k);
    return true;
  }
  if (ehChavePersistenciaIdb(k) && _pers.modo === 'erro') {
    _persRegistrarFalha(k, new Error('IndexedDB indisponível depois da migração'));
    return false;
  }
  try {
    localStorage.removeItem(k);
    _persLimparFalha(k);
    return true;
  } catch (e) {
    _persRegistrarFalha(k, e);
    return false;
  }
}

function _persEnfileirar(k){
  let job = _pers.fila.find(j => j.k === k && !j.iniciado);
  if (!job) {
    job = {k, iniciado: false, resolvers: []};
    job.promise = new Promise(r => job.resolvers.push(r));
    _pers.fila.push(job);
  }
  _persProcessarFila();
  return job.promise;
}
function _persValorCache(k){ return _pers.cache.has(k) ? _pers.cache.get(k) : null; }
async function _persProcessarFila(){
  if (_pers.processando) return;
  _pers.processando = true;
  try {
    while (_pers.fila.length) {
      const job = _pers.fila[0];
      job.iniciado = true;
      const raw = _persValorCache(job.k); // lê o cache ao iniciar: coalesce
      let ok = true, err = null;
      try { await _persIdbGravarUm(job.k, raw); } catch (e) { ok = false; err = e; }
      _pers.fila.shift();
      const aindaAtual = _persValorCache(job.k) === raw;
      if (ok) {
        if (raw === null) _pers.persistido.delete(job.k);
        else _pers.persistido.set(job.k, raw);
        if (aindaAtual) _persLimparFalha(job.k);
      } else if (aindaAtual) {
        _persRegistrarFalha(job.k, err);
      }
      job.resolvers.forEach(r => r(ok));
    }
  } finally {
    _pers.processando = false;
  }
}

/* Confirmação de escrita (INV-2): espera a fila drenar e confere que o
   valor persistido de cada chave pedida (ou de todas) é o valor atual.
   No modo localStorage a escrita já foi síncrona: true (quem chama
   confere as chaves não persistidas do core). */
async function persistenciaConfirmar(chaves){
  while (_pers.fila.length || _pers.processando) {
    const jobs = [..._pers.fila];
    if (!jobs.length) break;
    await Promise.all(jobs.map(j => j.promise));
  }
  if (_pers.modo === 'erro') return false;
  if (_pers.modo !== 'indexeddb') {
    // localStorage: escrita síncrona; confirma se nenhuma chave pedida
    // (ou nenhuma, sem lista) ficou marcada como falha.
    const alvoLs = Array.isArray(chaves) && chaves.length ? chaves : [..._pers.falhas.keys()];
    return !alvoLs.some(k => _pers.falhas.has(k));
  }
  const alvo = Array.isArray(chaves) && chaves.length
    ? chaves.filter(ehChavePersistenciaIdb)
    : [...new Set([..._pers.cache.keys(), ..._pers.persistido.keys()])];
  return alvo.every(k =>
    _persValorCache(k) === (_pers.persistido.has(k) ? _pers.persistido.get(k) : null)
    && !_pers.falhas.has(k));
}

function persistenciaInfo(){
  const chaves = [];
  let bytesIdb = 0, bytesLs = 0;
  if (_pers.modo === 'indexeddb') {
    _pers.cache.forEach((raw, k) => {
      const bytes = _persBytes(raw);
      bytesIdb += bytes;
      chaves.push({chave: k, bytes, onde: 'IndexedDB'});
    });
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const bytes = _persBytes(_persLsGet(k) || '');
      bytesLs += bytes;
      chaves.push({chave: k, bytes, onde: 'localStorage'});
    }
  } catch {}
  chaves.sort((a, b) => b.bytes - a.bytes);
  return {
    modo: _pers.modo,
    bytes: bytesIdb + bytesLs,
    bytesIndexedDB: bytesIdb,
    bytesLocalStorage: bytesLs,
    migradoEm: _pers.migradoEm,
    erro: _pers.erro,
    falhas: [..._pers.falhas.keys()],
    maioresChaves: chaves.slice(0, 8)
  };
}

/* ---------- IndexedDB (superfície mínima, testável com fake) ---------- */
function _persIdbAbrir(){
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(PERSISTENCIA_DB, 1); } catch (e) { reject(e); return; }
    let encerrado = false;
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PERSISTENCIA_STORE)) db.createObjectStore(PERSISTENCIA_STORE);
    };
    req.onsuccess = () => {
      if (encerrado) { try { req.result.close(); } catch {} return; }
      encerrado = true;
      resolve(req.result);
    };
    req.onerror = () => { if (!encerrado) { encerrado = true; reject(req.error || new Error('IndexedDB: erro ao abrir')); } };
    req.onblocked = () => { if (!encerrado) { encerrado = true; reject(new Error('IndexedDB bloqueado por outra aba')); } };
  });
}
function _persIdbTransacao(modo, fn){
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = _pers.db.transaction(PERSISTENCIA_STORE, modo); } catch (e) { reject(e); return; }
    let resultado;
    tx.oncomplete = () => resolve(resultado);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB: erro na transação'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB: transação abortada'));
    try { resultado = fn(tx.objectStore(PERSISTENCIA_STORE)); } catch (e) {
      try { tx.abort(); } catch {}
      reject(e);
    }
  });
}
function _persIdbLerTudo(){
  return _persIdbTransacao('readonly', store => {
    const mapa = new Map();
    const reqChaves = store.getAllKeys();
    const reqValores = store.getAll();
    // O resultado é montado no oncomplete da transação (ver _persIdbTransacao):
    // devolve o mapa e preenche quando as leituras voltam.
    let chaves = null, valores = null;
    const montar = () => {
      if (chaves && valores) chaves.forEach((k, i) => mapa.set(k, valores[i]));
    };
    reqChaves.onsuccess = () => { chaves = reqChaves.result; montar(); };
    reqValores.onsuccess = () => { valores = reqValores.result; montar(); };
    return mapa;
  });
}
function _persIdbGravarVarios(mapa){
  return _persIdbTransacao('readwrite', store => {
    mapa.forEach((raw, k) => { store.put(raw, k); });
  });
}
function _persIdbGravarUm(k, raw){
  return _persIdbTransacao('readwrite', store => {
    if (raw === null) store.delete(k);
    else store.put(raw, k);
  });
}

function _persLimparLocalStorageGrandes(){
  CHAVES_PERSISTENCIA_IDB.forEach(k => { try { localStorage.removeItem(k); } catch {} });
}
function _persDormir(ms){ return new Promise(r => setTimeout(r, ms)); }

async function _persIniciar(){
  const marcadorRaw = _persLsGet(PERSISTENCIA_MARCADOR);
  const jaMigrado = !!marcadorRaw;
  let marcador = null;
  try { marcador = marcadorRaw ? JSON.parse(marcadorRaw) : null; } catch {}
  if (typeof indexedDB === 'undefined' || !indexedDB) {
    _pers.modo = jaMigrado ? 'erro' : 'localStorage';
    if (jaMigrado) {
      _pers.erro = 'IndexedDB indisponível neste navegador, mas os dados já tinham migrado pra ele.';
      if (typeof window !== 'undefined') window.__erroArmazenamento = _pers.erro;
    }
    return persistenciaInfo();
  }
  let db = null, ultimoErro = null;
  const tentativas = jaMigrado ? 3 : 1;
  for (let i = 0; i < tentativas && !db; i++) {
    try { db = await _persIdbAbrir(); } catch (e) {
      ultimoErro = e;
      if (i + 1 < tentativas) await _persDormir(400 * (i + 1));
    }
  }
  if (!db) {
    _pers.modo = jaMigrado ? 'erro' : 'localStorage';
    _pers.erro = (ultimoErro && ultimoErro.message) || 'IndexedDB indisponível';
    if (jaMigrado && typeof window !== 'undefined') {
      window.__erroArmazenamento = 'Não consegui abrir o IndexedDB onde os dados moram: ' + _pers.erro;
    }
    return persistenciaInfo();
  }
  _pers.db = db;
  try { db.onversionchange = () => { try { db.close(); } catch {} }; } catch {}
  try {
    const existentes = await _persIdbLerTudo();
    if (jaMigrado) {
      CHAVES_PERSISTENCIA_IDB.forEach(k => {
        const v = existentes.get(k);
        if (typeof v === 'string') { _pers.cache.set(k, v); _pers.persistido.set(k, v); }
      });
      // Chave grande só no localStorage (aba antiga escreveu depois da
      // migração, ou chave nova numa atualização): sobe pro IDB em vez de
      // sumir na limpeza. Se os dois têm, o IDB manda (pós-marcador).
      const soLocal = new Map();
      CHAVES_PERSISTENCIA_IDB.forEach(k => {
        if (!_pers.cache.has(k)) {
          const v = _persLsGet(k);
          if (v !== null) soLocal.set(k, v);
        }
      });
      if (soLocal.size) {
        await _persIdbGravarVarios(soLocal);
        soLocal.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
      }
      _pers.migradoEm = (marcador && marcador.em) || null;
      _pers.modo = 'indexeddb';
      _persLimparLocalStorageGrandes();
      try {
        if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
          navigator.storage.persist().catch(() => {});
        }
      } catch {}
    } else {
      const doLocal = new Map();
      CHAVES_PERSISTENCIA_IDB.forEach(k => {
        const v = _persLsGet(k);
        if (v !== null) doLocal.set(k, v);
      });
      if (_pers.cancelado) throw new Error('migração cancelada por demora; segue no localStorage');
      await _persIdbGravarVarios(doLocal);
      const relido = await _persIdbLerTudo();
      for (const [k, v] of doLocal) {
        if (relido.get(k) !== v) throw new Error('verificação da migração falhou em ' + k);
      }
      if (_pers.cancelado) throw new Error('migração cancelada por demora; segue no localStorage');
      // Marcador + troca de modo + limpeza sem await no meio: um reload
      // aqui cai no caminho jaMigrado, com o IDB já verificado.
      localStorage.setItem(PERSISTENCIA_MARCADOR, JSON.stringify({em: Date.now(), chaves: [...doLocal.keys()]}));
      doLocal.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
      _pers.migradoEm = Date.now();
      _pers.modo = 'indexeddb';
      _persLimparLocalStorageGrandes();
      try {
        if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
          navigator.storage.persist().catch(() => {});
        }
      } catch {}
    }
  } catch (e) {
    _pers.erro = (e && e.message) || String(e);
    if (jaMigrado && _pers.cache.size === 0) {
      _pers.modo = 'erro';
      if (typeof window !== 'undefined') {
        window.__erroArmazenamento = 'Erro ao ler os dados do IndexedDB: ' + _pers.erro;
      }
    } else if (jaMigrado) {
      // Leitura principal deu certo (cache cheio); a falha foi num passo
      // seguinte. Segue no IDB com o erro visível em vez de esconder tudo.
      _pers.modo = 'indexeddb';
      if (typeof window !== 'undefined') {
        window.__erroArmazenamento = 'Erro parcial no IndexedDB: ' + _pers.erro;
      }
    } else if (_pers.modo !== 'indexeddb') {
      // Pré-marcador o localStorage continua intacto e mandando.
      _pers.modo = 'localStorage';
      _pers.cache.clear();
      _pers.persistido.clear();
    }
  }
  return persistenciaInfo();
}

/* Boot: sem marcador, demora demais = segue no localStorage nesta sessão
   (e cancela a migração pra ela não limpar o localStorage por baixo do
   app já rodando). Com marcador não há timeout: os dados moram no IDB. */
var hubPersistenciaPronto = (async () => {
  const jaMigrado = !!_persLsGet(PERSISTENCIA_MARCADOR);
  const inicio = _persIniciar().catch(e => {
    if (_pers.modo === 'carregando') _pers.modo = jaMigrado ? 'erro' : 'localStorage';
    _pers.erro = _pers.erro || ((e && e.message) || String(e));
    return persistenciaInfo();
  });
  if (jaMigrado) return inicio;
  let timer = null;
  const demora = new Promise(resolve => {
    timer = setTimeout(() => {
      _pers.cancelado = true;
      if (_pers.modo === 'carregando') _pers.modo = 'localStorage';
      _pers.erro = _pers.erro || 'IndexedDB demorou pra abrir; esta sessão segue no localStorage.';
      resolve(persistenciaInfo());
    }, 6000);
  });
  const info = await Promise.race([inicio, demora]);
  if (timer) clearTimeout(timer);
  return info;
})();

/* Ao esconder/fechar, garante que a fila de escrita está andando (as
   transações já enfileiradas commitam mesmo com a página fechando). */
try {
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') persistenciaConfirmar().catch(() => {});
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', () => { persistenciaConfirmar().catch(() => {}); });
  }
} catch {}

if (typeof globalThis !== 'undefined') {
  globalThis.HubPersistencia = {
    pronto: hubPersistenciaPronto,
    modo: persistenciaModo,
    lerRaw: persistenciaLerRaw,
    gravarRaw: persistenciaGravarRaw,
    removerRaw: persistenciaRemoverRaw,
    confirmar: persistenciaConfirmar,
    info: persistenciaInfo,
    aoFalhar: persistenciaAoFalhar,
    aoRecuperar: persistenciaAoRecuperar,
    chavesIdb: CHAVES_PERSISTENCIA_IDB,
    marcador: PERSISTENCIA_MARCADOR
  };
}
