/* ---------- construção dos controles ---------- */
let ultimaCatCatalogo = 'jogo';
function atualizarBotoesTopo(){
  const colBtn = document.getElementById('colTopBtn');
  if (colBtn) colBtn.setAttribute('aria-pressed', String(st.cat === 'colecoes'));
  const conqBtn = document.getElementById('conqTopBtn');
  if (conqBtn) {
    const ativo = typeof conquistasAtivo === 'function' && conquistasAtivo();
    conqBtn.hidden = !ativo;
    conqBtn.setAttribute('aria-pressed', String(ativo && st.cat === 'conquistas'));
  }
}
function montarCategorias(){
  const ordem = [['jogo','Jogos','Jogos'],['audiovisual','Audiovisual','Audiovisual'],['livro','Leitura','Leitura']];
  const catsEl = document.getElementById('cats');
  catsEl.innerHTML = '<span class="seg-ind" aria-hidden="true"></span>' + ordem.map(([k, l, s]) =>
    `<button class="pill" type="button" data-cat="${k}" aria-pressed="false"><span class="pill-roll"><span class="pill-lbl"><span class="cat-full">${esc(l)}</span><span class="cat-short">${esc(s)}</span><span class="n"></span></span><span class="pill-lbl-h" aria-hidden="true"><span class="cat-full">${esc(l)}</span><span class="cat-short">${esc(s)}</span><span class="n-h"></span></span></span><span class="pill-dot" aria-hidden="true"></span></button>`
  ).join('');
  if (!catsEl.dataset.bound) {
    catsEl.dataset.bound = '1';
    catsEl.addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      ultimaCatCatalogo = b.dataset.cat;
      salvarVista();
      aplicarVistaCat(b.dataset.cat);
      render();
    });
  }
  const colTopBtn = document.getElementById('colTopBtn');
  if (colTopBtn && !colTopBtn.dataset.bound) {
    colTopBtn.dataset.bound = '1';
    colTopBtn.addEventListener('click', () => {
      if (st.cat === 'colecoes') {
        if (colUI.aberta) {
          Object.assign(colUI, {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false});
          render();
          return;
        }
        salvarVista();
        aplicarVistaCat(ultimaCatCatalogo || 'jogo');
        render();
        return;
      }
      salvarVista();
      aplicarVistaCat('colecoes');
      render();
    });
  }
  const conqTopBtn = document.getElementById('conqTopBtn');
  if (conqTopBtn && !conqTopBtn.dataset.bound) {
    conqTopBtn.dataset.bound = '1';
    conqTopBtn.addEventListener('click', () => {
      if (typeof conquistasAtivo === 'function' && !conquistasAtivo()) return;
      salvarVista();
      aplicarVistaCat(st.cat === 'conquistas' ? (ultimaCatCatalogo || 'jogo') : 'conquistas');
      render();
    });
  }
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
  const v = inp.value;
  if (!v || !/^[#@*]/.test(v)) { box.hidden = true; return; }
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
  });
  inp.addEventListener('blur', () => setTimeout(() => { document.getElementById('tagsSug').hidden = true; }, 150));
  inp.addEventListener('focus', () => atualizarSugestoes());
  document.getElementById('tagsSug').addEventListener('click', e => {
    const bTag = e.target.closest('[data-tag]');
    const bOnde = e.target.closest('[data-onde]');
    const bNota = e.target.closest('[data-nota]');
    if (!bTag && !bOnde && !bNota) return;
    st.tag = ''; st.onde = ''; st.ondeExact = false; st.notaFiltro = ''; st.q = '';
    if (bTag) {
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
    if (typeof deskState !== 'undefined') deskState.filtroInstalados = false;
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
  if (typeof hubDesktopAtivo === 'function' && hubDesktopAtivo() && st.cat === 'jogo' && typeof deskState !== 'undefined' && deskState.filtroInstalados && typeof hubDesktopInfoJogo === 'function') {
    L = L.filter(i => hubDesktopInfoJogo(i).pronto);
  }
  L = L.filter(casaBusca);
  const ordemStatus = i => { const k = (STATUS_POR_CAT[i.c] || []).indexOf(atual(i)); return k < 0 ? 99 : k; };
  const ordemPrio = i => ({alta: 1, media: 2, baixa: 3}[i.prio] || null);
  const chave = {titulo:i => tituloOrd(i), nota:i => i.n, lancamento:i => i.l, conclusao:i => i.k, status:ordemStatus, prioridade:ordemPrio, adicao:i => i.adicionadoEm || 0}[st.ord];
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
  const dataLanc = st.grp === 'No aguardo'
    ? `<div class="data-lanc${isEa ? ' is-ea' : ''}">${isEa ? (i.l ? `Early Access · ${esc(fmtData(i.l))}` : 'Early Access') : (i.l ? esc(fmtData(i.l)) : 'Data a confirmar')}</div>`
    : '';
  const mostraMeta = st.cat === 'todos' || prefs.mostrarMeta;
  const badges = mostraMeta ? `<span class="badge">${esc(tipoOf(i))}</span>${i.l ? `<span class="badge ghost">${esc(i.l.slice(0,4))}</span>` : ''}` : '';
  const meta = (badges || cadeado) ? `<div class="meta">${badges}${cadeado}</div>` : '';
  const nCols = (colecoes || []).reduce((acc, col) => acc + (Array.isArray(col.itens) && col.itens.includes(i.key) ? 1 : 0), 0);
  const colIcon = nCols
    ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3a2 2 0 0 0-2 2v16l8-4 8 4V5a2 2 0 0 0-2-2H6z"/></svg>'
    : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="9" y1="10" x2="15" y2="10"/></svg>';
  const colBtn = !st.sel ? `<button class="card-col-btn${nCols ? ' is-in' : ''}" type="button" data-card-col="${esc(i.key)}" aria-label="${nCols ? `Em ${nCols} coleção(ões) · Gerenciar` : 'Adicionar a uma coleção'}" title="${nCols ? `Em ${nCols} coleção(ões)` : 'Adicionar a uma coleção'}">${colIcon}${nCols > 1 ? `<span>${nCols}</span>` : ''}</button>` : '';
  const eaPill = isEa ? '<span class="ea-pill" title="Em Early Access (aguardando versão 1.0)">EA</span>' : '';
  const prioLbl = (s2 === 'Na fila' && i.prio) ? {alta:'Alta', media:'Média', baixa:'Baixa'}[i.prio] : '';
  const prioPill = prioLbl ? `<span class="prio-pill prio-${esc(i.prio)}" title="Prioridade ${esc(prioLbl)}">${esc(prioLbl)}</span>` : '';
  const dlcs = (i.c === 'jogo' && !ehDlc(i)) ? dlcsDe(i.key) : [];
  const dInfo = (typeof hubDesktopAtivo === 'function' && hubDesktopAtivo() && i.c === 'jogo' && typeof hubDesktopInfoJogo === 'function') ? hubDesktopInfoJogo(i) : null;
  const deskPill = dInfo && (dInfo.pronto || dInfo.jogando)
    ? `<span class="desk-inst-pill${dInfo.jogando ? ' is-playing' : ''}" title="${esc(dInfo.jogando ? 'Jogando agora' : (dInfo.label + ' · Instalado'))}" aria-label="${dInfo.jogando ? 'Jogando agora' : 'Instalado'}">▶</span>`
    : '';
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
    <button class="open" type="button" data-key="${esc(i.key)}" aria-label="Abrir ${esc(i.t)}">
      <div class="card-frame">
        <div class="cover${capa ? ' has-img' : ''}">${capa ? '' : `<span class="cat-pad">${esc(c.label)}</span>`}${capaHTML(capa)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span></div>
        <div class="card-bar"><span class="card-bar-l"><span class="dot-status${s2 === 'Platinado' ? ' brilho' : ''}${jaSaiu(i) ? ' saiu' : ''}" style="--c:${jaSaiu(i) ? '#f5c542' : (STATUS_COR[s2] || '#7b8190')}" title="${jaSaiu(i) ? 'Já saiu: atualize o status' : (isEa ? 'No aguardo · Early Access' : esc(s2))}" role="img" aria-label="${jaSaiu(i) ? 'Já saiu' : (isEa ? 'Status: No aguardo · Early Access' : 'Status: ' + esc(s2))}"></span>${deskPill}${eaPill}${prioPill}${dlcBadge}</span>${i.n != null ? `<span class="nota-capa"><span class="est">★</span>${fmtNota(i.n)}</span>` : ''}</div>
      </div>
      <div class="body">
        <h3>${esc(i.t)}</h3>
        ${meta}
        ${progHtml}
        ${dataLanc}
      </div>
    </button>${colBtn}
  </article>`;
}

function renderGrid(){
  const L = lista();
  const el = document.getElementById('grid');
  if (st.cat === 'saude') {
    const q = st.q.trim().toLowerCase();
    const base = ITEMS.filter(casaBusca);
    const grupos = [
      ['Sem capa', base.filter(i => !capaDe(i))],
      ['Concluídos sem nota', base.filter(i => grupo(i) === 'concluido' && i.n == null)],
      ['No aguardo sem data', base.filter(i => atual(i) === 'No aguardo' && !i.l)],
      ['Possíveis duplicados', base.filter(i => base.some(o => o !== i && o.t.trim().toLowerCase() === i.t.trim().toLowerCase()))]
    ];
    const total = grupos.reduce((a, [, l]) => a + l.length, 0);
    document.getElementById('count').textContent = `${total} ${total === 1 ? 'pendência' : 'pendências'}`;
    el.innerHTML = grupos.map(([titulo, itens]) => {
      const open = itens.length > 0;
      return `<div class="acc saude-acc${open ? ' is-open' : ''}">
        <button class="acc-head" type="button" data-acc-toggle aria-expanded="${open}">
          <span class="acc-title">${esc(titulo)} <span class="acc-count">${itens.length}</span></span>
          <svg class="acc-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <div class="acc-panel"><div class="acc-inner"><div class="acc-body">
          ${itens.length ? `<div class="grid">${itens.map(card).join('')}</div>` : '<p class="saude-vazio">Nada aqui.</p>'}
        </div></div></div>
      </div>`;
    }).join('');
    prepararFadeCapas(el);
    return;
  }
  document.getElementById('count').textContent =
    `${L.length} ${L.length === 1 ? 'item' : 'itens'}${st.cat !== 'todos' ? ' em ' + CATS[st.cat].label : ''}`;
  el.innerHTML = L.length
    ? L.map(card).join('')
    : (!ITEMS.length
        ? `<div class="empty glass"><b>Seu catálogo está vazio</b>Comece adicionando sua primeira mídia ou entre com sua conta Google para sincronizar entre dispositivos.<div class="keys-actions" style="justify-content:center;margin-top:16px"><div class="group"><button class="btn primary" type="button" data-empty-novo>+ Adicionar mídia</button><button class="btn" type="button" data-empty-login>${fbCfg ? 'Entrar com Google' : 'Sincronização'}</button></div></div></div>`
        : `<div class="empty glass"><b>Nada por aqui</b>Ajuste a busca ou troque os filtros.</div>`);
  prepararFadeCapas(el);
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
  if (st.cat === 'colecoes') {
    const colAberta = colecoes.find(c => c.id === colUI.aberta);
    if (colAberta) {
      const s = statsColecao(colAberta);
      titulo = colAberta.nome;
      corCat = 'var(--col)';
      pct = s.pct;
      media = s.media || '—';
    } else {
      const keysCol = new Set(colecoes.flatMap(c => c.itens));
      const baseCol = ITEMS.filter(i => keysCol.has(i.key));
      const totalCol = baseCol.length;
      const conclCol = baseCol.filter(i => grupo(i) === 'concluido').length;
      const notasCol = baseCol.map(i => i.n).filter(n => n != null);
      titulo = 'Coleções';
      corCat = 'var(--col)';
      pct = totalCol ? Math.round(conclCol / totalCol * 100) : 0;
      media = notasCol.length ? (notasCol.reduce((a, b) => a + b, 0) / notasCol.length).toFixed(1).replace('.', ',') : '—';
    }
  } else if (st.cat === 'conquistas') {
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
  } else if (st.cat === 'social') {
    const total = ITEMS.length;
    const concl = ITEMS.filter(i => grupo(i) === 'concluido').length;
    const notas = ITEMS.map(i => i.n).filter(n => n != null);
    titulo = 'Social';
    corCat = 'var(--social)';
    pct = total ? Math.round(concl / total * 100) : 0;
    media = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length).toFixed(1).replace('.', ',') : '—';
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
      : ((k === 'saude' || k === 'colecoes' || k === 'concluidas') ? '' : ITEMS.filter(i => i.c === k && !(k === 'jogo' && ocultarDlcNoFiltro('todos') && ehDlc(i))).length);
    b.querySelector('.n').textContent = cnt;
    const nh = b.querySelector('.n-h');
    if (nh) nh.textContent = cnt;
  });
  if (typeof atualizarBotaoSocial === 'function') atualizarBotaoSocial();
  if (typeof atualizarBotoesTopo === 'function') atualizarBotoesTopo();
  const catItens = ITEMS.filter(doCat);
  const ocultaStatus = st.cat === 'saude' || st.cat === 'concluidas' || st.cat === 'social' || st.cat === 'conquistas';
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
  const deskInstBtn = document.getElementById('deskInstBtn');
  const temDeskFiltro = typeof hubDesktopAtivo === 'function' && hubDesktopAtivo() && st.cat === 'jogo' && typeof deskState !== 'undefined' && !!deskState.filtroInstalados;
  if (deskInstBtn) {
    const showInst = typeof hubDesktopAtivo === 'function' && hubDesktopAtivo() && st.cat === 'jogo';
    deskInstBtn.hidden = !showInst;
    if (showInst && typeof hubDesktopInfoJogo === 'function') {
      const nInst = catItens.filter(i => !ehDlc(i) && hubDesktopInfoJogo(i).pronto).length;
      deskInstBtn.textContent = nInst ? `Instalados (${nInst})` : 'Instalados';
      deskInstBtn.setAttribute('aria-pressed', String(!!deskState.filtroInstalados));
    }
  }
  document.getElementById('limparFiltros').disabled = !(st.grp !== 'todos' || st.tipo !== 'todos' || st.q || st.tag || st.onde || st.notaFiltro || st.ord !== 'titulo' || st.dir !== 'asc' || temDeskFiltro);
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
  if (st.cat === 'social' && !socialAtivo()) st.cat = ultimaCatCatalogo || 'jogo';
  if (st.cat === 'conquistas' && !conquistasAtivo()) st.cat = ultimaCatCatalogo || 'jogo';
  salvarVista();
  if (typeof atualizarBotoesTopo === 'function') atualizarBotoesTopo();
  if (typeof atualizarBotaoSocial === 'function') atualizarBotaoSocial();
  const colecoesOn = st.cat === 'colecoes';
  const conclOn = st.cat === 'concluidas';
  const socialOn = st.cat === 'social';
  const conqOn = st.cat === 'conquistas';
  if (!socialOn && !conqOn && !colecoesOn && st.cat !== 'saude' && st.cat !== 'concluidas') ultimaCatCatalogo = st.cat;
  if (!conclOn) ultimoGraficoId = '';
  const colAbertaObj = colecoesOn ? colecoes.find(c => c.id === colUI.aberta) : null;
  const colOverviewOn = colecoesOn && !colAbertaObj;
  const vistaId = st.cat + '|' + (colAbertaObj ? colAbertaObj.id : '');
  document.getElementById('hero').style.display = '';
  document.getElementById('barra').style.display = '';
  const catTools = document.getElementById('catTools');
  const colTools = document.getElementById('colTools');
  const conqTools = document.getElementById('conqTools');
  const sep = document.querySelector('#barra .bar-sep');
  const stSel = document.getElementById('statusSel');
  const stWrap = stSel.closest('.csel') || stSel;
  const colGrpSel = document.getElementById('colGrupoSel');
  const colGrpWrap = colGrpSel.closest('.csel') || colGrpSel;
  const conqFiltroSel = document.getElementById('conqFiltroSel');
  const conqFiltroWrap = conqFiltroSel ? (conqFiltroSel.closest('.csel') || conqFiltroSel) : null;
  const ad = document.getElementById('atualizarDatas');
  const dlBtn = document.getElementById('dueloBtn');
  const colNovaBtn = document.getElementById('colNovaBtn');
  const conqAddBtn = document.getElementById('conqAddBtn');
  const conqSyncBtn = document.getElementById('conqSyncBtn');
  catTools.hidden = colecoesOn || conclOn || socialOn || conqOn;
  colTools.hidden = !colOverviewOn;
  if (conqTools) conqTools.hidden = !conqOn;
  const barTopEl = document.querySelector('#barra .bar-top');
  if (barTopEl) barTopEl.classList.toggle('is-conq-bar', conqOn);
  const tipoBarEl = document.getElementById('tipoBar');
  if (tipoBarEl) tipoBarEl.hidden = !(st.cat === 'audiovisual' || st.cat === 'livro');
  if (sep) sep.style.display = (conclOn || socialOn || (colecoesOn && !colOverviewOn)) ? 'none' : '';
  if (conqOn) {
    const ehMob = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    stWrap.style.display = 'none';
    colGrpWrap.style.display = 'none';
    if (conqFiltroWrap) conqFiltroWrap.style.display = '';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (colNovaBtn) colNovaBtn.hidden = true;
    if (conqAddBtn) conqAddBtn.hidden = false;
    if (conqSyncBtn) conqSyncBtn.hidden = ehMob && !conquistasCfg.psnWorker;
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = '';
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
  if (socialOn) {
    stWrap.style.display = 'none';
    colGrpWrap.style.display = 'none';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (colNovaBtn) colNovaBtn.hidden = true;
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = 'none';
    renderControles();
    renderStats();
    renderSocial();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  if (colecoesOn) {
    stWrap.style.display = 'none';
    ad.hidden = true;
    document.getElementById('massa').hidden = true;
    if (colOverviewOn) {
      colGrpWrap.style.display = '';
      if (dlBtn) dlBtn.hidden = true;
      if (colNovaBtn) colNovaBtn.hidden = false;
      document.getElementById('count').style.display = '';
      renderControlesColecoes();
    } else {
      colGrpWrap.style.display = 'none';
      if (dlBtn) dlBtn.hidden = false;
      if (colNovaBtn) colNovaBtn.hidden = true;
      document.getElementById('count').style.display = 'none';
    }
    document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    renderStats();
    renderColecoes();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  if (conclOn) {
    stWrap.style.display = 'none';
    colGrpWrap.style.display = 'none';
    ad.hidden = true;
    if (dlBtn) dlBtn.hidden = true;
    if (colNovaBtn) colNovaBtn.hidden = true;
    document.getElementById('massa').hidden = true;
    document.getElementById('count').style.display = 'none';
    document.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    renderStats();
    renderConcluidas();
    requestAnimationFrame(atualizarIndicadores);
    animarVista(vistaId);
    return;
  }
  stWrap.style.display = '';
  colGrpWrap.style.display = 'none';
  if (colNovaBtn) colNovaBtn.hidden = true;
  if (dlBtn) dlBtn.hidden = st.cat === 'saude';
  document.getElementById('count').style.display = '';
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
  if (st.cat === 'colecoes' && colUI.aberta) {
    const c = colecoes.find(x => x.id === colUI.aberta);
    if (c) {
      const porKey = new Map(ITEMS.map(i => [i.key, i]));
      const pool = c.itens.map(k => porKey.get(k)).filter(i => i && atual(i) === 'Na fila');
      return {label: c.nome, tint: 'var(--jogo)', pool};
    }
  }
  const cat = CATS[st.cat] || {label: 'Catálogo', tint: 'var(--jogo)'};
  const pool = ITEMS.filter(i => (st.cat === 'todos' || i.c === st.cat) && atual(i) === 'Na fila');
  return {label: cat.label, tint: cat.tint || 'var(--jogo)', pool};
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
  const {label, tint, pool} = dueloPoolAtual();
  if (pool.length < 2) return toast(`Precisa de pelo menos 2 mídias "Na fila" em ${label} para duelar.`);
  dueloSt = {label, tint, pool, tamanho: 8, rodada: [], vencedores: [], idx: 0, campeao: null, travado: false};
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
  return `<div class="cover${capa ? ' has-img' : ''}">${capa ? '' : `<span class="cat-pad">${esc(catLabel)}</span>`}${capaHTML(capa, true)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span></div>`;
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
    sub.textContent = `Vencedor escolhido entre ${dueloSt.tamanho} mídias "Na fila"`;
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
  sub.textContent = `${nomeRodadaDuelo(dueloSt.rodada.length)}${pares > 1 ? ` · Duelo ${dueloSt.idx + 1} de ${pares}` : ''} · ${dueloSt.pool.length} na fila`;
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
      edicoes[camp.key] = {...(edicoes[camp.key] || {}), s: novoStatus};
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
  ocupado = true; btn.disabled = true;
  const mudancas = []; let semFonte = 0, n = 0;
  for (const i of alvos){
    n++; document.getElementById('count').textContent = `Atualizando datas: ${n} de ${alvos.length}…`;
    const ids = fontesAplicaveis(i).filter(id => FONTES[id].data);
    if (!ids.length) { semFonte++; continue; }
    const nova = (await buscarEmFontes(i, ids, 'data'))?.url || '';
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
  ocupado = false; btn.disabled = false; btn.textContent = 'Atualizar datas';
  render();
  const quando = new Date().toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'});
  const resumo = mudancas.length
    ? `${mudancas.length} data(s) mudaram: ` + mudancas.slice(0, 3).map(m => `${m.t} → ${fmtData(m.para)}`).join('; ') + (mudancas.length > 3 ? '…' : '')
    : 'Nenhuma data mudou';
  notificar(`Datas verificadas em ${quando}: ${mudancas.length} mudança(s) de ${alvos.length} item(ns).`);
  mudancas.forEach(m => notificar(`${m.t}: ${m.de || 'sem data'} → ${fmtData(m.para)}`, m.key));
  toast(`${resumo}. Verificado em ${quando}.` + (semFonte ? ` ${semFonte} sem fonte de data configurada.` : ''));
}

function removerCapa(key){
  edicoes[key] = {...(edicoes[key] || {}), capa: null};
  gravarEdicoes();
  recarregarItens();
  delete capas[key];
  gravarJSON(CAPAS_KEY, capas);
  render();
  preencherSheet(key);
  toast('Capa removida. Use "Buscar capa" para tentar de novo.');
}

let reqCapas = 0;
async function buscarOpcoesCapa(i){
  const tipoAtual = tipoOf(i);
  const ids = fontesAplicaveis(i);
  const falhas = [];
  const tarefas = [];
  if (i.c === 'jogo' && i.g != null && FONTES.igdb.ok() && configFontes.on.igdb !== false) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const u = await FONTES.igdb.busca(i, ctrl.signal);
        return u ? [{u, fonte: 'IGDB (ID exato)', titulo: i.t}] : [];
      } catch (err) {
        falhas.push(`IGDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
        return [];
      } finally { clearTimeout(timer); }
    })());
  }
  ids.filter(id => FONTES[id].sugerir).forEach(id => {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const res = await FONTES[id].sugerir(i.t, tipoAtual, ctrl.signal);
        return (res || []).filter(r => r && r.capa).map(r => ({u: melhorarUrlCapa(r.capa), fonte: r.fonte || FONTES[id].nome, titulo: r.t || i.t}));
      } catch (err) {
        falhas.push(`${FONTES[id].nome}: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
        return [];
      } finally { clearTimeout(timer); }
    })());
  });
  const listas = await Promise.all(tarefas);
  const vistasU = new Set(), out = [];
  listas.flat().forEach(r => {
    if (!r.u || vistasU.has(r.u)) return;
    vistasU.add(r.u);
    out.push(r);
  });
  return {itens: out.slice(0, 16), falhas};
}
function aplicarCapaManual(key, url, fonte){
  edicoes[key] = {...(edicoes[key] || {}), capa: url};
  gravarEdicoes();
  recarregarItens();
  capas[key] = {u: url, f: fonte || 'Manual'};
  gravarJSON(CAPAS_KEY, capas);
  render();
  preencherSheet(key);
  toast('Capa atualizada.');
}
async function abrirSeletorCapa(key){
  const i = ITEMS.find(x => x.key === key);
  const box = document.getElementById('det-capas');
  if (!i || !box) return;
  if (!box.hidden) { box.hidden = true; return; }
  const meu = ++reqCapas;
  const googleUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(i.t + ' cover')}`;
  box.hidden = false;
  box.innerHTML = `
    <div class="capa-picker-head">
      <b>Escolher capa</b>
      <div class="capa-picker-acts">
        <a class="btn" href="${esc(googleUrl)}" target="_blank" rel="noopener">Procurar no Google</a>
        <button class="link" type="button" data-fechar-capas>Fechar</button>
      </div>
    </div>
    <div class="capa-url-row">
      <input id="capa-url-inp" class="field" type="url" placeholder="Cole o link da imagem (https://…)" autocomplete="off">
      <button class="btn" id="capa-url-ok" type="button">Usar link</button>
    </div>
    <div id="capa-res"><p class="hint" style="margin:0">Buscando opções nas fontes ativas…</p></div>`;
  box.querySelector('[data-fechar-capas]').addEventListener('click', () => { box.hidden = true; });
  const usarLink = () => {
    const u = document.getElementById('capa-url-inp').value.trim();
    if (!/^https?:\/\//i.test(u)) return toast('O link precisa começar com http:// ou https://');
    aplicarCapaManual(key, u, 'Link direto');
  };
  document.getElementById('capa-url-ok').addEventListener('click', usarLink);
  document.getElementById('capa-url-inp').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); usarLink(); } });
  const ids = fontesAplicaveis(i);
  const resEl = document.getElementById('capa-res');
  if (!ids.length) {
    resEl.innerHTML = '<p class="hint" style="margin:0">Nenhuma fonte automática ativa para esta categoria. Use "Procurar no Google" e cole o link acima.</p>';
    return;
  }
  const {itens, falhas} = await buscarOpcoesCapa(i);
  if (meu !== reqCapas || !box.isConnected) return;
  resEl.innerHTML = itens.length
    ? `<div class="capa-grid">${itens.map((r, k) => `<button type="button" class="capa-opt" data-capa-idx="${k}" title="${esc(r.titulo)}"><img src="${esc(r.u)}" alt="" loading="lazy" referrerpolicy="no-referrer"><small>${esc(r.fonte)}</small></button>`).join('')}</div>`
    : '<p class="hint" style="margin:0">Nenhuma capa encontrada nas fontes. Use "Procurar no Google" e cole o link da imagem acima.</p>';
  if (falhas.length) resEl.innerHTML += `<p class="hint" style="margin:6px 0 0">Sem resposta: ${esc(falhas.join('; '))}</p>`;
  resEl.querySelectorAll('[data-capa-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = itens[Number(btn.dataset.capaIdx)];
      if (r) aplicarCapaManual(key, r.u, r.fonte);
    });
  });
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

