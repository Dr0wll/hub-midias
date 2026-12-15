/* Testes de fumaça do Hub. Rode com: node testes/smoke.mjs
   O commit_hub.ps1 roda isto antes de publicar e aborta se algo falhar. */
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
let passaram = 0;
const filaTestes = [];
function teste(nome, fn){ filaTestes.push([nome, fn]); }
async function rodarTestes(){
  for (const [nome, fn] of filaTestes) {
    try { await fn(); passaram++; console.log('  ok  ' + nome); }
    catch (e) { console.error('FALHOU  ' + nome + '\n  ' + (e?.stack || e?.message || e)); process.exitCode = 1; }
  }
  console.log(`\n${passaram} testes passaram${process.exitCode ? ' (com falhas acima)' : ''}.`);
}

/* Validação igual à do Firestore real: set/batch com array aninhado
   direto, undefined, NaN/Infinity ou função é RECUSADO pelo SDK
   (invalid-argument) — foi assim que perfil.naoDuplicados [[...]]
   travou o sync verde nos testes. Todo fake de escrita usa isto. */
function validarFirestoreFake(v, caminho = 'documento'){
  const invalido = detalhe => {
    const e = new Error(`Function DocumentReference.set() called with invalid data. ${detalhe} (found in ${caminho})`);
    e.code = 'invalid-argument';
    throw e;
  };
  const andar = (x, dentroDeArray) => {
    if (x === undefined) invalido('Unsupported field value: undefined');
    if (typeof x === 'function' || typeof x === 'symbol') invalido('Unsupported field value: function');
    if (typeof x === 'number' && !Number.isFinite(x)) invalido('Unsupported field value: NaN/Infinity');
    if (x instanceof Date && !Number.isFinite(x.getTime())) invalido('Unsupported field value: invalid Date');
    if (Array.isArray(x)) {
      if (dentroDeArray) invalido('Nested arrays are not supported');
      x.forEach(el => andar(el, true));
    } else if (x && typeof x === 'object') {
      Object.values(x).forEach(val => andar(val, false));
    }
  };
  andar(v, false);
  return v;
}

/* 1. Sintaxe de todos os JS e referências do index.html */
teste('sintaxe de todos os arquivos JS', () => {
  const arquivos = [
    ...readdirSync(join(raiz, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f),
    'sw.js' /* psn-worker.js é módulo da Cloudflare, fora daqui */
  ].filter(f => existsSync(join(raiz, f)));
  for (const f of arquivos) new vm.Script(readFileSync(join(raiz, f), 'utf8'), {filename: f});
});
teste('arquivos referenciados no index.html existem', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  const refs = [...new Set([...html.matchAll(/["'](js\/[^"'?]+|css\/[^"'?]+|manifest\.json)(?:\?[^"']*)?["']/g)].map(m => m[1]))];
  assert.ok(refs.length > 5, 'poucas referências encontradas');
  for (const ref of refs) assert.ok(existsSync(join(raiz, ref)), 'não existe: ' + ref);
});

/* Carrega os módulos puros num contexto isolado */
function carregar(...arquivos){
  const ctx = {console, crypto: globalThis.crypto};
  vm.createContext(ctx);
  for (const f of arquivos) vm.runInContext(readFileSync(join(raiz, f), 'utf8'), ctx, {filename: f});
  return ctx;
}

/* 2. IDs estáveis */
teste('migração de IDs: legado por título ganha id e referências são remapeadas', () => {
  const ctx = carregar('js/ids.js');
  const dados = {
    novos: [
      {c: 'jogo', t: 'Baldur\'s Gate 3', key: 'jogo|Baldur\'s Gate 3'},
      {c: 'jogo', t: 'DLC X', key: 'nabc123', base: 'jogo|Baldur\'s Gate 3'}
    ],
    edicoes: {'jogo|Baldur\'s Gate 3': {s: 'Jogando', n: 9}},
    capas: {'jogo|Baldur\'s Gate 3': {u: 'https://x/y.jpg'}},
    colecoes: [{id: 'c1', nome: 'RPGs', itens: ['jogo|Baldur\'s Gate 3', 'nabc123']}],
    perfil: {analises: {'jogo|Baldur\'s Gate 3': {texto: 'ótimo'}}, top5: ['jogo|Baldur\'s Gate 3'], revLikes: ['uid1|jogo|Baldur\'s Gate 3']}
  };
  const r = ctx.migrarIdsDados(dados);
  const bg3 = r.dados.novos[0];
  assert.ok(bg3.id && bg3.key === bg3.id && bg3.id !== 'jogo|Baldur\'s Gate 3');
  assert.equal(r.dados.novos[1].id, 'nabc123', 'chave estável existente vira o id');
  assert.equal(r.dados.novos[1].base, bg3.id);
  assert.equal(r.dados.edicoes[bg3.id].n, 9);
  assert.ok(r.dados.capas[bg3.id]);
  assert.deepEqual([...r.dados.colecoes[0].itens], [bg3.id, 'nabc123']);
  assert.ok(r.dados.perfil.analises[bg3.id]);
  assert.deepEqual([...r.dados.perfil.top5], [bg3.id]);
  assert.deepEqual([...r.dados.perfil.revLikes], ['uid1|' + bg3.id]);
  const r2 = ctx.migrarIdsDados(r.dados);
  assert.equal(r2.mudou, false, 'migração é idempotente');
});

teste('migração de IDs: dois aparelhos geram o mesmo id pro mesmo legado', () => {
  const ctx = carregar('js/ids.js');
  const mk = () => ({novos: [{c: 'jogo', t: 'Hades', key: 'jogo|Hades'}], edicoes: {}, capas: {}, colecoes: [], perfil: {}});
  assert.equal(ctx.migrarIdsDados(mk()).dados.novos[0].id, ctx.migrarIdsDados(mk()).dados.novos[0].id);
});

/* 3. Mescla de sincronização */
const ctxSync = carregar('js/syncmerge.js');
const base = () => ({
  edicoes: {m1: {s: 'Jogando', k: '2026-12-01', n: null}},
  novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
  capas: {}, colecoes: [], perfil: {}, fontes: {}
});
teste('sync: mesmo campo nos dois aparelhos, vence a edição mais recente', () => {
  // Celular editou a data às 10h (offline); PC editou às 10h05. PC vence,
  // mesmo que o celular só sincronize depois.
  const celular = base(); celular.edicoes.m1.k = '2026-12-10';
  const pc = base(); pc.edicoes.m1.k = '2026-12-12';
  const carCel = ctxSync.syncCarimbar(base(), celular, 1000, {});
  const carPc = ctxSync.syncCarimbar(base(), pc, 1300, {});
  const r = ctxSync.syncMesclar(base(), celular, pc, carCel, carPc);
  assert.equal(r.dados.edicoes.m1.k, '2026-12-12');
  assert.equal(r.conflitos.length, 1);
  assert.equal(r.conflitos[0].local, '2026-12-10', 'perdedora fica registrada p/ desfazer');
});
teste('sync: campos diferentes nos dois aparelhos sobrevivem os dois', () => {
  const celular = base(); celular.edicoes.m1.k = '2026-12-10';
  const pc = base(); pc.edicoes.m1.n = 10;
  const r = ctxSync.syncMesclar(base(), celular, pc,
    ctxSync.syncCarimbar(base(), celular, 1000, {}),
    ctxSync.syncCarimbar(base(), pc, 900, {}));
  assert.equal(r.dados.edicoes.m1.k, '2026-12-10');
  assert.equal(r.dados.edicoes.m1.n, 10);
  assert.equal(r.conflitos.length, 0);
});
teste('sync: exclusão não ressuscita item e edição posterior vence exclusão antiga', () => {
  const excluiu = base(); excluiu.novos = []; excluiu.edicoes = {};
  const carExcl = ctxSync.syncCarimbar(base(), excluiu, 2000, {});
  const r1 = ctxSync.syncMesclar(base(), excluiu, base(), carExcl, {});
  assert.equal(r1.dados.novos.length, 0, 'item excluído não volta');
  const editou = base(); editou.edicoes.m1.n = 8;
  const carEdit = ctxSync.syncCarimbar(base(), editou, 3000, {});
  const r2 = ctxSync.syncMesclar(base(), excluiu, editou, carExcl, carEdit);
  assert.equal(r2.dados.novos.length, 1, 'edição mais nova que a exclusão mantém o item');
  assert.equal(r2.dados.edicoes.m1.n, 8);
});
teste('sync: item novo criado offline aparece após a mescla', () => {
  const celular = base();
  celular.novos.push({key: 'm2', id: 'm2', c: 'livro', t: 'Duna'});
  const r = ctxSync.syncMesclar(base(), celular, base(),
    ctxSync.syncCarimbar(base(), celular, 1000, {}), {});
  assert.equal(r.dados.novos.length, 2);
});

/* 4. Backup sem segredos */
teste('backup exportado não contém chaves nem psnKey', () => {
  const ctx = carregar('js/concluidas.js');
  assert.equal(typeof ctx.montarBackup, 'function', 'montarBackup existe');
  const backup = ctx.montarBackup({
    edicoes: {}, novos: [], capas: {}, fontes: {}, perfil: {}, colecoes: [],
    conquistas: {}, conquistasCfg: {psnWorker: 'https://w', psnKey: 'SEGREDO'},
    chaves: {tmdb: 'SEGREDO2'}
  });
  const texto = JSON.stringify(backup);
  assert.ok(!texto.includes('SEGREDO'), 'nenhum segredo no backup');
  assert.ok(!('chaves' in backup), 'sem campo chaves');
});

/* 5. Diagnóstico sem segredos */
teste('diagnóstico não contém segredos', () => {
  const ctx = {console, TextEncoder, navigator: {onLine: true},
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {length: 0, key: () => null, getItem: () => null},
    esc: s => String(s), ITEMS: [], edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, conquistasSync: {}, conquistasCfg: {psnWorker: 'https://w', psnKey: 'SEGREDO'},
    conquistasAtivo: () => true, conquistasMapa: () => ({}), pendentesListaConquistas: () => []};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  assert.ok(!JSON.stringify(ctx.coletarDiagnostico()).includes('SEGREDO'));
});

teste('conquistas separadas: mescla nunca rebaixa progresso nem apaga lista', () => {
  const ctx = carregar('js/syncmerge.js');
  const local = {n: 'BG3', tot: 54, done: 20, ult: 100, achsStr: '[["a"]]'};
  const remotoResumo = {n: 'BG3', tot: 54, done: 0, ult: 200};
  const r = ctx.mesclarEntradaConquista(local, remotoResumo);
  assert.equal(r.done, 20);
  assert.equal(r.achsStr, '[["a"]]');
  const remotoNovo = {n: 'BG3', tot: 54, done: 25, ult: 300, achsStr: '[["b"]]'};
  assert.equal(ctx.mesclarEntradaConquista(local, remotoNovo).done, 25);
});

teste('conquistas acumulativas: leitura vazia nunca apaga desbloqueio', () => {
  const ctx = carregar('js/syncmerge.js');
  const cheia = {n: 'BG3', tot: 3, done: 2, ult: 100,
    achsStr: JSON.stringify([['a','','','',0,1,50],['b','','','',0,1,60],['c','','','',0,0,0]])};
  const vazia = {n: 'BG3', tot: 3, done: 0, ult: 999,
    achsStr: JSON.stringify([['a','','','',0,0,0],['b','','','',0,0,0],['c','','','',0,0,0]])};
  const r = ctx.mesclarEntradaConquista(cheia, vazia);
  assert.equal(r.done, 2);
  assert.equal(JSON.parse(r.achsStr).filter(a => a[5]).length, 2);
  const r2 = ctx.mesclarEntradaConquista(vazia, cheia);
  assert.equal(JSON.parse(r2.achsStr).filter(a => a[5]).length, 2);
});

teste('nuvemPrecisaReparoConquista detecta resumo ou lista zerada na nuvem', () => {
  const ctx = carregar('js/syncmerge.js');
  const boa = {n: 'BG3', tot: 2, done: 1, ult: 100, achsStr: JSON.stringify([['a','','','',0,1,50],['b','','','',0,0,0]])};
  const zerada = {n: 'BG3', tot: 2, done: 0, ult: 200, achsStr: JSON.stringify([['a','','','',0,0,0],['b','','','',0,0,0]])};
  const resumo = {n: 'BG3', tot: 2, done: 1, ult: 100};
  assert.equal(ctx.nuvemPrecisaReparoConquista(boa, zerada), true);
  assert.equal(ctx.nuvemPrecisaReparoConquista(boa, resumo), true);
  assert.equal(ctx.nuvemPrecisaReparoConquista(boa, boa), false);
});

teste('syncMesclar preserva chaves legadas contendo | sem corromper edicoes ou capas', () => {
  const b = {edicoes: {'jogo|Hades': {n: 9}}, capas: {'jogo|Hades': {u: 'https://a'}}, novos: [], colecoes: [], perfil: {}, fontes: {}};
  const l = {edicoes: {'jogo|Hades': {n: 10}}, capas: {'jogo|Hades': {u: 'https://b'}}, novos: [], colecoes: [], perfil: {}, fontes: {}};
  const carL = ctxSync.syncCarimbar(b, l, 2000, {});
  const res = ctxSync.syncMesclar(b, l, b, carL, {});
  assert.equal(res.dados.edicoes['jogo|Hades'].n, 10);
  assert.equal(res.dados.capas['jogo|Hades'].u, 'https://b');
});

teste('mesclarEntradaConquista nao mistura conquistas de nomes diferentes pelo indice', () => {
  const ctx = carregar('js/syncmerge.js');
  const loc = {n: 'X', tot: 2, done: 1, ult: 100, achsStr: JSON.stringify([['Primeira','','','',0,1,50],['Segunda','','','',0,0,0]])};
  const rem = {n: 'X', tot: 3, done: 1, ult: 200, achsStr: JSON.stringify([['OutraA','','','',0,1,60],['Primeira','','','',0,0,0],['Terceira','','','',0,0,0]])};
  const res = ctx.mesclarEntradaConquista(loc, rem);
  const lista = JSON.parse(res.achsStr);
  const segunda = lista.find(a => a[0] === 'Segunda');
  assert.ok(!segunda || segunda[5] === 0, 'nao pode desbloquear Segunda por indice');
  assert.equal(lista.find(a => a[0] === 'Primeira')[5], 1, 'desbloqueio casado por nome transfere');
  assert.equal(lista.find(a => a[0] === 'OutraA')[5], 1);
  assert.equal(res.tot, 3, 'lista curta nao anexa unica nem infla tot (sem excecao <=3)');
});

teste('diagnostico exclui conquistas separadas do documento principal e inclui syncCarimbos', () => {
  const ctx = {console, TextEncoder, navigator: {onLine: true},
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {length: 0, key: () => null, getItem: k => k === 'hub-conq-separadas-v1' ? '1' : null},
    esc: s => String(s), ITEMS: [], edicoes: {a: {s: 'Jogando'}}, novos: [], capas: {}, colecoes: [],
    perfil: {}, syncCarimbos: {'edicoes|a|s': 123456},
    conquistasSync: {'10': {n: 'Jogo', tot: 1, done: 1, ult: 1, achsStr: 'x'.repeat(2000)}},
    conquistasCfg: {psnWorker: 'https://w'},
    conquistasAtivo: () => true, conquistasMapa: () => ({}), pendentesListaConquistas: () => []};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  const diag = ctx.coletarDiagnostico();
  const secConq = diag.documento.secoes.find(s => s.nome.startsWith('Conquistas'));
  const secCar = diag.documento.secoes.find(s => s.nome === 'Carimbos de sync');
  assert.ok(secConq && secConq.noDocPrincipal === false);
  assert.ok(secCar && secCar.noDocPrincipal === true && secCar.bytes > 0);
  assert.ok(diag.documento.bytes < secConq.bytes, 'conquistas separadas nao entram no total do doc principal');
});

teste('index.html e sw.js: todos os JS/CSS com ?v= exatos no pre-cache offline', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  // Assets versionados: tags src/href e a lista do boot (index carrega o
  // resto do app depois que a persistência hidrata — js/persistencia.js).
  const refsHtml = [...new Set([...html.matchAll(/["']((?:js\/[^"']+\.js|css\/[^"']+\.css|manifest\.json)\?v=[^"']+)["']/g)].map(m => m[1]))];
  assert.ok(refsHtml.length >= 12, 'esperado conjunto completo de assets versionados');
  const ctx = {
    self: {addEventListener: () => {}, skipWaiting: () => {}, clients: {claim: () => {}}},
    caches: {}, fetch: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'sw.js'), 'utf8') + '\nthis.__ARQ = ARQUIVOS;', ctx);
  const arquivosSw = ctx.__ARQ;
  assert.ok(Array.isArray(arquivosSw));
  for (const ref of refsHtml) {
    assert.ok(arquivosSw.includes(ref), `sw.js ARQUIVOS nao inclui ${ref}`);
  }
  const ativosSw = arquivosSw.filter(a => /^(js|css)\//.test(a));
  for (const swItem of ativosSw) {
    assert.ok(refsHtml.includes(swItem), `sw.js contem versao sobrando/divergente: ${swItem}`);
  }
});

teste('modulo Social completamente removido do disco e dos scripts', () => {
  assert.equal(existsSync(join(raiz, 'js/social.js')), false);
  assert.equal(existsSync(join(raiz, 'css/social.css')), false);
  assert.equal(existsSync(join(raiz, 'css/temas.css')), false);
  const jsFiles = readdirSync(join(raiz, 'js')).filter(f => f.endsWith('.js'));
  for (const f of jsFiles) {
    const src = readFileSync(join(raiz, 'js', f), 'utf8');
    assert.equal(/\b(iniciarSocial|ligarSocial|renderSocial|socialAtivo)\b/.test(src), false, `${f} ainda referencia Social`);
  }
});

function criarContextoConquistas(extra = {}){
  const store = extra.store || new Map(Object.entries(extra.ls || {}));
  const ctx = {
    console, TextEncoder, TextDecoder, navigator: {onLine: true}, AbortController, setTimeout, clearTimeout,
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {
      length: 0,
      key: () => null,
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); }
    },
    lerJSON: (k, d) => { try { return store.has(k) ? JSON.parse(store.get(k)) : d; } catch { return d; } },
    gravarJSON: (k, v) => { store.set(k, JSON.stringify(v)); },
    esc: s => String(s ?? ''),
    cmpOrd: (a, b) => String(a).localeCompare(String(b)),
    normBusca: s => String(s || '').toLowerCase(),
    render: () => {},
    toast: () => {},
    ITEMS: [], edicoes: {}, novas: [], novos: [], capas: {}, colecoes: [], perfil: {},
    configFontes: {}, SYNC_KEYS_LIST: [],
    EDICOES_KEY: 'ed', NOVOS_KEY: 'nv', CAPAS_KEY: 'cp', FONTES_KEY: 'ft',
    PERFIL_KEY: 'pf', COLECOES_KEY: 'cl', NOTIF_KEY: 'nt', PREFS_KEY: 'pr',
    prefs: {conquistasAtivo: true, autoPlatina: false},
    st: {cat: 'jogo'},
    PALETA_BASE: {jogo:'#7ab8a3', av:'#c9a66b', livro:'#9e96c9', col:'#74afc9', plat:'#b9d5ff'},
    ABAS_COR: [['jogo','Jogos'],['av','Audiovisual'],['livro','Leitura'],['col','Sequências'],['plat','Conquistas']],
    getComputedStyle: () => ({getPropertyValue: () => '#7ab8a3'}),
    tituloHubAtual: () => 'Hub',
    migrarNotasObjeto: () => false,
    normalizarFontes: () => {},
    gravarFontes: () => {},
    montarFontes: () => {},
    normalizarCoresAbas: x => x || {},
    aplicarCoresAbas: () => {},
    modalKey: null, modalAberto: () => false,
    conquistasAtivo: () => true,
    atual: () => 'Na fila',
    hojeISO: () => '2026-12-14',
    gravarEdicoes: () => {},
    recarregarItens: () => {},
    agendarEnvio: () => {},
    ...extra
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/syncmerge.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/firebase.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/conquistas.js'), 'utf8'), ctx);
  ctx.__set = obj => {
    ctx.__tmp = obj;
    vm.runInContext(Object.keys(obj).map(k => `${k} = __tmp.${k};`).join(' '), ctx);
  };
  ctx.__get = name => vm.runInContext(name, ctx);
  ctx.__store = store;
  return ctx;
}

teste('R3: conquistasMapaRaw transfere desbloqueio casado sem anexar unica da lista menor (tot nao infla)', () => {
  const ctx = criarContextoConquistas();
  ctx.__set({
    conquistasSync: {
      '100': {
        n: 'Jogo', tot: 3, done: 2, ult: 200,
        achsStr: JSON.stringify([['A','','','',0,1,10], ['B','','','',0,1,20], ['C','','','',0,0,0]])
      }
    },
    steamLocal: {
      '100': {
        n: 'Jogo', tot: 2, done: 2, ult: 100,
        achs: [['A','','','',0,0,0], ['UnicaLocal','','','',0,1,50]]
      }
    }
  });
  const raw = ctx.conquistasMapaRaw();
  const ent = raw['100'];
  assert.ok(ent && Array.isArray(ent.achs));
  assert.equal(ent.achs.find(a => a[0] === 'A')[5], 1, 'desbloqueio casado preservado');
  assert.equal(ent.achs.find(a => a[0] === 'B')[5], 1);
  assert.equal(ent.tot, 3, 'excecao lista <=3 removida: 2/3 nao vira 4');
  assert.equal(ent.done, 2, 'contador done nao regride');

  // Listas em idiomas distintos e tamanhos distintos (0 matches) NAO inflam tot
  ctx.__set({
    conquistasSync: {'200': {n: 'X', tot: 3, done: 2, ult: 200, achsStr: JSON.stringify([['PT1','','','',0,1,10], ['PT2','','','',0,1,20], ['PT3','','','',0,0,0]])}},
    steamLocal: {'200': {n: 'X', tot: 2, done: 0, ult: 100, achs: [['EN1','','','',0,0,0], ['EN2','','','',0,0,0]]}}
  });
  const semMatch = ctx.conquistasMapaRaw()['200'];
  assert.equal(semMatch.tot, 3, 'listas sem match nao podem somar para 5');
  assert.equal(semMatch.done, 2);
});

teste('CONQ-1/CONQ-2: sincronizarPSN e buscarTrofeusPsnPorId nao rebaixam lista salva em steamLocal', async () => {
  const achs54 = Array.from({length: 54}, (_, idx) => [`T${idx}`, '', '', '', 0, idx < 49 ? 1 : 0, idx < 49 ? 100 : 0]);
  const ctx = criarContextoConquistas({
    fetch: async url => {
      if (String(url).includes('/titles')) {
        return {ok: true, status: 200, json: async () => ({ok: true, titles: [{id: 'NPWR1', name: 'BG3', tot: 54, done: 10, ult: 999}]})};
      }
      if (String(url).includes('/trophies')) {
        return {ok: true, status: 200, json: async () => ({ok: true, tot: 54, done: 10, ult: 999, achs: achs54.slice(0, 5).map(a => [a[0],'','','',0,0,0])})};
      }
      return {ok: false, status: 404, json: async () => ({ok: false})};
    }
  });
  ctx.__set({
    conquistasCfg: {...ctx.__get('conquistasCfg'), psnWorker: 'https://worker.example', removidos: {}},
    idbGravarSteam: async () => {},
    conquistasSync: {'psn:NPWR1': {n: 'BG3', tot: 54, done: 49, ult: 500, psn: 1, plat: 'PS5', svc: 'trophy2'}},
    steamLocal: {'psn:NPWR1': {n: 'BG3', tot: 54, done: 49, ult: 500, psn: 1, plat: 'PS5', svc: 'trophy2', achs: achs54}}
  });

  await ctx.sincronizarPSN(true);
  assert.equal(ctx.__get('conquistasSync')['psn:NPWR1'].done, 49);
  assert.equal(ctx.__get('steamLocal')['psn:NPWR1'].achs.length, 54);

  const res = await ctx.buscarTrofeusPsnPorId('psn:NPWR1');
  assert.equal(res.ok, true);
  assert.equal(res.novo.done, 49);
  assert.equal(res.achs.length, 54);
  assert.equal(res.achs.filter(a => a[5]).length, 49);
});

teste('CONQ-6: importarConquistasSteamOnline mescla sem zerar progresso em outro idioma', async () => {
  const achsPT = Array.from({length: 54}, (_, idx) => [`ConqPT_${idx}`, '', '', '', 0, idx < 49 ? 1 : 0, 100]);
  const ssrPayload = JSON.stringify({
    renderContext: {
      queryData: JSON.stringify({
        queries: [
          {queryKey: ['default_info'], state: {data: {name: 'Game EN'}}},
          {queryKey: ['schema_v2'], state: {data: {groups: [{achievements: Array.from({length: 60}, (_, idx) => ({api_name: `API_${idx}`, name: `AchEN_${idx}`, description: 'd'}))}]}}}
        ]
      })
    }
  });
  const htmlFake = `<script id="valve-ssr-data">${ssrPayload}</script>`;
  const ctx = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => htmlFake})
  });
  ctx.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'555': {n: 'Game PT', tot: 54, done: 49, ult: 100, achs: achsPT}},
    conquistasSync: {'555': {n: 'Game PT', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(achsPT)}}
  });

  const res = await ctx.importarConquistasSteamOnline('555', '', null, true);
  assert.equal(res.ok, true);
  assert.equal(res.done, 49, 'migracao PT sem api_name x EN+DLC com api_name preserva os 49 desbloqueios');
  assert.equal(res.tot, 60, 'importa de verdade a lista nova com DLC (60), sem inflar para 114');
  assert.equal(ctx.__get('steamLocal')['555'].tot, 60);
  assert.equal(ctx.__get('steamLocal')['555'].achs.filter(a => a[5]).length, 49);

  // Resumo sem lista + pagina publica zerada NAO pode gravar lista zerada
  ctx.__set({
    steamLocal: {},
    conquistasSync: {'777': {n: 'BG3', tot: 54, done: 49, ult: 100}}
  });
  const resResumo = await ctx.importarConquistasSteamOnline('777', '', null, true);
  assert.equal(resResumo.ok, false, 'resumo sem lista deve recusar lista publica zerada');
  assert.equal(ctx.__get('steamLocal')['777'], undefined);
});

