/* ---------- notificações ---------- */
/* Fallback se o core não carregou (testes isolados): no app quem define
   lerRawLocal/gravarRawLocal/removerRawLocal é o core, sobre a camada de
   persistência (IndexedDB/localStorage). */
if (typeof lerRawLocal !== 'function') var lerRawLocal = k => { try { return localStorage.getItem(k); } catch { return null; } };
if (typeof gravarRawLocal !== 'function') var gravarRawLocal = (k, raw) => { try { localStorage.setItem(k, raw); return true; } catch { return false; } };
if (typeof suspenderAgendamentoEnvio === 'undefined') var suspenderAgendamentoEnvio = false;
if (typeof removerRawLocal !== 'function') var removerRawLocal = k => { try { localStorage.removeItem(k); return true; } catch { return false; } };

const NOTIF_KEY = 'hub-midias-notif-v1';
let notifs = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(NOTIF_KEY, [], 'array') : lerJSON(NOTIF_KEY, []);
if (!Array.isArray(notifs)) notifs = [];
let ultimoSinoN = null;
function notificar(texto, key){
  notifs.unshift({id: Date.now() + Math.random().toString(36).slice(2, 6), t: Date.now(), texto, key: key || null, lida: false});
  notifs = notifs.slice(0, 200);
  gravarJSON(NOTIF_KEY, notifs);
  atualizarSino();
}
function atualizarSino(){
  const n = notifs.filter(x => !x.lida).length;
  const el = document.getElementById('sinoN');
  el.textContent = n; el.hidden = !n;
  if (n > 0 && n !== ultimoSinoN) {
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  ultimoSinoN = n;
}
function atualizarTituloAba(){
  document.title = tituloHubAtual();
}
function feedbackUI(tipo = 'tap'){
  if (!prefs.feedbackSensorial) return;
  try {
    if (navigator.vibrate) {
      const vib = tipo === 'nota10' ? [12, 24, 12, 24, 20] : (tipo === 'concluir' ? [10, 32, 16] : (tipo === 'duelo' ? 12 : 8));
      navigator.vibrate(vib);
    }
  } catch(e){}
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = window.__hubAudioCtx || (window.__hubAudioCtx = new Ctx());
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const agora = ctx.currentTime;
    const tocar = (freq, delay, dur, pico, wave = 'sine', freqFim = null) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, agora + delay);
      if (freqFim) osc.frequency.exponentialRampToValueAtTime(freqFim, agora + delay + dur);
      gain.gain.setValueAtTime(0.0001, agora + delay);
      gain.gain.exponentialRampToValueAtTime(pico, agora + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, agora + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(agora + delay);
      osc.stop(agora + delay + dur + 0.015);
    };
    if (tipo === 'concluir') {
      [523.25, 659.25, 783.99].forEach((f, idx) => tocar(f, idx * 0.055, 0.14, 0.03, 'sine'));
    } else if (tipo === 'nota10') {
      [659.25, 783.99, 987.77, 1318.51].forEach((f, idx) => tocar(f, idx * 0.045, 0.16, 0.026, 'triangle'));
    } else if (tipo === 'duelo') {
      tocar(392, 0, 0.07, 0.024, 'sine');
      tocar(587.33, 0.05, 0.09, 0.024, 'sine');
    } else {
      tocar(440, 0, 0.045, 0.02, 'sine', 520);
    }
  } catch(e){}
}
function abrirAcaoNotif(key){
  if (!key) return;
  if (!ITEMS.some(i => i.key === key)) return toast('Esse item não existe mais.');
  abrir(key);
}
function renderNotifs(){
  const ul = document.getElementById('notif-lista');
  ul.innerHTML = notifs.length ? notifs.map(n => `<li class="notif${n.lida ? '' : ' nova'}">
      <button type="button" class="notif-corpo" data-notif-id="${esc(n.id)}" data-abrir="${esc(n.key || '')}"${n.key ? '' : ' disabled'}>
        <span>${esc(n.texto)}</span>
        <small>${new Date(n.t).toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'})}</small>
      </button></li>`).join('') : '<li class="vazio">Nenhuma notificação ainda.</li>';
}
function iniciarNotif(){
  const dlg = document.getElementById('notif');
  document.getElementById('sino').addEventListener('click', () => { renderNotifs(); dlg.showModal(); });
  dlg.querySelector('[data-fechar-notif]').addEventListener('click', () => fecharDialogo(dlg));
  document.getElementById('notif-lidas').addEventListener('click', () => {
    notifs.forEach(n => n.lida = true); gravarJSON(NOTIF_KEY, notifs); atualizarSino(); renderNotifs();
  });
  document.getElementById('notif-limpar').addEventListener('click', () => {
    notifs = []; gravarJSON(NOTIF_KEY, notifs); atualizarSino(); renderNotifs();
  });
  document.getElementById('notif-lista').addEventListener('click', e => {
    const b = e.target.closest('[data-abrir]'); if (!b || !b.dataset.abrir) return;
    const obj = notifs.find(x => String(x.id) === String(b.dataset.notifId));
    if (obj && !obj.lida) { obj.lida = true; gravarJSON(NOTIF_KEY, notifs); atualizarSino(); }
    dlg.close();
    abrirAcaoNotif(b.dataset.abrir);
  });
  atualizarSino();
}

/* ---------- sincronização com Firebase ---------- */
const COLECOES_KEY = 'hub-midias-colecoes-v1';
let colecoes = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(COLECOES_KEY, [], 'array') : lerJSON(COLECOES_KEY, []);
if (!Array.isArray(colecoes)) colecoes = [];
/* Helpers de mapa por nome (id 'toString'/'__proto__' é jogo legítimo):
   leitura só com hasOwn, escrita sem trocar protótipo. */
function definirMapaFb(obj, k, v){
  Object.defineProperty(obj, k, {value: v, enumerable: true, writable: true, configurable: true});
}
function lerMapaFb(obj, k){
  return (obj && typeof obj === 'object' && Object.hasOwn(obj, k)) ? obj[k] : undefined;
}
const CAMPOS_SEGREDO_FB = new Set(['psnkey', 'sgdb', 'apikey', 'api_key', 'token', 'accesstoken', 'senha', 'password', 'secret', 'chaves', 'npsso']);
function clonarDesconhecidoFb(v, orcamento, prof = 0){
  if (v === null || typeof v === 'boolean') { orcamento.restante -= 5; return v; }
  if (typeof v === 'number') { orcamento.restante -= 12; return Number.isFinite(v) ? v : null; }
  if (typeof v === 'string') {
    const t = v.slice(0, Math.max(0, Math.min(2000, orcamento.restante)));
    orcamento.restante -= t.length + 2;
    return t;
  }
  if (prof >= 3 || typeof v !== 'object' || orcamento.restante <= 0) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    for (const el of v.slice(0, 200)) {
      if (orcamento.restante <= 0) break;
      const cl = clonarDesconhecidoFb(el, orcamento, prof + 1);
      if (cl !== undefined) out.push(cl);
    }
    return out;
  }
  const out = {};
  let n = 0;
  for (const [k, val] of Object.entries(v)) {
    if (k === '__proto__' || k.includes('|') || k.length > 80 || CAMPOS_SEGREDO_FB.has(k.toLowerCase())) continue;
    if (++n > 50 || orcamento.restante <= 0) break;
    orcamento.restante -= k.length + 3;
    const cl = clonarDesconhecidoFb(val, orcamento, prof + 1);
    if (cl !== undefined) definirMapaFb(out, k, cl);
  }
  return out;
}
function preservarDesconhecidosFb(origem, destino, conhecidos, tetoBytes){
  if (!origem || typeof origem !== 'object' || Array.isArray(origem)) return destino;
  const orcamento = {restante: tetoBytes};
  let n = 0;
  for (const [k, v] of Object.entries(origem)) {
    if (conhecidos.has(k) || k === '__proto__' || k.includes('|') || k.length > 80
        || CAMPOS_SEGREDO_FB.has(k.toLowerCase())) continue;
    if (++n > 32 || orcamento.restante <= 0) break;
    orcamento.restante -= k.length + 3;
    const cl = clonarDesconhecidoFb(v, orcamento);
    if (cl !== undefined) definirMapaFb(destino, k, cl);
  }
  return destino;
}
/* Última trava antes de qualquer set/batch no Firestore: o SDK recusa
   array dentro de array ("Nested arrays are not supported"), undefined,
   função e NaN/Infinity — um único campo assim (ex.: naoDuplicados
   legado [[...]] ou campo desconhecido de versão futura) derrubava o
   envio inteiro pra sempre. Aqui: array aninhado direto vira {itens:[...]}
   (preserva o dado), undefined/função saem do objeto (null no array),
   número não-finito vira null, Date inválida vira null. */
function prepararParaFirestore(v){
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  if (Array.isArray(v)) {
    return v.map(el => {
      if (Array.isArray(el)) return {itens: prepararParaFirestore(el)};
      const cl = prepararParaFirestore(el);
      return cl === undefined ? null : cl;
    });
  }
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === '__proto__') continue;
      const cl = prepararParaFirestore(val);
      if (cl !== undefined) definirMapaFb(out, k, cl);
    }
    return out;
  }
  return undefined;
}
const CONQUISTAS_KEY = 'hub-midias-conquistas-v1';
const _achsDecodeCache = new Map();
function decodificarAchs(ent){
  if (!ent || typeof ent !== 'object') return null;
  if (Array.isArray(ent.achs)) return ent.achs;
  const raw = typeof ent.achsStr === 'string' ? ent.achsStr : (typeof ent.achs === 'string' ? ent.achs : '');
  if (!raw) return null;
  if (_achsDecodeCache.has(raw)) return _achsDecodeCache.get(raw);
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      if (_achsDecodeCache.size > 1000) _achsDecodeCache.clear();
      _achsDecodeCache.set(raw, arr);
      return arr;
    }
  } catch {}
  return null;
}
function sanitizarConquistasParaSync(obj){
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const toInt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  const out = {};
  let qtdJogos = 0;
  for (const [id, ent] of Object.entries(obj)) {
    if (!ent || typeof ent !== 'object' || Array.isArray(ent)) continue;
    if (!id || id.length > 160) continue;
    if (++qtdJogos > 5000) break;
    const item = {
      n: String(ent.n || '').slice(0, 300),
      tot: toInt(ent.tot),
      done: toInt(ent.done),
      ult: toInt(ent.ult)
    };
    if (ent.online) item.online = 1;
    if (ent.psn) item.psn = 1;
    if (ent.platina) item.platina = 1;
    if (ent.plat) item.plat = String(ent.plat).slice(0, 40);
    if (ent.svc) item.svc = String(ent.svc).slice(0, 40);
    if (ent.img) item.img = String(ent.img).slice(0, 2048);
    let arr = null;
    if (typeof ent.achsStr === 'string' && ent.achsStr.length > 2 && ent.achsStr.length <= 1024 * 1024) {
      try { arr = JSON.parse(ent.achsStr); } catch { arr = null; }
    } else if (Array.isArray(ent.achs) && ent.achs.length) {
      arr = ent.achs;
    }
    if (Array.isArray(arr)) {
      const limpo = arr
        .filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null)
        .slice(0, 2000)
        .map(a => a.slice(0, 12).map((v, i) => typeof v === 'string' ? v.slice(0, i === 0 ? 500 : 2048) : v));
      if (limpo.length) {
        const serializada = JSON.stringify(limpo);
        /* Teto por jogo: lista absurda não recria documento >1 MiB; o
           resumo acumulativo (tot/done) fica mesmo sem a lista. */
        if (serializada.length <= 512 * 1024) item.achsStr = serializada;
        item.tot = Math.max(item.tot, limpo.length);
      }
    }
    if (item.tot > 0 && item.done > item.tot) item.done = item.tot;
    preservarDesconhecidosFb(ent, item,
      new Set(['n', 'tot', 'done', 'ult', 'online', 'psn', 'platina', 'plat', 'svc', 'img', 'achs', 'achsStr']), 4096);
    definirMapaFb(out, id, item);
  }
  return out;
}
const rawConqSyncInit = lerJSON(CONQUISTAS_KEY, {});
let conquistasSync = sanitizarConquistasParaSync(rawConqSyncInit);
if (rawConqSyncInit && typeof rawConqSyncInit === 'object' && !Array.isArray(rawConqSyncInit) && Object.values(rawConqSyncInit).some(v => v && Array.isArray(v.achs))) {
  gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
}
const CONQ_CFG_KEY = 'hub-midias-conq-cfg-v1';
function normalizarChaves(v){
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const out = {};
  for (const k of ['tmdb', 'igdbId', 'igdbTok', 'proxyIgdb', 'omdb', 'sgdb', 'rawg']) {
    const val = typeof o[k] === 'string' ? o[k].trim() : '';
    if (val) out[k] = val;
  }
  return out;
}
/* Sanitiza a cfg de conquistas (entrada de sync/backup/carga local):
   mapas por jogo com hasOwn/defineProperty (id 'toString'/'__proto__'
   não some nem é tratado como removido), valores numéricos finitos,
   tetos de quantidade/tamanho e campo desconhecido preservado com teto. */
