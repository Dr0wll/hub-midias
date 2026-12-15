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
  /* undefined (campo ausente/excluido) e distinto de null: colidir os
     dois divergia exclusao x null pra sempre. Objeto com chaves em
     ordem diferente e igual (JSON canonico, sem conflito espurio). */
  if (a === undefined || b === undefined) return a === b;
  if (canonicoSync(a) === canonicoSync(b)) return true;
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
  'seasonpass', 'battlepass', 'compass', 'bypass', 'surpass', 'trespass', 'overpass', 'underpass']);
/* Rodada 2/3/4: allowlist EXATA (authorToken/secretariaToken nao passam),
   acentos normalizados e casamento por segmento camel/snake,
   familias cred/sess/login, colados/plurais (mycred, logins, userpass, pw, tkn)
   e texto livre/headers. As tres copias (concluidas/firebase/syncmerge)
   sao identicas e testadas na mesma tabela. */
function nomeSegredoSync(k){
  if (typeof k !== 'string') return false;
  const semAcento = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const norm = semAcento.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm || SYNC_SEGREDO_PERMITIDOS.has(norm)) return false;
  const segmentos = semAcento
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const segSecretos = new Set(['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'pwd', 'pw', 'pws', 'tkn', 'tkns',
    'apikey', 'bearer', 'credential', 'credentials', 'credencial', 'credenciais', 'cred', 'creds',
    'npsso', 'sgdb', 'psnkey', 'chave', 'oauth', 'private', 'auth', 'authentication', 'authorization',
    'autenticacao', 'autorizacao', 'cookie', 'cookies', 'session', 'sessions', 'sessao', 'sessid', 'phpsessid', 'sess', 'login', 'logins',
    'pass', 'jwt', 'otp', 'pin', 'tok', 'igdb', 'tmdb', 'omdb', 'rawg', 'signature', 'sig', 'hmac',
    'code', 'verification', 'steamgriddb', 'keyvalue', 'passcode', 'passphrase', 'authcode', 'otpcode',
    'pincode', 'codigo', 'assinatura', 'totp', 'mfa', 'backupcodes', 'recoverycodes', 'seed', 'mnemonic',
    'csrf', 'xsrf', 'dsn', 'psk', 'cvv', 'cvc', 'iban', 'cpf', 'ssn', 'passport', 'passaporte',
    'certificado', 'certificate', 'cartao', 'keypair', 'connectionstring', 'databaseurl', 'redisurl',
    'mongouri', 'dbpass', 'authenticator', 'autenticador', 'refresh', 'access', 'acesso', 'contrasena',
    'passkey', 'passkeys', 'biometric', 'biometria', 'faceid', 'touchid']);
  const baseSeg = s => s.replace(/\d+$/, '');
  if (segmentos.some(s => segSecretos.has(s) || segSecretos.has(baseSeg(s)))) return true;
  if (segmentos.length > 1 && baseSeg(segmentos[segmentos.length - 1]) === 'key') return true;
  if (['token', 'secret', 'segredo', 'senha', 'password', 'passwd', 'apikey', 'bearer',
    'credential', 'credencial', 'credenciais', 'npsso', 'sgdb', 'psnkey', 'chave', 'oauth', 'privatekey',
    'authorization', 'autenticacao', 'autorizacao', 'cookie', 'session', 'sessao', 'sessid', 'phpsessid',
    'signature', 'hmac', 'steamgriddb', 'keyvalue', 'verificationcode', 'onetimecode',
    'igdb', 'tmdb', 'omdb', 'rawg', 'passcode', 'passphrase', 'authcode', 'otpcode', 'pincode',
    'accesskey', 'masterkey', 'encryptionkey', 'signingkey', 'authkey', 'workerkey', 'codigoacesso',
    'assinatura', 'backupcodes', 'recoverycodes', 'mnemonic', 'walletseed', 'connectionstring',
    'databaseurl', 'redisurl', 'mongouri', 'codigo', 'semente', 'autenticador', 'verificacao',
    'webhook', 'palavrapasse', 'palavradepasse', 'linkmagico', 'magiclink', 'resetlink', 'reseturl',
    'recoveryurl', 'signedurl', 'presignedurl', 'steamguard', 'dadosbancarios', 'cartaocredito',
    'creditcard', 'cardnumber', 'numerocartao', 'bankaccount', 'contabancaria', 'contabanco', 'keypair', 'certificado',
    'cartao', 'passaporte', 'passport', 'authenticator', 'loginsecure', 'keydata', 'keyinfo',
    'keyraw', 'keyval', 'keymaterial', 'recoveryphrase', 'seedphrase', 'secretphrase', 'magicurl',
    'inviteurl', 'verifyurl', 'confirmurl', 'invitelink', 'verifylink', 'confirmlink',
    'faceid', 'touchid', 'biometria', 'biometric', 'passkey', 'recoverykey', 'webhookurl',
    'resettoken', 'magictoken', 'invitetoken', 'contrasena'].some(x => norm.includes(x))) return true;
  if (/^(auth|private|jwt|otp|pwd|pw|pws|tkn|tkns|pin|sig|code|hmac|tok|key|pass|cred|creds|sess|login|logins|totp|mfa|seed|csrf|xsrf|dsn|psk|cvv|cvc|iban|cpf|ssn|acesso|access|refresh|codigo|secure)\d*$/.test(norm)) return true;
  if (['2fa'].includes(norm)) return true;
  if (/^(?:my|user|api|auth|db|app|psn|steam|aws|gcp|cloud|client|server|admin|valor|value|meu|minha)creds?\d*$/.test(norm)) return true;
  if (/^creds?(?:s|id|val|value|valor|data|info|key|token|pass|hash|file|json)\d*$/.test(norm)) return true;
  if (/^(?:my|user|steam|psn|dados|valor|value|auth|api|app|web|conta|account|admin|db|auto)?logins?\d*$/.test(norm)) return true;
  if (/^logins?(?:secure|usuario|user|data|info|token|key|pass|pwd|pw|id|val|value|valor|code|hash|cookie|session|url|link)\d*$/.test(norm)) return true;
  if (/(?:steam|psn|user|dados|meu|my|account|conta)logins?\d*$/.test(norm)) return true;
  if (/(?:user|db|admin|root|wifi|mail|email|smtp|ftp|ssh|vpn|proxy|app|web|login|auth|acct|account|master|old|new|my|meu|minha|sua|temp|tmp|api|client|server|secret|priv|private|key|store|vault|wallet|sudo|pin|net|lan|home|work|psn|steam|google|fb|firebase|git|github|gh|aws|sql|pg|mongo|redis)pass\d*$/.test(norm)) return true;
  if (/^(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|codigo|cred|sess)(value|valor|code|id)$/.test(norm)) return true;
  if (/^(value|valor)(auth|jwt|otp|pin|sig|code|private|tok|hmac|secret|token|pwd|pw|pws|tkn|tkns|pass|key|acesso|access|refresh|login|senha|chave|codigo|cred|sess)$/.test(norm)) return true;
  if (norm.length > 3 && norm.endsWith('key')
      && !['hotkey', 'monkey', 'donkey', 'hockey', 'turkey'].includes(norm)) return true;
  return false;
}
function limparValoresSegredoSync(texto){
  if (typeof texto !== 'string' || !texto) return texto;
  const temCodif = /\\["']|&(?:quot|#34|#39|#x27);|%3[dDaA]/i.test(texto);
  const prePass = s => s
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[oculto]')
    .replace(/\b((?:Bearer|Basic)\s+|(?:Authorization|Auth):\s*(?:Token|ApiKey|Digest|Bot|OAuth)\s+)[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\b((?:Token|ApiKey|Digest|Bot|OAuth)\s+)(?=[A-Za-z0-9._~+/=-]*(?:\d|[._~+/=-])|[A-Za-z0-9]{12,})[A-Za-z0-9._~+/=-]{2,}/gi, '$1[oculto]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[oculto]')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[oculto]')
    .replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g, '[oculto]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[oculto]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[oculto]')
    .replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[oculto]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[oculto]')
    .replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, '[oculto]')
    .replace(/(?<![A-Za-z0-9-])((?:Set-)?Cookie\s*:\s*)[^\r\n|]+/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9-])((?:X-(?:Api|Auth|Hub|SGDB|Secret|Access|Session|Token)[A-Za-z0-9-]*|Authorization)\s*:\s*(?:(?:Bearer|Basic|Token|ApiKey|Digest|Bot|OAuth|AWS4-HMAC-SHA256)\s+)?)[^\s\r\n"'|]+/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9_])(otp|pin|totp|mfa|2fa|verification\s+code|c[oó]digo(?:\s+(?:de\s+)?(?:verifica[cç][aã]o|acesso|seguran[cç]a))?)\s*(?:[:=#-]\s*|\s+)(\d{4,10})\b/gi, '$1 [oculto]')
    .replace(/(?<![A-Za-z0-9.-])((?:pass[-_]?phrase|seed[-_]?phrase|recovery[-_]?phrase|secret[-_]?phrase|mnemonic|backup[-_]?codes|recovery[-_]?codes)\s*(?::|=)\s*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\r\n;|}\]]+)/gi, '$1[oculto]')
    .replace(/(?<![A-Za-z0-9.-])(["']?)([_A-Za-zÀ-ÿ][_A-Za-zÀ-ÿ0-9.-]{1,119})\1(\s*(?::|=)\s*)(?:"([^"\r\n]{1,})"|'([^'\r\n]{1,})'|([^\s"'`,;)}\]|]{1,}))/g,
      (m, aspa, chave, sep, v1, v2, v3) => {
        if (!nomeSegredoSync(chave)) return m;
        const val = v1 ?? v2 ?? v3 ?? '';
        if (!v1 && !v2 && /^(?:null|true|false|undefined|\[oculto\])$/i.test(val)) return m;
        if (!aspa && !v1 && !v2 && /^\s*:/.test(sep)
            && /^(?:session|cookie|login|code|key|secret|token|pin|pass|chave)$/i.test(chave)
            && !/(?:\d|[_~+/=-])/.test(val) && val.length < 12) return m;
        if (v1 !== undefined) return `${aspa}${chave}${aspa}${sep}"[oculto]"`;
        if (v2 !== undefined) return `${aspa}${chave}${aspa}${sep}'[oculto]'`;
        return `${aspa}${chave}${aspa}${sep}[oculto]`;
      })
    .replace(/(?<![_A-Za-zÀ-ÿ0-9-])((?:senha|password|passwd|passphrase|secret|segredo|token|apikey|api_key|chave|credencial|credential|contrase[nñ]a|pin|otp|tkn|pwd|pw)(?:\s+(?:é|e|is|was|foi))?)[ \t]+(?!de\b|da\b|do\b|dos\b|das\b|of\b|the\b|and\b|or\b|in\b|on\b|at\b|for\b|to\b|a\b|o\b|e\b|em\b|no\b|na\b|ring\b|game\b|review\b|guide\b|tutorial\b|manager\b|vault\b|reset\b|hint\b|policy\b|status\b|mode\b|list\b|type\b|null\b|true\b|false\b|undefined\b|\[oculto\])(?:(?=\S*\d)[^\s"'`,;)}\]|]{2,}|[^\s"'`,;)}\]|]{3,})/gi,
      '$1 [oculto]')
    .replace(/(?<![A-Za-z0-9.-])([_A-Za-z0-9.-]*(?:secret|token|password|senha|apikey|chave|credencial|credential|cookie|session|tkn|pwd|pw)(?:\s+(?:é|e|is|was|foi))?)[ \t]+(?=[A-Za-z0-9._~+/=-]*(?:\d|[_~+/=-])|[A-Za-z0-9]{12,})[^\s"'`,;)}\]|]{2,}/gi,
      '$1 [oculto]');
  let res = prePass(texto);
  if (temCodif) {
    const decod = res
      .replace(/\\"/g, '"').replace(/\\'/g, "'")
      .replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&#x27;/gi, "'")
      .replace(/%3D/gi, '=').replace(/%3A/gi, ':');
    const limpoDecod = prePass(decod);
    if (limpoDecod !== decod) res = limpoDecod;
  }
  return res;
}
function ehIdSegredoSync(id){
  if (typeof id !== 'string' || !id) return false;
  if (limparUrlSegredoSync(id) !== id) return true;
  if (/^(?:jogo|av|livro)\|/i.test(id) || /^\d+$/.test(id) || /^psn:[A-Za-z0-9_-]+$/i.test(id) || /^col-[a-z0-9-]+$/i.test(id)) return false;
  if (!/\s/.test(id) && (nomeSegredoSync(id) || /[_a-z0-9-]\s*[:=]\s*[^\s]/i.test(id))) return true;
  return false;
}
/* URL conhecida (psnWorker/banner/capa/video) com userinfo ou parametro
   sensivel (?api_key=) nao vaza: limpa userinfo, parametros sensiveis e
   fragmento sensivel, preservando o resto da URL byte a byte. */
