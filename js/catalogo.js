/* ---------- construção dos controles ---------- */
let ultimaCatCatalogo = 'jogo';
function atualizarBotoesTopo(){
  const ativo = typeof conquistasAtivo === 'function' && conquistasAtivo();
  const abConq = document.getElementById('abrirConquistas');
  if (abConq) abConq.hidden = !ativo;
  const exConq = document.getElementById('extrasConquistas');
  if (exConq) exConq.hidden = !ativo;
  const exBtn = document.getElementById('extrasBtn');
  if (exBtn) exBtn.classList.toggle('is-on', st.cat === 'saude' || st.cat === 'concluidas' || st.cat === 'conquistas' || st.cat === 'colecoes');
  const exMenu = document.getElementById('extrasMenu');
  if (exMenu) {
    exMenu.querySelectorAll('[data-extra-cat]').forEach(b => {
      if (b.dataset.extraCat === st.cat) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }
}
function iniciarExtrasMenu(){
  const wrap = document.getElementById('extrasWrap');
  const btn = document.getElementById('extrasBtn');
  const menu = document.getElementById('extrasMenu');
  if (!wrap || !btn || !menu || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  const fechar = (focar = false) => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (focar) btn.focus();
  };
  btn.addEventListener('click', e => {
    e.stopPropagation();
    const abrir = menu.hidden;
    if (abrir) atualizarBotoesTopo();
    menu.hidden = !abrir;
    btn.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  });
  menu.addEventListener('click', e => {
    const item = e.target.closest('[data-extra-cat]');
    if (!item) return;
    const cat = item.dataset.extraCat;
    fechar();
    if (cat === 'conquistas') {
      if (typeof conquistasAtivo === 'function' && !conquistasAtivo()) return;
      salvarVista();
      aplicarVistaCat('conquistas');
      render();
      return;
    }
    if (cat === 'saude' || cat === 'concluidas' || cat === 'colecoes') {
      if (cat === 'colecoes' && typeof colUI !== 'undefined' && colUI) colUI.ativaId = null;
      st.cat = cat;
      st.grp = 'todos';
      render();
    }
  });
  document.addEventListener('click', e => {
    if (!menu.hidden && !wrap.contains(e.target)) fechar();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) fechar(true);
  });
}
function iniciarFiltrosRecolhiveis(){
  const barra = document.getElementById('barra');
  const btn = document.getElementById('filtrosTog');
  if (!barra || !btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  // tipos moram dentro da grade de ferramentas: no celular o painel
  // inteiro fica embaixo e cresce pra cima, tipos inclusos
  const tipoBar = document.getElementById('tipoBar');
  const catTools = document.getElementById('catTools');
  if (tipoBar && catTools && tipoBar.parentElement !== catTools) catTools.appendChild(tipoBar);
  // no celular, status/Nome/duelo/atualizar moram no painel de baixo
  // junto do resto dos filtros; no desktop voltam pra barra do topo
  const barTop = barra.querySelector('.bar-top');
  const barTopRight = barra.querySelector('.bar-top-right');
  const statusSel = document.getElementById('statusSel');
  const conqFiltroSel = document.getElementById('conqFiltroSel');
  const extras = ['atualizarDatas','toggleNomesWrap','dueloBtn']
    .map(id => document.getElementById(id)).filter(Boolean);
  if (barTop && barTopRight && statusSel && catTools) {
    const mq = window.matchMedia('(max-width:640px)');
    const posicionar = () => {
      const statusNode = statusSel.closest('.csel') || statusSel;
      statusNode.classList.add('status-movel');
      if (mq.matches) {
        catTools.append(statusNode, ...extras);
      } else {
        const conqNode = conqFiltroSel
          ? (conqFiltroSel.closest('.csel') || conqFiltroSel) : null;
        barTop.insertBefore(statusNode, conqNode);
        barTopRight.prepend(...extras);
      }
    };
    posicionar();
    if (mq.addEventListener) mq.addEventListener('change', posicionar);
  }
  let aberto = false;
  try { aberto = localStorage.getItem('hub-filtros-abertos-v1') === '1'; } catch {}
  const aplicar = () => {
    barra.classList.toggle('filtros-abertos', aberto);
    btn.setAttribute('aria-expanded', String(aberto));
  };
  aplicar();
  btn.addEventListener('click', () => {
    aberto = !aberto;
    try { localStorage.setItem('hub-filtros-abertos-v1', aberto ? '1' : '0'); } catch {}
    aplicar();
  });
}
function montarCategorias(){
  const ordem = [['jogo','Jogos','Jogos'],['audiovisual','Audiovisual','Audiovisual'],['livro','Leitura','Leitura']];
  const pin = (typeof prefs !== 'undefined' && prefs && prefs.dockExtra) ? prefs.dockExtra : '';
  const extraLabels = {concluidas:['Concluídas','Concl.'], conquistas:['Conquistas','Conq.'], colecoes:['Listas','Listas'], saude:['Saúde','Saúde']};
  if (pin && extraLabels[pin] && (pin !== 'conquistas' || (typeof conquistasAtivo === 'function' && conquistasAtivo()))) {
    ordem.push([pin, extraLabels[pin][0], extraLabels[pin][1]]);
  }
  const catsEl = document.getElementById('cats');
  catsEl.innerHTML = '<span class="seg-ind" aria-hidden="true"></span>' + ordem.map(([k, l, s]) =>
    `<button class="pill" type="button" data-cat="${k}" aria-pressed="false"><span class="pill-roll"><span class="pill-lbl"><span class="cat-full">${esc(l)}</span><span class="cat-short">${esc(s)}</span><span class="n"></span></span><span class="pill-lbl-h" aria-hidden="true"><span class="cat-full">${esc(l)}</span><span class="cat-short">${esc(s)}</span><span class="n-h"></span></span></span><span class="pill-dot" aria-hidden="true"></span></button>`
  ).join('');
  if (!catsEl.dataset.bound) {
    catsEl.dataset.bound = '1';
    catsEl.addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      if (['jogo','audiovisual','livro'].includes(b.dataset.cat)) ultimaCatCatalogo = b.dataset.cat;
      if (b.dataset.cat === 'colecoes' && typeof colUI !== 'undefined' && colUI) colUI.ativaId = null;
      salvarVista();
      aplicarVistaCat(b.dataset.cat);
      render();
    });
  }
  iniciarExtrasMenu();
  atualizarBotoesTopo();
}
function atualizarIndicador(seg, selector){
  if (!seg) return;
  const ind = seg.querySelector('.seg-ind');
  const ativo = seg.querySelector(`${selector}[aria-pressed="true"]`);
  if (!ind) return;
  if (!ativo) { ind.style.opacity = '0'; return; }
  ind.style.width = ativo.offsetWidth + 'px';
  ind.style.transform = `translateX(${ativo.offsetLeft}px)`;
  ind.style.opacity = '1';
  if (seg.scrollWidth > seg.clientWidth + 2) {
    const left = ativo.offsetLeft - 8, right = ativo.offsetLeft + ativo.offsetWidth + 8;
    if (left < seg.scrollLeft) seg.scrollTo({left: Math.max(0, left), behavior: 'smooth'});
    else if (right > seg.scrollLeft + seg.clientWidth) seg.scrollTo({left: right - seg.clientWidth, behavior: 'smooth'});
  }
}
function atualizarIndicadores(){
  atualizarIndicador(document.getElementById('cats'), '[data-cat]');
}
function tagsTodas(){
  return [...new Set(ITEMS.flatMap(i => i.tags || []))].sort((a, b) => cmpOrd(a, b));
}
function ondesTodas(){
  return [...new Set(ITEMS.map(i => (i.onde || '').trim()).filter(Boolean))].sort((a, b) => cmpOrd(a, b));
}
function atualizarSugestoes(){
  const inp = document.getElementById('q'), box = document.getElementById('tagsSug');
  if (!inp || !box) return;
  const v = inp.value;
  if (!v) {
    const recentes = Array.isArray(prefs?.buscasRecentes) ? prefs.buscasRecentes.slice(0, 6) : [];
    const tagCount = new Map();
    ITEMS.forEach(i => (i.tags || []).forEach(t => tagCount.set(t, (tagCount.get(t) || 0) + 1)));
    const topTags = [...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
    const ops = [
      ['nota>=9', 'Nota 9 ou maior'],
      ['sem:capa', 'Sem capa'],
      ['sem:nota', 'Sem nota'],
      ['horas<=10', 'Até 10h'],
      ['concl:' + new Date().getFullYear(), 'Concluídas este ano']
    ];
    let html = '';
    if (recentes.length) {
      html += '<div class="sug-head">Buscas recentes</div>' + recentes.map(r => `<button type="button" role="option" data-busca-rec="${esc(r)}"><span>${esc(r)}</span><small>recente</small></button>`).join('');
    }
    if (topTags.length) {
      html += '<div class="sug-head">Tags populares</div>' + topTags.map(t => `<button type="button" role="option" data-tag="${esc(t)}"><span>#${esc(t)}</span><small>${tagCount.get(t)}</small></button>`).join('');
    }
    html += '<div class="sug-head">Operadores rápidos</div>' + ops.map(([c, d]) => `<button type="button" role="option" data-busca-rec="${esc(c)}"><span><code>${esc(c)}</code></span><small>${esc(d)}</small></button>`).join('');
    box.innerHTML = html;
    box.hidden = false;
    return;
  }
  if (!/^[#@*]/.test(v)) { box.hidden = true; return; }
  const modo = v[0];
  const termo = v.slice(1).trim();
  if (modo === '#') {
    const tags = tagsTodas().filter(t => casaTexto(t, termo));
    box.innerHTML = tags.length
      ? '<div class="sug-head">Tags</div>' + tags.map(t => `<button type="button" role="option" data-tag="${esc(t)}"><span>#${esc(t)}</span></button>`).join('')
      : '<p class="vazio">Nenhuma tag encontrada. Adicione tags pelo "Editar mídia".</p>';
  } else if (modo === '@') {
    const lista = ondesTodas().filter(o => casaTexto(o, termo));
    const ops = [
      ...lista.map(o => `<button type="button" role="option" data-onde="${esc(o)}"><span>@${esc(o)}</span></button>`),
      ...(casaTexto('sem plataforma', termo) ? ['<button type="button" role="option" data-onde="__sem__"><span>@sem</span><small>Sem plataforma</small></button>'] : [])
    ];
    box.innerHTML = ops.length
      ? '<div class="sug-head">Onde (plataforma ou serviço)</div>' + ops.join('')
      : '<p class="vazio">Nenhuma plataforma encontrada. Preencha "Onde" pelo "Editar mídia".</p>';
  } else {
    const atalhos = [
      ['9+', 'Excelente ou maior'],
      ['8+', 'Muito bom ou maior'],
      ['sem', 'Sem nota']
    ];
    const items = [
      ...atalhos.filter(([c, d]) => !termo || c.includes(termo.toLowerCase()) || casaTexto(d, termo))
        .map(([c, d]) => `<button type="button" role="option" data-nota="${esc(c)}"><span>*${esc(c)}</span><small>${esc(d)}</small></button>`),
      ...NOTAS.filter(([val, txt]) => !termo || String(val).includes(termo.toLowerCase()) || casaTexto(txt, termo))
        .map(([val, txt]) => `<button type="button" role="option" data-nota="${val}"><span>*${val}</span><small>${esc(txt)}</small></button>`)
    ];
    box.innerHTML = items.length
      ? '<div class="sug-head">Notas (1 a 10, 8+ ou sem)</div>' + items.join('')
      : '<p class="vazio">Use *1 a *10, *8+, *sem ou o nome da nota.</p>';
  }
  box.hidden = false;
}
function montarBusca(){
  const inp = document.getElementById('q');
  let tBusca = 0;
  inp.addEventListener('input', () => {
    const val = inp.value;
    st.tag = ''; st.onde = ''; st.ondeExact = false; st.notaFiltro = ''; st.q = '';
    if (val.startsWith('#')) st.tag = val.slice(1).trim();
    else if (val.startsWith('@')) {
      const t = val.slice(1).trim();
      st.onde = t.toLowerCase() === 'sem' ? '__sem__' : t;
    } else if (val.startsWith('*')) st.notaFiltro = val.slice(1).trim();
    else st.q = val;
    atualizarSugestoes();
    clearTimeout(tBusca);
    if (!val) render();
    else tBusca = setTimeout(render, 100);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Escape') document.getElementById('tagsSug').hidden = true;
    if (e.key === 'Enter' && inp.value.trim()) {
      if (typeof registrarBuscaRecente === 'function') registrarBuscaRecente(inp.value.trim());
      document.getElementById('tagsSug').hidden = true;
    }
  });
  inp.addEventListener('blur', () => setTimeout(() => { document.getElementById('tagsSug').hidden = true; }, 150));
  inp.addEventListener('focus', () => atualizarSugestoes());
  document.getElementById('tagsSug').addEventListener('click', e => {
    const bRec = e.target.closest('[data-busca-rec]');
    const bTag = e.target.closest('[data-tag]');
    const bOnde = e.target.closest('[data-onde]');
    const bNota = e.target.closest('[data-nota]');
    if (!bRec && !bTag && !bOnde && !bNota) return;
    st.tag = ''; st.onde = ''; st.ondeExact = false; st.notaFiltro = ''; st.q = '';
    if (bRec) {
      const r = bRec.dataset.buscaRec;
      inp.value = r;
      if (r.startsWith('#')) st.tag = r.slice(1).trim();
      else if (r.startsWith('@')) st.onde = r.slice(1).trim();
      else if (r.startsWith('*')) st.notaFiltro = r.slice(1).trim();
      else st.q = r;
    } else if (bTag) {
      st.tag = bTag.dataset.tag;
      inp.value = '#' + st.tag;
    } else if (bOnde) {
      st.onde = bOnde.dataset.onde;
      st.ondeExact = st.onde !== '__sem__';
      inp.value = '@' + (st.onde === '__sem__' ? 'sem' : st.onde);
    } else if (bNota) {
      st.notaFiltro = bNota.dataset.nota;
      inp.value = '*' + st.notaFiltro;
    }
    if (typeof registrarBuscaRecente === 'function' && inp.value.trim()) registrarBuscaRecente(inp.value.trim());
    document.getElementById('tagsSug').hidden = true;
    render();
  });
  document.getElementById('statusSel').addEventListener('change', e => {
    salvarVista();
    st.grp = e.target.value;
    aplicarOrdemStatus(st.cat, st.grp);
    render();
  });
  document.getElementById('tipoBar')?.addEventListener('click', e => {
    const b = e.target.closest('[data-tipo-filtro]'); if (!b) return;
    st.tipo = b.dataset.tipoFiltro;
    render();
  });
  document.getElementById('ord').addEventListener('change', e => { st.ord = e.target.value; render(); });
  document.getElementById('ordemDir').addEventListener('click', () => { st.dir = st.dir === 'asc' ? 'desc' : 'asc'; render(); });
  document.getElementById('limparFiltros').addEventListener('click', () => {
    Object.assign(st, {...FILTRO_PADRAO});
    sincronizarCamposToolbar();
    salvarVista();
    render();
  });
  document.getElementById('novoBtn').addEventListener('click', abrirNovo);
  document.getElementById('atualizarDatas').addEventListener('click', atualizarDatas);
  document.getElementById('dueloBtn').addEventListener('click', abrirDuelo);
  document.getElementById('abrirConfig').addEventListener('click', () => {
    const cfg = document.getElementById('config');
    cfg.querySelectorAll('.acc').forEach(a => {
      a.classList.remove('is-open');
      a.querySelector('[data-acc-toggle]')?.setAttribute('aria-expanded', 'false');
    });
    const sh = cfg.querySelector('.sheet');
    if (sh) sh.scrollTop = 0;
    cfg.showModal();
  });
}

/* ---------- lista ---------- */
const ocultarNaGrade = i => st.cat === 'jogo' && ehDlc(i) && ocultarDlcNoFiltro(st.grp) && !st.q && !st.tag && !st.onde && !st.notaFiltro;
function lista(){
  let L = ITEMS.filter(i => doCat(i) && !ocultarNaGrade(i));
  if (st.grp !== 'todos') {
    const f = (FILTROS_POR_CAT[st.cat] || []).find(x => x[0] === st.grp);
    if (f) L = L.filter(i => f[1].includes(atual(i)));
  }
  if (st.tipo && st.tipo !== 'todos') L = L.filter(i => tipoOf(i) === st.tipo);
  L = L.filter(casaBusca);
  const ordemStatus = i => { const k = (STATUS_POR_CAT[i.c] || []).indexOf(atual(i)); return k < 0 ? 99 : k; };
  const ordemPrio = i => ({alta: 1, media: 2, baixa: 3}[i.prio] || null);
  const chave = {
    titulo:i => tituloOrd(i),
    nota:i => i.n,
    lancamento:i => i.l,
    conclusao:i => i.k,
    status:ordemStatus,
    prioridade:ordemPrio,
    adicao:i => st.grp !== 'todos' ? (Number(i.statusEm || 0) || Number(i.adicionadoEm || 0)) : Number(i.adicionadoEm || 0),
    interacao:i => Number(i.ultimaInteracao || i.statusEm || i.adicionadoEm || 0),
    tempoFila:i => grupo(i) === 'fila' ? Number(i.statusEm || i.adicionadoEm || 0) : null
  }[st.ord] || (i => tituloOrd(i));
  const faixaLanc = i => ehEa(i) ? 1 : (i.l ? 0 : 2);
  return L.sort((a, b) => {
    if (st.ord === 'lancamento') {
      const fa = faixaLanc(a), fb = faixaLanc(b);
      if (fa !== fb) return fa - fb;
    }
    const x = chave(a), y = chave(b);
    const xv = x == null || x === '', yv = y == null || y === '';
    if (xv && yv) return cmpOrd(tituloOrd(a), tituloOrd(b));
    if (xv) return 1;
    if (yv) return -1;
    const c = typeof x === 'number' ? x - y : cmpOrd(String(x), String(y));
    if (c === 0) return cmpOrd(tituloOrd(a), tituloOrd(b));
    return st.dir === 'desc' ? -c : c;
  });
}

const hojeISO = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const jaSaiu = i => atual(i) === 'No aguardo' && !ehEa(i) && !!i.l && i.l.length === 10 && i.l <= hojeISO();
function contagemRegressivaLanc(i){
  if (atual(i) !== 'No aguardo' || ehEa(i) || !i.l || i.l.length !== 10) return '';
  const hoje = new Date(hojeISO() + 'T00:00:00');
  const alvo = new Date(i.l + 'T00:00:00');
  const diff = Math.round((alvo - hoje) / 86400000);
  if (diff === 0) return 'Hoje!';
  if (diff > 0 && diff <= 365) return `em ${diff}d`;
  return '';
}
const SAIU_KEY = 'hub-midias-saiu-v1';
let jaAvisados = lerJSON(SAIU_KEY, []);
function verificarLancamentos(){
  const novos = ITEMS.filter(i => jaSaiu(i) && !jaAvisados.includes(i.key));
  novos.forEach(i => { notificar(`“${i.t}” já saiu. Atualize o status se já jogou ou assistiu.`, i.key); jaAvisados.push(i.key); });
  if (novos.length) { gravarJSON(SAIU_KEY, jaAvisados); render(); }
}

const TROFEU_SVG = (sz = 14) => `<svg class="ach-ico-svg" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 4h2a2 2 0 0 1 2 2v2a4 4 0 0 1-3.2 3.92A6.01 6.01 0 0 1 13 15.92V19h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-3.08a6.01 6.01 0 0 1-5.8-4A4 4 0 0 1 2 8V6a2 2 0 0 1 2-2h2V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1zm0 2v3.94A2 2 0 0 0 20 8V6h-2zM6 6H4v2a2 2 0 0 0 2 1.94V6z"/></svg>`;
const trofeuSVG = TROFEU_SVG;
const platinaSVG = (sz = 26) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.6 14.8 7 21.5l5-2.3 5 2.3-1.6-6.7" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" opacity=".82"/><circle cx="12" cy="9.5" r="6.5" fill="color-mix(in srgb,currentColor 16%,transparent)" stroke="currentColor" stroke-width="1.65"/><circle cx="12" cy="9.5" r="4.3" stroke="currentColor" stroke-width=".9" opacity=".35"/><path d="M12 6.5l.88 1.78 1.96.29-1.42 1.38.34 1.95L12 10.98l-1.76.92.34-1.95-1.42-1.38 1.96-.29L12 6.5z" fill="currentColor"/></svg>`;

function card(i){
  const c = CATS[i.c], s2 = atual(i);
  const capa = capaDe(i);
  const cadeado = i.travado ? '<span class="lock" title="Bloqueado contra atualizações automáticas">🔒</span>' : '';
  const isEa = ehEa(i);
  const cntLanc = contagemRegressivaLanc(i);
  const dataLanc = st.grp === 'No aguardo'
    ? `<div class="data-lanc${isEa ? ' is-ea' : ''}">${isEa ? (i.l ? `Early Access · ${esc(fmtData(i.l))}` : 'Early Access') : (i.l ? `${esc(fmtData(i.l))}${cntLanc ? ` · <strong class="lanc-cnt">${esc(cntLanc)}</strong>` : ''}` : 'Data a confirmar')}</div>`
    : '';
  const mostraMeta = st.cat === 'todos' || prefs.mostrarMeta;
  const badges = mostraMeta ? `<span class="badge">${esc(tipoOf(i))}</span>${i.l ? `<span class="badge ghost">${esc(i.l.slice(0,4))}</span>` : ''}` : '';
  const meta = (badges || cadeado) ? `<div class="meta">${badges}${cadeado}</div>` : '';
  const eaPill = isEa ? '<span class="ea-pill" title="Em Early Access (aguardando versão 1.0)">EA</span>' : '';
  const prioLbl = (s2 === 'Na fila' && i.prio) ? {alta:'Alta', media:'Média', baixa:'Baixa'}[i.prio] : '';
  const prioPill = prioLbl ? `<span class="prio-pill prio-${esc(i.prio)}" title="Prioridade ${esc(prioLbl)}">${esc(prioLbl)}</span>` : '';
  const dlcs = (i.c === 'jogo' && !ehDlc(i)) ? dlcsDe(i.key) : [];
  const dlcBadge = dlcs.length
    ? `<span class="dlc-cards" title="${dlcs.length} DLC${dlcs.length > 1 ? 's' : ''} vinculada${dlcs.length > 1 ? 's' : ''}" role="img" aria-label="${dlcs.length} DLC${dlcs.length > 1 ? 's' : ''}"><svg viewBox="0 0 32 24" aria-hidden="true"><rect x="10" y="3.5" width="12" height="16.5" rx="2.4" transform="rotate(-18 16 20)" fill="rgba(22,27,42,.92)" stroke="rgba(255,255,255,.58)" stroke-width="1.35"/><rect x="10" y="3.5" width="12" height="16.5" rx="2.4" transform="rotate(18 16 20)" fill="rgba(22,27,42,.92)" stroke="rgba(255,255,255,.58)" stroke-width="1.35"/><rect x="9.5" y="3" width="13" height="17.5" rx="2.5" fill="rgba(14,18,28,.96)" stroke="rgba(255,255,255,.88)" stroke-width="1.45"/><text x="16" y="12" text-anchor="middle" dominant-baseline="central" fill="#f5f7fb" font-size="${dlcs.length > 9 ? 8.5 : 10}" font-weight="700" font-family="inherit">${dlcs.length}</text></svg></span>`
    : '';
  const progTxt = (grupo(i) === 'andamento' || grupo(i) === 'pausado') ? fmtProg(i) : '';
  const progObj = progTxt ? i.prog : null;
  const progPct = (progObj && Number(progObj.total) > 0 && Number(progObj.atual) >= 0)
    ? Math.max(0, Math.min(100, Math.round((Number(progObj.atual) / Number(progObj.total)) * 100)))
    : null;
  const progHtml = progTxt
    ? `<div class="prog-card"><span>${esc(progTxt)}</span>${progPct != null ? `<span class="prog-card-bar"><i style="width:${progPct}%"></i></span>` : ''}</div>`
    : '';
  return `<article class="card${st.selecionados.has(i.key) ? ' selecionado' : ''}${Number(i.n) === 10 ? ' nota-10' : ''}" style="--tint:${c.tint}">
    <button class="open" type="button" data-key="${esc(i.key)}" aria-label="Abrir ${esc(i.t)}" title="${esc(i.t)}">
      <div class="card-frame">
        <div class="cover${capa ? ' has-img is-loading' : ''}">${capa ? '' : `<span class="cat-pad">${esc(c.label)}</span>`}${capaHTML(capa, false, i)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span>${progHtml}</div>
        <div class="card-bar"><span class="card-bar-l"><span class="dot-status${s2 === 'Platinado' ? ' brilho' : ''}${jaSaiu(i) ? ' saiu' : ''}" style="--c:${jaSaiu(i) ? '#f5c542' : (STATUS_COR[s2] || '#7b8190')}" title="${jaSaiu(i) ? 'Já saiu: atualize o status' : (isEa ? 'No aguardo · Early Access' : esc(s2))}" role="img" aria-label="${jaSaiu(i) ? 'Já saiu' : (isEa ? 'Status: No aguardo · Early Access' : 'Status: ' + esc(s2))}"></span><span class="status-micro">${esc(jaSaiu(i) ? 'Saiu' : s2)}</span>${eaPill}${prioPill}${dlcBadge}</span>${i.n != null ? `<span class="nota-capa"><span class="est">★</span>${fmtNota(i.n)}</span>` : ''}</div>
      </div>
      <div class="body">
        <h3>${esc(i.t)}</h3>
        ${meta}
        ${dataLanc}
      </div>
    </button>
  </article>`;
}

function gruposDuplicadosSaude(base){
  const porNome = new Map();
  for (const it of (base || [])) {
    const norm = String(it?.t || '').trim().toLowerCase();
    if (!norm) continue;
    if (!porNome.has(norm)) porNome.set(norm, []);
    porNome.get(norm).push(it);
  }
  const pares = typeof lerParesNaoDuplicados === 'function' ? lerParesNaoDuplicados() : new Set();
  const ehNaoDup = (k1, k2) => typeof saoNaoDuplicados === 'function' && saoNaoDuplicados(k1, k2, pares);
  const pendentes = [];
  const ignorados = [];
  for (const arr of porNome.values()) {
    if (arr.length < 2) continue;
    const ativos = arr.filter(i => arr.some(o => o !== i && !ehNaoDup(i.key, o.key)));
    const titulo = String(arr[0].t || '').trim();
    if (ativos.length >= 2) {
      pendentes.push({titulo, itens: ativos, keys: ativos.map(x => x.key)});
    } else {
      ignorados.push({titulo, itens: arr, keys: arr.map(x => x.key)});
    }
  }
  pendentes.sort((a, b) => cmpOrd(a.titulo, b.titulo));
  ignorados.sort((a, b) => cmpOrd(a.titulo, b.titulo));
  return {
    pendentes,
    ignorados,
    totalItens: pendentes.reduce((s, g) => s + g.itens.length, 0)
  };
}

function renderCorpoDuplicadosSaude(dups){
  const pendHtml = dups.pendentes.length
    ? dups.pendentes.map(g => {
        const keysAttr = esc(g.keys.map(encodeURIComponent).join('|'));
        return `<div class="saude-dup-grp">
          <div class="saude-dup-head">
            <span class="saude-dup-tit">${esc(g.titulo)} <span class="acc-count">${g.itens.length}</span></span>
            <div class="saude-dup-acts">
              ${g.itens.length >= 2 ? `<button class="btn saude-dup-btn is-merge" type="button" data-saude-mesclar="${keysAttr}">Mesclar</button>` : ''}
              <button class="btn saude-dup-btn" type="button" data-saude-nao-dup="${keysAttr}">Não são cópias</button>
            </div>
          </div>
          <div class="grid">${g.itens.map(card).join('')}</div>
        </div>`;
      }).join('')
    : '<p class="saude-vazio">Nada aqui.</p>';
  const ignHtml = dups.ignorados.length
    ? `<div class="saude-dup-ign">
        <div class="saude-dup-ign-tit">Marcados como diferentes (${dups.ignorados.length})</div>
        <div class="saude-dup-ign-list">${dups.ignorados.map(g => {
          const keysAttr = esc(g.keys.map(encodeURIComponent).join('|'));
          return `<div class="saude-dup-ign-row">
            <span>${esc(g.titulo)} <small>(${g.itens.length})</small></span>
            <button class="link" type="button" data-saude-desfazer-dup="${keysAttr}">Desfazer</button>
          </div>`;
        }).join('')}</div>
      </div>`
    : '';
  return pendHtml + ignHtml;
}

function atualizarDuplicadosSaudeNoDOM(){
  if (st.cat !== 'saude') { render(); return; }
  const el = document.getElementById('grid');
  const acc = el?.querySelector('.saude-acc[data-saude-sec="duplicados"]');
  const body = acc?.querySelector('.acc-body');
  if (!acc || !body) { render(); return; }
  const prevY = window.scrollY;
  const base = ITEMS.filter(casaBusca);
  const dupInfo = gruposDuplicadosSaude(base);
  body.innerHTML = renderCorpoDuplicadosSaude(dupInfo);
  prepararFadeCapas(body);
  const cntAcc = acc.querySelector('.acc-head .acc-count');
  if (cntAcc) cntAcc.textContent = String(dupInfo.totalItens);
  acc.classList.add('is-open');
  acc.querySelector('[data-acc-toggle]')?.setAttribute('aria-expanded', 'true');
  const semCapa = base.filter(i => !capaDe(i)).length;
  const semNota = base.filter(i => grupo(i) === 'concluido' && i.n == null).length;
  const semData = base.filter(i => atual(i) === 'No aguardo' && !i.l).length;
  const total = semCapa + semNota + semData + dupInfo.totalItens;
  const countEl = document.getElementById('count');
  if (countEl) countEl.textContent = `${total} ${total === 1 ? 'pendência' : 'pendências'}`;
  requestAnimationFrame(() => {
    const docEl = document.documentElement;
    const maxY = Math.max(0, (docEl?.scrollHeight || 0) - (window.innerHeight || 0));
    window.scrollTo(0, Math.min(prevY, maxY));
  });
}

function renderGrid(){
  const L = lista();
  const el = document.getElementById('grid');
  if (st.cat === 'saude') {
    const base = ITEMS.filter(casaBusca);
    const dupInfo = gruposDuplicadosSaude(base);
    const abertoPrev = new Map();
    el.querySelectorAll?.('.saude-acc[data-saude-sec]')?.forEach(a => {
      abertoPrev.set(a.dataset.saudeSec, a.classList.contains('is-open'));
    });
    const scanHtml = typeof renderCorpoCapasQuebradas === 'function'
      ? renderCorpoCapasQuebradas()
      : '<p class="saude-vazio">Scanner indisponível.</p>';
    const scanCount = typeof contarCapasQuebradas === 'function' ? contarCapasQuebradas() : 0;
    const grupos = [
      ['sem-capa', 'Sem capa', base.filter(i => !capaDe(i))],
      ['sem-nota', 'Concluídos sem nota', base.filter(i => grupo(i) === 'concluido' && i.n == null)],
      ['sem-data', 'No aguardo sem data', base.filter(i => atual(i) === 'No aguardo' && !i.l)],
      ['duplicados', 'Possíveis duplicados', dupInfo.pendentes.flatMap(g => g.itens), dupInfo],
      ['capas-quebradas', 'Capas quebradas ou pesadas', {length: scanCount}, null, scanHtml]
    ];
    const total = grupos.reduce((a, [,, l]) => a + l.length, 0);
    document.getElementById('count').textContent = `${total} ${total === 1 ? 'pendência' : 'pendências'}`;
    el.innerHTML = grupos.map(([secId, titulo, itens, dups, customHtml]) => {
      const open = abertoPrev.has(secId)
        ? abertoPrev.get(secId)
        : (customHtml ? scanCount > 0 : (dups ? dups.pendentes.length > 0 : itens.length > 0));
      const corpoHtml = customHtml
        ? customHtml
        : (dups
          ? renderCorpoDuplicadosSaude(dups)
          : (itens.length ? `${secId === 'sem-data' ? '<button type="button" class="btn" data-saude-atualizar-datas style="margin-bottom:12px">↻ Atualizar datas</button>' : ''}<div class="grid">${itens.map(card).join('')}</div>` : '<p class="saude-vazio">Nada aqui.</p>'));
      return `<div class="acc saude-acc${open ? ' is-open' : ''}" data-saude-sec="${secId}">
        <button class="acc-head" type="button" data-acc-toggle aria-expanded="${open}">
          <span class="acc-title">${esc(titulo)} <span class="acc-count">${itens.length}</span></span>
          <svg class="acc-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <div class="acc-panel"><div class="acc-inner"><div class="acc-body">
          ${corpoHtml}
        </div></div></div>
      </div>`;
    }).join('');
    prepararFadeCapas(el);
    return;
  }
  document.getElementById('count').textContent =
    `${L.length} ${L.length === 1 ? 'item' : 'itens'}${st.cat !== 'todos' ? ' em ' + CATS[st.cat].label : ''}`;
  let emptyHtml = '';
  if (!L.length) {
    if (!ITEMS.length) {
      emptyHtml = `<div class="empty glass"><b>Seu catálogo está vazio</b>Comece adicionando sua primeira mídia ou entre com sua conta Google para sincronizar entre dispositivos.<div class="keys-actions" style="justify-content:center;margin-top:16px"><div class="group"><button class="btn primary" type="button" data-empty-novo>+ Adicionar mídia</button><button class="btn" type="button" data-empty-login>${fbCfg ? 'Entrar com Google' : 'Sincronização'}</button></div></div></div>`;
    } else if ((st.q || st.tag || st.onde || st.notaFiltro) && (st.grp !== 'todos' || st.tipo !== 'todos')) {
      const outros = ITEMS.filter(i => doCat(i) && casaBusca(i));
      if (outros.length) {
        const sts = [...new Set(outros.map(atual))];
        const temDlc = st.cat === 'jogo' && outros.some(i => ehDlc(i) && ocultarDlcNoFiltro('todos'));
        emptyHtml = `<div class="empty glass"><b>Nada neste filtro (${esc(st.grp === 'todos' ? st.tipo : st.grp)})</b>Encontrado ${outros.length === 1 ? 'em' : `(${outros.length}) em`}: ${sts.map(s => `<b>${esc(s)}</b>`).join(', ')}${temDlc ? ' (inclui DLC)' : ''}.<div class="keys-actions" style="justify-content:center;margin-top:16px"><div class="group"><button class="btn primary" type="button" data-empty-todos>Mostrar em Todos</button></div></div></div>`;
      } else {
        emptyHtml = '<div class="empty glass"><b>Nada por aqui</b>Ajuste a busca ou troque os filtros.</div>';
      }
    } else {
      emptyHtml = '<div class="empty glass"><b>Nada por aqui</b>Ajuste a busca ou troque os filtros.</div>';
    }
  }
  // Grade em lotes de 50: so os primeiros entram no DOM; ao chegar perto
  // do fim (sentinela com margem), o proximo lote e anexado. Vale PC e celular.
  const assinatura = [st.cat, st.grp, st.tipo, st.q, st.tag, st.onde, st.notaFiltro, st.extra, st.ord, st.dir].join('|');
  if (assinatura !== gradeAssinatura) { gradeAssinatura = assinatura; gradeMostrados = 0; }
  gradeItens = L;
  gradeMostrados = Math.min(Math.max(gradeMostrados, GRADE_LOTE), L.length);
  el.innerHTML = L.length
    ? L.slice(0, gradeMostrados).map(card).join('') + (gradeMostrados < L.length ? '<div class="grade-sentinela" aria-hidden="true"></div>' : '')
    : emptyHtml;
  prepararFadeCapas(el);
  observarSentinelaGrade(el);
}

const GRADE_LOTE = 50;
let gradeItens = [];
let gradeMostrados = 0;
let gradeAssinatura = '';
let gradeObs = null;
function observarSentinelaGrade(el){
  if (gradeObs) { gradeObs.disconnect(); gradeObs = null; }
  const sent = el.querySelector?.('.grade-sentinela');
  if (!sent || typeof IntersectionObserver === 'undefined') return;
  gradeObs = new IntersectionObserver(entradas => {
    if (!entradas.some(e => e.isIntersecting)) return;
    const ini = gradeMostrados;
    gradeMostrados = Math.min(gradeMostrados + GRADE_LOTE, gradeItens.length);
    if (gradeMostrados === ini) { gradeObs.disconnect(); sent.remove(); return; }
    const frag = document.createElement('div');
    frag.innerHTML = gradeItens.slice(ini, gradeMostrados).map(card).join('');
    const novos = [...frag.children];
    novos.forEach(n => el.insertBefore(n, sent));
    prepararFadeCapas(el);
    if (gradeMostrados >= gradeItens.length) { gradeObs.disconnect(); gradeObs = null; sent.remove(); }
  }, {rootMargin: '1200px 0px'});
  gradeObs.observe(sent);
}

/* ---------- painéis ---------- */
const ttGrafemas = s => (typeof Intl !== 'undefined' && Intl.Segmenter)
  ? Array.from(new Intl.Segmenter('pt-BR', {granularity:'grapheme'}).segment(s), p => p.segment)
  : Array.from(s);
function renderTextType(el, texto){
  if (!el) return;
  const alvo = String(texto || '').trim();
  if (el.dataset.ttAlvo === alvo) return;
  el.dataset.ttAlvo = alvo;
  el.setAttribute('aria-label', alvo);
  clearTimeout(el._ttTimer);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let txtEl = el.querySelector('.tt-txt');
  if (!el.classList.contains('tt-wrap') || !txtEl) {
    el.className = 'tt-wrap';
    el.innerHTML = `<span class="tt-txt" aria-hidden="true">${esc(alvo)}</span><span class="tt-cursor" aria-hidden="true"></span>`;
    el._ttAtual = ttGrafemas(alvo);
    return;
  }
  const destino = ttGrafemas(alvo);
  if (reduced) {
    el._ttAtual = destino;
    txtEl.textContent = alvo;
    el.classList.remove('is-typing');
    return;
  }
  let atualChars = Array.isArray(el._ttAtual) ? [...el._ttAtual] : ttGrafemas(txtEl.textContent || '');
  let pos = 0;
  let apagando = atualChars.length > 0;
  el.classList.add('is-typing');
  const passo = () => {
    if (apagando) {
      if (atualChars.length > 0) {
        atualChars.pop();
        el._ttAtual = atualChars;
        txtEl.textContent = atualChars.join('');
        el._ttTimer = setTimeout(passo, 22);
      } else {
        apagando = false;
        el._ttTimer = setTimeout(passo, 60);
      }
      return;
    }
    if (pos < destino.length) {
      atualChars.push(destino[pos++]);
      el._ttAtual = atualChars;
      txtEl.textContent = atualChars.join('');
      el._ttTimer = setTimeout(passo, 38);
    } else {
      el.classList.remove('is-typing');
    }
  };
  el._ttTimer = setTimeout(passo, 20);
}

function renderStats(){
  let titulo = '', corCat = 'var(--jogo)', pct = 0, media = '—', ringSub = null, ringTitle = '';
  if (st.cat === 'conquistas') {
    const lista = (typeof conquistasEntriesAgrupadas === 'function' && typeof conquistasEntriesBase === 'function')
      ? conquistasEntriesAgrupadas(conquistasEntriesBase(false))
      : Object.values(typeof conquistasMapa === 'function' ? conquistasMapa() : {}).map(ent => ({ent}));
    let doneTot = 0, totTot = 0;
    lista.forEach(x => { doneTot += Number(x.ent?.done || 0); totTot += Number(x.ent?.tot || 0); });
    titulo = 'Conquistas';
    corCat = 'var(--plat)';
    pct = totTot ? Math.round(doneTot / totTot * 100) : 0;
    ringSub = totTot ? `<span class="ring-conq">${trofeuSVG(11)}<span>${doneTot.toLocaleString('pt-BR')}</span></span>` : '';
    ringTitle = totTot ? `${doneTot.toLocaleString('pt-BR')} de ${totTot.toLocaleString('pt-BR')} conquistas` : '';
  } else if (st.cat === 'colecoes') {
    const cols = Array.isArray(colecoes) ? colecoes : [];
    const ativaId = (typeof colUI !== 'undefined' && colUI && colUI.ativaId) ? colUI.ativaId : null;
    const colAtiva = ativaId ? cols.find(c => c.id === ativaId) : null;
    corCat = 'var(--ink-2)';
    if (colAtiva) {
      const its = (Array.isArray(colAtiva.itens) ? colAtiva.itens : []).map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
      const concl = its.filter(x => grupo(x) === 'concluido').length;
      const notas = its.map(x => x.n).filter(n => n != null);
      titulo = colAtiva.nome || 'Lista';
      pct = its.length ? Math.round(concl / its.length * 100) : 0;
      media = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length).toFixed(1).replace('.', ',') : '—';
      ringSub = media === '—' ? `${its.length} ${its.length === 1 ? 'item' : 'itens'}` : `★ ${media}`;
      ringTitle = `${concl} de ${its.length} concluída(s)`;
    } else {
      const uniq = [...new Set(cols.flatMap(c => Array.isArray(c.itens) ? c.itens : []))].map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
      const concl = uniq.filter(x => grupo(x) === 'concluido').length;
      titulo = 'Listas';
      pct = uniq.length ? Math.round(concl / uniq.length * 100) : 0;
      media = '—';
      ringSub = cols.length ? `${cols.length} lista${cols.length === 1 ? '' : 's'}` : '';
      ringTitle = `${concl} de ${uniq.length} mídia(s) únicas concluídas em ${cols.length} lista(s)`;
    }
  } else {
    const base = ITEMS.filter(i => doCat(i) && (!st.tipo || st.tipo === 'todos' || tipoOf(i) === st.tipo) && !ocultarNaGrade(i) && casaBusca(i));
    const total = base.length;
    let concl = 0;
    base.forEach(i => { if (grupo(i) === 'concluido') concl++; });
    const notas = base.map(i => i.n).filter(n => n != null);
    media = notas.length ? (notas.reduce((a,b) => a+b, 0) / notas.length).toFixed(1).replace('.', ',') : '—';
    pct = total ? Math.round(concl / total * 100) : 0;
    titulo = st.cat === 'saude' ? 'Saúde' : (st.cat === 'concluidas' ? 'Concluídas' : CATS[st.cat].label);
    corCat = {jogo:'var(--jogo)', audiovisual:'var(--av)', livro:'var(--livro)', saude:'var(--ink-2)', concluidas:'var(--jogo)'}[st.cat] || 'var(--jogo)';
  }

  renderTextType(document.getElementById('tituloCat'), titulo);
  document.getElementById('hero').style.setProperty('--cat-tint', corCat);
  document.getElementById('pct').textContent = pct + '%';
  const mr = document.getElementById('mediaRing');
  mr.classList.toggle('is-conq', st.cat === 'conquistas');
  mr.title = ringTitle || '';
  if (st.cat === 'conquistas' && ringSub) mr.innerHTML = ringSub;
  else mr.textContent = ringSub !== null ? ringSub : (media === '—' ? '' : `★ ${media}`);

  const C = 2 * Math.PI * 52, prog = document.getElementById('prog');
  prog.style.strokeDasharray = C;
  prog.style.strokeDashoffset = window.__anelPronto ? C * (1 - pct / 100) : C;
}

function renderControles(){
  document.querySelectorAll('[data-cat]').forEach(b => {
    const k = b.dataset.cat;
    b.setAttribute('aria-pressed', String(k === st.cat));
    const cnt = k === 'conquistas'
      ? (typeof conquistasMapa === 'function' ? (Object.keys(conquistasMapa()).length || '') : '')
      : k === 'colecoes'
        ? ((Array.isArray(colecoes) && colecoes.length) || '')
        : ((k === 'saude' || k === 'concluidas') ? '' : ITEMS.filter(i => i.c === k && !(k === 'jogo' && ocultarDlcNoFiltro('todos') && ehDlc(i))).length);
    b.querySelector('.n').textContent = cnt;
    const nh = b.querySelector('.n-h');
    if (nh) nh.textContent = cnt;
  });
  if (typeof atualizarBotoesTopo === 'function') atualizarBotoesTopo();
  const catItens = ITEMS.filter(doCat);
  const ocultaStatus = st.cat === 'saude' || st.cat === 'concluidas' || st.cat === 'conquistas' || st.cat === 'colecoes';
  const stSel = document.getElementById('statusSel');
  const stWrap = stSel.closest('.csel') || stSel;
  stWrap.style.display = ocultaStatus ? 'none' : '';
  const porTipo = i => (!st.tipo || st.tipo === 'todos' || tipoOf(i) === st.tipo);
  const filtros = [['todos', 'Todos', null, null], ...(FILTROS_POR_CAT[st.cat] || []).map(([k, s]) => [k, k, STATUS_COR[s.length === 1 ? s[0] : 'Zerado'], s])];
  stSel.innerHTML = filtros.map(([k, l, cor, s]) => {
    const oc = st.cat === 'jogo' && ocultarDlcNoFiltro(k);
    const n = catItens.filter(i => porTipo(i) && !(oc && ehDlc(i)) && (!s || s.includes(atual(i)))).length;
    return `<option value="${esc(k)}" data-cnt="${n}"${cor ? ` data-cor="${esc(cor)}"` : ''}${k === st.grp ? ' selected' : ''}>${esc(l)}</option>`;
  }).join('');
  stSel.value = st.grp;
  sincronizarSelect(stSel);
  const tipoBar = document.getElementById('tipoBar');
  if (tipoBar) {
    const tipos = (st.cat === 'audiovisual' || st.cat === 'livro') ? (OPCOES_TIPO[st.cat] || []) : [];
    tipoBar.hidden = !tipos.length;
    if (tipos.length) {
      const grpFiltro = st.grp === 'todos' ? null : (FILTROS_POR_CAT[st.cat] || []).find(x => x[0] === st.grp)?.[1];
      const baseTipo = catItens.filter(i => !grpFiltro || grpFiltro.includes(atual(i)));
      tipoBar.innerHTML = [['todos', 'Todos'], ...tipos.map(t => [t, t])].map(([val, lbl]) => {
        const cnt = val === 'todos' ? baseTipo.length : baseTipo.filter(i => tipoOf(i) === val).length;
        return `<button class="tipo-pill" type="button" data-tipo-filtro="${esc(val)}" aria-pressed="${st.tipo === val}">${esc(lbl)} <span>${cnt}</span></button>`;
      }).join('');
    }
  }
  document.getElementById('ordemDir').textContent = st.dir === 'asc' ? '↑ Crescente' : '↓ Decrescente';
  const ad = document.getElementById('atualizarDatas');
  const noAguardo = st.grp === 'No aguardo';
  ad.hidden = !noAguardo;
  ad.disabled = !noAguardo;
  document.getElementById('limparFiltros').disabled = !(st.grp !== 'todos' || st.tipo !== 'todos' || st.q || st.tag || st.onde || st.notaFiltro || st.extra || st.ord !== 'titulo' || st.dir !== 'asc');
  requestAnimationFrame(atualizarIndicadores);
}

let ultimaVistaId = '';
function animarVista(vistaId){
  if (vistaId === ultimaVistaId) return;
  ultimaVistaId = vistaId;
  const el = document.getElementById('grid');
  if (!el) return;
  el.classList.remove('view-in');
  void el.offsetWidth;
  el.classList.add('view-in');
}

function render(){
  atualizarExtraChip();
  if (st.cat === 'conquistas' && !conquistasAtivo()) st.cat = ultimaCatCatalogo || 'jogo';
  salvarVista();
  if (typeof atualizarBotoesTopo === 'function') atualizarBotoesTopo();
  const conclOn = st.cat === 'concluidas';
  const conqOn = st.cat === 'conquistas';
  const colOn = st.cat === 'colecoes';
  if (!conqOn && !colOn && st.cat !== 'saude' && st.cat !== 'concluidas') ultimaCatCatalogo = st.cat;
  if (!conclOn) ultimoGraficoId = '';
  const vistaId = st.cat + '|';
  document.getElementById('hero').style.display = '';
  document.getElementById('barra').style.display = '';
  const catTools = document.getElementById('catTools');
  const conqTools = document.getElementById('conqTools');
  const sep = document.querySelector('#barra .bar-sep');
  const stSel = document.getElementById('statusSel');
  const stWrap = stSel.closest('.csel') || stSel;
  const conqFiltroSel = document.getElementById('conqFiltroSel');
  const conqFiltroWrap = conqFiltroSel ? (conqFiltroSel.closest('.csel') || conqFiltroSel) : null;
  const ad = document.getElementById('atualizarDatas');
  const dlBtn = document.getElementById('dueloBtn');
  const tnWrap = document.getElementById('toggleNomesWrap');
  const conqAddBtn = document.getElementById('conqAddBtn');
  const conqSyncBtn = document.getElementById('conqSyncBtn');
  catTools.hidden = conclOn || conqOn || colOn;
  if (conqTools) conqTools.hidden = !conqOn;
  const barTopEl = document.querySelector('#barra .bar-top');
  if (barTopEl) barTopEl.classList.toggle('is-conq-bar', conqOn);
  const tipoBarEl = document.getElementById('tipoBar');
  if (tipoBarEl) tipoBarEl.hidden = !(st.cat === 'audiovisual' || st.cat === 'livro');
  if (sep) sep.style.display = (conclOn || colOn) ? 'none' : '';
  if (conqOn) {
    const ehMob = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    stWrap.style.display = 'none';
    if (conqFiltroWrap) conqFiltroWrap.style.display = '';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (tnWrap) tnWrap.hidden = true;
    if (conqAddBtn) conqAddBtn.hidden = false;
    if (conqSyncBtn) conqSyncBtn.hidden = ehMob && !conquistasCfg.psnWorker && !(typeof fbDocRef !== 'undefined' && fbDocRef);
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = '';
    if (typeof renderPresetsBar === 'function') renderPresetsBar(true);
    renderControles();
    if (typeof renderControlesConquistas === 'function') renderControlesConquistas();
    renderStats();
    if (typeof renderConquistas === 'function') renderConquistas();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  if (conqFiltroWrap) conqFiltroWrap.style.display = 'none';
  if (conqAddBtn) conqAddBtn.hidden = true;
  if (conqSyncBtn) conqSyncBtn.hidden = true;
  if (conclOn) {
    stWrap.style.display = 'none';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (tnWrap) tnWrap.hidden = true;
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = 'none';
    document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === 'concluidas')));
    if (typeof renderPresetsBar === 'function') renderPresetsBar(true);
    renderStats();
    renderConcluidas();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  if (colOn) {
    stWrap.style.display = 'none';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (tnWrap) tnWrap.hidden = true;
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = 'none';
    document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === 'colecoes')));
    if (typeof renderPresetsBar === 'function') renderPresetsBar(true);
    renderStats();
    if (typeof renderColecoesView === 'function') renderColecoesView();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  stWrap.style.display = '';
  if (dlBtn) dlBtn.hidden = st.cat === 'saude';
  if (tnWrap) tnWrap.hidden = st.cat === 'saude';
  document.getElementById('count').style.display = '';
  if (typeof renderPresetsBar === 'function') renderPresetsBar(st.cat === 'saude');
  renderControles();
  renderStats();
  renderGrid();
  atualizarMassa();
  animarVista(vistaId);
}

/* ---------- ações ---------- */
let dueloSt = null;
function embaralhar(arr){
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function dueloPoolAtual(){
  const cat = CATS[st.cat] || {label: 'Catálogo', tint: 'var(--jogo)'};
  const temFiltro = st.grp !== 'todos' || (st.tipo && st.tipo !== 'todos') || !!(st.q || st.tag || st.onde || st.notaFiltro || st.extra);
  if (temFiltro) {
    const vis = lista();
    if (st.grp === 'todos') {
      const naFila = vis.filter(i => atual(i) === 'Na fila');
      if (naFila.length >= 2) return {label: cat.label, tint: cat.tint || 'var(--jogo)', pool: naFila, filtrado: true};
    }
    return {label: cat.label, tint: cat.tint || 'var(--jogo)', pool: vis, filtrado: true};
  }
  const pool = ITEMS.filter(i => (st.cat === 'todos' || i.c === st.cat) && atual(i) === 'Na fila');
  return {label: cat.label, tint: cat.tint || 'var(--jogo)', pool, filtrado: false};
}
function dueloTamanhoValido(poolLen, pref){
  for (const t of [16, 8, 4, 2]) {
    if (t <= Math.min(poolLen, pref)) return t;
  }
  return 2;
}
function iniciarRodadasDuelo(tamanhoPref){
  if (!dueloSt) return;
  const t = dueloTamanhoValido(dueloSt.pool.length, tamanhoPref);
  const rodada = embaralhar(dueloSt.pool).slice(0, t);
  Object.assign(dueloSt, {tamanho: t, rodada, vencedores: [], idx: 0, campeao: null, travado: false});
  renderDuelo();
}
function abrirDuelo(){
  const {label, tint, pool, filtrado} = dueloPoolAtual();
  if (pool.length < 2) return toast(filtrado ? `Precisa de pelo menos 2 mídias no filtro atual em ${label} para duelar.` : `Precisa de pelo menos 2 mídias "Na fila" em ${label} para duelar.`);
  dueloSt = {label, tint, pool, filtrado, tamanho: 8, rodada: [], vencedores: [], idx: 0, campeao: null, travado: false};
  const dlg = document.getElementById('dueloDlg');
  const sheet = dlg && dlg.querySelector('.sheet');
  if (sheet) sheet.style.setProperty('--cat-tint', tint);
  iniciarRodadasDuelo(8);
  dlg.showModal();
}
function nomeRodadaDuelo(n){
  return n === 2 ? 'Final' : n === 4 ? 'Semifinal' : n === 8 ? 'Quartas de final' : 'Oitavas de final';
}
function dueloCapaHTML(i){
  const capa = capaDe(i);
  const catLabel = (CATS[i.c] && CATS[i.c].label) || '';
  return `<div class="cover${capa ? ' has-img' : ''}">${capa ? '' : `<span class="cat-pad">${esc(catLabel)}</span>`}${capaHTML(capa, true, i)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span></div>`;
}
function dueloCardHTML(i, lado){
  const meta = [tipoOf(i), i.onde, i.l ? i.l.slice(0, 4) : ''].filter(Boolean).join(' · ');
  return `<button class="duelo-card" type="button" data-duelo-pick="${lado}" aria-label="Escolher ${esc(i.t)}">
    ${dueloCapaHTML(i)}
    <div class="duelo-card-info">
      <h3>${esc(i.t)}</h3>
      <p>${esc(meta || 'Na fila')}</p>
    </div>
  </button>`;
}
function renderDuelo(){
  if (!dueloSt) return;
  const tit = document.getElementById('duelo-titulo');
  const sub = document.getElementById('duelo-sub');
  const corpo = document.getElementById('duelo-corpo');
  tit.textContent = 'Duelo 1v1 · ' + dueloSt.label;
  if (dueloSt.campeao) {
    const camp = dueloSt.campeao;
    const meta = [tipoOf(camp), camp.onde, camp.l ? fmtData(camp.l) : ''].filter(Boolean).join(' · ');
    const stInicio = camp.c === 'jogo' ? 'Jogando' : (camp.c === 'audiovisual' ? 'Assistindo' : 'Lendo');
    sub.textContent = `Vencedor escolhido entre ${dueloSt.tamanho} mídias ${dueloSt.filtrado ? 'no filtro atual' : '"Na fila"'}`;
    corpo.innerHTML = `<div class="duelo-champ">
      <span class="duelo-champ-badge">🏆 Campeão do duelo</span>
      ${dueloCapaHTML(camp)}
      <h3>${esc(camp.t)}</h3>
      ${meta ? `<p>${esc(meta)}</p>` : ''}
      <div class="duelo-champ-acoes">
        <button class="btn" type="button" data-duelo-comecar>Mudar para ${esc(stInicio)}</button>
        <button class="btn" type="button" data-duelo-abrir>Abrir detalhes</button>
        <button class="link" type="button" data-duelo-novo>Novo duelo</button>
      </div>
    </div>`;
    return;
  }
  const total = dueloSt.tamanho - 1;
  const feito = (dueloSt.tamanho - dueloSt.rodada.length) + dueloSt.idx;
  const pct = Math.max(4, Math.round((feito / Math.max(1, total)) * 100));
  const pares = dueloSt.rodada.length / 2;
  const a = dueloSt.rodada[dueloSt.idx * 2];
  const b = dueloSt.rodada[dueloSt.idx * 2 + 1];
  const opsTam = [4, 8, 16].filter(t => t <= dueloSt.pool.length);
  const tams = opsTam.length ? opsTam : [2];
  sub.textContent = `${nomeRodadaDuelo(dueloSt.rodada.length)}${pares > 1 ? ` · Duelo ${dueloSt.idx + 1} de ${pares}` : ''} · ${dueloSt.pool.length} ${dueloSt.filtrado ? 'no filtro atual' : 'na fila'}`;
  corpo.innerHTML = `<div class="duelo-bar">
      <div class="duelo-tams" role="group" aria-label="Tamanho do torneio">
        ${tams.map(t => `<button class="col-fpill" type="button" data-duelo-tam="${t}" aria-pressed="${t === dueloSt.tamanho}">${t} mídias</button>`).join('')}
      </div>
      <button class="link" type="button" data-duelo-novo>Novo sorteio</button>
    </div>
    <div class="duelo-prog" aria-hidden="true"><i style="width:${pct}%"></i></div>
    <div class="duelo-arena">
      ${dueloCardHTML(a, 0)}
      <div class="duelo-vs" aria-hidden="true">VS</div>
      ${dueloCardHTML(b, 1)}
    </div>`;
}
function iniciarDuelo(){
  const dlg = document.getElementById('dueloDlg');
  const corpo = document.getElementById('duelo-corpo');
  if (!dlg || !corpo) return;
  dlg.querySelector('[data-fechar-duelo]').addEventListener('click', () => fecharDialogo(dlg));
  corpo.addEventListener('click', e => {
    if (!dueloSt) return;
    const pick = e.target.closest('[data-duelo-pick]');
    if (pick) {
      if (dueloSt.travado) return;
      dueloSt.travado = true;
      feedbackUI('duelo');
      const lado = Number(pick.dataset.dueloPick);
      const vencedor = dueloSt.rodada[dueloSt.idx * 2 + lado];
      corpo.querySelectorAll('[data-duelo-pick]').forEach(el => {
        el.classList.add(Number(el.dataset.dueloPick) === lado ? 'duelo-win' : 'duelo-lose');
      });
      setTimeout(() => {
        if (!dueloSt) return;
        dueloSt.vencedores.push(vencedor);
        if (dueloSt.idx + 1 < dueloSt.rodada.length / 2) {
          dueloSt.idx++;
        } else if (dueloSt.vencedores.length === 1) {
          dueloSt.campeao = dueloSt.vencedores[0];
          feedbackUI('nota10');
        } else {
          dueloSt.rodada = dueloSt.vencedores;
          dueloSt.vencedores = [];
          dueloSt.idx = 0;
        }
        dueloSt.travado = false;
        renderDuelo();
      }, 210);
      return;
    }
    const tamBtn = e.target.closest('[data-duelo-tam]');
    if (tamBtn) return iniciarRodadasDuelo(Number(tamBtn.dataset.dueloTam));
    if (e.target.closest('[data-duelo-novo]')) {
      const {label, tint, pool} = dueloPoolAtual();
      if (pool.length < 2) {
        fecharDialogo(dlg);
        return toast(`Menos de 2 mídias "Na fila" em ${label}.`);
      }
      dueloSt.label = label; dueloSt.tint = tint; dueloSt.pool = pool;
      return iniciarRodadasDuelo(dueloSt.tamanho);
    }
    if (e.target.closest('[data-duelo-abrir]') && dueloSt.campeao) {
      const k = dueloSt.campeao.key;
      fecharDialogo(dlg);
      setTimeout(() => abrir(k), 180);
      return;
    }
    if (e.target.closest('[data-duelo-comecar]') && dueloSt.campeao) {
      const camp = dueloSt.campeao;
      const novoStatus = camp.c === 'jogo' ? 'Jogando' : (camp.c === 'audiovisual' ? 'Assistindo' : 'Lendo');
      const patch = {s: novoStatus};
      if (atual(camp) !== novoStatus) patch.statusEm = Date.now();
      if (!camp.ini) patch.ini = hojeISO();
      edicoes[camp.key] = {...(edicoes[camp.key] || {}), ...patch};
      gravarEdicoes(); recarregarItens(); render();
      fecharDialogo(dlg);
      toast(`${camp.t} movido para ${novoStatus}.`);
    }
  });
}
async function atualizarDatas(){
  if (ocupado) return toast('Aguarde a busca terminar.');
  const btn = document.getElementById('atualizarDatas');
  const alvos = ITEMS.filter(i => atual(i) === 'No aguardo' && !i.travado);
  if (!alvos.length) return toast('Nenhuma mídia "No aguardo" para atualizar (bloqueadas ficam de fora).');
  ocupado = true;
  if (btn) btn.disabled = true;
  const mudancas = []; let semFonte = 0, n = 0;
  for (const i of alvos){
    n++;
    const countEl = document.getElementById('count');
    if (countEl) countEl.textContent = `Atualizando datas: ${n} de ${alvos.length}…`;
    let nova = '';
    if (typeof buscarDataItem === 'function') {
      const res = await buscarDataItem(i);
      nova = res?.data || '';
    } else {
      const ids = fontesAplicaveis(i).filter(id => FONTES[id].data);
      if (!ids.length) { semFonte++; continue; }
      nova = (await buscarEmFontes(i, ids, 'data'))?.url || '';
    }
    const atualData = i.l || '';
    const menosPrecisa = nova.length < atualData.length && atualData.startsWith(nova);
    if (nova && nova !== atualData && !menosPrecisa){
      mudancas.push({t: i.t, de: i.l, para: nova, key: i.key});
      edicoes[i.key] = {...(edicoes[i.key] || {}), l: nova};
    }
    await new Promise(r => setTimeout(r, 150));
  }
  gravarEdicoes(); recarregarItens();
  verificarLancamentos();
  ocupado = false;
  if (btn) { btn.disabled = false; btn.textContent = 'Atualizar datas'; }
  render();
  const quando = new Date().toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'});
  const resumo = mudancas.length
    ? `${mudancas.length} data(s) mudaram: ` + mudancas.slice(0, 3).map(m => `${m.t} → ${fmtData(m.para)}`).join('; ') + (mudancas.length > 3 ? '…' : '')
    : 'Nenhuma data mudou';
  notificar(`Datas verificadas em ${quando}: ${mudancas.length} mudança(s) de ${alvos.length} item(ns).`);
  mudancas.forEach(m => notificar(`${m.t}: ${m.de || 'sem data'} → ${fmtData(m.para)}`, m.key));
  toast(`${resumo}. Verificado em ${quando}.` + (semFonte ? ` ${semFonte} sem fonte de data configurada.` : ''));
}

async function atualizarDataItem(key){
  if (ocupado) return toast('Aguarde a busca terminar.');
  const i = ITEMS.find(x => x.key === key);
  if (!i) return;
  if (i.travado) return toast('Mídia bloqueada contra atualizações. Desative o cadeado para atualizar.');
  const temFonteCfg = typeof buscarDataItem === 'function'
    || fontesAplicaveis(i).some(id => FONTES[id].data);
  if (!temFonteCfg) return toast('Nenhuma fonte de data configurada para esta categoria.');
  ocupado = true;
  toast(`Buscando data de ${i.t}…`);
  try {
    let nova = '';
    if (typeof buscarDataItem === 'function') {
      const res = await buscarDataItem(i);
      nova = res?.data || '';
    } else {
      const ids = fontesAplicaveis(i).filter(id => FONTES[id].data);
      nova = (await buscarEmFontes(i, ids, 'data'))?.url || '';
    }
    const atualData = i.l || '';
    const menosPrecisa = nova.length < atualData.length && atualData.startsWith(nova);
    if (!nova) {
      toast(`Nenhuma data encontrada para ${i.t}.`);
    } else if (nova === atualData) {
      toast(`${i.t}: data já está atualizada (${fmtData(atualData)}).`);
    } else if (menosPrecisa) {
      toast(`${i.t}: mantendo data mais precisa (${fmtData(atualData)}).`);
    } else {
      edicoes[i.key] = {...(edicoes[i.key] || {}), l: nova};
      gravarEdicoes();
      recarregarItens();
      verificarLancamentos();
      render();
      if (modalKey === key && modalAberto()) preencherSheet(key);
      notificar(`${i.t}: ${atualData ? fmtData(atualData) : 'sem data'} → ${fmtData(nova)}`, i.key);
      feedbackUI('tap');
      toast(`${i.t}: ${atualData ? fmtData(atualData) : 'sem data'} → ${fmtData(nova)}.`);
    }
  } catch {
    toast(`Erro ao buscar data de ${i.t}.`);
  } finally {
    ocupado = false;
  }
}

function removerCapa(key){
  edicoes[key] = {...(edicoes[key] || {}), capa: null, capaFit: null, capaPos: null, capaPosX: null};
  gravarEdicoes();
  recarregarItens();
  delete capas[key];
  gravarJSON(CAPAS_KEY, capas);
  const capaInp = document.getElementById('n-capa');
  if (capaInp) capaInp.value = '';
  render();
  if (modalKey === key && modalAberto()) preencherSheet(key);
  toast('Capa removida.');
}

let reqCapas = 0;
let reqFundos = 0;
function aplicarFundoManual(key, url){
  edicoes[key] = {...(edicoes[key] || {}), fundo: url};
  gravarEdicoes();
  recarregarItens();
  if (modalKey === key && modalAberto()) preencherSheet(key);
  toast('Plano de fundo atualizado.');
}
function removerFundo(key){
  edicoes[key] = {...(edicoes[key] || {}), fundo: null, fundoPos: null, fundoFlip: null};
  gravarEdicoes();
  if (typeof fundosCache !== 'undefined') {
    delete fundosCache[key];
    gravarJSON(FUNDOS_KEY, fundosCache);
  }
  recarregarItens();
  if (modalKey === key && modalAberto()) preencherSheet(key);
  toast('Plano de fundo personalizado removido.');
}
async function abrirSeletorFundo(key){
  const i = ITEMS.find(x => x.key === key);
  const box = document.getElementById('det-fundos');
  if (!i || !box) return;
  if (!box.hidden) { box.hidden = true; return; }
  const capasBox = document.getElementById('det-capas');
  if (capasBox) capasBox.hidden = true;
  const meu = ++reqFundos;
  const googleUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(i.t + ' wallpaper artwork')}`;
  const temFundo = !!(typeof fundoDe === 'function' ? fundoDe(i).url : i.fundo);
  box.hidden = false;
  box.innerHTML = `
    <div class="capa-picker-head">
      <b>Escolher plano de fundo</b>
      <div class="capa-picker-acts">
        <a class="btn" href="${esc(googleUrl)}" target="_blank" rel="noopener">Procurar no Google</a>
        ${temFundo ? `<button class="btn" type="button" data-flip-fundo aria-pressed="${!!i.fundoFlip}" title="Espelhar fundo horizontalmente">⇄ Espelhar</button>` : ''}
        ${i.fundo ? '<button class="link" type="button" data-limpar-fundo>Voltar ao automático</button>' : ''}
        <button class="link" type="button" data-fechar-fundos>Fechar</button>
      </div>
    </div>
    <div class="capa-url-row">
      <input id="fundo-url-inp" class="field" type="url" placeholder="Cole o link de um banner/wallpaper (https://…)" value="${esc(i.fundo || '')}" autocomplete="off">
      <button class="btn" id="fundo-url-ok" type="button">Usar link</button>
    </div>
    <div id="fundo-res"><p class="hint" style="margin:0">Buscando banners e artes panorâmicas…</p></div>`;
  box.querySelector('[data-fechar-fundos]').addEventListener('click', () => { box.hidden = true; });
  box.querySelector('[data-limpar-fundo]')?.addEventListener('click', () => removerFundo(key));
  box.querySelector('[data-flip-fundo]')?.addEventListener('click', e => {
    const novo = !ITEMS.find(x => x.key === key)?.fundoFlip;
    edicoes[key] = {...(edicoes[key] || {}), fundoFlip: novo ? true : null};
    gravarEdicoes();
    recarregarItens();
    e.currentTarget.setAttribute('aria-pressed', String(novo));
    document.querySelector('#sheet .det-hero')?.classList.toggle('is-flipped-x', novo);
    document.querySelector('#sheet [data-pos-flip]')?.setAttribute('aria-pressed', String(novo));
    toast(novo ? 'Fundo espelhado.' : 'Espelhamento removido.');
  });
  const usarLink = () => {
    const u = document.getElementById('fundo-url-inp').value.trim();
    if (!/^https?:\/\//i.test(u)) return toast('O link precisa começar com http:// ou https://');
    aplicarFundoManual(key, u);
  };
  document.getElementById('fundo-url-ok').addEventListener('click', usarLink);
  document.getElementById('fundo-url-inp').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); usarLink(); } });
  const resEl = document.getElementById('fundo-res');
  const {itens, falhas} = typeof buscarOpcoesFundo === 'function' ? await buscarOpcoesFundo(i) : {itens: [], falhas: []};
  if (meu !== reqFundos || !box.isConnected) return;
  const grupos = [];
  const contGrupos = new Map();
  itens.forEach(r => {
    const g = r.grupo || r.fonte || 'Outros';
    if (!contGrupos.has(g)) {
      grupos.push(g);
      contGrupos.set(g, 0);
    }
    contGrupos.set(g, contGrupos.get(g) + 1);
  });
  let filtroGrupo = 'Todas';
  const renderFundos = () => {
    if (!itens.length) {
      resEl.innerHTML = '<p class="hint" style="margin:0">Nenhum banner automático encontrado. Use "Procurar no Google" e cole a URL direta de uma imagem wide acima.</p>' +
        (falhas.length ? `<p class="hint" style="margin:6px 0 0">Sem resposta: ${esc(falhas.join('; '))}</p>` : '');
      return;
    }
    const pillsHtml = grupos.length > 1
      ? `<div class="fundo-filtros" role="group" aria-label="Filtrar fundos por fonte">
          <button type="button" class="fundo-fpill" data-fundo-filtro="Todas" aria-pressed="${filtroGrupo === 'Todas'}">Todas (${itens.length})</button>
          ${grupos.map(g => `<button type="button" class="fundo-fpill" data-fundo-filtro="${esc(g)}" aria-pressed="${filtroGrupo === g}">${esc(g)} (${contGrupos.get(g)})</button>`).join('')}
        </div>`
      : '';
    const visiveis = itens
      .map((r, k) => ({r, k}))
      .filter(x => filtroGrupo === 'Todas' || (x.r.grupo || x.r.fonte || 'Outros') === filtroGrupo);
    resEl.innerHTML = `${pillsHtml}<div class="fundo-grid">${visiveis.map(({r, k}) => `<button type="button" class="capa-opt fundo-opt" data-fundo-idx="${k}" title="${esc(r.titulo)}"><img src="${esc(r.thumb || r.u)}" alt="" loading="lazy" referrerpolicy="no-referrer"><small>${esc(r.fonte)}</small></button>`).join('')}</div>` +
      (falhas.length ? `<p class="hint" style="margin:6px 0 0">Sem resposta: ${esc(falhas.join('; '))}</p>` : '');
    resEl.querySelectorAll('[data-fundo-filtro]').forEach(btn => {
      btn.addEventListener('click', () => {
        filtroGrupo = btn.dataset.fundoFiltro || 'Todas';
        renderFundos();
      });
    });
    resEl.querySelectorAll('[data-fundo-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = itens[Number(btn.dataset.fundoIdx)];
        if (r) aplicarFundoManual(key, r.u);
      });
    });
  };
  renderFundos();
  box.scrollIntoView({behavior: 'smooth', block: 'nearest'});
}
async function buscarOpcoesCapa(i){
  const tipoAtual = tipoOf(i);
  const ids = fontesAplicaveis(i);
  const falhas = [];
  const sgdbOut = [];
  const steamOut = [];
  const igdbOut = [];
  const outrosOut = [];
  const vistasU = new Set();
  const pushCapa = (lista, u, fonte, grupo, titulo, thumb, fb) => {
    const url = typeof u === 'string' ? u.trim() : '';
    if (!url || !/^https?:\/\//i.test(url) || vistasU.has(url)) return;
    vistasU.add(url);
    const th = (typeof thumb === 'string' && /^https?:\/\//i.test(thumb.trim())) ? thumb.trim() : url;
    lista.push({u: url, thumb: th, fb: fb || '', fonte, grupo: grupo || fonte, titulo: titulo || i.t});
  };
  const workerBase = typeof hubWorkerBase === 'function' ? hubWorkerBase() : '';
  const sh = typeof steamHeroInfoDe === 'function' ? steamHeroInfoDe(i) : null;
  const steamAppIdInicial = sh ? sh.appId : '';
  const tarefas = [];
  if (i.c === 'jogo' && workerBase && chaves.sgdb) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const qs = new URLSearchParams({limit: '12', q: i.t || ''});
        if (steamAppIdInicial) qs.set('steamId', steamAppIdInicial);
        const r = await fetch(`${workerBase}/sgdb/grids?${qs.toString()}`, {
          headers: typeof hubWorkerHeaders === 'function' ? hubWorkerHeaders({'X-SGDB-Key': chaves.sgdb}) : {'X-SGDB-Key': chaves.sgdb},
          signal: ctrl.signal
        });
        if (r.status === 404) {
          falhas.push('SteamGridDB (atualize o Worker no Cloudflare)');
          return;
        }
        const data = await r.json().catch(() => null);
        if (!r.ok || data?.ok === false) throw new Error(data?.error || `HTTP ${r.status}`);
        (data?.grids || []).forEach(g => {
          pushCapa(sgdbOut, g.url, 'SteamGridDB', 'SteamGridDB', data.gameName || i.t, g.thumb);
        });
      } catch (err) {
        falhas.push(`SteamGridDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (i.c === 'jogo') {
    if (steamAppIdInicial) {
      pushCapa(
        steamOut,
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppIdInicial}/library_600x900_2x.jpg`,
        'Steam Capa',
        'Steam',
        i.t,
        '',
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppIdInicial}/library_600x900.jpg`
      );
    } else if (workerBase) {
      tarefas.push((async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
        try {
          const qs = new URLSearchParams({q: i.t || ''});
          const r = await fetch(`${workerBase}/steam/media?${qs.toString()}`, {
            headers: typeof hubWorkerHeaders === 'function' ? hubWorkerHeaders() : {},
            signal: ctrl.signal
          });
          if (r.status === 404) return;
          const data = await r.json().catch(() => null);
          if (!r.ok || data?.ok === false) throw new Error(data?.error || `HTTP ${r.status}`);
          if (data?.appId) {
            pushCapa(
              steamOut,
              `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${data.appId}/library_600x900_2x.jpg`,
              'Steam Capa',
              'Steam',
              data.name || i.t,
              '',
              `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${data.appId}/library_600x900.jpg`
            );
          }
        } catch (err) {
          falhas.push(`Steam Store: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
        } finally { clearTimeout(timer); }
      })());
    }
  }
  if (i.c === 'jogo' && i.g != null && FONTES.igdb.ok() && configFontes.on.igdb !== false) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const u = await FONTES.igdb.busca(i, ctrl.signal);
        if (u) pushCapa(igdbOut, u, 'IGDB (ID exato)', 'IGDB', i.t);
      } catch (err) {
        falhas.push(`IGDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  ids.filter(id => FONTES[id].sugerir).forEach(id => {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const res = await FONTES[id].sugerir(i.t, tipoAtual, ctrl.signal);
        const grupoLimpo = FONTES[id].nome.replace(/\s*\(.*?\)\s*/g, '').trim() || FONTES[id].nome;
        const destino = id === 'igdb' ? igdbOut : outrosOut;
        (res || []).filter(r => r && r.capa).forEach(r => {
          pushCapa(destino, melhorarUrlCapa(r.capa), r.fonte || grupoLimpo, grupoLimpo, r.t || i.t);
        });
      } catch (err) {
        falhas.push(`${FONTES[id].nome}: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  });
  await Promise.all(tarefas);
  const merged = [...sgdbOut, ...steamOut, ...igdbOut, ...outrosOut];
  return {itens: merged.slice(0, 40), falhas};
}
function aplicarCapaManual(key, url, fonte){
  edicoes[key] = {...(edicoes[key] || {}), capa: url};
  gravarEdicoes();
  recarregarItens();
  capas[key] = {u: url, f: fonte || 'Manual'};
  gravarJSON(CAPAS_KEY, capas);
  const capaInp = document.getElementById('n-capa');
  if (capaInp) capaInp.value = url;
  const capaBox = document.getElementById('det-capas');
  if (capaBox) capaBox.hidden = true;
  render();
  if (modalKey === key && modalAberto()) preencherSheet(key);
  toast('Capa atualizada.');
}
async function abrirSeletorCapa(key){
  const i = ITEMS.find(x => x.key === key);
  const box = document.getElementById('det-capas');
  if (!i || !box) return;
  if (!box.hidden) { box.hidden = true; return; }
  const fundosBox = document.getElementById('det-fundos');
  if (fundosBox) fundosBox.hidden = true;
  const meu = ++reqCapas;
  const googleUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(i.t + ' cover')}`;
  box.hidden = false;
  box.innerHTML = `
    <div class="capa-picker-head">
      <b>Escolher capa</b>
      <div class="capa-picker-acts">
        <a class="btn" href="${esc(googleUrl)}" target="_blank" rel="noopener">Procurar no Google</a>
        ${capaDe(i) ? '<button class="link" type="button" data-remover-capa>Remover capa</button>' : ''}
        <button class="link" type="button" data-fechar-capas>Fechar</button>
      </div>
    </div>
    <div class="capa-url-row">
      <input id="capa-url-inp" class="field" type="url" placeholder="Cole o link da imagem (https://…)" value="${esc(i.capa || '')}" autocomplete="off">
      <button class="btn" id="capa-url-ok" type="button">Usar link</button>
    </div>
    ${capaDe(i) ? `<div class="capa-fit-bar">
      <div class="capa-fit-row">
        <span class="capa-fit-lbl">Enquadramento</span>
        <div class="capa-fit-pills" role="group" aria-label="Modo de enquadramento da capa">
          <button type="button" class="fundo-fpill" data-capa-fit="contain" aria-pressed="${i.capaFit !== 'cover'}">Ajustar (inteira)</button>
          <button type="button" class="fundo-fpill" data-capa-fit="cover" aria-pressed="${i.capaFit === 'cover'}">Preencher (recortar)</button>
        </div>
      </div>
      <div class="capa-fit-pos" id="capa-fit-pos-row"${i.capaFit === 'cover' ? '' : ' hidden'}>
        <div class="capa-fit-pills" role="group" aria-label="Posição do recorte">
          <button type="button" class="fundo-fpill" data-capa-preset="0" aria-pressed="false">Topo</button>
          <button type="button" class="fundo-fpill" data-capa-preset="50" aria-pressed="false">Centro</button>
          <button type="button" class="fundo-fpill" data-capa-preset="100" aria-pressed="false">Base</button>
        </div>
        <div class="capa-fit-rng-wrap">
          <input type="range" id="capa-fit-rng" min="0" max="100" step="1" value="50" aria-label="Ajustar posição do recorte">
          <span class="capa-fit-val" id="capa-fit-val">50%</span>
        </div>
      </div>
    </div>` : ''}
    <div id="capa-res"><p class="hint" style="margin:0">Buscando capas nas fontes…</p></div>`;
  box.querySelector('[data-fechar-capas]').addEventListener('click', () => { box.hidden = true; });
  box.querySelector('[data-remover-capa]')?.addEventListener('click', () => removerCapa(key));
  const posRow = box.querySelector('#capa-fit-pos-row');
  if (posRow) {
    const ehCapaLarga = () => {
      const img = document.querySelector('#det-flip .cover .fg');
      return !!(img && img.naturalWidth > 0 && img.naturalHeight > 0 && (img.naturalWidth / img.naturalHeight) > 0.76);
    };
    let fitModo = i.capaFit === 'cover' ? 'cover' : 'contain';
    let posY = (i.capaPos != null && !isNaN(Number(i.capaPos))) ? Math.max(0, Math.min(100, Math.round(Number(i.capaPos)))) : 50;
    let posX = (i.capaPosX != null && !isNaN(Number(i.capaPosX))) ? Math.max(0, Math.min(100, Math.round(Number(i.capaPosX)))) : 50;
    const rngEl = box.querySelector('#capa-fit-rng');
    const valEl = box.querySelector('#capa-fit-val');
    const presetBtns = [...box.querySelectorAll('[data-capa-preset]')];
    const modeBtns = [...box.querySelectorAll('[data-capa-fit]')];
    let tSalvarFit = null;
    const aplicarFitPreview = () => {
      const fg = document.querySelector('#det-flip .cover .fg');
      if (fg) {
        if (fitModo === 'cover') {
          fg.style.objectFit = 'cover';
          fg.style.objectPosition = `${posX}% ${posY}%`;
        } else {
          fg.style.objectFit = '';
          fg.style.objectPosition = '';
        }
      }
      modeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.capaFit === fitModo)));
      posRow.hidden = fitModo !== 'cover';
      const larga = ehCapaLarga();
      const labels = larga ? ['Esquerda', 'Centro', 'Direita'] : ['Topo', 'Centro', 'Base'];
      const ativo = larga ? posX : posY;
      presetBtns.forEach((b, idx) => {
        if (labels[idx]) b.textContent = labels[idx];
        b.setAttribute('aria-pressed', String(Number(b.dataset.capaPreset) === ativo));
      });
      if (rngEl) rngEl.value = String(ativo);
      if (valEl) valEl.textContent = `${ativo}%`;
    };
    const salvarFit = (imediato = false) => {
      clearTimeout(tSalvarFit);
      const gravar = () => {
        edicoes[key] = {
          ...(edicoes[key] || {}),
          capaFit: fitModo === 'cover' ? 'cover' : null,
          capaPos: (fitModo === 'cover' && posY !== 50) ? posY : null,
          capaPosX: (fitModo === 'cover' && posX !== 50) ? posX : null
        };
        gravarEdicoes();
        recarregarItens();
        render();
      };
      if (imediato) gravar();
      else tSalvarFit = setTimeout(gravar, 180);
    };
    modeBtns.forEach(b => {
      b.addEventListener('click', () => {
        fitModo = b.dataset.capaFit === 'cover' ? 'cover' : 'contain';
        aplicarFitPreview();
        salvarFit(true);
      });
    });
    presetBtns.forEach(b => {
      b.addEventListener('click', () => {
        const val = Math.max(0, Math.min(100, Number(b.dataset.capaPreset) || 0));
        if (ehCapaLarga()) posX = val;
        else posY = val;
        aplicarFitPreview();
        salvarFit(true);
      });
    });
    if (rngEl) {
      rngEl.addEventListener('input', () => {
        const val = Math.max(0, Math.min(100, Math.round(Number(rngEl.value) || 0)));
        if (ehCapaLarga()) posX = val;
        else posY = val;
        aplicarFitPreview();
        salvarFit(false);
      });
      rngEl.addEventListener('change', () => salvarFit(true));
    }
    const fgInit = document.querySelector('#det-flip .cover .fg');
    if (fgInit && !fgInit.complete) {
      fgInit.addEventListener('load', aplicarFitPreview, {once: true});
    }
    aplicarFitPreview();
  }
  const usarLink = () => {
    const u = document.getElementById('capa-url-inp').value.trim();
    if (!/^https?:\/\//i.test(u)) return toast('O link precisa começar com http:// ou https://');
    aplicarCapaManual(key, u, 'Link direto');
  };
  document.getElementById('capa-url-ok').addEventListener('click', usarLink);
  document.getElementById('capa-url-inp').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); usarLink(); } });
  const resEl = document.getElementById('capa-res');
  const {itens, falhas} = await buscarOpcoesCapa(i);
  if (meu !== reqCapas || !box.isConnected) return;
  const grupos = [];
  const contGrupos = new Map();
  itens.forEach(r => {
    const g = r.grupo || r.fonte || 'Outros';
    if (!contGrupos.has(g)) {
      grupos.push(g);
      contGrupos.set(g, 0);
    }
    contGrupos.set(g, contGrupos.get(g) + 1);
  });
  let filtroGrupo = 'Todas';
  const renderCapas = () => {
    if (!itens.length) {
      resEl.innerHTML = '<p class="hint" style="margin:0">Nenhuma capa encontrada nas fontes. Use "Procurar no Google" e cole o link da imagem acima.</p>' +
        (falhas.length ? `<p class="hint" style="margin:6px 0 0">Sem resposta: ${esc(falhas.join('; '))}</p>` : '');
      return;
    }
    const pillsHtml = grupos.length > 1
      ? `<div class="fundo-filtros" role="group" aria-label="Filtrar capas por fonte">
          <button type="button" class="fundo-fpill" data-capa-filtro="Todas" aria-pressed="${filtroGrupo === 'Todas'}">Todas (${itens.length})</button>
          ${grupos.map(g => `<button type="button" class="fundo-fpill" data-capa-filtro="${esc(g)}" aria-pressed="${filtroGrupo === g}">${esc(g)} (${contGrupos.get(g)})</button>`).join('')}
        </div>`
      : '';
    const visiveis = itens
      .map((r, k) => ({r, k}))
      .filter(x => filtroGrupo === 'Todas' || (x.r.grupo || x.r.fonte || 'Outros') === filtroGrupo);
    resEl.innerHTML = `${pillsHtml}<div class="capa-grid">${visiveis.map(({r, k}) => `<button type="button" class="capa-opt" data-capa-idx="${k}" title="${esc(r.titulo)}"><img src="${esc(r.thumb || r.u)}" data-fb="${esc(r.fb || '')}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="const fb=this.dataset.fb;if(fb){this.dataset.fb='';this.src=fb;}else{this.closest('.capa-opt')?.remove();}"><small>${esc(r.fonte)}</small></button>`).join('')}</div>` +
      (falhas.length ? `<p class="hint" style="margin:6px 0 0">Sem resposta: ${esc(falhas.join('; '))}</p>` : '');
    resEl.querySelectorAll('[data-capa-filtro]').forEach(btn => {
      btn.addEventListener('click', () => {
        filtroGrupo = btn.dataset.capaFiltro || 'Todas';
        renderCapas();
      });
    });
    resEl.querySelectorAll('[data-capa-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = itens[Number(btn.dataset.capaIdx)];
        if (r) aplicarCapaManual(key, r.u, r.fonte);
      });
    });
  };
  renderCapas();
  box.scrollIntoView({behavior: 'smooth', block: 'nearest'});
}

function inicializarHoldButton(btn, opts = {}){
  if (!btn) return;
  const label = opts.label || 'Segurar para excluir';
  const doneLabel = opts.doneLabel || 'Excluído';
  const holdTime = opts.holdTime ?? 1600;
  const releaseTime = opts.releaseTime ?? 200;
  const waveAmp = opts.waveAmplitude ?? 6;
  const pressScale = opts.pressScale ?? 0.97;
  const TAP_MS = 250, HIT_PAD = 10;
  const LINEAR = t => t;
  const EASE_OUT = t => 1 - Math.pow(1 - t, 3);
  const trashSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  const checkSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  const idleIcon = opts.icon !== undefined ? opts.icon : trashSvg;
  const doneIcon = opts.doneIcon !== undefined ? opts.doneIcon : checkSvg;
  const labelsHtml = `
    <span class="hold-button__idle"><span class="hold-button__icon">${idleIcon}</span><span>${esc(label)}</span></span>
    <span class="hold-button__done"><span class="hold-button__icon">${doneIcon}</span><span>${esc(doneLabel)}</span></span>`;
  btn.innerHTML = `
    <span class="hold-button__pulse" aria-hidden="true"></span>
    <span class="hold-button__label">${labelsHtml}</span>
    <span class="hold-button__clip" aria-hidden="true">
      <span class="hold-button__fill"><span class="hold-button__label hold-button__label--fill">${labelsHtml}</span></span>
      <span class="hold-button__crest"><span class="hold-button__label hold-button__label--fill">${labelsHtml}</span></span>
    </span>
    <span class="hold-button__sr">Segure por ${(holdTime / 1000).toFixed(1)} segundos para confirmar</span>`;
  btn.dataset.phase = 'idle';
  btn.dataset.direction = 'right';
  btn.dataset.glow = 'true';
  btn.style.setProperty('--hb-hold', `${holdTime}ms`);
  btn.style.setProperty('--hb-cycles', String(holdTime / 1100));
  btn.style.setProperty('--hb-release', `${releaseTime}ms`);
  btn.style.setProperty('--hb-press', String(pressScale));
  btn.style.setProperty('--hb-wave', `${waveAmp}px`);

  let phase = 'idle', inputKind = null;
  const gesture = {pointerId: null, start: 0, rect: null};
  const timers = {complete: 0};
  const motion = {raf: 0, p: 0, from: 0, to: 0, start: 0};

  const measure = () => {
    btn.style.setProperty('--hb-w', `${btn.offsetWidth}px`);
    btn.style.setProperty('--hb-h', `${btn.offsetHeight}px`);
  };
  measure();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  if (ro) ro.observe(btn);

  const go = (next, kind = null) => {
    phase = next; inputKind = kind;
    btn.dataset.phase = next;
    if (kind) btn.dataset.input = kind; else delete btn.dataset.input;
  };
  const clearTimers = () => { clearTimeout(timers.complete); };
  const cleanup = () => {
    clearTimers();
    cancelAnimationFrame(motion.raf);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
    if (ro) ro.disconnect();
  };
  const complete = () => {
    if (phase !== 'holding') return;
    if (performance.now() - gesture.start < holdTime - 50) return;
    clearTimers();
    go('done', inputKind);
    cleanup();
    if (opts.onHold) opts.onHold();
  };
  const drive = (to, duration, ease) => {
    cancelAnimationFrame(motion.raf);
    motion.from = motion.p; motion.to = to; motion.start = performance.now();
    const step = now => {
      if (!btn.isConnected) { cleanup(); return; }
      const t = duration > 0 ? Math.min(1, (now - motion.start) / duration) : 1;
      motion.p = motion.from + (motion.to - motion.from) * ease(t);
      btn.style.setProperty('--hb-p', motion.p.toFixed(4));
      if (t < 1) { motion.raf = requestAnimationFrame(step); return; }
      motion.raf = 0;
      if (motion.to === 1) complete();
    };
    motion.raf = requestAnimationFrame(step);
  };
  const begin = kind => {
    if (btn.disabled || phase !== 'idle') return false;
    measure();
    gesture.start = performance.now();
    gesture.rect = btn.getBoundingClientRect();
    go('holding', kind);
    drive(1, holdTime, LINEAR);
    timers.complete = setTimeout(complete, holdTime + 100);
    return true;
  };
  const release = ({drifted = false} = {}) => {
    if (phase !== 'holding') return;
    clearTimers();
    const held = performance.now() - gesture.start;
    go('idle');
    drive(0, releaseTime, EASE_OUT);
    if (!drifted && held < TAP_MS && opts.onTap) opts.onTap();
  };
  const endPointer = (e, options) => {
    if (e.pointerId !== gesture.pointerId) return;
    gesture.pointerId = null;
    try { if (btn.hasPointerCapture(e.pointerId)) btn.releasePointerCapture(e.pointerId); } catch {}
    release(options);
  };

  btn.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary || gesture.pointerId !== null) return;
    if (!begin('pointer')) return;
    gesture.pointerId = e.pointerId;
    try { btn.setPointerCapture(e.pointerId); } catch {}
  });
  btn.addEventListener('pointermove', e => {
    if (e.pointerId !== gesture.pointerId) return;
    const r = gesture.rect;
    if (!r) return;
    if (e.clientX < r.left - HIT_PAD || e.clientX > r.right + HIT_PAD || e.clientY < r.top - HIT_PAD || e.clientY > r.bottom + HIT_PAD) {
      endPointer(e, {drifted: true});
    }
  });
  btn.addEventListener('pointerup', e => endPointer(e));
  btn.addEventListener('pointercancel', e => endPointer(e, {drifted: true}));
  btn.addEventListener('lostpointercapture', e => endPointer(e, {drifted: true}));
  btn.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') endPointer(e, {drifted: true}); });
  btn.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (inputKind === 'key') release({drifted: true}); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) begin('key'); }
  });
  btn.addEventListener('keyup', e => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (inputKind === 'key') release(); }
  });
  btn.addEventListener('contextmenu', e => e.preventDefault());
  const onBlur = () => {
    if (!btn.isConnected) { cleanup(); return; }
    release({drifted: true});
  };
  const onVis = () => {
    if (!btn.isConnected) { cleanup(); return; }
    if (document.hidden) release({drifted: true});
  };
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVis);
}

function renderNotasMD(texto){
  const cru = String(texto || '').replace(/\r\n?/g, '\n');
  if (!cru.trim()) {
    return '<p class="flip-empty">Toque para adicionar anotações…<br><small>Aceita **negrito**, *itálico*, ~~riscado~~, `código` e listas.</small></p>';
  }
  const codes = [];
  const comPlaceholders = cru.replace(/`([^`\n]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });
  const formatarLinha = ln => {
    let s = esc(ln);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, rot, url) => `<a href="${url}" target="_blank" rel="noopener">${rot}</a>`);
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, pre, url) => `${pre}<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => `<code>${esc(codes[Number(idx)] || '')}</code>`);
    return s;
  };
  const linhas = comPlaceholders.split('\n');
  const out = [];
  let emLista = false;
  for (let i = 0; i < linhas.length; i++) {
    const m = /^\s*[-•*]\s+(.+)$/.exec(linhas[i]);
    if (m) {
      if (!emLista) { out.push('<ul>'); emLista = true; }
      out.push(`<li>${formatarLinha(m[1])}</li>`);
    } else {
      if (emLista) { out.push('</ul>'); emLista = false; }
      if (!linhas[i].trim()) {
        if (out.length && out[out.length - 1] !== '<br>') out.push('<br>');
      } else {
        if (out.length && out[out.length - 1] !== '</ul>' && out[out.length - 1] !== '<br>') out.push('<br>');
        out.push(formatarLinha(linhas[i]));
      }
    }
  }
  if (emLista) out.push('</ul>');
  return out.join('');
}

