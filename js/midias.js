/* ---------- chaves e capas ---------- */
const KEYS_KEY = 'hub-midias-chaves-v1', CAPAS_KEY = 'hub-midias-capas-v1', FUNDOS_KEY = 'hub-midias-fundos-v1';
let chaves = lerJSON(KEYS_KEY, {});
let capas = lerJSON(CAPAS_KEY, {});
let fundosCache = lerJSON(FUNDOS_KEY, {});
Object.keys(capas).forEach(k => { if (capas[k] === '') delete capas[k]; });
Object.keys(fundosCache).forEach(k => { if (fundosCache[k] === '') delete fundosCache[k]; });
let ocupado = false;

const PROXY_PADRAO_IGDB = 'http://localhost:8787/igdb';
const proxyIgdb = () => (chaves && chaves.proxyIgdb) || PROXY_PADRAO_IGDB;
const TIMEOUT_FONTE = 10000;
const FONTES_KEY = 'hub-midias-fontes-v1';

async function getJSON(url, headers, signal){
  const r = await fetch(url, {headers: headers || {}, signal});
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/* cada fonte recebe a mídia e um sinal de cancelamento; devolve a URL da capa ou '' */
const isoLocal = d => { const p = n => String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
const MESES_EN_DATA = {jan:'01', feb:'02', mar:'03', apr:'04', may:'05', jun:'06', jul:'07', aug:'08', sep:'09', oct:'10', nov:'11', dec:'12'};
function parseDataISO(raw){
  if (raw == null) return '';
  const s = String(raw).trim();
  if (!s || /^(?:n\/a|null|undefined)$/i.test(s)) return '';
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3]);
    if (ano >= 1850 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31) return `${m[1]}-${m[2]}-${m[3]}`;
    return '';
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(s);
  if (m) {
    const mes = MESES_EN_DATA[m[2].slice(0, 3).toLowerCase()];
    const dia = Number(m[1]), ano = Number(m[3]);
    if (mes && ano >= 1850 && dia >= 1 && dia <= 31) return `${m[3]}-${mes}-${String(dia).padStart(2, '0')}`;
  }
  m = /^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m) {
    const mes = MESES_EN_DATA[m[1].slice(0, 3).toLowerCase()];
    const dia = Number(m[2]), ano = Number(m[3]);
    if (mes && ano >= 1850 && dia >= 1 && dia <= 31) return `${m[3]}-${mes}-${String(dia).padStart(2, '0')}`;
  }
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const ano = Number(m[1]), mes = Number(m[2]);
    if (ano >= 1850 && mes >= 1 && mes <= 12) return `${m[1]}-${m[2]}`;
    return '';
  }
  m = /^(\d{4})$/.exec(s);
  if (m && Number(m[1]) >= 1850) return m[1];
  return '';
}
function melhorDataISO(a, b){
  const pa = parseDataISO(a), pb = parseDataISO(b);
  if (!pa) return pb;
  if (!pb) return pa;
  return pb.length > pa.length ? pb : pa;
}
function pontuarMatchTitulo(lista, titulo, getTitulos, getData, getPop, anoHint = ''){
  if (!Array.isArray(lista) || !lista.length) return [];
  const q = normBusca(titulo);
  const ano = /^\d{4}$/.test(String(anoHint || '')) ? String(anoHint) : '';
  const pontuar = x => {
    const titulos = (getTitulos ? getTitulos(x) : []).filter(Boolean);
    let melhorT = -100;
    for (const raw of titulos) {
      const t = normBusca(raw);
      if (!t) continue;
      let scT = 0;
      if (q && t === q) scT = 1000;
      else if (q && t.startsWith(q + ' ')) scT = 360;
      else if (q && t.startsWith(q)) scT = 240;
      else if (q && t.includes(q)) scT = 120;
      else if (q && q.includes(t) && t.length >= 3) scT = 60;
      if (q) scT -= Math.min(80, Math.abs(t.length - q.length) * 2);
      if (scT > melhorT) melhorT = scT;
    }
    let sc = melhorT === -100 ? 0 : melhorT;
    const dt = getData ? parseDataISO(getData(x)) : '';
    if (dt.length === 10) sc += 140;
    else if (dt.length === 7) sc += 60;
    else if (dt.length === 4) sc += 25;
    if (ano && dt.slice(0, 4) === ano) sc += 180;
    const pop = getPop ? (Number(getPop(x)) || 0) : 0;
    sc += Math.min(70, Math.log10(pop + 1) * 24);
    return sc;
  };
  return [...lista].sort((a, b) => pontuar(b) - pontuar(a));
}
async function tmdbFetch(pathWithQuery, signal){
  const tok = String(chaves?.tmdb || '').trim();
  if (!tok) throw new Error('Chave TMDB ausente');
  const isV4 = /^eyJ/.test(tok);
  const sep = pathWithQuery.includes('?') ? '&' : '?';
  const url = `https://api.themoviedb.org/3${pathWithQuery}${isV4 ? '' : `${sep}api_key=${encodeURIComponent(tok)}`}`;
  const headers = isV4 ? {Authorization: `Bearer ${tok}`, Accept: 'application/json'} : null;
  return getJSON(url, headers, signal);
}
function tmdbTiposParaItem(tipo){
  if (tipo === 'Filme') return ['movie'];
  if (tipo === 'Série') return ['tv'];
  return ['tv', 'movie'];
}
function tmdbExtrairDataReleaseDates(releaseDates){
  const lista = releaseDates?.results;
  if (!Array.isArray(lista) || !lista.length) return '';
  const prio = [3, 4, 2, 1, 5, 6];
  const escolher = rows => {
    if (!Array.isArray(rows)) return '';
    for (const tp of prio) {
      for (const r of rows) {
        if (r && r.type === tp) {
          const d = parseDataISO(r.release_date);
          if (d.length === 10) return d;
        }
      }
    }
    for (const r of rows) {
      const d = parseDataISO(r?.release_date);
      if (d) return d;
    }
    return '';
  };
  const br = lista.find(r => r && r.iso_3166_1 === 'BR');
  const dBr = escolher(br?.release_dates);
  if (dBr) return dBr;
  for (const r of lista) {
    const d = escolher(r?.release_dates);
    if (d) return d;
  }
  return '';
}
async function tmdbDataFilmeDetalhes(id, signal){
  if (!id) return '';
  try {
    const r = await tmdbFetch(`/movie/${id}/release_dates`, signal);
    return tmdbExtrairDataReleaseDates(r);
  } catch {
    return '';
  }
}
async function tmdbBuscarMelhor(titulo, kinds, anoHint = '', signal){
  const listaKinds = Array.isArray(kinds) && kinds.length ? kinds : ['tv', 'movie'];
  const coletar = async lang => {
    const acc = [];
    for (const kind of listaKinds) {
      try {
        const r = await tmdbFetch(`/search/${kind}?language=${lang}&query=${encodeURIComponent(titulo)}`, signal);
        (r.results || []).forEach(x => { if (x) acc.push({kind, item: x}); });
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
      }
    }
    return acc;
  };
  let candidatos = await coletar('pt-BR');
  const temDataFull = arr => arr.some(c => parseDataISO(c.item.release_date || c.item.first_air_date).length === 10);
  if (!candidatos.length || !temDataFull(candidatos)) {
    const en = await coletar('en-US');
    const vistos = new Set(candidatos.map(c => `${c.kind}:${c.item.id}`));
    en.forEach(c => {
      const k = `${c.kind}:${c.item.id}`;
      if (!vistos.has(k)) { vistos.add(k); candidatos.push(c); }
    });
  }
  if (!candidatos.length) return null;
  const ord = pontuarMatchTitulo(
    candidatos,
    titulo,
    c => [c.item.title, c.item.name, c.item.original_title, c.item.original_name],
    c => c.item.release_date || c.item.first_air_date || '',
    c => c.item.popularity || c.item.vote_count || 0,
    anoHint
  );
  const melhor = ord[0];
  let data = parseDataISO(melhor.item.release_date || melhor.item.first_air_date || '');
  if (melhor.kind === 'movie' && data.length < 10) {
    const det = await tmdbDataFilmeDetalhes(melhor.item.id, signal);
    data = melhorDataISO(data, det);
  }
  return {kind: melhor.kind, item: melhor.item, data, todos: ord};
}
const IGDB_CAMPOS = 'fields name,cover.image_id,first_release_date,version_parent,parent_game,game_type,total_rating_count;';
async function igdbQuery(body, s){
  const r = await fetch(proxyIgdb(), {method:'POST', signal: s,
    headers:{'Client-ID': chaves.igdbId, 'Authorization': 'Bearer ' + chaves.igdbTok},
    body});
  if (!r.ok) throw new Error(`IGDB HTTP ${r.status}`);
  return r.json();
}
function ranquearIgdb(lista, termo){
  const q = normBusca(termo);
  const pontuar = x => {
    const t = normBusca(x.name);
    let sc = 0;
    if (q && t === q) sc += 1000;
    else if (q && t.startsWith(q + ' ')) sc += 360;
    else if (q && t.startsWith(q)) sc += 240;
    else if (q && t.includes(q)) sc += 110;
    if (!x.version_parent) sc += 180;
    if (!x.parent_game) sc += 90;
    const gt = x.game_type;
    if (gt == null || gt === 0 || gt === 8 || gt === 9) sc += 120;
    else if (gt >= 1 && gt <= 7) sc -= 140;
    if (x.cover && x.cover.image_id) sc += 60;
    sc += Math.min(80, Math.log10((x.total_rating_count || 0) + 1) * 28);
    if (q) sc -= Math.min(60, Math.abs(t.length - q.length) * 2);
    return sc;
  };
  return [...lista].sort((a, b) => pontuar(b) - pontuar(a));
}
async function igdbBuscarLista(termo, s){
  const limpo = String(termo || '').replace(/["\\]/g, '').trim();
  if (!limpo) return [];
  const q = normBusca(limpo);
  const prim = await igdbQuery(`search "${limpo}"; ${IGDB_CAMPOS} limit 30;`, s);
  const mapa = new Map();
  (prim || []).forEach(x => { if (x && x.id != null) mapa.set(x.id, x); });
  const temExato = [...mapa.values()].some(x => normBusca(x.name) === q && !x.version_parent);
  if (!temExato && limpo.length >= 2) {
    try {
      const seg = await igdbQuery(`where name ~ *"${limpo}"*; ${IGDB_CAMPOS} limit 20;`, s);
      (seg || []).forEach(x => { if (x && x.id != null && !mapa.has(x.id)) mapa.set(x.id, x); });
    } catch {}
  }
  return ranquearIgdb([...mapa.values()], limpo);
}
function igdbMapearItem(x){
  const ts = x.first_release_date;
  return {
    t: x.name,
    capa: x.cover && x.cover.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${x.cover.image_id}.jpg` : '',
    ano: ts ? String(new Date(ts * 1000).getFullYear()) : '',
    data: ts ? isoLocal(new Date(ts * 1000)) : '',
    g: x.id,
    fonte: 'IGDB'
  };
}
const FONTES = {
  tmdb: {nome:'TMDB', tipos:['Filme','Série','Anime'], precisa:'chave TMDB', ok:() => !!chaves.tmdb,
    busca: async (i, s) => {
      const res = await tmdbBuscarMelhor(i.t, tmdbTiposParaItem(tipoOf(i)), (i.l || '').slice(0, 4), s);
      const hit = res?.item?.poster_path ? res.item : res?.todos?.find(c => c.item?.poster_path)?.item;
      return hit?.poster_path ? `https://image.tmdb.org/t/p/w780${hit.poster_path}` : '';
    }},
  igdb: {nome:'IGDB (via proxy)', tipos:['Jogo','DLC'], precisa:'Client ID e token da IGDB', ok:() => !!(chaves.igdbId && chaves.igdbTok),
    busca: async (i, s) => {
      if (i.g != null) {
        const res = await igdbQuery(`fields cover.image_id; where id = ${i.g};`, s);
        const img = res?.[0]?.cover?.image_id;
        if (img) return `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${img}.jpg`;
      }
      const lista = await igdbBuscarLista(i.t, s);
      const hit = lista.find(x => x.cover && x.cover.image_id);
      return hit ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${hit.cover.image_id}.jpg` : '';
    }},
  omdb: {nome:'OMDb', tipos:['Filme','Série','Anime'], precisa:'chave OMDb (gratuita)', ok:() => !!chaves.omdb,
    busca: async (i, s) => {
      const tp = tipoOf(i);
      const tParam = tp === 'Filme' ? '&type=movie' : (tp === 'Série' ? '&type=series' : '');
      const r = await getJSON(`https://www.omdbapi.com/?apikey=${encodeURIComponent(chaves.omdb)}&t=${encodeURIComponent(i.t)}${tParam}`, null, s);
      return r.Poster && r.Poster !== 'N/A' ? melhorarUrlCapa(r.Poster) : '';
    }},
  jikan: {nome:'Jikan (MyAnimeList)', tipos:['Anime','Mangá','Manhwa','Webtoon'], precisa:null, ok:() => true,
    busca: async (i, s) => {
      const tipo = ehMangaTipo(tipoOf(i)) ? 'manga' : 'anime';
      const r = await getJSON(`https://api.jikan.moe/v4/${tipo}?q=${encodeURIComponent(i.t)}&limit=1`, null, s);
      return r.data?.[0]?.images?.jpg?.large_image_url || '';
    }},
  anilist: {nome:'AniList', tipos:['Anime','Mangá','Manhwa','Webtoon'], precisa:null, ok:() => true,
    busca: async (i, s) => {
      const r = await fetch('https://graphql.anilist.co', {method:'POST', signal: s,
        headers:{'Content-Type':'application/json','Accept':'application/json'},
        body: JSON.stringify({query:'query($s:String,$t:MediaType){Media(search:$s,type:$t){coverImage{extraLarge large}}}',
          variables:{s:i.t, t: ehMangaTipo(tipoOf(i)) ? 'MANGA' : 'ANIME'}})});
      if (!r.ok) throw new Error(`AniList HTTP ${r.status}`);
      const c = (await r.json()).data?.Media?.coverImage;
      return (c && (c.extraLarge || c.large)) || '';
    }},
  openlibrary: {nome:'Open Library', tipos:['Livro','HQ','Mangá','Manhwa','Webtoon'], precisa:null, ok:() => true,
    busca: async (i, s) => {
      const t = encodeURIComponent(i.t);
      for (const q of [`title=${t}`, `q=${t}`]){
        const r = await getJSON(`https://openlibrary.org/search.json?${q}&limit=6&fields=title,cover_i,first_publish_year,edition_count`, null, s);
        const docs = (r.docs || []).filter(d => d && d.cover_i);
        if (!docs.length) continue;
        const ord = pontuarMatchTitulo(
          docs,
          i.t,
          x => [x.title],
          x => x.first_publish_year ? String(x.first_publish_year) : '',
          x => x.edition_count || 0,
          (i.l || '').slice(0, 4)
        );
        if (ord[0]?.cover_i) return `https://covers.openlibrary.org/b/id/${ord[0].cover_i}-L.jpg`;
      }
      return '';
    }},
  googlebooks: {nome:'Google Books', tipos:['Livro','HQ','Mangá','Manhwa','Webtoon'], precisa:null, ok:() => true,
    busca: async (i, s) => {
      const lista = await googleBooksBuscar(i.t, s, {anoHint: (i.l || '').slice(0, 4)});
      return lista.find(x => x.capa)?.capa || '';
    }}
};
FONTES.tmdb.data = async (i, s) => {
  const res = await tmdbBuscarMelhor(i.t, tmdbTiposParaItem(tipoOf(i)), (i.l || '').slice(0, 4), s);
  return res?.data || '';
};
FONTES.omdb.data = async (i, s) => {
  const key = encodeURIComponent(chaves.omdb);
  const tp = tipoOf(i);
  const tParam = tp === 'Filme' ? '&type=movie' : (tp === 'Série' ? '&type=series' : '');
  const anoHint = (i.l || '').slice(0, 4);
  if (i._imdbID) {
    const rId = await getJSON(`https://www.omdbapi.com/?apikey=${key}&i=${encodeURIComponent(i._imdbID)}`, null, s);
    const dId = parseDataISO(rId?.Released);
    if (dId) return dId;
    const yId = parseDataISO(String(rId?.Year || '').slice(0, 4));
    if (yId) return yId;
  }
  const r = await getJSON(`https://www.omdbapi.com/?apikey=${key}&t=${encodeURIComponent(i.t)}${tParam}`, null, s);
  let data = parseDataISO(r?.Released);
  if (data.length === 10) return data;
  if (r?.Response === 'False' || !data) {
    const busca = await getJSON(`https://www.omdbapi.com/?apikey=${key}&s=${encodeURIComponent(i.t)}${tParam}`, null, s);
    const ord = pontuarMatchTitulo(
      busca?.Search || [],
      i.t,
      x => [x.Title],
      x => String(x.Year || '').slice(0, 4),
      () => 0,
      anoHint
    );
    const best = ord[0];
    if (best?.imdbID) {
      const det = await getJSON(`https://www.omdbapi.com/?apikey=${key}&i=${encodeURIComponent(best.imdbID)}`, null, s);
      data = melhorDataISO(data, det?.Released);
      if (data.length === 10) return data;
      data = melhorDataISO(data, String(det?.Year || '').slice(0, 4));
    }
  }
  return melhorDataISO(data, String(r?.Year || '').slice(0, 4));
};
FONTES.igdb.data = async (i, s) => {
  if (i.g != null) {
    const res = await igdbQuery(`fields first_release_date; where id = ${i.g};`, s);
    const ts = res?.[0]?.first_release_date;
    if (ts) return isoLocal(new Date(ts * 1000));
  }
  const lista = await igdbBuscarLista(i.t, s);
  const hit = lista.find(x => x.first_release_date);
  return hit ? isoLocal(new Date(hit.first_release_date * 1000)) : '';
};
FONTES.jikan.data = async (i, s) => {
  const tipo = ehMangaTipo(tipoOf(i)) ? 'manga' : 'anime';
  const r = await getJSON(`https://api.jikan.moe/v4/${tipo}?q=${encodeURIComponent(i.t)}&limit=6`, null, s);
  const ord = pontuarMatchTitulo(
    r.data || [],
    i.t,
    x => [x.title_english, x.title, ...(Array.isArray(x.title_synonyms) ? x.title_synonyms : [])],
    x => x.aired?.from || x.published?.from || '',
    x => x.members || 0,
    (i.l || '').slice(0, 4)
  );
  const best = ord[0];
  return parseDataISO(best?.aired?.from || best?.published?.from || '');
};
FONTES.anilist.data = async (i, s) => {
  const r = await fetch('https://graphql.anilist.co', {method:'POST', signal: s,
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body: JSON.stringify({query:'query($s:String,$t:MediaType){Page(perPage:6){media(search:$s,type:$t){title{romaji english native} popularity startDate{year month day}}}}',
      variables:{s:i.t, t: ehMangaTipo(tipoOf(i)) ? 'MANGA' : 'ANIME'}})});
  if (!r.ok) throw new Error(`AniList HTTP ${r.status}`);
  const lista = (await r.json()).data?.Page?.media || [];
  const fmtSd = sd => {
    if (!sd?.year) return '';
    const p = n => String(n).padStart(2, '0');
    if (!sd.month) return String(sd.year);
    if (!sd.day) return `${sd.year}-${p(sd.month)}`;
    return `${sd.year}-${p(sd.month)}-${p(sd.day)}`;
  };
  const ord = pontuarMatchTitulo(
    lista,
    i.t,
    m => [m.title?.english, m.title?.romaji, m.title?.native],
    m => fmtSd(m.startDate),
    m => m.popularity || 0,
    (i.l || '').slice(0, 4)
  );
  return ord[0] ? parseDataISO(fmtSd(ord[0].startDate)) : '';
};
FONTES.tmdb.sugerir = async (termo, tipo, s) => {
  const kinds = tmdbTiposParaItem(tipo);
  const buscarLang = async lang => {
    const res = await Promise.allSettled(kinds.map(kind =>
      tmdbFetch(`/search/${kind}?language=${lang}&query=${encodeURIComponent(termo)}`, s)
        .then(r => (r.results || []).slice(0, 6).map(x => ({kind, x})))
    ));
    return res.flatMap(p => p.status === 'fulfilled' ? p.value : []);
  };
  let rows = await buscarLang('pt-BR');
  if (!rows.length) rows = await buscarLang('en-US');
  if (tipo === 'Anime') {
    rows.sort((a, b) => {
      const aAn = Array.isArray(a.x.genre_ids) && a.x.genre_ids.includes(16) ? 1 : 0;
      const bAn = Array.isArray(b.x.genre_ids) && b.x.genre_ids.includes(16) ? 1 : 0;
      return bAn - aAn;
    });
  }
  return rows.slice(0, 8).map(({x}) => {
    const data = parseDataISO(x.release_date || x.first_air_date || '');
    return {
      t: x.title || x.name,
      capa: x.poster_path ? `https://image.tmdb.org/t/p/w780${x.poster_path}` : '',
      ano: data.slice(0, 4),
      data,
      fonte: 'TMDB'
    };
  });
};
FONTES.omdb.sugerir = async (termo, tipo, s) => {
  const tParam = tipo === 'Filme' ? '&type=movie' : (tipo === 'Série' ? '&type=series' : '');
  const r = await getJSON(`https://www.omdbapi.com/?apikey=${encodeURIComponent(chaves.omdb)}&s=${encodeURIComponent(termo)}${tParam}`, null, s);
  return (r.Search || []).slice(0, 6).map(x => ({
    t: x.Title,
    capa: x.Poster && x.Poster !== 'N/A' ? melhorarUrlCapa(x.Poster) : '',
    ano: String(x.Year || '').slice(0, 4),
    data: '',
    imdbID: x.imdbID || '',
    fonte: 'OMDb'
  }));
};
FONTES.igdb.sugerir = async (termo, tipo, s) => {
  return (await igdbBuscarLista(termo, s)).slice(0, 12).map(igdbMapearItem);
};
FONTES.jikan.sugerir = async (termo, tipo, s) => {
  const kind = ehMangaTipo(tipo) ? 'manga' : 'anime';
  const r = await getJSON(`https://api.jikan.moe/v4/${kind}?q=${encodeURIComponent(termo)}&limit=6`, null, s);
  return (r.data || []).map(x => {
    const data = parseDataISO((x.aired && x.aired.from) || (x.published && x.published.from) || '');
    return {t: x.title_english || x.title, capa: (x.images && x.images.jpg && x.images.jpg.large_image_url) || '', ano: data.slice(0, 4), data, fonte: 'Jikan'};
  });
};
FONTES.anilist.sugerir = async (termo, tipo, s) => {
  const r = await fetch('https://graphql.anilist.co', {method: 'POST', signal: s,
    headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
    body: JSON.stringify({query: 'query($s:String,$t:MediaType){Page(perPage:6){media(search:$s,type:$t){title{romaji english} coverImage{extraLarge large} startDate{year month day}}}}',
      variables: {s: termo, t: ehMangaTipo(tipo) ? 'MANGA' : 'ANIME'}})});
  if (!r.ok) throw new Error(`AniList HTTP ${r.status}`);
  const lista = (await r.json()).data?.Page?.media || [];
  return lista.map(m => {
    const sd = m.startDate;
    const raw = sd && sd.year ? (sd.month ? (sd.day ? `${sd.year}-${String(sd.month).padStart(2, '0')}-${String(sd.day).padStart(2, '0')}` : `${sd.year}-${String(sd.month).padStart(2, '0')}`) : String(sd.year)) : '';
    const data = parseDataISO(raw);
    return {t: (m.title && (m.title.english || m.title.romaji)) || '', capa: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '', ano: data.slice(0, 4), data, fonte: 'AniList'};
  });
};
FONTES.openlibrary.sugerir = async (termo, tipo, s) => {
  const r = await getJSON(`https://openlibrary.org/search.json?q=${encodeURIComponent(termo)}&limit=6&fields=title,cover_i,first_publish_year,author_name`, null, s);
  const docs = (r.docs || []).filter(x => x && x.title);
  const ord = pontuarMatchTitulo(docs, termo, x => [x.title], x => x.first_publish_year ? String(x.first_publish_year) : '', () => 0);
  return ord.map(x => {
    const data = parseDataISO(x.first_publish_year ? String(x.first_publish_year) : '');
    return {t: x.title, capa: x.cover_i ? `https://covers.openlibrary.org/b/id/${x.cover_i}-L.jpg` : '', ano: data.slice(0, 4), data, fonte: 'Open Library'};
  });
};
FONTES.openlibrary.data = async (i, s) => {
  const r = await getJSON(`https://openlibrary.org/search.json?q=${encodeURIComponent(i.t)}&limit=6&fields=title,first_publish_year,edition_count`, null, s);
  const ord = pontuarMatchTitulo(
    r.docs || [],
    i.t,
    x => [x.title],
    x => x.first_publish_year ? String(x.first_publish_year) : '',
    x => x.edition_count || 0,
    (i.l || '').slice(0, 4)
  );
  return parseDataISO(ord[0]?.first_publish_year ? String(ord[0].first_publish_year) : '');
};
FONTES.googlebooks.sugerir = async (termo, tipo, s) => {
  const lista = await googleBooksBuscar(termo, s);
  return lista.slice(0, 6).map(x => ({t: x.t, capa: x.capa, ano: x.data.slice(0, 4), data: x.data, fonte: 'Google Books'}));
};
FONTES.googlebooks.data = async (i, s) => {
  const lista = await googleBooksBuscar(i.t, s, {anoHint: (i.l || '').slice(0, 4)});
  return lista[0]?.data || '';
};
function extrairISBN(raw){
  if (raw == null) return '';
  const limpo = String(raw).replace(/[\s-]+/g, '').toUpperCase();
  if (/^(?:97[89]\d{10}|\d{9}[\dX])$/.test(limpo)) return limpo;
  return '';
}
const ENTIDADES_HTML_LIVRO = {
  amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ',
  mdash:'—', ndash:'–', hellip:'…', lsquo:'‘', rsquo:'’', ldquo:'“', rdquo:'”',
  laquo:'«', raquo:'»', copy:'©', reg:'®', trade:'™', bull:'•', deg:'°', sect:'§',
  ordf:'ª', ordm:'º', iquest:'¿', iexcl:'¡',
  aacute:'á', Aacute:'Á', agrave:'à', Agrave:'À', acirc:'â', Acirc:'Â', atilde:'ã', Atilde:'Ã', auml:'ä', Auml:'Ä',
  eacute:'é', Eacute:'É', egrave:'è', Egrave:'È', ecirc:'ê', Ecirc:'Ê', euml:'ë', Euml:'Ë',
  iacute:'í', Iacute:'Í', igrave:'ì', Igrave:'Ì', icirc:'î', Icirc:'Î', iuml:'ï', Iuml:'Ï',
  oacute:'ó', Oacute:'Ó', ograve:'ò', Ograve:'Ò', ocirc:'ô', Ocirc:'Ô', otilde:'õ', Otilde:'Õ', ouml:'ö', Ouml:'Ö',
  uacute:'ú', Uacute:'Ú', ugrave:'ù', Ugrave:'Ù', ucirc:'û', Ucirc:'Û', uuml:'ü', Uuml:'Ü',
  ccedil:'ç', Ccedil:'Ç', ntilde:'ñ', Ntilde:'Ñ'
};
let _decodificadorTA = null, _decodificadorTAOk = null;
function decodificarEntidadesHTML(str){
  if (!str) return '';
  let s = String(str);
  if (_decodificadorTAOk === null) {
    try {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const ta = document.createElement('textarea');
        ta.innerHTML = '&eacute;';
        _decodificadorTAOk = ta.value === 'é';
        if (_decodificadorTAOk) _decodificadorTA = ta;
      } else {
        _decodificadorTAOk = false;
      }
    } catch {
      _decodificadorTAOk = false;
    }
  }
  if (_decodificadorTAOk && _decodificadorTA) {
    _decodificadorTA.innerHTML = s;
    s = _decodificadorTA.value;
  }
  return s
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c > 0 && c < 1114112 ? String.fromCodePoint(c) : ''; })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { const c = parseInt(h, 16); return c > 0 && c < 1114112 ? String.fromCodePoint(c) : ''; })
    .replace(/&([a-zA-Z]+);/g, (m, k) => ENTIDADES_HTML_LIVRO[k] ?? ENTIDADES_HTML_LIVRO[k.toLowerCase()] ?? m);
}
function limparHtmlLivro(html){
  if (!html) return '';
  let s = String(html);
  for (let i = 0; i < 2; i++) {
    const dec = decodificarEntidadesHTML(s);
    if (dec === s) break;
    s = dec;
  }
  s = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  s = decodificarEntidadesHTML(s);
  return s
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/^(?:--+|___+)\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function ehLixoLivro(titulo, consulta){
  const re = /\b(resumo|summary|study guide|guia de estudo|an[aá]lise completa|fichamento|workbook|caderno de atividades)\b/i;
  if (!titulo || re.test(String(consulta || ''))) return false;
  return re.test(String(titulo));
}
const GENEROS_LIVRO_PT = {
  'fiction': 'Ficção',
  'fantasy': 'Fantasia',
  'science fiction': 'Ficção científica',
  'sci-fi': 'Ficção científica',
  'mystery': 'Mistério',
  'thriller': 'Suspense',
  'thrillers': 'Suspense',
  'suspense': 'Suspense',
  'horror': 'Terror',
  'romance': 'Romance',
  'biography & autobiography': 'Biografia',
  'biography': 'Biografia',
  'history': 'História',
  'philosophy': 'Filosofia',
  'psychology': 'Psicologia',
  'self-help': 'Autoajuda',
  'business & economics': 'Negócios e economia',
  'comics & graphic novels': 'HQs e quadrinhos',
  'young adult fiction': 'Jovem adulto',
  'young adult nonfiction': 'Jovem adulto',
  'young adult': 'Jovem adulto',
  'juvenile fiction': 'Infantojuvenil',
  'juvenile nonfiction': 'Infantojuvenil',
  'classics': 'Clássicos',
  'poetry': 'Poesia',
  'drama': 'Drama',
  'crime': 'Policial',
  'adventure': 'Aventura',
  'dystopian': 'Distopia',
  'nonfiction': 'Não ficção',
  'religion': 'Religião',
  'science': 'Ciência',
  'technology & engineering': 'Tecnologia',
  'computers': 'Computação',
  'true crime': 'True crime',
  'humor': 'Humor',
  'literary criticism': 'Crítica literária',
  'political science': 'Política',
  'social science': 'Ciências sociais',
  'art': 'Arte',
  'music': 'Música',
  'cooking': 'Culinária',
  'travel': 'Viagem',
  'health & fitness': 'Saúde',
  'education': 'Educação',
  'action & adventure': 'Ação e aventura',
  'historical': 'Histórico',
  'supernatural': 'Sobrenatural',
  'magic': 'Magia',
  'short stories': 'Contos',
  'essays': 'Ensaios',
  'memoir': 'Memórias',
  'literary': 'Literatura',
  'contemporary': 'Contemporâneo',
  'dystopias': 'Distopia'
};
function traduzirGenerosLivro(lista){
  if (!Array.isArray(lista) || !lista.length) return [];
  const ignorar = new Set(['general', 'books', 'livros', 'ebooks', 'ebook', 'audiobooks', 'ficção / geral', 'geral']);
  const out = [], vistos = new Set();
  for (const raw of lista) {
    if (!raw || typeof raw !== 'string') continue;
    const partes = raw.split(/\s*[\/,]\s*/);
    for (const p of partes) {
      const limpo = p.trim();
      if (!limpo) continue;
      const k = limpo.toLowerCase();
      if (ignorar.has(k)) continue;
      const traduz = GENEROS_LIVRO_PT[k] || limpo;
      const vk = normBusca(traduz) || traduz.toLowerCase();
      if (!vk || vistos.has(vk)) continue;
      vistos.add(vk);
      out.push(traduz);
      if (out.length >= 6) return out;
    }
  }
  return out;
}
async function appleBooksBuscar(termo, s){
  const q = String(termo || '').trim();
  if (!q) return [];
  const consultar = async (country, extra) => {
    const r = await getJSON(`https://itunes.apple.com/search?media=ebook&entity=ebook&country=${country}${extra}&term=${encodeURIComponent(q)}`, null, s);
    return Array.isArray(r?.results) ? r.results : [];
  };
  let rows = await consultar('br', '&lang=pt_br&limit=8');
  if (!rows.length) rows = await consultar('us', '&limit=6');
  if (!rows.length) return [];
  const filtrados = rows.filter(x => !ehLixoLivro(x.trackName, q));
  const base = filtrados.length ? filtrados : rows;
  const ord = pontuarMatchTitulo(
    base,
    q,
    x => [x.trackName],
    x => x.releaseDate || '',
    x => x.userRatingCount || 0
  );
  return ord.map(x => ({
    t: x.trackName || '',
    autor: x.artistName || '',
    capa: x.artworkUrl100 ? melhorarUrlCapa(x.artworkUrl100) : '',
    data: parseDataISO(x.releaseDate || ''),
    sinopse: limparHtmlLivro(x.description || ''),
    generos: traduzirGenerosLivro(Array.isArray(x.genres) ? x.genres : []),
    fonte: 'Apple Books (BR)'
  })).filter(x => x.t);
}
async function buscarBrasilApiISBN(isbn, s){
  const limpo = extrairISBN(isbn);
  if (!limpo) return null;
  const r = await getJSON(`https://brasilapi.com.br/api/isbn/v1/${encodeURIComponent(limpo)}`, null, s);
  if (!r || (!r.title && !r.synopsis)) return null;
  return {
    t: r.title || '',
    autores: Array.isArray(r.authors) ? r.authors.filter(Boolean) : [],
    editora: r.publisher || '',
    sinopse: limparHtmlLivro(r.synopsis || ''),
    paginas: Number(r.page_count) > 0 ? Number(r.page_count) : 0,
    generos: traduzirGenerosLivro(Array.isArray(r.subjects) ? r.subjects : []),
    capa: r.cover_url ? melhorarUrlCapa(r.cover_url) : '',
    data: parseDataISO(r.year ? String(r.year) : ''),
    isbn: r.isbn || limpo,
    fonte: 'BrasilAPI (CBL)'
  };
}
async function googleBooksBuscar(termo, s, opts = {}){
  const q = String(termo || '').trim();
  if (!q) return [];
  const isbn = extrairISBN(q);
  const mapear = items => (items || []).filter(x => x && x.volumeInfo && x.volumeInfo.title).map(x => {
    const v = x.volumeInfo;
    const l = v.imageLinks || {};
    const rawCapa = l.extraLarge || l.large || l.medium || l.thumbnail || l.smallThumbnail || '';
    const ids = Array.isArray(v.industryIdentifiers) ? v.industryIdentifiers : [];
    const isbn13 = ids.find(id => id && id.type === 'ISBN_13')?.identifier || '';
    const isbn10 = ids.find(id => id && id.type === 'ISBN_10')?.identifier || '';
    return {
      t: v.title || '',
      subtitulo: v.subtitle || '',
      autores: Array.isArray(v.authors) ? v.authors.filter(Boolean) : [],
      editora: v.publisher || '',
      sinopse: limparHtmlLivro(v.description || ''),
      paginas: Number(v.pageCount) > 0 ? Number(v.pageCount) : 0,
      generos: traduzirGenerosLivro(Array.isArray(v.categories) ? v.categories : []),
      capa: rawCapa ? melhorarUrlCapa(rawCapa) : '',
      data: parseDataISO(v.publishedDate || ''),
      isbn: extrairISBN(isbn13 || isbn10),
      idioma: v.language || '',
      ratingsCount: Number(v.ratingsCount) || 0,
      fonte: 'Google Books'
    };
  });
  let lista = [];
  if (isbn) {
    const r = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&maxResults=4`, null, s);
    lista = mapear(r.items);
  } else {
    const rPt = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&langRestrict=pt&printType=books&maxResults=8`, null, s);
    const pt = mapear(rPt.items).filter(x => !ehLixoLivro(x.t, q));
    const bomPt = pt.some(x => x.capa || x.sinopse);
    lista = pt;
    if (!pt.length || !bomPt) {
      const rAll = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&printType=books&maxResults=8`, null, s);
      const todos = mapear(rAll.items).filter(x => !ehLixoLivro(x.t, q));
      const vistos = new Set(lista.map(x => `${normBusca(x.t)}|${x.isbn}|${x.idioma}`));
      todos.forEach(x => {
        const k = `${normBusca(x.t)}|${x.isbn}|${x.idioma}`;
        if (!vistos.has(k)) { vistos.add(k); lista.push(x); }
      });
    }
  }
  if (!lista.length) return [];
  const qNorm = normBusca(q);
  const anoHint = /^\d{4}$/.test(String(opts.anoHint || '')) ? String(opts.anoHint) : '';
  const pontuar = x => {
    const t = normBusca(x.t);
    let sc = 0;
    if (!isbn && qNorm) {
      if (t === qNorm) sc += 1000;
      else if (t.startsWith(qNorm + ' ')) sc += 360;
      else if (t.startsWith(qNorm)) sc += 240;
      else if (t.includes(qNorm)) sc += 120;
      else if (qNorm.includes(t) && t.length >= 3) sc += 60;
      sc -= Math.min(80, Math.abs(t.length - qNorm.length) * 2);
    }
    if ((x.idioma || '').toLowerCase().startsWith('pt')) sc += 220;
    if (x.capa) sc += 80;
    if (x.sinopse) sc += 90;
    if (x.paginas > 0) sc += 40;
    if (x.isbn) sc += 35;
    if (x.data.length === 10) sc += 40;
    else if (x.data.length === 7) sc += 20;
    else if (x.data.length === 4) sc += 10;
    if (anoHint && x.data.slice(0, 4) === anoHint) sc += 120;
    sc += Math.min(40, Math.log10((x.ratingsCount || 0) + 1) * 16);
    return sc;
  };
  return [...lista].sort((a, b) => pontuar(b) - pontuar(a));
}
FONTES.applebooks = {
  nome: 'Apple Books (BR)',
  tipos: ['Livro', 'HQ'],
  precisa: null,
  ok: () => true,
  busca: async (i, s) => {
    const lista = await appleBooksBuscar(i.t, s);
    return lista.find(x => x.capa)?.capa || '';
  },
  data: async (i, s) => {
    const lista = await appleBooksBuscar(i.t, s);
    return lista.find(x => x.data)?.data || '';
  },
  sugerir: async (termo, tipo, s) => {
    const lista = await appleBooksBuscar(termo, s);
    return lista.slice(0, 6).map(x => ({t: x.t, capa: x.capa, ano: x.data.slice(0, 4), data: x.data, fonte: x.fonte}));
  }
};
async function buscarDataTVMaze(titulo, anoHint = '', s){
  const r = await getJSON(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(titulo)}`, null, s);
  const ord = pontuarMatchTitulo(
    Array.isArray(r) ? r : [],
    titulo,
    x => [x.show?.name],
    x => x.show?.premiered || '',
    x => x.show?.weight || 0,
    anoHint
  );
  return parseDataISO(ord[0]?.show?.premiered || '');
}
async function buscarDataITunes(titulo, media, entity, anoHint = '', s){
  const r = await getJSON(`https://itunes.apple.com/search?media=${encodeURIComponent(media)}&entity=${encodeURIComponent(entity)}&limit=6&term=${encodeURIComponent(titulo)}`, null, s);
  const ord = pontuarMatchTitulo(
    r?.results || [],
    titulo,
    x => [x.trackName, x.collectionName],
    x => x.releaseDate || '',
    () => 0,
    anoHint
  );
  return parseDataISO(ord[0]?.releaseDate || '');
}
async function buscarDataFallbackLivre(i, s, jaTentados = new Set()){
  const tp = tipoOf(i);
  const anoHint = (i.l || '').slice(0, 4);
  let melhor = '', fonte = '';
  const aplicar = (d, f) => {
    const nd = melhorDataISO(melhor, d);
    if (nd && nd !== melhor) { melhor = nd; fonte = f; }
  };
  const tentar = async (fn, f) => {
    if (melhor.length === 10) return;
    try {
      const d = await fn();
      if (d) aplicar(d, f);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
    }
  };
  if (tp === 'Filme') {
    await tentar(() => buscarDataITunes(i.t, 'movie', 'movie', anoHint, s), 'iTunes');
  } else if (tp === 'Série') {
    await tentar(() => buscarDataTVMaze(i.t, anoHint, s), 'TVMaze');
    await tentar(() => buscarDataITunes(i.t, 'tvShow', 'tvSeason', anoHint, s), 'iTunes');
  } else if (tp === 'Anime') {
    if (!jaTentados.has('jikan')) await tentar(() => FONTES.jikan.data(i, s), FONTES.jikan.nome);
    if (!jaTentados.has('anilist')) await tentar(() => FONTES.anilist.data(i, s), FONTES.anilist.nome);
    await tentar(() => buscarDataTVMaze(i.t, anoHint, s), 'TVMaze');
    await tentar(() => buscarDataITunes(i.t, 'movie', 'movie', anoHint, s), 'iTunes');
  } else if (tp === 'Livro' || tp === 'HQ') {
    if (!jaTentados.has('applebooks')) await tentar(() => FONTES.applebooks.data(i, s), FONTES.applebooks.nome);
    if (!jaTentados.has('googlebooks')) await tentar(() => FONTES.googlebooks.data(i, s), FONTES.googlebooks.nome);
    if (!jaTentados.has('openlibrary')) await tentar(() => FONTES.openlibrary.data(i, s), FONTES.openlibrary.nome);
  } else if (i.c === 'audiovisual') {
    await tentar(() => buscarDataITunes(i.t, 'movie', 'movie', anoHint, s), 'iTunes');
    await tentar(() => buscarDataTVMaze(i.t, anoHint, s), 'TVMaze');
  }
  return melhor ? {data: melhor, fonte} : null;
}
async function buscarDataItem(i){
  if (!i || !i.t) return null;
  const ids = fontesAplicaveis(i).filter(id => FONTES[id].data);
  if (i.c === 'audiovisual' && !tipoOf(i)) {
    ['tmdb', 'omdb'].forEach(id => {
      if (!ids.includes(id) && FONTES[id] && configFontes.on[id] !== false && FONTES[id].ok()) ids.push(id);
    });
  }
  const tentados = new Set(ids);
  let melhor = '', fonte = '';
  for (const id of ids) {
    if (melhor.length === 10) break;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
    try {
      const d = await FONTES[id].data(i, ctrl.signal);
      clearTimeout(timer);
      const nd = melhorDataISO(melhor, d);
      if (nd && nd !== melhor) { melhor = nd; fonte = FONTES[id].nome; }
    } catch (err) {
      clearTimeout(timer);
      ultimoErroFonte = `${FONTES[id].nome}: ${err.name === 'AbortError' ? 'mais de 10 s' : err.message}`;
    }
  }
  if (melhor.length < 10 && (i.c === 'audiovisual' || ['Filme', 'Série', 'Anime', 'Livro', 'HQ'].includes(tipoOf(i)))) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
    try {
      const fb = await buscarDataFallbackLivre(i, ctrl.signal, tentados);
      clearTimeout(timer);
      if (fb) {
        const nd = melhorDataISO(melhor, fb.data);
        if (nd && nd !== melhor) { melhor = nd; fonte = fb.fonte; }
      }
    } catch (err) {
      clearTimeout(timer);
      ultimoErroFonte = `Fallback: ${err.name === 'AbortError' ? 'mais de 10 s' : err.message}`;
    }
  }
  return melhor ? {data: melhor, fonte} : null;
}
async function mangadexBusca(termo, limite, s){
  const r = await getJSON(`https://api.mangadex.org/manga?title=${encodeURIComponent(termo)}&limit=${limite}&includes[]=cover_art`, null, s);
  return (r.data || []).map(m => {
    const at = m.attributes || {};
    const titulo = (at.title && (at.title.en || Object.values(at.title)[0])) || '';
    const cov = (m.relationships || []).find(x => x.type === 'cover_art');
    const arq = cov && cov.attributes && cov.attributes.fileName;
    return {t: titulo, capa: arq ? `https://uploads.mangadex.org/covers/${m.id}/${arq}.512.jpg` : '', ano: at.year ? String(at.year) : '', fonte: 'MangaDex'};
  });
}
FONTES.mangadex = {nome: 'MangaDex', tipos: ['Mangá', 'Manhwa', 'Webtoon'], precisa: null, ok: () => true,
  busca: async (i, s) => { const r = await mangadexBusca(i.t, 1, s); return r[0] ? r[0].capa : ''; },
  sugerir: (termo, tipo, s) => mangadexBusca(termo, 6, s)
};
function steamHeroInfoDe(i){
  if (!i || i.c !== 'jogo') return null;
  const ids = typeof idsConquistaDe === 'function' ? idsConquistaDe(i) : (i.steamId ? [i.steamId] : []);
  const sid = ids.find(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x)) && /^\d+$/.test(String(x)));
  if (!sid) return null;
  return {
    appId: sid,
    url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${sid}/library_hero.jpg`,
    fallback: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${sid}/header.jpg`
  };
}

