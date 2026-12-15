/* ---------- persistência local: IndexedDB com fallback localStorage ----------
   O localStorage tem teto de ~5-10 MB e a biblioteca já passa de 3,7 MB.
   As chaves grandes (dados, conquistas, base/carimbos de sync, registros
   de envio, caches) moram no IndexedDB (centenas de MB); chaves pequenas
   e segredos de aparelho (prefs, vistas, chaves de API, psnKey/origem,
   flags) continuam no localStorage, como sempre.

   Como funciona:
   - Este script carrega ANTES de todos os outros e o index.html só carrega
     o resto do app depois que hubPersistenciaPronto resolve. Assim o app
     inteiro continua síncrono (lerJSON/gravarJSON) sobre um cache em
     memória hidratado do IndexedDB — sem reescrever o app.
   - Migração na primeira abertura: lê as chaves grandes do localStorage,
     grava tudo numa transação só no IndexedDB, relê e confere byte a
     byte, grava o marcador no localStorage e só então limpa as chaves
     grandes de lá. Qualquer falha antes do marcador = continua no
     localStorage, sem tocar em nada.
   - Divergência marcador x banco (auditoria 9, frente 1): o marcador e a
     meta dentro do banco guardam a lista de chaves esperadas e ela é
     CONFERIDA na abertura. Banco apagado/evictado/parcial com marcador
     presente NÃO abre vazio em silêncio: recupera do localStorage se
     houver cópia, senão modo 'erro' visível (banner + Diagnóstico) e o
     sync fica bloqueado pra não mandar o vazio por cima da nuvem.
     Lista vazia/ilegível dos dois lados (marcador chaves:[] com banco
     vazio, marcador+meta ilegíveis com banco parcial) não prova
     completude nenhuma: mesmo modo 'erro' até nuvem/backup repovoar
     ou revalidar. Uma lista íntegra manda sozinha (a outra é
     reescrita com aviso); usuário novo sem marcador abre vazio normal.
     localStorage limpo (marcador sumiu) com banco cheio ADOTA o banco —
     nunca migra vazio por cima nem orfana os dados reais. Chave grande
     no localStorage diferente da do banco (aba pré-migração editou) é
     preservada como cópia divergente dentro do banco e avisada, nunca
     apagada/ignorada em silêncio.
   - Duas abas: escrita confirmada avisa as outras (BroadcastChannel +
     evento storage + conferência ao focar). A aba desatualizada mostra
     aviso persistente e fica BLOQUEADA pra gravar/sincronizar por cima
     até recarregar — edição não reverte em silêncio.
   - Escrita: atualiza o cache na hora e cria a transação NA HORA do
     enfileirar (o IndexedDB serializa as transações sozinho; fechar a
     página não mata job em fila JS). Chaves relacionadas vão numa
     transação só (gravarVariosRaw: estado de sync atômico) e o carimbo
     só é criado depois que o dado commitou — carimbo nunca commita sem
     o dado. Quem precisa de confirmação antes de avançar a base de
     sync (INV-2) chama persistenciaConfirmar().
   - Aviso de falha é DERIVADO das fontes (erro de boot/divergência,
     outra aba, falhas por chave com a causa real: quota x banco
     fechado x bloqueado). Só some quando a fonte some — regravar com
     sucesso — nunca porque uma escrita boba deu certo.
   - Timeout também pós-marcador: open pendurado resolve em modo 'erro'
     com aviso, não em tela morta. onversionchange fecha e REABRE.
   - Isto é só armazenamento local: o formato de sync não muda, então
     aparelho antigo não apaga dado novo nem vice-versa. */

var PERSISTENCIA_VERSAO = 3;
var PERSISTENCIA_DB_VERSAO = 2; // v2 expulsa aba antiga (onversionchange)
var PERSISTENCIA_DB = 'hub-midias-persistencia-v1';
var PERSISTENCIA_STORE = 'kv';
var PERSISTENCIA_MARCADOR = 'hub-persistencia-idb-v1';
var PERSISTENCIA_META = 'hub-persistencia-meta-v1';
var PERSISTENCIA_DIVERGENTE_PREFIXO = 'hub-divergente-v1:';
var PERSISTENCIA_SINAL = 'hub-persistencia-sinal-v1';
var CHAVES_PERSISTENCIA_IDB = [
  'hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
  'hub-midias-fundos-v1', 'hub-midias-colecoes-v1', 'hub-midias-perfil-v1',
  'hub-midias-fontes-v1', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1',
  'hub-midias-notif-v1', 'hub-midias-saiu-v1', 'hub-steam-headers-v1',
  'hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-carimbos-v1',
  'hub-sync-conflitos-v1', 'hub-sync-relogio-v1', 'hub-guarda-destrave-v1',
  'hub-conq-enviadas-v1', 'hub-conq-del-enviados-v1', 'hub-itens-enviados-v1'
];
/* Chaves de conteúdo: escrita nelas em outra aba desatualiza esta.
   Estado de sync/registros (base, carimbos, enviados) não conta — a
   outra aba só abrir e gravar o estado dela não bloqueia esta. */
var CHAVES_CONTEUDO_PERS = [
  'hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
  'hub-midias-fundos-v1', 'hub-midias-colecoes-v1', 'hub-midias-perfil-v1',
  'hub-midias-fontes-v1', 'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1',
  'hub-midias-notif-v1', 'hub-midias-saiu-v1', 'hub-steam-headers-v1'
];
/* Chaves de DADO sincronizado: carimbo/base só commitam depois delas. */
/* Estado de sync: escrita so dele em outra aba tambem desatualiza esta
   (base/carimbos velhos sobrescreviam). Sinal inclui; receptor confere
   o banco antes de bloquear. */
var CHAVES_SYNC_STATE_PERS = [
  'hub-sync-base-v1', 'hub-sync-base-conqcfg-v1', 'hub-sync-carimbos-v1',
  'hub-sync-conflitos-v1', 'hub-conq-enviadas-v1', 'hub-conq-del-enviados-v1',
  'hub-itens-enviados-v1', 'hub-sync-relogio-v1', 'hub-guarda-destrave-v1'
];
var CHAVES_DADO_SYNC_PERS = [
  'hub-midias-novos-v1', 'hub-midias-edicoes-v1', 'hub-midias-capas-v1',
  'hub-midias-colecoes-v1', 'hub-midias-perfil-v1', 'hub-midias-fontes-v1',
  'hub-midias-conquistas-v1', 'hub-midias-conq-cfg-v1'
];

var _pers = {
  modo: 'carregando', // 'indexeddb' | 'localStorage' | 'erro'
  db: null,
  cache: new Map(),      // chave -> string crua (valor atual, pode estar em voo)
  persistido: new Map(), // chave -> string crua confirmada no IndexedDB
  pendentes: new Set(),  // jobs com transação criada (ou aguardando dado/db)
  falhas: new Map(),     // chave -> {msg, causa} da última falha não recuperada
  pendentesLs: new Map(),// chave -> raw que o localStorage recusou (p/ regravar)
  erro: null,            // erro global de boot/divergência (fonte do aviso)
  divergencias: [],      // {tipo, chave, msg, em}
  outraAba: null,        // mensagem quando outra aba gravou (aba velha)
  chavesFaltando: [],
  recuperacaoAutorizada: false, // nuvem/backup repovoando no modo erro
  recuperacaoEscopo: 0, // profundidade do fluxo autorizado (escrita fora dele nao passa)
  recuperacaoEmCurso: false,
  migradoEm: null,
  adotadoEm: null,
  persistente: null,     // storage.persist() concedido? true/false/null
  cancelado: false,
  hooksFalha: [],
  hooksRecuperacao: [],
  hooksAviso: [],
  abaId: 'aba-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
  canal: null,
  reabrindo: null,
  fechandoProposital: false,
  copiasDivergentes: [], // {chave, bytes} preservadas dentro do banco
  ultimoSinalEm: 0,
  ultimoSinalConteudo: false,
  avisoBootPendente: null, // aviso de outra aba durante o boot (nao descartar)
  seqTx: 0
};

function persistenciaModo(){ return _pers.modo; }
function ehChavePersistenciaIdb(k){ return CHAVES_PERSISTENCIA_IDB.includes(k); }
function persistenciaAoFalhar(fn){ if (typeof fn === 'function') _pers.hooksFalha.push(fn); }
function persistenciaAoRecuperar(fn){ if (typeof fn === 'function') _pers.hooksRecuperacao.push(fn); }
function persistenciaAoAvisar(fn){ if (typeof fn === 'function') _pers.hooksAviso.push(fn); }
function persistenciaBloqueiaSync(){ return _pers.modo === 'erro' || !!_pers.outraAba; }
/* Recuperação do modo erro de divergência (banco apagado/parcial, mas
   legível/gravável): só a nuvem (aplicarRemoto) ou um backup importado
   podem repovoar as chaves que faltam. Edição comum continua bloqueada
   e o envio continua bloqueado até todas as chaves faltantes estarem
   persistidas de novo — aí o modo volta a 'indexeddb' sozinho. */
function persistenciaAutorizarRecuperacaoErro(){
  if (_pers.modo !== 'erro' || !_pers.chavesFaltando.length) return () => {};
  _pers.recuperacaoAutorizada = true;
  _pers.recuperacaoEmCurso = true;
  /* Chave faltante fora do mapa de sync (fundos/notif/registros) nunca
     seria repovoada pela nuvem e travava a recuperacao pra sempre:
     semeia o padrao SO das que nao sao dado. Dado/base/carimbos nunca
     semeiam vazio (desbloquearia sync vazio se a nuvem falhar). */
  const padroes = {
    'hub-midias-fundos-v1': '{}', 'hub-midias-notif-v1': '[]',
    'hub-midias-saiu-v1': '{}', 'hub-steam-headers-v1': '{}',
    'hub-sync-relogio-v1': '0', 'hub-guarda-destrave-v1': 'null',
    'hub-conq-enviadas-v1': '{}', 'hub-conq-del-enviados-v1': '{}',
    'hub-itens-enviados-v1': '{}', 'hub-sync-conflitos-v1': '[]'
  };
  const semear = {};
  _pers.chavesFaltando.forEach(k => {
    if (Object.hasOwn(padroes, k) && !_pers.cache.has(k)) semear[k] = padroes[k];
  });
  _pers.recuperacaoEscopo++;
  try {
    if (Object.keys(semear).length) persistenciaGravarVariosRaw(semear);
  } finally { _pers.recuperacaoEscopo--; }
  /* Retorna o fechamento do escopo: so escritas DENTRO do fluxo
     (nuvem/backup) repovoam. Edicao comum com a recuperacao aberta
     continua bloqueada — adicionar 1 item com 'novos' faltante nao
     conta como repovoado nem desbloqueia sync parcial sobre a nuvem. */
  let fechado = false;
  _pers.recuperacaoEscopo++;
  return () => {
    if (fechado) return;
    fechado = true;
    _pers.recuperacaoEscopo = Math.max(0, _pers.recuperacaoEscopo - 1);
    /* Desbloqueio adiado enquanto escopo aberto: reavalia ao fechar. */
    if (_pers.recuperacaoEscopo === 0 && _pers.modo === 'erro'
        && _pers.recuperacaoEmCurso
        && _pers.chavesFaltando.every(k => _pers.persistido.has(k))) {
      _pers.modo = 'indexeddb';
      _pers.erro = null;
      _pers.chavesFaltando = [];
      _pers.recuperacaoAutorizada = false;
      _pers.recuperacaoEmCurso = false;
      _persRegistrarDivergencia('recuperado-nuvem-backup', null,
        'Os dados que tinham sumido do IndexedDB foram repovoados (nuvem ou backup) e persistidos de novo. '
        + 'A sincronização foi desbloqueada.');
      _persGravarMarcador();
      _persAtualizarAviso();
    }
  };
}
/* Executa fn (sincrono: o enfileirar e sincrono) dentro do escopo de
   recuperacao do modo erro. Fora do modo erro e transparente. */
