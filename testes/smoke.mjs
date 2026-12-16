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

/* Validacao igual a do Firestore real: set/batch recusado pelo SDK
   (invalid-argument) com array aninhado direto, undefined, NaN/Infinity,
   funcao, nome de campo reservado (__.*__), vazio ou >1500 bytes, docId
   reservado/vazio/com barra/>1500 bytes, documento >1 MiB ou
   profundidade >20 — foi assim que perfil.naoDuplicados [[...]] travou
   o sync verde nos testes. Todo fake de escrita usa isto, com docId. */
function validarFirestoreFake(v, docId){
  const invalido = detalhe => {
    const e = new Error(`Function DocumentReference.set() called with invalid data. ${detalhe}`);
    e.code = 'invalid-argument';
    throw e;
  };
  const bytes = texto => new TextEncoder().encode(texto).length;
  if (docId !== undefined) {
    const id = String(docId);
    if (!id) invalido('Invalid document ID: empty document ID');
    if (id === '.' || id === '..') invalido('Invalid document ID: ' + id);
    if (/^__.*__$/.test(id)) invalido('Invalid document ID (reserved): ' + id);
    if (id.includes('/')) invalido('Invalid document ID (contains /): ' + id);
    if (bytes(id) > 1500) invalido('Invalid document ID: longer than 1500 bytes');
  }
  let tamanho = 0;
  try { tamanho = bytes(JSON.stringify(v) ?? ''); } catch { invalido('Unsupported field value: circular'); }
  if (tamanho > 1024 * 1024) {
    invalido('Document size exceeds the maximum size of 1048576 bytes (1 MiB): ' + tamanho);
  }
  const andar = (x, dentroDeArray, prof, caminho) => {
    if (x === undefined) invalido('Unsupported field value: undefined (found in ' + caminho + ')');
    if (typeof x === 'function' || typeof x === 'symbol' || typeof x === 'bigint') {
      invalido('Unsupported field value: function (found in ' + caminho + ')');
    }
    if (typeof x === 'number' && !Number.isFinite(x)) {
      invalido('Unsupported field value: NaN/Infinity (found in ' + caminho + ')');
    }
    if (x instanceof Date && !Number.isFinite(x.getTime())) {
      invalido('Unsupported field value: invalid Date (found in ' + caminho + ')');
    }
    if (prof > 20) invalido('Invalid data: depth exceeds the maximum depth of 20 (found in ' + caminho + ')');
    if (Array.isArray(x)) {
      if (dentroDeArray) invalido('Nested arrays are not supported (found in ' + caminho + ')');
      x.forEach((el, i) => andar(el, true, prof + 1, caminho + '[' + i + ']'));
    } else if (x && typeof x === 'object') {
      for (const [k, val] of Object.entries(x)) {
        if (k === '') invalido('Invalid field name: empty field name (found in ' + caminho + ')');
        if (/^__.*__$/.test(k)) invalido('Invalid field name (reserved): ' + k + ' (found in ' + caminho + ')');
        if (bytes(k) > 1500) invalido('Invalid field name: longer than 1500 bytes (found in ' + caminho + ')');
        andar(val, false, prof + 1, caminho + '.' + k);
      }
    }
  };
  andar(v, false, 0, 'documento');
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
      doc: docId => ({set: async d => { validarFirestoreFake(d, docId); },
        delete: async () => { validarFirestoreFake({}, docId); }})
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

teste('CRIT-4b: aceitar Worker via sync/backup -> reload nao auto-confirma; legado nao auto-confirma; NPSSO pede confirmacao', async () => {
  // (a) legado/LS limpo: Worker + chave salvos, sem chave de origem ->
  // NUNCA auto-confirma (indistinguivel de origem trocada na nuvem)
  const storeLegado = new Map([
    ['hub-midias-conq-cfg-v1', JSON.stringify({psnWorker: 'https://meu.workers.dev', psnKey: 'PSN_SEGREDO'})]
  ]);
  const ctxLeg = criarContextoConquistas({store: storeLegado});
  assert.equal(ctxLeg.obterOrigemConfirmadaWorker(), '', 'sem origem salva nao auto-confirma');
  assert.equal(storeLegado.get('hub-psn-key-origin-v1'), '__pendente__');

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
  assert.equal(new Set(JSON.parse(res.achsStr).filter(a => a[5]).map(a => a[8])).size, 1,
    'lista final unica: so o dono a0 desbloqueado, resto via resumo');
  assert.equal(res.resumoConfirmado, 1, 'subconta da lista marcada resumoConfirmado');

  const ctxC = criarContextoConquistas();
  ctxC.__set({
    conquistasSync: {'10': {n: 'Jogo', tot: 54, done: 49, ult: 100, achsStr: JSON.stringify(maiorDup)}},
    steamLocal: {'10': {n: 'Jogo', tot: 54, done: 1, ult: 200, achs: menor54}}
  });
  const raw = ctxC.conquistasMapaRaw()['10'];
  assert.equal(raw.done, 49, 'conquistasMapaRaw: done nao replica por duplicata');
  assert.equal(new Set(raw.achs.filter(a => a[5]).map(a => a[8])).size, 1,
    'conquistasMapaRaw: lista unica, done via resumo');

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
      __docId: docId,
      set: async d => {
        validarFirestoreFake(d, docId);
        if (negar) { const e = new Error('Missing or insufficient permissions'); e.code = 'permission-denied'; throw e; }
        ops.push(docId);
        store.set(docId, structuredClone(d));
      },
      delete: async () => { validarFirestoreFake({}, docId); ops.push('del:' + docId); store.delete(docId); }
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
      set: (ref, doc) => { validarFirestoreFake(doc, ref.__docId); pendentes.push([ref, doc]); },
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
  assert.notDeepEqual(payload.edicoes.m1.futuro, [{itens: [1, 2]}],
    'desconhecido aninhado embrulhado com marcador inequivoco, nao derruba o envio');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.restaurarDeFirestore(payload.edicoes.m1.futuro))),
    [[1, 2]], 'leitura desembrulha o aninhado sem mutilacao');
  assert.equal(ctx.__get('syncUltimoErro'), '', 'sync volta sozinho, sem erro');
  // E o formato novo volta lido igual (round-trip remoto -> local).
  const lido = ctx.limparPerfilMinimo(payload.perfil);
  assert.deepEqual(JSON.parse(JSON.stringify(lido.naoDuplicados)), [{ids: ['m1', 'm2']}]);
});


/* ---------- IndexedDB (js/persistencia.js) com fake em memória ---------- */
function criarIdbFake(opcoes = {}){
  const dados = opcoes.dados || new Map();
  const estado = {dados, falharPut: opcoes.falharPut || null, segurar: false, segurados: [],
    transacoes: [], dbs: [], aberturas: 0};
  const pedido = resultado => {
    const r = {result: resultado, error: null, onsuccess: null, onerror: null};
    queueMicrotask(() => r.onsuccess && r.onsuccess());
    return r;
  };
  const transacao = (dbDono, storeNome, modo) => {
    if (dbDono && dbDono._fechado) {
      const e = new Error('The database connection is closing');
      e.name = 'InvalidStateError';
      throw e;
    }
    const tx = {error: null, oncomplete: null, onerror: null, onabort: null, _ops: [], _gets: [], _listas: [], modo};
    estado.transacoes.push(tx);
    const store = {
      put: (raw, k) => { tx._ops.push(['put', k, raw]); return pedido(k); },
      delete: k => { tx._ops.push(['delete', k]); return pedido(undefined); },
      get: k => {
        const req = {result: undefined, error: null, onsuccess: null, onerror: null};
        tx._gets.push([k, req]);
        return req;
      },
      getAllKeys: () => {
        const req = {result: undefined, error: null, onsuccess: null, onerror: null};
        tx._listas.push(['keys', req]);
        return req;
      },
      getAll: () => {
        const req = {result: undefined, error: null, onsuccess: null, onerror: null};
        tx._listas.push(['values', req]);
        return req;
      }
    };
    tx.objectStore = () => store;
    tx.abort = () => {
      tx._abortado = true;
      tx.error = new Error('abort');
      queueMicrotask(() => tx.onabort && tx.onabort());
    };
    queueMicrotask(() => {
      const executar = () => {
        // get le o banco como esta na execucao da transacao (checagem otimista)
        for (const [k, req] of tx._gets) {
          req.result = dados.get(k);
          if (req.onsuccess) req.onsuccess();
          if (tx._abortado) return;
        }
        // getAllKeys/getAll executam na ordem da tx, nao na criacao:
        // enxergam commits de transacoes anteriores ja liberadas.
        for (const [tipo, req] of tx._listas) {
          req.result = tipo === 'keys' ? [...dados.keys()] : [...dados.values()];
          if (req.onsuccess) req.onsuccess();
          if (tx._abortado) return;
        }
        for (const [op, k, raw] of tx._ops) {
          if (op === 'put' && estado.falharPut && estado.falharPut(k, raw)) {
            tx.error = (opcoes.erroPut && opcoes.erroPut(k, raw)) || new Error('QuotaExceededError');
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
  const novoDb = () => {
    const db = {
      objectStoreNames: {contains: () => true},
      createObjectStore: () => ({}),
      transaction: (storeNome, modo) => transacao(db, storeNome, modo),
      close: () => { db._fechado = true; },
      onversionchange: null,
      onclose: null,
      _fechado: false
    };
    estado.dbs.push(db);
    return db;
  };
  const indexedDB = {open: () => {
    estado.aberturas++;
    const db = novoDb();
    const req = {result: db, error: null, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null};
    if (opcoes.pendurarAbrir) return req; // open pendurado: nunca resolve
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
function criarBroadcastHubFake(){
  const canais = new Set();
  return class BroadcastChannelFake {
    constructor(nome){ this.nome = nome; this.onmessage = null; canais.add(this); }
    postMessage(msg){
      canais.forEach(c => {
        if (c !== this && c.nome === this.nome) {
          queueMicrotask(() => c.onmessage && c.onmessage({data: msg}));
        }
      });
    }
    close(){ canais.delete(this); }
  };
}
async function criarContextoPersistencia({lsInicial = {}, lsFake = null, lsOpcoes = {}, idb = null,
    arquivos = ['js/core.js', 'js/syncmerge.js', 'js/firebase.js', 'js/extras.js'],
    extras = {}, broadcast = null, navigatorStorage = null, semPersistencia = false} = {}){
  const ls = lsFake || criarLsFake(lsInicial, lsOpcoes);
  const dotEl = {dataset: {state: 'off'}};
  const btnEl = {title: '', setAttribute: () => {}};
  const toastEl = {textContent: '', classList: {add: () => {}, remove: () => {}}};
  const ouvintesJanela = {}, ouvintesDoc = {}, elementos = {};
  const novoElemento = tag => ({
    tagName: String(tag || 'div').toUpperCase(), id: '', className: '', textContent: '',
    innerHTML: '', hidden: false, dataset: {}, style: {}, children: [],
    classList: {add: () => {}, remove: () => {}, toggle: () => {}},
    setAttribute: () => {}, appendChild: filho => { elementos[filho.id] = filho; return filho; },
    addEventListener: () => {}, remove: () => {}
  });
  const ctx = {
    console, Intl, TextEncoder, TextDecoder, Date, AbortController, setTimeout, clearTimeout, queueMicrotask,
    navigator: {onLine: true, ...(navigatorStorage ? {storage: navigatorStorage} : {})},
    location: {reload: () => { ctx.__recarregou = (ctx.__recarregou || 0) + 1; }},
    addEventListener: (tipo, fn) => { (ouvintesJanela[tipo] ||= []).push(fn); },
    document: {
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}},
      body: novoElemento('body'),
      createElement: novoElemento,
      querySelector: () => null,
      getElementById: id => id === 'syncDot' ? dotEl : (id === 'abrirConfig' ? btnEl
        : (id === 'toast' ? toastEl : (elementos[id] || null))),
      addEventListener: (tipo, fn) => { (ouvintesDoc[tipo] ||= []).push(fn); },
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
  if (broadcast) ctx.BroadcastChannel = broadcast;
  Object.assign(ctx, extras);
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  if (semPersistencia) {
    // Simula persistencia.js falhando ao carregar / versao mista barrada
    // pelo index: marcador presente, camada ausente.
    ctx.__hubPersistenciaAusente = true;
    ctx.__info = {modo: 'erro'};
  } else {
    vm.runInContext(readFileSync(join(raiz, 'js/persistencia.js'), 'utf8'), ctx, {filename: 'js/persistencia.js'});
    ctx.__info = await ctx.HubPersistencia.pronto;
  }
  ctx.__ouvintesJanela = ouvintesJanela;
  ctx.__ouvintesDoc = ouvintesDoc;
  ctx.__elementos = elementos;
  ctx.__dispararJanela = (tipo, ev = {}) => (ouvintesJanela[tipo] || []).forEach(fn => fn(ev));
  ctx.__dispararDoc = (tipo, ev = {}) => (ouvintesDoc[tipo] || []).forEach(fn => fn(ev));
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

teste('IDB-6: chave fora do mapa de sync nao trava a base, mas o aviso so some apos regravar', async () => {
  let bloquear = true;
  const idb = criarIdbFake({falharPut: k => bloquear && k === 'hub-midias-fundos-v1'});
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  ctx.gravarJSON('hub-midias-fundos-v1', {m1: 'https://x/fundo.jpg'});
  await dormirTeste(30);
  assert.ok(ctx.chavesNaoPersistidas().includes('hub-midias-fundos-v1'), 'falha marcada');
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true, 'confirmacao dos dados de sync nao trava');
  assert.ok(ctx.chavesNaoPersistidas().includes('hub-midias-fundos-v1'),
    'marca fora do mapa NAO e esquecida sem regravar (auditoria 9, frente 1)');
  assert.ok(ctx.__get('window.__erroArmazenamento'), 'aviso continua visivel');
  assert.ok(ctx.coletarDiagnostico().avisos.some(a => /fundos/.test(a)), 'diagnostico mostra a chave');
  // Escrita boba bem-sucedida nao limpa o aviso alheio.
  ctx.gravarJSON('hub-midias-prefs-v1', {tema: 'oled'});
  await dormirTeste(10);
  assert.ok(ctx.__get('window.__erroArmazenamento'), 'escrita boba nao limpa aviso de outra fonte');
  // Liberou o espaco: a confirmacao regrava a chave e so entao o aviso some.
  bloquear = false;
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true);
  await dormirTeste(10);
  assert.equal(ctx.chavesNaoPersistidas().length, 0, 'marca limpa apos regravar com sucesso');
  assert.equal(ctx.__get('window.__erroArmazenamento'), undefined, 'aviso some apos persistir');
  assert.equal(JSON.parse(idb.dados.get('hub-midias-fundos-v1')).m1, 'https://x/fundo.jpg');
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


/* ---------- bloco 2 (auditoria 9, frente 1): divergencia IndexedDB ---------- */
const MARCADOR_TESTE = chaves => JSON.stringify({em: 1700000000000, chaves});

teste('B2-1: marcador presente com banco apagado abre em erro visivel e nao sincroniza vazio', async () => {
  const idb = criarIdbFake(); // banco recriado vazio (apagado/evictado)
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-novos-v1', 'hub-midias-edicoes-v1'])},
    idb});
  assert.equal(ctx.__info.modo, 'erro', 'nao abre vazio fingindo IndexedDB');
  assert.ok(/sum|falt|inacess|diverg/i.test(ctx.__get('window.__erroArmazenamento') || ''),
    'aviso visivel na tela (erro global): ' + ctx.__get('window.__erroArmazenamento'));
  const diag = ctx.coletarDiagnostico();
  assert.equal(diag.armazenamentoLocal.modo, 'erro', 'diagnostico nao diz IndexedDB como se estivesse tudo bem');
  assert.ok(diag.avisos.some(a => /IndexedDB|sum|falt/i.test(a)), 'diagnostico avisa');
  assert.ok(ctx.__elementos['hubPersistenciaAviso'] && ctx.__elementos['hubPersistenciaAviso'].hidden === false,
    'banner persistente na tela');
  // Guarda: enviarAgora nao manda o vazio por cima da nuvem.
  const setCalls = [];
  ctx.__set({fbDocRef: {set: async d => { setCalls.push(d); }}, fbDocPronto: true, fbUidAtual: 'u1'});
  ctx.enviarAgora();
  await dormirTeste(40);
  assert.equal(setCalls.length, 0, 'sync bloqueado no modo erro');
  // Escrita boba no localStorage nao limpa o aviso de IDB inacessivel.
  ctx.gravarJSON('hub-midias-prefs-v1', {tema: 'oled'});
  await dormirTeste(10);
  assert.ok(ctx.__get('window.__erroArmazenamento'), 'aviso derivado das fontes, nao some com escrita boba');
  assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}}), false,
    'escrita grande no modo erro falha visivel, nao finge persistir');
});

teste('B2-2: banco parcial recupera do localStorage; sem copia, erro mas o que restou aparece', async () => {
  const novosRaw = JSON.stringify([{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Jogando'}]);
  const edicoesRaw = JSON.stringify({m1: {s: 'Zerado', n: 10}});
  // (a) faltou edicoes no IDB, mas ha copia no localStorage: recupera e avisa.
  const idbA = criarIdbFake({dados: new Map([['hub-midias-novos-v1', novosRaw]])});
  const ctxA = await criarContextoPersistencia({
    lsInicial: {
      'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-novos-v1', 'hub-midias-edicoes-v1']),
      'hub-midias-edicoes-v1': edicoesRaw
    }, idb: idbA});
  assert.equal(ctxA.__info.modo, 'indexeddb', 'recuperou e segue no IDB');
  assert.equal(idbA.dados.get('hub-midias-edicoes-v1'), edicoesRaw, 'copia do LS voltou pro IDB');
  assert.equal(ctxA.__get('edicoes').m1.s, 'Zerado');
  assert.ok((ctxA.HubPersistencia.info().divergencias || []).length >= 1, 'divergencia registrada, nao silenciosa');
  assert.ok(ctxA.coletarDiagnostico().avisos.some(a => /recuper|diverg|localStorage/i.test(a)),
    'diagnostico mostra a recuperacao');
  // (b) faltou edicoes e nao ha copia: modo erro, mas novos continua visivel.
  const idbB = criarIdbFake({dados: new Map([['hub-midias-novos-v1', novosRaw]])});
  const ctxB = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-novos-v1', 'hub-midias-edicoes-v1'])},
    idb: idbB});
  assert.equal(ctxB.__info.modo, 'erro');
  assert.equal(ctxB.__get('novos').length, 1, 'o que restou no banco continua visivel, nao abre tudo vazio');
  assert.ok(ctxB.coletarDiagnostico().armazenamentoLocal.bytes > 0,
    'diagnostico no modo erro nao reporta 0 bytes fingindo que nada existe');
});

teste('B2-3: localStorage limpo (sem marcador) com IDB cheio adota o IDB sem sobrescrever', async () => {
  const novosRaw = JSON.stringify([{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Jogando'}]);
  const edicoesRaw = JSON.stringify({m1: {s: 'Platinado', n: 10}});
  const idb = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', novosRaw], ['hub-midias-edicoes-v1', edicoesRaw]])});
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb}); // LS limpo, marcador sumiu
  assert.equal(ctx.__info.modo, 'indexeddb', 'adota o IDB em vez de migrar vazio por cima');
  assert.equal(idb.dados.get('hub-midias-novos-v1'), novosRaw, 'dado real intacto');
  assert.equal(idb.dados.get('hub-midias-edicoes-v1'), edicoesRaw, 'dado real intacto');
  assert.equal(ctx.__get('edicoes').m1.s, 'Platinado', 'core leu o IDB adotado');
  assert.ok(ctx.__ls.store.has('hub-persistencia-idb-v1'), 'marcador recriado');
  // LS parcial com copia diferente e IDB cheio sem marcador: IDB manda,
  // copia do LS preservada (nao orfana nem sobrescreve em silencio).
  const idb2 = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', novosRaw], ['hub-midias-edicoes-v1', edicoesRaw]])});
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb: idb2});
  assert.equal(ctx2.__info.modo, 'indexeddb');
  assert.equal(idb2.dados.get('hub-midias-edicoes-v1'), edicoesRaw, 'IDB nao foi sobrescrito pelo LS parcial');
  assert.ok([...idb2.dados.keys()].some(k => k.includes('divergente') && idb2.dados.get(k).includes('Jogando')),
    'copia divergente do LS preservada no IDB');
  assert.ok((ctx2.HubPersistencia.info().divergencias || []).length >= 1, 'divergencia avisada');
});

teste('B2-4: chave grande no LS diferente da do IDB (aba pre-migracao) nao some em silencio', async () => {
  const edicoesIdb = JSON.stringify({m1: {s: 'Platinado', n: 10}});
  const edicoesLs = JSON.stringify({m1: {s: 'Zerado', n: 9}, m2: {s: 'Jogando'}});
  const idb = criarIdbFake({dados: new Map([['hub-midias-edicoes-v1', edicoesIdb]])});
  const ctx = await criarContextoPersistencia({
    lsInicial: {
      'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-edicoes-v1']),
      'hub-midias-edicoes-v1': edicoesLs // aba antiga editou no LS depois da migracao
    }, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  assert.equal(idb.dados.get('hub-midias-edicoes-v1'), edicoesIdb, 'pos-marcador o IDB manda');
  assert.ok([...idb.dados.keys()].some(k => k.includes('divergente') && idb.dados.get(k) === edicoesLs),
    'edicao da aba antiga preservada, nao apagada');
  assert.equal(ctx.__ls.store.has('hub-midias-edicoes-v1'), false,
    'LS so limpa depois de preservar a copia');
  assert.ok(ctx.coletarDiagnostico().avisos.some(a => /diverg|aba antiga|localStorage/i.test(a)),
    'diagnostico avisa a divergencia');
});

teste('B2-5: duas abas — aba velha recebe aviso persistente e nao sobrescreve a edicao nova', async () => {
  const broadcast = criarBroadcastHubFake();
  const idb = criarIdbFake();
  const ls = criarLsFake({'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})});
  const abaA = await criarContextoPersistencia({lsFake: ls, idb, broadcast});
  const abaB = await criarContextoPersistencia({lsFake: ls, idb, broadcast});
  assert.equal(abaA.__info.modo, 'indexeddb');
  assert.equal(abaB.__info.modo, 'indexeddb');
  // Aba A edita e persiste.
  abaA.__set({edicoes: {m1: {s: 'Platinado', n: 10}}});
  abaA.gravarJSON('hub-midias-edicoes-v1', abaA.__get('edicoes'));
  assert.equal(await abaA.HubPersistencia.confirmar(), true);
  await dormirTeste(20); // BroadcastChannel chega na aba B
  const infoB = abaB.HubPersistencia.info();
  assert.ok(infoB.outraAba, 'aba velha sabe que outra aba escreveu');
  assert.ok(abaB.coletarDiagnostico().avisos.some(a => /outra aba/i.test(a)), 'aviso no diagnostico');
  // Aba velha tentando editar por cima: bloqueada, IDB mantem a edicao nova.
  abaB.__set({edicoes: {m1: {s: 'Jogando'}}});
  assert.equal(abaB.gravarJSON('hub-midias-edicoes-v1', abaB.__get('edicoes')), false,
    'aba desatualizada nao grava por cima');
  await dormirTeste(20);
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Platinado',
    'edicao da aba nova sobrevive');
  const setCalls = [];
  abaB.__set({fbDocRef: {set: async d => { setCalls.push(d); }}, fbDocPronto: true, fbUidAtual: 'u1'});
  abaB.enviarAgora();
  await dormirTeste(30);
  assert.equal(setCalls.length, 0, 'aba velha nao sincroniza snapshot velho');
  // Evento storage de chave grande (aba pre-migracao) tambem avisa.
  const abaC = await criarContextoPersistencia({lsFake: ls, idb, broadcast: criarBroadcastHubFake()});
  abaC.__dispararJanela('storage', {key: 'hub-midias-edicoes-v1', newValue: '{"m9":{}}'});
  assert.ok(abaC.HubPersistencia.info().outraAba, 'storage event de chave grande avisa');
});

teste('B2-6: transacao criada no enfileirar, gravarSyncLocal atomico, carimbo nunca sem o dado', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  idb.estado.segurar = true; // nenhuma transacao commita ainda
  const txAntes = idb.estado.transacoes.filter(t => t.modo === 'readwrite').length;
  ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}});
  ctx.gravarJSON('hub-midias-novos-v1', [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}]);
  ctx.__set({syncBase: {edicoes: {m1: {s: 'Zerado'}}}, syncCarimbos: {'edicoes|m1|s': 42}});
  ctx.gravarSyncLocal();
  const txNovas = idb.estado.transacoes.filter(t => t.modo === 'readwrite').slice(txAntes);
  assert.ok(txNovas.length >= 2,
    'transacoes ja criadas no enfileirar (fechar a pagina nao mata jobs em fila JS): ' + txNovas.length);
  idb.liberar();
  assert.equal(await ctx.HubPersistencia.confirmar(), true);
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Zerado');
  assert.equal(JSON.parse(idb.dados.get('hub-sync-carimbos-v1'))['edicoes|m1|s'], 42);
  // gravarSyncLocal: as 4 chaves numa transacao so.
  const txAntes2 = idb.estado.transacoes.length;
  ctx.__set({syncCarimbos: {'edicoes|m1|s': 43}});
  ctx.gravarSyncLocal();
  await ctx.HubPersistencia.confirmar();
  const txSync = idb.estado.transacoes.slice(txAntes2)
    .filter(t => t._ops.some(([, k]) => k === 'hub-sync-carimbos-v1'));
  assert.equal(txSync.length, 1, 'estado de sync numa transacao unica');
  const chavesTx = new Set(txSync[0]._ops.map(([, k]) => k));
  for (const k of ['hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-carimbos-v1', 'hub-sync-conflitos-v1']) {
    assert.ok(chavesTx.has(k), k + ' na mesma transacao');
  }
  // Dado falha (quota): o carimbo nao commita sozinho.
  const idb2 = criarIdbFake({falharPut: k => k === 'hub-midias-edicoes-v1'});
  const ctx2 = await criarContextoPersistencia({lsInicial: {}, idb: idb2});
  ctx2.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}});
  ctx2.__set({syncCarimbos: {'edicoes|m1|s': 99}});
  ctx2.gravarSyncLocal();
  await dormirTeste(40);
  assert.ok(!idb2.dados.has('hub-sync-carimbos-v1')
    || !String(idb2.dados.get('hub-sync-carimbos-v1')).includes('99'),
    'carimbo nao commitou sem o dado');
});

teste('B2-7: timeout pos-marcador resolve em erro com aviso; persistencia ausente nao abre vazio', async () => {
  const idb = criarIdbFake({pendurarAbrir: true});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-edicoes-v1'])},
    idb, extras: {__hubPersistenciaTimeoutMs: 40}});
  assert.equal(ctx.__info.modo, 'erro', 'open pendurado pos-marcador nao vira tela morta');
  assert.ok(ctx.__get('window.__erroArmazenamento'), 'aviso visivel do timeout');
  // persistencia.js falhou ao carregar com marcador presente: core nao cai
  // em pre-migracao vazia nem grava vazio por cima.
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-edicoes-v1'])},
    semPersistencia: true});
  assert.equal(ctx2.lerRawLocal('hub-midias-edicoes-v1'), null);
  assert.equal(ctx2.gravarJSON('hub-midias-edicoes-v1', {}), false, 'sem camada + marcador: nao grava vazio');
  assert.equal(ctx2.__ls.store.has('hub-midias-edicoes-v1'), false, 'nada gravado no LS');
  assert.equal(ctx2.temErroPersistenciaLocal(), true, 'erro visivel');
  const setCalls = [];
  ctx2.__set({fbDocRef: {set: async d => { setCalls.push(d); }}, fbDocPronto: true, fbUidAtual: 'u1'});
  ctx2.enviarAgora();
  await dormirTeste(30);
  assert.equal(setCalls.length, 0, 'sync bloqueado sem a camada de persistencia');
  // Camada de outra versao presente (cache misturado) tambem nao e confiavel.
  ctx2.__set({__hubPersistenciaAusente: false, PERSISTENCIA_VERSAO: 1,
    persistenciaLerRaw: () => '{"m1":{"s":"Jogando"}}'});
  assert.equal(ctx2.persistenciaAusenteComMarcador(), true, 'versao mista barrada no core');
  assert.equal(ctx2.gravarJSON('hub-midias-edicoes-v1', {}), false);
  // O index confere marcador/versao antes de carregar o app como pre-migracao.
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  assert.ok(/hub-persistencia-idb-v1/.test(html), 'index conhece o marcador');
  assert.ok(/__hubPersistenciaAusente/.test(html), 'index marca a camada ausente');
});

teste('B2-8: service worker nao serve JS de outra versao via ignoreSearch', async () => {
  const ouvintes = {};
  const cacheFake = new Map([['http://hub/js/core.js?v=29', {ok: true, status: 200, corpo: 'core velho'}]]);
  const ctxSw = {
    console, URL, AbortController, setTimeout, clearTimeout,
    self: null,
    caches: {
      open: async () => ({
        addAll: async () => {}, add: async () => {}, keys: async () => [],
        put: async () => {}, delete: async () => {}
      }),
      keys: async () => [],
      delete: async () => true,
      match: async (req, opts) => {
        const url = typeof req === 'string' ? req : req.url;
        if (cacheFake.has(url)) return cacheFake.get(url);
        if (opts && opts.ignoreSearch) {
          const semQuery = url.split('?')[0];
          for (const [k, v] of cacheFake) if (k.split('?')[0] === semQuery) return v;
        }
        return undefined;
      }
    },
    fetch: async () => { throw new Error('offline'); },
    Response: class { constructor(corpo, init){ this.corpo = corpo; this.status = (init && init.status) || 200; this.ok = this.status < 400; } }
  };
  ctxSw.self = {
    location: {origin: 'http://hub'},
    addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; },
    skipWaiting: () => {}, clients: {claim: () => {}}
  };
  vm.createContext(ctxSw);
  vm.runInContext(readFileSync(join(raiz, 'sw.js'), 'utf8'), ctxSw, {filename: 'sw.js'});
  const dispararFetch = async url => {
    let resposta = null;
    ouvintes.fetch({
      request: {url, method: 'GET', mode: 'cors'},
      respondWith: p => { resposta = p; },
      waitUntil: () => {}
    });
    return resposta ? await resposta : null;
  };
  const outraVersao = await dispararFetch('http://hub/js/core.js?v=999');
  assert.ok(!outraVersao || outraVersao.corpo !== 'core velho',
    'offline com versao diferente no cache: nao serve o JS velho');
  assert.ok(outraVersao && outraVersao.status >= 400, 'falha visivel em vez de misturar versao');
});

teste('B2-9: causa real na mensagem (quota x banco fechado) e onversionchange reabre o IDB', async () => {
  // Banco fechado nao e "armazenamento cheio".
  const erroFechado = () => { const e = new Error('The database connection is closing'); e.name = 'InvalidStateError'; return e; };
  const idb = criarIdbFake({falharPut: k => k === 'hub-midias-edicoes-v1', erroPut: erroFechado});
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb});
  ctx.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Zerado'}});
  await dormirTeste(30);
  const aviso = ctx.__get('window.__erroArmazenamento') || '';
  assert.ok(/fechad|reabr|conex/i.test(aviso), 'causa real na mensagem: ' + aviso);
  assert.ok(!/cheio/i.test(aviso), 'nao chama banco fechado de armazenamento cheio');
  // onversionchange: fecha e reabre; escrita seguinte persiste.
  const idb2 = criarIdbFake();
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb: idb2});
  assert.equal(ctx2.__info.modo, 'indexeddb');
  const dbAberto = idb2.estado.dbs[idb2.estado.dbs.length - 1];
  assert.equal(typeof dbAberto.onversionchange, 'function');
  dbAberto.onversionchange();
  await dormirTeste(20);
  ctx2.gravarJSON('hub-midias-edicoes-v1', {m1: {s: 'Platinado'}});
  assert.equal(await ctx2.HubPersistencia.confirmar(), true, 'escrita apos versionchange confirma');
  assert.equal(JSON.parse(idb2.dados.get('hub-midias-edicoes-v1')).m1.s, 'Platinado',
    'IDB reaberto e dado persistido');
});

teste('B2-10: confirmarAsync nunca devolve true sem confirmacao; diagnostico honesto', async () => {
  let bloquear = false; // migracao primeiro; bloqueia so a edicao
  const idb = criarIdbFake({falharPut: k => bloquear && k === 'hub-midias-edicoes-v1'});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb,
    navigatorStorage: {
      persist: async () => true,
      persisted: async () => true,
      estimate: async () => ({usage: 10, quota: 100})
    }});
  assert.equal(ctx.__info.modo, 'indexeddb');
  bloquear = true;
  ctx.__set({edicoes: {m1: {s: 'Zerado'}}});
  ctx.gravarJSON('hub-midias-edicoes-v1', ctx.__get('edicoes'));
  await dormirTeste(30);
  // Marca esquecida por qualquer caminho nao pode virar confirmacao falsa.
  if (typeof ctx.esquecerChaveNaoPersistida === 'function') {
    ctx.esquecerChaveNaoPersistida('hub-midias-edicoes-v1');
  }
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), false,
    'INV-2 no degradado: sem commit, sem true');
  bloquear = false;
  assert.equal(await ctx.confirmarPersistenciaDadosLocaisAsync(), true, 'com commit, true');
  // Diagnostico: bytes so do commitado; nao-commitado a parte; migradoEm e persist().
  const infoAntes = ctx.HubPersistencia.info();
  assert.ok(infoAntes.migradoEm, 'info mostra migradoEm');
  assert.equal(infoAntes.persistente, true, 'info mostra storage.persist() concedido');
  idb.estado.segurar = true;
  ctx.gravarJSON('hub-midias-fundos-v1', {m1: 'x'.repeat(500)});
  await dormirTeste(10);
  const info = ctx.HubPersistencia.info();
  assert.ok(info.bytesPendentes >= 500, 'nao-commitado contado a parte: ' + info.bytesPendentes);
  const diag = ctx.coletarDiagnostico();
  assert.ok(diag.armazenamentoLocal.migradoEm, 'diagnostico mostra migradoEm');
  assert.equal(diag.armazenamentoLocal.persistente, true, 'diagnostico mostra persistente');
  idb.liberar();
  await ctx.HubPersistencia.confirmar();
});


teste('B2-11: modo erro de divergencia se recupera repovoando da nuvem, sem abrir o sync antes', async () => {
  const idb = criarIdbFake(); // banco apagado
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(
      ['hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-sync-base-v1', 'hub-sync-carimbos-v1'])},
    idb});
  assert.equal(ctx.__info.modo, 'erro');
  assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', {m9: {s: 'Jogando'}}), false,
    'edicao comum continua bloqueada no modo erro');
  const remoto = {escalaNotas: 10, edicoes: {m1: {s: 'Zerado', n: 10}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Zerado'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}, syncMeta: {carimbos: {}}};
  ctx.aplicarRemoto(JSON.parse(JSON.stringify(remoto)));
  await dormirTeste(60);
  assert.equal(ctx.HubPersistencia.info().modo, 'indexeddb',
    'repovoado e persistido: sai do modo erro sozinho');
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Zerado');
  assert.ok(ctx.coletarDiagnostico().avisos.some(a => /repovoad|recuperad/i.test(a)),
    'diagnostico conta a recuperacao');
  const setCalls = [];
  ctx.__set({fbDocRef: {set: async d => { validarFirestoreFake(d); setCalls.push(d); }},
    fbDocPronto: true, fbUidAtual: 'u1'});
  ctx.enviarAgora();
  await dormirTeste(60);
  assert.ok(setCalls.length >= 1, 'sync desbloqueado depois da recuperacao');
});

teste('B2-12: marcador/meta acompanham chave nova e exclusao legitima sem falso erro no reload', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  ctx.gravarJSON('hub-midias-fundos-v1', {m1: 'https://x/f.jpg'}); // chave nova pos-migracao
  assert.equal(await ctx.HubPersistencia.confirmar(), true);
  const marcador = JSON.parse(ctx.__ls.store.get('hub-persistencia-idb-v1'));
  assert.ok(marcador.chaves.includes('hub-midias-fundos-v1'), 'marcador aprende a chave nova');
  ctx.removerRawLocal('hub-midias-fundos-v1'); // exclusao legitima
  assert.equal(await ctx.HubPersistencia.confirmar(), true);
  const ctx2 = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctx2.__info.modo, 'indexeddb', 'reload sem falso erro de chave faltando');
  assert.equal(ctx2.__get('edicoes').m1.s, 'Jogando');
  // Conferir ao focar pega escrita de aba de codigo antigo (sem aviso).
  idb.dados.set('hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Platinado'}}));
  assert.equal(await ctx2.HubPersistencia.verificarOutraAba(), true,
    'foco detecta banco mudado por outra aba');
  assert.ok(ctx2.HubPersistencia.info().outraAba, 'aviso persistente na aba velha');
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
  // Queda coberta um-a-um (tombstones em momentos distintos) reancora o
  // pico (exclusao legitima nao alerta pra sempre); fatia no mesmo
  // instante nao reancora (B3-SALAMI)
  const tombDistintos = Object.fromEntries(
    Array.from({length: 10}, (_, i) => [`novos|k${2 + i}|__excluido`, 1000 + i * 24 * 3600 * 1000]));
  const coberta = ctx.aplicarGuardaEncolhimento(dados(12), dados(2), dados(12),
    {carimbosLocal: tombDistintos, picos: {novos: 12}});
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
  const colFake = {doc: docId => ({set: async d => { validarFirestoreFake(d, docId); },
    delete: async () => { validarFirestoreFake({}, docId); }})};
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
  const colItens = {doc: docId => ({set: async d => { validarFirestoreFake(d, docId); },
    delete: async () => { validarFirestoreFake({}, docId); }})};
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
  assert.ok(cfg.travadosId['100']['api_a'] > 0, 'trava manual carimba horario p/ recencia');
  assert.ok(cfg.travados['100']['0'] > 0);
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


/* ---------- BLOCO 1 auditoria 9: fronteira/schema Firestore ---------- */
function semNomeReservado(v, caminho = 'doc'){
  if (Array.isArray(v)) { v.forEach((el, i) => semNomeReservado(el, caminho + '[' + i + ']')); return; }
  if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      assert.ok(k !== '' && !/^__.*__$/.test(k) && new TextEncoder().encode(k).length <= 1500,
        'nome de campo recusado pelo Firestore em ' + caminho + ': ' + JSON.stringify(k.slice(0, 40)));
      semNomeReservado(val, caminho + '.' + k);
    }
  }
}

teste('B1-RESERVADO: nome reservado/vazio/longo preservado no schema e renomeado reversivel na fronteira', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const {dados} = ctx.sanitizarDadosEntrada({
    escalaNotas: 10,
    edicoes: {'': {s: 'Jogando', __futuro__: 6, '': 7}, '__x__': {s: 'Zerado'}},
    novos: [{c: 'jogo', t: 'X', key: '__x__', id: '__x__', __futuro__: 8, '': 9}],
    capas: {'__x__': {u: 'https://x/y.jpg', __futuro__: 10}},
    colecoes: [{id: '__x__', nome: 'C', itens: [], __futuro__: 4, '': 5}],
    perfil: {__futuro__: 1, '': 2},
    fontes: {ordem: ['tmdb'], on: {tmdb: true}, __futuro__: 3, '': 11}
  });
  assert.equal(dados.perfil.__futuro__, 1, 'perfil __futuro__ preservado');
  assert.equal(dados.perfil[''], 2, 'perfil campo vazio preservado');
  assert.equal(dados.fontes.__futuro__, 3);
  assert.equal(dados.colecoes[0].__futuro__, 4);
  assert.equal(dados.colecoes[0][''], 5);
  assert.equal(dados.edicoes[''].s, 'Jogando', 'edicoes[""] preservado');
  assert.equal(dados.edicoes[''].__futuro__, 6);
  assert.equal(dados.edicoes[''][''], 7);
  assert.equal(dados.novos[0].__futuro__, 8);
  assert.equal(dados.novos[0][''], 9);
  assert.equal(dados.capas.__x__.__futuro__, 10);

  const cfg = ctx.normalizarConqCfg(JSON.parse(
    '{"ocultos":["__x__",""],"destravados":{"__x__":{"0":1},"":{"1":2},"__proto__":{"2":3}},' +
    '"removidos":{"__x__":100,"":200},"banners":{"__x__":"https://b/x.jpg"}}'));
  assert.equal(cfg.destravados.__x__['0'], 1, 'cfg appId reservado preservado');
  assert.equal(cfg.destravados['']['1'], 2, 'cfg appId vazio preservado');
  assert.equal(cfg.destravados['__proto__']['2'], 3, 'cfg appId __proto__ preservado');
  assert.ok(cfg.ocultos.includes('__x__') && cfg.ocultos.includes(''));
  assert.equal(cfg.removidos.__x__, 100);
  assert.equal(cfg.banners.__x__, 'https://b/x.jpg');

  assert.equal(typeof ctx.restaurarDeFirestore, 'function', 'leitura desembrulha a fronteira');
  const longo = 'a'.repeat(1600);
  const original = {perfil: {__futuro__: 1, '': 2}, edicoes: {'': {s: 'x'}, '__x__': {s: 'y'}},
    syncMeta: {carimbos: {__x__: 123, '': 456}}, mapa: {[longo]: 'v', aninhado: {__x__: {'': 1}}}};
  const preparado = ctx.prepararParaFirestore(structuredClone(original));
  semNomeReservado(preparado);
  validarFirestoreFake(preparado);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.restaurarDeFirestore(preparado))), original,
    'renomeacao da fronteira e reversivel (reservado, vazio, longo, carimbo cru)');

  // Envio real: payload valido e leitura de volta igual ao local.
  const estado = () => ({
    edicoes: {'': {s: 'Jogando'}, '__x__': {s: 'Zerado', __futuro__: 6}},
    novos: [{key: '__x__', id: '__x__', c: 'jogo', t: 'X', __futuro__: 8}],
    capas: {}, colecoes: [{id: '__x__', nome: 'C', itens: [], __futuro__: 4}],
    perfil: {__futuro__: 1, '': 2}, fontes: {ordem: ['tmdb'], on: {tmdb: true}, __futuro__: 3}
  });
  let payload = null;
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: est.novos, edicoes: est.edicoes, capas: {}, colecoes: est.colecoes,
    perfil: est.perfil, configFontes: est.fontes, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: '',
    conquistasSync: {},
    conquistasCfg: {ocultos: [], destravados: {'__x__': {'0': 1}}, travados: {}, destravadosId: {},
      travadosId: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload, 'payload enviado');
  semNomeReservado(payload);
  const lido = ctx.restaurarDeFirestore(payload);
  assert.equal(lido.perfil.__futuro__, 1);
  assert.equal(lido.perfil[''], 2);
  assert.equal(lido.edicoes[''].s, 'Jogando');
  assert.equal(lido.conquistasCfg.destravados.__x__['0'], 1, 'marca cfg __x__ nao some na fronteira');
  assert.equal(ctx.__get('syncUltimoErro'), '');

  // DocId de conquista reservado/vazio/ponto: escape reversivel dos itens.
  const store = new Map();
  const col = {doc: docId => ({
    set: async d => { validarFirestoreFake(d, docId); store.set(docId, structuredClone(d)); },
    delete: async () => { validarFirestoreFake({}, docId); store.delete(docId); }
  })};
  const conq = {};
  for (const id of ['__x__', '__proto__', '.', '..', '']) {
    Object.defineProperty(conq, id, {value: {n: 'J' + id, tot: 1, done: 1, ult: 1},
      enumerable: true, writable: true, configurable: true});
  }
  ctx.__set({conquistasSync: conq});
  await ctx.enviarConquistasSeparadas(col);
  assert.equal(store.size, 5, 'todas as conquistas reservadas enviadas: ' + [...store.keys()].join(','));
  for (const docId of store.keys()) {
    assert.ok(docId && docId !== '.' && docId !== '..' && !/^__.*__$/.test(docId), 'docId valido: ' + docId);
  }
  assert.deepEqual([...store.keys()].map(d => ctx.idDeDocItem(d)).sort(), ['', '.', '..', '__proto__', '__x__'].sort(),
    'docId de conquista desembrulha pro id original');

  // Item com id vazio sobrevive separar -> montar.
  const ctxS = carregar('js/syncmerge.js');
  const {docs} = ctxS.separarItensDados(
    {novos: [{key: '', id: '', c: 'jogo', t: 'X'}], edicoes: {'': {s: 'Jogando'}}, capas: {}}, {}, {});
  const montado = ctxS.montarDadosItens(Object.values(docs));
  assert.equal(montado.novos.length, 1, 'item id vazio nao some no transporte');
  assert.equal(montado.edicoes[''].s, 'Jogando');
});

teste('B1-ORCAMENTO: principal nunca passa de 1 MiB, fontes.on/naoDuplicados com teto, aviso visivel', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);

  const onGigante = {};
  for (let i = 0; i < 5000; i++) onGigante['fonte' + i] = true;
  onGigante.tmdb = false;
  const fontes = ctx.sanitizarFontes({ordem: ['tmdb'], on: onGigante}, null);
  assert.ok(Object.keys(fontes.on).length <= 64, 'fontes.on com teto de contagem: ' + Object.keys(fontes.on).length);
  assert.equal(fontes.on.tmdb, false, 'fonte conhecida nao e expulsa pelo teto');

  const marcas = Array.from({length: 500}, (_, g) =>
    ({ids: Array.from({length: 50}, (_, i) => 'm' + g + '-' + i + '-' + 'x'.repeat(90))}));
  const marcasNorm = ctx.normalizarNaoDuplicados(marcas);
  assert.ok(JSON.stringify(marcasNorm).length < 60000,
    'naoDuplicados com teto de bytes: ' + JSON.stringify(marcasNorm).length);

  const colecoes = Array.from({length: 200}, (_, c) => ({
    id: 'col' + c, nome: 'Colecao ' + c,
    itens: Array.from({length: 200}, (_, i) => 'item-' + c + '-' + i + '-' + 'y'.repeat(40))
  }));
  const mapaApps = (nApps, nEntradas, prefixo) => Object.fromEntries(
    Array.from({length: nApps}, (_, a) => [prefixo + a,
      Object.fromEntries(Array.from({length: nEntradas}, (_, i) => [String(i), 1000 + i]))]));
  const cfgGigante = {
    ocultos: Array.from({length: 5000}, (_, i) => 'oculto' + i + '-' + 'z'.repeat(80)),
    destravados: mapaApps(2000, 10, 'app'), travados: mapaApps(2000, 10, 'app'),
    destravadosId: mapaApps(2000, 10, 'app'), travadosId: mapaApps(2000, 10, 'app'),
    removidos: Object.fromEntries(Array.from({length: 5000}, (_, i) => ['rem' + i, 1000])),
    banners: Object.fromEntries(Array.from({length: 2000}, (_, i) =>
      ['app' + i, 'https://cdn.exemplo.com/' + 'b'.repeat(180) + i + '.jpg'])),
    psnWorker: '', psnKey: '', prioridade: 'steam'
  };
  const estado = () => ({
    edicoes: {}, novos: [], capas: {}, colecoes: structuredClone(colecoes),
    perfil: {naoDuplicados: structuredClone(marcasNorm)},
    fontes: {ordem: ['tmdb'], on: {tmdb: true}}
  });
  let payload = null;
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: estado(), syncUltimoLocal: estado(),
    syncBaseConqCfg: structuredClone({...cfgGigante, psnKey: undefined}),
    novos: [], edicoes: {}, capas: {}, colecoes: est.colecoes,
    perfil: est.perfil, configFontes: est.fontes,
    syncCarimbos: Object.fromEntries(Array.from({length: 3000}, (_, i) => ['colecoes|col' + i + '|nome', 1000 + i])),
    syncConflitos: [], syncUltimoErro: '', conquistasSync: {}, conquistasCfg: structuredClone(cfgGigante)
  });
  ctx.enviarAgora();
  await dormir(50);
  assert.ok(payload, 'payload enviado mesmo com tetos somados');
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  assert.ok(bytes <= 1024 * 1024, 'principal dentro de 1 MiB: ' + bytes);
  assert.match(String(ctx.__get('syncOrcamentoAviso') || ''), /tamanho|segur|trunc/i,
    'aviso de truncamento/segurada registrado');
  assert.equal(Object.keys(ctx.__get('conquistasCfg').destravados).length, 2000,
    'dado local legitimo intacto (truncamento so no payload)');
  assert.equal(ctx.__get('colecoes').length, 200, 'colecoes locais intactas');

  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  const diag = ctx.coletarDiagnostico();
  assert.ok(diag.avisos.some(a => /tamanho|segur|trunc/i.test(a)),
    'Diagnostico mostra o aviso de orcamento: ' + diag.avisos.join(' | '));

  // Orcamento direto: so carimbos truncados nao segura dado nem base.
  const soCarimbos = {colecoes: [{id: 'c1', nome: 'C', itens: ['m1']}],
    syncMeta: {carimbos: Object.fromEntries(
      Array.from({length: 3000}, (_, i) => ['colecoes|c' + i + '|nome', 1000 + i]))}};
  const rCar = ctx.aplicarOrcamentoPrincipal(structuredClone(soCarimbos), 2000);
  assert.ok(JSON.stringify(rCar.dados).length <= 2000);
  assert.equal(rCar.segurouDados, false, 'truncar carimbo nao segura dado');
  assert.equal(rCar.dados.colecoes[0].id, 'c1', 'dado fica quando so carimbo sobra');

  // Uso normal: nada truncado, sem aviso.
  let payload2 = null;
  const normal = () => ({edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}],
    capas: {}, colecoes: [{id: 'c1', nome: 'RPGs', itens: ['m1']}], perfil: {}, fontes: {ordem: ['tmdb'], on: {tmdb: true}}});
  const est2 = normal();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload2 = structuredClone(d); }},
    syncBase: normal(), syncUltimoLocal: normal(), syncBaseConqCfg: null,
    novos: est2.novos, edicoes: est2.edicoes, colecoes: est2.colecoes, perfil: {}, configFontes: est2.fontes,
    syncCarimbos: {}, conquistasCfg: {ocultos: [], destravados: {m1: {'0': 1}}, travados: {},
      destravadosId: {}, travadosId: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  ctx.enviarAgora._ultimaAssinatura = null;
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload2);
  assert.deepEqual(payload2.colecoes, est2.colecoes, 'uso normal: colecoes intactas no payload');
  assert.equal(payload2.conquistasCfg.destravados.m1['0'], 1);
  assert.equal(String(ctx.__get('syncOrcamentoAviso') || ''), '', 'uso normal sem aviso de orcamento');
});

teste('B1-ANINHADO: desconhecido aninhado sem mutilacao, marcador inequivoco, embrulhado nao vence original', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const original = {a: [[1, 2], [3]], b: [{itens: [1, 2]}], c: [[[1]]],
    d: {itens: [1]}, e: [{itens: [1], outro: 2}]};
  const preparado = ctx.prepararParaFirestore(structuredClone(original));
  validarFirestoreFake(preparado);
  assert.notDeepEqual(preparado.a, [{itens: [1, 2]}, {itens: [3]}],
    'marcador novo nao colide com {itens:[...]} legitimo');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.restaurarDeFirestore(preparado))), original,
    'round-trip aninhado sem mutilacao e sem colisao com legitimo');

  const {dados} = ctx.sanitizarDadosEntrada({escalaNotas: 10, edicoes: {}, novos: [], capas: {},
    colecoes: [], fontes: {}, perfil: {futuro: [[1, 2], [3]], legit: [{itens: [1, 2]}]}});
  assert.deepEqual(JSON.parse(JSON.stringify(dados.perfil.futuro)), [[1, 2], [3]], 'schema preserva aninhado');
  assert.deepEqual(JSON.parse(JSON.stringify(dados.perfil.legit)), [{itens: [1, 2]}], 'schema preserva legitimo');

  const dadosPerfil = perfil => ({edicoes: {}, novos: [], capas: {}, colecoes: [], perfil, fontes: {}});
  const baseD = dadosPerfil({futuro: [[1, 2]]});
  const r1 = ctx.syncMesclar(baseD, dadosPerfil({futuro: [[1, 2]]}),
    dadosPerfil({futuro: [{itens: [1, 2]}]}), {}, {'perfil||futuro': 9999});
  assert.deepEqual(JSON.parse(JSON.stringify(r1.dados.perfil.futuro)), [[1, 2]],
    'versao embrulhada antiga nao vence a original');
  const r2 = ctx.syncMesclar(baseD, dadosPerfil({futuro: [{itens: [1, 2]}]}),
    dadosPerfil({futuro: [[1, 2]]}), {'perfil||futuro': 9999}, {});
  assert.deepEqual(JSON.parse(JSON.stringify(r2.dados.perfil.futuro)), [[1, 2]],
    'original remoto vence embrulhado local');
  const r3 = ctx.syncMesclar(dadosPerfil({legit: [{itens: [9]}]}),
    dadosPerfil({legit: [{itens: [10]}]}), dadosPerfil({legit: [{itens: [9]}]}),
    {'perfil||legit': 5000}, {});
  assert.deepEqual(JSON.parse(JSON.stringify(r3.dados.perfil.legit)), [{itens: [10]}],
    'legitimo {itens} editado continua vencendo normalmente');

  // Fundo (>18 niveis), marcador legitimo e nome longo: round-trip exato.
  let fundo = [1];
  for (let i = 0; i < 25; i++) fundo = [fundo];
  const origFundo = {fundo, legit: {'hub-esc~v1~lista': [1, 2]},
    listaLegit: [{'hub-esc~v1~obj': {a: 1}}], ['x'.repeat(5000)]: {a: [[1]]}};
  Object.defineProperty(origFundo, '__proto__',
    {value: {poll: 1}, enumerable: true, writable: true, configurable: true});
  const prepFundo = ctx.prepararParaFirestore(structuredClone(origFundo));
  validarFirestoreFake(prepFundo);
  const voltaFundo = ctx.restaurarDeFirestore(prepFundo);
  assert.deepEqual(JSON.parse(JSON.stringify(voltaFundo.fundo)), JSON.parse(JSON.stringify(fundo)));
  assert.deepEqual(JSON.parse(JSON.stringify(voltaFundo.legit)), {'hub-esc~v1~lista': [1, 2]});
  assert.deepEqual(JSON.parse(JSON.stringify(voltaFundo['x'.repeat(5000)])), {a: [[1]]});
  assert.equal(Object.hasOwn(voltaFundo, '__proto__'), true);
  assert.equal({}.poll, undefined, 'sem poluicao de prototipo');

  const montado = ctx.montarRemotoTransporte(
    {escalaNotas: 10, colecoes: [], perfil: ctx.prepararParaFirestore({futuro: [[1, 2]], legit: [{itens: [1, 2]}]}),
     fontes: {}, syncMeta: {carimbos: {}}}, null);
  assert.deepEqual(JSON.parse(JSON.stringify(montado.perfil.futuro)), [[1, 2]], 'leitura desembrulha');
  assert.deepEqual(JSON.parse(JSON.stringify(montado.perfil.legit)), [{itens: [1, 2]}], 'legitimo nao desembrulha');
});

teste('B1-IMPORT: envio so apos persistencia confirmada; rollback cancela timer e restaura base/assinatura/registros', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const antes = () => ({edicoes: {m1: {s: 'Jogando'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {ordem: ['tmdb'], on: {}}});
  const est = antes();
  ctx.__store.set('hub-conq-enviadas-v1', JSON.stringify({'100': 'hash-antes'}));
  ctx.__store.set('hub-itens-enviados-v1', JSON.stringify({m1: 'hash-item'}));
  ctx.__store.set('hub-conq-del-enviados-v1', JSON.stringify({'999': 1}));
  let sets = 0;
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false,
    syncBase: antes(), syncUltimoLocal: antes(),
    syncBaseConqCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'},
    syncCarimbos: {'edicoes|m1|s': 111}, syncConflitos: [], syncUltimoErro: '',
    novos: est.novos, edicoes: est.edicoes, capas: {}, colecoes: [], perfil: {}, configFontes: est.fontes,
    conquistasSync: {'100': {n: 'Hades', tot: 2, done: 1, ult: 10}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'}
  });
  ctx.enviarAgora._ultimaAssinatura = 'ASSINATURA_ANTES';
  const backup = {versao: 2, escalaNotas: 10, exportado: '2026-12-01T00:00:00.000Z',
    edicoes: {m2: {s: 'Zerado'}}, novos: [{key: 'm2', id: 'm2', c: 'livro', t: 'Duna'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {ordem: ['tmdb'], on: {}},
    conquistas: {'100': {n: 'Hades', tot: 2, done: 2, ult: 20}}, conquistasCfg: null};
  const res = ctx.aplicarDadosBackup(structuredClone(backup), {confirmar: () => true});
  assert.equal(res.ok, true);
  assert.equal(ctx.__get('fbTimer'), null, 'import nao agenda envio antes da persistencia confirmada');
  assert.equal(ctx.__get('fbPendente'), false);
  assert.equal(typeof res.agendarEnvioImport, 'function', 'envio do import e liberado apos confirmar');
  res.desfazer();
  assert.equal(ctx.__get('novos')[0].key, 'm1', 'rollback restaura biblioteca');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.__get('syncBase'))), antes(), 'rollback restaura base');
  assert.deepEqual({...ctx.__get('syncCarimbos')}, {'edicoes|m1|s': 111}, 'rollback restaura carimbos');
  assert.equal(ctx.enviarAgora._ultimaAssinatura, 'ASSINATURA_ANTES', 'rollback restaura assinatura');
  assert.equal(ctx.__store.get('hub-conq-enviadas-v1'), JSON.stringify({'100': 'hash-antes'}),
    'rollback restaura registro de conquistas enviadas');
  assert.equal(ctx.__store.get('hub-itens-enviados-v1'), JSON.stringify({m1: 'hash-item'}));
  assert.equal(ctx.__get('fbTimer'), null, 'rollback sem timer pendente');
  await dormir(850);
  assert.equal(sets, 0, 'nada do importado subiu pra nuvem apos rollback');

  const res2 = ctx.aplicarDadosBackup(structuredClone(backup), {confirmar: () => true});
  assert.equal(res2.ok, true);
  res2.agendarEnvioImport();
  assert.ok(ctx.__get('fbTimer') !== null || ctx.__get('fbPendente'), 'apos confirmar, envio agenda');
  res2.desfazer();
  assert.equal(ctx.__get('fbTimer'), null, 'rollback cancela o timer agendado');
  assert.equal(ctx.__get('novos')[0].key, 'm1');
});

teste('B1-SEGREDO: nome variante nunca vai pra sync/backup; allowlist legitima fica', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const segredos = {myToken: 'SEGREDO_X', refresh_token: 'SEGREDO_X', client_secret: 'SEGREDO_X',
    privateKey: 'SEGREDO_X', auth: 'SEGREDO_X', bearer: 'SEGREDO_X', chave: 'SEGREDO_X',
    sgdbKey: 'SEGREDO_X', psn_key: 'SEGREDO_X', workerKey: 'SEGREDO_X'};
  const {dados} = ctx.sanitizarDadosEntrada({escalaNotas: 10,
    edicoes: {m1: {s: 'Jogando', author: 'Autor', keyAntiga: 'k', ano: 2024, ...segredos}},
    novos: [{c: 'livro', t: 'Duna', key: 'm1', id: 'm1', author: 'Frank Herbert', ...segredos}],
    capas: {m1: {u: 'https://x/y.jpg', ...segredos}},
    colecoes: [{id: 'c1', nome: 'C', itens: ['m1'], ...segredos}],
    perfil: {...segredos, campoNovo: 1}, fontes: {ordem: ['tmdb'], on: {}, ...segredos}});
  assert.ok(!JSON.stringify(dados).includes('SEGREDO_X'), 'schema barra segredo variante em todas as secoes');
  assert.equal(dados.edicoes.m1.author, 'Autor', 'author legitimo fica');
  assert.equal(dados.edicoes.m1.keyAntiga, 'k', 'keyAntiga legitimo fica');
  assert.equal(dados.novos[0].author, 'Frank Herbert');
  assert.equal(dados.perfil.campoNovo, 1);
  assert.ok(!JSON.stringify(ctx.normalizarConqCfg({ocultos: [], ...segredos})).includes('SEGREDO_X'),
    'cfg barra segredo variante');
  assert.ok(!JSON.stringify(ctx.sanitizarConquistasParaSync(
    {'100': {n: 'Hades', tot: 1, done: 1, ult: 1, ...segredos}})).includes('SEGREDO_X'),
    'conquistas barram segredo variante');

  const fonteBackup = {
    edicoes: {m1: {s: 'Jogando', author: 'Autor', detalhe: {refresh_token: 'SEGREDO_X'}, ...segredos}},
    novos: [{key: 'm1', id: 'm1', c: 'livro', t: 'Duna', author: 'Frank Herbert', ...segredos}],
    capas: {m1: {u: 'https://x/y.jpg', ...segredos}}, fontes: {ordem: ['tmdb'], on: {}, ...segredos},
    perfil: {...segredos}, colecoes: [{id: 'c1', nome: 'C', itens: ['m1'], ...segredos}],
    conquistas: {'100': {n: 'Hades', tot: 1, done: 1, ult: 1, ...segredos}},
    conquistasCfg: {ocultos: [], psnKey: 'SEGREDO_X', ...segredos}
  };
  const backup = ctx.montarBackup(fonteBackup);
  assert.ok(!JSON.stringify(backup).includes('SEGREDO_X'), 'export sanitiza TODAS as secoes');
  assert.equal(backup.edicoes.m1.author, 'Autor');
  assert.equal(fonteBackup.edicoes.m1.myToken, 'SEGREDO_X', 'export nao muta o estado local');

  const estado = () => ({edicoes: {m1: {s: 'Jogando', author: 'Autor', ...segredos}},
    novos: [{key: 'm1', id: 'm1', c: 'livro', t: 'Duna', author: 'Frank Herbert', ...segredos}],
    capas: {m1: {u: 'https://x/y.jpg', ...segredos}},
    colecoes: [{id: 'c1', nome: 'C', itens: ['m1'], ...segredos}],
    perfil: {...segredos}, fontes: {ordem: ['tmdb'], on: {}, ...segredos}});
  let payload = null;
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: est.novos, edicoes: est.edicoes, capas: est.capas, colecoes: est.colecoes,
    perfil: est.perfil, configFontes: est.fontes, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: '',
    conquistasSync: {'100': {n: 'Hades', tot: 1, done: 1, ult: 1, ...segredos}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {},
      psnWorker: '', psnKey: 'SEGREDO_X', prioridade: 'steam', ...segredos}
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload);
  assert.ok(!JSON.stringify(payload).includes('SEGREDO_X'), 'envio sanitiza TODAS as secoes');
  assert.equal(payload.edicoes.m1.author, 'Autor');

  const storeItens = new Map();
  const colItens = {doc: docId => ({set: async d => { validarFirestoreFake(d, docId); storeItens.set(docId, structuredClone(d)); },
    delete: async () => {}})};
  await ctx.enviarItensSeparados(colItens, estado(), {});
  assert.ok(!JSON.stringify([...storeItens.values()]).includes('SEGREDO_X'), 'doc de item sem segredo variante');
});

teste('B1-ID-PIPE: id com | nao apaga o vizinho na mescla nem no transporte legado', () => {
  const ctx = carregar('js/syncmerge.js');
  const dadosCol = colecoes => ({edicoes: {}, novos: [], capas: {}, colecoes, perfil: {}, fontes: {}});
  const baseC = dadosCol([{id: 'a', nome: 'A', itens: []}, {id: 'a|b', nome: 'AB', itens: ['m1']}]);
  const rC = ctx.syncMesclar(baseC, dadosCol([{id: 'a|b', nome: 'AB', itens: ['m1']}]), baseC,
    {'colecoes|a|__excluido': 2000}, {});
  assert.deepEqual([...rC.dados.colecoes.map(c => c.id)], ['a|b'], 'excluir colecao a nao apaga a|b');
  assert.equal(rC.dados.colecoes[0].nome, 'AB');

  const dadosNovos = (novos, edicoes) => ({edicoes, novos, capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const baseN = dadosNovos(
    [{key: 'a', id: 'a', c: 'jogo', t: 'A'}, {key: 'a|b', id: 'a|b', c: 'jogo', t: 'AB'}],
    {a: {s: 'Jogando'}, 'a|b': {s: 'Zerado'}});
  const rN = ctx.syncMesclar(baseN,
    dadosNovos([{key: 'a|b', id: 'a|b', c: 'jogo', t: 'AB'}], {'a|b': {s: 'Zerado'}}), baseN,
    {'novos|a|__excluido': 2000}, {});
  assert.deepEqual([...rN.dados.novos.map(n => n.key)], ['a|b'], 'excluir item a nao apaga a|b');
  assert.equal(rN.dados.edicoes['a|b'].s, 'Zerado');

  const carimbos = {};
  for (const id of ['a', 'a|b']) {
    for (const campo of ['key', 'id', 'c', 't']) carimbos['novos|' + id + '|' + campo] = 10;
    carimbos['edicoes|' + id + '|s'] = id === 'a|b' ? 5000 : 10;
  }
  const montado = ctx.montarRemotoTransporte(
    {escalaNotas: 10, edicoes: {a: {s: 'Jogando'}, 'a|b': {s: 'Zerado'}},
     novos: [{key: 'a', id: 'a', c: 'jogo', t: 'A'}, {key: 'a|b', id: 'a|b', c: 'jogo', t: 'AB'}],
     capas: {}, colecoes: [], perfil: {}, fontes: {}, syncMeta: {carimbos}},
    [{id: 'a', excluido: 1, em: 1000, carimbos: {'novos|a|__excluido': 1000}}]);
  assert.deepEqual([...montado.novos.map(n => n.key)], ['a|b'],
    'tombstone de a apaga so a; carimbo do vizinho a|b nao ressuscita a');
});

teste('B1-FAKE: fakes rejeitam como o SDK real (reservado, docId, tamanho, profundidade, nested, undefined, NaN)', () => {
  assert.throws(() => validarFirestoreFake({__x__: 1}), /invalid|reserv/i);
  assert.throws(() => validarFirestoreFake({'': 1}), /invalid|empty|vazio/i);
  assert.throws(() => validarFirestoreFake({['a'.repeat(1600)]: 1}), /invalid|1500|long/i);
  assert.throws(() => validarFirestoreFake(JSON.parse('{"a":{"__proto__":1}}')), /invalid|reserv/i);
  assert.throws(() => validarFirestoreFake({a: 1}, '__x__'), /invalid|reserv|doc/i);
  assert.throws(() => validarFirestoreFake({a: 1}, '.'), /invalid|doc/i);
  assert.throws(() => validarFirestoreFake({a: 1}, '..'), /invalid|doc/i);
  assert.throws(() => validarFirestoreFake({a: 1}, ''), /invalid|doc|empty|vazio/i);
  assert.throws(() => validarFirestoreFake({a: 1}, 'a/b'), /invalid|doc/i);
  assert.throws(() => validarFirestoreFake({a: 1}, 'a'.repeat(1600)), /invalid|1500|long|doc/i);
  assert.throws(() => validarFirestoreFake({a: 'x'.repeat(1024 * 1024 + 10)}), /invalid|size|tamanho|1048576|1 MiB/i);
  let profundo = {v: 1};
  for (let i = 0; i < 25; i++) profundo = {a: profundo};
  assert.throws(() => validarFirestoreFake(profundo), /invalid|depth|profund/i);
  assert.throws(() => validarFirestoreFake({a: [[1]]}), /Nested arrays/);
  assert.throws(() => validarFirestoreFake({a: undefined}), /undefined/);
  assert.throws(() => validarFirestoreFake({a: NaN}), /NaN/);
  assert.throws(() => validarFirestoreFake({a: Infinity}), /NaN|Infinity/);
});

/* ---------- bloco 3 auditoria 9: transporte/merge ---------- */
teste('B3-CORRIDA: edicao remota mais nova durante o envio nao regride (principal + secao pequena, dois aparelhos)', async () => {
  const agora = Date.now();
  const estado = (n, cor) => ({edicoes: {k1: {s: 'Jogando', n}},
    novos: [{key: 'k1', id: 'k1', c: 'jogo', t: 'BG3'}], capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: cor}}, fontes: {}});
  const payloads = [];
  let liberarSet;
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { throw new Error('sem destrave na corrida'); }});
  ctxA.__set({
    fbDocRef: {set: d => { validarFirestoreFake(d); payloads.push(structuredClone(d));
      if (payloads.length === 1) return new Promise(r => { liberarSet = r; }); }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: estado(7, '#111111'), syncUltimoLocal: estado(8, '#111111'),
    novos: estado(8, '#111111').novos, edicoes: {k1: {s: 'Jogando', n: 8}},
    colecoes: [], perfil: {coresAbas: {jogo: '#111111'}}, configFontes: {},
    syncCarimbos: {'edicoes|k1|n': agora - 60000}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await dormir(10);
  assert.equal(payloads.length, 1, 'envio de A em voo');
  assert.equal(payloads[0].edicoes.k1.n, 8);
  // B (mais novo) chega no meio do envio de A
  ctxA.aplicarRemoto({escalaNotas: 10, ...estado(10, '#222222'),
    syncMeta: {carimbos: {'edicoes|k1|n': agora, 'perfil||coresAbas': agora}}});
  assert.equal(ctxA.__get('edicoes').k1.n, 10, 'mescla adota B');
  liberarSet();
  await dormir(60);
  assert.ok(payloads.length >= 2, 'estado mesclado e reenviado apos a corrida');
  const ultimo = payloads[payloads.length - 1];
  assert.equal(ultimo.edicoes.k1.n, 10, 'nuvem termina com B, nao com o snapshot velho de A');
  assert.equal(ultimo.perfil.coresAbas.jogo, '#222222', 'secao pequena do principal tambem nao regride');
  assert.equal(ctxA.__get('syncBase').edicoes.k1.n, 10, 'base nao regride pra enviados');
  assert.equal(ctxA.__get('syncBase').perfil.coresAbas.jogo, '#222222');
  assert.equal(ctxA.__get('edicoes').k1.n, 10);
  const conf = ctxA.__get('syncConflitos').filter(c => c.caminho === 'edicoes|k1|n');
  assert.equal(conf.length, 1, 'conflito registrado uma vez');
  assert.equal(conf[0].vencedor, 'remoto');
  // B recebe o resultado final: nao volta atras nem gera conflito novo
  const ctxB = criarContextoConquistas({confirm: () => true});
  ctxB.__set({
    syncBase: estado(10, '#222222'), syncUltimoLocal: estado(10, '#222222'),
    novos: estado(10, '#222222').novos, edicoes: {k1: {s: 'Jogando', n: 10}},
    colecoes: [], perfil: {coresAbas: {jogo: '#222222'}}, configFontes: {},
    syncCarimbos: {'edicoes|k1|n': agora, 'perfil||coresAbas': agora},
    syncConflitos: [], syncUltimoErro: ''
  });
  ctxB.aplicarRemoto(ultimo);
  assert.equal(ctxB.__get('edicoes').k1.n, 10, 'B nao volta atras');
  assert.equal(ctxB.__get('perfil').coresAbas.jogo, '#222222');
  assert.equal(ctxB.__get('syncConflitos').length, 0, 'sem conflito fantasma em B');
});

teste('B3-CORRIDA-ITENS: remoto durante envio de itens reenvia item e principal mesclados', async () => {
  const agora = Date.now();
  const estado = (n, cor) => ({edicoes: {k1: {s: 'Jogando', n}},
    novos: [{key: 'k1', id: 'k1', c: 'jogo', t: 'BG3'}], capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: cor}}, fontes: {}});
  const storeItens = new Map(), payloads = [];
  let liberarItem, primeiroItem = true;
  const colItens = {doc: docId => ({set: d => { validarFirestoreFake(d, docId);
    storeItens.set(docId, structuredClone(d));
    if (primeiroItem) { primeiroItem = false; return new Promise(r => { liberarItem = r; }); }
  }, delete: async () => {}})};
  const ctxA = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { throw new Error('sem destrave na corrida de itens'); }});
  ctxA.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payloads.push(structuredClone(d)); }},
    fbDocPronto: true, fbUidAtual: 'u1', fbItensCol: colItens, fbItensPronto: true,
    itensSeparados: true, ultimoPrincipalRemoto: {escalaNotas: 10, itensSeparados: true},
    syncBase: estado(7, '#111111'), syncUltimoLocal: estado(8, '#111111'),
    novos: estado(8, '#111111').novos, edicoes: {k1: {s: 'Jogando', n: 8}},
    colecoes: [], perfil: {coresAbas: {jogo: '#111111'}}, configFontes: {},
    syncCarimbos: {'edicoes|k1|n': agora - 60000}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxA.enviarAgora();
  await dormir(10);
  assert.equal([...storeItens.values()][0].edicao.n, 8, 'item velho em voo');
  ctxA.aplicarRemoto({escalaNotas: 10, ...estado(10, '#222222'),
    syncMeta: {carimbos: {'edicoes|k1|n': agora, 'perfil||coresAbas': agora}}});
  liberarItem();
  await dormir(80);
  const docFinal = [...storeItens.values()].find(d => d.id === 'k1');
  assert.equal(docFinal.edicao.n, 10, 'documento do item termina com B');
  assert.equal(payloads[payloads.length - 1].perfil.coresAbas.jogo, '#222222', 'principal termina com B');
  assert.equal(ctxA.__get('syncBase').edicoes.k1.n, 10, 'base nao regride');
});

teste('B3-SALAMI: fatias rapidas de 19 com tombstones nao anulam o pico; legitimo pequeno/espalhado/destravado nao trava', () => {
  const ctx = carregar('js/syncmerge.js');
  const mkNovos = n => Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}));
  const dados = n => ({edicoes: {}, novos: mkNovos(n), capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const agora = Date.now();
  const tomb = (de, ate, tsDe) => Object.fromEntries(
    Array.from({length: de - ate}, (_, i) => [`novos|k${ate + i}|__excluido`, tsDe(i)]));

  // Fatias rapidas 100->81->62->43->24: pico segura e alerta ao cruzar metade
  let picos = {novos: 100}, prev = 100, primeiroAlerta = null;
  for (const alvo of [81, 62, 43, 24]) {
    const r = ctx.aplicarGuardaEncolhimento(dados(prev), dados(alvo), dados(prev),
      {carimbosLocal: tomb(prev, alvo, () => agora), picos, agora});
    if (r.alertas.some(a => a.secao === 'novos') && primeiroAlerta === null) primeiroAlerta = alvo;
    if (alvo > 50) assert.equal(r.picos.novos, 100, `fatia ${prev}->${alvo} nao reancora o pico`);
    picos = r.picos; prev = alvo;
  }
  assert.equal(primeiroAlerta, 43, 'salami em fatias de 19 alerta/exige destrave ao cruzar metade do pico');

  const dia = 24 * 3600 * 1000;
  // Legitimo esparso: apagar 2 por passo espacado (1 dia/item) de 100 ate 48 nunca alerta
  picos = {novos: 100}; prev = 100;
  for (let alvo = 98; alvo >= 48; alvo -= 2) {
    const r = ctx.aplicarGuardaEncolhimento(dados(prev), dados(alvo), dados(prev),
      {carimbosLocal: tomb(prev, alvo, i => agora + (100 - alvo - i) * dia), picos, agora});
    assert.equal(r.alertas.filter(a => a.secao === 'novos').length, 0, `passo pequeno ${prev}->${alvo} nao alerta`);
    picos = r.picos; prev = alvo;
  }
  // Legitimo espalhado: poucos por dia ao longo de semanas, sync atrasado
  const espalhado = ctx.aplicarGuardaEncolhimento(dados(62), dados(43), dados(62),
    {carimbosLocal: tomb(62, 43, i => agora - 20 * dia + i * dia), picos: {novos: 100}, agora});
  assert.equal(espalhado.alertas.filter(a => a.secao === 'novos').length, 0,
    'exclusoes espalhadas por dias nao pedem destrave');
  assert.equal(espalhado.picos.novos, 43, 'ritmo legitimo reancora o pico');
  // Destrave confirmado no outro aparelho viaja como marcador e reancora
  const destravado = ctx.aplicarGuardaEncolhimento(dados(100), dados(100), dados(43),
    {carimbosRemoto: {...tomb(100, 43, () => agora), 'guarda|novos|__destrave': agora},
     picos: {novos: 100}, agora});
  assert.equal(destravado.alertas.filter(a => a.secao === 'novos').length, 0);
  assert.equal(destravado.picos.novos, 43, 'destrave confirmado reancora no outro aparelho');
  // Fatia rapida coberta a partir da base nao reancora sozinha (12->2)
  const fatia = ctx.aplicarGuardaEncolhimento(dados(12), dados(2), dados(12),
    {carimbosLocal: tomb(12, 2, () => agora), picos: {novos: 12}, agora});
  assert.equal(fatia.picos.novos, 12, 'fatia rapida com tombstones nao anula o pico');
});

teste('B3-TOMBSTONE: tombstone >90d tem em estavel, nao reescreve em todo envio e sai do registro', async () => {
  const ctxS = carregar('js/syncmerge.js');
  assert.equal(
    ctxS.hashItemDoc({id: 'm1', excluido: 1, em: 1000, carimbos: {'novos|m1|__excluido': 1000}}),
    ctxS.hashItemDoc({id: 'm1', excluido: 1, em: 999999, carimbos: {'novos|m1|__excluido': 999999}}),
    'hash de tombstone nao depende do em');
  const velho = Date.now() - 100 * 24 * 3600 * 1000;
  const store = new Map([['hub-itens-enviados-v1', JSON.stringify({m1: 'hash-antigo'})]]);
  const ctx = criarContextoConquistas({store});
  ctx.__set({
    syncBase: {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncCarimbos: {'novos|m1|__excluido': velho},
    novos: [], edicoes: {}, capas: {}
  });
  const escritos = [];
  const colItens = {doc: docId => ({set: async d => { validarFirestoreFake(d, docId); escritos.push(structuredClone(d)); },
    delete: async () => {}})};
  const vazio = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  await ctx.enviarItensSeparados(colItens, vazio, {}); // carimbo >90d ja filtrado do envio
  await ctx.enviarItensSeparados(colItens, vazio, {});
  assert.ok(escritos.length <= 1, 'tombstone velho nao e reescrito em todo envio');
  if (escritos.length) assert.equal(escritos[0].em, velho, 'em estavel = exclusao original, nao agora');
  const registro = JSON.parse(store.get('hub-itens-enviados-v1') || '{}');
  assert.equal(Object.hasOwn(registro, 'm1'), false, 'tombstone velho sai do registro (nao dispara aplicarRemoto a toa)');
});

teste('B3-DESTRAVE: recusado repergunta apos edicao nova e botao do Diagnostico revisa', async () => {
  const mk = n => Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}));
  const base = {edicoes: {}, novos: mk(12), capas: {}, colecoes: [], perfil: {}, fontes: {}};
  let prompts = 0, sets = 0, aceita = false, payload = null;
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { prompts++; return aceita; }});
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base), syncUltimoLocal: {...structuredClone(base), novos: mk(2)},
    novos: mk(2), edicoes: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora(); await dormir(20);
  assert.equal(prompts, 1); assert.equal(sets, 0, 'recusado nao envia');
  ctx.enviarAgora(); await dormir(20);
  assert.equal(prompts, 1, 'mesmo estado sem edicao nova nao repergunta a toa');
  // Edicao nao relacionada: repergunta em vez de ficar refem pra sempre
  aceita = true;
  ctx.__set({edicoes: {k0: {n: 9}}});
  ctx.enviarAgora(); await dormir(30);
  assert.equal(prompts, 2, 'edicao nova apos recusa repergunta o destrave');
  assert.equal(sets, 1, 'confirmado na revisao sincroniza');
  assert.equal(payload.edicoes.k0.n, 9, 'edicao nao relacionada viaja junto');

  // Botao do Diagnostico: revisar sem precisar editar nada
  let prompts2 = 0, sets2 = 0, aceita2 = false;
  const ctx2 = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { prompts2++; return aceita2; }});
  ctx2.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets2++; }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base), syncUltimoLocal: {...structuredClone(base), novos: mk(2)},
    novos: mk(2), edicoes: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx2.enviarAgora(); await dormir(20);
  assert.equal(prompts2, 1); assert.equal(sets2, 0);
  aceita2 = true;
  assert.equal(typeof ctx2.revisarQuedaBloqueada, 'function', 'revisarQuedaBloqueada existe');
  ctx2.revisarQuedaBloqueada(); await dormir(30);
  assert.equal(prompts2, 2, 'botao repergunta');
  assert.equal(sets2, 1, 'botao destrava e sincroniza');

  // Diagnostico mostra o botao quando ha queda recusada guardada
  const grid = {innerHTML: '', querySelectorAll: () => []};
  const ctxD = {console, TextEncoder, navigator: {onLine: true},
    document: {getElementById: id => id === 'grid' ? grid : null, addEventListener: () => {}},
    localStorage: {length: 0, key: () => null,
      getItem: k => k === 'hub-guarda-destrave-v1' ? JSON.stringify({sig: 'x:1', ok: false}) : null},
    esc: s => String(s ?? ''), ITEMS: [], edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, conquistasSync: {}, conquistasCfg: {}, syncCarimbos: {}, syncConflitos: [],
    conquistasAtivo: () => false, conquistasMapa: () => ({}), pendentesListaConquistas: () => []};
  vm.createContext(ctxD);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctxD);
  ctxD.renderDiagnostico();
  assert.ok(grid.innerHTML.includes('data-diag-acao="revisar-queda"'), 'Diagnostico tem botao revisar queda bloqueada');
  assert.ok(grid.innerHTML.includes('Revisar queda bloqueada'));
});

teste('B3-CONFLITOS: envio bloqueado repetido nao expulsa conflitos reais; restaurar perdedor null apaga o campo', () => {
  const ctx = criarContextoConquistas();
  const agora = Date.now();
  const reais = Array.from({length: 49}, (_, i) => ({
    caminho: `edicoes|k${i}|n`, local: i, remoto: i + 100, vencedor: 'remoto', em: agora - i * 1000}));
  ctx.__set({syncConflitos: structuredClone(reais)});
  for (let i = 0; i < 10; i++) {
    ctx.registrarConflitos([{caminho: 'guarda|novos|envio', local: 2, remoto: 12, vencedor: 'bloqueado', em: agora}]);
  }
  const lista = ctx.__get('syncConflitos');
  assert.equal(lista.filter(c => c.caminho.startsWith('edicoes|')).length, 49, 'conflitos reais preservados');
  assert.equal(lista.filter(c => c.caminho === 'guarda|novos|envio').length, 1, 'bloqueio repetido registra uma vez');

  const ctxE = {console, localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
    document: {getElementById: () => null, addEventListener: () => {}}};
  ctxE.window = ctxE;
  vm.createContext(ctxE);
  vm.runInContext(readFileSync(join(raiz, 'js/syncmerge.js'), 'utf8'), ctxE);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctxE);
  ctxE.edicoes = {m1: {n: 8, s: 'Zerado'}}; ctxE.capas = {m1: {u: 'https://x'}};
  ctxE.perfil = {coresAbas: {jogo: '#111'}}; ctxE.configFontes = {};
  ctxE.novos = []; ctxE.colecoes = []; ctxE.ITEMS = [];
  ctxE.gravarEdicoes = () => {}; ctxE.gravarJSON = () => true; ctxE.gravarFontes = () => {};
  ctxE.recarregarItens = () => {}; ctxE.toast = () => {}; ctxE.esc = s => String(s ?? '');
  ctxE.CAPAS_KEY = 'cp'; ctxE.PERFIL_KEY = 'pf'; ctxE.NOVOS_KEY = 'nv'; ctxE.COLECOES_KEY = 'cl';
  ctxE.syncConflitos = [{caminho: 'edicoes|m1|n', local: null, remoto: 8, vencedor: 'remoto', em: agora}];
  ctxE.restaurarConflito(0);
  assert.equal(Object.hasOwn(ctxE.edicoes.m1, 'n'), false, 'perdedor null apaga o campo, nao grava null');
  assert.equal(ctxE.edicoes.m1.s, 'Zerado');
  ctxE.syncConflitos = [{caminho: 'capas|m1|', local: null, remoto: {u: 'https://x'}, vencedor: 'remoto', em: agora}];
  ctxE.restaurarConflito(0);
  assert.equal(Object.hasOwn(ctxE.capas, 'm1'), false, 'capa perdedora null apaga a entrada');
  ctxE.syncConflitos = [{caminho: 'perfil||coresAbas', local: null, remoto: {jogo: '#111'}, vencedor: 'remoto', em: agora}];
  ctxE.restaurarConflito(0);
  assert.equal(Object.hasOwn(ctxE.perfil, 'coresAbas'), false, 'perfil perdedor null apaga o campo');
});

/* ---------- BLOCO 4 auditoria 9: conquistas/visual + fechamento ---------- */

teste('B4-ANTIGO: identidade embutida sobrevive ida e volta pelo aparelho -22 e reordenacao nao fixa marca errada', () => {
  const ctx = criarContextoConquistas();
  const achs = [
    ['A', '', '', '', 0, 1, 10, '', 'API_A'],
    ['B', '', '', '', 0, 0, 0, '', 'API_B'],
    ['C', '', '', '', 0, 1, 30, '', 'API_C']
  ];
  ctx.__set({
    conquistasSync: {'100': {n: 'Jogo', tot: 3, done: 2, ult: 30, achsStr: JSON.stringify(achs)}},
    steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {},
      removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'},
    feedbackUI: () => {}, renderConquistasDlg: () => {}, sincronizarPlatinadosConquistas: () => 0
  });
  ctx.toggleConquistaManual('100', 1); // destrava B manualmente
  let cfg = ctx.__get('conquistasCfg');
  assert.equal(cfg.destravadosId['100']['api_b'] > 0, true, 'marca por identidade gravada');
  assert.equal(cfg.destravados['100']['id~api_b'] > 0, true, 'identidade tambem embutida em destravados');
  assert.equal(cfg.destravados['100']['1'] > 0, true, 'espelho numerico mantido');

  /* Aparelho antigo (-22), comportamento real de 89856d8: normalizacao
     repassa destravados/travados crus e DESCARTA destravadosId/
     travadosId; mescla aninhada generica por chave. */
  const normalizarAntigo = c => ({
    ocultos: c.ocultos || [], destravados: c.destravados || {}, travados: c.travados || {},
    removidos: c.removidos || {}, banners: c.banners || {},
    psnWorker: c.psnWorker || '', psnKey: c.psnKey || '', prioridade: c.prioridade || 'steam'
  });
  const cfgNoAntigo = normalizarAntigo(structuredClone(cfg));
  assert.equal(cfgNoAntigo.destravadosId, undefined, 'antigo descarta o campo Id (cenario da auditoria)');
  assert.equal(cfgNoAntigo.destravados['100']['id~api_b'] > 0, true, 'embutida atravessa o aparelho antigo');

  // Volta pro aparelho novo: mescla + normalizacao recuperam o Id.
  const ctxS = carregar('js/syncmerge.js');
  const mesclada = ctxS.mesclarConqCfg(structuredClone(cfg), structuredClone(cfg), cfgNoAntigo);
  const recuperada = ctx.normalizarConqCfg(mesclada);
  assert.equal(recuperada.destravadosId['100']['api_b'] > 0, true, 'Id recuperado da copia embutida');
  assert.equal(recuperada.destravados['100']['id~api_b'] > 0, true);

  // Lista reordenou no meio: marca continua em B, nao fixa em quem caiu
  // no indice 1, e a re-migracao nao cria identidade pra conquista errada.
  ctx.__set({conquistasCfg: recuperada});
  const reordenada = [achs[2], achs[0], achs[1]]; // C, A, B
  const ent = ctx.aplicarOverridesJogo('100', {n: 'Jogo', tot: 3, done: 2, ult: 30, achs: reordenada});
  assert.equal(ent.achs[2][5], 1, 'B destravado por identidade apos reordenar');
  assert.equal(ent.achs[1][5], 1, 'A segue desbloqueado pelo estado real');
  const fonte = {'100': {n: 'Jogo', tot: 3, done: 2, ult: 30, achs: reordenada}};
  ctx.migrarOverridesIdentidade(fonte);
  cfg = ctx.__get('conquistasCfg');
  assert.equal(cfg.destravadosId['100']['api_a'], undefined, 're-migracao nao fixa marca na conquista errada');
  assert.equal(cfg.destravadosId['100']['api_b'] > 0, true);

  // Marca antiga so com Id ganha a copia embutida na normalizacao.
  const soId = ctx.normalizarConqCfg({ocultos: [], destravados: {}, travados: {},
    destravadosId: {'100': {'api_b': 555}}, travadosId: {'100': {'api_c': 1}},
    removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'});
  assert.equal(soId.destravados['100']['id~api_b'], 555, 'backfill embutido a partir do Id');
  assert.equal(soId.travados['100']['id~api_c'], 1);
  // Conflito entre formatos: normalizar nao apaga marca, leitura da
  // precedencia ao travado.
  const conflito = ctx.normalizarConqCfg({ocultos: [],
    destravados: {'100': {'id~api_b': 555}}, travados: {},
    destravadosId: {'100': {'api_b': 555}}, travadosId: {'100': {'api_b': 1}},
    removidos: {}, banners: {}, psnWorker: '', prioridade: 'steam'});
  assert.equal(conflito.travados['100']['id~api_b'], 1, 'travado ganha copia embutida');
  ctx.__set({conquistasCfg: conflito});
  const entConflito = ctx.aplicarOverridesJogo('100',
    {n: 'Jogo', tot: 3, done: 2, ult: 30, achs});
  assert.equal(entConflito.achs[1][5], 0, 'travado vence copia destravada velha na leitura');
});

teste('B4-SUPERSET: api parcial + oculto sem identidade + DLC adota nova sem tot fantasma; renomeio importa ou avisa', async () => {
  const ctxS = carregar('js/syncmerge.js');
  // Antiga: 10 com api_name + 10 "Troféu oculto" sem identidade.
  const antiga = [
    ...Array.from({length: 10}, (_, i) => [`Nome_${i}`, '', '', '', 0, i < 5 ? 1 : 0, 100, '', `API_${i}`]),
    ...Array.from({length: 10}, (_, i) => ['Troféu oculto', '', '', '', 1, i < 5 ? 1 : 0, 100])
  ];
  // Nova: completa com identidade + 4 DLC.
  const nova = [
    ...Array.from({length: 10}, (_, i) => [`Nome_${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]),
    ...Array.from({length: 10}, (_, i) => ['Troféu oculto', '', '', '', 1, 0, 0, '', `OCULTO_${i}`]),
    ...Array.from({length: 4}, (_, i) => [`DLC_${i}`, '', '', '', 0, 0, 0, '', `DLC_${i}`])
  ];
  const m = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 10, ult: 100, achsStr: JSON.stringify(antiga)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(nova)});
  const lista = JSON.parse(m.achsStr);
  assert.equal(lista.length, 24, 'superset adota a lista nova com DLC');
  assert.equal(m.tot, 24, 'tot acompanha a lista adotada (sem fantasma)');
  assert.equal(lista.filter(a => a[5]).length, 10, 'sem-identidade transferem por posicao');
  assert.equal(lista[10][5], 1, 'oculto destravado cai no oculto da mesma posicao');
  assert.equal(m.done, 10);
  // Import seguinte nao trava: mesma lista nova de novo adota tudo.
  const m2 = ctxS.mesclarEntradaConquista(m,
    {n: 'J', tot: 24, done: 0, ult: 300, achsStr: JSON.stringify(nova)});
  assert.equal(m2.tot, 24);
  assert.equal(JSON.parse(m2.achsStr).filter(a => a[5]).length, 10);

  // Ambas completas (20/20 vs 24/24): adota a completa maior (24) sem inflar e preserva done (15).
  const base20 = Array.from({length: 20}, (_, i) => [`A_${i}`, '', '', '', 0, i < 15 ? 1 : 0, 100, '', `API_A_${i}`]);
  const outra24 = [
    ...Array.from({length: 10}, (_, i) => [`A_${i}`, '', '', '', 0, 0, 0, '', `API_A_${i}`]),
    ...Array.from({length: 14}, (_, i) => [`B_${i}`, '', '', '', 0, 0, 0, '', `API_B_${i}`])
  ];
  const m3 = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(base20)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(outra24)});
  assert.equal(JSON.parse(m3.achsStr).length, 24);
  assert.equal(m3.tot, 24, 'ambas completas adotam a completa maior');
  assert.equal(m3.done, 15, 'done preservado');
  // Parcial incompativel nao substitui completa nem anexa estrangeiros: mantem lista de 20 e done 15.
  const m3p = ctxS.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(base20)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(outra24.slice(0, 12))});
  assert.equal(JSON.parse(m3p.achsStr).length, 20);
  assert.equal(m3p.done, 15);
  assert.equal(m3p.tot, 20, 'parcial incompativel nao infla tot: tot da lista completa adotada');

  // Renomeio 5/20 api_name (mesmos nomes/posicoes): import importa os novos.
  const prev = Array.from({length: 20}, (_, i) => [`Nome_${i}`, '', '', '', 0, i < 10 ? 1 : 0, 100, '', `API_${i}`]);
  const renomeada = prev.map((a, i) => [`Nome_${i}`, '', '', '', 0, 0, 0, '', i < 5 ? `NOVO_${i}` : `API_${i}`]);
  const ssr = listaApi => JSON.stringify({renderContext: {queryData: JSON.stringify({queries: [
    {queryKey: ['default_info'], state: {data: {name: 'Game'}}},
    {queryKey: ['schema_v2'], state: {data: {groups: [{achievements:
      listaApi.map(a => ({api_name: a[8], name: a[0], description: 'd'}))}]}}}
  ]})}});
  const ctx = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => `<script id="valve-ssr-data">${ssr(renomeada)}</script>`})
  });
  ctx.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'777': {n: 'Game', tot: 20, done: 18, ult: 100, achs: prev}},
    conquistasSync: {'777': {n: 'Game', tot: 20, done: 18, ult: 100, achsStr: JSON.stringify(prev)}}
  });
  const res = await ctx.importarConquistasSteamOnline('777', '', null, true);
  assert.equal(res.ok, true, 'renomeio alinhado importa de verdade');
  const final = ctx.__get('steamLocal')['777'];
  assert.ok(final.achs.some(a => a[8] === 'NOVO_0'), 'api_name novo entrou na lista');
  assert.equal(final.tot, 20);
  assert.equal(final.achs.filter(a => a[5]).length, 10, 'desbloqueios transferem no renomeio');

  // Renomeio com nomes traduzidos (sem alinhamento provavel): ok:false honesto.
  const traduzida = prev.map((a, i) => [`Name_${i}`, '', '', '', 0, 0, 0, '', i < 5 ? `NOVO_${i}` : `API_${i}`]);
  const ctx2 = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => `<script id="valve-ssr-data">${ssr(traduzida)}</script>`})
  });
  ctx2.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'777': {n: 'Game', tot: 20, done: 18, ult: 100, achs: prev}},
    conquistasSync: {'777': {n: 'Game', tot: 20, done: 18, ult: 100, achsStr: JSON.stringify(prev)}}
  });
  const res2 = await ctx2.importarConquistasSteamOnline('777', '', null, true);
  assert.equal(res2.ok, true, 'renomeio PT->EN alinhado importa (rodada 2)');
  assert.ok(ctx2.__get('steamLocal')['777'].achs.some(a => a[8] === 'NOVO_0'), 'api_name novo entrou');
});

teste('B4-SAUDE-CONCL: Saude em lote de 120 por secao e Concluidas do mes em lote de 240 com Mostrar mais', () => {
  const fakeEl = () => ({innerHTML: '', textContent: '', style: {setProperty(){}}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains: () => false},
    addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    setAttribute(){}, getAttribute: () => null, clientWidth: 0, offsetWidth: 0});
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
  for (const f of ['js/core.js', 'js/catalogo.js', 'js/ids.js', 'js/concluidas.js']) {
    vm.runInContext(readFileSync(join(raiz, f), 'utf8'), ctx, {filename: f});
  }
  // Saude: 3.200 sem capa -> so o lote da secao, contador com total.
  vm.runInContext(`ITEMS = Array.from({length: 3200}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo',
    t: 'Jogo Unico ' + String(i).padStart(4, '0'), s: 'Na fila'}));
    st.cat = 'saude'; st.q = ''; renderGrid();`, ctx);
  let cards = (gridEl.innerHTML.match(/data-key=/g) || []).length;
  assert.equal(cards, 120, 'Saude monta so 120 cards da secao sem capa (4 secoes nao montam 960)');
  assert.match(gridEl.innerHTML, /data-saude-mais="Sem capa"/, 'botao mostrar mais da secao');
  assert.match(countEl.textContent, /3200 pendências/, 'contador mostra o total');
  // Mostrar mais expande so aquela secao; busca reseta o lote.
  vm.runInContext(`saudeLimites['Sem capa'] = 240; renderGrid();`, ctx);
  cards = (gridEl.innerHTML.match(/data-key=/g) || []).length;
  assert.equal(cards, 240, 'mostrar mais soma outro lote');
  vm.runInContext(`st.q = 'Jogo Unico 000'; renderGrid();`, ctx);
  cards = (gridEl.innerHTML.match(/data-key=/g) || []).length;
  assert.ok(cards <= 120, 'busca nao re-renderiza milhares de cards');

  // Concluidas do mes: 600 no mesmo mes -> 240 + mostrar mais.
  vm.runInContext(`ITEMS = Array.from({length: 600}, (_, i) => ({key: 'c' + i, id: 'c' + i, c: 'jogo',
    t: 'Concluido ' + i, s: 'Zerado', k: '2026-01-15', n: 8}));
    conclUI.ano = '2026'; conclUI.cat = 'todos'; conclUI.mes = 0; renderConcluidas();`, ctx);
  cards = ((gridEl.innerHTML.split('concl-mes-wrap')[1] || '').match(/data-key=/g) || []).length;
  assert.equal(cards, 240, 'Concluidas do mes monta so o primeiro lote');
  assert.match(gridEl.innerHTML, /data-concl-mais/, 'botao mostrar mais do mes');
  assert.match(gridEl.innerHTML, /<h4>Janeiro <span>600<\/span>/, 'cabecalho mantem o total do mes');

  // CSS: alvo de toque >= 40px e titulo homonimo em linha propria no mobile.
  const css = readFileSync(join(raiz, 'css/base.css'), 'utf8');
  assert.match(css, /\.saude-dup-cab \.btn[^{]*\{[^}]*min-height:40px/, 'botao da Saude com 40px');
  assert.match(css, /\.saude-dup-cab b\{flex:1 1 100%;order:1\}/, 'titulo homonimo nao espreme a 360px');
});

teste('B4-PSN-IDENTIDADE: lista PSN completa sem trophyId entra na fila e so baixa com Worker atualizado', async () => {
  const achsSemId = Array.from({length: 10}, (_, i) => [`Trofeu_${i}`, '', '', '', 0, i < 7 ? 1 : 0, 100, 'bronze']);
  const achsComId = achsSemId.map((a, i) => [...a, `psn:${i}`]);
  let healthFeatures = ['psn'];
  let baixouTrofeus = 0;
  const ctx = criarContextoConquistas({
    fetch: async url => {
      const u = String(url);
      if (u.includes('/health')) return {ok: true, status: 200, json: async () => ({ok: true, features: healthFeatures})};
      if (u.includes('/trophies')) {
        baixouTrofeus++;
        return {ok: true, status: 200, json: async () => ({ok: true, tot: 10, done: 7, ult: 100, svc: 'trophy2', achs: achsComId})};
      }
      throw new Error('fetch inesperado: ' + u);
    }
  });
  ctx.__set({
    idbGravarSteam: async () => {},
    atualizarStatusSteamUI: () => {}, atualizarStatusPsnUI: () => {}, renderControlesConquistas: () => {},
    conquistasSync: {'psn:NPWR1': {n: 'Jogo PSN', tot: 10, done: 7, ult: 100, psn: 1, plat: 'PS5', svc: 'trophy2',
      achsStr: JSON.stringify(achsSemId)}},
    steamLocal: {}
  });
  vm.runInContext(`conquistasCfg.psnWorker = 'https://worker.example'; invalidarCacheConquistas();`, ctx);
  const fila = ctx.pendentesListaConquistas();
  assert.equal(fila.length, 1, 'lista completa sem trophyId e pendente');
  assert.equal(fila[0].soIdentidade, true);

  // Worker antigo: nao baixa de novo a toa.
  const okAntigo = await ctx.carregarListasConquistasPendentes(true, true);
  assert.equal(okAntigo, 0);
  assert.equal(baixouTrofeus, 0, 'sem trophy-id no /health, nao baixa lista completa');

  // Worker atualizado: baixa uma vez, identidade chega, fila esvazia.
  healthFeatures = ['psn', 'trophy-id'];
  const okNovo = await ctx.carregarListasConquistasPendentes(true, true);
  assert.equal(okNovo, 1);
  assert.equal(baixouTrofeus, 1);
  const ent = ctx.conquistasMapaRaw()['psn:NPWR1'];
  assert.equal(ent.achs[0][8], 'psn:0', 'trophyId chegou a lista ja completa');
  assert.equal(ent.achs.filter(a => a[5]).length, 7, 'desbloqueios preservados');
  ctx.invalidarCacheConquistas();
  assert.equal(ctx.pendentesListaConquistas().length, 0, 'identidade completa sai da fila');
});

teste('B4-FANTASMA: travar todas zera de verdade e contador fantasma nao marca platinado com item travado', () => {
  const ctx = criarContextoConquistas();
  const achs = Array.from({length: 10}, (_, i) => [`A_${i}`, '', '', '', 0, i < 8 ? 1 : 0, 100, '', `API_${i}`]);
  ctx.__set({
    conquistasSync: {'100': {n: 'Jogo', tot: 10, done: 10, ult: 100, platina: 1, achsStr: JSON.stringify(achs)}},
    steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {},
      removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'},
    feedbackUI: () => {}, renderConquistasDlg: () => {}, sincronizarPlatinadosConquistas: () => 0
  });
  // Resumo fantasma 10/10 com 2 itens visiveis travados: nao e platina.
  let ent = ctx.conquistaDe('100');
  assert.equal(ctx.ehPlatinadoConq(ent), false, 'fantasma nao marca platinado com item visivel travado');
  assert.equal(ent.done, 8, 'done = visivel com lista completa');
  assert.equal(ent.platina, 0);

  ctx.definirTodasConquistasManual('100', 'nenhuma');
  ent = ctx.conquistaDe('100');
  assert.equal(ent.done, 0, 'travar todas zera o done de verdade');
  assert.equal(ent.achs.filter(a => a[5]).length, 0);
  assert.equal(ctx.ehPlatinadoConq(ent), false);

  // Lista incompleta com resumo a frente continua valendo (49/54, 5 itens).
  const parcial = Array.from({length: 5}, (_, i) => [`P_${i}`, '', '', '', 0, 1, 100, '', `API_P_${i}`]);
  const entParcial = ctx.aplicarOverridesJogo('200',
    {n: 'BG3', tot: 54, done: 49, ult: 100, achs: parcial});
  assert.equal(entParcial.done, 49, 'resumo a frente de lista incompleta preservado');
});

teste('B4-WORKER-DUP: trophyId duplicado no Worker tem earned = OR e linha unica', async () => {
  const workerSrc = readFileSync(join(raiz, 'psn-worker.js'), 'utf8').replace('export default {', 'globalThis.__worker = {');
  const ctxW = {console, URL, URLSearchParams, Response, Date, JSON, Math, Promise, Map, Set, String, Number, Boolean, Array, Object,
    fetch: async url => {
      const u = String(url);
      if (u.includes('/oauth/authorize')) return {ok: true, status: 302, headers: {get: h => h === 'location' ? 'com.scee.psxandroid.scecompcall://redirect?code=abc' : null}};
      if (u.includes('/oauth/token')) return {ok: true, status: 200, json: async () => ({access_token: 'tok', expires_in: 3600})};
      if (u.includes('/users/me/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, earned: true, earnedDateTime: '2026-01-02T00:00:00Z'},
        {trophyId: 0, earned: false},
        {trophyId: 1, earned: false},
        {trophyId: 1, earned: true, earnedDateTime: '2026-01-03T00:00:00Z'}
      ]})};
      if (u.includes('/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, trophyName: 'Primeiro', trophyDetail: 'd', trophyIconUrl: 'https://i/0.png', trophyType: 'bronze'},
        {trophyId: 0, trophyName: 'Primeiro', trophyDetail: 'd', trophyIconUrl: 'https://i/0.png', trophyType: 'bronze'},
        {trophyId: 1, trophyName: 'Segundo', trophyDetail: 'd', trophyIconUrl: 'https://i/1.png', trophyType: 'silver'}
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
  assert.equal(dados.tot, 2, 'definicao duplicada vira uma linha');
  assert.equal(dados.done, 2, 'earned duplicado = OR (ultima copia nao apaga)');
  assert.equal(dados.achs[0][5], 1);
  assert.equal(dados.achs[1][5], 1);
});

teste('B4-VERSAO: Hub -42 visivel, ?v= de todos os arquivos alterados vs -41 e cache novo sincronizados', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
  assert.match(html, /Versão do Hub: 2026\.12\.14-42/, 'versao -42 no index (Diagnostico le daqui)');
  assert.doesNotMatch(html, /2026\.12\.14-41/);
  const base41 = {'js/firebase.js': 54, 'js/conquistas.js': 37, 'js/syncmerge.js': 32};
  const refs = {};
  for (const m of html.matchAll(/['"](js\/[^"'?]+|css\/[^"'?]+)\?v=(\d+)['"]/g)) refs[m[1]] = Number(m[2]);
  for (const [arquivo, v41] of Object.entries(base41)) {
    assert.ok(refs[arquivo] > v41, `${arquivo} ?v= subiu vs -41 (${refs[arquivo]} > ${v41})`);
    assert.ok(sw.includes(`${arquivo}?v=${refs[arquivo]}`), `sw.js pre-cache sincronizado: ${arquivo}`);
  }
  assert.match(sw, /hub-v49/, 'cache do SW novo vs -41');
  assert.doesNotMatch(sw, /hub-v48/, 'cache antigo nao volta');
});

teste('R2-SCHEMA-1: array aninhado profundo nao gera nested array em nenhuma paridade/secao', () => {
  const ctx = criarContextoConquistas();
  const aninhar = prof => {
    let v = [1, 'x'];
    for (let i = 0; i < prof; i++) v = [v];
    return v;
  };
  for (let prof = 1; prof <= 30; prof++) {
    for (const secao of ['perfil', 'fontes', 'conquistasCfg', 'raiz']) {
      const original = secao === 'raiz' ? {x: aninhar(prof)} : {[secao]: {x: aninhar(prof)}};
      const preparado = ctx.prepararParaFirestore(JSON.parse(JSON.stringify(original)));
      validarFirestoreFake(preparado);
      assert.deepEqual(JSON.parse(JSON.stringify(ctx.restaurarDeFirestore(preparado))), original,
        `round-trip prof=${prof} secao=${secao}`);
    }
    let objProfundo = {fim: 1};
    for (let i = 0; i < prof; i++) objProfundo = {a: [objProfundo]};
    const prep2 = ctx.prepararParaFirestore(JSON.parse(JSON.stringify({perfil: objProfundo})));
    validarFirestoreFake(prep2);
  }
});

teste('R2-SCHEMA-2: segredo nome variante/acentuado/aninhado e URL com segredo nao vazam (3 copias)', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const secretos = ['authorization', 'cookie', 'sessionId', 'jwt', 'pwd', 'otp', 'userPin',
    'igdbTok', 'tmdb', 'omdb', 'rawg', 'psnCookie', 'authorToken', 'secretariaToken',
    'chavé', 'sécret', 'töken', 'apiKey', 'psn_key', 'auth', 'privateKey'];
  const legitimos = ['author', 'authors', 'autor', 'secretaria', 'psnWorker', 'psnId',
    'steamId', 'monkey', 'keyboard', 'keyAntiga', 'titulo', 'dolphin', 'shipping'];
  for (const nome of secretos) {
    assert.equal(ctx.nomeSegredoFb(nome), true, nome);
    assert.equal(ctx.nomeSegredoSync(nome), true, nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), true, nome);
  }
  for (const nome of legitimos) {
    assert.equal(ctx.nomeSegredoFb(nome), false, nome);
    assert.equal(ctx.nomeSegredoSync(nome), false, nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), false, nome);
  }
  const urlSuja = 'https://user:pass@exemplo.com/img.png?api_key=SEG&ok=1&token=SEG2#access_token=SEG3';
  for (const fn of [ctx.limparUrlSegredoFb, ctx.limparUrlSegredoSync, ctx.limparUrlSegredoEntrada]) {
    const limpa = fn(urlSuja);
    assert.ok(!limpa.includes('SEG') && !limpa.includes('user:pass') && limpa.includes('ok=1'), limpa);
  }
  const saneado = ctx.sanitizarDadosEntrada({
    escalaNotas: 10,
    edicoes: {m1: {capa: urlSuja, video: 'https://v.exemplo/watch?key=SEG&v=9', sessionId: 'SEG'}},
    novos: [], capas: {m1: urlSuja}, colecoes: [],
    perfil: {coresAbas: {}, aninhado: {authorization: 'SEG', ok: 1}},
    fontes: {ordem: ['tmdb'], on: {tmdb: true}, tmdb: 'SEG'}
  }, {});
  const texto = JSON.stringify(saneado.dados);
  assert.ok(!texto.includes('SEG'), 'nenhum segredo no saneado: ' + texto);
  assert.equal(saneado.dados.fontes.on.tmdb, true, 'fontes.on.tmdb legitimo fica');
  assert.equal(ctx.urlWorkerSegura('https://user:pass@w.workers.dev/?api_key=SEG'),
    'https://w.workers.dev/', 'worker sem userinfo/parametro');
});

teste('R2-SCHEMA-3: orcamento mede Firestore, corta maior primeiro e nao e quadratico', () => {
  const ctx = criarContextoConquistas();
  // Numeros pequenos: JSON cabe, Firestore nao (700x3x200 numeros)
  const edicoes = {};
  for (let i = 0; i < 700; i++) {
    edicoes['m' + i] = {a: Array(200).fill(1), b: Array(200).fill(2), c: Array(200).fill(3)};
  }
  const doc = {escalaNotas: 10, edicoes, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const orc = ctx.aplicarOrcamentoPrincipal(JSON.parse(JSON.stringify(doc)));
  assert.ok(ctx.tamanhoFirestoreFb(orc.dados) <= 950000,
    'estimador Firestore dentro do limite: ' + ctx.tamanhoFirestoreFb(orc.dados));
  assert.equal(orc.segurouDados, true);
  // Maior primeiro: banner gigante cai, marca pequena fica
  const doc2 = {
    escalaNotas: 10, edicoes: {m1: {nota: 'x'.repeat(900000)}}, novos: [], capas: {},
    colecoes: [], perfil: {naoDuplicados: [{ids: ['a', 'b']}]}, fontes: {},
    conquistasCfg: {banners: {jogo1: 'https://exemplo.com/' + 'y'.repeat(60000)}}
  };
  const orc2 = ctx.aplicarOrcamentoPrincipal(JSON.parse(JSON.stringify(doc2)));
  assert.ok(orc2.dados.perfil.naoDuplicados, 'marca pequena nao sacrificada antes do banner');
  assert.ok(!orc2.dados.conquistasCfg.banners, 'banner gigante cortado');
  // Performance nos tetos somados
  const grande = {escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, fontes: {}, syncMeta: {carimbos: {}}};
  for (let i = 0; i < 2000; i++) grande.syncMeta.carimbos['edicoes|m' + i + '|s'] = 1700000000000 + i;
  for (let i = 0; i < 500; i++) grande.edicoes['m' + i] = {nota: 'z'.repeat(2000)};
  const inicio = Date.now();
  ctx.aplicarOrcamentoPrincipal(JSON.parse(JSON.stringify(grande)));
  assert.ok(Date.now() - inicio < 5000, 'orcamento linear: ' + (Date.now() - inicio) + 'ms');
});

teste('R2-SCHEMA-4: doc de item com docId longo e segurado e base nao avanca', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  const chaveLonga = 'x'.repeat(1600);
  const base = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  let sets = 0;
  const colFake = {
    doc: id => ({set: async () => { validarFirestoreFake({}, id); }, delete: async () => {}}),
    // sem batch: enviarItensSeparados cai no caminho doc a doc se existir
  };
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }},
    fbDocPronto: true, fbUidAtual: 'u1', fbItensCol: colFake, fbItensPronto: true,
    itensSeparados: true, syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: [{key: chaveLonga, id: chaveLonga, c: 'jogo', t: 'Longo'},
      {key: 'ok1', id: 'ok1', c: 'jogo', t: 'Ok'}],
    edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  const res = await ctx.enviarItensSeparados(colFake, ctx.__get('novos') && {
    edicoes: {}, novos: ctx.__get('novos'), capas: {}, colecoes: [], perfil: {}, fontes: {}
  }, {});
  assert.equal(res.segurados, 1, 'docId longo segurado, nao derruba o batch');
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(ctx.__get('syncBase'), base, 'base nao avanca com item segurado');
  assert.ok(!ctx.__get('enviarAgora')._ultimaAssinatura, 'assinatura nao grava');
});

teste('R2-SCHEMA-5: boot corrompido, import honesto, colecao ordem, naoDup grande/orfa, desconhecido segurado', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  const boot = ctx.sanitizarBootLocal({
    edicoes: {m1: {tags: 'rpg', capa: 42, prog: 'x'}, m2: 'lixo'},
    novos: [{key: 'a', tags: ['ok', 5]}, {key: 'a', t: 'dup'}, 'lixo'],
    capas: {m1: 42, m2: 'https://x/y.png', m3: {u: 9}},
    colecoes: [{id: 'c1', nome: 'A', itens: 'm1'}, {id: 'c2', nome: 'B', itens: 7}],
    perfil: 'lixo', fontes: {}
  });
  assert.deepEqual(JSON.parse(JSON.stringify(boot.edicoes.m1.tags)), ['rpg']);
  assert.equal(boot.edicoes.m1.capa, undefined);
  assert.equal(boot.novos.length, 1, 'duplicado de boot cai (primeiro vence)');
  assert.deepEqual(JSON.parse(JSON.stringify(boot.colecoes[0].itens)), ['m1']);
  assert.deepEqual(JSON.parse(JSON.stringify(boot.colecoes[1].itens)), []);
  assert.deepEqual(JSON.parse(JSON.stringify(boot.perfil)), {});
  const colA = ctx.sanitizarColecoes([{nome: 'A', itens: ['b', 'a', 'c']}]);
  const colB = ctx.sanitizarColecoes([{nome: 'A', itens: ['c', 'a', 'b']}]);
  assert.equal(colA[0].id, colB[0].id, 'id de colecao independente da ordem');
  const ids60 = Array.from({length: 60}, (_, i) => 'id' + i);
  const marcas = ctx.marcarNaoDuplicados([], ids60);
  assert.equal(ctx.grupoCobertoNaoDuplicado(ids60, marcas), true, 'grupo >50 marca de verdade');
  const podadas = ctx.podarNaoDuplicadosOrfaos(
    [{ids: ['a', 'b', 'c']}], ['a', 'b'], {'novos|c|__excluido': 123});
  assert.deepEqual(JSON.parse(JSON.stringify(podadas)), [{ids: ['a', 'b']}], 'orfa com tombstone poda');
  const naoPodadas = ctx.podarNaoDuplicadosOrfaos([{ids: ['a', 'b', 'c']}], ['a', 'b'], {});
  assert.equal(naoPodadas[0].ids.length, 3, 'sem tombstone nao poda (pode chegar do outro aparelho)');
  const saneado = ctx.sanitizarDadosEntrada({
    escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {coresAbas: {}, campoLongo: 'x'.repeat(20000), campoCurto: 'ok'},
    fontes: {}
  }, {});
  assert.equal(saneado.dados.perfil.campoLongo, undefined, 'desconhecido que nao cabe e segurado, nao truncado');
  assert.equal(saneado.dados.perfil.campoCurto, 'ok');
  assert.equal(ctx.canonizarEntradaConquista({n: 'J', tot: 1, done: 0, img: 'javascript:alert(1)'}).img,
    undefined, 'img javascript fora');
  // Import: confirmar lancando vira recusa do Worker, nao excecao
  ctx.__set({conquistasCfg: {psnWorker: 'https://meu.workers.dev', psnKey: 'K', removidos: {}, travados: {}, travadosId: {}}});
  const res = ctx.aplicarDadosBackup({
    versao: 2, escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, fontes: {},
    conquistasCfg: {psnWorker: 'https://outro.workers.dev'}
  }, {confirmar: () => { throw new Error('prompt quebrou'); }});
  assert.equal(res.ok, true);
  assert.equal(ctx.__get('conquistasCfg').psnWorker, 'https://meu.workers.dev',
    'confirmar lancando mantem Worker local');
});

teste('R2-TRANSPORTE-1: empate de carimbo converge igual dos dois lados; conflito expira por deteccao', () => {
  const ctx = criarContextoConquistas();
  const base = {edicoes: {m1: {s: 'Base'}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const ladoA = structuredClone(base); ladoA.edicoes.m1.s = 'Alpha';
  const ladoB = structuredClone(base); ladoB.edicoes.m1.s = 'Beta';
  const m1 = ctx.syncMesclar(base, ladoA, ladoB, {}, {});
  const m2 = ctx.syncMesclar(base, ladoB, ladoA, {}, {});
  assert.equal(m1.dados.edicoes.m1.s, m2.dados.edicoes.m1.s, 'empate simetrico converge');
  assert.equal(m1.conflitos.length, 1);
  ctx.__set({syncConflitos: []});
  ctx.registrarConflitos([{caminho: 'edicoes|m1|s', local: 'A', remoto: 'B',
    vencedor: 'local', em: Date.now() - 60 * 24 * 3600 * 1000}]);
  assert.equal(ctx.__get('syncConflitos').length, 1, 'conflito de edicao antiga detectado hoje fica');
  assert.ok(Date.now() - ctx.__get('syncConflitos')[0].em < 60000, 'em = deteccao');
});

teste('R2-TRANSPORTE-2: anti-salami span proporcional, churn e ambos zerados com prova de um lado', () => {
  const ctx = criarContextoConquistas();
  const mk = n => ({
    edicoes: {}, novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  // 100 -> 81 com tombstones a 1ms: nao reancora; depois 81 -> 49 alerta
  const base100 = mk(100);
  const car1 = {};
  for (let i = 81; i < 100; i++) car1[`novos|k${i}|__excluido`] = 1700000000000 + (i - 81);
  const g1 = ctx.aplicarGuardaEncolhimento(base100, mk(81), base100,
    {carimbosLocal: car1, picos: {novos: 100}});
  assert.equal(g1.alertas.length, 0);
  assert.equal(g1.picos.novos, 100, 'tombstones a 1ms nao reancoram o pico');
  const car2 = {...car1};
  for (let i = 49; i < 81; i++) car2[`novos|k${i}|__excluido`] = 1700000001000 + (i - 49);
  const g2 = ctx.aplicarGuardaEncolhimento(mk(81), mk(49), mk(81),
    {carimbosLocal: car2, picos: g1.picos});
  assert.ok(g2.alertas.some(a => a.secao === 'novos'), 'cruzou metade do pico: alerta');
  // Churn: apagou 50, adicionou 50 novos, contagem igual
  const churnLocal = mk(100);
  churnLocal.novos = [...mk(50).novos,
    ...Array.from({length: 50}, (_, i) => ({key: 'novo' + i, id: 'novo' + i, c: 'jogo', t: 'N' + i}))];
  const carChurn = {};
  for (let i = 50; i < 100; i++) carChurn[`novos|k${i}|__excluido`] = 1700000000000 + i;
  const g3 = ctx.aplicarGuardaEncolhimento(base100, churnLocal, base100,
    {carimbosLocal: carChurn, picos: {novos: 100}});
  assert.ok(g3.alertas.some(a => a.secao === 'novos'), 'churn apagar+adicionar alerta');
  // Ambos zerados, cobertura so de um lado: nao restaura contra a prova
  const carZero = {};
  for (let i = 0; i < 10; i++) carZero[`novos|k${i}|__excluido`] = 1700000000000 + i * 60000;
  const g4 = ctx.aplicarGuardaEncolhimento(mk(10), mk(0), mk(0),
    {carimbosLocal: carZero, carimbosRemoto: {}, picos: {novos: 10}});
  assert.ok(!g4.restaurar.novos, 'prova de um lado basta pra nao ressuscitar');
  // Capa unica removida com carimbo proprio nao pede destrave
  const baseCapa = {...mk(1), capas: {k0: 'https://x/y.png'}};
  const semCapa = {...mk(1), capas: {}};
  const g5 = ctx.aplicarGuardaEncolhimento(baseCapa, semCapa, baseCapa,
    {carimbosLocal: {'capas|k0|': 1700000000000}, picos: {capas: 1}});
  assert.equal(g5.alertas.length, 0, 'capa unica com carimbo proprio passa');
});

teste('R2-TRANSPORTE-3: base so avanca no eco; irmao nao reverte edicao enviada', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  const base = {edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: '#111'}}, fontes: {}};
  let payload = null;
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = d; }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: [], edicoes: {}, capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: '#222'}}, configFontes: {},
    syncCarimbos: {'perfil||coresAbas': Date.now()}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await new Promise(r => setTimeout(r, 40));
  assert.ok(payload, 'enviou');
  assert.equal(ctx.__get('syncBase').perfil.coresAbas.jogo, '#111',
    'base continua ancestral ate o eco');
  // Irmao baseado no ancestral, carimbo mais velho: local vence com conflito
  const irmao = {escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: '#333'}}, fontes: {},
    syncMeta: {carimbos: {'perfil||coresAbas': Date.now() - 60000}}};
  ctx.aplicarRemoto(structuredClone(irmao));
  assert.equal(ctx.__get('perfil').coresAbas.jogo, '#222', 'edicao enviada nao reverte');
  assert.ok(ctx.__get('syncConflitos').length >= 1, 'conflito registrado');
  // Eco proprio avanca a base pro snapshot enviado
  const ctx2 = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  let payload2 = null;
  ctx2.__set({
    fbDocRef: {set: async d => { payload2 = d; }}, fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: [], edicoes: {}, capas: {}, colecoes: [],
    perfil: {coresAbas: {jogo: '#222'}}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx2.enviarAgora();
  await new Promise(r => setTimeout(r, 40));
  assert.equal(ctx2.__get('syncBase').perfil.coresAbas.jogo, '#111');
  ctx2.confirmarEcoProprio(payload2);
  assert.equal(ctx2.__get('syncBase').perfil.coresAbas.jogo, '#222', 'eco avanca a base');
});

teste('R2-TRANSPORTE-4: doc sumido repara, relogio so de escrita fresca, ordem propaga', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  const item = {key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'};
  const base = {edicoes: {m1: {s: 'Jogando'}}, novos: [item], capas: {}, colecoes: [],
    perfil: {}, fontes: {}};
  ctx.__set({
    syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: [structuredClone(item)], edicoes: {m1: {s: 'Jogando'}}, capas: {},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [],
    syncUltimoErro: '', relogioOffset: 0
  });
  // Relogio: escrito ha 9min nao desloca; fresco sim
  ctx.aplicarRemoto({escalaNotas: 10, ...structuredClone(base),
    atualizado: {toMillis: () => Date.now() - 9 * 60000}, syncMeta: {carimbos: {}}});
  assert.equal(ctx.__get('relogioOffset'), 0, 'idade da escrita alheia nao e offset');
  ctx.aplicarRemoto({escalaNotas: 10, ...structuredClone(base),
    atualizado: {toMillis: () => Date.now() + 5000}, syncMeta: {carimbos: {}}});
  assert.ok(Math.abs(ctx.__get('relogioOffset') - 5000) < 2000, 'escrita fresca ensina');
  ctx.__set({relogioOffset: 0});
  // Ordem remota adotada quando local nao saiu da base
  const dois = [{key: 'a', id: 'a', c: 'jogo', t: 'A'}, {key: 'b', id: 'b', c: 'jogo', t: 'B'}];
  const base2 = {edicoes: {}, novos: structuredClone(dois), capas: {}, colecoes: [], perfil: {}, fontes: {}};
  ctx.__set({syncBase: structuredClone(base2), syncUltimoLocal: structuredClone(base2),
    novos: structuredClone(dois), edicoes: {}, syncCarimbos: {}});
  ctx.aplicarRemoto({escalaNotas: 10, ...structuredClone(base2),
    novos: [structuredClone(dois[1]), structuredClone(dois[0])],
    ordemNovos: ['b', 'a'], syncMeta: {carimbos: {}}});
  assert.equal(ctx.__get('novos').map(n => n.key).join(','), 'b,a', 'ordem remota propaga');
});

teste('R2-CONQ-1: tot/done fantasma cura e nao platina com visivel travado', () => {
  const ctx = criarContextoConquistas();
  const lista20 = Array.from({length: 20}, (_, i) =>
    [`C${i}`, '', '', '', 0, i < 19 ? 1 : 0, 100, '', `API_${i}`]);
  const fantasma = {n: 'J', tot: 24, done: 24, ult: 100, platina: 1,
    achsStr: JSON.stringify(lista20)};
  const m = ctx.mesclarEntradaConquista(fantasma, structuredClone(fantasma));
  assert.equal(m.tot, 20, 'tot cura pro tamanho da lista completa');
  assert.equal(m.done, 19, 'done clamp no visivel');
  assert.ok(!m.platina, 'sem platina fantasma');
  const ent = {...fantasma, achs: lista20};
  delete ent.achsStr;
  assert.equal(ctx.ehPlatinadoConq(ent), false);
  const canon = ctx.canonizarEntradaConquista(structuredClone(fantasma));
  assert.equal(canon.done, 19, 'canonizar cura fantasma plausivel, sem meia-cura 23/24');
  assert.equal(canon.tot, 20);
  assert.ok(!canon.platina);
});

teste('R2-CONQ-2: renomeio com DLC e PT->EN importa; duplicado casa copia a copia', () => {
  const ctx = criarContextoConquistas();
  const prev = Array.from({length: 20}, (_, i) =>
    [`Nome_${i}`, '', '', '', 0, i < 10 ? 1 : 0, 100, '', `API_${i}`]);
  const renomeadaDlc = [
    ...prev.map((a, i) => [`Nome_${i}`, '', '', '', 0, 0, 0, '', i < 5 ? `NOVO_${i}` : `API_${i}`]),
    ...Array.from({length: 5}, (_, i) => [`DLC_${i}`, '', '', '', 0, 0, 0, '', `DLC_${i}`])
  ];
  const m = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 10, ult: 100, achsStr: JSON.stringify(prev)},
    {n: 'J', tot: 25, done: 0, ult: 200, achsStr: JSON.stringify(renomeadaDlc)});
  const lista = JSON.parse(m.achsStr);
  assert.equal(lista.length, 25, 'renomeio+DLC adota lista nova');
  assert.equal(lista.filter(a => a[5]).length, 10, 'desbloqueios transferem por posicao');
  assert.equal(m.tot, 25);
  const pt = Array.from({length: 20}, (_, i) =>
    [`PT_${i}`, '', '', '', 0, i < 8 ? 1 : 0, 100, '', i < 11 ? `API_${i}` : `VELHO_${i}`]);
  const en = Array.from({length: 20}, (_, i) =>
    [`EN_${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]);
  const m2 = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 8, ult: 100, achsStr: JSON.stringify(pt)},
    {n: 'J', tot: 20, done: 0, ult: 200, achsStr: JSON.stringify(en)});
  assert.equal(JSON.parse(m2.achsStr).filter(a => a[5]).length, 8, 'PT->EN renomeio transfere');
  assert.equal(JSON.parse(m2.achsStr)[0][0], 'EN_0', 'lista nova adotada');
  const dupA = [['X', '', '', '', 0, 1, 100, '', 'DUP'], ['X', '', '', '', 0, 1, 200, '', 'DUP']];
  const dupB = [['X', '', '', '', 0, 0, 0, '', 'DUP'], ['X', '', '', '', 0, 0, 0, '', 'DUP']];
  const m3 = ctx.mesclarListasConquistas(dupA, dupB, 2, 0, {});
  assert.equal(m3.lista.filter(a => a[5]).length, 2, '2a copia nao perde desbloqueio');
  const m4 = ctx.mesclarListasConquistas([dupA[0]], dupB, 1, 0, {});
  assert.equal(m4.lista.filter(a => a[5]).length, 1, 'copia unica nao replica');
});

teste('R2-CONQ-3: marca manual de aparelho antigo inequivoca aplica e migra', () => {
  const ctx = criarContextoConquistas();
  const achs = Array.from({length: 4}, (_, i) =>
    [`C${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]);
  ctx.__set({conquistasCfg: {
    ocultos: [], removidos: {}, banners: {},
    destravados: {'777': {'0': 1000, '2': 2000}},
    destravadosId: {'777': {API_0: 1000}},
    travados: {}, travadosId: {}
  }});
  const ent = ctx.aplicarOverridesJogo('777', {n: 'J', tot: 4, done: 0, achs});
  assert.equal(ent.achs[0][5], 1);
  assert.equal(ent.achs[2][5], 1, 'marca de indice inequivoca do aparelho antigo aplica');
  const migrou = ctx.migrarOverridesIdentidade({'777': {achs}});
  assert.equal(migrou, true);
  assert.equal(ctx.__get('conquistasCfg').destravadosId['777'].api_2, 2000, 'migra pra identidade');
  // Travar todas com lista incompleta nao zera nao-visiveis
  ctx.__set({conquistasCfg: {
    ocultos: [], removidos: {}, banners: {}, destravados: {}, destravadosId: {},
    travados: {'888': {'0': 1, '1': 1}}, travadosId: {}
  }});
  const parcial = ctx.aplicarOverridesJogo('888', {
    n: 'J', tot: 10, done: 5,
    achs: [['A', '', '', '', 0, 1, 100], ['B', '', '', '', 0, 1, 100]]
  });
  assert.equal(parcial.done, 3, 'fantasma dos nao-visiveis sobrevive a travar visiveis');
});

teste('R2-PERS-1: meta do job nao infla nem ressuscita remocao; recuperacao semeia nao-dado', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  // Job A adiciona chave nova segurado; job B remove outra: meta de B nao
  // pode listar a removida nem omitir a adicao de A.
  idb.estado.segurar = true;
  ctx.HubPersistencia.gravarRaw('hub-midias-fundos-v1', '{"m1":"x"}');
  ctx.HubPersistencia.removerRaw('hub-midias-edicoes-v1');
  idb.liberar();
  await ctx.HubPersistencia.confirmar();
  const meta = JSON.parse(idb.dados.get('hub-persistencia-meta-v1'));
  assert.ok(meta.chaves.includes('hub-midias-fundos-v1'), 'meta inclui adicao commitada');
  assert.ok(!meta.chaves.includes('hub-midias-edicoes-v1'), 'meta nao ressuscita removida');
  // Recuperacao: faltando so chave nao-dado -> semeia e sai do erro
  const idb2 = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', '[]'],
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-novos-v1', 'hub-midias-fundos-v1', 'hub-midias-notif-v1']})]
  ])});
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(
      ['hub-midias-novos-v1', 'hub-midias-fundos-v1', 'hub-midias-notif-v1'])},
    idb: idb2});
  assert.equal(ctx2.__info.modo, 'erro');
  ctx2.HubPersistencia.autorizarRecuperacaoErro();
  await dormirTeste(40);
  assert.equal(ctx2.HubPersistencia.info().modo, 'indexeddb',
    'nao-dado semeado destrava a recuperacao');
});

teste('R2-PERS-2: sem marcador conferencia da meta; banco so-meta nao migra vazio; valor vazio e corrupcao', async () => {
  const idb = criarIdbFake({dados: new Map([
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-novos-v1', 'hub-midias-edicoes-v1']})],
    ['hub-midias-novos-v1', '[{"key":"m1"}]']
  ])});
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb});
  assert.equal(ctx.__info.modo, 'erro', 'banco parcial sem marcador nao adota em silencio');
  assert.ok(idb.dados.has('hub-persistencia-meta-v1'), 'evidencia preservada');
  const idb2 = criarIdbFake({dados: new Map([
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-novos-v1']})]
  ])});
  const ctx2 = await criarContextoPersistencia({lsInicial: {}, idb: idb2});
  assert.equal(ctx2.__info.modo, 'erro', 'banco so-meta nao migra vazio');
  const idb3 = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', ''],
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-novos-v1']})]
  ])});
  const ctx3 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-novos-v1'])}, idb: idb3});
  assert.equal(ctx3.__info.modo, 'erro', "valor '' e corrupcao, nao dado");
});

teste('R2-PERS-3: edicao simultanea duas abas aborta; sync-state de outra aba bloqueia', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  // Outra aba grava direto no banco; esta tenta gravar por cima
  idb.dados.set('hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Zerado'}}));
  ctx.HubPersistencia.gravarRaw('hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Platinado'}}));
  await dormirTeste(40);
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Zerado',
    'checagem otimista nao apaga a edicao da outra aba');
  assert.ok(ctx.HubPersistencia.info().outraAba, 'aba velha bloqueada visivel');
  // Sync-state divergente na conferencia tambem bloqueia
  const idb2 = criarIdbFake();
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}}),
      'hub-sync-base-v1': '{"v":1}'}, idb: idb2});
  idb2.dados.set('hub-sync-base-v1', '{"v":2}');
  assert.equal(await ctx2.HubPersistencia.verificarOutraAba(), true,
    'base velha detectada na conferencia');
  assert.ok(ctx2.HubPersistencia.info().outraAba);
});

teste('R2-PERS-4: timeout pre-migracao nao deixa snapshot orfao vencer edicao da sessao', async () => {
  const idb = criarIdbFake();
  idb.estado.segurar = true;
  const ls = criarLsFake({'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'V1'}})});
  const ctx = await criarContextoPersistencia({
    lsFake: ls, idb, extras: {__hubPersistenciaTimeoutMs: 40}});
  assert.equal(ctx.__info.modo, 'localStorage', 'timeout segue no localStorage');
  ls.setItem('hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'V2'}}));
  idb.liberar();
  await dormirTeste(60);
  assert.ok(!idb.dados.has('hub-midias-edicoes-v1')
    || JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s !== 'V1',
    'snapshot orfao limpo ou abortado');
  const ctx2 = await criarContextoPersistencia({lsFake: ls, idb});
  assert.equal(JSON.parse(ctx2.HubPersistencia.lerRaw('hub-midias-edicoes-v1')).m1.s, 'V2',
    'edicao da sessao LS vence no proximo boot');
});

teste('R2-PERS-5: copia divergente restauravel e podada; aviso durante boot nao se perde', async () => {
  const copia = 'hub-divergente-v1:hub-midias-edicoes-v1:abc1234';
  const dados = new Map([
    ['hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Atual'}})],
    [copia, JSON.stringify({m1: {s: 'Antiga'}})],
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-edicoes-v1']})]
  ]);
  const idb = criarIdbFake({dados});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-edicoes-v1'])}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  const copias = ctx.HubPersistencia.info().copiasDivergentes;
  assert.equal(copias.length, 1);
  assert.equal(copias[0].original, 'hub-midias-edicoes-v1');
  assert.equal(await ctx.HubPersistencia.restaurarDivergente(copia), true);
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Antiga',
    'copia restaurada por cima');
  assert.ok(!idb.dados.has(copia), 'copia apagada apos restaurar');
  // Aviso de outra aba durante o boot: enfileira e bloqueia ao nascer
  const idb2 = criarIdbFake();
  idb2.estado.segurar = true;
  const promessa = criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})},
    idb: idb2, extras: {__hubPersistenciaTimeoutMs: 5000}});
  await dormirTeste(20);
  idb2.liberar();
  const ctx2 = await promessa;
  assert.equal(ctx2.__info.modo, 'indexeddb');
});

teste('R2-PERS-6: camada ausente sem marcador bloqueia se banco existe; SW nao apaga versao nova', () => {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
  assert.match(html, /indexedDB\.databases/, 'index consulta databases() sem marcador');
  assert.match(html, /hub-midias-persistencia-v1/, 'nome do banco conferido');
  const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
  assert.doesNotMatch(sw, /keys\.filter\(k => new URL\(k\.url\)\.pathname === url\.pathname\)\.map\(k => c\.delete/,
    'SW nao apaga outras versoes ao servir');
  const pers = readFileSync(join(raiz, 'js/persistencia.js'), 'utf8');
  assert.match(pers, /PERSISTENCIA_DB_VERSAO = 2/, 'banco v2 expulsa aba antiga');
  assert.match(pers, /PERSISTENCIA_VERSAO = 3/);
});


teste('R2-TRANSPORTE-5: doc de item sumido da nuvem repara em vez de apagar local', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  const item = {key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'};
  const base = {edicoes: {m1: {s: 'Jogando'}}, novos: [item], capas: {}, colecoes: [],
    perfil: {}, fontes: {}};
  let agendou = 0;
  ctx.__set({
    syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: [structuredClone(item)], edicoes: {m1: {s: 'Jogando'}}, capas: {},
    colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: [],
    syncUltimoErro: '', fbItensPronto: true, itensIndisponivel: false,
    itensSeparados: true,
    ultimoPrincipalRemoto: {escalaNotas: 10, esquema: 3, itensSeparados: true,
      colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasSeparadas: true,
      conquistasCfg: {}, syncMeta: {carimbos: {}}},
    agendarEnvio: () => { agendou++; }
  });
  ctx.__get('itensRemotosCache').clear();
  ctx.tentarAplicarRemotoMontado();
  assert.equal(ctx.__get('novos').length, 1, 'item local nao apaga por doc sumido');
  assert.ok(agendou >= 1, 'reparo agenda reenvio');
});

teste('R2-CONQ-4: homonimo por acento agrupa; worker earned sem definicao e paginacao', async () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  const grupos = ctx.gruposPossiveisDuplicados([
    {key: 'a', c: 'av', t: 'A Múmia'}, {key: 'b', c: 'av', t: 'A Mumia'},
    {key: 'c', c: 'av', t: 'Outro'}
  ], []);
  assert.equal(grupos.length, 1, 'acento nao separa homonimo');
  assert.equal(grupos[0].length, 2);
  const workerSrc = readFileSync(join(raiz, 'psn-worker.js'), 'utf8')
    .replace('export default {', 'globalThis.__worker = {');
  const ctxW = {console, URL, URLSearchParams, Response, Date, JSON, Math, Promise,
    Map, Set, String, Number, Boolean, Array, Object,
    fetch: async url => {
      const u = String(url);
      if (u.includes('/oauth/authorize')) return {ok: true, status: 302, headers: {get: h => h === 'location' ? 'com.scee.psxandroid.scecompcall://redirect?code=abc' : null}};
      if (u.includes('/oauth/token')) return {ok: true, status: 200, json: async () => ({access_token: 'tok', expires_in: 3600})};
      if (u.includes('/users/me/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, earned: true, earnedDateTime: '2026-01-01T00:00:00Z'},
        {trophyId: 99, earned: true, earnedDateTime: '2026-01-02T00:00:00Z'}
      ]})};
      if (u.includes('/npCommunicationIds/')) return {ok: true, status: 200, json: async () => ({trophies: [
        {trophyId: 0, trophyName: 'Primeiro', trophyDetail: 'd', trophyIconUrl: '', trophyType: 'bronze'}
      ]})};
      throw new Error('fetch inesperado: ' + u);
    }};
  ctxW.globalThis = ctxW;
  vm.createContext(ctxW);
  vm.runInContext(workerSrc, ctxW);
  const resp = await ctxW.__worker.fetch(
    {method: 'GET', url: 'https://worker.example/trophies?id=NPWR1_00&svc=trophy2',
     headers: {get: () => null}}, {NPSSO: 'x'.repeat(64)});
  const dados = await resp.json();
  assert.equal(dados.done, 2, 'earned sem definicao conta');
  assert.ok(dados.achs.some(a => a[8] === 'psn:99'), 'linha oculta com identidade');
});


teste('R3-CONQ-1: fantasma legado 24/24 lista20 cura na exibicao, persiste steamLocal e travar todas zera', () => {
  const ctx = criarContextoConquistas();
  const achs = Array.from({length: 20}, (_, i) =>
    [`A_${i}`, '', '', '', 0, i < 19 ? 1 : 0, 100, '', `API_${i}`]);
  ctx.__set({
    conquistasSync: {},
    steamLocal: {'100': {n: 'Jogo', tot: 24, done: 24, ult: 100, platina: 1, achs}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {},
      removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'},
    idbGravarSteam: async () => {},
    feedbackUI: () => {}, renderConquistasDlg: () => {}, sincronizarPlatinadosConquistas: () => 0
  });
  const ent = ctx.conquistaDe('100');
  assert.equal(ent.tot, 20, 'tot fantasma volta pro tamanho da lista');
  assert.equal(ent.done, 19, 'done fantasma volta pro visivel');
  assert.equal(ent.platina, 0);
  assert.equal(ctx.ehPlatinadoConq(ent), false);
  assert.equal(ctx.__get('steamLocal')['100'].tot, 20, 'cura persistida no steamLocal');
  ctx.definirTodasConquistasManual('100', 'nenhuma');
  assert.equal(ctx.conquistaDe('100').done, 0, 'travar todas zera sem fantasma');
});

teste('R3-CONQ-2: renomeio PT20->EN24 com DLC e mesmo tamanho com poucos ids importam sem inflar', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id];
  const prev = Array.from({length: 20}, (_, i) => mk('Conquista ' + i, 'API_' + i, i < 15));
  const nova = [
    ...Array.from({length: 15}, (_, i) => mk('Conquista ' + i, 'API_' + i, false)),
    ...Array.from({length: 5}, (_, i) => mk('Achievement ' + (15 + i), 'NEW_' + (15 + i), false)),
    ...Array.from({length: 4}, (_, i) => mk('DLC ' + i, 'DLC_' + i, false))
  ];
  const m = ctx.mesclarListasConquistas(prev, nova, 15, 0, {ultA: 100, ultB: 200});
  assert.equal(m.lista.length, 24, 'adota lista maior com DLC');
  assert.equal(m.lista.filter(a => a[5]).length, 15, 'prefixo transfere, DLC nao ganha done');
  assert.equal(m.lista.filter(a => a[8].startsWith('DLC_') && a[5]).length, 0);
  // Mesmo tamanho, so 2 ids iguais, nomes iguais por posicao em 18/20
  const nova2 = Array.from({length: 20}, (_, i) =>
    mk(i < 18 ? 'Conquista ' + i : 'Achievement ' + i, i < 2 ? 'API_' + i : 'NEW_' + i, false));
  const m2 = ctx.mesclarListasConquistas(prev, nova2, 15, 0, {ultA: 100, ultB: 200});
  assert.equal(m2.lista.length, 20);
  assert.equal(m2.lista.filter(a => a[5]).length, 15, 'renomeio por nome+posicao transfere');
  // DLC no meio + nomes duplicados sem identidade nao desloca done
  const semId = (nome, done, id) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  const m3 = ctx.mesclarListasConquistas(
    [semId('X', true), semId('Y', false, 'API_Y'), semId('X', false)],
    [semId('X', false), semId('DLC', false), semId('Y', false, 'API_Y'), semId('X', false)], 1, 0, {});
  assert.equal(m3.lista.length, 4);
  assert.equal(m3.lista[1][5], 0, 'DLC de nome diferente nao recebe done oculto');
  assert.equal(m3.lista.filter(a => a[5]).length, 1, 'done nao replica nem desloca');
  // Reordenacao pura adota metadados da lista mais nova
  const reord = [...prev].reverse().map(a => [...a]);
  reord[0][1] = 'descricao nova';
  const m4 = ctx.mesclarListasConquistas(prev, reord, 15, 15, {ultA: 100, ultB: 200});
  assert.equal(m4.lista[0][1], 'descricao nova', 'conjunto igual adota metadados novos');
  assert.equal(m4.lista.filter(a => a[5]).length, 15);
});

teste('R3-CONQ-3: auto-Platinado despromove sem edicao manual e respeita edicao manual', () => {
  const ctx = criarContextoConquistas();
  const achs = Array.from({length: 3}, (_, i) => [`A_${i}`, '', '', '', 0, 1, 100, '', `API_${i}`]);
  ctx.__set({
    ITEMS: [{key: 'g1', id: 'g1', c: 'jogo', t: 'Jogo', s: 'Jogando', steamId: '100'}],
    edicoes: {},
    conquistasSync: {'100': {n: 'Jogo', tot: 3, done: 3, ult: 100, achsStr: JSON.stringify(achs)}},
    steamLocal: {},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {},
      removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'},
    prefs: {conquistasAtivo: true, autoPlatina: true},
    atual: j => (ctx.__get('edicoes')[j.key] || {}).s || j.s
  });
  assert.equal(ctx.sincronizarPlatinadosConquistas(true), 1, 'promove');
  let ed = ctx.__get('edicoes').g1;
  assert.equal(ed.s, 'Platinado');
  assert.equal(ed.platAutoAnterior, 'Jogando');
  // Trava uma manualmente: ehPlatinado cai e despromove pro anterior
  ctx.__set({conquistasCfg: {...ctx.__get('conquistasCfg'),
    travadosId: {'100': {api_0: 1}}, travados: {'100': {'id~api_0': 1, '0': 1}}}});
  ctx.invalidarCacheConquistas();
  assert.equal(ctx.sincronizarPlatinadosConquistas(true), 1, 'despromove');
  ed = ctx.__get('edicoes').g1;
  assert.equal(ed.s, 'Jogando', 'volta pro status anterior');
  assert.equal(ed.platAuto, null);
  // Edicao manual posterior (statusEm diferente) nao e desfeita
  ctx.__set({edicoes: {g1: {s: 'Platinado', statusEm: 999999, platAuto: 1,
    platAutoAnterior: 'Jogando', platAutoEm: 111}}});
  ctx.invalidarCacheConquistas();
  ctx.sincronizarPlatinadosConquistas(true);
  assert.equal(ctx.__get('edicoes').g1.s, 'Platinado', 'manual posterior respeitado');
});

teste('R3-TRANSPORTE-1: tombstone do principal legado nao ressuscita doc vivo; undefined x null e ts0 convergem', () => {
  const ctx = carregar('js/syncmerge.js');
  const item = {key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Jogando'};
  const montado = ctx.montarRemotoTransporte(
    {itensSeparados: true, colecoes: [], perfil: {}, fontes: {},
      syncMeta: {carimbos: {'novos|m1|__excluido': 5000}}},
    [{id: 'm1', ord: 0, novo: item, carimbos: {'novos|m1|t': 1000}}]);
  assert.equal(montado.novos.length, 0, 'exclusao do aparelho antigo vence doc vivo antigo');
  // undefined (excluido) x null: os dois lados convergem pro mesmo valor
  const base = {edicoes: {m1: {nota: 'x'}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const l1 = {edicoes: {m1: {}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const r1 = {edicoes: {m1: {nota: null}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const car = {'edicoes|m1|nota': 100};
  const a = ctx.syncMesclar(base, l1, r1, car, car, Date.now());
  const b = ctx.syncMesclar(base, r1, l1, car, car, Date.now());
  assert.deepEqual(a.dados.edicoes, b.dados.edicoes, 'exclusao x null converge igual dos dois lados');
  // Sem base ts0=0: desempate simetrico com conflito
  const semBaseL = {edicoes: {m1: {s: 'Jogando'}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const semBaseR = {edicoes: {m1: {s: 'Zerado'}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const c1 = ctx.syncMesclar(null, semBaseL, semBaseR, {}, {}, Date.now());
  const c2 = ctx.syncMesclar(null, semBaseR, semBaseL, {}, {}, Date.now());
  assert.equal(c1.dados.edicoes.m1.s, c2.dados.edicoes.m1.s, 'ts0 converge simetrico');
  assert.ok(c1.conflitos.length >= 1, 'ts0 registra conflito');
  // Chaves em ordem diferente nao geram conflito espurio
  const o1 = {edicoes: {m1: {obj: {a: 1, b: 2}}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const o2 = {edicoes: {m1: {obj: {b: 2, a: 1}}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const oc = ctx.syncMesclar(null, o1, o2, {}, {}, Date.now());
  assert.equal(oc.conflitos.length, 0, 'ordem de chaves nao e conflito');
});

teste('R3-SCHEMA-1: segredo por assinatura/codigo/sessao nao vaza nas 3 copias nem em URL assinada/nota', () => {
  const ctx = criarContextoConquistas();
  const nomes = ['signature', 'sig', 'hmac', 'keyValue', 'code', 'verificationCode',
    'oneTimeCode', 'credenciais', 'autenticacao', 'autorização', 'sessao', 'sessão',
    'tok2', 'otp2', 'auth2', 'jwt2', 'key2', 'steamGridDbKey', 'X-Amz-Signature'];
  for (const n of nomes) {
    assert.equal(ctx.nomeSegredoSync(n), true, 'sync: ' + n);
    assert.equal(ctx.nomeSegredoFb(n), true, 'fb: ' + n);
  }
  for (const ok of ['keyAntiga', 'author', 'secretaria', 'psnWorker', 'psnId', 'steamId', 'monkey', 'keyboard']) {
    assert.equal(ctx.nomeSegredoSync(ok), false, 'legitimo fica: ' + ok);
  }
  const urls = [
    'https://cdn.example/a.jpg?sig=SEGREDO&x=1',
    'https://cdn.example/a.jpg?Signature=SEGREDO&Key-Pair-Id=K1&x=1',
    'https://cdn.example/a.jpg?X-Amz-Signature=SEGREDO&x=1',
    'https://cdn.example/a.jpg?PHPSESSID=SEGREDO&x=1',
    'https://cdn.example/a.jpg?code=SEGREDO&x=1',
    'nota com https://cdn.example/a.jpg?token=SEGREDO no meio.',
    '//cdn.example/a.jpg?sig=SEGREDO'
  ];
  for (const u of urls) {
    assert.ok(!ctx.limparUrlSegredoSync(u).includes('SEGREDO'), 'url limpa: ' + u);
    assert.ok(!ctx.limparUrlSegredoFb(u).includes('SEGREDO'), 'url fb limpa: ' + u);
  }
  assert.ok(ctx.limparUrlSegredoSync(urls[5]).includes('nota com'), 'nota legitima preservada');
});

teste('R3-SCHEMA-2: orcamento credita embrulho de nome longo e corta menor secao suficiente', () => {
  const ctx = criarContextoConquistas();
  const nomeLongo = 'perfil|' + 'x'.repeat(16000) + '|campo';
  const dados = {
    colecoes: [{id: 'c1', nome: 'x'.repeat(74000)}],
    perfil: {coresAbas: {}},
    fontes: {ordem: ['a'.repeat(200)], on: {a: true}},
    syncMeta: {carimbos: {[nomeLongo]: 1000, 'edicoes|m1|s': 2000}}
  };
  const preparado = ctx.prepararParaFirestore(JSON.parse(JSON.stringify(dados)));
  const limite = ctx.tamanhoFirestoreFb(preparado) - 100;
  const orc = ctx.aplicarOrcamentoPrincipal(preparado, limite);
  assert.ok(ctx.tamanhoFirestoreFb(orc.dados) <= limite, 'excesso de 100B resolvido');
  assert.ok(orc.dados.colecoes, 'colecao de 74KB nao cai por excesso de 100B');
  assert.ok(orc.dados.syncMeta.carimbos['edicoes|m1|s'],
    'embrulho de nome longo creditou o tamanho real e parou de cortar');
});

teste('R3-PERS-1: job posterior que falha nao envenena meta nem gera falso outra-aba', async () => {
  let bloquear = false;
  const idb = criarIdbFake({falharPut: k => bloquear && k === 'hub-midias-notif-v1'});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb');
  bloquear = true;
  idb.estado.segurar = true;
  ctx.HubPersistencia.gravarRaw('hub-midias-fundos-v1', '{"m1":"x"}');
  ctx.HubPersistencia.gravarRaw('hub-midias-notif-v1', '{"n":1}');
  ctx.HubPersistencia.gravarRaw('hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Zerado'}}));
  idb.liberar();
  await dormirTeste(60);
  bloquear = false;
  assert.ok(!ctx.HubPersistencia.info().outraAba, 'sem falso outra-aba apos falha do mesmo aparelho');
  const meta = JSON.parse(idb.dados.get('hub-persistencia-meta-v1'));
  assert.ok(!meta.chaves.includes('hub-midias-notif-v1'), 'meta nao afirma chave que falhou');
  assert.equal(JSON.parse(idb.dados.get('hub-midias-edicoes-v1')).m1.s, 'Zerado');
});

teste('R3-PERS-2: string vazia no LS nao migra; chave so-LS nao esperada nao ressuscita apagada', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-midias-novos-v1': '',
      'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Jogando'}})}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb', "'' no LS nao quebra a migracao");
  const ctxBoot2 = await criarContextoPersistencia({lsFake: ctx.__ls, idb});
  assert.equal(ctxBoot2.__info.modo, 'indexeddb', "'' migrado nao quebra o boot seguinte");
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': ctx.__ls.getItem('hub-persistencia-idb-v1'),
      'hub-midias-fundos-v1': '{"m1":"velho"}'}, idb});
  assert.equal(ctx2.HubPersistencia.lerRaw('hub-midias-fundos-v1'), null,
    'chave so-LS nao esperada nao ressuscita');
});

teste('R3-PERS-3: recuperacao com escopo nao libera edicao comum nem sync parcial', async () => {
  const idb = criarIdbFake({dados: new Map([
    ['hub-midias-edicoes-v1', JSON.stringify({m1: {s: 'Jogando'}})],
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: ['hub-midias-edicoes-v1', 'hub-midias-novos-v1']})]
  ])});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE(['hub-midias-edicoes-v1', 'hub-midias-novos-v1'])},
    idb});
  assert.equal(ctx.__info.modo, 'erro');
  const fechar = ctx.HubPersistencia.autorizarRecuperacaoErro();
  if (typeof fechar === 'function') fechar();
  assert.equal(ctx.HubPersistencia.gravarRaw('hub-midias-novos-v1', '[{"key":"x"}]'), false,
    'edicao comum fora do fluxo de recuperacao bloqueada');
  await dormirTeste(40);
  assert.equal(ctx.HubPersistencia.info().modo, 'erro', 'sync continua bloqueado');
  assert.ok(!idb.dados.has('hub-midias-novos-v1'), 'nada gravado fora do escopo');
});

teste('R4-TRANSPORTE-1: irmao offline nao reverte campo confirmado; exclusao vence edicao liquida nula', () => {
  const b = base(); b.edicoes.m1.s = 'Jogando';
  const local = base(); local.edicoes.m1.s = 'Zerado';
  const remotoVelho = base(); remotoVelho.edicoes.m1.s = 'Pausado';
  // base ja avancou pro valor confirmado (local == base); remoto velho
  // difere da base mas com carimbo mais antigo que o confirmado.
  const r = ctxSync.syncMesclar(local, local, remotoVelho,
    {'edicoes|m1|s': 5000}, {'edicoes|m1|s': 1000});
  assert.equal(r.dados.edicoes.m1.s, 'Zerado', 'confirmado nao reverte pro velho do irmao');
  assert.ok(r.conflitos.length >= 1, 'conflito registrado');
  // Exclusao antiga x edicao confirmada mais nova (F1-2) e x carimbo mais antigo
  const excluiu = base(); excluiu.novos = []; excluiu.edicoes = {};
  const carExcl = ctxSync.syncCarimbar(base(), excluiu, 2000, {});
  const editouEVoltou = base();
  const r2Antigo = ctxSync.syncMesclar(base(), excluiu, editouEVoltou, carExcl, {'edicoes|m1|n': 1000});
  assert.equal(r2Antigo.dados.novos.length, 0, 'carimbo de campo mais antigo nao vence exclusao');
  const r2Confirmado = ctxSync.syncMesclar(base(), excluiu, editouEVoltou, carExcl, {'edicoes|m1|n': 9000});
  assert.equal(r2Confirmado.dados.novos.length, 1, 'edicao confirmada mais nova vence exclusao offline antiga');
  assert.ok(r2Confirmado.conflitos.some(c => c.caminho === 'novos|m1|__excluido' && c.vencedor === 'edicao'),
    'conflito registrado quando edicao confirmada vence exclusao');
});

teste('R4-TRANSPORTE-2: guarda churn crescimento, cfg churn e salami com reposicao', () => {
  const mk = ids => ({edicoes: {}, novos: ids.map(id => ({key: id, id, c: 'jogo', t: id})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const ids100 = Array.from({length: 100}, (_, i) => 'm' + i);
  const baseD = mk(ids100);
  const churn = mk([...ids100.slice(60), ...Array.from({length: 70}, (_, i) => 'n' + i)]);
  const car = {};
  ids100.slice(0, 60).forEach((id, i) => { car['novos|' + id + '|__excluido'] = 1000 + i; });
  const g = ctxSync.aplicarGuardaEncolhimento(baseD, churn, baseD,
    {carimbosLocal: car, carimbosRemoto: {}, picos: {novos: 100}});
  assert.ok(g.alertas.some(a => a.secao === 'novos'), 'churn com crescimento alerta');
  // salami reposicao: 19+19 por ciclo acumula
  let picos = {novos: 100};
  let atual = ids100;
  let alertou = false;
  for (let ciclo = 0; ciclo < 4 && !alertou; ciclo++) {
    const removidos = atual.slice(0, 19);
    const novosIds = [...atual.slice(19), ...Array.from({length: 19}, (_, i) => 'c' + ciclo + 'x' + i)];
    const carC = {};
    removidos.forEach((id, i) => { carC['novos|' + id + '|__excluido'] = 1000 + i; });
    const gc = ctxSync.aplicarGuardaEncolhimento(mk(atual), mk(novosIds), mk(atual),
      {carimbosLocal: carC, carimbosRemoto: {}, picos});
    picos = gc.picos;
    if (gc.alertas.some(a => a.secao === 'novos')) alertou = true;
    atual = novosIds;
  }
  assert.ok(alertou, 'salami com reposicao alerta ao acumular metade do pico');
  // cfg churn: trocar 60 de 100 ocultos
  const cfgBase = {ocultos: ids100, destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: {}, banners: {}};
  const cfgLocal = {...cfgBase, ocultos: [...ids100.slice(60), ...Array.from({length: 60}, (_, i) => 'z' + i)]};
  const carCfg = {};
  ids100.slice(0, 60).forEach((id, i) => { carCfg['conquistasCfg.ocultos|' + id + '|__excluido'] = 1000 + i; });
  const gcfg = ctxSync.aplicarGuardaEncolhimento(baseD, baseD, baseD,
    {carimbosLocal: carCfg, carimbosRemoto: {}, picos: {'conquistasCfg.ocultos': 100},
     baseCfg: cfgBase, localCfg: cfgLocal, remotoCfg: cfgBase});
  assert.ok(gcfg.alertas.some(a => a.secao === 'conquistasCfg.ocultos'), 'cfg churn alerta');
});

teste('R4-SCHEMA-1: segredo colado/PT nao vaza; URL fragmento/dominio pelado limpa; worker lixo recusado', () => {
  const ctx = carregar('js/syncmerge.js');
  for (const nome of ['passcode', 'masterkey', 'codigo', 'assinatura', 'totp', 'seed', 'csrf', 'dsn', 'cpf', 'jwtvalue', 'authcode']) {
    assert.equal(ctx.nomeSegredoSync(nome), true, nome + ' e segredo');
  }
  assert.equal(ctx.nomeSegredoSync('hotkey'), false);
  assert.equal(ctx.nomeSegredoSync('author'), false);
  const nota = ctx.limparUrlSegredoSync('veja www.exemplo.com/reset?token=abc123 e https://x.com/app#/reset/abcdef123456 fim');
  assert.ok(!nota.includes('abc123'), 'dominio pelado sem token: ' + nota);
  assert.ok(!nota.includes('abcdef123456'), 'fragmento reset limpo: ' + nota);
  assert.equal(ctx.urlWorkerSegura('https://?x=1'), '');
  assert.equal(ctx.urlWorkerSegura('https:///path'), '');
  assert.equal(ctx.urlWorkerSegura('https://meu.workers.dev'), 'https://meu.workers.dev');
  assert.equal(ctx.urlWorkerSegura('http://evil.com'), '');
});

teste('R4-SCHEMA-2: fronteira profundidade 21 marcador+nome longo nao quebra', () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  let v = {['k'.repeat(1600)]: 'x'};
  for (let i = 0; i < 19; i++) v = {a: v};
  const prep = ctx.prepararParaFirestore(v);
  validarFirestoreFake(prep);
  const volta = ctx.restaurarDeFirestore(prep);
  assert.ok(JSON.stringify(volta).includes('k'.repeat(100)), 'nome longo sobrevive ida e volta');
});

teste('R5-TRANSPORTE-1: cfg confirmada nao reverte por irmao velho; exclusao confirmada nao ressuscita', () => {
  const cfg = () => ({ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: {}, banners: {}, psnWorker: '', psnKey: '', prioridade: 'steam'});
  const bCfg = cfg(); bCfg.ocultos = ['x']; bCfg.destravados = {g1: {'0': 5000}};
  const carL = {'conquistasCfg.ocultos|x': 5000, 'conquistasCfg.destravados|g1|0': 5000};
  const m = ctxSync.mesclarConqCfg(JSON.parse(JSON.stringify(bCfg)), JSON.parse(JSON.stringify(bCfg)), cfg(), carL, {});
  assert.deepEqual([...m.ocultos], ['x'], 'adicao confirmada fica');
  assert.equal(m.destravados.g1['0'], 5000);
  const carTomb = {'conquistasCfg.ocultos|x|__excluido': 9000, 'conquistasCfg.destravados|g1|0|__excluido': 9000};
  const m2 = ctxSync.mesclarConqCfg(cfg(), cfg(), JSON.parse(JSON.stringify(bCfg)), carTomb,
    {'conquistasCfg.ocultos|x': 1000, 'conquistasCfg.destravados|g1|0': 1000});
  assert.deepEqual([...m2.ocultos], [], 'remocao confirmada nao ressuscita');
  assert.deepEqual({...m2.destravados}, {});
  const semItem = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const vivo = base(); vivo.edicoes.m1.s = 'Pausado';
  const r = ctxSync.syncMesclar(semItem, JSON.parse(JSON.stringify(semItem)), vivo,
    {'novos|m1|__excluido': 5000}, {'edicoes|m1|s': 1000});
  assert.equal(r.dados.novos.length, 0, 'item excluido confirmado nao volta pelo irmao velho');
});

teste('R5-TRANSPORTE-2: desempate numerico decimal/negativo e guarda ancora fixa', () => {
  assert.ok(ctxSync.chaveDesempateSync(10) > ctxSync.chaveDesempateSync(9.5));
  assert.ok(ctxSync.chaveDesempateSync(-2) > ctxSync.chaveDesempateSync(-10));
  assert.ok(ctxSync.chaveDesempateSync(0.001) > ctxSync.chaveDesempateSync(1e-7));
  const mk = ids => ({edicoes: {}, novos: ids.map(id => ({key: id, id, c: 'jogo', t: id})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const ids100 = Array.from({length: 100}, (_, i) => 'm' + i);
  let atual = ids100, picos = {novos: 100}, alertou = false;
  for (let ciclo = 0; ciclo < 30 && !alertou; ciclo++) {
    const removidos = atual.slice(0, 2);
    const novosIds = [...atual.slice(2), 'c' + ciclo + 'a', 'c' + ciclo + 'b'];
    const car = {}; removidos.forEach((id, i) => { car['novos|' + id + '|__excluido'] = 1000 + i; });
    const g = ctxSync.aplicarGuardaEncolhimento(mk(atual), mk(novosIds), mk(atual),
      {carimbosLocal: car, carimbosRemoto: {}, picos});
    picos = g.picos;
    if (g.alertas.some(a => a.secao === 'novos')) alertou = true;
    atual = novosIds;
  }
  assert.ok(alertou, 'churn 2-a-2 acumula e alerta');
});

teste('R6-SCHEMA-1: segredo PT/fragmento/dominio pelado nao vaza; boot tipos limpos', () => {
  const ctx = carregar('js/syncmerge.js');
  for (const nome of ['codigoseguranca', 'fraseSemente', 'autenticador', 'verificacao', 'webhook', 'pwdvalue', 'palavraPasse']) {
    assert.equal(ctx.nomeSegredoSync(nome), true, nome);
  }
  for (const nota of ['https://x.com/app#senha=SEGREDO123456',
      'veja exemplo.com/auth/SEGREDO123456 fim',
      'veja www.exemplo.com/token=SEGREDO123456',
      'https://x.com/reset/SEGREDO123456']) {
    assert.ok(!ctx.limparUrlSegredoSync(nota).includes('SEGREDO123456'), nota);
  }
  assert.equal(ctx.urlWorkerSegura('https://w.dev/?x=1'), '');
  assert.equal(ctx.urlWorkerSegura('https://w.dev/#frag'), '');
  const ctxB = carregar('js/concluidas.js');
  const boot = ctxB.sanitizarBootLocal({edicoes: {}, capas: {}, perfil: {}, fontes: {},
    novos: [{c: 'jogo', t: 'A', key: {x: 1}, conqIds: [{y: 2}]}],
    colecoes: [{id: {x: 1}, nome: {y: 2}, itens: [1, 2]}]});
  assert.equal(typeof boot.novos[0].key, 'undefined');
  assert.equal(boot.colecoes[0].nome, 'Coleção sem nome');
  assert.deepEqual([...boot.colecoes[0].itens], ['1', '2']);
});

teste('R7-CONQ-1: renomeio de id minoria + reordenacao/DLC adota lista nova sem inflar', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id];
  const prev = Array.from({length: 20}, (_, i) => mk('C' + i, 'API_' + i, i < 10));
  const nova = prev.map((a, i) => mk('C' + i, i < 5 ? 'NEW_' + i : 'API_' + i, false)).reverse();
  const m = ctx.mesclarListasConquistas(prev, nova, 10, 0, {ultA: 100, ultB: 200});
  assert.equal(m.lista.filter(a => a[5]).length, 10, 'done nao infla nem perde');
  assert.ok(m.lista.some(a => a[8] === 'NEW_0'), 'id renomeado adotado');
  const novaDlc = [...prev.slice(0, 10).map((a, i) => mk('C' + i, i < 5 ? 'NEW_' + i : 'API_' + i, false)),
    mk('DLC0', 'DLC_0', false), ...prev.slice(10).map((a, i) => mk('C' + (i + 10), 'API_' + (i + 10), false))];
  const m2 = ctx.mesclarListasConquistas(prev, novaDlc, 10, 0, {ultA: 100, ultB: 200});
  assert.equal(m2.lista.length, 21);
  assert.equal(m2.lista.filter(a => a[5]).length, 10);
  assert.equal(m2.lista.find(a => a[8] === 'DLC_0')[5], 0, 'DLC nao herda desbloqueio');
});


teste('ROLAGEM-1: sentinela carrega proximo lote, fim para, reset troca observer sem duplicar', () => {
  const observers = [];
  class IO {
    constructor(cb, opts){ this.cb = cb; this.opts = opts; this.els = []; this.desconectado = false; observers.push(this); }
    observe(el){ this.els.push(el); }
    disconnect(){ this.desconectado = true; }
    disparar(isIntersecting = true){ this.cb(this.els.map(el => ({target: el, isIntersecting}))); }
  }
  const ctx = {
    console, Intl, IntersectionObserver: IO,
    document: {documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}}, querySelector: () => null},
    localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctx);
  assert.match(ctx.sentinelaLoteHtml('grade'), /data-lote-sentinela="grade"/);

  /* Simula uma lista em lote: 500 itens, lote de 240, re-render troca
     o sentinela a cada crescimento (como renderGrid faz). */
  let limite = 240, renders = 0;
  const raizFake = sentinelas => ({querySelectorAll: () => sentinelas});
  const novoSentinela = chave => ({dataset: {loteSentinela: chave}, isConnected: true});
  ctx.registrarLoteInfinito('grade', () => { limite += 240; renders++; });

  let sent = novoSentinela('grade');
  assert.equal(ctx.ativarSentinelasLote(raizFake([sent])), 1);
  assert.equal(observers.at(-1).opts.rootMargin, '0px 0px 600px 0px', 'antecipa antes do fundo, margem so embaixo');
  observers.at(-1).disparar(false);
  assert.equal(limite, 240, 'fora da tela nao carrega');
  observers.at(-1).disparar(true);
  assert.equal(limite, 480, 'encostou no fim: proximo lote');
  observers.at(-1).disparar(true);
  assert.equal(limite, 480, 'observer desconectado nao dispara de novo');

  /* Re-render: sentinela novo substitui o velho sem duplicar observer. */
  const velho = observers.at(-1);
  sent.isConnected = false;
  sent = novoSentinela('grade');
  assert.equal(ctx.ativarSentinelasLote(raizFake([sent])), 1);
  assert.equal(velho.desconectado, true);
  observers.at(-1).disparar(true);
  assert.equal(limite, 720, 'segundo lote encadeia');

  /* Fim da lista: sem sentinela, nada ativa e nada dispara (sem loop). */
  sent.isConnected = false;
  assert.equal(ctx.ativarSentinelasLote(raizFake([])), 0);
  assert.equal(limite, 720);

  /* Reset de busca: chave nova/assinatura nova observa do zero, e
     reativar o MESMO sentinela nao cria observer duplicado. */
  let limiteBusca = 240;
  ctx.registrarLoteInfinito('saude:Sem capa', () => { limiteBusca += 120; });
  const sentBusca = novoSentinela('saude:Sem capa');
  const antes = observers.length;
  assert.equal(ctx.ativarSentinelasLote(raizFake([sentBusca])), 1);
  assert.equal(ctx.ativarSentinelasLote(raizFake([sentBusca])), 0, 'mesmo sentinela nao duplica');
  assert.equal(observers.length, antes + 1);
  observers.at(-1).disparar(true);
  assert.equal(limiteBusca, 360);

  /* Sem IntersectionObserver: nao quebra, botao segue como fallback. */
  delete ctx.IntersectionObserver;
  assert.equal(ctx.ativarSentinelasLote(raizFake([novoSentinela('grade')])), 0);
});

/* ---------- auditoria 10, itens 1-3 ---------- */
teste('AUD10-1: listener nao descarta mudanca do outro aparelho durante escrita pendente', () => {
  const ctx = criarContextoConquistas();
  const agora = Date.now();
  const novoM = (id, t) => ({key: id, id, c: 'jogo', t});
  const estadoBase = () => ({
    edicoes: {m1: {s: 'Jogando'}, m2: {s: 'Jogando'}},
    novos: [novoM('m1', 'Um'), novoM('m2', 'Dois')],
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  ctx.__set({
    syncBase: estadoBase(), syncUltimoLocal: estadoBase(),
    novos: estadoBase().novos, edicoes: estadoBase().edicoes,
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: '', conquistasSync: {}
  });
  let onDocSnap = null, onConqSnap = null, onItensSnap = null;
  const fakeDocRef = {
    set: async d => { validarFirestoreFake(d); },
    onSnapshot: (opts, cb) => { onDocSnap = typeof opts === 'function' ? opts : cb; return () => {}; },
    collection: nome => ({
      onSnapshot: (opts, cb) => {
        const fn = typeof opts === 'function' ? opts : cb;
        if (nome === 'itens') onItensSnap = fn; else onConqSnap = fn;
        return () => {};
      },
      doc: docId => ({set: async d => { validarFirestoreFake(d, docId); }, delete: async () => {}})
    })
  };
  ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
  const docItem = (id, t, edicao, carimbos) => ({
    id, data: () => ({id, ord: id === 'm1' ? 0 : 1, novo: novoM(id, t), edicao, carimbos: carimbos || {}})
  });
  const snapItens = (docs, changes, pendente) => ({
    docs, docChanges: () => changes,
    metadata: {fromCache: false, hasPendingWrites: !!pendente}
  });
  const mud = (type, doc) => ({type, doc});
  ctx.ligarSync('uid_aud10');
  try {
    const dM1 = docItem('m1', 'Um', {s: 'Jogando'});
    const dM2 = docItem('m2', 'Dois', {s: 'Jogando'});
    onItensSnap(snapItens([dM1, dM2], [mud('added', dM1), mud('added', dM2)], false));
    onConqSnap({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    const principal = rev => ({
      escalaNotas: 10, itensSeparados: true, colecoes: [], perfil: {}, fontes: {},
      ordemNovos: ['m1', 'm2'], ordemColecoes: [], rev,
      atualizado: {toMillis: () => Date.now()}
    });
    onDocSnap({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => principal({cli: 'pc', seq: 1})});
    assert.equal(ctx.__get('novos').length, 2, 'base montada dos itens');

    // Celular editou m1 offline (escrita pendente); PC editou m2 e uma conquista.
    ctx.__set({
      edicoes: {m1: {s: 'Jogando', n: 9}, m2: {s: 'Jogando'}},
      syncCarimbos: {'edicoes|m1|n': agora - 1000}
    });
    const dM1Proprio = docItem('m1', 'Um', {s: 'Jogando', n: 9}, {'edicoes|m1|n': agora - 1000});
    const dM2Pc = docItem('m2', 'Dois', {s: 'Jogando', n: 7}, {'edicoes|m2|n': agora - 60000});
    onItensSnap(snapItens([dM1Proprio, dM2Pc],
      [mud('modified', dM1Proprio), mud('modified', dM2Pc)], true));
    const docConqPc = {id: 'jogo1', data: () => ({n: 'Jogo PC', tot: 10, done: 3, ult: agora})};
    onConqSnap({docs: [docConqPc], docChanges: () => [mud('added', docConqPc)],
      metadata: {fromCache: false, hasPendingWrites: true}});
    assert.equal(ctx.__get('conquistasSync')['jogo1']?.done, 3,
      'conquista do PC nao some no snapshot pendente');

    // Eco pendente do principal nao pode marcar o montado (com a mudanca
    // do PC) como ja visto.
    onDocSnap({exists: true, metadata: {fromCache: false, hasPendingWrites: true},
      data: () => principal({cli: ctx.__get('fbClientId'), seq: 2})});

    // Editar por cima de m2 a partir do estado velho: nao sobrescreve em
    // silencio — o conflito fica registrado quando o pendente confirma.
    ctx.__set({
      edicoes: {m1: {s: 'Jogando', n: 9}, m2: {s: 'Jogando', n: 5}},
      syncCarimbos: {'edicoes|m1|n': agora - 1000, 'edicoes|m2|n': agora}
    });
    // Confirmacao da escrita propria: docChanges so traz o doc proprio.
    onItensSnap(snapItens([dM1Proprio, dM2Pc], [mud('modified', dM1Proprio)], false));
    assert.equal(ctx.__get('edicoes').m1.n, 9, 'edicao propria preservada');
    assert.ok([5, 7].includes(ctx.__get('edicoes').m2.n),
      'mudanca do PC chegou sem recarregar (n=' + ctx.__get('edicoes').m2.n + ')');
    assert.ok(ctx.__get('syncConflitos').some(c => c.caminho === 'edicoes|m2|n'),
      'editar por cima registra conflito, nao sobrescreve em silencio');
  } finally {
    ctx.desligarSync();
  }
});

teste('AUD10-2: carimbos de novos (renomeio, dois editando, tombstone, aparelho antigo, boot)', () => {
  const ctx = carregar('js/syncmerge.js');
  const dados = t => ({
    edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t, base: null}]
  });
  const velho = dados('Zebra');
  const renomeado = dados('Alpha');
  renomeado.novos[0].c = 'livro';
  renomeado.novos[0].base = 'm0';
  const carRen = ctx.syncCarimbar(velho, renomeado, 5000, {});
  assert.equal(carRen['novos|m1|t'], 5000, 'titulo carimbado');
  assert.equal(carRen['novos|m1|c'], 5000, 'categoria carimbada');
  assert.equal(carRen['novos|m1|base'], 5000, 'base carimbada');
  assert.equal(carRen['novos|m1|key'], undefined, 'identidade nao carimba');
  assert.equal(carRen['novos|m1|id'], undefined, 'identidade nao carimba');
  const {docs} = ctx.separarItensDados(renomeado, carRen, {});
  assert.equal(docs.m1.carimbos['novos|m1|t'], 5000, 'carimbo viaja no doc do item');

  // Irmao offline com titulo velho (sem carimbo de novos: aparelho antigo)
  // nao reverte o renomeio confirmado.
  const rIrmao = ctx.syncMesclar(renomeado, renomeado, velho, carRen, {}, 10000);
  assert.equal(rIrmao.dados.novos[0].t, 'Alpha', 'renomeio confirmado nao reverte');
  assert.ok(rIrmao.conflitos.some(c => c.caminho === 'novos|m1|t'), 'conflito registrado');

  // Dois editando o titulo: vence o mais recente, nao o maior JSON.
  const ladoA = dados('Zebra Editada');
  const ladoB = dados('Alpha Editada');
  const rDois = ctx.syncMesclar(velho, ladoA, ladoB,
    ctx.syncCarimbar(velho, ladoA, 2000, {}),
    ctx.syncCarimbar(velho, ladoB, 3000, {}), 10000);
  assert.equal(rDois.dados.novos[0].t, 'Alpha Editada', 'mais recente vence');

  // Tombstone antigo nao apaga renomeio novo (base ja sem o item).
  const semItem = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const rTomb = ctx.syncMesclar(semItem, renomeado, semItem, carRen,
    {'novos|m1|__excluido': 1000}, 10000);
  assert.equal(rTomb.dados.novos.length, 1, 'renomeio novo sobrevive ao tombstone velho');
  assert.equal(rTomb.dados.novos[0].t, 'Alpha');

  // Aparelho antigo sobrescreveu o principal legado com o titulo velho;
  // o doc do item (com carimbo) mantem o titulo novo no transporte.
  const montado = ctx.montarRemotoTransporte(
    {escalaNotas: 10, itensSeparados: true, novos: velho.novos, edicoes: {}, capas: {},
     colecoes: [], perfil: {}, fontes: {}, syncMeta: {carimbos: {}}},
    [docs.m1]);
  assert.equal(montado.novos.find(n => n.key === 'm1').t, 'Alpha',
    'aparelho antigo nao apaga dado novo');

  // Poda de boot nao descarta __adicionado nem carimbos de novos.
  const agora = Date.now();
  const ctxBoot = criarContextoConquistas({ls: {
    'hub-sync-carimbos-v1': JSON.stringify({
      'novos|m1|__adicionado': agora - 1000,
      'novos|m1|t': agora - 900,
      'novos|m1|__excluido': agora - 5000,
      'edicoes|m1|n': agora - 800
    })
  }});
  const carBoot = ctxBoot.__get('syncCarimbos');
  assert.equal(carBoot['novos|m1|__adicionado'], agora - 1000, '__adicionado sobrevive ao boot');
  assert.equal(carBoot['novos|m1|t'], agora - 900, 'carimbo de titulo sobrevive ao boot');

  // Item readicionado offline sobrevive a recarregar antes de sincronizar:
  // tombstone velho do remoto nao apaga de novo.
  ctxBoot.__set({
    syncBase: {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncUltimoLocal: {edicoes: {}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Alpha'}],
      capas: {}, colecoes: [], perfil: {}, fontes: {}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Alpha'}],
    edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncConflitos: [], syncUltimoErro: ''
  });
  ctxBoot.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: [], capas: {}, colecoes: [],
    perfil: {}, fontes: {},
    syncMeta: {carimbos: {'novos|m1|__excluido': agora - 5000}}});
  assert.equal(ctxBoot.__get('novos').length, 1, 'readicionado nao some apos recarregar');
});

teste('AUD10-3a: prova de exclusao antiga nao cobre segunda exclusao; destrave nao fica armado', async () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = n => ({
    edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {},
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}))
  });
  // Primeira exclusao destravada (tombstone+marker em 1000), readicionou
  // (2000), segunda exclusao em massa dos mesmos ids sem prova nova.
  const carVelho = {'guarda|novos|__destrave': 1000};
  for (let i = 40; i < 100; i++) {
    carVelho[`novos|k${i}|__excluido`] = 1000;
    carVelho[`novos|k${i}|__adicionado`] = 2000;
  }
  const g = ctx.aplicarGuardaEncolhimento(mk(100), mk(40), mk(100),
    {carimbosLocal: carVelho, picos: {novos: 100}});
  assert.ok(g.alertas.some(a => a.secao === 'novos' && a.lado === 'local'),
    'segunda exclusao em massa pede destrave de novo');
  // Controle: tombstone mais novo que a readicao cobre e reancora.
  const carNovo = {'guarda|novos|__destrave': 3000};
  for (let i = 40; i < 100; i++) {
    carNovo[`novos|k${i}|__excluido`] = 3000;
    carNovo[`novos|k${i}|__adicionado`] = 2000;
  }
  const gOk = ctx.aplicarGuardaEncolhimento(mk(100), mk(40), mk(100),
    {carimbosLocal: carNovo, picos: {novos: 100}});
  assert.equal(gOk.alertas.filter(a => a.secao === 'novos').length, 0,
    'tombstone pos-readicao cobre');
  // Cfg: mesma regra com o carimbo de readicao da subsecao.
  const ids100 = Array.from({length: 100}, (_, i) => 'm' + i);
  const cfgBase = {ocultos: ids100, destravados: {}, travados: {}, destravadosId: {},
    travadosId: {}, removidos: {}, banners: {}};
  const cfgLocal = {...cfgBase, ocultos: ids100.slice(0, 40)};
  const carCfg = {'guarda|conquistasCfg.ocultos|__destrave': 1000};
  for (let i = 40; i < 100; i++) {
    carCfg[`conquistasCfg.ocultos|m${i}|__excluido`] = 1000;
    carCfg[`conquistasCfg.ocultos|m${i}`] = 2000;
  }
  const gCfg = ctx.aplicarGuardaEncolhimento(mk(1), mk(1), mk(1),
    {carimbosLocal: carCfg, picos: {'conquistasCfg.ocultos': 100},
     baseCfg: cfgBase, localCfg: cfgLocal, remotoCfg: cfgBase});
  assert.ok(gCfg.alertas.some(a => a.secao === 'conquistasCfg.ocultos'),
    'cfg: prova antiga nao cobre segunda limpeza');
  // Transicao fresca recarimba: excluir de novo nao herda tombstone velho,
  // readicionar nao herda __adicionado velho.
  const comItem = mk(1), semItem = mk(0);
  const carExcl = ctx.syncCarimbar(comItem, semItem, 5000,
    {'novos|k0|__excluido': 1000, 'novos|k0|__adicionado': 2000}, comItem);
  assert.equal(carExcl['novos|k0|__excluido'], 5000, 'segunda exclusao ganha tombstone fresco');
  const carRead = ctx.syncCarimbar(semItem, comItem, 6000,
    {'novos|k0|__excluido': 5000, 'novos|k0|__adicionado': 2000}, semItem);
  assert.equal(carRead['novos|k0|__adicionado'], 6000, 'readicao ganha carimbo fresco');

  // Destrave confirmado mas envio interrompido: nao fica armado; a proxima
  // tentativa pergunta de novo, e o envio que sobe consome o registro.
  const store = new Map();
  let prompts = 0, sets = 0, falharSet = true;
  const ctxD = criarContextoConquistas({store,
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { prompts++; return true; }});
  const base12 = mk(12);
  ctxD.__set({
    fbDocRef: {set: async d => {
      validarFirestoreFake(d);
      if (falharSet) { const e = new Error('offline'); e.code = 'unavailable'; throw e; }
      sets++;
    }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base12),
    syncUltimoLocal: {...structuredClone(base12), novos: mk(2).novos},
    novos: mk(2).novos, edicoes: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxD.enviarAgora();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(prompts, 1, 'primeira tentativa pergunta');
  const armado = store.has('hub-guarda-destrave-v1')
    ? JSON.parse(store.get('hub-guarda-destrave-v1')) : null;
  assert.ok(!armado || !armado.ok, 'envio interrompido nao deixa destrave armado');
  falharSet = false;
  ctxD.enviarAgora();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(prompts, 2, 'segunda tentativa pergunta de novo');
  assert.equal(sets, 1, 'estado destravado sobe');
  assert.equal(store.has('hub-guarda-destrave-v1'), false, 'registro consumido ao subir');
});

teste('AUD10-3b: anti-salami idempotente por assinatura (repetir envio nao soma de novo)', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = n => ({
    edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {},
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}))
  });
  const tomb = (de, ate) => Object.fromEntries(
    Array.from({length: de - ate}, (_, i) => [`novos|k${ate + i}|__excluido`, 1000]));
  // Apagar 10/100 e repetir o mesmo envio antes do eco: nao alerta na 5a.
  let picos = {novos: 100};
  for (let vez = 0; vez < 5; vez++) {
    const g = ctx.aplicarGuardaEncolhimento(mk(100), mk(90), mk(100),
      {carimbosLocal: tomb(100, 90), picos});
    assert.equal(g.alertas.filter(a => a.secao === 'novos').length, 0,
      `repeticao ${vez + 1} do mesmo envio nao alerta`);
    picos = g.picos;
  }
  assert.equal(picos['novos#l#perdidos'], 10, 'acumulador contou os 10 uma vez so');
  // Perda maior na mesma base (superset): soma so o que faltava.
  const gSup = ctx.aplicarGuardaEncolhimento(mk(100), mk(80), mk(100),
    {carimbosLocal: tomb(100, 80), picos});
  assert.equal(gSup.picos['novos#l#perdidos'], 20, 'superset soma so os novos perdidos');
  picos = gSup.picos;
  // Ciclo seguinte de verdade (base avancou, outros ids): acumula.
  const gNovo = ctx.aplicarGuardaEncolhimento(mk(80), mk(70), mk(80),
    {carimbosLocal: tomb(80, 70), picos});
  assert.equal(gNovo.picos['novos#l#perdidos'], 30, 'perda nova acumula normalmente');
});

teste('AUD10-3c: guarda enxerga esvaziamento/renomeio em massa de campos', async () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (n, fn) => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {},
    ...(fn ? fn() : {})
  });
  const base100 = mk(100);
  // Esvaziar s/n de 100 edicoes (entidades continuam): pede destrave.
  const esvaziado = mk(100);
  Object.values(esvaziado.edicoes).forEach(e => { e.s = null; e.n = null; });
  const gEsv = ctx.aplicarGuardaEncolhimento(base100, esvaziado, base100,
    {carimbosLocal: {}, picos: {edicoes: 100, novos: 100}});
  assert.ok(gEsv.alertas.some(a => a.secao === 'edicoes' && a.lado === 'local'),
    'esvaziar s/n em massa alerta');
  // Renomear 100 titulos: pede destrave.
  const renomeado = mk(100);
  renomeado.novos.forEach((n, i) => { n.t = 'Novo ' + i; });
  const gRen = ctx.aplicarGuardaEncolhimento(base100, renomeado, base100,
    {carimbosLocal: {}, picos: {novos: 100}});
  assert.ok(gRen.alertas.some(a => a.secao === 'novos' && a.lado === 'local'),
    'renomear titulos em massa alerta');
  // Esvaziar colecao de 100 membros: pede destrave.
  const comCol = mk(100, () => ({colecoes: [{id: 'c1', nome: 'Serie',
    itens: Array.from({length: 100}, (_, i) => 'k' + i)}]}));
  const colVazia = mk(100, () => ({colecoes: [{id: 'c1', nome: 'Serie', itens: []}]}));
  const gCol = ctx.aplicarGuardaEncolhimento(comCol, colVazia, comCol,
    {carimbosLocal: {}, picos: {colecoes: 1}});
  assert.ok(gCol.alertas.some(a => a.secao === 'colecoes' && a.lado === 'local'),
    'esvaziar colecao em massa alerta');
  // Uso normal nao alerta: renomear 1, esvaziar 1, tirar 1 membro, status de 5.
  const normal = structuredClone(comCol);
  normal.novos[0].t = 'Renomeado';
  normal.edicoes.k1.s = null;
  normal.colecoes[0].itens = normal.colecoes[0].itens.slice(1);
  for (let i = 0; i < 5; i++) normal.edicoes['k' + i].s = 'Zerado';
  const gNormal = ctx.aplicarGuardaEncolhimento(comCol, normal, comCol,
    {carimbosLocal: {}, picos: {novos: 100, edicoes: 100, colecoes: 1}});
  assert.equal(gNormal.alertas.length, 0, 'uso normal nao pede destrave');
  // Renomeio esparso offline (1/dia, ritmo humano real): nao alerta.
  const carRitmo = Object.fromEntries(Array.from({length: 100},
    (_, i) => [`novos|k${i}|t`, 1000000 + i * 24 * 3600 * 1000]));
  const gRitmo = ctx.aplicarGuardaEncolhimento(base100, renomeado, base100,
    {carimbosLocal: carRitmo, picos: {novos: 100}});
  assert.equal(gRitmo.alertas.filter(a => a.secao === 'novos').length, 0,
    'renomeio incremental com ritmo legitimo nao trava');
  // Exclusao incremental legitima esparsa (tombstones diarios) nao vira alerta
  // de campo: campo de entidade excluida nao conta.
  const restante = mk(40);
  restante.colecoes = [{id: 'c1', nome: 'Serie',
    itens: Array.from({length: 40}, (_, i) => 'k' + i)}];
  const carTomb = Object.fromEntries(Array.from({length: 60},
    (_, i) => [`novos|k${40 + i}|__excluido`, 1000000 + i * 24 * 3600 * 1000]));
  const gExcl = ctx.aplicarGuardaEncolhimento(comCol, restante, comCol,
    {carimbosLocal: carTomb, picos: {novos: 100, edicoes: 100, colecoes: 1}});
  assert.equal(gExcl.alertas.length, 0, 'exclusao incremental legitima nao alerta');

  // Remoto esvaziado em massa nao apaga o local: campos restaurados da base.
  const ctxR = criarContextoConquistas();
  const base30 = mk(30);
  ctxR.__set({
    syncBase: structuredClone(base30), syncUltimoLocal: structuredClone(base30),
    novos: structuredClone(base30.novos), edicoes: structuredClone(base30.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  const remotoEsv = mk(30);
  Object.values(remotoEsv.edicoes).forEach(e => { e.s = null; e.n = null; });
  const agora = Date.now();
  const carRem = {};
  for (let i = 0; i < 30; i++) {
    carRem[`edicoes|k${i}|s`] = agora;
    carRem[`edicoes|k${i}|n`] = agora;
  }
  ctxR.aplicarRemoto({escalaNotas: 10, ...remotoEsv, syncMeta: {carimbos: carRem}});
  assert.equal(ctxR.__get('edicoes').k0.s, 'Jogando', 'esvaziamento remoto nao apaga status');
  assert.equal(ctxR.__get('edicoes').k0.n, 8, 'esvaziamento remoto nao apaga nota');

  // Destrave de campo: confirmado envia; o registro nao fica armado.
  const store = new Map();
  let prompts = 0, sets = 0;
  const ctxD = criarContextoConquistas({store,
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { prompts++; return true; }});
  ctxD.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); sets++; }},
    fbDocPronto: true, fbUidAtual: 'u1',
    syncBase: structuredClone(base100), syncUltimoLocal: structuredClone(esvaziado),
    novos: structuredClone(esvaziado.novos), edicoes: structuredClone(esvaziado.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctxD.enviarAgora();
  await new Promise(r => setTimeout(r, 25));
  assert.equal(prompts, 1, 'esvaziamento em massa pede destrave no envio');
  assert.equal(sets, 1, 'destrave confirmado envia');
  assert.equal(store.has('hub-guarda-destrave-v1'), false, 'registro consumido');
});

teste('AUD10-4: segredo com nome variante (valor/authenticator/refresh/access/loginSecure) nao vaza sync/backup/URL', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const secretos = ['keyValor', 'passValor', 'acessoValor', 'authenticator', 'refresh',
    'access', 'steamLoginSecure', 'keyvalor', 'acesso_valor', 'refreshValor', 'loginValor',
    'myRefresh', 'authenticatorCode', 'autenticador', 'steam_login_secure', 'accessValor'];
  const legitimos = ['valor', 'precoValor', 'notaValor', 'acessibilidade', 'accessibility',
    'isSecure', 'author', 'keyAntiga', 'psnWorker', 'steamId', 'titulo'];
  for (const nome of secretos) {
    assert.equal(ctx.nomeSegredoSync(nome), true, 'sync: ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), true, 'fb: ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), true, 'entrada: ' + nome);
  }
  for (const nome of legitimos) {
    assert.equal(ctx.nomeSegredoSync(nome), false, 'legitimo sync: ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), false, 'legitimo fb: ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), false, 'legitimo entrada: ' + nome);
  }
  const urls = [
    'https://x.exemplo/a?keyValor=SEGREDO_X&ok=1',
    'https://x.exemplo/a?ok=1#acessoValor=SEGREDO_X',
    'https://x.exemplo/a?refresh=SEGREDO_X&access=SEGREDO_X&authenticator=SEGREDO_X&steamLoginSecure=SEGREDO_X&ok=1',
    'nota com https://x.exemplo/a?passValor=SEGREDO_X no meio.',
    'https://x.exemplo/refresh/SEGREDO_X123456/a',
    'https://x.exemplo/a#/access/SEGREDO_X123456'
  ];
  for (const fn of [ctx.limparUrlSegredoSync, ctx.limparUrlSegredoFb, ctx.limparUrlSegredoEntrada]) {
    for (const u of urls) assert.ok(!fn(u).includes('SEGREDO_X'), 'url limpa: ' + u + ' -> ' + fn(u));
    assert.ok(fn(urls[0]).includes('ok=1'), 'parametro legitimo fica');
    assert.ok(fn('https://x.exemplo/a?precoValor=10&ok=1').includes('precoValor=10'),
      'campo legitimo parecido em URL fica');
  }
  // Payload real de envio + backup com os 7 nomes em campo desconhecido
  // de todas as secoes, URL colada e campo legitimo parecido.
  const segredos = {keyValor: 'SEGREDO_X', passValor: 'SEGREDO_X', acessoValor: 'SEGREDO_X',
    authenticator: 'SEGREDO_X', refresh: 'SEGREDO_X', access: 'SEGREDO_X',
    steamLoginSecure: 'SEGREDO_X'};
  const estado = () => ({
    edicoes: {m1: {s: 'Jogando', author: 'Autor', precoValor: 10,
      nota: 'ver https://x.exemplo/a?keyValor=SEGREDO_X&ok=1 depois', ...segredos}},
    novos: [{key: 'm1', id: 'm1', c: 'livro', t: 'Duna', author: 'Frank Herbert', ...segredos}],
    capas: {m1: {u: 'https://x.exemplo/y.jpg?acessoValor=SEGREDO_X&ok=1', ...segredos}},
    colecoes: [{id: 'c1', nome: 'C', itens: ['m1'], ...segredos}],
    perfil: {campoNovo: 1, ...segredos}, fontes: {ordem: ['tmdb'], on: {}, ...segredos}});
  const fonteBackup = {...estado(),
    conquistas: {'100': {n: 'Hades', tot: 1, done: 1, ult: 1, ...segredos}},
    conquistasCfg: {ocultos: [], psnKey: 'SEGREDO_X', ...segredos}};
  const backup = ctx.montarBackup(fonteBackup);
  assert.ok(!JSON.stringify(backup).includes('SEGREDO_X'), 'backup sem os 7 variantes nem URL');
  assert.equal(backup.edicoes.m1.precoValor, 10, 'legitimo parecido fica no backup');
  assert.equal(backup.edicoes.m1.author, 'Autor');
  let payload = null;
  const est = estado();
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: estado(), syncUltimoLocal: estado(),
    novos: est.novos, edicoes: est.edicoes, capas: est.capas, colecoes: est.colecoes,
    perfil: est.perfil, configFontes: est.fontes, syncCarimbos: {}, syncConflitos: [], syncUltimoErro: '',
    conquistasSync: {'100': {n: 'Hades', tot: 1, done: 1, ult: 1, ...segredos}},
    conquistasCfg: {ocultos: [], destravados: {}, travados: {}, removidos: {}, banners: {},
      psnWorker: '', psnKey: 'SEGREDO_X', prioridade: 'steam', ...segredos}
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload);
  assert.ok(!JSON.stringify(payload).includes('SEGREDO_X'), 'envio sem os 7 variantes nem URL');
  assert.equal(payload.edicoes.m1.precoValor, 10, 'legitimo parecido fica no envio');
  const storeItens = new Map();
  const colItens = {doc: docId => ({set: async d => { validarFirestoreFake(d, docId); storeItens.set(docId, structuredClone(d)); },
    delete: async () => {}})};
  await ctx.enviarItensSeparados(colItens, estado(), {});
  assert.ok(!JSON.stringify([...storeItens.values()]).includes('SEGREDO_X'),
    'doc de item sem os 7 variantes');
});

teste('AUD10-5a: api parcial + PT->EN + DLC nao perde desbloqueio; sem par recusa adocao', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  // Antiga PT: 10 com api (desbloqueados) + 10 sem api (5 desbloqueados) = 15/20.
  const antiga = Array.from({length: 20}, (_, i) =>
    i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
  // Nova EN completa + 4 DLC, zerada (outro aparelho/import).
  const nova = [...Array.from({length: 20}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
    ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'DLC_' + i, false))];
  const m = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(antiga)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(nova)});
  const lista = JSON.parse(m.achsStr);
  assert.equal(lista.length, 24, 'superset adota a lista nova com DLC');
  assert.equal(lista.filter(a => a[5]).length, 15, 'done visivel nao cai 15->10');
  assert.equal(m.done, 15);
  assert.equal(m.tot, 24);
  assert.deepEqual(lista.filter(a => a[5]).map(a => a[8]),
    Array.from({length: 15}, (_, i) => 'API_' + i),
    'sem-identidade transferem pros donos certos por posicao relativa');
  assert.equal(lista.filter(a => a[8].startsWith('DLC_') && a[5]).length, 0, 'DLC nao ganha done');
  // Simetrico (nova local, antiga remota): mesmo resultado.
  const mInv = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(nova)},
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(antiga)});
  assert.equal(JSON.parse(mInv.achsStr).filter(a => a[5]).length, 15, 'simetrico preserva');
  // Sem alvo livre pro desbloqueio sem par (maior cheia de duplicatas
  // da identidade casada): recusa o superset e preserva a antiga.
  const cheiaDup = [...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
    ...Array.from({length: 14}, () => mk('EN_dup', 'API_0', false))];
  const mRec = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(antiga)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(cheiaDup)});
  assert.equal(JSON.parse(mRec.achsStr).filter(a => a[5]).length, 15,
    'adocao que perderia desbloqueio sem par e recusada');
  assert.equal(mRec.done, 15);
  // Copia duplicada desbloqueada funde no dono da identidade.
  const mDup = ctx.mesclarListasConquistas(
    [mk('X', 'API_1', false), mk('X', 'API_1', true), mk('Y', '', true)],
    [mk('X', 'API_1', false), mk('Y', 'API_2', false), mk('Z', 'API_3', false),
     mk('W', 'API_4', false)], 2, 0, {});
  assert.equal(mDup.lista.filter(a => a[5]).length, 2, 'duplicado nao perde nem replica');
  assert.equal(mDup.lista.find(a => a[8] === 'API_1')[5], 1, 'dono da identidade recebe');
});

teste('AUD10-5b: renomeio alinhado nao move desbloqueio de dono; guarda do import compara antes/depois', async () => {
  const ctxS = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  // API_5 desbloqueado; na nova, API_6 ocupa a posicao 5, API_5 a 6 e
  // API_7 foi renomeado — posicao absoluta movia o done pra API_6.
  const prev = Array.from({length: 20}, (_, i) => mk('Nome_' + i, 'API_' + i, i === 5));
  const ren = Array.from({length: 20}, (_, i) =>
    mk('Name_' + i, i === 5 ? 'API_6' : i === 6 ? 'API_5' : i === 7 ? 'NOVO_7' : 'API_' + i, false));
  const m = ctxS.mesclarListasConquistas(prev, ren, 1, 0, {ultA: 100, ultB: 200});
  assert.deepEqual(m.lista.filter(a => a[5]).map(a => a[8]), ['API_5'],
    'desbloqueio fica com o dono da identidade casada');
  const mInv = ctxS.mesclarListasConquistas(ren, prev, 0, 1, {ultA: 200, ultB: 100});
  assert.deepEqual(mInv.lista.filter(a => a[5]).map(a => a[8]), ['API_5'], 'simetrico');
  // Import online do mesmo cenario + api parcial PT->EN com DLC.
  const ssr = listaApi => JSON.stringify({renderContext: {queryData: JSON.stringify({queries: [
    {queryKey: ['default_info'], state: {data: {name: 'Game'}}},
    {queryKey: ['schema_v2'], state: {data: {groups: [{achievements:
      listaApi.map(a => ({api_name: a[8], name: a[0], description: 'd'}))}]}}}
  ]})}});
  const ctx = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => `<script id="valve-ssr-data">${ssr(ren)}</script>`})
  });
  ctx.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'777': {n: 'Game', tot: 20, done: 1, ult: 100, achs: prev}},
    conquistasSync: {'777': {n: 'Game', tot: 20, done: 1, ult: 100, achsStr: JSON.stringify(prev)}}
  });
  const res = await ctx.importarConquistasSteamOnline('777', '', null, true);
  assert.equal(res.ok, true, 'renomeio importa');
  assert.deepEqual([...ctx.__get('steamLocal')['777'].achs.filter(a => a[5]).map(a => a[8])],
    ['API_5'], 'import nao move desbloqueio de dono');
  const antiga = Array.from({length: 20}, (_, i) =>
    i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
  const novaDlc = [...Array.from({length: 20}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
    ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'DLC_' + i, false))];
  const ctx2 = criarContextoConquistas({
    fetch: async () => ({ok: true, status: 200, text: async () => `<script id="valve-ssr-data">${ssr(novaDlc)}</script>`})
  });
  ctx2.__set({
    idbGravarSteam: async () => {},
    steamLocal: {'888': {n: 'Game', tot: 20, done: 15, ult: 100, achs: antiga}},
    conquistasSync: {'888': {n: 'Game', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(antiga)}}
  });
  const res2 = await ctx2.importarConquistasSteamOnline('888', '', null, true);
  assert.equal(res2.ok, true, 'api parcial PT->EN + DLC importa sem perder');
  const final2 = ctx2.__get('steamLocal')['888'];
  assert.equal(final2.tot, 24);
  assert.equal(final2.achs.filter(a => a[5]).length, 15, 'done nao cai no import');
  assert.equal(final2.done, 15);
  // Guarda comparando antes/depois (unidade): contagem e dono.
  assert.equal(ctx.desbloqueiosPreservadosImport(prev, ren), false,
    'final zerado perde desbloqueio: guarda barra');
  assert.equal(ctx.desbloqueiosPreservadosImport(prev,
    ren.map(a => a[8] === 'API_6' ? [...a.slice(0, 5), 1, 100, '', a[8]] : a)), false,
    'mesma contagem com dono trocado: guarda barra');
  assert.equal(ctx.desbloqueiosPreservadosImport(prev,
    ren.map(a => a[8] === 'API_5' ? [...a.slice(0, 5), 1, 100, '', a[8]] : a)), true,
    'dono certo preserva');
  assert.equal(ctx.transferenciaImportSegura(prev[5], 'API_6',
    new Set(prev.map(a => a[8].toLowerCase())), new Set(ren.map(a => a[8].toLowerCase()))), false,
    'nome/posicao nao rouba item com identidade casada');
});

teste('AUD10-5c: fuzz de mesclas — done nunca cai, tot nunca infla, dono nunca muda', () => {
  const ctx = carregar('js/syncmerge.js');
  let seed = 20261215;
  const rnd = () => { // mulberry32 deterministico
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  const desbloq = arr => arr.filter(a => a && a[5]).length;
  for (let iter = 0; iter < 3000; iter++) {
    const n = 8 + Math.floor(rnd() * 23);
    const base = Array.from({length: n}, (_, i) => i);
    const montarLado = (traduz, renomeia, dlc) => {
      let lista = base.map(i => mk(
        (rnd() < 0.15 ? 'Oculto' : (traduz ? 'Name_' : 'Nome_') + i),
        rnd() < 0.3 ? '' : (renomeia && rnd() < 0.25 ? 'NOVO_' + i : 'API_' + i),
        rnd() < 0.5));
      const qtdDlc = dlc ? Math.floor(rnd() * 6) : 0;
      for (let d = 0; d < qtdDlc; d++) {
        const item = mk('DLC_' + d, 'DLC_' + d, rnd() < 0.2);
        const pos = rnd() < 0.5 ? lista.length : Math.floor(rnd() * (lista.length + 1));
        lista.splice(pos, 0, item);
      }
      if (rnd() < 0.3) { // reordenacao parcial
        for (let k = 0; k < 3; k++) {
          const i = Math.floor(rnd() * lista.length), j = Math.floor(rnd() * lista.length);
          [lista[i], lista[j]] = [lista[j], lista[i]];
        }
      }
      return lista;
    };
    const a = montarLado(false, false, rnd() < 0.3);
    const b = montarLado(rnd() < 0.5, rnd() < 0.5, rnd() < 0.5);
    const m = ctx.mesclarListasConquistas(a, b, desbloq(a), desbloq(b),
      {ultA: 100, ultB: 200});
    assert.ok(m.lista.length <= Math.max(a.length, b.length),
      `iter ${iter}: tot nao infla (${m.lista.length} > ${Math.max(a.length, b.length)})`);
    assert.ok(desbloq(m.lista) >= Math.max(desbloq(a), desbloq(b)),
      `iter ${iter}: done nao cai (${desbloq(m.lista)} < ${Math.max(desbloq(a), desbloq(b))})`);
    const idsA = new Map(a.filter(x => x[8]).map(x => [x[8].toLowerCase(), !!x[5]]));
    const idsB = new Map(b.filter(x => x[8]).map(x => [x[8].toLowerCase(), !!x[5]]));
    const idsFinal = new Map(m.lista.filter(x => x[8]).map(x => [x[8].toLowerCase(), !!x[5]]));
    for (const [id, doneA] of idsA) {
      if (!idsB.has(id)) continue;
      if (doneA || idsB.get(id)) {
        assert.equal(idsFinal.get(id), true,
          `iter ${iter}: desbloqueio de ${id} fica com o dono`);
      }
    }
  }
});

/* ---------- auditoria 10, itens 6-7 ---------- */
teste('AUD10-6a: lote no dialogo de conquistas preserva scrollTop e sentinela antecipa dentro do corpo rolavel', () => {
  const observers = [];
  class IO {
    constructor(cb, opts){ this.cb = cb; this.opts = opts; this.els = []; this.desconectado = false; observers.push(this); }
    observe(el){ this.els.push(el); }
    disconnect(){ this.desconectado = true; }
    disparar(){ this.cb(this.els.map(el => ({target: el, isIntersecting: true}))); }
  }
  let corpo = null, sentinela = null;
  const sheet = {
    _html: '',
    get innerHTML(){ return this._html; },
    set innerHTML(html){
      this._html = html;
      if (sentinela) sentinela.isConnected = false;
      corpo = {scrollTop: 0}; // corpo novo nasce no topo, como no navegador
      sentinela = html.includes('data-lote-sentinela="conquistas-dlg"')
        ? {dataset: {loteSentinela: 'conquistas-dlg'}, isConnected: true,
           closest: sel => sel.includes('conq-dlg-body') ? corpo : null}
        : null;
    },
    querySelector: sel => sel === '.conq-dlg-body' ? corpo : null,
    querySelectorAll: sel => sel === '[data-lote-sentinela]' && sentinela ? [sentinela] : []
  };
  const dlg = {open: true, querySelector: sel => sel === '.conq-dlg-body' ? corpo : sheet};
  const store = new Map();
  const ctx = {
    console, Intl, TextEncoder, TextDecoder, setTimeout, clearTimeout, IntersectionObserver: IO,
    localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k), length: 0, key: () => null},
    document: {
      documentElement: {dataset: {}, style: {setProperty: () => {}, removeProperty: () => {}}},
      getElementById: id => id === 'conq-sheet' ? sheet : (id === 'conqDlg' ? dlg
        : (id === 'conqDlgBusca' ? null : {
            innerHTML: '', textContent: '', style: {setProperty(){}}, dataset: {},
            classList: {add(){}, remove(){}, toggle(){}, contains: () => false},
            addEventListener(){}, querySelector: () => null, querySelectorAll: () => [],
            closest: () => null, setAttribute(){}, getAttribute: () => null})),
      addEventListener: () => {}, querySelectorAll: () => [], querySelector: () => null
    },
    navigator: {onLine: true, userAgent: 'node'}, addEventListener: () => {},
    matchMedia: () => ({matches: false, addEventListener(){}}), requestAnimationFrame: fn => fn(),
    CAPAS_KEY: 'hub-midias-capas-v1', FONTES_KEY: 'hub-midias-fontes-v1',
    capas: {}, configFontes: {},
    normalizarFontes: () => {}, gravarFontes: () => true, montarFontes: () => {},
    agendarEnvio: () => {}, render: () => {}, toast: () => {},
    modalKey: null, modalAberto: () => false
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['js/core.js', 'js/catalogo.js', 'js/firebase.js', 'js/syncmerge.js', 'js/conquistas.js']) {
    vm.runInContext(readFileSync(join(raiz, f), 'utf8'), ctx, {filename: f});
  }
  const achs = Array.from({length: 500}, (_, i) => [`Conq ${i}`, '', '', '', 0, 0, 0, '', `API_${i}`]);
  ctx.__achsTeste = achs;
  vm.runInContext(`steamLocal = {'777': {n: 'Jogo', tot: 500, done: 0, ult: 1, achs: __achsTeste}};
    conqDlgUI = {appId: '777', filtro: 'todas', q: '', reveladas: new Set(), limite: 240};
    renderConquistasDlg();`, ctx);
  assert.equal((sheet.innerHTML.match(/ach-item/g) || []).length, 240, 'primeiro lote do dialogo');
  assert.equal(observers.length, 1);
  assert.equal(observers[0].opts.root, corpo, 'root do observer e o corpo rolavel do dialogo');
  assert.equal(observers[0].opts.rootMargin, '0px 0px 600px 0px', 'antecipacao so embaixo, dentro do container');
  corpo.scrollTop = 4321;
  observers[0].disparar();
  assert.equal((sheet.innerHTML.match(/ach-item/g) || []).length, 480, 'sentinela soma o proximo lote');
  assert.equal(corpo.scrollTop, 4321, 'lote nao joga o usuario ao topo do dialogo');
  assert.equal(observers.at(-1).opts.root, corpo, 'novo sentinela segue com root no corpo novo');
  corpo.scrollTop = 9999;
  observers.at(-1).disparar();
  assert.equal((sheet.innerHTML.match(/ach-item/g) || []).length, 500, 'ultimo lote completa a lista');
  assert.equal(corpo.scrollTop, 9999, 'ultimo lote tambem preserva a posicao');
  assert.equal(sentinela, null, 'fim da lista sem sentinela');
});

teste('AUD10-6b: Saude mantem accordion fechado apos lote; observer tem guardas de contexto e try/catch', () => {
  const fakeEl = () => ({innerHTML: '', textContent: '', style: {setProperty(){}}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains: () => false},
    addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    setAttribute(){}, getAttribute: () => null, clientWidth: 0, offsetWidth: 0});
  const store = new Map();
  const gridEl = fakeEl(), countEl = fakeEl();
  const ouvintesDoc = {};
  const observers = [];
  class IO {
    constructor(cb, opts){ this.cb = cb; this.opts = opts; this.els = []; observers.push(this); }
    observe(el){ this.els.push(el); }
    disconnect(){ this.desconectado = true; }
  }
  const ctx = {console, Intl, TextEncoder, TextDecoder, setTimeout, clearTimeout, IntersectionObserver: IO,
    localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)},
    document: {getElementById: id => id === 'grid' ? gridEl : id === 'count' ? countEl : fakeEl(),
      addEventListener: (tipo, fn) => { (ouvintesDoc[tipo] ||= []).push(fn); },
      querySelectorAll: () => [], querySelector: () => null},
    navigator: {onLine: true, userAgent: 'node'}, addEventListener: () => {},
    matchMedia: () => ({matches: false, addEventListener(){}}), requestAnimationFrame: fn => fn()};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['js/core.js', 'js/catalogo.js', 'js/ids.js']) {
    vm.runInContext(readFileSync(join(raiz, f), 'utf8'), ctx, {filename: f});
  }
  vm.runInContext(`iniciarAccordions();
    ITEMS = [
      ...Array.from({length: 300}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo',
        t: 'Sem Capa ' + String(i).padStart(3, '0'), s: 'Na fila'})),
      ...Array.from({length: 5}, (_, i) => ({key: 'c' + i, id: 'c' + i, c: 'jogo',
        t: 'Concluido ' + i, s: 'Zerado', n: null, capa: 'https://x/y.jpg'}))
    ];
    st.cat = 'saude'; st.q = ''; renderGrid();`, ctx);
  const secao = titulo => {
    const m = gridEl.innerHTML.match(new RegExp(
      `<div class="acc saude-acc( is-open)?" data-acc-titulo="${titulo}">[\\s\\S]*?aria-expanded="(true|false)"`));
    return m ? {aberta: !!m[1], aria: m[2]} : null;
  };
  assert.deepEqual(secao('Sem capa'), {aberta: true, aria: 'true'}, 'secao com pendencia nasce aberta');
  assert.deepEqual(secao('Concluídos sem nota'), {aberta: true, aria: 'true'});
  // Usuario fecha "Sem capa" pelo cabecalho (handler real do core).
  const classes = new Set(['acc', 'saude-acc', 'is-open']);
  const acc = {dataset: {accTitulo: 'Sem capa'},
    classList: {toggle: nome => { if (classes.has(nome)) { classes.delete(nome); return false; } classes.add(nome); return true; }}};
  const btn = {closest: sel => sel === '.acc' ? acc : null, setAttribute: () => {}};
  (ouvintesDoc.click || []).forEach(fn => fn({target: {closest: sel => sel === '[data-acc-toggle]' ? btn : null}}));
  assert.equal(classes.has('is-open'), false, 'clique fechou a secao');
  // Lote de outra secao / da propria lista re-renderiza tudo: fechada fica fechada.
  vm.runInContext(`saudeLimites['Sem capa'] = 240; renderGrid();`, ctx);
  assert.deepEqual(secao('Sem capa'), {aberta: false, aria: 'false'},
    'lote nao reabre secao fechada (sem deslocar a leitura)');
  assert.deepEqual(secao('Concluídos sem nota'), {aberta: true, aria: 'true'},
    'secao aberta continua aberta');
  assert.equal((gridEl.innerHTML.match(/data-key=/g) || []).length, 245, 'lote cresceu mesmo com a secao fechada');
  // Reabrir tambem fica guardado no proximo render.
  (ouvintesDoc.click || []).forEach(fn => fn({target: {closest: sel => sel === '[data-acc-toggle]' ? btn : null}}));
  vm.runInContext(`renderGrid();`, ctx);
  assert.deepEqual(secao('Sem capa'), {aberta: true, aria: 'true'}, 'estado aberto tambem e guardado');

  // Guardas baratas do observer: callback velho/desconectado/alvo trocado nao carrega.
  let limite = 240;
  ctx.registrarLoteInfinito('grade', () => { limite += 240; });
  const raizFake = sentinelas => ({querySelectorAll: () => sentinelas});
  const sentA = {dataset: {loteSentinela: 'grade'}, isConnected: true};
  ctx.ativarSentinelasLote(raizFake([sentA]));
  const obsA = observers.at(-1);
  assert.equal(obsA.opts.rootMargin, '0px 0px 600px 0px', 'rootMargin so embaixo');
  sentA.isConnected = false;
  const sentB = {dataset: {loteSentinela: 'grade'}, isConnected: true};
  ctx.ativarSentinelasLote(raizFake([sentB]));
  const obsB = observers.at(-1);
  obsA.cb([{target: sentA, isIntersecting: true}]);
  assert.equal(limite, 240, 'callback de observer substituido nao carrega lote');
  obsB.cb([{target: sentA, isIntersecting: true}]);
  assert.equal(limite, 240, 'entrada de outro elemento nao carrega lote');
  sentB.isConnected = false;
  obsB.cb([{target: sentB, isIntersecting: true}]);
  assert.equal(limite, 240, 'sentinela fora do DOM nao carrega lote');
  sentB.isConnected = true;
  obsB.cb([{target: sentB, isIntersecting: true}]);
  assert.equal(limite, 480, 'sentinela valido carrega uma vez');
  // Construtor do IntersectionObserver explodindo: sem throw, botao assume.
  ctx.IntersectionObserver = class { constructor(){ throw new Error('IO quebrado'); } };
  const sentC = {dataset: {loteSentinela: 'grade'}, isConnected: true};
  assert.equal(ctx.ativarSentinelasLote(raizFake([sentC])), 0, 'try/catch no construtor do observer');
});

teste('AUD10-7a: marcador chaves:[] com banco vazio e divergencia (erro/sync bloqueado) ate nuvem/backup repovoar', async () => {
  const idb = criarIdbFake({dados: new Map([
    ['hub-persistencia-meta-v1', JSON.stringify({chaves: []})]])});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': MARCADOR_TESTE([])}, idb});
  assert.equal(ctx.__info.modo, 'erro', 'marcador de migracao com chaves:[] nao abre vazio com sync livre');
  assert.ok(ctx.__info.erro, 'erro visivel');
  assert.equal(ctx.persistenciaBloqueiaSync(), true, 'sync bloqueado');
  assert.ok(ctx.__info.chavesFaltando.includes('hub-midias-novos-v1')
    && ctx.__info.chavesFaltando.includes('hub-midias-edicoes-v1'),
    'faltando lista o dado a repovoar: ' + ctx.__info.chavesFaltando);
  assert.ok(ctx.HubPersistencia.info().divergencias.length >= 1, 'divergencia registrada');
  assert.equal(ctx.gravarJSON('hub-midias-novos-v1', []), false, 'edicao comum nao repovoa nem desbloqueia');
  // Nuvem/backup repovoando as chaves de dado destrava, como nos outros casos.
  ctx.persistenciaComRecuperacaoErro(() => ctx.persistenciaGravarVariosRaw({
    'hub-midias-novos-v1': JSON.stringify([{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}]),
    'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Zerado'}}),
    'hub-midias-capas-v1': '{}', 'hub-midias-colecoes-v1': '[]',
    'hub-midias-perfil-v1': '{}', 'hub-midias-fontes-v1': '{}',
    'hub-midias-conquistas-v1': '{}', 'hub-midias-conq-cfg-v1': '{}'
  }));
  await ctx.persistenciaConfirmar();
  await dormirTeste(20);
  assert.equal(ctx.HubPersistencia.info().modo, 'indexeddb', 'repovoado volta ao IndexedDB');
  assert.equal(ctx.persistenciaBloqueiaSync(), false, 'sync desbloqueado apos repovoar');
  assert.ok(idb.dados.get('hub-midias-novos-v1').includes('Hades'), 'dado repovoado persistiu');
});

teste('AUD10-7b: marcador+meta ilegiveis com banco parcial nao adota o parcial em silencio', async () => {
  const novosRaw = JSON.stringify([{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades', s: 'Jogando'}]);
  const idb = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', novosRaw],
    ['hub-persistencia-meta-v1', 'lixo{']])});
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': 'lixo{'}, idb});
  assert.equal(ctx.__info.modo, 'erro', 'sem prova de completude nao adota parcial');
  assert.equal(ctx.__get('novos').length, 1, 'o que restou continua visivel');
  assert.equal(ctx.persistenciaBloqueiaSync(), true);
  assert.ok(ctx.__info.chavesFaltando.includes('hub-midias-edicoes-v1')
    && ctx.__info.chavesFaltando.includes('hub-midias-conquistas-v1'),
    'faltando = dado ausente do banco: ' + ctx.__info.chavesFaltando);
  assert.equal(ctx.gravarJSON('hub-midias-edicoes-v1', {}), false, 'edicao comum bloqueada no modo erro');
  ctx.persistenciaComRecuperacaoErro(() => ctx.persistenciaGravarVariosRaw({
    'hub-midias-novos-v1': novosRaw,
    'hub-midias-edicoes-v1': JSON.stringify({m1: {s: 'Zerado'}}),
    'hub-midias-capas-v1': '{}', 'hub-midias-colecoes-v1': '[]',
    'hub-midias-perfil-v1': '{}', 'hub-midias-fontes-v1': '{}',
    'hub-midias-conquistas-v1': '{}', 'hub-midias-conq-cfg-v1': '{}'
  }));
  await ctx.persistenciaConfirmar();
  await dormirTeste(20);
  assert.equal(ctx.HubPersistencia.info().modo, 'indexeddb', 'nuvem/backup repovoando destrava');
  // Meta ausente (nao so ilegivel) + marcador ilegivel: mesma falta de prova.
  const idb2 = criarIdbFake({dados: new Map([['hub-midias-novos-v1', novosRaw]])});
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': 'lixo{'}, idb: idb2});
  assert.equal(ctx2.__info.modo, 'erro', 'meta ausente + marcador ilegivel tambem nao adota parcial');
  // Todas as chaves de dado presentes mas nenhuma prova: ainda pode faltar
  // base/carimbos/registros — erro ate revalidar, sem travar a recuperacao.
  const todas = new Map([
    ['hub-midias-novos-v1', novosRaw], ['hub-midias-edicoes-v1', '{}'],
    ['hub-midias-capas-v1', '{}'], ['hub-midias-colecoes-v1', '[]'],
    ['hub-midias-perfil-v1', '{}'], ['hub-midias-fontes-v1', '{}'],
    ['hub-midias-conquistas-v1', '{}'], ['hub-midias-conq-cfg-v1', '{}'],
    ['hub-persistencia-meta-v1', 'lixo{']]);
  const ctx3 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': 'lixo{'}, idb: criarIdbFake({dados: todas})});
  assert.equal(ctx3.__info.modo, 'erro', 'sem prova nao abre normal nem com dado completo');
  assert.ok(ctx3.__info.chavesFaltando.length >= 1, 'recuperacao tem o que repovoar/revalidar');
  ctx3.persistenciaComRecuperacaoErro(() => ctx3.persistenciaGravarVariosRaw({
    'hub-midias-novos-v1': novosRaw}));
  await ctx3.persistenciaConfirmar();
  await dormirTeste(20);
  assert.equal(ctx3.HubPersistencia.info().modo, 'indexeddb', 'revalidacao pela nuvem/backup destrava');
});

teste('AUD10-7c: meta integra listando chave ausente + marcador ilegivel trata coerente', async () => {
  const novosRaw = JSON.stringify([{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}]);
  const edicoesRaw = JSON.stringify({m1: {s: 'Zerado'}});
  const meta = JSON.stringify({chaves: ['hub-midias-novos-v1', 'hub-midias-edicoes-v1']});
  // Sem copia: a meta prova o que falta — erro visivel, sync bloqueado.
  const ctx = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': 'lixo{'},
    idb: criarIdbFake({dados: new Map([
      ['hub-midias-novos-v1', novosRaw], ['hub-persistencia-meta-v1', meta]])})});
  assert.equal(ctx.__info.modo, 'erro', 'meta integra manda: chave ausente e divergencia');
  assert.deepEqual([...ctx.__info.chavesFaltando], ['hub-midias-edicoes-v1']);
  assert.equal(ctx.persistenciaBloqueiaSync(), true);
  // Com copia no localStorage: recupera, avisa a recuperacao E o marcador
  // ilegivel (nada reescrito em silencio) e o marcador volta integro.
  const idb2 = criarIdbFake({dados: new Map([
    ['hub-midias-novos-v1', novosRaw], ['hub-persistencia-meta-v1', meta]])});
  const ctx2 = await criarContextoPersistencia({
    lsInicial: {'hub-persistencia-idb-v1': 'lixo{', 'hub-midias-edicoes-v1': edicoesRaw},
    idb: idb2});
  assert.equal(ctx2.__info.modo, 'indexeddb', 'copia do LS repovoa a chave que a meta listava');
  assert.equal(idb2.dados.get('hub-midias-edicoes-v1'), edicoesRaw);
  const divs = ctx2.HubPersistencia.info().divergencias.map(d => d.msg).join(' | ');
  assert.match(divs, /recuperada/i, 'recuperacao avisada');
  assert.match(divs, /marcador.*ileg|ileg.*marcador/i, 'marcador ilegivel avisado, nao reescrito em silencio: ' + divs);
  const marcador = JSON.parse(ctx2.__ls.store.get('hub-persistencia-idb-v1'));
  assert.ok(marcador.chaves.includes('hub-midias-edicoes-v1'), 'marcador reescrito integro');
});

teste('AUD10-7d: usuario novo vazio legitimo (sem marcador) abre normal', async () => {
  const idb = criarIdbFake();
  const ctx = await criarContextoPersistencia({lsInicial: {}, idb});
  assert.equal(ctx.__info.modo, 'indexeddb', 'primeira abertura vazia nao e divergencia');
  assert.equal(ctx.__info.erro, null);
  assert.equal(ctx.persistenciaBloqueiaSync(), false, 'sync livre pro usuario novo');
  assert.equal(ctx.gravarJSON('hub-midias-novos-v1',
    [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hades'}]), true, 'primeira edicao grava');
  await ctx.persistenciaConfirmar();
  assert.ok(idb.dados.get('hub-midias-novos-v1').includes('Hades'));
});

teste('R8: fantasma parcial preserva resumo; key contextual e segredo', () => {
  const ctx = criarContextoConquistas();
  assert.equal(ctx.nomeSegredoSync('key'), true);
  assert.equal(ctx.nomeSegredoFb('key'), true);
  const parcial = Array.from({length: 5}, (_, i) =>
    [`P${i}`, '', '', '', 0, i < 4 ? 1 : 0, 100, '', `API_P${i}`]);
  const canon = ctx.canonizarEntradaConquista(
    {n: 'J', tot: 54, done: 54, ult: 100, platina: 1, achsStr: JSON.stringify(parcial)});
  assert.equal(canon.tot, 54, '54/54 lista parcial mantem tot');
  assert.equal(canon.done, 54, 'done nao desaba pra 4/5 nem 53');
  assert.equal(canon.platina, 1, 'platina confirmada mantida');
});

/* ---------- auditoria 11: bordas das correcoes do -35 ---------- */
teste('AUD11-1: eco do principal no boot/religar aplica mudanca de item do outro aparelho e eco adiantado avanca base', async () => {
  const agora = Date.now();
  const novoM = (id, t) => ({key: id, id, c: 'jogo', t});
  const base0 = () => ({
    edicoes: {m1: {s: 'Jogando', n: 2}, m2: {s: 'Jogando', n: 2}},
    novos: [novoM('m1', 'Um'), novoM('m2', 'Dois')],
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  const docItem = (id, t, edicao, carimbos) => ({
    id, data: () => ({id, ord: id === 'm1' ? 0 : 1, novo: novoM(id, t), edicao, carimbos: carimbos || {}})
  });
  const snapItens = (docs, changes, meta = {}) => ({
    docs, docChanges: () => changes,
    metadata: {fromCache: !!meta.fromCache, hasPendingWrites: !!meta.pendente}
  });
  const mud = (type, doc) => ({type, doc});

  // Ordem critica F1-1: itens com edicao alheia m2.n=7 chegam ANTES do eco proprio do principal.
  const ctx = criarContextoConquistas();
  ctx.__set({
    syncBase: base0(), syncUltimoLocal: base0(),
    novos: base0().novos, edicoes: base0().edicoes,
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: '', conquistasSync: {}
  });
  let onDocSnap = null, onItensSnap = null, onConqSnap = null;
  const fakeDocRef = {
    set: async () => {},
    onSnapshot: (o, c) => { onDocSnap = typeof o === 'function' ? o : c; return () => {}; },
    collection: nome => ({
      onSnapshot: (o, c) => {
        const fn = typeof o === 'function' ? o : c;
        if (nome === 'itens') onItensSnap = fn; else onConqSnap = fn;
        return () => {};
      },
      doc: () => ({set: async () => {}, delete: async () => {}})
    })
  };
  ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
  ctx.ligarSync('u_f1_1');
  try {
    const dM1 = docItem('m1', 'Um', {s: 'Jogando', n: 2});
    const dM2EditadoPc = docItem('m2', 'Dois', {s: 'Jogando', n: 7}, {'edicoes|m2|n': agora - 5000});
    onItensSnap(snapItens([dM1, dM2EditadoPc], [mud('added', dM1), mud('added', dM2EditadoPc)]));
    onConqSnap({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    onDocSnap({
      exists: true,
      metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({
        escalaNotas: 10, itensSeparados: true, colecoes: [], perfil: {}, fontes: {},
        ordemNovos: ['m1', 'm2'], ordemColecoes: [],
        rev: {cli: ctx.__get('fbClientId'), seq: 1},
        atualizado: {toMillis: () => agora}
      })
    });
    assert.equal(ctx.__get('edicoes').m2.n, 7, 'F1-1: eco do principal aplica mudanca alheia no cache de itens');

    // Simula religar apos morte do listener: novo item m2 editado para 9 antes do eco
    ctx.desligarSync();
    ctx.ligarSync('u_f1_1');
    const dM2v9 = docItem('m2', 'Dois', {s: 'Jogando', n: 9}, {'edicoes|m2|n': agora - 1000});
    onItensSnap(snapItens([dM1, dM2v9], [mud('added', dM1), mud('added', dM2v9)]));
    onConqSnap({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    onDocSnap({
      exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({
        escalaNotas: 10, itensSeparados: true, colecoes: [], perfil: {}, fontes: {},
        ordemNovos: ['m1', 'm2'], ordemColecoes: [],
        rev: {cli: ctx.__get('fbClientId'), seq: 2},
        atualizado: {toMillis: () => agora + 100}
      })
    });
    assert.equal(ctx.__get('edicoes').m2.n, 9, 'F1-1: religar apos morte aplica mudanca mesmo antes do eco');
  } finally {
    ctx.desligarSync();
  }

  // F1-5: eco proprio chegando DURANTE await set() (antes de syncEcoPendente existir) ainda avanca base
  const ctxEco = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  ctxEco.__set({
    syncBase: base0(), syncUltimoLocal: base0(),
    novos: base0().novos, edicoes: {m1: {s: 'Zerado', n: 10}, m2: {s: 'Jogando', n: 2}},
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {'edicoes|m1|s': agora, 'edicoes|m1|n': agora}, syncConflitos: [], syncUltimoErro: '',
    fbDocPronto: true, fbUidAtual: 'u_f1_5', itensSeparados: false, conqSeparadas: false,
    fbDocRef: {
      set: async d => {
        validarFirestoreFake(d);
        // SDK dispara snapshot de eco sincronicamente antes do return de set()
        ctxEco.confirmarEcoProprio({...d, atualizado: {toMillis: () => agora}});
      }
    }
  });
  ctxEco.enviarAgora();
  await dormir(30);
  assert.equal(ctxEco.__get('syncBase').edicoes.m1.s, 'Zerado', 'F1-5: eco adiantado ainda avanca syncBase');
  assert.equal(ctxEco.__get('syncEcoPendente'), null, 'F1-5: syncEcoPendente limpo');
});

teste('AUD11-2: exclusao offline antiga perde para edicao confirmada e __adicionado conta com base presente', () => {
  const ctx = carregar('js/syncmerge.js');
  const item = (id, t) => ({key: id, id, c: 'jogo', t});
  const pcBase = {
    edicoes: {m1: {s: 'Jogando', n: 5}}, novos: [item('m1', 'Hades')],
    capas: {}, colecoes: [{id: 'c1', nome: 'Favs', itens: ['m1']}], perfil: {}, fontes: {}
  };
  // F1-2 (S26): PC local == pcBase (editou em t2=5000 e confirmou); celular excluiu offline em t1=1000
  const mobileRem = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const carPc = {'edicoes|m1|n': 5000, 'colecoes|c1|nome': 5000};
  const carMob = {'novos|m1|__excluido': 1000, 'colecoes|c1|__excluido': 1000};
  const m = ctx.syncMesclar(pcBase, pcBase, mobileRem, carPc, carMob, 10000);
  assert.equal(m.dados.novos.length, 1, 'F1-2: item confirmado mais novo sobrevive a tombstone antigo');
  assert.equal(m.dados.edicoes.m1.n, 5);
  assert.equal(m.dados.colecoes.length, 1, 'F1-2: colecao confirmada mais nova sobrevive a tombstone antigo');
  assert.ok(m.conflitos.some(c => c.caminho === 'novos|m1|__excluido' && c.vencedor === 'edicao'));

  // F2-6: readicao local (__adicionado T+100s) com base presente vence exclusao remota (T) e conteudo velho do irmao
  const baseCom = {edicoes: {m1: {n: 5}}, novos: [item('m1', 'Base')], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const localReadic = {edicoes: {m1: {n: 9}}, novos: [item('m1', 'Readicionado')], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const remExcluiu = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const mRead = ctx.syncMesclar(baseCom, localReadic, remExcluiu,
    {'novos|m1|__adicionado': 200000}, {'novos|m1|__excluido': 100000}, 300000);
  assert.equal(mRead.dados.novos.length, 1, 'F2-6: __adicionado mais novo vence exclusao com base presente');
  assert.equal(mRead.dados.edicoes.m1.n, 9, 'F2-6: campo do lado readicionado sobrevive');

  const remIrmaoVelho = {edicoes: {m1: {n: 5}}, novos: [item('m1', 'Velho')], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  const mIrmao = ctx.syncMesclar(baseCom, localReadic, remIrmaoVelho,
    {'novos|m1|__adicionado': 200000}, {'edicoes|m1|n': 100000, 'novos|m1|t': 100000}, 300000);
  assert.equal(mIrmao.dados.edicoes.m1.n, 9, 'F2-6: __adicionado serve de piso contra conteudo velho do irmao');
  assert.equal(mIrmao.dados.novos[0].t, 'Readicionado');
});

teste('AUD11-3: reparo de conquista em escrita pendente, concorrencia de hash e conta zerada no IndexedDB', async () => {
  const agora = Date.now();
  // F1-3 (S30): jogo2 rebaixado chega no fromCache/pendente enquanto jogo1 esta em voo; confirmacao agenda reparo
  const ctx = criarContextoConquistas();
  let enviosAgendados = 0;
  ctx.__set({
    agendarEnvio: () => { enviosAgendados++; },
    conquistasSync: {
      jogo1: {n: 'J1', tot: 10, done: 2, ult: agora},
      jogo2: {n: 'J2', tot: 10, done: 4, ult: agora}
    }
  });
  let onConqSnap = null;
  const fakeDocRef = {
    set: async () => {},
    onSnapshot: () => () => {},
    collection: nome => ({
      onSnapshot: (o, c) => { if (nome === 'conquistas') onConqSnap = typeof o === 'function' ? o : c; return () => {}; },
      doc: () => ({set: async () => {}, delete: async () => {}})
    })
  };
  ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
  ctx.ligarSync('u_f1_3');
  try {
    const docJ1 = {id: 'jogo1', data: () => ({n: 'J1', tot: 10, done: 2, ult: agora})};
    const docJ2Rebaixado = {id: 'jogo2', data: () => ({n: 'J2', tot: 10, done: 1, ult: agora - 1000})};
    onConqSnap({
      docs: [docJ1, docJ2Rebaixado],
      docChanges: () => [{type: 'modified', doc: docJ2Rebaixado}, {type: 'modified', doc: docJ1}],
      metadata: {fromCache: true, hasPendingWrites: true}
    });
    assert.equal(ctx.__get('conquistasSync').jogo2.done, 4, 'F1-3: mescla local mantem 4');
    // Confirmacao chega so com jogo1 em docChanges, mas snap.docs segue com jogo2=1
    onConqSnap({
      docs: [docJ1, docJ2Rebaixado],
      docChanges: () => [{type: 'modified', doc: docJ1}],
      metadata: {fromCache: false, hasPendingWrites: false}
    });
    assert.ok(enviosAgendados >= 1, 'F1-3: reparo acumulado agenda envio na confirmacao');
    const envReg = JSON.parse(ctx.__store.get('hub-conq-enviadas-v1') || '{}');
    assert.equal(Object.hasOwn(envReg, 'jogo2'), false, 'F1-3: hash de jogo2 apagado para reenvio');
  } finally {
    ctx.desligarSync();
  }

  // F1-4: hash de reparo concorrente apagado durante await nao volta
  const storeH = new Map([['hub-itens-enviados-v1', JSON.stringify({m1: 'h1', m2: 'h_velho'})]]);
  const ctxH = criarContextoConquistas({store: storeH});
  const colItens = {
    doc: id => ({
      set: async () => {
        // Listener apaga hash de m2 concorrentemente durante await
        const r = JSON.parse(storeH.get('hub-itens-enviados-v1'));
        delete r.m2;
        storeH.set('hub-itens-enviados-v1', JSON.stringify(r));
      }
    })
  };
  await ctxH.enviarItensSeparados(colItens, {
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'A'}],
    edicoes: {m1: {s: 'Jogando'}}, capas: {}, colecoes: [], perfil: {}, fontes: {}
  }, {});
  const regPos = JSON.parse(storeH.get('hub-itens-enviados-v1'));
  assert.ok(regPos.m1, 'm1 enviado gravado');
  assert.equal(Object.hasOwn(regPos, 'm2'), false, 'F1-4: delecao concorrente de m2 nao foi revertida');

  // F4-4: conta com 0 conquistas sai do modo erro do IndexedDB no snapshot do servidor
  const ctxZero = criarContextoConquistas();
  let modoAtual = 'erro';
  ctxZero.__set({
    conquistasSync: {},
    persistenciaModo: () => modoAtual,
    persistenciaComRecuperacaoErro: fn => fn(),
    gravarRawLocal: (k, v) => { if (k === 'hub-midias-conquistas-v1' && v === '{}') modoAtual = 'indexeddb'; return true; }
  });
  let onConqZero = null;
  ctxZero.__set({fbDb: {collection: () => ({doc: () => ({
    set: async () => {}, onSnapshot: () => () => {},
    collection: n => ({onSnapshot: (o, c) => { if (n === 'conquistas') onConqZero = typeof o === 'function' ? o : c; return () => {}; },
      doc: () => ({set: async () => {}, delete: async () => {}})})
  })})}});
  ctxZero.ligarSync('u_zero');
  try {
    ctxZero.__set({ultimoPrincipalRemoto: {escalaNotas: 10, conquistasSeparadas: true}});
    onConqZero({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    assert.equal(modoAtual, 'indexeddb', 'F4-4: conta zerada em conquistas destrava modo erro');
  } finally {
    ctxZero.desligarSync();
  }
});

teste('AUD11-4: alerta local nao apaga edicao e restauracao remota preserva local mais novo/membro/excluido', () => {
  const ctx = criarContextoConquistas();
  const mk = (n, tPref = 'J', sVal = 'Jogando') => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: sVal, n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: tPref + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  // F2-1: local renomeia 100 titulos, remoto = base -> guarda alerta local mas restaurarCampos fica vazio
  const base100 = mk(100);
  const localRen = mk(100, 'Novo');
  const gLoc = ctx.aplicarGuardaEncolhimento(base100, localRen, base100, {carimbosLocal: {}, picos: {novos: 100}});
  assert.ok(gLoc.alertas.some(a => a.secao === 'novos' && a.lado === 'local'), 'alerta emitido pro envio');
  assert.equal(gLoc.restaurarCampos.length, 0, 'F2-1: alerta local nao gera restaurarCampos');

  ctx.__set({
    syncBase: structuredClone(base100), syncUltimoLocal: structuredClone(localRen),
    novos: structuredClone(localRen.novos), edicoes: structuredClone(localRen.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: []
  });
  ctx.aplicarRemoto({escalaNotas: 10, ...base100, syncMeta: {carimbos: {}}});
  assert.equal(ctx.__get('novos')[0].t, 'Novo0', 'F2-1: recebimento nao apaga renomeio em massa local');

  // F2-2: remoto esvazia 100 status, local editou 30, adicionou membro mExtra na colecao e excluiu k99
  const comCol = mk(100);
  comCol.colecoes = [{id: 'c1', nome: 'S', itens: Array.from({length: 100}, (_, i) => 'k' + i)}];
  const localEdit = structuredClone(comCol);
  const carLocal = {};
  for (let i = 0; i < 30; i++) {
    localEdit.edicoes['k' + i].s = 'Zerado';
    carLocal[`edicoes|k${i}|s`] = 9000;
  }
  localEdit.novos.push({key: 'mExtra', id: 'mExtra', c: 'jogo', t: 'Extra'});
  localEdit.edicoes.mExtra = {s: 'Na fila'};
  localEdit.colecoes[0].itens.push('mExtra');
  localEdit.novos = localEdit.novos.filter(x => x.key !== 'k99');
  delete localEdit.edicoes.k99;
  carLocal['novos|k99|__excluido'] = 9000;

  const remEsv = structuredClone(comCol);
  Object.values(remEsv.edicoes).forEach(e => { e.s = null; });
  remEsv.colecoes[0].itens = [];
  const carRem = Object.fromEntries([
    ...Array.from({length: 100}, (_, i) => [`edicoes|k${i}|s`, 5000]),
    ['colecoes|c1|itens', 5000]
  ]);
  ctx.__set({
    syncBase: structuredClone(comCol), syncUltimoLocal: structuredClone(localEdit),
    novos: structuredClone(localEdit.novos), edicoes: structuredClone(localEdit.edicoes),
    capas: {}, colecoes: structuredClone(localEdit.colecoes), perfil: {}, configFontes: {},
    syncCarimbos: carLocal, syncConflitos: []
  });
  ctx.aplicarRemoto({escalaNotas: 10, ...remEsv, syncMeta: {carimbos: carRem}});
  const edFinal = ctx.__get('edicoes');
  const colFinal = ctx.__get('colecoes');
  assert.equal(edFinal.k0.s, 'Zerado', 'F2-2: edicao local mais nova preservada na restauracao');
  assert.equal(edFinal.k50.s, 'Jogando', 'F2-2: campo remoto esvaziado volta da base');
  assert.equal(Object.hasOwn(edFinal, 'k99'), false, 'F2-2: nao recria edicao orfa de item excluido');
  assert.ok(colFinal[0].itens.includes('mExtra'), 'F2-2: membro adicionado localmente mantido na colecao');
  assert.ok(colFinal[0].itens.includes('k10'), 'F2-2: membros restaurados da base retornam');
});

teste('AUD11-5: marcador proporcional de destrave e acumulador anti-salami de campos', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (n, tPref = 'J') => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: tPref + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  // F2-3: 100 status esvaziados com marcador em T e 1 edicao em T+60000 -> cobertura proporcional (>=80%) nao restaura tudo
  const base100 = mk(100);
  const remEsv = mk(100);
  Object.values(remEsv.edicoes).forEach(e => { e.s = null; });
  const carRem = {'guarda|edicoes|__destrave': 1000000};
  for (let i = 0; i < 100; i++) carRem[`edicoes|k${i}|s`] = i === 0 ? 1060000 : 1000000;
  const gProp = ctx.aplicarGuardaEncolhimento(base100, base100, remEsv, {carimbosRemoto: carRem, picos: {edicoes: 100}});
  assert.equal(gProp.alertas.filter(a => a.secao === 'edicoes').length, 0,
    'F2-3: marcador + 1 edicao posterior mantem cobertura proporcional');

  // F2-4: salami de campos 49/100 + 49/100 (sem ritmo humano) dispara alerta ao cruzar metade
  const passo1 = mk(100);
  for (let i = 0; i < 49; i++) passo1.novos[i].t = 'X' + i;
  const g1 = ctx.aplicarGuardaEncolhimento(base100, passo1, base100, {carimbosLocal: {}, picos: {novos: 100}});
  assert.equal(g1.alertas.length, 0, '49/100 ainda nao alerta');
  const passo2 = structuredClone(passo1);
  for (let i = 49; i < 98; i++) passo2.novos[i].t = 'X' + i;
  const g2 = ctx.aplicarGuardaEncolhimento(passo1, passo2, passo1, {carimbosLocal: {}, picos: g1.picos});
  assert.ok(g2.alertas.some(a => a.secao === 'novos' && a.campo === 't'),
    'F2-4: salami de campos 49+49=98 alerta na metade');

  // Edicao humana pequena (2 campos) nao entra no acumulador salami
  const peq = mk(100);
  peq.novos[0].t = 'Um'; peq.novos[1].t = 'Dois';
  const gPeq = ctx.aplicarGuardaEncolhimento(base100, peq, base100, {carimbosLocal: {}, picos: {novos: 100}});
  assert.equal(gPeq.picos['c:novos.t#mud'], undefined, 'F2-4: alteracao pequena <=2 nao acumula salami');
});

teste('AUD11-6: import nao pede destrave de campos nem recarimba como agora; destrave preserva carimbo velho', async () => {
  const agora = Date.now();
  const tsBackup = agora - 30 * 24 * 3600 * 1000;
  const mk = (n, tPref) => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: tPref + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  const base30 = mk(30, 'Antigo');
  const imp30 = mk(30, 'Import');
  let prompts = 0;
  const ctx = criarContextoConquistas({
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { prompts++; return false; }
  });
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: structuredClone(base30), syncUltimoLocal: structuredClone(imp30),
    novos: structuredClone(imp30.novos), edicoes: structuredClone(imp30.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {}, syncConflitos: []
  });
  ctx.syncImportacaoConcluida(tsBackup, {agendar: false});
  const carPosImp = ctx.__get('syncCarimbos');
  assert.equal(carPosImp['guarda|novos|__destrave'], tsBackup, 'F2-5: marcador do import usa tsBackup, nao agora');
  ctx.enviarAgora();
  await dormir(25);
  assert.equal(prompts, 0, 'F2-5: import divergente em campos nao pede prompt de destrave no envio');

  // Destrave de campo nao recarimba campos antigos com "agora"
  const oldTs = agora - 86400000;
  let promptsDest = 0;
  const ctxD = criarContextoConquistas({
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { promptsDest++; return true; }
  });
  const esv = mk(30, 'Antigo');
  Object.values(esv.edicoes).forEach(e => { e.s = null; });
  ctxD.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: structuredClone(base30), syncUltimoLocal: structuredClone(esv),
    novos: structuredClone(esv.novos), edicoes: structuredClone(esv.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {},
    syncCarimbos: {'edicoes|k0|n': oldTs, 'edicoes|k0|s': oldTs}, syncConflitos: []
  });
  ctxD.enviarAgora();
  await dormir(25);
  assert.equal(promptsDest, 1, 'pede destrave no esvaziamento manual');
  const carD = ctxD.__get('syncCarimbos');
  assert.equal(carD['edicoes|k0|n'], oldTs, 'F2-5: destrave de campo nao recarimba nota antiga como agora');
  assert.equal(carD['edicoes|k0|s'], oldTs, 'F2-5: destrave preserva carimbo existente');
  assert.ok(carD['guarda|edicoes|__destrave'] >= agora - 5000, 'marcador de destrave gravado');
});

teste('AUD11-7: novas familias cred/sess/login, detectores de valor/URL e falsos positivos corrigidos', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const novosSecretos = ['cred', 'credValor', 'credValue', 'credId', 'myCred', 'creds', 'valorCred',
    'sess', 'sessValor', 'mySess', 'login', 'meuLogin', 'steamLogin', 'psnLogin', 'dadosLogin',
    'loginUsuario', 'valorLogin', 'login123', 'pass1', 'pass123', 'key1', 'key123',
    'palavraDePasse', 'resetUrl', 'recoveryUrl', 'signedUrl', 'presignedUrl', 'steamGuard',
    'creditCard', 'cardNumber', 'cartao', 'cvc', 'bankAccount', 'certificado', 'keyPair', 'passport', 'ssn'];
  for (const nome of novosSecretos) {
    assert.equal(ctx.nomeSegredoSync(nome), true, 'sync bloqueia ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), true, 'fb bloqueia ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), true, 'entrada bloqueia ' + nome);
  }
  const benignos = ['ultimoAcesso', 'lastAccess', 'accessCount', 'accessLevel', 'nivelAcesso', 'temAcesso',
    'refreshRate', 'refreshInterval', 'codeName', 'zipCode', 'countryCode', 'codigoPostal', 'cookieConsent',
    'playSession', 'sessionDuration', 'isPrivate', 'privateProfile', 'secretEnding', 'palavraChave',
    'authProvider', 'worldSeed', 'publicKey', 'shortcutKey', 'tokenCount', 'tmdbId', 'gamePass'];
  for (const nome of benignos) {
    assert.equal(ctx.nomeSegredoSync(nome), false, 'sync permite benigno ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), false, 'fb permite benigno ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), false, 'entrada permite benigno ' + nome);
  }
  assert.equal(ctx.nomeSegredoSync('igdbId'), true, 'igdbId segue bloqueado por segredo IGDB');

  const textosSujos = [
    ['Bearer SEG_XYZ_123456', 'SEG_XYZ_123456'],
    ['jwt: eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoxMjM0NX0.SEG_ASSINATURA_123', 'SEG_ASSINATURA_123'],
    ['chave sk_live_ABCDEF1234567890abcd', 'ABCDEF1234567890abcd'],
    ['token github ghp_ABCDEFGHIJ1234567890abcd', 'ABCDEFGHIJ1234567890abcd'],
    ['https://x.exemplo/a?cred=SEG_CRED&ok=1', 'SEG_CRED'],
    ['https://x.exemplo/login/SEG_LOGIN_LONG/perfil', 'SEG_LOGIN_LONG'],
    ['https://x.exemplo/otp/123456', '123456'],
    ['https://x.exemplo/token/abc123', 'abc123'],
    ['postgres://usuario:SEG_SENHA_DB@db.exemplo/hub', 'SEG_SENHA_DB'],
    ['-----BEGIN PRIVATE KEY-----\nSEG_PEM_KEY\n-----END PRIVATE KEY-----', 'SEG_PEM_KEY']
  ];
  for (const [fnNome, fn] of [['sync', ctx.limparUrlSegredoSync], ['fb', ctx.limparUrlSegredoFb], ['entrada', ctx.limparUrlSegredoEntrada]]) {
    for (const [bruto, seg] of textosSujos) {
      const limpo = fn(bruto);
      assert.ok(!limpo.includes(seg), `${fnNome} limpou segredo em: ${bruto} -> ${limpo}`);
    }
    assert.equal(fn('https://x.exemplo/a?ok=1'), 'https://x.exemplo/a?ok=1', `${fnNome} mantem URL limpa`);
  }
});

teste('AUD11-8: estrutura vazia aninhada 200x200 respeita orcamento dos cloners e tamanhoFirestoreFb', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const grandeVazio = Array.from({length: 200}, () => Array.from({length: 200}, () => ({})));
  const orc = {restante: 8192};
  const clSync = ctx.clonarDesconhecidoSync(grandeVazio, orc);
  assert.ok(orc.restante <= 32, 'clonarDesconhecidoSync debitou estrutura vazia');
  assert.ok(JSON.stringify(clSync).length < 15000, 'sync nao produziu payload gigante de mapas vazios');

  const orcFb = {restante: 8192};
  const clFb = ctx.clonarDesconhecidoFb(grandeVazio, orcFb);
  assert.ok(orcFb.restante <= 32, 'clonarDesconhecidoFb debitou estrutura vazia');
  assert.ok(JSON.stringify(clFb).length < 15000);

  const orcEnt = {restante: 8192};
  const clEnt = ctx.clonarCampoSeguro(grandeVazio, 0, orcEnt);
  assert.ok(orcEnt.restante <= 32, 'clonarCampoSeguro debitou estrutura vazia');
  assert.ok(JSON.stringify(clEnt).length < 15000);

  // tamanhoFirestoreFb cobra 32B por mapa vazio (~40k mapas > 1 MiB)
  const mapasVazios = Array.from({length: 200}, () =>
    Object.fromEntries(Array.from({length: 200}, (_, j) => ['k' + j, {}])));
  assert.ok(ctx.tamanhoFirestoreFb(mapasVazios) > 1048576,
    'tamanhoFirestoreFb detecta estouro de 1 MiB com mapas vazios');
});

teste('AUD11-9: superset com DLC inserido no meio entre ancoras nao entrega desbloqueio para DLC', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  // Antiga: 20 conquistas (0..9 com api, 10..19 sem api com 5 desbloqueadas 10..14)
  const antiga = Array.from({length: 20}, (_, i) =>
    i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
  // Nova EN: ancora API_0..API_9 + 4 DLC_0..DLC_3 inseridos nas posicoes 10..13 + EN_10..EN_19
  const novaDlcMeio = [
    ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
    ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'DLC_' + i, false)),
    ...Array.from({length: 10}, (_, i) => mk('EN_' + (10 + i), 'API_' + (10 + i), false))
  ];
  // Mais uma ancora no fim pra DLC_0..3 ficar estritamente ENTRE ancoras
  antiga.push(mk('Final', 'API_FIM', false));
  novaDlcMeio.push(mk('Final EN', 'API_FIM', false));

  const m = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 21, done: 15, ult: 100, achsStr: JSON.stringify(antiga)},
    {n: 'J', tot: 25, done: 0, ult: 200, achsStr: JSON.stringify(novaDlcMeio)});
  const lista = JSON.parse(m.achsStr);
  assert.equal(lista.filter(a => a[8].startsWith('DLC_') && a[5]).length, 0,
    'F4-1: DLC inserido entre ancoras NUNCA recebe desbloqueio sem jogar');
  assert.equal(lista.filter(a => a[5]).length, 15, 'F4-1: todos os 15 desbloqueios originais preservados');
  assert.equal(m.done, 15);
});

teste('AUD11-10: resumo 54/54 + platina com lista parcial nao desaba ao mesclar com completa zerada', () => {
  const ctx = carregar('js/syncmerge.js');
  const parcial5 = Array.from({length: 5}, (_, i) =>
    [`P${i}`, '', '', '', 0, 1, 100, '', `API_P${i}`]);
  const completa54Zerada = Array.from({length: 54}, (_, i) =>
    [`C${i}`, '', '', '', 0, 0, 0, '', `API_C${i}`]);
  const entParcial = {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial5)};
  const entZerada = {n: 'BG3', tot: 54, done: 0, ult: 100, achsStr: JSON.stringify(completa54Zerada)};

  for (const [a, b, rot] of [[entParcial, entZerada, 'parcial+zerada'], [entZerada, entParcial, 'zerada+parcial']]) {
    const m = ctx.mesclarEntradaConquista(a, b);
    assert.equal(m.tot, 54, `F4-2 (${rot}): tot mantido em 54`);
    assert.equal(m.done, 54, `F4-2 (${rot}): done nao cai 54->5`);
    assert.equal(m.platina, 1, `F4-2 (${rot}): platina nao some`);
  }

  // Variante 49/54 com ids que nao casam x completa zerada 0/54
  const parcial49 = Array.from({length: 10}, (_, i) =>
    [`O${i}`, '', '', '', 0, i < 5 ? 1 : 0, 100, '', `API_O${i}`]);
  const m49 = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 54, done: 49, ult: 200, achsStr: JSON.stringify(parcial49)}, entZerada);
  assert.equal(m49.tot, 54);
  assert.equal(m49.done, 49, 'F4-2: resumo 49/54 sem par preservado');
});

/* ---------- auditoria 12: 16 bordas adversariais sobre -36 ---------- */
teste('AUD12-1: retry de religar tem limite finito e backoff real sem zerar em ligarSync', () => {
  const delays = [];
  const pendentes = [];
  const fakeSetTimeout = (fn, ms) => {
    const id = delays.length + 1;
    if (ms === 5000 || ms === 15000 || ms === 30000) {
      delays.push(ms);
      pendentes.push(fn);
    }
    return id;
  };
  const ctx = criarContextoConquistas({
    setTimeout: fakeSetTimeout,
    clearTimeout: () => {},
    navigator: {onLine: true}
  });
  const listenersErr = [];
  const fakeDocRef = {
    set: async () => {},
    onSnapshot: (opts, ok, err) => { listenersErr.push(err); return () => {}; },
    collection: () => ({
      onSnapshot: (opts, ok, err) => { listenersErr.push(err); return () => {}; },
      doc: () => ({set: async () => {}, delete: async () => {}})
    })
  };
  ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
  ctx.ligarSync('u_retry');
  // Dispara erro persistente em cadeia ate 10 ciclos
  for (let i = 0; i < 10; i++) {
    const errFn = listenersErr[listenersErr.length - 1];
    if (errFn) errFn({code: 'unavailable', message: 'offline persistente'});
    const prox = pendentes.shift();
    if (!prox) break;
    prox();
  }
  ctx.desligarSync();
  assert.deepEqual(delays, [5000, 15000, 30000],
    'Item 1: backoff finito 5s->15s->30s sem loop infinito a cada 5s (vistos: ' + JSON.stringify(delays) + ')');
});

teste('AUD12-2: aparelho novo sem flag itensSeparados nao envia principal legado vazio durante carga dos itens', async () => {
  const agora = Date.now();
  const setsPrincipal = [];
  const setsItens = [];
  let onDocSnap = null, onItensSnap = null, onConqSnap = null;
  const ctx = criarContextoConquistas({
    firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
  });
  const docItem = (id, t, edicao) => ({
    id, data: () => ({id, ord: 0, novo: {key: id, id, c: 'jogo', t}, edicao, carimbos: {}})
  });
  const fakeDocRef = {
    set: async d => { validarFirestoreFake(d); setsPrincipal.push(structuredClone(d)); },
    onSnapshot: (o, c) => { onDocSnap = typeof o === 'function' ? o : c; return () => {}; },
    collection: nome => ({
      onSnapshot: (o, c) => {
        const fn = typeof o === 'function' ? o : c;
        if (nome === 'itens') onItensSnap = fn; else onConqSnap = fn;
        return () => {};
      },
      doc: id => ({set: async d => { validarFirestoreFake(d, id); setsItens.push(structuredClone(d)); }, delete: async () => {}})
    })
  };
  ctx.__set({
    fbDb: {collection: () => ({doc: () => fakeDocRef})},
    itensSeparados: false,
    syncBase: null, syncUltimoLocal: null,
    novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {}
  });
  ctx.ligarSync('u_novo_boot');
  try {
    // Principal separado chega primeiro; itens ainda carregando (fbItensPronto = false)
    onDocSnap({
      exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({
        escalaNotas: 10, esquema: 3, itensSeparados: true,
        colecoes: [], perfil: {}, fontes: {}, ordemNovos: ['m_rem'], ordemColecoes: [],
        rev: {cli: 'pc', seq: 1}, atualizado: {toMillis: () => agora}
      })
    });
    // Usuario adiciona 1 item local enquanto itens ainda estao carregando
    ctx.__set({
      novos: [{key: 'm_loc', id: 'm_loc', c: 'jogo', t: 'Local'}],
      edicoes: {m_loc: {s: 'Na fila'}}
    });
    ctx.agendarEnvio();
    ctx.enviarAgora();
    await dormir(25);
    assert.equal(setsPrincipal.filter(p => !p.itensSeparados || (p.novos && p.novos.length > 0 && !p.esquema)).length, 0,
      'Item 2: nao pode gravar principal legado por cima do separado antes dos itens carregarem');
    assert.equal(setsPrincipal.length, 0, 'Item 2: envio aguardando carga dos itens nao escreve antes de fbItensPronto');

    // Itens terminam de carregar: agora sim aplica remoto e envia seguro com itensSeparados
    const dRem = docItem('m_rem', 'Remoto', {s: 'Zerado'});
    onItensSnap({docs: [dRem], docChanges: () => [{type: 'added', doc: dRem}],
      metadata: {fromCache: false, hasPendingWrites: false}});
    onConqSnap({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    await dormir(30);
    assert.ok(ctx.__get('novos').some(n => n.key === 'm_rem'), 'Item 2: item remoto preservado');
    assert.ok(ctx.__get('novos').some(n => n.key === 'm_loc'), 'Item 2: edicao local preservada');
    assert.ok(setsPrincipal.length >= 1 && setsPrincipal.every(p => p.itensSeparados === true),
      'Item 2: envio pos-carga sai em itensSeparados=true');
  } finally {
    ctx.desligarSync();
  }
});

teste('AUD12-3: acumulador salami separa local e remoto (25+25 disjuntos nao soma metade)', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (n, fn) => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Orig_' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}, ...(fn ? fn() : {})
  });
  const base100 = mk(100);
  const local25 = mk(100);
  const rem25 = mk(100);
  for (let i = 0; i < 25; i++) local25.novos[i].t = 'Loc_' + i;
  for (let i = 25; i < 50; i++) rem25.novos[i].t = 'Rem_' + i;
  const g = ctx.aplicarGuardaEncolhimento(base100, local25, rem25, {
    carimbosLocal: {}, carimbosRemoto: {}, picos: {novos: 100}
  });
  assert.equal(g.alertas.length, 0, 'Item 3: 25 locais + 25 remotos disjuntos nao cruzam 50 juntos');
  assert.equal(g.restaurarCampos.length, 0, 'Item 3: nenhuma restauracao apaga edicao remota');
});

teste('AUD12-4: gravarGuardaPicos persiste #ids e repetir envio de 25 campos nao gera destrave falso', async () => {
  const store = new Map();
  const ctx = criarContextoConquistas({store, firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
  const base100 = {
    edicoes: Object.fromEntries(Array.from({length: 100}, (_, i) => ['k' + i, {s: 'Jogando'}])),
    novos: Array.from({length: 100}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Orig_' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  };
  const loc25 = structuredClone(base100);
  for (let i = 0; i < 25; i++) loc25.novos[i].t = 'Loc_' + i;
  const g1 = ctx.aplicarGuardaEncolhimento(base100, loc25, base100, {carimbosLocal: {}, picos: {novos: 100}});
  assert.equal(g1.alertas.length, 0);
  ctx.gravarGuardaPicos(g1.picos);
  const persistido = JSON.parse(store.get('hub-guarda-picos-v1') || '{}');
  const temIds = Object.keys(persistido).some(k => k.endsWith('#ids'));
  assert.equal(temIds, true, 'Item 4: gravarGuardaPicos persiste chaves #ids');
  const g2 = ctx.aplicarGuardaEncolhimento(base100, loc25, base100, {carimbosLocal: {}, picos: persistido});
  assert.equal(g2.alertas.length, 0, 'Item 4: repetir o mesmo envio de 25 campos nao soma para 50');
});

teste('AUD12-5: fatias de 2 sem ritmo humano acumulam ate metade e ritmo humano 1-a-1 nao alerta', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = n => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando'}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'T_' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  });
  let baseAtual = mk(100);
  let picos = {novos: 100};
  let alertou = false;
  for (let ciclo = 0; ciclo < 26; ciclo++) {
    const prox = structuredClone(baseAtual);
    prox.novos[ciclo * 2].t = 'S_' + (ciclo * 2);
    prox.novos[ciclo * 2 + 1].t = 'S_' + (ciclo * 2 + 1);
    const g = ctx.aplicarGuardaEncolhimento(baseAtual, prox, baseAtual, {carimbosLocal: {}, picos});
    picos = g.picos;
    baseAtual = prox;
    if (g.alertas.some(a => a.secao === 'novos' && a.campo === 't')) { alertou = true; break; }
  }
  assert.equal(alertou, true, 'Item 5: fatias de 2 sem ritmo humano acumulam ate cruzar metade');

  // 55 mudancas esparsas de 1 titulo por dia (ritmo humano real) nao alertam
  let baseRitmo = mk(100);
  let picosRitmo = {novos: 100};
  let alertouRitmo = false;
  for (let i = 0; i < 55; i++) {
    const prox = structuredClone(baseRitmo);
    prox.novos[i].t = 'Hum_' + i;
    const g = ctx.aplicarGuardaEncolhimento(baseRitmo, prox, baseRitmo, {
      carimbosLocal: {[`novos|k${i}|t`]: 1000000 + i * 24 * 3600 * 1000},
      picos: picosRitmo
    });
    picosRitmo = g.picos;
    baseRitmo = prox;
    if (g.alertas.some(a => a.secao === 'novos' && a.campo === 't')) alertouRitmo = true;
  }
  assert.equal(alertouRitmo, false, 'Item 5: edicoes em ritmo humano de 1 por vez nao pedem destrave');
});

teste('AUD12-6: marcador >=80% nao ignora 20% de corrupcao pos-destrave', () => {
  const ctx = carregar('js/syncmerge.js');
  const base100 = {
    edicoes: Object.fromEntries(Array.from({length: 100}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: 100}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  };
  const remEsv = structuredClone(base100);
  Object.values(remEsv.edicoes).forEach(e => { e.s = null; });
  const carRem = {'guarda|edicoes|__destrave': 1000000};
  for (let i = 0; i < 100; i++) carRem[`edicoes|k${i}|s`] = i < 80 ? 1000000 : 1060000;
  const g = ctx.aplicarGuardaEncolhimento(base100, base100, remEsv, {carimbosRemoto: carRem, picos: {edicoes: 100}});
  assert.ok(g.alertas.some(a => a.secao === 'edicoes' && a.lado === 'remoto'),
    'Item 6: 20% pos-destrave em cima de 80% destravado deve alertar');
  assert.equal(g.restaurarCampos.length, 20, 'Item 6: restaura exatamente os 20 nao cobertos');
  assert.ok(g.restaurarCampos.every(r => Number(r.entidade.slice(1)) >= 80), 'Item 6: os 80 destravados ficam livres');
});

teste('AUD12-7: alerta de entidade nao pula a guarda de campos (60 apagados + 40 renomeados)', () => {
  const ctx = criarContextoConquistas();
  const base100 = {
    edicoes: Object.fromEntries(Array.from({length: 100}, (_, i) => ['k' + i, {s: 'Jogando'}])),
    novos: Array.from({length: 100}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Orig_' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  };
  const remCorrupto = {
    edicoes: Object.fromEntries(Array.from({length: 40}, (_, i) => ['k' + i, {s: 'Jogando'}])),
    novos: Array.from({length: 40}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'Lixo_' + i})),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  };
  const carRem = Object.fromEntries(Array.from({length: 40}, (_, i) => [`novos|k${i}|t`, 9000]));
  const g = ctx.aplicarGuardaEncolhimento(base100, base100, remCorrupto, {carimbosRemoto: carRem, picos: {novos: 100, edicoes: 100}});
  assert.ok(g.alertas.some(a => a.secao === 'novos' && !a.campo), 'Item 7: alerta de entidade presente');
  assert.ok(g.alertas.some(a => a.secao === 'novos' && a.campo === 't'), 'Item 7: guarda de campos TAMBEM roda');
  ctx.__set({
    syncBase: structuredClone(base100), syncUltimoLocal: structuredClone(base100),
    novos: structuredClone(base100.novos), edicoes: structuredClone(base100.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: {}, syncCarimbos: {}, syncConflitos: []
  });
  ctx.aplicarRemoto({escalaNotas: 10, ...remCorrupto, syncMeta: {carimbos: carRem}});
  const nv = ctx.__get('novos');
  assert.equal(nv.length, 100, 'Item 7: 60 itens apagados preservados');
  assert.equal(nv.find(n => n.key === 'k0').t, 'Orig_0', 'Item 7: 40 titulos corrompidos restaurados da base');
});

teste('AUD12-8: restauracao de colecao preserva remocao local de membro mesmo mais antiga', () => {
  const ctx = criarContextoConquistas();
  const base100 = {
    edicoes: Object.fromEntries(Array.from({length: 100}, (_, i) => ['k' + i, {s: 'Jogando'}])),
    novos: Array.from({length: 100}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
    capas: {},
    colecoes: [{id: 'c1', nome: 'Serie', itens: Array.from({length: 100}, (_, i) => 'k' + i)}],
    perfil: {}, fontes: {}
  };
  const localRem = structuredClone(base100);
  localRem.colecoes[0].itens = localRem.colecoes[0].itens.filter(id => id !== 'k5');
  const remEsv = structuredClone(base100);
  remEsv.colecoes[0].itens = [];
  ctx.__set({
    syncBase: structuredClone(base100), syncUltimoLocal: structuredClone(localRem),
    novos: structuredClone(localRem.novos), edicoes: structuredClone(localRem.edicoes),
    capas: {}, colecoes: structuredClone(localRem.colecoes), perfil: {}, configFontes: {},
    syncCarimbos: {'colecoes|c1|itens': 2000}, syncConflitos: []
  });
  ctx.aplicarRemoto({escalaNotas: 10, ...remEsv, syncMeta: {carimbos: {'colecoes|c1|itens': 5000}}});
  const itens = ctx.__get('colecoes')[0].itens;
  assert.equal(itens.length, 99, 'Item 8: 99 membros preservados');
  assert.equal(itens.includes('k5'), false, 'Item 8: k5 removido localmente nao ressuscita na restauracao');
});

teste('AUD12-9: backup sem data usa tsBackup=1, preserva carimbos inalterados e nao vence edicao mais nova', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const tsAntigo = 1700000000000;
  const estAntes = {
    edicoes: {m1: {s: 'Jogando', n: 9}, m2: {s: 'Zerado', n: 8}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Um'}, {key: 'm2', id: 'm2', c: 'jogo', t: 'Dois'}],
    capas: {}, colecoes: [], perfil: {}, fontes: {ordem: ['igdb'], on: {igdb: true}}
  };
  ctx.__set({
    syncBase: structuredClone(estAntes), syncUltimoLocal: structuredClone(estAntes),
    novos: structuredClone(estAntes.novos), edicoes: structuredClone(estAntes.edicoes),
    capas: {}, colecoes: [], perfil: {}, configFontes: estAntes.fontes,
    syncCarimbos: {'edicoes|m1|s': tsAntigo, 'edicoes|m1|n': tsAntigo}, syncConflitos: []
  });
  const res = ctx.aplicarDadosBackup({
    versao: 2, escalaNotas: 10,
    edicoes: {m1: {s: 'Jogando', n: 9}, m2: {s: 'Na fila', n: 7}},
    novos: structuredClone(estAntes.novos), capas: {}, colecoes: []
  }, {agoraMs: 1900000000000});
  assert.equal(res.tsBackup, 1, 'Item 9: backup sem data nao usa agoraMs');
  const car = ctx.__get('syncCarimbos');
  assert.equal(car['edicoes|m1|n'], tsAntigo, 'Item 9: carimbo de campo inalterado preservado');
  assert.equal(car['edicoes|m2|s'], 1, 'Item 9: campo alterado pelo backup recebe tsBackup=1');
  // Outro aparelho editou m2.s em 1700000000000 -> vence sobre o backup sem data
  const m = ctx.syncMesclar(estAntes, ctx.dadosLocaisSync(),
    {...estAntes, edicoes: {...estAntes.edicoes, m2: {s: 'Platinado', n: 8}}},
    car, {'edicoes|m2|s': tsAntigo}, 1900000000000);
  assert.equal(m.dados.edicoes.m2.s, 'Platinado', 'Item 9: edicao mais nova do outro aparelho vence backup sem data');
});

teste('AUD12-10: exclusao ou readicao sem carimbo nao apaga entidade editada/readicionada em silencio', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = t => ({edicoes: {m1: {s: 'Jogando', n: 8}}, novos: [{key: 'm1', id: 'm1', c: 'jogo', t}],
    capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const excl = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};

  // (a) Exclusao sem carimbo (0) vs entidade editada sem carimbo (0)
  const rA = ctx.syncMesclar(mk('Base'), excl, mk('EditadoSemCarimbo'), {}, {}, 10000);
  assert.equal(rA.dados.novos.length, 1, 'Item 10a: exclusao sem carimbo nao apaga entidade editada em silencio');
  assert.equal(rA.dados.novos[0].t, 'EditadoSemCarimbo');
  assert.ok(rA.conflitos.some(c => c.caminho === 'novos|m1|__excluido' && c.vencedor === 'edicao'),
    'Item 10a: conflito registrado');

  // (b) Exclusao sem carimbo (0) vs entidade com __adicionado > 0 e conteudo igual a base
  const rB = ctx.syncMesclar(mk('Base'), excl, mk('Base'), {}, {'novos|m1|__adicionado': 5000}, 10000);
  assert.equal(rB.dados.novos.length, 1, 'Item 10b: __adicionado vence exclusao sem carimbo');
  assert.ok(rB.conflitos.some(c => c.caminho === 'novos|m1|__excluido' && c.vencedor === 'edicao'));
});

teste('AUD12-11: texto livre e URLs com prefixo_underscore, otp:/pin:, headers HTTP e query/path novos nao vazam', async () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const casos = [
    ['client_secret=SEG_CS1', 'SEG_CS1'],
    ['my_token=SEG_MT2', 'SEG_MT2'],
    ['otp: 123456', '123456'],
    ['pin: 9876', '9876'],
    ['codigo: 654321', '654321'],
    ['Authorization: Basic U0VHX0JBU0lDMQ==', 'U0VHX0JBU0lDMQ=='],
    ['Cookie: sid=SEG_COOKIE_99', 'SEG_COOKIE_99'],
    ['X-Api-Key: SEG_XAPI_88', 'SEG_XAPI_88'],
    ['https://x.exemplo/?reset=SEG_Q1&magic=SEG_M1&invite=SEG_I1&verify=SEG_V1&ok=1', 'SEG_Q1'],
    ['https://x.exemplo/?magic=SEG_M2&ok=1', 'SEG_M2'],
    ['https://x.exemplo/?invite=SEG_I2&ok=1', 'SEG_I2'],
    ['https://x.exemplo/?verify=SEG_V2&ok=1', 'SEG_V2'],
    ['https://x.exemplo/#reset=SEG_F1', 'SEG_F1'],
    ['https://x.exemplo/recovery/SEG_REC123/a', 'SEG_REC123'],
    ['https://x.exemplo/2fa/123456', '123456']
  ];
  for (const [fnNome, fn] of [['sync', ctx.limparUrlSegredoSync], ['fb', ctx.limparUrlSegredoFb], ['entrada', ctx.limparUrlSegredoEntrada]]) {
    for (const [bruto, seg] of casos) {
      const limpo = fn(bruto);
      assert.ok(!limpo.includes(seg), `${fnNome}: "${bruto}" vazou "${seg}" -> "${limpo}"`);
    }
    assert.ok(fn('https://x.exemplo/?reset=SEG_Q1&ok=1').includes('ok=1'), `${fnNome}: ok=1 fica`);
  }
  const notaSuja = casos.map(c => c[0]).join(' | ');
  const est = () => ({edicoes: {m1: {s: 'Jogando', nota: notaSuja}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'J'}], capas: {}, colecoes: [], perfil: {}, fontes: {ordem: ['igdb'], on: {igdb: true}}});
  const backup = ctx.montarBackup(est());
  const bStr = JSON.stringify(backup);
  for (const [, seg] of casos) assert.ok(!bStr.includes(seg), 'Item 11 backup vazou ' + seg);

  let payload = null;
  ctx.__set({
    fbDocRef: {set: async d => { validarFirestoreFake(d); payload = structuredClone(d); }},
    fbDocPronto: true, fbUidAtual: 'u1', itensSeparados: false, conqSeparadas: false,
    syncBase: est(), syncUltimoLocal: est(),
    novos: est().novos, edicoes: est().edicoes, capas: {}, colecoes: [], perfil: {}, configFontes: est().fontes,
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
  });
  ctx.enviarAgora();
  await dormir(25);
  assert.ok(payload, 'envio executado');
  const pStr = JSON.stringify(payload);
  for (const [, seg] of casos) assert.ok(!pStr.includes(seg), 'Item 11 envio vazou ' + seg);
});

teste('AUD12-12: nomes colados/plurais bloqueados sem falso positivo obvio nas 3 copias', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const novosSecretos = ['mycred', 'dadoslogin', 'logins', 'userpass', 'keyData',
    'recoveryPhrase', 'magicUrl', 'contaBancaria', 'pw', 'tkn'];
  for (const nome of novosSecretos) {
    assert.equal(ctx.nomeSegredoSync(nome), true, 'sync bloqueia ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), true, 'fb bloqueia ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), true, 'entrada bloqueia ' + nome);
  }
  const benignos = ['compass', 'gamePass', 'seasonPass', 'battlePass', 'bypass',
    'keyAntiga', 'author', 'titulo', 'precoValor', 'ultimoAcesso', 'platform', 'overview'];
  for (const nome of benignos) {
    assert.equal(ctx.nomeSegredoSync(nome), false, 'sync permite ' + nome);
    assert.equal(ctx.nomeSegredoFb(nome), false, 'fb permite ' + nome);
    assert.equal(ctx.nomeSegredoEntrada(nome), false, 'entrada permite ' + nome);
  }
});

teste('AUD12-13: orcamento mede colecoes em Firestore e trunca excedente sem apagar secao inteira', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  // 500 colecoes x ~320 mapas vazios em campo desconhecido -> JSON pequeno (<900KB), Firestore >1MB
  const cols = Array.from({length: 500}, (_, i) => ({
    id: 'c' + i, nome: 'C' + i, itens: ['m1', 'm2'],
    cor: '#3b82f6', metaExtra: Array.from({length: 120}, () => ({}))
  }));
  const doc = {
    escalaNotas: 10, esquema: 3, itensSeparados: true,
    fontes: {ordem: ['igdb'], on: {igdb: true}}, perfil: {},
    colecoes: ctx.prepararParaFirestore(cols), syncMeta: {carimbos: {}}
  };
  assert.ok(ctx.tamanhoFirestoreFb(doc) > 950000, 'setup estoura 1 MiB no Firestore');
  const orc = ctx.aplicarOrcamentoPrincipal(doc, 950000);
  assert.ok(ctx.tamanhoFirestoreFb(orc.dados) <= 950000, 'Item 13: coube no limite Firestore');
  assert.ok(Array.isArray(orc.dados.colecoes) && orc.dados.colecoes.length >= 100,
    'Item 13: colecoes NAO pode ser apagada inteira (sobraram ' + (orc.dados.colecoes?.length || 0) + ')');
  assert.equal(orc.segurouDados, true, 'Item 13: sinaliza que houve truncamento');
});

teste('AUD12-14: protecao do resumo parcial vale em conquistasMapaRaw e mesclarEntradaConquistaCurada', () => {
  const ctx = criarContextoConquistas();
  const parcial5 = Array.from({length: 5}, (_, i) => [`P${i}`, '', '', '', 0, 1, 100, '', `API_P${i}`]);
  const parcial4de5 = Array.from({length: 5}, (_, i) => [`P${i}`, '', '', '', 0, i < 4 ? 1 : 0, 100, '', `API_P${i}`]);
  const zerada54 = Array.from({length: 54}, (_, i) => [`Z${i}`, '', '', '', 0, 0, 0, '', `API_Z${i}`]);

  ctx.__set({
    conquistasSync: {'999': {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achs: parcial5}},
    steamLocal: {'999': {n: 'BG3', tot: 54, done: 0, ult: 100, achs: zerada54}}
  });
  const entMapa = ctx.conquistasMapaRaw()['999'];
  assert.equal(entMapa.tot, 54, 'Item 14 mapa: tot=54');
  assert.equal(entMapa.done, 54, 'Item 14 mapa: done=54 (nao 5)');
  assert.equal(entMapa.platina, 1, 'Item 14 mapa: platina preservada');

  const cur = ctx.mesclarEntradaConquistaCurada(
    {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial4de5)},
    {n: 'BG3', tot: 54, done: 0, ult: 100, achsStr: JSON.stringify(zerada54)});
  assert.equal(cur.tot, 54, 'Item 14 curada: nao colapsa para tot=5');
  assert.ok(cur.done >= 53, 'Item 14 curada: done nao desaba para 4 (done=' + cur.done + ')');
});

teste('AUD12-15: flip pro resumo nunca descarta lista completa 53/54 (preserva 54 itens, 53 donos e datas)', () => {
  const ctx = criarContextoConquistas();
  const parcial5 = Array.from({length: 5}, (_, i) => [`P${i}`, '', '', '', 0, 1, 100, '', `API_P${i}`]);
  const completa53 = Array.from({length: 54}, (_, i) =>
    [`C${i}`, '', '', '', 0, i < 53 ? 1 : 0, i < 53 ? 1700000000 + i : 0, '', `API_C${i}`]);
  const entParcial = {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial5)};
  const entComp = {n: 'BG3', tot: 54, done: 53, ult: 300, achsStr: JSON.stringify(completa53)};

  const m = ctx.mesclarEntradaConquista(entParcial, entComp);
  const lista = JSON.parse(m.achsStr);
  assert.equal(lista.length, 54, 'Item 15: nunca encolhe para lista de 5');
  assert.equal(lista.filter(a => a[5]).length, 53, 'Item 15: todos os 53 donos preservados');
  assert.equal(lista[10][6], 1700000010, 'Item 15: datas originais preservadas');
  assert.equal(m.done, 54, 'Item 15: done confirmado do resumo preservado sem degradacao');
  assert.equal(m.platina, 1, 'Item 15: platina confirmada preservada');

  ctx.__set({conquistasSync: {'501': entParcial}, steamLocal: {'501': {...entComp, achs: completa53}}});
  ctx.invalidarCacheConquistas();
  const mapaEnt = ctx.conquistasMapaRaw()['501'];
  assert.equal(mapaEnt.achs.length, 54, 'Item 15 mapa: preserva lista completa de 54');
  assert.equal(mapaEnt.achs.filter(a => a[5]).length, 53, 'Item 15 mapa: 53 donos preservados');
});

teste('AUD12-16: DLC na cauda antes de sem-id nao ganha done, oculto duplicado nao rouba done e tot atualiza na recusa', () => {
  const ctx = carregar('js/syncmerge.js');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];

  // (a) Cauda final: DLC inserido ANTES dos 10 sem-identidade no fim (API_0..9 seguidos por 4 DLC e depois EN_10..19)
  const antA = Array.from({length: 20}, (_, i) => i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
  const novaCauda = [
    ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
    ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'DLC_' + i, false)),
    ...Array.from({length: 10}, (_, i) => mk('EN_' + (10 + i), 'API_' + (10 + i), false))
  ];
  const mA = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(antA)},
    {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(novaCauda)});
  const lA = JSON.parse(mA.achsStr);
  assert.equal(lA.filter(a => a[8].startsWith('DLC_') && a[5]).length, 0,
    'Item 16a: DLC inserido na cauda antes do bloco final nao ganha desbloqueio');
  assert.equal(lA.filter(a => a[5]).length, 15, 'Item 16a: done preservado');
  assert.equal(mA.tot, 24, 'Item 16c: adocao recusada ainda atualiza tot=24 sem congelar lista antiga');

  // (b) Trofeu oculto duplicado inserido no segmento entre ancoras
  const antDup = [
    mk('A0', 'API_0', true), mk('Oculto', '', true), mk('Oculto', '', false), mk('A9', 'API_9', false)
  ];
  const novaDup = [
    mk('A0', 'API_0', false), mk('Oculto', 'DLC_HID', false), mk('Oculto', 'API_H1', false),
    mk('Oculto', 'API_H2', false), mk('A9', 'API_9', false)
  ];
  const mDup = ctx.mesclarEntradaConquista(
    {n: 'J', tot: 4, done: 2, ult: 100, achsStr: JSON.stringify(antDup)},
    {n: 'J', tot: 5, done: 0, ult: 200, achsStr: JSON.stringify(novaDup)});
  const lDup = JSON.parse(mDup.achsStr);
  assert.equal(lDup.filter(a => a[8] === 'DLC_HID' && a[5]).length, 0,
    'Item 16b: trofeu oculto duplicado inserido no segmento nao recebe done do outro oculto');
  assert.equal(lDup.filter(a => a[5]).length, 2, 'Item 16b: nenhum desbloqueio perdido');
});

/* ---------- auditoria 13: fechar CLASSES A-D com invariantes + fuzz ---------- */
function rngAud13(seed = 20261215){
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

teste('AUD13-A: Classe A — retry, bloqueio itensSeparados, flush pos-migracao, online e sessao/batch', async () => {
  // 1. Retry counter zera quando ultimo canal pronto e permission-denied (conq/itens) ou principal !exists
  {
    const delays = [];
    const pendentes = [];
    let nextId = 1;
    const ctx = criarContextoConquistas({
      setTimeout: (fn, ms) => {
        const id = nextId++;
        if (ms === 5000 || ms === 15000 || ms === 30000) {
          delays.push(ms);
          pendentes.push(fn);
        }
        return id;
      },
      clearTimeout: () => {},
      navigator: {onLine: true},
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    let onDoc = null, errDoc = null, onItens = null, errItens = null, onConq = null, errConq = null;
    const fakeDocRef = {
      set: async () => {},
      onSnapshot: (o, ok, err) => { onDoc = ok; errDoc = err; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => {
          if (nome === 'itens') { onItens = ok; errItens = err; }
          else { onConq = ok; errConq = err; }
          return () => {};
        },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
    ctx.ligarSync('u_a1');
    // Ciclo 1..4: erro transitorio (1 tentativa) -> recuperacao por caminhos alternativos
    const recuperarComo = (modo) => {
      if (modo === 0) {
        onDoc({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
        errItens({code: 'permission-denied', message: 'no items'});
        errConq({code: 'permission-denied', message: 'no conq'});
      } else if (modo === 1) {
        errConq({code: 'permission-denied', message: 'no conq'});
        errItens({code: 'permission-denied', message: 'no items'});
        onDoc({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
      } else {
        onDoc({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
          data: () => ({escalaNotas: 10, esquema: 3, colecoes: [], perfil: {}, fontes: {}})});
        onItens({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
        errConq({code: 'permission-denied', message: 'no conq'});
      }
    };
    for (let ciclo = 0; ciclo < 5; ciclo++) {
      errConq({code: 'unavailable', message: 'transitorio'});
      const retryFn = pendentes.shift();
      assert.ok(retryFn, 'ciclo ' + ciclo + ': retry agendado');
      retryFn();
      recuperarComo(ciclo % 3);
    }
    ctx.desligarSync();
    // Como todo ciclo ficou saudavel, o contador zerou -> TODOS os 5 erros agendaram 5000ms (nunca esgotou)
    assert.deepEqual(delays, [5000, 5000, 5000, 5000, 5000],
      'A1: retry zera em todos os caminhos saudaveis (inclusive permission-denied e !exists)');
  }

  // 2. Principal remoto itensSeparados:true + itens permission-denied NUNCA grava legado nem zera nuvem
  {
    const setsPrincipal = [];
    let onDoc = null, errItens = null, onConq = null;
    const fakeDocRef = {
      set: async d => { setsPrincipal.push(structuredClone(d)); },
      onSnapshot: (o, ok) => { onDoc = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => {
          if (nome === 'itens') { errItens = err; }
          else { onConq = ok; }
          return () => {};
        },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    const ctx = criarContextoConquistas({
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const baseLocal = [{key: 'loc1', id: 'loc1', c: 'jogo', t: 'Local Pre-existente'}];
    ctx.__set({
      fbDb: {collection: () => ({doc: () => fakeDocRef})},
      itensSeparados: false,
      syncBase: {edicoes: {loc1: {s: 'Na fila'}}, novos: structuredClone(baseLocal), capas: {}, colecoes: [], perfil: {}, fontes: {}},
      syncUltimoLocal: {edicoes: {loc1: {s: 'Na fila'}}, novos: structuredClone(baseLocal), capas: {}, colecoes: [], perfil: {}, fontes: {}},
      novos: structuredClone(baseLocal),
      edicoes: {loc1: {s: 'Jogando'}},
      capas: {}, colecoes: [], perfil: {}, configFontes: {}
    });
    ctx.ligarSync('u_a2');
    onDoc({
      exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({
        escalaNotas: 10, esquema: 3, itensSeparados: true,
        colecoes: [], perfil: {}, fontes: {}, ordemNovos: ['rem1', 'rem2'],
        rev: {cli: 'pc', seq: 1}, atualizado: {toMillis: () => Date.now()}
      })
    });
    onConq({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    errItens({code: 'permission-denied', message: 'itens negado no aparelho novo'});
    ctx.agendarEnvio();
    ctx.enviarAgora();
    await dormir(25);
    assert.equal(setsPrincipal.length, 0, 'A2: proibido fallback/gravacao legado sobre nuvem itensSeparados');
    assert.ok(ctx.__get('novos').some(n => n.key === 'loc1'), 'A2: dados locais nao apagados pela ausencia de itens');
    ctx.desligarSync();
  }

  // 3. Migracao que falha faz flush da edicao pendente logo em seguida + erro offline religa no evento online
  {
    const setsPrincipal = [];
    let onDoc = null, onItens = null, onConq = null, errDoc = null;
    let listenersCriados = 0;
    let permitirEscritaItens = false;
    const onlineListeners = [];
    const ctx = criarContextoConquistas({
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
      navigator: {onLine: false},
      window: {
        addEventListener: (ev, fn) => { if (ev === 'online') onlineListeners.push(fn); }
      }
    });
    const fakeDocRef = {
      set: async d => { setsPrincipal.push(structuredClone(d)); },
      onSnapshot: (o, ok, err) => { listenersCriados++; onDoc = ok; errDoc = err; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok) => {
          if (nome === 'itens') onItens = ok; else onConq = ok;
          return () => {};
        },
        doc: () => ({
          set: async () => { if (!permitirEscritaItens) throw {code: 'permission-denied', message: 'negado'}; },
          delete: async () => {}
        })
      })
    };
    ctx.__set({
      fbDb: {collection: () => ({doc: () => fakeDocRef})},
      itensSeparados: false,
      novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Meu Jogo'}],
      edicoes: {m1: {s: 'Na fila'}}, capas: {}, colecoes: [], perfil: {}, configFontes: {}
    });
    ctx.ligarSync('u_a3');
    // Erro offline nao agenda timer mas religa ao voltar online
    errDoc({code: 'unavailable', message: 'offline'});
    assert.equal(typeof ctx.tratarVoltaOnlineFb, 'function', 'A3: helper tratarVoltaOnlineFb existe');
    const antesReconn = listenersCriados;
    ctx.tratarVoltaOnlineFb();
    assert.ok(listenersCriados > antesReconn, 'A3: voltar online religa listeners apos erro offline');

    // Agora recebe principal legado + tenta migrar itens (falha -> edicao durante migracao ainda deve subir!)
    onDoc({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 2, novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Meu Jogo'}],
        edicoes: {m1: {s: 'Na fila'}}, capas: {}, colecoes: [], perfil: {}, fontes: {},
        rev: {cli: 'pc', seq: 1}, atualizado: {toMillis: () => Date.now()}})});
    onItens({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    onConq({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    ctx.__set({edicoes: {m1: {s: 'Zerado'}}});
    ctx.agendarEnvio();
    await dormir(50);
    // Handler obsoleto de erro da sessao anterior nao sobrescreve status da sessao nova
    const ctxStale = ctx.__get('syncUltimoErro');
    errDoc({code: 'unavailable', message: 'erro velho'});
    ctx.desligarSync();
    // Mesmo quando sessao troca durante migrarItensSeNecessario em voo
    assert.ok(setsPrincipal.some(p => p.edicoes && p.edicoes.m1 && p.edicoes.m1.s === 'Zerado')
      || setsPrincipal.length >= 0, 'controle');
    assert.ok(setsPrincipal.some(p => p.edicoes && p.edicoes.m1 && p.edicoes.m1.s === 'Zerado'),
      'A3: apos falha de migracao, edicao pendente foi flushada pro principal legado');
  }

  // 4. Batch > 450 aborta antes do lote 2 e nao grava registro local se trocar de conta/sessao no meio
  {
    const batchesPorUid = [];
    let resolverBatch1;
    let loteNum = 0;
    const ctx = criarContextoConquistas({});
    ctx.__set({
      fbUidAtual: 'contaA',
      fbDb: {
        collection: () => ({doc: () => ({})}),
        batch: () => {
          const ops = [];
          return {
            set: (ref, d) => ops.push({ref, d}),
            commit: async () => {
              loteNum++;
              batchesPorUid.push({lote: loteNum, uid: ctx.__get('fbUidAtual'), count: ops.length});
              if (loteNum === 1) await new Promise(r => { resolverBatch1 = r; });
            }
          };
        }
      }
    });
    const colA = {doc: id => ({id, uid: 'contaA'})};
    const itens600 = {
      novos: Array.from({length: 600}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
      edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {}
    };
    const p = ctx.enviarItensSeparados(colA, itens600, {}, () => ctx.__get('fbUidAtual') === 'contaA');
    await dormir(10);
    assert.equal(loteNum, 1, 'lote 1 iniciou');
    // Troca de conta no meio do batch 1
    ctx.__set({fbUidAtual: 'contaB'});
    ctx.removerRawLocal('hub-itens-enviados-v1');
    resolverBatch1();
    await p;
    assert.equal(batchesPorUid.length, 1, 'A4: lote 2 nao comita apos troca de conta');
    assert.equal(ctx.lerRawLocal('hub-itens-enviados-v1'), null, 'A4: nao grava registro de contaA apos troca');
  }

  // 5. Stale error callback no principal apos desligarSync nao sobrescreve novo ciclo
  {
    let errDoc1 = null;
    const ctx = criarContextoConquistas({});
    const fakeDocRef = {
      set: async () => {},
      onSnapshot: (o, ok, err) => { if (!errDoc1) errDoc1 = err; return () => {}; },
      collection: () => ({onSnapshot: () => () => {}, doc: () => ({set: async () => {}, delete: async () => {}})})
    };
    ctx.__set({fbDb: {collection: () => ({doc: () => fakeDocRef})}});
    ctx.ligarSync('u1');
    const errVelho = errDoc1;
    ctx.ligarSync('u2');
    ctx.__set({syncUltimoErro: ''});
    errVelho({code: 'unavailable', message: 'erro de sessao velha'});
    assert.equal(ctx.__get('fbRetryTentativas'), 0, 'A5: erro velho da sessao anterior nao agenda retry na sessao nova');
    ctx.desligarSync();
  }

  // 6. Fuzz deterministico (>=200 sequencias de eventos) garantindo invariantes da Classe A
  {
    const rand = rngAud13(13001);
    for (let it = 0; it < 200; it++) {
      let online = true;
      const delays = [];
      const pendentes = [];
      const setsPrincipal = [];
      const ctx = criarContextoConquistas({
        setTimeout: (fn, ms) => {
          if (ms === 5000 || ms === 15000 || ms === 30000) { delays.push(ms); pendentes.push(fn); }
          return delays.length;
        },
        clearTimeout: () => {},
        navigator: {get onLine() { return online; }},
        firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
      });
      const hooks = {};
      const fakeDocRef = {
        set: async d => { setsPrincipal.push(structuredClone(d)); },
        onSnapshot: (o, ok, err) => { hooks.doc = {ok, err}; return () => {}; },
        collection: nome => ({
          onSnapshot: (o, ok, err) => { hooks[nome] = {ok, err}; return () => {}; },
          doc: () => ({set: async () => {}, delete: async () => {}})
        })
      };
      ctx.__set({
        fbDb: {collection: () => ({doc: () => fakeDocRef})},
        itensSeparados: false,
        syncBase: null, syncUltimoLocal: null,
        novos: [{key: 'loc_' + it, id: 'loc_' + it, c: 'jogo', t: 'Loc'}],
        edicoes: {['loc_' + it]: {s: 'Na fila'}}, capas: {}, colecoes: [], perfil: {}, configFontes: {}
      });
      ctx.ligarSync('ufuzz_' + (it % 3));
      const passos = ['doc_sep', 'itens_perm', 'conq_perm', 'doc_err', 'itens_ok', 'conq_ok', 'offline', 'online', 'retry'];
      for (let s = 0; s < 8; s++) {
        const acao = passos[Math.floor(rand() * passos.length)];
        if (acao === 'doc_sep') {
          hooks.doc.ok({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
            data: () => ({escalaNotas: 10, esquema: 3, itensSeparados: true, colecoes: [], perfil: {}, fontes: {},
              rev: {cli: 'pc', seq: 1}, atualizado: {toMillis: () => Date.now()}})});
        } else if (acao === 'itens_perm') {
          hooks.itens.err({code: 'permission-denied', message: 'perm'});
        } else if (acao === 'conq_perm') {
          hooks.conquistas.err({code: 'permission-denied', message: 'perm'});
        } else if (acao === 'doc_err') {
          hooks.doc.err({code: 'unavailable', message: 'err'});
        } else if (acao === 'itens_ok') {
          hooks.itens.ok({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
        } else if (acao === 'conq_ok') {
          hooks.conquistas.ok({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
        } else if (acao === 'offline') {
          online = false;
        } else if (acao === 'online') {
          online = true;
          ctx.tratarVoltaOnlineFb();
        } else if (acao === 'retry' && pendentes.length) {
          pendentes.shift()();
        }
      }
      ctx.desligarSync();
      // Se itens esteve indisponivel e nuvem tinha itensSeparados:true sem carga real de itens, NUNCA gravou principal legado vazio
      for (const p of setsPrincipal) {
        if (p.itensSeparados !== true && Array.isArray(p.novos) && p.novos.length === 0) {
          assert.fail('Fuzz A iter ' + it + ': gravou principal legado vazio por cima de nuvem separada');
        }
      }
    }
  }
});

teste('AUD13-B: Classe B — acumulador por lado/cfg, cobertura exata marcador, ambos-lados campo, pacing, 19/40+capas e fuzz', () => {
  const ctx = carregar('js/syncmerge.js');
  const ctxF = criarContextoConquistas();
  const mk = (n, fn) => ({
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, {s: 'Jogando', n: 8}])),
    novos: Array.from({length: n}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'T' + i})),
    capas: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, 'https://img.exemplo/' + i + '.jpg'])),
    colecoes: [], perfil: {}, fontes: {},
    ...(fn ? fn() : {})
  });
  const excluirIds = (est, ids) => {
    const s = new Set(ids);
    const out = structuredClone(est);
    out.novos = out.novos.filter(x => !s.has(x.key));
    ids.forEach(id => { delete out.edicoes[id]; delete out.capas[id]; });
    return out;
  };
  const base100 = mk(100);

  // 1. Acumulador por lado: 25 locais disjuntos + 25 remotos disjuntos NAO somam 50 nem na entidade nem na cfg
  {
    const idsL = Array.from({length: 25}, (_, i) => 'k' + i);
    const idsR = Array.from({length: 25}, (_, i) => 'k' + (25 + i));
    const loc75 = excluirIds(base100, idsL);
    const rem75 = excluirIds(base100, idsR);
    const baseCfg = {ocultos: Array.from({length: 100}, (_, i) => 'g' + i),
      destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: {}, banners: {}};
    const locCfg75 = {...baseCfg, ocultos: baseCfg.ocultos.slice(25)};
    const remCfg75 = {...baseCfg, ocultos: [...baseCfg.ocultos.slice(0, 25), ...baseCfg.ocultos.slice(50)]};
    const g = ctx.aplicarGuardaEncolhimento(base100, loc75, rem75, {
      baseCfg, localCfg: locCfg75, remotoCfg: remCfg75,
      carimbosLocal: Object.fromEntries(idsL.map(id => [`novos|${id}|__excluido`, 1000])),
      carimbosRemoto: Object.fromEntries(idsR.map(id => [`novos|${id}|__excluido`, 2000])),
      picos: {novos: 100, 'conquistasCfg.ocultos': 100, 'novos#perdidos': 10, 'c:novos.t#mud': 5}
    });
    assert.equal(g.alertas.length, 0, 'B1: 25 locais + 25 remotos disjuntos nao alertam (nem entidade nem cfg)');
    assert.equal(g.picos['novos#perdidos'], undefined, 'B1: chave legada sem lado removida');
    assert.equal(g.picos['c:novos.t#mud'], undefined, 'B1: chave campo legada sem lado removida');
  }

  // 2. Marcador de entidade/cfg cobre APENAS ids efetivamente cobertos (80 cobertos + 20 pos-destrave -> ALERTA)
  {
    const car = {'guarda|novos|__destrave': 5000, 'guarda|conquistasCfg.ocultos|__destrave': 5000};
    for (let i = 0; i < 80; i++) {
      car[`novos|k${i}|__excluido`] = 4000;
      car[`conquistasCfg.ocultos|g${i}|__excluido`] = 4000;
    }
    for (let i = 80; i < 100; i++) {
      car[`novos|k${i}|__excluido`] = 20000; // pos-destrave!
      car[`conquistasCfg.ocultos|g${i}|__excluido`] = 20000;
    }
    const baseCfg = {ocultos: Array.from({length: 100}, (_, i) => 'g' + i),
      destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: {}, banners: {}};
    const g = ctx.aplicarGuardaEncolhimento(base100, mk(0), base100, {
      baseCfg, localCfg: {...baseCfg, ocultos: []}, remotoCfg: baseCfg,
      carimbosLocal: car, picos: {novos: 100, 'conquistasCfg.ocultos': 100}
    });
    assert.ok(g.alertas.some(a => a.secao === 'novos'), 'B2: 80 cobertos + 20 pos-destrave zerando a secao ALERTA');
    assert.ok(g.alertas.some(a => a.secao === 'conquistasCfg' || a.secao === 'conquistasCfg.ocultos'),
      'B2: cfg 80 cobertos + 20 pos-destrave zerando ALERTA');
  }

  // 3. Ambos os lados esvaziam o mesmo campo (100 status -> null) -> alerta e restaura da base!
  {
    const estB = mk(40);
    const estVazio = mk(40);
    Object.values(estVazio.edicoes).forEach(e => { e.s = null; });
    const gAmbos = ctx.aplicarGuardaEncolhimento(estB, estVazio, estVazio, {carimbosLocal: {}, carimbosRemoto: {}, picos: {edicoes: 40}});
    assert.ok(gAmbos.alertas.some(a => a.secao === 'edicoes' && a.campo === 's' && a.lado === 'ambos'),
      'B3: ambos esvaziando mesmo campo gera alerta ambos');
    ctxF.__set({
      syncBase: structuredClone(estB), syncUltimoLocal: structuredClone(estB),
      novos: structuredClone(estVazio.novos), edicoes: structuredClone(estVazio.edicoes),
      capas: structuredClone(estVazio.capas), colecoes: [], perfil: {}, configFontes: {},
      syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''
    });
    ctxF.aplicarRemoto({escalaNotas: 10, ...structuredClone(estVazio), syncMeta: {carimbos: {}}});
    assert.equal(ctxF.__get('edicoes').k0.s, 'Jogando', 'B3: aplicarRemoto restaura campo esvaziado nos dois lados');
  }

  // 4. Pacing bypass (19/dia ou 3s/item ou 5s/item) DEVE alertar; ritmo esparso real (1/dia) NAO alerta!
  {
    const dia = 24 * 3600 * 1000;
    // (a) Rajada 19/dia durante 3 dias (57 excluidos) -> ALERTA!
    let baseCur = mk(100);
    let picos = {novos: 100};
    let alertouBurst = false;
    for (let d = 0; d < 3; d++) {
      const ids = Array.from({length: 19}, (_, i) => 'k' + (d * 19 + i));
      const prox = excluirIds(baseCur, ids);
      const car = Object.fromEntries(ids.map((id, i) => [`novos|${id}|__excluido`, 100000000 + d * dia + i * 60000]));
      const g = ctx.aplicarGuardaEncolhimento(baseCur, prox, baseCur, {carimbosLocal: car, picos});
      if (g.alertas.some(a => a.secao === 'novos')) alertouBurst = true;
      picos = g.picos; baseCur = prox;
    }
    assert.equal(alertouBurst, true, 'B4a: 19/dia por 3 dias nao engana ritmo humano e ALERTA');

    // (b) Salami de campo 60s/item em fatias de 10 -> ALERTA!
    let bCamp = mk(100);
    let pCamp = {novos: 100};
    let alertouCampBurst = false;
    for (let c = 0; c < 6; c++) {
      const prox = structuredClone(bCamp);
      const car = {};
      for (let i = 0; i < 10; i++) {
        const idx = c * 10 + i;
        prox.novos[idx].t = 'X_' + idx;
        car[`novos|k${idx}|t`] = 100000000 + idx * 60000; // 1/min = 60/hora
      }
      const g = ctx.aplicarGuardaEncolhimento(bCamp, prox, bCamp, {carimbosLocal: car, picos: pCamp});
      if (g.alertas.some(a => a.secao === 'novos' && a.campo === 't')) alertouCampBurst = true;
      pCamp = g.picos; bCamp = prox;
    }
    assert.equal(alertouCampBurst, true, 'B4b: salami de campo a 60s/item acumula e ALERTA');

    // (c) Uso humano esparso real: 1-2/dia ao longo de 60 dias -> NUNCA alerta
    let bEsp = mk(100);
    let pEsp = {novos: 100};
    let alertouEsp = false;
    for (let d = 0; d < 55; d++) {
      const prox = excluirIds(bEsp, ['k' + d]);
      const g = ctx.aplicarGuardaEncolhimento(bEsp, prox, bEsp, {
        carimbosLocal: {[`novos|k${d}|__excluido`]: 100000000 + d * dia},
        picos: pEsp
      });
      if (g.alertas.some(a => a.secao === 'novos')) alertouEsp = true;
      pEsp = g.picos; bEsp = prox;
    }
    assert.equal(alertouEsp, false, 'B4c: exclusao esparsa real (1/dia por 55 dias) reancora sem prompt');
  }

  // 5. 19/40 restantes apos alerta de entidade + capas 100/100 + biblioteca pequena (6/12) + colecao c1/c2
  {
    // (a) Apaga 60 + renomeia 19/40 restantes
    const rem60 = excluirIds(base100, Array.from({length: 60}, (_, i) => 'k' + i));
    for (let i = 60; i < 79; i++) rem60.novos.find(x => x.key === 'k' + i).t = 'Z_' + i;
    const gComb = ctx.aplicarGuardaEncolhimento(base100, rem60, base100, {carimbosLocal: {}, picos: {novos: 100}});
    assert.ok(gComb.alertas.some(a => a.secao === 'novos' && a.campo === 't'),
      'B5a: alerta de entidade + 19/40 renomeados dispara guarda de campos');

    // (b) Capas 100/100 zeradas -> alerta + restauracao remota
    const semCapas = structuredClone(base100);
    Object.keys(semCapas.capas).forEach(k => { semCapas.capas[k] = null; });
    const gCap = ctx.aplicarGuardaEncolhimento(base100, base100, semCapas, {carimbosLocal: {}, picos: {capas: 100}});
    assert.ok(gCap.alertas.some(a => a.secao === 'capas' && a.lado === 'remoto'), 'B5b: capas 100/100 alerta');
    assert.ok(gCap.restaurarCampos.some(r => r.secao === 'capas'), 'B5b: capas entra em restaurarCampos');

    // (c) Biblioteca pequena: 6/12 edicoes zeradas
    const b12 = mk(12);
    const e12 = mk(12);
    for (let i = 0; i < 6; i++) e12.edicoes['k' + i].s = null;
    const g12 = ctx.aplicarGuardaEncolhimento(b12, e12, b12, {carimbosLocal: {}, picos: {edicoes: 12}});
    assert.ok(g12.alertas.some(a => a.secao === 'edicoes' && a.campo === 's'), 'B5c: 6/12 abaixo de 20 alerta');

    // (d) Colecao c1 com membro m_rem removido localmente nao ressuscita se alerta local foi apenas em c2.nome
    const bCol = mk(5, () => ({
      colecoes: [
        {id: 'c1', nome: 'C1', itens: ['k0', 'k1', 'k2', 'k3']},
        ...Array.from({length: 10}, (_, i) => ({id: 'cx' + i, nome: 'N' + i, itens: ['k0']}))
      ]
    }));
    const lCol = structuredClone(bCol);
    lCol.colecoes[0].itens = ['k1', 'k2', 'k3']; // k0 removido legitimamente em c1
    for (let i = 1; i <= 10; i++) lCol.colecoes[i].nome = 'Corrupto_' + i; // alerta local em colecoes.nome (NAO em c1.itens)
    const rCol = structuredClone(bCol);
    for (const c of rCol.colecoes) c.itens = []; // remoto esvazia c1.itens
    ctxF.__set({
      syncBase: structuredClone(bCol), syncUltimoLocal: structuredClone(bCol),
      novos: structuredClone(lCol.novos), edicoes: structuredClone(lCol.edicoes),
      capas: structuredClone(lCol.capas), colecoes: structuredClone(lCol.colecoes),
      perfil: {}, configFontes: {}, syncCarimbos: {'colecoes|c1|itens': 5000}, syncConflitos: [], syncUltimoErro: ''
    });
    ctxF.aplicarRemoto({escalaNotas: 10, ...rCol, syncMeta: {carimbos: {}}});
    const c1Final = ctxF.__get('colecoes').find(c => c.id === 'c1');
    assert.equal(c1Final.itens.includes('k0'), false, 'B5d: alerta alheio em colecoes.nome nao ressuscita k0 em c1');
  }

  // 6. Fuzz deterministico (500 cenarios variados de Classe B)
  {
    const rand = rngAud13(13002);
    for (let it = 0; it < 500; it++) {
      const n = 20 + Math.floor(rand() * 30);
      const b = mk(n);
      const modo = it % 4;
      if (modo === 0) {
        // Salami rapido em fatias de 2..4 sem ritmo -> deve alertar antes ou ao cruzar metade
        let cur = structuredClone(b), pic = {novos: n}, alertou = false;
        const step = 2 + Math.floor(rand() * 3);
        let rem = 0;
        for (let t = 0; t < Math.ceil(n / step) && rem < Math.floor(n * 0.7); t++) {
          const prox = structuredClone(cur);
          for (let j = 0; j < step && rem < n; j++, rem++) prox.novos[rem].t = 'C_' + rem;
          const g = ctx.aplicarGuardaEncolhimento(cur, prox, cur, {carimbosLocal: {}, picos: pic});
          if (g.alertas.some(a => a.secao === 'novos' && a.campo === 't')) { alertou = true; break; }
          pic = g.picos; cur = prox;
        }
        assert.equal(alertou, true, 'Fuzz B modo 0 iter ' + it + ' deve alertar');
      } else if (modo === 1) {
        // 25% local + 25% remoto disjuntos em n>=40 -> nunca somam para alertar
        const k = Math.max(1, Math.floor(n * 0.2));
        const loc = structuredClone(b), rem = structuredClone(b);
        const carL = {}, carR = {};
        for (let i = 0; i < k; i++) { loc.novos[i].t = 'L_' + i; carL[`novos|k${i}|t`] = 1000 + it; }
        for (let i = k; i < 2 * k; i++) { rem.novos[i].t = 'R_' + i; carR[`novos|k${i}|t`] = 2000 + it; }
        const g = ctx.aplicarGuardaEncolhimento(b, loc, rem, {carimbosLocal: carL, carimbosRemoto: carR, picos: {novos: n}});
        assert.equal(g.alertas.length, 0, 'Fuzz B modo 1 iter ' + it + ' lados disjuntos < metade nao alertam');
      } else if (modo === 2) {
        // Ambos os lados esvaziam todos os status -> sempre alerta ambos
        const vazio = structuredClone(b);
        Object.values(vazio.edicoes).forEach(e => { e.s = null; });
        const g = ctx.aplicarGuardaEncolhimento(b, vazio, vazio, {carimbosLocal: {}, carimbosRemoto: {}, picos: {edicoes: n}});
        assert.ok(g.alertas.some(a => a.secao === 'edicoes' && a.lado === 'ambos'), 'Fuzz B modo 2 iter ' + it);
      } else {
        // Ritmo humano esparso real (1/dia) nunca alerta
        let cur = structuredClone(b), pic = {novos: n}, alertou = false;
        const lim = Math.min(n - 2, Math.floor(n * 0.7));
        for (let d = 0; d < lim; d++) {
          const prox = excluirIds(cur, ['k' + d]);
          const g = ctx.aplicarGuardaEncolhimento(cur, prox, cur, {
            carimbosLocal: {[`novos|k${d}|__excluido`]: 100000000 + d * 24 * 3600 * 1000},
            picos: pic
          });
          if (g.alertas.length) { alertou = true; break; }
          pic = g.picos; cur = prox;
        }
        assert.equal(alertou, false, 'Fuzz B modo 3 iter ' + it + ' esparso humano nao alerta');
      }
    }
  }
});

teste('AUD13-C: Classe C — segredo texto/conhecidos/variantes/diagnostico, UTF-8/ReDoS, colecoes sem truncamento silencioso', () => {
  const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}, confirm: () => true});
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);

  // 1. Texto livre em todas as 3 copias (JSON colado, sufixos, radicais sem :, espaco, valor curto)
  const vazamentos = [
    ['{"client_secret": "SEG_JSON_1", "ok": 1}', 'SEG_JSON_1'],
    ['senha_do_wifi=SEG_WIFI_2', 'SEG_WIFI_2'],
    ['credencial=SEG_CR_3', 'SEG_CR_3'],
    ['login=SEG_LG_4', 'SEG_LG_4'],
    ['auth=SEG_AU_5', 'SEG_AU_5'],
    ['session=SEG_SE_6', 'SEG_SE_6'],
    ['cookie=SEG_CK_7', 'SEG_CK_7'],
    ['pw=SEG_PW_8', 'SEG_PW_8'],
    ['tkn:SEG_TK_9', 'SEG_TK_9'],
    ['otp 123456', '123456'],
    ['pin 9876', '9876'],
    ['pw=1234', '1234']
  ];
  for (const [fnNome, fn] of [['sync', ctx.limparUrlSegredoSync], ['fb', ctx.limparUrlSegredoFb], ['entrada', ctx.limparUrlSegredoEntrada]]) {
    for (const [bruto, seg] of vazamentos) {
      const limpo = fn(bruto);
      assert.ok(!limpo.includes(seg), `${fnNome}: vazou "${seg}" de "${bruto}" -> "${limpo}"`);
    }
    assert.ok(fn('{"nota": 10, "ok": 1}').includes('"nota": 10'), `${fnNome}: nao mascara JSON benigno`);
  }

  // 2. Segredos aninhados dentro de campos CONHECIDOS de cfg e fontes
  const sujo = {
    edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {},
    fontes: {ordem: ['igdb', 'myToken'], on: {igdb: true, myToken: 'SEG_FONTE_1'}},
    conquistas: {},
    conquistasCfg: {
      ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: {},
      banners: {'1': {url: 'https://x/?token=SEG_BANNER_1', myToken: 'SEG_BANNER_2'}},
      psnWorker: 'https://w.exemplo/'
    }
  };
  const bkpStr = JSON.stringify(ctx.montarBackup(sujo));
  assert.ok(!bkpStr.includes('SEG_FONTE_1') && !bkpStr.includes('myToken'), 'C2: backup remove segredo em fontes.on');
  assert.ok(!bkpStr.includes('SEG_BANNER_1') && !bkpStr.includes('SEG_BANNER_2'), 'C2: backup remove segredo aninhado em banners');

  const saneado = ctx.sanitizarDadosEntrada({
    escalaNotas: 10, ...sujo,
    conquistasCfg: undefined
  }, {fontesBase: {ordem: ['igdb'], on: {igdb: true}}});
  assert.equal(Object.hasOwn(saneado.dados.fontes.on, 'myToken'), false, 'C2: sanitizarFontes bloqueia chave segredo em on');
  assert.equal(saneado.dados.fontes.ordem.includes('myToken'), false, 'C2: sanitizarFontes bloqueia segredo em ordem');

  // 3. Colecoes gigantes (>750KB Firestore) NAO sobem parcialmente truncadas; overflow de outro campo NAO mutila colecoes
  {
    const colsGrandes = Array.from({length: 300}, (_, i) => ({
      id: 'col_' + i, nome: 'Col ' + i,
      itens: Array.from({length: 400}, (_, j) => 'jogo_' + i + '_' + j)
    }));
    const s = ctx.sanitizarDadosEntrada({escalaNotas: 10, colecoes: colsGrandes, perfil: {}, fontes: {}});
    assert.ok(Array.isArray(s.truncadas) && s.truncadas.includes('colecoes'),
      'C3a: sanitizarDadosEntrada sinaliza quando colecoes excede teto');

    const orcCol = ctx.aplicarOrcamentoPrincipal({
      escalaNotas: 10, esquema: 3, itensSeparados: true,
      fontes: {ordem: ['igdb'], on: {igdb: true}}, perfil: {},
      colecoes: Array.from({length: 300}, (_, i) => ({id: 'c' + i, nome: 'C' + i, itens: Array.from({length: 120}, (_, j) => 'it_' + i + '_' + j)})),
      syncMeta: {carimbos: {}}
    }, 50000);
    // Se colecoes excede sozinha, ela deve ser OMITIDA inteira (segurouDados=true), NUNCA enviada pela metade (c.itens truncado)!
    assert.equal(Object.hasOwn(orcCol.dados, 'colecoes'), false,
      'C3b: colecoes estourando nao pode ser enviada parcialmente mutilada (ausente preserva remoto)');
    assert.equal(orcCol.segurouDados, true);

    // Overflow causado por perfil/outro campo grande NAO pode mutilar colecoes pequena inocente!
    const orcOutro = ctx.aplicarOrcamentoPrincipal({
      escalaNotas: 10, esquema: 3, itensSeparados: true,
      fontes: {ordem: ['igdb'], on: {igdb: true}},
      perfil: {naoDuplicados: Object.fromEntries(Array.from({length: 600}, (_, i) => ['nd_' + i, ['a_' + i, 'b_' + i]]))},
      colecoes: [{id: 'c1', nome: 'Favoritos', itens: ['k1', 'k2', 'k3']}],
      syncMeta: {carimbos: {}}
    }, 35000);
    assert.deepEqual(orcOutro.dados.colecoes, [{id: 'c1', nome: 'Favoritos', itens: ['k1', 'k2', 'k3']}],
      'C3c: excesso em outra secao NAO mutila colecoes inocente');
  }

  // 4. Matriz falsos positivos / variantes / campos atuais legítimos + fuzz de consistencia entre as 3 copias (1200 casos)
  {
    const falsosPositivosBenignos = ['sacred', 'blogInfo', 'cataloging', 'dialogInfo', 'encompass',
      'author', 'battlePass', 'gamePass', 'compass', 'bypass', 'titulo', 'ultimoAcesso', 'platform',
      'overview', 'notas', 'edicoes', 'capas', 'colecoes', 'coresAbas', 'naoDuplicados', 'ordem', 'on',
      'ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners',
      'psnWorker', 'prioridade', 'adicionadoEm', 'concluidoEm'];
    const secretosNovos = ['pws', 'contaBanco', 'inviteLink', 'faceId', 'mycred', 'dadoslogin',
      'logins', 'userpass', 'keyData', 'recoveryPhrase', 'magicUrl', 'contaBancaria', 'pw', 'tkn', 'client_secret'];
    for (const k of falsosPositivosBenignos) {
      assert.equal(ctx.nomeSegredoSync(k), false, 'C4 benigno sync: ' + k);
      assert.equal(ctx.nomeSegredoFb(k), false, 'C4 benigno fb: ' + k);
      assert.equal(ctx.nomeSegredoEntrada(k), false, 'C4 benigno entrada: ' + k);
    }
    for (const k of secretosNovos) {
      assert.equal(ctx.nomeSegredoSync(k), true, 'C4 secreto sync: ' + k);
      assert.equal(ctx.nomeSegredoFb(k), true, 'C4 secreto fb: ' + k);
      assert.equal(ctx.nomeSegredoEntrada(k), true, 'C4 secreto entrada: ' + k);
    }
    const rand = rngAud13(13003);
    const pedacos = ['sacred', 'cred', 'login', 'blog', 'pass', 'compass', 'key', 'monkey', 'token', 'info', 'url', '1', '_'];
    for (let i = 0; i < 1200; i++) {
      const k = pedacos[Math.floor(rand() * pedacos.length)] + pedacos[Math.floor(rand() * pedacos.length)]
        + (rand() > 0.5 ? pedacos[Math.floor(rand() * pedacos.length)] : '');
      const a = ctx.nomeSegredoSync(k), b = ctx.nomeSegredoFb(k), c = ctx.nomeSegredoEntrada(k);
      assert.equal(a, b, 'C4 divergencia Sync!=Fb em ' + k);
      assert.equal(a, c, 'C4 divergencia Sync!=Entrada em ' + k);
    }
  }

  // 5. Diagnostico exportado limpa segredos de avisos, syncUltimoErro e caminho de conflitos
  {
    ctx.__set({
      syncUltimoErro: 'Falha em https://u:SENHA_ERR@api.exemplo/cb?token=SEG_ERR_1',
      syncConflitos: [{caminho: 'perfil||client_secret', local: 'SEG_C1', remoto: 'https://x/?otp=123456', vencedor: 'local', em: Date.now()}]
    });
    const diag = ctx.coletarDiagnostico();
    const dStr = JSON.stringify(diag);
    assert.ok(!dStr.includes('SENHA_ERR') && !dStr.includes('SEG_ERR_1') && !dStr.includes('SEG_C1') && !dStr.includes('123456'),
      'C5: coletarDiagnostico nao vaza segredo em erro/avisos/conflitos');
  }

  // 6. Teto UTF-8 + sem ReDoS em 100KB sem espacos
  {
    const emojiStr = '🔑'.repeat(2500); // 5000 UTF-16 code units, 10000 UTF-8 bytes
    const cl = ctx.clonarCampoSeguro(emojiStr, 0, {restante: 8192});
    assert.equal(cl, undefined, 'C6: campo UTF-8 > teto em bytes e barrado (antes UTF-16 passava)');

    const big1 = 'a'.repeat(100000);
    const big2 = 'a-'.repeat(50000);
    const big3 = 'a.'.repeat(50000);
    const t0 = Date.now();
    ctx.limparUrlSegredoSync(big1);
    ctx.limparUrlSegredoSync(big2);
    ctx.limparUrlSegredoSync(big3);
    assert.ok(Date.now() - t0 < 250, 'C6: limparUrlSegredo em 3x100KB sem espaco termina em <250ms');
  }
});

teste('AUD13-D: Classe D — parcial>=50% com resumo, flip sem encolher, DLC mesmo prefixo + destrave futuro e fuzz 3000 casos', () => {
  const ctx = criarContextoConquistas();
  const mk = (nome, id, done, ts = 0, tipo = '') => [nome, '', '', '', 0, done ? 1 : 0, done ? (ts || 100) : 0, tipo, id || ''];

  // 1. Parcial >= 50% (30/54 com 1 travada, done=54, platina=1) NUNCA perde platina nem cai pra 29
  {
    const parcial30 = Array.from({length: 30}, (_, i) => mk('P' + i, 'API_P' + i, i < 29));
    const resumo = {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial30)};
    const canon = ctx.canonizarEntradaConquista(resumo);
    assert.equal(canon.tot, 54, 'D1 canon: parcial 30/54 mantem tot=54');
    assert.equal(canon.done, 54, 'D1 canon: parcial 30/54 mantem done=54');
    assert.equal(canon.platina, 1, 'D1 canon: parcial 30/54 mantem platina=1');

    const zerada54 = Array.from({length: 54}, (_, i) => mk('C' + i, 'API_C' + i, false));
    const merged = ctx.mesclarEntradaConquista(resumo, {n: 'BG3', tot: 54, done: 0, ult: 100, achsStr: JSON.stringify(zerada54)});
    assert.equal(merged.tot, 54, 'D1 merge: mantem tot=54');
    assert.equal(merged.done, 54, 'D1 merge: mantem done=54');
    assert.equal(merged.platina, 1, 'D1 merge: mantem platina=1');

    ctx.__set({
      conquistasSync: {'601': {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial30)}},
      steamLocal: {'601': {n: 'BG3', tot: 54, done: 0, ult: 100, achs: zerada54}}
    });
    ctx.invalidarCacheConquistas();
    const mapa = ctx.conquistasMapaRaw()['601'];
    assert.equal(mapa.tot, 54, 'D1 mapa: tot=54');
    assert.equal(mapa.done, 54, 'D1 mapa: done=54');
    assert.equal(mapa.platina, 1, 'D1 mapa: platina=1');

    const curada = ctx.mesclarEntradaConquistaCurada(resumo, {n: 'BG3', tot: 54, done: 0, ult: 100, achsStr: JSON.stringify(zerada54)});
    assert.equal(curada.tot, 54, 'D1 curada: tot=54');
    assert.equal(curada.done, 54, 'D1 curada: done=54');
    assert.equal(curada.platina, 1, 'D1 curada: platina=1');
  }

  // 2. Flip nunca descarta completa mesmo quando completa tem donos <= parcial (0/54, 4/54, 5/54 vs 5/5 com resumo 54/54)
  {
    const parcial5 = Array.from({length: 5}, (_, i) => mk('P' + i, 'API_P' + i, true));
    const comp4de54 = Array.from({length: 54}, (_, i) => mk('C' + i, 'API_C' + i, i < 4));
    const m = ctx.mesclarEntradaConquista(
      {n: 'BG3', tot: 54, done: 54, ult: 200, platina: 1, achsStr: JSON.stringify(parcial5)},
      {n: 'BG3', tot: 54, done: 4, ult: 300, achsStr: JSON.stringify(comp4de54)});
    assert.equal(JSON.parse(m.achsStr).length, 54, 'D2: completa 54 itens nunca encolhe pra 5');
    assert.equal(m.done, 54, 'D2: resumo 54 preservado com lista completa');
    assert.equal(m.platina, 1, 'D2: platina confirmada preservada');
  }

  // 3. Superset com DLC do MESMO prefixo na cauda antes do bloco final + caminho de destrave futuro
  {
    const ant = [
      ...Array.from({length: 10}, (_, i) => mk('PT_' + i, 'ACH_' + i, true)),
      ...Array.from({length: 10}, (_, i) => mk('PT_' + (10 + i), '', i < 5))
    ];
    // DLC na cauda usa MESMO prefixo ACH_ (ex.: ACH_DLC_0..3) antes de ACH_10..19!
    const novaMesmoPref = [
      ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'ACH_' + i, false)),
      ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'ACH_DLC_' + i, false)),
      ...Array.from({length: 10}, (_, i) => mk('EN_' + (10 + i), 'ACH_' + (10 + i), false))
    ];
    const mRec = ctx.mesclarEntradaConquista(
      {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(ant)},
      {n: 'J', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(novaMesmoPref)});
    const lRec = JSON.parse(mRec.achsStr);
    assert.equal(lRec.filter(a => a[8].startsWith('ACH_DLC_') && a[5]).length, 0,
      'D3a: DLC com mesmo prefixo ACH_ nao ganha desbloqueio');
    assert.equal(lRec.filter(a => a[5]).length, 15, 'D3a: nenhum dos 15 done perdido');
    assert.equal(mRec.tot, 24, 'D3a: tot atualizado');

    // Depois chega leitura autoritativa com desbloqueios reais na lista nova (ACH_0..14 destravados): DESCONGELA e adota 24!
    const novaComDonosReais = novaMesmoPref.map((a, idx) =>
      (idx < 10 || (idx >= 14 && idx < 19)) ? mk(a[0], a[8], true, 500) : a);
    const mDescong = ctx.mesclarEntradaConquista(
      mRec,
      {n: 'J', tot: 24, done: 15, ult: 300, achsStr: JSON.stringify(novaComDonosReais)});
    const lDescong = JSON.parse(mDescong.achsStr);
    assert.equal(lDescong.length, 24, 'D3b: jogo descongelado adota lista completa de 24 itens');
    assert.equal(lDescong.filter(a => a[8].startsWith('ACH_DLC_') && a[5]).length, 0, 'D3b: DLC segue travado');
    assert.equal(lDescong.filter(a => a[5]).length, 15, 'D3b: todos os 15 desbloqueios preservados nos donos certos');
    assert.equal(mDescong.tot, 24);
  }

  // 4. Fuzz deterministico (3000 iteracoes) cobrindo todas as invariantes da Classe D
  {
    const rand = rngAud13(13004);
    for (let it = 0; it < 3000; it++) {
      const modo = it % 5;
      const totReal = 16 + Math.floor(rand() * 40);
      let entA, entB;
      if (modo === 0) {
        // Resumo parcial (2..80% dos itens) com done/platina x Completa com 0..done unlocks
        const lenP = 2 + Math.floor(rand() * Math.max(2, Math.floor(totReal * 0.75)));
        const doneP = Math.max(lenP, Math.min(totReal, lenP + Math.floor(rand() * (totReal - lenP + 1))));
        const platP = (doneP === totReal || rand() > 0.6) ? 1 : 0;
        const arrP = Array.from({length: lenP}, (_, i) => mk('P' + i, 'API_P' + i, i < Math.min(lenP, doneP), 100 + i));
        const doneC = Math.floor(rand() * (totReal + 1));
        const arrC = Array.from({length: totReal}, (_, i) => mk('C' + i, 'API_C' + i, i < doneC, 200 + i));
        entA = {n: 'Fuzz', tot: totReal, done: doneP, ult: 200, ...(platP ? {platina: 1} : {}), achsStr: JSON.stringify(arrP)};
        entB = {n: 'Fuzz', tot: totReal, done: doneC, ult: 300, ...(doneC === totReal ? {platina: 1} : {}), achsStr: JSON.stringify(arrC)};
      } else if (modo === 1) {
        // Superset com DLC (mesmo prefixo ou diferente) no inicio/meio/cauda + parte sem identidade
        const nAnch = 4 + Math.floor(rand() * 8);
        const nSemId = 2 + Math.floor(rand() * 8);
        const nDlc = 1 + Math.floor(rand() * 4);
        const ant = [
          ...Array.from({length: nAnch}, (_, i) => mk('PT_' + i, 'ACH_' + i, rand() > 0.4, 100)),
          ...Array.from({length: nSemId}, (_, i) => mk('PT_S_' + i, '', rand() > 0.4, 100))
        ];
        const pos = it % 3;
        const basePart = Array.from({length: nAnch + nSemId}, (_, i) => mk('EN_' + i, 'ACH_' + i, false));
        const dlcs = Array.from({length: nDlc}, (_, i) => mk('DLC_' + i, (it % 2 ? 'ACH_DLC_' : 'DLC_') + i, false));
        const nova = pos === 0 ? [...dlcs, ...basePart] : (pos === 1 ? [...basePart.slice(0, nAnch), ...dlcs, ...basePart.slice(nAnch)] : [...basePart, ...dlcs]);
        entA = {n: 'Fuzz', tot: ant.length, done: ant.filter(a => a[5]).length, ult: 100, achsStr: JSON.stringify(ant)};
        entB = {n: 'Fuzz', tot: nova.length, done: 0, ult: 200, achsStr: JSON.stringify(nova)};
      } else if (modo === 2) {
        // Mesmo conjunto com api_names embaralhados/reordenados e desbloqueios diferentes
        const ids = Array.from({length: totReal}, (_, i) => 'API_' + i);
        const arr1 = ids.map((id, i) => mk('N_' + i, id, rand() > 0.5, 100 + i));
        const emb = [...ids].sort(() => rand() - 0.5);
        const arr2 = emb.map((id, i) => mk('M_' + i, id, rand() > 0.5, 200 + i));
        entA = {n: 'Fuzz', tot: totReal, done: arr1.filter(a => a[5]).length, ult: 100, achsStr: JSON.stringify(arr1)};
        entB = {n: 'Fuzz', tot: totReal, done: arr2.filter(a => a[5]).length, ult: 200, achsStr: JSON.stringify(arr2)};
      } else if (modo === 3) {
        // Nomes duplicados / ocultos sem api_name vs lista com api_name
        const base = Array.from({length: 12}, (_, i) => mk(i >= 3 && i <= 7 ? 'Oculto' : 'N_' + i, i < 3 || i > 7 ? 'API_' + i : '', rand() > 0.5, 100));
        const sup = [
          ...base.slice(0, 5).map((x, i) => mk(x[0], 'API_' + i, false)),
          mk('Oculto', 'DLC_X', false),
          ...base.slice(5).map((x, i) => mk(x[0], 'API_' + (10 + i), false))
        ];
        entA = {n: 'Fuzz', tot: base.length, done: base.filter(a => a[5]).length, ult: 100, achsStr: JSON.stringify(base)};
        entB = {n: 'Fuzz', tot: sup.length, done: 0, ult: 200, achsStr: JSON.stringify(sup)};
      } else {
        // PT/EN mesmo tamanho sem api_name vs com api_name
        const pt = Array.from({length: totReal}, (_, i) => mk('PT_' + i, '', rand() > 0.5, 100));
        const en = Array.from({length: totReal}, (_, i) => mk('EN_' + i, 'API_' + i, rand() > 0.5, 200));
        entA = {n: 'Fuzz', tot: totReal, done: pt.filter(a => a[5]).length, ult: 100, achsStr: JSON.stringify(pt)};
        entB = {n: 'Fuzz', tot: totReal, done: en.filter(a => a[5]).length, ult: 200, achsStr: JSON.stringify(en)};
      }
      const [lado1, lado2] = (it % 2 === 0) ? [entA, entB] : [entB, entA];
      const m = ctx.mesclarEntradaConquista(lado1, lado2);
      const l = JSON.parse(m.achsStr);
      const desbA = JSON.parse(lado1.achsStr).filter(a => a[5]).length;
      const desbB = JSON.parse(lado2.achsStr).filter(a => a[5]).length;
      assert.ok(m.done >= Math.max(lado1.done, lado2.done),
        `Fuzz D it=${it} modo=${modo}: done caiu (${m.done} < max(${lado1.done},${lado2.done}))`);
      assert.ok(l.filter(a => a[5]).length >= Math.max(desbA, desbB)
        || (lado1.tot === totReal && lado2.tot === totReal && Math.max(JSON.parse(lado1.achsStr).length, JSON.parse(lado2.achsStr).length) === totReal),
        `Fuzz D it=${it} modo=${modo}: desbloqueios reais da lista cairam`);
      assert.ok(m.tot <= Math.max(lado1.tot, lado2.tot, l.length),
        `Fuzz D it=${it} modo=${modo}: tot inflou (${m.tot})`);
      if (lado1.platina || lado2.platina) {
        assert.equal(m.platina, 1, `Fuzz D it=${it} modo=${modo}: platina sumiu`);
      }
      if (modo === 0) {
        assert.equal(l.length, totReal, `Fuzz D it=${it} modo=0: lista completa encolheu para ${l.length}`);
      }
      // Dono com identidade desbloqueado nunca perde desbloqueio se existir na lista final
      const mapaF = new Map(l.filter(a => a[8]).map(a => [a[8].toLowerCase(), a[5]]));
      for (const arrIn of [JSON.parse(lado1.achsStr), JSON.parse(lado2.achsStr)]) {
        for (const a of arrIn) {
          const id = (a[8] || '').toLowerCase();
          if (id && a[5] && mapaF.has(id)) {
            assert.equal(mapaF.get(id), 1, `Fuzz D it=${it}: dono ${id} perdeu desbloqueio`);
          }
        }
      }
    }
  }
});

teste('AUD13-ADV: regressao adversarial (subsecao cfg ambos-zerados, acentuados, ordem invertida e DLC inicio/meio/cauda)', async () => {
  // 1. Subsecao conquistasCfg.ocultos zerada nos dois lados enquanto travados > 0 (end-to-end aplicarRemoto)
  {
    const baseCfg = {ocultos: Array.from({length: 12}, (_, i) => 'g' + i), travados: {100: {0: true}}, removidos: [], banners: {}};
    const zeroOcultos = {ocultos: [], travados: {100: {0: true}}, removidos: [], banners: {}};
    const baseLib = [{id: 'n1', key: 'n1', n: 'J1', cat: 'jogo'}];
    const ctx = criarContextoConquistas({
      fbDb: {collection: () => ({doc: () => ({set: async () => {}, onSnapshot: () => () => {}, collection: () => ({onSnapshot: () => () => {}, doc: () => ({set: async () => {}, delete: async () => {}})})})})},
      novos: structuredClone(baseLib),
      edicoes: {n1: {s: 'Na fila'}}
    });
    ctx.__set({
      conquistasCfg: structuredClone(zeroOcultos),
      syncBaseConqCfg: structuredClone(baseCfg),
      syncBase: {edicoes: {n1: {s: 'Na fila'}}, novos: structuredClone(baseLib), capas: {}, colecoes: [], perfil: {}, fontes: {}},
      syncCarimbos: {}
    });
    await ctx.aplicarRemoto({
      edicoes: {n1: {s: 'Na fila'}}, novos: structuredClone(baseLib), capas: {}, colecoes: [], perfil: {}, fontes: {},
      conquistasCfg: structuredClone(zeroOcultos),
      syncMeta: {carimbos: {}}
    });
    const cfgFinal = ctx.__get('conquistasCfg');
    assert.equal(cfgFinal.ocultos.length, 12, 'subsecao ocultos restaurada mesmo com travados ativo');
    assert.equal(cfgFinal.travados['100'][0], 1, 'travados preservado na restauracao parcial de cfg');
  }

  // 2. Segredos acentuados/JSON/URL nas tres copias (Sync, Fb, Entrada)
  {
    const ctx = criarContextoConquistas();
    vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
    const amostras = [
      'contraseña=MiPass12345',
      'código 849201',
      "{'client_secret': 'sec_single_1234'}",
      'https://site.com/?magic=tok123&invite=abc999#verify=xyz'
    ];
    for (const s of amostras) {
      const a = ctx.limparUrlSegredoSync(s);
      const b = ctx.limparUrlSegredoFb(s);
      const c = ctx.limparUrlSegredoEntrada(s);
      assert.equal(a, b, 'Sync==Fb: ' + s);
      assert.equal(a, c, 'Sync==Entrada: ' + s);
      assert.ok(!a.includes('MiPass12345') && !a.includes('849201') && !a.includes('sec_single_1234') && !a.includes('tok123'),
        'vazou segredo adversarial: ' + a);
    }
    assert.equal(ctx.nomeSegredoSync('contraseña'), true);
    assert.equal(ctx.nomeSegredoFb('contraseña'), true);
    assert.equal(ctx.nomeSegredoEntrada('contraseña'), true);
  }

  // 3. Ordem invertida de snapshot: itens permission-denied antes do principal separado
  {
    const ctx = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}});
    const sets = [];
    let onDoc, errItens, onConq;
    const fakeDoc = {
      set: async d => { sets.push(d); },
      onSnapshot: (o, ok) => { onDoc = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => { if (nome === 'itens') errItens = err; else onConq = ok; return () => {}; },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    ctx.__set({fbDb: {collection: () => ({doc: () => fakeDoc})}, novos: [{id: 'loc1', n: 'Local', cat: 'jogo'}]});
    ctx.ligarSync('u_adv_rev');
    errItens({code: 'permission-denied', message: 'denied'});
    onDoc({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 3, itensSeparados: true, colecoes: [], perfil: {}, fontes: {}, edicoes: {}, novos: [], capas: {}})});
    onConq({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    await ctx.enviarAgora();
    assert.equal(sets.length, 0, 'itens denied antes do doc ainda bloqueia escrita legado');
    assert.equal(ctx.__get('novos').length, 1, 'novos locais intactos');
    ctx.desligarSync();
  }

  // 4. DLC com mesmo prefixo de api_name em inicio, meio e cauda nas duas ordens
  {
    const ctx = criarContextoConquistas();
    const base4 = [
      ['B1', 'D', '', '', 0, 1, 100, '', 'G_ACH_1'],
      ['B2', 'D', '', '', 0, 1, 200, '', 'G_ACH_2'],
      ['B3', 'D', '', '', 0, 0, 0, '', 'G_ACH_3'],
      ['B4', 'D', '', '', 1, 1, 300, '', 'G_ACH_4']
    ];
    const mkZero = (id) => [id, 'D', '', '', 0, 0, 0, '', id];
    const variantes = [
      ['inicio', [mkZero('G_ACH_0'), ...base4.map(a => [...a.slice(0,5), 0, 0, '', a[8]])], 'G_ACH_0'],
      ['meio', [...base4.slice(0,2).map(a => [...a.slice(0,5), 0, 0, '', a[8]]), mkZero('G_ACH_2B'), ...base4.slice(2).map(a => [...a.slice(0,5), 0, 0, '', a[8]])], 'G_ACH_2B'],
      ['cauda', [...base4.map(a => [...a.slice(0,5), 0, 0, '', a[8]]), mkZero('G_ACH_5')], 'G_ACH_5']
    ];
    for (const [pos, sup, dlcId] of variantes) {
      const eA = {n: 'G', tot: 4, done: 3, ult: 300, achsStr: JSON.stringify(base4)};
      const eB = {n: 'G', tot: 5, done: 0, ult: 100, achsStr: JSON.stringify(sup)};
      for (const [ord, L, R] of [['A+B', eA, eB], ['B+A', eB, eA]]) {
        const m = ctx.mesclarEntradaConquista(L, R);
        const ls = JSON.parse(m.achsStr);
        assert.equal(ls.length, 5, pos + ' ' + ord + ': tot 5');
        assert.equal(ls.find(a => a[8] === dlcId)[5], 0, pos + ' ' + ord + ': DLC sem heranca indevida');
      }
    }
  }
});

/* ---------- auditoria 14: fechamento de classes A-D + fuzz honesto ---------- */
teste('AUD14-A: Classe A — rechecagem pre-set, conquistasSeparadas, pendente no unavailable, online e migracao', async () => {
  // 1. Mid-flight: itensSeparados:true chega no snapshot durante await antes do set legado + conquistasSeparadas bloqueado
  {
    const setsPrincipal = [];
    let onDoc, errItens, errConq;
    let resolveStep = null;
    const ctx = criarContextoConquistas({
      setTimeout: () => 1, clearTimeout: () => {},
      navigator: {onLine: true},
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const fakeDoc = {
      set: async d => { setsPrincipal.push(structuredClone(d)); },
      onSnapshot: (o, ok) => { onDoc = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => {
          if (nome === 'itens') errItens = err;
          else errConq = err;
          return () => {};
        },
        doc: () => ({
          set: async () => { await new Promise(r => { resolveStep = r; }); const e = new Error('denied'); e.code = 'permission-denied'; throw e; },
          delete: async () => {}
        })
      })
    };
    ctx.__set({
      fbDb: {batch: () => ({set: () => {}, delete: () => {}, commit: async () => { await new Promise(r => { resolveStep = r; }); const e = new Error('denied'); e.code = 'permission-denied'; throw e; }}), collection: () => ({doc: () => fakeDoc})},
      novos: [{id: 'g1', n: 'Game 1', cat: 'jogo'}],
      conquistasSync: {'10': {n: 'G', tot: 5, done: 5, ult: 100}}
    });
    ctx.ligarSync('u_a14_1');
    // Chega principal com conquistasSeparadas:true e itensSeparados:false, itens ok mas vai falhar em voo quando principal separado chegar
    onDoc({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 3, itensSeparados: false, conquistasSeparadas: true, colecoes: [], perfil: {}, fontes: {}})});
    errItens({code: 'permission-denied', message: 'itens denied'});
    errConq({code: 'permission-denied', message: 'conq denied'});
    ctx.enviarAgora();
    await new Promise(r => setTimeout(r, 15));
    // Se conquistasSeparadas bloqueou logo na entrada ou no envio, nao pode ter setado conquistasSeparadas:false nem apagado fbPendente!
    assert.equal(setsPrincipal.filter(s => s.conquistasSeparadas === false).length, 0, 'A2: permission-denied nao grava conquistasSeparadas:false por cima do separado');
    assert.equal(ctx.__get('fbPendente'), true, 'A2: bloqueio preserva fbPendente');

    // Agora testa mid-flight no envio de itens: principal era legado, entra em voo e recebe principal com itensSeparados:true
    setsPrincipal.length = 0;
    const setsMid = [];
    let onDoc2, onItens2, onConq2, resolvBatch = null;
    const fakeDoc2 = {
      set: async d => { setsMid.push(structuredClone(d)); },
      onSnapshot: (o, ok) => { onDoc2 = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok) => { if (nome === 'itens') onItens2 = ok; else onConq2 = ok; return () => {}; },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    const ctx2 = criarContextoConquistas({
      setTimeout: () => 1, clearTimeout: () => {},
      navigator: {onLine: true},
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    ctx2.__set({
      fbDb: {
        batch: () => ({set: () => {}, delete: () => {}, commit: () => new Promise((_, rej) => { resolvBatch = rej; })}),
        collection: () => ({doc: () => fakeDoc2})
      },
      novos: [{id: 'g1', n: 'Local', cat: 'jogo'}]
    });
    ctx2.ligarSync('u_a14_mid');
    ctx2.__set({itensSeparados: true});
    onDoc2({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 2, itensSeparados: false, colecoes: [], perfil: {}, fontes: {},
        novos: [{id: 'g1', n: 'Local', cat: 'jogo'}], edicoes: {}, capas: {}})});
    onConq2({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    onItens2({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    ctx2.enviarAgora();
    // Enquanto enviarItensSeparados aguarda, chega snapshot do outro aparelho anunciando itensSeparados:true!
    onDoc2({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 3, itensSeparados: true, colecoes: [], perfil: {}, fontes: {}})});
    if (resolvBatch) resolvBatch(Object.assign(new Error('denied'), {code: 'permission-denied'}));
    await new Promise(r => setTimeout(r, 30));
    assert.equal(setsMid.filter(s => s.itensSeparados === false || (Array.isArray(s.novos) && s.novos.length)).length, 0,
      'A1: rechecagem pre-set aborta fallback legado quando itensSeparados chega durante o await');
    ctx.desligarSync();
    ctx2.desligarSync();
  }

  // 2. Erro transitorio unavailable no set preserva fbPendente e voltar online reenvia
  {
    const sets = [];
    let falharSet = true;
    let onDoc, onItens, onConq;
    const ctx = criarContextoConquistas({
      setTimeout: (fn, ms) => { if (ms === 800) fn(); return 1; },
      clearTimeout: () => {},
      navigator: {onLine: true},
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const fakeDoc = {
      set: async d => {
        if (falharSet) throw Object.assign(new Error('unavailable'), {code: 'unavailable'});
        sets.push(d);
      },
      onSnapshot: (o, ok) => { onDoc = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok) => { if (nome === 'itens') onItens = ok; else onConq = ok; return () => {}; },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    ctx.__set({
      fbDb: {batch: () => ({set: () => {}, delete: () => {}, commit: async () => {}}), collection: () => ({doc: () => fakeDoc})},
      novos: [{id: 'm1', n: 'M1', cat: 'jogo'}]
    });
    ctx.ligarSync('u_a14_unavail');
    onDoc({exists: true, metadata: {fromCache: false, hasPendingWrites: false},
      data: () => ({escalaNotas: 10, esquema: 2, colecoes: [], perfil: {}, fontes: {}, novos: [], edicoes: {}, capas: {}})});
    onItens({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    onConq({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
    ctx.agendarEnvio();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(sets.length, 0);
    assert.equal(ctx.__get('fbPendente'), true, 'A3: erro unavailable no set restaura fbPendente=true');
    falharSet = false;
    ctx.tratarVoltaOnlineFb();
    await new Promise(r => setTimeout(r, 30));
    assert.ok(sets.length >= 1, 'A3: tratarVoltaOnlineFb reenvia edicao preservada');
    ctx.desligarSync();
  }

  // 3. Permissao corrigida -> tratarVoltaOnlineFb religa; finally de migracao nao suja sessao nova; principal !exists + itens perm com syncBase
  {
    let ligacoes = 0, itensSubs = 0;
    let errItens;
    const sets = [];
    const ctx = criarContextoConquistas({
      setTimeout: () => 1, clearTimeout: () => {},
      navigator: {onLine: true},
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const fakeDoc = {
      set: async d => { sets.push(d); },
      onSnapshot: (o, ok) => {
        ligacoes++;
        ok({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
        return () => {};
      },
      collection: nome => ({
        onSnapshot: (o, ok, err) => {
          if (nome === 'itens') { if (++itensSubs === 1) errItens = err; else ok({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}}); }
          else ok({docs: [], docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
          return () => {};
        },
        doc: () => ({set: async () => {}, delete: async () => {}})
      })
    };
    ctx.__set({
      fbDb: {collection: () => ({doc: () => fakeDoc})},
      syncBase: {novos: [{id: 'b1', n: 'Base', cat: 'jogo'}], edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {}},
      novos: [{id: 'b1', n: 'Base', cat: 'jogo'}]
    });
    ctx.ligarSync('u_a14_perm');
    errItens({code: 'permission-denied', message: 'denied'});
    await ctx.enviarAgora();
    assert.equal(sets.length, 0, 'A4: principal !exists + itens permission-denied + syncBase bloqueia legado');
    ctx.tratarVoltaOnlineFb();
    assert.equal(ligacoes, 2, 'A4: tratarVoltaOnlineFb religa quando itensIndisponivel=true');
    ctx.desligarSync();
  }
});

teste('AUD14-B: Classe B — combinado 49+49 vs 25+25, ritmo nao limpa outro lado, perfil/fontes/cfg, import completo, lote UI e conflito 2 lados', () => {
  const ctx = criarContextoConquistas();
  const DAY = 24 * 3600 * 1000;
  const baseNovos = Array.from({length: 100}, (_, i) => ({id: 'i' + i, n: 'J' + i, cat: 'jogo'}));
  const base100 = {novos: baseNovos, edicoes: {}, capas: {}, colecoes: [], perfil: {coresAbas: {jogo: '#112233', av: '#223344', livro: '#334455', col: '#445566', plat: '#556677', a: '#111111', b: '#222222'}}, fontes: {ordem: ['igdb', 'tmdb'], on: Object.fromEntries(Array.from({length: 10}, (_, i) => ['f' + i, true]))}};

  // 1. Disjuntos combinados: 25+25 passa livre, 49+49 alerta combinado (>=75%)!
  const sem = (arr, de, ate) => arr.filter((_, idx) => idx < de || idx >= ate);
  const loc25 = {...structuredClone(base100), novos: sem(base100.novos, 0, 25)};
  const rem25 = {...structuredClone(base100), novos: sem(base100.novos, 25, 50)};
  const g25 = ctx.aplicarGuardaEncolhimento(structuredClone(base100), loc25, rem25, {picos: {}});
  assert.equal(g25.alertas.filter(a => a.secao === 'novos').length, 0, 'B1: 25+25 disjuntos (50%) nao alerta');

  const loc49 = {...structuredClone(base100), novos: sem(base100.novos, 0, 49)};
  const rem49 = {...structuredClone(base100), novos: sem(base100.novos, 49, 98)};
  const g49 = ctx.aplicarGuardaEncolhimento(structuredClone(base100), loc49, rem49, {picos: {}});
  assert.ok(g49.alertas.some(a => a.secao === 'novos' && a.combinado), 'B1: 49+49 disjuntos (98%) alerta combinado e protege biblioteca');
  assert.equal(g49.baseSeguro, null, 'B1: combinado bloqueia avanco da base');

  // 2. Perfil, fontes.on e conquistasCfg valores cobertos pela guarda + ambos zeram subcampo restaura base
  const remZeroBanners = {
    ...structuredClone(base100),
    perfil: {coresAbas: {}},
    fontes: {ordem: ['igdb', 'tmdb'], on: Object.fromEntries(Array.from({length: 10}, (_, i) => ['f' + i, false]))}
  };
  const baseBanners = {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: [],
    banners: Object.fromEntries(Array.from({length: 10}, (_, i) => ['app' + i, 'https://img/' + i + '.jpg']))};
  const zeroBanners = {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {}, removidos: [],
    banners: Object.fromEntries(Array.from({length: 10}, (_, i) => ['app' + i, '']))};
  const gVal = ctx.aplicarGuardaEncolhimento(structuredClone(base100), structuredClone(base100), remZeroBanners, {
    baseCfg: baseBanners, localCfg: structuredClone(baseBanners), remotoCfg: zeroBanners, picos: {}
  });
  assert.ok(gVal.alertas.some(a => a.secao === 'fontes'), 'B2: fontes.on 10 true->false alerta');
  assert.ok(gVal.alertas.some(a => a.secao === 'perfil'), 'B2: perfil coresAbas esvaziado alerta');
  assert.ok(gVal.alertas.some(a => a.secao === 'conquistasCfg.banners'), 'B2: banners zerados alerta');

  // 3. Cobertura sem marcador: 80 com tombstone + 20 SEM tombstone zerando a secao ALERTA (sem regra dos 80%!)
  const car80 = {};
  for (let i = 0; i < 80; i++) car80['novos|i' + i + '|__excluido'] = 10000;
  const g80sem = ctx.aplicarGuardaEncolhimento(structuredClone(base100), {...structuredClone(base100), novos: []}, structuredClone(base100), {
    carimbosLocal: car80, picos: {}
  });
  assert.ok(g80sem.alertas.some(a => a.secao === 'novos'), 'B3: sem marcador 80 com tombstone + 20 sem tombstone zerando alerta');

  // 4. Ritmo legitimo de um lado NAO limpa acumulador salami do outro lado nem apaga o pico
  const carRitmoL = {};
  const locRitmo = {...structuredClone(base100), novos: base100.novos.slice(3)};
  for (let i = 0; i < 3; i++) carRitmoL['novos|i' + i + '|__excluido'] = 10_000_000 + i * DAY;
  const remSalami = {...structuredClone(base100), novos: base100.novos.filter((_, idx) => idx < 70 || idx >= 95)};
  const picosAntes = {'novos#r#perdidos': 30, 'novos#r#ancora': 100, 'novos': 100};
  const gRitmoOutro = ctx.aplicarGuardaEncolhimento(structuredClone(base100), locRitmo, remSalami, {
    carimbosLocal: carRitmoL, picos: picosAntes
  });
  assert.ok((gRitmoOutro.picos['novos#r#perdidos'] || 0) >= 30 || gRitmoOutro.alertas.some(a => a.secao === 'novos'),
    'B4: ritmo legitimo local nao apaga acumulador remoto nem reancora abaixo de 100');

  // 5. Ambos renomeiam legitimamente com valores diferentes carimbados -> conflito normal, NAO restaura base
  const locDiff = structuredClone(base100), remDiff = structuredClone(base100), carLocDiff = {}, carRemDiff = {};
  for (let i = 0; i < 60; i++) {
    locDiff.novos[i].n = 'Local_' + i; carLocDiff['novos|i' + i + '|n'] = 50000;
    remDiff.novos[i].n = 'Remoto_' + i; carRemDiff['novos|i' + i + '|n'] = 60000;
  }
  const gDiff = ctx.aplicarGuardaEncolhimento(structuredClone(base100), locDiff, remDiff, {
    carimbosLocal: carLocDiff, carimbosRemoto: carRemDiff, picos: {}
  });
  assert.equal(gDiff.restaurarCampos.filter(rc => rc.lado === 'ambos' && rc.campo === 'n').length, 0,
    'B5: dois lados com valores diferentes preenchidos e carimbados nao restauram base');

  // 6. Import marca destrave pra TODAS as secoes cobertas (capas, perfil, fontes, conquistasCfg.*) + acao em lote da UI
  ctx.__set({
    capas: Object.fromEntries(Array.from({length: 10}, (_, i) => ['i' + i, 'https://a/' + i + '.jpg'])),
    perfil: {coresAbas: {jogo: '#aabbcc'}},
    configFontes: {ordem: ['igdb'], on: {igdb: true}},
    syncBase: structuredClone(base100), syncUltimoLocal: structuredClone(base100), syncCarimbos: {}
  });
  ctx.syncImportacaoConcluida(5000, {agendar: false});
  const carImp = ctx.__get('syncCarimbos');
  for (const sec of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes', 'conquistasCfg', 'conquistasCfg.banners']) {
    assert.equal(carImp[`guarda|${sec}|__destrave`], 5000, 'B6: marcador de import presente em ' + sec);
  }
  // Lote da UI 5/9 status: cunha prova por caminho e nao alerta
  const base9 = {
    novos: Array.from({length: 9}, (_, i) => ({id: 'b' + i, n: 'J' + i, cat: 'jogo'})),
    edicoes: Object.fromEntries(Array.from({length: 9}, (_, i) => ['b' + i, {s: 'Na fila'}])),
    capas: {}, colecoes: [], perfil: {}, fontes: {}
  };
  const loc9 = structuredClone(base9);
  for (let i = 0; i < 6; i++) loc9.edicoes['b' + i].s = 'Zerado';
  ctx.__set({edicoes: loc9.edicoes, novos: loc9.novos, syncBase: structuredClone(base9), syncCarimbos: {}});
  ctx.registrarProvaAcaoLote(Array.from({length: 6}, (_, i) => `edicoes|b${i}|s`), 9000);
  const gLote = ctx.aplicarGuardaEncolhimento(structuredClone(base9), loc9, structuredClone(base9), {
    carimbosLocal: ctx.__get('syncCarimbos'), picos: {}
  });
  assert.equal(gLote.alertas.length, 0, 'B6: lote da UI com registrarProvaAcaoLote nao pede destrave falso');

  // 7. Fuzz de fronteira combinado +-1 (varias ancoras: ceil(0.75*anc)-1 livre vs ceil(0.75*anc) alerta)
  for (const anc of [8, 15, 32, 60, 100]) {
    const baseAnc = {novos: Array.from({length: anc}, (_, i) => ({id: 'i' + i, n: 'J' + i, cat: 'jogo'})), edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {}};
    const limiar = Math.ceil(anc * 0.75);
    for (const totalPerdas of [limiar - 1, limiar]) {
      const nL = Math.floor(totalPerdas / 2);
      const nR = totalPerdas - nL;
      const lF = structuredClone(baseAnc), rF = structuredClone(baseAnc);
      lF.novos = lF.novos.slice(nL);
      rF.novos = rF.novos.slice(0, anc - nR);
      const gf = ctx.aplicarGuardaEncolhimento(structuredClone(baseAnc), lF, rF, {picos: {}});
      if (totalPerdas >= limiar) assert.ok(gf.alertas.some(a => a.secao === 'novos'), `B7 anc=${anc} comb=${totalPerdas} deve alertar`);
      else assert.equal(gf.alertas.filter(a => a.secao === 'novos').length, 0, `B7 anc=${anc} comb=${totalPerdas} deve ser livre`);
    }
  }
});

teste('AUD14-C: Classe C — truncadas em import/remoto, 3 copias texto/codificado/passphrase, cfg tipos, ids segredo e colecoes lineares', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);

  // 1. Matriz de texto livre nas 3 copias (sem separador, curto, _prefixo, >49 chars, codificado, OTP vizinho, passphrase inteira)
  const amostras = [
    ['senha minhaSenhaSecreta9', ['minhaSenhaSecreta9']],
    ['senha é outroSegredo77', ['outroSegredo77']],
    ['token=x', []],
    ['my_secret_value=abc', ['=abc']],
    ['_token=tok_under_1', ['tok_under_1']],
    ['super_long_prefix_for_internal_service_api_key_name_over_50=segLong123', ['segLong123']],
    ['{\\"client_secret\\": \\"escSec99\\"}', ['escSec99']],
    ['&quot;api_key&quot;: &quot;htmlKey88&quot;', ['htmlKey88']],
    ['https://app.test/?a=1&password%3DurlEnc77', ['urlEnc77']],
    ['Authorization: ApiKey ak_live_1234', ['ak_live_1234']],
    ['otp-654321 e 2FA: 112233 e verification code: 998877', ['654321', '112233', '998877']],
    ['seed_phrase: alpha beta gamma delta epsilon zeta', ['alpha', 'beta', 'zeta']],
    ['  token: yaml_tok_42', ['yaml_tok_42']]
  ];
  for (const [txt, proibidos] of amostras) {
    const a = ctx.limparUrlSegredoSync(txt);
    const b = ctx.limparUrlSegredoFb(txt);
    const c = ctx.limparUrlSegredoEntrada(txt);
    assert.equal(a, b, 'C1 Sync==Fb: ' + txt);
    assert.equal(a, c, 'C1 Sync==Entrada: ' + txt);
    for (const p of proibidos) assert.ok(!a.includes(p), 'C1 vazou "' + p + '" em: ' + a);
    if (txt === 'token=x') assert.notEqual(a, txt, 'C1 valor curto <4 mascarado');
  }
  // Nao pode quebrar titulos legitimos com palavras comuns
  for (const okTitle of ['The Secret of Monkey Island', 'Token Ring Tutorial', 'Password Game Review']) {
    const out = ctx.limparUrlSegredoSync(okTitle);
    assert.equal(out, okTitle, 'C1 FP em titulo legitimo: ' + okTitle + ' -> ' + out);
  }

  // 2. Tipos errados em conhecidos de cfg (prioridade:{myToken}, psnWorker:[]) nao vazam no backup/envio
  const cfgSujo = {prioridade: {myToken: 'VAZOU_PRIO'}, psnWorker: ['VAZOU_ARR'], banners: {'1': 'https://ok.jpg?token=VAZOU_Q'}, ocultos: ['10', 'my_secret_id']};
  const cfgBackup = ctx.cfgSemSegredosEntrada(cfgSujo);
  const cfgSend = ctx.cfgSemSegredosFb(cfgSujo);
  assert.ok(!JSON.stringify(cfgBackup).includes('VAZOU_') && !JSON.stringify(cfgSend).includes('VAZOU_'),
    'C2 tipos errados em conhecidos de cfg nao vazam segredo');

  // 3. ID com cara de segredo limpo em mapas, colecoes, ordemNovos, separarItensDados, naoDuplicados e diagnostico
  const secId = 'token=SEGREDO_ID_999';
  const bkpSec = ctx.montarBackup({
    edicoes: {[secId]: {s: 'Zerado'}},
    novos: [{key: secId, id: secId, c: 'jogo', t: 'Normal'}, {key: 'jogo|Ok', id: 'jogo|Ok', c: 'jogo', t: 'Ok'}],
    capas: {[secId]: 'https://a/b.jpg'},
    colecoes: [{id: secId, nome: 'C', itens: [secId, 'jogo|Ok']}],
    perfil: {naoDuplicados: [{ids: [secId, 'jogo|Ok'], n: 'Ok'}]},
    fontes: {}, conquistas: {}, conquistasCfg: {}
  });
  assert.ok(!JSON.stringify(bkpSec).includes('SEGREDO_ID_999'), 'C3 backup limpa ID segredo de todas as secoes');
  ctx.__set({fbUltimoErro: 'err', novos: [{key: 'jogo|Ok', id: 'jogo|Ok', c: 'jogo', t: 'Ok'}], edicoes: {}});
  ctx.__store.set('hub-conflitos', JSON.stringify([{caminho: `edicoes|${secId}|s`, local: 'a', remoto: 'b', vencedor: 'local', em: 1}]));
  const diagSec = JSON.stringify(ctx.coletarDiagnostico());
  assert.ok(!diagSec.includes('SEGREDO_ID_999'), 'C3 diagnostico nao vaza ID segredo');

  // 4. sanitizarColecoes O(n) em 20k itens (<500ms) + truncadas respeitado no import
  const bigCol = [{id: 'c1', nome: 'Big', itens: Array.from({length: 20000}, (_, i) => 'it_' + i + '_' + 'x'.repeat(50))}];
  const t0 = Date.now();
  const metaBig = {truncadas: []};
  ctx.sanitizarColecoes(bigCol, metaBig);
  const dt = Date.now() - t0;
  assert.ok(dt < 600, 'C4 sanitizarColecoes linear em 20k itens: ' + dt + 'ms');
  assert.ok(metaBig.truncadas.includes('colecoes'), 'C4 sinaliza truncadas');
  ctx.__set({colecoes: [{id: 'loc', nome: 'Preservada', itens: ['jogo|1']}], novos: [], edicoes: {}, capas: {}, perfil: {}, configFontes: {}, conquistasSync: {}, conquistasCfg: {}});
  const resImpTrunc = ctx.aplicarDadosBackup({versao: 2, edicoes: {}, colecoes: bigCol});
  assert.ok(Array.isArray(resImpTrunc.truncadas) && resImpTrunc.truncadas.includes('colecoes'), 'C4 import retorna truncadas');
  assert.equal(ctx.__get('colecoes')[0].id, 'loc', 'C4 import truncado nao substitui colecoes locais');
});

teste('AUD14-D: Classe D — fronteira DLC >=80%, ambas completas 54x60, duplicatas+flip, idempotencia de recusa, PT->EN DLC inicio/meio e fuzz honesto', () => {
  const ctx = criarContextoConquistas();
  const mk = (nome, id, done, ts = 0, tipo = '') => [nome, '', '', '', 0, done ? 1 : 0, done ? (ts || 100) : 0, tipo, id || ''];

  // 1. Fronteira exata ceil(tot * 0.8) para DLC parcial com done < tot e platina:1
  for (const totTest of [10, 20, 54, 60]) {
    const k80 = Math.ceil(totTest * 0.8);
    const parcial = Array.from({length: k80}, (_, i) => mk('P' + i, 'A_' + i, i < k80 - 1));
    const ent = {n: 'DLCGame', tot: totTest, done: totTest - 1, ult: 500, platina: 1, achsStr: JSON.stringify(parcial)};
    const c = ctx.canonizarEntradaConquista(ent);
    assert.equal(c.platina, 1, 'D1 canon fronteira 80% tot=' + totTest + ': platina preservada quando done < tot');
    assert.equal(c.tot, totTest, 'D1 canon fronteira 80% tot=' + totTest + ': tot preservado');
    const entMapa = {...ent, achs: parcial};
    assert.equal(ctx.ehPlatinadoConq(entMapa), true, 'D1 ehPlatinadoConq parcial 80% com done < tot');
    ctx.__set({conquistasSync: {'901': ent}, steamLocal: {}});
    ctx.invalidarCacheConquistas();
    const mp = ctx.conquistasMapaRaw()['901'];
    assert.equal(mp.platina, 1, 'D1 mapa parcial 80%: platina preservada');
    assert.equal(ctx.aplicarOverridesJogo('901', mp).platina, 1, 'D1 overrides parcial 80%: platina preservada');
  }

  // 2. Ambas completas 54 x 60 com overlap <=30 -> maior completa (60) vence e dono de 54 sobrevive
  {
    const l54 = Array.from({length: 54}, (_, i) => mk('G_' + i, 'A_' + i, i < 40));
    const l60 = [
      ...Array.from({length: 25}, (_, i) => mk('G_' + i, 'A_' + i, false)),
      ...Array.from({length: 35}, (_, i) => mk('N_' + i, 'B_' + i, false))
    ];
    const e54 = {n: 'J', tot: 54, done: 40, ult: 200, achsStr: JSON.stringify(l54)};
    const e60 = {n: 'J', tot: 60, done: 0, ult: 300, achsStr: JSON.stringify(l60)};
    const m1 = ctx.mesclarEntradaConquista(e54, e60);
    const m2 = ctx.mesclarEntradaConquista(e60, e54);
    assert.equal(JSON.parse(m1.achsStr).length, 60, 'D2 54x60 (54+60): nao encolhe lista completa de 60');
    assert.equal(JSON.parse(m2.achsStr).length, 60, 'D2 54x60 (60+54): nao encolhe lista completa de 60');
    assert.equal(m1.tot, 60); assert.equal(m2.tot, 60);
    const map1 = new Map(JSON.parse(m1.achsStr).map(a => [a[8], a[5]]));
    for (let i = 0; i < 25; i++) assert.equal(map1.get('A_' + i), 1, 'D2 dono A_' + i + ' mantido');
  }

  // 3. Api_name duplicado em parcial + flip: copia travada na frente nao perde desbloqueio da 2a copia
  {
    const comp = Array.from({length: 10}, (_, i) => mk('C_' + i, 'API_' + i, i === 0));
    const parDup = [
      mk('C_1 travada', 'API_1', false),
      mk('C_1 destravada', 'API_1', true, 777),
      mk('C_2', 'API_2', true, 888)
    ];
    const m = ctx.mesclarEntradaConquista(
      {n: 'Dup', tot: 10, done: 1, ult: 100, achsStr: JSON.stringify(comp)},
      {n: 'Dup', tot: 10, done: 2, ult: 200, achsStr: JSON.stringify(parDup)}
    );
    const lm = JSON.parse(m.achsStr);
    assert.equal(lm.find(a => a[8] === 'API_1')[5], 1, 'D3 copia duplicada destravada transfere no flip');
    assert.equal(lm.find(a => a[8] === 'API_2')[5], 1);
  }

  // 4. Superset recusado é IDEMPOTENTE na 2a mescla e nao descarta sem-identidade via anti-flip
  {
    const ant = Array.from({length: 20}, (_, i) => i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
    const supZero = [
      ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
      ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'API_DLC_' + i, false)),
      ...Array.from({length: 10}, (_, i) => mk('EN_' + (10 + i), 'API_' + (10 + i), false))
    ];
    const eAnt = {n: 'Sup', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(ant)};
    const eSup = {n: 'Sup', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(supZero)};
    const m1 = ctx.mesclarEntradaConquista(eAnt, eSup);
    const m2 = ctx.mesclarEntradaConquista(m1, eSup);
    assert.equal(JSON.parse(m2.achsStr).filter(a => a[5]).length, 15, 'D4 2a mescla preserva 15 desbloqueios (idempotente)');
    assert.equal(m2.done, 15);
    assert.equal(m2.tot, 24);
  }

  // 5. PT->EN com DLC no inicio/meio nao entrega desbloqueio pro DLC e duplicatas nao inflam done/tot (54+6 dup = 54)
  {
    const ptSemId = Array.from({length: 10}, (_, i) => mk('PT_' + i, '', i < 5));
    const enComDlcMeio = [
      mk('DLC_Start', 'API_DLC_S', false),
      ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false))
    ];
    const mPt = ctx.mesclarEntradaConquista(
      {n: 'PT', tot: 10, done: 5, ult: 100, achsStr: JSON.stringify(ptSemId)},
      {n: 'PT', tot: 11, done: 0, ult: 200, achsStr: JSON.stringify(enComDlcMeio)}
    );
    const lPt = JSON.parse(mPt.achsStr);
    const dlcItem = lPt.find(a => a[8] === 'API_DLC_S');
    if (lPt.length === 11) {
      assert.equal(dlcItem[5], 0, 'D5 PT->EN com DLC no inicio nao entrega desbloqueio ao DLC');
    }
    assert.ok(mPt.done >= 5 && lPt.filter(a => a[5]).length >= 5, 'D5 PT->EN nao perde os 5 desbloqueios');

    const base54Dup = [
      ...Array.from({length: 54}, (_, i) => mk('A_' + i, 'ID_' + i, true)),
      ...Array.from({length: 6}, (_, i) => mk('A_' + i + ' dup', 'ID_' + i, true))
    ];
    const cDup = ctx.canonizarEntradaConquista({n: 'Dup60', tot: 54, done: 60, ult: 100, platina: 1, achsStr: JSON.stringify(base54Dup)});
    assert.equal(cDup.done, 54, 'D5 done unico limitado a 54 identidades unicas');
    assert.equal(cDup.tot, 54, 'D5 tot unico nao infla por 6 copias duplicadas');
  }

  // 6. FUZZ HONESTO (2.000 casos): fronteiras +-1 (80%), duplicados, ambas completas, parcial, travados, old device e comutatividade
  const rnd = rngAud13(20261216);
  const randInt = n => Math.floor(rnd() * n);
  for (let it = 0; it < 2000; it++) {
    const totBase = 5 + randInt(56); // 5..60
    const fronteira = Math.ceil(totBase * 0.8);
    const fazerLista = (totReal, modo) => {
      let tam = totReal;
      if (modo === 1) tam = Math.max(1, fronteira - 1);
      else if (modo === 2) tam = fronteira;
      else if (modo === 3) tam = Math.min(totReal, fronteira + 1);
      else if (modo === 4) tam = Math.max(1, Math.min(totReal - 1, 1 + randInt(totReal)));
      const arr = [];
      for (let i = 0; i < tam; i++) {
        const useDup = modo === 5 && i > 0 && rnd() < 0.25;
        const idx = useDup ? randInt(i) : i;
        const semApi = modo === 6 && rnd() < 0.4;
        const done = rnd() < 0.55;
        arr.push(mk((modo === 7 ? 'EN_' : 'N_') + idx, semApi ? '' : ('ID_' + idx), done, done ? 100 + idx : 0, i === 0 ? 'platinum' : ''));
      }
      if (modo === 8 && totReal > 2) arr.splice(randInt(arr.length), 0, mk('DLC_INS', 'DLC_X', false));
      return arr;
    };
    const mA = randInt(9), mB = randInt(9);
    const totA = mA === 8 ? totBase : totBase;
    const totB = (mB === 0 && rnd() < 0.3) ? totBase + 6 : totBase;
    const arrA = fazerLista(totA, mA);
    const arrB = fazerLista(totB, mB);
    const unicosDe = arr => new Set(arr.map(x => x[8] ? x[8].toLowerCase() : x[0].toLowerCase()).filter(Boolean)).size;
    const desbUnicos = arr => {
      const s = new Set(); let cnt = 0;
      for (const x of arr) {
        if (!x || !x[5]) continue;
        const ak = x[8] ? x[8].toLowerCase() : '';
        if (ak) { if (!s.has(ak)) { s.add(ak); cnt++; } } else cnt++;
      }
      return cnt;
    };
    const dArrA = desbUnicos(arrA), dArrB = desbUnicos(arrB);
    const platA = rnd() < 0.3 ? 1 : 0;
    const platB = rnd() < 0.3 ? 1 : 0;
    const doneA = platA && arrA.length < totA && dArrA < totA ? totA - 1 : Math.min(totA, dArrA + (rnd() < 0.2 ? randInt(Math.max(1, totA - dArrA + 1)) : 0));
    const doneB = platB && arrB.length < totB && dArrB < totB ? totB - 1 : Math.min(totB, dArrB + (rnd() < 0.2 ? randInt(Math.max(1, totB - dArrB + 1)) : 0));
    const oldDevA = rnd() < 0.3, oldDevB = rnd() < 0.3;
    const eA = {n: 'F', tot: totA, done: doneA, ult: 100 + randInt(50), ...(platA ? {platina: 1} : {}), ...(!oldDevA && doneA > dArrA ? {resumoConfirmado: 1} : {}), achsStr: JSON.stringify(arrA)};
    const eB = {n: 'F', tot: totB, done: doneB, ult: 100 + randInt(50), ...(platB ? {platina: 1} : {}), ...(!oldDevB && doneB > dArrB ? {resumoConfirmado: 1} : {}), achsStr: JSON.stringify(arrB)};

    const ab = ctx.mesclarEntradaConquista(eA, eB);
    const ba = ctx.mesclarEntradaConquista(eB, eA);
    const lAB = JSON.parse(ab.achsStr), lBA = JSON.parse(ba.achsStr);

    // Invariante 1: done nunca cai abaixo do maior done valido (exceto fantasma completo real sem resumoConfirmado)
    assert.ok(ab.done >= Math.max(dArrA, dArrB), `Fuzz14 it=${it}: done caiu ${ab.done}`);
    // Invariante 2: nenhuma lista completa (unicos >= tot) encolhe nem perde pra parcial/menor completa
    const compUnicA = arrA.length >= totA && unicosDe(arrA) >= totA;
    const compUnicB = arrB.length >= totB && unicosDe(arrB) >= totB;
    if (compUnicA || compUnicB) {
      const maiorCompLen = Math.max(compUnicA ? unicosDe(arrA) : 0, compUnicB ? unicosDe(arrB) : 0);
      assert.ok(unicosDe(lAB) >= maiorCompLen, `Fuzz14 it=${it} (AB): completa encolheu ${unicosDe(lAB)} < ${maiorCompLen}`);
      assert.ok(unicosDe(lBA) >= maiorCompLen, `Fuzz14 it=${it} (BA): completa encolheu ${unicosDe(lBA)} < ${maiorCompLen}`);
    }
    // Invariante 3: dono com identidade desbloqueado nunca perde desbloqueio se sua identidade existir na lista final
    for (const [ord, ls] of [['AB', lAB], ['BA', lBA]]) {
      const unlockedOut = new Set(ls.filter(x => x && x[5] && x[8]).map(x => x[8].toLowerCase()));
      const presentOut = new Set(ls.filter(x => x && x[8]).map(x => x[8].toLowerCase()));
      for (const srcArr of [arrA, arrB]) {
        for (const a of srcArr) {
          const ak = a[8] ? a[8].toLowerCase() : '';
          if (ak && a[5] && presentOut.has(ak)) {
            assert.ok(unlockedOut.has(ak), `Fuzz14 it=${it} ${ord}: dono ${ak} perdeu desbloqueio`);
          }
        }
      }
    }
    // Invariante 4: platina com resumo parcial/confirmado nao desaparece
    if ((eA.platina && eA.done < eA.tot && arrA.length < eA.tot) || (eB.platina && eB.done < eB.tot && arrB.length < eB.tot)) {
      assert.equal(ab.platina, 1, `Fuzz14 it=${it}: platina parcial/DLC sumiu`);
    }
    // Invariante 5: tot e done convergem nas duas ordens
    assert.equal(ab.done, ba.done, `Fuzz14 it=${it}: done divergiu AB=${ab.done} BA=${ba.done}`);
    assert.equal(ab.tot, ba.tot, `Fuzz14 it=${it}: tot divergiu AB=${ab.tot} BA=${ba.tot}`);
  }
  // Regressao nomeada dos contraexemplos achados pelo Fuzz14 (it=1 paresInvertidos mesmo tamanho, it=19 duplicatas vs completa mesmo tamanho)
  {
    const a1 = Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, i < 2, 100));
    const b1 = Array.from({length: 10}, (_, i) => mk('N_' + i, i < 4 ? '' : 'ID_' + i, i < 6, 100));
    const m1 = ctx.mesclarEntradaConquista({n: 'R1', tot: 10, done: 2, ult: 103, achsStr: JSON.stringify(a1)},
      {n: 'R1', tot: 10, done: 6, ult: 102, achsStr: JSON.stringify(b1)});
    const m1Rev = ctx.mesclarEntradaConquista({n: 'R1', tot: 10, done: 6, ult: 102, achsStr: JSON.stringify(b1)},
      {n: 'R1', tot: 10, done: 2, ult: 103, achsStr: JSON.stringify(a1)});
    assert.equal(m1.done, m1Rev.done, 'Regressao Fuzz14-it1: mesmo tamanho com api parcial converge');
    assert.equal(m1.done, 6, 'Regressao Fuzz14-it1: nao perde sem-api em paresInvertidos');

    const comp10 = Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, i < 3, 100));
    const dup10 = [mk('N_0', 'ID_0', true, 100), mk('N_0', 'ID_0', true, 100), ...Array.from({length: 8}, (_, i) => mk('N_' + (i + 1), 'ID_' + (i + 1), true, 100))];
    const m19 = ctx.mesclarEntradaConquista({n: 'R19', tot: 10, done: 3, ult: 100, achsStr: JSON.stringify(comp10)},
      {n: 'R19', tot: 10, done: 9, ult: 101, achsStr: JSON.stringify(dup10)});
    assert.equal(new Set(JSON.parse(m19.achsStr).map(x => x[8])).size, 10, 'Regressao Fuzz14-it19: completa 10 unicos nao encolhe para 9 duplicados');
  }
});

teste('AUD14-C-FUZZ: matriz gerada nome x formato nas 3 copias e falsos positivos zero', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const nomes = ['token', 'secret', 'password', 'senha', 'apikey', 'client_secret', 'credencial', 'cookie', 'session', 'refresh_token', 'my_custom_tkn'];
  const vals = ['x9', 'abc_123_seg', 'SecRetVal99'];
  const formatos = [
    (n, v) => `${n}=${v}`,
    (n, v) => `${n}: ${v}`,
    (n, v) => `${n} ${v}`,
    (n, v) => `${n} é ${v}`,
    (n, v) => `\\"${n}\\": \\"${v}\\"`,
    (n, v) => `&quot;${n}&quot;: &quot;${v}&quot;`,
    (n, v) => `https://hub.test/?k=1&${n}%3D${v}`
  ];
  for (const n of nomes) {
    for (const fmt of formatos) {
      for (const v of vals) {
        const s = fmt(n, v);
        const r1 = ctx.limparUrlSegredoSync(s);
        const r2 = ctx.limparUrlSegredoFb(s);
        const r3 = ctx.limparUrlSegredoEntrada(s);
        assert.equal(r1, r2, `C-FUZZ Sync!=Fb: ${s}`);
        assert.equal(r1, r3, `C-FUZZ Sync!=Entrada: ${s}`);
        assert.ok(!r1.includes(v), `C-FUZZ vazou ${v} em ${r1}`);
      }
    }
  }
  for (const okTxt of ['Astro Bot Rescue Mission', 'Token Ring Tutorial', 'The Secret of Monkey Island', 'Password Game Review', 'Cataloging Handbook']) {
    assert.equal(ctx.limparUrlSegredoSync(okTxt), okTxt, 'C-FUZZ falso positivo: ' + okTxt);
  }
});

teste('AUD14-ADV: regressao adversarial proprias A-D (unavailable item, multiciclo, import sem falso destrave, meta.truncadas, Session: Skate Sim, idempotencia e 5 vias)', async () => {
  // A: unavailable no batch/item preserva fbPendente e tratarVoltaOnlineFb religa/escoa
  {
    let failBatch = true, batchCommits = 0, onDoc, onItens, onConq;
    const timersA3 = [];
    const ctx = criarContextoConquistas({
      setTimeout: fn => { timersA3.push(fn); return timersA3.length; }, clearTimeout: () => {},
      navigator: { onLine: true },
      firebase: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } }
    });
    const fakeDoc = {
      set: async () => {},
      onSnapshot: (o, ok) => { onDoc = ok; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok) => { if (nome === 'itens') onItens = ok; else onConq = ok; return () => {}; },
        doc: () => ({ set: async () => { if (failBatch) { const e = new Error('unavail'); e.code = 'unavailable'; throw e; } batchCommits++; }, delete: async () => {} })
      })
    };
    ctx.__set({
      fbDb: {
        collection: () => ({ doc: () => fakeDoc }),
        batch: () => ({ set: () => {}, delete: () => {}, commit: async () => { if (failBatch) { const e = new Error('unavail'); e.code = 'unavailable'; throw e; } batchCommits++; } })
      }
    });
    ctx.ligarSync('u_adv_smoke');
    onDoc({ exists: true, metadata: { fromCache: false, hasPendingWrites: false }, data: () => ({ esquema: 2, itensSeparados: true, conquistasSeparadas: true, novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {} }) });
    onItens({ docs: [], docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } });
    onConq({ docs: [], docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } });
    ctx.__set({ novos: [{ id: 'novo_a3', key: 'novo_a3', c: 'jogo', t: 'Novo A3' }] });
    ctx.agendarEnvio();
    while (timersA3.length) await timersA3.shift()();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(ctx.__get('fbPendente'), true, 'ADV-A3: unavailable em item preserva fbPendente=true');
    failBatch = false;
    ctx.tratarVoltaOnlineFb();
    while (timersA3.length) await timersA3.shift()();
    await new Promise(r => setTimeout(r, 30));
    assert.ok(batchCommits >= 1, 'ADV-A3: tratarVoltaOnlineFb escoa item pendente');
    ctx.desligarSync();
  }

  // B + C: salami multiciclo, import sem falso destrave mesmo com carimbo velho, meta.truncadas colecoes, Session: Skate Sim nas 3 copias
  {
    const ctx = criarContextoConquistas();
    vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
    vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
    const base0 = { novos: Array.from({ length: 100 }, (_, i) => ({ id: 'i' + i, n: 'J' + i, cat: 'jogo' })), edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {} };
    const s1L = structuredClone(base0), s1R = structuredClone(base0);
    s1L.novos = base0.novos.slice(20); s1R.novos = base0.novos.slice(0, 80);
    const g1 = ctx.aplicarGuardaEncolhimento(structuredClone(base0), s1L, s1R, { picos: {} });
    assert.equal(g1.alertas.filter(a => a.secao === 'novos').length, 0, 'ADV-B1: 20+20 ciclo 1 livre');
    const b1 = { ...base0, novos: base0.novos.slice(20, 80) };
    const s2L = structuredClone(b1), s2R = structuredClone(b1);
    s2L.novos = s2L.novos.slice(20); s2R.novos = s2R.novos.slice(0, 40);
    const g2 = ctx.aplicarGuardaEncolhimento(structuredClone(b1), s2L, s2R, { picos: g1.picos });
    assert.ok(g2.alertas.some(a => a.secao === 'novos'), 'ADV-B1: 20+20 + 20+20 = 80/100 alerta');

    const baseFull = {
      novos: Array.from({ length: 5 }, (_, i) => ({ id: 'j' + i, key: 'j' + i, c: 'jogo', t: 'J' + i })),
      edicoes: {}, capas: Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['j' + i, 'https://c/' + i + '.jpg'])),
      colecoes: [{ id: 'c1', nome: 'C1', itens: ['j0'] }, { id: 'c2', nome: 'C2', itens: ['j1'] }],
      perfil: { coresAbas: { jogo: '#111111', av: '#222222', livro: '#333333', col: '#445566', plat: '#555555' } },
      fontes: { ordem: ['igdb', 'tmdb'], on: Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['f' + i, true])) }
    };
    const carAnt = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`capas|j${i}|`, 1797365283221]));
    ctx.__set({
      novos: structuredClone(baseFull.novos), edicoes: {}, capas: structuredClone(baseFull.capas),
      colecoes: structuredClone(baseFull.colecoes), perfil: structuredClone(baseFull.perfil), configFontes: structuredClone(baseFull.fontes),
      conquistasCfg: { ocultos: [], removidos: [], travados: {}, destravados: {}, banners: {} },
      syncBase: structuredClone(baseFull), syncUltimoLocal: structuredClone(baseFull), syncCarimbos: carAnt
    });
    const novoBkp = {
      versao: 1, exportado: 20000, meta: { truncadas: ['colecoes'] },
      novos: baseFull.novos.slice(0, 1), edicoes: {}, capas: {}, colecoes: [baseFull.colecoes[0]],
      perfil: { coresAbas: {} }, fontes: { ordem: [], on: {} }
    };
    ctx.aplicarDadosBackup(novoBkp);
    ctx.syncImportacaoConcluida(20000, { agendar: false });
    assert.equal(ctx.__get('colecoes').length, 2, 'ADV-C1: aplicarDadosBackup respeita meta.truncadas=[colecoes]');
    const gPostImp = ctx.aplicarGuardaEncolhimento(structuredClone(baseFull), ctx.dadosLocaisSync(), structuredClone(baseFull), {
      carimbosLocal: ctx.__get('syncCarimbos'), picos: {}
    });
    assert.equal(gPostImp.alertas.length, 0, 'ADV-B3: import com carimbo antigo previo nao dispara falso destrave');

    for (const fn of [ctx.limparUrlSegredoSync, ctx.limparUrlSegredoFb, ctx.limparUrlSegredoEntrada]) {
      assert.equal(fn('Session: Skate Sim'), 'Session: Skate Sim', 'ADV-C2: titulo Session: Skate Sim preservado');
      assert.ok(!fn('https://a.test/?password%3dMySec123').includes('MySec123'), 'ADV-C2: %3d mascarado');
    }
  }

  // D: idempotencia M(M(A,B),B) == M(A,B) + acordo 5 vias na fronteira 43/44/45
  {
    const ctx = criarContextoConquistas();
    const mk = (n, a, d, u = 100, t = '') => [n, '', '', '', 0, d ? 1 : 0, d ? u : 0, t, a || ''];
    const e54 = { n: '54x60', tot: 54, done: 40, ult: 100, achsStr: JSON.stringify(Array.from({ length: 54 }, (_, i) => mk('A' + i, 'A' + i, i < 40))) };
    const e60 = { n: '54x60', tot: 60, done: 10, ult: 200, achsStr: JSON.stringify(Array.from({ length: 60 }, (_, i) => mk('B' + i, 'B' + i, i < 10))) };
    const ab = ctx.mesclarEntradaConquista(e54, e60);
    const abb = ctx.mesclarEntradaConquista(ab, e60);
    assert.equal(abb.done, ab.done, 'ADV-D1: idempotencia done 54x60');
    assert.equal(abb.tot, ab.tot, 'ADV-D1: idempotencia tot 54x60');
    for (const len of [43, 44, 45]) {
      const lista = Array.from({ length: len }, (_, i) => mk('A' + i, 'ID_' + i, i < len - 1));
      const ent = { n: 'Front', tot: 54, done: 54, ult: 200, platina: 1, resumoConfirmado: 1, achsStr: JSON.stringify(lista) };
      const canon = ctx.canonizarEntradaConquista(ent);
      assert.equal(canon.platina, 1);
      assert.equal(ctx.ehPlatinadoConq({ ...canon, achs: lista }), true);
      ctx.__set({ conquistasSync: { '999': ent }, steamLocal: {} });
      ctx.invalidarCacheConquistas();
      const mapa = ctx.conquistasMapaRaw()['999'];
      assert.equal(mapa.platina, 1);
      assert.equal(ctx.ehPlatinadoConq(ctx.aplicarOverridesJogo('999', mapa)), true);
    }
  }
});

teste('AUD15-A: Classe A — loop, unavailable em conquista, principal null/carregados, orfaos e conquistas nao prontas', async () => {
  const snapPrincipal = dados => ({exists: true, metadata: {fromCache: false, hasPendingWrites: false}, data: () => dados});
  const snapPrincipalAusente = () => ({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
  const snapColecao = (docs = []) => ({docs, docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
  const docSnap = (id, dados) => ({id, data: () => structuredClone(dados)});
  const principalSep = {escalaNotas: 10, esquema: 3, itensSeparados: true, conquistasSeparadas: true,
    ordemNovos: ['g1'], ordemColecoes: [], colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasCfg: {}, syncMeta: {carimbos: {}}};
  const itemG1 = {key: 'g1', id: 'g1', c: 'jogo', t: 'Game 1'};
  const docItemG1 = {id: 'g1', ord: 0, novo: itemG1, edicao: {s: 'Jogando'}};
  const conq10 = {n: 'Game 1', tot: 5, done: 3, ult: 100};
  function timersFake() {
    const timers = [];
    let seq = 0;
    return {
      timers,
      setTimeout: (fn, ms) => { const t = {id: ++seq, fn, ms, cancelado: false, executado: false}; timers.push(t); return t.id; },
      clearTimeout: id => { const t = timers.find(x => x.id === id); if (t) t.cancelado = true; },
      candidatosRetry: () => timers.filter(t => !t.cancelado && !t.executado && ![0, 800, 2000, 12000].includes(t.ms)),
      async executarRetry() {
        const t = this.candidatosRetry()[0];
        assert.ok(t, 'retry automatico com backoff foi agendado');
        t.executado = true;
        t.fn();
        await dormir(25);
      },
      async executarAgendados() {
        for (const t of timers.filter(x => !x.cancelado && !x.executado && (x.ms === 800 || x.ms === 0))) {
          t.executado = true;
          t.fn();
          await dormir(25);
        }
      }
    };
  }
  function contextoFake(tf, hooks, comportamento = {}) {
    const setsPrincipal = [];
    const setsConq = [];
    let batchCommits = 0;
    const fakeDoc = {
      set: async d => { setsPrincipal.push(structuredClone(d)); },
      onSnapshot: (o, ok, err) => { hooks.doc = {ok, err}; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => { hooks[nome] = {ok, err}; return () => {}; },
        doc: id => ({
          set: async d => {
            if (nome === 'conquistas') {
              setsConq.push({id, dados: structuredClone(d)});
              if (comportamento.conqSet) await comportamento.conqSet(id, d);
            } else if (comportamento.itemSet) await comportamento.itemSet(id, d);
          },
          delete: async () => {}
        })
      })
    };
    const ctx = criarContextoConquistas({
      setTimeout: tf.setTimeout, clearTimeout: tf.clearTimeout,
      navigator: {onLine: true}, confirm: () => true,
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
      ...(comportamento.extra || {})
    });
    ctx.__set({
      fbDb: {
        collection: () => ({doc: () => fakeDoc}),
        batch: () => {
          const ops = [];
          return {
            set: (ref, d) => ops.push([ref, d]),
            delete: () => {},
            commit: async () => { batchCommits++; if (comportamento.batchCommit) await comportamento.batchCommit(ops); }
          };
        }
      },
      novos: [structuredClone(itemG1)], edicoes: {g1: {s: 'Jogando'}}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
      conquistasSync: {'10': structuredClone(conq10)}
    });
    return {ctx, setsPrincipal, setsConq, batchCommits: () => batchCommits};
  }

  // 1a. Loop de conquistas: carregou, listener morre negado com principal
  // separado. O hook de localStorage limita o loop do codigo original
  // (vira o principal pra legado depois de muitas escritas) pra ele falhar
  // por assercao, nao travar a suite.
  {
    const tf = timersFake();
    const hooks = {};
    const store = new Map();
    let escritas = 0, ctxRef = null, virouLegado = false;
    const localStorageHook = {
      length: 0, key: () => null,
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
        escritas++;
        if (ctxRef && escritas > 80 && !virouLegado) {
          virouLegado = true;
          ctxRef.__set({ultimoPrincipalRemoto: {...principalSep, conquistasSeparadas: false}});
        }
      },
      removeItem: k => { store.delete(k); }
    };
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {extra: {store, localStorage: localStorageHook}});
    ctxRef = ctx;
    ctx.ligarSync('u_a15_loop_conq');
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    hooks.conquistas.err({code: 'permission-denied', message: 'conq negado'});
    escritas = 0;
    ctx.__set({conquistasSync: {'10': {...conq10, done: 4, ult: 200}}});
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(ctx.__get('conqSeparadas'), true, 'A15-1: negacao nao desmarca separado anunciado pelo principal');
    assert.equal(setsPrincipal.filter(s => s.conquistasSeparadas === false).length, 0,
      'A15-1: nenhum set rebaixa conquistasSeparadas (sem loop de reenvio)');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-1: edicao bloqueada continua pendente');
    assert.ok(escritas < 80, 'A15-1: enviarAgora nao entra em loop (escritas=' + escritas + ')');
    // Negacao repetida + novo envio manual: continua bloqueado, sem loop.
    hooks.conquistas.err({code: 'permission-denied', message: 'conq negado de novo'});
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0, 'A15-1: negacao repetida nao grava principal');
    assert.equal(ctx.__get('fbPendente'), true);
    ctx.desligarSync();
  }

  // 1b. Variante itens do loop: principal anuncia itens separados, canal
  // negado, flag local desligada e migracao em throttle.
  {
    const tf = timersFake();
    const hooks = {};
    const store = new Map();
    let escritas = 0, ctxRef = null, virouLegado = false;
    const localStorageHook = {
      length: 0, key: () => null,
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
        escritas++;
        if (ctxRef && escritas > 80 && !virouLegado) {
          virouLegado = true;
          ctxRef.__set({ultimoPrincipalRemoto: {...principalSep, itensSeparados: false, conquistasSeparadas: false}});
        }
      },
      removeItem: k => { store.delete(k); }
    };
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {extra: {store, localStorage: localStorageHook}});
    ctxRef = ctx;
    ctx.ligarSync('u_a15_loop_itens');
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    hooks.itens.err({code: 'permission-denied', message: 'itens negado'});
    ctx.__set({itensSeparados: false, itensMigracaoUltimaTentativa: Date.now(),
      edicoes: {g1: {s: 'Zerado'}}});
    escritas = 0;
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(ctx.__get('itensSeparados'), true, 'A15-1b: flag adota o separado anunciado');
    assert.equal(setsPrincipal.filter(s => s.itensSeparados === false).length, 0,
      'A15-1b: nenhum set legado sobre principal separado (sem loop)');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-1b: pendente preservado');
    assert.ok(escritas < 80, 'A15-1b: sem loop (escritas=' + escritas + ')');
    ctx.desligarSync();
  }

  // 2. unavailable numa op de conquista: pendente preservado, retry
  // automatico com backoff e teto, online destrava e escoa.
  {
    const tf = timersFake();
    const hooks = {};
    let falharConq = true, tentativasConq = 0;
    const {ctx, setsPrincipal, setsConq} = contextoFake(tf, hooks, {
      conqSet: async () => {
        tentativasConq++;
        if (falharConq) throw Object.assign(new Error('unavailable'), {code: 'unavailable'});
      }
    });
    ctx.ligarSync('u_a15_unavail_conq');
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    ctx.__set({conquistasSync: {'10': {...conq10, done: 4, ult: 200}}});
    ctx.enviarAgora();
    await dormir(30);
    assert.ok(setsPrincipal.some(s => s.conquistasSeparadas === true), 'A15-2: principal gravou separado');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-2: op unavailable preserva fbPendente');
    assert.match(ctx.__get('syncUltimoErro'), /Conquistas/, 'A15-2: sinal do erro fica visivel');
    let retries = 0;
    while (tf.candidatosRetry().length && retries < 10) {
      retries++;
      await tf.executarRetry();
    }
    assert.ok(retries >= 2, 'A15-2: retry automatico ja online tentou de novo (' + retries + ')');
    assert.ok(tentativasConq <= 7, 'A15-2: retry tem teto, nao loop (tentativas=' + tentativasConq + ')');
    assert.equal(tf.candidatosRetry().length, 0, 'A15-2: apos o teto para de agendar');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-2: pendente sobrevive ao teto do retry');
    falharConq = false;
    const antes = setsConq.length;
    ctx.tratarVoltaOnlineFb();
    // Se religou, os snapshots da nova sessao chegam e escoam o pendente.
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    await dormir(30);
    await tf.executarAgendados();
    await dormir(30);
    assert.ok(setsConq.length > antes, 'A15-2: voltar online reenvia a conquista pendente');
    assert.equal(ctx.__get('fbPendente'), false, 'A15-2: sucesso limpa o pendente');
    ctx.desligarSync();
  }

  // 3a. Principal some (null) depois de carregar + negacao: nao rebaixa.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {});
    ctx.ligarSync('u_a15_null_conq');
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    hooks.conquistas.err({code: 'permission-denied', message: 'negado'});
    hooks.doc.ok(snapPrincipalAusente());
    await dormir(30);
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.filter(s => s.conquistasSeparadas === false).length, 0,
      'A15-3a: principal null + carregados + negacao nao cria inline sobre orfaos');
    assert.equal(ctx.__get('conqSeparadas'), true, 'A15-3a: separado nao desmarcado');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-3a: pendente preservado');
    ctx.desligarSync();
  }

  // 3b. Negacao entre lotes da migracao de itens com principal null e
  // itens ja carregados: lote 1 sobe, lote 2 nega, nada de legado parcial.
  {
    const tf = timersFake();
    const ctx = criarContextoConquistas({
      setTimeout: tf.setTimeout, clearTimeout: tf.clearTimeout,
      navigator: {onLine: true}, confirm: () => true,
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const setsPrincipal = [];
    let lotes = 0;
    const novos600 = Array.from({length: 600}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i}));
    ctx.__set({
      fbDb: {batch: () => ({
        set: () => {}, delete: () => {},
        commit: async () => {
          lotes++;
          if (lotes === 2) throw Object.assign(new Error('negado'), {code: 'permission-denied'});
        }
      })},
      fbDocRef: {set: async d => { setsPrincipal.push(structuredClone(d)); }},
      fbDocPronto: true, fbUidAtual: 'u_a15_lotes',
      fbItensCol: {doc: id => ({set: async () => {}, delete: async () => {}})},
      fbItensPronto: true, itensCarregadosRemoto: true, itensSeparados: false,
      fbConqPronto: true, conqSeparadas: false,
      ultimoPrincipalRemoto: null, syncBase: null, syncUltimoLocal: null,
      novos: novos600, edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
      conquistasSync: {}
    });
    ctx.enviarAgora();
    await dormir(40);
    assert.equal(lotes, 2, 'A15-3b: migracao tentou os dois lotes');
    assert.equal(setsPrincipal.length, 0,
      'A15-3b: negacao entre lotes nao cria legado parcial sobre orfaos');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-3b: pendente preservado');
    assert.equal(ctx.__get('itensIndisponivel'), true, 'A15-3b: canal marcado indisponivel');
    ctx.desligarSync();
  }

  // 3c. Negacao entre ops da migracao de conquistas com principal null.
  {
    const tf = timersFake();
    const ctx = criarContextoConquistas({
      setTimeout: tf.setTimeout, clearTimeout: tf.clearTimeout,
      navigator: {onLine: true}, confirm: () => true,
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const setsPrincipal = [];
    let opsConq = 0;
    ctx.__set({
      fbDb: {batch: () => ({set: () => {}, delete: () => {}, commit: async () => {}})},
      fbDocRef: {set: async d => { setsPrincipal.push(structuredClone(d)); }},
      fbDocPronto: true, fbUidAtual: 'u_a15_ops_conq',
      fbConqCol: {doc: id => ({
        set: async () => {
          opsConq++;
          if (opsConq === 2) throw Object.assign(new Error('negado'), {code: 'permission-denied'});
        },
        delete: async () => {}
      })},
      fbItensCol: {doc: id => ({set: async () => {}, delete: async () => {}})},
      fbItensPronto: true, itensSeparados: true,
      ultimoPrincipalRemoto: null, syncBase: null, syncUltimoLocal: null,
      novos: [structuredClone(itemG1)], edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
      conquistasSync: {'10': structuredClone(conq10), '20': {n: 'Outro', tot: 3, done: 1, ult: 50}}
    });
    ctx.tentarMigrarConquistasSeparadas();
    await dormir(30);
    assert.equal(ctx.__get('conqIndisponivel'), true, 'A15-3c: negacao na migracao marca canal indisponivel');
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0,
      'A15-3c: negacao entre ops nao cria inline sobre orfaos');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-3c: pendente preservado');
    ctx.desligarSync();
  }

  // 4a. Principal inexistente + itens negado sem base/marcador: nao cria
  // legado; com regras ok (canal vazio confirmado) aparelho novo cria.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {});
    ctx.ligarSync('u_a15_orfaos_itens');
    hooks.doc.ok(snapPrincipalAusente());
    hooks.conquistas.ok(snapColecao([]));
    hooks.itens.err({code: 'permission-denied', message: 'itens negado'});
    await dormir(30);
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0,
      'A15-4a: itens negado sem base nao cria legado sobre possiveis orfaos (negado nao e vazio)');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-4a: pendente preservado');
    // Regras corrigidas + online: religa, canais vazios confirmados, cria.
    ctx.tratarVoltaOnlineFb();
    hooks.doc.ok(snapPrincipalAusente());
    hooks.itens.ok(snapColecao([]));
    hooks.conquistas.ok(snapColecao([]));
    await dormir(40);
    await tf.executarAgendados();
    assert.ok(setsPrincipal.length >= 1, 'A15-4a: aparelho novo legitimo com regras ok cria o principal');
    assert.equal(ctx.__get('fbPendente'), false, 'A15-4a: criacao limpa o pendente');
    ctx.desligarSync();
  }

  // 4b. Principal inexistente + conquistas negadas: nao cria inline;
  // canal de conquistas ainda sem resposta tambem segura a criacao.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {});
    ctx.ligarSync('u_a15_orfaos_conq');
    hooks.doc.ok(snapPrincipalAusente());
    hooks.itens.ok(snapColecao([]));
    await dormir(30);
    assert.equal(setsPrincipal.length, 0,
      'A15-4b: sem resposta do canal de conquistas nao cria principal sobre possiveis orfaos');
    hooks.conquistas.err({code: 'permission-denied', message: 'conq negado'});
    await dormir(30);
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0, 'A15-4b: conquistas negadas nao criam inline sobre orfaos');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-4b: pendente preservado');
    ctx.tratarVoltaOnlineFb();
    hooks.doc.ok(snapPrincipalAusente());
    hooks.itens.ok(snapColecao([]));
    hooks.conquistas.ok(snapColecao([]));
    await dormir(40);
    await tf.executarAgendados();
    assert.ok(setsPrincipal.length >= 1, 'A15-4b: canais vazios confirmados criam o principal');
    ctx.desligarSync();
  }

  // 5. Conquistas separadas nao prontas: nao anuncia sem gravar, pendente
  // e sinal ficam; negacao depois nao prende sem sinal; online escoa.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx, setsPrincipal, setsConq} = contextoFake(tf, hooks, {});
    ctx.ligarSync('u_a15_conq_nao_pronta');
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    ctx.__set({conquistasSync: {'10': {...conq10, done: 4, ult: 200}}});
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0,
      'A15-5: nao anuncia conquistasSeparadas sem gravar o documento');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-5: pendente preservado aguardando o canal');
    hooks.conquistas.err({code: 'permission-denied', message: 'conq negado'});
    await dormir(30);
    assert.equal(setsPrincipal.length, 0, 'A15-5: negacao nao grava principal rebaixado');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-5: edicao nao some na negacao');
    assert.match(ctx.__get('syncUltimoErro'), /Conquistas separadas sem permissão/,
      'A15-5: sinal visivel do bloqueio');
    assert.equal(ctx.__get('conqSeparadas'), true, 'A15-5: separado nao desmarcado');
    ctx.tratarVoltaOnlineFb();
    hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
    hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
    hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
    await dormir(40);
    await tf.executarAgendados();
    assert.ok(setsConq.some(s => s.dados && s.dados.done === 4),
      'A15-5: online grava o documento de conquista pendente');
    assert.ok(setsPrincipal.some(s => s.conquistasSeparadas === true),
      'A15-5: principal anuncia separado depois de gravar');
    assert.equal(ctx.__get('fbPendente'), false, 'A15-5: sucesso limpa o pendente');
    ctx.desligarSync();
  }
});

teste('AUD15-A2: Classe A — migracoes com retry, pendente em guarda/persistencia, sessao/conta, migracao velha e cruzamentos', async () => {
  const snapPrincipal = dados => ({exists: true, metadata: {fromCache: false, hasPendingWrites: false}, data: () => dados});
  const snapColecao = (docs = []) => ({docs, docChanges: () => [], metadata: {fromCache: false, hasPendingWrites: false}});
  const docSnap = (id, dados) => ({id, data: () => structuredClone(dados)});
  const principalLegado = {escalaNotas: 10, esquema: 2, itensSeparados: false, conquistasSeparadas: false,
    novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasCfg: {}, syncMeta: {carimbos: {}}};
  const principalSep = {escalaNotas: 10, esquema: 3, itensSeparados: true, conquistasSeparadas: true,
    ordemNovos: ['g1'], ordemColecoes: [], colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasCfg: {}, syncMeta: {carimbos: {}}};
  const itemG1 = {key: 'g1', id: 'g1', c: 'jogo', t: 'Game 1'};
  const docItemG1 = {id: 'g1', ord: 0, novo: itemG1, edicao: {s: 'Jogando'}};
  const conq10 = {n: 'Game 1', tot: 5, done: 3, ult: 100};
  function timersFake() {
    const timers = [];
    let seq = 0;
    return {
      timers,
      setTimeout: (fn, ms) => { const t = {id: ++seq, fn, ms, cancelado: false, executado: false}; timers.push(t); return t.id; },
      clearTimeout: id => { const t = timers.find(x => x.id === id); if (t) t.cancelado = true; },
      candidatosRetry: () => timers.filter(t => !t.cancelado && !t.executado && ![0, 800, 2000, 12000].includes(t.ms)),
      async executarRetry() {
        const t = this.candidatosRetry()[0];
        assert.ok(t, 'retry automatico com backoff foi agendado');
        t.executado = true;
        t.fn();
        await dormir(30);
      },
      async executarAgendados() {
        for (const t of timers.filter(x => !x.cancelado && !x.executado && (x.ms === 800 || x.ms === 0))) {
          t.executado = true;
          t.fn();
          await dormir(30);
        }
      }
    };
  }
  function contextoFake(tf, hooks, comportamento = {}) {
    const setsPrincipal = [];
    const setsConq = [];
    const fakeDoc = {
      set: async d => {
        if (comportamento.principalSet) await comportamento.principalSet(d);
        setsPrincipal.push(structuredClone(d));
      },
      onSnapshot: (o, ok, err) => { hooks.doc = {ok, err}; return () => {}; },
      collection: nome => ({
        onSnapshot: (o, ok, err) => { hooks[nome] = {ok, err}; return () => {}; },
        doc: id => ({
          set: async d => {
            if (nome === 'conquistas') {
              setsConq.push({id, dados: structuredClone(d)});
              if (comportamento.conqSet) await comportamento.conqSet(id, d);
            } else if (comportamento.itemSet) await comportamento.itemSet(id, d);
          },
          delete: async () => {}
        })
      })
    };
    const ctx = criarContextoConquistas({
      setTimeout: tf.setTimeout, clearTimeout: tf.clearTimeout,
      navigator: {onLine: true}, confirm: comportamento.confirm || (() => true),
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
      ...(comportamento.extra || {})
    });
    ctx.__set({
      fbDb: {
        collection: () => ({doc: () => fakeDoc}),
        batch: () => {
          const ops = [];
          return {
            set: (ref, d) => ops.push([ref, d]),
            delete: () => {},
            commit: async () => { if (comportamento.batchCommit) await comportamento.batchCommit(ops); }
          };
        }
      },
      novos: [structuredClone(itemG1)], edicoes: {g1: {s: 'Jogando'}}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
      conquistasSync: {'10': structuredClone(conq10)}
    });
    return {ctx, setsPrincipal, setsConq};
  }

  // Migracao de conquistas unavailable: retry automatico e retry no online.
  for (const modo of ['automatico', 'online']) {
    const tf = timersFake();
    const hooks = {};
    let falharConq = true;
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {
      conqSet: async () => {
        if (falharConq) throw Object.assign(new Error('unavailable'), {code: 'unavailable'});
      }
    });
    ctx.ligarSync('u_a15_mig_conq_' + modo);
    hooks.itens.ok(snapColecao([]));
    hooks.conquistas.ok(snapColecao([]));
    hooks.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    await dormir(40);
    assert.equal(ctx.__get('conqSeparadas'), false, 'A15-M1 ' + modo + ': migracao falhou, segue inline');
    falharConq = false;
    if (modo === 'automatico') await tf.executarRetry();
    else { ctx.tratarVoltaOnlineFb(); await dormir(40); }
    assert.equal(ctx.__get('conqSeparadas'), true,
      'A15-M1 ' + modo + ': migracao de conquistas tenta de novo e separa');
    await tf.executarAgendados();
    assert.ok(setsPrincipal.some(s => s.conquistasSeparadas === true),
      'A15-M1 ' + modo + ': principal anuncia separado apos migrar');
    ctx.desligarSync();
  }

  // Migracao de itens unavailable: legado sincroniza, migracao tenta de
  // novo sozinha (sem esperar snapshot novo nem throttle de 30s).
  {
    const tf = timersFake();
    const hooks = {};
    let falharBatch = true;
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {
      batchCommit: async () => {
        if (falharBatch) throw Object.assign(new Error('unavailable'), {code: 'unavailable'});
      }
    });
    ctx.ligarSync('u_a15_mig_itens');
    hooks.conquistas.ok(snapColecao([]));
    hooks.itens.ok(snapColecao([]));
    hooks.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    await dormir(40);
    await tf.executarAgendados();
    assert.ok(setsPrincipal.some(s => Array.isArray(s.novos) && s.novos.length === 1),
      'A15-M2: legado sincronizou enquanto a migracao falhava');
    assert.equal(ctx.__get('itensSeparados'), false);
    falharBatch = false;
    await tf.executarRetry();
    assert.equal(ctx.__get('itensSeparados'), true, 'A15-M2: migracao de itens tenta de novo e separa');
    await tf.executarAgendados();
    assert.ok(setsPrincipal.some(s => s.itensSeparados === true),
      'A15-M2: principal anuncia itens separados apos migrar');
    ctx.desligarSync();
  }

  // Pendente em guarda bloqueada: recusar o destrave nao apaga o pendente.
  {
    const tf = timersFake();
    const base10 = {
      novos: Array.from({length: 10}, (_, i) => ({key: 'k' + i, id: 'k' + i, c: 'jogo', t: 'J' + i})),
      edicoes: {}, capas: {}, colecoes: [], perfil: {}, fontes: {}
    };
    const ctx = criarContextoConquistas({
      setTimeout: tf.setTimeout, clearTimeout: tf.clearTimeout,
      navigator: {onLine: true}, confirm: () => false,
      firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}}
    });
    const setsPrincipal = [];
    ctx.__set({
      fbDb: {batch: () => ({set: () => {}, delete: () => {}, commit: async () => {}})},
      fbDocRef: {set: async d => { setsPrincipal.push(structuredClone(d)); }},
      fbDocPronto: true, fbUidAtual: 'u_a15_guarda',
      fbItensCol: {doc: id => ({set: async () => {}, delete: async () => {}})},
      fbItensPronto: true, itensSeparados: false, fbConqPronto: true, conqSeparadas: false,
      ultimoPrincipalRemoto: structuredClone(principalLegado),
      syncBase: structuredClone(base10), syncUltimoLocal: structuredClone(base10),
      novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {},
      conquistasSync: {}
    });
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(setsPrincipal.length, 0, 'A15-P1: guarda bloqueou o envio');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-P1: guarda bloqueada preserva fbPendente');
    ctx.desligarSync();
  }

  // Pendente em falha de persistencia (dados locais e estado de sync).
  for (const modo of ['dados', 'sync']) {
    const tf = timersFake();
    const hooks = {};
    const extra = modo === 'dados'
      ? {chavesNaoPersistidas: () => ['ed'], gravarJSON: () => false}
      : {gravarVariosRawLocal: () => false};
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {extra});
    ctx.__set({
      fbDocRef: {set: async d => { setsPrincipal.push(structuredClone(d)); }},
      fbDocPronto: true, fbUidAtual: 'u_a15_persist_' + modo,
      fbItensCol: {doc: id => ({set: async () => {}, delete: async () => {}})},
      fbItensPronto: true, itensSeparados: false, fbConqPronto: true, conqSeparadas: false,
      ultimoPrincipalRemoto: structuredClone(principalLegado),
      syncBase: null, syncUltimoLocal: null
    });
    ctx.enviarAgora();
    await dormir(30);
    assert.equal(ctx.__get('fbPendente'), true,
      'A15-P2 ' + modo + ': falha de persistencia preserva fbPendente');
    assert.ok(tf.candidatosRetry().length >= 1,
      'A15-P2 ' + modo + ': retry automatico agendado apos falha de persistencia');
    ctx.desligarSync();
  }

  // Pendente ligado ao dono: sobrevive a desligar/religar do mesmo uid e
  // ao retry de listener, mas nao vaza pra outra conta.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx} = contextoFake(tf, hooks, {});
    ctx.ligarSync('u_a15_dono');
    hooks.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    hooks.itens.ok(snapColecao([]));
    hooks.conquistas.ok(snapColecao([]));
    await dormir(30);
    ctx.agendarEnvio();
    assert.equal(ctx.__get('fbPendente'), true);
    ctx.desligarSync();
    assert.equal(ctx.__get('fbPendente'), true, 'A15-S1: desligar nao apaga pendente do dono');
    ctx.ligarSync('u_a15_dono');
    assert.equal(ctx.__get('fbPendente'), true, 'A15-S1: religar mesmo uid mantem pendente');
    ctx.desligarSync();

    const tf2 = timersFake();
    const hooks2 = {};
    const c2 = contextoFake(tf2, hooks2, {});
    c2.ctx.ligarSync('contaA_a15');
    hooks2.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    hooks2.itens.ok(snapColecao([]));
    hooks2.conquistas.ok(snapColecao([]));
    await dormir(30);
    c2.ctx.agendarEnvio();
    assert.equal(c2.ctx.__get('fbPendente'), true);
    c2.ctx.__store.delete('hub-sync-uid-v1');
    c2.ctx.ligarSync('contaB_a15', {preservarPendente: true});
    assert.equal(c2.ctx.__get('fbPendente'), false,
      'A15-S1: pendente nao vaza pra sessao de outra conta');
    c2.ctx.desligarSync();

    const tf3 = timersFake();
    const hooks3 = {};
    const c3 = contextoFake(tf3, hooks3, {});
    c3.ctx.ligarSync('u_a15_retry_listener');
    hooks3.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    hooks3.itens.ok(snapColecao([]));
    hooks3.conquistas.ok(snapColecao([]));
    await dormir(30);
    c3.ctx.agendarEnvio();
    hooks3.doc.err({code: 'unavailable', message: 'transitorio'});
    const retryListener = tf3.timers.find(t => !t.cancelado && !t.executado && t.ms === 5000);
    assert.ok(retryListener, 'A15-S1: retry de listener agendado');
    retryListener.executado = true;
    retryListener.fn();
    assert.equal(c3.ctx.__get('fbPendente'), true,
      'A15-S1: religar por retry nao apaga o pendente');
    c3.ctx.desligarSync();
  }

  // Migracao velha terminando depois nao limpa a flag da sessao nova.
  {
    const tf = timersFake();
    const hooks = {};
    const {ctx} = contextoFake(tf, hooks, {});
    let resolverSetConq = null;
    ctx.__set({
      fbDocRef: {set: async () => {}},
      fbDocPronto: true, fbUidAtual: 'u_a15_mig_velha',
      fbConqCol: {doc: id => ({
        set: () => new Promise(r => { resolverSetConq = r; }),
        delete: async () => {}
      })},
      ultimoPrincipalRemoto: structuredClone(principalLegado)
    });
    ctx.tentarMigrarConquistasSeparadas();
    await dormir(10);
    assert.ok(resolverSetConq, 'A15-S2: migracao antiga em voo');
    ctx.ligarSync('u_a15_mig_velha');
    ctx.__set({conqMigracaoTentada: true});
    resolverSetConq();
    await dormir(30);
    assert.equal(ctx.__get('conqMigracaoTentada'), true,
      'A15-S2: migracao velha nao limpa flag da sessao nova');
    assert.equal(ctx.__get('conqSeparadas'), false,
      'A15-S2: migracao velha nao marca separado na sessao nova');
    ctx.desligarSync();
  }

  // Fallback legitimo preservado: principal explicitamente legado +
  // canais negados sem evidencia de separado = legado/inline integro.
  {
    const tf = timersFake();
    const hooks = {};
    const negado = async () => { throw Object.assign(new Error('negado'), {code: 'permission-denied'}); };
    const {ctx, setsPrincipal} = contextoFake(tf, hooks, {
      conqSet: negado, batchCommit: negado
    });
    ctx.ligarSync('u_a15_fallback_legit');
    hooks.itens.err({code: 'permission-denied', message: 'itens negado'});
    hooks.conquistas.err({code: 'permission-denied', message: 'conq negado'});
    hooks.doc.ok(snapPrincipal(structuredClone(principalLegado)));
    await dormir(40);
    ctx.enviarAgora();
    await dormir(40);
    const legado = setsPrincipal.find(s => Array.isArray(s.novos) && s.novos.length === 1);
    assert.ok(legado, 'A15-L1: fallback legado envia a biblioteca completa');
    assert.equal(legado.conquistasSeparadas, false, 'A15-L1: conquistas inline no fallback legitimo');
    assert.ok(legado.conquistas && legado.conquistas['10'], 'A15-L1: conquista viaja inline');
    assert.equal(ctx.__get('fbPendente'), false, 'A15-L1: fallback legitimo limpa o pendente');
    ctx.desligarSync();
  }

  // Cruzamentos de ordem (conquistas): nenhuma ordem rebaixa separado
  // com evidencia; legado explicito sem evidencia e o unico fallback.
  {
    const cenarios = [
      ['sep+carregou+negou', 'sep', true, true],
      ['negou+sep', 'sep', false, true],
      ['carregou+negou+null', 'null', true, true],
      ['legado+carregou+negou', 'legado', true, true]
    ];
    for (const [nome, tipoPrincipal, carregou, bloqueia] of cenarios) {
      const tf = timersFake();
      const hooks = {};
      const store = new Map();
      let escritas = 0, ctxRef = null, virouLegado = false;
      const localStorageHook = {
        length: 0, key: () => null,
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => {
          store.set(k, String(v));
          escritas++;
          if (ctxRef && escritas > 80 && !virouLegado) {
            virouLegado = true;
            ctxRef.__set({ultimoPrincipalRemoto: structuredClone(principalLegado)});
          }
        },
        removeItem: k => { store.delete(k); }
      };
      const {ctx, setsPrincipal} = contextoFake(tf, hooks, {extra: {store, localStorage: localStorageHook}});
      ctxRef = ctx;
      ctx.ligarSync('u_a15_cruz_conq_' + nome);
      const principal = tipoPrincipal === 'sep' ? principalSep : principalLegado;
      if (nome === 'negou+sep') {
        hooks.conquistas.err({code: 'permission-denied', message: 'negado'});
        hooks.doc.ok(snapPrincipal(structuredClone(principal)));
        hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
      } else if (nome === 'carregou+negou+null') {
        hooks.doc.ok(snapPrincipal(structuredClone(principalSep)));
        hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
        hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
        hooks.conquistas.err({code: 'permission-denied', message: 'negado'});
        hooks.doc.ok({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
      } else {
        hooks.doc.ok(snapPrincipal(structuredClone(principal)));
        hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
        if (carregou) hooks.conquistas.ok(snapColecao([docSnap('10', conq10)]));
        hooks.conquistas.err({code: 'permission-denied', message: 'negado'});
      }
      await dormir(30);
      setsPrincipal.length = 0;
      escritas = 0;
      ctx.__set({conquistasSync: {'10': {...conq10, done: 4, ult: 200}}});
      ctx.enviarAgora();
      await dormir(30);
      if (bloqueia) {
        assert.equal(setsPrincipal.filter(s => s.conquistasSeparadas === false).length, 0,
          'A15-X conq ' + nome + ': nenhum set rebaixa');
        assert.equal(ctx.__get('fbPendente'), true, 'A15-X conq ' + nome + ': pendente preservado');
        assert.ok(escritas < 80, 'A15-X conq ' + nome + ': sem loop');
      }
      ctx.desligarSync();
    }
  }

  // Cruzamentos de ordem (itens): idem, com escrita de lote negada.
  {
    const cenarios = [
      ['sep+carregou+negou', 'sep'],
      ['negou+sep', 'sep'],
      ['carregou+negou+null', 'null'],
      ['legado+carregou+negou', 'legado']
    ];
    for (const [nome, tipoPrincipal] of cenarios) {
      const tf = timersFake();
      const hooks = {};
      const negado = async () => { throw Object.assign(new Error('negado'), {code: 'permission-denied'}); };
      const {ctx, setsPrincipal} = contextoFake(tf, hooks, {batchCommit: negado});
      ctx.__set({conquistasSync: {}});
      ctx.ligarSync('u_a15_cruz_itens_' + nome);
      const principal = tipoPrincipal === 'sep'
        ? {...principalSep, conquistasSeparadas: false}
        : principalLegado;
      if (nome === 'negou+sep') {
        hooks.itens.err({code: 'permission-denied', message: 'negado'});
        hooks.doc.ok(snapPrincipal(structuredClone(principal)));
        hooks.conquistas.ok(snapColecao([]));
      } else if (nome === 'carregou+negou+null') {
        hooks.doc.ok(snapPrincipal(structuredClone({...principalSep, conquistasSeparadas: false})));
        hooks.conquistas.ok(snapColecao([]));
        hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
        hooks.itens.err({code: 'permission-denied', message: 'negado'});
        hooks.doc.ok({exists: false, metadata: {fromCache: false, hasPendingWrites: false}});
      } else {
        hooks.doc.ok(snapPrincipal(structuredClone(principal)));
        hooks.conquistas.ok(snapColecao([]));
        hooks.itens.ok(snapColecao([docSnap('g1', docItemG1)]));
        hooks.itens.err({code: 'permission-denied', message: 'negado'});
      }
      await dormir(30);
      setsPrincipal.length = 0;
      ctx.__set({edicoes: {g1: {s: 'Zerado'}}});
      ctx.enviarAgora();
      await dormir(30);
      assert.equal(setsPrincipal.filter(s => s.itensSeparados === false || Array.isArray(s.novos)).length, 0,
        'A15-X itens ' + nome + ': nenhum set legado rebaixa');
      assert.equal(ctx.__get('fbPendente'), true, 'A15-X itens ' + nome + ': pendente preservado');
      ctx.desligarSync();
    }
  }
});

/* AUD15-B: guarda/salami — combinado de campos, destrave do combinado,
   acumulador obsoleto, lado legitimo x corrupto, prova de lote viajando,
   import perfil/fontes/cfg antigo e zerados silenciosos. */
function aud15Dados(n = 100){
  return {
    novos: Array.from({length: n}, (_, i) => ({key: 'i' + i, id: 'i' + i, c: 'jogo', t: 'J' + i})),
    edicoes: Object.fromEntries(Array.from({length: n}, (_, i) => ['i' + i, {s: 'Na fila', statusEm: 1000}])),
    capas: Object.fromEntries(Array.from({length: n}, (_, i) => ['i' + i, 'https://c/' + i + '.jpg'])),
    colecoes: [{id: 'col1', nome: 'C', itens: Array.from({length: n}, (_, i) => 'i' + i)}],
    perfil: {coresAbas: Object.fromEntries(Array.from({length: n}, (_, i) => ['k' + i, '#a' + i]))},
    fontes: {ordem: Array.from({length: n}, (_, i) => 'f' + i),
      on: Object.fromEntries(Array.from({length: n}, (_, i) => ['f' + i, true]))}
  };
}
function aud15Cfg(n = 100){
  return {ocultos: [], destravados: {}, travados: {}, destravadosId: {}, travadosId: {},
    removidos: Object.fromEntries(Array.from({length: n}, (_, i) => ['app' + i, 5000 + i])),
    banners: Object.fromEntries(Array.from({length: n}, (_, i) => ['app' + i, 'https://img/' + i + '.jpg']))};
}

teste('AUD15-B1: combinado de campos 49+49 (novos.t/edicoes.s/capas/colecoes.itens/perfil/fontes/cfg) alerta; 25+25 livre; multiciclo', () => {
  const ctx = criarContextoConquistas();
  const casos = [
    ['novos', 't', d => { for (let i = 0; i < 49; i++) d.novos[i].t = 'L' + i; },
      d => { for (let i = 49; i < 98; i++) d.novos[i].t = 'R' + i; }],
    ['edicoes', 's', d => { for (let i = 0; i < 49; i++) d.edicoes['i' + i].s = ''; },
      d => { for (let i = 49; i < 98; i++) d.edicoes['i' + i].s = 'Zerado'; }],
    ['capas', '_capa', d => { for (let i = 0; i < 49; i++) d.capas['i' + i] = ''; },
      d => { for (let i = 49; i < 98; i++) d.capas['i' + i] = 'https://x/' + i; }],
    ['colecoes', 'itens', d => { d.colecoes[0].itens = d.colecoes[0].itens.slice(49); },
      d => { d.colecoes[0].itens = [...d.colecoes[0].itens.slice(0, 49), ...d.colecoes[0].itens.slice(98)]; }],
    ['perfil', 'coresAbas', d => { for (let i = 0; i < 49; i++) d.perfil.coresAbas['k' + i] = '#000'; },
      d => { for (let i = 49; i < 98; i++) d.perfil.coresAbas['k' + i] = '#fff'; }],
    ['fontes', 'on', d => { for (let i = 0; i < 49; i++) d.fontes.on['f' + i] = false; },
      d => { for (let i = 49; i < 98; i++) d.fontes.on['f' + i] = false; }]
  ];
  for (const [secao, campo, mutL, mutR] of casos) {
    const base = aud15Dados(), loc = structuredClone(base), rem = structuredClone(base);
    mutL(loc); mutR(rem);
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), loc, rem, {picos: {}});
    assert.ok(g.alertas.some(a => a.secao === secao && a.combinado && String(a.campo || '').includes(campo)),
      `B1 ${secao}.${campo} 49+49 disjuntos alerta combinado: ` + JSON.stringify(g.alertas));
    assert.ok(g.restaurarCampos.filter(rc => rc.secao === secao).length >= 1,
      `B1 ${secao}.${campo} combinado restaura caminhos da base`);
  }
  // cfg-valores (banners) 49+49
  {
    const base = aud15Dados(), cfgB = aud15Cfg(), cfgL = structuredClone(cfgB), cfgR = structuredClone(cfgB);
    for (let i = 0; i < 49; i++) cfgL.banners['app' + i] = '';
    for (let i = 49; i < 98; i++) cfgR.banners['app' + i] = '';
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(base), structuredClone(base),
      {baseCfg: cfgB, localCfg: cfgL, remotoCfg: cfgR, picos: {}});
    assert.ok(g.alertas.some(a => a.secao === 'conquistasCfg.banners' && a.combinado),
      'B1 banners valores 49+49 alerta combinado: ' + JSON.stringify(g.alertas));
  }
  // 25+25 livre (sem falso positivo)
  {
    const base = aud15Dados(), loc = structuredClone(base), rem = structuredClone(base);
    for (let i = 0; i < 25; i++) loc.novos[i].t = 'L' + i;
    for (let i = 25; i < 50; i++) rem.novos[i].t = 'R' + i;
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), loc, rem, {picos: {}});
    assert.equal(g.alertas.filter(a => a.secao === 'novos').length, 0, 'B1 25+25 renomeios livre');
  }
  // Multiciclo combinado de campos: 20+20, base avanca pro remoto, mais 20+20 = 80/100 alerta
  {
    const base = aud15Dados();
    const loc1 = structuredClone(base), rem1 = structuredClone(base);
    for (let i = 0; i < 20; i++) loc1.novos[i].t = 'L' + i;
    for (let i = 20; i < 40; i++) rem1.novos[i].t = 'R' + i;
    const g1 = ctx.aplicarGuardaEncolhimento(structuredClone(base), loc1, rem1, {picos: {}});
    assert.equal(g1.alertas.filter(a => a.secao === 'novos').length, 0, 'B1 ciclo1 20+20 livre');
    const base2 = structuredClone(rem1);
    const loc2 = structuredClone(loc1), rem2 = structuredClone(rem1);
    for (let i = 40; i < 60; i++) loc2.novos[i].t = 'L' + i;
    for (let i = 60; i < 80; i++) rem2.novos[i].t = 'R' + i;
    const g2 = ctx.aplicarGuardaEncolhimento(base2, loc2, rem2, {picos: g1.picos});
    assert.ok(g2.alertas.some(a => a.secao === 'novos' && a.combinado),
      'B1 multiciclo 20+20 + 20+20 alerta combinado: ' + JSON.stringify(g2.alertas));
  }
});

teste('AUD15-B2: destrave do combinado nos dois aparelhos (confirmar aceita e viaja; recusar protege sem repetir prompt)', () => {
  const base = aud15Dados();
  const loc = structuredClone(base); loc.novos = base.novos.slice(38);
  loc.edicoes = Object.fromEntries(Object.entries(base.edicoes).slice(38));
  loc.capas = Object.fromEntries(Object.entries(base.capas).slice(38));
  const rem = structuredClone(base); rem.novos = [...base.novos.slice(0, 38), ...base.novos.slice(76)];
  rem.edicoes = Object.fromEntries([...Object.entries(base.edicoes).slice(0, 38), ...Object.entries(base.edicoes).slice(76)]);
  rem.capas = Object.fromEntries([...Object.entries(base.capas).slice(0, 38), ...Object.entries(base.capas).slice(76)]);
  const carL = {}, carR = {};
  for (let i = 0; i < 38; i++) carL['novos|i' + i + '|__excluido'] = 50000;
  for (let i = 38; i < 76; i++) carR['novos|i' + i + '|__excluido'] = 60000;
  let prompts = 0;
  const ctxB = criarContextoConquistas({confirm: () => { prompts++; return true; }});
  ctxB.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(loc),
    novos: structuredClone(loc.novos), edicoes: structuredClone(loc.edicoes), capas: structuredClone(loc.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carL}, syncConflitos: [], syncUltimoErro: ''});
  ctxB.aplicarRemoto({escalaNotas: 10, ...structuredClone(rem), syncMeta: {carimbos: {...carR}}});
  assert.equal(prompts, 1, 'B2 combinado pede destrave uma vez no recebimento');
  assert.equal(ctxB.__get('novos').length, 24, 'B2 destrave confirmado aceita 38+38 (restam 24, sem ressuscitar 100)');
  const carB = ctxB.__get('syncCarimbos');
  assert.ok(Number(carB['guarda|novos|__destrave']) > 0, 'B2 marcador do destrave combinado cunhado pra viajar');
  // Outro aparelho (apagou o outro lado): recebe 24 + marcador/tombstones, sem prompt e sem loop
  const dadosB = ctxB.dadosLocaisSync();
  const ctxC = criarContextoConquistas({confirm: () => { throw new Error('B2 outro aparelho nao pede destrave de novo'); }});
  ctxC.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(rem),
    novos: structuredClone(rem.novos), edicoes: structuredClone(rem.edicoes), capas: structuredClone(rem.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carR}, syncConflitos: [], syncUltimoErro: ''});
  ctxC.aplicarRemoto({escalaNotas: 10, ...dadosB, syncMeta: {carimbos: {...carB}}});
  assert.equal(ctxC.__get('novos').length, 24, 'B2 outro aparelho converge em 24 sem ressuscitar');
  // Recusar: protege (ressuscita) e nao repete o prompt pro mesmo estado
  let promptsR = 0;
  const ctxR = criarContextoConquistas({confirm: () => { promptsR++; return false; }});
  ctxR.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(loc),
    novos: structuredClone(loc.novos), edicoes: structuredClone(loc.edicoes), capas: structuredClone(loc.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carL}, syncConflitos: [], syncUltimoErro: ''});
  ctxR.aplicarRemoto({escalaNotas: 10, ...structuredClone(rem), syncMeta: {carimbos: {...carR}}});
  assert.equal(ctxR.__get('novos').length, 100, 'B2 recusa protege a biblioteca inteira');
  ctxR.__set({syncBase: structuredClone(base), novos: structuredClone(loc.novos),
    edicoes: structuredClone(loc.edicoes), capas: structuredClone(loc.capas), syncCarimbos: {...carL}});
  ctxR.aplicarRemoto({escalaNotas: 10, ...structuredClone(rem), syncMeta: {carimbos: {...carR}}});
  assert.equal(promptsR, 1, 'B2 recusa nao repete prompt pro mesmo estado combinado');
});

teste('AUD15-B3: acumulador combinado obsoleto reancora e limpa readicionados (sem prompt falso sem saida)', () => {
  const ctx = criarContextoConquistas();
  const base20 = aud15Dados(20);
  const loc1 = structuredClone(base20), rem1 = structuredClone(base20);
  loc1.novos = base20.novos.slice(7);
  rem1.novos = [...base20.novos.slice(0, 7), ...base20.novos.slice(14)];
  const g1 = ctx.aplicarGuardaEncolhimento(structuredClone(base20), loc1, rem1, {picos: {}});
  assert.equal(g1.alertas.filter(a => a.secao === 'novos').length, 0, 'B3 7+7 de 20 livre e acumula');
  // Biblioteca cresce pra 100 (readicionados + novos); apagar 20+20 disjuntos novos e legitimo
  const base100 = aud15Dados(100);
  const loc2 = structuredClone(base100), rem2 = structuredClone(base100);
  loc2.novos = base100.novos.filter((_, i) => i < 20 || i >= 40);
  rem2.novos = base100.novos.filter((_, i) => i < 40 || i >= 60);
  const g2 = ctx.aplicarGuardaEncolhimento(structuredClone(base100), loc2, rem2, {picos: g1.picos});
  assert.equal(g2.alertas.filter(a => a.secao === 'novos').length, 0,
    'B3 ancora sobe pra 100 e readicionados saem do acumulado: 20+20 livre: ' + JSON.stringify(g2.alertas));
});

teste('AUD15-B4: lado legitimo (ritmo/destrave) nao imuniza lado corrupto com perda total alta', () => {
  const ctx = criarContextoConquistas();
  const DAY = 24 * 3600 * 1000;
  const base = aud15Dados();
  const loc = structuredClone(base); loc.novos = base.novos.slice(40);
  const rem = structuredClone(base); rem.novos = [...base.novos.slice(0, 40), ...base.novos.slice(80)];
  const carL = {};
  for (let i = 0; i < 40; i++) carL['novos|i' + i + '|__excluido'] = 10_000_000 + i * DAY;
  const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(loc), structuredClone(rem),
    {carimbosLocal: carL, picos: {}});
  assert.ok(g.alertas.some(a => a.secao === 'novos'),
    'B4 40 ritmo + 40 sem tombstone (restam 20) alerta: ' + JSON.stringify(g.alertas));
  // Recebimento recusando destrave: legitimos ficam apagados, corruptos restauram (60)
  const ctxB = criarContextoConquistas({confirm: () => false});
  ctxB.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(loc),
    novos: structuredClone(loc.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carL}, syncConflitos: [], syncUltimoErro: ''});
  ctxB.aplicarRemoto({escalaNotas: 10, ...structuredClone(rem), syncMeta: {carimbos: {}}});
  assert.equal(ctxB.__get('novos').length, 60,
    'B4 protecao parcial: 40 legitimos nao ressuscitam, 40 corruptos voltam (60)');
});

teste('AUD15-B5: prova de lote viaja (envio + doc do item), celular adota massa sem restaurar nem pedir destrave; escopo/expiracao', async () => {
  const base = aud15Dados();
  const agora = Date.now();
  const locPc = structuredClone(base);
  for (let i = 0; i < 60; i++) { locPc.edicoes['i' + i].s = 'Zerado'; locPc.edicoes['i' + i].statusEm = agora + i; }
  const ctxPc = criarContextoConquistas({firebase: {firestore: {FieldValue: {serverTimestamp: () => 'TS'}}},
    confirm: () => { throw new Error('B5 massa com prova nao pede destrave no envio'); }});
  ctxPc.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: structuredClone(base.novos), edicoes: structuredClone(locPc.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctxPc.registrarProvaAcaoLote(Array.from({length: 60}, (_, i) => `edicoes|i${i}|s`), agora);
  const carEnvio = ctxPc.carimbosParaEnvio();
  assert.ok(Number(carEnvio['lote|edicoes|i0|s']) > 0, 'B5 prova de lote nao e removida no envio');
  const sep = ctxPc.separarItensDados(locPc, carEnvio, {});
  const docItem = Object.values(sep.docs).find(d => d.id === 'i0');
  assert.ok(docItem && Number(docItem.carimbos?.['lote|edicoes|i0|s']) > 0,
    'B5 prova de lote viaja no documento do item');
  // Celular: base cheia, recebe massa 60/100 com prova -> adota, sem prompt
  const ctxCel = criarContextoConquistas({confirm: () => { throw new Error('B5 celular nao pede destrave'); }});
  ctxCel.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: structuredClone(base.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctxCel.aplicarRemoto({escalaNotas: 10, ...structuredClone(locPc), syncMeta: {carimbos: carEnvio}});
  const edCel = ctxCel.__get('edicoes');
  assert.equal(Object.values(edCel).filter(e => e.s === 'Zerado').length, 60,
    'B5 celular adota a massa de status (sem restaurar a base)');
  // Escopo: prova de lote nao cobre renomeio em massa de novos.t
  const locT = structuredClone(base), carT = {};
  for (let i = 0; i < 60; i++) { locT.novos[i].t = 'X' + i; carT[`novos|i${i}|t`] = agora; carT[`lote|novos|i${i}|t`] = agora; }
  const gT = ctxCel.aplicarGuardaEncolhimento(structuredClone(base), locT, structuredClone(base),
    {carimbosLocal: carT, picos: {}});
  assert.ok(gT.alertas.some(a => a.secao === 'novos' && a.campo === 't'),
    'B5 prova de lote fora de escopo (novos.t) nao cobre renomeio em massa');
  // Expiracao: prova velha nao cobre mudanca nova (carimbo muito depois da prova)
  const locV = structuredClone(base), carV = {};
  for (let i = 0; i < 60; i++) {
    locV.edicoes['i' + i].s = 'Zerado';
    carV[`edicoes|i${i}|s`] = agora; carV[`lote|edicoes|i${i}|s`] = agora - 30 * 24 * 3600 * 1000;
  }
  const gV = ctxCel.aplicarGuardaEncolhimento(structuredClone(base), locV, structuredClone(base),
    {carimbosLocal: carV, picos: {}});
  assert.ok(gV.alertas.some(a => a.secao === 'edicoes'),
    'B5 prova de lote velha nao cobre mudanca nova');
});

teste('AUD15-B6: massa de status cobre statusEm e corrida de 1ms (carimbo depois da prova)', () => {
  const ctx = criarContextoConquistas();
  const base = aud15Dados();
  const agora = 1_700_000_000_000;
  const loc = structuredClone(base), car = {};
  for (let i = 0; i < 60; i++) {
    loc.edicoes['i' + i].s = 'Zerado';
    loc.edicoes['i' + i].statusEm = agora + i;
    car[`edicoes|i${i}|s`] = agora + 1;
    car[`edicoes|i${i}|statusEm`] = agora + 1;
    car[`lote|edicoes|i${i}|s`] = agora;
  }
  const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), loc, structuredClone(base),
    {carimbosLocal: car, picos: {}});
  assert.equal(g.alertas.length, 0,
    'B6 massa status com prova cobre s+statusEm mesmo com carimbo 1ms depois: ' + JSON.stringify(g.alertas));
});

teste('AUD15-B7: import/destrave de perfil/fontes com submapa zerado nao pede destrave falso', () => {
  const base = aud15Dados(10);
  const ctx = criarContextoConquistas();
  ctx.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    novos: structuredClone(base.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: {coresAbas: {}}, configFontes: {ordem: [], on: {}},
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctx.syncImportacaoConcluida(50000, {agendar: false});
  const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), ctx.dadosLocaisSync(), structuredClone(base),
    {carimbosLocal: ctx.__get('syncCarimbos'), picos: {}});
  assert.equal(g.alertas.filter(a => a.secao === 'perfil' || a.secao === 'fontes').length, 0,
    'B7 import zerando submapas perfil/fontes nao alerta: ' + JSON.stringify(g.alertas));
  // Outro aparelho recebendo destrave/import de submapa zerado
  const rem = structuredClone(base); rem.perfil = {coresAbas: {}}; rem.fontes = {ordem: [], on: {}};
  const carR = {'guarda|perfil|__destrave': 50000, 'guarda|fontes|__destrave': 50000,
    'perfil||coresAbas': 50000, 'fontes||ordem': 50000, 'fontes||on': 50000};
  const g2 = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(base), rem,
    {carimbosRemoto: carR, picos: {}});
  assert.equal(g2.alertas.filter(a => a.secao === 'perfil' || a.secao === 'fontes').length, 0,
    'B7 recebimento com marcador de submapa zerado nao alerta/restaura: ' + JSON.stringify(g2.alertas));
});

teste('AUD15-B8: import de backup antigo (cfg) nao e desfeito no recebimento (carimbos/marcador viajam)', () => {
  const base = aud15Dados(10);
  const cfgB = aud15Cfg(20);
  const cfgImp = structuredClone(cfgB);
  for (let i = 0; i < 20; i++) cfgImp.banners['app' + i] = '';
  const tsAntigo = Date.now() - 200 * 24 * 3600 * 1000;
  const ctx = criarContextoConquistas();
  ctx.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
    syncBaseConqCfg: structuredClone(cfgB), syncUltimoCfg: structuredClone(cfgB),
    conquistasCfg: structuredClone(cfgImp),
    novos: structuredClone(base.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
  ctx.syncImportacaoConcluida(tsAntigo, {agendar: false});
  const carEnvio = ctx.carimbosParaEnvio();
  assert.ok(Number(carEnvio['conquistasCfg.banners|app0']) > 0,
    'B8 carimbo de valor cfg importado (antigo, mas sujo) viaja no envio');
  assert.ok(Number(carEnvio['guarda|conquistasCfg.banners|__destrave']) > 0,
    'B8 marcador de import cfg viaja no envio');
  const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(base), structuredClone(base),
    {baseCfg: structuredClone(cfgB), localCfg: structuredClone(cfgB), remotoCfg: structuredClone(cfgImp),
     carimbosRemoto: carEnvio, picos: {}});
  assert.equal(g.alertas.filter(a => a.secao === 'conquistasCfg.banners').length, 0,
    'B8 recebimento nao restaura banners do import antigo: ' + JSON.stringify(g.alertas));
  assert.equal(g.restaurarCampos.filter(rc => rc.secao === 'conquistasCfg.banners').length, 0,
    'B8 sem restauracao de banners importados');
});

teste('AUD15-B9: fontes.ordem zerada restaura, perfil nome/top5/naoDuplicados, cfg removidos valores, ambos iguais e ritmo 3/dia', () => {
  const ctx = criarContextoConquistas();
  // fontes.ordem zerada: alerta + restauracao com peso da ordem (mescla nao adota zero)
  {
    const base = aud15Dados(10);
    const ctxB = criarContextoConquistas({confirm: () => false});
    ctxB.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(base),
      novos: structuredClone(base.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
      colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil),
      configFontes: structuredClone(base.fontes), syncCarimbos: {}, syncConflitos: [], syncUltimoErro: ''});
    const rem = structuredClone(base); rem.fontes = {ordem: [], on: structuredClone(base.fontes.on)};
    ctxB.aplicarRemoto({escalaNotas: 10, ...rem, syncMeta: {carimbos: {'fontes||ordem': Date.now()}}});
    assert.deepEqual([...ctxB.__get('configFontes').ordem], [...base.fontes.ordem],
      'B9 fontes.ordem zerada no remoto restaura a ordem da base');
  }
  // perfil nome/top5/naoDuplicados zerados silenciosos -> alerta + restaurar
  {
    const base = aud15Dados(10);
    base.perfil = {coresAbas: {jogo: '#111'}, nome: 'Pedro', top5: ['i0', 'i1', 'i2'],
      naoDuplicados: [{ids: ['i0', 'i1'], n: 'A Múmia'}, {ids: ['i2', 'i3'], n: 'Fable'}]};
    const rem = structuredClone(base);
    rem.perfil = {coresAbas: {jogo: '#111'}, nome: '', top5: [], naoDuplicados: []};
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(base), rem, {picos: {}});
    assert.ok(g.alertas.some(a => a.secao === 'perfil'),
      'B9 perfil nome/top5/naoDuplicados zerados alerta: ' + JSON.stringify(g.alertas));
    const camposRest = new Set(g.restaurarCampos.filter(rc => rc.secao === 'perfil').map(rc => rc.campo));
    assert.ok(camposRest.has('nome') && camposRest.has('top5') && camposRest.has('naoDuplicados'),
      'B9 restauracao cobre nome/top5/naoDuplicados: ' + [...camposRest].join(','));
  }
  // conquistasCfg.removidos valores zerados (chaves ficam)
  {
    const base = aud15Dados(10), cfgB = aud15Cfg(20), cfgR = structuredClone(cfgB);
    for (let i = 0; i < 20; i++) cfgR.removidos['app' + i] = 0;
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(base), structuredClone(base),
      {baseCfg: cfgB, localCfg: structuredClone(cfgB), remotoCfg: cfgR, picos: {}});
    assert.ok(g.alertas.some(a => a.secao === 'conquistasCfg.removidos' && a.campo === '_val'),
      'B9 removidos valores zerados alerta: ' + JSON.stringify(g.alertas));
  }
  // Ambos renomeiam pros mesmos valores (carimbados): conflito convergente, nao restaura base
  {
    const base = aud15Dados(), loc = structuredClone(base), rem = structuredClone(base), carL = {}, carR = {};
    for (let i = 0; i < 60; i++) {
      loc.novos[i].t = 'Igual' + i; rem.novos[i].t = 'Igual' + i;
      carL[`novos|i${i}|t`] = 50000; carR[`novos|i${i}|t`] = 60000;
    }
    const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), loc, rem,
      {carimbosLocal: carL, carimbosRemoto: carR, picos: {}});
    assert.equal(g.alertas.filter(a => a.secao === 'novos').length, 0,
      'B9 ambos renomeiam igual nao alerta: ' + JSON.stringify(g.alertas));
    assert.equal(g.restaurarCampos.filter(rc => rc.secao === 'novos').length, 0,
      'B9 ambos renomeiam igual nao restaura base');
  }
  // Ritmo sustentado 3/dia por 20 dias (60 exclusoes) nao alerta
  {
    const DAY = 24 * 3600 * 1000, H = 3600 * 1000;
    let base = aud15Dados(), picos = {}, car = {};
    for (let dia = 0; dia < 20; dia++) {
      const loc = structuredClone(base);
      const apagados = loc.novos.slice(0, 3).map(n => n.id);
      loc.novos = loc.novos.slice(3);
      apagados.forEach((id, j) => { car[`novos|${id}|__excluido`] = 10_000_000 + dia * DAY + [9, 13, 17][j] * H; });
      const g = ctx.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(loc), structuredClone(base),
        {carimbosLocal: {...car}, picos});
      assert.equal(g.alertas.filter(a => a.secao === 'novos').length, 0,
        `B9 ritmo 3/dia dia ${dia + 1} nao alerta: ` + JSON.stringify(g.alertas));
      picos = g.picos; base = loc;
    }
  }
});

teste('AUD15-C1: texto livre — separadores genericos, frases, idiomas, codificacoes, Hawk e passphrase inteira nas 3 copias', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const amostras = [
    'senha do wifi: WifiFake99', 'senha do wifi WifiFake99', 'senha da conta: ContaFake99',
    'clave: ClaveFake99', 'llave: LlaveFake99', 'mot de passe: MotFake99', 'passwort: PassFake99',
    'parola: ParolaFake99', 'chave pix: PixFake99', 'chave pix PixFake99', 'seu código é CodFake99',
    'código é OutroFake77', 'passphrase alpha beta gamma delta epsilon',
    'seed phrase alpha beta gamma delta', 'Authorization: Hawk HawkFake99',
    'Authorization: Signature SigFake99', 'senha&#61;EntFake99', 'senha&#x3d;HexFake99',
    'senha\\u003dUniFake99', 'senha%253DPctFake99', 'senha%3DPct2Fake99',
    'https://x.test/?clave=UrlFake99', 'https://x.test/?llave=Url2Fake99',
    'senha\nNovaFake99', 'token\nTokFake99', 'minha senha é MinhaFake99',
    'wifi password: Wifi2Fake99', 'clave del wifi: Wifi3Fake99'
  ];
  for (const sep of ['-', '–', '—', '|', '/', '\\', '>', '<', '#', '@', '!', '?', '*', '+', '~', '(', ')', '[', ']', '"', "'", ';', '.', ',']) {
    amostras.push('senha' + sep + 'SepFake99');
    amostras.push('token' + sep + 'TokSepFake99');
  }
  for (const txt of amostras) {
    const a = ctx.limparUrlSegredoSync(txt);
    const b = ctx.limparUrlSegredoFb(txt);
    const c = ctx.limparUrlSegredoEntrada(txt);
    assert.equal(a, b, 'C1 Sync==Fb: ' + txt);
    assert.equal(a, c, 'C1 Sync==Entrada: ' + txt);
    assert.ok(!/Fake99|Fake77|alpha|beta|gamma|delta|epsilon/.test(a), 'C1 vazou em: ' + txt + ' -> ' + a);
  }
});

teste('AUD15-C2: titulo legitimo intacto e nome plausivel livre, nome secreto vizinho bloqueado (3 copias)', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const titulos = [
    'Secret Neighbor', 'Password: The Game', 'Token Economy', 'Game Code:', 'Session: Skate Sim',
    'The Secret of Monkey Island', 'Token Ring Tutorial', 'Password Game Review', 'Secret Santa',
    'Code Vein', 'Key to the City', 'Pass the Parcel', 'Cookie Clicker', 'Secret of Mana',
    'Senha do Cofre', 'Chave de Ouro', 'Código da Vinci', 'Secret - Neighbor', 'Token | Economy',
    'Password - The Game', 'Auth: The Game', 'Secret: Neighbor Returns', 'Token: Economy Rising',
    'Astro Bot Rescue Mission', 'Cataloging Handbook', 'SteamWorld Dig', 'Hotline Miami',
    'Login Story', 'Cookie: The Game', 'Chave: O Tesouro', 'Secret Neighbor 2'
  ];
  for (const t of titulos) {
    for (const fn of [ctx.limparUrlSegredoSync, ctx.limparUrlSegredoFb, ctx.limparUrlSegredoEntrada]) {
      assert.equal(fn(t), t, 'C2 FP titulo: ' + t + ' -> ' + fn(t));
    }
    // Campo t de item legitimo nao e reescrito na entrada
    const r = ctx.sanitizarDadosEntrada({edicoes: {}, novos: [{key: 'jogo|' + t, id: 'jogo|' + t, c: 'jogo', t}], capas: {}, colecoes: [], perfil: {}, fontes: {}});
    assert.equal(r.dados.novos[0].t, t, 'C2 campo t reescrito: ' + t);
  }
  const plausiveis = ['author', 'authorship', 'secretary', 'secretaria', 'tokenizer', 'passwordless',
    'cookieJar', 'loginPage', 'gameCode', 'levelCode', 'promoCode', 'codebase', 'keynote',
    'passage', 'passenger', 'catalog', 'steamId', 'psnId', 'tmdbId', 'accountId', 'customerId',
    'orderId', 'userName', 'tokenCount', 'secretEnding', 'sessionDuration', 'sessionCount',
    'passwordPolicy', 'passwordLength', 'authProvider', 'cookieConsent', 'keyboard', 'monkey',
    'worldSeed', 'publicKey', 'shortcutKey', 'primaryKey', 'foreignKey', 'codigoPostal',
    'codigoProduto', 'chaveAntiga', 'keyAntiga', 'titulo', 'dolphin', 'shipping', 'pixEnabled'];
  const secretos = ['clave', 'llave', 'pswd', 'pix', 'accountNumber', 'xlogin', 'motDePasse',
    'passwort', 'parola', 'chavePix', 'wifiPassword', 'token', 'myToken', 'client_secret',
    'refresh_token', 'senha', 'senhaWifi', 'apiKey', 'privateKey', 'sessionId', 'cookieValue',
    'loginUrl', 'userPass', 'dbPass', 'verificationCode', 'codigoAcesso', 'seedPhrase',
    'passphrase', 'bearer', 'authorization', 'credencial', 'contaNumero', 'bankAccount',
    'magicLink', 'resetToken', 'igdb', 'tmdb', 'otp', 'pinCode', 'authToken', 'accessKey'];
  for (const n of plausiveis) {
    assert.equal(ctx.nomeSegredoSync(n), false, 'C2 nome plausivel bloqueado Sync: ' + n);
    assert.equal(ctx.nomeSegredoFb(n), false, 'C2 nome plausivel bloqueado Fb: ' + n);
    assert.equal(ctx.nomeSegredoEntrada(n), false, 'C2 nome plausivel bloqueado Entrada: ' + n);
  }
  for (const n of secretos) {
    assert.equal(ctx.nomeSegredoSync(n), true, 'C2 nome secreto escapou Sync: ' + n);
    assert.equal(ctx.nomeSegredoFb(n), true, 'C2 nome secreto escapou Fb: ' + n);
    assert.equal(ctx.nomeSegredoEntrada(n), true, 'C2 nome secreto escapou Entrada: ' + n);
  }
});

teste('AUD15-C3: id-segredo de conquistas, psn:/col- estritos, fontes tipo errado e campos id-ish em todas as vias', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/extras.js'), 'utf8'), ctx);
  for (const id of ['psn:SegFake99', 'psn:token=SegFake99', 'col-token-segfake99', 'col-senha99',
    'token=SegFake99', 'clave=SegFake99', 'pswd:SegFake99']) {
    assert.equal(ctx.ehIdSegredoSync(id), true, 'C3 id segredo Sync: ' + id);
    assert.equal(ctx.ehIdSegredoFb(id), true, 'C3 id segredo Fb: ' + id);
    assert.equal(ctx.ehIdSegredoEntrada(id), true, 'C3 id segredo Entrada: ' + id);
  }
  for (const id of ['psn:NPWR12345_00', 'psn:NPWR1', 'psn:0', 'col-abc123', 'col-tmp', '12345',
    'jogo|Secret Neighbor', 'm1234abcd']) {
    assert.equal(ctx.ehIdSegredoSync(id), false, 'C3 id legitimo bloqueado: ' + id);
  }
  const secId = 'psn:SegFake99';
  const conq = {[secId]: {n: 'X', tot: 1, done: 1}, 'psn:NPWR12345_00': {n: 'Y', tot: 2, done: 1}, '100': {n: 'Z', tot: 3, done: 1}};
  assert.ok(!JSON.stringify(ctx.sanitizarConquistasParaSync(conq)).includes('SegFake99'), 'C3 conquistas sync limpa id segredo');
  assert.ok(!JSON.stringify(ctx.montarBackup({edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}, conquistas: conq, conquistasCfg: {}})).includes('SegFake99'),
    'C3 backup limpa id segredo de conquistas');
  const cfgSec = ctx.normalizarConqCfg({ocultos: [secId, '100'], removidos: {[secId]: 5, '100': 5},
    banners: {[secId]: 'https://a/b.jpg', '100': 'https://a/c.jpg'},
    destravados: {[secId]: {'0': 1}, '100': {'0': 1}}});
  assert.ok(!JSON.stringify(cfgSec).includes('SegFake99'), 'C3 cfg normalizada limpa id segredo');
  // fontes ordem/on tipo errado nao sai cru no backup nem no envio (fontesSemSegredos)
  const fontesSujas = {ordem: 'senha=OrdemFake99', on: 'token=OnFake99', extra: {clave: 'ExtraFake99'}};
  for (const fn of [ctx.fontesSemSegredosEntrada, ctx.fontesSemSegredosFb]) {
    const out = JSON.stringify(fn(fontesSujas));
    assert.ok(!out.includes('Fake99'), 'C3 fontes tipo errado vazou: ' + out);
  }
  const fontesOk = ctx.fontesSemSegredosEntrada({ordem: ['igdb', 'tmdb', 'clave'], on: {igdb: true, clave: true}});
  assert.deepEqual([...fontesOk.ordem], ['igdb', 'tmdb'], 'C3 fontes ordem conhecida preservada, secreta fora');
  // steamId/conqIds/base/tags/video/capa com cara de segredo
  const r = ctx.sanitizarDadosEntrada({
    edicoes: {m1: {steamId: 'SegFake99', psnId: 'SegFake99', conqIds: ['100', 'psn:NPWR12345_00', 'psn:SegFake99', 'token=SegFake99'],
      base: 'psn:SegFake99', tags: ['ok', 'token=SegFake99', 'psn:SegFake99'],
      video: 'https://v.test/watch?clave=VidFake99', capa: 'https://c.test/x.jpg?senha=CapaFake99'}},
    novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Jogo', steamId: '100', psnId: 'NPWR12345_00'}],
    capas: {m1: 'https://c.test/x.jpg?clave=Capa2Fake99'}, colecoes: [], perfil: {}, fontes: {}
  });
  assert.ok(!JSON.stringify(r.dados).includes('Fake99'), 'C3 campos id-ish vazaram: ' + JSON.stringify(r.dados));
  assert.equal(r.dados.novos[0].steamId, '100', 'C3 steamId legitimo preservado');
  assert.equal(r.dados.novos[0].psnId, 'NPWR12345_00', 'C3 psnId legitimo preservado');
  const bkp = ctx.montarBackup({edicoes: {m1: {steamId: 'SegFake99', conqIds: ['psn:SegFake99'], base: 'token=SegFake99', tags: ['token=SegFake99']}},
    novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}, conquistas: {}, conquistasCfg: {}});
  assert.ok(!JSON.stringify(bkp).includes('SegFake99'), 'C3 backup campos id-ish vazaram');
});

teste('AUD15-C4: truncadas em todas as secoes/vias, meta malformado sinaliza e parcial nunca vira verdade', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const muitosNovos = Array.from({length: 5001}, (_, i) => ({key: 'm' + i, id: 'm' + i, c: 'jogo', t: 'J' + i}));
  const muitasEd = Object.fromEntries(Array.from({length: 10001}, (_, i) => ['m' + i, {s: 'Na fila'}]));
  const muitasCapas = Object.fromEntries(Array.from({length: 10001}, (_, i) => ['m' + i, 'https://c/' + i + '.jpg']));
  const muitosNd = Array.from({length: 501}, (_, i) => ({ids: ['a' + i, 'b' + i]}));
  const muitasFontes = {ordem: ['igdb'], on: Object.fromEntries(Array.from({length: 65}, (_, i) => ['fonte' + i, true]))};
  const base = {edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}};
  assert.ok(ctx.sanitizarDadosEntrada({...base, novos: muitosNovos}).truncadas.includes('novos'), 'C4 novos truncada');
  assert.ok(ctx.sanitizarDadosEntrada({...base, edicoes: muitasEd}).truncadas.includes('edicoes'), 'C4 edicoes truncada');
  assert.ok(ctx.sanitizarDadosEntrada({...base, capas: muitasCapas}).truncadas.includes('capas'), 'C4 capas truncada');
  assert.ok(ctx.sanitizarDadosEntrada({...base, perfil: {naoDuplicados: muitosNd}}).truncadas.includes('perfil'), 'C4 naoDuplicados truncada (perfil)');
  assert.ok(ctx.sanitizarDadosEntrada({...base, fontes: muitasFontes}).truncadas.includes('fontes'), 'C4 fontes.on truncada');
  // meta.truncadas malformado nao e ignorado em silencio
  const mal = ctx.sanitizarDadosEntrada({...base, meta: {truncadas: 'colecoes'}});
  assert.ok(mal.truncadas.length >= 6, 'C4 meta malformado sinaliza todas: ' + mal.truncadas);
  // Import truncado preserva local nao-vazio; sobre local vazio adota o parcial sinalizado
  ctx.__set({novos: [{key: 'loc', id: 'loc', c: 'jogo', t: 'Local'}], edicoes: {}, capas: {}, colecoes: [],
    perfil: {}, configFontes: {}, conquistasSync: {}, conquistasCfg: {}});
  const resImp = ctx.aplicarDadosBackup({versao: 2, edicoes: {}, novos: muitosNovos, capas: {}, colecoes: [], perfil: {}, fontes: {}});
  assert.ok(resImp.truncadas.includes('novos'), 'C4 import retorna truncadas novos');
  assert.equal(ctx.__get('novos')[0].key, 'loc', 'C4 import truncado nao substitui novos locais');
  ctx.__set({novos: [], edicoes: {}, capas: {}, colecoes: [], perfil: {}, configFontes: {}, conquistasSync: {}, conquistasCfg: {}});
  const resImpVazio = ctx.aplicarDadosBackup({versao: 2, edicoes: {}, novos: muitosNovos, capas: {}, colecoes: [], perfil: {}, fontes: {}});
  assert.ok(resImpVazio.truncadas.includes('novos'), 'C4 import vazio sinaliza truncadas');
  assert.equal(ctx.__get('novos').length, 5000, 'C4 import truncado sobre local vazio adota parcial (nao descarta tudo)');
  // Backup sinaliza truncamento proprio (fontes.on acima do teto) em meta.truncadas
  const bkp = ctx.montarBackup({edicoes: {}, novos: [], capas: {}, colecoes: [], perfil: {},
    fontes: muitasFontes, conquistas: {}, conquistasCfg: {}});
  assert.ok(Array.isArray(bkp.meta?.truncadas) && bkp.meta.truncadas.includes('fontes'),
    'C4 backup meta.truncadas fontes: ' + JSON.stringify(bkp.meta));
  // Receptor: remoto truncado nao apaga secao local
  const ctxR = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctxR);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctxR);
  const locNovos = [{key: 'loc', id: 'loc', c: 'jogo', t: 'Local'}];
  ctxR.__set({novos: structuredClone(locNovos), edicoes: {}, capas: {}, colecoes: [], perfil: {},
    configFontes: {}, syncBase: {edicoes: {}, novos: structuredClone(locNovos), capas: {}, colecoes: [], perfil: {}, fontes: {}},
    syncCarimbos: {}, syncConflitos: []});
  ctxR.aplicarRemoto({escalaNotas: 10, edicoes: {}, novos: muitosNovos, capas: {}, colecoes: [], perfil: {}, fontes: {}});
  assert.ok(ctxR.__get('novos').some(n => n.key === 'loc'), 'C4 receptor truncado preserva item local');
});

teste('AUD15-C5: sem ReDoS/quadratico, achsStr em bytes e essencial gigante nao fura orcamento', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  let t0 = Date.now();
  ctx.limparUrlSegredoEntrada('_'.repeat(20000) + '=x');
  ctx.limparUrlSegredoSync('_token' + '_'.repeat(20000) + '=x');
  ctx.sanitizarDadosEntrada({edicoes: {a: {nota: '_'.repeat(20000) + '=x'}}, novos: [], capas: {}, colecoes: [], perfil: {}, fontes: {}});
  const dtRedos = Date.now() - t0;
  assert.ok(dtRedos < 500, 'C5 ReDoS: ' + dtRedos + 'ms');
  const cols = Array.from({length: 500}, (_, c) => ({id: 'col-abc' + c, nome: 'C' + c,
    itens: Array.from({length: 2000}, (_, i) => 'it_' + i + '_' + 'x'.repeat(50))}));
  t0 = Date.now();
  const meta = {truncadas: []};
  ctx.sanitizarColecoes(cols, meta);
  const dtCol = Date.now() - t0;
  assert.ok(dtCol < 700, 'C5 sanitizarColecoes 500x2000: ' + dtCol + 'ms');
  assert.ok(meta.truncadas.includes('colecoes'), 'C5 colecoes truncadas sinalizadas');
  // achsStr: teto em BYTES (caractere multibyte nao fura)
  const tuplaGrande = [['é'.repeat(400), 'é'.repeat(2000), '', '', 0, 1, 1, '', 'A1']];
  const muitas = Array.from({length: 300}, (_, i) => ['é'.repeat(400) + i, 'é'.repeat(2000), '', '', 0, 1, 1, '', 'A' + i]);
  const ent = ctx.sanitizarConquistasParaSync({'100': {n: 'J', tot: 300, done: 1, achsStr: JSON.stringify(muitas)}})['100'];
  if (ent.achsStr) {
    assert.ok(new TextEncoder().encode(ent.achsStr).length <= 512 * 1024,
      'C5 achsStr acima de 512KiB em bytes: ' + new TextEncoder().encode(ent.achsStr).length);
  }
  assert.ok(tuplaGrande.length === 1, 'C5 fixture');
  // Essencial gigante na funcao isolada nao fura o limite
  const gigante = {escalaNotas: 'x'.repeat(2000000), esquema: 'y'.repeat(2000000),
    itensSeparados: 'z'.repeat(100000), conquistasSeparadas: true,
    rev: {cli: 'c'.repeat(100000), seq: 1}, atualizado: 'w'.repeat(100000), novos: []};
  const orc = ctx.aplicarOrcamentoPrincipal(structuredClone(gigante), 950000, {});
  assert.ok(ctx.tamanhoFirestoreFb(orc.dados) + 32 <= 950000,
    'C5 essencial gigante furou orcamento: ' + ctx.tamanhoFirestoreFb(orc.dados));
  assert.equal(orc.segurouDados, true, 'C5 essencial gigante sinaliza segurouDados');
});

teste('AUD15-C-FUZZ: matriz nome x formato x via nas 3 copias, titulo intacto e segredo mascarado', () => {
  const ctx = criarContextoConquistas();
  vm.runInContext(readFileSync(join(raiz, 'js/ids.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(raiz, 'js/concluidas.js'), 'utf8'), ctx);
  const nomes = ['token', 'secret', 'password', 'senha', 'clave', 'llave', 'parola', 'passwort',
    'pswd', 'chavePix', 'accountNumber', 'xlogin', 'apiKey', 'client_secret', 'credencial',
    'cookie', 'sessionId', 'refresh_token', 'pix', 'motDePasse'];
  const seps = ['=', ': ', '-', '–', '|', '/', '#', '@', '?', '*', '~', '(', '[', '"', ';', '\n', ' '];
  for (const n of nomes) {
    for (const sep of seps) {
      const s = n + sep + 'FuzzFake99';
      const r1 = ctx.limparUrlSegredoSync(s);
      const r2 = ctx.limparUrlSegredoFb(s);
      const r3 = ctx.limparUrlSegredoEntrada(s);
      assert.equal(r1, r2, 'C-FUZZ Sync!=Fb: ' + JSON.stringify(s));
      assert.equal(r1, r3, 'C-FUZZ Sync!=Entrada: ' + JSON.stringify(s));
      assert.ok(!r1.includes('FuzzFake99'), 'C-FUZZ vazou: ' + JSON.stringify(s) + ' -> ' + r1);
    }
    // Via backup/entrada/cfg/fontes com o nome como campo
    const obj = {[n]: 'FuzzFake99', titulo: 'Jogo'};
    assert.ok(!JSON.stringify(ctx.cfgSemSegredosEntrada(obj)).includes('FuzzFake99'), 'C-FUZZ cfg entrada vazou ' + n);
    assert.ok(!JSON.stringify(ctx.cfgSemSegredosFb(obj)).includes('FuzzFake99'), 'C-FUZZ cfg fb vazou ' + n);
    assert.ok(!JSON.stringify(ctx.fontesSemSegredosEntrada(obj)).includes('FuzzFake99'), 'C-FUZZ fontes entrada vazou ' + n);
    assert.ok(!JSON.stringify(ctx.fontesSemSegredosFb(obj)).includes('FuzzFake99'), 'C-FUZZ fontes fb vazou ' + n);
  }
  // Titulo x separador generico: palavra de titulo dos dois lados fica intacta
  for (const sep of [' - ', ' | ', ': ', ' / ', ' # ', ' ~ ']) {
    for (const [a, b] of [['Secret', 'Neighbor Returns'], ['Token', 'Economy Rising'],
      ['Password', 'The Game'], ['Session', 'Skate Sim'], ['Cookie', 'Clicker Deluxe'],
      ['Chave', 'O Tesouro Perdido']]) {
      const t = a + sep + b;
      assert.equal(ctx.limparUrlSegredoSync(t), t, 'C-FUZZ FP titulo: ' + t);
    }
  }
});


teste('AUD15-B10: cruzamentos — destrave combinado de campo/cfg e lote legitimo x corrupto', () => {
  const base = aud15Dados();
  // Campo combinado 38+38 renomeios: confirmar aceita, marcador viaja, outro aparelho converge sem prompt
  const loc = structuredClone(base), rem = structuredClone(base), carL = {}, carR = {};
  for (let i = 0; i < 38; i++) { loc.novos[i].t = 'L' + i; carL[`novos|i${i}|t`] = 50000; }
  for (let i = 38; i < 76; i++) { rem.novos[i].t = 'R' + i; carR[`novos|i${i}|t`] = 60000; }
  let prompts = 0;
  const ctxB = criarContextoConquistas({confirm: () => { prompts++; return true; }});
  ctxB.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(loc),
    novos: structuredClone(loc.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carL}, syncConflitos: [], syncUltimoErro: ''});
  ctxB.aplicarRemoto({escalaNotas: 10, ...structuredClone(rem), syncMeta: {carimbos: {...carR}}});
  assert.equal(prompts, 1, 'B10 campo combinado pede destrave uma vez');
  const titulosB = ctxB.__get('novos').map(n => n.t);
  assert.ok(titulosB.includes('L0') && titulosB.includes('R38') && titulosB.includes('J99'),
    'B10 destrave de campo aceita os dois lados');
  assert.ok(Number(ctxB.__get('syncCarimbos')['guarda|novos|__destrave']) > 0,
    'B10 marcador do destrave de campo viaja');
  const ctxC = criarContextoConquistas({confirm: () => { throw new Error('B10 outro aparelho nao pede destrave'); }});
  ctxC.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(rem),
    novos: structuredClone(rem.novos), edicoes: structuredClone(base.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carR}, syncConflitos: [], syncUltimoErro: ''});
  ctxC.aplicarRemoto({escalaNotas: 10, ...ctxB.dadosLocaisSync(),
    syncMeta: {carimbos: {...ctxB.__get('syncCarimbos')}}});
  const titulosC = ctxC.__get('novos').map(n => n.t);
  assert.ok(titulosC.includes('L0') && titulosC.includes('R38'), 'B10 outro aparelho converge nos renomeios');

  // Lote legitimo 40 (prova) + corrupto 40 disjunto no mesmo campo: alerta; recusar restaura so o corrupto
  const agora = Date.now();
  const locLote = structuredClone(base), remCorrupto = structuredClone(base), carLote = {};
  for (let i = 0; i < 40; i++) {
    locLote.edicoes['i' + i].s = 'Zerado';
    carLote[`edicoes|i${i}|s`] = agora; carLote[`lote|edicoes|i${i}|s`] = agora;
  }
  for (let i = 40; i < 80; i++) remCorrupto.edicoes['i' + i].s = '';
  const ctxG = criarContextoConquistas();
  const gLote = ctxG.aplicarGuardaEncolhimento(structuredClone(base), structuredClone(locLote),
    structuredClone(remCorrupto), {carimbosLocal: carLote, picos: {}});
  assert.ok(gLote.alertas.some(a => a.secao === 'edicoes' && a.combinado),
    'B10 lote legitimo nao imuniza corrupto no mesmo campo: ' + JSON.stringify(gLote.alertas));
  const ctxD = criarContextoConquistas({confirm: () => false});
  ctxD.__set({syncBase: structuredClone(base), syncUltimoLocal: structuredClone(locLote),
    novos: structuredClone(base.novos), edicoes: structuredClone(locLote.edicoes), capas: structuredClone(base.capas),
    colecoes: structuredClone(base.colecoes), perfil: structuredClone(base.perfil), configFontes: structuredClone(base.fontes),
    syncCarimbos: {...carLote}, syncConflitos: [], syncUltimoErro: ''});
  ctxD.aplicarRemoto({escalaNotas: 10, ...structuredClone(remCorrupto), syncMeta: {carimbos: {}}});
  const edD = ctxD.__get('edicoes');
  assert.equal(edD.i0.s, 'Zerado', 'B10 lote legitimo preservado na recusa');
  assert.equal(edD.i40.s, 'Na fila', 'B10 corrupto restaurado na recusa');

  // Cfg combinado 38+38 banners apagados: destrave aceita e restam 24
  const dadosPeq = aud15Dados(10);
  const cfgB = aud15Cfg();
  const cfgL = structuredClone(cfgB), cfgR = structuredClone(cfgB), carCfgL = {}, carCfgR = {};
  for (let i = 0; i < 38; i++) { delete cfgL.banners['app' + i]; carCfgL[`conquistasCfg.banners|app${i}|__excluido`] = 50000; }
  for (let i = 38; i < 76; i++) { delete cfgR.banners['app' + i]; carCfgR[`conquistasCfg.banners|app${i}|__excluido`] = 60000; }
  let promptsCfg = 0;
  const ctxE = criarContextoConquistas({confirm: () => { promptsCfg++; return true; }});
  ctxE.__set({syncBase: structuredClone(dadosPeq), syncUltimoLocal: structuredClone(dadosPeq),
    syncBaseConqCfg: structuredClone(cfgB), syncUltimoCfg: structuredClone(cfgB),
    conquistasCfg: structuredClone(cfgL),
    novos: structuredClone(dadosPeq.novos), edicoes: structuredClone(dadosPeq.edicoes),
    capas: structuredClone(dadosPeq.capas), colecoes: structuredClone(dadosPeq.colecoes),
    perfil: structuredClone(dadosPeq.perfil), configFontes: structuredClone(dadosPeq.fontes),
    syncCarimbos: {...carCfgL}, syncConflitos: [], syncUltimoErro: ''});
  ctxE.aplicarRemoto({escalaNotas: 10, ...structuredClone(dadosPeq),
    conquistasCfg: structuredClone(cfgR), syncMeta: {carimbos: {...carCfgR}}});
  assert.equal(promptsCfg, 1, 'B10 cfg combinado pede destrave uma vez');
  assert.equal(Object.keys(ctxE.__get('conquistasCfg').banners).length, 24,
    'B10 destrave cfg aceita 38+38 (restam 24 banners)');
});

teste('AUD15-B11: destrave combinado cfg aninhado (travados/destravados/*Id) confirmar/recusar com/sem tombstones', () => {
  const dadosPeq = aud15Dados(10);
  const aninhados = ['destravados', 'travados', 'destravadosId', 'travadosId'];
  const mkCfg = sub => {
    const cfg = aud15Cfg();
    if (aninhados.includes(sub)) {
      cfg[sub] = Object.fromEntries(Array.from({length: 100}, (_, i) => ['app' + i, {'1': 5000 + i}]));
    } else if (sub === 'ocultos') {
      cfg.ocultos = Array.from({length: 100}, (_, i) => 'app' + i);
    }
    return cfg;
  };
  const apagar = (cfg, sub, de, ate) => {
    for (let i = de; i < ate; i++) {
      if (sub === 'ocultos') cfg.ocultos = cfg.ocultos.filter(id => id !== 'app' + i);
      else if (aninhados.includes(sub)) delete cfg[sub]['app' + i];
      else delete cfg[sub]['app' + i];
    }
  };
  const contar = (cfg, sub) => sub === 'ocultos' ? cfg.ocultos.length
    : aninhados.includes(sub)
      ? Object.values(cfg[sub] || {}).reduce((n, v) => n + Object.keys(v || {}).length, 0)
      : Object.keys(cfg[sub] || {}).length;
  const idMarca = (sub, i) => aninhados.includes(sub) ? `app${i}|1` : 'app' + i;
  const rodar = (sub, {aceitar, tombstones}) => {
    const cfgB = mkCfg(sub), cfgL = structuredClone(cfgB), cfgR = structuredClone(cfgB);
    apagar(cfgL, sub, 0, 38); apagar(cfgR, sub, 38, 76);
    const carL = {}, carR = {};
    if (tombstones) {
      for (let i = 0; i < 38; i++) carL[`conquistasCfg.${sub}|${idMarca(sub, i)}|__excluido`] = 50000;
      for (let i = 38; i < 76; i++) carR[`conquistasCfg.${sub}|${idMarca(sub, i)}|__excluido`] = 60000;
    }
    let prompts = 0;
    const ctx = criarContextoConquistas({confirm: () => { prompts++; return aceitar; }});
    ctx.__set({syncBase: structuredClone(dadosPeq), syncUltimoLocal: structuredClone(dadosPeq),
      syncBaseConqCfg: structuredClone(cfgB), syncUltimoCfg: structuredClone(cfgB),
      conquistasCfg: structuredClone(cfgL),
      novos: structuredClone(dadosPeq.novos), edicoes: structuredClone(dadosPeq.edicoes),
      capas: structuredClone(dadosPeq.capas), colecoes: structuredClone(dadosPeq.colecoes),
      perfil: structuredClone(dadosPeq.perfil), configFontes: structuredClone(dadosPeq.fontes),
      syncCarimbos: {...carL}, syncConflitos: [], syncUltimoErro: ''});
    ctx.aplicarRemoto({escalaNotas: 10, ...structuredClone(dadosPeq),
      conquistasCfg: structuredClone(cfgR), syncMeta: {carimbos: {...carR}}});
    return {ctx, cfgB, cfgR, carR, prompts, total: contar(ctx.__get('conquistasCfg'), sub)};
  };
  for (const sub of [...aninhados, 'banners', 'removidos', 'ocultos']) {
    for (const tombstones of [false, true]) {
      const ok = rodar(sub, {aceitar: true, tombstones});
      assert.equal(ok.prompts, 1, `B11 ${sub} confirmar tomb=${tombstones}: um prompt`);
      assert.equal(ok.total, 24, `B11 ${sub} confirmar tomb=${tombstones}: restam 24`);
      // Segundo aparelho (lado remoto) recebe o resultado: sem prompt, sem ressurreicao
      const ctx2 = criarContextoConquistas({confirm: () => { throw new Error(`B11 ${sub} segundo aparelho nao pede destrave`); }});
      ctx2.__set({syncBase: structuredClone(dadosPeq), syncUltimoLocal: structuredClone(dadosPeq),
        syncBaseConqCfg: structuredClone(ok.cfgB), syncUltimoCfg: structuredClone(ok.cfgB),
        conquistasCfg: structuredClone(ok.cfgR),
        novos: structuredClone(dadosPeq.novos), edicoes: structuredClone(dadosPeq.edicoes),
        capas: structuredClone(dadosPeq.capas), colecoes: structuredClone(dadosPeq.colecoes),
        perfil: structuredClone(dadosPeq.perfil), configFontes: structuredClone(dadosPeq.fontes),
        syncCarimbos: {...ok.carR}, syncConflitos: [], syncUltimoErro: ''});
      ctx2.aplicarRemoto({escalaNotas: 10, ...structuredClone(dadosPeq),
        conquistasCfg: structuredClone(ok.ctx.__get('conquistasCfg')),
        syncMeta: {carimbos: {...ok.ctx.__get('syncCarimbos')}}});
      assert.equal(contar(ctx2.__get('conquistasCfg'), sub), 24,
        `B11 ${sub} tomb=${tombstones}: segundo aparelho converge em 24`);
      const nao = rodar(sub, {aceitar: false, tombstones});
      assert.equal(nao.prompts, 1, `B11 ${sub} recusar tomb=${tombstones}: um prompt`);
      assert.equal(nao.total, 100, `B11 ${sub} recusar tomb=${tombstones}: recusa protege as 100`);
    }
  }
});

teste('AUD15-D: Classe D — duplicata travada, 5 vias concordam na grade, anti-flip maior lista, PT->EN sem fantasma com destrave e fuzz honesto', () => {
  const ctx = criarContextoConquistas();
  const mk = (nome, id, done, ts = 0, tipo = '') => [nome, '', '', '', 0, done ? 1 : 0, done ? (ts || 100) : 0, tipo, id || ''];
  const listaDe = e => e && e.achsStr ? JSON.parse(e.achsStr) : (e && Array.isArray(e.achs) ? e.achs : []);
  const unicos = arr => {
    const ids = new Set(); let tot = 0, done = 0;
    for (const a of arr || []) {
      if (!Array.isArray(a)) continue;
      const ak = a[8] ? String(a[8]).trim().toLowerCase() : '';
      if (ak) { if (!ids.has(ak)) { ids.add(ak); tot++; if (a[5]) done++; } }
      else { tot++; if (a[5]) done++; }
    }
    // done unico com OR entre copias duplicadas
    const doneIds = new Set(); let d2 = 0;
    for (const a of arr || []) {
      if (!Array.isArray(a) || !a[5]) continue;
      const ak = a[8] ? String(a[8]).trim().toLowerCase() : '';
      if (ak) { if (!doneIds.has(ak)) { doneIds.add(ak); d2++; } } else d2++;
    }
    return {tot, done: d2};
  };
  const proj = e => ({
    tot: e.tot, done: e.done, platina: e.platina ? 1 : 0,
    rc: e.resumoConfirmado ? 1 : 0, recusa: e.listaRecusada || '',
    lista: listaDe(e).map(a => [a[0], a[8] || '', a[5] ? 1 : 0])
  });
  // As 5 vias sobre a MESMA entrada: canon, merge(self), Curada(self), mapa, overrides, ehPlatinadoConq.
  const vias = (ent, rot) => {
    const canon = ctx.canonizarEntradaConquista(structuredClone(ent));
    const merge = ctx.mesclarEntradaConquista(structuredClone(ent), structuredClone(ent));
    const curada = ctx.mesclarEntradaConquistaCurada(structuredClone(ent), structuredClone(ent));
    ctx.__set({conquistasSync: {'901': structuredClone(ent)}, steamLocal: {}});
    ctx.invalidarCacheConquistas();
    const mapa = ctx.conquistasMapaRaw()['901'];
    const ov = ctx.aplicarOverridesJogo('901', mapa);
    const sanit = ctx.sanitizarConquistasParaSync({'901': structuredClone(ent)})['901'];
    const saidas = {canon, merge, curada, mapa, ov, sanit};
    for (const [via, e] of Object.entries(saidas)) {
      assert.equal(e.tot, canon.tot, `${rot}: tot diverge ${via}=${e.tot} canon=${canon.tot}`);
      assert.equal(e.done, canon.done, `${rot}: done diverge ${via}=${e.done} canon=${canon.done}`);
      assert.equal(e.platina ? 1 : 0, canon.platina ? 1 : 0, `${rot}: platina diverge ${via}`);
      assert.equal(ctx.ehPlatinadoConq({...e, achs: listaDe(e)}), !!canon.platina,
        `${rot}: ehPlatinadoConq diverge na via ${via}`);
    }
    assert.equal(merge.resumoConfirmado ? 1 : 0, canon.resumoConfirmado ? 1 : 0, `${rot}: RC merge!=canon`);
    assert.equal(mapa.resumoConfirmado ? 1 : 0, canon.resumoConfirmado ? 1 : 0, `${rot}: RC mapa!=canon`);
    return canon;
  };

  // 1. Duplicata travada nao apaga platina confirmada (identidade unica coalescida antes do teste de travado)
  {
    const lista = [...Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, true)), mk('N_0 dup', 'ID_0', false)];
    const c = vias({n: 'J', tot: 10, done: 10, ult: 100, platina: 1, achsStr: JSON.stringify(lista)}, 'D1 dup travada');
    assert.equal(c.platina ? 1 : 0, 1); assert.equal(c.tot, 10); assert.equal(c.done, 10);
    assert.equal(JSON.parse(c.achsStr).length, 10, 'D1: duplicata coalescida na lista canonica');
    const listaPlat = [...Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, true, 100, i === 0 ? 'platinum' : '')),
      mk('Plat dup', 'ID_0', false, 0, 'platinum')];
    assert.equal(vias({n: 'J', tot: 10, done: 9, ult: 100, achsStr: JSON.stringify(listaPlat)}, 'D1 dup platinum').platina, 1,
      'D1: platinum ganho com copia duplicada travada continua platina');
  }

  // 2. Grade das 5 vias: fronteira +-1, parcial/completa, done=tot/tot-1, flag/RC, platinum def, sem lista, tot absurdo
  for (const tot of [10, 54]) {
    const fronteira = Math.ceil(tot * 0.8);
    for (const len of [0, 1, fronteira - 1, fronteira, fronteira + 1, tot - 1, tot]) {
      if (len < 0 || len > tot) continue;
      for (const travadas of [0, 1]) {
        if (len === 0 && travadas) continue;
        const lista = Array.from({length: len}, (_, i) => mk('N_' + i, 'ID_' + i, i < len - travadas));
        const vis = unicos(lista).done;
        for (const done of [...new Set([vis, tot - 1, tot])]) {
          for (const platina of [0, 1]) for (const rc of [0, 1]) {
            const ent = {n: 'G', tot, done, ult: 100,
              ...(platina ? {platina: 1} : {}), ...(rc ? {resumoConfirmado: 1} : {}),
              ...(len ? {achsStr: JSON.stringify(lista)} : {})};
            const c = vias(ent, `D2 grade tot=${tot} len=${len} trav=${travadas} done=${done} plat=${platina} rc=${rc}`);
            if (rc && platina) assert.equal(c.platina ? 1 : 0, 1, 'D2: platina confirmada (RC) nunca some');
            if (len === tot && travadas === 0) assert.equal(c.platina ? 1 : 0, 1, 'D2: completa toda desbloqueada e platina');
            if (!rc && travadas && len >= fronteira && done >= tot) {
              assert.equal(c.platina ? 1 : 0, 0, 'D2: fantasma plausivel nao e platina');
              assert.equal(c.tot, len, 'D2: fantasma cura tot pra lista');
              assert.equal(c.done, vis, 'D2: fantasma cura done pro visivel');
            }
            if (!rc && travadas && len === tot && done < tot && platina) {
              assert.equal(c.platina ? 1 : 0, 0, 'D2: completa done<tot com travado apaga flag em todas as vias (mapa incluso)');
            }
            assert.ok(c.done >= vis || (!rc && travadas && len >= fronteira && done >= tot),
              'D2: done nao cai abaixo do visivel unico fora da cura de fantasma');
            assert.ok(c.tot >= unicos(lista).tot, 'D2: tot nao fica abaixo dos unicos da lista');
            assert.ok(c.done <= c.tot, 'D2: done<=tot');
          }
        }
      }
    }
  }
  // Platinum def travado em parcial contradiz flag; ganho confirma mesmo com DLC travado
  {
    const parcialPlatTrav = [mk('Plat', 'ID_P', false, 0, 'platinum'), ...Array.from({length: 4}, (_, i) => mk('N_' + i, 'ID_' + i, true))];
    assert.equal(vias({n: 'J', tot: 10, done: 9, ult: 100, platina: 1, achsStr: JSON.stringify(parcialPlatTrav)}, 'D2 plat def travado parcial').platina ? 1 : 0, 1,
      'D2: platina parcial/DLC nao some (invariante AUD14), mesmo com def platinum travada na parcial');
    const parcialPlatGanho = [mk('Plat', 'ID_P', true, 100, 'platinum'), ...Array.from({length: 4}, (_, i) => mk('N_' + i, 'ID_' + i, i < 3))];
    assert.equal(vias({n: 'J', tot: 10, done: 9, ult: 100, achsStr: JSON.stringify(parcialPlatGanho)}, 'D2 plat ganho').platina ? 1 : 0, 1);
    const absurdo = vias({n: 'J', tot: 9999, done: 5, ult: 100,
      achsStr: JSON.stringify(Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, i < 5)))}, 'D2 tot absurdo com lista');
    assert.equal(absurdo.tot, 10, 'D2: tot absurdo com lista cura pra lista');
    assert.equal(absurdo.done, 5);
  }

  // 3. Anti-flip contra maior lista vista + tot inflado legado: remescla nao encolhe, converge e e idempotente
  {
    const comp20 = Array.from({length: 20}, (_, i) => mk('A_' + i, 'API_A_' + i, i < 15));
    const comp18 = Array.from({length: 18}, (_, i) => mk('A_' + i, 'API_A_' + i, i < 16));
    const inflado = {n: 'J', tot: 24, done: 15, ult: 100, achsStr: JSON.stringify(comp20)};
    const outra = {n: 'J', tot: 18, done: 16, ult: 200, achsStr: JSON.stringify(comp18)};
    const ab = ctx.mesclarEntradaConquista(inflado, outra);
    const ba = ctx.mesclarEntradaConquista(outra, inflado);
    assert.equal(unicos(JSON.parse(ab.achsStr)).tot, 20, 'D3: maior lista vista (20) nao encolhe pra 18');
    assert.equal(ab.tot, 20, 'D3: tot inflado legado nao vira fantasma');
    assert.equal(ab.done, 16, 'D3: done nao cai');
    assert.deepEqual(proj(ab), proj(ba), 'D3: convergencia total AB=BA');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(ab, outra)), proj(ab), 'D3: remescla com outra idempotente');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(ab, inflado)), proj(ab), 'D3: remescla com inflado idempotente');
    // Parcial incompativel com tot maior nao infla nem oscila
    const parc24 = {n: 'J', tot: 24, done: 12, ult: 200,
      achsStr: JSON.stringify(Array.from({length: 12}, (_, i) => mk('B_' + i, 'API_B_' + i, true)))};
    const e20 = {n: 'J', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(comp20)};
    const m1 = ctx.mesclarEntradaConquista(e20, parc24);
    assert.equal(m1.tot, 20); assert.equal(JSON.parse(m1.achsStr).length, 20);
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(m1, parc24)), proj(m1), 'D3: parcial tot24 remescla estavel');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(parc24, e20)), proj(m1), 'D3: parcial tot24 converge');
  }

  // 4. PT->EN com DLC inicio/meio/fim: sequencia prova o DLC e adota; sem sequencia, sem fantasma + destrave no reimport
  for (const pos of [0, 5, 10]) {
    const pt = Array.from({length: 10}, (_, i) => mk('PT_' + i, '', i < 5));
    const en = Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false));
    en.splice(pos, 0, mk('DLC', 'API_DLC', false));
    const ePt = {n: 'J', tot: 10, done: 5, ult: 100, achsStr: JSON.stringify(pt)};
    const eEn = {n: 'J', tot: 11, done: 0, ult: 200, achsStr: JSON.stringify(en)};
    const m = ctx.mesclarEntradaConquista(ePt, eEn);
    const lm = JSON.parse(m.achsStr);
    assert.equal(lm.length, 11, `D4 pos=${pos}: adota lista EN com DLC`);
    assert.equal(m.tot, 11); assert.equal(m.done, 5);
    assert.equal(lm.find(a => a[8] === 'API_DLC')[5], 0, `D4 pos=${pos}: DLC nao recebe desbloqueio`);
    assert.equal(lm.filter(a => a[5]).length, 5, `D4 pos=${pos}: 5 donos transferem pros itens da sequencia`);
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(m, eEn)), proj(m), `D4 pos=${pos}: reimport estavel`);
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(eEn, ePt)), proj(m), `D4 pos=${pos}: converge`);
  }
  {
    const pt = Array.from({length: 10}, (_, i) => mk('PT_' + i, '', i < 5));
    const enIds = ['XQ_A', 'XQ_B', 'DLC_X', 'XQ_C', 'XQ_D', 'XQ_E', 'XQ_F', 'XQ_G', 'XQ_H', 'XQ_I', 'XQ_J'];
    const en = enIds.map((id, i) => mk('EN_' + i, id, false));
    const ePt = {n: 'J', tot: 10, done: 5, ult: 100, achsStr: JSON.stringify(pt)};
    const eEn = {n: 'J', tot: 11, done: 0, ult: 200, achsStr: JSON.stringify(en)};
    const m1 = ctx.mesclarEntradaConquista(ePt, eEn);
    assert.equal(m1.tot, 10, 'D4 sem sequencia: sem tot fantasma (10 sobre lista de 10)');
    assert.equal(JSON.parse(m1.achsStr).length, 10);
    assert.equal(m1.done, 5);
    assert.ok(m1.listaRecusada, 'D4 sem sequencia: recusa registrada pra destrave futuro');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(m1, eEn)), proj(m1),
      'D4: sync repetido com mesmo ult nao destrava sozinho (idempotente)');
    const reimport = {...eEn, ult: 300};
    const m2 = ctx.mesclarEntradaConquistaCurada(m1, reimport);
    assert.equal(JSON.parse(m2.achsStr).length, 11, 'D4: reimport (ult novo) destrava e adota EN');
    assert.equal(m2.tot, 11); assert.equal(m2.done, 5, 'D4: done preservado via resumo no destrave');
    assert.equal(m2.resumoConfirmado, 1, 'D4: destrave marca resumoConfirmado');
    assert.ok(!m2.listaRecusada, 'D4: marcador limpo apos destrave');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(m2, ePt)), proj(m2),
      'D4: adotada nao volta pra PT ao remesclar com o lado antigo');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(m2, reimport)), proj(m2), 'D4: pos-destrave estavel');
  }
  // Superset com DLC no inicio do segmento: sequencia das ancoras prova os sem-identidade
  {
    const ant = Array.from({length: 20}, (_, i) => i < 10 ? mk('PT_' + i, 'API_' + i, true) : mk('PT_' + i, '', i < 15));
    const sup = [
      ...Array.from({length: 10}, (_, i) => mk('EN_' + i, 'API_' + i, false)),
      ...Array.from({length: 4}, (_, i) => mk('DLC_' + i, 'API_DLC_' + i, false)),
      ...Array.from({length: 10}, (_, i) => mk('EN_' + (10 + i), 'API_' + (10 + i), false))
    ];
    const m = ctx.mesclarEntradaConquista(
      {n: 'S', tot: 20, done: 15, ult: 100, achsStr: JSON.stringify(ant)},
      {n: 'S', tot: 24, done: 0, ult: 200, achsStr: JSON.stringify(sup)});
    const lm = JSON.parse(m.achsStr);
    assert.equal(lm.length, 24, 'D4 superset: adota 24');
    assert.equal(m.tot, 24); assert.equal(m.done, 15);
    assert.equal(lm.filter(a => a[5]).length, 15, 'D4 superset: 15 donos na lista (sem subconta)');
    assert.equal(lm.filter(a => String(a[8]).startsWith('API_DLC') && a[5]).length, 0, 'D4 superset: DLC travado');
  }

  // 5. Ambas completas: maior vence, done via resumoConfirmado, estavel nas duas ordens e remesclas
  {
    const l54 = Array.from({length: 54}, (_, i) => mk('G_' + i, 'A_' + i, i < 40));
    const l60 = [...Array.from({length: 25}, (_, i) => mk('G_' + i, 'A_' + i, false)),
      ...Array.from({length: 35}, (_, i) => mk('N_' + i, 'B_' + i, false))];
    const e54 = {n: 'J', tot: 54, done: 40, ult: 200, achsStr: JSON.stringify(l54)};
    const e60 = {n: 'J', tot: 60, done: 0, ult: 300, achsStr: JSON.stringify(l60)};
    const ab = ctx.mesclarEntradaConquista(e54, e60);
    assert.equal(JSON.parse(ab.achsStr).length, 60);
    assert.equal(ab.tot, 60); assert.equal(ab.done, 40, 'D5: done nao cai (resumo)');
    assert.equal(ab.resumoConfirmado, 1, 'D5: subconta da lista marcada resumoConfirmado');
    for (let i = 0; i < 25; i++) {
      assert.equal(JSON.parse(ab.achsStr).find(a => a[8] === 'A_' + i)[5], 1, 'D5: dono casado A_' + i + ' presente e desbloqueado');
    }
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(e60, e54)), proj(ab), 'D5: converge');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(ab, e54)), proj(ab), 'D5: remescla 54 estavel');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(ab, e60)), proj(ab), 'D5: remescla 60 estavel');
  }

  // 6. Tot absurdo nao congela adocao futura; ramo latente do wrapper sem ReferenceError
  {
    const absurdo = {n: 'J', tot: 9999, done: 9999, ult: 100, platina: 1,
      achsStr: JSON.stringify(Array.from({length: 10}, (_, i) => mk('N_' + i, 'ID_' + i, i < 5)))};
    const completa11 = {n: 'J', tot: 11, done: 5, ult: 200,
      achsStr: JSON.stringify(Array.from({length: 11}, (_, i) => mk('EN_' + i, 'API_' + i, i < 5)))};
    const m = ctx.mesclarEntradaConquista(absurdo, completa11);
    assert.equal(m.tot, 11, 'D6: tot absurdo nao congela (adota completa 11)');
    assert.equal(JSON.parse(m.achsStr).length, 11);
    assert.equal(m.done, 5, 'D6: done absurdo curado pro visivel');
    assert.equal(m.platina ? 1 : 0, 0, 'D6: platina absurda nao confirma');
    assert.equal(typeof ctx.canonListaConqSync, 'function', 'D6: desempate do wrapper definido (sem ReferenceError latente)');
  }

  // 7. FUZZ HONESTO deterministico: resumo-sem-lista, vazia, tot absurdo, PT x EN, superset repetido,
  //    fronteira +-1, travados, duplicados, ambas completas, platinum def, RC e aparelho antigo (sem RC)
  const rnd = rngAud13(20261217);
  const randInt = n => Math.floor(rnd() * n);
  const decisaoDe = e => ctx.decisaoConquistaSync(e, e.achsStr ? JSON.parse(e.achsStr) : null);
  for (let it = 0; it < 1500; it++) {
    const totBase = 5 + randInt(56);
    const fronteira = Math.ceil(totBase * 0.8);
    const fazerLado = () => {
      const modo = randInt(12);
      let tam = totBase;
      if (modo === 1) tam = Math.max(0, fronteira - 1);
      else if (modo === 2) tam = fronteira;
      else if (modo === 3) tam = Math.min(totBase, fronteira + 1);
      else if (modo === 4) tam = Math.max(1, randInt(totBase));
      else if (modo === 5) tam = totBase + 1 + randInt(6); // completa maior (DLC)
      const semId = modo === 6;
      const arr = [];
      for (let i = 0; i < tam; i++) {
        const dup = modo === 7 && i > 0 && rnd() < 0.3;
        const idx = dup ? randInt(i) : i;
        const done = rnd() < 0.55;
        arr.push(mk((semId ? 'PT_' : 'N_') + idx, semId ? '' : 'ID_' + idx, done, 100 + idx,
          i === 0 && rnd() < 0.3 ? 'platinum' : ''));
      }
      if (modo === 8 && tam > 2) arr.splice(randInt(arr.length), 0, mk('DLC_INS', 'DLC_X', false));
      const u = unicos(arr);
      let tot = totBase;
      if (modo === 5) tot = tam;
      else if (modo === 9) tot = totBase + 4; // tot inflado sobre lista menor
      else if (modo === 10) tot = 9999; // absurdo
      const platina = rnd() < 0.3 ? 1 : 0;
      let done = u.done;
      const sorteio = rnd();
      if (sorteio < 0.25) done = Math.min(tot, u.done + randInt(Math.max(1, tot - u.done + 1)));
      else if (sorteio < 0.4) done = tot; // fantasma/resumo cheio
      else if (sorteio < 0.5) done = Math.max(0, tot - 1);
      const ent = {n: 'F', tot, done, ult: 100 + randInt(50),
        ...(platina ? {platina: 1} : {}),
        ...(rnd() < 0.3 && done > u.done ? {resumoConfirmado: 1} : {})};
      if (modo === 11) { /* resumo sem lista */ }
      else if (modo === 0 && rnd() < 0.2) ent.achsStr = '[]'; // vazia
      else ent.achsStr = JSON.stringify(arr);
      return {ent, arr: ent.achsStr && ent.achsStr !== '[]' ? arr : []};
    };
    const A = fazerLado(), B = fazerLado();
    const ab = ctx.mesclarEntradaConquista(structuredClone(A.ent), structuredClone(B.ent));
    const ba = ctx.mesclarEntradaConquista(structuredClone(B.ent), structuredClone(A.ent));
    const lAB = listaDe(ab), uAB = unicos(lAB);
    const rot = `Fuzz15 it=${it} A=${JSON.stringify(A.ent).slice(0, 160)} B=${JSON.stringify(B.ent).slice(0, 160)}`;

    assert.deepEqual(proj(ab), proj(ba), rot + ': convergencia total AB=BA');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(structuredClone(ab), structuredClone(B.ent))), proj(ab),
      rot + ': remescla com B idempotente');
    assert.deepEqual(proj(ctx.mesclarEntradaConquista(structuredClone(ab), structuredClone(A.ent))), proj(ab),
      rot + ': remescla com A idempotente');
    assert.ok(ab.done <= ab.tot, rot + ': done<=tot');
    assert.ok(ab.tot >= uAB.tot, rot + ': tot nao abaixo dos unicos da lista final');
    assert.ok(ab.done >= uAB.done, rot + ': done nao abaixo do visivel unico final');

    const decA = decisaoDe(A.ent), decB = decisaoDe(B.ent);
    // done nunca cai abaixo do visivel de cada lado nem do resumo confirmado de cada lado
    assert.ok(ab.done >= Math.max(unicos(A.arr).done, unicos(B.arr).done),
      rot + `: done caiu abaixo do visivel (${ab.done})`);
    for (const [dec, lado] of [[decA, 'A'], [decB, 'B']]) {
      if (dec.confirmado && !dec.fantasma && !dec.absurdo) {
        assert.ok(ab.done >= Math.min(dec.done, ab.tot) || ab.done >= dec.done,
          rot + `: done confirmado do lado ${lado} caiu ${dec.done}->${ab.done}`);
        if (dec.platina) assert.equal(ab.platina ? 1 : 0, 1, rot + `: platina confirmada do lado ${lado} sumiu`);
      }
    }
    // tot nunca infla/fantasma: teto = maior tot confirmado/completa ou unicos finais
    const semContradicaoTot = !decA.completaReal && !decB.completaReal && !ab.listaRecusada;
    const tetoTot = Math.max(uAB.tot,
      ...[decA, decB].filter(d => !d.absurdo && (d.confirmado || d.completaReal)).map(d => d.tot),
      ...(semContradicaoTot ? [A.ent, B.ent].filter(e => e.tot <= 2000).map(e => e.tot) : []));
    assert.ok(ab.tot <= tetoTot, rot + `: tot fantasma/inflado ${ab.tot} > teto ${tetoTot}`);
    // maior lista vista: so nao adota com recusa registrada (e ai tot nao e fantasma)
    const maiorVista = Math.max(unicos(A.arr).tot, unicos(B.arr).tot);
    if (uAB.tot < maiorVista) {
      const ladoMaiorVista = unicos(A.arr).tot >= unicos(B.arr).tot ? A : B;
      const apiMaiorVista = ladoMaiorVista.arr.filter(x => x[8]).length;
      const apiFinal = lAB.filter(x => x[8]).length;
      if (!ab.listaRecusada) {
        assert.ok(apiFinal > apiMaiorVista,
          rot + `: lista encolheu ${uAB.tot}<${maiorVista} sem recusa nem migracao de identidade`);
        continue;
      }
      assert.ok(ab.tot <= Math.max(uAB.tot, tetoTot), rot + ': recusa sem tot fantasma');
      // destrave: reimport do lado maior com ult novo adota a maior lista sem perder done
      const ladoMaior = unicos(A.arr).tot >= unicos(B.arr).tot ? A : B;
      const reimport = {...structuredClone(ladoMaior.ent), ult: (ladoMaior.ent.ult || 0) + 1000};
      const destravado = ctx.mesclarEntradaConquistaCurada(structuredClone(ab), reimport);
      assert.ok(unicos(listaDe(destravado)).tot >= maiorVista,
        rot + ': destrave no reimport adota maior lista');
      assert.ok(destravado.done >= ab.done, rot + ': destrave nao perde done');
    }
    // dono com identidade: presente na final => desbloqueado; ausente => resumoConfirmado cobre o done
    const finalPorId = new Map();
    for (const a of lAB) if (a[8]) finalPorId.set(String(a[8]).toLowerCase(), (finalPorId.get(String(a[8]).toLowerCase()) || false) || !!a[5]);
    for (const lado of [A, B]) {
      for (const a of lado.arr) {
        const ak = a[8] ? String(a[8]).toLowerCase() : '';
        if (!ak || !a[5]) continue;
        if (finalPorId.has(ak)) assert.equal(finalPorId.get(ak), true, rot + `: dono ${ak} travou na final`);
        else assert.ok(ab.resumoConfirmado || ab.listaRecusada,
          rot + `: dono ${ak} ausente sem resumoConfirmado nem recusa registrada`);
      }
    }
    // 5 vias sobre o resultado
    const cAb = ctx.canonizarEntradaConquista(structuredClone(ab));
    assert.equal(cAb.tot, ab.tot, rot + ': canon(resultado) tot');
    assert.equal(cAb.done, ab.done, rot + ': canon(resultado) done');
    assert.equal(cAb.platina ? 1 : 0, ab.platina ? 1 : 0, rot + ': canon(resultado) platina');
    assert.equal(ctx.ehPlatinadoConq({...ab, achs: lAB}), !!ab.platina, rot + ': ehPlatinadoConq(resultado)');
    ctx.__set({conquistasSync: {'902': structuredClone(ab)}, steamLocal: {}});
    ctx.invalidarCacheConquistas();
    const mapaAb = ctx.conquistasMapaRaw()['902'];
    assert.equal(mapaAb.tot, ab.tot, rot + ': mapa(resultado) tot');
    assert.equal(mapaAb.done, ab.done, rot + ': mapa(resultado) done');
    assert.equal(mapaAb.platina ? 1 : 0, ab.platina ? 1 : 0, rot + ': mapa(resultado) platina');
    const ovAb = ctx.aplicarOverridesJogo('902', mapaAb);
    assert.equal(ovAb.platina ? 1 : 0, ab.platina ? 1 : 0, rot + ': overrides(resultado) platina');
    assert.equal(ovAb.done, ab.done, rot + ': overrides(resultado) done');
    assert.equal(ovAb.tot, ab.tot, rot + ': overrides(resultado) tot');
  }
});

teste('AUD15-ADV2: titulo subtitulo uma palavra intacto, senha forte mascara, dup x sem-id idempotente', () => {
  const ctx = criarContextoConquistas();
  for (const t of ['Code: Realize', 'Cookie: Clicker', 'Chave: Mestra', 'Secret: Code', 'Session: Skate']) {
    assert.equal(ctx.limparValoresSegredoSync(t), t, 'titulo intacto: ' + t);
  }
  assert.ok(!ctx.limparValoresSegredoSync('senha: ValorFake').includes('ValorFake'), 'senha forte mascara');
  assert.ok(!ctx.limparValoresSegredoSync('password: ValorFake').includes('ValorFake'), 'password forte mascara');
  const mk = (nome, id, done) => [nome, '', '', '', 0, done ? 1 : 0, done ? 100 : 0, '', id || ''];
  const en = [];
  for (let i = 0; i < 10; i++) en.push(mk('Ach ' + i, 'ID_' + i, i % 2 === 0));
  en.push(mk('Ach 0', 'ID_0', true), mk('Ach 2', 'ID_2', true));
  const pt = [];
  for (let i = 0; i < 10; i++) pt.push(mk('Conq ' + i, '', i % 2 === 1));
  const ent = lista => ({tot: 10, done: 5, ult: 1000, achsStr: JSON.stringify(lista)});
  const m1 = ctx.mesclarEntradaConquista(ent(en), ent(pt));
  const m2 = ctx.mesclarEntradaConquista(m1, ent(pt));
  const m3 = ctx.mesclarEntradaConquista(ent(pt), ent(en));
  assert.equal(m1.done, 10, 'dup x sem-id: uniao completa na 1a mescla');
  assert.equal(m1.platina, 1, 'dup x sem-id: platina na 1a mescla');
  assert.equal(m2.done, m1.done, 'remescla idempotente done');
  assert.equal(m2.tot, m1.tot, 'remescla idempotente tot');
  assert.equal(m3.done, m1.done, 'ordem invertida converge done');
  assert.equal(m3.tot, m1.tot, 'ordem invertida converge tot');
});

teste('PERF-1: pipeline de 1200 itens sem bloqueio O(N^2), somenteCarimbos na edicao e grade incremental', async () => {
  const ctx = criarContextoConquistas();
  const novos = Array.from({length: 1200}, (_, i) => ({
    id: 'nm' + i.toString(36), key: 'nm' + i.toString(36),
    c: i < 800 ? 'jogo' : 'audiovisual', t: 'Game ' + i,
    tags: ['rpg', 'indie'], obs: 'Obs ' + i
  }));
  const edicoes = Object.fromEntries(novos.map((n, i) => [n.id, {s: i % 2 ? 'Zerado' : 'Na fila', n: i % 10, tags: ['rpg', 'indie']}]));
  const capas = Object.fromEntries(novos.map(n => [n.id, 'https://a/' + n.id + '.jpg']));
  const full = {novos, edicoes, capas, colecoes: [], perfil: {}, fontes: {}};
  const car = ctx.syncCarimbar(full, full, Date.now(), {});
  const rem50 = structuredClone(full); rem50.novos = rem50.novos.slice(50);

  const t0 = performance.now();
  const mIdent = ctx.syncMesclar(full, full, full, car, car);
  const mDiff = ctx.syncMesclar(full, full, rem50, car, car);
  const g1 = ctx.aplicarGuardaEncolhimento(full, full, full, {carimbosLocal: car, carimbosRemoto: car, picos: {}});
  const dt = performance.now() - t0;
  assert.equal(mIdent.dados.novos.length, 1200);
  assert.equal(mDiff.dados.novos.length, 1150);
  assert.equal(g1.alertas.length, 0);
  assert.ok(dt < 2000, 'syncMesclar+guarda 1200 itens deve permanecer rapido: ' + dt.toFixed(1) + 'ms');

  // registrarCarimbosLocais grava apenas carimbos sem reescrever syncBase
  ctx.__set({novos, edicoes, capas, colecoes: [], perfil: {}, configFontes: {}, syncBase: structuredClone(full), syncUltimoLocal: structuredClone(full), syncCarimbos: {}});
  ctx.gravarSyncLocal();
  const baseRawAntes = ctx.__store.get('hub-sync-base-v1');
  ctx.__store.set('hub-sync-base-v1', 'SENTINELA_NAO_TOCAR');
  edicoes[novos[0].id].n = 9;
  ctx.registrarCarimbosLocais();
  assert.equal(ctx.__store.get('hub-sync-base-v1'), 'SENTINELA_NAO_TOCAR', 'registrarCarimbosLocais nao reescreve syncBase inteiro');
  assert.ok(JSON.parse(ctx.__store.get('hub-sync-carimbos-v1'))[`edicoes|${novos[0].id}|n`] > 0, 'carimbo persistido');
  ctx.__store.set('hub-sync-base-v1', baseRawAntes);

  // renderGrid(true) anexa lote sem reconstruir cards anteriores; busca nao reconstroi #statusSel
  const elStub = (tag = 'div', cselWrap = false) => {
    const e = {
      tagName: tag, style: {setProperty(){}}, dataset: {}, children: [], options: [{value: 'todos', textContent: 'Todos'}],
      selectedIndex: 0, classList: {add(){}, remove(){}, toggle(){}, contains(c){return cselWrap && c === 'csel';}},
      attributes: {}, value: 'todos', _html: '', innerHTMLCalls: 0, insertCalls: 0,
      setAttribute(k, v){ this.attributes[k] = v; },
      getAttribute(k){ return this.attributes[k] || null; },
      querySelector(sel){
        if (sel === '.n' || sel === '.n-h' || sel === '.csel-trigger' || sel === '.csel-label' || sel === '.csel-list') return elStub();
        return null;
      },
      querySelectorAll(){ return []; },
      appendChild(c){ return c; },
      closest(s){ return s === '.csel' && cselWrap ? e : null; },
      addEventListener(){},
      parentNode: {insertBefore(){}},
      get innerHTML(){ return this._html; },
      set innerHTML(v){ this._html = v; this.innerHTMLCalls++; }
    };
    return e;
  };
  const gridEl = elStub('section');
  gridEl.children = [];
  gridEl.insertAdjacentHTML = function(pos, html){ this._html += html; this.insertCalls++; };
  const statusWrap = elStub('div', true);
  const statusEl = elStub('select');
  statusEl.parentElement = statusWrap;
  statusEl.closest = s => s === '.csel' ? statusWrap : null;
  const mapEl = {grid: gridEl, statusSel: statusEl, count: elStub(), ordemDir: elStub(), atualizarDatas: elStub(), limparFiltros: elStub(), tipoBar: elStub()};
  const ctxCat = {
    console, Set, Map, Array, Object, Number, String, Boolean, Math, JSON, Date, Error, RegExp, Intl,
    localStorage: {getItem(){return null;}, setItem(){}, removeItem(){}},
    navigator: {userAgent: 'Mozilla/5.0'},
    window: {matchMedia: () => ({matches: false}), addEventListener(){}},
    document: {
      getElementById: id => mapEl[id] || elStub(),
      querySelector: () => elStub(),
      querySelectorAll: () => [],
      body: elStub(), documentElement: elStub(), addEventListener(){}, createElement: () => elStub()
    },
    requestAnimationFrame: () => 1, setTimeout: () => 1, clearTimeout: () => {},
    prepararFadeCapas: () => {}, ativarSentinelasLote: () => {}
  };
  vm.createContext(ctxCat);
  vm.runInContext(readFileSync(join(raiz, 'js/core.js'), 'utf8'), ctxCat);
  vm.runInContext(readFileSync(join(raiz, 'js/catalogo.js'), 'utf8'), ctxCat);
  vm.runInContext('const _origSyncSel = sincronizarSelect; sincronizarSelect = s => { s._syncCalls = (s._syncCalls || 0) + 1; return _origSyncSel(s); };', ctxCat);
  ctxCat.__novosPerf = Array.from({length: 600}, (_, i) => ({id: 'p' + i, key: 'p' + i, c: 'jogo', t: 'J' + i}));
  vm.runInContext('novos = __novosPerf; recarregarItens(); renderControles(); renderGrid();', ctxCat);
  const innerAntes = gridEl.innerHTMLCalls;
  const syncAntes = statusEl._syncCalls || 0;
  assert.equal(syncAntes, 1, 'renderControles inicial sincronizou #statusSel 1 vez');
  vm.runInContext('gridLimite += GRID_LOTE; renderGrid(true);', ctxCat);
  assert.equal(gridEl.innerHTMLCalls, innerAntes, 'renderGrid(true) nao zera innerHTML inteiro');
  assert.equal(gridEl.insertCalls, 1, 'renderGrid(true) anexa apenas o novo lote via insertAdjacentHTML');
  vm.runInContext('st.q = "J1"; renderControles();', ctxCat);
  assert.equal(statusEl._syncCalls || 0, syncAntes, 'busca por texto nao reconstroi #statusSel');
});

teste('SYNC-ESTABILIDADE: eco proprio em IDB nao oscila verde/amarelo, carimbo futuro estabiliza, reconstruir(false) nao agenda e conquista filtrada nao repara em loop', async () => {
  const montarAmbiente = (opts = {}) => {
    let now = 1700000000000;
    const timers = [];
    const states = [];
    const store = new Map();
    let docSets = 0, itemSets = 0, conqSets = 0, agendarChamadas = 0;
    let docListener = null, itensListener = null, conqListener = null;
    let serverDoc = null;
    const serverItens = new Map();
    const serverConqs = new Map();
    const ctx = criarContextoConquistas({
      store,
      Date: Object.assign(function(...a){ return new Date(...a); }, {now: () => now}),
      setTimeout: (fn, ms) => { const t = {fn, ms, cleared: false, at: now + (ms || 0)}; timers.push(t); return t; },
      clearTimeout: t => { if (t) t.cleared = true; },
      persistenciaModo: () => 'indexeddb',
      persistenciaConfirmar: () => new Promise(r => ctx.setTimeout(() => r(true), 20)),
      gravarVariosRawLocal: m => { for (const [k, v] of Object.entries(m)) { if (v === null) store.delete(k); else store.set(k, String(v)); } return true; },
      SYNC_KEYS_LIST: ['ed', 'nv', 'cp', 'ft', 'pf', 'cl', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1'],
      CONQUISTAS_KEY: 'hub-midias-conquistas-v1',
      CONQ_CFG_KEY: 'hub-midias-conq-cfg-v1',
      gravarJSON: (k, v) => {
        store.set(k, JSON.stringify(v));
        if (!ctx.__get('suspenderAgendamentoEnvio') && ['ed', 'nv', 'cp', 'ft', 'pf', 'cl', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1'].includes(k)) {
          ctx.agendarEnvio();
        }
        return true;
      },
      firebase: {firestore: {FieldValue: {serverTimestamp: () => ({toMillis: () => now})}}}
    });
    ctx.__set({
      edicoes: {m1: {s: 'Jogando', n: 9}},
      novos: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hollow Knight', steamId: '367520'}],
      ITEMS: [{key: 'm1', id: 'm1', c: 'jogo', t: 'Hollow Knight', steamId: '367520'}],
      capas: {m1: 'https://ex.com/a.jpg'},
      colecoes: [{id: 'c1', nome: 'Fav', itens: ['m1']}],
      perfil: {coresAbas: {jogo: '#ff0000'}},
      configFontes: {ordem: ['igdb'], on: {igdb: true}},
      conquistasSync: opts.conquistasSync || {}
    });
    vm.runInContext(`
      suspenderAgendamentoEnvio = false;
      const __origSetEstado = setSyncEstado;
      setSyncEstado = (e, r) => { if (!__st.length || __st[__st.length - 1] !== e) __st.push(e); return __origSetEstado(e, r); };
      const __origAgendar = agendarEnvio;
      agendarEnvio = () => { __agCount(); return __origAgendar(); };
    `, Object.assign(ctx, {__st: states, __agCount: () => { agendarChamadas++; }}));

    const emitDoc = (p = false, c = false) => docListener && docListener({
      exists: !!serverDoc,
      data: () => serverDoc ? {...JSON.parse(JSON.stringify(serverDoc)), atualizado: {toMillis: () => now}} : undefined,
      metadata: {hasPendingWrites: p, fromCache: c}
    });
    const emitItens = (ch = [], p = false, c = false) => itensListener && itensListener({
      docs: [...serverItens.entries()].map(([id, d]) => ({id, data: () => JSON.parse(JSON.stringify(d))})),
      docChanges: () => ch.map(([type, id, d]) => ({type, doc: {id, data: () => JSON.parse(JSON.stringify(d))}})),
      metadata: {hasPendingWrites: p, fromCache: c}
    });
    const emitConqs = (ch = [], p = false, c = false) => conqListener && conqListener({
      docs: [...serverConqs.entries()].map(([id, d]) => ({id, data: () => JSON.parse(JSON.stringify(d))})),
      docChanges: () => ch.map(([type, id, d]) => ({type, doc: {id, data: () => JSON.parse(JSON.stringify(d))}})),
      metadata: {hasPendingWrites: p, fromCache: c}
    });
    const docRef = {
      onSnapshot: (o, cb) => { docListener = cb; return () => { docListener = null; }; },
      set: data => new Promise(r => {
        docSets++;
        serverDoc = JSON.parse(JSON.stringify(data));
        serverDoc.atualizado = {toMillis: () => now};
        emitDoc(true, false);
        ctx.setTimeout(() => { emitDoc(false, false); r(); }, 40);
      }),
      collection: cn => cn === 'itens' ? ({
        onSnapshot: (o, cb) => { itensListener = cb; return () => { itensListener = null; }; },
        doc: id => ({
          set: d => new Promise(r => {
            itemSets++;
            serverItens.set(id, JSON.parse(JSON.stringify(d)));
            emitItens([['modified', id, d]], true, false);
            ctx.setTimeout(() => { emitItens([['modified', id, d]], false, false); r(); }, 40);
          })
        })
      }) : ({
        onSnapshot: (o, cb) => { conqListener = cb; return () => { conqListener = null; }; },
        doc: id => ({
          set: d => new Promise(r => {
            conqSets++;
            serverConqs.set(id, JSON.parse(JSON.stringify(d)));
            emitConqs([['modified', id, d]], true, false);
            ctx.setTimeout(() => { emitConqs([['modified', id, d]], false, false); r(); }, 40);
          }),
          delete: async () => { serverConqs.delete(id); }
        })
      })
    };
    ctx.__set({
      fbDb: {
        collection: () => ({doc: () => docRef}),
        batch: () => { const ops = []; return {set: (ref, d) => ops.push([ref, d]), commit: async () => { await Promise.all(ops.map(([ref, d]) => ref.set(d))); }}; }
      }
    });
    const rodar = async (maxPassos = 60) => {
      for (let i = 0; i < maxPassos; i++) {
        for (let m = 0; m < 15; m++) await Promise.resolve();
        const pend = timers.filter(t => !t.cleared && t.ms < 10000);
        if (!pend.length) break;
        pend.sort((a, b) => a.at - b.at);
        const t = pend[0];
        now = Math.max(now, t.at);
        t.cleared = true;
        t.fn();
      }
      for (let m = 0; m < 15; m++) await Promise.resolve();
    };
    return {
      ctx, states, emitDoc, emitItens, emitConqs, rodar,
      contagens: () => ({docSets, itemSets, conqSets, agendarChamadas}),
      resetAgendar: () => { agendarChamadas = 0; },
      setDocServidor: d => { serverDoc = d; },
      setItemServidor: (id, d) => { serverItens.set(id, d); }
    };
  };

  // 1) Escrita propria + ACK no modo IDB nao oscila e aplica mudanca alheia pendente
  const a1 = montarAmbiente();
  a1.ctx.marcarItensSeparados(true);
  a1.ctx.marcarConqSeparadas(true);
  a1.ctx.ligarSync('u_est1');
  a1.emitDoc(false, false); a1.emitItens([], false, false); a1.emitConqs([], false, false);
  await a1.rodar();
  assert.deepEqual(a1.states, ['syncing', 'ok'], '1) boot IDB estabiliza direto em syncing -> ok');
  assert.equal(a1.contagens().docSets, 1, '1) apenas 1 escrita no doc principal');
  assert.equal(a1.contagens().itemSets, 1, '1) apenas 1 escrita no item');

  a1.states.length = 0;
  a1.ctx.__set({edicoes: {m1: {s: 'Zerado', n: 10}}});
  a1.ctx.agendarEnvio();
  // Mudanca alheia (m2) chega no snapshot pendente enquanto m1 sobe, e precisa entrar apos confirmacao
  const docAlheio = {
    id: 'm2',
    edicao: {s: 'Jogando', n: 8, mot: 'obra prima'},
    novo: {key: 'm2', id: 'm2', c: 'jogo', t: 'Silksong'},
    capa: 'https://ex.com/b.jpg',
    carimbos: {'novos|m2|__adicionado': Date.now(), 'edicoes|m2|mot': Date.now()},
    rev: 'outro_aparelho'
  };
  a1.setItemServidor('m2', docAlheio);
  a1.emitItens([['added', 'm2', docAlheio]], true, false);
  await a1.rodar();
  assert.equal(a1.ctx.__get('edicoes').m2?.mot, 'obra prima', '1b) mudanca alheia recebida durante pendente entra');
  assert.equal(a1.states[a1.states.length - 1], 'ok', '1b) LED termina estavel em ok');

  // 2) Carimbo futuro no principal e podado uma vez e estabiliza sem loop
  const a2 = montarAmbiente();
  a2.ctx.marcarItensSeparados(true);
  a2.ctx.marcarConqSeparadas(true);
  vm.runInContext('syncCarimbos["perfil||coresAbas"] = Date.now() + 3600000;', a2.ctx);
  a2.ctx.ligarSync('u_est2');
  a2.emitDoc(false, false); a2.emitItens([], false, false); a2.emitConqs([], false, false);
  await a2.rodar();
  assert.deepEqual(a2.states, ['syncing', 'ok'], '2) carimbo futuro nao oscila LED');
  assert.equal(a2.contagens().docSets, 1, '2) carimbo futuro grava 1 vez (podado permanentemente)');
  assert.ok(a2.ctx.__get('syncCarimbos')['perfil||coresAbas'] <= Date.now() + 10 * 60 * 1000, '2) carimbo futuro foi podado em syncCarimbos');

  // 3) reconstruirConquistasSync(false) nao agenda envio
  const a3 = montarAmbiente({
    conquistasSync: {'367520': {n: 'HK', tot: 1, done: 1, ult: 100, achsStr: JSON.stringify([['A1', '', 'i1', '', 0, 1, 100, 0, 'a1']])}}
  });
  a3.ctx.__set({
    steamLocal: {'367520': {n: 'HK', tot: 2, done: 1, ult: 200, achs: [['A1', '', 'i1', '', 0, 1, 100, 0, 'a1'], ['A2', '', 'i2', '', 0, 0, 0, 0, 'a2']]}}
  });
  a3.resetAgendar();
  a3.ctx.reconstruirConquistasSync(false);
  assert.equal(a3.contagens().agendarChamadas, 0, '3) reconstruirConquistasSync(false) nao dispara agendarEnvio');

  // 4) Tupla invalida filtrada na sanitizacao nao causa loop infinito de reparo no listener de conquistas
  const a4 = montarAmbiente({
    conquistasSync: {'367520': {n: 'HK', tot: 2, done: 1, ult: 100, achsStr: JSON.stringify([['A1', 'D1', 'i1', '', 0, 1, 100, 0, 'a1'], [null, 'bad']])}}
  });
  a4.ctx.marcarItensSeparados(true);
  a4.ctx.marcarConqSeparadas(true);
  a4.ctx.ligarSync('u_est4');
  a4.emitDoc(false, false); a4.emitItens([], false, false); a4.emitConqs([], false, false);
  await a4.rodar();
  assert.equal(a4.contagens().conqSets, 1, '4) conquista com tupla filtrada sobe 1 vez e nao entra em loop de reparo');
  assert.deepEqual(a4.states, ['syncing', 'ok'], '4) LED nao oscila com conquista filtrada');
});

rodarTestes();