function abrirDetalhesDlg(key){
  const i = ITEMS.find(x => x.key === key);
  const dlg = document.getElementById('detalhesDlg');
  const box = document.getElementById('detalhes-sheet');
  if (!i || !dlg || !box) return;
  const sAtual = atual(i);
  const corSt = STATUS_COR[sAtual] || '#7b8190';
  const prioMap = {alta:'Alta', media:'Média', baixa:'Baixa'};
  const progTxt = fmtProg(i);
  const dur = fmtDuracaoDias(i.ini, i.k);
  const addStr = i.adicionadoEm ? new Date(i.adicionadoEm).toLocaleDateString('pt-BR', {dateStyle:'medium'}) : '';
  const ids = i.c === 'jogo' ? (typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : [])) : [];
  const steamId = ids.find(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x))) || '';
  const psnId = ids.find(x => typeof ehJogoPsn === 'function' && ehJogoPsn(x)) || '';

  const rows = [];
  rows.push(`<div class="det-meta-row"><span class="det-lbl">Status</span><span class="det-val"><span class="dot-chip" style="--c:${corSt}"></span>${esc(sAtual)}${ehEa(i) ? ' <span class="badge badge-ea">Early Access</span>' : ''}</span></div>`);
  if (i.n != null) rows.push(`<div class="det-meta-row"><span class="det-lbl">Nota</span><span class="det-val">★ ${fmtNota(i.n)} (${esc(NOTA_TXT(i.n))})</span></div>`);
  rows.push(`<div class="det-meta-row"><span class="det-lbl">Tipo</span><span class="det-val">${esc(tipoOf(i))} · ${esc(CATS[i.c]?.label || i.c)}</span></div>`);
  if (i.onde) rows.push(`<div class="det-meta-row"><span class="det-lbl">Onde</span><span class="det-val">${esc(i.onde)}</span></div>`);
  if (sAtual === 'Na fila' && i.prio && prioMap[i.prio]) rows.push(`<div class="det-meta-row"><span class="det-lbl">Prioridade</span><span class="det-val">${esc(prioMap[i.prio])}</span></div>`);
  if (progTxt) rows.push(`<div class="det-meta-row"><span class="det-lbl">Progresso</span><span class="det-val">${esc(progTxt)}</span></div>`);
  if (i.horasEst != null && i.horasEst > 0) rows.push(`<div class="det-meta-row"><span class="det-lbl">Duração est.</span><span class="det-val">${esc(String(i.horasEst).replace('.', ','))}h</span></div>`);
  if (i.preco != null && Number(i.preco) >= 0) {
    const precoFmt = Number(i.preco).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
    const horasBase = (i.prog && i.prog.un === 'h' && Number(i.prog.atual) > 0) ? Number(i.prog.atual) : (Number(i.horasEst) > 0 ? Number(i.horasEst) : 0);
    const cph = (horasBase > 0 && Number(i.preco) > 0) ? ` · ${(Number(i.preco) / horasBase).toLocaleString('pt-BR', {style:'currency', currency:'BRL'})}/h` : '';
    rows.push(`<div class="det-meta-row"><span class="det-lbl">Preço pago</span><span class="det-val">${esc(precoFmt)}${esc(cph)}${i.origemCompra ? ` <small class="det-orig">(${esc(i.origemCompra)})</small>` : ''}</span></div>`);
  } else if (i.origemCompra) {
    rows.push(`<div class="det-meta-row"><span class="det-lbl">Origem</span><span class="det-val">${esc(i.origemCompra)}</span></div>`);
  }
  if ((sAtual === 'Pausado' || sAtual === 'Abandonado') && i.motivo) rows.push(`<div class="det-meta-row"><span class="det-lbl">Motivo</span><span class="det-val">“${esc(i.motivo)}”</span></div>`);
  if (i.tOrd && i.tOrd !== i.t) rows.push(`<div class="det-meta-row"><span class="det-lbl">Ordenação</span><span class="det-val">${esc(i.tOrd)}</span></div>`);
  if (i.tags && i.tags.length) rows.push(`<div class="det-meta-row"><span class="det-lbl">Tags</span><span class="det-val det-dlg-tags">${i.tags.map(t => `<span class="det-info-tag">#${esc(t)}</span>`).join('')}</span></div>`);
  if (addStr) rows.push(`<div class="det-meta-row"><span class="det-lbl">Adicionado</span><span class="det-val">${esc(addStr)}</span></div>`);
  if (steamId || psnId || i.g != null) {
    const idBits = [];
    if (steamId) idBits.push(`Steam ${esc(steamId)}`);
    if (psnId) idBits.push(`PSN ${esc(typeof idPsnLimpo === 'function' ? idPsnLimpo(psnId) : psnId)}`);
    if (i.g != null) idBits.push(`IGDB ${esc(i.g)}`);
    rows.push(`<div class="det-meta-row"><span class="det-lbl">IDs</span><span class="det-val">${idBits.join(' · ')}</span></div>`);
  }
  if (i.travado) rows.push(`<div class="det-meta-row"><span class="det-lbl">Atualizações</span><span class="det-val">🔒 Bloqueadas automaticamente</span></div>`);
  if (i.video) rows.push(`<div class="det-meta-row"><span class="det-lbl">Gameplay</span><span class="det-val"><a class="link" href="${esc(i.video)}" target="_blank" rel="noopener">Abrir vídeo →</a></span></div>`);

  box.innerHTML = `
    <div class="head">
      <div>
        <h2 id="det-dlg-tit">Detalhes</h2>
        <p class="duelo-sub">${esc(i.t)}</p>
      </div>
      <button class="x" type="button" data-fechar-detalhes aria-label="Fechar">✕</button>
    </div>
    <div class="det-dlg-body">
      <div class="det-dates-grid">
        <div class="det-date-tile">
          <span class="det-date-lbl">Lançamento</span>
          <span class="det-date-val">${i.l ? esc(fmtData(i.l)) : '—'}</span>
        </div>
        <div class="det-date-tile">
          <span class="det-date-lbl">Início</span>
          <span class="det-date-val">${i.ini ? esc(fmtData(i.ini)) : '—'}</span>
        </div>
        <div class="det-date-tile">
          <span class="det-date-lbl">Conclusão</span>
          <span class="det-date-val">${i.k ? esc(fmtData(i.k)) : '—'}</span>
          ${dur ? `<p class="det-duracao">${esc(dur)}</p>` : ''}
        </div>
      </div>
      <div class="det-card det-meta">${rows.join('')}</div>
    </div>
    <div class="keys-actions form-foot">
      <button class="link" type="button" data-fechar-detalhes>Fechar</button>
      <div class="group">
        <button class="btn btn-primary" type="button" data-det-ir-editar>✎ Editar mídia</button>
      </div>
    </div>`;

  box.querySelectorAll('[data-fechar-detalhes]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
  box.querySelector('[data-det-ir-editar]')?.addEventListener('click', () => {
    fecharDialogo(dlg);
    abrirForm(key);
  });
  if (!dlg.open) dlg.showModal();
  box.scrollTop = 0;
}


/* ---------- detalhe extra (audiovisual/leitura), tudo em pt-BR ---------- */
const ICO_AUDIO = '<svg class="ico-idioma" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/></svg>';
const ICO_LEGENDA = '<svg class="ico-idioma" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M6.5 15h4M13.5 15h4M6.5 11.5h2.5M12 11.5h5.5"/></svg>';
const DET_EXTRA_KEY = 'trove-det-extra-v4';
const nomePais = c => { try { return new Intl.DisplayNames(['pt-BR'], {type:'region'}).of(c); } catch { return c; } };
const nomeIdioma = c => { try { return new Intl.DisplayNames(['pt-BR'], {type:'language'}).of(c); } catch { return c; } };
const GENEROS_MANGA_PT = {Action:'Ação',Adventure:'Aventura',Comedy:'Comédia',Drama:'Drama',Fantasy:'Fantasia',Horror:'Terror',Mystery:'Mistério',Romance:'Romance','Sci-Fi':'Ficção científica','Slice of Life':'Cotidiano',Sports:'Esporte',Supernatural:'Sobrenatural',Thriller:'Suspense',Psychological:'Psicológico',Historical:'Histórico','Martial Arts':'Artes marciais',Mecha:'Mecha',Music:'Música',School:'Escolar',Shounen:'Shounen',Shoujo:'Shoujo',Seinen:'Seinen',Josei:'Josei',Isekai:'Isekai',Reincarnation:'Reencarnação','Time Travel':'Viagem no tempo',Vampires:'Vampiros',Zombies:'Zumbis',Demons:'Demônios',Magic:'Magia',Monsters:'Monstros',Ninja:'Ninja',Samurai:'Samurai',Superhero:'Super-herói',Survival:'Sobrevivência',War:'Guerra',Crime:'Crime',Cooking:'Culinária',Medical:'Medicina',Philosophical:'Filosófico',Gore:'Gore',Mafia:'Máfia',Office:'Escritório',VideoGames:'Videogames','Virtual Reality':'Realidade virtual',Wuxia:'Wuxia',Xianxia:'Xianxia',Delinquents:'Delinquentes',Gyaru:'Gyaru',Harem:'Harém','Reverse Harem':'Harém reverso',Incest:'Incesto',Loli:'Loli',Shota:'Shota',Doujinshi:'Doujinshi',Oneshot:'One-shot','Long Strip':'Tira longa','Full Color':'Colorido','Web Comic':'Webcomic','Award Winning':'Premiado','Official Colored':'Colorido oficial',Fan:'Fã'};

async function buscarExtraTMDB(i){
  if (typeof chaves === 'undefined' || !chaves.tmdb) return null;
  const ano = (i.l || '').slice(0, 4);
  const kinds = typeof tmdbTiposParaItem === 'function' ? tmdbTiposParaItem(tipoOf(i)) : [tipoOf(i) === 'Filme' ? 'movie' : 'tv'];
  const doFetch = path => typeof tmdbFetch === 'function'
    ? tmdbFetch(path)
    : getJSON(`https://api.themoviedb.org/3${path}${path.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(chaves.tmdb)}`);
  let tipo = kinds[0], hit = null, hitData = '';
  if (typeof tmdbBuscarMelhor === 'function') {
    const res = await tmdbBuscarMelhor(i.t, kinds, ano);
    if (res) { tipo = res.kind; hit = res.item; hitData = res.data || ''; }
  } else {
    const busca = await doFetch(`/search/${tipo}?language=pt-BR&query=${encodeURIComponent(i.t)}${ano ? `&${tipo === 'movie' ? 'year' : 'first_air_date_year'}=${ano}` : ''}`);
    hit = busca.results?.[0] || (ano ? (await doFetch(`/search/${tipo}?language=pt-BR&query=${encodeURIComponent(i.t)}`)).results?.[0] : null);
  }
  if (!hit) return null;
  const d = await doFetch(`/${tipo}/${hit.id}?language=pt-BR&append_to_response=credits,watch/providers,release_dates,content_ratings`);
  const cert = tipo === 'movie'
    ? d.release_dates?.results?.find(r => r.iso_3166_1 === 'BR')?.release_dates?.find(r => r.certification)?.certification
    : d.content_ratings?.results?.find(r => r.iso_3166_1 === 'BR')?.rating;
  const prov = d['watch/providers']?.results?.BR;
  const onde = [...(prov?.flatrate || []), ...(prov?.free || []), ...(prov?.ads || [])]
    .filter((v, idx, a) => a.findIndex(x => x.provider_id === v.provider_id) === idx)
    .map(v => ({nome: v.provider_name, logo: v.logo_path ? `https://image.tmdb.org/t/p/w92${v.logo_path}` : ''}));
  const direcao = tipo === 'movie'
    ? (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => c.name)
    : (d.created_by || []).map(c => c.name);
  const normD = v => typeof parseDataISO === 'function' ? parseDataISO(v) : String(v || '').slice(0, 10);
  let lancamento = normD(tipo === 'movie' ? d.release_date : d.first_air_date);
  if (tipo === 'movie' && lancamento.length < 10 && typeof tmdbExtrairDataReleaseDates === 'function') {
    const rd = tmdbExtrairDataReleaseDates(d.release_dates);
    if (rd && (typeof melhorDataISO === 'function' ? melhorDataISO(lancamento, rd) : rd)) {
      lancamento = typeof melhorDataISO === 'function' ? melhorDataISO(lancamento, rd) : rd;
    }
  }
  if (!lancamento && hitData) lancamento = hitData;
  else if (hitData && typeof melhorDataISO === 'function') lancamento = melhorDataISO(lancamento, hitData);
  return {
    sinopse: d.overview || '',
    generos: (d.genres || []).map(g => g.name),
    temporadas: tipo === 'tv' ? (d.seasons || []).filter(t => t.episode_count).map(t => ({
      nome: t.season_number === 0 ? 'Especiais' : `Temporada ${t.season_number}`,
      eps: t.episode_count, ano: (t.air_date || '').slice(0, 4)})) : [],
    elenco: (d.credits?.cast || []).slice(0, 10).map(c => ({
      nome: c.name, personagem: c.character || '',
      foto: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : ''})),
    direcao, rotuloDirecao: tipo === 'movie' ? 'Direção' : 'Criação',
    estudio: (d.production_companies || [])[0]?.name || (d.networks || [])[0]?.name || '',
    onde, classificacao: cert || '',
    pais: (d.origin_country || d.production_countries?.map(c => c.iso_3166_1) || []).map(nomePais).join(', '),
    idioma: d.original_language ? nomeIdioma(d.original_language) : '',
    lancamento: lancamento || ''
  };
}

async function buscarExtraAnime(i){
  const r = await fetch('https://graphql.anilist.co', {method:'POST',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body: JSON.stringify({query:`query($s:String){Page(perPage:5){media(search:$s,type:ANIME){
      title{romaji english native} popularity genres countryOfOrigin
      startDate{year month day}
      studios(isMain:true){nodes{name}}
      characters(perPage:10,sort:ROLE){edges{node{name{full} image{large}}}}}}}`,
      variables:{s:i.t}})});
  if (!r.ok) throw new Error(`AniList HTTP ${r.status}`);
  const lista = (await r.json()).data?.Page?.media || [];
  if (!lista.length) return null;
  const fmtSd = sd => {
    if (!sd?.year) return '';
    const p = n => String(n).padStart(2, '0');
    if (!sd.month) return String(sd.year);
    if (!sd.day) return `${sd.year}-${p(sd.month)}`;
    return `${sd.year}-${p(sd.month)}-${p(sd.day)}`;
  };
  const ord = typeof pontuarMatchTitulo === 'function'
    ? pontuarMatchTitulo(lista, i.t, m => [m.title?.english, m.title?.romaji, m.title?.native], m => fmtSd(m.startDate), m => m.popularity || 0, (i.l || '').slice(0, 4))
    : lista;
  const m = ord[0];
  if (!m) return null;
  return {
    sinopse: '',
    generos: (m.genres || []).map(g => GENEROS_ANILIST_PT[g]).filter(Boolean),
    temporadas: [],
    elenco: (m.characters?.edges || []).map(e => ({nome: e.node?.name?.full || '', personagem: '', foto: e.node?.image?.large || ''})).filter(c => c.nome),
    direcao: [], rotuloDirecao: 'Direção',
    estudio: m.studios?.nodes?.[0]?.name || '',
    onde: [], classificacao: '',
    pais: m.countryOfOrigin ? nomePais(m.countryOfOrigin) : '', idioma: '',
    lancamento: typeof parseDataISO === 'function' ? parseDataISO(fmtSd(m.startDate)) : fmtSd(m.startDate)
  };
}

async function buscarExtraMangaDex(i){
  const r = await getJSON(`https://api.mangadex.org/manga?title=${encodeURIComponent(i.t)}&limit=5&includes[]=author&includes[]=artist&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica`);
  const m = (r.data || [])[0];
  if (!m) return null;
  const at = m.attributes || {};
  const rel = tipo => (m.relationships || []).filter(x => x.type === tipo).map(x => x.attributes?.name).filter(Boolean);
  const classif = {safe:'Livre', suggestive:'Sugestivo', erotica:'Erótico', pornographic:'Adulto'}[at.contentRating] || '';
  return {
    sinopse: at.description?.['pt-br'] || '',
    generos: (at.tags || []).map(t => GENEROS_MANGA_PT[t.attributes?.name?.en]).filter(Boolean).slice(0, 8),
    temporadas: [], elenco: [],
    direcao: rel('author'), rotuloDirecao: 'Autor',
    estudio: rel('artist').length ? `Arte: ${rel('artist').join(', ')}` : '',
    onde: [], classificacao: classif,
    pais: '', idioma: at.originalLanguage ? nomeIdioma(at.originalLanguage) : ''
  };
}


const GENEROS_ANILIST_PT = {Action:'Ação',Adventure:'Aventura',Comedy:'Comédia',Drama:'Drama',Ecchi:'Ecchi',Fantasy:'Fantasia',Horror:'Terror',MahouShoujo:'Mahou shoujo',Mecha:'Mecha',Music:'Música',Mystery:'Mistério',Psychological:'Psicológico',Romance:'Romance','Sci-Fi':'Ficção científica','Slice of Life':'Cotidiano',Sports:'Esporte',Supernatural:'Sobrenatural',Thriller:'Suspense'};

async function buscarExtraAniList(i){
  const r = await fetch('https://graphql.anilist.co', {method:'POST',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body: JSON.stringify({query:`query($s:String){Media(search:$s,type:MANGA){genres countryOfOrigin startDate{year month day}
      staff(perPage:10){edges{role node{name{full}}}}
      characters(perPage:10,sort:ROLE){edges{node{name{full} image{large}}}}}}`,
      variables:{s:i.t}})});
  if (!r.ok) throw new Error(`AniList HTTP ${r.status}`);
  const m = (await r.json()).data?.Media;
  if (!m) return null;
  const staff = m.staff?.edges || [];
  const autores = staff.filter(e => /story|original/i.test(e.role || '')).map(e => e.node?.name?.full).filter(Boolean);
  const artistas = staff.filter(e => /art/i.test(e.role || '') && !/story/i.test(e.role || '')).map(e => e.node?.name?.full).filter(Boolean);
  const sd = m.startDate;
  const rawDt = sd?.year ? (sd.month ? (sd.day ? `${sd.year}-${String(sd.month).padStart(2, '0')}-${String(sd.day).padStart(2, '0')}` : `${sd.year}-${String(sd.month).padStart(2, '0')}`) : String(sd.year)) : '';
  return {
    sinopse: '',
    generos: (m.genres || []).map(g => GENEROS_ANILIST_PT[g]).filter(Boolean),
    temporadas: [],
    elenco: (m.characters?.edges || []).map(e => ({nome: e.node?.name?.full || '', personagem: '', foto: e.node?.image?.large || ''})).filter(c => c.nome),
    direcao: autores, rotuloDirecao: 'Autor',
    estudio: artistas.length ? `Arte: ${artistas.join(', ')}` : '',
    onde: [], classificacao: '',
    pais: m.countryOfOrigin ? nomePais(m.countryOfOrigin) : '', idioma: '',
    lancamento: typeof parseDataISO === 'function' ? parseDataISO(rawDt) : rawDt
  };
}

async function buscarExtraLeitura(i){
  let base = null;
  try { base = await buscarExtraMangaDex(i); } catch {}
  let extra = null;
  try { extra = await buscarExtraAniList(i); } catch {}
  if (!base && !extra) return null;
  if (!base) return extra;
  if (!extra) return base;
  return {
    ...extra, ...base,
    sinopse: base.sinopse || '',
    generos: base.generos?.length ? base.generos : extra.generos,
    elenco: extra.elenco,
    direcao: base.direcao?.length ? base.direcao : extra.direcao,
    estudio: base.estudio || extra.estudio,
    pais: extra.pais, idioma: base.idioma,
    lancamento: extra.lancamento || ''
  };
}

const WIKIDATA_PAIS_PT = {
  Q155:'Brasil', Q30:'Estados Unidos', Q145:'Reino Unido', Q142:'França', Q159:'Rússia',
  Q17:'Japão', Q183:'Alemanha', Q29:'Espanha', Q38:'Itália', Q45:'Portugal',
  Q414:'Argentina', Q36:'Polônia', Q739:'Colômbia', Q16:'Canadá', Q27:'Irlanda',
  Q34:'Suécia', Q148:'China', Q884:'Coreia do Sul', Q96:'México', Q298:'Chile',
  Q146:'Reino Unido', Q55:'Países Baixos', Q39:'Suíça', Q40:'Áustria', Q20:'Noruega',
  Q35:'Dinamarca', Q33:'Finlândia', Q41:'Grécia', Q213:'Tchéquia', Q212:'Ucrânia',
  Q408:'Austrália', Q668:'Índia'
};
const WIKIDATA_IDIOMA_PT = {
  Q5146:'português', Q1860:'inglês', Q150:'francês', Q1321:'espanhol', Q188:'alemão',
  Q7737:'russo', Q5287:'japonês', Q652:'italiano', Q7850:'chinês', Q9176:'coreano',
  Q809:'polonês', Q9027:'sueco', Q7411:'holandês', Q9129:'grego', Q397:'latim',
  Q9035:'dinamarquês', Q9043:'norueguês', Q13955:'árabe', Q9288:'hebraico'
};
async function buscarLivroWikipediaPT(titulo){
  const q = String(titulo || '').trim();
  if (!q) return null;
  const buscarTermo = async termo => {
    const r = await getJSON(`https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(termo)}&srlimit=5&format=json&origin=*`);
    return Array.isArray(r?.query?.search) ? r.query.search : [];
  };
  let hits = await buscarTermo(`${q} livro`).catch(() => []);
  if (!hits.length) hits = await buscarTermo(q).catch(() => []);
  if (!hits.length) return null;
  const rejeitar = /\((?:filme|s[eé]rie|novela televisiva|telenovela|banda|[aá]lbum|can[cç][aã]o|m[uú]sica|jogo|videojogo|podcast)\)/i;
  const preferir = /\((?:livro|romance|novela|quadrinhos?|hq|banda desenhada|conto|obra|biografia)\)/i;
  const qNorm = typeof normBusca === 'function' ? normBusca(q) : q.toLowerCase();
  const validos = hits.filter(h => h && h.title && !rejeitar.test(h.title));
  if (!validos.length) return null;
  validos.sort((a, b) => {
    const score = h => {
      let sc = 0;
      const baseTitle = h.title.replace(/\s*\([^)]*\)\s*$/, '');
      const tn = typeof normBusca === 'function' ? normBusca(baseTitle) : baseTitle.toLowerCase();
      if (tn === qNorm) sc += 1000;
      else if (tn.startsWith(qNorm)) sc += 300;
      else if (tn.includes(qNorm)) sc += 120;
      if (preferir.test(h.title)) sc += 400;
      if (/\b(?:livro|romance|autor|publicado|escritor|obra)\b/i.test(h.snippet || '')) sc += 160;
      return sc;
    };
    return score(b) - score(a);
  });
  const escolhido = validos[0];
  const sum = await getJSON(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(escolhido.title.replace(/ /g, '_'))}`).catch(() => null);
  if (!sum || sum.type === 'disambiguation') return null;
  const sinopse = (sum.extract || '').trim();
  const qid = sum.wikibase_item || '';
  const out = {sinopse, tituloOriginal: '', lancamento: '', pais: '', idioma: ''};
  if (qid) {
    try {
      const wd = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qid)}&props=labels|claims&languages=pt|en&format=json&origin=*`);
      const ent = wd?.entities?.[qid];
      const claims = ent?.claims || {};
      const p1476 = claims.P1476?.[0]?.mainsnak?.datavalue?.value;
      if (p1476 && typeof p1476.text === 'string' && p1476.text.trim()) out.tituloOriginal = p1476.text.trim();
      else if (ent?.labels?.en?.value) out.tituloOriginal = ent.labels.en.value.trim();
      const p577 = claims.P577?.[0]?.mainsnak?.datavalue?.value?.time;
      if (p577 && typeof p577 === 'string') {
        const mt = /^\+?(\d{4})-(\d{2})-(\d{2})/.exec(p577);
        if (mt) {
          const raw = mt[2] === '00' ? mt[1] : (mt[3] === '00' ? `${mt[1]}-${mt[2]}` : `${mt[1]}-${mt[2]}-${mt[3]}`);
          out.lancamento = typeof parseDataISO === 'function' ? parseDataISO(raw) : raw;
        }
      }
      const p495Id = claims.P495?.[0]?.mainsnak?.datavalue?.value?.id;
      if (p495Id && WIKIDATA_PAIS_PT[p495Id]) out.pais = WIKIDATA_PAIS_PT[p495Id];
      const p407Id = claims.P407?.[0]?.mainsnak?.datavalue?.value?.id;
      if (p407Id && WIKIDATA_IDIOMA_PT[p407Id]) out.idioma = WIKIDATA_IDIOMA_PT[p407Id];
    } catch {}
  }
  return out;
}

