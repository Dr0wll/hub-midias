/* ---------- Integração HubDesktop (Windows Launcher) ---------- */
const DESK_EMU_PRESETS = [
  { id: 'pcsx2', name: 'PCSX2 (PS2)', argsTemplate: '"{rom}"' },
  { id: 'rpcs3', name: 'RPCS3 (PS3)', argsTemplate: '"{rom}"' },
  { id: 'dolphin', name: 'Dolphin (GC / Wii)', argsTemplate: '-b -e "{rom}"' },
  { id: 'cemu', name: 'Cemu (Wii U)', argsTemplate: '-g "{rom}"' },
  { id: 'bsnes', name: 'bsnes (SNES)', argsTemplate: '"{rom}"' },
  { id: 'snes9x', name: 'Snes9x (SNES)', argsTemplate: '"{rom}"' },
  { id: 'melonds', name: 'melonDS (DS)', argsTemplate: '"{rom}"' },
  { id: 'mgba', name: 'mGBA (GBA)', argsTemplate: '"{rom}"' },
  { id: 'duckstation', name: 'DuckStation (PS1)', argsTemplate: '"{rom}"' },
  { id: 'xenia', name: 'Xenia Canary (360)', argsTemplate: '"{rom}"' },
  { id: 'ppsspp', name: 'PPSSPP (PSP)', argsTemplate: '"{rom}"' },
  { id: 'retroarch', name: 'RetroArch', argsTemplate: '"{rom}"' }
];

const deskState = {
  pronto: false,
  steamGames: [],
  steamById: {},
  steamByNorm: {},
  config: {
    settings: { autoStatusEmAndamento: true, syncHorasProgresso: true },
    emulators: [],
    games: {}
  },
  activeSession: null,
  filtroInstalados: false
};

const deskPending = new Map();
let deskRpcSeq = 0;

function hubDesktopAtivo() {
  return Boolean(window.chrome && window.chrome.webview && window.__HUB_DESKTOP_NATIVE__);
}

function hubDesktopCall(action, payload = {}) {
  if (!hubDesktopAtivo()) return Promise.reject(new Error('HubDesktop não ativo.'));
  const id = 'd' + (++deskRpcSeq) + '_' + Date.now().toString(36);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (deskPending.delete(id)) reject(new Error(`Tempo esgotado (${action}).`));
    }, 120000);
    deskPending.set(id, { resolve, reject, timer });
    try {
      window.chrome.webview.postMessage({ id, action, payload });
    } catch (err) {
      clearTimeout(timer);
      deskPending.delete(id);
      reject(err);
    }
  });
}

function deskAtualizarIndicesSteam(lista) {
  deskState.steamGames = Array.isArray(lista) ? lista : [];
  deskState.steamById = {};
  deskState.steamByNorm = {};
  deskState.steamGames.forEach(sg => {
    if (!sg || !sg.appId) return;
    const id = String(sg.appId);
    deskState.steamById[id] = sg;
    const norm = typeof normBusca === 'function' ? normBusca(sg.name) : String(sg.name || '').toLowerCase().trim();
    if (norm && !deskState.steamByNorm[norm]) deskState.steamByNorm[norm] = sg;
  });
}

function deskAplicarEstado(st) {
  if (!st) return;
  if (st.config) {
    deskState.config = {
      settings: {
        autoStatusEmAndamento: st.config.settings?.autoStatusEmAndamento !== false,
        syncHorasProgresso: st.config.settings?.syncHorasProgresso !== false
      },
      emulators: Array.isArray(st.config.emulators) ? st.config.emulators : [],
      games: (st.config.games && typeof st.config.games === 'object') ? st.config.games : {}
    };
  }
  if (Array.isArray(st.steamGames)) deskAtualizarIndicesSteam(st.steamGames);
  if ('activeSession' in st) deskState.activeSession = st.activeSession || null;
}

function deskSteamIdsDeItem(item) {
  if (!item || item.c !== 'jogo') return [];
  const raw = typeof idsConquistaDe === 'function' ? idsConquistaDe(item) : (item.steamId ? [item.steamId] : []);
  return raw.filter(id => !(typeof ehJogoPsn === 'function' && ehJogoPsn(id)));
}

