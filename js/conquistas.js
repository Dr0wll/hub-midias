/* ---------- conquistas steam ---------- */
/* Fallback se o core não carregou (testes isolados): no app quem define
   lerRawLocal/gravarRawLocal é o core, sobre a camada de persistência. */
if (typeof lerRawLocal !== 'function') var lerRawLocal = k => { try { return localStorage.getItem(k); } catch { return null; } };
if (typeof gravarRawLocal !== 'function') var gravarRawLocal = (k, raw) => { try { localStorage.setItem(k, raw); return true; } catch { return false; } };

/* Mapas por jogo: id 'toString'/'constructor'/'__proto__' é legítimo —
   leitura só com hasOwn, escrita sem trocar protótipo. */
function lerMapaConq(obj, k){
  return (obj && typeof obj === 'object' && Object.hasOwn(obj, k)) ? obj[k] : undefined;
}
function definirMapaConq(obj, k, v){
  Object.defineProperty(obj, k, {value: v, enumerable: true, writable: true, configurable: true});
  return v;
}
const STEAM_IDB_NAME = 'hub-midias-steam-v1';
const STEAM_IDB_STORE = 'kv';
const CONQ_SYNC_MAX_BYTES = 360000;
let steamLocal = {};
let steamDirHandle = null;
let steamPermEstado = 'none'; // 'none' | 'granted' | 'prompt' | 'unsupported'
let steamScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: ''};
let conqUI = {q: '', filtro: 'todas', ord: 'recentes', dir: 'desc', editando: false};
let conqDlgUI = {appId: null, filtro: 'todas', q: '', reveladas: new Set(), limite: 240};
/* Preview: selecao linear dos desbloqueios mais recentes (sem sort
   da lista inteira pra mostrar 5). */
function topRecentesConq(achs, max){
  const top = [];
  for (const a of (Array.isArray(achs) ? achs : [])) {
    if (!a || !a[5]) continue;
    const ts = Number(a[6] || 0);
    let pos = top.findIndex(x => ts > Number(x[6] || 0));
    if (pos < 0) pos = top.length;
    if (pos < max) {
      top.splice(pos, 0, a);
      if (top.length > max) top.pop();
    }
  }
  return top;
}
let vincSteamAppId = null;

function idbAbrirSteam(){
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('IndexedDB indisponível'));
    const req = indexedDB.open(STEAM_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STEAM_IDB_STORE)) db.createObjectStore(STEAM_IDB_STORE);
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error || new Error('Erro IndexedDB'));
  });
}
async function idbLerSteam(chave){
  try {
    const db = await idbAbrirSteam();
    return await new Promise((res, rej) => {
      const tx = db.transaction(STEAM_IDB_STORE, 'readonly');
      const req = tx.objectStore(STEAM_IDB_STORE).get(chave);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  } catch { return undefined; }
}
async function idbGravarSteam(chave, val){
  try {
    const db = await idbAbrirSteam();
    await new Promise((res, rej) => {
      const tx = db.transaction(STEAM_IDB_STORE, 'readwrite');
      const req = tx.objectStore(STEAM_IDB_STORE).put(val, chave);
      req.onsuccess = () => res();
      req.onerror = () => rej(req.error);
    });
  } catch {}
}
async function idbApagarSteam(chave){
  try {
    const db = await idbAbrirSteam();
    await new Promise((res, rej) => {
      const tx = db.transaction(STEAM_IDB_STORE, 'readwrite');
      const req = tx.objectStore(STEAM_IDB_STORE).delete(chave);
      req.onsuccess = () => res();
      req.onerror = () => rej(req.error);
    });
  } catch {}
}

function parseBVDF(buf){
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const dec = new TextDecoder('utf-8');
  let pos = 0;
  const readCStr = () => {
    const start = pos;
    while (pos < u8.length && u8[pos] !== 0) pos++;
    const s = dec.decode(u8.subarray(start, pos));
    if (pos < u8.length) pos++;
    return s;
  };
  const readWStr = () => {
    const start = pos;
    while (pos + 1 < u8.length && (u8[pos] !== 0 || u8[pos + 1] !== 0)) pos += 2;
    const s = new TextDecoder('utf-16le').decode(u8.subarray(start, pos));
    if (pos + 1 < u8.length) pos += 2;
    return s;
  };
  const readObj = (prof = 0) => {
    const out = {};
    if (prof > 24) return out;
    while (pos < u8.length) {
      const t = u8[pos++];
      if (t === 8) break;
      const k = readCStr();
      if (t === 0) out[k] = readObj(prof + 1);
      else if (t === 1) out[k] = readCStr();
      else if (t === 2) { if (pos + 4 > u8.length) break; out[k] = dv.getInt32(pos, true); pos += 4; }
      else if (t === 3) { if (pos + 4 > u8.length) break; out[k] = dv.getFloat32(pos, true); pos += 4; }
      else if (t === 4 || t === 6) { if (pos + 4 > u8.length) break; out[k] = dv.getUint32(pos, true); pos += 4; }
      else if (t === 5) out[k] = readWStr();
      else if (t === 7 || t === 10) {
        if (pos + 8 > u8.length) break;
        const lo = dv.getUint32(pos, true), hi = dv.getUint32(pos + 4, true);
        out[k] = hi * 4294967296 + lo;
        pos += 8;
      } else {
        break;
      }
    }
    return out;
  };
  return readObj(0);
}

function extrairTextoSteam(val){
  if (typeof val === 'string') return val.trim();
  if (!val || typeof val !== 'object') return '';
  for (const lang of ['brazilian', 'portuguese', 'english']) {
    if (typeof val[lang] === 'string' && val[lang].trim()) return val[lang].trim();
  }
  for (const [k, v] of Object.entries(val)) {
    if (k !== 'token' && typeof v === 'string' && v.trim() && !v.startsWith('#')) return v.trim();
  }
  return '';
}

function ehPlatinadoConq(ent){
  if (!ent) return false;
  const achs = Array.isArray(ent.achs) ? ent.achs : null;
  const tot = Number(ent.tot || 0);
  if (ent.resumoConfirmado && ent.platina) return true;
  if (achs && achs.length > 0 && achs.length >= tot && tot > 0) {
    if (achs.some(a => a && a[5] && a[7] === 'platinum')) return true;
    return achs.every(a => a && a[5]);
  }
  if (achs && achs.some(a => a && a[5] && a[7] === 'platinum')) return true;
  /* Lista parcial (< tot) com done < tot preserva platina de DLC; fantasma
     done>=tot com item visivel travado sem platina nao platina. */
  if (achs && achs.length && achs.some(a => a && !a[5])) {
    return !!ent.platina && (tot <= 0 || achs.length < tot) && (tot <= 0 || Number(ent.done || 0) < tot || !!ent.resumoConfirmado);
  }
  if (ent.platina) return true;
  return tot > 0 && Number(ent.done || 0) >= tot;
}

function idsConquistaDe(jogo){
  if (!jogo) return [];
  const raw = [];
  if (Array.isArray(jogo.conqIds)) raw.push(...jogo.conqIds);
  if (jogo.steamId) raw.push(jogo.steamId);
  if (jogo.psnId) {
    const pid = String(jogo.psnId).trim();
    if (pid) raw.push(/^psn:/i.test(pid) ? pid : `psn:${pid}`);
  }
  return [...new Set(raw.map(x => String(x || '').trim()).filter(Boolean))];
}

function rotuloServicoConq(appId, ent){
  const sid = String(appId || '');
  return ehJogoPsn(sid) ? String(ent?.plat || 'PSN') : 'Steam';
}

function patchIdsConquista(idsList, prioOpt){
  const ids = [...new Set((idsList || []).map(x => String(x || '').trim()).filter(Boolean))];
  const steamFirst = ids.find(id => !ehJogoPsn(id)) || ids[0] || null;
  const out = {steamId: steamFirst, conqIds: ids.length ? ids : null};
  if (prioOpt !== undefined) out.conqPrio = prioOpt || null;
  return out;
}

let _steamIdIdx = new Map(), _steamIdIdxItems = null;
function jogoPorSteamId(appId){
  const sid = String(appId || '');
  if (!sid) return null;
  if (_steamIdIdxItems !== ITEMS) {
    const idx = new Map();
    for (const i of ITEMS) {
      if (!i || i.c !== 'jogo') continue;
      for (const cid of idsConquistaDe(i)) {
        if (!idx.has(cid)) idx.set(cid, i);
      }
    }
    _steamIdIdx = idx;
    _steamIdIdxItems = ITEMS;
  }
  return _steamIdIdx.get(sid) || null;
}

function idPrincipalConquistaDe(jogo, mapaOpt){
  const ids = idsConquistaDe(jogo);
  if (ids.length <= 1) return ids[0] || null;
  const mapa = mapaOpt || conquistasMapa(true);
  if (jogo.conqPrio && ids.includes(String(jogo.conqPrio))) return String(jogo.conqPrio);
  const modo = (jogo.conqPrio === 'steam' || jogo.conqPrio === 'psn' || jogo.conqPrio === 'melhor')
    ? jogo.conqPrio
    : (conquistasCfg.prioridade || 'steam');
  let melhorId = ids[0], melhorScore = null;
  const ehMelhor = (a, b) => {
    for (let k = 0; k < a.length; k++) {
      if (a[k] !== b[k]) return a[k] > b[k];
    }
    return false;
  };
  for (const id of ids) {
    const ent = lerMapaConq(mapa, id);
    const psn = ehJogoPsn(id);
    const temDados = ent && ent.tot > 0 ? 1 : 0;
    const plat = ehPlatinadoConq(ent) ? 1 : 0;
    const pct = ent && ent.tot ? Math.round((Number(ent.done || 0) / Number(ent.tot || 1)) * 100) : 0;
    const done = Number(ent?.done || 0);
    const ult = Number(ent?.ult || 0);
    let svcPref = 0;
    if (modo === 'psn') svcPref = psn ? (/PS5/i.test(ent?.plat || '') ? 3 : 2) : 0;
    else if (modo === 'steam') svcPref = !psn ? 3 : (/PS5/i.test(ent?.plat || '') ? 1 : 0);
    const score = modo === 'melhor'
      ? [temDados, plat, pct, done, ult, !psn ? 1 : 0]
      : [svcPref, temDados, plat, pct, done, ult];
    if (!melhorScore || ehMelhor(score, melhorScore)) {
      melhorScore = score;
      melhorId = id;
    }
  }
  return melhorId;
}

function definirPrioridadeConqJogo(jogoKey, prioVal){
  const j = ITEMS.find(x => x.key === jogoKey);
  if (!j) return;
  edicoes[jogoKey] = {...(edicoes[jogoKey] || {}), conqPrio: prioVal || null};
  gravarEdicoes();
  recarregarItens();
  render();
  if (document.getElementById('conqDlg')?.open) renderConquistasDlg();
  if (modalKey === jogoKey && modalAberto()) preencherSheet(jogoKey);
  const ent = prioVal && !['steam', 'psn', 'melhor'].includes(prioVal) ? conquistaDe(prioVal) : null;
  const lbl = ent ? rotuloServicoConq(prioVal, ent) : (prioVal === 'psn' ? 'PlayStation' : (prioVal === 'steam' ? 'Steam' : 'Padrão'));
  toast(`Prioridade de “${j.t}” definida: ${lbl}.`);
}

let _conqMapaVer = 0, _conqMapaCache = null;
let _conqMapaAplicadoCache = {}, _conqEntriesCache = {}, _conqAgrupadasCache = null, _conqPendentesCache = null, _conqQtdPsnCache = null;
function invalidarCacheConquistas(){
  _conqMapaVer++;
  _conqMapaCache = null;
  _conqMapaAplicadoCache = {};
  _conqEntriesCache = {};
  _conqQtdPsnCache = null;
  _conqAgrupadasCache = null;
  _conqPendentesCache = null;
}
function salvarConqCfg(dispararSync = true){
  conquistasCfg = normalizarConqCfg(conquistasCfg);
  if (typeof conqCfgEditadoLocalmente !== 'undefined') conqCfgEditadoLocalmente = true;
  invalidarCacheConquistas();
  gravarJSON(CONQ_CFG_KEY, conquistasCfg);
  if (dispararSync) agendarEnvio();
}

function conquistasMapaRaw(){
  const syncRef = typeof conquistasSync !== 'undefined' ? conquistasSync : null;
  const localRef = typeof steamLocal !== 'undefined' ? steamLocal : null;
  const remObj = (conquistasCfg && conquistasCfg.removidos) || {};
  const syncLen = syncRef && typeof syncRef === 'object' ? Object.keys(syncRef).length : 0;
  const localLen = localRef && typeof localRef === 'object' ? Object.keys(localRef).length : 0;
  const remLen = Object.keys(remObj).length;
  if (_conqMapaCache
      && _conqMapaCache.ver === _conqMapaVer
      && _conqMapaCache.syncRef === syncRef
      && _conqMapaCache.localRef === localRef
      && _conqMapaCache.syncLen === syncLen
      && _conqMapaCache.localLen === localLen
      && _conqMapaCache.remLen === remLen) {
    return _conqMapaCache.mapa;
  }
  const toInt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  const filtrarAchs = arr => Array.isArray(arr) ? arr.filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null) : null;
  const contarUnicos = achs => {
    if (!Array.isArray(achs) || !achs.length) return {tot: 0, done: 0};
    const idsTot = new Set(), idsDone = new Set();
    let tot = 0, done = 0;
    for (const a of achs) {
      if (!Array.isArray(a)) continue;
      const ak = (typeof a[8] === 'string' && a[8].trim()) ? a[8].trim().toLowerCase() : '';
      if (ak) {
        if (!idsTot.has(ak)) { idsTot.add(ak); tot++; }
        if (a[5] && !idsDone.has(ak)) { idsDone.add(ak); done++; }
      } else {
        tot++;
        if (a[5]) done++;
      }
    }
    return {tot, done};
  };
  const listaPlausivelMapa = (arr, totVal) => Array.isArray(arr) && arr.length > 0 && (toInt(totVal) <= 0 || arr.length >= toInt(totVal) || arr.length >= Math.ceil(toInt(totVal) * 0.8));
  const qtdDesbloq = achs => contarUnicos(achs).done;
  const confirmaResumoConq = (e, arr, totVal, doneVal) => {
    if (!e) return false;
    if (e.resumoConfirmado) return true;
    const u = contarUnicos(arr);
    const compReal = !!(arr && toInt(totVal) > 0 && u.tot >= toInt(totVal));
    const comp = listaPlausivelMapa(arr, totVal);
    if (!arr || !comp) {
      if (doneVal > u.done || !!e.platina) return true;
    } else if (!compReal && !!e.platina && doneVal < toInt(totVal)) {
      return true;
    }
    if (arr && arr.length > 0 && arr.every(x => x && x[5])) return true;
    if (arr && arr.some(x => x && x[5] && x[7] === 'platinum')) return true;
    return false;
  };
  const out = {};
  const curarFantasmaMapa = (ent, evidenciaFantasma = false) => {
    if (ent && ent.resumoConfirmado) return false;
    if (ent && Array.isArray(ent.achs) && ent.achs.length
        && Number(ent.tot || 0) > 0
        && Number(ent.done || 0) >= Number(ent.tot || 0)
        && listaPlausivelMapa(ent.achs, Number(ent.tot || 0))
        && ent.achs.some(a => a && !a[5])
        && !ent.achs.some(a => a && a[5] && a[7] === 'platinum')) {
      const u = contarUnicos(ent.achs);
      ent.tot = u.tot;
      ent.done = u.done;
      ent.platina = 0;
      return true;
    }
    return false;
  };
  const srcs = [syncRef, localRef];
  for (const src of srcs) {
    if (!src || typeof src !== 'object') continue;
    for (const [id, ent] of Object.entries(src)) {
      if (!ent || typeof ent !== 'object') continue;
      if (lerMapaConq(remObj, id)) continue;
      const cur = lerMapaConq(out, id);
      const achsEnt = filtrarAchs(decodificarAchs(ent));
      const temAchsEnt = !!(achsEnt && achsEnt.length > 0);
      const temAchsCur = !!(cur && Array.isArray(cur.achs) && cur.achs.length > 0);
      const doneEnt = toInt(ent.done), totEnt = toInt(ent.tot), ultEnt = toInt(ent.ult);
      if (!cur) {
        const cloned = {...ent, done: doneEnt, tot: totEnt, ult: ultEnt};
        delete cloned.achsStr;
        if (temAchsEnt && !(doneEnt > 0 && qtdDesbloq(achsEnt) === 0)) {
          cloned.achs = achsEnt;
          cloned.tot = Math.max(cloned.tot, contarUnicos(achsEnt).tot);
        } else {
          delete cloned.achs;
        }
        if (cloned.tot > 0 && cloned.done > cloned.tot) cloned.done = cloned.tot;
        if (!cloned.resumoConfirmado) curarFantasmaMapa(cloned);
        definirMapaConq(out, id, cloned);
      } else if (temAchsCur && temAchsEnt) {
        const dCur = qtdDesbloq(cur.achs);
        const dEnt = qtdDesbloq(achsEnt);
        const totCurNum = toInt(cur.tot);
        const doneCurNum = toInt(cur.done);
        let m = typeof mesclarListasConquistas === 'function'
          ? mesclarListasConquistas(cur.achs, achsEnt, Math.max(doneCurNum, dCur), Math.max(doneEnt, dEnt),
              {ultA: toInt(cur.ult), ultB: ultEnt})
          : {lista: achsEnt.length >= cur.achs.length ? achsEnt : cur.achs, matches: 0, base: achsEnt.length >= cur.achs.length ? 'b' : 'a', migrouIdentidade: false, fallbackIndice: false};
        const transferirCasadosConq = (baseArr, outraArr) => {
          const chApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
          const chNom = x => (Array.isArray(x) && x[0]) ? String(x[0]).trim().toLowerCase() : '';
          const porApi = new Map(), porNome = new Map();
          outraArr.forEach(y => {
            if (!Array.isArray(y)) return;
            const ak = chApi(y), nk = chNom(y);
            if (ak) {
              const prev = porApi.get(ak);
              if (!prev) porApi.set(ak, {done: !!y[5], ts: y[5] ? Number(y[6] || 0) : 0, ref: y});
              else if (y[5] && (!prev.done || (y[6] && (!prev.ts || Number(y[6]) < prev.ts)))) {
                prev.done = true;
                prev.ts = Number(y[6] || 0) || prev.ts;
              }
            }
            if (nk) porNome.set(nk, porNome.has(nk) ? null : y);
          });
          return baseArr.map(x => {
            if (!Array.isArray(x)) return x;
            const ak = chApi(x), nk = chNom(x);
            const entryApi = ak ? porApi.get(ak) : null;
            const y = entryApi ? entryApi.ref : (nk ? porNome.get(nk) : null);
            if (!entryApi && !Array.isArray(y)) return x;
            const yDone = entryApi ? entryApi.done : !!y[5];
            const yTs = entryApi ? entryApi.ts : Number(y[6] || 0);
            const c = [...x];
            if (yDone && !c[5]) { c[5] = 1; c[6] = yTs; }
            else if (c[5] && yDone && yTs && (!c[6] || yTs < Number(c[6]))) c[6] = yTs;
            return c;
          });
        };
        const uCur = contarUnicos(cur.achs), uEnt = contarUnicos(achsEnt), uMInit = contarUnicos(m.lista);
        const compCur = totCurNum > 0 && uCur.tot >= totCurNum;
        const compEnt = totEnt > 0 && uEnt.tot >= totEnt;
        const rawDoneMapa = arr => arr.filter(x => x && x[5]).length;
        const podeFlipMapa = (cand, ambasCompletas = false) => {
          if ((m.supersetRecusadoTot || 0) > 0) return false;
          if (!ambasCompletas && cand.length <= m.lista.length
              && uMInit.tot <= 2 && m.lista.length >= 10 && rawDoneMapa(cand) < rawDoneMapa(m.lista)) return false;
          const outApi = new Map();
          cand.forEach(x => {
            const ak = Array.isArray(x) && typeof x[8] === 'string' ? x[8].trim().toLowerCase() : '';
            if (ak) outApi.set(ak, outApi.get(ak) || !!x[5]);
          });
          for (const x of m.lista) {
            const ak = Array.isArray(x) && typeof x[8] === 'string' ? x[8].trim().toLowerCase() : '';
            if (ak && x[5] && outApi.has(ak) && !outApi.get(ak)) return false;
          }
          return true;
        };
        let adotouFlipMapa = false;
        if (compCur && compEnt && uCur.tot !== uEnt.tot) {
          const maiorBase = uCur.tot > uEnt.tot ? cur.achs : achsEnt;
          const outraBase = uCur.tot > uEnt.tot ? achsEnt : cur.achs;
          const ladoMaior = uCur.tot > uEnt.tot ? 'a' : 'b';
          if (uMInit.tot < Math.max(uCur.tot, uEnt.tot)) {
            const cand = transferirCasadosConq(maiorBase, outraBase);
            if (podeFlipMapa(cand, true)) { m = {...m, lista: cand, base: ladoMaior}; adotouFlipMapa = true; }
          }
        } else if (compCur && !compEnt && uMInit.tot < uCur.tot) {
          const cand = transferirCasadosConq(cur.achs, achsEnt);
          if (podeFlipMapa(cand, false)) { m = {...m, lista: cand, base: 'a'}; adotouFlipMapa = true; }
        } else if (compEnt && !compCur && uMInit.tot < uEnt.tot) {
          const cand = transferirCasadosConq(achsEnt, cur.achs);
          if (podeFlipMapa(cand, false)) { m = {...m, lista: cand, base: 'b'}; adotouFlipMapa = true; }
        }
        const merged = (doneEnt > doneCurNum) ? {...cur, ...ent} : {...ent, ...cur};
        delete merged.achsStr;
        merged.achs = m.lista;
        const uFin = contarUnicos(m.lista);
        const visiveisM = uFin.done;
        const confCur = confirmaResumoConq(cur, cur.achs, totCurNum, doneCurNum);
        const confEnt = confirmaResumoConq(ent, achsEnt, totEnt, doneEnt);
        merged.done = Math.max(doneCurNum, doneEnt, visiveisM);
        if (adotouFlipMapa && merged.done > visiveisM) merged.resumoConfirmado = 1;
        merged.tot = Math.max(uFin.tot, m.supersetRecusadoTot || 0,
          compCur ? uCur.tot : 0, compEnt ? uEnt.tot : 0,
          (!compCur || confCur) ? totCurNum : 0,
          (!compEnt || confEnt) ? totEnt : 0);
        merged.ult = Math.max(toInt(cur.ult), ultEnt);
        if (cur.platina || ent.platina) merged.platina = 1;
        if (confCur || confEnt) {
          if (merged.done > visiveisM || (merged.platina && m.lista.some(x => x && !x[5]) && !m.lista.some(x => x && x[5] && x[7] === 'platinum'))) {
            merged.resumoConfirmado = 1;
          }
        } else {
          const temResumoAFrente = (uCur.tot < totCurNum && doneCurNum > visiveisM)
            || (uEnt.tot < totEnt && doneEnt > visiveisM);
          if (!temResumoAFrente && !(m.supersetRecusadoTot > uFin.tot)) {
            if (!temResumoAFrente && merged.done >= merged.tot && merged.tot > 0 && listaPlausivelMapa(m.lista, merged.tot)) {
              merged.done = Math.min(merged.done, visiveisM + Math.max(0, merged.tot - uFin.tot));
            }
            curarFantasmaMapa(merged,
              (totCurNum > 0 && doneCurNum >= totCurNum)
              || (totEnt > 0 && doneEnt >= totEnt));
          }
        }
        if (merged.tot > 0 && merged.done > merged.tot) merged.done = merged.tot;
        definirMapaConq(out, id, merged);
      } else if (temAchsEnt && !temAchsCur) {
        const merged = (doneEnt > toInt(cur.done)) ? {...cur, ...ent} : {...ent, ...cur};
        delete merged.achsStr;
        // Só recusa lista totalmente zerada sobre resumo com progresso; lista
        // com desbloqueios reais permanece visível mesmo se done está à frente.
        const aceitaLista = !(toInt(cur.done) > 0 && qtdDesbloq(achsEnt) === 0);
        if (aceitaLista) merged.achs = achsEnt;
        else delete merged.achs;
        merged.done = Math.max(toInt(cur.done), doneEnt, aceitaLista ? qtdDesbloq(achsEnt) : 0);
        merged.tot = Math.max(toInt(cur.tot), totEnt, aceitaLista ? achsEnt.length : 0);
        if (merged.tot > 0 && merged.done > merged.tot) merged.done = merged.tot;
        merged.ult = Math.max(toInt(cur.ult), ultEnt);
        if (cur.platina || ent.platina) merged.platina = 1;
        if (confirmaResumoConq(cur, null, toInt(cur.tot), toInt(cur.done)) || confirmaResumoConq(ent, achsEnt, totEnt, doneEnt)) {
          if (merged.done > (aceitaLista ? qtdDesbloq(achsEnt) : 0) || merged.platina) merged.resumoConfirmado = 1;
        } else {
          curarFantasmaMapa(merged,
            (toInt(cur.tot) > 0 && toInt(cur.done) >= toInt(cur.tot))
            || (totEnt > 0 && doneEnt >= totEnt));
        }
        definirMapaConq(out, id, merged);
      } else {
        const merged = (doneEnt > toInt(cur.done)) ? {...cur, ...ent} : {...ent, ...cur};
        delete merged.achsStr;
        if (temAchsCur) merged.achs = cur.achs;
        else delete merged.achs;
        merged.done = Math.max(toInt(cur.done), doneEnt);
        merged.tot = Math.max(toInt(cur.tot), totEnt);
        if (merged.tot > 0 && merged.done > merged.tot) merged.done = merged.tot;
        merged.ult = Math.max(toInt(cur.ult), ultEnt);
        if (cur.platina || ent.platina) merged.platina = 1;
        if (confirmaResumoConq(cur, cur.achs, toInt(cur.tot), toInt(cur.done)) || confirmaResumoConq(ent, null, totEnt, doneEnt)) {
          if (merged.done > (temAchsCur ? qtdDesbloq(cur.achs) : 0) || merged.platina) merged.resumoConfirmado = 1;
        } else {
          curarFantasmaMapa(merged,
            (toInt(cur.tot) > 0 && toInt(cur.done) >= toInt(cur.tot))
            || (totEnt > 0 && doneEnt >= totEnt));
        }
        definirMapaConq(out, id, merged);
      }
    }
  }
  /* Persiste a cura no steamLocal (ideal): fantasma nao volta no
     proximo boot nem alimenta reconstruirConquistasSync. */
  if (localRef && typeof localRef === 'object') {
    let curouLocal = false;
    for (const [id, ent] of Object.entries(out)) {
      if (ent && ent.resumoConfirmado) continue;
      const loc = lerMapaConq(localRef, id);
      if (loc && Number(loc.tot || 0) > 0
          && Number(loc.done || 0) >= Number(loc.tot || 0) && Number(loc.tot || 0) > ent.tot
          && Array.isArray(ent.achs) && ent.achs.some(a => a && !a[5])) {
        loc.tot = ent.tot;
        loc.done = Math.min(Number(loc.done || 0), ent.done);
        delete loc.platina;
        curouLocal = true;
      }
    }
    if (curouLocal && typeof idbGravarSteam === 'function') {
      try { idbGravarSteam('localData', localRef); } catch {}
    }
  }
  _conqMapaCache = {ver: _conqMapaVer, syncRef, localRef, syncLen, localLen, remLen, mapa: out};
  return out;
}

/* Identidade estavel da conquista (a[8]: api_name Steam ou psn:<trophyId>).
   Overrides manuais vivem em destravadosId/travadosId por identidade, com
   espelho legado por indice em destravados/travados E a identidade tambem
   embutida como chave nao-numerica "id~<identidade>" dentro de
   destravados/travados: o aparelho antigo (-22) repassa esses dois mapas
   crus, mas descarta destravadosId/travadosId (campos desconhecidos pra
   ele) — a copia embutida sobrevive a ida e volta pelo aparelho antigo e
   a leitura aceita os dois formatos (normalizarConqCfg sincroniza). */
function identidadeBrutaConquista(a){
  return (Array.isArray(a) && typeof a[8] === 'string' && a[8].trim()) ? a[8].trim().toLowerCase() : '';
}
/* Chave de marca por identidade: identidade "segura" (<=160, sem espaco
   nem '|', fora do prefixo reservado) fica como sempre foi — marcas
   existentes nao mudam. Identidade com espaco/'|'/longa demais era
   descartada pela normalizacao da cfg e a marca se perdia (ou invertia
   na reordenacao): vira 'enc~<uri>' reversivel, ou 'enc~h~<hash>' se
   longa demais pra caber no teto de 160 da chave. A forma codificada
   sobrevive a normalizarConqCfg e ao aparelho antigo (embutida). */
function hashIdentidadeLonga(s){
  const cyrb = (str, seed) => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };
  return cyrb(s, 0) + cyrb(s, 0x9e3779b9);
}
function codificarIdentidadeMarca(ident){
  const id = String(ident || '').trim().toLowerCase();
  if (!id) return '';
  if (id.length <= 160 && !/[\s|]/.test(id) && !id.startsWith('enc~')) return id;
  /* Minusculas: a normalizacao da cfg baixa a caixa da chave inteira
     (%7C viraria %7c e a marca nao casaria na leitura). */
  const uri = encodeURIComponent(id).toLowerCase();
  return uri.length <= 140 ? 'enc~' + uri : 'enc~h~' + hashIdentidadeLonga(id);
}
function identidadeConquista(a){
  return codificarIdentidadeMarca(identidadeBrutaConquista(a));
}
function chaveIdentidadeEmbutida(ident){
  if (!ident) return '';
  const cod = String(ident).startsWith('enc~') ? String(ident) : codificarIdentidadeMarca(ident);
  return 'id~' + encodeURIComponent(cod);
}
function identidadeDeChaveEmbutida(k){
  if (typeof k !== 'string' || !k.startsWith('id~')) return '';
  try {
    const ident = decodeURIComponent(k.slice(3)).trim().toLowerCase();
    if (!ident || ident.length > 2000) return '';
    /* Payload ja codificado volta como esta; payload cru legado com
       espaco/'|'/longo codifica pra casar com identidadeConquista. */
    return ident.startsWith('enc~') ? ident : codificarIdentidadeMarca(ident);
  } catch { return ''; }
}
/* Marca por identidade aceitando a chave codificada e a crua legada. */
function lerMarcaIdentidade(subId, identCod, identBruta){
  if (!subId) return undefined;
  const v = lerMapaConq(subId, identCod);
  if (v !== undefined) return v;
  return (identBruta && identBruta !== identCod) ? lerMapaConq(subId, identBruta) : undefined;
}
function aplicarOverridesJogo(appId, ent){
  if (!ent || typeof ent !== 'object') return ent;
  const sid = String(appId);
  const dest = conquistasCfg.destravados && lerMapaConq(conquistasCfg.destravados, sid);
  const trav = conquistasCfg.travados && lerMapaConq(conquistasCfg.travados, sid);
  const destId = conquistasCfg.destravadosId && lerMapaConq(conquistasCfg.destravadosId, sid);
  const travId = conquistasCfg.travadosId && lerMapaConq(conquistasCfg.travadosId, sid);
  const tem = m => m && typeof m === 'object' && Object.keys(m).length > 0;
  if (!Array.isArray(ent.achs) || !ent.achs.length) {
    return (tem(dest) || tem(trav) || tem(destId) || tem(travId)) ? {...ent} : ent;
  }
  /* Fantasma curavel na exibicao SO com done>=tot + visivel travado sem
     platina ganha: tot volta pra lista e done pro visivel. Sem alargar
     pra done<tot (49/54 com lista de 5 e resumo legitimo a frente; o
     fantasma meia-curado 23/24 se evita curando na origem, nao aqui). */
  const totEnt = Number(ent.tot || 0);
  const fantasmaCurado = !ent.resumoConfirmado && totEnt > 0 && Number(ent.done || 0) >= totEnt
    && ent.achs.length >= Math.ceil(totEnt * 0.8)
    && ent.achs.some(a => a && !a[5])
    && !ent.achs.some(a => a && a[5] && a[7] === 'platinum');
  const contarUnicosOv = achs => {
    const idsTot = new Set(), idsDone = new Set();
    let totU = 0, doneU = 0;
    for (const a of achs) {
      if (!Array.isArray(a)) continue;
      const ak = (typeof a[8] === 'string' && a[8].trim()) ? a[8].trim().toLowerCase() : '';
      if (ak) {
        if (!idsTot.has(ak)) { idsTot.add(ak); totU++; }
        if (a[5] && !idsDone.has(ak)) { idsDone.add(ak); doneU++; }
      } else {
        totU++;
        if (a[5]) doneU++;
      }
    }
    return {tot: totU, done: doneU};
  };
  if (!tem(dest) && !tem(trav) && !tem(destId) && !tem(travId)) {
    if (fantasmaCurado) {
      const uOv = contarUnicosOv(ent.achs);
      return {...ent, tot: uOv.tot,
        done: uOv.done, platina: 0};
    }
    const tot = Number(ent.tot || 0);
    const uOv = contarUnicosOv(ent.achs);
    if (!ent.resumoConfirmado && tot > 0 && uOv.tot >= tot) {
      const doneVisivel = uOv.done;
      const temPlatDef = ent.achs.some(a => a && a[7] === 'platinum');
      const platina = temPlatDef
        ? (ent.achs.some(a => a && a[5] && a[7] === 'platinum') ? 1 : 0)
        : (ent.achs.every(a => a && a[5]) ? 1 : 0);
      if (Number(ent.done || 0) !== doneVisivel || (ent.platina ? 1 : 0) !== platina) {
        return {...ent, done: doneVisivel, platina};
      }
    }
    return ent;
  }
  const baseDesbloq = ent.achs.filter(a => a && a[5]).length;
  /* Lado com marca por identidade: espelho numerico que nao corresponde
     a identidade do item e resto de antes de uma reordenacao — nao pode
     fixar a marca na conquista errada. Item sem identidade segue pelo
     indice (unico caminho dele). */
  const temIdentidade = (subIdx, subId) => !!(
    (subId && Object.keys(subId).length)
    || (subIdx && Object.keys(subIdx).some(k => identidadeDeChaveEmbutida(k))));
  const destTemIdent = temIdentidade(dest, destId);
  const travTemIdent = temIdentidade(trav, travId);
  /* Marca de indice inequivoca (aparelho antigo marcou depois que ja
     havia marca por identidade): destravado com timestamp que nao e
     espelho de nenhuma marca por identidade; travado quando o lado
     nao reordenou (todo espelho bate na posicao). Sem isto a marca do
     aparelho antigo era ignorada pra sempre. */
  const valoresDestId = new Set();
  if (destId) Object.values(destId).forEach(v => valoresDestId.add(Number(v) || 0));
  if (dest) Object.entries(dest).forEach(([k, v]) => {
    if (identidadeDeChaveEmbutida(k)) valoresDestId.add(Number(v) || 0);
  });
  const valoresTravId = new Set();
  if (travId) Object.values(travId).forEach(v => valoresTravId.add(Number(v) || 0));
  if (trav) Object.entries(trav).forEach(([k, v]) => {
    if (identidadeDeChaveEmbutida(k)) valoresTravId.add(Number(v) || 0);
  });
  const ladoReordenou = (subIdx, subId) => {
    if (!subId || !Object.keys(subId).length) return false;
    return ent.achs.some((a, idx) => {
      const ident = identidadeConquista(a);
      return ident && lerMarcaIdentidade(subId, ident, identidadeBrutaConquista(a))
        && !(subIdx && lerMapaConq(subIdx, String(idx)));
    });
  };
  const destReordenou = ladoReordenou(dest, destId);
  const travReordenou = ladoReordenou(trav, travId);
  let done = 0, ult = 0, travadasManuais = 0;
  const identidadeVista = new Set();
  const achs = ent.achs.map((a, idx) => {
    const k = String(idx);
    const copia = [...a];
    const ident = identidadeConquista(a);
    const identBruta = identidadeBrutaConquista(a);
    /* Identidade duplicada na lista: so a 1a copia recebe a marca por
       identidade (done nao replica). A 2a copia nao e enderecavel por
       identidade, entao segue a regra de item SEM identidade: a marca
       por indice dela vale mesmo se outro item reordenou ou tem marca
       por identidade mais nova. */
    const identNova = ident && !identidadeVista.has(ident);
    if (ident) identidadeVista.add(ident);
    const semIdentidadeEfetiva = !ident || !identNova;
    const chaveEmb = identNova ? chaveIdentidadeEmbutida(ident) : '';
    const chaveEmbLegada = (identNova && identBruta && identBruta !== ident)
      ? 'id~' + encodeURIComponent(identBruta) : '';
    const travPorId = identNova && (lerMarcaIdentidade(travId, ident, identBruta)
      || (trav && (lerMapaConq(trav, chaveEmb)
        || (chaveEmbLegada && lerMapaConq(trav, chaveEmbLegada)))));
    const destPorId = identNova && (lerMarcaIdentidade(destId, ident, identBruta)
      || (dest && (lerMapaConq(dest, chaveEmb)
        || (chaveEmbLegada && lerMapaConq(dest, chaveEmbLegada)))));
    const travIdx = trav && lerMapaConq(trav, k);
    const destIdx = dest && lerMapaConq(dest, k);
    /* Marca de indice antiga (anterior as marcas por identidade) pode
       ser resto pre-reordenacao: so e inequivoca se POSTERIOR a todas
       as marcas por identidade (aparelho antigo marcou depois). Vale
       pros dois lados: travado novo grava timestamp (legado = 1, sem
       recencia conhecida, segue a regra antiga de nao-reordenacao). */
    const destIdxInequivoco = !!(destIdx && identNova
      && !valoresDestId.has(Number(destIdx) || 0)
      && Number(destIdx) > Math.max(0, ...valoresDestId));
    const travIdxInequivoco = !!(travIdx && identNova && (!travReordenou
      || (Number(travIdx) > 1 && destPorId && Number(travIdx) > Number(destPorId))
      || (Number(travIdx) > 1 && !valoresTravId.has(Number(travIdx) || 0)
        && Number(travIdx) > Math.max(0, ...valoresTravId))));
    const destIdTs = Number(destPorId || 0), travIdTs = Number(travPorId || 0);
    if (travPorId && destPorId && destIdTs > 1 && travIdTs > 1 && destIdTs > travIdTs) {
      /* Os dois lados por identidade (sync de aparelhos): recencia
         decide quando os dois tem timestamp; legado travado=1 mantem
         a precedencia antiga do travado. */
      copia[5] = 1;
      copia[6] = Number(copia[6] || destIdTs || 0);
    } else if (travPorId && destIdxInequivoco
        && !(travIdTs > 1 && Number(destIdx) <= travIdTs)) {
      copia[5] = 1;
      copia[6] = Number(copia[6] || destIdx || 0);
    } else if (destPorId && travIdxInequivoco
        && !(destIdTs > 1 && Number(travIdx) > 1 && Number(travIdx) <= destIdTs)) {
      copia[5] = 0;
      copia[6] = 0;
      travadasManuais++;
    } else if (travPorId) {
      copia[5] = 0;
      copia[6] = 0;
      travadasManuais++;
    } else if (destPorId) {
      copia[5] = 1;
      copia[6] = Number(copia[6] || destIdTs || 0);
    } else if (travIdx && (!travTemIdent || semIdentidadeEfetiva || travIdxInequivoco)) {
      copia[5] = 0;
      copia[6] = 0;
      travadasManuais++;
    } else if (destIdx && (!destTemIdent || semIdentidadeEfetiva || destIdxInequivoco || !destReordenou)) {
      copia[5] = 1;
      copia[6] = Number(copia[6] || destIdx || 0);
    }
    if (copia[5]) {
      done++;
      const ts = Number(copia[6] || 0);
      if (ts > ult) ult = ts;
    }
    return copia;
  });
  const totFinal = fantasmaCurado ? achs.length : Math.max(achs.length, Number(ent.tot || 0));
  const doneAnt = Number(ent.done || 0);
  /* Contador fantasma (resumo a frente da lista) so conta desbloqueio de
     item que a lista nao mostra: teto = itens fora da lista. Com lista
     completa o fantasma some (done = visivel) e "travar todas" zera de
     verdade mesmo se o tot ainda estiver inflado. */
  /* Travar todas com lista INCOMPLETA nao zera os nao-visiveis: fantasma
     so some com lista completa. */
  const fantasma = (fantasmaCurado
      || (travadasManuais >= achs.length && achs.length >= totFinal)) ? 0
    : (ent.resumoConfirmado && !travadasManuais
        ? Math.max(0, doneAnt - baseDesbloq)
        : Math.min(Math.max(0, doneAnt - baseDesbloq), Math.max(0, totFinal - achs.length)));
  const doneFinal = Math.max(0, Math.min(totFinal, done + fantasma));
  const temPlatDef = achs.some(a => a && a[7] === 'platinum');
  const platina = (ent.resumoConfirmado && ent.platina && !travadasManuais) ? 1
    : (temPlatDef
      ? (achs.some(a => a && a[5] && a[7] === 'platinum') ? 1 : 0)
      : (achs.length >= totFinal ? (achs.every(a => a && a[5]) ? 1 : 0) : (ent.platina ? 1 : 0)));
  const outOv = {...ent, tot: totFinal, done: doneFinal, platina, ult: ult || Number(ent.ult || 0), achs};
  if (travadasManuais > 0) delete outOv.resumoConfirmado;
  return outOv;
}