function persistenciaComRecuperacaoErro(fn){
  if (_pers.modo !== 'erro') return fn();
  const fechar = persistenciaAutorizarRecuperacaoErro();
  try {
    const r = fn();
    /* Fluxo async: escopo fecha no settle, nao no retorno da promise
       (retry pos-await rodava fora do escopo e nao repovoava). */
    if (r && typeof r.then === 'function') return r.finally(() => fechar());
    fechar();
    return r;
  } catch (e) { fechar(); throw e; }
}

function _persLsGet(k){ try { return localStorage.getItem(k); } catch { return null; } }
function _persBytes(s){
  const txt = String(s ?? '');
  try { return new TextEncoder().encode(txt).length; } catch { return txt.length; }
}
function _persTimeoutCfg(){
  const v = typeof globalThis !== 'undefined' ? Number(globalThis.__hubPersistenciaTimeoutMs) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/* Causa real da falha: quota não é banco fechado, e a mensagem diz qual é. */
function _persCausaErro(err){
  const nome = (err && err.name) || '';
  const msg = (err && err.message) || String(err || '');
  if (nome === 'QuotaExceededError' || /quota|cheio|sem espaço/i.test(msg)) return 'quota';
  if (nome === 'InvalidStateError' || /fechad|closing|closed|conex/i.test(msg)) return 'fechado';
  if (/bloquead|blocked/i.test(msg)) return 'bloqueado';
  if (/outra aba/i.test(msg)) return 'outra-aba';
  if (/indispon|sumi|falt/i.test(msg)) return 'indisponivel';
  return 'outro';
}
function _persMensagemFalha(k, err){
  const causa = _persCausaErro(err);
  const onde = ehChavePersistenciaIdb(k) && _pers.modo !== 'localStorage' ? 'IndexedDB' : 'localStorage';
  if (causa === 'quota') {
    return `Armazenamento local cheio (${onde}): não consegui salvar ${k}. Exporte um backup e libere espaço.`;
  }
  if (causa === 'fechado') {
    return `Banco local fechado/reabrindo (${onde}): ${k} ainda não foi salvo neste aparelho. Aguarde e tente de novo; se persistir, recarregue a página.`;
  }
  if (causa === 'bloqueado') {
    return `Banco local bloqueado (${onde}, outra aba segurando?): ${k} ainda não foi salvo neste aparelho.`;
  }
  if (causa === 'outra-aba') return _pers.outraAba || 'Outra aba gravou dados; recarregue esta aba antes de editar.';
  const detalhe = (err && err.message) || String(err || 'erro desconhecido');
  return `Não consegui salvar ${k} no armazenamento local (${onde}): ${detalhe}`;
}

/* O aviso global é derivado das fontes. Ninguém "limpa" o aviso na mão:
   ele some quando a fonte some (regravação com sucesso, recarregar). */
function persistenciaErroAtual(){
  if (_pers.erro) return _pers.erro;
  if (_pers.outraAba) return _pers.outraAba;
  if (_pers.falhas.size) {
    const [k, f] = [..._pers.falhas.entries()][0];
    const resto = _pers.falhas.size > 1 ? ` (+${_pers.falhas.size - 1} outra(s) chave(s): ${[..._pers.falhas.keys()].slice(1).join(', ')})` : '';
    return (f.msg || _persMensagemFalha(k, null)) + resto;
  }
  return null;
}
function _persAtualizarAviso(){
  if (typeof window !== 'undefined') {
    const atual = persistenciaErroAtual();
    if (atual) window.__erroArmazenamento = atual;
    else delete window.__erroArmazenamento;
  }
  _persAtualizarBanner();
}
function _persRegistrarFalha(k, err){
  _pers.falhas.set(k, {msg: _persMensagemFalha(k, err), causa: _persCausaErro(err)});
  _persAtualizarAviso();
  _pers.hooksFalha.forEach(fn => { try { fn(k, err); } catch {} });
}
function _persLimparFalha(k){
  if (!_pers.falhas.delete(k)) { _persAtualizarAviso(); return; }
  _persAtualizarAviso();
  _pers.hooksRecuperacao.forEach(fn => { try { fn(k); } catch {} });
}
function _persRegistrarDivergencia(tipo, chave, msg){
  _pers.divergencias.push({tipo, chave: chave || null, msg, em: Date.now()});
  _persAtualizarAviso();
}

/* Banner persistente na tela pra erro de boot/divergência/outra aba.
   Quota continua no toast + Diagnóstico (não cobre a tela). */
var _persBannerDispensadoAte = 0; // divergencias ja vistas/dispensadas
function _persAtualizarBanner(){
  try {
    if (typeof document === 'undefined' || !document.body || !document.createElement) return;
    const texto = _pers.erro || _pers.outraAba
      || (_pers.divergencias.length > _persBannerDispensadoAte
        ? _pers.divergencias[_pers.divergencias.length - 1].msg : null);
    let el = document.getElementById ? document.getElementById('hubPersistenciaAviso') : null;
    if (!texto) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'hubPersistenciaAviso';
      el.setAttribute('role', 'alert');
      el.style.cssText = 'position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:50%;'
        + 'transform:translateX(-50%);z-index:60;max-width:min(560px,calc(100vw - 24px));'
        + 'background:#13151d;color:var(--ink,#e6e8ee);border:1px solid color-mix(in srgb,var(--gold,#d8b25c) 60%,transparent);'
        + 'border-radius:14px;padding:12px 16px;font-size:.9rem;line-height:1.45;'
        + 'box-shadow:0 20px 44px -10px rgba(0,0,0,.95);display:flex;gap:12px;align-items:center';
      const span = document.createElement('span');
      span.id = 'hubPersistenciaAvisoTexto';
      const btn = document.createElement('button');
      btn.id = 'hubPersistenciaAvisoBtn';
      btn.type = 'button';
      btn.className = 'btn';
      btn.addEventListener('click', () => {
        if (_pers.erro || _pers.outraAba) {
          if (typeof location !== 'undefined' && location.reload) location.reload();
        } else {
          _persBannerDispensadoAte = _pers.divergencias.length; // nova divergencia reaparece
          _persAtualizarBanner();
        }
      });
      el.appendChild(span);
      el.appendChild(btn);
      document.body.appendChild(el);
    }
    el.hidden = false;
    const span = document.getElementById('hubPersistenciaAvisoTexto');
    if (span) span.textContent = texto;
    const btn = document.getElementById('hubPersistenciaAvisoBtn');
    if (btn) btn.textContent = (_pers.erro || _pers.outraAba) ? 'Recarregar' : 'Entendi';
  } catch {}
}

/* ---------- leitura/escrita crua síncrona sobre o cache ---------- */
function persistenciaLerRaw(k){
  if (ehChavePersistenciaIdb(k)) {
    if (_pers.modo === 'indexeddb' || _pers.modo === 'erro') {
      // No modo erro o que restou no banco continua visível (cache parcial),
      // em vez de abrir tudo vazio fingindo biblioteca nova.
      return _pers.cache.has(k) ? _pers.cache.get(k) : null;
    }
  }
  return _persLsGet(k);
}

function persistenciaGravarRaw(k, raw){
  return persistenciaGravarVariosRaw({[k]: String(raw)});
}
function persistenciaRemoverRaw(k){
  return persistenciaGravarVariosRaw({[k]: null});
}

/* Grava várias chaves de uma vez. Chaves do IDB vão numa transação só
   (atômico); opts.aposDados = só cria a transação depois que os dados
   sincronizados pendentes commitarem (carimbo/base nunca sem o dado).
   true = aceita (enfileirada; confirmação via persistenciaConfirmar). */
function persistenciaGravarVariosRaw(mapa, opts = {}){
  const entradas = Object.entries(mapa || {});
  const doIdb = entradas.filter(([k]) => ehChavePersistenciaIdb(k));
  const doLs = entradas.filter(([k]) => !ehChavePersistenciaIdb(k));
  let ok = true;
  /* Escrita mista nao commita a parte LS antes das checagens: bloqueada
     (outra aba / modo erro fora do escopo de recuperacao), nada grava. */
  if (doIdb.length && _pers.outraAba) {
    doIdb.forEach(([k]) => _persRegistrarFalha(k, new Error('outra aba gravou dados')));
    return false;
  }
  if (doIdb.length && _pers.modo === 'erro' && _pers.recuperacaoEscopo === 0) {
    doIdb.forEach(([k]) => _persRegistrarFalha(k,
      new Error('IndexedDB indisponível depois da migração (dados sumiram ou banco inacessível)')));
    return false;
  }
  for (const [k, raw] of doLs) {
    if (raw === null) {
      try { localStorage.removeItem(k); _pers.pendentesLs.delete(k); _persLimparFalha(k); }
      catch (e) { _pers.pendentesLs.set(k, null); _persRegistrarFalha(k, e); ok = false; }
    } else {
      try { localStorage.setItem(k, String(raw)); _pers.pendentesLs.delete(k); _persLimparFalha(k); }
      catch (e) { _pers.pendentesLs.set(k, String(raw)); _persRegistrarFalha(k, e); ok = false; }
    }
  }
  if (!doIdb.length) return ok;
  if (_pers.modo !== 'indexeddb' && _pers.modo !== 'erro') {
    // localStorage integral (fallback pré-migração): escrita síncrona.
    for (const [k, raw] of doIdb) {
      if (raw === null) {
        try { localStorage.removeItem(k); _pers.pendentesLs.delete(k); _persLimparFalha(k); }
        catch (e) { _pers.pendentesLs.set(k, null); _persRegistrarFalha(k, e); ok = false; }
      } else {
        try { localStorage.setItem(k, String(raw)); _pers.pendentesLs.delete(k); _persLimparFalha(k); }
        catch (e) { _pers.pendentesLs.set(k, String(raw)); _persRegistrarFalha(k, e); ok = false; }
      }
    }
    /* Fallback LS tambem avisa as outras abas (sinal + storage): aba
       velha em localStorage nao sobrescreve a edicao nova em silencio. */
    if (ok) _persAvisarOutrasAbas(doIdb.map(([k]) => k));
    return ok;
  }
  /* '' nunca grava no IDB (boot seguinte lia como corrupcao): vira remocao. */
  const valores = new Map(doIdb.map(([k, raw]) => [k, (raw === null || raw === '') ? null : String(raw)]));
  valores.forEach((raw, k) => {
    if (raw === null) _pers.cache.delete(k);
    else _pers.cache.set(k, raw);
  });
  _persEnfileirar(valores, opts);
  return ok;
}

