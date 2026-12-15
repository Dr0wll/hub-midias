/* ---------- sincronização segura: mescla de três vias ----------
   Em vez de "quem sincroniza por último sobrescreve tudo", cada campo é
   comparado com a última versão comum aos dois aparelhos (a base):
   - só um lado mudou  -> vale a mudança desse lado;
   - os dois mudaram campos diferentes -> as duas mudanças sobrevivem;
   - os dois mudaram o mesmo campo -> vence a edição mais recente pelo
     carimbo de horário da edição (não o da sincronização), e a perdedora
     fica registrada como conflito para poder desfazer.
   Funções puras, testadas em testes/smoke.mjs. */

const SYNC_SECOES_MAPA = ['edicoes', 'capas', 'perfil', 'fontes']; // objeto; edicoes é mapa de mapas
const SYNC_SECOES_LISTA = ['novos', 'colecoes'];                    // lista de objetos com key/id

function syncIgual(a, b){
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
function syncClone(v){
  if (v == null) return v;
  const s = JSON.stringify(v);
  return s === undefined ? undefined : JSON.parse(s);
}
/* Atribuição segura em mapa por nome: '__proto__' vira propriedade própria
   (sem trocar o protótipo) e 'toString'/'constructor' sombreiam o herdado.
   Leitura em mapa por nome é sempre com Object.hasOwn. */
function definirMapaSeguro(obj, chave, valor){
  Object.defineProperty(obj, chave, {value: valor, enumerable: true, writable: true, configurable: true});
  return obj;
}
function lerMapaSeguro(obj, chave){
  return (obj && typeof obj === 'object' && Object.hasOwn(obj, chave)) ? obj[chave] : undefined;
}
/* Clone de campo desconhecido com teto de tamanho (extensibilidade sem
   recriar documento gigante). Nomes de segredo nunca são preservados. */
const SYNC_CAMPOS_SEGREDO = new Set(['psnkey', 'sgdb', 'apikey', 'api_key', 'token', 'accesstoken', 'senha', 'password', 'secret', 'chaves', 'npsso']);
function clonarDesconhecidoSync(v, orcamento, prof = 0){
  if (v === null || typeof v === 'boolean') { orcamento.restante -= 5; return v; }
  if (typeof v === 'number') { orcamento.restante -= 12; return Number.isFinite(v) ? v : null; }
  if (typeof v === 'string') {
    const s = v.slice(0, Math.max(0, Math.min(2000, orcamento.restante)));
    orcamento.restante -= s.length + 2;
    return s;
  }
  if (prof >= 3 || typeof v !== 'object' || orcamento.restante <= 0) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    for (const el of v.slice(0, 200)) {
      if (orcamento.restante <= 0) break;
      const cl = clonarDesconhecidoSync(el, orcamento, prof + 1);
      if (cl !== undefined) out.push(cl);
    }
    return out;
  }
  const out = {};
  let n = 0;
  for (const [k, val] of Object.entries(v)) {
    if (k === '__proto__' || k.includes('|') || k.length > 80 || SYNC_CAMPOS_SEGREDO.has(k.toLowerCase())) continue;
    if (++n > 50 || orcamento.restante <= 0) break;
    orcamento.restante -= k.length + 3;
    const cl = clonarDesconhecidoSync(val, orcamento, prof + 1);
    if (cl !== undefined) definirMapaSeguro(out, k, cl);
  }
  return out;
}
function preservarDesconhecidosSync(origem, destino, conhecidos, tetoBytes){
  if (!origem || typeof origem !== 'object' || Array.isArray(origem)) return destino;
  const orcamento = {restante: tetoBytes};
  let n = 0;
  for (const [k, v] of Object.entries(origem)) {
    if (conhecidos.has(k) || k === '__proto__' || k.includes('|') || k.length > 80
        || SYNC_CAMPOS_SEGREDO.has(k.toLowerCase())) continue;
    if (++n > 32 || orcamento.restante <= 0) break;
    orcamento.restante -= k.length + 3;
    const cl = clonarDesconhecidoSync(v, orcamento);
    if (cl !== undefined) definirMapaSeguro(destino, k, cl);
  }
  return destino;
}

/* Achata os dados em caminhos "secao|entidade|campo" -> valor. */
function syncAchatar(dados){
  const out = new Map();
  const d = dados || {};
  /* Campo com '|' quebraria a codificação do caminho (viraria entidade
     fantasma na reconstrução): nunca achata — fica só neste aparelho.
     O schema de entrada já rejeita; isto é a segunda trava. */
  const campoOk = campo => !String(campo).includes('|');
  Object.entries(d.edicoes || {}).forEach(([id, campos]) => {
    if (campos && typeof campos === 'object') {
      Object.entries(campos).forEach(([campo, valor]) => { if (campoOk(campo)) out.set(`edicoes|${id}|${campo}`, valor); });
    }
  });
  Object.entries(d.capas || {}).forEach(([id, valor]) => out.set(`capas|${id}|`, valor));
  ['perfil', 'fontes'].forEach(secao => {
    Object.entries(d[secao] || {}).forEach(([campo, valor]) => { if (campoOk(campo)) out.set(`${secao}||${campo}`, valor); });
  });
  SYNC_SECOES_LISTA.forEach(secao => {
    (Array.isArray(d[secao]) ? d[secao] : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const id = item.key || item.id;
      if (!id) return;
      Object.entries(item).forEach(([campo, valor]) => { if (campoOk(campo)) out.set(`${secao}|${id}|${campo}`, valor); });
    });
  });
  return out;
}

function syncEntidades(dados, secao){
  const ids = new Set();
  (Array.isArray(dados?.[secao]) ? dados[secao] : []).forEach(item => {
    const id = item && (item.key || item.id);
    if (id) ids.add(id);
  });
  return ids;
}

/* Carimba com `agora` os caminhos que diferem da base. Chamado a cada
   edição local, então o carimbo é o horário da edição. Se `anterior`
   for informado, campos já modificados que não mudaram desde o último
   snapshot mantêm o carimbo original (evita re-carimbo SYNC-8). */
function syncCarimbar(base, atual, agora, carimbos, anterior){
  const b = syncAchatar(base), a = syncAchatar(atual);
  const prev = anterior ? syncAchatar(anterior) : null;
  const out = {...(carimbos || {})};
  const caminhos = new Set([...b.keys(), ...a.keys()]);
  caminhos.forEach(c => {
    if (c.startsWith('novos|')) return; // identidade do item; edição vive em edicoes|
    const va = a.has(c) ? a.get(c) : undefined;
    const mudou = !syncIgual(b.has(c) ? b.get(c) : undefined, va);
    if (mudou) {
      if (prev && out[c] > 0 && syncIgual(prev.has(c) ? prev.get(c) : undefined, va)) return;
      out[c] = agora;
    }
  });
  SYNC_SECOES_LISTA.forEach(secao => {
    const idsBase = syncEntidades(base, secao), idsAtual = syncEntidades(atual, secao);
    idsBase.forEach(id => {
      if (!idsAtual.has(id)) {
        const ck = `${secao}|${id}|__excluido`;
        if (!(prev && out[ck] > 0)) out[ck] = agora;
      }
    });
  });
  return out;
}

function syncSplitCaminho(caminho){
  const s = String(caminho || '');
  const p1 = s.indexOf('|');
  const p2 = s.lastIndexOf('|');
  if (p1 < 0 || p2 <= p1) return [s, '', ''];
  return [s.slice(0, p1), s.slice(p1 + 1, p2), s.slice(p2 + 1)];
}