/* Migra marcas entre os formatos usando a lista atual (mantem espelhos):
   embutida -> Id e Id -> embutida sempre (nao dependem de posicao);
   indice -> identidade so quando nao ha sinal de reordenacao: se alguma
   marca por identidade nao bate com o espelho numerico na posicao atual
   dela, a lista reordenou desde que o espelho foi gravado e migrar pelo
   indice fixaria a marca na conquista errada — nesse caso o indice fica
   como esta (a identidade continua vencendo na leitura). Idempotente;
   nunca sobrescreve decisao manual existente. */
function migrarOverridesIdentidade(fonte){
  if (!fonte || typeof fonte !== 'object') return false;
  let mudou = false;
  const pares = [['destravados', 'destravadosId'], ['travados', 'travadosId']];
  const garantirSub = (campo, sid) => {
    if (!conquistasCfg[campo] || typeof conquistasCfg[campo] !== 'object') conquistasCfg[campo] = {};
    if (!lerMapaConq(conquistasCfg[campo], sid)) definirMapaConq(conquistasCfg[campo], sid, {});
    return conquistasCfg[campo][sid];
  };
  const sids = new Set();
  for (const campo of ['destravados', 'travados', 'destravadosId', 'travadosId']) {
    const mapa = conquistasCfg[campo];
    if (mapa && typeof mapa === 'object') Object.keys(mapa).forEach(sid => sids.add(sid));
  }
  for (const sid of sids) {
    const ent = lerMapaConq(fonte, sid);
    const lista = (ent && Array.isArray(ent.achs)) ? ent.achs : null;
    /* 1) Formatos por identidade se completam (sem depender da lista). */
    for (const [campoIdx, campoId] of pares) {
      const subIdx = conquistasCfg[campoIdx] && lerMapaConq(conquistasCfg[campoIdx], sid);
      const subId = conquistasCfg[campoId] && lerMapaConq(conquistasCfg[campoId], sid);
      if (subIdx && typeof subIdx === 'object') {
        for (const [chave, val] of Object.entries(subIdx)) {
          const ident = identidadeDeChaveEmbutida(chave);
          if (!ident || (subId && lerMapaConq(subId, ident))) continue;
          definirMapaConq(garantirSub(campoId, sid), ident, Number(val) || 1);
          mudou = true;
        }
      }
      const subIdAtual = conquistasCfg[campoId] && lerMapaConq(conquistasCfg[campoId], sid);
      if (subIdAtual && typeof subIdAtual === 'object') {
        for (const [ident, val] of Object.entries(subIdAtual)) {
          const chave = chaveIdentidadeEmbutida(ident);
          const subIdxAtual = conquistasCfg[campoIdx] && lerMapaConq(conquistasCfg[campoIdx], sid);
          if (subIdxAtual && lerMapaConq(subIdxAtual, chave)) continue;
          definirMapaConq(garantirSub(campoIdx, sid), chave, Number(val) || 1);
          mudou = true;
        }
      }
    }
    if (!lista) continue;
    /* 2) Indice -> identidade, com guarda de reordenacao. */
    const posPorIdent = new Map();
    const contagemIdent = new Map();
    lista.forEach((a, idx) => {
      const ident = identidadeConquista(a);
      if (!ident) return;
      contagemIdent.set(ident, (contagemIdent.get(ident) || 0) + 1);
      if (!posPorIdent.has(ident)) posPorIdent.set(ident, idx);
    });
    /* Reordenacao e por LADO, nao global: um lado reordenado nao bloqueia
       a migracao inequivoca do outro (nem a do proprio lado quando o
       timestamp prova que nao e espelho). */
    for (const [campoIdx, campoId] of pares) {
      const subIdx = conquistasCfg[campoIdx] && lerMapaConq(conquistasCfg[campoIdx], sid);
      const subId = conquistasCfg[campoId] && lerMapaConq(conquistasCfg[campoId], sid);
      if (!subIdx || typeof subIdx !== 'object') continue;
      let reordenouLado = false;
      if (subId && typeof subId === 'object') {
        for (const ident of Object.keys(subId)) {
          const pos = posPorIdent.get(ident)
            ?? posPorIdent.get(codificarIdentidadeMarca(ident));
          if (pos === undefined) continue;
          if (!lerMapaConq(subIdx, String(pos))) reordenouLado = true;
        }
      }
      const valoresId = new Set();
      if (subId) Object.values(subId).forEach(v => valoresId.add(Number(v) || 0));
      Object.entries(subIdx).forEach(([k, v]) => {
        if (identidadeDeChaveEmbutida(k)) valoresId.add(Number(v) || 0);
      });
      for (const [idx, val] of Object.entries(subIdx)) {
        if (!/^\d{1,6}$/.test(idx)) continue;
        const ident = identidadeConquista(lista[Number(idx)]);
        if (!ident) continue;
        /* Copia duplicada nao e enderecavel por identidade: a marca por
           indice dela nao migra (migraria pra 1a copia). */
        if ((contagemIdent.get(ident) || 0) > 1) continue;
        const identBruta = identidadeBrutaConquista(lista[Number(idx)]);
        const destId = conquistasCfg.destravadosId && lerMapaConq(conquistasCfg.destravadosId, sid);
        const travId = conquistasCfg.travadosId && lerMapaConq(conquistasCfg.travadosId, sid);
        if (lerMarcaIdentidade(destId, ident, identBruta)
            || lerMarcaIdentidade(travId, ident, identBruta)) continue;
        const inequivoco = campoIdx === 'destravados'
          ? (!valoresId.has(Number(val) || 0)
            && Number(val) > Math.max(0, ...valoresId))
          : (!reordenouLado
            || (Number(val) > 1 && !valoresId.has(Number(val) || 0)
              && Number(val) > Math.max(0, ...valoresId)));
        if (reordenouLado && !inequivoco) continue;
        definirMapaConq(garantirSub(campoId, sid), ident, Number(val) || 1);
        definirMapaConq(garantirSub(campoIdx, sid), chaveIdentidadeEmbutida(ident), Number(val) || 1);
        mudou = true;
      }
    }
  }
  if (mudou) salvarConqCfg(true);
  return mudou;
}

function conquistasMapa(incluirOcultos = false){
  const raw = conquistasMapaRaw();
  const c = _conqMapaAplicadoCache[incluirOcultos ? 'com' : 'sem'];
  if (c && c.ver === _conqMapaVer && c.raw === raw && c.cfg === conquistasCfg) return c.mapa;
  const ocultos = new Set(conquistasCfg.ocultos || []);
  const out = {};
  for (const [id, ent] of Object.entries(raw)) {
    if (!incluirOcultos && ocultos.has(id)) continue;
    definirMapaConq(out, id, aplicarOverridesJogo(id, ent));
  }
  _conqMapaAplicadoCache[incluirOcultos ? 'com' : 'sem'] = {ver: _conqMapaVer, raw, cfg: conquistasCfg, mapa: out};
  return out;
}

function conquistaDe(appId){
  const sid = String(appId || '');
  if (!sid) return null;
  if ((conquistasCfg.ocultos || []).includes(sid)) return null;
  const raw = lerMapaConq(conquistasMapaRaw(), sid);
  return raw ? aplicarOverridesJogo(sid, raw) : null;
}

function toggleConquistaManual(appId, idx){
  const sid = String(appId);
  const ent = lerMapaConq(conquistasMapa(true), sid);
  if (!ent || !Array.isArray(ent.achs) || !ent.achs[idx]) return;
  const k = String(idx);
  const identCod = identidadeConquista(ent.achs[idx]);
  const identRaw = identidadeBrutaConquista(ent.achs[idx]);
  /* Identidade duplicada na lista: marca por identidade mexeria na
     outra copia (so a 1a recebe). Toggle da copia duplicada e so
     pelo indice. */
  const identDuplicada = identCod
    && ent.achs.filter(a => identidadeConquista(a) === identCod).length > 1;
  const ident = identDuplicada ? '' : identCod;
  const estavaDone = !!ent.achs[idx][5];
  for (const campo of ['destravados', 'travados', 'destravadosId', 'travadosId']) {
    if (!conquistasCfg[campo] || typeof conquistasCfg[campo] !== 'object') conquistasCfg[campo] = {};
    if (!lerMapaConq(conquistasCfg[campo], sid)) definirMapaConq(conquistasCfg[campo], sid, {});
  }
  const agora = Math.floor(Date.now() / 1000);
  const chaveEmb = chaveIdentidadeEmbutida(ident);
  const chaveEmbLegada = (ident && identRaw && identRaw !== ident)
    ? 'id~' + encodeURIComponent(identRaw) : '';
  /* Travado grava timestamp igual destravado (legado = 1): sem isso a
     recencia indice x identidade era assimetrica. */
  if (estavaDone) {
    delete conquistasCfg.destravados[sid][k];
    if (ident) {
      delete conquistasCfg.destravadosId[sid][ident];
      if (identRaw) delete conquistasCfg.destravadosId[sid][identRaw];
      delete conquistasCfg.destravados[sid][chaveEmb];
      if (chaveEmbLegada) delete conquistasCfg.destravados[sid][chaveEmbLegada];
      definirMapaConq(conquistasCfg.travadosId[sid], ident, agora);
      definirMapaConq(conquistasCfg.travados[sid], chaveEmb, agora);
    }
    conquistasCfg.travados[sid][k] = agora;
  } else {
    delete conquistasCfg.travados[sid][k];
    if (ident) {
      delete conquistasCfg.travadosId[sid][ident];
      if (identRaw) delete conquistasCfg.travadosId[sid][identRaw];
      delete conquistasCfg.travados[sid][chaveEmb];
      if (chaveEmbLegada) delete conquistasCfg.travados[sid][chaveEmbLegada];
      definirMapaConq(conquistasCfg.destravadosId[sid], ident, agora);
      definirMapaConq(conquistasCfg.destravados[sid], chaveEmb, agora);
    }
    conquistasCfg.destravados[sid][k] = agora;
  }
  for (const campo of ['destravados', 'travados', 'destravadosId', 'travadosId']) {
    if (!Object.keys(conquistasCfg[campo][sid]).length) delete conquistasCfg[campo][sid];
  }
  salvarConqCfg(true);
  sincronizarPlatinadosConquistas(false);
  feedbackUI('tap');
  renderConquistasDlg();
  render();
  if (document.getElementById('conqDlg')?.open) renderConquistasDlg();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
}

function definirTodasConquistasManual(appId, modo){
  const sid = String(appId);
  const ent = lerMapaConq(conquistasMapaRaw(), sid);
  if (!ent || !Array.isArray(ent.achs)) return;
  for (const campo of ['destravadosId', 'travadosId']) {
    if (!conquistasCfg[campo] || typeof conquistasCfg[campo] !== 'object') conquistasCfg[campo] = {};
  }
  if (modo === 'restaurar') {
    delete conquistasCfg.destravados[sid];
    delete conquistasCfg.travados[sid];
    delete conquistasCfg.destravadosId[sid];
    delete conquistasCfg.travadosId[sid];
  } else if (modo === 'todas') {
    const agora = Math.floor(Date.now() / 1000);
    const mapaD = {}, mapaDId = {};
    ent.achs.forEach((a, idx) => {
      mapaD[String(idx)] = agora;
      const ident = identidadeConquista(a);
      if (ident) {
        definirMapaConq(mapaDId, ident, agora);
        definirMapaConq(mapaD, chaveIdentidadeEmbutida(ident), agora);
      }
    });
    definirMapaConq(conquistasCfg.destravados, sid, mapaD);
    if (Object.keys(mapaDId).length) definirMapaConq(conquistasCfg.destravadosId, sid, mapaDId);
    else delete conquistasCfg.destravadosId[sid];
    delete conquistasCfg.travados[sid];
    delete conquistasCfg.travadosId[sid];
  } else if (modo === 'nenhuma') {
    const agora = Math.floor(Date.now() / 1000);
    const mapaT = {}, mapaTId = {};
    ent.achs.forEach((a, idx) => {
      mapaT[String(idx)] = agora;
      const ident = identidadeConquista(a);
      if (ident) {
        definirMapaConq(mapaTId, ident, agora);
        definirMapaConq(mapaT, chaveIdentidadeEmbutida(ident), agora);
      }
    });
    definirMapaConq(conquistasCfg.travados, sid, mapaT);
    if (Object.keys(mapaTId).length) definirMapaConq(conquistasCfg.travadosId, sid, mapaTId);
    else delete conquistasCfg.travadosId[sid];
    delete conquistasCfg.destravados[sid];
    delete conquistasCfg.destravadosId[sid];
  }
  salvarConqCfg(true);
  const platQtd = sincronizarPlatinadosConquistas(false);
  feedbackUI(modo === 'todas' ? 'concluir' : 'tap');
  renderConquistasDlg();
  render();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
  if (!platQtd) toast(modo === 'todas' ? 'Todas marcadas como desbloqueadas.' : (modo === 'nenhuma' ? 'Todas bloqueadas manualmente.' : 'Estado restaurado da Steam.'));
}

function toggleOcultarJogoSteam(appId){
  const sid = String(appId);
  const lista = [...(conquistasCfg.ocultos || [])];
  const idx = lista.indexOf(sid);
  let ocultou = false;
  if (idx >= 0) lista.splice(idx, 1);
  else { lista.push(sid); ocultou = true; }
  conquistasCfg.ocultos = lista;
  salvarConqCfg(true);
  feedbackUI('tap');
  render();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
  toast(ocultou ? 'Jogo ocultado das conquistas.' : 'Jogo restaurado na aba Conquistas.');
}

