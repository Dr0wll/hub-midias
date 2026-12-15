var SYNC_KEYS_LIST = [];
const CATS = {
  todos:       {label:'Todos'},
  jogo:        {label:'Jogos',            tint:'var(--jogo)', concl:'Zerado',   opts:['Na fila','Jogando','Pausado','Jogado','Zerado','Platinado','No aguardo','Abandonado']},
  audiovisual: {label:'Audiovisual',      tint:'var(--av)',   concl:'Assistido',opts:['Na fila','Assistindo','Pausado','Assistido','No aguardo','Abandonado']},
  livro:       {label:'Leitura',          tint:'var(--livro)',concl:'Lido',     opts:['Na fila','Lendo','Pausado','Lido','No aguardo','Abandonado']}
};
const OPCOES_TIPO = {jogo:['Jogo','DLC'], audiovisual:['Filme','Série','Anime'], livro:['Livro','Mangá','HQ','Manhwa','Webtoon']};
const GRUPO_DE = {
  'Na fila':'fila','Jogando':'andamento','Jogado':'concluido','Assistindo':'andamento','Lendo':'andamento',
  'Pausado':'pausado',
  'Zerado':'concluido','Platinado':'concluido','Assistido':'concluido','Lido':'concluido',
  'No aguardo':'aguardo','Abandonado':'abandonado'
};

function registrarErroApp(origem, err){
  try {
    const lista = Array.isArray(window.__errosApp) ? window.__errosApp : (window.__errosApp = []);
    const msg = `${origem}: ${err?.message || String(err || 'erro desconhecido')}`;
    lista.push({em: Date.now(), msg: msg.slice(0, 240)});
    if (lista.length > 10) lista.splice(0, lista.length - 10);
  } catch {}
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('error', e => registrarErroApp('js', e?.error || e?.message || 'erro'));
  window.addEventListener('unhandledrejection', e => registrarErroApp('promise', e?.reason || 'rejeição'));
}
const NOVOS_KEY = 'hub-midias-novos-v1', EDICOES_KEY = 'hub-midias-edicoes-v1', STATUS_ANTIGO_KEY = 'hub-midias-status-v1', NOTA_MIG_KEY = 'hub-midias-notas-10-v1';
const _chavesNaoPersistidas = new Set();
const _chavesCorrompidas = (typeof window !== 'undefined' && window.__chavesCorrompidas instanceof Set)
  ? window.__chavesCorrompidas
  : (typeof window !== 'undefined' ? (window.__chavesCorrompidas = new Set()) : new Set());
function chavesNaoPersistidas(){ return [..._chavesNaoPersistidas]; }
/* Marca de não-persistida NUNCA é esquecida sem regravar com sucesso
   (auditoria 9): quem limpa é o hook de recuperação, quando a escrita
   confirma. Mantida por compatibilidade, sem efeito. */
function esquecerChaveNaoPersistida(){ return false; }
/* persistencia.js falhando ao carregar (ou versão mista barrada pelo
   index) com marcador presente: os dados moram no IndexedDB e esta
   camada não sabe lê-los. NÃO é pré-migração: chave grande não lê vazio
   do localStorage limpo, não grava vazio por cima e o sync bloqueia.
   A lista espelha CHAVES_PERSISTENCIA_IDB de js/persistencia.js. */
const CHAVES_IDB_SEM_CAMADA = [
  'hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
  'hub-midias-fundos-v1', 'hub-midias-colecoes-v1', 'hub-midias-perfil-v1',
  'hub-midias-fontes-v1', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1',
  'hub-midias-notif-v1', 'hub-midias-saiu-v1', 'hub-steam-headers-v1',
  'hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-carimbos-v1',
  'hub-sync-conflitos-v1', 'hub-sync-relogio-v1', 'hub-guarda-destrave-v1',
  'hub-conq-enviadas-v1', 'hub-conq-del-enviados-v1', 'hub-itens-enviados-v1'
];
function persistenciaAusenteComMarcador(){
  /* Flag do index (banco existe mas camada nao carregou) vale mesmo
     sem marcador: LS limpo + banco cheio nao abre vazio. */
  if (typeof window !== 'undefined' && window.__hubPersistenciaAusente) return true;
  let marcador = false;
  try { marcador = !!localStorage.getItem('hub-persistencia-idb-v1'); } catch {}
  if (!marcador) return false;
  if (typeof persistenciaLerRaw !== 'function') return true;
  // Camada de outra versão (cache misturado): não confia nela.
  return typeof PERSISTENCIA_VERSAO === 'undefined' || PERSISTENCIA_VERSAO < 3;
}
function persistenciaBloqueiaSyncLocal(){
  if (persistenciaAusenteComMarcador()) return true;
  return typeof persistenciaBloqueiaSync === 'function' && persistenciaBloqueiaSync();
}
function mensagemBloqueioSyncLocal(){
  if (persistenciaAusenteComMarcador()) {
    return 'A camada de armazenamento local não carregou e os dados moram no IndexedDB. '
      + 'Sincronização bloqueada pra não mandar vazio por cima da nuvem; recarregue a página.';
  }
  if (typeof persistenciaErroAtual === 'function' && persistenciaErroAtual()) {
    return persistenciaErroAtual();
  }
  return 'Armazenamento local indisponível; sincronização bloqueada pra proteger a nuvem.';
}
function temErroPersistenciaLocal(){
  return _chavesNaoPersistidas.size > 0
    || persistenciaAusenteComMarcador()
    || (typeof persistenciaErroAtual === 'function' && !!persistenciaErroAtual())
    || !!(typeof window !== 'undefined' && window.__erroArmazenamento);
}
/* Persistência local (js/persistencia.js): chaves grandes no IndexedDB
   com cache em memória, resto no localStorage. Sem a camada e sem
   marcador (testes que carregam o core sozinho, aparelho nunca migrado),
   cai direto no localStorage como antes. O aviso global
   __erroArmazenamento é derivado das fontes dentro da camada; aqui só
   marcamos a chave e avisamos com a causa real. */