function fundoDe(i){
  const capaFallback = i ? capaDe(i) : '';
  if (!i) return {url:'', manual:false, blur:false, fallback:''};
  if (i.fundo && /^https?:\/\//i.test(i.fundo)) {
    return {url: i.fundo, manual: true, blur: false, fallback: capaFallback, coverFallback: capaFallback};
  }
  const c = fundosCache[i.key];
  if (typeof c === 'string' && /^https?:\/\//i.test(c)) {
    return {url: c, manual: false, blur: false, fallback: capaFallback, coverFallback: capaFallback};
  }
  const sh = steamHeroInfoDe(i);
  if (sh) {
    return {url: sh.url, manual: false, blur: false, fallback: sh.fallback, coverFallback: capaFallback, steamHero: true};
  }
  return {url: capaFallback, manual: false, blur: true, fallback: '', coverFallback: ''};
}

function hubWorkerBase(){
  return String((typeof conquistasCfg !== 'undefined' && conquistasCfg?.psnWorker) || '').trim().replace(/\/+$/, '');
}
function hubWorkerHeaders(extra){
  const base = typeof headersPsnWorker === 'function' ? headersPsnWorker() : {};
  return Object.assign({}, base, extra || {});
}

async function buscarOpcoesFundo(i){
  const tipoAtual = tipoOf(i);
  const falhas = [];
  const sgdbOut = [];
  const steamOut = [];
  const igdbOut = [];
  const rawgOut = [];
  const tmdbOut = [];
  const anilistOut = [];
  const vistas = new Set();
  const pushItem = (lista, u, fonte, grupo, titulo, thumb) => {
    const url = typeof u === 'string' ? u.trim() : '';
    if (!url || !/^https?:\/\//i.test(url) || vistas.has(url)) return;
    vistas.add(url);
    const th = (typeof thumb === 'string' && /^https?:\/\//i.test(thumb.trim())) ? thumb.trim() : url;
    lista.push({u: url, thumb: th, fonte, grupo: grupo || fonte, titulo: titulo || i.t});
  };
  const sh = steamHeroInfoDe(i);
  if (sh) {
    pushItem(steamOut, sh.url, 'Steam Hero', 'Steam', i.t);
    pushItem(steamOut, `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${sh.appId}/page_bg_raw.jpg`, 'Steam BG', 'Steam', i.t);
    pushItem(steamOut, sh.fallback, 'Steam Header', 'Steam', i.t);
  }
  const workerBase = hubWorkerBase();
  const steamAppIdInicial = sh ? sh.appId : '';
  const tarefas = [];
  if (i.c === 'jogo' && workerBase && chaves.sgdb) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const qs = new URLSearchParams({limit: '12', q: i.t || ''});
        if (steamAppIdInicial) qs.set('steamId', steamAppIdInicial);
        const r = await fetch(`${workerBase}/sgdb/heroes?${qs.toString()}`, {
          headers: hubWorkerHeaders({'X-SGDB-Key': chaves.sgdb}),
          signal: ctrl.signal
        });
        if (r.status === 404) {
          falhas.push('SteamGridDB (atualize o Worker no Cloudflare)');
          return;
        }
        const data = await r.json().catch(() => null);
        if (!r.ok || data?.ok === false) throw new Error(data?.error || `HTTP ${r.status}`);
        (data?.heroes || []).forEach(h => {
          pushItem(sgdbOut, h.url, 'SteamGridDB', 'SteamGridDB', data.gameName || i.t, h.thumb);
        });
      } catch (err) {
        falhas.push(`SteamGridDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (i.c === 'jogo' && workerBase) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const qs = new URLSearchParams({q: i.t || ''});
        if (steamAppIdInicial) qs.set('steamId', steamAppIdInicial);
        const r = await fetch(`${workerBase}/steam/media?${qs.toString()}`, {
          headers: hubWorkerHeaders(),
          signal: ctrl.signal
        });
        if (r.status === 404) {
          if (!sh) falhas.push('Steam Store (atualize o Worker no Cloudflare)');
          return;
        }
        const data = await r.json().catch(() => null);
        if (!r.ok || data?.ok === false) throw new Error(data?.error || `HTTP ${r.status}`);
        if (data?.appId) {
          const tit = data.name || i.t;
          pushItem(steamOut, `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${data.appId}/library_hero.jpg`, 'Steam Hero', 'Steam', tit);
          pushItem(steamOut, data.background || `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${data.appId}/page_bg_raw.jpg`, 'Steam BG', 'Steam', tit);
          pushItem(steamOut, data.header || `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${data.appId}/header.jpg`, 'Steam Header', 'Steam', tit);
          (data.screenshots || []).slice(0, 8).forEach(s => {
            pushItem(steamOut, s.url, 'Steam Tela', 'Steam', tit, s.thumb);
          });
        }
      } catch (err) {
        if (!sh) falhas.push(`Steam Store: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (i.c === 'jogo' && chaves.igdbId && chaves.igdbTok) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        let game = null;
        if (i.g != null) {
          const r = await igdbQuery(`fields name,artworks.image_id,screenshots.image_id; where id = ${i.g};`, ctrl.signal);
          game = r?.[0] || null;
        }
        if (!game) {
          const lista = await igdbBuscarLista(i.t, ctrl.signal);
          const top = lista[0];
          if (top?.id) {
            const r = await igdbQuery(`fields name,artworks.image_id,screenshots.image_id; where id = ${top.id};`, ctrl.signal);
            game = r?.[0] || null;
          }
        }
        if (game) {
          (game.artworks || []).slice(0, 10).forEach(a => a?.image_id && pushItem(igdbOut, `https://images.igdb.com/igdb/image/upload/t_1080p/${a.image_id}.jpg`, 'IGDB Artwork', 'IGDB', game.name));
          (game.screenshots || []).slice(0, 8).forEach(s => s?.image_id && pushItem(igdbOut, `https://images.igdb.com/igdb/image/upload/t_1080p/${s.image_id}.jpg`, 'IGDB Tela', 'IGDB', game.name));
        }
      } catch (err) {
        falhas.push(`IGDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (i.c === 'jogo' && chaves.rawg) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const r = await getJSON(`https://api.rawg.io/api/games?key=${encodeURIComponent(chaves.rawg)}&search=${encodeURIComponent(i.t)}&page_size=5`, null, ctrl.signal);
        const lista = Array.isArray(r?.results) ? r.results : [];
        const qNorm = normBusca(i.t);
        const top = lista.find(g => normBusca(g?.name) === qNorm) || lista[0];
        if (top) {
          const tit = top.name || i.t;
          if (top.background_image) pushItem(rawgOut, top.background_image, 'RAWG Fundo', 'RAWG', tit);
          let telas = (Array.isArray(top.short_screenshots) ? top.short_screenshots : [])
            .map(s => s?.image)
            .filter(u => u && u !== top.background_image);
          if (telas.length < 3 && top.id) {
            try {
              const rs = await getJSON(`https://api.rawg.io/api/games/${encodeURIComponent(top.id)}/screenshots?key=${encodeURIComponent(chaves.rawg)}&page_size=8`, null, ctrl.signal);
              const extras = (Array.isArray(rs?.results) ? rs.results : []).map(s => s?.image).filter(Boolean);
              telas = [...telas, ...extras];
            } catch {}
          }
          telas.slice(0, 8).forEach(u => pushItem(rawgOut, u, 'RAWG Tela', 'RAWG', tit));
        }
      } catch (err) {
        falhas.push(`RAWG: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (['Filme', 'Série', 'Anime'].includes(tipoAtual) && chaves.tmdb) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const kind = tipoAtual === 'Filme' ? 'movie' : 'tv';
        const r = await getJSON(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(chaves.tmdb)}&language=pt-BR&query=${encodeURIComponent(i.t)}`, null, ctrl.signal);
        const top = (r.results || []).find(x => x.backdrop_path) || r.results?.[0];
        if (top) {
          if (top.backdrop_path) pushItem(tmdbOut, `https://image.tmdb.org/t/p/w1280${top.backdrop_path}`, 'TMDB', 'TMDB', top.title || top.name);
          try {
            const imgs = await getJSON(`https://api.themoviedb.org/3/${kind}/${top.id}/images?api_key=${encodeURIComponent(chaves.tmdb)}`, null, ctrl.signal);
            (imgs.backdrops || []).slice(0, 12).forEach(b => b?.file_path && pushItem(tmdbOut, `https://image.tmdb.org/t/p/w1280${b.file_path}`, 'TMDB Backdrop', 'TMDB', top.title || top.name));
          } catch {}
        }
      } catch (err) {
        falhas.push(`TMDB: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  if (['Anime', 'Mangá', 'Manhwa', 'Webtoon'].includes(tipoAtual)) {
    tarefas.push((async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try {
        const r = await fetch('https://graphql.anilist.co', {
          method: 'POST', signal: ctrl.signal,
          headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
          body: JSON.stringify({
            query: 'query($s:String,$t:MediaType){Page(perPage:5){media(search:$s,type:$t){title{english romaji} bannerImage}}}',
            variables: {s: i.t, t: ehMangaTipo(tipoAtual) ? 'MANGA' : 'ANIME'}
          })
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const lista = (await r.json()).data?.Page?.media || [];
        lista.forEach(m => m?.bannerImage && pushItem(anilistOut, m.bannerImage, 'AniList', 'AniList', m.title?.english || m.title?.romaji));
      } catch (err) {
        falhas.push(`AniList: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
      } finally { clearTimeout(timer); }
    })());
  }
  await Promise.all(tarefas);
  const merged = [...sgdbOut, ...steamOut, ...igdbOut, ...rawgOut, ...tmdbOut, ...anilistOut];
  return {itens: merged.slice(0, 48), falhas};
}