function _persEnfileirar(valores, opts = {}){
  const job = {valores, chaves: [...valores.keys()], txCriada: false, recuperacao: _pers.recuperacaoEscopo > 0, metaExata: !!opts.metaExata, correcaoMeta: !!opts.correcaoMeta};
  job.promise = new Promise(r => { job.resolver = r; });
  _pers.pendentes.add(job);
  const ehJobDeDado = j => j.chaves.some(k => CHAVES_DADO_SYNC_PERS.includes(k));
  if (opts.aposDados) {
    job.aposDados = true;
    const dadosPendentes = [..._pers.pendentes].filter(j => j !== job && ehJobDeDado(j));
    const dadoFalhou = CHAVES_DADO_SYNC_PERS.some(k =>
      _pers.falhas.has(k)
      && (_pers.cache.has(k) ? _pers.cache.get(k) : null)
        !== (_pers.persistido.has(k) ? _pers.persistido.get(k) : null));
    if (dadosPendentes.length) {
      Promise.all(dadosPendentes.map(j => j.promise)).then(resultados => {
        if (resultados.every(Boolean) && !_pers.outraAba) _persCriarTransacao(job);
        else _persFalharJob(job, new Error('dado sincronizado não persistiu; carimbo/base não gravados sem o dado'));
      });
      return job.promise;
    }
    if (dadoFalhou) {
      // Dado já falhou e continua não persistido: carimbo não commita sozinho.
      queueMicrotask(() => _persFalharJob(job,
        new Error('dado sincronizado não persistiu; carimbo/base não gravados sem o dado')));
      return job.promise;
    }
  }
  _persCriarTransacao(job);
  return job.promise;
}

function _persFalharJob(job, err){
  job.falhou = true;
  _pers.pendentes.delete(job);
  /* Meta envenenada: a tx de um job anterior pode ter afirmado chave
     deste job que falhou (quota/abort) — boot seguinte abriria em modo
     erro. Regrava meta/marcador exatos (persistido + jobs vivos ate a
     correcao) numa tx de correcao enfileirada na ordem. */
  if (job.txCriada && !job.correcaoMeta && (_pers.modo === 'indexeddb' || _pers.modo === 'erro')) {
    _persEnfileirar(new Map(), {metaExata: true, correcaoMeta: true});
  }
  if (job.correcaoMeta) {
    /* Correcao de meta que falha nao e silenciosa: meta pode afirmar
       chave ausente e o boot seguinte abriria em erro. */
    _persRegistrarFalha(PERSISTENCIA_META, err);
    _persRegistrarDivergencia('correcao-meta-falhou', null,
      'A correção da lista de chaves do banco local falhou; recarregue a página se o aviso persistir.');
  }
  job.valores.forEach((raw, k) => {
    const atual = _pers.cache.has(k) ? _pers.cache.get(k) : null;
    if (atual === raw) _persRegistrarFalha(k, err);
  });
  job.resolver(false);
}
function _persConcluirJob(job){
  _pers.pendentes.delete(job);
  job.valores.forEach((raw, k) => {
    if (raw === null) _pers.persistido.delete(k);
    else _pers.persistido.set(k, raw);
    const atual = _pers.cache.has(k) ? _pers.cache.get(k) : null;
    if (atual === raw) _persLimparFalha(k);
  });
  _persGravarMarcador(job.chaves.filter(k => job.valores.get(k) === null));
  _persAvisarOutrasAbas(job.chaves);
  if (_pers.modo === 'erro' && _pers.recuperacaoEmCurso && job.recuperacao) {
    /* Remocao tambem satisfaz: chave faltante removida de proposito
       pelo fluxo de recuperacao nao trava a recuperacao. */
    job.valores.forEach((raw, k) => {
      if (raw === null) _pers.chavesFaltando = _pers.chavesFaltando.filter(x => x !== k);
    });
  }
  if (_pers.modo === 'erro' && _pers.recuperacaoEmCurso
      && (_pers.recuperacaoEscopo === 0
        || job.chaves.every(k => ['hub-midias-fundos-v1', 'hub-midias-notif-v1',
          'hub-midias-saiu-v1', 'hub-steam-headers-v1', 'hub-sync-relogio-v1',
          'hub-guarda-destrave-v1', 'hub-conq-enviadas-v1',
          'hub-conq-del-enviados-v1', 'hub-itens-enviados-v1',
          'hub-sync-conflitos-v1'].includes(k)))
      && _pers.chavesFaltando.every(k => _pers.persistido.has(k))) {
    _pers.modo = 'indexeddb';
    _pers.erro = null;
    _pers.chavesFaltando = [];
    _pers.recuperacaoAutorizada = false;
    _pers.recuperacaoEmCurso = false;
    _persRegistrarDivergencia('recuperado-nuvem-backup', null,
      'Os dados que tinham sumido do IndexedDB foram repovoados (nuvem ou backup) e persistidos de novo. '
      + 'A sincronização foi desbloqueada.');
    _persGravarMarcador();
    _persPedirPersistencia();
    _pers.hooksAviso.forEach(fn => { try { fn('Dados locais recuperados e persistidos de novo.'); } catch {} });
  }
  _persAtualizarAviso();
  job.resolver(true);
}

/* A transação nasce no enfileirar: o IDB serializa readwrite na ordem de
   criação e commita mesmo se a página fechar logo depois da edição. */
function _persCriarTransacao(job){
  if (job.txCriada) return;
  if (_pers.outraAba && !job.correcaoMeta) {
    _persFalharJob(job, new Error('outra aba gravou dados'));
    return;
  }
  if (!_pers.db) {
    _persGarantirDb().then(ok => {
      if (ok) _persCriarTransacao(job);
      else _persFalharJob(job, new Error('IndexedDB fechado e não reabriu'));
    });
    return;
  }
  let tx;
  try { tx = _pers.db.transaction(PERSISTENCIA_STORE, 'readwrite'); }
  catch (e) {
    // Banco fechado por baixo (versionchange): reabre e tenta uma vez.
    _pers.db = null;
    _persGarantirDb().then(ok => {
      if (ok && !job.txCriada) _persCriarTransacao(job);
      else if (!job.txCriada) _persFalharJob(job, e);
    });
    return;
  }
  job.txCriada = true;
  job.seq = ++_pers.seqTx;
  let encerrado = false;
  tx.oncomplete = () => { if (!encerrado) { encerrado = true; _persConcluirJob(job); } };
  tx.onerror = () => { if (!encerrado) { encerrado = true; _persFalharJob(job, tx.error || new Error('IndexedDB: erro na transação')); } };
  tx.onabort = () => { if (!encerrado) { encerrado = true; _persFalharJob(job, tx.error || new Error('IndexedDB: transação abortada')); } };
  try {
    const store = tx.objectStore(PERSISTENCIA_STORE);
    /* Checagem otimista: le o banco dentro da transacao e compara com o
       esperado (persistido + jobs anteriores). Divergiu = outra aba
       gravou entre o aviso e agora: aborta em vez de apagar a edicao
       dela (ultima escrita vencia em silencio). */
    if (typeof store.get === 'function') {
      /* Esperado recomputado na leitura: job anterior do MESMO aparelho
         que falhou (quota/abort) nao conta — senao o valor antigo no
         banco parecia edicao de outra aba e bloqueava ate reload. */
      const esperadoDe = k => {
        const esperado = new Map(_pers.persistido);
        [..._pers.pendentes]
          .filter(j => j.txCriada && j.seq < job.seq && !j.falhou)
          .sort((a, b) => a.seq - b.seq)
          .forEach(j => j.valores.forEach((raw, kk) => {
            if (raw === null) esperado.delete(kk);
            else esperado.set(kk, raw);
          }));
        return esperado.has(k) ? esperado.get(k) : null;
      };
      job.valores.forEach((raw, k) => {
        let req;
        try { req = store.get(k); } catch { return; }
        if (!req) return;
        req.onsuccess = () => {
          if (encerrado) return;
          const noBanco = typeof req.result === 'string' ? req.result : null;
          const esperadoK = esperadoDe(k);
          if (noBanco !== esperadoK && raw !== noBanco) {
            encerrado = true;
            try { tx.abort(); } catch {}
            _persOutraAbaDetectada([k]);
            _persFalharJob(job, new Error('outra aba gravou dados'));
          }
        };
      });
    }
    job.valores.forEach((raw, k) => {
      if (raw === null) store.delete(k);
      else store.put(raw, k);
    });
    /* Meta derivada das chaves PRESENTES na propria transacao, apos as
       ops deste job: getAllKeys na mesma tx enxerga put/delete ja
       enfileirados. Nao afirma chave removida por outra aba, nao herda
       veneno de job posterior que falhar, nao perde chave nova da
       outra aba (esta no banco). */
    const gravarMeta = chaves => store.put(
      JSON.stringify({chaves: [...chaves].sort()}), PERSISTENCIA_META);
    if (typeof store.getAllKeys === 'function') {
      let reqChaves;
      try { reqChaves = store.getAllKeys(); } catch { reqChaves = null; }
      if (reqChaves) {
        reqChaves.onsuccess = () => {
          if (encerrado) return;
          try {
            const presentes = new Set((reqChaves.result || []).filter(ehChavePersistenciaIdb));
            [..._pers.pendentes]
              .filter(j => j.txCriada && j.seq < job.seq && !j.falhou)
              .sort((a, b) => a.seq - b.seq)
              .forEach(j => j.valores.forEach((raw, kk) => {
                if (raw === null) presentes.delete(kk); else presentes.add(kk);
              }));
            job.valores.forEach((raw, k) => {
              if (raw === null) presentes.delete(k); else presentes.add(k);
            });
            gravarMeta(presentes);
          } catch {}
        };
        reqChaves.onerror = () => {};
      }
    }
  } catch (e) {
    try { tx.abort(); } catch {}
    if (!encerrado) { encerrado = true; _persFalharJob(job, e); }
  }
}

