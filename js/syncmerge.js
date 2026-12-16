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

/* Desconhecido aninhado embrulhado pelo formato antigo ([[1,2]] virava
   [{itens:[1,2]}] na fronteira) equivale ao original na comparacao: a
   versao embrulhada nunca vence a original na mescla. O formato novo usa
   marcador inequivoco (hub-esc~v1~lista) e desembrulha na leitura, sem
   colidir com {itens:[...]} legitimo. */
function desembrulharLegadoSync(v){
  if (Array.isArray(v)) {
    return v.map(el => {
      if (el && typeof el === 'object' && !Array.isArray(el)
          && Object.keys(el).length === 1 && Array.isArray(el.itens)) {
        return desembrulharLegadoSync(el.itens);
      }
      return desembrulharLegadoSync(el);
    });
  }
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      Object.defineProperty(out, k,
        {value: desembrulharLegadoSync(val), enumerable: true, writable: true, configurable: true});
    }
    return out;
  }
  return v;
}
function temArrayAninhadoSync(v){
  if (Array.isArray(v)) return v.some(el => Array.isArray(el) || temArrayAninhadoSync(el));
  if (v && typeof v === 'object') return Object.values(v).some(temArrayAninhadoSync);
  return false;
}
function syncIgual(a, b){
  if (a === b) return true;
  /* undefined (campo ausente/excluido) e distinto de null: colidir os
     dois divergia exclusao x null pra sempre. Objeto com chaves em
     ordem diferente e igual (JSON canonico, sem conflito espurio). */
  if (a === undefined || b === undefined || a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') {
    return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b);
  }
  const arrA = Array.isArray(a);
  if (arrA === Array.isArray(b)) {
    if (arrA) {
      if (a.length !== b.length) return false;
      let primEq = true;
      for (let i = 0; i < a.length; i++) {
        const x = a[i], y = b[i];
        if (x === y) continue;
        if (x === undefined || y === undefined || (typeof x === 'number' && typeof y === 'number' && Number.isNaN(x) && Number.isNaN(y))) { primEq = false; break; }
        if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') return false;
        primEq = false; break;
      }
      if (primEq) return true;
    } else {
      const ka = Object.keys(a);
      if (ka.length === Object.keys(b).length) {
        let primEq = true;
        for (let i = 0; i < ka.length; i++) {
          const k = ka[i];
          if (!Object.hasOwn(b, k)) { if (a[k] === undefined) { primEq = false; break; } return false; }
          const x = a[k], y = b[k];
          if (x === y) continue;
          if (x === undefined || y === undefined || (typeof x === 'number' && typeof y === 'number' && Number.isNaN(x) && Number.isNaN(y))) { primEq = false; break; }
          if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') return false;
          primEq = false; break;
        }
        if (primEq) return true;
      }
    }
  }
  if (canonicoSync(a) === canonicoSync(b)) return true;
  if (!temArrayAninhadoSync(a) && !temArrayAninhadoSync(b)) return false;
  return canonicoSync(desembrulharLegadoSync(a))
    === canonicoSync(desembrulharLegadoSync(b));
}
function chaveDesempateSync(v){
  if (v === undefined) return '\u0001undefined';
  /* Numerico compara numerico (2 nao vence 10) e acima de null/ausente:
     desempate nao apaga valor presente nem inverte ordem de numeros. */
  if (typeof v === 'number' && Number.isFinite(v)) {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setFloat64(0, v);
    let bits = buf.getBigUint64(0);
    bits = ((bits & (1n << 63n)) ? ~bits : (bits | (1n << 63n))) & ((1n << 64n) - 1n);
    return '\u0003' + bits.toString(16).padStart(16, '0');
  }
  if (v === null) return '\u0002null';
  return '\u0004' + canonicoSync(v);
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
   recriar documento gigante). Nomes de segredo nunca são preservados:
   deteccao por substring normalizada (myToken, refresh_token,
   client_secret, privateKey, auth, bearer, chave, sgdbKey, psn_key...)
   com allowlist de campos legitimos (author, keyAntiga, psnWorker...).
   Nome reservado (__.*__), vazio ou longo e preservado localmente; quem
   renomeia de forma reversivel e a fronteira do Firestore. */
