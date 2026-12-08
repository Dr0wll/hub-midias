/* ---------- coleções ---------- */
const GRUPOS_COL = [['jogo','Jogos'],['audiovisual','Audiovisual'],['livro','Leitura'],['mista','Mistas']];
const GRUPOS_COL_COR = {jogo:'var(--jogo)', audiovisual:'var(--av)', livro:'var(--livro)', mista:'var(--col)'};
const PRIO_COL_OPTS = [['alta','Alta'],['media','Média'],['baixa','Baixa']];
const PRIO_COL_LBL = {alta:'Alta', media:'Média', baixa:'Baixa'};
const PRIO_COL_ORD = {alta:1, media:2, baixa:3};
function grupoColDe(c){
  if (c && ['jogo','audiovisual','livro','mista'].includes(c.grupo)) return c.grupo;
  const itens = (c && Array.isArray(c.itens)) ? c.itens.map(k => ITEMS.find(i => i.key === k)).filter(Boolean) : [];
  const cats = [...new Set(itens.map(i => i.c).filter(k => k === 'jogo' || k === 'audiovisual' || k === 'livro'))];
  if (cats.length === 1) return cats[0];
  if (cats.length > 1) return 'mista';
  return 'jogo';
}
let colUI = {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaGrupo: 'todos', listaQ: '', listaOrd: 'manual', listaDir: 'asc', listaReordenar: false, retraidos: []};
let colEditando = null, colItensAtual = null;
function statsColecao(c){
  const itens = c.itens.map(k => ITEMS.find(i => i.key === k)).filter(Boolean);
  const total = itens.length;
  const concl = itens.filter(i => grupo(i) === 'concluido').length;
  const pct = total ? Math.round(concl / total * 100) : 0;
  const notas = itens.map(i => i.n).filter(n => n != null);
  const mediaNum = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length) : null;
  const media = mediaNum != null ? mediaNum.toFixed(1).replace('.', ',') : '';
  const capasCol = itens.map(capaDe).filter(Boolean).slice(0, 4);
  return {itens, total, concl, pct, mediaNum, media, capas: capasCol};
}
function mosaicColecaoHTML(c, s){
  if (c.imagem) return `<span class="col-mosaic col-m1"><img src="${esc(c.imagem)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;
  if (s.capas.length) return `<span class="col-mosaic col-m${s.capas.length}">${s.capas.map(u => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`).join('')}</span>`;
  return `<span class="col-mosaic col-empty">${esc(c.icone || c.nome.charAt(0).toUpperCase())}</span>`;
}
function bannerColecaoHTML(c, s){
  const capasBanner = c.imagem ? [c.imagem] : s.capas;
  const bg = capasBanner.length ? `<img class="col-banner-bg" src="${esc(capasBanner[0])}" alt="" aria-hidden="true" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  const strip = capasBanner.length
    ? `<div class="col-banner-strip col-s${capasBanner.length}">${capasBanner.map(u => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`).join('')}</div>`
    : `<div class="col-banner-empty">${esc(c.icone || c.nome.charAt(0).toUpperCase())}</div>`;
  const chkSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  const concluida = s.total > 0 && s.pct === 100;
  const prioLbl = c && PRIO_COL_LBL[c.prio] ? PRIO_COL_LBL[c.prio] : '';
  const badges = (prioLbl || s.media || concluida)
    ? `<span class="col-banner-badges">${prioLbl ? `<span class="col-chip col-chip-prio prio-${esc(c.prio)}" title="Prioridade ${esc(prioLbl)}">${esc(prioLbl)}</span>` : ''}${s.media ? `<span class="col-chip"><span class="est">★</span>${esc(s.media)}</span>` : ''}${concluida ? `<span class="col-chip col-chip-ok" aria-label="Concluída" title="100% concluída">${chkSvg}</span>` : ''}</span>`
    : '';
  return `<div class="col-banner">${bg}${strip}<span class="col-chip col-chip-cnt">${s.total} ${s.total === 1 ? 'item' : 'itens'}</span>${badges}</div>`;
}
function renderControlesColecoes(){
  document.querySelectorAll('[data-cat]').forEach(b => {
    const k = b.dataset.cat;
    b.setAttribute('aria-pressed', String(k === st.cat));
    const cnt = (k === 'saude' || k === 'colecoes' || k === 'concluidas') ? '' : ITEMS.filter(i => i.c === k).length;
    b.querySelector('.n').textContent = cnt;
    const nh = b.querySelector('.n-h');
    if (nh) nh.textContent = cnt;
  });
  const grpSel = document.getElementById('colGrupoSel');
  if (grpSel) {
    const temMista = colecoes.some(c => grupoColDe(c) === 'mista') || colUI.listaGrupo === 'mista';
    const grpsMenu = GRUPOS_COL.filter(([k]) => k !== 'mista' || temMista);
    const opts = [['todos', 'Todos', null, colecoes.length], ...grpsMenu.map(([k, l]) => [k, l, GRUPOS_COL_COR[k], colecoes.filter(c => grupoColDe(c) === k).length])];
    if (colUI.listaGrupo !== 'todos' && !GRUPOS_COL.some(([k]) => k === colUI.listaGrupo)) colUI.listaGrupo = 'todos';
    grpSel.innerHTML = opts.map(([k, l, cor, n]) =>
      `<option value="${esc(k)}" data-cnt="${n}"${cor ? ` data-cor="${esc(cor)}"` : ''}${k === colUI.listaGrupo ? ' selected' : ''}>${esc(l)}</option>`
    ).join('');
    grpSel.value = colUI.listaGrupo;
    sincronizarSelect(grpSel);
  }
  const busca = document.getElementById('colListaBusca');
  if (busca && busca.value !== colUI.listaQ) busca.value = colUI.listaQ;
  const ordSel = document.getElementById('colListaOrd');
  if (ordSel) {
    ordSel.value = colUI.listaOrd;
    sincronizarSelect(ordSel);
  }
  const dirBtn = document.getElementById('colListaDir');
  if (dirBtn) {
    dirBtn.textContent = colUI.listaDir === 'asc' ? '↑ Crescente' : '↓ Decrescente';
    dirBtn.disabled = colUI.listaOrd === 'manual';
  }
  const limparBtn = document.getElementById('colListaLimpar');
  if (limparBtn) {
    limparBtn.disabled = !(colUI.listaGrupo !== 'todos' || colUI.listaQ || colUI.listaOrd !== 'manual' || colUI.listaDir !== 'asc');
  }
  const reordBtn = document.getElementById('colListaReordBtn');
  if (reordBtn) {
    reordBtn.textContent = colUI.listaReordenar ? 'Concluir ordem' : 'Reordenar';
    reordBtn.setAttribute('aria-pressed', String(colUI.listaReordenar));
    reordBtn.disabled = colecoes.length < 2;
  }
  requestAnimationFrame(atualizarIndicadores);
}
function renderColecoesLista(){
  const body = document.getElementById('colListaBody');
  const cont = document.getElementById('count');
  if (!body) return;
  const q = colUI.listaQ.trim();
  const dir = colUI.listaDir === 'desc' ? -1 : 1;
  const gruposBase = GRUPOS_COL.filter(([k]) => colUI.listaGrupo === 'todos' || colUI.listaGrupo === k);
  let visiveis = 0, algumaAberta = false;
  const blocos = [];
  for (const [k, nome] of gruposBase) {
    let entries = colecoes.filter(c => grupoColDe(c) === k).map(c => ({c, s: statsColecao(c)}));
    if (q) entries = entries.filter(({c, s}) => casaTexto(c.nome, q) || (c.desc && casaTexto(c.desc, q)) || s.itens.some(i => casaTexto(i.t, q)));
    visiveis += entries.length;
    if (!entries.length && (q || colUI.listaGrupo === 'todos')) continue;
    if (colUI.listaOrd === 'prioridade') {
      entries.sort((a, b) => {
        const pa = PRIO_COL_ORD[a.c.prio] || null;
        const pb = PRIO_COL_ORD[b.c.prio] || null;
        if (pa == null && pb == null) return cmpOrd(a.c.nome, b.c.nome);
        if (pa == null) return 1;
        if (pb == null) return -1;
        return dir * (pa - pb) || cmpOrd(a.c.nome, b.c.nome);
      });
    } else if (colUI.listaOrd === 'nome') {
      entries.sort((a, b) => dir * cmpOrd(a.c.nome, b.c.nome));
    } else if (colUI.listaOrd === 'nota') {
      entries.sort((a, b) => {
        if (a.s.mediaNum == null && b.s.mediaNum == null) return cmpOrd(a.c.nome, b.c.nome);
        if (a.s.mediaNum == null) return 1;
        if (b.s.mediaNum == null) return -1;
        return dir * (a.s.mediaNum - b.s.mediaNum) || cmpOrd(a.c.nome, b.c.nome);
      });
    } else if (colUI.listaOrd === 'progresso') {
      entries.sort((a, b) => dir * (a.s.pct - b.s.pct) || dir * (a.s.concl - b.s.concl) || cmpOrd(a.c.nome, b.c.nome));
    } else if (colUI.listaOrd === 'quantidade') {
      entries.sort((a, b) => dir * (a.s.total - b.s.total) || cmpOrd(a.c.nome, b.c.nome));
    }
    const aberta = !!q || !(colUI.retraidos || []).includes(k);
    if (aberta) algumaAberta = true;
    blocos.push(`<section class="acc col-acc${aberta ? ' is-open' : ''}" data-col-acc="${esc(k)}">
      <button class="acc-head" type="button" data-acc-toggle aria-expanded="${aberta}">
        <span class="acc-title">${esc(nome)} <span class="acc-count">${entries.length}</span></span>
        <svg class="acc-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="acc-panel"><div class="acc-inner"><div class="acc-body">
        <div class="col-lista">${entries.map(({c, s}) => {
          const concluida = s.total > 0 && s.pct === 100;
          const grpAccent = GRUPOS_COL_COR[k] || 'var(--col)';
          return `<button type="button" class="col-card${concluida ? ' is-done' : ''}" data-col="${esc(c.id)}" style="--col-accent:${grpAccent}">${bannerColecaoHTML(c, s)}<span class="col-body"><b class="col-name">${c.icone ? `<span aria-hidden="true">${esc(c.icone)}</span> ` : ''}${esc(c.nome)}</b><span class="col-row"><small>${s.total ? `${s.concl}/${s.total} concl.` : 'Vazia'}</small><span class="col-pct">${s.total ? `${s.pct}%` : '—'}</span></span><span class="col-prog"><span style="width:${s.pct}%"></span></span></span></button>`;
        }).join('') || '<p class="saude-vazio">Nenhuma coleção aqui ainda.</p>'}</div>
      </div></div></div>
    </section>`);
  }
  if (cont) {
    const base = `${colecoes.length} ${colecoes.length === 1 ? 'coleção' : 'coleções'}`;
    const grpNome = colUI.listaGrupo !== 'todos' ? (GRUPOS_COL.find(x => x[0] === colUI.listaGrupo)?.[1] || '') : '';
    cont.textContent = (q || colUI.listaGrupo !== 'todos')
      ? `${visiveis} de ${base}${grpNome ? ' em ' + grpNome : ''}`
      : base;
  }
  const barraAcc = (!q && blocos.length) ? `<div class="col-acc-bar"><button type="button" class="link" data-col-toggle-all>${algumaAberta ? 'Recolher tudo' : 'Expandir tudo'}</button></div>` : '';
  body.innerHTML = blocos.length
    ? barraAcc + blocos.join('')
    : `<p class="saude-vazio">Nenhuma coleção encontrada${q ? ` para “${esc(q)}”` : ''}.</p>`;
}
function iniciarOrdemListaColecoes(root){
  if (!root) return;
  const ols = [...root.querySelectorAll('ol[data-col-ord-grupo]')];
  if (!ols.length) return;
  const salvarOrdemGlobal = () => {
    const porId = new Map(colecoes.map(c => [c.id, c]));
    const vistasIds = new Set();
    const novas = [];
    for (const ol of ols) {
      for (const li of ol.querySelectorAll('li.fonte')) {
        const col = porId.get(li.dataset.colId);
        if (col) { novas.push(col); vistasIds.add(col.id); }
      }
    }
    for (const c of colecoes) if (!vistasIds.has(c.id)) novas.push(c);
    colecoes = novas;
    colUI.listaOrd = 'manual';
    colUI.listaDir = 'asc';
    gravarJSON(COLECOES_KEY, colecoes);
    salvarVista();
  };
  for (const ol of ols) {
    let arrastando = null;
    ol.addEventListener('pointerdown', e => {
      const g = e.target.closest('.grip'); if (!g) return;
      e.preventDefault();
      arrastando = g.closest('li');
      arrastando.classList.add('drag');
      try { g.setPointerCapture(e.pointerId); } catch(err){}
    });
    ol.addEventListener('pointermove', e => {
      if (!arrastando) return;
      const outros = [...ol.querySelectorAll('li.fonte')].filter(li => li !== arrastando);
      const antes = outros.find(li => { const r = li.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      const mudou = antes ? (antes !== arrastando.nextElementSibling) : (arrastando !== ol.lastElementChild);
      if (!mudou) return;
      animarFlipFontes(ol, () => {
        if (antes) ol.insertBefore(arrastando, antes); else ol.appendChild(arrastando);
      }, arrastando);
    });
    const fimArrasto = () => {
      if (!arrastando) return;
      arrastando.classList.remove('drag'); arrastando = null;
      salvarOrdemGlobal();
    };
    ol.addEventListener('pointerup', fimArrasto);
    ol.addEventListener('pointercancel', fimArrasto);
    ol.addEventListener('click', e => {
      const b = e.target.closest('[data-up],[data-down]'); if (!b) return;
      const li = b.closest('li');
      if (b.hasAttribute('data-up')) {
        const p = li.previousElementSibling;
        if (p) animarFlipFontes(ol, () => ol.insertBefore(li, p));
      } else {
        const n = li.nextElementSibling;
        if (n) animarFlipFontes(ol, () => ol.insertBefore(n, li));
      }
      salvarOrdemGlobal();
    });
  }
}
function renderColecoes(){
  const el = document.getElementById('grid');
  document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === 'colecoes')));
  requestAnimationFrame(atualizarIndicadores);
  const aberta = colecoes.find(c => c.id === colUI.aberta);
  if (aberta) return renderColecaoAberta(aberta);
  const gruposVisiveis = GRUPOS_COL.filter(([k]) => colUI.listaGrupo === 'todos' || colUI.listaGrupo === k);
  if (colUI.listaReordenar) {
    const listas = gruposVisiveis.map(([k, nome]) => {
      const lista = colecoes.filter(c => grupoColDe(c) === k);
      if (!lista.length) return '';
      return `<section class="col-grupo">
        <h2 class="saude-titulo">${nome} <span>${lista.length}</span></h2>
        <ol class="fontes col-ord-lista" data-col-ord-grupo="${esc(k)}">${lista.map(c => {
          const s = statsColecao(c);
          const sub = `${s.concl}/${s.total} concl.${s.media ? ' · ★ ' + s.media : ''}`;
          return `<li class="fonte" data-col-id="${esc(c.id)}">
            <button class="grip" type="button" aria-label="Arrastar ${esc(c.nome)}" title="Arrastar">⋮⋮</button>
            ${mosaicColecaoHTML(c, s).replace('col-mosaic ', 'col-mosaic col-ord-mosaic ')}
            <span class="col-ord-info"><b>${esc(c.nome)}</b><small>${esc(sub)}</small></span>
            <span class="setas">
              <button type="button" class="pill" data-up aria-label="Subir">▲</button>
              <button type="button" class="pill" data-down aria-label="Descer">▼</button>
            </span>
          </li>`;
        }).join('')}</ol>
      </section>`;
    }).join('');
    document.getElementById('count').textContent = 'Arraste ou use as setas para definir a ordem manual das coleções';
    el.innerHTML = `<div class="colecoes">${listas || '<p class="saude-vazio">Nenhuma coleção para reordenar.</p>'}</div>`;
    iniciarOrdemListaColecoes(el);
    return;
  }
  el.innerHTML = '<div class="colecoes" id="colListaBody"></div>';
  renderColecoesLista();
}
function renderColBody(c){
  const body = document.getElementById('colBody');
  if (!body) return;
  const itens = c.itens.map(k => ITEMS.find(i => i.key === k)).filter(Boolean);
  let L = itens.filter(i => {
    const g = grupo(i);
    if (colUI.filtro === 'faltam') return g === 'fila' || g === 'aguardo' || g === 'pausado';
    if (colUI.filtro === 'andamento') return g === 'andamento';
    if (colUI.filtro === 'concluido') return g === 'concluido';
    return true;
  });
  const q = colUI.q.trim();
  if (q) {
    L = q.startsWith('#')
      ? L.filter(i => (i.tags || []).some(t => casaTexto(t, q.slice(1))))
      : L.filter(i => casaTexto(i.t, q));
  }
  if (colUI.ord === 'nota') {
    L = [...L].sort((a, b) => (b.n ?? -1) - (a.n ?? -1) || cmpOrd(tituloOrd(a), tituloOrd(b)));
  } else if (colUI.ord === 'lancamento') {
    const faixa = i => ehEa(i) ? 1 : (i.l ? 0 : 2);
    L = [...L].sort((a, b) => (faixa(a) - faixa(b)) || String(b.l || '').localeCompare(String(a.l || '')) || cmpOrd(tituloOrd(a), tituloOrd(b)));
  } else if (colUI.ord === 'titulo') {
    L = [...L].sort((a, b) => cmpOrd(tituloOrd(a), tituloOrd(b)));
  }
  body.innerHTML = L.length
    ? `<div class="grid">${L.map(card).join('')}</div>`
    : '<p class="saude-vazio">Nenhuma mídia corresponde a esse filtro.</p>';
}
function iniciarOrdemColecao(ol, c){
  if (!ol) return;
  let arrastando = null;
  const salvarOrdem = () => {
    c.itens = [...ol.querySelectorAll('li.fonte')].map(li => li.dataset.key);
    gravarJSON(COLECOES_KEY, colecoes);
  };
  ol.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g) return;
    e.preventDefault();
    arrastando = g.closest('li');
    arrastando.classList.add('drag');
    try { g.setPointerCapture(e.pointerId); } catch(err){}
  });
  ol.addEventListener('pointermove', e => {
    if (!arrastando) return;
    const outros = [...ol.querySelectorAll('li.fonte')].filter(li => li !== arrastando);
    const antes = outros.find(li => { const r = li.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    const mudou = antes ? (antes !== arrastando.nextElementSibling) : (arrastando !== ol.lastElementChild);
    if (!mudou) return;
    animarFlipFontes(ol, () => {
      if (antes) ol.insertBefore(arrastando, antes); else ol.appendChild(arrastando);
    }, arrastando);
  });
  const fimArrasto = () => {
    if (!arrastando) return;
    arrastando.classList.remove('drag'); arrastando = null;
    salvarOrdem();
  };
  ol.addEventListener('pointerup', fimArrasto);
  ol.addEventListener('pointercancel', fimArrasto);
  ol.addEventListener('click', e => {
    const rm = e.target.closest('[data-col-rem-item]');
    if (rm) {
      const li = rm.closest('li');
      c.itens = c.itens.filter(k => k !== li.dataset.key);
      gravarJSON(COLECOES_KEY, colecoes);
      renderColecaoAberta(c);
      return;
    }
    const b = e.target.closest('[data-up],[data-down]'); if (!b) return;
    const li = b.closest('li');
    if (b.hasAttribute('data-up')) {
      const p = li.previousElementSibling;
      if (p) animarFlipFontes(ol, () => ol.insertBefore(li, p));
    } else {
      const n = li.nextElementSibling;
      if (n) animarFlipFontes(ol, () => ol.insertBefore(n, li));
    }
    salvarOrdem();
  });
}
function renderColecaoAberta(c){
  const s = statsColecao(c);
  const fOpts = [['todas','Todas'],['faltam','Faltam'],['andamento','Em andamento'],['concluido','Concluídas']];
  const oOpts = [['manual','Ordem manual'],['titulo','Título'],['nota','Maior nota'],['lancamento','Lançamento']];
  document.getElementById('grid').innerHTML = `<div class="colecoes">
    <div class="col-topo">
      <button class="btn" type="button" data-col-voltar>← Coleções</button>
      <div class="col-acoes">
        <button class="btn" type="button" data-col-lote>+ Adicionar vários</button>
        <button class="btn" type="button" data-col-editar>Gerenciar mídias</button>
        <button class="btn" type="button" data-col-reordenar aria-pressed="${String(colUI.reordenar)}">${colUI.reordenar ? 'Concluir ordem' : 'Reordenar'}</button>
        <button class="link" type="button" data-col-renomear>Editar</button>
        <button class="link" type="button" data-col-excluir>Excluir</button>
      </div>
    </div>
    <div class="col-stats glass">
      <div class="col-stat-pills">
        <span class="col-stat-pill"><b>${s.total}</b> ${s.total === 1 ? 'mídia' : 'mídias'}</span>
        <span class="col-stat-pill"><span class="dot-chip" style="--c:#3fd46a"></span><b>${s.concl}</b> concluída${s.concl === 1 ? '' : 's'} · ${s.pct}%</span>
        ${s.media ? `<span class="col-stat-pill">★ <b>${esc(s.media)}</b> média</span>` : ''}
        <div class="col-prio-inline" role="group" aria-label="Prioridade da coleção">
          <span class="col-prio-inline-lbl">Prioridade</span>
          ${PRIO_COL_OPTS.map(([v, l]) => `<button type="button" class="prio-chip" data-prio="${v}" data-col-set-prio="${v}" aria-pressed="${String(c.prio === v)}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="col-prog"><span style="width:${s.pct}%"></span></div>
      ${c.desc && c.desc.trim() ? `<p class="col-desc">${esc(c.desc.trim())}</p>` : ''}
    </div>
    ${colUI.reordenar ? `
      <p class="hint" style="margin:0">Arraste pelo ⋮⋮ ou use as setas para definir a ordem da coleção.</p>
      <ol id="colOrdLista" class="fontes col-ord-lista">${s.itens.map(i => {
        const u = capaDe(i);
        return `<li class="fonte" data-key="${esc(i.key)}">
          <button class="grip" type="button" aria-label="Arrastar ${esc(i.t)}" title="Arrastar">⋮⋮</button>
          ${u ? `<img class="col-ord-thumb" src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '<span class="col-ord-thumb"></span>'}
          <span class="col-ord-info"><b>${esc(i.t)}</b><small>${esc(tipoOf(i))} · ${esc(atual(i))}</small></span>
          <span class="setas">
            <button type="button" class="pill" data-up aria-label="Subir">▲</button>
            <button type="button" class="pill" data-down aria-label="Descer">▼</button>
            <button type="button" class="pill" data-col-rem-item aria-label="Remover da coleção" title="Remover">✕</button>
          </span>
        </li>`;
      }).join('') || '<p class="saude-vazio">Esta coleção está vazia.</p>'}</ol>
    ` : `
      <div class="col-filtros">
        <div class="col-fpills" role="group" aria-label="Filtrar status na coleção">${fOpts.map(([k, l]) =>
          `<button type="button" class="col-fpill" data-col-filtro="${k}" aria-pressed="${String(colUI.filtro === k)}">${l}</button>`
        ).join('')}</div>
        <select id="colOrd" class="field" aria-label="Ordenar coleção">${oOpts.map(([k, l]) =>
          `<option value="${k}"${colUI.ord === k ? ' selected' : ''}>${l}</option>`
        ).join('')}</select>
        <input id="colFiltroBusca" class="field col-busca" type="search" placeholder="Filtrar nesta coleção…" value="${esc(colUI.q)}" autocomplete="off">
      </div>
      <div id="colBody"></div>
    `}
  </div>`;
  if (colUI.reordenar) {
    iniciarOrdemColecao(document.getElementById('colOrdLista'), c);
  } else {
    renderColBody(c);
    melhorarSelects(document.getElementById('grid'));
  }
}
function colecoesClique(e){
  const t = e.target;
  if (t.closest('[data-col-nova]')) { abrirColDlg(null); return true; }
  if (t.closest('[data-col-voltar]')) { Object.assign(colUI, {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false}); render(); return true; }
  if (t.closest('[data-col-lote]')) { if (typeof abrirFormLote === 'function') abrirFormLote(colUI.aberta); return true; }
  if (t.closest('[data-col-editar]')) { abrirColItensDlg(colUI.aberta); return true; }
  if (t.closest('[data-col-reordenar]')) { colUI.reordenar = !colUI.reordenar; render(); return true; }
  const pBtn = t.closest('[data-col-set-prio]');
  if (pBtn) {
    const c = colecoes.find(x => x.id === colUI.aberta);
    if (c) {
      const val = pBtn.dataset.colSetPrio;
      if (c.prio === val) delete c.prio; else c.prio = val;
      gravarJSON(COLECOES_KEY, colecoes);
      renderColecaoAberta(c);
      feedbackUI('tap');
      toast(c.prio ? `Prioridade ${PRIO_COL_LBL[c.prio].toLowerCase()}.` : 'Prioridade removida.');
    }
    return true;
  }
  const fp = t.closest('[data-col-filtro]');
  if (fp) {
    colUI.filtro = fp.dataset.colFiltro;
    salvarVista();
    document.querySelectorAll('[data-col-filtro]').forEach(b => b.setAttribute('aria-pressed', String(b === fp)));
    const c = colecoes.find(x => x.id === colUI.aberta);
    if (c) renderColBody(c);
    return true;
  }
  if (t.closest('[data-col-renomear]')) { abrirColDlg(colUI.aberta); return true; }
  if (t.closest('[data-col-excluir]')) {
    const c = colecoes.find(x => x.id === colUI.aberta);
    if (c && confirm(`Excluir a coleção “${c.nome}”? As mídias continuam no catálogo.`)) {
      colecoes = colecoes.filter(x => x.id !== c.id);
      gravarJSON(COLECOES_KEY, colecoes);
      Object.assign(colUI, {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false});
      render(); toast('Coleção excluída.');
    }
    return true;
  }
  const togAll = t.closest('[data-col-toggle-all]');
  if (togAll) {
    const accs = [...document.querySelectorAll('#colListaBody .col-acc')];
    const abrirTudo = !accs.some(a => a.classList.contains('is-open'));
    accs.forEach(a => {
      a.classList.toggle('is-open', abrirTudo);
      const b = a.querySelector('[data-acc-toggle]');
      if (b) b.setAttribute('aria-expanded', String(abrirTudo));
    });
    colUI.retraidos = abrirTudo ? [] : accs.map(a => a.dataset.colAcc).filter(Boolean);
    togAll.textContent = abrirTudo ? 'Recolher tudo' : 'Expandir tudo';
    salvarVista();
    return true;
  }
  const cc = t.closest('[data-col]');
  if (cc) { Object.assign(colUI, {aberta: cc.dataset.col, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false}); render(); return true; }
  return false;
}
function abrirColDlg(id){
  colEditando = id;
  const c = id ? colecoes.find(x => x.id === id) : null;
  document.getElementById('col-titulo-dlg').textContent = c ? 'Editar coleção' : 'Nova coleção';
  document.getElementById('col-nome').value = c ? c.nome : '';
  document.getElementById('col-grupo').value = (c && ['jogo','audiovisual','livro','mista'].includes(c.grupo)) ? c.grupo : '';
  sincronizarSelect(document.getElementById('col-grupo'));
  const prioAtual = (c && PRIO_COL_LBL[c.prio]) ? c.prio : '';
  document.querySelectorAll('#col-prio-chips [data-prio]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.prio === prioAtual)));
  document.getElementById('col-icone').value = c ? (c.icone || '') : '';
  document.getElementById('col-imagem').value = c ? (c.imagem || '') : '';
  const descEl = document.getElementById('col-desc');
  if (descEl) descEl.value = c ? (c.desc || '') : '';
  document.getElementById('col-erro').textContent = '';
  document.getElementById('colDlg').showModal();
}
function renderColItens(){
  const q = document.getElementById('colBusca').value.trim();
  const c = colecoes.find(x => x.id === colItensAtual);
  if (!c) return;
  const titEl = document.getElementById('col-itens-titulo');
  if (titEl) titEl.textContent = `Mídias da coleção (${c.itens.length})`;
  const no = new Set(c.itens);
  const itens = ITEMS.filter(i => !q || (q.startsWith('#')
    ? (i.tags || []).some(t => casaTexto(t, q.slice(1)))
    : casaTexto(i.t, q))).slice(0, 120);
  const listaEl = document.getElementById('colLista');
  const scrollTop = listaEl.scrollTop;
  const chkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  listaEl.innerHTML = itens.length
    ? itens.map(i => {
        const em = no.has(i.key);
        return `<button type="button" class="${em ? 'is-on' : ''}" aria-pressed="${em ? 'true' : 'false'}" data-col-item="${esc(i.key)}"><span class="col-pick-main"><span class="col-pick-chk" aria-hidden="true">${em ? chkSvg : ''}</span><span class="col-pick-tit">${esc(i.t)}</span></span><span class="col-pick-meta">${em ? '<span class="col-pick-tag">Na coleção</span>' : ''}<small>${esc(CATS[i.c].label)}</small></span></button>`;
      }).join('')
    : '<p class="hint">Nenhuma mídia encontrada.</p>';
  listaEl.scrollTop = scrollTop;
}
function abrirColItensDlg(id){
  colItensAtual = id;
  document.getElementById('colBusca').value = '';
  renderColItens();
  document.getElementById('colItensDlg').showModal();
}
let midiaColKey = null, colMidiaPendente = null;
function atualizarBotaoColsModal(key){
  const btn = document.querySelector('#modal [data-gerenciar-cols]');
  if (!btn || modalKey !== key) return;
  const n = (colecoes || []).filter(col => Array.isArray(col.itens) && col.itens.includes(key)).length;
  btn.textContent = n ? `Coleções (${n})` : 'Coleções';
}
function renderMidiaCol(){
  const i = ITEMS.find(x => x.key === midiaColKey);
  const subEl = document.getElementById('midia-col-sub');
  if (subEl) subEl.textContent = i ? i.t : '';
  const buscaWrap = document.getElementById('midiaColBuscaWrap');
  if (buscaWrap) buscaWrap.hidden = (colecoes || []).length <= 5;
  const q = (document.getElementById('midiaColBusca')?.value || '').trim();
  const grupoPeso = g => (i && g === i.c) ? 0 : (g === 'mista' ? 1 : 2);
  const lista = [...(colecoes || [])]
    .filter(c => !q || casaTexto(c.nome, q))
    .sort((a, b) => grupoPeso(grupoColDe(a)) - grupoPeso(grupoColDe(b)));
  const listaEl = document.getElementById('midiaColLista');
  const scrollTop = listaEl.scrollTop;
  const chkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  if (!colecoes || !colecoes.length) {
    listaEl.innerHTML = '<p class="hint">Você ainda não criou nenhuma coleção. Use “+ Nova coleção” abaixo.</p>';
  } else if (!lista.length) {
    listaEl.innerHTML = '<p class="hint">Nenhuma coleção encontrada.</p>';
  } else {
    listaEl.innerHTML = lista.map(c => {
      const em = Array.isArray(c.itens) && c.itens.includes(midiaColKey);
      const ic = c.icone ? `<span aria-hidden="true">${esc(c.icone)}</span> ` : '';
      const qtd = Array.isArray(c.itens) ? c.itens.length : 0;
      return `<button type="button" class="${em ? 'is-on' : ''}" aria-pressed="${em ? 'true' : 'false'}" data-midia-col="${esc(c.id)}"><span class="col-pick-main"><span class="col-pick-chk" aria-hidden="true">${em ? chkSvg : ''}</span><span class="col-pick-tit">${ic}${esc(c.nome)}</span></span><span class="col-pick-meta">${em ? '<span class="col-pick-tag">Na coleção</span>' : ''}<small>${qtd}</small></span></button>`;
    }).join('');
  }
  listaEl.scrollTop = scrollTop;
}
function abrirMidiaColDlg(key){
  if (!ITEMS.some(x => x.key === key)) return;
  midiaColKey = key;
  const busca = document.getElementById('midiaColBusca');
  if (busca) busca.value = '';
  renderMidiaCol();
  document.getElementById('midiaColDlg').showModal();
}
function iniciarColecoes(){
  const dlg = document.getElementById('colDlg');
  dlg.querySelector('[data-fechar-col]').addEventListener('click', () => fecharDialogo(dlg));
  dlg.addEventListener('close', () => { colMidiaPendente = null; });
  document.getElementById('col-prio-chips')?.addEventListener('click', e => {
    const b = e.target.closest('[data-prio]'); if (!b) return;
    const on = b.getAttribute('aria-pressed') === 'true';
    document.querySelectorAll('#col-prio-chips [data-prio]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    if (!on) b.setAttribute('aria-pressed', 'true');
  });
  document.getElementById('col-salvar').addEventListener('click', () => {
    const nome = document.getElementById('col-nome').value.trim();
    const grpVal = document.getElementById('col-grupo').value;
    const grupoCol = ['jogo','audiovisual','livro','mista'].includes(grpVal) ? grpVal : '';
    const prioVal = dlg.querySelector('#col-prio-chips [aria-pressed="true"]')?.dataset.prio || '';
    const icone = document.getElementById('col-icone').value.trim().slice(0, 4);
    const imagem = document.getElementById('col-imagem').value.trim();
    const desc = (document.getElementById('col-desc')?.value || '').trim().slice(0, 280);
    if (imagem && !/^https?:\/\//i.test(imagem)) return document.getElementById('col-erro').textContent = 'O link precisa começar com https://';
    if (!nome) return document.getElementById('col-erro').textContent = 'Informe um nome.';
    let adicionouMidia = false;
    if (colEditando) {
      const c = colecoes.find(x => x.id === colEditando);
      if (c) { c.nome = nome; if (grupoCol) c.grupo = grupoCol; else delete c.grupo; if (prioVal) c.prio = prioVal; else delete c.prio; delete c.tipoCol; c.icone = icone; c.imagem = imagem; c.desc = desc; }
    } else {
      const itensIni = [];
      if (colMidiaPendente && ITEMS.some(x => x.key === colMidiaPendente)) {
        itensIni.push(colMidiaPendente);
        adicionouMidia = colMidiaPendente;
      }
      colecoes.push({id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nome, ...(grupoCol ? {grupo: grupoCol} : {}), ...(prioVal ? {prio: prioVal} : {}), icone, imagem, desc, itens: itensIni});
    }
    colMidiaPendente = null;
    gravarJSON(COLECOES_KEY, colecoes);
    fecharDialogo(dlg); render();
    if (adicionouMidia) atualizarBotaoColsModal(adicionouMidia);
    toast(colEditando ? 'Coleção atualizada.' : (adicionouMidia ? `Coleção “${nome}” criada com a mídia adicionada.` : 'Coleção criada.'));
  });
  const midiaDlg = document.getElementById('midiaColDlg');
  midiaDlg.querySelector('[data-fechar-midia-col]').addEventListener('click', () => fecharDialogo(midiaDlg));
  document.getElementById('midiaColBusca').addEventListener('input', renderMidiaCol);
  document.getElementById('midiaColLista').addEventListener('click', e => {
    const b = e.target.closest('[data-midia-col]'); if (!b) return;
    const c = colecoes.find(x => x.id === b.dataset.midiaCol);
    if (!c || !midiaColKey) return;
    if (!Array.isArray(c.itens)) c.itens = [];
    const estava = c.itens.includes(midiaColKey);
    c.itens = estava ? c.itens.filter(k => k !== midiaColKey) : [...new Set([...c.itens, midiaColKey])];
    gravarJSON(COLECOES_KEY, colecoes);
    renderMidiaCol();
    render();
    atualizarBotaoColsModal(midiaColKey);
  });
  document.getElementById('midiaColNova').addEventListener('click', () => {
    const pend = midiaColKey;
    fecharDialogo(midiaDlg);
    colMidiaPendente = pend;
    abrirColDlg(null);
  });
  const itens = document.getElementById('colItensDlg');
  itens.querySelector('[data-fechar-col-itens]').addEventListener('click', () => fecharDialogo(itens));
  document.getElementById('colBusca').addEventListener('input', renderColItens);
  document.getElementById('colNovaBtn').addEventListener('click', () => abrirColDlg(null));
  document.getElementById('colGrupoSel').addEventListener('change', e => {
    colUI.listaGrupo = e.target.value;
    salvarVista();
    render();
  });
  let tColBusca = 0;
  document.getElementById('colListaBusca').addEventListener('input', e => {
    colUI.listaQ = e.target.value;
    salvarVista();
    renderControlesColecoes();
    clearTimeout(tColBusca);
    if (colUI.listaReordenar) return;
    if (!colUI.listaQ) renderColecoesLista();
    else tColBusca = setTimeout(renderColecoesLista, 100);
  });
  document.getElementById('colListaOrd').addEventListener('change', e => {
    colUI.listaOrd = e.target.value;
    colUI.listaDir = (colUI.listaOrd === 'nota' || colUI.listaOrd === 'progresso' || colUI.listaOrd === 'quantidade') ? 'desc' : 'asc';
    salvarVista();
    renderControlesColecoes();
    if (!colUI.listaReordenar) renderColecoesLista();
  });
  document.getElementById('colListaDir').addEventListener('click', () => {
    colUI.listaDir = colUI.listaDir === 'asc' ? 'desc' : 'asc';
    salvarVista();
    renderControlesColecoes();
    if (!colUI.listaReordenar) renderColecoesLista();
  });
  document.getElementById('colListaLimpar').addEventListener('click', () => {
    Object.assign(colUI, {listaGrupo: 'todos', listaQ: '', listaOrd: 'manual', listaDir: 'asc'});
    salvarVista();
    render();
  });
  document.getElementById('colListaReordBtn').addEventListener('click', () => {
    colUI.listaReordenar = !colUI.listaReordenar;
    render();
  });
  const grid = document.getElementById('grid');
  grid.addEventListener('input', e => {
    if (e.target.id === 'colFiltroBusca') {
      colUI.q = e.target.value;
      salvarVista();
      const c = colecoes.find(x => x.id === colUI.aberta);
      if (c) renderColBody(c);
    }
  });
  grid.addEventListener('change', e => {
    if (e.target.id === 'colOrd') {
      colUI.ord = e.target.value;
      salvarVista();
      const c = colecoes.find(x => x.id === colUI.aberta);
      if (c) renderColBody(c);
    }
  });
  document.getElementById('colLista').addEventListener('click', e => {
    const b = e.target.closest('[data-col-item]'); if (!b) return;
    const c = colecoes.find(x => x.id === colItensAtual); if (!c) return;
    if (!Array.isArray(c.itens)) c.itens = [];
    const k = b.dataset.colItem;
    c.itens = c.itens.includes(k) ? c.itens.filter(x => x !== k) : [...new Set([...c.itens, k])];
    gravarJSON(COLECOES_KEY, colecoes);
    renderColItens(); render();
  });
}

