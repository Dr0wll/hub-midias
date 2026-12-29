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

  const metasAno = (typeof perfil !== 'undefined' && perfil && perfil.metas && perfil.metas[conclUI.ano]) ? perfil.metas[conclUI.ano] : null;
  const duracoesDias = res.todosAno.map(it => {
    if (!it.ini || !it.k || it.ini.length !== 10 || it.k.length !== 10) return null;
    const d = Math.round((new Date(it.k + 'T00:00:00') - new Date(it.ini + 'T00:00:00')) / 86400000);
    return d >= 0 && d <= 3650 ? d : null;
  }).filter(v => v != null);
  const tempoMedioDias = duracoesDias.length ? (duracoesDias.reduce((a, b) => a + b, 0) / duracoesDias.length) : null;
  const tempoMedioStr = tempoMedioDias != null ? `${tempoMedioDias.toFixed(1).replace('.', ',')}d` : '—';

  const metasHtml = metasAno ? (() => {
    const linhas = [
      ['jogo', 'Jogos', res.porCat.jogo, Number(metasAno.jogo) || 0, 'var(--jogo)'],
      ['audiovisual', 'Audiovisual', res.porCat.audiovisual, Number(metasAno.audiovisual) || 0, 'var(--av)'],
      ['livro', 'Leitura', res.porCat.livro, Number(metasAno.livro) || 0, 'var(--livro)']
    ].filter(x => x[3] > 0);
    if (!linhas.length) return '';
    return `<div class="metas-bars">${linhas.map(([, lbl, feito, alvo, cor]) => {
      const p = Math.min(100, Math.round((feito / alvo) * 100));
      return `<div class="meta-bar-row"><div class="meta-bar-top"><b>${esc(lbl)}</b><span>${feito} / ${alvo} (${p}%)</span></div><div class="meta-bar-track"><i style="width:${p}%;background:${cor}"></i></div></div>`;
    }).join('')}</div>`;
  })() : '';

  const heatmapHtml = (() => {
    const anoNum = Number(conclUI.ano);
    if (!Number.isFinite(anoNum) || anoNum < 1990) return '';
    const contDia = new Map();
    res.todosAno.forEach(it => {
      if (it.k && it.k.length === 10) contDia.set(it.k, (contDia.get(it.k) || 0) + 1);
    });
    const ini = new Date(anoNum, 0, 1);
    const fim = new Date(anoNum, 11, 31);
    const padInicio = ini.getDay();
    const cells = [];
    for (let k = 0; k < padInicio; k++) cells.push('<span class="hm-cell is-pad" aria-hidden="true"></span>');
    const pad2 = n => String(n).padStart(2, '0');
    for (let d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) {
      const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      const q = contDia.get(iso) || 0;
      const lvl = q === 0 ? 0 : (q === 1 ? 1 : (q === 2 ? 2 : 3));
      cells.push(`<span class="hm-cell lv-${lvl}" title="${esc(fmtData(iso))}: ${q} concluída${q === 1 ? '' : 's'}"></span>`);
    }
    return `<div class="concl-bloco glass hm-bloco">
      <div class="concl-cab"><h3>Ritmo de ${esc(conclUI.ano)}</h3><span class="hm-leg">Menos <i class="hm-cell lv-0"></i><i class="hm-cell lv-1"></i><i class="hm-cell lv-2"></i><i class="hm-cell lv-3"></i> Mais</span></div>
      <div class="hm-grid" role="img" aria-label="Mapa de calor de conclusões em ${esc(conclUI.ano)}">${cells.join('')}</div>
    </div>`;
  })();

  const comparativoHtml = anos.length >= 2 ? (() => {
    const anosComp = [...anos].slice(0, 5).reverse();
    const dadosComp = anosComp.map(a => resumoAno(a));
    const maxComp = Math.max(1, ...dadosComp.map(d => d.total));
    return `<div class="concl-bloco glass comp-bloco">
      <div class="concl-cab"><h3>Evolução entre anos</h3><small class="hint" style="margin:0">Últimos ${anosComp.length} anos com conclusões</small></div>
      <div class="comp-bars">${dadosComp.map(d => {
        const pctH = Math.max(8, Math.round((d.total / maxComp) * 100));
        return `<button type="button" class="comp-col${d.ano === conclUI.ano ? ' is-active' : ''}" data-comp-ano="${esc(d.ano)}" title="${esc(d.ano)}: ${d.total} concluída(s) · média ${d.media}">
          <span class="comp-val">${d.total}</span>
          <span class="comp-track"><i style="height:${pctH}%"></i></span>
          <span class="comp-yr">${esc(d.ano)}</span>
          <small class="comp-avg">${d.media === '—' ? '—' : `★ ${d.media}`}</small>
        </button>`;
      }).join('')}</div>
    </div>`;
  })() : '';

  document.getElementById('grid').innerHTML = `
    <div class="concl-view">
      <div class="retro-bloco glass">
        <div class="retro-head">
          <h3>Resumo de ${esc(conclUI.ano)}</h3>
          <div class="retro-acts">
            <button type="button" class="btn det-mini-btn" data-abrir-metas>Metas</button>
            <button type="button" class="btn det-mini-btn" data-wrapped-png>Gerar imagem (PNG)</button>
          </div>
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
            <div class="retro-kpi">
              <small>Tempo médio</small>
              <b>${esc(tempoMedioStr)}</b>
              <span>${duracoesDias.length ? `${duracoesDias.length} com início e fim` : 'Preencha data de início'}</span>
            </div>
          </div>
          ${metasHtml}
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
      ${heatmapHtml}
      ${comparativoHtml}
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
  const comp = e.target.closest('[data-comp-ano]');
  if (comp) { conclUI.ano = comp.dataset.compAno; conclUI.mes = null; render(); return true; }
  if (e.target.closest('[data-abrir-metas]')) { if (typeof abrirMetasDlg === 'function') abrirMetasDlg(conclUI.ano); return true; }
  if (e.target.closest('[data-wrapped-png]')) { if (typeof gerarWrappedPNG === 'function') gerarWrappedPNG(conclUI.ano); return true; }
  const m = e.target.closest('[data-mes]');
  if (m) { const idx = parseInt(m.dataset.mes, 10); conclUI.mes = conclUI.mes === idx ? null : idx; render(); return true; }
  return false;
}
function exportarBackup(){
  const dados = {versao: 1, escalaNotas: 10, exportado: new Date().toISOString(), edicoes, novos, capas, chaves, fontes: configFontes, perfil, colecoes, conquistas: conquistasSync, conquistasCfg};
  const blob = new Blob([JSON.stringify(dados, null, 2)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'hub-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  if (typeof prefs !== 'undefined' && prefs) {
    prefs.ultimoBackupEm = Date.now();
    gravarJSON(PREFS_KEY, prefs);
    if (typeof atualizarLembreteBackup === 'function') atualizarLembreteBackup();
  }
  toast('Backup exportado.');
}
function importarBackup(file){
  const r = new FileReader();
  r.onload = () => {
    let d;
    try { d = JSON.parse(r.result); } catch (err) { return toast('Arquivo inválido.'); }
    if (!d || d.versao !== 1 || typeof d.edicoes !== 'object') return toast('Esse arquivo não é um backup deste site.');
    if (!confirm('Substituir os dados atuais pelo backup?')) return;
    edicoes = d.edicoes || {};
    novos = Array.isArray(d.novos) ? d.novos.map(n => ({...n, key: n.key || (n.c + '|' + n.t)})) : [];
    capas = d.capas || {};
    if (d.escalaNotas !== 10) migrarNotasObjeto(edicoes, novos);
    if (d.chaves && typeof d.chaves === 'object' && !Array.isArray(d.chaves)) {
      chaves = typeof normalizarChaves === 'function' ? normalizarChaves(d.chaves) : d.chaves;
      gravarJSON(KEYS_KEY, chaves);
    }
    if (d.fontes) { configFontes = {...configFontes, ...d.fontes}; normalizarFontes(); }
    if (d.perfil) perfil = d.perfil;
    if (Array.isArray(d.colecoes)) { colecoes = d.colecoes; gravarJSON(COLECOES_KEY, colecoes); }
    if (d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas)) {
      conquistasSync = sanitizarConquistasParaSync(d.conquistas);
      gravarJSON(CONQUISTAS_KEY, conquistasSync);
    }
    if (d.conquistasCfg) {
      conquistasCfg = normalizarConqCfg(d.conquistasCfg);
      try {
        if (conquistasCfg.psnKey) localStorage.setItem('hub-psn-key-v1', conquistasCfg.psnKey);
        else localStorage.removeItem('hub-psn-key-v1');
      } catch {}
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
    gravarEdicoes(); gravarJSON(NOVOS_KEY, novos); gravarJSON(CAPAS_KEY, capas);
    gravarFontes(); gravarJSON(PERFIL_KEY, perfil);
    recarregarItens(); montarFontes();
    if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
    if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
    render();
    toast('Backup importado.');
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
function snapEdicoes(keys){
  return [...keys].map(k => ({
    key: k,
    had: Object.prototype.hasOwnProperty.call(edicoes, k),
    val: Object.prototype.hasOwnProperty.call(edicoes, k) ? JSON.parse(JSON.stringify(edicoes[k])) : null
  }));
}
function restaurarSnapEdicoes(snaps){
  snaps.forEach(s => {
    if (s.had) edicoes[s.key] = s.val;
    else delete edicoes[s.key];
  });
  gravarEdicoes(); recarregarItens(); render();
}
function aplicarMassaStatus(){
  const v = document.getElementById('massaStatus').value;
  if (!v) return toast('Escolha um status.');
  const snaps = snapEdicoes(st.selecionados);
  let n = 0, pulados = 0;
  const agora = Date.now();
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    if (!(STATUS_POR_CAT[it.c] || []).includes(v)) { pulados++; continue; }
    const patch = {s: v, ultimaInteracao: agora};
    if (atual(it) !== v) patch.statusEm = agora + n;
    edicoes[key] = {...(edicoes[key] || {}), ...patch}; n++;
  }
  gravarEdicoes(); recarregarItens(); render();
  toast(`${n} atualizada(s).` + (pulados ? ` ${pulados} não tem esse status na categoria.` : ''), n ? {
    onUndo: () => { restaurarSnapEdicoes(snaps); toast('Alteração de status desfeita.'); }
  } : null);
}
function aplicarMassaTag(){
  const t = document.getElementById('massaTag').value.trim();
  if (!t) return toast('Digite uma tag.');
  const snaps = snapEdicoes(st.selecionados);
  let n = 0;
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    edicoes[key] = {...(edicoes[key] || {}), tags: [...new Set([...(it.tags || []), t])], ultimaInteracao: Date.now()};
    n++;
  }
  registrarTagRecente(t);
  gravarEdicoes(); recarregarItens();
  document.getElementById('massaTag').value = '';
  render();
  toast(`Tag #${t} adicionada em ${n} item(ns).`, n ? {
    onUndo: () => { restaurarSnapEdicoes(snaps); toast(`Tag #${t} removida (desfeito).`); }
  } : null);
}
function removerMassaTag(){
  const t = document.getElementById('massaTag').value.trim();
  if (!t) return toast('Digite a tag para remover.');
  const alvo = t.toLowerCase();
  const snaps = snapEdicoes(st.selecionados);
  let n = 0;
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    const orig = it.tags || [];
    const prox = orig.filter(x => String(x).toLowerCase() !== alvo);
    if (prox.length !== orig.length) {
      edicoes[key] = {...(edicoes[key] || {}), tags: prox, ultimaInteracao: Date.now()};
      n++;
    }
  }
  if (!n) return toast(`Nenhuma mídia selecionada tem a tag #${t}.`);
  gravarEdicoes(); recarregarItens();
  document.getElementById('massaTag').value = '';
  render();
  toast(`Tag #${t} removida de ${n} item(ns).`, {
    onUndo: () => { restaurarSnapEdicoes(snaps); toast(`Remoção da tag #${t} desfeita.`); }
  });
}
function iniciarMassa(){
  document.getElementById('selecionarBtn').addEventListener('click', () => { st.sel = !st.sel; st.selecionados.clear(); render(); });
  document.getElementById('massaAplicar').addEventListener('click', aplicarMassaStatus);
  document.getElementById('massaTagAdd').addEventListener('click', aplicarMassaTag);
  document.getElementById('massaTagRm')?.addEventListener('click', removerMassaTag);
  document.getElementById('massaTudo').addEventListener('click', () => { lista().forEach(i => st.selecionados.add(i.key)); render(); });
  document.getElementById('massaCancelar').addEventListener('click', () => { st.sel = false; st.selecionados.clear(); render(); });
}