const _fundosEmVoo = new Set();
async function buscarFundoAuto(i){
  if (!i || i.fundo || fundosCache[i.key] !== undefined || steamHeroInfoDe(i) || _fundosEmVoo.has(i.key)) return;
  _fundosEmVoo.add(i.key);
  try {
    const {itens} = await buscarOpcoesFundo(i);
    const hit = itens[0]?.u || null;
    fundosCache[i.key] = hit;
    gravarJSON(FUNDOS_KEY, fundosCache);
    if (hit && typeof modalKey !== 'undefined' && modalKey === i.key && modalAberto()) {
      const hero = document.querySelector('#sheet .det-hero');
      const img = hero?.querySelector('.det-hero-img');
      if (hero && img) {
        hero.classList.remove('is-blur', 'is-empty');
        img.dataset.fb = capaDe(i) || '';
        img.dataset.cfb = '';
        img.src = hit;
      }
    }
  } catch {}
  finally { _fundosEmVoo.delete(i.key); }
}

const FONTES_PADRAO = ['tmdb','omdb','igdb','jikan','anilist','mangadex','applebooks','googlebooks','openlibrary'];

let configFontes = lerJSON(FONTES_KEY, {});
function normalizarFontes(){
  configFontes.on = configFontes.on || {};
  const salvas = (configFontes.ordem || []).filter(id => FONTES[id]);
  if (salvas.length && FONTES.applebooks && !salvas.includes('applebooks')) {
    const idxLivro = salvas.findIndex(id => id === 'openlibrary' || id === 'googlebooks');
    if (idxLivro >= 0) salvas.splice(idxLivro, 0, 'applebooks');
    else salvas.push('applebooks');
  }
  configFontes.ordem = [...salvas, ...FONTES_PADRAO.filter(id => !salvas.includes(id))];
}
normalizarFontes();
const gravarFontes = () => gravarJSON(FONTES_KEY, configFontes);
const fontesAplicaveis = i => configFontes.ordem.filter(id =>
  FONTES[id].tipos.includes(tipoOf(i)) && configFontes.on[id] !== false && FONTES[id].ok());

