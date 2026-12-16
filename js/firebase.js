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
function tocarSomNotif(){
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = window.__hubAudioCtx || (window.__hubAudioCtx = new Ctx());
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const agora = ctx.currentTime;
    [[587.33, 0], [880, 0.085]].forEach(([freq, delay]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, agora + delay);
      gain.gain.setValueAtTime(0.0001, agora + delay);
      gain.gain.exponentialRampToValueAtTime(0.045, agora + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, agora + delay + 0.19);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(agora + delay);
      osc.stop(agora + delay + 0.21);
    });
  } catch(e){}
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
      if (_achsDecodeCache.size > 120) _achsDecodeCache.clear();
      _achsDecodeCache.set(raw, arr);
      return arr;
    }
  } catch {}
  return null;
}
const SYNC_ESC_PREFIXO = 'hub-esc~v1~';
function desembrulharFirestore(v){
  if (Array.isArray(v)) return v.map(desembrulharFirestore);
  if (!v || typeof v !== 'object') return v;
  const chaves = Object.keys(v);
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'lista' && Array.isArray(v[chaves[0]])) {
    return v[chaves[0]].map(desembrulharFirestore);
  }
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'obj'
      && v[chaves[0]] && typeof v[chaves[0]] === 'object' && !Array.isArray(v[chaves[0]])) {
    return desembrulharFirestore(v[chaves[0]]);
  }
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'json' && typeof v[chaves[0]] === 'string') {
    try { return JSON.parse(v[chaves[0]]); } catch { return null; }
  }
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith(SYNC_ESC_PREFIXO + 'longo~') && val && typeof val === 'object' && !Array.isArray(val)
        && typeof val[SYNC_ESC_PREFIXO + 'nome'] === 'string' && Object.hasOwn(val, SYNC_ESC_PREFIXO + 'valor')) {
      Object.defineProperty(out, val[SYNC_ESC_PREFIXO + 'nome'], {value: desembrulharFirestore(val[SYNC_ESC_PREFIXO + 'valor']), enumerable: true, writable: true, configurable: true});
      continue;
    }
    let nome = k;
    if (k.startsWith(SYNC_ESC_PREFIXO)) {
      try { nome = decodeURIComponent(k.slice(SYNC_ESC_PREFIXO.length)); } catch {}
    }
    Object.defineProperty(out, nome, {value: desembrulharFirestore(val), enumerable: true, writable: true, configurable: true});
  }
  return out;
}
function idDocConq(id){
  const s = String(id ?? '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  let enc;
  try { enc = encodeURIComponent(s); } catch { enc = encodeURIComponent(s.replace(/[^\x00-\x7F]/g, '?')); }
  if (!enc || s.startsWith(SYNC_ESC_PREFIXO)) enc = SYNC_ESC_PREFIXO + enc;
  if (enc === '.' || enc === '..') enc = enc.replace(/\./g, '%2E');
  if (/^__.*__$/.test(enc)) enc = '%5F' + enc.slice(1);
  return enc;
}
function idDeDocConq(docId){
  const s = String(docId ?? '');
  if (s.startsWith(SYNC_ESC_PREFIXO)) {
    try { return decodeURIComponent(s.slice(SYNC_ESC_PREFIXO.length)); } catch { return s.slice(SYNC_ESC_PREFIXO.length); }
  }
  try { return decodeURIComponent(s); } catch { return s; }
}
function mesclarEntradaConquistaSimples(atual, rem){
  if (!atual || typeof atual !== 'object') return rem ? sanitizarConquistasParaSync({x: rem}).x : null;
  if (!rem || typeof rem !== 'object') return sanitizarConquistasParaSync({x: atual}).x;
  const aA = decodificarAchs(atual);
  const aR = decodificarAchs(rem);
  const temA = Array.isArray(aA) && aA.length > 0;
  const temR = Array.isArray(aR) && aR.length > 0;
  let achsFinal = null;
  if (temA && temR) {
    const usarR = aR.length > aA.length;
    const baseLista = (usarR ? aR : aA).map(x => Array.isArray(x) ? [...x] : x);
    const outraLista = usarR ? aA : aR;
    const porId = new Map();
    const porNome = new Map();
    outraLista.forEach((a, idx) => {
      if (!Array.isArray(a)) return;
      const ident = String(a[8] || '').trim().toLowerCase();
      if (ident && !porId.has(ident)) porId.set(ident, a);
      const nome = String(a[0] || '').trim().toLowerCase();
      if (nome && !porNome.has(nome)) porNome.set(nome, a);
    });
    const mesmoTam = baseLista.length === outraLista.length;
    let casou = false;
    baseLista.forEach(a => {
      if (!Array.isArray(a)) return;
      const ident = String(a[8] || '').trim().toLowerCase();
      const nome = String(a[0] || '').trim().toLowerCase();
      if ((ident && porId.has(ident)) || (nome && porNome.has(nome))) casou = true;
    });
    achsFinal = baseLista.map((a, idx) => {
      if (!Array.isArray(a)) return a;
      const ident = String(a[8] || '').trim().toLowerCase();
      const nome = String(a[0] || '').trim().toLowerCase();
      const b = (ident && porId.get(ident)) || (nome && porNome.get(nome)) || (!casou && mesmoTam ? outraLista[idx] : null);
      if (!Array.isArray(b)) return a;
      const d = (a[5] || b[5]) ? 1 : 0;
      const ts = Math.max(Number(a[6] || 0), Number(b[6] || 0));
      const c = [...a];
      c[5] = d;
      if (ts > 0) c[6] = ts;
      return c;
    });
  } else if (temA) {
    achsFinal = aA;
  } else if (temR) {
    achsFinal = aR;
  }
  const doneLista = Array.isArray(achsFinal) ? achsFinal.filter(a => a && a[5]).length : 0;
  const totLista = Array.isArray(achsFinal) ? achsFinal.length : 0;
  const out = {
    n: String(rem.n || atual.n || ''),
    tot: Math.max(Number(atual.tot || 0), Number(rem.tot || 0), totLista),
    done: Math.max(Number(atual.done || 0), Number(rem.done || 0), doneLista),
    ult: Math.max(Number(atual.ult || 0), Number(rem.ult || 0))
  };
  if (atual.online || rem.online) out.online = 1;
  if (atual.psn || rem.psn) out.psn = 1;
  if (atual.platina || rem.platina) out.platina = 1;
  if (rem.plat || atual.plat) out.plat = String(rem.plat || atual.plat);
  if (rem.svc || atual.svc) out.svc = String(rem.svc || atual.svc);
  if (rem.img || atual.img) out.img = String(rem.img || atual.img);
  if (Array.isArray(achsFinal) && achsFinal.length) out.achsStr = JSON.stringify(achsFinal);
  else if (typeof atual.achsStr === 'string' && atual.achsStr) out.achsStr = atual.achsStr;
  else if (typeof rem.achsStr === 'string' && rem.achsStr) out.achsStr = rem.achsStr;
  return out;
}
function nuvemPrecisaReparoConquistaSimples(local, remoto){
  if (!local) return false;
  if (!remoto) return true;
  if (Number(local.done || 0) > Number(remoto.done || 0)) return true;
  if (local.platina && !remoto.platina) return true;
  const aL = decodificarAchs(local);
  const aR = decodificarAchs(remoto);
  if (Array.isArray(aL) && aL.length && (!Array.isArray(aR) || !aR.length)) return true;
  if (Array.isArray(aL) && Array.isArray(aR)) {
    const dL = aL.filter(a => a && a[5]).length;
    const dR = aR.filter(a => a && a[5]).length;
    if (dL > dR || aL.length > aR.length) return true;
  }
  return false;
}
function hashConqDoc(ent){
  const texto = JSON.stringify(ent);
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36) + ':' + texto.length;
}
function gravarConquistasLocalSafe(){
  try { localStorage.setItem(CONQUISTAS_KEY, JSON.stringify(conquistasSync)); } catch {}
}
function sanitizarConquistasParaSync(obj){
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [id, ent] of Object.entries(obj)) {
    if (!ent || typeof ent !== 'object') continue;
    const item = {
      n: String(ent.n || ''),
      tot: Number(ent.tot || 0),
      done: Number(ent.done || 0),
      ult: Number(ent.ult || 0)
    };
    if (ent.online) item.online = 1;
    if (ent.psn) item.psn = 1;
    if (ent.platina) item.platina = 1;
    if (ent.plat) item.plat = String(ent.plat);
    if (ent.svc) item.svc = String(ent.svc);
    if (ent.img) item.img = String(ent.img);
    if (typeof ent.achsStr === 'string' && ent.achsStr) item.achsStr = ent.achsStr;
    else if (Array.isArray(ent.achs) && ent.achs.length) item.achsStr = JSON.stringify(ent.achs);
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
  const psnRaw = typeof o.psnWorker === 'string' ? o.psnWorker.trim().replace(/\/+$/, '') : '';
  const psnWorker = /^https?:\/\//i.test(psnRaw) ? psnRaw : '';
  const psnKey = typeof o.psnKey === 'string' ? o.psnKey.trim() : '';
  const prioRaw = String(o.prioridade || 'steam');
  const prioridade = (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam';
  return {
    ocultos: Array.isArray(o.ocultos) ? [...new Set(o.ocultos.map(String))] : [],
    destravados: (o.destravados && typeof o.destravados === 'object' && !Array.isArray(o.destravados)) ? o.destravados : {},
    travados: (o.travados && typeof o.travados === 'object' && !Array.isArray(o.travados)) ? o.travados : {},
    ...(o.destravadosId && typeof o.destravadosId === 'object' && !Array.isArray(o.destravadosId) ? {destravadosId: o.destravadosId} : {}),
    ...(o.travadosId && typeof o.travadosId === 'object' && !Array.isArray(o.travadosId) ? {travadosId: o.travadosId} : {}),
    ...(o.removidos && typeof o.removidos === 'object' && !Array.isArray(o.removidos) ? {removidos: o.removidos} : {}),
    banners,
    psnWorker,
    psnKey,
    prioridade
  };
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
SYNC_KEYS_LIST = [EDICOES_KEY, NOVOS_KEY, CAPAS_KEY, KEYS_KEY, FONTES_KEY, PERFIL_KEY, COLECOES_KEY, CONQUISTAS_KEY, CONQ_CFG_KEY];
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
let fbConqCol = null, fbConqUnsub = null, fbDocPronto = false, conqIndisponivel = false, itensBridgeFeita = false;
let conqSeparadas = true;
try {
  const fSep = localStorage.getItem('hub-conq-separadas-v1');
  if (fSep === '0') conqSeparadas = false;
} catch {}
function marcarConqSeparadas(v){
  conqSeparadas = !!v;
  try { localStorage.setItem('hub-conq-separadas-v1', v ? '1' : '0'); } catch {}
}
let fbAplicandoRemoto = false, fbPendente = false, fbEmVoo = 0, fbSeq = 0, fbSessaoId = 0;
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
  fbPendente = true;
  if (!fbDocRef) return;
  clearTimeout(fbTimer);
  setSyncEstado('syncing', 'Sincronizando…');
  if (fbDocPronto) fbTimer = setTimeout(enviarAgora, 800);
}
async function enviarConquistasSeparadas(colRef){
  if (!colRef) return {ok: false, escritos: 0};
  if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
  const enviadas = lerJSON('hub-conq-enviadas-v1', {});
  const delEnviados = lerJSON('hub-conq-del-enviados-v1', {});
  const atuais = sanitizarConquistasParaSync(conquistasSync);
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  const ops = [];
  for (const [id, entBruta] of Object.entries(atuais)) {
    if (Object.hasOwn(removidos, id)) continue;
    let ent = {...entBruta};
    if (ent.achsStr && new TextEncoder().encode(JSON.stringify(ent)).length > 980000) {
      delete ent.achsStr;
    }
    const h = hashConqDoc(ent);
    if (enviadas[id] !== h) ops.push({tipo: 'set', id, ent, hash: h});
  }
  const idsDel = new Set([
    ...Object.keys(enviadas).filter(id => Object.hasOwn(removidos, id)),
    ...Object.keys(removidos).filter(id => !Object.hasOwn(delEnviados, id))
  ]);
  idsDel.forEach(id => ops.push({tipo: 'del', id}));
  let escritos = 0;
  for (const op of ops) {
    const ref = colRef.doc(idDocConq(op.id));
    if (op.tipo === 'set') {
      await ref.set(op.ent);
      enviadas[op.id] = op.hash;
      delete delEnviados[op.id];
    } else {
      await ref.delete();
      delete enviadas[op.id];
      delEnviados[op.id] = 1;
    }
    escritos++;
  }
  try {
    localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(enviadas));
    localStorage.setItem('hub-conq-del-enviados-v1', JSON.stringify(delEnviados));
  } catch {}
  return {ok: true, escritos};
}
async function sincronizarConquistasDaNuvem(silencioso = false){
  if (!fbDocRef && !fbConqCol) {
    if (!silencioso) toast('Entre com Google em Configurações para sincronizar conquistas.');
    return {ok: false, atualizados: 0};
  }
  let atualizados = 0;
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  const mesclarRemota = (id, rawEnt) => {
    if (!rawEnt || typeof rawEnt !== 'object' || Object.hasOwn(removidos, id)) return;
    const ent = sanitizarConquistasParaSync({[id]: desembrulharFirestore(rawEnt)})[id];
    if (!ent) return;
    const prev = Object.hasOwn(conquistasSync, id) ? conquistasSync[id] : null;
    const mesclada = mesclarEntradaConquistaSimples(prev, ent);
    if (JSON.stringify(mesclada) !== JSON.stringify(prev)) {
      conquistasSync[id] = mesclada;
      atualizados++;
    }
  };
  let leuAlgo = false;
  if (fbConqCol) {
    try {
      const snap = await fbConqCol.get({source: 'server'}).catch(() => fbConqCol.get());
      if (snap && Array.isArray(snap.docs)) {
        leuAlgo = true;
        snap.docs.forEach(doc => mesclarRemota(idDeDocConq(doc.id), doc.data()));
      }
    } catch {}
  }
  if (fbDocRef && (!leuAlgo || !conqSeparadas)) {
    try {
      const docSnap = await fbDocRef.get({source: 'server'}).catch(() => fbDocRef.get());
      const d = docSnap && docSnap.exists ? desembrulharFirestore(docSnap.data()) : null;
      if (d && d.conquistas && typeof d.conquistas === 'object') {
        Object.entries(d.conquistas).forEach(([id, ent]) => mesclarRemota(id, ent));
      }
    } catch {}
  }
  if (atualizados > 0) {
    gravarConquistasLocalSafe();
    if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
    if (typeof sincronizarPlatinadosConquistas === 'function') sincronizarPlatinadosConquistas(true);
    if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
    render();
    if (typeof modalKey !== 'undefined' && modalKey && typeof modalAberto === 'function' && modalAberto() && typeof preencherSheet === 'function') preencherSheet(modalKey);
    if (document.getElementById('conqDlg')?.open && typeof renderConquistasDlg === 'function') renderConquistasDlg();
  }
  if (!silencioso) {
    toast(atualizados > 0
      ? `Conquistas atualizadas da nuvem (${atualizados} ${atualizados === 1 ? 'jogo' : 'jogos'})!`
      : 'Conquistas já estão em dia com a nuvem.');
  }
  return {ok: true, atualizados};
}
function enviarAgora(){
  if (!fbDocRef || !fbDocPronto) { fbPendente = true; return; }
  clearTimeout(fbTimer);
  fbTimer = null;
  fbPendente = false;
  const meuSeq = ++fbSeq;
  const sessaoEnv = fbSessaoId;
  fbEmVoo++;
  setSyncEstado('syncing', 'Sincronizando…');
  (async () => {
    let usarSep = conqSeparadas && !!fbConqCol && !conqIndisponivel;
    if (usarSep) {
      try {
        await enviarConquistasSeparadas(fbConqCol);
      } catch (err) {
        if (err && err.code === 'permission-denied') {
          conqIndisponivel = true;
          marcarConqSeparadas(false);
          usarSep = false;
        } else throw err;
      }
    }
    if (sessaoEnv !== fbSessaoId || !fbDocRef) return;
    const dados = JSON.parse(JSON.stringify({
      escalaNotas: 10, edicoes, novos, capas, chaves: normalizarChaves(chaves),
      fontes: configFontes, perfil, colecoes,
      conquistas: usarSep ? {} : sanitizarConquistasParaSync(conquistasSync),
      conquistasSeparadas: usarSep,
      itensSeparados: false,
      conquistasCfg,
      rev: {cli: fbClientId, seq: meuSeq}
    }));
    dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
    await fbDocRef.set(dados);
    if (sessaoEnv !== fbSessaoId) return;
    fbEmVoo = Math.max(0, fbEmVoo - 1);
    if (fbPendente || fbEmVoo > 0) return;
    const hora = new Date().toLocaleTimeString('pt-BR', {timeStyle:'short'});
    setStatusFb('Sincronizado às ' + hora);
    setSyncEstado('ok', 'Sincronizado às ' + hora);
  })().catch(err => {
    if (sessaoEnv !== fbSessaoId) return;
    fbEmVoo = Math.max(0, fbEmVoo - 1);
    fbPendente = true;
    setStatusFb('Erro ao sincronizar: ' + (err?.message || err));
    setSyncEstado('err', 'Erro ao sincronizar');
  });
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
function aplicarRemoto(dBruto){
  const d = desembrulharFirestore(dBruto) || {};
  fbAplicandoRemoto = true;
  let migrou = false;
  try {
    if (d.edicoes && typeof d.edicoes === 'object') edicoes = d.edicoes;
    if (Array.isArray(d.novos)) novos = d.novos.map(n => ({...n, key: n.key || (n.c + '|' + n.t)}));
    if (d.capas && typeof d.capas === 'object') capas = d.capas;
    if (d.escalaNotas !== 10) migrou = migrarNotasObjeto(edicoes, novos);
    if (d.chaves && typeof d.chaves === 'object' && !Array.isArray(d.chaves)) {
      chaves = normalizarChaves(d.chaves);
      gravarJSON(KEYS_KEY, chaves);
    } else if (Object.keys(normalizarChaves(chaves)).length > 0) {
      migrou = true;
    }
    if (d.fontes) { configFontes = {...configFontes, ...d.fontes}; normalizarFontes(); }
    gravarJSON(EDICOES_KEY, edicoes);
    gravarJSON(NOVOS_KEY, novos);
    gravarJSON(CAPAS_KEY, capas);
    gravarFontes();
    if (d.perfil) {
      const pLimpo = {...d.perfil};
      delete pLimpo.analises; delete pLimpo.top5; delete pLimpo.top5PorCat; delete pLimpo.revLikes;
      delete pLimpo.bio; delete pLimpo.handle; delete pLimpo.banner; delete pLimpo.socialVisivel;
      delete pLimpo.codigo; delete pLimpo.nome; delete pLimpo.foto;
      perfil = pLimpo;
    }
    gravarJSON(PERFIL_KEY, perfil);
    aplicarCoresConta();
    if (Array.isArray(d.colecoes)) { colecoes = d.colecoes; gravarJSON(COLECOES_KEY, colecoes); }
    if (d.conquistasSeparadas) marcarConqSeparadas(true);
    if (d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas) && Object.keys(d.conquistas).length) {
      const remConq = sanitizarConquistasParaSync(d.conquistas);
      const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
      for (const [id, ent] of Object.entries(remConq)) {
        if (Object.hasOwn(removidos, id)) continue;
        conquistasSync[id] = mesclarEntradaConquistaSimples(conquistasSync[id], ent);
      }
      gravarConquistasLocalSafe();
      if (conqSeparadas && !d.conquistasSeparadas) migrou = true;
    }
    if (d.conquistasCfg) {
      let psnKeyLocal = conquistasCfg.psnKey || '';
      if (!psnKeyLocal) {
        try { psnKeyLocal = (localStorage.getItem('hub-psn-key-v1') || '').trim(); } catch {}
      }
      conquistasCfg = normalizarConqCfg(d.conquistasCfg);
      if (!('psnKey' in d.conquistasCfg) && psnKeyLocal) {
        conquistasCfg.psnKey = psnKeyLocal;
        migrou = true;
      }
      try {
        if (conquistasCfg.psnKey) localStorage.setItem('hub-psn-key-v1', conquistasCfg.psnKey);
        else localStorage.removeItem('hub-psn-key-v1');
      } catch {}
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
  } finally { fbAplicandoRemoto = false; }
  recarregarItens();
  if (typeof reconstruirConquistasSync === 'function'
      && typeof steamLocal !== 'undefined' && steamLocal
      && Object.values(steamLocal).some(e => Array.isArray(e?.achs) && e.achs.some(a => a && a[5]))) {
    reconstruirConquistasSync(true);
  }
  if (migrou) agendarEnvio();
  montarFontes();
  if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
  if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
  if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
  render();
}
function ligarSync(uid){
  desligarSync();
  const sessaoAtual = ++fbSessaoId;
  fbDocRef = fbDb.collection('usuarios').doc(uid);
  fbConqCol = fbDocRef.collection('conquistas');
  let primeiroConq = true;
  fbConqUnsub = fbConqCol.onSnapshot(snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (snap.metadata.hasPendingWrites) return;
    const doServidor = !snap.metadata.fromCache;
    if (!doServidor && navigator.onLine !== false) return;
    conqIndisponivel = false;
    marcarConqSeparadas(true);
    const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
    let mudou = false;
    let precisaSubir = false;
    const recebidas = {};
    const enviadas = lerJSON('hub-conq-enviadas-v1', {});
    const aplicarDoc = (id, rawData) => {
      if (Object.hasOwn(removidos, id)) return;
      const ent = sanitizarConquistasParaSync({[id]: desembrulharFirestore(rawData)})[id];
      if (!ent) return;
      recebidas[id] = ent;
      const cur = Object.hasOwn(conquistasSync, id) ? conquistasSync[id] : null;
      const mesclada = mesclarEntradaConquistaSimples(cur, ent);
      if (JSON.stringify(mesclada) !== JSON.stringify(cur)) {
        conquistasSync[id] = mesclada;
        mudou = true;
      }
      if (nuvemPrecisaReparoConquistaSimples(conquistasSync[id], ent)) {
        delete enviadas[id];
        precisaSubir = true;
      } else if (doServidor && !enviadas[id]) {
        enviadas[id] = hashConqDoc(ent);
      }
    };
    if (primeiroConq && Array.isArray(snap.docs)) {
      snap.docs.forEach(doc => aplicarDoc(idDeDocConq(doc.id), doc.data()));
    } else {
      snap.docChanges().forEach(m => {
        const id = idDeDocConq(m.doc.id);
        if (m.type === 'removed') {
          if (Object.hasOwn(removidos, id)) {
            if (Object.hasOwn(conquistasSync, id)) { delete conquistasSync[id]; mudou = true; }
          } else if (Object.hasOwn(conquistasSync, id)) {
            delete enviadas[id];
            precisaSubir = true;
          }
          return;
        }
        aplicarDoc(id, m.doc.data());
      });
    }
    if (primeiroConq && doServidor) {
      primeiroConq = false;
      Object.keys(conquistasSync || {}).forEach(id => {
        if (!Object.hasOwn(removidos, id) && !Object.hasOwn(recebidas, id)) {
          delete enviadas[id];
          precisaSubir = true;
        }
      });
    }
    try { localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(enviadas)); } catch {}
    if (mudou) {
      gravarConquistasLocalSafe();
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      if (typeof sincronizarPlatinadosConquistas === 'function') sincronizarPlatinadosConquistas(true);
      if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
      render();
      if (typeof modalKey !== 'undefined' && modalKey && typeof modalAberto === 'function' && modalAberto() && typeof preencherSheet === 'function') preencherSheet(modalKey);
      if (document.getElementById('conqDlg')?.open && typeof renderConquistasDlg === 'function') renderConquistasDlg();
    }
    if (precisaSubir && fbDocPronto) agendarEnvio();
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    if (err && err.code === 'permission-denied') {
      conqIndisponivel = true;
      marcarConqSeparadas(false);
    }
  });
  fbUnsub = fbDocRef.onSnapshot(async snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (snap.metadata.hasPendingWrites || fbPendente || fbEmVoo > 0) { setSyncEstado('syncing', 'Sincronizando…'); return; }
    if (snap.metadata.fromCache && navigator.onLine !== false) return;
    if (!snap.exists) {
      fbDocPronto = true;
      if (!snap.metadata.fromCache) enviarAgora();
      else setSyncEstado(navigator.onLine ? 'ok' : 'off', navigator.onLine ? 'Sincronizado' : 'Offline (cache local)');
      return;
    }
    const d = snap.data();
    const ehEcoProprio = !!(d && d.rev && d.rev.cli === fbClientId);
    if (d && d.itensSeparados && !Array.isArray(d.novos) && !itensBridgeFeita) {
      try {
        const col = fbDocRef.collection('itens');
        const itSnap = await col.get({source: 'server'}).catch(() => col.get());
        if (sessaoAtual !== fbSessaoId) return;
        const docs = [];
        const edRec = {}, capRec = {};
        const ordemIds = Array.isArray(d.ordemNovos) ? d.ordemNovos : [];
        const posOrd = new Map(ordemIds.map((id, idx) => [String(id), idx]));
        itSnap.docs.forEach(doc => {
          const item = desembrulharFirestore(doc.data());
          if (!item || typeof item !== 'object' || item.excluido) return;
          const id = String(item.id || idDeDocConq(doc.id));
          if (item.novo && typeof item.novo === 'object') {
            const ord = posOrd.has(id) ? posOrd.get(id) : (Number.isFinite(Number(item.ord)) ? Number(item.ord) : 1e9);
            docs.push({ord, id, novo: {...item.novo, key: item.novo.key || id}});
          }
          if (item.edicao && typeof item.edicao === 'object') edRec[id] = item.edicao;
          if (Object.hasOwn(item, 'capa')) capRec[id] = item.capa;
        });
        docs.sort((a, b) => (a.ord - b.ord) || a.id.localeCompare(b.id));
        if (docs.length > 0 || itSnap.empty) {
          itensBridgeFeita = true;
          fbDocPronto = true;
          const unido = {...d, novos: docs.map(x => x.novo), edicoes: edRec, capas: capRec, itensSeparados: false};
          aplicarRemoto(unido);
          agendarEnvio();
          setStatusFb('Sincronizado · conectado');
          setSyncEstado('ok', 'Sincronizado');
          return;
        }
      } catch {}
    }
    fbDocPronto = true;
    if (!ehEcoProprio) aplicarRemoto(d);
    if (fbPendente) agendarEnvio();
    if (snap.metadata.fromCache && !navigator.onLine) {
      setStatusFb('Offline · usando cache local');
      setSyncEstado('off', 'Offline (cache local)');
    } else {
      setStatusFb('Sincronizado · conectado');
      setSyncEstado('ok', 'Sincronizado');
    }
  }, err => {
    setStatusFb('Erro na sincronização: ' + err.message);
    setSyncEstado('err', 'Erro na sincronização');
  });
}
function desligarSync(){
  fbSessaoId++;
  clearTimeout(fbTimer); fbTimer = null;
  fbPendente = false; fbEmVoo = 0; fbDocPronto = false; conqIndisponivel = false; itensBridgeFeita = false;
  if (fbUnsub) fbUnsub();
  if (fbConqUnsub) fbConqUnsub();
  fbUnsub = null; fbConqUnsub = null; fbDocRef = null; fbConqCol = null;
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
      match /conquistas/{docId} {
        allow read, write: if acessoPermitido() && request.auth.uid == uid;
      }
      match /itens/{docId} {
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
    if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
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
  if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
}

function iniciarFirebase(){
  if (typeof firebase === 'undefined') { setSyncEstado('off', 'Offline (apenas local)'); return setStatusFb('Não foi possível carregar o Firebase. Verifique a conexão e abra pelo endereço publicado.'); }
  if (modoRestrito) atualizarAuthGate('verificando');
  if (!firebase.apps.length) firebase.initializeApp(fbCfg);
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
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
  document.getElementById('abrirSaude').addEventListener('click', () => {
    fecharDialogo(document.getElementById('config'));
    st.cat = 'saude'; st.grp = 'todos';
    render();
  });
  document.getElementById('abrirConcluidas').addEventListener('click', () => {
    fecharDialogo(document.getElementById('config'));
    st.cat = 'concluidas'; st.grp = 'todos';
    render();
  });
  const abConq = document.getElementById('abrirConquistas');
  if (abConq) abConq.addEventListener('click', () => {
    if (typeof conquistasAtivo === 'function' && !conquistasAtivo()) return;
    fecharDialogo(document.getElementById('config'));
    salvarVista();
    aplicarVistaCat('conquistas');
    render();
  });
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
  window.addEventListener('offline', () => { if (fbUser) setSyncEstado('off', 'Sem internet (local)'); });
  window.addEventListener('online', () => { if (fbUser && fbDocRef) setSyncEstado('ok', 'Sincronizado'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && fbPendente && fbDocRef) enviarAgora(); });
  iniciarFirebase();
}

