/* ---------- Trove extras (visual, mobile, catálogo, stats e QoL) ---------- */

/* 1. Ambient glow sutil atrás do modal de detalhes */
function atualizarAmbientGlow(url){
  const el = document.getElementById('ambientGlow');
  if (!el) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!url || reduced) {
    el.classList.remove('is-on');
    el.style.backgroundImage = '';
    return;
  }
  const safe = String(url).replace(/["'()\\]/g, '');
  el.style.backgroundImage = `url("${safe}")`;
  el.classList.add('is-on');
}

/* 2. Favicon SVG dinâmico conforme tema ativo */
function atualizarFaviconDinamico(){
  if (typeof document === 'undefined' || !document.head) return;
  const tema = document.documentElement.dataset.tema || (typeof prefs !== 'undefined' && prefs.tema) || 'oled';
  const bg = tema === 'paper' ? '#f4f3ef' : (tema === 'graphite' ? '#16181d' : '#050507');
  const fg = tema === 'paper' ? '#111114' : '#f4f4f6';
  const brd = tema === 'paper' ? '#11111426' : '#ffffff26';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}" stroke="${brd}" stroke-width="2"/><path d="M18 20h28v7H35.5v20h-7V27H18z" fill="${fg}"/><circle cx="48" cy="46" r="4.5" fill="${fg}" opacity=".65"/></svg>`;
  const href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  let link = document.querySelector('link[data-dyn-favicon]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.dataset.dynFavicon = '1';
    document.head.appendChild(link);
  }
  link.href = href;
}

/* 3. Histórico / botão voltar fecha modais abertos */
let _histDepth = 0;
let _histIgnorarPop = false;
function registrarModalNoHistorico(dlg){
  if (!dlg || !window.history || typeof window.history.pushState !== 'function') return;
  if (dlg.dataset.histPushed === '1') return;
  try {
    window.history.pushState({troveModal: dlg.id || 'modal', idx: ++_histDepth}, '');
    dlg.dataset.histPushed = '1';
  } catch {}
}
function onDialogoFechouHist(dlg){
  if (!dlg || dlg.dataset.histPushed !== '1') return;
  delete dlg.dataset.histPushed;
  if (_histIgnorarPop) return;
  if (window.history.state && window.history.state.troveModal === (dlg.id || 'modal')) {
    _histIgnorarPop = true;
    try { window.history.back(); } catch {}
    setTimeout(() => { _histIgnorarPop = false; }, 120);
  }
}
function iniciarHistoricoModais(){
  window.addEventListener('popstate', () => {
    if (_histIgnorarPop) return;
    const abertos = [...document.querySelectorAll('dialog[open]')];
    if (!abertos.length) return;
    const topo = abertos[abertos.length - 1];
    _histIgnorarPop = true;
    delete topo.dataset.histPushed;
    if (typeof fecharDialogo === 'function') fecharDialogo(topo);
    else topo.close();
    setTimeout(() => { _histIgnorarPop = false; }, 180);
  });
}

/* 4. Pull-to-refresh em Conquistas */
function iniciarPullToRefresh(){
  const ind = document.getElementById('ptrInd');
  if (!ind) return;
  let startY = 0, pull = 0, ativo = false, rodando = false;
  document.addEventListener('touchstart', e => {
    if (rodando || st.cat !== 'conquistas' || window.scrollY > 2) return;
    if (document.querySelector('dialog[open]')) return;
    startY = e.touches[0].clientY;
    pull = 0;
    ativo = true;
  }, {passive: true});
  document.addEventListener('touchmove', e => {
    if (!ativo || rodando) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) { pull = 0; ind.hidden = true; return; }
    if (window.scrollY > 2) { ativo = false; ind.hidden = true; return; }
    pull = Math.min(110, dy);
    if (pull > 14) {
      ind.hidden = false;
      ind.textContent = pull > 72 ? 'Solte para sincronizar conquistas' : 'Puxe para sincronizar…';
      ind.classList.toggle('is-ready', pull > 72);
      ind.style.transform = `translate(-50%, ${Math.round(pull * 0.55)}px)`;
    }
  }, {passive: true});
  const finalizar = async () => {
    if (!ativo) return;
    ativo = false;
    ind.classList.remove('is-ready');
    ind.style.transform = '';
    if (pull > 72 && !rodando && typeof sincronizarConquistasTudo === 'function') {
      rodando = true;
      ind.hidden = false;
      ind.textContent = 'Sincronizando…';
      try { await sincronizarConquistasTudo(); } catch {}
      rodando = false;
    }
    ind.hidden = true;
    pull = 0;
  };
  document.addEventListener('touchend', finalizar, {passive: true});
  document.addEventListener('touchcancel', finalizar, {passive: true});
}

/* 6. Lightbox fullscreen com zoom (wheel, pinch, double-tap, pan) */
function abrirLightbox(url, titulo){
  const dlg = document.getElementById('imgLightbox');
  const wrap = document.getElementById('lb-wrap');
  if (!dlg || !wrap || !url) return;
  let scale = 1, tx = 0, ty = 0;
  wrap.innerHTML = `
    <div class="lb-bar">
      <span class="lb-tit">${esc(titulo || 'Imagem')}</span>
      <div class="lb-acts">
        <button type="button" class="det-hero-btn" data-lb-zoom="-0.5" aria-label="Reduzir zoom">−</button>
        <span class="lb-pct" id="lb-pct">100%</span>
        <button type="button" class="det-hero-btn" data-lb-zoom="0.5" aria-label="Aumentar zoom">+</button>
        <button type="button" class="det-hero-btn" data-lb-reset aria-label="Resetar zoom">1:1</button>
        <button type="button" class="x" data-lb-close aria-label="Fechar">✕</button>
      </div>
    </div>
    <div class="lb-stage" id="lb-stage">
      <img src="${esc(url)}" alt="${esc(titulo || '')}" class="lb-img" id="lb-img" referrerpolicy="no-referrer" draggable="false">
    </div>`;
  const img = document.getElementById('lb-img');
  const stage = document.getElementById('lb-stage');
  const pctEl = document.getElementById('lb-pct');
  const aplicar = () => {
    scale = Math.max(1, Math.min(4, scale));
    if (scale <= 1.01) { scale = 1; tx = 0; ty = 0; }
    img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    if (pctEl) pctEl.textContent = `${Math.round(scale * 100)}%`;
  };
  wrap.querySelectorAll('[data-lb-zoom]').forEach(b => b.addEventListener('click', () => { scale += Number(b.dataset.lbZoom); aplicar(); }));
  wrap.querySelector('[data-lb-reset]')?.addEventListener('click', () => { scale = 1; tx = 0; ty = 0; aplicar(); });
  wrap.querySelector('[data-lb-close]')?.addEventListener('click', () => fecharDialogo(dlg));
  stage.addEventListener('click', e => { if (e.target === stage) fecharDialogo(dlg); });
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    scale += e.deltaY < 0 ? 0.25 : -0.25;
    aplicar();
  }, {passive: false});
  img.addEventListener('dblclick', () => { scale = scale > 1 ? 1 : 2.2; if (scale === 1) { tx = 0; ty = 0; } aplicar(); });
  let drag = null, pinchDist0 = 0, pinchScale0 = 1;
  stage.addEventListener('pointerdown', e => {
    if (scale <= 1 || e.button !== 0) return;
    drag = {x: e.clientX - tx, y: e.clientY - ty, pid: e.pointerId};
    try { stage.setPointerCapture(e.pointerId); } catch {}
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    tx = e.clientX - drag.x;
    ty = e.clientY - drag.y;
    aplicar();
  });
  const endDrag = () => { drag = null; };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchDist0 = Math.hypot(dx, dy);
      pinchScale0 = scale;
    }
  }, {passive: true});
  stage.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && pinchDist0 > 10) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      scale = pinchScale0 * (Math.hypot(dx, dy) / pinchDist0);
      aplicar();
    }
  }, {passive: false});
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
}