async function removerJogoSteam(appId){
  const sid = String(appId);
  const ent = lerMapaConq(conquistasMapa(true), sid);
  const nome = ent?.n || `App ${sid}`;
  if (!confirm(`Remover “${nome}” da lista de conquistas? (Você pode adicionar de novo buscando pelo nome/AppID na Steam ou recarregando os troféus PSN.)`)) return;
  if (steamLocal && lerMapaConq(steamLocal, sid)) {
    delete steamLocal[sid];
    await idbGravarSteam('localData', steamLocal);
  }
  if (conquistasSync && lerMapaConq(conquistasSync, sid)) {
    delete conquistasSync[sid];
    gravarJSON(CONQUISTAS_KEY, conquistasSync);
  }
  conquistasCfg.ocultos = (conquistasCfg.ocultos || []).filter(x => x !== sid);
  if (!conquistasCfg.removidos) conquistasCfg.removidos = {};
  definirMapaConq(conquistasCfg.removidos, sid, Math.floor(Date.now() / 1000));
  delete conquistasCfg.destravados[sid];
  delete conquistasCfg.travados[sid];
  if (conquistasCfg.destravadosId) delete conquistasCfg.destravadosId[sid];
  if (conquistasCfg.travadosId) delete conquistasCfg.travadosId[sid];
  if (conquistasCfg.banners) delete conquistasCfg.banners[sid];
  salvarConqCfg(true);
  invalidarCacheConquistas();
  /* Remover a entrada pode derrubar o Platinado automatico do jogo
     vinculado: despromove na hora, nao no proximo sync. */
  sincronizarPlatinadosConquistas(true);
  const conqDlg = document.getElementById('conqDlg');
  if (conqDlg?.open && conqDlgUI.appId === sid) fecharDialogo(conqDlg);
  render();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
  toast(`“${nome}” removido das conquistas.`);
}

function byteSizeUTF8(str){
  try { return new TextEncoder().encode(str).length; }
  catch { return str.length * 2; }
}

function reconstruirConquistasSync(dispararSync = true){
  const fonte = conquistasMapaRaw();
  if (!fonte || !Object.keys(fonte).length) return;
  migrarOverridesIdentidade(fonte);
  const antesStr = JSON.stringify(conquistasSync || {});
  const linkedIds = new Set(ITEMS.filter(i => i.c === 'jogo').flatMap(idsConquistaDe));
  const ovIds = new Set([
    ...Object.keys(conquistasCfg.destravados || {}),
    ...Object.keys(conquistasCfg.travados || {}),
    ...Object.keys(conquistasCfg.destravadosId || {}),
    ...Object.keys(conquistasCfg.travadosId || {})
  ]);
  const resumoDe = ent => {
    const o = {
      n: String(ent.n || ''),
      tot: Number(ent.tot || 0),
      done: Number(ent.done || 0),
      ult: Number(ent.ult || 0)
    };
    if (ent.online) o.online = 1;
    if (ent.psn) o.psn = 1;
    if (ent.platina) o.platina = 1;
    if (ent.plat) o.plat = String(ent.plat);
    if (ent.svc) o.svc = String(ent.svc);
    if (ent.img) o.img = String(ent.img);
    return o;
  };
  const novo = {};
  let usedBytes = 2;
  // As conquistas dividem o documento do Firestore (limite de 1 MiB) com o
  // resto dos dados. Em vez de um teto fixo, usa o espaço que sobra de verdade:
  // estima o tamanho dos outros dados sincronizados e fica com o restante,
  // mantendo uma margem folgada pro limite do documento.
  let restoBytes = 0;
  try {
    for (const k of (typeof SYNC_KEYS_LIST !== 'undefined' ? SYNC_KEYS_LIST : [])) {
      if (k === CONQUISTAS_KEY) continue;
      restoBytes += byteSizeUTF8(lerRawLocal(k) || '');
    }
    restoBytes += byteSizeUTF8(lerRawLocal('hub-sync-carimbos-v1') || '');
  } catch {}
  const separadas = (() => { try { return localStorage.getItem('hub-conq-separadas-v1') === '1'; } catch { return false; } })();
  const orcamento = Math.max(180000, Math.min(820000, 880000 - restoBytes));
  // Separadas em documentos próprios (um por jogo): nenhum teto compartilhado.
  const tetoBytes = separadas ? Infinity : Math.max(CONQ_SYNC_MAX_BYTES, orcamento);
  // Ícones da Steam sincronizam só pelo nome do arquivo; a URL completa é
  // remontada na exibição (urlIconeSteam). Isso encolhe bastante cada lista.
  const compactarAchs = (id, achs) => {
    if (ehJogoPsn(id)) return achs;
    const arqIcone = v => {
      const s = String(v || '');
      const m = /\/apps\/\d+\/([^/?#]+)$/.exec(s);
      return m ? m[1] : s;
    };
    return achs.map(a => {
      if (!Array.isArray(a)) return a;
      const copia = [...a];
      copia[2] = arqIcone(copia[2]);
      copia[3] = arqIcone(copia[3]);
      if (copia[3] && copia[3] === copia[2]) copia[3] = '';
      return copia;
    });
  };
  const idsOrdenados = Object.keys(fonte).sort((a, b) => {
    const la = linkedIds.has(a) ? 2 : ((fonte[a]?.online || fonte[a]?.psn || ovIds.has(a)) ? 1 : 0);
    const lb = linkedIds.has(b) ? 2 : ((fonte[b]?.online || fonte[b]?.psn || ovIds.has(b)) ? 1 : 0);
    if (la !== lb) return lb - la;
    // Dentro da mesma prioridade, jogos em andamento (com progresso, sem
    // terminar) vêm primeiro: são os que você abre no celular pra acompanhar.
    const andamento = e => (Number(e?.done || 0) > 0 && Number(e?.done || 0) < Number(e?.tot || 0)) ? 2
      : (Number(e?.done || 0) > 0 ? 1 : 0);
    const aa = andamento(fonte[a]), ab = andamento(fonte[b]);
    if (aa !== ab) return ab - aa;
    return (fonte[b]?.ult || 0) - (fonte[a]?.ult || 0) || cmpOrd(fonte[a]?.n || a, fonte[b]?.n || b);
  });
  for (const id of idsOrdenados) {
    const ent = fonte[id];
    if (!ent || !ent.tot) continue;
    const ehLinked = linkedIds.has(id) || !!ent.online || !!ent.psn || ovIds.has(id);
    const resumo = resumoDe(ent);
    const full = ((separadas || ehLinked) && Array.isArray(ent.achs) && ent.achs.length)
      ? {...resumo, achsStr: JSON.stringify(compactarAchs(id, ent.achs))}
      : resumo;
    const chunkFull = byteSizeUTF8(JSON.stringify(id) + ':' + JSON.stringify(full) + ',');
    if (usedBytes + chunkFull <= tetoBytes) {
      definirMapaConq(novo, id, full);
      usedBytes += chunkFull;
    } else {
      const chunkRes = byteSizeUTF8(JSON.stringify(id) + ':' + JSON.stringify(resumo) + ',');
      if (usedBytes + chunkRes <= tetoBytes + 20000) {
        definirMapaConq(novo, id, resumo);
        usedBytes += chunkRes;
      }
    }
  }
  // Acumulativo: o que já estava sincronizado nunca some daqui — jogo que
  // não veio na fonte (pasta vazia, aparelho sem Steam) continua existindo,
  // e lista/progresso só crescem. Só sai quem o Pedro removeu manualmente.
  const removidos = conquistasCfg.removidos || {};
  for (const [id, entAntes] of Object.entries(conquistasSync || {})) {
    if (lerMapaConq(removidos, id)) { delete novo[id]; continue; }
    const atualNovo = lerMapaConq(novo, id);
    definirMapaConq(novo, id, atualNovo && typeof mesclarEntradaConquista === 'function'
      ? mesclarEntradaConquistaCurada(atualNovo, entAntes,
          lerMapaConq(fonte, id)?.achs)
      : (atualNovo || entAntes));
  }
  for (const id of Object.keys(removidos)) delete novo[id];
  const depoisStr = JSON.stringify(novo);
  if (antesStr !== depoisStr) {
    conquistasSync = novo;
    invalidarCacheConquistas();
    gravarJSON(CONQUISTAS_KEY, conquistasSync);
    if (dispararSync) agendarEnvio();
  }
}

function atualizarStatusSteamUI(){
  const el = document.getElementById('steam-status');
  const btnCon = document.getElementById('steam-conectar');
  const btnSync = document.getElementById('steam-sync-btn');
  const btnDesc = document.getElementById('steam-desconectar');
  const qtd = Object.keys(conquistasMapa()).length;
  const temApi = 'showDirectoryPicker' in window;
  if (btnCon) btnCon.disabled = false;
  if (btnSync) btnSync.hidden = !steamDirHandle || !temApi;
  if (btnDesc) btnDesc.hidden = !steamDirHandle;
  if (btnCon) {
    btnCon.textContent = !temApi ? 'Importar pasta Steam'
      : (steamPermEstado === 'prompt' ? 'Reautorizar pasta Steam'
        : (steamDirHandle ? 'Trocar pasta Steam' : 'Conectar pasta Steam'));
  }
  if (!el) return;
  if (steamScanInfo.lendo) {
    el.textContent = 'Lendo conquistas da pasta Steam…';
  } else if (steamScanInfo.erro) {
    el.textContent = steamScanInfo.erro;
  } else if (steamPermEstado === 'prompt') {
    el.textContent = `Pasta salva, aguardando sua autorização rápida (${qtd} jogos em cache).`;
  } else if (steamScanInfo.ultimoEm) {
    const hora = new Date(steamScanInfo.ultimoEm).toLocaleTimeString('pt-BR', {timeStyle:'short'});
    el.textContent = `${steamScanInfo.jogos} jogos lidos da Steam · atualizado às ${hora}`;
  } else if (qtd) {
    el.textContent = `${qtd} jogos sincronizados na biblioteca.`;
  } else if (!temApi) {
    el.textContent = 'Clique abaixo para importar D:\\Steam\\appcache\\stats (ou ative brave://flags/#file-system-access-api para F5 automático).';
  } else {
    el.textContent = 'Nenhuma pasta conectada.';
  }
}

async function processarArquivosSteam(arquivos, silencioso = false){
  if (steamScanInfo.lendo) return;
  const lista = [...(arquivos || [])];
  if (!lista.length) return;
  steamScanInfo = {lendo: true, ultimoEm: steamScanInfo.ultimoEm, jogos: steamScanInfo.jogos, erro: ''};
  atualizarStatusSteamUI();
  atualizarStatusPsnUI();
  try {
    const schemas = new Map();
    const users = new Map();
    for (const file of lista) {
      const nomeArq = file.name || '';
      let m = /^UserGameStatsSchema_(\d+)\.bin$/i.exec(nomeArq);
      if (m) {
        schemas.set(m[1], file);
        continue;
      }
      m = /^UserGameStats_(\d+)_(\d+)\.bin$/i.exec(nomeArq);
      if (m) {
        const appId = m[2];
        const prev = users.get(appId);
        if (!prev || file.lastModified > prev.lastModified) users.set(appId, file);
      }
    }
    if (!schemas.size) {
      steamScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: 'Nenhum arquivo UserGameStatsSchema_*.bin encontrado nessa pasta. Selecione D:\\Steam\\appcache\\stats.'};
      atualizarStatusSteamUI();
  atualizarStatusPsnUI();
      if (!silencioso) toast('Selecione a pasta appcache\\stats da Steam.');
      return;
    }
    const anterior = conquistasMapaRaw();
    const lidos = {};
    const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
    for (const [appId, sFile] of schemas.entries()) {
      if (lerMapaConq(removidos, appId)) continue;
      try {
        const sObj = parseBVDF(await sFile.arrayBuffer());
        const rootS = sObj[appId] || Object.values(sObj)[0];
        const statsDef = rootS && rootS.stats;
        if (!statsDef || typeof statsDef !== 'object') continue;
        let cache = null;
        const uFile = users.get(appId);
        if (uFile) {
          const uObj = parseBVDF(await uFile.arrayBuffer());
          cache = uObj.cache || uObj.UserGameStats || uObj;
        }
        const prevEnt = anterior[appId];
        const prevAchs = (prevEnt && Array.isArray(prevEnt.achs)) ? prevEnt.achs : [];
        /* Filas consumidas em ordem: identidade/nome duplicado casa
           copia a copia, nao replica o desbloqueio da ultima copia. */
        const prevByApi = new Map();
        const prevByNome = new Map();
        const enfileirarPrev = (mapa, chave, a) => {
          if (!mapa.has(chave)) mapa.set(chave, []);
          mapa.get(chave).push(a);
        };
        prevAchs.forEach(a => {
          if (a && typeof a[8] === 'string' && a[8].trim()) enfileirarPrev(prevByApi, a[8].trim().toLowerCase(), a);
          if (a && a[0]) enfileirarPrev(prevByNome, String(a[0]).toLowerCase(), a);
        });
        const prevUsados = new Set();
        const pegarPrev = (mapa, chave, seguro) => {
          const fila = chave ? mapa.get(chave) : null;
          if (!fila) return null;
          const idx = fila.findIndex(cand => !prevUsados.has(cand)
            && (!seguro || seguro(cand)));
          if (idx < 0) return null;
          const a = fila.splice(idx, 1)[0];
          prevUsados.add(a);
          return a;
        };
        const idsPrevImport = new Set(prevAchs.map(a => identidadeBrutaConquista(a)).filter(Boolean));
        const idsNovaImport = new Set();
        for (const stDef0 of Object.values(statsDef)) {
          if (stDef0 && typeof stDef0 === 'object' && (stDef0.type === 'ACHIEVEMENTS' || stDef0.type === 4) && stDef0.bits && typeof stDef0.bits === 'object') {
            for (const bitObj of Object.values(stDef0.bits)) {
              const api = bitObj && typeof bitObj.name === 'string' ? bitObj.name.trim().toLowerCase() : '';
              if (api) idsNovaImport.add(api);
            }
          }
        }
        const achs = [];
        let done = 0, ult = 0;
        let totalBits = 0;
        for (const stDef0 of Object.values(statsDef)) {
          if (stDef0 && typeof stDef0 === 'object' && (stDef0.type === 'ACHIEVEMENTS' || stDef0.type === 4) && stDef0.bits && typeof stDef0.bits === 'object') {
            totalBits += Object.values(stDef0.bits).filter(b => b && typeof b === 'object').length;
          }
        }
        for (const [sk, stDef] of Object.entries(statsDef)) {
          if (!stDef || typeof stDef !== 'object') continue;
          if ((stDef.type === 'ACHIEVEMENTS' || stDef.type === 4) && stDef.bits && typeof stDef.bits === 'object') {
            const uSt = cache && typeof cache[sk] === 'object' ? cache[sk] : null;
            const mask = (uSt && uSt.data != null) ? (Number(uSt.data) >>> 0) : 0;
            const times = (uSt && uSt.AchievementTimes && typeof uSt.AchievementTimes === 'object') ? uSt.AchievementTimes : null;
            const bKeys = Object.keys(stDef.bits).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
            for (const bk of bKeys) {
              const bitObj = stDef.bits[bk];
              if (!bitObj || typeof bitObj !== 'object') continue;
              const bit = parseInt(bk, 10);
              const temTime = !!(times && Object.prototype.hasOwnProperty.call(times, bk));
              let ts = temTime ? Number(times[bk] || 0) : 0;
              let earned = (bit >= 0 && bit < 32 && ((mask >>> bit) & 1) === 1) || temTime;
              const disp = bitObj.display && typeof bitObj.display === 'object' ? bitObj.display : {};
              const apiName = typeof bitObj.name === 'string' ? bitObj.name.trim() : '';
              const nome = extrairTextoSteam(disp.name) || apiName || `Conquista ${bit}`;
              const desc = extrairTextoSteam(disp.desc);
              const icon = typeof disp.icon === 'string' ? disp.icon.trim() : '';
              const iconGray = typeof disp.icon_gray === 'string' ? disp.icon_gray.trim() : '';
              const hidden = Number(disp.hidden || 0) ? 1 : 0;
              const antIdx = achs.length;
              const apiNovo = apiName ? apiName.toLowerCase() : '';
              const seguroImport = cand => transferenciaImportSegura(cand, apiNovo, idsPrevImport, idsNovaImport);
              const antPos = (prevAchs[antIdx] && !prevUsados.has(prevAchs[antIdx])
                && String(prevAchs[antIdx][0] || '').toLowerCase() === nome.toLowerCase()
                && seguroImport(prevAchs[antIdx]))
                ? prevAchs[antIdx] : null;
              const ant = pegarPrev(prevByApi, apiNovo)
                || (antPos ? (prevUsados.add(antPos), antPos) : null)
                || pegarPrev(prevByNome, nome.toLowerCase(), seguroImport)
                || (prevAchs.length === totalBits && prevAchs[antIdx] && !prevUsados.has(prevAchs[antIdx])
                  && seguroImport(prevAchs[antIdx])
                  ? (prevUsados.add(prevAchs[antIdx]), prevAchs[antIdx]) : null);
              if (!earned && ant && ant[5]) {
                earned = true;
                ts = Number(ant[6] || 0);
              } else if (earned && !ts && ant && ant[6]) {
                ts = Number(ant[6] || 0);
              }
              if (earned) {
                done++;
                if (ts > ult) ult = ts;
              }
              const row = [nome, desc, icon, iconGray, hidden, earned ? 1 : 0, ts];
              if (apiName) { row.push('', apiName); }
              achs.push(row);
            }
          }
        }
        if (achs.length) {
          lidos[appId] = {
            n: String(rootS.gamename || prevEnt?.n || `App ${appId}`),
            tot: achs.length,
            done,
            ult: Math.max(ult, Number(prevEnt?.ult || 0)) || Math.floor((uFile ? uFile.lastModified : sFile.lastModified) / 1000),
            achs
          };
        }
      } catch {}
    }
    if (!steamLocal || typeof steamLocal !== 'object') steamLocal = {};
    for (const [appId, entLida] of Object.entries(lidos)) {
      const baseExist = lerMapaConq(steamLocal, appId) || (typeof conquistasSync !== 'undefined' ? lerMapaConq(conquistasSync, appId) : null);
      if (baseExist && typeof mesclarEntradaConquista === 'function') {
        const baseAchs = Array.isArray(baseExist.achs) ? baseExist.achs
          : (typeof decodificarAchs === 'function' ? decodificarAchs(baseExist) : null);
        const alinhada = alinharListaImportada(baseAchs || [], entLida.achs);
        const a = {...baseExist, achsStr: Array.isArray(baseExist.achs) ? JSON.stringify(baseExist.achs) : baseExist.achsStr};
        const b = {...entLida, achs: alinhada, achsStr: JSON.stringify(alinhada),
          ult: alinhada !== entLida.achs ? Math.floor(Date.now() / 1000) : entLida.ult};
        const merged = mesclarEntradaConquistaCurada(a, b);
        const achsF = typeof decodificarAchs === 'function' ? decodificarAchs(merged) : null;
        /* Guarda acumulativa: mescla que perderia desbloqueio nao
           sobrescreve a entrada salva (fica a anterior). */
        if (achsF && achsF.length && baseAchs && baseAchs.length
            && !desbloqueiosPreservadosImport(baseAchs, achsF)) {
          continue;
        }
        if (achsF && achsF.length) {
          steamLocal[appId] = {...merged, achs: achsF};
          delete steamLocal[appId].achsStr;
        } else if (lerMapaConq(steamLocal, appId)) {
          steamLocal[appId] = merged;
          delete steamLocal[appId].achsStr;
        }
      } else {
        steamLocal[appId] = entLida;
      }
    }
    invalidarCacheConquistas();
    await idbGravarSteam('localData', steamLocal);
    reconstruirConquistasSync(true);
    const platQtd = sincronizarPlatinadosConquistas(silencioso);
    if ('showDirectoryPicker' in window && steamDirHandle) steamPermEstado = 'granted';
    steamScanInfo = {lendo: false, ultimoEm: Date.now(), jogos: Object.keys(steamLocal).length, erro: ''};
    atualizarStatusSteamUI();
    atualizarStatusPsnUI();
    render();
    if (!silencioso && !platQtd) toast(`${Object.keys(steamLocal).length} jogos com conquistas carregados.`);
  } catch (err) {
    steamScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: 'Não foi possível ler a pasta Steam agora.'};
    atualizarStatusSteamUI();
  atualizarStatusPsnUI();
    if (!silencioso) toast('Erro ao ler a pasta Steam.');
  }
}

async function escanearPastaSteam(dirHandle, silencioso = false){
  if (!dirHandle || steamScanInfo.lendo) return;
  try {
    const arquivos = [];
    for await (const ent of dirHandle.values()) {
      if (ent.kind !== 'file') continue;
      if (/^UserGameStats(?:Schema_\d+|_\d+_\d+)\.bin$/i.test(ent.name)) {
        arquivos.push(await ent.getFile());
      }
    }
    await processarArquivosSteam(arquivos, silencioso);
  } catch (err) {
    steamScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: 'Não foi possível acessar a pasta Steam agora.'};
    atualizarStatusSteamUI();
  atualizarStatusPsnUI();
    if (!silencioso) toast('Erro ao acessar a pasta Steam.');
  }
}

async function conectarPastaSteam(){
  if (!('showDirectoryPicker' in window)) {
    const inp = document.getElementById('steam-dir-input');
    if (inp) inp.click();
    return;
  }
  try {
    if (steamDirHandle && steamPermEstado === 'prompt') {
      const p = await steamDirHandle.requestPermission({mode: 'read'});
      if (p === 'granted') {
        steamPermEstado = 'granted';
        await escanearPastaSteam(steamDirHandle, false);
        return;
      }
    }
    const handle = await window.showDirectoryPicker({id: 'hub-steam-stats', mode: 'read'});
    steamDirHandle = handle;
    steamPermEstado = 'granted';
    await idbGravarSteam('dirHandle', handle);
    await escanearPastaSteam(handle, false);
  } catch (err) {
    if (err && err.name !== 'AbortError') toast('Permissão da pasta cancelada ou recusada.');
  }
}

async function esquecerPastaSteam(){
  steamDirHandle = null;
  steamPermEstado = 'none';
  const preservado = {};
  for (const [id, ent] of Object.entries(steamLocal || {})) {
    if (ehJogoPsn(id) || ent?.online || ent?.psn) preservado[id] = ent;
  }
  steamLocal = preservado;
  invalidarCacheConquistas();
  steamScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: ''};
  await idbApagarSteam('dirHandle');
  if (Object.keys(preservado).length) await idbGravarSteam('localData', steamLocal);
  else await idbApagarSteam('localData');
  atualizarStatusSteamUI();
  atualizarStatusPsnUI();
  render();
  toast('Pasta Steam desconectada.');
}

function ehJogoPsn(id){ return String(id || '').startsWith('psn:'); }
function idPsnLimpo(id){ return String(id || '').replace(/^psn:/, ''); }

function urlIconeSteam(appId, arq, mirror = 0){
  if (!arq) return '';
  const s = String(arq);
  if (/^https?:\/\//i.test(s)) return mirror ? '' : s;
  return mirror
    ? `https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/${encodeURIComponent(appId)}/${encodeURIComponent(s)}`
    : `https://shared.fastly.steamstatic.com/community_assets/images/apps/${encodeURIComponent(appId)}/${encodeURIComponent(s)}`;
}

function fmtDataUnix(ts){
  if (!ts || ts <= 0) return '';
  const d = new Date(ts * 1000);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit', year:'numeric'});
}

function urlsCapaSteam(appId, jogo){
  const sid = String(appId || '');
  if (ehJogoPsn(sid)) {
    const ent = lerMapaConq(conquistasMapaRaw(), sid);
    return [...new Set([jogo ? capaDe(jogo) : '', ent?.img || ''].filter(Boolean))];
  }
  const enc = encodeURIComponent(sid);
  const raw = [
    jogo ? capaDe(jogo) : '',
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${enc}/library_600x900.jpg`,
    `https://cdn.akamai.steamstatic.com/steam/apps/${enc}/library_600x900.jpg`,
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${enc}/header.jpg`
  ];
  return [...new Set(raw.filter(Boolean))];
}
const STEAM_HEADERS_KEY = 'hub-steam-headers-v1';
const rawSteamHeadersInit = lerJSON(STEAM_HEADERS_KEY, {});
const steamHeaderCache = (rawSteamHeadersInit && typeof rawSteamHeadersInit === 'object' && !Array.isArray(rawSteamHeadersInit)) ? rawSteamHeadersInit : {};
const steamHeaderTentados = new Set();
const steamHeaderEmVoo = new Set();
const steamHeaderFila = [];
let steamHeaderAtivos = 0;

function salvarSteamHeaderCache(){
  gravarRawLocal(STEAM_HEADERS_KEY, JSON.stringify(steamHeaderCache));
}

function steamAppIdDe(appId, jogo){
  const sid = String(appId || '');
  if (sid && !ehJogoPsn(sid) && /^\d+$/.test(sid)) return sid;
  const j = jogo || (sid ? jogoPorSteamId(sid) : null);
  if (!j) return '';
  return idsConquistaDe(j).find(id => !ehJogoPsn(id) && /^\d+$/.test(id)) || '';
}

function urlsBannerSteam(appId, jogo){
  const sid = String(appId || '');
  const steamSid = steamAppIdDe(sid, jogo);
  const manual = (conquistasCfg?.banners && (lerMapaConq(conquistasCfg.banners, sid) || (steamSid && lerMapaConq(conquistasCfg.banners, steamSid)))) || '';
  if (ehJogoPsn(sid)) {
    const ent = lerMapaConq(conquistasMapaRaw(), sid);
    if (steamSid) {
      const encS = encodeURIComponent(steamSid);
      return [...new Set([
        manual,
        steamHeaderCache[steamSid] || '',
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${encS}/header.jpg`,
        `https://cdn.akamai.steamstatic.com/steam/apps/${encS}/header.jpg`,
        ent?.img || '',
        jogo ? capaDe(jogo) : ''
      ].filter(Boolean))];
    }
    return [...new Set([manual, ent?.img || '', jogo ? capaDe(jogo) : ''].filter(Boolean))];
  }
  const enc = encodeURIComponent(sid);
  const raw = [
    manual,
    steamHeaderCache[sid] || '',
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${enc}/header.jpg`,
    `https://cdn.akamai.steamstatic.com/steam/apps/${enc}/header.jpg`,
    jogo ? capaDe(jogo) : '',
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${enc}/library_600x900.jpg`
  ];
  return [...new Set(raw.filter(Boolean))];
}

function aplicarHeaderSteamNoDOM(appId, headerUrl){
  const sid = String(appId || '');
  if (!sid || !headerUrl) return;
  document.querySelectorAll('.conq-row').forEach(row => {
    if (row.dataset.conqId !== sid && row.dataset.steamBanner !== sid) return;
    const cover = row.querySelector('.conq-row-cover');
    if (!cover) return;
    cover.classList.add('has-img');
    const ini = cover.querySelector('.ini');
    let bg = cover.querySelector('.bg');
    let fg = cover.querySelector('.fg');
    if (!bg) {
      bg = document.createElement('img');
      bg.className = 'bg';
      bg.alt = '';
      bg.setAttribute('aria-hidden', 'true');
      bg.loading = 'lazy';
      bg.referrerPolicy = 'no-referrer';
      bg.onerror = function(){ this.style.visibility = 'hidden'; };
      cover.insertBefore(bg, ini || fg || null);
    }
    if (!fg) {
      fg = document.createElement('img');
      fg.className = 'fg';
      fg.alt = '';
      fg.loading = 'lazy';
      fg.referrerPolicy = 'no-referrer';
      fg.dataset.steamApp = sid;
      fg.dataset.fbs = '';
      fg.onerror = function(){ imgSteamErro(this); };
      cover.insertBefore(fg, ini || null);
    } else {
      fg.dataset.steamApp = sid;
      const restoFbs = (fg.dataset.fbs || '').split('|').filter(u => u && !/\/header\.jpg(?:\?|$)/i.test(u));
      fg.dataset.fbs = restoFbs.join('|');
    }
    bg.style.visibility = '';
    bg.src = headerUrl;
    fg.classList.add('is-wide');
    fg.src = headerUrl;
  });
}

function processarFilaHeaderSteam(){
  while (steamHeaderAtivos < 3 && steamHeaderFila.length) {
    const sid = steamHeaderFila.shift();
    if (!sid || steamHeaderCache[sid] || steamHeaderTentados.has(sid) || steamHeaderEmVoo.has(sid)) continue;
    steamHeaderEmVoo.add(sid);
    steamHeaderAtivos++;
    (async () => {
      try {
        const apiUrl = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(sid)}&filters=basic`;
        const txt = await fetchSteamViaProxy(apiUrl);
        const dados = JSON.parse(txt);
        const headerUrl = dados?.[sid]?.success ? String(dados[sid]?.data?.header_image || '').trim() : '';
        if (/^https:\/\//i.test(headerUrl)) {
          steamHeaderCache[sid] = headerUrl;
          salvarSteamHeaderCache();
          aplicarHeaderSteamNoDOM(sid, headerUrl);
        }
      } catch {}
      finally {
        steamHeaderTentados.add(sid);
        steamHeaderEmVoo.delete(sid);
        steamHeaderAtivos = Math.max(0, steamHeaderAtivos - 1);
        processarFilaHeaderSteam();
      }
    })();
  }
}

