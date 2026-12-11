/* ---------- sequências (gerenciadas nos cards) ---------- */
const GRUPOS_COL = [['jogo','Jogos'],['audiovisual','Audiovisual'],['livro','Leitura'],['mista','Mistas']];
let colUI = {aberta: null, filtro: 'todas', ord: 'manual', q: '', reordenar: false, listaGrupo: 'todos', listaQ: '', listaOrd: 'manual', listaDir: 'asc', listaReordenar: false, retraidos: []};
let colEditando = null, colItensAtual = null, seqAtivaId = null;
let midiaColKey = null, colMidiaPendente = null;

function grupoColDe(c){
  if (c && ['jogo','audiovisual','livro','mista'].includes(c.grupo)) return c.grupo;
  const itens = (c && Array.isArray(c.itens)) ? c.itens.map(k => ITEMS.find(i => i.key === k)).filter(Boolean) : [];
  const cats = [...new Set(itens.map(i => i.c).filter(k => k === 'jogo' || k === 'audiovisual' || k === 'livro'))];
  if (cats.length === 1) return cats[0];
  if (cats.length > 1) return 'mista';
  return 'jogo';
}

function statsColecao(c){
  const itens = (c?.itens || []).map(k => ITEMS.find(i => i.key === k)).filter(Boolean);
  const total = itens.length;
  const concl = itens.filter(i => grupo(i) === 'concluido').length;
  const pct = total ? Math.round(concl / total * 100) : 0;
  const notas = itens.map(i => i.n).filter(n => n != null);
  const mediaNum = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length) : null;
  const media = mediaNum != null ? mediaNum.toFixed(1).replace('.', ',') : '';
  const capasCol = itens.map(capaDe).filter(Boolean).slice(0, 4);
  return {itens, total, concl, pct, mediaNum, media, capas: capasCol};
}

function sequenciasDe(key){
  if (!key) return [];
  return (colecoes || []).filter(c => Array.isArray(c.itens) && c.itens.includes(key));
}