async function buscarExtraLivro(i){
  const [abRes, gbRes, wikiRes] = await Promise.allSettled([
    typeof appleBooksBuscar === 'function' ? appleBooksBuscar(i.t) : Promise.resolve([]),
    typeof googleBooksBuscar === 'function' ? googleBooksBuscar(i.t, undefined, {anoHint: (i.l || '').slice(0, 4)}) : Promise.resolve([]),
    buscarLivroWikipediaPT(i.t)
  ]);
  const abLista = abRes.status === 'fulfilled' ? (abRes.value || []) : [];
  const gbLista = gbRes.status === 'fulfilled' ? (gbRes.value || []) : [];
  const wiki = wikiRes.status === 'fulfilled' ? wikiRes.value : null;
  const ab = abLista[0] || null;
  const gb = gbLista[0] || null;
  const gbPt = gbLista.find(x => (x.idioma || '').toLowerCase().startsWith('pt') && (x.sinopse || x.paginas || x.isbn)) || null;
  const gbComSinopse = gbLista.find(x => x.sinopse) || null;
  const isbnCandidato = (typeof extrairISBN === 'function' ? extrairISBN(i.t) : '') || gbPt?.isbn || gb?.isbn || gbLista.find(x => x.isbn)?.isbn || '';
  let br = null;
  if (isbnCandidato && typeof buscarBrasilApiISBN === 'function') {
    try { br = await buscarBrasilApiISBN(isbnCandidato); } catch {}
  }
  let olData = null;
  const faltaEssencial = !(br?.sinopse || gbPt?.sinopse || ab?.sinopse || wiki?.sinopse)
    || !(br?.autores?.length || gb?.autores?.length || ab?.autor)
    || !(br?.generos?.length || ab?.generos?.length || gb?.generos?.length);
  if (faltaEssencial) {
    try {
      const termoOL = wiki?.tituloOriginal || i.t;
      const ol = await getJSON(`https://openlibrary.org/search.json?q=${encodeURIComponent(termoOL)}&limit=5&fields=key,title,author_name,publisher,language,subject,cover_i,first_publish_year,edition_count`);
      const docs = (ol.docs || []).filter(d => d && d.title);
      const ord = typeof pontuarMatchTitulo === 'function'
        ? pontuarMatchTitulo(docs, termoOL, x => [x.title], x => x.first_publish_year ? String(x.first_publish_year) : '', x => x.edition_count || 0, (i.l || '').slice(0, 4))
        : docs;
      const doc = ord[0];
      if (doc) {
        let sinopseOL = '';
        if (doc.key) {
          try {
            const wk = await getJSON(`https://openlibrary.org${doc.key}.json`);
            const rawDesc = typeof wk?.description === 'string' ? wk.description : (wk?.description?.value || '');
            sinopseOL = typeof limparHtmlLivro === 'function' ? limparHtmlLivro(rawDesc) : rawDesc;
          } catch {}
        }
        const genOL = typeof traduzirGenerosLivro === 'function'
          ? traduzirGenerosLivro(Array.isArray(doc.subject) ? doc.subject.slice(0, 12) : [])
          : [];
        olData = {
          sinopse: sinopseOL,
          generos: genOL,
          autores: Array.isArray(doc.author_name) ? doc.author_name.filter(Boolean) : [],
          editora: Array.isArray(doc.publisher) ? (doc.publisher[0] || '') : '',
          capa: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : '',
          data: doc.first_publish_year ? String(doc.first_publish_year) : '',
          idioma: (doc.language || []).includes('por') ? 'português' : ''
        };
      }
    } catch {}
  }
  const sinopse = br?.sinopse
    || gbPt?.sinopse
    || ab?.sinopse
    || wiki?.sinopse
    || gbComSinopse?.sinopse
    || olData?.sinopse
    || '';
  const generosBrutos = [
    ...(br?.generos || []),
    ...(ab?.generos || []),
    ...(gbPt?.generos || gb?.generos || []),
    ...(olData?.generos || [])
  ];
  const generos = typeof traduzirGenerosLivro === 'function'
    ? traduzirGenerosLivro(generosBrutos)
    : [...new Set(generosBrutos)].slice(0, 6);
  const autores = br?.autores?.length ? br.autores
    : (gbPt?.autores?.length ? gbPt.autores
      : (gb?.autores?.length ? gb.autores
        : (ab?.autor ? [ab.autor]
          : (olData?.autores || []))));
  const editora = br?.editora || gbPt?.editora || gb?.editora || olData?.editora || '';
  const paginas = br?.paginas || gbPt?.paginas || gb?.paginas || 0;
  const isbn = br?.isbn || isbnCandidato || '';
  const pais = wiki?.pais || '';
  const idioma = wiki?.idioma
    || (gbPt?.idioma ? nomeIdioma(gbPt.idioma) : '')
    || (gb?.idioma ? nomeIdioma(gb.idioma) : '')
    || (ab ? 'português' : '')
    || olData?.idioma
    || '';
  const normD = v => typeof parseDataISO === 'function' ? parseDataISO(v) : String(v || '');
  const datas = [wiki?.lancamento, gbPt?.data, gb?.data, ab?.data, br?.data, olData?.data].map(normD).filter(Boolean);
  let lancamento = '';
  for (const dt of datas) {
    if (!lancamento) lancamento = dt;
    else if (dt.length > lancamento.length && dt.startsWith(lancamento)) lancamento = dt;
    else if (lancamento.length < 10 && dt.length === 10 && !wiki?.lancamento) lancamento = dt;
  }
  const capaCandidatos = [
    ab?.capa ? {u: ab.capa, f: 'Apple Books (BR)'} : null,
    br?.capa ? {u: br.capa, f: 'BrasilAPI (CBL)'} : null,
    gbPt?.capa ? {u: gbPt.capa, f: 'Google Books'} : null,
    gb?.capa ? {u: gb.capa, f: 'Google Books'} : null,
    olData?.capa ? {u: olData.capa, f: 'Open Library'} : null
  ].filter(Boolean);
  const melhorCapa = capaCandidatos[0] || null;
  if (!sinopse && !generos.length && !autores.length && !editora && !paginas && !isbn && !lancamento && !melhorCapa) return null;
  return {
    sinopse,
    generos,
    temporadas: [],
    elenco: [],
    direcao: autores,
    rotuloDirecao: 'Autor',
    estudio: editora,
    rotuloEstudio: 'Editora',
    onde: [],
    classificacao: '',
    pais,
    idioma,
    paginas,
    isbn,
    lancamento,
    capa: melhorCapa?.u || '',
    capaFonte: melhorCapa?.f || ''
  };
}


