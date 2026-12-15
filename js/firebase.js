/* ---------- notificações ---------- */
const NOTIF_KEY = 'hub-midias-notif-v1';
let notifs = lerJSON(NOTIF_KEY, []);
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
let colecoes = lerJSON(COLECOES_KEY, []);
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
  for (const [id, ent] of Object.entries(obj)) {
    if (!ent || typeof ent !== 'object') continue;
    const item = {
      n: String(ent.n || ''),
      tot: toInt(ent.tot),
      done: toInt(ent.done),
      ult: toInt(ent.ult)
    };
    if (ent.online) item.online = 1;
    if (ent.psn) item.psn = 1;
    if (ent.platina) item.platina = 1;
    if (ent.plat) item.plat = String(ent.plat);
    if (ent.svc) item.svc = String(ent.svc);
    if (ent.img) item.img = String(ent.img);
    let arr = null;
    if (typeof ent.achsStr === 'string' && ent.achsStr.length > 2) {
      try { arr = JSON.parse(ent.achsStr); } catch { arr = null; }
    } else if (Array.isArray(ent.achs) && ent.achs.length) {
      arr = ent.achs;
    }
    if (Array.isArray(arr)) {
      const limpo = arr.filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null);
      if (limpo.length) {
        item.achsStr = (typeof ent.achsStr === 'string' && limpo.length === arr.length)
          ? ent.achsStr
          : JSON.stringify(limpo);
        item.tot = Math.max(item.tot, limpo.length);
      }
    }
    if (item.tot > 0 && item.done > item.tot) item.done = item.tot;
    out[id] = item;
  }
  return out;
}
const rawConqSyncInit = lerJSON(CONQUISTAS_KEY, {});
let conquistasSync = sanitizarConquistasParaSync(rawConqSyncInit);
if (rawConqSyncInit && typeof rawConqSyncInit === 'object' && !Array.isArray(rawConqSyncInit) && Object.values(rawConqSyncInit).some(v => v && Array.isArray(v.achs))) {
  try { localStorage.setItem(CONQUISTAS_KEY, JSON.stringify(conquistasSync)); } catch {}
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
function normalizarConqCfg(v){
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const banners = {};
  if (o.banners && typeof o.banners === 'object' && !Array.isArray(o.banners)) {
    for (const [k, u] of Object.entries(o.banners)) {
      const val = typeof u === 'string' ? u.trim() : '';
      if (/^https?:\/\//i.test(val)) banners[String(k)] = val;
    }
  }
  const psnWorker = typeof urlWorkerSegura === 'function'
    ? urlWorkerSegura(o.psnWorker)
    : ((typeof o.psnWorker === 'string' && (/^https:\/\//i.test(o.psnWorker.trim()) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(o.psnWorker.trim()))) ? o.psnWorker.trim().replace(/\/+$/, '') : '');
  const psnKey = typeof o.psnKey === 'string' ? o.psnKey.trim() : '';
  const prioRaw = String(o.prioridade || 'steam');
  const prioridade = (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam';
  return {
    ocultos: Array.isArray(o.ocultos) ? [...new Set(o.ocultos.map(String))].sort() : [],
    destravados: (o.destravados && typeof o.destravados === 'object' && !Array.isArray(o.destravados)) ? o.destravados : {},
    travados: (o.travados && typeof o.travados === 'object' && !Array.isArray(o.travados)) ? o.travados : {},
    removidos: (o.removidos && typeof o.removidos === 'object' && !Array.isArray(o.removidos)) ? o.removidos : {},
    banners,
    psnWorker,
    psnKey,
    prioridade
  };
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
let syncBase = lerJSON(SYNC_BASE_KEY, null);
let syncBaseConqCfg = lerJSON(SYNC_BASE_CFG_KEY, null);
let syncCarimbos = lerJSON(SYNC_META_KEY, {});
let syncConflitos = lerJSON(CONFLITOS_KEY, []);
let relogioOffset = Number(lerJSON(RELOGIO_KEY, 0)) || 0;
if (Math.abs(relogioOffset) > MAX_RELOGIO_OFFSET) {
  relogioOffset = 0;
  try { localStorage.setItem(RELOGIO_KEY, '0'); } catch {}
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
function confirmarPersistenciaDadosLocais(){
  if (typeof chavesNaoPersistidas !== 'function') return true;
  const pendentes = chavesNaoPersistidas();
  if (!pendentes.length) return true;
  const mapaValores = {
    [EDICOES_KEY]: () => edicoes,
    [NOVOS_KEY]: () => novos,
    [CAPAS_KEY]: () => capas,
    [FONTES_KEY]: () => configFontes,
    [PERFIL_KEY]: () => perfil,
    [COLECOES_KEY]: () => colecoes,
    [CONQUISTAS_KEY]: () => conquistasSync,
    [CONQ_CFG_KEY]: () => conquistasCfg
  };
  for (const k of pendentes) {
    if (Object.hasOwn(mapaValores, k)) {
      const val = mapaValores[k]();
      if (gravarJSON(k, val) === false) return false;
    } else {
      return false;
    }
  }
  return chavesNaoPersistidas().length === 0;
}
function gravarSyncLocal(){
  const chavesSync = [SYNC_BASE_KEY, SYNC_BASE_CFG_KEY, SYNC_META_KEY, CONFLITOS_KEY];
  const antes = chavesSync.map(k => {
    try { return [k, localStorage.getItem(k)]; } catch { return [k, null]; }
  });
  try {
    localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(syncBase));
    localStorage.setItem(SYNC_BASE_CFG_KEY, JSON.stringify(syncBaseConqCfg));
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(syncCarimbos));
    localStorage.setItem(CONFLITOS_KEY, JSON.stringify(syncConflitos.slice(-50)));
    return true;
  } catch (err) {
    for (const [k, oldV] of antes) {
      try {
        if (oldV === null) localStorage.removeItem(k);
        else localStorage.setItem(k, oldV);
      } catch {}
    }
    if (typeof registrarErroApp === 'function') registrarErroApp('sync-storage', err);
    if (typeof window !== 'undefined') window.__erroArmazenamento = 'Armazenamento local cheio (localStorage). Estado de sincronização não salvo.';
    if (typeof syncUltimoErro !== 'undefined') syncUltimoErro = 'Armazenamento local cheio ao salvar estado de sincronização.';
    return false;
  }
}
function registrarCarimbosLocais(){
  if (typeof syncCarimbar !== 'function') return;
  const atualLocal = dadosLocaisSync();
  /* Carimbo nasce da AÇÃO de edição: só o passo syncUltimoLocal -> atual é
     carimbado (tombstones de exclusões feitas uma a uma acumulam e cobrem a
     guarda). Queda brusca num passo só (>80% ou zerar seção com >=2) não
     cunha tombstone nem carimbo em massa: é indistinguível de corrupção, e
     quem decide é o destrave no envio. Nunca carimbar contra {}. */
  const prev = syncUltimoLocal || syncBase || atualLocal;
  const baseCarimbo = JSON.parse(JSON.stringify(prev));
  if (typeof contarSecoesDados === 'function') {
    const cPrev = contarSecoesDados(prev);
    const cAtual = contarSecoesDados(atualLocal);
    for (const secao of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']) {
      const qP = cPrev[secao], qA = cAtual[secao];
      const quedaBrusca = (qP >= 10 && qA <= Math.floor(qP * 0.2)) || (qP >= 2 && qA === 0)
        || ((secao === 'perfil' || secao === 'fontes') && qP >= 1 && qA === 0);
      if (quedaBrusca) baseCarimbo[secao] = JSON.parse(JSON.stringify(atualLocal[secao] ?? (secao === 'colecoes' || secao === 'novos' ? [] : {})));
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
    const subsIncrementais = ['ocultos', 'destravados', 'travados', 'removidos', 'banners'].filter(sub => {
      const qP = cPrevCfg[sub], qA = cAtualCfg[sub];
      return !((qP >= 2 && qA === 0) || (qP >= 10 && qA <= Math.floor(qP * 0.2)));
    });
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
    if (removidos[id]) return;
    const ent = JSON.parse(JSON.stringify(entBruta)); // tira undefined, que o Firestore recusa
    const hash = hashConqDoc(ent);
    if (enviadas[id] !== hash) ops.push({tipo: 'set', id, ent, hash});
  });
  const idsDeletar = new Set([
    ...Object.keys(enviadas).filter(id => removidos[id]),
    ...Object.keys(removidos).filter(id => !delEnviados[id])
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
  Object.keys(novoDel).forEach(id => { if (!removidos[id]) delete novoDel[id]; });
  ops.forEach(op => {
    if (falhas.some(f => f.startsWith(op.id + ':'))) return;
    if (op.tipo === 'set') { novoRegistro[op.id] = op.hash; delete novoDel[op.id]; }
    else { delete novoRegistro[op.id]; novoDel[op.id] = 1; }
  });
  try {
    localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(novoRegistro));
    localStorage.setItem('hub-conq-del-enviados-v1', JSON.stringify(novoDel));
  } catch {}
  return true;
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
        secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
      });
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
              ? ['ocultos', 'destravados', 'travados', 'removidos', 'banners']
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
          try { localStorage.setItem('hub-guarda-destrave-v1', JSON.stringify({sig: assinaturaGuarda, ok: !!liberado})); } catch {}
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
              ? ['ocultos', 'destravados', 'travados', 'removidos', 'banners']
              : [a.secao.slice('conquistasCfg.'.length)]))];
          if (subsCfgAlertadas.length && typeof carimbarCfgExcluidos === 'function') {
            syncCarimbos = carimbarCfgExcluidos(syncBaseConqCfg, cfgSemSegredo, agora, syncCarimbos, subsCfgAlertadas);
          }
          gravarSyncLocal();
        } else {
          guardaEnv.alertas.forEach(a => {
            syncConflitos = [...syncConflitos, {caminho: `guarda|${a.secao}|envio`, local: a.qtdLocal, remoto: a.qtdRemoto, vencedor: 'bloqueado', em: agora}].slice(-50);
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
    const limiteCarimbo = agora - 90 * 24 * 3600 * 1000;
    const tetoFuturo = agora + MAX_RELOGIO_OFFSET;
    const carimbosEnvio = Object.fromEntries(
      Object.entries(syncCarimbos)
        .filter(([, ts]) => Number(ts) >= limiteCarimbo)
        .map(([c, ts]) => [c, Number(ts) > tetoFuturo ? agora : Number(ts)])
    );
    const dados = JSON.parse(JSON.stringify({escalaNotas: 10, esquema: 2, edicoes, novos, capas, fontes: configFontes, perfil, colecoes, conquistas: conqSeparadas ? {} : sanitizarConquistasParaSync(conquistasSync), conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo, syncMeta: {carimbos: carimbosEnvio}, rev: {cli: fbClientId, seq: meuSeq}}));
    let assinatura = JSON.stringify({...dados, rev: null});
    dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
    const envioConq = (conqSeparadas && fbConqPronto)
      ? enviarConquistasSeparadas(conqColEnvio).catch(err => {
          syncUltimoErro = 'Conquistas separadas: ' + (err.code || '') + ' ' + (err.message || err);
          if (err.code === 'permission-denied') {
            marcarConqSeparadas(false);
            dados.conquistas = sanitizarConquistasParaSync(conquistasSync);
            dados.conquistasSeparadas = false;
            assinatura = JSON.stringify({...dados, rev: null});
            setStatusFb('Conquistas separadas sem permissão nas regras do Firestore; voltei ao modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
          }
        })
      : Promise.resolve();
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
    // Conquistas vão sempre (elas têm documentos próprios e podem ter
    // mudado mesmo sem edição no resto); só o documento principal é
    // pulado quando nada mudou desde o último envio.
    envioConq.then(() => {
      if (!mesmoDono()) return null;
      return assinatura === enviarAgora._ultimaAssinatura ? null : docRefEnvio.set(dados);
    })
      .then(() => {
        if (!mesmoDono()) { finalizarEnvio(); return; }
        enviarAgora._ultimaAssinatura = assinatura;
        if (!confirmarPersistenciaDadosLocais()) {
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
          // perguntar de novo em vez de auto-liberar.
          try {
            const dAtual = lerJSON('hub-guarda-destrave-v1', null);
            if (dAtual && dAtual.sig === destraveSigUsada) localStorage.removeItem('hub-guarda-destrave-v1');
          } catch {}
        }
        if (!gravarSyncLocal()) {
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
      })
      .catch(err => {
        if (!mesmoDono()) return;
        syncUltimoErro = (err.code || '') + ' ' + (err.message || err);
        setStatusFb('Erro ao sincronizar: ' + err.message);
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
function limparPerfilMinimo(p){
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const norm = typeof normalizarCoresAbas === 'function' ? normalizarCoresAbas(p.coresAbas) : (p.coresAbas && typeof p.coresAbas === 'object' ? {...p.coresAbas} : {});
  return Object.keys(norm).length ? {coresAbas: norm} : {};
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
  // Relógio: só aplica diferença se d.atualizado estiver perto de agora (evita
  // aprender um offset de dias quando o outro aparelho escreveu há muito tempo).
  try {
    const tsServidor = d.atualizado && typeof d.atualizado.toMillis === 'function' ? d.atualizado.toMillis() : null;
    if (tsServidor) {
      const diff = tsServidor - Date.now();
      if (Math.abs(diff) <= MAX_RELOGIO_OFFSET) {
        relogioOffset = diff;
        localStorage.setItem(RELOGIO_KEY, JSON.stringify(relogioOffset));
      }
    }
  } catch {}
  if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
  let remoto;
  if (typeof sanitizarDadosEntrada === 'function') {
    remoto = sanitizarDadosEntrada(d, {fontesBase: configFontes, migrarIds: true}).dados;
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
  const local = dadosLocaisSync();
  const remCfgPrelim = d.conquistasCfg ? normalizarConqCfg(d.conquistasCfg) : null;
  let base = syncBase || null;
  let baseCfg = syncBaseConqCfg || null;
  if (typeof aplicarGuardaEncolhimento === 'function') {
    const guarda = aplicarGuardaEncolhimento(base, local, remoto, {
      baseCfg,
      localCfg: conquistasCfg,
      remotoCfg: remCfgPrelim,
      carimbosLocal: syncCarimbos,
      carimbosRemoto: d.syncMeta?.carimbos || {},
      chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
      cfgEditadoLocalmente: conqCfgEditadoLocalmente,
      secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
    });
    base = guarda.baseSeguro;
    baseCfg = guarda.baseCfgSeguro;
    if (guarda.alertas.length) {
      const agoraA = agoraSync();
      guarda.alertas.forEach(a => {
        syncConflitos = [...syncConflitos, {
          caminho: `guarda|${a.secao}|encolhimento`,
          local: a.qtdLocal,
          remoto: a.qtdRemoto,
          vencedor: 'protegido',
          em: agoraA
        }].slice(-50);
      });
      syncUltimoErro = `Guarda de proteção acionada (${guarda.alertas.map(a => a.secao).join(', ')}): dados preservados por união segura.`;
      toast('Proteção de sincronização acionada: perda brusca bloqueada (detalhes no Diagnóstico).');
    }
  }
  const mescla = typeof syncMesclar === 'function'
    ? syncMesclar(base, local, remoto, syncCarimbos, d.syncMeta?.carimbos || {}, agoraSync())
    : {dados: remoto, conflitos: [], carimbos: {}};
  const dados = mescla.dados;
  if (mescla.conflitos.length) {
    syncConflitos = [...syncConflitos, ...mescla.conflitos].slice(-50);
    toast(mescla.conflitos.length === 1
      ? 'Um conflito de sincronização foi resolvido pela edição mais recente. Detalhes no Diagnóstico.'
      : `${mescla.conflitos.length} conflitos de sincronização resolvidos pela edição mais recente. Detalhes no Diagnóstico.`);
  }
  let cfgDifere = false;
  let okPersist = true;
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
    if (!d.conquistasSeparadas && d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas) && Object.keys(d.conquistas).length) {
      const remotas = sanitizarConquistasParaSync(d.conquistas);
      Object.entries(remotas).forEach(([id, ent]) => {
        conquistasSync[id] = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(conquistasSync[id], ent) : ent;
      });
      try { localStorage.setItem(CONQUISTAS_KEY, JSON.stringify(conquistasSync)); } catch {}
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
        syncBaseConqCfg = remSem;
      }
      cfgDifere = typeof syncIgual === 'function'
        ? !syncIgual(atuSem, remSem)
        : JSON.stringify(atuSem) !== JSON.stringify(remSem);
      syncUltimoCfg = snapshotCfgSync();
    }
  } finally { fbAplicandoRemoto = false; }
  if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
  const basePersistida = okPersist && confirmarPersistenciaDadosLocais();
  if (basePersistida) {
    syncBase = remoto;
    syncCarimbos = mescla.carimbos;
    syncUltimoLocal = dadosLocaisSync();
    if (!gravarSyncLocal()) {
      setSyncEstado('err', 'Armazenamento local cheio');
      return;
    }
  } else {
    syncUltimoErro = 'Armazenamento local cheio: base de sync mantida para não reverter dados.';
    setSyncEstado('err', 'Armazenamento local cheio');
  }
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
  // Se a mescla guardou algo deste aparelho que a nuvem ainda não tem, envia.
  const achatadoLocal = typeof syncAchatar === 'function' ? syncAchatar(dadosLocaisSync()) : null;
  const achatadoRemoto = typeof syncAchatar === 'function' ? syncAchatar(remoto) : null;
  const difere = !achatadoLocal || achatadoLocal.size !== achatadoRemoto.size ||
    [...achatadoLocal].some(([c, v]) => !syncIgual(v, achatadoRemoto.has(c) ? achatadoRemoto.get(c) : undefined));
  if (basePersistida && (difere || cfgDifere)) agendarEnvio();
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
    try { localStorage.removeItem('hub-conq-enviadas-v1'); localStorage.removeItem('hub-conq-del-enviados-v1'); } catch {}
  }
  try { localStorage.setItem(SYNC_UID_KEY, uid); } catch {}
  fbUidAtual = uid;
  fbDocRef = fbDb.collection('usuarios').doc(uid);
  fbConqCol = fbDocRef.collection('conquistas');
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
        if (removidosCfg[id]) {
          if (conquistasSync[id]) { delete conquistasSync[id]; mudou = true; }
        } else if (conquistasSync[id]) {
          removidosIndevidos.push(id);
        }
        return;
      }
      const ent = sanitizarConquistasParaSync({[id]: mudanca.doc.data()})[id];
      if (!ent) return;
      recebidas[id] = ent;
      const mesclada = typeof mesclarEntradaConquista === 'function'
        ? mesclarEntradaConquista(conquistasSync[id], ent) : ent;
      if (JSON.stringify(mesclada) !== JSON.stringify(conquistasSync[id])) {
        conquistasSync[id] = mesclada;
        mudou = true;
      }
    });
    if (doServidor && fbConqPrimeiroSnap && Array.isArray(snap.docs)) {
      snap.docs.forEach(doc => {
        const id = decodeURIComponent(doc.id);
        if (recebidas[id] || removidosCfg[id]) return;
        const ent = sanitizarConquistasParaSync({[id]: doc.data()})[id];
        if (!ent) return;
        recebidas[id] = ent;
        const mesclada = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(conquistasSync[id], ent) : ent;
        if (JSON.stringify(mesclada) !== JSON.stringify(conquistasSync[id])) {
          conquistasSync[id] = mesclada;
          mudou = true;
        }
      });
    }
    if (mudou) {
      if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
      marcarConqSeparadas(true);
      try { localStorage.setItem(CONQUISTAS_KEY, JSON.stringify(conquistasSync)); } catch {}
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
      ? Object.keys(conquistasSync || {}).filter(id => !removidos[id] && !idsNaNuvem.has(id))
      : [];
    if (doServidor) fbConqPrimeiroSnap = false;
    const reparar = [...new Set([
      ...Object.keys(recebidas).filter(id =>
        !removidos[id] &&
        (typeof nuvemPrecisaReparoConquista === 'function'
          ? nuvemPrecisaReparoConquista(conquistasSync[id], recebidas[id])
          : JSON.stringify(conquistasSync[id]) !== JSON.stringify(recebidas[id]))),
      ...faltandoNaNuvem,
      ...reparosPendentes
    ])];
    reparosPendentes.clear();
    if (doServidor && Object.keys(recebidas).length) {
      try {
        const repSet = new Set(reparar);
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        Object.entries(recebidas).forEach(([id, ent]) => {
          if (!repSet.has(id) && !enviadas[id]) enviadas[id] = hashConqDoc(JSON.parse(JSON.stringify(ent)));
        });
        reparar.forEach(id => { delete enviadas[id]; });
        localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
    } else if (reparar.length) {
      try {
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        reparar.forEach(id => { delete enviadas[id]; });
        localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(enviadas));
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
  let ultimoDocRevChave = '';
  fbUnsub = fbDocRef.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (!snap.exists) {
      if (!snap.metadata.fromCache) {
        clearTimeout(fbProntoTimer); fbProntoTimer = null;
        fbDocPronto = true;
        if (syncUltimoErro.startsWith('Sem resposta inicial')) syncUltimoErro = '';
        tentarMigrarConquistasSeparadas();
        enviarAgora();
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
    const ehEcoProprio = !!(d && d.rev && d.rev.cli === fbClientId);
    if (ehEcoProprio) {
      if (!snap.metadata.hasPendingWrites) setSyncEstado('ok', 'Sincronizado');
      tentarMigrarConquistasSeparadas();
      if (fbPendente && !fbTimer) agendarEnvio();
      return;
    }
    const tsMs = (d && d.atualizado && typeof d.atualizado.toMillis === 'function') ? d.atualizado.toMillis() : 0;
    const revChave = `${tsMs}|${d?.rev?.cli || ''}|${d?.rev?.seq || ''}`;
    if (revChave === '0||' || revChave !== ultimoDocRevChave) {
      ultimoDocRevChave = revChave;
      aplicarRemoto(d);
    }
    tentarMigrarConquistasSeparadas();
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
  fbUidAtual = null; fbEnvioAtivo = false; fbReenviarApos = false;
  syncUltimoLocal = null;
  enviarAgora._ultimaAssinatura = null;
  if (fbUnsub) fbUnsub();
  if (fbConqUnsub) fbConqUnsub();
  fbUnsub = null; fbDocRef = null; fbConqCol = null; fbConqUnsub = null;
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
  await fbDb.collection('config').doc('acesso').set(novoCfg);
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
    try { localStorage.setItem(PERFIL_KEY, JSON.stringify(perfil)); } catch {}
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