function renderSeqStripHTML(key){
  const seqs = sequenciasDe(key);
  if (!seqs.length) return '';
  const seq = seqs.find(c => c.id === seqAtivaId) || seqs[0];
  seqAtivaId = seq.id;
  const itens = (seq.itens || []).map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
  if (!itens.length) return '';
  const posIdx = itens.findIndex(x => x.key === key);
  const pos = posIdx >= 0 ? posIdx + 1 : 1;

  const headLeft = seqs.length === 1
    ? `<div class="seq-strip-title">
        <span class="seq-strip-tag">Sequência</span>
        <b>${esc(seq.nome)}</b>
        <span class="seq-strip-pos">${pos} de ${itens.length}</span>
      </div>`
    : `<div class="seq-strip-tabs" role="tablist" aria-label="Sequências desta mídia">
        ${seqs.map(c => `<button type="button" class="seq-strip-tab" data-seq-tab="${esc(c.id)}" aria-pressed="${c.id === seq.id}">${esc(c.nome)}</button>`).join('')}
        <span class="seq-strip-pos">${pos} de ${itens.length}</span>
      </div>`;

  const cardsHtml = itens.map((it, idx) => {
    const cur = it.key === key;
    const u = capaDe(it);
    const s2 = atual(it);
    const cor = STATUS_COR[s2] || '#7b8190';
    return `<button type="button" class="seq-card${cur ? ' is-current' : ''}" data-seq-open="${esc(it.key)}"${cur ? ' aria-current="true"' : ''} title="${esc(it.t)} · ${esc(s2)}">
      <span class="seq-card-cov">
        ${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="seq-card-ph">${esc(it.t.charAt(0).toUpperCase())}</span>`}
        <span class="seq-card-num">${idx + 1}</span>
        <span class="seq-card-dot" style="--c:${cor}"></span>
      </span>
      <span class="seq-card-info">
        <span class="seq-card-tit">${esc(it.t)}</span>
        <small class="seq-card-sub">${esc(s2)}${it.n != null ? ` · ★ ${fmtNota(it.n)}` : ''}</small>
      </span>
    </button>`;
  }).join('');

  return `<div class="seq-strip" data-seq-id="${esc(seq.id)}">
    <div class="seq-strip-head">
      ${headLeft}
      <div class="seq-strip-acts">
        ${seq.desc && seq.desc.trim() ? `<span class="seq-strip-desc" title="${esc(seq.desc.trim())}">${esc(seq.desc.trim())}</span>` : ''}
        <button type="button" class="seq-strip-btn" data-seq-editar="${esc(seq.id)}">Ordem e mídias</button>
        <button type="button" class="seq-strip-btn" data-seq-gerenciar="${esc(key)}" title="Gerenciar sequências desta mídia">+ Sequência</button>
      </div>
    </div>
    <div class="seq-cards" role="list">${cardsHtml}</div>
  </div>`;
}

function atualizarModalSeAberto(keyPref){
  const m = document.getElementById('modal');
  if (!m || !m.open) return;
  const alvo = (keyPref && ITEMS.some(x => x.key === keyPref)) ? keyPref : modalKey;
  if (alvo && ITEMS.some(x => x.key === alvo)) preencherSheet(alvo);
}

function atualizarBotaoColsModal(key){
  const btn = document.querySelector('#modal [data-gerenciar-cols]');
  if (!btn || modalKey !== key) return;
  const n = sequenciasDe(key).length;
  btn.textContent = n ? `Sequência (${n})` : 'Sequência';
}

function iniciarOrdemSeq(ol, c){
  if (!ol || !c) return;
  if (ol.dataset.boundSeq) return;
  ol.dataset.boundSeq = '1';
  let arrastando = null;
  const getAtual = () => colecoes.find(x => x.id === colItensAtual);
  const salvarOrdem = (reRender) => {
    const cur = getAtual(); if (!cur) return;
    cur.itens = [...ol.querySelectorAll('li.fonte')].map(li => li.dataset.key);
    gravarJSON(COLECOES_KEY, colecoes);
    if (reRender) renderColItens();
    else {
      [...ol.querySelectorAll('li.fonte .seq-ord-num')].forEach((el, idx) => { el.textContent = String(idx + 1); });
    }
    render();
    atualizarModalSeAberto();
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
    salvarOrdem(false);
  };
  ol.addEventListener('pointerup', fimArrasto);
  ol.addEventListener('pointercancel', fimArrasto);
  ol.addEventListener('click', e => {
    const rm = e.target.closest('[data-seq-rem-item]');
    if (rm) {
      const cur = getAtual(); if (!cur) return;
      const li = rm.closest('li');
      cur.itens = (cur.itens || []).filter(k => k !== li.dataset.key);
      gravarJSON(COLECOES_KEY, colecoes);
      renderColItens();
      render();
      atualizarModalSeAberto();
      if (document.getElementById('midiaColDlg')?.open) renderMidiaCol();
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
    salvarOrdem(false);
  });
}

function abrirColDlg(id){
  colEditando = id;
  const c = id ? colecoes.find(x => x.id === id) : null;
  document.getElementById('col-titulo-dlg').textContent = c ? 'Editar sequência' : 'Nova sequência';
  document.getElementById('col-nome').value = c ? c.nome : '';
  const grpEl = document.getElementById('col-grupo');
  if (grpEl) grpEl.value = (c && ['jogo','audiovisual','livro','mista'].includes(c.grupo)) ? c.grupo : '';
  const icEl = document.getElementById('col-icone');
  if (icEl) icEl.value = c ? (c.icone || '') : '';
  const imEl = document.getElementById('col-imagem');
  if (imEl) imEl.value = c ? (c.imagem || '') : '';
  const descEl = document.getElementById('col-desc');
  if (descEl) descEl.value = c ? (c.desc || '') : '';
  const delBtn = document.getElementById('col-excluir');
  if (delBtn) delBtn.hidden = !c;
  document.getElementById('col-erro').textContent = '';
  document.getElementById('colDlg').showModal();
  setTimeout(() => document.getElementById('col-nome')?.focus(), 40);
}

function renderColItens(){
  const q = document.getElementById('colBusca').value.trim();
  const c = colecoes.find(x => x.id === colItensAtual);
  if (!c) return;
  if (!Array.isArray(c.itens)) c.itens = [];
  const naSeqItens = c.itens.map(k => ITEMS.find(x => x.key === k)).filter(Boolean);
  const titEl = document.getElementById('col-itens-titulo');
  if (titEl) titEl.textContent = `${c.nome} (${naSeqItens.length})`;

  const ordWrap = document.getElementById('colOrdWrap');
  const ordOl = document.getElementById('colOrdLista');
  const ordHint = document.getElementById('colOrdHint');
  if (ordWrap && ordOl) {
    ordWrap.hidden = false;
    if (ordHint) ordHint.textContent = naSeqItens.length > 1 ? 'Arraste ou use as setas' : (naSeqItens.length === 1 ? 'Adicione mais mídias abaixo' : 'Vazia');
    ordOl.innerHTML = naSeqItens.length
      ? naSeqItens.map((i, idx) => {
          const u = capaDe(i);
          return `<li class="fonte" data-key="${esc(i.key)}">
            <button class="grip" type="button" aria-label="Arrastar ${esc(i.t)}" title="Arrastar">⋮⋮</button>
            <span class="seq-ord-num">${idx + 1}</span>
            ${u ? `<img class="col-ord-thumb" src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '<span class="col-ord-thumb"></span>'}
            <span class="col-ord-info"><b>${esc(i.t)}</b><small>${esc(tipoOf(i))} · ${esc(atual(i))}</small></span>
            <span class="setas">
              <button type="button" class="pill" data-up aria-label="Subir">▲</button>
              <button type="button" class="pill" data-down aria-label="Descer">▼</button>
              <button type="button" class="pill" data-seq-rem-item aria-label="Remover da sequência" title="Remover">✕</button>
            </span>
          </li>`;
        }).join('')
      : '<p class="saude-vazio" style="margin:6px 0 0">Nenhuma mídia nesta sequência ainda. Adicione abaixo.</p>';
    iniciarOrdemSeq(ordOl, c);
  }

  const no = new Set(c.itens);
  const midiaAt = modalKey ? ITEMS.find(x => x.key === modalKey) : null;
  let itens = ITEMS.filter(i => !q || (q.startsWith('#')
    ? (i.tags || []).some(t => casaTexto(t, q.slice(1)))
    : casaTexto(i.t, q)));
  if (!q && midiaAt) {
    itens = [...itens].sort((a, b) => ((a.c === midiaAt.c ? 0 : 1) - (b.c === midiaAt.c ? 0 : 1)));
  }
  itens = itens.slice(0, 120);
  const listaEl = document.getElementById('colLista');
  const scrollTop = listaEl.scrollTop;
  const chkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  listaEl.innerHTML = itens.length
    ? itens.map(i => {
        const em = no.has(i.key);
        return `<button type="button" class="${em ? 'is-on' : ''}" aria-pressed="${em ? 'true' : 'false'}" data-col-item="${esc(i.key)}"><span class="col-pick-main"><span class="col-pick-chk" aria-hidden="true">${em ? chkSvg : ''}</span><span class="col-pick-tit">${esc(i.t)}</span></span><span class="col-pick-meta">${em ? '<span class="col-pick-tag">Na sequência</span>' : ''}<small>${esc(CATS[i.c].label)}</small></span></button>`;
      }).join('')
    : '<p class="hint">Nenhuma mídia encontrada.</p>';
  listaEl.scrollTop = scrollTop;
}

