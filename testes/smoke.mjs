/* Testes de verificação do Hub pós-rollback para f95833c. Rode com: node testes/smoke.mjs */
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
let passaram = 0;
const fila = [];
function teste(nome, fn){ fila.push([nome, fn]); }
async function rodar(){
  for (const [nome, fn] of fila) {
    try { await fn(); passaram++; console.log('  ok  ' + nome); }
    catch (e) { console.error('FALHOU  ' + nome + '\n  ' + (e?.stack || e?.message || e)); process.exitCode = 1; }
  }
  console.log(`\n${passaram} testes passaram${process.exitCode ? ' (com falhas acima)' : ''}.`);
}

teste('sintaxe de todos os arquivos JS e sw.js', () => {
  const arqs = [
    ...readdirSync(join(raiz, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f),
    'sw.js'
  ];
  for (const f of arqs) new vm.Script(readFileSync(join(raiz, f), 'utf8'), {filename: f});
});

teste('ativos referenciados no index.html existem em disco', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  const refs = [...new Set([...html.matchAll(/["'](js\/[^"'?]+|css\/[^"'?]+|manifest\.json)(?:\?[^"']*)?["']/g)].map(m => m[1]))];
  assert.ok(refs.length >= 9, 'todos os JS/CSS principais referenciados');
  for (const ref of refs) assert.ok(existsSync(join(raiz, ref)), 'nao existe: ' + ref);
});

teste('remocao completa do Social no codigo, UI, CSS e regras', () => {
  assert.ok(!existsSync(join(raiz, 'js/social.js')), 'js/social.js ausente');
  assert.ok(!existsSync(join(raiz, 'css/social.css')), 'css/social.css ausente');
  assert.ok(!existsSync(join(raiz, 'css/temas.css')), 'css/temas.css ausente');
  const alvos = [
    'index.html',
    ...readdirSync(join(raiz, 'css')).map(f => 'css/' + f),
    ...readdirSync(join(raiz, 'js')).map(f => 'js/' + f)
  ];
  const proibidos = ['socialBtn', 'iniciarSocial', 'agendarPublicacaoSocial', 'ligarSocial', 'desligarSocial', 'renderSocial', 'social.js', 'social.css', 'temas.css'];
  for (const rel of alvos) {
    const txt = readFileSync(join(raiz, rel), 'utf8');
    for (const tok of proibidos) assert.ok(!txt.includes(tok), `${rel} nao deve conter ${tok}`);
  }
  const fb = readFileSync(join(raiz, 'js/firebase.js'), 'utf8');
  for (const col of ['match /perfis/', 'match /pedidos/', 'match /chats/']) {
    assert.ok(!fb.includes(col), `regras do Firestore nao incluem ${col}`);
  }
});

function criarCtxSync(extra = {}){
  const store = extra.store || new Map(Object.entries(extra.ls || {}));
  let agendarChamadas = 0;
  const ctx = {
    console, TextEncoder, TextDecoder, navigator: {onLine: true, userAgent: 'Mozilla/5.0'},
    setTimeout, clearTimeout, AbortController,
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    lerJSON: (k, d) => { try { return store.has(k) ? JSON.parse(store.get(k)) : d; } catch { return d; } },
    gravarJSON: (k, v) => {
      store.set(k, JSON.stringify(v));
      if ((ctx.SYNC_KEYS_LIST || []).includes(k) && typeof ctx.agendarEnvio === 'function') ctx.agendarEnvio();
    },
    esc: s => String(s ?? ''),
    cmpOrd: (a, b) => String(a).localeCompare(String(b)),
    normBusca: s => String(s || '').toLowerCase(),
    render: () => {},
    toast: msg => { ctx.__toasts.push(msg); },
    __toasts: [],
    ITEMS: [], edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {},
    configFontes: {ordem: ['igdb'], on: {igdb: true}}, chaves: {},
    SYNC_KEYS_LIST: [],
    EDICOES_KEY: 'hub-midias-edicoes-v1', NOVOS_KEY: 'hub-midias-novos-v1', CAPAS_KEY: 'hub-midias-capas-v1',
    FONTES_KEY: 'hub-midias-fontes-v1', PERFIL_KEY: 'hub-midias-perfil-v1', KEYS_KEY: 'hub-midias-chaves-v1',
    PREFS_KEY: 'hub-midias-prefs-v1',
    prefs: {conquistasAtivo: true, autoPlatina: true},
    st: {cat: 'jogo'},
    PALETA_BASE: {jogo:'#7ab8a3', av:'#c9a66b', livro:'#9e96c9', col:'#74afc9', plat:'#b9d5ff'},
    ABAS_COR: [['jogo','Jogos'],['av','Audiovisual'],['livro','Leitura'],['col','Sequências'],['plat','Conquistas']],
    getComputedStyle: () => ({getPropertyValue: () => '#7ab8a3'}),
    tituloHubAtual: () => 'Hub',
    migrarNotasObjeto: () => false, normalizarFontes: () => {}, gravarFontes: () => true, montarFontes: () => {},
    normalizarCoresAbas: x => x || {}, aplicarCoresAbas: () => {},
    modalKey: null, modalAberto: () => false,
    conquistasAtivo: () => true, atual: () => 'Jogando', hojeISO: () => '2026-12-16',
    gravarEdicoes: () => {}, recarregarItens: () => {},
    ...extra
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/firebase.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/conquistas.js'), 'utf8'), ctx);
  ctx.__set = obj => { ctx.__tmp = obj; vm.runInContext(Object.keys(obj).map(k => `${k} = __tmp.${k};`).join(' '), ctx); };
  ctx.__get = nome => vm.runInContext(nome, ctx);
  ctx.__hookAgendar = () => {
    vm.runInContext('const __oAg = agendarEnvio; agendarEnvio = () => { __onAg(); return __oAg(); };', Object.assign(ctx, {__onAg: () => { agendarChamadas++; }}));
    return () => agendarChamadas;
  };
  ctx.__store = store;
  return ctx;
}

teste('reconstruirConquistasSync sincroniza >500KB sem cortar BG3, preserva conquistas remotas e respeita dispararSync=false', () => {
  const ctx = criarCtxSync();
  const getAg = ctx.__hookAgendar();
  const achsBig = Array.from({length: 60}, (_, i) => [
    'Conq ' + i, 'Descricao '.repeat(12),
    `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/999${i}/ic_${i}.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/999${i}/ic_${i}.jpg`,
    0, 1, 1700000000
  ]);
  const local = {};
  for (let g = 0; g < 18; g++) {
    local[String(500000 + g)] = {n: 'Jogo ' + g, tot: 60, done: 60, ult: 1700000000 + g, achs: achsBig};
  }
  const bg3Achs = Array.from({length: 54}, (_, i) => [
    'BG3 ' + i, 'Trophy ' + i,
    `https://shared.fastly.steamstatic.com/community_assets/images/apps/1086940/b_${i}.jpg`, '',
    0, i < 49 ? 1 : 0, i < 49 ? 1700000999 : 0
  ]);
  local['1086940'] = {n: "Baldur's Gate 3", tot: 54, done: 49, ult: 1700000999, achs: bg3Achs};

  ctx.__set({
    steamLocal: local,
    conquistasSync: {'261550': {n: 'Mount & Blade II', tot: 50, done: 10, ult: 1690000000}},
    ITEMS: [{key: 'n_bg3', c: 'jogo', t: "Baldur's Gate 3", steamId: '1086940'}]
  });
  ctx.reconstruirConquistasSync(false);
  assert.equal(getAg(), 0, 'dispararSync=false nao dispara agendarEnvio');
  const sync = ctx.__get('conquistasSync');
  assert.ok(sync['1086940'] && sync['1086940'].achsStr, 'Baldur\'s Gate 3 com lista completa preservada');
  assert.equal(sync['1086940'].done, 49);
  assert.ok(!sync['500000'].achsStr.includes('https://'), 'URL longa da Steam compactada para nome do arquivo');
  assert.ok(sync['261550'], 'entrada remota preexistente preservada mesmo sem estar no steamLocal');
});

teste('atualizarConquistasSteamJogo puxa BG3 da nuvem no celular e re-escaneia/envia no PC', async () => {
  // Celular sem pasta Steam: puxa do fbConqCol
  const ctxMob = criarCtxSync();
  const bg3Remoto = {
    n: "Baldur's Gate 3", tot: 54, done: 54, ult: 1700005000, platina: 1,
    achsStr: JSON.stringify([['Critico', 'Venca no Modo Honra', 'honra.jpg', '', 0, 1, 1700005000]])
  };
  ctxMob.__set({
    ITEMS: [{key: 'n_bg3', c: 'jogo', t: "Baldur's Gate 3", steamId: '1086940'}],
    conquistasSync: {'1086940': {n: "Baldur's Gate 3", tot: 54, done: 40, ult: 1700001000}},
    fbDocRef: {get: async () => ({exists: false})},
    fbConqCol: {doc: id => ({get: async () => ({exists: id === '1086940', data: () => bg3Remoto})})}
  });
  const okMob = await ctxMob.atualizarConquistasSteamJogo('1086940');
  assert.equal(okMob, true);
  assert.equal(ctxMob.__get('conquistasSync')['1086940'].done, 54, 'celular recebeu 54/54 da nuvem');
  assert.equal(ctxMob.__get('conquistasSync')['1086940'].platina, 1);

  // PC com pasta Steam autorizada: chama escanearPastaSteam e enviarAgora
  const ctxPc = criarCtxSync();
  let escaneou = 0, enviou = 0;
  ctxPc.__set({
    steamDirHandle: {requestPermission: async () => 'granted'},
    steamPermEstado: 'granted',
    fbDocRef: {id: 'u1'},
    escanearPastaSteam: async () => { escaneou++; },
    enviarAgora: () => { enviou++; }
  });
  const okPc = await ctxPc.atualizarConquistasSteamJogo('1086940');
  assert.equal(okPc, true);
  assert.equal(escaneou, 1, 'PC releu a pasta Steam');
  assert.equal(enviou, 1, 'PC disparou enviarAgora');
});

teste('ponte do -42: desembrulharFirestore e ligarSync reconstituem itensSeparados + conquistas separadas sem perda', async () => {
  const ctx = criarCtxSync();
  const unwrapped = ctx.desembrulharFirestore({
    'hub-esc~v1~__proto__': {a: {'hub-esc~v1~lista': [1, 2]}},
    ok: 'valor'
  });
  assert.equal(unwrapped.ok, 'valor');
  assert.deepEqual(unwrapped.__proto__.a, [1, 2]);

  let onDocSnap = null, onConqSnap = null;
  let enviouPrincipal = null;
  const fakeDocRef = {
    set: async d => { enviouPrincipal = d; },
    onSnapshot: cb => { onDocSnap = cb; return () => {}; },
    collection: nome => nome === 'conquistas'
      ? {
          onSnapshot: cb => { onConqSnap = cb; return () => {}; },
          doc: () => ({set: async () => {}, delete: async () => {}})
        }
      : {
          get: async () => ({
            empty: false,
            docs: [
              {id: 'm1', data: () => ({id: 'm1', ord: 0, novo: {id: 'm1', key: 'm1', c: 'jogo', t: "Baldur's Gate 3", steamId: '1086940'}, edicao: {s: 'Jogando', n: 10}, capa: 'https://img/bg3.jpg'})},
              {id: 'm_del', data: () => ({id: 'm_del', excluido: 1})}
            ]
          })
        }
  };
  ctx.__set({
    fbDb: {collection: () => ({doc: () => fakeDocRef})},
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
  });
  ctx.ligarSync('u_bridge');
  try {
    await onDocSnap({
      exists: true,
      metadata: {hasPendingWrites: false, fromCache: false},
      data: () => ({
        escalaNotas: 10, itensSeparados: true, conquistasSeparadas: true,
        ordemNovos: ['m1'], colecoes: [], perfil: {coresAbas: {}, codigo: 'abc', analises: {x: 1}},
        fontes: {ordem: ['igdb'], on: {igdb: true}},
        conquistasCfg: {ocultos: []},
        rev: {cli: 'v42', seq: 9}
      })
    });
    assert.equal(ctx.__get('novos').length, 1, 'item reconstruido da subcolecao itens');
    assert.equal(ctx.__get('novos')[0].t, "Baldur's Gate 3");
    assert.equal(ctx.__get('edicoes').m1.n, 10);
    assert.equal(ctx.__get('perfil').codigo, undefined, 'residuo social removido do perfil');
    assert.equal(ctx.__get('perfil').analises, undefined, 'residuo social analises removido');

    onConqSnap({
      metadata: {hasPendingWrites: false, fromCache: false},
      docChanges: () => [],
      docs: [{
        id: '1086940',
        data: () => ({n: "Baldur's Gate 3", tot: 54, done: 51, ult: 1700009000, achsStr: JSON.stringify([['A1', 'D', 'i.jpg', '', 0, 1, 1700009000]])})
      }]
    });
    assert.equal(ctx.__get('conquistasSync')['1086940'].done, 51, 'conquistas de usuarios/{uid}/conquistas carregadas no listener');
  } finally {
    ctx.desligarSync();
  }
});

teste('botao de paginas extras no topo entre Notificacoes e Configuracoes', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  const iSino = html.indexOf('id="sino"');
  const iExtras = html.indexOf('id="extrasBtn"');
  const iCfg = html.indexOf('id="abrirConfig"');
  assert.ok(iSino > -1 && iExtras > iSino && iCfg > iExtras, '#extrasBtn deve ficar entre #sino e #abrirConfig');
  const iMenu = html.indexOf('id="extrasMenu"');
  assert.ok(iMenu > iExtras, '#extrasMenu presente junto ao botao');
  for (const cat of ['saude', 'concluidas', 'conquistas']) {
    assert.ok(html.includes(`data-extra-cat="${cat}"`), `menu contem opcao ${cat}`);
  }
  const css = readFileSync(join(raiz, 'css/base.css'), 'utf8');
  for (const cls of ['.extras-wrap', '.extras-menu', '.extras-item']) {
    assert.ok(css.includes(cls), `base.css contem ${cls}`);
  }
});

teste('sincronizarConquistasTudo atualiza Steam (com reautorizacao) e PSN juntos com toast unico', async () => {
  let permChamado = 0, escaneou = 0, enviou = 0;
  const ctxPc = criarCtxSync({
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ok: true, titles: [{id: 'NPWR1', name: 'Uncharted 2', tot: 45, done: 45, ult: 1700000000, platform: 'PS4'}]})
    })
  });
  ctxPc.__set({
    steamPermEstado: 'prompt',
    steamDirHandle: {requestPermission: async () => { permChamado++; return 'granted'; }},
    conquistasSync: {'psn:NPWR1': {n: 'Uncharted 2', tot: 45, done: 45, ult: 1700000000, psn: 1, plat: 'PS4', achsStr: JSON.stringify([['Platina', '', 'p.png', '', 0, 1, 1700000000, 'platinum']])}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, banners: {}, psnWorker: 'https://psn.example', psnKey: '', prioridade: 'steam'},
    fbDocRef: {get: async () => ({exists: false})},
    fbConqCol: {get: async () => ({docs: []})},
    escanearPastaSteam: async () => {
      escaneou++;
      ctxPc.__set({steamScanInfo: {lendo: false, ultimoEm: Date.now(), jogos: 12, erro: ''}});
      ctxPc.agendarEnvio();
      return true;
    },
    enviarAgora: () => { enviou++; }
  });
  const resPc = await ctxPc.sincronizarConquistasTudo();
  assert.equal(resPc.ok, true);
  assert.equal(permChamado, 1, 'reautoriza pasta Steam em prompt');
  assert.equal(escaneou, 1, 'le pasta Steam no PC');
  assert.equal(enviou, 1, 'envia alteracoes para nuvem');
  assert.equal(ctxPc.__toasts.length, 1, 'emite um unico toast resumo');
  assert.ok(ctxPc.__toasts[0].includes('Steam (12 jogos)') && ctxPc.__toasts[0].includes('PlayStation (1 jogos)'), 'toast inclui Steam e PSN');

  const ctxMob = criarCtxSync({
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ok: true, titles: [{id: 'NPWR2', name: 'Uncharted 3', tot: 40, done: 20, ult: 1700001000, platform: 'PS4'}]})
    })
  });
  ctxMob.__set({
    conquistasSync: {'psn:NPWR2': {n: 'Uncharted 3', tot: 40, done: 20, ult: 1700001000, psn: 1, plat: 'PS4', achsStr: JSON.stringify([['T1', '', 't.png', '', 0, 1, 1700001000, 'bronze']])}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, banners: {}, psnWorker: 'https://psn.example', psnKey: '', prioridade: 'steam'},
    fbDocRef: {get: async () => ({exists: false})},
    fbConqCol: {
      get: async () => ({
        docs: [{id: '1086940', data: () => ({n: "Baldur's Gate 3", tot: 54, done: 50, ult: 1700009000})}]
      })
    }
  });
  const resMob = await ctxMob.sincronizarConquistasTudo();
  assert.equal(resMob.ok, true);
  assert.equal(ctxMob.__get('conquistasSync')['1086940'].done, 50, 'celular puxou Steam da nuvem');
  assert.equal(ctxMob.__get('conquistasSync')['psn:NPWR2'].tot, 40, 'celular sincronizou PSN');
  assert.equal(ctxMob.__toasts.length, 1, 'emite um unico toast no celular');
  assert.ok(ctxMob.__toasts[0].includes('Steam/nuvem') && ctxMob.__toasts[0].includes('PlayStation (1 jogos)'), 'toast no celular inclui Steam e PSN');
});

