/* Testes de fumaça do Hub. Rode com: node testes/smoke.mjs
   O commit_hub.ps1 roda isto antes de publicar e aborta se algo falhar. */
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
let passaram = 0;
function teste(nome, fn){
  try { fn(); passaram++; console.log('  ok  ' + nome); }
  catch (e) { console.error('FALHOU  ' + nome + '\n  ' + e.message); process.exitCode = 1; }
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
  const refs = [...html.matchAll(/(?:src|href)="(js\/[^"?]+|css\/[^"?]+|manifest\.json)[^"]*"/g)].map(m => m[1]);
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
  assert.equal(segunda[5], 0, 'nao pode desbloquear Segunda por indice');
  assert.equal(lista.find(a => a[0] === 'Primeira')[5], 1);
  assert.equal(lista.find(a => a[0] === 'OutraA')[5], 1);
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

teste('sw.js nao pre-cacheia js/ ou css/ sem ?v=', () => {
  let arquivos = [];
  const ctx = {
    self: {addEventListener: () => {}, skipWaiting: () => {}, clients: {claim: () => {}}},
    caches: {}, fetch: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'sw.js'), 'utf8') + '\nthis.__ARQ = ARQUIVOS;', ctx);
  arquivos = ctx.__ARQ;
  assert.ok(Array.isArray(arquivos) && arquivos.length > 0);
  assert.equal(arquivos.some(a => /^(js|css)\//.test(a) && !a.includes('?v=')), false);
});

teste('firebase.js trava enviarAgora com fbDocPronto e sem setTimeout cego de 2500ms', () => {
  const src = readFileSync(join(raiz, 'js/firebase.js'), 'utf8');
  assert.ok(src.includes('if (!fbDocRef || !fbDocPronto) return;'));
  assert.equal(/setTimeout\s*\([^)]*enviarAgora\(\)\s*,\s*2500\s*\)/.test(src), false);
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
  // Desocultar intencionalmente num aparelho quando estava na base deve desocultar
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

teste('SYNC-3: firebase.js limita relogioOffset com MAX_RELOGIO_OFFSET e usa syncBase || null', () => {
  const src = readFileSync(join(raiz, 'js/firebase.js'), 'utf8');
  assert.ok(src.includes('MAX_RELOGIO_OFFSET'));
  assert.ok(src.includes('const base = syncBase || null;'));
});

console.log(`\n${passaram} testes passaram${process.exitCode ? ' (com falhas acima)' : ''}.`);