const GENEROS_JOGO_PT = {'Role-playing (RPG)':'RPG',Adventure:'Aventura',Action:'Ação',Shooter:'Tiro',Platform:'Plataforma',Puzzle:'Quebra-cabeça',Racing:'Corrida',Sport:'Esporte',Strategy:'Estratégia',Simulator:'Simulação',Indie:'Indie',Arcade:'Arcade',Fighting:'Luta','Real Time Strategy (RTS)':'Estratégia em tempo real','Turn-based strategy (TBS)':'Estratégia por turnos',Tactical:'Tático',"Hack and slash/Beat 'em up":"Hack and slash",'Point-and-click':'Point-and-click',Music:'Música',Pinball:'Pinball','Quiz/Trivia':'Quiz','Card & Board Game':'Cartas e tabuleiro',MOBA:'MOBA','Visual Novel':'Visual novel'};
const PAIS_NUM_PT = {840:'Estados Unidos',392:'Japão',826:'Reino Unido',250:'França',276:'Alemanha',124:'Canadá',410:'Coreia do Sul',156:'China',36:'Austrália',724:'Espanha',380:'Itália',528:'Países Baixos',752:'Suécia',246:'Finlândia',578:'Noruega',208:'Dinamarca',616:'Polônia',203:'Tchéquia',804:'Ucrânia',643:'Rússia',76:'Brasil',484:'México',32:'Argentina',554:'Nova Zelândia',372:'Irlanda',56:'Bélgica',756:'Suíça',40:'Áustria',620:'Portugal',792:'Turquia',356:'Índia',702:'Singapura',344:'Hong Kong',158:'Taiwan'};