function _persGravarMarcador(removidas){
  if (_pers.modo !== 'indexeddb') return;
  try {
    /* Uniao com o marcador atual menos as remocoes deste job: outra aba
       pode ter adicionado chave que esta nao conhece (LWW apagava). */
    const chaves = new Set(_pers.persistido.keys());
    try {
      const atual = JSON.parse(localStorage.getItem(PERSISTENCIA_MARCADOR) || 'null');
      if (atual && Array.isArray(atual.chaves)) {
        atual.chaves.filter(ehChavePersistenciaIdb).forEach(k => {
          if (!(removidas || []).includes(k)) chaves.add(k);
        });
      }
    } catch {}
    localStorage.setItem(PERSISTENCIA_MARCADOR, JSON.stringify({
      em: _pers.migradoEm || _pers.adotadoEm || Date.now(),
      chaves: [...chaves].sort()
    }));
  } catch {}
}

/* Confirmação de escrita (INV-2): espera os jobs e confere que o valor
   persistido de cada chave pedida (ou de todas) é o valor atual. */
async function persistenciaConfirmar(chaves){
  while (_pers.pendentes.size) {
    await Promise.all([..._pers.pendentes].map(j => j.promise));
  }
  if (_pers.modo === 'erro' && !_pers.recuperacaoEmCurso) return false;
  if (_pers.modo !== 'indexeddb' && _pers.modo !== 'erro') {
    const alvoLs = Array.isArray(chaves) && chaves.length ? chaves : [..._pers.falhas.keys()];
    return !alvoLs.some(k => _pers.falhas.has(k));
  }
  /* Falha de chave LS (pequena) tambem conta: confirmar() sem lista e
     confirmar([chaveLs]) nao devolvem true com escrita LS pendente. */
  if (Array.isArray(chaves) && chaves.length
      && chaves.some(k => !ehChavePersistenciaIdb(k) && _pers.falhas.has(k))) return false;
  if ((!Array.isArray(chaves) || !chaves.length)
      && [..._pers.falhas.keys()].some(k => !ehChavePersistenciaIdb(k))) return false;
  const alvo = Array.isArray(chaves) && chaves.length
    ? chaves.filter(ehChavePersistenciaIdb)
    : [...new Set([..._pers.cache.keys(), ..._pers.persistido.keys()])];
  return alvo.every(k =>
    (_pers.cache.has(k) ? _pers.cache.get(k) : null)
      === (_pers.persistido.has(k) ? _pers.persistido.get(k) : null)
    && !_pers.falhas.has(k));
}

/* Regrava o que falhou a partir do cache/pendentes. É o único caminho que
   limpa marca/aviso de quota: regravar com sucesso. */
async function persistenciaRegravarFalhas(chaves){
  const alvo = (Array.isArray(chaves) && chaves.length ? chaves : [..._pers.falhas.keys()])
    .filter(k => _pers.falhas.has(k));
  if (!alvo.length) return true;
  if ((_pers.modo === 'erro' && _pers.recuperacaoEscopo === 0) || _pers.outraAba) return false;
  const mapa = {};
  alvo.forEach(k => {
    if (ehChavePersistenciaIdb(k) && (_pers.modo === 'indexeddb' || _pers.modo === 'erro')) {
      mapa[k] = _pers.cache.has(k) ? _pers.cache.get(k) : null;
    } else if (_pers.pendentesLs.has(k)) {
      mapa[k] = _pers.pendentesLs.get(k);
    }
  });
  if (!Object.keys(mapa).length) return false;
  persistenciaGravarVariosRaw(mapa);
  const ok = await persistenciaConfirmar(Object.keys(mapa));
  return ok && !alvo.some(k => _pers.falhas.has(k));
}

function persistenciaInfo(){
  const chaves = [];
  let bytesIdb = 0, bytesLs = 0, bytesPendentes = 0;
  // Bytes do IDB = só o COMMITADO. O que está em voo/falhou vai à parte,
  // pra o Diagnóstico não somar não-persistido como se estivesse salvo.
  _pers.persistido.forEach((raw, k) => {
    const bytes = _persBytes(raw);
    bytesIdb += bytes;
    chaves.push({chave: k, bytes, onde: 'IndexedDB'});
  });
  _pers.copiasDivergentes.forEach(c => {
    bytesIdb += c.bytes;
    chaves.push({chave: c.chave, bytes: c.bytes, onde: 'IndexedDB (cópia divergente preservada)'});
  });
  const todasCache = new Set([..._pers.cache.keys(), ..._pers.persistido.keys()]);
  todasCache.forEach(k => {
    const atual = _pers.cache.has(k) ? _pers.cache.get(k) : null;
    const salvo = _pers.persistido.has(k) ? _pers.persistido.get(k) : null;
    if (atual !== salvo && atual !== null) bytesPendentes += _persBytes(atual);
  });
  if (_pers.modo === 'erro' && bytesIdb === 0 && _pers.cache.size) {
    _pers.cache.forEach((raw, k) => {
      const bytes = _persBytes(raw);
      bytesIdb += bytes;
      chaves.push({chave: k, bytes, onde: 'IndexedDB (parcial, modo erro)'});
    });
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const bytes = _persBytes(_persLsGet(k) || '');
      bytesLs += bytes;
      chaves.push({chave: k, bytes, onde: 'localStorage'});
    }
  } catch {}
  chaves.sort((a, b) => b.bytes - a.bytes);
  const avisos = [];
  if (_pers.erro) avisos.push(_pers.erro);
  if (_pers.outraAba) avisos.push(_pers.outraAba);
  _pers.divergencias.forEach(d => { if (!avisos.includes(d.msg)) avisos.push(d.msg); });
  _pers.falhas.forEach(f => { if (!avisos.includes(f.msg)) avisos.push(f.msg); });
  return {
    modo: _pers.modo,
    versao: PERSISTENCIA_VERSAO,
    bytes: bytesIdb + bytesLs,
    bytesIndexedDB: bytesIdb,
    bytesLocalStorage: bytesLs,
    bytesPendentes,
    migradoEm: _pers.migradoEm,
    adotadoEm: _pers.adotadoEm,
    persistente: _pers.persistente,
    erro: persistenciaErroAtual(),
    divergencias: _pers.divergencias.map(d => ({...d})),
    outraAba: _pers.outraAba,
    chavesFaltando: [..._pers.chavesFaltando],
    copiasDivergentes: _pers.copiasDivergentes.map(c => ({
      chave: c.chave,
      original: c.chave.slice(PERSISTENCIA_DIVERGENTE_PREFIXO.length,
        c.chave.lastIndexOf(':')),
      bytes: c.bytes
    })),
    falhas: [..._pers.falhas.keys()],
    falhasDetalhe: [..._pers.falhas.entries()].map(([chave, f]) => ({chave, causa: f.causa, msg: f.msg})),
    avisos,
    maioresChaves: chaves.slice(0, 8)
  };
}

/* ---------- outra aba ---------- */
function _persOutraAbaDetectada(chaves){
  if (_pers.modo === 'carregando') {
    /* Aviso durante o boot nao se descarta: a aba nasceria velha e
       sobrescreveria a edicao nova. Aplica ao fim do boot. */
    _pers.avisoBootPendente = chaves;
    return;
  }
  if (_pers.outraAba || (_pers.modo !== 'indexeddb' && _pers.modo !== 'localStorage')) return;
  const lista = Array.isArray(chaves) && chaves.length ? ` (${chaves.join(', ')})` : '';
  _pers.outraAba = `Outra aba do Hub gravou dados${lista}. Esta aba está desatualizada e foi bloqueada `
    + 'para não sobrescrever a edição nova. Recarregue esta aba antes de editar.';
  _persAtualizarAviso();
  _pers.hooksAviso.forEach(fn => { try { fn(_pers.outraAba); } catch {} });
}
function _persReceberSinalOutraAba(chaves){
  const lista = Array.isArray(chaves) ? chaves : [];
  if (lista.some(k => CHAVES_CONTEUDO_PERS.includes(k))) {
    _persOutraAbaDetectada(lista);
  } else if (lista.length) {
    /* So estado de sync: confere o banco; bloqueia so se divergiu. */
    persistenciaVerificarOutraAba().catch(() => {});
  }
}
function _persAvisarOutrasAbas(chaves){
  const conteudo = (chaves || []).filter(k =>
    CHAVES_CONTEUDO_PERS.includes(k) || CHAVES_SYNC_STATE_PERS.includes(k));
  if (!conteudo.length) return;
  const msg = {tipo: 'escrita', aba: _pers.abaId, chaves: conteudo, em: Date.now()};
  try { if (_pers.canal) _pers.canal.postMessage(msg); } catch {}
  const agora = Date.now();
  const temConteudo = conteudo.some(k => CHAVES_CONTEUDO_PERS.includes(k));
  /* Sinal de conteudo logo apos um so-sync-state nao pode ser engolido
     pelo throttle (sem BroadcastChannel a outra aba nao bloqueava). */
  if (agora - _pers.ultimoSinalEm > 250 || (temConteudo && !_pers.ultimoSinalConteudo)) {
    _pers.ultimoSinalEm = agora;
    _pers.ultimoSinalConteudo = temConteudo;
    try { localStorage.setItem(PERSISTENCIA_SINAL, JSON.stringify(msg)); } catch {}
  }
}
function _persInstalarOutraAba(){
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      _pers.canal = new BroadcastChannel('hub-persistencia-v1');
      _pers.canal.onmessage = ev => {
        const msg = ev && ev.data;
        if (msg && msg.tipo === 'escrita' && msg.aba !== _pers.abaId) {
          _persReceberSinalOutraAba(msg.chaves);
        }
      };
    }
  } catch {}
  try {
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('storage', ev => {
        if (!ev) return;
        if (ev.key === PERSISTENCIA_SINAL && ev.newValue) {
          try {
            const msg = JSON.parse(ev.newValue);
            if (msg && msg.aba !== _pers.abaId) _persReceberSinalOutraAba(msg.chaves);
          } catch {}
        } else if (ev.key === null) {
          _persOutraAbaDetectada(['localStorage limpo por outra aba']);
        } else if (ev.key === PERSISTENCIA_MARCADOR && ev.newValue === null) {
          _persOutraAbaDetectada(['marcador de migração removido']);
        } else if (ev.key && ehChavePersistenciaIdb(ev.key) && ev.newValue === null && ev.oldValue !== null) {
          _persOutraAbaDetectada([ev.key + ' removida']);
        } else if (ev.key && ehChavePersistenciaIdb(ev.key) && ev.newValue !== null
            && ev.newValue !== ev.oldValue
            && ev.newValue !== (_pers.cache.has(ev.key) ? _pers.cache.get(ev.key) : null)) {
          // Aba pré-migração (código antigo) escreveu a chave grande no LS.
          _persOutraAbaDetectada([ev.key]);
        }
      });
      window.addEventListener('focus', () => { persistenciaVerificarOutraAba().catch(() => {}); });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') persistenciaConfirmar().catch(() => {});
        else persistenciaVerificarOutraAba().catch(() => {});
      });
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pagehide', () => {
        /* Forca a criacao da transacao dos jobs que ainda nao tem (janela
           de reabertura): tx criada commita mesmo com a pagina fechando.
           Job aposDados continua esperando o dado (carimbo sem dado nao). */
        [..._pers.pendentes].forEach(j => { if (!j.txCriada && !j.aposDados) _persCriarTransacao(j); });
        persistenciaConfirmar().catch(() => {});
      });
    }
  } catch {}
}
/* Conferência ao focar: pega até aba de código antigo, que não avisa.
   Com job próprio em voo, pula (o banco pode estar à frente do nosso
   registro de commitado por um instante). */
