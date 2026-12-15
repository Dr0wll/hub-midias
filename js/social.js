/* ---------- social ---------- */
const SOCIAL_REGRA_FIRESTORE = typeof gerarRegrasFirestoreAcesso === 'function'
  ? gerarRegrasFirestoreAcesso()
  : '';

const socialState = {
  aba: 'perfil',
  filtro: 'todos',
  erroRegra: false,
  chatErroRegra: false,
  amigosUids: [],
  pedidosRecebidos: [],
  pedidosEnviados: [],
  perfis: new Map(),
  rawPara: new Map(),
  rawDe: new Map(),
  chats: new Map(),
  chatsInit: false,
  chatsUltNotif: new Map(),
  pedidosInit: false,
  pedidosVistos: new Set(),
  unsubChatsList: null,
  unsubChatMsgs: null,
  chatMsgs: [],
  chatAmigoUid: null,
  chatAtivoUid: null,
  chatMobileAberto: false,
  chatReply: null,
  chatInput: '',
  amigoAba: 'perfil',
  recPickAberto: false,
  recPickModo: 'midia',
  recPickQ: '',
  recPickKey: null,
  recPickColId: null,
  recMidiaKey: null,
  pfBannerBoxAberto: false,
  top5Cat: 'todos',
  amigoTop5Cat: 'todos',
  pfTop5Cat: 'todos',
  pfTop5Edit: {todos: [], jogo: [], audiovisual: [], livro: []},
  pfBannerQ: '',
  pfTop5Q: '',
  analiseKey: null,
  revFeed: [],
  revFiltro: 'todos',
  revAutor: 'todos',
  revNovoAberto: false,
  revNovoQ: '',
  amigoTop5: [],
  amigoAlta: [],
  amigoAnals: [],
  unsubsPedidos: [],
  unsubsPerfis: new Map(),
  pubTimer: null,
  msgAdd: '',
  msgAddErr: false,
  addAberto: false,
  addInput: '',
  amigoAberto: null,
  amigoItens: [],
  confirmarRemocao: null
};

const CHAT_REACOES = ['👍', '❤️', '🔥', '😂'];
const TOP5_CATS = [['todos','Geral'],['jogo','Jogos'],['audiovisual','Audiovisual'],['livro','Leitura']];
const revLikeId = (autorUid, key) => `${autorUid || ''}|${key || ''}`;
function top5PillsHTML(attr, ativo){
  return `<div class="soc-top5-pills" role="group" aria-label="Filtrar Top 5">${TOP5_CATS.map(([k, l]) =>
    `<button class="soc-top5-pill" type="button" ${attr}="${k}" aria-pressed="${ativo === k}">${l}</button>`
  ).join('')}</div>`;
}