async function buscarExtraJogo(i){
  if (typeof chaves !== 'undefined' && chaves.igdbId && chaves.igdbTok && typeof igdbQuery === 'function') {
    const campos = 'fields name,first_release_date,genres.name,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,involved_companies.company.country,age_ratings.category,age_ratings.rating,age_ratings.organization.name,age_ratings.rating_category.rating,language_supports.language.name,language_supports.language_support_type.name;';
    let lista = null;
    if (i.g != null) lista = await igdbQuery(`${campos} where id = ${i.g};`);
    if (!lista?.length) lista = await igdbQuery(`search "${String(i.t || '').replace(/["\\]/g, '')}"; ${campos} limit 5;`);
    const d = (lista || [])[0];
    if (d) {
      const empresas = d.involved_companies || [];
      const devs = empresas.filter(e => e.developer).map(e => e.company?.name).filter(Boolean);
      const pubs = empresas.filter(e => e.publisher).map(e => e.company?.name).filter(Boolean);
      const paisNum = empresas.find(e => e.developer && e.company?.country)?.company?.country;
      const classInd = (d.age_ratings || []).find(a => a.category === 6 || /class/i.test(a.organization?.name || ''));
      const notaClass = classInd ? ({28:'L',29:'10',30:'12',31:'14',32:'16',33:'18'}[classInd.rating] || String(classInd.rating_category?.rating || '').replace(/\D/g, '') || (/\bl\b/i.test(classInd.rating_category?.rating || '') ? 'L' : '')) : '';
      const sup = d.language_supports || [];
      const temSup = (nomes, tipo) => sup.some(l => nomes.includes(l.language?.name) && new RegExp(tipo, 'i').test(l.language_support_type?.name || ''));
      const idiomasJogo = {
        pt: {audio: temSup(['Portuguese (Brazil)', 'Portuguese (Portugal)', 'Portuguese'], 'audio'), legenda: temSup(['Portuguese (Brazil)', 'Portuguese (Portugal)', 'Portuguese'], 'subtitle')},
        en: {audio: temSup(['English'], 'audio'), legenda: temSup(['English'], 'subtitle')},
        outros: [...new Set(sup.map(l => l.language?.name).filter(Boolean))]
      };
      return {
        sinopse: '',
        generos: (d.genres || []).map(g => GENEROS_JOGO_PT[g.name] || g.name),
        temporadas: [], elenco: [],
        direcao: devs, rotuloDirecao: 'Desenvolvedora',
        estudio: pubs.length ? `Editora: ${pubs.join(', ')}` : '',
        onde: (d.platforms || []).map(pl => ({nome: pl.name, logo: ''})),
        rotuloOnde: 'Disponível em',
        classificacao: notaClass,
        pais: paisNum ? (PAIS_NUM_PT[paisNum] || '') : '',
        idioma: '', idiomasJogo,
        lancamento: d.first_release_date && typeof isoLocal === 'function' ? isoLocal(new Date(d.first_release_date * 1000)) : ''
      };
    }
  }
  if (typeof chaves !== 'undefined' && chaves.rawg) {
    const r = await getJSON(`https://api.rawg.io/api/games?key=${encodeURIComponent(chaves.rawg)}&search=${encodeURIComponent(i.t)}&page_size=1`);
    const top = r.results?.[0];
    if (!top) return null;
    const d = await getJSON(`https://api.rawg.io/api/games/${top.id}?key=${encodeURIComponent(chaves.rawg)}`);
    return {
      sinopse: '',
      generos: (d.genres || []).map(g => GENEROS_JOGO_PT[g.name] || g.name),
      temporadas: [], elenco: [],
      direcao: (d.developers || []).map(x => x.name), rotuloDirecao: 'Desenvolvedora',
      estudio: (d.publishers || []).length ? `Editora: ${d.publishers.map(x => x.name).join(', ')}` : '',
      onde: (d.platforms || []).map(x => ({nome: x.platform?.name, logo: ''})).filter(x => x.nome),
      rotuloOnde: 'Disponível em',
      classificacao: '', pais: '', idioma: '',
      lancamento: typeof parseDataISO === 'function' ? parseDataISO(d.released || '') : (d.released || '')
    };
  }
  return null;
}