function agendarHeaderSteamAPI(appId){
  const sid = String(appId || '').trim();
  if (!/^\d+$/.test(sid)) return;
  if (steamHeaderCache[sid] || steamHeaderTentados.has(sid) || steamHeaderEmVoo.has(sid)) return;
  if (!steamHeaderFila.includes(sid)) steamHeaderFila.push(sid);
  processarFilaHeaderSteam();
}

function imgSteamErro(img){
  const appId = img?.dataset?.steamApp || '';
  if (appId && steamHeaderCache[appId]) {
    const srcAtual = img.getAttribute('src') || img.src || '';
    if (srcAtual === steamHeaderCache[appId]) {
      delete steamHeaderCache[appId];
      salvarSteamHeaderCache();
    }
  }
  const list = (img?.dataset?.fbs || '').split('|').filter(Boolean);
  if (appId && img.classList.contains('fg') && !list.some(u => /\/header\.jpg(?:\?|$)/i.test(u))) {
    agendarHeaderSteamAPI(appId);
  }
  if (list.length) {
    const next = list.shift();
    img.dataset.fbs = list.join('|');
    img.classList.toggle('is-wide', /\/header\.jpg(?:\?|$)/i.test(next));
    img.src = next;
    const bg = img.classList.contains('fg') ? img.parentElement?.querySelector('.bg') : null;
    if (bg) { bg.style.visibility = ''; bg.src = next; }
  } else if (img) {
    if (img.classList.contains('fg')) {
      img.parentElement?.querySelector('.bg')?.remove();
      img.closest('.cover,.conq-row-cover')?.classList.remove('has-img');
    }
    img.remove();
  }
}

async function fetchSteamViaProxy(targetUrl){
  const rotas = [
    `https://proxy.cors.dev/${targetUrl}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`
  ];
  let ultimoErro = 'Sem resposta da Steam.';
  for (const url of rotas) {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch(url, {method: 'GET', mode: 'cors', cache: 'no-store', credentials: 'omit', signal: ctrl.signal});
      clearTimeout(tid);
      if (r.ok) {
        const txt = await r.text();
        if (txt && txt.trim()) return txt;
      } else {
        ultimoErro = `HTTP ${r.status}`;
      }
    } catch (err) {
      clearTimeout(tid);
      ultimoErro = err?.name === 'AbortError' ? 'Tempo esgotado' : (err?.message || 'Falha de rede');
    }
  }
  throw new Error(ultimoErro);
}

async function pesquisarJogosSteamOnline(termo){
  const q = String(termo || '').trim();
  if (!q) return [];
  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=brazilian&cc=BR`;
  const txt = await fetchSteamViaProxy(url);
  const data = JSON.parse(txt);
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.slice(0, 12).map(x => ({
    id: String(x.id || ''),
    name: String(x.name || ''),
    img: String(x.tiny_image || '')
  })).filter(x => x.id && x.name);
}

function extrairConquistasDeHTMLSteam(html, appId, nomeFallback = ''){
  const m = new RegExp('<sc' + 'ript[^>]*id=["\']valve-ssr-data["\'][^>]*>([\\s\\S]*?)</sc' + 'ript>', 'i').exec(html || '');
  if (!m) return {nome: nomeFallback || `App ${appId}`, achs: []};
  let ssr;
  try { ssr = JSON.parse(m[1]); } catch { return {nome: nomeFallback || `App ${appId}`, achs: []}; }
  let qd;
  try {
    qd = typeof ssr?.renderContext?.queryData === 'string'
      ? JSON.parse(ssr.renderContext.queryData)
      : ssr?.renderContext?.queryData;
  } catch { qd = null; }
  const queries = Array.isArray(qd?.queries) ? qd.queries : [];
  let nome = String(nomeFallback || '').trim();
  const infoQ = queries.find(q => Array.isArray(q.queryKey) && q.queryKey.includes('default_info'));
  if (infoQ?.state?.data?.name) nome = String(infoQ.state.data.name).trim();
  else if (Array.isArray(ssr?.loaderData)) {
    for (const ld of ssr.loaderData) {
      if (typeof ld === 'string' && ld.includes('appName')) {
        try {
          const obj = JSON.parse(ld);
          if (obj?.appName) { nome = String(obj.appName).trim(); break; }
        } catch {}
      }
    }
  }
  const scQ = queries.find(q => Array.isArray(q.queryKey) && q.queryKey.includes('schema_v2'));
  const groups = Array.isArray(scQ?.state?.data?.groups) ? scQ.state.data.groups : [];
  const achs = [];
  for (const g of groups) {
    if (!g || g.archived || !Array.isArray(g.achievements)) continue;
    for (const a of g.achievements) {
      if (!a || a.archived) continue;
      const apiName = typeof a.api_name === 'string' ? a.api_name.trim() : '';
      const row = [
        String(a.name || apiName || 'Conquista').trim(),
        String(a.description || '').trim(),
        String(a.icon_achieved || '').trim(),
        String(a.icon_unachieved || '').trim(),
        a.hidden ? 1 : 0,
        0,
        0
      ];
      if (apiName) row.push('', apiName);
      achs.push(row);
    }
  }
  return {nome: nome || `App ${appId}`, achs};
}


/* Alinhamento por CONJUNTO pra import com renomeio+reordenacao (ou DLC
   no meio): o alinhamento posicional da mescla reprovava e o import
   travava pra sempre (1 renomeio + ordem invertida, 5 renomeios PT->EN
   + DLC no meio, renomeio+PT->EN+reordenacao). Casa por identidade,
   depois por nome unico, icone unico e descricao unica; ids renomeados
   em minoria pareiam na ordem relativa dos que sobraram. Com maioria
   casada, devolve a lista nova REORDENADA na ordem da salva (extras de
   DLC no fim): a mescla posicional existente adota a recente e transfere
   desbloqueio posicao a posicao, sem inflar done/tot e sem mexer nos
   indices dos overrides. Sem maioria ou sem renomeio, devolve a lista
   como veio (mesma referencia). */
function alinharListaImportada(prevAchs, novaAchs){
  if (!Array.isArray(prevAchs) || !prevAchs.length
      || !Array.isArray(novaAchs) || !novaAchs.length) return novaAchs;
  const idDe = a => identidadeBrutaConquista(a);
  const nomeDe = a => (a && a[0]) ? String(a[0]).trim().toLowerCase() : '';
  const iconeDe = a => {
    const s = String((a && (a[2] || a[3])) || '').trim();
    const m = /\/([^/?#]+)$/.exec(s);
    return (m ? m[1] : s).toLowerCase();
  };
  const descDe = a => (a && a[1]) ? String(a[1]).trim().toLowerCase() : '';
  const parPrev = new Map(); // idx salva -> idx nova
  const novaUsada = new Set();
  const parear = (i, j) => { parPrev.set(i, j); novaUsada.add(j); };
  /* 1) Identidade (duplicada casa copia a copia, em ordem). */
  const filaNovaPorId = new Map();
  novaAchs.forEach((a, j) => {
    const id = idDe(a);
    if (!id) return;
    if (!filaNovaPorId.has(id)) filaNovaPorId.set(id, []);
    filaNovaPorId.get(id).push(j);
  });
  prevAchs.forEach((a, i) => {
    const fila = filaNovaPorId.get(idDe(a));
    if (fila && fila.length) parear(i, fila.shift());
  });
  /* 2) Nome/icone/descricao unicos nos dois lados (renomeio com mesmo
     nome casa aqui mesmo com identidade conflitante dos dois lados). */
  const parearUnico = chaveDe => {
    const conta = (arr, usados, ehPrev) => {
      const mapa = new Map();
      arr.forEach((a, idx) => {
        if (ehPrev ? parPrev.has(idx) : novaUsada.has(idx)) return;
        const k = chaveDe(a);
        if (!k) return;
        mapa.set(k, mapa.has(k) ? null : idx);
      });
      return mapa;
    };
    const mapaPrev = conta(prevAchs, parPrev, true);
    const mapaNova = conta(novaAchs, novaUsada, false);
    mapaPrev.forEach((i, k) => {
      const j = mapaNova.get(k);
      if (i !== null && j !== null && j !== undefined
          && !parPrev.has(i) && !novaUsada.has(j)) parear(i, j);
    });
  };
  parearUnico(nomeDe);
  parearUnico(iconeDe);
  parearUnico(descDe);
  const minLen = Math.min(prevAchs.length, novaAchs.length);
  if (parPrev.size < Math.ceil(minLen * 2 / 3)) return novaAchs;
  const sobraPrev = prevAchs.map((_, i) => i).filter(i => !parPrev.has(i));
  const sobraNova = novaAchs.map((_, j) => j).filter(j => !novaUsada.has(j));
  /* Renomeados sao minoria e o excedente novo (DLC) nao passa deles:
     fora disso o pareamento relativo seria chute — recusa como antes. */
  if (sobraPrev.length > Math.floor(minLen / 3)) return novaAchs;
  if (sobraNova.length - sobraPrev.length > Math.max(1, sobraPrev.length)
      && sobraPrev.length > 0) return novaAchs;
  let temRenomeio = false;
  parPrev.forEach((j, i) => {
    const idP = idDe(prevAchs[i]), idN = idDe(novaAchs[j]);
    if (idP && idN && idP !== idN) temRenomeio = true;
  });
  if (sobraPrev.length && sobraNova.length) temRenomeio = true;
  if (!temRenomeio) return novaAchs;
  /* 3) Sobra pareia na ordem relativa (renomeio PT->EN sem nome/icone
     em comum); excedente novo e DLC e vai pro fim. */
  sobraPrev.forEach((i, n) => { if (n < sobraNova.length) parear(i, sobraNova[n]); });
  const reordenada = [];
  prevAchs.forEach((_, i) => {
    if (parPrev.has(i)) reordenada.push(novaAchs[parPrev.get(i)]);
  });
  novaAchs.forEach((a, j) => { if (!novaUsada.has(j)) reordenada.push(a); });
  return reordenada.length === novaAchs.length ? reordenada : novaAchs;
}

/* Mescla de entrada com cura de fantasma NA ORIGEM: se um dos lados
   afirma done>=tot e a lista mesclada mostra visivel travado sem
   platina ganha, a lista ganha igual lista x lista (tot = lista,
   done = visivel) em vez do clamp visivel+fora que meia-curava
   24/24 -> 23/24 e escapava de toda cura seguinte (travar todas
   deixava done=4). Resumo legitimo a frente (done<tot, ex. 49/54
   com lista de 5) nao e tocado. listaEvidencia: lista conhecida do
   chamador quando a mescla devolve so resumo (reconstruir sem lista
   no sync) — a cura vale pro resumo tambem. */
function mesclarEntradaConquistaCurada(a, b, listaEvidencia){
  const decA = (typeof decodificarAchs === 'function' ? decodificarAchs(a) : null) || [];
  const decB = (typeof decodificarAchs === 'function' ? decodificarAchs(b) : null) || [];
  const desb = arr => {
    const ids = new Set(); let cnt = 0;
    for (const x of arr) {
      if (!x || !x[5]) continue;
      const ak = (typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
      if (ak) { if (!ids.has(ak)) { ids.add(ak); cnt++; } } else cnt++;
    }
    return cnt;
  };
  const totU = arr => {
    const ids = new Set(); let cnt = 0;
    for (const x of arr) {
      if (!x) continue;
      const ak = (typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
      if (ak) { if (!ids.has(ak)) { ids.add(ak); cnt++; } } else cnt++;
    }
    return cnt;
  };
  const conf = (e, l) => !!e && (!!e.resumoConfirmado
    || ((!l.length || l.length < Math.ceil(Number(e.tot || 0) * 0.8)) && (Number(e.done || 0) > desb(l) || !!e.platina))
    || (l.length > 0 && totU(l) < Number(e.tot || 0) && !!e.platina && Number(e.done || 0) < Number(e.tot || 0))
    || (l.length > 0 && l.every(x => x && x[5]))
    || l.some(x => x && x[5] && x[7] === 'platinum'));
  const mesclado = typeof mesclarEntradaConquista === 'function'
    ? mesclarEntradaConquista(a, b)
    : (b || a);
  if (!mesclado || typeof mesclado !== 'object' || mesclado.resumoConfirmado) return mesclado;
  if (conf(a, decA) || conf(b, decB)) return mesclado;
  const evidencia = [a, b].some(ent => ent
    && Number(ent.tot || 0) > 0 && Number(ent.done || 0) >= Number(ent.tot || 0));
  if (!evidencia) return mesclado;
  const lista = (typeof decodificarAchs === 'function' ? decodificarAchs(mesclado) : null)
    || (Array.isArray(listaEvidencia) && listaEvidencia.length ? listaEvidencia : null);
  if (!lista || !lista.length) return mesclado;
  const totMesclado = Number(mesclado.tot || 0);
  if (totMesclado > 0 && lista.length < Math.ceil(totMesclado * 0.8)) return mesclado;
  if (Number(mesclado.done || 0) < totMesclado) return mesclado;
  if (!lista.some(x => x && !x[5])) return mesclado;
  if (lista.some(x => x && x[5] && x[7] === 'platinum')) return mesclado;
  const curado = {...mesclado, tot: totU(lista),
    done: desb(lista)};
  delete curado.platina;
  return curado;
}

/* A lista recem-importada foi de fato adotada na mescla? TODAS as
   identidades importadas precisam estar na lista final: renomear 5/20
   api_name passava no antigo "metade presente" e o import dizia ok:true
   sem importar os novos (para sempre). Sem identidade, vale o nome. */
function listaImportadaAdotada(importada, final){
  const chaves = arr => new Set((Array.isArray(arr) ? arr : [])
    .map(a => identidadeConquista(a) || (a && a[0] ? 'nome:' + String(a[0]).toLowerCase() : ''))
    .filter(Boolean));
  const imp = chaves(importada);
  if (!imp.size) return true;
  const fin = chaves(final);
  for (const k of imp) if (!fin.has(k)) return false;
  return true;
}

/* Auditoria 10 (acumulativo): transferencia por nome/posicao no import
   nunca rouba o desbloqueio de item cuja identidade casa com outro
   item da lista nova (API_5 desbloqueado virava API_6), nem entrega
   pra item novo cuja identidade ja existe na lista salva. Renomeado
   de verdade (identidade ausente do outro lado) segue transferindo. */
function transferenciaImportSegura(prev, apiNovo, idsPrev, idsNova){
  const prevId = identidadeBrutaConquista(prev);
  const novoId = String(apiNovo || '').trim().toLowerCase();
  if (prevId && prevId !== novoId && idsNova && idsNova.has(prevId)) return false;
  if (novoId && novoId !== prevId && idsPrev && idsPrev.has(novoId)) return false;
  return true;
}

/* Guarda do import: compara desbloqueios antes/depois. Contagem final
   menor que a salva, ou identidade desbloqueada presente na lista
   final mas travada nela, recusa o import sem sobrescrever nada. */
function desbloqueiosPreservadosImport(prevAchs, achsFinais){
  const prev = Array.isArray(prevAchs) ? prevAchs : [];
  const fin = Array.isArray(achsFinais) ? achsFinais : [];
  const desbloqPrev = prev.filter(a => a && a[5]).length;
  if (!desbloqPrev) return true;
  if (fin.filter(a => a && a[5]).length < desbloqPrev) return false;
  const idsFinDesbloq = new Set(fin.filter(a => a && a[5])
    .map(a => identidadeBrutaConquista(a)).filter(Boolean));
  const idsFin = new Set(fin.map(a => identidadeBrutaConquista(a)).filter(Boolean));
  return !prev.some(a => {
    const id = identidadeBrutaConquista(a);
    return a && a[5] && id && idsFin.has(id) && !idsFinDesbloq.has(id);
  });
}

async function importarConquistasSteamOnline(appId, nomeHint = '', jogoKey = null, silenciosoLote = false){
  const sid = String(appId || '').replace(/\D+/g, '');
  if (!sid) return {ok: false, msg: 'Informe um AppID numérico válido.'};
  const url = `https://steamcommunity.com/stats/${encodeURIComponent(sid)}/achievements/?l=brazilian`;
  let html;
  try {
    html = await fetchSteamViaProxy(url);
  } catch (err) {
    return {ok: false, msg: `Não foi possível acessar a Steam agora (${err?.message || 'rede'}).`};
  }
  const parsed = extrairConquistasDeHTMLSteam(html, sid, nomeHint);
  if (!parsed.achs.length) {
    return {ok: false, msg: `Nenhuma conquista pública encontrada para o AppID ${sid}.`};
  }
  const anterior = lerMapaConq(conquistasMapaRaw(), sid);
  const prevAchs = (anterior && Array.isArray(anterior.achs)) ? anterior.achs : [];
  /* Renomeio+reordenacao/DLC no meio: alinha por conjunto ANTES de
     transferir done (o fallback posicional passa a ser o par certo). */
  parsed.achs = alinharListaImportada(prevAchs, parsed.achs);
  const prevByApi = new Map();
  const prevByNome = new Map();
  const enfileirarPrev = (mapa, chave, a) => {
    if (!mapa.has(chave)) mapa.set(chave, []);
    mapa.get(chave).push(a);
  };
  prevAchs.forEach(a => {
    if (a && typeof a[8] === 'string' && a[8].trim()) enfileirarPrev(prevByApi, a[8].trim().toLowerCase(), a);
    if (a && a[0]) enfileirarPrev(prevByNome, String(a[0]).toLowerCase(), a);
  });
  const prevUsados = new Set();
  const pegarPrev = (mapa, chave, seguro) => {
    const fila = chave ? mapa.get(chave) : null;
    if (!fila) return null;
    const idx = fila.findIndex(cand => !prevUsados.has(cand)
      && (!seguro || seguro(cand)));
    if (idx < 0) return null;
    const a = fila.splice(idx, 1)[0];
    prevUsados.add(a);
    return a;
  };
  const idsPrevImport = new Set(prevAchs.map(a => identidadeBrutaConquista(a)).filter(Boolean));
  const idsNovaImport = new Set(parsed.achs.map(a => identidadeBrutaConquista(a)).filter(Boolean));
  let done = 0, ult = Number(anterior?.ult || 0);
  const achs = parsed.achs.map((a, idx) => {
    const ak = typeof a[8] === 'string' && a[8].trim() ? a[8].trim().toLowerCase() : '';
    const seguroImport = cand => transferenciaImportSegura(cand, ak, idsPrevImport, idsNovaImport);
    const antPos = (prevAchs[idx] && !prevUsados.has(prevAchs[idx])
      && String(prevAchs[idx][0] || '').toLowerCase() === a[0].toLowerCase()
      && seguroImport(prevAchs[idx]))
      ? prevAchs[idx] : null;
    const ant = pegarPrev(prevByApi, ak)
      || (antPos ? (prevUsados.add(antPos), antPos) : null)
      || pegarPrev(prevByNome, a[0].toLowerCase(), seguroImport)
      || (prevAchs.length === parsed.achs.length && prevAchs[idx] && !prevUsados.has(prevAchs[idx])
        && seguroImport(prevAchs[idx])
        ? (prevUsados.add(prevAchs[idx]), prevAchs[idx]) : null);
    if (ant && ant[5]) {
      a[5] = 1;
      a[6] = Number(ant[6] || 0);
      done++;
      if (a[6] > ult) ult = a[6];
    }
    return a;
  });
  const nomeFinal = parsed.nome || anterior?.n || `App ${sid}`;
  /* Renomeio de api_name alinhado por posicao/nome: a lista importada e a
     vigente — ult novo faz a mescla adota-la (e nao a antiga com done
     fantasma maior) sem mexer no progresso. */
  const renomeou = prevAchs.length > 0 && typeof listasAlinhadasRenomeio === 'function'
    && listasAlinhadasRenomeio(prevAchs, achs);
  const bruto = {
    n: nomeFinal,
    tot: achs.length,
    done,
    ult: renomeou ? Math.floor(Date.now() / 1000) : (ult || Math.floor(Date.now() / 1000)),
    online: 1,
    achsStr: JSON.stringify(achs)
  };
  let mesclado = bruto;
  if (anterior) {
    const antSync = {...anterior};
    if (Array.isArray(anterior.achs) && anterior.achs.length) antSync.achsStr = JSON.stringify(anterior.achs);
    delete antSync.achs;
    mesclado = typeof mesclarEntradaConquista === 'function'
      ? mesclarEntradaConquistaCurada(antSync, bruto)
      : bruto;
  }
  const achsFinais = (typeof decodificarAchs === 'function' ? decodificarAchs(mesclado) : null) || achs;
  const desbloqFinal = achsFinais.filter(a => a && a[5]).length;
  const doneFinal = Math.max(Number(mesclado.done || 0), desbloqFinal);
  const doneAnterior = Number(anterior?.done || 0);
  if (doneAnterior > 0 && desbloqFinal === 0) {
    return {ok: false, msg: `Você já tem ${doneAnterior}/${anterior.tot} em “${nomeFinal}”, mas a lista completa ainda não sincronizou neste aparelho. Abra o Hub no PC uma vez pra ele enviar a lista — não sobrescrevi seu progresso.`};
  }
  if (anterior && prevAchs.length && !listaImportadaAdotada(achs, achsFinais)) {
    return {ok: false, msg: `A lista nova da Steam para “${nomeFinal}” não casou com a lista salva neste aparelho (identidades diferentes) — não importei nada para não inflar o total nem perder desbloqueios. Recarregue pela pasta Steam no PC ou remova o jogo das conquistas e importe de novo.`};
  }
  if (anterior && prevAchs.length && !desbloqueiosPreservadosImport(prevAchs, achsFinais)) {
    return {ok: false, msg: `A lista nova da Steam para “${nomeFinal}” perderia desbloqueios já salvos neste aparelho — não importei nada para não perder progresso. Recarregue pela pasta Steam no PC ou remova o jogo das conquistas e importe de novo.`};
  }
  if (!steamLocal || typeof steamLocal !== 'object') steamLocal = {};
  steamLocal[sid] = {...mesclado, n: mesclado.n || nomeFinal, tot: Math.max(Number(mesclado.tot || 0), achsFinais.length), done: doneFinal, online: 1, achs: achsFinais};
  delete steamLocal[sid].achsStr;
  if (silenciosoLote) {
    if ((conquistasCfg.ocultos || []).includes(sid)) {
      conquistasCfg.ocultos = conquistasCfg.ocultos.filter(x => x !== sid);
      salvarConqCfg(false);
    }
    return {ok: true, appId: sid, nome: steamLocal[sid].n, tot: steamLocal[sid].tot, done: steamLocal[sid].done};
  }
  invalidarCacheConquistas();
  await idbGravarSteam('localData', steamLocal);
  let mudouCfg = false;
  if ((conquistasCfg.ocultos || []).includes(sid)) {
    conquistasCfg.ocultos = conquistasCfg.ocultos.filter(x => x !== sid);
    mudouCfg = true;
  }
  if (conquistasCfg.removidos && lerMapaConq(conquistasCfg.removidos, sid)) {
    delete conquistasCfg.removidos[sid];
    mudouCfg = true;
  }
  if (mudouCfg) salvarConqCfg(false);
  if (jogoKey) vincularJogoSteam(sid, jogoKey);
  else {
    reconstruirConquistasSync(true);
    render();
  }
  atualizarStatusSteamUI();
  atualizarStatusPsnUI();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
  return {ok: true, appId: sid, nome: steamLocal[sid].n, tot: steamLocal[sid].tot, done: steamLocal[sid].done};
}

const PSN_KEY_STORAGE = 'hub-psn-key-v1';
const PSN_LAST_SYNC_KEY = 'hub-psn-last-sync-v1';
const PSN_PLAT_MIG_KEY = 'hub-psn-plat-sync-v1';
const PSN_AUTO_SYNC_MS = 10 * 60 * 1000;
let psnScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: ''};
let conqLoteInfo = {ativo: false, atual: 0, total: 0, ok: 0, falhas: 0, nomeAtual: '', cancelar: false};
let conqUniversalInfo = {ativo: false, etapa: ''};

async function fetchComTimeout(url, opts = {}, ms = 15000){
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(url, ctrl ? {...opts, signal: ctrl.signal} : opts);
  } finally {
    if (tid) clearTimeout(tid);
  }
}

async function fetchJsonComTimeout(url, opts = {}, ms = 15000){
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    const resp = await fetch(url, ctrl ? {...opts, signal: ctrl.signal} : opts);
    const data = await resp.json().catch(() => null);
    return {resp, data};
  } finally {
    if (tid) clearTimeout(tid);
  }
}