/* 7. Listas / Coleções personalizadas */
const colUI = { ativaId: null, q: '', ord: 'nome' };
window.colUI = colUI;
function garantirColecoes(){
  if (!Array.isArray(colecoes)) colecoes = [];
  return colecoes;
}
function statsColecao(c){
  const itens = (Array.isArray(c.itens) ? c.itens : []).map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
  const concl = itens.filter(x => grupo(x) === 'concluido').length;
  const notas = itens.map(x => x.n).filter(n => n != null);
  const media = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length) : null;
  const pct = itens.length ? Math.round((concl / itens.length) * 100) : 0;
  return {itens, concl, pct, media};
}
function renderColecoesView(){
  const grid = document.getElementById('grid');
  if (!grid) return;
  const cols = garantirColecoes();

  /* Modo detalhe de uma lista selecionada */
  if (colUI.ativaId) {
    const col = cols.find(x => x.id === colUI.ativaId);
    if (!col) {
      colUI.ativaId = null;
    } else {
      const {itens, concl, pct, media} = statsColecao(col);
      const mediaTxt = media != null ? ` · ★ ${media.toFixed(1).replace('.', ',')}` : '';
      const cardsHtml = itens.length
        ? `<div class="grid col-det-grid">${itens.map(it =>
            `<div class="col-grid-item">${card(it)}<button type="button" class="col-grid-rm" data-col-rm-item="${esc(col.id)}|${esc(it.key)}" title="Remover de ${esc(col.nome)}" aria-label="Remover ${esc(it.t)} de ${esc(col.nome)}">✕</button></div>`
          ).join('')}</div>`
        : '<div class="empty glass"><b>Lista vazia</b>Use “Adicionar a lista…” no menu de qualquer mídia para preencher esta coleção.</div>';
      grid.innerHTML = `<div class="cols-view">
        <div class="col-det-head glass">
          <div class="col-det-top">
            <button type="button" class="btn det-mini-btn col-back-btn" data-col-voltar>← Todas as listas</button>
            <div class="col-det-acts">
              <button type="button" class="btn det-mini-btn" data-col-edit="${esc(col.id)}">Editar</button>
              <button type="button" class="link det-row-rm" data-col-del="${esc(col.id)}">Excluir</button>
            </div>
          </div>
          <div class="col-det-info">
            <h3>${esc(col.nome || 'Lista sem nome')} <span class="acc-count">${itens.length}</span></h3>
            ${col.desc ? `<p class="col-desc">${esc(col.desc)}</p>` : ''}
            <div class="col-prog-wrap">
              <div class="col-prog-bar"><i style="width:${pct}%"></i></div>
              <span class="col-prog-txt">${concl}/${itens.length} concluída${concl === 1 ? '' : 's'} (${pct}%)${esc(mediaTxt)}</span>
            </div>
          </div>
        </div>
        ${cardsHtml}
      </div>`;
      prepararFadeCapas(grid);
      grid.querySelector('[data-col-voltar]')?.addEventListener('click', () => {
        colUI.ativaId = null;
        renderColecoesView();
        renderStats();
      });
      grid.querySelector('[data-col-edit]')?.addEventListener('click', e => {
        abrirColecaoDlg(e.currentTarget.dataset.colEdit);
      });
      grid.querySelector('[data-col-del]')?.addEventListener('click', e => {
        const id = e.currentTarget.dataset.colDel;
        const alvo = cols.find(x => x.id === id);
        if (!alvo || !confirm(`Excluir a lista “${alvo.nome}”?`)) return;
        colecoes = cols.filter(x => x.id !== id);
        colUI.ativaId = null;
        gravarJSON(COLECOES_KEY, colecoes);
        render();
        toast(`Lista “${alvo.nome}” excluída.`);
      });
      grid.querySelectorAll('[data-col-rm-item]').forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const [cid, ...rest] = b.dataset.colRmItem.split('|');
        const ik = rest.join('|');
        const alvo = cols.find(x => x.id === cid);
        if (!alvo) return;
        alvo.itens = (alvo.itens || []).filter(k => k !== ik);
        gravarJSON(COLECOES_KEY, colecoes);
        renderColecoesView();
        renderStats();
      }));
      return;
    }
  }

  /* Modo galeria de listas (cards uniformes com faixa de capas) */
  const termo = (colUI.q || '').trim();
  const filtradas = cols.filter(c => {
    if (!termo) return true;
    if (casaTexto(c.nome || '', termo) || casaTexto(c.desc || '', termo)) return true;
    return (Array.isArray(c.itens) ? c.itens : []).some(k => {
      const it = ITEMS.find(x => x.key === k);
      return it && casaTexto(it.t || '', termo);
    });
  }).map(c => ({c, s: statsColecao(c)}));

  filtradas.sort((a, b) => {
    if (colUI.ord === 'qtd') return (b.s.itens.length - a.s.itens.length) || cmpOrd(a.c.nome || '', b.c.nome || '');
    if (colUI.ord === 'pct') return (b.s.pct - a.s.pct) || (b.s.itens.length - a.s.itens.length) || cmpOrd(a.c.nome || '', b.c.nome || '');
    return cmpOrd(a.c.nome || '', b.c.nome || '');
  });

  const cards = filtradas.map(({c, s}) => {
    const capasPrev = s.itens.map(it => capaDe(it)).filter(Boolean).slice(0, 4);
    const extra = Math.max(0, s.itens.length - 4);
    const mediaTxt = s.media != null ? `★ ${s.media.toFixed(1).replace('.', ',')}` : '';
    const stripHtml = capasPrev.length
      ? `<div class="col-strip" style="--cols:${capasPrev.length}">${capasPrev.map(u => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`).join('')}${extra > 0 ? `<span class="col-strip-more">+${extra}</span>` : ''}</div>`
      : `<div class="col-strip is-empty"><span>${esc((c.nome || 'L').charAt(0).toUpperCase())}</span></div>`;
    return `<article class="col-card" data-col-open="${esc(c.id)}" role="button" tabindex="0" aria-label="Abrir lista ${esc(c.nome || 'sem nome')}">
      ${stripHtml}
      <div class="col-card-body">
        <div class="col-card-title-row">
          <h3>${esc(c.nome || 'Lista sem nome')}</h3>
          <button type="button" class="col-edit-ico" data-col-edit="${esc(c.id)}" title="Editar lista" aria-label="Editar ${esc(c.nome || 'lista')}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></button>
        </div>
        <div class="col-prog-bar" aria-hidden="true"><i style="width:${s.pct}%"></i></div>
        <div class="col-meta-row">
          <span>${s.itens.length} ${s.itens.length === 1 ? 'mídia' : 'mídias'} · ${s.concl} concl.</span>
          ${mediaTxt ? `<span class="col-avg">${esc(mediaTxt)}</span>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');

  grid.innerHTML = `<div class="cols-view">
    <div class="cols-top">
      <div class="cols-controls">
        <input id="colBusca" class="field col-busca" type="search" placeholder="Filtrar listas ou títulos…" value="${esc(colUI.q || '')}" autocomplete="off">
        <select id="colOrd" class="field col-ord" aria-label="Ordenar listas">
          <option value="nome"${colUI.ord === 'nome' ? ' selected' : ''}>A–Z</option>
          <option value="qtd"${colUI.ord === 'qtd' ? ' selected' : ''}>Mais mídias</option>
          <option value="pct"${colUI.ord === 'pct' ? ' selected' : ''}>Maior conclusão</option>
        </select>
      </div>
      <button type="button" class="btn primary col-nova-btn" data-col-nova>+ Nova lista</button>
    </div>
    ${filtradas.length ? `<div class="cols-grid">${cards}</div>` : `<div class="empty glass"><b>${cols.length ? 'Nenhuma lista encontrada' : 'Nenhuma lista criada'}</b>${cols.length ? 'Tente outro termo na busca acima.' : 'Crie sua primeira lista personalizada para agrupar jogos, filmes, séries ou livros.'}</div>`}
  </div>`;

  const inp = document.getElementById('colBusca');
  if (inp) {
    let t = 0;
    inp.addEventListener('input', () => {
      colUI.q = inp.value;
      clearTimeout(t);
      t = setTimeout(() => {
        const pos = inp.selectionStart;
        renderColecoesView();
        const novo = document.getElementById('colBusca');
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch {} }
      }, 90);
    });
  }
  document.getElementById('colOrd')?.addEventListener('change', e => {
    colUI.ord = e.target.value;
    renderColecoesView();
  });
  grid.querySelector('[data-col-nova]')?.addEventListener('click', () => abrirColecaoDlg(null));
  grid.querySelectorAll('[data-col-edit]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    abrirColecaoDlg(b.dataset.colEdit);
  }));
  grid.querySelectorAll('[data-col-open]').forEach(cardEl => {
    const abrirCol = () => {
      colUI.ativaId = cardEl.dataset.colOpen;
      renderColecoesView();
      renderStats();
      window.scrollTo({top: 0, behavior: 'smooth'});
    };
    cardEl.addEventListener('click', abrirCol);
    cardEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirCol(); }
    });
  });
}
function abrirColecaoDlg(id){
  const dlg = document.getElementById('colDlg');
  const box = document.getElementById('col-sheet');
  if (!dlg || !box) return;
  const cols = garantirColecoes();
  const atualC = id ? cols.find(x => x.id === id) : null;
  box.innerHTML = `<div class="head">
      <h2 id="col-dlg-tit">${atualC ? 'Editar lista' : 'Nova lista'}</h2>
      <button class="x" type="button" data-col-fechar aria-label="Fechar">✕</button>
    </div>
    <form id="colForm" class="extras-form">
      <label>Nome da lista<input id="col-nome" class="field" type="text" maxlength="60" required placeholder="Ex.: Maratona de Sci-Fi" value="${esc(atualC?.nome || '')}"></label>
      <label>Descrição (opcional)<textarea id="col-desc" class="field" rows="3" maxlength="200" placeholder="Sobre o que é esta lista…">${esc(atualC?.desc || '')}</textarea></label>
      <div class="keys-actions form-foot">
        <button class="link" type="button" data-col-fechar>Cancelar</button>
        <div class="group"><button class="btn primary" type="submit">${atualC ? 'Salvar' : 'Criar lista'}</button></div>
      </div>
    </form>`;
  box.querySelectorAll('[data-col-fechar]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
  document.getElementById('colForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const nome = (document.getElementById('col-nome')?.value || '').trim();
    const desc = (document.getElementById('col-desc')?.value || '').trim();
    if (!nome) return;
    if (atualC) {
      atualC.nome = nome;
      atualC.desc = desc;
    } else {
      cols.push({id: 'col_' + Date.now().toString(36), nome, desc, itens: []});
    }
    gravarJSON(COLECOES_KEY, cols);
    fecharDialogo(dlg);
    render();
    toast(atualC ? 'Lista atualizada.' : `Lista “${nome}” criada.`);
  });
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
  document.getElementById('col-nome')?.focus();
}
function abrirPickerColecoes(itemKey){
  const dlg = document.getElementById('colDlg');
  const box = document.getElementById('col-sheet');
  const it = ITEMS.find(x => x.key === itemKey);
  if (!dlg || !box || !it) return;
  const cols = garantirColecoes();
  box.innerHTML = `<div class="head">
      <div><h2 id="col-dlg-tit">Listas</h2><p class="duelo-sub">${esc(it.t)}</p></div>
      <button class="x" type="button" data-col-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="col-picker-list">${cols.length ? cols.map(c => {
      const tem = Array.isArray(c.itens) && c.itens.includes(itemKey);
      return `<label class="col-pick-row"><input type="checkbox" data-col-toggle="${esc(c.id)}"${tem ? ' checked' : ''}><span><b>${esc(c.nome)}</b><small>${(c.itens || []).length} item(ns)</small></span></label>`;
    }).join('') : '<p class="det-empty-sub">Você ainda não tem listas. Crie uma abaixo.</p>'}</div>
    <form id="colQuickForm" class="col-quick-form">
      <input id="col-quick-nome" class="field" type="text" maxlength="60" placeholder="Criar nova lista e adicionar…">
      <button type="submit" class="btn primary">+ Criar</button>
    </form>
    <div class="keys-actions form-foot" style="margin-top:12px">
      <span></span><button class="btn" type="button" data-col-fechar>Concluir</button>
    </div>`;
  box.querySelectorAll('[data-col-fechar]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
  box.querySelectorAll('[data-col-toggle]').forEach(chk => chk.addEventListener('change', () => {
    const col = cols.find(x => x.id === chk.dataset.colToggle);
    if (!col) return;
    if (!Array.isArray(col.itens)) col.itens = [];
    if (chk.checked) { if (!col.itens.includes(itemKey)) col.itens.push(itemKey); }
    else col.itens = col.itens.filter(k => k !== itemKey);
    gravarJSON(COLECOES_KEY, cols);
    const sm = chk.closest('.col-pick-row')?.querySelector('small');
    if (sm) sm.textContent = `${col.itens.length} item(ns)`;
    if (st.cat === 'colecoes') render();
  }));
  document.getElementById('colQuickForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const nome = (document.getElementById('col-quick-nome')?.value || '').trim();
    if (!nome) return;
    cols.push({id: 'col_' + Date.now().toString(36), nome, desc: '', itens: [itemKey]});
    gravarJSON(COLECOES_KEY, cols);
    toast(`Adicionado em “${nome}”.`);
    abrirPickerColecoes(itemKey);
    if (st.cat === 'colecoes') render();
  });
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
}

/* 9. Presets de filtros salvos */
function filtroAtualAtivo(){
  return !!(st.grp !== 'todos' || st.tipo !== 'todos' || st.q || st.tag || st.onde || st.notaFiltro || st.ord !== 'titulo' || st.dir !== 'asc');
}
function renderPresetsBar(ocultar){
  const bar = document.getElementById('presetsBar');
  if (!bar) return;
  if (ocultar) { bar.hidden = true; bar.innerHTML = ''; return; }
  if (!perfil || typeof perfil !== 'object') perfil = {};
  const list = Array.isArray(perfil.presets) ? perfil.presets : [];
  const ativo = filtroAtualAtivo();
  if (!list.length && !ativo) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  bar.innerHTML = list.map(p => `<span class="preset-chip"><button type="button" class="preset-apply" data-preset-apply="${esc(p.id)}">${esc(p.nome)}</button><button type="button" class="preset-rm" data-preset-rm="${esc(p.id)}" aria-label="Remover filtro salvo">✕</button></span>`).join('')
    + (ativo ? '<button type="button" class="preset-save" data-preset-save>+ Salvar filtro</button>' : '');
  bar.querySelectorAll('[data-preset-apply]').forEach(b => b.addEventListener('click', () => {
    const p = list.find(x => x.id === b.dataset.presetApply);
    if (!p) return;
    if (p.cat && p.cat !== st.cat) aplicarVistaCat(p.cat);
    st.grp = p.grp || 'todos';
    st.tipo = p.tipo || 'todos';
    st.ord = p.ord || 'titulo';
    st.dir = p.dir || 'asc';
    st.q = p.q || '';
    st.tag = p.tag || '';
    st.onde = p.onde || '';
    st.notaFiltro = p.notaFiltro || '';
    if (typeof sincronizarCamposToolbar === 'function') sincronizarCamposToolbar();
    render();
    toast(`Preset “${p.nome}” aplicado.`);
  }));
  bar.querySelectorAll('[data-preset-rm]').forEach(b => b.addEventListener('click', () => {
    perfil.presets = list.filter(x => x.id !== b.dataset.presetRm);
    gravarJSON(PERFIL_KEY, perfil);
    renderPresetsBar(false);
  }));
  bar.querySelector('[data-preset-save]')?.addEventListener('click', () => {
    const sugestao = [st.grp !== 'todos' ? st.grp : '', st.tag ? '#' + st.tag : '', st.q || ''].filter(Boolean).join(' ') || 'Meu filtro';
    const nome = prompt('Nome para este filtro salvo:', sugestao);
    if (!nome || !nome.trim()) return;
    if (!Array.isArray(perfil.presets)) perfil.presets = [];
    perfil.presets.push({
      id: 'pr_' + Date.now().toString(36),
      nome: nome.trim().slice(0, 32),
      cat: st.cat, grp: st.grp, tipo: st.tipo, ord: st.ord, dir: st.dir,
      q: st.q, tag: st.tag, onde: st.onde, notaFiltro: st.notaFiltro
    });
    gravarJSON(PERFIL_KEY, perfil);
    renderPresetsBar(false);
    toast('Filtro salvo!');
  });
}

/* 10. Mesclar duplicados na Saúde */
function abrirMergeDlg(keys){
  const dlg = document.getElementById('mergeDlg');
  const box = document.getElementById('merge-sheet');
  const itens = (keys || []).map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
  if (!dlg || !box || itens.length < 2) return;
  let primKey = itens[0].key;
  const renderMerge = () => {
    box.innerHTML = `<div class="head">
        <div><h2 id="merge-tit">Mesclar duplicados</h2><p class="duelo-sub">Escolha qual registro manter como principal. Tags, notas e episódios serão combinados.</p></div>
        <button class="x" type="button" data-merge-fechar aria-label="Fechar">✕</button>
      </div>
      <div class="merge-list">${itens.map(it => {
        const cp = capaDe(it);
        return `<label class="merge-opt${it.key === primKey ? ' is-sel' : ''}">
          <input type="radio" name="mergePrim" value="${esc(it.key)}"${it.key === primKey ? ' checked' : ''}>
          ${cp ? `<img src="${esc(cp)}" alt="" referrerpolicy="no-referrer">` : `<span class="col-item-ph">${esc(it.t.charAt(0).toUpperCase())}</span>`}
          <span class="merge-info"><b>${esc(it.t)}</b><small>${esc(atual(it))}${it.n != null ? ` · ★ ${fmtNota(it.n)}` : ''}${it.k ? ` · ${esc(fmtData(it.k))}` : ''} · ${(it.tags || []).length} tag(s)</small></span>
        </label>`;
      }).join('')}</div>
      <div class="keys-actions form-foot">
        <button type="button" class="link" data-merge-fechar>Cancelar</button>
        <div class="group"><button type="button" class="btn primary" data-merge-ok>Mesclar e remover cópia(s)</button></div>
      </div>`;
    box.querySelectorAll('[data-merge-fechar]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
    box.querySelectorAll('input[name="mergePrim"]').forEach(r => r.addEventListener('change', () => { primKey = r.value; renderMerge(); }));
    box.querySelector('[data-merge-ok]')?.addEventListener('click', () => {
      const prim = itens.find(x => x.key === primKey) || itens[0];
      const outros = itens.filter(x => x.key !== prim.key);
      const snapEds = {};
      itens.forEach(x => { snapEds[x.key] = Object.prototype.hasOwnProperty.call(edicoes, x.key) ? JSON.parse(JSON.stringify(edicoes[x.key])) : undefined; });
      const snapNovos = JSON.parse(JSON.stringify(novos));
      const tags = [...new Set(itens.flatMap(x => x.tags || []))];
      const notas = itens.map(x => (x.notas || '').trim()).filter(Boolean).join('\n\n---\n\n') || null;
      const rejogadas = itens.flatMap(x => Array.isArray(x.rejogadas) ? x.rejogadas : []);
      const diario = itens.flatMap(x => Array.isArray(x.diario) ? x.diario : []);
      const epsVistos = {};
      itens.forEach(x => {
        if (x.epsVistos && typeof x.epsVistos === 'object') {
          Object.entries(x.epsVistos).forEach(([t, m]) => {
            if (!epsVistos[t]) epsVistos[t] = {};
            Object.assign(epsVistos[t], m);
          });
        }
      });
      const conqIds = [...new Set(itens.flatMap(x => typeof idsConquistaDe === 'function' ? idsConquistaDe(x) : (x.steamId ? [x.steamId] : [])))];
      const merged = {
        ...(edicoes[prim.key] || {}),
        tags, notas,
        capa: prim.capa || outros.find(x => x.capa)?.capa || null,
        fundo: prim.fundo || outros.find(x => x.fundo)?.fundo || null,
        n: prim.n != null ? prim.n : (outros.find(x => x.n != null)?.n ?? null),
        l: prim.l || outros.find(x => x.l)?.l || null,
        ini: prim.ini || outros.find(x => x.ini)?.ini || null,
        k: prim.k || outros.find(x => x.k)?.k || null,
        horasEst: prim.horasEst ?? outros.find(x => x.horasEst != null)?.horasEst ?? null,
        preco: prim.preco ?? outros.find(x => x.preco != null)?.preco ?? null,
        origemCompra: prim.origemCompra || outros.find(x => x.origemCompra)?.origemCompra || null,
        rejogadas: rejogadas.length ? rejogadas : null,
        diario: diario.length ? diario : null,
        epsVistos: Object.keys(epsVistos).length ? epsVistos : null,
        ultimaInteracao: Date.now(),
        ...(typeof patchIdsConquista === 'function' ? patchIdsConquista(conqIds, prim.conqPrio || null) : {})
      };
      edicoes[prim.key] = merged;
      outros.forEach(o => {
        novos = novos.filter(n => n.key !== o.key);
        edicoes[o.key] = {removido: true, removidoEm: Date.now()};
      });
      gravarJSON(NOVOS_KEY, novos);
      gravarEdicoes();
      recarregarItens();
      fecharDialogo(dlg);
      render();
      toast(`Mesclado em “${prim.t}”.`, {
        onUndo: () => {
          novos = snapNovos;
          gravarJSON(NOVOS_KEY, novos);
          Object.entries(snapEds).forEach(([k, v]) => {
            if (v === undefined) delete edicoes[k];
            else edicoes[k] = v;
          });
          gravarEdicoes(); recarregarItens(); render();
          toast('Mesclagem desfeita.');
        }
      });
    });
  };
  renderMerge();
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
}

/* 11. Gerador de Wrapped PNG (1080x1350) */
async function gerarWrappedPNG(ano){
  const yr = String(ano || new Date().getFullYear());
  const res = typeof resumoAno === 'function' ? resumoAno(yr) : null;
  if (!res || !res.total) return toast(`Sem concluídas com data em ${yr} para gerar o Wrapped.`);
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  // Fundo Obsidian & Chalk
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#09090d');
  bg.addColorStop(1, '#121319');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.font = '600 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('TROVE  ·  WRAPPED', 96, 130);
  ctx.fillStyle = '#f4f4f6';
  ctx.font = '800 132px system-ui, -apple-system, sans-serif';
  ctx.fillText(yr, 92, 268);

  // KPIs
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.fillRect(92, 330, W - 184, 210);
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.strokeRect(92, 330, W - 184, 210);
  const kpis = [
    [String(res.total), 'CONCLUÍDAS'],
    [res.media === '—' ? '—' : `★ ${res.media}`, 'NOTA MÉDIA'],
    [String(res.notas10 + res.platinados), 'DESTAQUES']
  ];
  kpis.forEach(([val, lbl], idx) => {
    const x = 136 + idx * 290;
    ctx.fillStyle = '#f4f4f6';
    ctx.font = '700 66px system-ui, -apple-system, sans-serif';
    ctx.fillText(val, x, 438);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(lbl, x, 484);
  });

  // Breakdown
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '500 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Jogos: ${res.porCat.jogo}   ·   Audiovisual: ${res.porCat.audiovisual}   ·   Leitura: ${res.porCat.livro}`, 96, 616);

  // Sparkline mensal
  const sx0 = 96, sw = W - 192, sy0 = 670, sh = 170;
  const maxM = Math.max(1, ...res.meses);
  const bw = (sw / 12) - 10;
  res.meses.forEach((v, idx) => {
    const h = Math.max(8, Math.round((v / maxM) * (sh - 34)));
    const bx = sx0 + idx * (sw / 12);
    ctx.fillStyle = v > 0 ? '#f4f4f6' : 'rgba(255,255,255,0.12)';
    ctx.fillRect(bx, sy0 + sh - 28 - h, bw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '500 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(['J','F','M','A','M','J','J','A','S','O','N','D'][idx], bx + bw / 2 - 6, sy0 + sh);
  });

  // Top 3
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('DESTAQUES DO ANO', 96, 930);
  res.top3.slice(0, 3).forEach((it, idx) => {
    const y = 995 + idx * 82;
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '700 32px system-ui, -apple-system, sans-serif';
    ctx.fillText(`#${idx + 1}`, 96, y);
    ctx.fillStyle = '#f4f4f6';
    ctx.font = '600 34px system-ui, -apple-system, sans-serif';
    const nome = String(it.t || '').length > 34 ? String(it.t).slice(0, 33) + '…' : String(it.t || '');
    ctx.fillText(nome, 166, y);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(`★ ${fmtNota(it.n)}`, W - 190, y);
  });

  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Gerado no Trove', 96, H - 86);

  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  if (!blob) return toast('Não foi possível gerar a imagem.');
  const nomeArq = `trove-wrapped-${yr}.png`;
  const file = typeof File === 'function' ? new File([blob], nomeArq, {type: 'image/png'}) : null;
  if (file && navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: `Trove Wrapped ${yr}`}); return; } catch {}
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nomeArq;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  toast(`Wrapped ${yr} baixado em PNG!`);
}