const chatIdDe = (a, b) => [String(a || ''), String(b || '')].sort().join('_');
function chatTemNaoLida(uid){
  if (!fbUser || !uid) return false;
  const c = socialState.chats.get(chatIdDe(fbUser.uid, uid));
  if (!c || !c.ultimoEm || c.ultimoDe === fbUser.uid) return false;
  const visto = (c.lidoPor && c.lidoPor[fbUser.uid]) || 0;
  return c.ultimoEm > visto;
}
function totalChatsNaoLidos(){
  return socialState.amigosUids.filter(uid => chatTemNaoLida(uid)).length;
}
function atualizarBotaoSocial(){
  const btn = document.getElementById('socialBtn');
  const avEl = document.getElementById('socialBtnAv');
  const badge = document.getElementById('socialN');
  if (!btn || !avEl) return;
  const ativo = socialAtivo();
  btn.hidden = !ativo;
  if (!ativo) {
    btn.setAttribute('aria-pressed', 'false');
    if (badge) badge.hidden = true;
    atualizarTituloAba();
    return;
  }
  btn.setAttribute('aria-pressed', String(st.cat === 'social'));
  if (fbUser) {
    const nome = nomeSocialAtual();
    const url = (perfil.foto || fbUser.photoURL || '').trim();
    const ini = esc((String(nome || '?').trim().charAt(0) || '?').toUpperCase());
    const temUrl = url && /^https?:\/\//i.test(url);
    avEl.innerHTML = (temUrl ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" onerror="this.nextElementSibling.hidden=false;this.remove()">` : '')
      + `<span aria-hidden="true"${temUrl ? ' hidden' : ''}>${ini}</span>`;
    btn.title = `${nome} · Social e amigos`;
  } else {
    avEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>`;
    btn.title = 'Social e amigos';
  }
  if (badge) {
    const pend = socialState.pedidosRecebidos.length + totalChatsNaoLidos();
    badge.textContent = pend > 9 ? '9+' : String(pend);
    badge.hidden = !fbUser || pend <= 0;
  }
  atualizarTituloAba();
}

function normalizarHandle(s){
  return String(s || '').trim().replace(/^@+/, '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]/g, '').slice(0, 24);
}
function garantirCodigoPerfil(uid){
  if (perfil.codigo && /^[A-Z0-9]{6}$/.test(perfil.codigo)) return perfil.codigo;
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let h1 = 2166136261, h2 = 0x9e3779b9;
  const src = String(uid || 'hub');
  for (let i = 0; i < src.length; i++) {
    h1 ^= src.charCodeAt(i);
    h1 = Math.imul(h1, 16777619) >>> 0;
    h2 = (Math.imul(h2 ^ src.charCodeAt(i), 2246822519) + i) >>> 0;
  }
  let cod = '';
  for (let i = 0; i < 6; i++) {
    const v = (i % 2 === 0 ? h1 : h2) >>> (i * 4);
    cod += alfabeto[v % alfabeto.length];
  }
  perfil.codigo = cod;
  try { localStorage.setItem(PERFIL_KEY, JSON.stringify(perfil)); } catch(e){}
  return cod;
}
function nomeSocialAtual(){
  return (perfil.nome || fbUser?.displayName || 'Usuário').trim();
}
function avatarHTML(nome, foto, cls = ''){
  const ini = esc((String(nome || '?').trim().charAt(0) || '?').toUpperCase());
  const url = foto && /^https?:\/\//i.test(foto) ? foto : '';
  return `<span class="soc-av${cls ? ' ' + cls : ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.nextElementSibling.hidden=false;this.remove()">` : ''}<span aria-hidden="true"${url ? ' hidden' : ''}>${ini}</span></span>`;
}
function lerTop5Local(cat = 'todos'){
  const src = cat === 'todos'
    ? ((perfil.top5PorCat && Array.isArray(perfil.top5PorCat.todos)) ? perfil.top5PorCat.todos : perfil.top5)
    : (perfil.top5PorCat && Array.isArray(perfil.top5PorCat[cat]) ? perfil.top5PorCat[cat] : []);
  const lista = Array.isArray(src) ? src : [];
  return lista
    .filter(k => {
      const it = ITEMS.find(x => x.key === k);
      return it && (cat === 'todos' || it.c === cat);
    })
    .slice(0, 5);
}
function montarTop5Publico(cat = 'todos'){
  return lerTop5Local(cat).map(k => ITEMS.find(x => x.key === k)).filter(Boolean).map(i => ({
    key: i.key, t: i.t, c: i.c, tipo: tipoOf(i), s: atual(i), n: i.n ?? null, capa: capaDe(i) || ''
  }));
}
function montarTop5PorCatPublico(){
  const out = {};
  TOP5_CATS.forEach(([k]) => { out[k] = montarTop5Publico(k); });
  return out;
}
function lerTop5Amigo(p, cat = 'todos'){
  if (!p || p.visivel === false) return [];
  const porCat = p.top5PorCat && typeof p.top5PorCat === 'object' ? p.top5PorCat : null;
  if (porCat && Array.isArray(porCat[cat])) return porCat[cat].slice(0, 5);
  const geral = Array.isArray(p.top5) ? p.top5 : [];
  return cat === 'todos' ? geral.slice(0, 5) : geral.filter(it => it && it.c === cat).slice(0, 5);
}
function montarAnalisesPublicas(){
  const mapa = (perfil.analises && typeof perfil.analises === 'object') ? perfil.analises : {};
  return Object.entries(mapa)
    .filter(([, v]) => v && v.texto)
    .map(([k, v]) => {
      const it = ITEMS.find(x => x.key === k);
      return {
        key: k,
        t: it ? it.t : (v.t || 'Mídia'),
        c: it ? it.c : (v.c || 'jogo'),
        tipo: it ? tipoOf(it) : (v.tipo || null),
        n: it ? (it.n ?? null) : (v.n ?? null),
        capa: (it ? capaDe(it) : v.capa) || '',
        texto: String(v.texto || '').slice(0, 600),
        spoiler: !!v.spoiler,
        atualizadoEm: v.atualizadoEm || 0
      };
    })
    .sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0))
    .slice(0, 25);
}
function montarPayloadPerfilPublico(uid){
  const nome = nomeSocialAtual();
  const handle = normalizarHandle(perfil.handle || '');
  const codigo = garantirCodigoPerfil(uid);
  const visivel = perfil.socialVisivel !== false;
  const emAndamento = visivel ? ITEMS.filter(i => grupo(i) === 'andamento').slice(0, 12).map(i => ({
    key: i.key, t: i.t, c: i.c, s: atual(i), tipo: tipoOf(i), capa: capaDe(i) || ''
  })) : [];
  const recentes = visivel ? ITEMS.filter(i => grupo(i) === 'concluido')
    .sort((a, b) => String(b.k || '').localeCompare(String(a.k || '')) || (b.adicionadoEm || 0) - (a.adicionadoEm || 0))
    .slice(0, 8)
    .map(i => ({
      key: i.key, t: i.t, c: i.c, s: atual(i), tipo: tipoOf(i), n: i.n ?? null, k: i.k || null, capa: capaDe(i) || ''
    })) : [];
  const est = estatisticas();
  const media = est.notaN ? (est.notaSoma / est.notaN).toFixed(1).replace('.', ',') : '—';
  return {
    uid,
    nome,
    foto: (perfil.foto || fbUser?.photoURL || '').trim(),
    banner: /^https?:\/\//i.test(String(perfil.banner || '').trim()) ? String(perfil.banner).trim() : '',
    handle,
    codigo,
    bio: String(perfil.bio || '').trim().slice(0, 160),
    visivel,
    top5: visivel ? montarTop5Publico('todos') : [],
    top5PorCat: visivel ? montarTop5PorCatPublico() : {},
    analises: visivel ? montarAnalisesPublicas() : [],
    revLikes: Array.isArray(perfil.revLikes) ? perfil.revLikes.slice(0, 200) : [],
    catalogoResumo: visivel ? ITEMS.slice(0, 600).map(i => ({t: i.t, c: i.c, s: atual(i), n: i.n ?? null})) : [],
    destaques: visivel ? ITEMS.filter(i => i.n != null && i.n >= 9)
      .sort((a, b) => (b.n - a.n) || String(b.k || '').localeCompare(String(a.k || '')))
      .slice(0, 24)
      .map(i => ({t: i.t, c: i.c, tipo: tipoOf(i), s: atual(i), n: i.n, capa: capaDe(i) || ''})) : [],
    emAndamento,
    recentes,
    stats: {total: est.total, concl: est.concl, and: est.and, media},
    atualizadoEm: Date.now()
  };
}
function publicarPerfilSocial(){
  if (!fbDb || !fbUser) return Promise.resolve();
  const payload = montarPayloadPerfilPublico(fbUser.uid);
  return fbDb.collection('perfis').doc(fbUser.uid).set(payload, {merge: true})
    .then(() => {
      if (socialState.erroRegra) {
        socialState.erroRegra = false;
        if (st.cat === 'social') renderSocial();
      }
    })
    .catch(err => {
      if (err && /permission/i.test(String(err.code || err.message))) {
        socialState.erroRegra = true;
        if (st.cat === 'social') renderSocial();
      }
    });
}
function agendarPublicacaoSocial(){
  if (!fbDb || !fbUser) return;
  clearTimeout(socialState.pubTimer);
  socialState.pubTimer = setTimeout(publicarPerfilSocial, 1200);
}
function sincronizarListenersPerfis(){
  if (!fbDb || !fbUser) return;
  const necessarios = new Set(socialState.amigosUids);
  socialState.pedidosRecebidos.forEach(p => { if (p.de) necessarios.add(p.de); });
  socialState.pedidosEnviados.forEach(p => { if (p.para) necessarios.add(p.para); });
  for (const [uid, unsub] of socialState.unsubsPerfis.entries()) {
    if (!necessarios.has(uid)) {
      unsub();
      socialState.unsubsPerfis.delete(uid);
      socialState.perfis.delete(uid);
    }
  }
  necessarios.forEach(uid => {
    if (socialState.unsubsPerfis.has(uid)) return;
    const u = fbDb.collection('perfis').doc(uid).onSnapshot(snap => {
      if (snap.exists) socialState.perfis.set(uid, {uid, ...snap.data()});
      else socialState.perfis.delete(uid);
      if (st.cat === 'social') renderSocial();
      if (socialState.amigoAberto === uid && document.getElementById('amigoDlg')?.open) abrirAmigoDlg(uid);
    }, () => {});
    socialState.unsubsPerfis.set(uid, u);
  });
}
function recalcularPedidosSociais(){
  const meu = fbUser?.uid;
  if (!meu) return;
  const todos = new Map();
  socialState.rawPara.forEach((v, k) => todos.set(k, v));
  socialState.rawDe.forEach((v, k) => todos.set(k, v));
  const amigos = new Set();
  const rec = [];
  const env = [];
  todos.forEach((d, id) => {
    const item = {id, ...d};
    if (d.status === 'aceito') {
      const outro = d.de === meu ? d.para : d.de;
      if (outro && outro !== meu) amigos.add(outro);
    } else if (d.status === 'pendente') {
      if (d.para === meu) rec.push(item);
      else if (d.de === meu) env.push(item);
    }
  });
  socialState.amigosUids = [...amigos];
  socialState.pedidosRecebidos = rec.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
  socialState.pedidosEnviados = env.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
  sincronizarListenersPerfis();
  renderControles();
  atualizarBotaoSocial();
  if (st.cat === 'social') renderSocial();
}
function chatEstaVisivel(uid){
  if (!uid) return false;
  if (document.getElementById('amigoDlg')?.open && socialState.amigoAberto === uid && socialState.amigoAba === 'chat') return true;
  if (st.cat === 'social' && socialState.aba === 'chats' && socialState.chatAtivoUid === uid) {
    return !window.matchMedia('(max-width:760px)').matches || socialState.chatMobileAberto;
  }
  return false;
}
function amigosOrdenadosChat(){
  return [...socialState.amigosUids].sort((a, b) => {
    const ca = fbUser ? socialState.chats.get(chatIdDe(fbUser.uid, a)) : null;
    const cb = fbUser ? socialState.chats.get(chatIdDe(fbUser.uid, b)) : null;
    const diff = (cb?.ultimoEm || 0) - (ca?.ultimoEm || 0);
    if (diff) return diff;
    const na = socialState.perfis.get(a)?.nome || '';
    const nb = socialState.perfis.get(b)?.nome || '';
    return cmpOrd(na, nb);
  });
}
function abrirChatInline(uid){
  if (!uid) return;
  if (socialState.chatAtivoUid !== uid) socialState.chatReply = null;
  socialState.aba = 'chats';
  socialState.chatAtivoUid = uid;
  socialState.chatMobileAberto = true;
  socialState.recPickAberto = false;
  socialState.recPickColId = null;
  socialState.recPickKey = null;
  if (st.cat !== 'social') {
    salvarVista();
    aplicarVistaCat('social');
    render();
  } else {
    renderSocial();
  }
  requestAnimationFrame(() => {
    document.querySelector('.soc-chats-shell')?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    document.getElementById('soc-in-chat-in')?.focus();
  });
}
function desligarChatAmigo(){
  if (socialState.unsubChatMsgs) { try { socialState.unsubChatMsgs(); } catch(e){} }
  socialState.unsubChatMsgs = null;
  socialState.chatMsgs = [];
  socialState.chatAmigoUid = null;
}
function desligarSocial(){
  clearTimeout(socialState.pubTimer);
  socialState.pubTimer = null;
  socialState.unsubsPedidos.forEach(u => { try { u(); } catch(e){} });
  socialState.unsubsPedidos = [];
  if (socialState.unsubChatsList) { try { socialState.unsubChatsList(); } catch(e){} }
  socialState.unsubChatsList = null;
  desligarChatAmigo();
  socialState.chats.clear();
  socialState.chatsInit = false;
  socialState.chatsUltNotif.clear();
  socialState.pedidosInit = false;
  socialState.pedidosVistos.clear();
  socialState.unsubsPerfis.forEach(u => { try { u(); } catch(e){} });
  socialState.unsubsPerfis.clear();
  socialState.rawPara.clear();
  socialState.rawDe.clear();
  socialState.perfis.clear();
  socialState.amigosUids = [];
  socialState.pedidosRecebidos = [];
  socialState.pedidosEnviados = [];
  socialState.erroRegra = false;
  socialState.chatErroRegra = false;
  renderControles();
  atualizarBotaoSocial();
}
function ligarSocial(uid){
  desligarSocial();
  if (!socialAtivo() || !fbDb || !uid) return;
  garantirCodigoPerfil(uid);
  const onErr = err => {
    if (err && /permission/i.test(String(err.code || err.message))) {
      socialState.erroRegra = true;
      if (st.cat === 'social') renderSocial();
    }
  };
  const u1 = fbDb.collection('pedidos').where('para', '==', uid).onSnapshot(snap => {
    socialState.rawPara.clear();
    const novosRec = [];
    snap.forEach(doc => {
      const d = doc.data();
      socialState.rawPara.set(doc.id, d);
      if (d.status === 'pendente' && !socialState.pedidosVistos.has(doc.id)) {
        socialState.pedidosVistos.add(doc.id);
        if (socialState.pedidosInit) novosRec.push({id: doc.id, ...d});
      }
    });
    socialState.pedidosInit = true;
    socialState.erroRegra = false;
    recalcularPedidosSociais();
    novosRec.forEach(async req => {
      let p = socialState.perfis.get(req.de);
      if (!p) {
        try {
          const ps = await fbDb.collection('perfis').doc(req.de).get();
          if (ps.exists) { p = ps.data(); socialState.perfis.set(req.de, {uid: req.de, ...p}); }
        } catch(e){}
      }
      const nome = p?.nome || 'Alguém';
      notificar(`${nome} enviou um pedido de amizade.`, 'social:pedidos');
      tocarSomNotif();
      mostrarAlertaMensagem({uid: req.de, nome, foto: p?.foto, texto: 'Enviou um pedido de amizade!', key: 'social:pedidos', btnTexto: 'Ver pedido'});
    });
  }, onErr);
  const u2 = fbDb.collection('pedidos').where('de', '==', uid).onSnapshot(snap => {
    socialState.rawDe.clear();
    snap.forEach(doc => socialState.rawDe.set(doc.id, doc.data()));
    socialState.erroRegra = false;
    recalcularPedidosSociais();
  }, onErr);
  const u3 = fbDb.collection('chats').where('participantes', 'array-contains', uid).onSnapshot(snap => {
    socialState.chats.clear();
    const alertas = [];
    let atualizarMsgsAberto = false;
    snap.forEach(doc => {
      const c = doc.data();
      socialState.chats.set(doc.id, c);
      const outro = (Array.isArray(c.participantes) ? c.participantes.find(x => x !== uid) : '') || c.ultimoDe;
      if (outro && chatEstaVisivel(outro)) atualizarMsgsAberto = true;
      const ult = c.ultimoEm || 0;
      const prev = socialState.chatsUltNotif.get(doc.id) || 0;
      if (ult > prev) {
        socialState.chatsUltNotif.set(doc.id, ult);
        if (socialState.chatsInit && c.ultimoDe && c.ultimoDe !== uid) {
          if (!chatEstaVisivel(outro)) alertas.push({uid: outro, texto: c.ultimoTxt || 'Nova mensagem'});
        }
      }
    });
    socialState.chatsInit = true;
    socialState.chatErroRegra = false;
    atualizarBotaoSocial();
    if (atualizarMsgsAberto) renderChatMsgs(true);
    if (st.cat === 'social') {
      if (socialState.aba === 'chats' && document.getElementById('soc-chat-list')) {
        renderChatListaInline();
        atualizarBadgesSubtabs();
      } else {
        renderSocial();
      }
    }
    alertas.forEach(a => {
      const p = socialState.perfis.get(a.uid);
      const nome = p?.nome || 'Amigo';
      notificar(`${nome}: ${a.texto}`, 'chat:' + a.uid);
      tocarSomNotif();
      mostrarAlertaMensagem({uid: a.uid, nome, foto: p?.foto, texto: a.texto, key: 'chat:' + a.uid, btnTexto: 'Responder'});
    });
  }, err => {
    if (err && /permission/i.test(String(err.code || err.message))) {
      socialState.chatErroRegra = true;
      if (st.cat === 'social') {
        if (socialState.aba === 'chats') renderChatMsgs();
        else renderSocial();
      }
      if (document.getElementById('amigoDlg')?.open && socialState.amigoAba === 'chat') renderChatMsgs();
    }
  });
  socialState.unsubsPedidos.push(u1, u2);
  socialState.unsubChatsList = u3;
  publicarPerfilSocial();
}
function marcarChatLido(outroUid){
  if (!fbDb || !fbUser || !outroUid) return;
  const cid = chatIdDe(fbUser.uid, outroUid);
  const c = socialState.chats.get(cid);
  if (!c || !chatTemNaoLida(outroUid)) return;
  const upd = {};
  upd['lidoPor.' + fbUser.uid] = Date.now();
  fbDb.collection('chats').doc(cid).update(upd).catch(() => {});
}
async function enviarMensagemChat(outroUid, {tipo = 'txt', texto = '', midia = null, col = null, replyTo = null} = {}){
  if (!fbDb || !fbUser || !outroUid) return false;
  const txt = String(texto || '').trim().slice(0, 500);
  if (tipo === 'txt' && !txt) return false;
  const agora = Date.now();
  const cid = chatIdDe(fbUser.uid, outroUid);
  let resumo = txt;
  if (tipo === 'rec' && midia) resumo = `★ Recomendou: ${midia.t}${txt ? ' — ' + txt : ''}`;
  else if (tipo === 'col' && col) resumo = `🗂️ Coleção: ${col.nome}${txt ? ' — ' + txt : ''}`;
  const chatRef = fbDb.collection('chats').doc(cid);
  const payloadMsg = {
    de: fbUser.uid,
    tipo,
    texto: txt,
    midia: midia ? {
      t: midia.t,
      c: midia.c,
      tipo: midia.tipo || null,
      s: midia.s || 'Na fila',
      n: midia.n ?? null,
      capa: midia.capa || ''
    } : null,
    col: col ? {
      nome: String(col.nome || 'Coleção').slice(0, 60),
      icone: String(col.icone || '').slice(0, 4),
      grupo: col.grupo || 'misto',
      itens: (Array.isArray(col.itens) ? col.itens : []).slice(0, 20).map(x => ({
        t: x.t,
        c: x.c,
        tipo: x.tipo || null,
        capa: x.capa || ''
      }))
    } : null,
    replyTo: replyTo && replyTo.texto ? {
      id: replyTo.id || '',
      de: replyTo.de || '',
      texto: String(replyTo.texto || '').slice(0, 120)
    } : null,
    criadoEm: agora
  };
  await chatRef.set({
    participantes: [fbUser.uid, outroUid].sort(),
    ultimoTxt: resumo.slice(0, 140),
    ultimoDe: fbUser.uid,
    ultimoEm: agora,
    lidoPor: {[fbUser.uid]: agora}
  }, {merge: true});
  await chatRef.collection('mensagens').add(payloadMsg);
  return true;
}
async function reagirMensagemChat(outroUid, msgId, emoji){
  if (!fbDb || !fbUser || !outroUid || !msgId || !CHAT_REACOES.includes(emoji)) return;
  const cid = chatIdDe(fbUser.uid, outroUid);
  let chatDoc = socialState.chats.get(cid);
  if (!chatDoc) { chatDoc = {}; socialState.chats.set(cid, chatDoc); }
  if (!chatDoc.reacoes || typeof chatDoc.reacoes !== 'object') chatDoc.reacoes = {};
  if (!chatDoc.reacoes[msgId] || typeof chatDoc.reacoes[msgId] !== 'object') chatDoc.reacoes[msgId] = {};
  const atualReac = chatDoc.reacoes[msgId][fbUser.uid] || '';
  const remover = atualReac === emoji;
  if (remover) delete chatDoc.reacoes[msgId][fbUser.uid];
  else chatDoc.reacoes[msgId][fbUser.uid] = emoji;
  renderChatMsgs(true);
  try {
    const upd = {};
    upd['reacoes.' + msgId + '.' + fbUser.uid] = remover ? firebase.firestore.FieldValue.delete() : emoji;
    await fbDb.collection('chats').doc(cid).update(upd);
  } catch (err) { toast('Não foi possível salvar a reação.'); }
}
function ligarChatAmigo(outroUid){
  if (socialState.chatAmigoUid === outroUid && socialState.unsubChatMsgs) {
    if (chatEstaVisivel(outroUid)) marcarChatLido(outroUid);
    return;
  }
  desligarChatAmigo();
  if (!fbDb || !fbUser || !outroUid) return;
  socialState.chatAmigoUid = outroUid;
  const cid = chatIdDe(fbUser.uid, outroUid);
  socialState.unsubChatMsgs = fbDb.collection('chats').doc(cid).collection('mensagens')
    .orderBy('criadoEm', 'desc').limit(60).onSnapshot(snap => {
      const lista = [];
      snap.forEach(doc => lista.push({id: doc.id, ...doc.data()}));
      socialState.chatMsgs = lista.reverse();
      socialState.chatErroRegra = false;
      if (chatEstaVisivel(outroUid)) {
        marcarChatLido(outroUid);
        renderChatMsgs();
      }
    }, err => {
      if (err && /permission/i.test(String(err.code || err.message))) {
        socialState.chatErroRegra = true;
        if (chatEstaVisivel(outroUid)) renderChatMsgs();
      }
    });
}
async function enviarPedidoAmigo(bruto){
  if (!fbDb || !fbUser) return;
  const txt = String(bruto || '').trim();
  if (!txt) { socialState.msgAdd = 'Digite o código ou @apelido do amigo.'; socialState.msgAddErr = true; return renderSocial(); }
  socialState.msgAdd = 'Procurando…'; socialState.msgAddErr = false; renderSocial();
  try {
    const semArroba = txt.replace(/^@+/, '');
    const cod = semArroba.toUpperCase();
    const hdl = normalizarHandle(semArroba);
    let snap = /^[A-Z0-9]{6}$/.test(cod)
      ? await fbDb.collection('perfis').where('codigo', '==', cod).limit(2).get()
      : null;
    if (!snap || snap.empty) {
      if (hdl) snap = await fbDb.collection('perfis').where('handle', '==', hdl).limit(2).get();
    }
    if (!snap || snap.empty) {
      socialState.msgAdd = 'Nenhum usuário encontrado com esse código ou apelido.';
      socialState.msgAddErr = true;
      return renderSocial();
    }
    const alvoDoc = snap.docs[0];
    const alvo = {uid: alvoDoc.id, ...alvoDoc.data()};
    if (alvo.uid === fbUser.uid) {
      socialState.msgAdd = 'Esse é o seu próprio código ou apelido.';
      socialState.msgAddErr = true;
      return renderSocial();
    }
    if (socialState.amigosUids.includes(alvo.uid)) {
      socialState.msgAdd = `Você e ${alvo.nome || 'essa pessoa'} já são amigos.`;
      socialState.msgAddErr = false;
      return renderSocial();
    }
    if (socialState.pedidosEnviados.some(p => p.para === alvo.uid)) {
      socialState.msgAdd = `Já existe um pedido pendente para ${alvo.nome || 'essa pessoa'}.`;
      socialState.msgAddErr = false;
      return renderSocial();
    }
    const inverso = socialState.pedidosRecebidos.find(p => p.de === alvo.uid);
    if (inverso) {
      await fbDb.collection('pedidos').doc(inverso.id).update({status: 'aceito', atualizadoEm: Date.now()});
      socialState.addInput = '';
      socialState.msgAdd = `${alvo.nome || 'Amigo'} já tinha te chamado — amizade aceita!`;
      socialState.msgAddErr = false;
      toast('Amizade aceita!');
      return renderSocial();
    }
    await fbDb.collection('pedidos').doc(`${fbUser.uid}_${alvo.uid}`).set({
      de: fbUser.uid, para: alvo.uid, status: 'pendente', criadoEm: Date.now(), atualizadoEm: Date.now()
    });
    socialState.addInput = '';
    socialState.msgAdd = `Pedido enviado para ${alvo.nome || 'seu amigo'}!`;
    socialState.msgAddErr = false;
    toast('Pedido enviado.');
    renderSocial();
  } catch (err) {
    socialState.msgAdd = 'Não foi possível enviar: ' + (err.message || 'erro');
    socialState.msgAddErr = true;
    renderSocial();
  }
}
async function aceitarPedidoAmigo(id){
  if (!fbDb || !fbUser || !id) return;
  try {
    await fbDb.collection('pedidos').doc(id).update({status: 'aceito', atualizadoEm: Date.now()});
    toast('Amigo adicionado!');
  } catch (err) { toast('Erro ao aceitar pedido.'); }
}
async function removerPedidoAmigo(id, msg){
  if (!fbDb || !fbUser || !id) return;
  try {
    await fbDb.collection('pedidos').doc(id).delete();
    if (msg) toast(msg);
  } catch (err) { toast('Não foi possível atualizar o pedido.'); }
}
async function removerAmigo(outroUid){
  if (!fbDb || !fbUser || !outroUid) return;
  const ids = [...socialState.rawPara.entries(), ...socialState.rawDe.entries()]
    .filter(([, d]) => d.status === 'aceito' && (d.de === outroUid || d.para === outroUid))
    .map(([id]) => id);
  try {
    await Promise.all(ids.map(id => fbDb.collection('pedidos').doc(id).delete()));
    socialState.confirmarRemocao = null;
    fecharDialogo(document.getElementById('amigoDlg'));
    toast('Amizade removida.');
  } catch (err) { toast('Erro ao remover amigo.'); }
}
function renderPerfilBannerGrid(){
  const box = document.getElementById('pf-banner-box');
  const grid = document.getElementById('pf-banner-grid');
  if (!box || !grid) return;
  box.hidden = !socialState.pfBannerBoxAberto;
  if (!socialState.pfBannerBoxAberto) return;
  const q = socialState.pfBannerQ.trim();
  const comCapa = ITEMS.filter(i => capaDe(i) && (!q || casaTexto(i.t, q))).slice(0, 24);
  const atualUrl = document.getElementById('pf-banner')?.value.trim() || '';
  grid.innerHTML = comCapa.length ? comCapa.map(i => {
    const u = capaDe(i);
    return `<button type="button" class="pf-pick-cap${atualUrl === u ? ' is-on' : ''}" data-pf-banner-url="${esc(u)}" title="${esc(i.t)}"><img src="${esc(u)}" alt="${esc(i.t)}" loading="lazy" referrerpolicy="no-referrer"></button>`;
  }).join('') : '<p class="soc-now-empty">Nenhuma capa encontrada.</p>';
}
function renderPerfilTop5Editor(){
  const selEl = document.getElementById('pf-top5-sel');
  const resEl = document.getElementById('pf-top5-res');
  const cat = TOP5_CATS.some(([k]) => k === socialState.pfTop5Cat) ? socialState.pfTop5Cat : 'todos';
  socialState.pfTop5Cat = cat;
  document.querySelectorAll('[data-pf-top5-cat]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.pfTop5Cat === cat));
  });
  const lista = Array.isArray(socialState.pfTop5Edit[cat]) ? socialState.pfTop5Edit[cat] : [];
  if (selEl) {
    selEl.innerHTML = lista.length
      ? lista.map((k, idx) => {
          const it = ITEMS.find(x => x.key === k);
          if (!it) return '';
          return `<span class="pf-chip"><span>#${idx + 1} ${esc(it.t)}</span><button type="button" data-pf-top5-rm="${esc(k)}" aria-label="Remover ${esc(it.t)}">✕</button></span>`;
        }).join('')
      : '<span class="soc-stats-line">Nenhum selecionado nesta categoria. Busque abaixo para montar.</span>';
  }
  if (!resEl) return;
  const q = socialState.pfTop5Q.trim();
  const foco = document.activeElement?.id === 'pf-top5-q';
  if (!q && !foco) { resEl.hidden = true; return; }
  resEl.hidden = false;
  const candidatos = (q
    ? ITEMS.filter(x => (cat === 'todos' || x.c === cat) && casaTexto(x.t, q))
    : ITEMS.filter(x => cat === 'todos' || x.c === cat).sort((a, b) => (b.n ?? -1) - (a.n ?? -1) || cmpOrd(a.t, b.t))
  ).filter(x => !lista.includes(x.key)).slice(0, 12);
  resEl.innerHTML = candidatos.length
    ? `<div class="soc-rec-pick-list">${candidatos.map(it => {
        const u = capaDe(it);
        return `<button class="soc-rec-pick-opt" type="button" data-pf-top5-add="${esc(it.key)}"${lista.length >= 5 ? ' disabled' : ''}>
          ${u ? `<img class="soc-now-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:24px;height:32px">` : `<span class="soc-now-ph" style="width:24px;height:32px;font-size:.7rem">${esc(it.t.charAt(0).toUpperCase())}</span>`}
          <span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(CATS[it.c]?.label || '')}${it.n != null ? ' · ★ ' + fmtNota(it.n) : ''}</span></span>
        </button>`;
      }).join('')}</div>`
    : '<p class="soc-now-empty">Nenhuma mídia encontrada.</p>';
}
function abrirPerfilDlg(focarTop5 = false, catInicial = socialState.top5Cat || 'todos'){
  const dlg = document.getElementById('perfilDlg');
  document.getElementById('pf-erro').textContent = '';
  document.getElementById('pf-nome').value = perfil.nome || fbUser?.displayName || '';
  document.getElementById('pf-handle').value = perfil.handle || '';
  document.getElementById('pf-bio').value = perfil.bio || '';
  document.getElementById('pf-foto').value = perfil.foto || fbUser?.photoURL || '';
  document.getElementById('pf-banner').value = perfil.banner || '';
  document.getElementById('pf-visivel').checked = perfil.socialVisivel !== false;
  socialState.pfBannerBoxAberto = false;
  socialState.pfBannerQ = '';
  socialState.pfTop5Q = '';
  socialState.pfTop5Cat = TOP5_CATS.some(([k]) => k === catInicial) ? catInicial : 'todos';
  const bq = document.getElementById('pf-banner-q'); if (bq) bq.value = '';
  const tq = document.getElementById('pf-top5-q'); if (tq) tq.value = '';
  const edits = {};
  TOP5_CATS.forEach(([k]) => { edits[k] = lerTop5Local(k); });
  socialState.pfTop5Edit = edits;
  renderPerfilBannerGrid();
  renderPerfilTop5Editor();
  if (!dlg.open) dlg.showModal();
  if (focarTop5) setTimeout(() => { document.getElementById('pf-top5-q')?.focus(); renderPerfilTop5Editor(); }, 80);
}
function abrirAnaliseDlg(key){
  const it = ITEMS.find(x => x.key === key);
  if (!it) return;
  const dlg = document.getElementById('analiseDlg');
  socialState.analiseKey = key;
  const atualAn = (perfil.analises && perfil.analises[key]) || null;
  document.getElementById('an-title').textContent = atualAn ? 'Editar review' : 'Publicar review';
  document.getElementById('an-erro').textContent = '';
  document.getElementById('an-midia').innerHTML = itemSocialHTML({t: it.t, c: it.c, tipo: tipoOf(it), s: atual(it), n: it.n ?? null, capa: capaDe(it) || ''});
  const ta = document.getElementById('an-texto');
  ta.value = atualAn ? atualAn.texto : '';
  document.getElementById('an-cnt').textContent = `${ta.value.length}/600`;
  document.getElementById('an-spoiler').checked = !!(atualAn && atualAn.spoiler);
  document.getElementById('an-apagar').hidden = !atualAn;
  if (!dlg.open) dlg.showModal();
  setTimeout(() => ta.focus(), 60);
}
function acharMidiaLocal(it){
  if (!it || !it.t) return null;
  const t = String(it.t || '').trim().toLowerCase();
  return ITEMS.find(x => (!it.c || x.c === it.c) && x.t.trim().toLowerCase() === t) || null;
}
function jaTemMidiaLocal(it){
  return !!acharMidiaLocal(it);
}
function jaTemColecaoLocal(col){
  const nm = String(col?.nome || '').trim().toLowerCase();
  if (!nm) return false;
  return (colecoes || []).some(c => String(c.nome || '').trim().toLowerCase() === nm);
}
function importarColecaoDeAmigo(col){
  if (!col || !col.nome) return;
  if (jaTemColecaoLocal(col)) return toast(`Você já tem a coleção “${col.nome}”.`);
  const itensCol = Array.isArray(col.itens) ? col.itens : [];
  const chaves = [];
  let adicionados = 0;
  let capasMudaram = false;
  itensCol.forEach(it => {
    if (!it || !it.t || !CATS[it.c]) return;
    const existente = acharMidiaLocal(it);
    if (existente) {
      chaves.push(existente.key);
      return;
    }
    const nk = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    novos.push({key: nk, t: it.t, c: it.c, tipo: it.tipo || null, s: 'Na fila', n: null, l: null, k: null, g: null, adicionadoEm: Date.now()});
    if (it.capa && /^https?:\/\//i.test(it.capa)) {
      capas[nk] = it.capa;
      capasMudaram = true;
    }
    chaves.push(nk);
    adicionados++;
  });
  if (adicionados > 0) gravarJSON(NOVOS_KEY, novos);
  if (capasMudaram) gravarJSON(CAPAS_KEY, capas);
  const novaCol = {
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    nome: String(col.nome || 'Coleção').slice(0, 60),
    grupo: ['jogo', 'audiovisual', 'livro', 'misto'].includes(col.grupo) ? col.grupo : 'misto',
    icone: String(col.icone || '').slice(0, 4),
    imagem: '',
    itens: [...new Set(chaves)]
  };
  colecoes.push(novaCol);
  gravarJSON(COLECOES_KEY, colecoes);
  recarregarItens();
  renderControles();
  if (socialState.amigoAberto && socialState.amigoAba === 'chat') renderChatMsgs(true);
  if (st.cat === 'social' && socialState.aba === 'chats') renderChatMsgs(true);
  toast(`Coleção “${novaCol.nome}” salva (${adicionados ? adicionados + ' novas na fila' : 'itens já na lista'}).`);
}
function statsCurtidasReview(autorUid, key){
  const alvo = revLikeId(autorUid, key);
  const minhas = Array.isArray(perfil.revLikes) ? perfil.revLikes : [];
  const curti = minhas.includes(alvo);
  let total = curti ? 1 : 0;
  socialState.amigosUids.forEach(uid => {
    const p = socialState.perfis.get(uid);
    if (p && Array.isArray(p.revLikes) && p.revLikes.includes(alvo)) total++;
  });
  return {curti, total};
}
function alternarCurtidaReview(autorUid, key){
  if (!fbUser) return toast('Entre com Google para curtir reviews.');
  if (!autorUid || !key) return;
  const alvo = revLikeId(autorUid, key);
  const lista = Array.isArray(perfil.revLikes) ? [...perfil.revLikes] : [];
  const idx = lista.indexOf(alvo);
  if (idx >= 0) lista.splice(idx, 1);
  else lista.unshift(alvo);
  perfil.revLikes = lista.slice(0, 200);
  gravarJSON(PERFIL_KEY, perfil);
  if (document.getElementById('amigoDlg')?.open && socialState.amigoAberto && socialState.amigoAba === 'analises') {
    abrirAmigoDlg(socialState.amigoAberto, 'analises');
  }
  if (st.cat === 'social') renderSocial();
  agendarPublicacaoSocial();
}
function calcularEmComum(p){
  const amigoMapa = new Map();
  const registrar = (it, notaFallback = null) => {
    if (!it || !it.t || !it.c) return;
    const ch = it.c + '|' + String(it.t).trim().toLowerCase();
    const prev = amigoMapa.get(ch) || {};
    amigoMapa.set(ch, {
      t: it.t, c: it.c,
      s: it.s || prev.s || '',
      n: it.n != null ? it.n : (notaFallback != null ? notaFallback : (prev.n ?? null)),
      capa: it.capa || prev.capa || '',
      tipo: it.tipo || prev.tipo || null
    });
  };
  (Array.isArray(p.catalogoResumo) ? p.catalogoResumo : []).forEach(x => registrar(x));
  (Array.isArray(p.emAndamento) ? p.emAndamento : []).forEach(x => registrar(x));
  (Array.isArray(p.recentes) ? p.recentes : []).forEach(x => registrar(x));
  (Array.isArray(p.top5) ? p.top5 : []).forEach(x => registrar(x));
  (Array.isArray(p.destaques) ? p.destaques : []).forEach(x => registrar(x));
  (Array.isArray(p.analises) ? p.analises : []).forEach(x => registrar(x));
  const emComum = [];
  ITEMS.forEach(meu => {
    const ch = meu.c + '|' + meu.t.trim().toLowerCase();
    const am = amigoMapa.get(ch);
    if (!am) return;
    emComum.push({
      key: meu.key, t: meu.t, c: meu.c,
      capa: capaDe(meu) || am.capa || '',
      meuS: atual(meu), meuN: meu.n ?? null,
      amS: am.s || '', amN: am.n ?? null
    });
  });
  emComum.sort((a, b) => ((b.meuN ?? -1) + (b.amN ?? -1)) - ((a.meuN ?? -1) + (a.amN ?? -1)) || cmpOrd(a.t, b.t));
  const comNota = emComum.filter(x => x.meuN != null && x.amN != null);
  let afinidade = null;
  if (comNota.length) {
    const somaDiff = comNota.reduce((acc, x) => acc + Math.abs(x.meuN - x.amN), 0);
    afinidade = Math.max(0, Math.round(100 - (somaDiff / comNota.length) * 10));
  }
  const fonteAlta = (Array.isArray(p.destaques) && p.destaques.length)
    ? p.destaques
    : [...amigoMapa.values()].filter(x => x.n != null && x.n >= 9);
  const recomendadosAlta = fonteAlta
    .filter(x => !jaTemMidiaLocal(x))
    .sort((a, b) => (b.n ?? 0) - (a.n ?? 0))
    .slice(0, 12);
  return {emComum, comNota, afinidade, recomendadosAlta};
}
function renderChatReplyBar(){
  const pfx = (document.getElementById('amigoDlg')?.open && socialState.amigoAba === 'chat') ? 'soc-' : 'soc-in-';
  const bar = document.getElementById(pfx + 'reply-bar');
  if (!bar) return;
  const r = socialState.chatReply;
  if (!r || !r.texto) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;
  bar.innerHTML = `<span class="soc-reply-bar-txt">Respondendo a <b>${esc(r.nome || 'mensagem')}</b>: ${esc(r.texto)}</span><button class="link" type="button" data-soc-reply-clear style="min-height:24px;padding:2px 8px;font-size:.72rem">✕</button>`;
}
function adicionarMidiaDeAmigo(it){
  if (!it || !it.t || !CATS[it.c]) return;
  if (jaTemMidiaLocal(it)) return toast('Você já tem essa mídia na lista.');
  const nk = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  novos.push({key: nk, t: it.t, c: it.c, tipo: it.tipo || null, s: 'Na fila', n: null, l: null, k: null, g: null, adicionadoEm: Date.now()});
  gravarJSON(NOVOS_KEY, novos);
  if (it.capa && /^https?:\/\//i.test(it.capa)) {
    capas[nk] = it.capa;
    gravarJSON(CAPAS_KEY, capas);
  }
  recarregarItens();
  renderControles();
  if (socialState.amigoAberto) {
    if (socialState.amigoAba === 'chat') renderChatMsgs();
    else abrirAmigoDlg(socialState.amigoAberto, socialState.amigoAba);
  }
  if (st.cat === 'social') {
    if (socialState.aba === 'chats') renderChatMsgs();
    else renderSocial();
  }
  toast(`“${it.t}” adicionado à sua fila.`);
}
function itemSocialHTML(it, idx = -1, comBotao = false){
  const url = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
  const thumb = url
    ? `<img class="soc-now-thumb" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="soc-now-ph" aria-hidden="true">${esc(String(it.t || '?').charAt(0).toUpperCase())}</span>`;
  const cor = STATUS_COR[it.s] || '#7b8190';
  const catLbl = CATS[it.c]?.label || '';
  const notaTxt = it.n != null ? ` · ★ ${fmtNota(it.n)}` : '';
  const body = `${thumb}<span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st"><span class="dot-chip" style="--c:${esc(cor)}"></span>${esc(it.s)}${it.tipo ? ' · ' + esc(it.tipo) : (catLbl ? ' · ' + esc(catLbl) : '')}${notaTxt}</span></span>`;
  if (!comBotao) return `<div class="soc-now-item">${body}</div>`;
  const tem = jaTemMidiaLocal(it);
  return `<div class="soc-dlg-item">${body}<button class="btn" type="button" data-soc-add-idx="${idx}"${tem ? ' disabled' : ''}>${tem ? 'Na lista ✓' : '+ Fila'}</button></div>`;
}
function fmtHoraChat(ts){
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
}
function renderChatMsgs(manterScroll = false){
  const alvos = [];
  const dlgBox = document.getElementById('soc-chat-msgs');
  if (dlgBox && document.getElementById('amigoDlg')?.open && socialState.amigoAba === 'chat') alvos.push(dlgBox);
  const inBox = document.getElementById('soc-in-chat-msgs');
  if (inBox && st.cat === 'social' && socialState.aba === 'chats' && socialState.chatAtivoUid === socialState.chatAmigoUid) alvos.push(inBox);
  if (!alvos.length) return;
  let html = '';
  if (socialState.chatErroRegra) {
    html = `<div class="soc-banner"><b>Ative as regras do Chat no Firestore</b><p>Atualize as regras do Firebase para liberar <code>/chats</code>:</p><button class="btn" type="button" data-soc-copiar-regra>Copiar regra do Firestore</button></div>`;
  } else if (!socialState.chatMsgs.length) {
    html = '<p class="soc-now-empty" style="margin:auto;text-align:center">Nenhuma mensagem ainda. Mande um oi ou recomende algo!</p>';
  } else {
    const cid = fbUser && socialState.chatAmigoUid ? chatIdDe(fbUser.uid, socialState.chatAmigoUid) : '';
    const chatDoc = cid ? socialState.chats.get(cid) : null;
    const reacoesMap = chatDoc?.reacoes && typeof chatDoc.reacoes === 'object' ? chatDoc.reacoes : {};
    const amigoNome = socialState.perfis.get(socialState.chatAmigoUid)?.nome || 'Amigo';
    html = socialState.chatMsgs.map((m, idx) => {
      const eu = m.de === fbUser?.uid;
      const hora = fmtHoraChat(m.criadoEm);
      const replyDe = m.replyTo?.de === fbUser?.uid ? 'Você' : amigoNome;
      const replyHTML = m.replyTo?.texto ? `<div class="soc-reply-quote"><b>${esc(replyDe)}</b><span>${esc(m.replyTo.texto)}</span></div>` : '';
      const msgReacs = m.id && reacoesMap[m.id] && typeof reacoesMap[m.id] === 'object' ? reacoesMap[m.id] : {};
      const meuEmoji = fbUser ? (msgReacs[fbUser.uid] || '') : '';
      const contReacs = {};
      Object.values(msgReacs).forEach(em => { if (em) contReacs[em] = (contReacs[em] || 0) + 1; });
      const reacsList = CHAT_REACOES.filter(em => contReacs[em] > 0)
        .map(em => `<button class="soc-reac-pill${meuEmoji === em ? ' is-me' : ''}" type="button" data-soc-chat-react="${esc(m.id)}" data-emoji="${em}">${em} ${contReacs[em]}</button>`).join('');
      const reacsHTML = reacsList ? `<span class="soc-msg-reacs">${reacsList}</span>` : '';
      const toolsHTML = m.id ? `<span class="soc-msg-tools">${CHAT_REACOES.map(em => `<button class="soc-msg-tool" type="button" data-soc-chat-react="${esc(m.id)}" data-emoji="${em}" title="Reagir ${em}">${em}</button>`).join('')}<button class="soc-msg-tool" type="button" data-soc-chat-reply="${idx}" title="Responder">↩</button></span>` : '';
      const metaHTML = `<div class="soc-msg-meta">${eu ? `${toolsHTML}${reacsHTML}<span class="soc-msg-time">${esc(hora)}</span>` : `<span class="soc-msg-time">${esc(hora)}</span>${reacsHTML}${toolsHTML}`}</div>`;
      if (m.tipo === 'col' && m.col && m.col.nome) {
        const col = m.col;
        const itens = Array.isArray(col.itens) ? col.itens : [];
        const jaTemCol = jaTemColecaoLocal(col);
        const strip = itens.slice(0, 4).map(it => {
          const u = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
          return u ? `<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${esc(String(it.t || '?').charAt(0).toUpperCase())}</span>`;
        }).join('');
        return `<div class="soc-msg-row${eu ? ' is-me' : ''}">
          <div class="soc-rec-card">
            ${replyHTML}
            <span class="soc-rec-tag">🗂️ Coleção recomendada</span>
            ${m.texto ? `<p class="soc-rec-note">${esc(m.texto)}</p>` : ''}
            ${strip ? `<div class="soc-col-strip">${strip}</div>` : ''}
            <div class="soc-dlg-item" style="padding:6px 8px">
              <span class="soc-now-info"><b>${col.icone ? esc(col.icone) + ' ' : ''}${esc(col.nome)}</b><span class="soc-now-st">${itens.length} ${itens.length === 1 ? 'mídia' : 'mídias'}</span></span>
              ${eu ? '' : `<button class="btn" type="button" data-soc-chat-add-col="${idx}"${jaTemCol ? ' disabled' : ''}>${jaTemCol ? 'Salva ✓' : '+ Salvar coleção'}</button>`}
            </div>
          </div>
          ${metaHTML}
        </div>`;
      }
      if (m.tipo === 'rec' && m.midia && m.midia.t) {
        const it = m.midia;
        const url = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
        const thumb = url
          ? `<img class="soc-now-thumb" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : `<span class="soc-now-ph" aria-hidden="true">${esc(String(it.t || '?').charAt(0).toUpperCase())}</span>`;
        const catLbl = CATS[it.c]?.label || '';
        const notaTxt = it.n != null ? ` · ★ ${fmtNota(it.n)}` : '';
        const tem = jaTemMidiaLocal(it);
        return `<div class="soc-msg-row${eu ? ' is-me' : ''}">
          <div class="soc-rec-card">
            ${replyHTML}
            <span class="soc-rec-tag">★ Recomendação</span>
            ${m.texto ? `<p class="soc-rec-note">${esc(m.texto)}</p>` : ''}
            <div class="soc-dlg-item" style="padding:5px 7px">
              ${thumb}
              <span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(it.tipo || catLbl)}${notaTxt}</span></span>
              ${eu ? '' : `<button class="btn" type="button" data-soc-chat-add="${idx}"${tem ? ' disabled' : ''}>${tem ? 'Na lista ✓' : '+ Fila'}</button>`}
            </div>
          </div>
          ${metaHTML}
        </div>`;
      }
      return `<div class="soc-msg-row${eu ? ' is-me' : ''}">
        <div class="soc-bubble">${replyHTML}${esc(m.texto || '')}</div>
        ${metaHTML}
      </div>`;
    }).join('');
  }
  alvos.forEach(box => {
    const noFim = (box.scrollHeight - box.scrollTop - box.clientHeight) < 90;
    box.innerHTML = html;
    if (!manterScroll || noFim) box.scrollTop = box.scrollHeight;
  });
}
function renderRecPick(){
  const pfx = (document.getElementById('amigoDlg')?.open && socialState.amigoAba === 'chat') ? 'soc-' : 'soc-in-';
  const wrap = document.getElementById(pfx + 'rec-pick');
  const selEl = document.getElementById(pfx + 'rec-sel');
  if (selEl) {
    const picked = socialState.recPickKey ? ITEMS.find(x => x.key === socialState.recPickKey) : null;
    const pickedCol = socialState.recPickColId ? (colecoes || []).find(x => x.id === socialState.recPickColId) : null;
    if (picked) {
      selEl.hidden = false;
      selEl.innerHTML = `<span>★ Recomendando: <b>${esc(picked.t)}</b></span><button class="link" type="button" data-soc-rec-clear style="min-height:26px;padding:2px 9px;font-size:.74rem">Remover</button>`;
    } else if (pickedCol) {
      selEl.hidden = false;
      selEl.innerHTML = `<span>🗂️ Coleção: <b>${pickedCol.icone ? esc(pickedCol.icone) + ' ' : ''}${esc(pickedCol.nome)}</b></span><button class="link" type="button" data-soc-rec-clear style="min-height:26px;padding:2px 9px;font-size:.74rem">Remover</button>`;
    } else {
      selEl.hidden = true;
      selEl.innerHTML = '';
    }
  }
  if (!wrap) return;
  wrap.hidden = !socialState.recPickAberto;
  if (!socialState.recPickAberto) return;
  wrap.querySelectorAll('[data-soc-rec-modo]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.socRecModo === socialState.recPickModo));
  });
  const qIn = document.getElementById(pfx + 'rec-q');
  if (qIn) qIn.placeholder = socialState.recPickModo === 'colecao' ? 'Buscar coleção para recomendar…' : 'Buscar mídia do seu catálogo para recomendar…';
  const listEl = document.getElementById(pfx + 'rec-pick-list');
  if (!listEl) return;
  const q = socialState.recPickQ.trim();
  if (socialState.recPickModo === 'colecao') {
    const cols = (colecoes || []).filter(c => !q || casaTexto(c.nome || '', q)).slice(0, 18);
    listEl.innerHTML = cols.length ? cols.map(c => {
      const cnt = Array.isArray(c.itens) ? c.itens.length : 0;
      return `<button class="soc-rec-pick-opt" type="button" data-soc-rec-pick-col="${esc(c.id)}">
        <span class="soc-now-ph" style="width:24px;height:32px;font-size:.82rem">${esc(c.icone || '🗂️')}</span>
        <span class="soc-now-info"><b>${esc(c.nome)}</b><span class="soc-now-st">${cnt} ${cnt === 1 ? 'mídia' : 'mídias'}</span></span>
      </button>`;
    }).join('') : '<p class="soc-now-empty">Nenhuma coleção criada ainda.</p>';
    return;
  }
  const res = (q ? ITEMS.filter(x => casaTexto(x.t, q)) : ITEMS).slice(0, 18);
  listEl.innerHTML = res.length ? res.map(it => {
    const u = capaDe(it);
    return `<button class="soc-rec-pick-opt" type="button" data-soc-rec-pick-key="${esc(it.key)}">
      ${u ? `<img class="soc-now-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:24px;height:32px">` : `<span class="soc-now-ph" style="width:24px;height:32px;font-size:.7rem">${esc(it.t.charAt(0).toUpperCase())}</span>`}
      <span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(CATS[it.c]?.label || '')}${it.n != null ? ' · ★ ' + fmtNota(it.n) : ''}</span></span>
    </button>`;
  }).join('') : '<p class="soc-now-empty">Nenhuma mídia encontrada.</p>';
}
function reviewCardHTML(r, idx, origem, mostrarAutor = true){
  const url = r.capa && /^https?:\/\//i.test(r.capa) ? r.capa : '';
  const thumb = url
    ? `<img class="soc-now-thumb" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="soc-now-ph" aria-hidden="true">${esc(String(r.t || '?').charAt(0).toUpperCase())}</span>`;
  const catLbl = CATS[r.c]?.label || '';
  const notaTxt = r.n != null ? `★ ${fmtNota(r.n)}` : '';
  const dt = r.atualizadoEm ? new Date(r.atualizadoEm).toLocaleDateString('pt-BR', {day:'2-digit', month:'short'}) : '';
  const meuIt = acharMidiaLocal(r);
  const tem = !!meuIt;
  const act = r.souEu
    ? `<button class="btn" type="button" data-soc-rev-edit="${esc(r.key)}">Editar</button>`
    : `<button class="btn" type="button" data-soc-${origem}-rev="${idx}"${tem ? ' disabled' : ''}>${tem ? 'Na lista ✓' : '+ Fila'}</button>`;
  const mediaBody = `${thumb}<span class="soc-now-info"><b>${esc(r.t)}</b><span class="soc-now-st">${esc(r.tipo || catLbl)}${notaTxt ? ' · ' + notaTxt : ''}</span></span>`;
  const mediaTrigger = meuIt
    ? `<button class="soc-rev-media-btn" type="button" data-soc-abrir-midia="${esc(meuIt.key)}" title="Abrir detalhes de ${esc(r.t)}">${mediaBody}</button>`
    : `<div class="soc-rev-media-btn is-static">${mediaBody}</div>`;
  const lk = statsCurtidasReview(r.autorUid, r.key);
  const likeId = revLikeId(r.autorUid, r.key);
  return `<article class="soc-rev-card">
    ${mostrarAutor ? `<div class="soc-rev-head">
      <div class="soc-rev-author">${avatarHTML(r.autorNome, r.autorFoto, 'sm')}<b>${esc(r.autorNome)}</b></div>
      <span class="soc-rev-time">${esc(dt)}</span>
    </div>` : (dt ? `<div class="soc-rev-head"><span class="soc-rev-time">${esc(dt)}</span></div>` : '')}
    <div class="soc-dlg-item">
      ${mediaTrigger}
      ${act}
    </div>
    ${r.spoiler ? `<div class="soc-rev-spbar"><span>⚠️ Contém spoilers</span><label class="switch soc-sp-switch"><span>Oculto</span><input type="checkbox" role="switch" data-soc-rev-spoiler aria-label="Mostrar spoiler"></label></div>` : ''}
    <p class="soc-rev-txt${r.spoiler ? ' is-spoiler' : ''}">${esc(r.texto)}</p>
    <div class="soc-rev-foot">
      <button class="soc-like-btn${lk.curti ? ' is-on' : ''}" type="button" data-soc-rev-like="${esc(likeId)}" aria-pressed="${lk.curti}">${lk.curti ? '♥' : '♡'}${lk.total ? ` <b>${lk.total}</b>` : ''} <small>${lk.curti ? 'Curtido' : 'Curtir'}</small></button>
    </div>
  </article>`;
}
function vincularFormChat(formId, inId, recQId, uid){
  const recQ = document.getElementById(recQId);
  if (recQ) recQ.addEventListener('input', () => { socialState.recPickQ = recQ.value; renderRecPick(); });
  const chatIn = document.getElementById(inId);
  if (chatIn) chatIn.addEventListener('input', () => { socialState.chatInput = chatIn.value; });
  const chatForm = document.getElementById(formId);
  if (chatForm) chatForm.addEventListener('submit', async e => {
    e.preventDefault();
    const txt = chatIn?.value.trim() || '';
    const picked = socialState.recPickKey ? ITEMS.find(x => x.key === socialState.recPickKey) : null;
    const pickedCol = socialState.recPickColId ? (colecoes || []).find(x => x.id === socialState.recPickColId) : null;
    if (!txt && !picked && !pickedCol) return;
    try {
      const replyTo = socialState.chatReply ? {id: socialState.chatReply.id, de: socialState.chatReply.de, texto: socialState.chatReply.texto} : null;
      let payload;
      if (pickedCol) {
        const itensCol = (Array.isArray(pickedCol.itens) ? pickedCol.itens : []).map(k => ITEMS.find(x => x.key === k)).filter(Boolean).slice(0, 20);
        payload = {tipo: 'col', texto: txt, replyTo, col: {nome: pickedCol.nome, icone: pickedCol.icone || '', grupo: pickedCol.grupo || 'misto', itens: itensCol.map(it => ({t: it.t, c: it.c, tipo: tipoOf(it), capa: capaDe(it) || ''}))}};
      } else if (picked) {
        payload = {tipo: 'rec', texto: txt, replyTo, midia: {t: picked.t, c: picked.c, tipo: tipoOf(picked), s: atual(picked), n: picked.n ?? null, capa: capaDe(picked) || ''}};
      } else {
        payload = {tipo: 'txt', texto: txt, replyTo};
      }
      await enviarMensagemChat(uid, payload);
      socialState.chatInput = '';
      socialState.chatReply = null;
      socialState.recPickKey = null;
      socialState.recPickColId = null;
      socialState.recPickAberto = false;
      socialState.recPickQ = '';
      if (chatIn) chatIn.value = '';
      renderRecPick();
      renderChatReplyBar();
    } catch (err) { toast('Não foi possível enviar a mensagem.'); }
  });
}
function renderChatListaInline(){
  const listEl = document.getElementById('soc-chat-list');
  if (!listEl || !fbUser) return;
  const ord = amigosOrdenadosChat();
  listEl.innerHTML = ord.map(uid => {
    const p = socialState.perfis.get(uid) || {uid, nome: 'Amigo'};
    const c = socialState.chats.get(chatIdDe(fbUser.uid, uid));
    const naoLida = chatTemNaoLida(uid);
    const preview = c?.ultimoTxt ? ((c.ultimoDe === fbUser.uid ? 'Você: ' : '') + c.ultimoTxt) : 'Conversar ou recomendar';
    const hora = c?.ultimoEm ? fmtHoraChat(c.ultimoEm) : '';
    return `<button class="soc-chat-item" type="button" data-soc-chat-sel="${esc(uid)}" aria-current="${uid === socialState.chatAtivoUid}">
      ${avatarHTML(p.nome, p.foto, 'sm')}
      <span class="soc-chat-item-body">
        <span class="soc-chat-item-top"><b>${esc(p.nome || 'Amigo')}</b>${hora ? `<span class="soc-chat-item-time">${esc(hora)}</span>` : ''}</span>
        <span class="soc-chat-item-sub"><span>${esc(preview)}</span>${naoLida ? '<span class="soc-unread-dot" aria-label="Nova mensagem"></span>' : ''}</span>
      </span>
    </button>`;
  }).join('');
}
function atualizarBadgesSubtabs(){
  const bChat = document.querySelector('[data-soc-chats-badge]');
  if (bChat) {
    const n = totalChatsNaoLidos();
    bChat.textContent = n > 9 ? '9+' : String(n);
    bChat.hidden = n <= 0;
  }
}
function renderRevPickList(){
  const listEl = document.getElementById('soc-rev-pick-list');
  if (!listEl) return;
  const q = socialState.revNovoQ.trim();
  const res = ITEMS.filter(x => grupo(x) === 'concluido' && (!q || casaTexto(x.t, q))).slice(0, 24);
  listEl.innerHTML = res.length ? res.map(it => {
    const u = capaDe(it);
    const jaTem = !!perfil.analises?.[it.key]?.texto;
    return `<button class="soc-rec-pick-opt" type="button" data-soc-rev-pick="${esc(it.key)}">
      ${u ? `<img class="soc-now-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:26px;height:36px">` : `<span class="soc-now-ph" style="width:26px;height:36px;font-size:.72rem">${esc(it.t.charAt(0).toUpperCase())}</span>`}
      <span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(CATS[it.c]?.label || '')}${it.n != null ? ' · ★ ' + fmtNota(it.n) : ''}</span></span>
      <span class="soc-stats-line">${jaTem ? 'Editar' : 'Escrever'}</span>
    </button>`;
  }).join('') : '<p class="soc-now-empty">Nenhuma mídia concluída encontrada.</p>';
}
function abrirAmigoDlg(uid, aba = socialState.amigoAba || 'perfil'){
  const dlg = document.getElementById('amigoDlg');
  const body = document.getElementById('amigo-body');
  const p = socialState.perfis.get(uid) || {uid, nome: 'Amigo', emAndamento: [], recentes: [], stats: {total: 0, concl: 0, and: 0, media: '—'}};
  if (socialState.amigoAberto !== uid) socialState.amigoTop5Cat = 'todos';
  socialState.amigoAberto = uid;
  socialState.amigoAba = ['perfil', 'comum', 'chat', 'analises'].includes(aba) ? aba : 'perfil';
  socialState.confirmarRemocao = socialState.confirmarRemocao === uid ? uid : null;
  const emAnd = Array.isArray(p.emAndamento) ? p.emAndamento : [];
  const rec = Array.isArray(p.recentes) ? p.recentes : [];
  const amigoTemTop5 = p.visivel !== false && TOP5_CATS.some(([k]) => lerTop5Amigo(p, k).length > 0);
  const top5 = lerTop5Amigo(p, socialState.amigoTop5Cat);
  const anals = p.visivel === false || !Array.isArray(p.analises) ? [] : p.analises;
  socialState.amigoItens = [...emAnd, ...rec];
  socialState.amigoTop5 = top5;
  socialState.amigoAnals = anals.map(a => ({...a, autorUid: uid, autorNome: p.nome || 'Amigo', autorFoto: p.foto || '', souEu: false}));
  const com = p.visivel === false ? {emComum: [], comNota: [], afinidade: null, recomendadosAlta: []} : calcularEmComum(p);
  socialState.amigoAlta = com.recomendadosAlta;
  document.getElementById('amigo-title').textContent = p.nome || 'Amigo';
  const est = p.stats || {total: 0, concl: 0, and: 0, media: '—'};
  const privMsg = p.visivel === false ? '<p class="soc-now-empty">Este amigo preferiu manter as atividades privadas.</p>' : '';
  const naoLida = chatTemNaoLida(uid);
  const bannerUrl = p.banner && /^https?:\/\//i.test(p.banner) ? p.banner : '';
  const bannerHtml = bannerUrl ? `<div class="soc-dlg-banner"><img src="${esc(bannerUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : '';
  const tabsHTML = `<div class="soc-dlg-tabs" role="tablist">
    <button class="soc-dlg-tab" type="button" role="tab" data-soc-dlg-tab="perfil" aria-selected="${socialState.amigoAba === 'perfil'}">Perfil</button>
    <button class="soc-dlg-tab" type="button" role="tab" data-soc-dlg-tab="comum" aria-selected="${socialState.amigoAba === 'comum'}">Em comum${com.emComum.length ? ` (${com.emComum.length})` : ''}</button>
    <button class="soc-dlg-tab" type="button" role="tab" data-soc-dlg-tab="chat" aria-selected="${socialState.amigoAba === 'chat'}">Chat${naoLida ? '<span class="soc-unread-dot" aria-label="Nova mensagem"></span>' : ''}</button>
    <button class="soc-dlg-tab" type="button" role="tab" data-soc-dlg-tab="analises" aria-selected="${socialState.amigoAba === 'analises'}">Reviews${anals.length ? ` (${anals.length})` : ''}</button>
  </div>`;
  if (socialState.amigoAba === 'chat') {
    body.innerHTML = `${tabsHTML}
      <div class="soc-chat-box">
        <div id="soc-chat-msgs" class="soc-chat-msgs"></div>
        <div id="soc-reply-bar" class="soc-reply-bar" hidden></div>
        <div id="soc-rec-sel" class="soc-rec-sel" hidden></div>
        <div id="soc-rec-pick" class="soc-rec-pick" hidden>
          <div class="soc-rec-tabs" role="group" aria-label="Tipo de recomendação">
            <button class="col-fpill" type="button" data-soc-rec-modo="midia" aria-pressed="${socialState.recPickModo !== 'colecao'}">Mídias</button>
            <button class="col-fpill" type="button" data-soc-rec-modo="colecao" aria-pressed="${socialState.recPickModo === 'colecao'}">Coleções</button>
          </div>
          <input id="soc-rec-q" class="field" type="search" placeholder="Buscar mídia do seu catálogo para recomendar…" value="${esc(socialState.recPickQ)}">
          <div id="soc-rec-pick-list" class="soc-rec-pick-list"></div>
        </div>
        <form id="soc-chat-form" class="soc-chat-bar">
          <button class="btn" type="button" data-soc-rec-toggle title="Recomendar mídia ou coleção">★ Recomendar</button>
          <input id="soc-chat-in" class="field" type="text" maxlength="500" placeholder="Escrever mensagem…" value="${esc(socialState.chatInput)}" autocomplete="off">
          <button class="btn" type="submit" style="border-color:color-mix(in srgb,var(--social) 55%,transparent)">Enviar</button>
        </form>
      </div>`;
    ligarChatAmigo(uid);
    renderChatMsgs();
    renderChatReplyBar();
    renderRecPick();
    vincularFormChat('soc-chat-form', 'soc-chat-in', 'soc-rec-q', uid);
  } else if (socialState.amigoAba === 'comum') {
    desligarChatAmigo();
    const primeiroNome = String(p.nome || 'Amigo').trim().split(/\s+/)[0];
    const comumHTML = com.emComum.length ? com.emComum.slice(0, 30).map(it => {
      const u = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
      const thumb = u
        ? `<img class="soc-now-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : `<span class="soc-now-ph" aria-hidden="true">${esc(it.t.charAt(0).toUpperCase())}</span>`;
      const meuTxt = it.meuN != null ? `Você ★ ${fmtNota(it.meuN)}` : `Você: ${it.meuS}`;
      const amTxt = it.amN != null ? `${primeiroNome} ★ ${fmtNota(it.amN)}` : (it.amS ? `${primeiroNome}: ${it.amS}` : `${primeiroNome}: na lista`);
      return `<div class="soc-comum-row">
        <button class="soc-comum-open" type="button" data-soc-abrir-midia="${esc(it.key)}">${thumb}<span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(CATS[it.c]?.label || '')}</span></span></button>
        <div class="soc-comum-notas">
          <span class="soc-nota-cmp is-me">${esc(meuTxt)}</span>
          <span class="soc-nota-cmp">${esc(amTxt)}</span>
        </div>
      </div>`;
    }).join('') : `<p class="soc-now-empty">${(!Array.isArray(p.catalogoResumo) || !p.catalogoResumo.length) ? 'Nenhuma mídia em comum encontrada ainda (seu amigo também sincroniza a lista completa assim que abrir esta atualização).' : 'Vocês ainda não têm mídias em comum.'}</p>`;
    const altaHTML = com.recomendadosAlta.length ? com.recomendadosAlta.map((it, idx) => {
      const u = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
      const thumb = u
        ? `<img class="soc-now-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : `<span class="soc-now-ph" aria-hidden="true">${esc(it.t.charAt(0).toUpperCase())}</span>`;
      return `<div class="soc-dlg-item">
        ${thumb}
        <span class="soc-now-info"><b>${esc(it.t)}</b><span class="soc-now-st">${esc(it.tipo || CATS[it.c]?.label || '')} · ★ ${fmtNota(it.n)}</span></span>
        <button class="btn" type="button" data-soc-alta-add="${idx}">+ Fila</button>
      </div>`;
    }).join('') : '<p class="soc-now-empty">Nada com ★ 9+ novo para indicar por enquanto.</p>';
    body.innerHTML = `${tabsHTML}
      ${privMsg || `
        <div class="soc-dlg-stats">
          <span class="col-stat-pill"><b>${com.emComum.length}</b> em comum</span>
          <span class="col-stat-pill"><b>${com.comNota.length}</b> com nota dos dois</span>
          ${com.afinidade != null ? `<span class="col-stat-pill">Afinidade <b>${com.afinidade}%</b></span>` : ''}
        </div>
        <h3 class="soc-dlg-sec">Comparação de notas e status</h3>
        <div class="soc-dlg-list">${comumHTML}</div>
        <h3 class="soc-dlg-sec">${esc(primeiroNome)} deu ★ 9+ e você ainda não viu (${com.recomendadosAlta.length})</h3>
        <div class="soc-dlg-list">${altaHTML}</div>
      `}`;
  } else if (socialState.amigoAba === 'analises') {
    desligarChatAmigo();
    body.innerHTML = `${tabsHTML}
      <div class="soc-dlg-list" style="margin-top:12px">
        ${privMsg || (socialState.amigoAnals.length
          ? socialState.amigoAnals.map((r, idx) => reviewCardHTML(r, idx, 'amigo-add', false)).join('')
          : '<p class="soc-now-empty">Esse amigo ainda não publicou nenhuma review.</p>')}
      </div>`;
  } else {
    desligarChatAmigo();
    const top5Html = amigoTemTop5 ? `<div class="soc-top5-head" style="margin-top:16px">
        <h3 class="soc-dlg-sec" style="margin:0">Top 5 Favoritos</h3>
        ${top5PillsHTML('data-soc-amigo-top5-cat', socialState.amigoTop5Cat)}
      </div>
      ${top5.length ? `<div class="soc-top5" style="margin-top:10px">${top5.map((it, idx) => {
        const u = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
        return `<button class="soc-top5-slot" type="button" data-soc-top5-add="${idx}" title="${esc(it.t)} (clique para adicionar à fila)">
          <span class="soc-top5-num">#${idx + 1}</span>
          ${u ? `<img src="${esc(u)}" alt="${esc(it.t)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="soc-top5-ph">${esc(it.t)}</span>`}
        </button>`;
      }).join('')}</div>` : '<p class="soc-now-empty" style="margin-top:8px">Nenhum favorito escolhido nesta categoria ainda.</p>'}` : '';
    body.innerHTML = `
      ${bannerHtml}
      <div class="soc-dlg-head${bannerHtml ? ' has-banner' : ''}">
        ${avatarHTML(p.nome, p.foto, 'lg')}
        <div class="soc-me-info">
          <div class="soc-me-name"><b>${esc(p.nome || 'Amigo')}</b>${p.handle ? `<span class="soc-handle">@${esc(p.handle)}</span>` : ''}</div>
          ${p.bio ? `<p class="soc-bio">${esc(p.bio)}</p>` : ''}
          ${p.codigo ? `<span class="soc-stats-line">Código: ${esc(p.codigo)}</span>` : ''}
        </div>
      </div>
      ${tabsHTML}
      <div class="soc-dlg-stats">
        <span class="col-stat-pill"><b>${Number(est.total) || 0}</b> na lista</span>
        <span class="col-stat-pill"><b>${Number(est.concl) || 0}</b> concluídos</span>
        <span class="col-stat-pill"><b>${Number(est.and) || 0}</b> em andamento</span>
        ${est.media && est.media !== '—' ? `<span class="col-stat-pill">Média <b>★ ${esc(est.media)}</b></span>` : ''}
      </div>
      ${privMsg || `
        ${top5Html}
        <h3 class="soc-dlg-sec">Em andamento (${emAnd.length})</h3>
        <div class="soc-dlg-list">${emAnd.length ? emAnd.map((it, idx) => itemSocialHTML(it, idx, true)).join('') : '<p class="soc-now-empty">Nada em andamento agora.</p>'}</div>
        <h3 class="soc-dlg-sec">Concluídos recentes (${rec.length})</h3>
        <div class="soc-dlg-list">${rec.length ? rec.map((it, idx) => itemSocialHTML(it, emAnd.length + idx, true)).join('') : '<p class="soc-now-empty">Nenhum concluído recente.</p>'}</div>
      `}
      <div class="soc-dlg-foot">
        <button class="link link-danger" type="button" data-soc-remover="${esc(uid)}">${socialState.confirmarRemocao === uid ? 'Confirmar remoção?' : 'Remover amigo'}</button>
      </div>`;
  }
  if (!dlg.open) dlg.showModal();
}
function renderSocial(){
  const el = document.getElementById('grid');
  if (!el) return;
  const focadoAdd = document.activeElement?.id === 'soc-add-in';
  if (!fbUser) {
    el.innerHTML = `<div class="social-view"><div class="glass soc-card soc-empty">
      <b>Conecte sua conta para ver seus amigos</b>
      <p>Entre com Google para criar seu perfil, ganhar um código de amigo, montar seu Top 5, publicar reviews e conversar em tempo real.</p>
      <div class="keys-actions" style="justify-content:center;margin-top:6px"><div class="group">
        <button class="btn" type="button" data-soc-entrar style="border-color:color-mix(in srgb,var(--social) 55%,transparent)">Entrar com Google</button>
      </div></div>
    </div></div>`;
    return;
  }
  const cod = garantirCodigoPerfil(fbUser.uid);
  const nome = nomeSocialAtual();
  const handle = normalizarHandle(perfil.handle || '');
  const meuAnd = ITEMS.filter(i => grupo(i) === 'andamento');
  const top5Cat = TOP5_CATS.some(([k]) => k === socialState.top5Cat) ? socialState.top5Cat : 'todos';
  socialState.top5Cat = top5Cat;
  const meuTop5 = montarTop5Publico(top5Cat);
  const meuBanner = /^https?:\/\//i.test(String(perfil.banner || '').trim()) ? String(perfil.banner).trim() : '';
  const podeAtivarPush = typeof Notification !== 'undefined' && Notification.permission === 'default';
  const top5SlotsHTML = [0, 1, 2, 3, 4].map(idx => {
    const it = meuTop5[idx];
    if (!it) return `<button class="soc-top5-slot is-empty" type="button" data-soc-editar-top5 title="Escolher favorito #${idx + 1}">#${idx + 1}<br>+</button>`;
    const u = it.capa && /^https?:\/\//i.test(it.capa) ? it.capa : '';
    return `<button class="soc-top5-slot" type="button" data-soc-top5-open="${esc(it.key)}" title="${esc(it.t)}">
      <span class="soc-top5-num">#${idx + 1}</span>
      ${u ? `<img src="${esc(u)}" alt="${esc(it.t)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="soc-top5-ph">${esc(it.t)}</span>`}
    </button>`;
  }).join('');
  const minhasRevs = montarAnalisesPublicas().map(r => ({...r, autorUid: fbUser.uid, autorNome: nome, autorFoto: perfil.foto || fbUser.photoURL || '', souEu: true}));
  const todasRevs = [...minhasRevs];
  socialState.amigosUids.forEach(uid => {
    const p = socialState.perfis.get(uid);
    if (!p || p.visivel === false || !Array.isArray(p.analises)) return;
    p.analises.forEach(r => todasRevs.push({...r, autorUid: uid, autorNome: p.nome || 'Amigo', autorFoto: p.foto || '', souEu: false}));
  });
  todasRevs.sort((a, b) => (b.atualizadoEm || 0) - (a.atualizadoEm || 0));
  const totalRevs = todasRevs.length;

  const precisaRegra = socialState.erroRegra || socialState.chatErroRegra;
  const bannerRegra = precisaRegra ? `<div class="soc-banner">
    <b>Atualize as permissões do Social e Chat no Firestore</b>
    <p>Para perfis, pedidos e mensagens em tempo real funcionarem com segurança, cole estas regras em <b>Firestore → Regras → Publicar</b> no Console do Firebase:</p>
    <pre class="soc-rule-pre">${esc(SOCIAL_REGRA_FIRESTORE)}</pre>
    <div class="keys-actions"><div class="group">
      <button class="btn" type="button" data-soc-copiar-regra>Copiar regra do Firestore</button>
      <button class="btn" type="button" data-soc-tentar>Tentar novamente</button>
    </div></div>
  </div>` : '';

  const aba = ['perfil', 'amigos', 'chats', 'reviews'].includes(socialState.aba) ? socialState.aba : 'perfil';
  socialState.aba = aba;
  const pendRec = socialState.pedidosRecebidos.length;
  const naoLidosChat = totalChatsNaoLidos();
  const subtabsHTML = `<div class="soc-subtabs">
    <div class="soc-subtabs-bar" role="tablist" aria-label="Seções do Social">
      <button class="soc-subtab" type="button" role="tab" data-soc-tab="perfil" aria-selected="${aba === 'perfil'}">Perfil</button>
      <button class="soc-subtab" type="button" role="tab" data-soc-tab="amigos" aria-selected="${aba === 'amigos'}">Amigos <span class="soc-subtab-cnt">${socialState.amigosUids.length}</span>${pendRec ? `<span class="soc-subtab-badge">${pendRec > 9 ? '9+' : pendRec}</span>` : ''}</button>
      <button class="soc-subtab" type="button" role="tab" data-soc-tab="chats" aria-selected="${aba === 'chats'}">Chats<span class="soc-subtab-badge" data-soc-chats-badge${naoLidosChat > 0 ? '' : ' hidden'}>${naoLidosChat > 9 ? '9+' : naoLidosChat}</span></button>
      <button class="soc-subtab" type="button" role="tab" data-soc-tab="reviews" aria-selected="${aba === 'reviews'}">Reviews${totalRevs ? ` <span class="soc-subtab-cnt">${totalRevs}</span>` : ''}</button>
    </div>
  </div>`;

  let corpoAbaHTML = '';
  let ativoChatUid = null;
  if (aba === 'perfil') {
    if (!document.getElementById('amigoDlg')?.open) desligarChatAmigo();
    corpoAbaHTML = `
      <section class="glass soc-card soc-me-card">
        <div class="soc-cover-banner">
          ${meuBanner ? `<img src="${esc(meuBanner)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
          <button class="soc-code-pill soc-cover-code" type="button" data-soc-copiar="${esc(cod)}" title="Clique para copiar seu código de amigo"><span>Código</span><b>${esc(cod)}</b><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
          <div class="soc-cover-acts">
            ${podeAtivarPush ? '<button class="btn" type="button" data-soc-ativar-notif>Ativar alertas</button>' : ''}
            <button class="btn" type="button" data-soc-editar-perfil>Editar perfil</button>
          </div>
        </div>
        <div class="soc-me-body">
          <div class="soc-me-head">
            ${avatarHTML(nome, perfil.foto || fbUser.photoURL, 'xl')}
            <div class="soc-me-info">
              <div class="soc-me-name"><b>${esc(nome)}</b>${handle ? `<span class="soc-handle">@${esc(handle)}</span>` : ''}</div>
              ${perfil.bio ? `<p class="soc-bio">${esc(perfil.bio)}</p>` : '<p class="soc-bio">Adicione uma capa, Top 5 e bio no seu perfil.</p>'}
              <span class="soc-stats-line">${meuAnd.length} em andamento${perfil.socialVisivel === false ? ' · perfil privado' : ''}</span>
            </div>
          </div>
          <div class="soc-top5-head">
            <div class="soc-top5-bar">
              <div class="soc-sub-h"><span>Top 5 Favoritos</span></div>
              ${top5PillsHTML('data-soc-top5-cat', top5Cat)}
            </div>
            <div class="soc-sub-h"><button class="link" type="button" data-soc-editar-top5>Editar</button></div>
          </div>
          <div class="soc-top5">${top5SlotsHTML}</div>
        </div>
      </section>
      <div class="soc-filters">
        <h3 class="soc-req-title" style="margin:0">Minhas reviews (${minhasRevs.length})</h3>
        <button class="btn soc-toggle-add" type="button" data-soc-rev-novo aria-expanded="${socialState.revNovoAberto}">${socialState.revNovoAberto ? 'Fechar' : '+ Escrever review'}</button>
      </div>
      ${socialState.revNovoAberto ? `<section class="glass soc-add-panel">
        <div class="soc-card-h"><h3>Escolher mídia concluída para avaliar</h3></div>
        <input id="soc-rev-q" class="field" type="search" placeholder="Buscar mídia concluída…" value="${esc(socialState.revNovoQ)}">
        <div id="soc-rev-pick-list" class="soc-rev-pick-list"></div>
      </section>` : ''}
      ${minhasRevs.length
        ? `<div class="soc-revs">${minhasRevs.map((r, idx) => reviewCardHTML(r, idx, 'rev-add', false)).join('')}</div>`
        : `<div class="glass soc-card soc-empty"><b>Nenhuma review publicada ainda</b><p>Escreva sua opinião sobre mídias que você já concluiu para aparecer no seu perfil.</p><div class="keys-actions" style="justify-content:center;margin-top:6px"><div class="group"><button class="btn" type="button" data-soc-rev-novo>+ Escrever review</button></div></div></div>`}`;
  } else if (aba === 'chats') {
    if (!socialState.amigosUids.length) {
      if (!document.getElementById('amigoDlg')?.open) desligarChatAmigo();
      corpoAbaHTML = `<div class="glass soc-card soc-empty"><b>Adicione um amigo para começar a conversar</b><p>Seus chats e recomendações de mídia aparecem aqui em tempo real.</p><div class="keys-actions" style="justify-content:center;margin-top:6px"><div class="group"><button class="btn" type="button" data-soc-tab="amigos">Ir para Amigos</button></div></div></div>`;
    } else {
      if (!socialState.chatAtivoUid || !socialState.amigosUids.includes(socialState.chatAtivoUid)) {
        socialState.chatAtivoUid = amigosOrdenadosChat()[0] || socialState.amigosUids[0];
      }
      ativoChatUid = socialState.chatAtivoUid;
      const pAtivo = socialState.perfis.get(ativoChatUid) || {uid: ativoChatUid, nome: 'Amigo'};
      corpoAbaHTML = `<section class="glass soc-card soc-chats-shell${socialState.chatMobileAberto ? ' is-open' : ''}">
        <aside class="soc-chats-side" aria-label="Conversas">
          <div class="soc-chats-side-h"><span>Conversas</span><span class="soc-stats-line">${socialState.amigosUids.length}</span></div>
          <div id="soc-chat-list" class="soc-chats-list"></div>
        </aside>
        <div class="soc-chats-main">
          <div class="soc-chats-main-h">
            <div class="soc-chats-main-peer">
              <button class="btn soc-chat-back" type="button" data-soc-chat-back aria-label="Voltar para conversas">←</button>
              ${avatarHTML(pAtivo.nome, pAtivo.foto, 'sm')}
              <div style="min-width:0">
                <b>${esc(pAtivo.nome || 'Amigo')}</b>
                ${pAtivo.handle ? `<small>@${esc(pAtivo.handle)}</small>` : ''}
              </div>
            </div>
            <button class="link" type="button" data-soc-amigo="${esc(ativoChatUid)}" style="min-height:32px;padding:4px 10px;font-size:.76rem">Ver perfil</button>
          </div>
          <div id="soc-in-chat-msgs" class="soc-chat-msgs soc-chat-msgs-inline"></div>
          <div class="soc-chats-foot">
            <div id="soc-in-reply-bar" class="soc-reply-bar" hidden></div>
            <div id="soc-in-rec-sel" class="soc-rec-sel" hidden></div>
            <div id="soc-in-rec-pick" class="soc-rec-pick" hidden>
              <div class="soc-rec-tabs" role="group" aria-label="Tipo de recomendação">
                <button class="col-fpill" type="button" data-soc-rec-modo="midia" aria-pressed="${socialState.recPickModo !== 'colecao'}">Mídias</button>
                <button class="col-fpill" type="button" data-soc-rec-modo="colecao" aria-pressed="${socialState.recPickModo === 'colecao'}">Coleções</button>
              </div>
              <input id="soc-in-rec-q" class="field" type="search" placeholder="Buscar mídia do seu catálogo para recomendar…" value="${esc(socialState.recPickQ)}">
              <div id="soc-in-rec-pick-list" class="soc-rec-pick-list"></div>
            </div>
            <form id="soc-in-chat-form" class="soc-chat-bar">
              <button class="btn" type="button" data-soc-rec-toggle title="Recomendar mídia ou coleção">★ Recomendar</button>
              <input id="soc-in-chat-in" class="field" type="text" maxlength="500" placeholder="Escrever mensagem…" value="${esc(socialState.chatInput)}" autocomplete="off">
              <button class="btn" type="submit" style="border-color:color-mix(in srgb,var(--social) 55%,transparent)">Enviar</button>
            </form>
          </div>
        </div>
      </section>`;
    }
  } else if (aba === 'reviews') {
    if (!document.getElementById('amigoDlg')?.open) desligarChatAmigo();
    const revFiltradas = todasRevs.filter(r => {
      if (socialState.revFiltro !== 'todos' && r.c !== socialState.revFiltro) return false;
      if (socialState.revAutor === 'eu' && !r.souEu) return false;
      if (socialState.revAutor === 'amigos' && r.souEu) return false;
      return true;
    });
    socialState.revFeed = revFiltradas.slice(0, 60);
    corpoAbaHTML = `
      <div class="soc-filters">
        <div class="col-fpills" role="group" aria-label="Filtrar reviews por categoria">
          ${[['todos','Todas'],['jogo','Jogos'],['audiovisual','Audiovisual'],['livro','Leitura']].map(([k, l]) =>
            `<button class="col-fpill" type="button" data-soc-rev-filtro="${k}" aria-pressed="${socialState.revFiltro === k}">${l}</button>`
          ).join('')}
        </div>
        <div class="soc-filters-right">
          <div class="col-fpills" role="group" aria-label="Filtrar autor da review">
            ${[['todos','Todos'],['eu','Minhas'],['amigos','Amigos']].map(([k, l]) =>
              `<button class="col-fpill" type="button" data-soc-rev-autor="${k}" aria-pressed="${socialState.revAutor === k}">${l}</button>`
            ).join('')}
          </div>
          <button class="btn soc-toggle-add" type="button" data-soc-rev-novo aria-expanded="${socialState.revNovoAberto}">${socialState.revNovoAberto ? 'Fechar' : '+ Escrever review'}</button>
        </div>
      </div>
      ${socialState.revNovoAberto ? `<section class="glass soc-add-panel">
        <div class="soc-card-h"><h3>Escolher mídia concluída para avaliar</h3></div>
        <input id="soc-rev-q" class="field" type="search" placeholder="Buscar mídia concluída…" value="${esc(socialState.revNovoQ)}">
        <div id="soc-rev-pick-list" class="soc-rev-pick-list"></div>
      </section>` : ''}
      ${socialState.revFeed.length
        ? `<div class="soc-revs">${socialState.revFeed.map((r, idx) => reviewCardHTML(r, idx, 'rev-add', true)).join('')}</div>`
        : `<div class="glass soc-card soc-empty"><b>Nenhuma review para este filtro</b><p>Publique suas impressões sobre mídias concluídas ou veja as reviews dos seus amigos aqui.</p><div class="keys-actions" style="justify-content:center;margin-top:6px"><div class="group"><button class="btn" type="button" data-soc-rev-novo>+ Escrever review</button></div></div></div>`}`;
  } else {
    if (!document.getElementById('amigoDlg')?.open) desligarChatAmigo();
    const reqRecHTML = socialState.pedidosRecebidos.map(r => {
      const p = socialState.perfis.get(r.de);
      const n = p?.nome || 'Novo pedido';
      const sub = p?.handle ? '@' + p.handle : (p?.codigo || 'Quer te adicionar');
      return `<div class="soc-req">
        <div class="soc-req-main">${avatarHTML(n, p?.foto, 'sm')}<div class="soc-req-txt"><b>${esc(n)}</b><small>${esc(sub)}</small></div></div>
        <div class="soc-req-actions">
          <button class="btn" type="button" data-soc-aceitar="${esc(r.id)}" style="border-color:color-mix(in srgb,var(--jogo) 55%,transparent)">Aceitar</button>
          <button class="link" type="button" data-soc-recusar="${esc(r.id)}">Recusar</button>
        </div>
      </div>`;
    }).join('');
    const reqEnvHTML = socialState.pedidosEnviados.map(r => {
      const p = socialState.perfis.get(r.para);
      const n = p?.nome || 'Aguardando resposta';
      const sub = p?.handle ? '@' + p.handle : (p?.codigo || 'Pedido enviado');
      return `<div class="soc-req">
        <div class="soc-req-main">${avatarHTML(n, p?.foto, 'sm')}<div class="soc-req-txt"><b>${esc(n)}</b><small>${esc(sub)}</small></div></div>
        <div class="soc-req-actions"><button class="link" type="button" data-soc-cancelar="${esc(r.id)}">Cancelar</button></div>
      </div>`;
    }).join('');
    const amigosCards = socialState.amigosUids.map(uid => {
      const p = socialState.perfis.get(uid) || {uid, nome: 'Carregando…', emAndamento: [], stats: {}};
      let itens = p.visivel === false ? [] : (Array.isArray(p.emAndamento) ? p.emAndamento : []);
      if (socialState.filtro !== 'todos') itens = itens.filter(it => it.c === socialState.filtro);
      const est = p.stats || {};
      const subInfo = [p.handle ? '@' + p.handle : '', est.concl != null ? `${Number(est.concl) || 0} concl.` : '', est.media && est.media !== '—' ? `★ ${est.media}` : ''].filter(Boolean).join(' · ');
      const corpo = p.visivel === false
        ? '<p class="soc-now-empty">Atividades privadas.</p>'
        : (itens.length
            ? `<div class="soc-now">${itens.slice(0, 4).map(it => itemSocialHTML(it)).join('')}${itens.length > 4 ? `<small class="soc-stats-line">+${itens.length - 4} em andamento · toque para ver</small>` : ''}</div>`
            : `<p class="soc-now-empty">${socialState.filtro === 'todos' ? 'Nada em andamento no momento.' : 'Nada dessa categoria em andamento.'}</p>`);
      const chatDoc = socialState.chats.get(chatIdDe(fbUser.uid, uid));
      const naoLida = chatTemNaoLida(uid);
      const ultimaTxt = chatDoc?.ultimoTxt ? ((chatDoc.ultimoDe === fbUser.uid ? 'Você: ' : '') + chatDoc.ultimoTxt) : 'Enviar mensagem ou recomendação';
      return `<article class="soc-friend-card">
        <button class="soc-f-head" type="button" data-soc-amigo="${esc(uid)}" aria-label="Ver perfil de ${esc(p.nome || 'amigo')}">
          ${avatarHTML(p.nome, p.foto, 'sm')}
          <span class="soc-f-meta"><b>${esc(p.nome || 'Amigo')}</b><small>${esc(subInfo || 'Ver perfil completo')}</small></span>
        </button>
        ${corpo}
        <div class="soc-f-acts">
          <span class="soc-last-msg">${esc(ultimaTxt)}</span>
          <button class="btn soc-chat-btn" type="button" data-soc-chat="${esc(uid)}">Chat${naoLida ? '<span class="soc-unread-dot" aria-label="Nova mensagem"></span>' : ''}</button>
        </div>
      </article>`;
    }).join('');
    const addForcado = !socialState.amigosUids.length || socialState.pedidosRecebidos.length > 0 || socialState.pedidosEnviados.length > 0 || !!socialState.msgAdd;
    const mostrarAdd = socialState.addAberto || addForcado;
    corpoAbaHTML = `
      <div class="soc-filters">
        <div class="col-fpills" role="group" aria-label="Filtrar atividades dos amigos">
          ${[['todos','Tudo'],['jogo','Jogando'],['audiovisual','Assistindo'],['livro','Lendo']].map(([k, l]) =>
            `<button class="col-fpill" type="button" data-soc-filtro="${k}" aria-pressed="${socialState.filtro === k}">${l}</button>`
          ).join('')}
        </div>
        <div class="soc-filters-right">
          <span class="soc-stats-line">${socialState.amigosUids.length} ${socialState.amigosUids.length === 1 ? 'amigo' : 'amigos'}</span>
          ${!addForcado ? `<button class="btn soc-toggle-add" type="button" data-soc-toggle-add aria-expanded="${mostrarAdd}">${mostrarAdd ? 'Fechar' : '+ Adicionar amigo'}</button>` : ''}
        </div>
      </div>

      ${mostrarAdd ? `<section class="glass soc-add-panel">
        <div class="soc-card-h"><h3>Adicionar amigo</h3></div>
        <form id="soc-add-form" class="soc-add-row">
          <label class="sr" for="soc-add-in">Código ou @apelido do amigo</label>
          <input id="soc-add-in" class="field" type="text" placeholder="Código (ex.: K9P4X2) ou @apelido…" value="${esc(socialState.addInput)}">
          <button class="btn" type="submit" style="border-color:color-mix(in srgb,var(--social) 55%,transparent)">Adicionar</button>
        </form>
        ${socialState.msgAdd ? `<p class="soc-msg${socialState.msgAddErr ? ' err' : ''}">${esc(socialState.msgAdd)}</p>` : ''}
        ${reqRecHTML ? `<p class="soc-req-title">Pedidos recebidos (${socialState.pedidosRecebidos.length})</p><div class="soc-reqs">${reqRecHTML}</div>` : ''}
        ${reqEnvHTML ? `<p class="soc-req-title">Pedidos enviados (${socialState.pedidosEnviados.length})</p><div class="soc-reqs">${reqEnvHTML}</div>` : ''}
      </section>` : ''}

      ${socialState.amigosUids.length
        ? `<div class="soc-friends">${amigosCards}</div>`
        : `<div class="glass soc-card soc-empty"><b>Nenhum amigo adicionado ainda</b><p>Compartilhe seu código <b>${esc(cod)}</b> com seus amigos ou digite o código / @apelido deles acima.</p></div>`}`;
  }

  el.innerHTML = `<div class="social-view">
    ${bannerRegra}
    ${subtabsHTML}
    ${corpoAbaHTML}
  </div>`;

  const addIn = document.getElementById('soc-add-in');
  if (addIn) {
    addIn.addEventListener('input', () => { socialState.addInput = addIn.value; });
    if (focadoAdd) { addIn.focus(); addIn.setSelectionRange(addIn.value.length, addIn.value.length); }
  }
  const addForm = document.getElementById('soc-add-form');
  if (addForm) addForm.addEventListener('submit', e => { e.preventDefault(); enviarPedidoAmigo(addIn?.value); });

  if (aba === 'chats' && ativoChatUid) {
    renderChatListaInline();
    vincularFormChat('soc-in-chat-form', 'soc-in-chat-in', 'soc-in-rec-q', ativoChatUid);
    if (!window.matchMedia('(max-width:760px)').matches || socialState.chatMobileAberto) {
      if (!document.getElementById('amigoDlg')?.open) {
        ligarChatAmigo(ativoChatUid);
        renderChatMsgs();
      }
    } else if (!document.getElementById('amigoDlg')?.open) {
      desligarChatAmigo();
    }
    renderChatReplyBar();
    renderRecPick();
  }
  if ((aba === 'reviews' || aba === 'perfil') && socialState.revNovoAberto) {
    renderRevPickList();
    const rq = document.getElementById('soc-rev-q');
    if (rq) rq.addEventListener('input', () => { socialState.revNovoQ = rq.value; renderRevPickList(); });
  }
}
function tratarAcaoComumSocial(e){
  const abrirEl = e.target.closest('[data-soc-abrir-midia]');
  if (abrirEl) {
    const amDlg = document.getElementById('amigoDlg');
    if (amDlg?.open) fecharDialogo(amDlg);
    abrir(abrirEl.dataset.socAbrirMidia);
    return true;
  }
  const likeEl = e.target.closest('[data-soc-rev-like]');
  if (likeEl) {
    const raw = likeEl.dataset.socRevLike || '';
    const sep = raw.indexOf('|');
    if (sep > 0) alternarCurtidaReview(raw.slice(0, sep), raw.slice(sep + 1));
    return true;
  }
  return false;
}
function tratarAcaoChatSocial(e, outroUid, focusId, qId){
  if (e.target.closest('[data-soc-rec-toggle]')) {
    socialState.recPickAberto = !socialState.recPickAberto;
    renderRecPick();
    if (socialState.recPickAberto) document.getElementById(qId)?.focus();
    return true;
  }
  const modoBtn = e.target.closest('[data-soc-rec-modo]');
  if (modoBtn) {
    socialState.recPickModo = modoBtn.dataset.socRecModo === 'colecao' ? 'colecao' : 'midia';
    socialState.recPickQ = '';
    const qIn = document.getElementById(qId);
    if (qIn) qIn.value = '';
    renderRecPick();
    document.getElementById(qId)?.focus();
    return true;
  }
  if (e.target.closest('[data-soc-rec-clear]')) {
    socialState.recPickKey = null;
    socialState.recPickColId = null;
    renderRecPick();
    return true;
  }
  const pickOpt = e.target.closest('[data-soc-rec-pick-key]');
  if (pickOpt) {
    socialState.recPickKey = pickOpt.dataset.socRecPickKey;
    socialState.recPickColId = null;
    socialState.recPickAberto = false;
    renderRecPick();
    document.getElementById(focusId)?.focus();
    return true;
  }
  const pickCol = e.target.closest('[data-soc-rec-pick-col]');
  if (pickCol) {
    socialState.recPickColId = pickCol.dataset.socRecPickCol;
    socialState.recPickKey = null;
    socialState.recPickAberto = false;
    renderRecPick();
    document.getElementById(focusId)?.focus();
    return true;
  }
  const chatAdd = e.target.closest('[data-soc-chat-add]');
  if (chatAdd) {
    const m = socialState.chatMsgs[Number(chatAdd.dataset.socChatAdd)];
    if (m && m.midia) adicionarMidiaDeAmigo(m.midia);
    return true;
  }
  const colAdd = e.target.closest('[data-soc-chat-add-col]');
  if (colAdd) {
    const m = socialState.chatMsgs[Number(colAdd.dataset.socChatAddCol)];
    if (m && m.col) importarColecaoDeAmigo(m.col);
    return true;
  }
  const reactBtn = e.target.closest('[data-soc-chat-react]');
  if (reactBtn && outroUid) {
    document.querySelectorAll('.soc-msg-row.is-tools-open').forEach(r => r.classList.remove('is-tools-open'));
    reagirMensagemChat(outroUid, reactBtn.dataset.socChatReact, reactBtn.dataset.emoji);
    return true;
  }
  const replyBtn = e.target.closest('[data-soc-chat-reply]');
  if (replyBtn) {
    document.querySelectorAll('.soc-msg-row.is-tools-open').forEach(r => r.classList.remove('is-tools-open'));
    const m = socialState.chatMsgs[Number(replyBtn.dataset.socChatReply)];
    if (m) {
      const resumo = m.tipo === 'col' && m.col
        ? `🗂️ ${m.col.nome}${m.texto ? ' — ' + m.texto : ''}`
        : (m.tipo === 'rec' && m.midia ? `★ ${m.midia.t}${m.texto ? ' — ' + m.texto : ''}` : m.texto);
      const nomeAutor = m.de === fbUser?.uid ? 'Você' : (socialState.perfis.get(outroUid)?.nome || 'Amigo');
      socialState.chatReply = {id: m.id || '', de: m.de || '', nome: nomeAutor, texto: String(resumo || '').slice(0, 120)};
      renderChatReplyBar();
      document.getElementById(focusId)?.focus();
    }
    return true;
  }
  if (e.target.closest('[data-soc-reply-clear]')) {
    socialState.chatReply = null;
    renderChatReplyBar();
    return true;
  }
  return false;
}
function socialClique(e){
  if (e.target.closest('[data-soc-entrar]')) {
    if (fbAuth) document.getElementById('fb-entrar')?.click();
    else toast('Firebase não configurado.');
    return true;
  }
  if (e.target.closest('[data-soc-ativar-notif]')) { solicitarPermissaoNotif(); return true; }
  if (e.target.closest('[data-soc-editar-perfil]')) { abrirPerfilDlg(false); return true; }
  const top5CatBtn = e.target.closest('[data-soc-top5-cat]');
  if (top5CatBtn) { socialState.top5Cat = top5CatBtn.dataset.socTop5Cat; renderSocial(); return true; }
  if (e.target.closest('[data-soc-editar-top5]')) { abrirPerfilDlg(true, socialState.top5Cat); return true; }
  if (tratarAcaoComumSocial(e)) return true;
  if (socialState.aba === 'chats' && tratarAcaoChatSocial(e, socialState.chatAtivoUid, 'soc-in-chat-in', 'soc-in-rec-q')) return true;
  const tabEl = e.target.closest('[data-soc-tab]');
  if (tabEl) {
    socialState.aba = tabEl.dataset.socTab;
    socialState.chatMobileAberto = false;
    socialState.chatReply = null;
    socialState.recPickAberto = false;
    socialState.recPickColId = null;
    socialState.recPickKey = null;
    socialState.revNovoAberto = false;
    renderSocial();
    return true;
  }
  const chatSel = e.target.closest('[data-soc-chat-sel]');
  if (chatSel) {
    if (socialState.chatAtivoUid !== chatSel.dataset.socChatSel) socialState.chatReply = null;
    socialState.chatAtivoUid = chatSel.dataset.socChatSel;
    socialState.chatMobileAberto = true;
    socialState.recPickAberto = false;
    socialState.recPickColId = null;
    socialState.recPickKey = null;
    renderSocial();
    document.getElementById('soc-in-chat-in')?.focus();
    return true;
  }
  if (e.target.closest('[data-soc-chat-back]')) {
    socialState.chatMobileAberto = false;
    socialState.chatReply = null;
    desligarChatAmigo();
    renderSocial();
    return true;
  }
  const revFiltro = e.target.closest('[data-soc-rev-filtro]');
  if (revFiltro) { socialState.revFiltro = revFiltro.dataset.socRevFiltro; renderSocial(); return true; }
  const revAutor = e.target.closest('[data-soc-rev-autor]');
  if (revAutor) { socialState.revAutor = revAutor.dataset.socRevAutor; renderSocial(); return true; }
  if (e.target.closest('[data-soc-rev-novo]')) {
    socialState.revNovoAberto = !socialState.revNovoAberto;
    renderSocial();
    if (socialState.revNovoAberto) document.getElementById('soc-rev-q')?.focus();
    return true;
  }
  const revPick = e.target.closest('[data-soc-rev-pick]');
  if (revPick) {
    socialState.revNovoAberto = false;
    abrirAnaliseDlg(revPick.dataset.socRevPick);
    return true;
  }
  if (e.target.closest('[data-soc-toggle-add]')) {
    socialState.addAberto = !socialState.addAberto;
    renderSocial();
    if (socialState.addAberto) document.getElementById('soc-add-in')?.focus();
    return true;
  }
  const t5Open = e.target.closest('[data-soc-top5-open]');
  if (t5Open) { abrir(t5Open.dataset.socTop5Open); return true; }
  const revEdit = e.target.closest('[data-soc-rev-edit]');
  if (revEdit) { abrirAnaliseDlg(revEdit.dataset.socRevEdit); return true; }
  const revAdd = e.target.closest('[data-soc-rev-add-rev]');
  if (revAdd) { adicionarMidiaDeAmigo(socialState.revFeed[Number(revAdd.dataset.socRevAddRev)]); return true; }
  const cp = e.target.closest('[data-soc-copiar]');
  if (cp) {
    const val = cp.dataset.socCopiar;
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(val).then(() => toast('Código copiado!'), () => toast('Código: ' + val));
    else toast('Código: ' + val);
    return true;
  }
  if (e.target.closest('[data-soc-copiar-regra]')) {
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(SOCIAL_REGRA_FIRESTORE).then(() => toast('Regras copiadas!'), () => toast('Copie o bloco acima.'));
    return true;
  }
  if (e.target.closest('[data-soc-tentar]')) {
    if (fbUser) ligarSocial(fbUser.uid);
    return true;
  }
  const ac = e.target.closest('[data-soc-aceitar]');
  if (ac) { aceitarPedidoAmigo(ac.dataset.socAceitar); return true; }
  const rc = e.target.closest('[data-soc-recusar]');
  if (rc) { removerPedidoAmigo(rc.dataset.socRecusar, 'Pedido recusado.'); return true; }
  const cn = e.target.closest('[data-soc-cancelar]');
  if (cn) { removerPedidoAmigo(cn.dataset.socCancelar, 'Pedido cancelado.'); return true; }
  const fl = e.target.closest('[data-soc-filtro]');
  if (fl) { socialState.filtro = fl.dataset.socFiltro; renderSocial(); return true; }
  const ch = e.target.closest('[data-soc-chat]');
  if (ch) { abrirChatInline(ch.dataset.socChat); return true; }
  const am = e.target.closest('[data-soc-amigo]');
  if (am) { abrirAmigoDlg(am.dataset.socAmigo, 'perfil'); return true; }
  return false;
}
function abrirRecDlg(key){
  const it = ITEMS.find(x => x.key === key);
  if (!it) return;
  const dlg = document.getElementById('recDlg');
  socialState.recMidiaKey = key;
  const msgEl = document.getElementById('rec-msg');
  if (msgEl) msgEl.value = '';
  const midiaEl = document.getElementById('rec-midia');
  if (midiaEl) {
    midiaEl.innerHTML = itemSocialHTML({t: it.t, c: it.c, tipo: tipoOf(it), s: atual(it), n: it.n ?? null, capa: capaDe(it) || ''});
  }
  const listEl = document.getElementById('rec-amigos');
  if (listEl) {
    listEl.innerHTML = socialState.amigosUids.length
      ? socialState.amigosUids.map(uid => {
          const p = socialState.perfis.get(uid) || {uid, nome: 'Amigo'};
          return `<div class="rec-amigo-row">
            <div class="soc-req-main">${avatarHTML(p.nome, p.foto, 'sm')}<div class="soc-req-txt"><b>${esc(p.nome || 'Amigo')}</b>${p.handle ? `<small>@${esc(p.handle)}</small>` : ''}</div></div>
            <button class="btn" type="button" data-rec-enviar="${esc(uid)}" style="border-color:color-mix(in srgb,var(--social) 55%,transparent)">Enviar</button>
          </div>`;
        }).join('')
      : '<p class="soc-now-empty">Adicione amigos no Social primeiro para recomendar mídias.</p>';
  }
  if (!dlg.open) dlg.showModal();
}
function iniciarSocial(){
  document.getElementById('socialBtn')?.addEventListener('click', () => {
    if (!socialAtivo()) return;
    salvarVista();
    aplicarVistaCat(st.cat === 'social' ? (ultimaCatCatalogo || 'jogo') : 'social');
    render();
  });
  atualizarBotaoSocial();
  const pfDlg = document.getElementById('perfilDlg');
  pfDlg?.querySelectorAll('[data-fechar-perfil]').forEach(b => b.addEventListener('click', () => fecharDialogo(pfDlg)));
  pfDlg?.addEventListener('click', e => {
    if (e.target.closest('[data-pf-banner-pick]')) {
      socialState.pfBannerBoxAberto = !socialState.pfBannerBoxAberto;
      renderPerfilBannerGrid();
      if (socialState.pfBannerBoxAberto) document.getElementById('pf-banner-q')?.focus();
      return;
    }
    const bUrl = e.target.closest('[data-pf-banner-url]');
    if (bUrl) {
      document.getElementById('pf-banner').value = bUrl.dataset.pfBannerUrl;
      socialState.pfBannerBoxAberto = false;
      renderPerfilBannerGrid();
      return;
    }
    const catT5 = e.target.closest('[data-pf-top5-cat]');
    if (catT5) {
      socialState.pfTop5Cat = catT5.dataset.pfTop5Cat;
      socialState.pfTop5Q = '';
      const qIn = document.getElementById('pf-top5-q'); if (qIn) qIn.value = '';
      renderPerfilTop5Editor();
      return;
    }
    const rmT5 = e.target.closest('[data-pf-top5-rm]');
    if (rmT5) {
      const cat = socialState.pfTop5Cat || 'todos';
      socialState.pfTop5Edit[cat] = (socialState.pfTop5Edit[cat] || []).filter(k => k !== rmT5.dataset.pfTop5Rm);
      renderPerfilTop5Editor();
      return;
    }
    const addT5 = e.target.closest('[data-pf-top5-add]');
    if (addT5) {
      const cat = socialState.pfTop5Cat || 'todos';
      if (!Array.isArray(socialState.pfTop5Edit[cat])) socialState.pfTop5Edit[cat] = [];
      const k = addT5.dataset.pfTop5Add;
      if (socialState.pfTop5Edit[cat].length < 5 && !socialState.pfTop5Edit[cat].includes(k)) {
        socialState.pfTop5Edit[cat].push(k);
        socialState.pfTop5Q = '';
        const qIn = document.getElementById('pf-top5-q'); if (qIn) qIn.value = '';
        renderPerfilTop5Editor();
      }
    }
  });
  document.getElementById('pf-banner-q')?.addEventListener('input', e => {
    socialState.pfBannerQ = e.target.value;
    renderPerfilBannerGrid();
  });
  const pfTop5QEl = document.getElementById('pf-top5-q');
  pfTop5QEl?.addEventListener('input', e => { socialState.pfTop5Q = e.target.value; renderPerfilTop5Editor(); });
  pfTop5QEl?.addEventListener('focus', () => renderPerfilTop5Editor());
  document.getElementById('perfilForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('pf-erro');
    errEl.textContent = '';
    const nome = document.getElementById('pf-nome').value.trim();
    const handleRaw = document.getElementById('pf-handle').value.trim();
    const handle = normalizarHandle(handleRaw);
    const bio = document.getElementById('pf-bio').value.trim().slice(0, 160);
    const foto = document.getElementById('pf-foto').value.trim();
    const banner = document.getElementById('pf-banner').value.trim();
    const visivel = document.getElementById('pf-visivel').checked;
    if (!nome) return errEl.textContent = 'Informe um nome exibido.';
    if (handleRaw && handle.length < 3) return errEl.textContent = 'Use pelo menos 3 letras ou números no @apelido.';
    if (foto && !/^https?:\/\//i.test(foto)) return errEl.textContent = 'A URL da foto deve começar com https://';
    if (banner && !/^https?:\/\//i.test(banner)) return errEl.textContent = 'A URL da capa de fundo deve começar com https://';
    if (handle && fbDb && fbUser && !socialState.erroRegra) {
      try {
        const dup = await fbDb.collection('perfis').where('handle', '==', handle).limit(2).get();
        if (dup.docs.some(d => d.id !== fbUser.uid)) {
          return errEl.textContent = `O @${handle} já está em uso.`;
        }
      } catch(e){}
    }
    perfil.nome = nome;
    perfil.handle = handle;
    perfil.bio = bio;
    perfil.foto = foto;
    perfil.banner = banner;
    perfil.top5PorCat = {};
    TOP5_CATS.forEach(([k]) => {
      perfil.top5PorCat[k] = Array.isArray(socialState.pfTop5Edit[k]) ? [...socialState.pfTop5Edit[k]].slice(0, 5) : [];
    });
    perfil.top5 = [...perfil.top5PorCat.todos];
    perfil.socialVisivel = visivel;
    gravarJSON(PERFIL_KEY, perfil);
    atualizarBotaoSocial();
    fecharDialogo(pfDlg);
    await publicarPerfilSocial();
    if (st.cat === 'social') renderSocial();
    toast('Perfil atualizado.');
  });
  const anDlg = document.getElementById('analiseDlg');
  anDlg?.querySelectorAll('[data-fechar-analise]').forEach(b => b.addEventListener('click', () => fecharDialogo(anDlg)));
  const anTxt = document.getElementById('an-texto');
  anTxt?.addEventListener('input', () => {
    const cnt = document.getElementById('an-cnt');
    if (cnt) cnt.textContent = `${anTxt.value.length}/600`;
  });
  document.getElementById('analiseForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const key = socialState.analiseKey;
    const it = ITEMS.find(x => x.key === key);
    const errEl = document.getElementById('an-erro');
    errEl.textContent = '';
    const texto = anTxt?.value.trim() || '';
    if (!it) return fecharDialogo(anDlg);
    if (!texto) return errEl.textContent = 'Escreva sua opinião antes de publicar.';
    if (!perfil.analises || typeof perfil.analises !== 'object') perfil.analises = {};
    perfil.analises[key] = {
      t: it.t, c: it.c, tipo: tipoOf(it), n: it.n ?? null, capa: capaDe(it) || '',
      texto: texto.slice(0, 600),
      spoiler: !!document.getElementById('an-spoiler')?.checked,
      atualizadoEm: Date.now()
    };
    gravarJSON(PERFIL_KEY, perfil);
    fecharDialogo(anDlg);
    if (modalAberto() && modalKey === key) preencherSheet(key);
    if (st.cat === 'social') renderSocial();
    await publicarPerfilSocial();
    toast('Review publicada!');
  });
  document.getElementById('an-apagar')?.addEventListener('click', async () => {
    const key = socialState.analiseKey;
    if (!key || !perfil.analises?.[key]) return;
    delete perfil.analises[key];
    gravarJSON(PERFIL_KEY, perfil);
    fecharDialogo(anDlg);
    if (modalAberto() && modalKey === key) preencherSheet(key);
    if (st.cat === 'social') renderSocial();
    await publicarPerfilSocial();
    toast('Review removida.');
  });
  const amDlg = document.getElementById('amigoDlg');
  amDlg?.querySelector('[data-fechar-amigo]')?.addEventListener('click', () => {
    socialState.confirmarRemocao = null;
    fecharDialogo(amDlg);
  });
  amDlg?.addEventListener('close', () => {
    desligarChatAmigo();
    socialState.amigoAberto = null;
    socialState.recPickAberto = false;
    socialState.recPickColId = null;
    socialState.recPickKey = null;
    socialState.chatReply = null;
    socialState.confirmarRemocao = null;
    if (st.cat === 'social' && socialState.aba === 'chats' && socialState.chatAtivoUid
        && (!window.matchMedia('(max-width:760px)').matches || socialState.chatMobileAberto)) {
      ligarChatAmigo(socialState.chatAtivoUid);
    }
  });
  document.getElementById('amigo-body')?.addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-soc-dlg-tab]');
    if (tabBtn && socialState.amigoAberto) {
      abrirAmigoDlg(socialState.amigoAberto, tabBtn.dataset.socDlgTab);
      return;
    }
    const amTop5CatBtn = e.target.closest('[data-soc-amigo-top5-cat]');
    if (amTop5CatBtn && socialState.amigoAberto) {
      socialState.amigoTop5Cat = amTop5CatBtn.dataset.socAmigoTop5Cat;
      abrirAmigoDlg(socialState.amigoAberto, 'perfil');
      return;
    }
    if (tratarAcaoComumSocial(e)) return;
    if (tratarAcaoChatSocial(e, socialState.amigoAberto, 'soc-chat-in', 'soc-rec-q')) return;
    if (e.target.closest('[data-soc-copiar-regra]')) {
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(SOCIAL_REGRA_FIRESTORE).then(() => toast('Regras copiadas!'), () => toast('Copie as regras na aba Social.'));
      return;
    }
    const revAdd = e.target.closest('[data-soc-amigo-add-rev]');
    if (revAdd) {
      adicionarMidiaDeAmigo(socialState.amigoAnals[Number(revAdd.dataset.socAmigoAddRev)]);
      return;
    }
    const altaAdd = e.target.closest('[data-soc-alta-add]');
    if (altaAdd) {
      adicionarMidiaDeAmigo(socialState.amigoAlta[Number(altaAdd.dataset.socAltaAdd)]);
      return;
    }
    const top5Add = e.target.closest('[data-soc-top5-add]');
    if (top5Add) {
      adicionarMidiaDeAmigo(socialState.amigoTop5[Number(top5Add.dataset.socTop5Add)]);
      return;
    }
    const addBtn = e.target.closest('[data-soc-add-idx]');
    if (addBtn) {
      const idx = Number(addBtn.dataset.socAddIdx);
      adicionarMidiaDeAmigo(socialState.amigoItens[idx]);
      return;
    }
    const remBtn = e.target.closest('[data-soc-remover]');
    if (remBtn) {
      const uid = remBtn.dataset.socRemover;
      if (socialState.confirmarRemocao !== uid) {
        socialState.confirmarRemocao = uid;
        remBtn.textContent = 'Confirmar remoção?';
        return;
      }
      removerAmigo(uid);
    }
  });
  const onSpoilerChange = e => {
    const inp = e.target.closest('input[data-soc-rev-spoiler]');
    if (!inp) return;
    const txt = inp.closest('.soc-rev-card')?.querySelector('.soc-rev-txt');
    const lbl = inp.closest('.soc-sp-switch')?.querySelector('span');
    if (txt) txt.classList.toggle('is-open', inp.checked);
    if (lbl) lbl.textContent = inp.checked ? 'Visível' : 'Oculto';
  };
  document.getElementById('grid')?.addEventListener('change', onSpoilerChange);
  document.getElementById('amigo-body')?.addEventListener('change', onSpoilerChange);
  const fecharToolsMsgs = () => document.querySelectorAll('.soc-msg-row.is-tools-open').forEach(r => r.classList.remove('is-tools-open'));
  const vincularSegurarMsg = el => {
    if (!el) return;
    let timer = 0, startX = 0, startY = 0;
    const cancelar = () => { clearTimeout(timer); timer = 0; };
    el.addEventListener('pointerdown', e => {
      if (e.button && e.button !== 0) return;
      if (e.target.closest('.soc-msg-tools, .soc-msg-reacs, button')) return;
      const row = e.target.closest('.soc-msg-row');
      if (!row) return;
      startX = e.clientX;
      startY = e.clientY;
      cancelar();
      timer = setTimeout(() => {
        timer = 0;
        fecharToolsMsgs();
        row.classList.add('is-tools-open');
        if (navigator.vibrate) try { navigator.vibrate(15); } catch(err){}
      }, 380);
    }, {passive: true});
    el.addEventListener('pointermove', e => {
      if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancelar();
    }, {passive: true});
    el.addEventListener('pointerup', cancelar);
    el.addEventListener('pointercancel', cancelar);
    el.addEventListener('pointerleave', cancelar);
    el.addEventListener('contextmenu', e => {
      if (e.target.closest('.soc-msg-row')) e.preventDefault();
    });
  };
  vincularSegurarMsg(document.getElementById('grid'));
  vincularSegurarMsg(document.getElementById('amigo-body'));
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.soc-msg-row.is-tools-open')) fecharToolsMsgs();
  });
  const recDlg = document.getElementById('recDlg');
  recDlg?.querySelector('[data-fechar-rec]')?.addEventListener('click', () => fecharDialogo(recDlg));
  document.getElementById('rec-amigos')?.addEventListener('click', async e => {
    const b = e.target.closest('[data-rec-enviar]');
    if (!b || b.disabled) return;
    const it = ITEMS.find(x => x.key === socialState.recMidiaKey);
    if (!it) return;
    b.disabled = true;
    b.textContent = 'Enviando…';
    try {
      const nota = document.getElementById('rec-msg')?.value.trim() || '';
      await enviarMensagemChat(b.dataset.recEnviar, {
        tipo: 'rec',
        texto: nota,
        midia: {t: it.t, c: it.c, tipo: tipoOf(it), s: atual(it), n: it.n ?? null, capa: capaDe(it) || ''}
      });
      b.textContent = 'Enviado ✓';
      toast('Recomendação enviada!');
    } catch (err) {
      b.disabled = false;
      b.textContent = 'Enviar';
      toast('Erro ao enviar. Confira as regras do Firestore.');
    }
  });
}