function preencherSheet(key){
  const i = ITEMS.find(x => x.key === key);
  const c = CATS[i.c];
  const opts = [...new Set([...c.opts, atual(i)])];
  const capa = capaDe(i);
  const sheet = document.getElementById('sheet');
  sheet.className = 'sheet';
  sheet.style.setProperty('--modal-tint', c.tint);
  const baseJogo = (ehDlc(i) && i.base) ? ITEMS.find(x => x.key === i.base) : null;
  const minhasDlcs = (i.c === 'jogo' && !ehDlc(i)) ? dlcsDe(key) : [];
  const dlcsHtml = minhasDlcs.length ? `<div class="dlc-rel-box"><div class="dlc-rel-head">DLCs &amp; Expansões<span>${minhasDlcs.length}</span></div><div class="dlc-rel-list">${minhasDlcs.map(d => {
    const dc = capaDe(d), ds = atual(d);
    return `<button type="button" class="dlc-rel-item" data-abrir-rel="${esc(d.key)}">${dc ? `<img src="${esc(dc)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="dlc-rel-ph">${esc(d.t.charAt(0).toUpperCase())}</span>`}<span class="dlc-rel-info"><b>${esc(d.t)}</b><small><span class="dot-chip" style="--c:${STATUS_COR[ds] || '#7b8190'}"></span>${esc(ds)}${d.n != null ? ` · ★ ${fmtNota(d.n)}` : ''}</small></span><span class="dlc-rel-go" aria-hidden="true">→</span></button>`;
  }).join('')}</div></div>` : '';
  sheet.innerHTML = `
    ${capa ? `<div class="det-bg" aria-hidden="true"><img src="${esc(capa)}" alt="" decoding="async" referrerpolicy="no-referrer"></div>` : ''}
    <div class="det">
      <div class="flip-card" id="det-flip">
        <div class="flip-inner">
          <div class="flip-face flip-front">
            <div class="cover${capa ? ' has-img' : ''}">${capaHTML(capa, true)}<span class="ini" aria-hidden="true">${esc(i.t.charAt(0).toUpperCase())}</span></div>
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
      <div class="det-info">
        <div class="head">
          <div>
            <span class="badge${ehDlc(i) ? ' badge-dlc' : ''}">${esc(tipoOf(i))}</span>${ehEa(i) ? ' <span class="badge badge-ea">Early Access</span>' : ''}
            <h2 id="m-title">${esc(i.t)}</h2>
          </div>
          <button class="x" type="button" data-fechar aria-label="Fechar">✕</button>
        </div>
        ${typeof hubDesktopLaunchBarHTML === 'function' ? hubDesktopLaunchBarHTML(i) : ''}
        <div class="det-card det-track">
          <div class="det-row">
            <label class="det-lbl" for="st-sel">Status</label>
            <div class="det-val"><select id="st-sel" class="field">${opts.map(o => `<option${o === atual(i) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
          </div>
          <div class="det-row">
            <span class="det-lbl">Nota</span>
            <div class="det-val"><div id="det-rating"></div></div>
          </div>
          ${atual(i) === 'Na fila' ? `<div class="det-row"><span class="det-lbl">Prioridade</span><div class="det-val"><div class="prio-chips">${[['alta','Alta'],['media','Média'],['baixa','Baixa']].map(([v, l]) => `<button type="button" class="prio-chip" data-prio="${v}" aria-pressed="${i.prio === v}">${l}</button>`).join('')}</div></div></div>` : ''}
          ${(() => {
            const pUn = (i.prog && i.prog.un) || progPadraoUn(i);
            const mostrarProg = grupo(i) === 'andamento' || grupo(i) === 'pausado' || fmtProg(i);
            if (!mostrarProg) return '';
            const pAt = i.prog && i.prog.atual != null ? i.prog.atual : '';
            const pTot = i.prog && i.prog.total != null ? i.prog.total : '';
            const pTemp = i.prog && i.prog.temp != null ? i.prog.temp : '';
            const unRot = {ep:'Ep.', cap:'Cap.', pag:'Pág.', ed:'Ed.', min:'Min.', h:'Horas'}[pUn] || 'Atual';
            return `<div class="det-row"><span class="det-lbl">Progresso</span><div class="det-val"><div class="det-prog">${pUn === 'ep' ? `<label class="det-prog-fld">Temp.<input id="dp-temp" class="field det-prog-inp" type="number" min="1" step="1" placeholder="1" value="${esc(pTemp)}"></label>` : ''}<label class="det-prog-fld">${unRot}<input id="dp-atual" class="field det-prog-inp" type="number" min="0" step="${pUn === 'h' ? '0.5' : '1'}" placeholder="0" value="${esc(pAt)}"></label><span class="det-prog-sep">/</span><input id="dp-total" class="field det-prog-inp" type="number" min="0" step="${pUn === 'h' ? '0.5' : '1'}" placeholder="total" aria-label="Total" value="${esc(pTot)}"><button type="button" class="btn det-prog-btn" data-dp-step="-1" aria-label="Diminuir progresso">−1</button><button type="button" class="btn det-prog-btn" data-dp-step="1" aria-label="Avançar progresso">+1</button></div></div></div>`;
          })()}
          ${(atual(i) === 'Abandonado' || atual(i) === 'Pausado') ? `<div class="det-row"><label class="det-lbl" for="det-motivo">Motivo</label><div class="det-val"><input id="det-motivo" class="field det-motivo-inp" type="text" maxlength="140" placeholder="${atual(i) === 'Pausado' ? 'Onde parou / por que pausou? (opcional)' : 'Por que parou? (opcional)'}" value="${esc(i.motivo || '')}"></div></div>` : ''}
          ${(i.c === 'jogo' && atual(i) === 'No aguardo') ? `<label class="switch an-spoiler-box ea-switch-box det-ea-inline"><span class="an-spoiler-txt"><b>Early Access</b><small>Mantém em No aguardo (aguardando a versão final 1.0)</small></span><input type="checkbox" role="switch" data-ea${i.ea ? ' checked' : ''}></label>` : ''}
        </div>
        <div class="det-dates-grid">
          <div class="det-date-tile">
            <span class="det-date-lbl">Lançamento</span>
            <div class="det-date-val"><span>${esc(fmtData(i.l))}</span>${i.l ? '<button type="button" class="det-date-clr" data-apagar-data="l" aria-label="Apagar data de lançamento" title="Apagar data de lançamento">✕</button>' : ''}</div>
          </div>
          <div class="det-date-tile">
            <span class="det-date-lbl">Início</span>
            <div class="det-date-val"><span>${esc(fmtData(i.ini))}</span>${i.ini ? '<button type="button" class="det-date-clr" data-apagar-data="ini" aria-label="Apagar data de início" title="Apagar data de início">✕</button>' : ''}</div>
          </div>
          <div class="det-date-tile">
            <span class="det-date-lbl">Conclusão</span>
            <div class="det-date-val"><span>${esc(fmtData(i.k))}</span>${i.k ? '<button type="button" class="det-date-clr" data-apagar-data="k" aria-label="Apagar data de conclusão" title="Apagar data de conclusão">✕</button>' : ''}</div>
            ${(() => { const dur = fmtDuracaoDias(i.ini, i.k); return dur ? `<small class="det-duracao">${esc(dur)}</small>` : ''; })()}
          </div>
        </div>
        ${(() => {
          const metaRows = [];
          if (baseJogo) metaRows.push(`<div class="det-meta-row"><span class="det-lbl">Jogo base</span><div class="det-val"><button type="button" class="dlc-link-btn" data-abrir-rel="${esc(baseJogo.key)}">${esc(baseJogo.t)} →</button></div></div>`);
          if (i.onde) metaRows.push(`<div class="det-meta-row"><span class="det-lbl">Onde</span><div class="det-val"><span>${esc(i.onde)}</span></div></div>`);
          if (i.c === 'jogo') {
            const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
            const steamIds = ids.filter(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)));
            const psnIds = ids.filter(x => typeof ehJogoPsn === 'function' && ehJogoPsn(x));
            if (steamIds.length || conquistasAtivo()) {
              metaRows.push(`<div class="det-meta-row"><span class="det-lbl">Steam AppID</span><div class="det-val">${steamIds.length
                ? `<button type="button" class="conq-sub-link" data-buscar-conq-jogo="${esc(key)}" title="Buscar ou trocar Steam AppID pelo nome do jogo">${esc(steamIds.join(', '))}</button>`
                : `<button type="button" class="conq-sub-link" data-buscar-conq-jogo="${esc(key)}">Buscar pelo nome na Steam</button>`}</div></div>`);
            }
            if (psnIds.length) {
              metaRows.push(`<div class="det-meta-row"><span class="det-lbl">PlayStation ID</span><div class="det-val"><span>${esc(psnIds.map(x => typeof idPsnLimpo === 'function' ? idPsnLimpo(x) : x).join(', '))}</span></div></div>`);
            }
          }
          if ((i.tags || []).length) {
            metaRows.push(`<div class="det-meta-row"><span class="det-lbl">Tags</span><div class="det-val">${i.tags.map(t => `<span class="badge">#${esc(t)}</span>`).join('')}</div></div>`);
          }
          return metaRows.length ? `<div class="det-card det-meta">${metaRows.join('')}</div>` : '';
        })()}
        ${(() => {
          if (!conquistasAtivo() || i.c !== 'jogo') return '';
          const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
          const temSteamId = ids.some(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)));
          const prioId = (typeof idPrincipalConquistaDe === 'function' ? idPrincipalConquistaDe(i) : ids[0]) || null;
          const mapaC = typeof conquistasMapa === 'function' ? conquistasMapa(true) : {};
          const ach = prioId ? (mapaC[prioId] || (typeof conquistaDe === 'function' ? conquistaDe(prioId) : null)) : null;
          const faltaSteamBtn = (ids.length && !temSteamId)
            ? `<button class="ach-svc-pill" type="button" data-buscar-conq-jogo="${esc(key)}" title="Buscar pelo nome do jogo na Steam">+ Buscar Steam</button>`
            : '';
          const svcBtnsHtml = (ids.length > 1 || faltaSteamBtn) ? `<div class="ach-det-svcs">${ids.length > 1 ? ids.map(id => {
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
            const ehPlat = typeof ehPlatinadoConq === 'function' ? ehPlatinadoConq(ach) : (pctAch === 100);
            const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
            const temLista = Array.isArray(ach.achs) && ach.achs.length > 0;
            const lblPrio = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(prioId, ach) : (psn ? 'PSN' : 'Steam');
            const btnAttr = temLista ? `data-ver-conquistas="${esc(prioId)}"` : (psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`);
            const btnTxt = temLista ? (psn ? 'Ver troféus' : 'Ver conquistas') : (psn ? 'Carregar troféus' : 'Puxar lista da Steam');
            return `<div class="ach-det-box">
              <div class="ach-det-top${ehPlat ? ' is-100' : ''}">
                <b>${trofeuSVG(15)} ${ids.length > 1 ? `${esc(lblPrio)} · ` : ''}${ach.done}/${ach.tot} (${pctAch}%${ehPlat && pctAch < 100 ? ' · Platina' : ''})</b>
                <button class="btn" type="button" ${btnAttr}>${btnTxt}</button>
              </div>
              <div class="ach-det-bar"><i style="width:${pctAch}%"></i></div>
              ${svcBtnsHtml}
            </div>`;
          }
          if (ids.length) {
            const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
            return `<div class="ach-det-box">
              <div class="ach-det-top">
                <b>${trofeuSVG(15)} ${psn ? `PlayStation ${esc(idPsnLimpo(prioId))}` : `Steam AppID ${esc(prioId)}`}</b>
                <button class="btn" type="button" ${psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`}>${psn ? 'Carregar troféus PSN' : 'Puxar conquistas da Steam'}</button>
              </div>
              ${svcBtnsHtml}
            </div>`;
          }
          return `<div class="ach-det-box">
            <div class="ach-det-top">
              <b>${trofeuSVG(15)} Conquistas Steam</b>
              <button class="btn" type="button" data-buscar-conq-jogo="${esc(key)}">Buscar na Steam</button>
            </div>
          </div>`;
        })()}
        <div class="det-acts">
          <div class="det-acts-main">
            <button class="btn" type="button" data-editar>Editar mídia</button>
            ${grupo(i) !== 'concluido' ? '<button class="btn" type="button" data-concluir-hoje>✓ Concluir hoje</button>' : ''}
            <button class="btn" type="button" data-gerenciar-cols>Coleções${(() => { const n = (colecoes || []).filter(col => Array.isArray(col.itens) && col.itens.includes(key)).length; return n ? ` (${n})` : ''; })()}</button>
            ${i.video ? `<a class="btn" href="${esc(i.video)}" target="_blank" rel="noopener">Ver gameplay</a>` : ''}
            ${(socialAtivo() && grupo(i) === 'concluido') ? `<button class="btn" type="button" data-analise>${perfil.analises?.[key] ? 'Editar review' : 'Escrever review'}</button>` : ''}
            ${(socialAtivo() && fbUser && typeof socialState !== 'undefined' && socialState.amigosUids.length) ? '<button class="btn" type="button" data-recomendar>Recomendar</button>' : ''}
          </div>
          <div class="det-acts-sec">
            <label class="switch"><input type="checkbox" role="switch" data-travar${i.travado ? ' checked' : ''}> Bloquear atualizações automáticas</label>
            <div class="det-acts-capa">
              <button class="btn" type="button" data-buscar-capa>Buscar capa</button>
              ${capa ? '<button class="link" type="button" data-remover-capa>Remover capa</button>' : ''}
            </div>
          </div>
          <div id="det-capas" class="capa-picker" hidden></div>
          <div class="det-acts-danger">
            <button class="hold-button" type="button" data-remover></button>
          </div>
        </div>
      </div>
      ${dlcsHtml}
    </div>`;
  document.querySelector('[data-fechar]').addEventListener('click', () => fecharDialogo(document.getElementById('modal')));
  document.querySelector('[data-editar]').addEventListener('click', () => abrirForm(key));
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
  criarPeekRating(document.getElementById('det-rating'), i.n, v => {
    edicoes[key] = {...(edicoes[key] || {}), n: v};
    gravarEdicoes(); recarregarItens(); render();
    toast(v != null ? `Nota: ${NOTA_TXT(v)}` : 'Nota removida.');
  });
  const dpAtual = document.getElementById('dp-atual');
  if (dpAtual) {
    const dpTemp = document.getElementById('dp-temp');
    const dpTotal = document.getElementById('dp-total');
    const dpUn = (i.prog && i.prog.un) || progPadraoUn(i);
    const lerNum = el => { const v = el ? String(el.value).trim() : ''; if (!v) return null; const n = Number(v); return isNaN(n) || n < 0 ? null : n; };
    const gravarProg = (step = 0) => {
      let at = lerNum(dpAtual);
      if (step) {
        at = Math.max(0, (at || 0) + (dpUn === 'h' ? step : step));
        dpAtual.value = at ? String(at) : '';
      }
      const tot = lerNum(dpTotal);
      const temp = lerNum(dpTemp);
      const temValor = (at != null && at > 0) || (tot != null && tot > 0) || (temp != null && temp > 0);
      edicoes[key] = {...(edicoes[key] || {}), prog: temValor ? {un: dpUn, atual: at, total: tot, ...(dpUn === 'ep' && temp != null ? {temp} : {})} : null};
      gravarEdicoes(); recarregarItens(); render();
      if (step > 0 && tot && at >= tot) toast(`Progresso completo (${at}/${tot})! Que tal marcar como ${CATS[i.c]?.concl || 'concluído'}?`);
    };
    dpAtual.addEventListener('change', () => gravarProg(0));
    if (dpTotal) dpTotal.addEventListener('change', () => gravarProg(0));
    if (dpTemp) dpTemp.addEventListener('change', () => gravarProg(0));
    sheet.querySelectorAll('[data-dp-step]').forEach(b => b.addEventListener('click', () => gravarProg(Number(b.dataset.dpStep))));
  }
  const eaSw = document.querySelector('[data-ea]');
  if (eaSw) eaSw.addEventListener('change', e => {
    edicoes[key] = {...(edicoes[key] || {}), ea: e.target.checked};
    gravarEdicoes(); recarregarItens(); render(); preencherSheet(key);
    toast(e.target.checked ? 'Marcado como Early Access (aguardando versão 1.0).' : 'Early Access removido.');
  });
  const tr = document.querySelector('[data-travar]');
  if (tr) tr.addEventListener('change', e => {
    edicoes[key] = {...(edicoes[key] || {}), travado: e.target.checked};
    gravarEdicoes(); recarregarItens(); render();
    toast(e.target.checked ? 'Este jogo ficou fora das atualizações automáticas.' : 'Atualizações liberadas para este jogo.');
  });
  document.querySelector('[data-buscar-capa]').addEventListener('click', () => abrirSeletorCapa(key));
  sheet.querySelectorAll('[data-prio]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.prio;
      const nova = i.prio === val ? null : val;
      edicoes[key] = {...(edicoes[key] || {}), prio: nova};
      gravarEdicoes(); recarregarItens(); render(); preencherSheet(key);
      feedbackUI('tap');
      toast(nova ? `Prioridade ${btn.textContent.toLowerCase()}.` : 'Prioridade removida.');
    });
  });
  const motInp = document.getElementById('det-motivo');
  if (motInp) {
    let tMot = null;
    const salvarMot = () => {
      clearTimeout(tMot);
      const val = motInp.value.trim() || null;
      edicoes[key] = {...(edicoes[key] || {}), motivo: val};
      gravarEdicoes(); recarregarItens();
    };
    motInp.addEventListener('input', () => { clearTimeout(tMot); tMot = setTimeout(salvarMot, 500); });
    motInp.addEventListener('blur', salvarMot);
  }
  const chBtn = sheet.querySelector('[data-concluir-hoje]');
  if (chBtn) chBtn.addEventListener('click', () => concluirHoje(key));
  sheet.querySelector('[data-desk-play]')?.addEventListener('click', () => { if (typeof hubDesktopLancar === 'function') hubDesktopLancar(key); });
  sheet.querySelector('[data-desk-stop]')?.addEventListener('click', () => { if (typeof hubDesktopPararRastreio === 'function') hubDesktopPararRastreio(); });
  sheet.querySelector('[data-desk-folder]')?.addEventListener('click', () => { if (typeof hubDesktopAbrirPasta === 'function') hubDesktopAbrirPasta(key); });
  sheet.querySelectorAll('[data-desk-cfg]').forEach(btn => btn.addEventListener('click', () => { if (typeof hubDesktopAbrirConfigJogo === 'function') hubDesktopAbrirConfigJogo(key); }));
  sheet.querySelectorAll('[data-ver-conquistas]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirConquistasDlg === 'function') abrirConquistasDlg(btn.dataset.verConquistas); }));
  sheet.querySelectorAll('[data-puxar-conq-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarConquistasParaJogo === 'function') puxarConquistasParaJogo(btn.dataset.puxarConqId, key, btn); }));
  sheet.querySelectorAll('[data-puxar-psn-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarTrofeusPsnJogo === 'function') puxarTrofeusPsnJogo(btn.dataset.puxarPsnId, true); }));
  sheet.querySelectorAll('[data-det-conq-prio]').forEach(btn => btn.addEventListener('click', () => { if (typeof definirPrioridadeConqJogo === 'function') definirPrioridadeConqJogo(key, btn.dataset.detConqPrio); }));
  sheet.querySelectorAll('[data-buscar-conq-jogo]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirAddConqDlg === 'function') abrirAddConqDlg(key); }));
  sheet.querySelectorAll('[data-apagar-data]').forEach(btn => {
    btn.addEventListener('click', () => {
      const campo = btn.dataset.apagarData;
      if (campo !== 'l' && campo !== 'k' && campo !== 'ini') return;
      edicoes[key] = {...(edicoes[key] || {}), [campo]: null};
      gravarEdicoes(); recarregarItens(); render(); preencherSheet(key);
      toast(campo === 'l' ? 'Data de lançamento apagada.' : (campo === 'ini' ? 'Data de início apagada.' : 'Data de conclusão apagada.'));
    });
  });
  sheet.querySelectorAll('[data-abrir-rel]').forEach(btn => {
    btn.addEventListener('click', () => {
      const relKey = btn.dataset.abrirRel;
      if (!ITEMS.some(x => x.key === relKey)) return;
      modalKey = relKey;
      preencherSheet(relKey);
    });
  });
  const gc = document.querySelector('[data-gerenciar-cols]');
  if (gc) gc.addEventListener('click', () => abrirMidiaColDlg(key));
  const anBtn = document.querySelector('[data-analise]');
  if (anBtn) anBtn.addEventListener('click', () => abrirAnaliseDlg(key));
  const recBtn = document.querySelector('[data-recomendar]');
  if (recBtn) recBtn.addEventListener('click', () => abrirRecDlg(key));
  const rc = document.querySelector('[data-remover-capa]');
  if (rc) rc.addEventListener('click', () => removerCapa(key));
  const rm = document.querySelector('[data-remover]');
  if (rm) inicializarHoldButton(rm, {
    label: 'Segurar para excluir',
    doneLabel: 'Excluído',
    holdTime: 1600,
    releaseTime: 200,
    onTap: () => toast('Segure o botão para excluir esta mídia.'),
    onHold: () => setTimeout(() => removerItem(key), 360)
  });
  document.getElementById('st-sel').addEventListener('change', e => {
    definirStatus(key, e.target.value);
    render();
    preencherSheet(key);
    toast(`Status atualizado para ${e.target.value.toLowerCase()}.`);
  });
  melhorarSelects(sheet);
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
  m.classList.remove('is-closing', 'morph-open', 'morph-close');
  if (!m.open) m.showModal();
  if (sheet) sheet.scrollTop = 0;
  if (!reduced && origemEl && origemEl.isConnected && flipCard && sheet) {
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
      m.classList.add('morph-open');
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
  }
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
  const colAberta = st.cat === 'colecoes' && colUI.aberta ? colecoes.find(x => x.id === colUI.aberta) : null;
  const naColAberta = !!(colAberta && Array.isArray(colAberta.itens) && colAberta.itens.includes(key));
  const dInfoMenu = (typeof hubDesktopAtivo === 'function' && hubDesktopAtivo() && i.c === 'jogo' && typeof hubDesktopInfoJogo === 'function') ? hubDesktopInfoJogo(i) : null;
  m.innerHTML = `
    <div class="cm-head">
      <b title="${esc(i.t)}">${esc(i.t)}</b>
      <button type="button" class="cm-x" data-cm-fechar aria-label="Fechar">✕</button>
    </div>
    ${dInfoMenu ? `<div class="cm-list" style="margin-bottom:8px">
      ${dInfoMenu.jogando ? '<button type="button" class="cm-done" data-cm-desk-stop>● Parar rastreio</button>' : (dInfoMenu.pronto ? '<button type="button" class="cm-done" data-cm-desk-play>▶ Jogar</button>' : '')}
      ${dInfoMenu.pronto ? '<button type="button" class="cm-act" data-cm-desk-folder><span>📂 Abrir pasta</span></button>' : ''}
      <button type="button" class="cm-act" data-cm-desk-cfg><span>⚙ Configurar launcher</span></button>
    </div>` : ''}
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
        <button type="button" class="cm-nota" data-cm-nota="" aria-pressed="${i.n == null}" title="Remover nota" aria-label="Remover nota">✕</button>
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
    ${grupo(i) !== 'concluido' ? '<button type="button" class="cm-done" data-cm-concluir>✓ Concluir hoje</button>' : ''}
    ${naColAberta ? '<button type="button" class="cm-act is-danger" data-cm-rem-col>Remover desta coleção</button>' : ''}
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
function abrirColCardMenu(colId, clientX, clientY){
  const c = colecoes.find(x => x.id === colId);
  const m = document.getElementById('cardMenu');
  if (!c || !m) return;
  cardMenuTipo = 'col';
  cardMenuKey = c.id;
  const s = statsColecao(c);
  const grp = grupoColDe(c);
  const abertaAqui = st.cat === 'colecoes' && colUI.aberta === c.id;
  const tit = `${c.icone ? c.icone + ' ' : ''}${c.nome}`;
  const resumo = `${s.total} ${s.total === 1 ? 'mídia' : 'mídias'}${s.total ? ` · ${s.concl}/${s.total} (${s.pct}%)` : ''}`;
  m.innerHTML = `
    <div class="cm-head">
      <b title="${esc(tit)}">${esc(tit)}</b>
      <button type="button" class="cm-x" data-cm-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="cm-meta">${esc(resumo)}</div>
    <div class="cm-sec">
      <span class="cm-lbl">Categoria</span>
      <div class="cm-status-grid">
        ${GRUPOS_COL.map(([v, l]) =>
          `<button type="button" class="cm-st" data-cm-col-grupo="${v}" aria-pressed="${grp === v}">${esc(l)}</button>`
        ).join('')}
      </div>
    </div>
    <div class="cm-sec">
      <span class="cm-lbl">Prioridade</span>
      <div class="cm-status-grid">
        ${[['alta','Alta'],['media','Média'],['baixa','Baixa']].map(([v, l]) =>
          `<button type="button" class="prio-chip" data-prio="${v}" data-cm-col-prio="${v}" aria-pressed="${c.prio === v}">${l}</button>`
        ).join('')}
      </div>
    </div>
    <div class="cm-list">
      ${!abertaAqui ? '<button type="button" class="cm-act" data-cm-col-abrir><span>Abrir coleção</span></button>' : ''}
      <button type="button" class="cm-act" data-cm-col-itens><span>Gerenciar mídias</span></button>
      <button type="button" class="cm-act" data-cm-col-editar><span>Editar coleção</span></button>
      <button type="button" class="cm-act" data-cm-col-reordenar><span>${abertaAqui && colUI.reordenar ? 'Concluir ordem' : 'Reordenar mídias'}</span></button>
      <button type="button" class="cm-act is-danger" data-cm-col-excluir><span>Excluir coleção</span></button>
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
  if (tipo === 'col') {
    const c = colecoes.find(x => x.id === key);
    if (!c) { fecharCardMenu(); return; }
    const tBtn = e.target.closest('[data-cm-col-grupo]');
    if (tBtn) {
      const nv = tBtn.dataset.cmColGrupo;
      if (!['jogo','audiovisual','livro','mista'].includes(nv)) { fecharCardMenu(); return; }
      c.grupo = nv;
      delete c.tipoCol;
      gravarJSON(COLECOES_KEY, colecoes);
      fecharCardMenu();
      render();
      feedbackUI('tap');
      const lbl = GRUPOS_COL.find(x => x[0] === nv)?.[1] || nv;
      toast(`Categoria: ${lbl}.`);
      return;
    }
    const pColBtn = e.target.closest('[data-cm-col-prio]');
    if (pColBtn) {
      const nv = pColBtn.dataset.cmColPrio;
      if (!['alta','media','baixa'].includes(nv)) { fecharCardMenu(); return; }
      if (c.prio === nv) delete c.prio; else c.prio = nv;
      gravarJSON(COLECOES_KEY, colecoes);
      fecharCardMenu();
      render();
      feedbackUI('tap');
      toast(c.prio ? `Prioridade ${pColBtn.textContent.toLowerCase()}.` : 'Prioridade removida.');
      return;
    }
    if (e.target.closest('[data-cm-col-abrir]')) {
      fecharCardMenu();
      st.cat = 'colecoes';
      Object.assign(colUI, {aberta: c.id, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false});
      montarCategorias();
      render();
      return;
    }
    if (e.target.closest('[data-cm-col-itens]')) { fecharCardMenu(); abrirColItensDlg(c.id); return; }
    if (e.target.closest('[data-cm-col-editar]')) { fecharCardMenu(); abrirColDlg(c.id); return; }
    if (e.target.closest('[data-cm-col-reordenar]')) {
      fecharCardMenu();
      const estavaAqui = st.cat === 'colecoes' && colUI.aberta === c.id;
      st.cat = 'colecoes';
      if (estavaAqui) colUI.reordenar = !colUI.reordenar;
      else Object.assign(colUI, {aberta: c.id, filtro: 'todas', ord: 'manual', q: '', reordenar: true, listaReordenar: false});
      montarCategorias();
      render();
      return;
    }
    if (e.target.closest('[data-cm-col-excluir]')) {
      fecharCardMenu();
      if (confirm(`Excluir a coleção “${c.nome}”? As mídias continuam no catálogo.`)) {
        colecoes = colecoes.filter(x => x.id !== c.id);
        gravarJSON(COLECOES_KEY, colecoes);
        if (colUI.aberta === c.id) Object.assign(colUI, {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaReordenar: false});
        render();
        toast('Coleção excluída.');
      }
    }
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
  if (e.target.closest('[data-cm-concluir]')) {
    fecharCardMenu();
    concluirHoje(key);
    return;
  }
  if (e.target.closest('[data-cm-rem-col]')) {
    const c = st.cat === 'colecoes' && colUI.aberta ? colecoes.find(x => x.id === colUI.aberta) : null;
    fecharCardMenu();
    if (c) {
      c.itens = (c.itens || []).filter(k => k !== key);
      gravarJSON(COLECOES_KEY, colecoes);
      render();
      feedbackUI('tap');
      toast(`Removida de “${c.nome}”.`);
    }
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
      if (modalKey === key && document.getElementById('modal')?.open) preencherSheet(key);
      fecharCardMenu();
      feedbackUI('tap');
      toast(adicionou ? `Tag #${tag} adicionada.` : `Tag #${tag} removida.`);
    }
    return;
  }
  if (e.target.closest('[data-cm-editar]')) {
    fecharCardMenu();
    modalKey = key;
    abrir(key);
    abrirForm(key);
    return;
  }
  if (e.target.closest('[data-cm-abrir]')) {
    fecharCardMenu();
    abrir(key);
    return;
  }
  if (e.target.closest('[data-cm-desk-play]')) {
    fecharCardMenu();
    if (typeof hubDesktopLancar === 'function') hubDesktopLancar(key);
    return;
  }
  if (e.target.closest('[data-cm-desk-stop]')) {
    fecharCardMenu();
    if (typeof hubDesktopPararRastreio === 'function') hubDesktopPararRastreio();
    return;
  }
  if (e.target.closest('[data-cm-desk-folder]')) {
    fecharCardMenu();
    if (typeof hubDesktopAbrirPasta === 'function') hubDesktopAbrirPasta(key);
    return;
  }
  if (e.target.closest('[data-cm-desk-cfg]')) {
    fecharCardMenu();
    if (typeof hubDesktopAbrirConfigJogo === 'function') hubDesktopAbrirConfigJogo(key);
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
  const colEl = target.closest('#grid .col-card[data-col]');
  if (colEl) return {tipo: 'col', id: colEl.dataset.col};
  if (st.cat === 'colecoes' && colUI.aberta && target.closest('#grid .col-stats')) {
    return {tipo: 'col', id: colUI.aberta};
  }
  return null;
}
function abrirMenuPorAlvo(alvo, clientX, clientY){
  if (!alvo) return;
  if (alvo.tipo === 'midia') abrirCardMenu(alvo.id, clientX, clientY);
  else if (alvo.tipo === 'conq') abrirConqCardMenu(alvo.id, clientX, clientY);
  else if (alvo.tipo === 'col') abrirColCardMenu(alvo.id, clientX, clientY);
}
const gridEl = document.getElementById('grid');
gridEl.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || e.target.closest('[data-card-col]')) return;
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
document.addEventListener('keydown', e => { if (e.key === 'Escape' && cardMenuKey) fecharCardMenu(); });
window.addEventListener('scroll', () => { if (cardMenuKey) fecharCardMenu(); }, {passive: true});
window.addEventListener('resize', () => { if (cardMenuKey) fecharCardMenu(); });
gridEl.addEventListener('click', e => {
  const elEmptyNovo = e.target.closest('[data-empty-novo]');
  if (elEmptyNovo) { abrirNovo(); return; }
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
  const cb = e.target.closest('[data-card-col]');
  if (cb) { limparCardPeek(); e.stopPropagation(); abrirMidiaColDlg(cb.dataset.cardCol); return; }
  if (Date.now() < cardPeekSuppressClick) { e.preventDefault(); e.stopPropagation(); return; }
  limparCardPeek();
  if (st.cat === 'social' && socialClique(e)) return;
  if (st.cat === 'conquistas' && typeof conquistasClique === 'function' && conquistasClique(e)) return;
  if (st.cat === 'colecoes' && colecoesClique(e)) return;
  if (st.cat === 'concluidas' && conclClique(e)) return;
  if (st.sel) { const o2 = e.target.closest('[data-key]'); if (o2) alternarSel(o2.dataset.key); return; }
  const o = e.target.closest('[data-key]');
  if (o) abrir(o.dataset.key, o.querySelector('.cover') || o.closest('.card'));
});