teste('G5: limparMapaSeguro preserva capas=null, filtra edicoes invalidas e bloqueia __proto__', () => {
  const ctx = carregar('js/concluidas.js');
  const capasLimpas = ctx.limparMapaSeguro({a: null, b: {u: 'https://x'}}, {preservarNulos: true});
  assert.equal(capasLimpas.a, null);
  assert.equal(capasLimpas.b.u, 'https://x');

  const edObj = JSON.parse('{"m1":{"t":123,"n":"9","tags":["ok",42]},"__proto__":{"poll":1}}');
  const edLimpas = ctx.limparMapaSeguro(edObj, {validarEdicao: true});
  assert.equal(edLimpas.m1.t, undefined);
  assert.equal(edLimpas.m1.n, 9);
  assert.deepEqual([...edLimpas.m1.tags], ['ok']);
  assert.equal(Object.prototype.hasOwnProperty.call(edLimpas, '__proto__'), false);
  assert.equal(({}).poll, undefined);
});

teste('G2: firebase.js bloqueia envio com snapshot de cache, limita relogioOffset e protege contra local zerado', () => {
  const ctx = criarContextoConquistas();
  let setCalls = 0;
  let onDocSnap = null;
  let onConqSnap = null;
  let onItensSnap = null;
  let docOpts = null;
  let conqOpts = null;
  let itensOpts = null;
  const fakeDocRef = {
    set: async d => { validarFirestoreFake(d); setCalls++; },
    onSnapshot: (opts, cb) => {
      if (typeof opts === 'function') { onDocSnap = opts; docOpts = null; }
      else { docOpts = opts; onDocSnap = cb; }
      return () => {};
    },
    collection: nome => ({
      onSnapshot: (opts, cb) => {
        const fn = typeof opts === 'function' ? opts : cb;
        const o = typeof opts === 'function' ? null : opts;
        if (nome === 'itens') { onItensSnap = fn; itensOpts = o; }
        else { onConqSnap = fn; conqOpts = o; }
        return () => {};
      },
      doc: () => ({set: async d => { validarFirestoreFake(d); }, delete: async () => {}})
    })
  };
  ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
  ctx.ligarSync('uid_teste');
  try {
    assert.equal(docOpts?.includeMetadataChanges, true, 'fbDocRef.onSnapshot precisa includeMetadataChanges: true');
    assert.equal(conqOpts?.includeMetadataChanges, true, 'fbConqCol.onSnapshot precisa includeMetadataChanges: true');
    assert.equal(itensOpts?.includeMetadataChanges, true, 'fbItensCol.onSnapshot precisa includeMetadataChanges: true');
    // Coleção de itens vazia confirmada pelo servidor (ainda sem migração)
    onItensSnap({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});

    // 1) Snapshot de cache online NAO libera fbDocPronto nem envia
    const remoteBase = {
      escalaNotas: 10,
      edicoes: {m1: {s: 'Jogando', n: 10}},
      novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
      capas: {}, colecoes: [], perfil: {nome: 'Pedro'}, fontes: {},
      atualizado: {toMillis: () => Date.now() - 2 * 86400 * 1000}, // 2 dias atras!
      rev: {cli: 'outro', seq: 1}
    };
    onDocSnap({exists: true, metadata: {fromCache: true, hasPendingWrites: false}, data: () => remoteBase});
    ctx.enviarAgora();
    assert.equal(setCalls, 0, 'fromCache online nao pode liberar enviarAgora');
    assert.equal(ctx.__get('fbDocPronto'), false);
    assert.equal(ctx.__get('novos').length, 0, 'fromCache online nao aplica remoto prematuramente');

    // Confirmacao do servidor aplica remoto, limpa campos sociais do perfil e libera fbDocPronto
    ctx.__set({syncUltimoErro: 'Sem resposta inicial do servidor (timeout).'});
    onDocSnap({exists: true, metadata: {fromCache: false, hasPendingWrites: false}, data: () => remoteBase});
    assert.equal(ctx.__get('fbDocPronto'), true);
    assert.equal(ctx.__get('novos').length, 1);
    assert.equal(ctx.__get('perfil').nome, undefined);
    assert.equal(ctx.__get('syncUltimoErro'), '');

    // 2) Relogio de 2 dias atras e ignorado (relogioOffset == 0)
    assert.equal(ctx.__get('relogioOffset'), 0, 'relogioOffset nao aprende offset de dias');

    // 3) Mesmo com syncBase grande (15 itens), local totalmente zerado nao apaga remoto
    ctx.__set({
      syncBase: {
        edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {},
        novos: Array.from({length: 15}, (_, i) => ({key: `k${i}`, id: `k${i}`, c: 'jogo', t: `J${i}`}))
      },
      novos: [],
      edicoes: {}
    });
    const remoteAtual = {...remoteBase, atualizado: {toMillis: () => Date.now()}, rev: {cli: 'outro', seq: 2}};
    onDocSnap({exists: true, metadata: {fromCache: false, hasPendingWrites: false}, data: () => remoteAtual});
    assert.equal(ctx.__get('novos').length, 1, 'local corrompido vazio nao apaga biblioteca remota');
    assert.equal(typeof onConqSnap, 'function');
  } finally {
    ctx.desligarSync();
  }
});

teste('SYNC-1: primeiro login sem base preserva nuvem inteira e une item novo local', () => {
  const ctx = carregar('js/syncmerge.js');
  const rem = {
    edicoes: {m1: {s: 'Jogando', n: 10}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
    capas: {m1: {u: 'https://x'}},
    colecoes: [],
    perfil: {nome: 'Pedro'},
    fontes: {}
  };
  const localVazio = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const r1 = ctx.syncMesclar(null, localVazio, rem, {}, {});
  assert.equal(r1.dados.novos.length, 1);
  assert.equal(r1.dados.edicoes.m1.n, 10);
  assert.equal(r1.dados.capas.m1.u, 'https://x');
  assert.equal(r1.conflitos.length, 0);

  const localNovo = {edicoes: {}, novos: [{key: 'm2', id: 'm2', c: 'livro', t: 'Duna'}], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const carL = ctx.syncCarimbar({}, localNovo, 1000, {});
  const r2 = ctx.syncMesclar(null, localNovo, rem, carL, {});
  assert.equal(r2.dados.novos.length, 2);
});

teste('SYNC-4: mesclarConqCfg preserva edicoes simultaneas e nunca copia psnKey remoto', () => {
  const ctx = carregar('js/syncmerge.js');
  const b = {ocultos: ['10'], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: 'https://w', prioridade: 'steam'};
  const l = {ocultos: ['10', '20'], destravados: {'30': {'1': 100}}, travados: {}, removidos: {}, banners: {}, psnWorker: 'https://w', psnKey: 'SEGREDO_LOCAL', prioridade: 'steam'};
  const r = {ocultos: ['10'], destravados: {}, travados: {'40': {'2': 1}}, removidos: {'99': 123}, banners: {'50': 'https://b'}, psnWorker: 'https://w', psnKey: 'INVASOR', prioridade: 'psn'};
  const m = ctx.mesclarConqCfg(b, l, r);
  assert.equal(m.ocultos.includes('20'), true);
  assert.equal(m.destravados['30']['1'], 100);
  assert.equal(m.travados['40']['2'], 1);
  assert.equal(m.removidos['99'], 123);
  assert.equal(m.banners['50'], 'https://b');
  assert.equal(m.psnKey, 'SEGREDO_LOCAL');
  assert.equal(m.prioridade, 'psn');
  const mUnhide = ctx.mesclarConqCfg(b, {...b, ocultos: []}, b);
  assert.equal(mUnhide.ocultos.includes('10'), false);
});

teste('CAT-1/CAT-4: fmtNota escapa HTML e urlSegura bloqueia javascript:', () => {
  const ctx = {
    console,
    Intl,
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null},
    localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}}
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8') + '\nthis.__fmtNota = fmtNota; this.__urlSegura = urlSegura;', ctx);
  assert.equal(ctx.__fmtNota(9.5), '9,5');
  assert.equal(ctx.__fmtNota('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(ctx.__urlSegura('javascript:alert(1)'), '');
  assert.equal(ctx.__urlSegura('vbscript:msgbox(1)'), '');
  assert.equal(ctx.__urlSegura('data:text/html,<script>'), '');
  assert.equal(ctx.__urlSegura('https://youtu.be/abc'), 'https://youtu.be/abc');
});

teste('CAT-3: validarItensBackup descarta itens invalidos e chaves perigosas', () => {
  const ctx = carregar('js/concluidas.js');
  const raw = [
    {c: 'jogo', t: 'Hollow Knight', n: 10},
    {c: 'invalida', t: 'Bad'},
    {c: 'livro', t: ''},
    null
  ];
  const protoObj = JSON.parse('{"c":"jogo","t":"Teste","__proto__":{"polluted":1},"n":"oops"}');
  raw.push(protoObj);
  const {validos, descartados} = ctx.validarItensBackup(raw);
  assert.equal(descartados, 3);
  assert.equal(validos.length, 2);
  assert.equal(validos[1].n, null);
  assert.equal(({}).polluted, undefined);
});

teste('diagnostico conta jogos PSN separadamente dos jogos Steam', () => {
  const ctx = {console, TextEncoder, navigator: {onLine: true},
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {length: 0, key: () => null, getItem: () => null},
    esc: s => String(s), ITEMS: [], edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, conquistasSync: {}, conquistasCfg: {psnWorker: 'https://w'},
    conquistasAtivo: () => true,
    conquistasMapa: () => ({
      '1091500': {n: 'CP2077', tot: 10, done: 5},
      'psn:NPWR1': {n: 'Astro', tot: 20, done: 20, psn: 1}
    }),
    pendentesListaConquistas: () => []};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  const d = ctx.coletarDiagnostico();
  assert.equal(d.conquistas.steam, 1);
  assert.equal(d.conquistas.psn, 1);
});

teste('I1: ocultos converge independente da ordem, gravarJSON retorna false na quota e guarda protege edicoes/remoto zerado', () => {
  const cfgA = ctxSync.mesclarConqCfg({}, {ocultos: ['200', '100']}, {ocultos: ['100', '200']});
  const cfgB = ctxSync.mesclarConqCfg({}, {ocultos: ['100', '200']}, {ocultos: ['200', '100']});
  assert.deepEqual([...cfgA.ocultos], ['100', '200']);
  assert.equal(ctxSync.syncIgual(cfgA.ocultos, cfgB.ocultos), true, 'ordem de ocultos deve convergir sem loop');

  let agendou = 0;
  const fakeEl = () => ({textContent: '', classList: {add: () => {}, remove: () => {}}});
  const ctxCore = {
    console, Intl, Date,
    setTimeout: () => 0, clearTimeout: () => {},
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null, getElementById: fakeEl},
    localStorage: {getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {}},
    agendarEnvio: () => { agendou++; }
  };
  ctxCore.window = ctxCore;
  vm.createContext(ctxCore);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctxCore);
  ctxCore.SYNC_KEYS_LIST = [ctxCore.EDICOES_KEY];
  assert.equal(ctxCore.gravarJSON(ctxCore.EDICOES_KEY, {a: {s: 'Jogando'}}), false);
  assert.equal(agendou, 1, 'quota cheia agenda o envio mesmo assim (a nuvem pode ser o unico lugar onde a edicao cabe; a base e que nao avanca sem persistencia)');

  const ctxFb = criarContextoConquistas();
  const base12 = {};
  for (let i = 0; i < 12; i++) base12['k' + i] = {s: 'Jogando'};
  ctxFb.__set({
    syncBase: {edicoes: base12, novos: [{key: 'k0', id: 'k0', c: 'jogo', t: 'J0'}], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: [{key: 'k0', id: 'k0', c: 'jogo', t: 'J0'}],
    edicoes: {} // só edicoes sumiu/corrompeu
  });
  ctxFb.aplicarRemoto({
    escalaNotas: 10,
    edicoes: base12,
    novos: [{key: 'k0', id: 'k0', c: 'jogo', t: 'J0'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  assert.equal(Object.keys(ctxFb.__get('edicoes')).length, 12, 'edicoes vazia nao apaga remoto');

  // Documento remoto totalmente zerado nao apaga biblioteca local >= 10 itens
  const novos12 = Array.from({length: 12}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}));
  ctxFb.__set({
    syncBase: {edicoes: base12, novos: novos12, capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: novos12,
    edicoes: base12
  });
  ctxFb.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}});
  assert.equal(ctxFb.__get('novos').length, 12, 'remoto zerado preserva biblioteca local');
});

teste('I2: conquistas recusam lista zerada/parcial, achsStr lixo, clamp done<=tot, 1-match idiomas e PSN null/duplicado', async () => {
  const ctx = carregar('js/syncmerge.js');
  // Lista zerada sobre resumo-sem-lista (49/54) nao grava achsStr zerada
  const rResumo = ctx.mesclarEntradaConquista(
    {n: 'BG3', tot: 54, done: 49, ult: 100},
    {n: 'BG3', tot: 54, done: 0, ult: 200, achsStr: JSON.stringify([['A','','','',0,0,0],['B','','','',0,0,0]])}
  );
  assert.equal(rResumo.done, 49);
  assert.equal(rResumo.achsStr, undefined);

  // achsStr corrompido nao vence nem quebra e done faz clamp em tot
  const rLixo = ctx.mesclarEntradaConquista(
    {n: 'G', tot: 10, done: 5, ult: 100, achsStr: JSON.stringify([['A','','','',0,1,10]])},
    {n: 'G', tot: 10, done: 999, ult: 200, achsStr: '{lixo'}
  );
  assert.equal(rLixo.done, 10);
  assert.equal(JSON.parse(rLixo.achsStr).length, 1);

  // 1 nome igual (<50%) entre idiomas diferentes nao infla tot
  const aPT = [['Comum','','','',0,1,10], ['PT2','','','',0,1,20], ['PT3','','','',0,0,0], ['PT4','','','',0,0,0]];
  const aEN = [['Comum','','','',0,0,0], ['EN2','','','',0,0,0], ['EN3','','','',0,0,0]];
  const rLang = ctx.mesclarEntradaConquista(
    {n: 'Game', tot: 4, done: 2, ult: 100, achsStr: JSON.stringify(aPT)},
    {n: 'Game', tot: 3, done: 0, ult: 200, achsStr: JSON.stringify(aEN)}
  );
  assert.equal(rLang.tot, 4);
  assert.equal(JSON.parse(rLang.achsStr).length, 4);

  // Overrides com lista parcial sobre resumo nao colapsam done, PSN filtra null e deduplica
  const ctxC = criarContextoConquistas({
    fetch: async url => {
      if (String(url).includes('/titles')) {
        return {ok: true, status: 200, json: async () => ({ok: true, titles: [
          {id: 'NPWR_DUP', name: 'Astro', tot: 44, done: 44, ult: 500, plat: 1},
          {id: 'NPWR_DUP', name: 'Astro', tot: 44, done: 0, ult: 100}
        ]})};
      }
      if (String(url).includes('/trophies')) {
        return {ok: true, status: 200, json: async () => ({ok: true, tot: 2, done: 1, ult: 300, achs: [null, ['Trofeu 1','','','',0,1,300], null]})};
      }
      return {ok: false, status: 404, json: async () => ({ok: false})};
    }
  });
  ctxC.__set({conquistasCfg: {...ctxC.__get('conquistasCfg'), psnWorker: 'https://w.example', removidos: {}, travados: {'9': {'0': 1}}}, idbGravarSteam: async () => {}});
  const ovRes = ctxC.aplicarOverridesJogo('9', {n: 'X', tot: 54, done: 49, achs: [['A','','','',0,1,10], ['B','','','',0,0,0]]});
  assert.equal(ovRes.done, 48, 'override parcial deve ajustar relativamente a done existente');

  await ctxC.sincronizarPSN(true);
  assert.equal(ctxC.__get('conquistasSync')['psn:NPWR_DUP'].done, 44, 'deduplicacao PSN preserva maior progresso');

  const trRes = await ctxC.buscarTrofeusPsnPorId('psn:NPWR_NOVO');
  assert.equal(trRes.ok, true);
  assert.equal(trRes.achs.length, 1, 'null em achs da PSN deve ser filtrado');
});

teste('I3: XSS em g/n bloqueado, schema valida tipos e backup recusa chaves e preserva secoes ausentes', () => {
  const mkEl = (id = '') => ({
    id, value: id === 'n-c' ? 'jogo' : '', style: {}, hidden: false, disabled: false, innerHTML: '', textContent: '',
    addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [], dispatchEvent: () => {}
  });
  const elsById = new Map();
  const getEl = id => { if (!elsById.has(id)) elsById.set(id, mkEl(id)); return elsById.get(id); };
  const ctxM = {
    console, Intl, setTimeout: () => 0, clearTimeout: () => {},
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null, getElementById: getEl},
    localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
    toast: () => {}, atualizarSelects: () => {}, melhorarSelects: () => {}, criarPeekRating: () => {}, inicializarHoldButton: () => {},
    CATS: {jogo:{label:'Jogos', opts:['Na fila']}, audiovisual:{label:'Audiovisual', opts:['Na fila']}, livro:{label:'Leitura', opts:['Na fila']}},
    OPCOES_TIPO: {jogo:['Jogo','DLC']}, atual: () => 'Na fila', grupo: () => 'fila', tipoOf: () => 'Jogo', ehDlc: () => false, capaDe: () => '',
    progPadraoUn: () => 'h', idsConquistaDe: () => [], ehJogoPsn: () => false, idPsnLimpo: x => x,
    gravarFontes: () => {}, montarFontes: () => {}, normalizarFontes: () => {}, gravarJSON: () => {}, lerJSON: (k, d) => d,
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    ITEMS: []
  };
  vm.createContext(ctxM);
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8'), ctxM);
  const host = {innerHTML: '', querySelectorAll: () => [], querySelector: () => null, addEventListener: () => {}};
  ctxM.montarCamposFormulario(host, {key: 'k1', c: 'jogo', t: 'T', g: '1"><img src=x onerror=alert(1)>', n: '9"><svg onload=alert(1)>', tags: [], s: 'Na fila'});
  assert.equal(host.innerHTML.includes('<img src=x'), false, 'campo g deve ser escapado');
  assert.equal(host.innerHTML.includes('<svg onload'), false, 'campo n deve ser escapado');

  const ctxB = carregar('js/concluidas.js');
  ctxB.novos = [{key: 'n1', id: 'n1', c: 'jogo', t: 'Existente'}];
  ctxB.chaves = {igdbId: 'MINHA_CHAVE'};
  ctxB.edicoes = {};
  ctxB.capas = {n1: {u: 'https://capa-atual'}};
  ctxB.colecoes = [];
  ctxB.perfil = {};
  ctxB.configFontes = {ordem: [], on: {}};
  ctxB.conquistasSync = {};
  ctxB.conquistasCfg = {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'};
  ctxB.migrarNotasObjeto = () => false;
  ctxB.normalizarFontes = () => {};
  ctxB.normalizarConqCfg = x => x;
  ctxB.gravarEdicoes = () => {};
  ctxB.gravarFontes = () => {};
  ctxB.gravarJSON = () => true;
  ctxB.KEYS_KEY = 'k'; ctxB.NOVOS_KEY = 'nv'; ctxB.CAPAS_KEY = 'cp'; ctxB.COLECOES_KEY = 'cl'; ctxB.PERFIL_KEY = 'pf'; ctxB.CONQUISTAS_KEY = 'cq'; ctxB.CONQ_CFG_KEY = 'cc';

  const res = ctxB.aplicarDadosBackup({
    versao: 2,
    escalaNotas: 10,
    exportadoEm: '2026-12-01T12:00:00Z',
    edicoes: {n1: {g: 'abc<script>', video: 'javascript:alert(1)', n: 9}},
    chaves: {proxyIgdb: 'https://malicioso.example', igdbId: 'OUTRO'}
  }, {confirmar: () => true, agoraMs: 1800000000000});
  assert.equal(res.chavesIgnoradas, true);
  assert.equal(ctxB.chaves.igdbId, 'MINHA_CHAVE', 'backup nao pode sobrescrever chaves locais');
  assert.equal(ctxB.novos.length, 1, 'ausencia de novos no backup preserva novos locais');
  assert.equal(ctxB.edicoes.n1.g, null, 'g invalido vira null');
  assert.equal(ctxB.edicoes.n1.video, null, 'video com javascript: vira null');
});

teste('I4: truncamento de carimbo futuro e preservacao de carimbo unchanged (SYNC-8)', () => {
  const agora = 1_765_000_000_000;
  const futuro30d = agora + 30 * 86400 * 1000;
  const b = base();
  const l = base(); l.edicoes.m1.n = 8;
  const r = base(); r.edicoes.m1.n = 10;
  const res = ctxSync.syncMesclar(b, l, r, {'edicoes|m1|n': agora + 5000}, {'edicoes|m1|n': futuro30d}, agora);
  assert.ok(res.carimbos['edicoes|m1|n'] <= agora + 10 * 60 * 1000, 'carimbo futuro deve ser truncado');

  // SYNC-8: editar outro campo nao pode recarimbar campo ja sujo que nao mudou
  const b2 = base();
  const ant = base(); ant.edicoes.m1.n = 8;
  const car0 = ctxSync.syncCarimbar(b2, ant, 1000, {});
  const dep = base(); dep.edicoes.m1.n = 8; dep.edicoes.m1.k = '2026-12-10';
  const car1 = ctxSync.syncCarimbar(b2, dep, 5000, car0, ant);
  assert.equal(car1['edicoes|m1|n'], 1000, 'campo n unchanged mantem carimbo original');
  assert.equal(car1['edicoes|m1|k'], 5000, 'campo k alterado ganha novo carimbo');
});

teste('I5/I6: indice de DLCs O(1), memoizacao de conquistas, negativo de capa so sem erro e csel tabindex=-1', async () => {
  const ctxC = {
    console, Intl,
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null, querySelectorAll: () => [], createElement: tag => {
      const attrs = {}, children = [];
      return {tag, className: '', innerHTML: '', dataset: {}, attributes: attrs, style: {}, classList: {contains: () => false, add: () => {}, remove: () => {}, toggle: () => {}}, setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => attrs[k] || null, appendChild: c => children.push(c), querySelector: s => s === '.csel-trigger' ? {disabled: false, setAttribute: () => {}} : (s === '.csel-label' ? {innerHTML: ''} : (s === '.csel-list' ? {innerHTML: ''} : null)), parentNode: {insertBefore: () => {}}};
    }},
    localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}}
  };
  ctxC.window = ctxC;
  vm.createContext(ctxC);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8') + '\nthis.__dlcsDe = dlcsDe; this.__sincronizarSelect = sincronizarSelect; this.__setItems = v => { ITEMS = v; };', ctxC);
  ctxC.__setItems([
    {key: 'j1', c: 'jogo', t: 'Base'},
    {key: 'd1', c: 'jogo', tipo: 'DLC', t: 'DLC 1', base: 'j1'}
  ]);
  assert.equal(ctxC.__dlcsDe('j1').length, 1);

  const listEl = {innerHTML: ''};
  const selFake = {
    options: [{textContent: 'A', dataset: {}}, {textContent: 'B', dataset: {}}],
    selectedIndex: 0,
    disabled: false,
    classList: {contains: () => false, add: () => {}},
    getAttribute: () => null,
    closest: () => null,
    parentNode: {insertBefore: () => {}},
    parentElement: {
      classList: {contains: c => c === 'csel', remove: () => {}},
      querySelector: s => s === '.csel-trigger' ? {disabled: false, setAttribute: () => {}} : (s === '.csel-label' ? {innerHTML: ''} : listEl)
    }
  };
  ctxC.__sincronizarSelect(selFake);
  assert.ok(listEl.innerHTML.includes('tabindex="-1"'), 'opcoes fechadas do csel devem sair do Tab');

  // buscarCapasPendentes nao grava null quando rede/API falha
  const statusEl = {textContent: ''};
  const btnEl = {disabled: false};
  const ctxMid = {
    console, Intl, setTimeout, clearTimeout, AbortController,
    navigator: {onLine: true},
    document: {getElementById: id => id === 'buscarCapas' ? btnEl : (id === 'kstatus' ? statusEl : null), querySelector: () => null},
    localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
    lerJSON: (k, d) => d, gravarJSON: () => true, render: () => {}, notificar: () => {},
    normBusca: s => String(s || '').toLowerCase(),
    tipoOf: () => 'Livro',
    fetch: async () => { throw new Error('Network down'); },
    ITEMS: [{key: 'liv1', c: 'livro', tipo: 'Livro', t: 'Duna'}],
    KEYS_KEY: 'k', CAPAS_KEY: 'cp', FUNDOS_KEY: 'fd'
  };
  vm.createContext(ctxMid);
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8') + '\nthis.__capas = () => capas;', ctxMid);
  await ctxMid.buscarCapasPendentes();
  assert.equal(ctxMid.__capas()['liv1'], undefined, 'falha de rede nao pode marcar capa como null definitivo');

  const ctxCq = criarContextoConquistas();
  ctxCq.__set({conquistasSync: {'10': {n: 'G', tot: 2, done: 1, ult: 100}}});
  const m1 = ctxCq.conquistasMapaRaw();
  const m2 = ctxCq.conquistasMapaRaw();
  assert.equal(m1, m2, 'conquistasMapaRaw deve retornar mesma instancia memoizada');
  ctxCq.invalidarCacheConquistas();
  const m3 = ctxCq.conquistasMapaRaw();
  assert.notEqual(m1, m3, 'invalidarCacheConquistas renova cache');
});