function unixParaISO(ts){
  const n = Number(ts || 0);
  if (!n || n <= 0) return '';
  const d = new Date(n * 1000);
  if (isNaN(d)) return '';
  const p = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function sincronizarPlatinadosConquistas(silencioso = false){
  if (prefs.autoPlatina === false) return 0;
  const mapa = conquistasMapa(true);
  /* Mapa vazio ainda despromove platAuto orfao (remover a ultima
     entrada de conquistas nao pode deixar o Platinado automatico). */
  if ((!mapa || !Object.keys(mapa).length)
      && !Object.values(edicoes || {}).some(ed => ed && ed.platAuto)) return 0;
  let mudaram = 0;
  const nomes = [];
  for (const jogo of ITEMS) {
    if (jogo.c !== 'jogo') continue;
    const ids = idsConquistaDe(jogo);
    if (!ids.length) continue;
    const prioId = idPrincipalConquistaDe(jogo, mapa);
    const platId = (prioId && ehPlatinadoConq(mapa[prioId]))
      ? prioId
      : ids.find(id => ehPlatinadoConq(lerMapaConq(mapa, id)));
    const edAtual = edicoes[jogo.key] || {};
    if (!platId && atual(jogo) === 'Platinado' && edAtual.platAuto
        && Number(edAtual.statusEm || 0) === Number(edAtual.platAutoEm || 0)) {
      /* Despromove: Platinado automatico sem edicao manual posterior
         (statusEm igual ao da promocao) e ehPlatinado caiu (travar
         manual/fantasma curado) volta pro status anterior. */
      const anterior = (typeof edAtual.platAutoAnterior === 'string' && edAtual.platAutoAnterior
        && edAtual.platAutoAnterior !== 'Platinado') ? edAtual.platAutoAnterior : 'Zerado';
      const patchDespromove = {...edAtual, s: anterior, statusEm: Date.now(),
        platAuto: null, platAutoAnterior: null, platAutoEm: null, platAutoK: null};
      /* Data de conclusao que a promocao pos sozinha sai junto; data
         manual (ou editada depois) fica. */
      if (edAtual.platAutoK
          && (edAtual.k === edAtual.platAutoK || jogo.k === edAtual.platAutoK)) {
        patchDespromove.k = null;
      }
      edicoes[jogo.key] = patchDespromove;
      mudaram++;
      nomes.push(jogo.t);
      continue;
    }
    if (!platId || atual(jogo) === 'Platinado') continue;
    const platEnt = mapa[platId];
    const agoraPlat = Date.now();
    const patch = {...edAtual, s: 'Platinado', statusEm: agoraPlat,
      platAuto: 1, platAutoAnterior: atual(jogo) || 'Jogando', platAutoEm: agoraPlat};
    if (!jogo.k && !patch.k) {
      patch.k = unixParaISO(platEnt.ult) || hojeISO();
      patch.platAutoK = patch.k;
    } else {
      patch.platAutoK = null;
    }
    edicoes[jogo.key] = patch;
    mudaram++;
    nomes.push(jogo.t);
  }
  if (!mudaram) return 0;
  gravarEdicoes();
  recarregarItens();
  if (!silencioso) {
    toast(mudaram === 1
      ? `Status de “${nomes[0]}” ajustado automaticamente pelas conquistas.`
      : `Status de ${mudaram} jogos ajustado automaticamente pelas conquistas.`);
  }
  return mudaram;
}

function candidatosAutoVincConquistas(){
  const linkedIds = new Set(ITEMS.filter(i => i.c === 'jogo').flatMap(idsConquistaDe));
  const jogosPorNorm = new Map();
  ITEMS.filter(i => i.c === 'jogo').forEach(j => {
    const k = normBusca(j.t);
    if (!k) return;
    jogosPorNorm.set(k, jogosPorNorm.has(k) ? null : j);
  });
  const conqPorNormSvc = new Map();
  Object.entries(conquistasMapaRaw()).forEach(([appId, ent]) => {
    const sid = String(appId);
    if (!ent || !ent.n || linkedIds.has(sid)) return;
    const k = normBusca(ent.n);
    if (!k) return;
    const chave = `${ehJogoPsn(sid) ? 'psn' : 'steam'}|${k}`;
    conqPorNormSvc.set(chave, conqPorNormSvc.has(chave) ? null : {appId: sid, ent, k});
  });
  const out = [];
  conqPorNormSvc.forEach(c => {
    if (!c) return;
    const j = jogosPorNorm.get(c.k);
    if (!j) return;
    const ehPsn = ehJogoPsn(c.appId);
    if (idsConquistaDe(j).some(x => ehJogoPsn(x) === ehPsn)) return;
    out.push({appId: c.appId, ent: c.ent, jogo: j});
  });
  return out.sort((a, b) => cmpOrd(a.jogo.t, b.jogo.t));
}

function autoVincularConquistasExatas(){
  const cands = candidatosAutoVincConquistas();
  if (!cands.length) {
    toast('Nenhum jogo sem vínculo tem correspondência exata no catálogo.');
    return 0;
  }
  const prev = cands.slice(0, 8).map(c => `• ${c.ent.n} (${rotuloServicoConq(c.appId, c.ent)}) → ${c.jogo.t}`);
  const extra = cands.length > 8 ? `\n… e mais ${cands.length - 8}` : '';
  if (!confirm(`Vincular ${cands.length} ${cands.length === 1 ? 'jogo' : 'jogos'} por nome exato?\n\n${prev.join('\n')}${extra}`)) {
    return 0;
  }
  cands.forEach(({appId, jogo}) => {
    const cur = ITEMS.find(x => x.key === jogo.key) || jogo;
    /* Acumula do edicoes ja atualizado: Steam+PSN do mesmo jogo nao
       perde o primeiro vinculo pro segundo candidato. */
    const ja = (edicoes[jogo.key] && Array.isArray(edicoes[jogo.key].conqIds))
      ? edicoes[jogo.key].conqIds : idsConquistaDe(cur);
    const ids = [...ja, String(appId)];
    edicoes[jogo.key] = {...(edicoes[jogo.key] || {}), ...patchIdsConquista(ids)};
  });
  gravarEdicoes();
  recarregarItens();
  reconstruirConquistasSync(true);
  sincronizarPlatinadosConquistas(true);
  render();
  toast(`${cands.length} ${cands.length === 1 ? 'jogo vinculado' : 'jogos vinculados'} automaticamente!`);
  return cands.length;
}

/* Confirmação manual de origem: sempre que a origem nova difere da
   confirmada (incluindo nenhuma/pendente) e há segredo envolvido
   (psnKey, SGDB ou NPSSO), o Pedro confirma explicitamente. */
function confirmarOrigemWorkerManual(workerUrl, temSegredo){
  const origNova = typeof origemWorkerSegura === 'function' ? origemWorkerSegura(workerUrl) : '';
  const origConf = typeof obterOrigemConfirmadaWorker === 'function' ? obterOrigemConfirmadaWorker() : '';
  if (origNova && origNova === origConf) return true;
  if (!temSegredo) {
    // Sem segredo não há prompt — e origem NUNCA vira confirmada em
    // silêncio: fica pendente até o Pedro confirmar com uma chave.
    if (origNova && typeof definirOrigemPendenteWorker === 'function') definirOrigemPendenteWorker();
    return true;
  }
  if (typeof confirm !== 'function') return false;
  const aceito = confirm(`Confirmar envio das suas chaves locais (PSN/SGDB/NPSSO) para este Worker:\n${workerUrl}?`);
  if (aceito && typeof definirOrigemConfirmadaWorker === 'function') definirOrigemConfirmadaWorker(workerUrl);
  return aceito;
}

function headersPsnWorker(urlAlvo){
  const alvo = urlAlvo || conquistasCfg.psnWorker || '';
  if (typeof workerConfirmadoParaChaves === 'function') {
    if (!workerConfirmadoParaChaves(alvo)) return {};
  } else {
    const origAlvo = typeof origemWorkerLocal === 'function' ? origemWorkerLocal(alvo)
      : (typeof origemWorkerSegura === 'function' ? origemWorkerSegura(alvo) : '');
    const origConf = typeof obterOrigemConfirmadaWorker === 'function' ? obterOrigemConfirmadaWorker() : '';
    if (!origAlvo || !origConf || origAlvo !== origConf) return {};
  }
  let k = String(conquistasCfg.psnKey || '').trim();
  if (!k) { try { k = (localStorage.getItem(PSN_KEY_STORAGE) || '').trim(); } catch {} }
  return k ? {'X-Hub-Key': k} : {};
}

function atualizarStatusPsnUI(){
  const el = document.getElementById('psn-status');
  const urlInp = document.getElementById('psn-worker-url');
  const keyInp = document.getElementById('psn-worker-key');
  const clearBtn = document.getElementById('psn-clear-btn');
  const syncBtn = document.getElementById('psn-sync-btn');
  const workerUrl = conquistasCfg.psnWorker || '';
  const mapaRawPsn = conquistasMapaRaw();
  if (!_conqQtdPsnCache || _conqQtdPsnCache.raw !== mapaRawPsn) {
    _conqQtdPsnCache = {raw: mapaRawPsn, qtd: Object.keys(mapaRawPsn).filter(ehJogoPsn).length};
  }
  const qtdPsn = _conqQtdPsnCache.qtd;
  if (urlInp && !urlInp.matches(':focus')) urlInp.value = workerUrl;
  if (keyInp && !keyInp.matches(':focus')) {
    let kVal = String(conquistasCfg.psnKey || '').trim();
    if (!kVal) { try { kVal = (localStorage.getItem(PSN_KEY_STORAGE) || '').trim(); } catch {} }
    keyInp.value = kVal;
  }
  if (clearBtn) clearBtn.hidden = !workerUrl;
  if (syncBtn) {
    syncBtn.disabled = !!psnScanInfo.lendo;
    syncBtn.textContent = psnScanInfo.lendo ? 'Sincronizando…' : 'Salvar e sincronizar PSN';
  }
  if (!el) return;
  if (psnScanInfo.lendo) {
    el.textContent = 'Sincronizando troféus da PlayStation (PSN)…';
  } else if (psnScanInfo.erro) {
    el.textContent = psnScanInfo.erro;
  } else if (psnScanInfo.ultimoEm) {
    const hora = new Date(psnScanInfo.ultimoEm).toLocaleTimeString('pt-BR', {timeStyle:'short'});
    el.textContent = `PSN conectada · ${psnScanInfo.jogos} jogos · atualizado às ${hora}`;
  } else if (workerUrl) {
    el.textContent = qtdPsn
      ? `PSN configurada · ${qtdPsn} ${qtdPsn === 1 ? 'jogo' : 'jogos'} em cache.`
      : 'Worker PSN salvo. Clique abaixo para buscar seus jogos.';
  } else {
    el.textContent = 'PlayStation (PSN) não configurado.';
  }
}

async function sincronizarPSN(silencioso = false){
  const rawWorker = String(conquistasCfg.psnWorker || '').trim().replace(/\/+$/, '');
  const workerUrl = typeof urlWorkerSegura === 'function' ? urlWorkerSegura(rawWorker) : rawWorker;
  if (!workerUrl) {
    if (!silencioso) toast(rawWorker ? 'O endereço do Worker PlayStation precisa usar https:// (ou localhost).' : 'Informe o endereço do Worker Cloudflare nas configurações.');
    return false;
  }
  if (psnScanInfo.lendo) return false;
  psnScanInfo = {lendo: true, ultimoEm: psnScanInfo.ultimoEm, jogos: psnScanInfo.jogos, erro: ''};
  atualizarStatusPsnUI();
  renderControlesConquistas();
  if (st.cat === 'conquistas') renderConquistas();
  try {
    const {resp, data} = await fetchJsonComTimeout(`${workerUrl}/titles`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      headers: headersPsnWorker(workerUrl)
    }, 20000);
    if (!resp.ok || !data || !data.ok) {
      throw new Error(data?.error || `HTTP ${resp.status}`);
    }
    if (!Array.isArray(data.titles)) {
      throw new Error('Resposta PSN inválida (sem lista de títulos).');
    }
    const toInt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
    const unicos = new Map();
    for (const t of data.titles) {
      if (!t || !t.id) continue;
      const tid = String(t.id);
      const prevT = unicos.get(tid);
      if (!prevT) { unicos.set(tid, t); continue; }
      const dNovo = toInt(t.done), dPrev = toInt(prevT.done);
      const totNovo = toInt(t.tot), totPrev = toInt(prevT.tot);
      const ultNovo = toInt(t.ult), ultPrev = toInt(prevT.ult);
      /* Platina de qualquer copia sobrevive ao dedup (a copia com plat
         pode ter done menor e era descartada inteira). */
      const platDup = (Number(t.plat || t.platinum || 0) > 0
        || Number(prevT.plat || prevT.platinum || 0) > 0) ? 1 : 0;
      if (dNovo > dPrev || (dNovo === dPrev && (totNovo > totPrev || (totNovo === totPrev && ultNovo > ultPrev)))) {
        if (platDup) t.plat = 1;
        unicos.set(tid, t);
      } else if (platDup) {
        prevT.plat = 1;
      }
    }
    const titles = [...unicos.values()];
    const antes = conquistasMapaRaw();
    const removidosPsn = (conquistasCfg && conquistasCfg.removidos) || {};
    let alterouSteamLocal = false;
    if (!steamLocal || typeof steamLocal !== 'object') steamLocal = {};
    for (const t of titles) {
      const key = `psn:${t.id}`;
      if (removidosPsn[key]) continue;
      const prev = antes[key];
      const totT = toInt(t.tot);
      const doneRaw = toInt(t.done);
      const doneT = totT > 0 ? Math.min(doneRaw, totT) : doneRaw;
      const item = {
        n: String(t.name || t.id),
        tot: totT,
        done: doneT,
        ult: toInt(t.ult),
        psn: 1,
        plat: String(t.platform || 'PSN'),
        svc: String(t.svc || 'trophy2')
      };
      if (t.icon) item.img = String(t.icon);
      if (t.plat > 0 || t.platinum > 0 || (Array.isArray(prev?.achs) && prev.achs.some(a => a && a[5] && a[7] === 'platinum'))) item.platina = 1;
      let mesclado = item;
      if (prev) {
        const prevSync = {...prev};
        if (Array.isArray(prev.achs) && prev.achs.length) prevSync.achsStr = JSON.stringify(prev.achs);
        delete prevSync.achs;
        mesclado = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquistaCurada(prevSync, item)
          : item;
        if (Array.isArray(prev.achs) && prev.achs.length) {
          const achsF = (typeof decodificarAchs === 'function' ? decodificarAchs(mesclado) : null) || prev.achs;
          steamLocal[key] = {...mesclado, achs: achsF};
          delete steamLocal[key].achsStr;
          alterouSteamLocal = true;
        }
      }
      definirMapaConq(conquistasSync, key, mesclado);
    }
    invalidarCacheConquistas();
    if (alterouSteamLocal) await idbGravarSteam('localData', steamLocal);
    reconstruirConquistasSync(true);
    try {
      localStorage.setItem(PSN_LAST_SYNC_KEY, String(Date.now()));
      localStorage.setItem(PSN_PLAT_MIG_KEY, '1');
    } catch {}
    const platQtd = sincronizarPlatinadosConquistas(silencioso);
    psnScanInfo = {lendo: false, ultimoEm: Date.now(), jogos: titles.length, erro: ''};
    atualizarStatusSteamUI();
    atualizarStatusPsnUI();
    render();
    if (!silencioso && !platQtd) toast(`${titles.length} jogos PlayStation sincronizados!`);
    return true;
  } catch (err) {
    const baseMsg = err?.message || 'Não foi possível conectar ao Worker PSN.';
    const msg = /NPSSO|401/i.test(baseMsg)
      ? `${baseMsg} Cole o novo NPSSO em Configurações → Conquistas.`
      : baseMsg;
    psnScanInfo = {lendo: false, ultimoEm: psnScanInfo.ultimoEm, jogos: psnScanInfo.jogos, erro: msg};
    atualizarStatusPsnUI();
    if (st.cat === 'conquistas') renderConquistas();
    if (!silencioso) toast(`Erro PSN: ${msg}`);
    return false;
  }
}

async function atualizarNpssoPSN(){
  const uInp = document.getElementById('psn-worker-url');
  const kInp = document.getElementById('psn-worker-key');
  const nInp = document.getElementById('psn-npsso-inp');
  const btn = document.getElementById('psn-npsso-btn');
  const hint = document.getElementById('psn-npsso-hint');
  const rawWorker = String(uInp?.value || conquistasCfg.psnWorker || '').trim().replace(/\/+$/, '');
  const workerUrl = typeof urlWorkerSegura === 'function' ? urlWorkerSegura(rawWorker) : rawWorker;
  if (!workerUrl) {
    toast(rawWorker ? 'O Worker PSN precisa usar https:// (ou localhost).' : 'Informe a URL do Worker PSN acima primeiro.');
    uInp?.focus();
    return;
  }
  const kRaw = String(kInp?.value || '').trim();
  if (!confirmarOrigemWorkerManual(workerUrl, true)) return;
  let mudouCfg = false;
  if (workerUrl !== conquistasCfg.psnWorker) { conquistasCfg.psnWorker = workerUrl; mudouCfg = true; }
  if (kRaw && kRaw !== conquistasCfg.psnKey) { conquistasCfg.psnKey = kRaw; mudouCfg = true; }
  if (typeof definirOrigemConfirmadaWorker === 'function') definirOrigemConfirmadaWorker(workerUrl);
  try {
    if (kRaw) localStorage.setItem(PSN_KEY_STORAGE, kRaw);
  } catch {}
  if (mudouCfg) salvarConqCfg(true);

  let npsso = String(nInp?.value || '').trim();
  if (npsso.startsWith('{')) {
    try {
      const parsed = JSON.parse(npsso);
      if (parsed && typeof parsed.npsso === 'string') npsso = parsed.npsso.trim();
    } catch {}
  }
  if (!/^[A-Za-z0-9_-]{40,128}$/.test(npsso)) {
    const m = 'NPSSO inválido. Copie os 64 caracteres ou o JSON da página da Sony.';
    if (hint) hint.textContent = m;
    toast(m);
    nInp?.focus();
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Validando…'; }
  try {
    const resp = await fetchComTimeout(`${workerUrl}/npsso`, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-store',
      headers: {'Content-Type': 'application/json', ...headersPsnWorker(workerUrl)},
      body: JSON.stringify({npsso})
    }, 15000);
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || !data.ok) {
      throw new Error(data?.error || `HTTP ${resp.status}`);
    }
    if (nInp) nInp.value = '';
    if (hint) hint.textContent = 'NPSSO validado e salvo no Worker! Sincronizando troféus…';
    toast('NPSSO atualizado no Worker! Sincronizando…');
    await sincronizarPSN(false);
  } catch (err) {
    const msg = err?.message || 'Erro ao atualizar NPSSO no Worker.';
    if (hint) hint.textContent = msg;
    toast(msg);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Atualizar NPSSO'; }
  }
}

async function buscarTrofeusPsnPorId(psnKey){
  const sid = String(psnKey || '');
  const rawWorker = String(conquistasCfg.psnWorker || '').trim().replace(/\/+$/, '');
  const workerUrl = typeof urlWorkerSegura === 'function' ? urlWorkerSegura(rawWorker) : rawWorker;
  if (!workerUrl) {
    return {ok: false, sid, erro: rawWorker ? 'O Worker PSN precisa usar https:// (ou localhost).' : 'Configure o Worker PlayStation nas configurações.', authErro: false};
  }
  const ent = lerMapaConq(conquistasMapaRaw(), sid);
  const nome = ent?.n || idPsnLimpo(sid);
  const svc = ent?.svc || (!ent || /PS5/i.test(ent?.plat || '') ? 'trophy2' : 'trophy');
  try {
    const {resp, data} = await fetchJsonComTimeout(`${workerUrl}/trophies?id=${encodeURIComponent(idPsnLimpo(sid))}&svc=${encodeURIComponent(svc)}`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      headers: headersPsnWorker(workerUrl)
    }, 15000);
    if (!resp.ok || !data || !data.ok) {
      const msg = data?.error || `HTTP ${resp.status}`;
      return {ok: false, sid, erro: msg, authErro: resp.status === 401 || /NPSSO/i.test(msg)};
    }
    const toInt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
    let achs = Array.isArray(data.achs) ? data.achs.filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null) : [];
    const cur = ent || lerMapaConq(conquistasSync, sid) || {};
    if (!achs.length && toInt(cur.tot) > 0) {
      return {ok: false, sid, erro: 'Resposta vazia da PSN; lista atual preservada.', authErro: false};
    }
    /* Lista presente manda no tot: herdar cur.tot recriava o fantasma
       (tot maior que a lista completa) a cada import PSN. */
    const totBruto = achs.length
      ? Math.max(toInt(data.tot), achs.length)
      : Math.max(toInt(data.tot), toInt(cur.tot));
    const doneRaw = data.done != null ? toInt(data.done) : toInt(cur.done);
    const doneBruto = totBruto > 0 ? Math.min(doneRaw, totBruto) : doneRaw;
    const achsCur = Array.isArray(cur.achs) ? cur.achs : [];
    achs = alinharListaImportada(achsCur, achs);
    const renomeouPsn = achsCur.length > 0 && typeof listasAlinhadasRenomeio === 'function'
      && listasAlinhadasRenomeio(achsCur, achs);
    const bruto = {
      n: String(cur.n || nome),
      tot: totBruto,
      done: doneBruto,
      ult: renomeouPsn ? Math.floor(Date.now() / 1000) : toInt(data.ult || cur.ult),
      psn: 1,
      plat: String(cur.plat || 'PSN'),
      svc: String(data.svc || svc)
    };
    if (cur.img) bruto.img = String(cur.img);
    if (achs.length) bruto.achsStr = JSON.stringify(achs);
    if (achs.some(a => a && a[5] && a[7] === 'platinum') || cur.platina) bruto.platina = 1;
    let mesclado = bruto;
    if (cur && (cur.n || cur.tot || cur.done || cur.achs || cur.achsStr)) {
      const curSync = {...cur};
      if (Array.isArray(cur.achs) && cur.achs.length) curSync.achsStr = JSON.stringify(cur.achs);
      delete curSync.achs;
      mesclado = typeof mesclarEntradaConquista === 'function'
        ? mesclarEntradaConquistaCurada(curSync, bruto)
        : bruto;
    }
    const achsFinais = (typeof decodificarAchs === 'function' ? decodificarAchs(mesclado) : null) || achs;
    const doneCur = toInt(cur.done);
    const desbloqFinais = Array.isArray(achsFinais) ? achsFinais.filter(a => a && a[5]).length : 0;
    if (doneCur > 0 && (!Array.isArray(achsFinais) || !achsFinais.length || desbloqFinais === 0)) {
      return {ok: false, sid, erro: 'Lista zerada da PSN não substituiu progresso existente.', authErro: false};
    }
    if (achs.length && ((Array.isArray(cur.achs) && cur.achs.length) || cur.achsStr) && !listaImportadaAdotada(achs, achsFinais)) {
      return {ok: false, sid, erro: 'A lista nova da PSN não casou com a lista salva (identidades diferentes); nada foi importado para não inflar o total.', authErro: false};
    }
    if (achsCur.length && !desbloqueiosPreservadosImport(achsCur, achsFinais)) {
      return {ok: false, sid, erro: 'A lista nova da PSN perderia desbloqueios já salvos; nada foi importado para não perder progresso.', authErro: false};
    }
    return {ok: true, sid, novo: mesclado, achs: achsFinais};
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Tempo esgotado (PSN)' : (err?.message || 'rede');
    return {ok: false, sid, erro: msg, authErro: /NPSSO|401/i.test(msg)};
  }
}

async function puxarTrofeusPsnJogo(psnKey, abrirApos = false){
  const sid = String(psnKey || '');
  const workerUrl = String(conquistasCfg.psnWorker || '').trim().replace(/\/+$/, '');
  if (!workerUrl) {
    toast('Configure o Worker PlayStation nas configurações para ver os troféus.');
    return false;
  }
  const ent = lerMapaConq(conquistasMapaRaw(), sid);
  const nome = ent?.n || idPsnLimpo(sid);
  toast(`Carregando troféus de “${nome}”…`);
  const res = await buscarTrofeusPsnPorId(sid);
  if (!res.ok) {
    toast(`Erro ao carregar troféus PSN: ${res.erro || 'rede'}`);
    return false;
  }
  if (abrirApos && conquistasCfg.removidos && lerMapaConq(conquistasCfg.removidos, sid)) {
    delete conquistasCfg.removidos[sid];
    salvarConqCfg(false);
  }
  if (!steamLocal || typeof steamLocal !== 'object') steamLocal = {};
  const vivo = lerMapaConq(conquistasMapaRaw(), sid);
  let novoFinal = res.novo;
  let achsFinais = res.achs;
  if (vivo && typeof mesclarEntradaConquista === 'function') {
    const vivoSync = {...vivo};
    if (Array.isArray(vivo.achs) && vivo.achs.length) vivoSync.achsStr = JSON.stringify(vivo.achs);
    delete vivoSync.achs;
    novoFinal = mesclarEntradaConquistaCurada(vivoSync, res.novo);
    achsFinais = (typeof decodificarAchs === 'function' ? decodificarAchs(novoFinal) : null) || res.achs;
  }
  steamLocal[sid] = {...novoFinal, achs: achsFinais};
  delete steamLocal[sid].achsStr;
  invalidarCacheConquistas();
  await idbGravarSteam('localData', steamLocal);
  definirMapaConq(conquistasSync, sid, novoFinal);
  reconstruirConquistasSync(true);
  const platQtd = sincronizarPlatinadosConquistas(false);
  render();
  if (abrirApos) abrirConquistasDlg(sid);
  else if (document.getElementById('conqDlg')?.open && conqDlgUI.appId === sid) renderConquistasDlg();
  if (!platQtd) toast(`${res.novo.tot} troféus de “${res.novo.n}” carregados!`);
  return true;
}

function pendentesListaConquistas(){
  const mapa = conquistasMapa(false);
  const temWorkerPsn = Boolean(String(conquistasCfg.psnWorker || '').trim());
  const c = _conqPendentesCache;
  if (c && c.mapa === mapa && c.items === ITEMS && c.cfg === conquistasCfg && c.temWorkerPsn === temWorkerPsn) return c.fila;
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  const fila = [];
  for (const [appId, ent] of Object.entries(mapa)) {
    if (lerMapaConq(removidos, appId) || !ent || !Number(ent.tot || 0)) continue;
    const psn = ehJogoPsn(appId);
    const temLista = Array.isArray(ent.achs) && ent.achs.length > 0;
    const desbloqLista = temLista ? ent.achs.filter(a => a && a[5]).length : 0;
    const listaCompleta = temLista && ent.achs.length >= Number(ent.tot || 0)
      && desbloqLista >= Number(ent.done || 0);
    /* Lista PSN completa mas sem trophyId (pre-redeploy do Worker): entra
       na fila so pra completar a identidade — sem isto ela nunca chegava
       e os ocultos seguiam casando so por posicao. A trava do /health em
       carregarListasConquistasPendentes evita baixar de novo a toa
       enquanto o Worker antigo nao emite trophyId. */
    let semIdentidade = psn && listaCompleta
      && ent.achs.some(a => !identidadeConquista(a));
    if (semIdentidade) {
      /* Ja tentou com Worker novo e continua sem trophyId: fora da fila
         por 30 dias em vez de baixar pra sempre. */
      try {
        const tentativas = JSON.parse(localStorage.getItem('hub-psn-sem-trophyid-v1') || '{}');
        const em = Number(tentativas && tentativas[appId]) || 0;
        if (em && Date.now() - em < 30 * 24 * 3600 * 1000) semIdentidade = false;
      } catch {}
    }
    if (temLista && (!psn || listaCompleta) && !semIdentidade) continue;
    if (psn && !temWorkerPsn) continue;
    if (!psn && Number(ent.done || 0) > 0) continue;
    const jogo = jogoPorSteamId(appId);
    fila.push({
      appId,
      ehPsn: psn,
      soIdentidade: !!semIdentidade,
      nome: jogo ? jogo.t : (ent.n || `App ${appId}`),
      ult: Number(ent.ult || 0)
    });
  }
  // Jogos do catálogo já vinculados a Steam/PSN, mas que ainda não têm
  // nenhuma entrada nas conquistas, também entram na fila.
  const naFila = new Set(fila.map(x => x.appId));
  const ocultos = new Set(conquistasCfg.ocultos || []);
  for (const jogo of ITEMS) {
    if (jogo.c !== 'jogo') continue;
    for (const appId of idsConquistaDe(jogo)) {
      if (lerMapaConq(removidos, appId) || lerMapaConq(mapa, appId) || naFila.has(appId) || ocultos.has(appId)) continue;
      const psn = ehJogoPsn(appId);
      if (psn && !temWorkerPsn) continue;
      naFila.add(appId);
      fila.push({appId, ehPsn: psn, nome: jogo.t, ult: 0});
    }
  }
  fila.sort((a, b) => b.ult - a.ult || cmpOrd(a.nome, b.nome));
  _conqPendentesCache = {mapa, items: ITEMS, cfg: conquistasCfg, temWorkerPsn, fila};
  return fila;
}

