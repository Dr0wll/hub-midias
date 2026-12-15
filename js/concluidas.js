/* ---------- perfil, backup e ações em massa ---------- */
/* Fallback se o core não carregou (testes isolados): no app quem define
   lerRawLocal/gravarRawLocal/removerRawLocal é o core, sobre a camada de
   persistência (IndexedDB/localStorage). */
if (typeof lerRawLocal !== 'function') var lerRawLocal = k => { try { return localStorage.getItem(k); } catch { return null; } };
if (typeof gravarRawLocal !== 'function') var gravarRawLocal = (k, raw) => { try { localStorage.setItem(k, raw); return true; } catch { return false; } };
if (typeof removerRawLocal !== 'function') var removerRawLocal = k => { try { localStorage.removeItem(k); return true; } catch { return false; } };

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
/* Cards do mes em lote (240): mes com milhares nao monta tudo de uma vez. */
let conclLimite = 240, conclAssinatura = '';
typeof registrarLoteInfinito === 'function' && registrarLoteInfinito('concluidas', () => { conclLimite += 240; render(); });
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
          ${mesItens.length ? (() => {
            const assinatura = [conclUI.ano, conclUI.cat, conclUI.mes].join('|');
            if (assinatura !== conclAssinatura) { conclAssinatura = assinatura; conclLimite = 240; }
            const visiveis = mesItens.slice(0, conclLimite);
            const restantes = mesItens.length - visiveis.length;
            return `<div class="grid">${visiveis.map(card).join('')}</div>`
              + (restantes > 0 ? (typeof sentinelaLoteHtml === 'function' ? sentinelaLoteHtml('concluidas') : '') + `<div style="text-align:center;padding:18px 0 6px"><button class="btn" type="button" data-concl-mais>Mostrar mais (${restantes} ${restantes === 1 ? 'restante' : 'restantes'})</button></div>` : '');
          })() : '<p class="saude-vazio">Nada concluído neste mês.</p>'}
        </div>
      ` : ''}
    </div>`;
  melhorarSelects(document.getElementById('grid'));
  if (typeof ativarSentinelasLote === 'function') ativarSentinelasLote(document.getElementById('grid'));
  iniciarGraficoConcl(meses, pts, animar);
}
function iniciarConcluidas(){
  document.getElementById('grid').addEventListener('change', e => {
    if (e.target.id === 'anoConcl') { conclUI.ano = e.target.value; conclUI.mes = null; render(); }
    if (e.target.id === 'catConcl') { conclUI.cat = e.target.value; conclUI.mes = null; render(); }
  });
}
function conclClique(e){
  if (e.target.closest('[data-concl-mais]')) { conclLimite += 240; render(); return true; }
  if (e.target.closest('[data-mes-fechar]')) { conclUI.mes = null; render(); return true; }
  const m = e.target.closest('[data-mes]');
  if (m) { const idx = parseInt(m.dataset.mes, 10); conclUI.mes = conclUI.mes === idx ? null : idx; render(); return true; }
  return false;
}
/* Segredo por nome variante (myToken, refresh_token, client_secret,
   privateKey, auth, bearer, chave, sgdbKey, psn_key...): deteccao por
   substring normalizada com allowlist de campos legitimos (author,
   keyAntiga, psnWorker...). Vale pro schema, pro backup e pro envio. */
const SEGREDO_PERMITIDOS_ENTRADA = new Set(['keyantiga', 'chaveantiga', 'author', 'authors',
  'autor', 'autores', 'psnworker', 'psnid', 'steamid', 'monkey', 'donkey', 'hockey', 'turkey', 'keyboard',
  'secretaria', 'ultimoacesso', 'lastaccess', 'accesscount', 'accesslevel', 'nivelacesso', 'temacesso',
  'refreshrate', 'refreshinterval', 'codename', 'zipcode', 'countrycode', 'codigopostal', 'cookieconsent',
  'playsession', 'sessionduration', 'isprivate', 'privateprofile', 'secretending', 'palavrachave',
  'authprovider', 'worldseed', 'publickey', 'shortcutkey', 'tokencount', 'tmdbid', 'gamepass',
  'seasonpass', 'battlepass', 'compass', 'bypass', 'surpass', 'trespass', 'overpass', 'underpass']);
/* Rodada 2/3/4: allowlist EXATA (authorToken/secretariaToken nao passam),
   acentos normalizados e casamento por segmento camel/snake,
   familias cred/sess/login, colados/plurais (mycred, logins, userpass, pw, tkn)
   e texto livre/headers. As tres copias (concluidas/firebase/syncmerge)
   sao identicas e testadas na mesma tabela. */