const SYNC_SEGREDO_PERMITIDOS = new Set(['keyantiga', 'chaveantiga', 'author', 'authors',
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
const RADICAIS_SEGREDO_SYNC = ['token', 'secret', 'senha', 'password', 'pass', 'auth', 'key',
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
const RADICAIS_POR_BIGRAMA_SYNC = (() => {
  const m = new Map();
  for (const r of RADICAIS_SEGREDO_SYNC) {
    const k = (r.charCodeAt(0) << 8) | r.charCodeAt(1);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
})();
/* Pre-cheque linear por bigrama: sem radical, a suite de regex nem roda
   (era o quadratico/ReDoS em nota e id de colecao). */
function temRadicalSync(s){
  for (let i = 0; i + 1 < s.length; i++) {
    const lista = RADICAIS_POR_BIGRAMA_SYNC.get((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    if (lista) {
      for (const r of lista) if (s.startsWith(r, i)) return true;
    }
  }
  return false;
}
function temCodifSync(s){
  return s.includes('&#') || s.includes('\\u') || s.includes('\\x')
    || s.includes('\\"') || s.includes("\\'")
    || (s.includes('%') && /%[0-9a-f]{2}/i.test(s))
    || (s.includes('&') && /&(?:quot|apos|amp|lt|gt|equals|colon|semi|comma|period|sol|bsol|verbar|quest|excl|commat|num|dollar|percnt|ast|plus|minus|lowbar|lcub|rcub|lsqb|rsqb|grave|tilde);/i.test(s));
}
function normSemAcentoSync(s){
  return (/[^\x00-\x7F]/.test(s)
    ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    : s).toLowerCase();
}
function nomeSegredoSync(k){
  if (typeof k !== 'string') return false;
  const semAcento = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = semAcento.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || SYNC_SEGREDO_PERMITIDOS.has(norm)) return false;
  if (!temRadicalSync(norm)) return false;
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
function cargaSegredoSync(v){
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
const ENTIDADES_HTML_SYNC = {quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', equals: '=',
  colon: ':', semi: ';', comma: ',', period: '.', sol: '/', bsol: '\\', verbar: '|',
  quest: '?', excl: '!', commat: '@', num: '#', dollar: '$', percnt: '%', ast: '*',
  plus: '+', minus: '-', lowbar: '_', lcub: '{', rcub: '}', lsqb: '[', rsqb: ']',
  grave: '`', tilde: '~'};
function decodificarSegredoSync(s){
  let out = s;
  for (let i = 0; i < 3; i++) {
    const antes = out;
    out = out
      .replace(/&#x([0-9a-f]+);?/gi, (m, h) => { const n = parseInt(h, 16); return n < 128 ? String.fromCharCode(n) : m; })
      .replace(/&#(\d+);?/g, (m, d) => { const n = Number(d); return n < 128 ? String.fromCharCode(n) : m; })
      .replace(/&(quot|apos|amp|lt|gt|equals|colon|semi|comma|period|sol|bsol|verbar|quest|excl|commat|num|dollar|percnt|ast|plus|minus|lowbar|lcub|rcub|lsqb|rsqb|grave|tilde);/gi,
        (m, n) => ENTIDADES_HTML_SYNC[n.toLowerCase()] || m)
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
function mascararInternoSync(val){
  const m = /^(["']?)([A-Za-z][\w.-]{1,79})=(\S+)$/.exec(val || '');
  if (!m || !nomeSegredoSync(m[2])) return null;
  return m[1] + m[2] + '=[oculto]';
}
function limparValoresSegredoSync(texto){
  if (typeof texto !== 'string' || !texto) return texto;
  const temCodif = temCodifSync(texto);
  const radicalEm = s => temRadicalSync(normSemAcentoSync(s));
  if (!temCodif && !radicalEm(texto)) return texto;
  const decod = temCodif ? decodificarSegredoSync(texto) : texto;
  if (!radicalEm(decod)) return texto;
  const artigos = new Set(['the', 'a', 'an', 'o', 'os', 'as', 'um', 'uma', 'de', 'do', 'da',
    'el', 'la', 'le', 'les', 'der', 'die', 'das', 'il', 'lo', 'un', 'una', 'e', 'and', 'of']);
  const tituloAposDoisPontos = (chave, val, resto) => {
    if (cargaSegredoSync(val)) return false;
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
    return cargaSegredoSync(val);
  };
  const prePass = s => s
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[oculto]')
    .replace(/\b(Authorization|Auth)(\s*:\s*)(?:(Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|Hawk|AWS4-HMAC-SHA256|Signature|NTLM|Negotiate)\s+)?([^\s"'|,;]+)(?=([^\r\n]*))/gi,
      (m, nome, sep, esquema, val, resto) => {
        if (esquema) return nome + sep + esquema + ' [oculto]';
        if (cargaSegredoSync(val) || !/\S/.test(resto || '')) return nome + sep + '[oculto]';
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
        if (/[:=]/.test(prefixo) || palavras.length >= 3 || cargaSegredoSync(palavras[0] || '')) {
          return prefixo + '[oculto]';
        }
        return m;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:seu|sua|meu|minha|your|tu|su|ton|votre|dein|il\s+tuo)\s+(?:c[óo]digo|senha|token|clave|llave|parola|passwort|chave|code|pin|otp|segredo|secret|password))\s*(?:é|e|is|es|est|ist|è|:|=)\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`,;)}\]|]+))/gi,
      (m, frase, v1, v2, v3) => {
        const val = v1 ?? v2 ?? v3 ?? '';
        if (cargaSegredoSync(val) || /^[a-zà-ÿ0-9]{4,}$/.test(val)) return frase + ' [oculto]';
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
        if (!nomeSegredoSync(chave)) {
          const interno = mascararInternoSync(val);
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
        if (!nomeSegredoSync(chave) && !nomeSegredoSync(simples)) {
          const interno = mascararInternoSync(val);
          return interno ? chave + sep + interno : m;
        }
        if (cargaPara(simples, val)) return chave + sep + '[oculto]';
        return m;
      });
  const limpo = prePass(decod);
  return limpo !== decod ? limpo : texto;
}
function ehIdSegredoSync(id){
  if (typeof id !== 'string' || !id) return false;
  /* Id simples sem radical: nem atribuicao, nem nome de segredo. */
  if (/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(id) && !temRadicalSync(id.toLowerCase())) return false;
  if (limparUrlSegredoSync(id) !== id) return true;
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
      || nomeSegredoSync(id.slice(4));
  }
  if (!/\s/.test(id) && nomeSegredoSync(id)) return true;
  return false;
}
/* URL conhecida (psnWorker/banner/capa/video) com userinfo ou parametro
   sensivel (?api_key=) nao vaza: limpa userinfo, parametros sensiveis e
   fragmento sensivel, preservando o resto da URL byte a byte. */
function limparUrlSegredoSync(v){
  if (typeof v !== 'string') return v;
  const normV = normSemAcentoSync(v);
  const idxEsquema = v.indexOf('://');
  const temUserinfo = idxEsquema > 0
    && v.slice(idxEsquema + 3).split(/[/?#\s]/)[0].includes('@');
  if (!temRadicalSync(normV) && !temCodifSync(v) && !temUserinfo) return v;
  const EXPLICITOS_QS = ['sig', 'signature', 'keypairid', 'phpsessid',
    'code', 'hmac', 'xamzsignature', 'xamzcredential', 'xamzsecuritytoken',
    'reset', 'magic', 'invite', 'convite', 'verify', 'recovery', 'confirm',
    'confirmar', 'redefinir', 'recuperar', '2fa'];
  const nomeParamSecreto = nomeBruto => {
    let dec = nomeBruto;
    try { dec = decodeURIComponent(nomeBruto.replace(/\+/g, ' ')); } catch {}
    dec = decodificarSegredoSync(dec);
    const norm = dec.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    return norm === 'key' || EXPLICITOS_QS.includes(norm) || nomeSegredoSync(dec);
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
        dec = decodificarSegredoSync(dec);
        const eq = dec.indexOf('=');
        if (eq > 0 && nomeSegredoSync(dec.slice(0, eq))) continue;
        const gen = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9_-]{0,40})[-–—|#@!?*+~](.+)$/.exec(dec);
        if (gen && nomeSegredoSync(gen[1]) && cargaSegredoSync(gen[2])) continue;
        const minSeg = /^(2fa|otp|pin|token|auth|totp|mfa|code|codigo|recovery|clave|llave|parola|passwort|senha|segredo|chave|pix)$/i.test(dec) ? 6 : 8;
        if ((nomeSegredoSync(dec) || /^(reset|confirm|confirmar|redefinir|recuperar|magic|verify|recovery|login|cred|sess|convite|invite|2fa)$/i.test(dec)) && segs[i + 1] && segs[i + 1].length >= minSeg) { i++; continue; }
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
  if (/^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s)) return limparValoresSegredoSync(limparUma(s));
  const urlsLimpas = v.replace(/(?<![A-Za-z0-9-.])([a-z][a-z0-9+.-]{0,15}:\/\/[^\s"'<>]+|\/\/[^\s"'<>]+|(?:www\.)?(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?:\/[^\s"'<>]*)?(?:[?#][^\s"'<>]*|\/(?:auth|token|reset|senha|segredo|codigo|clave|llave|parola|passwort|chave|pix|redefinir|confirmar|recuperar|recovery|login|cred|sess|convite|invite|magic|verify|otp|pin|2fa)[=\/][^\s"'<>]*))/gi, m => {
    const pont = /[.,;)\]]+$/.exec(m);
    const sufixo = pont ? pont[0] : '';
    const corpo = sufixo ? m.slice(0, -sufixo.length) : m;
    const limpa = corpo.startsWith('//') ? '//' + limparUma('https:' + corpo).slice(8)
      : (/^[a-z][a-z0-9+.-]*:\/\//i.test(corpo) ? limparUma(corpo) : limparUma('https://' + corpo).slice(8));
    return limpa + sufixo;
  });
  return limparValoresSegredoSync(urlsLimpas);
}
function corteBemFormadoSync(s){
  if (typeof s === 'string' && !/[\uD800-\uDFFF]/.test(s)) return s;
  return typeof s.toWellFormed === 'function' ? s.toWellFormed()
    : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}
function campoDesconhecidoSyncOk(k){
  return typeof k === 'string' && k.length <= 16384 && !k.includes('|') && !nomeSegredoSync(k);
}
const _ENC_UTF8_SYNC = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function bytesUtf8CampoSync(s){
  if (typeof s !== 'string' || !s) return 0;
  if (!/[^\x00-\x7F]/.test(s)) return s.length;
  try { return _ENC_UTF8_SYNC ? _ENC_UTF8_SYNC.encode(s).length : unescape(encodeURIComponent(s)).length; } catch { return s.length * 3; }
}
function custoChaveCampoSync(k){
  const b = bytesUtf8CampoSync(k);
  const esc = (!k || /^__.*__$/.test(k) || k.startsWith('hub-esc~v1~') || b > 1500) ? b + 64 : 3;
  return b + esc;
}
function clonarDesconhecidoSync(v, orcamento, prof = 0){
  if (v === null || typeof v === 'boolean') { orcamento.restante -= 5; return v; }
  if (typeof v === 'number') { orcamento.restante -= 12; return Number.isFinite(v) ? v : null; }
  if (typeof v === 'string') {
    const b = bytesUtf8CampoSync(v);
    if (b + 2 > orcamento.restante) return undefined;
    orcamento.restante -= b + 2;
    return limparUrlSegredoSync(corteBemFormadoSync(v));
  }
  if (prof >= 12 || typeof v !== 'object' || orcamento.restante <= 0) return undefined;
  if (Array.isArray(v)) {
    const out = [];
    if (v.length > 200 || orcamento.restante < 32) return undefined;
    orcamento.restante -= 32;
    for (const el of v) {
      if (orcamento.restante <= 0) break;
      if (Array.isArray(el)) orcamento.restante -= 48; // embrulho Firestore
      const cl = clonarDesconhecidoSync(el, orcamento, prof + 1);
      if (cl !== undefined) out.push(cl);
    }
    return out;
  }
  if (orcamento.restante < 32) return undefined;
  orcamento.restante -= 32;
  const out = {};
  let n = 0;
  for (const [k, val] of Object.entries(v)) {
    if (!campoDesconhecidoSyncOk(k)) continue;
    const ck = custoChaveCampoSync(k);
    if (++n > 50 || orcamento.restante < ck) continue;
    orcamento.restante -= ck;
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
    if (conhecidos.has(k) || !campoDesconhecidoSyncOk(k)) continue;
    const ck = custoChaveCampoSync(k);
    if (++n > 32 || orcamento.restante < ck) continue;
    orcamento.restante -= ck;
    const cl = clonarDesconhecidoSync(v, orcamento);
    if (cl !== undefined) definirMapaSeguro(destino, k, cl);
  }
  return destino;
}

/* Leitura da fronteira do Firestore: desembrulha o que
   prepararParaFirestore (js/firebase.js) renomeou/embrulhou — nome de
   campo reservado/vazio/longo e array aninhado com marcador inequivoco.
   Espelho da funcao de la, pra montar o transporte sem depender da ordem
   de carga dos scripts. */
const SYNC_ESC_PREFIXO = 'hub-esc~v1~';
function restaurarDeFirestoreSync(v){
  if (Array.isArray(v)) return v.map(restaurarDeFirestoreSync);
  if (!v || typeof v !== 'object') return v;
  const chaves = Object.keys(v);
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'lista' && Array.isArray(v[chaves[0]])) {
    return v[chaves[0]].map(restaurarDeFirestoreSync);
  }
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'obj'
      && v[chaves[0]] && typeof v[chaves[0]] === 'object' && !Array.isArray(v[chaves[0]])) {
    return restaurarDeFirestoreSync(v[chaves[0]]);
  }
  if (chaves.length === 1 && chaves[0] === SYNC_ESC_PREFIXO + 'json' && typeof v[chaves[0]] === 'string') {
    try { return JSON.parse(v[chaves[0]]); } catch { return null; }
  }
  const out = {};
  const vindosDeEscape = new Set();
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith(SYNC_ESC_PREFIXO + 'longo~') && val && typeof val === 'object' && !Array.isArray(val)
        && typeof val[SYNC_ESC_PREFIXO + 'nome'] === 'string'
        && Object.hasOwn(val, SYNC_ESC_PREFIXO + 'valor')
        && Object.keys(val).length === 2) {
      const nomeOriginal = val[SYNC_ESC_PREFIXO + 'nome'];
      if (Object.hasOwn(out, nomeOriginal) && !vindosDeEscape.has(nomeOriginal)) continue;
      definirMapaSeguro(out, nomeOriginal, restaurarDeFirestoreSync(val[SYNC_ESC_PREFIXO + 'valor']));
      vindosDeEscape.add(nomeOriginal);
      continue;
    }
    let nome = k;
    let escapado = false;
    if (k.startsWith(SYNC_ESC_PREFIXO)) {
      try { nome = decodeURIComponent(k.slice(SYNC_ESC_PREFIXO.length)); escapado = true; } catch { nome = k; }
    }
    if (escapado && Object.hasOwn(out, nome) && !vindosDeEscape.has(nome)) continue;
    definirMapaSeguro(out, nome, restaurarDeFirestoreSync(val));
    if (escapado) vindosDeEscape.add(nome); else vindosDeEscape.delete(nome);
  }
  return out;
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
    const vistos = new Set();
    (Array.isArray(d[secao]) ? d[secao] : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const id = Object.hasOwn(item, 'key') ? item.key : item.id;
      if (typeof id !== 'string' && typeof id !== 'number') return;
      /* Duplicado: o primeiro vence (igual separarItensDados); o ultimo
         vencer aqui trocava a identidade conforme a posicao. */
      if (vistos.has(String(id))) return;
      vistos.add(String(id));
      Object.entries(item).forEach(([campo, valor]) => { if (campoOk(campo)) out.set(`${secao}|${id}|${campo}`, valor); });
    });
  });
  return out;
}

function syncEntidades(dados, secao){
  const ids = new Set();
  (Array.isArray(dados?.[secao]) ? dados[secao] : []).forEach(item => {
    if (!item || typeof item !== 'object') return;
    const id = Object.hasOwn(item, 'key') ? item.key : item.id;
    if (typeof id === 'string' || typeof id === 'number') ids.add(String(id));
  });
  return ids;
}

/* Carimba com `agora` os caminhos que diferem da base. Chamado a cada
   edição local, então o carimbo é o horário da edição. Se `anterior`
   for informado, campos já modificados que não mudaram desde o último
   snapshot mantêm o carimbo original (evita re-carimbo SYNC-8). */
function syncCarimbar(base, atual, agora, carimbos, anterior){
  const b = syncAchatar(base);
  const a = atual === base ? b : syncAchatar(atual);
  const prev = anterior ? (anterior === base ? b : (anterior === atual ? a : syncAchatar(anterior))) : null;
  const out = {...(carimbos || {})};
  const caminhos = new Set([...b.keys(), ...a.keys()]);
  const idsBaseLista = {};
  SYNC_SECOES_LISTA.forEach(secao => { idsBaseLista[secao] = syncEntidades(base, secao); });
  caminhos.forEach(c => {
    const [secao, entidade, campo] = syncSplitCaminho(c);
    if (SYNC_SECOES_LISTA.includes(secao)) {
      /* Identidade (key/id) nao carimba. Campo de item/colecao que ja
         existia na base carimba como qualquer edicao: titulo/categoria/
         base/nome/membros renomeados vencem o irmao offline com valor
         velho e o tombstone antigo (o carimbo viaja no doc do item).
         Entidade nova inteira nao carimba campo a campo: o __adicionado
         cobre a criacao e lote/importacao nao gera milhares de carimbos. */
      if (campo === 'key' || campo === 'id') return;
      if (!idsBaseLista[secao].has(entidade)) return;
    }
    const va = a.has(c) ? a.get(c) : undefined;
    const mudou = !syncIgual(b.has(c) ? b.get(c) : undefined, va);
    if (mudou) {
      if (prev && out[c] > 0 && a.has(c) && syncIgual(prev.has(c) ? prev.get(c) : undefined, va)) return;
      const tsLote = Number(out['lote|' + c]) || 0;
      if (tsLote > 0 && out[c] > 0 && Math.abs(out[c] - tsLote) <= 10 * 60 * 1000
          && agora - tsLote <= 10 * 60 * 1000) return; // prova de lote alinhada: mantem carimbo
      if (tsLote > 0 && agora - tsLote > 10 * 60 * 1000
          && prev && !syncIgual(prev.has(c) ? prev.get(c) : undefined, va)) {
        delete out['lote|' + c]; // mudanca nova depois da prova: prova expira
      }
      out[c] = agora;
    } else if (Object.hasOwn(out, 'lote|' + c)) {
      delete out['lote|' + c];
    }
  });
  SYNC_SECOES_LISTA.forEach(secao => {
    const idsBase = idsBaseLista[secao], idsAtual = syncEntidades(atual, secao);
    const idsAnterior = anterior ? syncEntidades(anterior, secao) : null;
    idsBase.forEach(id => {
      if (!idsAtual.has(id)) {
        const ck = `${secao}|${id}|__excluido`;
        /* So mantem o tombstone antigo se a ausencia ja existia no
           snapshot anterior (exclusao antiga ainda nao confirmada).
           Transicao fresca — inclusive excluir de novo apos readicionar
           — ganha carimbo de agora, senao a prova velha cobria a
           segunda exclusao e o tombstone velho apagava renomeio novo. */
        if (!(idsAnterior && !idsAnterior.has(id) && out[ck] > 0)) out[ck] = agora;
      }
    });
    /* Re-adicao ganha carimbo proprio: tombstone velho nao apaga item
       readicionado depois (tsVivo inclui __adicionado). Readicionar de
       novo recarimba: o __adicionado da primeira vez nao protege. */
    idsAtual.forEach(id => {
      if (!idsBase.has(id)) {
        const ck = `${secao}|${id}|__adicionado`;
        if (!(idsAnterior && idsAnterior.has(id) && out[ck] > 0)) out[ck] = agora;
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
  /* Cap de relogio futuro: +2min de tolerancia. +10min fazia carimbo
     de relogio adiantado vencer edicao nova legitima por minutos. */
  const tetoTs = (Number.isFinite(agoraRef) && agoraRef > 0 ? agoraRef : Date.now()) + 2 * 60 * 1000;
  const tsSeguro = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, tetoTs) : 0; };
  const resultado = new Map();
  const conflitos = [];
  const carimbos = {};
  const caminhos = new Set([...b.keys(), ...l.keys(), ...r.keys()]);

  // Exclusão de item inteiro (novos/colecoes): decide antes, por entidade.
  // Sem base comum (ex.: primeiro login num aparelho novo), ausência local nunca é exclusão.
  /* Entidade exata, nunca prefixo: excluir 'a' nao pode apagar 'a|b'
     (id com '|' e legitimo, ex.: chave legada categoria|titulo). A chave
     e [secao, entidade] serializada, comparada apos o split do caminho. */
  const chaveEntidade = (secaoEnt, idEnt) => secaoEnt + '\0' + idEnt;
  const caminhosPorGrupo = new Map();
  caminhos.forEach(c => {
    const [secC, entC] = syncSplitCaminho(c);
    const grp = (secC === 'novos' || secC === 'edicoes' || secC === 'capas') ? ('novos\0' + entC)
      : (secC === 'colecoes' ? ('colecoes\0' + entC) : '');
    if (!grp) return;
    let arr = caminhosPorGrupo.get(grp);
    if (!arr) { arr = []; caminhosPorGrupo.set(grp, arr); }
    arr.push(c);
  });
  const entidadesExcluidas = new Set();
  const entidadesMantidas = new Map(); // chaveEntidade -> 'local' | 'remoto' (edição venceu a exclusão)
  if (!semBase) SYNC_SECOES_LISTA.forEach(secao => {
    const idsBase = syncEntidades(base, secao);
    const idsLocal = syncEntidades(local, secao);
    const idsRemoto = syncEntidades(remoto, secao);
    idsBase.forEach(id => {
      const sumiuLocal = !idsLocal.has(id), sumiuRemoto = !idsRemoto.has(id);
      if (sumiuLocal === sumiuRemoto) return;
      const prefixo = `${secao}|${id}|`;
      // Para mídias, edição/capa do mesmo id também conta como "o outro mexeu".
      const secoesRelacionadas = secao === 'novos' ? ['novos', 'edicoes', 'capas'] : [secao];
      const relCams = caminhosPorGrupo.get(secao + '\0' + id) || [];
      const outroLado = sumiuLocal ? r : l;
      const outroMudou = relCams.some(c =>
        !syncIgual(b.has(c) ? b.get(c) : undefined, outroLado.has(c) ? outroLado.get(c) : undefined));
      const tsExclusao = tsSeguro((sumiuLocal ? carL : carR)[prefixo + '__excluido']);
      const ladoEdicao = sumiuLocal ? r : l;
      const carEdicao = sumiuLocal ? carR : carL;
      const tsAdic = tsSeguro(carEdicao[prefixo + '__adicionado']);
      if (!outroMudou) {
        let tsVivo = tsAdic;
        for (const c of relCams) {
          if (ladoEdicao.has(c)) { const tc = tsSeguro(carEdicao[c]); if (tc > tsVivo) tsVivo = tc; }
        }
        if (tsVivo > 0 && (tsExclusao === 0 || tsVivo > tsExclusao)) {
          secoesRelacionadas.forEach(sec => entidadesMantidas.set(chaveEntidade(sec, id), sumiuLocal ? 'remoto' : 'local'));
          conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'edicao', em: Math.max(tsExclusao, tsVivo)});
        } else {
          secoesRelacionadas.forEach(sec => entidadesExcluidas.add(chaveEntidade(sec, id)));
        }
        return;
      }
      let tsEdicao = tsAdic;
      for (const c of relCams) {
        if (!syncIgual(b.has(c) ? b.get(c) : undefined, ladoEdicao.has(c) ? ladoEdicao.get(c) : undefined)) {
          const tc = tsSeguro(carEdicao[c]);
          if (tc > tsEdicao) tsEdicao = tc;
        }
      }
      if (tsExclusao > 0 && tsExclusao >= tsEdicao) {
        secoesRelacionadas.forEach(sec => entidadesExcluidas.add(chaveEntidade(sec, id)));
        conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'exclusao', em: Math.max(tsExclusao, tsEdicao)});
      } else {
        secoesRelacionadas.forEach(sec => entidadesMantidas.set(chaveEntidade(sec, id), sumiuLocal ? 'remoto' : 'local'));
        conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'edicao', em: Math.max(tsExclusao, tsEdicao)});
      }
    });
  });

  /* Exclusao ja confirmada (base sem a entidade): irmao offline
     sobrescrevendo doc vivo velho nao ressuscita se o tombstone local/
     remoto e mais novo que os carimbos do doc vivo. */
  if (!semBase) SYNC_SECOES_LISTA.forEach(secao => {
    const idsBase = syncEntidades(base, secao);
    const idsLocal = syncEntidades(local, secao);
    const idsRemoto = syncEntidades(remoto, secao);
    const secoesRel = secao === 'novos' ? ['novos', 'edicoes', 'capas'] : [secao];
    const conferir = (idsVivos, idsSem, carTomb, carVivo, ladoVivo) => {
      idsVivos.forEach(id => {
        if (idsBase.has(id) || idsSem.has(id)) return;
        const tsTomb = tsSeguro(carTomb[`${secao}|${id}|__excluido`]);
        if (!tsTomb) return;
        const relCams = caminhosPorGrupo.get(secao + '\0' + id) || [];
        let tsVivo = tsSeguro(carVivo[`${secao}|${id}|__adicionado`]);
        for (const c of relCams) {
          if (ladoVivo.has(c)) { const tc = tsSeguro(carVivo[c]); if (tc > tsVivo) tsVivo = tc; }
        }
        if (tsTomb >= tsVivo) {
          secoesRel.forEach(sec => entidadesExcluidas.add(chaveEntidade(sec, id)));
          conflitos.push({caminho: `${secao}|${id}|__excluido`,
            local: idsLocal.has(id) ? 'editado' : null,
            remoto: idsRemoto.has(id) ? 'editado' : null,
            vencedor: 'exclusao', em: Math.max(tsTomb, tsVivo)});
        }
      });
    };
    conferir(idsRemoto, idsLocal, carL, carR, r);
    conferir(idsLocal, idsRemoto, carR, carL, l);
  });

  caminhos.forEach(c => {
    const [secaoCaminho, entidadeCaminho] = syncSplitCaminho(c);
    if (entidadesExcluidas.has(chaveEntidade(secaoCaminho, entidadeCaminho))) return;
    const vb = b.has(c) ? b.get(c) : undefined;
    const vl = l.has(c) ? l.get(c) : undefined;
    const vr = r.has(c) ? r.get(c) : undefined;
    const mantidaLado = entidadesMantidas.get(chaveEntidade(secaoCaminho, entidadeCaminho));
    if (mantidaLado) {
      let v = mantidaLado === 'local' ? vl : vr;
      /* Campo orfao so no lado que excluiu (nao estava na base): nao
         descarta — a edicao que manteve a entidade nao apaga campo
         que ela nunca viu. */
      if (v === undefined && vb === undefined) v = mantidaLado === 'local' ? vr : vl;
      if (v !== undefined) resultado.set(c, v);
      const tsM = Math.max(tsSeguro(carL[c]), tsSeguro(carR[c]));
      if (tsM) carimbos[c] = tsM;
      return;
    }
    const localMudou = !syncIgual(vb, vl);
    const remotoMudou = !syncIgual(vb, vr);
    let vencedor;
    /* Aninhado: se os lados so diferem pelo embrulho antigo
       ([[1,2]] x [{itens:[1,2]}]), fica a forma original — o
       embrulhado nunca vence nem gera conflito. */
    const anL = temArrayAninhadoSync(vl);
    const anR = temArrayAninhadoSync(vr);
    const anB = (!anL && !anR) ? false : temArrayAninhadoSync(vb);
    const equivAninhado = (x, y) => (x === undefined || y === undefined)
      ? x === y
      : canonicoSync(desembrulharLegadoSync(x)) === canonicoSync(desembrulharLegadoSync(y));
    const secaoEntC = (secaoCaminho === 'novos' || secaoCaminho === 'edicoes' || secaoCaminho === 'capas')
      ? 'novos' : (secaoCaminho === 'colecoes' ? 'colecoes' : '');
    const tsAdicL = secaoEntC ? tsSeguro(carL[`${secaoEntC}|${entidadeCaminho}|__adicionado`]) : 0;
    const tsAdicR = secaoEntC ? tsSeguro(carR[`${secaoEntC}|${entidadeCaminho}|__adicionado`]) : 0;
    const tsEfetivoL = (vl !== undefined && tsAdicL > tsAdicR) ? Math.max(tsSeguro(carL[c]), tsAdicL) : tsSeguro(carL[c]);
    const tsEfetivoR = (vr !== undefined && tsAdicR > tsAdicL) ? Math.max(tsSeguro(carR[c]), tsAdicR) : tsSeguro(carR[c]);
    if ((anL || anR) && equivAninhado(vl, vr)) {
      vencedor = anL ? vl : vr;
    } else if ((anL || anR || anB) && equivAninhado(vb, vl) && equivAninhado(vb, vr)) {
      vencedor = anL ? vl : (anR ? vr : vb);
    }
    else if (!localMudou && !remotoMudou) vencedor = vb;
    else if (localMudou !== remotoMudou && !semBase && !syncIgual(vl, vr)
        && ((localMudou && tsEfetivoR > tsEfetivoL && tsEfetivoR > 0)
          || (remotoMudou && tsEfetivoL > tsEfetivoR && tsEfetivoL > 0))) {
      /* Irmao offline sobrescreveu o doc inteiro com valor velho: o
         lado que "nao mudou vs base" tem carimbo MAIS NOVO que o lado
         mudado — ele e a edicao confirmada, nao o valor velho. */
      const ganho = localMudou ? 'remoto' : 'local';
      vencedor = ganho === 'local' ? vl : vr;
      conflitos.push({
        caminho: c,
        local: vl === undefined ? null : syncClone(vl),
        remoto: vr === undefined ? null : syncClone(vr),
        vencedor: ganho,
        em: Math.max(tsEfetivoL, tsEfetivoR)
      });
    }
    else if (localMudou && !remotoMudou) vencedor = vl;
    else if (!localMudou && remotoMudou) vencedor = vr;
    else if (syncIgual(vl, vr)) vencedor = vl;
    else if (semBase) {
      if (tsEfetivoL === 0 && tsEfetivoR > 0) {
        vencedor = vr;
      } else {
        /* tsL=tsR=0 tambem desempata simetrico com conflito: os dois
           lados adotavam opostos sem registrar nada. */
        const ganho = tsEfetivoL > tsEfetivoR ? 'local' : tsEfetivoR > tsEfetivoL ? 'remoto'
          : (chaveDesempateSync(vl) >= chaveDesempateSync(vr) ? 'local' : 'remoto');
        vencedor = ganho === 'local' ? vl : vr;
        conflitos.push({
          caminho: c,
          local: vl === undefined ? null : syncClone(vl),
          remoto: vr === undefined ? null : syncClone(vr),
          vencedor: ganho,
          em: Math.max(tsEfetivoL, tsEfetivoR)
        });
      }
    } else {
      let ganho;
      if (tsEfetivoL > tsEfetivoR) ganho = 'local';
      else if (tsEfetivoR > tsEfetivoL) ganho = 'remoto';
      else {
        /* Empate (inclusive carimbo ausente/podado dos dois lados):
           desempate deterministico SIMETRICO — maior JSON canonico
           vence nos dois aparelhos. "Local vence" divergia para sempre
           e virava sozinho quando um carimbo aparecia. */
        ganho = chaveDesempateSync(vl) >= chaveDesempateSync(vr) ? 'local' : 'remoto';
      }
      vencedor = ganho === 'local' ? vl : vr;
      conflitos.push({
        caminho: c,
        local: vl === undefined ? null : syncClone(vl),
        remoto: vr === undefined ? null : syncClone(vr),
        vencedor: ganho,
        em: Math.max(tsEfetivoL, tsEfetivoR)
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
      if (c.endsWith('|__excluido') || c.endsWith('|__adicionado') || c.endsWith('|__destrave') || c.endsWith('|__ordemNovos') || c.endsWith('|__ordemColecoes') || c.startsWith('conquistasCfg.') || c.startsWith('lote|')) carimbos[c] = Math.max(tsSeguro(carimbos[c]), tsSeguro(ts));
    });
  }
  const ordem = dados => (Array.isArray(dados?.novos) ? dados.novos.map(n => Object.hasOwn(n || {}, 'key') ? n.key : n?.id) : []);
  const ordemCol = dados => (Array.isArray(dados?.colecoes) ? dados.colecoes.map(n => Object.hasOwn(n || {}, 'id') ? n.id : n?.key) : []);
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
    .map(a => a.slice(0, 12).map((v, i) => {
      if (typeof v === 'string') {
        if ((i === 2 || i === 3) && /^\s*(?:javascript|data|vbscript):/i.test(v)) return '';
        return limparUrlSegredoSync(corteBemFormadoSync(v.slice(0, i === 0 ? 500 : 2048)));
      }
      if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
      if (typeof v === 'boolean' || v === null) return v;
      return '';
    }));
  return limpo.length ? limpo : null;
}

function urlWorkerSegura(raw){
  const bruto = typeof raw === 'string' ? raw.trim() : '';
  if (!bruto || /\s/.test(bruto)) return '';
  const s = limparUrlSegredoSync(bruto.replace(/\/+$/, ''));
  if (!s || /\s/.test(s) || s.length > 512 || /[?#]/.test(s)) return '';
  if (typeof URL === 'function') {
    let u;
    try { u = new URL(s); } catch { return ''; }
    if (!u.hostname) return '';
    if (u.protocol === 'https:') return s;
    if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname)) return s;
    return '';
  }
  const m = /^(https?):\/\/([^\/?#@\s]+)(\/[^\s]*)?$/i.exec(s);
  if (!m) return '';
  const hostPorta = m[2].toLowerCase();
  const host = hostPorta.replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) return '';
  if (m[1].toLowerCase() === 'https') return s;
  return ['localhost', '127.0.0.1', '::1'].includes(host) ? s : '';
}

function origemWorkerSegura(raw){
  const u = urlWorkerSegura(raw);
  if (!u) return '';
  if (typeof URL === 'function') {
    try { return new URL(u).origin.toLowerCase(); } catch { return ''; }
  }
  const m = /^(https?:\/\/[^/?#@\s]+)/i.exec(u);
  return m ? m[1].toLowerCase() : '';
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
function carimbarCfgAdicionados(baseCfg, atualCfg, agora, carimbos, subs){
  const out = {...(carimbos || {})};
  for (const sub of (subs || ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'])) {
    const idsBase = idsSubCfg(baseCfg, sub);
    idsSubCfg(atualCfg, sub).forEach(id => {
      if (!idsBase.has(id)) out[`conquistasCfg.${sub}|${id}`] = agora;
    });
  }
  return out;
}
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
   própria corrupção em passos cunharia). O pico só reancora com prova de
   ritmo legítimo (passo <=2 com pico acompanhando a base, tombstones em
   momentos distintos/espalhados por dias, ou marcador de destrave
   confirmado): fatia rápida com tombstones do mesmo instante não anula
   o pico — 100->81->62->43 alerta ao cruzar metade.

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
  const restaurarEntidades = {};
  const aceitarEntidades = {};
  const destraveCombinado = new Set(Array.isArray(opts.destraveCombinado) ? opts.destraveCombinado : []);
  const restaurarCampos = [];
  let restaurarCfg = null;
  let baseSeguro = base ? syncClone(base) : null;
  let baseCfgSeguro = opts.baseCfg ? syncClone(opts.baseCfg) : null;
  const picos = {};
  if (opts.picos && typeof opts.picos === 'object' && !Array.isArray(opts.picos)) {
    for (const [k, v] of Object.entries(opts.picos)) {
      if (k.length > 100) continue;
      /* Assinaturas dos perdidos ja contados (anti-salami idempotente) e
         timestamps acumulados de ritmo humano das fatias viajam ao lado dos picos. */
      if ((k.endsWith('#perdidosIds') || k.endsWith('#ids') || k.endsWith('#ts'))
          && typeof v === 'string' && v.length <= 65536) {
        picos[k] = v;
        continue;
      }
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0) picos[k] = n;
    }
  }
  /* Migra e limpa chaves legadas sem lado (evita orfaos em picos). */
  for (const k of Object.keys(picos)) {
    const mC = /^c:([^:#]+#(?:mud|ids|anc|t0|t1|comTs|ts))$/.exec(k);
    if (mC) {
      const novoK = 'c:l:' + mC[1];
      if (!Object.hasOwn(picos, novoK) && (mC[1].endsWith('#mud') || mC[1].endsWith('#ids') || mC[1].endsWith('#anc') || mC[1].endsWith('#ts'))) {
        picos[novoK] = picos[k];
      }
      delete picos[k];
      continue;
    }
    if (!k.startsWith('c:')) {
      const mE = /^([^#:]+)#(perdidos|perdidosIds|ancora|ts)$/.exec(k);
      if (mE) {
        const novoK = `${mE[1]}#l#${mE[2]}`;
        if (!Object.hasOwn(picos, novoK)) picos[novoK] = picos[k];
        delete picos[k];
      }
    }
  }
  /* Anti-salami idempotente: o acumulador lembra QUAIS perdidos ja
     contou (assinatura id+carimbo de readicao, hash curto). Repetir o
     mesmo envio antes do eco — ou a guarda rodar no recebimento e no
     envio sobre o mesmo estado — nao soma os mesmos perdidos de novo;
     perda nova (outros ids, ou os mesmos apos readicionar) soma. */
  const assinaturaPerdido = texto => {
    let h = 5381;
    for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) >>> 0;
    return h.toString(36) + '.' + texto.length.toString(36);
  };
  const contadosDe = chaveIds => new Set(
    typeof picos[chaveIds] === 'string' && picos[chaveIds]
      ? picos[chaveIds].split(',') : []);
  /* Quantos dos perdidos atuais ainda nao foram contados. */
  const perdidosNovos = (chaveIds, acum, infos, prefixo) => {
    const contados = contadosDe(chaveIds);
    const porId = new Map();
    infos.forEach(info => (info?.perdidosDetalhe || []).forEach(d => {
      const prevD = porId.get(d.id);
      if (!prevD || (d.readicao || 0) > (prevD.readicao || 0)) {
        porId.set(d.id, {id: d.id, readicao: d.readicao || 0, ts: d.ts || 0});
      }
    }));
    const atuais = new Set();
    const novasTs = [];
    for (const [id, d] of porId) {
      const s = assinaturaPerdido(`${prefixo}|${id}|${d.readicao}`);
      atuais.add(s);
      if (!contados.has(s)) novasTs.push(d.ts > 0 ? d.ts : 0);
    }
    if (acum > 0 && contados.size === 0) return {novos: 0, atuais, contados, novasTs: []};
    let novos = 0;
    atuais.forEach(s => { if (!contados.has(s)) novos++; });
    return {novos, atuais, contados, novasTs};
  };
  const gravarContados = (chaveIds, contados, atuais) => {
    atuais.forEach(s => contados.add(s));
    if (contados.size) picos[chaveIds] = [...contados].join(',');
  };
  const lerTsLista = chTs => {
    const raw = typeof picos[chTs] === 'string' ? picos[chTs] : '';
    if (!raw) return [];
    return raw.split(',').filter(Boolean).map(s => {
      const n = Number(s);
      return Number.isFinite(n) && n > 0 ? n * 60000 : 0;
    });
  };
  const gravarTsLista = (chTs, tsArr) => {
    if (!Array.isArray(tsArr) || !tsArr.length) return;
    const enc = tsArr.slice(-600).map(t => (Number(t) > 0 ? Math.max(1, Math.floor(Number(t) / 60000)) : 0)).join(',');
    if (enc.length <= 65536) picos[chTs] = enc;
  };
  /* Ritmo humano esparso real: ex. 1-2 acoes/dia espalhadas por dias/semanas.
     Rajada ritmada (19/dia, 3s/item, 60s/item) falha na janela de 24h e no
     intervalo medio por item — nunca bypassa. */
  const ritmoEsparsoLegitimo = (tsRaw, totalAlvo) => {
    if (!totalAlvo || totalAlvo < 3) return false;
    const list = Array.isArray(tsRaw) ? tsRaw : [];
    const validos = list.map(Number).filter(t => Number.isFinite(t) && t > 0);
    if (validos.length < 3 || validos.length < Math.ceil(totalAlvo * 0.9)) return false;
    if (new Set(validos).size < Math.ceil(validos.length * 0.9)) return false;
    const ord = [...validos].sort((a, b) => a - b);
    const span = ord[ord.length - 1] - ord[0];
    if (span < Math.max(48 * 3600 * 1000, (ord.length - 1) * 7 * 3600 * 1000)) return false;
    for (let i = 0, j = 0; i < ord.length; i++) {
      while (ord[i] - ord[j] >= 24 * 3600 * 1000) j++;
      if (i - j + 1 > 3) return false;
    }
    return true;
  };

  /* Perda coberta por tombstones + os horarios deles: o ritmo das
     exclusoes distingue limpeza legitima de fatia salami. */
  const perdaInfo = (secao, baseObj, alvoObj, car, baseDados, alvoDados) => {
    const vazio = {coberto: false, perdidos: 0, ts: [], perdidosDetalhe: []};
    if (!car || typeof car !== 'object') return vazio;
    let perdidos = [], chaveDe = null, chaveReadicaoDe = null;
    if (secao === 'novos' || secao === 'colecoes') {
      const idsAlvo = syncEntidades(alvoDados, secao);
      perdidos = [...syncEntidades(baseDados, secao)].filter(id => !idsAlvo.has(id));
      chaveDe = id => `${secao}|${id}|__excluido`;
      chaveReadicaoDe = id => `${secao}|${id}|__adicionado`;
    } else if (secao === 'edicoes' || secao === 'capas') {
      const bMap = (baseObj && typeof baseObj === 'object' && !Array.isArray(baseObj)) ? baseObj : {};
      const aMap = (alvoObj && typeof alvoObj === 'object' && !Array.isArray(alvoObj)) ? alvoObj : {};
      /* Só tombstone do item prova exclusão em massa: carimbo histórico
         de campo NÃO cobre — era o furo do CRIT-1. Remocao pequena
         (capa/edicao unica, item continua) aceita o carimbo proprio. */
      perdidos = Object.keys(bMap).filter(k => !Object.hasOwn(aMap, k));
      chaveDe = k => `novos|${k}|__excluido`;
      chaveReadicaoDe = k => `novos|${k}|__adicionado`;
      if (perdidos.length && perdidos.length <= 2) {
        const tsPequenos = perdidos.map(k => {
          const tomb = Number(car[chaveDe(k)]) || 0;
          const readicao = Number(car[chaveReadicaoDe(k)]) || 0;
          if (tomb > 0 && tomb > readicao) return tomb;
          const prefixo = `${secao}|${k}|`;
          let maior = 0;
          for (const [c, ts] of Object.entries(car)) {
            if (c.startsWith(prefixo)) maior = Math.max(maior, Number(ts) || 0);
          }
          return maior > readicao ? maior : 0;
        });
        const detalhes = perdidos.map((k, idx) => ({id: k,
          readicao: Number(car[chaveReadicaoDe(k)]) || 0, ts: tsPequenos[idx] || 0}));
        const validos = tsPequenos.filter(t => t > 0);
        return {coberto: validos.length === perdidos.length, perdidos: perdidos.length,
          ts: validos, perdidosDetalhe: detalhes};
      }
      perdidos = perdidos.filter(k => !syncEntidades(alvoDados, 'novos').has(k));
    } else if (secao === 'perfil' || secao === 'fontes') {
      const bMap = (baseObj && typeof baseObj === 'object' && !Array.isArray(baseObj)) ? baseObj : {};
      const aMap = (alvoObj && typeof alvoObj === 'object' && !Array.isArray(alvoObj)) ? alvoObj : {};
      /* Submapa/array zerado expande pros membros: perfil{coresAbas:{}}
         perdia 10 cores mas o detalhe vinha vazio (a chave existia) e o
         marcador de import/destrave era ignorado -> destrave falso. */
      perdidos = [];
      for (const [k, vBase] of Object.entries(bMap)) {
        const vAlvo = Object.hasOwn(aMap, k) ? aMap[k] : undefined;
        if (vBase && typeof vBase === 'object' && !Array.isArray(vBase)) {
          const subAlvo = (vAlvo && typeof vAlvo === 'object' && !Array.isArray(vAlvo)) ? vAlvo : {};
          for (const subK of Object.keys(vBase)) {
            if (!Object.hasOwn(subAlvo, subK)) perdidos.push(k + '.' + subK);
          }
        } else if (Array.isArray(vBase)) {
          const membrosAlvo = new Set((Array.isArray(vAlvo) ? vAlvo : []).map(x =>
            (x && typeof x === 'object') ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x)) : String(x)));
          vBase.forEach(x => {
            const mid = (x && typeof x === 'object') ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x)) : String(x);
            if (!membrosAlvo.has(mid)) perdidos.push(k + '.' + mid);
          });
        } else if (!Object.hasOwn(aMap, k)) {
          perdidos.push(k);
        }
      }
      chaveDe = k => {
        const ponto = k.indexOf('.');
        return ponto > 0 ? `${secao}||${k.slice(0, ponto)}` : `${secao}||${k}`;
      };
    } else return vazio;
    if (!perdidos.length) return vazio;
    const detalhes = perdidos.map(id => {
      const ck = chaveDe(id);
      let tomb = Object.hasOwn(car, ck) ? Number(car[ck]) : 0;
      if ((secao === 'perfil' || secao === 'fontes') && id.includes('.')) {
        const tsSub = Number(car[`${secao}||${id}`]) || 0;
        if (tsSub > 0) tomb = tsSub;
      }
      const readicao = chaveReadicaoDe ? (Number(car[chaveReadicaoDe(id)]) || 0) : 0;
      let tsEf = (Number.isFinite(tomb) && tomb > readicao) ? tomb : 0;
      if (!tsEf && (secao === 'edicoes' || secao === 'capas')) {
        const marcSec = Number(car[`guarda|${secao}|__destrave`]) || 0;
        const tsCampoSec = Object.hasOwn(car, `${secao}|${id}|`) ? Number(car[`${secao}|${id}|`]) : 0;
        if (marcSec > 0 && Number.isFinite(tsCampoSec) && tsCampoSec > readicao
            && tsCampoSec >= marcSec - 1000 && tsCampoSec <= marcSec + 1000) tsEf = tsCampoSec;
      }
      return {id, readicao, ts: tsEf};
    });
    const ts = detalhes.map(d => d.ts).filter(t => t > 0);
    return {coberto: ts.length >= Math.ceil(perdidos.length * 0.8),
      perdidos: perdidos.length, ts, perdidosDetalhe: detalhes};
  };
  /* Analise por lado considerando cobertura EXATA por ID (com ou sem marcador:
     sem marcador, 80 com tombstone + 20 sem tombstone avalia os 20 descobertos
     em vez de zerar em silencio pela regra dos 80%). */
  const filtrarNaoCobertosMarcador = (chavePico, info, car) => {
    if (!info || !info.perdidosDetalhe || !info.perdidosDetalhe.length) {
      return {cobertos: 0, cobertosIds: [], detalhe: [], ts: [], cobertoEf: false, marcador: 0};
    }
    const marcador = car && typeof car === 'object'
      ? Number(car[`guarda|${chavePico}|__destrave`]) || 0 : 0;
    const det = info.perdidosDetalhe;
    if (marcador > 0) {
      const cobMarc = det.filter(d => d.ts > 0 && d.ts <= marcador + 1000);
      const naoCob = det.filter(d => !(d.ts > 0 && d.ts <= marcador + 1000));
      const tsNao = naoCob.map(d => d.ts).filter(t => t > 0);
      return {cobertos: cobMarc.length, cobertosIds: cobMarc.map(d => d.id), detalhe: naoCob, ts: tsNao, cobertoEf: naoCob.length === 0, marcador};
    }
    const cobTomb = det.filter(d => d.ts > 0);
    const semTs = det.filter(d => !(d.ts > 0));
    if (semTs.length > 0) {
      return {cobertos: cobTomb.length, cobertosIds: [], detalhe: semTs, ts: cobTomb.map(d => d.ts), cobertoEf: false, marcador: 0};
    }
    return {cobertos: 0, cobertosIds: [], detalhe: det, ts: det.map(d => d.ts).filter(t => t > 0), cobertoEf: det.length > 0, marcador: 0};
  };
  const carimbosCobremPerda = (secao, baseObj, alvoObj, car, baseDados, alvoDados) =>
    perdaInfo(secao, baseObj, alvoObj, car, baseDados, alvoDados).coberto;
  const reancoraLegitimo = (chavePico, picoEf, qBEf, qAlvo, naoInfo, car) => {
    if (!naoInfo) return false;
    if (naoInfo.marcador > 0 && naoInfo.cobertos > 0 && naoInfo.detalhe.length === 0) return true;
    if (!naoInfo.cobertoEf || qAlvo >= qBEf) return false;
    return ritmoEsparsoLegitimo(naoInfo.ts, naoInfo.detalhe.length);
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
    const infoL = cBase && !locCorrupt ? perdaInfo(secao, base?.[secao], local?.[secao], carL, base, local) : null;
    const infoR = cBase ? perdaInfo(secao, base?.[secao], remoto?.[secao], carR, base, remoto) : null;
    const naoL = filtrarNaoCobertosMarcador(secao, infoL, carL);
    const naoR = filtrarNaoCobertosMarcador(secao, infoR, carR);
    const cobL = !!(naoL && naoL.cobertoEf);
    const cobR = !!(naoR && naoR.cobertoEf);
    const qBL = Math.max(0, qB - (naoL ? naoL.cobertos : 0));
    const qBR = Math.max(0, qB - (naoR ? naoR.cobertos : 0));
    const picoL = Math.max(qBL, pico - (naoL ? naoL.cobertos : 0));
    const picoR = Math.max(qBR, pico - (naoR ? naoR.cobertos : 0));
    const legitL = reancoraLegitimo(secao, picoL, qBL, qL, naoL, carL);
    const legitR = reancoraLegitimo(secao, picoR, qBR, qR, naoR, carR);
    /* Ambos zerados com base cheia: sem cobertura dos dois lados, a base
       restaura (a mescla sozinha trataria como exclusão dos dois). */
    if (cBase && qB >= 1 && qL === 0 && qR === 0 && !(cobL || cobR)) {
      alertas.push({secao, lado: 'ambos', qtdBase: qB, qtdLocal: 0, qtdRemoto: 0, pico});
      restaurar[secao] = syncClone(base[secao]);
      if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes' || secao === 'novos') ? [] : {};
      picos[secao] = pico;
      continue;
    }
    const idsPresentesSecao = () => {
      const porLado = [];
      for (const dados of [local, remoto]) {
        const presentes = new Set();
        if (secao === 'novos' || secao === 'colecoes') {
          syncEntidades(dados, secao).forEach(id => presentes.add(id));
        } else if (secao === 'edicoes' || secao === 'capas') {
          Object.keys((dados?.[secao] && typeof dados[secao] === 'object') ? dados[secao] : {})
            .forEach(id => presentes.add(id));
        } else {
          const obj = (dados?.[secao] && typeof dados[secao] === 'object' && !Array.isArray(dados[secao]))
            ? dados[secao] : {};
          for (const [k, v] of Object.entries(obj)) {
            if (v && typeof v === 'object' && !Array.isArray(v)) {
              Object.keys(v).forEach(subK => presentes.add(k + '.' + subK));
            } else if (Array.isArray(v)) {
              v.forEach(x => presentes.add(k + '.' + ((x && typeof x === 'object')
                ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x))
                : String(x))));
            } else presentes.add(k);
          }
        }
        porLado.push(presentes);
      }
      return new Set([...porLado[0]].filter(id => porLado[1].has(id)));
    };
    const presentesSecao = cBase ? idsPresentesSecao() : new Set();
    /* Readicionado sai do acumulador: sem isso o #comb#ids (e o por-lado)
       guardava IDs que voltaram e gerava prompt falso sem saida. */
    const podarContadosPresentes = (chaveIds, prefixo) => {
      const contados = contadosDe(chaveIds);
      if (!contados.size) return contados;
      presentesSecao.forEach(id => {
        const readicoes = [0,
          Number(carL[`novos|${id}|__adicionado`]) || 0,
          Number(carR[`novos|${id}|__adicionado`]) || 0];
        readicoes.forEach(r => contados.delete(assinaturaPerdido(`${prefixo}|${id}|${r}`)));
      });
      if (contados.size) picos[chaveIds] = [...contados].join(',');
      else delete picos[chaveIds];
      return contados;
    };
    const avaliarAcumLado = (ladoPref, nao, infoBruta, qBEf, picoEf, legitPasso, qAlvo, qOutro, car, forceZero) => {
      const chPerd = `${secao}#${ladoPref}#perdidos`;
      const chIds = `${secao}#${ladoPref}#perdidosIds`;
      const chAnc = `${secao}#${ladoPref}#ancora`;
      const chTs = `${secao}#${ladoPref}#ts`;
      const limparLado = () => { delete picos[chPerd]; delete picos[chIds]; delete picos[chAnc]; delete picos[chTs]; };
      if (!cBase) return {queda: false, legit: false, coberto: false, qAlvo, limparLado};
      const contadosPodados = podarContadosPresentes(chIds, `${secao}:${ladoPref}`);
      let perdAcum = picos[chPerd] || 0;
      if (contadosPodados.size > 0) perdAcum = Math.min(perdAcum, contadosPodados.size);
      else if (perdAcum > 0 && picos[chIds] === undefined && presentesSecao.size >= qB && qB > 0
          && nao.detalhe.length === 0) perdAcum = 0;
      /* Ancora nasce pequena e SOBE com a secao (nunca desce): biblioteca
         que cresceu nao alerta pela ancora velha. */
      const ancoraAcum = Math.max(picos[chAnc] || 0, picoEf);
      const infoEf = legitPasso ? null : {perdidosDetalhe: nao.detalhe};
      const acumInfo = perdidosNovos(chIds, perdAcum, infoEf ? [infoEf] : [], `${secao}:${ladoPref}`);
      const perdidosEfetivos = perdAcum + acumInfo.novos;
      const tsAcum = [...lerTsLista(chTs), ...acumInfo.novasTs];
      const legitAcum = !legitPasso && perdidosEfetivos >= 3 && ritmoEsparsoLegitimo(tsAcum, perdidosEfetivos);
      const legit = legitPasso || legitAcum;
      const temNaoCobPosMarc = nao.marcador > 0 && nao.cobertos > 0 && nao.detalhe.length > 0;
      const cobPasso = temNaoCobPosMarc && !ritmoEsparsoLegitimo(nao.ts, nao.detalhe.length) ? false : nao.cobertoEf;
      const churn = !legit && ['novos', 'edicoes', 'capas', 'colecoes'].includes(secao)
        && nao.detalhe.length >= 3 && nao.detalhe.length >= Math.ceil(qBEf / 2)
        && qAlvo > Math.floor(qBEf / 2) && qBEf >= 4;
      const churnAcum = !legit && ['novos', 'edicoes', 'capas', 'colecoes'].includes(secao)
        && nao.detalhe.length >= 1 && ancoraAcum >= 8
        && perdidosEfetivos >= Math.ceil(ancoraAcum / 2)
        && qAlvo > Math.floor(qBEf / 2);
      const perdaComMarcador = temNaoCobPosMarc && (qAlvo === 0
        || (nao.detalhe.length >= 2 && nao.detalhe.length >= Math.ceil(qBEf / 2)));
      const queda = ehQuedaPasso(secao, qBEf, qAlvo, qOutro, cobPasso, forceZero)
        || perdaComMarcador
        || (!forceZero && !legit && ehQuedaPico(picoEf, qBEf, qAlvo, qOutro))
        || churn || churnAcum;
      return {queda, legit, acumInfo, perdAcum, perdidosEfetivos, tsAcum, picoEf, chPerd, chIds, chAnc, chTs, limparLado};
    };
    const avL = avaliarAcumLado('l', naoL, infoL, qBL, picoL, legitL, qL, qR, carL, locCorrupt);
    const avR = avaliarAcumLado('r', naoR, infoR, qBR, picoR, legitR, qR, qL, carR, false);
    /* Combinado (entidades, incl. perfil/fontes): perdas disjuntas dos dois
       lados somam contra a ancora (>=75%: 49+49/38+38 alertam, 25+25 livre).
       Lado legitimo (ritmo/marcador) NAO imuniza o outro: com perda total
       alta e descoberta >= metade do que restou apos o legitimo, alerta
       parcial — restaura so o descoberto, legitimo nao ressuscita. */
    let combinadoAlertou = false;
    let combinadoDestravado = false;
    if (cBase) {
      const chCombIds = `${secao}#comb#ids`, chCombAnc = `${secao}#comb#anc`;
      const chCombLegit = `${secao}#comb#leg#ids`;
      const perdasL = (infoL?.perdidosDetalhe || []);
      const perdasR = (infoR?.perdidosDetalhe || []);
      const legitIdsL = new Set(avL.legit ? perdasL.map(d => d.id) : (naoL.cobertosIds || []));
      const legitIdsR = new Set(avR.legit ? perdasR.map(d => d.id) : (naoR.cobertosIds || []));
      const legitUnion = new Set([...legitIdsL, ...legitIdsR]);
      const descobertaDet = new Map();
      for (const d of [...perdasL, ...perdasR]) {
        if (!legitUnion.has(d.id)) descobertaDet.set(d.id, d);
      }
      const descobertaL = perdasL.some(d => descobertaDet.has(d.id));
      const descobertaR = perdasR.some(d => descobertaDet.has(d.id));
      const contadosDesc = podarContadosPresentes(chCombIds, `${secao}:comb`);
      const contadosLegit = podarContadosPresentes(chCombLegit, `${secao}:combleg`);
      const combAnc = Math.max(picos[chCombAnc] || 0, pico, qB);
      const assinDescAtual = new Set([...descobertaDet.values()].map(d =>
        assinaturaPerdido(`${secao}:comb|${d.id}|${d.readicao || 0}`)));
      const detPorId = new Map([...perdasL, ...perdasR].map(d => [d.id, d]));
      const assinLegitAtual = new Set([...legitUnion].map(id =>
        assinaturaPerdido(`${secao}:combleg|${id}|${detPorId.get(id)?.readicao || 0}`)));
      const descobertaEfetiva = new Set([...contadosDesc, ...assinDescAtual]).size;
      const legitEfetivo = new Set([...contadosLegit, ...assinLegitAtual]).size;
      const totalEfetivo = descobertaEfetiva + legitEfetivo;
      const sequencialCruzado = (legitIdsL.size > 0 && descobertaR) || (legitIdsR.size > 0 && descobertaL)
        || contadosLegit.size > 0;
      const sequencial = sequencialCruzado && legitEfetivo > 0
        && descobertaEfetiva >= Math.max(3, Math.ceil(Math.max(1, combAnc - legitEfetivo) / 2));
      const deveAlertarComb = combAnc >= 8 && descobertaEfetiva > 0
        && totalEfetivo >= Math.ceil(combAnc * 0.75)
        && (((descobertaL && descobertaR) && !avL.queda && !avR.queda) || sequencial
          || (contadosDesc.size > 0 && (descobertaL || descobertaR) && !avL.queda && !avR.queda));
      if (destraveCombinado.has(secao) && (descobertaDet.size || legitUnion.size)) {
        /* Destrave confirmado pelo Pedro no recebimento: aceita o combinado,
           limpa acumuladores e reancora no que restou (sem loop). */
        combinadoDestravado = true;
        delete picos[chCombIds]; delete picos[chCombLegit]; delete picos[chCombAnc];
        avL.limparLado(); avR.limparLado();
        const restante = Math.max(0, qB - new Set([...perdasL, ...perdasR].map(d => d.id)).size);
        if (restante > 0) picos[secao] = restante; else delete picos[secao];
      } else if (deveAlertarComb && !(avL.queda && avR.queda)) {
        combinadoAlertou = true;
        const idsDescoberta = [...descobertaDet.keys()];
        const idsLegit = [...legitUnion];
        alertas.push({secao, lado: 'ambos', combinado: true, destraveKey: secao,
          qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico,
          caminhos: idsDescoberta.map(id => `${secao}|${id}|`),
          idsDescoberta, idsLegit});
        if (idsLegit.length && idsDescoberta.length && baseSeguro) {
          /* Protecao parcial: base segura sem os legitimos; o chamador
             restaura os descobertos e aceita os legitimos apos a mescla. */
          restaurarEntidades[secao] = idsDescoberta;
          aceitarEntidades[secao] = idsLegit;
          const baseSec = syncClone(base[secao]);
          if (secao === 'novos' || secao === 'colecoes') {
            const legitSet = new Set(idsLegit);
            baseSeguro[secao] = (Array.isArray(baseSec) ? baseSec : []).filter(item =>
              !legitSet.has(String(Object.hasOwn(item || {}, 'key') ? item.key : item?.id)));
          } else if (baseSec && typeof baseSec === 'object') {
            for (const id of idsLegit) {
              if (secao === 'perfil' || secao === 'fontes') {
                const ponto = id.indexOf('.');
                if (ponto > 0) {
                  const pai = id.slice(0, ponto), sub = id.slice(ponto + 1);
                  if (Array.isArray(baseSec[pai])) {
                    baseSec[pai] = baseSec[pai].filter(x =>
                      String((x && typeof x === 'object')
                        ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x))
                        : x) !== sub);
                  } else if (baseSec[pai] && typeof baseSec[pai] === 'object') delete baseSec[pai][sub];
                } else delete baseSec[id];
              } else delete baseSec[id];
            }
            baseSeguro[secao] = baseSec;
          }
        } else {
          if (secao === 'novos') baseSeguro = null;
          else if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes') ? [] : {};
        }
        picos[secao] = pico;
        picos[chCombAnc] = combAnc;
        if (assinDescAtual.size) gravarContados(chCombIds, contadosDesc, assinDescAtual);
        if (assinLegitAtual.size) gravarContados(chCombLegit, contadosLegit, assinLegitAtual);
      } else {
        if (assinDescAtual.size || assinLegitAtual.size) {
          picos[chCombAnc] = combAnc;
          if (assinDescAtual.size) gravarContados(chCombIds, contadosDesc, assinDescAtual);
          if (assinLegitAtual.size) gravarContados(chCombLegit, contadosLegit, assinLegitAtual);
        } else if (!contadosDesc.size && !contadosLegit.size) {
          delete picos[chCombAnc];
        }
      }
    }
    if (combinadoDestravado) continue;
    if (!combinadoAlertou && (avL.queda || avR.queda)) {
      alertas.push({secao, lado: avL.queda ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
      if (secao === 'novos') baseSeguro = null;
      else if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes') ? [] : {};
      picos[secao] = pico;
      continue;
    }
    if (combinadoAlertou) continue;
    if (!cBase && ((qL >= 2 && qR === 0 && cRem.novos === 0 && cRem.edicoes === 0))) {
      alertas.push({secao, lado: 'remoto', qtdBase: 0, qtdLocal: qL, qtdRemoto: qR});
    }
    /* Ritmo de UM lado so limpa o acumulador daquele lado; o acumulador do
       outro lado permanece vivo e o pico reancora soh quando nao ha perda no outro. */
    if (cBase && avL.legit) avL.limparLado();
    if (cBase && avR.legit) avR.limparLado();
    const outroTemPerda = (avL.legit && avR.perdidosEfetivos > 0) || (avR.legit && avL.perdidosEfetivos > 0);
    if (cBase && (avL.legit || avR.legit) && !outroTemPerda) {
      const alvoCoberto = (avL.legit && avR.legit) ? Math.min(qL, qR) : (avL.legit ? qL : qR);
      if (alvoCoberto > 0) picos[secao] = alvoCoberto; else delete picos[secao];
    } else {
      const novoPico = Math.max(pico, qL, qR);
      if (novoPico > 0) picos[secao] = novoPico;
    }
    for (const av of [avL, avR]) {
      if (cBase && !av.legit && av.acumInfo && av.acumInfo.atuais.size) {
        if (av.acumInfo.novos > 0) picos[av.chAnc] = Math.max(picos[av.chAnc] || 0, av.picoEf);
        if (av.perdidosEfetivos > 0) picos[av.chPerd] = av.perdidosEfetivos;
        gravarContados(av.chIds, av.acumInfo.contados, av.acumInfo.atuais);
        if (av.tsAcum.length) gravarTsLista(av.chTs, av.tsAcum);
      }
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
    const cfgPerdaInfo = (sub, alvoCfg, car) => {
      const vazio = {coberto: false, perdidos: 0, ts: [], perdidosDetalhe: []};
      if (!car || typeof car !== 'object' || !baseCfgSeguro) return vazio;
      const idsAlvo = idsSubCfg(alvoCfg, sub);
      const perdidos = [...idsSubCfg(baseCfgSeguro, sub)].filter(id => !idsAlvo.has(id));
      if (!perdidos.length) return vazio;
      /* Mesma recencia dos dados: tombstone so cobre se for mais novo
         que o carimbo de readicao da marca (conquistasCfg.sub|id). */
      const detalhes = perdidos.map(id => {
        const ck = `conquistasCfg.${sub}|${id}|__excluido`;
        const tomb = Object.hasOwn(car, ck) ? Number(car[ck]) : 0;
        const readicao = Number(car[`conquistasCfg.${sub}|${id}`]) || 0;
        return {id, readicao, ts: (Number.isFinite(tomb) && tomb > readicao) ? tomb : 0};
      });
      const ts = detalhes.map(d => d.ts).filter(t => t > 0);
      return {coberto: ts.length >= Math.ceil(perdidos.length * 0.8),
        perdidos: perdidos.length, ts, perdidosDetalhe: detalhes};
    };
    const cfgCoberta = (sub, alvoCfg, car) => {
      const info = cfgPerdaInfo(sub, alvoCfg, car);
      const f = filtrarNaoCobertosMarcador(`conquistasCfg.${sub}`, info, car);
      return !info.perdidos ? true : f.cobertoEf;
    };
    const subsCfg = ['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners'];
    const totLocCoberto = !!sB && !cfgCorrupt && subsCfg.every(sub => sB[sub] === 0 || cfgCoberta(sub, opts.localCfg, carL));
    const totRemCoberto = !!sB && subsCfg.every(sub => sB[sub] === 0 || cfgCoberta(sub, opts.remotoCfg, carR));

    if (totB >= 1 && totL === 0 && totR === 0 && !(totLocCoberto || totRemCoberto)) {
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
        const infoCfgL = !cfgCorrupt ? cfgPerdaInfo(sub, opts.localCfg, carL) : null;
        const infoCfgR = cfgPerdaInfo(sub, opts.remotoCfg, carR);
        const naoCfgL = filtrarNaoCobertosMarcador(chavePico, infoCfgL, carL);
        const naoCfgR = filtrarNaoCobertosMarcador(chavePico, infoCfgR, carR);
        if (qB >= 1 && qL === 0 && qR === 0 && !(naoCfgL.cobertoEf || naoCfgR.cobertoEf)) {
          alertas.push({secao: chavePico, lado: 'ambos', qtdBase: qB, qtdLocal: 0, qtdRemoto: 0, pico});
          if (!restaurarCfg) restaurarCfg = {};
          restaurarCfg[sub] = syncClone(opts.baseCfg[sub]);
          baseCfgSeguro[sub] = (sub === 'ocultos' || sub === 'removidos') ? [] : {};
          picos[chavePico] = pico;
          continue;
        }
        const qBL = Math.max(0, qB - naoCfgL.cobertos);
        const qBR = Math.max(0, qB - naoCfgR.cobertos);
        const picoL = Math.max(qBL, pico - naoCfgL.cobertos);
        const picoR = Math.max(qBR, pico - naoCfgR.cobertos);
        const legitCfgL = reancoraLegitimo(chavePico, picoL, qBL, qL, naoCfgL, carL);
        const legitCfgR = reancoraLegitimo(chavePico, picoR, qBR, qR, naoCfgR, carR);
        const avaliarCfgLado = (ladoPref, nao, qBEf, picoEf, legitPasso, qAlvo, qOutro, forceZero) => {
          const chPerd = `${chavePico}#${ladoPref}#perdidos`;
          const chIds = `${chavePico}#${ladoPref}#perdidosIds`;
          const chAnc = `${chavePico}#${ladoPref}#ancora`;
          const chTs = `${chavePico}#${ladoPref}#ts`;
          const limparLado = () => { delete picos[chPerd]; delete picos[chIds]; delete picos[chAnc]; delete picos[chTs]; };
          const idsRemCfg = idsSubCfg(opts.remotoCfg, sub);
          const presentesCfg = new Set([...idsSubCfg(opts.localCfg, sub)].filter(id => idsRemCfg.has(id)));
          const contadosCfg = contadosDe(chIds);
          presentesCfg.forEach(id => [0,
            Number(carL[`conquistasCfg.${sub}|${id}`]) || 0,
            Number(carR[`conquistasCfg.${sub}|${id}`]) || 0]
            .forEach(r => contadosCfg.delete(assinaturaPerdido(`${chavePico}:${ladoPref}|${id}|${r}`))));
          if (contadosCfg.size) picos[chIds] = [...contadosCfg].join(','); else delete picos[chIds];
          let perdAcum = picos[chPerd] || 0;
          if (contadosCfg.size > 0) perdAcum = Math.min(perdAcum, contadosCfg.size);
          const ancoraCfg = Math.max(picos[chAnc] || 0, picoEf);
          const infoEf = legitPasso ? null : {perdidosDetalhe: nao.detalhe};
          const acumInfo = perdidosNovos(chIds, perdAcum, infoEf ? [infoEf] : [], `${chavePico}:${ladoPref}`);
          const perdEf = perdAcum + acumInfo.novos;
          const tsAcum = [...lerTsLista(chTs), ...acumInfo.novasTs];
          const legitAcum = !legitPasso && perdEf >= 3 && ritmoEsparsoLegitimo(tsAcum, perdEf);
          const legit = legitPasso || legitAcum;
          const temNaoCobPosMarc = nao.marcador > 0 && nao.cobertos > 0 && nao.detalhe.length > 0;
          const cobEf = temNaoCobPosMarc && !ritmoEsparsoLegitimo(nao.ts, nao.detalhe.length) ? false : nao.cobertoEf;
          const churnCfg = !legit && nao.detalhe.length >= 1 && qBEf >= 4
            && ((nao.detalhe.length >= 3 && nao.detalhe.length >= Math.ceil(qBEf / 2))
              || (ancoraCfg >= 8 && perdEf >= Math.ceil(ancoraCfg / 2)))
            && qAlvo > Math.floor(qBEf / 2);
          const zeroQueda = qOutro >= 1 && qAlvo === 0 && qBEf >= 1
            && (forceZero || !cfgEditado || qBEf >= 2 || temNaoCobPosMarc) && !cobEf;
          const passoQueda = qOutro >= 1 && (qAlvo === 0 ? zeroQueda : ehQuedaPasso(sub, qBEf, qAlvo, qOutro, cobEf, forceZero));
          const queda = passoQueda
            || (temNaoCobPosMarc && (qAlvo === 0 || (nao.detalhe.length >= 2 && nao.detalhe.length >= Math.ceil(qBEf / 2))))
            || (!legit && ehQuedaPico(picoEf, qBEf, qAlvo, qOutro))
            || churnCfg;
          return {queda, legit, acumInfo, perdAcum, perdEf, tsAcum, picoEf, chPerd, chIds, chAnc, chTs, limparLado};
        };
        const avCfgL = avaliarCfgLado('l', naoCfgL, qBL, picoL, legitCfgL, qL, qR, cfgCorrupt);
        const avCfgR = avaliarCfgLado('r', naoCfgR, qBR, picoR, legitCfgR, qR, qL, false);
        const chCombIds = `${chavePico}#comb#ids`, chCombAnc = `${chavePico}#comb#anc`;
        const chCombLegit = `${chavePico}#comb#leg#ids`;
        const perdasCfgL = infoCfgL?.perdidosDetalhe || [];
        const perdasCfgR = infoCfgR?.perdidosDetalhe || [];
        const legitCfgUnion = new Set([
          ...(avCfgL.legit ? perdasCfgL.map(d => d.id) : (naoCfgL.cobertosIds || [])),
          ...(avCfgR.legit ? perdasCfgR.map(d => d.id) : (naoCfgR.cobertosIds || []))]);
        const descobertaCfgDet = new Map();
        for (const d of [...perdasCfgL, ...perdasCfgR]) {
          if (!legitCfgUnion.has(d.id)) descobertaCfgDet.set(d.id, d);
        }
        const idsRemCfgComb = idsSubCfg(opts.remotoCfg, sub);
        const presentesCfgComb = new Set([...idsSubCfg(opts.localCfg, sub)].filter(id => idsRemCfgComb.has(id)));
        const podarCfgComb = (chaveIds, prefixo) => {
          const contados = contadosDe(chaveIds);
          presentesCfgComb.forEach(id => [0,
            Number(carL[`conquistasCfg.${sub}|${id}`]) || 0,
            Number(carR[`conquistasCfg.${sub}|${id}`]) || 0]
            .forEach(r => contados.delete(assinaturaPerdido(`${prefixo}|${id}|${r}`))));
          if (contados.size) picos[chaveIds] = [...contados].join(','); else delete picos[chaveIds];
          return contados;
        };
        const contadosDescCfg = podarCfgComb(chCombIds, `${chavePico}:comb`);
        const contadosLegitCfg = podarCfgComb(chCombLegit, `${chavePico}:combleg`);
        const combAnc = Math.max(picos[chCombAnc] || 0, pico, qB);
        const assinDescCfg = new Set([...descobertaCfgDet.values()].map(d =>
          assinaturaPerdido(`${chavePico}:comb|${d.id}|${d.readicao || 0}`)));
        const detCfgPorId = new Map([...perdasCfgL, ...perdasCfgR].map(d => [d.id, d]));
        const assinLegitCfg = new Set([...legitCfgUnion].map(id =>
          assinaturaPerdido(`${chavePico}:combleg|${id}|${detCfgPorId.get(id)?.readicao || 0}`)));
        const descobertaEfCfg = new Set([...contadosDescCfg, ...assinDescCfg]).size;
        const legitEfCfg = new Set([...contadosLegitCfg, ...assinLegitCfg]).size;
        const legitCfgLIds = new Set(avCfgL.legit ? perdasCfgL.map(d => d.id) : (naoCfgL.cobertosIds || []));
        const legitCfgRIds = new Set(avCfgR.legit ? perdasCfgR.map(d => d.id) : (naoCfgR.cobertosIds || []));
        const sequencialCfg = ((legitCfgLIds.size > 0 && perdasCfgR.some(d => descobertaCfgDet.has(d.id)))
            || (legitCfgRIds.size > 0 && perdasCfgL.some(d => descobertaCfgDet.has(d.id)))
            || contadosLegitCfg.size > 0)
          && legitEfCfg > 0
          && descobertaEfCfg >= Math.max(3, Math.ceil(Math.max(1, combAnc - legitEfCfg) / 2));
        const deveAlertarCombCfg = combAnc >= 8 && descobertaEfCfg > 0
          && descobertaEfCfg + legitEfCfg >= Math.ceil(combAnc * 0.75)
          && (((perdasCfgL.some(d => descobertaCfgDet.has(d.id))
              && perdasCfgR.some(d => descobertaCfgDet.has(d.id))) && !avCfgL.queda && !avCfgR.queda)
            || sequencialCfg
            || (contadosDescCfg.size > 0 && !avCfgL.queda && !avCfgR.queda));
        if (destraveCombinado.has(chavePico) && (descobertaCfgDet.size || legitCfgUnion.size)) {
          delete picos[chCombIds]; delete picos[chCombLegit]; delete picos[chCombAnc];
          avCfgL.limparLado(); avCfgR.limparLado();
          const restanteCfg = Math.max(0, qB - new Set([...perdasCfgL, ...perdasCfgR].map(d => d.id)).size);
          if (restanteCfg > 0) picos[chavePico] = restanteCfg; else delete picos[chavePico];
        } else if (deveAlertarCombCfg && !(avCfgL.queda && avCfgR.queda)) {
          alertas.push({secao: chavePico, lado: 'ambos', combinado: true, destraveKey: chavePico,
            qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico,
            caminhos: [...descobertaCfgDet.keys()].map(id => `${chavePico}|${id}|`),
            idsDescoberta: [...descobertaCfgDet.keys()], idsLegit: [...legitCfgUnion]});
          if (!restaurarCfg) restaurarCfg = {};
          restaurarCfg[sub] = syncClone(opts.baseCfg[sub]);
          baseCfgSeguro[sub] = (sub === 'ocultos' || sub === 'removidos') ? [] : {};
          picos[chavePico] = pico;
          picos[chCombAnc] = combAnc;
          if (assinDescCfg.size) gravarContados(chCombIds, contadosDescCfg, assinDescCfg);
          if (assinLegitCfg.size) gravarContados(chCombLegit, contadosLegitCfg, assinLegitCfg);
        } else if (avCfgL.queda || avCfgR.queda) {
          alertas.push({secao: chavePico, lado: avCfgL.queda ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
          if (!restaurarCfg) restaurarCfg = {};
          restaurarCfg[sub] = syncClone(opts.baseCfg[sub]);
          baseCfgSeguro[sub] = sub === 'ocultos' ? [] : {};
          picos[chavePico] = pico;
        } else {
          if (assinDescCfg.size || assinLegitCfg.size) {
            picos[chCombAnc] = combAnc;
            if (assinDescCfg.size) gravarContados(chCombIds, contadosDescCfg, assinDescCfg);
            if (assinLegitCfg.size) gravarContados(chCombLegit, contadosLegitCfg, assinLegitCfg);
          } else if (!contadosDescCfg.size && !contadosLegitCfg.size) delete picos[chCombAnc];
            if (avCfgL.legit) avCfgL.limparLado();
            if (avCfgR.legit) avCfgR.limparLado();
            const outroCfgPerda = (avCfgL.legit && avCfgR.perdEf > 0) || (avCfgR.legit && avCfgL.perdEf > 0);
            if ((avCfgL.legit || avCfgR.legit) && !outroCfgPerda) {
              const alvoCoberto = (avCfgL.legit && avCfgR.legit) ? Math.min(qL, qR) : (avCfgL.legit ? qL : qR);
              if (alvoCoberto > 0) picos[chavePico] = alvoCoberto; else delete picos[chavePico];
            } else {
              const novoPico = Math.max(pico, qL, qR);
              if (novoPico > 0) picos[chavePico] = novoPico;
            }
            for (const av of [avCfgL, avCfgR]) {
              if (!av.legit && av.acumInfo.atuais.size) {
                if (av.acumInfo.novos > 0) picos[av.chAnc] = Math.max(picos[av.chAnc] || 0, av.picoEf);
                if (av.perdEf > 0) picos[av.chPerd] = av.perdEf;
                gravarContados(av.chIds, av.acumInfo.contados, av.acumInfo.atuais);
                if (av.tsAcum.length) gravarTsLista(av.chTs, av.tsAcum);
              }
            }
        }
      }
    }
  }

  /* Guarda de campos: a contagem de entidades nao enxerga esvaziar
     s/n de 100 edicoes, esvaziar uma colecao de 100 membros ou renomear
     100 titulos — as entidades continuam, o conteudo some/muda em
     massa. Por (secao, campo): se metade ou mais dos valores
     preenchidos na base mudaram/esvaziaram num passo (minimo 20, pra
     uso normal nunca tropecar), pede destrave como queda de entidade.
     Campo de entidade excluida nao conta (exclusao incremental legitima
     ja tem tombstone/ritmo proprios), membro de item excluido tambem
     nao. Mudanca um-a-um offline tem carimbos distintos com ritmo
     humano e nao trava; marcador de destrave confirmado cobre o outro
     aparelho. O chamador restaura os caminhos da base apos a mescla
     (restaurarCampos) quando o lado alertado e o remoto/corrompido. */
  if (base) {
    const preenchido = v => v !== null && v !== undefined && v !== '' && v !== false
      && !(Array.isArray(v) && v.length === 0)
      && !(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
    const mapaBase = syncAchatar(base);
    const idsBaseNovos = syncEntidades(base, 'novos');
    const basePorSecao = {edicoes: [], novos: [], colecoes: [], capas: [], perfil: [], fontes: []};
    mapaBase.forEach((valorBase, caminho) => {
      const [sec, entidade, campo] = syncSplitCaminho(caminho);
      if (Object.hasOwn(basePorSecao, sec) && campo !== 'key' && campo !== 'id' && campo !== 'adicionadoEm') {
        basePorSecao[sec].push([caminho, entidade, campo, valorBase]);
      }
    });
    const picosKeysAll = Object.keys(picos);
    const idsEntCache = new WeakMap();
    const idsSecCache = (obj, sec) => {
      let m = idsEntCache.get(obj);
      if (!m) { m = {}; idsEntCache.set(obj, m); }
      if (!Object.hasOwn(m, sec)) m[sec] = syncEntidades(obj, sec);
      return m[sec];
    };
    const precisaTodosCampo = (sec, campo) => {
      const suf = `${sec}.${campo}`;
      return !!(picos[`c:l:${suf}#ids`] || picos[`c:r:${suf}#ids`]
        || picos[`c:comb:${suf}#ids`] || picos[`c:comb:${suf}#leg#ids`]
        || picosKeysAll.some(k => (k.startsWith(`c:l:${sec}.`) || k.startsWith(`c:r:${sec}.`) || k.startsWith(`c:comb:${sec}.`)) && k.endsWith('#ids') && k.includes(campo)));
    };
    /* Combinado de campos por (secao,campo): acumulador proprio com ancora
       que sobe, poda de ids que voltaram ao normal e lado legitimo
       (lote/marcador/ritmo/convergente) sem imunizar o descoberto. */
    const avaliarCombinadoCampo = (chave, preenchidos, idsDescoberta, idsLegit, todosIds, descobertaAmbosLados, sequencialCruzado = false) => {
      const chIds = `c:comb:${chave}#ids`, chLegit = `c:comb:${chave}#leg#ids`, chAnc = `c:comb:${chave}#anc`;
      const ancora = Math.max(picos[chAnc] || 0, preenchidos || 0);
      const assin = ids => new Set(ids.map(idS => assinaturaPerdido(idS)));
      const assinDesc = assin(idsDescoberta), assinLegit = assin(idsLegit);
      const temPodar = !!(picos[chIds] || picos[chLegit]);
      const assinTodos = temPodar ? assin(todosIds) : null;
      const podar = chaveIds => {
        const contados = contadosDe(chaveIds);
        if (contados.size && assinTodos) {
          for (const sig of [...contados]) {
            if (!assinTodos.has(sig)) contados.delete(sig);
          }
          if (contados.size) picos[chaveIds] = [...contados].join(','); else delete picos[chaveIds];
        }
        return contados;
      };
      const contadosDesc = podar(chIds);
      const contadosLegit = podar(chLegit);
      if (destraveCombinado.has(chave)) {
        delete picos[chIds]; delete picos[chLegit]; delete picos[chAnc];
        return {alertar: false, destravado: true, ancora};
      }
      const descobertaEf = new Set([...contadosDesc, ...assinDesc]).size;
      const legitEf = new Set([...contadosLegit, ...assinLegit]).size;
      const sequencial = sequencialCruzado && legitEf > 0
        && descobertaEf >= Math.max(5, Math.ceil(Math.max(1, ancora - legitEf) / 2));
      const alertar = ancora >= 8 && descobertaEf > 0
        && descobertaEf + legitEf >= Math.ceil(ancora * 0.75)
        && (descobertaAmbosLados || sequencial || (contadosDesc.size > 0 && idsDescoberta.length > 0));
      if (idsDescoberta.length || idsLegit.length) {
        picos[chAnc] = ancora;
        if (assinDesc.size) gravarContados(chIds, contadosDesc, assinDesc);
        if (assinLegit.size) gravarContados(chLegit, contadosLegit, assinLegit);
      } else if (!contadosDesc.size && !contadosLegit.size) delete picos[chAnc];
      return {alertar, destravado: false, ancora, descobertaEf, legitEf};
    };
    const analisarCampos = (secao, alvo, mapaAlvo, car, lado) => {
      const vazioRet = {secao, lado, porCampo: new Map(), camposAlertados: [], caminhosObj: [],
        qtdBase: cBase ? cBase[secao] : 0, qtdLocal: cLoc[secao], qtdRemoto: cRem[secao]};
      if (!alvo || typeof alvo !== 'object') return vazioRet;
      const ladoPrefix = lado === 'remoto' ? 'r' : 'l';
      const idsAlvoNovos = idsSecCache(alvo, 'novos');
      const idsAlvoSecao = SYNC_SECOES_LISTA.includes(secao)
        ? idsSecCache(alvo, secao) : null;
      const porCampo = new Map();
      const campoInfo = campo => {
        if (!porCampo.has(campo)) porCampo.set(campo, {campo, preenchidos: 0, mudados: 0, caminhos: [], todosIds: [], _precTodos: precisaTodosCampo(secao, campo)});
        return porCampo.get(campo);
      };
      for (const [caminho, entidade, campo, valorBase] of (basePorSecao[secao] || [])) {
        if (idsAlvoSecao && !idsAlvoSecao.has(entidade)) continue; // entidade excluida
        if ((secao === 'edicoes' || secao === 'capas') && idsBaseNovos.has(entidade)
            && !idsAlvoNovos.has(entidade)) continue; // item excluido
        const valorAlvo = mapaAlvo.has(caminho) ? mapaAlvo.get(caminho) : undefined;
        if ((secao === 'perfil' || secao === 'fontes') && valorBase && typeof valorBase === 'object' && !Array.isArray(valorBase)) {
          const mapAlvo = (valorAlvo && typeof valorAlvo === 'object' && !Array.isArray(valorAlvo)) ? valorAlvo : {};
          const info = campoInfo(campo);
          for (const [subK, subVal] of Object.entries(valorBase)) {
            const subPreenchido = (secao === 'fontes' && campo === 'on') ? subVal === true : preenchido(subVal);
            if (!subPreenchido) continue;
            info.preenchidos++;
            if (info._precTodos) info.todosIds.push(`${secao}|${campo}|${subK}`);
            const valSubAlvo = Object.hasOwn(mapAlvo, subK) ? mapAlvo[subK] : undefined;
            const mudouSub = (secao === 'fontes' && campo === 'on') ? valSubAlvo !== true : !syncIgual(subVal, valSubAlvo);
            if (mudouSub) {
              info.mudados++;
              info.caminhos.push({caminho: `${secao}||${campo}.${subK}`, carimboKey: caminho, entidade: campo, campo: subK,
                valor: syncClone(subVal), valorAlvo: syncClone(valSubAlvo), peso: 1, idsList: [`${secao}|${campo}|${subK}`]});
            }
          }
          if (info.preenchidos > 0 && info.mudados >= info.preenchidos
              && Object.keys(mapAlvo).length === 0) info.zerouTudo = true;
          continue;
        }
        if (secao === 'colecoes' && campo === 'itens') {
          const membrosBase = Array.isArray(valorBase) ? valorBase.map(String) : [];
          const membrosAlvo = new Set((Array.isArray(valorAlvo) ? valorAlvo : []).map(String));
          const perdidos = membrosBase.filter(id => !membrosAlvo.has(id)
            && !(idsBaseNovos.has(id) && !idsAlvoNovos.has(id)));
          const info = campoInfo(campo);
          info.preenchidos += membrosBase.length;
          if (info._precTodos) info.todosIds.push(...membrosBase.map(mId => `${secao}|${campo}|${entidade}|${mId}`));
          info.mudados += perdidos.length;
          if (perdidos.length) {
            info.caminhos.push({caminho, entidade, campo, valor: syncClone(valorBase),
              valorAlvo: syncClone(valorAlvo), peso: perdidos.length,
              idsList: perdidos.map(mId => `${secao}|${campo}|${entidade}|${mId}`)});
          }
          continue;
        }
        /* Arrays-membros de perfil/fontes (fontes.ordem, perfil.top5/
           naoDuplicados): peso = membros perdidos, reordenar nao conta.
           Zerada alerta e restaura (antes peso 1, mescla adotava o zero). */
        if ((secao === 'perfil' || secao === 'fontes') && Array.isArray(valorBase)) {
          if (!valorBase.length) continue;
          const identidade = x => (x && typeof x === 'object') ? (Array.isArray(x.ids) ? `g${x.ids.length}:${x.ids[0]}:${x.ids[x.ids.length - 1]}` : JSON.stringify(x)) : String(x);
          const membrosAlvo = new Set((Array.isArray(valorAlvo) ? valorAlvo : []).map(identidade));
          const perdidos = valorBase.map(identidade).filter(mid => !membrosAlvo.has(mid));
          const info = campoInfo(campo);
          info.preenchidos += valorBase.length;
          if (info._precTodos) info.todosIds.push(...valorBase.map(x => `${secao}|${campo}|${identidade(x)}`));
          info.mudados += perdidos.length;
          if (perdidos.length >= valorBase.length) info.zerouTudo = true;
          if (perdidos.length) {
            info.caminhos.push({caminho, entidade, campo, valor: syncClone(valorBase),
              valorAlvo: syncClone(valorAlvo), peso: perdidos.length,
              idsList: perdidos.map(mid => `${secao}|${campo}|${mid}`)});
          }
          continue;
        }
        if (!preenchido(valorBase)) continue;
        const campoGrupo = (secao === 'capas' && !campo) ? '_capa' : campo;
        const info = campoInfo(campoGrupo);
        /* Escalar de perfil/fontes zerado (nome etc.): peso de queda, nao
           mudanca comum — zerar silencioso era o furo. Renomear segue peso 1. */
        const pesoEscalar = ((secao === 'perfil' || secao === 'fontes') && !preenchido(valorAlvo)) ? 3 : 1;
        info.preenchidos += pesoEscalar;
        if (info._precTodos) info.todosIds.push(`${secao}|${campoGrupo}|${entidade}`);
        if (!syncIgual(valorBase, valorAlvo)) {
          info.mudados += pesoEscalar;
          info.caminhos.push({caminho, entidade, campo, valor: syncClone(valorBase),
            valorAlvo: syncClone(valorAlvo), peso: pesoEscalar,
            idsList: [`${secao}|${campoGrupo}|${entidade}`]});
        }
      }
      const marcador = Number(car?.[`guarda|${secao}|__destrave`]) || 0;
      const temAlertaEntidade = alertas.some(a => a.secao === secao && (a.lado === lado || a.lado === 'ambos') && !a.campo);
      const fracPasso = temAlertaEntidade ? 0.4 : 0.5;
      const camposAlertados = [];
      for (const info of porCampo.values()) {
        const pref = `c:${ladoPrefix}:${secao}.${info.campo}`;
        const chMud = pref + '#mud', chIds = pref + '#ids', chAnc = pref + '#anc', chTs = pref + '#ts';
        const limparAcumCampo = () => {
          delete picos[chMud]; delete picos[chIds]; delete picos[chAnc]; delete picos[chTs];
          delete picos[pref + '#t0']; delete picos[pref + '#t1']; delete picos[pref + '#comTs'];
        };
        info.limparAcumCampo = limparAcumCampo;
        info.minCampo = (secao === 'perfil' || secao === 'fontes') ? 3 : 5;
        /* Prova de lote com escopo (status/tag/capas da UI) e janela: cobre
           s e os acompanhantes statusEm/platAuto*, tolera carimbo cunhado
           depois da prova (corrida/debounce), mas prova velha nao cobre
           mudanca nova muito depois dela. */
        const cobertoMarc = c => {
          const ck = c.carimboKey || c.caminho;
          const campoC = (secao === 'capas' && !c.campo) ? '_capa' : c.campo;
          const escopoLote = (secao === 'edicoes'
              && ['s', 'tags', 'statusEm', 'platAuto', 'platAutoAnterior', 'platAutoEm', 'platAutoK'].includes(campoC))
            || (secao === 'capas' && campoC === '_capa');
          if (escopoLote) {
            const candidatos = [c.caminho, ck];
            if (secao === 'edicoes' && campoC !== 's') candidatos.push(`edicoes|${c.entidade}|s`);
            for (const cand of candidatos) {
              const tsLote = Number(car?.['lote|' + cand]) || 0;
              if (!(tsLote > 0)) continue;
              const tsCarimbo = Number(car?.[ck]) || 0;
              const JANELA_LOTE = 10 * 60 * 1000;
              if (!tsCarimbo || (tsLote >= tsCarimbo - JANELA_LOTE && tsLote <= tsCarimbo + 7 * 24 * 3600 * 1000)) return true;
              if (campoC === 'statusEm' && Number(c.valorAlvo) >= tsLote
                  && Number(c.valorAlvo) <= tsLote + JANELA_LOTE) return true;
            }
          }
          return marcador > 0 && Number(car?.[ck]) > 0 && Number(car?.[ck]) <= marcador + 1000;
        };
        info.caminhosCobertos = info.caminhos.filter(c => cobertoMarc(c));
        info.caminhosAtivos = info.caminhos.filter(c => !cobertoMarc(c));
        info.pesoCoberto = info.caminhosCobertos.reduce((s, c) => s + c.peso, 0);
        info.pesoAtivo = info.mudados - info.pesoCoberto;
        info.preenchidosEf = Math.max(info.pesoAtivo, info.preenchidos - info.pesoCoberto);
        info.ritmoLegit = false;
        info.alertado = false;
        if (!info.caminhos.length || info.pesoAtivo <= 0) {
          if (info.caminhos.length) limparAcumCampo();
          continue;
        }
        if (destraveCombinado.has(`${secao}.${info.campo}`)) {
          limparAcumCampo();
          continue;
        }
        const stampsAtivos = info.caminhosAtivos.flatMap(c => {
          const tsC = Number(car?.[c.carimboKey || c.caminho]) || 0;
          return Array.from({length: Math.max(1, c.peso)}, () => tsC);
        });
        if (info.pesoAtivo >= 3 && ritmoEsparsoLegitimo(stampsAtivos, info.pesoAtivo)) {
          info.ritmoLegit = true;
          limparAcumCampo();
          continue;
        }
        const minCampo = info.minCampo;
        const passoGrande = (info.zerouTudo && info.pesoAtivo > 0)
          || (info.pesoAtivo >= minCampo && info.pesoAtivo >= Math.ceil(info.preenchidosEf * fracPasso))
          || (info.pesoCoberto >= minCampo && info.pesoAtivo >= minCampo && info.pesoAtivo >= Math.ceil(info.preenchidosEf * 0.4));
        let salamiAlertou = false;
        if (!passoGrande && info.pesoAtivo >= 1) {
          const ancora = Math.max(picos[chAnc] || 0, info.preenchidosEf);
          const idsAtivos = info.caminhosAtivos.flatMap(c => c.idsList || [`${secao}|${info.campo}|${c.entidade}`]);
          const idsAtuais = new Set(idsAtivos.map(s => assinaturaPerdido(s)));
          const contados = contadosDe(chIds);
          if (contados.size) {
            const assinTodos = new Set(info.todosIds.map(s => assinaturaPerdido(s)));
            for (const sig of [...contados]) {
              if (!assinTodos.has(sig)) contados.delete(sig);
            }
          }
          let novosMud = 0;
          const novasAssinaturas = new Set();
          idsAtuais.forEach(s => { if (!contados.has(s)) { novosMud++; novasAssinaturas.add(s); } });
          let acumAtual = picos[chMud] || 0;
          if (contados.size > 0) acumAtual = Math.min(acumAtual, contados.size);
          if (acumAtual > 0 && contados.size === 0 && picos[chIds] !== undefined) novosMud = 0;
          const efetivo = acumAtual + novosMud;
          const tsAcum = lerTsLista(chTs);
          if (novosMud > 0) {
            for (const c of info.caminhosAtivos) {
              const tsC = Number(car?.[c.carimboKey || c.caminho]) || 0;
              const novasDoCaminho = (c.idsList || []).filter(idS => novasAssinaturas.has(assinaturaPerdido(idS))).length;
              for (let q = 0; q < novasDoCaminho; q++) tsAcum.push(tsC > 0 ? tsC : 0);
            }
          }
          if (efetivo >= 3 && ritmoEsparsoLegitimo(tsAcum, efetivo)) {
            info.ritmoLegit = true;
            limparAcumCampo();
          } else {
            salamiAlertou = ancora >= minCampo && efetivo >= minCampo && efetivo >= Math.ceil(ancora * fracPasso);
            if (!salamiAlertou) {
              if (novosMud > 0) picos[chAnc] = ancora;
              if (efetivo > 0) picos[chMud] = efetivo;
              if (idsAtuais.size) gravarContados(chIds, contados, idsAtuais);
              if (tsAcum.length) gravarTsLista(chTs, tsAcum);
            }
          }
        }
        if (passoGrande || salamiAlertou) {
          info.alertado = true;
          info.salamiAlertado = salamiAlertou;
          camposAlertados.push(info);
        }
      }
      return {...vazioRet, porCampo, camposAlertados,
        campo: camposAlertados.map(info => info.campo).join('+'),
        preenchidosBase: camposAlertados.reduce((s, info) => s + info.preenchidosEf, 0),
        alterados: camposAlertados.reduce((s, info) => s + info.pesoAtivo, 0),
        caminhosObj: camposAlertados.flatMap(info => info.caminhosAtivos)};
    };
    const mapaLocal = local === base ? mapaBase : syncAchatar(local);
    const mapaRemoto = remoto === base ? mapaBase : (remoto === local ? mapaLocal : syncAchatar(remoto));
    for (const secao of ['edicoes', 'novos', 'colecoes', 'capas', 'perfil', 'fontes']) {
      const alL = analisarCampos(secao, local, mapaLocal, carL, 'local');
      const alR = analisarCampos(secao, remoto, mapaRemoto, carR, 'remoto');
      const camposUnion = new Set([...alL.porCampo.keys(), ...alR.porCampo.keys()]);
      for (const campo of camposUnion) {
        const infoL = alL.porCampo.get(campo);
        const infoR = alR.porCampo.get(campo);
        const ativosL = infoL?.caminhosAtivos || [];
        const ativosR = infoR?.caminhosAtivos || [];
        if (!ativosL.length && !ativosR.length) continue;
        const mapL = new Map(ativosL.map(c => [c.caminho, c]));
        const mapR = new Map(ativosR.map(c => [c.caminho, c]));
        const convergentes = new Set(), conflitoReal = new Set(), ambosSuspeito = new Set();
        for (const k of [...mapL.keys()].filter(k2 => mapR.has(k2))) {
          const cL = mapL.get(k), cR = mapR.get(k);
          const ck = cL.carimboKey || k;
          const vL = cL.valorAlvo, vR = cR.valorAlvo;
          const carimbosAmbos = Number(carL?.[ck]) > 0 && Number(carR?.[ck]) > 0;
          if (preenchido(vL) && preenchido(vR) && syncIgual(vL, vR) && carimbosAmbos) convergentes.add(k);
          else if (preenchido(vL) && preenchido(vR) && !syncIgual(vL, vR) && carimbosAmbos) conflitoReal.add(k);
          else ambosSuspeito.add(k);
        }
        const descL = (infoL?.ritmoLegit ? [] : ativosL).filter(c => !convergentes.has(c.caminho));
        const descR = (infoR?.ritmoLegit ? [] : ativosR).filter(c => !convergentes.has(c.caminho));
        const legitCaminhos = [
          ...(infoL?.caminhosCobertos || []), ...(infoR?.caminhosCobertos || []),
          ...(infoL?.ritmoLegit ? ativosL : []), ...(infoR?.ritmoLegit ? ativosR : []),
          ...[...convergentes].map(k => mapL.get(k))];
        const idsLegit = [...new Set(legitCaminhos.flatMap(c => c.idsList || []))];
        const idsLegitSet = new Set(idsLegit);
        const idsDescoberta = [...new Set([...descL, ...descR].flatMap(c => c.idsList || []))]
          .filter(idS => !idsLegitSet.has(idS));
        const todosIds = [...new Set([...(infoL?.todosIds || []), ...(infoR?.todosIds || [])])];
        const preenchidos = Math.max(infoL?.preenchidos || 0, infoR?.preenchidos || 0);
        const legitLIds = new Set([...(infoL?.caminhosCobertos || []),
          ...(infoL?.ritmoLegit ? ativosL : [])].flatMap(c => c.idsList || []));
        const legitRIds = new Set([...(infoR?.caminhosCobertos || []),
          ...(infoR?.ritmoLegit ? ativosR : [])].flatMap(c => c.idsList || []));
        const comb = avaliarCombinadoCampo(`${secao}.${campo}`, preenchidos,
          idsDescoberta, idsLegit, todosIds,
          descL.length > 0 && descR.length > 0 && !infoL?.alertado && !infoR?.alertado,
          (legitLIds.size > 0 && descR.length > 0) || (legitRIds.size > 0 && descL.length > 0));
        if (comb.destravado) {
          infoL?.limparAcumCampo?.(); infoR?.limparAcumCampo?.();
          continue;
        }
        const restaurarCaminho = (c, ladoRest) => restaurarCampos.push(
          {secao, entidade: c.entidade, campo: c.campo, valor: c.valor, caminho: c.caminho, lado: ladoRest,
            ...(c.carimboKey ? {subMapa: true} : {})});
        if (comb.alertar) {
          const caminhosDesc = [...new Map([...descL, ...descR].map(c => [c.caminho, c])).values()];
          alertas.push({secao, lado: 'ambos', combinado: true, campo, destraveKey: `${secao}.${campo}`,
            qtdBase: cBase ? cBase[secao] : 0, qtdLocal: cLoc[secao], qtdRemoto: cRem[secao],
            preenchidosBase: comb.ancora,
            alterados: caminhosDesc.reduce((s, c) => s + c.peso, 0),
            caminhos: caminhosDesc.map(c => c.caminho)});
          caminhosDesc.forEach(c => restaurarCaminho(c, 'ambos'));
          continue;
        }
        const ambosAlertado = ambosSuspeito.size > 0 && infoL?.alertado && infoR?.alertado;
        if (ambosAlertado) {
          const listaAmbos = [...ambosSuspeito].map(k => mapL.get(k));
          alertas.push({secao, lado: 'ambos', campo,
            qtdBase: cBase ? cBase[secao] : 0, qtdLocal: cLoc[secao], qtdRemoto: cRem[secao],
            preenchidosBase: listaAmbos.reduce((s, c) => s + c.peso, 0),
            alterados: listaAmbos.reduce((s, c) => s + c.peso, 0),
            caminhos: listaAmbos.map(c => c.caminho)});
          listaAmbos.forEach(c => restaurarCaminho(c, 'ambos'));
        }
        for (const [info, ativos, ladoAlerta] of [[infoL, ativosL, 'local'], [infoR, ativosR, 'remoto']]) {
          if (!info?.alertado) continue;
          const rest = ativos.filter(c => !convergentes.has(c.caminho)
            && !conflitoReal.has(c.caminho) && !(ambosAlertado && ambosSuspeito.has(c.caminho)));
          const pesoRest = rest.reduce((s, c) => s + c.peso, 0);
          if (!rest.length || (!info.zerouTudo && !info.salamiAlertado && pesoRest < info.minCampo)
              || (!info.salamiAlertado && pesoRest < Math.ceil(info.preenchidosEf * 0.4))) continue;
          alertas.push({secao, lado: ladoAlerta, campo,
            qtdBase: cBase ? cBase[secao] : 0, qtdLocal: cLoc[secao], qtdRemoto: cRem[secao],
            preenchidosBase: info.preenchidosEf, alterados: pesoRest,
            caminhos: rest.map(c => c.caminho)});
          if (ladoAlerta === 'remoto') rest.forEach(c => restaurarCaminho(c, 'remoto'));
        }
      }
    }
    /* Valores dentro de conquistasCfg (banners URL -> '', removidos -> 0,
       mapas -> vazio): por lado, combinado 49+49 e convergente igual. */
    if (baseCfgSeguro && (opts.localCfg || opts.remotoCfg)) {
      const subsVal = ['banners', 'removidos', 'travados', 'destravados', 'travadosId', 'destravadosId'];
      for (const sub of subsVal) {
        const baseSub = (baseCfgSeguro[sub] && typeof baseCfgSeguro[sub] === 'object' && !Array.isArray(baseCfgSeguro[sub])) ? baseCfgSeguro[sub] : null;
        if (!baseSub) continue;
        const secSub = 'conquistasCfg.' + sub;
        const checarSubLado = (alvoCfg, car) => {
          const alvoSub = (alvoCfg?.[sub] && typeof alvoCfg[sub] === 'object' && !Array.isArray(alvoCfg[sub])) ? alvoCfg[sub] : null;
          const ativos = [], cobertos = [], todosIds = [];
          let preench = 0;
          if (!alvoSub) return {ativos, cobertos, todosIds, preench, alertado: false};
          const marcSub = Number(car?.[`guarda|${secSub}|__destrave`]) || 0;
          for (const [k, vBase] of Object.entries(baseSub)) {
            if (!Object.hasOwn(alvoSub, k) || !preenchido(vBase)) continue;
            preench++;
            todosIds.push(`${secSub}|${k}`);
            const ck = `${secSub}|${k}`;
            if (syncIgual(vBase, alvoSub[k])) continue;
            const caminhoObj = {secao: secSub, entidade: k, campo: '', valor: syncClone(vBase),
              valorAlvo: syncClone(alvoSub[k]), caminho: `${secSub}|${k}|`, peso: 1,
              carimboKey: ck, idsList: [`${secSub}|${k}`]};
            if (marcSub > 0 && Number(car?.[ck]) > 0 && Number(car?.[ck]) <= marcSub + 1000) cobertos.push(caminhoObj);
            else ativos.push(caminhoObj);
          }
          return {ativos, cobertos, todosIds, preench,
            alertado: preench >= 3 && ativos.length >= 3 && ativos.length >= Math.ceil(preench * 0.5)};
        };
        const resL = checarSubLado(opts.localCfg, carL);
        const resR = checarSubLado(opts.remotoCfg, carR);
        if (!resL.ativos.length && !resR.ativos.length) continue;
        const mapL = new Map(resL.ativos.map(c => [c.caminho, c]));
        const mapR = new Map(resR.ativos.map(c => [c.caminho, c]));
        const convergentes = new Set(), ambosSuspeito = new Set();
        for (const k of [...mapL.keys()].filter(k2 => mapR.has(k2))) {
          const cL = mapL.get(k), cR = mapR.get(k);
          const ck = cL.carimboKey;
          if (preenchido(cL.valorAlvo) && preenchido(cR.valorAlvo) && syncIgual(cL.valorAlvo, cR.valorAlvo)
              && Number(carL?.[ck]) > 0 && Number(carR?.[ck]) > 0) convergentes.add(k);
          else if (!(preenchido(cL.valorAlvo) && preenchido(cR.valorAlvo) && !syncIgual(cL.valorAlvo, cR.valorAlvo)
              && Number(carL?.[ck]) > 0 && Number(carR?.[ck]) > 0)) ambosSuspeito.add(k);
        }
        const descL = resL.ativos.filter(c => !convergentes.has(c.caminho));
        const descR = resR.ativos.filter(c => !convergentes.has(c.caminho));
        const idsLegit = [...new Set([...resL.cobertos, ...resR.cobertos,
          ...[...convergentes].map(k => mapL.get(k))].flatMap(c => c.idsList))];
        const idsDescoberta = [...new Set([...descL, ...descR].flatMap(c => c.idsList))]
          .filter(idS => !idsLegit.includes(idS));
        const todosIds = [...new Set([...resL.todosIds, ...resR.todosIds])];
        const comb = avaliarCombinadoCampo(`${secSub}._val`, Math.max(resL.preench, resR.preench),
          idsDescoberta, idsLegit, todosIds,
          descL.length > 0 && descR.length > 0 && !resL.alertado && !resR.alertado,
          (resL.cobertos.length > 0 && descR.length > 0) || (resR.cobertos.length > 0 && descL.length > 0));
        if (comb.destravado) continue;
        if (comb.alertar) {
          const caminhosDesc = [...new Map([...descL, ...descR].map(c => [c.caminho, c])).values()];
          alertas.push({secao: secSub, lado: 'ambos', combinado: true, campo: '_val',
            destraveKey: `${secSub}._val`, qtdBase: comb.ancora, qtdLocal: caminhosDesc.length,
            qtdRemoto: caminhosDesc.length, alterados: caminhosDesc.length,
            caminhos: caminhosDesc.map(c => c.caminho)});
          caminhosDesc.forEach(c => restaurarCampos.push({...c, lado: 'ambos'}));
          continue;
        }
        const ambosAlertadoCfg = ambosSuspeito.size > 0 && resL.alertado && resR.alertado;
        if (ambosAlertadoCfg) {
          const items = [...ambosSuspeito].map(k => mapL.get(k));
          alertas.push({secao: secSub, lado: 'ambos', campo: '_val', qtdBase: items.length,
            qtdLocal: items.length, qtdRemoto: items.length, alterados: items.length,
            caminhos: items.map(c => c.caminho)});
          items.forEach(c => restaurarCampos.push({...c, lado: 'ambos'}));
        }
        for (const [res, ativos, ladoAlerta] of [[resL, resL.ativos, 'local'], [resR, resR.ativos, 'remoto']]) {
          if (!res.alertado) continue;
          const rest = ativos.filter(c => !convergentes.has(c.caminho)
            && !(ambosAlertadoCfg && ambosSuspeito.has(c.caminho)));
          if (rest.length < 3 || rest.length < Math.ceil(res.preench * 0.4)) continue;
          alertas.push({secao: secSub, lado: ladoAlerta, campo: '_val', qtdBase: res.preench,
            qtdLocal: ladoAlerta === 'local' ? rest.length : 0,
            qtdRemoto: ladoAlerta === 'remoto' ? rest.length : 0,
            alterados: rest.length, caminhos: rest.map(c => c.caminho)});
          if (ladoAlerta === 'remoto') rest.forEach(c => restaurarCampos.push({...c, lado: 'remoto'}));
        }
      }
    }
  }

  return {baseSeguro, baseCfgSeguro, alertas, picos, restaurar, restaurarCfg, restaurarCampos, restaurarEntidades, aceitarEntidades};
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

function listaPlausivelmenteCompletaSync(lista, tot){
  if (!Array.isArray(lista) || !lista.length) return false;
  const t = numConq(tot);
  return t <= 0 || lista.length >= t || lista.length >= Math.ceil(t * 0.8);
}
function contarUnicosConqSync(lista){
  if (!Array.isArray(lista) || !lista.length) return {tot: 0, done: 0};
  const idsTot = new Set(), idsDone = new Set();
  let tot = 0, done = 0;
  for (const a of lista) {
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
}

/* ---- Decisao unica de conquistas (auditoria 15, classe D) ----
   Canon, mescla, Curada, mapa, overrides e ehPlatinadoConq decidiam
   platina/done/tot cada um com sua regra e divergiam fora do caso
   nomeado (duplicata travada apagava platina, parcial done=tot com
   flag que ehPlatinadoConq negava, completa done=tot-1 que o mapa
   mantinha). Agora todas as vias chamam decisaoConquistaSync sobre
   estatisticas COALESCIDAS por identidade unica: copia duplicada
   travada nao e item travado se outra copia da mesma identidade esta
   desbloqueada. Semantica:
   - platinum ganho (coalescido) ou lista completa toda desbloqueada:
     platina confirmada, nunca some.
   - flag com resumoConfirmado: confirmada, lista nao contradiz.
   - flag sem contradicao (sem lista, parcial, ou parcial >=80% com
     done<tot = platina de base + DLC): mantida e confirmada.
   - contradicao: item unico travado visivel com lista completa real
     (qualquer done) ou plausivel >=80% com done>=tot (fantasma), ou
     definicao platinum travada — flag cai em todas as vias; fantasma
     cura tot/done pra lista/visivel.
   - done>=tot sem contradicao materializa platina (100% = platina),
     pra flag e ehPlatinadoConq concordarem.
   - tot absurdo (>2000, teto da lista) com lista: resumo descartado,
     tot/done da lista; sem lista: limitado a 2000 sem confirmar, pra
     lista futura curar em vez de congelar a adocao. */
const TOT_MAX_CONQ = 2000;
function chaveApiConqSync(x){
  return (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim())
    ? x[8].trim().toLowerCase() : '';
}
function statsListaConqSync(lista){
  const porId = new Map();
  let tot = 0, done = 0, temTravado = false, platinumGanho = false, temPlatinumDef = false;
  for (const a of Array.isArray(lista) ? lista : []) {
    if (!Array.isArray(a)) continue;
    const ak = chaveApiConqSync(a);
    if (ak) {
      let reg = porId.get(ak);
      if (!reg) { reg = {done: false, platDef: false}; porId.set(ak, reg); tot++; }
      if (a[5]) reg.done = true;
      if (a[7] === 'platinum') reg.platDef = true;
    } else {
      tot++;
      if (a[5]) done++;
      else temTravado = true;
      if (a[7] === 'platinum') {
        temPlatinumDef = true;
        if (a[5]) platinumGanho = true;
      }
    }
  }
  for (const reg of porId.values()) {
    if (reg.done) done++;
    else temTravado = true;
    if (reg.platDef) {
      temPlatinumDef = true;
      if (reg.done) platinumGanho = true;
    }
  }
  return {tot, done, temTravado, platinumGanho, temPlatinumDef};
}
/* Coalesce copias da mesma identidade numa linha so (OR do desbloqueio,
   data mais antiga, campos vazios preenchidos da copia, tipo platinum
   preservado). Sem identidade nao coalesce ("Trofeu oculto" duplicado
   e legitimo). Posicao = primeira copia. */
function coalescerListaConqSync(lista){
  if (!Array.isArray(lista)) return lista;
  const posPorId = new Map();
  const out = [];
  for (const a of lista) {
    if (!Array.isArray(a)) { out.push(a); continue; }
    const ak = chaveApiConqSync(a);
    if (!ak || !posPorId.has(ak)) {
      if (ak) posPorId.set(ak, out.length);
      out.push([...a]);
      continue;
    }
    const copia = out[posPorId.get(ak)];
    if (a[5] && !copia[5]) { copia[5] = 1; copia[6] = Number(a[6] || 0); }
    else if (a[5] && copia[5] && a[6] && (!copia[6] || Number(a[6]) < Number(copia[6]))) {
      copia[6] = Number(a[6]);
    }
    if (a[7] === 'platinum') copia[7] = 'platinum';
    for (let i = 0; i < Math.max(copia.length, a.length); i++) {
      if (!copia[i] && a[i]) copia[i] = a[i];
    }
  }
  return out;
}
function canonListaConqSync(arr){
  return (Array.isArray(arr) ? arr : [])
    .map(x => Array.isArray(x) ? `${x[0] || ''}\0${x[8] || ''}\0${x[5] ? 1 : 0}` : '')
    .join('\x01');
}
/* Assinatura da lista recusada (adocao pendente): identidades unicas +
   ult/visivel do lado recusado no momento da recusa. Destrave so com
   reimport (ult novo) ou lista maior com mais desbloqueios — sync
   repetido com a mesma entrada nao destrava sozinho. */
function assinaturaListaConqSync(lista, ult){
  const ids = [...new Set((Array.isArray(lista) ? lista : [])
    .map(x => chaveApiConqSync(x) || (Array.isArray(x) && x[0] ? 'nome:' + String(x[0]).trim().toLowerCase() : ''))
    .filter(Boolean))].sort();
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = ids.join('\x01');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  const u = statsListaConqSync(lista);
  return `${u.tot}:${hash}:${numConq(ult)}:${u.done}`;
}
function decisaoConquistaSync(ent, lista, opts = {}){
  const e = ent && typeof ent === 'object' ? ent : {};
  const totBruto = numConq(e.tot), doneBruto = numConq(e.done);
  const flag = !!e.platina;
  const rcIn = !!e.resumoConfirmado && !opts.manualTravadas;
  const temLista = Array.isArray(lista) && lista.length > 0;
  const u = temLista ? statsListaConqSync(lista) : null;
  const absurdo = totBruto > TOT_MAX_CONQ;
  if (absurdo && u) {
    return {tot: u.tot, done: u.done,
      platina: u.platinumGanho || (u.tot > 0 && u.done >= u.tot),
      confirmado: false, resumoConfirmado: false, fantasma: true, absurdo: true,
      completaReal: true, plausivel: true, u};
  }
  if (absurdo) {
    const tot = TOT_MAX_CONQ, done = Math.min(doneBruto, tot);
    return {tot, done, platina: flag || done >= tot,
      confirmado: false, resumoConfirmado: false, fantasma: false, absurdo: true,
      completaReal: false, plausivel: false, u: null};
  }
  const tot = Math.max(totBruto, u ? u.tot : 0);
  let done = Math.max(doneBruto, u ? u.done : 0);
  if (tot > 0) done = Math.min(done, tot);
  const completaReal = !!(u && totBruto > 0 && u.tot >= totBruto);
  const plausivel = !!(u && (totBruto <= 0 || u.tot >= Math.ceil(totBruto * 0.8)));
  const travado = !!(u && u.temTravado);
  const platGanho = !!(u && u.platinumGanho);
  const contradita = !rcIn && travado && !platGanho && !!u
    && (completaReal || (plausivel && totBruto > 0 && doneBruto >= totBruto)
      || (opts.manualTravadas && u.temPlatinumDef));
  const fantasma = !rcIn && travado && !platGanho && !!u && plausivel
    && totBruto > 0 && doneBruto >= totBruto;
  if (fantasma) {
    return {tot: u.tot, done: u.done, platina: false,
      confirmado: false, resumoConfirmado: false, fantasma: true, absurdo: false,
      completaReal, plausivel, u};
  }
  const platina = platGanho
    || (completaReal && u.tot > 0 && u.done >= u.tot)
    || (flag && !contradita)
    || (tot > 0 && done >= tot && !contradita);
  /* Resumo confirmado: o resumo (tot/done/platina) vale alem do que a
     lista mostra — sem lista com progresso, parcial abaixo da fronteira
     com resumo a frente/platina, parcial com platina e done<tot (DLC),
     platinum ganho, lista toda desbloqueada, ou RC que ja veio. */
  const confirmado = rcIn || platGanho
    || (!u && (doneBruto > 0 || flag))
    || (!!u && doneBruto > u.done)
    || (!!u && !plausivel && flag)
    || (!!u && !completaReal && flag && !contradita && doneBruto < totBruto)
    || (completaReal && u.tot > 0 && u.done >= u.tot);
  const resumoConfirmado = confirmado && (rcIn || !u
    ? (flag || platina || done > (u ? u.done : 0) || tot > (u ? u.tot : 0))
    : (done > u.done || tot > u.tot || (platina && travado)));
  return {tot, done, platina, confirmado, resumoConfirmado,
    fantasma: false, absurdo: false, completaReal, plausivel, u};
}
/* Aplica a decisao numa entrada (tot/done/platina/resumoConfirmado),
   preservando os demais campos. Lista recusada so sobrevive se a
   decisao nao a invalidar (quem mescla decide o marcador). */
function aplicarDecisaoConqSync(ent, lista, opts = {}){
  const dec = decisaoConquistaSync(ent, lista, opts);
  const out = {...ent, tot: dec.tot, done: dec.done, platina: dec.platina ? 1 : 0};
  if (dec.resumoConfirmado) out.resumoConfirmado = 1;
  else delete out.resumoConfirmado;
  return {ent: out, dec};
}

function canonizarEntradaConquista(ent){
  if (!ent || typeof ent !== 'object') return ent;
  const listaBruta = parseAchsSeguro(ent.achsStr ?? ent.achs);
  const lista = listaBruta ? coalescerListaConqSync(listaBruta) : null;
  const dec = decisaoConquistaSync(ent, lista);
  const out = {
    n: limparUrlSegredoSync(String(ent.n || '')).slice(0, 300),
    tot: dec.tot,
    done: dec.done,
    ult: numConq(ent.ult)
  };
  if (ent.online) out.online = 1;
  if (ent.psn) out.psn = 1;
  if (dec.platina) out.platina = 1;
  if (dec.resumoConfirmado) out.resumoConfirmado = 1;
  if (ent.identidadeAdotada) out.identidadeAdotada = 1;
  if (typeof ent.listaRecusada === 'string'
      && /^[0-9]+:[0-9a-f]{16}:[0-9]+:[0-9]+$/.test(ent.listaRecusada)) {
    out.listaRecusada = ent.listaRecusada;
  }
  if (ent.plat) out.plat = limparUrlSegredoSync(String(ent.plat)).slice(0, 40);
  if (ent.svc) out.svc = limparUrlSegredoSync(String(ent.svc)).slice(0, 40);
  if (ent.img && /^https?:\/\//i.test(String(ent.img).trim())) {
    out.img = limparUrlSegredoSync(String(ent.img).trim()).slice(0, 2048);
  }
  if (lista) {
    const serializada = JSON.stringify(lista);
    /* Teto por jogo: lista absurda não recria documento >1 MiB; o resumo
       (tot/done acumulativos) fica mesmo se a lista for recusada. */
    if (serializada.length <= 512 * 1024) out.achsStr = serializada;
  }
  preservarDesconhecidosSync(ent, out,
    new Set(['n', 'tot', 'done', 'ult', 'online', 'psn', 'platina', 'resumoConfirmado', 'listaRecusada', 'identidadeAdotada', 'plat', 'svc', 'img', 'achs', 'achsStr']), 4096);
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
   - Superset plausível: todos os itens COM identidade da lista menor
     casam na maior (ex. antiga metade sem api_name, "Troféu oculto"
     duplicado, × nova completa + DLC) — adota a maior; sem-identidade
     casa por nome/segmento e, nao casado (nome traduzido), pela
     posicao relativa entre os nao casados. Desbloqueio sem par recusa
     a adocao. Sem isto a antiga vencia pelo done, o tot virava
     fantasma (24 com lista de 20) e todo import seguinte reprovava.
   - Renomeio alinhado: mesmo tamanho, cada posição com mesmo nome ou
     mesma identidade e alguns api_name trocados — adota o lado mais
     recente (opts.ultA/ultB; empate = b, o importado/remoto). Item
     com identidade casada so recebe do seu par; posicao relativa so
     pros renomeados sem par (nunca move desbloqueio de dono).
   - Identidade duplicada: só a 1ª cópia recebe o desbloqueio (done não
     replica). Retorna {lista, matches, subconjunto, base, migrouIdentidade,
     fallbackIndice}; base é 'a' ou 'b' (a lista adotada). */
function listasAlinhadasRenomeio(listaA, listaB){
  const a = Array.isArray(listaA) ? listaA : [];
  const b = Array.isArray(listaB) ? listaB : [];
  if (!a.length || !b.length) return false;
  const api = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
  const nome = x => (Array.isArray(x) && x[0]) ? String(x[0]).trim().toLowerCase() : '';
  /* Prefixo posicional: DLC novo entra no fim, entao tamanhos diferentes
     alinham pelo prefixo comum (renomeio 5/20 + DLC travava o import
     ok:false pra sempre). */
  const prefixo = Math.min(a.length, b.length);
  const idsA = new Set(a.map(api).filter(Boolean));
  const idsB = new Set(b.map(api).filter(Boolean));
  let iguais = 0, renomeados = 0, renomeadosReais = 0, comIdentidade = 0, nomeDiferente = 0, nomeIgual = 0;
  for (let i = 0; i < prefixo; i++) {
    const ia = api(a[i]), ib = api(b[i]);
    if (ia && ib) comIdentidade++;
    if (nome(a[i]) && nome(a[i]) === nome(b[i])) nomeIgual++;
    if (ia && ia === ib) { iguais++; continue; }
    if (nome(a[i]) && nome(a[i]) === nome(b[i])) {
      if (ia && ib) {
        renomeados++;
        if (!idsB.has(ia) && !idsA.has(ib)) renomeadosReais++;
      }
      else iguais++;
      continue;
    }
    /* Nome E identidade diferentes na posicao: so aceita como renomeio
       PT->EN se os dois lados tem identidade ali (contado abaixo). */
    if (ia && ib) {
      renomeados++;
      if (!idsB.has(ia) && !idsA.has(ib)) renomeadosReais++;
      nomeDiferente++;
      continue;
    }
    return false;
  }
  if (!renomeadosReais) return false;
  /* Nome igual na posicao em maioria (>=2/3) mesmo com poucos ids
     iguais: renomeio em massa de api_name no mesmo jogo/ordem. */
  if (nomeIgual >= Math.ceil(prefixo * 2 / 3)) return true;
  /* PT->EN + DLC no fim: prefixo com identidade alta (>=2/3 iguais,
     resto renomeado) e DLC-sufixo — transfere o prefixo e adota a
     maior. Prefixo fraco com nomes diferentes segue incompativel. */
  if (nomeDiferente && a.length !== b.length) {
    return iguais >= Math.ceil(prefixo * 2 / 3) && renomeados <= Math.floor(prefixo / 3);
  }
  if (iguais >= Math.ceil(prefixo / 2)) return true;
  /* PT->EN: nomes todos diferentes, identidade igual em parte das
     posicoes e renomeada no resto — mesmo jogo, mesma ordem. */
  return comIdentidade === prefixo && iguais >= Math.ceil(prefixo / 3);
}
function mesclarListasConquistasInterna(listaA, listaB, doneA = 0, doneB = 0, opts = {}){
  /* Duplicata num lado x outro lado SEM identidade: coalescer o lado
     com identidade antes de parear, senao a duplicata desloca o
     pareamento posicional e a 1a mescla subconta (remescla mudava).
     Com identidade dos dois lados, copia-a-copia continua valendo. */
  const brutoA = Array.isArray(listaA) ? listaA : [];
  const brutoB = Array.isArray(listaB) ? listaB : [];
  const temApi = arr => arr.some(x => Array.isArray(x) && typeof x[8] === 'string' && x[8].trim());
  const unicosApi = arr => new Set(arr.map(x => Array.isArray(x) && typeof x[8] === 'string'
    ? x[8].trim().toLowerCase() : '').filter(Boolean)).size;
  const a = temApi(brutoA) && !temApi(brutoB) && unicosApi(brutoA) === brutoB.length
    ? coalescerListaConqSync(brutoA) : brutoA;
  const b = temApi(brutoB) && !temApi(brutoA) && unicosApi(brutoB) === brutoA.length
    ? coalescerListaConqSync(brutoB) : brutoB;
  const chaveApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
  const chaveNome = x => (Array.isArray(x) && x[0]) ? String(x[0]).toLowerCase() : '';
  const desbloq = arr => contarUnicosConqSync(arr).done;
  const dA = Math.max(Number(doneA) || 0, desbloq(a));
  const dB = Math.max(Number(doneB) || 0, desbloq(b));
  const apiA = new Set(a.map(chaveApi).filter(Boolean)).size;
  const apiB = new Set(b.map(chaveApi).filter(Boolean)).size;
  const forteA = a.length > 0 && apiA >= Math.ceil(a.length / 2);
  const forteB = b.length > 0 && apiB >= Math.ceil(b.length / 2);

  const transferir = (base, outra) => {
    const copia = [...base];
    if (outra[5] && !copia[5]) { copia[5] = 1; copia[6] = Number(outra[6] || 0); }
    else if (copia[5] && outra[5] && outra[6] && (!copia[6] || Number(outra[6]) < Number(copia[6]))) copia[6] = Number(outra[6]);
    for (let i = 0; i < Math.max(copia.length, outra.length); i++) if (!copia[i] && outra[i]) copia[i] = outra[i];
    return copia;
  };

  /* Pares casados maior->menor (desempate comutativo em listas de mesmo tamanho). */
  const canonListaConq = canonListaConqSync;
  const maiorEhA = a.length !== b.length ? a.length > b.length
    : (apiA !== apiB ? apiA > apiB
      : (dA !== dB ? dA > dB : canonListaConq(a) >= canonListaConq(b)));
  const maior = maiorEhA ? a : b;
  const menor = maiorEhA ? b : a;
  const porApiMenor = new Map(), porNomeMenor = new Map();
  const nomeCountMaior = new Map(), nomeCountMenor = new Map();
  maior.forEach(x => { const nk = chaveNome(x); if (nk) nomeCountMaior.set(nk, (nomeCountMaior.get(nk) || 0) + 1); });
  menor.forEach(x => {
    const ak = chaveApi(x), nk = chaveNome(x);
    /* Duplicado casa copia a copia, por ordem: a 2a copia desbloqueada
       nao perde o desbloqueio; copia unica nao replica pra duplicata. */
    if (ak) {
      if (!porApiMenor.has(ak)) porApiMenor.set(ak, []);
      porApiMenor.get(ak).push(x);
    }
    if (nk) {
      nomeCountMenor.set(nk, (nomeCountMenor.get(nk) || 0) + 1);
      if (!porNomeMenor.has(nk)) porNomeMenor.set(nk, x);
    }
  });
  const pares = new Map(); // item da maior -> item da menor
  const menorUsado = new Set();
  const idsMaiorSet = new Set(maior.map(chaveApi).filter(Boolean));
  const idsMenorSet = new Set(menor.map(chaveApi).filter(Boolean));
  /* Pareamento por nome/indice nunca rouba item cuja identidade casa
     com outro item do lado oposto, nem cria identidade duplicada ao
     preencher a[8] na transferencia (fuzz auditoria 10: "Oculto" sem
     id casava por nome com API_16 e duplicava o dono). */
  const pareamentoNomeSeguro = (x, cand) => {
    const ak = chaveApi(x), ck = chaveApi(cand);
    if (ck && ck !== ak && idsMaiorSet.has(ck)) return false;
    if (ak && ak !== ck && idsMenorSet.has(ak)) return false;
    return true;
  };
  maior.forEach(x => {
    if (!Array.isArray(x)) return;
    const ak = chaveApi(x), nk = chaveNome(x);
    let par = null;
    if (ak && porApiMenor.has(ak)) {
      const listaApi = porApiMenor.get(ak);
      par = listaApi.find(cand => !menorUsado.has(cand) && !!cand[5] === !!x[5])
        || listaApi.find(cand => !menorUsado.has(cand)) || null;
    }
    else if (nk && nomeCountMaior.get(nk) === 1 && nomeCountMenor.get(nk) === 1) {
      const cand = porNomeMenor.get(nk);
      /* Nome só casa se não houver identidade conflitante dos dois lados:
         api parcial (metade sem api_name) casa a parte sem identidade
         pelo nome sem inflar nem perder desbloqueio. */
      if (cand && !menorUsado.has(cand) && !(ak && chaveApi(cand))
          && pareamentoNomeSeguro(x, cand)) par = cand;
    }
    if (par) { pares.set(x, par); menorUsado.add(par); }
  });
  /* Renomeio de id (api_name trocou) + reordenacao/DLC: nome unico dos
     dois lados casa quando a maioria ja casou por identidade — sem
     isso o import nunca adotava a lista nova (ids velhos pra sempre).
     Minoria renomeada apenas; troca total de ids continua recusada. */
  if (menorUsado.size >= Math.ceil(menor.length / 2) && menor.length >= 4) {
    maior.forEach(x => {
      if (!Array.isArray(x) || pares.has(x)) return;
      const nk = chaveNome(x);
      if (!nk || nomeCountMaior.get(nk) !== 1 || nomeCountMenor.get(nk) !== 1) return;
      const cand = porNomeMenor.get(nk);
      if (cand && !menorUsado.has(cand) && pareamentoNomeSeguro(x, cand)) {
        pares.set(x, cand); menorUsado.add(cand);
      }
    });
  }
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
      if (nk && nk === chaveNome(cand) && pareamentoNomeSeguro(x, cand)) {
        pares.set(x, cand); menorUsado.add(cand);
      }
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
    /* Reordenacao pura / PT->EN com ids iguais: adota os metadados do
       lado mais recente (empate: b, importado/remoto), nao o de 'a'
       pra sempre. Desbloqueio transfere pelos pares casados. */
    if (a.length === b.length && matches === a.length && a.length > 0) {
      const ultA = Number(opts?.ultA) || 0, ultB = Number(opts?.ultB) || 0;
      const baseEhA = ultA !== ultB ? ultA > ultB : maiorEhA;
      const baseArr = baseEhA ? a : b;
      const paresBase = (baseEhA === maiorEhA) ? pares : paresInvertidos();
      const lista = montar(baseArr, paresBase);
      return {lista, matches, subconjunto: true, base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
    }
    return {lista: montar(maior, pares), matches, subconjunto: true, base: maiorEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
  }
  /* Superset plausível (ver cabeçalho): a menor tem identidade em parte
     dos itens e TODAS casam na maior; os sem-identidade da menor (nome
     duplicado não casa por nome) transferem pela posição, desde que o
     item da maior naquela posição não seja um já casado por identidade
     com outro item da menor (não replica desbloqueio). */
  let supersetRecusadoTotFinal = 0;
  let listaRecusadaArr = null;
  {
    const idsMenor = new Set(menor.map(chaveApi).filter(Boolean));
    const idsMaior = new Set(maior.map(chaveApi).filter(Boolean));
    if (menor.length > 0 && idsMenor.size > 0
        && (maior.length > menor.length || idsMaior.size > idsMenor.size)
        && [...idsMenor].every(id => idsMaior.has(id))) {
      const usados = new Set(menorUsado);
      const paresSup = new Map(pares);
      /* Sem-identidade: primeiro por nome unico; depois por segmento
         entre ancoras de identidade (DLC no meio deslocava a posicao
         absoluta e o desbloqueio caia na conquista errada). */
      const maiorLivres = maior.filter(x => Array.isArray(x) && !paresSup.has(x)
        && !idsMenor.has(chaveApi(x)));
      menor.forEach(cand => {
        if (!Array.isArray(cand) || usados.has(cand) || chaveApi(cand)) return;
        const nk = chaveNome(cand);
        if (!nk) return;
        const alvos = maiorLivres.filter(x => !paresSup.has(x) && chaveNome(x) === nk);
        if (alvos.length === 1) { paresSup.set(alvos[0], cand); usados.add(cand); }
      });
      const posMenor = new Map(menor.map((x, i) => [x, i]));
      const ancoras = maior
        .map((x, i) => pares.has(x) ? [i, posMenor.get(pares.get(x))] : null)
        .filter(Boolean)
        .sort((p, q) => p[0] - q[0]);
      /* Numeracao sequencial exata das ancoras (sem heuristica de prefixo
         fragil que entregava DLC de mesmo prefixo ACH_DLC_*). */
      let baseNumSeq = '', ultimoNumSeq = -1;
      if (ancoras.length >= 3) {
        const parsedSeq = ancoras.map(([ai]) => {
          const m = /^(.+?)(\d+)$/.exec(chaveApi(maior[ai]));
          return m ? {b: m[1], n: Number(m[2])} : null;
        });
        if (parsedSeq.every(Boolean)) {
          const b0 = parsedSeq[0].b;
          const okSeq = parsedSeq.every((p, idx) => p.b === b0 && (idx === 0 || p.n === parsedSeq[idx - 1].n + 1));
          if (okSeq) { baseNumSeq = b0; ultimoNumSeq = parsedSeq[parsedSeq.length - 1].n; }
        }
      }
      let prevMaior = -1, prevMenor = -1;
      for (const [aMaior, aMenor] of [...ancoras, [maior.length, menor.length]]) {
        const segMaior = [];
        for (let i = prevMaior + 1; i < aMaior; i++) {
          const x = maior[i];
          if (Array.isArray(x) && !paresSup.has(x) && !idsMenor.has(chaveApi(x))) segMaior.push(x);
        }
        const segMenor = [];
        for (let i = prevMenor + 1; i < aMenor; i++) {
          const cand = menor[i];
          if (Array.isArray(cand) && !usados.has(cand) && !chaveApi(cand)) segMenor.push(cand);
        }
        /* Nomes duplicados no segmento so pareiam quando a contagem exata
           coincide nos dois lados (evita DLC oculto inserido receber done). */
        const cMaiorSeg = new Map(), cMenorSeg = new Map();
        segMaior.forEach(x => { const nk = chaveNome(x); if (nk) cMaiorSeg.set(nk, (cMaiorSeg.get(nk) || 0) + 1); });
        segMenor.forEach(x => { const nk = chaveNome(x); if (nk) cMenorSeg.set(nk, (cMenorSeg.get(nk) || 0) + 1); });
        const livresSeg = [...segMaior];
        segMenor.forEach(cand => {
          const nk = chaveNome(cand);
          if (!nk) return;
          const qM = cMaiorSeg.get(nk) || 0, qm = cMenorSeg.get(nk) || 0;
          if ((qM > 1 || qm > 1) && qM !== qm) return;
          const pos = livresSeg.findIndex(x => chaveNome(x) === nk);
          if (pos < 0) return;
          const [x] = livresSeg.splice(pos, 1);
          paresSup.set(x, cand);
          usados.add(cand);
        });
        const restMaiorSeg = segMaior.filter(x => !paresSup.has(x));
        const restMenorSeg = segMenor.filter(cand => !usados.has(cand));
        const ehCaudaFinal = aMaior === maior.length && aMenor === menor.length;
        const caudaSequencialSegura = ehCaudaFinal && !!baseNumSeq && restMenorSeg.length > 0
          && restMaiorSeg.length >= restMenorSeg.length
          && restMaiorSeg.slice(0, restMenorSeg.length).every((x, idx) =>
            chaveApi(x) === `${baseNumSeq}${ultimoNumSeq + 1 + idx}`)
          && restMaiorSeg.slice(restMenorSeg.length).every(x =>
            !chaveApi(x).startsWith(baseNumSeq) || !/^\d+$/.test(chaveApi(x).slice(baseNumSeq.length)));
        if (restMenorSeg.length > 0
            && (restMaiorSeg.length === restMenorSeg.length || caudaSequencialSegura)) {
          for (let k = 0; k < restMenorSeg.length; k++) {
            paresSup.set(restMaiorSeg[k], restMenorSeg[k]);
            usados.add(restMenorSeg[k]);
          }
        } else if (restMenorSeg.length > 0 && baseNumSeq) {
          /* DLC no inicio/meio do segmento: a continuacao numerica exata
             das ancoras (API_10..API_19) prova quais sao os itens dos
             sem-identidade; os demais do segmento sao DLC e nao
             recebem desbloqueio. Sem continuacao exata, nao pareia. */
          const esperados = new Set(Array.from({length: restMenorSeg.length},
            (_, k) => `${baseNumSeq}${ultimoNumSeq + 1 + k}`));
          const seqSeg = restMaiorSeg.filter(x => esperados.has(chaveApi(x)));
          const ordemSeq = seqSeg.map(x => Number(chaveApi(x).slice(baseNumSeq.length)));
          if (seqSeg.length === restMenorSeg.length
              && ordemSeq.every((n, k) => k === 0 || n === ordemSeq[k - 1] + 1)) {
            seqSeg.forEach((x, k) => { paresSup.set(x, restMenorSeg[k]); usados.add(restMenorSeg[k]); });
          }
        }
        prevMaior = aMaior; prevMenor = aMenor;
      }
      const extrasSup = new Map(); // maior -> [menor duplicado mesma identidade]
      menor.forEach(cand => {
        if (!Array.isArray(cand) || usados.has(cand)) return;
        const ak = chaveApi(cand);
        if (!ak) return;
        const dono = maior.find(x => Array.isArray(x) && chaveApi(x) === ak);
        if (dono) {
          if (!extrasSup.has(dono)) extrasSup.set(dono, []);
          extrasSup.get(dono).push(cand);
          usados.add(cand);
        }
      });
      const montarListaSup = () => maior.map(x => {
        if (!Array.isArray(x)) return x;
        let item = x;
        const par = paresSup.get(x);
        if (Array.isArray(par)) item = transferir(item, par);
        for (const extra of extrasSup.get(x) || []) item = transferir(item, extra);
        return item;
      });
      const perdeDesbloqueio = menor.some(cand =>
        Array.isArray(cand) && cand[5] && !usados.has(cand));
      if (!perdeDesbloqueio) {
        return {lista: montarListaSup(), matches, subconjunto: false, base: maiorEhA ? 'a' : 'b',
          migrouIdentidade: true, fallbackIndice: false, superset: true};
      }
      /* Descongelamento autoritativo: se o lado maior ja traz desbloqueios reais
         (pasta Steam/PSN/PC) cobrindo todos os donos nomeados da menor e done >= menor,
         adota a maior completa com api_name em vez de congelar pra sempre. */
      const maiorSticky = maiorEhA ? !!opts?.rcStickyA : !!opts?.rcStickyB;
      const candDescong = (desbloq(maior) > 0 || maiorSticky) ? montarListaSup() : null;
      const perdeuNamed = candDescong && menor.some(cand => {
        const ak = chaveApi(cand);
        return ak && cand[5] && !candDescong.some(x => Array.isArray(x) && chaveApi(x) === ak && x[5]);
      });
      if (candDescong && !perdeuNamed && (maiorSticky || desbloq(candDescong) >= desbloq(menor))) {
        return {lista: candDescong, matches, subconjunto: false, base: maiorEhA ? 'a' : 'b',
          migrouIdentidade: true, fallbackIndice: false, superset: true, descongelado: true};
      }
      if (idsMaior.size > idsMenor.size && maior.length > menor.length) {
        supersetRecusadoTotFinal = maior.length;
        listaRecusadaArr = maior;
      }
    }
  }
  /* Renomeio alinhado de api_name: adota o lado mais recente. Auditoria
     10: transferir por posicao absoluta movia desbloqueio de item com
     identidade casada pra outro dono (API_5 desbloqueado virava
     API_6). Item com identidade casada so recebe do seu par; posicao
     (relativa, entre os nao casados) so pros renomeados sem par. */
  if (!supersetRecusadoTotFinal && matches > 0 && listasAlinhadasRenomeio(a, b)) {
    const ultA = Number(opts?.ultA) || 0, ultB = Number(opts?.ultB) || 0;
    /* Tamanhos diferentes (DLC): adota a maior, senao o DLC some. */
    const baseEhA = a.length !== b.length ? a.length > b.length : ultA > ultB;
    const baseArr = baseEhA ? a : b;
    const outraArr = baseEhA ? b : a;
    const paresBase = baseEhA === maiorEhA ? new Map(pares) : paresInvertidos();
    const outraUsada = new Set(paresBase.values());
    const baseSemPar = baseArr.filter(x => Array.isArray(x) && !paresBase.has(x));
    const outraSemPar = outraArr.filter(x => Array.isArray(x) && !outraUsada.has(x));
    /* Nao casados: nome unico primeiro, depois ordem relativa. */
    const contaNome = arr => {
      const mapa = new Map();
      arr.forEach(x => {
        const nk = chaveNome(x);
        if (nk) mapa.set(nk, mapa.has(nk) ? null : x);
      });
      return mapa;
    };
    const nomeBase = contaNome(baseSemPar), nomeOutra = contaNome(outraSemPar);
    const idsBaseSet = new Set(baseArr.map(chaveApi).filter(Boolean));
    const idsOutraSet = new Set(outraArr.map(chaveApi).filter(Boolean));
    const pareamentoRenSeguro = (x, cand) => {
      const ak = chaveApi(x), ck = chaveApi(cand);
      if (ck && ck !== ak && idsBaseSet.has(ck)) return false;
      if (ak && ak !== ck && idsOutraSet.has(ak)) return false;
      return true;
    };
    const outraPareada = new Set();
    baseSemPar.forEach(x => {
      const nk = chaveNome(x);
      const cand = nk ? nomeOutra.get(nk) : null;
      if (cand && nomeBase.get(nk) === x && !outraPareada.has(cand)
          && pareamentoRenSeguro(x, cand)) {
        paresBase.set(x, cand);
        outraPareada.add(cand);
      }
    });
    const restoOutra = outraSemPar.filter(x => !outraPareada.has(x));
    const prefLen = Math.min(a.length, b.length);
    baseSemPar.forEach(x => {
      if (paresBase.has(x) || baseArr.indexOf(x) >= prefLen) return;
      const idx = restoOutra.findIndex(cand => pareamentoRenSeguro(x, cand));
      if (idx < 0) return;
      paresBase.set(x, restoOutra.splice(idx, 1)[0]);
    });
    const lista = baseArr.map(x => {
      if (!Array.isArray(x)) return x;
      const outra = paresBase.get(x);
      return Array.isArray(outra) ? transferir(x, outra) : x;
    });
    return {lista, matches, subconjunto: false, base: baseEhA ? 'a' : 'b',
      migrouIdentidade: true, fallbackIndice: false, renomeio: true,
      ...(supersetRecusadoTotFinal ? {supersetRecusadoTot: supersetRecusadoTotFinal} : {})};
  }
  if (matches === 0) {
    /* Migração de identidade: adota o lado com identidade sem entregar
       desbloqueio para DLC inserido no inicio/meio (casa icone/nome unico
       antes; posicao so dentro de segmentos sem insercao). */
    if ((forteA && apiB === 0) || (forteB && apiA === 0)) {
      const baseEhA = forteA && apiB === 0;
      const baseArr = baseEhA ? a : b;
      const outraArr = baseEhA ? b : a;
      const usadosMig = new Set();
      const paresMig = new Map();
      const chaveIcone = x => {
        if (!Array.isArray(x)) return '';
        const u = (typeof x[2] === 'string' && x[2].trim()) || (typeof x[3] === 'string' && x[3].trim()) || '';
        return u ? u.trim().toLowerCase() : '';
      };
      const parearPorChaveUnica = extrair => {
        const mapO = new Map(), mapB = new Map();
        outraArr.forEach(y => {
          if (!Array.isArray(y) || usadosMig.has(y)) return;
          const k = extrair(y);
          if (k) mapO.set(k, mapO.has(k) ? null : y);
        });
        baseArr.forEach(x => {
          if (!Array.isArray(x) || paresMig.has(x)) return;
          const k = extrair(x);
          if (k) mapB.set(k, mapB.has(k) ? null : x);
        });
        for (const [k, x] of mapB) {
          const y = x ? mapO.get(k) : null;
          if (x && y && !usadosMig.has(y)) { paresMig.set(x, y); usadosMig.add(y); }
        }
      };
      parearPorChaveUnica(chaveIcone);
      parearPorChaveUnica(chaveNome);
      const baseSticky = baseEhA ? !!opts?.rcStickyA : !!opts?.rcStickyB;
      if (paresMig.size === 0 && outraArr.length >= 2 && baseArr.length >= outraArr.length) {
        /* PT->EN com DLC no inicio/meio/fim: se as identidades da base
           formam UMA sequencia numerica consecutiva do tamanho da
           lista antiga e o resto sao extras, a sequencia prova o
           pareamento por ordem e os extras (DLC) ficam travados.
           Grupo ambiguo ou fora de ordem nao pareia (recusa com
           marcador de destrave, sem tot fantasma). */
        const grupos = new Map();
        baseArr.forEach((x, bi) => {
          const m = /^(.+?)(\d+)$/.exec(chaveApi(x));
          if (!m) return;
          if (!grupos.has(m[1])) grupos.set(m[1], []);
          grupos.get(m[1]).push({x, bi, n: Number(m[2])});
        });
        const candidatos = [...grupos.values()].filter(g =>
          g.length === outraArr.length
          && g.every((item, k) => k === 0 || (item.n === g[k - 1].n + 1 && item.bi > g[k - 1].bi)));
        if (candidatos.length === 1) {
          const seq = candidatos[0];
          const parPorItem = new Map(seq.map((item, k) => [item.x, outraArr[k]]));
          const lista = baseArr.map(x => {
            const par = parPorItem.get(x);
            return Array.isArray(par) ? transferir(x, par) : x;
          });
          return {lista, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b',
            migrouIdentidade: true, fallbackIndice: false, sequenciaProvada: true};
        }
      }
      const prefixoSeqLimpo = baseArr.length > outraArr.length && outraArr.length >= 2 && (() => {
        const seg = baseArr.slice(0, outraArr.length);
        let pref = null, n0 = -1;
        return seg.every((x, idx) => {
          const m = /^(.+?)(\d+)$/.exec(chaveApi(x));
          if (!m) return false;
          const n = Number(m[2]);
          if (idx === 0) { pref = m[1]; n0 = n; return n0 === 0 || n0 === 1; }
          return m[1] === pref && n === n0 + idx;
        });
      })();
      if (paresMig.size === 0 && (baseArr.length === outraArr.length || prefixoSeqLimpo)) {
        const lim = Math.min(baseArr.length, outraArr.length);
        const lista = baseArr.map((x, idx) => {
          if (!Array.isArray(x) || idx >= lim) return x;
          const par = outraArr[idx];
          return Array.isArray(par) ? transferir(x, par) : x;
        });
        return {lista, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: true, fallbackIndice: false};
      }
      if (paresMig.size > 0) {
        const ancoraIdx = [];
        baseArr.forEach((x, bi) => {
          const y = paresMig.get(x);
          if (y) {
            const oi = outraArr.indexOf(y);
            if (!ancoraIdx.length || oi > ancoraIdx[ancoraIdx.length - 1][1]) ancoraIdx.push([bi, oi]);
          }
        });
        const paresPos = new Map();
        const pontos = [[-1, -1], ...ancoraIdx, [baseArr.length, outraArr.length]];
        for (let s = 0; s < pontos.length - 1; s++) {
          const [b0, o0] = pontos[s], [b1, o1] = pontos[s + 1];
          const lenB = b1 - b0 - 1, lenO = o1 - o0 - 1;
          if (lenB > 0 && lenB === lenO) {
            for (let k = 1; k <= lenB; k++) {
              const bx = baseArr[b0 + k], oy = outraArr[o0 + k];
              if (Array.isArray(bx) && Array.isArray(oy) && !paresMig.has(bx) && !usadosMig.has(oy)) {
                paresPos.set(bx, oy);
              }
            }
          }
        }
        const lista = baseArr.map(x => {
          if (!Array.isArray(x)) return x;
          const par = paresMig.get(x) || paresPos.get(x);
          return Array.isArray(par) ? transferir(x, par) : x;
        });
        return {lista, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: true, fallbackIndice: false};
      }
      if (baseSticky || contarUnicosConqSync(baseArr).done >= contarUnicosConqSync(outraArr).done) {
        /* baseSticky: lista com identidade ja adotada com resumo
           confirmado nao volta pra lista sem identidade. */
        return {lista: baseArr, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: true, fallbackIndice: false};
      }
      return {lista: outraArr, matches: 0, subconjunto: false, base: baseEhA ? 'b' : 'a', migrouIdentidade: false, fallbackIndice: false,
        supersetRecusadoTot: baseArr.length, listaRecusadaArr: baseArr};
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
    const rA = desbloq(a), rB = desbloq(b);
    const baseEhA = rA > rB ? true : (rB > rA ? false : maiorEhA);
    return {lista: baseEhA ? a : b, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false};
  }
  /* Match parcial: adota o lado com mais desbloqueios reais da lista (empate: maior)
     e transfere só os casados — nada é anexado, tot não infla. */
  const rA = desbloq(a), rB = desbloq(b);
  const baseEhA = rA > rB ? true : (rB > rA ? false : maiorEhA);
  const lista = baseEhA === maiorEhA ? montar(maior, pares) : montar(menor, paresInvertidos());
  return {lista, matches, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false,
    ...(supersetRecusadoTotFinal ? {supersetRecusadoTot: supersetRecusadoTotFinal, listaRecusadaArr} : {})};
}

/* Rede de seguranca acumulativa (auditoria 10) sobre qualquer ramo da
   mescla: desbloqueio so some por edicao manual do Pedro (override na
   cfg, nunca a lista). Identidade presente nos dois lados e
   desbloqueada em algum deles fica desbloqueada no dono certo; se a
   lista adotada ainda assim tiver menos desbloqueios que o lado mais
   desbloqueado, a adocao e recusada e fica esse lado (com os casados
   do outro transferidos) — import entao recusa honesto pela guarda de
   lista adotada, sync preserva o progresso. Tot nunca passa do maior
   lado porque nada e anexado. */
function mesclarListasConquistas(listaA, listaB, doneA = 0, doneB = 0, opts = {}){
  const a = Array.isArray(listaA) ? listaA : [];
  const b = Array.isArray(listaB) ? listaB : [];
  const resultado = mesclarListasConquistasInterna(a, b, doneA, doneB, opts);
  const chaveApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
  const desbloq = arr => contarUnicosConqSync(arr).done;
  const tsDesbloq = new Map();
  for (const arr of [a, b]) {
    for (const x of arr) {
      const ak = chaveApi(x);
      if (!ak || !x[5]) continue;
      const ts = Number(x[6] || 0);
      if (!tsDesbloq.has(ak) || (ts && ts < tsDesbloq.get(ak))) tsDesbloq.set(ak, ts);
    }
  }
  let lista = Array.isArray(resultado.lista) ? resultado.lista : [];
  const idsDesbloqFinal = new Set(lista.filter(x => x && x[5]).map(chaveApi).filter(Boolean));
  const reparadas = new Set();
  lista = lista.map(x => {
    if (!Array.isArray(x) || x[5]) return x;
    const ak = chaveApi(x);
    if (!ak || !tsDesbloq.has(ak) || idsDesbloqFinal.has(ak) || reparadas.has(ak)) return x;
    reparadas.add(ak);
    const copia = [...x];
    copia[5] = 1;
    copia[6] = tsDesbloq.get(ak) || 0;
    return copia;
  });
  const supRec = resultado.supersetRecusadoTot || 0;
  /* Lista ja adotada com resumo confirmado (sticky) nao e recusada de
     volta: o done/resumo cobre a subconta da lista. */
  const baseSticky = resultado.base === 'a' ? !!opts?.rcStickyA : !!opts?.rcStickyB;
  if (baseSticky || desbloq(lista) >= Math.max(desbloq(a), desbloq(b))) {
    return {...resultado, lista, ...(supRec ? {supersetRecusadoTot: supRec} : {})};
  }
  /* Recusa a adocao que perderia desbloqueio sem par. (Auditoria 15:
     apiA/apiB/canonListaConq eram referencias fora de escopo neste
     ramo latente — ReferenceError se alcancado.) */
  const apiA = new Set(a.map(chaveApi).filter(Boolean)).size;
  const apiB = new Set(b.map(chaveApi).filter(Boolean)).size;
  const baseEhA = desbloq(a) !== desbloq(b) ? desbloq(a) > desbloq(b)
    : (a.length !== b.length ? a.length > b.length
      : (apiA !== apiB ? apiA > apiB : canonListaConqSync(a) >= canonListaConqSync(b)));
  const baseArr = baseEhA ? a : b;
  const outraArr = baseEhA ? b : a;
  const filaOutra = new Map();
  outraArr.forEach(x => {
    const ak = chaveApi(x);
    if (!ak) return;
    if (!filaOutra.has(ak)) filaOutra.set(ak, []);
    filaOutra.get(ak).push(x);
  });
  const nomeOutra = new Map();
  outraArr.forEach(x => {
    const nk = (Array.isArray(x) && x[0]) ? String(x[0]).toLowerCase() : '';
    if (nk) nomeOutra.set(nk, nomeOutra.has(nk) ? null : x);
  });
  const nomeBaseConta = new Map();
  baseArr.forEach(x => {
    const nk = (Array.isArray(x) && x[0]) ? String(x[0]).toLowerCase() : '';
    if (nk) nomeBaseConta.set(nk, (nomeBaseConta.get(nk) || 0) + 1);
  });
  const outraUsada = new Set();
  const listaSegura = baseArr.map(x => {
    if (!Array.isArray(x)) return x;
    const ak = chaveApi(x);
    let par = null;
    if (ak && filaOutra.has(ak)) {
      par = filaOutra.get(ak).find(cand => !outraUsada.has(cand)) || null;
    } else {
      const nk = x[0] ? String(x[0]).toLowerCase() : '';
      const cand = nk && nomeBaseConta.get(nk) === 1 ? nomeOutra.get(nk) : null;
      const ck = cand ? chaveApi(cand) : '';
      if (cand && !outraUsada.has(cand) && !(ak && ck)
          && !(ck && baseArr.some(y => chaveApi(y) === ck))) par = cand;
    }
    if (!par) return x;
    outraUsada.add(par);
    if (!par[5] || x[5]) return x;
    const copia = [...x];
    copia[5] = 1;
    copia[6] = Number(par[6] || 0);
    return copia;
  });
  return {lista: listaSegura, matches: resultado.matches || 0, subconjunto: false,
    base: baseEhA ? 'a' : 'b', migrouIdentidade: false, fallbackIndice: false,
    recusouPerda: true, listaRecusadaArr: outraArr,
    ...(supRec ? {supersetRecusadoTot: supRec} : {})};
}

/* Conquistas sincronizadas por jogo (documentos separados no Firestore):
   a mescla nunca rebaixa progresso nem apaga lista completa. */
function mesclarEntradaConquista(local, remoto){
  if (!local) return canonizarEntradaConquista(remoto);
  if (!remoto) return canonizarEntradaConquista(local);
  const aL = parseAchsSeguro(local.achsStr ?? local.achs);
  const aR = parseAchsSeguro(remoto.achsStr ?? remoto.achs);
  const locCorrupto = typeof local.achsStr === 'string' && local.achsStr.length > 2 && !aL;
  const remCorrupto = typeof remoto.achsStr === 'string' && remoto.achsStr.length > 2 && !aR;
  const decL = decisaoConquistaSync(local, aL);
  const decR = decisaoConquistaSync(remoto, aR);
  const stickyDe = (ent, dec) => !!(ent.resumoConfirmado
    || (dec.confirmado && (dec.platina || dec.done >= dec.tot)
      && (!dec.u || dec.done > dec.u.done || dec.tot > dec.u.tot
        || (dec.platina && dec.u.temTravado))));
  const stickyL = stickyDe(local, decL);
  const stickyR = stickyDe(remoto, decR);
  const doneCandL = decL.absurdo && !decL.u ? 0 : decL.done;
  const doneCandR = decR.absurdo && !decR.u ? 0 : decR.done;
  let base;
  if (doneCandR > doneCandL) base = remoto;
  else if (doneCandL > doneCandR) base = local;
  else base = numConq(remoto.ult) >= numConq(local.ult) ? remoto : local;
  const outra = base === remoto ? local : remoto;
  const out = {...outra, ...base};
  delete out.achs;
  delete out.listaRecusada;
  out.ult = Math.max(numConq(local.ult), numConq(remoto.ult));

  const transferirCasadosPara = (baseArr, outraArr) => {
    const porApi = new Map(), porNome = new Map();
    outraArr.forEach(y => {
      if (!Array.isArray(y)) return;
      const ak = chaveApiConqSync(y);
      const nk = y[0] ? String(y[0]).trim().toLowerCase() : '';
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
      const ak = chaveApiConqSync(x);
      const nk = x[0] ? String(x[0]).trim().toLowerCase() : '';
      const entryApi = ak ? porApi.get(ak) : null;
      const y = entryApi ? entryApi.ref : (nk ? porNome.get(nk) : null);
      if (!entryApi && !Array.isArray(y)) return x;
      /* Nome so transfere sem identidade conflitante dos dois lados. */
      if (!entryApi && ak && chaveApiConqSync(y)) return x;
      const yDone = entryApi ? entryApi.done : !!y[5];
      const yTs = entryApi ? entryApi.ts : Number(y[6] || 0);
      const c = [...x];
      if (yDone && !c[5]) { c[5] = 1; c[6] = yTs; }
      else if (c[5] && yDone && yTs && (!c[6] || yTs < Number(c[6]))) c[6] = yTs;
      /* Campos vazios preenchem do par (tipo platinum incluso), igual
         a transferencia interna — senao platina nascia na remescla. */
      if (Array.isArray(y)) {
        for (let i = 0; i < Math.max(c.length, y.length); i++) {
          if (!c[i] && y[i]) c[i] = y[i];
        }
      }
      return c;
    });
  };

  /* Destrave de adocao recusada: marcador num lado + reimport do outro
     (ult novo ou mais desbloqueios na lista recusada) adota a lista
     recusada com casados transferidos; done/platina via resumo. */
  const destraveDe = (entMarcador, listaOutro, ultOutro) => {
    const marcador = typeof entMarcador?.listaRecusada === 'string' ? entMarcador.listaRecusada : '';
    const m = /^([0-9]+):([0-9a-f]{16}):([0-9]+):([0-9]+)$/.exec(marcador);
    if (!m || !listaOutro) return false;
    const assinatura = assinaturaListaConqSync(listaOutro, 0);
    if (!assinatura.startsWith(`${m[1]}:${m[2]}:`)) return false;
    const visOutro = statsListaConqSync(listaOutro).done;
    return numConq(ultOutro) > Number(m[3]) || visOutro > Number(m[4]);
  };

  let listaFinal = null;
  let recusadaArr = null;
  let recusadaEhLocal = false;
  let destravou = false;
  if (aL && aR) {
    if (destraveDe(local, aR, remoto.ult)) {
      listaFinal = transferirCasadosPara(aR, aL);
      destravou = true;
    } else if (destraveDe(remoto, aL, local.ult)) {
      listaFinal = transferirCasadosPara(aL, aR);
      destravou = true;
    } else {
      const m = mesclarListasConquistas(aL, aR, doneCandL, doneCandR,
        {ultA: numConq(local.ult), ultB: numConq(remoto.ult),
          rcStickyA: stickyL, rcStickyB: stickyR});
      listaFinal = m.lista;
      if (m.listaRecusadaArr) {
        recusadaArr = m.listaRecusadaArr;
        recusadaEhLocal = recusadaArr === aL;
      }
      /* Anti-flip contra a maior lista VISTA (auditoria 15): completa
         nao encolhe so porque o tot do lado maior estava inflado ou a
         mescla interna adotou o lado com mais desbloqueios. Recusa
         registrada (superset/PT->EN/perda) nao flipa: destrave e pelo
         marcador. Maior lista sem identidade nao derruba lista com
         identidade ja adotada. */
      const uL = statsListaConqSync(aL), uR = statsListaConqSync(aR);
      const uM = statsListaConqSync(listaFinal);
      const maiorVista = Math.max(uL.tot, uR.tot);
      if (!recusadaArr && uM.tot < maiorVista) {
        const maiorEhLocal = uL.tot >= uR.tot;
        const maiorArr = maiorEhLocal ? aL : aR;
        const outraArr = maiorEhLocal ? aR : aL;
        const apiMaior = new Set(maiorArr.map(chaveApiConqSync).filter(Boolean)).size;
        const apiFinal = new Set(listaFinal.map(chaveApiConqSync).filter(Boolean)).size;
        const decMaior = maiorEhLocal ? decL : decR;
        const menorTot = Math.min(numConq(local.tot), numConq(remoto.tot));
        const finalCompleta = menorTot > 0 && uM.tot >= menorTot;
        const finalAdotada = m.base === 'a' ? !!local.identidadeAdotada : !!remoto.identidadeAdotada;
        if (apiMaior >= apiFinal
            || (decMaior.completaReal && !finalCompleta && !finalAdotada)) {
          if (m.migrouIdentidade && apiFinal > apiMaior) {
            /* Completa sem identidade vence agora, mas a lista com
               identidade fica registrada pra destrave no reimport. */
            recusadaArr = listaFinal;
            recusadaEhLocal = m.base === 'a';
          }
          listaFinal = transferirCasadosPara(maiorArr, outraArr);
        }
      }
    }
  } else if (aL || aR) {
    const lista = aL || aR;
    const entLista = aL ? local : remoto;
    const entSemLista = aL ? remoto : local;
    const corruptoSemLista = aL ? remCorrupto : locCorrupto;
    const doneSemLista = aL ? doneCandR : doneCandL;
    /* So recusa lista totalmente zerada sobre resumo com progresso;
       lista com desbloqueios reais e preservada. Recusa registrada
       com marcador: reimport destrava e adota a lista. */
    if (destraveDe(entSemLista, lista, entLista.ult)) {
      listaFinal = lista;
      destravou = true;
    } else if (!corruptoSemLista && doneSemLista > 0 && statsListaConqSync(lista).done === 0
        && !(aL ? stickyL : stickyR)) {
      listaFinal = null;
      recusadaArr = lista;
      recusadaEhLocal = !!aL;
    } else {
      listaFinal = lista;
    }
    void entLista; void entSemLista;
  }
  if (listaFinal) listaFinal = coalescerListaConqSync(listaFinal);
  const uF = listaFinal ? statsListaConqSync(listaFinal) : null;

  /* Tot nunca infla/fantasma: candidatos sao os unicos da lista final e
     o tot de lado confirmado ou com lista completa real — nunca o tot
     do lado recusado nem tot inflado de parcial incompativel. */
  const totCandidatos = [uF ? uF.tot : 0];
  if (!recusadaEhLocal && !decL.absurdo && (decL.confirmado || decL.completaReal)) totCandidatos.push(decL.tot);
  if (!(recusadaArr && !recusadaEhLocal) && !decR.absurdo && (decR.confirmado || decR.completaReal)) totCandidatos.push(decR.tot);
  /* Parcial sem contradicao (nenhuma lista completa vista) preserva o
     tot do resumo, igual ao canon; tot inflado so cai quando uma
     completa/confirmado prova outro total. */
  if (listaFinal && Math.max(...totCandidatos) <= (uF ? uF.tot : 0)
      && !decL.completaReal && !decR.completaReal && !recusadaArr) {
    if (!decL.absurdo && !decL.fantasma) totCandidatos.push(numConq(local.tot));
    if (!decR.absurdo && !decR.fantasma) totCandidatos.push(numConq(remoto.tot));
  }
  if (!listaFinal && Math.max(...totCandidatos) === 0) totCandidatos.push(decL.tot, decR.tot);
  const totFinal = Math.max(...totCandidatos);
  /* Uniao de donos so com sobreposicao de identidades entre as listas
     (mesmo jogo provado); listas incompativeis nao somam donos. */
  const idsL = new Set((aL || []).map(chaveApiConqSync).filter(Boolean));
  const idsR = new Set((aR || []).map(chaveApiConqSync).filter(Boolean));
  const sobrepoeIds = [...idsL].some(id => idsR.has(id));
  const donosIds = new Set();
  if (sobrepoeIds) {
    for (const arr of [aL, aR]) {
      for (const x of arr || []) {
        const ak = chaveApiConqSync(x);
        if (ak && x[5]) donosIds.add(ak);
      }
    }
  }
  /* Uniao de donos so conta quando nenhum resumo ja esta a frente da
     lista (senao remescla contaria dono ausente duas vezes). */
  const uniaoVale = sobrepoeIds
    && doneCandL <= (aL ? statsListaConqSync(aL).done : 0)
    && doneCandR <= (aR ? statsListaConqSync(aR).done : 0);
  const idsFinalDonos = listaFinal
    ? new Set(listaFinal.map(chaveApiConqSync).filter(Boolean)) : new Set();
  const ausentesDonos = [...donosIds].filter(id => !idsFinalDonos.has(id)).length;
  const doneFinal = listaFinal
    ? Math.max(doneCandL, doneCandR, uF.done,
        uniaoVale && uF.done + ausentesDonos <= totFinal ? uF.done + ausentesDonos : 0)
    : Math.max(decL.done, decR.done);
  out.tot = totFinal;
  out.done = doneFinal;
  if (decL.platina || decR.platina) out.platina = 1;
  else delete out.platina;
  if (stickyL || stickyR || destravou) out.resumoConfirmado = 1;
  else delete out.resumoConfirmado;
  if (listaFinal) out.achsStr = JSON.stringify(listaFinal);
  else delete out.achsStr;
  const {ent: decidido, dec} = aplicarDecisaoConqSync(out, listaFinal);
  Object.assign(out, decidido);
  if (!dec.platina) delete out.platina;
  if (!dec.resumoConfirmado && !(doneFinal > (uF ? uF.done : 0) && !dec.fantasma)) {
    delete out.resumoConfirmado;
  } else {
    out.resumoConfirmado = 1;
  }
  /* Dono com identidade ausente da lista final: done cobre pela uniao
     de donos e resumoConfirmado marca a subconta da lista. */
  if (listaFinal && donosIds.size) {
    const idsFinal = new Set(listaFinal.map(chaveApiConqSync).filter(Boolean));
    const ausentes = [...donosIds].filter(id => !idsFinal.has(id)).length;
    if (ausentes > 0) {
      out.resumoConfirmado = 1;
      if (uniaoVale && out.done < Math.min(out.tot, uF.done + ausentes)) {
        out.done = Math.min(out.tot, uF.done + ausentes);
      }
      if (out.tot > 0 && out.done >= out.tot) out.platina = 1;
    }
  }
  if (destravou) out.identidadeAdotada = 1;
  else if (!listaFinal || (!local.identidadeAdotada && !remoto.identidadeAdotada)) {
    delete out.identidadeAdotada;
  } else {
    const idsFinaisAdot = new Set(listaFinal.map(chaveApiConqSync).filter(Boolean));
    const ladoAdotado = local.identidadeAdotada ? aL : aR;
    const idsAdotados = (ladoAdotado || []).map(chaveApiConqSync).filter(Boolean);
    if (idsAdotados.length && idsAdotados.every(id => idsFinaisAdot.has(id))) {
      out.identidadeAdotada = 1;
    } else {
      delete out.identidadeAdotada;
    }
  }
  if (recusadaArr && !destravou) {
    out.listaRecusada = assinaturaListaConqSync(recusadaArr,
      recusadaEhLocal ? local.ult : remoto.ult);
  } else if (!destravou) {
    /* Marcador persiste ate destrave ou adocao da lista recusada,
       mesmo numa remescla sem o lado recusado. */
    const assinaturaFinal = listaFinal ? assinaturaListaConqSync(listaFinal, 0) : '';
    const marcadores = [local.listaRecusada, remoto.listaRecusada]
      .filter(m => typeof m === 'string'
        && /^[0-9]+:[0-9a-f]{16}:[0-9]+:[0-9]+$/.test(m)
        && !assinaturaFinal.startsWith(m.split(':').slice(0, 2).join(':') + ':'))
      .sort();
    if (marcadores.length) out.listaRecusada = marcadores[0];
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
function mesclarConqCfg(base, local, remoto, carimbosLocal, carimbosRemoto){
  const semBase = base == null;
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const b = obj(base), l = obj(local), r = obj(remoto);
  const campoObj = (o, campo) => obj(lerMapaSeguro(o, campo));
  /* Ambos mudaram: desempate simetrico (maior JSON canonico vence nos
     dois aparelhos), nao 'remoto sempre' — que divergia conforme quem
     recebia. Valor numerico maior = marca mais recente. */
  const desempateCfg = (vl, vr) => {
    if (vl === undefined) return vr;
    if (vr === undefined) return vl;
    return chaveDesempateSync(vl) >= chaveDesempateSync(vr) ? vl : vr;
  };

  const carCfgL = carimbosLocal || {}, carCfgR = carimbosRemoto || {};
  const tsCfg = (car, chave) => { const n = Number(car[chave]); return Number.isFinite(n) && n > 0 ? n : 0; };
  /* Irmao velho: lado que nao mudou vs base mas tem carimbo (adicao ou
     tombstone) mais novo que o lado mudado e a edicao confirmada. */
  const confirmadoVence = (sub, id, ladoNaoMudou, tsValorBase) => {
    const carNao = ladoNaoMudou === 'local' ? carCfgL : carCfgR;
    const carMud = ladoNaoMudou === 'local' ? carCfgR : carCfgL;
    const tsMud = Math.max(tsCfg(carMud, `conquistasCfg.${sub}|${id}`),
      tsCfg(carMud, `conquistasCfg.${sub}|${id}|__excluido`));
    /* O timestamp gravado na marca (travados/removidos) so prova
       readicao contra um tombstone/carimbo explicito mais velho dele.
       Sem prova explicita do lado que mudou, ele nao pode ressuscitar
       exclusao: era o que desfazia o destrave combinado aninhado sem
       tombstones (lado remoto voltava inteiro). */
    const tsNao = Math.max(tsCfg(carNao, `conquistasCfg.${sub}|${id}`),
      tsCfg(carNao, `conquistasCfg.${sub}|${id}|__excluido`),
      tsMud > 0 && Number(tsValorBase) > 0 ? Number(tsValorBase) : 0);
    return tsNao > 0 && tsNao > tsMud;
  };
  const sBaseOc = new Set((Array.isArray(b.ocultos) ? b.ocultos : []).map(String));
  const sLocOc = new Set((Array.isArray(l.ocultos) ? l.ocultos : []).map(String));
  const sRemOc = new Set((Array.isArray(r.ocultos) ? r.ocultos : []).map(String));
  const ocultosSet = new Set();
  new Set([...sBaseOc, ...sLocOc, ...sRemOc]).forEach(id => {
    const inB = sBaseOc.has(id), inL = sLocOc.has(id), inR = sRemOc.has(id);
    let fica;
    if (semBase) fica = inL || inR;
    else if (inL === inR) fica = inL;
    else if (inL === inB && confirmadoVence('ocultos', id, 'local')) fica = inL;
    else if (inR === inB && confirmadoVence('ocultos', id, 'remoto')) fica = inR;
    else fica = (inL && inR) || (inL && !inB) || (inR && !inB);
    if (fica) ocultosSet.add(id);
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
      else if (lMudou && !rMudou) v = confirmadoVence(campo, k, 'remoto', vb) ? vr : vl;
      else if (!lMudou && rMudou) v = confirmadoVence(campo, k, 'local', vb) ? vl : vr;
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
          const v = desempateCfg(vl, vr);
          if (v !== undefined) definirMapaSeguro(sub, idx, syncClone(v));
          return;
        }
        const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
        const idAninhado = appId + '|' + idx;
        let v;
        if (!lMudou && !rMudou) v = vb;
        else if (lMudou && !rMudou) v = confirmadoVence(campo, idAninhado, 'remoto', vb) ? vr : vl;
        else if (!lMudou && rMudou) v = confirmadoVence(campo, idAninhado, 'local', vb) ? vl : vr;
        else v = desempateCfg(vl, vr);
        if (v !== undefined) definirMapaSeguro(sub, idx, syncClone(v));
      });
      if (Object.keys(sub).length) definirMapaSeguro(out, appId, sub);
    });
    return out;
  };

  const escalar = (k, def) => {
    const vb = lerMapaSeguro(b, k), vl = lerMapaSeguro(l, k), vr = lerMapaSeguro(r, k);
    if (semBase) return desempateCfg(vl, vr) || def;
    const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
    if (lMudou && !rMudou) return vl ?? def;
    if (!lMudou && rMudou) return vr ?? def;
    if (!lMudou && !rMudou) return vb ?? def;
    return desempateCfg(vl, vr) ?? def;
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
    banners: mesclarMapa('banners', (vl, vr) => desempateCfg(vl, vr)),
    psnWorker,
    psnKey: String(l.psnKey || ''),
    prioridade: (prioRaw === 'psn' || prioRaw === 'melhor') ? prioRaw : 'steam'
  };
  /* Campo desconhecido da cfg (versão mais nova) mescla em três vias com
     teto, em vez de ser apagado e a deleção propagar. */
  const conhecidos = new Set(['ocultos', 'destravados', 'travados', 'destravadosId', 'travadosId', 'removidos', 'banners', 'psnWorker', 'psnKey', 'prioridade']);
  const chavesDesconhecidas = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]
    .filter(k => !conhecidos.has(k) && campoDesconhecidoSyncOk(k)));
  const orcamento = {restante: 16384};
  let nDesc = 0;
  for (const k of chavesDesconhecidas) {
    if (++nDesc > 32 || orcamento.restante <= 0) break;
    const vb = lerMapaSeguro(b, k), vl = lerMapaSeguro(l, k), vr = lerMapaSeguro(r, k);
    let v;
    if (semBase) v = desempateCfg(vl, vr);
    else {
      const lMudou = !syncIgual(vb, vl), rMudou = !syncIgual(vb, vr);
      if (!lMudou && !rMudou) v = vb;
      else if (lMudou && !rMudou) v = vl;
      else if (!lMudou && rMudou) v = vr;
      else v = syncIgual(vl, vr) ? vl : desempateCfg(vl, vr);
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

/* Id do documento a partir da chave estável do item/conquista.
   encodeURIComponent é reversível e injetivo ('%' vira %25, '/' vira
   %2F); escapamos à mão os ids que o Firestore reserva ('.', '..',
   '__...__', '__proto__') e o vazio (marcador hub-esc~v1~, que também
   escapa ids que já começam com o marcador). */
function idDocItem(id){
  let s = String(id ?? '');
  // encodeURIComponent lança em surrogate solto; troca por U+FFFD.
  s = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
  let enc;
  try { enc = encodeURIComponent(s); } catch { enc = encodeURIComponent(s.replace(/[^\x00-\x7F]/g, '?')); }
  if (!enc || s.startsWith(SYNC_ESC_PREFIXO)) enc = SYNC_ESC_PREFIXO + enc;
  if (enc === '.' || enc === '..') enc = enc.replace(/\./g, '%2E');
  if (/^__.*__$/.test(enc)) enc = '%5F' + enc.slice(1);
  return enc;
}
function idDeDocItem(docId){
  const s = String(docId ?? '');
  if (s.startsWith(SYNC_ESC_PREFIXO)) {
    try { return decodeURIComponent(s.slice(SYNC_ESC_PREFIXO.length)); }
    catch { return s.slice(SYNC_ESC_PREFIXO.length); }
  }
  try { return decodeURIComponent(s); } catch { return s; }
}

/* JSON canônico (chaves ordenadas) para o hash não depender da ordem em
   que o Firestore devolve os campos. */
function canonicoSync(v){
  if (v === null || v === undefined) return 'null';
  const t = typeof v;
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (t === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicoSync).join(',') + ']';
  if (t === 'object') {
    if (v instanceof Date) return JSON.stringify(v);
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicoSync(v[k])).join(',') + '}';
  }
  return 'null';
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
  /* Tombstone: identidade e o fato da exclusao; em/carimbo fora do hash
     pra tombstone velho nao ser reescrito (nem disparar aplicarRemoto no
     outro aparelho) a cada envio, mesmo se o em divergir entre aparelhos. */
  if (doc.excluido) return hashSyncDoc({id: doc.id, excluido: 1});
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
    if (!n || typeof n !== 'object') return;
    const id = Object.hasOwn(n, 'key') ? n.key : n.id;
    if ((typeof id === 'string' || typeof id === 'number') && !ehIdSegredoSync(String(id))) {
      ids.add(String(id)); if (!ordem.has(String(id))) ordem.set(String(id), idx);
    }
  });
  Object.keys(d.edicoes || {}).forEach(id => { if (!ehIdSegredoSync(id)) ids.add(id); });
  Object.keys(d.capas || {}).forEach(id => { if (!ehIdSegredoSync(id)) ids.add(id); });
  const novosPorId = new Map();
  (Array.isArray(d.novos) ? d.novos : []).forEach(n => {
    if (!n || typeof n !== 'object') return;
    const id = Object.hasOwn(n, 'key') ? n.key : n.id;
    if ((typeof id === 'string' || typeof id === 'number') && !ehIdSegredoSync(String(id)) && !novosPorId.has(String(id))) {
      novosPorId.set(String(id), n);
    }
  });
  const carimbosPorItem = new Map();
  const carimbosPrincipal = {};
  Object.entries(car).forEach(([caminho, ts]) => {
    const caminhoEfetivo = caminho.startsWith('lote|') ? caminho.slice('lote|'.length) : caminho;
    const [secao, entidade] = syncSplitCaminho(caminhoEfetivo);
    if (ehIdSegredoSync(entidade)) return;
    if (secao === 'edicoes' || secao === 'capas' || secao === 'novos') {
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
    if (ids.has(id) || ehIdSegredoSync(id)) return; // item presente de novo vence o tombstone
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
    const id = typeof doc.id === 'string' ? doc.id : null;
    if (id === null || id.length > 500) return;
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
  /* Leitura desembrulha a fronteira (nome reservado/vazio/longo, array
     aninhado) antes de qualquer schema/mescla. `atualizado` e Timestamp
     do SDK (tem toMillis): passa cru, sem clonar. */
  const pBruto = (principal && typeof principal === 'object') ? principal : null;
  const p = pBruto ? restaurarDeFirestoreSync({...pBruto, atualizado: undefined}) : null;
  if (p && Object.hasOwn(pBruto, 'atualizado')) p.atualizado = pBruto.atualizado;
  const docsDecodificados = docsItens
    ? (Array.isArray(docsItens) ? docsItens : Object.values(docsItens)).map(d => restaurarDeFirestoreSync(d))
    : null;
  if (!p && !docsItens) return null;
  const carPrincipal = (p && p.syncMeta && p.syncMeta.carimbos && typeof p.syncMeta.carimbos === 'object')
    ? p.syncMeta.carimbos : {};
  const temLegado = !!(p && (Array.isArray(p.novos) || (p.edicoes && typeof p.edicoes === 'object') || (p.capas && typeof p.capas === 'object')));
  const itens = docsDecodificados ? montarDadosItens(docsDecodificados) : null;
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
  /* Tombstone no principal legado (aparelho antigo excluiu) contra doc
     vivo em itens: simetrico ao tombstone de itens contra legado. Se o
     tombstone e mais novo que todos os carimbos do doc vivo, o item
     nao ressuscita. */
  const aplicarTombstonesPrincipal = lado => {
    Object.entries(carPrincipal).forEach(([c, ts]) => {
      if (!c.endsWith('|__excluido')) return;
      const [secC, id] = syncSplitCaminho(c);
      if (secC !== 'novos') return;
      const tsExcl = Number(ts) || 0;
      if (!tsExcl) return;
      const tsDoc = Math.max(0, ...Object.entries(itens ? itens.carimbos : {})
        .filter(([cc]) => {
          const [s2, e2] = syncSplitCaminho(cc);
          return e2 === id && (s2 === 'novos' || s2 === 'edicoes' || s2 === 'capas');
        })
        .map(([, t2]) => Number(t2) || 0));
      if (tsExcl >= tsDoc) {
        lado.novos = (lado.novos || []).filter(n =>
          String(n && (Object.hasOwn(n, 'key') ? n.key : n.id)) !== id);
        if (lado.edicoes) delete lado.edicoes[id];
        if (lado.capas) delete lado.capas[id];
      }
    });
    return lado;
  };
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
      /* Entidade exata: carimbo de 'a|b' nao conta pro tombstone de 'a'. */
      const tsLegado = Math.max(0, ...Object.entries(carPrincipal)
        .filter(([c]) => {
          const [secC, entC] = syncSplitCaminho(c);
          return entC === id && (secC === 'edicoes' || secC === 'capas');
        })
        .map(([, ts]) => Number(ts) || 0));
      if (tsExcl >= tsLegado) {
        legado.novos = legado.novos.filter(n =>
          String(n && (Object.hasOwn(n, 'key') ? n.key : n.id)) !== id);
        delete legado.edicoes[id];
        delete legado.capas[id];
      }
    });
    const ladoItens = aplicarTombstonesPrincipal({
      edicoes: {...itens.edicoes}, novos: [...itens.novos], capas: {...itens.capas},
      colecoes: [], perfil: {}, fontes: {}
    });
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
    const ladoItens = aplicarTombstonesPrincipal({
      edicoes: {...itens.edicoes}, novos: [...itens.novos], capas: {...itens.capas}
    });
    secoes = {edicoes: ladoItens.edicoes, novos: ladoItens.novos, capas: ladoItens.capas, ...dadosPequenos};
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
    ordemNovos: (p && Array.isArray(p.ordemNovos)) ? p.ordemNovos.filter(x => typeof x === 'string') : undefined,
    ordemColecoes: (p && Array.isArray(p.ordemColecoes)) ? p.ordemColecoes.filter(x => typeof x === 'string') : undefined,
    syncMeta: {carimbos},
    rev: p ? p.rev : undefined,
    atualizado: p ? p.atualizado : undefined
  };
}