async function carregarListasConquistasPendentes(silenciosoSeVazio = false, silenciosoFinal = false){
  if (conqLoteInfo.ativo) return 0;
  let fila = pendentesListaConquistas();
  if (!fila.length) {
    if (!silenciosoSeVazio) toast('Todas as listas de conquistas e ícones já estão carregadas!');
    return 0;
  }
  /* Pendente so de identidade PSN: so baixa se o Worker ja emite
     trophyId (/health anuncia "trophy-id"); com Worker antigo seria
     baixar todas as listas completas de novo sem ganhar nada. */
  if (fila.some(x => x.soIdentidade)) {
    let workerComTrophyId = false;
    const rawWorker = String(conquistasCfg.psnWorker || '').trim().replace(/\/+$/, '');
    const workerUrl = typeof urlWorkerSegura === 'function' ? urlWorkerSegura(rawWorker) : rawWorker;
    if (workerUrl) {
      try {
        const {resp, data} = await fetchJsonComTimeout(`${workerUrl}/health`,
          {method: 'GET', mode: 'cors', cache: 'no-store', headers: headersPsnWorker(workerUrl)}, 8000);
        workerComTrophyId = !!(resp.ok && data && Array.isArray(data.features)
          && data.features.includes('trophy-id'));
      } catch {}
    }
    if (!workerComTrophyId) {
      fila = fila.filter(x => !x.soIdentidade);
      if (!fila.length) {
        conqLoteInfo = {ativo: false, atual: 0, total: 0, ok: 0, falhas: 0, nomeAtual: '', cancelar: false};
        if (!silenciosoSeVazio) toast('Listas PSN completas, mas o Worker ainda não emite trophyId. Reimplante o psn-worker.js na Cloudflare e sincronize de novo.');
        return 0;
      }
    }
  }
  conqLoteInfo = {ativo: true, atual: 0, total: fila.length, ok: 0, falhas: 0, nomeAtual: fila[0].nome, cancelar: false};
  renderControlesConquistas();
  if (st.cat === 'conquistas') renderConquistas();
  if (!steamLocal || typeof steamLocal !== 'object') steamLocal = {};
  let idx = 0;
  let abortadoAuth = false;
  const passoRender = fila.length <= 6 ? 1 : 2;
  const worker = async (atrasoMs = 0) => {
    if (atrasoMs) await new Promise(r => setTimeout(r, atrasoMs));
    while (!conqLoteInfo.cancelar && !abortadoAuth) {
      const myIdx = idx++;
      if (myIdx >= fila.length) break;
      const item = fila[myIdx];
      conqLoteInfo.nomeAtual = item.nome;
      if (item.ehPsn) {
        const res = await buscarTrofeusPsnPorId(item.appId);
        if (res.ok) {
          const vivo = conquistasMapaRaw()[item.appId];
          let novoFinal = res.novo, achsFinais = res.achs;
          if (vivo && typeof mesclarEntradaConquista === 'function') {
            const vivoSync = {...vivo};
            if (Array.isArray(vivo.achs) && vivo.achs.length) vivoSync.achsStr = JSON.stringify(vivo.achs);
            delete vivoSync.achs;
            novoFinal = mesclarEntradaConquistaCurada(vivoSync, res.novo);
            achsFinais = (typeof decodificarAchs === 'function' ? decodificarAchs(novoFinal) : null) || res.achs;
          }
          steamLocal[item.appId] = {...novoFinal, achs: achsFinais};
          delete steamLocal[item.appId].achsStr;
          definirMapaConq(conquistasSync, item.appId, novoFinal);
          if (item.soIdentidade && Array.isArray(achsFinais)
              && achsFinais.some(a => !identidadeConquista(a))) {
            try {
              const tentativas = JSON.parse(localStorage.getItem('hub-psn-sem-trophyid-v1') || '{}');
              tentativas[item.appId] = Date.now();
              localStorage.setItem('hub-psn-sem-trophyid-v1', JSON.stringify(tentativas));
            } catch {}
          }
          conqLoteInfo.ok++;
        } else {
          conqLoteInfo.falhas++;
          if (res.authErro) abortadoAuth = true;
        }
      } else {
        const res = await importarConquistasSteamOnline(item.appId, item.nome, null, true);
        if (res.ok) conqLoteInfo.ok++;
        else conqLoteInfo.falhas++;
      }
      conqLoteInfo.atual++;
      if (conqLoteInfo.atual % 4 === 0) idbGravarSteam('localData', steamLocal);
      if (conqLoteInfo.atual % passoRender === 0 && st.cat === 'conquistas') renderConquistas();
      if (!conqLoteInfo.cancelar && !abortadoAuth && idx < fila.length) {
        await new Promise(r => setTimeout(r, 140));
      }
    }
  };
  try {
    await Promise.all([worker(0), fila.length > 1 ? worker(140) : Promise.resolve()]);
  } finally {
    const cancelado = conqLoteInfo.cancelar;
    const carregados = conqLoteInfo.ok;
    const falhas = conqLoteInfo.falhas;
    await idbGravarSteam('localData', steamLocal);
    /* steamLocal foi mutado no lugar durante o lote: invalida o cache
       do mapa ANTES de reconstruir, senao a reconstrucao usa o mapa
       obsoleto de antes do lote. */
    invalidarCacheConquistas();
    reconstruirConquistasSync(true);
    sincronizarPlatinadosConquistas(silenciosoFinal);
    conqLoteInfo.ativo = false;
    atualizarStatusSteamUI();
    atualizarStatusPsnUI();
    renderControlesConquistas();
    render();
    if (silenciosoFinal && !abortadoAuth) {
      // Quem chamou (sincronização universal) mostra o resumo final.
    } else if (abortadoAuth) {
      toast('NPSSO expirado no Worker PSN. Atualize o NPSSO em Configurações → Conquistas.');
    } else if (cancelado) {
      toast(`Busca interrompida. ${carregados} jogo${carregados === 1 ? '' : 's'} salvo${carregados === 1 ? '' : 's'}.`);
    } else if (carregados > 0) {
      toast(`${carregados} jogo${carregados === 1 ? '' : 's'} carregado${carregados === 1 ? '' : 's'} com conquistas e ícones!${falhas ? ` (${falhas} indisponíve${falhas === 1 ? 'l' : 'is'})` : ''}`);
    } else if (falhas > 0) {
      toast('Não foi possível carregar as conquistas pendentes agora.');
    }
  }
  return conqLoteInfo.ok;
}

function atualizarBotaoUniversalConquistas(){
  const btn = document.getElementById('conqUniversalBtn');
  if (!btn) return;
  const ocupado = Boolean(conqUniversalInfo.ativo || steamScanInfo.lendo || psnScanInfo.lendo || conqLoteInfo.ativo);
  btn.disabled = ocupado;
  btn.classList.toggle('is-busy', ocupado);
  const rotulo = btn.querySelector('span');
  if (rotulo) {
    rotulo.textContent = conqUniversalInfo.ativo
      ? (conqUniversalInfo.etapa || 'Sincronizando…')
      : 'Sincronização universal';
  }
  btn.title = conqUniversalInfo.ativo
    ? 'Sincronização universal em andamento…'
    : 'Sincronizar conquistas da Steam e da PlayStation de todos os jogos';
  btn.setAttribute('aria-label', btn.title);
}

// Um botão pra tudo: relê a pasta da Steam (todos os jogos), sincroniza os
// títulos da PlayStation pelo Worker e carrega as listas que faltam
// (Steam sem lista e troféus PSN), incluindo jogos do catálogo já vinculados
// que ainda não tinham entrada nas conquistas. No fim, reconstrói a versão
// sincronizada e mostra um resumo do que aconteceu em cada serviço.
async function sincronizacaoUniversalConquistas(){
  if (conqUniversalInfo.ativo || steamScanInfo.lendo || psnScanInfo.lendo || conqLoteInfo.ativo) return;
  conqUniversalInfo = {ativo: true, etapa: 'Sincronizando…'};
  atualizarBotaoUniversalConquistas();
  renderControlesConquistas();
  if (st.cat === 'conquistas') renderConquistas();
  const resultados = [];
  const definirEtapa = etapa => {
    conqUniversalInfo.etapa = etapa;
    atualizarBotaoUniversalConquistas();
    renderControlesConquistas();
    if (st.cat === 'conquistas') renderConquistas();
  };
  try {
    // 1) Steam: pasta local com o estado real de desbloqueio de todos os jogos.
    definirEtapa('Sincronizando Steam…');
    if (steamDirHandle) {
      if (steamPermEstado === 'prompt') {
        try {
          const p = await steamDirHandle.requestPermission({mode: 'read'});
          steamPermEstado = p === 'granted' ? 'granted' : 'prompt';
        } catch { steamPermEstado = 'prompt'; }
      }
      if (steamPermEstado === 'granted') {
        await escanearPastaSteam(steamDirHandle, true);
        resultados.push(steamScanInfo.erro
          ? `Steam: ${steamScanInfo.erro}`
          : `Steam: ${steamScanInfo.jogos} ${steamScanInfo.jogos === 1 ? 'jogo' : 'jogos'}`);
      } else {
        resultados.push('Steam: permissão da pasta recusada');
      }
    } else if ('showDirectoryPicker' in window) {
      await conectarPastaSteam();
      resultados.push(steamDirHandle && !steamScanInfo.erro
        ? `Steam: ${steamScanInfo.jogos} ${steamScanInfo.jogos === 1 ? 'jogo' : 'jogos'}`
        : 'Steam: pasta não conectada');
    } else {
      resultados.push('Steam: sincronize pelo PC (pasta local)');
    }

    // 2) PlayStation: títulos e progresso pelo Worker.
    definirEtapa('Sincronizando PlayStation…');
    if (conquistasCfg.psnWorker) {
      const okPsn = await sincronizarPSN(true);
      resultados.push(okPsn
        ? `PlayStation: ${psnScanInfo.jogos} ${psnScanInfo.jogos === 1 ? 'jogo' : 'jogos'}`
        : `PlayStation: ${psnScanInfo.erro || 'falha ao sincronizar'}`);
    } else {
      resultados.push('PlayStation: Worker não configurado');
    }

    // 3) Listas que faltam: definições/ícones da Steam e troféus PSN de
    // todos os jogos pendentes, inclusive vinculados sem entrada ainda.
    const pendQtd = pendentesListaConquistas().length;
    if (pendQtd) {
      definirEtapa(`Carregando listas (${pendQtd})…`);
      await carregarListasConquistasPendentes(true, true);
      const {ok, falhas, cancelar} = conqLoteInfo;
      resultados.push(cancelar
        ? `Listas: interrompido (${ok} carregadas)`
        : `Listas: ${ok} carregada${ok === 1 ? '' : 's'}${falhas ? `, ${falhas} falha${falhas === 1 ? '' : 's'}` : ''}`);
    }

    reconstruirConquistasSync(true);
    const platQtd = sincronizarPlatinadosConquistas(true);
    if (platQtd) resultados.push(`${platQtd} ${platQtd === 1 ? 'jogo marcado' : 'jogos marcados'} como Platinado`);
    atualizarStatusSteamUI();
    atualizarStatusPsnUI();
    render();
    toast(`Sincronização universal concluída · ${resultados.join(' · ')}`);
    const toastEl = document.getElementById('toast');
    if (toastEl && typeof toast._t !== 'undefined') {
      clearTimeout(toast._t);
      toast._t = setTimeout(() => toastEl.classList.remove('on'), 7000);
    }
  } finally {
    conqUniversalInfo = {ativo: false, etapa: ''};
    atualizarBotaoUniversalConquistas();
    renderControlesConquistas();
    if (st.cat === 'conquistas') renderConquistas();
  }
}

function desconectarPSN(){
  conquistasCfg.psnWorker = '';
  conquistasCfg.psnKey = '';
  if (typeof definirOrigemPendenteWorker === 'function') definirOrigemPendenteWorker();
  try {
    localStorage.removeItem(PSN_KEY_STORAGE);
    localStorage.removeItem(PSN_LAST_SYNC_KEY);
  } catch {}
  const uInp = document.getElementById('psn-worker-url');
  const kInp = document.getElementById('psn-worker-key');
  if (uInp) uInp.value = '';
  if (kInp) kInp.value = '';
  psnScanInfo = {lendo: false, ultimoEm: 0, jogos: 0, erro: ''};
  salvarConqCfg(true);
  atualizarStatusSteamUI();
  atualizarStatusPsnUI();
  render();
  toast('Worker PlayStation desconectado. Os jogos salvos continuam na lista.');
}