function nomeSegredoEntrada(k){
  if (typeof k !== 'string') return false;
  const semAcento = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = semAcento.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || SEGREDO_PERMITIDOS_ENTRADA.has(norm)) return false;
  const segmentos = semAcento
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const segSecretos = new Set(['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'pwd', 'pw', 'pws', 'tkn', 'tkns',
    'apikey', 'bearer', 'credential', 'credentials', 'credencial', 'credenciais', 'cred', 'creds',
    'npsso', 'sgdb', 'psnkey', 'chave', 'oauth', 'private', 'auth', 'authentication', 'authorization',
    'autenticacao', 'autorizacao', 'cookie', 'cookies', 'session', 'sessions', 'sessao', 'sessid', 'phpsessid', 'sess', 'login', 'logins',
    'pass', 'jwt', 'otp', 'pin', 'tok', 'igdb', 'tmdb', 'omdb', 'rawg', 'signature', 'sig', 'hmac',
    'code', 'verification', 'steamgriddb', 'keyvalue', 'passcode', 'passphrase', 'authcode', 'otpcode',
    'pincode', 'codigo', 'assinatura', 'totp', 'mfa', 'backupcodes', 'recoverycodes', 'seed', 'mnemonic',
    'csrf', 'xsrf', 'dsn', 'psk', 'cvv', 'cvc', 'iban', 'cpf', 'ssn', 'passport', 'passaporte',
    'certificado', 'certificate', 'cartao', 'keypair', 'connectionstring', 'databaseurl', 'redisurl',
    'mongouri', 'dbpass', 'authenticator', 'autenticador', 'refresh', 'access', 'acesso', 'contrasena',
    'passkey', 'passkeys', 'biometric', 'biometria', 'faceid', 'touchid']);
  const baseSeg = s => s.replace(/\d+$/, '');
  if (segmentos.some(s => segSecretos.has(s) || segSecretos.has(baseSeg(s)))) return true;
  if (segmentos.length > 1 && baseSeg(segmentos[segmentos.length - 1]) === 'key') return true;
  if (['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'apikey', 'bearer',
    'credential', 'credencial', 'credenciais', 'npsso', 'sgdb', 'psnkey', 'chave', 'oauth', 'privatekey',
    'authorization', 'autenticacao', 'autorizacao', 'cookie', 'session', 'sessao', 'sessid', 'phpsessid',
    'signature', 'hmac', 'steamgriddb', 'keyvalue', 'verificationcode', 'onetimecode',
    'igdb', 'tmdb', 'omdb', 'rawg', 'passcode', 'passphrase', 'authcode', 'otpcode', 'pincode',
    'accesskey', 'masterkey', 'encryptionkey', 'signingkey', 'authkey', 'workerkey', 'codigoacesso',
    'assinatura', 'backupcodes', 'recoverycodes', 'mnemonic', 'walletseed', 'connectionstring',
    'databaseurl', 'redisurl', 'mongouri', 'codigo', 'semente', 'autenticador', 'verificacao',
    'webhook', 'palavrapasse', 'palavradepasse', 'linkmagico', 'magiclink', 'resetlink', 'reseturl',
    'recoveryurl', 'signedurl', 'presignedurl', 'steamguard', 'dadosbancarios', 'cartaocredito',
    'creditcard', 'cardnumber', 'numerocartao', 'bankaccount', 'contabancaria', 'contabanco', 'keypair', 'certificado',
    'cartao', 'passaporte', 'passport', 'authenticator', 'loginsecure', 'keydata', 'keyinfo',
    'keyraw', 'keyval', 'keymaterial', 'recoveryphrase', 'seedphrase', 'secretphrase', 'magicurl',
    'inviteurl', 'verifyurl', 'confirmurl', 'invitelink', 'verifylink', 'confirmlink',
    'faceid', 'touchid', 'biometria', 'biometric', 'passkey', 'recoverykey', 'webhookurl',
    'resettoken', 'magictoken', 'invitetoken', 'contrasena'].some(x => norm.includes(x))) return true;
  if (/^(auth|private|jwt|otp|pwd|pw|pws|tkn|tkns|pin|sig|code|hmac|tok|key|pass|cred|creds|sess|login|logins|totp|mfa|seed|csrf|xsrf|dsn|psk|cvv|cvc|iban|cpf|ssn|acesso|access|refresh|codigo|secure)\d*$/.test(norm)) return true;
  if (['2fa'].includes(norm)) return true;
  if (/^(?:my|user|api|auth|db|app|psn|steam|aws|gcp|cloud|client|server|admin|valor|value|meu|minha)creds?\d*$/.test(norm)) return true;
  if (/^creds?(?:s|id|val|value|valor|data|info|key|token|pass|hash|file|json)\d*$/.test(norm)) return true;
  if (/^(?:my|user|steam|psn|dados|valor|value|auth|api|app|web|conta|account|admin|db|auto)?logins?\d*$/.test(norm)) return true;
  if (/^logins?(?:secure|usuario|user|data|info|token|key|pass|pwd|pw|id|val|value|valor|code|hash|cookie|session|url|link)\d*$/.test(norm)) return true;
  if (/(?:steam|psn|user|dados|meu|my|account|conta)logins?\d*$/.test(norm)) return true;
  if (/(?:user|db|admin|root|wifi|mail|email|smtp|ftp|ssh|vpn|proxy|app|web|login|auth|acct|account|master|old|new|my|meu|minha|sua|temp|tmp|api|client|server|secret|priv|private|key|store|vault|wallet|sudo|pin|net|lan|home|work|psn|steam|google|fb|firebase|git|github|gh|aws|sql|pg|mongo|redis)pass\d*$/.test(norm)) return true;
  if (/^(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|codigo|cred|sess)(value|valor|code|id)$/.test(norm)) return true;
  if (/^(value|valor)(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|codigo|cred|sess)$/.test(norm)) return true;
  if (norm.length > 3 && norm.endsWith('key')
      && !['hotkey', 'monkey', 'donkey', 'hockey', 'turkey'].includes(norm)) return true;
  return false;
}
function limparValoresSegredoEntrada(texto){
  if (typeof texto !== 'string' || !texto) return texto;
  const temCodif = /\\["']|&(?:quot|#34|#39|#x27);|%3[dDaA]/i.test(texto);
  const prePass = s => s
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[oculto]')
    .replace(/\b((?:Bearer|Basic)\s+|(?:Authorization|Auth):\s*(?:Token|ApiKey|Digest|Bot|OAuth)\s+)[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\b((?:Token|ApiKey|Digest|Bot|OAuth)\s+)(?=[A-Za-z0-9._~+/=-]*(?:\d|[._~+/=-])|[A-Za-z0-9]{12,})[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[oculto]')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[oculto]')
    .replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g, '[oculto]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[oculto]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[oculto]')
    .replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[oculto]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[oculto]')
    .replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, '[oculto]')
    .replace(/(?<![A-Za-z0-9-])((?:Set-)?Cookie\s*:\s*)[^\r\n|]+/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9-])((?:X-(?:Api|Auth|Hub|SGDB|Secret|Access|Session|Token)[A-Za-z0-9-]*|Authorization)\s*:\s*(?:(?:Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|AWS4-HMAC-SHA256)\s+)?)[^\s\r\n"'|]+/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9_])(otp|pin|totp|mfa|2fa|verification\s+code|c[oó]digo(?:\s+(?:de\s+)?(?:verifica[cç][aã]o|acesso|seguran[cç]a))?)\s*(?:[:=#-]\s*|\s+)(\d{4,10})\b/gi, '$1 [oculto]')
    .replace(/(?<![A-Za-z0-9.-])((?:pass[-_]?phrase|seed[-_]?phrase|recovery[-_]?phrase|secret[-_]?phrase|mnemonic|backup[-_]?codes|recovery[-_]?codes)\s*(?::|=)\s*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\r\n;|}\]]+)/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9.-])(["']?)([_A-Za-zÀ-ÿ][_A-Za-zÀ-ÿ0-9.-]{1,119})\1(\s*(?::|=)\s*)(?:"([^"\r\n]{1,})"|'([^'\r\n]{1,})'|([^\s"'`,;)}\]|]{1,}))/g,
      (m, aspa, chave, sep, v1, v2, v3) => {
        if (!nomeSegredoEntrada(chave)) return m;
        const val = v1 ?? v2 ?? v3 ?? '';
        if (!v1 && !v2 && /^(?:null|true|false|undefined|\[oculto\])$/i.test(val)) return m;
        if (!aspa && !v1 && !v2 && /^\s*:/.test(sep)
            && /^(?:session|cookie|login|code|key|secret|token|pin|pass|chave)$/i.test(chave)
            && !/(?:\d|[_~+/=-])/.test(val) && val.length < 12) return m;
        if (v1 !== undefined) return `${aspa}${chave}${aspa}${sep}"[oculto]"`;
        if (v2 !== undefined) return `${aspa}${chave}${aspa}${sep}'[oculto]'`;
        return `${aspa}${chave}${aspa}${sep}[oculto]`;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:senha|password|passwd|passphrase|secret|segredo|token|apikey|api_key|chave|credencial|credential|contrase[nñ]a|pin|otp|tkn|pwd|pw)(?:\s+(?:é|e|is|was|foi))?)[ \t]+(?!de\b|da\b|do\b|dos\b|das\b|of\b|the\b|and\b|or\b|in\b|on\b|at\b|for\b|to\b|a\b|o\b|e\b|em\b|no\b|na\b|ring\b|game\b|review\b|guide\b|tutorial\b|manager\b|vault\b|reset\b|hint\b|policy\b|status\b|mode\b|list\b|type\b|null\b|true\b|false\b|undefined\b|\[oculto\])(?:(?=\S*\d)[^\s"'`,;)}\]|]{2,}|[^\s"'`,;)}\]|]{3,})/gi,
      '$1 [oculto]')
    .replace(/(?<![A-Za-z0-9.-])([_A-Za-z0-9.-]*(?:secret|token|password|senha|apikey|chave|credencial|credential|cookie|session|tkn|pwd|pw)(?:\s+(?:é|e|is|was|foi))?)[ \t]+(?=[A-Za-z0-9._~+/=-]*(?:\d|[_~+/=-])|[A-Za-z0-9]{12,})[^\s"'`,;)}\]|]{2,}/gi,
      '$1 [oculto]');
  let res = prePass(texto);
  if (temCodif) {
    const decod = res
      .replace(/\\"/g, '"').replace(/\\'/g, "'")
      .replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&#x27;/gi, "'")
      .replace(/%3D/gi, '=').replace(/%3A/gi, ':');
    const limpoDecod = prePass(decod);
    if (limpoDecod !== decod) res = limpoDecod;
  }
  return res;
}
function ehIdSegredoEntrada(id){
  if (typeof id !== 'string' || !id) return false;
  if (limparUrlSegredoEntrada(id) !== id) return true;
  if (/^(?:jogo|av|livro)\|/i.test(id) || /^\d+$/.test(id) || /^psn:[A-Za-z0-9_-]+$/i.test(id) || /^col-[a-z0-9-]+$/i.test(id)) return false;
  if (!/\s/.test(id) && (nomeSegredoEntrada(id) || /[_a-z0-9-]\s*[:=]\s*[^\s]/i.test(id))) return true;
  return false;
}
/* URL conhecida (psnWorker/banner/capa/video) com userinfo ou parametro
   sensivel (?api_key=) nao vaza: limpa userinfo, parametros sensiveis e
   fragmento sensivel, preservando o resto da URL byte a byte. */
function limparUrlSegredoEntrada(v){
  if (typeof v !== 'string') return v;
  const limparUma = (s) => {
    let out = s.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^\/@?#]*@/i, '$1');
    const hashIdx = out.indexOf('#');
    let fragmento = '';
    if (hashIdx >= 0) { fragmento = out.slice(hashIdx); out = out.slice(0, hashIdx); }
    const qIdx = out.indexOf('?');
    let query = '';
    if (qIdx >= 0) { query = out.slice(qIdx + 1); out = out.slice(0, qIdx); }
    /* Segmento de path com segredo (token=..., /auth/<valor>, /otp/123456):
       remove o segmento sem mutilar o resto da URL. */
    out = out.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/]+)(\/.*)?$/i, (m, origem, caminho) => {
      if (!caminho) return origem;
      const segs = caminho.split('/');
      const limpos = [];
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        let dec = seg;
        try { dec = decodeURIComponent(seg); } catch {}
        const eq = dec.indexOf('=');
        if (eq > 0 && nomeSegredoEntrada(dec.slice(0, eq))) continue;
        const minSeg = /^(2fa|otp|pin|token|auth|totp|mfa|code|codigo|recovery)$/i.test(dec) ? 6 : 8;
        if ((nomeSegredoEntrada(dec) || /^(reset|confirm|confirmar|redefinir|recuperar|magic|verify|recovery|login|cred|sess|convite|invite|2fa)$/i.test(dec)) && segs[i + 1] && segs[i + 1].length >= minSeg) { i++; continue; }
        limpos.push(seg);
      }
      return origem + limpos.join('/');
    });
    if (query) {
      const params = query.split(/[&;]/).filter(p => {
        if (!p) return false;
        const nome = p.split(/=|%3[dD]/)[0];
        let dec = nome;
        try { dec = decodeURIComponent(nome.replace(/\+/g, ' ')); } catch {}
        const norm = dec.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .toLowerCase().replace(/[^a-z0-9]/g, '');
        return !(norm === 'key' || ['sig', 'signature', 'keypairid', 'phpsessid',
          'code', 'hmac', 'xamzsignature', 'xamzcredential', 'xamzsecuritytoken',
          'reset', 'magic', 'invite', 'convite', 'verify', 'recovery', 'confirm',
          'confirmar', 'redefinir', 'recuperar', '2fa'].includes(norm)
          || nomeSegredoEntrada(dec));
      });
      if (params.length) out = out + '?' + params.join('&');
    }
    if (fragmento && (/(?:token|secret|api_?key|auth|password|session|cookie|jwt|otp|pin|chave|credential|signature|sig|code|hmac|sess|cred|senha|segredo|codigo|sessao|assinatura|credencial|acesso|verificacao|authenticator|refresh|access|loginsecure|steamloginsecure|convite|invite|reset|magic|verify|recovery|confirm|confirmar|redefinir|recuperar|2fa|(?:key|pass|acesso|access|auth|token|secret|senha|chave|codigo|refresh|login|cred|sess|pw|tkn)(?:valor|value))=/i.test(fragmento)
        || /^#\/?(?:2fa|otp|pin|token|auth|totp|mfa|code|codigo)\/[A-Za-z0-9._~%+-]{6,}/i.test(fragmento)
        || /^#\/?(?:reset|senha|password|recovery|confirm|verify|magic|login|cred|sess|convite|invite|redefinir|confirmar|recuperar|segredo|refresh|access|authenticator)\/[A-Za-z0-9._~%+-]{8,}/i.test(fragmento))) {
      fragmento = '';
    }
    return out + fragmento;
  };
  const s = v.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s)) return limparValoresSegredoEntrada(limparUma(s));
  const urlsLimpas = v.replace(/(?<![A-Za-z0-9-.])([a-z][a-z0-9+.-]{0,15}:\/\/[^\s"'<>]+|\/\/[^\s"'<>]+|(?:www\.)?(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?:\/[^\s"'<>]*)?(?:[?#][^\s"'<>]*|\/(?:auth|token|reset|senha|segredo|codigo|redefinir|confirmar|recuperar|recovery|login|cred|sess|convite|invite|magic|verify|otp|pin|2fa)[=\/][^\s"'<>]*))/gi, m => {
    const pont = /[.,;)\]]+$/.exec(m);
    const sufixo = pont ? pont[0] : '';
    const corpo = sufixo ? m.slice(0, -sufixo.length) : m;
    const limpa = corpo.startsWith('//') ? '//' + limparUma('https:' + corpo).slice(8)
      : (/^[a-z][a-z0-9+.-]*:\/\//i.test(corpo) ? limparUma(corpo) : limparUma('https://' + corpo).slice(8));
    return limpa + sufixo;
  });
  return limparValoresSegredoEntrada(urlsLimpas);
}
function corteBemFormadoEntrada(s){
  return typeof s.toWellFormed === 'function' ? s.toWellFormed()
    : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}
