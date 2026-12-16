/* ---------- notificações ---------- */
/* Fallback se o core não carregou (testes isolados): no app quem define
   lerRawLocal/gravarRawLocal/removerRawLocal é o core, sobre a camada de
   persistência (IndexedDB/localStorage). */
if (typeof lerRawLocal !== 'function') var lerRawLocal = k => { try { return localStorage.getItem(k); } catch { return null; } };
if (typeof gravarRawLocal !== 'function') var gravarRawLocal = (k, raw) => { try { localStorage.setItem(k, raw); return true; } catch { return false; } };
if (typeof suspenderAgendamentoEnvio === 'undefined') var suspenderAgendamentoEnvio = false;
if (typeof removerRawLocal !== 'function') var removerRawLocal = k => { try { localStorage.removeItem(k); return true; } catch { return false; } };

const NOTIF_KEY = 'hub-midias-notif-v1';
let notifs = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(NOTIF_KEY, [], 'array') : lerJSON(NOTIF_KEY, []);
if (!Array.isArray(notifs)) notifs = [];
let ultimoSinoN = null;
function notificar(texto, key){
  notifs.unshift({id: Date.now() + Math.random().toString(36).slice(2, 6), t: Date.now(), texto, key: key || null, lida: false});
  notifs = notifs.slice(0, 200);
  gravarJSON(NOTIF_KEY, notifs);
  atualizarSino();
}
function atualizarSino(){
  const n = notifs.filter(x => !x.lida).length;
  const el = document.getElementById('sinoN');
  el.textContent = n; el.hidden = !n;
  if (n > 0 && n !== ultimoSinoN) {
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  ultimoSinoN = n;
}
function atualizarTituloAba(){
  document.title = tituloHubAtual();
}
function feedbackUI(tipo = 'tap'){
  if (!prefs.feedbackSensorial) return;
  try {
    if (navigator.vibrate) {
      const vib = tipo === 'nota10' ? [12, 24, 12, 24, 20] : (tipo === 'concluir' ? [10, 32, 16] : (tipo === 'duelo' ? 12 : 8));
      navigator.vibrate(vib);
    }
  } catch(e){}
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = window.__hubAudioCtx || (window.__hubAudioCtx = new Ctx());
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const agora = ctx.currentTime;
    const tocar = (freq, delay, dur, pico, wave = 'sine', freqFim = null) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, agora + delay);
      if (freqFim) osc.frequency.exponentialRampToValueAtTime(freqFim, agora + delay + dur);
      gain.gain.setValueAtTime(0.0001, agora + delay);
      gain.gain.exponentialRampToValueAtTime(pico, agora + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, agora + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(agora + delay);
      osc.stop(agora + delay + dur + 0.015);
    };
    if (tipo === 'concluir') {
      [523.25, 659.25, 783.99].forEach((f, idx) => tocar(f, idx * 0.055, 0.14, 0.03, 'sine'));
    } else if (tipo === 'nota10') {
      [659.25, 783.99, 987.77, 1318.51].forEach((f, idx) => tocar(f, idx * 0.045, 0.16, 0.026, 'triangle'));
    } else if (tipo === 'duelo') {
      tocar(392, 0, 0.07, 0.024, 'sine');
      tocar(587.33, 0.05, 0.09, 0.024, 'sine');
    } else {
      tocar(440, 0, 0.045, 0.02, 'sine', 520);
    }
  } catch(e){}
}
function abrirAcaoNotif(key){
  if (!key) return;
  if (!ITEMS.some(i => i.key === key)) return toast('Esse item não existe mais.');
  abrir(key);
}
function renderNotifs(){
  const ul = document.getElementById('notif-lista');
  ul.innerHTML = notifs.length ? notifs.map(n => `<li class="notif${n.lida ? '' : ' nova'}">
      <button type="button" class="notif-corpo" data-notif-id="${esc(n.id)}" data-abrir="${esc(n.key || '')}"${n.key ? '' : ' disabled'}>
        <span>${esc(n.texto)}</span>
        <small>${new Date(n.t).toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'})}</small>
      </button></li>`).join('') : '<li class="vazio">Nenhuma notificação ainda.</li>';
}
function iniciarNotif(){
  const dlg = document.getElementById('notif');
  document.getElementById('sino').addEventListener('click', () => { renderNotifs(); dlg.showModal(); });
  dlg.querySelector('[data-fechar-notif]').addEventListener('click', () => fecharDialogo(dlg));
  document.getElementById('notif-lidas').addEventListener('click', () => {
    notifs.forEach(n => n.lida = true); gravarJSON(NOTIF_KEY, notifs); atualizarSino(); renderNotifs();
  });
  document.getElementById('notif-limpar').addEventListener('click', () => {
    notifs = []; gravarJSON(NOTIF_KEY, notifs); atualizarSino(); renderNotifs();
  });
  document.getElementById('notif-lista').addEventListener('click', e => {
    const b = e.target.closest('[data-abrir]'); if (!b || !b.dataset.abrir) return;
    const obj = notifs.find(x => String(x.id) === String(b.dataset.notifId));
    if (obj && !obj.lida) { obj.lida = true; gravarJSON(NOTIF_KEY, notifs); atualizarSino(); }
    dlg.close();
    abrirAcaoNotif(b.dataset.abrir);
  });
  atualizarSino();
}

/* ---------- sincronização com Firebase ---------- */
const COLECOES_KEY = 'hub-midias-colecoes-v1';
let colecoes = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(COLECOES_KEY, [], 'array') : lerJSON(COLECOES_KEY, []);
if (!Array.isArray(colecoes)) colecoes = [];
/* Helpers de mapa por nome (id 'toString'/'__proto__' é jogo legítimo):
   leitura só com hasOwn, escrita sem trocar protótipo. */
function definirMapaFb(obj, k, v){
  Object.defineProperty(obj, k, {value: v, enumerable: true, writable: true, configurable: true});
}
function lerMapaFb(obj, k){
  return (obj && typeof obj === 'object' && Object.hasOwn(obj, k)) ? obj[k] : undefined;
}
/* Segredo por nome variante (myToken, refresh_token, client_secret,
   privateKey, auth, bearer, chave, sgdbKey, psn_key...): deteccao por
   substring normalizada com allowlist de campos legitimos (author,
   keyAntiga, psnWorker...). */
const SEGREDO_PERMITIDOS_FB = new Set(['keyantiga', 'chaveantiga', 'author', 'authors',
  'autor', 'autores', 'psnworker', 'psnid', 'steamid', 'monkey', 'donkey', 'hockey', 'turkey', 'keyboard',
  'secretaria', 'ultimoacesso', 'lastaccess', 'accesscount', 'accesslevel', 'nivelacesso', 'temacesso',
  'refreshrate', 'refreshinterval', 'codename', 'zipcode', 'countrycode', 'codigopostal', 'cookieconsent',
  'playsession', 'sessionduration', 'isprivate', 'privateprofile', 'secretending', 'palavrachave',
  'authprovider', 'worldseed', 'publickey', 'shortcutkey', 'tokencount', 'tmdbid', 'gamepass',
  'seasonpass', 'battlepass', 'compass', 'bypass', 'surpass', 'trespass', 'overpass', 'underpass',
  'issecure', 'passwordless', 'secretary', 'authorship', 'codebase', 'keynote', 'cookiejar',
  'loginpage', 'sessioncount', 'sessiontimeout', 'passwordpolicy', 'passwordlength',
  'acessibilidade', 'accessibility', 'sacred', 'bloginfo', 'dialoginfo', 'cataloging',
  'encompass', 'platform', 'overview', 'primarykey', 'foreignkey', 'sortkey', 'mapkey',
  'cachekey', 'codigoproduto', 'pixenabled']);
/* Auditoria 15 (classe C): detector unico replicado nas tres copias
   (syncmerge/firebase/concluidas, so muda o sufixo). Regras:
   - nome de campo: segmento forte bloqueia, segmento fraco so com
     contexto de segredo, sufixo benigno (count/page/policy...) libera
     e titulo legitimo nao e mutilado;
   - texto livre: separador explicito (= :) mascara, separador generico
     e sem-separador so com carga de segredo no valor, frases
     (senha do wifi, chave pix, mot de passe, seu codigo e) e idiomas
     (clave/llave/parola/passwort) mascaram, codificacao (entidade,
     unicode, percent duplo) e decodificada antes de detectar;
   - pre-cheque por radical: texto sem radical de segredo volta intacto
     sem rodar a suite de regex (anti-ReDoS/quadratico). */
const RADICAIS_SEGREDO_FB = ['token', 'secret', 'senha', 'password', 'pass', 'auth', 'key',
  'code', 'cookie', 'session', 'login', 'cred', 'chave', 'pix', 'clave', 'llave', 'parola',
  'passwort', 'segredo', 'senh', 'passwd', 'pswd', 'sessao', 'sess', 'codigo', 'pin', 'otp',
  'totp', 'mfa', '2fa', 'jwt', 'sig', 'hmac', 'csrf', 'xsrf', 'dsn', 'psk', 'cvv', 'cvc',
  'iban', 'cpf', 'ssn', 'seed', 'mnemonic', 'bearer', 'oauth', 'private', 'certific',
  'passport', 'passaporte', 'cartao', 'assinatura', 'verifica', 'acesso', 'access', 'refresh',
  'webhook', 'magic', 'reset', 'recovery', 'invite', 'verify', 'confirm', 'convite',
  'steamguard', 'bancari', 'banco', 'wallet', 'faceid', 'touchid', 'biometr', 'passkey',
  'tkn', 'pwd', 'pw', 'tok', 'igdb', 'tmdb', 'omdb', 'rawg', 'sgdb', 'npsso', 'account',
  'conta', 'secure', 'contrasena', 'autentic', 'autoriz', 'credential', 'credencial',
  'semente', 'connection', 'database', 'redis', 'mongo', 'frase', 'passe', 'card', 'credit', 'eyj', 'sk-',
  'sk_', 'rk-', 'rk_', 'pk-', 'pk_', 'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'githubpat',
  'aiza', 'akia', 'xox', 'glpat', 'ya29', 'authorization', 'hawk'];
const RADICAIS_POR_BIGRAMA_FB = (() => {
  const m = new Map();
  for (const r of RADICAIS_SEGREDO_FB) {
    const k = (r.charCodeAt(0) << 8) | r.charCodeAt(1);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
})();
/* Pre-cheque linear por bigrama: sem radical, a suite de regex nem roda
   (era o quadratico/ReDoS em nota e id de colecao). */
function temRadicalFb(s){
  for (let i = 0; i + 1 < s.length; i++) {
    const lista = RADICAIS_POR_BIGRAMA_FB.get((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    if (lista) {
      for (const r of lista) if (s.startsWith(r, i)) return true;
    }
  }
  return false;
}
function temCodifFb(s){
  return s.includes('&#') || s.includes('\\u') || s.includes('\\x')
    || s.includes('\\"') || s.includes("\\'")
    || (s.includes('%') && /%[0-9a-f]{2}/i.test(s))
    || (s.includes('&') && /&(?:quot|apos|amp|lt|gt|equals|colon|semi|comma|period|sol|bsol|verbar|quest|excl|commat|num|dollar|percnt|ast|plus|minus|lowbar|lcub|rcub|lsqb|rsqb|grave|tilde);/i.test(s));
}
function normSemAcentoFb(s){
  return (/[^\x00-\x7F]/.test(s)
    ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    : s).toLowerCase();
}
function nomeSegredoFb(k){
  if (typeof k !== 'string') return false;
  const semAcento = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = semAcento.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || SEGREDO_PERMITIDOS_FB.has(norm)) return false;
  if (!temRadicalFb(norm)) return false;
  const segmentos = semAcento
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const segs = segmentos.map(s => s.replace(/\d+$/, ''));
  const tem = s => segs.includes(s);
  const FORTES = new Set(['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'pswd',
    'psw', 'passw', 'apikey', 'bearer', 'credential', 'credentials', 'credencial', 'credenciais',
    'npsso', 'sgdb', 'psnkey', 'chave', 'clave', 'llave', 'passwort', 'parola', 'oauth',
    'authorization', 'authentication', 'autenticacao', 'autorizacao', 'cookie', 'session',
    'sessao', 'sessid', 'phpsessid', 'login', 'logins', 'jwt', 'otp', 'totp', 'mfa',
    'passcode', 'passphrase', 'codigo', 'assinatura', 'csrf', 'xsrf', 'dsn', 'psk', 'cvv',
    'cvc', 'iban', 'cpf', 'ssn', 'passport', 'passaporte', 'certificado', 'certificate',
    'cartao', 'contrasena', 'passkeys', 'biometric', 'biometria', 'mnemonic', 'hmac',
    'signature', 'webhook', 'pix', 'seed', 'semente', 'autenticador', 'authenticator',
    'private', 'igdb', 'bancaria', 'bancarios', 'steamguard']);
  const FRACOS = new Set(['code', 'key', 'pass', 'pin', 'sig', 'tok', 'tkn', 'tkns', 'pwd', 'pw',
    'cred', 'creds', 'sess', 'access', 'acesso', 'refresh', 'secure', 'passe',
    'verification', 'verificacao']);
  /* Provedor de capa: sozinho e a chave da API; tmdbId e id legitimo,
     igdbId segue bloqueado (decisao anterior da suite). */
  if (['tmdb', 'omdb', 'rawg'].includes(segs[0])) {
    if (segs.length === 1) return true;
    if (segs.length === 2 && segs[1] === 'id') return false;
    if (segs.some(s => ['key', 'token', 'secret', 'auth', 'senha'].includes(s))) return true;
    return false;
  }
  const benignosFinais = new Set(['count', 'duration', 'timeout', 'ending', 'jar', 'consent',
    'page', 'screen', 'form', 'button', 'type', 'mode', 'status', 'policy', 'length', 'size',
    'format', 'version', 'provider', 'method', 'required', 'enabled', 'visible', 'field',
    'input', 'label', 'title', 'level', 'score', 'rate', 'interval', 'limit', 'total',
    'amount', 'price', 'postal', 'produto', 'product', 'name', 'nome', 'aceito', 'accepted',
    'economy', 'game', 'ring', 'tutorial', 'guide', 'review', 'exists', 'present', 'valid',
    'expired', 'attempts', 'tries', 'errors', 'error']);
  if (segs.length > 1 && benignosFinais.has(segs[segs.length - 1])) {
    const fortesAntes = segs.slice(0, -1).filter(s => FORTES.has(s)).length;
    if (fortesAntes <= 1 && !tem('igdb')) return false;
  }
  if (segs.some(s => FORTES.has(s))) return true;
  if (segs.some(s => ['tkn', 'tkns', 'tok', 'pwd'].includes(s))) return true;
  if (segs.length === 1 && FRACOS.has(segs[0])) return true;
  const sufixosSegredo = ['valor', 'value', 'id', 'code', 'key', 'token', 'hash', 'data',
    'info', 'raw', 'material', 'file', 'json', 'url', 'link', 'number', 'numero', 'num', 'pair'];
  if (segs.some((s, i) => FRACOS.has(s)
      && segs.some((x, j) => j !== i && sufixosSegredo.includes(x)))) return true;
  if ((tem('account') || tem('conta'))
      && segs.some(s => ['number', 'numero', 'num', 'banco', 'bank'].includes(s))) return true;
  if (tem('bank') && tem('account')) return true;
  if (tem('credit') && tem('card')) return true;
  if (tem('card') && tem('number')) return true;
  if (segs.some(s => ['magic', 'reset', 'recovery', 'invite', 'verify', 'confirm', 'convite'].includes(s))
      && segs.some(s => ['link', 'url', 'token', 'code', 'phrase'].includes(s))) return true;
  if ((tem('palavra') || tem('mot')) && tem('passe')) return true;
  if (tem('face') && tem('id')) return true;
  if (tem('touch') && tem('id')) return true;
  if (tem('steam') && tem('guard')) return true;
  if (segs[segs.length - 1] === 'key' && segs.length > 1
      && !['primary', 'foreign', 'sort', 'map', 'cache', 'hot', 'short', 'public', 'shortcut'].includes(segs[0])) return true;
  if (tem('pass') && segs.some(s => ['word', 'phrase', 'code', 'key', 'token'].includes(s))) return true;
  if (segs[segs.length - 1] === 'pass' && segs.length > 1
      && ['user', 'db', 'admin', 'root', 'wifi', 'mail', 'email', 'smtp', 'ftp', 'ssh', 'vpn',
        'proxy', 'app', 'web', 'login', 'auth', 'acct', 'account', 'master', 'old', 'new', 'my',
        'meu', 'minha', 'sua', 'temp', 'tmp', 'api', 'client', 'server', 'secret', 'priv',
        'private', 'key', 'store', 'vault', 'wallet', 'sudo', 'pin', 'net', 'lan', 'home',
        'work', 'psn', 'steam', 'google', 'fb', 'firebase', 'git', 'github', 'gh', 'aws', 'sql',
        'pg', 'mongo', 'redis'].includes(segs[0])) return true;
  if (tem('pin') && segs.some(s => ['user', 'code', 'number', 'numero', 'account', 'conta', 'card'].includes(s))) return true;
  if ((tem('cred') || tem('creds') || tem('sess')) && segs.length > 1) return true;
  if (segs.some(s => ['refresh', 'access', 'acesso'].includes(s))
      && segs.some(s => ['my', 'meu', 'minha', 'auth', 'api', 'user', 'conta', 'account'].includes(s))) return true;
  if (segs.some(s => ['connection', 'database', 'redis', 'mongo'].includes(s))
      && segs.some(s => ['string', 'url', 'uri'].includes(s))) return true;
  /* Colados sem separador camel/snake. */
  if (/^(auth|private|jwt|otp|pwd|pw|pws|pswd|tkn|tkns|pin|sig|code|hmac|tok|key|pass|cred|creds|sess|login|logins|totp|mfa|seed|csrf|xsrf|dsn|psk|cvv|cvc|iban|cpf|ssn|acesso|access|refresh|codigo|secure|clave|llave|parola|passwort|pix|passe|verification|verificacao)\d*$/.test(norm)) return true;
  if (norm === '2fa') return true;
  if (['privatekey', 'apikey', 'clientsecret', 'accesskey', 'masterkey', 'encryptionkey',
    'signingkey', 'authkey', 'workerkey', 'codigoacesso', 'codigoverificacao', 'codigoseguranca',
    'verificationcode', 'onetimecode', 'backupcodes', 'recoverycodes', 'seedphrase',
    'recoveryphrase', 'secretphrase', 'palavrapasse', 'palavradepasse', 'motdepasse',
    'chavepix', 'pixkey', 'accountnumber', 'contanumero', 'bankaccount', 'contabancaria',
    'contabanco', 'creditcard', 'cartaocredito', 'cardnumber', 'numerocartao',
    'connectionstring', 'databaseurl', 'redisurl', 'mongouri', 'dadosbancarios', 'steamguard',
    'keypair', 'keyvalue', 'keydata', 'keyinfo', 'keyraw', 'keymaterial', 'webhookurl',
    'signedurl', 'presignedurl', 'magiclink', 'magicurl', 'resetlink', 'reseturl',
    'recoveryurl', 'recoverykey', 'invitelink', 'inviteurl', 'verifylink', 'verifyurl',
    'confirmlink', 'confirmurl', 'loginsecure', 'steamloginsecure', 'passkey', 'faceid',
    'touchid', 'biometria', 'biometric', 'contrasena', 'autenticador', 'authenticator',
    'frasesemente', 'linkmagico', 'chaveacesso'].some(x => norm.includes(x))) return true;
  const fortesColados = ['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'pswd',
    'clave', 'llave', 'parola', 'passwort', 'chave', 'cookie', 'session', 'sessao', 'login',
    'logins', 'auth', 'jwt', 'otp', 'totp', 'pix', 'credencial', 'credential', 'mnemonic',
    'passphrase', 'passcode'];
  if (fortesColados.some(p => norm.length > p.length && norm.endsWith(p))) return true;
  const iniciosColados = [...fortesColados, 'key', 'pass', 'code', 'pin', 'cred', 'sess',
    'codigo', 'acesso', 'access', 'refresh', 'pwd', 'pw', 'tkn', 'tok', 'sig', 'private'];
  const sufixosColados = ['value', 'valor', 'id', 'code', 'key', 'token', 'hash', 'data',
    'info', 'raw', 'material', 'file', 'json', 'url', 'link', 'phrase', 'word', 'number',
    'numero', 'secure', 'acesso', 'access', 'verificacao', 'seguranca'];
  if (iniciosColados.some(p => norm.startsWith(p) && sufixosColados.includes(norm.slice(p.length)))) return true;
  if (/^(?:my|user|api|auth|db|app|psn|steam|aws|gcp|cloud|client|server|admin|valor|value|meu|minha)creds?\d*$/.test(norm)) return true;
  if (/^creds?(?:s|id|val|value|valor|data|info|key|token|pass|hash|file|json)\d*$/.test(norm)) return true;
  if (/^(?:my|user|steam|psn|dados|valor|value|auth|api|app|web|conta|account|admin|db|auto|meu|minha|x)?logins?\d*$/.test(norm)) return true;
  if (/^logins?(?:secure|usuario|user|data|info|token|key|pass|pwd|pw|id|val|value|valor|code|hash|cookie|session|url|link)\d*$/.test(norm)) return true;
  if (/(?:user|db|admin|root|wifi|mail|email|smtp|ftp|ssh|vpn|proxy|app|web|login|auth|acct|account|master|old|new|my|meu|minha|sua|temp|tmp|api|client|server|secret|priv|private|key|store|vault|wallet|sudo|pin|net|lan|home|work|psn|steam|google|fb|firebase|git|github|gh|aws|sql|pg|mongo|redis)pass\d*$/.test(norm)) return true;
  if (/^(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|pswd|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|clave|llave|parola|passwort|codigo|cred|sess|pix)(value|valor|code|id)$/.test(norm)) return true;
  if (/^(value|valor)(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|pswd|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|clave|llave|parola|passwort|codigo|cred|sess|pix)$/.test(norm)) return true;
  if (/^[a-z](pw|pwd|pswd|tkn|tkns|pin|otp|jwt|sig|tok|code|key|pass|cred|sess|auth|login|pix)$/.test(norm)) return true;
  if (norm.length > 3 && norm.endsWith('key')
      && !['hotkey', 'monkey', 'donkey', 'hockey', 'turkey', 'primarykey', 'foreignkey',
        'sortkey', 'mapkey', 'cachekey', 'shortcutkey', 'publickey'].includes(norm)) return true;
  return false;
}
/* Carga de segredo: valor com cara de credencial (digito+letra, longo,
   camelCase interno, maiusculas, hex). Palavra de titulo (Neighbor,
   Economy, Santa) nao tem carga e fica intacta. */
function cargaSegredoFb(v){
  if (!v || typeof v !== 'string') return false;
  if (/\d/.test(v) && /[A-Za-zÀ-ÿ]/.test(v)) return true;
  if (/^\d{4,}$/.test(v)) return true;
  if (v.length >= 16 && /^[A-Za-z0-9._~+/=-]+$/.test(v)) return true;
  if (v.length >= 12 && /[_~+/=]/.test(v)) return true;
  if (/[a-zà-ÿ][A-ZÀ-Þ]/.test(v) && v.length >= 8) return true;
  if (/^[A-ZÀ-Þ0-9]{6,}$/.test(v) && /[A-ZÀ-Þ]/.test(v)) return true;
  if (/^[0-9a-fA-F]{8,}$/.test(v)) return true;
  return false;
}
const ENTIDADES_HTML_FB = {quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', equals: '=',
  colon: ':', semi: ';', comma: ',', period: '.', sol: '/', bsol: '\\', verbar: '|',
  quest: '?', excl: '!', commat: '@', num: '#', dollar: '$', percnt: '%', ast: '*',
  plus: '+', minus: '-', lowbar: '_', lcub: '{', rcub: '}', lsqb: '[', rsqb: ']',
  grave: '`', tilde: '~'};
function decodificarSegredoFb(s){
  let out = s;
  for (let i = 0; i < 3; i++) {
    const antes = out;
    out = out
      .replace(/&#x([0-9a-f]+);?/gi, (m, h) => { const n = parseInt(h, 16); return n < 128 ? String.fromCharCode(n) : m; })
      .replace(/&#(\d+);?/g, (m, d) => { const n = Number(d); return n < 128 ? String.fromCharCode(n) : m; })
      .replace(/&(quot|apos|amp|lt|gt|equals|colon|semi|comma|period|sol|bsol|verbar|quest|excl|commat|num|dollar|percnt|ast|plus|minus|lowbar|lcub|rcub|lsqb|rsqb|grave|tilde);/gi,
        (m, n) => ENTIDADES_HTML_FB[n.toLowerCase()] || m)
      .replace(/\\+u([0-9a-f]{4})/gi, (m, h) => { const n = parseInt(h, 16); return n < 128 ? String.fromCharCode(n) : m; })
      .replace(/\\+x([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\(["'])/g, '$1')
      .replace(/%([0-9a-f]{2})/gi, (m, h) => { const n = parseInt(h, 16); return n < 128 ? String.fromCharCode(n) : m; });
    if (out === antes) break;
  }
  return out;
}
/* Valor que e ele mesmo uma atribuicao secreta (x | my_token=valor):
   a chave inocente nao pode consumir e esconder a interna. */
function mascararInternoFb(val){
  const m = /^(["']?)([A-Za-z][\w.-]{1,79})=(\S+)$/.exec(val || '');
  if (!m || !nomeSegredoFb(m[2])) return null;
  return m[1] + m[2] + '=[oculto]';
}
function limparValoresSegredoFb(texto){
  if (typeof texto !== 'string' || !texto) return texto;
  const temCodif = temCodifFb(texto);
  const radicalEm = s => temRadicalFb(normSemAcentoFb(s));
  if (!temCodif && !radicalEm(texto)) return texto;
  const decod = temCodif ? decodificarSegredoFb(texto) : texto;
  if (!radicalEm(decod)) return texto;
  const artigos = new Set(['the', 'a', 'an', 'o', 'os', 'as', 'um', 'uma', 'de', 'do', 'da',
    'el', 'la', 'le', 'les', 'der', 'die', 'das', 'il', 'lo', 'un', 'una', 'e', 'and', 'of']);
  const tituloAposDoisPontos = (chave, val, resto) => {
    if (cargaSegredoFb(val)) return false;
    if (!/^[A-Za-zÀ-ÿ]+$/.test(val)) return false;
    if (!/\S/.test(resto || '')) {
      /* Subtitulo de uma palavra (Code: Realize, Cookie: Clicker):
         chave fraca de titulo + palavra capitalizada nao e carga.
         Chave forte (senha/password/pin/...) continua mascarando. */
      return /^[A-ZÀ-Þ][a-zà-ÿ]+$/.test(val) && val.length <= 12
        && /^(?:session|cookie|login|code|key|secret|token|chave)$/i.test(chave);
    }
    if (artigos.has(val.toLowerCase())) return true;
    /* Palavra capitalizada simples + texto depois = subtitulo de obra
       (Session: Skate Sim). Valor minusculo ou camelCase mascara. */
    return /^[A-ZÀ-Þ][a-zà-ÿ]+$/.test(val) && val.length <= 12
      && /^(?:session|cookie|login|code|key|secret|token|pin|pass|chave|password|senha|auth|clave|llave|parola|passwort|segredo|codigo|código)$/i.test(chave);
  };
  const cargaPara = (chave, val) => {
    if (/^\d+$/.test(val)) {
      return val.length >= 6
        || /^(?:pin|otp|totp|mfa|2fa|codigo|código|code|senha|password|clave|llave|parola|passwort)$/i.test(chave);
    }
    return cargaSegredoFb(val);
  };
  const prePass = s => s
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[oculto]')
    .replace(/\b(Authorization|Auth)(\s*:\s*)(?:(Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|Hawk|AWS4-HMAC-SHA256|Signature|NTLM|Negotiate)\s+)?([^\s"'|,;]+)(?=([^\r\n]*))/gi,
      (m, nome, sep, esquema, val, resto) => {
        if (esquema) return nome + sep + esquema + ' [oculto]';
        if (cargaSegredoFb(val) || !/\S/.test(resto || '')) return nome + sep + '[oculto]';
        return m;
      })
    .replace(/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\b((?:Token|ApiKey|Digest|Bot|OAuth)\s+)(?=[A-Za-z0-9._~+/=-]*(?:\d|[._~+/=-])|[A-Za-z0-9]{12,})[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[oculto]')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[oculto]')
    .replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g, '[oculto]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[oculto]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[oculto]')
    .replace(/\bglpat-[A-Za-z0-9_-]{16,}\b/g, '[oculto]')
    .replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[oculto]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[oculto]')
    .replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, '[oculto]')
    .replace(/\bya29\.[A-Za-z0-9_-]{20,}\b/g, '[oculto]')
    .replace(/(?<![A-Za-z0-9-])((?:Set-)?Cookie\s*:\s*)([^\r\n|]+)/gi,
      (m, prefixo, resto) => (!resto.includes('=')
        && (/^(?:the|a|an|o|os|as|um|uma)\s+\S/i.test(resto.trim())
          || /^[A-ZÀ-Þ][a-zà-ÿ]+(?:\s+[A-ZÀ-Þa-zà-ÿ]+)+$/.test(resto.trim())
          || (!/^set-/i.test(prefixo) && /^[A-ZÀ-Þ][a-zà-ÿ]{1,11}$/.test(resto.trim())))
        ? m : prefixo + '[oculto]'))
    .replace(/(?<![A-Za-z0-9-])((?:X-(?:Api|Auth|Hub|SGDB|Secret|Access|Session|Token|Key|Credential|Signature)[A-Za-z0-9-]*)\s*:\s*(?:(?:Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|Hawk|AWS4-HMAC-SHA256)\s+)?)[^\s\r\n"'|]+/gi, '$1[oculto]')
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:pass[-_ ]?phrase|seed[-_ ]?phrase|recovery[-_ ]?phrase|secret[-_ ]?phrase|mnemonic|backup[-_ ]?codes|recovery[-_ ]?codes|frase[-_ ]?semente)\s*(?::|=|-|\s)\s*)([^\r\n;|}\]]+)/gi,
      (m, prefixo, resto) => {
        const palavras = resto.trim().split(/\s+/).filter(Boolean);
        if (/[:=]/.test(prefixo) || palavras.length >= 3 || cargaSegredoFb(palavras[0] || '')) {
          return prefixo + '[oculto]';
        }
        return m;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:seu|sua|meu|minha|your|tu|su|ton|votre|dein|il\s+tuo)\s+(?:c[óo]digo|senha|token|clave|llave|parola|passwort|chave|code|pin|otp|segredo|secret|password))\s*(?:é|e|is|es|est|ist|è|:|=)\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`,;)}\]|]+))/gi,
      (m, frase, v1, v2, v3) => {
        const val = v1 ?? v2 ?? v3 ?? '';
        if (cargaSegredoFb(val) || /^[a-zà-ÿ0-9]{4,}$/.test(val)) return frase + ' [oculto]';
        return m;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:chave\s+pix|pix\s+key|mot\s+de\s+passe|palavra[- ]de[- ]passe|palavra[- ]passe|senha|password|passwd|pswd|clave|llave|parola|passwort|chave|token|secret|segredo|c[óo]digo|code|pin|otp|totp|mfa|2fa|credencial|credential|contrase[ñn]a|passphrase|api[-_ ]?key)(?:\s+(?:do|da|de|dos|das|of|the|del|della|du|des|von|der|di)\s+(?:meu\s+|minha\s+|my\s+)?[A-Za-zÀ-ÿ0-9_-]+(?:\s+(?:do|da|de)\s+[A-Za-zÀ-ÿ0-9_-]+)?|\s+(?:pix|wifi|wi-fi|conta|account|banco|bank|acesso|access|verifica[çc][ãa]o|seguran[çc]a))?)([ \t]*(?:[:=]|[-–—|/\\><#@!?*+~()\[\]"';,.])[ \t]*|[ \t]*\n[ \t]*|[ \t]+(?:é|e|is|es|est|ist|è)[ \t]+|[ \t]+)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`,;)}\]|]+))(?=([^\r\n]*))/gi,
      (m, frase, sep, v1, v2, v3, resto) => {
        const val = v1 ?? v2 ?? v3 ?? '';
        if (/^(?:null|true|false|undefined)$/i.test(val) || val.startsWith('[oculto')) return m;
        const chaveSimples = frase.trim().split(/\s+/).pop();
        if (/=/.test(sep)) return frase + sep + '[oculto]';
        if (/:/.test(sep)) {
          if (tituloAposDoisPontos(chaveSimples, val, resto) && !/\s/.test(frase.trim())) return m;
          if (artigos.has(val.toLowerCase()) && /\S/.test(resto || '')) return m;
          return frase + sep + '[oculto]';
        }
        if (cargaPara(chaveSimples, val)) return frase + sep + '[oculto]';
        if (/(?:é|e|is|es|est|ist|è)/i.test(sep) && /^[a-zà-ÿ0-9]{4,}$/.test(val)) {
          return frase + sep + '[oculto]';
        }
        if (/^[a-zà-ÿ0-9]{6,}$/.test(val) && !/\S/.test(resto || '')
            && /^(?:senha|password|passwd|pswd|clave|llave|parola|passwort|token|secret|segredo|chave)$/i.test(chaveSimples)) {
          return frase + sep + '[oculto]';
        }
        return m;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])(["']?)([_A-Za-zÀ-ÿ][_A-Za-zÀ-ÿ0-9.-]{0,79})\1([ \t]*(?:[:=]|[-–—|/\\><#@!?*+~()\[\]"';,.])[ \t]*|[ \t]*\n[ \t]*|[ \t]+(?:é|e|is|es|est|ist|è)[ \t]+)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`,;)}\]|]+))(?=([^\r\n]*))/g,
      (m, aspa, chave, sep, v1, v2, v3, resto) => {
        const val = v1 ?? v2 ?? v3 ?? '';
        if (!nomeSegredoFb(chave)) {
          const interno = mascararInternoFb(val);
          return interno ? `${aspa}${chave}${aspa}${sep}${interno}` : m;
        }
        if (/^(?:authorization|auth)$/i.test(chave)
            && /^(?:Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|Hawk|AWS4-HMAC-SHA256|Signature|NTLM|Negotiate)$/i.test(val)) return m;
        if (/^(?:null|true|false|undefined)$/i.test(val) || val.startsWith('[oculto')) return m;
        const mascara = () => (v1 !== undefined ? `${aspa}${chave}${aspa}${sep}"[oculto]"`
          : v2 !== undefined ? `${aspa}${chave}${aspa}${sep}'[oculto]'`
          : `${aspa}${chave}${aspa}${sep}[oculto]`);
        if (/=/.test(sep)) return mascara();
        if (/:/.test(sep)) return tituloAposDoisPontos(chave, val, resto) ? m : mascara();
        if (/^\s+(?:é|e|is|es|est|ist|è)\s+$/i.test(sep)
            && /^[a-zà-ÿ0-9]{2,}$/.test(val)) return mascara();
        if (cargaPara(chave, val)) return mascara();
        if (/^[a-zà-ÿ0-9]{6,}$/.test(val) && !/\S/.test(resto || '')) return mascara();
        return m;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])([_A-Za-zÀ-ÿ][_A-Za-zÀ-ÿ0-9.-]{0,79})([ \t]+)([^\s"'`,;)}\]|]+)(?=([^\r\n]*))/gi,
      (m, chave, sep, val, resto) => {
        if (val.startsWith('[oculto')) return m;
        if (/^(?:de|da|do|dos|das|of|the|and|or|in|on|at|for|to|a|o|e|em|no|na|ring|game|review|guide|tutorial|manager|vault|reset|hint|policy|status|mode|list|type|null|true|false|undefined)$/i.test(val)) return m;
        const simples = chave.split(/[_.-]/).pop();
        if (!nomeSegredoFb(chave) && !nomeSegredoFb(simples)) {
          const interno = mascararInternoFb(val);
          return interno ? chave + sep + interno : m;
        }
        if (cargaPara(simples, val)) return chave + sep + '[oculto]';
        return m;
      });
  const limpo = prePass(decod);
  return limpo !== decod ? limpo : texto;
}
function ehIdSegredoFb(id){
  if (typeof id !== 'string' || !id) return false;
  /* Id simples sem radical: nem atribuicao, nem nome de segredo. */
  if (/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(id) && !temRadicalFb(id.toLowerCase())) return false;
  if (limparUrlSegredoFb(id) !== id) return true;
  /* psn: so isento no formato real (NPWRxxxxx_00, PPSA/CUSA, trophyId
     numerico); psn:<qualquer outra coisa> e id-segredo disfarcado. */
  const psn = /^(?:[^|]+\|)?psn:(.+)$/i.exec(id);
  if (psn) {
    return !/^(?:NP[A-Z]{2}\d{1,6}(?:_\d{2})?|PPSA\d{5}(?:_\d{2})?|CUSA\d{5}(?:_\d{2})?|\d{1,6})$/i.test(psn[1]);
  }
  if (/^(?:jogo|av|livro)\|/i.test(id) || /^\d+$/.test(id)) return false;
  /* col- so isento no formato gerado (col-<hash base36 com digito>,
     col-tmp); col-token-.../col-senha99 e segredo disfarcado. */
  if (/^col-/i.test(id)) {
    return !/^col-(?:tmp|[a-z0-9]{4,12}(?:-\d+)?)$/i.test(id)
      || !/\d/.test(id.slice(4))
      || nomeSegredoFb(id.slice(4));
  }
  if (!/\s/.test(id) && nomeSegredoFb(id)) return true;
  return false;
}
/* URL conhecida (psnWorker/banner/capa/video) com userinfo ou parametro
   sensivel (?api_key=) nao vaza: limpa userinfo, parametros sensiveis e
   fragmento sensivel, preservando o resto da URL byte a byte. */
function limparUrlSegredoFb(v){
  if (typeof v !== 'string') return v;
  const normV = normSemAcentoFb(v);
  const idxEsquema = v.indexOf('://');
  const temUserinfo = idxEsquema > 0
    && v.slice(idxEsquema + 3).split(/[/?#\s]/)[0].includes('@');
  if (!temRadicalFb(normV) && !temCodifFb(v) && !temUserinfo) return v;
  const EXPLICITOS_QS = ['sig', 'signature', 'keypairid', 'phpsessid',
    'code', 'hmac', 'xamzsignature', 'xamzcredential', 'xamzsecuritytoken',
    'reset', 'magic', 'invite', 'convite', 'verify', 'recovery', 'confirm',
    'confirmar', 'redefinir', 'recuperar', '2fa'];
  const nomeParamSecreto = nomeBruto => {
    let dec = nomeBruto;
    try { dec = decodeURIComponent(nomeBruto.replace(/\+/g, ' ')); } catch {}
    dec = decodificarSegredoFb(dec);
    const norm = dec.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    return norm === 'key' || EXPLICITOS_QS.includes(norm) || nomeSegredoFb(dec);
  };
  const limparUma = (s) => {
    let out = s.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^\/@?#]*@/i, '$1');
    const hashIdx = out.indexOf('#');
    let fragmento = '';
    if (hashIdx >= 0) { fragmento = out.slice(hashIdx); out = out.slice(0, hashIdx); }
    const qIdx = out.indexOf('?');
    let query = '';
    if (qIdx >= 0) { query = out.slice(qIdx + 1); out = out.slice(0, qIdx); }
    /* Segmento de path com segredo (token=..., /auth/<valor>, /otp/123456):
       remove o segmento sem mutilar o resto da URL. */
    out = out.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/]+)(\/.*)?$/i, (m, origem, caminho) => {
      if (!caminho) return origem;
      const segs = caminho.split('/');
      const limpos = [];
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        let dec = seg;
        try { dec = decodeURIComponent(seg); } catch {}
        dec = decodificarSegredoFb(dec);
        const eq = dec.indexOf('=');
        if (eq > 0 && nomeSegredoFb(dec.slice(0, eq))) continue;
        const gen = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9_-]{0,40})[-–—|#@!?*+~](.+)$/.exec(dec);
        if (gen && nomeSegredoFb(gen[1]) && cargaSegredoFb(gen[2])) continue;
        const minSeg = /^(2fa|otp|pin|token|auth|totp|mfa|code|codigo|recovery|clave|llave|parola|passwort|senha|segredo|chave|pix)$/i.test(dec) ? 6 : 8;
        if ((nomeSegredoFb(dec) || /^(reset|confirm|confirmar|redefinir|recuperar|magic|verify|recovery|login|cred|sess|convite|invite|2fa)$/i.test(dec)) && segs[i + 1] && segs[i + 1].length >= minSeg) { i++; continue; }
        limpos.push(seg);
      }
      return origem + limpos.join('/');
    });
    if (query) {
      const params = query.split(/[&;]/).filter(p => {
        if (!p) return false;
        return !nomeParamSecreto(p.split(/=|%3[dD]/)[0]);
      });
      if (params.length) out = out + '?' + params.join('&');
    }
    if (fragmento) {
      const fragParams = fragmento.slice(1).split(/[&;]/);
      const temParamSecreto = fragParams.some(p => p.includes('=')
        && nomeParamSecreto(p.split(/=|%3[dD]/)[0]));
      if (temParamSecreto
          || /^#\/?(?:2fa|otp|pin|token|auth|totp|mfa|code|codigo|clave|llave|parola|passwort|senha|segredo|chave|pix)\/[A-Za-z0-9._~%+-]{4,}/i.test(fragmento)
          || /^#\/?(?:reset|senha|password|recovery|confirm|verify|magic|login|cred|sess|convite|invite|redefinir|confirmar|recuperar|segredo|refresh|access|authenticator)\/[A-Za-z0-9._~%+-]{8,}/i.test(fragmento)) {
        fragmento = '';
      }
    }
    return out + fragmento;
  };
  const s = v.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s)) return limparValoresSegredoFb(limparUma(s));
  const urlsLimpas = v.replace(/(?<![A-Za-z0-9-.])([a-z][a-z0-9+.-]{0,15}:\/\/[^\s"'<>]+|\/\/[^\s"'<>]+|(?:www\.)?(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?:\/[^\s"'<>]*)?(?:[?#][^\s"'<>]*|\/(?:auth|token|reset|senha|segredo|codigo|clave|llave|parola|passwort|chave|pix|redefinir|confirmar|recuperar|recovery|login|cred|sess|convite|invite|magic|verify|otp|pin|2fa)[=\/][^\s"'<>]*))/gi, m => {
    const pont = /[.,;)\]]+$/.exec(m);
    const sufixo = pont ? pont[0] : '';
    const corpo = sufixo ? m.slice(0, -sufixo.length) : m;
    const limpa = corpo.startsWith('//') ? '//' + limparUma('https:' + corpo).slice(8)
      : (/^[a-z][a-z0-9+.-]*:\/\//i.test(corpo) ? limparUma(corpo) : limparUma('https://' + corpo).slice(8));
    return limpa + sufixo;
  });
  return limparValoresSegredoFb(urlsLimpas);
}
function corteBemFormadoFb(s){
  if (typeof s === 'string' && !/[\uD800-\uDFFF]/.test(s)) return s;
  return typeof s.toWellFormed === 'function' ? s.toWellFormed()
    : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}
