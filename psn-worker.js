/**
 * Cloudflare Worker do Hub de Mídias (troféus da PSN + proxy de imagens do SteamGridDB e Steam Store).
 * Implantação rápida pelo navegador (Cloudflare Dashboard -> Workers & Pages -> Create Worker).
 *
 * Variáveis / Secrets no Worker:
 *   - NPSSO (Secret, obrigatório para PSN): token de 64 caracteres obtido em https://ca.account.sony.com/api/v1/ssocookie
 *   - HUB_KEY (Secret, opcional): senha extra enviada no header X-Hub-Key pelo Hub
 *   - SGDB_KEY (Secret, opcional): chave da API v2 do SteamGridDB (ou enviada no header X-SGDB-Key pelo Hub)
 *   - ALLOWED_ORIGIN (Variable, opcional): origens extras separadas por vírgula
 */

const SONY_AUTHZ = "https://ca.account.sony.com/api/authz/v3/oauth/authorize";
const SONY_TOKEN = "https://ca.account.sony.com/api/authz/v3/oauth/token";
const SONY_TROPHY_BASE = "https://m.np.playstation.com/api/trophy/v1";
const CLIENT_ID = "09515159-7237-4370-9b40-3806e67c0891";
const REDIRECT_URI = "com.scee.psxandroid.scecompcall://redirect";
const BASIC_AUTH = "Basic MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=";

let cachedToken = "";
let cachedTokenExp = 0;
let cachedNpsso = "";

function resolveCorsOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const extras = String(env.ALLOWED_ORIGIN || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  if (
    origin === "https://dr0wll.github.io" ||
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin) ||
    extras.includes(origin)
  ) {
    return origin;
  }
  return "https://dr0wll.github.io";
}

function corsHeadersFor(request, env) {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(request, env),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Hub-Key, X-SGDB-Key",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}

function jsonResp(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeadersFor(request, env)
  });
}

async function getNpsso(env) {
  if (env.PSN_KV) {
    const kvVal = await env.PSN_KV.get("npsso");
    if (kvVal && String(kvVal).trim()) return String(kvVal).trim();
  }
  return String(env.NPSSO || "").trim();
}

async function getAccessToken(env, forceRefresh = false, overrideNpsso = "") {
  const npsso = String(overrideNpsso || (await getNpsso(env)) || "").trim();
  if (!npsso) {
    const err = new Error("Segredo NPSSO não configurado no Worker.");
    err.status = 400;
    throw err;
  }
  const now = Date.now();
  if (!overrideNpsso && !forceRefresh && cachedToken && cachedNpsso === npsso && now < cachedTokenExp) {
    return cachedToken;
  }

  const params = new URLSearchParams({
    access_type: "offline",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "psn:mobile.v2.core psn:clientapp"
  });

  const authRes = await fetch(`${SONY_AUTHZ}?${params.toString()}`, {
    method: "GET",
    headers: { Cookie: `npsso=${npsso}` },
    redirect: "manual"
  });

  const loc = authRes.headers.get("location") || "";
  let code = "";
  if (loc) {
    try {
      code = new URL(loc, "https://ca.account.sony.com").searchParams.get("code") || "";
    } catch {}
  }
  if (!code) {
    const err = new Error(
      "Token NPSSO expirado ou inválido. Gere um novo em ca.account.sony.com/api/v1/ssocookie."
    );
    err.status = 401;
    throw err;
  }

  const tokBody = new URLSearchParams({
    code,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code",
    token_format: "jwt"
  });

  const tokRes = await fetch(SONY_TOKEN, {
    method: "POST",
    headers: {
      Authorization: BASIC_AUTH,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: tokBody.toString()
  });

  if (!tokRes.ok) {
    const err = new Error(`Falha OAuth da Sony (HTTP ${tokRes.status}).`);
    err.status = 401;
    throw err;
  }

  const tokJson = await tokRes.json();
  if (!tokJson || !tokJson.access_token) {
    const err = new Error("Resposta OAuth da Sony sem access_token.");
    err.status = 401;
    throw err;
  }

  const ttlSec = Math.max(60, Math.min(Number(tokJson.expires_in || 3600) - 180, 3000));
  cachedToken = tokJson.access_token;
  cachedTokenExp = Date.now() + ttlSec * 1000;
  cachedNpsso = npsso;
  return cachedToken;
}

async function psnFetchJson(path, env) {
  let token = await getAccessToken(env, false);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${SONY_TROPHY_BASE}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
      }
    });
    if (res.status === 401 && attempt === 0) {
      cachedToken = "";
      cachedTokenExp = 0;
      token = await getAccessToken(env, true);
      continue;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      const err = new Error(`Erro da API PSN (HTTP ${res.status})${txt ? ": " + txt.slice(0, 140) : ""}`);
      err.status = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw err;
    }
    return await res.json();
  }
  const err = new Error("Não foi possível autenticar na API da Sony.");
  err.status = 401;
  throw err;
}