function syncReconstruir(caminhos, ordemNovos, ordemColecoes){
  const dados = {edicoes: {}, capas: {}, perfil: {}, fontes: {}, novos: [], colecoes: []};
  const itens = {novos: new Map(), colecoes: new Map()};
  caminhos.forEach((valor, caminho) => {
    const [secao, entidade, campo] = syncSplitCaminho(caminho);
    const clonado = syncClone(valor);
    if (clonado === undefined) return;
    /* Entidade/campo 'toString'/'constructor'/'__proto__' são dados
       legítimos: defineProperty grava como próprio sem poluir protótipo. */
    if (secao === 'edicoes') {
      if (!Object.hasOwn(dados.edicoes, entidade)) definirMapaSeguro(dados.edicoes, entidade, {});
      definirMapaSeguro(dados.edicoes[entidade], campo, clonado);
    } else if (secao === 'capas') definirMapaSeguro(dados.capas, entidade, clonado);
    else if (secao === 'perfil' || secao === 'fontes') definirMapaSeguro(dados[secao], campo, clonado);
    else if (itens[secao]) {
      if (!itens[secao].has(entidade)) itens[secao].set(entidade, {});
      definirMapaSeguro(itens[secao].get(entidade), campo, clonado);
    }
  });
  const ordenar = (mapa, ordem) => {
    const vistos = new Set();
    const lista = [];
    (ordem || []).forEach(id => { if (mapa.has(id) && !vistos.has(id)) { lista.push(mapa.get(id)); vistos.add(id); } });
    mapa.forEach((item, id) => { if (!vistos.has(id)) lista.push(item); });
    return lista;
  };
  dados.novos = ordenar(itens.novos, ordemNovos);
  dados.colecoes = ordenar(itens.colecoes, ordemColecoes);
  return dados;
}

/* Mescla base/local/remoto. Retorna {dados, conflitos, carimbos}. */
function syncMesclar(base, local, remoto, carimbosLocal, carimbosRemoto, agoraRef){
  const semBase = base == null;
  const b = semBase ? new Map() : syncAchatar(base);
  const l = syncAchatar(local), r = syncAchatar(remoto);
  const carL = carimbosLocal || {}, carR = carimbosRemoto || {};
  const tetoTs = (Number.isFinite(agoraRef) && agoraRef > 0 ? agoraRef : Date.now()) + 10 * 60 * 1000;
  const tsSeguro = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, tetoTs) : 0; };
  const resultado = new Map();
  const conflitos = [];
  const carimbos = {};
  const caminhos = new Set([...b.keys(), ...l.keys(), ...r.keys()]);

  // Exclusão de item inteiro (novos/colecoes): decide antes, por entidade.
  // Sem base comum (ex.: primeiro login num aparelho novo), ausência local nunca é exclusão.
  const entidadesExcluidas = new Set();
  const entidadesMantidas = new Map(); // prefixo -> 'local' | 'remoto' (edição venceu a exclusão)
  if (!semBase) SYNC_SECOES_LISTA.forEach(secao => {
    const idsBase = syncEntidades(base, secao);
    const idsLocal = syncEntidades(local, secao);
    const idsRemoto = syncEntidades(remoto, secao);
    idsBase.forEach(id => {
      const sumiuLocal = !idsLocal.has(id), sumiuRemoto = !idsRemoto.has(id);
      if (sumiuLocal === sumiuRemoto) return;
      const prefixo = `${secao}|${id}|`;
      // Para mídias, edição/capa do mesmo id também conta como "o outro mexeu".
      const prefixos = secao === 'novos' ? [prefixo, `edicoes|${id}|`, `capas|${id}|`] : [prefixo];
      const relacionado = c => prefixos.some(p => c.startsWith(p));
      const outroMudou = [...caminhos].some(c => relacionado(c) &&
        !syncIgual(b.has(c) ? b.get(c) : undefined, (sumiuLocal ? r : l).has(c) ? (sumiuLocal ? r : l).get(c) : undefined));
      if (!outroMudou) { prefixos.forEach(p => entidadesExcluidas.add(p)); return; }
      const tsExclusao = tsSeguro((sumiuLocal ? carL : carR)[prefixo + '__excluido']);
      const tsEdicao = Math.max(0, ...[...caminhos].filter(relacionado)
        .map(c => tsSeguro((sumiuLocal ? carR : carL)[c])));
      if (tsExclusao >= tsEdicao) {
        prefixos.forEach(p => entidadesExcluidas.add(p));
        conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'exclusao', em: Math.max(tsExclusao, tsEdicao)});
      } else {
        prefixos.forEach(p => entidadesMantidas.set(p, sumiuLocal ? 'remoto' : 'local'));
        conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'edicao', em: Math.max(tsExclusao, tsEdicao)});
      }
    });
  });

  caminhos.forEach(c => {
    if ([...entidadesExcluidas].some(p => c.startsWith(p))) return;
    const vb = b.has(c) ? b.get(c) : undefined;
    const vl = l.has(c) ? l.get(c) : undefined;
    const vr = r.has(c) ? r.get(c) : undefined;
    const mantida = [...entidadesMantidas.entries()].find(([p]) => c.startsWith(p));
    if (mantida) {
      const v = mantida[1] === 'local' ? vl : vr;
      if (v !== undefined) resultado.set(c, v);
      const tsM = Math.max(tsSeguro(carL[c]), tsSeguro(carR[c]));
      if (tsM) carimbos[c] = tsM;
      return;
    }
    const localMudou = !syncIgual(vb, vl);
    const remotoMudou = !syncIgual(vb, vr);
    let vencedor;
    if (!localMudou && !remotoMudou) vencedor = vb;
    else if (localMudou && !remotoMudou) vencedor = vl;
    else if (!localMudou && remotoMudou) vencedor = vr;
    else if (syncIgual(vl, vr)) vencedor = vl;
    else if (semBase) {
      const tsL = tsSeguro(carL[c]), tsR = tsSeguro(carR[c]);
      if (tsL === 0) {
        vencedor = vr;
      } else {
        const ganho = tsL > tsR ? 'local' : 'remoto';
        vencedor = ganho === 'local' ? vl : vr;
        conflitos.push({
          caminho: c,
          local: vl === undefined ? null : syncClone(vl),
          remoto: vr === undefined ? null : syncClone(vr),
          vencedor: ganho,
          em: Math.max(tsL, tsR)
        });
      }
    } else {
      const tsL = tsSeguro(carL[c]), tsR = tsSeguro(carR[c]);
      vencedor = tsL >= tsR ? vl : vr;
      conflitos.push({
        caminho: c,
        local: vl === undefined ? null : syncClone(vl),
        remoto: vr === undefined ? null : syncClone(vr),
        vencedor: tsL >= tsR ? 'local' : 'remoto',
        em: Math.max(tsL, tsR)
      });
    }
    if (vencedor !== undefined) resultado.set(c, vencedor);
    const ts = Math.max(tsSeguro(carL[c]), tsSeguro(carR[c]));
    if (ts) carimbos[c] = ts;
  });

  // Tombstones nao sao caminhos de dados: preserva os dos dois lados para a
  // guarda de encolhimento continuar reconhecendo exclusao legitima apos a
  // mescla (senao aplicarRemoto apaga a prova e o envio seguinte trava).
  for (const fonteCar of [carR, carL]) {
    Object.entries(fonteCar || {}).forEach(([c, ts]) => {
      if (c.endsWith('|__excluido')) carimbos[c] = Math.max(tsSeguro(carimbos[c]), tsSeguro(ts));
    });
  }
  const ordem = dados => (Array.isArray(dados?.novos) ? dados.novos.map(n => n.key || n.id) : []);
  const ordemCol = dados => (Array.isArray(dados?.colecoes) ? dados.colecoes.map(n => n.id || n.key) : []);
  return {
    dados: syncReconstruir(resultado, [...ordem(local), ...ordem(remoto)], [...ordemCol(local), ...ordemCol(remoto)]),
    conflitos,
    carimbos
  };
}

function numConq(v){
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function parseAchsSeguro(raw){
  let arr = null;
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw.length > 2) {
    try { arr = JSON.parse(raw); } catch { return null; }
  }
  if (!Array.isArray(arr) || !arr.length) return null;
  const limpo = arr
    .filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null)
    .slice(0, 2000)
    .map(a => a.slice(0, 12).map((v, i) => typeof v === 'string' ? v.slice(0, i === 0 ? 500 : 2048) : v));
  return limpo.length ? limpo : null;
}

function urlWorkerSegura(raw){
  const s = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!s) return '';
  if (/^https:\/\//i.test(s)) return s;
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(s)) return s;
  return '';
}