function _marcarFalhaPersistencia(k, e){
  _chavesNaoPersistidas.add(k);
  registrarErroApp('storage:' + k, e);
  if (typeof persistenciaErroAtual !== 'function'
      && typeof window !== 'undefined' && !window.__erroArmazenamento) {
    const msg = (e && e.message) || '';
    window.__erroArmazenamento = /quota|cheio/i.test(msg)
      ? 'Armazenamento local cheio (localStorage). Exporte um backup e libere espaço.'
      : `Não consegui salvar ${k} no armazenamento local: ${msg || 'erro desconhecido'}`;
  }
  const agora = Date.now();
  if (typeof toast === 'function' && (!_marcarFalhaPersistencia._ultAviso || agora - _marcarFalhaPersistencia._ultAviso > 10000)) {
    _marcarFalhaPersistencia._ultAviso = agora;
    const causa = (typeof persistenciaErroAtual === 'function' && persistenciaErroAtual())
      || (typeof window !== 'undefined' && window.__erroArmazenamento)
      || 'Não foi possível salvar todas as alterações neste aparelho.';
    toast(causa);
  }
}
function _limparFalhaPersistencia(k){
  _chavesNaoPersistidas.delete(k);
  if (typeof persistenciaErroAtual !== 'function'
      && _chavesNaoPersistidas.size === 0 && typeof window !== 'undefined') {
    delete window.__erroArmazenamento;
  }
}
if (typeof persistenciaAoFalhar === 'function') persistenciaAoFalhar(_marcarFalhaPersistencia);
if (typeof persistenciaAoRecuperar === 'function') persistenciaAoRecuperar(_limparFalhaPersistencia);
if (typeof persistenciaAoAvisar === 'function') {
  persistenciaAoAvisar(msg => { if (typeof toast === 'function') toast(msg); });
}
function _ehChaveGrandeSemCamada(k){
  return persistenciaAusenteComMarcador() && CHAVES_IDB_SEM_CAMADA.includes(k);
}
function lerRawLocal(k){
  if (_ehChaveGrandeSemCamada(k)) return null;
  return typeof persistenciaLerRaw === 'function' ? persistenciaLerRaw(k) : localStorage.getItem(k);
}
function gravarRawLocal(k, raw){
  if (_ehChaveGrandeSemCamada(k)) {
    _marcarFalhaPersistencia(k, new Error('camada de persistência não carregou; dados no IndexedDB inacessíveis'));
    if (typeof window !== 'undefined') window.__erroArmazenamento = mensagemBloqueioSyncLocal();
    return false;
  }
  let ok;
  try {
    ok = typeof persistenciaGravarRaw === 'function'
      ? persistenciaGravarRaw(k, raw)
      : (localStorage.setItem(k, raw), true);
  } catch (e) {
    _marcarFalhaPersistencia(k, e);
    return false;
  }
  if (ok === false) {
    if (typeof persistenciaGravarRaw !== 'function') _marcarFalhaPersistencia(k, new Error('falha ao persistir ' + k));
    return false;
  }
  // No IndexedDB a confirmação é assíncrona: quem limpa a marca é o hook
  // de recuperação, quando a transação commita. No localStorage já gravou.
  if (!(typeof persistenciaModo === 'function'
        && (persistenciaModo() === 'indexeddb' || persistenciaModo() === 'erro')
        && typeof ehChavePersistenciaIdb === 'function' && ehChavePersistenciaIdb(k))) {
    _limparFalhaPersistencia(k);
  }
  return true;
}
/* Várias chaves numa transação só (estado de sync atômico). Sem a
   camada, grava uma a uma no localStorage e o chamador faz rollback. */
function gravarVariosRawLocal(mapa, opts){
  const entradas = Object.entries(mapa || {});
  if (entradas.some(([k]) => _ehChaveGrandeSemCamada(k))) {
    entradas.forEach(([k]) => {
      if (_ehChaveGrandeSemCamada(k)) {
        _marcarFalhaPersistencia(k, new Error('camada de persistência não carregou; dados no IndexedDB inacessíveis'));
      }
    });
    if (typeof window !== 'undefined') window.__erroArmazenamento = mensagemBloqueioSyncLocal();
    return false;
  }
  if (typeof persistenciaGravarVariosRaw === 'function') {
    return persistenciaGravarVariosRaw(mapa, opts || {});
  }
  let ok = true;
  for (const [k, raw] of entradas) {
    const r = raw === null ? removerRawLocal(k) : gravarRawLocal(k, raw);
    if (r === false) ok = false;
  }
  return ok;
}
function removerRawLocal(k){
  if (_ehChaveGrandeSemCamada(k)) {
    _marcarFalhaPersistencia(k, new Error('camada de persistência não carregou; dados no IndexedDB inacessíveis'));
    if (typeof window !== 'undefined') window.__erroArmazenamento = mensagemBloqueioSyncLocal();
    return false;
  }
  let ok;
  try {
    ok = typeof persistenciaRemoverRaw === 'function'
      ? persistenciaRemoverRaw(k)
      : (localStorage.removeItem(k), true);
  } catch (e) {
    _marcarFalhaPersistencia(k, e);
    return false;
  }
  if (ok === false) {
    if (typeof persistenciaRemoverRaw !== 'function') _marcarFalhaPersistencia(k, new Error('falha ao remover ' + k));
    return false;
  }
  if (!(typeof persistenciaModo === 'function'
        && (persistenciaModo() === 'indexeddb' || persistenciaModo() === 'erro')
        && typeof ehChavePersistenciaIdb === 'function' && ehChavePersistenciaIdb(k))) {
    _limparFalhaPersistencia(k);
  }
  return true;
}
function lerJSON(k, d){
  let raw = null;
  try {
    raw = lerRawLocal(k);
    return raw ? JSON.parse(raw) : d;
  } catch(e) {
    if (raw) {
      _chavesCorrompidas.add(k);
      registrarErroApp('corrompido:' + k, e);
    }
    return d;
  }
}
/* Carga local com schema de tipo: chave com tipo errado (novos string,
   edicoes lista...) não mata o boot em todo reload — volta o padrão e a
   chave entra como corrompida, pra guarda de sync tratar como corrupção
   (união segura) e não como exclusão legítima. */
function lerJSONEsperado(k, d, tipo){
  const v = lerJSON(k, d);
  const ok = tipo === 'array' ? Array.isArray(v)
    : tipo === 'objeto' ? (!!v && typeof v === 'object' && !Array.isArray(v))
    : tipo === 'objeto-ou-nulo' ? (v === null || (!!v && typeof v === 'object' && !Array.isArray(v)))
    : true;
  if (ok) return v;
  _chavesCorrompidas.add(k);
  registrarErroApp('tipo-errado:' + k, new Error('esperado ' + tipo));
  return d;
}
/* A confirmação de persistência (firebase.js) regrava as chaves que
   falharam; sem suspender o agendamento, cada regravação reagendaria o
   envio, que confirmaria de novo — loop com quota cheia permanente. */
var suspenderAgendamentoEnvio = false;
function gravarJSON(k, v){
  let raw;
  try { raw = JSON.stringify(v); } catch (e) { _marcarFalhaPersistencia(k, e); return false; }
  const ok = gravarRawLocal(k, raw);
  if (ok) _chavesCorrompidas.delete(k);
  // Agenda o envio mesmo com o armazenamento cheio: a edição existe em
  // memória e a nuvem pode ser o único lugar onde ela cabe. Quem impede
  // a base de sync de avançar sem persistência é a confirmação no envio
  // (INV-2), não a falta de agendamento.
  if (!suspenderAgendamentoEnvio && (SYNC_KEYS_LIST || []).includes(k) && typeof agendarEnvio === 'function') agendarEnvio();
  return ok;
}
function migrarNotasObjeto(ed, nv){
  let mudou = false;
  const conv = n => Math.max(1, Math.min(10, Math.round(Number(n) * 2)));
  Object.values(ed || {}).forEach(v => {
    if (v && v.n != null && Number(v.n) <= 5) { v.n = conv(v.n); mudou = true; }
  });
  (nv || []).forEach(v => {
    if (v && v.n != null && Number(v.n) <= 5) { v.n = conv(v.n); mudou = true; }
  });
  return mudou;
}
let novos = lerJSONEsperado(NOVOS_KEY, [], 'array')
  .filter(n => n && typeof n === 'object' && !Array.isArray(n))
  .map(n => ({...n, key: n.key || (n.c + '|' + n.t)}));