function campoDesconhecidoFbOk(k){
  return typeof k === 'string' && k.length <= 16384 && !k.includes('|') && !nomeSegredoFb(k);
}
function custoChaveCampoFb(k){
  const b = bytesTextoFb(k);
  const esc = (!k || /^__.*__$/.test(k) || k.startsWith(ESC_PREFIXO_FB) || b > 1500) ? b + 64 : 3;
  return b + esc;
}
function clonarDesconhecidoFb(v, orcamento, prof = 0){
  if (v === null || typeof v === 'boolean') { orcamento.restante -= 5; return v; }
  if (typeof v === 'number') { orcamento.restante -= 12; return Number.isFinite(v) ? v : null; }
  if (typeof v === 'string') {
    const b = bytesTextoFb(v);
    /* Truncado em silencio vencia o original na mescla: segurar o campo
       inteiro (ausente != truncado) em vez de gravar metade do valor. */
    if (b + 2 > orcamento.restante) return undefined;
    orcamento.restante -= b + 2;
    return limparUrlSegredoFb(corteBemFormadoFb(v));
  }
  if (prof >= 12 || typeof v !== 'object' || orcamento.restante <= 0) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    if (v.length > 200 || orcamento.restante < 32) return undefined;
    orcamento.restante -= 32;
    for (const el of v) {
      if (orcamento.restante <= 0) break;
      if (Array.isArray(el)) orcamento.restante -= 48;
      const cl = clonarDesconhecidoFb(el, orcamento, prof + 1);
      if (cl !== undefined) out.push(cl);
    }
    return out;
  }
  if (orcamento.restante < 32) return undefined;
  orcamento.restante -= 32;
  const out = {};
  let n = 0;
  for (const [k, val] of Object.entries(v)) {
    if (!campoDesconhecidoFbOk(k)) continue;
    const ck = custoChaveCampoFb(k);
    if (++n > 50 || orcamento.restante < ck) continue;
    orcamento.restante -= ck;
    const cl = clonarDesconhecidoFb(val, orcamento, prof + 1);
    if (cl !== undefined) definirMapaFb(out, k, cl);
  }
  return out;
}
function marcarTruncadaFb(meta, secao){
  if (meta && Array.isArray(meta.truncadas) && !meta.truncadas.includes(secao)) {
    meta.truncadas.push(secao);
  }
}
function preservarDesconhecidosFb(origem, destino, conhecidos, tetoBytes, meta = null, secao = null){
  if (!origem || typeof origem !== 'object' || Array.isArray(origem)) return destino;
  const orcamento = {restante: tetoBytes};
  let n = 0;
  for (const [k, v] of Object.entries(origem)) {
    if (conhecidos.has(k) || !campoDesconhecidoFbOk(k)) continue;
    const ck = custoChaveCampoFb(k);
    if (++n > 32 || orcamento.restante < ck) {
      if (secao) marcarTruncadaFb(meta, secao);
      continue;
    }
    orcamento.restante -= ck;
    const cl = clonarDesconhecidoFb(v, orcamento);
    if (cl !== undefined) definirMapaFb(destino, k, cl);
    else if (secao) marcarTruncadaFb(meta, secao);
  }
  return destino;
}
function clonarSemSegredosFb(v, prof = 0){
  if (typeof v === 'string') return limparUrlSegredoFb(v);
  if (Array.isArray(v)) return prof >= 20 ? [] : v.map(el => clonarSemSegredosFb(el, prof + 1));
  if (v && typeof v === 'object') {
    if (prof >= 20) return {};
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (nomeSegredoFb(k)
          && !(k === 'key' && typeof v.c === 'string' && typeof v.t === 'string')) continue;
      /* Campo id-ish conhecido: formato estrito, senao fora (valor com
         cara de segredo em steamId/conqIds/base/tags nao viaja). */
      if (k === 'steamId') {
        if ((typeof val === 'string' || typeof val === 'number')
            && /^\d{1,20}$/.test(String(val).trim())) definirMapaFb(out, k, val);
        continue;
      }
      if (k === 'psnId') {
        if (typeof val === 'string'
            && /^(?:psn:)?(?:NP[A-Z]{2}\d{1,6}(?:_\d{2})?|PPSA\d{5}(?:_\d{2})?|CUSA\d{5}(?:_\d{2})?)$/i.test(val.trim())) {
          definirMapaFb(out, k, val.trim());
        }
        continue;
      }
      if (k === 'conqIds') {
        if (Array.isArray(val)) {
          definirMapaFb(out, k, val.filter(x => (typeof x === 'string' || typeof x === 'number')
            && (/^\d{1,20}$/.test(String(x).trim())
              || /^psn:(?:NP[A-Z]{2}\d{1,6}(?:_\d{2})?|PPSA\d{5}(?:_\d{2})?|CUSA\d{5}(?:_\d{2})?|\d{1,6})$/i.test(String(x).trim())))
            .map(x => String(x).trim()));
        }
        continue;
      }
      if (k === 'base') {
        if (val === null) definirMapaFb(out, k, null);
        else if (typeof val === 'string' && val && !ehIdSegredoFb(val)) {
          definirMapaFb(out, k, limparUrlSegredoFb(val));
        }
        continue;
      }
      if (k === 'tags' && Array.isArray(val)) {
        definirMapaFb(out, k, val.filter(x => typeof x === 'string' && x.trim()
          && !ehIdSegredoFb(x.trim())
          && limparUrlSegredoFb(x.trim()) === x.trim())
          .map(x => x.trim().slice(0, 60)));
        continue;
      }
      if (['video', 'capa', 'fundo', 'img', 'u'].includes(k) && typeof val === 'string') {
        if (/^https?:\/\//i.test(val.trim())) definirMapaFb(out, k, limparUrlSegredoFb(val.trim()));
        continue;
      }
      definirMapaFb(out, k, clonarSemSegredosFb(val, prof + 1));
    }
    return out;
  }
  return v;
}
function clonarProfundoFb(v, prof = 0){
  if (typeof v === 'string') return limparUrlSegredoFb(v);
  if (Array.isArray(v)) return prof >= 20 ? [] : v.map(el => clonarProfundoFb(el, prof + 1));
  if (v && typeof v === 'object') {
    if (prof >= 20) return {};
    const out = {};
    for (const [k, val] of Object.entries(v)) definirMapaFb(out, k, clonarProfundoFb(val, prof + 1));
    return out;
  }
  return v;
}
function mapaEntidadesSemSegredosFb(mapa){
  const out = {};
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) return out;
  for (const [id, ent] of Object.entries(mapa)) {
    if (ehIdSegredoFb(id)) continue;
    definirMapaFb(out, id, clonarSemSegredosFb(ent));
  }
  return out;
}
function cfgSemSegredosFb(cfg, meta = null){
  const mapasId = new Set(['destravados', 'travados', 'destravadosId',
    'travadosId', 'removidos', 'banners']);
  const out = {};
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return out;
  const orcamentoDesconhecidosCfg = {restante: 16384};
  for (const [k, v] of Object.entries(cfg)) {
    if (k === 'psnKey' || nomeSegredoFb(k)) continue;
    if (k === 'prioridade') {
      if (v === 'steam' || v === 'psn' || v === 'melhor') definirMapaFb(out, k, v);
      continue;
    }
    if (k === 'ocultos') {
      if (Array.isArray(v)) definirMapaFb(out, k, v.filter(x => (typeof x === 'string' || typeof x === 'number') && !ehIdSegredoFb(String(x))).map(String));
      continue;
    }
    if (k === 'psnWorker') {
      definirMapaFb(out, k, typeof v === 'string' ? limparUrlSegredoFb(v) : '');
      continue;
    }
    if (k === 'banners') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoFb(id) || typeof val !== 'string') continue;
          definirMapaFb(m, id, limparUrlSegredoFb(val));
        }
        definirMapaFb(out, k, m);
      }
      continue;
    }
    if (k === 'removidos') {
      if (Array.isArray(v)) {
        definirMapaFb(out, k, v.filter(x => (typeof x === 'string' || typeof x === 'number') && !ehIdSegredoFb(String(x))).map(String));
      } else if (v && typeof v === 'object') {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoFb(id)) continue;
          const n = Number(val);
          if (Number.isFinite(n) && n > 0) definirMapaFb(m, id, Math.floor(n));
        }
        definirMapaFb(out, k, m);
      }
      continue;
    }
    if (mapasId.has(k)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const m = {};
        for (const [id, val] of Object.entries(v)) {
          if (ehIdSegredoFb(id)) continue;
          definirMapaFb(m, id, clonarSemSegredosFb(val));
        }
        definirMapaFb(out, k, m);
      }
      continue;
    }
    const cl = clonarDesconhecidoFb(v, orcamentoDesconhecidosCfg);
    if (cl === undefined) marcarTruncadaFb(meta, 'conquistasCfg');
    else definirMapaFb(out, k, cl);
  }
  return out;
}
function fontesSemSegredosFb(fontes, meta = null){
  const out = {};
  if (!fontes || typeof fontes !== 'object' || Array.isArray(fontes)) return out;
  const conhecidas = new Set(['tmdb', 'omdb', 'igdb', 'jikan', 'anilist', 'mangadex', 'openlibrary', 'googlebooks']);
  const fonteOk = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(x)
    && !['tostring', 'constructor', 'prototype', 'valueof', 'hasownproperty'].includes(x.toLowerCase())
    && (conhecidas.has(x) || !nomeSegredoFb(x));
  const orcamentoDesconhecidos = {restante: 8192};
  for (const [k, v] of Object.entries(fontes)) {
    if (nomeSegredoFb(k)) continue;
    if (k === 'ordem') {
      /* Tipo errado nao sai cru: ordem so viaja como lista de ids validos. */
      if (Array.isArray(v)) {
        const filtrada = [...new Set(v.filter(fonteOk))];
        if (filtrada.length > 40) marcarTruncadaFb(meta, 'fontes');
        definirMapaFb(out, k, filtrada.slice(0, 40));
      }
      continue;
    }
    if (k === 'on') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const on = {};
        for (const fk of Object.keys(v)) {
          if (!fonteOk(fk)) continue;
          if (Object.keys(on).length >= 64) { marcarTruncadaFb(meta, 'fontes'); break; }
          definirMapaFb(on, fk, !!v[fk]);
        }
        definirMapaFb(out, k, on);
      }
      continue;
    }
    const cl = clonarDesconhecidoFb(v, orcamentoDesconhecidos);
    if (cl === undefined) marcarTruncadaFb(meta, 'fontes');
    else definirMapaFb(out, k, cl);
  }
  return out;
}
/* Ultima trava antes de qualquer set/batch no Firestore. O SDK recusa:
   array dentro de array, undefined, funcao, NaN/Infinity, nome de campo
   reservado (__.*__), vazio ou >1500 bytes, e profundidade >20 — um
   unico campo assim (naoDuplicados legado, campo de versao futura, id
   __x__) derrubava o envio inteiro pra sempre, igual ao nested-arrays.
   Aqui tudo e renomeado/embrulhado de forma REVERSIVEL (nada e dropado
   em silencio) e restaurarDeFirestore desembrulha na leitura:
   - nome reservado/vazio/com marcador: hub-esc~v1~ + encodeURIComponent
   - nome >1500 bytes: campo hub-esc~v1~longo~<hash> com valor
     {hub-esc~v1~nome: original, hub-esc~v1~valor: valor}
   - array aninhado direto: {hub-esc~v1~lista: [...]} (marcador
     inequivoco; {itens:[...]} legitimo nao colide)
   - objeto que ja usa marcador: {hub-esc~v1~obj: {...campos escapados}}
   - profundidade >= 18: {hub-esc~v1~json: "..."} com o original em JSON
   undefined/funcao saem do objeto (null no array), numero nao-finito e
   Date invalida viram null. */
const ESC_PREFIXO_FB = 'hub-esc~v1~';
const _ENC_UTF8_FB = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function bytesTextoFb(texto){
  if (typeof texto === 'string' && !/[^\x00-\x7F]/.test(texto)) return texto.length;
  try { return (_ENC_UTF8_FB || new TextEncoder()).encode(texto).length; }
  catch { return texto.length; }
}
function bytesJsonFb(v){
  try { return bytesTextoFb(JSON.stringify(v) ?? ''); }
  catch { return Infinity; }
}
function codificarNomeCampoFb(k){
  const precisa = k === '' || /^__.*__$/.test(k) || k.startsWith(ESC_PREFIXO_FB)
    || bytesTextoFb(k) > 1500;
  if (!precisa) {
    /* Surrogate solto em nome comum nao vai cru pra fronteira. */
    return {nome: corteBemFormadoFb(k)};
  }
  const bemFormado = typeof k.toWellFormed === 'function'
    ? k.toWellFormed()
    : k.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
  const enc = ESC_PREFIXO_FB + encodeURIComponent(bemFormado);
  if (bytesTextoFb(enc) <= 1400) return {nome: enc};
  let h = 5381;
  for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) >>> 0;
  return {nome: ESC_PREFIXO_FB + 'longo~' + h.toString(36) + '~' + k.length, nomeOriginal: k};
}
function prepararObjetoFirestore(v, prof){
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    const cod = codificarNomeCampoFb(k);
    /* Embrulho de nome longo adiciona um nivel (valor dentro do
       embrulho): a profundidade conta o documento final, nao o local. */
    let cl = prepararParaFirestore(val, prof + (cod.nomeOriginal !== undefined ? 2 : 1));
    if (cl === undefined) continue;
    if (cod.nomeOriginal !== undefined) {
      const embrulho = {};
      definirMapaFb(embrulho, ESC_PREFIXO_FB + 'nome', cod.nomeOriginal);
      definirMapaFb(embrulho, ESC_PREFIXO_FB + 'valor', cl);
      cl = embrulho;
    }
    let nome = cod.nome;
    let sufixo = 2;
    while (Object.hasOwn(out, nome)) nome = cod.nome + '~' + (sufixo++);
    definirMapaFb(out, nome, cl);
  }
  return out;
}
function prepararParaFirestore(v, prof = 0){
  if (typeof v === 'string') return corteBemFormadoFb(v);
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  if (Array.isArray(v)) {
    if (prof >= 15) {
      try { return {[ESC_PREFIXO_FB + 'json']: JSON.stringify(v)}; } catch { return null; }
    }
    return v.map(el => {
      /* Embrulho lista adiciona dois niveis (objeto + array interno);
         perto do teto de profundidade, o marcador json assume direto.
         Rodada 2: sem o json aqui, a paridade prof+2>=18 caia no caminho
         comum e devolvia array dentro de array (invalid-argument em
         todo envio) em profundidade >=9 na secao / >=10 na raiz. */
      if (Array.isArray(el)) {
        if (prof + 2 >= 15) {
          try { return {[ESC_PREFIXO_FB + 'json']: JSON.stringify(el)}; } catch { return null; }
        }
        const embrulho = {};
        definirMapaFb(embrulho, ESC_PREFIXO_FB + 'lista', prepararParaFirestore(el, prof + 2));
        return embrulho;
      }
      const cl = prepararParaFirestore(el, prof + 1);
      return cl === undefined ? null : cl;
    });
  }
  if (v && typeof v === 'object') {
    if (prof >= 15) {
      try { return {[ESC_PREFIXO_FB + 'json']: JSON.stringify(v)}; } catch { return null; }
    }
    const marcadores = [ESC_PREFIXO_FB + 'lista', ESC_PREFIXO_FB + 'obj',
      ESC_PREFIXO_FB + 'nome', ESC_PREFIXO_FB + 'valor', ESC_PREFIXO_FB + 'json'];
    if (Object.keys(v).some(k => marcadores.includes(k))) {
      const embrulho = {};
      definirMapaFb(embrulho, ESC_PREFIXO_FB + 'obj', prepararObjetoFirestore(v, prof + 1));
      return embrulho;
    }
    return prepararObjetoFirestore(v, prof);
  }
  return undefined;
}
/* Leitura: desembrulha tudo que prepararParaFirestore fez. Espelho em
   js/syncmerge.js (restaurarDeFirestoreSync) pra montar o transporte. */
function restaurarDeFirestore(v){
  if (Array.isArray(v)) return v.map(restaurarDeFirestore);
  if (!v || typeof v !== 'object') return v;
  const chaves = Object.keys(v);
  if (chaves.length === 1 && chaves[0] === ESC_PREFIXO_FB + 'lista' && Array.isArray(v[chaves[0]])) {
    return v[chaves[0]].map(restaurarDeFirestore);
  }
  if (chaves.length === 1 && chaves[0] === ESC_PREFIXO_FB + 'obj'
      && v[chaves[0]] && typeof v[chaves[0]] === 'object' && !Array.isArray(v[chaves[0]])) {
    return restaurarDeFirestore(v[chaves[0]]);
  }
  if (chaves.length === 1 && chaves[0] === ESC_PREFIXO_FB + 'json' && typeof v[chaves[0]] === 'string') {
    try { return JSON.parse(v[chaves[0]]); } catch { return null; }
  }
  const out = {};
  const vindosDeEscape = new Set();
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith(ESC_PREFIXO_FB + 'longo~') && val && typeof val === 'object' && !Array.isArray(val)
        && typeof val[ESC_PREFIXO_FB + 'nome'] === 'string'
        && Object.hasOwn(val, ESC_PREFIXO_FB + 'valor')
        && Object.keys(val).length === 2) {
      const nomeOriginal = val[ESC_PREFIXO_FB + 'nome'];
      if (Object.hasOwn(out, nomeOriginal) && !vindosDeEscape.has(nomeOriginal)) continue;
      definirMapaFb(out, nomeOriginal, restaurarDeFirestore(val[ESC_PREFIXO_FB + 'valor']));
      vindosDeEscape.add(nomeOriginal);
      continue;
    }
    let nome = k;
    let escapado = false;
    if (k.startsWith(ESC_PREFIXO_FB)) {
      try { nome = decodeURIComponent(k.slice(ESC_PREFIXO_FB.length)); escapado = true; } catch { nome = k; }
    }
    if (escapado && Object.hasOwn(out, nome) && !vindosDeEscape.has(nome)) continue;
    definirMapaFb(out, nome, restaurarDeFirestore(val));
    if (escapado) vindosDeEscape.add(nome); else vindosDeEscape.delete(nome);
  }
  return out;
}
/* Aviso visivel (Diagnostico) quando o orcamento de bytes trunca ou
   segura algo no envio. Vazio = ultimo envio coube inteiro. */
let syncOrcamentoAviso = '';
const LIMITE_DOC_FIRESTORE = 950 * 1000; // margem sob 1 MiB (serverTimestamp, overhead do SDK)
/* Orcamento global de bytes do documento principal: os tetos por campo
   somados (cfg, colecoes, naoDuplicados, carimbos...) passavam de
   1 MiB e o set era recusado em todo envio, sem aviso. Aqui o payload
   NUNCA passa do limite, truncando/segurando com criterio seguro:
   1. carimbos mais antigos (nao e dado; tombstone por ultimo);
   2. achsStr inline maior (resumo acumulativo fica; lista local do
      outro aparelho nao rebaixa);
   3. campo desconhecido de perfil/fontes/cfg (ausencia e injetada do
      local no outro aparelho, nao vira delecao);
   4. naoDuplicados e subsecoes da cfg omitidas (ausente != vazio na
      leitura: segurar, nao apagar);
   5. secao inteira omitida, da maior pra menor (ausente != vazia).
   Quem segurou dado (passos 3-5) nao avanca a base no envio: a nuvem
   esta atras do local de proposito e a mescla nao pode reverter. */
/* Tamanho como o Firestore conta (nao JSON): nome do campo +1, string
   +1, numero 8 bytes, bool/null 1. Medir JSON subestimava numeros
   pequenos (700 edicoes x 3 x 200 numeros: JSON 871KB, Firestore
   3,38MB) e o set era recusado no modo legado. */
function tamanhoFirestoreFb(v){
  if (v === null || typeof v === 'boolean') return 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'string') return bytesTextoFb(v) + 1;
  if (Array.isArray(v)) {
    let total = 16;
    for (const el of v) total += tamanhoFirestoreFb(el);
    return total;
  }
  if (v && typeof v === 'object') {
    let total = 32;
    for (const [k, val] of Object.entries(v)) {
      total += bytesTextoFb(k) + 1 + tamanhoFirestoreFb(val);
    }
    return total;
  }
  return 1;
}
function aplicarOrcamentoPrincipal(dadosBrutos, limite = LIMITE_DOC_FIRESTORE, optsOrc = {}){
  const dados = dadosBrutos;
  const avisos = [];
  let segurouDados = false;
  let truncou = false;
  /* Medir uma vez e cortar pelo excesso (antes: cabe() re-media o
     documento inteiro a cada candidato — quadratico, 66s nos tetos). */
  /* Conservador: mapa pesado em numeros (carimbos) mede menos no
     tamanho Firestore (numero=8B) que no JSON serializado; usar o
     maior dos dois pra nunca montar documento acima do limite.
     Creditos de corte subestimados so cortam um pouco mais. */
  let bytesJson = 0;
  try { bytesJson = bytesTextoFb(JSON.stringify(dados) || ''); } catch {}
  let excesso = Math.max(tamanhoFirestoreFb(dados), bytesJson) + 32 - limite;
  if (excesso <= 0) return {dados, avisos, segurouDados, truncou};
  const cortar = tamanho => { excesso -= tamanho; };
  const sujosOrc = (optsOrc && optsOrc.sujos instanceof Set) ? optsOrc.sujos : new Set();
  /* Menor secao/campo suficiente pro excesso: excesso de 100B nao
     derruba a colecao de 74KB se outra de 200B resolve. Sem candidato
     suficiente, maior primeiro ate cobrir. */
  const escolherCortes = candidatos => {
    const ordenados = [...candidatos].sort((a, b) => a.tamanho - b.tamanho);
    const suficiente = ordenados.find(c => c.tamanho >= excesso);
    if (suficiente) return [suficiente];
    return ordenados.sort((a, b) => b.tamanho - a.tamanho);
  };
  // 1. Carimbos antigos (tombstone por ultimo), mais antigos primeiro.
  // Tamanho REAL da entrada preparada: nome longo vira embrulho
  // {nome: original, valor} — creditar so o nome curto (~40B) removendo
  // ~16KB nunca zerava o excesso e reduzia o doc ao minimo.
  const carimbos = dados.syncMeta && dados.syncMeta.carimbos;
  if (carimbos && typeof carimbos === 'object') {
    const valorCarimbo = v => (v && typeof v === 'object' && !Array.isArray(v)
      && Object.hasOwn(v, ESC_PREFIXO_FB + 'valor')) ? Number(v[ESC_PREFIXO_FB + 'valor']) || 0
      : Number(v) || 0;
    const entradas = Object.entries(carimbos)
      .map(([c, v]) => ({c, ts: valorCarimbo(v),
        tamanho: tamanhoFirestoreFb(v) + bytesTextoFb(c) + 1, sujo: sujosOrc.has(c)}))
      .sort((a, b) => (a.sujo - b.sujo) || (a.ts - b.ts));
    let removidos = 0, removidosSujos = 0;
    const cortarCarimbo = e => {
      cortar(e.tamanho);
      delete carimbos[e.c];
      removidos++;
      if (e.sujo) removidosSujos++;
    };
    for (const e of entradas) {
      if (excesso <= 0) break;
      if (e.c.endsWith('|__excluido') || e.c.endsWith('|__destrave')) continue;
      cortarCarimbo(e);
    }
    if (excesso > 0) {
      for (const e of entradas) {
        if (excesso <= 0) break;
        if (!Object.hasOwn(carimbos, e.c) || e.c.endsWith('|__destrave')) continue;
        cortarCarimbo(e);
      }
    }
    if (removidos) {
      truncou = true;
      avisos.push(removidos + ' carimbo(s) antigo(s) truncado(s) por tamanho');
    }
    if (removidosSujos) {
      /* Cortar carimbo sujo = nuvem atras de proposito: base nao avanca. */
      segurouDados = true;
      avisos.push(removidosSujos + ' carimbo(s) de edicao nao confirmada segurado(s) por tamanho');
    }
  }
  // 1b. Ordem das listas (auxiliar; segurar nao perde dado)
  if (excesso > 0) {
    const ordens = escolherCortes(['ordemNovos', 'ordemColecoes']
      .filter(k => Array.isArray(dados[k]))
      .map(k => ({k, tamanho: tamanhoFirestoreFb(dados[k]) + bytesTextoFb(k) + 1})))
      .map(c => [c.k, c.tamanho]);
    for (const [k, tamanho] of ordens) {
      if (excesso <= 0) break;
      cortar(tamanho);
      delete dados[k];
      truncou = true;
      segurouDados = true; // ordem nao subiu: base nao avanca, tenta de novo
      avisos.push(k + ' segurada por tamanho');
    }
  }
  // 2. achsStr inline maior primeiro (resumo fica)
  if (excesso > 0 && dados.conquistas && typeof dados.conquistas === 'object') {
    const comLista = escolherCortes(Object.entries(dados.conquistas)
      .filter(([, ent]) => ent && typeof ent.achsStr === 'string')
      .map(([, ent]) => ({ent, tamanho: bytesTextoFb(ent.achsStr) + 1 + 8})))
      .map(c => [c.ent, c.tamanho]);
    let cortadas = 0;
    for (const [ent, tamanho] of comLista) {
      if (excesso <= 0) break;
      cortar(tamanho);
      delete ent.achsStr;
      cortadas++;
    }
    if (cortadas) {
      truncou = true;
      avisos.push('lista de conquistas de ' + cortadas + ' jogo(s) segurada por tamanho (resumo sincronizado)');
    }
  }
  // 3. Desconhecidos de perfil/fontes/cfg e itens de colecoes, maior primeiro
  if (excesso > 0) {
    const conhecidosPorSecao = {
      perfil: new Set(['coresAbas', 'naoDuplicados']),
      fontes: new Set(['ordem', 'on']),
      conquistasCfg: new Set(['ocultos', 'destravados', 'travados', 'destravadosId',
        'travadosId', 'removidos', 'banners', 'psnWorker', 'prioridade'])
    };
    const candidatos = [];
    for (const [secao, conhecidos] of Object.entries(conhecidosPorSecao)) {
      const obj = dados[secao];
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
      for (const k of Object.keys(obj)) {
        if (!conhecidos.has(k)) {
          candidatos.push({obj, secao, k, tamanho: tamanhoFirestoreFb(obj[k]) + bytesTextoFb(k) + 1});
        }
      }
    }
    if (Array.isArray(dados.colecoes)) {
      const colConh = new Set(['id', 'nome', 'itens']);
      for (const col of dados.colecoes) {
        if (!col || typeof col !== 'object') continue;
        for (const k of Object.keys(col)) {
          if (!colConh.has(k)) {
            candidatos.push({obj: col, secao: 'colecoes', k, tamanho: tamanhoFirestoreFb(col[k]) + bytesTextoFb(k) + 1});
          }
        }
      }
    }
    const candidatosOrd = escolherCortes(candidatos);
    let cortados = 0;
    for (const c of candidatosOrd) {
      if (excesso <= 0) break;
      cortar(c.tamanho);
      delete c.obj[c.k];
      cortados++;
    }
    if (cortados) {
      segurouDados = true;
      avisos.push(cortados + ' campo(s) desconhecido(s) segurado(s) por tamanho (ficam neste aparelho)');
    }
  }
  // 4. naoDuplicados + subsecoes da cfg (omitir = segurar), maior primeiro:
  //    nao sacrifica a marca pequena antes do banner gigante.
  if (excesso > 0) {
    const candidatos = [];
    if (dados.perfil && Object.hasOwn(dados.perfil, 'naoDuplicados')) {
      candidatos.push(['perfil', 'naoDuplicados', 'marcas de nao-duplicados seguradas por tamanho']);
    }
    if (dados.conquistasCfg && typeof dados.conquistasCfg === 'object') {
      for (const sub of ['destravados', 'travados', 'destravadosId', 'travadosId',
        'banners', 'removidos', 'ocultos']) {
        if (Object.hasOwn(dados.conquistasCfg, sub)) {
          candidatos.push(['conquistasCfg', sub,
            'conquistasCfg.' + sub + ' segurado por tamanho (fica neste aparelho)']);
        }
      }
    }
    const medidos = escolherCortes(candidatos
      .map(([secao, k, aviso]) => ({secao, k, aviso,
        tamanho: tamanhoFirestoreFb(dados[secao][k]) + bytesTextoFb(k) + 1})))
      .map(c => [c.secao, c.k, c.aviso, c.tamanho]);
    for (const [secao, k, aviso, tamanho] of medidos) {
      if (excesso <= 0) break;
      cortar(tamanho);
      delete dados[secao][k];
      segurouDados = true;
      avisos.push(aviso);
    }
  }
  // Nota: colecoes NUNCA e truncada parcialmente aqui (ausente != vazia):
  // se estourar sozinha, a secao inteira e omitida abaixo com segurouDados=true
  // para nao propagar delecao de membros para o outro aparelho.
  // 5. Secao inteira omitida, maior primeiro (ausente != vazia)
  if (excesso > 0) {
    const secoes = escolherCortes(['colecoes', 'conquistas', 'fontes', 'perfil', 'conquistasCfg',
      'capas', 'edicoes', 'novos']
      .filter(secao => Object.hasOwn(dados, secao))
      .map(secao => ({secao, tamanho: tamanhoFirestoreFb(dados[secao]) + bytesTextoFb(secao) + 1})))
      .map(c => [c.secao, c.tamanho]);
    for (const [secao, tamanho] of secoes) {
      if (excesso <= 0) break;
      cortar(tamanho);
      delete dados[secao];
      segurouDados = true;
      avisos.push('secao ' + secao + ' segurada por tamanho (fica neste aparelho)');
    }
  }
  if (excesso > 0 && dados.syncMeta) {
    cortar(tamanhoFirestoreFb(dados.syncMeta) + 9);
    delete dados.syncMeta;
    truncou = true;
    /* Sem carimbos o outro aparelho nao ve tombstone/destrave: base nao
       avanca (segurou), senao exclusao ressuscita. */
    segurouDados = true;
    avisos.push('carimbos segurados por tamanho');
  }
  if (excesso > 0) {
    const essenciais = new Set(['escalaNotas', 'esquema', 'itensSeparados',
      'conquistasSeparadas', 'rev', 'atualizado']);
    for (const k of Object.keys(dados)) {
      if (!essenciais.has(k)) delete dados[k];
    }
    /* Essencial gigante nao fura o limite: tipo/tamanho validados. */
    if (typeof dados.escalaNotas !== 'number') dados.escalaNotas = 10;
    if (typeof dados.esquema !== 'number') delete dados.esquema;
    for (const k of ['itensSeparados', 'conquistasSeparadas']) {
      if (typeof dados[k] !== 'boolean') delete dados[k];
    }
    if (dados.rev && typeof dados.rev === 'object' && !Array.isArray(dados.rev)) {
      const rev = {};
      if (typeof dados.rev.cli === 'string' && dados.rev.cli.length <= 64) rev.cli = dados.rev.cli;
      if (Number.isFinite(dados.rev.seq)) rev.seq = dados.rev.seq;
      if (Object.keys(rev).length) dados.rev = rev; else delete dados.rev;
    } else if (dados.rev !== undefined) delete dados.rev;
    if (dados.atualizado !== undefined
        && !(typeof dados.atualizado === 'number' && Number.isFinite(dados.atualizado))
        && !(dados.atualizado && typeof dados.atualizado === 'object'
          && tamanhoFirestoreFb(dados.atualizado) <= 64)) {
      delete dados.atualizado;
    }
    segurouDados = true;
    avisos.push('documento principal reduzido ao minimo por tamanho');
    if (tamanhoFirestoreFb(dados) + 32 > limite) {
      for (const k of Object.keys(dados)) if (k !== 'escalaNotas') delete dados[k];
    }
  }
  return {dados, avisos, segurouDados, truncou};
}
const CONQUISTAS_KEY = 'hub-midias-conquistas-v1';
const _achsDecodeCache = new Map();
function decodificarAchs(ent){
  if (!ent || typeof ent !== 'object') return null;
  if (Array.isArray(ent.achs)) return ent.achs;
  const raw = typeof ent.achsStr === 'string' ? ent.achsStr : (typeof ent.achs === 'string' ? ent.achs : '');
  if (!raw) return null;
  if (_achsDecodeCache.has(raw)) return _achsDecodeCache.get(raw);
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      if (_achsDecodeCache.size > 1000) _achsDecodeCache.clear();
      _achsDecodeCache.set(raw, arr);
      return arr;
    }
  } catch {}
  return null;
}
function sanitizarConquistasParaSync(obj, meta = null){
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const toInt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  const out = {};
  let qtdJogos = 0;
  for (const [id, ent] of Object.entries(obj)) {
    if (!ent || typeof ent !== 'object' || Array.isArray(ent)) continue;
    if (ehIdSegredoFb(id)) continue; // id-segredo nao viaja nem como docId reversivel
    if (id.length > 160) { marcarTruncadaFb(meta, 'conquistas'); continue; }
    if (++qtdJogos > 5000) { marcarTruncadaFb(meta, 'conquistas'); break; }
    const item = {
      n: limparUrlSegredoFb(String(ent.n || '')).slice(0, 300),
      tot: toInt(ent.tot),
      done: toInt(ent.done),
      ult: toInt(ent.ult)
    };
    if (ent.online) item.online = 1;
    if (ent.psn) item.psn = 1;
    if (ent.platina) item.platina = 1;
    if (ent.resumoConfirmado) item.resumoConfirmado = 1;
    if (ent.identidadeAdotada) item.identidadeAdotada = 1;
    if (typeof ent.listaRecusada === 'string'
        && /^[0-9]+:[0-9a-f]{16}:[0-9]+:[0-9]+$/.test(ent.listaRecusada)) {
      item.listaRecusada = ent.listaRecusada;
    }
    if (ent.plat) item.plat = limparUrlSegredoFb(String(ent.plat)).slice(0, 40);
    if (ent.svc) item.svc = limparUrlSegredoFb(String(ent.svc)).slice(0, 40);
    if (ent.img && /^https?:\/\//i.test(String(ent.img).trim())) {
      item.img = limparUrlSegredoFb(String(ent.img).trim()).slice(0, 2048);
    }
    let arr = null;
    if (typeof ent.achsStr === 'string' && ent.achsStr.length > 2 && ent.achsStr.length <= 1024 * 1024) {
      try { arr = JSON.parse(ent.achsStr); } catch { arr = null; }
    } else if (Array.isArray(ent.achs) && ent.achs.length) {
      arr = ent.achs;
    }
    if (Array.isArray(arr)) {
      const arrValido = arr.filter(a => Array.isArray(a) && a.length >= 1 && a[0] != null);
      if (arrValido.length > 2000) marcarTruncadaFb(meta, 'conquistas');
      const limpo = arrValido
        .slice(0, 2000)
        .map(a => a.slice(0, 12).map((v, i) => {
          if (typeof v === 'string') {
            if ((i === 2 || i === 3) && /^\s*(?:javascript|data|vbscript):/i.test(v)) return '';
            return limparUrlSegredoFb(corteBemFormadoFb(v.slice(0, i === 0 ? 500 : 2048)));
          }
          if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
          if (typeof v === 'boolean' || v === null) return v;
          return ''; // objeto/aninhado na tupla nao viaja
        }));
      if (limpo.length) {
        /* Identidade unica coalescida: duplicata travada nao apaga
           platina nem infla tot pelo length bruto (auditoria 15). */
        const coalescida = typeof coalescerListaConqSync === 'function'
          ? coalescerListaConqSync(limpo) : limpo;
        const serializada = JSON.stringify(coalescida);
        /* Teto por jogo em BYTES: lista absurda não recria documento
           >1 MiB; o resumo acumulativo (tot/done) fica sem a lista. */
        if (bytesTextoFb(serializada) <= 512 * 1024) item.achsStr = serializada;
        else marcarTruncadaFb(meta, 'conquistas');
        const unicosFb = typeof statsListaConqSync === 'function'
          ? statsListaConqSync(coalescida).tot : coalescida.length;
        item.tot = Math.max(item.tot, unicosFb);
        arr = coalescida;
      } else {
        arr = null;
      }
    }
    /* Mesma decisao das outras vias quando syncmerge ja carregou; na
       carga inicial (firebase antes de syncmerge) vale o teto acima e
       mapa/mescla curam na leitura. */
    if (typeof decisaoConquistaSync === 'function') {
      const decFb = decisaoConquistaSync(item, item.achsStr && Array.isArray(arr) && arr.length ? arr : null);
      item.tot = decFb.tot;
      item.done = decFb.done;
      if (decFb.platina) item.platina = 1; else delete item.platina;
      if (decFb.resumoConfirmado) item.resumoConfirmado = 1; else delete item.resumoConfirmado;
    } else if (item.tot > 0 && item.done > item.tot) {
      item.done = item.tot;
    }
    preservarDesconhecidosFb(ent, item,
      new Set(['n', 'tot', 'done', 'ult', 'online', 'psn', 'platina', 'resumoConfirmado', 'listaRecusada', 'identidadeAdotada', 'plat', 'svc', 'img', 'achs', 'achsStr']), 4096, meta, 'conquistas');
    definirMapaFb(out, id, item);
  }
  return out;
}
const rawConqSyncInit = lerJSON(CONQUISTAS_KEY, {});
let conquistasSync = sanitizarConquistasParaSync(rawConqSyncInit);
if (rawConqSyncInit && typeof rawConqSyncInit === 'object' && !Array.isArray(rawConqSyncInit) && Object.values(rawConqSyncInit).some(v => v && Array.isArray(v.achs))) {
  gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
}
const CONQ_CFG_KEY = 'hub-midias-conq-cfg-v1';
function normalizarChaves(v){
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const out = {};
  for (const k of ['tmdb', 'igdbId', 'igdbTok', 'proxyIgdb', 'omdb', 'sgdb', 'rawg']) {
    const val = typeof o[k] === 'string' ? o[k].trim() : '';
    if (val) out[k] = val;
  }
  return out;
}
/* Sanitiza a cfg de conquistas (entrada de sync/backup/carga local):
   mapas por jogo com hasOwn/defineProperty (id 'toString'/'__proto__'
   não some nem é tratado como removido), valores numéricos finitos,
   tetos de quantidade/tamanho e campo desconhecido preservado com teto. */