function definirEntrada(obj, k, v){
  Object.defineProperty(obj, k, {value: v, enumerable: true, writable: true, configurable: true});
}
/* Clone profundo removendo campo com nome de segredo em qualquer nivel
   (sem mutar o original). Chave de mapa de id NAO passa por aqui: quem
   chama aplica por entidade, pra id legitimo nao sumir. */
function clonarSemSegredosEntrada(v, prof = 0){
  if (typeof v === 'string') return limparUrlSegredoEntrada(v);
  if (Array.isArray(v)) return prof >= 20 ? [] : v.map(el => clonarSemSegredosEntrada(el, prof + 1));
  if (v && typeof v === 'object') {
    if (prof >= 20) return {};
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (nomeSegredoEntrada(k)
          && !(k === 'key' && typeof v.c === 'string' && typeof v.t === 'string')) continue;
      definirEntrada(out, k, clonarSemSegredosEntrada(val, prof + 1));
    }
    return out;
  }
  return v;
}
function clonarProfundoEntrada(v, prof = 0){
  if (typeof v === 'string') return limparUrlSegredoEntrada(v);
  if (Array.isArray(v)) return prof >= 20 ? [] : v.map(el => clonarProfundoEntrada(el, prof + 1));
  if (v && typeof v === 'object') {
    if (prof >= 20) return {};
    const out = {};
    for (const [k, val] of Object.entries(v)) definirEntrada(out, k, clonarProfundoEntrada(val, prof + 1));
    return out;
  }
  return v;
}
function mapaEntidadesSemSegredosEntrada(mapa){
  const out = {};
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) return out;
  for (const [id, ent] of Object.entries(mapa)) {
    if (ehIdSegredoEntrada(id)) continue;
    definirEntrada(out, id, clonarSemSegredosEntrada(ent));
  }
  return out;
}
function cfgSemSegredosEntrada(cfg){
  const mapasId = new Set(['destravados', 'travados', 'destravadosId',
    'travadosId', 'removidos', 'banners']);
  const out = {};
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg)) {
    if (k === 'psnKey' || nomeSegredoEntrada(k)) continue;
    if (k === 'prioridade') {
      if (v === 'steam' || v === 'psn' || v === 'melhor') definirEntrada(out, k, v);
      continue;
    }
    if (k === 'ocultos') {
      if (Array.isArray(v)) definirEntrada(out, k, v.filter(x => (typeof x === 'string' || typeof x === 'number') && !ehIdSegredoEntrada(String(x))).map(String));
      continue;
    }
    if (k === 'psnWorker') {
      definirEntrada(out, k, typeof v === 'string' ? limparUrlSegredoEntrada(v) : '');
      continue;
    }
    if (k === 'banners') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoEntrada(id) || typeof val !== 'string') continue;
          definirEntrada(m, id, limparUrlSegredoEntrada(val));
        }
        definirEntrada(out, k, m);
      }
      continue;
    }
    if (k === 'removidos') {
      if (Array.isArray(v)) {
        definirEntrada(out, k, v.filter(x => (typeof x === 'string' || typeof x === 'number') && !ehIdSegredoEntrada(String(x))).map(String));
      } else if (v && typeof v === 'object') {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoEntrada(id)) continue;
          const n = Number(val);
          if (Number.isFinite(n) && n > 0) definirEntrada(m, id, Math.floor(n));
        }
        definirEntrada(out, k, m);
      }
      continue;
    }
    if (mapasId.has(k)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoEntrada(id)) continue;
          definirEntrada(m, id, clonarSemSegredosEntrada(val));
        }
        definirEntrada(out, k, m);
      }
      continue;
    }
    definirEntrada(out, k, clonarSemSegredosEntrada(v));
  }
  return out;
}
function fontesSemSegredosEntrada(fontes){
  const out = {};
  if (!fontes || typeof fontes !== 'object' || Array.isArray(fontes)) return out;
  for (const [k, v] of Object.entries(fontes)) {
    if (nomeSegredoEntrada(k)) continue;
    if (k === 'on' && v && typeof v === 'object' && !Array.isArray(v)) {
      const on = {};
      for (const fk of Object.keys(v)) {
        if (nomeSegredoEntrada(fk)) continue;
        if (Object.keys(on).length >= 64) break;
        definirEntrada(on, fk, !!v[fk]);
      }
      definirEntrada(out, k, on);
    } else if (k === 'ordem' && Array.isArray(v)) {
      definirEntrada(out, k, v.filter(x => typeof x === 'string' && !nomeSegredoEntrada(x)).map(x => limparUrlSegredoEntrada(x)));
    } else {
      definirEntrada(out, k, clonarSemSegredosEntrada(v));
    }
  }
  return out;
}
/* Backup SEM segredos: chaves de API e chave do Worker PSN ficam só neste
   aparelho — TODAS as secoes sao sanitizadas, nao so perfil/cfg.
   Função pura, testada em testes/smoke.mjs. */
/* achsStr e opaco pro clone generico: token dentro da tupla vazava no
   backup. Parseia, limpa cada tupla (so escalar; objeto/aninhado sai)
   e re-serializa. */
