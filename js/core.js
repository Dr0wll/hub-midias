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

const NOVOS_KEY = 'hub-midias-novos-v1', EDICOES_KEY = 'hub-midias-edicoes-v1', STATUS_ANTIGO_KEY = 'hub-midias-status-v1', NOTA_MIG_KEY = 'hub-midias-notas-10-v1';
function lerJSON(k, d){ try { return JSON.parse(localStorage.getItem(k) || JSON.stringify(d)); } catch(e){ return d; } }
function gravarJSON(k, v){
  try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){}
  if ((SYNC_KEYS_LIST || []).includes(k) && typeof agendarEnvio === 'function') agendarEnvio(k);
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
let novos = lerJSON(NOVOS_KEY, []).map(n => ({...n, key: n.key || (n.c + '|' + n.t)}));
let edicoes = lerJSON(EDICOES_KEY, {});
const statusAntigo = lerJSON(STATUS_ANTIGO_KEY, {});
if (Object.keys(statusAntigo).length) {
  Object.keys(statusAntigo).forEach(k => { edicoes[k] = {...(edicoes[k] || {}), s: statusAntigo[k]}; });
  gravarJSON(EDICOES_KEY, edicoes);
  try { localStorage.removeItem(STATUS_ANTIGO_KEY); } catch(e){}
}
try {
  if (!localStorage.getItem(NOTA_MIG_KEY)) {
    if (migrarNotasObjeto(edicoes, novos)) {
      localStorage.setItem(EDICOES_KEY, JSON.stringify(edicoes));
      localStorage.setItem(NOVOS_KEY, JSON.stringify(novos));
    }
    localStorage.setItem(NOTA_MIG_KEY, '1');
  }
} catch(e){}
const PERFIL_KEY = 'hub-midias-perfil-v1';
let perfil = lerJSON(PERFIL_KEY, {});
function chaveParNaoDup(k1, k2){
  const a = String(k1 || '').trim(), b = String(k2 || '').trim();
  if (!a || !b || a === b) return '';
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}
function lerParesNaoDuplicados(){
  const pares = new Set();
  const lista = Array.isArray(perfil?.naoDuplicados) ? perfil.naoDuplicados : [];
  for (const ent of lista) {
    if (!ent) continue;
    if (typeof ent === 'object' && !Array.isArray(ent) && ent.a && ent.b) {
      const ch = chaveParNaoDup(ent.a, ent.b);
      if (ch) pares.add(ch);
    } else {
      const ids = Array.isArray(ent) ? ent : (Array.isArray(ent.ids) ? ent.ids : null);
      if (!ids || ids.length < 2) continue;
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const ch = chaveParNaoDup(ids[i], ids[j]);
          if (ch) pares.add(ch);
        }
      }
    }
  }
  return pares;
}
function saoNaoDuplicados(k1, k2, paresOpt){
  const ch = chaveParNaoDup(k1, k2);
  if (!ch) return false;
  return (paresOpt || lerParesNaoDuplicados()).has(ch);
}
function salvarParesNaoDuplicados(paresSet){
  if (!perfil || typeof perfil !== 'object' || Array.isArray(perfil)) perfil = {};
  const arr = [...paresSet].sort().map(ch => {
    const [a, b] = ch.split('\0');
    return {a, b};
  });
  if (arr.length) perfil.naoDuplicados = arr;
  else delete perfil.naoDuplicados;
  gravarJSON(PERFIL_KEY, perfil);
}
function marcarNaoDuplicados(keys){
  const uniq = [...new Set((keys || []).map(k => String(k || '').trim()).filter(Boolean))];
  if (uniq.length < 2) return false;
  const pares = lerParesNaoDuplicados();
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      const ch = chaveParNaoDup(uniq[i], uniq[j]);
      if (ch) pares.add(ch);
    }
  }
  salvarParesNaoDuplicados(pares);
  return true;
}
function desmarcarNaoDuplicados(keys){
  const uniq = [...new Set((keys || []).map(k => String(k || '').trim()).filter(Boolean))];
  if (uniq.length < 2) return false;
  const pares = lerParesNaoDuplicados();
  let mudou = false;
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      const ch = chaveParNaoDup(uniq[i], uniq[j]);
      if (ch && pares.delete(ch)) mudou = true;
    }
  }
  if (mudou) salvarParesNaoDuplicados(pares);
  return mudou;
}
let ITEMS = [];
function recarregarItens(){
  ITEMS = novos
    .map(n => {
      const key = n.key || (n.c + '|' + n.t);
      return {...n, ...(edicoes[key] || {}), key, novo: true};
    })
    .filter(x => !x.removido);
}
function gravarEdicoes(){ gravarJSON(EDICOES_KEY, edicoes); }
recarregarItens();
const st = {cat:'jogo', grp:'todos', tipo:'todos', q:'', ord:'titulo', dir:'asc', tag:'', onde:'', ondeExact:false, notaFiltro:'', extra:'', sel:false, selecionados:new Set()};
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
const FILTRO_PADRAO = {grp:'todos', tipo:'todos', ord:'titulo', dir:'asc', q:'', tag:'', onde:'', ondeExact:false, notaFiltro:'', extra:''};
const ORDS_VALIDOS = ['titulo','nota','lancamento','conclusao','status','prioridade','adicao','interacao','tempoFila'];
const OCULTAR_DLCS_PADRAO = ['todos', 'Concluído', 'Abandonado'];
let prefs = {mostrarMeta: false, ocultarDlcs: false, ocultarDlcsEm: null, tema: 'oled', densidade: 'padrao', tituloHub: '', tagsRecentes: [], buscasRecentes: [], mostrarStatusTexto: false, dockExtra: '', ultimoBackupEm: 0, feedbackSensorial: false, conquistasAtivo: false, autoPlatina: true, ...lerJSON(PREFS_KEY, {})};
const conquistasAtivo = () => !!prefs.conquistasAtivo;
const tituloHubAtual = () => (prefs.tituloHub && prefs.tituloHub.trim()) || 'Trove';
const tituloOrd = i => (i && i.tOrd && i.tOrd.trim()) || (i ? i.t : '');
const COLLATOR_ORD = new Intl.Collator('pt-BR', {numeric: true});
const normOrd = s => String(s == null ? '' : s).replace(/\s*&\s*/g, ' e ').replace(/\s+/g, ' ').trim();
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
function registrarBuscaRecente(termo){
  const t = String(termo || '').trim();
  if (!t || t.length < 2) return;
  const atualLista = Array.isArray(prefs.buscasRecentes) ? prefs.buscasRecentes : [];
  prefs.buscasRecentes = [t, ...atualLista.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 5);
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

function concluirHoje(key){
  const i = ITEMS.find(x => x.key === key);
  if (!i) return;
  const stConcl = CATS[i.c]?.concl || 'Zerado';
  const hoje = hojeISO();
  const prevEd = edicoes[key] ? JSON.parse(JSON.stringify(edicoes[key])) : null;
  const agora = Date.now();
  const patch = {s: stConcl, k: hoje, ultimaInteracao: agora};
  if (atual(i) !== stConcl) patch.statusEm = agora;
  edicoes[key] = {...(edicoes[key] || {}), ...patch};
  gravarEdicoes();
  recarregarItens();
  render();
  if (modalKey === key && modalAberto()) preencherSheet(key);
  feedbackUI('concluir');
  toast(`“${i.t}” marcado como ${stConcl.toLowerCase()} em ${fmtData(hoje)}.`, {
    onUndo: () => {
      if (prevEd) edicoes[key] = prevEd;
      else delete edicoes[key];
      gravarEdicoes();
      recarregarItens();
      render();
      if (modalKey === key && modalAberto()) preencherSheet(key);
      toast('Alteração desfeita.');
    }
  });
}
function aplicarTema(temaOpt){
  const t = ['oled', 'graphite', 'paper'].includes(temaOpt || prefs.tema) ? (temaOpt || prefs.tema) : 'oled';
  document.documentElement.dataset.tema = t;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = t === 'paper' ? '#f5f5f4' : (t === 'graphite' ? '#121214' : '#000000');
  aplicarCoresAbas((perfil && perfil.coresAbas) || prefs.coresAbas);
  if (typeof atualizarFaviconDinamico === 'function') atualizarFaviconDinamico();
}
const ocultarDlcsLista = () => Array.isArray(prefs.ocultarDlcsEm) ? prefs.ocultarDlcsEm : OCULTAR_DLCS_PADRAO;
const ocultarDlcNoFiltro = grp => !!(prefs.ocultarDlcs && ocultarDlcsLista().includes(grp));
let vistas = lerJSON(VISTAS_KEY, {});
if (!vistas || typeof vistas !== 'object') vistas = {};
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
  const catsValidas = ['jogo','audiovisual','livro','colecoes','conquistas','concluidas','saude'];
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
    const cov = img.closest ? img.closest('.cover') : null;
    if (img.complete && img.naturalWidth > 0) {
      if (cov) cov.classList.remove('is-loading');
      return;
    }
    img.classList.add('is-fade');
    const fim = () => {
      img.classList.remove('is-fade');
      if (cov) cov.classList.remove('is-loading');
    };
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
  else if (/mzstatic\.com/i.test(s)) s = s.replace(/\/(\d+)x(\d+)bb\./i, (m, w, h) => (Number(w) < 600 || Number(h) < 600) ? '/600x600bb.' : m);
  return s;
}
const capaDe = i => melhorarUrlCapa(i.capa || (capas[i.key] && typeof capas[i.key] === 'object' ? capas[i.key].u : (typeof capas[i.key] === 'string' ? capas[i.key] : '')));
const grupo = i => GRUPO_DE[atual(i)] || 'fila';
const TIPO_NORM_MAP = {
  filme: 'Filme',
  serie: 'Série',
  anime: 'Anime',
  manga: 'Mangá',
  manhwa: 'Manhwa',
  webtoon: 'Webtoon',
  livro: 'Livro',
  hq: 'HQ',
  jogo: 'Jogo',
  dlc: 'DLC'
};
const tipoOf = i => {
  if (!i) return undefined;
  const raw = i.c === 'jogo' ? (i.tipo || 'Jogo') : i.tipo;
  if (!raw || typeof raw !== 'string') return raw;
  const k = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return TIPO_NORM_MAP[k] || raw;
};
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
const dlcsDe = key => ITEMS.filter(x => ehDlc(x) && x.base === key);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtNota = n => n.toString().replace('.', ',');
const fmtData = s => {
  if (!s) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const mm = /^(\d{4})-(\d{2})$/.exec(s);
  return mm ? `${mm[2]}/${mm[1]}` : s;
};
const normBusca = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ROMANO_SIGLA = {ii:'2', iii:'3', iv:'4', v:'5', vi:'6', vii:'7', viii:'8', ix:'9', x:'10'};
const SIGLA_ARTIGOS = new Set(['the', 'a', 'an', 'o', 'os', 'as']);
const SIGLA_CONECTORES = new Set(['part', 'parte', 'episode', 'episodio', 'chapter', 'capitulo', 'vol', 'volume']);
function siglasDe(texto){
  const palavras = String(texto ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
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
  const q = normBusca(termo);
  if (!q) return true;
  const t = normBusca(texto);
  const qFlat = q.replace(/ /g, '');
  if (t.includes(q) || t.replace(/ /g, '').includes(qFlat)) return true;
  if (qFlat.length >= 2) {
    const sigs = siglasDe(texto);
    return sigs.some(s => qFlat.length === 2 ? s.startsWith(qFlat) : s.includes(qFlat));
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
function interpretarOperadoresBusca(raw){
  const tokens = String(raw || '').trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const ops = [];
  const texto = [];
  for (const tkRaw of tokens) {
    const tk = tkRaw.replace(/^"(.*)"$/, '$1');
    const m = /^([a-zA-Zçãõáéíóúâêô]+)(>=|<=|>|<|:)(.+)$/.exec(tk);
    if (!m) { texto.push(tk); continue; }
    const k = normBusca(m[1]);
    const op = m[2];
    const vRaw = String(m[3] || '').replace(/^"(.*)"$/, '$1').trim();
    const v = normBusca(vRaw);
    if (['nota', 'ano', 'concl', 'concluido', 'sem', 'horas', 'dur', 'tag', 'onde', 'status', 'tipo'].includes(k)) {
      ops.push({k, op, v, vRaw});
    } else {
      texto.push(tk);
    }
  }
  return {ops, texto: texto.join(' ').trim()};
}
function casaOperadorBusca(i, {k, op, v, vRaw}){
  const cmpNum = (val, target) => {
    if (val == null || Number.isNaN(val) || Number.isNaN(target)) return false;
    if (op === '>=') return val >= target;
    if (op === '<=') return val <= target;
    if (op === '>') return val > target;
    if (op === '<') return val < target;
    return val === target;
  };
  if (k === 'nota') {
    if (v === 'sem' || v === 'none' || v === 'null') return i.n == null;
    if (i.n == null) return false;
    const target = Number(vRaw.replace(',', '.'));
    if (Number.isFinite(target)) return cmpNum(Number(i.n), target);
    return casaTexto(NOTA_TXT(Number(i.n)), vRaw);
  }
  if (k === 'ano') {
    const target = Number(vRaw);
    const anoItem = i.l ? Number(String(i.l).slice(0, 4)) : NaN;
    return Number.isFinite(target) && Number.isFinite(anoItem) ? cmpNum(anoItem, target) : false;
  }
  if (k === 'concl' || k === 'concluido') {
    const dt = String(i.k || '').trim();
    if (!dt) return false;
    if (/^\d{4}$/.test(vRaw)) return dt.startsWith(vRaw);
    return dt.includes(vRaw);
  }
  if (k === 'sem') {
    if (v === 'capa') return !(typeof capaDe === 'function' ? capaDe(i) : '');
    if (v === 'nota') return i.n == null;
    if (v === 'data' || v === 'concl') return !i.k && grupo(i) === 'concluido';
    if (v === 'tag' || v === 'tags') return !(i.tags && i.tags.length);
    if (v === 'onde') return !i.onde || !String(i.onde).trim();
    return false;
  }
  if (k === 'horas' || k === 'dur') {
    const h = i.horasEst != null && i.horasEst !== '' ? Number(i.horasEst) : NaN;
    const target = Number(vRaw.replace(',', '.'));
    return Number.isFinite(h) && Number.isFinite(target) ? cmpNum(h, target) : false;
  }
  if (k === 'tag') return (i.tags || []).some(t => casaTexto(t, vRaw));
  if (k === 'onde') return v === 'sem' ? (!i.onde || !String(i.onde).trim()) : casaTexto(i.onde || '', vRaw);
  if (k === 'status') return casaTexto(atual(i) || '', vRaw);
  if (k === 'tipo') return casaTexto(tipoOf(i) || '', vRaw);
  return true;
}
const casaBusca = i => {
  if (st.extra) {
    const [campo, ...resto] = st.extra.split('|');
    const valor = resto.join('|');
    const lista = campo === 'genero' ? (i.generosExtra || []) : campo === 'dev' ? (i.devExtra || []) : (i.estudioExtra || []);
    return lista.some(v => normBusca(v) === normBusca(valor));
  }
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
  if (!q) return true;
  if (/[><:]/.test(q)) {
    const {ops, texto} = interpretarOperadoresBusca(q);
    if (ops.length) {
      if (!ops.every(o => casaOperadorBusca(i, o))) return false;
      return !texto || casaTexto(i.t, texto) || (!!i.tOrd && casaTexto(i.tOrd, texto));
    }
  }
  return casaTexto(i.t, q) || (!!i.tOrd && casaTexto(i.tOrd, q));
};
const doCat = i => st.cat === 'todos' || st.cat === 'saude' || st.cat === 'concluidas' || st.cat === 'colecoes' || i.c === st.cat;

function toast(msg, opts = null){
  const t = document.getElementById('toast');
  if (!t) return;
  const o = (opts && typeof opts === 'object') ? opts : null;
  const dur = (o && Number(o.duration)) || (o && typeof o.onUndo === 'function' ? 5200 : 2600);
  if (o && typeof o.onUndo === 'function') {
    t.classList.add('has-undo');
    t.innerHTML = `<span class="toast-msg">${esc(msg)}</span><button type="button" class="toast-undo">${esc(o.undoLabel || 'Desfazer')}</button>`;
    const btn = t.querySelector('.toast-undo');
    if (btn) btn.addEventListener('click', () => {
      clearTimeout(toast._t);
      t.classList.remove('on', 'has-undo');
      try { o.onUndo(); } catch {}
    }, {once: true});
  } else {
    t.classList.remove('has-undo');
    t.textContent = msg;
  }
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on', 'has-undo'), dur);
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
  if (typeof onDialogoFechouHist === 'function') onDialogoFechouHist(dlg);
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

function iniciarAccordions(){
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-acc-toggle]');
    if (!btn) return;
    const acc = btn.closest('.acc');
    if (!acc) return;
    const open = acc.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(open));
  });
}