function normalizarConqCfg(v, meta = null){
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const ehObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  /* appId vazio/reservado (__x__, __proto__) e preservado: quem escapa
     o nome de campo e a fronteira, de forma reversivel. */
  const idOk = k => typeof k === 'string' && k.length <= 160 && !ehIdSegredoFb(k);
  const banners = {};
  let bytesBanners = 0;
  if (ehObj(o.banners)) {
    let n = 0;
    for (const [k, u] of Object.entries(o.banners)) {
      const val = typeof u === 'string' ? u.trim() : '';
      if (!idOk(k) || !/^https?:\/\//i.test(val) || val.length > 2048) continue;
      if (++n > 2000 || (bytesBanners += k.length + val.length) > 128 * 1024) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
      definirMapaFb(banners, k, limparUrlSegredoFb(val));
    }
  }
  const mapaNumerico = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let n = 0;
    for (const [k, val] of Object.entries(raw)) {
      if (!idOk(k)) continue;
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) continue;
      if (++n > 5000) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
      definirMapaFb(out, k, Math.floor(num));
    }
    return out;
  };
  /* Chave de identidade embutida: destravados/travados também carregam a
     marca como chave não-numérica "id~<identidade codificada>". O código
     antigo (-22) repassa destravados/travados crus na normalização e na
     mescla, mas DESCARTA destravadosId/travadosId (campos que ele não
     conhece) — sem a cópia embutida, um aparelho antigo sincronizando
     apagava a identidade e a re-migração por índice podia fixar a marca
     na conquista errada se a lista reordenou no meio. */
  const identDeChaveEmbutida = k => {
    if (typeof k !== 'string' || !k.startsWith('id~')) return '';
    let ident = '';
    try { ident = decodeURIComponent(k.slice(3)).trim().toLowerCase(); } catch { return ''; }
    return (ident && ident.length <= 160 && !/[\s|]/.test(ident)) ? ident : '';
  };
  const chaveEmbutidaDeIdent = ident => 'id~' + encodeURIComponent(ident);
  const mapaAninhado = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let nApps = 0, nTotal = 0;
    for (const [appId, sub] of Object.entries(raw)) {
      if (!idOk(appId) || !ehObj(sub)) continue;
      if (++nApps > 2000) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
      const subOut = {};
      for (const [idx, val] of Object.entries(sub)) {
        let chave = '';
        if (/^\d{1,6}$/.test(idx)) chave = idx;
        else {
          const ident = identDeChaveEmbutida(idx);
          if (!ident) continue;
          chave = chaveEmbutidaDeIdent(ident);
        }
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) continue;
        if (++nTotal > 20000) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
        const atual = Object.hasOwn(subOut, chave) ? subOut[chave] : 0;
        definirMapaFb(subOut, chave, Math.max(atual, Math.floor(num)));
      }
      if (Object.keys(subOut).length) definirMapaFb(out, appId, subOut);
    }
    return out;
  };
  /* Overrides por identidade (a[8]): chave e o api_name/trophyId em
     minusculas, sem espacos nem '|' (caminho de carimbo), com tetos. */
  const mapaAninhadoId = raw => {
    const out = {};
    if (!ehObj(raw)) return out;
    let nApps = 0, nTotal = 0;
    for (const [appId, sub] of Object.entries(raw)) {
      if (!idOk(appId) || !ehObj(sub)) continue;
      if (++nApps > 2000) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
      const subOut = {};
      for (const [ident, val] of Object.entries(sub)) {
        if (ident.length > 160 || /[\s|]/.test(ident) || ehIdSegredoFb(ident)) continue;
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) continue;
        if (++nTotal > 20000) { marcarTruncadaFb(meta, 'conquistasCfg'); break; }
        definirMapaFb(subOut, ident.toLowerCase(), Math.floor(num));
      }
      if (Object.keys(subOut).length) definirMapaFb(out, appId, subOut);
    }
    return out;
  };
  const psnWorker = typeof urlWorkerSegura === 'function'
    ? urlWorkerSegura(o.psnWorker)
    : ((typeof o.psnWorker === 'string' && (/^https:\/\//i.test(o.psnWorker.trim()) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(o.psnWorker.trim()))) ? o.psnWorker.trim().replace(/\/+$/, '') : '');
  const psnKey = typeof o.psnKey === 'string' ? o.psnKey.trim() : '';
  const prioRaw = String(o.prioridade || 'steam');
  const prioridade = (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam';
  const out = {
    ocultos: Array.isArray(o.ocultos)
      ? (() => {
          const lista = [...new Set(o.ocultos.map(x => String(x)).filter(idOk))].sort();
          if (lista.length > 5000) marcarTruncadaFb(meta, 'conquistasCfg');
          return lista.slice(0, 5000);
        })() : [],
    destravados: mapaAninhado(o.destravados),
    travados: mapaAninhado(o.travados),
    destravadosId: mapaAninhadoId(o.destravadosId),
    travadosId: mapaAninhadoId(o.travadosId),
    removidos: mapaNumerico(o.removidos),
    banners,
    psnWorker,
    psnKey,
    prioridade
  };
  /* Sincroniza os dois formatos da marca por identidade (embutida em
     destravados/travados × destravadosId/travadosId): quem só tem um
     formato ganha o outro — inclusive marca antiga só com Id, que passa
     a viajar também no formato que o aparelho antigo repassa, e marca
     que voltou de um aparelho antigo sem os campos Id, que recupera o
     Id sem depender do índice. */
  {
    let totalMarcas = 0;
    for (const campo of ['destravados', 'travados', 'destravadosId', 'travadosId']) {
      for (const sub of Object.values(out[campo])) totalMarcas += Object.keys(sub).length;
    }
    const subDe = (campo, appId) => {
      if (!Object.hasOwn(out[campo], appId)) definirMapaFb(out[campo], appId, {});
      return out[campo][appId];
    };
    const unirPar = (campoIdx, campoId) => {
      const apps = new Set([...Object.keys(out[campoIdx]), ...Object.keys(out[campoId])]);
      for (const appId of apps) {
        const subIdx = Object.hasOwn(out[campoIdx], appId) ? out[campoIdx][appId] : {};
        const subId = Object.hasOwn(out[campoId], appId) ? out[campoId][appId] : {};
        for (const [chave, val] of Object.entries(subIdx)) {
          const ident = identDeChaveEmbutida(chave);
          if (!ident || Object.hasOwn(subId, ident)) continue;
          if (++totalMarcas > 40000) { marcarTruncadaFb(meta, 'conquistasCfg'); return; }
          definirMapaFb(subDe(campoId, appId), ident, val);
        }
        for (const [ident, val] of Object.entries(subId)) {
          const chave = chaveEmbutidaDeIdent(ident);
          if (Object.hasOwn(subIdx, chave)) continue;
          if (++totalMarcas > 40000) { marcarTruncadaFb(meta, 'conquistasCfg'); return; }
          definirMapaFb(subDe(campoIdx, appId), chave, val);
        }
      }
    };
    unirPar('destravados', 'destravadosId');
    unirPar('travados', 'travadosId');
    /* Conflito destravado x travado na mesma identidade nao e apagado
       aqui (normalizar nao destroi marca): a leitura da precedencia ao
       travado, e o toggle manual limpa o lado oposto ao decidir. */
    for (const campo of ['destravados', 'travados', 'destravadosId', 'travadosId']) {
      for (const appId of Object.keys(out[campo])) {
        if (!Object.keys(out[campo][appId]).length) delete out[campo][appId];
      }
    }
  }
  preservarDesconhecidosFb(o, out,
    new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']), 16384, meta, 'conquistasCfg');
  return out;
}
const PSN_ORIGIN_KEY = 'hub-psn-key-origin-v1';
function origemWorkerLocal(raw){
  if (typeof origemWorkerSegura === 'function') return origemWorkerSegura(raw);
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https:\/\//i.test(s) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/.*)?$/i.test(s)) return '';
  if (typeof URL === 'function') {
    try { return new URL(s).origin.toLowerCase(); } catch { return ''; }
  }
  const m = /^(https?:\/\/[^/?#@\s]+)/i.exec(s);
  return m ? m[1].toLowerCase() : '';
}
/* Estado da origem confirmada do Worker:
   - chave ausente no localStorage = legado (nunca confirmado; migra uma vez);
   - '__pendente__' = origem limpa de propósito (Worker trocado via
     sync/backup, desconexão) aguardando confirmação manual — NUNCA
     auto-confirma no boot;
   - URL de origem = confirmada pelo Pedro. */
const PSN_ORIGIN_PENDENTE = '__pendente__';
let psnKeyOrigemConfirmada = '';
try { psnKeyOrigemConfirmada = (localStorage.getItem(PSN_ORIGIN_KEY) || '').trim().toLowerCase(); } catch {}
function obterOrigemConfirmadaWorker(){
  let orig = '';
  try { orig = (localStorage.getItem(PSN_ORIGIN_KEY) || '').trim().toLowerCase(); } catch {}
  const v = orig || psnKeyOrigemConfirmada || '';
  return v === PSN_ORIGIN_PENDENTE ? '' : v;
}
function definirOrigemConfirmadaWorker(url){
  const orig = url ? origemWorkerLocal(url) : '';
  psnKeyOrigemConfirmada = orig;
  try {
    if (orig) localStorage.setItem(PSN_ORIGIN_KEY, orig);
    else localStorage.removeItem(PSN_ORIGIN_KEY);
  } catch {}
  return orig;
}
function definirOrigemPendenteWorker(){
  psnKeyOrigemConfirmada = PSN_ORIGIN_PENDENTE;
  try { localStorage.setItem(PSN_ORIGIN_KEY, PSN_ORIGIN_PENDENTE); } catch {}
}
function workerConfirmadoParaChaves(urlAlvo){
  const origAlvo = origemWorkerLocal(urlAlvo || (typeof conquistasCfg !== 'undefined' && conquistasCfg?.psnWorker) || '');
  const origConf = obterOrigemConfirmadaWorker();
  return !!(origAlvo && origConf && origAlvo === origConf);
}
let conquistasCfg = normalizarConqCfg(lerJSON(CONQ_CFG_KEY, null));
if (!conquistasCfg.psnKey) {
  try {
    const kLoc = (localStorage.getItem('hub-psn-key-v1') || '').trim();
    if (kLoc) {
      conquistasCfg.psnKey = kLoc;
      gravarJSON(CONQ_CFG_KEY, conquistasCfg);
    }
  } catch {}
}
{
  let origemSalva = null;
  try { origemSalva = localStorage.getItem(PSN_ORIGIN_KEY); } catch {}
  if (origemSalva === null && conquistasCfg.psnWorker) {
    /* Nunca auto-confirmar: origem ausente pode ser legado pre-protecao
       OU localStorage limpo com cfg+psnKey no IndexedDB (origem trocada
       na nuvem auto-confirmaria e receberia as chaves). Pendente ate o
       Pedro confirmar nas configuracoes — uma vez. */
    definirOrigemPendenteWorker();
  }
}
SYNC_KEYS_LIST = [EDICOES_KEY, NOVOS_KEY, CAPAS_KEY, FONTES_KEY, PERFIL_KEY, COLECOES_KEY, CONQUISTAS_KEY, CONQ_CFG_KEY];
/* Sincronização segura (js/syncmerge.js): base = última versão comum aos
   aparelhos; carimbos = horário de cada edição por campo. Chaves de API e
   a chave do Worker PSN NÃO sincronizam: ficam só neste aparelho. */
const SYNC_BASE_KEY = 'hub-sync-base-v1';
const SYNC_BASE_CFG_KEY = 'hub-sync-base-conqcfg-v1';
const SYNC_META_KEY = 'hub-sync-carimbos-v1';
const SYNC_UID_KEY = 'hub-sync-uid-v1';
const CONFLITOS_KEY = 'hub-sync-conflitos-v1';
const RELOGIO_KEY = 'hub-sync-relogio-v1';
const MAX_RELOGIO_OFFSET = 10 * 60 * 1000;
/* Histórico de conflitos: só os últimos 30 dias (e no máximo 50).
   Registro sem data válida expira na hora — aviso velho não fica pra sempre. */
const CONFLITOS_MAX_IDADE_MS = 30 * 24 * 60 * 60 * 1000;
function podarConflitos(lista, agora){
  const corte = (Number.isFinite(agora) ? agora : Date.now()) - CONFLITOS_MAX_IDADE_MS;
  return (Array.isArray(lista) ? lista : [])
    .filter(c => c && Number.isFinite(Number(c.em)) && Number(c.em) > corte)
    .slice(-50);
}
function registrarConflitos(novosConflitos){
  /* Repetido identico (ex.: envio bloqueado tentando de novo) nao registra
     de novo: nao expulsa conflito real do teto de 50 nem renova o prazo. */
  const chave = c => [c.caminho, c.vencedor, JSON.stringify(c.local ?? null),
    JSON.stringify(c.remoto ?? null)].join('|');
  const vistos = new Set(syncConflitos.map(chave));
  const unicos = (novosConflitos || []).filter(c => c && !vistos.has(chave(c)));
  /* Expira por DETECCAO, nao pela edicao: conflito detectado hoje de
     edicao antiga (>30d) sumia antes de o usuario ver. */
  const detectados = unicos.map(c => ({...c, emEdicao: c.em, em: agoraSync()}));
  syncConflitos = podarConflitos([...syncConflitos, ...detectados], agoraSync());
}
const lerObjSync = (k, padrao) => {
  const v = typeof lerJSONEsperado === 'function' ? lerJSONEsperado(k, padrao, 'objeto-ou-nulo') : lerJSON(k, padrao);
  return (v && typeof v === 'object' && !Array.isArray(v)) ? v : padrao;
};
let syncBase = lerObjSync(SYNC_BASE_KEY, null);
let syncBaseConqCfg = lerObjSync(SYNC_BASE_CFG_KEY, null);
let syncCarimbos = lerObjSync(SYNC_META_KEY, {});
let syncConflitos = podarConflitos(typeof lerJSONEsperado === 'function'
  ? lerJSONEsperado(CONFLITOS_KEY, [], 'array') : lerJSON(CONFLITOS_KEY, []));
/* Âncora de pico da guarda de encolhimento (anti-salami): maior tamanho
   conhecido de cada seção. Chave pequena, só neste aparelho. */
const GUARDA_PICOS_KEY = 'hub-guarda-picos-v1';
let guardaPicos = lerObjSync(GUARDA_PICOS_KEY, {});
function gravarGuardaPicos(novosPicos){
  if (!novosPicos || typeof novosPicos !== 'object') return;
  const limpos = {};
  for (const [k, v] of Object.entries(novosPicos)) {
    if (k.length > 100) continue;
    /* Assinaturas dos perdidos ja contados (anti-salami idempotente) e
       timestamps acumulados de ritmo humano das fatias. */
    if ((k.endsWith('#perdidosIds') || k.endsWith('#ids') || k.endsWith('#ts')) && typeof v === 'string' && v.length <= 65536) {
      limpos[k] = v;
      continue;
    }
    const n = Math.floor(Number(v));
    if (Number.isFinite(n) && n > 0) limpos[k] = n;
  }
  if (JSON.stringify(limpos) === JSON.stringify(guardaPicos)) return;
  guardaPicos = limpos;
  try { gravarRawLocal(GUARDA_PICOS_KEY, JSON.stringify(guardaPicos)); } catch {}
}
gravarRawLocal(CONFLITOS_KEY, JSON.stringify(syncConflitos));
let relogioOffset = Number(lerJSON(RELOGIO_KEY, 0)) || 0;
if (Math.abs(relogioOffset) > MAX_RELOGIO_OFFSET) {
  relogioOffset = 0;
  gravarRawLocal(RELOGIO_KEY, '0');
}
const agoraSync = () => Date.now() + relogioOffset;
{ // poda e saneamento de carimbos (inclui truncar carimbos no futuro)
  const agoraLim = agoraSync();
  const tetoFuturo = agoraLim + MAX_RELOGIO_OFFSET;
  const entradas = Object.entries(syncCarimbos)
    /* Carimbos de novos (titulo/categoria/base e __adicionado) sao
       prova de renomeio/readicao: descartar no boot fazia item
       readicionado offline morrer pro tombstone velho ao recarregar
       antes de sincronizar, e renomeio confirmado reverter. */
    .filter(([c, ts]) => Number.isFinite(Number(ts)) && Number(ts) > 0)
    .map(([c, ts]) => [c, Number(ts) > tetoFuturo ? agoraLim : Number(ts)]);
  entradas.sort((a, b) => b[1] - a[1]);
  if (entradas.length > 3000) {
    let sujosBoot = new Set();
    try { sujosBoot = carimbosSujosFb(); } catch {}
    const manter = entradas.filter(([k]) => sujosBoot.has(k) || k.endsWith('|__destrave'));
    const resto = entradas.filter(([k]) => !sujosBoot.has(k) && !k.endsWith('|__destrave'));
    syncCarimbos = Object.fromEntries([...manter, ...resto.slice(0, Math.max(0, 3000 - manter.length))]);
  } else {
    syncCarimbos = Object.fromEntries(entradas);
  }
}
function dadosLocaisSync(){
  const estado = {edicoes, novos, capas, colecoes, perfil, fontes: configFontes};
  try { return structuredClone(estado); }
  catch { return JSON.parse(JSON.stringify(estado)); }
}
let syncUltimoLocal = dadosLocaisSync();
function snapshotCfgSync(){
  return JSON.parse(JSON.stringify(cfgSemSegredosFb(conquistasCfg)));
}
let syncUltimoCfg = snapshotCfgSync();
let conqCfgEditadoLocalmente = false;
function mapaValoresSync(){
  return {
    [EDICOES_KEY]: () => edicoes,
    [NOVOS_KEY]: () => novos,
    [CAPAS_KEY]: () => capas,
    [FONTES_KEY]: () => configFontes,
    [PERFIL_KEY]: () => perfil,
    [COLECOES_KEY]: () => colecoes,
    [CONQUISTAS_KEY]: () => conquistasSync,
    [CONQ_CFG_KEY]: () => conquistasCfg
  };
}
/* INV-2: a base de sync só avança depois que os dados locais estão
   persistidos de verdade. Chave fora do mapa (fundos, prefs, registros…)
   não trava a base nem o retry, mas a marca dela NUNCA é esquecida sem
   regravar com sucesso (auditoria 9): o aviso só some quando a chave
   persiste de verdade. */
function confirmarPersistenciaDadosLocais(){
  if (typeof chavesNaoPersistidas !== 'function') return true;
  const mapaValores = mapaValoresSync();
  suspenderAgendamentoEnvio = true;
  try {
    for (const k of chavesNaoPersistidas()) {
      if (Object.hasOwn(mapaValores, k)) {
        if (gravarJSON(k, mapaValores[k]()) === false) return false;
      }
      // Fora do mapa: mantém a marca; quem regrava é a versão async
      // (persistenciaRegravarFalhas, a partir do cache da camada).
    }
  } finally { suspenderAgendamentoEnvio = false; }
  return !chavesNaoPersistidas().some(k => Object.hasOwn(mapaValores, k));
}
/* Versão que espera a confirmação assíncrona do IndexedDB: regrava o que
   falhou, espera as transações commitarem e confere de novo. É esta que
   o envio e a aplicação do remoto usam antes de avançar a base — reload
   no meio não reverte edição sincronizada porque a base persistida nunca
   passa na frente dos dados persistidos. Sem commit confirmado, devolve
   false SEMPRE (INV-2 também no degradado: marca esquecida por qualquer
   caminho não vira confirmação falsa). */
function limparErroQuotaSync(){
  if (typeof syncUltimoErro !== 'undefined' && /cheio|persist/i.test(syncUltimoErro)) syncUltimoErro = '';
}
async function confirmarPersistenciaDadosLocaisAsync(){
  const mapaValores = mapaValoresSync();
  const chavesMapa = Object.keys(mapaValores);
  const foraDoMapa = () => (typeof chavesNaoPersistidas === 'function'
    ? chavesNaoPersistidas().filter(k => !Object.hasOwn(mapaValores, k)) : []);
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    confirmarPersistenciaDadosLocais();
    if (typeof persistenciaConfirmar !== 'function') {
      // Sem camada: escrita síncrona no localStorage; a marca é a prova.
      // Com marcador e sem camada, nada confirma (dados no IDB).
      if (typeof persistenciaAusenteComMarcador === 'function' && persistenciaAusenteComMarcador()) return false;
      return confirmarPersistenciaDadosLocais();
    }
    const ok = await persistenciaConfirmar(chavesMapa);
    const pendentesMapa = typeof chavesNaoPersistidas === 'function'
      ? chavesNaoPersistidas().filter(k => Object.hasOwn(mapaValores, k)) : [];
    if (ok && !pendentesMapa.length) {
      // Dados de sync confirmados. Chaves fora do mapa ganham uma
      // regravação a partir do cache: se persistirem, o aviso some;
      // se não, a marca e o aviso ficam (sem travar a base).
      if (foraDoMapa().length && typeof persistenciaRegravarFalhas === 'function') {
        await persistenciaRegravarFalhas(foraDoMapa()).catch(() => false);
      }
      limparErroQuotaSync();
      return true;
    }
    if (!pendentesMapa.length && !ok) {
      // Escrita em voo falhou sem marcar (ex.: valor trocou no meio, ou a
      // marca foi esquecida): regrava tudo do mapa e confirma de novo.
      suspenderAgendamentoEnvio = true;
      try { chavesMapa.forEach(k => gravarJSON(k, mapaValores[k]())); }
      finally { suspenderAgendamentoEnvio = false; }
      continue;
    }
  }
  return false;
}
const CHAVES_SYNC_LOCAL = () => [SYNC_BASE_KEY, SYNC_BASE_CFG_KEY, SYNC_META_KEY, CONFLITOS_KEY];
function mensagemErroSyncLocal(){
  if (typeof persistenciaErroAtual === 'function' && persistenciaErroAtual()) {
    return persistenciaErroAtual();
  }
  if (typeof mensagemBloqueioSyncLocal === 'function'
      && typeof persistenciaBloqueiaSyncLocal === 'function' && persistenciaBloqueiaSyncLocal()) {
    return mensagemBloqueioSyncLocal();
  }
  return 'Armazenamento local cheio. Estado de sincronização não salvo.';
}
/* Estado de sync (base + baseCfg + carimbos + conflitos) numa transação
   só, criada depois que o dado sincronizado commitou: carimbo nunca
   commita sem o dado e nunca fica metade novo metade velho. */
function gravarSyncLocal(opts){
  const apenasCarimbos = !!(opts && opts.somenteCarimbos);
  const chavesSync = apenasCarimbos ? [SYNC_META_KEY] : CHAVES_SYNC_LOCAL();
  const antes = chavesSync.map(k => {
    try { return [k, lerRawLocal(k)]; } catch { return [k, null]; }
  });
  let valores;
  if (apenasCarimbos) {
    valores = { [SYNC_META_KEY]: JSON.stringify(syncCarimbos) };
  } else {
    syncConflitos = podarConflitos(syncConflitos, agoraSync());
    valores = {
      [SYNC_BASE_KEY]: JSON.stringify(syncBase),
      [SYNC_BASE_CFG_KEY]: JSON.stringify(syncBaseConqCfg),
      [SYNC_META_KEY]: JSON.stringify(syncCarimbos),
      [CONFLITOS_KEY]: JSON.stringify(syncConflitos)
    };
  }
  const ok = typeof gravarVariosRawLocal === 'function'
    ? gravarVariosRawLocal(valores, {aposDados: true})
    : chavesSync.every(k => gravarRawLocal(k, valores[k]) !== false);
  if (!ok) {
    // No IndexedDB a recusa é antes de enfileirar (modo erro/outra aba):
    // nada foi gravado, sem rollback. No localStorage a escrita é uma a
    // uma: volta tudo ao estado anterior, nunca metade/metade.
    const noIdb = typeof persistenciaModo === 'function'
      && (persistenciaModo() === 'indexeddb' || persistenciaModo() === 'erro');
    if (!noIdb && !(typeof persistenciaAusenteComMarcador === 'function' && persistenciaAusenteComMarcador())) {
      const rollback = {};
      antes.forEach(([k, oldV]) => { rollback[k] = oldV; });
      if (typeof gravarVariosRawLocal === 'function') gravarVariosRawLocal(rollback);
      else antes.forEach(([k, oldV]) => {
        if (oldV === null) removerRawLocal(k);
        else gravarRawLocal(k, oldV);
      });
    }
    if (typeof registrarErroApp === 'function') registrarErroApp('sync-storage', new Error('falha ao gravar estado de sync'));
    if (typeof syncUltimoErro !== 'undefined') syncUltimoErro = mensagemErroSyncLocal();
    return false;
  }
  return true;
}
/* gravarSyncLocal + confirmação da escrita (IndexedDB). Quem avança a
   base usa esta: se a transação falhar, volta o estado anterior no
   armazenamento e devolve false pra quem chamou reverter em memória. */
async function gravarSyncLocalConfirmado(){
  const chavesSync = CHAVES_SYNC_LOCAL();
  const antes = chavesSync.map(k => {
    try { return [k, lerRawLocal(k)]; } catch { return [k, null]; }
  });
  if (!gravarSyncLocal()) return false;
  if (typeof persistenciaConfirmar !== 'function') {
    // Sem camada e com marcador: nada confirma. Sem marcador, a escrita
    // síncrona no localStorage já é a confirmação.
    return !(typeof persistenciaAusenteComMarcador === 'function' && persistenciaAusenteComMarcador());
  }
  const ok = await persistenciaConfirmar(chavesSync);
  if (ok) { limparErroQuotaSync(); return true; }
  const rollback = {};
  antes.forEach(([k, oldV]) => { rollback[k] = oldV; });
  if (typeof gravarVariosRawLocal === 'function') gravarVariosRawLocal(rollback);
  else antes.forEach(([k, oldV]) => {
    if (oldV === null) removerRawLocal(k);
    else gravarRawLocal(k, oldV);
  });
  await persistenciaConfirmar(chavesSync).catch(() => false);
  if (typeof syncUltimoErro !== 'undefined') syncUltimoErro = mensagemErroSyncLocal();
  return false;
}
function registrarCarimbosLocais(){
  if (typeof syncCarimbar !== 'function') return;
  const atualLocal = dadosLocaisSync();
  /* Carimbo nasce da AÇÃO de edição: só o passo syncUltimoLocal -> atual é
     carimbado (tombstones de exclusões feitas uma a uma acumulam e cobrem a
     guarda). Queda brusca num passo só (metade ou mais, zerar com >=2, ou
     20+ de uma vez) não cunha tombstone nem carimbo em massa: é
     indistinguível de corrupção, e quem decide é o destrave no envio.
     Nunca carimbar contra {}. Apagar o último item/coleção (1->0) é uso
     normal: cunha tombstone e não pede destrave. */
  const prev = syncUltimoLocal || syncBase || atualLocal;
  const baseCarimbo = {...prev};
  const ehBrusca = (qP, qA, ajustes = false) =>
    (qP >= 3 && qA <= Math.floor(qP / 2) && (qP - qA) >= 2)
    || (qA === 0 && (ajustes ? qP >= 1 : qP >= 2))
    || (qP - qA) >= 20;
  /* Âncora de pico: aqui só cresce com a seção. Quem decide reancorar é a
     guarda no envio/recebimento, pelo ritmo dos tombstones (passo pequeno
     acompanhando a base, momentos distintos/dias, ou destrave confirmado)
     — reancorar no cruzamento da metade sem olhar o histórico deixava
     fatia salami + passos pequenos anularem o pico. */
  const atualizarPico = (chave, qP, qA) => {
    const pico = guardaPicos[chave] || 0;
    if (qA > pico) gravarGuardaPicos({...guardaPicos, [chave]: qA});
  };
  if (typeof contarSecoesDados === 'function') {
    const cPrev = contarSecoesDados(prev);
    const cAtual = contarSecoesDados(atualLocal);
    for (const secao of ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']) {
      const qP = cPrev[secao], qA = cAtual[secao];
      if (ehBrusca(qP, qA, secao === 'perfil' || secao === 'fontes')) {
        baseCarimbo[secao] = atualLocal[secao] ?? (secao === 'colecoes' || secao === 'novos' ? [] : {});
      }
      atualizarPico(secao, qP, qA);
    }
  }
  syncCarimbos = syncCarimbar(baseCarimbo, atualLocal, agoraSync(), syncCarimbos, prev);
  /* Reordenar a lista e edicao: carimbo proprio decide a ordem na
     mescla (a ordem viaja em ordemNovos/ordemColecoes do principal). */
  const ordemMudouMesmoConjunto = (listaA, listaB, campo) => {
    const a = Array.isArray(listaA) ? listaA : [], b = Array.isArray(listaB) ? listaB : [];
    if (a === b || a.length !== b.length) return false;
    let igualIdx = true;
    for (let i = 0; i < a.length; i++) {
      const ia = String(a[i] && (Object.hasOwn(a[i], campo) ? a[i][campo] : a[i].id));
      const ib = String(b[i] && (Object.hasOwn(b[i], campo) ? b[i][campo] : b[i].id));
      if (ia !== ib) { igualIdx = false; break; }
    }
    if (igualIdx) return false;
    const setA = new Set();
    for (let i = 0; i < a.length; i++) setA.add(String(a[i] && (Object.hasOwn(a[i], campo) ? a[i][campo] : a[i].id)));
    for (let i = 0; i < b.length; i++) {
      if (!setA.has(String(b[i] && (Object.hasOwn(b[i], campo) ? b[i][campo] : b[i].id)))) return false;
    }
    return true;
  };
  if (ordemMudouMesmoConjunto(prev.novos, atualLocal.novos, 'key')) {
    syncCarimbos['perfil||__ordemNovos'] = agoraSync();
  }
  if (ordemMudouMesmoConjunto(prev.colecoes, atualLocal.colecoes, 'id')) {
    syncCarimbos['perfil||__ordemColecoes'] = agoraSync();
  }
  syncUltimoLocal = atualLocal;
  /* Marcas da cfg apagadas uma a uma cunham tombstones (como novos/colecoes)
     e a limpeza sincroniza sem travar nem ressuscitar. Queda brusca numa
     subseção não cunha: quem decide é o destrave no envio. */
  if (typeof carimbarCfgExcluidos === 'function' && typeof contarSubCfg === 'function') {
    const atualCfg = snapshotCfgSync();
    const cPrevCfg = contarSubCfg(syncUltimoCfg);
    const cAtualCfg = contarSubCfg(atualCfg);
    const subs = ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'];
    subs.forEach(sub => atualizarPico('conquistasCfg.' + sub, cPrevCfg[sub], cAtualCfg[sub]));
    const subsIncrementais = subs.filter(sub => !ehBrusca(cPrevCfg[sub], cAtualCfg[sub]));
    if (subsIncrementais.length) {
      syncCarimbos = carimbarCfgExcluidos(syncUltimoCfg, atualCfg, agoraSync(), syncCarimbos, subsIncrementais);
      if (typeof carimbarCfgAdicionados === 'function') {
        syncCarimbos = carimbarCfgAdicionados(syncUltimoCfg, atualCfg, agoraSync(), syncCarimbos, subsIncrementais);
      }
    }
    syncUltimoCfg = atualCfg;
  }
  gravarSyncLocal({somenteCarimbos: true});
}
function syncImportacaoConcluida(tsImport, opts = {}){
  const ts = (Number.isFinite(tsImport) && tsImport > 0) ? Math.min(tsImport, agoraSync()) : 1;
  const atualLocal = dadosLocaisSync();
  const mapaAtual = typeof syncAchatar === 'function' ? syncAchatar(atualLocal) : null;
  const mapaPrev = (syncUltimoLocal && typeof syncAchatar === 'function') ? syncAchatar(syncUltimoLocal) : null;
  const carPreservados = {};
  if (mapaAtual && mapaPrev && typeof syncIgual === 'function') {
    Object.entries(syncCarimbos || {}).forEach(([c, v]) => {
      const nv = Number(v);
      if (!(nv > 0) || c.endsWith('|__destrave')) return;
      if (mapaAtual.has(c) && syncIgual(mapaPrev.get(c), mapaAtual.get(c))) carPreservados[c] = nv;
    });
  }
  syncCarimbos = typeof syncCarimbar === 'function'
    ? syncCarimbar(syncBase || {}, atualLocal, ts, carPreservados, syncUltimoLocal || null)
    : {};
  ['edicoes', 'capas'].forEach(sec => {
    const bSec = syncBase?.[sec], aSec = atualLocal?.[sec];
    if (!bSec || typeof bSec !== 'object' || !aSec || typeof aSec !== 'object') return;
    Object.keys(bSec).forEach(k => {
      if (!Object.hasOwn(aSec, k)) syncCarimbos[`${sec}|${k}|`] = ts;
    });
  });
  /* Import é ação decidida pelo Pedro: marca guarda de campos/entidades com tsBackup
     (ou sentinela 1 quando sem data, nunca "agora") para todas as secoes cobertas,
     sem pedir destrave nem vencer edições mais novas do outro aparelho. */
  ['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes',
    'conquistasCfg', 'conquistasCfg.ocultos', 'conquistasCfg.destravados',
    'conquistasCfg.travados', 'conquistasCfg.destravadosId', 'conquistasCfg.travadosId',
    'conquistasCfg.removidos', 'conquistasCfg.banners'].forEach(sec => {
    syncCarimbos[`guarda|${sec}|__destrave`] = ts;
  });
  /* Submapas/array de perfil/fontes zerados no import: carimbo por membro
     (alem do pai que o syncCarimbar cunha) pra guarda expandir o detalhe
     e o marcador cobrir — sem isso o import pedia destrave falso. */
  for (const secao of ['perfil', 'fontes']) {
    const bSec = syncBase?.[secao], aSec = atualLocal?.[secao];
    if (!bSec || typeof bSec !== 'object' || Array.isArray(bSec)) continue;
    const aObj = (aSec && typeof aSec === 'object' && !Array.isArray(aSec)) ? aSec : {};
    for (const [k, vBase] of Object.entries(bSec)) {
      const vAtual = Object.hasOwn(aObj, k) ? aObj[k] : undefined;
      if (JSON.stringify(vBase) === JSON.stringify(vAtual)) continue;
      syncCarimbos[`${secao}||${k}`] = ts;
      if (vBase && typeof vBase === 'object' && !Array.isArray(vBase)) {
        const subAtual = (vAtual && typeof vAtual === 'object' && !Array.isArray(vAtual)) ? vAtual : {};
        for (const subK of Object.keys(vBase)) {
          if (!Object.hasOwn(subAtual, subK)
              || JSON.stringify(vBase[subK]) !== JSON.stringify(subAtual[subK])) {
            syncCarimbos[`${secao}||${k}.${subK}`] = ts;
          }
        }
      }
    }
  }
  const cfgAtualImp = snapshotCfgSync();
  if (syncBaseConqCfg && typeof carimbarCfgExcluidos === 'function') {
    syncCarimbos = carimbarCfgExcluidos(syncBaseConqCfg, cfgAtualImp, ts, syncCarimbos,
      ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']);
  }
  if (syncBaseConqCfg && cfgAtualImp) {
    ['banners', 'removidos', 'travados', 'destravados', 'travadosId', 'destravadosId'].forEach(sub => {
      const bMap = syncBaseConqCfg[sub];
      const aMap = cfgAtualImp[sub];
      if (!bMap || !aMap || typeof bMap !== 'object' || typeof aMap !== 'object') return;
      for (const k of Object.keys(bMap)) {
        if (Object.hasOwn(aMap, k) && JSON.stringify(bMap[k]) !== JSON.stringify(aMap[k])) {
          const ck = `conquistasCfg.${sub}|${k}`;
          syncCarimbos[ck] = ts;
        }
      }
    });
  }
  syncUltimoLocal = atualLocal;
  /* Importação é ação explícita do Pedro: pico reancora no tamanho
     importado, sem destrave logo depois de importar. */
  if (typeof contarSecoesDados === 'function') {
    const contagens = contarSecoesDados(atualLocal);
    const picosImport = {};
    for (const [secao, qtd] of Object.entries(contagens)) if (qtd > 0) picosImport[secao] = qtd;
    if (typeof contarSubCfg === 'function') {
      const subs = contarSubCfg(snapshotCfgSync());
      for (const [sub, qtd] of Object.entries(subs)) if (qtd > 0) picosImport['conquistasCfg.' + sub] = qtd;
    }
    gravarGuardaPicos(picosImport);
  }
  gravarSyncLocal();
  /* Import atomico chama com {agendar:false} e so libera o envio apos a
     persistencia confirmada no IndexedDB. */
  if (opts.agendar !== false) agendarEnvio();
}
function registrarProvaAcaoLote(caminhos, ts = agoraSync()){
  if (!Array.isArray(caminhos) || !caminhos.length) return;
  const t = Number(ts) > 0 ? Number(ts) : agoraSync();
  for (const c of caminhos) {
    if (typeof c !== 'string' || !c) continue;
    syncCarimbos[c] = t;
    syncCarimbos['lote|' + c] = t;
    /* Massa de status tambem muda statusEm/platAuto*: prova e carimbo
       dos acompanhantes, senao a guarda pedia destrave no proprio envio. */
    if (c.startsWith('edicoes|') && c.endsWith('|s')) {
      const prefixo = c.slice(0, -1);
      for (const acomp of ['statusEm', 'platAuto', 'platAutoAnterior', 'platAutoEm', 'platAutoK']) {
        syncCarimbos[prefixo + acomp] = t;
        syncCarimbos['lote|' + prefixo + acomp] = t;
      }
    }
  }
  gravarSyncLocal();
}
const FIREBASE_CONFIG_PADRAO = {
  apiKey: "AIzaSyCra6C1soZ_7LvDBVIeN_z-bAek8i9B-i8",
  authDomain: "hubmidias00.firebaseapp.com",
  projectId: "hubmidias00",
  storageBucket: "hubmidias00.firebasestorage.app",
  messagingSenderId: "952551334762",
  appId: "1:952551334762:web:bb8d03ba0e44cd26267b13"
};
const fbCfg = FIREBASE_CONFIG_PADRAO;
let fbAuth = null, fbDb = null, fbDocRef = null, fbUnsub = null, fbTimer = null;
let fbConqCol = null, fbConqUnsub = null, conqSeparadas = false, conqMigracaoTentada = false, fbConqPronto = false, fbDocPronto = false, fbProntoTimer = null;
let conqIndisponivel = false, conqCarregadasRemoto = false, aguardandoConqParaEnviar = false;
let conqMigracaoUltimaTentativa = 0;
/* Evidencia de separacao vista nesta sessao (principal anunciou, docs
   carregados ou escrita separada confirmada): negacao posterior nao
   rebaixa pra inline/legado mesmo se um principal velho disser o
   contrario. So limpa na troca de conta. */
let conqSeparacaoEvidenciaSessao = false, itensSeparacaoEvidenciaSessao = false;
try { conqSeparadas = localStorage.getItem('hub-conq-separadas-v1') === '1'; } catch {}
function marcarConqSeparadas(v){
  conqSeparadas = !!v;
  try { localStorage.setItem('hub-conq-separadas-v1', v ? '1' : '0'); } catch {}
}
/* Itens da biblioteca em documentos próprios (usuarios/{uid}/itens/{id}):
   novos+edicao+capa+carimbos do item num documento só. O principal fica
   com as seções pequenas e o marcador itensSeparados. */
let fbItensCol = null, fbItensUnsub = null, itensSeparados = false, fbItensPronto = false;
let itensIndisponivel = false, itensCarregadosRemoto = false, itensMigrando = false, itensMigracaoUltimaTentativa = 0, aguardandoItensParaEnviar = false;
let ultimoPrincipalRemoto = undefined; // undefined = ainda não chegou; null = documento não existe
const itensRemotosCache = new Map();
const itensRemotosHashCache = new Map();
const _cacheDocItemEnvio = new Map();
function limparItensRemotosCache(){ itensRemotosCache.clear(); itensRemotosHashCache.clear(); }
function definirItemRemotoCache(docId, data){
  itensRemotosCache.set(docId, data);
  itensRemotosHashCache.set(docId, typeof hashItemDoc === 'function' ? hashItemDoc(data) : '');
}
function removerItemRemotoCache(docId){
  itensRemotosCache.delete(docId);
  itensRemotosHashCache.delete(docId);
}
let ultimaAssinaturaRemotoMontado = '';
let ultimaAssinaturaItensMontado = '';
let syncSeqEmVoo = 0;
const conqListaSeguradaPorTamanho = new Set();
try { itensSeparados = localStorage.getItem('hub-itens-separados-v1') === '1'; } catch {}
function marcarItensSeparados(v){
  itensSeparados = !!v;
  try { localStorage.setItem('hub-itens-separados-v1', v ? '1' : '0'); } catch {}
}
/* Caminho sujo vs base: podar o carimbo fazia a divergencia empatar
   (ts 0) e virar sozinha depois de offline >90d. Carimbo de caminho
   ainda nao confirmado na base (ou tombstone de entidade que a base
   ainda tem, ou marcador de destrave) nao poda. */
function carimbosSujosFb(){
  const sujos = new Set();
  try {
    if (!syncBase || typeof syncAchatar !== 'function') return sujos;
    const mBase = syncAchatar(syncBase), mLocal = syncAchatar(dadosLocaisSync());
    const chaves = new Set([...mBase.keys(), ...mLocal.keys()]);
    for (const caminho of chaves) {
      const vB = mBase.get(caminho), vL = mLocal.get(caminho);
      if (JSON.stringify(vB === undefined ? null : vB) !== JSON.stringify(vL === undefined ? null : vL)) {
        sujos.add(caminho);
      }
    }
    for (const caminho of Object.keys(syncCarimbos || {})) {
      if (!caminho.endsWith('|__excluido')) continue;
      const prefixo = caminho.slice(0, -'|__excluido'.length) + '|';
      for (const cBase of mBase.keys()) {
        if (cBase.startsWith(prefixo)) { sujos.add(caminho); break; }
      }
    }
    /* __adicionado de entidade fora da base (readicao ainda nao
       confirmada) e sujo: nao poda no boot nem no envio por idade,
       senao o tombstone velho apaga o item readicionado. */
    if (typeof syncEntidades === 'function') {
      const localSujo = dadosLocaisSync();
      for (const secao of ['novos', 'colecoes']) {
        const idsBaseSec = syncEntidades(syncBase, secao);
        syncEntidades(localSujo, secao).forEach(id => {
          if (!idsBaseSec.has(id)) sujos.add(`${secao}|${id}|__adicionado`);
        });
      }
    }
    /* Tombstones da conquistasCfg: limpar marca offline por >90d nao
       pode podar o tombstone e ressuscitar a marca. Sujo = id na base
       da cfg e fora da cfg atual. */
    if (syncBaseConqCfg && typeof idsSubCfg === 'function') {
      const cfgAtual = snapshotCfgSync();
      for (const sub of ['ocultos', 'destravados', 'travados', 'destravadosId',
        'travadosId', 'removidos', 'banners']) {
        const idsAtual = idsSubCfg(cfgAtual, sub);
        const idsBaseCfg = idsSubCfg(syncBaseConqCfg, sub);
        idsBaseCfg.forEach(id => {
          if (!idsAtual.has(id)) sujos.add(`conquistasCfg.${sub}|${id}|__excluido`);
        });
        idsAtual.forEach(id => {
          if (!idsBaseCfg.has(id)) sujos.add(`conquistasCfg.${sub}|${id}`);
        });
        /* Valor cfg divergente da base (import de backup antigo): carimbo
           e marcador sao sujos e viajam mesmo velhos — podar desfazia o
           import no recebimento (banners restaurados). */
        const bSub = syncBaseConqCfg[sub], aSub = cfgAtual[sub];
        if (bSub && aSub && typeof bSub === 'object' && typeof aSub === 'object'
            && !Array.isArray(bSub) && !Array.isArray(aSub)) {
          for (const k of Object.keys(bSub)) {
            if (Object.hasOwn(aSub, k) && JSON.stringify(bSub[k]) !== JSON.stringify(aSub[k])) {
              sujos.add(`conquistasCfg.${sub}|${k}`);
            }
          }
        }
      }
    }
    /* Prova de lote de caminho sujo e subchave perfil/fontes de pai sujo
       nao podam por idade: a prova precisa viajar junto da mudanca. */
    for (const caminho of Object.keys(syncCarimbos || {})) {
      if (caminho.startsWith('lote|') && sujos.has(caminho.slice('lote|'.length))) {
        sujos.add(caminho);
      } else if ((caminho.startsWith('perfil||') || caminho.startsWith('fontes||'))
          && caminho.includes('.')) {
        const pai = caminho.slice(0, caminho.lastIndexOf('.'));
        if (sujos.has(pai)) sujos.add(caminho);
      }
    }
    /* Ordem das listas divergente da base: carimbo __ordem sujo nao
       poda (ordem sem carimbo divergia depois de offline >90d). */
    const idsOrdemSujo = (lista, campo) => (Array.isArray(lista) ? lista : [])
      .map(i => String(i && (Object.hasOwn(i, campo) ? i[campo] : i.id)));
    if (JSON.stringify(idsOrdemSujo(dadosLocaisSync().novos, 'key'))
        !== JSON.stringify(idsOrdemSujo(syncBase.novos, 'key'))) {
      sujos.add('perfil||__ordemNovos');
    }
    if (JSON.stringify(idsOrdemSujo(dadosLocaisSync().colecoes, 'id'))
        !== JSON.stringify(idsOrdemSujo(syncBase.colecoes, 'id'))) {
      sujos.add('perfil||__ordemColecoes');
    }
  } catch {}
  return sujos;
}
function carimbosParaEnvio(){
  const agora = agoraSync();
  const limiteCarimbo = agora - 90 * 24 * 3600 * 1000;
  const tetoFuturo = agora + MAX_RELOGIO_OFFSET;
  const sujos = carimbosSujosFb();
  let podouFuturo = false;
  const out = Object.fromEntries(
    Object.entries(syncCarimbos)
      .filter(([c, ts]) => {
        if (c.startsWith('lote|')) {
          /* Prova de lote viaja (o outro aparelho reconhece a massa da UI
             sem restaurar/pedir destrave), mas so no escopo da UI. */
          const interno = c.slice('lote|'.length);
          const [secLote, entLote, campoLote] = typeof syncSplitCaminho === 'function'
            ? syncSplitCaminho(interno) : interno.split('|');
          const escopo = (secLote === 'edicoes'
              && ['s', 'tags', 'statusEm', 'platAuto', 'platAutoAnterior', 'platAutoEm', 'platAutoK'].includes(campoLote))
            || (secLote === 'capas' && !campoLote);
          if (!escopo) return false;
          if (ehIdSegredoFb(entLote)) return false;
          return Number(ts) >= limiteCarimbo || sujos.has(c) || sujos.has(interno);
        }
        const p1 = c.indexOf('|');
        if (p1 > 0) {
          const p2 = c.indexOf('|', p1 + 1);
          const ent = p2 > p1 ? c.slice(p1 + 1, p2) : c.slice(p1 + 1);
          if (ehIdSegredoFb(ent)) return false;
        }
        return Number(ts) >= limiteCarimbo || sujos.has(c)
          || (c.endsWith('|__destrave')
            && [...sujos].some(s => s.startsWith(c.split('|')[1] + '|')
              || s.startsWith('conquistasCfg.')));
      })
      .map(([c, ts]) => {
        const n = Number(ts);
        if (n > tetoFuturo) {
          syncCarimbos[c] = agora;
          podouFuturo = true;
          return [c, agora];
        }
        return [c, n];
      })
  );
  if (podouFuturo) gravarSyncLocal({somenteCarimbos: true});
  return out;
}
function hashConqDoc(ent){
  const texto = JSON.stringify(ent);
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
  return h.toString(36) + ':' + texto.length;
}
/* Um documento por jogo em usuarios/{uid}/conquistas/{jogo}: nenhum jogo
   disputa espaço com outro, e o documento principal fica leve pra sempre.
   Só grava os jogos que mudaram desde o último envio. */
async function enviarConquistasSeparadas(colRef = fbConqCol, podeContinuar = null){
  if (!colRef) return {ok: false, segurados: 0};
  if (podeContinuar && !podeContinuar()) return {ok: false, segurados: 0, escritos: 0, abortado: true};
  if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
  const enviadas = lerJSON('hub-conq-enviadas-v1', {});
  const delEnviados = lerJSON('hub-conq-del-enviados-v1', {});
  const metaConqSep = {truncadas: []};
  const atuais = sanitizarConquistasParaSync(conquistasSync, metaConqSep);
  const ops = [];
  let segurados = metaConqSep.truncadas.length ? 1 : 0;
  if (metaConqSep.truncadas.length) {
    syncOrcamentoAviso = [syncOrcamentoAviso, 'Conquistas acima do teto seguradas neste aparelho. Veja o Diagnóstico.'].filter(Boolean).join(' ');
  }
  const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
  Object.entries(atuais).forEach(([id, entBruta]) => {
    if (lerMapaFb(removidos, id)) return;
    const docId = typeof idDocItem === 'function' ? idDocItem(id) : encodeURIComponent(id);
    if (bytesTextoFb(docId) > 1500) {
      segurados++;
      syncOrcamentoAviso = [syncOrcamentoAviso, 'Documento de conquistas com id longo demais segurado (fica neste aparelho). Veja o Diagnóstico.'].filter(Boolean).join(' ');
      return;
    }
    let ent = prepararParaFirestore(clonarSemSegredosFb(entBruta));
    if (tamanhoFirestoreFb(ent) > LIMITE_DOC_FIRESTORE && ent.achsStr) {
      /* Resumo acumulativo fica; a lista gigante fica neste aparelho. */
      ent = {...ent};
      delete ent.achsStr;
      conqListaSeguradaPorTamanho.add(id);
      syncOrcamentoAviso = [syncOrcamentoAviso, 'Lista de conquistas segurada por tamanho (resumo sincronizado). Veja o Diagnóstico.'].filter(Boolean).join(' ');
    } else {
      conqListaSeguradaPorTamanho.delete(id);
    }
    if (tamanhoFirestoreFb(ent) > LIMITE_DOC_FIRESTORE) {
      segurados++;
      syncOrcamentoAviso = [syncOrcamentoAviso, 'Documento de conquistas segurado por tamanho (fica neste aparelho). Veja o Diagnóstico.'].filter(Boolean).join(' ');
      return;
    }
    const hash = hashConqDoc(ent);
    if (lerMapaFb(enviadas, id) !== hash) ops.push({tipo: 'set', id, ent, hash});
  });
  const idsDeletar = new Set([
    ...Object.keys(enviadas).filter(id => lerMapaFb(removidos, id)),
    ...Object.keys(removidos).filter(id => !lerMapaFb(delEnviados, id))
  ]);
  idsDeletar.forEach(id => {
    if (ehIdSegredoFb(id)) return; // docId reversivel nao vaza nem na exclusao
    const docId = typeof idDocItem === 'function' ? idDocItem(id) : encodeURIComponent(id);
    if (bytesTextoFb(docId) > 1500) {
      segurados++;
      syncOrcamentoAviso = [syncOrcamentoAviso, 'Exclusão de conquista com id longo demais segurada (fica neste aparelho). Veja o Diagnóstico.'].filter(Boolean).join(' ');
      return;
    }
    ops.push({tipo: 'del', id});
  });
  const falhas = [];
  let escritosConq = 0;
  for (const op of ops) {
    if (podeContinuar && !podeContinuar()) return {ok: false, segurados, escritos: escritosConq, abortado: true};
    try {
      const ref = colRef.doc(typeof idDocItem === 'function' ? idDocItem(op.id) : encodeURIComponent(op.id));
      if (op.tipo === 'set') await ref.set(op.ent); else await ref.delete();
      conqSeparacaoEvidenciaSessao = true;
      escritosConq++;
    } catch (err) {
      falhas.push(op.id + ': ' + (err.code || err.message || err));
      if (err.code === 'permission-denied') throw err;
    }
  }
  if (podeContinuar && !podeContinuar()) return {ok: false, segurados, escritos: escritosConq, abortado: true};
  if (falhas.length) syncUltimoErro = 'Conquistas não enviadas (' + falhas.length + '): ' + falhas.slice(0, 3).join(' · ');
  /* Re-lê registros vivos antes de gravar: não regrava hash apagado por
     reparo concorrente do listener durante os awaits acima. */
  const regVivo = lerJSON('hub-conq-enviadas-v1', {});
  const delVivo = lerJSON('hub-conq-del-enviados-v1', {});
  const novoRegistro = (regVivo && typeof regVivo === 'object' && !Array.isArray(regVivo)) ? {...regVivo} : {...enviadas};
  const novoDel = (delVivo && typeof delVivo === 'object' && !Array.isArray(delVivo)) ? {...delVivo} : {...delEnviados};
  Object.keys(novoDel).forEach(id => { if (!lerMapaFb(removidos, id)) delete novoDel[id]; });
  /* Poda de registro órfão: jogo que não existe mais nem está removido
     sai do registro local (se voltar, reenvia — sem perda). */
  Object.keys(novoRegistro).forEach(id => {
    if (!Object.hasOwn(atuais, id) && !lerMapaFb(removidos, id)) delete novoRegistro[id];
  });
  ops.forEach(op => {
    if (falhas.some(f => f.startsWith(op.id + ':'))) return;
    if (op.tipo === 'set') { definirMapaFb(novoRegistro, op.id, op.hash); delete novoDel[op.id]; }
    else { delete novoRegistro[op.id]; definirMapaFb(novoDel, op.id, 1); }
  });
  try {
    gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(novoRegistro));
    gravarRawLocal('hub-conq-del-enviados-v1', JSON.stringify(novoDel));
  } catch {}
  /* Falha parcial conta como segurado: ok:true/segurados:0 avancava a
     base como se tudo tivesse subido. */
  return {ok: falhas.length === 0, segurados: segurados + falhas.length,
    escritos: ops.filter(op => !falhas.some(f => f.startsWith(op.id + ':'))).length};
}
/* Documento de item pronto pra fronteira: segredo variante fora de
   novo/edicao/capa, nome reservado/aninhado escapado reversivel. */
function prepararDocItemFb(doc){
  const bruto = {};
  for (const [k, v] of Object.entries(doc || {})) {
    definirMapaFb(bruto, k, (k === 'novo' || k === 'edicao' || k === 'capa')
      ? clonarSemSegredosFb(v) : clonarProfundoFb(v));
  }
  return prepararParaFirestore(bruto);
}
/* Escreve só os itens que mudaram desde o último envio (registro de hash,
   igual às conquistas), em lotes de até 450 operações. Item excluído vira
   documento-tombstone para o outro aparelho entender a exclusão e não
   ressuscitar. Permission-denied sobe para o chamador cair no modo legado. */
async function enviarItensSeparados(colRef, enviadosDados, carimbosEnvio, podeContinuar = null, optsItens = {}){
  if (!colRef) return {escritos: 0};
  if (podeContinuar && !podeContinuar()) return {escritos: 0, segurados: 0, abortado: true};
  const registro = lerJSON('hub-itens-enviados-v1', {});
  const idDeItemEnvio = n => {
    if (!n || typeof n !== 'object') return null;
    const id = Object.hasOwn(n, 'key') ? n.key : n.id;
    return (typeof id === 'string' || typeof id === 'number') ? String(id) : null;
  };
  const idsAtuais = new Set();
  (enviadosDados.novos || []).forEach(n => { const id = idDeItemEnvio(n); if (id !== null) idsAtuais.add(id); });
  Object.keys(enviadosDados.edicoes || {}).forEach(id => idsAtuais.add(id));
  Object.keys(enviadosDados.capas || {}).forEach(id => idsAtuais.add(id));
  const excluidos = {};
  const idsBase = new Set();
  if (syncBase) {
    (syncBase.novos || []).forEach(n => { const id = idDeItemEnvio(n); if (id !== null) idsBase.add(id); });
    Object.keys(syncBase.edicoes || {}).forEach(id => idsBase.add(id));
    Object.keys(syncBase.capas || {}).forEach(id => idsBase.add(id));
  }
  const candidatosExclusao = optsItens.semTombstones ? new Set()
    : new Set([...idsBase, ...Object.keys(registro).map(idDeDocItem)]);
  candidatosExclusao.forEach(id => {
    if (typeof id === 'string' && !idsAtuais.has(id)) {
      /* em estavel: horario original da exclusao (carimbosEnvio ja podou
         >90d, mas syncCarimbos guarda o original). Sem original conhecido
         e ja rastreado no registro, sentinela antiga fixa — nunca "agora",
         senao o tombstone velho era reescrito em todo envio pra sempre. */
      const docId = typeof idDocItem === 'function' ? idDocItem(id) : id;
      const emOriginal = Number(carimbosEnvio[`novos|${id}|__excluido`])
        || Number((syncCarimbos || {})[`novos|${id}|__excluido`])
        || (Object.hasOwn(registro, docId) ? 1 : agoraSync());
      definirMapaFb(excluidos, id, emOriginal);
    }
  });
  const {docs} = separarItensDados(enviadosDados, carimbosEnvio, excluidos);
  const ops = [];
  let segurados = 0;
  if (_cacheDocItemEnvio.size > 6000) _cacheDocItemEnvio.clear();
  Object.entries(docs).forEach(([docId, doc]) => {
    if (bytesTextoFb(docId) > 1500) {
      /* Chave local longa: docId >1500 bytes derrubava o batch inteiro. */
      segurados++;
      return;
    }
    let rawDoc = '';
    try { rawDoc = JSON.stringify(doc); } catch {}
    const cached = rawDoc ? _cacheDocItemEnvio.get(docId) : null;
    let limpo, tam, hash;
    if (cached && cached.raw === rawDoc) {
      ({limpo, tam, hash} = cached);
    } else {
      limpo = prepararDocItemFb(doc);
      tam = tamanhoFirestoreFb(limpo);
      hash = hashItemDoc(limpo);
      if (rawDoc && tam <= LIMITE_DOC_FIRESTORE) _cacheDocItemEnvio.set(docId, {raw: rawDoc, limpo, tam, hash});
    }
    if (tam > LIMITE_DOC_FIRESTORE) {
      /* Segura este item (registro nao avanca, tenta no proximo envio)
         em vez de derrubar o lote inteiro com documento recusado. */
      segurados++;
      return;
    }
    if (lerMapaFb(registro, docId) !== hash) ops.push({docId, doc: {...limpo, rev: fbClientId}, hash});
  });
  if (segurados) {
    syncOrcamentoAviso = [syncOrcamentoAviso, segurados + ' item(ns) segurado(s) por tamanho (ficam neste aparelho). Veja o Diagnóstico.'].filter(Boolean).join(' ');
  }
  let escritos = 0;
  const gravarRegistroLote = lote => {
    const atualReg = lerObjSync('hub-itens-enviados-v1', {});
    lote.forEach(op => { definirMapaFb(atualReg, op.docId, op.hash); });
    Object.assign(registro, atualReg);
    gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(atualReg));
  };
  for (let i = 0; i < ops.length; i += 450) {
    if (podeContinuar && !podeContinuar()) return {escritos, segurados, abortado: true};
    const lote = ops.slice(i, i + 450);
    try {
      if (fbDb && typeof fbDb.batch === 'function') {
        const batch = fbDb.batch();
        lote.forEach(op => batch.set(colRef.doc(op.docId), op.doc));
        await batch.commit();
      } else {
        for (const op of lote) {
          if (podeContinuar && !podeContinuar()) return {escritos, segurados, abortado: true};
          await colRef.doc(op.docId).set(op.doc);
          itensSeparacaoEvidenciaSessao = true;
        }
      }
    } catch (err) {
      throw err;
    }
    if (podeContinuar && !podeContinuar()) return {escritos, segurados, abortado: true};
    if (lote.length) itensSeparacaoEvidenciaSessao = true;
    escritos += lote.length;
    gravarRegistroLote(lote);
  }
  if (podeContinuar && !podeContinuar()) return {escritos, segurados, abortado: true};
  /* Poda do registro: tombstone com mais de 90 dias já cumpriu o papel
     (o documento-tombstone continua no Firestore); parar de rastrear
     aqui não ressuscita nada. */
  const corteTombstone = agoraSync() - 90 * 24 * 3600 * 1000;
  const regPoda = lerObjSync('hub-itens-enviados-v1', {});
  let podouRegistro = false;
  Object.entries(docs).forEach(([docId, doc]) => {
    if (doc && doc.excluido && Number(doc.em) > 0 && Number(doc.em) < corteTombstone
        && Object.hasOwn(regPoda, docId)) {
      delete regPoda[docId];
      podouRegistro = true;
    }
  });
  if (podouRegistro) gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(regPoda));
  return {escritos, segurados};
}
/* Depois de aplicar o remoto montado, itens locais idênticos aos recebidos
   entram no registro de hash para não serem reenviados à toa. */
function atualizarRegistroItensRecebidos(){
  if (!itensRemotosCache.size || typeof separarItensDados !== 'function') return;
  try {
    const excluidos = {};
    const idsLocais = new Set((novos || []).map(n =>
      String(n && (Object.hasOwn(n, 'key') ? n.key : n.id))));
    itensRemotosCache.forEach(docBruto => {
      const doc = restaurarDeFirestore(docBruto);
      if (doc && doc.excluido && typeof doc.id === 'string' && !idsLocais.has(doc.id)) {
        definirMapaFb(excluidos, doc.id, Number(doc.em) || 0);
      }
    });
    Object.entries(syncCarimbos || {}).forEach(([caminho, ts]) => {
      const partes = String(caminho).split('|');
      if (partes[0] === 'novos' && partes[partes.length - 1] === '__excluido'
          && Number(ts) > 0) {
        const id = partes.slice(1, -1).join('|');
        if (!idsLocais.has(id)) definirMapaFb(excluidos, id, Number(ts));
      }
    });
    const {docs} = separarItensDados(dadosLocaisSync(), syncCarimbos, excluidos);
    const registro = lerJSON('hub-itens-enviados-v1', {});
    let mudou = false;
    itensRemotosCache.forEach((doc, docId) => {
      const local = docs[docId];
      if (!local) return;
      const hashLocal = hashItemDoc(prepararDocItemFb(local));
      const hashRemoto = hashItemDoc(doc);
      if (hashLocal === hashRemoto && lerMapaFb(registro, docId) !== hashRemoto) {
        definirMapaFb(registro, docId, hashRemoto);
        mudou = true;
      } else if (hashLocal !== hashRemoto && lerMapaFb(registro, docId) === hashLocal) {
        /* Nuvem sobrescrita com versao velha (irmao/antigo): registro
           igual ao local impedia reescrever e a nuvem ficava velha. */
        delete registro[docId];
        mudou = true;
      }
    });
    if (mudou) gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(registro));
  } catch {}
}
let fbAplicandoRemoto = false, fbPendente = false, fbEmVoo = 0, fbSeq = 0;
/* Destrave confirmado vive SO em memoria (5 min, pra cadeia de reenvio
   da mesma acao nao perguntar duas vezes): persistir o "ok" antes do
   envio deixava o registro armado se o envio fosse interrompido
   (offline, app fechado, erro) e uma queda futura identica
   auto-liberava sem perguntar. Consumido quando o estado destravado
   sobe; erro de envio desarma na hora. A recusa continua persistida. */
let destraveMemoria = null; // {sig, em}
/* Envio aguardando eco: a base continua sendo o ancestral comum ate o
   eco do proprio rev voltar. Avancar a base no envio fazia um remoto
   irmao (baseado no ancestral) reverter a edicao enviada sem conflito
   nem reenvio (perfil/cfg). */
let syncEcoPendente = null; // {seq, enviados, cfgEnviado}
let syncUltimoEcoRecebido = null; // {seq, d}
function confirmarEcoProprio(d){
  if (!d || !d.rev || d.rev.cli !== fbClientId) return false;
  try {
    const tsServidor = d.atualizado && typeof d.atualizado.toMillis === 'function'
      ? d.atualizado.toMillis() : null;
    if (tsServidor) {
      const diff = tsServidor - Date.now();
      if (Math.abs(diff) <= MAX_RELOGIO_OFFSET) {
        relogioOffset = diff;
        gravarRawLocal(RELOGIO_KEY, JSON.stringify(relogioOffset));
      }
    }
  } catch {}
  const seqEco = Number(d.rev.seq) || 0;
  if (!syncEcoPendente || seqEco < syncEcoPendente.seq) {
    if (!syncUltimoEcoRecebido || seqEco >= syncUltimoEcoRecebido.seq) {
      syncUltimoEcoRecebido = {seq: seqEco, d};
    }
    return false;
  }
  syncUltimoEcoRecebido = null;
  syncBase = syncEcoPendente.enviados;
  syncBaseConqCfg = syncEcoPendente.cfgEnviado;
  syncEcoPendente = null;
  gravarSyncLocal();
  return true;
}
let fbUidAtual = null, fbEnvioAtivo = false, fbReenviarApos = false, fbSessaoId = 0;
let fbRetryTimer = null, fbRetryTentativas = 0, fbReligarAoVoltarOnline = false;
/* Pendente tem dono: sobrevive a desligar/religar do mesmo uid, nunca
   vaza pra outra conta. Retry automatico (envio e migracao, contadores
   separados) tem backoff e teto: esgotado, o pendente fica e online/
   manual/nova sessao destrava — nunca loop, nunca perda silenciosa. */
let fbPendenteUid = null;
let fbRetryEnvioTimer = null, fbRetryEnvioTentativas = 0, fbRetryEnvioAcao = '';
const fbRetryMigracao = {
  migrarConq: {timer: null, tentativas: 0, acao: ''},
  migrarItens: {timer: null, tentativas: 0, acao: ''}
};
let fbReenviosImediatosSeguidos = 0;
const FB_RETRY_ESPERAS = [4000, 10000, 25000, 60000, 120000];
/* Timer de sync nao segura o processo (Node/testes); no navegador
   setTimeout devolve numero e isto e no-op. */
function timerSemSegurarProcesso(timer){
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
}
function marcarPendenteFb(){
  fbPendente = true;
  if (fbUidAtual) fbPendenteUid = fbUidAtual;
}
function cancelarRetryFb(tipo){
  if (fbRetryMigracao[tipo]) {
    clearTimeout(fbRetryMigracao[tipo].timer);
    fbRetryMigracao[tipo].timer = null;
    fbRetryMigracao[tipo].acao = '';
  } else {
    clearTimeout(fbRetryEnvioTimer); fbRetryEnvioTimer = null; fbRetryEnvioAcao = '';
  }
}
function resetarRetryFb(tipo){
  cancelarRetryFb(tipo);
  if (fbRetryMigracao[tipo]) fbRetryMigracao[tipo].tentativas = 0;
  else fbRetryEnvioTentativas = 0;
}
function agendarRetryFb(tipo, acao, opts = {}){
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    fbReligarAoVoltarOnline = true;
    return false;
  }
  const ehMigracao = !!fbRetryMigracao[tipo];
  const timerAtual = ehMigracao ? fbRetryMigracao[tipo].timer : fbRetryEnvioTimer;
  const acaoAtual = ehMigracao ? fbRetryMigracao[tipo].acao : fbRetryEnvioAcao;
  if (timerAtual) {
    /* Religar (canal morto) tem prioridade sobre reenviar no mesmo canal. */
    if (!(acao === 'religar' && acaoAtual !== 'religar')) return true;
    cancelarRetryFb(tipo);
  }
  const tentativas = ehMigracao ? fbRetryMigracao[tipo].tentativas : fbRetryEnvioTentativas;
  if (tentativas >= FB_RETRY_ESPERAS.length) {
    fbReligarAoVoltarOnline = true;
    return false;
  }
  const espera = Math.max(FB_RETRY_ESPERAS[tentativas], Number(opts.esperaMinima) || 0);
  if (ehMigracao) { fbRetryMigracao[tipo].tentativas++; fbRetryMigracao[tipo].acao = acao; }
  else { fbRetryEnvioTentativas++; fbRetryEnvioAcao = acao; }
  const sessaoRetry = fbSessaoId;
  const uidRetry = fbUidAtual;
  const timer = setTimeout(() => {
    if (ehMigracao) { fbRetryMigracao[tipo].timer = null; fbRetryMigracao[tipo].acao = ''; }
    else { fbRetryEnvioTimer = null; fbRetryEnvioAcao = ''; }
    if (sessaoRetry !== fbSessaoId || uidRetry !== fbUidAtual) return;
    try {
      if (acao === 'religar') {
        if (uidRetry && fbDb) ligarSync(uidRetry, {ehRetry: true, preservarPendente: true});
      } else if (acao === 'migrarConq') {
        conqMigracaoUltimaTentativa = 0;
        tentarMigrarConquistasSeparadas();
      } else if (acao === 'migrarItens') {
        itensMigracaoUltimaTentativa = 0;
        tentarMigrarItensSeparados();
      } else enviarAgora();
    } catch {}
  }, espera);
  timerSemSegurarProcesso(timer);
  if (ehMigracao) fbRetryMigracao[tipo].timer = timer;
  else fbRetryEnvioTimer = timer;
  return true;
}
function agendarRetryEnvioFb(acao){ return agendarRetryFb('envio', acao); }
function agendarRetryMigracaoFb(acao, opts){ return agendarRetryFb(acao, acao, opts); }
let syncUltimoErro = '';
const fbClientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let fbUser = null;
const ACCESS_LOCK_KEY = 'hub-acesso-restrito-v1';
const ADMIN_EMAIL_PADRAO = 'pedrofm.pessoal@gmail.com';
let acessoCfg = null;
let modoRestrito = false;
try { modoRestrito = localStorage.getItem(ACCESS_LOCK_KEY) === '1'; } catch {}
/* Fallback legado/inline so com evidencia positiva de modo legado:
   principal existente anunciando nao-separado E nenhuma evidencia de
   separacao nesta sessao. Principal separado, ausente (null) ou ainda
   desconhecido (undefined) + canal negado = bloqueia, independente de
   carregados/base/marcador — negado nao e vazio, orfaos podem existir. */
function bloqueioItensSeparadosSemPermissao(){
  if (!itensIndisponivel) return false;
  if (itensSeparacaoEvidenciaSessao) return true;
  return !(ultimoPrincipalRemoto && !ultimoPrincipalRemoto.itensSeparados);
}
function bloqueioConqSeparadasSemPermissao(){
  if (!conqIndisponivel) return false;
  if (conqSeparacaoEvidenciaSessao) return true;
  return !(ultimoPrincipalRemoto && !ultimoPrincipalRemoto.conquistasSeparadas);
}
/* Principal anuncia separado: adota a flag (nunca desmarca aqui) e
   registra a evidencia da sessao. */
function sincronizarFlagsSeparadasDoPrincipal(){
  if (ultimoPrincipalRemoto && ultimoPrincipalRemoto.itensSeparados) {
    itensSeparacaoEvidenciaSessao = true;
    if (!itensSeparados) marcarItensSeparados(true);
  }
  if (ultimoPrincipalRemoto && ultimoPrincipalRemoto.conquistasSeparadas) {
    conqSeparacaoEvidenciaSessao = true;
    if (!conqSeparadas) marcarConqSeparadas(true);
  }
}

function setStatusFb(msg){ const el = document.getElementById('fb-status'); if (el) el.textContent = msg; }
function setSyncEstado(estado, rotulo){
  const dot = document.getElementById('syncDot');
  const btn = document.getElementById('abrirConfig');
  if (dot) dot.dataset.state = estado;
  if (btn) {
    btn.title = rotulo ? 'Configurações · ' + rotulo : 'Configurações';
    btn.setAttribute('aria-label', rotulo ? `Configurações (${rotulo})` : 'Configurações');
  }
}
function bloqueioSyncLocalAtivo(){
  return typeof persistenciaBloqueiaSyncLocal === 'function' && persistenciaBloqueiaSyncLocal();
}
function agendarEnvio(){
  if (fbAplicandoRemoto) return;
  if (!fbEnvioAtivo) fbReenviosImediatosSeguidos = 0;
  if (bloqueioSyncLocalAtivo()) {
    // Modo erro/outra aba/camada ausente: não carimba nem agenda envio
    // de snapshot vazio/velho por cima da nuvem.
    marcarPendenteFb();
    agendarRetryEnvioFb('enviar');
    syncUltimoErro = typeof mensagemBloqueioSyncLocal === 'function'
      ? mensagemBloqueioSyncLocal() : 'Sincronização bloqueada pra proteger a nuvem.';
    setSyncEstado('err', 'Sincronização bloqueada pra proteger a nuvem');
    return;
  }
  registrarCarimbosLocais();
  /* Pendente nasce com a edicao, mesmo sem sessao/docRef: login ou
     religar do mesmo dono escoa depois. */
  marcarPendenteFb();
  if (!fbDocRef) return;
  clearTimeout(fbTimer);
  fbTimer = null;
  setSyncEstado('syncing', 'Sincronizando…');
  if (fbDocPronto) {
    if ((fbItensCol && !fbItensPronto && !itensIndisponivel) || itensMigrando) aguardandoItensParaEnviar = true;
    else if ((conqSeparadas || ultimoPrincipalRemoto === null) && !fbConqPronto && !conqIndisponivel) aguardandoConqParaEnviar = true;
    else fbTimer = timerSemSegurarProcesso(setTimeout(enviarAgora, 800));
  }
}
/* Revisao manual da queda bloqueada (botao do Diagnostico): esquece a
   recusa guardada e tenta enviar de novo — a guarda repergunta na hora.
   Sem queda bloqueada, so agenda um envio normal. */
function revisarQuedaBloqueada(){
  let destrave = null;
  try { destrave = lerJSON('hub-guarda-destrave-v1', null); } catch {}
  if (destrave && !destrave.ok) removerRawLocal('hub-guarda-destrave-v1');
  resetarRetryFb('envio');
  fbReenviosImediatosSeguidos = 0;
  marcarPendenteFb();
  if (fbDocRef && fbDocPronto) enviarAgora();
  else agendarEnvio();
  return true;
}
function enviarAgora(){
  sincronizarFlagsSeparadasDoPrincipal();
  if (bloqueioSyncLocalAtivo()) {
    marcarPendenteFb();
    syncUltimoErro = typeof mensagemBloqueioSyncLocal === 'function'
      ? mensagemBloqueioSyncLocal() : 'Sincronização bloqueada pra proteger a nuvem.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Sincronização bloqueada pra proteger a nuvem');
    agendarRetryEnvioFb('enviar');
    return;
  }
  if (bloqueioItensSeparadosSemPermissao()) {
    marcarPendenteFb();
    syncUltimoErro = 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Itens separados sem permissão');
    agendarRetryEnvioFb('religar');
    return;
  }
  if (bloqueioConqSeparadasSemPermissao()) {
    marcarPendenteFb();
    syncUltimoErro = 'Conquistas separadas sem permissão nas regras do Firestore; fallback inline bloqueado pra proteger a nuvem.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Conquistas separadas sem permissão');
    agendarRetryEnvioFb('religar');
    return;
  }
  if (!fbDocRef || !fbDocPronto) { marcarPendenteFb(); return; }
  if (itensSeparados && !fbItensCol) {
    marcarPendenteFb();
    aguardandoItensParaEnviar = true;
    syncUltimoErro = 'Itens separados sem canal de sincronização; envio pendente.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Itens separados sem canal');
    agendarRetryEnvioFb('religar');
    return;
  }
  if (conqSeparadas && !fbConqCol) {
    marcarPendenteFb();
    aguardandoConqParaEnviar = true;
    syncUltimoErro = 'Conquistas separadas sem canal de sincronização; envio pendente.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Conquistas separadas sem canal');
    agendarRetryEnvioFb('religar');
    return;
  }
  if ((fbItensCol && !fbItensPronto && !itensIndisponivel) || itensMigrando) {
    marcarPendenteFb();
    aguardandoItensParaEnviar = true;
    return;
  }
  /* Conquistas separadas sem canal confirmado: nao anuncia separado no
     principal sem gravar o documento. Principal ausente idem: criar
     inline sem saber do canal pode esconder orfaos. Espera o canal
     responder (snapshot escoa, negacao bloqueia com sinal). */
  if ((conqSeparadas || ultimoPrincipalRemoto === null) && !fbConqPronto && !conqIndisponivel) {
    marcarPendenteFb();
    aguardandoConqParaEnviar = true;
    syncUltimoErro = 'Aguardando o canal de conquistas separadas; envio pendente.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('syncing', 'Aguardando conquistas separadas');
    return;
  }
  if (fbEnvioAtivo) { fbReenviarApos = true; marcarPendenteFb(); return; }
  clearTimeout(fbTimer);
  fbTimer = null;
  fbPendente = false;
  fbReenviarApos = false;
  fbEnvioAtivo = true;
  const sessaoEnvio = fbSessaoId;
  const uidEnvio = fbUidAtual;
  const docRefEnvio = fbDocRef;
  const conqColEnvio = fbConqCol;
  const mesmoDono = () => sessaoEnvio === fbSessaoId && uidEnvio === fbUidAtual && docRefEnvio === fbDocRef;
  /* Pendente deste envio pertence ao dono dele, mesmo se a sessao
     trocar no meio (nunca vaza pro novo dono). */
  const marcarPendenteEnvio = () => { fbPendente = true; fbPendenteUid = uidEnvio; };
  const principalAnunciavaItensInicio = !!(ultimoPrincipalRemoto && ultimoPrincipalRemoto.itensSeparados);
  const principalAnunciavaConqInicio = !!(ultimoPrincipalRemoto && ultimoPrincipalRemoto.conquistasSeparadas);
  const meuSeq = ++fbSeq;
  fbEmVoo++;
  setSyncEstado('syncing', 'Sincronizando…');
  try {
    registrarCarimbosLocais();
    /* Cfg normalizada + sem segredo (variante inclusa) antes de qualquer
       guarda/payload: tetos da cfg valem no envio, nao so na entrada. */
    const cfgMetaEnvio = {truncadas: []};
    const cfgSemSegredo = normalizarConqCfg(cfgSemSegredosFb(conquistasCfg, cfgMetaEnvio), cfgMetaEnvio);
    delete cfgSemSegredo.psnKey;
    const cfgEnviado = JSON.parse(JSON.stringify(cfgSemSegredo));
    const agora = agoraSync();
    const enviados = dadosLocaisSync();
    /* Corrida envio x recebimento: se a base/estado avancar durante os
       awaits (edicao mais nova do outro aparelho mesclada, ou edicao
       local nova), este snapshot ficou velho — nao sobrescrever a nuvem
       com ele quando der pra evitar, nao regredir base/ultimoLocal pra
       ele, e reenviar o estado mesclado ao terminar. */
    const baseInicioEnvio = syncBase;
    const baseCfgInicioEnvio = syncBaseConqCfg;
    const enviadosJsonInicio = JSON.stringify(enviados);
    const cfgJsonInicio = JSON.stringify(snapshotCfgSync());
    const conqJsonInicio = JSON.stringify(conquistasSync || {});
    const mudouDuranteEnvio = () => syncBase !== baseInicioEnvio
      || syncBaseConqCfg !== baseCfgInicioEnvio
      || JSON.stringify(dadosLocaisSync()) !== enviadosJsonInicio
      || JSON.stringify(conquistasSync || {}) !== conqJsonInicio
      || JSON.stringify(snapshotCfgSync()) !== cfgJsonInicio;
    /* Guarda/destrave ANTES de montar o payload: os tombstones cunhados
       pelo destrave precisam viajar no documento, senão o outro aparelho
       classifica como queda sem cobertura e ressuscita tudo. */
    let destraveSigUsada = '';
    /* Prova do destrave (tombstones/marcador/picos reancorados) so e
       commitada localmente quando o estado destravado sobe: cunhar e
       persistir antes do upload deixava a prova armada se o envio
       fosse interrompido (a guarda passava a cobrir sem perguntar).
       No payload ela viaja via carimbosEnvio. */
    let destraveCarimbosPendentes = null;
    let destravePicosPendentes = null;
    if (typeof aplicarGuardaEncolhimento === 'function' && syncBase) {
      const guardaEnv = aplicarGuardaEncolhimento(syncBase, enviados, syncBase, {
        baseCfg: syncBaseConqCfg,
        localCfg: cfgSemSegredo,
        remotoCfg: syncBaseConqCfg || cfgSemSegredo,
        carimbosLocal: syncCarimbos,
        chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
        cfgEditadoLocalmente: conqCfgEditadoLocalmente,
        picos: guardaPicos,
        secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
      });
      gravarGuardaPicos(guardaEnv.picos);
      const alertasLocais = guardaEnv.alertas.filter(a => a.lado === 'local');
      if (alertasLocais.length) {
        /* Destrave da exclusão legítima: queda brusca num passo só não cunha
           tombstones (pode ser corrupção). Se foi o Pedro apagando de
           propósito, ele confirma uma vez por assinatura do estado — hash
           dos IDs efetivamente perdidos, não só contagens (corrupção futura
           com mesmas contagens pergunta de novo). Confirmar cunha os
           tombstones/carimbos SÓ das seções alertadas, antes do payload.
           Recusar mantém o bloqueio sem repetir o prompt p/ o mesmo estado,
           mas edição nova depois da recusa repergunta (edições não
           relacionadas não ficam reféns pra sempre) e o botão "Revisar
           queda bloqueada" do Diagnóstico re-decide a qualquer hora. */
        const secoesDestravaveis = new Set(['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes', 'conquistasCfg']);
        const ehCfg = a => a.secao === 'conquistasCfg' || a.secao.startsWith('conquistasCfg.');
        const idsPerdidosAlerta = a => {
          /* Alerta de campo: a assinatura e os caminhos alterados, nao
             ids perdidos (nenhum) — esvaziamento futuro diferente
             pergunta de novo. */
          if (Array.isArray(a.caminhos) && a.caminhos.length) return [...a.caminhos];
          if (ehCfg(a)) {
            const subs = a.secao === 'conquistasCfg'
              ? ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']
              : [a.secao.slice('conquistasCfg.'.length)];
            return subs.flatMap(sub => {
              const idsAtual = typeof idsSubCfg === 'function' ? idsSubCfg(cfgSemSegredo, sub) : new Set();
              const idsBase = typeof idsSubCfg === 'function' ? idsSubCfg(syncBaseConqCfg, sub) : new Set();
              return [...idsBase].filter(id => !idsAtual.has(id)).map(id => sub + '|' + id);
            });
          }
          if (a.secao === 'novos' || a.secao === 'colecoes') {
            const idDe = i => i && (Object.hasOwn(i, 'key') ? i.key : i.id);
            const idsAtual = new Set((enviados[a.secao] || []).map(idDe));
            return (syncBase[a.secao] || []).map(idDe).filter(id => id != null && !idsAtual.has(id));
          }
          const atualObj = (enviados[a.secao] && typeof enviados[a.secao] === 'object') ? enviados[a.secao] : {};
          return Object.keys(syncBase[a.secao] || {}).filter(k => !Object.hasOwn(atualObj, k));
        };
        const textoAssinatura = JSON.stringify(alertasLocais.map(a => [a.secao, idsPerdidosAlerta(a).sort()]));
        let hashAssinatura = 5381;
        for (let i = 0; i < textoAssinatura.length; i++) hashAssinatura = ((hashAssinatura << 5) + hashAssinatura + textoAssinatura.charCodeAt(i)) >>> 0;
        const assinaturaGuarda = hashAssinatura.toString(36) + ':' + textoAssinatura.length;
        const textoEstado = JSON.stringify({enviados, cfg: cfgSemSegredo});
        let hashEstado = 5381;
        for (let i = 0; i < textoEstado.length; i++) hashEstado = ((hashEstado << 5) + hashEstado + textoEstado.charCodeAt(i)) >>> 0;
        const estadoGuarda = hashEstado.toString(36) + ':' + textoEstado.length;
        let destrave = null;
        try { destrave = lerJSON('hub-guarda-destrave-v1', null); } catch {}
        /* Registro "ok" persistido (versao antiga ou envio interrompido)
           nunca auto-libera: so a memoria desta sessao, recente. */
        if (destrave && destrave.ok) {
          removerRawLocal('hub-guarda-destrave-v1');
          destrave = null;
        }
        let liberado = !!(destraveMemoria && destraveMemoria.sig === assinaturaGuarda
          && agora - destraveMemoria.em <= 5 * 60 * 1000);
        const recusadoMesmoEstado = !!(destrave && destrave.sig === assinaturaGuarda
          && !destrave.ok && destrave.estado === estadoGuarda);
        if (!liberado && alertasLocais.every(a => secoesDestravaveis.has(a.secao) || ehCfg(a))
            && !recusadoMesmoEstado
            && typeof confirm === 'function') {
          liberado = confirm(`Queda brusca de dados detectada (${alertasLocais.map(a => `${a.secao}: ${a.qtdBase} -> ${a.qtdLocal}`).join(', ')}).\n\nSe foi você apagando de propósito, confirme para sincronizar a exclusão. Se não foi, cancele: nada será enviado e os dados ficam protegidos.`);
          if (liberado) {
            destraveMemoria = {sig: assinaturaGuarda, em: agora};
            removerRawLocal('hub-guarda-destrave-v1');
          } else {
            destraveMemoria = null;
            gravarRawLocal('hub-guarda-destrave-v1', JSON.stringify(
              {sig: assinaturaGuarda, ok: false, estado: estadoGuarda, em: agora}));
          }
        }
        if (liberado) {
          destraveSigUsada = assinaturaGuarda;
          let carimbosComDestrave = {...syncCarimbos};
          const alertasEnt = alertasLocais.filter(a => !ehCfg(a) && !a.campo);
          const alertasCampo = alertasLocais.filter(a => !ehCfg(a) && a.campo);
          if (alertasEnt.length) {
            const baseParcial = {...enviados};
            alertasEnt.forEach(a => { baseParcial[a.secao] = syncBase[a.secao]; });
            const carEnt = syncCarimbar(baseParcial, enviados, agora, {}, null);
            Object.entries(carEnt).forEach(([c, ts]) => {
              if (c.endsWith('|__excluido') || !Number(carimbosComDestrave[c])) {
                carimbosComDestrave[c] = ts;
              }
            });
          }
          alertasCampo.forEach(a => {
            (a.caminhos || []).forEach(c => {
              const ck = (a.secao === 'perfil' || a.secao === 'fontes') && c.includes('.')
                ? c.slice(0, c.lastIndexOf('.'))
                : (a.secao.startsWith('conquistasCfg.') && c.endsWith('|') ? c.slice(0, -1) : c);
              if (!Number(carimbosComDestrave[ck])) carimbosComDestrave[ck] = agora;
            });
          });
          const subsCfgAlertadas = [...new Set(alertasLocais.filter(ehCfg).flatMap(a =>
            a.secao === 'conquistasCfg'
              ? ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners']
              : [a.secao.slice('conquistasCfg.'.length)]))];
          if (subsCfgAlertadas.length && typeof carimbarCfgExcluidos === 'function') {
            carimbosComDestrave = carimbarCfgExcluidos(syncBaseConqCfg, cfgSemSegredo, agora, carimbosComDestrave, subsCfgAlertadas);
          }
          /* Destrave confirmado reancora o pico das seções alertadas no
             tamanho atual: a mesma exclusão legítima não alerta de novo. */
          const picosReancorados = {...guardaPicos};
          const limparAcumulo = chave => {
            for (const suf of ['', '#l', '#r', '#comb']) {
              delete picosReancorados[chave + suf + '#perdidos'];
              delete picosReancorados[chave + suf + '#perdidosIds'];
              delete picosReancorados[chave + suf + '#ids'];
              delete picosReancorados[chave + suf + '#ancora'];
              delete picosReancorados[chave + suf + '#anc'];
              delete picosReancorados[chave + suf + '#ts'];
            }
          };
          alertasLocais.forEach(a => {
            if (a.secao === 'conquistasCfg') {
              ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'].forEach(sub => {
                delete picosReancorados['conquistasCfg.' + sub];
                limparAcumulo('conquistasCfg.' + sub);
              });
            } else if (a.campo) {
              /* Alerta de campo nao mexe no pico/acumulador de entidades;
                 limpa acumuladores salami por lado e legado desta secao. */
              String(a.campo).split('+').filter(Boolean).forEach(campo => {
                for (const pref of [`c:l:${a.secao}.${campo}`, `c:r:${a.secao}.${campo}`, `c:${a.secao}.${campo}`]) {
                  for (const suf of ['#mud', '#ids', '#anc', '#ts', '#t0', '#t1', '#comTs']) delete picosReancorados[pref + suf];
                }
              });
            } else if (ehCfg(a)) {
              delete picosReancorados[a.secao];
              limparAcumulo(a.secao);
            } else if (a.qtdLocal > 0) {
              picosReancorados[a.secao] = a.qtdLocal;
              limparAcumulo(a.secao);
            } else {
              delete picosReancorados[a.secao];
              limparAcumulo(a.secao);
            }
          });
          destravePicosPendentes = picosReancorados;
          /* Marcador do destrave confirmado viaja nos carimbos: o outro
             aparelho reconhece a queda como decidida pelo Pedro e reancora
             o pico dele (sem isso, a proxima exclusao pequena la alertava
             como salami). */
          alertasLocais.forEach(a => {
            if (a.secao === 'conquistasCfg') {
              subsCfgAlertadas.forEach(sub => {
                carimbosComDestrave[`guarda|conquistasCfg.${sub}|__destrave`] = agora;
              });
            } else {
              carimbosComDestrave[`guarda|${a.secao}|__destrave`] = agora;
            }
          });
          destraveCarimbosPendentes = {};
          Object.entries(carimbosComDestrave).forEach(([c, ts]) => {
            if (syncCarimbos[c] !== ts) destraveCarimbosPendentes[c] = ts;
          });
        } else {
          guardaEnv.alertas.forEach(a => {
            registrarConflitos([{caminho: `guarda|${a.secao}|envio`, local: a.qtdLocal, remoto: a.qtdRemoto, vencedor: 'bloqueado', em: agora}]);
          });
          syncUltimoErro = `Envio bloqueado pela guarda de encolhimento (${guardaEnv.alertas.map(a => a.secao).join(', ')}).`;
          setStatusFb(syncUltimoErro);
          setSyncEstado('err', 'Envio bloqueado por segurança');
          toast('Envio bloqueado: queda brusca de dados detectada. Veja o Diagnóstico.');
          /* Guarda bloqueada nao apaga o pendente nem agenda retry
             automatico (reperguntaria o destrave): manual/online/nova
             edicao decide de novo. */
          marcarPendenteEnvio();
          cancelarRetryFb('envio');
          fbEmVoo = Math.max(0, fbEmVoo - 1);
          fbEnvioAtivo = false;
          return;
        }
      }
    }
    const carimbosEnvio = {...carimbosParaEnvio(), ...(destraveCarimbosPendentes || {})};
    const finalizarEnvio = () => {
      if (sessaoEnvio !== fbSessaoId) return true;
      fbEmVoo = Math.max(0, fbEmVoo - 1);
      fbEnvioAtivo = false;
      if (fbReenviarApos && fbDocRef && fbDocPronto && fbUidAtual === uidEnvio) {
        fbReenviarApos = false;
        /* Reenvio imediato so com mudanca de estado/progresso; cadeia
           longa sem progresso vira retry com backoff, nunca loop. */
        if (++fbReenviosImediatosSeguidos > 10) {
          marcarPendenteEnvio();
          agendarRetryEnvioFb('enviar');
          return false;
        }
        enviarAgora();
        return true;
      }
      return false;
    };
    /* Snapshot velho detectado antes de escrever: aborta este envio e
       reenvia ja o estado atual/mesclado (finalizarEnvio dispara). */
    const abortarSeMudou = () => {
      if (!mudouDuranteEnvio()) return false;
      fbReenviarApos = true;
      marcarPendenteEnvio();
      finalizarEnvio();
      return true;
    };
    const executarEnvio = async () => {
      // Migração oportunista: se as regras foram atualizadas, os itens
      // separam sozinhos neste envio (a guarda acima já aprovou o estado).
      // Sob bloqueio de permissao nao tenta escrever docs as cegas.
      if (!itensSeparados && !bloqueioItensSeparadosSemPermissao()
          && typeof migrarItensSeNecessario === 'function') {
        await migrarItensSeNecessario(enviados, carimbosEnvio, true).catch(() => false);
      }
      if (!mesmoDono()) { marcarPendenteEnvio(); finalizarEnvio(); return; }
      if (abortarSeMudou()) return;
      sincronizarFlagsSeparadasDoPrincipal();
      if (bloqueioItensSeparadosSemPermissao() || bloqueioConqSeparadasSemPermissao()) {
        marcarPendenteEnvio();
        syncUltimoErro = bloqueioConqSeparadasSemPermissao()
          ? 'Conquistas separadas sem permissão nas regras do Firestore; fallback inline bloqueado pra proteger a nuvem.'
          : 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Sincronização bloqueada pra proteger a nuvem');
        agendarRetryEnvioFb('religar');
        finalizarEnvio();
        return;
      }
      /* Canal de itens negado com principal explicitamente legado e sem
         evidencia de separado: fallback legado direto, sem escrever docs
         as cegas nem anunciar separado parcial. */
      if (itensSeparados && itensIndisponivel) marcarItensSeparados(false);
      let modoSeparado = !!(itensSeparados && fbItensCol);
      let orcamentoPrincipal = {avisos: [], segurouDados: false, truncou: false};
      /* Secoes sanitizadas no envio (schema + segredo variante fora de
         TODAS as secoes), nao so na entrada: estado local cru/corrompido
         nao vaza nem derruba o set. */
      let sanitTruncadas = [];
      const secoesParaEnvio = () => {
        if (typeof sanitizarDadosEntrada === 'function') {
          const r = sanitizarDadosEntrada(
            {escalaNotas: 10,
             edicoes: modoSeparado ? {} : enviados.edicoes,
             novos: modoSeparado ? [] : enviados.novos,
             capas: modoSeparado ? {} : enviados.capas,
             colecoes: enviados.colecoes,
             perfil: enviados.perfil, fontes: enviados.fontes},
            {fontesBase: configFontes});
          sanitTruncadas = r.truncadas || [];
          return r.dados;
        }
        const metaFallback = {truncadas: []};
        const secoesFallback = {
          edicoes: mapaEntidadesSemSegredosFb(enviados.edicoes),
          novos: (enviados.novos || []).map(n => clonarSemSegredosFb(n)),
          capas: mapaEntidadesSemSegredosFb(enviados.capas),
          colecoes: (enviados.colecoes || []).map(c => clonarSemSegredosFb(c)),
          perfil: limparPerfilMinimo(enviados.perfil, metaFallback),
          fontes: fontesSemSegredosFb(enviados.fontes, metaFallback)
        };
        sanitTruncadas = metaFallback.truncadas;
        return secoesFallback;
      };
      let carimbosCortadosSujos = false;
      const montarDadosPrincipal = () => {
        const secoes = secoesParaEnvio();
        const metaConqEnvio = {truncadas: []};
        const conqInlineEnvio = conqSeparadas ? {}
          : sanitizarConquistasParaSync(conquistasSync, metaConqEnvio);
        let bruto;
        if (modoSeparado) {
          // Principal leve: seções pequenas + marcador. Carimbos de item
          // viajam no documento do item; os do principal têm teto de
          // quantidade para nunca recriarem o teto de 1 MiB.
          const {carimbosPrincipal} = separarItensDados(enviados, carimbosEnvio, {});
          const sujosPrincipal = typeof carimbosSujosFb === 'function' ? carimbosSujosFb() : new Set();
          const carOrdenados = Object.entries(carimbosPrincipal)
            .sort((a, b) => {
              const pa = (sujosPrincipal.has(a[0]) || a[0].endsWith('|__destrave')
                || a[0].endsWith('|__excluido')) ? 1 : 0;
              const pb = (sujosPrincipal.has(b[0]) || b[0].endsWith('|__destrave')
                || b[0].endsWith('|__excluido')) ? 1 : 0;
              return (pb - pa) || (b[1] - a[1]);
            });
          const carPrincipal = Object.fromEntries(carOrdenados.slice(0, 2000));
          /* Teto cortou carimbo sujo/tombstone: nuvem atras de proposito,
             base nao avanca (orcamento marca segurouDados). */
          carimbosCortadosSujos = carOrdenados.slice(2000)
            .some(([c]) => sujosPrincipal.has(c) || c.endsWith('|__destrave')
              || c.endsWith('|__excluido'));
          bruto = {escalaNotas: 10, esquema: 3, itensSeparados: true,
            ordemNovos: (enviados.novos || []).map(n => String(n && (Object.hasOwn(n, 'key') ? n.key : n.id))).filter(id => !ehIdSegredoFb(id)),
            ordemColecoes: (enviados.colecoes || []).map(c => String(c && (Object.hasOwn(c, 'id') ? c.id : c.key))).filter(id => !ehIdSegredoFb(id)),
            fontes: secoes.fontes,
            perfil: secoes.perfil, colecoes: secoes.colecoes,
            conquistas: conqInlineEnvio,
            conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo,
            syncMeta: {carimbos: carPrincipal}, rev: {cli: fbClientId, seq: meuSeq}};
        } else {
          bruto = {escalaNotas: 10, esquema: 2,
            ordemNovos: (enviados.novos || []).map(n => String(n && (Object.hasOwn(n, 'key') ? n.key : n.id))).filter(id => !ehIdSegredoFb(id)),
            ordemColecoes: (enviados.colecoes || []).map(c => String(c && (Object.hasOwn(c, 'id') ? c.id : c.key))).filter(id => !ehIdSegredoFb(id)),
            edicoes: secoes.edicoes, novos: secoes.novos,
            capas: secoes.capas, fontes: secoes.fontes, perfil: secoes.perfil,
            colecoes: secoes.colecoes,
            conquistas: conqInlineEnvio,
            conquistasSeparadas: conqSeparadas, conquistasCfg: cfgSemSegredo,
            syncMeta: {carimbos: carimbosEnvio}, rev: {cli: fbClientId, seq: meuSeq}};
        }
        /* Secao truncada no teto ou incompleta (parcial adotado) nunca
           sobe como verdade: omitida do principal (ausente preserva o
           outro aparelho) e a base nao avanca. */
        const truncEnvio = [...new Set([...sanitTruncadas,
          ...(cfgMetaEnvio.truncadas.includes('conquistasCfg') ? ['conquistasCfg'] : []),
          ...secoesIncompletasFb()])];
        for (const secao of truncEnvio) {
          if (Object.hasOwn(bruto, secao)) delete bruto[secao];
          if (secao === 'novos') delete bruto.ordemNovos;
          if (secao === 'colecoes') delete bruto.ordemColecoes;
        }
        const preparado = prepararParaFirestore(JSON.parse(JSON.stringify(bruto)));
        const orcamento = aplicarOrcamentoPrincipal(preparado, LIMITE_DOC_FIRESTORE,
          {sujos: typeof carimbosSujosFb === 'function' ? carimbosSujosFb() : new Set()});
        if (truncEnvio.length || metaConqEnvio.truncadas.length) {
          orcamento.segurouDados = true;
          const nomes = [...new Set([...truncEnvio, ...metaConqEnvio.truncadas])];
          orcamento.avisos.push(nomes.join(', ')
            + ' acima do teto/incompleta(s) segurada(s) neste aparelho (não truncadas na nuvem)');
        }
        if (carimbosCortadosSujos && !orcamento.segurouDados) {
          orcamento.segurouDados = true;
          orcamento.avisos.push('carimbos de edicao nao confirmada segurados por tamanho');
        }
        orcamentoPrincipal = orcamento;
        syncOrcamentoAviso = orcamento.avisos.length
          ? 'Documento principal: ' + orcamento.avisos.join('; ') + '. Veja o Diagnóstico.'
          : '';
        return orcamento.dados;
      };
      if (abortarSeMudou()) return;
      let dados = montarDadosPrincipal();
      let assinatura = JSON.stringify({...dados, rev: null});
      dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
      // Itens primeiro, marcador depois: o principal nunca anuncia itens
      // separados que ainda não foram escritos.
      let seguradosEnvio = 0;
      let escritosItensConq = 0;
      if (modoSeparado) {
        if (bloqueioItensSeparadosSemPermissao()) {
          marcarPendenteEnvio();
          syncUltimoErro = 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
          setStatusFb(syncUltimoErro);
          setSyncEstado('err', 'Itens separados sem permissão');
          agendarRetryEnvioFb('religar');
          finalizarEnvio();
          return;
        }
        try {
          const resItens = await enviarItensSeparados(fbItensCol, enviados, carimbosEnvio, mesmoDono,
            {semTombstones: secoesIncompletasFb().some(s => ['novos', 'edicoes', 'capas'].includes(s))});
          if (resItens && resItens.abortado) { marcarPendenteEnvio(); finalizarEnvio(); return; }
          seguradosEnvio += (resItens && resItens.segurados) || 0;
          escritosItensConq += (resItens && resItens.escritos) || 0;
        } catch (err) {
          if (err && err.code === 'permission-denied') {
            itensIndisponivel = true;
            if (bloqueioItensSeparadosSemPermissao()) {
              marcarPendenteEnvio();
              syncUltimoErro = 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
              setStatusFb(syncUltimoErro);
              setSyncEstado('err', 'Itens separados sem permissão');
              agendarRetryEnvioFb('religar');
              finalizarEnvio();
              return;
            }
            marcarItensSeparados(false);
            modoSeparado = false;
            dados = montarDadosPrincipal();
            assinatura = JSON.stringify({...dados, rev: null});
            dados.atualizado = firebase.firestore.FieldValue.serverTimestamp();
            setStatusFb('Itens separados sem permissão nas regras do Firestore; voltei ao modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
          } else throw err;
        }
      }
      if (!mesmoDono()) { marcarPendenteEnvio(); finalizarEnvio(); return; }
      // Conquistas vão sempre (documentos próprios); só o principal é
      // pulado quando nada mudou desde o último envio.
      let conqFallbackBloqueado = false;
      const aplicarFallbackConqInline = () => {
        marcarConqSeparadas(false);
        dados.conquistas = prepararParaFirestore(sanitizarConquistasParaSync(conquistasSync));
        dados.conquistasSeparadas = false;
        const reOrcamento = aplicarOrcamentoPrincipal(dados);
        dados = reOrcamento.dados;
        orcamentoPrincipal = {
          avisos: [...orcamentoPrincipal.avisos, ...reOrcamento.avisos],
          segurouDados: orcamentoPrincipal.segurouDados || reOrcamento.segurouDados,
          truncou: orcamentoPrincipal.truncou || reOrcamento.truncou
        };
        if (reOrcamento.avisos.length) {
          syncOrcamentoAviso = [syncOrcamentoAviso,
            'Documento principal: ' + reOrcamento.avisos.join('; ') + '. Veja o Diagnóstico.']
            .filter(Boolean).join(' ');
        }
        assinatura = JSON.stringify({...dados, rev: null});
        setStatusFb('Conquistas separadas sem permissão nas regras do Firestore; voltei ao modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
      };
      if (conqSeparadas) {
        if (bloqueioConqSeparadasSemPermissao()) {
          conqFallbackBloqueado = true;
        } else if (conqIndisponivel) {
          /* Canal negado + principal explicitamente legado sem evidencia:
             inline direto, sem escrever docs as cegas. */
          aplicarFallbackConqInline();
        } else if (!fbConqPronto || !conqColEnvio) {
          /* Canal nao confirmado durante o envio: nao anuncia separado
             sem gravar; pendente aguarda o canal responder. */
          conqFallbackBloqueado = true;
          aguardandoConqParaEnviar = true;
          syncUltimoErro = 'Aguardando o canal de conquistas separadas; envio pendente.';
          setStatusFb(syncUltimoErro);
          setSyncEstado('syncing', 'Aguardando conquistas separadas');
        } else {
          await enviarConquistasSeparadas(conqColEnvio, mesmoDono).then(resConq => {
            if (resConq && resConq.abortado) conqFallbackBloqueado = true;
            seguradosEnvio += (resConq && resConq.segurados) || 0;
            escritosItensConq += (resConq && resConq.escritos) || 0;
          }).catch(err => {
            syncUltimoErro = 'Conquistas separadas: ' + (err.code || '') + ' ' + (err.message || err);
            if (err && err.code === 'permission-denied') {
              conqIndisponivel = true;
              if (bloqueioConqSeparadasSemPermissao()) {
                conqFallbackBloqueado = true;
                syncUltimoErro = 'Conquistas separadas sem permissão nas regras do Firestore; fallback inline bloqueado pra proteger a nuvem.';
                setStatusFb(syncUltimoErro);
                setSyncEstado('err', 'Conquistas separadas sem permissão');
                return;
              }
              aplicarFallbackConqInline();
            } else {
              /* Falha transitoria inesperada conta como segurado: o
                 principal pode subir, mas o pendente fica e o retry
                 reenvia a conquista. */
              seguradosEnvio++;
            }
          });
        }
      }
      if (conqFallbackBloqueado || !mesmoDono()) {
        marcarPendenteEnvio();
        if (conqFallbackBloqueado && bloqueioConqSeparadasSemPermissao()) agendarRetryEnvioFb('religar');
        finalizarEnvio();
        return;
      }
      if (abortarSeMudou()) return;
      /* Recheca imediatamente antes do set() se o snapshot remoto chegou
         durante algum await anunciando separacao ou falta de permissao.
         Reenvio imediato SO se o anuncio mudou durante este envio (estado
         novo pra adotar); sem mudanca, bloqueia com pendente + retry com
         backoff — nunca reenvia em loop pelo mesmo estado. */
      sincronizarFlagsSeparadasDoPrincipal();
      const rebaixouItensEmVoo = !modoSeparado && ultimoPrincipalRemoto && ultimoPrincipalRemoto.itensSeparados;
      const rebaixouConqEmVoo = !dados.conquistasSeparadas && ultimoPrincipalRemoto && ultimoPrincipalRemoto.conquistasSeparadas;
      const rebaixouEmVoo = rebaixouItensEmVoo || rebaixouConqEmVoo;
      const anuncioMudouEmVoo = (rebaixouItensEmVoo && !principalAnunciavaItensInicio)
        || (rebaixouConqEmVoo && !principalAnunciavaConqInicio);
      if (bloqueioItensSeparadosSemPermissao() || bloqueioConqSeparadasSemPermissao() || rebaixouEmVoo) {
        marcarPendenteEnvio();
        if (rebaixouEmVoo && anuncioMudouEmVoo
            && !bloqueioItensSeparadosSemPermissao() && !bloqueioConqSeparadasSemPermissao()) {
          fbReenviarApos = true;
        } else {
          syncUltimoErro = bloqueioConqSeparadasSemPermissao()
            ? 'Conquistas separadas sem permissão nas regras do Firestore; fallback inline bloqueado pra proteger a nuvem.'
            : 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
          setStatusFb(syncUltimoErro);
          setSyncEstado('err', 'Sincronização bloqueada pra proteger a nuvem');
          agendarRetryEnvioFb('religar');
        }
        finalizarEnvio();
        return;
      }
      const setRealizado = assinatura !== enviarAgora._ultimaAssinatura;
      if (setRealizado) {
        syncSeqEmVoo = meuSeq;
        await docRefEnvio.set(dados);
      }
      if (setRealizado && dados.itensSeparados) itensSeparacaoEvidenciaSessao = true;
      if (setRealizado && dados.conquistasSeparadas) conqSeparacaoEvidenciaSessao = true;
      if (!mesmoDono()) { marcarPendenteEnvio(); finalizarEnvio(); return; }
      /* Segurou dado por tamanho (principal, item ou conquista):
         assinatura nao grava (proximo envio tenta de novo) e a base nao
         avanca (nuvem esta atras de proposito; avancar faria a mescla
         apagar o item segurado). */
      const segurouAlgo = orcamentoPrincipal.segurouDados || seguradosEnvio > 0;
      if (!segurouAlgo) enviarAgora._ultimaAssinatura = assinatura;
      const persistiuDados = await confirmarPersistenciaDadosLocaisAsync();
      if (!mesmoDono()) { marcarPendenteEnvio(); finalizarEnvio(); return; }
      /* Estado avancou durante o envio (remoto mais novo mesclado ou
         edicao local nova): a nuvem pode ter recebido o snapshot velho,
         mas base/ultimoLocal NAO regridem pra ele e o estado mesclado e
         reenviado ja (fbReenviarApos no finalizarEnvio). */
      const mudouNoEnvio = mudouDuranteEnvio();
      if (mudouNoEnvio) { fbReenviarApos = true; marcarPendenteEnvio(); }
      if (!persistiuDados) {
        marcarPendenteEnvio();
        syncUltimoErro = 'Armazenamento local cheio: alteração não persistiu neste aparelho; base de sync não avançada.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Armazenamento local cheio');
        agendarRetryEnvioFb('enviar');
        finalizarEnvio();
        return;
      }
      const prevBase = syncBase;
      const prevBaseCfg = syncBaseConqCfg;
      const prevUltLocal = syncUltimoLocal;
      const prevUltCfg = syncUltimoCfg;
      if (!mudouNoEnvio && !segurouAlgo && !setRealizado && escritosItensConq > 0) {
        /* Edicao so de item/conquista: ack do lote ja confirma no
           servidor; base avanca (senao caminho sujo pra sempre e
           guarda compara contra base defasada). Guarda por carimbo
           da mescla protege contra irmao sobrescrevendo doc inteiro. */
        syncBase = enviados;
        syncBaseConqCfg = cfgEnviado;
      }
      if (!mudouNoEnvio && !segurouAlgo && setRealizado) {
        /* Base NAO avanca aqui: fica o ancestral ate o eco do proprio
           rev (confirmarEcoProprio). Remoto irmao que chegar antes
           mescla em tres vias de verdade, com conflito e reenvio. */
        syncEcoPendente = {seq: meuSeq, enviados, cfgEnviado};
        if (syncUltimoEcoRecebido && syncUltimoEcoRecebido.seq >= meuSeq) {
          const ecoAnt = syncUltimoEcoRecebido.d;
          syncUltimoEcoRecebido = null;
          confirmarEcoProprio(ecoAnt);
        }
      }
      if (!mudouNoEnvio) {
        syncUltimoLocal = enviados;
        syncUltimoCfg = cfgEnviado;
      }
      if (destraveSigUsada && !mudouNoEnvio && !segurouAlgo) {
        // Estado destravado subiu: destrave consumido (memoria e
        // qualquer registro), pra uma queda futura identica perguntar
        // de novo. E libera a migracao de itens no proximo snapshot.
        itensMigracaoUltimaTentativa = 0;
        if (destraveMemoria && destraveMemoria.sig === destraveSigUsada) destraveMemoria = null;
        /* Commita a prova do destrave so agora que o estado subiu. */
        if (destraveCarimbosPendentes) {
          Object.entries(destraveCarimbosPendentes).forEach(([c, ts]) => {
            syncCarimbos[c] = Math.max(Number(syncCarimbos[c]) || 0, Number(ts) || 0);
          });
        }
        if (destravePicosPendentes) gravarGuardaPicos(destravePicosPendentes);
        try {
          const dAtual = lerJSON('hub-guarda-destrave-v1', null);
          if (dAtual && dAtual.sig === destraveSigUsada) removerRawLocal('hub-guarda-destrave-v1');
        } catch {}
      }
      if (!(await gravarSyncLocalConfirmado())) {
        if (syncEcoPendente && syncEcoPendente.seq === meuSeq) syncEcoPendente = null;
        syncBase = prevBase;
        syncBaseConqCfg = prevBaseCfg;
        syncUltimoLocal = prevUltLocal;
        syncUltimoCfg = prevUltCfg;
        marcarPendenteEnvio();
        setStatusFb('Armazenamento local cheio: base de sync não avançada.');
        setSyncEstado('err', 'Armazenamento local cheio');
        agendarRetryEnvioFb('enviar');
        finalizarEnvio();
        return;
      }
      if (!(typeof temErroPersistenciaLocal === 'function' && temErroPersistenciaLocal())) {
        syncUltimoErro = syncUltimoErro.startsWith('Conquistas não enviadas') ? syncUltimoErro : '';
      }
      if (segurouAlgo) {
        /* Op segurada/falha parcial (unavailable, tamanho): principal
           pode ter subido, mas o pendente fica e o retry automatico
           reenvia — online tambem destrava. */
        marcarPendenteEnvio();
        agendarRetryEnvioFb('enviar');
        if (!syncUltimoErro) syncUltimoErro = syncOrcamentoAviso || 'Parte do envio ficou segurada neste aparelho.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Envio parcial pendente');
      } else if (!mudouNoEnvio) {
        fbPendenteUid = null;
        fbReenviosImediatosSeguidos = 0;
        resetarRetryFb('envio');
      }
      if (finalizarEnvio()) return;
      if (fbPendente || fbEmVoo > 0) return;
      const hora = new Date().toLocaleTimeString('pt-BR', {timeStyle:'short'});
      if (syncOrcamentoAviso) {
        setStatusFb('Sincronizado às ' + hora + ' (parte segurada por tamanho — veja o Diagnóstico)');
        setSyncEstado('ok', 'Sincronizado às ' + hora + ' (parte segurada por tamanho)');
      } else {
        setStatusFb('Sincronizado às ' + hora);
        setSyncEstado('ok', 'Sincronizado às ' + hora);
      }
    };
    executarEnvio().catch(err => {
      if (syncSeqEmVoo === meuSeq) syncSeqEmVoo = 0;
      if (!mesmoDono()) { marcarPendenteEnvio(); return; }
      marcarPendenteEnvio();
      agendarRetryEnvioFb(err && err.code === 'permission-denied' ? 'religar' : 'enviar');
      /* Envio interrompido desarma o destrave: a proxima tentativa
         pergunta de novo em vez de auto-liberar. */
      if (destraveSigUsada && destraveMemoria
          && destraveMemoria.sig === destraveSigUsada) destraveMemoria = null;
      syncUltimoErro = ((err && err.code) || '') + ' ' + ((err && err.message) || err);
      setStatusFb('Erro ao sincronizar: ' + ((err && err.message) || err));
      setSyncEstado('err', 'Erro ao sincronizar');
      finalizarEnvio();
    });
  } catch (err) {
    if (syncSeqEmVoo === meuSeq) syncSeqEmVoo = 0;
    marcarPendenteEnvio();
    agendarRetryEnvioFb('enviar');
    fbEmVoo = Math.max(0, fbEmVoo - 1);
    fbEnvioAtivo = false;
    setStatusFb('Erro ao sincronizar: ' + (err?.message || err));
    setSyncEstado('err', 'Erro ao sincronizar');
  }
}
/* Perfil extensível: conhecido validado, desconhecido preservado com
   teto (aparelho antigo não apaga campo novo), campo social legado e
   segredo fora. naoDuplicados ausente = aparelho/backup antigo (não
   inventar nem apagar); presente (mesmo vazio) = estado conhecido. */