/* 12. Metas anuais */
function abrirMetasDlg(ano){
  const dlg = document.getElementById('metasDlg');
  const box = document.getElementById('metas-sheet');
  if (!dlg || !box) return;
  const yr = String(ano || new Date().getFullYear());
  if (!perfil || typeof perfil !== 'object') perfil = {};
  if (!perfil.metas || typeof perfil.metas !== 'object') perfil.metas = {};
  const m = perfil.metas[yr] || {jogo: '', audiovisual: '', livro: ''};
  box.innerHTML = `<div class="head">
      <div><h2 id="metas-tit">Metas de ${esc(yr)}</h2><p class="duelo-sub">Defina quantas mídias pretende concluir no ano (deixe vazio para ocultar).</p></div>
      <button class="x" type="button" data-metas-fechar aria-label="Fechar">✕</button>
    </div>
    <form id="metasForm" class="extras-form">
      <label>Jogos<input id="meta-jogo" class="field" type="number" min="0" max="999" value="${esc(m.jogo || '')}" placeholder="Ex.: 12"></label>
      <label>Audiovisual (filmes, séries, animes)<input id="meta-av" class="field" type="number" min="0" max="999" value="${esc(m.audiovisual || '')}" placeholder="Ex.: 24"></label>
      <label>Leitura (livros, mangás, HQs)<input id="meta-livro" class="field" type="number" min="0" max="999" value="${esc(m.livro || '')}" placeholder="Ex.: 10"></label>
      <div class="keys-actions form-foot">
        <button class="link" type="button" data-metas-fechar>Cancelar</button>
        <div class="group"><button class="btn primary" type="submit">Salvar metas</button></div>
      </div>
    </form>`;
  box.querySelectorAll('[data-metas-fechar]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
  document.getElementById('metasForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const jogo = Number(document.getElementById('meta-jogo')?.value) || 0;
    const audiovisual = Number(document.getElementById('meta-av')?.value) || 0;
    const livro = Number(document.getElementById('meta-livro')?.value) || 0;
    if (!jogo && !audiovisual && !livro) delete perfil.metas[yr];
    else perfil.metas[yr] = {jogo, audiovisual, livro};
    gravarJSON(PERFIL_KEY, perfil);
    fecharDialogo(dlg);
    render();
    toast(`Metas de ${yr} salvas!`);
  });
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
}

