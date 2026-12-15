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
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

/* Achata os dados em caminhos "secao|entidade|campo" -> valor. */
function syncAchatar(dados){
  const out = new Map();
  const d = dados || {};
  Object.entries(d.edicoes || {}).forEach(([id, campos]) => {
    if (campos && typeof campos === 'object') {
      Object.entries(campos).forEach(([campo, valor]) => out.set(`edicoes|${id}|${campo}`, valor));
    }
  });
  Object.entries(d.capas || {}).forEach(([id, valor]) => out.set(`capas|${id}|`, valor));
  ['perfil', 'fontes'].forEach(secao => {
    Object.entries(d[secao] || {}).forEach(([campo, valor]) => out.set(`${secao}||${campo}`, valor));
  });
  SYNC_SECOES_LISTA.forEach(secao => {
    (Array.isArray(d[secao]) ? d[secao] : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const id = item.key || item.id;
      if (!id) return;
      Object.entries(item).forEach(([campo, valor]) => out.set(`${secao}|${id}|${campo}`, valor));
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
    if (secao === 'edicoes') (dados.edicoes[entidade] ||= {})[campo] = syncClone(valor);
    else if (secao === 'capas') dados.capas[entidade] = syncClone(valor);
    else if (secao === 'perfil' || secao === 'fontes') dados[secao][campo] = syncClone(valor);
    else if (itens[secao]) {
      if (!itens[secao].has(entidade)) itens[secao].set(entidade, {});
      itens[secao].get(entidade)[campo] = syncClone(valor);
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
  const limpo = arr.filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null);
  return limpo.length ? limpo : null;
}

function canonizarEntradaConquista(ent){
  if (!ent || typeof ent !== 'object') return ent;
  const out = {
    n: String(ent.n || ''),
    tot: numConq(ent.tot),
    done: numConq(ent.done),
    ult: numConq(ent.ult)
  };
  if (ent.online) out.online = 1;
  if (ent.psn) out.psn = 1;
  if (ent.platina) out.platina = 1;
  if (ent.plat) out.plat = String(ent.plat);
  if (ent.svc) out.svc = String(ent.svc);
  if (ent.img) out.img = String(ent.img);
  const lista = parseAchsSeguro(ent.achsStr ?? ent.achs);
  if (lista) {
    out.achsStr = typeof ent.achsStr === 'string' && lista.length === (() => { try { return JSON.parse(ent.achsStr).length; } catch { return -1; } })()
      ? ent.achsStr
      : JSON.stringify(lista);
    out.tot = Math.max(out.tot, lista.length);
  }
  if (out.tot > 0 && out.done > out.tot) out.done = out.tot;
  return out;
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
    if (!remCorrupto && doneR > 0 && desbloqDe(aL) < doneR) delete out.achsStr;
    else out.achsStr = typeof local.achsStr === 'string' && aL ? local.achsStr : JSON.stringify(aL);
  } else if (!aL && aR) {
    if (!locCorrupto && doneL > 0 && desbloqDe(aR) < doneL) delete out.achsStr;
    else out.achsStr = typeof remoto.achsStr === 'string' && aR ? remoto.achsStr : JSON.stringify(aR);
  } else if (!aL && !aR) {
    delete out.achsStr;
  } else {
    // Acumulativo: conquista desbloqueada em qualquer aparelho fica
    // desbloqueada pra sempre (só edição manual do Pedro desfaz, via
    // travados). Lista vazia/zerada nunca apaga o que já existia.
    const dL = desbloqDe(aL);
    const dR = desbloqDe(aR);
    const maior = aL.length >= aR.length ? aL : aR;
    const menor = maior === aL ? aR : aL;
    const porNome = new Map(menor.filter(a => a && a[0]).map(a => [String(a[0]).toLowerCase(), a]));
    let matches = 0;
    maior.forEach(a => { if (a && a[0] && porNome.has(String(a[0]).toLowerCase())) matches++; });
    const matchMajoritario = menor.length > 0 && (matches / menor.length) >= 0.5;
    const usarFallbackIndice = matches === 0 && maior.length === menor.length;
    if (!matchMajoritario && !usarFallbackIndice) {
      // Listas em idiomas diferentes e tamanhos diferentes (ou falso positivo
      // de 1 nome em comum): nunca concatenar (inflaria tot). Mantém a que
      // tem mais desbloqueios (ou maior).
      const escolhida = dL > dR ? aL : (dR > dL ? aR : maior);
      const fonteEsc = escolhida === aL ? local : remoto;
      out.achsStr = JSON.stringify(escolhida);
      out.done = Math.max(out.done, desbloqDe(escolhida));
      out.tot = Math.max(escolhida.length, numConq(fonteEsc.tot));
    } else {
      const uniao = maior.map((a, idx) => {
        if (!Array.isArray(a)) return a;
        const b = porNome.get(String(a[0] || '').toLowerCase()) || (usarFallbackIndice ? menor[idx] : null);
        if (!Array.isArray(b)) return a;
        const copia = [...a];
        if (b[5] && !copia[5]) { copia[5] = 1; copia[6] = Number(b[6] || 0); }
        else if (copia[5] && b[5] && b[6] && (!copia[6] || Number(b[6]) < Number(copia[6]))) copia[6] = Number(b[6]);
        for (let i = 0; i < copia.length; i++) if (!copia[i] && b[i]) copia[i] = b[i];
        return copia;
      });
      if (matchMajoritario) {
        const nomesMaior = new Set(maior.filter(a => a && a[0]).map(a => String(a[0]).toLowerCase()));
        menor.forEach(a => { if (a && a[0] && !nomesMaior.has(String(a[0]).toLowerCase())) uniao.push(a); });
      }
      out.achsStr = JSON.stringify(uniao);
      out.done = Math.max(out.done, desbloqDe(uniao));
      out.tot = Math.max(out.tot, uniao.length);
    }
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

  const sBaseOc = new Set((Array.isArray(b.ocultos) ? b.ocultos : []).map(String));
  const sLocOc = new Set((Array.isArray(l.ocultos) ? l.ocultos : []).map(String));
  const sRemOc = new Set((Array.isArray(r.ocultos) ? r.ocultos : []).map(String));
  const ocultosSet = new Set();
  new Set([...sBaseOc, ...sLocOc, ...sRemOc]).forEach(id => {
    const inB = sBaseOc.has(id), inL = sLocOc.has(id), inR = sRemOc.has(id);
    if (semBase ? (inL || inR) : ((inL && inR) || (inL && !inB) || (inR && !inB))) ocultosSet.add(id);
  });

  const mesclarMapa = (campo, combinarAmbos) => {
    const mb = obj(b[campo]), ml = obj(l[campo]), mr = obj(r[campo]);
    const out = {};
    if (semBase) {
      new Set([...Object.keys(ml), ...Object.keys(mr)]).forEach(k => {
        const vl = ml[k], vr = mr[k];
        if (vl !== undefined && vr !== undefined) out[k] = combinarAmbos(vl, vr);
        else out[k] = syncClone(vr !== undefined ? vr : vl);
      });
      return out;
    }
    new Set([...Object.keys(mb), ...Object.keys(ml), ...Object.keys(mr)]).forEach(k => {
      const vb = mb[k], vl = ml[k], vr = mr[k];
      const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
      let v;
      if (!lMudou && !rMudou) v = vb;
      else if (lMudou && !rMudou) v = vl;
      else if (!lMudou && rMudou) v = vr;
      else if (syncIgual(vl, vr)) v = vl;
      else v = combinarAmbos(vl, vr);
      if (v !== undefined) out[k] = syncClone(v);
    });
    return out;
  };

  const mesclarAninhado = campo => {
    const mb = obj(b[campo]), ml = obj(l[campo]), mr = obj(r[campo]);
    const out = {};
    new Set([...Object.keys(mb), ...Object.keys(ml), ...Object.keys(mr)]).forEach(appId => {
      const ib = obj(mb[appId]), il = obj(ml[appId]), ir = obj(mr[appId]);
      const sub = {};
      new Set([...Object.keys(ib), ...Object.keys(il), ...Object.keys(ir)]).forEach(idx => {
        const vb = ib[idx], vl = il[idx], vr = ir[idx];
        if (semBase) {
          const v = vr !== undefined ? vr : vl;
          if (v !== undefined) sub[idx] = syncClone(v);
          return;
        }
        const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
        let v;
        if (!lMudou && !rMudou) v = vb;
        else if (lMudou && !rMudou) v = vl;
        else if (!lMudou && rMudou) v = vr;
        else v = vr !== undefined ? vr : vl;
        if (v !== undefined) sub[idx] = syncClone(v);
      });
      if (Object.keys(sub).length) out[appId] = sub;
    });
    return out;
  };

  const escalar = (k, def) => {
    const vb = b[k], vl = l[k], vr = r[k];
    if (semBase) return vr || vl || def;
    const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
    if (lMudou && !rMudou) return vl ?? def;
    return vr ?? vl ?? def;
  };

  const prioRaw = String(escalar('prioridade', 'steam'));
  const psnRaw = String(escalar('psnWorker', '')).trim().replace(/\/+$/, '');
  return {
    ocultos: [...ocultosSet].sort(),
    destravados: mesclarAninhado('destravados'),
    travados: mesclarAninhado('travados'),
    removidos: mesclarMapa('removidos', (vl, vr) => (vl && vr) ? Math.max(Number(vl), Number(vr)) : (vr || vl)),
    banners: mesclarMapa('banners', (vl, vr) => vr ?? vl),
    psnWorker: /^https?:\/\//i.test(psnRaw) ? psnRaw : '',
    psnKey: String(l.psnKey || ''),
    prioridade: (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam'
  };
}
