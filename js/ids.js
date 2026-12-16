/* ---------- IDs estáveis das mídias ----------
   Cada mídia ganha um `id` fixo que nunca muda ao renomear. Itens antigos
   cuja chave era "categoria|título" são migrados: a chave vira o id e tudo
   que apontava pelo nome (edições, capas, coleções, reviews) é remapeado.
   Idempotente: rodar de novo não muda nada. Não altera a estrutura do
   Firebase, só o conteúdo. */

function novoIdMidia(semente){
  if (semente) {
    // Determinístico: dois aparelhos migrando o mesmo item legado geram o
    // mesmo id, então a sincronização reconhece que é a mesma mídia.
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    const texto = String(semente);
    for (let i = 0; i < texto.length; i++) {
      const ch = texto.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'm' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return 'm' + crypto.randomUUID();
  return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function chaveEhTitulo(n){
  return !n.id && typeof n.key === 'string' && n.key === (n.c + '|' + n.t);
}

/* Migra um conjunto de dados {novos, edicoes, capas, colecoes, perfil}.
   Retorna {dados, mudou, mapa} onde mapa é chaveAntiga -> id. */
function migrarIdsDados(dados){
  const novos = Array.isArray(dados.novos) ? dados.novos : [];
  const edicoes = dados.edicoes && typeof dados.edicoes === 'object' ? dados.edicoes : {};
  const capas = dados.capas && typeof dados.capas === 'object' ? dados.capas : {};
  const colecoes = Array.isArray(dados.colecoes) ? dados.colecoes : [];
  const perfil = dados.perfil && typeof dados.perfil === 'object' ? dados.perfil : {};
  let mudou = false;
  const mapa = Object.create(null);
  const idsUsados = new Set(novos.map(n => n && n.id).filter(Boolean));

  novos.forEach(n => {
    if (!n || typeof n !== 'object') return;
    const chaveAntiga = n.key || (n.c + '|' + n.t);
    if (!n.id) {
      // Itens criados no app já têm chave estável ('n...'); ela vira o id.
      // Só a chave derivada do título precisa de um id novo.
      n.id = chaveEhTitulo(n) ? novoIdMidia(chaveAntiga) : chaveAntiga;
      let sufixo = 2;
      while (idsUsados.has(n.id)) n.id = novoIdMidia(chaveAntiga) + '-' + (sufixo++);
      idsUsados.add(n.id);
      mudou = true;
    }
    if (n.key !== n.id) {
      if (!Object.hasOwn(mapa, chaveAntiga)) mapa[chaveAntiga] = n.id; // duplicado: o primeiro herda as referências
      n.keyAntiga = chaveAntiga;
      n.key = n.id;
      mudou = true;
    }
  });

  const remapearMapa = obj => {
    Object.keys(mapa).forEach(antiga => {
      if (Object.hasOwn(obj, antiga) && !Object.hasOwn(obj, mapa[antiga])) {
        /* Destino '__proto__' vira propriedade própria, sem trocar o
           protótipo do mapa (edicoes/capas/analises). */
        Object.defineProperty(obj, mapa[antiga],
          {value: obj[antiga], enumerable: true, writable: true, configurable: true});
        delete obj[antiga];
        mudou = true;
      }
    });
  };
  remapearMapa(edicoes);
  remapearMapa(capas);
  if (perfil.analises && typeof perfil.analises === 'object') remapearMapa(perfil.analises);
  // DLC aponta pro jogo base pela chave; top5 e curtidas de review também.
  const remapearBase = obj => {
    if (obj && typeof obj === 'object' && typeof obj.base === 'string' && Object.hasOwn(mapa, obj.base)) {
      obj.base = mapa[obj.base];
      mudou = true;
    }
  };
  novos.forEach(remapearBase);
  Object.values(edicoes).forEach(remapearBase);
  ['top5', 'top5PorCat'].forEach(campo => {
    const v = Object.hasOwn(perfil, campo) ? perfil[campo] : undefined;
    if (Array.isArray(v)) {
      const novo = v.map(k => (typeof k === 'string' && Object.hasOwn(mapa, k)) ? mapa[k] : k);
      if (novo.some((k, i) => k !== v[i])) { perfil[campo] = novo; mudou = true; }
    } else if (v && typeof v === 'object') {
      Object.keys(v).forEach(cat => {
        if (!Array.isArray(v[cat])) return;
        const novo = v[cat].map(k => (typeof k === 'string' && Object.hasOwn(mapa, k)) ? mapa[k] : k);
        if (novo.some((k, i) => k !== v[cat][i])) { v[cat] = novo; mudou = true; }
      });
    }
  });
  if (Array.isArray(perfil.revLikes)) {
    const novo = perfil.revLikes.map(s => {
      const corte = String(s).indexOf('|');
      if (corte < 0) return s;
      const resto = String(s).slice(corte + 1);
      return Object.hasOwn(mapa, resto) ? String(s).slice(0, corte + 1) + mapa[resto] : s;
    });
    if (novo.some((k, i) => k !== perfil.revLikes[i])) { perfil.revLikes = novo; mudou = true; }
  }
  if (Array.isArray(perfil.naoDuplicados)) {
    const antes = JSON.stringify(perfil.naoDuplicados);
    perfil.naoDuplicados = normalizarNaoDuplicados(perfil.naoDuplicados.map(grupo => {
      const ids = Array.isArray(grupo) ? grupo : (grupo && Array.isArray(grupo.ids) ? grupo.ids : []);
      return {ids: ids.map(k => (typeof k === 'string' && Object.hasOwn(mapa, k)) ? mapa[k] : k)};
    })) || [];
    if (JSON.stringify(perfil.naoDuplicados) !== antes) mudou = true;
  }
  colecoes.forEach(c => {
    if (!c || !Array.isArray(c.itens)) return;
    const itens = c.itens.map(k => (typeof k === 'string' && Object.hasOwn(mapa, k)) ? mapa[k] : k);
    if (itens.some((k, i) => k !== c.itens[i])) { c.itens = [...new Set(itens)]; mudou = true; }
  });

  return {dados: {novos, edicoes, capas, colecoes, perfil}, mudou, mapa};
}

/* Aplica a migração nos globais do app e grava o que mudou. */
function garantirIdsEstaveis(){
  const r = migrarIdsDados({
    novos,
    edicoes,
    capas,
    colecoes: typeof colecoes !== 'undefined' ? colecoes : [],
    perfil
  });
  if (!r.mudou) return false;
  novos = r.dados.novos;
  edicoes = r.dados.edicoes;
  capas = r.dados.capas;
  perfil = r.dados.perfil;
  if (typeof colecoes !== 'undefined') colecoes = r.dados.colecoes;
  gravarJSON(NOVOS_KEY, novos);
  gravarEdicoes();
  gravarJSON(CAPAS_KEY, capas);
  gravarJSON(PERFIL_KEY, perfil);
  if (typeof COLECOES_KEY !== 'undefined') gravarJSON(COLECOES_KEY, colecoes);
  if (typeof notifs !== 'undefined' && Array.isArray(notifs)) {
    let notifMudou = false;
    notifs.forEach(n => { if (n && r.mapa[n.key]) { n.key = r.mapa[n.key]; notifMudou = true; } });
    if (notifMudou && typeof NOTIF_KEY !== 'undefined') gravarJSON(NOTIF_KEY, notifs);
  }
  recarregarItens();
  return true;
}

/* ---------- "não são duplicados" (Saúde da biblioteca) ----------
   Marca em perfil.naoDuplicados: lista de conjuntos exatos de ids que o
   Pedro confirmou serem mídias diferentes com o mesmo nome+categoria.
   Formato canônico [{ids: [...]}] — array de arrays ([[...]]) é recusado
   pelo Firestore ("Nested arrays are not supported") e travava o sync;
   o formato legado continua sendo LIDO e migra sozinho na normalização.
   Campo AUSENTE = aparelho/backup antigo que não conhece a marca (nunca
   apagar por ausência); lista vazia = desmarcou tudo (propaga). */
function normalizarNaoDuplicados(v, meta = null){
  if (!Array.isArray(v)) return undefined;
  const proib = new Set(['__proto__', 'constructor', 'prototype']);
  const vistos = new Set();
  const out = [];
  /* Teto de bytes alem do de contagem: 500 grupos x 50 ids longos
     passava de 4 MB e recriava o documento principal >1 MiB. Marca
     legitima e punhado de grupos de 2-3 ids; o teto nao morde o uso
     normal e o orcamento global do envio segura o resto. */
  let bytesMarcas = 0;
  const marcarTruncPerfil = () => {
    if (meta && Array.isArray(meta.truncadas) && !meta.truncadas.includes('perfil')) {
      meta.truncadas.push('perfil');
    }
  };
  for (let gi = 0; gi < v.length; gi++) {
    if (gi >= 10000) { marcarTruncPerfil(); break; }
    const grupo = v[gi];
    if (out.length >= 500) {
      const listaExtra = Array.isArray(grupo) ? grupo
        : (grupo && typeof grupo === 'object' && Array.isArray(grupo.ids) ? grupo.ids : null);
      if (listaExtra && listaExtra.filter(x => typeof x === 'string' && x).length >= 2) {
        marcarTruncPerfil();
        break;
      }
      continue;
    }
    const lista = Array.isArray(grupo) ? grupo
      : (grupo && typeof grupo === 'object' && Array.isArray(grupo.ids) ? grupo.ids : null);
    if (!lista) continue;
    const idsUnicos = [...new Set(lista
      .filter(x => typeof x === 'string' && x && x.length <= 500 && !proib.has(x)))].sort();
    if (idsUnicos.length > 500) marcarTruncPerfil();
    const ids = idsUnicos.slice(0, 500);
    if (ids.length < 2) continue;
    const chave = ids.join('\n');
    if (vistos.has(chave)) continue;
    bytesMarcas += chave.length + 12;
    if (bytesMarcas > 32768) { marcarTruncPerfil(); break; }
    vistos.add(chave);
    out.push({ids});
  }
  return out;
}
function grupoCobertoNaoDuplicado(ids, marcas){
  const conjunto = new Set(ids);
  return (normalizarNaoDuplicados(marcas) || [])
    .some(m => [...conjunto].every(id => m.ids.includes(id)));
}
/* Grupos de mesmo nome+categoria ainda apontados: some o conjunto exato
   marcado (ou subconjunto dele, ex.: um do trio foi excluído); um terceiro
   com o mesmo nome volta a ser apontado. */
function tituloHomonimoNorm(t){
  /* Acento e pontuacao nao separam homonimo: 'Homem-Aranha' x
     'Homem Aranha' e 'A Múmia' x 'A Mumia' agrupam. */
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function gruposPossiveisDuplicados(itens, marcas, marcasJaNormalizadas){
  const porTitulo = new Map();
  (Array.isArray(itens) ? itens : []).forEach(i => {
    if (!i || !i.t || !i.c) return;
    const k = i.c + '|' + tituloHomonimoNorm(i.t);
    if (!porTitulo.has(k)) porTitulo.set(k, []);
    porTitulo.get(k).push(i);
  });
  /* Marcas normalizadas UMA vez e indexadas por id (antes:
     grupos x marcas, quadratico com milhares de homonimos). */
  const marcasNorm = (marcasJaNormalizadas && Array.isArray(marcas)
    ? marcas : (normalizarNaoDuplicados(marcas) || [])).map(m => new Set(m.ids));
  const marcasPorId = new Map();
  marcasNorm.forEach(m => m.forEach(id => {
    if (!marcasPorId.has(id)) marcasPorId.set(id, []);
    marcasPorId.get(id).push(m);
  }));
  return [...porTitulo.values()]
    .filter(g => g.length > 1)
    .filter(g => {
      const ids = g.map(i => String(i.key || i.id));
      const candidatas = marcasPorId.get(ids[0]) || [];
      return !candidatas.some(m => ids.every(id => m.has(id)));
    })
    .sort((a, b) => String(a[0].t).localeCompare(String(b[0].t), 'pt-BR'));
}
/* Orfa so poda com prova de tombstone: id ausente pode ainda chegar do
   outro aparelho; id excluido (tombstone) nao volta. */
function podarNaoDuplicadosOrfaos(marcas, idsExistentes, carimbos){
  const existem = new Set((idsExistentes || []).map(String));
  const car = carimbos || {};
  return (normalizarNaoDuplicados(marcas) || [])
    .map(m => ({ids: m.ids.filter(id =>
      existem.has(id) || !(Number(car[`novos|${id}|__excluido`]) > 0))}))
    .filter(m => m.ids.length >= 2);
}
function marcarNaoDuplicados(marcas, ids){
  const atual = normalizarNaoDuplicados(marcas) || [];
  const novo = normalizarNaoDuplicados([ids]) || [];
  if (!novo.length) return atual;
  if (grupoCobertoNaoDuplicado(novo[0].ids, atual)) return atual;
  return [...atual, novo[0]];
}
function desmarcarNaoDuplicados(marcas, ids){
  const alvo = new Set((Array.isArray(ids) ? ids : []).map(String));
  // Remove a marca que cobre o conjunto exibido (podado de órfãos incluso).
  return (normalizarNaoDuplicados(marcas) || [])
    .filter(m => ![...alvo].every(id => m.ids.includes(id)));
}
/* Marcas podadas aos ids que ainda existem (órfãs somem da lista de
   desfazer; grupo que cai pra menos de 2 deixa de existir). */
function podarMarcasNaoDuplicados(marcas, idsExistentes){
  const existem = new Set((idsExistentes || []).map(String));
  return (normalizarNaoDuplicados(marcas) || [])
    .map(m => ({ids: m.ids.filter(id => existem.has(id))}))
    .filter(m => m.ids.length >= 2);
}