function abrirColItensDlg(id){
  colItensAtual = id;
  const inp = document.getElementById('colBusca');
  if (inp) inp.value = '';
  renderColItens();
  document.getElementById('colItensDlg').showModal();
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
    .sort((a, b) => {
      const aEm = Array.isArray(a.itens) && a.itens.includes(midiaColKey) ? 0 : 1;
      const bEm = Array.isArray(b.itens) && b.itens.includes(midiaColKey) ? 0 : 1;
      if (aEm !== bEm) return aEm - bEm;
      return grupoPeso(grupoColDe(a)) - grupoPeso(grupoColDe(b)) || cmpOrd(a.nome, b.nome);
    });
  const listaEl = document.getElementById('midiaColLista');
  const scrollTop = listaEl.scrollTop;
  const chkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  if (!colecoes || !colecoes.length) {
    listaEl.innerHTML = '<p class="hint">Você ainda não criou nenhuma sequência. Use “+ Nova sequência” abaixo.</p>';
  } else if (!lista.length) {
    listaEl.innerHTML = '<p class="hint">Nenhuma sequência encontrada.</p>';
  } else {
    listaEl.innerHTML = lista.map(c => {
      const em = Array.isArray(c.itens) && c.itens.includes(midiaColKey);
      const qtd = Array.isArray(c.itens) ? c.itens.length : 0;
      return `<div class="seq-row-item">
        <button type="button" class="seq-row-pick ${em ? 'is-on' : ''}" aria-pressed="${em ? 'true' : 'false'}" data-midia-col="${esc(c.id)}">
          <span class="col-pick-main"><span class="col-pick-chk" aria-hidden="true">${em ? chkSvg : ''}</span><span class="col-pick-tit">${esc(c.nome)}</span></span>
          <span class="col-pick-meta">${em ? '<span class="col-pick-tag">Na sequência</span>' : ''}<small>${qtd}</small></span>
        </button>
        <button type="button" class="btn seq-row-act" data-midia-col-itens="${esc(c.id)}" title="Editar ordem e mídias da sequência" aria-label="Ordem e mídias de ${esc(c.nome)}">↕</button>
        <button type="button" class="btn seq-row-act" data-midia-col-edit="${esc(c.id)}" title="Renomear ou excluir sequência" aria-label="Editar ${esc(c.nome)}">✎</button>
      </div>`;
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
  if (dlg) {
    dlg.querySelector('[data-fechar-col]')?.addEventListener('click', () => fecharDialogo(dlg));
    dlg.addEventListener('close', () => { colMidiaPendente = null; });
  }
  document.getElementById('col-excluir')?.addEventListener('click', () => {
    const c = colEditando ? colecoes.find(x => x.id === colEditando) : null;
    if (!c) return;
    if (!confirm(`Excluir a sequência “${c.nome}”? As mídias continuam normalmente no catálogo.`)) return;
    colecoes = colecoes.filter(x => x.id !== c.id);
    if (seqAtivaId === c.id) seqAtivaId = null;
    gravarJSON(COLECOES_KEY, colecoes);
    fecharDialogo(dlg);
    render();
    atualizarModalSeAberto();
    if (document.getElementById('midiaColDlg')?.open) renderMidiaCol();
    toast('Sequência excluída.');
  });
  document.getElementById('col-salvar')?.addEventListener('click', () => {
    const nome = document.getElementById('col-nome').value.trim();
    const grpVal = document.getElementById('col-grupo')?.value || '';
    const grupoCol = ['jogo','audiovisual','livro','mista'].includes(grpVal) ? grpVal : '';
    const icone = (document.getElementById('col-icone')?.value || '').trim().slice(0, 4);
    const imagem = (document.getElementById('col-imagem')?.value || '').trim();
    const desc = (document.getElementById('col-desc')?.value || '').trim().slice(0, 280);
    if (!nome) return (document.getElementById('col-erro').textContent = 'Informe um nome para a sequência.');
    let adicionouMidia = null;
    let novaSeqId = null;
    if (colEditando) {
      const c = colecoes.find(x => x.id === colEditando);
      if (c) { c.nome = nome; if (grupoCol) c.grupo = grupoCol; else delete c.grupo; delete c.tipoCol; c.icone = icone; c.imagem = imagem; c.desc = desc; }
    } else {
      const itensIni = [];
      if (colMidiaPendente && ITEMS.some(x => x.key === colMidiaPendente)) {
        itensIni.push(colMidiaPendente);
        adicionouMidia = colMidiaPendente;
      }
      novaSeqId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      colecoes.push({id: novaSeqId, nome, ...(grupoCol ? {grupo: grupoCol} : {}), icone, imagem, desc, itens: itensIni});
      seqAtivaId = novaSeqId;
    }
    const estavaEditando = !!colEditando;
    colMidiaPendente = null;
    gravarJSON(COLECOES_KEY, colecoes);
    fecharDialogo(dlg);
    render();
    if (adicionouMidia) atualizarBotaoColsModal(adicionouMidia);
    atualizarModalSeAberto(adicionouMidia);
    if (document.getElementById('midiaColDlg')?.open) renderMidiaCol();
    toast(estavaEditando ? 'Sequência atualizada.' : (adicionouMidia ? `Sequência “${nome}” criada! Adicione os próximos itens.` : 'Sequência criada.'));
    if (!estavaEditando && novaSeqId && adicionouMidia) {
      setTimeout(() => abrirColItensDlg(novaSeqId), 170);
    }
  });

  const midiaDlg = document.getElementById('midiaColDlg');
  if (midiaDlg) {
    midiaDlg.querySelector('[data-fechar-midia-col]')?.addEventListener('click', () => fecharDialogo(midiaDlg));
    document.getElementById('midiaColBusca')?.addEventListener('input', renderMidiaCol);
    document.getElementById('midiaColLista')?.addEventListener('click', e => {
      const btnItens = e.target.closest('[data-midia-col-itens]');
      if (btnItens) {
        abrirColItensDlg(btnItens.dataset.midiaColItens);
        return;
      }
      const btnEdit = e.target.closest('[data-midia-col-edit]');
      if (btnEdit) {
        abrirColDlg(btnEdit.dataset.midiaColEdit);
        return;
      }
      const b = e.target.closest('[data-midia-col]'); if (!b) return;
      const c = colecoes.find(x => x.id === b.dataset.midiaCol);
      if (!c || !midiaColKey) return;
      if (!Array.isArray(c.itens)) c.itens = [];
      const estava = c.itens.includes(midiaColKey);
      c.itens = estava ? c.itens.filter(k => k !== midiaColKey) : [...new Set([...c.itens, midiaColKey])];
      if (!estava) seqAtivaId = c.id;
      gravarJSON(COLECOES_KEY, colecoes);
      renderMidiaCol();
      render();
      atualizarBotaoColsModal(midiaColKey);
      atualizarModalSeAberto(midiaColKey);
      if (document.getElementById('colItensDlg')?.open && colItensAtual === c.id) renderColItens();
    });
    document.getElementById('midiaColNova')?.addEventListener('click', () => {
      const pend = midiaColKey;
      fecharDialogo(midiaDlg);
      colMidiaPendente = pend;
      abrirColDlg(null);
    });
  }

  const itens = document.getElementById('colItensDlg');
  if (itens) {
    itens.querySelector('[data-fechar-col-itens]')?.addEventListener('click', () => fecharDialogo(itens));
    document.getElementById('colBusca')?.addEventListener('input', renderColItens);
    document.getElementById('colLista')?.addEventListener('click', e => {
      const b = e.target.closest('[data-col-item]'); if (!b) return;
      const c = colecoes.find(x => x.id === colItensAtual); if (!c) return;
      if (!Array.isArray(c.itens)) c.itens = [];
      const k = b.dataset.colItem;
      c.itens = c.itens.includes(k) ? c.itens.filter(x => x !== k) : [...new Set([...c.itens, k])];
      gravarJSON(COLECOES_KEY, colecoes);
      renderColItens();
      render();
      atualizarModalSeAberto();
      if (document.getElementById('midiaColDlg')?.open) renderMidiaCol();
    });
  }
}