let ultimoErroFonte = '';
async function buscarEmFontes(i, ids, metodo = 'busca'){
  for (const id of ids){
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
    try {
      const url = await FONTES[id][metodo](i, ctrl.signal);
      clearTimeout(timer);
      if (url) return {url, fonte: FONTES[id].nome};
    } catch (err) {
      clearTimeout(timer);
      ultimoErroFonte = `${FONTES[id].nome}: ${err.name === 'AbortError' ? 'mais de 10 s' : err.message}`;
    }
  }
  return null;
}

async function sugerirMidias(termo, cat, tipo){
  const tipoAtual = cat === 'jogo' ? 'Jogo' : tipo;
  const ids = configFontes.ordem.filter(id => FONTES[id].sugerir && FONTES[id].tipos.includes(tipoAtual) && configFontes.on[id] !== false && FONTES[id].ok());
  const falhas = [];
  const porFonte = await Promise.all(ids.map(async id => {
    const tentar = async (ultima) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
      try { return await FONTES[id].sugerir(termo, tipoAtual, ctrl.signal); }
      catch (err) {
        if (!ultima && /429/.test(err.message)) { clearTimeout(timer); await new Promise(r => setTimeout(r, 1500)); return tentar(true); }
        falhas.push(`${FONTES[id].nome}: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
        return [];
      } finally { clearTimeout(timer); }
    };
    return tentar(false);
  }));
  const listas = [...porFonte];
  const isbnSug = cat === 'livro' ? extrairISBN(termo) : '';
  if (isbnSug) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
    try {
      const b = await buscarBrasilApiISBN(isbnSug, ctrl.signal);
      if (b && b.t) {
        listas.unshift([{t: b.t, capa: b.capa, ano: b.data.slice(0, 4), data: b.data, fonte: b.fonte}]);
      }
    } catch (err) {
      falhas.push(`BrasilAPI: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
    } finally { clearTimeout(timer); }
  }
  if (cat === 'audiovisual' && ids.length === 0) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_FONTE);
    try {
      if (tipoAtual === 'Filme') {
        const r = await getJSON(`https://itunes.apple.com/search?media=movie&entity=movie&limit=6&term=${encodeURIComponent(termo)}`, null, ctrl.signal);
        listas.push((r.results || []).map(x => {
          const data = parseDataISO(x.releaseDate || '');
          const capa = (x.artworkUrl100 || '').replace(/100x100bb/i, '600x600bb');
          return {t: x.trackName || '', capa, ano: data.slice(0, 4), data, fonte: 'iTunes'};
        }));
      } else if (tipoAtual === 'Série') {
        const r = await getJSON(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(termo)}`, null, ctrl.signal);
        listas.push((Array.isArray(r) ? r : []).slice(0, 6).map(x => {
          const sh = x.show || {};
          const data = parseDataISO(sh.premiered || '');
          const capa = (sh.image && (sh.image.original || sh.image.medium)) || '';
          return {t: sh.name || '', capa, ano: data.slice(0, 4), data, fonte: 'TVMaze'};
        }));
      }
    } catch (err) {
      falhas.push(`Busca livre: ${err.name === 'AbortError' ? 'demorou demais' : err.message}`);
    } finally { clearTimeout(timer); }
  }
  const mapa = new Map(), out = [];
  listas.flat().forEach(r => {
    if (!r || !r.t) return;
    const baseK = normBusca(r.t) || r.t.toLowerCase();
    const dNorm = parseDataISO(r.data);
    const anoNorm = String(r.ano || dNorm.slice(0, 4) || '').slice(0, 4);
    const bucket = mapa.get(baseK);
    if (bucket) {
      const prev = bucket.find(x => !x.ano || !anoNorm || String(x.ano).slice(0, 4) === anoNorm);
      if (prev) {
        if (!prev.capa && r.capa) prev.capa = r.capa;
        if (!prev.ano && anoNorm) prev.ano = anoNorm;
        const mData = melhorDataISO(prev.data, dNorm);
        if (mData) prev.data = mData;
        if (!prev.imdbID && r.imdbID) prev.imdbID = r.imdbID;
        if (prev.g == null && r.g != null) prev.g = r.g;
        return;
      }
    }
    const entry = {...r, ano: anoNorm, data: dNorm};
    if (bucket) bucket.push(entry);
    else mapa.set(baseK, [entry]);
    out.push(entry);
  });
  return {itens: out.slice(0, 16), falhas};
}

async function buscarCapasPendentes(){
  if (ocupado) return;
  const btn = document.getElementById('buscarCapas'), ks = document.getElementById('kstatus');
  const pend = ITEMS.filter(i => capas[i.key] === undefined && !i.capa && !i.travado);
  if (!pend.length) { ks.textContent = 'Nenhuma capa pendente.'; return; }
  ocupado = true; btn.disabled = true; ultimoErroFonte = '';
  const cont = {ok:0, nao:0, semFonte:0};
  let feitos = 0;
  for (const i of pend){
    ks.textContent = `Buscando ${feitos + 1} de ${pend.length}: ${i.t}`;
    const ids = fontesAplicaveis(i);
    if (!ids.length) { cont.semFonte++; continue; }
    const achou = await buscarEmFontes(i, ids);
    if (achou) { capas[i.key] = {u: achou.url, f: achou.fonte}; cont.ok++; }
    else { capas[i.key] = null; cont.nao++; }
    feitos++;
    if (feitos % 10 === 0) { gravarJSON(CAPAS_KEY, capas); render(); }
    await new Promise(r => setTimeout(r, 150));
  }
  gravarJSON(CAPAS_KEY, capas);
  ocupado = false; btn.disabled = false; render();
  notificar(`Busca de capas: ${cont.ok} encontrada(s), ${cont.nao} não achada(s), ${cont.semFonte} sem fonte ativa.`);
  ks.textContent = `Encontradas: ${cont.ok}. Não achadas em nenhuma fonte: ${cont.nao}. Sem fonte ativa para a categoria: ${cont.semFonte}.` +
    (ultimoErroFonte ? ` Último erro de fonte: ${ultimoErroFonte}.` : '');
}

async function buscarDatasFaltantes(){
  if (ocupado) return;
  const btn = document.getElementById('buscarDatasFaltantes'), ks = document.getElementById('kstatus');
  const pend = ITEMS.filter(i => !i.l && !i.travado);
  if (!pend.length) {
    if (ks) ks.textContent = 'Nenhuma mídia sem data de lançamento.';
    if (typeof toast === 'function') toast('Nenhuma mídia sem data de lançamento.');
    return;
  }
  ocupado = true;
  if (btn) btn.disabled = true;
  ultimoErroFonte = '';
  let ok = 0, nao = 0, feitos = 0;
  try {
    for (const i of pend) {
      if (ks) ks.textContent = `Buscando data ${feitos + 1} de ${pend.length}: ${i.t}`;
      const res = await buscarDataItem(i);
      if (res && res.data) {
        edicoes[i.key] = {...(edicoes[i.key] || {}), l: res.data};
        ok++;
      } else {
        nao++;
      }
      feitos++;
      if (feitos % 5 === 0) {
        gravarEdicoes();
        recarregarItens();
        render();
      }
      if (feitos < pend.length) await new Promise(r => setTimeout(r, 150));
    }
    gravarEdicoes();
    recarregarItens();
    if (typeof verificarLancamentos === 'function') verificarLancamentos();
    render();
    const msg = `Busca de datas: ${ok} encontrada(s), ${nao} não achada(s).`;
    if (typeof notificar === 'function') notificar(msg);
    if (typeof toast === 'function') toast(msg);
    if (ks) ks.textContent = msg + (ultimoErroFonte ? ` Último erro de fonte: ${ultimoErroFonte}.` : '');
  } finally {
    ocupado = false;
    if (btn) btn.disabled = false;
  }
}

async function atualizarLivrosRetroativo(){
  if (ocupado) return;
  const btn = document.getElementById('atualizarLivros'), ks = document.getElementById('kstatus');
  const pend = ITEMS.filter(i => i.c === 'livro' && !ehMangaTipo(tipoOf(i)) && !i.travado);
  if (!pend.length) {
    const msg = 'Nenhum livro desbloqueado para atualizar.';
    if (ks) ks.textContent = msg;
    if (typeof toast === 'function') toast(msg);
    return;
  }
  if (typeof buscarExtraLivro !== 'function') {
    if (typeof toast === 'function') toast('Busca de livros indisponível no momento.');
    return;
  }
  ocupado = true;
  if (btn) btn.disabled = true;
  let atualizados = 0, capasMelh = 0, datasPreench = 0, feitos = 0;
  let cache = {};
  const cacheKey = typeof DET_EXTRA_KEY !== 'undefined' ? DET_EXTRA_KEY : 'trove-det-extra-v4';
  try { cache = JSON.parse(localStorage.getItem(cacheKey) || '{}'); } catch {}
  try {
    for (const i of pend) {
      if (ks) ks.textContent = `Atualizando livro ${feitos + 1} de ${pend.length}: ${i.t}`;
      try {
        const d = await buscarExtraLivro(i);
        if (d) {
          atualizados++;
          const chaveCache = `${i.key}|${i.t}`;
          cache[chaveCache] = {t: Date.now(), d};
          const capaAntes = capas[i.key];
          const lAntes = i.l || (edicoes[i.key] && edicoes[i.key].l) || '';
          const ehCapaBr = d.capa && (d.capaFonte === 'Apple Books (BR)' || d.capaFonte === 'BrasilAPI (CBL)');
          const ehCapaFraca = !capaAntes || (typeof capaAntes === 'object' && /Open Library|Google Books/i.test(capaAntes.f || ''));
          if (ehCapaBr && !i.capa && ehCapaFraca) {
            capas[i.key] = {u: d.capa, f: d.capaFonte};
            capasMelh++;
          } else if (!capaAntes && !i.capa && d.capa) {
            capas[i.key] = {u: d.capa, f: d.capaFonte || 'Apple Books (BR)'};
            capasMelh++;
          }
          if (typeof persistirExtra === 'function') persistirExtra(i, d);
          const lDepois = (edicoes[i.key] && edicoes[i.key].l) || '';
          if (lDepois && lDepois !== lAntes) datasPreench++;
        }
      } catch {}
      feitos++;
      if (feitos % 3 === 0) {
        try { localStorage.setItem(cacheKey, JSON.stringify(cache)); } catch {}
        gravarJSON(CAPAS_KEY, capas);
        gravarEdicoes();
        recarregarItens();
        render();
      }
      if (feitos < pend.length) await new Promise(r => setTimeout(r, 200));
    }
    try { localStorage.setItem(cacheKey, JSON.stringify(cache)); } catch {}
    gravarJSON(CAPAS_KEY, capas);
    gravarEdicoes();
    recarregarItens();
    if (typeof verificarLancamentos === 'function') verificarLancamentos();
    render();
    const msg = `${atualizados} livro(s) atualizado(s), ${capasMelh} capa(s) melhorada(s), ${datasPreench} data(s) preenchida(s).`;
    if (typeof notificar === 'function') notificar(msg);
    if (typeof toast === 'function') toast(msg);
    if (ks) ks.textContent = msg;
  } finally {
    ocupado = false;
    if (btn) btn.disabled = false;
  }
}

/* ----- lista de fontes arrastável (to-do reorder FLIP + checkbox check) ----- */
function linhaFonte(id){
  const f = FONTES[id], on = configFontes.on[id] !== false;
  const status = f.ok() ? 'pronta' : (f.precisa ? 'falta ' + f.precisa : 'sem chave');
  return `<li class="fonte" data-id="${id}">
    <button class="grip" type="button" aria-label="Arrastar ${esc(f.nome)}" title="Arrastar para reordenar">⋮⋮</button>
    <label class="on chk"><input type="checkbox" data-on="${id}"${on ? ' checked' : ''}><span class="chk-box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.2 8.4l3 3 6.6-6.8"/></svg></span><span>${esc(f.nome)}</span></label>
    <small class="${f.ok() ? 'ok' : 'warn'}">${esc(status)}</small>
    <span class="tipos">${f.tipos.map(t => `<span class="badge">${esc(t)}</span>`).join('')}</span>
    <span class="setas">
      <button type="button" class="pill" data-up="${id}" aria-label="Subir ${esc(f.nome)}">▲</button>
      <button type="button" class="pill" data-down="${id}" aria-label="Descer ${esc(f.nome)}">▼</button>
    </span>
  </li>`;
}
function montarFontes(){
  document.getElementById('fontes').innerHTML = configFontes.ordem.map(linhaFonte).join('');
}
function salvarOrdemDoDOM(){
  configFontes.ordem = [...document.querySelectorAll('#fontes li.fonte')].map(li => li.dataset.id);
  gravarFontes();
}
function animarFlipFontes(ol, mutarDOM, ignorarEl){
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) { mutarDOM(); return; }
  const itens = [...ol.querySelectorAll('li.fonte')];
  const antes = new Map(itens.map(li => [li, li.getBoundingClientRect().top]));
  mutarDOM();
  const movidos = [];
  itens.forEach(li => {
    if (li === ignorarEl) return;
    const dy = (antes.get(li) || 0) - li.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) return;
    clearTimeout(li._flipT);
    li.classList.remove('flip-anim');
    li.style.transition = 'none';
    li.style.transform = `translateY(${dy}px)`;
    movidos.push(li);
  });
  if (!movidos.length) return;
  void ol.offsetHeight;
  requestAnimationFrame(() => {
    movidos.forEach(li => {
      li.style.transition = '';
      li.classList.add('flip-anim');
      li.style.transform = '';
      li._flipT = setTimeout(() => li.classList.remove('flip-anim'), 250);
    });
  });
}
function iniciarFontes(){
  const ol = document.getElementById('fontes');
  let arrastando = null;
  ol.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g) return;
    e.preventDefault();
    arrastando = g.closest('li');
    arrastando.classList.add('drag');
    try { g.setPointerCapture(e.pointerId); } catch(err){}
  });
  ol.addEventListener('pointermove', e => {
    if (!arrastando) return;
    const outros = [...ol.querySelectorAll('li.fonte')].filter(li => li !== arrastando);
    const antes = outros.find(li => { const r = li.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    const mudou = antes ? (antes !== arrastando.nextElementSibling) : (arrastando !== ol.lastElementChild);
    if (!mudou) return;
    animarFlipFontes(ol, () => {
      if (antes) ol.insertBefore(arrastando, antes); else ol.appendChild(arrastando);
    }, arrastando);
  });
  const fimArrasto = () => {
    if (!arrastando) return;
    arrastando.classList.remove('drag'); arrastando = null;
    salvarOrdemDoDOM();
  };
  ol.addEventListener('pointerup', fimArrasto);
  ol.addEventListener('pointercancel', fimArrasto);
  ol.addEventListener('click', e => {
    const b = e.target.closest('[data-up],[data-down]'); if (!b) return;
    const li = b.closest('li');
    if (b.hasAttribute('data-up')){
      const p = li.previousElementSibling;
      if (p) animarFlipFontes(ol, () => ol.insertBefore(li, p));
    } else {
      const n = li.nextElementSibling;
      if (n) animarFlipFontes(ol, () => ol.insertBefore(n, li));
    }
    salvarOrdemDoDOM();
  });
  ol.addEventListener('change', e => {
    const c = e.target.closest('[data-on]'); if (!c) return;
    configFontes.on[c.dataset.on] = c.checked;
    gravarFontes();
  });
}

function preencherCamposChaves(){
  const mapa = [
    ['k-tmdb', chaves?.tmdb || ''],
    ['k-igdb-id', chaves?.igdbId || ''],
    ['k-igdb-tok', chaves?.igdbTok || ''],
    ['k-proxy', chaves?.proxyIgdb || ''],
    ['k-omdb', chaves?.omdb || ''],
    ['k-sgdb', chaves?.sgdb || ''],
    ['k-rawg', chaves?.rawg || '']
  ];
  for (const [id, val] of mapa) {
    const el = document.getElementById(id);
    if (el && !el.matches(':focus')) el.value = val;
  }
}

function iniciarChaves(){
  preencherCamposChaves();
  montarFontes();
  iniciarFontes();
  document.getElementById('salvarChaves').addEventListener('click', () => {
    chaves = {
      tmdb: document.getElementById('k-tmdb').value.trim(),
      igdbId: document.getElementById('k-igdb-id').value.trim(),
      igdbTok: document.getElementById('k-igdb-tok').value.trim(),
      proxyIgdb: document.getElementById('k-proxy').value.trim(),
      omdb: document.getElementById('k-omdb').value.trim(),
      sgdb: document.getElementById('k-sgdb')?.value.trim() || '',
      rawg: document.getElementById('k-rawg')?.value.trim() || ''
    };
    gravarJSON(KEYS_KEY, chaves);
    montarFontes();
    document.getElementById('kstatus').textContent = (typeof fbUser !== 'undefined' && fbUser)
      ? 'Chaves salvas e sincronizadas na sua conta.'
      : 'Chaves salvas neste navegador.';
  });
  document.getElementById('apagarChaves').addEventListener('click', () => {
    chaves = {}; gravarJSON(KEYS_KEY, chaves);
    ['k-tmdb','k-igdb-id','k-igdb-tok','k-omdb','k-proxy','k-sgdb','k-rawg'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    montarFontes();
    document.getElementById('kstatus').textContent = (typeof fbUser !== 'undefined' && fbUser)
      ? 'Chaves apagadas da sua conta.'
      : 'Chaves apagadas deste navegador.';
  });
  document.getElementById('buscarCapas').addEventListener('click', buscarCapasPendentes);
  document.getElementById('mostrarChaves').addEventListener('click', e => {
    const mostrar = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    document.querySelectorAll('.chave').forEach(el => el.type = mostrar ? 'text' : 'password');
    e.currentTarget.setAttribute('aria-pressed', String(mostrar));
    e.currentTarget.textContent = mostrar ? 'Ocultar chaves' : 'Mostrar chaves';
  });
  document.getElementById('buscarNaoAchadas').addEventListener('click', () => {
    ITEMS.forEach(i => { if (capas[i.key] === null) delete capas[i.key]; });
    gravarJSON(CAPAS_KEY, capas);
    buscarCapasPendentes();
  });
  document.getElementById('buscarDatasFaltantes')?.addEventListener('click', buscarDatasFaltantes);
  document.getElementById('atualizarLivros')?.addEventListener('click', atualizarLivrosRetroativo);
  document.querySelector('[data-fechar-config]').addEventListener('click', () => fecharDialogo(document.getElementById('config')));
}

/* ---------- adicionar e editar mídia ---------- */
function abrirNovo(){ abrirForm(null); }

function abrirForm(key){
  const i = key ? ITEMS.find(x => x.key === key) : null;
  const catPadrao = i ? i.c : (['jogo','audiovisual','livro'].includes(st.cat) ? st.cat : 'jogo');
  if (!i) {
    const modal = document.getElementById('modal');
    if (modal && modal.open) modal.close();
  }
  const d = document.getElementById('novo');
  d.innerHTML = `<div class="sheet">
    <div class="head">
      <div>
        <h2 id="n-title">${i ? 'Editar mídia' : 'Adicionar mídia'}</h2>
      </div>
      <div class="lote-head-acts">
        ${!i ? '<button class="btn lote-switch-btn" type="button" data-abrir-lote>Adicionar vários</button>' : ''}
        <button class="x" type="button" data-fechar-novo aria-label="Fechar">✕</button>
      </div>
    </div>
    <div id="novo-form-host"></div>
  </div>`;
  montarCamposFormulario(document.getElementById('novo-form-host'), i, {
    isEdit: !!i,
    catPadrao,
    dialogEl: d,
    onSaved: () => {
      if (key && modalKey === key && modalAberto()) preencherSheet(key);
    }
  });
  d.querySelectorAll('[data-fechar-novo]').forEach(b => b.addEventListener('click', () => fecharDialogo(d)));
  if (!i) d.querySelector('[data-abrir-lote]')?.addEventListener('click', () => abrirFormLote());
  if (!d.open) d.showModal();
  const sh = d.querySelector('.sheet');
  if (sh) sh.scrollTop = 0;
  if (!i) document.getElementById('n-t')?.focus();
}

function encontrarMidiaDuplicada(key, c, titulo){
  const norm = String(titulo || '').trim().toLowerCase();
  if (!norm) return null;
  const ehNaoDup = o => !!(key && typeof saoNaoDuplicados === 'function' && saoNaoDuplicados(key, o.key));
  return ITEMS.find(o => o.key !== key && !ehNaoDup(o) && o.c === c && o.t.trim().toLowerCase() === norm) || null;
}
function exibirErroDuplicada(errEl, dupItem){
  if (!errEl || !dupItem) return;
  const stDup = atual(dupItem) || '';
  const tipoDup = ehDlc(dupItem) ? 'DLC · ' : '';
  errEl.dataset.dup = '1';
  errEl.innerHTML = `Já existe uma mídia com esse título nesta categoria${stDup ? ` (${tipoDup}${esc(stDup)})` : ''}. <button type="button" class="link" style="margin-left:6px" data-abrir-dup="${esc(dupItem.key)}">Abrir existente</button>`;
}

function montarCamposFormulario(root, i, opts = {}){
  const key = i ? i.key : null;
  const editando = !!i;
  const catPadrao = i ? i.c : (opts.catPadrao || 'jogo');
  const colAlvoId = opts.colAlvoId || null;
  const capaAtual = i ? capaDe(i) : '';
  const pUn = i ? ((i.prog && i.prog.un) || progPadraoUn(i)) : 'h';
  const pAt = i && i.prog && i.prog.atual != null ? i.prog.atual : '';
  const pTot = i && i.prog && i.prog.total != null ? i.prog.total : '';
  const pTemp = i && i.prog && i.prog.temp != null ? i.prog.temp : '';
  const unRot = {ep:'Ep.', cap:'Cap.', pag:'Pág.', ed:'Ed.', min:'Min.', h:'Horas'}[pUn] || 'Atual';

  const secAcomp = `
        <section class="form-sec">
          <h3 class="form-sec-tit">Acompanhamento</h3>
          <div class="novo-grid">
            <label>Status<select id="n-s" class="field"></select></label>
            <label>Onde (plataforma / serviço)<input id="n-onde" class="field" type="text" placeholder="ex.: PC, Netflix" value="${esc(i && i.onde ? i.onde : '')}"></label>
            <label id="lbl-ea" class="switch an-spoiler-box ea-switch-box full" style="display:none"><span class="an-spoiler-txt"><b>Early Access</b><small>Mantém em No aguardo (aguardando 1.0)</small></span><input type="checkbox" role="switch" id="n-ea"${i && i.ea ? ' checked' : ''}></label>
            <label id="lbl-prio" class="full" style="display:none">Prioridade na fila<select id="n-prio" class="field">
              <option value=""${!i || !i.prio ? ' selected' : ''}>Sem prioridade</option>
              <option value="alta"${i && i.prio === 'alta' ? ' selected' : ''}>Alta</option>
              <option value="media"${i && i.prio === 'media' ? ' selected' : ''}>Média</option>
              <option value="baixa"${i && i.prio === 'baixa' ? ' selected' : ''}>Baixa</option>
            </select></label>
            ${editando ? `<div class="full" style="display:grid;gap:5px">
              <span style="font-size:.78rem;color:var(--ink-2)">Progresso</span>
              <div class="det-prog">
                ${pUn === 'ep' ? `<label class="det-prog-fld">Temp.<input id="n-prog-temp" class="field det-prog-inp" type="number" min="1" step="1" placeholder="1" value="${esc(pTemp)}"></label>` : ''}
                <label class="det-prog-fld">${unRot}<input id="n-prog-atual" class="field det-prog-inp" type="number" min="0" step="${pUn === 'h' ? '0.5' : '1'}" placeholder="0" value="${esc(pAt)}"></label>
                <span class="det-prog-sep">/</span>
                <input id="n-prog-total" class="field det-prog-inp" type="number" min="0" step="${pUn === 'h' ? '0.5' : '1'}" placeholder="total" aria-label="Total" value="${esc(pTot)}">
                <button type="button" class="btn det-prog-btn" data-n-prog-step="-1" aria-label="Diminuir progresso">−1</button>
                <button type="button" class="btn det-prog-btn" data-n-prog-step="1" aria-label="Avançar progresso">+1</button>
              </div>
            </div>` : ''}
            <label id="lbl-motivo" class="full" style="display:none">Motivo (opcional)<input id="n-motivo" class="field" type="text" maxlength="140" placeholder="Por que parou ou pausou?" value="${esc(i && i.motivo ? i.motivo : '')}"></label>
            <div class="full form-nota-wrap">
              <span>Nota</span>
              <input type="hidden" id="n-n" value="${i && i.n != null ? i.n : ''}">
              <div id="n-rating"></div>
            </div>
            <div class="novo-dates-3 full">
              <div class="date-fld"><label for="n-l">Lançamento</label><div class="date-row"><input id="n-l" class="field" type="date" value="${esc(i && i.l ? i.l : '')}"><button type="button" class="date-clear" data-limpar-data="n-l" aria-label="Apagar data de lançamento" title="Apagar data de lançamento"${i && i.l ? '' : ' hidden'}>✕</button></div></div>
              <div class="date-fld"><label for="n-ini">Início</label><div class="date-row"><input id="n-ini" class="field" type="date" value="${esc(i && i.ini ? i.ini : '')}"><button type="button" class="date-clear" data-limpar-data="n-ini" aria-label="Apagar data de início" title="Apagar data de início"${i && i.ini ? '' : ' hidden'}>✕</button></div></div>
              <div class="date-fld"><label for="n-k">Conclusão</label><div class="date-row"><input id="n-k" class="field" type="date" value="${esc(i && i.k ? i.k : '')}"><button type="button" class="date-clear" data-limpar-data="n-k" aria-label="Apagar data de conclusão" title="Apagar data de conclusão"${i && i.k ? '' : ' hidden'}>✕</button></div></div>
            </div>
          </div>
        </section>`;

  const secIdent = `
        <section class="form-sec">
          <h3 class="form-sec-tit">Identificação</h3>
          <div class="novo-grid">
            <label>Título<input id="n-t" class="field" type="text" autocomplete="off" value="${esc(i ? i.t : '')}"></label>
            <label>Nome p/ ordenação<input id="n-tord" class="field" type="text" autocomplete="off" placeholder="ex.: Franquia 1" value="${esc(i && i.tOrd ? i.tOrd : '')}"></label>
            <div id="n-sug" class="sugestoes full" hidden></div>
            <label>Categoria<select id="n-c" class="field">
              ${Object.entries(CATS).filter(([k]) => k !== 'todos').map(([k, c]) => `<option value="${k}"${catPadrao === k ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select></label>
            <label>Tipo<select id="n-tipo" class="field"></select></label>
            <div id="lbl-base" class="full base-pick" style="display:none">
              <span class="base-lbl">Jogo base (opcional, vincula esta DLC)</span>
              <input type="hidden" id="n-base" value="">
              <div class="base-input-wrap">
                <input id="n-base-q" class="field" type="text" placeholder="Digite o nome do jogo principal…" autocomplete="off">
                <button type="button" class="base-clear" id="n-base-clear" aria-label="Remover vínculo" title="Remover vínculo" hidden>✕</button>
              </div>
              <div id="n-base-sug" class="sug base-sug" hidden></div>
            </div>
          </div>
        </section>`;

  const secOrg = `
        <section class="form-sec">
          <h3 class="form-sec-tit">Organização &amp; Mídia</h3>
          <div class="novo-grid">
            <label>Tags (vírgula)<input id="n-tags" class="field" type="text" placeholder="ex.: favorito, co-op" value="${esc(i && i.tags ? i.tags.join(', ') : '')}"></label>
            <label>Link de gameplay<input id="n-video" class="field" type="url" placeholder="https://…" value="${esc(i && i.video ? i.video : '')}"></label>
            <label>Duração estimada (h)<input id="n-horas" class="field" type="number" min="0" step="0.5" placeholder="ex.: 12" value="${i && i.horasEst != null ? esc(i.horasEst) : ''}"></label>
            <label>Preço pago (R$)<input id="n-preco" class="field" type="number" min="0" step="0.01" placeholder="ex.: 99.90" value="${i && i.preco != null ? esc(i.preco) : ''}"></label>
            <label>Origem / Loja<input id="n-origem" class="field" type="text" placeholder="ex.: Steam, Game Pass, Presente" value="${esc(i && i.origemCompra ? i.origemCompra : '')}"></label>
            <label class="switch" style="align-self:end;padding-bottom:6px"><input type="checkbox" role="switch" id="n-novatemp"${i && i.novaTemp ? ' checked' : ''}> Nova temp./sequência</label>
            ${!editando ? `<label class="full">Link da capa (opcional, sobrescreve a busca automática)<input id="n-capa" class="field" type="url" placeholder="https://…" value="${esc(i && i.capa ? i.capa : '')}"></label>` : `<div class="full det-acts-sec">
              <label class="switch"><input type="checkbox" role="switch" id="n-travado"${i && i.travado ? ' checked' : ''}> Bloquear atualizações automáticas</label>
            </div>`}
          </div>
        </section>`;

  const secIds = `
        <section class="form-sec" id="sec-jogo-ids">
          <h3 class="form-sec-tit">Integrações &amp; Conquistas</h3>
          <div class="novo-grid">
            <div id="lbl-steam" class="base-pick">
              <label class="base-lbl" for="n-steamid">Steam AppID</label>
              <div class="base-input-wrap">
                <input id="n-steamid" class="field" type="text" inputmode="numeric" placeholder="Nome ou AppID" autocomplete="off" value="${esc(i ? ((typeof idsConquistaDe === 'function' ? idsConquistaDe(i).find(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x))) : i.steamId) || '') : '')}">
              </div>
              <div id="n-steam-sug" class="sug base-sug" hidden></div>
            </div>
            <label id="lbl-psn">ID PlayStation / PSN<input id="n-psnid" class="field" type="text" placeholder="ex.: NPWR25054_00" value="${esc(i && typeof idsConquistaDe === 'function' ? idPsnLimpo(idsConquistaDe(i).find(x => ehJogoPsn(x)) || '') : '')}"></label>
            <label id="lbl-g">ID da IGDB (capa)<input id="n-g" class="field" type="number" min="1" value="${i && i.g != null ? i.g : ''}"></label>
            <label id="lbl-conq-prio">Prioridade de conquistas<select id="n-conq-prio" class="field">
              <option value=""${!i || !i.conqPrio ? ' selected' : ''}>Padrão das configurações</option>
              <option value="steam"${i && i.conqPrio === 'steam' ? ' selected' : ''}>Steam primeiro</option>
              <option value="psn"${i && i.conqPrio === 'psn' ? ' selected' : ''}>PlayStation primeiro</option>
              <option value="melhor"${i && i.conqPrio === 'melhor' ? ' selected' : ''}>Maior progresso / Platinado</option>
            </select></label>
          </div>
        </section>`;

  root.innerHTML = `
      <div class="novo-form-2col">
        <div class="form-col">${secIdent}${secOrg}</div>
        <div class="form-col">${secAcomp}${secIds}</div>
      </div>
      <p class="erro" id="n-erro" role="alert"></p>
      <div class="keys-actions form-foot">
        ${editando ? '<button class="hold-button" type="button" data-remover></button>' : '<button class="link" type="button" data-fechar-novo>Cancelar</button>'}
        <div class="group">
          ${editando ? '<button class="link" type="button" data-fechar-novo>Cancelar</button>' : ''}
          <button class="hold-button hold-button--warn" id="n-forcar" type="button" hidden></button>
          <button class="btn btn-primary" id="n-salvar" type="button">${i ? 'Salvar alterações' : 'Adicionar'}</button>
        </div>
      </div>`;

  const saveOpts = { onSaved: opts.onSaved };
  const plusSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  const montarForcar = () => {
    const atualBtn = document.getElementById('n-forcar');
    if (!atualBtn) return;
    const novoBtn = atualBtn.cloneNode(false);
    atualBtn.replaceWith(novoBtn);
    novoBtn.hidden = false;
    inicializarHoldButton(novoBtn, {
      label: i ? 'Salvar mesmo assim' : 'Adicionar mesmo assim',
      doneLabel: i ? 'Salvo' : 'Adicionado',
      icon: plusSvg,
      holdTime: 1600,
      releaseTime: 200,
      onTap: () => toast('Segure o botão para confirmar.'),
      onHold: () => setTimeout(() => { if (!salvarItem(key, colAlvoId, true, saveOpts)) montarForcar(); }, 320)
    });
  };
  let dupAtiva = false;
  const atualizarDuplicada = () => {
    const t = document.getElementById('n-t').value.trim();
    const c = document.getElementById('n-c').value;
    const dupItem = encontrarMidiaDuplicada(key, c, t);
    const errEl = document.getElementById('n-erro');
    const forcarBtn = document.getElementById('n-forcar');
    if (dupItem) {
      if (!errEl.textContent || errEl.dataset.dup === '1') exibirErroDuplicada(errEl, dupItem);
      if (!dupAtiva || forcarBtn.hidden) montarForcar();
      dupAtiva = true;
    } else {
      if (errEl.dataset.dup === '1') { errEl.textContent = ''; delete errEl.dataset.dup; }
      forcarBtn.hidden = true;
      dupAtiva = false;
    }
  };
  document.getElementById('n-erro')?.addEventListener('click', e => {
    const b = e.target.closest('[data-abrir-dup]');
    if (!b) return;
    const dupKey = b.dataset.abrirDup;
    const dlg = document.getElementById('novo');
    if (dlg && dlg.open) dlg.close();
    if (typeof abrir === 'function') abrir(dupKey);
  });
  document.getElementById('n-c').addEventListener('change', () => { atualizarCamposForm(i, key, root); buscarSugestoes(); atualizarDuplicada(); });
  document.getElementById('n-tipo').addEventListener('change', () => { buscarSugestoes(); atualizarCampoBase(i, key); });
  document.getElementById('n-s').addEventListener('change', () => atualizarCampoEa());
  document.getElementById('n-t').addEventListener('input', () => { buscarSugestoes(); atualizarDuplicada(); });
  const atualizarBotoesData = () => {
    root.querySelectorAll('[data-limpar-data]').forEach(btn => {
      const inp = document.getElementById(btn.dataset.limparData);
      btn.hidden = !(inp && inp.value);
    });
  };
  ['n-l', 'n-ini', 'n-k'].forEach(id => {
    const inp = document.getElementById(id);
    if (inp) {
      inp.addEventListener('input', atualizarBotoesData);
      inp.addEventListener('change', atualizarBotoesData);
    }
  });
  root.querySelectorAll('[data-limpar-data]').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById(btn.dataset.limparData);
      if (inp) inp.value = '';
      atualizarBotoesData();
      const errEl = document.getElementById('n-erro');
      if (errEl && errEl.textContent === 'A conclusão não pode ser antes do lançamento.') errEl.textContent = '';
    });
  });
  document.getElementById('n-sug').addEventListener('click', e => {
    const b = e.target.closest('[data-sug]'); if (!b) return;
    const r = ultimasSugestoes[Number(b.dataset.sug)]; if (!r) return;
    document.getElementById('n-t').value = r.t;
    const capaInp = document.getElementById('n-capa');
    if (r.capa && capaInp) capaInp.value = r.capa;
    if (r.g != null) document.getElementById('n-g').value = r.g;
    const lInp = document.getElementById('n-l');
    const dNorm = parseDataISO(r.data);
    if (lInp) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dNorm)) {
        lInp.value = dNorm;
        lInp.dataset.sugAuto = '1';
      } else {
        const valorAntes = lInp.value;
        const podeSubstituir = !editando || !valorAntes || lInp.dataset.sugAuto === '1';
        if (podeSubstituir) {
          if (lInp.dataset.sugAuto === '1') lInp.value = '';
          const valBase = lInp.value;
          const catAtual = document.getElementById('n-c')?.value || 'audiovisual';
          const tipoAtual = document.getElementById('n-tipo')?.value || '';
          buscarDataItem({t: r.t, c: catAtual, tipo: tipoAtual, _imdbID: r.imdbID || '', l: r.ano || ''}).then(res => {
            if (!res || !/^\d{4}-\d{2}-\d{2}$/.test(res.data)) return;
            const tNow = document.getElementById('n-t');
            const lNow = document.getElementById('n-l');
            if (!tNow || !lNow || tNow.value.trim() !== r.t) return;
            if (!lNow.value || lNow.value === valBase) {
              lNow.value = res.data;
              lNow.dataset.sugAuto = '1';
              atualizarBotoesData();
            }
          }).catch(() => {});
        }
      }
    }
    document.getElementById('n-sug').hidden = true;
    atualizarBotoesData();
    atualizarDuplicada();
  });
  document.getElementById('n-salvar').addEventListener('click', () => salvarItem(key, colAlvoId, false, saveOpts));
  if (editando) {
    root.querySelectorAll('[data-n-prog-step]').forEach(b => {
      b.addEventListener('click', () => {
        const atInp = document.getElementById('n-prog-atual');
        if (!atInp) return;
        const cur = Number(String(atInp.value || '').trim());
        const next = Math.max(0, (isNaN(cur) ? 0 : cur) + Number(b.dataset.nProgStep || 0));
        atInp.value = next > 0 ? String(next) : '';
      });
    });
    const rm = root.querySelector('[data-remover]');
    if (rm) inicializarHoldButton(rm, {
      label: 'Segurar para excluir',
      doneLabel: 'Excluído',
      holdTime: 1600,
      releaseTime: 200,
      onTap: () => toast('Segure o botão para excluir esta mídia.'),
      onHold: () => setTimeout(() => removerItem(key), 360)
    });
  }
  const renderBaseSug = () => {
    const box = document.getElementById('n-base-sug');
    const qInp = document.getElementById('n-base-q');
    const baseHid = document.getElementById('n-base');
    if (!box || !qInp) return;
    const termo = qInp.value.trim();
    const qNorm = normBusca(termo);
    const tDlcNorm = normBusca(document.getElementById('n-t')?.value || '');
    const escolhida = baseHid ? baseHid.value : '';
    let lista = ITEMS.filter(x => x.c === 'jogo' && !ehDlc(x) && x.key !== key && (!termo || casaTexto(x.t, termo)));
    lista.sort((a, b) => {
      if (!qNorm && tDlcNorm) {
        const ap = tDlcNorm.startsWith(normBusca(a.t)) ? 0 : 1;
        const bp = tDlcNorm.startsWith(normBusca(b.t)) ? 0 : 1;
        if (ap !== bp) return ap - bp;
      }
      if (qNorm) {
        const as = normBusca(a.t).startsWith(qNorm) ? 0 : 1;
        const bs = normBusca(b.t).startsWith(qNorm) ? 0 : 1;
        if (as !== bs) return as - bs;
      }
      return cmpOrd(a.t, b.t);
    });
    lista = lista.slice(0, 30);
    box.innerHTML = lista.length
      ? lista.map(x => {
          const u = capaDe(x), sel = x.key === escolhida;
          return `<button type="button" role="option" class="${sel ? 'is-on' : ''}" data-base-key="${esc(x.key)}"><span class="base-opt-main">${u ? `<img class="base-opt-thumb" src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="base-opt-thumb base-opt-ph">${esc(x.t.charAt(0).toUpperCase())}</span>`}<span>${esc(x.t)}</span></span>${x.l ? `<small>${esc(x.l.slice(0, 4))}</small>` : ''}</button>`;
        }).join('')
      : '<p class="vazio">Nenhum jogo base encontrado.</p>';
    box.hidden = false;
  };
  const baseQ = document.getElementById('n-base-q');
  const baseSug = document.getElementById('n-base-sug');
  const baseClear = document.getElementById('n-base-clear');
  if (baseQ && baseSug && baseClear) {
    baseQ.addEventListener('focus', renderBaseSug);
    baseQ.addEventListener('input', () => {
      const hid = document.getElementById('n-base');
      const val = baseQ.value.trim();
      const atualItem = hid.value ? ITEMS.find(x => x.key === hid.value) : null;
      if (atualItem && normBusca(atualItem.t) !== normBusca(val)) hid.value = '';
      baseClear.hidden = !(hid.value || val);
      renderBaseSug();
    });
    baseQ.addEventListener('keydown', e => {
      if (e.key === 'Escape') baseSug.hidden = true;
    });
    baseQ.addEventListener('blur', () => {
      setTimeout(() => {
        const hid = document.getElementById('n-base');
        const val = baseQ.value.trim();
        if (hid && !hid.value && val) {
          const exato = ITEMS.find(x => x.c === 'jogo' && !ehDlc(x) && x.key !== key && normBusca(x.t) === normBusca(val));
          if (exato) {
            hid.value = exato.key;
            baseQ.value = exato.t;
            baseClear.hidden = false;
          }
        }
        baseSug.hidden = true;
      }, 140);
    });
    baseSug.addEventListener('pointerdown', e => e.preventDefault());
    baseSug.addEventListener('click', e => {
      const b = e.target.closest('[data-base-key]');
      if (!b) return;
      const it = ITEMS.find(x => x.key === b.dataset.baseKey);
      if (!it) return;
      document.getElementById('n-base').value = it.key;
      baseQ.value = it.t;
      baseClear.hidden = false;
      baseSug.hidden = true;
    });
    baseClear.addEventListener('click', () => {
      document.getElementById('n-base').value = '';
      baseQ.value = '';
      baseClear.hidden = true;
      baseSug.hidden = true;
      baseQ.focus();
    });
  }
  const steamInp = document.getElementById('n-steamid');
  const steamSug = document.getElementById('n-steam-sug');
  if (steamInp && steamSug) {
    let steamBuscaSeq = 0, ultimoTermoSteam = '', ultimosSteamRes = [];
    const mostrarSugSteam = (items) => {
      if (!items.length) {
        steamSug.innerHTML = '<div class="vazio">Nenhum jogo encontrado na Steam.</div>';
      } else {
        steamSug.innerHTML = items.slice(0, 8).map(it =>
          `<button type="button" data-steam-pick="${esc(it.id)}"><b>${esc(it.name)}</b> <small>AppID ${esc(it.id)}</small></button>`
        ).join('');
      }
      steamSug.hidden = false;
    };
    const buscarSteamAutomatico = async () => {
      const q = (document.getElementById('n-t')?.value || '').trim();
      if (!q || typeof pesquisarJogosSteamOnline !== 'function') return;
      if (q === ultimoTermoSteam && ultimosSteamRes.length) {
        mostrarSugSteam(ultimosSteamRes);
        return;
      }
      const seq = ++steamBuscaSeq;
      steamSug.innerHTML = '<div class="vazio">Buscando na Steam…</div>';
      steamSug.hidden = false;
      try {
        const res = await pesquisarJogosSteamOnline(q);
        if (seq !== steamBuscaSeq) return;
        ultimoTermoSteam = q;
        ultimosSteamRes = Array.isArray(res) ? res : [];
        if (document.activeElement === steamInp) mostrarSugSteam(ultimosSteamRes);
      } catch {
        if (seq === steamBuscaSeq) steamSug.innerHTML = '<div class="vazio">Não foi possível buscar na Steam agora.</div>';
      }
    };
    steamInp.addEventListener('focus', buscarSteamAutomatico);
    steamInp.addEventListener('click', buscarSteamAutomatico);
    steamInp.addEventListener('input', () => { if (steamInp.value.trim()) steamSug.hidden = true; });
    steamInp.addEventListener('blur', () => setTimeout(() => { steamSug.hidden = true; }, 150));
    steamSug.addEventListener('pointerdown', e => e.preventDefault());
    steamSug.addEventListener('click', e => {
      const b = e.target.closest('[data-steam-pick]');
      if (!b) return;
      steamInp.value = b.dataset.steamPick;
      steamSug.hidden = true;
      toast(`Steam AppID ${b.dataset.steamPick} preenchido.`);
    });
  }
  atualizarCamposForm(i, key, root);
  atualizarCampoBase(i, key, true);
  criarPeekRating(document.getElementById('n-rating'), i && i.n != null ? i.n : null, v => {
    document.getElementById('n-n').value = v == null ? '' : String(v);
  });
  atualizarDuplicada();
}