function hubDesktopInfoJogo(item) {
  const vazio = {
    pronto: false, modo: null, label: 'Não configurado', detalhe: 'Vincule um .exe ou emulador',
    steamAppId: '', totalSeconds: 0, lastPlayedIso: '', jogando: false, cfg: null
  };
  if (!item || item.c !== 'jogo') return vazio;

  const cfg = deskState.config.games?.[item.key] || null;
  const totalSeconds = Number(cfg?.totalSeconds || 0);
  const lastPlayedIso = cfg?.lastPlayedIso || '';
  const jogando = Boolean(deskState.activeSession && deskState.activeSession.key === item.key);

  if (cfg && cfg.mode === 'exe' && cfg.exePath) {
    const arq = cfg.exePath.split(/[\\/]/).pop() || cfg.exePath;
    return {
      pronto: true, modo: 'exe', label: 'PC Nativo', detalhe: arq,
      steamAppId: '', totalSeconds, lastPlayedIso, jogando, cfg
    };
  }

  if (cfg && cfg.mode === 'emulator' && cfg.emulatorId && cfg.romPath) {
    const emu = deskState.config.emulators.find(e => e.id === cfg.emulatorId);
    const emuNome = emu ? emu.name : cfg.emulatorId;
    const romNome = cfg.romPath.split(/[\\/]/).pop() || cfg.romPath;
    return {
      pronto: Boolean(emu && emu.exePath), modo: 'emulator',
      label: emuNome, detalhe: romNome,
      steamAppId: '', totalSeconds, lastPlayedIso, jogando, cfg
    };
  }

  // Verificar Steam (AppID explícito no launcher, AppID da mídia, ou nome idêntico)
  const candIds = [];
  if (cfg && cfg.mode === 'steam' && cfg.steamAppId) candIds.push(String(cfg.steamAppId));
  deskSteamIdsDeItem(item).forEach(id => { if (!candIds.includes(id)) candIds.push(id); });

  let steamHit = candIds.map(id => deskState.steamById[id]).find(Boolean) || null;
  if (!steamHit) {
    const norm = typeof normBusca === 'function' ? normBusca(item.t) : '';
    if (norm && deskState.steamByNorm[norm]) steamHit = deskState.steamByNorm[norm];
  }

  if (steamHit) {
    const tam = hubDesktopFmtTamanho(steamHit.sizeOnDisk);
    return {
      pronto: true, modo: 'steam', label: 'Steam instalada',
      detalhe: `AppID ${steamHit.appId}${tam ? ' · ' + tam : ''}`,
      steamAppId: String(steamHit.appId), totalSeconds, lastPlayedIso, jogando, cfg
    };
  }

  const steamHint = candIds[0] || '';
  return {
    pronto: false, modo: null,
    label: steamHint ? 'Steam não instalada neste PC' : 'Não configurado',
    detalhe: steamHint ? `AppID ${steamHint} · configure .exe/ROM ou instale na Steam` : 'Aponte um .exe ou emulador + ROM',
    steamAppId: steamHint, totalSeconds, lastPlayedIso, jogando, cfg
  };
}

