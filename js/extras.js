/* ---------- menu de páginas extras + diagnóstico ----------
   Módulo próprio (não mexe no Firebase): o menu reúne as páginas que
   antes ficavam escondidas em Configurações > Exibição, e o diagnóstico
   mostra tamanhos, contagens e avisos sem expor nenhuma chave. */
/* Fallback se o core não carregou (testes isolados): no app quem define
   lerRawLocal/gravarRawLocal/removerRawLocal é o core, sobre a camada de
   persistência (IndexedDB/localStorage). */
if (typeof lerRawLocal !== 'function') var lerRawLocal = k => { try { return localStorage.getItem(k); } catch { return null; } };
if (typeof gravarRawLocal !== 'function') var gravarRawLocal = (k, raw) => { try { localStorage.setItem(k, raw); return true; } catch { return false; } };
if (typeof removerRawLocal !== 'function') var removerRawLocal = k => { try { localStorage.removeItem(k); return true; } catch { return false; } };


const EXTRAS_PAGINAS = [
  {cat: 'saude', rotulo: 'Saúde da biblioteca', desc: 'Sem capa, duplicados e pendências'},
  {cat: 'concluidas', rotulo: 'Concluídas por mês', desc: 'Histórico e estatísticas do que você terminou'},
  {cat: 'conquistas', rotulo: 'Conquistas', desc: 'Steam e PlayStation', soSeConquistas: true},
  {cat: 'diagnostico', rotulo: 'Diagnóstico', desc: 'Sincronização, tamanhos e avisos'}
];

function fecharMenuExtras(){
  const menu = document.getElementById('extrasMenu');
  const btn = document.getElementById('extrasBtn');
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function abrirPaginaExtra(cat){
  fecharMenuExtras();
  if (cat === 'conquistas' && typeof conquistasAtivo === 'function' && !conquistasAtivo()) return;
  salvarVista();
  aplicarVistaCat(cat);
  st.grp = 'todos';
  st.q = ''; st.tag = ''; st.onde = ''; st.notaFiltro = '';
  const qEl = document.getElementById('q');
  if (qEl) qEl.value = '';
  render();
  window.scrollTo({top: 0, behavior: 'smooth'});
}

function montarMenuExtras(){
  const menu = document.getElementById('extrasMenu');
  if (!menu) return;
  const paginas = EXTRAS_PAGINAS.filter(p => !p.soSeConquistas || (typeof conquistasAtivo === 'function' && conquistasAtivo()));
  menu.innerHTML = paginas.map(p =>
    `<button class="extras-item" type="button" role="menuitem" data-extra-cat="${p.cat}" aria-current="${st.cat === p.cat ? 'page' : 'false'}">
       <span class="extras-item-rotulo">${esc(p.rotulo)}</span>
       <span class="extras-item-desc">${esc(p.desc)}</span>
     </button>`
  ).join('');
}

function iniciarExtras(){
  const btn = document.getElementById('extrasBtn');
  const menu = document.getElementById('extrasMenu');
  if (!btn || !menu) return;
  btn.addEventListener('click', e => {
    e.stopPropagation();
    const abrir = menu.hidden;
    if (abrir) montarMenuExtras();
    menu.hidden = !abrir;
    btn.setAttribute('aria-expanded', String(abrir));
    if (abrir) menu.querySelector('.extras-item')?.focus();
  });
  menu.addEventListener('click', e => {
    const item = e.target.closest('[data-extra-cat]');
    if (item) abrirPaginaExtra(item.dataset.extraCat);
  });
  document.addEventListener('click', e => {
    if (!menu.hidden && !e.target.closest('.extras-wrap')) fecharMenuExtras();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) { fecharMenuExtras(); btn.focus(); }
  });
  const grid = document.getElementById('grid');
  if (grid) grid.addEventListener('click', e => {
    const acao = e.target.closest('[data-diag-acao]')?.dataset.diagAcao;
    if (acao === 'atualizar') renderDiagnostico();
    if (acao === 'revisar-queda') {
      if (typeof revisarQuedaBloqueada === 'function') revisarQuedaBloqueada();
      renderDiagnostico();
    }
    if (acao === 'exportar') exportarDiagnostico();
    if (acao === 'restaurar-divergente') {
      const chaveDiv = e.target.closest('[data-diag-acao]')?.dataset.chave || '';
      if (chaveDiv && typeof confirm === 'function'
          && confirm('Restaurar a cópia divergente por cima dos dados atuais desta chave? A página recarrega em seguida.')) {
        const restaurar = (typeof HubPersistencia !== 'undefined' && HubPersistencia.restaurarDivergente)
          || (typeof persistenciaRestaurarDivergente === 'function' ? persistenciaRestaurarDivergente : null);
        if (restaurar) {
          restaurar(chaveDiv).then(ok => {
            if (ok) { toast('Cópia restaurada. Recarregando…'); location.reload(); }
            else toast('Não consegui restaurar a cópia divergente.');
          }).catch(() => toast('Não consegui restaurar a cópia divergente.'));
        }
      }
    }
    if (acao === 'limpar-conflitos') limparHistoricoConflitos();
    const disp = e.target.closest('[data-diag-dispensar]');
    if (disp) dispensarConflito(Number(disp.dataset.diagDispensar));
    const conf = e.target.closest('[data-diag-conflito]');
    if (conf) restaurarConflito(Number(conf.dataset.diagConflito));
  });
}