let edicoes = lerJSONEsperado(EDICOES_KEY, {}, 'objeto');
const statusAntigo = lerJSONEsperado(STATUS_ANTIGO_KEY, {}, 'objeto');
if (Object.keys(statusAntigo).length) {
  Object.keys(statusAntigo).forEach(k => {
    if (k === '__proto__') return;
    const atualEd = Object.hasOwn(edicoes, k) && edicoes[k] && typeof edicoes[k] === 'object' ? edicoes[k] : {};
    Object.defineProperty(edicoes, k, {value: {...atualEd, s: statusAntigo[k]}, enumerable: true, writable: true, configurable: true});
  });
  const gravouStatus = gravarJSON(EDICOES_KEY, edicoes);
  /* So apaga o status antigo depois da confirmacao assincrona do IDB:
     apagar antes perdia o status se a escrita falhasse. */
  if (gravouStatus !== false) {
    if (typeof persistenciaConfirmar === 'function') {
      persistenciaConfirmar([EDICOES_KEY]).then(ok => {
        if (ok) { try { localStorage.removeItem(STATUS_ANTIGO_KEY); } catch(e){} }
      }).catch(() => {});
    } else {
      try { localStorage.removeItem(STATUS_ANTIGO_KEY); } catch(e){}
    }
  }
}
try {
  if (!localStorage.getItem(NOTA_MIG_KEY)) {
    if (migrarNotasObjeto(edicoes, novos)) {
      const okEd = gravarRawLocal(EDICOES_KEY, JSON.stringify(edicoes));
      const okNv = gravarRawLocal(NOVOS_KEY, JSON.stringify(novos));
      /* Flag so depois da confirmacao: marcar antes e a escrita falhar
         deixava nota na escala velha pra sempre. */
      if (okEd !== false && okNv !== false) {
        if (typeof persistenciaConfirmar === 'function') {
          persistenciaConfirmar([EDICOES_KEY, NOVOS_KEY]).then(ok => {
            if (ok) { try { localStorage.setItem(NOTA_MIG_KEY, '1'); } catch(e){} }
          }).catch(() => {});
        } else localStorage.setItem(NOTA_MIG_KEY, '1');
      }
    } else {
      localStorage.setItem(NOTA_MIG_KEY, '1');
    }
  }
} catch(e){}
const PERFIL_KEY = 'hub-midias-perfil-v1';
let perfil = lerJSONEsperado(PERFIL_KEY, {}, 'objeto');
let ITEMS = [];
let _dlcsPorBase = new Map(), _dlcsPorBaseItems = null;
function reconstruirIndiceDlcs(){
  const mapa = new Map();
  for (const x of ITEMS) {
    if (x && x.c === 'jogo' && (x.tipo || 'Jogo') === 'DLC' && x.base) {
      let arr = mapa.get(x.base);
      if (!arr) { arr = []; mapa.set(x.base, arr); }
      arr.push(x);
    }
  }
  _dlcsPorBase = mapa;
  _dlcsPorBaseItems = ITEMS;
}
function recarregarItens(){
  const ed = edicoes && typeof edicoes === 'object' ? edicoes : {};
  ITEMS = (Array.isArray(novos) ? novos : [])
    .filter(n => n && typeof n === 'object' && typeof n.t === 'string' && n.t.trim() && Object.hasOwn(CATS, n.c) && n.c !== 'todos')
    .map(n => {
      const key = n.key || (n.c + '|' + n.t);
      const patch = Object.hasOwn(ed, key) && ed[key] && typeof ed[key] === 'object' ? ed[key] : {};
      return {...n, ...patch, key, novo: true};
    })
    .filter(x => !x.removido);
  reconstruirIndiceDlcs();
}
function gravarEdicoes(){ return gravarJSON(EDICOES_KEY, edicoes); }
recarregarItens();
const st = {cat:'jogo', grp:'todos', tipo:'todos', q:'', ord:'titulo', dir:'asc', tag:'', onde:'', ondeExact:false, notaFiltro:'', sel:false, selecionados:new Set()};
const STATUS_POR_CAT = {
  jogo: ['Na fila','Jogando','Pausado','Jogado','Zerado','Platinado','No aguardo','Abandonado'],
  audiovisual: ['Na fila','Assistindo','Pausado','Assistido','No aguardo','Abandonado'],
  livro: ['Na fila','Lendo','Pausado','Lido','No aguardo','Abandonado']
};
const STATUS_COR = {'Na fila':'#9aa1ae','Jogando':'#ffab2e','Assistindo':'#ffab2e','Lendo':'#ffab2e','Pausado':'#22d3ee','Jogado':'#3d9bff','Zerado':'#3fd46a','Platinado':'#b9d5ff','Assistido':'#3fd46a','Lido':'#3fd46a','No aguardo':'#b366ff','Abandonado':'#ff4d4d'};
const FILTROS_POR_CAT = {
  jogo: [['Na fila',['Na fila']],['Jogando',['Jogando']],['Pausado',['Pausado']],['Concluído',['Jogado','Zerado','Platinado']],['No aguardo',['No aguardo']],['Abandonado',['Abandonado']]],
  audiovisual: [['Na fila',['Na fila']],['Assistindo',['Assistindo']],['Pausado',['Pausado']],['Assistido',['Assistido']],['No aguardo',['No aguardo']],['Abandonado',['Abandonado']]],
  livro: [['Na fila',['Na fila']],['Lendo',['Lendo']],['Pausado',['Pausado']],['Lido',['Lido']],['No aguardo',['No aguardo']],['Abandonado',['Abandonado']]]
};
const VISTAS_KEY = 'hub-midias-vistas-v1';
const PREFS_KEY = 'hub-midias-prefs-v1';
const FILTRO_PADRAO = {grp:'todos', tipo:'todos', ord:'titulo', dir:'asc', q:'', tag:'', onde:'', ondeExact:false, notaFiltro:''};
const ORDS_VALIDOS = ['titulo','nota','lancamento','conclusao','status','prioridade','adicao'];
const OCULTAR_DLCS_PADRAO = ['todos', 'Concluído', 'Abandonado'];
let prefs = {mostrarMeta: false, ocultarDlcs: false, ocultarDlcsEm: null, tema: 'oled', densidade: 'padrao', tituloHub: '', tagsRecentes: [], feedbackSensorial: false, conquistasAtivo: false, autoPlatina: true, ...lerJSONEsperado(PREFS_KEY, {}, 'objeto')};
if (typeof prefs.tituloHub !== 'string') prefs.tituloHub = '';
if (!Array.isArray(prefs.tagsRecentes)) prefs.tagsRecentes = [];
if (prefs.ocultarDlcsEm !== null && !Array.isArray(prefs.ocultarDlcsEm)) prefs.ocultarDlcsEm = null;
const conquistasAtivo = () => !!prefs.conquistasAtivo;
const tituloHubAtual = () => (prefs.tituloHub && prefs.tituloHub.trim()) || 'Hub';
const tituloOrd = i => (i && i.tOrd && i.tOrd.trim()) || (i ? i.t : '');
const COLLATOR_ORD = new Intl.Collator('pt-BR', {numeric: true});
const _normOrdCache = new Map();
const normOrd = s => {
  const raw = String(s == null ? '' : s);
  if (raw.length <= 200 && _normOrdCache.has(raw)) return _normOrdCache.get(raw);
  const res = raw.replace(/\s*&\s*/g, ' e ').replace(/\s+/g, ' ').trim();
  if (raw.length <= 200) {
    if (_normOrdCache.size >= 10000) _normOrdCache.delete(_normOrdCache.keys().next().value);
    _normOrdCache.set(raw, res);
  }
  return res;
};
const cmpOrd = (a, b) => COLLATOR_ORD.compare(normOrd(a), normOrd(b));
const PALETA_BASE = {jogo:'#7ab8a3', av:'#c9a66b', livro:'#9e96c9', col:'#74afc9', plat:'#b9d5ff'};
const ABAS_COR = [
  ['jogo', 'Jogos'],
  ['av', 'Audiovisual'],
  ['livro', 'Leitura'],
  ['col', 'Sequências'],
  ['plat', 'Conquistas']
];
function normalizarCoresAbas(obj){
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k] of ABAS_COR) {
    const v = String(obj[k] || '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v) && v !== PALETA_BASE[k].toLowerCase()) out[k] = v;
  }
  return out;
}
function aplicarCoresAbas(coresAbas){
  const root = document.documentElement;
  const mapa = normalizarCoresAbas(coresAbas);
  for (const [k] of ABAS_COR) {
    if (mapa[k]) root.style.setProperty('--' + k, mapa[k]);
    else root.style.removeProperty('--' + k);
  }
}
function aplicarDensidade(d){
  const val = ['compacto', 'padrao', 'grande'].includes(d) ? d : 'padrao';
  document.documentElement.dataset.densidade = val;
}
function registrarTagRecente(tag){
  const t = String(tag || '').trim();
  if (!t) return;
  const atual = Array.isArray(prefs.tagsRecentes) ? prefs.tagsRecentes : [];
  prefs.tagsRecentes = [t, ...atual.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 4);
  gravarJSON(PREFS_KEY, prefs);
}
function tagsRecentesParaMenu(){
  const seen = new Set();
  const res = [];
  const pushTag = t => {
    const clean = String(t || '').trim();
    if (!clean) return;
    const k = clean.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    res.push(clean);
  };
  (Array.isArray(prefs.tagsRecentes) ? prefs.tagsRecentes : []).forEach(pushTag);
  if (res.length < 4) {
    const contagem = new Map();
    ITEMS.forEach(i => (i.tags || []).forEach(t => contagem.set(t, (contagem.get(t) || 0) + 1)));
    [...contagem.entries()]
      .sort((a, b) => b[1] - a[1] || cmpOrd(a[0], b[0]))
      .forEach(([t]) => { if (res.length < 4) pushTag(t); });
  }
  return res.slice(0, 4);
}
function fmtDuracaoDias(ini, fim){
  if (!ini || !fim || ini.length !== 10 || fim.length !== 10) return '';
  const d1 = new Date(ini + 'T12:00:00'), d2 = new Date(fim + 'T12:00:00');
  if (isNaN(d1) || isNaN(d2)) return '';
  const dias = Math.round((d2 - d1) / 86400000);
  if (dias < 0) return '';
  if (dias === 0) return 'mesmo dia';
  return dias === 1 ? '1 dia' : `${dias} dias`;
}
function modalAberto(){
  return !!document.getElementById('modal')?.open;
}
function aplicarTema(){
  document.documentElement.dataset.tema = 'oled';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = '#000000';
  aplicarCoresAbas((perfil && perfil.coresAbas) || prefs.coresAbas);
}
const ocultarDlcsLista = () => Array.isArray(prefs.ocultarDlcsEm) ? prefs.ocultarDlcsEm : OCULTAR_DLCS_PADRAO;
const ocultarDlcNoFiltro = grp => !!(prefs.ocultarDlcs && ocultarDlcsLista().includes(grp));
let vistas = lerJSONEsperado(VISTAS_KEY, {}, 'objeto');
function sincronizarCamposToolbar(){
  const qEl = document.getElementById('q');
  if (qEl) {
    qEl.value = st.tag
      ? '#' + st.tag
      : (st.onde ? '@' + (st.onde === '__sem__' ? 'sem' : st.onde) : (st.notaFiltro ? '*' + st.notaFiltro : st.q));
  }
  const ordSel = document.getElementById('ord');
  if (ordSel) {
    ordSel.value = st.ord;
    sincronizarSelect(ordSel);
  }
}
function salvarVista(){
  if (!vistas.porCat || typeof vistas.porCat !== 'object') vistas.porCat = {};
  vistas.cat = st.cat;
  if (['jogo','audiovisual','livro','saude','todos'].includes(st.cat)) {
    const prev = vistas.porCat[st.cat];
    const porStatus = (prev && prev.porStatus && typeof prev.porStatus === 'object') ? {...prev.porStatus} : {};
    porStatus[st.grp] = {ord: st.ord, dir: st.dir};
    vistas.porCat[st.cat] = {
      grp: st.grp, tipo: st.tipo, ord: st.ord, dir: st.dir, q: st.q,
      tag: st.tag, onde: st.onde, ondeExact: !!st.ondeExact, notaFiltro: st.notaFiltro,
      porStatus
    };
  }
  if (typeof conclUI !== 'undefined') {
    vistas.concl = {ano: conclUI.ano || null, cat: conclUI.cat || 'todos', mes: conclUI.mes ?? null};
  }
  gravarJSON(VISTAS_KEY, vistas);
}
function aplicarOrdemStatus(cat, grp){
  const v = vistas.porCat && vistas.porCat[cat];
  const s = (v && v.porStatus && v.porStatus[grp]) || null;
  st.ord = (s && ORDS_VALIDOS.includes(s.ord)) ? s.ord : FILTRO_PADRAO.ord;
  st.dir = (s && s.dir === 'desc') ? 'desc' : FILTRO_PADRAO.dir;
  sincronizarCamposToolbar();
}
function aplicarVistaCat(cat){
  const catsValidas = ['jogo','audiovisual','livro','conquistas','concluidas','saude','diagnostico'];
  let alvo = catsValidas.includes(cat) ? cat : 'jogo';
  if (alvo === 'conquistas' && !conquistasAtivo()) alvo = 'jogo';
  st.cat = alvo;
  const v = (vistas.porCat && vistas.porCat[alvo]) || FILTRO_PADRAO;
  const grpsValidos = ['todos', ...(FILTROS_POR_CAT[alvo] || []).map(x => x[0])];
  const grp = grpsValidos.includes(v.grp) ? v.grp : 'todos';
  const tiposValidos = (alvo === 'audiovisual' || alvo === 'livro') ? ['todos', ...(OPCOES_TIPO[alvo] || [])] : ['todos'];
  const tipo = tiposValidos.includes(v.tipo) ? v.tipo : 'todos';
  const ordSrc = (v.porStatus && v.porStatus[grp]) || v;
  Object.assign(st, {
    grp,
    tipo,
    ord: ORDS_VALIDOS.includes(ordSrc.ord) ? ordSrc.ord : 'titulo',
    dir: ordSrc.dir === 'desc' ? 'desc' : 'asc',
    q: typeof v.q === 'string' ? v.q : '',
    tag: typeof v.tag === 'string' ? v.tag : '',
    onde: typeof v.onde === 'string' ? v.onde : '',
    ondeExact: !!v.ondeExact,
    notaFiltro: typeof v.notaFiltro === 'string' ? v.notaFiltro : ''
  });
  sincronizarCamposToolbar();
}
function restaurarEstadoInicial(){
  if (vistas.concl && typeof vistas.concl === 'object') {
    Object.assign(conclUI, {
      ano: vistas.concl.ano || null,
      cat: ['todos','jogo','audiovisual','livro'].includes(vistas.concl.cat) ? vistas.concl.cat : 'todos',
      mes: (typeof vistas.concl.mes === 'number' && vistas.concl.mes >= 0 && vistas.concl.mes <= 11) ? vistas.concl.mes : null
    });
  }
  aplicarVistaCat(vistas.cat || 'jogo');
}