async function persistenciaVerificarOutraAba(){
  if (_pers.modo !== 'indexeddb' || _pers.outraAba || !_pers.db) return false;
  if (_pers.pendentes.size) {
    /* Nao pula pra sempre: re-verifica quando os jobs drenarem. */
    Promise.all([..._pers.pendentes].map(j => j.promise))
      .then(() => persistenciaVerificarOutraAba()).catch(() => {});
    return false;
  }
  const existentes = await _persIdbLerTudo();
  const divergentes = [];
  [...CHAVES_CONTEUDO_PERS, ...CHAVES_SYNC_STATE_PERS].forEach(k => {
    const noBanco = typeof existentes.get(k) === 'string' ? existentes.get(k) : null;
    const nosso = _pers.persistido.has(k) ? _pers.persistido.get(k) : null;
    if (noBanco !== nosso) divergentes.push(k);
  });
  if (divergentes.length) { _persOutraAbaDetectada(divergentes); return true; }
  return false;
}

/* ---------- IndexedDB (superfície mínima, testável com fake) ---------- */
function _persIdbAbrir(){
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(PERSISTENCIA_DB, PERSISTENCIA_DB_VERSAO); } catch (e) { reject(e); return; }
    let encerrado = false;
    const cfg = _persTimeoutCfg();
    const timer = setTimeout(() => {
      if (encerrado) return;
      encerrado = true;
      const e = new Error('IndexedDB demorou pra abrir (timeout)');
      e.name = 'TimeoutError';
      reject(e);
    }, cfg || 4000);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PERSISTENCIA_STORE)) db.createObjectStore(PERSISTENCIA_STORE);
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      if (encerrado) { try { req.result.close(); } catch {} return; }
      encerrado = true;
      resolve(req.result);
    };
    req.onerror = () => {
      clearTimeout(timer);
      if (!encerrado) { encerrado = true; reject(req.error || new Error('IndexedDB: erro ao abrir')); }
    };
    req.onblocked = () => {
      clearTimeout(timer);
      if (!encerrado) { encerrado = true; reject(new Error('IndexedDB bloqueado por outra aba')); }
    };
  });
}
function _persInstalarDb(db){
  _pers.db = db;
  try {
    db.onversionchange = () => {
      // Outra aba/versão quer o banco: fecha e REABRE, em vez de deixar
      // toda escrita seguinte falhar como "armazenamento cheio".
      _pers.fechandoProposital = true;
      try { db.close(); } catch {}
      if (_pers.db === db) _pers.db = null;
      _pers.fechandoProposital = false;
      if (_pers.modo === 'indexeddb') _persGarantirDb().catch(() => {});
    };
  } catch {}
  try {
    db.onclose = () => {
      if (_pers.fechandoProposital) return;
      if (_pers.db === db) _pers.db = null;
      if (_pers.modo === 'indexeddb') _persGarantirDb().catch(() => {});
    };
  } catch {}
}
async function _persVerificarReabertura(){
  /* Banco apagado com a aba aberta: reabre vazio e a proxima escrita
     gravaria meta afirmando todas as chaves (boot seguinte em erro
     parcial). Confere meta/chaves contra o persistido: so faltando
     (subconjunto) = regrava o cache inteiro; valor diferente ou chave
     de conteudo nova = outra aba/versao escreveu, bloqueia. */
  if (_pers.modo !== 'indexeddb' || !_pers.db) return true;
  let existentes;
  try { existentes = await _persIdbLerTudo(); } catch { return true; }
  const divergentes = [];
  let faltando = 0;
  _pers.persistido.forEach((raw, k) => {
    const noBanco = typeof existentes.get(k) === 'string' ? existentes.get(k) : null;
    if (noBanco === null) faltando++;
    else if (noBanco !== raw) divergentes.push(k);
  });
  existentes.forEach((v, k) => {
    if (ehChavePersistenciaIdb(k) && !_pers.persistido.has(k)
        && (CHAVES_CONTEUDO_PERS.includes(k) || CHAVES_SYNC_STATE_PERS.includes(k))
        && typeof v === 'string' && v !== '') divergentes.push(k);
  });
  if (divergentes.length) {
    _persOutraAbaDetectada([...new Set(divergentes)]);
    return false;
  }
  if (faltando) {
    /* Regrava SO as faltantes (nunca o cache inteiro por cima de edicao
       da outra aba na janela) e a meta e a uniao do que esta no banco
       com o cache, nao uma afirmacao stale. */
    const gravar = new Map();
    _pers.persistido.forEach((raw, k) => {
      const noBanco = typeof existentes.get(k) === 'string' ? existentes.get(k) : null;
      if (noBanco === null && raw !== '') gravar.set(k, raw);
    });
    const chavesMeta = new Set([...existentes.keys()].filter(ehChavePersistenciaIdb));
    gravar.forEach((raw, k) => chavesMeta.add(k));
    gravar.set(PERSISTENCIA_META,
      JSON.stringify({chaves: [...chavesMeta].sort()}));
    try {
      await _persIdbGravarVarios(gravar);
      gravar.forEach((raw, k) => {
        if (ehChavePersistenciaIdb(k)) { _pers.persistido.set(k, raw); _persLimparFalha(k); }
      });
      _persGravarMarcador();
      _persRegistrarDivergencia('banco-recriado-reabertura', null,
        'O banco local tinha sumido com a aba aberta e as chaves faltantes foram regravadas a partir da memória desta aba.');
    } catch {
      _pers.erro = 'O banco local sumiu com a aba aberta e não consegui regravá-lo. '
        + 'Não vou sincronizar por cima da nuvem; recarregue a página.';
      _pers.modo = 'erro';
      _persAtualizarAviso();
      return false;
    }
  }
  return true;
}
function _persGarantirDb(){
  if (_pers.db) return Promise.resolve(true);
  if (_pers.reabrindo) return _pers.reabrindo;
  _pers.reabrindo = (async () => {
    try {
      const db = await _persIdbAbrir();
      _persInstalarDb(db);
      await _persVerificarReabertura();
      return true;
    } catch (e) {
      /* Reabertura recusada (versao mais nova abriu o banco ou outra aba
         segurando: VersionError/onblocked): esta aba esta velha —
         bloqueia visivel (persistenciaBloqueiaSync) em vez de falhar
         escrita a escrita. */
      if (_pers.modo === 'indexeddb' && e && (e.name === 'VersionError'
          || /version|bloquead|blocked/i.test(e.message || ''))) {
        _pers.outraAba = 'Uma versão mais nova do Hub abriu o banco local em outra aba. '
          + 'Esta aba foi bloqueada para não sobrescrever dados novos. Recarregue esta aba.';
        _persAtualizarAviso();
        _pers.hooksAviso.forEach(fn => { try { fn(_pers.outraAba); } catch {} });
      }
      return false;
    } finally {
      _pers.reabrindo = null;
    }
  })();
  return _pers.reabrindo;
}

function _persIdbTransacao(modo, fn){
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = _pers.db.transaction(PERSISTENCIA_STORE, modo); } catch (e) { reject(e); return; }
    let resultado;
    tx.oncomplete = () => resolve(resultado);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB: erro na transação'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB: transação abortada'));
    try { resultado = fn(tx.objectStore(PERSISTENCIA_STORE)); } catch (e) {
      try { tx.abort(); } catch {}
      reject(e);
    }
  });
}
function _persIdbLerTudo(){
  return _persIdbTransacao('readonly', store => {
    const mapa = new Map();
    const reqChaves = store.getAllKeys();
    const reqValores = store.getAll();
    let chaves = null, valores = null;
    const montar = () => {
      if (chaves && valores) chaves.forEach((k, i) => mapa.set(k, valores[i]));
    };
    reqChaves.onsuccess = () => { chaves = reqChaves.result; montar(); };
    reqValores.onsuccess = () => { valores = reqValores.result; montar(); };
    return mapa;
  });
}
function _persIdbGravarVarios(mapa){
  return _persIdbTransacao('readwrite', store => {
    mapa.forEach((raw, k) => {
      if (raw === null) store.delete(k);
      else store.put(raw, k);
    });
  });
}

/* Reler o LS imediatamente antes de limpar: edicao da aba antiga
   durante o boot nao pode ser apagada sem copia divergente. */