let addConqCtx = {jogoKey: null, buscando: false, importando: false};
function setStatusAddConq(msg){
  const el = document.getElementById('addConqStatus');
  if (el) el.textContent = msg || '';
}
function renderResultadosAddConq(termo, items){
  const listEl = document.getElementById('addConqLista');
  if (!listEl) return;
  const q = String(termo || '').trim();
  const ehId = /^\d{2,10}$/.test(q);
  const cards = [];
  if (ehId) {
    cards.push(`<button type="button" class="add-conq-item" data-add-conq-app="${esc(q)}" data-add-conq-nome="">
      <div class="add-conq-info"><b>Puxar diretamente AppID ${esc(q)}</b><small>Carregar lista de conquistas da Steam por AppID</small></div>
      <span class="add-conq-cta">Importar →</span>
    </button>`);
  }
  (items || []).forEach(it => {
    if (ehId && it.id === q) return;
    cards.push(`<button type="button" class="add-conq-item" data-add-conq-app="${esc(it.id)}" data-add-conq-nome="${esc(it.name)}">
      ${it.img ? `<img class="add-conq-img" src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      <div class="add-conq-info"><b>${esc(it.name)}</b><small>AppID ${esc(it.id)}</small></div>
      <span class="add-conq-cta">Puxar conquistas →</span>
    </button>`);
  });
  listEl.innerHTML = cards.join('') || '<p class="hint">Nenhum jogo encontrado na Steam.</p>';
}
async function executarBuscaAddConq(){
  const inp = document.getElementById('addConqBusca');
  const goBtn = document.getElementById('addConqGo');
  const q = (inp?.value || '').trim();
  if (!q || addConqCtx.buscando) return;
  if (/^\d{2,10}$/.test(q)) {
    renderResultadosAddConq(q, []);
    setStatusAddConq(`AppID ${q} pronto para importar. Clique abaixo para puxar as conquistas.`);
    return;
  }
  addConqCtx.buscando = true;
  if (goBtn) goBtn.disabled = true;
  setStatusAddConq('Buscando jogos na loja da Steam…');
  try {
    const res = await pesquisarJogosSteamOnline(q);
    renderResultadosAddConq(q, res);
    setStatusAddConq(res.length ? 'Escolha o jogo para importar as conquistas:' : 'Nenhum resultado na Steam. Tente o AppID numérico.');
  } catch (err) {
    setStatusAddConq(`Erro ao buscar na Steam (${err?.message || 'rede'}). Você também pode digitar o AppID direto.`);
  } finally {
    addConqCtx.buscando = false;
    if (goBtn) goBtn.disabled = false;
  }
}
let bannerConqAppId = null;
let bannerConqPrevSeq = 0;

function atualizarPreviewBannerConq(urlRaw, appId){
  const sid = String(appId || '');
  const prev = document.getElementById('bannerConqPrev');
  const bg = document.getElementById('bannerConqBg');
  const fg = document.getElementById('bannerConqFg');
  if (!prev || !bg || !fg) return;
  const digitada = String(urlRaw || '').trim();
  const jogo = sid ? jogoPorSteamId(sid) : null;
  const manualSalvo = (conquistasCfg?.banners && lerMapaConq(conquistasCfg.banners, sid)) || '';
  const autoUrls = sid ? urlsBannerSteam(sid, jogo).filter(u => u !== manualSalvo) : [];
  const urls = /^https?:\/\//i.test(digitada) ? [digitada] : (!digitada ? autoUrls : []);
  const seq = ++bannerConqPrevSeq;
  prev.classList.remove('has-img');
  if (!urls.length) {
    fg.onload = null; fg.onerror = null;
    fg.removeAttribute('src'); bg.removeAttribute('src');
    return;
  }
  const tentar = idx => {
    if (seq !== bannerConqPrevSeq) return;
    if (idx >= urls.length) {
      prev.classList.remove('has-img');
      fg.removeAttribute('src'); bg.removeAttribute('src');
      return;
    }
    const u = urls[idx];
    fg.onload = () => {
      if (seq !== bannerConqPrevSeq) return;
      bg.style.visibility = '';
      bg.src = u;
      prev.classList.add('has-img');
    };
    fg.onerror = () => tentar(idx + 1);
    fg.src = u;
  };
  tentar(0);
}

function abrirBannerConqDlg(appId){
  const sid = String(appId || '');
  const ent = lerMapaConq(conquistasMapa(true), sid);
  const dlg = document.getElementById('bannerConqDlg');
  if (!ent || !dlg) return;
  bannerConqAppId = sid;
  const jogo = jogoPorSteamId(sid);
  const nome = jogo ? jogo.t : (ent.n || `App ${sid}`);
  const salvo = (conquistasCfg?.banners && lerMapaConq(conquistasCfg.banners, sid)) || '';
  const sub = document.getElementById('banner-conq-sub');
  const ini = document.getElementById('bannerConqIni');
  const inp = document.getElementById('bannerConqUrl');
  const errEl = document.getElementById('bannerConqErro');
  const resetBtn = document.getElementById('bannerConqReset');
  if (sub) sub.textContent = `${nome} · ${ehJogoPsn(sid) ? `${ent.plat || 'PSN'} · ${idPsnLimpo(sid)}` : `AppID ${sid}`}`;
  if (ini) ini.textContent = nome.charAt(0).toUpperCase();
  if (inp) inp.value = salvo;
  if (errEl) errEl.textContent = '';
  if (resetBtn) resetBtn.hidden = !salvo;
  atualizarPreviewBannerConq(salvo, sid);
  if (!dlg.open) dlg.showModal();
  setTimeout(() => { inp?.focus(); inp?.select(); }, 60);
}

function definirBannerConqManual(appId, urlRaw){
  const sid = String(appId || '');
  const url = String(urlRaw || '').trim();
  const errEl = document.getElementById('bannerConqErro');
  if (url && !/^https?:\/\//i.test(url)) {
    if (errEl) errEl.textContent = 'Informe um link válido começando com https:// ou http://.';
    return false;
  }
  if (!conquistasCfg.banners || typeof conquistasCfg.banners !== 'object' || Array.isArray(conquistasCfg.banners)) {
    conquistasCfg.banners = {};
  }
  if (url) definirMapaConq(conquistasCfg.banners, sid, url);
  else delete conquistasCfg.banners[sid];
  salvarConqCfg(true);
  const dlg = document.getElementById('bannerConqDlg');
  if (dlg?.open) fecharDialogo(dlg);
  render();
  feedbackUI('tap');
  toast(url ? 'Banner manual salvo.' : 'Banner automático restaurado.');
  return true;
}

function abrirAddConqDlg(jogoKey = null){
  addConqCtx = {jogoKey: jogoKey || null, buscando: false, importando: false};
  const j = jogoKey ? ITEMS.find(x => x.key === jogoKey) : null;
  const sub = document.getElementById('add-conq-sub');
  if (sub) sub.textContent = j
    ? `Vincular e importar conquistas da Steam para “${j.t}”.`
    : 'Pesquise pelo nome do jogo ou informe o AppID da Steam.';
  const inp = document.getElementById('addConqBusca');
  const listEl = document.getElementById('addConqLista');
  if (listEl) listEl.innerHTML = '';
  setStatusAddConq('');
  if (inp) inp.value = j ? j.t : '';
  const dlg = document.getElementById('addConqDlg');
  if (dlg && !dlg.open) dlg.showModal();
  if (j && j.t) executarBuscaAddConq();
  else setTimeout(() => inp?.focus(), 60);
}
async function puxarConquistasParaJogo(appId, jogoKey = null, btn = null){
  const sid = String(appId || '').replace(/\D+/g, '');
  if (!sid) return abrirAddConqDlg(jogoKey);
  const j = jogoKey ? ITEMS.find(x => x.key === jogoKey) : jogoPorSteamId(sid);
  const txtOrig = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Buscando…'; }
  else toast(`Buscando conquistas da Steam (AppID ${sid})…`);
  const res = await importarConquistasSteamOnline(sid, j?.t || '', j ? j.key : null);
  if (btn) { btn.disabled = false; btn.textContent = txtOrig; }
  if (!res.ok) return toast(res.msg);
  if (res.done === 0) conqUI.editando = true;
  feedbackUI('tap');
  toast(`${res.tot} conquistas de “${res.nome}” carregadas!`);
  abrirConquistasDlg(res.appId);
}

function conquistasEntriesBase(incluirOcultos = false){
  const mapa = conquistasMapa(incluirOcultos);
  const c = _conqEntriesCache[incluirOcultos ? 'com' : 'sem'];
  if (c && c.mapa === mapa && c.items === ITEMS) return c.entries;
  const ocultosSet = new Set(conquistasCfg.ocultos || []);
  const entries = Object.entries(mapa).map(([appId, ent]) => {
    const jogo = jogoPorSteamId(appId);
    const tot = Number(ent.tot || 0);
    const done = Number(ent.done || 0);
    const pct = tot ? Math.round((done / tot) * 100) : 0;
    const faltam = Math.max(0, tot - done);
    const eh100 = tot > 0 && done >= tot;
    const plat = ehPlatinadoConq(ent);
    return {appId, ent, jogo, pct, faltam, eh100, plat, oculto: ocultosSet.has(appId), nome: jogo ? jogo.t : (ent.n || `App ${appId}`), outros: []};
  });
  _conqEntriesCache[incluirOcultos ? 'com' : 'sem'] = {mapa, items: ITEMS, entries};
  return entries;
}

function conquistasEntriesAgrupadas(entries, mapaOpt){
  const mapa = mapaOpt || conquistasMapa(true);
  const c = _conqAgrupadasCache;
  if (c && c.entries === entries && c.mapa === mapa) return c.out;
  const grupos = new Map();
  for (const e of entries) {
    if (!e.jogo) continue;
    const k = e.jogo.key;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(e);
  }
  const escolhidoPorJogo = new Map();
  grupos.forEach((arr, k) => {
    if (arr.length === 1) {
      escolhidoPorJogo.set(k, {...arr[0], outros: []});
      return;
    }
    const jogo = arr[0].jogo;
    const prioId = idPrincipalConquistaDe(jogo, mapa);
    const prim = arr.find(x => x.appId === prioId) || arr[0];
    const outros = arr.filter(x => x.appId !== prim.appId);
    escolhidoPorJogo.set(k, {...prim, outros});
  });
  const out = [];
  const vistos = new Set();
  for (const e of entries) {
    if (!e.jogo) {
      out.push({...e, outros: []});
      continue;
    }
    if (vistos.has(e.jogo.key)) continue;
    vistos.add(e.jogo.key);
    out.push(escolhidoPorJogo.get(e.jogo.key));
  }
  _conqAgrupadasCache = {entries, mapa, out};
  return out;
}

function renderControlesConquistas(){
  const qtdOcultos = (conquistasCfg.ocultos || []).length;
  if (conqUI.filtro === 'ocultos' && !qtdOcultos) conqUI.filtro = 'todas';
  const baseVisRaw = conquistasEntriesBase(false);
  const baseVis = conquistasEntriesAgrupadas(baseVisRaw);
  const qtdPsn = baseVisRaw.filter(x => ehJogoPsn(x.appId)).length;
  const qtdSteam = baseVisRaw.length - qtdPsn;
  if ((conqUI.filtro === 'psn' || conqUI.filtro === 'steam') && !qtdPsn) conqUI.filtro = 'todas';
  const fSel = document.getElementById('conqFiltroSel');
  if (fSel) {
    const opts = [
      ['todas', 'Todos', null, baseVis.length],
      ['vinculados', 'Vinculados', 'var(--jogo)', baseVis.filter(x => !!x.jogo).length],
      ['semvinc', 'Sem vínculo', 'var(--ink-3)', baseVis.filter(x => !x.jogo).length],
      ['quase', 'Quase lá (75%+)', 'var(--plat)', baseVis.filter(x => x.pct >= 75 && !x.plat).length],
      ['progresso', 'Em andamento', 'var(--av)', baseVis.filter(x => x.ent.done > 0 && !x.plat).length],
      ['completos', 'Platinados', '#b9d5ff', baseVis.filter(x => x.plat).length]
    ];
    if (qtdPsn > 0) {
      opts.push(['steam', 'Steam', 'var(--jogo)', qtdSteam]);
      opts.push(['psn', 'PlayStation', '#3b82f6', qtdPsn]);
    }
    if (qtdOcultos) opts.push(['ocultos', 'Ocultos', null, qtdOcultos]);
    fSel.innerHTML = opts.map(([k, l, cor, n]) =>
      `<option value="${k}" data-cnt="${n}"${cor ? ` data-cor="${esc(cor)}"` : ''}${k === conqUI.filtro ? ' selected' : ''}>${esc(l)}</option>`
    ).join('');
    fSel.value = conqUI.filtro;
    sincronizarSelect(fSel);
  }
  const busca = document.getElementById('conqListaBusca');
  if (busca && busca.value !== conqUI.q) busca.value = conqUI.q;
  const ordSel = document.getElementById('conqListaOrd');
  if (ordSel) {
    ordSel.value = conqUI.ord;
    sincronizarSelect(ordSel);
  }
  const dirBtn = document.getElementById('conqListaDir');
  if (dirBtn) dirBtn.textContent = conqUI.dir === 'asc' ? '↑ Crescente' : '↓ Decrescente';
  const limparBtn = document.getElementById('conqListaLimpar');
  if (limparBtn) limparBtn.disabled = !(conqUI.q || conqUI.filtro !== 'todas' || conqUI.ord !== 'recentes' || conqUI.dir !== 'desc');
  const syncBtn = document.getElementById('conqSyncBtn');
  if (syncBtn) {
    const temPsn = Boolean(conquistasCfg.psnWorker);
    const pendQtd = pendentesListaConquistas().length;
    const ocupado = Boolean(conqUniversalInfo.ativo || steamScanInfo.lendo || psnScanInfo.lendo || conqLoteInfo.ativo);
    syncBtn.classList.toggle('is-mobile-on', temPsn || pendQtd > 0);
    syncBtn.classList.toggle('is-busy', ocupado);
    syncBtn.disabled = ocupado;
    const ultTs = Math.max(steamScanInfo.ultimoEm || 0, psnScanInfo.ultimoEm || 0);
    const horaSync = ultTs ? new Date(ultTs).toLocaleTimeString('pt-BR', {timeStyle:'short'}) : '';
    const sufixoPend = pendQtd > 0 ? ` e carregar ${pendQtd} pendente${pendQtd === 1 ? '' : 's'}` : '';
    if (conqLoteInfo.ativo) {
      syncBtn.title = `Carregando conquistas e ícones (${conqLoteInfo.atual}/${conqLoteInfo.total})…`;
    } else if (steamDirHandle && temPsn) {
      syncBtn.title = horaSync ? `Atualizado às ${horaSync} · sincronizar Steam/PSN${sufixoPend}` : `Sincronizar Steam e PlayStation${sufixoPend}`;
    } else if (temPsn) {
      syncBtn.title = horaSync ? `PSN atualizada às ${horaSync} · sincronizar${sufixoPend}` : `Sincronizar troféus PlayStation${sufixoPend}`;
    } else if (pendQtd > 0) {
      syncBtn.title = steamDirHandle
        ? (horaSync ? `Atualizado às ${horaSync} · sincronizar${sufixoPend}` : `Sincronizar Steam${sufixoPend}`)
        : `Carregar conquistas e ícones (${pendQtd} pendente${pendQtd === 1 ? '' : 's'})`;
    } else {
      syncBtn.title = steamDirHandle
        ? (horaSync ? `Atualizado às ${horaSync} · clicar para sincronizar` : 'Sincronizar conquistas Steam')
        : ('showDirectoryPicker' in window ? 'Conectar pasta Steam' : 'Importar pasta Steam');
    }
    syncBtn.setAttribute('aria-label', syncBtn.title);
  }
  atualizarBotaoUniversalConquistas();
  atualizarStatusPsnUI();
}

function linkIndSVG(vinculado){
  if (vinculado) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
}

const CONQ_LOTE = 120;
let conqLimite = CONQ_LOTE, conqAssinatura = '';
typeof registrarLoteInfinito === 'function' && registrarLoteInfinito('conquistas', () => { conqLimite += CONQ_LOTE; renderConquistas(); });
typeof registrarLoteInfinito === 'function' && registrarLoteInfinito('conquistas-dlg', () => {
  if (!conqDlgUI.appId || !document.getElementById('conqDlg')?.open) return;
  conqDlgUI.limite = (conqDlgUI.limite || 240) + 240;
  renderConquistasDlg(true);
});
function renderConquistas(){
  const grid = document.getElementById('grid');
  if (!grid) return;
  const qtdOcultos = (conquistasCfg.ocultos || []).length;
  if (conqUI.filtro === 'ocultos' && !qtdOcultos) conqUI.filtro = 'todas';
  const entriesRaw = conquistasEntriesBase(conqUI.filtro === 'ocultos');
  const temPsn = entriesRaw.some(x => ehJogoPsn(x.appId));
  if ((conqUI.filtro === 'psn' || conqUI.filtro === 'steam') && !temPsn) conqUI.filtro = 'todas';
  const usarBruto = conqUI.filtro === 'steam' || conqUI.filtro === 'psn' || conqUI.filtro === 'ocultos' || conqUI.filtro === 'semvinc';
  const entries = usarBruto ? entriesRaw : conquistasEntriesAgrupadas(entriesRaw);
  let filtrados = entries.filter(x => {
    if (conqUI.filtro === 'vinculados' && !x.jogo) return false;
    if (conqUI.filtro === 'semvinc' && x.jogo) return false;
    if (conqUI.filtro === 'quase' && !(x.pct >= 75 && !x.plat)) return false;
    if (conqUI.filtro === 'progresso' && !(x.ent.done > 0 && !x.plat)) return false;
    if (conqUI.filtro === 'completos' && !x.plat) return false;
    if (conqUI.filtro === 'steam' && ehJogoPsn(x.appId)) return false;
    if (conqUI.filtro === 'psn' && !ehJogoPsn(x.appId)) return false;
    if (conqUI.filtro === 'ocultos' && !x.oculto) return false;
    const q = conqUI.q.trim();
    if (q) return casaTexto(x.nome, q) || (x.ent.n && casaTexto(x.ent.n, q)) || x.appId.toLowerCase().includes(q.toLowerCase());
    return true;
  });
  const mult = conqUI.dir === 'asc' ? 1 : -1;
  filtrados.sort((a, b) => {
    if (conqUI.ord === 'nome') return cmpOrd(a.nome, b.nome) * mult;
    if (conqUI.ord === 'progresso') return ((a.pct - b.pct) || (a.ent.done - b.ent.done)) * mult || cmpOrd(a.nome, b.nome);
    if (conqUI.ord === 'faltam') {
      const aDone = a.plat ? 1 : 0, bDone = b.plat ? 1 : 0;
      if (aDone !== bDone) return (aDone - bDone) * mult;
      return ((a.faltam - b.faltam) || (b.pct - a.pct)) * mult || cmpOrd(a.nome, b.nome);
    }
    return ((a.ent.ult || 0) - (b.ent.ult || 0)) * mult || cmpOrd(a.nome, b.nome);
  });

  let doneVis = 0, totVis = 0;
  filtrados.forEach(x => { doneVis += Number(x.ent.done || 0); totVis += Number(x.ent.tot || 0); });
  const countEl = document.getElementById('count');
  if (countEl) {
    countEl.textContent = `${filtrados.length} ${filtrados.length === 1 ? 'jogo' : 'jogos'}${totVis ? ` · ${doneVis}/${totVis} conquistas` : ''}`;
  }

  const temApi = 'showDirectoryPicker' in window;
  const ehMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let bannerHtml = '';
  if (conqLoteInfo.ativo) {
    const pctLote = conqLoteInfo.total ? Math.round((conqLoteInfo.atual / conqLoteInfo.total) * 100) : 0;
    const subLote = conqLoteInfo.cancelar ? 'Finalizando os atuais…' : (conqLoteInfo.nomeAtual || 'Buscando listas e ícones…');
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>Carregando conquistas e ícones (${conqLoteInfo.atual}/${conqLoteInfo.total})</b><small>${esc(subLote)}</small></div><div class="keys-actions"><div class="group"><button class="btn" type="button" data-conq-lote-cancelar${conqLoteInfo.cancelar ? ' disabled' : ''}>${conqLoteInfo.cancelar ? 'Parando…' : 'Cancelar'}</button></div></div><div class="conq-banner-bar"><i style="width:${pctLote}%"></i></div></div>`;
  } else if (conqUniversalInfo.ativo) {
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>Sincronização universal</b><small>${esc(conqUniversalInfo.etapa || 'Sincronizando Steam e PlayStation…')}</small></div></div>`;
  } else if (psnScanInfo.lendo) {
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>Sincronizando troféus PlayStation…</b><small>Consultando sua lista na PSN pelo Worker.</small></div></div>`;
  } else if (steamScanInfo.lendo) {
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>Sincronizando conquistas…</b><small>Lendo UserGameStats em D:\\Steam.</small></div></div>`;
  } else if (temApi && steamPermEstado === 'prompt') {
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>Pasta Steam aguardando autorização</b><small>Clique ao lado para reativar a leitura automática no F5.</small></div><div class="keys-actions"><div class="group"><button class="btn" type="button" data-conq-conectar>Reautorizar pasta</button></div></div></div>`;
  } else if (!entries.length && conqUI.filtro === 'todas' && !conqUI.q.trim()) {
    const tit = (!temApi && ehMobile) ? 'Conquistas sincronizadas' : (temApi ? 'Conecte sua pasta Steam' : 'Importe sua pasta Steam');
    const sub = (!temApi && ehMobile)
      ? 'Conecte a pasta Steam no computador com sua conta sincronizada.'
      : (temApi
        ? 'Selecione D:\\Steam\\appcache\\stats uma vez para atualizar sozinho a cada F5.'
        : 'Selecione D:\\Steam\\appcache\\stats para importar. Para F5 automático no Brave, ative brave://flags/#file-system-access-api.');
    const btnConectar = (!temApi && ehMobile) ? '' : `<button class="btn" type="button" data-conq-conectar>${temApi ? 'Conectar pasta Steam' : 'Importar pasta Steam'}</button>`;
    const btn = `<div class="keys-actions"><div class="group">${btnConectar}<button class="btn" type="button" data-conq-add>Buscar por nome / AppID</button></div></div>`;
    bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>${esc(tit)}</b><small>${esc(sub)}</small></div>${btn}</div>`;
  } else if (conqUI.filtro === 'semvinc') {
    const candsAuto = candidatosAutoVincConquistas();
    if (candsAuto.length) {
      bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>${candsAuto.length} ${candsAuto.length === 1 ? 'jogo compatível encontrado' : 'jogos compatíveis encontrados'}</b><small>Mesmo nome exato no catálogo e sem vínculo ainda.</small></div><div class="keys-actions"><div class="group"><button class="btn" type="button" data-conq-autovinc>Auto-vincular (${candsAuto.length})</button></div></div></div>`;
    }
  }
  if (!bannerHtml) {
    const pend = pendentesListaConquistas();
    if (pend.length) {
      const soIdent = pend.every(x => x.soIdentidade);
      bannerHtml = `<div class="conq-banner"><div class="conq-banner-txt"><b>${pend.length} ${soIdent
        ? (pend.length === 1 ? 'jogo PSN sem trophyId nas conquistas' : 'jogos PSN sem trophyId nas conquistas')
        : (pend.length === 1 ? 'jogo sem lista de conquistas e ícones' : 'jogos sem lista de conquistas e ícones')}</b><small>${soIdent
        ? 'Carregue uma vez para completar a identidade dos troféus (requer o Worker atualizado).'
        : 'Carregue tudo de uma vez para exibir os ícones nos cards e abrir na hora.'}</small></div><div class="keys-actions"><div class="group"><button class="btn" type="button" data-conq-carregar-todos>Carregar todos (${pend.length})</button></div></div></div>`;
    }
  }

  const assinatura = [conqUI.filtro, conqUI.q, conqUI.ord, conqUI.dir].join('|');
  if (assinatura !== conqAssinatura) { conqAssinatura = assinatura; conqLimite = CONQ_LOTE; }
  const visiveis = filtrados.slice(0, conqLimite);
  const restantesConq = filtrados.length - visiveis.length;
  const cardsHtml = filtrados.length ? `<div class="conq-rows">${visiveis.map(({appId, ent, jogo, pct, faltam, eh100, plat, oculto, nome, outros}) => {
    const ehPsn = ehJogoPsn(appId);
    const capas = urlsBannerSteam(appId, jogo);
    const imgSrc = capas[0] || '';
    const imgFbs = capas.slice(1).join('|');
    const temLista = Array.isArray(ent.achs) && ent.achs.length > 0;
    const ultStr = ent.ult ? fmtDataUnix(ent.ult) : '';
    const subBits = [];
    if (ehPsn) subBits.push(`<span>${esc(ent.plat || 'PSN')}</span>`);
    if (ultStr) subBits.push(`<span>Última em ${esc(ultStr)}</span>`);
    if (eh100) subBits.push('<span>100% concluído</span>');
    else if (plat) subBits.push(`<span>Platinado · faltam ${faltam} (DLC)</span>`);
    else subBits.push(`<span>Faltam ${faltam}</span>`);
    (outros || []).forEach(o => {
      const oLbl = rotuloServicoConq(o.appId, o.ent);
      subBits.push(`<button type="button" class="conq-alt-svc" data-conq-alt="${esc(o.appId)}" title="Ver lista em ${esc(oLbl)} (${o.pct}%${o.plat ? ' · Platina' : ''})">+${esc(oLbl)}</button>`);
    });
    const desbloq = topRecentesConq(ent.achs, 5);
    const previewImgs = [];
    for (const a of desbloq) {
      if (previewImgs.length >= 5) break;
      const arq = a[2] || a[3];
      if (!arq) continue;
      const src1 = urlIconeSteam(appId, arq, 0);
      const src2 = urlIconeSteam(appId, arq, 1);
      previewImgs.push(`<img class="conq-row-ico" src="${esc(src1)}" alt="" title="${esc(a[0])}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="${esc(src2)}" onerror="if(this.dataset.fb){const u=this.dataset.fb;this.dataset.fb='';this.src=u;}else{this.remove();}">`);
    }
    const resto = Math.max(0, ent.done - previewImgs.length);
    const platHtml = `<span class="conq-row-plat-slot${plat ? ' is-on' : ''}"${plat ? ` title="${eh100 ? 'Platinado (100%)' : 'Platinado (troféu de Platina)'}" aria-label="Platinado"` : ' aria-hidden="true"'}>${plat ? platinaSVG(26) : ''}</span>`;
    const iconsHtml = `<div class="conq-row-icons">${previewImgs.join('')}${resto > 0 ? `<span class="conq-row-more">+${resto}</span>` : ''}</div>`;
    const semListaTit = ehPsn ? 'Clique para carregar os troféus da PlayStation' : 'Clique para carregar a lista de conquistas da Steam';
    const steamBannerId = steamAppIdDe(appId, jogo);
    /* Sem interactive aninhado: o card visual e div, a acao principal e
       um botao stretched transparente por cima, e vinculo/alt sao
       botoes reais acima dele (teclado e leitor de tela alcancam). */
    return `<article class="conq-row${plat ? ' is-100' : ''}${oculto ? ' is-hidden' : ''}" data-conq-id="${esc(appId)}"${steamBannerId ? ` data-steam-banner="${esc(steamBannerId)}"` : ''}>
      <button class="conq-row-open-btn" type="button" data-conq-ver="${esc(appId)}" aria-label="Abrir ${ehPsn ? 'troféus' : 'conquistas'} de ${esc(nome)}"${temLista ? '' : ` title="${semListaTit}"`}></button>
      <div class="conq-row-open">
        <div class="conq-row-cover${imgSrc ? ' has-img' : ''}">
          ${imgSrc ? `<img class="bg" src="${esc(imgSrc)}" alt="" aria-hidden="true" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'"><img class="fg" src="${esc(imgSrc)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"${steamBannerId ? ` data-steam-app="${esc(steamBannerId)}"` : ''} data-fbs="${esc(imgFbs)}" onerror="imgSteamErro(this)">` : ''}
          <span class="ini" aria-hidden="true">${esc(nome.charAt(0).toUpperCase())}</span>
        </div>
        <div class="conq-row-mid">
          <div class="conq-row-head"><button type="button" class="conq-link-ind${jogo ? ' is-linked' : ''}" data-conq-link="${esc(appId)}" title="${esc(jogo ? `Vinculado a ${jogo.t} · clique para abrir detalhes` : 'Sem jogo vinculado · clique para vincular')}" aria-label="${esc(jogo ? `Abrir detalhes de ${jogo.t}` : `Vincular ${nome} ao catálogo`)}">${linkIndSVG(!!jogo)}</button><h3>${esc(nome)}</h3>${oculto ? '<span class="conq-hidden-pill">Oculto</span>' : ''}</div>
          <div class="conq-row-sub">${subBits.join('<span>·</span>')}</div>
          <div class="conq-row-prog">
            <div class="conq-prog-meta">
              <span class="conq-prog-lbl">${ehPsn ? 'Troféus' : 'Conquistas'}</span>
              <span class="conq-pct">${ent.done}/${ent.tot} · ${pct}%</span>
            </div>
            <div class="conq-prog-bar"><i style="width:${pct}%"></i></div>
          </div>
        </div>
        ${platHtml}
        ${iconsHtml}
      </div>
      <button class="conq-row-menu" type="button" data-conq-menu="${esc(appId)}" aria-label="Opções de ${esc(nome)}" title="Opções">⋯</button>
    </article>`;
  }).join('')}</div>${restantesConq > 0 ? (typeof sentinelaLoteHtml === 'function' ? sentinelaLoteHtml('conquistas') : '') + `<div style="text-align:center;padding:18px 0 6px"><button class="btn" type="button" data-conq-mais>Mostrar mais (${restantesConq} ${restantesConq === 1 ? 'restante' : 'restantes'})</button></div>` : ''}` : (!bannerHtml ? `<p class="saude-vazio" style="grid-column:1/-1">${entries.length ? 'Nenhum jogo corresponde ao filtro atual.' : 'Nenhuma conquista carregada ainda.'}</p>` : '');

  grid.innerHTML = `${bannerHtml}${cardsHtml}`;
  prepararFadeCapas(grid);
  if (typeof ativarSentinelasLote === 'function') ativarSentinelasLote(grid);
}

function conquistasClique(e){
  const t = e.target;
  if (t.closest('[data-conq-mais]')) { conqLimite += CONQ_LOTE; renderConquistas(); return true; }
  const menuBtn = t.closest('[data-conq-menu]');
  if (menuBtn) {
    e.stopPropagation();
    const r = menuBtn.getBoundingClientRect();
    abrirConqCardMenu(menuBtn.dataset.conqMenu, e.clientX || r.left, e.clientY || (r.bottom + 6));
    return true;
  }
  if (t.closest('[data-conq-conectar]')) { conectarPastaSteam(); return true; }
  if (t.closest('[data-conq-add]')) { abrirAddConqDlg(null); return true; }
  if (t.closest('[data-conq-atualizar]')) { escanearPastaSteam(steamDirHandle, false); return true; }
  if (t.closest('[data-conq-editar]')) { conqUI.editando = !conqUI.editando; renderConquistas(); return true; }
  const oc = t.closest('[data-conq-ocultar]');
  if (oc) { toggleOcultarJogoSteam(oc.dataset.conqOcultar); return true; }
  const rm = t.closest('[data-conq-remover]');
  if (rm) { removerJogoSteam(rm.dataset.conqRemover); return true; }
  const fp = t.closest('[data-conq-filtro]');
  if (fp) { conqUI.filtro = fp.dataset.conqFiltro; renderConquistas(); return true; }
  if (t.closest('[data-conq-carregar-todos]')) { carregarListasConquistasPendentes(false); return true; }
  if (t.closest('[data-conq-lote-cancelar]')) { conqLoteInfo.cancelar = true; renderConquistas(); return true; }
  if (t.closest('[data-conq-autovinc]')) { autoVincularConquistasExatas(); return true; }
  const linkEl = t.closest('[data-conq-link]');
  if (linkEl) {
    e.preventDefault();
    e.stopPropagation();
    const sid = linkEl.dataset.conqLink;
    const jogo = jogoPorSteamId(sid);
    if (jogo) abrir(jogo.key, linkEl);
    else abrirVincSteamDlg(sid);
    return true;
  }
  const altEl = t.closest('[data-conq-alt]');
  if (altEl) {
    e.preventDefault();
    e.stopPropagation();
    abrirConquistasDlg(altEl.dataset.conqAlt);
    return true;
  }
  const ver = t.closest('[data-conq-ver]');
  if (ver) { abrirConquistasDlg(ver.dataset.conqVer); return true; }
  const vinc = t.closest('[data-conq-vinc]');
  if (vinc) { abrirVincSteamDlg(vinc.dataset.conqVinc); return true; }
  const abr = t.closest('[data-conq-abrir-jogo]');
  if (abr) { abrir(abr.dataset.conqAbrirJogo, abr.closest('[data-conq-id]')); return true; }
  return false;
}