const atual = i => i.s;
function capaFitDe(i){
  if (!i || i.capaFit !== 'cover') return null;
  const py = (i.capaPos != null && !isNaN(Number(i.capaPos))) ? Math.max(0, Math.min(100, Math.round(Number(i.capaPos)))) : 50;
  const px = (i.capaPosX != null && !isNaN(Number(i.capaPosX))) ? Math.max(0, Math.min(100, Math.round(Number(i.capaPosX)))) : 50;
  return {px, py};
}
function capaHTML(capa, eager = false, item = null){
  if (!capa) return '';
  const erro = "this.parentNode.classList.remove('has-img');this.parentNode.querySelectorAll('img').forEach(x=>x.remove())";
  const attrs = eager ? 'decoding="sync"' : 'loading="lazy" decoding="async"';
  const fit = capaFitDe(item);
  const fgStyle = fit ? ` style="object-fit:cover;object-position:${fit.px}% ${fit.py}%"` : '';
  return `<img class="bg" src="${esc(capa)}" alt="" aria-hidden="true" ${attrs} referrerpolicy="no-referrer" onerror="${erro}"><img class="fg"${fgStyle} src="${esc(capa)}" alt="" ${attrs} referrerpolicy="no-referrer" onerror="${erro}">`;
}
function prepararFadeCapas(root){
  if (!root) return;
  root.querySelectorAll('.cover img, .conq-row-cover img').forEach(img => {
    if (img.complete && img.naturalWidth > 0) return;
    img.classList.add('is-fade');
    const fim = () => img.classList.remove('is-fade');
    img.addEventListener('load', fim, {once: true});
    img.addEventListener('error', fim, {once: true});
  });
}
function melhorarUrlCapa(u){
  if (!u || typeof u !== 'string') return '';
  let s = u.trim();
  if (/images\.igdb\.com/i.test(s)) s = s.replace(/\/t_(?:cover_big|cover_small|thumb)\//i, '/t_cover_big_2x/');
  else if (/image\.tmdb\.org/i.test(s)) s = s.replace(/\/t\/p\/w(?:185|300|342|500)\//i, '/t/p/w780/');
  else if (/uploads\.mangadex\.org/i.test(s)) s = s.replace(/\.256\.jpg$/i, '.512.jpg');
  else if (/(?:media|images)-amazon\.com/i.test(s)) s = s.replace(/_SX300(?=\.)/i, '_SX700');
  else if (/books\.google\.com/i.test(s)) s = s.replace(/^http:\/\//i, 'https://').replace(/&edge=curl/gi, '').replace(/([?&])zoom=5(&|$)/i, '$1zoom=1$2');
  return s;
}
const capaDe = i => {
  const capa = (typeof capas !== 'undefined' && capas && Object.hasOwn(capas, i.key)) ? capas[i.key] : undefined;
  return melhorarUrlCapa(i.capa || (capa && typeof capa === 'object' ? capa.u : (typeof capa === 'string' ? capa : '')));
};
const grupo = i => { const s = atual(i); return Object.hasOwn(GRUPO_DE, s) ? GRUPO_DE[s] : 'fila'; };
const tipoOf = i => i.c === 'jogo' ? (i.tipo || 'Jogo') : i.tipo;
const ehDlc = i => !!(i && i.c === 'jogo' && tipoOf(i) === 'DLC');
const ehEa = i => !!(i && i.c === 'jogo' && atual(i) === 'No aguardo' && i.ea);
function progPadraoUn(i){
  const t = tipoOf(i);
  if (t === 'Série' || t === 'Anime') return 'ep';
  if (t === 'Mangá' || t === 'Manhwa' || t === 'Webtoon') return 'cap';
  if (t === 'Livro') return 'pag';
  if (t === 'HQ') return 'ed';
  if (t === 'Filme') return 'min';
  return 'h';
}
function fmtProg(i){
  const p = i && i.prog;
  if (!p || typeof p !== 'object') return '';
  const at = p.atual != null && p.atual !== '' ? Number(p.atual) : null;
  const tot = p.total != null && p.total !== '' ? Number(p.total) : null;
  const temp = p.temp != null && p.temp !== '' ? Number(p.temp) : null;
  if ((at == null || isNaN(at) || at <= 0) && (tot == null || isNaN(tot) || tot <= 0)) return '';
  const un = p.un || progPadraoUn(i);
  const aStr = at != null && !isNaN(at) ? String(at).replace('.', ',') : '0';
  const tStr = tot != null && !isNaN(tot) && tot > 0 ? String(tot).replace('.', ',') : '';
  if (un === 'ep') return (temp > 0 ? `T${temp} · ` : '') + `Ep. ${aStr}` + (tStr ? `/${tStr}` : '');
  if (un === 'cap') return `Cap. ${aStr}` + (tStr ? `/${tStr}` : '');
  if (un === 'pag') return `Pág. ${aStr}` + (tStr ? `/${tStr}` : '');
  if (un === 'ed') return `Ed. ${aStr}` + (tStr ? `/${tStr}` : '');
  if (un === 'min') return `${aStr}` + (tStr ? `/${tStr}` : '') + ' min';
  return `${aStr}` + (tStr ? `/${tStr}` : '') + 'h';
}
const TIPOS_MANGA = ['Mangá', 'Manhwa', 'Webtoon'];
const ehMangaTipo = t => TIPOS_MANGA.includes(t);
const dlcsDe = key => {
  if (_dlcsPorBaseItems !== ITEMS) reconstruirIndiceDlcs();
  return _dlcsPorBase.get(key) || [];
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const urlSegura = u => {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
};
const fmtNota = n => {
  const v = Number(n);
  return Number.isFinite(v) ? v.toString().replace('.', ',') : esc(String(n ?? ''));
};
const fmtData = s => {
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
const _indiceBuscaCache = new Map();
function indiceBuscaTexto(texto){
  const raw = String(texto ?? '');
  if (raw.length <= 200) {
    const hit = _indiceBuscaCache.get(raw);
    if (hit) return hit;
  }
  const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const idx = {norm, flat: norm.replace(/ /g, ''), siglas: null, raw};
  if (raw.length <= 200) {
    if (_indiceBuscaCache.size >= 10000) _indiceBuscaCache.delete(_indiceBuscaCache.keys().next().value);
    _indiceBuscaCache.set(raw, idx);
  }
  return idx;
}
const normBusca = s => indiceBuscaTexto(s).norm;
const ROMANO_SIGLA = {ii:'2', iii:'3', iv:'4', v:'5', vi:'6', vii:'7', viii:'8', ix:'9', x:'10'};
const SIGLA_ARTIGOS = new Set(['the', 'a', 'an', 'o', 'os', 'as']);
const SIGLA_CONECTORES = new Set(['part', 'parte', 'episode', 'episodio', 'chapter', 'capitulo', 'vol', 'volume']);
function siglasDe(texto){
  const palavras = String(texto ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().split(' ').filter(Boolean);
  if (palavras.length < 2) return [];
  const mk = (lista, mapRom) => lista.map(w => {
    if (/^\d+$/.test(w)) return w;
    if (mapRom && ROMANO_SIGLA[w]) return ROMANO_SIGLA[w];
    return w[0];
  }).join('');
  const cands = new Set();
  const add = lista => {
    if (lista.length < 2) return;
    cands.add(mk(lista, false));
    cands.add(mk(lista, true));
  };
  add(palavras);
  const semPart = palavras.filter(w => !SIGLA_CONECTORES.has(w));
  if (semPart.length >= 2) cands.add(mk(semPart, true));
  if (SIGLA_ARTIGOS.has(palavras[0])) {
    add(palavras.slice(1));
    const semPartSemArt = semPart.length && semPart[0] === palavras[0] ? semPart.slice(1) : semPart;
    if (semPartSemArt.length >= 2) cands.add(mk(semPartSemArt, true));
  }
  return [...cands];
}
function casaTexto(texto, termo){
  const q = indiceBuscaTexto(termo);
  if (!q.norm) return true;
  const t = indiceBuscaTexto(texto);
  if (t.norm.includes(q.norm) || t.flat.includes(q.flat)) return true;
  if (q.flat.length >= 2) {
    if (!t.siglas) t.siglas = siglasDe(t.raw);
    return t.siglas.some(sg => q.flat.length === 2 ? sg.startsWith(q.flat) : sg.includes(q.flat));
  }
  return false;
}
function interpretarNotaFiltro(raw){
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'sem' || s === 'sem nota') return {tipo:'sem'};
  const mMin = /^(\d{1,2})\+$/.exec(s);
  if (mMin) return {tipo:'min', v:Number(mMin[1])};
  const mEq = /^(\d{1,2})$/.exec(s);
  if (mEq) return {tipo:'eq', v:Number(mEq[1])};
  return {tipo:'txt', q:s};
}
const casaBusca = i => {
  if (st.tag) return (i.tags || []).some(t => casaTexto(t, st.tag));
  if (st.onde) {
    if (st.onde === '__sem__') return !i.onde || !String(i.onde).trim();
    return st.ondeExact ? normBusca(i.onde) === normBusca(st.onde) : casaTexto(i.onde, st.onde);
  }
  if (st.notaFiltro) {
    const f = interpretarNotaFiltro(st.notaFiltro);
    if (!f) return true;
    if (f.tipo === 'sem') return i.n == null;
    if (i.n == null) return false;
    if (f.tipo === 'min') return Number(i.n) >= f.v;
    if (f.tipo === 'eq') return Number(i.n) === f.v;
    return casaTexto(NOTA_TXT(Number(i.n)), f.q);
  }
  const q = st.q.trim();
  return !q || casaTexto(i.t, q) || (!!i.tOrd && casaTexto(i.tOrd, q));
};
const doCat = i => st.cat === 'todos' || st.cat === 'saude' || st.cat === 'concluidas' || i.c === st.cat;

function toast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2600);
}

let modalOrigemEl = null, modalHiddenEl = null, modalKey = null;
function restaurarOrigemModal(){
  if (modalHiddenEl) {
    modalHiddenEl.style.visibility = '';
    modalHiddenEl = null;
  }
}
function limparGhostModal(){
  const m = document.getElementById('modal');
  if (m) {
    clearTimeout(m._openT);
    clearTimeout(m._closeT);
    m.querySelectorAll('.morph-ghost').forEach(g => g.remove());
    const fc = m.querySelector('#det-flip');
    if (fc) fc.style.visibility = '';
    const sh = m.querySelector('.sheet');
    if (sh) { sh.style.transition = ''; sh.style.opacity = ''; sh.style.transform = ''; }
    m.classList.remove('morph-open', 'morph-close', 'morph-settled');
  }
  restaurarOrigemModal();
}
function fecharDialogo(dlg){
  if (!dlg || !dlg.open || dlg.classList.contains('is-closing')) return;
  clearTimeout(dlg._openT);
  if (dlg.id === 'modal') {
    dlg.querySelectorAll('.morph-ghost').forEach(g => g.remove());
    const sh0 = dlg.querySelector('.sheet');
    if (sh0) { sh0.style.transition = ''; sh0.style.opacity = ''; sh0.style.transform = ''; }
    const fc0 = dlg.querySelector('#det-flip');
    if (fc0) fc0.style.visibility = '';
  }
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    if (dlg.id === 'modal') limparGhostModal();
    dlg.close();
    return;
  }
  if (dlg.id === 'modal') {
    const destEl = (modalOrigemEl && modalOrigemEl.isConnected)
      ? modalOrigemEl
      : (modalKey ? document.querySelector(`#grid [data-key="${CSS.escape(modalKey)}"] .cover`) : null);
    const flipCard = dlg.querySelector('#det-flip');
    const sheet = dlg.querySelector('.sheet');
    if (flipCard && sheet && destEl) {
      flipCard.classList.remove('is-flipped');
      const cur = flipCard.getBoundingClientRect();
      const dest = destEl.getBoundingClientRect();
      if (cur.width > 0 && dest.width > 0 && dest.bottom > 0 && dest.top < window.innerHeight) {
        const cov = flipCard.querySelector('.cover');
        if (cov) {
          const ghost = document.createElement('div');
          ghost.className = 'morph-ghost';
          ghost.style.left = cur.left + 'px';
          ghost.style.top = cur.top + 'px';
          ghost.style.width = cur.width + 'px';
          ghost.style.height = cur.height + 'px';
          const covClone = cov.cloneNode(true);
          covClone.querySelectorAll('img').forEach(img => { img.loading = 'eager'; img.decoding = 'sync'; });
          ghost.appendChild(covClone);
          dlg.appendChild(ghost);
          if (destEl !== modalHiddenEl) {
            restaurarOrigemModal();
            modalHiddenEl = destEl;
            destEl.style.visibility = 'hidden';
          }
          flipCard.style.visibility = 'hidden';
          const dx = (dest.left + dest.width / 2) - (cur.left + cur.width / 2);
          const dy = (dest.top + dest.height / 2) - (cur.top + cur.height / 2);
          const sx = dest.width / cur.width;
          const sy = dest.height / cur.height;
          dlg.classList.remove('morph-open');
          dlg.classList.add('is-closing', 'morph-close');
          ghost.style.transformOrigin = 'center center';
          ghost.style.transition = 'none';
          ghost.style.transform = 'translate3d(0,0,0) scale(1,1)';
          void ghost.offsetWidth;
          let finalizado = false;
          const finalizar = () => {
            if (finalizado) return;
            finalizado = true;
            ghost.removeEventListener('transitionend', onEnd);
            limparGhostModal();
            dlg.classList.remove('is-closing', 'morph-close');
            if (dlg.open) dlg.close();
          };
          const onEnd = e => { if (e.target === ghost && e.propertyName === 'transform') finalizar(); };
          ghost.addEventListener('transitionend', onEnd);
          requestAnimationFrame(() => {
            sheet.style.transition = 'opacity 180ms ease, transform 200ms var(--ease-out)';
            sheet.style.opacity = '0';
            sheet.style.transform = 'scale(.97)';
            ghost.style.transition = 'transform 240ms var(--ease-out)';
            ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
          });
          clearTimeout(dlg._closeT);
          dlg._closeT = setTimeout(finalizar, 260);
          return;
        }
      }
    }
  }
  dlg.classList.add('is-closing');
  clearTimeout(dlg._closeT);
  dlg._closeT = setTimeout(() => {
    dlg.classList.remove('is-closing', 'morph-open', 'morph-close', 'morph-settled');
    if (dlg.id === 'modal') limparGhostModal();
    if (dlg.open) dlg.close();
  }, 165);
}

function iniciarDialogos(){
  document.querySelectorAll('dialog').forEach(dlg => {
    dlg.addEventListener('click', e => { if (e.target === dlg) fecharDialogo(dlg); });
    dlg.addEventListener('cancel', e => {
      e.preventDefault();
      const aberto = dlg.querySelector('.csel.is-open');
      if (aberto) { fecharSelects(); return; }
      fecharDialogo(dlg);
    });
    if (dlg.id === 'modal') dlg.addEventListener('close', () => limparGhostModal());
    if (dlg.id === 'novo') dlg.addEventListener('close', () => { dlg.innerHTML = ''; });
  });
}

/* Estado aberto/fechado por titulo (Saude): o render recria os
   accordions a cada lote/busca e sem guardar o estado a secao que o
   usuario fechou reabria acima da viewport, deslocando a leitura.
   So accordion com data-acc-titulo entra aqui; os das Configuracoes
   continuam nascendo fechados a cada abertura do dialogo. */
const _accEstadoPorTitulo = new Map();
function estadoAccordion(titulo, padrao){
  return _accEstadoPorTitulo.has(titulo) ? _accEstadoPorTitulo.get(titulo) : padrao;
}
function registrarEstadoAccordion(titulo, aberto){
  if (titulo) _accEstadoPorTitulo.set(String(titulo), !!aberto);
}
function iniciarAccordions(){
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-acc-toggle]');
    if (!btn) return;
    const acc = btn.closest('.acc');
    if (!acc) return;
    const open = acc.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(open));
    registrarEstadoAccordion(acc.dataset && acc.dataset.accTitulo, open);
  });
}