function sumTrophyCounts(obj) {
  if (!obj || typeof obj !== "object") return 0;
  return (
    Number(obj.bronze || 0) +
    Number(obj.silver || 0) +
    Number(obj.gold || 0) +
    Number(obj.platinum || 0)
  );
}

async function fetchAllTitles(env) {
  const all = [];
  let offset = 0;
  const limit = 800;

  let paginasTitulos = 0;
  while (offset !== null && all.length < 4000 && paginasTitulos++ < 20) {
    const data = await psnFetchJson(`/users/me/trophyTitles?limit=${limit}&offset=${offset}`, env);
    const list = Array.isArray(data?.trophyTitles) ? data.trophyTitles : [];
    for (const t of list) {
      if (!t || !t.npCommunicationId) continue;
      const platform = String(t.trophyTitlePlatform || "PSN").trim();
      const svc =
        t.npServiceName === "trophy" || t.npServiceName === "trophy2"
          ? t.npServiceName
          : /PS5/i.test(platform)
          ? "trophy2"
          : "trophy";
      const tot = sumTrophyCounts(t.definedTrophies);
      const done = sumTrophyCounts(t.earnedTrophies);
      const ultMs = Date.parse(t.lastUpdatedDateTime || "");
      all.push({
        id: String(t.npCommunicationId),
        svc,
        name: String(t.trophyTitleName || t.npCommunicationId).trim(),
        platform,
        icon: String(t.trophyTitleIconUrl || "").trim(),
        done,
        tot,
        plat: Number(t.earnedTrophies?.platinum || 0) > 0 ? 1 : 0,
        progress: Number(t.progress || (tot ? Math.round((done / tot) * 100) : 0)),
        ult: Number.isFinite(ultMs) && ultMs > 0 ? Math.floor(ultMs / 1000) : 0
      });
    }
    const next = Number(data?.nextOffset);
    /* Pagina vazia com nextOffset nao trunca: segue pro proximo offset
       (guardado por next > offset e teto de paginas). nextOffset pode
       vir string da API — Number() aceita os dois sem truncar. */
    if (Number.isFinite(next) && next > offset) {
      offset = next;
    } else {
      offset = null;
    }
  }
  return all;
}