function iniciarVoltarTopo(){
  const btn = document.getElementById('voltarTopo');
  const fab = document.getElementById('fabNovo');
  if (!btn && !fab) return;
  let raf = 0;
  const atualizar = () => {
    raf = 0;
    const on = window.scrollY > 420;
    if (btn) btn.classList.toggle('on', on);
    if (fab) fab.classList.toggle('on', on);
  };
  window.addEventListener('scroll', () => {
    if (!raf) raf = requestAnimationFrame(atualizar);
  }, {passive: true});
  if (btn) btn.addEventListener('click', () => window.scrollTo({top: 0, behavior: 'smooth'}));
  if (fab) fab.addEventListener('click', abrirNovo);
  atualizar();
}

function iniciarCodigoSecreto(){
  const ring = document.querySelector('#hero .ring');
  const dlg = document.getElementById('codigoDlg');
  const form = document.getElementById('codigoForm');
  const inp = document.getElementById('codigoInp');
  const errEl = document.getElementById('codigoErro');
  if (!ring || !dlg || !form || !inp) return;
  let timer = 0, startPt = null;
  const cancelar = () => { clearTimeout(timer); timer = 0; startPt = null; };
  const abrirCodigo = () => {
    cancelar();
    inp.value = '';
    if (errEl) errEl.textContent = '';
    if (navigator.vibrate) try { navigator.vibrate(25); } catch {}
    if (!dlg.open) dlg.showModal();
    setTimeout(() => inp.focus(), 60);
  };
  ring.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;
    cancelar();
    startPt = {x: e.clientX, y: e.clientY};
    timer = setTimeout(abrirCodigo, 10000);
  });
  ring.addEventListener('pointermove', e => {
    if (!timer || !startPt) return;
    if (Math.hypot(e.clientX - startPt.x, e.clientY - startPt.y) > 16) cancelar();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => ring.addEventListener(ev, cancelar));
  ring.addEventListener('contextmenu', e => { if (timer) e.preventDefault(); });
  dlg.querySelector('[data-fechar-codigo]')?.addEventListener('click', () => fecharDialogo(dlg));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const cod = inp.value.trim().toLowerCase();
    if (cod === 'socialenable') {
      prefs.socialAtivo = true;
      gravarJSON(PREFS_KEY, prefs);
      if (fbUser && typeof ligarSocial === 'function') ligarSocial(fbUser.uid);
      atualizarBotaoSocial();
      render();
      fecharDialogo(dlg);
      toast('Modo Social ativado.');
    } else if (cod === 'socialdisable') {
      prefs.socialAtivo = false;
      gravarJSON(PREFS_KEY, prefs);
      if (typeof desligarSocial === 'function') desligarSocial();
      fecharMsgAlert();
      if (st.cat === 'social') aplicarVistaCat(ultimaCatCatalogo || 'jogo');
      atualizarBotaoSocial();
      render();
      fecharDialogo(dlg);
      toast('Modo Social desativado.');
    } else {
      if (errEl) errEl.textContent = 'Código inválido.';
      inp.focus();
      inp.select();
    }
  });
}