function normalizarConqCfg(v){
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const ehObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const idOk = k => typeof k === 'string' && k.length >= 1 && k.length <= 160;
  const banners = {};
  let bytesBanners = 0;
  if (ehObj(o.banners)) {
    let n = 0;
    for (const [k, u] of Object.entries(o.banners)) {
      const val = typeof u === 'string' ? u.trim() : '';
      if (!idOk(k) || !/^https?:\/\//i.test(val) || val.length > 2048) continue;
      if (++n > 2000 || (bytesBanners += k.length + val.length) > 128 * 1024) break;
      definirMapaFb(banners, k, val);
    }
  }
  const mapaNumerico = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let n = 0;
    for (const [k, val] of Object.entries(raw)) {
      if (!idOk(k)) continue;
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) continue;
      if (++n > 5000) break;
      definirMapaFb(out, k, Math.floor(num));
    }
    return out;
  };
  const mapaAninhado = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let nApps = 0, nTotal = 0;
    for (const [appId, sub] of Object.entries(raw)) {
      if (!idOk(appId) || !ehObj(sub)) continue;
      if (++nApps > 2000) break;
      const subOut = {};
      for (const [idx, val] of Object.entries(sub)) {
        if (!/^\d{1,6}$/.test(idx)) continue;
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) continue;
        if (++nTotal > 20000) break;
        definirMapaFb(subOut, idx, Math.floor(num));
      }
      if (Object.keys(subOut).length) definirMapaFb(out, appId, subOut);
    }
    return out;
  };
  /* Overrides por identidade (a[8]): chave e o api_name/trophyId em
     minusculas, sem espacos nem '|' (caminho de carimbo), com tetos. */
  const mapaAninhadoId = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let nApps = 0, nTotal = 0;
    for (const [appId, sub] of Object.entries(raw)) {
      if (!idOk(appId) || !ehObj(sub)) continue;
      if (++nApps > 2000) break;
      const subOut = {};
      for (const [ident, val] of Object.entries(sub)) {
        if (!ident || ident.length > 160 || /[\s|]/.test(ident)) continue;
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) continue;
        if (++nTotal > 20000) break;
        definirMapaFb(subOut, ident.toLowerCase(), Math.floor(num));
      }
      if (Object.keys(subOut).length) definirMapaFb(out, appId, subOut);
    }
    return out;
  };
  const psnWorker = typeof urlWorkerSegura === 'function'
    ? urlWorkerSegura(o.psnWorker)
    : ((typeof o.psnWorker === 'string' && (/^https:\/\//i.test(o.psnWorker.trim()) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(o.psnWorker.trim()))) ? o.psnWorker.trim().replace(/\/+$/, '') : '');
  const psnKey = typeof o.psnKey === 'string' ? o.psnKey.trim() : '';
  const prioRaw = String(o.prioridade || 'steam');
  const prioridade = (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam';
  const out = {
    ocultos: Array.isArray(o.ocultos)
      ? [...new Set(o.ocultos.map(x => String(x)).filter(idOk))].sort().slice(0, 5000) : [],
    destravados: mapaAninhado(o.destravados),
    travados: mapaAninhado(o.travados),
    destravadosId: mapaAninhadoId(o.destravadosId),
    travadosId: mapaAninhadoId(o.travadosId),
    removidos: mapaNumerico(o.removidos),
    banners,
    psnWorker,
    psnKey,
    prioridade
  };
  preservarDesconhecidosFb(o, out,
    new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']), 16384);
  return out;
}
const PSN_ORIGIN_KEY = 'hub-psn-key-origin-v1';
function origemWorkerLocal(raw){
  if (typeof origemWorkerSegura === 'function') return origemWorkerSegura(raw);
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https:\/\//i.test(s) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(s)) return '';
  try { return new URL(s).origin.toLowerCase(); } catch { return ''; }
}
/* Estado da origem confirmada do Worker:
   - chave ausente no localStorage = legado (nunca confirmado; migra uma vez);
   - '__pendente__' = origem limpa de propósito (Worker trocado via
     sync/backup, desconexão) aguardando confirmação manual — NUNCA
     auto-confirma no boot;
   - URL de origem = confirmada pelo Pedro. */
const PSN_ORIGIN_PENDENTE = '__pendente__';
let psnKeyOrigemConfirmada = '';
try { psnKeyOrigemConfirmada = (localStorage.getItem(PSN_ORIGIN_KEY) || '').trim().toLowerCase(); } catch {}
function obterOrigemConfirmadaWorker(){
  let orig = '';
  try { orig = (localStorage.getItem(PSN_ORIGIN_KEY) || '').trim().toLowerCase(); } catch {}
  const v = orig || psnKeyOrigemConfirmada || '';
  return v === PSN_ORIGIN_PENDENTE ? '' : v;
}
function definirOrigemConfirmadaWorker(url){
  const orig = url ? origemWorkerLocal(url) : '';
  psnKeyOrigemConfirmada = orig;
  try {
    if (orig) localStorage.setItem(PSN_ORIGIN_KEY, orig);
    else localStorage.removeItem(PSN_ORIGIN_KEY);
  } catch {}
  return orig;
}
function definirOrigemPendenteWorker(){
  psnKeyOrigemConfirmada = PSN_ORIGIN_PENDENTE;
  try { localStorage.setItem(PSN_ORIGIN_KEY, PSN_ORIGIN_PENDENTE); } catch {}
}
function workerConfirmadoParaChaves(urlAlvo){
  const origAlvo = origemWorkerLocal(urlAlvo || (typeof conquistasCfg !== 'undefined' && conquistasCfg?.psnWorker) || '');
  const origConf = obterOrigemConfirmadaWorker();
  return !!(origAlvo && origConf && origAlvo === origConf);
}
let conquistasCfg = normalizarConqCfg(lerJSON(CONQ_CFG_KEY, null));
if (!conquistasCfg.psnKey) {
  try {
    const kLoc = (localStorage.getItem('hub-psn-key-v1') || '').trim();
    if (kLoc) {
      conquistasCfg.psnKey = kLoc;
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
  } catch {}
}
{
  let origemSalva = null;
  try { origemSalva = localStorage.getItem(PSN_ORIGIN_KEY); } catch {}
  if (origemSalva === null && conquistasCfg.psnWorker) {
    // Legado pré-proteção: Worker + chave já salvos neste aparelho eram do
    // Pedro; confirma uma única vez. Qualquer limpeza posterior grava a
    // sentinela '__pendente__' e nunca mais auto-confirma.
    let temSgdbSalvo = false;
    try { temSgdbSalvo = !!String(lerJSON('hub-midias-chaves-v1', {})?.sgdb || '').trim(); } catch {}
    if (conquistasCfg.psnKey || temSgdbSalvo) definirOrigemConfirmadaWorker(conquistasCfg.psnWorker);
    else definirOrigemPendenteWorker();
  }
}
SYNC_KEYS_LIST = [EDICOES_KEY, NOVOS_KEY, CAPAS_KEY, FONTES_KEY, PERFIL_KEY, COLECOES_KEY, CONQUISTAS_KEY, CONQ_CFG_KEY];
/* Sincronização segura (js/syncmerge.js): base = última versão comum aos
   aparelhos; carimbos = horário de cada edição por campo. Chaves de API e
   a chave do Worker PSN NÃO sincronizam: ficam só neste aparelho. */
const SYNC_BASE_KEY = 'hub-sync-base-v1';
const SYNC_BASE_CFG_KEY = 'hub-sync-base-conqcfg-v1';
const SYNC_META_KEY = 'hub-sync-carimbos-v1';
const SYNC_UID_KEY = 'hub-sync-uid-v1';
const CONFLITOS_KEY = 'hub-sync-conflitos-v1';
const RELOGIO_KEY = 'hub-sync-relogio-v1';
const MAX_RELOGIO_OFFSET = 10 * 60 * 1000;
/* Histórico de conflitos: só os últimos 30 dias (e no máximo 50).
   Registro sem data válida expira na hora — aviso velho não fica pra sempre. */
const CONFLITOS_MAX_IDADE_MS = 30 * 24 * 60 * 60 * 1000;
function podarConflitos(lista, agora){
  const corte = (Number.isFinite(agora) ? agora : Date.now()) - CONFLITOS_MAX_IDADE_MS;
  return (Array.isArray(lista) ? lista : [])
    .filter(c => c && Number.isFinite(Number(c.em)) && Number(c.em) > corte)
    .slice(-50);
}
function registrarConflitos(novosConflitos){
  syncConflitos = podarConflitos([...syncConflitos, ...(novosConflitos || [])], agoraSync());
}
const lerObjSync = (k, padrao) => {
  const v = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(k, padrao, 'objeto-ou-nulo') : lerJSON(k, padrao);
  return (v && typeof v === 'object' && !Array.isArray(v)) ? v : padrao;
};
let syncBase = lerObjSync(SYNC_BASE_KEY, null);
let syncBaseConqCfg = lerObjSync(SYNC_BASE_CFG_KEY, null);
let syncCarimbos = lerObjSync(SYNC_META_KEY, {});
let syncConflitos = podarConflitos(typeof lerJSONEsperado === 'function'
  ? lerJSONEsperado(CONFLITOS_KEY, [], 'array') : lerJSON(CONFLITOS_KEY, []));
/* Âncora de pico da guarda de encolhimento (anti-salami): maior tamanho
   conhecido de cada seção. Chave pequena, só neste aparelho. */
const GUARDA_PICOS_KEY = 'hub-guarda-picos-v1';
let guardaPicos = lerObjSync(GUARDA_PICOS_KEY, {});
function gravarGuardaPicos(novosPicos){
  if (!novosPicos || typeof novosPicos !== 'object') return;
  const limpos = {};
  for (const [k, v] of Object.entries(novosPicos)) {
    const n = Math.floor(Number(v));
    if (Number.isFinite(n) && n > 0 && k.length <= 60) limpos[k] = n;
  }
  if (JSON.stringify(limpos) === JSON.stringify(guardaPicos)) return;
  guardaPicos = limpos;
  try { gravarRawLocal(GUARDA_PICOS_KEY, JSON.stringify(guardaPicos)); } catch {}
}
gravarRawLocal(CONFLITOS_KEY, JSON.stringify(syncConflitos));
let relogioOffset = Number(lerJSON(RELOGIO_KEY, 0)) || 0;
if (Math.abs(relogioOffset) > MAX_RELOGIO_OFFSET) {
  relogioOffset = 0;
  gravarRawLocal(RELOGIO_KEY, '0');
}
const agoraSync = () => Date.now() + relogioOffset;
{ // poda e saneamento de carimbos (inclui truncar carimbos no futuro)
  const agoraLim = agoraSync();
  const tetoFuturo = agoraLim + MAX_RELOGIO_OFFSET;
  const entradas = Object.entries(syncCarimbos)
    .filter(([c, ts]) => (!c.startsWith('novos|') || c.endsWith('__excluido')) && Number.isFinite(Number(ts)) && Number(ts) > 0)
    .map(([c, ts]) => [c, Number(ts) > tetoFuturo ? agoraLim : Number(ts)]);
  entradas.sort((a, b) => b[1] - a[1]);
  syncCarimbos = Object.fromEntries(entradas.slice(0, 3000));
}
function dadosLocaisSync(){
  return JSON.parse(JSON.stringify({edicoes, novos, capas, colecoes, perfil, fontes: configFontes}));
}
let syncUltimoLocal = dadosLocaisSync();
function snapshotCfgSync(){
  const c = {...conquistasCfg};
  delete c.psnKey;
  return JSON.parse(JSON.stringify(c));
}
let syncUltimoCfg = snapshotCfgSync();
let conqCfgEditadoLocalmente = false;
function mapaValoresSync(){
  return {
    [EDICOES_KEY]: () => edicoes,
    [NOVOS_KEY]: () => novos,
    [CAPAS_KEY]: () => capas,
    [FONTES_KEY]: () => configFontes,
    [PERFIL_KEY]: () => perfil,
    [COLECOES_KEY]: () => colecoes,
    [CONQUISTAS_KEY]: () => conquistasSync,
    [CONQ_CFG_KEY]: () => conquistasCfg
  };
}
/* INV-2: a base de sync só avança depois que os dados locais estão
   persistidos de verdade. Chave fora do mapa (fundos, prefs, base,
   registros…) não trava a base nem o retry: ela não é dado sincronizado,
   e a marca dela é esquecida aqui (se continuar falhando, a próxima
   escrita marca de novo e o Diagnóstico mostra). */
function confirmarPersistenciaDadosLocais(){
  if (typeof chavesNaoPersistidas !== 'function') return true;
  const mapaValores = mapaValoresSync();
  suspenderAgendamentoEnvio = true;
  try {
    for (const k of chavesNaoPersistidas()) {
      if (Object.hasOwn(mapaValores, k)) {
        if (gravarJSON(k, mapaValores[k]()) === false) return false;
      } else if (typeof esquecerChaveNaoPersistida === 'function') {
        esquecerChaveNaoPersistida(k);
      }
    }
  } finally { suspenderAgendamentoEnvio = false; }
  return !chavesNaoPersistidas().some(k => Object.hasOwn(mapaValores, k));
}
/* Versão que espera a confirmação assíncrona do IndexedDB: regrava o que
   falhou, espera as transações commitarem e confere de novo. É esta que
   o envio e a aplicação do remoto usam antes de avançar a base — reload
   no meio não reverte edição sincronizada porque a base persistida nunca
   passa na frente dos dados persistidos. */
function limparErroQuotaSync(){
  if (typeof syncUltimoErro !== 'undefined' && /cheio|persist/i.test(syncUltimoErro)) syncUltimoErro = '';
}
async function confirmarPersistenciaDadosLocaisAsync(){
  const mapaValores = mapaValoresSync();
  const chavesMapa = Object.keys(mapaValores);
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    confirmarPersistenciaDadosLocais();
    if (typeof persistenciaConfirmar === 'function') {
      const ok = await persistenciaConfirmar(chavesMapa);
      const pendentesMapa = typeof chavesNaoPersistidas === 'function'
        ? chavesNaoPersistidas().filter(k => Object.hasOwn(mapaValores, k)) : [];
      if (ok && !pendentesMapa.length) { limparErroQuotaSync(); return true; }
      if (!pendentesMapa.length && !ok) {
        // Escrita em voo falhou sem marcar (ex.: valor trocou no meio):
        // regrava tudo do mapa uma vez e confirma de novo.
        suspenderAgendamentoEnvio = true;
        try { chavesMapa.forEach(k => gravarJSON(k, mapaValores[k]())); }
        finally { suspenderAgendamentoEnvio = false; }
        continue;
      }
    } else {
      return confirmarPersistenciaDadosLocais();
    }
  }
  return typeof chavesNaoPersistidas === 'function'
    ? !chavesNaoPersistidas().some(k => Object.hasOwn(mapaValores, k))
    : true;
}
const CHAVES_SYNC_LOCAL = () => [SYNC_BASE_KEY, SYNC_BASE_CFG_KEY, SYNC_META_KEY, CONFLITOS_KEY];
function gravarSyncLocal(){
  const chavesSync = CHAVES_SYNC_LOCAL();
  const antes = chavesSync.map(k => {
    try { return [k, lerRawLocal(k)]; } catch { return [k, null]; }
  });
  syncConflitos = podarConflitos(syncConflitos, agoraSync());
  const valores = {
    [SYNC_BASE_KEY]: JSON.stringify(syncBase),
    [SYNC_BASE_CFG_KEY]: JSON.stringify(syncBaseConqCfg),
    [SYNC_META_KEY]: JSON.stringify(syncCarimbos),
    [CONFLITOS_KEY]: JSON.stringify(syncConflitos)
  };
  let ok = true;
  for (const k of chavesSync) {
    if (gravarRawLocal(k, valores[k]) === false) { ok = false; break; }
  }
  if (!ok) {
    // Rollback: base/carimbos/conflitos voltam juntos ao estado anterior,
    // nunca metade novo metade velho.
    for (const [k, oldV] of antes) {
      if (oldV === null) removerRawLocal(k);
      else gravarRawLocal(k, oldV);
    }
    if (typeof registrarErroApp === 'function') registrarErroApp('sync-storage', new Error('falha ao gravar estado de sync'));
    if (typeof window !== 'undefined' && !window.__erroArmazenamento) {
      window.__erroArmazenamento = 'Armazenamento local cheio. Estado de sincronização não salvo.';
    }
    if (typeof syncUltimoErro !== 'undefined') syncUltimoErro = 'Armazenamento local cheio ao salvar estado de sincronização.';
    return false;
  }
  return true;
}
/* gravarSyncLocal + confirmação da escrita (IndexedDB). Quem avança a
   base usa esta: se a transação falhar, volta o estado anterior no
   armazenamento e devolve false pra quem chamou reverter em memória. */
async function gravarSyncLocalConfirmado(){
  const chavesSync = CHAVES_SYNC_LOCAL();
  const antes = chavesSync.map(k => {
    try { return [k, lerRawLocal(k)]; } catch { return [k, null]; }
  });
  if (!gravarSyncLocal()) return false;
  if (typeof persistenciaConfirmar !== 'function') return true;
  const ok = await persistenciaConfirmar(chavesSync);
  if (ok) { limparErroQuotaSync(); return true; }
  for (const [k, oldV] of antes) {
    if (oldV === null) removerRawLocal(k);
    else gravarRawLocal(k, oldV);
  }
  await persistenciaConfirmar(chavesSync).catch(() => false);
  if (typeof window !== 'undefined' && !window.__erroArmazenamento) {
    window.__erroArmazenamento = 'Armazenamento local cheio. Estado de sincronização não salvo.';
  }
  if (typeof syncUltimoErro !== 'undefined') syncUltimoErro = 'Armazenamento local cheio ao salvar estado de sincronização.';
  return false;
}
function registrarCarimbosLocais(){
  if (typeof syncCarimbar !== 'function') return;
  const atualLocal = dadosLocaisSync();
  /* Carimbo nasce da AÇÃO de edição: só o passo syncUltimoLocal -> atual é
     carimbado (tombstones de exclusões feitas uma a uma acumulam e cobrem a
     guarda). Queda brusca num passo só (metade ou mais, zerar com >=2, ou
     20+ de uma vez) não cunha tombstone nem carimbo em massa: é
     indistinguível de corrupção, e quem decide é o destrave no envio.
     Nunca carimbar contra {}. Apagar o último item/coleção (1->0) é uso
     normal: cunha tombstone e não pede destrave. */
  const prev = syncUltimoLocal || syncBase || atualLocal;
  const baseCarimbo = JSON.parse(JSON.stringify(prev));
  const ehBrusca = (qP, qA, ajustes = false) =>
    (qP >= 3 && qA <= Math.floor(qP / 2) && (qP - qA) >= 2)
    || (qA === 0 && (ajustes ? qP >= 1 : qP >= 2))
    || (qP - qA) >= 20;
  /* Âncora de pico: cresce com a seção; quem apaga um-a-um (passo de até
     2) reancora o pico ao cruzar metade dele — exclusão incremental
     legítima nunca pede destrave por salami. Passo grande cruzando não
     reancora: a guarda alerta e o destrave decide. */
  const atualizarPico = (chave, qP, qA) => {
    const pico = guardaPicos[chave] || 0;
    if (qA > pico) { gravarGuardaPicos({...guardaPicos, [chave]: qA}); return; }
    if (pico >= 4 && qA <= Math.floor(pico / 2) && qP > Math.floor(pico / 2) && (qP - qA) <= 2) {
      const copia = {...guardaPicos};
      if (qA > 0) copia[chave] = qA; else delete copia[chave];
      gravarGuardaPicos(copia);
    }
  };
  if (typeof contarSecoesDados === 'function') {
    const cPrev = contarSecoesDados(prev);
    const cAtual = contarSecoesDados(atualLocal);
    for (const secao of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']) {
      const qP = cPrev[secao], qA = cAtual[secao];
      if (ehBrusca(qP, qA, secao === 'perfil' || secao === 'fontes')) {
        baseCarimbo[secao] = JSON.parse(JSON.stringify(atualLocal[secao] ?? (secao === 'colecoes' || secao === 'novos' ? [] : {})));
      }
      atualizarPico(secao, qP, qA);
    }
  }
  syncCarimbos = syncCarimbar(baseCarimbo, atualLocal, agoraSync(), syncCarimbos, prev);
  syncUltimoLocal = atualLocal;
  /* Marcas da cfg apagadas uma a uma cunham tombstones (como novos/colecoes)
     e a limpeza sincroniza sem travar nem ressuscitar. Queda brusca numa
     subseção não cunha: quem decide é o destrave no envio. */
  if (typeof carimbarCfgExcluidos === 'function' && typeof contarSubCfg === 'function') {
    const atualCfg = snapshotCfgSync();
    const cPrevCfg = contarSubCfg(syncUltimoCfg);
    const cAtualCfg = contarSubCfg(atualCfg);
    const subs = ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'];
    subs.forEach(sub => atualizarPico('conquistasCfg.' + sub, cPrevCfg[sub], cAtualCfg[sub]));
    const subsIncrementais = subs.filter(sub => !ehBrusca(cPrevCfg[sub], cAtualCfg[sub]));
    if (subsIncrementais.length) {
      syncCarimbos = carimbarCfgExcluidos(syncUltimoCfg, atualCfg, agoraSync(), syncCarimbos, subsIncrementais);
    }
    syncUltimoCfg = atualCfg;
  }
  gravarSyncLocal();
}
function syncImportacaoConcluida(tsImport){
  const agora = agoraSync();
  const ts = (Number.isFinite(tsImport) && tsImport > 0) ? Math.min(tsImport, agora) : agora;
  const atualLocal = dadosLocaisSync();
  syncCarimbos = typeof syncCarimbar === 'function' ? syncCarimbar(syncBase || {}, atualLocal, ts, {}) : {};
  syncUltimoLocal = atualLocal;
  /* Importação é ação explícita do Pedro: pico reancora no tamanho
     importado, sem destrave logo depois de importar. */
  if (typeof contarSecoesDados === 'function') {
    const contagens = contarSecoesDados(atualLocal);
    const picosImport = {};
    for (const [secao, qtd] of Object.entries(contagens)) if (qtd > 0) picosImport[secao] = qtd;
    if (typeof contarSubCfg === 'function') {
      const subs = contarSubCfg(snapshotCfgSync());
      for (const [sub, qtd] of Object.entries(subs)) if (qtd > 0) picosImport['conquistasCfg.' + sub] = qtd;
    }
    gravarGuardaPicos(picosImport);
  }
  gravarSyncLocal();
  agendarEnvio();
}
const FIREBASE_CONFIG_PADRAO = {
  apiKey: "AIzaSyCra6C1soZ_7LvDBVIeN_z-bAek8i9B-i8",
  authDomain: "hubmidias00.firebaseapp.com",
  projectId: "hubmidias00",
  storageBucket: "hubmidias00.firebasestorage.app",
  messagingSenderId: "952551334762",
  appId: "1:952551334762:web:bb8d03ba0e44cd26267b13"
};
const fbCfg = FIREBASE_CONFIG_PADRAO;
let fbAuth = null, fbDb = null, fbDocRef = null, fbUnsub = null, fbTimer = null;
let fbConqCol = null, fbConqUnsub = null, conqSeparadas = false, conqMigracaoTentada = false, fbConqPronto = false, fbDocPronto = false, fbProntoTimer = null;
try { conqSeparadas = localStorage.getItem('hub-conq-separadas-v1') === '1'; } catch {}
function marcarConqSeparadas(v){
  conqSeparadas = !!v;
  try { localStorage.setItem('hub-conq-separadas-v1', v ? '1' : '0'); } catch {}
}
/* Itens da biblioteca em documentos próprios (usuarios/{uid}/itens/{id}):
   novos+edicao+capa+carimbos do item num documento só. O principal fica
   com as seções pequenas e o marcador itensSeparados. */
let fbItensCol = null, fbItensUnsub = null, itensSeparados = false, fbItensPronto = false;
let itensIndisponivel = false, itensMigracaoUltimaTentativa = 0, aguardandoItensParaEnviar = false;
let ultimoPrincipalRemoto = undefined; // undefined = ainda não chegou; null = documento não existe
const itensRemotosCache = new Map();
let ultimaAssinaturaRemotoMontado = '';
try { itensSeparados = localStorage.getItem('hub-itens-separados-v1') === '1'; } catch {}
function marcarItensSeparados(v){
  itensSeparados = !!v;
  try { localStorage.setItem('hub-itens-separados-v1', v ? '1' : '0'); } catch {}
}
function carimbosParaEnvio(){
  const agora = agoraSync();
  const limiteCarimbo = agora - 90 * 24 * 3600 * 1000;
  const tetoFuturo = agora + MAX_RELOGIO_OFFSET;
  return Object.fromEntries(
    Object.entries(syncCarimbos)
      .filter(([, ts]) => Number(ts) >= limiteCarimbo)
      .map(([c, ts]) => [c, Number(ts) > tetoFuturo ? agora : Number(ts)])
  );
}
function hashConqDoc(ent){
  const texto = JSON.stringify(ent);
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36) + ':' + texto.length;
}
/* Um documento por jogo em usuarios/{uid}/conquistas/{jogo}: nenhum jogo
   disputa espaço com outro, e o documento principal fica leve pra sempre.
   Só grava os jogos que mudaram desde o último envio. */
async function enviarConquistasSeparadas(colRef = fbConqCol){
  if (!colRef) return false;
  if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
  const enviadas = lerJSON('hub-conq-enviadas-v1', {});
  const delEnviados = lerJSON('hub-conq-del-enviados-v1', {});
  const atuais = sanitizarConquistasParaSync(conquistasSync);
  const ops = [];
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  Object.entries(atuais).forEach(([id, entBruta]) => {
    if (lerMapaFb(removidos, id)) return;
    const ent = prepararParaFirestore(JSON.parse(JSON.stringify(entBruta)));
    const hash = hashConqDoc(ent);
    if (lerMapaFb(enviadas, id) !== hash) ops.push({tipo: 'set', id, ent, hash});
  });
  const idsDeletar = new Set([
    ...Object.keys(enviadas).filter(id => lerMapaFb(removidos, id)),
    ...Object.keys(removidos).filter(id => !lerMapaFb(delEnviados, id))
  ]);
  idsDeletar.forEach(id => ops.push({tipo: 'del', id}));
  const falhas = [];
  for (const op of ops) {
    try {
      const ref = colRef.doc(encodeURIComponent(op.id));
      if (op.tipo === 'set') await ref.set(op.ent); else await ref.delete();
    } catch (err) {
      falhas.push(op.id + ': ' + (err.code || err.message || err));
      if (err.code === 'permission-denied') throw err;
    }
  }
  if (falhas.length) syncUltimoErro = 'Conquistas não enviadas (' + falhas.length + '): ' + falhas.slice(0, 3).join(' · ');
  const novoRegistro = {...enviadas};
  const novoDel = {...delEnviados};
  Object.keys(novoDel).forEach(id => { if (!lerMapaFb(removidos, id)) delete novoDel[id]; });
  /* Poda de registro órfão: jogo que não existe mais nem está removido
     sai do registro local (se voltar, reenvia — sem perda). */
  Object.keys(novoRegistro).forEach(id => {
    if (!Object.hasOwn(atuais, id) && !lerMapaFb(removidos, id)) delete novoRegistro[id];
  });
  ops.forEach(op => {
    if (falhas.some(f => f.startsWith(op.id + ':'))) return;
    if (op.tipo === 'set') { definirMapaFb(novoRegistro, op.id, op.hash); delete novoDel[op.id]; }
    else { delete novoRegistro[op.id]; definirMapaFb(novoDel, op.id, 1); }
  });
  try {
    gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(novoRegistro));
    gravarRawLocal('hub-conq-del-enviados-v1', JSON.stringify(novoDel));
  } catch {}
  return true;
}
/* Escreve só os itens que mudaram desde o último envio (registro de hash,
   igual às conquistas), em lotes de até 450 operações. Item excluído vira
   documento-tombstone para o outro aparelho entender a exclusão e não
   ressuscitar. Permission-denied sobe para o chamador cair no modo legado. */
async function enviarItensSeparados(colRef, enviadosDados, carimbosEnvio){
  if (!colRef) return {escritos: 0};
  const registro = lerJSON('hub-itens-enviados-v1', {});
  const idsAtuais = new Set();
  (enviadosDados.novos || []).forEach(n => { const id = n && (n.key || n.id); if (id) idsAtuais.add(String(id)); });
  Object.keys(enviadosDados.edicoes || {}).forEach(id => idsAtuais.add(id));
  Object.keys(enviadosDados.capas || {}).forEach(id => idsAtuais.add(id));
  const excluidos = {};
  const idsBase = new Set();
  if (syncBase) {
    (syncBase.novos || []).forEach(n => { const id = n && (n.key || n.id); if (id) idsBase.add(String(id)); });
    Object.keys(syncBase.edicoes || {}).forEach(id => idsBase.add(id));
    Object.keys(syncBase.capas || {}).forEach(id => idsBase.add(id));
  }
  const candidatosExclusao = new Set([...idsBase, ...Object.keys(registro).map(idDeDocItem)]);
  candidatosExclusao.forEach(id => {
    if (id && !idsAtuais.has(id)) {
      excluidos[id] = Number(carimbosEnvio[`novos|${id}|__excluido`]) || agoraSync();
    }
  });
  const {docs} = separarItensDados(enviadosDados, carimbosEnvio, excluidos);
  const ops = [];
  Object.entries(docs).forEach(([docId, doc]) => {
    const limpo = prepararParaFirestore(JSON.parse(JSON.stringify(doc)));
    const hash = hashItemDoc(limpo);
    if (lerMapaFb(registro, docId) !== hash) ops.push({docId, doc: {...limpo, rev: fbClientId}, hash});
  });
  let escritos = 0;
  const gravarRegistro = () => { gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(registro)); };
  for (let i = 0; i < ops.length; i += 450) {
    const lote = ops.slice(i, i + 450);
    try {
      if (fbDb && typeof fbDb.batch === 'function') {
        const batch = fbDb.batch();
        lote.forEach(op => batch.set(colRef.doc(op.docId), op.doc));
        await batch.commit();
      } else {
        for (const op of lote) await colRef.doc(op.docId).set(op.doc);
      }
    } catch (err) {
      gravarRegistro();
      throw err;
    }
    lote.forEach(op => { definirMapaFb(registro, op.docId, op.hash); });
    escritos += lote.length;
    gravarRegistro();
  }
  /* Poda do registro: tombstone com mais de 90 dias já cumpriu o papel
     (o documento-tombstone continua no Firestore); parar de rastrear
     aqui não ressuscita nada. */
  const corteTombstone = agoraSync() - 90 * 24 * 3600 * 1000;
  let podouRegistro = false;
  Object.entries(docs).forEach(([docId, doc]) => {
    if (doc && doc.excluido && Number(doc.em) > 0 && Number(doc.em) < corteTombstone
        && Object.hasOwn(registro, docId)) {
      delete registro[docId];
      podouRegistro = true;
    }
  });
  if (podouRegistro) gravarRegistro();
  return {escritos};
}
/* Depois de aplicar o remoto montado, itens locais idênticos aos recebidos
   entram no registro de hash para não serem reenviados à toa. */
function atualizarRegistroItensRecebidos(){
  if (!itensRemotosCache.size || typeof separarItensDados !== 'function') return;
  try {
    const excluidos = {};
    const idsLocais = new Set((novos || []).map(n => String(n && (n.key || n.id))));
    itensRemotosCache.forEach(doc => {
      if (doc && doc.excluido && doc.id && !idsLocais.has(String(doc.id))) excluidos[doc.id] = Number(doc.em) || 0;
    });
    const {docs} = separarItensDados(dadosLocaisSync(), syncCarimbos, excluidos);
    const registro = lerJSON('hub-itens-enviados-v1', {});
    let mudou = false;
    itensRemotosCache.forEach((doc, docId) => {
      const local = docs[docId];
      if (local && hashItemDoc(local) === hashItemDoc(doc) && lerMapaFb(registro, docId) !== hashItemDoc(doc)) {
        definirMapaFb(registro, docId, hashItemDoc(doc));
        mudou = true;
      }
    });
    if (mudou) gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(registro));
  } catch {}
}
let fbAplicandoRemoto = false, fbPendente = false, fbEmVoo = 0, fbSeq = 0;
let fbUidAtual = null, fbEnvioAtivo = false, fbReenviarApos = false, fbSessaoId = 0;
let syncUltimoErro = '';
const fbClientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let fbUser = null;
const ACCESS_LOCK_KEY = 'hub-acesso-restrito-v1';
const ADMIN_EMAIL_PADRAO = 'pedrofm.pessoal@gmail.com';
let acessoCfg = null;
let modoRestrito = false;
try { modoRestrito = localStorage.getItem(ACCESS_LOCK_KEY) === '1'; } catch {}