function hubDesktopFmtTempo(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (!s) return '';
  const min = Math.floor(s / 60);
  if (min < 1) return `${s}s`;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

function hubDesktopFmtTamanho(bytes) {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '';
  const gb = b / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1).replace('.', ',')} GB`;
  return `${Math.round(b / (1024 * 1024))} MB`;
}

function hubDesktopLaunchBarHTML(item) {
  if (!hubDesktopAtivo() || !item || item.c !== 'jogo') return '';
  const info = hubDesktopInfoJogo(item);
  const tempoTxt = hubDesktopFmtTempo(info.totalSeconds);
  const subPartes = [info.detalhe, tempoTxt ? `${tempoTxt} pelo Hub` : ''].filter(Boolean);
  const cls = info.jogando ? ' is-playing' : (info.pronto ? ' is-ready' : '');

  let playBtnHtml;
  if (info.jogando) {
    playBtnHtml = `<button type="button" class="desk-play-btn is-stop" data-desk-stop="${esc(item.key)}"><span class="desk-live-dot" aria-hidden="true"></span><span>Parar rastreio</span></button>`;
  } else if (info.pronto) {
    playBtnHtml = `<button type="button" class="desk-play-btn" data-desk-play="${esc(item.key)}">▶ Jogar</button>`;
  } else {
    playBtnHtml = `<button type="button" class="desk-play-btn is-setup" data-desk-cfg="${esc(item.key)}">⚙ Configurar executável</button>`;
  }

  return `<div class="desk-launch-bar${cls}">
    <div class="desk-launch-main">
      ${playBtnHtml}
      <div class="desk-launch-meta">
        <b>${esc(info.jogando ? 'Jogando agora…' : info.label)}</b>
        ${subPartes.length ? `<small title="${esc(subPartes.join(' · '))}">${esc(subPartes.join(' · '))}</small>` : ''}
      </div>
    </div>
    <div class="desk-launch-acts">
      ${info.pronto ? `<button type="button" class="btn desk-ico-btn" data-desk-folder="${esc(item.key)}" title="Abrir pasta do jogo" aria-label="Abrir pasta do jogo">📂</button>` : ''}
      <button type="button" class="btn desk-ico-btn" data-desk-cfg="${esc(item.key)}" title="Configurar launcher do jogo" aria-label="Configurar launcher do jogo">⚙</button>
    </div>
  </div>`;
}

function hubDesktopRenderTopbarNow() {
  const pill = document.getElementById('deskNowPill');
  if (!pill) return;
  if (!hubDesktopAtivo() || !deskState.activeSession) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.innerHTML = `<span class="desk-live-dot" aria-hidden="true"></span><span>Jogando ${esc(deskState.activeSession.title)}</span>`;
  pill.title = `Sessão ativa: ${deskState.activeSession.title} (clique para abrir)`;
}

async function hubDesktopLancar(key) {
  const item = ITEMS.find(x => x.key === key);
  if (!item) return;
  const info = hubDesktopInfoJogo(item);
  if (!info.pronto) {
    hubDesktopAbrirConfigJogo(key);
    return;
  }
  try {
    const res = await hubDesktopCall('launchGame', {
      key: item.key,
      title: item.t,
      steamAppId: info.steamAppId || ''
    });
    if (res?.session) deskState.activeSession = res.session;
    hubDesktopRenderTopbarNow();
    render();
    if (modalKey === key && document.getElementById('modal')?.open) preencherSheet(key);
    toast(`Iniciando ${item.t}…`);
  } catch (err) {
    toast(err?.message || 'Não foi possível iniciar o jogo.');
  }
}

async function hubDesktopPararRastreio() {
  try {
    const res = await hubDesktopCall('stopTracking');
    if (res?.config) deskAplicarEstado({ config: res.config, activeSession: null });
    else deskState.activeSession = null;
    hubDesktopRenderTopbarNow();
    render();
    if (modalKey && document.getElementById('modal')?.open) preencherSheet(modalKey);
  } catch (err) {
    toast(err?.message || 'Erro ao parar rastreio.');
  }
}

async function hubDesktopAbrirPasta(key) {
  const item = ITEMS.find(x => x.key === key);
  if (!item) return;
  const info = hubDesktopInfoJogo(item);
  try {
    await hubDesktopCall('openFolder', { key: item.key, steamAppId: info.steamAppId || '' });
  } catch (err) {
    toast(err?.message || 'Pasta não encontrada.');
  }
}

let deskCfgKey = null;
let deskCfgMode = 'exe';

function hubDesktopAbrirConfigJogo(key) {
  const dlg = document.getElementById('deskGameDlg');
  const item = ITEMS.find(x => x.key === key);
  if (!dlg || !item) return;

  deskCfgKey = key;
  const info = hubDesktopInfoJogo(item);
  const cfg = info.cfg || {};
  deskCfgMode = cfg.mode || (info.steamAppId ? 'steam' : (deskState.config.emulators.length && !cfg.exePath ? 'exe' : 'exe'));

  document.getElementById('desk-game-sub').textContent = item.t;
  document.getElementById('desk-g-exe').value = cfg.exePath || '';
  document.getElementById('desk-g-args').value = cfg.args || '';
  document.getElementById('desk-g-rom').value = cfg.romPath || '';
  document.getElementById('desk-g-steamid').value = cfg.steamAppId || info.steamAppId || '';
  document.getElementById('desk-g-erro').textContent = '';

  const emuSel = document.getElementById('desk-g-emu');
  const emus = deskState.config.emulators || [];
  emuSel.innerHTML = emus.length
    ? emus.map(e => `<option value="${esc(e.id)}">${esc(e.name)}${e.exePath ? '' : ' (sem .exe)'}</option>`).join('')
    : '<option value="">Nenhum emulador cadastrado (cadastre em Configurações)</option>';
  if (cfg.emulatorId && emus.some(e => e.id === cfg.emulatorId)) {
    emuSel.value = cfg.emulatorId;
  }

  document.getElementById('desk-g-rem').hidden = !deskState.config.games?.[key];
  deskAtualizarModoForm();
  if (!dlg.open) dlg.showModal();
}

function deskAtualizarModoForm() {
  document.querySelectorAll('[data-desk-mode]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.deskMode === deskCfgMode));
  });
  document.getElementById('desk-box-exe').hidden = deskCfgMode !== 'exe';
  document.getElementById('desk-box-emu').hidden = deskCfgMode !== 'emulator';
  document.getElementById('desk-box-steam').hidden = deskCfgMode !== 'steam';
  document.getElementById('desk-box-args').hidden = deskCfgMode === 'steam';
}

function hubDesktopRenderConfig() {
  const acc = document.getElementById('deskConfigAcc');
  if (!acc) return;
  if (!hubDesktopAtivo()) {
    acc.hidden = true;
    return;
  }
  acc.hidden = false;

  const stEl = document.getElementById('desk-steam-summary');
  if (stEl) {
    const n = deskState.steamGames.length;
    stEl.textContent = n
      ? `${n} jogo${n === 1 ? '' : 's'} Steam instalado${n === 1 ? '' : 's'} neste PC`
      : 'Nenhum jogo Steam detectado';
  }

  const autoSw = document.getElementById('desk-cfg-autostatus');
  const horasSw = document.getElementById('desk-cfg-horas');
  if (autoSw) autoSw.checked = deskState.config.settings?.autoStatusEmAndamento !== false;
  if (horasSw) horasSw.checked = deskState.config.settings?.syncHorasProgresso !== false;

  const emuListEl = document.getElementById('desk-emu-list');
  if (emuListEl) {
    const emus = deskState.config.emulators || [];
    emuListEl.innerHTML = emus.length
      ? emus.map((e, idx) => `<div class="desk-emu-card" data-emu-idx="${idx}">
          <div class="desk-emu-top">
            <strong>${esc(e.name)}</strong>
            <button type="button" class="link link-danger" data-emu-del="${idx}">Remover</button>
          </div>
          <div class="desk-path-row">
            <input type="text" class="field" data-emu-exe="${idx}" value="${esc(e.exePath || '')}" placeholder="Caminho do executável (.exe)…">
            <button type="button" class="btn" data-emu-pick="${idx}">Procurar…</button>
          </div>
          <label style="display:grid;gap:4px;font-size:.78rem;color:var(--ink-2)">Argumentos (use <code>{rom}</code> para o arquivo do jogo)
            <input type="text" class="field" data-emu-args="${idx}" value="${esc(e.argsTemplate || '"{rom}"')}" placeholder='"{rom}"'>
          </label>
        </div>`).join('')
      : '<p class="hint" style="margin:0">Nenhum emulador cadastrado ainda. Use os atalhos abaixo para adicionar em 1 clique.</p>';
  }

  const presetsEl = document.getElementById('desk-emu-presets');
  if (presetsEl) {
    const usados = new Set((deskState.config.emulators || []).map(e => e.id));
    presetsEl.innerHTML = DESK_EMU_PRESETS.map(p =>
      `<button type="button" class="desk-preset-chip" data-emu-preset="${esc(p.id)}"${usados.has(p.id) ? ' disabled style="opacity:.45"' : ''}>+ ${esc(p.name)}</button>`
    ).join('');
  }
}

async function deskSalvarEmuladores() {
  try {
    const res = await hubDesktopCall('saveEmulators', { emulators: deskState.config.emulators });
    if (res?.config) deskAplicarEstado({ config: res.config });
    hubDesktopRenderConfig();
  } catch (err) {
    toast(err?.message || 'Erro ao salvar emuladores.');
  }
}

async function deskSalvarSettings() {
  try {
    const res = await hubDesktopCall('saveSettings', { settings: deskState.config.settings });
    if (res?.config) deskAplicarEstado({ config: res.config });
  } catch (err) {
    toast(err?.message || 'Erro ao salvar preferências.');
  }
}

function deskTratarMensagemNativa(raw) {
  let msg = raw;
  if (typeof raw === 'string') {
    try { msg = JSON.parse(raw); } catch { return; }
  }
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'rpc' && msg.id && deskPending.has(msg.id)) {
    const { resolve, reject, timer } = deskPending.get(msg.id);
    deskPending.delete(msg.id);
    clearTimeout(timer);
    if (msg.ok) resolve(msg.result);
    else reject(new Error(msg.error || 'Erro desconhecido no HubDesktop.'));
    return;
  }

  if (msg.type === 'event') {
    if (msg.event === 'sessionStarted') {
      deskState.activeSession = msg.data || null;
      hubDesktopRenderTopbarNow();
      const sKey = msg.data?.key;
      const it = sKey ? ITEMS.find(x => x.key === sKey) : null;
      if (it && deskState.config.settings?.autoStatusEmAndamento !== false && atual(it) === 'Na fila') {
        definirStatus(sKey, 'Jogando');
      }
      render();
      if (modalKey && modalKey === sKey && document.getElementById('modal')?.open) preencherSheet(sKey);
      return;
    }

    if (msg.event === 'sessionEnded') {
      const payload = msg.data?.payload || {};
      if (msg.data?.config) deskAplicarEstado({ config: msg.data.config, activeSession: null });
      else deskState.activeSession = null;
      hubDesktopRenderTopbarNow();

      const sKey = payload.key;
      const dur = Number(payload.durationSeconds || 0);
      const it = sKey ? ITEMS.find(x => x.key === sKey) : null;
      if (it && dur >= 60 && deskState.config.settings?.syncHorasProgresso !== false) {
        const curUn = (it.prog && it.prog.un) || progPadraoUn(it);
        if (curUn === 'h') {
          const curH = Number(it.prog?.atual || 0);
          const addH = dur / 3600;
          const nextH = Math.round((curH + addH) * 10) / 10;
          if (nextH > curH) {
            edicoes[sKey] = { ...(edicoes[sKey] || {}), prog: { ...(it.prog || {}), un: 'h', atual: nextH } };
            gravarEdicoes();
            recarregarItens();
          }
        }
      }
      render();
      if (modalKey && modalKey === sKey && document.getElementById('modal')?.open) preencherSheet(sKey);
      if (dur >= 30) toast(`Sessão encerrada: ${payload.title} (+${hubDesktopFmtTempo(dur)})`);
    }
  }
}

function deskBindEventos() {
  const nowPill = document.getElementById('deskNowPill');
  if (nowPill) {
    nowPill.addEventListener('click', () => {
      if (deskState.activeSession?.key && ITEMS.some(x => x.key === deskState.activeSession.key)) {
        abrir(deskState.activeSession.key);
      }
    });
  }

  const instBtn = document.getElementById('deskInstBtn');
  if (instBtn) {
    instBtn.addEventListener('click', () => {
      deskState.filtroInstalados = !deskState.filtroInstalados;
      render();
    });
  }

  // Modal de configuração por jogo
  const dlg = document.getElementById('deskGameDlg');
  if (dlg) {
    dlg.querySelectorAll('[data-fechar-desk-game]').forEach(b => b.addEventListener('click', () => fecharDialogo(dlg)));
    dlg.querySelectorAll('[data-desk-mode]').forEach(b => {
      b.addEventListener('click', () => {
        deskCfgMode = b.dataset.deskMode;
        deskAtualizarModoForm();
      });
    });

    document.getElementById('desk-g-pick-exe')?.addEventListener('click', async () => {
      try {
        const r = await hubDesktopCall('pickFile', {
          title: 'Selecionar executável ou atalho do jogo',
          filter: 'Executáveis e atalhos (*.exe;*.lnk;*.bat)|*.exe;*.lnk;*.bat|Todos os arquivos (*.*)|*.*'
        });
        if (!r.canceled && r.path) document.getElementById('desk-g-exe').value = r.path;
      } catch (err) { toast(err?.message || 'Erro ao selecionar arquivo.'); }
    });

    document.getElementById('desk-g-pick-rom')?.addEventListener('click', async () => {
      try {
        const r = await hubDesktopCall('pickFile', {
          title: 'Selecionar ROM / ISO / arquivo do jogo',
          filter: 'ROMs e Imagens (*.iso;*.chd;*.cso;*.nsp;*.xci;*.wua;*.wux;*.rpx;*.rvz;*.gcz;*.nds;*.gba;*.sfc;*.smc;*.nes;*.z64;*.n64;*.bin;*.cue;*.zip;*.7z)|*.iso;*.chd;*.cso;*.nsp;*.xci;*.wua;*.wux;*.rpx;*.rvz;*.gcz;*.nds;*.gba;*.sfc;*.smc;*.nes;*.z64;*.n64;*.bin;*.cue;*.zip;*.7z|Todos os arquivos (*.*)|*.*'
        });
        if (!r.canceled && r.path) document.getElementById('desk-g-rom').value = r.path;
      } catch (err) { toast(err?.message || 'Erro ao selecionar ROM.'); }
    });

    document.getElementById('desk-g-rem')?.addEventListener('click', async () => {
      if (!deskCfgKey) return;
      try {
        const res = await hubDesktopCall('saveGameConfig', { key: deskCfgKey, remove: true });
        if (res?.config) deskAplicarEstado({ config: res.config });
        fecharDialogo(dlg);
        render();
        if (modalKey === deskCfgKey && document.getElementById('modal')?.open) preencherSheet(deskCfgKey);
        toast('Vínculo local do launcher removido.');
      } catch (err) { toast(err?.message || 'Erro ao remover vínculo.'); }
    });

    document.getElementById('deskGameForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (!deskCfgKey) return;
      const errEl = document.getElementById('desk-g-erro');
      errEl.textContent = '';

      const game = {
        mode: deskCfgMode,
        exePath: deskCfgMode === 'exe' ? document.getElementById('desk-g-exe').value.trim() : null,
        args: deskCfgMode !== 'steam' ? (document.getElementById('desk-g-args').value.trim() || null) : null,
        emulatorId: deskCfgMode === 'emulator' ? document.getElementById('desk-g-emu').value : null,
        romPath: deskCfgMode === 'emulator' ? document.getElementById('desk-g-rom').value.trim() : null,
        steamAppId: deskCfgMode === 'steam' ? document.getElementById('desk-g-steamid').value.trim() : null
      };

      if (game.mode === 'exe' && !game.exePath) {
        errEl.textContent = 'Selecione o executável (.exe) do jogo.';
        return;
      }
      if (game.mode === 'emulator' && (!game.emulatorId || !game.romPath)) {
        errEl.textContent = 'Escolha um emulador e selecione a ROM/ISO.';
        return;
      }
      if (game.mode === 'steam' && !/^\d+$/.test(game.steamAppId || '')) {
        errEl.textContent = 'Informe um Steam AppID numérico válido.';
        return;
      }

      try {
        const res = await hubDesktopCall('saveGameConfig', { key: deskCfgKey, game });
        if (res?.config) deskAplicarEstado({ config: res.config });
        fecharDialogo(dlg);
        render();
        if (modalKey === deskCfgKey && document.getElementById('modal')?.open) preencherSheet(deskCfgKey);
        toast('Configuração do launcher salva!');
      } catch (err) {
        errEl.textContent = err?.message || 'Erro ao salvar.';
      }
    });
  }

  // Acordeão de Configurações do Launcher Desktop
  document.getElementById('desk-steam-rescan')?.addEventListener('click', async () => {
    try {
      const res = await hubDesktopCall('rescanSteam');
      deskAtualizarIndicesSteam(res?.steamGames || []);
      hubDesktopRenderConfig();
      render();
      toast(`Steam atualizada: ${deskState.steamGames.length} jogo(s) detectado(s).`);
    } catch (err) { toast(err?.message || 'Erro ao escanear Steam.'); }
  });

  document.getElementById('desk-cfg-autostatus')?.addEventListener('change', e => {
    deskState.config.settings.autoStatusEmAndamento = e.target.checked;
    deskSalvarSettings();
  });
  document.getElementById('desk-cfg-horas')?.addEventListener('change', e => {
    deskState.config.settings.syncHorasProgresso = e.target.checked;
    deskSalvarSettings();
  });

  document.getElementById('desk-emu-presets')?.addEventListener('click', async e => {
    const btn = e.target.closest('[data-emu-preset]');
    if (!btn) return;
    const preset = DESK_EMU_PRESETS.find(p => p.id === btn.dataset.emuPreset);
    if (!preset) return;
    const r = await hubDesktopCall('pickFile', {
      title: `Selecionar executável de ${preset.name}`,
      filter: 'Executáveis (*.exe)|*.exe|Todos os arquivos (*.*)|*.*'
    }).catch(() => ({ canceled: true }));
    if (r.canceled || !r.path) return;
    deskState.config.emulators.push({
      id: preset.id,
      name: preset.name,
      exePath: r.path,
      argsTemplate: preset.argsTemplate
    });
    await deskSalvarEmuladores();
    toast(`${preset.name} adicionado!`);
  });

  document.getElementById('desk-emu-custom')?.addEventListener('click', async () => {
    const nome = prompt('Nome do emulador (ex.: Azahar / Ryujinx):');
    if (!nome || !nome.trim()) return;
    const r = await hubDesktopCall('pickFile', {
      title: `Selecionar executável de ${nome.trim()}`,
      filter: 'Executáveis (*.exe)|*.exe|Todos os arquivos (*.*)|*.*'
    }).catch(() => ({ canceled: true }));
    if (r.canceled || !r.path) return;
    const id = normBusca(nome).replace(/\s+/g, '-') || ('emu-' + Date.now().toString(36));
    deskState.config.emulators.push({
      id,
      name: nome.trim(),
      exePath: r.path,
      argsTemplate: '"{rom}"'
    });
    await deskSalvarEmuladores();
    toast(`${nome.trim()} adicionado!`);
  });

  const emuList = document.getElementById('desk-emu-list');
  if (emuList) {
    emuList.addEventListener('click', async e => {
      const del = e.target.closest('[data-emu-del]');
      if (del) {
        const idx = Number(del.dataset.emuDel);
        deskState.config.emulators.splice(idx, 1);
        await deskSalvarEmuladores();
        return;
      }
      const pick = e.target.closest('[data-emu-pick]');
      if (pick) {
        const idx = Number(pick.dataset.emuPick);
        const emu = deskState.config.emulators[idx];
        if (!emu) return;
        const r = await hubDesktopCall('pickFile', {
          title: `Selecionar executável de ${emu.name}`,
          filter: 'Executáveis (*.exe)|*.exe|Todos os arquivos (*.*)|*.*'
        }).catch(() => ({ canceled: true }));
        if (!r.canceled && r.path) {
          emu.exePath = r.path;
          await deskSalvarEmuladores();
        }
      }
    });
    emuList.addEventListener('change', async e => {
      const exeInp = e.target.closest('[data-emu-exe]');
      const argsInp = e.target.closest('[data-emu-args]');
      if (exeInp) {
        const emu = deskState.config.emulators[Number(exeInp.dataset.emuExe)];
        if (emu) { emu.exePath = exeInp.value.trim(); await deskSalvarEmuladores(); }
      } else if (argsInp) {
        const emu = deskState.config.emulators[Number(argsInp.dataset.emuArgs)];
        if (emu) { emu.argsTemplate = argsInp.value.trim() || '"{rom}"'; await deskSalvarEmuladores(); }
      }
    });
  }
}

async function iniciarDesktop() {
  if (!hubDesktopAtivo()) return;
  window.chrome.webview.addEventListener('message', e => deskTratarMensagemNativa(e.data));
  deskBindEventos();
  try {
    const state = await hubDesktopCall('getState');
    deskAplicarEstado(state);
    deskState.pronto = true;
    hubDesktopRenderConfig();
    hubDesktopRenderTopbarNow();
    render();
    if (modalKey && document.getElementById('modal')?.open) preencherSheet(modalKey);
  } catch (err) {
    console.error('Erro ao inicializar HubDesktop:', err);
  }
}