function iconeClassInd(valor){
  const v = String(valor || '').trim().toLowerCase();
  const nota = v === 'l' || v.startsWith('livre') ? 'L' : (v.match(/\d+/) || [])[0];
  if (!['L','10','12','14','16','18'].includes(nota)) return esc(valor);
  return `<span class="classind classind-${nota.toLowerCase()}" title="Classificação indicativa: ${nota === 'L' ? 'Livre' : nota + ' anos'}">${nota}</span>`;
}

function htmlDetalheExtra(d, item){
  if (!d) return '';
  const sec = [];
  const sin = d.sinopse ? (typeof limparHtmlLivro === 'function' ? limparHtmlLivro(d.sinopse) : d.sinopse) : '';
  if (sin) sec.push(`<div class="det-extra-sec"><h4>Sinopse</h4><p class="det-sinopse">${esc(sin)}</p></div>`);
  const fatos = [];
  if (d.generos?.length) fatos.push(['Gêneros', d.generos.map(g => `<button type="button" class="det-chip-link" data-filtro-extra="genero|${esc(g)}" title="Filtrar por ${esc(g)}">${esc(g)}</button>`).join(' '), true]);
  if (d.direcao?.length) fatos.push([d.rotuloDirecao || 'Direção', d.direcao.map(g => `<button type="button" class="det-chip-link" data-filtro-extra="dev|${esc(g)}" title="Filtrar por ${esc(g)}">${esc(g)}</button>`).join(' '), true]);
  if (d.estudio) fatos.push([d.rotuloEstudio || (/^Editora: /i.test(d.estudio) ? 'Editora' : 'Estúdio'), d.estudio.replace(/^(Editora|Arte): /, '').split(', ').map(g => `<button type="button" class="det-chip-link" data-filtro-extra="estudio|${esc(g)}" title="Filtrar por ${esc(g)}">${esc(g)}</button>`).join(' '), true]);
  if (d.paginas > 0) fatos.push(['Páginas', `${d.paginas} páginas`]);
  if (d.isbn) fatos.push(['ISBN', d.isbn]);
  if (d.classificacao) fatos.push(['Classificação', iconeClassInd(d.classificacao), true]);
  if (d.pais) fatos.push(['País', d.pais]);
  if (d.idioma) fatos.push([d.rotuloIdioma || 'Idioma original', d.idioma]);
  if (d.idiomasJogo) {
    const semPtEn = !d.idiomasJogo.pt.audio && !d.idiomasJogo.pt.legenda && !d.idiomasJogo.en.audio && !d.idiomasJogo.en.legenda;
    const itemIdioma = (nome, obj) => {
      const tag = (ico, lbl, ok) =>
        `<span class="det-idioma-tag ${ok ? 'is-on' : 'is-off'}" title="${esc(lbl)} em ${esc(nome)}: ${ok ? 'disponível' : 'indisponível'}"><i class="det-idioma-dot" aria-hidden="true"></i>${ico}<span>${esc(lbl)}</span></span>`;
      return `<div class="det-idioma-linha"><span class="det-idioma-nome">${esc(nome)}</span><div class="det-idioma-tags">${tag(ICO_AUDIO, 'Áudio', !!obj.audio)}${tag(ICO_LEGENDA, 'Legenda', !!obj.legenda)}</div></div>`;
    };
    const valor = semPtEn && d.idiomasJogo.outros.length
      ? esc(d.idiomasJogo.outros.join(', '))
      : `<div class="det-idiomas">${itemIdioma('Português', d.idiomasJogo.pt)}${itemIdioma('Inglês', d.idiomasJogo.en)}</div>`;
    fatos.push(['Idiomas', valor, true, 'det-fato-largo']);
  }
  if (fatos.length) sec.push(`<div class="det-extra-sec"><div class="det-fatos">${fatos.map(([k, v, html, cls]) => `<div class="det-fato${cls ? ' ' + cls : ''}"><span>${esc(k)}</span><b>${html ? v : esc(v)}</b></div>`).join('')}</div></div>`);
  if (d.elenco?.length) sec.push(`<div class="det-extra-sec"><h4>Elenco</h4><div class="det-elenco-wrap"><div class="det-elenco">${d.elenco.map(c => `<div class="det-ator">${c.foto ? `<img src="${esc(c.foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="det-ator-ph"></span>'}<b>${esc(c.nome)}</b>${c.personagem ? `<small>${esc(c.personagem)}</small>` : ''}</div>`).join('')}</div></div></div>`);
  if (d.temporadas?.length) {
    const it = item || (typeof modalKey !== 'undefined' && modalKey ? ITEMS.find(x => x.key === modalKey) : null);
    const epsVistos = (it && it.epsVistos && typeof it.epsVistos === 'object') ? it.epsVistos : {};
    sec.push(`<div class="det-extra-sec"><h4>Temporadas</h4><div class="det-temps">${d.temporadas.map((t, idx) => {
      const tNum = String(t.numero || t.season_number || (idx + 1));
      const totalEp = Math.max(0, Math.min(3000, Number(t.eps) || 0));
      const mapaT = epsVistos[tNum] && typeof epsVistos[tNum] === 'object' ? epsVistos[tNum] : {};
      const vistosCnt = Object.keys(mapaT).filter(ep => mapaT[ep]).length;
      const temGrid = totalEp > 0 && it;
      const pctT = totalEp > 0 ? Math.round((vistosCnt / totalEp) * 100) : 0;
      return `<div class="det-temp${temGrid ? ' is-checkable' : ''}" data-temp-num="${esc(tNum)}">
        <div class="det-temp-head">
          <b>${esc(t.nome)}</b>
          <span>${temGrid ? `${vistosCnt}/${totalEp}` : `${t.eps} episódio${t.eps === 1 ? '' : 's'}`}${t.ano ? ` · ${esc(t.ano)}` : ''}</span>
        </div>
        ${temGrid ? `<div class="det-temp-bar"><i style="width:${pctT}%"></i></div>
        <div class="det-temp-eps">${Array.from({length: totalEp}, (_, eIdx) => {
          const epN = String(eIdx + 1);
          const on = !!mapaT[epN];
          return `<button type="button" class="ep-chk${on ? ' is-on' : ''}" data-ep-toggle="${esc(tNum)}:${epN}" aria-pressed="${on}" title="Episódio ${epN}">${epN}</button>`;
        }).join('')}</div>` : ''}
      </div>`;
    }).join('')}</div></div>`);
  }
  if (d.onde?.length) sec.push(`<div class="det-extra-sec"><h4>${esc(d.rotuloOnde || 'Onde assistir')}</h4><div class="det-onde">${d.onde.map(o => `<span class="det-prov">${o.logo ? `<img src="${esc(o.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}${esc(o.nome)}</span>`).join('')}</div></div>`);
  return sec.length ? `<div class="det-extra">${sec.join('')}</div>` : '';
}

let dragEpSuprimir = false;

function persistirExtra(i, d){
  if (!d || typeof edicoes === 'undefined') return;
  const generosExtra = d.generos || [];
  const devExtra = d.direcao || [];
  const estudioExtra = d.estudio ? d.estudio.replace(/^(Editora|Arte): /, '').split(', ').filter(Boolean) : [];
  const atualEd = edicoes[i.key] || {};
  const travado = !!(i.travado || atualEd.travado);
  const extraMudou = JSON.stringify([atualEd.generosExtra, atualEd.devExtra, atualEd.estudioExtra]) !== JSON.stringify([generosExtra, devExtra, estudioExtra]);
  const novaData = d.lancamento
    ? (typeof parseDataISO === 'function' ? parseDataISO(d.lancamento) : String(d.lancamento).trim())
    : '';
  const dataAtual = i.l || atualEd.l || '';
  const devePreencherData = !!(novaData && !travado && (!dataAtual || (novaData.length > dataAtual.length && novaData.startsWith(dataAtual))));
  const progAtualObj = atualEd.prog || i.prog;
  const devePreencherPaginas = !!(
    !travado
    && tipoOf(i) === 'Livro'
    && Number(d.paginas) > 0
    && progAtualObj
    && Number(progAtualObj.atual) > 0
    && !Number(progAtualObj.total)
  );
  let capaPreenchida = false;
  if (!travado && d.capa && typeof capas !== 'undefined' && !capaDe(i)) {
    capas[i.key] = {u: d.capa, f: d.capaFonte || 'Apple Books (BR)'};
    if (typeof gravarJSON === 'function' && typeof CAPAS_KEY !== 'undefined') gravarJSON(CAPAS_KEY, capas);
    capaPreenchida = true;
  }
  if (!extraMudou && !devePreencherData && !devePreencherPaginas && !capaPreenchida) return;
  if (extraMudou || devePreencherData || devePreencherPaginas) {
    const patch = {...atualEd};
    if (extraMudou) {
      patch.generosExtra = generosExtra;
      patch.devExtra = devExtra;
      patch.estudioExtra = estudioExtra;
    }
    if (devePreencherData) patch.l = novaData;
    if (devePreencherPaginas) patch.prog = {...progAtualObj, total: Number(d.paginas)};
    edicoes[i.key] = patch;
    gravarEdicoes();
    recarregarItens();
  }
  if (devePreencherData && typeof verificarLancamentos === 'function') verificarLancamentos();
  if ((devePreencherData || capaPreenchida || devePreencherPaginas) && typeof render === 'function') render();
  if (typeof modalKey !== 'undefined' && modalKey === i.key && typeof modalAberto === 'function' && modalAberto()) {
    if (devePreencherData) {
      const badges = document.querySelector('#sheet .det-badges-row');
      if (badges) {
        let el = badges.querySelector('.det-lanc-sutil');
        if (!el) {
          el = document.createElement('span');
          el.className = 'det-lanc-sutil';
          const ref = badges.querySelector('.dlc-link-btn');
          if (ref) badges.insertBefore(el, ref);
          else badges.appendChild(el);
        }
        el.textContent = fmtData(novaData);
      }
    }
    if (capaPreenchida) {
      const cov = document.querySelector('#sheet .flip-front .cover');
      if (cov && !cov.querySelector('img') && typeof capaHTML === 'function') {
        cov.classList.add('has-img');
        cov.insertAdjacentHTML('afterbegin', capaHTML(d.capa, true, i));
      }
    }
  }
}

let estadoAntesExtra = null;
function atualizarExtraChip(){
  const chip = document.getElementById('extraChip');
  if (!chip) return;
  if (!st.extra) { chip.hidden = true; chip.innerHTML = ''; return; }
  const [campo, ...resto] = st.extra.split('|');
  const rotulo = {genero:'Gênero', dev:'Desenvolvedora/Autor', estudio:'Estúdio/Editora'}[campo] || campo;
  chip.hidden = false;
  chip.innerHTML = `<span class="extra-chip">${esc(rotulo)}: <b>${esc(resto.join('|'))}</b><button type="button" data-extra-remover aria-label="Remover filtro e voltar">✕</button></span>`;
}
document.addEventListener('click', e => {
  if (e.target.closest?.('[data-extra-remover]')) {
    st.extra = '';
    if (estadoAntesExtra) { Object.assign(st, estadoAntesExtra); estadoAntesExtra = null; }
    const inp2 = document.getElementById('busca');
    if (inp2) inp2.value = st.q || '';
    render();
    return;
  }
  const b = e.target.closest?.('[data-filtro-extra]');
  if (!b) return;
  if (!st.extra) estadoAntesExtra = {grp: st.grp, tipo: st.tipo, q: st.q, tag: st.tag, onde: st.onde, ondeExact: st.ondeExact, notaFiltro: st.notaFiltro};
  st.extra = b.dataset.filtroExtra;
  st.grp = 'todos'; st.tipo = 'todos'; st.q = ''; st.tag = ''; st.onde = ''; st.notaFiltro = '';
  const inp = document.getElementById('busca');
  if (inp) inp.value = '';
  document.getElementById('modal')?.close?.();
  render();
  const [campo, ...resto] = st.extra.split('|');
  toast(`Filtrando por ${{genero:'gênero', dev:'desenvolvedora/autor', estudio:'estúdio/editora'}[campo] || campo}: ${resto.join('|')}`);
});

function conectarFadeElenco(root){
  if (!root) return;
  root.querySelectorAll('.det-elenco-wrap').forEach(wrap => {
    const sc = wrap.querySelector('.det-elenco');
    if (!sc || sc.dataset.fadeBound) return;
    sc.dataset.fadeBound = '1';
    const upd = () => {
      wrap.classList.toggle('has-more-r', sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 4);
      wrap.classList.toggle('has-more-l', sc.scrollLeft > 4);
    };
    sc.addEventListener('scroll', upd, {passive: true});
    requestAnimationFrame(upd);
  });
}

async function carregarDetalheExtra(i){
  const box = document.getElementById('det-extra');
  if (!box) return;
  const chaveCache = `${i.key}|${i.t}`;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(DET_EXTRA_KEY) || '{}'); } catch {}
  const guardado = cache[chaveCache];
  if (guardado && guardado.d && Date.now() - guardado.t < 7 * 24 * 3600 * 1000) {
    box.innerHTML = htmlDetalheExtra(guardado.d, i);
    conectarFadeElenco(box);
    persistirExtra(i, guardado.d);
    return;
  }
  box.innerHTML = `<div class="det-skel" aria-hidden="true"><div class="skel-line w-40"></div><div class="skel-line w-90"></div><div class="skel-line w-85"></div><div class="skel-line w-60"></div></div>`;
  try {
    let d = null;
    if (i.c === 'jogo') d = await buscarExtraJogo(i);
    else if (i.c === 'audiovisual') {
      d = await buscarExtraTMDB(i);
      if (!d && tipoOf(i) === 'Anime') d = await buscarExtraAnime(i);
    }
    else if (ehMangaTipo(tipoOf(i))) d = await buscarExtraLeitura(i);
    else d = await buscarExtraLivro(i);
    if (d && (d.sinopse || d.generos?.length || d.elenco?.length || d.direcao?.length || d.onde?.length || d.lancamento || d.paginas || d.isbn)) {
      cache[chaveCache] = {t: Date.now(), d};
      try { localStorage.setItem(DET_EXTRA_KEY, JSON.stringify(cache)); } catch {}
    }
    const atual = document.getElementById('det-extra');
    if (atual) {
      atual.innerHTML = htmlDetalheExtra(d, i);
      conectarFadeElenco(atual);
    }
    persistirExtra(i, d);
  } catch {
    const atual = document.getElementById('det-extra');
    if (atual && atual.querySelector('.det-skel')) atual.innerHTML = '';
  }
}