function normDataLote(s){
  const v = String(s || '').trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (/^\d{4}$/.test(v)) return `${v}-01-01`;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function parseLinhaLote(linha){
  const cru = String(linha || '').trim();
  if (!cru || cru.startsWith('//')) return null;
  const limpo = cru.replace(/^(?:[-•*]|\d+[.)])\s+/, '').trim();
  if (!limpo) return null;
  const partes = limpo.split('|').map(p => p.trim());
  const t = partes[0];
  if (!t) return null;
  if (partes.length === 1) return {t, l: null, onde: null, notas: null};
  if (partes.length === 2) {
    const dt = normDataLote(partes[1]);
    return dt
      ? {t, l: dt, onde: null, notas: null}
      : {t, l: null, onde: null, notas: partes[1] || null};
  }
  if (partes.length === 3) {
    const dt = normDataLote(partes[1]);
    return dt
      ? {t, l: dt, onde: null, notas: partes[2] || null}
      : {t, l: null, onde: partes[1] || null, notas: partes[2] || null};
  }
  const dt = normDataLote(partes[1]);
  const onde = (dt ? partes[2] : partes[1]) || null;
  const notas = partes.slice(3).join(' | ').trim() || null;
  return {t, l: dt, onde, notas};
}

async function buscarCapasLote(keys){
  if (!Array.isArray(keys) || !keys.length) return;
  const pends = keys.map(k => ITEMS.find(x => x.key === k)).filter(i => i && !i.travado && ((capas[i.key] === undefined && !i.capa) || !i.l));
  if (!pends.length) return;
  let achadas = 0, datasAchadas = 0, feitas = 0;
  for (const it of pends) {
    if (capas[it.key] === undefined && !it.capa) {
      const ids = fontesAplicaveis(it);
      if (ids.length) {
        const achou = await buscarEmFontes(it, ids);
        if (achou) { capas[it.key] = {u: achou.url, f: achou.fonte}; achadas++; }
        else capas[it.key] = null;
      }
    }
    if (!it.l) {
      try {
        const resD = await buscarDataItem(it);
        if (resD && resD.data) {
          edicoes[it.key] = {...(edicoes[it.key] || {}), l: resD.data};
          datasAchadas++;
        }
      } catch {}
    }
    feitas++;
    if (feitas % 4 === 0) {
      gravarJSON(CAPAS_KEY, capas);
      if (datasAchadas) { gravarEdicoes(); recarregarItens(); }
      render();
    }
    if (feitas < pends.length) await new Promise(r => setTimeout(r, 150));
  }
  gravarJSON(CAPAS_KEY, capas);
  if (datasAchadas) {
    gravarEdicoes();
    recarregarItens();
    if (typeof verificarLancamentos === 'function') verificarLancamentos();
  }
  render();
  const partes = [];
  if (achadas) partes.push(`${achadas} capa${achadas === 1 ? '' : 's'}`);
  if (datasAchadas) partes.push(`${datasAchadas} data${datasAchadas === 1 ? '' : 's'}`);
  toast(partes.length ? `Encontrado(s) para os novos itens: ${partes.join(' e ')}.` : 'Nenhuma capa ou data encontrada automaticamente nas fontes ativas.');
}

