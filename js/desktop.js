/* ---------- Hub Desktop (Windows app mode) ---------- */
const DESK_LAST_KEY = 'hub-desk-last-key-v1';
const DESK_VIEW_KEY = 'hub-desk-view-v1';
let deskExecs = {};
let deskView = 'list';
try {
  const dv = localStorage.getItem(DESK_VIEW_KEY);
  if (dv === 'grid' || dv === 'list') deskView = dv;
} catch {}
document.documentElement.dataset.deskView = deskView;
let deskSession = null;
let deskSessionElapsed = 0;
let deskSessionTickAt = 0;
let deskHostOnline = false;
let deskAckedIds = new Set();
let deskTickTimer = null;
let deskPollTimer = null;
let deskLeitura = null; // { key, title, startedAtMs }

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
          : 'Este jogo ainda não tem um Steam AppID vinculado. Você pode escolher o executável na outra aba ou preencher o AppID em Detalhes → Editar mídia.'}</p>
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
      if (novoTempo !== atualSeg && Math.abs(novoTempo - atualSeg) >= 60 || (novoTempo === 0 && atualSeg > 0)) {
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

function sincronizarDesktopAposRender(){
  if (!ehDesktopApp()) return;
  const full = ['conquistas', 'concluidas', 'social'].includes(st.cat);
  document.documentElement.dataset.deskFull = full ? '1' : '';
  document.documentElement.dataset.deskView = deskView;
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

async function iniciarDesktopApp(){
  const pane = document.getElementById('deskPane');
  const sheet = document.getElementById('sheet');
  if (!pane || !sheet) return;
  pane.hidden = false;
  pane.appendChild(sheet);
  document.documentElement.dataset.deskView = deskView;

  const barRight = document.querySelector('#barra .bar-top-right');
  if (barRight && !document.getElementById('deskViewBtn')) {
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
    barRight.appendChild(vb);
  }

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