function preencherSheet(key){
  const i = ITEMS.find(x => x.key === key);
  const c = CATS[i.c];
  const sAtual = atual(i);
  const corSt = STATUS_COR[sAtual] || '#7b8190';
  const capa = capaDe(i);
  const fundo = typeof fundoDe === 'function' ? fundoDe(i) : {url: capa, blur: true, fallback: '', coverFallback: ''};
  const fundoPos = (i.fundoPos != null && !isNaN(Number(i.fundoPos))) ? Math.max(0, Math.min(100, Math.round(Number(i.fundoPos)))) : 26;
  let fundoPosSalvo = fundoPos;
  let fundoFlipSalvo = !!i.fundoFlip;
  const sheet = document.getElementById('sheet');
  sheet.className = 'sheet';
  sheet.style.setProperty('--modal-tint', c.tint);
  const baseJogo = (ehDlc(i) && i.base) ? ITEMS.find(x => x.key === i.base) : null;
  const minhasDlcs = (i.c === 'jogo' && !ehDlc(i)) ? dlcsDe(key) : [];
  const dlcsHtml = (i.c === 'jogo' && !ehDlc(i))
    ? `<div class="dlc-rel-box"><div class="dlc-rel-head">DLCs &amp; Expansões<span>${minhasDlcs.length}</span></div>${minhasDlcs.length
      ? `<div class="dlc-rel-list">${minhasDlcs.map(d => {
        const dc = capaDe(d), ds = atual(d);
        return `<button type="button" class="dlc-rel-item" data-abrir-rel="${esc(d.key)}">${dc ? `<img src="${esc(dc)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="dlc-rel-ph">${esc(d.t.charAt(0).toUpperCase())}</span>`}<span class="dlc-rel-info"><b>${esc(d.t)}</b><small><span class="dot-chip" style="--c:${STATUS_COR[ds] || '#7b8190'}"></span>${esc(ds)}${d.n != null ? ` · ★ ${fmtNota(d.n)}` : ''}</small></span><span class="dlc-rel-go" aria-hidden="true">→</span></button>`;
      }).join('')}</div>`
      : `<div class="det-empty-slot">
          <p class="det-empty-tit">Nenhuma DLC ou expansão registrada</p>
          <small class="det-empty-sub">Expansões vinculadas a este jogo aparecerão aqui.</small>
        </div>`
    }</div>`
    : '';
  const titleSideChips = [
    `<span class="det-chip det-chip-status"><span class="dot-chip" style="--c:${corSt}"></span>${esc(sAtual)}</span>`
  ];
  if (i.n != null) titleSideChips.push(`<span class="det-chip det-chip-nota">★ ${fmtNota(i.n)}</span>`);

  const actsBtns = [];
  if (i.video) actsBtns.push(`<a class="btn" href="${esc(i.video)}" target="_blank" rel="noopener">Ver gameplay</a>`);
  const progUn = (i.prog && i.prog.un) || (typeof progPadraoUn === 'function' ? progPadraoUn(i) : 'h');
  const progRot = {ep:'+1 Ep.', cap:'+1 Cap.', pag:'+1 Pág.', ed:'+1 Ed.', min:'+1 min', h:'+0,5h'}[progUn] || '+1';
  if (sAtual !== 'Concluído' && typeof fmtProg === 'function' && fmtProg(i)) {
    actsBtns.push(`<button class="btn" type="button" data-prog-mais title="Avançar progresso sem abrir a edição">${progRot} · ${esc(fmtProg(i))}</button>`);
  }

  const conqHtml = (() => {
    if (i.c !== 'jogo') return '';
    if (!conquistasAtivo()) {
      return `<div class="ach-det-box is-empty-ach">
        <div class="ach-det-head">
          <div class="ach-det-head-l"><span class="ach-det-title">${trofeuSVG(15)} Conquistas</span></div>
        </div>
        <div class="det-empty-slot">
          <p class="det-empty-tit">Conquistas desativadas</p>
          <small class="det-empty-sub">Ative em Configurações → Conquistas para acompanhar.</small>
        </div>
      </div>`;
    }
    const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
    const temSteamId = ids.some(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)));
    const prioId = (typeof idPrincipalConquistaDe === 'function' ? idPrincipalConquistaDe(i) : ids[0]) || null;
    const mapaC = typeof conquistasMapa === 'function' ? conquistasMapa(true) : {};
    const ach = prioId ? (mapaC[prioId] || (typeof conquistaDe === 'function' ? conquistaDe(prioId) : null)) : null;
    const faltaSteamBtn = (ids.length && !temSteamId)
      ? `<button class="ach-svc-pill" type="button" data-buscar-conq-jogo="${esc(key)}" title="Buscar pelo nome do jogo na Steam">+ Buscar Steam</button>`
      : '';
    const svcBtnsHtml = (ids.length > 0 || faltaSteamBtn) ? `<div class="ach-det-svcs">${ids.length > 0 ? ids.map(id => {
      const eId = mapaC[id];
      const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(id);
      const lbl = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(id, eId) : (psn ? 'PSN' : 'Steam');
      const temL = Array.isArray(eId?.achs) && eId.achs.length > 0;
      const platId = typeof ehPlatinadoConq === 'function' && ehPlatinadoConq(eId);
      const pctId = eId && eId.tot ? Math.round((eId.done / eId.tot) * 100) : null;
      const meta = platId ? (pctId < 100 ? ` · ${pctId}% Platina` : ' · 100%') : (pctId != null ? ` · ${pctId}%` : '');
      const actAttr = temL
        ? `data-ver-conquistas="${esc(id)}"`
        : (psn ? `data-puxar-psn-id="${esc(id)}"` : `data-puxar-conq-id="${esc(id)}"`);
      return `<button class="ach-svc-pill${platId ? ' is-plat' : ''}" type="button" aria-pressed="${id === prioId}" ${actAttr} title="Abrir lista em ${esc(lbl)}">${id === prioId ? '★ ' : ''}${esc(lbl)}${esc(meta)}</button>`;
    }).join('') : ''}${faltaSteamBtn}${ids.length > 1 ? (() => {
      const proxId = ids.find(id => id !== prioId);
      if (!proxId) return '';
      const nextLbl = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(proxId, mapaC[proxId]) : 'Outro';
      return `<button class="conq-sub-link" type="button" data-det-conq-prio="${esc(proxId)}" title="Definir como serviço principal">Priorizar ${esc(nextLbl)}</button>`;
    })() : ''}</div>` : '';
    if (ach && ach.tot) {
      const pctAch = Math.round((ach.done / ach.tot) * 100);
      const eh100 = ach.done >= ach.tot;
      const ehPlat = typeof ehPlatinadoConq === 'function' ? ehPlatinadoConq(ach) : eh100;
      const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
      const temLista = Array.isArray(ach.achs) && ach.achs.length > 0;
      const lblPrio = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(prioId, ach) : (psn ? 'PSN' : 'Steam');
      const btnAttr = temLista ? `data-ver-conquistas="${esc(prioId)}"` : (psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`);
      const btnTxt = temLista ? (psn ? 'Ver troféus' : 'Ver conquistas') : (psn ? 'Carregar troféus' : 'Puxar lista da Steam');
      const faltam = Math.max(0, ach.tot - ach.done);
      const ultStr = (ach.ult && typeof fmtDataUnix === 'function') ? fmtDataUnix(ach.ult) : '';
      const subBits = [esc(lblPrio)];
      if (ultStr) subBits.push(`Última em ${esc(ultStr)}`);
      if (eh100) subBits.push('100% concluído');
      else if (ehPlat) subBits.push(`Platinado · faltam ${faltam} (DLC)`);
      else subBits.push(`Faltam ${faltam}`);
      const desbloq = temLista
        ? ach.achs.filter(a => a && a[5]).sort((a, b) => Number(b[6] || 0) - Number(a[6] || 0))
        : [];
      const maxIcons = dlcsHtml ? 6 : 12;
      const previewImgs = [];
      if (typeof urlIconeSteam === 'function') {
        for (const a of desbloq) {
          if (previewImgs.length >= maxIcons) break;
          const arq = a[2] || a[3];
          if (!arq) continue;
          const src1 = urlIconeSteam(prioId, arq, 0);
          const src2 = urlIconeSteam(prioId, arq, 1);
          previewImgs.push(`<img class="conq-row-ico" src="${esc(src1)}" alt="" title="${esc(a[0])}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="${esc(src2)}" onerror="if(this.dataset.fb){const u=this.dataset.fb;this.dataset.fb='';this.src=u;}else{this.remove();}">`);
        }
      }
      const resto = Math.max(0, ach.done - previewImgs.length);
      const iconsBlockHtml = previewImgs.length
        ? `<button type="button" class="ach-det-icons" ${btnAttr} title="${esc(btnTxt)}">${previewImgs.join('')}${resto > 0 ? `<span class="conq-row-more">+${resto}</span>` : ''}</button>`
        : (!temLista ? `<button type="button" class="ach-det-load-hint" ${btnAttr}>Carregar ícones e lista completa →</button>` : '');
      return `<div class="ach-det-box has-stats${ehPlat ? ' is-100' : ''}">
        <div class="ach-det-head">
          <div class="ach-det-head-l">
            <span class="ach-det-title">${trofeuSVG(15)} ${psn ? 'Troféus' : 'Conquistas'} · ${esc(lblPrio)}</span>
            ${ehPlat ? `<span class="ach-det-plat" title="${eh100 ? 'Platinado (100%)' : 'Platinado (troféu de Platina)'}">${platinaSVG(20)}</span>` : ''}
          </div>
          <button class="btn" type="button" ${btnAttr}>${btnTxt}</button>
        </div>
        <div class="ach-det-sub">${subBits.map(s => `<span>${s}</span>`).join('<span>·</span>')}</div>
        <div class="ach-det-prog">
          <div class="ach-det-prog-meta">
            <span class="ach-det-prog-lbl">Progresso</span>
            <span class="ach-det-pct">${ach.done}/${ach.tot} · ${pctAch}%</span>
          </div>
          <div class="ach-det-bar"><i style="width:${pctAch}%"></i></div>
        </div>
        ${iconsBlockHtml}
        ${svcBtnsHtml}
      </div>`;
    }
    if (ids.length) {
      const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
      return `<div class="ach-det-box is-empty-ach">
        <div class="ach-det-head">
          <div class="ach-det-head-l">
            <span class="ach-det-title">${trofeuSVG(15)} ${psn ? `Troféus · ${esc(idPsnLimpo(prioId))}` : `Conquistas · Steam ${esc(prioId)}`}</span>
          </div>
          <button class="btn" type="button" ${psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`}>${psn ? 'Carregar troféus PSN' : 'Puxar conquistas da Steam'}</button>
        </div>
        <div class="ach-det-sub"><span>Conquistas vinculadas</span><span>·</span><span>0 conquistas sincronizadas</span></div>
        <div class="ach-det-prog">
          <div class="ach-det-prog-meta">
            <span class="ach-det-prog-lbl">Progresso</span>
            <span class="ach-det-pct">0/0 · 0%</span>
          </div>
          <div class="ach-det-bar"><i style="width:0%"></i></div>
        </div>
        ${svcBtnsHtml}
      </div>`;
    }
    return `<div class="ach-det-box is-empty-ach">
      <div class="ach-det-head">
        <div class="ach-det-head-l">
          <span class="ach-det-title">${trofeuSVG(15)} Conquistas</span>
        </div>
        <button class="btn" type="button" data-buscar-conq-jogo="${esc(key)}">Buscar na Steam</button>
      </div>
      <div class="ach-det-sub"><span>Conquistas não vinculadas</span><span>·</span><span>0 conquistas</span></div>
      <div class="ach-det-prog">
        <div class="ach-det-prog-meta">
          <span class="ach-det-prog-lbl">Progresso</span>
          <span class="ach-det-pct">0/0 · 0%</span>
        </div>
        <div class="ach-det-bar"><i style="width:0%"></i></div>
      </div>
      <small class="det-empty-sub det-empty-foot">Vincule à Steam ou PlayStation para acompanhar o progresso.</small>
    </div>`;
  })();

  const splitHtml = (dlcsHtml || conqHtml)
    ? `<div class="det-split${(dlcsHtml && conqHtml) ? ' is-pair' : ''}">${dlcsHtml}${conqHtml}</div>`
    : '';

  sheet.innerHTML = `
    <div class="sheet-grabber" aria-hidden="true"><span></span></div>
    <div class="det-sticky-bar" id="det-sticky-bar" aria-hidden="true">
      <div class="det-sticky-l">
        <span class="dot-chip" style="--c:${corSt}"></span>
        <strong class="det-sticky-tit">${esc(i.t)}</strong>
        ${i.n != null ? `<span class="det-sticky-nota">★ ${fmtNota(i.n)}</span>` : ''}
      </div>
      <div class="det-sticky-r">
        <button type="button" class="det-sticky-btn" data-sticky-prev aria-label="Anterior">‹</button>
        <button type="button" class="det-sticky-btn" data-sticky-next aria-label="Próxima">›</button>
        <button type="button" class="det-sticky-btn" data-sticky-fechar aria-label="Fechar">✕</button>
      </div>
    </div>
    <div class="det-hero${fundo.blur ? ' is-blur' : ''}${!fundo.url ? ' is-empty' : ''}${fundoFlipSalvo ? ' is-flipped-x' : ''}">
      ${fundo.url ? `<img class="det-hero-img" src="${esc(fundo.url)}" data-fb="${esc(fundo.fallback || '')}" data-cfb="${esc(fundo.coverFallback || '')}" style="object-position:center ${fundoPos}%" alt="" decoding="async" referrerpolicy="no-referrer">` : ''}
      <div class="det-hero-top">
        <div class="det-hero-nav">
          <button class="det-hero-btn det-hero-nav-btn" type="button" data-nav-prev aria-label="Mídia anterior" title="Anterior (←)">‹</button>
          <button class="det-hero-btn det-hero-nav-btn" type="button" data-nav-next aria-label="Próxima mídia" title="Próxima (→)">›</button>
        </div>
        <div class="det-hero-top-r">
          <button class="det-hero-btn det-hero-gear" type="button" data-hero-menu-btn aria-expanded="false" aria-haspopup="menu" aria-label="Opções da mídia" title="Detalhes, edição, capa e fundo"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
          <button class="x det-hero-x" type="button" data-fechar aria-label="Fechar">✕</button>
        </div>
      </div>
      ${fundo.url ? `<div class="det-hero-posbar" id="det-hero-posbar" hidden>
        <span class="det-hero-pos-hint">Arraste o fundo</span>
        <input type="range" id="det-hero-pos-rng" min="0" max="100" step="1" value="${fundoPos}" aria-label="Posição vertical do fundo">
        <span class="det-hero-pos-val" id="det-hero-pos-val">${fundoPos}%</span>
        <button type="button" class="det-hero-btn" data-pos-flip aria-pressed="${fundoFlipSalvo}" title="Espelhar fundo horizontalmente">⇄ Espelhar</button>
        <button type="button" class="det-hero-btn" data-pos-reset>Padrão</button>
        <button type="button" class="det-hero-btn is-save" data-pos-ok>✓ Salvar</button>
      </div>` : ''}
    </div>
    <div class="det-hero-menu" id="det-hero-menu" role="menu" hidden>
      <button class="det-hero-mi" type="button" role="menuitem" data-detalhes><span>ⓘ</span>Detalhes</button>
      <button class="det-hero-mi" type="button" role="menuitem" data-det-editar><span>✎</span>Editar mídia</button>
      ${!i.travado ? '<button class="det-hero-mi" type="button" role="menuitem" data-det-atualizar-data><span>↻</span>Atualizar data</button>' : ''}
      <button class="det-hero-mi" type="button" role="menuitem" data-det-colecoes><span>▤</span>Adicionar a lista…</button>
      ${capa ? '<button class="det-hero-mi" type="button" role="menuitem" data-zoom-capa><span>⊕</span>Ampliar capa</button>' : ''}
      <div class="det-hero-msep" aria-hidden="true"></div>
      <button class="det-hero-mi" type="button" role="menuitem" data-buscar-capa><span>🖼</span>Alterar capa</button>
      <button class="det-hero-mi" type="button" role="menuitem" data-buscar-fundo><span>🖼</span>Alterar plano de fundo</button>
      ${fundo.url ? '<button class="det-hero-mi" type="button" role="menuitem" data-pos-fundo aria-pressed="false"><span>↕</span>Ajustar posição do fundo</button>' : ''}
    </div>
    <div class="det-body">
      <div class="det det-stage">
        <div class="flip-card" id="det-flip">
          <div class="flip-inner">
            <div class="flip-face flip-front">
              <div class="cover${capa ? ' has-img' : ''}">${capaHTML(capa, true, i)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span></div>
              <span class="flip-hint">${i.notas && i.notas.trim() ? '<span class="has-notes"></span>' : ''}Virar · Anotações</span>
            </div>
            <div class="flip-face flip-back">
              <div class="flip-back-head">
                <span>Anotações</span>
                <div class="flip-back-acts">
                  <button type="button" class="btn flip-back-btn" data-notas-editar aria-label="Editar anotações" title="Editar anotações">✎</button>
                  <button type="button" class="btn flip-back-btn" data-flip-toggle>↺ Capa</button>
                </div>
              </div>
              <div id="notas-view" class="flip-view" tabindex="0" role="button" aria-label="Editar anotações">${renderNotasMD(i.notas || '')}</div>
              <textarea id="notas-item" class="field flip-ta" placeholder="Anotações… (aceita **negrito**, *itálico*, &#96;código&#96;)" hidden>${esc(i.notas || '')}</textarea>
            </div>
          </div>
        </div>
        <div class="det-stage-info">
          <div class="det-badges-row">
            <span class="badge${ehDlc(i) ? ' badge-dlc' : ''}">${esc(tipoOf(i))}</span>
            ${ehEa(i) ? '<span class="badge badge-ea">Early Access</span>' : ''}
            ${i.l ? `<span class="det-lanc-sutil">${esc(fmtData(i.l))}</span>` : ''}
            ${baseJogo ? `<button type="button" class="dlc-link-btn" data-abrir-rel="${esc(baseJogo.key)}">DLC de ${esc(baseJogo.t)} →</button>` : ''}
          </div>
          <div class="det-title-row">
            <h2 id="m-title">${esc(i.t)}</h2>
            <div class="det-title-side">${titleSideChips.join('')}</div>
          </div>
          ${((sAtual === 'Pausado' || sAtual === 'Abandonado') && i.motivo) ? `<p class="det-motivo-view">“${esc(i.motivo)}”</p>` : ''}
          ${actsBtns.length ? `<div class="det-acts-main">${actsBtns.join('')}</div>` : ''}
        </div>
      </div>
      <div class="det-below">
        <div id="det-capas" class="capa-picker" hidden></div>
        <div id="det-fundos" class="capa-picker fundo-picker" hidden></div>
        ${splitHtml}
        <div id="det-extra"></div>
      </div>
    </div>`;
  const stickyBar = document.getElementById('det-sticky-bar');
  if (stickyBar && !sheet.dataset.stickyBound) {
    sheet.dataset.stickyBound = '1';
    sheet.addEventListener('scroll', () => {
      const sb = document.getElementById('det-sticky-bar');
      if (!sb) return;
      const show = sheet.scrollTop > 180;
      sb.classList.toggle('is-visible', show);
      sb.setAttribute('aria-hidden', String(!show));
    }, {passive: true});
  }
  const heroBox = sheet.querySelector('.det-hero');
  const heroImg = sheet.querySelector('.det-hero-img');
  if (heroBox && heroImg) {
    heroImg.addEventListener('click', e => {
      if (heroBox.classList.contains('is-repositioning')) return;
      if (e.target.closest('button, input, .det-hero-posbar, .det-hero-top')) return;
      if (typeof abrirLightbox === 'function') abrirLightbox(heroImg.currentSrc || heroImg.src, i.t);
    });
    heroImg.addEventListener('error', () => {
      const fb = heroImg.dataset.fb || '';
      const cfb = heroImg.dataset.cfb || '';
      if (fb) { heroImg.dataset.fb = ''; heroImg.src = fb; }
      else if (cfb) { heroImg.dataset.cfb = ''; heroBox.classList.add('is-blur'); heroImg.src = cfb; }
      else { heroImg.remove(); heroBox.classList.add('is-empty'); }
    });
    const posBtn = sheet.querySelector('[data-pos-fundo]');
    const posBar = document.getElementById('det-hero-posbar');
    const posRng = document.getElementById('det-hero-pos-rng');
    const posVal = document.getElementById('det-hero-pos-val');
    const posFlipBtn = heroBox.querySelector('[data-pos-flip]');
    let posAtual = fundoPosSalvo;
    let flipAtual = fundoFlipSalvo;
    const aplicarPosPreview = p => {
      posAtual = Math.max(0, Math.min(100, Math.round(Number(p) || 0)));
      heroImg.style.objectPosition = `center ${posAtual}%`;
      if (posRng) posRng.value = String(posAtual);
      if (posVal) posVal.textContent = `${posAtual}%`;
    };
    const aplicarFlipPreview = on => {
      flipAtual = !!on;
      heroBox.classList.toggle('is-flipped-x', flipAtual);
      if (posFlipBtn) posFlipBtn.setAttribute('aria-pressed', String(flipAtual));
      const pBtn = document.querySelector('#det-fundos [data-flip-fundo]');
      if (pBtn) pBtn.setAttribute('aria-pressed', String(flipAtual));
    };
    const setModoPos = (on, restaurar = true) => {
      if (on) {
        fundoFlipSalvo = !!ITEMS.find(x => x.key === key)?.fundoFlip;
        flipAtual = fundoFlipSalvo;
        if (posFlipBtn) posFlipBtn.setAttribute('aria-pressed', String(flipAtual));
      }
      heroBox.classList.toggle('is-repositioning', !!on);
      if (posBar) posBar.hidden = !on;
      if (posBtn) posBtn.setAttribute('aria-pressed', String(!!on));
      if (!on && restaurar) {
        aplicarPosPreview(fundoPosSalvo);
        aplicarFlipPreview(fundoFlipSalvo);
      }
    };
    if (posBtn) posBtn.addEventListener('click', () => setModoPos(!heroBox.classList.contains('is-repositioning'), true));
    if (posFlipBtn) posFlipBtn.addEventListener('click', () => aplicarFlipPreview(!flipAtual));
    if (posRng) posRng.addEventListener('input', () => aplicarPosPreview(posRng.value));
    heroBox.querySelector('[data-pos-reset]')?.addEventListener('click', () => {
      aplicarPosPreview(26);
      aplicarFlipPreview(false);
    });
    heroBox.querySelector('[data-pos-ok]')?.addEventListener('click', () => {
      edicoes[key] = {
        ...(edicoes[key] || {}),
        fundoPos: posAtual === 26 ? null : posAtual,
        fundoFlip: flipAtual ? true : null
      };
      fundoPosSalvo = posAtual;
      fundoFlipSalvo = flipAtual;
      gravarEdicoes();
      recarregarItens();
      setModoPos(false, false);
      toast('Ajuste do fundo salvo.');
    });
    let dragPos = null;
    heroBox.addEventListener('pointerdown', e => {
      if (!heroBox.classList.contains('is-repositioning')) return;
      if (e.target.closest('button, input, .det-hero-posbar, .det-hero-top')) return;
      e.preventDefault();
      dragPos = {y: e.clientY, start: posAtual, pid: e.pointerId};
      try { heroBox.setPointerCapture(e.pointerId); } catch {}
    });
    heroBox.addEventListener('pointermove', e => {
      if (!dragPos) return;
      const dy = e.clientY - dragPos.y;
      const h = Math.max(120, heroBox.clientHeight || 440);
      aplicarPosPreview(dragPos.start - (dy / h) * 100);
    });
    const endDragPos = e => {
      if (!dragPos) return;
      try { if (dragPos.pid != null) heroBox.releasePointerCapture(dragPos.pid); } catch {}
      dragPos = null;
    };
    heroBox.addEventListener('pointerup', endDragPos);
    heroBox.addEventListener('pointercancel', endDragPos);
  }
  if (typeof buscarFundoAuto === 'function') buscarFundoAuto(i);
  if (typeof atualizarAmbientGlow === 'function') atualizarAmbientGlow(capa);
  carregarDetalheExtra(i);
  const heroMenuBtn = sheet.querySelector('[data-hero-menu-btn]');
  const heroMenu = document.getElementById('det-hero-menu');
  const setHeroMenuOpen = on => {
    if (!heroMenu) return;
    heroMenu.hidden = !on;
    if (heroMenuBtn) heroMenuBtn.setAttribute('aria-expanded', String(!!on));
  };
  heroMenuBtn?.addEventListener('click', e => {
    e.stopPropagation();
    if (!heroMenu) return;
    setHeroMenuOpen(heroMenu.hidden);
  });
  sheet.querySelector('[data-nav-prev]')?.addEventListener('click', () => navegarModal(-1));
  sheet.querySelector('[data-nav-next]')?.addEventListener('click', () => navegarModal(1));
  sheet.querySelector('[data-sticky-prev]')?.addEventListener('click', () => navegarModal(-1));
  sheet.querySelector('[data-sticky-next]')?.addEventListener('click', () => navegarModal(1));
  sheet.querySelector('[data-sticky-fechar]')?.addEventListener('click', () => fecharDialogo(document.getElementById('modal')));
  sheet.querySelector('[data-det-colecoes]')?.addEventListener('click', () => {
    setHeroMenuOpen(false);
    if (typeof abrirPickerColecoes === 'function') abrirPickerColecoes(key);
  });
  sheet.querySelector('[data-zoom-capa]')?.addEventListener('click', () => {
    setHeroMenuOpen(false);
    if (typeof abrirLightbox === 'function' && capa) abrirLightbox(capa, i.t);
  });
  sheet.onclick = e => {
    if (dragEpSuprimir) return;
    if (heroMenu && !heroMenu.hidden) {
      if (e.target.closest('[data-hero-menu-btn]')) return;
      if (e.target.closest('#det-hero-menu button') || !heroMenu.contains(e.target)) {
        setHeroMenuOpen(false);
      }
    }
    const epBtn = e.target.closest?.('[data-ep-toggle]');
    if (epBtn) {
      const [tNum, epN] = epBtn.dataset.epToggle.split(':');
      const curEd = edicoes[key] || {};
      const mapa = JSON.parse(JSON.stringify((curEd.epsVistos && typeof curEd.epsVistos === 'object') ? curEd.epsVistos : (ITEMS.find(x => x.key === key)?.epsVistos || {})));
      if (!mapa[tNum] || typeof mapa[tNum] !== 'object') mapa[tNum] = {};
      const novo = !mapa[tNum][epN];
      if (novo) mapa[tNum][epN] = 1;
      else delete mapa[tNum][epN];
      if (!Object.keys(mapa[tNum]).length) delete mapa[tNum];
      edicoes[key] = {...curEd, epsVistos: Object.keys(mapa).length ? mapa : null, ultimaInteracao: Date.now()};
      gravarEdicoes();
      recarregarItens();
      epBtn.classList.toggle('is-on', novo);
      epBtn.setAttribute('aria-pressed', String(novo));
      const tempCard = epBtn.closest('.det-temp');
      if (tempCard) {
        const total = tempCard.querySelectorAll('.ep-chk').length;
        const feitos = tempCard.querySelectorAll('.ep-chk.is-on').length;
        const sp = tempCard.querySelector('.det-temp-head span');
        if (sp) sp.textContent = `${feitos}/${total}`;
        const bar = tempCard.querySelector('.det-temp-bar i');
        if (bar) bar.style.width = `${total ? Math.round((feitos / total) * 100) : 0}%`;
      }
      feedbackUI('tap');
    }
  };
  /* Arrastar para marcar varios episodios de uma vez (mouse: clicar e arrastar; toque: segurar e arrastar) */
  let dragEp = null;
  const dragEpPrevia = () => {
    if (!dragEp) return;
    const lo = Math.min(dragEp.ini, dragEp.fim), hi = Math.max(dragEp.ini, dragEp.fim);
    dragEp.chips.forEach((c, n) => {
      const on = (n >= lo && n <= hi) ? dragEp.valor : dragEp.orig[n];
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', String(on));
    });
  };
  const dragEpFim = confirmar => {
    const d = dragEp;
    dragEp = null;
    if (!d) return;
    clearTimeout(d.timer);
    if (!d.ativo) return;
    dragEpSuprimir = true;
    setTimeout(() => { dragEpSuprimir = false; }, 60);
    if (!confirmar) {
      d.chips.forEach((c, n) => { c.classList.toggle('is-on', d.orig[n]); c.setAttribute('aria-pressed', String(d.orig[n])); });
      return;
    }
    const tNum = d.tNum;
    const curEd = edicoes[key] || {};
    const mapa = JSON.parse(JSON.stringify((curEd.epsVistos && typeof curEd.epsVistos === 'object') ? curEd.epsVistos : (ITEMS.find(x => x.key === key)?.epsVistos || {})));
    if (!mapa[tNum] || typeof mapa[tNum] !== 'object') mapa[tNum] = {};
    d.chips.forEach(c => {
      const epN = c.dataset.epToggle.split(':')[1];
      if (c.classList.contains('is-on')) mapa[tNum][epN] = 1; else delete mapa[tNum][epN];
    });
    if (!Object.keys(mapa[tNum]).length) delete mapa[tNum];
    edicoes[key] = {...curEd, epsVistos: Object.keys(mapa).length ? mapa : null, ultimaInteracao: Date.now()};
    gravarEdicoes();
    recarregarItens();
    const tempCard = d.grid.closest('.det-temp');
    if (tempCard) {
      const total = d.chips.length;
      const feitos = d.chips.filter(c => c.classList.contains('is-on')).length;
      const sp = tempCard.querySelector('.det-temp-head span');
      if (sp) sp.textContent = `${feitos}/${total}`;
      const bar = tempCard.querySelector('.det-temp-bar i');
      if (bar) bar.style.width = `${total ? Math.round((feitos / total) * 100) : 0}%`;
    }
    feedbackUI('tap');
  };
  sheet.onpointerdown = e => {
    const b = e.target.closest?.('.ep-chk');
    if (!b || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const grid = b.parentElement;
    const chips = [...grid.querySelectorAll('.ep-chk')];
    const ini = chips.indexOf(b);
    dragEp = {grid, chips, ini, fim: ini, valor: !b.classList.contains('is-on'), ativo: false,
      touch: e.pointerType !== 'mouse', x: e.clientX, y: e.clientY, timer: null,
      orig: chips.map(c => c.classList.contains('is-on')), tNum: b.dataset.epToggle.split(':')[0]};
    if (dragEp.touch) {
      const d = dragEp;
      d.timer = setTimeout(() => { if (dragEp === d) { d.ativo = true; feedbackUI('tap'); dragEpPrevia(); } }, 280);
    }
  };
  sheet.onpointermove = e => {
    if (!dragEp) return;
    if (dragEp.touch && !dragEp.ativo) {
      if (Math.hypot(e.clientX - dragEp.x, e.clientY - dragEp.y) > 8) { clearTimeout(dragEp.timer); dragEp = null; }
      return;
    }
    const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.ep-chk');
    const n = alvo ? dragEp.chips.indexOf(alvo) : -1;
    if (n < 0) return;
    if (!dragEp.ativo && n !== dragEp.ini) dragEp.ativo = true;
    if (dragEp.ativo && n !== dragEp.fim) { dragEp.fim = n; dragEpPrevia(); }
    else if (dragEp.ativo) dragEpPrevia();
  };
  sheet.ontouchmove = e => { if (dragEp?.ativo && e.cancelable) e.preventDefault(); };
  sheet.onpointerup = () => dragEpFim(true);
  sheet.onpointercancel = () => dragEpFim(!!dragEp?.ativo && !dragEp.touch);
  sheet.onpointerleave = null;
  document.querySelector('[data-fechar]').addEventListener('click', () => fecharDialogo(document.getElementById('modal')));
  sheet.querySelector('[data-detalhes]')?.addEventListener('click', () => { setHeroMenuOpen(false); abrirDetalhesDlg(key); });
  sheet.querySelector('[data-det-editar]')?.addEventListener('click', () => { setHeroMenuOpen(false); abrirForm(key); });
  sheet.querySelector('[data-det-atualizar-data]')?.addEventListener('click', () => { setHeroMenuOpen(false); atualizarDataItem(key); });
  sheet.querySelector('[data-prog-mais]')?.addEventListener('click', () => {
    const atualIt = ITEMS.find(x => x.key === key);
    if (!atualIt || !atualIt.prog) return;
    const un = atualIt.prog.un || progPadraoUn(atualIt);
    const passo = un === 'h' ? 0.5 : 1;
    const tot = atualIt.prog.total != null ? Number(atualIt.prog.total) : null;
    let novoAtual = (Number(atualIt.prog.atual) || 0) + passo;
    if (tot != null && tot > 0) novoAtual = Math.min(tot, novoAtual);
    edicoes[key] = {...(edicoes[key] || {}), prog: {...atualIt.prog, un, atual: novoAtual}};
    gravarEdicoes();
    recarregarItens();
    render();
    preencherSheet(key);
    const depois = ITEMS.find(x => x.key === key);
    toast(depois && fmtProg(depois) ? `Progresso: ${fmtProg(depois)}` : 'Progresso atualizado.');
  });
  const flipCard = document.getElementById('det-flip');
  const flipFront = flipCard.querySelector('.flip-front');
  const flipHint = flipFront.querySelector('.flip-hint');
  const notasView = document.getElementById('notas-view');
  const ta = document.getElementById('notas-item');
  const btnNotasEdit = flipCard.querySelector('[data-notas-editar]');
  let editandoNotas = false;
  const setModoNotas = (editar, focar = true) => {
    editandoNotas = !!editar;
    if (editandoNotas) {
      notasView.hidden = true;
      ta.hidden = false;
      btnNotasEdit.textContent = '✓';
      btnNotasEdit.title = 'Concluir edição';
      btnNotasEdit.setAttribute('aria-label', 'Concluir edição');
      if (focar) setTimeout(() => ta.focus(), 60);
    } else {
      notasView.innerHTML = renderNotasMD(ta.value);
      ta.hidden = true;
      notasView.hidden = false;
      btnNotasEdit.textContent = '✎';
      btnNotasEdit.title = 'Editar anotações';
      btnNotasEdit.setAttribute('aria-label', 'Editar anotações');
    }
  };
  const atualizarDotNotas = () => {
    if (!flipHint) return;
    const tem = !!ta.value.trim();
    const dot = flipHint.querySelector('.has-notes');
    if (tem && !dot) flipHint.insertAdjacentHTML('afterbegin', '<span class="has-notes"></span>');
    else if (!tem && dot) dot.remove();
  };
  const toggleFlip = (forcar) => {
    const on = typeof forcar === 'boolean' ? forcar : !flipCard.classList.contains('is-flipped');
    flipCard.classList.toggle('is-flipped', on);
    if (on) setModoNotas(!ta.value.trim(), true);
    else {
      salvarNotas();
      ta.blur();
      setModoNotas(false, false);
    }
  };
  let flipStartX = null;
  flipCard.addEventListener('pointerdown', e => {
    if (e.target.closest('textarea, button, a, .flip-view')) { flipStartX = null; return; }
    flipStartX = e.clientX;
  });
  flipCard.addEventListener('pointerup', e => {
    if (flipStartX == null) return;
    const dx = e.clientX - flipStartX;
    flipStartX = null;
    if (Math.abs(dx) >= 40) toggleFlip();
  });
  flipFront.addEventListener('click', () => {
    if (!flipCard.classList.contains('is-flipped')) toggleFlip(true);
  });
  flipCard.querySelector('[data-flip-toggle]').addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    toggleFlip(false);
  });
  btnNotasEdit.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    if (editandoNotas) {
      salvarNotas();
      setModoNotas(false, false);
    } else {
      setModoNotas(true, true);
    }
  });
  notasView.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const sel = window.getSelection && window.getSelection().toString();
    if (sel) return;
    setModoNotas(true, true);
  });
  let tNotas = null;
  const salvarNotas = () => {
    clearTimeout(tNotas);
    edicoes[key] = {...(edicoes[key] || {}), notas: ta.value};
    gravarEdicoes(); recarregarItens();
    atualizarDotNotas();
  };
  ta.addEventListener('input', () => { clearTimeout(tNotas); tNotas = setTimeout(salvarNotas, 600); });
  ta.addEventListener('blur', e => {
    salvarNotas();
    if (e.relatedTarget === btnNotasEdit) return;
    setTimeout(() => {
      if (document.activeElement !== ta && editandoNotas && ta.value.trim()) setModoNotas(false, false);
    }, 100);
  });
  sheet.querySelectorAll('[data-buscar-capa]').forEach(btn => btn.addEventListener('click', () => abrirSeletorCapa(key)));
  sheet.querySelectorAll('[data-buscar-fundo]').forEach(btn => btn.addEventListener('click', () => abrirSeletorFundo(key)));
  sheet.querySelectorAll('[data-ver-conquistas]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirConquistasDlg === 'function') abrirConquistasDlg(btn.dataset.verConquistas); }));
  sheet.querySelectorAll('[data-puxar-conq-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarConquistasParaJogo === 'function') puxarConquistasParaJogo(btn.dataset.puxarConqId, key, btn); }));
  sheet.querySelectorAll('[data-puxar-psn-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarTrofeusPsnJogo === 'function') puxarTrofeusPsnJogo(btn.dataset.puxarPsnId, true); }));
  sheet.querySelectorAll('[data-det-conq-prio]').forEach(btn => btn.addEventListener('click', () => { if (typeof definirPrioridadeConqJogo === 'function') definirPrioridadeConqJogo(key, btn.dataset.detConqPrio); }));
  sheet.querySelectorAll('[data-buscar-conq-jogo]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirAddConqDlg === 'function') abrirAddConqDlg(key); }));
  sheet.querySelectorAll('[data-abrir-rel]').forEach(btn => {
    btn.addEventListener('click', () => {
      const relKey = btn.dataset.abrirRel;
      if (!ITEMS.some(x => x.key === relKey)) return;
      modalKey = relKey;
      preencherSheet(relKey);
    });
  });
}

function abrir(key, origemEl){
  limparGhostModal();
  modalKey = key;
  modalOrigemEl = origemEl || null;
  preencherSheet(key);
  const m = document.getElementById('modal');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sheet = document.getElementById('sheet');
  const flipCard = sheet ? sheet.querySelector('#det-flip') : null;
  m.classList.remove('is-closing', 'morph-open', 'morph-close', 'morph-settled');
  const vaiMorph = !reduced && origemEl && origemEl.isConnected && flipCard && sheet;
  if (vaiMorph) m.classList.add('morph-open');
  if (!m.open) m.showModal();
  if (typeof registrarModalNoHistorico === 'function') registrarModalNoHistorico(m);
  if (sheet) sheet.scrollTop = 0;
  if (vaiMorph) {
    const src = origemEl.getBoundingClientRect();
    const dst = flipCard.getBoundingClientRect();
    if (src.width > 0 && dst.width > 0 && src.bottom > 0 && src.top < window.innerHeight) {
      const clone = origemEl.cloneNode(true);
      clone.querySelectorAll('.cat-pad').forEach(el => el.remove());
      clone.querySelectorAll('img').forEach(img => { img.loading = 'eager'; img.decoding = 'sync'; });
      const ghost = document.createElement('div');
      ghost.className = 'morph-ghost';
      ghost.style.left = dst.left + 'px';
      ghost.style.top = dst.top + 'px';
      ghost.style.width = dst.width + 'px';
      ghost.style.height = dst.height + 'px';
      ghost.appendChild(clone);
      m.appendChild(ghost);
      modalHiddenEl = origemEl;
      origemEl.style.visibility = 'hidden';
      flipCard.style.visibility = 'hidden';
      const dx = (src.left + src.width / 2) - (dst.left + dst.width / 2);
      const dy = (src.top + src.height / 2) - (dst.top + dst.height / 2);
      const sx = src.width / dst.width;
      const sy = src.height / dst.height;
      ghost.style.transformOrigin = 'center center';
      ghost.style.transition = 'none';
      ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      sheet.style.transition = 'none';
      sheet.style.opacity = '0';
      sheet.style.transform = 'scale(.97)';
      void ghost.offsetWidth;
      let finalizado = false;
      const finalizar = () => {
        if (finalizado) return;
        finalizado = true;
        clearTimeout(m._openT);
        ghost.removeEventListener('transitionend', onEnd);
        flipCard.style.visibility = '';
        ghost.remove();
        sheet.style.transition = '';
        sheet.style.opacity = '';
        sheet.style.transform = '';
        m.classList.add('morph-settled');
        m.classList.remove('morph-open');
      };
      const onEnd = e => { if (e.target === ghost && e.propertyName === 'transform') finalizar(); };
      ghost.addEventListener('transitionend', onEnd);
      requestAnimationFrame(() => {
        ghost.style.transition = 'transform 320ms var(--ease-out)';
        ghost.style.transform = 'translate3d(0,0,0) scale(1,1)';
        sheet.style.transition = 'opacity 260ms var(--ease-out) 40ms, transform 300ms var(--ease-out) 20ms';
        sheet.style.opacity = '1';
        sheet.style.transform = 'none';
      });
      m._openT = setTimeout(finalizar, 360);
      return;
    }
    m.classList.remove('morph-open');
  }
}

function keysNavegacaoModal(){
  const cur = modalKey ? ITEMS.find(x => x.key === modalKey) : null;
  if (cur && ehDlc(cur) && cur.base) {
    return dlcsDe(cur.base).map(x => x.key);
  }
  const vis = [...new Set([...document.querySelectorAll('#grid [data-key]')].map(el => el.dataset.key).filter(Boolean))];
  if (vis.length) return vis;
  return lista().map(x => x.key);
}
function navegarModal(dir){
  const m = document.getElementById('modal');
  if (!m || !m.open || m.classList.contains('is-closing')) return false;
  const keys = keysNavegacaoModal();
  const idx = keys.indexOf(modalKey);
  if (keys.length <= 1 || idx < 0) return false;
  const prox = keys[(idx + (dir >= 0 ? 1 : -1) + keys.length) % keys.length];
  if (typeof limparGhostModal === 'function') limparGhostModal();
  m.classList.add('morph-settled');
  const proxBtn = document.querySelector(`#grid [data-key="${CSS.escape(prox)}"]`);
  modalOrigemEl = proxBtn ? (proxBtn.querySelector('.cover') || proxBtn.closest('.card')) : null;
  modalKey = prox;
  preencherSheet(prox);
  const sheet = document.getElementById('sheet');
  if (sheet) sheet.scrollTop = 0;
  return true;
}

