/* ---------- Hub Desktop (Windows app mode) ---------- */
const DESK_LAST_KEY = 'hub-desk-last-key-v1';
const DESK_VIEW_KEY = 'hub-desk-view-v1';
const DESK_SIDE_W_KEY = 'hub-desk-side-w-v1';
let deskExecs = {};
let deskAboutMem = {};
let deskAboutInFlight = new Set();
let deskSession = null;
let deskSessionElapsed = 0;
let deskSessionTickAt = 0;
let deskHostOnline = false;
let deskAckedIds = new Set();
let deskTickTimer = null;
let deskPollTimer = null;
let deskLeitura = null;
let deskView = 'list';
try {
  const dv = localStorage.getItem(DESK_VIEW_KEY);
  if (dv === 'grid' || dv === 'list') deskView = dv;
} catch {}
document.documentElement.dataset.deskView = deskView;

try {
  const sw = Number(localStorage.getItem(DESK_SIDE_W_KEY));
  if (sw >= 250 && sw <= 540) {
    document.documentElement.style.setProperty('--desk-side-w', `${Math.round(sw)}px`);
  }
} catch {}

function deskApiBase(){
  return (location.protocol === 'http:' || location.protocol === 'https:') ? '' : 'http://localhost:43123';
}
async function deskFetchJSON(path, opts = {}){
  const res = await fetch(`${deskApiBase()}${path}`, {
    method: opts.method || 'GET',
    headers: opts.body ? {'Content-Type': 'application/json'} : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Erro HTTP ${res.status}`);
  }
  return data || {};
}

function fmtCronometro(seg){
  const s = Math.max(0, Math.floor(Number(seg) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

function steamAppIdDeItem(i){
  if (!i || i.c !== 'jogo') return '';
  const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
  const sid = ids.find(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)) && /^\d+$/.test(String(x)));
  return sid ? String(sid) : '';
}

function execConfigDeItem(i){
  if (!i || i.c !== 'jogo') return null;
  const cfg = deskExecs[i.key];
  if (cfg && cfg.mode === 'exec' && cfg.exePath) return cfg;
  if (cfg && cfg.mode === 'steam') {
    const sid = steamAppIdDeItem(i);
    return sid ? {mode: 'steam', steamId: sid} : null;
  }
  const sidAuto = steamAppIdDeItem(i);
  if (sidAuto) return {mode: 'steam', steamId: sidAuto, auto: true};
  return null;
}

function registrandoTempoItem(key, durSeg, endedAtMs){
  const item = ITEMS.find(x => x.key === key);
  if (!item) return;
  const add = Math.max(1, Math.round(Number(durSeg) || 0));
  const anterior = Math.max(0, Math.round(Number(item.tempoSeg) || 0));
  const patch = {
    tempoSeg: anterior + add,
    ultimoJogado: endedAtMs || Date.now()
  };
  if (!item.ini && typeof hojeISO === 'function') patch.ini = hojeISO();
  edicoes[key] = {...(edicoes[key] || {}), ...patch};
  gravarEdicoes();
  recarregarItens();
  render();
  if (modalKey === key && modalAberto()) preencherSheet(key);
}

function elapsedSessaoAtual(){
  if (!deskSession) return 0;
  const delta = deskSessionTickAt ? Math.max(0, Math.floor((Date.now() - deskSessionTickAt) / 1000)) : 0;
  return Math.max(0, deskSessionElapsed + delta);
}

function atualizarCronometroVisual(){
  const btnPlay = document.querySelector('#deskPane [data-desk-play]');
  if (btnPlay && deskSession && btnPlay.dataset.key === deskSession.key) {
    const seg = elapsedSessaoAtual();
    const rot = deskSession.reachedRunning ? 'Jogando' : 'Abrindo';
    btnPlay.innerHTML = `<span class="desk-live-dot" aria-hidden="true"></span>${rot} · ${fmtCronometro(seg)}`;
  }
  const btnRead = document.querySelector('#deskPane [data-desk-leitura]');
  if (btnRead && deskLeitura && btnRead.dataset.key === deskLeitura.key) {
    const seg = Math.max(0, Math.floor((Date.now() - deskLeitura.startedAtMs) / 1000));
    btnRead.innerHTML = `<span class="desk-live-dot" aria-hidden="true"></span>Lendo · ${fmtCronometro(seg)}`;
  }
}

function atualizarBadgesExecucaoGrid(){
  const playingKey = deskSession?.key || deskLeitura?.key || '';
  document.querySelectorAll('#grid .card').forEach(card => {
    const btn = card.querySelector('[data-key]');
    const k = btn ? btn.dataset.key : '';
    card.classList.toggle('is-desk-active', !!modalKey && k === modalKey);
    card.classList.toggle('is-desk-playing', !!playingKey && k === playingKey);
  });
}

function marcarCardAtivoDesktop(key, rolar = false){
  let ativoEl = null;
  document.querySelectorAll('#grid .card').forEach(card => {
    const btn = card.querySelector('[data-key]');
    const k = btn ? btn.dataset.key : '';
    const on = !!key && k === key;
    card.classList.toggle('is-desk-active', on);
    if (on) ativoEl = card;
  });
  if (rolar && ativoEl) {
    ativoEl.scrollIntoView({block: 'nearest'});
  }
}

function fmtUltimaSessao(ms){
  const t = Number(ms) || 0;
  if (!t) return 'Nunca jogado';
  const d = new Date(t);
  const hoje = new Date();
  if (d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth() && d.getDate() === hoje.getDate()) {
    return 'Hoje';
  }
  const ontem = new Date(hoje.getTime() - 86400000);
  if (d.getFullYear() === ontem.getFullYear() && d.getMonth() === ontem.getMonth() && d.getDate() === ontem.getDate()) {
    return 'Ontem';
  }
  return d.toLocaleDateString('pt-BR', {day: '2-digit', month: 'short', year: 'numeric'});
}

function botoesDesktopHTML(i){
  if (!i) return [];
  const btns = [];
  if (i.c === 'jogo') {
    const rodandoEste = deskSession && deskSession.key === i.key;
    const outroRodando = deskSession && deskSession.key !== i.key;
    const cfg = execConfigDeItem(i);
    if (rodandoEste) {
      const seg = elapsedSessaoAtual();
      const rot = deskSession.reachedRunning ? 'Jogando' : 'Abrindo';
      btns.push(`<button class="btn btn-desk-play is-playing" type="button" data-desk-play data-key="${esc(i.key)}" title="Clique para parar o monitoramento">${`<span class="desk-live-dot" aria-hidden="true"></span>${rot} · ${fmtCronometro(seg)}`}</button>`);
      btns.push(`<button class="btn btn-desk-stop" type="button" data-desk-stop title="Parar cronômetro agora">■ Parar</button>`);
    } else {
      const hint = outroRodando
        ? `Já existe outro jogo em execução (${deskSession.title})`
        : (cfg ? (cfg.mode === 'steam' ? `Iniciar pela Steam (${cfg.steamId})` : 'Iniciar no PC') : 'Configurar executável para iniciar no PC');
      btns.push(`<button class="btn btn-desk-play" type="button" data-desk-play data-key="${esc(i.key)}" title="${esc(hint)}"${outroRodando ? ' disabled' : ''}>▶ Iniciar</button>`);
    }
    btns.push(`<button class="btn btn-desk-cfg" type="button" data-desk-cfg="${esc(i.key)}" title="Configurar executável / tempo de jogo" aria-label="Configurar inicialização e tempo">⚙</button>`);
    const tempoTxt = (i.tempoSeg > 0 && typeof fmtTempoJogado === 'function') ? fmtTempoJogado(i.tempoSeg) : '0 min';
    const ultTxt = fmtUltimaSessao(i.ultimoJogado);
    btns.push(`<div class="desk-meta-strip">
      <div class="desk-meta-stat"><small>Tempo de jogo</small><b>${esc(tempoTxt)}</b></div>
      <div class="desk-meta-stat"><small>Última sessão</small><b>${esc(ultTxt)}</b></div>
    </div>`);
  } else if (i.c === 'livro') {
    const lendoEste = deskLeitura && deskLeitura.key === i.key;
    if (lendoEste) {
      const seg = Math.max(0, Math.floor((Date.now() - deskLeitura.startedAtMs) / 1000));
      btns.push(`<button class="btn btn-desk-play is-playing" type="button" data-desk-leitura data-key="${esc(i.key)}" title="Encerrar e salvar tempo de leitura"><span class="desk-live-dot" aria-hidden="true"></span>Lendo · ${fmtCronometro(seg)}</button>`);
    } else {
      btns.push(`<button class="btn btn-desk-read" type="button" data-desk-leitura data-key="${esc(i.key)}" title="Contar tempo de leitura opcionalmente">⏱ Ler agora</button>`);
    }
    if (i.tempoSeg > 0 && typeof fmtTempoJogado === 'function') {
      btns.push(`<div class="desk-meta-strip"><div class="desk-meta-stat"><small>Leitura</small><b>${esc(fmtTempoJogado(i.tempoSeg))}</b></div></div>`);
    }
  }
  return btns;
}

/* ---------- Sobre + Bento Grid 3 colunas ---------- */
async function carregarTmdbSobre(i){
  if (typeof chaves === 'undefined' || !chaves?.tmdb) return null;
  const tipoAtual = tipoOf(i);
  if (!['Filme', 'Série', 'Anime'].includes(tipoAtual)) return null;
  const kind = tipoAtual === 'Filme' ? 'movie' : 'tv';
  try {
    const s = await fetch(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(chaves.tmdb)}&language=pt-BR&query=${encodeURIComponent(i.t)}`).then(r => r.ok ? r.json() : null);
    const hit = s?.results?.[0];
    if (!hit?.id) return null;
    const det = await fetch(`https://api.themoviedb.org/3/${kind}/${hit.id}?api_key=${encodeURIComponent(chaves.tmdb)}&language=pt-BR`).then(r => r.ok ? r.json() : null);
    const d = det || hit;
    const desc = String(d.overview || hit.overview || '').trim();
    if (!desc) return null;
    const screens = [];
    if (d.backdrop_path) screens.push({url: `https://image.tmdb.org/t/p/w1280${d.backdrop_path}`, thumb: `https://image.tmdb.org/t/p/w780${d.backdrop_path}`});
    return {
      source: 'TMDB',
      sourceUrl: `https://www.themoviedb.org/${kind}/${hit.id}`,
      description: desc,
      shortDescription: desc,
      developers: (d.created_by || []).map(x => x?.name).filter(Boolean),
      publishers: (d.production_companies || []).slice(0, 3).map(x => x?.name).filter(Boolean),
      genres: (d.genres || []).map(x => x?.name).filter(Boolean),
      screenshots: screens
    };
  } catch {
    return null;
  }
}