function limparPerfilMinimo(p, meta = null){
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const norm = typeof normalizarCoresAbas === 'function' ? normalizarCoresAbas(p.coresAbas) : (p.coresAbas && typeof p.coresAbas === 'object' ? {...p.coresAbas} : {});
  const out = Object.keys(norm).length ? {coresAbas: norm} : {};
  if (Object.hasOwn(p, 'naoDuplicados') && typeof normalizarNaoDuplicados === 'function') {
    let rawNd = p.naoDuplicados;
    if (Array.isArray(rawNd)) {
      rawNd = rawNd.map(g => Array.isArray(g) ? g.filter(id => !ehIdSegredoFb(String(id || '')))
        : (g && typeof g === 'object' && Array.isArray(g.ids) ? {...g, ids: g.ids.filter(id => !ehIdSegredoFb(String(id || '')))} : g));
    }
    const marcas = normalizarNaoDuplicados(rawNd, meta);
    if (marcas !== undefined) out.naoDuplicados = marcas;
  }
  const conhecidos = new Set(['coresAbas', 'naoDuplicados',
    'nome', 'foto', 'avatar', 'bio', 'email', 'uid', 'username', 'apelido']);
  return preservarDesconhecidosFb(p, out, conhecidos, 16384, meta, 'perfil');
}
let renderPrefsCoresAbasFn = null;
function obterCoresAbasAtuais(){
  return normalizarCoresAbas((perfil && perfil.coresAbas) || (prefs && prefs.coresAbas) || {});
}
function corEfetivaAba(k){
  const custom = obterCoresAbasAtuais()[k];
  if (custom) return custom;
  const cs = getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
  return /^#[0-9a-f]{6}$/i.test(cs) ? cs.toLowerCase() : PALETA_BASE[k];
}
function aplicarCoresConta(){
  const mapa = obterCoresAbasAtuais();
  prefs.coresAbas = mapa;
  gravarJSON(PREFS_KEY, prefs);
  aplicarCoresAbas(mapa);
  if (typeof renderPrefsCoresAbasFn === 'function') renderPrefsCoresAbasFn();
}
/* Secao adotada parcial (truncada sobre local vazio) fica marcada
   incompleta: o envio omite a secao ate a versao completa chegar, pra
   parcial nao virar verdade e deletar o excedente no outro aparelho. */