let cardPeekTimer = 0, cardPeekStart = null, cardPeekSuppressClick = 0, cardMenuKey = null, cardMenuTipo = null;
function limparCardPeek(exceto){
  document.querySelectorAll('#grid .card.is-peek').forEach(el => {
    if (el !== exceto) el.classList.remove('is-peek');
  });
}
function fecharCardMenu(){
  const m = document.getElementById('cardMenu');
  if (m) m.hidden = true;
  cardMenuKey = null;
  cardMenuTipo = null;
}
function posicionarCardMenu(m, clientX, clientY){
  m.hidden = false;
  const r = m.getBoundingClientRect();
  const x = Math.max(10, Math.min(window.innerWidth - r.width - 10, clientX));
  const y = Math.max(10, Math.min(window.innerHeight - r.height - 10, clientY));
  m.style.left = x + 'px';
  m.style.top = y + 'px';
}
function abrirCardMenu(key, clientX, clientY){
  const i = ITEMS.find(x => x.key === key);
  const m = document.getElementById('cardMenu');
  if (!i || !m) return;
  cardMenuTipo = 'midia';
  cardMenuKey = key;
  const sAtual = atual(i), opts = CATS[i.c]?.opts || [];
  const notas = [1,2,3,4,5,6,7,8,9,10];
  const recTags = tagsRecentesParaMenu();
  const tagsItem = new Set((i.tags || []).map(x => x.toLowerCase()));
  m.innerHTML = `
    <div class="cm-head">
      <b title="${esc(i.t)}">${esc(i.t)}</b>
      <button type="button" class="cm-x" data-cm-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="cm-sec">
      <span class="cm-lbl">Status</span>
      <div class="cm-status-grid">
        ${opts.map(o => `<button type="button" class="cm-st" data-cm-status="${esc(o)}" aria-pressed="${o === sAtual}"><span class="dot-chip" style="--c:${STATUS_COR[o] || '#7b8190'}"></span>${esc(o)}</button>`).join('')}
      </div>
    </div>
    <div class="cm-sec">
      <span class="cm-lbl">Nota</span>
      <div class="cm-notas">
        ${notas.map(n => `<button type="button" class="cm-nota" data-cm-nota="${n}" aria-pressed="${i.n === n}">${n}</button>`).join('')}
        <button type="button" class="cm-nota cm-nota-clr" data-cm-nota="" aria-pressed="${i.n == null}" title="Remover nota" aria-label="Remover nota">✕ Sem nota</button>
      </div>
    </div>
    ${sAtual === 'Na fila' ? `
      <div class="cm-sec">
        <span class="cm-lbl">Prioridade</span>
        <div class="cm-status-grid">
          ${[['alta','Alta'],['media','Média'],['baixa','Baixa']].map(([v, l]) => `<button type="button" class="prio-chip" data-cm-prio="${v}" aria-pressed="${i.prio === v}">${l}</button>`).join('')}
        </div>
      </div>` : ''}
    ${recTags.length ? `
      <div class="cm-sec">
        <span class="cm-lbl">Tags recentes</span>
        <div class="cm-status-grid">
          ${recTags.map(t => {
            const tem = tagsItem.has(t.toLowerCase());
            return `<button type="button" class="cm-st" data-cm-tag="${esc(t)}" aria-pressed="${tem}">${tem ? '✓ ' : ''}#${esc(t)}</button>`;
          }).join('')}
        </div>
      </div>` : ''}
    <button type="button" class="cm-act${sAtual === 'No aguardo' ? ' is-accent' : ''}" data-cm-atualizar-data><span>↻ Atualizar data</span>${i.l ? `<small class="cm-act-sub">${esc(fmtData(i.l))}</small>` : ''}</button>
    <button type="button" class="cm-act" data-cm-colecoes><span>▤ Adicionar a lista…</span></button>
    <div class="cm-foot">
      <button type="button" class="link" data-cm-editar>Editar mídia</button>
      <button type="button" class="link" data-cm-abrir>Detalhes</button>
    </div>`;
  posicionarCardMenu(m, clientX, clientY);
}
function abrirConqCardMenu(appId, clientX, clientY){
  const sid = String(appId);
  const ent = typeof conquistasMapa === 'function' ? conquistasMapa(true)[sid] : null;
  const m = document.getElementById('cardMenu');
  if (!ent || !m) return;
  cardMenuTipo = 'conq';
  cardMenuKey = sid;
  const jogo = jogoPorSteamId(sid);
  const nome = jogo ? jogo.t : (ent.n || `App ${sid}`);
  const pct = ent.tot ? Math.round((ent.done / ent.tot) * 100) : 0;
  const oculto = (conquistasCfg.ocultos || []).includes(sid);
  const temLista = Array.isArray(ent.achs) && ent.achs.length > 0;
  const temBannerManual = Boolean(conquistasCfg.banners && conquistasCfg.banners[sid]);
  const ehPsn = ehJogoPsn(sid);
  const metaTxt = ehPsn ? `${ent.plat || 'PSN'} · ${idPsnLimpo(sid)}` : `AppID ${sid}`;
  m.innerHTML = `
    <div class="cm-head">
      <b title="${esc(nome)}">${esc(nome)}</b>
      <button type="button" class="cm-x" data-cm-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="cm-meta">${esc(metaTxt)} · ${ent.done}/${ent.tot} (${pct}%)</div>
    <div class="cm-list">
      ${(temLista || ehPsn) ? `<button type="button" class="cm-act" data-cm-conq-ver><span>${ehPsn ? (temLista ? 'Ver troféus' : 'Carregar troféus') : 'Ver conquistas'}</span></button>` : ''}
      <button type="button" class="cm-act" data-cm-conq-banner><span>${temBannerManual ? 'Alterar banner manual' : 'Definir link do banner'}</span></button>
      <button type="button" class="cm-act" data-cm-conq-vinc><span>${jogo ? 'Trocar vínculo' : 'Vincular jogo'}</span></button>
      ${jogo ? `<button type="button" class="cm-act" data-cm-conq-abrir="${esc(jogo.key)}"><span>Abrir detalhes</span></button>` : ''}
      ${jogo ? '<button type="button" class="cm-act" data-cm-conq-desvinc><span>Desvincular jogo</span></button>' : ''}
      <button type="button" class="cm-act" data-cm-conq-ocultar><span>${oculto ? 'Restaurar jogo' : 'Ocultar jogo'}</span></button>
      <button type="button" class="cm-act is-danger" data-cm-conq-remover><span>Excluir da lista</span></button>
    </div>`;
  posicionarCardMenu(m, clientX, clientY);
}
document.getElementById('cardMenu')?.addEventListener('click', e => {
  const key = cardMenuKey, tipo = cardMenuTipo;
  if (e.target.closest('[data-cm-fechar]')) { fecharCardMenu(); return; }
  if (!key) return;
  if (tipo === 'conq') {
    if (e.target.closest('[data-cm-conq-ver]')) { fecharCardMenu(); abrirConquistasDlg(key); return; }
    if (e.target.closest('[data-cm-conq-banner]')) { fecharCardMenu(); abrirBannerConqDlg(key); return; }
    if (e.target.closest('[data-cm-conq-vinc]')) { fecharCardMenu(); abrirVincSteamDlg(key); return; }
    const ab = e.target.closest('[data-cm-conq-abrir]');
    if (ab) { fecharCardMenu(); abrir(ab.dataset.cmConqAbrir); return; }
    if (e.target.closest('[data-cm-conq-desvinc]')) {
      fecharCardMenu(); vincularJogoSteam(key, null); feedbackUI('tap'); toast('Vínculo removido.'); return;
    }
    if (e.target.closest('[data-cm-conq-ocultar]')) { fecharCardMenu(); toggleOcultarJogoSteam(key); return; }
    if (e.target.closest('[data-cm-conq-remover]')) { fecharCardMenu(); removerJogoSteam(key); }
    return;
  }
  const stBtn = e.target.closest('[data-cm-status]');
  if (stBtn) {
    const val = stBtn.dataset.cmStatus;
    definirStatus(key, val);
    render();
    fecharCardMenu();
    toast(`Status: ${val}`);
    return;
  }
  const nBtn = e.target.closest('[data-cm-nota]');
  if (nBtn) {
    const raw = nBtn.dataset.cmNota;
    const val = raw === '' ? null : Number(raw);
    edicoes[key] = {...(edicoes[key] || {}), n: val};
    gravarEdicoes(); recarregarItens(); render(); fecharCardMenu();
    feedbackUI(val === 10 ? 'nota10' : 'tap');
    toast(val != null ? `Nota: ${NOTA_TXT(val)}` : 'Nota removida.');
    return;
  }
  if (e.target.closest('[data-cm-atualizar-data]')) {
    fecharCardMenu();
    atualizarDataItem(key);
    return;
  }
  const pBtn = e.target.closest('[data-cm-prio]');
  if (pBtn) {
    const cur = ITEMS.find(x => x.key === key)?.prio || null;
    const val = pBtn.dataset.cmPrio;
    const nova = cur === val ? null : val;
    edicoes[key] = {...(edicoes[key] || {}), prio: nova};
    gravarEdicoes(); recarregarItens(); render(); fecharCardMenu();
    feedbackUI('tap');
    toast(nova ? `Prioridade ${pBtn.textContent.toLowerCase()}.` : 'Prioridade removida.');
    return;
  }
  const tBtn = e.target.closest('[data-cm-tag]');
  if (tBtn) {
    const tag = tBtn.dataset.cmTag;
    const it = ITEMS.find(x => x.key === key);
    if (it && tag) {
      const atualTags = Array.isArray(it.tags) ? [...it.tags] : [];
      const idx = atualTags.findIndex(x => x.toLowerCase() === tag.toLowerCase());
      let adicionou = false;
      if (idx >= 0) {
        atualTags.splice(idx, 1);
      } else {
        atualTags.push(tag);
        registrarTagRecente(tag);
        adicionou = true;
      }
      edicoes[key] = {...(edicoes[key] || {}), tags: atualTags};
      gravarEdicoes(); recarregarItens(); render();
      if (modalKey === key && modalAberto()) preencherSheet(key);
      fecharCardMenu();
      feedbackUI('tap');
      toast(adicionou ? `Tag #${tag} adicionada.` : `Tag #${tag} removida.`);
    }
    return;
  }
  if (e.target.closest('[data-cm-colecoes]')) {
    const k = cardMenuKey;
    fecharCardMenu();
    if (typeof abrirPickerColecoes === 'function' && k) abrirPickerColecoes(k);
    return;
  }
  if (e.target.closest('[data-cm-editar]')) {
    fecharCardMenu();
    abrirForm(key);
    return;
  }
  if (e.target.closest('[data-cm-abrir]')) {
    fecharCardMenu();
    abrir(key);
  }
});
function alvoCardMenu(target){
  if (!target) return null;
  if (!st.sel) {
    const cardEl = target.closest('#grid .card');
    const openEl = cardEl && cardEl.querySelector('[data-key]');
    if (openEl) return {tipo: 'midia', id: openEl.dataset.key};
  }
  const conqEl = target.closest('#grid [data-conq-id]');
  if (conqEl) return {tipo: 'conq', id: conqEl.dataset.conqId};
  return null;
}
function abrirMenuPorAlvo(alvo, clientX, clientY){
  if (!alvo) return;
  if (alvo.tipo === 'midia') abrirCardMenu(alvo.id, clientX, clientY);
  else if (alvo.tipo === 'conq') abrirConqCardMenu(alvo.id, clientX, clientY);
}
const gridEl = document.getElementById('grid');
gridEl.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  const alvo = alvoCardMenu(e.target);
  if (!alvo) return;
  clearTimeout(cardPeekTimer);
  cardPeekStart = {x: e.clientX, y: e.clientY, alvo};
  cardPeekTimer = setTimeout(() => {
    cardPeekTimer = 0;
    const stInfo = cardPeekStart;
    cardPeekStart = null;
    if (!stInfo) return;
    cardPeekSuppressClick = Date.now() + 750;
    if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
    abrirMenuPorAlvo(stInfo.alvo, stInfo.x, stInfo.y);
  }, 420);
});
gridEl.addEventListener('pointermove', e => {
  if (!cardPeekTimer || !cardPeekStart) return;
  if (Math.hypot(e.clientX - cardPeekStart.x, e.clientY - cardPeekStart.y) > 10) {
    clearTimeout(cardPeekTimer); cardPeekTimer = 0; cardPeekStart = null;
  }
});
const cancelarCardPeekTouch = () => { clearTimeout(cardPeekTimer); cardPeekTimer = 0; cardPeekStart = null; };
gridEl.addEventListener('pointerup', cancelarCardPeekTouch);
gridEl.addEventListener('pointercancel', cancelarCardPeekTouch);
gridEl.addEventListener('contextmenu', e => {
  const alvo = alvoCardMenu(e.target);
  if (!alvo) return;
  e.preventDefault();
  abrirMenuPorAlvo(alvo, e.clientX, e.clientY);
});
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#grid .card.is-peek')) limparCardPeek();
  if (cardMenuKey && Date.now() > cardPeekSuppressClick && !e.target.closest('#cardMenu')) fecharCardMenu();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const hm = document.getElementById('det-hero-menu');
    if (hm && !hm.hidden) {
      hm.hidden = true;
      document.querySelector('[data-hero-menu-btn]')?.setAttribute('aria-expanded', 'false');
      e.preventDefault();
      return;
    }
    if (cardMenuKey) fecharCardMenu();
  }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (!modalAberto()) return;
    const m = document.getElementById('modal');
    if (!m || m.classList.contains('is-closing')) return;
    if (m.querySelector('.det-hero.is-repositioning')) return;
    if ([...document.querySelectorAll('dialog[open]')].some(d => d.id !== 'modal')) return;
    const ae = document.activeElement;
    if (ae && ae.closest('input, textarea, select, [contenteditable="true"], .peek-rating')) return;
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (navegarModal(dir)) e.preventDefault();
  }
});
window.addEventListener('scroll', () => { if (cardMenuKey) fecharCardMenu(); }, {passive: true});
window.addEventListener('resize', () => { if (cardMenuKey) fecharCardMenu(); });
gridEl.addEventListener('click', e => {
  const elEmptyNovo = e.target.closest('[data-empty-novo]');
  if (elEmptyNovo) { abrirNovo(); return; }
  const elEmptyTodos = e.target.closest('[data-empty-todos]');
  if (elEmptyTodos) { st.grp = 'todos'; st.tipo = 'todos'; render(); return; }
  const elEmptyLogin = e.target.closest('[data-empty-login]');
  if (elEmptyLogin) {
    if (fbAuth) {
      document.getElementById('fb-entrar')?.click();
    } else {
      const cfgDlg = document.getElementById('config');
      const syncAcc = document.getElementById('fb-status')?.closest('.acc');
      if (syncAcc) {
        syncAcc.classList.add('is-open');
        syncAcc.querySelector('[data-acc-toggle]')?.setAttribute('aria-expanded', 'true');
      }
      if (cfgDlg && !cfgDlg.open) {
        cfgDlg.showModal();
        setTimeout(() => document.getElementById('fb-entrar')?.focus(), 80);
      }
    }
    return;
  }
  if (Date.now() < cardPeekSuppressClick) { e.preventDefault(); e.stopPropagation(); return; }
  limparCardPeek();
  if (st.cat === 'conquistas' && typeof conquistasClique === 'function' && conquistasClique(e)) return;
  if (st.cat === 'concluidas' && conclClique(e)) return;
  const btnNaoDup = e.target.closest('[data-saude-nao-dup]');
  if (btnNaoDup) {
    const keys = (btnNaoDup.dataset.saudeNaoDup || '').split('|').map(x => { try { return decodeURIComponent(x); } catch { return x; } }).filter(Boolean);
    if (typeof marcarNaoDuplicados === 'function' && marcarNaoDuplicados(keys)) {
      feedbackUI('tap');
      atualizarDuplicadosSaudeNoDOM();
      toast('Marcado como mídias diferentes (não são cópias).');
    }
    return;
  }
  const btnDesfDup = e.target.closest('[data-saude-desfazer-dup]');
  if (btnDesfDup) {
    const keys = (btnDesfDup.dataset.saudeDesfazerDup || '').split('|').map(x => { try { return decodeURIComponent(x); } catch { return x; } }).filter(Boolean);
    if (typeof desmarcarNaoDuplicados === 'function' && desmarcarNaoDuplicados(keys)) {
      feedbackUI('tap');
      atualizarDuplicadosSaudeNoDOM();
      toast('Voltou para possíveis duplicados.');
    }
    return;
  }
  if (e.target.closest('[data-saude-atualizar-datas]')) {
    atualizarDatas();
    return;
  }
  if (st.sel) { const o2 = e.target.closest('[data-key]'); if (o2) alternarSel(o2.dataset.key); return; }
  const o = e.target.closest('[data-key]');
  if (o) abrir(o.dataset.key, o.querySelector('.cover') || o.closest('.card'));
});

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
  let ultimoScrollH = 0, elencoAtivo = null, elencoScroll0 = 0;
  const scrollLeftMap = new WeakMap();
  const scrollRecente = () => (Date.now() - ultimoScrollH) < 600;
  const elencoMoveu = () => !!(elencoAtivo && Math.abs(elencoAtivo.scrollLeft - elencoScroll0) > 1);
  sheet.addEventListener('scroll', e => {
    const t = e.target;
    if (!t || t === sheet || t.nodeType !== 1) return;
    const prev = scrollLeftMap.get(t);
    const cur = t.scrollLeft;
    scrollLeftMap.set(t, cur);
    if (t.scrollWidth > t.clientWidth + 1 && (t.classList?.contains('det-elenco') || (prev !== undefined && Math.abs(cur - prev) > 0.5) || cur > 0)) {
      ultimoScrollH = Date.now();
    }
  }, {passive: true, capture: true});
  const resetar = anim => {
    ativo = false; modo = ''; dx = 0; dy = 0; elencoAtivo = null; elencoScroll0 = 0;
    sheet.style.transition = anim ? 'transform 180ms cubic-bezier(.22,1,.36,1), opacity 180ms ease' : '';
    sheet.style.transform = '';
    sheet.style.opacity = '';
    if (anim) setTimeout(() => { if (!ativo) sheet.style.transition = ''; }, 190);
  };
  sheet.addEventListener('touchstart', e => {
    if (!dlg.open || e.touches.length !== 1 || sheet.querySelector('.det-hero.is-repositioning')) { resetar(false); return; }
    if (scrollRecente()) { resetar(false); return; }
    const alvo = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement;
    if (e.composedPath?.().some(n => n?.classList?.contains?.('det-elenco'))) { resetar(false); return; }
    if (alvo?.closest?.('#det-flip, textarea, input, select, button, a, .csel-drop, .peek-rating, .prio-chips, .det-elenco, .det-hero-menu, .capa-picker')) {
      resetar(false); return;
    }
    if (alvo?.closest?.('.det-extra-sec')?.querySelector?.('.det-elenco')) {
      resetar(false); return;
    }
    const y0 = e.touches[0].clientY;
    for (const sc of sheet.querySelectorAll('.det-elenco')) {
      const r = sc.getBoundingClientRect();
      if (r.height > 0 && y0 >= r.top - 36 && y0 <= r.bottom + 28) {
        resetar(false); return;
      }
    }
    for (let n = alvo; n && n !== sheet; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 1) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === 'auto' || ox === 'scroll') { resetar(false); return; }
      }
    }
    elencoAtivo = sheet.querySelector('.det-elenco');
    elencoScroll0 = elencoAtivo ? elencoAtivo.scrollLeft : 0;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    dx = 0; dy = 0; modo = ''; ativo = true;
    sheet.style.transition = 'none';
  }, {passive: true});
  sheet.addEventListener('touchmove', e => {
    if (!ativo || e.touches.length !== 1) return;
    if (scrollRecente() || elencoMoveu()) { resetar(false); return; }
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
      if (scrollRecente() || elencoMoveu()) {
        resetar(true);
        return;
      }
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