function abrirFormLote(){
  const catPadrao = ['jogo','audiovisual','livro'].includes(st.cat) ? st.cat : 'jogo';
  const modal = document.getElementById('modal');
  if (modal && modal.open) modal.close();
  const d = document.getElementById('novo');
  d.innerHTML = `
    <div class="sheet">
      <div class="head">
        <div>
          <h2 id="n-title">Adicionar vários</h2>
          <p class="hint" style="margin:4px 0 0">Crie vários itens de uma vez com anotações e onde jogar.</p>
        </div>
        <div class="lote-head-acts">
          <button class="btn lote-switch-btn" type="button" data-voltar-unitario>1 item</button>
          <button class="x" type="button" data-fechar-novo aria-label="Fechar">✕</button>
        </div>
      </div>
      <div class="novo-form">
        <section class="form-sec">
          <h3 class="form-sec-tit">Configuração padrão</h3>
          <div class="novo-grid">
            <label>Categoria<select id="l-c" class="field">
              ${Object.entries(CATS).filter(([k]) => k !== 'todos').map(([k, c]) => `<option value="${k}"${catPadrao === k ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select></label>
            <label>Tipo<select id="l-tipo" class="field"></select></label>
            <label>Status<select id="l-s" class="field"></select></label>
            <label class="switch full"><input type="checkbox" role="switch" id="l-capas" checked> Buscar capas automaticamente ao adicionar</label>
          </div>
        </section>

        <section class="form-sec">
          <h3 class="form-sec-tit">Lista (um item por linha)</h3>
          <textarea id="l-lista" class="field lote-ta" rows="10" placeholder="Formatos aceitos por linha:&#10;Título&#10;Título | Anotação&#10;Título | Onde | Anotação&#10;Título | AAAA-MM-DD | Onde | Anotação"></textarea>
          <p class="lote-prev" id="l-prev">Cole um título por linha para ver a prévia.</p>
        </section>
      </div>
      <p class="erro" id="l-erro" role="alert"></p>
      <div class="keys-actions form-foot">
        <button class="link" type="button" data-fechar-novo>Cancelar</button>
        <div class="group">
          <button class="btn btn-primary" id="l-salvar" type="button">Adicionar todos</button>
        </div>
      </div>
    </div>`;

  const syncTiposEStatus = () => {
    const c = document.getElementById('l-c').value;
    const opts = OPCOES_TIPO[c];
    const selTipo = document.getElementById('l-tipo');
    selTipo.disabled = !opts;
    selTipo.innerHTML = (opts || ['Jogo']).map((o, idx) => `<option${idx === 0 ? ' selected' : ''}>${esc(o)}</option>`).join('');
    const sOpts = [...CATS[c].opts];
    document.getElementById('l-s').innerHTML = sOpts.map(o => `<option${o === 'Na fila' ? ' selected' : ''}>${esc(o)}</option>`).join('');
    melhorarSelects(d);
  };
  const lerItens = () => {
    const raw = document.getElementById('l-lista').value || '';
    return raw.split(/\r?\n/).map(parseLinhaLote).filter(Boolean);
  };
  const atualizarPrevia = () => {
    const prev = document.getElementById('l-prev');
    if (!prev) return;
    const itens = lerItens();
    if (!itens.length) {
      prev.textContent = 'Cole um título por linha para ver a prévia.';
      return;
    }
    const c = document.getElementById('l-c').value;
    const existentes = new Set(ITEMS.filter(x => x.c === c).map(x => x.t.trim().toLowerCase()));
    const vistos = new Set();
    let novosQtd = 0, existQtd = 0, comNotas = 0;
    for (const it of itens) {
      const kNorm = it.t.trim().toLowerCase();
      if (it.notas) comNotas++;
      if (existentes.has(kNorm) || vistos.has(kNorm)) existQtd++;
      else { vistos.add(kNorm); novosQtd++; }
    }
    const partes = [];
    if (novosQtd) partes.push(`${novosQtd} novo${novosQtd === 1 ? '' : 's'}`);
    if (existQtd) partes.push(`${existQtd} já no catálogo`);
    if (comNotas) partes.push(`${comNotas} com anotação`);
    prev.textContent = `${itens.length} ${itens.length === 1 ? 'linha' : 'linhas'} (${partes.join(' · ')})`;
  };

  d.querySelectorAll('[data-fechar-novo]').forEach(b => b.addEventListener('click', () => fecharDialogo(d)));
  d.querySelector('[data-voltar-unitario]')?.addEventListener('click', () => abrirForm(null));
  document.getElementById('l-c').addEventListener('change', () => { syncTiposEStatus(); atualizarPrevia(); });
  document.getElementById('l-lista').addEventListener('input', atualizarPrevia);

  document.getElementById('l-salvar').addEventListener('click', () => {
    const errEl = document.getElementById('l-erro');
    const err = m => { if (errEl) errEl.textContent = m; return false; };
    const itens = lerItens();
    if (!itens.length) return err('Cole pelo menos 1 item na lista.');
    const c = document.getElementById('l-c').value;
    const tipo = OPCOES_TIPO[c] ? document.getElementById('l-tipo').value : null;
    const s = document.getElementById('l-s').value;

    const baseTs = Date.now();
    const novasKeys = [];
    let adicionados = 0, atualizados = 0;
    const porTitulo = new Map();
    ITEMS.filter(x => x.c === c).forEach(x => porTitulo.set(x.t.trim().toLowerCase(), x));

    itens.forEach((it, idx) => {
      const kNorm = it.t.trim().toLowerCase();
      const exist = porTitulo.get(kNorm);
      if (exist) {
        const patch = {};
        if (it.notas && (!exist.notas || !String(exist.notas).trim())) patch.notas = it.notas;
        if (it.onde && !exist.onde) patch.onde = it.onde;
        if (it.l && !exist.l) patch.l = it.l;
        if (Object.keys(patch).length) {
          edicoes[exist.key] = {...(edicoes[exist.key] || {}), ...patch};
          atualizados++;
        }
      } else {
        const nk = 'n' + (baseTs + idx).toString(36) + idx.toString(36) + Math.random().toString(36).slice(2, 5);
        const novoObj = {
          key: nk,
          t: it.t,
          tOrd: null,
          c,
          tipo,
          base: null,
          s,
          ea: false,
          prio: null,
          motivo: null,
          n: null,
          l: it.l,
          ini: null,
          k: null,
          g: null,
          steamId: null,
          conqIds: null,
          conqPrio: null,
          capa: null,
          tags: [],
          onde: it.onde,
          video: null,
          travado: false,
          notas: it.notas,
          prog: null,
          adicionadoEm: baseTs + idx
        };
        novos.push(novoObj);
        porTitulo.set(kNorm, novoObj);
        novasKeys.push(nk);
        adicionados++;
      }
    });

    if (adicionados) gravarJSON(NOVOS_KEY, novos);
    if (atualizados) gravarEdicoes();
    recarregarItens();
    if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(true);
    const buscarCapas = !!document.getElementById('l-capas')?.checked;
    fecharDialogo(d);
    render();
    feedbackUI('tap');

    const msgs = [];
    if (adicionados) msgs.push(`${adicionados} adicionado${adicionados === 1 ? '' : 's'}`);
    if (atualizados) msgs.push(`${atualizados} atualizado${atualizados === 1 ? '' : 's'}`);
    toast(msgs.length ? msgs.join(' · ') + '.' : 'Nenhuma alteração necessária.');

    if (buscarCapas && novasKeys.length) buscarCapasLote(novasKeys);
  });

  syncTiposEStatus();
  if (!d.open) d.showModal();
  const sh = d.querySelector('.sheet');
  if (sh) sh.scrollTop = 0;
  document.getElementById('l-lista').focus();
}

let ultimasSugestoes = [], reqSugestoes = 0, tSugestoes = null;
function buscarSugestoes(){
  clearTimeout(tSugestoes);
  tSugestoes = setTimeout(async () => {
    const tEl = document.getElementById('n-t');
    const box = document.getElementById('n-sug');
    if (!tEl || !box) return;
    const termo = tEl.value.trim();
    if (termo.length < 2) { box.hidden = true; return; }
    const meu = ++reqSugestoes;
    box.hidden = false;
    box.innerHTML = '<p class="hint">Buscando…</p>';
    const {itens: lista, falhas} = await sugerirMidias(termo, document.getElementById('n-c').value, document.getElementById('n-tipo').value);
    if (meu !== reqSugestoes) return;
    ultimasSugestoes = lista;
    box.innerHTML = lista.length
      ? `<div class="sug-grid">${lista.map((r, k) => `<button type="button" class="sug-item" data-sug="${k}">${r.capa ? `<img src="${esc(r.capa)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="sug-sem">?</span>'}<b>${esc(r.t)}</b><small>${esc(r.ano)}${r.ano ? ' · ' : ''}${esc(r.fonte)}</small></button>`).join('')}</div>`
      : '<p class="hint">Nada encontrado nas fontes ativas para esta categoria.</p>';
    if (falhas.length) box.innerHTML += `<p class="hint">Sem resposta: ${esc(falhas.join('; '))}</p>`;
  }, 500);
}
function atualizarCampoBase(i, key, inicial = false){
  const c = document.getElementById('n-c').value;
  const tipo = document.getElementById('n-tipo').value;
  const lbl = document.getElementById('lbl-base');
  const hid = document.getElementById('n-base');
  const inp = document.getElementById('n-base-q');
  const clr = document.getElementById('n-base-clear');
  const box = document.getElementById('n-base-sug');
  if (!lbl || !hid || !inp) return;
  const mostrar = c === 'jogo' && tipo === 'DLC';
  lbl.style.display = mostrar ? '' : 'none';
  if (!mostrar) {
    if (box) box.hidden = true;
    return;
  }
  if (inicial) {
    const baseAtual = (i && i.base) || '';
    const baseItem = baseAtual ? ITEMS.find(x => x.key === baseAtual && x.c === 'jogo' && !ehDlc(x) && x.key !== key) : null;
    hid.value = baseItem ? baseItem.key : '';
    inp.value = baseItem ? baseItem.t : '';
    if (clr) clr.hidden = !baseItem;
  }
}
function atualizarCampoEa(){
  const c = document.getElementById('n-c')?.value;
  const s = document.getElementById('n-s')?.value;
  const lbl = document.getElementById('lbl-ea');
  if (lbl) lbl.style.display = (c === 'jogo' && s === 'No aguardo') ? '' : 'none';
  const lblPrio = document.getElementById('lbl-prio');
  if (lblPrio) lblPrio.style.display = s === 'Na fila' ? '' : 'none';
  const lblMot = document.getElementById('lbl-motivo');
  if (lblMot) lblMot.style.display = (s === 'Abandonado' || s === 'Pausado') ? '' : 'none';
}
function atualizarCamposForm(i, key, rootEl){
  const c = document.getElementById('n-c').value;
  const opts = OPCOES_TIPO[c];
  const selTipo = document.getElementById('n-tipo');
  const tipoAtual = (i && i.c === c && (i.tipo || (c === 'jogo' ? 'Jogo' : null))) || (opts ? opts[0] : 'Jogo');
  selTipo.disabled = !opts;
  selTipo.innerHTML = (opts || ['Jogo']).map(o => `<option${o === tipoAtual ? ' selected' : ''}>${esc(o)}</option>`).join('');
  const sAtual = (i && i.c === c && i.s) || 'Na fila';
  const sOpts = [...CATS[c].opts];
  if (!sOpts.includes(sAtual)) sOpts.unshift(sAtual);
  document.getElementById('n-s').innerHTML = sOpts.map(o => `<option${o === sAtual ? ' selected' : ''}>${esc(o)}</option>`).join('');
  const secJogo = document.getElementById('sec-jogo-ids');
  if (secJogo) secJogo.style.display = c === 'jogo' ? '' : 'none';
  document.getElementById('lbl-g').style.display = c === 'jogo' ? '' : 'none';
  ['lbl-steam', 'lbl-psn', 'lbl-conq-prio'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = c === 'jogo' ? '' : 'none';
  });
  atualizarCampoBase(i, key);
  atualizarCampoEa();
  melhorarSelects(rootEl || document.getElementById('novo'));
}