async function fetchTitleTrophies(id, svc, env) {
  const cleanId = encodeURIComponent(id);
  const cleanSvc = encodeURIComponent(svc);
  /* Pagina alem de 1000 (limit sozinho cortava jogo gigante); para se a
     pagina repetir os mesmos trophyIds (API sem offset) ou no teto. */
  const buscarPaginas = async base => {
    const todos = [];
    const vistos = new Set();
    for (let pagina = 0; pagina < 5; pagina++) {
      const qs = `npServiceName=${cleanSvc}&limit=1000&offset=${pagina * 1000}`;
      const data = await psnFetchJson(`${base}?${qs}`, env);
      const lista = Array.isArray(data?.trophies) ? data.trophies : [];
      let novos = 0;
      const chavesPagina = new Set();
      for (const t of lista) {
        const chave = (t && t.trophyId !== undefined && t.trophyId !== null)
          ? 'id:' + String(t.trophyId)
          : 'nome:' + String((t && (t.trophyName || t.name)) || '') + '|' + String((t && t.trophyType) || '');
        /* Duplicado dentro da pagina fica (earned OR depois); pagina
           repetida inteira (offset ignorado) nao anexa de novo. */
        if (!vistos.has(chave)) novos++;
        chavesPagina.add(chave);
        if (pagina === 0 || !vistos.has(chave) || novos > 0) todos.push(t);
      }
      chavesPagina.forEach(c => vistos.add(c));
      if (lista.length < 1000 || novos === 0) break;
      const total = Number(data?.totalItemCount);
      if (Number.isFinite(total) && total > 0 && todos.length >= total) break;
    }
    return todos;
  };
  const [defs, userList] = await Promise.all([
    buscarPaginas(`/npCommunicationIds/${cleanId}/trophyGroups/all/trophies`),
    buscarPaginas(`/users/me/npCommunicationIds/${cleanId}/trophyGroups/all/trophies`)
  ]);
  const userMap = new Map();
  for (const u of userList) {
    if (u && u.trophyId !== undefined && u.trophyId !== null) {
      const chave = String(u.trophyId);
      const prev = userMap.get(chave);
      if (!prev) { userMap.set(chave, u); continue; }
      /* trophyId duplicado: earned = OR (a ultima copia nao apaga um
         desbloqueio), data = a mais antiga entre as ganhas. */
      const datas = [prev, u]
        .filter(x => x.earned && x.earnedDateTime)
        .map(x => x.earnedDateTime)
        .sort();
      userMap.set(chave, {
        ...prev, ...u,
        earned: !!(prev.earned || u.earned),
        earnedDateTime: datas[0] || prev.earnedDateTime || u.earnedDateTime
      });
    }
  }

  let done = 0;
  let ult = 0;
  const achs = defs.map(d => {
    const u = userMap.get(String(d.trophyId)) || {};
    const earned = u.earned ? 1 : 0;
    const earnedMs = earned && u.earnedDateTime ? Date.parse(u.earnedDateTime) : NaN;
    const earnedTs = Number.isFinite(earnedMs) && earnedMs > 0 ? Math.floor(earnedMs / 1000) : 0;
    if (earned) {
      done++;
      if (earnedTs > ult) ult = earnedTs;
    }
    const ico = String(d.trophyIconUrl || "").trim();
    const nome = String(d.trophyName || (d.trophyHidden ? "Troféu oculto" : `Troféu #${d.trophyId}`)).trim();
    const desc = String(d.trophyDetail || "").trim();
    const tipo = String(d.trophyType || "").toLowerCase();
    /* a[8] = identidade estável do troféu (mesma posição do api_name da
       Steam no Hub): sem ela, listas PSN só casam por nome/índice e uma
       lista curta podia inflar o total. O prefixo evita colidir com um
       api_name numérico se as listas um dia se misturarem. */
    const identidade = (d.trophyId !== undefined && d.trophyId !== null && String(d.trophyId).trim() !== "")
      ? `psn:${String(d.trophyId).trim()}`
      : "";
    const row = [nome, desc, ico, ico, d.trophyHidden ? 1 : 0, earned, earnedTs, tipo];
    if (identidade) row.push(identidade);
    return row;
  });

  /* Definicao duplicada do mesmo trophyId vira uma linha so (earned OR,
     data mais antiga); sem identidade, nada e fundido. */
  const achsUnicas = [];
  const posPorIdentidade = new Map();
  for (const row of achs) {
    const identidade = row[8] || "";
    if (!identidade || !posPorIdentidade.has(identidade)) {
      if (identidade) posPorIdentidade.set(identidade, achsUnicas.length);
      achsUnicas.push(row);
      continue;
    }
    const atual = achsUnicas[posPorIdentidade.get(identidade)];
    /* Platina so na 2a copia promove a linha unica (tipo nao fica no
       bronze da 1a copia e o plat do retorno nao perde). */
    if (row[7] === 'platinum') atual[7] = 'platinum';
    if (row[5] && !atual[5]) { atual[5] = 1; atual[6] = row[6]; }
    else if (row[5] && atual[5] && row[6] && (!atual[6] || row[6] < atual[6])) atual[6] = row[6];
    for (let i = 0; i < row.length; i++) if (!atual[i] && row[i]) atual[i] = row[i];
    /* Duplicado com nome oculto na 1a copia: nome/descricao reais da
       copia seguinte vencem o generico. */
    if ((atual[0] === 'Troféu oculto' || !atual[0]) && row[0] && row[0] !== 'Troféu oculto') {
      atual[0] = row[0];
      if (row[1]) atual[1] = row[1];
      atual[4] = row[4];
    }
  }
  /* Earned sem definicao correspondente nao some: entra como linha
     oculta com identidade (done conta, tot acompanha). */
  const idsDefinidos = new Set(defs.map(d => String(d && d.trophyId)));
  for (const [chave, u] of userMap) {
    if (idsDefinidos.has(chave) || !u.earned) continue;
    const earnedMs = u.earnedDateTime ? Date.parse(u.earnedDateTime) : NaN;
    achsUnicas.push(['Troféu oculto', '', '', '', 1, 1,
      Number.isFinite(earnedMs) && earnedMs > 0 ? Math.floor(earnedMs / 1000) : 0,
      String(u.trophyType || '').toLowerCase(), `psn:${chave}`]);
  }
  const doneUnico = achsUnicas.filter(a => a[5]).length;
  const ultUnico = achsUnicas.reduce((m, a) => Math.max(m, Number(a[6] || 0)), 0);

  return {
    id,
    svc,
    done: doneUnico,
    tot: achsUnicas.length,
    plat: achsUnicas.some(a => a[5] && a[7] === 'platinum') ? 1 : 0,
    ult: ultUnico,
    achs: achsUnicas
  };
}