function sanitizarTuplaConquistaEntrada(a){
  if (!Array.isArray(a)) return null;
  return a.slice(0, 12).map((v, i) => {
    if (typeof v === 'string') {
      if ((i === 2 || i === 3) && /^\s*(?:javascript|data|vbscript):/i.test(v)) return '';
      return limparUrlSegredoEntrada(corteBemFormadoEntrada(v.slice(0, i === 0 ? 500 : 2048)));
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (typeof v === 'boolean' || v === null) return v;
    return '';
  });
}
function sanitizarConquistasBackupEntrada(obj){
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [id, ent] of Object.entries(obj)) {
    if (!ent || typeof ent !== 'object' || Array.isArray(ent)) continue;
    const limpo = clonarSemSegredosEntrada(ent);
    let arr = null;
    if (typeof ent.achsStr === 'string' && ent.achsStr.length > 2) {
      try { arr = JSON.parse(ent.achsStr); } catch { arr = null; }
    } else if (Array.isArray(ent.achs)) arr = ent.achs;
    delete limpo.achs;
    if (Array.isArray(arr)) {
      const tuplas = arr.map(sanitizarTuplaConquistaEntrada).filter(Boolean).slice(0, 2000);
      if (tuplas.length) limpo.achsStr = JSON.stringify(tuplas);
      else delete limpo.achsStr;
    } else {
      delete limpo.achsStr;
    }
    definirEntrada(out, id, limpo);
  }
  return out;
}
function montarBackup(d){
  const perfilSrc = d.perfil && typeof d.perfil === 'object' ? d.perfil : {};
  const perfilLimpo = sanitizarPerfilEntrada(
    typeof limparPerfilMinimo === 'function' ? limparPerfilMinimo(perfilSrc) : perfilSrc);
  const limparItemBkp = n => {
    const out = clonarSemSegredosEntrada(n);
    if (out && typeof out === 'object') {
      const k = Object.hasOwn(out, 'key') ? out.key : out.id;
      if (typeof k === 'string' && ehIdSegredoEntrada(k)) return null;
    }
    return out;
  };
  const limparColBkp = c => {
    const out = clonarSemSegredosEntrada(c);
    if (!out || typeof out !== 'object') return null;
    const itensLimpos = Array.isArray(out.itens) ? out.itens.filter(m => typeof m === 'string' && !ehIdSegredoEntrada(m)) : [];
    const idCol = (typeof out.id === 'string' && out.id && !ehIdSegredoEntrada(out.id))
      ? out.id : 'col-' + hashEntradaTexto((out.nome || '') + '\n' + itensLimpos.join('\n'));
    return {...out, id: idCol, itens: itensLimpos};
  };
  return {
    versao: 2, escalaNotas: 10, exportado: new Date().toISOString(),
    edicoes: mapaEntidadesSemSegredosEntrada(d.edicoes),
    novos: Array.isArray(d.novos) ? d.novos.map(limparItemBkp).filter(Boolean) : d.novos,
    capas: mapaEntidadesSemSegredosEntrada(d.capas),
    fontes: fontesSemSegredosEntrada(d.fontes),
    perfil: perfilLimpo,
    colecoes: Array.isArray(d.colecoes) ? d.colecoes.map(limparColBkp).filter(Boolean) : d.colecoes,
    conquistas: sanitizarConquistasBackupEntrada(d.conquistas),
    conquistasCfg: cfgSemSegredosEntrada(d.conquistasCfg)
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
/* Schema único de entrada (backup + sync + carga local): campo conhecido
   é validado por tipo; campo desconhecido é preservado com teto de
   quantidade/tamanho (extensível sem recriar documento >1 MiB). Nome de
   campo com '|' é rejeitado (quebraria o caminho da mescla) e nome de
   segredo nunca é preservado. Nome reservado (__.*__), vazio ou longo
   (>1500 bytes) E preservado localmente: quem renomeia de forma
   reversivel e a fronteira do Firestore (prepararParaFirestore), e a
   leitura desembrulha. '__proto__' nunca vira chave de mapa de mídias
   (em conquistas/cfg ele é id legítimo, tratado lá). */
const PROIBIDAS_MAPA = new Set(['__proto__']);
const CAMPOS_SOCIAIS_PERFIL = new Set(['nome', 'foto', 'avatar', 'bio', 'email', 'uid', 'username', 'apelido']);
const FONTES_CONHECIDAS = new Set(['tmdb', 'omdb', 'igdb', 'jikan', 'anilist', 'mangadex', 'openlibrary', 'googlebooks']);
const FONTE_ID_OK = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
function campoDesconhecidoOk(k){
  return typeof k === 'string' && k.length <= 16384 && !k.includes('|') && !nomeSegredoEntrada(k);
}
const _ENC_UTF8_ENTRADA = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function bytesUtf8CampoEntrada(s){
  if (typeof s !== 'string' || !s) return 0;
  try { return _ENC_UTF8_ENTRADA ? _ENC_UTF8_ENTRADA.encode(s).length : unescape(encodeURIComponent(s)).length; } catch { return s.length * 3; }
}
function custoChaveCampoEntrada(k){
  const b = bytesUtf8CampoEntrada(k);
  const esc = (!k || /^__.*__$/.test(k) || k.startsWith('hub-esc~v1~') || b > 1500) ? b + 64 : 3;
  return b + esc;
}
function clonarCampoSeguro(v, prof = 0, orcamento = {restante: 8192}){
  if (v === null || typeof v === 'boolean') { orcamento.restante -= 5; return v; }
  if (typeof v === 'number') { orcamento.restante -= 12; return Number.isFinite(v) ? v : null; }
  if (typeof v === 'string') {
    const b = bytesUtf8CampoEntrada(v);
    if (b + 2 > orcamento.restante) return undefined;
    orcamento.restante -= b + 2;
    return limparUrlSegredoEntrada(corteBemFormadoEntrada(v));
  }
  if (prof >= 12 || typeof v !== 'object' || orcamento.restante <= 0) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    if (v.length > 200 || orcamento.restante < 32) return undefined;
    orcamento.restante -= 32;
    for (const el of v) {
      if (orcamento.restante <= 0) break;
      if (Array.isArray(el)) orcamento.restante -= 48;
      const cl = clonarCampoSeguro(el, prof + 1, orcamento);
      if (cl !== undefined) out.push(cl);
    }
    return out;
  }
  if (orcamento.restante < 32) return undefined;
  orcamento.restante -= 32;
  const out = {};
  let n = 0;
  for (const [ck, cv] of Object.entries(v)) {
    if (!campoDesconhecidoOk(ck)) continue;
    const ckb = custoChaveCampoEntrada(ck);
    if (++n > 50 || orcamento.restante < ckb) continue;
    orcamento.restante -= ckb;
    const cl = clonarCampoSeguro(cv, prof + 1, orcamento);
    if (cl !== undefined) definirEntrada(out, ck, cl);
  }
  return out;
}
function preservarDesconhecidosEntrada(origem, destino, conhecidos, tetoBytes){
  if (!origem || typeof origem !== 'object' || Array.isArray(origem)) return destino;
  const orcamento = {restante: tetoBytes};
  let n = 0;
  for (const [k, v] of Object.entries(origem)) {
    if (conhecidos.has(k) || !campoDesconhecidoOk(k)) continue;
    const ckb = custoChaveCampoEntrada(k);
    if (++n > 32 || orcamento.restante < ckb) continue;
    orcamento.restante -= ckb;
    const cl = clonarCampoSeguro(v, 0, orcamento);
    if (cl !== undefined) definirEntrada(destino, k, cl);
  }
  return destino;
}
/* Perfil extensível: coresAbas/naoDuplicados validados, desconhecido
   preservado com teto, campo social legado e segredo fora. */
function sanitizarPerfilEntrada(p){
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const out = {};
  if (p.coresAbas && typeof p.coresAbas === 'object' && !Array.isArray(p.coresAbas)) {
    const ca = typeof normalizarCoresAbas === 'function' ? normalizarCoresAbas(p.coresAbas) : limparMapaSeguro(p.coresAbas);
    if (Object.keys(ca).length) out.coresAbas = ca;
  }
  if (Object.hasOwn(p, 'naoDuplicados')) {
    let rawNd = p.naoDuplicados;
    if (Array.isArray(rawNd)) {
      rawNd = rawNd.map(g => Array.isArray(g) ? g.filter(id => !ehIdSegredoEntrada(String(id || '')))
        : (g && typeof g === 'object' && Array.isArray(g.ids) ? {...g, ids: g.ids.filter(id => !ehIdSegredoEntrada(String(id || '')))} : g));
    }
    const marcas = typeof normalizarNaoDuplicados === 'function' ? normalizarNaoDuplicados(rawNd) : undefined;
    if (marcas !== undefined) out.naoDuplicados = marcas;
  }
  const conhecidos = new Set(['coresAbas', 'naoDuplicados', ...CAMPOS_SOCIAIS_PERFIL]);
  return preservarDesconhecidosEntrada(p, out, conhecidos, 16384);
}
function sanitizarFontes(raw, baseFontes = null){
  const fonteIdOk = x => typeof x === 'string' && FONTE_ID_OK.test(x)
    && !['tostring', 'constructor', 'prototype', 'valueof', 'hasownproperty'].includes(x.toLowerCase())
    && (FONTES_CONHECIDAS.has(x) || !nomeSegredoEntrada(x));
  const ordemDe = v => Array.isArray(v) ? [...new Set(v.filter(fonteIdOk))].slice(0, 40) : [];
  const baseOrdem = ordemDe(baseFontes?.ordem);
  const baseOn = (baseFontes?.on && typeof baseFontes.on === 'object' && !Array.isArray(baseFontes.on)) ? baseFontes.on : {};
  /* fontes.on com teto de contagem (100 mil entradas num backup passava
     de 1 MiB sozinho): conhecidas primeiro, desconhecidas ate o teto. */
  const ON_MAX = 64;
  const onBruto = {};
  for (const [fk, fv] of Object.entries(baseOn)) {
    if (fonteIdOk(fk)) onBruto[fk] = !!fv;
  }
  let ordem = [...baseOrdem];
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Array.isArray(raw.ordem)) {
      const filtrada = ordemDe(raw.ordem);
      /* Fonte desconhecida (versão mais nova) fica na ordem, no fim das
         conhecidas que faltam — aparelho antigo não apaga a fonte nova. */
      ordem = [...filtrada, ...[...FONTES_CONHECIDAS].filter(id => !filtrada.includes(id))];
    }
    if (raw.on && typeof raw.on === 'object' && !Array.isArray(raw.on)) {
      for (const [fk, fv] of Object.entries(raw.on)) {
        if (fonteIdOk(fk)) onBruto[fk] = !!fv;
      }
    }
    preservarDesconhecidosEntrada(raw, out, new Set(['ordem', 'on']), 8192);
  }
  const on = {};
  for (const fk of [...FONTES_CONHECIDAS, ...Object.keys(onBruto)]) {
    if (Object.hasOwn(on, fk) || !Object.hasOwn(onBruto, fk)) continue;
    if (Object.keys(on).length >= ON_MAX) break;
    on[fk] = onBruto[fk];
  }
  if (!ordem.length) ordem = [...FONTES_CONHECIDAS];
  out.ordem = ordem;
  out.on = on;
  return out;
}
function hashEntradaTexto(texto){
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
/* Coleção com id inválido NÃO some (a deleção propagaria): ganha id
   determinístico derivado do conteúdo, igual nos dois aparelhos. Tipo
   errado em campo conhecido é sanitizado (itens string -> []), nunca
   preservado cru quebrando push/includes. */
function tamFsEntrada(v){
  if (v === null || typeof v === 'boolean') return 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'string') {
    let b = v.length;
    try { b = new TextEncoder().encode(v).length; } catch {}
    return b + 1;
  }
  if (Array.isArray(v)) {
    let t = 16;
    for (const el of v) t += tamFsEntrada(el);
    return t;
  }
  if (v && typeof v === 'object') {
    let t = 32;
    for (const [k, val] of Object.entries(v)) {
      let bk = k.length;
      try { bk = new TextEncoder().encode(k).length; } catch {}
      t += bk + 1 + tamFsEntrada(val);
    }
    return t;
  }
  return 1;
}
function sanitizarColecoes(raw, meta = null){
  if (!Array.isArray(raw)) return [];
  const out = [];
  const idsVistos = new Set();
  const orcamentoDesconhecidos = {restante: 65536};
  let totalItens = 0;
  let bytesFsRestantes = 750 * 1024;
  let truncou = raw.length > 500;
  for (const c of raw.slice(0, 500)) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    if (bytesFsRestantes < 128) { truncou = true; break; }
    const nome = (typeof c.nome === 'string' && c.nome.trim())
      ? corteBemFormadoEntrada(limparUrlSegredoEntrada(c.nome.trim().slice(0, 120))) : 'Coleção sem nome';
    const rawId = (typeof c.id === 'string' && c.id.length <= 80 && (c.id === '' || c.id.trim()) && !ehIdSegredoEntrada(c.id))
      ? c.id : '';
    const outCBase = {id: rawId || 'col-tmp', nome, itens: []};
    preservarDesconhecidosEntrada(c, outCBase, new Set(['id', 'nome', 'itens']), Math.min(4096, orcamentoDesconhecidos.restante));
    const baseTam = tamFsEntrada(outCBase);
    let itensTam = 0;
    let itens = [];
    if (Array.isArray(c.itens)) {
      const limItens = Math.max(0, Math.min(2000, 20000 - totalItens));
      const vistosItem = new Set();
      for (const rawIt of c.itens) {
        if (typeof rawIt !== 'string' || rawIt.length > 500 || rawIt === '__proto__' || ehIdSegredoEntrada(rawIt)) continue;
        if (vistosItem.has(rawIt)) continue;
        vistosItem.add(rawIt);
        if (itens.length >= limItens) { truncou = true; break; }
        const custoItem = bytesUtf8CampoEntrada(rawIt) + 1;
        if (baseTam + itensTam + custoItem > bytesFsRestantes) { truncou = true; break; }
        itensTam += custoItem;
        itens.push(rawIt);
      }
      totalItens += itens.length;
    }
    let id = rawId || ('col-' + hashEntradaTexto(nome + '\n' + [...itens].sort().join('\n')));
    if (idsVistos.has(id)) {
      let sufixo = 2;
      while (idsVistos.has(id + '-' + sufixo)) sufixo++;
      id = id + '-' + sufixo;
    }
    idsVistos.add(id);
    const outC = {...outCBase, id, itens};
    const fsTam = tamFsEntrada(outC);
    if (fsTam > bytesFsRestantes) { truncou = true; break; }
    bytesFsRestantes -= fsTam;
    orcamentoDesconhecidos.restante -= Math.min(orcamentoDesconhecidos.restante, fsTam);
    out.push(outC);
  }
  if (truncou && meta && typeof meta === 'object') {
    meta.truncadas = meta.truncadas || [];
    if (!meta.truncadas.includes('colecoes')) meta.truncadas.push('colecoes');
  }
  return out;
}
function sanitizarCapasEntrada(raw){
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (PROIBIDAS_MAPA.has(k) || k.length > 500 || ehIdSegredoEntrada(k)) continue;
    if (++n > 10000) break;
    if (v === null) { definirEntrada(out, k, null); continue; }
    if (typeof v === 'string') {
      const u = v.trim();
      if (/^https?:\/\//i.test(u)) definirEntrada(out, k, corteBemFormadoEntrada(limparUrlSegredoEntrada(u).slice(0, 2048)));
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const capa = {};
      if (typeof v.u === 'string' && /^https?:\/\//i.test(v.u.trim())) capa.u = corteBemFormadoEntrada(limparUrlSegredoEntrada(v.u.trim()).slice(0, 2048));
      if (typeof v.f === 'string' && v.f.trim()) capa.f = corteBemFormadoEntrada(limparUrlSegredoEntrada(v.f.trim().slice(0, 80)));
      preservarDesconhecidosEntrada(v, capa, new Set(['u', 'f']), 1024);
      if (Object.keys(capa).length) definirEntrada(out, k, capa);
    }
  }
  return out;
}
function sanitizarDadosEntrada(d, opts = {}){
  const o = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
  /* Seção ausente/tipo errado é AUSENTE, não vazia: quem chama decide
     (sync trata como "não mudou"; backup mantém o local). */
  const ausentes = [];
  const presente = (secao, tipoOk) => {
    const ok = Object.hasOwn(o, secao) && tipoOk(o[secao]);
    if (!ok) ausentes.push(secao);
    return ok;
  };
  const ehObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  presente('edicoes', ehObj);
  presente('novos', Array.isArray);
  presente('capas', ehObj);
  presente('colecoes', Array.isArray);
  presente('perfil', ehObj);
  presente('fontes', ehObj);
  const edicoesLimpas = limparMapaSeguro(o.edicoes, {validarEdicao: true});
  const valNovos = validarItensBackup(o.novos);
  const capasLimpas = sanitizarCapasEntrada(o.capas);
  const trEntrada = Array.isArray(o?.meta?.truncadas) ? o.meta.truncadas : (Array.isArray(o?.truncadas) ? o.truncadas : []);
  const metaSan = {truncadas: trEntrada.filter(s => typeof s === 'string' && ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes'].includes(s))};
  const colecoesLimpas = sanitizarColecoes(o.colecoes, metaSan);
  const perfilLimpo = typeof limparPerfilMinimo === 'function' ? limparPerfilMinimo(o.perfil) : sanitizarPerfilEntrada(o.perfil);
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
  return {dados, descartados: valNovos.descartados, ausentes, truncadas: metaSan.truncadas};
}
function sanitizarCamposMidia(raw, sub = {}){
  const strLim = (v, max = 300) => (v == null ? null
    : (typeof v === 'string' ? corteBemFormadoEntrada(limparUrlSegredoEntrada(v.slice(0, max))) : undefined));
  const urlLim = v => {
    if (v == null) return null;
    if (typeof v !== 'string') return undefined;
    const s = v.trim();
    return /^https?:\/\//i.test(s) ? corteBemFormadoEntrada(limparUrlSegredoEntrada(s).slice(0, 2048)) : null;
  };
  const numFin = (v, min = -Infinity, max = Infinity) => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  const orcamentoDesconhecidos = {restante: 8192};
  let qtdDesconhecidos = 0;
  for (const [sk, sv] of Object.entries(raw || {})) {
    if (sk === 'n') {
      sub.n = numFin(sv, 0, 10);
    } else if (sk === 't') {
      if (typeof sv === 'string' && sv.trim()) sub.t = corteBemFormadoEntrada(limparUrlSegredoEntrada(sv.trim().slice(0, 300)));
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
      else if (typeof sv === 'string' || typeof sv === 'number') sub[sk] = limparUrlSegredoEntrada(String(sv).trim()).slice(0, 64) || null;
    } else if (sk === 'conqIds') {
      if (sv == null) sub.conqIds = null;
      else if (Array.isArray(sv)) {
        const ids = [...new Set(sv.filter(x => typeof x === 'string' || typeof x === 'number').map(x => limparUrlSegredoEntrada(String(x).trim()).slice(0, 64)).filter(Boolean))].slice(0, 10);
        sub.conqIds = ids.length ? ids : null;
      }
    } else if (sk === 'tags') {
      if (Array.isArray(sv)) sub.tags = sv.filter(x => typeof x === 'string' && x.trim()).slice(0, 50).map(x => limparUrlSegredoEntrada(x.trim().slice(0, 60)));
      else if (sv == null) sub.tags = null;
    } else if (sk === 'platAuto') {
      sub.platAuto = sv ? 1 : null;
    } else if (sk === 'platAutoAnterior') {
      const v = strLim(sv, 40);
      if (v !== undefined) sub.platAutoAnterior = v;
    } else if (sk === 'platAutoEm') {
      const n = numFin(sv, 0);
      if (sv == null || n !== null) sub.platAutoEm = n;
    } else if (sk === 'platAutoK') {
      const v = strLim(sv, 40);
      if (v !== undefined) sub.platAutoK = v;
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
      if (!campoDesconhecidoOk(sk) || ++qtdDesconhecidos > 32 || orcamentoDesconhecidos.restante <= 0) continue;
      orcamentoDesconhecidos.restante -= sk.length + 3;
      const cl = clonarCampoSeguro(sv, 0, orcamentoDesconhecidos);
      if (cl !== undefined) definirEntrada(sub, sk, cl);
    }
  }
  return sub;
}
function limparMapaSeguro(obj, {preservarNulos = false, validarEdicao = false} = {}){
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(obj)) {
    if (PROIBIDAS_MAPA.has(k) || typeof k !== 'string' || k.length > 500 || ehIdSegredoEntrada(k)) continue;
    if (++n > 10000) break;
    if (v == null) {
      if (preservarNulos) definirEntrada(out, k, null);
      continue;
    }
    if (typeof v === 'object' && !Array.isArray(v)) {
      if (validarEdicao) {
        definirEntrada(out, k, sanitizarCamposMidia(v));
      } else {
        const sub = {};
        const orcamento = {restante: 4096};
        for (const [sk, sv] of Object.entries(v)) {
          if (!campoDesconhecidoOk(sk)) continue;
          if (sk === 'n' && sv != null) {
            const num = Number(sv);
            sub[sk] = Number.isFinite(num) ? num : null;
          } else {
            orcamento.restante -= sk.length + 3;
            const cl = clonarCampoSeguro(sv, 0, orcamento);
            if (cl !== undefined) definirEntrada(sub, sk, cl);
          }
        }
        definirEntrada(out, k, sub);
      }
    } else if (!validarEdicao) {
      const cl = clonarCampoSeguro(v, 0, {restante: 4096});
      if (cl !== undefined) definirEntrada(out, k, cl);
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
    const kLimpa = typeof raw.key === 'string' && !ehIdSegredoEntrada(raw.key)
      ? limparUrlSegredoEntrada(raw.key).slice(0, 500) : '';
    const kRaw = kLimpa && !PROIBIDAS_MAPA.has(kLimpa) && !ehIdSegredoEntrada(kLimpa)
      ? kLimpa
      : (item.c + '|' + item.t);
    if (PROIBIDAS_MAPA.has(kRaw) || chavesVistas.has(kRaw)) {
      descartados++;
      continue;
    }
    chavesVistas.add(kRaw);
    item.key = kRaw;
    if (typeof raw.id === 'string' && raw.id && !ehIdSegredoEntrada(raw.id)) {
      const idLimpo = limparUrlSegredoEntrada(raw.id).slice(0, 500);
      if (idLimpo && !PROIBIDAS_MAPA.has(idLimpo) && !ehIdSegredoEntrada(idLimpo)) item.id = idLimpo;
    }
    validos.push(item);
  }
  return {validos, descartados};
}
/* Importação atômica: computa o estado novo inteiro (inclusive o prompt
   do Worker) ANTES de tocar em qualquer global/storage; depois grava
   conferindo cada escrita. Falha no meio = rollback completo (globais +
   storage) e retorno ok:false — nunca estado misto nem toast de sucesso.
   No IndexedDB a falha pode ser assíncrona: o retorno traz `desfazer()`
   pro importarBackup chamar se a confirmação de persistência falhar. */
function aplicarDadosBackup(d, opts = {}){
  const {confirmar = (msg => confirm(msg)), agoraMs = Date.now()} = opts;
  const tinhaConqAntes = Object.keys(conquistasSync || {}).length > 0;
  const chavesIgnoradas = !!(d.chaves && typeof d.chaves === 'object');

  /* ---- fase 1: computar tudo, sem efeito colateral ---- */
  const {dados: limpos, descartados, ausentes, truncadas} = sanitizarDadosEntrada(d, {fontesBase: typeof configFontes !== 'undefined' ? configFontes : null});
  const ausente = secao => ausentes.includes(secao) || (Array.isArray(truncadas) && truncadas.includes(secao));
  const novoEstado = {
    edicoes: ausente('edicoes') ? edicoes : limpos.edicoes,
    novos: ausente('novos') ? novos : limpos.novos,
    capas: ausente('capas') ? capas : limpos.capas,
    colecoes: ausente('colecoes') ? colecoes : limpos.colecoes,
    perfil: ausente('perfil') ? perfil : limpos.perfil,
    fontes: ausente('fontes') ? configFontes : limpos.fontes,
    conquistasSync,
    conquistasCfg
  };
  if (!ausente('perfil') && !Object.hasOwn(novoEstado.perfil, 'naoDuplicados')
      && perfil && Object.hasOwn(perfil, 'naoDuplicados')) {
    // Backup antigo sem naoDuplicados não apaga as marcas atuais.
    novoEstado.perfil = {...novoEstado.perfil, naoDuplicados: perfil.naoDuplicados};
  }
  let conqAlterados = [];
  if (d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas)) {
    const imp = sanitizarConquistasParaSync(d.conquistas);
    const mescladas = {...conquistasSync};
    Object.entries(imp).forEach(([id, ent]) => {
      const antes = Object.hasOwn(mescladas, id) ? mescladas[id] : undefined;
      const antesStr = JSON.stringify(antes || null);
      const mesclada = typeof mesclarEntradaConquistaCurada === 'function'
        ? mesclarEntradaConquistaCurada(antes, ent)
        : (typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(antes, ent) : ent);
      definirEntrada(mescladas, id, mesclada);
      if (JSON.stringify(mesclada) !== antesStr) conqAlterados.push(id);
    });
    novoEstado.conquistasSync = mescladas;
  }
  let origemWorkerMudou = false;
  if (d.conquistasCfg && typeof d.conquistasCfg === 'object' && !Array.isArray(d.conquistasCfg)) {
    const psnWorkerLocal = conquistasCfg.psnWorker || '';
    const psnKeyLocal = conquistasCfg.psnKey || '';
    const remLocal = {...(conquistasCfg.removidos || {})};
    const travLocal = {...(conquistasCfg.travados || {})};
    const travIdLocal = {...(conquistasCfg.travadosId || {})};
    const proxCfg = normalizarConqCfg(d.conquistasCfg);
    proxCfg.psnKey = '';
    const workerSeguroFn = typeof urlWorkerSegura === 'function'
      ? urlWorkerSegura
      : (u => (/^https:\/\//i.test(String(u || '')) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(String(u || ''))) ? String(u).trim().replace(/\/+$/, '') : '');
    proxCfg.psnWorker = workerSeguroFn(proxCfg.psnWorker);
    /* Backup sem Worker (ou lixo) nao apaga Worker+chave locais. */
    if (!proxCfg.psnWorker) proxCfg.psnWorker = psnWorkerLocal;
    // Não ressuscita remoções ou travamentos antigos sobre aparelho já ativo;
    // mas em aparelho novo (!tinhaConqAntes), preserva travados/removidos do backup.
    if (tinhaConqAntes) {
      proxCfg.removidos = remLocal;
      proxCfg.travados = travLocal;
      proxCfg.travadosId = travIdLocal;
    }
    const origAntes = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(psnWorkerLocal) : psnWorkerLocal;
    const origNova = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(proxCfg.psnWorker) : proxCfg.psnWorker;
    if (proxCfg.psnWorker && proxCfg.psnWorker !== psnWorkerLocal) {
      let aceitarWorker = false;
      try {
        aceitarWorker = confirmar(`Este backup aponta o Worker PlayStation para:\n${proxCfg.psnWorker}\n\nEle sincroniza com outros aparelhos e recebe solicitações da PSN/SGDB. Aceitar este endereço? (A chave atual do Worker será limpa por segurança.)`);
      } catch { aceitarWorker = false; }
      if (!aceitarWorker) proxCfg.psnWorker = psnWorkerLocal;
    }
    const cfgMesclada = typeof mesclarConqCfg === 'function'
      ? mesclarConqCfg(null, conquistasCfg, proxCfg)
      : proxCfg;
    /* Import e acao explicita: Worker/prioridade aceitos no prompt
       aplicam, nao decidem por desempate lexicografico da mescla. */
    cfgMesclada.psnWorker = proxCfg.psnWorker;
    if (['steam', 'psn', 'melhor'].includes(d.conquistasCfg.prioridade)) {
      cfgMesclada.prioridade = proxCfg.prioridade;
    } else {
      cfgMesclada.prioridade = conquistasCfg.prioridade || 'steam';
    }
    const origFinal = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(cfgMesclada.psnWorker) : cfgMesclada.psnWorker;
    if (origFinal && origFinal === origAntes) {
      cfgMesclada.psnKey = psnKeyLocal;
    } else {
      cfgMesclada.psnKey = '';
      origemWorkerMudou = true;
    }
    novoEstado.conquistasCfg = cfgMesclada;
  }

  /* ---- snapshot pra rollback (globais + storage cru) ---- */
  const globaisAntes = {edicoes, novos, capas, colecoes, perfil, configFontes, conquistasSync, conquistasCfg,
    notifs: typeof notifs !== 'undefined' ? JSON.parse(JSON.stringify(notifs)) : null};
  const chaveOu = (valor, padrao) => { try { return valor(); } catch { return padrao; } };
  const K = {
    edicoes: chaveOu(() => EDICOES_KEY, 'hub-midias-edicoes-v1'),
    novos: chaveOu(() => NOVOS_KEY, 'hub-midias-novos-v1'),
    capas: chaveOu(() => CAPAS_KEY, 'hub-midias-capas-v1'),
    colecoes: chaveOu(() => COLECOES_KEY, 'hub-midias-colecoes-v1'),
    perfil: chaveOu(() => PERFIL_KEY, 'hub-midias-perfil-v1'),
    fontes: chaveOu(() => FONTES_KEY, 'hub-midias-fontes-v1'),
    conquistas: chaveOu(() => CONQUISTAS_KEY, 'hub-midias-conquistas-v1'),
    conqCfg: chaveOu(() => CONQ_CFG_KEY, 'hub-midias-conq-cfg-v1')
  };
  const chavesStorage = [K.edicoes, K.novos, K.capas, K.colecoes, K.perfil, K.fontes,
    K.conquistas, K.conqCfg, 'hub-conq-enviadas-v1', 'hub-conq-del-enviados-v1',
    'hub-itens-enviados-v1', 'hub-guarda-destrave-v1', 'hub-psn-key-v1', 'hub-psn-key-origin-v1',
    'hub-sync-carimbos-v1', 'hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-conflitos-v1', 'hub-guarda-picos-v1', 'hub-midias-notif-v1'];
  const storageAntes = new Map();
  for (const k of chavesStorage) {
    try { storageAntes.set(k, typeof lerRawLocal === 'function' ? lerRawLocal(k) : localStorage.getItem(k)); }
    catch { storageAntes.set(k, null); }
  }
  const picosAntes = (typeof guardaPicos !== 'undefined') ? guardaPicos : null;
  /* Estado de sync inteiro no snapshot: rollback restaura base, base da
     cfg, carimbos, conflitos, assinatura do ultimo envio e registros —
     nao so os dados. */
  const syncAntes = {
    carimbos: typeof syncCarimbos !== 'undefined' ? syncCarimbos : null,
    ultimoLocal: typeof syncUltimoLocal !== 'undefined' ? syncUltimoLocal : null,
    ultimoCfg: typeof syncUltimoCfg !== 'undefined' ? syncUltimoCfg : null,
    base: typeof syncBase !== 'undefined' ? syncBase : null,
    baseCfg: typeof syncBaseConqCfg !== 'undefined' ? syncBaseConqCfg : null,
    conflitos: typeof syncConflitos !== 'undefined' ? syncConflitos : null,
    cfgEditado: typeof conqCfgEditadoLocalmente !== 'undefined' ? conqCfgEditadoLocalmente : null,
    pendente: typeof fbPendente !== 'undefined' ? fbPendente : false,
    reenviarApos: typeof fbReenviarApos !== 'undefined' ? fbReenviarApos : false,
    assinatura: typeof enviarAgora === 'function' ? enviarAgora._ultimaAssinatura : undefined
  };
  let desfeito = false;
  const desfazer = () => {
    if (desfeito) return true;
    desfeito = true;
    let rollbackOk = true;
    /* Cancela qualquer envio agendado (do import ou anterior): nada do
       estado importado pode subir depois do rollback. */
    if (typeof fbTimer !== 'undefined' && fbTimer) { clearTimeout(fbTimer); fbTimer = null; }
    if (typeof fbPendente !== 'undefined') fbPendente = false;
    if (typeof fbReenviarApos !== 'undefined') fbReenviarApos = false;
    const prevFlag = typeof fbAplicandoRemoto !== 'undefined' ? fbAplicandoRemoto : false;
    if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = true;
    try {
      edicoes = globaisAntes.edicoes;
      novos = globaisAntes.novos;
      capas = globaisAntes.capas;
      colecoes = globaisAntes.colecoes;
      perfil = globaisAntes.perfil;
      configFontes = globaisAntes.configFontes;
      conquistasSync = globaisAntes.conquistasSync;
      conquistasCfg = globaisAntes.conquistasCfg;
      if (globaisAntes.notifs !== null && typeof notifs !== 'undefined') notifs = globaisAntes.notifs;
      if (picosAntes && typeof guardaPicos !== 'undefined') guardaPicos = picosAntes;
      if (syncAntes.carimbos !== null && typeof syncCarimbos !== 'undefined') syncCarimbos = syncAntes.carimbos;
      if (typeof syncUltimoLocal !== 'undefined') syncUltimoLocal = syncAntes.ultimoLocal;
      if (typeof syncUltimoCfg !== 'undefined') syncUltimoCfg = syncAntes.ultimoCfg;
      if (typeof syncBase !== 'undefined') syncBase = syncAntes.base;
      if (typeof syncBaseConqCfg !== 'undefined') syncBaseConqCfg = syncAntes.baseCfg;
      if (syncAntes.conflitos !== null && typeof syncConflitos !== 'undefined') syncConflitos = syncAntes.conflitos;
      if (syncAntes.cfgEditado !== null && typeof conqCfgEditadoLocalmente !== 'undefined') {
        conqCfgEditadoLocalmente = syncAntes.cfgEditado;
      }
      if (typeof enviarAgora === 'function') enviarAgora._ultimaAssinatura = syncAntes.assinatura;
      for (const [k, raw] of storageAntes) {
        try {
          let r;
          if (raw === null || raw === undefined) {
            r = typeof removerRawLocal === 'function' ? removerRawLocal(k) : localStorage.removeItem(k);
          } else if (typeof gravarRawLocal === 'function') r = gravarRawLocal(k, raw);
          else r = localStorage.setItem(k, raw);
          if (r === false) rollbackOk = false;
        } catch { rollbackOk = false; }
      }
      try { if (typeof normalizarFontes === 'function') normalizarFontes(); } catch { rollbackOk = false; }
      try { if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas(); } catch { rollbackOk = false; }
      try { if (typeof recarregarItens === 'function') recarregarItens(); } catch { rollbackOk = false; }
    } finally {
      if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = prevFlag;
    }
    /* Envio que ja estava pendente antes do import volta a agendar sobre
       o estado restaurado (nunca sobre o importado). */
    if (syncAntes.pendente && typeof agendarEnvio === 'function') agendarEnvio();
    return rollbackOk;
  };

  /* ---- fase 2: commit conferindo cada escrita ---- */
  const prevAntigo = typeof fbAplicandoRemoto !== 'undefined' ? fbAplicandoRemoto : false;
  if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = true;
  let ok = true;
  try {
    edicoes = novoEstado.edicoes;
    novos = novoEstado.novos;
    capas = novoEstado.capas;
    colecoes = novoEstado.colecoes;
    perfil = novoEstado.perfil;
    configFontes = novoEstado.fontes;
    conquistasSync = novoEstado.conquistasSync;
    conquistasCfg = novoEstado.conquistasCfg;
    if (typeof normalizarFontes === 'function') normalizarFontes();
    if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
    const escritas = [
      gravarJSON(K.edicoes, edicoes),
      gravarJSON(K.novos, novos),
      gravarJSON(K.capas, capas),
      gravarJSON(K.colecoes, colecoes),
      gravarJSON(K.perfil, perfil),
      gravarJSON(K.fontes, configFontes),
      gravarJSON(K.conquistas, conquistasSync),
      gravarJSON(K.conqCfg, conquistasCfg)
    ];
    if (escritas.some(v => v === false)) ok = false;
    if (ok && conqAlterados.length && typeof lerJSON === 'function' && typeof gravarRawLocal === 'function') {
      try {
        const env = lerJSON('hub-conq-enviadas-v1', {});
        const envObj = (env && typeof env === 'object' && !Array.isArray(env)) ? env : {};
        conqAlterados.forEach(id => { delete envObj[id]; });
        if (gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(envObj)) === false) ok = false;
      } catch { ok = false; }
    }
    if (ok && d.conquistasCfg && typeof d.conquistasCfg === 'object' && !Array.isArray(d.conquistasCfg)) {
      try {
        if (typeof localStorage !== 'undefined') {
          if (conquistasCfg.psnKey) localStorage.setItem('hub-psn-key-v1', conquistasCfg.psnKey);
          else localStorage.removeItem('hub-psn-key-v1');
        }
      } catch { ok = false; }
      if (ok && origemWorkerMudou) {
        if (typeof definirOrigemPendenteWorker === 'function') definirOrigemPendenteWorker();
        else if (typeof localStorage !== 'undefined') { try { localStorage.setItem('hub-psn-key-origin-v1', '__pendente__'); } catch { ok = false; } }
      }
    }
  } catch (err) {
    ok = false;
  } finally {
    if (typeof fbAplicandoRemoto !== 'undefined') fbAplicandoRemoto = prevAntigo;
  }
  if (!ok) {
    const rollbackOk = desfazer();
    return {ok: false, descartados, chavesIgnoradas, desfazer, rollbackOk};
  }
  if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
  const dataRaw = d.exportado || d.exportadoEm || d.geradoEm;
  const parsedTs = dataRaw ? Date.parse(dataRaw) : NaN;
  const tsBackup = (Number.isFinite(parsedTs) && parsedTs > 0) ? Math.min(parsedTs, agoraMs) : 1;
  /* Carimbos/picos do import nascem ja, mas o ENVIO so agenda depois da
     persistencia confirmada no IndexedDB (importarBackup chama
     agendarEnvioImport): timer de 800ms partindo antes da confirmacao
     subia o importado pra nuvem e o rollback nao desfazia a nuvem. */
  if (typeof syncImportacaoConcluida === 'function') {
    try { syncImportacaoConcluida(tsBackup, {agendar: false}); }
    catch {
      const rollbackOk = desfazer();
      return {ok: false, descartados, chavesIgnoradas, desfazer, rollbackOk};
    }
  }
  let envioLiberado = false;
  const agendarEnvioImport = () => {
    if (desfeito || envioLiberado) return;
    envioLiberado = true;
    if (typeof agendarEnvio === 'function') agendarEnvio();
  };
  return {ok: true, descartados, chavesIgnoradas, truncadas: truncadas || [], tsBackup, desfazer, agendarEnvioImport};
}
/* Boot com corrupcao aninhada (tags string, colecao.itens string, capa
   numero): sanitiza leve as secoes locais antes de qualquer render,
   sem tetos destrutivos do schema de entrada. */
function sanitizarBootLocal(dados){
  const d = dados || {};
  const ehObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const fixCampos = obj => {
    if (!ehObj(obj)) return obj;
    if (Object.hasOwn(obj, 'tags')) {
      if (Array.isArray(obj.tags)) obj.tags = obj.tags.filter(x => typeof x === 'string');
      else if (typeof obj.tags === 'string') obj.tags = obj.tags ? [obj.tags] : [];
      else delete obj.tags;
    }
    for (const k of ['capa', 'video', 'fundo']) {
      if (Object.hasOwn(obj, k) && obj[k] !== null && typeof obj[k] !== 'string') delete obj[k];
      else if (typeof obj[k] === 'string'
          && !/^https?:\/\//i.test(obj[k].trim())) delete obj[k]; // javascript:/data: nao fica
      else if (typeof obj[k] === 'string') obj[k] = limparUrlSegredoEntrada(obj[k].trim());
    }
    if (Object.hasOwn(obj, 'prog') && obj.prog !== null && !ehObj(obj.prog)) delete obj.prog;
    for (const k of ['key', 'id', 'steamId', 'psnId', 't', 'c', 's']) {
      if (Object.hasOwn(obj, k) && obj[k] !== null
          && typeof obj[k] !== 'string' && typeof obj[k] !== 'number') delete obj[k];
    }
    if (Object.hasOwn(obj, 'conqIds')) {
      if (Array.isArray(obj.conqIds)) {
        obj.conqIds = obj.conqIds.filter(x => typeof x === 'string' || typeof x === 'number').map(String);
        if (!obj.conqIds.length) delete obj.conqIds;
      } else if (typeof obj.conqIds === 'string' || typeof obj.conqIds === 'number') {
        obj.conqIds = [String(obj.conqIds)];
      } else delete obj.conqIds;
    }
    return obj;
  };
  const edicoes = {};
  if (ehObj(d.edicoes)) {
    for (const [k, v] of Object.entries(d.edicoes)) {
      if (ehObj(v)) definirEntrada(edicoes, k, fixCampos({...v}));
    }
  }
  const vistosNovos = new Set();
  const novos = (Array.isArray(d.novos) ? d.novos : [])
    .filter(n => ehObj(n))
    .filter(n => {
      /* Sem key/id nao dedupa por 'undefined': segundo item sem id
         sumia antes do garantirIds. */
      const bruto = Object.hasOwn(n, 'key') ? n.key : n.id;
      if (typeof bruto !== 'string' && typeof bruto !== 'number') return true;
      const id = String(bruto);
      if (vistosNovos.has(id)) return false;
      vistosNovos.add(id);
      return true;
    })
    .map(n => fixCampos({...n}));
  const capas = {};
  if (ehObj(d.capas)) {
    for (const [k, v] of Object.entries(d.capas)) {
      if (typeof v === 'string' && /^https?:\/\//i.test(v.trim())) {
        definirEntrada(capas, k, limparUrlSegredoEntrada(v.trim()));
      } else if (v === null) definirEntrada(capas, k, v);
      else if (ehObj(v)) {
        const copia = {...v};
        if (Object.hasOwn(copia, 'u') && (typeof copia.u !== 'string'
            || !/^https?:\/\//i.test(copia.u.trim()))) delete copia.u;
        else if (typeof copia.u === 'string') copia.u = limparUrlSegredoEntrada(copia.u.trim());
        if (Object.keys(copia).length) definirEntrada(capas, k, copia);
      }
    }
  }
  const colecoes = (Array.isArray(d.colecoes) ? d.colecoes : [])
    .filter(c => ehObj(c))
    .map(c => {
      const copia = {...c};
      if (typeof copia.id !== 'string' && typeof copia.id !== 'number') delete copia.id;
      if (typeof copia.nome !== 'string') copia.nome = 'Coleção sem nome';
      copia.itens = Array.isArray(c.itens)
        ? c.itens.filter(x => typeof x === 'string' || typeof x === 'number').map(String)
        : (typeof c.itens === 'string' ? [c.itens] : []);
      return copia;
    });
  return {
    edicoes, novos, capas, colecoes,
    /* Perfil/fontes crus no boot nao: mesmo schema da entrada. */
    perfil: ehObj(d.perfil) ? sanitizarPerfilEntrada(d.perfil) : {},
    fontes: ehObj(d.fontes) ? sanitizarFontes(d.fontes) : {}
  };
}
function importarBackup(file){
  if (file && file.size > 15 * 1024 * 1024) return toast('Backup muito grande (limite de 15 MB).');
  const r = new FileReader();
  r.onload = async () => {
    let d;
    try { d = JSON.parse(r.result); } catch (err) { return toast('Arquivo inválido.'); }
    if (!d || ![1, 2].includes(d.versao) || typeof d.edicoes !== 'object' || Array.isArray(d.edicoes) || !d.edicoes) return toast('Esse arquivo não é um backup deste site.');
    let confirmou = false;
    try { confirmou = confirm('Substituir os dados atuais pelo backup?'); } catch { confirmou = false; }
    if (!confirmou) return;
    // Backup tambem repovoa o banco no modo erro de divergencia, com
    // escopo: so as escritas deste import passam.
    const comRecuperacao = fn => (typeof persistenciaComRecuperacaoErro === 'function'
      ? persistenciaComRecuperacaoErro(fn) : fn());
    let resultado;
    try { resultado = comRecuperacao(() => aplicarDadosBackup(d)); }
    catch (err) {
      return toast('Importação falhou antes de gravar: ' + ((err && err.message) || err));
    }
    if (!resultado.ok) {
      recarregarItens(); render();
      return toast(resultado.rollbackOk === false
        ? 'Importação falhou e NÃO consegui desfazer tudo: confira a biblioteca e, se preciso, importe o backup de novo.'
        : 'Importação cancelada: o armazenamento local falhou no meio e nada foi alterado.');
    }
    const {descartados, chavesIgnoradas, truncadas} = resultado;
    // No IndexedDB a escrita é assíncrona: só comemora depois de confirmar.
    // Se a confirmação falhar, desfaz tudo (rollback) em vez de deixar
    // estado misto com toast de sucesso.
    const persistiu = typeof confirmarPersistenciaDadosLocaisAsync === 'function'
      ? await comRecuperacao(() => confirmarPersistenciaDadosLocaisAsync()).catch(() => false)
      : true;
    if (!persistiu) {
      const desfez = comRecuperacao(() => resultado.desfazer());
      let confirmouRollback = true;
      if (typeof confirmarPersistenciaDadosLocaisAsync === 'function') {
        confirmouRollback = await comRecuperacao(() => confirmarPersistenciaDadosLocaisAsync()).catch(() => false);
      }
      recarregarItens(); montarFontes();
      if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
      if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
      render();
      return toast(desfez === false || !confirmouRollback
        ? 'Importação falhou e NÃO consegui desfazer tudo: confira a biblioteca e, se preciso, importe o backup de novo.'
        : 'Importação cancelada: armazenamento local cheio e nada foi alterado. Exporte um backup e libere espaço.');
    }
    /* Persistencia confirmada: so agora o import pode sincronizar. */
    if (typeof resultado.agendarEnvioImport === 'function') resultado.agendarEnvioImport();
    recarregarItens(); montarFontes();
    if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
    if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
    render();
    const notasToast = [];
    if (descartados > 0) notasToast.push(`${descartados} item(ns) inválido(s) ignorado(s)`);
    if (Array.isArray(truncadas) && truncadas.length) notasToast.push(`${truncadas.join(', ')} acima do teto preservadas localmente`);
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
    /* Reafirmar Platinado na mao assume o status: limpa o platAuto
       (senao uma despromocao futura desfazia a escolha manual) e
       carimba statusEm mesmo sem mudar o valor. */
    if (v === 'Platinado') {
      patch.statusEm = agora + n;
      patch.platAuto = null;
      patch.platAutoAnterior = null;
      patch.platAutoEm = null;
      patch.platAutoK = null;
    }
    edicoes[key] = {...(edicoes[key] || {}), ...patch}; n++;
  }
  if (n && typeof registrarProvaAcaoLote === 'function') {
    const camLote = [];
    for (const key of st.selecionados) {
      if (edicoes[key]) camLote.push(`edicoes|${key}|s`);
    }
    registrarProvaAcaoLote(camLote, agora);
  }
  gravarEdicoes(); recarregarItens(); render();
  toast(`${n} atualizada(s).` + (pulados ? ` ${pulados} não tem esse status na categoria.` : ''));
}
function aplicarMassaTag(){
  const t = document.getElementById('massaTag').value.trim();
  if (!t) return;
  const agoraTag = Date.now();
  const camTag = [];
  for (const key of st.selecionados){
    const it = ITEMS.find(x => x.key === key); if (!it) continue;
    edicoes[key] = {...(edicoes[key] || {}), tags: [...new Set([...(it.tags || []), t])]};
    camTag.push(`edicoes|${key}|tags`);
  }
  if (camTag.length && typeof registrarProvaAcaoLote === 'function') registrarProvaAcaoLote(camTag, agoraTag);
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