function origemWorkerSegura(raw){
  const u = urlWorkerSegura(raw);
  if (!u) return '';
  try { return new URL(u).origin.toLowerCase(); } catch {
    const m = /^(https?:\/\/[^/?#]+)/i.exec(u);
    return m ? m[1].toLowerCase() : '';
  }
}

function contarChavesAninhadasCfg(mapa){
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) return 0;
  let total = 0;
  for (const sub of Object.values(mapa)) {
    if (sub && typeof sub === 'object' && !Array.isArray(sub)) total += Object.keys(sub).length;
  }
  return total;
}

function contarSubCfg(cfg){
  const o = (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) ? cfg : {};
  return {
    ocultos: Array.isArray(o.ocultos) ? o.ocultos.length : 0,
    destravados: contarChavesAninhadasCfg(o.destravados),
    travados: contarChavesAninhadasCfg(o.travados),
    destravadosId: contarChavesAninhadasCfg(o.destravadosId),
    travadosId: contarChavesAninhadasCfg(o.travadosId),
    removidos: (o.removidos && typeof o.removidos === 'object' && !Array.isArray(o.removidos)) ? Object.keys(o.removidos).length : 0,
    banners: (o.banners && typeof o.banners === 'object' && !Array.isArray(o.banners)) ? Object.keys(o.banners).length : 0
  };
}

/* IDs de cada subseção da conquistasCfg (ocultos é lista; destravados/
   travados são mapas aninhados app|idx; removidos/banners são mapas). */
function idsSubCfg(cfg, sub){
  const o = (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) ? cfg : {};
  if (sub === 'ocultos') return new Set((Array.isArray(o.ocultos) ? o.ocultos : []).map(String));
  const mapa = (o[sub] && typeof o[sub] === 'object' && !Array.isArray(o[sub])) ? o[sub] : {};
  if (sub === 'destravados' || sub === 'travados' || sub === 'destravadosId' || sub === 'travadosId') {
    const ids = new Set();
    Object.entries(mapa).forEach(([app, subMapa]) => {
      if (subMapa && typeof subMapa === 'object' && !Array.isArray(subMapa)) {
        Object.keys(subMapa).forEach(idx => ids.add(app + '|' + idx));
      }
    });
    return ids;
  }
  return new Set(Object.keys(mapa));
}

/* Cuna tombstones das marcas da cfg que sumiram entre base e atual, para a
   guarda reconhecer a limpeza como exclusão legítima nos dois aparelhos.
   `subs` limita às subseções alertadas (destrave); sem subs, todas. */
function carimbarCfgExcluidos(baseCfg, atualCfg, agora, carimbos, subs){
  const out = {...(carimbos || {})};
  for (const sub of (subs || ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'])) {
    const idsAtual = idsSubCfg(atualCfg, sub);
    idsSubCfg(baseCfg, sub).forEach(id => {
      if (!idsAtual.has(id)) out[`conquistasCfg.${sub}|${id}|__excluido`] = agora;
    });
  }
  return out;
}

function contarSecoesDados(d){
  const o = (d && typeof d === 'object') ? d : {};
  const objLen = v => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).length : 0;
  const f = (o.fontes && typeof o.fontes === 'object') ? o.fontes : {};
  return {
    edicoes: objLen(o.edicoes),
    novos: Array.isArray(o.novos) ? o.novos.length : 0,
    capas: objLen(o.capas),
    colecoes: Array.isArray(o.colecoes) ? o.colecoes.length : 0,
    perfil: objLen(o.perfil?.coresAbas) || objLen(o.perfil),
    fontes: (Array.isArray(f.ordem) ? f.ordem.length : 0) + objLen(f.on)
  };
}

/* Guarda de encolhimento universal: nenhuma secao sincronizada (nem
   conquistasCfg) pode zerar ou encolher drasticamente por corrupcao local,
   remoto zerado ou storage parcial sem ser convertida em uniao segura.

   Limiar: perder metade ou mais da seção num passo (100->50, 9->2) ou
   zerar (inclusive 1->0 nas seções de dados) sem tombstones cobrindo os
   ids perdidos = queda. Exclusão incremental um-a-um cunha tombstones e
   nunca pede destrave; queda brusca legítima passa pelo destrave.

   Âncora de pico (opts.picos, persistida pelo chamador): salami em passos
   menores que metade (100->51->26) avança a base a cada sync, mas o pico
   lembra o tamanho que a seção já teve; cruzar metade do pico com o pico
   acima da base alerta mesmo com tombstones do último passo (que a
   própria corrupção em passos cunharia). Quem apaga um-a-um de verdade
   tem o pico reancorado pelo registrar/aplicar a cada passo pequeno, e
   queda coberta a partir da base (pico == base) reancora no alvo.

   Ambos os lados zerados com base cheia: restaura da base (retorna
   `restaurar`/`restaurarCfg` pro chamador aplicar após a mescla), salvo
   cobertura de tombstones dos DOIS lados (exclusão legítima nos dois). */
function aplicarGuardaEncolhimento(base, local, remoto, opts = {}){
  const carL = opts.carimbosLocal || {};
  const carR = opts.carimbosRemoto || {};
  const corrompidas = opts.chavesCorrompidas || new Set();
  const cfgEditado = !!opts.cfgEditadoLocalmente;
  const alertas = [];
  const restaurar = {};
  let restaurarCfg = null;
  let baseSeguro = base ? syncClone(base) : null;
  let baseCfgSeguro = opts.baseCfg ? syncClone(opts.baseCfg) : null;
  const picos = {};
  if (opts.picos && typeof opts.picos === 'object' && !Array.isArray(opts.picos)) {
    for (const [k, v] of Object.entries(opts.picos)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0 && k.length <= 60) picos[k] = n;
    }
  }

  const carimbosCobremPerda = (secao, baseObj, alvoObj, car, baseDados, alvoDados) => {
    if (!car || typeof car !== 'object') return false;
    if (secao === 'novos' || secao === 'colecoes') {
      const idsBase = [...syncEntidades(baseDados, secao)];
      const idsAlvo = syncEntidades(alvoDados, secao);
      const perdidos = idsBase.filter(id => !idsAlvo.has(id));
      if (!perdidos.length) return false;
      const cobertos = perdidos.filter(id => {
        const ck = `${secao}|${id}|__excluido`;
        return Object.hasOwn(car, ck) && Number(car[ck]) > 0;
      }).length;
      return cobertos >= Math.ceil(perdidos.length * 0.8);
    }
    if (secao === 'edicoes' || secao === 'capas') {
      const bMap = (baseObj && typeof baseObj === 'object' && !Array.isArray(baseObj)) ? baseObj : {};
      const aMap = (alvoObj && typeof alvoObj === 'object' && !Array.isArray(alvoObj)) ? alvoObj : {};
      const perdidas = Object.keys(bMap).filter(k => !Object.hasOwn(aMap, k));
      if (!perdidas.length) return false;
      const idsAlvoNovos = syncEntidades(alvoDados, 'novos');
      /* Só tombstone do item prova exclusão: carimbo histórico de campo
         (edição antiga) NÃO cobre — era o furo do CRIT-1. */
      const cobertas = perdidas.filter(k => {
        const ck = `novos|${k}|__excluido`;
        return !idsAlvoNovos.has(k) && Object.hasOwn(car, ck) && Number(car[ck]) > 0;
      }).length;
      return cobertas >= Math.ceil(perdidas.length * 0.8);
    }
    if (secao === 'perfil' || secao === 'fontes') {
      const bMap = (baseObj && typeof baseObj === 'object' && !Array.isArray(baseObj)) ? baseObj : {};
      const aMap = (alvoObj && typeof alvoObj === 'object' && !Array.isArray(alvoObj)) ? alvoObj : {};
      const perdidas = Object.keys(bMap).filter(k => !Object.hasOwn(aMap, k));
      if (!perdidas.length) return false;
      const cobertas = perdidas.filter(k => {
        const ck = `${secao}||${k}`;
        return Object.hasOwn(car, ck) && Number(car[ck]) > 0;
      }).length;
      return cobertas >= Math.ceil(perdidas.length * 0.8);
    }
    return false;
  };
  /* Queda num passo: zerou (1->0 inclusive nas seções de dados; perfil/
     fontes são ajustes, só de 2 pra cima) ou perdeu metade+ (perda >= 2).
     Sem base (aparelho novo) nunca é queda por esta via. */
  const ehQuedaPasso = (secao, qB, qAlvo, qOutro, coberto, forceZero = false) => {
    if (qB <= 0 || qOutro <= 0) return false;
    if (forceZero && qAlvo === 0) return true;
    if (coberto) return false;
    if (qAlvo === 0) return (secao === 'perfil' || secao === 'fontes') ? qB >= 2 : qB >= 1;
    return qB >= 3 && qAlvo <= Math.floor(qB / 2) && (qB - qAlvo) >= 2;
  };
  /* Queda acumulada contra o pico (salami): só quando o pico está acima
     da base — a partir da base, cobertura de tombstones já decide. */
  const ehQuedaPico = (pico, qB, qAlvo, qOutro) =>
    pico > qB && pico >= 4 && qOutro > 0 && qAlvo < qB && qAlvo <= Math.floor(pico / 2) && (pico - qAlvo) >= 3;

  const cLoc = contarSecoesDados(local);
  const cRem = contarSecoesDados(remoto);
  const cBase = baseSeguro ? contarSecoesDados(baseSeguro) : null;
  const keyMap = opts.secaoKeys || {};

  for (const secao of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']) {
    const qL = cLoc[secao], qR = cRem[secao], qB = cBase ? cBase[secao] : 0;
    const pico = Math.max(picos[secao] || 0, qB);
    const chaveSec = keyMap[secao];
    const locCorrupt = !!(chaveSec && corrompidas.has && corrompidas.has(chaveSec));
    const cobL = cBase && !locCorrupt ? carimbosCobremPerda(secao, base?.[secao], local?.[secao], carL, base, local) : false;
    const cobR = cBase ? carimbosCobremPerda(secao, base?.[secao], remoto?.[secao], carR, base, remoto) : false;
    /* Ambos zerados com base cheia: sem cobertura dos dois lados, a base
       restaura (a mescla sozinha trataria como exclusão dos dois). */
    if (cBase && qB >= 1 && qL === 0 && qR === 0 && !(cobL && cobR)) {
      alertas.push({secao, lado: 'ambos', qtdBase: qB, qtdLocal: 0, qtdRemoto: 0, pico});
      restaurar[secao] = syncClone(base[secao]);
      if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes' || secao === 'novos') ? [] : {};
      picos[secao] = pico;
      continue;
    }
    const quedaL = cBase && (ehQuedaPasso(secao, qB, qL, qR, cobL, locCorrupt)
      || (!locCorrupt && ehQuedaPico(pico, qB, qL, qR)));
    const quedaR = cBase && (ehQuedaPasso(secao, qB, qR, qL, cobR)
      || ehQuedaPico(pico, qB, qR, qL));
    if (quedaL || quedaR) {
      alertas.push({secao, lado: quedaL ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
      if (secao === 'novos') baseSeguro = null;
      else if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes') ? [] : {};
      picos[secao] = pico;
      continue;
    }
    if (!cBase && ((qL >= 2 && qR === 0 && cRem.novos === 0 && cRem.edicoes === 0))) {
      alertas.push({secao, lado: 'remoto', qtdBase: 0, qtdLocal: qL, qtdRemoto: qR});
    }
    /* Sem queda: pico acompanha o maior tamanho conhecido; queda coberta
       a partir da base reancora o pico no tamanho atual (não alerta pra
       sempre depois de exclusão legítima confirmada/incremental). */
    const alvoCoberto = (cobL && qL < qB) ? qL : ((cobR && qR < qB) ? qR : null);
    if (cBase && alvoCoberto !== null) {
      if (alvoCoberto > 0) picos[secao] = alvoCoberto; else delete picos[secao];
    } else {
      const novoPico = Math.max(pico, qL, qR);
      if (novoPico > 0) picos[secao] = novoPico;
    }
  }
  if (!baseSeguro && cLoc.novos >= 10 && cRem.novos === 0 && cRem.edicoes === 0) {
    alertas.push({secao: 'biblioteca', lado: 'remoto', qtdBase: 0, qtdLocal: cLoc.novos, qtdRemoto: 0});
  }

  if (opts.localCfg || opts.remotoCfg || baseCfgSeguro) {
    const sB = baseCfgSeguro ? contarSubCfg(baseCfgSeguro) : null;
    const sL = contarSubCfg(opts.localCfg);
    const sR = contarSubCfg(opts.remotoCfg);
    const totB = sB ? (sB.ocultos + sB.destravados + sB.travados + sB.destravadosId + sB.travadosId + sB.removidos + sB.banners) : 0;
    const totL = sL.ocultos + sL.destravados + sL.travados + sL.destravadosId + sL.travadosId + sL.removidos + sL.banners;
    const totR = sR.ocultos + sR.destravados + sR.travados + sR.destravadosId + sR.travadosId + sR.removidos + sR.banners;
    const cfgCorrupt = !!(keyMap.conquistasCfg && corrompidas.has && corrompidas.has(keyMap.conquistasCfg));
    /* Tombstones da cfg (limpeza incremental ou destrave confirmado) cobrem
       a perda: exclusão legítima de marcas não trava nem ressuscita. */
    const cfgCoberta = (sub, alvoCfg, car) => {
      if (!car || typeof car !== 'object' || !baseCfgSeguro) return false;
      const idsAlvo = idsSubCfg(alvoCfg, sub);
      const perdidos = [...idsSubCfg(baseCfgSeguro, sub)].filter(id => !idsAlvo.has(id));
      if (!perdidos.length) return false;
      const cobertos = perdidos.filter(id => {
        const ck = `conquistasCfg.${sub}|${id}|__excluido`;
        return Object.hasOwn(car, ck) && Number(car[ck]) > 0;
      }).length;
      return cobertos >= Math.ceil(perdidos.length * 0.8);
    };
    const subsCfg = ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'];
    const totLocCoberto = !!sB && !cfgCorrupt && subsCfg.every(sub => sB[sub] === 0 || cfgCoberta(sub, opts.localCfg, carL));
    const totRemCoberto = !!sB && subsCfg.every(sub => sB[sub] === 0 || cfgCoberta(sub, opts.remotoCfg, carR));

    if (totB >= 1 && totL === 0 && totR === 0 && !(totLocCoberto && totRemCoberto)) {
      alertas.push({secao: 'conquistasCfg', lado: 'ambos', qtdBase: totB, qtdLocal: 0, qtdRemoto: 0});
      restaurarCfg = syncClone(opts.baseCfg);
      baseCfgSeguro = null;
    } else if (((totB >= 1 && totR >= 1 && totL === 0 && (!cfgEditado || totB >= 2 || cfgCorrupt) && !totLocCoberto)
        || (totB >= 1 && totL >= 1 && totR === 0 && !totRemCoberto))) {
      alertas.push({secao: 'conquistasCfg', lado: totL === 0 ? 'local' : 'remoto', qtdBase: totB, qtdLocal: totL, qtdRemoto: totR});
      baseCfgSeguro = null;
    } else if (baseCfgSeguro && sB) {
      for (const sub of subsCfg) {
        const qB = sB[sub], qL = sL[sub], qR = sR[sub];
        const chavePico = 'conquistasCfg.' + sub;
        const pico = Math.max(picos[chavePico] || 0, qB);
        const cobL = !cfgCorrupt && cfgCoberta(sub, opts.localCfg, carL);
        const cobR = cfgCoberta(sub, opts.remotoCfg, carR);
        const quedaLoc = qR >= 1 && ((qL === 0
            ? (qB >= 1 && (!cfgEditado || qB >= 2 || cfgCorrupt) && !cobL)
            : (ehQuedaPasso(sub, qB, qL, qR, cobL)))
          || ehQuedaPico(pico, qB, qL, qR));
        const quedaRem = qL >= 1 && ((qR === 0 ? (qB >= 1 && !cobR) : ehQuedaPasso(sub, qB, qR, qL, cobR))
          || ehQuedaPico(pico, qB, qR, qL));
        if (quedaLoc || quedaRem) {
          alertas.push({secao: chavePico, lado: quedaLoc ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
          baseCfgSeguro[sub] = sub === 'ocultos' ? [] : {};
          picos[chavePico] = pico;
        } else if ((cobL && qL < qB) || (cobR && qR < qB)) {
          const alvoCoberto = (cobL && qL < qB) ? qL : qR;
          if (alvoCoberto > 0) picos[chavePico] = alvoCoberto; else delete picos[chavePico];
        } else {
          const novoPico = Math.max(pico, qL, qR);
          if (novoPico > 0) picos[chavePico] = novoPico;
        }
      }
    }
  }

  return {baseSeguro, baseCfgSeguro, alertas, picos, restaurar, restaurarCfg};
}

/* Poda segura de órfãos provados: item de coleção cujo tombstone de
   exclusão existe e que não está mais na biblioteca. Sem tombstone não
   poda (o item pode existir no outro aparelho e ainda não ter chegado);
   conquistas e tombstones nunca são podados aqui. */
function podarOrfaosComTombstone(dados, carimbos){
  const d = dados || {};
  const car = carimbos || {};
  const idsNovos = syncEntidades(d, 'novos');
  let mudou = false;
  const colecoes = (Array.isArray(d.colecoes) ? d.colecoes : []).map(c => {
    if (!c || !Array.isArray(c.itens)) return c;
    const itens = c.itens.filter(id => {
      const sid = String(id);
      const orfao = !idsNovos.has(sid) && Number(lerMapaSeguro(car, `novos|${sid}|__excluido`)) > 0;
      if (orfao) mudou = true;
      return !orfao;
    });
    return itens.length === c.itens.length ? c : {...c, itens};
  });
  return {dados: {...d, colecoes}, mudou};
}

function canonizarEntradaConquista(ent){
  if (!ent || typeof ent !== 'object') return ent;
  const out = {
    n: String(ent.n || '').slice(0, 300),
    tot: numConq(ent.tot),
    done: numConq(ent.done),
    ult: numConq(ent.ult)
  };
  if (ent.online) out.online = 1;
  if (ent.psn) out.psn = 1;
  if (ent.platina) out.platina = 1;
  if (ent.plat) out.plat = String(ent.plat).slice(0, 40);
  if (ent.svc) out.svc = String(ent.svc).slice(0, 40);
  if (ent.img) out.img = String(ent.img).slice(0, 2048);
  const lista = parseAchsSeguro(ent.achsStr ?? ent.achs);
  if (lista) {
    const serializada = JSON.stringify(lista);
    /* Teto por jogo: lista absurda não recria documento >1 MiB; o resumo
       (tot/done acumulativos) fica mesmo se a lista for recusada. */
    if (serializada.length <= 512 * 1024) out.achsStr = serializada;
    out.tot = Math.max(out.tot, lista.length);
  }
  if (out.tot > 0 && out.done > out.tot) out.done = out.tot;
  preservarDesconhecidosSync(ent, out,
    new Set(['n', 'tot', 'done', 'ult', 'online', 'psn', 'platina', 'plat', 'svc', 'img', 'achs', 'achsStr']), 4096);
  return out;
}

/* Mescla de duas listas de conquistas do MESMO jogo (a[8] = identidade
   estável: api_name da Steam ou "psn:<trophyId>"). Regras:
   - Casa por identidade; sem identidade de um dos lados, casa por nome
     único nos dois lados (nome duplicado, ex. "Troféu oculto", não casa
     por nome — só por identidade ou mesmo índice+nome).
   - Anexar item único NUNCA acontece: tot não infla (a antiga exceção
     "lista ≤3" transformava 2/3 em 4 de forma irreversível). Desbloqueio
     casado sempre transfere (acumulativo); desbloqueio sem par na lista
     escolhida se perde da lista, mas o contador done do chamador o mantém.
   - Migração de identidade: um lado com identidade na maioria e o outro
     sem nenhuma (lista antiga PT × nova EN+DLC, PSN pré-trophyId × nova)
     adota a lista com identidade e transfere desbloqueios pelo índice
     (a ordem do schema é estável; DLC entra no fim) — importar de verdade
     em vez de descartar a lista nova em silêncio.
   - Identidade duplicada: só a 1ª cópia recebe o desbloqueio (done não
     replica). Retorna {lista, matches, subconjunto, base, migrouIdentidade,
     fallbackIndice}; base é 'a' ou 'b' (a lista adotada). */
function mesclarListasConquistas(listaA, listaB, doneA = 0, doneB = 0){
  const a = Array.isArray(listaA) ? listaA : [];
  const b = Array.isArray(listaB) ? listaB : [];
  const chaveApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
  const chaveNome = x => (Array.isArray(x) && x[0]) ? String(x[0]).toLowerCase() : '';
  const desbloq = arr => arr.filter(x => x && x[5]).length;
  const dA = Math.max(Number(doneA) || 0, desbloq(a));
  const dB = Math.max(Number(doneB) || 0, desbloq(b));
  const apiA = a.filter(x => chaveApi(x)).length;
  const apiB = b.filter(x => chaveApi(x)).length;
  const forteA = a.length > 0 && apiA >= Math.ceil(a.length / 2);
  const forteB = b.length > 0 && apiB >= Math.ceil(b.length / 2);

  const transferir = (base, outra) => {
    const copia = [...base];
    if (outra[5] && !copia[5]) { copia[5] = 1; copia[6] = Number(outra[6] || 0); }
    else if (copia[5] && outra[5] && outra[6] && (!copia[6] || Number(outra[6]) < Number(copia[6]))) copia[6] = Number(outra[6]);
    for (let i = 0; i < Math.max(copia.length, outra.length); i++) if (!copia[i] && outra[i]) copia[i] = outra[i];
    return copia;
  };

  /* Pares casados maior->menor (cada item da menor usado uma vez só). */
  const maiorEhA = a.length >= b.length;
  const maior = maiorEhA ? a : b;
  const menor = maiorEhA ? b : a;
  const porApiMenor = new Map(), porNomeMenor = new Map();
  const nomeCountMaior = new Map(), nomeCountMenor = new Map();
  maior.forEach(x => { const nk = chaveNome(x); if (nk) nomeCountMaior.set(nk, (nomeCountMaior.get(nk) || 0) + 1); });
  menor.forEach(x => {
    const ak = chaveApi(x), nk = chaveNome(x);
    if (ak && !porApiMenor.has(ak)) porApiMenor.set(ak, x);
    if (nk) {
      nomeCountMenor.set(nk, (nomeCountMenor.get(nk) || 0) + 1);
      if (!porNomeMenor.has(nk)) porNomeMenor.set(nk, x);
    }
  });
  const pares = new Map(); // item da maior -> item da menor
  const menorUsado = new Set();
  maior.forEach(x => {
    if (!Array.isArray(x)) return;
    const ak = chaveApi(x), nk = chaveNome(x);
    let par = null;
    if (ak && porApiMenor.has(ak) && !menorUsado.has(porApiMenor.get(ak))) par = porApiMenor.get(ak);
    else if (nk && nomeCountMaior.get(nk) === 1 && nomeCountMenor.get(nk) === 1) {
      const cand = porNomeMenor.get(nk);
      /* Nome só casa se não houver identidade conflitante dos dois lados:
         api parcial (metade sem api_name) casa a parte sem identidade
         pelo nome sem inflar nem perder desbloqueio. */
      if (cand && !menorUsado.has(cand) && !(ak && chaveApi(cand))) par = cand;
    }
    if (par) { pares.set(x, par); menorUsado.add(par); }
  });
  /* Mesmo índice + mesmo nome casa duplicados legítimos (ocultos) sem
     identidade dos dois lados; com identidade dos dois lados não casa
     (duplicata de api_name não pode replicar done). */
  if (maior.length === menor.length) {
    maior.forEach((x, idx) => {
      if (!Array.isArray(x) || pares.has(x)) return;
      const cand = menor[idx];
      if (!Array.isArray(cand) || menorUsado.has(cand)) return;
      if (chaveApi(x) && chaveApi(cand)) return;
      const nk = chaveNome(x);
      if (nk && nk === chaveNome(cand)) { pares.set(x, cand); menorUsado.add(cand); }
    });
  }
  const matches = menorUsado.size;
  const subconjunto = menor.length > 0 && matches === menor.length;

  const montar = (baseArr, paresBase) => baseArr.map(x => {
    if (!Array.isArray(x)) return x;
    const outra = paresBase.get(x);
    return Array.isArray(outra) ? transferir(x, outra) : x;
  });
  const paresInvertidos = () => {
    const inv = new Map();
    pares.forEach((menorItem, maiorItem) => inv.set(menorItem, maiorItem));
    return inv;
  };

  if (subconjunto) {
    return {lista: montar(maior, pares), matches, subconjunto: true, base: maiorEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
  }
  if (matches === 0) {
    /* Migração de identidade: adota o lado com identidade e transfere
       pelo índice (prefixo comum). Cobre PT antigo sem api_name × EN+DLC
       novo e PSN sem trophyId × Worker novo. */
    if ((forteA && apiB === 0) || (forteB && apiA === 0)) {
      const baseEhA = forteA && apiB === 0;
      const baseArr = baseEhA ? a : b;
      const outraArr = baseEhA ? b : a;
      const lista = baseArr.map((x, idx) => {
        if (!Array.isArray(x)) return x;
        const outra = outraArr[idx];
        return Array.isArray(outra) ? transferir(x, outra) : x;
      });
      return {lista, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: true, fallbackIndice: false};
    }
    /* Sem match e mesmo tamanho, sem identidade forte dos dois lados:
       mesmo jogo em outro idioma — transfere pelo índice (legado). */
    if (a.length === b.length && a.length > 0 && !(forteA && forteB)) {
      const lista = maior.map((x, idx) => {
        if (!Array.isArray(x)) return x;
        const outra = menor[idx];
        return Array.isArray(outra) ? transferir(x, outra) : x;
      });
      return {lista, matches: 0, subconjunto: false, base: maiorEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: true};
    }
    const baseEhA = dA > dB ? true : (dB > dA ? false : maiorEhA);
    return {lista: baseEhA ? a : b, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
  }
  /* Match parcial: adota o lado com mais desbloqueios (empate: maior) e
     transfere só os casados — nada é anexado, tot não infla. */
  const baseEhA = dA > dB ? true : (dB > dA ? false : maiorEhA);
  const lista = baseEhA === maiorEhA ? montar(maior, pares) : montar(menor, paresInvertidos());
  return {lista, matches, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
}

/* Conquistas sincronizadas por jogo (documentos separados no Firestore):
   a mescla nunca rebaixa progresso nem apaga lista completa. */
function mesclarEntradaConquista(local, remoto){
  if (!local) return canonizarEntradaConquista(remoto);
  if (!remoto) return canonizarEntradaConquista(local);
  const totL = numConq(local.tot), totR = numConq(remoto.tot);
  const doneLRaw = numConq(local.done), doneRRaw = numConq(remoto.done);
  const doneL = totL > 0 ? Math.min(doneLRaw, totL) : doneLRaw;
  const doneR = totR > 0 ? Math.min(doneRRaw, totR) : doneRRaw;
  const aL = parseAchsSeguro(local.achsStr ?? local.achs);
  const aR = parseAchsSeguro(remoto.achsStr ?? remoto.achs);
  const locCorrupto = typeof local.achsStr === 'string' && local.achsStr.length > 2 && !aL;
  const remCorrupto = typeof remoto.achsStr === 'string' && remoto.achsStr.length > 2 && !aR;
  let base;
  if (doneR > doneL) base = remoto;
  else if (doneL > doneR) base = local;
  else base = numConq(remoto.ult) >= numConq(local.ult) ? remoto : local;
  const outra = base === remoto ? local : remoto;
  const out = {...outra, ...base};
  delete out.achs;
  out.done = Math.max(doneL, doneR);
  out.tot = Math.max(totL, totR);
  if (local.platina || remoto.platina) out.platina = 1;
  const desbloqDe = arr => arr.filter(a => a && a[5]).length;
  if (!aR && aL) {
    // Só recusa lista totalmente zerada sobre resumo com progresso; lista com
    // desbloqueios reais (mesmo que o resumo esteja à frente) é preservada.
    if (!remCorrupto && doneR > 0 && desbloqDe(aL) === 0) delete out.achsStr;
    else out.achsStr = typeof local.achsStr === 'string' && aL ? local.achsStr : JSON.stringify(aL);
  } else if (!aL && aR) {
    if (!locCorrupto && doneL > 0 && desbloqDe(aR) === 0) delete out.achsStr;
    else out.achsStr = typeof remoto.achsStr === 'string' && aR ? remoto.achsStr : JSON.stringify(aR);
  } else if (!aL && !aR) {
    delete out.achsStr;
  } else {
    /* Acumulativo via mesclarListasConquistas: desbloqueio casado sempre
       transfere, item único nunca é anexado (tot não infla — sem a antiga
       exceção "lista ≤3"), migração de identidade adota a lista nova. */
    const m = mesclarListasConquistas(aL, aR, doneL, doneR);
    out.achsStr = JSON.stringify(m.lista);
    out.done = Math.max(out.done, desbloqDe(m.lista));
    /* tot nunca encolhe quando há casamento/migração; listas totalmente
       incompatíveis (0 match, sem migração) mantêm o tot da escolhida. */
    out.tot = (m.matches > 0 || m.migrouIdentidade || m.fallbackIndice)
      ? Math.max(out.tot, m.lista.length)
      : Math.max(m.lista.length, numConq((m.base === 'a' ? local : remoto).tot));
  }
  return canonizarEntradaConquista(out);
}

function nuvemPrecisaReparoConquista(local, remoto){
  if (!local) return false;
  if (!remoto) return true;
  if (numConq(local.done) > numConq(remoto.done)) return true;
  if (local.platina && !remoto.platina) return true;
  const aL = parseAchsSeguro(local.achsStr ?? local.achs);
  const aR = parseAchsSeguro(remoto.achsStr ?? remoto.achs);
  if (aL && !aR) return true;
  if (aL && aR) {
    const dL = aL.filter(a => a && a[5]).length;
    const dR = aR.filter(a => a && a[5]).length;
    if (dL > dR || aL.length > aR.length) return true;
  }
  return false;
}

/* Mescla de três vias de conquistasCfg por chave para nunca perder
   ocultos, travados, destravados, removidos nem banners entre aparelhos. */
function mesclarConqCfg(base, local, remoto){
  const semBase = base == null;
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const b = obj(base), l = obj(local), r = obj(remoto);
  const campoObj = (o, campo) => obj(lerMapaSeguro(o, campo));

  const sBaseOc = new Set((Array.isArray(b.ocultos) ? b.ocultos : []).map(String));
  const sLocOc = new Set((Array.isArray(l.ocultos) ? l.ocultos : []).map(String));
  const sRemOc = new Set((Array.isArray(r.ocultos) ? r.ocultos : []).map(String));
  const ocultosSet = new Set();
  new Set([...sBaseOc, ...sLocOc, ...sRemOc]).forEach(id => {
    const inB = sBaseOc.has(id), inL = sLocOc.has(id), inR = sRemOc.has(id);
    if (semBase ? (inL || inR) : ((inL && inR) || (inL && !inB) || (inR && !inB))) ocultosSet.add(id);
  });

  /* Mapas por nome de jogo: leitura só com hasOwn (id 'toString' não lê o
     herdado) e escrita com defineProperty (id '__proto__' não troca o
     protótipo do resultado nem some). */
  const mesclarMapa = (campo, combinarAmbos) => {
    const mb = campoObj(b, campo), ml = campoObj(l, campo), mr = campoObj(r, campo);
    const out = {};
    if (semBase) {
      new Set([...Object.keys(ml), ...Object.keys(mr)]).forEach(k => {
        const vl = lerMapaSeguro(ml, k), vr = lerMapaSeguro(mr, k);
        const v = (vl !== undefined && vr !== undefined) ? combinarAmbos(vl, vr) : (vr !== undefined ? vr : vl);
        if (v !== undefined) definirMapaSeguro(out, k, syncClone(v));
      });
      return out;
    }
    new Set([...Object.keys(mb), ...Object.keys(ml), ...Object.keys(mr)]).forEach(k => {
      const vb = lerMapaSeguro(mb, k), vl = lerMapaSeguro(ml, k), vr = lerMapaSeguro(mr, k);
      const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
      let v;
      if (!lMudou && !rMudou) v = vb;
      else if (lMudou && !rMudou) v = vl;
      else if (!lMudou && rMudou) v = vr;
      else if (syncIgual(vl, vr)) v = vl;
      else v = combinarAmbos(vl, vr);
      if (v !== undefined) definirMapaSeguro(out, k, syncClone(v));
    });
    return out;
  };

  const mesclarAninhado = campo => {
    const mb = campoObj(b, campo), ml = campoObj(l, campo), mr = campoObj(r, campo);
    const out = {};
    new Set([...Object.keys(mb), ...Object.keys(ml), ...Object.keys(mr)]).forEach(appId => {
      const ib = obj(lerMapaSeguro(mb, appId)), il = obj(lerMapaSeguro(ml, appId)), ir = obj(lerMapaSeguro(mr, appId));
      const sub = {};
      new Set([...Object.keys(ib), ...Object.keys(il), ...Object.keys(ir)]).forEach(idx => {
        const vb = lerMapaSeguro(ib, idx), vl = lerMapaSeguro(il, idx), vr = lerMapaSeguro(ir, idx);
        if (semBase) {
          const v = vr !== undefined ? vr : vl;
          if (v !== undefined) definirMapaSeguro(sub, idx, syncClone(v));
          return;
        }
        const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
        let v;
        if (!lMudou && !rMudou) v = vb;
        else if (lMudou && !rMudou) v = vl;
        else if (!lMudou && rMudou) v = vr;
        else v = vr !== undefined ? vr : vl;
        if (v !== undefined) definirMapaSeguro(sub, idx, syncClone(v));
      });
      if (Object.keys(sub).length) definirMapaSeguro(out, appId, sub);
    });
    return out;
  };

  const escalar = (k, def) => {
    const vb = lerMapaSeguro(b, k), vl = lerMapaSeguro(l, k), vr = lerMapaSeguro(r, k);
    if (semBase) return vr || vl || def;
    const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
    if (lMudou && !rMudou) return vl ?? def;
    return vr ?? vl ?? def;
  };

  const prioRaw = String(escalar('prioridade', 'steam'));
  const psnEsc = String(escalar('psnWorker', '')).trim().replace(/\/+$/, '');
  const psnWorker = urlWorkerSegura(psnEsc) || (psnEsc ? urlWorkerSegura(l.psnWorker) : '');
  const numSeguro = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const out = {
    ocultos: [...ocultosSet].sort(),
    destravados: mesclarAninhado('destravados'),
    travados: mesclarAninhado('travados'),
    destravadosId: mesclarAninhado('destravadosId'),
    travadosId: mesclarAninhado('travadosId'),
    removidos: mesclarMapa('removidos', (vl, vr) => {
      const nl = numSeguro(vl), nr = numSeguro(vr);
      if (nl !== null && nr !== null) return Math.max(nl, nr);
      return nr !== null ? nr : nl;
    }),
    banners: mesclarMapa('banners', (vl, vr) => vr ?? vl),
    psnWorker,
    psnKey: String(l.psnKey || ''),
    prioridade: (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam'
  };
  /* Campo desconhecido da cfg (versão mais nova) mescla em três vias com
     teto, em vez de ser apagado e a deleção propagar. */
  const conhecidos = new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']);
  const chavesDesconhecidas = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]
    .filter(k => !conhecidos.has(k) && k !== '__proto__' && !k.includes('|') && k.length <= 80
      && !SYNC_CAMPOS_SEGREDO.has(k.toLowerCase())));
  const orcamento = {restante: 16384};
  let nDesc = 0;
  for (const k of chavesDesconhecidas) {
    if (++nDesc > 32 || orcamento.restante <= 0) break;
    const vb = lerMapaSeguro(b, k), vl = lerMapaSeguro(l, k), vr = lerMapaSeguro(r, k);
    let v;
    if (semBase) v = vr !== undefined ? vr : vl;
    else {
      const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
      if (!lMudou && !rMudou) v = vb;
      else if (lMudou && !rMudou) v = vl;
      else if (!lMudou && rMudou) v = vr;
      else v = syncIgual(vl, vr) ? vl : vr;
    }
    if (v === undefined) continue;
    orcamento.restante -= k.length + 3;
    const cl = clonarDesconhecidoSync(v, orcamento);
    if (cl !== undefined) definirMapaSeguro(out, k, cl);
  }
  return out;
}

/* ---------- transporte por item: um documento por mídia ----------
   O documento principal do Firestore tem teto de 1 MiB; com a biblioteca
   crescendo, novos+edicoes+capas (e os carimbos deles) viram documentos
   próprios em usuarios/{uid}/itens/{id}, igual às conquistas. A mescla
   continua operando sobre o estado montado: estas funções puras só
   separam (envio) e montam (recebimento) o transporte. */

/* Id do documento a partir da chave estável do item. encodeURIComponent é
   reversível e injetivo ('%' vira %25, '/' vira %2F); só escapamos à mão
   os ids que o Firestore reserva ('.', '..', '__...__'). */
function idDocItem(id){
  let s = String(id ?? '');
  // encodeURIComponent lança em surrogate solto; troca por U+FFFD.
  s = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
  let enc;
  try { enc = encodeURIComponent(s); } catch { enc = encodeURIComponent(s.replace(/[^\x00-\x7F]/g, '?')); }
  if (!enc) enc = '%00';
  if (enc === '.' || enc === '..') enc = enc.replace(/\./g, '%2E');
  if (/^__.*__$/.test(enc)) enc = '%5F' + enc.slice(1);
  return enc;
}
function idDeDocItem(docId){
  try { return decodeURIComponent(String(docId ?? '')); } catch { return String(docId ?? ''); }
}

/* JSON canônico (chaves ordenadas) para o hash não depender da ordem em
   que o Firestore devolve os campos. */
function canonicoSync(v){
  if (Array.isArray(v)) return '[' + v.map(canonicoSync).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicoSync(v[k])).join(',') + '}';
  }
  const s = JSON.stringify(v ?? null);
  return s === undefined ? 'null' : s;
}
function hashSyncDoc(ent){
  const texto = canonicoSync(ent);
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36) + ':' + texto.length;
}
/* Hash do conteúdo do documento do item. `ord` (posição na lista) e `rev`
   (aparelho que escreveu) ficam fora: renumerar a lista não pode disparar
   reescrita de todos os itens. */
function hashItemDoc(doc){
  if (!doc || typeof doc !== 'object') return '';
  const {ord, rev, ...conteudo} = doc;
  return hashSyncDoc(conteudo);
}

/* Separa o estado montado em documentos por item + carimbos que ficam no
   documento principal (colecoes/perfil/fontes/cfg: seções pequenas, e os
   carimbos delas são podados por idade/teto no envio).
   `excluidos`: {id: ts} de itens apagados que precisam de tombstone. */
function separarItensDados(dados, carimbos, excluidos){
  const d = dados || {};
  const car = carimbos || {};
  const docs = {};
  const ids = new Set();
  const ordem = new Map();
  (Array.isArray(d.novos) ? d.novos : []).forEach((n, idx) => {
    const id = n && (n.key || n.id);
    if (id) { ids.add(String(id)); if (!ordem.has(String(id))) ordem.set(String(id), idx); }
  });
  Object.keys(d.edicoes || {}).forEach(id => ids.add(id));
  Object.keys(d.capas || {}).forEach(id => ids.add(id));
  const novosPorId = new Map();
  (Array.isArray(d.novos) ? d.novos : []).forEach(n => {
    const id = n && (n.key || n.id);
    if (id && !novosPorId.has(String(id))) novosPorId.set(String(id), n);
  });
  const carimbosPorItem = new Map();
  const carimbosPrincipal = {};
  Object.entries(car).forEach(([caminho, ts]) => {
    const [secao, entidade] = syncSplitCaminho(caminho);
    if ((secao === 'edicoes' || secao === 'capas' || secao === 'novos') && entidade) {
      if (!carimbosPorItem.has(entidade)) carimbosPorItem.set(entidade, {});
      carimbosPorItem.get(entidade)[caminho] = ts;
    } else {
      carimbosPrincipal[caminho] = ts;
    }
  });
  ids.forEach(id => {
    const doc = {id};
    if (ordem.has(id)) doc.ord = ordem.get(id);
    if (novosPorId.has(id)) doc.novo = syncClone(novosPorId.get(id));
    if (d.edicoes && Object.hasOwn(d.edicoes, id)) doc.edicao = syncClone(d.edicoes[id]);
    if (d.capas && Object.hasOwn(d.capas, id)) doc.capa = syncClone(d.capas[id]);
    const carItem = carimbosPorItem.get(id);
    if (carItem && Object.keys(carItem).length) doc.carimbos = {...carItem};
    docs[idDocItem(id)] = doc;
  });
  const excl = excluidos instanceof Map ? Object.fromEntries(excluidos) : (excluidos || {});
  Object.entries(excl).forEach(([id, ts]) => {
    if (ids.has(id)) return; // item presente de novo vence o tombstone
    const doc = {id, excluido: 1, em: Number(ts) || 0};
    const carItem = {...(carimbosPorItem.get(id) || {})};
    const ck = `novos|${id}|__excluido`;
    if (!(Number(carItem[ck]) > 0)) carItem[ck] = Number(ts) || 0;
    doc.carimbos = carItem;
    docs[idDocItem(id)] = doc;
  });
  return {docs, carimbosPrincipal};
}

/* Monta {novos, edicoes, capas, carimbos, excluidos} a partir dos
   documentos da coleção itens. */
function montarDadosItens(docs){
  const lista = Array.isArray(docs) ? docs : Object.values(docs || {});
  const novosComOrd = [];
  const edicoes = {}, capas = {}, carimbos = {}, excluidos = {};
  lista.forEach(doc => {
    if (!doc || typeof doc !== 'object') return;
    const id = typeof doc.id === 'string' ? doc.id : '';
    if (!id || id.length > 160) return;
    if (doc.carimbos && typeof doc.carimbos === 'object' && !Array.isArray(doc.carimbos)) {
      Object.entries(doc.carimbos).forEach(([c, ts]) => {
        if (Number(ts) > 0) carimbos[c] = Math.max(Number(carimbos[c]) || 0, Number(ts));
      });
    }
    if (doc.excluido) {
      const ts = Number(doc.em) || Number(carimbos[`novos|${id}|__excluido`]) || 0;
      definirMapaSeguro(excluidos, id, Math.max(Number(lerMapaSeguro(excluidos, id)) || 0, ts));
      return;
    }
    if (doc.novo && typeof doc.novo === 'object' && !Array.isArray(doc.novo)) {
      novosComOrd.push({ord: Number.isFinite(Number(doc.ord)) ? Number(doc.ord) : Number.MAX_SAFE_INTEGER, id, novo: syncClone(doc.novo)});
    }
    if (Object.hasOwn(doc, 'edicao') && doc.edicao && typeof doc.edicao === 'object' && !Array.isArray(doc.edicao)) {
      definirMapaSeguro(edicoes, id, syncClone(doc.edicao));
    }
    if (Object.hasOwn(doc, 'capa')) definirMapaSeguro(capas, id, syncClone(doc.capa));
  });
  novosComOrd.sort((a, b) => (a.ord - b.ord) || String(a.id).localeCompare(String(b.id)));
  return {novos: novosComOrd.map(x => x.novo), edicoes, capas, carimbos, excluidos};
}

/* Monta o objeto remoto que aplicarRemoto consome, a partir do documento
   principal + documentos de itens (null = coleção indisponível).
   Se um aparelho com versão antiga sobrescreveu o principal com as seções
   legadas (novos/edicoes/capas) depois da migração, os dois lados são
   unidos por carimbo: edição antiga não apaga item novo, e tombstone de
   exclusão mais novo que a edição legada impede ressurreição. */
function montarRemotoTransporte(principal, docsItens){
  const p = (principal && typeof principal === 'object') ? principal : null;
  if (!p && !docsItens) return null;
  const carPrincipal = (p && p.syncMeta && p.syncMeta.carimbos && typeof p.syncMeta.carimbos === 'object')
    ? p.syncMeta.carimbos : {};
  const temLegado = !!(p && (Array.isArray(p.novos) || (p.edicoes && typeof p.edicoes === 'object') || (p.capas && typeof p.capas === 'object')));
  const itens = docsItens ? montarDadosItens(docsItens) : null;
  const temItens = !!(itens && (itens.novos.length || Object.keys(itens.edicoes).length
    || Object.keys(itens.capas).length || Object.keys(itens.excluidos).length));

  /* Seção ausente no documento NÃO é seção vazia: fica undefined pro
     aplicarRemoto tratar como "não mudou" em vez de exclusão em massa. */
  const dadosPequenos = {
    colecoes: Array.isArray(p?.colecoes) ? p.colecoes : undefined,
    perfil: (p && p.perfil && typeof p.perfil === 'object' && !Array.isArray(p.perfil)) ? p.perfil : undefined,
    fontes: (p && p.fontes && typeof p.fontes === 'object' && !Array.isArray(p.fontes)) ? p.fontes : undefined
  };
  let secoes, carimbos;
  if (temLegado && temItens) {
    const legado = {
      edicoes: (p.edicoes && typeof p.edicoes === 'object' && !Array.isArray(p.edicoes)) ? syncClone(p.edicoes) : {},
      novos: Array.isArray(p.novos) ? syncClone(p.novos) : [],
      capas: (p.capas && typeof p.capas === 'object' && !Array.isArray(p.capas)) ? syncClone(p.capas) : {},
      ...syncClone(dadosPequenos)
    };
    // Tombstone mais novo que qualquer carimbo legado do item: o item
    // excluído não volta pelo documento legado de um aparelho antigo.
    Object.entries(itens.excluidos).forEach(([id, tsExcl]) => {
      const prefixos = [`edicoes|${id}|`, `capas|${id}|`];
      const tsLegado = Math.max(0, ...Object.entries(carPrincipal)
        .filter(([c]) => prefixos.some(pre => c.startsWith(pre)))
        .map(([, ts]) => Number(ts) || 0));
      if (tsExcl >= tsLegado) {
        legado.novos = legado.novos.filter(n => String(n && (n.key || n.id)) !== id);
        delete legado.edicoes[id];
        delete legado.capas[id];
      }
    });
    const ladoItens = {
      edicoes: itens.edicoes, novos: itens.novos, capas: itens.capas,
      colecoes: [], perfil: {}, fontes: {}
    };
    const mescla = syncMesclar(null, legado, ladoItens, carPrincipal, itens.carimbos);
    secoes = {...mescla.dados, ...dadosPequenos};
    carimbos = {...mescla.carimbos};
    Object.entries(carPrincipal).forEach(([c, ts]) => {
      if (Number(ts) > 0) carimbos[c] = Math.max(Number(carimbos[c]) || 0, Number(ts));
    });
    Object.entries(itens.carimbos).forEach(([c, ts]) => {
      if (Number(ts) > 0) carimbos[c] = Math.max(Number(carimbos[c]) || 0, Number(ts));
    });
  } else if (temItens || (docsItens && p && p.itensSeparados)) {
    secoes = {edicoes: itens.edicoes, novos: itens.novos, capas: itens.capas, ...dadosPequenos};
    carimbos = {...carPrincipal};
    Object.entries(itens.carimbos).forEach(([c, ts]) => {
      if (Number(ts) > 0) carimbos[c] = Math.max(Number(carimbos[c]) || 0, Number(ts));
    });
  } else {
    secoes = {
      edicoes: (p && p.edicoes && typeof p.edicoes === 'object' && !Array.isArray(p.edicoes)) ? p.edicoes : undefined,
      novos: Array.isArray(p?.novos) ? p.novos : undefined,
      capas: (p && p.capas && typeof p.capas === 'object' && !Array.isArray(p.capas)) ? p.capas : undefined,
      ...dadosPequenos
    };
    carimbos = {...carPrincipal};
  }
  return {
    escalaNotas: p ? p.escalaNotas : 10,
    esquema: p ? p.esquema : undefined,
    itensSeparados: !!(p && p.itensSeparados),
    edicoes: secoes.edicoes, novos: secoes.novos, capas: secoes.capas,
    colecoes: secoes.colecoes, perfil: secoes.perfil, fontes: secoes.fontes,
    conquistas: p ? p.conquistas : undefined,
    conquistasSeparadas: !!(p && p.conquistasSeparadas),
    conquistasCfg: p ? p.conquistasCfg : undefined,
    syncMeta: {carimbos},
    rev: p ? p.rev : undefined,
    atualizado: p ? p.atualizado : undefined
  };
}
