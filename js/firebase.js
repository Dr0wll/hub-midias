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
let msgAlertTimer = null;
function atualizarTituloAba(){
  const socPend = (socialAtivo() && typeof socialState !== 'undefined' && fbUser)
    ? (socialState.pedidosRecebidos.length + totalChatsNaoLidos())
    : 0;
  document.title = socPend > 0 ? `(${socPend > 9 ? '9+' : socPend}) ${tituloHubAtual()}` : tituloHubAtual();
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
  if (key.startsWith('chat:')) {
    if (!socialAtivo()) return;
    const uid = key.slice(5);
    if (!fbUser) return toast('Entre com Google para abrir o chat.');
    abrirChatInline(uid);
    return;
  }
  if (key === 'social:pedidos') {
    if (!socialAtivo()) return;
    socialState.aba = 'amigos';
    salvarVista();
    aplicarVistaCat('social');
    render();
    return;
  }
  if (!ITEMS.some(i => i.key === key)) return toast('Esse item não existe mais.');
  abrir(key);
}
function fecharMsgAlert(){
  clearTimeout(msgAlertTimer);
  const el = document.getElementById('msgAlert');
  if (!el) return;
  el.classList.remove('on');
  setTimeout(() => { if (!el.classList.contains('on')) el.hidden = true; }, 240);
}
function mostrarAlertaMensagem({nome = 'Nova mensagem', foto = '', texto = '', key = '', btnTexto = 'Responder'} = {}){
  if (!socialAtivo()) return;
  const el = document.getElementById('msgAlert');
  if (el) {
    el.innerHTML = `${avatarHTML(nome, foto, 'sm')}<div class="msg-alert-info"><b>${esc(nome)}</b><small>${esc(texto)}</small></div><div class="msg-alert-acts">${key ? `<button class="btn" type="button" data-ma-abrir="${esc(key)}">${esc(btnTexto)}</button>` : ''}<button class="msg-alert-close" type="button" data-ma-fechar aria-label="Fechar">✕</button></div>`;
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(msgAlertTimer);
    msgAlertTimer = setTimeout(fecharMsgAlert, 5500);
  }
  if (navigator.vibrate) try { navigator.vibrate([35, 30, 35]); } catch(e){}
  if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const nat = new Notification(nome, {body: texto, tag: key || 'hub-social'});
      nat.onclick = () => {
        try { window.focus(); } catch(e){}
        if (key) abrirAcaoNotif(key);
        nat.close();
      };
    } catch(e){}
  }
}
function renderNotifs(){
  const ul = document.getElementById('notif-lista');
  ul.innerHTML = notifs.length ? notifs.map(n => `<li class="notif${n.lida ? '' : ' nova'}">
      <button type="button" class="notif-corpo" data-notif-id="${esc(n.id)}" data-abrir="${esc(n.key || '')}"${n.key ? '' : ' disabled'}>
        <span>${esc(n.texto)}</span>
        <small>${new Date(n.t).toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'})}</small>
      </button></li>`).join('') : '<li class="vazio">Nenhuma notificação ainda.</li>';
}
function atualizarBotaoPush(){
  const btn = document.getElementById('notif-push-btn');
  if (!btn) return;
  const pode = typeof Notification !== 'undefined' && Notification.permission === 'default';
  btn.hidden = !pode;
}
function solicitarPermissaoNotif(){
  if (typeof Notification === 'undefined') return toast('Seu navegador não suporta alertas no aparelho.');
  Notification.requestPermission().then(res => {
    atualizarBotaoPush();
    if (st.cat === 'social') renderSocial();
    if (res === 'granted') toast('Alertas no aparelho ativados!');
    else if (res === 'denied') toast('Permissão bloqueada nas configurações do navegador.');
  }).catch(() => {});
}
function iniciarNotif(){
  const dlg = document.getElementById('notif');
  document.getElementById('sino').addEventListener('click', () => { atualizarBotaoPush(); renderNotifs(); dlg.showModal(); });
  dlg.querySelector('[data-fechar-notif]').addEventListener('click', () => fecharDialogo(dlg));
  document.getElementById('notif-push-btn')?.addEventListener('click', solicitarPermissaoNotif);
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
  document.getElementById('msgAlert')?.addEventListener('click', e => {
    if (e.target.closest('[data-ma-fechar]')) { fecharMsgAlert(); return; }
    const ab = e.target.closest('[data-ma-abrir]');
    if (ab) {
      const k = ab.dataset.maAbrir;
      fecharMsgAlert();
      abrirAcaoNotif(k);
    }
  });
  atualizarSino();
  atualizarBotaoPush();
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
    removidos: (o.removidos && typeof o.removidos === 'object' && !Array.isArray(o.removidos)) ? o.removidos : {},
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
{ // poda: versões anteriores carimbaram todos os campos de todos os itens
  const entradas = Object.entries(syncCarimbos).filter(([c]) => !c.startsWith('novos|') || c.endsWith('__excluido'));
  entradas.sort((a, b) => b[1] - a[1]);
  syncCarimbos = Object.fromEntries(entradas.slice(0, 3000));
}
let syncConflitos = lerJSON(CONFLITOS_KEY, []);
let relogioOffset = Number(lerJSON(RELOGIO_KEY, 0)) || 0;
if (Math.abs(relogioOffset) > MAX_RELOGIO_OFFSET) {
  relogioOffset = 0;
  try { localStorage.setItem(RELOGIO_KEY, '0'); } catch {}
}
const agoraSync = () => Date.now() + relogioOffset;
function dadosLocaisSync(){
  return JSON.parse(JSON.stringify({edicoes, novos, capas, colecoes, perfil, fontes: configFontes}));
}
function gravarSyncLocal(){
  try {
    localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(syncBase));
    localStorage.setItem(SYNC_BASE_CFG_KEY, JSON.stringify(syncBaseConqCfg));
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(syncCarimbos));
    localStorage.setItem(CONFLITOS_KEY, JSON.stringify(syncConflitos.slice(-50)));
  } catch {}
}
function registrarCarimbosLocais(){
  if (typeof syncCarimbar !== 'function') return;
  syncCarimbos = syncCarimbar(syncBase || {}, dadosLocaisSync(), agoraSync(), syncCarimbos);
  gravarSyncLocal();
}
function syncImportacaoConcluida(){
  syncBase = null;
  syncBaseConqCfg = null;
  syncCarimbos = typeof syncCarimbar === 'function' ? syncCarimbar({}, dadosLocaisSync(), agoraSync(), {}) : {};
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
let fbConqCol = null, fbConqUnsub = null, conqSeparadas = false, conqMigracaoTentada = false, fbConqPronto = false, fbDocPronto = false;
try { conqSeparadas = localStorage.getItem('hub-conq-separadas-v1') === '1'; } catch {}
function marcarConqSeparadas(v){
  conqSeparadas = !!v;
  try { localStorage.setItem('hub-conq-separadas-v1', v ? '1' : '0'); } catch {}
}
/* Um documento por jogo em usuarios/{uid}/conquistas/{jogo}: nenhum jogo
   disputa espaço com outro, e o documento principal fica leve pra sempre.
   Só grava os jogos que mudaram desde o último envio. */
async function enviarConquistasSeparadas(colRef = fbConqCol){
  if (!colRef) return false;
  if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
  const enviadas = lerJSON('hub-conq-enviadas-v1', {});
  const atuais = sanitizarConquistasParaSync(conquistasSync);
  const ops = [];
  const hashCurto = texto => {
    let h = 5381;
    for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
    return h.toString(36) + ':' + texto.length;
  };
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  Object.entries(atuais).forEach(([id, entBruta]) => {
    if (removidos[id]) return;
    const ent = JSON.parse(JSON.stringify(entBruta)); // tira undefined, que o Firestore recusa
    const hash = hashCurto(JSON.stringify(ent));
    if (enviadas[id] !== hash) ops.push({tipo: 'set', id, ent, hash});
  });
  Object.keys(enviadas).forEach(id => { if (removidos[id]) ops.push({tipo: 'del', id}); });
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
  ops.forEach(op => {
    if (falhas.some(f => f.startsWith(op.id + ':'))) return;
    if (op.tipo === 'set') novoRegistro[op.id] = op.hash; else delete novoRegistro[op.id];
  });
  try { localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(novoRegistro)); } catch {}
  return true;
}
let fbAplicandoRemoto = false, fbPendente = false, fbEmVoo = 0, fbSeq = 0;
let fbUidAtual = null, fbEnvioAtivo = false, fbReenviarApos = false;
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
  const uidEnvio = fbUidAtual;
  const docRefEnvio = fbDocRef;
  const conqColEnvio = fbConqCol;
  const meuSeq = ++fbSeq;
  fbEmVoo++;
  setSyncEstado('syncing', 'Sincronizando…');
  try {
    registrarCarimbosLocais();
    const cfgSemSegredo = {...conquistasCfg};
    delete cfgSemSegredo.psnKey;
    const cfgEnviado = JSON.parse(JSON.stringify(cfgSemSegredo));
    const limiteCarimbo = agoraSync() - 90 * 24 * 3600 * 1000;
    const carimbosEnvio = Object.fromEntries(Object.entries(syncCarimbos).filter(([, ts]) => ts >= limiteCarimbo));
    const dados = JSON.parse(JSON.stringify({escalaNotas: 10, esquema: 2, edicoes, novos, capas, fontes: configFontes, perfil, colecoes, conquistas: conqSeparadas ? {} : sanitizarConquistasParaSync(conquistasSync), conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo, syncMeta: {carimbos: carimbosEnvio}, rev: {cli: fbClientId, seq: meuSeq}}));
    const enviados = dadosLocaisSync();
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
      if (uidEnvio !== fbUidAtual || docRefEnvio !== fbDocRef) return null;
      return assinatura === enviarAgora._ultimaAssinatura ? null : docRefEnvio.set(dados);
    })
      .then(() => {
        if (uidEnvio !== fbUidAtual || docRefEnvio !== fbDocRef) { finalizarEnvio(); return; }
        enviarAgora._ultimaAssinatura = assinatura;
        syncUltimoErro = syncUltimoErro.startsWith('Conquistas não enviadas') ? syncUltimoErro : '';
        syncBase = enviados;
        syncBaseConqCfg = cfgEnviado;
        gravarSyncLocal();
        if (finalizarEnvio()) return;
        if (fbPendente || fbEmVoo > 0) return;
        const hora = new Date().toLocaleTimeString('pt-BR', {timeStyle:'short'});
        setStatusFb('Sincronizado às ' + hora);
        setSyncEstado('ok', 'Sincronizado às ' + hora);
        agendarPublicacaoSocial();
      })
      .catch(err => {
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
  let remoto = {
    edicoes: d.edicoes || {},
    novos: (d.novos || []).map(n => ({...n, key: n.key || (n.c + '|' + n.t)})),
    capas: d.capas || {},
    colecoes: Array.isArray(d.colecoes) ? d.colecoes : [],
    perfil: d.perfil ? {...d.perfil} : {},
    fontes: d.fontes ? {...configFontes, ...d.fontes} : {...configFontes}
  };
  if (d.escalaNotas !== 10) migrarNotasObjeto(remoto.edicoes, remoto.novos);
  if (typeof migrarIdsDados === 'function') remoto = {...remoto, ...migrarIdsDados(remoto).dados, fontes: remoto.fontes};
  const local = dadosLocaisSync();
  const base = syncBase || null;
  const mescla = typeof syncMesclar === 'function'
    ? syncMesclar(base, local, remoto, syncCarimbos, d.syncMeta?.carimbos || {})
    : {dados: remoto, conflitos: [], carimbos: {}};
  const dados = mescla.dados;
  if (mescla.conflitos.length) {
    syncConflitos = [...syncConflitos, ...mescla.conflitos].slice(-50);
    toast(mescla.conflitos.length === 1
      ? 'Um conflito de sincronização foi resolvido pela edição mais recente. Detalhes no Diagnóstico.'
      : `${mescla.conflitos.length} conflitos de sincronização resolvidos pela edição mais recente. Detalhes no Diagnóstico.`);
  }
  let cfgDifere = false;
  fbAplicandoRemoto = true;
  try {
    edicoes = dados.edicoes;
    novos = dados.novos;
    capas = dados.capas;
    colecoes = dados.colecoes;
    perfil = dados.perfil;
    configFontes = {...configFontes, ...dados.fontes};
    normalizarFontes();
    gravarJSON(EDICOES_KEY, edicoes);
    gravarJSON(NOVOS_KEY, novos);
    gravarJSON(CAPAS_KEY, capas);
    gravarJSON(COLECOES_KEY, colecoes);
    gravarJSON(PERFIL_KEY, perfil);
    gravarFontes();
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
      const psnKeyLocal = conquistasCfg.psnKey || (() => { try { return (localStorage.getItem('hub-psn-key-v1') || '').trim(); } catch { return ''; } })();
      const remCfg = normalizarConqCfg(d.conquistasCfg);
      const mescladoCfg = typeof mesclarConqCfg === 'function'
        ? mesclarConqCfg(syncBaseConqCfg, conquistasCfg, remCfg)
        : remCfg;
      conquistasCfg = normalizarConqCfg(mescladoCfg);
      if (psnKeyLocal) conquistasCfg.psnKey = psnKeyLocal;
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
      const remSem = {...remCfg}; delete remSem.psnKey;
      const atuSem = {...conquistasCfg}; delete atuSem.psnKey;
      syncBaseConqCfg = remSem;
      cfgDifere = typeof syncIgual === 'function'
        ? !syncIgual(atuSem, remSem)
        : JSON.stringify(atuSem) !== JSON.stringify(remSem);
    }
  } finally { fbAplicandoRemoto = false; }
  syncBase = remoto;
  syncCarimbos = mescla.carimbos;
  gravarSyncLocal();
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
  agendarPublicacaoSocial();
  // Se a mescla guardou algo deste aparelho que a nuvem ainda não tem, envia.
  const achatadoLocal = typeof syncAchatar === 'function' ? syncAchatar(dadosLocaisSync()) : null;
  const achatadoRemoto = typeof syncAchatar === 'function' ? syncAchatar(remoto) : null;
  const difere = !achatadoLocal || achatadoLocal.size !== achatadoRemoto.size ||
    [...achatadoLocal].some(([c, v]) => !syncIgual(v, achatadoRemoto.has(c) ? achatadoRemoto.get(c) : undefined));
  if (difere || cfgDifere) agendarEnvio();
}
function tentarMigrarConquistasSeparadas(){
  if (!fbDocRef || !fbDocPronto || conqSeparadas || conqMigracaoTentada) return;
  conqMigracaoTentada = true;
  const tinhaConq = Object.keys(conquistasSync || {}).length > 0;
  enviarConquistasSeparadas()
    .then(() => {
      fbConqPronto = true;
      marcarConqSeparadas(true);
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      agendarEnvio();
      if (tinhaConq) toast('Conquistas movidas para documentos próprios: o documento principal ficou leve.');
    })
    .catch(() => {
      setStatusFb('Para separar as conquistas e nunca encher o documento, atualize as regras do Firestore (Configurações > Sincronização e acesso > Copiar regras).');
    });
}
function ligarSync(uid){
  desligarSync();
  let uidSalvo = '';
  try { uidSalvo = localStorage.getItem(SYNC_UID_KEY) || ''; } catch {}
  if (uidSalvo && uidSalvo !== uid) {
    syncBase = null;
    syncBaseConqCfg = null;
    syncCarimbos = {};
    syncConflitos = [];
    gravarSyncLocal();
    marcarConqSeparadas(false);
    try { localStorage.removeItem('hub-conq-enviadas-v1'); } catch {}
  }
  try { localStorage.setItem(SYNC_UID_KEY, uid); } catch {}
  fbUidAtual = uid;
  fbDocRef = fbDb.collection('usuarios').doc(uid);
  fbConqCol = fbDocRef.collection('conquistas');
  let fbConqPrimeiroSnap = true;
  fbConqUnsub = fbConqCol.onSnapshot(snap => {
    fbConqPronto = true;
    if (snap.metadata.hasPendingWrites) return;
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
    if (mudou) {
      marcarConqSeparadas(true);
      try { localStorage.setItem(CONQUISTAS_KEY, JSON.stringify(conquistasSync)); } catch {}
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      render();
      if (typeof modalKey !== 'undefined' && modalKey && typeof modalAberto === 'function' && modalAberto() && typeof preencherSheet === 'function') preencherSheet(modalKey);
      if (document.getElementById('conqDlg')?.open && typeof renderConquistasDlg === 'function') renderConquistasDlg();
    } else if (typeof reconstruirConquistasSync === 'function') {
      reconstruirConquistasSync(false);
    }
    // Reparo da nuvem: se o que ficou aqui (mescla + camada local da Steam)
    // é melhor/diferente do documento que está na nuvem — ex.: outro
    // aparelho gravou a lista zerada ou apagou sem estar em removidos —
    // reenvia a versão boa.
    const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
    const idsNaNuvem = new Set(snap.docs.map(doc => decodeURIComponent(doc.id)));
    const faltandoNaNuvem = fbConqPrimeiroSnap
      ? Object.keys(conquistasSync || {}).filter(id => !removidos[id] && !idsNaNuvem.has(id))
      : [];
    fbConqPrimeiroSnap = false;
    const reparar = [...new Set([
      ...Object.keys(recebidas).filter(id =>
        !removidos[id] &&
        (typeof nuvemPrecisaReparoConquista === 'function'
          ? nuvemPrecisaReparoConquista(conquistasSync[id], recebidas[id])
          : JSON.stringify(conquistasSync[id]) !== JSON.stringify(recebidas[id]))),
      ...faltandoNaNuvem,
      ...removidosIndevidos
    ])];
    if (reparar.length) {
      try {
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        reparar.forEach(id => { delete enviadas[id]; });
        localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
      agendarEnvio();
    }
  }, () => { /* sem permissão ainda: segue no modo antigo até atualizar as regras */ });
  fbUnsub = fbDocRef.onSnapshot(snap => {
    if (!snap.exists) {
      if (!snap.metadata.fromCache) {
        fbDocPronto = true;
        tentarMigrarConquistasSeparadas();
        enviarAgora();
      } else {
        setSyncEstado(navigator.onLine ? 'ok' : 'off', navigator.onLine ? 'Sincronizado' : 'Offline (cache local)');
      }
      return;
    }
    fbDocPronto = true;
    const d = snap.data();
    const ehEcoProprio = !!(d && d.rev && d.rev.cli === fbClientId);
    if (ehEcoProprio) {
      if (!snap.metadata.hasPendingWrites) setSyncEstado('ok', 'Sincronizado');
      tentarMigrarConquistasSeparadas();
      if (fbPendente && !fbTimer) agendarEnvio();
      return;
    }
    aplicarRemoto(d);
    tentarMigrarConquistasSeparadas();
    if (fbPendente && !fbTimer) agendarEnvio();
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
  clearTimeout(fbTimer); fbTimer = null;
  fbPendente = false; fbEmVoo = 0; fbConqPronto = false; fbDocPronto = false;
  fbUidAtual = null; fbEnvioAtivo = false; fbReenviarApos = false;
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
    match /perfis/{uid} {
      allow read: if acessoPermitido();
      allow write: if acessoPermitido() && request.auth.uid == uid;
    }
    match /pedidos/{id} {
      allow get: if acessoPermitido()
        && (resource == null || resource.data.de == request.auth.uid || resource.data.para == request.auth.uid);
      allow list: if acessoPermitido()
        && (resource.data.de == request.auth.uid || resource.data.para == request.auth.uid);
      allow create: if acessoPermitido()
        && request.resource.data.de == request.auth.uid
        && request.resource.data.para is string
        && request.resource.data.para != request.auth.uid
        && request.resource.data.status == 'pendente';
      allow update: if acessoPermitido()
        && resource.data.para == request.auth.uid
        && request.resource.data.de == resource.data.de
        && request.resource.data.para == resource.data.para
        && request.resource.data.status == 'aceito';
      allow delete: if acessoPermitido()
        && (resource.data.de == request.auth.uid || resource.data.para == request.auth.uid);
    }
    match /chats/{chatId} {
      allow get: if acessoPermitido()
        && chatId.split('_').size() == 2
        && request.auth.uid in chatId.split('_');
      allow list: if acessoPermitido()
        && request.auth.uid in resource.data.participantes;
      allow create, update: if acessoPermitido()
        && chatId.split('_').size() == 2
        && request.auth.uid in chatId.split('_')
        && request.resource.data.participantes is list
        && request.resource.data.participantes.size() == 2
        && request.auth.uid in request.resource.data.participantes;
      match /mensagens/{msgId} {
        allow read: if acessoPermitido()
          && chatId.split('_').size() == 2
          && request.auth.uid in chatId.split('_');
        allow create: if acessoPermitido()
          && chatId.split('_').size() == 2
          && request.auth.uid in chatId.split('_')
          && request.resource.data.de == request.auth.uid;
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
    desligarSocial();
    acessoCfg = null;
    setSyncEstado('off', 'Não conectado (local)');
    setStatusFb('Não conectado. O site continua funcionando só neste aparelho.');
    if (st.cat === 'social') renderSocial();
    atualizarAuthGate(modoRestrito ? 'login' : 'livre');
    renderAcessoUI();
    atualizarBotaoSocial();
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
        desligarSocial();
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
      desligarSocial();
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
  if (!perfil.nome && user.displayName) { perfil.nome = user.displayName; gravarJSON(PERFIL_KEY, perfil); }
  if (!perfil.foto && user.photoURL) { perfil.foto = user.photoURL; gravarJSON(PERFIL_KEY, perfil); }
  setSyncEstado('syncing', 'Sincronizando…');
  setStatusFb('Conectado como ' + (user.email || 'conta Google') + '. Sincronizando…');
  ligarSync(user.uid);
  ligarSocial(user.uid);
  renderAcessoUI();
  atualizarBotaoSocial();
}

function iniciarFirebase(){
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
  window.addEventListener('offline', () => { if (fbUser) setSyncEstado('off', 'Sem internet (local)'); });
  window.addEventListener('online', () => { if (fbUser && fbDocRef) setSyncEstado('ok', 'Sincronizado'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && fbPendente && fbDocRef) enviarAgora(); });
  iniciarFirebase();
}