async function _persLimparLsConferindo(snapshot){
  const divergentes = new Map();
  CHAVES_PERSISTENCIA_IDB.forEach(k => {
    const atual = _persLsGet(k);
    const antes = snapshot && snapshot.has(k) ? snapshot.get(k) : null;
    if (atual !== null && atual !== '' && atual !== antes
        && atual !== (_pers.cache.has(k) ? _pers.cache.get(k) : null)) {
      divergentes.set(_persChaveDivergente(k), atual);
      _persRegistrarDivergencia('copia-divergente', k,
        `Havia uma cópia diferente de ${k} no localStorage (aba antiga editou durante a abertura?). `
        + 'A cópia foi preservada dentro do banco; a edição da aba antiga NÃO entrou nos dados atuais e dá pra restaurar no Diagnóstico.');
    }
  });
  if (divergentes.size && _pers.db) {
    try {
      await _persIdbGravarVarios(divergentes);
      divergentes.forEach((v, k) => _pers.copiasDivergentes.push({chave: k, bytes: _persBytes(v)}));
    } catch {
      /* Preservar falhou: NAO apaga o LS — a copia divergente continua
         la pro proximo boot tentar de novo. */
      return;
    }
    /* Aba antiga pode ter editado de novo durante o await: reler. */
    let novaDivergencia = false;
    CHAVES_PERSISTENCIA_IDB.forEach(k => {
      const atual = _persLsGet(k);
      const antes = snapshot && snapshot.has(k) ? snapshot.get(k) : null;
      if (atual !== null && atual !== '' && atual !== antes
          && atual !== (_pers.cache.has(k) ? _pers.cache.get(k) : null)
          && atual !== divergentes.get(_persChaveDivergente(k))) novaDivergencia = true;
    });
    if (novaDivergencia) return;
  }
  _persLimparLocalStorageGrandes();
}
async function _persBancoExiste(){
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB.databases) {
      const lista = await indexedDB.databases();
      return (lista || []).some(d => d && d.name === PERSISTENCIA_DB);
    }
  } catch {}
  return null; // nao da pra provar
}
function _persLimparLocalStorageGrandes(exceto){
  CHAVES_PERSISTENCIA_IDB.forEach(k => {
    if (exceto && exceto.has(k)) return;
    try { localStorage.removeItem(k); } catch {}
  });
}
function _persDormir(ms){ return new Promise(r => setTimeout(r, ms)); }
function _persPedirPersistencia(){
  try {
    const st = typeof navigator !== 'undefined' ? navigator.storage : null;
    if (!st) return;
    const aplicar = v => { _pers.persistente = !!v; };
    if (st.persisted) {
      st.persisted().then(ja => {
        if (ja) aplicar(true);
        else if (st.persist) st.persist().then(aplicar).catch(() => {});
        else aplicar(false);
      }).catch(() => { if (st.persist) st.persist().then(aplicar).catch(() => {}); });
    } else if (st.persist) {
      st.persist().then(aplicar).catch(() => {});
    }
  } catch {}
}
function _persChaveDivergente(k){
  return PERSISTENCIA_DIVERGENTE_PREFIXO + k + ':' + Date.now().toString(36)
    + (Math.random().toString(36).slice(2, 6) + '0000').slice(0, 4);
}

/* Restaura copia divergente (edicao da aba pre-migracao) por cima da
   chave atual e apaga a copia. Quem chama recarrega a pagina depois:
   os globais em memoria estao velhos. */
async function persistenciaRestaurarDivergente(chaveDivergente){
  if (typeof chaveDivergente !== 'string'
      || !chaveDivergente.startsWith(PERSISTENCIA_DIVERGENTE_PREFIXO)) return false;
  const original = chaveDivergente.slice(PERSISTENCIA_DIVERGENTE_PREFIXO.length,
    chaveDivergente.lastIndexOf(':'));
  if (!ehChavePersistenciaIdb(original) || !_pers.db) return false;
  const existentes = await _persIdbLerTudo();
  const raw = existentes.get(chaveDivergente);
  if (typeof raw !== 'string') return false;
  if (!persistenciaGravarVariosRaw({[original]: raw})) return false;
  if (!(await persistenciaConfirmar([original]))) return false;
  await _persIdbGravarVarios(new Map([[chaveDivergente, null]]));
  _pers.copiasDivergentes = _pers.copiasDivergentes.filter(c => c.chave !== chaveDivergente);
  _persRegistrarDivergencia('copia-restaurada', original,
    `A cópia divergente de ${original} foi restaurada por cima dos dados atuais. Recarregue a página.`);
  return true;
}
/* Poda: no maximo 20 copias divergentes (mais antigas saem). */
function _persPodarCopiasDivergentes(gravar){
  if (_pers.copiasDivergentes.length <= 20) return;
  const tsDe = chave => {
    const seg = chave.slice(chave.lastIndexOf(':') + 1);
    return seg.length > 4 ? (parseInt(seg.slice(0, -4), 36) || 0) : 0;
  };
  const ordenadas = [..._pers.copiasDivergentes].sort((a, b) => tsDe(a.chave) - tsDe(b.chave));
  const remover = ordenadas.slice(0, _pers.copiasDivergentes.length - 20);
  remover.forEach(c => gravar.set(c.chave, null));
  const removerSet = new Set(remover.map(c => c.chave));
  _pers.copiasDivergentes = _pers.copiasDivergentes.filter(c => !removerSet.has(c.chave));
  _persRegistrarDivergencia('copias-divergentes-podadas', null,
    remover.length + ' cópia(s) divergente(s) antiga(s) foram podadas (teto de 20 cópias preservadas).');
}
async function _persPosBootOutraAba(){
  if (_pers.avisoBootPendente) {
    const aviso = _pers.avisoBootPendente;
    _pers.avisoBootPendente = null;
    _persOutraAbaDetectada(aviso);
  } else {
    await persistenciaVerificarOutraAba().catch(() => {});
  }
}