async function preencherDataAuto(key){
  if (!key) return;
  const item = ITEMS.find(x => x.key === key);
  if (!item || item.l || item.travado) return;
  try {
    const res = await buscarDataItem(item);
    if (!res || !res.data) return;
    const atualItem = ITEMS.find(x => x.key === key);
    if (!atualItem || atualItem.l || atualItem.travado) return;
    edicoes[key] = {...(edicoes[key] || {}), l: res.data};
    gravarEdicoes();
    recarregarItens();
    if (typeof verificarLancamentos === 'function') verificarLancamentos();
    render();
    if (typeof modalKey !== 'undefined' && modalKey === key && typeof modalAberto === 'function' && modalAberto()) {
      const badges = document.querySelector('#sheet .det-badges-row');
      if (badges) {
        let el = badges.querySelector('.det-lanc-sutil');
        if (!el) {
          el = document.createElement('span');
          el.className = 'det-lanc-sutil';
          const ref = badges.querySelector('.dlc-link-btn');
          if (ref) badges.insertBefore(el, ref);
          else badges.appendChild(el);
        }
        el.textContent = fmtData(res.data);
      }
    }
  } catch {}
}

function salvarItem(key, colDestinoId = null, forcarDuplicada = false, opts = {}){
  const erro = msg => {
    const el = document.getElementById('n-erro');
    if (el) { delete el.dataset.dup; el.textContent = msg; }
    return false;
  };
  const t = document.getElementById('n-t').value.trim();
  const c = document.getElementById('n-c').value;
  if (!t) return erro('Informe o título.');
  const dupItem = !forcarDuplicada ? encontrarMidiaDuplicada(key, c, t) : null;
  if (dupItem) {
    exibirErroDuplicada(document.getElementById('n-erro'), dupItem);
    return false;
  }
  const tOrd = document.getElementById('n-tord')?.value.trim() || null;
  const nv = document.getElementById('n-n').value;
  const n = nv === '' ? null : parseFloat(nv);
  if (n !== null && (isNaN(n) || n < 1 || n > 10)) return erro('A nota precisa estar entre 1 e 10.');
  const l = document.getElementById('n-l').value || null;
  const ini = document.getElementById('n-ini')?.value || null;
  const k = document.getElementById('n-k').value || null;
  if (k && l && k < l) return erro('A conclusão não pode ser antes do lançamento.');
  const prevIt = key ? ITEMS.find(x => x.key === key) : null;
  const capaEl = document.getElementById('n-capa');
  const capa = capaEl
    ? capaEl.value.trim()
    : ((key && edicoes[key] && 'capa' in edicoes[key]) ? (edicoes[key].capa || '') : (prevIt?.capa || ''));
  if (capa && !/^https?:\/\//i.test(capa)) return erro('O link da capa precisa começar com http:// ou https://.');
  const video = document.getElementById('n-video').value.trim();
  if (video && !/^https?:\/\//i.test(video)) return erro('O link do vídeo precisa começar com https://');
  const onde = document.getElementById('n-onde').value.trim() || null;
  const tags = [...new Set(document.getElementById('n-tags').value.split(',').map(x => x.trim()).filter(Boolean))];
  const gv = document.getElementById('n-g').value;
  const steamIn = (c === 'jogo' ? (document.getElementById('n-steamid')?.value || '').replace(/\D+/g, '') : '') || '';
  const psnRawIn = c === 'jogo' ? (document.getElementById('n-psnid')?.value || '').trim().replace(/^psn:/i, '') : '';
  const psnIn = psnRawIn ? `psn:${psnRawIn}` : '';
  const prevIds = prevIt && typeof idsConquistaDe === 'function' ? idsConquistaDe(prevIt) : [];
  const prevSteamFirst = prevIds.find(x => !(typeof ehJogoPsn === 'function' && ehJogoPsn(x))) || '';
  const prevPsnFirst = prevIds.find(x => typeof ehJogoPsn === 'function' && ehJogoPsn(x)) || '';
  const extrasIds = prevIds.filter(x => x !== prevSteamFirst && x !== prevPsnFirst);
  const novosIds = c === 'jogo' ? [steamIn, psnIn, ...extrasIds].filter(Boolean) : [];
  const conqPrioIn = c === 'jogo' ? (document.getElementById('n-conq-prio')?.value || '') : '';
  const conqPrio = conqPrioIn || (prevIt?.conqPrio && novosIds.includes(String(prevIt.conqPrio)) ? String(prevIt.conqPrio) : null);
  const conqPatch = typeof patchIdsConquista === 'function'
    ? patchIdsConquista(novosIds, conqPrio)
    : {steamId: novosIds[0] || null, conqIds: novosIds.length ? novosIds : null, conqPrio};
  const tipoEscolhido = OPCOES_TIPO[c] ? document.getElementById('n-tipo').value : null;
  const baseJogo = (c === 'jogo' && tipoEscolhido === 'DLC') ? (document.getElementById('n-base')?.value || null) : null;
  const sVal = document.getElementById('n-s').value;
  const ea = (c === 'jogo' && sVal === 'No aguardo') ? !!document.getElementById('n-ea')?.checked : false;
  const prio = sVal === 'Na fila' ? (document.getElementById('n-prio')?.value || null) : (key && edicoes[key]?.prio ? edicoes[key].prio : null);
  const motivo = (sVal === 'Abandonado' || sVal === 'Pausado') ? (document.getElementById('n-motivo')?.value.trim() || null) : (key && edicoes[key]?.motivo ? edicoes[key].motivo : null);
  const travEl = document.getElementById('n-travado');
  const progAtualEl = document.getElementById('n-prog-atual');
  const progTotalEl = document.getElementById('n-prog-total');
  const progTempEl = document.getElementById('n-prog-temp');
  let progSalvar = key ? (ITEMS.find(x => x.key === key)?.prog || null) : null;
  if (progAtualEl || progTotalEl) {
    const lerNum = el => { const v = el ? String(el.value).trim() : ''; if (!v) return null; const num = Number(v); return isNaN(num) || num < 0 ? null : num; };
    const at = lerNum(progAtualEl);
    const tot = lerNum(progTotalEl);
    const temp = lerNum(progTempEl);
    const pUn = (prevIt && prevIt.prog && prevIt.prog.un) || (prevIt ? progPadraoUn(prevIt) : 'h');
    const temValor = (at != null && at > 0) || (tot != null && tot > 0) || (temp != null && temp > 0);
    progSalvar = temValor ? {un: pUn, atual: at, total: tot, ...(pUn === 'ep' && temp != null ? {temp} : {})} : null;
  }
  const prevStatus = prevIt ? atual(prevIt) : null;
  const statusEm = (key && prevStatus && prevStatus !== sVal) ? Date.now() : (prevIt && prevIt.statusEm ? prevIt.statusEm : null);
  const horasRaw = document.getElementById('n-horas')?.value.trim();
  const horasEst = horasRaw !== undefined && horasRaw !== '' && Number.isFinite(Number(horasRaw)) && Number(horasRaw) >= 0 ? Number(horasRaw) : (document.getElementById('n-horas') ? null : (prevIt?.horasEst ?? null));
  const precoRaw = document.getElementById('n-preco')?.value.trim();
  const preco = precoRaw !== undefined && precoRaw !== '' && Number.isFinite(Number(precoRaw)) && Number(precoRaw) >= 0 ? Number(precoRaw) : (document.getElementById('n-preco') ? null : (prevIt?.preco ?? null));
  const origemEl = document.getElementById('n-origem');
  const origemCompra = origemEl ? (origemEl.value.trim() || null) : (prevIt?.origemCompra || null);
  const novaTempEl = document.getElementById('n-novatemp');
  const novaTemp = novaTempEl ? !!novaTempEl.checked : !!prevIt?.novaTemp;
  const prevEd = (key && edicoes[key]) ? edicoes[key] : null;
  const dados = {
    t, tOrd, c,
    tipo: tipoEscolhido,
    base: baseJogo,
    s: sVal,
    statusEm,
    ultimaInteracao: Date.now(),
    ea, prio, motivo,
    n, l, ini, k,
    g: c === 'jogo' && gv ? parseInt(gv, 10) : null,
    ...conqPatch,
    capa: capa || null,
    capaFit: prevEd && prevEd.capaFit === 'cover' ? 'cover' : null,
    capaPos: prevEd && prevEd.capaPos != null ? prevEd.capaPos : null,
    capaPosX: prevEd && prevEd.capaPosX != null ? prevEd.capaPosX : null,
    tags,
    onde,
    video: video || null,
    horasEst,
    preco,
    origemCompra,
    novaTemp: novaTemp || null,
    travado: travEl ? !!travEl.checked : (prevEd ? !!prevEd.travado : false),
    notas: prevEd && prevEd.notas != null ? prevEd.notas : null,
    fundo: prevEd && prevEd.fundo ? prevEd.fundo : null,
    fundoPos: prevEd && prevEd.fundoPos != null ? prevEd.fundoPos : null,
    fundoFlip: prevEd && prevEd.fundoFlip ? true : null,
    prog: progSalvar,
    rejogadas: prevEd && Array.isArray(prevEd.rejogadas) ? prevEd.rejogadas : (Array.isArray(prevIt?.rejogadas) ? prevIt.rejogadas : null),
    diario: prevEd && Array.isArray(prevEd.diario) ? prevEd.diario : (Array.isArray(prevIt?.diario) ? prevIt.diario : null),
    epsVistos: prevEd && prevEd.epsVistos && typeof prevEd.epsVistos === 'object' ? prevEd.epsVistos : (prevIt?.epsVistos || null),
    generosExtra: prevEd && Array.isArray(prevEd.generosExtra) ? prevEd.generosExtra : (Array.isArray(prevIt?.generosExtra) ? prevIt.generosExtra : null),
    devExtra: prevEd && Array.isArray(prevEd.devExtra) ? prevEd.devExtra : (Array.isArray(prevIt?.devExtra) ? prevIt.devExtra : null),
    estudioExtra: prevEd && Array.isArray(prevEd.estudioExtra) ? prevEd.estudioExtra : (Array.isArray(prevIt?.estudioExtra) ? prevIt.estudioExtra : null)
  };
  const prevTags = new Set(((prevIt?.tags) || []).map(x => x.toLowerCase()));
  const tagsParaRegistrar = key ? tags.filter(t => !prevTags.has(t.toLowerCase())) : tags;
  tagsParaRegistrar.forEach(registrarTagRecente);
  let colAdicionada = null, novaKeyCriada = null;
  if (key) {
    edicoes[key] = dados;
  } else {
    const nk = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    novaKeyCriada = nk;
    novos.push({key: nk, ...dados, adicionadoEm: Date.now()});
    gravarJSON(NOVOS_KEY, novos);
    if (colDestinoId) {
      const col = colecoes.find(x => x.id === colDestinoId);
      if (col && !col.itens.includes(nk)) {
        col.itens.push(nk);
        gravarJSON(COLECOES_KEY, colecoes);
        colAdicionada = col.nome;
      }
    }
  }
  gravarEdicoes();
  recarregarItens();
  if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(true);
  const novoDlg = document.getElementById('novo');
  if (novoDlg && novoDlg.open) {
    fecharDialogo(novoDlg);
    setTimeout(() => { if (novoDlg && !novoDlg.open) novoDlg.innerHTML = ''; }, 220);
  }
  if (typeof opts.onSaved === 'function') opts.onSaved();
  render();
  if (novaKeyCriada && !l && !dados.travado) preencherDataAuto(novaKeyCriada);
  feedbackUI(n === 10 && prevIt?.n !== 10 ? 'nota10' : (GRUPO_DE[sVal] === 'concluido' && (!prevIt || GRUPO_DE[prevIt.s] !== 'concluido') ? 'concluir' : 'tap'));
  toast(key ? 'Mídia atualizada.' : (colAdicionada ? `“${t}” adicionado à sequência “${colAdicionada}”.` : `“${t}” adicionado.`));
  return true;
}

function removerItem(key){
  const i = ITEMS.find(x => x.key === key);
  if (!i) return;
  const snapNovo = novos.find(n => n.key === key);
  const snapNovoCopy = snapNovo ? JSON.parse(JSON.stringify(snapNovo)) : null;
  const hadEd = Object.prototype.hasOwnProperty.call(edicoes, key);
  const snapEdCopy = hadEd ? JSON.parse(JSON.stringify(edicoes[key])) : null;
  const snapCols = (colecoes || []).filter(c => Array.isArray(c.itens) && c.itens.includes(key)).map(c => c.id);
  novos = novos.filter(n => n.key !== key);
  gravarJSON(NOVOS_KEY, novos);
  /* Lápide: sem ela, o merge de sincronização não distingue "excluí aqui"
     de "outro aparelho ainda não tinha essa mídia" e a exclusão voltaria. */
  edicoes[key] = {removido: true, removidoEm: Date.now()};
  gravarEdicoes();
  st.selecionados.delete(key);
  let colMudou = false;
  (colecoes || []).forEach(c => {
    if (Array.isArray(c.itens) && c.itens.includes(key)) {
      c.itens = c.itens.filter(k => k !== key);
      colMudou = true;
    }
  });
  if (colMudou) gravarJSON(COLECOES_KEY, colecoes);
  recarregarItens();
  const novoDlg = document.getElementById('novo');
  if (novoDlg && novoDlg.open) fecharDialogo(novoDlg);
  const modalDlg = document.getElementById('modal');
  if (modalDlg && modalDlg.open) fecharDialogo(modalDlg);
  render();
  toast(`“${i.t}” excluído.`, {
    onUndo: () => {
      if (snapNovoCopy && !novos.some(n => n.key === key)) {
        novos.push(snapNovoCopy);
        gravarJSON(NOVOS_KEY, novos);
      }
      if (hadEd) edicoes[key] = snapEdCopy;
      else delete edicoes[key];
      gravarEdicoes();
      if (snapCols.length) {
        (colecoes || []).forEach(c => {
          if (snapCols.includes(c.id) && Array.isArray(c.itens) && !c.itens.includes(key)) c.itens.push(key);
        });
        gravarJSON(COLECOES_KEY, colecoes);
      }
      recarregarItens();
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(true);
      render();
      toast(`“${i.t}” restaurado.`);
    }
  });
}