async function carregarSobreDesktop(i, forcar = false){
  if (!i) return;
  if (!forcar && deskAboutMem[i.key] !== undefined) return;
  if (deskAboutInFlight.has(i.key)) return;
  deskAboutInFlight.add(i.key);
  try {
    let about = null;
    if (i.c === 'audiovisual') {
      about = await carregarTmdbSobre(i);
    }
    if (!about) {
      const qs = new URLSearchParams({
        key: i.key,
        title: i.t || '',
        cat: i.c || 'jogo'
      });
      const sid = steamAppIdDeItem(i);
      if (sid) qs.set('steamId', sid);
      if (forcar) qs.set('refresh', '1');
      const res = await deskFetchJSON(`/api/about?${qs.toString()}`);
      about = res.about || null;
    }
    deskAboutMem[i.key] = about;
    if (modalKey === i.key) {
      const bento = document.getElementById('desk-bento');
      if (bento) aplicarAboutNoBento(bento, i, about);
    }
  } catch {
    deskAboutMem[i.key] = null;
  } finally {
    deskAboutInFlight.delete(i.key);
  }
}

function aplicarAboutNoBento(bento, i, about){
  if (!bento || !i) return;
  const setInfoRow = (attr, val) => {
    const row = bento.querySelector(`[data-bento-row="${attr}"]`);
    if (!row) return;
    const cell = row.querySelector('dd');
    if (val) {
      if (cell) cell.textContent = val;
      row.hidden = false;
    } else {
      row.hidden = true;
    }
  };
  const devs = Array.isArray(about?.developers) ? about.developers.join(', ') : '';
  const pubs = Array.isArray(about?.publishers) ? about.publishers.join(', ') : '';
  const genres = Array.isArray(about?.genres) ? about.genres.slice(0, 4).join(', ') : '';
  setInfoRow('devs', devs);
  setInfoRow('pubs', pubs);
  setInfoRow('genres', genres);

  const srcBadge = bento.querySelector('[data-sobre-fonte]');
  if (srcBadge) {
    if (i.sobre) {
      srcBadge.textContent = 'Manual';
      srcBadge.hidden = false;
    } else if (about?.source) {
      srcBadge.textContent = about.source;
      srcBadge.hidden = false;
    } else {
      srcBadge.hidden = true;
    }
  }

  const screens = Array.isArray(about?.screenshots) ? about.screenshots : [];
  const galBox = bento.querySelector('[data-sobre-galeria]');
  if (galBox) {
    if (screens.length) {
      galBox.hidden = false;
      galBox.innerHTML = `
        <div class="desk-gal-stage">
          <img id="desk-gal-main" src="${esc(screens[0].url)}" alt="" loading="lazy" referrerpolicy="no-referrer">
        </div>
        ${screens.length > 1 ? `<div class="desk-gal-thumbs">${screens.map((s, idx) => `<button type="button" class="desk-gal-thumb" data-gal-idx="${idx}" aria-pressed="${idx === 0}"><img src="${esc(s.thumb || s.url)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')}</div>` : ''}`;
      galBox.querySelectorAll('[data-gal-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          const s = screens[Number(btn.dataset.galIdx)];
          const mainImg = document.getElementById('desk-gal-main');
          if (s && mainImg) {
            mainImg.src = s.url;
            galBox.querySelectorAll('[data-gal-idx]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
          }
        });
      });
    } else {
      galBox.hidden = true;
      galBox.innerHTML = '';
    }
  }

  const viewEl = bento.querySelector('[data-sobre-texto]');
  if (viewEl && !viewEl.dataset.manualLock) {
    const manualTxt = (i.sobre || '').trim();
    const autoTxt = (about?.description || '').trim();
    const txt = manualTxt || autoTxt;
    if (txt) {
      viewEl.classList.remove('is-empty');
      viewEl.innerHTML = esc(txt).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>').replace(/^/, '<p>') + '</p>';
    } else if (about === undefined) {
      viewEl.classList.add('is-empty');
      viewEl.textContent = 'Buscando descrição…';
    } else {
      viewEl.classList.add('is-empty');
      viewEl.textContent = 'Nenhuma descrição encontrada automaticamente. Clique em ✎ para escrever a sua.';
    }
  }
}

function buildBentoConqHTML(i, key){
  if (i.c !== 'jogo') {
    const temNota = !!(i.notas && i.notas.trim());
    return `<section class="desk-bento-card desk-bento-conq">
      <div class="desk-bento-head">
        <h3>Anotações rápidas</h3>
        <button class="btn desk-mini-btn" type="button" data-bento-flip-notas>✎ Editar</button>
      </div>
      <div class="desk-bento-notas-prev${temNota ? '' : ' is-empty'}">${typeof renderNotasMD === 'function' ? renderNotasMD(i.notas || '') : esc(i.notas || 'Sem anotações ainda.')}</div>
    </section>`;
  }

  if (!conquistasAtivo()) {
    return `<section class="desk-bento-card desk-bento-conq">
      <div class="desk-bento-head"><h3>${trofeuSVG(15)} Conquistas</h3></div>
      <div class="det-empty-slot">
        <p class="det-empty-tit">Conquistas desativadas</p>
        <small class="det-empty-sub">Ative em Configurações → Conquistas.</small>
      </div>
    </section>`;
  }

  const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
  const temSteamId = ids.some(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)));
  const prioId = (typeof idPrincipalConquistaDe === 'function' ? idPrincipalConquistaDe(i) : ids[0]) || null;
  const mapaC = typeof conquistasMapa === 'function' ? conquistasMapa(true) : {};
  const ach = prioId ? (mapaC[prioId] || (typeof conquistaDe === 'function' ? conquistaDe(prioId) : null)) : null;

  const faltaSteamBtn = (ids.length && !temSteamId)
    ? `<button class="ach-svc-pill" type="button" data-buscar-conq-jogo="${esc(key)}">+ Steam</button>`
    : '';
  const svcBtnsHtml = (ids.length > 0 || faltaSteamBtn) ? `<div class="ach-det-svcs">${ids.map(id => {
    const eId = mapaC[id];
    const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(id);
    const lbl = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(id, eId) : (psn ? 'PSN' : 'Steam');
    const temL = Array.isArray(eId?.achs) && eId.achs.length > 0;
    const platId = typeof ehPlatinadoConq === 'function' && ehPlatinadoConq(eId);
    const pctId = eId && eId.tot ? Math.round((eId.done / eId.tot) * 100) : null;
    const meta = platId ? (pctId < 100 ? ` · ${pctId}%` : ' · 100%') : (pctId != null ? ` · ${pctId}%` : '');
    const actAttr = temL ? `data-ver-conquistas="${esc(id)}"` : (psn ? `data-puxar-psn-id="${esc(id)}"` : `data-puxar-conq-id="${esc(id)}"`);
    return `<button class="ach-svc-pill${platId ? ' is-plat' : ''}" type="button" aria-pressed="${id === prioId}" ${actAttr}>${id === prioId ? '★ ' : ''}${esc(lbl)}${esc(meta)}</button>`;
  }).join('')}${faltaSteamBtn}${ids.length > 1 ? (() => {
    const proxId = ids.find(id => id !== prioId);
    if (!proxId) return '';
    const nextLbl = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(proxId, mapaC[proxId]) : 'Outro';
    return `<button class="conq-sub-link" type="button" data-det-conq-prio="${esc(proxId)}">Priorizar ${esc(nextLbl)}</button>`;
  })() : ''}</div>` : '';

  if (ach && ach.tot) {
    const pctAch = Math.round((ach.done / ach.tot) * 100);
    const ehPlat = typeof ehPlatinadoConq === 'function' ? ehPlatinadoConq(ach) : (ach.done >= ach.tot);
    const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
    const temLista = Array.isArray(ach.achs) && ach.achs.length > 0;
    const lblPrio = typeof rotuloServicoConq === 'function' ? rotuloServicoConq(prioId, ach) : (psn ? 'PSN' : 'Steam');
    const btnAttr = temLista ? `data-ver-conquistas="${esc(prioId)}"` : (psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`);

    const desbloq = temLista
      ? ach.achs.filter(a => a && a[5]).sort((a, b) => Number(b[6] || 0) - Number(a[6] || 0))
      : [];
    const recentes = desbloq.slice(0, 10);
    const listHtml = recentes.length
      ? `<div class="desk-conq-list">${recentes.map(a => {
          const arq = a[2] || a[3];
          const src1 = (arq && typeof urlIconeSteam === 'function') ? urlIconeSteam(prioId, arq, 0) : '';
          const src2 = (arq && typeof urlIconeSteam === 'function') ? urlIconeSteam(prioId, arq, 1) : '';
          const dStr = a[6] > 0 && typeof fmtDataUnix === 'function' ? fmtDataUnix(a[6]) : '';
          return `<button type="button" class="desk-conq-item" ${btnAttr} title="${esc(a[1] || a[0])}">
            ${src1 ? `<img src="${esc(src1)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fb="${esc(src2)}" onerror="if(this.dataset.fb){const u=this.dataset.fb;this.dataset.fb='';this.src=u;}else{this.style.display='none';}">` : '<span class="desk-conq-ph">🏆</span>'}
            <span class="desk-conq-txt"><b>${esc(a[0])}</b>${dStr ? `<small>Em ${esc(dStr)}</small>` : ''}</span>
          </button>`;
        }).join('')}</div>`
      : `<div class="det-empty-slot">
          <p class="det-empty-tit">${ach.done > 0 ? `${ach.done} desbloqueadas` : 'Nenhuma desbloqueada ainda'}</p>
          <small class="det-empty-sub">${temLista ? 'Continue jogando para registrar aqui.' : 'Clique abaixo para carregar os ícones e nomes.'}</small>
        </div>`;

    return `<section class="desk-bento-card desk-bento-conq${ehPlat ? ' is-100' : ''}">
      <div class="desk-bento-head">
        <h3>${ehPlat ? platinaSVG(17) : trofeuSVG(15)} ${psn ? 'Troféus' : 'Conquistas'} · ${esc(lblPrio)}</h3>
        <span class="desk-conq-frac">${ach.done}/${ach.tot} · ${pctAch}%</span>
      </div>
      <div class="ach-det-bar"><i style="width:${pctAch}%"></i></div>
      ${listHtml}
      ${svcBtnsHtml}
      <button class="btn desk-bento-more" type="button" ${btnAttr}>${temLista ? `Ver todas (${ach.tot}) →` : (psn ? 'Carregar troféus PSN →' : 'Carregar lista Steam →')}</button>
    </section>`;
  }

  if (ids.length) {
    const psn = typeof ehJogoPsn === 'function' && ehJogoPsn(prioId);
    return `<section class="desk-bento-card desk-bento-conq">
      <div class="desk-bento-head">
        <h3>${trofeuSVG(15)} Conquistas</h3>
        <span class="desk-conq-frac">0/0</span>
      </div>
      <div class="ach-det-bar"><i style="width:0%"></i></div>
      <div class="det-empty-slot">
        <p class="det-empty-tit">0 conquistas sincronizadas</p>
        <small class="det-empty-sub">${psn ? `ID PSN ${esc(idPsnLimpo(prioId))}` : `Steam AppID ${esc(prioId)}`}</small>
      </div>
      ${svcBtnsHtml}
      <button class="btn desk-bento-more" type="button" ${psn ? `data-puxar-psn-id="${esc(prioId)}"` : `data-puxar-conq-id="${esc(prioId)}"`}>${psn ? 'Carregar troféus PSN →' : 'Puxar da Steam →'}</button>
    </section>`;
  }

  return `<section class="desk-bento-card desk-bento-conq">
    <div class="desk-bento-head">
      <h3>${trofeuSVG(15)} Conquistas</h3>
      <span class="desk-conq-frac">0/0</span>
    </div>
    <div class="ach-det-bar"><i style="width:0%"></i></div>
    <div class="det-empty-slot">
      <p class="det-empty-tit">Conquistas não vinculadas</p>
      <small class="det-empty-sub">Vincule à Steam ou PSN para ver as últimas desbloqueadas.</small>
    </div>
    <button class="btn desk-bento-more" type="button" data-buscar-conq-jogo="${esc(key)}">Buscar na Steam →</button>
  </section>`;
}

function montarBentoDesktop(sheet, key){
  const i = ITEMS.find(x => x.key === key);
  const below = sheet ? sheet.querySelector('.det-below') : null;
  if (!i || !below) return;
  const splitOld = below.querySelector('.det-split');
  if (splitOld) splitOld.remove();
  below.querySelector('.desk-bento')?.remove();

  const sAtual = atual(i);
  const corSt = STATUS_COR[sAtual] || '#7b8190';
  const prioMap = {alta:'Alta', media:'Média', baixa:'Baixa'};
  const dur = fmtDuracaoDias(i.ini, i.k);
  const minhasDlcs = (i.c === 'jogo' && !ehDlc(i)) ? dlcsDe(key) : [];
  const tempoTxt = (i.tempoSeg > 0 && typeof fmtTempoJogado === 'function') ? fmtTempoJogado(i.tempoSeg) : '';

  const infoRows = [
    `<div class="desk-info-row" data-bento-row="devs" hidden><dt>Produtora</dt><dd></dd></div>`,
    `<div class="desk-info-row" data-bento-row="pubs" hidden><dt>Distribuidora</dt><dd></dd></div>`,
    `<div class="desk-info-row" data-bento-row="genres" hidden><dt>Gêneros</dt><dd></dd></div>`,
    `<div class="desk-info-row"><dt>Lançamento</dt><dd>${i.l ? esc(fmtData(i.l)) : '—'}</dd></div>`,
    `<div class="desk-info-row"><dt>Início</dt><dd>${i.ini ? esc(fmtData(i.ini)) : '—'}</dd></div>`,
    `<div class="desk-info-row"><dt>Conclusão</dt><dd>${i.k ? esc(fmtData(i.k)) + (dur ? ` (${esc(dur)})` : '') : '—'}</dd></div>`,
    `<div class="desk-info-row"><dt>Status</dt><dd><span class="dot-chip" style="--c:${corSt}"></span>${esc(sAtual)}</dd></div>`,
    i.n != null ? `<div class="desk-info-row"><dt>Nota</dt><dd>★ ${fmtNota(i.n)} (${esc(NOTA_TXT(i.n))})</dd></div>` : '',
    tempoTxt ? `<div class="desk-info-row"><dt>${i.c === 'livro' ? 'Leitura' : 'Tempo'}</dt><dd>${esc(tempoTxt)}</dd></div>` : '',
    i.onde ? `<div class="desk-info-row"><dt>Onde</dt><dd>${esc(i.onde)}</dd></div>` : '',
    (sAtual === 'Na fila' && i.prio && prioMap[i.prio]) ? `<div class="desk-info-row"><dt>Prioridade</dt><dd>${esc(prioMap[i.prio])}</dd></div>` : '',
    (i.tags && i.tags.length) ? `<div class="desk-info-row"><dt>Tags</dt><dd>${i.tags.map(t => '#' + esc(t)).join(' ')}</dd></div>` : ''
  ].filter(Boolean).join('');

  const dlcsBlock = (i.c === 'jogo' && !ehDlc(i))
    ? `<div class="desk-bento-sub">
        <div class="dlc-rel-head">DLCs &amp; Expansões<span>${minhasDlcs.length}</span></div>
        ${minhasDlcs.length
          ? `<div class="dlc-rel-list">${minhasDlcs.map(d => {
              const dc = capaDe(d), ds = atual(d);
              return `<button type="button" class="dlc-rel-item" data-abrir-rel="${esc(d.key)}">${dc ? `<img src="${esc(dc)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="dlc-rel-ph">${esc(d.t.charAt(0).toUpperCase())}</span>`}<span class="dlc-rel-info"><b>${esc(d.t)}</b><small><span class="dot-chip" style="--c:${STATUS_COR[ds] || '#7b8190'}"></span>${esc(ds)}${d.n != null ? ` · ★ ${fmtNota(d.n)}` : ''}</small></span><span class="dlc-rel-go" aria-hidden="true">→</span></button>`;
            }).join('')}</div>`
          : `<p class="desk-bento-zero">Nenhuma DLC ou expansão registrada.</p>`}
      </div>`
    : '';

  const col1 = `<section class="desk-bento-card desk-bento-info">
    <div class="desk-bento-head">
      <h3>Informações</h3>
      <button class="btn desk-mini-btn" type="button" data-bento-editar title="Editar dados da mídia">✎ Editar</button>
    </div>
    <dl class="desk-info-tbl">${infoRows}</dl>
    ${dlcsBlock}
  </section>`;

  const col2 = `<section class="desk-bento-card desk-bento-sobre">
    <div class="desk-bento-head">
      <div class="desk-bento-head-l">
        <h3>Sobre</h3>
        <span class="desk-sobre-src" data-sobre-fonte hidden></span>
      </div>
      <div class="desk-bento-acts">
        <button class="btn desk-mini-btn" type="button" data-sobre-refresh title="Buscar descrição novamente">↻</button>
        <button class="btn desk-mini-btn" type="button" data-sobre-editar title="Escrever ou editar descrição manualmente">✎</button>
      </div>
    </div>
    <div class="desk-galeria" data-sobre-galeria hidden></div>
    <div class="desk-sobre-body is-empty" data-sobre-texto${i.sobre ? ' data-manual-lock="1"' : ''}></div>
    <div class="desk-sobre-edit" data-sobre-form hidden>
      <textarea class="field" id="desk-sobre-ta" rows="6" placeholder="Escreva aqui a descrição ou sinopse personalizada…">${esc(i.sobre || '')}</textarea>
      <div class="desk-sobre-edit-acts">
        ${i.sobre ? '<button class="link" type="button" data-sobre-auto>Voltar ao automático</button>' : '<span></span>'}
        <div class="group">
          <button class="link" type="button" data-sobre-cancel>Cancelar</button>
          <button class="btn btn-primary" type="button" data-sobre-save>Salvar</button>
        </div>
      </div>
    </div>
  </section>`;

  const col3 = buildBentoConqHTML(i, key);

  const bento = document.createElement('div');
  bento.id = 'desk-bento';
  bento.className = 'desk-bento';
  bento.innerHTML = `${col1}${col2}${col3}`;
  below.appendChild(bento);

  // Eventos Col 1 & 3
  bento.querySelector('[data-bento-editar]')?.addEventListener('click', () => {
    if (typeof abrirForm === 'function') abrirForm(key);
  });
  bento.querySelector('[data-bento-flip-notas]')?.addEventListener('click', () => {
    document.querySelector('#det-flip .flip-inner')?.click();
  });
  bento.querySelectorAll('[data-abrir-rel]').forEach(btn => {
    btn.addEventListener('click', () => {
      const relKey = btn.dataset.abrirRel;
      if (ITEMS.some(x => x.key === relKey)) selecionarMidiaDesktop(relKey, false);
    });
  });
  bento.querySelectorAll('[data-ver-conquistas]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirConquistasDlg === 'function') abrirConquistasDlg(btn.dataset.verConquistas); }));
  bento.querySelectorAll('[data-puxar-conq-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarConquistasParaJogo === 'function') puxarConquistasParaJogo(btn.dataset.puxarConqId, key, btn); }));
  bento.querySelectorAll('[data-puxar-psn-id]').forEach(btn => btn.addEventListener('click', () => { if (typeof puxarTrofeusPsnJogo === 'function') puxarTrofeusPsnJogo(btn.dataset.puxarPsnId, true); }));
  bento.querySelectorAll('[data-det-conq-prio]').forEach(btn => btn.addEventListener('click', () => { if (typeof definirPrioridadeConqJogo === 'function') definirPrioridadeConqJogo(key, btn.dataset.detConqPrio); }));
  bento.querySelectorAll('[data-buscar-conq-jogo]').forEach(btn => btn.addEventListener('click', () => { if (typeof abrirAddConqDlg === 'function') abrirAddConqDlg(key); }));

  // Eventos Col 2 (Sobre manual + refresh)
  const viewTxt = bento.querySelector('[data-sobre-texto]');
  const formEl = bento.querySelector('[data-sobre-form]');
  const taEl = bento.querySelector('#desk-sobre-ta');
  bento.querySelector('[data-sobre-editar]')?.addEventListener('click', () => {
    const aberto = !formEl.hidden;
    formEl.hidden = aberto;
    viewTxt.hidden = !aberto;
    if (!aberto) {
      if (!taEl.value.trim() && deskAboutMem[key]?.description) {
        taEl.value = deskAboutMem[key].description;
      }
      setTimeout(() => taEl.focus(), 40);
    }
  });
  bento.querySelector('[data-sobre-cancel]')?.addEventListener('click', () => {
    formEl.hidden = true;
    viewTxt.hidden = false;
  });
  bento.querySelector('[data-sobre-save]')?.addEventListener('click', () => {
    const val = taEl.value.trim();
    edicoes[key] = {...(edicoes[key] || {}), sobre: val || null};
    gravarEdicoes();
    recarregarItens();
    preencherSheet(key);
    toast(val ? 'Descrição salva.' : 'Voltando à descrição automática.');
  });
  bento.querySelector('[data-sobre-auto]')?.addEventListener('click', () => {
    edicoes[key] = {...(edicoes[key] || {}), sobre: null};
    gravarEdicoes();
    recarregarItens();
    preencherSheet(key);
    toast('Descrição restaurada para automática.');
  });
  bento.querySelector('[data-sobre-refresh]')?.addEventListener('click', () => {
    delete deskAboutMem[key];
    aplicarAboutNoBento(bento, i, undefined);
    carregarSobreDesktop(i, true);
    toast('Atualizando informações…');
  });

  if (i.sobre) {
    delete viewTxt.dataset.manualLock;
  }
  const aboutCached = deskAboutMem[key];
  aplicarAboutNoBento(bento, i, aboutCached);
  if (aboutCached === undefined) {
    carregarSobreDesktop(i, false);
  }
}

function vincularAcoesDesktopSheet(sheet, key){
  if (!sheet) return;
  sheet.querySelector('[data-desk-play]')?.addEventListener('click', () => {
    if (deskSession && deskSession.key === key) {
      pararSessaoDesktop();
    } else {
      iniciarJogoDesktop(key);
    }
  });
  sheet.querySelector('[data-desk-stop]')?.addEventListener('click', () => pararSessaoDesktop());
  sheet.querySelector('[data-desk-cfg]')?.addEventListener('click', () => abrirConfigExecDlg(key));
  sheet.querySelector('[data-desk-leitura]')?.addEventListener('click', () => alternarTimerLeitura(key));
  montarBentoDesktop(sheet, key);
}

function alternarTimerLeitura(key){
  const item = ITEMS.find(x => x.key === key);
  if (!item) return;
  if (deskLeitura && deskLeitura.key === key) {
    const dur = Math.max(0, Math.round((Date.now() - deskLeitura.startedAtMs) / 1000));
    const title = deskLeitura.title;
    deskLeitura = null;
    if (dur >= 5) {
      registrandoTempoItem(key, dur, Date.now());
      toast(`+${fmtTempoJogado(dur)} de leitura em “${title}”.`);
    } else {
      if (modalKey === key) preencherSheet(key);
      atualizarBadgesExecucaoGrid();
    }
    return;
  }
  if (deskLeitura) {
    toast(`Encerre a leitura de “${deskLeitura.title}” antes de iniciar outra.`);
    return;
  }
  deskLeitura = {key, title: item.t, startedAtMs: Date.now()};
  preencherSheet(key);
  atualizarBadgesExecucaoGrid();
  toast(`Cronômetro de leitura iniciado para “${item.t}”.`);
}

async function iniciarJogoDesktop(key){
  const item = ITEMS.find(x => x.key === key);
  if (!item) return;
  if (deskSession) {
    toast(`Já existe um jogo aberto: “${deskSession.title}”.`);
    return;
  }
  const cfg = execConfigDeItem(item);
  if (!cfg) {
    abrirConfigExecDlg(key, 'Escolha o executável (.exe / emulador) ou vincule um Steam AppID para iniciar.');
    return;
  }
  try {
    const payload = {
      key,
      title: item.t,
      mode: cfg.mode,
      steamId: cfg.steamId || steamAppIdDeItem(item) || '',
      exePath: cfg.exePath || '',
      args: cfg.args || ''
    };
    const res = await deskFetchJSON('/api/launch', {method: 'POST', body: payload});
    deskSession = res.session || {key, title: item.t, mode: cfg.mode, reachedRunning: cfg.mode !== 'steam'};
    deskSessionElapsed = 0;
    deskSessionTickAt = Date.now();
    if (modalKey === key) preencherSheet(key);
    atualizarBadgesExecucaoGrid();
    toast(`Iniciando “${item.t}”…`);
  } catch (err) {
    toast(err.message || 'Não foi possível iniciar o jogo.');
  }
}

async function pararSessaoDesktop(){
  try {
    const res = await deskFetchJSON('/api/stop', {method: 'POST'});
    deskSession = null;
    deskSessionElapsed = 0;
    deskSessionTickAt = 0;
    await consumirSessaoFinalizada(res.finished);
    atualizarBadgesExecucaoGrid();
    if (modalKey && ITEMS.some(x => x.key === modalKey)) preencherSheet(modalKey);
  } catch (err) {
    toast(err.message || 'Erro ao parar monitoramento.');
  }
}

async function consumirSessaoFinalizada(fin){
  if (!fin || !fin.id || deskAckedIds.has(fin.id)) return;
  deskAckedIds.add(fin.id);
  try { await deskFetchJSON('/api/ack', {method: 'POST', body: {id: fin.id}}); } catch {}
  if (fin.saved && Number(fin.durationSec) >= 5) {
    registrandoTempoItem(fin.key, fin.durationSec, fin.endedAtMs || Date.now());
    toast(`+${fmtTempoJogado(fin.durationSec)} jogados em “${fin.title}”.`);
  } else if (fin.reason === 'timeout') {
    toast(`Não detectamos “${fin.title}” em execução.`);
  }
}

async function verificarSessaoDesktop(){
  try {
    const res = await deskFetchJSON('/api/session');
    deskHostOnline = true;
    const prevKey = deskSession?.key || '';
    const prevRunning = !!deskSession?.reachedRunning;
    if (res.active && res.session) {
      deskSession = res.session;
      deskSessionElapsed = Number(res.elapsedSec) || 0;
      deskSessionTickAt = Date.now();
      if (prevKey !== deskSession.key || prevRunning !== !!deskSession.reachedRunning) {
        if (modalKey === deskSession.key) preencherSheet(deskSession.key);
        atualizarBadgesExecucaoGrid();
      } else {
        atualizarCronometroVisual();
      }
    } else if (deskSession) {
      const kOld = deskSession.key;
      deskSession = null;
      deskSessionElapsed = 0;
      deskSessionTickAt = 0;
      if (modalKey === kOld) preencherSheet(kOld);
      atualizarBadgesExecucaoGrid();
    }
    if (res.finished) await consumirSessaoFinalizada(res.finished);
  } catch {}
}

async function abrirConfigExecDlg(key, msgExtra = ''){
  const item = ITEMS.find(x => x.key === key);
  const dlg = document.getElementById('execDlg');
  const box = document.getElementById('exec-sheet');
  if (!item || !dlg || !box) return;
  const sid = steamAppIdDeItem(item);
  const saved = deskExecs[key] || null;
  const modoAtual = saved?.mode || (sid ? 'steam' : 'exec');
  const totSeg = Math.max(0, Math.round(Number(item.tempoSeg) || 0));
  const horasAtual = Math.floor(totSeg / 3600);
  const minsAtual = Math.floor((totSeg % 3600) / 60);

  box.innerHTML = `
    <div class="head">
      <div>
        <h2 id="exec-dlg-tit">Iniciar &amp; Tempo</h2>
        <p class="duelo-sub">${esc(item.t)}</p>
      </div>
      <button class="x" type="button" data-exec-fechar aria-label="Fechar">✕</button>
    </div>
    <div class="exec-body">
      ${msgExtra ? `<p class="hint" style="margin:0;color:var(--gold)">${esc(msgExtra)}</p>` : ''}
      <div class="exec-sec">
        <span class="exec-lbl">Como iniciar neste PC</span>
        <div class="fundo-filtros" role="group" aria-label="Modo de inicialização">
          <button type="button" class="fundo-fpill" data-exec-modo="exec" aria-pressed="${modoAtual === 'exec'}">Executável / Emulador</button>
          <button type="button" class="fundo-fpill" data-exec-modo="steam" aria-pressed="${modoAtual === 'steam'}"${sid ? '' : ' title="Vincule um Steam AppID em Editar mídia para usar este modo"'}>Steam${sid ? ` (${esc(sid)})` : ' (sem AppID)'}</button>
        </div>
      </div>
      <div id="exec-custom-fields" class="exec-fields"${modoAtual === 'steam' ? ' hidden' : ''}>
        <label class="exec-inp-lbl">
          Executável ou atalho (.exe, .lnk, .bat)
          <div class="capa-url-row">
            <input id="exec-path" class="field" type="text" placeholder="Ex.: D:\\Jogos\\Game\\game.exe" value="${esc(saved?.exePath || '')}">
            <button class="btn" type="button" id="exec-pick-exe">Procurar…</button>
          </div>
        </label>
        <label class="exec-inp-lbl">
          Argumentos / ROM (opcional, útil para emuladores)
          <div class="capa-url-row">
            <input id="exec-args" class="field" type="text" placeholder='Ex.: "D:\\ROMs\\Mario.iso" --fullscreen' value="${esc(saved?.args || '')}">
            <button class="btn" type="button" id="exec-pick-rom">ROM…</button>
          </div>
        </label>
      </div>
      <div id="exec-steam-info" class="exec-steam-info"${modoAtual !== 'steam' ? ' hidden' : ''}>
        <p class="hint" style="margin:0">${sid
          ? `Abre direto pela Steam (<code>steam://rungameid/${esc(sid)}</code>) e conta as horas automaticamente enquanto o jogo estiver aberto.`
          : 'Este jogo ainda não tem um Steam AppID vinculado. Você pode escolher o executável na outra aba ou preencher o AppID em Informações → Editar.'}</p>
      </div>
      <div class="exec-sec">
        <span class="exec-lbl">Tempo de jogo registrado (opcional / ajuste manual)</span>
        <div class="exec-time-row">
          <label class="exec-time-box"><input id="exec-horas" class="field" type="number" min="0" max="99999" value="${horasAtual}"><span>h</span></label>
          <label class="exec-time-box"><input id="exec-mins" class="field" type="number" min="0" max="59" value="${minsAtual}"><span>min</span></label>
        </div>
      </div>
    </div>
    <div class="keys-actions form-foot">
      ${saved ? '<button class="link" type="button" id="exec-limpar">Voltar ao padrão</button>' : '<span></span>'}
      <div class="group">
        <button class="link" type="button" data-exec-fechar>Cancelar</button>
        <button class="btn btn-primary" type="button" id="exec-salvar">Salvar</button>
      </div>
    </div>`;

  let modoSel = modoAtual;
  const syncModoUI = () => {
    box.querySelectorAll('[data-exec-modo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.execModo === modoSel)));
    document.getElementById('exec-custom-fields').hidden = modoSel === 'steam';
    document.getElementById('exec-steam-info').hidden = modoSel !== 'steam';
  };
  box.querySelectorAll('[data-exec-modo]').forEach(b => {
    b.addEventListener('click', () => {
      modoSel = b.dataset.execModo === 'steam' ? 'steam' : 'exec';
      syncModoUI();
    });
  });
  box.querySelectorAll('[data-exec-fechar]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
  document.getElementById('exec-pick-exe')?.addEventListener('click', async () => {
    try {
      const r = await deskFetchJSON('/api/browse', {method: 'POST', body: {mode: 'exe', title: `Executável de ${item.t}`}});
      if (r.path) document.getElementById('exec-path').value = r.path;
    } catch (err) { toast(err.message || 'Erro ao abrir seletor.'); }
  });
  document.getElementById('exec-pick-rom')?.addEventListener('click', async () => {
    try {
      const r = await deskFetchJSON('/api/browse', {method: 'POST', body: {mode: 'file', title: `ROM / Arquivo de ${item.t}`}});
      if (r.path) document.getElementById('exec-args').value = `"${r.path}"`;
    } catch (err) { toast(err.message || 'Erro ao abrir seletor.'); }
  });
  document.getElementById('exec-limpar')?.addEventListener('click', async () => {
    try {
      const res = await deskFetchJSON('/api/execs', {method: 'POST', body: {key, config: null}});
      deskExecs = res.execs || {};
      fecharDialogo(dlg);
      if (modalKey === key) preencherSheet(key);
      toast('Configuração de inicialização removida.');
    } catch (err) { toast(err.message || 'Erro ao limpar.'); }
  });
  document.getElementById('exec-salvar')?.addEventListener('click', async () => {
    const pathVal = document.getElementById('exec-path')?.value.trim() || '';
    const argsVal = document.getElementById('exec-args')?.value.trim() || '';
    if (modoSel === 'exec' && !pathVal) {
      return toast('Selecione o executável do jogo.');
    }
    if (modoSel === 'steam' && !sid) {
      return toast('Vincule um Steam AppID primeiro ou escolha Executável / Emulador.');
    }
    try {
      const cfg = modoSel === 'steam'
        ? (saved ? {mode: 'steam', exePath: '', args: ''} : null)
        : {mode: 'exec', exePath: pathVal, args: argsVal};
      const res = await deskFetchJSON('/api/execs', {method: 'POST', body: {key, config: cfg}});
      deskExecs = res.execs || {};
      const h = Math.max(0, Math.floor(Number(document.getElementById('exec-horas')?.value) || 0));
      const m = Math.max(0, Math.min(59, Math.floor(Number(document.getElementById('exec-mins')?.value) || 0)));
      const novoTempo = h * 3600 + m * 60;
      const atualSeg = Math.max(0, Math.round(Number(item.tempoSeg) || 0));
      if ((novoTempo !== atualSeg && Math.abs(novoTempo - atualSeg) >= 60) || (novoTempo === 0 && atualSeg > 0)) {
        edicoes[key] = {...(edicoes[key] || {}), tempoSeg: novoTempo > 0 ? novoTempo : null};
        gravarEdicoes();
        recarregarItens();
        render();
      }
      fecharDialogo(dlg);
      if (modalKey === key) preencherSheet(key);
      toast('Configuração salva.');
    } catch (err) {
      toast(err.message || 'Erro ao salvar configuração.');
    }
  });

  if (!dlg.open) dlg.showModal();
}

function selecionarMidiaDesktop(key, rolar = false){
  const item = ITEMS.find(x => x.key === key);
  const pane = document.getElementById('deskPane');
  if (!pane) return;
  if (!item) {
    modalKey = null;
    mostrarVazioDesktop();
    marcarCardAtivoDesktop('');
    return;
  }
  modalKey = key;
  try { sessionStorage.setItem(DESK_LAST_KEY, key); } catch {}
  preencherSheet(key);
  pane.scrollTop = 0;
  marcarCardAtivoDesktop(key, rolar);
}

function mostrarVazioDesktop(){
  const sh = document.getElementById('sheet');
  if (!sh) return;
  sh.className = 'sheet desk-empty-sheet';
  sh.innerHTML = `<div class="desk-empty-msg"><h2>Nenhuma mídia selecionada</h2><p class="hint">Selecione um card na barra lateral esquerda para ver os detalhes e iniciar.</p></div>`;
}

function posicionarTopDockDesktop(full){
  const dockWrap = document.getElementById('deskTopDockWrap');
  const pane = document.getElementById('deskPane');
  const wrap = document.querySelector('main.wrap');
  if (!dockWrap || !pane || !wrap) return;
  if (full) {
    if (dockWrap.parentElement !== wrap) wrap.prepend(dockWrap);
  } else {
    const sheet = document.getElementById('sheet');
    if (dockWrap.parentElement !== pane) {
      if (sheet && sheet.parentElement === pane) pane.insertBefore(dockWrap, sheet);
      else pane.prepend(dockWrap);
    }
  }
}

function sincronizarDesktopAposRender(){
  if (!ehDesktopApp()) return;
  const full = ['conquistas', 'concluidas', 'social'].includes(st.cat);
  document.documentElement.dataset.deskFull = full ? '1' : '';
  document.documentElement.dataset.deskView = deskView;
  posicionarTopDockDesktop(full);
  if (typeof atualizarIndicadores === 'function') requestAnimationFrame(atualizarIndicadores);
  if (full) return;

  const visKeys = [...new Set([...document.querySelectorAll('#grid [data-key]')].map(el => el.dataset.key).filter(Boolean))];
  let alvo = (modalKey && ITEMS.some(x => x.key === modalKey)) ? modalKey : null;
  if (alvo && visKeys.length && !visKeys.includes(alvo)) {
    alvo = visKeys[0];
  }
  if (!alvo) {
    let savedLast = '';
    try { savedLast = sessionStorage.getItem(DESK_LAST_KEY) || ''; } catch {}
    if (savedLast && visKeys.includes(savedLast)) alvo = savedLast;
    else alvo = visKeys[0] || ITEMS[0]?.key || null;
  }

  if (alvo && (alvo !== modalKey || !document.querySelector('#sheet .det-hero'))) {
    modalKey = alvo;
    try { sessionStorage.setItem(DESK_LAST_KEY, alvo); } catch {}
    preencherSheet(alvo);
  } else if (!alvo) {
    modalKey = null;
    mostrarVazioDesktop();
  }
  atualizarBadgesExecucaoGrid();
}

function montarSplitterDesktop(){
  const shell = document.querySelector('.app-shell');
  const pane = document.getElementById('deskPane');
  if (!shell || !pane || document.getElementById('deskSplitter')) return;
  const sp = document.createElement('div');
  sp.id = 'deskSplitter';
  sp.className = 'desk-splitter';
  sp.setAttribute('role', 'separator');
  sp.setAttribute('aria-orientation', 'vertical');
  sp.title = 'Arraste para ajustar a largura · duplo clique para padrão';
  shell.insertBefore(sp, pane);

  let drag = null;
  sp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const wrap = document.querySelector('main.wrap');
    const curW = wrap ? wrap.getBoundingClientRect().width : 328;
    drag = {x: e.clientX, w: curW, pid: e.pointerId};
    sp.classList.add('is-dragging');
    try { sp.setPointerCapture(e.pointerId); } catch {}
  });
  sp.addEventListener('pointermove', e => {
    if (!drag) return;
    const w = Math.max(250, Math.min(540, Math.round(drag.w + (e.clientX - drag.x))));
    document.documentElement.style.setProperty('--desk-side-w', `${w}px`);
    if (typeof atualizarIndicadores === 'function') atualizarIndicadores();
  });
  const endDrag = () => {
    if (!drag) return;
    try { sp.releasePointerCapture(drag.pid); } catch {}
    drag = null;
    sp.classList.remove('is-dragging');
    const wrap = document.querySelector('main.wrap');
    const w = wrap ? Math.round(wrap.getBoundingClientRect().width) : 328;
    try { localStorage.setItem(DESK_SIDE_W_KEY, String(w)); } catch {}
  };
  sp.addEventListener('pointerup', endDrag);
  sp.addEventListener('pointercancel', endDrag);
  sp.addEventListener('dblclick', () => {
    document.documentElement.style.removeProperty('--desk-side-w');
    try { localStorage.removeItem(DESK_SIDE_W_KEY); } catch {}
    if (typeof atualizarIndicadores === 'function') requestAnimationFrame(atualizarIndicadores);
  });
}

function montarTopDockDesktop(){
  const pane = document.getElementById('deskPane');
  if (!pane || document.getElementById('deskTopDock')) return;

  const dockWrap = document.createElement('div');
  dockWrap.id = 'deskTopDockWrap';
  dockWrap.className = 'desk-top-dock-wrap';

  const dock = document.createElement('div');
  dock.id = 'deskTopDock';
  dock.className = 'desk-top-dock';
  dock.innerHTML = `<div class="desk-dock-filtros" id="deskDockFiltros"></div><span class="desk-dock-sep" aria-hidden="true"></span><div class="desk-dock-acoes" id="deskDockAcoes"></div>`;
  dockWrap.appendChild(dock);
  pane.prepend(dockWrap);

  const fSlot = dock.querySelector('#deskDockFiltros');
  const aSlot = dock.querySelector('#deskDockAcoes');

  const statusWrap = document.getElementById('statusSel')?.closest('.csel') || document.getElementById('statusSel');
  const conqFiltroWrap = document.getElementById('conqFiltroSel')?.closest('.csel') || document.getElementById('conqFiltroSel');
  const ordWrap = document.getElementById('ord')?.closest('.csel') || document.getElementById('ord');
  const conqOrdWrap = document.getElementById('conqListaOrd')?.closest('.csel') || document.getElementById('conqListaOrd');

  [
    statusWrap,
    conqFiltroWrap,
    ordWrap,
    conqOrdWrap,
    document.getElementById('ordemDir'),
    document.getElementById('conqListaDir'),
    document.getElementById('toggleNomesWrap'),
    document.getElementById('dueloBtn'),
    document.getElementById('conqSyncBtn'),
    document.getElementById('conqAddBtn'),
    document.getElementById('atualizarDatas'),
    document.getElementById('limparFiltros'),
    document.getElementById('conqListaLimpar'),
    document.getElementById('selecionarBtn')
  ].forEach(el => { if (el) fSlot.appendChild(el); });

  const vb = document.createElement('button');
  vb.id = 'deskViewBtn';
  vb.type = 'button';
  vb.className = 'btn desk-view-btn';
  const syncVb = () => {
    const ehGrid = deskView === 'grid';
    vb.title = ehGrid ? 'Alternar para lista compacta' : 'Alternar para grade de capas';
    vb.setAttribute('aria-label', vb.title);
    vb.setAttribute('aria-pressed', String(ehGrid));
    vb.innerHTML = ehGrid
      ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
  };
  syncVb();
  vb.addEventListener('click', () => {
    deskView = deskView === 'grid' ? 'list' : 'grid';
    try { localStorage.setItem(DESK_VIEW_KEY, deskView); } catch {}
    document.documentElement.dataset.deskView = deskView;
    syncVb();
    if (typeof atualizarIndicadores === 'function') requestAnimationFrame(atualizarIndicadores);
  });
  fSlot.insertBefore(vb, document.getElementById('selecionarBtn') || null);

  [
    document.getElementById('novoBtn'),
    document.getElementById('socialBtn'),
    document.getElementById('sino'),
    document.getElementById('abrirConfig')
  ].forEach(el => { if (el) aSlot.appendChild(el); });
}

async function iniciarDesktopApp(){
  const pane = document.getElementById('deskPane');
  const sheet = document.getElementById('sheet');
  if (!pane || !sheet) return;
  pane.hidden = false;
  pane.appendChild(sheet);
  document.documentElement.dataset.deskView = deskView;

  montarSplitterDesktop();
  montarTopDockDesktop();

  try {
    const res = await deskFetchJSON('/api/execs');
    deskExecs = res.execs || {};
    deskHostOnline = true;
  } catch {}

  verificarSessaoDesktop();
  clearInterval(deskPollTimer);
  deskPollTimer = setInterval(verificarSessaoDesktop, 2000);
  clearInterval(deskTickTimer);
  deskTickTimer = setInterval(atualizarCronometroVisual, 1000);
}