async function _persIniciar(){
  const marcadorRaw = _persLsGet(PERSISTENCIA_MARCADOR);
  const jaMigrado = !!marcadorRaw;
  let marcador = null;
  try { marcador = marcadorRaw ? JSON.parse(marcadorRaw) : null; } catch {}
  const lsGrandes = new Map();
  CHAVES_PERSISTENCIA_IDB.forEach(k => {
    const v = _persLsGet(k);
    /* '' no LS e ausente/corrompido, nunca dado: migrar '' quebrava o
       boot seguinte como corrupcao. */
    if (v !== null && v !== '') lsGrandes.set(k, v);
  });
  if (typeof indexedDB === 'undefined' || !indexedDB) {
    _pers.modo = jaMigrado ? 'erro' : 'localStorage';
    if (jaMigrado) {
      _pers.erro = 'IndexedDB indisponível neste navegador, mas os dados já tinham migrado pra ele. '
        + 'Não vou abrir vazio nem sincronizar por cima da nuvem.';
    }
    await _persPosBootOutraAba();
    _persAtualizarAviso();
    return persistenciaInfo();
  }
  let db = null, ultimoErro = null;
  const tentativas = jaMigrado ? 3 : 1;
  for (let i = 0; i < tentativas && !db; i++) {
    if (_pers.cancelado) return persistenciaInfo();
    try { db = await _persIdbAbrir(); } catch (e) {
      ultimoErro = e;
      if (i + 1 < tentativas && !_pers.cancelado) await _persDormir(400 * (i + 1));
    }
  }
  if (_pers.cancelado) {
    if (db) { try { db.close(); } catch {} }
    return persistenciaInfo();
  }
  if (!db) {
    /* Sem marcador, falha/timeout de open so cai pro LS se o banco
       comprovadamente nao existe: LS limpo + banco cheio segurado por
       aba antiga abria vazio com sync livre. */
    let bancoExiste = jaMigrado ? true : await _persBancoExiste();
    if (!jaMigrado && bancoExiste === null && ultimoErro
        && (ultimoErro.name === 'VersionError'
          || /version|bloquead|blocked|timeout|demorou/i.test(ultimoErro.message || ''))) {
      bancoExiste = true; // erro compativel com banco existente/segurado
    }
    /* LS ainda guarda os dados grandes (pre-migracao): fallback integro.
       Perigo e LS vazio/limpo com banco cheio inacessivel. */
    let lsTemDados = false;
    try {
      const substancial = k => {
        const v = localStorage.getItem(k);
        return typeof v === 'string' && v.length > 10 && v !== '[]' && v !== '{}';
      };
      lsTemDados = substancial('hub-midias-novos-v1')
        || substancial('hub-midias-edicoes-v1');
    } catch {}
    const modoErro = jaMigrado || (bancoExiste === true && !lsTemDados);
    _pers.modo = modoErro ? 'erro' : 'localStorage';
    _pers.erro = modoErro
      ? `Não consegui abrir o IndexedDB onde os dados moram (${(ultimoErro && ultimoErro.message) || 'erro'}). `
        + 'Não vou abrir vazio nem sincronizar por cima da nuvem; recarregue a página.'
      : null;
    await _persPosBootOutraAba();
    _persAtualizarAviso();
    return persistenciaInfo();
  }
  _persInstalarDb(db);
  let idbTinhaDados = false;
  try {
    const existentes = await _persIdbLerTudo();
    if (_pers.cancelado) return persistenciaInfo();
    const idbGrandes = new Map();
    const invalidas = [];
    CHAVES_PERSISTENCIA_IDB.forEach(k => {
      const v = existentes.get(k);
      /* ''/nao-string em chave existente e corrupcao (put '' nunca e
         legitimo), nao dado. */
      if (typeof v === 'string' && v !== '') idbGrandes.set(k, v);
      else if (existentes.has(k)) invalidas.push(k);
    });
    existentes.forEach((v, k) => {
      if (typeof k === 'string' && k.startsWith(PERSISTENCIA_DIVERGENTE_PREFIXO) && typeof v === 'string') {
        _pers.copiasDivergentes.push({chave: k, bytes: _persBytes(v)});
      }
    });
    let metaChaves = null;
    let metaAbortada = false;
    try {
      const meta = JSON.parse(existentes.get(PERSISTENCIA_META) || 'null');
      if (meta && Array.isArray(meta.chaves)) metaChaves = meta.chaves.filter(ehChavePersistenciaIdb);
      metaAbortada = !!(meta && meta.abortada);
    } catch {}
    /* Sem marcador a conferencia da meta TAMBEM roda: banco parcial nao
       e adotado em silencio e banco so-meta nao migra vazio apagando a
       evidencia. */
    if (!jaMigrado && metaChaves) {
      const faltandoMeta = [...new Set([
        ...metaChaves.filter(k => !idbGrandes.has(k)),
        ...invalidas
      ])].filter(k => !lsGrandes.has(k));
      if (faltandoMeta.length) {
        idbGrandes.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
        lsGrandes.forEach((v, k) => { if (!_pers.cache.has(k)) _pers.cache.set(k, v); });
        _pers.chavesFaltando = faltandoMeta;
        _pers.modo = 'erro';
        _pers.erro = `Dados locais sumiram do IndexedDB (faltando: ${faltandoMeta.join(', ')}): `
          + 'o banco está parcial. Não vou adotar o parcial em silêncio nem sincronizar por cima da nuvem. '
          + 'Entrar na conta (nuvem) ou importar um backup repovoa o banco; se não resolver, recarregue a página.';
        _persRegistrarDivergencia('banco-parcial-sem-marcador', faltandoMeta[0], _pers.erro);
        _persAtualizarAviso();
        return persistenciaInfo();
      }
    }
    const marcadorChaves = marcador && Array.isArray(marcador.chaves)
      ? marcador.chaves.filter(ehChavePersistenciaIdb) : null;

    if (jaMigrado) {
      _pers.migradoEm = (marcador && marcador.em) || null;
      /* Prova de completude = lista NAO vazia de chaves esperadas.
         Marcador chaves:[] (ou ilegivel) e meta vazia/ilegivel/ausente
         nao provam nada: banco vazio pode ser biblioteca apagada e
         banco parcial pode ter perdido chave — nenhum dos dois abre
         normal em silencio. Uma lista integra manda sozinha e a
         outra e reescrita com aviso (nada some/reescreve calado). */
      const provaMarcador = marcadorChaves && marcadorChaves.length ? marcadorChaves : null;
      const provaMeta = metaChaves && metaChaves.length ? metaChaves : null;
      const esperadas = (provaMeta || provaMarcador)
        ? [...new Set([...(provaMeta || []), ...(provaMarcador || [])])] : null;
      const avisosProva = [];
      if (!provaMarcador && provaMeta) {
        avisosProva.push(['marcador-ilegivel', null, marcadorChaves
          ? 'O marcador de migração não listava chave nenhuma; valeu a lista de chaves da meta do banco.'
          : 'O marcador de migração está ilegível; valeu a lista de chaves da meta do banco.']);
      }
      if (!provaMeta && provaMarcador) {
        avisosProva.push(['meta-ilegivel', null, metaChaves
          ? 'A meta do banco não listava chave nenhuma; valeu a lista de chaves do marcador.'
          : (existentes.has(PERSISTENCIA_META)
            ? 'A meta do banco está ilegível; valeu a lista de chaves do marcador.'
            : 'A meta do banco sumiu; valeu a lista de chaves do marcador.')]);
      }
      if (!esperadas) {
        /* Sem prova nenhuma: o que restou (banco + copia do LS) fica
           visivel, mas modo 'erro' com sync bloqueado ate nuvem ou
           backup repovoar as chaves de dado ausentes — ou revalidar
           'novos' quando o dado esta todo presente e so pode faltar
           estado de sync/registro que nenhuma lista comprova. Nada e
           tocado (nem LS, nem banco) pra nao destruir recuperacao. */
        idbGrandes.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
        lsGrandes.forEach((v, k) => { if (!_pers.cache.has(k)) _pers.cache.set(k, v); });
        const faltandoDado = CHAVES_DADO_SYNC_PERS.filter(k => !idbGrandes.has(k));
        _pers.chavesFaltando = faltandoDado.length ? faltandoDado : ['hub-midias-novos-v1'];
        _pers.modo = 'erro';
        _pers.erro = (!idbGrandes.size
          ? 'O marcador de migração existe, mas nem ele nem a meta do banco listam as chaves esperadas '
            + '(marcador vazio ou ilegível) e o IndexedDB está vazio: não dá pra saber se a biblioteca '
            + 'era vazia ou se o banco foi apagado. '
          : 'O marcador de migração e a meta do banco estão vazios ou ilegíveis e o IndexedDB pode estar '
            + `parcial (restaram ${idbGrandes.size} chave(s)): não vou adotar o parcial em silêncio. `)
          + 'Não vou abrir nem sincronizar por cima da nuvem. Entrar na conta (nuvem) ou importar um '
          + 'backup repovoa/revalida o banco; se não resolver, recarregue a página.';
        _persRegistrarDivergencia('sem-prova-completude', _pers.chavesFaltando[0], _pers.erro);
        _persAtualizarAviso();
        return persistenciaInfo();
      }
      const faltando = [...new Set([
        ...(esperadas || []).filter(k => !idbGrandes.has(k)),
        ...invalidas.filter(k => (esperadas || []).includes(k))
      ])];
      const irrecuperaveis = faltando.filter(k => !lsGrandes.has(k));
      if (irrecuperaveis.length) {
        // Banco apagado/evictado/parcial: o que restou aparece, o resto é
        // erro visível e o sync fica bloqueado. Nada é tocado (nem LS,
        // nem banco) pra não destruir fonte de recuperação.
        idbGrandes.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
        faltando.filter(k => lsGrandes.has(k)).forEach(k => _pers.cache.set(k, lsGrandes.get(k)));
        _pers.chavesFaltando = irrecuperaveis;
        _pers.modo = 'erro';
        _pers.erro = `Dados locais sumiram do IndexedDB (faltando: ${irrecuperaveis.join(', ')}): `
          + 'o banco foi apagado ou limpo pelo navegador. Não vou abrir vazio em silêncio nem '
          + 'sincronizar o vazio por cima da nuvem. Entrar na conta (nuvem) ou importar um backup repovoa o banco; '
          + 'se não resolver, recarregue a página.';
        _persRegistrarDivergencia('banco-parcial', irrecuperaveis[0], _pers.erro);
        avisosProva.forEach(([tipo, k, msg]) => _persRegistrarDivergencia(tipo, k, msg));
        _persAtualizarAviso();
        return persistenciaInfo();
      }
      // Recupera faltantes do LS e preserva cópias divergentes do LS
      // (aba pré-migração editou depois): IDB manda, nada some em silêncio.
      const gravar = new Map();
      invalidas.forEach(k => { if (!lsGrandes.has(k)) gravar.set(k, null); });
      const divergenciasBoot = [...avisosProva];
      faltando.forEach(k => {
        gravar.set(k, lsGrandes.get(k));
        divergenciasBoot.push(['recuperada-localstorage', k,
          `A chave ${k} tinha sumido do IndexedDB e foi recuperada da cópia do localStorage.`]);
      });
      lsGrandes.forEach((v, k) => {
        if (faltando.includes(k)) return;
        if (!idbGrandes.has(k) && (esperadas || []).includes(k)) {
          gravar.set(k, v);
          divergenciasBoot.push(['recuperada-localstorage', k,
            `A chave ${k} só existia no localStorage e foi recuperada pro IndexedDB.`]);
        } else if (!idbGrandes.has(k)) {
          /* Chave apagada do IDB nao ressuscita pela copia velha do LS:
             preserva como copia divergente restauravel. */
          gravar.set(_persChaveDivergente(k), v);
          divergenciasBoot.push(['copia-divergente', k,
            `Havia uma cópia de ${k} só no localStorage, mas ela não existe mais no IndexedDB (foi apagada?). `
            + 'Não ressuscitei a chave; a cópia foi preservada dentro do banco e dá pra restaurar no Diagnóstico.']);
        } else if (idbGrandes.get(k) !== v) {
          const copia = _persChaveDivergente(k);
          gravar.set(copia, v);
          divergenciasBoot.push(['copia-divergente', k,
            `Havia uma cópia diferente de ${k} no localStorage (aba antiga editou depois da migração?). `
            + 'O IndexedDB mandou e a cópia foi preservada dentro do banco. A edição da aba antiga NÃO entrou nos dados atuais; dá pra restaurar no Diagnóstico.']);
        }
      });
      idbGrandes.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
      faltando.forEach(k => _pers.cache.set(k, lsGrandes.get(k)));
      gravar.forEach((v, k) => {
        if (ehChavePersistenciaIdb(k)) _pers.cache.set(k, v);
      });
      _persPodarCopiasDivergentes(gravar);
      gravar.set(PERSISTENCIA_META, JSON.stringify({chaves: [..._pers.cache.keys()].sort()}));
      await _persIdbGravarVarios(gravar);
      if (_pers.cancelado) return persistenciaInfo();
      gravar.forEach((v, k) => {
        if (ehChavePersistenciaIdb(k)) _pers.persistido.set(k, v);
        else if (v !== null && k.startsWith(PERSISTENCIA_DIVERGENTE_PREFIXO)) {
          _pers.copiasDivergentes.push({chave: k, bytes: _persBytes(v)});
        }
      });
      _pers.modo = 'indexeddb';
      divergenciasBoot.forEach(([tipo, k, msg]) => _persRegistrarDivergencia(tipo, k, msg));
      await _persLimparLsConferindo(lsGrandes);
      _persGravarMarcador();
      _persPedirPersistencia();
      await _persPosBootOutraAba();
      _persAtualizarAviso();
      return persistenciaInfo();
    }

    if (idbGrandes.size) {
      idbTinhaDados = true;
      // Sem marcador mas banco cheio: localStorage foi limpo (ou a
      // migração morreu antes do marcador). Adota o banco — nunca migra
      // o vazio/parcial do LS por cima dos dados reais.
      const gravar = new Map();
      const divergenciasBoot = [[
        'marcador-sumiu', null,
        'O marcador de migração sumiu do localStorage, mas o IndexedDB estava cheio: adotei o banco '
        + 'como ele estava, sem sobrescrever nada.']];
      lsGrandes.forEach((v, k) => {
        if (!idbGrandes.has(k)) {
          gravar.set(k, v);
        } else if (idbGrandes.get(k) !== v && metaAbortada) {
          /* Migracao abortada por timeout: o snapshot orfao no banco NAO
             vence a edicao da sessao que seguiu no localStorage. */
          gravar.set(k, v);
          divergenciasBoot.push(['migracao-abortada-ls-vence', k,
            `A migração anterior foi abortada por demora e ${k} foi editado depois no localStorage: `
            + 'a edição mais nova mandou.']);
        } else if (idbGrandes.get(k) !== v) {
          gravar.set(_persChaveDivergente(k), v);
          divergenciasBoot.push(['copia-divergente', k,
            `Havia uma cópia diferente de ${k} no localStorage. O IndexedDB mandou e a cópia foi `
            + 'preservada dentro do banco. A edição da aba antiga NÃO entrou nos dados atuais; dá pra restaurar no Diagnóstico.']);
        }
      });
      idbGrandes.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
      const lsSemSinalSessao = !lsGrandes.size && (() => {
        try { return localStorage.length === 0; } catch { return false; }
      })();
      if (metaAbortada && lsSemSinalSessao) {
        /* LS totalmente vazio depois de migracao abortada e
           indistinguivel de LS limpo/evictado: o snapshot e a unica
           copia local, nao honra delecao em massa. Adota o snapshot. */
        divergenciasBoot.push(['migracao-abortada-ls-vazio', null,
          'O localStorage estava totalmente vazio e havia um snapshot de migração abortada no banco: '
          + 'adotei o snapshot em vez de apagar a única cópia local.']);
      } else if (metaAbortada) {
        /* Snapshot de migracao abortada: chave que sumiu do LS na sessao
           foi apagada de proposito — nao ressuscita pela adocao. */
        (metaChaves || []).forEach(k => {
          if (!lsGrandes.has(k) && idbGrandes.has(k)) {
            gravar.set(k, null);
            _pers.cache.delete(k);
            _pers.persistido.delete(k);
            divergenciasBoot.push(['migracao-abortada-apagada-ls', k,
              `A chave ${k} tinha sido apagada no localStorage depois da migração abortada: não ressuscitei o snapshot.`]);
          }
        });
      }
      gravar.forEach((v, k) => { if (ehChavePersistenciaIdb(k) && v !== null) _pers.cache.set(k, v); });
      _persPodarCopiasDivergentes(gravar);
      /* Meta da adocao nasce abortada e so normaliza apos verificar sem
         cancelamento: timeout no meio nao deixa snapshot velho vencer
         a edicao da sessao que seguiu no localStorage. */
      gravar.set(PERSISTENCIA_META, JSON.stringify({chaves: [..._pers.cache.keys()].sort(), abortada: true}));
      if (_pers.cancelado) return persistenciaInfo();
      await _persIdbGravarVarios(gravar);
      if (_pers.cancelado) return persistenciaInfo();
      await _persIdbGravarVarios(new Map([[PERSISTENCIA_META,
        JSON.stringify({chaves: [..._pers.cache.keys()].sort()})]]));
      if (_pers.cancelado) return persistenciaInfo();
      gravar.forEach((v, k) => {
        if (ehChavePersistenciaIdb(k) && v !== null) _pers.persistido.set(k, v);
        else if (v !== null && k.startsWith(PERSISTENCIA_DIVERGENTE_PREFIXO)) {
          _pers.copiasDivergentes.push({chave: k, bytes: _persBytes(v)});
        }
      });
      _pers.adotadoEm = Date.now();
      _pers.migradoEm = _pers.adotadoEm;
      _pers.modo = 'indexeddb';
      divergenciasBoot.forEach(([tipo, k, msg]) => _persRegistrarDivergencia(tipo, k, msg));
      await _persLimparLsConferindo(lsGrandes);
      _persGravarMarcador();
      _persPedirPersistencia();
      await _persPosBootOutraAba();
      _persAtualizarAviso();
      return persistenciaInfo();
    }

    // Migração normal (banco vazio, localStorage manda).
    const doLocal = lsGrandes;
    if (_pers.cancelado) throw new Error('migração cancelada por demora; segue no localStorage');
    const gravar = new Map(doLocal);
    /* Meta nasce 'abortada': se o timeout cancelar e a sessao seguir no
       localStorage editando, o snapshot orfao nao vence a edicao nova
       no proximo boot. So vira meta normal apos verificar. */
    gravar.set(PERSISTENCIA_META, JSON.stringify({chaves: [...doLocal.keys()].sort(), abortada: true}));
    const limparSnapshotOrfao = async () => {
      if (_persLsGet(PERSISTENCIA_MARCADOR)) return;
      /* So limpa se, na MESMA transacao, a meta continuar abortada e
         todos os valores forem iguais ao snapshot: outra aba migrando
         (valores/meta diferentes) nao perde a migracao dela. */
      try {
        await _persIdbTransacao('readwrite', store => {
          if (typeof store.get !== 'function') return;
          const chavesSnap = [...gravar.keys()].filter(k => k !== PERSISTENCIA_META);
          const resultados = new Map();
          let restantes = chavesSnap.length + 1;
          const decidir = () => {
            if (--restantes > 0) return;
            let meta = null;
            try { meta = JSON.parse(resultados.get(PERSISTENCIA_META) || 'null'); } catch {}
            if (!meta || !meta.abortada) return;
            const iguais = chavesSnap.every(k => {
              const atual = resultados.get(k);
              return atual === undefined || atual === gravar.get(k);
            });
            if (!iguais) return;
            chavesSnap.forEach(k => { if (resultados.get(k) !== undefined) store.delete(k); });
            store.delete(PERSISTENCIA_META);
          };
          const ler = k => {
            let req;
            try { req = store.get(k); } catch { resultados.set(k, undefined); decidir(); return; }
            if (!req) { resultados.set(k, undefined); decidir(); return; }
            req.onsuccess = () => { resultados.set(k, req.result); decidir(); };
            req.onerror = () => { resultados.set(k, '__erro__'); decidir(); };
          };
          ler(PERSISTENCIA_META);
          chavesSnap.forEach(ler);
        });
      } catch {}
    };
    try {
      await _persIdbGravarVarios(gravar);
      if (_pers.cancelado) { await limparSnapshotOrfao(); throw new Error('migração cancelada por demora; segue no localStorage'); }
      const relido = await _persIdbLerTudo();
      for (const [k, v] of doLocal) {
        if (relido.get(k) !== v) throw new Error('verificação da migração falhou em ' + k);
      }
      if (_pers.cancelado) { await limparSnapshotOrfao(); throw new Error('migração cancelada por demora; segue no localStorage'); }
      await _persIdbGravarVarios(new Map([[PERSISTENCIA_META,
        JSON.stringify({chaves: [...doLocal.keys()].sort()})]]));
      if (_pers.cancelado) { await limparSnapshotOrfao(); throw new Error('migração cancelada por demora; segue no localStorage'); }
    } catch (e) {
      if (_pers.cancelado) await limparSnapshotOrfao();
      throw e;
    }
    // Marcador + troca de modo + limpeza sem await no meio: um reload
    // aqui cai no caminho jaMigrado, com o IDB já verificado.
    _pers.migradoEm = Date.now();
    doLocal.forEach((v, k) => { _pers.cache.set(k, v); _pers.persistido.set(k, v); });
    _pers.modo = 'indexeddb';
    _persGravarMarcador();
    await _persLimparLsConferindo(doLocal);
    _persPedirPersistencia();
    await _persPosBootOutraAba();
    _persAtualizarAviso();
    return persistenciaInfo();
  } catch (e) {
    if (_pers.cancelado) return persistenciaInfo();
    const msg = (e && e.message) || String(e);
    if (jaMigrado || idbTinhaDados) {
      // Com dado no banco, cair no localStorage parcial/vazio seria
      // abrir divergente em silêncio: erro visível e sync bloqueado.
      _pers.modo = 'erro';
      _pers.erro = `Erro ao ler os dados do IndexedDB: ${msg}. Não vou abrir vazio nem sincronizar `
        + 'por cima da nuvem; recarregue a página.';
    } else if (_pers.modo !== 'indexeddb') {
      // Pré-marcador o localStorage continua intacto e mandando.
      _pers.modo = 'localStorage';
      _pers.cache.clear();
      _pers.persistido.clear();
    }
    _persAtualizarAviso();
    return persistenciaInfo();
  }
}