teste('Saude permite marcar midias com nomes iguais como nao copias, persiste plano e aceita desfazer', () => {
  const store = new Map();
  const noopEl = {addEventListener: () => {}, hidden: false, style: {}, dataset: {}, value: '', textContent: '', innerHTML: ''};
  const ctx = {
    console, Intl, Set, Map, Array, Object, String, Number, Math, Date, JSON, RegExp, encodeURIComponent, decodeURIComponent,
    navigator: {onLine: true, userAgent: 'Mozilla/5.0'},
    setTimeout, clearTimeout, requestAnimationFrame: fn => fn(),
    document: {
      getElementById: id => (id === 'grid' ? noopEl : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    addEventListener: () => {},
    capas: {},
    esc: s => String(s ?? ''),
    conquistasAtivo: () => false
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/catalogo.js'), 'utf8'), ctx);

  vm.runInContext(`
    novos = [
      {key: 'k1', c: 'jogo', t: 'God of War', s: 'Platinado'},
      {key: 'k2', c: 'jogo', t: 'God of War', s: 'Zerado'}
    ];
    recarregarItens();
  `, ctx);

  let dup = vm.runInContext('gruposDuplicadosSaude(ITEMS)', ctx);
  assert.equal(dup.pendentes.length, 1);
  assert.equal(dup.totalItens, 2);

  vm.runInContext("marcarNaoDuplicados(['k1', 'k2'])", ctx);
  const pf = JSON.parse(store.get('hub-midias-perfil-v1'));
  assert.deepEqual(pf.naoDuplicados, [{a: 'k1', b: 'k2'}], 'salva como pares {a, b} sem arrays aninhados');
  assert.equal(vm.runInContext("saoNaoDuplicados('k1', 'k2') && saoNaoDuplicados('k2', 'k1')", ctx), true);

  dup = vm.runInContext('gruposDuplicadosSaude(ITEMS)', ctx);
  assert.equal(dup.pendentes.length, 0);
  assert.equal(dup.totalItens, 0);
  assert.equal(dup.ignorados.length, 1);

  vm.runInContext(`
    novos.push({key: 'k3', c: 'jogo', t: 'God of War', s: 'Na fila'});
    recarregarItens();
  `, ctx);
  dup = vm.runInContext('gruposDuplicadosSaude(ITEMS)', ctx);
  assert.equal(dup.pendentes.length, 1, 'terceira copia nao fica escondida');
  assert.ok(dup.pendentes[0].keys.includes('k3'));

  vm.runInContext(`
    novos = novos.filter(x => x.key !== 'k3');
    recarregarItens();
    desmarcarNaoDuplicados(['k1', 'k2']);
  `, ctx);
  dup = vm.runInContext('gruposDuplicadosSaude(ITEMS)', ctx);
  assert.equal(dup.pendentes.length, 1);
  assert.equal(dup.totalItens, 2);
  assert.equal(vm.runInContext('perfil.naoDuplicados', ctx), undefined);

  vm.runInContext("perfil = {naoDuplicados: [{ids: ['k1', 'k2']}]};", ctx);
  assert.equal(vm.runInContext("saoNaoDuplicados('k1', 'k2')", ctx), true, 'compatibilidade com formato legado {ids}');
  assert.equal(vm.runInContext('gruposDuplicadosSaude(ITEMS).totalItens', ctx), 0);

  // Testa atualizarDuplicadosSaudeNoDOM sem recriar #grid nem zerar scrollY
  const dupBody = {innerHTML: 'antes', querySelectorAll: () => []};
  const dupCount = {textContent: '2'};
  const dupTog = {attrs: {}, setAttribute(k, v){ this.attrs[k] = v; }};
  const dupAcc = {
    classList: {add: () => {}, toggle: () => {}, contains: () => true},
    querySelector: sel => sel === '.acc-body' ? dupBody : (sel === '.acc-head .acc-count' ? dupCount : (sel === '[data-acc-toggle]' ? dupTog : null))
  };
  const countEl = {textContent: ''};
  let gridRefill = 0;
  let scrollCalls = [];
  Object.defineProperty(noopEl, 'innerHTML', {get: () => '', set: () => { gridRefill++; }});
  noopEl.querySelector = sel => (sel === '.saude-acc[data-saude-sec="duplicados"]' ? dupAcc : null);
  noopEl.querySelectorAll = () => [];
  ctx.scrollY = 480;
  ctx.innerHeight = 800;
  ctx.scrollTo = (x, y) => scrollCalls.push([x, y]);
  ctx.document.documentElement.scrollHeight = 2200;
  ctx.document.getElementById = id => (id === 'grid' ? noopEl : (id === 'count' ? countEl : null));
  vm.runInContext(`
    st.cat = 'saude';
    render = () => { throw new Error('nao deveria chamar render completo'); };
    marcarNaoDuplicados(['k1', 'k2']);
    atualizarDuplicadosSaudeNoDOM();
  `, ctx);
  assert.equal(gridRefill, 0, 'nao recria #grid inteiro');
  assert.equal(dupCount.textContent, '0', 'atualiza contador do acordeao no lugar');
  assert.ok(dupBody.innerHTML.includes('data-saude-desfazer-dup'), 'atualiza corpo do acordeao no lugar');
  assert.ok(countEl.textContent.includes('pendência'), 'atualiza contador geral da pagina');
  assert.deepEqual(scrollCalls, [[0, 480]], 'preserva a posicao de rolagem');
});

teste('aviso de duplicata exibe status/Abrir existente e busca filtrada sugere Mostrar em Todos', () => {
  const store = new Map();
  const els = {
    grid: {addEventListener: () => {}, innerHTML: '', querySelectorAll: () => []},
    count: {textContent: ''},
    'n-erro': {dataset: {}, textContent: '', innerHTML: '', addEventListener: () => {}},
    'n-t': {value: 'PUKEY GODDESS SHOT TRICK'},
    'n-c': {value: 'jogo'}
  };
  const ctx = {
    console, Intl, Set, Map, Array, Object, String, Number, Math, Date, JSON, RegExp, encodeURIComponent, decodeURIComponent,
    navigator: {onLine: true, userAgent: 'Mozilla/5.0'},
    setTimeout, clearTimeout, requestAnimationFrame: fn => fn(),
    document: {
      getElementById: id => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    addEventListener: () => {},
    capas: {},
    esc: s => String(s ?? ''),
    conquistasAtivo: () => false
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/catalogo.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8'), ctx);

  vm.runInContext(`
    novos = [{key: 'k_pukey', c: 'jogo', t: 'PUKEY GODDESS SHOT TRICK', s: 'No aguardo'}];
    recarregarItens();
    st.cat = 'jogo';
    st.grp = 'Na fila';
    st.q = 'PUKEY';
    renderGrid();
  `, ctx);
  assert.ok(els.grid.innerHTML.includes('No aguardo'), 'informa onde a midia foi encontrada');
  assert.ok(els.grid.innerHTML.includes('data-empty-todos'), 'exibe botao Mostrar em Todos');

  const ok = vm.runInContext("salvarItem(null, null, false)", ctx);
  assert.equal(ok, false);
  assert.equal(els['n-erro'].dataset.dup, '1');
  assert.ok(els['n-erro'].innerHTML.includes('No aguardo'), 'aviso de duplicata mostra o status');
  assert.ok(els['n-erro'].innerHTML.includes('data-abrir-dup="k_pukey"'), 'aviso de duplicata inclui Abrir existente');
});


teste('sync: midia adicionada antes do primeiro snapshot nao some e sobe na hora (sem esperar conquistas)', async () => {
  const ctx = criarCtxSync();
  let onDocSnap = null;
  const envios = [];
  const fakeDocRef = {
    set: async d => { envios.push(d); },
    onSnapshot: cb => { onDocSnap = cb; return () => {}; },
    collection: nome => nome === 'conquistas'
      ? {
          onSnapshot: () => () => {},
          doc: () => ({set: () => new Promise(() => {}), delete: async () => {}}) /* conquista travada */
        }
      : {get: async () => ({empty: true, docs: []})}
  };
  ctx.__set({
    fbDb: {collection: () => ({doc: () => fakeDocRef})},
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    novos: [{key: 'n_local', c: 'jogo', t: 'Adicionado Cedo', s: 'Na fila'}],
    conquistasSync: {'1086940': {n: "Baldur's Gate 3", tot: 54, done: 49, ult: 1700000999}}
  });
  ctx.ligarSync('u_cedo');
  try {
    ctx.agendarEnvio('hub-midias-novos-v1'); /* adicionou antes de sincronizar */
    await onDocSnap({
      exists: true,
      metadata: {hasPendingWrites: false, fromCache: false},
      data: () => ({
        escalaNotas: 10, edicoes: {}, capas: {}, chaves: {}, perfil: {}, colecoes: [],
        fontes: {ordem: ['igdb'], on: {igdb: true}},
        conquistasCfg: {ocultos: []}, conquistasSeparadas: true,
        novos: [{key: 'n_remoto', c: 'jogo', t: 'Ja Estava Na Nuvem', s: 'Zerado'}],
        rev: {cli: 'outro-aparelho', seq: 3}
      })
    });
    const chaves = ctx.__get('novos').map(n => n.key).sort();
    assert.equal(chaves.join(','), 'n_local,n_remoto', 'merge mantem local e remoto');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(envios.length, 1, 'subiu sem debounce de 800ms e sem esperar a conquista travada');
    assert.equal(envios[0].novos.map(n => n.key).sort().join(','), 'n_local,n_remoto', 'envio leva as duas midias');
  } finally {
    ctx.desligarSync();
  }
});

teste('sync: snapshot remoto durante envio em andamento nao e descartado nem sobrescrito', async () => {
  const ctx = criarCtxSync();
  let onDocSnap = null;
  const envios = [];
  let liberarPrimeiro = null;
  const fakeDocRef = {
    set: d => {
      envios.push(d);
      if (envios.length === 1) return new Promise(r => { liberarPrimeiro = r; });
      return Promise.resolve();
    },
    onSnapshot: cb => { onDocSnap = cb; return () => {}; },
    collection: nome => nome === 'conquistas'
      ? {onSnapshot: () => () => {}, doc: () => ({set: async () => {}, delete: async () => {}})}
      : {get: async () => ({empty: true, docs: []})}
  };
  const item = (key, t) => ({key, c: 'jogo', t, s: 'Na fila'});
  const docRemoto = novos => ({
    exists: true,
    metadata: {hasPendingWrites: false, fromCache: false},
    data: () => ({
      escalaNotas: 10, edicoes: {}, capas: {}, chaves: {}, perfil: {}, colecoes: [],
      fontes: {ordem: ['igdb'], on: {igdb: true}},
      conquistasCfg: {ocultos: []}, conquistasSeparadas: true,
      novos, rev: {cli: 'outro-aparelho', seq: 1}
    })
  });
  ctx.__set({
    fbDb: {collection: () => ({doc: () => fakeDocRef})},
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    novos: [item('a', 'A')]
  });
  ctx.ligarSync('u_voo');
  try {
    await onDocSnap(docRemoto([item('a', 'A')]));
    ctx.__set({novos: [item('a', 'A'), item('b', 'B local')]});
    ctx.agendarEnvio('hub-midias-novos-v1');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(envios.length, 1, 'primeiro envio em andamento');
    /* Outro aparelho adicionou C enquanto B subia. */
    await onDocSnap(docRemoto([item('a', 'A'), item('c', 'C remoto')]));
    assert.equal(ctx.__get('novos').map(n => n.key).sort().join(','), 'a,b,c', 'merge em voo mantem B e C');
    liberarPrimeiro();
    await new Promise(r => setTimeout(r, 40));
    assert.ok(envios.length >= 2, 'reenvia o mesclado apos o envio em andamento');
    assert.equal(envios[envios.length - 1].novos.map(n => n.key).sort().join(','), 'a,b,c',
      'ultimo envio nao apaga C nem B');
  } finally {
    ctx.desligarSync();
  }
});

teste('sync: falha de envio tenta de novo sozinha e merge respeita exclusao local', async () => {
  const ctx = criarCtxSync();
  let onDocSnap = null;
  let tentativas = 0;
  const fakeDocRef = {
    set: async () => { tentativas++; if (tentativas === 1) throw new Error('rede caiu'); },
    onSnapshot: cb => { onDocSnap = cb; return () => {}; },
    collection: nome => nome === 'conquistas'
      ? {onSnapshot: () => () => {}, doc: () => ({set: async () => {}, delete: async () => {}})}
      : {get: async () => ({empty: true, docs: []})}
  };
  ctx.__set({
    fbDb: {collection: () => ({doc: () => fakeDocRef})},
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    novos: [{key: 'a', c: 'jogo', t: 'A', s: 'Na fila'}]
  });
  ctx.ligarSync('u_retry');
  try {
    await onDocSnap({
      exists: true,
      metadata: {hasPendingWrites: false, fromCache: false},
      data: () => ({
        escalaNotas: 10, edicoes: {}, capas: {}, chaves: {}, perfil: {}, colecoes: [],
        fontes: {ordem: ['igdb'], on: {igdb: true}},
        conquistasCfg: {ocultos: []}, conquistasSeparadas: true,
        novos: [{key: 'a', c: 'jogo', t: 'A', s: 'Na fila'}],
        rev: {cli: 'outro-aparelho', seq: 1}
      })
    });
    ctx.__set({fbRetryMs: 5, novos: [{key: 'a', c: 'jogo', t: 'A', s: 'Na fila'}, {key: 'b', c: 'jogo', t: 'B', s: 'Na fila'}]});
    ctx.agendarEnvio('hub-midias-novos-v1');
    await new Promise(r => setTimeout(r, 80));
    assert.equal(tentativas, 2, 'retry automatico apos falha');
    assert.equal(ctx.__get('fbPendente'), false, 'fila limpa apos retry');
  } finally {
    ctx.desligarSync();
  }
  /* Exclusao local com remoto inalterado nao ressuscita; edicao remota entra. */
  const mesclado = ctx.mesclarListaSync(
    [{key: 'a', t: 'A'}, {key: 'b', t: 'B'}],
    [{key: 'a', t: 'A'}],
    [{key: 'a', t: 'A editado'}, {key: 'b', t: 'B'}],
    n => n.key
  );
  assert.equal(JSON.stringify(mesclado), JSON.stringify([{key: 'a', t: 'A editado'}]));
});

teste('menu da midia fica fora do hero (sem corte no celular)', () => {
  const catalogo = readFileSync(join(raiz, 'js/catalogo.js'), 'utf8');
  const css = readFileSync(join(raiz, 'css/base.css'), 'utf8');
  assert.ok(!catalogo.includes('det-hero-menu-wrap'), 'menu nao volta para dentro do hero');
  const iHeroFecha = catalogo.indexOf('</div>\n    <div class="det-hero-menu"');
  const iBody = catalogo.indexOf('<div class="det-body">');
  assert.ok(iHeroFecha > -1 && iBody > iHeroFecha, 'menu e filho da sheet, entre hero e corpo');
  assert.ok(css.includes('.det-hero-menu{\n  position:absolute;top:62px;right:64px;z-index:30;'),
    'menu posicionado sob a engrenagem, acima do corpo');
  assert.ok(css.includes('.det-hero-menu{top:54px;right:58px}'), 'posicao mobile do menu');
});


teste('sync: envio em transacao mescla com o que outro aparelho gravou e lapide exclui de verdade', async () => {
  const ctx = criarCtxSync();
  let onDocSnap = null;
  const envios = [];
  const item = (key, t) => ({key, c: 'jogo', t, s: 'Na fila'});
  const docCompleto = novos => ({
    escalaNotas: 10, edicoes: {}, capas: {}, chaves: {}, perfil: {}, colecoes: [],
    fontes: {ordem: ['igdb'], on: {igdb: true}},
    conquistasCfg: {ocultos: []}, conquistasSeparadas: true,
    novos, rev: {cli: 'outro-aparelho', seq: 1}
  });
  let servidor = docCompleto([item('a', 'A')]);
  const fakeDocRef = {
    set: async d => { envios.push(d); servidor = d; },
    onSnapshot: cb => { onDocSnap = cb; return () => {}; },
    collection: nome => nome === 'conquistas'
      ? {onSnapshot: () => () => {}, doc: () => ({set: async () => {}, delete: async () => {}})}
      : {get: async () => ({empty: true, docs: []})}
  };
  ctx.__set({
    fbDb: {
      collection: () => ({doc: () => fakeDocRef}),
      runTransaction: async fn => fn({
        get: async () => ({exists: true, data: () => servidor}),
        set: (ref, d) => { envios.push(d); servidor = d; }
      })
    },
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    novos: [item('a', 'A')]
  });
  ctx.ligarSync('u_tx');
  try {
    await onDocSnap({exists: true, metadata: {hasPendingWrites: false, fromCache: false}, data: () => docCompleto([item('a', 'A')])});
    /* Outro aparelho gravou C direto no servidor; aqui adicionamos B. */
    servidor = docCompleto([item('a', 'A'), item('c', 'C remoto')]);
    ctx.__set({novos: [item('a', 'A'), item('b', 'B local')]});
    ctx.agendarEnvio('hub-midias-novos-v1');
    await new Promise(r => setTimeout(r, 40));
    assert.equal(envios.length, 1, 'um envio em transacao');
    assert.equal(envios[0].novos.map(n => n.key).sort().join(','), 'a,b,c', 'transacao nao apaga C');
    assert.equal(ctx.__get('novos').map(n => n.key).sort().join(','), 'a,b,c', 'C incorporado ao local');
  } finally {
    ctx.desligarSync();
  }
  /* Lápide: exclusão local vence remoto que ainda tem a mídia; sem lápide,
     ausência no remoto (aparelho velho) não apaga a mídia local. */
  const base = {edicoes: {}, novos: [item('a', 'A')], capas: {}, chaves: {}, fontes: {}, perfil: {}, colecoes: [], conquistasCfg: {}};
  const comLapide = ctx.mesclarEstadosSync(base,
    {...base, novos: [], edicoes: {a: {removido: true, removidoEm: 1}}},
    {...base, conquistasSeparadas: true}, false);
  assert.equal(comLapide.novos.length, 0, 'lapide mantem exclusao');
  const semLapide = ctx.mesclarEstadosSync(base,
    {...base},
    {...base, novos: [], conquistasSeparadas: true}, false);
  assert.equal(semLapide.novos.map(n => n.key).join(','), 'a', 'ausencia no remoto nao apaga local');
});

rodar();