/* ---------- diagnóstico ---------- */

function diagBytes(valor){
  try { return new TextEncoder().encode(JSON.stringify(valor) ?? '').length; }
  catch { return 0; }
}
function diagFmtBytes(n){
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' KB';
  return (n / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
}
function diagData(ts){
  if (!ts) return 'nunca';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
}

/* Conflitos expirados (>30 dias ou sem data) somem sozinhos, inclusive
   com a página aberta há tempos. */
function podarConflitosDiag(){
  if (typeof syncConflitos === 'undefined' || !Array.isArray(syncConflitos)) return [];
  const podados = typeof podarConflitos === 'function'
    ? podarConflitos(syncConflitos)
    : syncConflitos.filter(c => c && Number.isFinite(Number(c.em)) && Number(c.em) > Date.now() - 30 * 24 * 60 * 60 * 1000).slice(-50);
  if (podados.length !== syncConflitos.length) {
    syncConflitos.splice(0, syncConflitos.length, ...podados);
    if (typeof gravarSyncLocal === 'function') gravarSyncLocal();
  }
  return syncConflitos;
}
function persistirConflitos(){
  if (typeof gravarSyncLocal === 'function') gravarSyncLocal();
  else gravarRawLocal('hub-sync-conflitos-v1', JSON.stringify(syncConflitos));
}
function limparHistoricoConflitos(){
  if (typeof syncConflitos === 'undefined' || !Array.isArray(syncConflitos)) return;
  syncConflitos.length = 0;
  persistirConflitos();
  toast('Histórico de conflitos limpo.');
  renderDiagnostico();
}
function dispensarConflito(indice){
  const lista = podarConflitosDiag().slice(-10);
  const c = lista[indice];
  if (!c) return;
  const idxReal = syncConflitos.indexOf(c);
  if (idxReal >= 0) syncConflitos.splice(idxReal, 1);
  persistirConflitos();
  renderDiagnostico();
}
/* Rótulo legível: "Baldur's Gate 3 · progresso" em vez do caminho cru. */
function rotuloConflito(c){
  const caminho = String(c?.caminho || '');
  const [secao, entidade, campo] = typeof syncSplitCaminho === 'function'
    ? syncSplitCaminho(caminho)
    : (() => {
        const p1 = caminho.indexOf('|'), p2 = caminho.lastIndexOf('|');
        return (p1 < 0 || p2 <= p1) ? [caminho, '', ''] : [caminho.slice(0, p1), caminho.slice(p1 + 1, p2), caminho.slice(p2 + 1)];
      })();
  const campos = {prog: 'progresso', n: 'nota', s: 'status', status: 'status', plat: 'platinado',
    prio: 'prioridade', ano: 'ano', tags: 'tags', t: 'título', coresAbas: 'cores das abas',
    __excluido: 'exclusão', encolhimento: 'encolhimento bloqueado', envio: 'envio bloqueado'};
  const rotuloCampo = campos[campo] || campo;
  if (secao === 'guarda') return `Proteção de sincronização · ${entidade}${rotuloCampo ? ' · ' + rotuloCampo : ''}`;
  if (secao === 'perfil') return `Perfil${rotuloCampo ? ' · ' + rotuloCampo : ''}`;
  if (secao === 'fontes') return `Fontes${rotuloCampo ? ' · ' + rotuloCampo : ''}`;
  if (secao === 'colecoes') {
    const col = (typeof colecoes !== 'undefined' && Array.isArray(colecoes))
      ? colecoes.find(x => (x.key || x.id) === entidade) : null;
    return col?.nome ? `Coleção ${col.nome}${rotuloCampo ? ' · ' + rotuloCampo : ''}` : caminho;
  }
  const item = (typeof ITEMS !== 'undefined' && Array.isArray(ITEMS))
    ? ITEMS.find(x => x.key === entidade)
    : (typeof novos !== 'undefined' && Array.isArray(novos))
      ? novos.find(x => (x.key || x.id) === entidade) : null;
  if (item?.t) return `${item.t}${rotuloCampo ? ' · ' + rotuloCampo : secao === 'capas' ? ' · capa' : ''}`;
  return caminho;
}

function coletarDiagnostico(){
  const itens = typeof ITEMS !== 'undefined' && Array.isArray(ITEMS) ? ITEMS : [];
  const porCat = {jogo: 0, audiovisual: 0, livro: 0};
  let concluidos = 0, semCapa = 0, semNotaConcluido = 0;
  itens.forEach(i => {
    if (porCat[i.c] != null) porCat[i.c]++;
    const fim = typeof grupo === 'function' && grupo(i) === 'concluido';
    if (fim) { concluidos++; if (i.n == null) semNotaConcluido++; }
    if (typeof capaDe === 'function' && !capaDe(i)) semCapa++;
  });

  const conqSeparadas = (() => { try { return localStorage.getItem('hub-conq-separadas-v1') === '1'; } catch { return false; } })();
  const itensSeparados = (() => { try { return localStorage.getItem('hub-itens-separados-v1') === '1'; } catch { return false; } })();
  // Carimbos que ficam no principal são só os de colecoes/perfil/fontes/cfg;
  // os de item viajam no documento do item.
  const carimbosTodos = typeof syncCarimbos !== 'undefined' ? syncCarimbos : {};
  const carimbosPrincipal = itensSeparados
    ? Object.fromEntries(Object.entries(carimbosTodos).filter(([c]) => !/^(edicoes|capas|novos)\|/.test(c)))
    : carimbosTodos;
  const secoes = [
    ['Edições', typeof edicoes !== 'undefined' ? edicoes : {}],
    ['Mídias adicionadas', typeof novos !== 'undefined' ? novos : []],
    ['Capas', typeof capas !== 'undefined' ? capas : {}],
    ['Coleções e sequências', typeof colecoes !== 'undefined' ? colecoes : []],
    ['Conquistas sincronizadas', typeof conquistasSync !== 'undefined' ? conquistasSync : {}],
    ['Perfil', typeof perfil !== 'undefined' ? perfil : {}],
    ['Carimbos de sync', carimbosPrincipal]
  ].map(([nome, valor]) => ({
    nome,
    bytes: diagBytes(valor),
    noDocPrincipal: !(conqSeparadas && nome.startsWith('Conquistas'))
      && !(itensSeparados && ['Edições', 'Mídias adicionadas', 'Capas'].includes(nome))
  }));
  const idsItens = new Set([
    ...(typeof novos !== 'undefined' && Array.isArray(novos) ? novos.map(n => String(n && (n.key || n.id))) : []),
    ...Object.keys(typeof edicoes !== 'undefined' ? edicoes : {}),
    ...Object.keys(typeof capas !== 'undefined' ? capas : {})
  ]);
  const colecoesDiag = {
    principal: {bytes: 0},
    itens: {
      separados: itensSeparados,
      documentos: itensSeparados ? idsItens.size : 0,
      bytes: secoes.filter(s => ['Edições', 'Mídias adicionadas', 'Capas'].includes(s.nome)).reduce((a, s) => a + s.bytes, 0)
    },
    conquistas: {
      separadas: conqSeparadas,
      documentos: conqSeparadas ? Object.keys(typeof conquistasSync !== 'undefined' ? conquistasSync : {}).length : 0,
      bytes: (secoes.find(s => s.nome.startsWith('Conquistas')) || {}).bytes || 0
    }
  };
  const docBytes = secoes.reduce((a, s) => a + (s.noDocPrincipal ? s.bytes : 0), 0);
  colecoesDiag.principal.bytes = docBytes;
  const docLimite = 1024 * 1024;

  const mapa = typeof conquistasMapa === 'function' ? conquistasMapa(true) : {};
  const pares = Object.entries(mapa);
  const entradas = pares.map(([, e]) => e);
  const ehPsnItem = ([id, e]) => !!(e?.psn || (typeof ehJogoPsn === 'function' ? ehJogoPsn(id) : String(id).startsWith('psn:')));
  const steam = pares.filter(p => !ehPsnItem(p));
  const psn = pares.filter(p => ehPsnItem(p));
  const comLista = entradas.filter(e => Array.isArray(e.achs) && e.achs.length);
  const soResumo = entradas.filter(e => !(Array.isArray(e.achs) && e.achs.length));
  const pendentes = typeof pendentesListaConquistas === 'function' ? pendentesListaConquistas().length : 0;

  // Onde os dados moram neste aparelho: IndexedDB (chaves grandes) ou
  // localStorage (fallback). Sem a camada de persistência, só localStorage.
  const persInfo = typeof persistenciaInfo === 'function' ? persistenciaInfo() : null;
  let localBytes = 0;
  const localChaves = [];
  if (persInfo) {
    localBytes = persInfo.bytes;
    localChaves.push(...persInfo.maioresChaves);
  } else {
    try {
      for (let idx = 0; idx < localStorage.length; idx++) {
        const chave = localStorage.key(idx);
        const bytes = diagBytes(localStorage.getItem(chave) || '');
        localBytes += bytes;
        localChaves.push({chave, bytes, onde: 'localStorage'});
      }
    } catch {}
    localChaves.sort((a, b) => b.bytes - a.bytes);
  }

  const avisos = [];
  if (docBytes > docLimite * 0.8) avisos.push(itensSeparados && conqSeparadas ? 'O documento principal passou de 80% do limite mesmo com itens e conquistas separados. Vale investigar as seções acima.' : 'O documento de sincronização passou de 80% do limite do Firebase. Atualize as regras do Firestore para separar itens e conquistas em documentos próprios.');
  if (semCapa) avisos.push(`${semCapa} ${semCapa === 1 ? 'mídia está' : 'mídias estão'} sem capa.`);
  if (pendentes) avisos.push(`${pendentes} jogo(s) com conquistas aguardando a lista completa. Use a Sincronização universal.`);
  if (typeof conquistasAtivo === 'function' && conquistasAtivo()) {
    if (!(typeof conquistasCfg !== 'undefined' && conquistasCfg.psnWorker)) avisos.push('Worker da PlayStation não configurado neste aparelho.');
    if (typeof steamPermEstado !== 'undefined' && steamPermEstado === 'prompt') avisos.push('A pasta da Steam está conectada, mas aguardando permissão de leitura neste aparelho.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) avisos.push('Você está offline agora: edições ficam neste aparelho até a conexão voltar.');
  const pendentesArm = typeof chavesNaoPersistidas === 'function' ? chavesNaoPersistidas() : [];
  // Avisos da camada de persistência com a causa real (quota x banco
  // fechado x divergência x outra aba), derivados das fontes.
  if (persInfo && Array.isArray(persInfo.avisos)) {
    persInfo.avisos.forEach(a => { if (!avisos.includes(a)) avisos.push(a); });
  }
  if (pendentesArm.length && !(persInfo && persInfo.avisos && persInfo.avisos.length)) {
    avisos.push(`Falha ao persistir neste aparelho (${pendentesArm.join(', ')}). Exporte um backup e libere espaço.`);
  } else if (!pendentesArm.length && typeof window !== 'undefined' && window.__erroArmazenamento
      && !avisos.includes(window.__erroArmazenamento)) {
    avisos.push(window.__erroArmazenamento);
  }
  if (typeof syncUltimoErro !== 'undefined' && syncUltimoErro && !avisos.some(a => a.includes(syncUltimoErro))) {
    avisos.push(`Sincronização: ${syncUltimoErro}`);
  }
  if (typeof syncOrcamentoAviso !== 'undefined' && syncOrcamentoAviso
      && !avisos.some(a => a.includes(syncOrcamentoAviso))) {
    avisos.push(`Tamanho do documento: ${syncOrcamentoAviso}`);
  }
  if (typeof window !== 'undefined' && Array.isArray(window.__errosApp) && window.__errosApp.length) {
    avisos.push(`Erros recentes no app (${window.__errosApp.length}): ${window.__errosApp[window.__errosApp.length - 1].msg}`);
  }

  const quedaBloqueada = (() => {
    try {
      const d = JSON.parse(lerRawLocal('hub-guarda-destrave-v1') || 'null');
      return !!(d && !d.ok);
    } catch { return false; }
  })();
  const limparDiagTexto = v => {
    if (typeof v !== 'string') return v;
    if (typeof limparUrlSegredoSync === 'function') return limparUrlSegredoSync(v);
    if (typeof limparUrlSegredoEntrada === 'function') return limparUrlSegredoEntrada(v);
    if (typeof limparUrlSegredoFb === 'function') return limparUrlSegredoFb(v);
    return v;
  };
  const ehNomeSegredoDiag = k => {
    if (typeof nomeSegredoSync === 'function' && nomeSegredoSync(k)) return true;
    if (typeof nomeSegredoEntrada === 'function' && nomeSegredoEntrada(k)) return true;
    if (typeof nomeSegredoFb === 'function' && nomeSegredoFb(k)) return true;
    return false;
  };
  const ehIdSegredoDiag = id => {
    if (typeof ehIdSegredoSync === 'function' && ehIdSegredoSync(id)) return true;
    if (typeof ehIdSegredoEntrada === 'function' && ehIdSegredoEntrada(id)) return true;
    if (typeof ehIdSegredoFb === 'function' && ehIdSegredoFb(id)) return true;
    return false;
  };
  const limparCaminhoDiag = cam => String(cam || '').split('|').map((seg, i) => {
    if (i === 1 && ehIdSegredoDiag(seg)) return '[oculto]';
    return limparDiagTexto(seg);
  }).join('|');
  const DIAG_ESTRUTURA = new Set(['maioresChaves', 'chavesFaltando', 'chave']);
  const sanitizarDiagValor = (v, prof = 0) => {
    if (typeof v === 'string') return limparDiagTexto(v);
    if (Array.isArray(v)) return prof >= 12 ? [] : v.map(el => sanitizarDiagValor(el, prof + 1));
    if (v && typeof v === 'object') {
      if (prof >= 12) return {};
      const out = {};
      for (const [k, val] of Object.entries(v)) {
        if (DIAG_ESTRUTURA.has(k) && k === 'chave' && typeof val === 'string') {
          out[k] = ehIdSegredoDiag(val) ? '[oculto]' : limparDiagTexto(val);
        } else {
          out[k] = (!DIAG_ESTRUTURA.has(k) && ehNomeSegredoDiag(k)) ? '[oculto]' : sanitizarDiagValor(val, prof + 1);
        }
      }
      return out;
    }
    return v;
  };
  return sanitizarDiagValor({
    geradoEm: new Date().toISOString(),
    quedaBloqueada,
    online: typeof navigator === 'undefined' ? null : navigator.onLine,
    contaConectada: typeof fbUser !== 'undefined' && !!fbUser,
    statusSync: document.getElementById('syncDot')?.dataset.state || 'off',
    biblioteca: {total: itens.length, porCat, concluidos, semCapa, semNotaConcluido},
    documento: {bytes: docBytes, limite: docLimite, pct: Math.round(docBytes / docLimite * 100), secoes, conquistasSeparadas: conqSeparadas, itensSeparados, colecoes: colecoesDiag},
    conquistas: {
      steam: steam.length, psn: psn.length, comLista: comLista.length, soResumo: soResumo.length, pendentes,
      ultimaSteam: typeof steamScanInfo !== 'undefined' ? steamScanInfo.ultimoEm : null,
      ultimaPsn: typeof psnScanInfo !== 'undefined' ? psnScanInfo.ultimoEm : null,
      pastaSteam: typeof steamPermEstado !== 'undefined' ? steamPermEstado : 'sem-pasta',
      workerPsnConfigurado: !!(typeof conquistasCfg !== 'undefined' && conquistasCfg.psnWorker)
    },
    armazenamentoLocal: {
      bytes: localBytes,
      modo: persInfo ? persInfo.modo : 'localStorage',
      bytesIndexedDB: persInfo ? persInfo.bytesIndexedDB : 0,
      bytesLocalStorage: persInfo ? persInfo.bytesLocalStorage : localBytes,
      bytesPendentes: persInfo ? (persInfo.bytesPendentes || 0) : 0,
      migradoEm: persInfo ? persInfo.migradoEm : null,
      adotadoEm: persInfo ? (persInfo.adotadoEm || null) : null,
      persistente: persInfo ? persInfo.persistente : null,
      divergencias: persInfo ? (persInfo.divergencias || []) : [],
      copiasDivergentes: persInfo ? (persInfo.copiasDivergentes || []) : [],
      outraAba: persInfo ? (persInfo.outraAba || null) : null,
      chavesFaltando: persInfo ? (persInfo.chavesFaltando || []) : [],
      falhasDetalhe: persInfo ? (persInfo.falhasDetalhe || []) : [],
      erroPersistencia: persInfo ? persInfo.erro : null,
      maioresChaves: localChaves.slice(0, 6)
    },
    detalheConquistas: Object.entries(mapa).map(([id, e]) => ({
      id: ehIdSegredoDiag(id) ? '[oculto]' : limparDiagTexto(id), n: e.n || '', done: Number(e.done || 0), tot: Number(e.tot || 0),
      achs: Array.isArray(e.achs) ? e.achs.length : 0,
      desbloq: Array.isArray(e.achs) ? e.achs.filter(a => a && a[5]).length : 0
    })).sort((a, b) => (b.tot - b.done) - (a.tot - a.done)),
    detalheSteamLocal: (typeof steamLocal !== 'undefined' && steamLocal && typeof steamLocal === 'object')
      ? Object.entries(steamLocal).map(([id, e]) => ({
          id: ehIdSegredoDiag(id) ? '[oculto]' : limparDiagTexto(id), n: e?.n || '', done: Number(e?.done || 0), tot: Number(e?.tot || 0),
          desbloq: Array.isArray(e?.achs) ? e.achs.filter(a => a && a[5]).length : 0
        }))
      : [],
    conflitos: podarConflitosDiag().slice(-10).map(c => {
      const campo = String(c?.caminho || '').split('|').pop() || '';
      if (ehNomeSegredoDiag(campo)) return {...c, caminho: limparCaminhoDiag(c.caminho), local: '[oculto]', remoto: '[oculto]'};
      return {...c, caminho: limparCaminhoDiag(c.caminho), local: sanitizarDiagValor(c.local), remoto: sanitizarDiagValor(c.remoto)};
    }),
    avisos
  });
}

function diagLinha(rotulo, valor){
  return `<div class="diag-linha"><span>${esc(rotulo)}</span><b>${esc(String(valor))}</b></div>`;
}

function renderDiagnostico(){
  const grid = document.getElementById('grid');
  if (!grid) return;
  const d = coletarDiagnostico();
  const statusSync = {ok: 'Sincronizado', syncing: 'Sincronizando…', err: 'Erro na sincronização', off: 'Desconectado'}[d.statusSync] || d.statusSync;
  const secoesDoc = d.documento.secoes.filter(s => s.noDocPrincipal !== false);
  const secoesFora = d.documento.secoes.filter(s => s.noDocPrincipal === false);
  const secoesHtml = secoesDoc.map(s => {
    const pct = d.documento.bytes ? Math.min(100, Math.max(1, Math.round(s.bytes / d.documento.bytes * 100))) : 0;
    return `<div class="diag-barra"><div class="diag-barra-topo"><span>${esc(s.nome)}</span><b>${diagFmtBytes(s.bytes)}</b></div><div class="diag-trilho"><span style="width:${pct}%"></span></div></div>`;
  }).join('') + secoesFora.map(s => `<div style="margin-top:10px">${diagLinha(`${s.nome} (docs próprios)`, diagFmtBytes(s.bytes))}</div>`).join('');
  const avisosHtml = d.avisos.length
    ? `<ul class="diag-avisos">${d.avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul>`
    : '<p class="diag-ok">Nenhum aviso no momento. Está tudo em ordem.</p>';

  grid.innerHTML = `<section class="diag">
    <div class="diag-acoes">
      <button class="btn" type="button" data-diag-acao="atualizar">Atualizar diagnóstico</button>
      <button class="btn" type="button" data-diag-acao="exportar">Exportar diagnóstico (sem chaves)</button>
      ${d.quedaBloqueada ? '<button class="btn" type="button" data-diag-acao="revisar-queda">Revisar queda bloqueada</button>' : ''}
    </div>
    <div class="diag-grade">
      <article class="diag-card">
        <h2>Sincronização</h2>
        ${diagLinha('Versão do Hub', (document.getElementById('hub-versao')?.textContent || '').replace('Versão do Hub: ', '') || '—')}
        ${diagLinha('Conexão', d.online ? 'Online' : 'Offline')}
        ${diagLinha('Conta Google', d.contaConectada ? 'Conectada' : 'Não conectada')}
        ${diagLinha('Estado', statusSync)}
        ${(typeof syncUltimoErro !== 'undefined' && syncUltimoErro) ? diagLinha('Último erro', syncUltimoErro) : ''}
        ${diagLinha('Documento principal', `${diagFmtBytes(d.documento.bytes)} de 1 MB (${d.documento.pct}%)`)}
        ${diagLinha('Itens da biblioteca', d.documento.itensSeparados ? `${d.documento.colecoes.itens.documentos.toLocaleString('pt-BR')} docs próprios · ${diagFmtBytes(d.documento.colecoes.itens.bytes)}` : 'No documento principal')}
        ${diagLinha('Conquistas', d.documento.conquistasSeparadas ? `${d.documento.colecoes.conquistas.documentos.toLocaleString('pt-BR')} docs próprios · ${diagFmtBytes(d.documento.colecoes.conquistas.bytes)}` : 'No documento principal')}
        <div class="diag-trilho diag-trilho-grande"><span style="width:${Math.min(100, d.documento.pct)}%"></span></div>
        ${secoesHtml}
      </article>
      <article class="diag-card">
        <h2>Biblioteca</h2>
        ${diagLinha('Mídias no total', d.biblioteca.total)}
        ${diagLinha('Jogos', d.biblioteca.porCat.jogo)}
        ${diagLinha('Audiovisual', d.biblioteca.porCat.audiovisual)}
        ${diagLinha('Leitura', d.biblioteca.porCat.livro)}
        ${diagLinha('Concluídas', d.biblioteca.concluidos)}
        ${diagLinha('Sem capa', d.biblioteca.semCapa)}
        ${diagLinha('Concluídas sem nota', d.biblioteca.semNotaConcluido)}
      </article>
      <article class="diag-card">
        <h2>Conquistas</h2>
        ${diagLinha('Jogos Steam', d.conquistas.steam)}
        ${diagLinha('Jogos PlayStation', d.conquistas.psn)}
        ${diagLinha('Com lista completa', d.conquistas.comLista)}
        ${diagLinha('Só com resumo', d.conquistas.soResumo)}
        ${diagLinha('Aguardando lista', d.conquistas.pendentes)}
        ${diagLinha('Última leitura Steam', diagData(d.conquistas.ultimaSteam))}
        ${diagLinha('Última sincronização PSN', diagData(d.conquistas.ultimaPsn))}
        ${diagLinha('Pasta Steam neste aparelho', d.conquistas.pastaSteam)}
        ${diagLinha('Worker PSN configurado', d.conquistas.workerPsnConfigurado ? 'Sim' : 'Não')}
      </article>
      <article class="diag-card">
        <h2>Este aparelho</h2>
        ${diagLinha('Dados locais neste aparelho', diagFmtBytes(d.armazenamentoLocal.bytes))}
        ${diagLinha('Guardados em', d.armazenamentoLocal.modo === 'indexeddb' ? 'IndexedDB (sem o teto do localStorage)' : (d.armazenamentoLocal.modo === 'erro' ? 'IndexedDB inacessível — veja os avisos' : 'localStorage (IndexedDB indisponível)'))}
        ${d.armazenamentoLocal.modo === 'indexeddb' ? diagLinha('No IndexedDB (confirmado)', diagFmtBytes(d.armazenamentoLocal.bytesIndexedDB)) + diagLinha('Restante no localStorage', diagFmtBytes(d.armazenamentoLocal.bytesLocalStorage)) : ''}
        ${d.armazenamentoLocal.bytesPendentes ? diagLinha('Ainda não confirmado no banco', diagFmtBytes(d.armazenamentoLocal.bytesPendentes)) : ''}
        ${d.armazenamentoLocal.migradoEm ? diagLinha('Migrado pro IndexedDB em', diagData(d.armazenamentoLocal.migradoEm)) : ''}
        ${d.armazenamentoLocal.modo === 'indexeddb' ? diagLinha('Proteção contra limpeza do navegador', d.armazenamentoLocal.persistente === true ? 'Ativa (storage.persist concedido)' : d.armazenamentoLocal.persistente === false ? 'Não concedida pelo navegador' : 'Desconhecida') : ''}
        ${d.armazenamentoLocal.modo !== 'indexeddb' && d.armazenamentoLocal.erroPersistencia ? diagLinha('Motivo', d.armazenamentoLocal.erroPersistencia) : ''}
        ${d.armazenamentoLocal.maioresChaves.map(c => diagLinha(c.chave + (c.onde ? ' · ' + c.onde : ''), diagFmtBytes(c.bytes))).join('')}
        ${diagLinha('Espaço do navegador', 'calculando…')}
      </article>
      <article class="diag-card diag-card-largo">
        <h2>Avisos</h2>
        ${avisosHtml}
      </article>
      ${d.armazenamentoLocal.copiasDivergentes && d.armazenamentoLocal.copiasDivergentes.length ? `<article class="diag-card diag-card-largo">
        <h2>Cópias divergentes preservadas</h2>
        <p class="diag-ok">Edição de aba antiga que NÃO entrou nos dados atuais. Restaurar grava a cópia por cima da chave atual e recarrega a página.</p>
        <ul class="diag-avisos">${d.armazenamentoLocal.copiasDivergentes.map(c => `<li>${esc(c.original)} (${esc(diagFmtBytes(c.bytes))}) <button class="link" type="button" data-diag-acao="restaurar-divergente" data-chave="${esc(c.chave)}">Restaurar esta cópia</button></li>`).join('')}</ul>
      </article>` : ''}
      ${d.conflitos.length ? `<article class="diag-card diag-card-largo">
        <div class="diag-card-topo">
          <h2>Conflitos de sincronização resolvidos</h2>
          <button class="link" type="button" data-diag-acao="limpar-conflitos">Limpar histórico</button>
        </div>
        <ul class="diag-avisos">${d.conflitos.map((c, i) => `<li>${esc(rotuloConflito(c))} — venceu ${c.vencedor === 'local' ? 'este aparelho' : c.vencedor === 'remoto' ? 'o outro aparelho' : esc(String(c.vencedor || ''))} em ${esc(diagData(c.em))}. ${c.vencedor === 'local' || c.vencedor === 'remoto' ? `<button class="link" type="button" data-diag-conflito="${i}">Restaurar o valor que perdeu</button>` : ''} <button class="link diag-dispensar" type="button" data-diag-dispensar="${i}" aria-label="Dispensar este aviso" title="Dispensar este aviso">×</button></li>`).join('')}</ul>
        <p class="diag-ok" style="margin-top:10px">Avisos com mais de 30 dias somem sozinhos.</p>
      </article>` : ''}
    </div>
  </section>`;

  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(est => {
      const linhas = grid.querySelectorAll('.diag-linha');
      const alvo = [...linhas].find(l => l.querySelector('span')?.textContent === 'Espaço do navegador');
      if (alvo && est.usage != null) alvo.querySelector('b').textContent = diagFmtBytes(est.usage) + (est.quota ? ' de ' + diagFmtBytes(est.quota) : '');
    }).catch(() => {});
  }
}

function exportarDiagnostico(){
  const dados = coletarDiagnostico();
  const blob = new Blob([JSON.stringify(dados, null, 2)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'hub-diagnostico-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Diagnóstico exportado, sem nenhuma chave.');
}

/* Restaura o valor perdedor de um conflito registrado. */
function restaurarConflito(indice){
  const lista = podarConflitosDiag().slice(-10);
  const c = lista[indice];
  if (!c) return;
  const [secao, entidade, campo] = typeof syncSplitCaminho === 'function'
    ? syncSplitCaminho(c.caminho)
    : (() => {
        const s = String(c.caminho || ''), p1 = s.indexOf('|'), p2 = s.lastIndexOf('|');
        return (p1 < 0 || p2 <= p1) ? [s, '', ''] : [s.slice(0, p1), s.slice(p1 + 1, p2), s.slice(p2 + 1)];
      })();
  if (campo === '__excluido') return toast('Conflitos de exclusão devem ser ajustados editando ou removendo o item manualmente.');
  if (campo === 'key' || campo === 'id') return toast('Conflito de identidade do item: ajuste editando o item manualmente.');
  if ((secao === 'edicoes' || secao === 'capas')
      && typeof syncCarimbos !== 'undefined' && syncCarimbos
      && Number(syncCarimbos[`novos|${entidade}|__excluido`]) > 0
      && !(typeof novos !== 'undefined' && Array.isArray(novos)
        && novos.some(x => String(x.key || x.id) === entidade))) {
    return toast('Esse item foi excluído; não dá pra restaurar.');
  }
  const perdedor = c.vencedor === 'local' ? c.remoto : c.local;
  if (secao === 'guarda') return toast('Registro da guarda de proteção — verifique o estado da biblioteca antes de sobrescrever.');
  if (campo === '__proto__') return;
  const definir = (obj, k, v) => Object.defineProperty(obj, k,
    {value: v, enumerable: true, writable: true, configurable: true});
  /* Perdedor null = campo nao existia do lado perdedor: restaurar apaga o
     campo em vez de gravar null (null gravado vira valor sincronizado). */
  const definirOuApagar = (obj, k, v) => { if (v === null) delete obj[k]; else definir(obj, k, v); };
  if (secao === 'edicoes') {
    /* Entidade 'toString' não pode escrever na função herdada. */
    if (!Object.hasOwn(edicoes, entidade) || !edicoes[entidade] || typeof edicoes[entidade] !== 'object') {
      definir(edicoes, entidade, {});
    }
    definirOuApagar(edicoes[entidade], campo, perdedor);
    gravarEdicoes();
  }
  else if (secao === 'capas') { definirOuApagar(capas, entidade, perdedor); gravarJSON(CAPAS_KEY, capas); }
  else if (secao === 'perfil') { definirOuApagar(perfil, campo, perdedor); gravarJSON(PERFIL_KEY, perfil); }
  else if (secao === 'fontes') { definirOuApagar(configFontes, campo, perdedor); if (typeof normalizarFontes === 'function') normalizarFontes(); gravarFontes(); }
  else if (secao === 'novos' || secao === 'colecoes') {
    const listaItens = secao === 'novos' ? novos : colecoes;
    const item = listaItens.find(x => (x.key || x.id) === entidade);
    if (!item) return toast('Esse item não existe mais; não dá pra restaurar.');
    definirOuApagar(item, campo, perdedor);
    gravarJSON(secao === 'novos' ? NOVOS_KEY : COLECOES_KEY, listaItens);
  } else return;
  const idxReal = typeof syncConflitos !== 'undefined' ? syncConflitos.indexOf(c) : -1;
  if (idxReal >= 0) {
    syncConflitos.splice(idxReal, 1);
    if (typeof gravarSyncLocal === 'function') gravarSyncLocal();
  }
  recarregarItens();
  toast('Valor restaurado. Ele sincroniza como uma edição nova.');
  renderDiagnostico();
}