/* Boot com timeout nos dois sentidos: sem marcador, demora = segue no
   localStorage nesta sessão; com marcador, demora = modo 'erro' com
   aviso (os dados moram no IDB; abrir vazio seria pior). A inicialização
   tardia é cancelada e não mexe em nada por baixo do app já rodando. */
var hubPersistenciaPronto = (async () => {
  _persInstalarOutraAba();
  const jaMigrado = !!_persLsGet(PERSISTENCIA_MARCADOR);
  const inicio = _persIniciar().catch(e => {
    if (_pers.cancelado) return persistenciaInfo();
    if (_pers.modo === 'carregando') _pers.modo = jaMigrado ? 'erro' : 'localStorage';
    if (jaMigrado && !_pers.erro) {
      _pers.erro = 'Erro ao abrir o IndexedDB onde os dados moram: '
        + ((e && e.message) || String(e)) + '. Recarregue a página.';
    }
    _persAtualizarAviso();
    return persistenciaInfo();
  });
  const cfg = _persTimeoutCfg();
  const limite = jaMigrado ? (cfg ? cfg * 2 + 500 : 9000) : (cfg || 6000);
  let timer = null;
  const demora = new Promise(resolve => {
    timer = setTimeout(() => {
      _pers.cancelado = true;
      if (_pers.modo === 'carregando') {
        _pers.modo = jaMigrado ? 'erro' : 'localStorage';
        if (jaMigrado) {
          _pers.erro = 'O IndexedDB demorou demais pra abrir (timeout) e os dados moram nele. '
            + 'Não vou abrir vazio nem sincronizar por cima da nuvem; recarregue a página.';
        }
      }
      if (_pers.avisoBootPendente) {
        const aviso = _pers.avisoBootPendente;
        _pers.avisoBootPendente = null;
        _persOutraAbaDetectada(aviso);
      }
      _persAtualizarAviso();
      resolve(persistenciaInfo());
    }, limite);
  });
  const info = await Promise.race([inicio, demora]);
  if (timer) clearTimeout(timer);
  return info;
})();

if (typeof globalThis !== 'undefined') {
  globalThis.HubPersistencia = {
    pronto: hubPersistenciaPronto,
    versao: PERSISTENCIA_VERSAO,
    modo: persistenciaModo,
    lerRaw: persistenciaLerRaw,
    gravarRaw: persistenciaGravarRaw,
    gravarVariosRaw: persistenciaGravarVariosRaw,
    removerRaw: persistenciaRemoverRaw,
    confirmar: persistenciaConfirmar,
    regravarFalhas: persistenciaRegravarFalhas,
    info: persistenciaInfo,
    erroAtual: persistenciaErroAtual,
    bloqueiaSync: persistenciaBloqueiaSync,
    autorizarRecuperacaoErro: persistenciaAutorizarRecuperacaoErro,
    comRecuperacaoErro: persistenciaComRecuperacaoErro,
    verificarOutraAba: persistenciaVerificarOutraAba,
    restaurarDivergente: persistenciaRestaurarDivergente,
    aoFalhar: persistenciaAoFalhar,
    aoRecuperar: persistenciaAoRecuperar,
    aoAvisar: persistenciaAoAvisar,
    chavesIdb: CHAVES_PERSISTENCIA_IDB,
    marcador: PERSISTENCIA_MARCADOR
  };
}