function setStatusFb(msg){ const el = document.getElementById('fb-status'); if (el) el.textContent = msg; }
function setSyncEstado(estado, rotulo){
  const dot = document.getElementById('syncDot');
  const btn = document.getElementById('abrirConfig');
  if (dot) dot.dataset.state = estado;
  if (btn) {
    btn.title = rotulo ? 'Configurações · ' + rotulo : 'Configurações';
    btn.setAttribute('aria-label', rotulo ? `Configurações (${rotulo})` : 'Configurações');
  }
}
function agendarEnvio(){
  if (fbAplicandoRemoto) return;
  registrarCarimbosLocais();
  if (!fbDocRef) return;
  clearTimeout(fbTimer);
  fbPendente = true;
  setSyncEstado('syncing', 'Sincronizando…');
  if (fbDocPronto) fbTimer = setTimeout(enviarAgora, 800);
}
function enviarAgora(){
  if (!fbDocRef || !fbDocPronto) return;
  if (itensSeparados && fbItensCol && !fbItensPronto && !itensIndisponivel) { fbPendente = true; return; }
  if (fbEnvioAtivo) { fbReenviarApos = true; fbPendente = true; return; }
  clearTimeout(fbTimer);
  fbTimer = null;
  fbPendente = false;
  fbReenviarApos = false;
  fbEnvioAtivo = true;
  const sessaoEnvio = fbSessaoId;
  const uidEnvio = fbUidAtual;
  const docRefEnvio = fbDocRef;
  const conqColEnvio = fbConqCol;
  const mesmoDono = () => sessaoEnvio === fbSessaoId && uidEnvio === fbUidAtual && docRefEnvio === fbDocRef;
  const meuSeq = ++fbSeq;
  fbEmVoo++;
  setSyncEstado('syncing', 'Sincronizando…');
  try {
    registrarCarimbosLocais();
    const cfgSemSegredo = {...conquistasCfg};
    delete cfgSemSegredo.psnKey;
    const cfgEnviado = JSON.parse(JSON.stringify(cfgSemSegredo));
    const agora = agoraSync();
    const enviados = dadosLocaisSync();
    /* Guarda/destrave ANTES de montar o payload: os tombstones cunhados
       pelo destrave precisam viajar no documento, senão o outro aparelho
       classifica como queda sem cobertura e ressuscita tudo. */
    let destraveSigUsada = '';
    if (typeof aplicarGuardaEncolhimento === 'function' && syncBase) {
      const guardaEnv = aplicarGuardaEncolhimento(syncBase, enviados, syncBase, {
        baseCfg: syncBaseConqCfg,
        localCfg: cfgSemSegredo,
        remotoCfg: syncBaseConqCfg || cfgSemSegredo,
        carimbosLocal: syncCarimbos,
        chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
        cfgEditadoLocalmente: conqCfgEditadoLocalmente,
        picos: guardaPicos,
        secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
      });
      gravarGuardaPicos(guardaEnv.picos);
      const alertasLocais = guardaEnv.alertas.filter(a => a.lado === 'local');
      if (alertasLocais.length) {
        /* Destrave da exclusão legítima: queda brusca num passo só não cunha
           tombstones (pode ser corrupção). Se foi o Pedro apagando de
           propósito, ele confirma uma vez por assinatura do estado — hash
           dos IDs efetivamente perdidos, não só contagens (corrupção futura
           com mesmas contagens pergunta de novo). Confirmar cunha os
           tombstones/carimbos SÓ das seções alertadas, antes do payload.
           Recusar mantém o bloqueio sem repetir o prompt p/ o mesmo estado. */
        const secoesDestravaveis = new Set(['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes', 'conquistasCfg']);
        const ehCfg = a => a.secao === 'conquistasCfg' || a.secao.startsWith('conquistasCfg.');
        const idsPerdidosAlerta = a => {
          if (ehCfg(a)) {
            const subs = a.secao === 'conquistasCfg'
              ? ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']
              : [a.secao.slice('conquistasCfg.'.length)];
            return subs.flatMap(sub => {
              const idsAtual = typeof idsSubCfg === 'function' ? idsSubCfg(cfgSemSegredo, sub) : new Set();
              const idsBase = typeof idsSubCfg === 'function' ? idsSubCfg(syncBaseConqCfg, sub) : new Set();
              return [...idsBase].filter(id => !idsAtual.has(id)).map(id => sub + '|' + id);
            });
          }
          if (a.secao === 'novos' || a.secao === 'colecoes') {
            const idsAtual = new Set((enviados[a.secao] || []).map(i => i && (i.key || i.id)));
            return (syncBase[a.secao] || []).map(i => i && (i.key || i.id)).filter(id => id && !idsAtual.has(id));
          }
          const atualObj = (enviados[a.secao] && typeof enviados[a.secao] === 'object') ? enviados[a.secao] : {};
          return Object.keys(syncBase[a.secao] || {}).filter(k => !Object.hasOwn(atualObj, k));
        };
        const textoAssinatura = JSON.stringify(alertasLocais.map(a => [a.secao, idsPerdidosAlerta(a).sort()]));
        let hashAssinatura = 5381;
        for (let i = 0; i < textoAssinatura.length; i++) hashAssinatura = ((hashAssinatura << 5) + hashAssinatura + textoAssinatura.charCodeAt(i)) >>> 0;
        const assinaturaGuarda = hashAssinatura.toString(36) + ':' + textoAssinatura.length;
        let destrave = null;
        try { destrave = lerJSON('hub-guarda-destrave-v1', null); } catch {}
        let liberado = !!(destrave && destrave.sig === assinaturaGuarda && destrave.ok);
        if (!liberado && alertasLocais.every(a => secoesDestravaveis.has(a.secao) || ehCfg(a))
            && !(destrave && destrave.sig === assinaturaGuarda && !destrave.ok)
            && typeof confirm === 'function') {
          liberado = confirm(`Queda brusca de dados detectada (${alertasLocais.map(a => `${a.secao}: ${a.qtdBase} -> ${a.qtdLocal}`).join(', ')}).\n\nSe foi você apagando de propósito, confirme para sincronizar a exclusão. Se não foi, cancele: nada será enviado e os dados ficam protegidos.`);
          gravarRawLocal('hub-guarda-destrave-v1', JSON.stringify({sig: assinaturaGuarda, ok: !!liberado}));
        }
        if (liberado) {
          destraveSigUsada = assinaturaGuarda;
          const secoesDados = alertasLocais.filter(a => !ehCfg(a)).map(a => a.secao);
          if (secoesDados.length) {
            const baseParcial = {...enviados};
            secoesDados.forEach(secao => { baseParcial[secao] = syncBase[secao]; });
            syncCarimbos = syncCarimbar(baseParcial, enviados, agora, syncCarimbos, null);
          }
          const subsCfgAlertadas = [...new Set(alertasLocais.filter(ehCfg).flatMap(a =>
            a.secao === 'conquistasCfg'
              ? ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']
              : [a.secao.slice('conquistasCfg.'.length)]))];
          if (subsCfgAlertadas.length && typeof carimbarCfgExcluidos === 'function') {
            syncCarimbos = carimbarCfgExcluidos(syncBaseConqCfg, cfgSemSegredo, agora, syncCarimbos, subsCfgAlertadas);
          }
          /* Destrave confirmado reancora o pico das seções alertadas no
             tamanho atual: a mesma exclusão legítima não alerta de novo. */
          const picosReancorados = {...guardaPicos};
          alertasLocais.forEach(a => {
            if (a.secao === 'conquistasCfg') {
              ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'].forEach(sub => delete picosReancorados['conquistasCfg.' + sub]);
            } else if (a.qtdLocal > 0) picosReancorados[a.secao] = a.qtdLocal;
            else delete picosReancorados[a.secao];
          });
          gravarGuardaPicos(picosReancorados);
          gravarSyncLocal();
        } else {
          guardaEnv.alertas.forEach(a => {
            registrarConflitos([{caminho: `guarda|${a.secao}|envio`, local: a.qtdLocal, remoto: a.qtdRemoto, vencedor: 'bloqueado', em: agora}]);
          });
          syncUltimoErro = `Envio bloqueado pela guarda de encolhimento (${guardaEnv.alertas.map(a => a.secao).join(', ')}).`;
          setStatusFb(syncUltimoErro);
          setSyncEstado('err', 'Envio bloqueado por segurança');
          toast('Envio bloqueado: queda brusca de dados detectada. Veja o Diagnóstico.');
          fbEmVoo = Math.max(0, fbEmVoo - 1);
          fbEnvioAtivo = false;
          return;
        }
      }
    }
    const carimbosEnvio = carimbosParaEnvio();
    const finalizarEnvio = () => {
      if (sessaoEnvio !== fbSessaoId) return true;
      fbEmVoo = Math.max(0, fbEmVoo - 1);
      fbEnvioAtivo = false;
      if (fbReenviarApos && fbDocRef && fbDocPronto && fbUidAtual === uidEnvio) {
        fbReenviarApos = false;
        enviarAgora();
        return true;
      }
      return false;
    };
    const executarEnvio = async () => {
      // Migração oportunista: se as regras foram atualizadas, os itens
      // separam sozinhos neste envio (a guarda acima já aprovou o estado).
      if (!itensSeparados && typeof migrarItensSeNecessario === 'function') {
        await migrarItensSeNecessario(enviados, carimbosEnvio, true).catch(() => false);
      }
      if (!mesmoDono()) { finalizarEnvio(); return; }
      let modoSeparado = !!(itensSeparados && fbItensCol);
      const montarDadosPrincipal = () => {
        if (modoSeparado) {
          // Principal leve: seções pequenas + marcador. Carimbos de item
          // viajam no documento do item; os do principal têm teto de
          // quantidade para nunca recriarem o teto de 1 MiB.
          const {carimbosPrincipal} = separarItensDados(enviados, carimbosEnvio, {});
          const carPrincipal = Object.fromEntries(
            Object.entries(carimbosPrincipal).sort((a, b) => b[1] - a[1]).slice(0, 2000));
          return prepararParaFirestore(JSON.parse(JSON.stringify({escalaNotas: 10, esquema: 3, itensSeparados: true, fontes: configFontes, perfil: limparPerfilMinimo(perfil), colecoes, conquistas: conqSeparadas ? {} : sanitizarConquistasParaSync(conquistasSync), conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo, syncMeta: {carimbos: carPrincipal}, rev: {cli: fbClientId, seq: meuSeq}})));
        }
        return prepararParaFirestore(JSON.parse(JSON.stringify({escalaNotas: 10, esquema: 2, edicoes, novos, capas, fontes: configFontes, perfil: limparPerfilMinimo(perfil), colecoes, conquistas: conqSeparadas ? {} : sanitizarConquistasParaSync(conquistasSync), conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo, syncMeta: {carimbos: carimbosEnvio}, rev: {cli: fbClientId, seq: meuSeq}})));
      };
      let dados = montarDadosPrincipal();
      let assinatura = JSON.stringify({...dados, rev: null});
      dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
      // Itens primeiro, marcador depois: o principal nunca anuncia itens
      // separados que ainda não foram escritos.
      if (modoSeparado) {
        try {
          await enviarItensSeparados(fbItensCol, enviados, carimbosEnvio);
        } catch (err) {
          if (err && err.code === 'permission-denied') {
            marcarItensSeparados(false);
            modoSeparado = false;
            dados = montarDadosPrincipal();
            assinatura = JSON.stringify({...dados, rev: null});
            dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
            setStatusFb('Itens separados sem permissão nas regras do Firestore; voltei ao modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
          } else throw err;
        }
      }
      if (!mesmoDono()) { finalizarEnvio(); return; }
      // Conquistas vão sempre (documentos próprios); só o principal é
      // pulado quando nada mudou desde o último envio.
      if (conqSeparadas && fbConqPronto) {
        await enviarConquistasSeparadas(conqColEnvio).catch(err => {
          syncUltimoErro = 'Conquistas separadas: ' + (err.code || '') + ' ' + (err.message || err);
          if (err.code === 'permission-denied') {
            marcarConqSeparadas(false);
            dados.conquistas = prepararParaFirestore(sanitizarConquistasParaSync(conquistasSync));
            dados.conquistasSeparadas = false;
            assinatura = JSON.stringify({...dados, rev: null});
            setStatusFb('Conquistas separadas sem permissão nas regras do Firestore; voltei ao modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
          }
        });
      }
      if (!mesmoDono()) { finalizarEnvio(); return; }
      if (assinatura !== enviarAgora._ultimaAssinatura) await docRefEnvio.set(dados);
      if (!mesmoDono()) { finalizarEnvio(); return; }
      enviarAgora._ultimaAssinatura = assinatura;
      const persistiuDados = await confirmarPersistenciaDadosLocaisAsync();
      if (!mesmoDono()) { finalizarEnvio(); return; }
      if (!persistiuDados) {
        syncUltimoErro = 'Armazenamento local cheio: alteração não persistiu neste aparelho; base de sync não avançada.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Armazenamento local cheio');
        finalizarEnvio();
        return;
      }
      const prevBase = syncBase;
      const prevBaseCfg = syncBaseConqCfg;
      const prevUltLocal = syncUltimoLocal;
      syncBase = enviados;
      syncBaseConqCfg = cfgEnviado;
      syncUltimoLocal = enviados;
      syncUltimoCfg = cfgEnviado;
      if (destraveSigUsada) {
        // Destrave consumido: limpa para uma queda futura idêntica
        // perguntar de novo em vez de auto-liberar. E libera a migração
        // de itens para tentar de novo já no próximo snapshot.
        itensMigracaoUltimaTentativa = 0;
        try {
          const dAtual = lerJSON('hub-guarda-destrave-v1', null);
          if (dAtual && dAtual.sig === destraveSigUsada) removerRawLocal('hub-guarda-destrave-v1');
        } catch {}
      }
      if (!(await gravarSyncLocalConfirmado())) {
        syncBase = prevBase;
        syncBaseConqCfg = prevBaseCfg;
        syncUltimoLocal = prevUltLocal;
        setStatusFb('Armazenamento local cheio: base de sync não avançada.');
        setSyncEstado('err', 'Armazenamento local cheio');
        finalizarEnvio();
        return;
      }
      if (!(typeof temErroPersistenciaLocal === 'function' && temErroPersistenciaLocal())) {
        syncUltimoErro = syncUltimoErro.startsWith('Conquistas não enviadas') ? syncUltimoErro : '';
      }
      if (finalizarEnvio()) return;
      if (fbPendente || fbEmVoo > 0) return;
      const hora = new Date().toLocaleTimeString('pt-BR', {timeStyle:'short'});
      setStatusFb('Sincronizado às ' + hora);
      setSyncEstado('ok', 'Sincronizado às ' + hora);
    };
    executarEnvio().catch(err => {
      if (!mesmoDono()) return;
      syncUltimoErro = ((err && err.code) || '') + ' ' + ((err && err.message) || err);
      setStatusFb('Erro ao sincronizar: ' + ((err && err.message) || err));
      setSyncEstado('err', 'Erro ao sincronizar');
      finalizarEnvio();
    });
  } catch (err) {
    fbEmVoo = Math.max(0, fbEmVoo - 1);
    fbEnvioAtivo = false;
    setStatusFb('Erro ao sincronizar: ' + (err?.message || err));
    setSyncEstado('err', 'Erro ao sincronizar');
  }
}
/* Perfil extensível: conhecido validado, desconhecido preservado com
   teto (aparelho antigo não apaga campo novo), campo social legado e
   segredo fora. naoDuplicados ausente = aparelho/backup antigo (não
   inventar nem apagar); presente (mesmo vazio) = estado conhecido. */
function limparPerfilMinimo(p){
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const norm = typeof normalizarCoresAbas === 'function' ? normalizarCoresAbas(p.coresAbas) : (p.coresAbas && typeof p.coresAbas === 'object' ? {...p.coresAbas} : {});
  const out = Object.keys(norm).length ? {coresAbas: norm} : {};
  if (Object.hasOwn(p, 'naoDuplicados') && typeof normalizarNaoDuplicados === 'function') {
    const marcas = normalizarNaoDuplicados(p.naoDuplicados);
    if (marcas !== undefined) out.naoDuplicados = marcas;
  }
  const conhecidos = new Set(['coresAbas', 'naoDuplicados',
    'nome', 'foto', 'avatar', 'bio', 'email', 'uid', 'username', 'apelido']);
  return preservarDesconhecidosFb(p, out, conhecidos, 16384);
}
let renderPrefsCoresAbasFn = null;
function obterCoresAbasAtuais(){
  return normalizarCoresAbas((perfil && perfil.coresAbas) || (prefs && prefs.coresAbas) || {});
}
function corEfetivaAba(k){
  const custom = obterCoresAbasAtuais()[k];
  if (custom) return custom;
  const cs = getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
  return /^#[0-9a-f]{6}$/i.test(cs) ? cs.toLowerCase() : PALETA_BASE[k];
}
function aplicarCoresConta(){
  const mapa = obterCoresAbasAtuais();
  prefs.coresAbas = mapa;
  gravarJSON(PREFS_KEY, prefs);
  aplicarCoresAbas(mapa);
  if (typeof renderPrefsCoresAbasFn === 'function') renderPrefsCoresAbasFn();
}
function aplicarRemoto(d){
  // Sequência: no IndexedDB o avanço da base espera a confirmação da
  // escrita; se outro remoto mais novo chegar nesse meio-tempo, só ele
  // avança a base (o velho não regride nada).
  const seqAplicar = (aplicarRemoto._seq = (aplicarRemoto._seq || 0) + 1);
  const baseAntesAplicar = syncBase;
  const modoIdb = typeof persistenciaModo === 'function' && persistenciaModo() === 'indexeddb';
  // Relógio: só aplica diferença se d.atualizado estiver perto de agora (evita
  // aprender um offset de dias quando o outro aparelho escreveu há muito tempo).
  try {
    const tsServidor = d.atualizado && typeof d.atualizado.toMillis === 'function' ? d.atualizado.toMillis() : null;
    if (tsServidor) {
      const diff = tsServidor - Date.now();
      if (Math.abs(diff) <= MAX_RELOGIO_OFFSET) {
        relogioOffset = diff;
        gravarRawLocal(RELOGIO_KEY, JSON.stringify(relogioOffset));
      }
    }
  } catch {}
  if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
  const local = dadosLocaisSync();
  let remoto;
  let secoesAusentes = [];
  if (typeof sanitizarDadosEntrada === 'function') {
    const saneado = sanitizarDadosEntrada(d, {fontesBase: configFontes, migrarIds: true});
    remoto = saneado.dados;
    secoesAusentes = saneado.ausentes || [];
  } else {
    const limparObj = typeof limparMapaSeguro === 'function' ? limparMapaSeguro : (x => x || {});
    remoto = {
      edicoes: limparObj(d.edicoes, {validarEdicao: true}),
      novos: (Array.isArray(d.novos) ? d.novos : []).filter(n => n && typeof n === 'object').map(n => ({...n, key: n.key || (n.c + '|' + n.t)})),
      capas: limparObj(d.capas, {preservarNulos: true}),
      colecoes: Array.isArray(d.colecoes) ? d.colecoes : [],
      perfil: limparPerfilMinimo(d.perfil),
      fontes: d.fontes ? {...configFontes, ...limparObj(d.fontes)} : {...configFontes}
    };
    if (d.escalaNotas !== 10) migrarNotasObjeto(remoto.edicoes, remoto.novos);
    if (typeof migrarIdsDados === 'function') remoto = {...remoto, ...migrarIdsDados(remoto).dados, fontes: remoto.fontes};
  }
  /* Seção ausente no documento remoto NÃO é seção vazia: trata como
     "não mudou" (vale o local), senão biblioteca de 1 item apagaria
     sem aviso. Seção presente vazia continua sendo exclusão (guarda/
     destrave decidem). */
  secoesAusentes.forEach(secao => { remoto[secao] = syncClone(local[secao]); });
  /* Campo desconhecido de perfil/fontes que o aparelho antigo não
     conhece: ausência no remoto não é deleção — injeta o valor local
     pra deleção não propagar (desmarcar conhecido manda valor vazio). */
  const injetarDesconhecidosLocais = (remObj, locObj, conhecidos) => {
    if (!remObj || !locObj || typeof remObj !== 'object' || typeof locObj !== 'object') return remObj;
    const out = {...remObj};
    for (const [k, v] of Object.entries(locObj)) {
      if (!conhecidos.has(k) && !Object.hasOwn(out, k)) definirMapaFb(out, k, syncClone(v));
    }
    return out;
  };
  remoto.perfil = injetarDesconhecidosLocais(remoto.perfil, local.perfil, new Set(['coresAbas']));
  if (remoto.perfil && !Object.hasOwn(remoto.perfil, 'naoDuplicados')
      && typeof perfil !== 'undefined' && perfil && Object.hasOwn(perfil, 'naoDuplicados')) {
    remoto.perfil = {...remoto.perfil, naoDuplicados: syncClone(perfil.naoDuplicados)};
  }
  remoto.fontes = injetarDesconhecidosLocais(remoto.fontes, local.fontes, new Set(['ordem', 'on']));
  const remCfgPrelim = d.conquistasCfg ? normalizarConqCfg(d.conquistasCfg) : null;
  if (remCfgPrelim) {
    const cfgComDesconhecidos = injetarDesconhecidosLocais(remCfgPrelim, conquistasCfg,
      new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']));
    Object.keys(cfgComDesconhecidos).forEach(k => {
      if (!Object.hasOwn(remCfgPrelim, k)) definirMapaFb(remCfgPrelim, k, cfgComDesconhecidos[k]);
    });
  }
  let base = syncBase || null;
  let baseCfg = syncBaseConqCfg || null;
  let guardaRestaurar = {};
  let guardaRestaurarCfg = null;
  /* Exclusão remota incremental (passo de até 2 desde a base) reancora o
     pico ao cruzar metade dele: quem apaga um-a-um no outro aparelho não
     dispara a guarda anti-salami aqui. Passo grande não reancora. */
  if (base && typeof contarSecoesDados === 'function') {
    const cB = contarSecoesDados(base), cR = contarSecoesDados(remoto);
    const picosAjustados = {...guardaPicos};
    let ajustou = false;
    for (const secao of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']) {
      const pico = picosAjustados[secao] || 0;
      if (pico >= 4 && cR[secao] <= Math.floor(pico / 2) && cB[secao] > Math.floor(pico / 2)
          && (cB[secao] - cR[secao]) >= 0 && (cB[secao] - cR[secao]) <= 2) {
        if (cR[secao] > 0) picosAjustados[secao] = cR[secao]; else delete picosAjustados[secao];
        ajustou = true;
      }
    }
    if (baseCfg && remCfgPrelim && typeof contarSubCfg === 'function') {
      const sB = contarSubCfg(baseCfg), sR = contarSubCfg(remCfgPrelim);
      for (const sub of ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']) {
        const chave = 'conquistasCfg.' + sub;
        const pico = picosAjustados[chave] || 0;
        if (pico >= 4 && sR[sub] <= Math.floor(pico / 2) && sB[sub] > Math.floor(pico / 2)
            && (sB[sub] - sR[sub]) >= 0 && (sB[sub] - sR[sub]) <= 2) {
          if (sR[sub] > 0) picosAjustados[chave] = sR[sub]; else delete picosAjustados[chave];
          ajustou = true;
        }
      }
    }
    if (ajustou) gravarGuardaPicos(picosAjustados);
  }
  if (typeof aplicarGuardaEncolhimento === 'function') {
    const guarda = aplicarGuardaEncolhimento(base, local, remoto, {
      baseCfg,
      localCfg: conquistasCfg,
      remotoCfg: remCfgPrelim,
      carimbosLocal: syncCarimbos,
      carimbosRemoto: d.syncMeta?.carimbos || {},
      chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
      cfgEditadoLocalmente: conqCfgEditadoLocalmente,
      picos: guardaPicos,
      secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
    });
    base = guarda.baseSeguro;
    baseCfg = guarda.baseCfgSeguro;
    guardaRestaurar = guarda.restaurar || {};
    guardaRestaurarCfg = guarda.restaurarCfg || null;
    gravarGuardaPicos(guarda.picos);
    if (guarda.alertas.length) {
      const agoraA = agoraSync();
      guarda.alertas.forEach(a => {
        registrarConflitos([{
          caminho: `guarda|${a.secao}|encolhimento`,
          local: a.qtdLocal,
          remoto: a.qtdRemoto,
          vencedor: 'protegido',
          em: agoraA
        }]);
      });
      syncUltimoErro = `Guarda de proteção acionada (${guarda.alertas.map(a => a.secao).join(', ')}): dados preservados por união segura.`;
      toast('Proteção de sincronização acionada: perda brusca bloqueada (detalhes no Diagnóstico).');
    }
  }
  const mescla = typeof syncMesclar === 'function'
    ? syncMesclar(base, local, remoto, syncCarimbos, d.syncMeta?.carimbos || {}, agoraSync())
    : {dados: remoto, conflitos: [], carimbos: {}};
  const dados = mescla.dados;
  /* Ambos zerados com base cheia: a guarda manda restaurar da base. */
  Object.entries(guardaRestaurar).forEach(([secao, valor]) => { dados[secao] = valor; });
  /* Poda de órfãos provados por tombstone (item de coleção excluído). */
  if (typeof podarOrfaosComTombstone === 'function') {
    const poda = podarOrfaosComTombstone(dados, {...syncCarimbos, ...(d.syncMeta?.carimbos || {})});
    if (poda.mudou) dados.colecoes = poda.dados.colecoes;
  }
  if (mescla.conflitos.length) {
    registrarConflitos(mescla.conflitos);
    toast(mescla.conflitos.length === 1
      ? 'Um conflito de sincronização foi resolvido pela edição mais recente. Detalhes no Diagnóstico.'
      : `${mescla.conflitos.length} conflitos de sincronização resolvidos pela edição mais recente. Detalhes no Diagnóstico.`);
  }
  let cfgDifere = false;
  let okPersist = true;
  let baseCfgPendente = null;
  fbAplicandoRemoto = true;
  try {
    edicoes = dados.edicoes;
    novos = dados.novos;
    capas = dados.capas;
    colecoes = dados.colecoes;
    perfil = limparPerfilMinimo(dados.perfil);
    configFontes = typeof sanitizarFontes === 'function' ? sanitizarFontes(dados.fontes, configFontes) : {...configFontes, ...dados.fontes};
    normalizarFontes();
    okPersist = [
      gravarJSON(EDICOES_KEY, edicoes),
      gravarJSON(NOVOS_KEY, novos),
      gravarJSON(CAPAS_KEY, capas),
      gravarJSON(COLECOES_KEY, colecoes),
      gravarJSON(PERFIL_KEY, perfil),
      gravarFontes()
    ].every(v => v !== false);
    aplicarCoresConta();
    if (d.conquistasSeparadas) marcarConqSeparadas(true);
    if (d.itensSeparados) marcarItensSeparados(true);
    if (!d.conquistasSeparadas && d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas) && Object.keys(d.conquistas).length) {
      const remotas = sanitizarConquistasParaSync(d.conquistas);
      Object.entries(remotas).forEach(([id, ent]) => {
        const atual = lerMapaFb(conquistasSync, id);
        definirMapaFb(conquistasSync, id, typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(atual, ent) : ent);
      });
      gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
    }
    if (d.conquistasCfg) {
      const workerAntes = conquistasCfg.psnWorker || '';
      const origAntes = origemWorkerLocal(workerAntes);
      const rawWorkerRem = typeof d.conquistasCfg.psnWorker === 'string' ? d.conquistasCfg.psnWorker.trim().replace(/\/+$/, '') : '';
      const remWorkerInseguro = !!(rawWorkerRem && !origemWorkerLocal(rawWorkerRem));
      const psnKeyLocal = conquistasCfg.psnKey || (() => { try { return (localStorage.getItem('hub-psn-key-v1') || '').trim(); } catch { return ''; } })();
      const remCfg = remCfgPrelim || normalizarConqCfg(d.conquistasCfg);
      if (remWorkerInseguro) {
        remCfg.psnWorker = workerAntes;
        syncUltimoErro = 'Endereço Worker PSN inválido recusado (exige https://).';
      }
      const mescladoCfg = typeof mesclarConqCfg === 'function'
        ? mesclarConqCfg(baseCfg, conquistasCfg, remCfg)
        : remCfg;
      conquistasCfg = normalizarConqCfg(mescladoCfg);
      const origDepois = origemWorkerLocal(conquistasCfg.psnWorker);
      if (origDepois && origDepois !== origAntes) {
        const aceitarNovoWorker = typeof confirm === 'function' && confirm(`A sincronização apontou o Worker PlayStation para:\n${conquistasCfg.psnWorker}\n\nAceitar este Worker? Por segurança, nenhuma chave atual será vinculada ao novo endereço sem confirmação.`);
        if (!aceitarNovoWorker) {
          conquistasCfg.psnWorker = workerAntes;
          if (psnKeyLocal) conquistasCfg.psnKey = psnKeyLocal;
          syncUltimoErro = 'Troca automática de Worker PSN bloqueada sem sua confirmação.';
          toast('Troca automática do Worker PSN cancelada; chaves protegidas.');
        } else {
          conquistasCfg.psnKey = '';
          definirOrigemPendenteWorker();
          try { localStorage.removeItem('hub-psn-key-v1'); } catch {}
          toast('Worker PSN alterado — confirme suas chaves nas configurações para este novo endereço.');
        }
      } else if (psnKeyLocal) {
        conquistasCfg.psnKey = psnKeyLocal;
        // Sem auto-confirmação: origem pendente continua pendente até o
        // Pedro confirmar nas configurações.
      }
      if (gravarJSON(CONQ_CFG_KEY, conquistasCfg) === false) okPersist = false;
      const remSem = {...remCfg}; delete remSem.psnKey;
      const atuSem = {...conquistasCfg}; delete atuSem.psnKey;
      if (okPersist && (!baseCfg || !syncBaseConqCfg || JSON.stringify(baseCfg) === JSON.stringify(syncBaseConqCfg))) {
        // No IndexedDB a base da cfg também só avança com a escrita
        // confirmada (INV-2), junto com a base dos dados.
        if (modoIdb) baseCfgPendente = remSem;
        else syncBaseConqCfg = remSem;
      }
      cfgDifere = typeof syncIgual === 'function'
        ? !syncIgual(atuSem, remSem)
        : JSON.stringify(atuSem) !== JSON.stringify(remSem);
      syncUltimoCfg = snapshotCfgSync();
    }
    if (guardaRestaurarCfg) {
      /* Ambos zerados: marcas voltam da base (chave/Worker locais ficam). */
      conquistasCfg = normalizarConqCfg({
        ...guardaRestaurarCfg,
        psnWorker: conquistasCfg.psnWorker || guardaRestaurarCfg.psnWorker || '',
        psnKey: conquistasCfg.psnKey || ''
      });
      if (gravarJSON(CONQ_CFG_KEY, conquistasCfg) === false) okPersist = false;
      syncUltimoCfg = snapshotCfgSync();
      cfgDifere = true;
    }
  } finally { fbAplicandoRemoto = false; }
  if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
  const avancarBase = () => {
    syncBase = remoto;
    if (baseCfgPendente) syncBaseConqCfg = baseCfgPendente;
    // Carimbos da mescla + os que nasceram localmente durante a espera
    // da confirmação (vale o mais recente de cada caminho).
    const carimbosMesclados = {...mescla.carimbos};
    Object.entries(syncCarimbos || {}).forEach(([c, ts]) => {
      if (!Object.hasOwn(carimbosMesclados, c) || Number(ts) > Number(carimbosMesclados[c])) {
        carimbosMesclados[c] = ts;
      }
    });
    syncCarimbos = carimbosMesclados;
    syncUltimoLocal = dadosLocaisSync();
  };
  const posAplicar = () => {
    recarregarItens();
    // Se este aparelho guarda listas completas com desbloqueios (o PC que lê a
    // pasta da Steam) e o que veio da nuvem estava resumido/truncado, reconstrói
    // e reenvia a versão completa. Só envia se algo realmente mudar.
    if (typeof reconstruirConquistasSync === 'function'
        && typeof steamLocal !== 'undefined' && steamLocal
        && Object.values(steamLocal).some(e => Array.isArray(e?.achs) && e.achs.some(a => a && a[5]))) {
      reconstruirConquistasSync(true);
    }
    montarFontes();
    if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
    if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
    if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
    render();
  };
  const difereDoRemoto = () => {
    const achatadoLocal = typeof syncAchatar === 'function' ? syncAchatar(dadosLocaisSync()) : null;
    const achatadoRemoto = typeof syncAchatar === 'function' ? syncAchatar(remoto) : null;
    return !achatadoLocal || achatadoLocal.size !== achatadoRemoto.size ||
      [...achatadoLocal].some(([c, v]) => !syncIgual(v, achatadoRemoto.has(c) ? achatadoRemoto.get(c) : undefined));
  };
  if (!modoIdb) {
    const basePersistida = okPersist && confirmarPersistenciaDadosLocais();
    if (basePersistida) {
      avancarBase();
      if (!gravarSyncLocal()) {
        setSyncEstado('err', 'Armazenamento local cheio');
        return;
      }
    } else {
      syncUltimoErro = 'Armazenamento local cheio: base de sync mantida para não reverter dados.';
      setSyncEstado('err', 'Armazenamento local cheio');
    }
    posAplicar();
    // Se a mescla guardou algo deste aparelho que a nuvem ainda não tem, envia.
    if (basePersistida && (difereDoRemoto() || cfgDifere)) agendarEnvio();
    return;
  }
  // IndexedDB: mostra a mescla já, mas a base só avança depois que a
  // escrita dos dados confirmar (INV-2). Reload no meio: dados e base
  // persistidos continuam coerentes e a mescla se refaz.
  posAplicar();
  const difere = difereDoRemoto();
  (async () => {
    const okDados = okPersist && await confirmarPersistenciaDadosLocaisAsync();
    if (seqAplicar !== aplicarRemoto._seq) return;
    if (!okDados) {
      syncUltimoErro = 'Armazenamento local cheio: base de sync mantida para não reverter dados.';
      setSyncEstado('err', 'Armazenamento local cheio');
      return;
    }
    if (syncBase !== baseAntesAplicar && syncBase !== remoto) return; // envio já avançou a base
    const prevBase = syncBase, prevBaseCfg = syncBaseConqCfg;
    const prevCarimbos = syncCarimbos, prevUltLocal = syncUltimoLocal;
    avancarBase();
    if (!(await gravarSyncLocalConfirmado())) {
      if (seqAplicar === aplicarRemoto._seq && syncBase === remoto) {
        syncBase = prevBase;
        syncBaseConqCfg = prevBaseCfg;
        syncCarimbos = prevCarimbos;
        syncUltimoLocal = prevUltLocal;
      }
      setSyncEstado('err', 'Armazenamento local cheio');
      return;
    }
    if (difere || cfgDifere) agendarEnvio();
  })().catch(err => {
    if (typeof registrarErroApp === 'function') registrarErroApp('aplicar-remoto-idb', err);
  });
}
/* Migração legado -> itens separados: escreve os documentos dos itens e
   só então marca migrado (o marcador no principal vai no envio seguinte).
   Sem permissão nas regras, fica no modo legado sem perder nada e tenta
   de novo depois (throttle de 30s) — atualizou as regras, migra sozinho. */
async function migrarItensSeNecessario(dadosOpt, carimbosOpt, jaGuardado){
  if (!fbDocRef || !fbDocPronto || itensSeparados || !fbItensCol) return false;
  if (ultimoPrincipalRemoto === undefined) return false; // ainda não viu o remoto
  if (!fbItensPronto && !itensIndisponivel) return false;
  if (Date.now() - itensMigracaoUltimaTentativa < 30000) return false;
  const enviados = dadosOpt || dadosLocaisSync();
  if (!jaGuardado && syncBase && typeof aplicarGuardaEncolhimento === 'function') {
    const cfgSem = {...conquistasCfg}; delete cfgSem.psnKey;
    const guarda = aplicarGuardaEncolhimento(syncBase, enviados, syncBase, {
      baseCfg: syncBaseConqCfg, localCfg: cfgSem, remotoCfg: syncBaseConqCfg || cfgSem,
      carimbosLocal: syncCarimbos,
      chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
      cfgEditadoLocalmente: conqCfgEditadoLocalmente,
      picos: guardaPicos,
      secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
    });
    if (guarda.alertas.some(a => a.lado === 'local')) return false; // destrave decide no envio
  }
  itensMigracaoUltimaTentativa = Date.now();
  const sessaoMig = fbSessaoId;
  const tinhaItens = (enviados.novos || []).length > 0;
  try {
    await enviarItensSeparados(fbItensCol, enviados, carimbosOpt || carimbosParaEnvio());
  } catch (err) {
    if (sessaoMig !== fbSessaoId) return false;
    if (err && err.code === 'permission-denied') {
      setStatusFb('Para separar os itens e nunca encher o documento principal, atualize as regras do Firestore (Configurações > Sincronização e acesso > Copiar regras).');
    } else {
      syncUltimoErro = 'Migração de itens: ' + ((err && err.code) || '') + ' ' + ((err && err.message) || err);
    }
    return false;
  }
  if (sessaoMig !== fbSessaoId) return false;
  const estavaIndisponivel = itensIndisponivel;
  marcarItensSeparados(true);
  if (tinhaItens) toast('Itens da biblioteca movidos para documentos próprios: o documento principal ficou leve pra sempre.');
  if (estavaIndisponivel && fbUidAtual) {
    // O listener de leitura morreu por permissão; religa para receber itens.
    const uidReligar = fbUidAtual;
    setTimeout(() => { if (fbUidAtual === uidReligar) ligarSync(uidReligar); }, 2000);
  }
  return true;
}
function tentarMigrarItensSeparados(){
  migrarItensSeNecessario().then(ok => { if (ok) agendarEnvio(); }).catch(() => {});
}
/* Monta principal + itens e aplica se mudou. Chamado pelos dois listeners:
   aplicar com um lado atrasado é seguro porque a mescla é de três vias
   (o lado velho coincide com a base e o lado novo vence). */
function assinaturaRemotoMontado(){
  const p = ultimoPrincipalRemoto;
  const principalSemTs = p ? {...p, atualizado: null} : null;
  const docs = [...itensRemotosCache.entries()].map(([docId, doc]) => docId + ':' + hashItemDoc(doc)).sort();
  return hashSyncDoc({principal: principalSemTs, docs, indisponivel: itensIndisponivel});
}
function tentarAplicarRemotoMontado(){
  if (ultimoPrincipalRemoto === undefined) return;
  if (!fbItensPronto && !itensIndisponivel) return;
  const assinatura = assinaturaRemotoMontado();
  if (assinatura === ultimaAssinaturaRemotoMontado) return;
  ultimaAssinaturaRemotoMontado = assinatura;
  const montado = montarRemotoTransporte(ultimoPrincipalRemoto, itensIndisponivel ? null : [...itensRemotosCache.values()]);
  if (!montado) return;
  aplicarRemoto(montado);
  atualizarRegistroItensRecebidos();
}
function tentarMigrarConquistasSeparadas(){
  if (!fbDocRef || !fbDocPronto || conqSeparadas || conqMigracaoTentada) return;
  conqMigracaoTentada = true;
  const sessaoMig = fbSessaoId;
  const colMig = fbConqCol;
  const tinhaConq = Object.keys(conquistasSync || {}).length > 0;
  enviarConquistasSeparadas(colMig)
    .then(() => {
      if (sessaoMig !== fbSessaoId) return;
      fbConqPronto = true;
      marcarConqSeparadas(true);
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      agendarEnvio();
      if (tinhaConq) toast('Conquistas movidas para documentos próprios: o documento principal ficou leve.');
    })
    .catch(() => {
      if (sessaoMig !== fbSessaoId) return;
      setStatusFb('Para separar as conquistas e nunca encher o documento, atualize as regras do Firestore (Configurações > Sincronização e acesso > Copiar regras).');
    });
}
function ligarSync(uid){
  desligarSync();
  fbSessaoId++;
  const sessaoAtual = fbSessaoId;
  let uidSalvo = '';
  try { uidSalvo = localStorage.getItem(SYNC_UID_KEY) || ''; } catch {}
  if (uidSalvo && uidSalvo !== uid) {
    syncBase = null;
    syncBaseConqCfg = null;
    syncCarimbos = {};
    syncConflitos = [];
    gravarSyncLocal();
    marcarConqSeparadas(false);
    marcarItensSeparados(false);
    removerRawLocal('hub-conq-enviadas-v1'); removerRawLocal('hub-conq-del-enviados-v1'); removerRawLocal('hub-itens-enviados-v1');
  }
  try { localStorage.setItem(SYNC_UID_KEY, uid); } catch {}
  fbUidAtual = uid;
  fbDocRef = fbDb.collection('usuarios').doc(uid);
  fbConqCol = fbDocRef.collection('conquistas');
  fbItensCol = fbDocRef.collection('itens');
  fbItensPronto = false;
  itensIndisponivel = false;
  aguardandoItensParaEnviar = false;
  ultimoPrincipalRemoto = undefined;
  itensRemotosCache.clear();
  ultimaAssinaturaRemotoMontado = '';
  fbProntoTimer = setTimeout(() => {
    if (!fbDocPronto && fbDocRef && sessaoAtual === fbSessaoId && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      syncUltimoErro = 'Sem resposta inicial do servidor (timeout).';
      setStatusFb('Sem resposta inicial do servidor — verifique conexão ou permissões do Firestore.');
      setSyncEstado('err', 'Sem resposta do servidor');
    }
  }, 12000);
  let fbConqPrimeiroSnap = true;
  const reparosPendentes = new Set();
  fbConqUnsub = fbConqCol.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (snap.metadata.hasPendingWrites) return;
    const doServidor = !snap.metadata.fromCache;
    let mudou = false;
    const recebidas = {};
    const removidosCfg = (conquistasCfg && conquistasCfg.removidos) || {};
    const removidosIndevidos = [];
    snap.docChanges().forEach(mudanca => {
      const id = decodeURIComponent(mudanca.doc.id);
      if (mudanca.type === 'removed') {
        if (lerMapaFb(removidosCfg, id)) {
          if (lerMapaFb(conquistasSync, id)) { delete conquistasSync[id]; mudou = true; }
        } else if (lerMapaFb(conquistasSync, id)) {
          removidosIndevidos.push(id);
        }
        return;
      }
      const ent = lerMapaFb(sanitizarConquistasParaSync({[id]: mudanca.doc.data()}), id);
      if (!ent) return;
      definirMapaFb(recebidas, id, ent);
      const atual = lerMapaFb(conquistasSync, id);
      const mesclada = typeof mesclarEntradaConquista === 'function'
        ? mesclarEntradaConquista(atual, ent) : ent;
      if (JSON.stringify(mesclada) !== JSON.stringify(atual)) {
        definirMapaFb(conquistasSync, id, mesclada);
        mudou = true;
      }
    });
    if (doServidor && fbConqPrimeiroSnap && Array.isArray(snap.docs)) {
      snap.docs.forEach(doc => {
        const id = decodeURIComponent(doc.id);
        if (lerMapaFb(recebidas, id) || lerMapaFb(removidosCfg, id)) return;
        const ent = lerMapaFb(sanitizarConquistasParaSync({[id]: doc.data()}), id);
        if (!ent) return;
        definirMapaFb(recebidas, id, ent);
        const atual = lerMapaFb(conquistasSync, id);
        const mesclada = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(atual, ent) : ent;
        if (JSON.stringify(mesclada) !== JSON.stringify(atual)) {
          definirMapaFb(conquistasSync, id, mesclada);
          mudou = true;
        }
      });
    }
    if (mudou) {
      if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
      marcarConqSeparadas(true);
      gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      render();
      if (typeof modalKey !== 'undefined' && modalKey && typeof modalAberto === 'function' && modalAberto() && typeof preencherSheet === 'function') preencherSheet(modalKey);
      if (document.getElementById('conqDlg')?.open && typeof renderConquistasDlg === 'function') renderConquistasDlg();
    } else if (typeof reconstruirConquistasSync === 'function') {
      reconstruirConquistasSync(false);
    }
    removidosIndevidos.forEach(id => reparosPendentes.add(id));
    if (!doServidor && (typeof navigator === 'undefined' || navigator.onLine !== false)) return;
    fbConqPronto = true;
    const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
    const idsNaNuvem = new Set((snap.docs || []).map(doc => decodeURIComponent(doc.id)));
    const faltandoNaNuvem = (doServidor && fbConqPrimeiroSnap)
      ? Object.keys(conquistasSync || {}).filter(id => !lerMapaFb(removidos, id) && !idsNaNuvem.has(id))
      : [];
    if (doServidor) fbConqPrimeiroSnap = false;
    const reparar = [...new Set([
      ...Object.keys(recebidas).filter(id =>
        !lerMapaFb(removidos, id) &&
        (typeof nuvemPrecisaReparoConquista === 'function'
          ? nuvemPrecisaReparoConquista(lerMapaFb(conquistasSync, id), lerMapaFb(recebidas, id))
          : JSON.stringify(lerMapaFb(conquistasSync, id)) !== JSON.stringify(lerMapaFb(recebidas, id)))),
      ...faltandoNaNuvem,
      ...reparosPendentes
    ])];
    reparosPendentes.clear();
    if (doServidor && Object.keys(recebidas).length) {
      try {
        const repSet = new Set(reparar);
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        Object.entries(recebidas).forEach(([id, ent]) => {
          if (!repSet.has(id) && !lerMapaFb(enviadas, id)) definirMapaFb(enviadas, id, hashConqDoc(JSON.parse(JSON.stringify(ent))));
        });
        reparar.forEach(id => { delete enviadas[id]; });
        gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
    } else if (reparar.length) {
      try {
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        reparar.forEach(id => { delete enviadas[id]; });
        gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
    }
    if (reparar.length) agendarEnvio();
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    if (err && err.code === 'permission-denied') {
      marcarConqSeparadas(false);
      fbConqPronto = true;
      setStatusFb('Conquistas separadas sem permissão nas regras do Firestore; usando modo inline.');
    } else {
      syncUltimoErro = 'Conquistas: ' + (err?.code || '') + ' ' + (err?.message || err);
      setStatusFb('Erro ao sincronizar conquistas: ' + (err?.message || err));
      setSyncEstado('err', 'Erro ao sincronizar conquistas');
    }
  });
  let fbItensPrimeiroSnap = true;
  fbItensUnsub = fbItensCol.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (snap.metadata.hasPendingWrites) return; // eco da própria escrita
    if (fbItensPrimeiroSnap && Array.isArray(snap.docs)) {
      itensRemotosCache.clear();
      snap.docs.forEach(doc => itensRemotosCache.set(doc.id, doc.data()));
    } else {
      snap.docChanges().forEach(mudanca => {
        if (mudanca.type === 'removed') itensRemotosCache.delete(mudanca.doc.id);
        else itensRemotosCache.set(mudanca.doc.id, mudanca.doc.data());
      });
    }
    const doServidor = !snap.metadata.fromCache;
    if (!doServidor && typeof navigator !== 'undefined' && navigator.onLine !== false) return;
    fbItensPrimeiroSnap = false;
    fbItensPronto = true;
    tentarAplicarRemotoMontado();
    tentarMigrarItensSeparados();
    if (aguardandoItensParaEnviar) { aguardandoItensParaEnviar = false; enviarAgora(); }
    else if (fbPendente && !fbTimer) agendarEnvio();
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    if (err && err.code === 'permission-denied') {
      // Regras ainda sem a coleção itens: modo legado íntegro até atualizar.
      itensIndisponivel = true;
      fbItensPronto = true;
      setStatusFb('Itens separados sem permissão nas regras do Firestore; usando modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
      tentarAplicarRemotoMontado();
      if (aguardandoItensParaEnviar) { aguardandoItensParaEnviar = false; enviarAgora(); }
    } else {
      syncUltimoErro = 'Itens: ' + ((err && err.code) || '') + ' ' + ((err && err.message) || err);
      setStatusFb('Erro ao sincronizar itens: ' + ((err && err.message) || err));
      setSyncEstado('err', 'Erro ao sincronizar itens');
    }
  });
  fbUnsub = fbDocRef.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (!snap.exists) {
      if (!snap.metadata.fromCache) {
        clearTimeout(fbProntoTimer); fbProntoTimer = null;
        fbDocPronto = true;
        ultimoPrincipalRemoto = null;
        if (syncUltimoErro.startsWith('Sem resposta inicial')) syncUltimoErro = '';
        tentarAplicarRemotoMontado();
        tentarMigrarConquistasSeparadas();
        if (fbItensPronto || itensIndisponivel) enviarAgora();
        else aguardandoItensParaEnviar = true;
      } else {
        setSyncEstado(navigator.onLine ? 'ok' : 'off', navigator.onLine ? 'Sincronizado' : 'Offline (cache local)');
      }
      return;
    }
    const prontoAgora = !snap.metadata.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (!prontoAgora) return;
    clearTimeout(fbProntoTimer); fbProntoTimer = null;
    fbDocPronto = true;
    if (syncUltimoErro.startsWith('Sem resposta inicial')) syncUltimoErro = '';
    const d = snap.data();
    ultimoPrincipalRemoto = d;
    const ehEcoProprio = !!(d && d.rev && d.rev.cli === fbClientId);
    if (ehEcoProprio) {
      // Marca o montado como visto para o listener de itens não reaplicar
      // o próprio estado; edição de item do outro aparelho muda a assinatura.
      if (fbItensPronto || itensIndisponivel) ultimaAssinaturaRemotoMontado = assinaturaRemotoMontado();
      if (!snap.metadata.hasPendingWrites) setSyncEstado('ok', 'Sincronizado');
      tentarMigrarConquistasSeparadas();
      tentarMigrarItensSeparados();
      if (fbPendente && !fbTimer) agendarEnvio();
      return;
    }
    tentarAplicarRemotoMontado();
    tentarMigrarConquistasSeparadas();
    tentarMigrarItensSeparados();
    if (fbPendente && !fbTimer) agendarEnvio();
    if (snap.metadata.fromCache && !navigator.onLine) {
      setStatusFb('Offline · usando cache local');
      setSyncEstado('off', 'Offline (cache local)');
    } else if (!snap.metadata.fromCache) {
      setStatusFb('Sincronizado · conectado');
      setSyncEstado('ok', 'Sincronizado');
    }
  }, err => {
    clearTimeout(fbProntoTimer); fbProntoTimer = null;
    setStatusFb('Erro na sincronização: ' + err.message);
    setSyncEstado('err', 'Erro na sincronização');
  });
}
function desligarSync(){
  fbSessaoId++;
  clearTimeout(fbTimer); fbTimer = null;
  clearTimeout(fbProntoTimer); fbProntoTimer = null;
  fbPendente = false; fbEmVoo = 0; fbConqPronto = false; fbDocPronto = false; conqMigracaoTentada = false;
  fbItensPronto = false; itensIndisponivel = false; aguardandoItensParaEnviar = false;
  ultimoPrincipalRemoto = undefined; itensRemotosCache.clear(); ultimaAssinaturaRemotoMontado = '';
  fbUidAtual = null; fbEnvioAtivo = false; fbReenviarApos = false;
  syncUltimoLocal = null;
  enviarAgora._ultimaAssinatura = null;
  if (fbUnsub) fbUnsub();
  if (fbConqUnsub) fbConqUnsub();
  if (fbItensUnsub) fbItensUnsub();
  fbUnsub = null; fbDocRef = null; fbConqCol = null; fbConqUnsub = null; fbItensCol = null; fbItensUnsub = null;
}
function gerarRegrasFirestoreAcesso(){
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function cfgAcesso() {
      return get(/databases/$(database)/documents/config/acesso);
    }
    function acessoAtivo() {
      return exists(/databases/$(database)/documents/config/acesso)
        && cfgAcesso().data.ativo == true;
    }
    function acessoPermitido() {
      return request.auth != null && (
        !acessoAtivo()
        || request.auth.uid == cfgAcesso().data.adminUid
        || (request.auth.token.email != null
            && request.auth.token.email_verified == true
            && (request.auth.token.email.lower() in cfgAcesso().data.permitidos))
      );
    }
    match /config/modo {
      allow read: if true;
      allow write: if request.auth != null && (
        !exists(/databases/$(database)/documents/config/acesso)
        || request.auth.uid == cfgAcesso().data.adminUid
      );
    }
    match /config/acesso {
      allow read: if acessoPermitido();
      allow create: if request.auth != null
        && !exists(/databases/$(database)/documents/config/acesso)
        && request.resource.data.adminUid == request.auth.uid;
      allow update, delete: if request.auth != null
        && request.auth.uid == resource.data.adminUid;
    }
    match /usuarios/{uid} {
      allow read, write: if acessoPermitido() && request.auth.uid == uid;
      match /conquistas/{jogo} {
        allow read, write: if acessoPermitido() && request.auth.uid == uid;
      }
      match /itens/{item} {
        allow read, write: if acessoPermitido() && request.auth.uid == uid;
      }
    }
  }
}`;
}

function atualizarAuthGate(estado, email = ''){
  const gate = document.getElementById('authGate');
  const tit = document.getElementById('authGateTitle');
  const msg = document.getElementById('authGateMsg');
  const btnIn = document.getElementById('authGateEntrar');
  const btnOut = document.getElementById('authGateSair');
  if (!gate) return;
  if (estado === 'livre') {
    gate.hidden = true;
    document.body.classList.remove('is-locked');
    return;
  }
  document.body.classList.add('is-locked');
  gate.hidden = false;
  if (estado === 'verificando') {
    if (tit) tit.textContent = 'Verificando acesso…';
    if (msg) msg.textContent = 'Checando sua permissão no Firebase…';
    if (btnIn) btnIn.hidden = true;
    if (btnOut) btnOut.hidden = true;
  } else if (estado === 'negado') {
    if (tit) tit.textContent = 'Acesso não autorizado';
    if (msg) msg.textContent = `A conta ${email || 'atual'} não tem permissão para acessar este Hub. Peça liberação ao administrador.`;
    if (btnIn) btnIn.hidden = true;
    if (btnOut) btnOut.hidden = false;
  } else {
    if (tit) tit.textContent = 'Acesso restrito';
    if (msg) msg.textContent = 'Entre com uma conta Google autorizada para acessar este Hub.';
    if (btnIn) btnIn.hidden = false;
    if (btnOut) btnOut.hidden = true;
  }
}

function renderAcessoUI(){
  const box = document.getElementById('acessoBox');
  const stEl = document.getElementById('acesso-status');
  const btnAt = document.getElementById('acesso-ativar-btn');
  const btnDes = document.getElementById('acesso-desativar-btn');
  const btnReg = document.getElementById('acesso-regras-btn');
  const admWrap = document.getElementById('acesso-admin-wrap');
  const listaEl = document.getElementById('acesso-lista');
  if (!box) return;
  if (!fbUser || !fbDb) { box.hidden = true; return; }
  const emailAtual = String(fbUser.email || '').trim().toLowerCase();
  const ehAdmin = !acessoCfg || !acessoCfg.adminUid || acessoCfg.adminUid === fbUser.uid || emailAtual === ADMIN_EMAIL_PADRAO;
  if (!ehAdmin) { box.hidden = true; return; }
  box.hidden = false;
  const ativo = !!(acessoCfg && acessoCfg.ativo);
  if (stEl) {
    stEl.textContent = ativo
      ? `Acesso restrito ativo (Admin: ${acessoCfg.adminEmail || fbUser.email}). Apenas você e os e-mails abaixo entram.`
      : 'Acesso aberto: qualquer conta Google consegue entrar. Ative abaixo para restringir só a você e quem você liberar.';
  }
  if (btnAt) btnAt.hidden = ativo;
  if (btnDes) btnDes.hidden = !ativo;
  if (btnReg) btnReg.hidden = false;
  if (admWrap) admWrap.hidden = !ativo;
  if (listaEl && ativo) {
    const emails = acessoCfg?.permitidos || [];
    listaEl.innerHTML = emails.length
      ? emails.map(em => `<div class="acesso-item"><span>${esc(em)}</span><button class="link" type="button" data-acesso-rm="${esc(em)}">Remover</button></div>`).join('')
      : '<p class="hint" style="margin:4px 0 0">Nenhum outro e-mail liberado ainda (apenas o admin).</p>';
  }
}

async function salvarAcessoDoc(novoCfg){
  if (!fbDb || !fbUser) return false;
  await fbDb.collection('config').doc('acesso').set(prepararParaFirestore(novoCfg));
  await fbDb.collection('config').doc('modo').set({restrito: !!novoCfg.ativo});
  acessoCfg = novoCfg;
  modoRestrito = !!novoCfg.ativo;
  try {
    if (modoRestrito) localStorage.setItem(ACCESS_LOCK_KEY, '1');
    else localStorage.removeItem(ACCESS_LOCK_KEY);
  } catch {}
  renderAcessoUI();
  return true;
}

async function ativarAcessoRestrito(){
  if (!fbDb || !fbUser) return toast('Entre com sua conta Google primeiro.');
  try {
    const novo = {
      ativo: true,
      adminUid: fbUser.uid,
      adminEmail: String(fbUser.email || '').trim().toLowerCase(),
      permitidos: acessoCfg?.permitidos || []
    };
    await salvarAcessoDoc(novo);
    toast('Acesso restrito ativado! Cole as regras no Firestore para bloquear também no servidor.');
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      const r = gerarRegrasFirestoreAcesso();
      try { await navigator.clipboard.writeText(r); toast('Permissão negada no Firestore: regras copiadas! Cole no Firebase Console > Firestore > Regras e tente ativar de novo.'); return; } catch {}
    }
    toast(`Erro ao ativar acesso restrito: ${err?.message || 'Firestore'}`);
  }
}

async function desativarAcessoRestrito(){
  if (!fbDb || !fbUser || !acessoCfg) return;
  if (!confirm('Desativar o acesso restrito? Qualquer conta Google voltará a poder entrar.')) return;
  try {
    await salvarAcessoDoc({...acessoCfg, ativo: false});
    toast('Acesso restrito desativado.');
  } catch (err) {
    toast(`Erro: ${err?.message || 'Firestore'}`);
  }
}

async function adicionarEmailPermitido(){
  if (!fbDb || !fbUser || !acessoCfg) return;
  const inp = document.getElementById('acesso-email-inp');
  const em = String(inp?.value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
    toast('Informe um e-mail válido.');
    inp?.focus();
    return;
  }
  if (em === acessoCfg.adminEmail || acessoCfg.permitidos.includes(em)) {
    toast('Esse e-mail já está liberado.');
    return;
  }
  try {
    await salvarAcessoDoc({...acessoCfg, permitidos: [...acessoCfg.permitidos, em]});
    if (inp) inp.value = '';
    toast(`${em} liberado!`);
  } catch (err) {
    toast(`Erro ao liberar e-mail: ${err?.message || 'Firestore'}`);
  }
}

async function removerEmailPermitido(email){
  if (!fbDb || !fbUser || !acessoCfg) return;
  const alvo = String(email || '').trim().toLowerCase();
  try {
    await salvarAcessoDoc({...acessoCfg, permitidos: acessoCfg.permitidos.filter(e => e !== alvo)});
    toast(`${alvo} removido.`);
  } catch (err) {
    toast(`Erro ao remover: ${err?.message || 'Firestore'}`);
  }
}

async function verificarAcessoEIniciar(user){
  let modoConfirmado = false;
  try {
    const modoSnap = await fbDb.collection('config').doc('modo').get();
    modoConfirmado = true;
    if (modoSnap.exists) {
      const r = !!modoSnap.data()?.restrito;
      modoRestrito = r;
      try {
        if (r) localStorage.setItem(ACCESS_LOCK_KEY, '1');
        else localStorage.removeItem(ACCESS_LOCK_KEY);
      } catch {}
    } else {
      modoRestrito = false;
      try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
    }
  } catch {
    modoRestrito = false;
    try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
  }

  if (!user) {
    desligarSync();
    acessoCfg = null;
    setSyncEstado('off', 'Não conectado (local)');
    setStatusFb('Não conectado. O site continua funcionando só neste aparelho.');
    atualizarAuthGate(modoRestrito ? 'login' : 'livre');
    renderAcessoUI();
    return;
  }

  const emailUser = String(user.email || '').trim().toLowerCase();
  if (modoRestrito) atualizarAuthGate('verificando');
  try {
    const snap = await fbDb.collection('config').doc('acesso').get();
    if (fbUser !== user) return;
    if (snap.exists) {
      const d = snap.data() || {};
      acessoCfg = {
        ativo: !!d.ativo,
        adminUid: String(d.adminUid || ''),
        adminEmail: String(d.adminEmail || '').trim().toLowerCase(),
        permitidos: Array.isArray(d.permitidos) ? d.permitidos.map(e => String(e || '').trim().toLowerCase()).filter(Boolean) : []
      };
      modoRestrito = !!acessoCfg.ativo;
      try {
        if (modoRestrito) localStorage.setItem(ACCESS_LOCK_KEY, '1');
        else localStorage.removeItem(ACCESS_LOCK_KEY);
      } catch {}
      const ehAdmin = user.uid === acessoCfg.adminUid || emailUser === ADMIN_EMAIL_PADRAO;
      const permitido = !acessoCfg.ativo || ehAdmin || (emailUser && acessoCfg.permitidos.includes(emailUser));
      if (!permitido) {
        desligarSync();
        atualizarAuthGate('negado', user.email || '');
        renderAcessoUI();
        setSyncEstado('err', 'Acesso não autorizado');
        setStatusFb(`A conta ${user.email || ''} não tem permissão para acessar este Hub.`);
        return;
      }
    } else {
      acessoCfg = null;
      modoRestrito = false;
      try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
    }
  } catch (err) {
    if (fbUser !== user) return;
    if (err && err.code === 'permission-denied' && modoConfirmado && modoRestrito && emailUser !== ADMIN_EMAIL_PADRAO) {
      acessoCfg = {ativo: true, adminUid: '', adminEmail: '', permitidos: []};
      desligarSync();
      atualizarAuthGate('negado', user.email || '');
      renderAcessoUI();
      setSyncEstado('err', 'Acesso restrito');
      setStatusFb(`A conta ${user.email || ''} não tem permissão para acessar este Hub.`);
      return;
    }
    acessoCfg = null;
    modoRestrito = false;
    try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
  }

  atualizarAuthGate('livre');
  setSyncEstado('syncing', 'Sincronizando…');
  setStatusFb('Conectado como ' + (user.email || 'conta Google') + '. Sincronizando…');
  ligarSync(user.uid);
  renderAcessoUI();
}

function iniciarFirebase(){
  const perfilLimpo = limparPerfilMinimo(perfil);
  if (JSON.stringify(perfilLimpo) !== JSON.stringify(perfil || {})) {
    perfil = perfilLimpo;
    gravarRawLocal(PERFIL_KEY, JSON.stringify(perfil));
  }
  if (typeof firebase === 'undefined') { setSyncEstado('off', 'Offline (apenas local)'); return setStatusFb('Não foi possível carregar o Firebase. Verifique a conexão e abra pelo endereço publicado.'); }
  if (modoRestrito) atualizarAuthGate('verificando');
  if (!firebase.apps.length) firebase.initializeApp(fbCfg);
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
  fbDb.enablePersistence({synchronizeTabs: true}).catch(() => {});
  fbAuth.onAuthStateChanged(user => {
    fbUser = user;
    document.getElementById('fb-entrar').disabled = !!user;
    document.getElementById('fb-sair').disabled = !user;
    verificarAcessoEIniciar(user);
  });
}
function iniciarPrefs(){
  aplicarTema();
  aplicarCoresConta();
  aplicarDensidade(prefs.densidade);
  const coresGrid = document.getElementById('pref-cores-abas');
  const coresResetBtn = document.getElementById('pref-cores-reset');
  const renderPrefsCoresAbas = () => {
    const mapa = obterCoresAbasAtuais();
    if (coresGrid) {
      coresGrid.innerHTML = ABAS_COR.map(([k, nome]) => {
        const cor = corEfetivaAba(k);
        const temCustom = !!mapa[k];
        return `<div class="cor-aba-item" data-aba-item="${esc(k)}"><label class="cor-aba-pick"><span class="cor-aba-sw" style="--sw:${esc(cor)}"><input class="cor-aba-inp" type="color" data-cor-aba="${esc(k)}" value="${esc(cor)}" aria-label="Cor da aba ${esc(nome)}"></span><span class="cor-aba-nome">${esc(nome)}</span></label><button class="cor-aba-rst" type="button" data-cor-aba-rst="${esc(k)}" title="Restaurar padrão de ${esc(nome)}" aria-label="Restaurar padrão de ${esc(nome)}"${temCustom ? '' : ' hidden'}>↺</button></div>`;
      }).join('');
    }
    if (coresResetBtn) coresResetBtn.hidden = Object.keys(mapa).length === 0;
  };
  renderPrefsCoresAbasFn = renderPrefsCoresAbas;
  if (coresGrid) {
    renderPrefsCoresAbas();
    coresGrid.addEventListener('input', e => {
      const inp = e.target.closest('[data-cor-aba]');
      if (!inp) return;
      const k = inp.dataset.corAba;
      const val = String(inp.value || '').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(val)) return;
      const mapa = obterCoresAbasAtuais();
      if (val === PALETA_BASE[k].toLowerCase()) delete mapa[k];
      else mapa[k] = val;
      perfil.coresAbas = mapa;
      prefs.coresAbas = {...mapa};
      aplicarCoresAbas(mapa);
      const card = inp.closest('.cor-aba-item');
      const sw = card?.querySelector('.cor-aba-sw');
      const rst = card?.querySelector('.cor-aba-rst');
      if (sw) sw.style.setProperty('--sw', val);
      if (rst) rst.hidden = !mapa[k];
      if (coresResetBtn) coresResetBtn.hidden = Object.keys(mapa).length === 0;
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
    });
    coresGrid.addEventListener('click', e => {
      const rst = e.target.closest('[data-cor-aba-rst]');
      if (!rst) return;
      const k = rst.dataset.corAbaRst;
      const mapa = obterCoresAbasAtuais();
      delete mapa[k];
      perfil.coresAbas = mapa;
      prefs.coresAbas = {...mapa};
      aplicarCoresAbas(mapa);
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
      renderPrefsCoresAbas();
    });
  }
  if (coresResetBtn) {
    coresResetBtn.addEventListener('click', () => {
      perfil.coresAbas = {};
      prefs.coresAbas = {};
      aplicarCoresAbas({});
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
      renderPrefsCoresAbas();
    });
  }
  const densEl = document.getElementById('pref-densidade');
  const renderPrefsDens = () => {
    if (!densEl) return;
    const dAt = document.documentElement.dataset.densidade || 'padrao';
    densEl.querySelectorAll('[data-densidade]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.densidade === dAt));
    });
  };
  if (densEl) {
    renderPrefsDens();
    densEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-densidade]');
      if (!btn) return;
      prefs.densidade = btn.dataset.densidade;
      aplicarDensidade(prefs.densidade);
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDens();
      atualizarIndicadores();
    });
  }
  const titInp = document.getElementById('pref-titulo');
  if (titInp) {
    titInp.value = prefs.tituloHub || '';
    titInp.addEventListener('input', e => {
      prefs.tituloHub = e.target.value.slice(0, 40);
      gravarJSON(PREFS_KEY, prefs);
      atualizarTituloAba();
    });
  }
  atualizarTituloAba();
  const pm = document.getElementById('pref-meta');
  pm.checked = !!prefs.mostrarMeta;
  const pod = document.getElementById('pref-ocultar-dlcs');
  const dlcStWrap = document.getElementById('pref-dlcs-status-wrap');
  const dlcStEl = document.getElementById('pref-dlcs-status');
  const renderPrefsDlcStatus = () => {
    if (!dlcStWrap || !dlcStEl) return;
    dlcStWrap.hidden = !prefs.ocultarDlcs;
    const ativos = ocultarDlcsLista();
    const opcoes = [['todos', 'Todos', null], ...(FILTROS_POR_CAT.jogo || []).map(([k, s]) => [k, k, STATUS_COR[s.length === 1 ? s[0] : 'Zerado']])];
    dlcStEl.innerHTML = opcoes.map(([k, l, cor]) =>
      `<button class="dlc-st-chip" type="button" data-dlc-grp="${esc(k)}" aria-pressed="${ativos.includes(k)}">${cor ? `<span class="dot" style="--c:${esc(cor)}"></span>` : ''}${esc(l)}</button>`
    ).join('');
  };
  if (dlcStEl) {
    dlcStEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-dlc-grp]');
      if (!btn) return;
      const grp = btn.dataset.dlcGrp;
      const atualLista = [...ocultarDlcsLista()];
      const idx = atualLista.indexOf(grp);
      if (idx >= 0) atualLista.splice(idx, 1);
      else atualLista.push(grp);
      prefs.ocultarDlcsEm = atualLista;
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDlcStatus();
      render();
    });
  }
  if (pod) {
    pod.checked = !!prefs.ocultarDlcs;
    renderPrefsDlcStatus();
    pod.addEventListener('change', e => {
      prefs.ocultarDlcs = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDlcStatus();
      render();
    });
  }
  // Saúde, Concluídas, Conquistas e Diagnóstico: menu de páginas extras (js/extras.js)
  pm.addEventListener('change', e => {
    prefs.mostrarMeta = e.target.checked;
    gravarJSON(PREFS_KEY, prefs);
    render();
  });
  const aplicarOcultarNomes = () => {
    if (prefs.ocultarNomes) document.documentElement.dataset.semNomes = '1';
    else delete document.documentElement.dataset.semNomes;
  };
  aplicarOcultarNomes();
  const tn = document.getElementById('toggleNomes');
  if (tn) {
    tn.checked = !!prefs.ocultarNomes;
    tn.addEventListener('change', e => {
      prefs.ocultarNomes = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      aplicarOcultarNomes();
    });
  }
  const pfb = document.getElementById('pref-feedback');
  if (pfb) {
    pfb.checked = !!prefs.feedbackSensorial;
    pfb.addEventListener('change', e => {
      prefs.feedbackSensorial = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      if (prefs.feedbackSensorial) feedbackUI('concluir');
    });
  }
}
function iniciarSync(){
  iniciarPrefs();
  const entrarGoogle = () => {
    if (!fbAuth) return setStatusFb('Firebase indisponível offline.');
    fbAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider())
      .catch(err => setStatusFb('Não entrou: ' + err.message));
  };
  document.getElementById('fb-entrar')?.addEventListener('click', entrarGoogle);
  document.getElementById('authGateEntrar')?.addEventListener('click', entrarGoogle);
  document.getElementById('fb-sair')?.addEventListener('click', () => { if (fbAuth) fbAuth.signOut(); });
  document.getElementById('authGateSair')?.addEventListener('click', () => { if (fbAuth) fbAuth.signOut(); });
  document.getElementById('acesso-ativar-btn')?.addEventListener('click', ativarAcessoRestrito);
  document.getElementById('acesso-desativar-btn')?.addEventListener('click', desativarAcessoRestrito);
  document.getElementById('acesso-add-btn')?.addEventListener('click', adicionarEmailPermitido);
  document.getElementById('acesso-email-inp')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); adicionarEmailPermitido(); }
  });
  document.getElementById('acesso-lista')?.addEventListener('click', e => {
    const b = e.target.closest('[data-acesso-rm]');
    if (b) removerEmailPermitido(b.dataset.acessoRm);
  });
  document.getElementById('acesso-regras-btn')?.addEventListener('click', async () => {
    const r = gerarRegrasFirestoreAcesso();
    try { await navigator.clipboard.writeText(r); toast('Regras do Firestore copiadas!'); }
    catch { prompt('Copie estas regras no Firebase Console > Firestore > Regras:', r); }
  });
  let fbCarregandoScripts = false;
  const carregarScriptsFirebaseOnline = () => {
    if (typeof firebase !== 'undefined' || fbCarregandoScripts) return;
    fbCarregandoScripts = true;
    const urls = [
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js'
    ];
    const passo = idx => {
      if (idx >= urls.length) {
        fbCarregandoScripts = false;
        iniciarFirebase();
        return;
      }
      const sc = document.createElement('script');
      sc.src = urls[idx];
      sc.onload = () => passo(idx + 1);
      sc.onerror = () => { fbCarregandoScripts = false; };
      document.head.appendChild(sc);
    };
    passo(0);
  };
  window.addEventListener('offline', () => { if (fbUser) setSyncEstado('off', 'Sem internet (local)'); });
  window.addEventListener('online', () => {
    if (typeof firebase === 'undefined') {
      setSyncEstado('syncing', 'Conectando ao Firebase…');
      carregarScriptsFirebaseOnline();
      return;
    }
    if (fbUser && fbDocRef) {
      setSyncEstado('syncing', 'Reconectando…');
      if (fbPendente && fbDocPronto) agendarEnvio();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && fbPendente && fbDocRef) enviarAgora(); });
  iniciarFirebase();
}