/* ---------- PACOTE DE INVARIANTES (INV-1 a INV-5) ---------- */
teste('INV-1: guarda de encolhimento universal protege conquistasCfg e queda drastica em qualquer secao', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const cfgCheia = {
    ocultos: ['10', '20'],
    destravados: {'100': {'0': 1000, '1': 1001}},
    travados: {'200': {'2': 1}},
    removidos: {'300': 500},
    banners: {'100': 'https://b.example/x.jpg'},
    psnWorker: '', psnKey: '', prioridade: 'steam'
  };
  const cfgVazia = {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'};

  // (a) conquistasCfg local corrompida/zerada NAO pode apagar marcas remotas na base
  ctx.__set({
    syncBase: {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncBaseConqCfg: structuredClone(cfgCheia),
    conquistasCfg: structuredClone(cfgVazia),
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}],
    edicoes: {m1: {s: 'Jogando'}},
    syncConflitos: [],
    syncUltimoErro: ''
  });
  ctx.aplicarRemoto({
    escalaNotas: 10,
    edicoes: {m1: {s: 'Jogando'}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: structuredClone(cfgCheia)
  });
  const aposLocalZero = ctx.__get('conquistasCfg');
  assert.deepEqual([...aposLocalZero.ocultos], ['10', '20'], 'ocultos devem sobreviver a cfg local zerada');
  assert.equal(aposLocalZero.destravados['100']?.['0'], 1000, 'destravados devem sobreviver');
  assert.equal(aposLocalZero.travados['200']?.['2'], 1, 'travados devem sobreviver');
  assert.equal(aposLocalZero.removidos['300'], 500, 'removidos devem sobreviver');
  assert.equal(aposLocalZero.banners['100'], 'https://b.example/x.jpg', 'banners devem sobreviver');
  assert.ok(ctx.__get('syncConflitos').length >= 1, 'encolhimento de conquistasCfg deve registrar conflito');
  assert.ok(ctx.__get('syncUltimoErro').length > 0, 'encolhimento de conquistasCfg deve registrar aviso');

  // (b) conquistasCfg remota zerada NAO pode apagar marcas locais
  ctx.__set({
    syncBaseConqCfg: structuredClone(cfgCheia),
    conquistasCfg: structuredClone(cfgCheia),
    syncConflitos: [],
    syncUltimoErro: ''
  });
  ctx.aplicarRemoto({
    escalaNotas: 10,
    edicoes: {m1: {s: 'Jogando'}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: structuredClone(cfgVazia)
  });
  const aposRemZero = ctx.__get('conquistasCfg');
  assert.equal(aposRemZero.destravados['100']?.['0'], 1000, 'remoto zerado nao pode apagar destravados locais');
  assert.equal(aposRemZero.travados['200']?.['2'], 1, 'remoto zerado nao pode apagar travados locais');
  assert.ok(ctx.__get('syncConflitos').length >= 1, 'remoto zerado em cfg deve registrar conflito');

  // (c) Queda drastica parcial (edicoes 12 -> 1 sem carimbos de exclusao) bloqueia propagacao
  const ed12 = {};
  const novos12 = [];
  for (let i = 0; i < 12; i++) {
    const k = 'k' + i;
    ed12[k] = {s: 'Jogando', n: 9};
    novos12.push({key: k, id: k, c: 'jogo', t: 'J' + i});
  }
  ctx.__set({
    syncBase: {edicoes: structuredClone(ed12), novos: structuredClone(novos12), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncBaseConqCfg: structuredClone(cfgVazia),
    conquistasCfg: structuredClone(cfgVazia),
    novos: structuredClone(novos12),
    edicoes: {k0: {s: 'Jogando', n: 9}}, // queda de 12 -> 1 sem carimbo local
    syncCarimbos: {},
    syncConflitos: [],
    syncUltimoErro: ''
  });
  ctx.aplicarRemoto({
    escalaNotas: 10,
    edicoes: structuredClone(ed12),
    novos: structuredClone(novos12),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  assert.equal(Object.keys(ctx.__get('edicoes')).length, 12, 'queda drastica 12->1 em edicoes deve ser protegida');
  assert.ok(ctx.__get('syncConflitos').length >= 1, 'queda drastica em edicoes deve registrar conflito');
});

teste('INV-2: persistencia antes da base impede reversao em quota cheia e mantem aviso no Diagnostico', async () => {
  const store = new Map();
  let bloquearEdicoes = false;
  const dotEl = {dataset: {state: 'off'}};
  const btnEl = {title: '', setAttribute: () => {}};
  const toastEl = {textContent: '', classList: {add: () => {}, remove: () => {}}};
  const lsMock = {
    get length(){ return store.size; },
    key: idx => [...store.keys()][idx] || null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (bloquearEdicoes && k === 'hub-midias-edicoes-v1') throw new Error('QuotaExceededError');
      store.set(k, String(v));
    },
    removeItem: k => { store.delete(k); }
  };
  const ctx = {
    console, Intl, TextEncoder, Date, AbortController, setTimeout, clearTimeout,
    navigator: {onLine: true},
    document: {
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}},
      querySelector: () => null,
      getElementById: id => id === 'syncDot' ? dotEl : (id === 'abrirConfig' ? btnEl : (id === 'toast' ? toastEl : null)),
      addEventListener: () => {}
    },
    localStorage: lsMock,
    getComputedStyle: () => ({getPropertyValue: () => '#7ab8a3'}),
    normalizarFontes: () => {}, gravarFontes: () => true, montarFontes: () => {},
    CAPAS_KEY: 'hub-midias-capas-v1', FONTES_KEY: 'hub-midias-fontes-v1', capas: {},
    tituloHubAtual: () => 'Hub', render: () => {}, modalAberto: () => false, modalKey: null,
    configFontes: {}, conquistasAtivo: () => false, pendentesListaConquistas: () => [], conquistasMapa: () => ({}),
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/syncmerge.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/firebase.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/conquistas.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);

  const baseInicial = {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const setCalls = [];
  const fakeDocRef = {set: async dados => { validarFirestoreFake(dados); setCalls.push(dados); }};
  ctx.eval?.('');
  vm.runInContext(`
    fbDocRef = __tmpDocRef;
    fbDocPronto = true;
    fbUidAtual = 'u1';
    edicoes = {m1: {s: 'Jogando'}};
    novos = [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}];
    syncBase = JSON.parse(__tmpBaseStr);
  `, Object.assign(ctx, {__tmpDocRef: fakeDocRef, __tmpBaseStr: JSON.stringify(baseInicial)}));

  // LocalStorage cheio somente ao gravar edicoes, mas permite gravar syncBase!
  bloquearEdicoes = true;
  vm.runInContext(`edicoes.m1 = {s: 'Zerado', n: 10};`, ctx);
  const okGrav = ctx.gravarJSON('hub-midias-edicoes-v1', vm.runInContext('edicoes', ctx));
  assert.equal(okGrav, false);

  // Tenta enviar mesmo assim (ex: via visibilidade/timer): enviarAgora nao pode consolidar syncBase nem marcar ok
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 20));
  const baseApos = JSON.parse(store.get('hub-sync-base-v1') || JSON.stringify(vm.runInContext('syncBase', ctx)));
  assert.notEqual(baseApos?.edicoes?.m1?.s, 'Zerado', 'syncBase nao pode avancar quando edicoes falhou ao persistir');
  assert.notEqual(dotEl.dataset.state, 'ok', 'syncDot nao pode ficar verde com falha de persistencia local');
  const diag = ctx.coletarDiagnostico();
  assert.ok(diag.avisos.some(a => /cheio|persist|armazenamento/i.test(a)), 'Diagnostico deve manter erro de persistencia visivel');
});

teste('INV-3: schema unico bloqueia toString em fontes.ordem, usa exportado real do montarBackup e preserva travados/removidos em aparelho novo', () => {
  // (a) fontes.ordem contendo 'toString'/'constructor' nao pode quebrar montarFontes nem sobreviver em normalizarFontes / aplicarRemoto
  const fontListEl = {innerHTML: ''};
  const ctxM = {
    console, Intl, setTimeout: () => 0, clearTimeout: () => {},
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null, getElementById: id => id === 'fontes' ? fontListEl : null},
    localStorage: {getItem: k => k === 'hub-midias-fontes-v1' ? JSON.stringify({ordem: ['toString', 'constructor', 'tmdb'], on: {toString: true, tmdb: true}}) : null, setItem: () => {}, removeItem: () => {}},
    lerJSON: (k, d) => k === 'hub-midias-fontes-v1' ? {ordem: ['toString', 'constructor', 'tmdb'], on: {toString: true, tmdb: true}} : d,
    gravarJSON: () => true, toast: () => {}, tipoOf: () => 'Jogo', normBusca: s => String(s || '').toLowerCase(),
    esc: s => String(s ?? ''), ITEMS: []
  };
  vm.createContext(ctxM);
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8'), ctxM);
  ctxM.montarFontes();
  const cf = vm.runInContext('configFontes', ctxM);
  assert.equal(cf.ordem.includes('toString'), false, 'toString deve ser filtrado de configFontes.ordem');
  assert.equal(cf.ordem.includes('constructor'), false, 'constructor deve ser filtrado de configFontes.ordem');

  const ctxSyncFb = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctxSyncFb);
  ctxSyncFb.__set({configFontes: {ordem: ['tmdb'], on: {tmdb: true}}});
  ctxSyncFb.aplicarRemoto({
    escalaNotas: 10,
    edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {},
    fontes: {ordem: ['toString', 'valueOf', 'omdb'], on: {toString: true, omdb: false}}
  });
  const cfRem = ctxSyncFb.__get('configFontes');
  assert.equal(cfRem.ordem.includes('toString'), false, 'sync aplicarRemoto deve filtrar toString de fontes.ordem');
  assert.equal(cfRem.ordem.includes('valueOf'), false, 'sync aplicarRemoto deve filtrar valueOf de fontes.ordem');

  // (b) exportado gerado por montarBackup() deve ser lido corretamente na importacao
  const ctxB = carregar('js/concluidas.js');
  ctxB.novos = []; ctxB.edicoes = {}; ctxB.capas = {}; ctxB.colecoes = []; ctxB.perfil = {};
  ctxB.chaves = {}; ctxB.configFontes = {ordem: [], on: {}};
  ctxB.conquistasSync = {};
  ctxB.conquistasCfg = {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'};
  ctxB.migrarNotasObjeto = () => false;
  ctxB.normalizarFontes = () => {};
  ctxB.normalizarConqCfg = x => ({ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam', ...(x || {})});
  ctxB.gravarEdicoes = () => {}; ctxB.gravarFontes = () => {}; ctxB.gravarJSON = () => true;
  ctxB.sanitizarConquistasParaSync = x => x;
  ctxB.KEYS_KEY = 'k'; ctxB.NOVOS_KEY = 'nv'; ctxB.CAPAS_KEY = 'cp'; ctxB.COLECOES_KEY = 'cl'; ctxB.PERFIL_KEY = 'pf'; ctxB.CONQUISTAS_KEY = 'cq'; ctxB.CONQ_CFG_KEY = 'cc';

  const backupReal = ctxB.montarBackup({
    edicoes: {m1: {s: 'Zerado', n: 9}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}],
    capas: {}, fontes: {}, perfil: {}, colecoes: [],
    conquistas: {'100': {n: 'Hades', tot: 2, done: 1, ult: 100}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {'100': {'0': 1}}, removidos: {'999': 12345}, banners: {}, psnWorker: '', prioridade: 'steam'}
  });
  assert.ok(typeof backupReal.exportado === 'string' && !('exportadoEm' in backupReal), 'montarBackup produz exportado');
  backupReal.exportado = '2026-11-01T12:00:00.000Z';
  const agoraMs = Date.parse('2026-12-14T12:00:00.000Z');
  const resImp = ctxB.aplicarDadosBackup(backupReal, {confirmar: () => true, agoraMs});
  assert.equal(resImp.tsBackup, Date.parse('2026-11-01T12:00:00.000Z'), 'import deve usar a data real exportado do backup');

  // (c) aparelho novo (conquistasSync inicialmente vazio) preserva travados e removidos do backup
  assert.equal(ctxB.conquistasCfg.travados['100']?.['0'], 1, 'travados do backup devem sobreviver em aparelho novo');
  assert.equal(ctxB.conquistasCfg.removidos['999'], 12345, 'removidos do backup devem sobreviver em aparelho novo');
});

teste('INV-4: psnKey vinculada a origem confirmada nao vaza em troca de Worker via sync nem para http puro', () => {
  const ctx = criarContextoConquistas({
    confirm: () => false,
    ls: {'hub-psn-key-v1': 'SEGREDO_REAL', 'hub-psn-key-origin-v1': 'https://meu-worker.workers.dev'}
  });
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const baseCfg = {
    ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {},
    psnWorker: 'https://meu-worker.workers.dev', psnKey: 'SEGREDO_REAL', prioridade: 'steam'
  };
  ctx.__set({
    conquistasCfg: structuredClone(baseCfg),
    syncBaseConqCfg: {...baseCfg, psnKey: undefined}
  });

  // 1) Sync remoto tentando trocar para http:// puro deve ser recusado
  ctx.aplicarRemoto({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: {...baseCfg, psnKey: undefined, psnWorker: 'http://evil.example'}
  });
  assert.equal(ctx.__get('conquistasCfg').psnWorker, 'https://meu-worker.workers.dev', 'sync nao pode aceitar worker http puro');
  assert.deepEqual({...ctx.headersPsnWorker('http://evil.example')}, {}, 'headersPsnWorker nao envia chave para origem diferente/http');

  // 2) Sync remoto tentando trocar para outro https:// sem confirmacao mantem o Worker local e nao vaza psnKey
  ctx.aplicarRemoto({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: {...baseCfg, psnKey: undefined, psnWorker: 'https://atacante.workers.dev'}
  });
  assert.equal(ctx.__get('conquistasCfg').psnWorker, 'https://meu-worker.workers.dev', 'sem confirmacao nao troca Worker via sync');
  assert.deepEqual({...ctx.headersPsnWorker('https://atacante.workers.dev')}, {}, 'nunca envia X-Hub-Key para outro Worker');

  // 3) Mesmo com Worker trocado para outro endereco apos confirmacao, psnKey antiga e limpa e nao vai no header
  ctx.__set({confirm: () => true});
  ctx.aplicarRemoto({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: {...baseCfg, psnKey: undefined, psnWorker: 'https://novo-worker.workers.dev'}
  });
  assert.equal(ctx.__get('conquistasCfg').psnWorker, 'https://novo-worker.workers.dev');
  assert.equal(ctx.__get('conquistasCfg').psnKey, '', 'psnKey anterior deve ser limpa ao aceitar outro Worker');
  assert.deepEqual({...ctx.headersPsnWorker('https://novo-worker.workers.dev')}, {}, 'X-Hub-Key nao pode ser enviada sem confirmacao da nova chave na origem');
});