function fecharSelects(exceto){
  document.querySelectorAll('.csel.is-open').forEach(c => {
    if (c === exceto) return;
    c.classList.remove('is-open');
    const tr = c.querySelector('.csel-trigger');
    if (tr) tr.setAttribute('aria-expanded', 'false');
    c.querySelectorAll('.csel-opt').forEach(o => { o.tabIndex = -1; });
  });
}

function sincronizarSelect(sel){
  if (!sel) return;
  let wrap = sel.parentElement;
  if (!wrap || !wrap.classList.contains('csel')) {
    wrap = document.createElement('div');
    wrap.className = 'csel' + (sel.classList.contains('larg') ? ' larg' : '') + (sel.closest('.sheet') ? ' csel-inline' : '') + (sel.closest('#massa') ? ' csel-up' : '');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('csel-native');
    const tr = document.createElement('button');
    tr.type = 'button';
    tr.className = 'field csel-trigger';
    tr.setAttribute('aria-haspopup', 'listbox');
    tr.setAttribute('aria-expanded', 'false');
    if (sel.getAttribute('aria-label')) tr.setAttribute('aria-label', sel.getAttribute('aria-label'));
    tr.innerHTML = '<span class="csel-label"></span><svg class="csel-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    const drop = document.createElement('div');
    drop.className = 'csel-drop';
    drop.innerHTML = '<div class="csel-drop-inner"><div class="csel-list" role="listbox"></div></div>';
    wrap.appendChild(tr);
    wrap.appendChild(drop);
  }
  const tr = wrap.querySelector('.csel-trigger');
  const lbl = wrap.querySelector('.csel-label');
  const list = wrap.querySelector('.csel-list');
  const opts = [...sel.options];
  const idx = sel.selectedIndex >= 0 ? sel.selectedIndex : 0;
  const atualOpt = opts[idx];
  const corDe = o => (o && o.dataset && o.dataset.cor) || (o && Object.hasOwn(STATUS_COR, o.textContent) ? STATUS_COR[o.textContent] : '');
  const cntDe = o => (o && o.dataset && o.dataset.cnt) ? `<span class="csel-cnt">${esc(o.dataset.cnt)}</span>` : '';
  const lblDe = o => (o && o.dataset && o.dataset.label) || (o ? o.textContent : '');
  const corAtual = corDe(atualOpt);
  lbl.innerHTML = (corAtual ? `<span class="dot-chip" style="--c:${corAtual}"></span>` : '') + esc(lblDe(atualOpt)) + cntDe(atualOpt);
  tr.disabled = !!sel.disabled;
  if (sel.disabled) { wrap.classList.remove('is-open'); tr.setAttribute('aria-expanded', 'false'); }
  const optTab = wrap.classList.contains('is-open') ? '0' : '-1';
  list.innerHTML = opts.map((o, k) => {
    const t = o.textContent;
    const cor = corDe(o);
    const on = k === idx;
    return `<button type="button" class="csel-opt${on ? ' is-selected' : ''}" role="option" aria-selected="${on}" tabindex="${optTab}" data-csel-idx="${k}"><span class="csel-opt-txt">${cor ? `<span class="dot-chip" style="--c:${cor}"></span>` : ''}${esc(t)}</span>${cntDe(o)}<svg class="csel-check" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3 3 6.6-6.8"/></svg></button>`;
  }).join('');
}

