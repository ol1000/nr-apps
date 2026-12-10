'use strict';
const assert = require('assert');
const S = require('../nerdlets/scanner-nerdlet/lib/scan');
const P = require('../nerdlets/scanner-nerdlet/lib/patterns');
const M = require('../nerdlets/scanner-nerdlet/lib/model');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

const email = P.detectorById('email');
const card = P.detectorById('card');
const hit = (d, count) => ({ id: d.id, label: d.label, category: d.category, severity: d.severity, count });
const names = P.classifyName('customer_email', 'string');
const findings = [
  S.toFinding('Log', 'message', 'string', 1000, [], [hit(card, 4)]),
  S.toFinding('Transaction', 'customer_email', 'string', 500, names, [hit(email, 100)]),
  S.toFinding('Log', 'password', 'string', 1000, P.classifyName('password', 'string'), [])
].sort((a, b) => P.sevRank(a.severity) - P.sevRank(b.severity));
const scan = { at: 1, since: '1 hour ago', windowId: '1h', ccu: 0.5, scanned: 99, types: [{ type: 'Log', total: 1000, attrs: 10, warnings: [], ccu: 0.1, scanned: 5 }], skipped: [] };

t('findings rank by severity and source is derived', () => {
  assert.deepStrictEqual(findings.map(f => f.severity), ['critical', 'high', 'medium']);
  assert.strictEqual(findings[2].source, 'both');
  assert.strictEqual(findings[1].source, 'name');
});

t('matching events follow the worst-severity detector', () => {
  const f = S.toFinding('Log', 'message', 'string', 1000, [], [hit(P.detectorById('ipv4'), 800), hit(P.detectorById('jwt'), 5)]);
  assert.strictEqual(f.severity, 'critical');
  assert.strictEqual(f.matched, 5);
});

t('compact and expand round-trip without losing findings', () => {
  const doc = M.compactScan(scan, findings);
  const back = M.expandScan(JSON.parse(JSON.stringify(doc)));
  assert.strictEqual(back.findings.length, 3);
  assert.deepStrictEqual(back.findings.map(f => f.id), findings.map(f => f.id));
  assert.strictEqual(back.findings[0].matched, 4);
  assert.strictEqual(back.scan.types[0].type, 'Log');
});

t('captured samples survive a save and load', () => {
  const f = S.toFinding('Log', 'message', 'string', 1000, [], [{ ...hit(card, 4), samples: [{ text: '•••• •••• •••• 1111', luhn: true }, { text: 'x', luhn: false }], sampleOf: 12, luhnValid: 3 }]);
  const back = M.expandScan(JSON.parse(JSON.stringify(M.compactScan(scan, [f]))));
  const v = back.findings[0].values[0];
  assert.strictEqual(v.samples.length, 2);
  assert.strictEqual(v.samples[0].luhn, true);
  assert.strictEqual(v.sampleOf, 12);
  assert.strictEqual(v.luhnValid, 3);
});

t('oversized docs lose samples from the least severe findings before losing findings', () => {
  const big = Array.from({ length: 200 }, (_, i) => S.toFinding('Log', `a${i}`, 'string', 10, [], [{ ...hit(P.detectorById('ipv4'), 1), samples: Array.from({ length: 5 }, () => ({ text: 'x'.repeat(90), luhn: null })), sampleOf: 5, luhnValid: 0 }]));
  const doc = M.compactScan(scan, [findings[0], ...big]);
  assert(JSON.stringify(doc).length <= M.MAX_DOC_CHARS);
  assert.strictEqual(doc.trimmed, 0, 'dropping samples should be enough');
  assert(doc.findings[0].v.length >= 1);
  assert(doc.findings.some(f => f.v.some(x => x.length === 2)), 'some samples were dropped');
});

t('compaction trims the least severe findings when the document is too large', () => {
  const many = Array.from({ length: 3000 }, (_, i) => S.toFinding('Log', `attr_${i}_${'x'.repeat(20)}`, 'string', 10, [], [hit(P.detectorById('ipv4'), 1)]));
  const doc = M.compactScan(scan, [findings[0], ...many]);
  assert(JSON.stringify(doc).length <= M.MAX_DOC_CHARS);
  assert(doc.trimmed > 0);
  assert.strictEqual(doc.findings[0].a, 'message', 'worst finding kept');
});

t('unknown ids in a saved doc are dropped, not crashed on', () => {
  const back = M.expandScan({ findings: [{ t: 'Log', a: 'x', k: 'string', n: 1, nm: ['n_gone'], v: [['gone', 3]] }], types: [] });
  assert.strictEqual(back.findings.length, 0);
  assert.strictEqual(M.expandScan(null), null);
});

t('filters combine and respect ignored', () => {
  const all = new Set();
  assert.strictEqual(M.filterFindings(findings, { severities: all, categories: all, source: 'all', search: '' }).length, 3);
  assert.strictEqual(M.filterFindings(findings, { severities: new Set(['critical']), source: 'all' }).length, 1);
  assert.strictEqual(M.filterFindings(findings, { search: 'EMAIL', source: 'all' }).length, 1);
  assert.strictEqual(M.filterFindings(findings, { source: 'name' }).length, 1);
  const ign = { [findings[0].id]: { at: 1 } };
  assert.strictEqual(M.filterFindings(findings, { source: 'all' }, ign).length, 2);
  assert.strictEqual(M.filterFindings(findings, { source: 'all', showIgnored: true }, ign).length, 3);
});

t('csv has no values, escapes cells, and one row per finding', () => {
  const csv = M.toCsv(findings, { [findings[0].id]: 1 });
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 4);
  assert(lines[0].startsWith('severity,category'));
  assert(lines[1].endsWith(',yes'));
  assert.strictEqual(M.toCsv([S.toFinding('Log', 'a,"b"', 'string', 1, names, [])]).split('\n')[1].includes('"a,""b"""'), true);
});

t('reproduce query is a plain count query', () => {
  const q = M.reproduceQuery(findings[0], 'card', '1 hour ago');
  assert(q.startsWith('SELECT count(*) FROM `Log` WHERE `message` RLIKE '));
  assert(M.reproduceQuery(findings[2], null, '1 hour ago').includes('IS NOT NULL'));
});

t('sparkline needs two points', () => {
  assert.strictEqual(M.sparkline([3]), '');
  assert(M.sparkline([1, 5, 2]).startsWith('M'));
});

console.log(`${n} model tests passed`);