/* 13. Exportar CSV / Markdown e importar CSV inteligente */
function csvEsc(v){
  const s = v == null ? '' : String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function baixarArquivo(conteudo, nome, tipo){
  const blob = new Blob([conteudo], {type: tipo});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function exportarCSV(){
  const cols = ['titulo','categoria','tipo','status','nota','lancamento','inicio','conclusao','onde','tags','horasEst','preco','origemCompra'];
  const linhas = [cols.join(',')];
  ITEMS.forEach(i => {
    linhas.push([
      i.t, i.c, tipoOf(i) || '', atual(i), i.n ?? '', i.l || '', i.ini || '', i.k || '',
      i.onde || '', (i.tags || []).join('; '), i.horasEst ?? '', i.preco ?? '', i.origemCompra || ''
    ].map(csvEsc).join(','));
  });
  baixarArquivo('\uFEFF' + linhas.join('\n'), `trove-catalogo-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  toast('CSV exportado!');
}
function exportarMarkdown(){
  const linhas = ['# Catálogo Trove', '', `Total: ${ITEMS.length} itens`, '', '| Título | Categoria | Tipo | Status | Nota | Conclusão | Onde |', '| --- | --- | --- | --- | --- | --- | --- |'];
  ITEMS.forEach(i => {
    const clean = s => String(s || '').replace(/\|/g, '\\|');
    linhas.push(`| ${clean(i.t)} | ${clean(CATS[i.c]?.label || i.c)} | ${clean(tipoOf(i))} | ${clean(atual(i))} | ${i.n != null ? fmtNota(i.n) : '—'} | ${clean(i.k || '—')} | ${clean(i.onde || '—')} |`);
  });
  baixarArquivo(linhas.join('\n'), `trove-catalogo-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown;charset=utf-8');
  toast('Markdown exportado!');
}
function parseCSV(txt){
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(txt || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    if (q) {
      if (ch === '"' && nx === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else {
      if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && nx === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(c => c.trim() !== '')) rows.push(row);
        row = [];
      } else cell += ch;
    }
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}
function importarCSV(file){
  const r = new FileReader();
  r.onload = () => {
    const rows = parseCSV(r.result);
    if (rows.length < 2) return toast('CSV vazio ou inválido.');
    const head = rows[0].map(h => h.trim().toLowerCase());
    const idx = (...names) => names.map(n => head.indexOf(n)).find(k => k >= 0) ?? -1;
    const iTit = idx('titulo', 'title', 'name', 'series_title', 'anime_title');
    if (iTit < 0) return toast('Não encontrei a coluna de título no CSV.');
    const isLetterboxd = head.includes('letterboxd uri');
    const isGoodreads = head.includes('book id') || head.includes('my rating');
    const isBackloggd = head.includes('backlog') || head.includes('platform');
    const isMal = head.includes('series_title') || head.includes('my_score');
    const iCat = idx('categoria', 'category');
    const iTipo = idx('tipo', 'type');
    const iSt = idx('status', 'exclusive shelf', 'my_status');
    const iNota = idx('nota', 'rating', 'my rating', 'my_score');
    const iYear = idx('year', 'year published', 'lancamento');
    const iDone = idx('conclusao', 'date read', 'watched date', 'my_finish_date');
    const iTags = idx('tags', 'bookshelves');
    const iOnde = idx('onde', 'platform', 'platforms');
    const existentes = new Set(ITEMS.map(x => normBusca(x.t)));
    let add = 0, dup = 0;
    for (let k = 1; k < rows.length; k++) {
      const rw = rows[k];
      const t = String(rw[iTit] || '').trim();
      if (!t) continue;
      if (existentes.has(normBusca(t))) { dup++; continue; }
      let c = iCat >= 0 ? String(rw[iCat] || '').trim().toLowerCase() : '';
      if (!['jogo','audiovisual','livro'].includes(c)) {
        c = isLetterboxd || isMal ? 'audiovisual' : (isGoodreads ? 'livro' : (isBackloggd ? 'jogo' : 'jogo'));
      }
      const tp = iTipo >= 0 ? String(rw[iTipo] || '').trim() : (isLetterboxd ? 'Filme' : (isMal ? 'Anime' : (isGoodreads ? 'Livro' : (c === 'jogo' ? 'Jogo' : 'Filme'))));
      let stVal = iSt >= 0 ? String(rw[iSt] || '').trim() : '';
      if (!STATUS_POR_CAT[c]?.includes(stVal)) {
        if (/completed|read|assist|watched/i.test(stVal) || isLetterboxd) stVal = c === 'jogo' ? 'Zerado' : 'Concluído';
        else if (/playing|reading|watching/i.test(stVal)) stVal = c === 'jogo' ? 'Jogando' : (c === 'livro' ? 'Lendo' : 'Assistindo');
        else stVal = 'Na fila';
      }
      let nRaw = iNota >= 0 ? Number(String(rw[iNota] || '').replace(',', '.')) : NaN;
      let n = Number.isFinite(nRaw) && nRaw > 0 ? (isLetterboxd || isGoodreads ? Math.min(10, nRaw * 2) : Math.min(10, nRaw)) : null;
      const lRaw = iYear >= 0 ? String(rw[iYear] || '').trim() : '';
      const l = /^\d{4}$/.test(lRaw) ? `${lRaw}-01-01` : (/^\d{4}-\d{2}-\d{2}$/.test(lRaw) ? lRaw : null);
      const kRaw = iDone >= 0 ? String(rw[iDone] || '').trim().replace(/\//g, '-') : '';
      const concl = /^\d{4}-\d{2}-\d{2}$/.test(kRaw) ? kRaw : null;
      const tags = iTags >= 0 ? String(rw[iTags] || '').split(/[;,]/).map(x => x.trim()).filter(Boolean) : [];
      const onde = iOnde >= 0 ? (String(rw[iOnde] || '').trim() || null) : null;
      const nk = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + k;
      novos.push({key: nk, t, c, tipo: tp, s: stVal, n, l, k: concl, tags, onde, adicionadoEm: Date.now(), ultimaInteracao: Date.now()});
      existentes.add(normBusca(t));
      add++;
    }
    if (add) {
      gravarJSON(NOVOS_KEY, novos);
      recarregarItens();
      render();
    }
    toast(`CSV importado: ${add} adicionado(s)` + (dup ? `, ${dup} já existia(m).` : '.'));
  };
  r.readAsText(file, 'utf-8');
}

/* 14. Command Palette (Ctrl+K / Cmd+K) e atalhos de teclado */
function abrirCommandPalette(modoAtalhos = false){
  const dlg = document.getElementById('cmdDlg');
  const box = document.getElementById('cmd-sheet');
  if (!dlg || !box) return;
  const acoes = [
    {lbl: 'Adicionar nova mídia', sub: 'Atalho N', run: () => typeof abrirNovo === 'function' && abrirNovo()},
    {lbl: 'Duelo 1v1', sub: 'Respeita o filtro atual', run: () => typeof abrirDuelo === 'function' && abrirDuelo()},
    {lbl: 'Ir para Jogos', sub: 'Categoria', run: () => { aplicarVistaCat('jogo'); render(); }},
    {lbl: 'Ir para Audiovisual', sub: 'Categoria', run: () => { aplicarVistaCat('audiovisual'); render(); }},
    {lbl: 'Ir para Leitura', sub: 'Categoria', run: () => { aplicarVistaCat('livro'); render(); }},
    {lbl: 'Ir para Concluídas & Wrapped', sub: 'Estatísticas', run: () => { aplicarVistaCat('concluidas'); render(); }},
    {lbl: 'Ir para Listas personalizadas', sub: 'Coleções', run: () => { if (typeof colUI !== 'undefined' && colUI) colUI.ativaId = null; aplicarVistaCat('colecoes'); render(); }},
    {lbl: 'Ir para Saúde do catálogo', sub: 'Manutenção', run: () => { aplicarVistaCat('saude'); render(); }},
    {lbl: 'Tema: OLED', sub: 'Preto absoluto', run: () => aplicarTemaCmd('oled')},
    {lbl: 'Tema: Graphite', sub: 'Cinza editorial escuro', run: () => aplicarTemaCmd('graphite')},
    {lbl: 'Tema: Paper', sub: 'Editorial claro', run: () => aplicarTemaCmd('paper')},
    {lbl: 'Exportar backup JSON', sub: 'Dados', run: () => typeof exportarBackup === 'function' && exportarBackup()},
    {lbl: 'Exportar catálogo CSV', sub: 'Dados', run: () => exportarCSV()}
  ];
  if (typeof conquistasAtivo === 'function' && conquistasAtivo()) {
    acoes.splice(7, 0, {lbl: 'Ir para Conquistas', sub: 'Steam / PSN', run: () => { aplicarVistaCat('conquistas'); render(); }});
  }
  const aplicarTemaCmd = t => { prefs.tema = t; aplicarTema(t); gravarJSON(PREFS_KEY, prefs); atualizarFaviconDinamico(); };
  box.innerHTML = `<div class="cmd-head">
      <input id="cmd-inp" class="field cmd-inp" type="search" placeholder="Buscar mídia, lista, ação ou tema…" autocomplete="off">
      <button class="x" type="button" data-cmd-fechar aria-label="Fechar">✕</button>
    </div>
    <div id="cmd-list" class="cmd-list"></div>
    <div class="cmd-foot">
      <span><kbd>/</kbd> buscar</span><span><kbd>N</kbd> nova</span><span><kbd>E</kbd> editar</span><span><kbd>Esc</kbd> fechar</span>
    </div>`;
  const inp = document.getElementById('cmd-inp');
  const listEl = document.getElementById('cmd-list');
  let resultados = [];
  let sel = 0;
  const renderLista = () => {
    const q = (inp?.value || '').trim();
    const midias = q
      ? ITEMS.filter(i => casaTexto(i.t, q)).slice(0, 8).map(i => ({lbl: i.t, sub: `${tipoOf(i) || CATS[i.c]?.label || ''} · ${atual(i)}`, tipo: 'Mídia', run: () => abrir(i.key, null)}))
      : [];
    const cols = garantirColecoes().filter(c => !q || casaTexto(c.nome, q)).slice(0, 4).map(c => ({lbl: c.nome, sub: `${(c.itens || []).length} item(ns)`, tipo: 'Lista', run: () => { colUI.ativaId = c.id; aplicarVistaCat('colecoes'); render(); }}));
    const acts = acoes.filter(a => !q || casaTexto(a.lbl, q) || casaTexto(a.sub, q)).map(a => ({...a, tipo: 'Ação'}));
    resultados = modoAtalhos && !q
      ? acts
      : [...midias, ...cols, ...acts];
    if (sel >= resultados.length) sel = 0;
    listEl.innerHTML = resultados.length ? resultados.map((r, idx) =>
      `<button type="button" class="cmd-item${idx === sel ? ' is-sel' : ''}" data-cmd-idx="${idx}"><span><b>${esc(r.lbl)}</b><small>${esc(r.sub)}</small></span><em class="cmd-tag">${esc(r.tipo)}</em></button>`
    ).join('') : '<p class="det-empty-sub" style="padding:18px;text-align:center">Nenhum resultado.</p>';
    listEl.querySelectorAll('[data-cmd-idx]').forEach(b => b.addEventListener('click', () => {
      const item = resultados[Number(b.dataset.cmdIdx)];
      fecharDialogo(dlg);
      if (item && typeof item.run === 'function') item.run();
    }));
  };
  box.querySelector('[data-cmd-fechar]')?.addEventListener('click', () => fecharDialogo(dlg));
  inp?.addEventListener('input', () => { sel = 0; renderLista(); });
  inp?.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, resultados.length); renderLista(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + Math.max(1, resultados.length)) % Math.max(1, resultados.length); renderLista(); }
    else if (e.key === 'Enter' && resultados[sel]) {
      e.preventDefault();
      const item = resultados[sel];
      fecharDialogo(dlg);
      item.run();
    }
  });
  renderLista();
  if (!dlg.open) dlg.showModal();
  registrarModalNoHistorico(dlg);
  inp?.focus();
}
function iniciarAtalhosTeclado(){
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const dlg = document.getElementById('cmdDlg');
      if (dlg && dlg.open) fecharDialogo(dlg);
      else abrirCommandPalette(false);
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    const modal = document.getElementById('modal');
    if (modal && modal.open) {
      if (e.key.toLowerCase() === 'e' && modalKey && typeof abrirForm === 'function') {
        e.preventDefault(); abrirForm(modalKey);
      }
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); document.getElementById('q')?.focus(); }
    else if (k === 'n' && typeof abrirNovo === 'function') { e.preventDefault(); abrirNovo(); }
    else if (e.key === '?') { e.preventDefault(); abrirCommandPalette(true); }
  });
}