function melhorarSelects(root = document){
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('select.field').forEach(sincronizarSelect);
}

function iniciarSelects(){
  const abrirWrap = (wrap, focarIdx = null) => {
    const tr = wrap?.querySelector('.csel-trigger');
    if (!wrap || !tr || tr.disabled) return;
    fecharSelects(wrap);
    wrap.classList.add('is-open');
    tr.setAttribute('aria-expanded', 'true');
    const opts = [...wrap.querySelectorAll('.csel-opt')];
    opts.forEach(o => { o.tabIndex = 0; });
    if (focarIdx != null && opts.length) {
      const alvo = opts[Math.max(0, Math.min(opts.length - 1, focarIdx))];
      alvo?.focus();
    }
    if (wrap.classList.contains('csel-inline')) {
      setTimeout(() => { wrap.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }, 180);
    }
  };
  document.addEventListener('click', e => {
    const opt = e.target.closest('.csel-opt');
    if (opt) {
      const wrap = opt.closest('.csel');
      const sel = wrap && wrap.querySelector('select.csel-native');
      if (!sel) return;
      const idx = Number(opt.dataset.cselIdx);
      fecharSelects();
      if (!isNaN(idx) && sel.selectedIndex !== idx) {
        sel.selectedIndex = idx;
        sincronizarSelect(sel);
        sel.dispatchEvent(new Event('change', {bubbles: true}));
      } else {
        sincronizarSelect(sel);
      }
      wrap.querySelector('.csel-trigger')?.focus();
      return;
    }
    const tr = e.target.closest('.csel-trigger');
    if (tr) {
      if (tr.disabled) return;
      const wrap = tr.closest('.csel');
      const abrir = !wrap.classList.contains('is-open');
      if (abrir) abrirWrap(wrap);
      else fecharSelects();
      return;
    }
    if (!e.target.closest('.csel')) fecharSelects();
  });
  document.addEventListener('keydown', e => {
    const tr = e.target.closest?.('.csel-trigger');
    if (tr) {
      const wrap = tr.closest('.csel');
      const sel = wrap?.querySelector('select.csel-native');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = sel && sel.selectedIndex >= 0 ? sel.selectedIndex : 0;
        abrirWrap(wrap, cur);
      } else if (e.key === 'Escape' && wrap?.classList.contains('is-open')) {
        e.preventDefault();
        fecharSelects();
      }
      return;
    }
    const opt = e.target.closest?.('.csel-opt');
    if (!opt) return;
    const wrap = opt.closest('.csel');
    const opts = [...wrap.querySelectorAll('.csel-opt')];
    const i = opts.indexOf(opt);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      opts[(i + 1) % opts.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      opts[(i - 1 + opts.length) % opts.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      opts[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      opts[opts.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      fecharSelects();
      wrap.querySelector('.csel-trigger')?.focus();
    } else if (e.key === 'Tab') {
      fecharSelects();
    }
  });
}

function criarPeekRating(container, valorInicial, onChange){
  if (!container) return;
  const notasAsc = [...NOTAS].reverse();
  let atualVal = valorInicial != null && valorInicial !== '' ? Number(valorInicial) : null;
  const starSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95z"/></svg>';
  container.className = 'peek-rating';
  container.innerHTML = `
    <div class="pr-row" role="radiogroup" aria-label="Nota">${notasAsc.map(([v, txt]) =>
      `<button type="button" class="pr-star" role="radio" aria-checked="false" data-val="${v}" title="${esc(txt)}" aria-label="${esc(txt)}">${starSvg}</button>`
    ).join('')}</div>
    <div class="pr-meta"><span class="pr-txt"></span><button type="button" class="link pr-clear" hidden>Limpar</button></div>`;
  const row = container.querySelector('.pr-row');
  const stars = [...row.querySelectorAll('.pr-star')];
  const txtEl = container.querySelector('.pr-txt');
  const clrBtn = container.querySelector('.pr-clear');
  const pintar = (previewVal) => {
    const ref = previewVal !== undefined ? previewVal : atualVal;
    stars.forEach(b => {
      const v = Number(b.dataset.val);
      b.classList.toggle('is-on', ref != null && v <= ref);
      b.setAttribute('aria-checked', String(atualVal != null && v === atualVal));
    });
    txtEl.textContent = ref != null ? NOTA_TXT(ref) : 'Sem nota';
    clrBtn.hidden = atualVal == null;
  };
  const onda = (clientX) => {
    let alvo = null;
    stars.forEach(b => {
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const dist = Math.abs(clientX - cx);
      const prox = Math.max(0, 1 - dist / (r.width * 2.2));
      b.style.setProperty('--pr-y', `${(-prox * 5).toFixed(1)}px`);
      b.style.setProperty('--pr-s', `${(1 + prox * 0.22).toFixed(3)}`);
      if (clientX >= r.left && clientX <= r.right) alvo = Number(b.dataset.val);
    });
    return alvo;
  };
  const limparOnda = () => {
    stars.forEach(b => { b.style.setProperty('--pr-y', '0px'); b.style.setProperty('--pr-s', '1'); });
    pintar(undefined);
  };
  const confirmar = (val) => {
    atualVal = val;
    pintar(undefined);
    if (val != null) {
      const btn = stars.find(b => Number(b.dataset.val) === val);
      if (btn) { btn.classList.remove('is-pop'); void btn.offsetWidth; btn.classList.add('is-pop'); }
    }
    feedbackUI(val === 10 ? 'nota10' : 'tap');
    if (onChange) onChange(atualVal);
  };
  let scrubbing = false;
  let touchTap = null;
  const sheetScroll = () => row.closest('.sheet')?.scrollTop || 0;
  row.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') {
      const btn = e.target.closest('.pr-star');
      touchTap = btn ? {id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), sy: sheetScroll(), val: Number(btn.dataset.val), moved: false} : null;
      return;
    }
    scrubbing = true;
    try { row.setPointerCapture(e.pointerId); } catch(err){}
    const v = onda(e.clientX);
    if (v != null) pintar(v);
  });
  row.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') {
      if (touchTap && e.pointerId === touchTap.id && (Math.hypot(e.clientX - touchTap.x, e.clientY - touchTap.y) > 8 || Math.abs(sheetScroll() - touchTap.sy) > 2)) {
        touchTap.moved = true;
      }
      return;
    }
    const v = onda(e.clientX);
    if (v != null) pintar(v);
  });
  row.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch') {
      if (!touchTap || e.pointerId !== touchTap.id) return;
      const tap = touchTap;
      touchTap = null;
      const dist = Math.hypot(e.clientX - tap.x, e.clientY - tap.y);
      const dur = Date.now() - tap.t;
      const rolou = Math.abs(sheetScroll() - tap.sy) > 2;
      if (!tap.moved && !rolou && dist <= 8 && dur <= 350 && tap.val != null) confirmar(tap.val);
      return;
    }
    if (!scrubbing) return;
    scrubbing = false;
    const v = onda(e.clientX);
    limparOnda();
    if (v != null) confirmar(v);
  });
  row.addEventListener('pointercancel', () => { scrubbing = false; touchTap = null; limparOnda(); });
  row.addEventListener('pointerleave', () => { if (!scrubbing) limparOnda(); });
  row.addEventListener('keydown', e => {
    const idx = stars.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); const n = stars[Math.min(stars.length - 1, idx + 1)]; n.focus(); confirmar(Number(n.dataset.val)); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); const p = stars[Math.max(0, idx - 1)]; p.focus(); confirmar(Number(p.dataset.val)); }
  });
  clrBtn.addEventListener('click', () => confirmar(null));
  pintar(undefined);
}