function secoesIncompletasFb(){
  try {
    const v = typeof lerJSON === 'function' ? lerJSON('hub-secoes-incompletas-v1', [])
      : JSON.parse(localStorage.getItem('hub-secoes-incompletas-v1') || '[]');
    return Array.isArray(v) ? v.filter(s => typeof s === 'string') : [];
  } catch { return []; }
}
function gravarSecoesIncompletasFb(lista){
  try {
    if (typeof gravarJSON === 'function') gravarJSON('hub-secoes-incompletas-v1', lista);
    else localStorage.setItem('hub-secoes-incompletas-v1', JSON.stringify(lista));
  } catch {}
}
function marcarSecoesIncompletasFb(secoes){
  const atual = new Set(secoesIncompletasFb());
  secoes.forEach(s => atual.add(s));
  gravarSecoesIncompletasFb([...atual]);
}
function limparSecoesIncompletasFb(secoes){
  const atual = secoesIncompletasFb();
  const restantes = atual.filter(s => !secoes.includes(s));
  if (restantes.length !== atual.length) gravarSecoesIncompletasFb(restantes);
}
function secaoLocalVaziaFb(local, secao){
  const loc = local ? local[secao] : null;
  if (Array.isArray(loc)) return loc.length === 0;
  if (!loc || typeof loc !== 'object') return true;
  if (secao === 'fontes') {
    const conhecidas = new Set(['tmdb', 'omdb', 'igdb', 'jikan', 'anilist', 'mangadex', 'openlibrary', 'googlebooks']);
    return !(loc.on && Object.keys(loc.on).some(k => !conhecidas.has(k)))
      && !(Array.isArray(loc.ordem) && loc.ordem.some(k => !conhecidas.has(k)));
  }
  if (secao === 'perfil') {
    return !Object.keys(loc).some(k => k === 'naoDuplicados'
      ? (Array.isArray(loc[k]) && loc[k].length > 0)
      : (k === 'coresAbas' ? Object.keys(loc[k] || {}).length > 0 : true));
  }
  return Object.keys(loc).length === 0;
}
function aplicarRemoto(d){
  // Modo erro de divergência (banco apagado/parcial): a nuvem pode
  // repovoar as chaves que faltam; o envio segue bloqueado até tudo
  // estar persistido de novo. A autorização é com ESCOPO (só as
  // escritas deste fluxo) e só abre depois de conferir que o remoto
  // está completo pras chaves faltantes — remoto incompleto re-bloqueia
  // em vez de desbloquear sync parcial sobre a nuvem.
  let fecharRecuperacao = () => {};
  // Sequência: no IndexedDB o avanço da base espera a confirmação da
  // escrita; se outro remoto mais novo chegar nesse meio-tempo, só ele
  // avança a base (o velho não regride nada).
  const seqAplicar = (aplicarRemoto._seq = (aplicarRemoto._seq || 0) + 1);
  const baseAntesAplicar = syncBase;
  const modoIdb = typeof persistenciaModo === 'function'
    && (persistenciaModo() === 'indexeddb' || persistenciaModo() === 'erro');
  // Relogio: idade da escrita alheia nao e offset (documento de 9min
  // atras deslocava -9min e edicoes novas perdiam). So aprende de
  // escrita fresca; o eco proprio aprende com a faixa larga.
  try {
    const tsServidor = d.atualizado && typeof d.atualizado.toMillis === 'function' ? d.atualizado.toMillis() : null;
    if (tsServidor) {
      const diff = tsServidor - Date.now();
      if (Math.abs(diff) <= 30000) {
        relogioOffset = diff;
        gravarRawLocal(RELOGIO_KEY, JSON.stringify(relogioOffset));
      }
    }
  } catch {}
  if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
  const local = dadosLocaisSync();
  let remoto;
  let secoesAusentes = [];
  let secoesTruncadas = [];
  if (typeof sanitizarDadosEntrada === 'function') {
    const saneado = sanitizarDadosEntrada(d, {fontesBase: configFontes, migrarIds: true});
    remoto = saneado.dados;
    secoesAusentes = saneado.ausentes || [];
    secoesTruncadas = saneado.truncadas || [];
  } else {
    const limparObj = typeof limparMapaSeguro === 'function' ? limparMapaSeguro : (x => x || {});
    remoto = {
      edicoes: limparObj(d.edicoes, {validarEdicao: true}),
      novos: (Array.isArray(d.novos) ? d.novos : []).filter(n => n && typeof n === 'object').map(n => ({...n, key: n.key || (n.c + '|' + n.t)})),
      capas: limparObj(d.capas, {preservarNulos: true}),
      colecoes: Array.isArray(d.colecoes) ? d.colecoes : [],
      perfil: limparPerfilMinimo(d.perfil),
      fontes: d.fontes ? {...configFontes, ...limparObj(d.fontes)} : {...configFontes}
    };
    if (d.escalaNotas !== 10) migrarNotasObjeto(remoto.edicoes, remoto.novos);
    if (typeof migrarIdsDados === 'function') remoto = {...remoto, ...migrarIdsDados(remoto).dados, fontes: remoto.fontes};
  }
  /* Seção ausente ou truncada no documento remoto NÃO apaga local: trata
     como "não mudou" (parcial nunca vira deleção silenciosa no outro lado). */
  secoesAusentes.forEach(secao => { remoto[secao] = syncClone(local[secao]); });
  if (secoesTruncadas.length) {
    const adotadasParciais = [];
    secoesTruncadas.forEach(secao => {
      if (['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes'].includes(secao)
          && secaoLocalVaziaFb(local, secao)) {
        adotadasParciais.push(secao); // parcial adotado, marcado incompleto
      } else {
        remoto[secao] = syncClone(local[secao]);
      }
    });
    if (adotadasParciais.length) marcarSecoesIncompletasFb(adotadasParciais);
    syncOrcamentoAviso = [syncOrcamentoAviso,
      'Recebimento parcial: ' + secoesTruncadas.join(', ') + ' acima do limite foi preservado neste aparelho.']
      .filter(Boolean).join(' ');
  }
  limparSecoesIncompletasFb(['edicoes', 'novos', 'capas', 'colecoes', 'perfil', 'fontes']
    .filter(s => !secoesAusentes.includes(s) && !secoesTruncadas.includes(s)));
  {
    const chavePorSecao = {edicoes: 'hub-midias-edicoes-v1', novos: 'hub-midias-novos-v1',
      capas: 'hub-midias-capas-v1', colecoes: 'hub-midias-colecoes-v1',
      perfil: 'hub-midias-perfil-v1', fontes: 'hub-midias-fontes-v1'};
    const faltando = (typeof persistenciaInfo === 'function'
      && persistenciaInfo().chavesFaltando) || [];
    const incompleto = secoesAusentes.some(secao => faltando.includes(chavePorSecao[secao]))
      || (!d.conquistasCfg && faltando.includes('hub-midias-conq-cfg-v1'));
    if (!incompleto && typeof persistenciaAutorizarRecuperacaoErro === 'function') {
      fecharRecuperacao = persistenciaAutorizarRecuperacaoErro() || (() => {});
    } else if (incompleto && faltando.length) {
      syncUltimoErro = 'Recuperação aguardando dados completos da nuvem (seção ausente no remoto); sincronização segue bloqueada pra proteger a nuvem.';
    }
  }
  try {
  /* Campo desconhecido de perfil/fontes que o aparelho antigo não
     conhece: ausência no remoto não é deleção — injeta o valor local
     pra deleção não propagar (desmarcar conhecido manda valor vazio). */
  const injetarDesconhecidosLocais = (remObj, locObj, conhecidos) => {
    if (!remObj || !locObj || typeof remObj !== 'object' || typeof locObj !== 'object') return remObj;
    const out = {...remObj};
    for (const [k, v] of Object.entries(locObj)) {
      if (!conhecidos.has(k) && !Object.hasOwn(out, k)) definirMapaFb(out, k, syncClone(v));
    }
    return out;
  };
  remoto.perfil = injetarDesconhecidosLocais(remoto.perfil, local.perfil, new Set(['coresAbas']));
  if (remoto.perfil && !Object.hasOwn(remoto.perfil, 'naoDuplicados')
      && typeof perfil !== 'undefined' && perfil && Object.hasOwn(perfil, 'naoDuplicados')) {
    remoto.perfil = {...remoto.perfil, naoDuplicados: syncClone(perfil.naoDuplicados)};
  }
  remoto.fontes = injetarDesconhecidosLocais(remoto.fontes, local.fontes, new Set(['ordem', 'on']));
  if (Array.isArray(remoto.colecoes) && Array.isArray(local.colecoes)) {
    const locColPorId = new Map(local.colecoes.filter(c => c && typeof c === 'object').map(c => [String(c.id), c]));
    remoto.colecoes = remoto.colecoes.map(rc => {
      if (!rc || typeof rc !== 'object') return rc;
      const lc = locColPorId.get(String(rc.id));
      return lc ? injetarDesconhecidosLocais(rc, lc, new Set(['id', 'nome', 'itens'])) : rc;
    });
  }
  const metaCfgRem = {truncadas: []};
  let remCfgPrelim = d.conquistasCfg ? normalizarConqCfg(d.conquistasCfg, metaCfgRem) : null;
  if (remCfgPrelim && metaCfgRem.truncadas.includes('conquistasCfg')) {
    const cfgLocalVaziaRem = !['ocultos', 'removidos', 'banners', 'destravados', 'travados',
      'destravadosId', 'travadosId'].some(sub => {
        const v = conquistasCfg ? conquistasCfg[sub] : null;
        return Array.isArray(v) ? v.length > 0
          : (v && typeof v === 'object' && Object.keys(v).length > 0);
      });
    if (!cfgLocalVaziaRem) {
      remCfgPrelim = snapshotCfgSync();
      syncOrcamentoAviso = [syncOrcamentoAviso,
        'Recebimento parcial: conquistasCfg acima do limite foi preservada neste aparelho.']
        .filter(Boolean).join(' ');
    }
  }
  if (remCfgPrelim) {
    /* Subsecao da cfg AUSENTE no payload = segurada por tamanho no outro
       aparelho (orcamento), nao delecao: injeta o local antes da mescla,
       igual secao ausente != vazia. Presente vazia continua delecao. */
    for (const sub of ['ocultos', 'destravados', 'travados', 'destravadosId',
      'travadosId', 'removidos', 'banners', 'psnWorker', 'prioridade']) {
      if (!Object.hasOwn(d.conquistasCfg, sub) && conquistasCfg
          && Object.hasOwn(conquistasCfg, sub)) {
        definirMapaFb(remCfgPrelim, sub, syncClone(conquistasCfg[sub]));
      }
    }
    const cfgComDesconhecidos = injetarDesconhecidosLocais(remCfgPrelim, conquistasCfg,
      new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']));
    Object.keys(cfgComDesconhecidos).forEach(k => {
      if (!Object.hasOwn(remCfgPrelim, k)) definirMapaFb(remCfgPrelim, k, cfgComDesconhecidos[k]);
    });
  }
  let base = syncBase || null;
  let baseCfg = syncBaseConqCfg || null;
  /* Formatos espelhados da marca (indice x identidade) precisam estar
     consistentes nos tres lados antes da guarda/mescla: marca presente
     so num formato num lado e ausente nos dois no outro ressuscitava
     pelo espelho da normalizacao final, fora do alcance do destrave. */
  const cfgLocalGuarda = normalizarConqCfg(conquistasCfg);
  const cfgBaseGuarda = baseCfg ? normalizarConqCfg(baseCfg) : null;
  let guardaRestaurar = {};
  let guardaRestaurarEntidades = {};
  let guardaAceitarEntidades = {};
  const baseOriginalGuarda = base;
  let guardaRestaurarCampos = [];
  let guardaRestaurarCfg = null;
  let guardaAlertas = [];
  let carimbosLocalMescla = syncCarimbos;
  /* Pico remoto: quem reancora e a guarda abaixo, pelo ritmo dos
     tombstones remotos (sem reancora cega no cruzamento da metade). */
  if (typeof aplicarGuardaEncolhimento === 'function') {
    const optsGuarda = {
      baseCfg: cfgBaseGuarda,
      localCfg: cfgLocalGuarda,
      remotoCfg: remCfgPrelim,
      carimbosLocal: syncCarimbos,
      carimbosRemoto: d.syncMeta?.carimbos || {},
      chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
      cfgEditadoLocalmente: conqCfgEditadoLocalmente,
      picos: guardaPicos,
      secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
    };
    let guarda = aplicarGuardaEncolhimento(base, local, remoto, optsGuarda);
    /* Destrave do combinado: perda grande somando os dois aparelhos nao
       tinha saida (ressuscitava em loop). Confirmar aqui aceita o
       combinado, cunha marcador/tombstones que viajam pro outro aparelho
       e reancora; recusar protege sem repetir o prompt pro mesmo estado
       (Diagnostico > Revisar queda bloqueada limpa a recusa). */
    const alertasCombinados = (guarda.alertas || []).filter(a => a.combinado);
    if (alertasCombinados.length && typeof confirm === 'function') {
      const textoSigComb = JSON.stringify(alertasCombinados.map(a =>
        [a.destraveKey || a.secao, [...(a.caminhos || [])].sort()]));
      let hashSigComb = 5381;
      for (let i = 0; i < textoSigComb.length; i++) {
        hashSigComb = ((hashSigComb << 5) + hashSigComb + textoSigComb.charCodeAt(i)) >>> 0;
      }
      const sigComb = 'comb:' + hashSigComb.toString(36) + ':' + textoSigComb.length;
      let recusaComb = null;
      try { recusaComb = lerJSON('hub-guarda-destrave-v1', null); } catch {}
      if (!(recusaComb && !recusaComb.ok && recusaComb.sig === sigComb)) {
        const aceitouComb = confirm(
          `Perda grande somando os dois aparelhos (${alertasCombinados.map(a => a.secao + (a.campo ? '.' + a.campo : '')).join(', ')}).\n\n`
          + 'Se foi você apagando/alterando de propósito nos dois aparelhos, confirme para aceitar e sincronizar. '
          + 'Se não foi, cancele: os dados ficam protegidos e nada é apagado.');
        if (aceitouComb) {
          const agoraComb = agoraSync();
          const carComb = {...syncCarimbos};
          const carCombMescla = {...syncCarimbos};
          for (const a of alertasCombinados) {
            carComb[`guarda|${a.secao}|__destrave`] = agoraComb;
            for (const caminho of (a.caminhos || [])) {
              if (a.campo) {
                let ck = caminho;
                if ((a.secao === 'perfil' || a.secao === 'fontes') && caminho.includes('.')) {
                  ck = caminho.slice(0, caminho.lastIndexOf('.'));
                } else if (a.secao.startsWith('conquistasCfg.') && caminho.endsWith('|')) {
                  ck = caminho.slice(0, -1);
                }
                if (!Number(carComb[ck])) {
                  carComb[ck] = agoraComb;
                  /* Prova do destrave nao e edicao local: fora da mescla,
                     senao o valor velho local venceria o renomeio remoto. */
                  delete carCombMescla[ck];
                }
              } else {
                const [secEnt, idEnt] = typeof syncSplitCaminho === 'function'
                  ? syncSplitCaminho(caminho) : caminho.split('|');
                if (secEnt === 'novos' || secEnt === 'colecoes' || secEnt.startsWith('conquistasCfg.')) {
                  carComb[`${secEnt}|${idEnt}|__excluido`] = agoraComb;
                } else if (secEnt === 'perfil' || secEnt === 'fontes') {
                  const ponto = idEnt.indexOf('.');
                  if (ponto > 0) carComb[`${secEnt}||${idEnt.slice(0, ponto)}`] = agoraComb;
                  carComb[`${secEnt}||${idEnt}`] = agoraComb;
                } else if (secEnt === 'edicoes' || secEnt === 'capas') {
                  /* Carimbo sec|id| de item que sumiu de um lado vira prova
                     de vida na mescla e ressuscita: quem cobre e o tombstone
                     do item. So cunha o carimbo se o item fica nos dois. */
                  const idItemComb = item => String(item && (Object.hasOwn(item, 'key') ? item.key : item.id));
                  const itemFica = (local.novos || []).some(item => idItemComb(item) === idEnt)
                    && (remoto.novos || []).some(item => idItemComb(item) === idEnt);
                  if (itemFica) carComb[`${secEnt}|${idEnt}|`] = agoraComb;
                  else carComb[`novos|${idEnt}|__excluido`] = agoraComb;
                } else {
                  carComb[`${secEnt}|${idEnt}|`] = agoraComb;
                }
              }
            }
          }
          for (const [ckComb, tsComb] of Object.entries(carComb)) {
            if (ckComb.endsWith('|__excluido') || ckComb.endsWith('|__destrave')) {
              /* Tombstone cfg de marca presente neste aparelho viraria
                 prova de vida na mescla da cfg: fica so no syncCarimbos
                 (viaja), fora dos carimbos da mescla. */
              const mCfgComb = /^conquistasCfg\.([^|]+)\|(.+)\|__excluido$/.exec(ckComb);
              if (mCfgComb && typeof idsSubCfg === 'function'
                  && idsSubCfg(cfgLocalGuarda, mCfgComb[1]).has(mCfgComb[2])) continue;
              carCombMescla[ckComb] = tsComb;
            }
          }
          carimbosLocalMescla = carCombMescla;
          syncCarimbos = carComb;
          guarda = aplicarGuardaEncolhimento(base, local, remoto, {
            ...optsGuarda,
            carimbosLocal: carComb,
            destraveCombinado: alertasCombinados.map(a => a.destraveKey || a.secao)
          });
        } else {
          gravarRawLocal('hub-guarda-destrave-v1', JSON.stringify(
            {sig: sigComb, ok: false, combinado: true, em: agoraSync()}));
        }
      }
    }
    base = guarda.baseSeguro;
    baseCfg = guarda.baseCfgSeguro;
    guardaRestaurar = guarda.restaurar || {};
    guardaRestaurarEntidades = guarda.restaurarEntidades || {};
    guardaAceitarEntidades = guarda.aceitarEntidades || {};
    guardaRestaurarCampos = guarda.restaurarCampos || [];
    guardaRestaurarCfg = guarda.restaurarCfg || null;
    guardaAlertas = guarda.alertas || [];
    gravarGuardaPicos(guarda.picos);
    if (guarda.alertas.length) {
      const agoraA = agoraSync();
      guarda.alertas.forEach(a => {
        registrarConflitos([{
          caminho: `guarda|${a.secao}|encolhimento`,
          local: a.qtdLocal,
          remoto: a.qtdRemoto,
          vencedor: 'protegido',
          em: agoraA
        }]);
      });
      syncUltimoErro = `Guarda de proteção acionada (${guarda.alertas.map(a => a.secao).join(', ')}): dados preservados por união segura.`;
      toast('Proteção de sincronização acionada: perda brusca bloqueada (detalhes no Diagnóstico).');
    }
  }
  const mescla = typeof syncMesclar === 'function'
    ? syncMesclar(base, local, remoto, carimbosLocalMescla, d.syncMeta?.carimbos || {}, agoraSync())
    : {dados: remoto, conflitos: [], carimbos: {}};
  const dados = mescla.dados;
  /* Ordem das listas: a mais recente (carimbo __ordem*) vence; sem
     carimbo, adota a remota se a local nao saiu da base. */
  const aplicarOrdemRemota = (lista, ordemRemota, caminhoCarimbo, listaBase, listaLocal, campo) => {
    if (!Array.isArray(lista) || !Array.isArray(ordemRemota) || !ordemRemota.length) return lista;
    const idDe = i => String(i && (Object.hasOwn(i, campo) ? i[campo] : i.id));
    const ordemLocal = (listaLocal || []).map(idDe);
    const ordemBase = (listaBase || []).map(idDe);
    const tsL = Number(syncCarimbos[caminhoCarimbo]) || 0;
    const tsR = Number(d.syncMeta?.carimbos?.[caminhoCarimbo]) || 0;
    const mesmoConjunto = [...ordemRemota].sort().join('\n') === [...ordemLocal].sort().join('\n');
    const adotar = tsR > tsL
      || (tsR === tsL && tsR > 0 && JSON.stringify(ordemRemota) > JSON.stringify(ordemLocal))
      || (tsR === 0 && tsL === 0 && JSON.stringify(ordemLocal) === JSON.stringify(ordemBase)
          && JSON.stringify(ordemRemota) !== JSON.stringify(ordemLocal))
      /* Ambos reordenaram sem carimbo (podado >90d): maior JSON vence
         nos dois lados, em vez de cada um ficar com a sua ordem. */
      || (tsR === 0 && tsL === 0 && mesmoConjunto
          && JSON.stringify(ordemLocal) !== JSON.stringify(ordemBase)
          && JSON.stringify(ordemRemota) > JSON.stringify(ordemLocal));
    if (!adotar) return lista;
    const pos = new Map(ordemRemota.map((id, i) => [String(id), i]));
    return [...lista].sort((a, b) => {
      const pa = pos.has(idDe(a)) ? pos.get(idDe(a)) : ordemRemota.length;
      const pb = pos.has(idDe(b)) ? pos.get(idDe(b)) : ordemRemota.length;
      return pa - pb;
    });
  };
  dados.novos = aplicarOrdemRemota(dados.novos, d.ordemNovos, 'perfil||__ordemNovos', base?.novos, local.novos, 'key');
  dados.colecoes = aplicarOrdemRemota(dados.colecoes, d.ordemColecoes, 'perfil||__ordemColecoes', base?.colecoes, local.colecoes, 'id');
  /* Ambos zerados com base cheia: a guarda manda restaurar da base. */
  Object.entries(guardaRestaurar).forEach(([secao, valor]) => { dados[secao] = valor; });
  /* Esvaziamento/renomeio em massa de campos do lado remoto: restaura so os
     caminhos cujo valor mesclado veio do lado alertado, sem sobrescrever
     edicao local mais nova, sem apagar membro local adicionado a colecao e
     sem recriar edicao orfa de item excluido. */
  if (guardaRestaurarCampos.length) {
    const mapaLocalRest = typeof syncAchatar === 'function' ? syncAchatar(local) : new Map();
    const mapaBaseRest = base && typeof syncAchatar === 'function' ? syncAchatar(base) : new Map();
    const idsNovosFinal = typeof syncEntidades === 'function' ? syncEntidades(dados, 'novos') : new Set();
    const idsNovosBase = base && typeof syncEntidades === 'function' ? syncEntidades(base, 'novos') : new Set();
    const carUnidos = {...syncCarimbos, ...(d.syncMeta?.carimbos || {})};
    guardaRestaurarCampos.forEach(({secao, entidade, campo, valor, caminho, lado, subMapa}) => {
      if (lado === 'local' || secao.startsWith('conquistasCfg.')) return;
      const cKey = caminho || `${secao}|${entidade}|${campo}`;
      const ck = subMapa ? `${secao}||${entidade}` : cKey;
      const vBase = subMapa ? (base?.[secao]?.[entidade]?.[campo]) : mapaBaseRest.get(cKey);
      const vLocal = subMapa ? (local?.[secao]?.[entidade]?.[campo]) : mapaLocalRest.get(cKey);
      const ehAmbos = lado === 'ambos';
      const edLocalSobrevive = vMescla => !ehAmbos && !syncIgual(vBase, vLocal) && syncIgual(vMescla, vLocal);
      if (secao === 'perfil' || secao === 'fontes') {
        if (!dados[secao] || typeof dados[secao] !== 'object') dados[secao] = {};
        if (subMapa) {
          const alvoSub = lerMapaFb(dados[secao], entidade);
          const subObj = (alvoSub && typeof alvoSub === 'object' && !Array.isArray(alvoSub)) ? {...alvoSub} : {};
          if (edLocalSobrevive(lerMapaFb(subObj, campo))) return;
          if (valor === undefined) delete subObj[campo];
          else definirMapaFb(subObj, campo, syncClone(valor));
          definirMapaFb(dados[secao], entidade, subObj);
        } else {
          if (edLocalSobrevive(lerMapaFb(dados[secao], campo))) return;
          if (valor === undefined) delete dados[secao][campo];
          else definirMapaFb(dados[secao], campo, syncClone(valor));
        }
      } else if (secao === 'edicoes') {
        if (idsNovosBase.has(String(entidade)) && !idsNovosFinal.has(String(entidade))) return;
        if (!dados.edicoes || typeof dados.edicoes !== 'object' || !Object.hasOwn(dados.edicoes, entidade)
            || !dados.edicoes[entidade] || typeof dados.edicoes[entidade] !== 'object') return;
        if (edLocalSobrevive(lerMapaFb(dados.edicoes[entidade], campo))) return;
        definirMapaFb(dados.edicoes[entidade], campo, syncClone(valor));
      } else if (secao === 'capas') {
        if (idsNovosBase.has(String(entidade)) && !idsNovosFinal.has(String(entidade))) return;
        if (!dados.capas || typeof dados.capas !== 'object') return;
        if (edLocalSobrevive(lerMapaFb(dados.capas, entidade))) return;
        if (valor === undefined) delete dados.capas[entidade];
        else definirMapaFb(dados.capas, entidade, syncClone(valor));
      } else if (secao === 'novos' || secao === 'colecoes') {
        const lista = Array.isArray(dados[secao]) ? dados[secao] : [];
        const item = lista.find(n => n && typeof n === 'object'
          && String(Object.hasOwn(n, 'key') ? n.key : n.id) === String(entidade));
        if (!item) return;
        if (secao === 'colecoes' && campo === 'itens') {
          if (edLocalSobrevive(item.itens)) return;
          if (ehAmbos) {
            const baseAmbos = (Array.isArray(valor) ? valor : []).map(String).filter(mId =>
              !(idsNovosBase.has(mId) && !idsNovosFinal.has(mId))
              && !(Number(lerMapaFb(carUnidos, `novos|${mId}|__excluido`)) > 0 && !idsNovosFinal.has(mId)));
            definirMapaFb(item, 'itens', baseAmbos);
            return;
          }
          const atuais = Array.isArray(item.itens) ? item.itens.map(String) : [];
          const localSet = Array.isArray(vLocal) ? new Set(vLocal.map(String)) : null;
          const alertaLocalNeste = guardaAlertas.some(a => a.secao === 'colecoes' && a.lado === 'local'
            && (!a.campo || (Array.isArray(a.caminhos) && a.caminhos.includes(cKey))));
          const localAlterou = localSet !== null && !syncIgual(vBase, vLocal) && !alertaLocalNeste;
          const baseMembros = (Array.isArray(valor) ? valor : []).map(String).filter(mId =>
            !(idsNovosBase.has(mId) && !idsNovosFinal.has(mId))
            && !(Number(lerMapaFb(carUnidos, `novos|${mId}|__excluido`)) > 0 && !idsNovosFinal.has(mId))
            && (!localAlterou || localSet.has(mId)));
          const baseSet = new Set((Array.isArray(valor) ? valor : []).map(String));
          const extrasLocais = (Array.isArray(vLocal) ? vLocal.map(String) : [])
            .filter(mId => !baseSet.has(mId) && !(idsNovosBase.has(mId) && !idsNovosFinal.has(mId)));
          const combinados = [...atuais];
          [...baseMembros, ...extrasLocais].forEach(mId => { if (!combinados.includes(mId)) combinados.push(mId); });
          definirMapaFb(item, 'itens', combinados);
          return;
        }
        if (edLocalSobrevive(lerMapaFb(item, campo))) return;
        definirMapaFb(item, campo, syncClone(valor));
      }
    });
  }
  /* Protecao parcial do combinado: legitimo (ritmo/marcador) fica apagado,
     descoberto volta da base — sem ressuscitar o lado legitimo. */
  if (baseOriginalGuarda && (Object.keys(guardaAceitarEntidades).length
      || Object.keys(guardaRestaurarEntidades).length)) {
    const idItemDados = item => String(item && (Object.hasOwn(item, 'key') ? item.key : item.id));
    const igualBase = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const mexerEntidade = (secao, id, aceitar) => {
      const baseSec = baseOriginalGuarda[secao];
      if (secao === 'novos' || secao === 'colecoes') {
        const itemBase = (Array.isArray(baseSec) ? baseSec : []).find(item => idItemDados(item) === id);
        const lista = Array.isArray(dados[secao]) ? dados[secao] : [];
        const itemAtual = lista.find(item => idItemDados(item) === id);
        if (aceitar) {
          if (itemAtual && igualBase(itemAtual, itemBase)) {
            dados[secao] = lista.filter(item => idItemDados(item) !== id);
            if (secao === 'novos') {
              if (dados.edicoes && igualBase(dados.edicoes[id], baseOriginalGuarda.edicoes?.[id])) delete dados.edicoes[id];
              if (dados.capas && igualBase(dados.capas[id], baseOriginalGuarda.capas?.[id])) delete dados.capas[id];
            }
          }
        } else if (!itemAtual && itemBase) {
          dados[secao] = [...lista, syncClone(itemBase)];
          if (secao === 'novos') {
            if (baseOriginalGuarda.edicoes?.[id] && !dados.edicoes?.[id]) {
              dados.edicoes = {...(dados.edicoes || {}), [id]: syncClone(baseOriginalGuarda.edicoes[id])};
            }
            if (baseOriginalGuarda.capas && Object.hasOwn(baseOriginalGuarda.capas, id)
                && !(dados.capas && Object.hasOwn(dados.capas, id))) {
              dados.capas = {...(dados.capas || {}), [id]: syncClone(baseOriginalGuarda.capas[id])};
            }
          }
        }
      } else if (secao === 'edicoes' || secao === 'capas') {
        if (!dados[secao] || typeof dados[secao] !== 'object') dados[secao] = {};
        if (aceitar) {
          if (Object.hasOwn(dados[secao], id) && igualBase(dados[secao][id], baseSec?.[id])) {
            delete dados[secao][id];
          }
        } else if (!Object.hasOwn(dados[secao], id) && baseSec && Object.hasOwn(baseSec, id)) {
          definirMapaFb(dados[secao], id, syncClone(baseSec[id]));
        }
      } else if (secao === 'perfil' || secao === 'fontes') {
        if (!dados[secao] || typeof dados[secao] !== 'object') dados[secao] = {};
        const ponto = id.indexOf('.');
        if (ponto <= 0) {
          if (aceitar) {
            if (Object.hasOwn(dados[secao], id) && igualBase(dados[secao][id], baseSec?.[id])) delete dados[secao][id];
          } else if (!Object.hasOwn(dados[secao], id) && baseSec && Object.hasOwn(baseSec, id)) {
            definirMapaFb(dados[secao], id, syncClone(baseSec[id]));
          }
          return;
        }
        const pai = id.slice(0, ponto), sub = id.slice(ponto + 1);
        const basePai = baseSec?.[pai];
        if (Array.isArray(basePai)) {
          const identidade = x => (x && typeof x === 'object') ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x)) : String(x);
          const atual = Array.isArray(dados[secao][pai]) ? dados[secao][pai] : [];
          if (aceitar) dados[secao][pai] = atual.filter(x => identidade(x) !== sub);
          else if (!atual.some(x => identidade(x) === sub)) {
            const membroBase = basePai.find(x => identidade(x) === sub);
            if (membroBase !== undefined) dados[secao][pai] = [...atual, syncClone(membroBase)];
          }
        } else if (basePai && typeof basePai === 'object') {
          if (!dados[secao][pai] || typeof dados[secao][pai] !== 'object') dados[secao][pai] = {};
          if (aceitar) {
            if (Object.hasOwn(dados[secao][pai], sub) && igualBase(dados[secao][pai][sub], basePai[sub])) {
              delete dados[secao][pai][sub];
            }
          } else if (!Object.hasOwn(dados[secao][pai], sub) && Object.hasOwn(basePai, sub)) {
            definirMapaFb(dados[secao][pai], sub, syncClone(basePai[sub]));
          }
        }
      }
    };
    Object.entries(guardaAceitarEntidades).forEach(([secao, ids]) =>
      (ids || []).forEach(id => mexerEntidade(secao, String(id), true)));
    Object.entries(guardaRestaurarEntidades).forEach(([secao, ids]) =>
      (ids || []).forEach(id => mexerEntidade(secao, String(id), false)));
  }
  /* Poda de órfãos provados por tombstone (item de coleção excluído). */
  if (typeof podarOrfaosComTombstone === 'function') {
    const poda = podarOrfaosComTombstone(dados, {...syncCarimbos, ...(d.syncMeta?.carimbos || {})});
    if (poda.mudou) dados.colecoes = poda.dados.colecoes;
  }
  if (typeof podarNaoDuplicadosOrfaos === 'function' && dados.perfil
      && Object.hasOwn(dados.perfil, 'naoDuplicados')) {
    dados.perfil = {...dados.perfil, naoDuplicados: podarNaoDuplicadosOrfaos(
      dados.perfil.naoDuplicados,
      (dados.novos || []).map(n => String(n && (Object.hasOwn(n, 'key') ? n.key : n.id))),
      {...syncCarimbos, ...(d.syncMeta?.carimbos || {})})};
  }
  if (mescla.conflitos.length) {
    registrarConflitos(mescla.conflitos);
    toast(mescla.conflitos.length === 1
      ? 'Um conflito de sincronização foi resolvido pela edição mais recente. Detalhes no Diagnóstico.'
      : `${mescla.conflitos.length} conflitos de sincronização resolvidos pela edição mais recente. Detalhes no Diagnóstico.`);
  }
  let cfgDifere = false;
  let okPersist = true;
  let baseCfgPendente = null;
  fbAplicandoRemoto = true;
  try {
    edicoes = dados.edicoes;
    novos = dados.novos;
    capas = dados.capas;
    colecoes = dados.colecoes;
    perfil = limparPerfilMinimo(dados.perfil);
    configFontes = typeof sanitizarFontes === 'function' ? sanitizarFontes(dados.fontes, configFontes) : {...configFontes, ...dados.fontes};
    normalizarFontes();
    okPersist = [
      gravarJSON(EDICOES_KEY, edicoes),
      gravarJSON(NOVOS_KEY, novos),
      gravarJSON(CAPAS_KEY, capas),
      gravarJSON(COLECOES_KEY, colecoes),
      gravarJSON(PERFIL_KEY, perfil),
      gravarFontes()
    ].every(v => v !== false);
    aplicarCoresConta();
    if (d.conquistasSeparadas) { conqSeparacaoEvidenciaSessao = true; marcarConqSeparadas(true); }
    if (d.itensSeparados) { itensSeparacaoEvidenciaSessao = true; marcarItensSeparados(true); }
    if (!d.conquistasSeparadas && Object.keys(conquistasSync || {}).length
        && !(d.conquistas && typeof d.conquistas === 'object' && Object.keys(d.conquistas).length)) {
      /* Conquistas inline sumiram da nuvem: reenvia as locais. */
      cfgDifere = true;
    }
    if (!d.conquistasSeparadas && d.conquistas && typeof d.conquistas === 'object' && !Array.isArray(d.conquistas) && Object.keys(d.conquistas).length) {
      const metaConqRem = {truncadas: []};
      const remotas = sanitizarConquistasParaSync(d.conquistas, metaConqRem);
      if (metaConqRem.truncadas.length) {
        syncOrcamentoAviso = [syncOrcamentoAviso,
          'Recebimento parcial: conquistas acima do limite (resumo preservado).']
          .filter(Boolean).join(' ');
      }
      Object.entries(remotas).forEach(([id, ent]) => {
        const atual = lerMapaFb(conquistasSync, id);
        definirMapaFb(conquistasSync, id, typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(atual, ent) : ent);
      });
      gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
    } else if (d.conquistasSeparadas && fbConqPronto
        && typeof persistenciaModo === 'function' && persistenciaModo() === 'erro') {
      gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync || {}));
    }
    if (d.conquistasCfg) {
      const workerAntes = conquistasCfg.psnWorker || '';
      const origAntes = origemWorkerLocal(workerAntes);
      const rawWorkerRem = typeof d.conquistasCfg.psnWorker === 'string' ? d.conquistasCfg.psnWorker.trim().replace(/\/+$/, '') : '';
      const remWorkerInseguro = !!(rawWorkerRem && !origemWorkerLocal(rawWorkerRem));
      const psnKeyLocal = conquistasCfg.psnKey || (() => { try { return (localStorage.getItem('hub-psn-key-v1') || '').trim(); } catch { return ''; } })();
      const remCfg = remCfgPrelim || normalizarConqCfg(d.conquistasCfg);
      if (remWorkerInseguro) {
        remCfg.psnWorker = workerAntes;
        syncUltimoErro = 'Endereço Worker PSN inválido recusado (exige https://).';
      }
      const mescladoCfg = typeof mesclarConqCfg === 'function'
        ? mesclarConqCfg(baseCfg, cfgLocalGuarda, remCfg, carimbosLocalMescla,
            (d.syncMeta && d.syncMeta.carimbos) || {})
        : remCfg;
      conquistasCfg = normalizarConqCfg(mescladoCfg);
      const origDepois = origemWorkerLocal(conquistasCfg.psnWorker);
      if (origDepois && origDepois !== origAntes) {
        const aceitarNovoWorker = typeof confirm === 'function' && confirm(`A sincronização apontou o Worker PlayStation para:\n${conquistasCfg.psnWorker}\n\nAceitar este Worker? Por segurança, nenhuma chave atual será vinculada ao novo endereço sem confirmação.`);
        if (!aceitarNovoWorker) {
          conquistasCfg.psnWorker = workerAntes;
          if (psnKeyLocal) conquistasCfg.psnKey = psnKeyLocal;
          syncUltimoErro = 'Troca automática de Worker PSN bloqueada sem sua confirmação.';
          toast('Troca automática do Worker PSN cancelada; chaves protegidas.');
        } else {
          conquistasCfg.psnKey = '';
          definirOrigemPendenteWorker();
          try { localStorage.removeItem('hub-psn-key-v1'); } catch {}
          toast('Worker PSN alterado — confirme suas chaves nas configurações para este novo endereço.');
        }
      } else if (psnKeyLocal) {
        conquistasCfg.psnKey = psnKeyLocal;
        // Sem auto-confirmação: origem pendente continua pendente até o
        // Pedro confirmar nas configurações.
      }
      if (gravarJSON(CONQ_CFG_KEY, conquistasCfg) === false) okPersist = false;
      const remSem = {...remCfg}; delete remSem.psnKey;
      const atuSem = {...conquistasCfg}; delete atuSem.psnKey;
      if (okPersist && (!baseCfg || !syncBaseConqCfg || JSON.stringify(baseCfg) === JSON.stringify(syncBaseConqCfg))) {
        // No IndexedDB a base da cfg também só avança com a escrita
        // confirmada (INV-2), junto com a base dos dados.
        if (modoIdb) baseCfgPendente = remSem;
        else syncBaseConqCfg = remSem;
      }
      cfgDifere = typeof syncIgual === 'function'
        ? !syncIgual(atuSem, remSem)
        : JSON.stringify(atuSem) !== JSON.stringify(remSem);
      syncUltimoCfg = snapshotCfgSync();
    }
    if (guardaRestaurarCfg) {
      /* Marcas protegidas voltam da base por uniao (chave/Worker locais
         ficam): readiciona o que a mescla apagou — inclusive via
         tombstone do outro lado apos recusa do destrave combinado —
         sem desfazer adicao/edicao legitima do ciclo. */
      const cfgRestaurada = {...conquistasCfg};
      for (const [subRest, valorBaseRest] of Object.entries(guardaRestaurarCfg)) {
        if (subRest === 'psnWorker' || subRest === 'psnKey') continue;
        const atualRest = conquistasCfg[subRest];
        if (Array.isArray(valorBaseRest)) {
          cfgRestaurada[subRest] = [...new Set([
            ...(Array.isArray(atualRest) ? atualRest : []), ...valorBaseRest])];
        } else if (valorBaseRest && typeof valorBaseRest === 'object') {
          const uniaoRest = {...valorBaseRest};
          for (const [kRest, vRest] of Object.entries(
              atualRest && typeof atualRest === 'object' && !Array.isArray(atualRest) ? atualRest : {})) {
            const baseKRest = valorBaseRest[kRest];
            uniaoRest[kRest] = (baseKRest && typeof baseKRest === 'object' && !Array.isArray(baseKRest)
                && vRest && typeof vRest === 'object' && !Array.isArray(vRest))
              ? {...baseKRest, ...vRest} : vRest;
          }
          cfgRestaurada[subRest] = uniaoRest;
        } else if (atualRest === undefined) {
          cfgRestaurada[subRest] = valorBaseRest;
        }
      }
      conquistasCfg = normalizarConqCfg({
        ...cfgRestaurada,
        psnWorker: conquistasCfg.psnWorker || guardaRestaurarCfg.psnWorker || '',
        psnKey: conquistasCfg.psnKey || ''
      });
      if (gravarJSON(CONQ_CFG_KEY, conquistasCfg) === false) okPersist = false;
      syncUltimoCfg = snapshotCfgSync();
      cfgDifere = true;
    }
    const cfgRestCampos = guardaRestaurarCampos.filter(rc => rc.lado !== 'local' && rc.secao.startsWith('conquistasCfg.'));
    if (cfgRestCampos.length) {
      let restouCfg = false;
      cfgRestCampos.forEach(({secao, entidade, valor, lado}) => {
        const sub = secao.slice('conquistasCfg.'.length);
        const ehAmbos = lado === 'ambos';
        const vBase = baseCfg?.[sub]?.[entidade];
        const locCfgCur = snapshotCfgSync();
        const vLocal = locCfgCur?.[sub]?.[entidade];
        const vMescla = conquistasCfg?.[sub]?.[entidade];
        if (!ehAmbos && !syncIgual(vBase, vLocal) && syncIgual(vMescla, vLocal)) return;
        if (!conquistasCfg[sub] || typeof conquistasCfg[sub] !== 'object' || Array.isArray(conquistasCfg[sub])) {
          conquistasCfg[sub] = {};
        }
        definirMapaFb(conquistasCfg[sub], entidade, syncClone(valor));
        restouCfg = true;
      });
      if (restouCfg) {
        conquistasCfg = normalizarConqCfg(conquistasCfg);
        if (gravarJSON(CONQ_CFG_KEY, conquistasCfg) === false) okPersist = false;
        syncUltimoCfg = snapshotCfgSync();
        cfgDifere = true;
      }
    }
  } finally { fbAplicandoRemoto = false; }
  if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
  const avancarBase = () => {
    syncEcoPendente = null;
    syncBase = remoto;
    if (baseCfgPendente) syncBaseConqCfg = baseCfgPendente;
    // Carimbos da mescla + os que nasceram localmente durante a espera
    // da confirmação (vale o mais recente de cada caminho, podando futuro).
    const agoraBase = agoraSync();
    const tetoBase = agoraBase + MAX_RELOGIO_OFFSET;
    const carimbosMesclados = {};
    Object.entries(mescla.carimbos || {}).forEach(([c, ts]) => {
      const n = Number(ts);
      if (Number.isFinite(n) && n > 0) carimbosMesclados[c] = n > tetoBase ? agoraBase : n;
    });
    Object.entries(syncCarimbos || {}).forEach(([c, ts]) => {
      const n0 = Number(ts);
      const n = (Number.isFinite(n0) && n0 > tetoBase) ? agoraBase : n0;
      if (!Object.hasOwn(carimbosMesclados, c) || n > Number(carimbosMesclados[c])) {
        carimbosMesclados[c] = n;
      }
    });
    syncCarimbos = carimbosMesclados;
    syncUltimoLocal = dadosLocaisSync();
  };
  const posAplicar = () => {
    recarregarItens();
    // Se este aparelho guarda listas completas com desbloqueios (o PC que lê a
    // pasta da Steam) e o que veio da nuvem estava resumido/truncado, reconstrói
    // e reenvia a versão completa. Só envia se algo realmente mudar.
    if (typeof reconstruirConquistasSync === 'function'
        && typeof steamLocal !== 'undefined' && steamLocal
        && Object.values(steamLocal).some(e => Array.isArray(e?.achs) && e.achs.some(a => a && a[5]))) {
      reconstruirConquistasSync(true);
    }
    montarFontes();
    if (typeof preencherCamposChaves === 'function') preencherCamposChaves();
    if (typeof atualizarStatusPsnUI === 'function') atualizarStatusPsnUI();
    if (typeof atualizarStatusSteamUI === 'function') atualizarStatusSteamUI();
    render();
  };
  const difereDoRemoto = () => {
    const achatadoLocal = typeof syncAchatar === 'function' ? syncAchatar(dadosLocaisSync()) : null;
    const achatadoRemoto = typeof syncAchatar === 'function' ? syncAchatar(remoto) : null;
    return !achatadoLocal || achatadoLocal.size !== achatadoRemoto.size ||
      [...achatadoLocal].some(([c, v]) => !syncIgual(v, achatadoRemoto.has(c) ? achatadoRemoto.get(c) : undefined));
  };
  if (!modoIdb) {
    const basePersistida = okPersist && confirmarPersistenciaDadosLocais();
    if (basePersistida) {
      avancarBase();
      if (!gravarSyncLocal()) {
        marcarPendenteFb();
        agendarRetryEnvioFb('enviar');
        setSyncEstado('err', 'Armazenamento local cheio');
        return;
      }
    } else {
      marcarPendenteFb();
      agendarRetryEnvioFb('enviar');
      syncUltimoErro = 'Armazenamento local cheio: base de sync mantida para não reverter dados.';
      setSyncEstado('err', 'Armazenamento local cheio');
    }
    posAplicar();
    // Se a mescla guardou algo deste aparelho que a nuvem ainda não tem, envia.
    if (basePersistida && (difereDoRemoto() || cfgDifere)) agendarEnvio();
    return;
  }
  // IndexedDB: mostra a mescla já, mas a base só avança depois que a
  // escrita dos dados confirmar (INV-2). Reload no meio: dados e base
  // persistidos continuam coerentes e a mescla se refaz.
  posAplicar();
  const difere = difereDoRemoto();
  (async () => {
    const promessaConfirmar = typeof persistenciaComRecuperacaoErro === 'function'
      ? persistenciaComRecuperacaoErro(() => confirmarPersistenciaDadosLocaisAsync())
      : confirmarPersistenciaDadosLocaisAsync();
    const okDados = okPersist && await promessaConfirmar;
    if (seqAplicar !== aplicarRemoto._seq) return;
    if (!okDados) {
      marcarPendenteFb();
      agendarRetryEnvioFb('enviar');
      syncUltimoErro = 'Armazenamento local cheio: base de sync mantida para não reverter dados.';
      setSyncEstado('err', 'Armazenamento local cheio');
      return;
    }
    if (syncBase !== baseAntesAplicar && syncBase !== remoto) {
      /* Envio avancou a base enquanto a confirmacao esperava: se ele
         gravou o snapshot velho na nuvem, o estado mesclado (com o remoto
         mais novo) precisa ser reenviado — nunca ficar so local. */
      agendarEnvio();
      return;
    }
    const prevBase = syncBase, prevBaseCfg = syncBaseConqCfg;
    const prevCarimbos = syncCarimbos, prevUltLocal = syncUltimoLocal;
    avancarBase();
    const promessaGravarSync = typeof persistenciaComRecuperacaoErro === 'function'
      ? persistenciaComRecuperacaoErro(() => gravarSyncLocalConfirmado())
      : gravarSyncLocalConfirmado();
    if (!(await promessaGravarSync)) {
      if (seqAplicar === aplicarRemoto._seq && syncBase === remoto) {
        syncBase = prevBase;
        syncBaseConqCfg = prevBaseCfg;
        syncCarimbos = prevCarimbos;
        syncUltimoLocal = prevUltLocal;
      }
      marcarPendenteFb();
      agendarRetryEnvioFb('enviar');
      setSyncEstado('err', 'Armazenamento local cheio');
      return;
    }
    if (difere || cfgDifere) agendarEnvio();
  })().catch(err => {
    if (typeof registrarErroApp === 'function') registrarErroApp('aplicar-remoto-idb', err);
  });
  } finally { fecharRecuperacao(); }
}
/* Migração legado -> itens separados: escreve os documentos dos itens e
   só então marca migrado (o marcador no principal vai no envio seguinte).
   Sem permissão nas regras, fica no modo legado sem perder nada e tenta
   de novo depois (throttle de 30s) — atualizou as regras, migra sozinho. */
