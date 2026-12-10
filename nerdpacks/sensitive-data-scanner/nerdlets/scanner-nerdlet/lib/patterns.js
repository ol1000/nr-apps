'use strict';
// Detection rules. Pure code (no nr1 imports) so `npm test` can run it under plain node.
//
// Value detectors are written in the RE2 dialect NRQL's RLIKE uses, with two rules so one string works in both NRQL and
// JavaScript: no backslashes and no single quotes (use [.] for a literal dot, [0-9] not \d). Case-insensitive detectors set
// ci:true and are wrapped as (?i:...) for NRQL and given the i flag for JavaScript.

const CATEGORIES = {
  PCI: { label: 'PCI (card data)', color: '#c8362b' },
  CREDENTIAL: { label: 'Credentials & secrets', color: '#8a3ffc' },
  PII: { label: 'PII (personal data)', color: '#0b6ef3' },
  FINANCIAL: { label: 'Financial', color: '#b25e00' },
  HEALTH: { label: 'Health', color: '#1a7f45' },
  NETWORK: { label: 'Network identifiers', color: '#5b6670' }
};

const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const sevRank = s => { const i = SEVERITIES.indexOf(s); return i < 0 ? SEVERITIES.length : i; };
const worstSeverity = list => list.reduce((w, s) => (sevRank(s) < sevRank(w) ? s : w), 'low');

const VALUE_DETECTORS = [
  { id: 'card', label: 'Payment card number', category: 'PCI', severity: 'critical',
    re: '(^|[^0-9A-Za-z.-])((4[0-9]{3}|5[1-5][0-9]{2}|2[2-7][0-9]{2}|6011|65[0-9]{2})([ -]?[0-9]{4}){3}|3[47][0-9]{2}[ -]?[0-9]{6}[ -]?[0-9]{5})($|[^0-9A-Za-z-])',
    note: 'Card-shaped number (Visa, Mastercard, Amex, Discover). NRQL cannot run the Luhn check; the sample view does.' },
  { id: 'ssn', prefilter: ['-'], label: 'US Social Security number', category: 'PII', severity: 'high',
    re: '(^|[^0-9A-Za-z-])[0-9]{3}-[0-9]{2}-[0-9]{4}($|[^0-9A-Za-z-])' },
  { id: 'nino', label: 'UK National Insurance number', category: 'PII', severity: 'high',
    re: '(^|[^A-Za-z0-9])[A-CEGHJ-PR-TW-Z]{2}[ ]?[0-9]{2}[ ]?[0-9]{2}[ ]?[0-9]{2}[ ]?[A-D]($|[^A-Za-z0-9])' },
  { id: 'iban', label: 'IBAN bank account', category: 'FINANCIAL', severity: 'high',
    re: '(^|[^A-Za-z0-9])[A-Z]{2}[0-9]{2}[ ]?[A-Z0-9]{4}([ ]?[0-9]{4}){2,6}([ ]?[0-9]{1,4})?($|[^A-Za-z0-9])' },
  { id: 'email', prefilter: ['@'], label: 'Email address', category: 'PII', severity: 'medium',
    re: '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)*[.][A-Za-z]{2,}' },
  { id: 'phone_intl', prefilter: ['+'], label: 'Phone number (international)', category: 'PII', severity: 'medium',
    re: '(^|[^0-9A-Za-z])[+][1-9][0-9]{0,2}[ -]?[(]?[0-9]{1,4}[)]?([ -]?[0-9]{2,4}){2,4}($|[^0-9])' },
  { id: 'phone_us', prefilter: ['-'], label: 'Phone number (US format)', category: 'PII', severity: 'medium',
    re: '(^|[^0-9A-Za-z-])[(]?[0-9]{3}[)]?[ -][0-9]{3}-[0-9]{4}($|[^0-9A-Za-z-])' },
  { id: 'ipv4', prefilter: ['.'], label: 'IPv4 address', category: 'NETWORK', severity: 'low',
    re: '(^|[^0-9.])([0-9]{1,3}[.]){3}[0-9]{1,3}($|[^0-9.])',
    note: 'Also matches dotted version numbers.' },
  { id: 'jwt', prefilter: ['eyJ'], label: 'JSON Web Token', category: 'CREDENTIAL', severity: 'critical',
    re: 'eyJ[A-Za-z0-9_-]{10,}[.]eyJ[A-Za-z0-9_-]{10,}[.][A-Za-z0-9_-]+' },
  { id: 'private_key', prefilter: ['PRIVATE KEY'], label: 'Private key block', category: 'CREDENTIAL', severity: 'critical',
    re: '-----BEGIN [A-Z ]*PRIVATE KEY-----' },
  { id: 'aws_key', prefilter: ['AKIA', 'ASIA'], label: 'AWS access key ID', category: 'CREDENTIAL', severity: 'critical',
    re: '(AKIA|ASIA)[0-9A-Z]{16}' },
  { id: 'nr_key', prefilter: ['NRAK-', 'NRII-', 'NRJS-'], label: 'New Relic API/license key', category: 'CREDENTIAL', severity: 'critical',
    re: '(NRAK|NRII|NRJS)-[A-Za-z0-9]{19,40}' },
  { id: 'vcs_token', prefilter: ['xox', 'ghp', 'gho', 'ghu', 'ghs', 'ghr'], label: 'GitHub / Slack token', category: 'CREDENTIAL', severity: 'critical',
    re: '(gh[pousr]_[A-Za-z0-9]{36,}|xox[baprs]-[A-Za-z0-9-]{10,})' },
  { id: 'bearer', prefilter: ['earer', 'EARER'], label: 'Bearer token', category: 'CREDENTIAL', severity: 'high', ci: true,
    re: 'bearer [A-Za-z0-9._~+/=-]{20,}' },
  { id: 'url_creds', prefilter: ['://'], label: 'Credentials inside a URL', category: 'CREDENTIAL', severity: 'high',
    re: '[A-Za-z][A-Za-z0-9+.-]*://[^/ :@]+:[^/ @]+@' },
  { id: 'secret_kv', prefilter: ['=', ':'], label: 'password= / secret= / api_key= value', category: 'CREDENTIAL', severity: 'high', ci: true,
    re: '(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)[^A-Za-z0-9]{0,3}[:=][^A-Za-z0-9]{0,3}[A-Za-z0-9+/=_.-]{6,}',
    note: 'Can match placeholder text such as password: required_field.' }
];