function definirStatus(key, valor){
  const patch = {s: valor};
  const it = ITEMS.find(x => x.key === key);
  if (!it || atual(it) !== valor) patch.statusEm = Date.now();
  const grp = Object.hasOwn(GRUPO_DE, valor) ? GRUPO_DE[valor] : '';
  if (grp === 'andamento' && it && !it.ini) patch.ini = hojeISO();
  edicoes[key] = {...(Object.hasOwn(edicoes, key) ? edicoes[key] : {}), ...patch};
  gravarEdicoes();
  recarregarItens();
  feedbackUI(grp === 'concluido' ? 'concluir' : 'tap');
}

/* ---------- rolagem infinita (lotes) ----------
   Cada lista em lote (grade, Saude, Concluidas, Conquistas, dialogo de
   conquistas) registra um callback por chave e poe um sentinela no fim
   do lote visivel, antes do botao "Mostrar mais" (que fica como
   fallback: acessibilidade e navegador sem IntersectionObserver).
   Ao aproximar do fim da tela (rootMargin de 600px so embaixo), o
   observer dispara UMA vez, se desconecta e o callback cresce o
   limite e re-renderiza; o novo render cria o proximo sentinela. Fim
   da lista = sem sentinela, sem observer, sem loop. Trocar
   busca/filtro reseta o limite (como ja fazia) e o render troca os
   sentinelas: observer de elemento que saiu do DOM e desconectado
   aqui, sem duplicar. Sentinela dentro de container rolavel (corpo
   do dialogo de conquistas) usa o container como root: sem isso a
   margem era recortada pelo container e nao havia antecipacao. */