/* 15. Lembrete de backup a cada 30 dias */
function atualizarLembreteBackup(){
  const el = document.getElementById('backupLembrete');
  if (!el) return;
  const ult = Number((typeof prefs !== 'undefined' && prefs.ultimoBackupEm) || 0);
  const dias = ult ? Math.floor((Date.now() - ult) / 86400000) : Infinity;
  if (ITEMS.length >= 10 && dias >= 30) {
    el.hidden = false;
    el.textContent = ult
      ? `Último backup JSON há ${dias} dias. Vale exportar uma cópia.`
      : 'Você ainda não exportou um backup JSON deste catálogo.';
  } else {
    el.hidden = true;
  }
}

/* 16. Scanner de capas quebradas ou pesadas na Saúde */
let _scanCapasRes = [];
let _scanCapasFeito = false;
let _scanCapasRodando = false;
function contarCapasQuebradas(){ return _scanCapasRes.length; }
function renderCorpoCapasQuebradas(){
  const btn = `<div class="scan-head"><button type="button" class="btn det-mini-btn" data-scan-capas${_scanCapasRodando ? ' disabled' : ''}>${_scanCapasRodando ? 'Verificando…' : (_scanCapasFeito ? 'Verificar novamente' : 'Verificar capas')}</button>${_scanCapasFeito ? `<span class="hint" style="margin:0">${_scanCapasRes.length} problema(s) encontrado(s).</span>` : '<span class="hint" style="margin:0">Detecta links quebrados ou imagens ausentes.</span>'}</div>`;
  if (!_scanCapasRes.length) return btn + (_scanCapasFeito ? '<p class="saude-vazio">Todas as capas verificadas responderam bem.</p>' : '');
  return btn + `<div class="scan-list">${_scanCapasRes.map(x => `<div class="scan-row">
    <span class="scan-tit"><b>${esc(x.t)}</b><small>${esc(x.motivo)}</small></span>
    <span class="scan-acts">
      <button type="button" class="btn det-mini-btn" data-key="${esc(x.key)}">Abrir</button>
      <button type="button" class="link det-row-rm" data-scan-limpar="${esc(x.key)}">Limpar capa</button>
    </span>
  </div>`).join('')}</div>`;
}
async function executarScanCapas(){
  if (_scanCapasRodando) return;
  _scanCapasRodando = true;
  _scanCapasRes = [];
  if (st.cat === 'saude') renderGrid();
  const comCapa = ITEMS.map(i => ({i, url: capaDe(i)})).filter(x => !!x.url).slice(0, 120);
  const checar = ({i, url}) => new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ''; resolve({key: i.key, t: i.t, motivo: 'Tempo esgotado (>5s)'}); }, 5000);
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      clearTimeout(timer);
      if (img.naturalWidth < 80 || img.naturalHeight < 80) resolve({key: i.key, t: i.t, motivo: `Resolução baixa (${img.naturalWidth}×${img.naturalHeight})`});
      else resolve(null);
    };
    img.onerror = () => { clearTimeout(timer); resolve({key: i.key, t: i.t, motivo: 'Falha ao carregar imagem'}); };
    img.src = url;
  });
  for (let k = 0; k < comCapa.length; k += 8) {
    const lote = await Promise.all(comCapa.slice(k, k + 8).map(checar));
    lote.forEach(r => { if (r) _scanCapasRes.push(r); });
  }
  _scanCapasFeito = true;
  _scanCapasRodando = false;
  if (st.cat === 'saude') renderGrid();
  toast(_scanCapasRes.length ? `${_scanCapasRes.length} capa(s) com problema.` : 'Nenhuma capa quebrada encontrada!');
}