async function migrarItensSeNecessario(dadosOpt, carimbosOpt, jaGuardado){
  if (!fbDocRef || !fbDocPronto || itensSeparados || !fbItensCol) return false;
  if (ultimoPrincipalRemoto === undefined) return false; // ainda não viu o remoto
  if (bloqueioItensSeparadosSemPermissao()) return false; // negado com evidencia: nao escreve as cegas
  if (!fbItensPronto && !itensIndisponivel) return false;
  if (Date.now() - itensMigracaoUltimaTentativa < 30000) return false;
  const enviados = dadosOpt || dadosLocaisSync();
  if (!jaGuardado && syncBase && typeof aplicarGuardaEncolhimento === 'function') {
    const cfgSem = {...conquistasCfg}; delete cfgSem.psnKey;
    const guarda = aplicarGuardaEncolhimento(syncBase, enviados, syncBase, {
      baseCfg: syncBaseConqCfg, localCfg: cfgSem, remotoCfg: syncBaseConqCfg || cfgSem,
      carimbosLocal: syncCarimbos,
      chavesCorrompidas: typeof window !== 'undefined' ? window.__chavesCorrompidas : null,
      cfgEditadoLocalmente: conqCfgEditadoLocalmente,
      picos: guardaPicos,
      secaoKeys: {edicoes: EDICOES_KEY, novos: NOVOS_KEY, capas: CAPAS_KEY, colecoes: COLECOES_KEY, perfil: PERFIL_KEY, fontes: FONTES_KEY, conquistasCfg: CONQ_CFG_KEY}
    });
    if (guarda.alertas.some(a => a.lado === 'local')) return false; // destrave decide no envio
  }
  itensMigracaoUltimaTentativa = Date.now();
  const sessaoMig = fbSessaoId;
  const uidMig = fbUidAtual;
  const colItensMig = fbItensCol;
  const tinhaItens = (enviados.novos || []).length > 0;
  itensMigrando = true;
  try {
    const resMig = await enviarItensSeparados(colItensMig, enviados, carimbosOpt || carimbosParaEnvio(),
      () => sessaoMig === fbSessaoId && fbUidAtual === uidMig && fbItensCol === colItensMig);
    if (resMig && resMig.abortado) return false; // sessao trocou: migracao velha nao agenda nada
    if (resMig && resMig.segurados > 0) {
      agendarRetryMigracaoFb('migrarItens');
      return false; // item segurado: segue legado, retry com backoff
    }
  } catch (err) {
    if (sessaoMig !== fbSessaoId || fbUidAtual !== uidMig) return false;
    if (err && err.code === 'permission-denied') {
      itensIndisponivel = true;
      fbItensPronto = true;
      setStatusFb('Para separar os itens e nunca encher o documento principal, atualize as regras do Firestore (Configurações > Sincronização e acesso > Copiar regras).');
    } else {
      syncUltimoErro = 'Migração de itens: ' + ((err && err.code) || '') + ' ' + ((err && err.message) || err);
      setStatusFb(syncUltimoErro);
    }
    agendarRetryMigracaoFb('migrarItens');
    return false;
  } finally {
    if (sessaoMig === fbSessaoId) {
      itensMigrando = false;
      if (!jaGuardado && (aguardandoItensParaEnviar || fbPendente)
          && !fbEnvioAtivo && fbDocRef && fbDocPronto && !bloqueioItensSeparadosSemPermissao()) {
        aguardandoItensParaEnviar = false;
        if (fbItensPronto || itensIndisponivel) timerSemSegurarProcesso(setTimeout(() => { if (sessaoMig === fbSessaoId && !fbEnvioAtivo) enviarAgora(); }, 0));
        else agendarEnvio();
      } else if (bloqueioItensSeparadosSemPermissao() && (aguardandoItensParaEnviar || fbPendente)) {
        marcarPendenteFb();
        agendarRetryEnvioFb('religar');
      }
    }
  }
  if (sessaoMig !== fbSessaoId || fbUidAtual !== uidMig) return false;
  const estavaIndisponivel = itensIndisponivel;
  itensSeparacaoEvidenciaSessao = true;
  resetarRetryFb('migrarItens');
  marcarItensSeparados(true);
  if (tinhaItens) toast('Itens da biblioteca movidos para documentos próprios: o documento principal ficou leve pra sempre.');
  if (estavaIndisponivel && fbUidAtual) {
    // O listener de leitura morreu por permissão; religa para receber itens.
    const uidReligar = fbUidAtual;
    timerSemSegurarProcesso(setTimeout(() => { if (sessaoMig === fbSessaoId && fbUidAtual === uidReligar) ligarSync(uidReligar, {preservarPendente: true}); }, 2000));
  }
  return true;
}
function tentarMigrarItensSeparados(){
  migrarItensSeNecessario().then(ok => { if (ok) agendarEnvio(); }).catch(() => {});
}
/* Monta principal + itens e aplica se mudou. Chamado pelos dois listeners:
   aplicar com um lado atrasado é seguro porque a mescla é de três vias
   (o lado velho coincide com a base e o lado novo vence). */