function renderConquistasDlg(preservarScroll){
  const sheet = document.getElementById('conq-sheet');
  if (!sheet || !conqDlgUI.appId) return;
  /* Lote novo regenera o sheet inteiro e o corpo rolavel nascia com
     scrollTop=0, jogando o usuario ao topo no meio da rolagem.
     Quem carrega lote (sentinela/botao) pede pra preservar a
     posicao; abrir/trocar filtro/buscar continua voltando ao topo
     (abrirConquistasDlg zera explicitamente depois do render). */
  const corpoAntes = preservarScroll ? sheet.querySelector('.conq-dlg-body') : null;
  const scrollAntes = corpoAntes ? corpoAntes.scrollTop : null;
  const appId = conqDlgUI.appId;
  const ent = conquistasMapa(true)[appId];
  if (!ent) return;
  const jogo = jogoPorSteamId(appId);
  const nome = jogo ? jogo.t : (ent.n || `App ${appId}`);
  const achs = Array.isArray(ent.achs) ? ent.achs : [];
  const pct = ent.tot ? Math.round((ent.done / ent.tot) * 100) : 0;
  const capasDlg = urlsCapaSteam(appId, jogo);
  const capaThumb = capasDlg[0] || '';
  const capaFbs = capasDlg.slice(1).join('|');

  const secretasTot = achs.filter(a => !!a[4]).length;
  const ehPsn = ehJogoPsn(appId);
  const ehPlat = ehPlatinadoConq(ent);
  const jogoIds = jogo ? idsConquistaDe(jogo) : [];
  const prioId = jogo ? idPrincipalConquistaDe(jogo) : appId;
  const mapaDlg = jogoIds.length > 1 ? conquistasMapa(true) : null;
  const svcBarHtml = jogoIds.length > 1 ? `<div class="conq-svc-bar">${jogoIds.map(id => {
    const eId = mapaDlg[id];
    const lbl = rotuloServicoConq(id, eId);
    const platId = ehPlatinadoConq(eId);
    return `<button class="ach-svc-pill${platId ? ' is-plat' : ''}" type="button" data-conq-dlg-svc="${esc(id)}" aria-pressed="${id === appId}">${id === prioId ? '★ ' : ''}${esc(lbl)}</button>`;
  }).join('')}${appId !== prioId ? `<button class="conq-sub-link" type="button" data-conq-dlg-prio="${esc(appId)}" title="Definir como serviço principal no catálogo">Priorizar este</button>` : ''}</div>` : '';
  const psnTipoLbl = t => t === 'platinum' ? 'Platina' : (t === 'gold' ? 'Ouro' : (t === 'silver' ? 'Prata' : (t === 'bronze' ? 'Bronze' : '')));
  let lista = achs.map((a, idx) => ({
    idx, nome: a[0], desc: a[1], icon: a[2], iconGray: a[3], hidden: !!a[4], done: !!a[5], ts: Number(a[6] || 0), tipo: String(a[7] || '')
  }));
  if (conqDlgUI.filtro === 'desbloq') lista = lista.filter(a => a.done);
  else if (conqDlgUI.filtro === 'faltam') lista = lista.filter(a => !a.done);
  else if (conqDlgUI.filtro === 'secretas') lista = lista.filter(a => a.hidden);
  const qBusca = conqDlgUI.q.trim();
  if (qBusca) lista = lista.filter(a => casaTexto(a.nome, qBusca) || (a.desc && casaTexto(a.desc, qBusca)));
  lista.sort((a, b) => (b.done - a.done) || (b.ts - a.ts) || (a.idx - b.idx));
  const listaTotalDlg = lista.length;
  const listaVisivelDlg = lista.slice(0, conqDlgUI.limite || 240);

  const fOpts = [['todas',`Todas (${achs.length})`],['desbloq',`Desbloqueadas (${ent.done})`],['faltam',`Faltam (${Math.max(0, achs.length - ent.done)})`]];
  if (secretasTot) fOpts.push(['secretas', `Secretas (${secretasTot})`]);

  sheet.innerHTML = `
    <div class="conq-dlg-hero${ehPlat ? ' is-100' : ''}">
      <div class="conq-dlg-top">
        <div class="conq-dlg-id">
          <div class="conq-dlg-thumb">${capaThumb ? `<img src="${esc(capaThumb)}" alt="" referrerpolicy="no-referrer" data-fbs="${esc(capaFbs)}" onerror="imgSteamErro(this)">` : ''}<span>${esc(nome.charAt(0).toUpperCase())}</span></div>
          <div class="conq-dlg-titles">
            <h2 id="conq-dlg-tit">${esc(nome)}</h2>
            <div class="conq-dlg-sub">
              ${ehPsn ? `<span>${esc(ent.plat || 'PSN')}</span><span>·</span>` : ''}
              <span class="conq-dlg-pct${ehPlat ? ' is-100' : ''}">${ent.done}/${ent.tot} · ${pct}%${ehPlat && pct < 100 ? ' · Platina' : ''}</span>
              <span>·</span>
              <button class="conq-sub-link" type="button" data-conq-dlg-vinc="${esc(appId)}">${jogo ? 'Trocar vínculo' : 'Vincular'}</button>
              ${ehPsn
                ? `<span>·</span><button class="conq-sub-link" type="button" data-conq-dlg-psn-sync="${esc(appId)}">Atualizar</button>`
                : `<span>·</span><button class="conq-sub-link" type="button" data-conq-dlg-steam-sync="${esc(appId)}">Atualizar</button>`}
              ${jogo ? `<span>·</span><button class="conq-sub-link" type="button" data-conq-dlg-abrir="${esc(jogo.key)}">Detalhes</button>` : ''}
            </div>
          </div>
        </div>
        <div class="conq-dlg-head-acts">
          <button class="btn conq-dlg-edit-btn" type="button" data-conq-dlg-editar aria-pressed="${String(conqUI.editando)}" title="${conqUI.editando ? 'Concluir edição' : 'Editar conquistas'}">${conqUI.editando ? 'Concluir' : '✎'}</button>
          <button class="x" type="button" data-fechar-conq aria-label="Fechar">✕</button>
        </div>
      </div>
      ${svcBarHtml}
      <div class="ach-det-bar"><i style="width:${pct}%"></i></div>
    </div>
    <div class="conq-dlg-body">
      ${conqUI.editando ? `
        <div class="conq-edit-bar">
          <span>Clique nas conquistas para marcar</span>
          <div class="group">
            <button class="conq-sub-link" type="button" data-conq-lote="todas">Todas</button>
            <span>·</span>
            <button class="conq-sub-link" type="button" data-conq-lote="nenhuma">Nenhuma</button>
            <span>·</span>
            <button class="conq-sub-link" type="button" data-conq-lote="restaurar">Restaurar</button>
          </div>
        </div>` : ''}
      <div class="conq-dlg-toolbar">
        <div class="conq-filtros" role="group" aria-label="Filtrar lista">${fOpts.map(([k, l]) =>
          `<button type="button" class="col-fpill" data-conq-dlg-f="${k}" aria-pressed="${String(conqDlgUI.filtro === k)}">${l}</button>`
        ).join('')}</div>
        <input id="conqDlgBusca" class="field" type="search" placeholder="Filtrar conquista…" value="${esc(conqDlgUI.q)}" autocomplete="off">
      </div>
      <div class="ach-list">
        ${listaVisivelDlg.length ? listaVisivelDlg.map(a => {
          const ehSecreta = a.hidden && !a.done;
          const revelada = conqDlgUI.reveladas.has(a.idx);
          const arq = a.done ? (a.icon || a.iconGray) : (a.iconGray || a.icon);
          const src1 = urlIconeSteam(appId, arq, 0);
          const src2 = urlIconeSteam(appId, arq, 1);
          const imgTag = arq
            ? `<div class="ach-ico-wrap"><img class="ach-ico" src="${esc(src1)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fb="${esc(src2)}" onerror="if(this.dataset.fb){const u=this.dataset.fb;this.dataset.fb='';this.src=u;}else{this.style.display='none';}"></div>`
            : `<div class="ach-ico-wrap"><span class="ach-ico-ph" aria-hidden="true">${trofeuSVG(18)}</span></div>`;
          const chkBtn = conqUI.editando
            ? `<button type="button" class="ach-chk-btn" data-conq-manual="${a.idx}" aria-pressed="${String(a.done)}" aria-label="${a.done ? 'Desmarcar' : 'Marcar'}">${a.done ? '✓' : ''}</button>`
            : '';
          if (ehSecreta && !revelada) {
            return `<div class="ach-item is-secret">
              <button type="button" data-conq-revelar="${a.idx}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:0;background:none;border:0;color:inherit;font:inherit;text-align:left;padding:0;cursor:pointer">
                <div class="ach-ico-wrap"><span class="ach-ico-ph" aria-hidden="true">🔒</span></div>
                <span class="ach-meta">
                  <span class="ach-name">Conquista secreta <span class="ach-sec-tag">Secreta</span></span>
                  <span class="ach-desc">Clique para revelar</span>
                </span>
              </button>
              ${chkBtn ? `<div class="ach-right">${chkBtn}</div>` : ''}
            </div>`;
          }
          if (ehSecreta && revelada) {
            const gradeTag = psnTipoLbl(a.tipo) ? ` <span class="ach-sec-tag">${psnTipoLbl(a.tipo)}</span>` : '';
            return `<div class="ach-item is-secret is-revealed">
              <button type="button" data-conq-revelar="${a.idx}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:0;background:none;border:0;color:inherit;font:inherit;text-align:left;padding:0;cursor:pointer">
                ${imgTag}
                <span class="ach-meta">
                  <span class="ach-name">${esc(a.nome)} <span class="ach-sec-tag">Secreta</span>${gradeTag}</span>
                  <span class="ach-desc">${esc(a.desc || 'Sem descrição.')}</span>
                </span>
              </button>
              ${chkBtn ? `<div class="ach-right">${chkBtn}</div>` : ''}
            </div>`;
          }
          const gradeTag = psnTipoLbl(a.tipo) ? ` <span class="ach-sec-tag">${psnTipoLbl(a.tipo)}</span>` : '';
          if (conqUI.editando) {
            return `<button type="button" class="ach-item is-editable${a.done ? ' is-done' : ''}" data-conq-manual="${a.idx}" aria-pressed="${String(a.done)}">
              ${imgTag}
              <span class="ach-meta">
                <span class="ach-name">${esc(a.nome)}${a.hidden ? ' <span class="ach-sec-tag">Secreta</span>' : ''}${gradeTag}</span>
                <span class="ach-desc">${esc(a.desc || '')}</span>
              </span>
              <span class="ach-chk${a.done ? ' is-on' : ''}" aria-hidden="true">${a.done ? '✓' : ''}</span>
            </button>`;
          }
          const dtStr = a.done && a.ts ? fmtDataUnix(a.ts) : '';
          return `<div class="ach-item${a.done ? ' is-done' : ''}">
            ${imgTag}
            <span class="ach-meta">
              <span class="ach-name">${esc(a.nome)}${a.hidden ? ' <span class="ach-sec-tag">Secreta</span>' : ''}${gradeTag}</span>
              <span class="ach-desc">${esc(a.desc || (a.hidden ? 'Conquista secreta desbloqueada.' : ''))}</span>
            </span>
            ${dtStr ? `<div class="ach-right"><span class="ach-date">${esc(dtStr)}</span></div>` : ''}
          </div>`;
        }).join('') + (listaTotalDlg > listaVisivelDlg.length
          ? (typeof sentinelaLoteHtml === 'function' ? sentinelaLoteHtml('conquistas-dlg') : '') + `<div style="text-align:center;padding:14px 0 4px"><button class="btn" type="button" data-conq-dlg-mais>Mostrar mais (${listaTotalDlg - listaVisivelDlg.length} restantes)</button></div>`
          : '') : '<p class="saude-vazio">Nenhuma conquista neste filtro.</p>'}
      </div>
    </div>`;

  if (scrollAntes != null) {
    const corpoDepois = sheet.querySelector('.conq-dlg-body');
    if (corpoDepois) corpoDepois.scrollTop = scrollAntes;
  }
  if (typeof ativarSentinelasLote === 'function') ativarSentinelasLote(sheet);
  const qInp = document.getElementById('conqDlgBusca');
  if (qInp) qInp.addEventListener('input', e => {
    const pos = e.target.selectionStart;
    const valor = e.target.value;
    clearTimeout(qInp._debounceConqDlg);
    qInp._debounceConqDlg = setTimeout(() => {
      conqDlgUI.q = valor;
      conqDlgUI.limite = 240;
      renderConquistasDlg();
      const novo = document.getElementById('conqDlgBusca');
      if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch {} }
    }, 120);
  });
}

async function atualizarConquistasSteamJogo(appId){
  const sid = String(appId || '');
  if (!sid || ehJogoPsn(sid)) return false;
  const entAtual = lerMapaConq(conquistasMapaRaw(), sid);
  const nome = jogoPorSteamId(sid)?.t || entAtual?.n || `App ${sid}`;
  if (steamDirHandle) {
    if (steamPermEstado === 'prompt') {
      try {
        const p = await steamDirHandle.requestPermission({mode: 'read'});
        steamPermEstado = p === 'granted' ? 'granted' : 'prompt';
      } catch { steamPermEstado = 'prompt'; }
    }
    if (steamPermEstado === 'granted') {
      await escanearPastaSteam(steamDirHandle, false);
      if (typeof fbDocRef !== 'undefined' && fbDocRef && typeof enviarAgora === 'function') enviarAgora();
      if (document.getElementById('conqDlg')?.open && conqDlgUI.appId === sid) renderConquistasDlg();
      if (modalKey && modalAberto()) preencherSheet(modalKey);
      return true;
    }
  }
  if (typeof fbConqCol !== 'undefined' && fbConqCol || typeof fbDocRef !== 'undefined' && fbDocRef) {
    toast(`Sincronizando “${nome}” com a nuvem…`);
    let rem = null;
    if (typeof fbConqCol !== 'undefined' && fbConqCol) {
      try {
        const ref = fbConqCol.doc(encodeURIComponent(sid));
        const snap = await ref.get({source: 'server'}).catch(() => ref.get());
        if (snap.exists) {
          rem = typeof sanitizarConquistasParaSync === 'function'
            ? lerMapaConq(sanitizarConquistasParaSync({[sid]: snap.data()}), sid)
            : snap.data();
        }
      } catch {}
    }
    if (!rem && typeof fbDocRef !== 'undefined' && fbDocRef) {
      try {
        const docSnap = await fbDocRef.get({source: 'server'}).catch(() => fbDocRef.get());
        const rawDoc = docSnap.exists ? docSnap.data()?.conquistas?.[sid] : null;
        if (rawDoc) {
          rem = typeof sanitizarConquistasParaSync === 'function'
            ? lerMapaConq(sanitizarConquistasParaSync({[sid]: rawDoc}), sid)
            : rawDoc;
        }
      } catch {}
    }
    if (rem) {
      const antesEnt = lerMapaConq(conquistasSync, sid);
      const antesDone = Number(antesEnt?.done || 0);
      const antesLista = typeof antesEnt?.achsStr === 'string' ? antesEnt.achsStr.length : 0;
      definirMapaConq(conquistasSync, sid, typeof mesclarEntradaConquista === 'function'
        ? mesclarEntradaConquistaCurada(antesEnt, rem)
        : rem);
      gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
      reconstruirConquistasSync(false);
      sincronizarPlatinadosConquistas(true);
      render();
      if (document.getElementById('conqDlg')?.open && conqDlgUI.appId === sid) renderConquistasDlg();
      if (modalKey && modalAberto()) preencherSheet(modalKey);
      const dep = lerMapaConq(conquistasSync, sid);
      const mudou = Number(dep?.done || 0) !== antesDone || (typeof dep?.achsStr === 'string' ? dep.achsStr.length : 0) !== antesLista;
      toast(mudou
        ? `“${nome}” atualizado (${dep.done}/${dep.tot})!`
        : `“${nome}” já está em dia com a nuvem. Novos desbloqueios vêm da pasta Steam no PC.`);
      return true;
    }
  }
  const cur = lerMapaConq(conquistasMapaRaw(), sid);
  const temLista = Array.isArray(cur?.achs) && cur.achs.length > 0;
  if (!temLista && !Number(cur?.done || 0)) {
    const res = await importarConquistasSteamOnline(sid, nome, jogoPorSteamId(sid)?.key || null, false);
    if (res.ok && document.getElementById('conqDlg')?.open && conqDlgUI.appId === sid) renderConquistasDlg();
    toast(res.ok ? `${res.tot} conquistas de “${res.nome}” carregadas!` : (res.msg || 'Não foi possível atualizar agora.'));
    return res.ok;
  }
  toast(steamDirHandle ? 'Autorize a pasta Steam no PC para reler os arquivos.' : 'Sincronizado localmente. Novos desbloqueios da Steam precisam ser lidos no PC.');
  return false;
}

function abrirConquistasDlg(appId){
  const sid = String(appId || '');
  const ent = lerMapaConq(conquistasMapa(true), sid);
  if (!ent || !Array.isArray(ent.achs) || !ent.achs.length) {
    if (ehJogoPsn(sid)) return puxarTrofeusPsnJogo(sid, true);
    return puxarConquistasParaJogo(sid, jogoPorSteamId(sid)?.key || null, null);
  }
  conqDlgUI = {appId: sid, filtro: 'todas', q: '', reveladas: new Set(), limite: 240};
  renderConquistasDlg();
  const dlg = document.getElementById('conqDlg');
  if (dlg && !dlg.open) dlg.showModal();
  const body = dlg?.querySelector('.conq-dlg-body');
  if (body) body.scrollTop = 0;
  const sh = dlg?.querySelector('.sheet');
  if (sh) sh.scrollTop = 0;
}

function renderVincSteamLista(){
  const sid = vincSteamAppId;
  if (!sid) return;
  const ent = conquistaDe(sid);
  const nomeSteam = ent?.n || `App ${sid}`;
  const q = document.getElementById('vincSteamBusca')?.value.trim() || '';
  const atualizado = jogoPorSteamId(sid);
  const sub = document.getElementById('vinc-steam-sub');
  if (sub) sub.textContent = `${nomeSteam} · ${ehJogoPsn(sid) ? `${ent?.plat || 'PSN'} · ${idPsnLimpo(sid)}` : `AppID ${sid}`}${atualizado ? ` · vinculado a "${atualizado.t}"` : ''}`;
  const desvBtn = document.getElementById('vincSteamDesvinc');
  if (desvBtn) desvBtn.hidden = !atualizado;

  const jogos = ITEMS.filter(i => i.c === 'jogo' && (!q || casaTexto(i.t, q) || (i.tOrd && casaTexto(i.tOrd, q))))
    .sort((a, b) => {
      const am = idsConquistaDe(a).includes(sid) ? 2 : (normBusca(a.t) === normBusca(nomeSteam) ? 1 : 0);
      const bm = idsConquistaDe(b).includes(sid) ? 2 : (normBusca(b.t) === normBusca(nomeSteam) ? 1 : 0);
      if (am !== bm) return bm - am;
      return cmpOrd(tituloOrd(a), tituloOrd(b));
    })
    .slice(0, 120);
  const listEl = document.getElementById('vincSteamLista');
  if (!listEl) return;
  const chkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  listEl.innerHTML = jogos.length ? jogos.map(j => {
    const em = idsConquistaDe(j).includes(sid);
    const outrosIds = idsConquistaDe(j).filter(id => id !== sid);
    const tagsSvcs = outrosIds.map(id => ehJogoPsn(id) ? 'PSN' : 'Steam');
    const outro = outrosIds.length ? `${em ? 'Também ' : 'Já tem '}${tagsSvcs.join('+')}` : atual(j);
    return `<button type="button" class="${em ? 'is-on' : ''}" aria-pressed="${em ? 'true' : 'false'}" data-vinc-jogo="${esc(j.key)}"><span class="col-pick-main"><span class="col-pick-chk" aria-hidden="true">${em ? chkSvg : ''}</span><span class="col-pick-tit">${esc(j.t)}</span></span><span class="col-pick-meta">${em ? '<span class="col-pick-tag">Vinculado</span>' : (outrosIds.length ? '<span class="col-pick-tag">+Somar ID</span>' : '')}<small>${esc(outro)}</small></span></button>`;
  }).join('') : '<p class="hint">Nenhum jogo encontrado no catálogo.</p>';
}

function abrirVincSteamDlg(appId){
  vincSteamAppId = String(appId);
  const qEl = document.getElementById('vincSteamBusca');
  if (qEl) qEl.value = '';
  renderVincSteamLista();
  const dlg = document.getElementById('vincSteamDlg');
  if (dlg && !dlg.open) dlg.showModal();
}

function vincularJogoSteam(appId, jogoKey){
  const sid = String(appId || '');
  ITEMS.filter(x => x.c === 'jogo' && x.key !== jogoKey && idsConquistaDe(x).includes(sid)).forEach(old => {
    const rest = idsConquistaDe(old).filter(id => id !== sid);
    const prio = old.conqPrio === sid ? null : undefined;
    edicoes[old.key] = {...(edicoes[old.key] || {}), ...patchIdsConquista(rest, prio)};
  });
  if (jogoKey) {
    const cur = ITEMS.find(x => x.key === jogoKey);
    const ids = [...idsConquistaDe(cur), sid];
    edicoes[jogoKey] = {...(edicoes[jogoKey] || {}), ...patchIdsConquista(ids)};
  } else {
    ITEMS.filter(x => x.c === 'jogo' && idsConquistaDe(x).includes(sid)).forEach(cur => {
      const rest = idsConquistaDe(cur).filter(id => id !== sid);
      const prio = cur.conqPrio === sid ? null : undefined;
      edicoes[cur.key] = {...(edicoes[cur.key] || {}), ...patchIdsConquista(rest, prio)};
    });
  }
  gravarEdicoes();
  recarregarItens();
  reconstruirConquistasSync(true);
  sincronizarPlatinadosConquistas(false);
  render();
  if (document.getElementById('conqDlg')?.open) renderConquistasDlg();
  if (modalKey && modalAberto()) preencherSheet(modalKey);
}

async function iniciarConquistasSteam(){
  const pConq = document.getElementById('pref-conquistas');
  if (pConq) {
    pConq.checked = !!prefs.conquistasAtivo;
    pConq.addEventListener('change', async e => {
      prefs.conquistasAtivo = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      montarCategorias();
      if (!prefs.conquistasAtivo && st.cat === 'conquistas') aplicarVistaCat(ultimaCatCatalogo || 'jogo');
      render();
      if (prefs.conquistasAtivo && steamDirHandle && steamPermEstado === 'granted') {
        await escanearPastaSteam(steamDirHandle, true);
      }
      if (prefs.conquistasAtivo && conquistasCfg.psnWorker) {
        let ultPsn = 0, precisaPlat = false;
        try {
          ultPsn = Number(localStorage.getItem(PSN_LAST_SYNC_KEY) || 0);
          precisaPlat = !localStorage.getItem(PSN_PLAT_MIG_KEY);
        } catch {}
        if (!ultPsn || precisaPlat || (Date.now() - ultPsn) >= PSN_AUTO_SYNC_MS) sincronizarPSN(true);
      }
    });
  }
  const pPlatina = document.getElementById('pref-conq-platina');
  if (pPlatina) {
    pPlatina.checked = prefs.autoPlatina !== false;
    pPlatina.addEventListener('change', e => {
      prefs.autoPlatina = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      if (prefs.autoPlatina) {
        sincronizarPlatinadosConquistas(false);
        render();
      }
    });
  }
  const pPrio = document.getElementById('pref-conq-prio');
  if (pPrio) {
    pPrio.value = conquistasCfg.prioridade || 'steam';
    sincronizarSelect(pPrio);
    pPrio.addEventListener('change', e => {
      const v = e.target.value;
      conquistasCfg.prioridade = (v === 'psn' || v === 'melhor') ? v : 'steam';
      salvarConqCfg(true);
      sincronizarSelect(pPrio);
      render();
    });
  }
  document.getElementById('steam-conectar')?.addEventListener('click', conectarPastaSteam);
  document.getElementById('steam-sync-btn')?.addEventListener('click', () => escanearPastaSteam(steamDirHandle, false));
  document.getElementById('conq-autovinc-btn')?.addEventListener('click', autoVincularConquistasExatas);
  document.getElementById('steam-desconectar')?.addEventListener('click', esquecerPastaSteam);
  document.getElementById('steam-dir-input')?.addEventListener('change', async e => {
    const files = e.target.files ? [...e.target.files] : [];
    e.target.value = '';
    if (files.length) await processarArquivosSteam(files, false);
  });
  document.getElementById('conqFiltroSel')?.addEventListener('change', e => {
    conqUI.filtro = e.target.value || 'todas';
    renderControlesConquistas();
    renderConquistas();
  });
  let tConqBusca = 0;
  document.getElementById('conqListaBusca')?.addEventListener('input', e => {
    conqUI.q = e.target.value;
    clearTimeout(tConqBusca);
    const aplicar = () => {
      renderControlesConquistas();
      renderConquistas();
    };
    if (!conqUI.q) aplicar();
    else tConqBusca = setTimeout(aplicar, 140);
  });
  document.getElementById('conqListaOrd')?.addEventListener('change', e => {
    conqUI.ord = e.target.value || 'recentes';
    conqUI.dir = (conqUI.ord === 'nome' || conqUI.ord === 'faltam') ? 'asc' : 'desc';
    renderControlesConquistas();
    renderConquistas();
  });
  document.getElementById('conqListaDir')?.addEventListener('click', () => {
    conqUI.dir = conqUI.dir === 'asc' ? 'desc' : 'asc';
    renderControlesConquistas();
    renderConquistas();
  });
  document.getElementById('conqListaLimpar')?.addEventListener('click', () => {
    conqUI.q = '';
    conqUI.filtro = 'todas';
    conqUI.ord = 'recentes';
    conqUI.dir = 'desc';
    renderControlesConquistas();
    renderConquistas();
  });
  document.getElementById('conqAddBtn')?.addEventListener('click', () => abrirAddConqDlg(null));
  document.getElementById('conqSyncBtn')?.addEventListener('click', sincronizacaoUniversalConquistas);
  document.getElementById('conqUniversalBtn')?.addEventListener('click', sincronizacaoUniversalConquistas);
  const psnKeyInp = document.getElementById('psn-worker-key');
  if (psnKeyInp) {
    let kInit = String(conquistasCfg.psnKey || '').trim();
    if (!kInit) { try { kInit = (localStorage.getItem(PSN_KEY_STORAGE) || '').trim(); } catch {} }
    psnKeyInp.value = kInit;
  }
  document.getElementById('psn-sync-btn')?.addEventListener('click', () => {
    const uRaw = (document.getElementById('psn-worker-url')?.value || '').trim().replace(/\/+$/, '');
    const uSeg = typeof urlWorkerSegura === 'function' ? urlWorkerSegura(uRaw) : uRaw;
    const kRaw = (document.getElementById('psn-worker-key')?.value || '').trim();
    if (!uSeg) {
      toast('Informe a URL do Worker com https:// (ou http://localhost).');
      document.getElementById('psn-worker-url')?.focus();
      return;
    }
    const temSegredo = !!(kRaw || conquistasCfg.psnKey || (typeof chaves !== 'undefined' && chaves?.sgdb));
    if (!confirmarOrigemWorkerManual(uSeg, temSegredo)) return;
    conquistasCfg.psnWorker = uSeg;
    conquistasCfg.psnKey = kRaw;
    // Só confirma a origem se houve segredo (prompt aceito ou já era a
    // confirmada); salvar sem chave deixa a origem pendente.
    if (temSegredo && typeof definirOrigemConfirmadaWorker === 'function') definirOrigemConfirmadaWorker(uSeg);
    try {
      if (kRaw) localStorage.setItem(PSN_KEY_STORAGE, kRaw);
      else localStorage.removeItem(PSN_KEY_STORAGE);
    } catch {}
    salvarConqCfg(true);
    atualizarStatusPsnUI();
    sincronizarPSN(false);
  });
  document.getElementById('psn-clear-btn')?.addEventListener('click', desconectarPSN);
  document.getElementById('psn-npsso-btn')?.addEventListener('click', atualizarNpssoPSN);

  const conqDlg = document.getElementById('conqDlg');
  conqDlg?.addEventListener('click', e => {
    if (e.target.closest('[data-fechar-conq]')) { fecharDialogo(conqDlg); return; }
    if (e.target.closest('[data-conq-dlg-editar]')) {
      conqUI.editando = !conqUI.editando;
      renderConquistasDlg();
      render();
      return;
    }
    const vBtn = e.target.closest('[data-conq-dlg-vinc]');
    if (vBtn) { abrirVincSteamDlg(vBtn.dataset.conqDlgVinc); return; }
    const svcBtn = e.target.closest('[data-conq-dlg-svc]');
    if (svcBtn) { abrirConquistasDlg(svcBtn.dataset.conqDlgSvc); return; }
    const prioBtn = e.target.closest('[data-conq-dlg-prio]');
    if (prioBtn) {
      const jDlg = jogoPorSteamId(conqDlgUI.appId);
      if (jDlg) definirPrioridadeConqJogo(jDlg.key, prioBtn.dataset.conqDlgPrio);
      return;
    }
    const psnBtn = e.target.closest('[data-conq-dlg-psn-sync]');
    if (psnBtn) { puxarTrofeusPsnJogo(psnBtn.dataset.conqDlgPsnSync, false); return; }
    const stBtn = e.target.closest('[data-conq-dlg-steam-sync]');
    if (stBtn) { atualizarConquistasSteamJogo(stBtn.dataset.conqDlgSteamSync); return; }
    const aBtn = e.target.closest('[data-conq-dlg-abrir]');
    if (aBtn) {
      fecharDialogo(conqDlg);
      abrir(aBtn.dataset.conqDlgAbrir);
      return;
    }
    const loteBtn = e.target.closest('[data-conq-lote]');
    if (loteBtn && conqDlgUI.appId) {
      definirTodasConquistasManual(conqDlgUI.appId, loteBtn.dataset.conqLote);
      return;
    }
    const manBtn = e.target.closest('[data-conq-manual]');
    if (manBtn && conqDlgUI.appId) {
      toggleConquistaManual(conqDlgUI.appId, Number(manBtn.dataset.conqManual));
      return;
    }
    const fBtn = e.target.closest('[data-conq-dlg-f]');
    if (fBtn) { conqDlgUI.filtro = fBtn.dataset.conqDlgF; conqDlgUI.limite = 240; renderConquistasDlg(); return; }
    if (e.target.closest('[data-conq-dlg-mais]')) {
      conqDlgUI.limite = (conqDlgUI.limite || 240) + 240;
      renderConquistasDlg(true);
      return;
    }
    const revBtn = e.target.closest('[data-conq-revelar]');
    if (revBtn) {
      const idx = Number(revBtn.dataset.conqRevelar);
      if (conqDlgUI.reveladas.has(idx)) conqDlgUI.reveladas.delete(idx);
      else conqDlgUI.reveladas.add(idx);
      feedbackUI('tap');
      renderConquistasDlg();
    }
  });

  const vincDlg = document.getElementById('vincSteamDlg');
  vincDlg?.querySelector('[data-fechar-vinc-steam]')?.addEventListener('click', () => fecharDialogo(vincDlg));
  document.getElementById('vincSteamBusca')?.addEventListener('input', renderVincSteamLista);
  document.getElementById('vincSteamDesvinc')?.addEventListener('click', () => {
    if (!vincSteamAppId) return;
    vincularJogoSteam(vincSteamAppId, null);
    fecharDialogo(vincDlg);
    toast('Vínculo removido.');
  });
  document.getElementById('vincSteamLista')?.addEventListener('click', e => {
    const b = e.target.closest('[data-vinc-jogo]');
    if (!b || !vincSteamAppId) return;
    const j = ITEMS.find(x => x.key === b.dataset.vincJogo);
    vincularJogoSteam(vincSteamAppId, b.dataset.vincJogo);
    fecharDialogo(vincDlg);
    feedbackUI('tap');
    toast(j ? `Conquistas vinculadas a “${j.t}”.` : 'Jogo vinculado.');
  });

  const addDlg = document.getElementById('addConqDlg');
  addDlg?.querySelector('[data-fechar-add-conq]')?.addEventListener('click', () => fecharDialogo(addDlg));
  document.getElementById('addConqForm')?.addEventListener('submit', e => {
    e.preventDefault();
    executarBuscaAddConq();
  });
  document.getElementById('addConqLista')?.addEventListener('click', async e => {
    const b = e.target.closest('[data-add-conq-app]');
    if (!b || addConqCtx.importando) return;
    addConqCtx.importando = true;
    const prevHtml = b.innerHTML;
    b.disabled = true;
    const cta = b.querySelector('.add-conq-cta');
    if (cta) cta.textContent = 'Importando…';
    setStatusAddConq('Baixando conquistas da Steam…');
    try {
      const res = await importarConquistasSteamOnline(b.dataset.addConqApp, b.dataset.addConqNome || '', addConqCtx.jogoKey);
      if (!res.ok) {
        setStatusAddConq(res.msg);
        toast(res.msg);
        b.disabled = false;
        b.innerHTML = prevHtml;
        return;
      }
      fecharDialogo(addDlg);
      if (res.done === 0) conqUI.editando = true;
      feedbackUI('tap');
      toast(`${res.tot} conquistas de “${res.nome}” carregadas!`);
      abrirConquistasDlg(res.appId);
    } finally {
      addConqCtx.importando = false;
    }
  });

  const bannerDlg = document.getElementById('bannerConqDlg');
  bannerDlg?.querySelectorAll('[data-fechar-banner-conq]').forEach(btn => {
    btn.addEventListener('click', () => fecharDialogo(bannerDlg));
  });
  document.getElementById('bannerConqUrl')?.addEventListener('input', e => {
    const errEl = document.getElementById('bannerConqErro');
    if (errEl) errEl.textContent = '';
    atualizarPreviewBannerConq(e.target.value, bannerConqAppId);
  });
  document.getElementById('bannerConqReset')?.addEventListener('click', () => {
    if (bannerConqAppId) definirBannerConqManual(bannerConqAppId, '');
  });
  document.getElementById('bannerConqForm')?.addEventListener('submit', e => {
    e.preventDefault();
    if (!bannerConqAppId) return;
    const url = document.getElementById('bannerConqUrl')?.value || '';
    definirBannerConqManual(bannerConqAppId, url);
  });

  const cacheLocal = await idbLerSteam('localData');
  if (cacheLocal && typeof cacheLocal === 'object' && !Array.isArray(cacheLocal)) {
    steamLocal = cacheLocal;
    // Se este aparelho tem a lista completa com desbloqueios (ex.: o PC que
    // lê a pasta da Steam), garante que a versão sincronizada reflita isso,
    // mesmo sem uma nova leitura da pasta.
    if (Object.values(steamLocal).some(e => Array.isArray(e?.achs) && e.achs.some(a => a && a[5]))) {
      reconstruirConquistasSync(true);
    }
  }
  if ('showDirectoryPicker' in window) {
    const handle = await idbLerSteam('dirHandle');
    if (handle) {
      steamDirHandle = handle;
      try {
        const perm = await handle.queryPermission({mode: 'read'});
        steamPermEstado = perm === 'granted' ? 'granted' : 'prompt';
        if (perm === 'granted' && conquistasAtivo()) {
          await escanearPastaSteam(handle, true);
        }
      } catch {
        steamPermEstado = 'prompt';
      }
    }
  } else {
    steamPermEstado = 'unsupported';
  }
  atualizarStatusSteamUI();
  atualizarStatusPsnUI();
  render();
  if (conquistasAtivo() && conquistasCfg.psnWorker) {
    let ultPsnSync = 0, precisaPlatMig = false;
    try {
      ultPsnSync = Number(localStorage.getItem(PSN_LAST_SYNC_KEY) || 0);
      precisaPlatMig = !localStorage.getItem(PSN_PLAT_MIG_KEY);
    } catch {}
    if (!ultPsnSync || precisaPlatMig || (Date.now() - ultPsnSync) >= PSN_AUTO_SYNC_MS) {
      sincronizarPSN(true);
    }
  }
}