/* 17. Popover de status de sincronização */
function atualizarSyncPopover(){
  const pop = document.getElementById('syncPop');
  if (!pop || pop.hidden) return;
  const info = typeof obterInfoSync === 'function' ? obterInfoSync() : {estado: 'off', rotulo: 'Local', online: navigator.onLine, pendente: false};
  const ultTxt = info.ultimoOkEm ? new Date(info.ultimoOkEm).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}) : 'Nunca nesta sessão';
  pop.innerHTML = `<div class="sync-pop-head">
      <span class="sync-dot-inline" data-state="${esc(info.estado)}"></span>
      <b>${esc(info.rotulo || 'Local')}</b>
    </div>
    <div class="sync-pop-rows">
      <div><span>Rede</span><b>${info.online ? 'Online' : 'Offline'}</b></div>
      <div><span>Conta</span><b>${esc(info.email || 'Modo local')}</b></div>
      <div><span>Último sync</span><b>${esc(ultTxt)}</b></div>
      <div><span>Pendentes</span><b>${info.pendente ? 'Sim' : 'Nenhuma'}</b></div>
    </div>
    ${info.ultimoErro ? `<p class="sync-pop-err">${esc(info.ultimoErro)}</p>` : ''}
    <div class="sync-pop-acts">
      ${info.conectado ? '<button type="button" class="btn det-mini-btn" data-sync-agora>Sincronizar agora</button>' : ''}
      <button type="button" class="btn det-mini-btn" data-sync-cfg>Configurações</button>
    </div>`;
  pop.querySelector('[data-sync-agora]')?.addEventListener('click', () => {
    pop.hidden = true;
    if (typeof enviarAgora === 'function') enviarAgora();
  });
  pop.querySelector('[data-sync-cfg]')?.addEventListener('click', () => {
    pop.hidden = true;
    document.getElementById('abrirConfig')?.click();
  });
}