function listaNavegacaoModal(){
  if (typeof keysNavegacaoModal === 'function') return keysNavegacaoModal();
  const vis = [...new Set([...document.querySelectorAll('#grid .card[data-k]')].map(el => el.dataset.k).filter(Boolean))];
  if (vis.length) return vis;
  return lista().map(x => x.key);
}
function iniciarGestosModal(){
  const dlg = document.getElementById('modal');
  const sheet = document.getElementById('sheet');
  if (!dlg || !sheet) return;
  let sx = 0, sy = 0, dx = 0, dy = 0, modo = '', ativo = false;
  const resetar = anim => {
    ativo = false; modo = ''; dx = 0; dy = 0;
    sheet.style.transition = anim ? 'transform 180ms cubic-bezier(.22,1,.36,1), opacity 180ms ease' : '';
    sheet.style.transform = '';
    sheet.style.opacity = '';
    if (anim) setTimeout(() => { if (!ativo) sheet.style.transition = ''; }, 190);
  };
  sheet.addEventListener('touchstart', e => {
    if (!dlg.open || e.touches.length !== 1 || sheet.querySelector('.det-hero.is-repositioning')) { ativo = false; return; }
    if (e.target.closest('#det-flip, textarea, input, select, button, a, .csel-drop, .peek-rating, .prio-chips')) {
      ativo = false; return;
    }
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    dx = 0; dy = 0; modo = ''; ativo = true;
    sheet.style.transition = 'none';
  }, {passive: true});
  sheet.addEventListener('touchmove', e => {
    if (!ativo || e.touches.length !== 1) return;
    dx = e.touches[0].clientX - sx;
    dy = e.touches[0].clientY - sy;
    if (!modo) {
      if (Math.hypot(dx, dy) < 12) return;
      if (sheet.scrollTop <= 0 && dy > 0 && dy > Math.abs(dx) * 1.25) modo = 'y';
      else if (Math.abs(dx) > Math.abs(dy) * 1.35) modo = 'x';
      else { ativo = false; sheet.style.transition = ''; return; }
    }
    if (modo === 'y') {
      const y = Math.max(0, Math.min(dy * 0.72, 240));
      sheet.style.transform = `translate3d(0, ${y}px, 0)`;
      sheet.style.opacity = String(Math.max(0.45, 1 - y / 340));
    } else if (modo === 'x') {
      const x = Math.max(-72, Math.min(72, dx * 0.42));
      sheet.style.transform = `translate3d(${x}px, 0, 0)`;
    }
  }, {passive: true});
  const finalizar = () => {
    if (!ativo) return;
    if (modo === 'y' && dy > 95) {
      resetar(false);
      fecharDialogo(dlg);
      return;
    }
    if (modo === 'x' && Math.abs(dx) > 72) {
      const dir = dx < 0 ? 1 : -1;
      const keys = listaNavegacaoModal();
      const idx = keys.indexOf(modalKey);
      if (keys.length > 1 && idx >= 0) {
        resetar(false);
        if (typeof navegarModal === 'function') {
          navegarModal(dir);
        } else {
          const prox = keys[(idx + dir + keys.length) % keys.length];
          modalKey = prox;
          preencherSheet(prox);
          sheet.scrollTop = 0;
        }
        return;
      }
    }
    resetar(true);
  };
  sheet.addEventListener('touchend', finalizar, {passive: true});
  sheet.addEventListener('touchcancel', () => resetar(true), {passive: true});
}