const _loteCallbacks = new Map();
const _loteObservers = new Map();
function registrarLoteInfinito(chave, fn){ _loteCallbacks.set(chave, fn); }
function sentinelaLoteHtml(chave, estiloExtra){
  return `<div data-lote-sentinela="${esc(chave)}" aria-hidden="true" style="height:1px;${estiloExtra || ''}"></div>`;
}
function ativarSentinelasLote(raiz){
  for (const [chave, reg] of [..._loteObservers]) {
    if (!reg.el.isConnected) { reg.obs.disconnect(); _loteObservers.delete(chave); }
  }
  if (!raiz || typeof IntersectionObserver === 'undefined') return 0;
  let ativados = 0;
  raiz.querySelectorAll('[data-lote-sentinela]').forEach(el => {
    const chave = el.dataset.loteSentinela;
    const fn = _loteCallbacks.get(chave);
    if (!fn) return;
    const antigo = _loteObservers.get(chave);
    if (antigo && antigo.el === el) return;
    if (antigo) antigo.obs.disconnect();
    let disparou = false;
    let obs = null;
    try {
      const root = (typeof el.closest === 'function'
        && el.closest('[data-lote-root], .conq-dlg-body')) || null;
      obs = new IntersectionObserver(entradas => {
        /* Guardas de contexto: callback de observer substituido,
           sentinela fora do DOM ou entrada de outro elemento nao
           carrega lote (defesa em profundidade alem da spec do IO). */
        if (disparou || _loteObservers.get(chave)?.obs !== obs || !el.isConnected) return;
        if (!entradas.some(e => e.isIntersecting && (!e.target || e.target === el))) return;
        disparou = true;
        obs.disconnect();
        if (_loteObservers.get(chave)?.obs === obs) _loteObservers.delete(chave);
        fn();
      }, {root, rootMargin: '0px 0px 600px 0px'});
      obs.observe(el);
    } catch {
      /* Observer quebrado nao derruba o render: o botao "Mostrar
         mais" segue como caminho do lote. */
      if (obs) { try { obs.disconnect(); } catch {} }
      return;
    }
    _loteObservers.set(chave, {obs, el});
    ativados++;
  });
  return ativados;
}