const detectorById = id => VALUE_DETECTORS.find(d => d.id === id);

// ---- Attribute-name rules --------------------------------------------------------------------------------------------
// A key is split into lower-case tokens ("clientIP" -> client, ip; "card_number" -> card, number). A rule fires when any
// token equals one of `tokens`, or the tokens joined together contain one of `contains`. Rules marked guard:true are
// skipped when the key also holds a quantity or reference word, so "tokenCount" and "apiKeyId" are not read as secrets.
const QUANTITY_TOKENS = ['count', 'total', 'usage', 'length', 'size', 'limit', 'cost', 'rate', 'duration', 'ms', 'bytes', 'type', 'status', 'enabled', 'expired'];
// For credential-style names a trailing id / prefix / fingerprint means "a reference to the secret", not the secret.
const REFERENCE_TOKENS = ['id', 'prefix', 'fingerprint', 'hash', 'name', 'ref', 'last4', 'present', 'exists'];

const NAME_RULES = [
  { id: 'n_card', label: 'Card data attribute', category: 'PCI', severity: 'high', anyType: true,
    tokens: ['cvv', 'cvc', 'cvv2', 'pan', 'ccnum'],
    contains: ['cardnumber', 'creditcard', 'ccnumber', 'cardno', 'cardholder', 'securitycode', 'cardexpiry', 'cardexpiration'] },
  { id: 'n_govid', label: 'Government ID attribute', category: 'PII', severity: 'high', anyType: true,
    tokens: ['ssn', 'nino', 'passport', 'taxid'],
    contains: ['socialsecurity', 'nationalinsurance', 'nationalid', 'driverslicense', 'driverlicense', 'drivinglicence', 'idnumber'] },
  { id: 'n_dob', label: 'Date of birth attribute', category: 'PII', severity: 'high', anyType: true,
    tokens: ['dob', 'birthdate', 'birthday'], contains: ['dateofbirth'] },
  { id: 'n_email', label: 'Email attribute', category: 'PII', severity: 'medium',
    tokens: ['email', 'emailaddress'], contains: ['mailaddress', 'emailaddr'] },
  { id: 'n_phone', label: 'Phone attribute', category: 'PII', severity: 'medium', anyType: true,
    tokens: ['phone', 'msisdn', 'telephone'], contains: ['phonenumber', 'mobilenumber', 'mobilephone'] },
  { id: 'n_name', label: 'Person name attribute', category: 'PII', severity: 'medium',
    tokens: ['surname', 'forename'], contains: ['firstname', 'lastname', 'fullname', 'givenname', 'familyname', 'customername'] },
  { id: 'n_address', label: 'Postal address attribute', category: 'PII', severity: 'medium',
    tokens: ['postcode', 'zipcode', 'zip'], contains: ['streetaddress', 'homeaddress', 'billingaddress', 'shippingaddress', 'postalcode'] },
  { id: 'n_special', label: 'Special-category attribute', category: 'PII', severity: 'medium',
    tokens: ['gender', 'ethnicity', 'religion', 'nationality'], contains: ['sexualorientation'] },
  { id: 'n_credential', label: 'Credential attribute', category: 'CREDENTIAL', severity: 'high', guard: true,
    tokens: ['password', 'passwd', 'pwd', 'secret', 'token', 'apikey', 'credential', 'credentials', 'authorization', 'cookie', 'jwt', 'bearer', 'sessionid'],
    contains: ['apikey', 'accesskey', 'secretkey', 'privatekey', 'authtoken', 'accesstoken', 'refreshtoken', 'clientsecret', 'sessiontoken', 'setcookie'] },
  { id: 'n_bank', label: 'Bank detail attribute', category: 'FINANCIAL', severity: 'high', anyType: true,
    tokens: ['iban', 'swift', 'bic', 'sortcode'], contains: ['accountnumber', 'bankaccount', 'routingnumber'] },
  { id: 'n_health', label: 'Health attribute', category: 'HEALTH', severity: 'high',
    tokens: ['diagnosis', 'patient', 'prescription', 'medication', 'nhs', 'icd', 'mrn', 'medical'],
    contains: ['healthcondition', 'medicalrecord', 'patientid'] },
  { id: 'n_ip', label: 'IP address attribute', category: 'NETWORK', severity: 'low', guard: true,
    tokens: ['ip', 'ipaddress', 'clientip', 'remoteaddr', 'remoteip'], contains: ['ipaddress', 'clientip', 'remoteaddr', 'forwardedfor', 'sourceip', 'srcip'] },
  { id: 'n_userid', label: 'Person identifier attribute', category: 'PII', severity: 'low', anyType: true,
    tokens: ['userid'], contains: ['userid', 'customerid', 'memberid', 'visitorid', 'deviceid', 'username'] },
  { id: 'n_geo', label: 'Precise location attribute', category: 'PII', severity: 'low', anyType: true,
    tokens: ['latitude', 'longitude', 'geolocation'], contains: ['gpslocation'] }
];