teste('INV-5: conquistas so unem subconjunto real (50% PT/EN nao infla), contador a frente nao esconde lista boa nem trava pasta Steam, e api_name une idiomas', async () => {
  const ctxSyncM = carregar('js/syncmerge.js');

  // (a) 49/54 PT + 0/54 EN com 50% dos nomes iguais (27/54) NAO pode inflar para 81
  const pt54 = Array.from({length: 54}, (_, i) => [i < 27 ? `Shared_${i}` : `PT_Only_${i}`, '', '', '', 0, i < 49 ? 1 : 0, i < 49 ? 100 : 0]);
  const en54 = Array.from({length: 54}, (_, i) => [i < 27 ? `Shared_${i}` : `EN_Only_${i}`, '', '', '', 0, 0, 0]);
  const mLang = ctxSyncM.mesclarEntradaConquista(
    {n: 'BG3', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(pt54)},
    {n: 'BG3', tot: 54, done: 0, ult: 200, achsStr: JSON.stringify(en54)}
  );
  assert.equal(mLang.tot, 54, '50% match entre idiomas diferentes nao pode inflar tot para 81');
  assert.equal(JSON.parse(mLang.achsStr).length, 54);

  const ctxCq = criarContextoConquistas();
  ctxCq.__set({
    conquistasSync: {'555': {n: 'BG3', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(pt54)}},
    steamLocal: {'555': {n: 'BG3', tot: 54, done: 0, ult: 200, achs: en54}}
  });
  const rawLang = ctxCq.conquistasMapaRaw()['555'];
  assert.equal(rawLang.tot, 54, 'conquistasMapaRaw tambem nao pode inflar 54+54 com 50% match');
  assert.equal(rawLang.achs.length, 54);

  // (b) Contador a frente da lista (resumo 50/54 vs lista boa 49/54) NAO esconde a lista boa
  const mAdiante = ctxSyncM.mesclarEntradaConquista(
    {n: 'BG3', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(pt54)},
    {n: 'BG3', tot: 54, done: 50, ult: 200}
  );
  assert.equal(mAdiante.done, 50);
  assert.ok(typeof mAdiante.achsStr === 'string' && JSON.parse(mAdiante.achsStr).length === 54, 'contador a frente nao pode apagar a lista boa em mesclarEntradaConquista');

  ctxCq.__set({
    conquistasSync: {'556': {n: 'BG3', tot: 54, done: 50, ult: 200}},
    steamLocal: {'556': {n: 'BG3', tot: 54, done: 49, ult: 100, achs: pt54}}
  });
  const rawAdiante = ctxCq.conquistasMapaRaw()['556'];
  assert.equal(rawAdiante.done, 50);
  assert.ok(Array.isArray(rawAdiante.achs) && rawAdiante.achs.length === 54, 'contador a frente nao pode esconder lista boa em conquistasMapaRaw');

  // Pasta Steam com arquivo de usuario deve atualizar steamLocal mesmo quando resumo esta a frente (done 50 > 1 na pasta)
  const encBVDF = obj => {
    const chunks = [];
    const pushStr = s => { chunks.push(Buffer.from(String(s), 'utf8'), Buffer.from([0])); };
    const walk = o => {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v === 'object') {
          chunks.push(Buffer.from([0])); pushStr(k); walk(v);
        } else if (typeof v === 'number') {
          chunks.push(Buffer.from([2])); pushStr(k);
          const b = Buffer.alloc(4); b.writeInt32LE(v, 0); chunks.push(b);
        } else {
          chunks.push(Buffer.from([1])); pushStr(k); pushStr(v);
        }
      }
      chunks.push(Buffer.from([8]));
    };
    walk(obj);
    return Buffer.concat(chunks);
  };
  const schemaBuf = encBVDF({'557': {gamename: 'Jogo Pasta', stats: {st1: {type: 4, bits: {'0': {name: 'ACH_0', display: {name: {english: 'First'}, desc: {english: 'D'}}}, '1': {name: 'ACH_1', display: {name: {english: 'Second'}, desc: {english: 'D2'}}}}}}}});
  const userBuf = encBVDF({cache: {st1: {data: 1, AchievementTimes: {'0': 1700000000}}}});
  ctxCq.__set({
    idbGravarSteam: async () => {},
    conquistasSync: {'557': {n: 'Jogo Pasta', tot: 2, done: 2, ult: 2000}},
    steamLocal: {}
  });
  await ctxCq.processarArquivosSteam([
    {name: 'UserGameStatsSchema_557.bin', lastModified: 1000, arrayBuffer: async () => schemaBuf.buffer.slice(schemaBuf.byteOffset, schemaBuf.byteOffset + schemaBuf.byteLength)},
    {name: 'UserGameStats_1_557.bin', lastModified: 2000, arrayBuffer: async () => userBuf.buffer.slice(userBuf.byteOffset, userBuf.byteOffset + userBuf.byteLength)}
  ], true);
  const pastaAtualizada = ctxCq.__get('steamLocal')['557'];
  assert.ok(pastaAtualizada && Array.isArray(pastaAtualizada.achs) && pastaAtualizada.achs.length === 2, 'pasta Steam com desbloqueios deve atualizar steamLocal mesmo com resumo a frente');

  // (c) api_name estavel une PT 54 e EN+DLC 60 mesmo com todos os nomes traduzidos diferentes
  const ssrHtml = `<script id="valve-ssr-data">${JSON.stringify({renderContext: {queryData: JSON.stringify({queries: [
    {queryKey: ['default_info'], state: {data: {name: 'BG3'}}},
    {queryKey: ['schema_v2'], state: {data: {groups: [{achievements: [{api_name: 'ACT1_START', name: 'Começo', description: 'D'}]}]}}}
  ]})}})}</script>`;
  const parsedSsr = ctxCq.extrairConquistasDeHTMLSteam(ssrHtml, '888', 'BG3');
  assert.equal(parsedSsr.achs[0][8], 'ACT1_START', 'extrairConquistasDeHTMLSteam deve preservar api_name em a[8]');

  const ptApi = Array.from({length: 54}, (_, i) => [`NomePT_${i}`, '', '', '', 0, i < 49 ? 1 : 0, i < 49 ? 100 : 0, '', `API_${i}`]);
  const enDlcApi = Array.from({length: 60}, (_, i) => [`TitleEN_${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]);
  const mApi = ctxSyncM.mesclarEntradaConquista(
    {n: 'BG3', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(ptApi)},
    {n: 'BG3', tot: 60, done: 0, ult: 200, achsStr: JSON.stringify(enDlcApi)}
  );
  assert.equal(mApi.tot, 60, 'com api_name deve unir PT 54 + EN+DLC 60 para 60 sem duplicar');
  assert.equal(mApi.done, 49);
  assert.equal(JSON.parse(mApi.achsStr).filter(a => a[5]).length, 49, 'todos os 49 desbloqueios devem casar por api_name');
});

/* ---------- 5 FUROS CRITICOS (CRIT-1 a CRIT-5) ---------- */
teste('CRIT-1: carimbo cunhado pela corrupcao + carimbo historico nao furam guarda de encolhimento', async () => {
  const ctx = criarContextoConquistas({
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
  });
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const baseEd = {};
  const baseNovos = [];
  const histCar = {};
  for (let i = 0; i < 12; i++) {
    const k = 'k' + i;
    baseEd[k] = {s: 'Jogando', n: 8};
    baseNovos.push({key: k, id: k, c: 'jogo', t: 'Jogo ' + i});
    histCar[`edicoes|${k}|s`] = 1000;
  }

  // (a) edicoes local evictada + 1 edicao offline + registrarCarimbosLocais + carimbos historicos
  ctx.__set({
    syncBase: {edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncUltimoLocal: {edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    edicoes: {k0: {s: 'Zerado'}}, // corrompeu/evictou k1..k11 e editou k0 offline
    novos: structuredClone(baseNovos),
    syncCarimbos: structuredClone(histCar),
    syncConflitos: [],
    syncUltimoErro: ''
  });
  ctx.registrarCarimbosLocais();
  ctx.aplicarRemoto({
    escalaNotas: 10,
    edicoes: structuredClone(baseEd),
    novos: structuredClone(baseNovos),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  const edF = ctx.__get('edicoes');
  assert.equal(Object.keys(edF).length, 12, 'edicoes evictada com 1 edicao offline e carimbos historicos deve ser protegida');
  assert.equal(edF.k0.s, 'Zerado', 'edicao legitima em k0 deve sobreviver');
  assert.ok(ctx.__get('syncConflitos').length >= 1, 'encolhimento de edicoes deve registrar conflito');

  // (b) novos evictado [] + 1 edicao offline + registrarCarimbosLocais NAO pode cunhar tombstones falsos nem liberar enviarAgora
  let setCalls = 0;
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); setCalls++; }},
    fbDocPronto: true,
    fbUidAtual: 'u1',
    syncBase: {edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncUltimoLocal: {edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: [],
    edicoes: {...structuredClone(baseEd), k0: {s: 'Zerado', n: 10}},
    syncCarimbos: structuredClone(histCar),
    syncConflitos: [],
    syncUltimoErro: ''
  });
  ctx.registrarCarimbosLocais();
  const carApos = ctx.__get('syncCarimbos');
  const tombFalsos = Object.keys(carApos).filter(k => k.startsWith('novos|') && k.endsWith('|__excluido')).length;
  assert.equal(tombFalsos, 0, 'registrarCarimbosLocais nao pode cunhar tombstones em queda por corrupcao');
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(setCalls, 0, 'enviarAgora deve bloquear envio de novos zerado por corrupcao');
});

teste('CRIT-2: conquistas so anexam em subconjunto real (api_name e >=90%) e transferem desbloqueios casados sem perder acumulativo', () => {
  const ctxS = carregar('js/syncmerge.js');
  const ctxC = criarContextoConquistas();

  // (a) api_name: 54 PT vs 54 EN com APENAS 1 api_name em comum (API_49 desbloqueada no lado EN)
  const ptApi = Array.from({length: 54}, (_, i) => [`PT_${i}`, '', '', '', 0, i < 49 ? 1 : 0, i < 49 ? 100 : 0, '', `API_${i}`]);
  const enOver1 = [
    ['EN_Overlap', '', '', '', 0, 1, 250, '', 'API_49'],
    ...Array.from({length: 53}, (_, i) => [`EN_${i}`, '', '', '', 0, 0, 0, '', `OTHER_${i}`])
  ];
  const resApi = ctxS.mesclarEntradaConquista(
    {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(ptApi)},
    {n: 'Jogo', tot: 54, done: 1, ult: 250, achsStr: JSON.stringify(enOver1)}
  );
  const listaApi = JSON.parse(resApi.achsStr);
  assert.equal(resApi.tot, 54, '1 api_name em comum nao pode anexar outros 53 e inflar tot para 107');
  assert.equal(listaApi.length, 54);
  assert.equal(listaApi.filter(a => a[5]).length, 50, 'desbloqueio casado (API_49) precisa ser transferido acumulativamente');
  assert.equal(resApi.done, 50);

  // (b) Nomes: 54 itens × 54 itens com 49 iguais (90.7%) e 5 renomeados + 1 desbloqueio casado no 2o lado
  const lNomes = Array.from({length: 54}, (_, i) => [`Nome_${i}`, '', '', '', 0, i < 48 ? 1 : 0, i < 48 ? 100 : 0]);
  const rNomes = Array.from({length: 54}, (_, i) => [i < 49 ? `Nome_${i}` : `NovoNome_${i}`, '', '', '', 0, i === 48 ? 1 : 0, i === 48 ? 300 : 0]);
  const resNome = ctxS.mesclarEntradaConquista(
    {n: 'Jogo2', tot: 54, done: 48, ult: 100, achsStr: JSON.stringify(lNomes)},
    {n: 'Jogo2', tot: 54, done: 1, ult: 300, achsStr: JSON.stringify(rNomes)}
  );
  const listaNome = JSON.parse(resNome.achsStr);
  assert.equal(resNome.tot, 54, '90.7% de match com 5 renomeadas nao pode inflar para 59');
  assert.equal(listaNome.length, 54);
  assert.equal(listaNome.filter(a => a[5]).length, 49, 'desbloqueio em Nome_48 deve ser transferido acumulativamente');

  ctxC.__set({
    conquistasSync: {'10': {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(ptApi)}},
    steamLocal: {'10': {n: 'Jogo', tot: 54, done: 1, ult: 250, achs: enOver1}}
  });
  const rawC = ctxC.conquistasMapaRaw()['10'];
  assert.equal(rawC.tot, 54, 'conquistasMapaRaw nao pode inflar com 1 api_name em comum');
  assert.equal(rawC.achs.filter(a => a[5]).length, 50, 'conquistasMapaRaw deve transferir desbloqueio casado');
});

teste('CRIT-3: base toString/constructor em migrarIdsDados e syncClone(undefined) nao derrubam aplicarRemoto', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);

  assert.equal(ctx.syncClone(undefined), undefined, 'syncClone(undefined) nao pode lancar SyntaxError');

  assert.doesNotThrow(() => {
    ctx.aplicarRemoto({
      escalaNotas: 10,
      novos: [
        {key: 'd1', id: 'd1', c: 'jogo', t: 'DLC 1', tipo: 'DLC', base: 'toString'},
        {key: 'd2', id: 'd2', c: 'jogo', t: 'DLC 2', tipo: 'DLC', base: 'constructor'}
      ],
      edicoes: {d1: {s: 'Jogando', base: 'toString'}, d2: {s: 'Na fila', base: 'valueOf'}},
      capas: {}, colecoes: [], perfil: {}, fontes: {}
    });
  }, 'DLC com base toString/constructor nao pode matar aplicarRemoto');
  const nv = ctx.__get('novos');
  assert.equal(nv.length, 2);
  assert.equal(nv[0].base, 'toString');
});

teste('CRIT-4: psnKey e SGDB so vao para origem exata confirmada (sync/backup/http/subdominio/porta bloqueados)', async () => {
  const headersVistos = [];
  const fetchFake = async (url, opts = {}) => {
    headersVistos.push({url: String(url), headers: {...(opts.headers || {})}});
    return {ok: true, status: 200, json: async () => ({ok: true, heroes: [], grids: []})};
  };

  // (a) Ambiente completo com Worker NAO confirmado + chave SGDB + psnKey
  const ctx = criarContextoConquistas({
    fetch: fetchFake,
    confirm: () => false,
    addEventListener: () => {},
    tipoOf: () => 'Jogo', ehDlc: () => false, ehMangaTipo: () => false, capaDe: () => '', melhorarUrlCapa: x => x,
    salvarVista: () => {}, atualizarBadges: () => {}, atualizarContagens: () => {},
    document: {getElementById: id => id === 'grid' ? {addEventListener: () => {}, querySelector: () => null, innerHTML: ''} : (id === 'fontes' ? {innerHTML: ''} : null), addEventListener: () => {}}
  });
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  ctx.URLSearchParams = URLSearchParams;
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/catalogo.js'), 'utf8'), ctx);
  ctx.render = () => {};
  ctx.__set({chaves: {sgdb: 'SGDB_SEGREDO'}});

  // Worker definido sem origem confirmada (ex: veio sem passar por definicao explicita)
  ctx.__set({
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: 'https://evil.workers.dev', psnKey: 'PSN_SEGREDO', prioridade: 'steam'}
  });
  await ctx.buscarOpcoesFundo({key: 'j1', c: 'jogo', t: 'Hades'});
  await ctx.buscarOpcoesCapa({key: 'j1', c: 'jogo', t: 'Hades'});
  const sgdbCallsSemConf = headersVistos.filter(h => h.url.includes('/sgdb/') || h.headers['X-SGDB-Key'] || h.headers['X-Hub-Key']);
  assert.equal(sgdbCallsSemConf.length, 0, 'sem origem confirmada nenhuma chave (SGDB ou psnKey) pode ser enviada');

  // (b) Origem confirmada exata bloqueia http, subdominio parecido e porta diferente
  ctx.definirOrigemConfirmadaWorker('https://meu.workers.dev');
  assert.equal(ctx.headersPsnWorker('https://meu.workers.dev')['X-Hub-Key'], 'PSN_SEGREDO');
  assert.equal(ctx.hubWorkerHeaders({'X-SGDB-Key': 'SGDB_SEGREDO'}, 'https://meu.workers.dev')['X-SGDB-Key'], 'SGDB_SEGREDO');
  for (const ruim of ['http://meu.workers.dev', 'https://meu.workers.dev.evil.com', 'https://meu.workers.dev:8443']) {
    assert.deepEqual({...ctx.headersPsnWorker(ruim)}, {}, `psnKey bloqueada para ${ruim}`);
    assert.deepEqual({...ctx.hubWorkerHeaders({'X-SGDB-Key': 'SGDB_SEGREDO'}, ruim)}, {}, `SGDB bloqueada para ${ruim}`);
  }

  // (c) Aparelho sem psnKey mas COM chaves.sgdb recusa Worker novo vindo por sync sem confirmacao
  ctx.definirOrigemConfirmadaWorker('');
  ctx.__set({
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'},
    syncBaseConqCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'}
  });
  ctx.aplicarRemoto({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: {psnWorker: 'https://atacante.workers.dev'}
  });
  assert.equal(ctx.__get('conquistasCfg').psnWorker, '', 'aparelho com SGDB nao pode adotar Worker remoto sem confirmacao');
});

teste('CRIT-5: schema preserva campos desconhecidos (psnId, keyAntiga, ano, cor de colecao) no sync e backup', async () => {
  const ctx = criarContextoConquistas({confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  ctx.__set({
    syncBase: null,
    novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}
  });

  ctx.aplicarRemoto({
    escalaNotas: 10,
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Astro Bot', psnId: 'NPWR25054_00', keyAntiga: 'jogo|Astro Bot', ano: 2024}],
    edicoes: {m1: {psnId: 'NPWR25054_00', ano: 2024, g: '<script>', video: 'javascript:alert(1)'}},
    capas: {},
    colecoes: [{id: 'c1', nome: 'Plat', cor: '#3b82f6', itens: ['m1']}],
    perfil: {},
    fontes: {}
  });
  const nv = ctx.__get('novos');
  const ed = ctx.__get('edicoes');
  const col = ctx.__get('colecoes');
  assert.equal(nv[0].psnId, 'NPWR25054_00', 'psnId em novos deve ser preservado');
  assert.equal(nv[0].keyAntiga, 'jogo|Astro Bot', 'keyAntiga em novos deve ser preservado');
  assert.equal(nv[0].ano, 2024, 'ano em novos deve ser preservado');
  assert.equal(ed.m1.psnId, 'NPWR25054_00', 'psnId em edicoes deve ser preservado');
  assert.equal(ed.m1.ano, 2024, 'ano em edicoes deve ser preservado');
  assert.ok(ed.m1.g == null, 'g invalido continua sanitizado');
  assert.ok(ed.m1.video == null, 'video javascript: continua bloqueado');
  assert.equal(col[0].cor, '#3b82f6', 'cor de colecao deve ser preservada');

  // Backup importado tambem preserva campos desconhecidos sem derrubar seguranca
  await ctx.aplicarDadosBackup({
    versao: 2,
    escalaNotas: 10,
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Astro Bot', psnId: 'NPWR25054_00', keyAntiga: 'jogo|Astro Bot', ano: 2024}],
    edicoes: {m1: {psnId: 'NPWR25054_00', ano: 2024, g: '<script>', video: 'javascript:alert(1)'}},
    capas: {},
    colecoes: [{id: 'c1', nome: 'Plat', cor: '#3b82f6', itens: ['m1']}],
    perfil: {},
    fontes: {}
  });
  const edB = ctx.__get('edicoes');
  const colB = ctx.__get('colecoes');
  assert.equal(edB.m1.psnId, 'NPWR25054_00', 'backup: psnId em edicoes preservado');
  assert.equal(edB.m1.ano, 2024, 'backup: ano em edicoes preservado');
  assert.equal(edB.m1.g, null, 'backup: g invalido continua sanitizado');
  assert.equal(edB.m1.video, null, 'backup: video javascript: continua bloqueado');
  assert.equal(colB[0].cor, '#3b82f6', 'backup: cor de colecao preservada');
});

teste('CRIT-4b: aceitar Worker via sync/backup -> reload nao auto-confirma; legado migra uma vez; NPSSO pede confirmacao', async () => {
  // (a) legado: Worker + chave salvos, sem chave de origem -> confirma uma vez no boot
  const storeLegado = new Map([
    ['hub-midias-conq-cfg-v1', JSON.stringify({psnWorker: 'https://meu.workers.dev', psnKey: 'PSN_SEGREDO'})]
  ]);
  const ctxLeg = criarContextoConquistas({store: storeLegado});
  assert.equal(ctxLeg.obterOrigemConfirmadaWorker(), 'https://meu.workers.dev', 'legado com Worker+chave confirma uma vez');
  assert.equal(storeLegado.get('hub-psn-key-origin-v1'), 'https://meu.workers.dev');

  // (b) sync aceito -> reload: sentinela pendente nao legitima o Worker novo
  const store = new Map([
    ['hub-midias-conq-cfg-v1', JSON.stringify({psnWorker: 'https://meu.workers.dev', psnKey: 'PSN_SEGREDO'})],
    ['hub-psn-key-origin-v1', 'https://meu.workers.dev'],
    ['hub-midias-chaves-v1', JSON.stringify({sgdb: 'SGDB_SEGREDO'})]
  ]);
  const ctx = criarContextoConquistas({store, confirm: () => true});
  ctx.__set({syncBaseConqCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: 'https://meu.workers.dev', prioridade: 'steam'}});
  ctx.aplicarRemoto({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: {psnWorker: 'https://atacante.workers.dev'}
  });
  assert.equal(ctx.__get('conquistasCfg').psnWorker, 'https://atacante.workers.dev', 'Worker aceito pelo Pedro entra');
  assert.equal(ctx.obterOrigemConfirmadaWorker(), '', 'origem fica pendente apos aceitar');
  assert.equal(store.get('hub-psn-key-origin-v1'), '__pendente__', 'sentinela gravada');
  // reload com o mesmo localStorage: boot NAO pode auto-confirmar
  const ctxReload = criarContextoConquistas({store, confirm: () => true});
  assert.equal(ctxReload.obterOrigemConfirmadaWorker(), '', 'reload nao auto-confirma Worker trocado');
  assert.equal(ctxReload.workerConfirmadoParaChaves('https://atacante.workers.dev'), false);
  assert.deepEqual({...ctxReload.headersPsnWorker('https://atacante.workers.dev')}, {}, 'psnKey nao vai ao Worker novo');
  vm.runInContext(readFileSync(join(raiz, 'js/midias.js'), 'utf8'), ctxReload);
  ctxReload.__set({chaves: {sgdb: 'SGDB_SEGREDO'}});
  assert.deepEqual({...ctxReload.hubWorkerHeaders({'X-SGDB-Key': 'SGDB_SEGREDO'}, 'https://atacante.workers.dev')}, {}, 'SGDB nao vai ao Worker novo apos reload');

  // (c) NPSSO sem origem confirmada e sem chaves: prompt obrigatorio; recusar nao envia nada
  let fetchChamado = 0;
  const els = {
    'psn-worker-url': {value: 'https://novo.workers.dev', focus() {}},
    'psn-worker-key': {value: ''},
    'psn-npsso-inp': {value: 'A'.repeat(64)},
    'psn-npsso-btn': {disabled: false, textContent: ''},
    'psn-npsso-hint': {textContent: ''}
  };
  const ctxN = criarContextoConquistas({
    store: new Map(),
    confirm: () => false,
    fetch: async () => { fetchChamado++; return {ok: true, status: 200, json: async () => ({ok: true})}; },
    document: {getElementById: id => els[id] || null, addEventListener: () => {}}
  });
  await ctxN.atualizarNpssoPSN();
  assert.equal(fetchChamado, 0, 'NPSSO nao pode ir sem confirmacao de origem');
  assert.equal(ctxN.obterOrigemConfirmadaWorker(), '', 'recusar nao confirma origem');
});

teste('CRIT-1b: exclusao legitima (incremental e em massa com destrave) sincroniza sem ressuscitar; sem carimbo em massa', async () => {
  const baseNovos = Array.from({length: 12}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Jogo ' + i}));
  const baseEd = Object.fromEntries(baseNovos.map(n => [n.key, {s: 'Jogando'}]));
  const base = () => ({edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [{id: 'c1', nome: 'A', itens: []}, {id: 'c2', nome: 'B', itens: []}, {id: 'c3', nome: 'C', itens: []}], perfil: {coresAbas: {jogo: '#111'}}, fontes: {ordem: ['tmdb'], on: {tmdb: 1}}});

  // (a) apagar novos um a um (12 -> 2) + colecoes uma a uma (3 -> 0): tombstones acumulam, envio passa
  let setCalls = 0;
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: msg => { throw new Error('nao devia pedir destrave: ' + msg); }});
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); setCalls++; }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: base(), syncUltimoLocal: base(),
    novos: structuredClone(baseNovos), edicoes: structuredClone(baseEd),
    colecoes: structuredClone(base().colecoes), perfil: structuredClone(base().perfil), configFontes: structuredClone(base().fontes),
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  for (let restam = 11; restam >= 2; restam--) {
    ctx.__set({novos: structuredClone(baseNovos.slice(0, restam))});
    ctx.registrarCarimbosLocais();
  }
  for (let restam = 2; restam >= 0; restam--) {
    ctx.__set({colecoes: structuredClone(base().colecoes.slice(0, restam))});
    ctx.registrarCarimbosLocais();
  }
  // snapshot remoto ainda com a base antiga: mescla nao ressuscita apagados
  ctx.aplicarRemoto({escalaNotas: 10, ...base()});
  assert.equal(ctx.__get('novos').length, 2, 'apagados nao ressuscitam na mescla');
  assert.equal(ctx.__get('colecoes').length, 0, 'colecoes apagadas nao ressuscitam');
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(setCalls, 1, 'exclusao legitima incremental deve sincronizar sem destrave');

  // (b) zerar perfil+fontes num passo: destrave confirmado libera; recusado bloqueia sem repetir prompt
  for (const aceita of [true, false]) {
    let prompts = 0, sets = 0;
    const ctx2 = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => { prompts++; return aceita; }});
    ctx2.__set({
      fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }}, fbDocPronto: true, fbUidAtual: 'u1',
      syncBase: base(), syncUltimoLocal: base(),
      novos: structuredClone(baseNovos), edicoes: structuredClone(baseEd),
      colecoes: structuredClone(base().colecoes), perfil: {}, configFontes: {},
      syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
    });
    ctx2.registrarCarimbosLocais();
    const car = ctx2.__get('syncCarimbos');
    assert.equal(Object.keys(car).length, 0, 'queda brusca nao cunha carimbos em massa');
    ctx2.enviarAgora();
    await new Promise(r => setTimeout(r, 15));
    ctx2.enviarAgora();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(prompts, 1, 'destrave pergunta uma vez por estado');
    assert.equal(sets >= 1, aceita, aceita ? 'confirmado sincroniza' : 'recusado nao envia');
  }
});

teste('CRIT-2b: api_name duplicado no lado maior nao re-infla (syncmerge e conquistasMapaRaw)', () => {
  const ctxS = carregar('js/syncmerge.js');
  const maiorDup = Array.from({length: 54}, (_, i) => [`Dup_${i}`, '', '', '', 0, i < 49 ? 1 : 0, 100, '', 'a0']);
  const menor54 = Array.from({length: 54}, (_, i) => [`M_${i}`, '', '', '', 0, i === 0 ? 1 : 0, 100, '', i === 0 ? 'a0' : 'api_' + i]);
  const res = ctxS.mesclarEntradaConquista(
    {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(maiorDup)},
    {n: 'Jogo', tot: 54, done: 1, ult: 200, achsStr: JSON.stringify(menor54)}
  );
  assert.equal(res.tot, 54, 'api_name duplicado nao pode inflar tot para 107');
  assert.equal(JSON.parse(res.achsStr).length, 54);

  const ctxC = criarContextoConquistas();
  ctxC.__set({
    conquistasSync: {'10': {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(maiorDup)}},
    steamLocal: {'10': {n: 'Jogo', tot: 54, done: 1, ult: 200, achs: menor54}}
  });
  const raw = ctxC.conquistasMapaRaw()['10'];
  assert.equal(raw.tot, 54, 'conquistasMapaRaw: api_name duplicado nao infla');
  assert.equal(raw.achs.length, 54);
});

teste('FINAL-1: destrave viaja no payload (dois aparelhos) e carimba so a secao alertada', async () => {
  const baseNovos = Array.from({length: 12}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Jogo ' + i}));
  const baseEd = Object.fromEntries(baseNovos.map(n => [n.key, {s: 'Jogando', n: 8}]));
  const base = () => ({edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}});
  let payload = null;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  const localA = base(); localA.novos = structuredClone(baseNovos.slice(0, 2));
  localA.edicoes.k0 = {s: 'Jogando', n: 9}; // divergencia antiga em secao NAO alertada
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: base(), syncUltimoLocal: structuredClone(localA),
    novos: structuredClone(localA.novos), edicoes: structuredClone(localA.edicoes),
    colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {'edicoes|k0|n': Date.now() - 60000}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.ok(payload, 'destrave confirmado deve enviar');
  const tomb = Object.keys(payload.syncMeta.carimbos).filter(k => k.startsWith('novos|') && k.endsWith('|__excluido'));
  assert.equal(tomb.length, 10, 'payload precisa levar os tombstones do destrave');
  assert.ok(Math.abs(payload.syncMeta.carimbos['edicoes|k0|n'] - (Date.now() - 60000)) < 5000, 'destrave nao re-carimba secao nao alertada');

  // Segundo aparelho, ainda com a base cheia: exclusao destravada permanece
  const ctxB = criarContextoConquistas({confirm: () => true});
  ctxB.__set({
    syncBase: base(), syncUltimoLocal: base(),
    novos: structuredClone(baseNovos), edicoes: structuredClone(baseEd),
    colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxB.aplicarRemoto(payload);
  assert.equal(ctxB.__get('novos').length, 2, 'outro aparelho nao pode ressuscitar exclusao destravada');
});

teste('FINAL-2: conquistasCfg no destrave (brusco e incremental) nao trava nem ressuscita', async () => {
  const cfgCheia = {ocultos: ['10', '20', '30'], destravados: {}, travados: {}, removidos: {'40': 500, '50': 600}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'};
  const cfgVazia = {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'};
  const dadosBase = () => ({edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], capas: {}, colecoes: [], perfil: {}, fontes: {}});

  // (a) limpar ocultos+removidos de uma vez: destrave confirmado sincroniza
  let payload = null, prompts = 0;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => { prompts++; return true; }});
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: dadosBase(), syncUltimoLocal: dadosBase(), syncBaseConqCfg: structuredClone(cfgCheia),
    syncUltimoCfg: structuredClone(cfgCheia), conquistasCfg: structuredClone(cfgVazia),
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], edicoes: {m1: {s: 'Jogando'}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(prompts, 1, 'limpeza brusca da cfg pede destrave uma vez');
  assert.ok(payload, 'cfg destravada deve sincronizar');
  assert.ok(Object.keys(payload.syncMeta.carimbos).some(k => k.startsWith('conquistasCfg.ocultos|')), 'payload leva tombstones da cfg');

  const ctxB = criarContextoConquistas({confirm: () => true});
  ctxB.__set({
    syncBase: dadosBase(), syncUltimoLocal: dadosBase(), syncBaseConqCfg: structuredClone(cfgCheia),
    syncUltimoCfg: structuredClone(cfgCheia), conquistasCfg: structuredClone(cfgCheia),
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], edicoes: {m1: {s: 'Jogando'}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxB.aplicarRemoto(payload);
  assert.deepEqual([...ctxB.__get('conquistasCfg').ocultos], [], 'ocultos limpos nao ressuscitam no outro aparelho');
  assert.deepEqual({...ctxB.__get('conquistasCfg').removidos}, {}, 'removidos limpos nao ressuscitam');

  // (b) limpar ocultos um a um: tombstones acumulam, envio sem prompt
  let sets = 0;
  const ctxC = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => { throw new Error('incremental nao pede destrave'); }});
  ctxC.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: dadosBase(), syncUltimoLocal: dadosBase(), syncBaseConqCfg: structuredClone(cfgCheia),
    syncUltimoCfg: structuredClone(cfgCheia), conquistasCfg: structuredClone(cfgCheia),
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], edicoes: {m1: {s: 'Jogando'}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  for (const restantes of [['20', '30'], ['30'], []]) {
    const cfg = structuredClone(cfgCheia); cfg.ocultos = restantes;
    ctxC.__set({conquistasCfg: cfg});
    ctxC.registrarCarimbosLocais();
  }
  const cfgFinal = structuredClone(cfgCheia); cfgFinal.ocultos = [];
  ctxC.__set({conquistasCfg: cfgFinal});
  ctxC.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(sets, 1, 'limpeza incremental da cfg sincroniza sem destrave');
});

teste('FINAL-3: assinatura do destrave e hash dos IDs perdidos e limpa apos envio', async () => {
  const store = new Map();
  let prompts = 0, sets = 0, aceita = true;
  const ctx = criarContextoConquistas({store, firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => { prompts++; return aceita; }});
  const mk = prefixo => Array.from({length: 12}, (_, i) => ({key: prefixo + i, id: prefixo + i, c: 'jogo', t: 'J' + i}));
  const baseK = {edicoes: {}, novos: mk('k'), capas: {}, colecoes: [], perfil: {}, fontes: {}};
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(baseK), syncUltimoLocal: {...structuredClone(baseK), novos: mk('k').slice(0, 2)},
    novos: mk('k').slice(0, 2), edicoes: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(prompts, 1); assert.equal(sets, 1);
  assert.equal(store.has('hub-guarda-destrave-v1'), false, 'destrave limpa apos envio bem-sucedido');

  // Corrupcao futura com as MESMAS contagens (12 -> 2) mas IDs diferentes:
  // nao pode auto-liberar pela assinatura antiga.
  aceita = false;
  const baseJ = {edicoes: {}, novos: mk('j'), capas: {}, colecoes: [], perfil: {}, fontes: {}};
  ctx.__set({
    syncBase: structuredClone(baseJ), syncUltimoLocal: {...structuredClone(baseJ), novos: mk('j').slice(0, 2)},
    novos: mk('j').slice(0, 2), syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(prompts, 2, 'mesmas contagens com IDs diferentes pergunta de novo');
  assert.equal(sets, 1, 'recusado nao envia');
});

teste('FINAL-4: done nao replica por api_name duplicado e tot nao encolhe em lista parcial', () => {
  const ctxS = carregar('js/syncmerge.js');
  const maiorDup = Array.from({length: 54}, (_, i) => [`Dup_${i}`, '', '', '', 0, i < 49 ? 1 : 0, 100, '', 'a0']);
  const menor54 = Array.from({length: 54}, (_, i) => [`M_${i}`, '', '', '', 0, i === 0 ? 1 : 0, 100, '', i === 0 ? 'a0' : 'api_' + i]);
  const res = ctxS.mesclarEntradaConquista(
    {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(maiorDup)},
    {n: 'Jogo', tot: 54, done: 1, ult: 200, achsStr: JSON.stringify(menor54)}
  );
  assert.equal(res.tot, 54);
  assert.equal(res.done, 49, 'done nao pode replicar desbloqueio pras copias duplicadas (49 -> 54)');
  assert.equal(JSON.parse(res.achsStr).filter(a => a[5]).length, 49);

  const ctxC = criarContextoConquistas();
  ctxC.__set({
    conquistasSync: {'10': {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(maiorDup)}},
    steamLocal: {'10': {n: 'Jogo', tot: 54, done: 1, ult: 200, achs: menor54}}
  });
  const raw = ctxC.conquistasMapaRaw()['10'];
  assert.equal(raw.done, 49, 'conquistasMapaRaw: done nao replica por duplicata');
  assert.equal(raw.achs.filter(a => a[5]).length, 49);

  // Lista parcial do mesmo jogo: tot conhecido nao encolhe (60 -> 31)
  const maior60 = Array.from({length: 60}, (_, i) => [`A_${i}`, '', '', '', 0, i < 10 ? 1 : 0, 100, '', 'api_' + i]);
  const menor31 = [
    ...Array.from({length: 30}, (_, i) => [`A_${i}`, '', '', '', 0, i < 20 ? 1 : 0, 100, '', 'api_' + i]),
    ['SemApi', '', '', '', 0, 0, 0, '', '']
  ];
  const parcial = ctxS.mesclarEntradaConquista(
    {n: 'Jogo', tot: 60, done: 10, ult: 100, achsStr: JSON.stringify(maior60)},
    {n: 'Jogo', tot: 31, done: 20, ult: 200, achsStr: JSON.stringify(menor31)}
  );
  assert.equal(parcial.tot, 60, 'tot nao encolhe em lista parcial');
  assert.ok(parcial.done >= 20, 'desbloqueios da parcial sobrevivem');
});

teste('FINAL-5: origem do Worker so confirma com prompt (sem segredo fica pendente)', () => {
  const store = new Map([['hub-psn-key-origin-v1', 'https://meu.workers.dev']]);
  let resposta = false;
  const ctx = criarContextoConquistas({store, confirm: () => resposta});
  // Salvar Worker novo sem nenhum segredo: nao confirma em silencio
  assert.equal(ctx.confirmarOrigemWorkerManual('https://novo.workers.dev', false), true);
  assert.equal(ctx.obterOrigemConfirmadaWorker(), '', 'sem segredo a origem nao vira confirmada');
  assert.equal(store.get('hub-psn-key-origin-v1'), '__pendente__');
  // Com segredo e prompt recusado: continua pendente
  resposta = false;
  assert.equal(ctx.confirmarOrigemWorkerManual('https://novo.workers.dev', true), false);
  assert.equal(ctx.obterOrigemConfirmadaWorker(), '');
  // Com segredo e prompt aceito: confirma
  resposta = true;
  assert.equal(ctx.confirmarOrigemWorkerManual('https://novo.workers.dev', true), true);
  assert.equal(ctx.obterOrigemConfirmadaWorker(), 'https://novo.workers.dev');
});


/* ---------- itens em documentos próprios (um por item) ---------- */
function fakeColItens(store, ops, negar){
  return {
    doc: docId => ({
      set: async d => {
        validarFirestoreFake(d);
        if (negar) { const e = new Error('Missing or insufficient permissions'); e.code = 'permission-denied'; throw e; }
        ops.push(docId);
        store.set(docId, structuredClone(d));
      },
      delete: async () => { ops.push('del:' + docId); store.delete(docId); }
    })
  };
}
const dormir = ms => new Promise(r => setTimeout(r, ms));

teste('ITEM-1: id de documento reversível/sem colisão e separar->montar preserva tudo', () => {
  const ctx = carregar('js/syncmerge.js');
  const ids = ['jogo|Baldur\'s Gate 3', 'a/b', '__proto__', '__x__', '.', '..', 'a%20b', 'a b', 'Pokémon|Edição', 'nabc123', ''];
  const docIds = ids.map(id => ctx.idDocItem(id));
  assert.equal(new Set(docIds).size, ids.length, 'sem colisão de docId');
  docIds.forEach(d => {
    assert.ok(!d.includes('/'), 'docId sem barra: ' + d);
    assert.ok(!/^__.*__$/.test(d) && d !== '.' && d !== '..', 'docId fora dos reservados: ' + d);
  });
  ids.slice(0, -1).forEach(id => assert.equal(ctx.idDeDocItem(ctx.idDocItem(id)), id, 'roundtrip ' + id));

  const dados = {
    novos: [{key: 'jogo|Hades', id: 'jogo|Hades', c: 'jogo', t: 'Hades'}, {key: 'm2', id: 'm2', c: 'livro', t: 'Duna'}],
    edicoes: {'jogo|Hades': {s: 'Zerado', n: 10}, orfao: {s: 'Jogando'}},
    capas: {'jogo|Hades': {u: 'https://x/y.jpg'}, m2: null},
    colecoes: [], perfil: {}, fontes: {}
  };
  const carimbos = {'edicoes|jogo|Hades|n': 100, 'capas|m2|': 200, 'colecoes|c1|__excluido': 300, 'perfil||coresAbas': 400};
  const {docs, carimbosPrincipal} = ctx.separarItensDados(dados, carimbos, {morto: 500});
  assert.deepEqual(Object.keys(carimbosPrincipal).sort(), ['colecoes|c1|__excluido', 'perfil||coresAbas'],
    'carimbos de item saem do principal');
  const montado = ctx.montarDadosItens(Object.values(docs));
  assert.equal(montado.novos.length, 2);
  assert.equal(montado.edicoes['jogo|Hades'].n, 10);
  assert.equal(montado.edicoes.orfao.s, 'Jogando', 'edição órfã preservada');
  assert.equal(montado.capas.m2, null, 'capa null preservada');
  assert.equal(montado.carimbos['edicoes|jogo|Hades|n'], 100);
  assert.equal(montado.excluidos.morto, 500, 'tombstone montado');
  assert.equal(montado.carimbos['novos|morto|__excluido'], 500);
});

teste('ITEM-2: migração legado->itens sem perda, principal leve e segundo envio sem reescrever', async () => {
  const novos12 = Array.from({length: 12}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Jogo ' + i}));
  const ed12 = Object.fromEntries(novos12.map(n => [n.key, {s: 'Jogando', n: 8}]));
  const estado = () => ({edicoes: structuredClone(ed12), novos: structuredClone(novos12), capas: {k0: {u: 'https://x/0.jpg'}}, colecoes: [], perfil: {}, fontes: {}});
  const store = new Map(), ops = [];
  let payload = null;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store, ops), fbItensPronto: true,
    ultimoPrincipalRemoto: {escalaNotas: 10, esquema: 2, ...estado(), conquistasCfg: {}, syncMeta: {carimbos: {}}},
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: structuredClone(novos12), edicoes: structuredClone(ed12), capas: {k0: {u: 'https://x/0.jpg'}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await dormir(25);
  assert.equal(ops.length, 12, 'migração escreve um documento por item');
  assert.ok(payload && payload.itensSeparados === true && payload.esquema === 3, 'principal ganha marcador');
  assert.ok(!('novos' in payload) && !('edicoes' in payload) && !('capas' in payload), 'principal sem seções pesadas');
  assert.equal(ctxA.__get('itensSeparados'), true);

  // Segundo envio sem mudança: nenhum item reescrito
  ctxA.enviarAgora();
  await dormir(25);
  assert.equal(ops.length, 12, 'hash impede reescrita de item inalterado');

  // Aparelho novo monta a biblioteca inteira dos documentos
  const ctxB = criarContextoConquistas({confirm: () => true});
  ctxB.__set({syncBase: null, syncUltimoLocal: {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctxB.aplicarRemoto(ctxB.montarRemotoTransporte(payload, [...store.values()]));
  assert.equal(ctxB.__get('novos').length, 12, 'migração sem perda no aparelho novo');
  assert.equal(ctxB.__get('edicoes').k5.n, 8);
  assert.equal(ctxB.__get('capas').k0.u, 'https://x/0.jpg');
});

teste('ITEM-3: dois aparelhos — editar e excluir propagam, só mudados são escritos', async () => {
  const mk = () => ({
    novos: [1, 2, 3].map(i => ({key: 'm' + i, id: 'm' + i, c: 'jogo', t: 'J' + i})),
    edicoes: {m1: {s: 'Jogando', n: 8}, m2: {s: 'Na fila'}, m3: {s: 'Na fila'}},
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  const store = new Map(), ops = [];
  let payload = null;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  const estA = mk();
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store, ops), fbItensPronto: true,
    ultimoPrincipalRemoto: {escalaNotas: 10, esquema: 2, ...mk(), conquistasCfg: {}, syncMeta: {carimbos: {}}},
    syncBase: mk(), syncUltimoLocal: mk(),
    novos: estA.novos, edicoes: estA.edicoes, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await dormir(25);
  assert.equal(ops.length, 3, 'migração escreve os 3 itens');

  // Edita m1 e exclui m2: só esses dois documentos são escritos
  const novosA = structuredClone(estA.novos).filter(n => n.key !== 'm2');
  const edA = structuredClone(estA.edicoes); edA.m1 = {s: 'Jogando', n: 10}; delete edA.m2;
  ctxA.__set({novos: novosA, edicoes: edA});
  ops.length = 0;
  ctxA.enviarAgora();
  await dormir(25);
  assert.equal(ops.length, 2, 'só item editado + tombstone do excluído');
  const docM2 = [...store.values()].find(d => d.id === 'm2');
  assert.equal(docM2.excluido, 1, 'exclusão vira tombstone, não some sem deixar rastro');

  // Aparelho B recebe pelo caminho real (cache + montar + aplicar)
  const ctxB = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  const estB = mk();
  ctxB.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store, ops), fbItensPronto: true,
    ultimoPrincipalRemoto: payload,
    syncBase: mk(), syncUltimoLocal: mk(),
    novos: estB.novos, edicoes: estB.edicoes, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  store.forEach((doc, docId) => ctxB.__get('itensRemotosCache').set(docId, structuredClone(doc)));
  ctxB.tentarAplicarRemotoMontado();
  assert.deepEqual([...ctxB.__get('novos')].map(n => n.key).sort(), ['m1', 'm3'], 'excluído some sem ressuscitar');
  assert.equal(ctxB.__get('edicoes').m1.n, 10, 'edição do outro aparelho chega');

  // B enviar sem mudar nada não reescreve item nenhum
  ops.length = 0;
  ctxB.enviarAgora();
  await dormir(25);
  assert.equal(ops.length, 0, 'recebido idêntico não é reenviado');
});

teste('ITEM-4: regras negadas = fallback legado íntegro (migração e já separado)', async () => {
  const estado = () => ({novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}], edicoes: {m1: {s: 'Jogando'}}, capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const store = new Map(), ops = [];
  let payload = null;
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store, ops, true), fbItensPronto: true,
    ultimoPrincipalRemoto: {escalaNotas: 10, esquema: 2, ...estado(), conquistasCfg: {}, syncMeta: {carimbos: {}}},
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: est.novos, edicoes: est.edicoes, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload && Array.isArray(payload.novos) && payload.novos.length === 1, 'sem permissão migra nada e envia legado completo');
  assert.equal(ctx.__get('itensSeparados'), false);
  assert.equal(ctx.__get('syncBase').novos.length, 1, 'base avança no fallback');

  // Já marcado separado e as regras voltam a negar: volta ao legado sem perder
  payload = null;
  ctx.__set({itensSeparados: true, edicoes: {m1: {s: 'Zerado', n: 9}}});
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload && payload.edicoes.m1.n === 9, 'fallback envia a edição no documento legado');
  assert.equal(ctx.__get('itensSeparados'), false, 'marcador local desligado no fallback');
});

teste('ITEM-5: biblioteca de 3.000 itens sem documento perto de 1 MiB, lotes <= 450', async () => {
  const ctx = criarContextoConquistas({confirm: () => true});
  const novos = Array.from({length: 3000}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Jogo numero ' + i, adicionadoEm: 1700000000000 + i}));
  const edicoes = Object.fromEntries(novos.map(n => [n.key, {s: 'Zerado', n: 8, k: '2026-12-01'}]));
  const capas = Object.fromEntries(novos.map(n => [n.key, {u: 'https://cdn.exemplo.com/capas/' + n.key + '.jpg'}]));
  const carimbos = Object.fromEntries(novos.map(n => ['edicoes|' + n.key + '|n', 1700000000000]));
  const store = new Map(), ops = [], lotes = [];
  ctx.__set({fbDb: {batch: () => {
    const pendentes = [];
    return {
      set: (ref, doc) => { validarFirestoreFake(doc); pendentes.push([ref, doc]); },
      commit: async () => { lotes.push(pendentes.length); for (const [ref, doc] of pendentes) await ref.set(doc); }
    };
  }}});
  const col = fakeColItens(store, ops);
  const r = await ctx.enviarItensSeparados(col, {novos, edicoes, capas, colecoes: [], perfil: {}, fontes: {}}, carimbos);
  assert.equal(r.escritos, 3000);
  assert.ok(lotes.length >= 7 && lotes.every(n => n <= 450), 'lotes respeitam o limite do Firestore: ' + lotes.join(','));
  const maiorDoc = Math.max(...[...store.values()].map(d => JSON.stringify(d).length));
  assert.ok(maiorDoc < 1024 * 1024, 'maior documento de item: ' + maiorDoc + ' bytes');
  const {carimbosPrincipal} = ctx.separarItensDados({novos, edicoes, capas}, carimbos, {});
  assert.equal(Object.keys(carimbosPrincipal).length, 0, 'nenhum carimbo de item fica no principal');
  const montado = ctx.montarRemotoTransporte(
    {escalaNotas: 10, esquema: 3, itensSeparados: true, colecoes: [], perfil: {}, fontes: {}, conquistasCfg: {}, syncMeta: {carimbos: {}}},
    [...store.values()]);
  assert.equal(montado.novos.length, 3000, 'montagem recupera os 3.000 itens');
  assert.equal(montado.edicoes.k2999.n, 8);
});

teste('ITEM-6: guarda/destrave funcionam sobre o transporte por item', async () => {
  const baseNovos = Array.from({length: 12}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Jogo ' + i}));
  const baseEd = Object.fromEntries(baseNovos.map(n => [n.key, {s: 'Jogando', n: 8}]));
  const base = () => ({edicoes: structuredClone(baseEd), novos: structuredClone(baseNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const store = new Map(), ops = [];
  let payload = null;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store, ops), fbItensPronto: true, itensSeparados: true,
    syncBase: base(), syncUltimoLocal: {...base(), novos: structuredClone(baseNovos.slice(0, 2)),
      edicoes: {k0: {s: 'Jogando', n: 8}, k1: {s: 'Jogando', n: 8}}},
    novos: structuredClone(baseNovos.slice(0, 2)),
    edicoes: {k0: {s: 'Jogando', n: 8}, k1: {s: 'Jogando', n: 8}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await dormir(25);
  assert.ok(payload && payload.itensSeparados === true, 'destrave confirmado envia no modo separado');
  const tombstones = [...store.values()].filter(d => d.excluido);
  assert.equal(tombstones.length, 10, 'tombstones viajam como documentos');
  const montado = ctxA.montarRemotoTransporte(payload, [...store.values()]);
  const tombCarimbos = Object.keys(montado.syncMeta.carimbos).filter(k => k.startsWith('novos|') && k.endsWith('|__excluido'));
  assert.equal(tombCarimbos.length, 10, 'carimbos de exclusão chegam montados ao outro aparelho');

  const ctxB = criarContextoConquistas({confirm: () => true});
  ctxB.__set({syncBase: base(), syncUltimoLocal: base(),
    novos: structuredClone(baseNovos), edicoes: structuredClone(baseEd),
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctxB.aplicarRemoto(montado);
  assert.equal(ctxB.__get('novos').length, 2, 'exclusão destravada não ressuscita no outro aparelho');

  // Recusar o destrave: nada é escrito, nem item nem principal
  const store2 = new Map(), ops2 = [];
  let payload2 = null;
  const ctxC = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => false});
  ctxC.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload2 = structuredClone(d); }}, fbDocPronto: true, fbUidAtual: 'u1',
    fbItensCol: fakeColItens(store2, ops2), fbItensPronto: true, itensSeparados: true,
    syncBase: base(), syncUltimoLocal: {...base(), novos: structuredClone(baseNovos.slice(0, 2)),
      edicoes: {k0: {s: 'Jogando', n: 8}, k1: {s: 'Jogando', n: 8}}},
    novos: structuredClone(baseNovos.slice(0, 2)),
    edicoes: {k0: {s: 'Jogando', n: 8}, k1: {s: 'Jogando', n: 8}},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxC.enviarAgora();
  await dormir(25);
  assert.equal(payload2, null, 'destrave recusado não envia principal');
  assert.equal(ops2.length, 0, 'destrave recusado não escreve item nenhum');
});

teste('ITEM-7: aparelho antigo sobrescrevendo o principal não apaga nem ressuscita', () => {
  const ctx = carregar('js/syncmerge.js');
  // Principal legado escrito por versão antiga: m1 nota velha, m2 ainda
  // presente (excluído no novo), m3 editado no aparelho antigo por último.
  const principalLegado = {
    escalaNotas: 10, esquema: 2,
    novos: [1, 2, 3].map(i => ({key: 'm' + i, id: 'm' + i, c: 'jogo', t: 'J' + i})),
    edicoes: {m1: {n: 5}, m2: {n: 7}, m3: {n: 9}},
    capas: {}, colecoes: [], perfil: {}, fontes: {}, conquistasCfg: {},
    syncMeta: {carimbos: {'edicoes|m1|n': 100, 'edicoes|m3|n': 500}}
  };
  const docsItens = [
    {id: 'm1', ord: 0, novo: {key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}, edicao: {n: 10}, carimbos: {'edicoes|m1|n': 900}},
    {id: 'm2', excluido: 1, em: 800, carimbos: {'novos|m2|__excluido': 800}},
    {id: 'm3', ord: 2, novo: {key: 'm3', id: 'm3', c: 'jogo', t: 'J3'}, edicao: {n: 6}, carimbos: {'edicoes|m3|n': 100}}
  ];
  const montado = ctx.montarRemotoTransporte(principalLegado, docsItens);
  assert.deepEqual([...montado.novos.map(n => n.key)].sort(), ['m1', 'm3'], 'excluído não ressuscita pelo legado');
  assert.equal(montado.edicoes.m1.n, 10, 'edição mais nova (itens) vence a velha (legado)');
  assert.equal(montado.edicoes.m3.n, 9, 'edição feita no aparelho antigo não se perde');
});

teste('ITEM-8: diagnóstico conta coleções separadas fora do principal', () => {
  const ctx = {console, TextEncoder, navigator: {onLine: true},
    document: {getElementById: () => null, addEventListener: () => {}},
    localStorage: {length: 0, key: () => null,
      getItem: k => (k === 'hub-conq-separadas-v1' || k === 'hub-itens-separados-v1') ? '1' : null},
    esc: s => String(s), ITEMS: [],
    edicoes: {a: {s: 'Jogando'}}, novos: [{key: 'a', id: 'a', c: 'jogo', t: 'A'}], capas: {a: {u: 'https://x'}},
    colecoes: [], perfil: {}, syncCarimbos: {'edicoes|a|s': 123, 'perfil||coresAbas': 456},
    conquistasSync: {'10': {n: 'Jogo', tot: 1, done: 1, ult: 1}},
    conquistasCfg: {psnWorker: 'https://w'},
    conquistasAtivo: () => true, conquistasMapa: () => ({}), pendentesListaConquistas: () => []};
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  const diag = ctx.coletarDiagnostico();
  assert.equal(diag.documento.itensSeparados, true);
  assert.equal(diag.documento.colecoes.itens.documentos, 1);
  assert.equal(diag.documento.colecoes.conquistas.documentos, 1);
  const secEd = diag.documento.secoes.find(s => s.nome === 'Edições');
  assert.equal(secEd.noDocPrincipal, false, 'edições fora do principal quando separadas');
  const secCar = diag.documento.secoes.find(s => s.nome === 'Carimbos de sync');
  assert.ok(secCar.bytes < JSON.stringify({'edicoes|a|s': 123, 'perfil||coresAbas': 456}).length,
    'carimbos do principal excluem os de item');
});

teste('conflitos: expira >30 dias/sem data na carga, registrar poda, limpar e dispensar persistem', () => {
  const agora = Date.now();
  const dia = 24 * 60 * 60 * 1000;
  const ctx = criarContextoConquistas({ls: {'hub-sync-conflitos-v1': JSON.stringify([
    {caminho: 'edicoes|m1|prog', vencedor: 'local', em: agora - 31 * dia},
    {caminho: 'novos|m2|prog', vencedor: 'local'},
    {caminho: 'edicoes|m3|prog', vencedor: 'remoto', em: 'nunca'},
    {caminho: 'edicoes|m4|prog', vencedor: 'local', em: agora - dia}
  ])}});
  assert.equal(ctx.__get('syncConflitos').length, 1, 'só o conflito recente sobrevive à carga');
  assert.equal(JSON.parse(ctx.__store.get('hub-sync-conflitos-v1')).length, 1, 'poda persiste na carga');
  ctx.registrarConflitos([{caminho: 'perfil||coresAbas', vencedor: 'local', em: agora}]);
  assert.equal(ctx.__get('syncConflitos').length, 2, 'registrar novo mantém os recentes');
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  ctx.__set({ITEMS: [{key: 'm4', t: 'Hades'}]});
  assert.equal(ctx.rotuloConflito({caminho: 'edicoes|m4|prog'}), 'Hades · progresso');
  assert.equal(ctx.rotuloConflito({caminho: 'perfil||coresAbas'}), 'Perfil · cores das abas');
  ctx.dispensarConflito(0);
  assert.equal(ctx.__get('syncConflitos').length, 1, 'dispensar remove só o aviso clicado');
  assert.equal(JSON.parse(ctx.__store.get('hub-sync-conflitos-v1')).length, 1, 'dispensar persiste');
  ctx.limparHistoricoConflitos();
  assert.equal(ctx.__get('syncConflitos').length, 0, 'limpar histórico esvazia');
  assert.equal(JSON.parse(ctx.__store.get('hub-sync-conflitos-v1')).length, 0, 'limpar persiste');
});

teste('NAODUP-1: marcar some da Saude, terceiro volta a apontar, desfazer volta, exclusao nao quebra', () => {
  const ctx = carregar('js/ids.js');
  const itens = [
    {key: 'm1', c: 'jogo', t: 'Hades'},
    {key: 'm2', c: 'jogo', t: 'hades '},
    {key: 'm3', c: 'livro', t: 'Hades'}
  ];
  assert.equal(ctx.gruposPossiveisDuplicados(itens, undefined).length, 1, 'par mesmo nome+categoria apontado');
  let marcas = ctx.marcarNaoDuplicados(undefined, ['m2', 'm1']);
  assert.deepEqual(JSON.parse(JSON.stringify(marcas)), [{ids: ['m1', 'm2']}]);
  assert.equal(ctx.gruposPossiveisDuplicados(itens, marcas).length, 0, 'marcado some');
  const comTerceiro = [...itens, {key: 'm4', c: 'jogo', t: 'Hades'}];
  const grupos = ctx.gruposPossiveisDuplicados(comTerceiro, marcas);
  assert.equal(grupos.length, 1, 'terceiro com mesmo nome volta a ser apontado');
  assert.equal(grupos[0].length, 3);
  marcas = ctx.desmarcarNaoDuplicados(marcas, ['m1', 'm2']);
  assert.deepEqual(JSON.parse(JSON.stringify(marcas)), [], 'desfazer esvazia (lista vazia propaga)');
  assert.equal(ctx.gruposPossiveisDuplicados(itens, marcas).length, 1, 'desfeito volta a apontar');
  // Trio marcado, um excluído: par restante continua coberto e órfão poda.
  const trio = ctx.marcarNaoDuplicados(undefined, ['m1', 'm2', 'm4']);
  assert.equal(ctx.gruposPossiveisDuplicados(itens, trio).length, 0, 'subconjunto do trio nao reaponta');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.podarMarcasNaoDuplicados(trio, ['m1', 'm2']))), [{ids: ['m1', 'm2']}]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.podarMarcasNaoDuplicados(trio, ['m1']))), [], 'orfao total some');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.desmarcarNaoDuplicados(trio, ['m1', 'm2']))), [], 'desfazer pelo conjunto podado remove a marca');
  // Entrada maliciosa/quebrada não quebra nem polui.
  assert.equal(ctx.normalizarNaoDuplicados('x'), undefined, 'ausente/invalido = undefined');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.normalizarNaoDuplicados([['__proto__', 'm1'], ['m1'], 'lixo', ['m2', 'm1', 'm1']]))), [{ids: ['m1', 'm2']}], 'legado array-de-arrays le e migra');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.normalizarNaoDuplicados([{ids: ['m2', 'm1']}]))), [{ids: ['m1', 'm2']}], 'formato canonico {ids}');
  assert.equal({}.polluted, undefined);
});

teste('NAODUP-2: marca sobrevive a sync (mescla), backup round-trip e aparelho antigo nao apaga', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const marcas = [{ids: ['m1', 'm2']}];
  // Perfil: presente preserva (mesmo vazio), ausente continua ausente.
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.limparPerfilMinimo({naoDuplicados: marcas}))), {naoDuplicados: marcas});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.limparPerfilMinimo({naoDuplicados: []}))), {naoDuplicados: []});
  assert.ok(!Object.hasOwn(ctx.limparPerfilMinimo({coresAbas: {}}), 'naoDuplicados'), 'ausente nao inventa campo');
  // Mescla de sync: marca nova num aparelho chega no outro.
  const dados = perfil => ({edicoes: {}, novos: [], capas: {}, colecoes: [], perfil, fontes: {}});
  const baseD = dados({});
  const localD = dados({naoDuplicados: marcas});
  const r = ctx.syncMesclar(baseD, localD, dados({}),
    ctx.syncCarimbar(baseD, localD, 1000, {}), {});
  assert.deepEqual(JSON.parse(JSON.stringify(r.dados.perfil.naoDuplicados)), marcas, 'marca mescla entre aparelhos');
  // Backup: exporta e importa de volta; backup antigo sem o campo preserva.
  const backup = ctx.montarBackup({edicoes: {}, novos: [], capas: {}, fontes: {}, perfil: {naoDuplicados: marcas}, colecoes: [], conquistas: {}, conquistasCfg: {}});
  assert.deepEqual(JSON.parse(JSON.stringify(backup.perfil.naoDuplicados)), marcas, 'backup leva a marca');
  const limpos = ctx.sanitizarDadosEntrada(backup, {}).dados;
  assert.deepEqual(JSON.parse(JSON.stringify(limpos.perfil.naoDuplicados)), marcas, 'importacao le a marca');
  ctx.__set({perfil: {naoDuplicados: marcas}, conquistasSync: {}, conquistasCfg: ctx.__get('conquistasCfg')});
  ctx.aplicarDadosBackup({versao: 2, escalaNotas: 10, edicoes: {}, novos: [], capas: {}, perfil: {coresAbas: {}}, colecoes: []}, {confirmar: () => true});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__get('perfil').naoDuplicados)), marcas, 'backup antigo nao apaga marcas');
  // Aparelho antigo via sync: remoto sem o campo nao apaga a marca local.
  ctx.__set({
    perfil: {naoDuplicados: marcas},
    syncBase: dados({naoDuplicados: marcas}),
    syncCarimbos: {}, novos: [], edicoes: {}, capas: {}, colecoes: []
  });
  ctx.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}, syncMeta: {carimbos: {}}});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__get('perfil').naoDuplicados)), marcas, 'remoto antigo sem campo nao deleta a marca');
});


teste('NESTED-1: payload real com naoDuplicados legado nao quebra o Firestore (nested arrays)', async () => {
  // O fake recusa igual ao SDK real.
  assert.throws(() => validarFirestoreFake({perfil: {naoDuplicados: [['m1', 'm2']]}}), /Nested arrays/);
  assert.throws(() => validarFirestoreFake({x: undefined}), /undefined/);
  assert.throws(() => validarFirestoreFake({x: NaN}), /NaN/);
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  // Estado local legado (formato que travou o sync do Pedro) + campo
  // desconhecido aninhado: envio real tem que sair valido e sem perda.
  const estado = () => ({
    edicoes: {m1: {s: 'Jogando', futuro: [[1, 2]]}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}, {key: 'm2', id: 'm2', c: 'jogo', t: 'Hades'}],
    capas: {}, colecoes: [{id: 'c1', nome: 'C', itens: ['m1'], futuro: [['x']]}],
    perfil: {naoDuplicados: [['m2', 'm1']]}, fontes: {}
  });
  let payload = null;
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false,
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: est.novos, edicoes: est.edicoes, capas: {}, colecoes: est.colecoes,
    perfil: est.perfil, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload, 'payload enviado');
  assert.deepEqual(payload.perfil.naoDuplicados, [{ids: ['m1', 'm2']}], 'legado migra pro formato canonico no envio');
  assert.deepEqual(payload.edicoes.m1.futuro, [{itens: [1, 2]}], 'desconhecido aninhado embrulhado, nao derruba o envio');
  assert.equal(ctx.__get('syncUltimoErro'), '', 'sync volta sozinho, sem erro');
  // E o formato novo volta lido igual (round-trip remoto -> local).
  const lido = ctx.limparPerfilMinimo(payload.perfil);
  assert.deepEqual(JSON.parse(JSON.stringify(lido.naoDuplicados)), [{ids: ['m1', 'm2']}]);
});


/* ---------- IndexedDB (js/persistencia.js) com fake em memória ---------- */
function criarIdbFake(opcoes = {}){
  const dados = opcoes.dados || new Map();
  const estado = {dados, falharPut: opcoes.falharPut || null, segurar: false, segurados: []};
  const pedido = resultado => {
    const r = {result: resultado, error: null, onsuccess: null, onerror: null};
    queueMicrotask(() => r.onsuccess && r.onsuccess());
    return r;
  };
  const transacao = (storeNome, modo) => {
    const tx = {error: null, oncomplete: null, onerror: null, onabort: null, _ops: []};
    const store = {
      put: (raw, k) => { tx._ops.push(['put', k, raw]); return pedido(k); },
      delete: k => { tx._ops.push(['delete', k]); return pedido(undefined); },
      getAllKeys: () => pedido([...dados.keys()]),
      getAll: () => pedido([...dados.values()])
    };
    tx.objectStore = () => store;
    tx.abort = () => { tx.error = new Error('abort'); queueMicrotask(() => tx.onabort && tx.onabort()); };
    queueMicrotask(() => {
      const executar = () => {
        for (const [op, k, raw] of tx._ops) {
          if (op === 'put' && estado.falharPut && estado.falharPut(k, raw)) {
            tx.error = new Error('QuotaExceededError');
            if (tx.onerror) tx.onerror();
            return;
          }
        }
        for (const [op, k, raw] of tx._ops) {
          if (op === 'put') dados.set(k, raw); else dados.delete(k);
        }
        if (tx.oncomplete) tx.oncomplete();
      };
      if (estado.segurar && modo === 'readwrite') estado.segurados.push(executar); else executar();
    });
    return tx;
  };
  const db = {
    objectStoreNames: {contains: () => true},
    createObjectStore: () => ({}),
    transaction: transacao,
    close: () => {},
    onversionchange: null
  };
  const indexedDB = {open: () => {
    const req = {result: db, error: null, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null};
    queueMicrotask(() => {
      if (opcoes.falharAbrir) { req.error = new Error('IndexedDB bloqueado'); req.onerror && req.onerror(); }
      else req.onsuccess && req.onsuccess();
    });
    return req;
  }};
  return {indexedDB, dados, estado,
    liberar: () => { estado.segurar = false; estado.segurados.splice(0).forEach(f => f()); }};
}
function criarLsFake(inicial = {}, opcoes = {}){
  const store = new Map(Object.entries(inicial));
  return {
    store,
    get length(){ return store.size; },
    key: i => [...store.keys()][i] || null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (opcoes.falharSet && opcoes.falharSet(k)) throw new Error('QuotaExceededError');
      store.set(k, String(v));
    },
    removeItem: k => { store.delete(k); }
  };
}
async function criarContextoPersistencia({lsInicial = {}, lsFake = null, lsOpcoes = {}, idb = null,
    arquivos = ['js/core.js', 'js/syncmerge.js', 'js/firebase.js', 'js/extras.js']} = {}){
  const ls = lsFake || criarLsFake(lsInicial, lsOpcoes);
  const dotEl = {dataset: {state: 'off'}};
  const btnEl = {title: '', setAttribute: () => {}};
  const toastEl = {textContent: '', classList: {add: () => {}, remove: () => {}}};
  const ctx = {
    console, Intl, TextEncoder, TextDecoder, Date, AbortController, setTimeout, clearTimeout, queueMicrotask,
    navigator: {onLine: true},
    document: {
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}},
      querySelector: () => null,
      getElementById: id => id === 'syncDot' ? dotEl : (id === 'abrirConfig' ? btnEl : (id === 'toast' ? toastEl : null)),
      addEventListener: () => {},
      visibilityState: 'visible'
    },
    localStorage: ls,
    getComputedStyle: () => ({getPropertyValue: () => '#7ab8a3'}),
    CAPAS_KEY: 'hub-midias-capas-v1', FONTES_KEY: 'hub-midias-fontes-v1',
    capas: {}, configFontes: {},
    normalizarFontes: () => {}, gravarFontes: () => true, montarFontes: () => {},
    render: () => {}, modalAberto: () => false, modalKey: null,
    tituloHubAtual: () => 'Hub',
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
  };
  if (idb) ctx.indexedDB = idb.indexedDB;
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/persistencia.js'), 'utf8'), ctx, {filename: 'js/persistencia.js'});
  ctx.__info = await ctx.HubPersistencia.pronto;
  for (const f of arquivos) vm.runInContext(readFileSync(join(raiz, f), 'utf8'), ctx, {filename: f});
  ctx.__ls = ls;
  ctx.__dot = dotEl;
  ctx.__set = obj => {
    ctx.__tmp = obj;
    vm.runInContext(Object.keys(obj).map(k => `${k} = __tmp.${k};`).join(' '), ctx);
  };
  ctx.__get = nome => vm.runInContext(nome, ctx);
  return ctx;
}
const dormirTeste = ms => new Promise(r => setTimeout(r, ms));

teste('IDB-1: migracao localStorage->IndexedDB sem perda, limpa grandes e mantem pequenos/segredos', async () => {
  const novos = [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Jogando'}];
  const edicoes = {m1: {s: 'Zerado', n: 10}};
  const lsInicial = {
    'hub-midias-novos-v1': JSON.stringify(novos),
    'hub-midias-edicoes-v1': JSON.stringify(edicoes),
    'hub-midias-capas-v1': JSON.stringify({m1: {u: 'https://x/y.jpg'}}),
    'hub-midias-perfil-v1': JSON.stringify({naoDuplicados: [['m1', 'm2']]}),
    'hub-midias-conquistas-v1': JSON.stringify({'10': {n: 'Hades', tot: 2, done: 1, ult: 5}}),
    'hub-sync-base-v1': JSON.stringify({edicoes, novos, capas: {}, colecoes: [], perfil: {}, fontes: {}}),
    'hub-sync-carimbos-v1': JSON.stringify({'edicoes|m1|s': 123}),
    'hub-midias-prefs-v1': JSON.stringify({tema: 'oled'}),
    'hub-midias-chaves-v1': JSON.stringify({tmdb: 'SEGREDO'}),
    'hub-psn-key-v1': 'SEGREDO2'
  };
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({lsInicial, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  for (const k of ['hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
      'hub-midias-perfil-v1', 'hub-midias-conquistas-v1', 'hub-sync-base-v1', 'hub-sync-carimbos-v1']) {
    assert.equal(ctx.__ls.store.has(k), false, k + ' saiu do localStorage');
    assert.equal(idb.dados.get(k), lsInicial[k], k + ' chegou igual no IndexedDB');
  }
  assert.ok(ctx.__ls.store.has('hub-persistencia-idb-v1'), 'marcador gravado');
  assert.equal(ctx.__ls.store.get('hub-midias-prefs-v1'), lsInicial['hub-midias-prefs-v1'], 'prefs fica no localStorage');
  assert.equal(ctx.__ls.store.get('hub-midias-chaves-v1'), lsInicial['hub-midias-chaves-v1'], 'chaves de API ficam no localStorage');
  assert.equal(ctx.__ls.store.get('hub-psn-key-v1'), 'SEGREDO2', 'psnKey fica no localStorage');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__get('edicoes'))), edicoes, 'core leu do cache hidratado');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__get('novos'))), novos);
  // Diagnóstico mostra onde mora e o tamanho.
  const diag = ctx.coletarDiagnostico();
  assert.equal(diag.armazenamentoLocal.modo, 'indexeddb');
  assert.ok(diag.armazenamentoLocal.bytesIndexedDB > 0, 'bytes no IndexedDB');
  assert.ok(diag.armazenamentoLocal.maioresChaves.some(c => c.onde === 'IndexedDB'));
  assert.ok(!JSON.stringify(diag).includes('SEGREDO'), 'diagnostico sem segredos');
  // Edição nova vai pro IDB e sobrevive a reload (novo contexto, mesmo IDB/LS).
  ctx.__set({edicoes: {m1: {s: 'Platinado', n: 10}}});
  assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', ctx.__get('edicoes')), true);
  assert.equal(await ctx.HubPersistencia.confirmar(), true, 'escrita confirmada');
  const ctx2 = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctx2.__info.modo, 'indexeddb');
  assert.equal(ctx2.__get('edicoes').m1.s, 'Platinado', 'reload le a edicao do IndexedDB');
});

teste('IDB-2: fallback integro sem IndexedDB e com IndexedDB bloqueado', async () => {
  const lsInicial = {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})};
  for (const idb of [null, criarIdbFake({falharAbrir: true})]) {
    const ctx = await criarContextoPersistencia({lsInicial, idb});
    assert.equal(ctx.__info.modo, 'localStorage', 'fallback pro localStorage');
    assert.equal(ctx.__ls.store.get('hub-midias-edicoes-v1'), lsInicial['hub-midias-edicoes-v1'], 'nada foi tocado');
    assert.equal(ctx.__ls.store.has('hub-persistencia-idb-v1'), false, 'sem marcador');
    assert.equal(ctx.__get('edicoes').m1.s, 'Jogando');
    assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}}), true);
    assert.equal(JSON.parse(ctx.__ls.store.get('hub-midias-edicoes-v1')).m1.s, 'Zerado', 'grava no localStorage');
    assert.equal(ctx.coletarDiagnostico().armazenamentoLocal.modo, 'localStorage', 'diagnostico mostra o fallback');
  }
});

teste('IDB-3: reload no meio da escrita nao perde o antigo nem inventa o novo', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  idb.estado.segurar = true; // transação em voo, sem commit
  ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}});
  const confirmacao = ctx.HubPersistencia.confirmar();
  const estadoConfirmacao = await Promise.race([
    confirmacao.then(() => 'confirmou'), dormirTeste(40).then(() => 'pendente')]);
  assert.equal(estadoConfirmacao, 'pendente', 'confirmacao espera o commit');
  const ctxReload = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctxReload.__get('edicoes').m1.s, 'Jogando', 'reload antes do commit ve o valor antigo integro');
  idb.liberar();
  assert.equal(await confirmacao, true, 'commit confirma');
  const ctxDepois = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctxDepois.__get('edicoes').m1.s, 'Zerado', 'depois do commit o reload ve o novo');
});

teste('IDB-4: quota cheia no IDB agenda envio, base nao avanca, recuperacao limpa o erro', async () => {
  let bloquearEdicoes = false;
  const idb = criarIdbFake({falharPut: k => bloquearEdicoes && k === 'hub-midias-edicoes-v1'});
  const baseInicial = {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const ctx = await criarContextoPersistencia({
    lsInicial: {
      'hub-midias-novos-v1': JSON.stringify(baseInicial.novos),
      'hub-midias-edicoes-v1': JSON.stringify(baseInicial.edicoes),
      'hub-sync-base-v1': JSON.stringify(baseInicial)
    }, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  const setCalls = [];
  ctx.__set({
    fbDocRef: {set: async dados => { validarFirestoreFake(dados); setCalls.push(dados); }},
    fbDocPronto: false, fbUidAtual: 'u1', syncBase: JSON.parse(JSON.stringify(baseInicial))
  });
  bloquearEdicoes = true;
  ctx.__set({edicoes: {m1: {s: 'Zerado', n: 10}}});
  ctx.gravarJSON('hub-midias-edicoes-v1', ctx.__get('edicoes'));
  assert.equal(ctx.__get('fbPendente'), true, 'edicao agenda envio mesmo sem conseguir persistir');
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), false, 'confirmacao falha com quota cheia');
  assert.ok(ctx.chavesNaoPersistidas().includes('hub-midias-edicoes-v1'), 'chave marcada');
  assert.ok(ctx.coletarDiagnostico().avisos.some(a => /cheio|persist/i.test(a)), 'diagnostico mostra o erro');
  // Envio acontece (nuvem recebe), mas a base NÃO avança sem persistência.
  ctx.__set({fbDocPronto: true});
  ctx.enviarAgora();
  await dormirTeste(60);
  assert.ok(setCalls.length >= 1, 'envio pra nuvem aconteceu');
  assert.equal(ctx.__get('syncBase').edicoes.m1.s, 'Jogando', 'base em memoria nao avancou');
  assert.equal(JSON.parse(idb.dados.get('hub-sync-base-v1')).edicoes.m1.s, 'Jogando', 'base persistida nao avancou');
  assert.notEqual(ctx.__dot.dataset.state, 'ok', 'sync nao fica verde');
  // Recuperação: libera a quota, confirmação regrava e o erro some.
  bloquearEdicoes = false;
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true, 'retry persiste');
  assert.equal(ctx.chavesNaoPersistidas().length, 0, 'marcas limpas');
  assert.equal(ctx.__get('window.__erroArmazenamento'), undefined, 'erro de quota limpo');
  assert.ok(!ctx.coletarDiagnostico().avisos.some(a => /cheio/i.test(a)), 'diagnostico sem aviso de quota');
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Zerado', 'edicao persistiu no IDB');
});

teste('IDB-5: aplicarRemoto so avanca a base com escrita confirmada (reload coerente)', async () => {
  let bloquear = false;
  const idb = criarIdbFake({falharPut: k => bloquear && k === 'hub-midias-edicoes-v1'});
  const baseInicial = {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J1'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const ctx = await criarContextoPersistencia({
    lsInicial: {
      'hub-midias-novos-v1': JSON.stringify(baseInicial.novos),
      'hub-midias-edicoes-v1': JSON.stringify(baseInicial.edicoes),
      'hub-sync-base-v1': JSON.stringify(baseInicial)
    }, idb});
  const remoto = {escalaNotas: 10, edicoes: {m1: {s: 'Zerado', n: 9}}, novos: baseInicial.novos,
    capas: {}, colecoes: [], perfil: {}, fontes: {}, syncMeta: {carimbos: {}}};
  bloquear = true;
  ctx.aplicarRemoto(JSON.parse(JSON.stringify(remoto)));
  await dormirTeste(60);
  assert.equal(ctx.__get('syncBase').edicoes.m1.s, 'Jogando', 'base nao avanca sem persistir os dados');
  assert.equal(JSON.parse(idb.dados.get('hub-sync-base-v1')).edicoes.m1.s, 'Jogando', 'base persistida intacta');
  bloquear = false;
  ctx.aplicarRemoto(JSON.parse(JSON.stringify(remoto)));
  await dormirTeste(60);
  assert.equal(ctx.__get('syncBase').edicoes.m1.s, 'Zerado', 'com escrita confirmada a base avanca');
  assert.equal(JSON.parse(idb.dados.get('hub-sync-base-v1')).edicoes.m1.s, 'Zerado');
  const ctxReload = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctxReload.__get('edicoes').m1.s, 'Zerado', 'reload: dados coerentes');
  assert.equal(ctxReload.__get('syncBase').edicoes.m1.s, 'Zerado', 'reload: base coerente com os dados');
});

teste('IDB-6: chave fora do mapa de sync nao trava base/retry nem prende o aviso', async () => {
  const idb = criarIdbFake({falharPut: k => k === 'hub-midias-fundos-v1'});
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  ctx.gravarJSON('hub-midias-fundos-v1', {m1: 'https://x/fundo.jpg'});
  await dormirTeste(30);
  assert.ok(ctx.chavesNaoPersistidas().includes('hub-midias-fundos-v1'), 'falha marcada');
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true, 'confirmacao dos dados de sync nao trava');
  assert.equal(ctx.chavesNaoPersistidas().length, 0, 'marca fora do mapa esquecida');
  assert.equal(ctx.__get('window.__erroArmazenamento'), undefined, 'aviso nao fica preso');
});

teste('IDB-7: quota cheia no localStorage agenda envio e erro limpa apos recuperacao', async () => {
  let bloquear = false;
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})},
    lsOpcoes: {falharSet: k => bloquear && k === 'hub-midias-edicoes-v1'},
    idb: null
  });
  assert.equal(ctx.__info.modo, 'localStorage');
  ctx.__set({fbDocRef: {set: async d => { validarFirestoreFake(d); }}, fbDocPronto: false, fbUidAtual: 'u1'});
  bloquear = true;
  assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}}), false, 'quota cheia retorna false');
  assert.equal(ctx.__get('fbPendente'), true, 'mesmo assim agenda o envio');
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), false);
  ctx.__set({edicoes: {m1: {s: 'Zerado'}}});
  bloquear = false;
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true, 'retry persiste apos liberar');
  assert.equal(ctx.chavesNaoPersistidas().length, 0);
  assert.equal(ctx.__get('window.__erroArmazenamento'), undefined, 'erro limpo do diagnostico');
  assert.equal(JSON.parse(ctx.__ls.store.get('hub-midias-edicoes-v1')).m1.s, 'Zerado');
});

teste('SAUDE-1: secoes empilham em largura total e botao tem cara de botao', () => {
  const css = readFileSync(join(raiz, 'css/base.css'), 'utf8');
  assert.ok(!/^"/m.test(css), 'nenhuma aspa perdida invalidando regra do CSS');
  assert.ok(/\.saude-acc\{grid-column:1\/-1/.test(css), 'accordion da Saude ocupa a linha inteira do #grid');
  assert.ok(/\.saude-dup-cab \.btn[^{]*\{[^}]*background:var\(--surface-2\)/.test(css), 'botao com superficie de botao');
  const catalogo = readFileSync(join(raiz, 'js/catalogo.js'), 'utf8');
  assert.ok(catalogo.includes('class="btn" data-nao-duplicados='), 'Nao sao duplicados usa .btn');
  assert.ok(catalogo.includes('class="btn" data-desfazer-nao-duplicados='), 'Desfazer usa .btn');
});

/* ---------- etapa 2: bordas médias (guarda/hasOwn/schema/import/poda) ---------- */
teste('ETAPA2-A: guarda metade/salami-pico/bases pequenas/ambos-zerados', () => {
  const ctx = carregar('js/syncmerge.js');
  const mkNovos = n => Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}));
  const dados = n => ({edicoes: {}, novos: mkNovos(n), capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const tomb = (de, ate) => Object.fromEntries(
    Array.from({length: de - ate}, (_, i) => [`novos|k${ate + i}|__excluido`, 1000]));

  // Metade num passo alerta; 100->51 ainda não (pico segura o próximo passo)
  assert.ok(ctx.aplicarGuardaEncolhimento(dados(100), dados(50), dados(100), {}).alertas
    .some(a => a.secao === 'novos' && a.lado === 'local'), '100->50 sem tombstones alerta');
  const passo1 = ctx.aplicarGuardaEncolhimento(dados(100), dados(51), dados(100), {});
  assert.equal(passo1.alertas.length, 0, '100->51 nao alerta ainda');
  assert.equal(passo1.picos.novos, 100, 'pico lembra os 100');
  // Salami: base ja avancou pra 51, tombstones so do ultimo passo nao furam o pico
  const salami = ctx.aplicarGuardaEncolhimento(dados(51), dados(26), dados(51),
    {carimbosLocal: tomb(51, 26), picos: passo1.picos});
  assert.ok(salami.alertas.some(a => a.secao === 'novos'), 'salami 100->51->26 alerta pelo pico');
  // Queda coberta a partir da base reancora o pico (exclusao legitima nao alerta pra sempre)
  const coberta = ctx.aplicarGuardaEncolhimento(dados(12), dados(2), dados(12),
    {carimbosLocal: tomb(12, 2), picos: {novos: 12}});
  assert.equal(coberta.alertas.length, 0);
  assert.equal(coberta.picos.novos, 2, 'pico reancorado no tamanho atual');
  // Bases pequenas proporcionais
  assert.ok(ctx.aplicarGuardaEncolhimento(dados(9), dados(2), dados(9), {}).alertas.length, '9->2 alerta');
  assert.ok(ctx.aplicarGuardaEncolhimento(dados(1), dados(0), dados(1), {}).alertas.length, '1->0 sem tombstone alerta');
  assert.equal(ctx.aplicarGuardaEncolhimento(dados(1), dados(0), dados(1),
    {carimbosLocal: tomb(1, 0)}).alertas.length, 0, '1->0 com tombstone (apagar o ultimo) nao pede destrave');
  assert.equal(ctx.aplicarGuardaEncolhimento(null, dados(0), dados(5), {}).alertas
    .filter(a => a.secao === 'novos').length, 0, 'aparelho novo sem base nao tem falso positivo');
  // Ambos zerados com base cheia restaura da base (dados + cfg)
  const cfgCheia = {ocultos: ['10'], destravados: {}, travados: {}, removidos: {'20': 5}, banners: {}};
  const cfgVazia = {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}};
  const ambos = ctx.aplicarGuardaEncolhimento(dados(5), dados(0), dados(0),
    {baseCfg: cfgCheia, localCfg: cfgVazia, remotoCfg: cfgVazia});
  assert.equal(ambos.restaurar.novos.length, 5, 'ambos zerados restaura novos da base');
  assert.deepEqual([...ambos.restaurarCfg.ocultos], ['10'], 'ambos zerados restaura cfg da base');
  const ambosLegit = ctx.aplicarGuardaEncolhimento(dados(2), dados(0), dados(0),
    {carimbosLocal: tomb(2, 0), carimbosRemoto: tomb(2, 0)});
  assert.equal(ambosLegit.restaurar.novos, undefined, 'ambos zerados com tombstones dos dois lados e exclusao legitima');

  // Integracao: aplicarRemoto com ambos zerados mantem biblioteca e marcas
  const ctxApp = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctxApp);
  ctxApp.__set({
    syncBase: dados(3), syncUltimoLocal: dados(3),
    syncBaseConqCfg: structuredClone(cfgCheia),
    conquistasCfg: structuredClone(cfgVazia),
    novos: [], edicoes: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxApp.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    conquistasCfg: structuredClone(cfgVazia)});
  assert.equal(ctxApp.__get('novos').length, 3, 'ambos zerados nao apaga a biblioteca');
  assert.deepEqual([...ctxApp.__get('conquistasCfg').ocultos], ['10'], 'ambos zerados nao apaga marcas');
});

teste('ETAPA2-B: hasOwn em conquistas/cfg (toString/constructor/__proto__ nao somem)', () => {
  const ctx = criarContextoConquistas();
  const sync = JSON.parse('{"toString":{"n":"TS","tot":2,"done":1,"ult":10},"constructor":{"n":"CT","tot":3,"done":3,"ult":10},"__proto__":{"n":"PP","tot":1,"done":0,"ult":10}}');
  ctx.__set({
    conquistasSync: sync, steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  ctx.invalidarCacheConquistas();
  assert.equal(ctx.conquistaDe('toString')?.n, 'TS', 'jogo toString nao some');
  assert.equal(ctx.conquistaDe('constructor')?.n, 'CT', 'jogo constructor nao some');
  assert.equal(ctx.conquistaDe('__proto__')?.n, 'PP', 'jogo __proto__ nao some');
  assert.equal({}.n, undefined, 'Object.prototype intacto');

  // mesclarConqCfg: sem NaN, sem troca de prototipo, chave propria preservada
  const ctxS = carregar('js/syncmerge.js');
  const cfgA = JSON.parse('{"ocultos":[],"destravados":{},"travados":{},"removidos":{"__proto__":"lixo","toString":100},"banners":{}}');
  const cfgB = JSON.parse('{"ocultos":[],"destravados":{},"travados":{},"removidos":{"__proto__":200,"toString":"lixo"},"banners":{}}');
  const mesclada = ctxS.mesclarConqCfg(null, cfgA, cfgB);
  assert.equal(Object.hasOwn(mesclada.removidos, '__proto__'), true);
  assert.equal(mesclada.removidos['__proto__'], 200);
  assert.equal(mesclada.removidos.toString, 100, 'sem NaN na mescla de removidos');
  assert.ok(Object.getPrototypeOf(mesclada.removidos) !== null, 'prototipo nao trocado');

  // normalizarConqCfg sanitiza de verdade e preserva desconhecido com teto
  const norm = ctx.normalizarConqCfg(JSON.parse(
    '{"ocultos":["10","10","toString"],"removidos":{"toString":5,"x":"lixo","y":-1},' +
    '"destravados":{"toString":{"0":100,"lixo":1,"1":"x"}},"banners":{"toString":"javascript:alert(1)","10":"https://b/x.jpg"},' +
    '"campoNovo":{"a":1},"psnKey":"segredo"}'));
  assert.deepEqual([...norm.ocultos], ['10', 'toString']);
  assert.equal(norm.removidos.toString, 5);
  assert.equal(norm.removidos.x, undefined);
  assert.equal(norm.destravados.toString['0'], 100);
  assert.equal(norm.destravados.toString.lixo, undefined);
  assert.equal(Object.hasOwn(norm.banners, 'toString'), false, 'banner javascript fora');
  assert.equal(norm.campoNovo.a, 1, 'desconhecido da cfg preservado');
  assert.equal(norm.psnKey, 'segredo', 'psnKey local continua lida (nunca sincroniza)');

  // Restaurar conflito com entidade toString escreve no mapa, nao na funcao herdada
  const ctxE = {console, localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
    document: {getElementById: () => null, addEventListener: () => {}}};
  ctxE.window = ctxE;
  vm.createContext(ctxE);
  vm.runInContext(readFileSync(join(raiz, 'js/syncmerge.js'), 'utf8'), ctxE);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctxE);
  ctxE.edicoes = {}; ctxE.capas = {}; ctxE.perfil = {}; ctxE.configFontes = {};
  ctxE.novos = []; ctxE.colecoes = []; ctxE.ITEMS = [];
  ctxE.syncConflitos = [{caminho: 'edicoes|toString|s', local: 'Jogando', remoto: 'Zerado', vencedor: 'remoto', em: Date.now()}];
  ctxE.gravarEdicoes = () => {}; ctxE.gravarJSON = () => true; ctxE.gravarFontes = () => {};
  ctxE.recarregarItens = () => {}; ctxE.toast = () => {}; ctxE.esc = s => String(s ?? '');
  ctxE.CAPAS_KEY = 'cp'; ctxE.PERFIL_KEY = 'pf'; ctxE.NOVOS_KEY = 'nv'; ctxE.COLECOES_KEY = 'cl';
  ctxE.restaurarConflito(0);
  assert.equal(Object.hasOwn(ctxE.edicoes, 'toString'), true);
  assert.equal(ctxE.edicoes.toString.s, 'Jogando', 'valor perdedor restaurado na entidade toString');

  // remapearMapa com destino __proto__ seguro
  const ctxI = carregar('js/ids.js');
  const r = ctxI.migrarIdsDados({
    novos: [{c: 'jogo', t: 'X', key: 'jogo|X', id: '__proto__'}],
    edicoes: {'jogo|X': {s: 'Jogando'}}, capas: {}, colecoes: [], perfil: {}
  });
  assert.equal(Object.hasOwn(r.dados.edicoes, '__proto__'), true);
  assert.equal(r.dados.edicoes['__proto__'].s, 'Jogando');
  assert.ok(Object.getPrototypeOf(r.dados.edicoes) !== null, 'prototipo nao trocado');
});

teste('ETAPA2-C: tetos no schema, campo com |, colecao id invalido, extensivel', () => {
  const ctx = carregar('js/concluidas.js');
  const desconhecidos = {};
  for (let i = 0; i < 2000; i++) desconhecidos['campo' + i] = 'x'.repeat(1000);
  const {dados} = ctx.sanitizarDadosEntrada({
    escalaNotas: 10,
    edicoes: {},
    novos: [{c: 'jogo', t: 'BG3', key: 'm1', id: 'm1', 'a|b': 'corrompe', psnKey: 'segredo', ...desconhecidos}],
    capas: {m1: {u: 'https://x/y.jpg', lixo: 'z'.repeat(5000)}, m2: 42, m3: 'javascript:alert(1)'},
    colecoes: [
      {id: 123, nome: {x: 1}, itens: 'abc'},
      {id: 'c1', nome: 'RPGs', itens: 'm1', cor: '#123456'}
    ],
    perfil: {coresAbas: {jogo: '#111111'}, nome: 'Social', campoNovo: 'preserva'},
    fontes: {ordem: ['tmdb', 'fonteNova'], on: {tmdb: true, fonteNova: false}, campoNovo: 7}
  });
  const item = dados.novos[0];
  assert.ok(JSON.stringify(item).length < 20000, 'desconhecidos com teto nao recriam documento gigante');
  assert.equal(Object.hasOwn(item, 'a|b'), false, 'campo com | rejeitado');
  assert.equal(Object.hasOwn(item, 'psnKey'), false, 'segredo desconhecido nao preservado');
  assert.equal(dados.capas.m1.u, 'https://x/y.jpg');
  assert.ok(JSON.stringify(dados.capas.m1).length < 3000, 'capa com teto');
  assert.equal(dados.capas.m2, undefined, 'capa tipo errado fora');
  assert.equal(dados.capas.m3, undefined, 'capa javascript fora');
  assert.equal(dados.colecoes.length, 2, 'colecao com id invalido nao some');
  assert.ok(typeof dados.colecoes[0].id === 'string' && dados.colecoes[0].id.length > 0);
  assert.deepEqual([...dados.colecoes[0].itens], [], 'itens string vira lista vazia');
  dados.colecoes[0].itens.push('m1');
  assert.ok(dados.colecoes[0].itens.includes('m1'), 'push/includes seguros');
  assert.deepEqual([...dados.colecoes[1].itens], [], 'itens string da colecao valida sanitizado');
  assert.equal(dados.colecoes[1].cor, '#123456', 'desconhecido da colecao preservado');
  assert.equal(dados.perfil.campoNovo, 'preserva', 'perfil extensivel');
  assert.equal(dados.perfil.nome, undefined, 'campo social legado fora');
  assert.ok(dados.fontes.ordem.includes('fonteNova'), 'fonte desconhecida preservada na ordem');
  assert.equal(dados.fontes.on.fonteNova, false);
  assert.equal(dados.fontes.campoNovo, 7, 'fontes extensivel');

  // Conquistas: lista absurda nao recria documento >1 MiB, resumo fica
  const ctxF = criarContextoConquistas();
  const achsGigante = JSON.stringify(Array.from({length: 2000}, (_, i) => ['A' + i, 'd'.repeat(400), '', '', 0, 1, 100]));
  const conq = ctxF.sanitizarConquistasParaSync({
    '100': {n: 'Jogo', tot: 2000, done: 1500, ult: 10, achsStr: achsGigante, campoNovo: 'ok', token: 'segredo'}
  });
  assert.equal(conq['100'].done, 1500, 'resumo acumulativo fica');
  assert.ok(!conq['100'].achsStr || conq['100'].achsStr.length <= 512 * 1024, 'achsStr com teto por jogo');
  assert.equal(conq['100'].campoNovo, 'ok');
  assert.equal(conq['100'].token, undefined, 'segredo fora das conquistas');

  // Colecao com id invalido no sync nao e deletada nem propaga delecao
  const ctxApp = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctxApp);
  const colLocal = ctx.sanitizarColecoes([{id: 123, nome: 'RPGs', itens: ['m1']}])[0];
  const baseDados = {edicoes: {}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
    capas: {}, colecoes: [colLocal], perfil: {}, fontes: {}};
  ctxApp.__set({
    syncBase: structuredClone(baseDados), syncUltimoLocal: structuredClone(baseDados),
    novos: structuredClone(baseDados.novos), edicoes: {}, colecoes: [structuredClone(colLocal)],
    perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxApp.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: structuredClone(baseDados.novos),
    capas: {}, colecoes: [{id: 123, nome: 'RPGs', itens: ['m1']}], perfil: {}, fontes: {}});
  assert.equal(ctxApp.__get('colecoes').length, 1, 'colecao id invalido sobrevive ao sync');
  assert.equal(ctxApp.__get('colecoes')[0].id, colLocal.id, 'id deterministico igual nos dois aparelhos');
});

teste('ETAPA2-D: import atomico, carga local tipo errado, secao ausente', async () => {
  // Import atomico: falha de escrita no meio nao deixa estado misto
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const antes = {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
    capas: {}, colecoes: [], perfil: {}, configFontes: {ordem: ['tmdb'], on: {}}};
  ctx.__set({...structuredClone(antes), conquistasSync: {}, syncCarimbos: {}, syncUltimoLocal: structuredClone(antes)});
  const gravarOriginal = ctx.gravarJSON;
  ctx.__set({gravarJSON: (k, v) => k === 'cp' ? false : gravarOriginal(k, v)});
  const backup = {versao: 2, escalaNotas: 10, exportado: '2026-12-01T00:00:00.000Z',
    edicoes: {m2: {s: 'Zerado'}}, novos: [{key: 'm2', id: 'm2', c: 'livro', t: 'Duna'}],
    capas: {m2: {u: 'https://x/y.jpg'}}, colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasCfg: null};
  const resFalha = ctx.aplicarDadosBackup(structuredClone(backup), {confirmar: () => true});
  assert.equal(resFalha.ok, false, 'falha no meio reporta ok:false');
  assert.equal(ctx.__get('novos')[0].key, 'm1', 'rollback mantem biblioteca antiga');
  assert.equal(ctx.__get('edicoes').m1.s, 'Jogando', 'rollback mantem edicoes antigas');
  ctx.__set({gravarJSON: gravarOriginal});
  const resOk = ctx.aplicarDadosBackup(structuredClone(backup), {confirmar: () => true});
  assert.equal(resOk.ok, true);
  assert.equal(ctx.__get('novos')[0].key, 'm2', 'import valido aplica inteiro');

  // Carga local com tipo errado nao mata o boot
  const store = new Map([
    ['hub-midias-novos-v1', '"lixo"'],
    ['hub-midias-edicoes-v1', '[1,2]'],
    ['hub-midias-perfil-v1', '"x"'],
    ['hub-midias-prefs-v1', '{"tituloHub":42,"tagsRecentes":"x"}'],
    ['hub-midias-vistas-v1', '"x"']
  ]);
  const ctxCore = {
    console, Intl, TextEncoder, setTimeout, clearTimeout,
    navigator: {onLine: true},
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}},
      querySelector: () => null, getElementById: () => null, addEventListener: () => {}},
    localStorage: {getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)},
    getComputedStyle: () => ({getPropertyValue: () => '#7ab8a3'})
  };
  ctxCore.window = ctxCore;
  vm.createContext(ctxCore);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctxCore);
  assert.deepEqual([...vm.runInContext('novos', ctxCore)], [], 'novos string vira lista vazia sem matar o boot');
  assert.deepEqual({...vm.runInContext('edicoes', ctxCore)}, {});
  assert.equal(vm.runInContext('tituloHubAtual()', ctxCore), 'Hub', 'prefs tipo errado sanitizado');
  assert.ok(vm.runInContext('window.__chavesCorrompidas.has("hub-midias-novos-v1")', ctxCore),
    'chave tipo errado marcada corrompida pra guarda');

  // Secao ausente no remoto != vazia: biblioteca de 1 item nao apaga
  const ctxApp = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctxApp);
  const base1 = {edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'BG3'}],
    capas: {}, colecoes: [{id: 'c1', nome: 'RPGs', itens: ['m1']}], perfil: {}, fontes: {}};
  ctxApp.__set({
    syncBase: structuredClone(base1), syncUltimoLocal: structuredClone(base1),
    novos: structuredClone(base1.novos), edicoes: structuredClone(base1.edicoes),
    colecoes: structuredClone(base1.colecoes), perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxApp.aplicarRemoto({escalaNotas: 10, edicoes: {m1: {s: 'Zerado', n: 10}}});
  assert.equal(ctxApp.__get('novos').length, 1, 'novos ausente nao apaga o unico item');
  assert.equal(ctxApp.__get('colecoes').length, 1, 'colecoes ausente nao apaga');
  assert.equal(ctxApp.__get('edicoes').m1.s, 'Zerado', 'secao presente aplica normalmente');
  // Presente vazio COM tombstone continua sendo exclusao legitima
  ctxApp.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {},
    syncMeta: {carimbos: {'novos|m1|__excluido': Date.now(), 'colecoes|c1|__excluido': Date.now()}}});
  assert.equal(ctxApp.__get('novos').length, 0, 'presente vazio com tombstone apaga (legitimo)');
});

teste('ETAPA2-E: poda de orfaos so com prova (tombstone/registro)', async () => {
  const ctxS = carregar('js/syncmerge.js');
  const poda = ctxS.podarOrfaosComTombstone(
    {novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'A'}],
     colecoes: [{id: 'c1', nome: 'RPGs', itens: ['m1', 'm2', 'm3']}]},
    {'novos|m2|__excluido': 1000});
  assert.deepEqual([...poda.dados.colecoes[0].itens], ['m1', 'm3'],
    'orfao com tombstone poda; sem tombstone fica (pode existir no outro aparelho)');

  // Registro de conquistas enviadas: orfao sai, atual fica
  const store = new Map([['hub-conq-enviadas-v1', JSON.stringify({velho: 'h1'})]]);
  const ctx = criarContextoConquistas({store});
  ctx.__set({
    conquistasSync: {'100': {n: 'Jogo', tot: 2, done: 1, ult: 10}},
    steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  const colFake = {doc: () => ({set: async d => { validarFirestoreFake(d); }, delete: async () => {}})};
  await ctx.enviarConquistasSeparadas(colFake);
  const registro = JSON.parse(store.get('hub-conq-enviadas-v1'));
  assert.equal(Object.hasOwn(registro, 'velho'), false, 'registro orfao podado');
  assert.ok(Object.hasOwn(registro, '100'), 'registro atual fica');

  // Registro de itens: tombstone velho (>90d) para de ser rastreado
  const store2 = new Map();
  const ctx2 = criarContextoConquistas({store: store2});
  const velho = Date.now() - 100 * 24 * 3600 * 1000;
  ctx2.__set({
    syncBase: {edicoes: {}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'A'}], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: [], edicoes: {}, capas: {}
  });
  const colItens = {doc: () => ({set: async d => { validarFirestoreFake(d); }, delete: async () => {}})};
  await ctx2.enviarItensSeparados(colItens,
    {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    {'novos|m1|__excluido': velho});
  const regItens = JSON.parse(store2.get('hub-itens-enviados-v1') || '{}');
  assert.equal(Object.hasOwn(regItens, 'm1'), false, 'tombstone velho sai do registro');
});


/* ---------- ETAPA 3: identidade das conquistas + performance ---------- */
teste('ETAPA3-A: Worker emite trophyId em a[8] e cliente usa como identidade (PSN antiga sem id migra)', async () => {
  // Worker real com fetch da Sony simulado: /trophies devolve a[8]=psn:<id>
  const workerSrc = readFileSync(join(raiz, 'psn-worker.js'), 'utf8').replace('export default {', 'globalThis.__worker = {');
  const ctxW = {console, URL, URLSearchParams, Response, Date, JSON, Math, Promise, Map, Set, String, Number, Boolean, Array, Object,
    fetch: async url => {
      const u = String(url);
      if (u.includes('/oauth/authorize')) return {ok: true, status: 302, headers: {get: h => h === 'location' ? 'com.scee.psxandroid.scecompcall://redirect?code=abc' : null}};
      if (u.includes('/oauth/token')) return {ok: true, status: 200, json: async () => ({access_token: 'tok', expires_in: 3600})};
      if (u.includes('/users/me/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, earned: true, earnedDateTime: '2026-01-01T00:00:00Z'},
        {trophyId: 1, earned: false}
      ]})};
      if (u.includes('/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, trophyName: 'Primeiro', trophyDetail: 'd', trophyIconUrl: 'https://i/0.png', trophyType: 'bronze'},
        {trophyId: 1, trophyName: 'Segundo', trophyDetail: 'd', trophyIconUrl: 'https://i/1.png', trophyType: 'platinum', trophyHidden: true}
      ]})};
      throw new Error('fetch inesperado: ' + u);
    }};
  ctxW.globalThis = ctxW;
  vm.createContext(ctxW);
  vm.runInContext(workerSrc, ctxW);
  const req = {method: 'GET', url: 'https://worker.example/trophies?id=NPWR12345_00&svc=trophy2',
    headers: {get: () => null}};
  const resp = await ctxW.__worker.fetch(req, {NPSSO: 'x'.repeat(64)});
  const dados = await resp.json();
  assert.equal(dados.ok, true);
  assert.equal(dados.achs[0][8], 'psn:0', 'trophyId vai em a[8] com prefixo psn:');
  assert.equal(dados.achs[1][8], 'psn:1');
  assert.equal(dados.achs[1][7], 'platinum', 'tipo continua em a[7]');

  // Cliente: lista PSN antiga sem identidade (nomes PT) x nova com trophyId
  // e DLC (nomes EN): adota a nova, transfere desbloqueios, tot = DLC.
  const ctxS = carregar('js/syncmerge.js');
  const antiga = Array.from({length: 10}, (_, i) => [`TrofeuPT_${i}`, '', '', '', 0, i < 7 ? 1 : 0, i < 7 ? 100 : 0, 'bronze']);
  const nova = Array.from({length: 12}, (_, i) => [`TrophyEN_${i}`, '', '', '', 0, 0, 0, 'bronze', `psn:${i}`]);
  const m = ctxS.mesclarEntradaConquista(
    {n: 'Jogo PSN', tot: 10, done: 7, ult: 100, psn: 1, achsStr: JSON.stringify(antiga)},
    {n: 'Jogo PSN', tot: 12, done: 0, ult: 200, psn: 1, achsStr: JSON.stringify(nova)}
  );
  const lista = JSON.parse(m.achsStr);
  assert.equal(m.tot, 12, 'migracao PSN adota lista com trophyId + DLC sem inflar');
  assert.equal(lista.filter(a => a[5]).length, 7, 'desbloqueios antigos transferem na migracao');
  assert.equal(lista[0][8], 'psn:0');

  // Com trophyId dos dois lados, nomes traduzidos casam por identidade.
  const ptId = Array.from({length: 10}, (_, i) => [`PT_${i}`, '', '', '', 0, i < 7 ? 1 : 0, 100, 'bronze', `psn:${i}`]);
  const enId = Array.from({length: 12}, (_, i) => [`EN_${i}`, '', '', '', 0, i === 9 ? 1 : 0, 300, 'bronze', `psn:${i}`]);
  const m2 = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 10, done: 7, ult: 100, achsStr: JSON.stringify(ptId)},
    {n: 'J', tot: 12, done: 1, ult: 300, achsStr: JSON.stringify(enId)}
  );
  assert.equal(m2.tot, 12);
  assert.equal(JSON.parse(m2.achsStr).filter(a => a[5]).length, 8, 'casamento por trophyId transfere o desbloqueio novo');
});

teste('ETAPA3-B: overrides por identidade com fallback legado (migra, nao desloca, sincroniza, manual vence)', () => {
  const ctx = criarContextoConquistas();
  const achs = [
    ['A', '', '', '', 0, 1, 10, '', 'API_A'],
    ['B', '', '', '', 0, 0, 0, '', 'API_B'],
    ['C', '', '', '', 0, 1, 30, '', 'API_C']
  ];
  ctx.__set({
    conquistasSync: {'100': {n: 'Jogo', tot: 3, done: 2, ult: 30, achsStr: JSON.stringify(achs)}},
    steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {'100': {'1': 555}}, travados: {'100': {'2': 1}},
      removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  // Migracao: marcas por indice ganham identidade, espelho legado fica.
  assert.equal(ctx.migrarOverridesIdentidade(ctx.conquistasMapaRaw()), true);
  let cfg = ctx.__get('conquistasCfg');
  assert.equal(cfg.destravadosId['100']['api_b'], 555, 'destravado legado migra para identidade');
  assert.equal(cfg.travadosId['100']['api_c'], 1, 'travado legado migra para identidade');
  assert.equal(cfg.destravados['100']['1'], 555, 'espelho por indice preservado p/ aparelho antigo');
  assert.equal(ctx.migrarOverridesIdentidade(ctx.conquistasMapaRaw()), false, 'migracao idempotente');

  // Uniao que anexa/desloca: lista reordenada + item novo no inicio nao
  // desloca as marcas (B continua destravado, C continua travado).
  const reordenada = [
    ['NovoDLC', '', '', '', 0, 0, 0, '', 'API_DLC'],
    ['C', '', '', '', 0, 1, 30, '', 'API_C'],
    ['B', '', '', '', 0, 0, 0, '', 'API_B'],
    ['A', '', '', '', 0, 1, 10, '', 'API_A']
  ];
  const ent = ctx.aplicarOverridesJogo('100', {n: 'Jogo', tot: 4, done: 2, ult: 30, achs: reordenada});
  assert.equal(ent.achs[1][5], 0, 'C travado por identidade mesmo mudando de indice');
  assert.equal(ent.achs[2][5], 1, 'B destravado por identidade mesmo mudando de indice');
  assert.equal(ent.achs[0][5], 0, 'item novo nao herda marca deslocada');

  // Toggle escreve identidade + espelho e remove o oposto dos dois.
  ctx.__set({feedbackUI: () => {}, renderConquistasDlg: () => {}, sincronizarPlatinadosConquistas: () => 0});
  ctx.toggleConquistaManual('100', 0); // A estava desbloqueada -> trava
  cfg = ctx.__get('conquistasCfg');
  assert.equal(cfg.travadosId['100']['api_a'], 1);
  assert.equal(cfg.travados['100']['0'], 1);
  ctx.toggleConquistaManual('100', 0); // destrava de novo
  cfg = ctx.__get('conquistasCfg');
  assert.equal(cfg.travadosId['100']?.['api_a'], undefined);
  assert.ok(cfg.destravadosId['100']['api_a'] > 0);
  assert.ok(cfg.destravados['100']['0'] > 0);

  // Sincroniza: mescla tres vias preserva identidade; aparelho antigo sem
  // o campo (sem base) nao apaga; normalizador valida e mantem.
  const ctxS = carregar('js/syncmerge.js');
  const cfgNova = {ocultos: [], destravados: {'100': {'1': 555}}, travados: {},
    destravadosId: {'100': {'api_b': 555}}, travadosId: {}, removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'};
  const cfgAntiga = {ocultos: [], destravados: {'100': {'1': 555}}, travados: {},
    removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'};
  const mesclada = ctxS.mesclarConqCfg(null, cfgNova, cfgAntiga);
  assert.equal(mesclada.destravadosId['100']['api_b'], 555, 'aparelho antigo sem o campo nao apaga override por identidade');
  const norm = ctx.normalizarConqCfg({...cfgNova, destravadosId: {'100': {'API_B': 555, 'com espaco': 1, ['x'.repeat(200)]: 1}}});
  assert.equal(norm.destravadosId['100']['api_b'], 555, 'normalizador mantem identidade em minusculas');
  assert.equal(Object.keys(norm.destravadosId['100']).length, 1, 'identidade invalida descartada com teto');
});

teste('ETAPA3-C: sem excecao <=3, api parcial casa por nome, migracao PTxEN/DLC importa ou avisa', async () => {
  const ctxS = carregar('js/syncmerge.js');
  // (a) 2/3 nao vira 4, desbloqueio casado nao se perde
  const maior3 = [['A','','','',0,1,10],['B','','','',0,1,20],['C','','','',0,0,0]];
  const menor2 = [['A','','','',0,0,0],['Unica','','','',0,1,50]];
  const m3 = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 3, done: 2, ult: 20, achsStr: JSON.stringify(maior3)},
    {n: 'J', tot: 2, done: 1, ult: 50, achsStr: JSON.stringify(menor2)});
  assert.equal(m3.tot, 3, '2/3 nao infla para 4');
  assert.equal(JSON.parse(m3.achsStr).find(a => a[0] === 'A')[5], 1, 'desbloqueio casado preservado');
  assert.equal(m3.done, 2, 'done nao regride');

  // (b) api parcial: metade com api_name (nomes traduzidos), metade sem
  // (nomes iguais) — casa tudo, transfere tudo, tot nao infla.
  const parcial = Array.from({length: 20}, (_, i) => i < 10
    ? [`PT_${i}`, '', '', '', 0, i < 5 ? 1 : 0, 100, '', `API_${i}`]
    : [`Nome_${i}`, '', '', '', 0, i < 15 ? 1 : 0, 100]);
  const completa = Array.from({length: 20}, (_, i) => i < 10
    ? [`EN_${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]
    : [`Nome_${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]);
  const mParcial = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 10, ult: 100, achsStr: JSON.stringify(parcial)},
    {n: 'J', tot: 20, done: 0, ult: 200, achsStr: JSON.stringify(completa)});
  assert.equal(mParcial.tot, 20, 'api parcial nao infla tot');
  assert.equal(JSON.parse(mParcial.achsStr).filter(a => a[5]).length, 10,
    'desbloqueios da metade sem api_name casam por nome e nao se perdem');

  // (c) import online incompativel (identidades disjuntas dos dois lados)
  // avisa com ok:false em vez de dizer ok:true sem importar.
  const achsAntigas = Array.from({length: 10}, (_, i) => [`PT_${i}`, '', '', '', 0, i < 8 ? 1 : 0, 100, '', `VELHA_${i}`]);
  const ssrPayload = JSON.stringify({renderContext: {queryData: JSON.stringify({queries: [
    {queryKey: ['default_info'], state: {data: {name: 'Game'}}},
    {queryKey: ['schema_v2'], state: {data: {groups: [{achievements:
      Array.from({length: 10}, (_, i) => ({api_name: `NOVA_${i}`, name: `EN_${i}`, description: 'd'}))}]}}}
  ]})}});
  const ctx = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => `<script id="valve-ssr-data">${ssrPayload}</script>`})
  });
  ctx.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'555': {n: 'Game PT', tot: 10, done: 8, ult: 100, achs: achsAntigas}},
    conquistasSync: {'555': {n: 'Game PT', tot: 10, done: 8, ult: 100, achsStr: JSON.stringify(achsAntigas)}}
  });
  const res = await ctx.importarConquistasSteamOnline('555', '', null, true);
  assert.equal(res.ok, false, 'import que nao casou nao pode dizer ok:true');
  assert.match(res.msg, /não casou|nao casou/i);
  assert.equal(ctx.__get('steamLocal')['555'].tot, 10, 'lista salva intacta apos aviso');
  assert.equal(ctx.__get('steamLocal')['555'].achs.filter(a => a[5]).length, 8);
});

teste('ETAPA3-D: busca com indice cacheado, ordem cacheada e render parcial (grid + conquistas)', () => {
  const fakeEl = () => ({innerHTML: '', textContent: '', style: {}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains: () => false},
    addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    setAttribute(){}, getAttribute: () => null});
  const store = new Map();
  const gridEl = fakeEl(), countEl = fakeEl();
  const ctx = {console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)},
    document: {getElementById: id => id === 'grid' ? gridEl : id === 'count' ? countEl : fakeEl(),
      addEventListener: () => {}, querySelectorAll: () => [], querySelector: () => null},
    navigator: {onLine: true, userAgent: 'node'}, addEventListener: () => {},
    matchMedia: () => ({matches: false, addEventListener(){}}), requestAnimationFrame: fn => fn()};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/catalogo.js'), 'utf8'), ctx);
  // Siglas e acento continuam casando (indice nao muda comportamento)
  assert.equal(ctx.casaTexto('Baldur\'s Gate 3', 'bg3'), true);
  assert.equal(ctx.casaTexto('Dragão Ancestral', 'dragao'), true);
  assert.equal(ctx.casaTexto('Reino Perdido', 'xyzq'), false);
  ctx.__titulos = Array.from({length: 600}, (_, i) => `Jogo Numero ${String(i).padStart(4, '0')}`);
  vm.runInContext(`ITEMS = __titulos.map((t, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t, s: 'Na fila', adicionadoEm: i})); st.cat = 'jogo'; st.q = '';`, ctx);
  const ordem1 = vm.runInContext(`lista().map(i => i.key).join(',')`, ctx);
  const ordem2 = vm.runInContext(`lista().map(i => i.key).join(',')`, ctx);
  assert.equal(ordem1, ordem2, 'ordem cacheada estavel');
  assert.ok(ordem1.startsWith('k0,k1,k2'), 'ordem por titulo preservada');
  vm.runInContext(`renderGrid();`, ctx);
  const cards = (gridEl.innerHTML.match(/data-key=/g) || []).length;
  assert.equal(cards, 240, 'render parcial monta so o primeiro lote');
  assert.match(gridEl.innerHTML, /data-grid-mais/, 'botao mostrar mais presente');
  assert.match(countEl.textContent, /600 itens/, 'contador continua mostrando o total');

  // Aba Conquistas: 300 jogos -> 120 linhas + mostrar mais
  const ctxC = criarContextoConquistas();
  const gridC = fakeEl(), countC = fakeEl();
  ctxC.document = {getElementById: id => id === 'grid' ? gridC : id === 'count' ? countC : null,
    addEventListener: () => {}, querySelectorAll: () => []};
  ctxC.__set({platinaSVG: () => '<svg></svg>', prepararFadeCapas: () => {}, capaDe: () => {}});
  const sync300 = {};
  for (let i = 0; i < 300; i++) {
    sync300[String(1000 + i)] = {n: 'Jogo ' + i, tot: 2, done: 1, ult: 1700000000 + i,
      achsStr: JSON.stringify([['A','','ico.jpg','',0,1,10,'','API_A'],['B','','ico.jpg','',0,0,0,'','API_B']])};
  }
  ctxC.__set({conquistasSync: sync300, steamLocal: {}});
  ctxC.invalidarCacheConquistas();
  ctxC.renderConquistas();
  const linhas = (gridC.innerHTML.match(/data-conq-id=/g) || []).length;
  assert.equal(linhas, 120, 'render parcial de conquistas monta so o primeiro lote');
  assert.match(gridC.innerHTML, /data-conq-mais/);
  assert.match(countC.textContent, /300 jogos/, 'contador de conquistas mostra o total');
});


rodarTestes();
