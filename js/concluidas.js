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
      <div class="retro-bloco glass facet">
        <div class="retro-head">
          <h3>Resumo de ${esc(conclUI.ano)}</h3>
          <button type="button" class="btn retro-share-btn" data-retro-card${res.total ? '' : ' disabled'}>Baixar card</button>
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
      <div class="concl-bloco glass facet">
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
            <div class="concl-stat-card glass facet">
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
            <div class="concl-stat-card glass facet">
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
function tentarImg(src, ms = 4500){
  return new Promise(res => {
    if (!src) return res(null);
    const img = new Image();
    let ok = false;
    const fim = v => { if (!ok) { ok = true; res(v); } };
    const timer = setTimeout(() => fim(null), ms);
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => { clearTimeout(timer); fim(img.naturalWidth > 0 ? img : null); };
    img.onerror = () => { clearTimeout(timer); fim(null); };
    img.src = src;
  });
}
async function carregarImgCORS(url, w = 360){
  if (!url) return null;
  if (/^(data|blob):/i.test(url)) return tentarImg(url, 3000);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(url, {mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal});
    clearTimeout(timer);
    if (r.ok) {
      const blob = await r.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = await tentarImg(objUrl, 3000);
      URL.revokeObjectURL(objUrl);
      if (img) return img;
    }
  } catch (e) {}
  return tentarImg('https://wsrv.nl/?url=' + encodeURIComponent(url) + '&w=' + w + '&output=jpg', 5000);
}
function drawCoverCanvas(ctx, img, x, y, w, h){
  const iw = img.naturalWidth || img.width || w;
  const ih = img.naturalHeight || img.height || h;
  const sc = Math.max(w / iw, h / ih);
  const dw = iw * sc, dh = ih * sc;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function roundRectCanvas(ctx, x, y, w, h, r){
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function truncarTextoCanvas(ctx, txt, maxW){
  if (ctx.measureText(txt).width <= maxW) return txt;
  let t = txt;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
async function baixarCardRetrospectiva(ano){
  const res = resumoAno(ano);
  if (!res.total) return toast(`Nada concluído em ${ano} para exportar.`);
  const btn = document.querySelector('[data-retro-card]');
  if (btn) { btn.disabled = true; btn.textContent = 'Gerando…'; }
  try {
    const imgs = await Promise.all(res.top3.map(it => carregarImgCORS(capaDe(it))));
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0a0c12');
    bg.addColorStop(0.55, '#111524');
    bg.addColorStop(1, '#090b10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(220, 180, 20, 220, 180, 560);
    g1.addColorStop(0, 'rgba(111, 208, 176, 0.22)');
    g1.addColorStop(1, 'rgba(111, 208, 176, 0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(880, 1120, 20, 880, 1120, 540);
    g2.addColorStop(0, 'rgba(244, 154, 193, 0.18)');
    g2.addColorStop(1, 'rgba(244, 154, 193, 0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);

    const pad = 76;
    ctx.fillStyle = '#9aa1b2';
    ctx.font = '600 26px system-ui, -apple-system, Segoe UI, sans-serif';
    const nome = (perfil && perfil.nome && perfil.nome.trim()) ? perfil.nome.trim() : 'Meu Hub de Mídias';
    ctx.fillText(truncarTextoCanvas(ctx, nome.toUpperCase(), W - pad * 2), pad, 108);

    ctx.fillStyle = '#f5f7fb';
    ctx.font = '800 66px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(`RETROSPECTIVA ${ano}`, pad, 188);

    ctx.fillStyle = '#6fd0b0';
    ctx.font = '700 40px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(`${res.total} mídia${res.total > 1 ? 's' : ''} concluída${res.total > 1 ? 's' : ''}`, pad, 252);

    const barX = pad, barY = 294, barW = W - pad * 2, barH = 18;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRectCanvas(ctx, barX, barY, barW, barH, 9); ctx.fill();
    const segs = [
      ['Jogos', '#6fd0b0', res.porCat.jogo],
      ['Audiovisual', '#f49ac1', res.porCat.audiovisual],
      ['Leitura', '#a196ea', res.porCat.livro]
    ];
    let sx = barX;
    segs.forEach(([, cor, q]) => {
      if (!q) return;
      const sw = Math.max(12, (q / res.total) * barW);
      ctx.fillStyle = cor;
      roundRectCanvas(ctx, sx, barY, Math.min(sw, barX + barW - sx), barH, 9);
      ctx.fill();
      sx += sw;
    });
    let lx = pad;
    ctx.font = '600 24px system-ui, -apple-system, Segoe UI, sans-serif';
    segs.forEach(([lbl, cor, q]) => {
      ctx.fillStyle = cor;
      ctx.beginPath(); ctx.arc(lx + 7, 344, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d3d8e4';
      const txt = `${lbl}: ${q}`;
      ctx.fillText(txt, lx + 24, 352);
      lx += ctx.measureText(txt).width + 62;
    });

    const kpiY = 402, kpiW = (W - pad * 2 - 40) / 3, kpiH = 152;
    const kpis = [
      ['NOTA MÉDIA', res.media === '—' ? '—' : `★ ${res.media}`, `${res.avaliados} avaliada(s)`],
      ['MÊS MAIS ATIVO', res.melhorMesIdx >= 0 ? MESES_NOME[res.melhorMesIdx] : '—', `${res.melhorMesQtd} concluída(s)`],
      ['DESTAQUES', `${res.notas10} ★10`, `${res.platinados} platinado(s)`]
    ];
    kpis.forEach(([t, v, sub], idx) => {
      const kx = pad + idx * (kpiW + 20);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      roundRectCanvas(ctx, kx, kpiY, kpiW, kpiH, 22); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#9aa1b2';
      ctx.font = '600 20px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(t, kx + 24, kpiY + 42);
      ctx.fillStyle = '#f5f7fb';
      ctx.font = '700 40px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(truncarTextoCanvas(ctx, v, kpiW - 48), kx + 24, kpiY + 96);
      ctx.fillStyle = '#8b93a6';
      ctx.font = '500 20px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(truncarTextoCanvas(ctx, sub, kpiW - 48), kx + 24, kpiY + 130);
    });

    ctx.fillStyle = '#f5f7fb';
    ctx.font = '700 32px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Melhores do ano', pad, 634);

    if (res.top3.length) {
      res.top3.forEach((it, idx) => {
        const ry = 668 + idx * 184, rw = W - pad * 2, rh = 160;
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2;
        roundRectCanvas(ctx, pad, ry, rw, rh, 22); ctx.fill(); ctx.stroke();

        ctx.fillStyle = '#8b93a6';
        ctx.font = '700 34px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillText(`#${idx + 1}`, pad + 26, ry + 92);

        const cx = pad + 92, cy = ry + 18, cw = 88, ch = 124;
        ctx.save();
        roundRectCanvas(ctx, cx, cy, cw, ch, 12); ctx.clip();
        if (imgs[idx]) {
          drawCoverCanvas(ctx, imgs[idx], cx, cy, cw, ch);
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(cx, cy, cw, ch);
          ctx.fillStyle = '#f5f7fb';
          ctx.font = '700 42px system-ui, -apple-system, Segoe UI, sans-serif';
          ctx.fillText(it.t.charAt(0).toUpperCase(), cx + 30, cy + 78);
        }
        ctx.restore();

        ctx.fillStyle = '#f5f7fb';
        ctx.font = '700 32px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillText(truncarTextoCanvas(ctx, it.t, rw - 360), cx + cw + 26, ry + 72);

        ctx.fillStyle = '#9aa1b2';
        ctx.font = '500 24px system-ui, -apple-system, Segoe UI, sans-serif';
        const sub = [tipoOf(it) || CATS[it.c]?.label, fmtData(it.k)].filter(Boolean).join(' · ');
        ctx.fillText(truncarTextoCanvas(ctx, sub, rw - 360), cx + cw + 26, ry + 114);

        ctx.fillStyle = '#f49ac1';
        ctx.font = '700 34px system-ui, -apple-system, Segoe UI, sans-serif';
        const nTxt = `★ ${fmtNota(it.n)}`;
        ctx.fillText(nTxt, pad + rw - 30 - ctx.measureText(nTxt).width, ry + 92);
      });
    } else {
      ctx.fillStyle = '#8b93a6';
      ctx.font = '500 26px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText('Avalie suas mídias concluídas para preencher o pódio.', pad, 706);
    }

    ctx.fillStyle = '#6f778a';
    ctx.font = '600 22px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText('Hub de Mídias', pad, H - 58);

    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('Falha ao gerar PNG');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retrospectiva-${ano}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Card da retrospectiva baixado!');
  } catch (err) {
    toast('Não foi possível gerar o card agora.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Baixar card'; }
  }
}
async function baixarCardMidia(key){
  const it = ITEMS.find(x => x.key === key);
  if (!it) return;
  const btn = document.querySelector('#sheet [data-card-midia]');
  const rotuloOrig = btn ? btn.textContent : 'Baixar card';
  if (btn) { btn.disabled = true; btn.textContent = 'Gerando…'; }
  try {
    const img = await carregarImgCORS(capaDe(it), 720);
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const csRoot = getComputedStyle(document.documentElement);
    const accentVar = ({jogo:'--jogo', audiovisual:'--av', livro:'--livro'})[it.c] || '--jogo';
    const accent = csRoot.getPropertyValue(accentVar).trim() || ({jogo:'#6fd0b0', audiovisual:'#e8b25a', livro:'#a196ea'})[it.c] || '#6fd0b0';

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#090b10');
    bg.addColorStop(0.5, '#111623');
    bg.addColorStop(1, '#080a0f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (img) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      if ('filter' in ctx) ctx.filter = 'blur(42px) saturate(1.25)';
      drawCoverCanvas(ctx, img, -40, -40, W + 80, H + 80);
      ctx.restore();
      const fade = ctx.createLinearGradient(0, 0, 0, H);
      fade.addColorStop(0, 'rgba(9,11,16,0.45)');
      fade.addColorStop(0.55, 'rgba(9,11,16,0.9)');
      fade.addColorStop(1, 'rgba(9,11,16,0.97)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, W, H);
    } else {
      const glow = ctx.createRadialGradient(W / 2, 340, 30, W / 2, 340, 560);
      glow.addColorStop(0, 'rgba(111, 208, 176, 0.2)');
      glow.addColorStop(1, 'rgba(111, 208, 176, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }

    const cw = 390, ch = 585;
    const cx = Math.round((W - cw) / 2), cy = 110;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 20;
    roundRectCanvas(ctx, cx, cy, cw, ch, 26);
    ctx.fillStyle = '#151924';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectCanvas(ctx, cx, cy, cw, ch, 26);
    ctx.clip();
    if (img) {
      drawCoverCanvas(ctx, img, cx, cy, cw, ch);
    } else {
      const fb = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
      fb.addColorStop(0, '#1e2536');
      fb.addColorStop(1, '#121622');
      ctx.fillStyle = fb;
      ctx.fillRect(cx, cy, cw, ch);
      ctx.fillStyle = '#f5f7fb';
      ctx.font = '800 128px system-ui, -apple-system, Segoe UI, sans-serif';
      const ch0 = it.t.charAt(0).toUpperCase();
      ctx.fillText(ch0, cx + (cw - ctx.measureText(ch0).width) / 2, cy + ch / 2 + 42);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    roundRectCanvas(ctx, cx, cy, cw, ch, 26);
    ctx.stroke();

    const pad = 84;
    let y = cy + ch + 58;
    const anoLanc = (String(it.l || '').match(/\d{4}/) || [''])[0];
    const catTxt = [CATS[it.c]?.label, (it.c === 'jogo' && !it.tipo) ? '' : tipoOf(it), anoLanc].filter(Boolean).join(' · ').toUpperCase();
    ctx.fillStyle = accent;
    ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(truncarTextoCanvas(ctx, catTxt, W - pad * 2), W / 2, y);

    y += 58;
    ctx.fillStyle = '#f5f7fb';
    ctx.font = '800 50px system-ui, -apple-system, Segoe UI, sans-serif';
    const palavras = it.t.split(/\s+/);
    const linhas = [];
    let linha = '';
    for (const p of palavras) {
      const teste = linha ? linha + ' ' + p : p;
      if (ctx.measureText(teste).width <= W - pad * 2) linha = teste;
      else {
        if (linha) linhas.push(linha);
        linha = p;
        if (linhas.length === 2) break;
      }
    }
    if (linha && linhas.length < 2) linhas.push(linha);
    if (linhas.length === 2 && palavras.join(' ') !== linhas.join(' ')) {
      linhas[1] = truncarTextoCanvas(ctx, linhas[1] + '…', W - pad * 2);
    }
    linhas.forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, y + idx * 58);
    });
    y += (linhas.length - 1) * 58 + 56;

    const statusPartes = [atual(it)];
    if (it.k) statusPartes.push(fmtData(it.k));
    const dur = fmtDuracaoDias(it.ini, it.k);
    if (dur) statusPartes.push(dur);
    ctx.fillStyle = '#aeb6c8';
    ctx.font = '600 26px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(truncarTextoCanvas(ctx, statusPartes.join(' · '), W - pad * 2), W / 2, y);
    y += 54;

    if (it.n != null) {
      const notaStr = `★ ${fmtNota(it.n)} / 10`;
      ctx.font = '800 38px system-ui, -apple-system, Segoe UI, sans-serif';
      const nw = Math.max(230, ctx.measureText(notaStr).width + 64);
      const nh = 70, nx = Math.round((W - nw) / 2), ny = y;
      const eh10 = Math.abs(it.n - 10) < 0.001;
      ctx.fillStyle = eh10 ? 'rgba(246, 211, 101, 0.16)' : 'rgba(255,255,255,0.07)';
      ctx.strokeStyle = eh10 ? 'rgba(246, 211, 101, 0.55)' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      roundRectCanvas(ctx, nx, ny, nw, nh, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = eh10 ? '#f6d365' : '#f5f7fb';
      ctx.fillText(notaStr, W / 2, ny + 48);
      y += 108;
    } else {
      y += 28;
    }

    const anObj = perfil && perfil.analises ? perfil.analises[key] : null;
    const obsSrc = (anObj && !anObj.spoiler && anObj.texto) ? anObj.texto : (it.notas || '');
    const obs = String(obsSrc).trim().replace(/\s+/g, ' ');
    if (obs && y < H - 150) {
      ctx.fillStyle = '#8b93a6';
      ctx.font = '500 24px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(`“${truncarTextoCanvas(ctx, obs, W - pad * 2 - 40)}”`, W / 2, Math.min(y + 12, H - 140));
    }

    ctx.textAlign = 'left';
    const nomePerfil = (perfil && perfil.nome && perfil.nome.trim()) ? perfil.nome.trim() : '';
    const rodape = nomePerfil ? `${tituloHubAtual()} · ${nomePerfil}` : tituloHubAtual();
    ctx.fillStyle = '#6f778a';
    ctx.font = '600 22px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(truncarTextoCanvas(ctx, rodape, W - pad * 2), pad, H - 56);

    const blob = await new Promise(r => {
      try { cv.toBlob(b => r(b || null), 'image/png'); } catch { r(null); }
    });
    const slug = it.t.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 42) || 'midia';
    const a = document.createElement('a');
    a.download = `card-${slug}.png`;
    let objUrl = '';
    if (blob) {
      objUrl = URL.createObjectURL(blob);
      a.href = objUrl;
    } else {
      a.href = cv.toDataURL('image/png');
    }
    document.body.appendChild(a); a.click(); a.remove();
    if (objUrl) setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
    toast('Card da mídia baixado!');
  } catch (err) {
    console.error('baixarCardMidia:', err);
    toast('Não foi possível gerar o card agora.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = rotuloOrig; }
  }
}
function conclClique(e){
  if (e.target.closest('[data-retro-card]')) { baixarCardRetrospectiva(conclUI.ano); return true; }
  if (e.target.closest('[data-mes-fechar]')) { conclUI.mes = null; render(); return true; }
  const m = e.target.closest('[data-mes]');
  if (m) { const idx = parseInt(m.dataset.mes, 10); conclUI.mes = conclUI.mes === idx ? null : idx; render(); return true; }
  return false;
}
function exportarBackup(){
  const dados = {versao: 1, escalaNotas: 10, exportado: new Date().toISOString(), edicoes, novos, capas, fontes: configFontes, perfil, colecoes, conquistas: conquistasSync, conquistasCfg};
  const blob = new Blob([JSON.stringify(dados, null, 2)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'hub-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
    if (d.fontes) { configFontes = {...configFontes, ...d.fontes}; normalizarFontes(); }
    if (d.perfil) perfil = d.perfil;
    if (Array.isArray(d.colecoes)) { colecoes = d.colecoes; gravarJSON(COLECOES_KEY, colecoes); }
    if (d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas)) {
      conquistasSync = sanitizarConquistasParaSync(d.conquistas);
      gravarJSON(CONQUISTAS_KEY, conquistasSync);
    }
    if (d.conquistasCfg) {
      conquistasCfg = normalizarConqCfg(d.conquistasCfg);
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
    gravarEdicoes(); gravarJSON(NOVOS_KEY, novos); gravarJSON(CAPAS_KEY, capas);
    gravarFontes(); gravarJSON(PERFIL_KEY, perfil);
    recarregarItens(); montarFontes(); render();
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
function aplicarMassaStatus(){
  const v = document.getElementById('massaStatus').value;
  if (!v) return toast('Escolha um status.');
  let n = 0, pulados = 0;
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    if (!(STATUS_POR_CAT[it.c] || []).includes(v)) { pulados++; continue; }
    edicoes[key] = {...(edicoes[key] || {}), s: v}; n++;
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

