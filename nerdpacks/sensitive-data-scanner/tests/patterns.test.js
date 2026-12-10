'use strict';
const assert = require('assert');
const P = require('../nerdlets/scanner-nerdlet/lib/patterns');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const hits = (value, id) => P.findMatches(value, [P.detectorById(id)]).map(m => String(value).slice(m.start, m.end));

t('detectors are safe to embed in an NRQL string (no backslashes or single quotes)', () => {
  P.VALUE_DETECTORS.forEach(d => {
    assert(!/[\\']/.test(d.re), `${d.id} contains a backslash or quote`);
    assert(d.re.length > 8, d.id);
  });
});

t('every NRQL pattern is within the 256 character RLIKE limit', () => {
  P.VALUE_DETECTORS.forEach(d => assert(P.nrqlRegex(d).length <= 256, `${d.id}: ${P.nrqlRegex(d).length}`));
});

t('prefilter literals are safe and never exclude a real match', () => {
  const samples = {
    ssn: '123-45-6789', email: 'a.b@example.com', phone_intl: '+44 20 7946 0958', phone_us: '(415) 555-2671', ipv4: '10.1.2.3',
    jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVP', private_key: '-----BEGIN RSA PRIVATE KEY-----', aws_key: 'AKIAIOSFODNN7EXAMPLE',
    nr_key: 'NRII-ABCDEFGHIJKLMNOPQRSTUVWXYZ0', vcs_token: 'ghp_' + 'a'.repeat(36), bearer: 'BEARER abcdefghijklmnopqrstuvwx', url_creds: 'postgres://admin:hunter22@db', secret_kv: 'password=SuperSecret1'
  };
  P.VALUE_DETECTORS.forEach(d => {
    (d.prefilter || []).forEach(l => assert(!/['\\%_]/.test(l), `${d.id}: unsafe literal ${l}`));
    if (!d.prefilter) return;
    assert(samples[d.id], `no sample for ${d.id}`);
    assert(P.findMatches(samples[d.id], [d]).length, `${d.id} sample does not match its own regex`);
    assert(d.prefilter.some(l => samples[d.id].includes(l)), `${d.id}: prefilter would drop a genuine match`);
  });
  const c = P.nrqlCondition('`m`', P.detectorById('email'));
  assert(c.startsWith("`m` LIKE '%@%' AND `m` RLIKE '"), c);
  assert(P.nrqlCondition('`m`', P.detectorById('card')).startsWith("`m` RLIKE"), 'card has no prefilter');
  assert(P.nrqlCondition('`m`', P.detectorById('aws_key')).startsWith("(`m` LIKE '%AKIA%' OR `m` LIKE '%ASIA%') AND"));
});

t('every detector compiles as a JavaScript regex and has a category', () => {
  P.VALUE_DETECTORS.forEach(d => { assert(P.jsRegex(d) instanceof RegExp); assert(P.CATEGORIES[d.category], d.id); });
});

t('card detector matches test card numbers and nothing shorter', () => {
  assert.deepStrictEqual(hits('pay 4111 1111 1111 1111 ok', 'card'), ['4111 1111 1111 1111']);
  assert.deepStrictEqual(hits('card=5555555555554444;', 'card'), ['5555555555554444']);
  assert.deepStrictEqual(hits('amex 378282246310005', 'card'), ['378282246310005']);
  assert.deepStrictEqual(hits('order 1234567', 'card'), []);
  assert.deepStrictEqual(hits('ts 1796376865012', 'card'), []);
  assert.deepStrictEqual(hits('"duration_ms":1.4111 1111 1111 9999,"x"', 'card'), [], 'decimal fraction');
  assert.deepStrictEqual(hits('id 2ac9eb5f-4896-4111-1111-1111aaaa', 'card'), [], 'inside a UUID');
  assert.deepStrictEqual(hits('messageId 2ac9eb5f-4111 1111 1111 1111f6712d28', 'card'), [], 'glued to hex');
});

t('luhn separates real-looking card numbers from random digits', () => {
  assert(P.luhn('4111 1111 1111 1111'));
  assert(P.luhn('378282246310005'));
  assert(!P.luhn('4111 1111 1111 1112'));
  assert(P.hasLuhnCard('x 4111111111111111 y'));
  assert(!P.hasLuhnCard('x 4111111111111112 y'));
});

t('email, ssn, nino, iban, phone, ip', () => {
  assert.deepStrictEqual(hits('mail jane.doe+x@example.co.uk now', 'email'), ['jane.doe+x@example.co.uk']);
  assert.deepStrictEqual(hits('ssn 123-45-6789.', 'ssn'), ['123-45-6789']);
  assert.deepStrictEqual(hits('date 2026-12-04', 'ssn'), []);
  assert.deepStrictEqual(hits('ni AB 12 34 56 C', 'nino'), ['AB 12 34 56 C']);
  assert.deepStrictEqual(hits('iban GB29 NWBK 6016 1331 9268 19 end', 'iban'), ['GB29 NWBK 6016 1331 9268 19']);
  assert.deepStrictEqual(hits('call +44 20 7946 0958', 'phone_intl'), ['+44 20 7946 0958']);
  assert.deepStrictEqual(hits('call (415) 555-2671', 'phone_us'), ['(415) 555-2671']);
  assert.deepStrictEqual(hits('from 10.1.2.3 to', 'ipv4'), ['10.1.2.3']);
});

t('credential detectors', () => {
  assert.strictEqual(hits('t eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVP', 'jwt').length, 1);
  assert.strictEqual(hits('AKIAIOSFODNN7EXAMPLE', 'aws_key').length, 1);
  assert.strictEqual(hits('Authorization: Bearer abcdefghijklmnopqrstuvwx', 'bearer').length, 1);
  assert.strictEqual(hits('authorization: BEARER abcdefghijklmnopqrstuvwx', 'bearer').length, 1);
  assert.strictEqual(hits('postgres://admin:hunter22@db:5432/x', 'url_creds').length, 1);
  assert.strictEqual(hits('{"password":"hunter2222"}', 'secret_kv').length, 1);
  assert.strictEqual(hits('-----BEGIN RSA PRIVATE KEY-----', 'private_key').length, 1);
  assert.strictEqual(hits('NRII-ABCDEFGHIJKLMNOPQRSTUVWXYZ0', 'nr_key').length, 1);
});

t('name rules fire on sensitive keys and skip quantities', () => {
  const ids = (k, type = 'string') => P.classifyName(k, type).map(h => h.id);
  assert(ids('email').includes('n_email'));
  assert(ids('customerEmail').includes('n_email'));
  assert(ids('card_number').includes('n_card'));
  assert(ids('cardNumber', 'numeric').includes('n_card'));
  assert(ids('password').includes('n_credential'));
  assert(ids('api.key').includes('n_credential'));
  assert(ids('clientIP').includes('n_ip'));
  assert(ids('firstName').includes('n_name'));
  assert.deepStrictEqual(ids('tokenCount'), []);
  assert.deepStrictEqual(ids('token', 'numeric'), []);
  assert.deepStrictEqual(ids('duration'), []);
  assert.deepStrictEqual(ids('host'), []);
  assert.deepStrictEqual(ids('latency'), []);
  assert.deepStrictEqual(ids('apiKeyId'), []);
  assert.deepStrictEqual(ids('api_key.fingerprint'), []);
  assert.deepStrictEqual(ids('apm.mobile.memory.used'), []);
  assert.deepStrictEqual(ids('span.instance_uid'), []);
  assert(ids('userId').includes('n_userid'));
  assert(ids('phoneNumber').includes('n_phone'));
});

t('masking never leaks the value', () => {
  const m = P.maskValue('user jane.doe@example.com paid with 4111 1111 1111 1111 today');
  assert(!m.includes('jane.doe') && !m.includes('4111 1111 1111 1111'), m);
  assert(m.includes('1111'), 'keeps last four of the card');
  assert(m.startsWith('user j•••@e•••.com paid with'), m);
  const long = P.maskValue('x'.repeat(300) + ' 123-45-6789 ' + 'y'.repeat(300));
  assert(!long.includes('123-45-6789') && long.length < 140);
  assert.strictEqual(P.shape('Jane 4111-aB'), 'Aaaa 9999-aA');
});

t('severity ordering', () => {
  assert.strictEqual(P.worstSeverity(['low', 'high', 'medium']), 'high');
  assert.strictEqual(P.worstSeverity(['low', 'critical']), 'critical');
});

console.log(`${n} pattern tests passed`);