function fecharSelects(exceto){
  document.querySelectorAll('.csel.is-open').forEach(c => {
    if (c === exceto) return;
    c.classList.remove('is-open');
    const tr = c.querySelector('.csel-trigger');
    if (tr) tr.setAttribute('aria-expanded', 'false');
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
  const corDe = o => (o && o.dataset && o.dataset.cor) || (o ? STATUS_COR[o.textContent] : '');
  const cntDe = o => (o && o.dataset && o.dataset.cnt) ? `<span class="csel-cnt">${esc(o.dataset.cnt)}</span>` : '';
  const lblDe = o => (o && o.dataset && o.dataset.label) || (o ? o.textContent : '');
  const corAtual = corDe(atualOpt);
  lbl.innerHTML = (corAtual ? `<span class="dot-chip" style="--c:${corAtual}"></span>` : '') + esc(lblDe(atualOpt)) + cntDe(atualOpt);
  tr.disabled = !!sel.disabled;
  if (sel.disabled) { wrap.classList.remove('is-open'); tr.setAttribute('aria-expanded', 'false'); }
  list.innerHTML = opts.map((o, k) => {
    const t = o.textContent;
    const cor = corDe(o);
    const on = k === idx;
    return `<button type="button" class="csel-opt${on ? ' is-selected' : ''}" role="option" aria-selected="${on}" data-csel-idx="${k}"><span class="csel-opt-txt">${cor ? `<span class="dot-chip" style="--c:${cor}"></span>` : ''}${esc(t)}</span>${cntDe(o)}<svg class="csel-check" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3 3 6.6-6.8"/></svg></button>`;
  }).join('');
}

function melhorarSelects(root = document){
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('select.field').forEach(sincronizarSelect);
}

function iniciarSelects(){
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
      fecharSelects(abrir ? wrap : null);
      wrap.classList.toggle('is-open', abrir);
      tr.setAttribute('aria-expanded', String(abrir));
      if (abrir && wrap.classList.contains('csel-inline')) {
        setTimeout(() => { wrap.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }, 180);
      }
      return;
    }
    if (!e.target.closest('.csel')) fecharSelects();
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
  if (GRUPO_DE[valor] === 'andamento' && it && !it.ini) patch.ini = hojeISO();
  edicoes[key] = {...(edicoes[key] || {}), ...patch};
  gravarEdicoes();
  recarregarItens();
  feedbackUI(GRUPO_DE[valor] === 'concluido' ? 'concluir' : 'tap');
}