function tokenise(key) {
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** attribute key + its keyset type ('string'|'numeric'|'boolean'|...) -> [{ id, label, category, severity }] */
function classifyName(key, type) {
  const tokens = tokenise(key);
  if (!tokens.length) return [];
  const joined = tokens.join('');
  const guarded = tokens.some(t => QUANTITY_TOKENS.includes(t) || REFERENCE_TOKENS.includes(t));
  const out = [];
  NAME_RULES.forEach(r => {
    if (!r.anyType && type !== 'string') return;
    if (guarded && r.guard) return;
    const hit = r.tokens.some(t => tokens.includes(t)) || r.contains.some(c => joined.includes(c));
    if (hit) out.push({ id: r.id, label: r.label, category: r.category, severity: r.severity });
  });
  return out;
}

// ---- Regex builders for NRQL -----------------------------------------------------------------------------------------
/** Cheap literal test that must hold for any value the detector can match. NRDB evaluates it before the regex, which
 *  skips most events (measured: email on a log message 1.8s -> 0.6s). Detectors with no literal marker have none. */
const nrqlCondition = (attrQuoted, d) => {
  const rx = `${attrQuoted} RLIKE '${nrqlRegex(d)}'`;
  if (!d.prefilter || !d.prefilter.length) return rx;
  const like = d.prefilter.map(l => `${attrQuoted} LIKE '%${l}%'`);
  return `${like.length > 1 ? `(${like.join(' OR ')})` : like[0]} AND ${rx}`;
};
const nrqlPart = d => (d.ci ? `(?i:${d.re})` : `(${d.re})`);
/** The RLIKE pattern for one detector, or for all of them when no detector is given. (?s) lets . cross newlines. */
const nrqlRegex = d => `(?s).*${nrqlPart(d)}.*`;
const nrqlAnyRegex = (dets = VALUE_DETECTORS) => `(?s).*(${dets.map(nrqlPart).join('|')}).*`;
const jsRegex = d => new RegExp(d.re, d.ci ? 'gi' : 'g');

// ---- Sample handling: the app never shows a raw sensitive value -----------------------------------------------------
function luhn(digits) {
  const s = String(digits).replace(/[^0-9]/g, '');
  if (s.length < 13 || s.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = s.length - 1; i >= 0; i--) {
    let n = s.charCodeAt(i) - 48;
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Shape of a value: letters -> a/A, digits -> 9, everything else kept. Safe to show. */
const shape = v => String(v).slice(0, 48).replace(/[a-z]/g, 'a').replace(/[A-Z]/g, 'A').replace(/[0-9]/g, '9');

function maskToken(id, text) {
  if (id === 'card') {
    const digits = text.replace(/[^0-9]/g, '');
    return `•••• •••• •••• ${digits.slice(-4)}`;
  }
  if (id === 'email') {
    const [local, domain] = text.split('@');
    const tld = domain.slice(domain.lastIndexOf('.'));
    return `${local.slice(0, 1)}•••@${domain.slice(0, 1)}•••${tld}`;
  }
  if (id === 'ipv4') return text.replace(/^([^0-9]*)([0-9]+)[.][0-9]+[.][0-9]+[.]([0-9]+)(.*)$/, '$1$2.•.•.$3$4');
  const t = text.trim();
  return t.length > 6 ? `${t.slice(0, 2)}•••••${t.slice(-1)}` : '•••••';
}

/** Every detector match in a value: [{ id, start, end }] (card matches are trimmed of their boundary characters). */
function findMatches(value, dets = VALUE_DETECTORS) {
  const text = String(value);
  const found = [];
  dets.forEach(d => {
    const re = jsRegex(d);
    let m;
    while ((m = re.exec(text)) && found.length < 50) {
      if (m[0] === '') { re.lastIndex++; continue; }
      // Detectors that start with (^|[^x]) and/or end with ($|[^x]) capture a boundary character as part of the match
      // (the first / last capture group). Trim it so masking keeps the neighbouring characters.
      const lead = d.re.startsWith('(^|') ? (m[1] || '').length : 0;
      const trail = /[(][$][|]\[\^[^\]]*\][)]$/.test(d.re) ? (m[m.length - 1] || '').length : 0;
      found.push({ id: d.id, start: m.index + lead, end: m.index + m[0].length - trail });
      if (trail) re.lastIndex -= trail; // let the next match reuse the boundary character
    }
  });
  return found.sort((a, b) => a.start - b.start);
}

/** Mask all detector matches in a value and cut it to a short window around the first one. */
function maskValue(value, maxLen = 120) {
  const text = String(value);
  const matches = findMatches(text);
  let out = '';
  let pos = 0;
  matches.forEach(m => {
    if (m.start < pos) return;
    out += text.slice(pos, m.start) + maskToken(m.id, text.slice(m.start, m.end));
    pos = m.end;
  });
  out += text.slice(pos);
  if (out.length <= maxLen) return out;
  const first = matches.length ? Math.max(0, out.indexOf('•') - Math.floor(maxLen / 2)) : 0;
  return `${first ? '…' : ''}${out.slice(first, first + maxLen)}…`;
}

/** Does any card-shaped match in this value pass the Luhn check? */
const hasLuhnCard = value => findMatches(value, [detectorById('card')])
  .some(m => luhn(String(value).slice(m.start, m.end)));

module.exports = {
  CATEGORIES, SEVERITIES, sevRank, worstSeverity, VALUE_DETECTORS, NAME_RULES, QUANTITY_TOKENS, REFERENCE_TOKENS, detectorById,
  tokenise, classifyName, nrqlRegex, nrqlCondition, nrqlAnyRegex, jsRegex, luhn, shape, maskToken, findMatches, maskValue, hasLuhnCard
};