function assinaturaItensRemotos(){
  return [...itensRemotosCache.keys()].map(docId => {
    const h = itensRemotosHashCache.get(docId);
    return docId + ':' + (h !== undefined ? h : hashItemDoc(itensRemotosCache.get(docId)));
  }).sort().join('\n');
}
function assinaturaRemotoMontado(){
  const p = ultimoPrincipalRemoto;
  const principalSemTs = p ? {...p, atualizado: null} : null;
  const docs = assinaturaItensRemotos();
  return hashSyncDoc({principal: principalSemTs, docs, indisponivel: itensIndisponivel});
}
function tentarAplicarRemotoMontado(){
  if (ultimoPrincipalRemoto === undefined) return;
  if (!fbItensPronto && !itensIndisponivel) return;
  if (bloqueioItensSeparadosSemPermissao()) {
    syncUltimoErro = 'Itens separados sem permissão nas regras do Firestore; sincronização pausada pra proteger a nuvem.';
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Itens separados sem permissão');
    if (fbPendente || aguardandoItensParaEnviar) {
      marcarPendenteFb();
      agendarRetryEnvioFb('religar');
    }
    return;
  }
  const assinatura = assinaturaRemotoMontado();
  if (assinatura === ultimaAssinaturaRemotoMontado) return;
  ultimaAssinaturaRemotoMontado = assinatura;
  ultimaAssinaturaItensMontado = assinaturaItensRemotos();
  const montado = montarRemotoTransporte(ultimoPrincipalRemoto, itensIndisponivel ? null : [...itensRemotosCache.values()]);
  /* Principal nao-eco (irmao/antigo sobrescreveu): assinatura cacheada
     nao pode pular o set que repara a nuvem pro estado mesclado. */
  if (ultimoPrincipalRemoto && (!ultimoPrincipalRemoto.rev
      || ultimoPrincipalRemoto.rev.cli !== fbClientId)) {
    enviarAgora._ultimaAssinatura = null;
  }
  /* Principal sumido da nuvem (console/colecao apagada) com base/local
     cheios: invalida a assinatura e reenvia (recria), nao fica orfao. */
  if (ultimoPrincipalRemoto === null && (syncBase || (novos && novos.length))) {
    enviarAgora._ultimaAssinatura = null;
    agendarEnvio();
  }
  if (!montado) return;
  /* Doc de item da base sumido sem tombstone = reparo, nao exclusao:
     injeta o local no montado, invalida o registro de hash e reenvia. */
  let repararItens = false;
  if (fbItensPronto && !itensIndisponivel
      && montado.itensSeparados && Array.isArray(montado.novos)) {
    const idsRemotos = new Set();
    const idsExcluidos = new Set();
    itensRemotosCache.forEach(docBruto => {
      try {
        const doc = restaurarDeFirestore(docBruto);
        if (doc && typeof doc.id === 'string') {
          idsRemotos.add(doc.id);
          if (doc.excluido) idsExcluidos.add(doc.id);
        }
      } catch {}
    });
    const localSync = dadosLocaisSync();
    const idsMontado = new Set(montado.novos.map(n => String(n && (Object.hasOwn(n, 'key') ? n.key : n.id))));
    const registro = lerObjSync('hub-itens-enviados-v1', {});
    let registroMudou = false;
    /* Candidatos: itens da base E itens locais fora da base cujo doc
       sumiu mas o principal anuncia (ordemNovos) ou o registro de hash
       prova que ja subiu — sem reparo, o hash impedia reenviar. */
    const ordemAnunciada = new Set(Array.isArray(montado.ordemNovos) ? montado.ordemNovos : []);
    const candidatosReparo = new Map();
    for (const itemBase of (syncBase && Array.isArray(syncBase.novos) ? syncBase.novos : [])) {
      const id = String(itemBase && (Object.hasOwn(itemBase, 'key') ? itemBase.key : itemBase.id));
      if (!ehIdSegredoFb(id)) candidatosReparo.set(id, itemBase);
    }
    for (const itemLocal of (localSync.novos || [])) {
      const id = String(itemLocal && (Object.hasOwn(itemLocal, 'key') ? itemLocal.key : itemLocal.id));
      if (ehIdSegredoFb(id) || candidatosReparo.has(id)) continue;
      const docIdCand = typeof idDocItem === 'function' ? idDocItem(id) : encodeURIComponent(id);
      if (ordemAnunciada.has(id) || Object.hasOwn(registro, docIdCand)) {
        candidatosReparo.set(id, itemLocal);
      }
    }
    for (const itemBase of candidatosReparo.values()) {
      const id = String(itemBase && (Object.hasOwn(itemBase, 'key') ? itemBase.key : itemBase.id));
      if (ehIdSegredoFb(id) || idsRemotos.has(id) || idsExcluidos.has(id) || idsMontado.has(id)) continue;
      const itemLocal = (localSync.novos || []).find(n =>
        String(n && (Object.hasOwn(n, 'key') ? n.key : n.id)) === id);
      if (!itemLocal) continue;
      montado.novos.push(syncClone(itemLocal));
      if (localSync.edicoes && Object.hasOwn(localSync.edicoes, id)) {
        montado.edicoes = montado.edicoes || {};
        definirMapaFb(montado.edicoes, id, syncClone(localSync.edicoes[id]));
      }
      if (localSync.capas && Object.hasOwn(localSync.capas, id)) {
        montado.capas = montado.capas || {};
        definirMapaFb(montado.capas, id, syncClone(localSync.capas[id]));
      }
      const docId = typeof idDocItem === 'function' ? idDocItem(id) : encodeURIComponent(id);
      if (Object.hasOwn(registro, docId)) { delete registro[docId]; registroMudou = true; }
      repararItens = true;
    }
    if (registroMudou) gravarRawLocal('hub-itens-enviados-v1', JSON.stringify(registro));
  }
  aplicarRemoto(montado);
  atualizarRegistroItensRecebidos();
  if (repararItens) agendarEnvio();
}
function tentarMigrarConquistasSeparadas(){
  if (!fbDocRef || !fbDocPronto || conqSeparadas || conqMigracaoTentada || !fbConqCol) return;
  if (bloqueioConqSeparadasSemPermissao()) return; // negado com evidencia: nao escreve as cegas
  if (Date.now() - conqMigracaoUltimaTentativa < 30000) return;
  conqMigracaoUltimaTentativa = Date.now();
  conqMigracaoTentada = true;
  const sessaoMig = fbSessaoId;
  const uidMig = fbUidAtual;
  const colMig = fbConqCol;
  const tinhaConq = Object.keys(conquistasSync || {}).length > 0;
  const mesmaSessaoMig = () => sessaoMig === fbSessaoId && fbUidAtual === uidMig && fbConqCol === colMig;
  enviarConquistasSeparadas(colMig, mesmaSessaoMig)
    .then(resMig => {
      /* Migracao velha nao toca flag/estado da sessao nova. */
      if (!mesmaSessaoMig()) return;
      if (resMig && (resMig.segurados > 0 || resMig.abortado)) {
        conqMigracaoTentada = false;
        if (!resMig.abortado) agendarRetryMigracaoFb('migrarConq');
        return;
      }
      fbConqPronto = true;
      conqSeparacaoEvidenciaSessao = true;
      resetarRetryFb('migrarConq');
      marcarConqSeparadas(true);
      if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      agendarEnvio();
      if (tinhaConq) toast('Conquistas movidas para documentos próprios: o documento principal ficou leve.');
    })
    .catch(err => {
      if (!mesmaSessaoMig()) return;
      conqMigracaoTentada = false;
      if (err && err.code === 'permission-denied') {
        conqIndisponivel = true;
        fbConqPronto = true;
        setStatusFb('Para separar as conquistas e nunca encher o documento, atualize as regras do Firestore (Configurações > Sincronização e acesso > Copiar regras).');
        if (bloqueioConqSeparadasSemPermissao() && (fbPendente || aguardandoConqParaEnviar)) {
          marcarPendenteFb();
          agendarRetryEnvioFb('religar');
        }
      } else {
        syncUltimoErro = 'Migração de conquistas: ' + ((err && err.code) || '') + ' ' + ((err && err.message) || err);
        setStatusFb(syncUltimoErro);
      }
      agendarRetryMigracaoFb('migrarConq');
    });
}
function ligarSync(uid, opts = {}){
  const uidAnterior = fbUidAtual;
  desligarSync({preservarRetry: !!opts.ehRetry, preservarDestrave: true});
  fbSessaoId++;
  const sessaoAtual = fbSessaoId;
  let uidSalvo = '';
  try { uidSalvo = localStorage.getItem(SYNC_UID_KEY) || ''; } catch {}
  /* Troca de conta por qualquer sinal (uid salvo, sessao anterior ou
     dono do pendente): pendente/base/flags/evidencia nao vazam. */
  const trocaConta = (uidSalvo && uidSalvo !== uid)
    || (uidAnterior && uidAnterior !== uid)
    || (fbPendenteUid && fbPendenteUid !== uid);
  if (trocaConta) {
    fbPendente = false;
    fbPendenteUid = null;
    syncBase = null;
    syncBaseConqCfg = null;
    syncCarimbos = {};
    syncConflitos = [];
    gravarSyncLocal();
    marcarConqSeparadas(false);
    marcarItensSeparados(false);
    conqSeparacaoEvidenciaSessao = false;
    itensSeparacaoEvidenciaSessao = false;
    destraveMemoria = null;
    resetarRetryFb('envio');
    resetarRetryFb('migrarConq');
    resetarRetryFb('migrarItens');
    removerRawLocal('hub-conq-enviadas-v1'); removerRawLocal('hub-conq-del-enviados-v1'); removerRawLocal('hub-itens-enviados-v1');
  } else if (fbPendente) {
    fbPendenteUid = uid;
  }
  if (!opts.ehRetry) {
    /* Ligacao manual/nova sessao destrava retry esgotado; religar por
       retry preserva o contador (teto vale). */
    resetarRetryFb('envio');
    resetarRetryFb('migrarConq');
    resetarRetryFb('migrarItens');
    fbReenviosImediatosSeguidos = 0;
  }
  itensMigracaoUltimaTentativa = 0;
  conqMigracaoUltimaTentativa = 0;
  try { localStorage.setItem(SYNC_UID_KEY, uid); } catch {}
  fbUidAtual = uid;
  fbDocRef = fbDb.collection('usuarios').doc(uid);
  fbConqCol = fbDocRef.collection('conquistas');
  fbItensCol = fbDocRef.collection('itens');
  fbItensPronto = false;
  itensIndisponivel = false;
  itensCarregadosRemoto = false;
  conqIndisponivel = false;
  conqCarregadasRemoto = false;
  aguardandoItensParaEnviar = false;
  aguardandoConqParaEnviar = false;
  ultimoPrincipalRemoto = undefined;
  limparItensRemotosCache();
  ultimaAssinaturaRemotoMontado = '';
  ultimaAssinaturaItensMontado = '';
  syncSeqEmVoo = 0;
  fbProntoTimer = setTimeout(() => {
    if (!fbDocPronto && fbDocRef && sessaoAtual === fbSessaoId && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      syncUltimoErro = 'Sem resposta inicial do servidor (timeout).';
      setStatusFb('Sem resposta inicial do servidor — verifique conexão ou permissões do Firestore.');
      setSyncEstado('err', 'Sem resposta do servidor');
      if (fbPendente || aguardandoItensParaEnviar || aguardandoConqParaEnviar) {
        marcarPendenteFb();
        agendarRetryEnvioFb('religar');
      }
    }
  }, 12000);
  timerSemSegurarProcesso(fbProntoTimer);
  let cicloComErro = false;
  const confirmarCanaisSaudaveis = () => {
    if (!cicloComErro && fbDocPronto && (fbItensPronto || itensIndisponivel) && (fbConqPronto || conqIndisponivel)) {
      fbRetryTentativas = 0;
      fbReligarAoVoltarOnline = false;
    }
  };
  const agendarReligarSync = (uidReligar, sessaoReligar) => {
    cicloComErro = true;
    if (sessaoReligar !== fbSessaoId || fbUidAtual !== uidReligar) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fbReligarAoVoltarOnline = true;
      return;
    }
    if (fbRetryTimer || fbRetryTentativas >= 3) {
      if (fbRetryTentativas >= 3) fbReligarAoVoltarOnline = true;
      return;
    }
    const espera = [5000, 15000, 30000][fbRetryTentativas++] || 30000;
    fbRetryTimer = setTimeout(() => {
      fbRetryTimer = null;
      if (sessaoReligar === fbSessaoId && fbUidAtual === uidReligar && fbDb) {
        ligarSync(uidReligar, {ehRetry: true, preservarPendente: true});
      }
    }, espera);
    timerSemSegurarProcesso(fbRetryTimer);
  };
  let fbConqPrimeiroSnap = true;
  const reparosPendentes = new Set();
  /* Itens: snapshot pendente atualiza o cache sempre (mudanca do outro
     aparelho nao se perde), mas a aplicacao do montado espera a
     confirmacao da escrita propria — aplicar o eco pendente avancava
     a base sem confirmacao do servidor. Ao confirmar, reaplica do
     cache inteiro mesmo se o docChanges so trouxer o doc proprio. */
  let itensPendentes = false;
  let itensAplicarAoConfirmar = false;
  let itensMudancaAlheiaPendente = false;
  fbConqUnsub = fbConqCol.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    /* hasPendingWrites NAO descarta o snapshot: ele pode trazer a
       mudanca do outro aparelho junto do eco proprio, e o docChanges
       da confirmacao so traz o doc proprio — descartar aqui perdia a
       mudanca alheia ate recarregar. Eco proprio e idempotente (a
       mescla de conquistas e acumulativa, nunca rebaixa). */
    const doServidor = !snap.metadata.fromCache;
    let mudou = false;
    const recebidas = {};
    const removidosCfg = (conquistasCfg && conquistasCfg.removidos) || {};
    const removidosIndevidos = [];
    snap.docChanges().forEach(mudanca => {
      const id = typeof idDeDocItem === 'function' ? idDeDocItem(mudanca.doc.id) : decodeURIComponent(mudanca.doc.id);
      if (mudanca.type === 'removed') {
        if (lerMapaFb(removidosCfg, id)) {
          if (lerMapaFb(conquistasSync, id)) { delete conquistasSync[id]; mudou = true; }
        } else if (lerMapaFb(conquistasSync, id)) {
          removidosIndevidos.push(id);
        }
        return;
      }
      const ent = lerMapaFb(sanitizarConquistasParaSync({[id]: restaurarDeFirestore(mudanca.doc.data())}), id);
      if (!ent) return;
      definirMapaFb(recebidas, id, ent);
      const atual = lerMapaFb(conquistasSync, id);
      const mesclada = typeof mesclarEntradaConquista === 'function'
        ? mesclarEntradaConquista(atual, ent) : ent;
      if (JSON.stringify(mesclada) !== JSON.stringify(atual)) {
        definirMapaFb(conquistasSync, id, mesclada);
        mudou = true;
      }
    });
    if (doServidor && fbConqPrimeiroSnap && Array.isArray(snap.docs)) {
      snap.docs.forEach(doc => {
        const id = typeof idDeDocItem === 'function' ? idDeDocItem(doc.id) : decodeURIComponent(doc.id);
        if (lerMapaFb(recebidas, id) || lerMapaFb(removidosCfg, id)) return;
        const ent = lerMapaFb(sanitizarConquistasParaSync({[id]: restaurarDeFirestore(doc.data())}), id);
        if (!ent) return;
        definirMapaFb(recebidas, id, ent);
        const atual = lerMapaFb(conquistasSync, id);
        const mesclada = typeof mesclarEntradaConquista === 'function'
          ? mesclarEntradaConquista(atual, ent) : ent;
        if (JSON.stringify(mesclada) !== JSON.stringify(atual)) {
          definirMapaFb(conquistasSync, id, mesclada);
          mudou = true;
        }
      });
    }
    if (mudou) {
      if (typeof invalidarCacheConquistas === 'function') invalidarCacheConquistas();
      conqSeparacaoEvidenciaSessao = true;
      marcarConqSeparadas(true);
      const gravarConqRecebidas = () => {
        gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync));
        if (typeof reconstruirConquistasSync === 'function') reconstruirConquistasSync(false);
      };
      if (typeof persistenciaComRecuperacaoErro === 'function') {
        persistenciaComRecuperacaoErro(gravarConqRecebidas);
      } else gravarConqRecebidas();
      render();
      if (typeof modalKey !== 'undefined' && modalKey && typeof modalAberto === 'function' && modalAberto() && typeof preencherSheet === 'function') preencherSheet(modalKey);
      if (document.getElementById('conqDlg')?.open && typeof renderConquistasDlg === 'function') renderConquistasDlg();
    } else if (typeof reconstruirConquistasSync === 'function') {
      reconstruirConquistasSync(false);
    }
    const localConqComparavel = id => {
      const bruto = lerMapaFb(conquistasSync, id);
      if (!bruto) return bruto;
      const san = typeof sanitizarConquistasParaSync === 'function'
        ? lerMapaFb(sanitizarConquistasParaSync({[id]: bruto}), id)
        : bruto;
      if (san && conqListaSeguradaPorTamanho.has(id) && Object.hasOwn(san, 'achsStr')) {
        const semLista = {...san};
        delete semLista.achsStr;
        return semLista;
      }
      return san || bruto;
    };
    removidosIndevidos.forEach(id => reparosPendentes.add(id));
    Object.entries(recebidas).forEach(([id, ent]) => {
      if (lerMapaFb(removidosCfg, id)) return;
      const localComp = localConqComparavel(id);
      if (typeof nuvemPrecisaReparoConquista === 'function'
          ? nuvemPrecisaReparoConquista(localComp, ent)
          : JSON.stringify(localComp) !== JSON.stringify(ent)) {
        reparosPendentes.add(id);
      }
    });
    if (!doServidor && (typeof navigator === 'undefined' || navigator.onLine !== false)) return;
    fbConqPronto = true;
    conqIndisponivel = false;
    if (doServidor || (snap.docs && snap.docs.length > 0)) conqCarregadasRemoto = true;
    if ((snap.docs && snap.docs.length > 0) || Object.keys(recebidas).length || removidosIndevidos.length) {
      conqSeparacaoEvidenciaSessao = true;
    }
    if (doServidor) confirmarCanaisSaudaveis();
    const removidos = (conquistasCfg && conquistasCfg.removidos) || {};
    const idsNaNuvem = new Set((snap.docs || []).map(doc => typeof idDeDocItem === 'function' ? idDeDocItem(doc.id) : decodeURIComponent(doc.id)));
    const docsAtualPorId = new Map();
    (snap.docs || []).forEach(doc => {
      try {
        const idDoc = typeof idDeDocItem === 'function' ? idDeDocItem(doc.id) : decodeURIComponent(doc.id);
        const entDoc = lerMapaFb(sanitizarConquistasParaSync({[idDoc]: restaurarDeFirestore(doc.data())}), idDoc);
        if (entDoc) docsAtualPorId.set(idDoc, entDoc);
      } catch {}
    });
    if (doServidor && typeof persistenciaModo === 'function' && persistenciaModo() === 'erro'
        && (conqSeparadas || ultimoPrincipalRemoto !== undefined)
        && typeof persistenciaComRecuperacaoErro === 'function') {
      persistenciaComRecuperacaoErro(() => gravarRawLocal(CONQUISTAS_KEY, JSON.stringify(conquistasSync || {})));
    }
    const faltandoNaNuvem = (doServidor && fbConqPrimeiroSnap)
      ? Object.keys(conquistasSync || {}).filter(id => !lerMapaFb(removidos, id) && !idsNaNuvem.has(id))
      : [];
    if (doServidor) fbConqPrimeiroSnap = false;
    const pendentesStillNeed = [...reparosPendentes].filter(id => {
      if (lerMapaFb(removidos, id)) return false;
      const docAtual = docsAtualPorId.get(id);
      if (!docAtual) return true;
      const localComp = localConqComparavel(id);
      return typeof nuvemPrecisaReparoConquista === 'function'
        ? nuvemPrecisaReparoConquista(localComp, docAtual)
        : JSON.stringify(localComp) !== JSON.stringify(docAtual);
    });
    const reparar = [...new Set([
      ...Object.keys(recebidas).filter(id => {
        if (lerMapaFb(removidos, id)) return false;
        const localComp = localConqComparavel(id);
        return typeof nuvemPrecisaReparoConquista === 'function'
          ? nuvemPrecisaReparoConquista(localComp, lerMapaFb(recebidas, id))
          : JSON.stringify(localComp) !== JSON.stringify(lerMapaFb(recebidas, id));
      }),
      ...faltandoNaNuvem,
      ...pendentesStillNeed
    ])];
    reparosPendentes.clear();
    if (doServidor && Object.keys(recebidas).length) {
      try {
        const repSet = new Set(reparar);
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        Object.entries(recebidas).forEach(([id, ent]) => {
          if (!repSet.has(id) && !lerMapaFb(enviadas, id)) definirMapaFb(enviadas, id, hashConqDoc(prepararParaFirestore(clonarSemSegredosFb(ent))));
        });
        reparar.forEach(id => { delete enviadas[id]; });
        gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
    } else if (reparar.length) {
      try {
        const enviadas = lerJSON('hub-conq-enviadas-v1', {});
        reparar.forEach(id => { delete enviadas[id]; });
        gravarRawLocal('hub-conq-enviadas-v1', JSON.stringify(enviadas));
      } catch {}
    }
    if (reparar.length) agendarEnvio();
    if (aguardandoConqParaEnviar && fbDocPronto) {
      aguardandoConqParaEnviar = false;
      enviarAgora();
    } else if (fbPendente && !fbTimer && fbDocPronto) agendarEnvio();
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    if (err && err.code === 'permission-denied') {
      sincronizarFlagsSeparadasDoPrincipal();
      conqIndisponivel = true;
      fbConqPronto = true;
      confirmarCanaisSaudaveis();
      if (bloqueioConqSeparadasSemPermissao()) {
        syncUltimoErro = 'Conquistas separadas sem permissão nas regras do Firestore; fallback inline bloqueado pra proteger a nuvem.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Conquistas separadas sem permissão');
        if (fbPendente || aguardandoConqParaEnviar) {
          marcarPendenteFb();
          agendarRetryEnvioFb('religar');
        }
      } else {
        marcarConqSeparadas(false);
        setStatusFb('Conquistas separadas sem permissão nas regras do Firestore; usando modo inline.');
        if ((aguardandoConqParaEnviar || fbPendente) && fbDocPronto) {
          aguardandoConqParaEnviar = false;
          enviarAgora();
        }
      }
    } else {
      syncUltimoErro = 'Conquistas: ' + (err?.code || '') + ' ' + (err?.message || err);
      setStatusFb('Erro ao sincronizar conquistas: ' + (err?.message || err));
      setSyncEstado('err', 'Erro ao sincronizar conquistas');
      agendarReligarSync(uid, sessaoAtual);
    }
  });
  let fbItensPrimeiroSnap = true;
  fbItensUnsub = fbItensCol.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    const pendente = !!snap.metadata.hasPendingWrites;
    itensPendentes = pendente;
    /* docChanges SEMPRE: o snapshot pendente pode trazer mudanca do
       outro aparelho, e a confirmacao seguinte so traz o doc proprio.
       Descartar aqui (retorno seco) perdia a mudanca alheia ate
       recarregar — e editar por cima sobrescrevia sem conflito. */
    if (fbItensPrimeiroSnap && Array.isArray(snap.docs)) {
      limparItensRemotosCache();
      snap.docs.forEach(doc => definirItemRemotoCache(doc.id, doc.data()));
      itensMudancaAlheiaPendente = true;
    } else {
      snap.docChanges().forEach(mudanca => {
        if (mudanca.type === 'removed') {
          removerItemRemotoCache(mudanca.doc.id);
          itensMudancaAlheiaPendente = true;
        } else {
          const dadosDoc = mudanca.doc.data();
          definirItemRemotoCache(mudanca.doc.id, dadosDoc);
          if (!dadosDoc || dadosDoc.rev !== fbClientId) itensMudancaAlheiaPendente = true;
        }
      });
    }
    const doServidor = !snap.metadata.fromCache;
    if (!doServidor && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      if (pendente) itensAplicarAoConfirmar = true;
      return;
    }
    if (pendente && doServidor) {
      /* Cache atualizado com a mudanca alheia; aplicar o montado so
         quando a escrita propria confirmar (base nao avanca sobre eco
         nao confirmado). O snapshot de confirmacao reaplica. */
      itensAplicarAoConfirmar = true;
      return;
    }
    fbItensPrimeiroSnap = false;
    fbItensPronto = true;
    itensIndisponivel = false;
    if (doServidor || (snap.docs && snap.docs.length > 0)) itensCarregadosRemoto = true;
    if (itensRemotosCache.size > 0) itensSeparacaoEvidenciaSessao = true;
    if (doServidor) confirmarCanaisSaudaveis();
    if (itensAplicarAoConfirmar) {
      itensAplicarAoConfirmar = false;
      if (!itensMudancaAlheiaPendente && ultimaAssinaturaRemotoMontado !== '') {
        ultimaAssinaturaItensMontado = assinaturaItensRemotos();
        ultimaAssinaturaRemotoMontado = assinaturaRemotoMontado();
      } else {
        itensMudancaAlheiaPendente = false;
        /* Forca reaplicar do cache: a assinatura pode ja ter sido marcada
           como vista pelo eco do principal durante o pendente. */
        ultimaAssinaturaRemotoMontado = '';
        tentarAplicarRemotoMontado();
      }
    } else {
      itensMudancaAlheiaPendente = false;
      tentarAplicarRemotoMontado();
    }
    tentarMigrarItensSeparados();
    if (aguardandoItensParaEnviar) { aguardandoItensParaEnviar = false; enviarAgora(); }
    else if (aguardandoConqParaEnviar && fbConqPronto && !conqIndisponivel) {
      aguardandoConqParaEnviar = false;
      enviarAgora();
    }
    else if (fbPendente && !fbTimer) agendarEnvio();
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    if (err && err.code === 'permission-denied') {
      // Regras ainda sem a coleção itens: modo legado íntegro até atualizar,
      // MAS com evidencia de separado (principal/docs/sessao) bloqueia.
      sincronizarFlagsSeparadasDoPrincipal();
      itensIndisponivel = true;
      fbItensPronto = true;
      confirmarCanaisSaudaveis();
      if (bloqueioItensSeparadosSemPermissao()) {
        syncUltimoErro = 'Itens separados sem permissão nas regras do Firestore; fallback legado bloqueado pra proteger a nuvem.';
        setStatusFb(syncUltimoErro);
        setSyncEstado('err', 'Itens separados sem permissão');
        if (fbPendente || aguardandoItensParaEnviar) {
          marcarPendenteFb();
          agendarRetryEnvioFb('religar');
        }
      } else {
        setStatusFb('Itens separados sem permissão nas regras do Firestore; usando modo antigo. Atualize as regras (Configurações > Sincronização e acesso).');
        tentarAplicarRemotoMontado();
        if ((aguardandoItensParaEnviar || fbPendente) && fbDocPronto) {
          aguardandoItensParaEnviar = false;
          enviarAgora();
        }
      }
    } else {
      syncUltimoErro = 'Itens: ' + ((err && err.code) || '') + ' ' + ((err && err.message) || err);
      setStatusFb('Erro ao sincronizar itens: ' + ((err && err.message) || err));
      setSyncEstado('err', 'Erro ao sincronizar itens');
      agendarReligarSync(uid, sessaoAtual);
    }
  });
  fbUnsub = fbDocRef.onSnapshot({includeMetadataChanges: true}, snap => {
    if (sessaoAtual !== fbSessaoId) return;
    if (!snap.exists) {
      if (!snap.metadata.fromCache) {
        clearTimeout(fbProntoTimer); fbProntoTimer = null;
        fbDocPronto = true;
        ultimoPrincipalRemoto = null;
        if (syncUltimoErro.startsWith('Sem resposta inicial')) syncUltimoErro = '';
        confirmarCanaisSaudaveis();
        tentarAplicarRemotoMontado();
        tentarMigrarConquistasSeparadas();
        if (fbItensPronto || itensIndisponivel) enviarAgora();
        else aguardandoItensParaEnviar = true;
      } else {
        if (!fbEnvioAtivo && fbEmVoo === 0 && !fbPendente && !fbTimer) {
          setSyncEstado(navigator.onLine ? 'ok' : 'off', navigator.onLine ? 'Sincronizado' : 'Offline (cache local)');
        }
      }
      return;
    }
    const prontoAgora = !snap.metadata.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (!prontoAgora) return;
    clearTimeout(fbProntoTimer); fbProntoTimer = null;
    fbDocPronto = true;
    if (syncUltimoErro.startsWith('Sem resposta inicial')) syncUltimoErro = '';
    const d = snap.data();
    ultimoPrincipalRemoto = d;
    sincronizarFlagsSeparadasDoPrincipal();
    const ehEcoProprio = !!(d && d.rev && d.rev.cli === fbClientId);
    if (ehEcoProprio) {
      /* Eco pendente offline (hasPendingWrites) ainda nao e o servidor:
         base nao avanca sem confirmacao do servidor. */
      if (!snap.metadata.hasPendingWrites) confirmarEcoProprio(d);
      /* Boot/religar: itens podem ter chegado antes do eco do principal;
         aplica o montado se mudou no cache antes de assumir "visto", nunca
         durante escrita de itens pendente. */
      if (!snap.metadata.hasPendingWrites && (fbItensPronto || itensIndisponivel) && !itensPendentes && !itensAplicarAoConfirmar) {
        const seqEco = Number(d.rev && d.rev.seq) || 0;
        const ehEcoEmVoo = syncSeqEmVoo > 0 && seqEco >= 1 && seqEco <= syncSeqEmVoo;
        const itensMudaram = ultimaAssinaturaRemotoMontado === '' || assinaturaItensRemotos() !== ultimaAssinaturaItensMontado;
        if (ehEcoEmVoo && !itensMudaram) {
          if (seqEco === syncSeqEmVoo) syncSeqEmVoo = 0;
          ultimaAssinaturaRemotoMontado = assinaturaRemotoMontado();
        } else {
          if (ehEcoEmVoo && seqEco === syncSeqEmVoo) syncSeqEmVoo = 0;
          tentarAplicarRemotoMontado();
        }
      }
      if (!snap.metadata.hasPendingWrites) {
        confirmarCanaisSaudaveis();
        if (!fbEnvioAtivo && fbEmVoo === 0 && !fbPendente && !fbTimer) {
          setSyncEstado('ok', 'Sincronizado');
        }
      }
      tentarMigrarConquistasSeparadas();
      tentarMigrarItensSeparados();
      if (aguardandoConqParaEnviar && fbConqPronto && !conqIndisponivel) {
        aguardandoConqParaEnviar = false;
        enviarAgora();
      } else if (fbPendente && !fbTimer) agendarEnvio();
      return;
    }
    if (!snap.metadata.fromCache) confirmarCanaisSaudaveis();
    tentarAplicarRemotoMontado();
    tentarMigrarConquistasSeparadas();
    tentarMigrarItensSeparados();
    if (aguardandoConqParaEnviar && fbConqPronto && !conqIndisponivel) {
      aguardandoConqParaEnviar = false;
      enviarAgora();
    } else if (fbPendente && !fbTimer) agendarEnvio();
    if (bloqueioItensSeparadosSemPermissao() || bloqueioConqSeparadasSemPermissao()) {
      /* Snapshot do principal nao apaga o sinal do bloqueio. */
      if (fbPendente || aguardandoItensParaEnviar || aguardandoConqParaEnviar) {
        marcarPendenteFb();
        agendarRetryEnvioFb('religar');
      }
    } else if (snap.metadata.fromCache && !navigator.onLine) {
      setStatusFb('Offline · usando cache local');
      setSyncEstado('off', 'Offline (cache local)');
    } else if (!snap.metadata.fromCache) {
      setStatusFb('Sincronizado · conectado');
      if (!fbEnvioAtivo && fbEmVoo === 0 && !fbPendente && !fbTimer) {
        setSyncEstado('ok', 'Sincronizado');
      }
    }
  }, err => {
    if (sessaoAtual !== fbSessaoId) return;
    clearTimeout(fbProntoTimer); fbProntoTimer = null;
    syncUltimoErro = 'Erro na sincronização: ' + err.message;
    setStatusFb(syncUltimoErro);
    setSyncEstado('err', 'Erro na sincronização');
    if (fbPendente || aguardandoItensParaEnviar || aguardandoConqParaEnviar) marcarPendenteFb();
    agendarReligarSync(uid, sessaoAtual);
  });
}
function desligarSync(opts = {}){
  fbSessaoId++;
  clearTimeout(fbTimer); fbTimer = null;
  clearTimeout(fbProntoTimer); fbProntoTimer = null;
  clearTimeout(fbRetryTimer); fbRetryTimer = null;
  cancelarRetryFb('envio');
  cancelarRetryFb('migrarConq');
  cancelarRetryFb('migrarItens');
  if (!opts || !opts.preservarRetry) {
    fbRetryTentativas = 0;
    fbReligarAoVoltarOnline = false;
  }
  /* Pendente nao morre no desligar: fica ligado ao dono e escoa no
     religar do mesmo uid; troca de conta limpa em ligarSync. */
  if (fbPendente && fbUidAtual) fbPendenteUid = fbUidAtual;
  if (!opts || !opts.preservarDestrave) destraveMemoria = null;
  fbEmVoo = 0; fbConqPronto = false; fbDocPronto = false; conqMigracaoTentada = false;
  fbItensPronto = false; itensIndisponivel = false; itensCarregadosRemoto = false; conqIndisponivel = false; conqCarregadasRemoto = false; itensMigrando = false; aguardandoItensParaEnviar = false; aguardandoConqParaEnviar = false;
  ultimoPrincipalRemoto = undefined; limparItensRemotosCache(); _cacheDocItemEnvio.clear(); ultimaAssinaturaRemotoMontado = ''; ultimaAssinaturaItensMontado = ''; syncSeqEmVoo = 0; conqListaSeguradaPorTamanho.clear();
  fbUidAtual = null; fbEnvioAtivo = false; fbReenviarApos = false;
  syncUltimoLocal = null;
  syncEcoPendente = null; syncUltimoEcoRecebido = null;
  enviarAgora._ultimaAssinatura = null;
  if (fbUnsub) fbUnsub();
  if (fbConqUnsub) fbConqUnsub();
  if (fbItensUnsub) fbItensUnsub();
  fbUnsub = null; fbDocRef = null; fbConqCol = null; fbConqUnsub = null; fbItensCol = null; fbItensUnsub = null;
}
function gerarRegrasFirestoreAcesso(){
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function cfgAcesso() {
      return get(/databases/$(database)/documents/config/acesso);
    }
    function acessoAtivo() {
      return exists(/databases/$(database)/documents/config/acesso)
        && cfgAcesso().data.ativo == true;
    }
    function acessoPermitido() {
      return request.auth != null && (
        !acessoAtivo()
        || request.auth.uid == cfgAcesso().data.adminUid
        || (request.auth.token.email != null
            && request.auth.token.email_verified == true
            && (request.auth.token.email.lower() in cfgAcesso().data.permitidos))
      );
    }
    match /config/modo {
      allow read: if true;
      allow write: if request.auth != null && (
        !exists(/databases/$(database)/documents/config/acesso)
        || request.auth.uid == cfgAcesso().data.adminUid
      );
    }
    match /config/acesso {
      allow read: if acessoPermitido();
      allow create: if request.auth != null
        && !exists(/databases/$(database)/documents/config/acesso)
        && request.resource.data.adminUid == request.auth.uid;
      allow update, delete: if request.auth != null
        && request.auth.uid == resource.data.adminUid;
    }
    match /usuarios/{uid} {
      allow read, write: if acessoPermitido() && request.auth.uid == uid;
      match /conquistas/{jogo} {
        allow read, write: if acessoPermitido() && request.auth.uid == uid;
      }
      match /itens/{item} {
        allow read, write: if acessoPermitido() && request.auth.uid == uid;
      }
    }
  }
}`;
}

function atualizarAuthGate(estado, email = ''){
  const gate = document.getElementById('authGate');
  const tit = document.getElementById('authGateTitle');
  const msg = document.getElementById('authGateMsg');
  const btnIn = document.getElementById('authGateEntrar');
  const btnOut = document.getElementById('authGateSair');
  if (!gate) return;
  if (estado === 'livre') {
    gate.hidden = true;
    document.body.classList.remove('is-locked');
    return;
  }
  document.body.classList.add('is-locked');
  gate.hidden = false;
  if (estado === 'verificando') {
    if (tit) tit.textContent = 'Verificando acesso…';
    if (msg) msg.textContent = 'Checando sua permissão no Firebase…';
    if (btnIn) btnIn.hidden = true;
    if (btnOut) btnOut.hidden = true;
  } else if (estado === 'negado') {
    if (tit) tit.textContent = 'Acesso não autorizado';
    if (msg) msg.textContent = `A conta ${email || 'atual'} não tem permissão para acessar este Hub. Peça liberação ao administrador.`;
    if (btnIn) btnIn.hidden = true;
    if (btnOut) btnOut.hidden = false;
  } else {
    if (tit) tit.textContent = 'Acesso restrito';
    if (msg) msg.textContent = 'Entre com uma conta Google autorizada para acessar este Hub.';
    if (btnIn) btnIn.hidden = false;
    if (btnOut) btnOut.hidden = true;
  }
}

function renderAcessoUI(){
  const box = document.getElementById('acessoBox');
  const stEl = document.getElementById('acesso-status');
  const btnAt = document.getElementById('acesso-ativar-btn');
  const btnDes = document.getElementById('acesso-desativar-btn');
  const btnReg = document.getElementById('acesso-regras-btn');
  const admWrap = document.getElementById('acesso-admin-wrap');
  const listaEl = document.getElementById('acesso-lista');
  if (!box) return;
  if (!fbUser || !fbDb) { box.hidden = true; return; }
  const emailAtual = String(fbUser.email || '').trim().toLowerCase();
  const ehAdmin = !acessoCfg || !acessoCfg.adminUid || acessoCfg.adminUid === fbUser.uid || emailAtual === ADMIN_EMAIL_PADRAO;
  if (!ehAdmin) { box.hidden = true; return; }
  box.hidden = false;
  const ativo = !!(acessoCfg && acessoCfg.ativo);
  if (stEl) {
    stEl.textContent = ativo
      ? `Acesso restrito ativo (Admin: ${acessoCfg.adminEmail || fbUser.email}). Apenas você e os e-mails abaixo entram.`
      : 'Acesso aberto: qualquer conta Google consegue entrar. Ative abaixo para restringir só a você e quem você liberar.';
  }
  if (btnAt) btnAt.hidden = ativo;
  if (btnDes) btnDes.hidden = !ativo;
  if (btnReg) btnReg.hidden = false;
  if (admWrap) admWrap.hidden = !ativo;
  if (listaEl && ativo) {
    const emails = acessoCfg?.permitidos || [];
    listaEl.innerHTML = emails.length
      ? emails.map(em => `<div class="acesso-item"><span>${esc(em)}</span><button class="link" type="button" data-acesso-rm="${esc(em)}">Remover</button></div>`).join('')
      : '<p class="hint" style="margin:4px 0 0">Nenhum outro e-mail liberado ainda (apenas o admin).</p>';
  }
}

async function salvarAcessoDoc(novoCfg){
  if (!fbDb || !fbUser) return false;
  await fbDb.collection('config').doc('acesso').set(prepararParaFirestore(novoCfg));
  await fbDb.collection('config').doc('modo').set({restrito: !!novoCfg.ativo});
  acessoCfg = novoCfg;
  modoRestrito = !!novoCfg.ativo;
  try {
    if (modoRestrito) localStorage.setItem(ACCESS_LOCK_KEY, '1');
    else localStorage.removeItem(ACCESS_LOCK_KEY);
  } catch {}
  renderAcessoUI();
  return true;
}

async function ativarAcessoRestrito(){
  if (!fbDb || !fbUser) return toast('Entre com sua conta Google primeiro.');
  try {
    const novo = {
      ativo: true,
      adminUid: fbUser.uid,
      adminEmail: String(fbUser.email || '').trim().toLowerCase(),
      permitidos: acessoCfg?.permitidos || []
    };
    await salvarAcessoDoc(novo);
    toast('Acesso restrito ativado! Cole as regras no Firestore para bloquear também no servidor.');
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      const r = gerarRegrasFirestoreAcesso();
      try { await navigator.clipboard.writeText(r); toast('Permissão negada no Firestore: regras copiadas! Cole no Firebase Console > Firestore > Regras e tente ativar de novo.'); return; } catch {}
    }
    toast(`Erro ao ativar acesso restrito: ${err?.message || 'Firestore'}`);
  }
}

async function desativarAcessoRestrito(){
  if (!fbDb || !fbUser || !acessoCfg) return;
  if (!confirm('Desativar o acesso restrito? Qualquer conta Google voltará a poder entrar.')) return;
  try {
    await salvarAcessoDoc({...acessoCfg, ativo: false});
    toast('Acesso restrito desativado.');
  } catch (err) {
    toast(`Erro: ${err?.message || 'Firestore'}`);
  }
}

async function adicionarEmailPermitido(){
  if (!fbDb || !fbUser || !acessoCfg) return;
  const inp = document.getElementById('acesso-email-inp');
  const em = String(inp?.value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
    toast('Informe um e-mail válido.');
    inp?.focus();
    return;
  }
  if (em === acessoCfg.adminEmail || acessoCfg.permitidos.includes(em)) {
    toast('Esse e-mail já está liberado.');
    return;
  }
  try {
    await salvarAcessoDoc({...acessoCfg, permitidos: [...acessoCfg.permitidos, em]});
    if (inp) inp.value = '';
    toast(`${em} liberado!`);
  } catch (err) {
    toast(`Erro ao liberar e-mail: ${err?.message || 'Firestore'}`);
  }
}

async function removerEmailPermitido(email){
  if (!fbDb || !fbUser || !acessoCfg) return;
  const alvo = String(email || '').trim().toLowerCase();
  try {
    await salvarAcessoDoc({...acessoCfg, permitidos: acessoCfg.permitidos.filter(e => e !== alvo)});
    toast(`${alvo} removido.`);
  } catch (err) {
    toast(`Erro ao remover: ${err?.message || 'Firestore'}`);
  }
}

async function verificarAcessoEIniciar(user){
  let modoConfirmado = false;
  try {
    const modoSnap = await fbDb.collection('config').doc('modo').get();
    modoConfirmado = true;
    if (modoSnap.exists) {
      const r = !!restaurarDeFirestore(modoSnap.data() || {})?.restrito;
      modoRestrito = r;
      try {
        if (r) localStorage.setItem(ACCESS_LOCK_KEY, '1');
        else localStorage.removeItem(ACCESS_LOCK_KEY);
      } catch {}
    } else {
      modoRestrito = false;
      try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
    }
  } catch {
    modoRestrito = false;
    try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
  }

  if (!user) {
    desligarSync();
    acessoCfg = null;
    setSyncEstado('off', 'Não conectado (local)');
    setStatusFb('Não conectado. O site continua funcionando só neste aparelho.');
    atualizarAuthGate(modoRestrito ? 'login' : 'livre');
    renderAcessoUI();
    return;
  }

  const emailUser = String(user.email || '').trim().toLowerCase();
  if (modoRestrito) atualizarAuthGate('verificando');
  try {
    const snap = await fbDb.collection('config').doc('acesso').get();
    if (fbUser !== user) return;
    if (snap.exists) {
      const d = restaurarDeFirestore(snap.data() || {});
      acessoCfg = {
        ativo: !!d.ativo,
        adminUid: String(d.adminUid || ''),
        adminEmail: String(d.adminEmail || '').trim().toLowerCase(),
        permitidos: Array.isArray(d.permitidos) ? d.permitidos.map(e => String(e || '').trim().toLowerCase()).filter(Boolean) : []
      };
      modoRestrito = !!acessoCfg.ativo;
      try {
        if (modoRestrito) localStorage.setItem(ACCESS_LOCK_KEY, '1');
        else localStorage.removeItem(ACCESS_LOCK_KEY);
      } catch {}
      const ehAdmin = user.uid === acessoCfg.adminUid || emailUser === ADMIN_EMAIL_PADRAO;
      const permitido = !acessoCfg.ativo || ehAdmin || (emailUser && acessoCfg.permitidos.includes(emailUser));
      if (!permitido) {
        desligarSync();
        atualizarAuthGate('negado', user.email || '');
        renderAcessoUI();
        setSyncEstado('err', 'Acesso não autorizado');
        setStatusFb(`A conta ${user.email || ''} não tem permissão para acessar este Hub.`);
        return;
      }
    } else {
      acessoCfg = null;
      modoRestrito = false;
      try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
    }
  } catch (err) {
    if (fbUser !== user) return;
    if (err && err.code === 'permission-denied' && modoConfirmado && modoRestrito && emailUser !== ADMIN_EMAIL_PADRAO) {
      acessoCfg = {ativo: true, adminUid: '', adminEmail: '', permitidos: []};
      desligarSync();
      atualizarAuthGate('negado', user.email || '');
      renderAcessoUI();
      setSyncEstado('err', 'Acesso restrito');
      setStatusFb(`A conta ${user.email || ''} não tem permissão para acessar este Hub.`);
      return;
    }
    acessoCfg = null;
    modoRestrito = false;
    try { localStorage.removeItem(ACCESS_LOCK_KEY); } catch {}
  }

  atualizarAuthGate('livre');
  setSyncEstado('syncing', 'Sincronizando…');
  setStatusFb('Conectado como ' + (user.email || 'conta Google') + '. Sincronizando…');
  ligarSync(user.uid);
  renderAcessoUI();
}

function iniciarFirebase(){
  const perfilLimpo = limparPerfilMinimo(perfil);
  if (JSON.stringify(perfilLimpo) !== JSON.stringify(perfil || {})) {
    perfil = perfilLimpo;
    gravarRawLocal(PERFIL_KEY, JSON.stringify(perfil));
  }
  if (typeof firebase === 'undefined') { setSyncEstado('off', 'Offline (apenas local)'); return setStatusFb('Não foi possível carregar o Firebase. Verifique a conexão e abra pelo endereço publicado.'); }
  if (modoRestrito) atualizarAuthGate('verificando');
  if (!firebase.apps.length) firebase.initializeApp(fbCfg);
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
  fbDb.enablePersistence({synchronizeTabs: true}).catch(() => {});
  fbAuth.onAuthStateChanged(user => {
    fbUser = user;
    document.getElementById('fb-entrar').disabled = !!user;
    document.getElementById('fb-sair').disabled = !user;
    verificarAcessoEIniciar(user);
  });
}
function iniciarPrefs(){
  aplicarTema();
  aplicarCoresConta();
  aplicarDensidade(prefs.densidade);
  const coresGrid = document.getElementById('pref-cores-abas');
  const coresResetBtn = document.getElementById('pref-cores-reset');
  const renderPrefsCoresAbas = () => {
    const mapa = obterCoresAbasAtuais();
    if (coresGrid) {
      coresGrid.innerHTML = ABAS_COR.map(([k, nome]) => {
        const cor = corEfetivaAba(k);
        const temCustom = !!mapa[k];
        return `<div class="cor-aba-item" data-aba-item="${esc(k)}"><label class="cor-aba-pick"><span class="cor-aba-sw" style="--sw:${esc(cor)}"><input class="cor-aba-inp" type="color" data-cor-aba="${esc(k)}" value="${esc(cor)}" aria-label="Cor da aba ${esc(nome)}"></span><span class="cor-aba-nome">${esc(nome)}</span></label><button class="cor-aba-rst" type="button" data-cor-aba-rst="${esc(k)}" title="Restaurar padrão de ${esc(nome)}" aria-label="Restaurar padrão de ${esc(nome)}"${temCustom ? '' : ' hidden'}>↺</button></div>`;
      }).join('');
    }
    if (coresResetBtn) coresResetBtn.hidden = Object.keys(mapa).length === 0;
  };
  renderPrefsCoresAbasFn = renderPrefsCoresAbas;
  if (coresGrid) {
    renderPrefsCoresAbas();
    coresGrid.addEventListener('input', e => {
      const inp = e.target.closest('[data-cor-aba]');
      if (!inp) return;
      const k = inp.dataset.corAba;
      const val = String(inp.value || '').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(val)) return;
      const mapa = obterCoresAbasAtuais();
      if (val === PALETA_BASE[k].toLowerCase()) delete mapa[k];
      else mapa[k] = val;
      perfil.coresAbas = mapa;
      prefs.coresAbas = {...mapa};
      aplicarCoresAbas(mapa);
      const card = inp.closest('.cor-aba-item');
      const sw = card?.querySelector('.cor-aba-sw');
      const rst = card?.querySelector('.cor-aba-rst');
      if (sw) sw.style.setProperty('--sw', val);
      if (rst) rst.hidden = !mapa[k];
      if (coresResetBtn) coresResetBtn.hidden = Object.keys(mapa).length === 0;
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
    });
    coresGrid.addEventListener('click', e => {
      const rst = e.target.closest('[data-cor-aba-rst]');
      if (!rst) return;
      const k = rst.dataset.corAbaRst;
      const mapa = obterCoresAbasAtuais();
      delete mapa[k];
      perfil.coresAbas = mapa;
      prefs.coresAbas = {...mapa};
      aplicarCoresAbas(mapa);
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
      renderPrefsCoresAbas();
    });
  }
  if (coresResetBtn) {
    coresResetBtn.addEventListener('click', () => {
      perfil.coresAbas = {};
      prefs.coresAbas = {};
      aplicarCoresAbas({});
      gravarJSON(PREFS_KEY, prefs);
      gravarJSON(PERFIL_KEY, perfil);
      renderPrefsCoresAbas();
    });
  }
  const densEl = document.getElementById('pref-densidade');
  const renderPrefsDens = () => {
    if (!densEl) return;
    const dAt = document.documentElement.dataset.densidade || 'padrao';
    densEl.querySelectorAll('[data-densidade]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.densidade === dAt));
    });
  };
  if (densEl) {
    renderPrefsDens();
    densEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-densidade]');
      if (!btn) return;
      prefs.densidade = btn.dataset.densidade;
      aplicarDensidade(prefs.densidade);
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDens();
      atualizarIndicadores();
    });
  }
  const titInp = document.getElementById('pref-titulo');
  if (titInp) {
    titInp.value = prefs.tituloHub || '';
    titInp.addEventListener('input', e => {
      prefs.tituloHub = e.target.value.slice(0, 40);
      gravarJSON(PREFS_KEY, prefs);
      atualizarTituloAba();
    });
  }
  atualizarTituloAba();
  const pm = document.getElementById('pref-meta');
  pm.checked = !!prefs.mostrarMeta;
  const pod = document.getElementById('pref-ocultar-dlcs');
  const dlcStWrap = document.getElementById('pref-dlcs-status-wrap');
  const dlcStEl = document.getElementById('pref-dlcs-status');
  const renderPrefsDlcStatus = () => {
    if (!dlcStWrap || !dlcStEl) return;
    dlcStWrap.hidden = !prefs.ocultarDlcs;
    const ativos = ocultarDlcsLista();
    const opcoes = [['todos', 'Todos', null], ...(FILTROS_POR_CAT.jogo || []).map(([k, s]) => [k, k, STATUS_COR[s.length === 1 ? s[0] : 'Zerado']])];
    dlcStEl.innerHTML = opcoes.map(([k, l, cor]) =>
      `<button class="dlc-st-chip" type="button" data-dlc-grp="${esc(k)}" aria-pressed="${ativos.includes(k)}">${cor ? `<span class="dot" style="--c:${esc(cor)}"></span>` : ''}${esc(l)}</button>`
    ).join('');
  };
  if (dlcStEl) {
    dlcStEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-dlc-grp]');
      if (!btn) return;
      const grp = btn.dataset.dlcGrp;
      const atualLista = [...ocultarDlcsLista()];
      const idx = atualLista.indexOf(grp);
      if (idx >= 0) atualLista.splice(idx, 1);
      else atualLista.push(grp);
      prefs.ocultarDlcsEm = atualLista;
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDlcStatus();
      render();
    });
  }
  if (pod) {
    pod.checked = !!prefs.ocultarDlcs;
    renderPrefsDlcStatus();
    pod.addEventListener('change', e => {
      prefs.ocultarDlcs = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      renderPrefsDlcStatus();
      render();
    });
  }
  // Saúde, Concluídas, Conquistas e Diagnóstico: menu de páginas extras (js/extras.js)
  pm.addEventListener('change', e => {
    prefs.mostrarMeta = e.target.checked;
    gravarJSON(PREFS_KEY, prefs);
    render();
  });
  const aplicarOcultarNomes = () => {
    if (prefs.ocultarNomes) document.documentElement.dataset.semNomes = '1';
    else delete document.documentElement.dataset.semNomes;
  };
  aplicarOcultarNomes();
  const tn = document.getElementById('toggleNomes');
  if (tn) {
    tn.checked = !!prefs.ocultarNomes;
    tn.addEventListener('change', e => {
      prefs.ocultarNomes = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      aplicarOcultarNomes();
    });
  }
  const pfb = document.getElementById('pref-feedback');
  if (pfb) {
    pfb.checked = !!prefs.feedbackSensorial;
    pfb.addEventListener('change', e => {
      prefs.feedbackSensorial = e.target.checked;
      gravarJSON(PREFS_KEY, prefs);
      if (prefs.feedbackSensorial) feedbackUI('concluir');
    });
  }
}
function tratarVoltaOnlineFb(){
  /* Online destrava retry esgotado (envio, migracoes e listener) e
     throttle de migracao: nada fica preso esperando outro evento. */
  resetarRetryFb('envio');
  resetarRetryFb('migrarConq');
  resetarRetryFb('migrarItens');
  fbRetryTentativas = 0;
  fbReenviosImediatosSeguidos = 0;
  itensMigracaoUltimaTentativa = 0;
  conqMigracaoUltimaTentativa = 0;
  if (!conqSeparadas) conqMigracaoTentada = false;
  if (fbUidAtual && fbDb && (fbReligarAoVoltarOnline || !fbDocPronto || !fbConqPronto
      || (!fbItensPronto && !itensIndisponivel)
      || itensIndisponivel || conqIndisponivel
      || bloqueioItensSeparadosSemPermissao() || bloqueioConqSeparadasSemPermissao())) {
    fbReligarAoVoltarOnline = false;
    setSyncEstado('syncing', 'Reconectando…');
    ligarSync(fbUidAtual, {ehRetry: true, preservarPendente: true});
    return;
  }
  if ((fbUser || fbUidAtual) && fbDocRef) {
    setSyncEstado('syncing', 'Reconectando…');
    tentarMigrarConquistasSeparadas();
    tentarMigrarItensSeparados();
    if (fbPendente && fbDocPronto) agendarEnvio();
  }
}
function iniciarSync(){
  iniciarPrefs();
  const entrarGoogle = () => {
    if (!fbAuth) return setStatusFb('Firebase indisponível offline.');
    fbAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider())
      .catch(err => setStatusFb('Não entrou: ' + err.message));
  };
  document.getElementById('fb-entrar')?.addEventListener('click', entrarGoogle);
  document.getElementById('authGateEntrar')?.addEventListener('click', entrarGoogle);
  document.getElementById('fb-sair')?.addEventListener('click', () => { if (fbAuth) fbAuth.signOut(); });
  document.getElementById('authGateSair')?.addEventListener('click', () => { if (fbAuth) fbAuth.signOut(); });
  document.getElementById('acesso-ativar-btn')?.addEventListener('click', ativarAcessoRestrito);
  document.getElementById('acesso-desativar-btn')?.addEventListener('click', desativarAcessoRestrito);
  document.getElementById('acesso-add-btn')?.addEventListener('click', adicionarEmailPermitido);
  document.getElementById('acesso-email-inp')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); adicionarEmailPermitido(); }
  });
  document.getElementById('acesso-lista')?.addEventListener('click', e => {
    const b = e.target.closest('[data-acesso-rm]');
    if (b) removerEmailPermitido(b.dataset.acessoRm);
  });
  document.getElementById('acesso-regras-btn')?.addEventListener('click', async () => {
    const r = gerarRegrasFirestoreAcesso();
    try { await navigator.clipboard.writeText(r); toast('Regras do Firestore copiadas!'); }
    catch { prompt('Copie estas regras no Firebase Console > Firestore > Regras:', r); }
  });
  let fbCarregandoScripts = false;
  const carregarScriptsFirebaseOnline = () => {
    if (typeof firebase !== 'undefined' || fbCarregandoScripts) return;
    fbCarregandoScripts = true;
    const urls = [
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js'
    ];
    const passo = idx => {
      if (idx >= urls.length) {
        fbCarregandoScripts = false;
        iniciarFirebase();
        return;
      }
      const sc = document.createElement('script');
      sc.src = urls[idx];
      sc.onload = () => passo(idx + 1);
      sc.onerror = () => { fbCarregandoScripts = false; };
      document.head.appendChild(sc);
    };
    passo(0);
  };
  window.addEventListener('offline', () => { if (fbUser) setSyncEstado('off', 'Sem internet (local)'); });
  window.addEventListener('online', () => {
    if (typeof firebase === 'undefined') {
      setSyncEstado('syncing', 'Conectando ao Firebase…');
      carregarScriptsFirebaseOnline();
      return;
    }
    tratarVoltaOnlineFb();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && fbPendente && fbDocRef) enviarAgora(); });
  iniciarFirebase();
}