/* 18. Inicialização geral */
function iniciarExtras(){
  atualizarFaviconDinamico();
  atualizarLembreteBackup();
  iniciarHistoricoModais();
  iniciarPullToRefresh();
  iniciarAtalhosTeclado();

  document.getElementById('cmdBtn')?.addEventListener('click', () => abrirCommandPalette(false));
  document.getElementById('exportarCsv')?.addEventListener('click', exportarCSV);
  document.getElementById('exportarMd')?.addEventListener('click', exportarMarkdown);
  document.getElementById('importarCsv')?.addEventListener('click', () => document.getElementById('csvArq')?.click());
  document.getElementById('csvArq')?.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importarCSV(f);
  });

  const syncBtn = document.getElementById('syncPopBtn');
  const syncPop = document.getElementById('syncPop');
  if (syncBtn && syncPop) {
    syncBtn.addEventListener('click', e => {
      e.stopPropagation();
      const abrir = syncPop.hidden;
      syncPop.hidden = !abrir;
      if (abrir) {
        const r = syncBtn.getBoundingClientRect();
        syncPop.style.top = Math.min(window.innerHeight - 220, r.bottom + 8) + 'px';
        syncPop.style.left = Math.max(12, Math.min(window.innerWidth - 260, r.left)) + 'px';
        atualizarSyncPopover();
      }
    });
    document.addEventListener('click', e => {
      if (!syncPop.hidden && !syncPop.contains(e.target) && !syncBtn.contains(e.target)) syncPop.hidden = true;
    });
  }

  document.getElementById('grid')?.addEventListener('click', e => {
    const btnMerge = e.target.closest?.('[data-saude-mesclar]');
    if (btnMerge) {
      const keys = btnMerge.dataset.saudeMesclar.split('|').map(decodeURIComponent).filter(Boolean);
      abrirMergeDlg(keys);
      return;
    }
    if (e.target.closest?.('[data-scan-capas]')) { executarScanCapas(); return; }
    const btnLimpar = e.target.closest?.('[data-scan-limpar]');
    if (btnLimpar) {
      const k = btnLimpar.dataset.scanLimpar;
      edicoes[k] = {...(edicoes[k] || {}), capa: null};
      if (capas && capas[k]) { delete capas[k]; gravarJSON(CAPAS_KEY, capas); }
      _scanCapasRes = _scanCapasRes.filter(x => x.key !== k);
      gravarEdicoes(); recarregarItens(); renderGrid();
      toast('Capa removida.');
    }
  });

  const modal = document.getElementById('modal');
  if (modal) modal.addEventListener('close', () => atualizarAmbientGlow(''));
}