function limparUrlSegredoSync(v){
  if (typeof v !== 'string') return v;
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
        const eq = dec.indexOf('=');
        if (eq > 0 && nomeSegredoSync(dec.slice(0, eq))) continue;
        const minSeg = /^(2fa|otp|pin|token|auth|totp|mfa|code|codigo|recovery)$/i.test(dec) ? 6 : 8;
        if ((nomeSegredoSync(dec) || /^(reset|confirm|confirmar|redefinir|recuperar|magic|verify|recovery|login|cred|sess|convite|invite|2fa)$/i.test(dec)) && segs[i + 1] && segs[i + 1].length >= minSeg) { i++; continue; }
        limpos.push(seg);
      }
      return origem + limpos.join('/');
    });
    if (query) {
      const params = query.split(/[&;]/).filter(p => {
        if (!p) return false;
        const nome = p.split(/=|%3[dD]/)[0];
        let dec = nome;
        try { dec = decodeURIComponent(nome.replace(/\+/g, ' ')); } catch {}
        const norm = dec.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .toLowerCase().replace(/[^a-z0-9]/g, '');
        return !(norm === 'key' || ['sig', 'signature', 'keypairid', 'phpsessid',
          'code', 'hmac', 'xamzsignature', 'xamzcredential', 'xamzsecuritytoken',
          'reset', 'magic', 'invite', 'convite', 'verify', 'recovery', 'confirm',
          'confirmar', 'redefinir', 'recuperar', '2fa'].includes(norm)
          || nomeSegredoSync(dec));
      });
      if (params.length) out = out + '?' + params.join('&');
    }
    if (fragmento && (/(?:token|secret|api_?key|auth|password|session|cookie|jwt|otp|pin|chave|credential|signature|sig|code|hmac|sess|cred|senha|segredo|codigo|sessao|assinatura|credencial|acesso|verificacao|authenticator|refresh|access|loginsecure|steamloginsecure|convite|invite|reset|magic|verify|recovery|confirm|confirmar|redefinir|recuperar|2fa|(?:key|pass|acesso|access|auth|token|secret|senha|chave|codigo|refresh|login|cred|sess|pw|tkn)(?:valor|value))=/i.test(fragmento)
        || /^#\/?(?:2fa|otp|pin|token|auth|totp|mfa|code|codigo)\/[A-Za-z0-9._~%+-]{6,}/i.test(fragmento)
        || /^#\/?(?:reset|senha|password|recovery|confirm|verify|magic|login|cred|sess|convite|invite|redefinir|confirmar|recuperar|segredo|refresh|access|authenticator)\/[A-Za-z0-9._~%+-]{8,}/i.test(fragmento))) {
      fragmento = '';
    }
    return out + fragmento;
  };
  const s = v.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i.test(s)) return limparValoresSegredoSync(limparUma(s));
  const urlsLimpas = v.replace(/(?<![A-Za-z0-9-.])([a-z][a-z0-9+.-]{0,15}:\/\/[^\s"'<>]+|\/\/[^\s"'<>]+|(?:www\.)?(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?:\/[^\s"'<>]*)?(?:[?#][^\s"'<>]*|\/(?:auth|token|reset|senha|segredo|codigo|redefinir|confirmar|recuperar|recovery|login|cred|sess|convite|invite|magic|verify|otp|pin|2fa)[=\/][^\s"'<>]*))/gi, m => {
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
  return typeof s.toWellFormed === 'function' ? s.toWellFormed()
    : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}
function campoDesconhecidoSyncOk(k){
  return typeof k === 'string' && k.length <= 16384 && !k.includes('|') && !nomeSegredoSync(k);
}
function bytesUtf8CampoSync(s){
  if (typeof s !== 'string' || !s) return 0;
  try { return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length; } catch { return s.length * 3; }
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
  const b = syncAchatar(base), a = syncAchatar(atual);
  const prev = anterior ? syncAchatar(anterior) : null;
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
  const chaveEntidade = (secaoEnt, idEnt) => JSON.stringify([secaoEnt, String(idEnt)]);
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
      const relacionado = c => {
        const [secC, entC] = syncSplitCaminho(c);
        return entC === String(id) && secoesRelacionadas.includes(secC);
      };
      const outroMudou = [...caminhos].some(c => relacionado(c) &&
        !syncIgual(b.has(c) ? b.get(c) : undefined, (sumiuLocal ? r : l).has(c) ? (sumiuLocal ? r : l).get(c) : undefined));
      const tsExclusao = tsSeguro((sumiuLocal ? carL : carR)[prefixo + '__excluido']);
      const ladoEdicao = sumiuLocal ? r : l;
      const carEdicao = sumiuLocal ? carR : carL;
      const tsAdic = tsSeguro(carEdicao[prefixo + '__adicionado']);
      if (!outroMudou) {
        const tsVivo = Math.max(0, tsAdic, ...[...caminhos]
          .filter(c => relacionado(c) && ladoEdicao.has(c))
          .map(c => tsSeguro(carEdicao[c])));
        if (tsVivo > 0 && (tsExclusao === 0 || tsVivo > tsExclusao)) {
          secoesRelacionadas.forEach(sec => entidadesMantidas.set(chaveEntidade(sec, id), sumiuLocal ? 'remoto' : 'local'));
          conflitos.push({caminho: prefixo + '__excluido', local: sumiuLocal ? null : 'editado', remoto: sumiuRemoto ? null : 'editado', vencedor: 'edicao', em: Math.max(tsExclusao, tsVivo)});
        } else {
          secoesRelacionadas.forEach(sec => entidadesExcluidas.add(chaveEntidade(sec, id)));
        }
        return;
      }
      const tsEdicao = Math.max(0, tsAdic, ...[...caminhos].filter(c => relacionado(c)
          && !syncIgual(b.has(c) ? b.get(c) : undefined,
            ladoEdicao.has(c) ? ladoEdicao.get(c) : undefined))
        .map(c => tsSeguro(carEdicao[c])));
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
        const tsVivo = Math.max(0, tsSeguro(carVivo[`${secao}|${id}|__adicionado`]), ...[...caminhos]
          .filter(c => { const [sc, ec] = syncSplitCaminho(c);
            return ec === String(id) && secoesRel.includes(sc) && ladoVivo.has(c); })
          .map(c => tsSeguro(carVivo[c])));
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
    const equivAninhado = (x, y) => (x === undefined || y === undefined)
      ? x === y
      : canonicoSync(desembrulharLegadoSync(x)) === canonicoSync(desembrulharLegadoSync(y));
    const secaoEntC = (secaoCaminho === 'novos' || secaoCaminho === 'edicoes' || secaoCaminho === 'capas')
      ? 'novos' : (secaoCaminho === 'colecoes' ? 'colecoes' : '');
    const tsAdicL = secaoEntC ? tsSeguro(carL[`${secaoEntC}|${entidadeCaminho}|__adicionado`]) : 0;
    const tsAdicR = secaoEntC ? tsSeguro(carR[`${secaoEntC}|${entidadeCaminho}|__adicionado`]) : 0;
    const tsEfetivoL = (vl !== undefined && tsAdicL > tsAdicR) ? Math.max(tsSeguro(carL[c]), tsAdicL) : tsSeguro(carL[c]);
    const tsEfetivoR = (vr !== undefined && tsAdicR > tsAdicL) ? Math.max(tsSeguro(carR[c]), tsAdicR) : tsSeguro(carR[c]);
    if (equivAninhado(vl, vr) && (temArrayAninhadoSync(vl) || temArrayAninhadoSync(vr))) {
      vencedor = temArrayAninhadoSync(vl) ? vl : vr;
    } else if (equivAninhado(vb, vl) && equivAninhado(vb, vr)
        && (temArrayAninhadoSync(vl) || temArrayAninhadoSync(vr) || temArrayAninhadoSync(vb))) {
      vencedor = temArrayAninhadoSync(vl) ? vl : (temArrayAninhadoSync(vr) ? vr : vb);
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
      if (c.endsWith('|__excluido') || c.endsWith('|__adicionado') || c.endsWith('|__destrave') || c.endsWith('|__ordemNovos') || c.endsWith('|__ordemColecoes') || c.startsWith('conquistasCfg.')) carimbos[c] = Math.max(tsSeguro(carimbos[c]), tsSeguro(ts));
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
    if (span < Math.max(48 * 3600 * 1000, (ord.length - 1) * 8 * 3600 * 1000)) return false;
    for (let i = 0, j = 0; i < ord.length; i++) {
      while (ord[i] - ord[j] > 24 * 3600 * 1000) j++;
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
      perdidos = Object.keys(bMap).filter(k => !Object.hasOwn(aMap, k));
      chaveDe = k => `${secao}||${k}`;
    } else return vazio;
    if (!perdidos.length) return vazio;
    const detalhes = perdidos.map(id => {
      const ck = chaveDe(id);
      const tomb = Object.hasOwn(car, ck) ? Number(car[ck]) : 0;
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
      return {cobertos: 0, detalhe: [], ts: [], cobertoEf: false, marcador: 0};
    }
    const marcador = car && typeof car === 'object'
      ? Number(car[`guarda|${chavePico}|__destrave`]) || 0 : 0;
    const det = info.perdidosDetalhe;
    if (marcador > 0) {
      const cobMarc = det.filter(d => d.ts > 0 && d.ts <= marcador + 1000);
      const naoCob = det.filter(d => !(d.ts > 0 && d.ts <= marcador + 1000));
      const tsNao = naoCob.map(d => d.ts).filter(t => t > 0);
      return {cobertos: cobMarc.length, detalhe: naoCob, ts: tsNao, cobertoEf: naoCob.length === 0, marcador};
    }
    const cobTomb = det.filter(d => d.ts > 0);
    const semTs = det.filter(d => !(d.ts > 0));
    if (semTs.length > 0) {
      return {cobertos: cobTomb.length, detalhe: semTs, ts: cobTomb.map(d => d.ts), cobertoEf: false, marcador: 0};
    }
    return {cobertos: 0, detalhe: det, ts: det.map(d => d.ts).filter(t => t > 0), cobertoEf: det.length > 0, marcador: 0};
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
    const avaliarAcumLado = (ladoPref, nao, infoBruta, qBEf, picoEf, legitPasso, qAlvo, qOutro, car, forceZero) => {
      const chPerd = `${secao}#${ladoPref}#perdidos`;
      const chIds = `${secao}#${ladoPref}#perdidosIds`;
      const chAnc = `${secao}#${ladoPref}#ancora`;
      const chTs = `${secao}#${ladoPref}#ts`;
      const limparLado = () => { delete picos[chPerd]; delete picos[chIds]; delete picos[chAnc]; delete picos[chTs]; };
      if (!cBase) return {queda: false, legit: false, coberto: false, qAlvo, limparLado};
      const perdAcum = picos[chPerd] || 0;
      const ancoraAcum = picos[chAnc] || picoEf;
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
    if (avL.queda || avR.queda) {
      alertas.push({secao, lado: avL.queda ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
      if (secao === 'novos') baseSeguro = null;
      else if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes') ? [] : {};
      picos[secao] = pico;
      continue;
    }
    /* Disjuntos grandes combinados nos dois lados (>=75% da ancora): ex. 49+49
       restando 2/100 alerta e protege; 25+25 (50% < 75%) continua livre. */
    let combinadoAlertou = false;
    if (cBase && !avL.legit && !avR.legit && ['novos', 'edicoes', 'capas', 'colecoes'].includes(secao)
        && avL.perdidosEfetivos > 0 && avR.perdidosEfetivos > 0) {
      const chCombIds = `${secao}#comb#ids`, chCombAnc = `${secao}#comb#anc`;
      const combAnc = picos[chCombAnc] || Math.max(pico, qB - ((naoL ? naoL.cobertos : 0) + (naoR ? naoR.cobertos : 0)));
      const uniaoComb = perdidosNovos(chCombIds, contadosDe(chCombIds).size,
        [{perdidosDetalhe: (naoL && naoL.detalhe) || []}, {perdidosDetalhe: (naoR && naoR.detalhe) || []}], `${secao}:comb`);
      const totComb = contadosDe(chCombIds).size + uniaoComb.novos;
      if (combAnc >= 8 && totComb >= Math.ceil(combAnc * 0.75) && Math.min(qL, qR) < qB) {
        combinadoAlertou = true;
        alertas.push({secao, lado: 'ambos', combinado: true, qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
        if (secao === 'novos') baseSeguro = null;
        else if (baseSeguro) baseSeguro[secao] = (secao === 'colecoes') ? [] : {};
        picos[secao] = pico;
      } else if (uniaoComb.atuais.size) {
        if (!picos[chCombAnc] && uniaoComb.novos > 0) picos[chCombAnc] = combAnc;
        gravarContados(chCombIds, uniaoComb.contados, uniaoComb.atuais);
      }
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
      if (cBase && !av.legit && av.acumInfo && av.acumInfo.atuais.size
          && ['novos', 'edicoes', 'capas', 'colecoes'].includes(secao)) {
        if (!av.perdAcum && av.acumInfo.novos > 0) picos[av.chAnc] = av.picoEf;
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
          const perdAcum = picos[chPerd] || 0;
          const ancoraCfg = picos[chAnc] || picoEf;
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
        if (avCfgL.queda || avCfgR.queda) {
          alertas.push({secao: chavePico, lado: avCfgL.queda ? 'local' : 'remoto', qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
          baseCfgSeguro[sub] = sub === 'ocultos' ? [] : {};
          picos[chavePico] = pico;
        } else {
          const chCombIds = `${chavePico}#comb#ids`, chCombAnc = `${chavePico}#comb#anc`;
          const combAnc = picos[chCombAnc] || Math.max(pico, qB - (naoCfgL.cobertos + naoCfgR.cobertos));
          const uniaoComb = (avCfgL.perdEf > 0 && avCfgR.perdEf > 0)
            ? perdidosNovos(chCombIds, contadosDe(chCombIds).size,
              [{perdidosDetalhe: naoCfgL.detalhe || []}, {perdidosDetalhe: naoCfgR.detalhe || []}], `${chavePico}:comb`)
            : {novos: 0, contados: contadosDe(chCombIds), atuais: new Set()};
          const totComb = contadosDe(chCombIds).size + uniaoComb.novos;
          if (!avCfgL.legit && !avCfgR.legit && avCfgL.perdEf > 0 && avCfgR.perdEf > 0 && combAnc >= 8 && totComb >= Math.ceil(combAnc * 0.75) && Math.min(qL, qR) < qB) {
            alertas.push({secao: chavePico, lado: 'ambos', combinado: true, qtdBase: qB, qtdLocal: qL, qtdRemoto: qR, pico});
            baseCfgSeguro[sub] = (sub === 'ocultos' || sub === 'removidos') ? [] : {};
            picos[chavePico] = pico;
          } else {
            if (!picos[chCombAnc] && uniaoComb.novos > 0) picos[chCombAnc] = combAnc;
            if (uniaoComb.atuais.size) gravarContados(chCombIds, uniaoComb.contados, uniaoComb.atuais);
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
                if (!av.perdAcum && av.acumInfo.novos > 0) picos[av.chAnc] = av.picoEf;
                if (av.perdEf > 0) picos[av.chPerd] = av.perdEf;
                gravarContados(av.chIds, av.acumInfo.contados, av.acumInfo.atuais);
                if (av.tsAcum.length) gravarTsLista(av.chTs, av.tsAcum);
              }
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
    const analisarCampos = (secao, alvo, mapaAlvo, car, lado) => {
      if (!alvo || typeof alvo !== 'object') return;
      const ladoPrefix = lado === 'remoto' ? 'r' : 'l';
      const idsAlvoNovos = syncEntidades(alvo, 'novos');
      const idsAlvoSecao = SYNC_SECOES_LISTA.includes(secao)
        ? syncEntidades(alvo, secao) : null;
      const porCampo = new Map();
      const campoInfo = campo => {
        if (!porCampo.has(campo)) porCampo.set(campo, {campo, preenchidos: 0, mudados: 0, caminhos: []});
        return porCampo.get(campo);
      };
      mapaBase.forEach((valorBase, caminho) => {
        const [sec, entidade, campo] = syncSplitCaminho(caminho);
        if (sec !== secao) return;
        if (campo === 'key' || campo === 'id' || campo === 'adicionadoEm') return;
        if (idsAlvoSecao && !idsAlvoSecao.has(entidade)) return; // entidade excluida
        if ((secao === 'edicoes' || secao === 'capas') && idsBaseNovos.has(entidade)
            && !idsAlvoNovos.has(entidade)) return; // item excluido
        const valorAlvo = mapaAlvo.has(caminho) ? mapaAlvo.get(caminho) : undefined;
        if ((secao === 'perfil' || secao === 'fontes') && valorBase && typeof valorBase === 'object' && !Array.isArray(valorBase)) {
          const mapAlvo = (valorAlvo && typeof valorAlvo === 'object' && !Array.isArray(valorAlvo)) ? valorAlvo : {};
          const info = campoInfo(campo);
          for (const [subK, subVal] of Object.entries(valorBase)) {
            const subPreenchido = (secao === 'fontes' && campo === 'on') ? subVal === true : preenchido(subVal);
            if (!subPreenchido) continue;
            info.preenchidos++;
            const valSubAlvo = Object.hasOwn(mapAlvo, subK) ? mapAlvo[subK] : undefined;
            const mudouSub = (secao === 'fontes' && campo === 'on') ? valSubAlvo !== true : !syncIgual(subVal, valSubAlvo);
            if (mudouSub) {
              info.mudados++;
              info.caminhos.push({caminho: `${secao}||${campo}.${subK}`, carimboKey: caminho, entidade: campo, campo: subK,
                valor: syncClone(subVal), peso: 1, idsList: [`${secao}|${campo}|${subK}`]});
            }
          }
          return;
        }
        if (secao === 'colecoes' && campo === 'itens') {
          const membrosBase = Array.isArray(valorBase) ? valorBase.map(String) : [];
          const membrosAlvo = new Set((Array.isArray(valorAlvo) ? valorAlvo : []).map(String));
          const perdidos = membrosBase.filter(id => !membrosAlvo.has(id)
            && !(idsBaseNovos.has(id) && !idsAlvoNovos.has(id)));
          const info = campoInfo(campo);
          info.preenchidos += membrosBase.length;
          info.mudados += perdidos.length;
          if (perdidos.length) {
            info.caminhos.push({caminho, entidade, campo, valor: syncClone(valorBase), peso: perdidos.length,
              idsList: perdidos.map(mId => `${secao}|${campo}|${entidade}|${mId}`)});
          }
          return;
        }
        if (!preenchido(valorBase)) return;
        const campoGrupo = (secao === 'capas' && !campo) ? '_capa' : campo;
        const info = campoInfo(campoGrupo);
        info.preenchidos++;
        if (!syncIgual(valorBase, valorAlvo)) {
          info.mudados++;
          info.caminhos.push({caminho, entidade, campo, valor: syncClone(valorBase), peso: 1,
            idsList: [`${secao}|${campoGrupo}|${entidade}`]});
        }
      });
      const marcador = Number(car?.[`guarda|${secao}|__destrave`]) || 0;
      const temAlertaEntidade = alertas.some(a => a.secao === secao && (a.lado === lado || a.lado === 'ambos') && !a.campo);
      const fracPasso = temAlertaEntidade ? 0.4 : 0.5;
      const camposAlertados = [];
      for (const info of porCampo.values()) {
        if (!info.caminhos.length) continue;
        const pref = `c:${ladoPrefix}:${secao}.${info.campo}`;
        const chMud = pref + '#mud', chIds = pref + '#ids', chAnc = pref + '#anc', chTs = pref + '#ts';
        const limparAcumCampo = () => {
          delete picos[chMud]; delete picos[chIds]; delete picos[chAnc]; delete picos[chTs];
          delete picos[pref + '#t0']; delete picos[pref + '#t1']; delete picos[pref + '#comTs'];
        };
        const cobertoMarc = c => {
          const ck = c.carimboKey || c.caminho;
          const tsLote = Number(car?.['lote|' + c.caminho]) || Number(car?.['lote|' + ck]) || 0;
          if (tsLote > 0 && tsLote >= (Number(car?.[ck]) || 0)) return true;
          return marcador > 0 && Number(car?.[ck]) > 0 && Number(car?.[ck]) <= marcador + 1000;
        };
        const naoCobertos = info.caminhos.filter(c => !cobertoMarc(c));
        const pesoCoberto = info.caminhos.reduce((s, c) => s + (cobertoMarc(c) ? c.peso : 0), 0);
        const pesoAtivo = info.mudados - pesoCoberto;
        if (pesoAtivo <= 0) {
          limparAcumCampo();
          continue;
        }
        const preenchidosEfetivos = Math.max(pesoAtivo, info.preenchidos - pesoCoberto);
        const stampsAtivos = naoCobertos.flatMap(c => {
          const tsC = Number(car?.[c.carimboKey || c.caminho]) || 0;
          return Array.from({length: Math.max(1, c.peso)}, () => tsC);
        });
        const ritmoHumanoPasso = pesoAtivo >= 3 && ritmoEsparsoLegitimo(stampsAtivos, pesoAtivo);
        if (ritmoHumanoPasso) {
          limparAcumCampo();
          continue;
        }
        const minCampo = (secao === 'perfil' || secao === 'fontes') ? 3 : 5;
        const passoGrande = (pesoAtivo >= minCampo && pesoAtivo >= Math.ceil(preenchidosEfetivos * fracPasso))
          || (pesoCoberto >= minCampo && pesoAtivo >= minCampo && pesoAtivo >= Math.ceil(preenchidosEfetivos * 0.4));
        let salamiAlertou = false;
        if (!passoGrande && pesoAtivo >= 1) {
          const contados = contadosDe(chIds);
          const idsAtivos = naoCobertos.flatMap(c => c.idsList || [`${secao}|${info.campo}|${c.entidade}`]);
          const idsAtuais = new Set(idsAtivos.map(s => assinaturaPerdido(s)));
          let novosMud = 0;
          const novasAssinaturas = new Set();
          idsAtuais.forEach(s => { if (!contados.has(s)) { novosMud++; novasAssinaturas.add(s); } });
          const acumAtual = picos[chMud] || 0;
          if (acumAtual > 0 && contados.size === 0) novosMud = 0;
          const ancora = picos[chAnc] || preenchidosEfetivos;
          const efetivo = acumAtual + novosMud;
          const tsAcum = lerTsLista(chTs);
          if (novosMud > 0) {
            for (const c of naoCobertos) {
              const tsC = Number(car?.[c.carimboKey || c.caminho]) || 0;
              const novasDoCaminho = (c.idsList || []).filter(idS => novasAssinaturas.has(assinaturaPerdido(idS))).length;
              for (let q = 0; q < novasDoCaminho; q++) tsAcum.push(tsC > 0 ? tsC : 0);
            }
          }
          const ritmoAcumulado = efetivo >= 3 && ritmoEsparsoLegitimo(tsAcum, efetivo);
          if (ritmoAcumulado) {
            limparAcumCampo();
          } else {
            salamiAlertou = ancora >= minCampo && efetivo >= minCampo && efetivo >= Math.ceil(ancora * fracPasso);
            if (!salamiAlertou) {
              if (!acumAtual && novosMud > 0) picos[chAnc] = preenchidosEfetivos;
              if (efetivo > 0) picos[chMud] = efetivo;
              if (idsAtuais.size) gravarContados(chIds, contados, idsAtuais);
              if (tsAcum.length) gravarTsLista(chTs, tsAcum);
            }
          }
        }
        if (passoGrande || salamiAlertou) {
          camposAlertados.push({...info, caminhosAtivos: naoCobertos, mudadosAtivos: pesoAtivo, preenchidosEf: preenchidosEfetivos});
        }
      }
      if (!camposAlertados.length) return null;
      return {
        secao, lado, camposAlertados,
        campo: camposAlertados.map(info => info.campo).join('+'),
        qtdBase: cBase ? cBase[secao] : 0,
        qtdLocal: cLoc[secao], qtdRemoto: cRem[secao],
        preenchidosBase: camposAlertados.reduce((s, info) => s + info.preenchidosEf, 0),
        alterados: camposAlertados.reduce((s, info) => s + info.mudadosAtivos, 0),
        caminhosObj: camposAlertados.flatMap(info => info.caminhosAtivos)
      };
    };
    const mapaLocal = syncAchatar(local);
    const mapaRemoto = syncAchatar(remoto);
    const valorNaSecao = (mapa, objSecao, camObj) => {
      const ck = camObj.carimboKey || camObj.caminho;
      if (camObj.carimboKey && (camObj.secao === 'perfil' || camObj.secao === 'fontes' || objSecao)) {
        const secRoot = camObj.secao ? objSecao : null;
        const pai = secRoot && Object.hasOwn(secRoot, camObj.entidade) ? secRoot[camObj.entidade] : undefined;
        return (pai && typeof pai === 'object' && Object.hasOwn(pai, camObj.campo)) ? pai[camObj.campo] : undefined;
      }
      return mapa.has(ck) ? mapa.get(ck) : undefined;
    };
    for (const secao of ['edicoes', 'novos', 'colecoes', 'capas', 'perfil', 'fontes']) {
      const alL = analisarCampos(secao, local, mapaLocal, carL, 'local');
      const alR = analisarCampos(secao, remoto, mapaRemoto, carR, 'remoto');
      const camL = new Map((alL ? alL.caminhosObj : []).map(c => [c.caminho, c]));
      const camR = new Map((alR ? alR.caminhosObj : []).map(c => [c.caminho, c]));
      const ambosCaminhosBruto = new Set([...camL.keys()].filter(k => camR.has(k)));
      const ambosCaminhos = new Set();
      for (const k of ambosCaminhosBruto) {
        const cL = camL.get(k);
        const ck = cL.carimboKey || k;
        const vL = cL.carimboKey
          ? (local?.[secao]?.[cL.entidade] && Object.hasOwn(local[secao][cL.entidade], cL.campo) ? local[secao][cL.entidade][cL.campo] : undefined)
          : (mapaLocal.has(k) ? mapaLocal.get(k) : undefined);
        const vR = cL.carimboKey
          ? (remoto?.[secao]?.[cL.entidade] && Object.hasOwn(remoto[secao][cL.entidade], cL.campo) ? remoto[secao][cL.entidade][cL.campo] : undefined)
          : (mapaRemoto.has(k) ? mapaRemoto.get(k) : undefined);
        const conflitoReal = preenchido(vL) && preenchido(vR) && !syncIgual(vL, vR)
          && Number(carL?.[ck]) > 0 && Number(carR?.[ck]) > 0;
        if (!conflitoReal) ambosCaminhos.add(k);
      }
      if (ambosCaminhos.size) {
        const listaAmbos = [...ambosCaminhos].map(k => camL.get(k));
        const camposAmbos = [...new Set(listaAmbos.map(c => (secao === 'capas' && !c.campo) ? '_capa' : c.campo))].join('+');
        alertas.push({
          secao, lado: 'ambos', campo: camposAmbos,
          qtdBase: cBase ? cBase[secao] : 0, qtdLocal: cLoc[secao], qtdRemoto: cRem[secao],
          preenchidosBase: listaAmbos.reduce((s, c) => s + c.peso, 0),
          alterados: listaAmbos.reduce((s, c) => s + c.peso, 0),
          caminhos: listaAmbos.map(c => c.caminho)
        });
        listaAmbos.forEach(c => restaurarCampos.push(
          {secao, entidade: c.entidade, campo: c.campo, valor: c.valor, caminho: c.caminho, lado: 'ambos',
            ...(c.carimboKey ? {subMapa: true} : {})}));
      }
      if (alL) {
        const restL = alL.caminhosObj.filter(c => !ambosCaminhosBruto.has(c.caminho));
        if (restL.length) {
          alertas.push({
            secao, lado: 'local',
            campo: [...new Set(restL.map(c => (secao === 'capas' && !c.campo) ? '_capa' : c.campo))].join('+'),
            qtdBase: alL.qtdBase, qtdLocal: alL.qtdLocal, qtdRemoto: alL.qtdRemoto,
            preenchidosBase: restL.reduce((s, c) => s + c.peso, 0),
            alterados: restL.reduce((s, c) => s + c.peso, 0),
            caminhos: restL.map(c => c.caminho)
          });
        }
      }
      if (alR) {
        const restR = alR.caminhosObj.filter(c => !ambosCaminhosBruto.has(c.caminho));
        if (restR.length) {
          alertas.push({
            secao, lado: 'remoto',
            campo: [...new Set(restR.map(c => (secao === 'capas' && !c.campo) ? '_capa' : c.campo))].join('+'),
            qtdBase: alR.qtdBase, qtdLocal: alR.qtdLocal, qtdRemoto: alR.qtdRemoto,
            preenchidosBase: restR.reduce((s, c) => s + c.peso, 0),
            alterados: restR.reduce((s, c) => s + c.peso, 0),
            caminhos: restR.map(c => c.caminho)
          });
          restR.forEach(c => restaurarCampos.push(
            {secao, entidade: c.entidade, campo: c.campo, valor: c.valor, caminho: c.caminho, lado: 'remoto',
              ...(c.carimboKey ? {subMapa: true} : {})}));
        }
      }
    }
    /* Valores dentro de conquistasCfg (banners URL -> '' ou mapas -> vazio) */
    if (baseCfgSeguro && (opts.localCfg || opts.remotoCfg)) {
      const subsVal = ['banners', 'travados', 'destravados', 'travadosId', 'destravadosId'];
      for (const sub of subsVal) {
        const baseSub = (baseCfgSeguro[sub] && typeof baseCfgSeguro[sub] === 'object' && !Array.isArray(baseCfgSeguro[sub])) ? baseCfgSeguro[sub] : null;
        if (!baseSub) continue;
        const secSub = 'conquistasCfg.' + sub;
        const checarSubLado = (alvoCfg, car, lado) => {
          const alvoSub = (alvoCfg?.[sub] && typeof alvoCfg[sub] === 'object' && !Array.isArray(alvoCfg[sub])) ? alvoCfg[sub] : null;
          if (!alvoSub) return [];
          const marcSub = Number(car?.[`guarda|${secSub}|__destrave`]) || 0;
          const caminhos = [];
          let preench = 0;
          for (const [k, vBase] of Object.entries(baseSub)) {
            if (!Object.hasOwn(alvoSub, k) || !preenchido(vBase)) continue;
            preench++;
            const ck = `${secSub}|${k}`;
            if (marcSub > 0 && Number(car?.[ck]) > 0 && Number(car?.[ck]) <= marcSub + 1000) continue;
            if (!syncIgual(vBase, alvoSub[k])) {
              caminhos.push({secao: secSub, entidade: k, campo: '', valor: syncClone(vBase), caminho: `${secSub}|${k}|`, peso: 1, carimboKey: ck});
            }
          }
          if (preench >= 3 && caminhos.length >= 3 && caminhos.length >= Math.ceil(preench * 0.5)) return caminhos;
          return [];
        };
        const listL = checarSubLado(opts.localCfg, carL, 'local');
        const listR = checarSubLado(opts.remotoCfg, carR, 'remoto');
        const mapL = new Map(listL.map(c => [c.caminho, c]));
        const mapR = new Map(listR.map(c => [c.caminho, c]));
        const ambosK = new Set([...mapL.keys()].filter(k => mapR.has(k)));
        if (ambosK.size) {
          const items = [...ambosK].map(k => mapL.get(k));
          alertas.push({secao: secSub, lado: 'ambos', campo: '_val', qtdBase: items.length, qtdLocal: items.length, qtdRemoto: items.length,
            alterados: items.length, caminhos: items.map(c => c.caminho)});
          items.forEach(c => restaurarCampos.push({...c, lado: 'ambos'}));
        }
        const soL = listL.filter(c => !ambosK.has(c.caminho));
        if (soL.length) alertas.push({secao: secSub, lado: 'local', campo: '_val', qtdBase: soL.length, qtdLocal: soL.length, qtdRemoto: 0, alterados: soL.length, caminhos: soL.map(c => c.caminho)});
        const soR = listR.filter(c => !ambosK.has(c.caminho));
        if (soR.length) {
          alertas.push({secao: secSub, lado: 'remoto', campo: '_val', qtdBase: soR.length, qtdLocal: 0, qtdRemoto: soR.length, alterados: soR.length, caminhos: soR.map(c => c.caminho)});
          soR.forEach(c => restaurarCampos.push({...c, lado: 'remoto'}));
        }
      }
    }
  }

  return {baseSeguro, baseCfgSeguro, alertas, picos, restaurar, restaurarCfg, restaurarCampos};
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

function canonizarEntradaConquista(ent){
  if (!ent || typeof ent !== 'object') return ent;
  const out = {
    n: limparUrlSegredoSync(String(ent.n || '')).slice(0, 300),
    tot: numConq(ent.tot),
    done: numConq(ent.done),
    ult: numConq(ent.ult)
  };
  if (ent.online) out.online = 1;
  if (ent.psn) out.psn = 1;
  if (ent.platina) out.platina = 1;
  if (ent.resumoConfirmado) out.resumoConfirmado = 1;
  if (ent.plat) out.plat = limparUrlSegredoSync(String(ent.plat)).slice(0, 40);
  if (ent.svc) out.svc = limparUrlSegredoSync(String(ent.svc)).slice(0, 40);
  if (ent.img && /^https?:\/\//i.test(String(ent.img).trim())) {
    out.img = limparUrlSegredoSync(String(ent.img).trim()).slice(0, 2048);
  }
  const lista = parseAchsSeguro(ent.achsStr ?? ent.achs);
  if (lista) {
    const serializada = JSON.stringify(lista);
    /* Teto por jogo: lista absurda não recria documento >1 MiB; o resumo
       (tot/done acumulativos) fica mesmo se a lista for recusada. */
    if (serializada.length <= 512 * 1024) out.achsStr = serializada;
    const unic = contarUnicosConqSync(lista);
    out.tot = Math.max(out.tot, unic.tot);
    const desbloq = unic.done;
    const plausivelCompleta = listaPlausivelmenteCompletaSync(lista, out.tot);
    const listaRealCompleta = out.tot > 0 && unic.tot >= out.tot;
    if (!out.resumoConfirmado && out.done >= out.tot && out.tot > 0
        && plausivelCompleta
        && lista.some(a => a && !a[5])
        && !lista.some(a => a && a[5] && a[7] === 'platinum')) {
      /* Fantasma legado (tot24/done24 com lista >=80% e item travado sem platina):
         tot volta pra lista e done pro visivel. Parcial (<80% ou done<tot) mantem resumo/platina. */
      out.tot = unic.tot;
      out.done = desbloq;
      delete out.platina;
    } else if (!out.resumoConfirmado && plausivelCompleta && out.done >= out.tot && out.tot > 0) {
      out.done = Math.min(out.done, desbloq + Math.max(0, out.tot - unic.tot));
    }
    if (!out.resumoConfirmado && listaRealCompleta
        && lista.some(a => a && !a[5])
        && !lista.some(a => a && a[5] && a[7] === 'platinum')) {
      delete out.platina;
    }
  }
  if (out.tot > 0 && out.done > out.tot) out.done = out.tot;
  preservarDesconhecidosSync(ent, out,
    new Set(['n', 'tot', 'done', 'ult', 'online', 'psn', 'platina', 'resumoConfirmado', 'plat', 'svc', 'img', 'achs', 'achsStr']), 4096);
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
  const a = Array.isArray(listaA) ? listaA : [];
  const b = Array.isArray(listaB) ? listaB : [];
  const chaveApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
  const chaveNome = x => (Array.isArray(x) && x[0]) ? String(x[0]).toLowerCase() : '';
  const desbloq = arr => contarUnicosConqSync(arr).done;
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

  /* Pares casados maior->menor (desempate comutativo em listas de mesmo tamanho). */
  const canonListaConq = arr => arr.map(x => Array.isArray(x) ? `${x[0] || ''}\0${x[8] || ''}\0${x[5] ? 1 : 0}` : '').join('\x01');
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
      const candDescong = desbloq(maior) > 0 ? montarListaSup() : null;
      const perdeuNamed = candDescong && menor.some(cand => {
        const ak = chaveApi(cand);
        return ak && cand[5] && !candDescong.some(x => Array.isArray(x) && chaveApi(x) === ak && x[5]);
      });
      if (candDescong && !perdeuNamed && desbloq(candDescong) >= desbloq(menor)) {
        return {lista: candDescong, matches, subconjunto: false, base: maiorEhA ? 'a' : 'b',
          migrouIdentidade: true, fallbackIndice: false, superset: true, descongelado: true};
      }
      if (idsMaior.size > idsMenor.size && maior.length > menor.length) {
        supersetRecusadoTotFinal = maior.length;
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
      if (contarUnicosConqSync(baseArr).done >= contarUnicosConqSync(outraArr).done) {
        return {lista: baseArr, matches: 0, subconjunto: false, base: baseEhA ? 'a' : 'b', migrouIdentidade: true, fallbackIndice: false};
      }
      return {lista: outraArr, matches: 0, subconjunto: false, base: baseEhA ? 'b' : 'a', migrouIdentidade: false, fallbackIndice: false,
        supersetRecusadoTot: baseArr.length};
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
    ...(supersetRecusadoTotFinal ? {supersetRecusadoTot: supersetRecusadoTotFinal} : {})};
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
  if (desbloq(lista) >= Math.max(desbloq(a), desbloq(b))) {
    return {...resultado, lista, ...(supRec ? {supersetRecusadoTot: supRec} : {})};
  }
  /* Recusa a adocao que perderia desbloqueio sem par. */
  const baseEhA = desbloq(a) !== desbloq(b) ? desbloq(a) > desbloq(b)
    : (a.length !== b.length ? a.length > b.length
      : (apiA !== apiB ? apiA > apiB : canonListaConq(a) >= canonListaConq(b)));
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
    recusouPerda: true, ...(supRec ? {supersetRecusadoTot: supRec} : {})};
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
  const desbloqDe = arr => contarUnicosConqSync(arr).done;
  const confirmaResumoSide = (ent, arr, totEnt, doneEnt) => {
    if (!ent) return false;
    if (ent.resumoConfirmado) return true;
    const u = arr ? contarUnicosConqSync(arr) : {tot: 0, done: 0};
    const compReal = !!(arr && totEnt > 0 && u.tot >= totEnt);
    const compPlaus = listaPlausivelmenteCompletaSync(arr, totEnt);
    if (!arr || !compPlaus) {
      if (doneEnt > u.done || !!ent.platina) return true;
    } else if (!compReal && !!ent.platina && doneEnt < totEnt) {
      return true;
    }
    if (arr && arr.length > 0 && arr.every(x => x && x[5])) return true;
    if (arr && arr.some(x => x && x[5] && x[7] === 'platinum')) return true;
    return false;
  };
  if (!aR && aL) {
    // Só recusa lista totalmente zerada sobre resumo com progresso; lista com
    // desbloqueios reais (mesmo que o resumo esteja à frente) é preservada.
    if (!remCorrupto && doneR > 0 && desbloqDe(aL) === 0) delete out.achsStr;
    else out.achsStr = typeof local.achsStr === 'string' && aL ? local.achsStr : JSON.stringify(aL);
    if (confirmaResumoSide(local, aL, totL, doneL) || confirmaResumoSide(remoto, null, totR, doneR)) {
      if (out.done > (out.achsStr ? desbloqDe(aL) : 0) || out.platina) out.resumoConfirmado = 1;
    }
  } else if (!aL && aR) {
    if (!locCorrupto && doneL > 0 && desbloqDe(aR) === 0) delete out.achsStr;
    else out.achsStr = typeof remoto.achsStr === 'string' && aR ? remoto.achsStr : JSON.stringify(aR);
    if (confirmaResumoSide(local, null, totL, doneL) || confirmaResumoSide(remoto, aR, totR, doneR)) {
      if (out.done > (out.achsStr ? desbloqDe(aR) : 0) || out.platina) out.resumoConfirmado = 1;
    }
  } else if (!aL && !aR) {
    delete out.achsStr;
    if (out.platina) out.resumoConfirmado = 1;
  } else {
    /* Acumulativo via mesclarListasConquistas: casado transfere, completo
       sempre tem prioridade sobre parcial (e maior completa sobre menor completa),
       respeitando recusa de superset para idempotencia. */
    let m = mesclarListasConquistas(aL, aR, doneL, doneR, {ultA: numConq(local.ult), ultB: numConq(remoto.ult)});
    const transferirCasadosPara = (baseArr, outraArr) => {
      const chApi = x => (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim()) ? x[8].trim().toLowerCase() : '';
      const chNom = x => (Array.isArray(x) && x[0]) ? String(x[0]).trim().toLowerCase() : '';
      const porApi = new Map();
      const porNome = new Map();
      outraArr.forEach(y => {
        if (!Array.isArray(y)) return;
        const ak = chApi(y), nk = chNom(y);
        if (ak) {
          const prev = porApi.get(ak);
          if (!prev) porApi.set(ak, {done: !!y[5], ts: y[5] ? Number(y[6] || 0) : 0, ref: y});
          else {
            if (y[5] && (!prev.done || (y[6] && (!prev.ts || Number(y[6]) < prev.ts)))) {
              prev.done = true;
              prev.ts = Number(y[6] || 0) || prev.ts;
            }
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
    const uL = contarUnicosConqSync(aL), uR = contarUnicosConqSync(aR), uMInit = contarUnicosConqSync(m.lista);
    const compL = totL > 0 && uL.tot >= totL;
    const compR = totR > 0 && uR.tot >= totR;
    const rawDone = arr => arr.filter(x => x && x[5]).length;
    const podeFlipCand = (cand, ambasCompletas = false) => {
      if ((m.supersetRecusadoTot || 0) > 0) return false;
      if (!ambasCompletas && cand.length <= m.lista.length
          && uMInit.tot <= 2 && m.lista.length >= 10 && rawDone(cand) < rawDone(m.lista)) return false;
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
    let adotouFlip = false;
    if (compL && compR && uL.tot !== uR.tot) {
      const maiorBase = uL.tot > uR.tot ? aL : aR;
      const outraBase = uL.tot > uR.tot ? aR : aL;
      const ladoMaior = uL.tot > uR.tot ? 'a' : 'b';
      if (uMInit.tot < Math.max(uL.tot, uR.tot)) {
        const cand = transferirCasadosPara(maiorBase, outraBase);
        if (podeFlipCand(cand, true)) { m = {...m, lista: cand, base: ladoMaior}; adotouFlip = true; }
      }
    } else if (compL && !compR && uMInit.tot < uL.tot) {
      const cand = transferirCasadosPara(aL, aR);
      if (podeFlipCand(cand, false)) { m = {...m, lista: cand, base: 'a'}; adotouFlip = true; }
    } else if (compR && !compL && uMInit.tot < uR.tot) {
      const cand = transferirCasadosPara(aR, aL);
      if (podeFlipCand(cand, false)) { m = {...m, lista: cand, base: 'b'}; adotouFlip = true; }
    }
    out.achsStr = JSON.stringify(m.lista);
    const uF = contarUnicosConqSync(m.lista);
    const visiveis = uF.done;
    out.done = Math.max(doneL, doneR, visiveis);
    if (adotouFlip && out.done > visiveis) out.resumoConfirmado = 1;
    const resumoConfL = confirmaResumoSide(local, aL, totL, doneL);
    const resumoConfR = confirmaResumoSide(remoto, aR, totR, doneR);
    const algumConfirmaResumo = resumoConfL || resumoConfR;
    out.tot = Math.max(uF.tot, m.supersetRecusadoTot || 0,
      compL ? uL.tot : 0, compR ? uR.tot : 0,
      (!compL || resumoConfL) ? totL : 0,
      (!compR || resumoConfR) ? totR : 0);
    const idsDe = arr => new Set(arr.map(x =>
      (Array.isArray(x) && typeof x[8] === 'string' && x[8].trim())
        ? x[8].trim().toLowerCase()
        : String((Array.isArray(x) && x[0]) || '').trim().toLowerCase()).filter(Boolean));
    const idsAdotada = idsDe(m.lista);
    const contidas = arr => [...idsDe(arr)].every(id => idsAdotada.has(id));
    if (algumConfirmaResumo) {
      if (out.done > visiveis || (out.platina && m.lista.some(x => x && !x[5]) && !m.lista.some(x => x && x[5] && x[7] === 'platinum'))) {
        out.resumoConfirmado = 1;
      }
    } else {
      const temResumoAFrente = (uL.tot < totL && doneL > visiveis) || (uR.tot < totR && doneR > visiveis);
      if (!temResumoAFrente && !(m.supersetRecusadoTot > uF.tot)
          && ((m.base === 'a' && compL && contidas(aR))
            || (m.base === 'b' && compR && contidas(aL))
            || (contidas(aL) && contidas(aR) && out.done >= out.tot && out.tot > uF.tot
                && m.lista.some(x => x && !x[5])))) {
        out.tot = uF.tot;
      }
      if (!temResumoAFrente && out.done >= out.tot && out.tot > 0 && listaPlausivelmenteCompletaSync(m.lista, out.tot)) {
        out.done = Math.min(out.done, visiveis + Math.max(0, out.tot - uF.tot));
      }
      if (!temResumoAFrente && uF.tot >= out.tot && out.tot > 0
          && m.lista.some(x => x && !x[5])
          && !m.lista.some(x => x && x[5] && x[7] === 'platinum')) {
        delete out.platina;
      }
    }
    if (out.tot > 0 && out.done > out.tot) out.done = out.tot;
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
    const tsNao = Math.max(tsCfg(carNao, `conquistasCfg.${sub}|${id}`),
      tsCfg(carNao, `conquistasCfg.${sub}|${id}|__excluido`),
      Number(tsValorBase) > 0 ? Number(tsValorBase) : 0);
    const tsMud = Math.max(tsCfg(carMud, `conquistasCfg.${sub}|${id}`),
      tsCfg(carMud, `conquistasCfg.${sub}|${id}|__excluido`));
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
    const [secao, entidade] = syncSplitCaminho(caminho);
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
