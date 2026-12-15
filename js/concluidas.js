/* ---------- perfil, backup e ações em massa ---------- */
function estatisticas(){
  const r = {total: ITEMS.length, concl: 0, and: 0, notaSoma: 0, notaN: 0, cats: {}, anos: {}};
  for (const i of ITEMS){
    const g = grupo(i);
    const c = r.cats[i.c] || (r.cats[i.c] = {total: 0, concl: 0});
    c.total++;
    if (g === 'concluido') { r.concl++; c.concl++; }
    else if (g === 'andamento') r.and++;
    if (i.n != null) { r.notaSoma += i.n; r.notaN++; }
    if (g === 'concluido' && i.k && i.k.length >= 4) {
      const a = i.k.slice(0, 4), m = parseInt(i.k.slice(5, 7), 10);
      const ano = r.anos[a] || (r.anos[a] = {meses: Array(12).fill(0), total: 0});
      ano.total++;
      if (m >= 1 && m <= 12) ano.meses[m - 1]++;
    }
  }
  return r;
}
const NOTAS = [[10,'Obra-prima'],[9,'Excelente'],[8,'Muito bom'],[7,'Bom'],[6,'Ok'],[5,'Mediano'],[4,'Fraco'],[3,'Ruim'],[2,'Muito ruim'],[1,'Insultante']];
const NOTA_TXT = n => { const x = NOTAS.find(([v]) => v === n); return x ? x[1] : ''; };
const MESES_NOME = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const MESES_CURTO = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
let conclUI = {ano: null, cat: 'todos', mes: null};
let ultimoGraficoId = '';
function curvaSuaveSVG(pts, minY, maxY){
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  const n = pts.length;
  const dy = Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const prev = pts[i].y - pts[i - 1].y;
    const next = pts[i + 1].y - pts[i].y;
    dy[i] = (prev * next <= 0) ? 0 : (pts[i + 1].y - pts[i - 1].y) / 2;
  }
  dy[0] = (pts[1].y - pts[0].y) * 0.4;
  dy[n - 1] = (pts[n - 1].y - pts[n - 2].y) * 0.4;
  const clampY = y => Math.max(minY, Math.min(maxY, y));
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    const step = (p1.x - p0.x) / 3;
    const c1y = clampY(p0.y + dy[i] / 3);
    const c2y = clampY(p1.y - dy[i + 1] / 3);
    d += ` C${(p0.x + step).toFixed(1)},${c1y.toFixed(1)} ${(p1.x - step).toFixed(1)},${c2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}
function iniciarGraficoConcl(meses, pts, animar){
  const wrap = document.getElementById('sgWrap');
  const line = document.getElementById('sgLine');
  const tip = document.getElementById('sgTip');
  const guide = document.getElementById('sgGuide');
  if (!wrap || !line) return;
  try {
    const len = line.getTotalLength();
    wrap.style.setProperty('--sg-len', Math.ceil(len) + 'px');
    if (animar) {
      wrap.classList.remove('is-anim');
      void wrap.offsetWidth;
      wrap.classList.add('is-anim');
    }
  } catch (e) {}
  const mostrarTip = idx => {
    const p = pts[idx];
    if (!p || !tip || !guide) return;
    tip.innerHTML = `<b>${esc(MESES_NOME[idx])}</b><small>${meses[idx]} ${meses[idx] === 1 ? 'item' : 'itens'}</small>`;
    const wrapW = wrap.clientWidth || 0;
    const tipW = tip.offsetWidth || 0;
    if (wrapW > 0 && tipW > 0) {
      const half = tipW / 2, pad = 4;
      const rawX = (p.x / 720) * wrapW;
      const clampedX = Math.max(half + pad, Math.min(wrapW - half - pad, rawX));
      tip.style.left = clampedX.toFixed(1) + 'px';
    } else {
      tip.style.left = (p.x / 720 * 100).toFixed(2) + '%';
    }
    tip.style.top = (p.y / 220 * 100).toFixed(2) + '%';
    tip.classList.add('on');
    guide.setAttribute('x1', p.x.toFixed(1));
    guide.setAttribute('x2', p.x.toFixed(1));
    guide.classList.add('on');
  };
  const restaurarTip = () => {
    if (conclUI.mes != null) { mostrarTip(conclUI.mes); return; }
    if (tip) tip.classList.remove('on');
    if (guide) guide.classList.remove('on');
  };
  wrap.querySelectorAll('.sg-pt').forEach(pt => {
    const idx = Number(pt.dataset.mes);
    pt.addEventListener('pointerenter', () => mostrarTip(idx));
    pt.addEventListener('focus', () => mostrarTip(idx));
    pt.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        conclUI.mes = conclUI.mes === idx ? null : idx;
        render();
      }
    });
  });
  wrap.addEventListener('pointerleave', restaurarTip);
  restaurarTip();
}
function resumoAno(ano){
  const todosAno = ITEMS.filter(i => grupo(i) === 'concluido' && i.k && i.k.slice(0, 4) === ano);
  const porCat = {jogo: 0, audiovisual: 0, livro: 0};
  const meses = Array(12).fill(0);
  todosAno.forEach(i => {
    if (porCat[i.c] != null) porCat[i.c]++;
    const m = parseInt(i.k.slice(5, 7), 10);
    if (m >= 1 && m <= 12) meses[m - 1]++;
  });
  const comNota = todosAno.filter(i => i.n != null);
  const media = comNota.length ? (comNota.reduce((s, i) => s + Number(i.n), 0) / comNota.length).toFixed(1).replace('.', ',') : '—';
  let melhorMesIdx = -1, melhorMesQtd = 0;
  meses.forEach((q, idx) => { if (q > melhorMesQtd) { melhorMesQtd = q; melhorMesIdx = idx; } });
  const notas10 = todosAno.filter(i => Number(i.n) === 10).length;
  const platinados = todosAno.filter(i => atual(i) === 'Platinado').length;
  const top3 = [...todosAno].filter(i => i.n != null).sort((a, b) => (b.n - a.n) || b.k.localeCompare(a.k)).slice(0, 3);
  return {ano, todosAno, total: todosAno.length, porCat, media, avaliados: comNota.length, meses, melhorMesIdx, melhorMesQtd, notas10, platinados, top3};
}
function renderConcluidas(){
  const concl = ITEMS.filter(i => grupo(i) === 'concluido' && i.k).sort((a, b) => b.k.localeCompare(a.k));
  const anos = [...new Set(concl.map(i => i.k.slice(0, 4)))].sort().reverse();
  if (!conclUI.ano || !anos.includes(conclUI.ano)) conclUI.ano = anos[0] || String(new Date().getFullYear());
  const res = resumoAno(conclUI.ano);
  const doAno = concl.filter(i => i.k.slice(0, 4) === conclUI.ano && (conclUI.cat === 'todos' || i.c === conclUI.cat));
  const meses = Array(12).fill(0);
  doAno.forEach(i => { const m = parseInt(i.k.slice(5, 7), 10); if (m >= 1 && m <= 12) meses[m - 1]++; });
  const max = Math.max(1, ...meses);
  const mesItens = conclUI.mes == null ? [] : doAno.filter(i => parseInt(i.k.slice(5, 7), 10) === conclUI.mes + 1).sort((a, b) => a.k.localeCompare(b.k));
  const ultima = concl[0];
  const catOpts = [['todos','Todas'],['jogo','Jogos'],['audiovisual','Audiovisual'],['livro','Leitura']]
    .map(([k, l]) => `<option value="${k}"${conclUI.cat === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const corLinha = {jogo:'var(--jogo)', audiovisual:'var(--av)', livro:'var(--livro)', todos:'var(--jogo)'}[conclUI.cat] || 'var(--jogo)';
  const W = 720, H = 220, padL = 36, padR = 20, padT = 22, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB, baseY = H - padB;
  const pts = meses.map((n, idx) => ({
    x: padL + (idx / 11) * plotW,
    y: baseY - (n / max) * plotH
  }));
  const dLine = curvaSuaveSVG(pts, padT, baseY);
  const dArea = dLine ? `${dLine} L${pts[11].x.toFixed(1)},${baseY} L${pts[0].x.toFixed(1)},${baseY} Z` : '';
  const gridVals = [...new Set([max, Math.round(max * 2 / 3), Math.round(max / 3), 0])];
  const grafId = conclUI.ano + '|' + conclUI.cat;
  const animar = grafId !== ultimoGraficoId;
  ultimoGraficoId = grafId;

  const catResumo = [
    ['jogo', 'Jogos', 'var(--jogo)', res.porCat.jogo],
    ['audiovisual', 'Audiovisual', 'var(--av)', res.porCat.audiovisual],
    ['livro', 'Leitura', 'var(--livro)', res.porCat.livro]
  ];
  const destaquesSub = [
    res.notas10 ? `${res.notas10} nota${res.notas10 > 1 ? 's' : ''} 10` : '',
    res.platinados ? `${res.platinados} platinado${res.platinados > 1 ? 's' : ''}` : ''
  ].filter(Boolean).join(' · ') || 'Sem notas 10 ou platinas ainda';

  document.getElementById('grid').innerHTML = `
    <div class="concl-view">
      <div class="retro-bloco glass">
        <div class="retro-head">
          <h3>Resumo de ${esc(conclUI.ano)}</h3>
        </div>
        ${res.total ? `
          <div class="retro-kpis">
            <div class="retro-kpi">
              <small>Concluídas no ano</small>
              <b>${res.total}</b>
              <span>${res.porCat.jogo}J · ${res.porCat.audiovisual}A · ${res.porCat.livro}L</span>
            </div>
            <div class="retro-kpi">
              <small>Nota média</small>
              <b>${res.media === '—' ? '—' : `★ ${res.media}`}</b>
              <span>${res.avaliados} avaliada(s)</span>
            </div>
            <div class="retro-kpi">
              <small>Mês mais ativo</small>
              <b>${res.melhorMesIdx >= 0 ? MESES_NOME[res.melhorMesIdx] : '—'}</b>
              <span>${res.melhorMesQtd} concluída(s)</span>
            </div>
            <div class="retro-kpi">
              <small>Destaques</small>
              <b>${res.notas10 + res.platinados}</b>
              <span>${esc(destaquesSub)}</span>
            </div>
          </div>
          <div class="retro-bar" aria-hidden="true">
            ${catResumo.filter(([, , , n]) => n > 0).map(([, , cor, n]) => `<i style="width:${(n / res.total * 100).toFixed(2)}%;background:${cor}"></i>`).join('')}
          </div>
          <div class="retro-leg">
            ${catResumo.map(([, nome, cor, n]) => `<span><i style="background:${cor}"></i>${esc(nome)}: ${n}</span>`).join('')}
          </div>
          ${res.top3.length ? `
            <div class="retro-top">
              ${res.top3.map((it, idx) => {
                const cp = capaDe(it);
                return `<button type="button" class="retro-top-item" data-key="${esc(it.key)}">
                  <span class="retro-top-rank">#${idx + 1}</span>
                  ${cp ? `<img class="retro-top-thumb" src="${esc(cp)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="retro-top-thumb retro-top-ph">${esc(it.t.charAt(0).toUpperCase())}</span>`}
                  <span class="retro-top-info"><b>${esc(it.t)}</b><small>${esc(tipoOf(it) || CATS[it.c]?.label || '')}</small></span>
                  <span class="retro-top-nota">★ ${fmtNota(it.n)}</span>
                </button>`;
              }).join('')}
            </div>
          ` : ''}
        ` : `<p class="hint" style="margin:0">Nenhuma mídia concluída com data em ${esc(conclUI.ano)} ainda.</p>`}
      </div>
      <div class="concl-bloco glass">
        <div class="concl-cab">
          <h3>Concluídas por mês</h3>
          <div class="concl-filtros">
            <select id="catConcl" class="field" aria-label="Categoria">${catOpts}</select>
            <select id="anoConcl" class="field" aria-label="Ano">${(anos.length ? anos : [conclUI.ano]).map(a => `<option${a === conclUI.ano ? ' selected' : ''}>${a}</option>`).join('')}</select>
          </div>
        </div>
        <p class="hint">${doAno.length} concluída(s) em ${esc(conclUI.ano)}. Toque em um mês do gráfico para ver as capas abaixo.</p>
        <div class="sg-wrap" id="sgWrap" style="--sg-color:${corLinha}">
          <div class="sg-tip" id="sgTip" aria-hidden="true"></div>
          <svg class="sg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de concluídas por mês">
            <defs>
              <linearGradient id="sgGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${corLinha}" stop-opacity=".34"/>
                <stop offset="100%" stop-color="${corLinha}" stop-opacity="0"/>
              </linearGradient>
            </defs>
            ${gridVals.map(v => {
              const y = (baseY - (v / max) * plotH).toFixed(1);
              return `<line class="sg-grid" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/><text class="sg-axis" x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end">${v}</text>`;
            }).join('')}
            <line class="sg-guide" id="sgGuide" x1="0" y1="${padT}" x2="0" y2="${baseY}"/>
            <path class="sg-area" d="${dArea}" fill="url(#sgGrad)"/>
            <path class="sg-line" id="sgLine" d="${dLine}"/>
            ${pts.map((p, idx) => {
              const ativo = conclUI.mes === idx;
              return `<g class="sg-pt${ativo ? ' ativo' : ''}" data-mes="${idx}" tabindex="0" role="button" aria-label="${MESES_NOME[idx]}: ${meses[idx]} concluída(s)">
                <rect class="sg-hit" x="${(p.x - plotW / 24).toFixed(1)}" y="${padT - 10}" width="${(plotW / 12).toFixed(1)}" height="${plotH + 36}"/>
                <circle class="sg-glow" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${ativo ? 12 : 10}"/>
                <circle class="sg-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${ativo ? 6 : 4.5}"/>
                <text class="sg-lbl" x="${p.x.toFixed(1)}" y="${H - 8}">${MESES_CURTO[idx]}</text>
              </g>`;
            }).join('')}
          </svg>
        </div>
        ${ultima ? `<p class="concl-ultima">Última conclusão: <b>${esc(ultima.t)}</b> · ${esc(fmtData(ultima.k))}</p>` : ''}
      </div>
      ${(() => {
        const notaCounts = Array(10).fill(0);
        let totalAval = 0;
        const platMap = new Map();
        doAno.forEach(i => {
          if (i.n != null) {
            const ni = Math.max(1, Math.min(10, Math.round(Number(i.n))));
            notaCounts[ni - 1]++;
            totalAval++;
          }
          if (i.onde) {
            String(i.onde).split(/[,/]+/).map(x => x.trim()).filter(Boolean).forEach(p => {
              const k = p.toLowerCase();
              const prev = platMap.get(k);
              platMap.set(k, {nome: prev ? prev.nome : p, qtd: (prev ? prev.qtd : 0) + 1});
            });
          }
        });
        const maxNotaCnt = Math.max(1, ...notaCounts);
        const platsOrd = [...platMap.values()].sort((a, b) => b.qtd - a.qtd || cmpOrd(a.nome, b.nome));
        const platsTop = platsOrd.slice(0, 7);
        const outrasQtd = platsOrd.slice(7).reduce((s, p) => s + p.qtd, 0);
        if (outrasQtd > 0) platsTop.push({nome: 'Outras', qtd: outrasQtd});
        const maxPlat = platsTop[0] ? platsTop[0].qtd : 1;
        return `
          <div class="concl-extras" style="--sg-color:${corLinha}">
            <div class="concl-stat-card glass">
              <h3>Distribuição de notas</h3>
              ${totalAval ? `
                <div class="nota-dist" role="img" aria-label="Distribuição de notas de 1 a 10">
                  ${notaCounts.map((cnt, idx) => {
                    const pctH = Math.round((cnt / maxNotaCnt) * 100);
                    return `<div class="nota-col">
                      <span class="nota-cnt">${cnt || ''}</span>
                      <div class="nota-bar-wrap"><div class="nota-bar${cnt === 0 ? ' is-zero' : ''}${cnt > 0 && cnt === maxNotaCnt ? ' is-max' : ''}" style="height:${Math.max(6, pctH)}%"></div></div>
                      <span class="nota-lbl">${idx + 1}</span>
                    </div>`;
                  }).join('')}
                </div>
              ` : '<p class="saude-vazio" style="margin:0">Nenhuma mídia avaliada neste recorte.</p>'}
            </div>
            <div class="concl-stat-card glass">
              <h3>Plataformas mais usadas</h3>
              ${platsTop.length ? `
                <div class="plat-lista">
                  ${platsTop.map(p => {
                    const pctP = Math.round((p.qtd / Math.max(1, doAno.length)) * 100);
                    return `<div class="plat-row">
                      <div class="plat-top"><b>${esc(p.nome)}</b><small>${p.qtd} · ${pctP}%</small></div>
                      <div class="plat-bar"><i style="width:${Math.max(4, Math.round((p.qtd / maxPlat) * 100))}%"></i></div>
                    </div>`;
                  }).join('')}
                </div>
              ` : '<p class="saude-vazio" style="margin:0">Preencha o campo “Onde” para ver o ranking de plataformas.</p>'}
            </div>
          </div>`;
      })()}
      ${conclUI.mes != null ? `
        <div class="concl-mes-wrap">
          <div class="concl-mes-head">
            <h4>${MESES_NOME[conclUI.mes]} <span>${mesItens.length}</span></h4>
            <button type="button" class="link" data-mes-fechar>Ocultar</button>
          </div>
          ${mesItens.length ? `<div class="grid">${mesItens.map(card).join('')}</div>` : '<p class="saude-vazio">Nada concluído neste mês.</p>'}
        </div>
      ` : ''}
    </div>`;
  melhorarSelects(document.getElementById('grid'));
  iniciarGraficoConcl(meses, pts, animar);
}
function iniciarConcluidas(){
  document.getElementById('grid').addEventListener('change', e => {
    if (e.target.id === 'anoConcl') { conclUI.ano = e.target.value; conclUI.mes = null; render(); }
    if (e.target.id === 'catConcl') { conclUI.cat = e.target.value; conclUI.mes = null; render(); }
  });
}
function conclClique(e){
  if (e.target.closest('[data-mes-fechar]')) { conclUI.mes = null; render(); return true; }
  const m = e.target.closest('[data-mes]');
  if (m) { const idx = parseInt(m.dataset.mes, 10); conclUI.mes = conclUI.mes === idx ? null : idx; render(); return true; }
  return false;
}
/* Backup SEM segredos: chaves de API e chave do Worker PSN ficam só neste aparelho.
   Função pura, testada em testes/smoke.mjs. */
function montarBackup(d){
  const cfg = {...(d.conquistasCfg || {})};
  delete cfg.psnKey;
  const perfilSrc = d.perfil && typeof d.perfil === 'object' ? d.perfil : {};
  const perfilLimpo = perfilSrc.coresAbas ? {coresAbas: perfilSrc.coresAbas} : {};
  if (Object.hasOwn(perfilSrc, 'naoDuplicados') && typeof normalizarNaoDuplicados === 'function') {
    const marcas = normalizarNaoDuplicados(perfilSrc.naoDuplicados);
    if (marcas !== undefined) perfilLimpo.naoDuplicados = marcas;
  }
  return {
    versao: 2, escalaNotas: 10, exportado: new Date().toISOString(),
    edicoes: d.edicoes, novos: d.novos, capas: d.capas, fontes: d.fontes,
    perfil: perfilLimpo, colecoes: d.colecoes, conquistas: d.conquistas,
    conquistasCfg: cfg
  };
}
function exportarBackup(){
  const dados = montarBackup({edicoes, novos, capas, fontes: configFontes, perfil, colecoes, conquistas: conquistasSync, conquistasCfg});
  const blob = new Blob([JSON.stringify(dados, null, 2)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'hub-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Backup exportado, sem nenhuma chave.');
}
const PROIBIDAS_MAPA = new Set(['__proto__', 'constructor', 'prototype']);
const FONTES_CONHECIDAS = new Set(['tmdb', 'omdb', 'igdb', 'jikan', 'anilist', 'mangadex', 'openlibrary', 'googlebooks']);
function sanitizarFontes(raw, baseFontes = null){
  const baseOrdem = Array.isArray(baseFontes?.ordem) ? baseFontes.ordem.filter(x => typeof x === 'string' && FONTES_CONHECIDAS.has(x)) : [];
  const baseOn = (baseFontes?.on && typeof baseFontes.on === 'object' && !Array.isArray(baseFontes.on)) ? baseFontes.on : {};
  const on = {};
  FONTES_CONHECIDAS.forEach(id => {
    if (Object.hasOwn(baseOn, id)) on[id] = !!baseOn[id];
  });
  let ordem = [...new Set(baseOrdem)];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Array.isArray(raw.ordem)) {
      const filtrada = [...new Set(raw.ordem.filter(x => typeof x === 'string' && FONTES_CONHECIDAS.has(x)))];
      ordem = [...filtrada, ...[...FONTES_CONHECIDAS].filter(id => !filtrada.includes(id))];
    }
    if (raw.on && typeof raw.on === 'object' && !Array.isArray(raw.on)) {
      for (const [fk, fv] of Object.entries(raw.on)) {
        if (FONTES_CONHECIDAS.has(fk)) on[fk] = !!fv;
      }
    }
  }
  return {ordem, on};
}
function clonarCampoSeguro(v, prof = 0){
  if (v === null) return null;
  const tp = typeof v;
  if (tp === 'boolean') return v;
  if (tp === 'number') return Number.isFinite(v) ? v : null;
  if (tp === 'string') return v.slice(0, 20000);
  if (prof >= 4 || tp !== 'object') return undefined;
  if (Array.isArray(v)) {
    const out = [];
    for (let k = 0; k < Math.min(v.length, 2000); k++) {
      const el = clonarCampoSeguro(v[k], prof + 1);
      if (el !== undefined) out.push(el);
    }
    return out;
  }
  const out = {};
  let n = 0;
  for (const [ck, cv] of Object.entries(v)) {
    if (PROIBIDAS_MAPA.has(ck) || typeof ck !== 'string' || ck.length > 160) continue;
    if (++n > 200) break;
    const cl = clonarCampoSeguro(cv, prof + 1);
    if (cl !== undefined) out[ck] = cl;
  }
  return out;
}
function sanitizarColecoes(raw){
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(c => c && typeof c === 'object' && !Array.isArray(c) && (typeof c.nome === 'string' || typeof c.id === 'string'))
    .slice(0, 500)
    .map(c => {
      const outC = {};
      for (const [ck, cv] of Object.entries(c)) {
        if (PROIBIDAS_MAPA.has(ck)) continue;
        if (ck === 'id' && typeof cv === 'string' && !PROIBIDAS_MAPA.has(cv)) outC.id = cv.slice(0, 80);
        else if (ck === 'nome' && typeof cv === 'string') outC.nome = cv.slice(0, 120);
        else if (ck === 'itens' && Array.isArray(cv)) outC.itens = cv.filter(x => typeof x === 'string' && x.length <= 160 && !PROIBIDAS_MAPA.has(x)).slice(0, 2000);
        else {
          const cl = clonarCampoSeguro(cv);
          if (cl !== undefined) outC[ck] = cl;
        }
      }
      return outC;
    });
}
function sanitizarDadosEntrada(d, opts = {}){
  const o = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
  const limparPerfil = typeof limparPerfilMinimo === 'function'
    ? limparPerfilMinimo
    : (p => {
        if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
        const ca = p.coresAbas && typeof p.coresAbas === 'object' && !Array.isArray(p.coresAbas)
          ? limparMapaSeguro(p.coresAbas)
          : {};
        const outP = Object.keys(ca).length ? {coresAbas: ca} : {};
        if (Object.hasOwn(p, 'naoDuplicados') && typeof normalizarNaoDuplicados === 'function') {
          const marcas = normalizarNaoDuplicados(p.naoDuplicados);
          if (marcas !== undefined) outP.naoDuplicados = marcas;
        }
        return outP;
      });
  const edicoesLimpas = limparMapaSeguro(o.edicoes, {validarEdicao: true});
  const valNovos = validarItensBackup(o.novos);
  const capasLimpas = limparMapaSeguro(o.capas, {preservarNulos: true});
  const colecoesLimpas = sanitizarColecoes(o.colecoes);
  const perfilLimpo = limparPerfil(o.perfil);
  const fontesLimpas = sanitizarFontes(o.fontes, opts.fontesBase || null);
  let dados = {
    edicoes: edicoesLimpas,
    novos: valNovos.validos,
    capas: capasLimpas,
    colecoes: colecoesLimpas,
    perfil: perfilLimpo,
    fontes: fontesLimpas
  };
  if (o.escalaNotas !== 10 && typeof migrarNotasObjeto === 'function') {
    migrarNotasObjeto(dados.edicoes, dados.novos);
  }
  if (opts.migrarIds && typeof migrarIdsDados === 'function') {
    dados = {...dados, ...migrarIdsDados(dados).dados, fontes: dados.fontes};
  }
  return {dados, descartados: valNovos.descartados};
}
function sanitizarCamposMidia(raw, sub = {}){
  const strLim = (v, max = 300) => (v == null ? null : (typeof v === 'string' ? v.slice(0, max) : undefined));
  const urlLim = v => {
    if (v == null) return null;
    if (typeof v !== 'string') return undefined;
    const s = v.trim();
    return /^https?:\/\//i.test(s) ? s.slice(0, 2048) : null;
  };
  const numFin = (v, min = -Infinity, max = Infinity) => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  for (const [sk, sv] of Object.entries(raw || {})) {
    if (PROIBIDAS_MAPA.has(sk)) continue;
    if (sk === 'n') {
      sub.n = numFin(sv, 0, 10);
    } else if (sk === 't') {
      if (typeof sv === 'string' && sv.trim()) sub.t = sv.trim().slice(0, 300);
    } else if (['tOrd', 's', 'k', 'ini', 'l', 'tipo', 'onde', 'prio', 'base', 'motivo', 'conqPrio'].includes(sk)) {
      const v = strLim(sv, 300);
      if (v !== undefined) sub[sk] = v;
    } else if (sk === 'nota' || sk === 'notas') {
      const v = strLim(sv, 20000);
      if (v !== undefined) sub[sk] = v;
    } else if (sk === 'video' || sk === 'capa' || sk === 'fundo') {
      const v = urlLim(sv);
      if (v !== undefined) sub[sk] = v;
    } else if (sk === 'g') {
      if (sv == null) sub.g = null;
      else {
        const gi = parseInt(String(sv), 10);
        sub.g = Number.isFinite(gi) && gi > 0 ? gi : null;
      }
    } else if (sk === 'steamId' || sk === 'psnId') {
      if (sv == null) sub[sk] = null;
      else if (typeof sv === 'string' || typeof sv === 'number') sub[sk] = String(sv).trim().slice(0, 64) || null;
    } else if (sk === 'conqIds') {
      if (sv == null) sub.conqIds = null;
      else if (Array.isArray(sv)) {
        const ids = [...new Set(sv.filter(x => typeof x === 'string' || typeof x === 'number').map(x => String(x).trim().slice(0, 64)).filter(Boolean))].slice(0, 10);
        sub.conqIds = ids.length ? ids : null;
      }
    } else if (sk === 'tags') {
      if (Array.isArray(sv)) sub.tags = sv.filter(x => typeof x === 'string' && x.trim()).slice(0, 50).map(x => x.trim().slice(0, 60));
    } else if (['ea', 'travado', 'fundoFlip', 'removido'].includes(sk)) {
      if (sv === null && sk === 'fundoFlip') sub[sk] = null;
      else if (typeof sv === 'boolean') sub[sk] = sv;
    } else if (sk === 'capaFit') {
      sub.capaFit = sv === 'cover' ? 'cover' : null;
    } else if (['capaPos', 'capaPosX', 'fundoPos', 'statusEm', 'adicionadoEm'].includes(sk)) {
      const n = numFin(sv, 0);
      if (sv == null || n !== null) sub[sk] = n;
    } else if (sk === 'prog') {
      if (sv == null) sub.prog = null;
      else if (sv && typeof sv === 'object' && !Array.isArray(sv)) {
        const p = {};
        if (typeof sv.un === 'string' && sv.un.trim()) p.un = sv.un.trim().slice(0, 12);
        const at = numFin(sv.atual, 0, 1e7); if (at !== null) p.atual = at;
        const tot = numFin(sv.total, 0, 1e7); if (tot !== null) p.total = tot;
        const temp = numFin(sv.temp, 1, 1e4); if (temp !== null) p.temp = temp;
        sub.prog = Object.keys(p).length ? p : null;
      }
    } else if (sk !== 'c' && sk !== 'key' && sk !== 'id') {
      const cl = clonarCampoSeguro(sv);
      if (cl !== undefined) sub[sk] = cl;
    }
  }
  return sub;
}
function limparMapaSeguro(obj, {preservarNulos = false, validarEdicao = false} = {}){
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (PROIBIDAS_MAPA.has(k) || typeof k !== 'string' || k.length > 160) continue;
    if (v == null) {
      if (preservarNulos) out[k] = null;
      continue;
    }
    if (typeof v === 'object' && !Array.isArray(v)) {
      if (validarEdicao) {
        out[k] = sanitizarCamposMidia(v);
      } else {
        const sub = {};
        for (const [sk, sv] of Object.entries(v)) {
          if (PROIBIDAS_MAPA.has(sk)) continue;
          if (sk === 'n' && sv != null) {
            const num = Number(sv);
            sub[sk] = Number.isFinite(num) ? num : null;
          } else {
            sub[sk] = sv;
          }
        }
        out[k] = sub;
      }
    } else if (!validarEdicao) {
      out[k] = v;
    }
  }
  return out;
}
function validarItensBackup(novosArr){
  const validos = [];
  let descartados = 0;
  if (!Array.isArray(novosArr)) return {validos, descartados};
  const catsOk = new Set(['jogo', 'audiovisual', 'livro']);
  const chavesVistas = new Set();
  const maxItens = 5000;
  for (const raw of novosArr) {
    if (validos.length >= maxItens) { descartados++; continue; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.t !== 'string' || !raw.t.trim() || !catsOk.has(raw.c)) {
      descartados++;
      continue;
    }
    const item = sanitizarCamposMidia(raw, {c: raw.c});
    item.t = item.t || raw.t.trim().slice(0, 300);
    const kRaw = typeof raw.key === 'string' && raw.key && raw.key.length <= 160 && !PROIBIDAS_MAPA.has(raw.key)
      ? raw.key
      : (item.c + '|' + item.t);
    if (PROIBIDAS_MAPA.has(kRaw) || chavesVistas.has(kRaw)) {
      descartados++;
      continue;
    }
    chavesVistas.add(kRaw);
    item.key = kRaw;
    if (typeof raw.id === 'string' && raw.id && raw.id.length <= 160 && !PROIBIDAS_MAPA.has(raw.id)) {
      item.id = raw.id;
    }
    validos.push(item);
  }
  return {validos, descartados};
}
function aplicarDadosBackup(d, opts = {}){
  const {confirmar = (msg => confirm(msg)), agoraMs = Date.now()} = opts;
  let descartados = 0;
  let chavesIgnoradas = false;
  const tinhaConqAntes = Object.keys(conquistasSync || {}).length > 0;
  const prevAntigo = typeof fbAplicandoRemoto !== 'undefined' ? fbAplicandoRemoto : false;
  if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = true;
  try {
    const {dados: limpos, descartados: desc} = sanitizarDadosEntrada(d, {fontesBase: typeof configFontes !== 'undefined' ? configFontes : null});
    edicoes = limpos.edicoes;
    if (Array.isArray(d.novos)) {
      novos = limpos.novos;
      descartados = desc;
    }
    if (d.capas && typeof d.capas === 'object' && !Array.isArray(d.capas)) {
      capas = limpos.capas;
    }
    if (d.chaves && typeof d.chaves === 'object') chavesIgnoradas = true;
    if (d.fontes && typeof d.fontes === 'object' && !Array.isArray(d.fontes)) {
      configFontes = limpos.fontes;
      normalizarFontes();
    }
    if (d.perfil && typeof d.perfil === 'object' && !Array.isArray(d.perfil)) {
      // Backup antigo sem naoDuplicados não apaga as marcas atuais.
      const marcasAtuais = (perfil && Object.hasOwn(perfil, 'naoDuplicados')) ? perfil.naoDuplicados : undefined;
      perfil = limpos.perfil;
      if (!Object.hasOwn(perfil, 'naoDuplicados') && marcasAtuais !== undefined) {
        perfil = {...perfil, naoDuplicados: marcasAtuais};
      }
    }
    if (Array.isArray(d.colecoes)) {
      colecoes = limpos.colecoes;
      gravarJSON(COLECOES_KEY, colecoes);
    }
    if (d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas)) {
      const imp = sanitizarConquistasParaSync(d.conquistas);
      const alterados = [];
      Object.entries(imp).forEach(([id, ent]) => {
        const antesStr = JSON.stringify(conquistasSync[id] || null);
        const mesclada = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(conquistasSync[id], ent) : ent;
        conquistasSync[id] = mesclada;
        if (JSON.stringify(mesclada) !== antesStr) alterados.push(id);
      });
      gravarJSON(CONQUISTAS_KEY, conquistasSync);
      if (alterados.length) {
        try {
          const env = lerJSON('hub-conq-enviadas-v1', {});
          alterados.forEach(id => { delete env[id]; });
          localStorage.setItem('hub-conq-enviadas-v1', JSON.stringify(env));
        } catch {}
      }
    }
    if (d.conquistasCfg && typeof d.conquistasCfg === 'object' && !Array.isArray(d.conquistasCfg)) {
      const psnWorkerLocal = conquistasCfg.psnWorker || '';
      const psnKeyLocal = conquistasCfg.psnKey || '';
      const remLocal = {...(conquistasCfg.removidos || {})};
      const travLocal = {...(conquistasCfg.travados || {})};
      const proxCfg = normalizarConqCfg(d.conquistasCfg);
      proxCfg.psnKey = '';
      const workerSeguroFn = typeof urlWorkerSegura === 'function'
        ? urlWorkerSegura
        : (u => (/^https:\/\//i.test(String(u || '')) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(String(u || ''))) ? String(u).trim().replace(/\/+$/, '') : '');
      proxCfg.psnWorker = workerSeguroFn(proxCfg.psnWorker);
      if (proxCfg.psnWorker && !workerSeguroFn(proxCfg.psnWorker)) proxCfg.psnWorker = psnWorkerLocal;
      // Não ressuscita remoções ou travamentos antigos sobre aparelho já ativo;
      // mas em aparelho novo (!tinhaConqAntes), preserva travados/removidos do backup.
      if (tinhaConqAntes) {
        proxCfg.removidos = remLocal;
        proxCfg.travados = travLocal;
      }
      const origAntes = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(psnWorkerLocal) : psnWorkerLocal;
      const origNova = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(proxCfg.psnWorker) : proxCfg.psnWorker;
      if (origNova && origNova !== origAntes) {
        const aceitarWorker = confirmar(`Este backup aponta o Worker PlayStation para:\n${proxCfg.psnWorker}\n\nEle sincroniza com outros aparelhos e recebe solicitações da PSN/SGDB. Aceitar este endereço? (A chave atual do Worker será limpa por segurança.)`);
        if (!aceitarWorker) proxCfg.psnWorker = psnWorkerLocal;
      }
      const cfgMesclada = typeof mesclarConqCfg === 'function'
        ? mesclarConqCfg(null, conquistasCfg, proxCfg)
        : proxCfg;
      const origFinal = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(cfgMesclada.psnWorker) : cfgMesclada.psnWorker;
      if (origFinal && origFinal === origAntes) {
        cfgMesclada.psnKey = psnKeyLocal;
      } else {
        cfgMesclada.psnKey = '';
        if (typeof definirOrigemPendenteWorker === 'function') definirOrigemPendenteWorker();
        else { try { localStorage.setItem('hub-psn-key-origin-v1', '__pendente__'); } catch {} }
      }
      conquistasCfg = cfgMesclada;
      try {
        if (conquistasCfg.psnKey) localStorage.setItem('hub-psn-key-v1', conquistasCfg.psnKey);
        else localStorage.removeItem('hub-psn-key-v1');
      } catch {}
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
    gravarEdicoes(); gravarJSON(NOVOS_KEY, novos); gravarJSON(CAPAS_KEY, capas);
    gravarFontes(); gravarJSON(PERFIL_KEY, perfil);
    if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
  } finally {
    if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = prevAntigo;
  }
  if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
  const dataRaw = d.exportado || d.exportadoEm || d.geradoEm;
  const parsedTs = dataRaw ? Date.parse(dataRaw) : NaN;
  const tsBackup = (Number.isFinite(parsedTs) && parsedTs > 0) ? Math.min(parsedTs, agoraMs) : agoraMs;
  if (typeof syncImportacaoConcluida === 'function') syncImportacaoConcluida(tsBackup);
  return {descartados, chavesIgnoradas, tsBackup};
}
function importarBackup(file){
  if (file && file.size > 15 * 1024 * 1024) return toast('Backup muito grande (limite de 15 MB).');
  const r = new FileReader();
  r.onload = () => {
    let d;
    try { d = JSON.parse(r.result); } catch (err) { return toast('Arquivo inválido.'); }
    if (!d || ![1, 2].includes(d.versao) || typeof d.edicoes !== 'object' || Array.isArray(d.edicoes) || !d.edicoes) return toast('Esse arquivo não é um backup deste site.');
    if (!confirm('Substituir os dados atuais pelo backup?')) return;
    const {descartados, chavesIgnoradas} = aplicarDadosBackup(d);
    recarregarItens(); montarFontes();
    if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
    if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
    render();
    const notasToast = [];
    if (descartados > 0) notasToast.push(`${descartados} item(ns) inválido(s) ignorado(s)`);
    if (chavesIgnoradas) notasToast.push('chaves de API ignoradas por segurança');
    toast(notasToast.length ? `Backup importado (${notasToast.join('; ')}).` : 'Backup importado.');
  };
  r.readAsText(file);
}
function iniciarBackup(){
  document.getElementById('exportarBackup').addEventListener('click', exportarBackup);
  document.getElementById('importarBackup').addEventListener('click', () => document.getElementById('backupArq').click());
  document.getElementById('backupArq').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importarBackup(f);
  });
}
function alternarSel(key){
  if (st.selecionados.has(key)) st.selecionados.delete(key); else st.selecionados.add(key);
  render();
}
function atualizarMassa(){
  const bar = document.getElementById('massa');
  bar.hidden = !st.sel;
  document.getElementById('selecionarBtn').setAttribute('aria-pressed', String(st.sel));
  document.getElementById('massaCont').textContent = `${st.selecionados.size} selecionada(s)`;
  const todos = [...new Set(Object.values(STATUS_POR_CAT).flat())];
  const atual_ = document.getElementById('massaStatus').value;
  document.getElementById('massaStatus').innerHTML = '<option value="">Mudar status…</option>' + todos.map(x => `<option${x === atual_ ? ' selected' : ''}>${esc(x)}</option>`).join('');
  melhorarSelects(bar);
}
function aplicarMassaStatus(){
  const v = document.getElementById('massaStatus').value;
  if (!v) return toast('Escolha um status.');
  let n = 0, pulados = 0;
  const agora = Date.now();
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    if (!(STATUS_POR_CAT[it.c] || []).includes(v)) { pulados++; continue; }
    const patch = {s: v};
    if (atual(it) !== v) patch.statusEm = agora + n;
    edicoes[key] = {...(edicoes[key] || {}), ...patch}; n++;
  }
  gravarEdicoes(); recarregarItens(); render();
  toast(`${n} atualizada(s).` + (pulados ? ` ${pulados} não tem esse status na categoria.` : ''));
}
function aplicarMassaTag(){
  const t = document.getElementById('massaTag').value.trim();
  if (!t) return;
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    edicoes[key] = {...(edicoes[key] || {}), tags: [...new Set([...(it.tags || []), t])]};
  }
  registrarTagRecente(t);
  gravarEdicoes(); recarregarItens();
  document.getElementById('massaTag').value = '';
  render(); toast(`Tag #${t} adicionada.`);
}
function iniciarMassa(){
  document.getElementById('selecionarBtn').addEventListener('click', () => { st.sel = !st.sel; st.selecionados.clear(); render(); });
  document.getElementById('massaAplicar').addEventListener('click', aplicarMassaStatus);
  document.getElementById('massaTagAdd').addEventListener('click', aplicarMassaTag);
  document.getElementById('massaTudo').addEventListener('click', () => { lista().forEach(i => st.selecionados.add(i.key)); render(); });
  document.getElementById('massaCancelar').addEventListener('click', () => { st.sel = false; st.selecionados.clear(); render(); });
}