function normTitle(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    /* Letras/numeros unicode: titulo japones/coreano nao vira vazio
       (casava com qualquer busca). */
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

async function fetchSgdbHeroes(steamId, q, limit, apiKey) {
  const lim = Math.max(1, Math.min(24, Number(limit) || 12));
  const sgdbReq = async endpoint => {
    const res = await fetch(`https://www.steamgriddb.com/api/v2${endpoint}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      }
    });
    if (!res.ok) {
      const err = new Error(`SteamGridDB HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  };

  let gameId = null;
  let gameName = String(q || "").trim();
  let list = [];

  if (/^\d+$/.test(String(steamId || "").trim())) {
    try {
      const res = await sgdbReq(`/heroes/steam/${encodeURIComponent(steamId)}?limit=${lim}`);
      if (Array.isArray(res?.data) && res.data.length) {
        list = res.data;
        gameId = res.data[0]?.game_id || null;
      }
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  if (!list.length && q) {
    const search = await sgdbReq(`/search/autocomplete/${encodeURIComponent(q)}`);
    const candidates = Array.isArray(search?.data) ? search.data : [];
    const qNorm = normTitle(q);
    const best = candidates.find(g => normTitle(g?.name) === qNorm) || candidates[0];
    if (best?.id) {
      gameId = best.id;
      gameName = best.name || gameName;
      const res = await sgdbReq(`/heroes/game/${encodeURIComponent(best.id)}?limit=${lim}`);
      list = Array.isArray(res?.data) ? res.data : [];
    }
  }

  const heroes = list
    .slice(0, lim)
    .map(h => ({
      url: String(h?.url || "").trim(),
      thumb: String(h?.thumb || h?.url || "").trim(),
      width: Number(h?.width) || 0,
      height: Number(h?.height) || 0,
      style: String(h?.style || "").trim()
    }))
    .filter(h => /^https?:\/\//i.test(h.url));

  return { gameId, gameName, heroes };
}

async function fetchSgdbGrids(steamId, q, limit, apiKey) {
  const lim = Math.max(1, Math.min(24, Number(limit) || 12));
  const dims = "600x900,342x482,660x930";
  const sgdbReq = async endpoint => {
    const res = await fetch(`https://www.steamgriddb.com/api/v2${endpoint}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      }
    });
    if (!res.ok) {
      const err = new Error(`SteamGridDB HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  };

  let gameId = null;
  let gameName = String(q || "").trim();
  let list = [];

  if (/^\d+$/.test(String(steamId || "").trim())) {
    try {
      const res = await sgdbReq(`/grids/steam/${encodeURIComponent(steamId)}?dimensions=${dims}&limit=${lim}`);
      if (Array.isArray(res?.data) && res.data.length) {
        list = res.data;
        gameId = res.data[0]?.game_id || null;
      } else {
        const resAll = await sgdbReq(`/grids/steam/${encodeURIComponent(steamId)}?limit=${lim}`);
        const portrait = (Array.isArray(resAll?.data) ? resAll.data : []).filter(h => (Number(h?.height) || 0) >= (Number(h?.width) || 0));
        if (portrait.length) {
          list = portrait;
          gameId = portrait[0]?.game_id || null;
        }
      }
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  if (!list.length && q) {
    const search = await sgdbReq(`/search/autocomplete/${encodeURIComponent(q)}`);
    const candidates = Array.isArray(search?.data) ? search.data : [];
    const qNorm = normTitle(q);
    const best = candidates.find(g => normTitle(g?.name) === qNorm) || candidates[0];
    if (best?.id) {
      gameId = best.id;
      gameName = best.name || gameName;
      const res = await sgdbReq(`/grids/game/${encodeURIComponent(best.id)}?dimensions=${dims}&limit=${lim}`);
      if (Array.isArray(res?.data) && res.data.length) {
        list = res.data;
      } else {
        const resAll = await sgdbReq(`/grids/game/${encodeURIComponent(best.id)}?limit=${lim}`);
        list = (Array.isArray(resAll?.data) ? resAll.data : []).filter(h => (Number(h?.height) || 0) >= (Number(h?.width) || 0));
      }
    }
  }

  const grids = list
    .slice(0, lim)
    .map(g => ({
      url: String(g?.url || "").trim(),
      thumb: String(g?.thumb || g?.url || "").trim(),
      width: Number(g?.width) || 0,
      height: Number(g?.height) || 0,
      style: String(g?.style || "").trim()
    }))
    .filter(g => /^https?:\/\//i.test(g.url));

  return { gameId, gameName, grids };
}

async function fetchSteamMedia(steamId, q) {
  let appId = /^\d+$/.test(String(steamId || "").trim()) ? String(steamId).trim() : "";

  if (!appId && q) {
    const searchRes = await fetch(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`,
      { headers: { Accept: "application/json" } }
    );
    if (!searchRes.ok) {
      const err = new Error(`Steam search HTTP ${searchRes.status}`);
      err.status = searchRes.status;
      throw err;
    }
    const searchJson = await searchRes.json().catch(() => null);
    const items = Array.isArray(searchJson?.items) ? searchJson.items : [];
    const qNorm = normTitle(q);
    const hit = items.find(it => normTitle(it?.name) === qNorm) || items[0];
    if (hit?.id) appId = String(hit.id);
  }

  if (!appId) {
    return { appId: null, name: "", screenshots: [], background: "", header: "" };
  }

  const detRes = await fetch(
    `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english&cc=US&filters=basic,screenshots,background`,
    { headers: { Accept: "application/json" } }
  );
  if (!detRes.ok) {
    const err = new Error(`Steam appdetails HTTP ${detRes.status}`);
    err.status = detRes.status;
    throw err;
  }
  const detJson = await detRes.json().catch(() => null);
  const entry = detJson?.[String(appId)];
  if (!entry?.success || !entry.data) {
    return { appId: String(appId), name: "", screenshots: [], background: "", header: "" };
  }

  const d = entry.data;
  const screenshots = (Array.isArray(d.screenshots) ? d.screenshots : [])
    .slice(0, 12)
    .map(s => ({
      url: String(s?.path_full || s?.path_thumbnail || "").trim(),
      thumb: String(s?.path_thumbnail || s?.path_full || "").trim()
    }))
    .filter(s => /^https?:\/\//i.test(s.url));

  return {
    appId: String(appId),
    name: String(d.name || "").trim(),
    background: String(d.background_raw || d.background || "").trim(),
    header: String(d.header_image || "").trim(),
    screenshots
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeadersFor(request, env) });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return jsonResp(request, env, { ok: false, error: "Método não suportado." }, 405);
    }

    const expectedKey = String(env.HUB_KEY || "").trim();
    if (expectedKey) {
      const gotKey = request.headers.get("X-Hub-Key") || "";
      if (gotKey !== expectedKey) {
        return jsonResp(request, env, { ok: false, error: "Chave X-Hub-Key inválida." }, 401);
      }
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/health" && request.method === "GET") {
        const npssoAtual = await getNpsso(env);
        const upd = env.PSN_KV ? await env.PSN_KV.get("npsso_updated_at") : null;
        return jsonResp(request, env, {
          ok: true,
          hasNpsso: Boolean(npssoAtual),
          hasKey: Boolean(expectedKey),
          hasKv: Boolean(env.PSN_KV),
          hasSgdbKey: Boolean(String(env.SGDB_KEY || "").trim()),
          features: ["psn", "sgdb", "sgdb-grids", "steam", "trophy-id"],
          npssoUpdatedAt: upd ? Number(upd) : 0
        });
      }

      if (path === "/npsso" && request.method === "POST") {
        if (!expectedKey) {
          return jsonResp(request, env, { ok: false, error: "Defina o Secret HUB_KEY no Worker para proteger a troca do NPSSO." }, 400);
        }
        if (!env.PSN_KV) {
          return jsonResp(request, env, { ok: false, error: "Crie um KV chamado PSN_KV nos Bindings do Worker para salvar o NPSSO pelo Hub." }, 400);
        }
        const body = await request.json().catch(() => null);
        const npssoNovo = String(body?.npsso || "").trim();
        if (!/^[A-Za-z0-9_-]{40,128}$/.test(npssoNovo)) {
          return jsonResp(request, env, { ok: false, error: "Formato de NPSSO inválido." }, 400);
        }
        cachedToken = "";
        cachedTokenExp = 0;
        await getAccessToken(env, true, npssoNovo);
        const updatedAt = Date.now();
        await env.PSN_KV.put("npsso", npssoNovo);
        await env.PSN_KV.put("npsso_updated_at", String(updatedAt));
        cachedNpsso = npssoNovo;
        return jsonResp(request, env, { ok: true, updatedAt });
      }

      if (request.method !== "GET") {
        return jsonResp(request, env, { ok: false, error: "Rota POST não encontrada." }, 404);
      }

      if (path === "/" || path === "/titles") {
        const titles = await fetchAllTitles(env);
        return jsonResp(request, env, { ok: true, total: titles.length, titles });
      }

      if (path === "/trophies") {
        const id = String(url.searchParams.get("id") || "").trim();
        const svcRaw = String(url.searchParams.get("svc") || "trophy2").trim();
        const svc = svcRaw === "trophy" ? "trophy" : svcRaw === "trophy2" ? "trophy2" : "";
        if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || !svc) {
          return jsonResp(request, env, { ok: false, error: "Parâmetros id ou svc inválidos." }, 400);
        }
        const res = await fetchTitleTrophies(id, svc, env);
        return jsonResp(request, env, { ok: true, ...res });
      }

      if (path === "/sgdb/heroes") {
        const apiKey = String(request.headers.get("X-SGDB-Key") || env.SGDB_KEY || "").trim();
        if (!apiKey) {
          return jsonResp(request, env, { ok: false, error: "Chave da API do SteamGridDB não informada." }, 400);
        }
        const steamId = String(url.searchParams.get("steamId") || "").trim();
        const q = String(url.searchParams.get("q") || "").trim();
        const limit = Number(url.searchParams.get("limit")) || 12;
        const res = await fetchSgdbHeroes(steamId, q, limit, apiKey);
        return jsonResp(request, env, { ok: true, ...res });
      }

      if (path === "/sgdb/grids") {
        const apiKey = String(request.headers.get("X-SGDB-Key") || env.SGDB_KEY || "").trim();
        if (!apiKey) {
          return jsonResp(request, env, { ok: false, error: "Chave da API do SteamGridDB não informada." }, 400);
        }
        const steamId = String(url.searchParams.get("steamId") || "").trim();
        const q = String(url.searchParams.get("q") || "").trim();
        const limit = Number(url.searchParams.get("limit")) || 12;
        const res = await fetchSgdbGrids(steamId, q, limit, apiKey);
        return jsonResp(request, env, { ok: true, ...res });
      }

      if (path === "/steam/media") {
        const steamId = String(url.searchParams.get("steamId") || "").trim();
        const q = String(url.searchParams.get("q") || "").trim();
        const res = await fetchSteamMedia(steamId, q);
        return jsonResp(request, env, { ok: true, ...res });
      }

      return jsonResp(request, env, { ok: false, error: "Rota não encontrada." }, 404);
    } catch (err) {
      const status = Number(err?.status) || 500;
      return jsonResp(
        request,
        env,
        { ok: false, error: err?.message || "Erro interno no Worker PSN." },
        status
      );
    }
  }
};
