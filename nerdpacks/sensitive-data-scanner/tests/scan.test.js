'use strict';
const assert = require('assert');
const S = require('../nerdlets/scanner-nerdlet/lib/scan');

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok -', name); };

// A fake account: one Log type with an email in `message`, an attribute named `password`, and a clean `host`.
function fakeRun(log) {
  return async query => {
    log.push(query);
    const usage = { ccu: 0.001, scannedEvents: 100 };
    if (query.startsWith('SHOW EVENT TYPES')) return { results: ['Log', 'NrDailyUsage', 'Empty'].map(eventType => ({ eventType })), usage };
    if (query.includes('keyset()')) {
      if (query.includes('`Empty`')) return { results: [], usage };
      return { results: [{ key: 'message', type: 'string' }, { key: 'password', type: 'string' }, { key: 'host', type: 'string' }, { key: 'bytes', type: 'numeric' }], usage };
    }
    if (query.includes(' AS d0')) {
      const row = { total: 50 }; // only `message` has emails, in 7 events
      for (const m of query.matchAll(/`([^`]+)` RLIKE '([^']*)'\) AS (d\d+)/g)) row[m[3]] = m[1] === 'message' && m[2].includes('%+-]+@') ? 7 : 0;
      return { results: [row], usage };
    }
    return { results: [{ total: 0 }], usage };
  };
}

(async () => {
  await t('chunk respects the query-length and count limits', async () => {
    const parts = Array.from({ length: 10 }, () => 'x'.repeat(100));
    assert.strictEqual(S.chunk(parts, 350, 200).length, 4);
    assert.strictEqual(S.chunk(parts, 100000, 3).length, 4);
    assert.strictEqual(S.chunk([], 100, 10).length, 0);
  });

  await t('detail queries stay under the length limit and map every attribute/detector pair', async () => {
    const attrs = Array.from({ length: 300 }, (_, i) => `attr_${i}`);
    const dets = require('../nerdlets/scanner-nerdlet/lib/patterns').VALUE_DETECTORS.length;
    const qs = S.detailQueries('Log', attrs, '1 hour ago');
    assert(qs.length > 1);
    assert.strictEqual(qs.reduce((n, q) => n + q.pairs.length, 0), 300 * dets);
    assert.deepStrictEqual(qs[0].aliases.d0, { attr: 'attr_0', detector: 'card' });
    assert.deepStrictEqual(qs[1].pairs[0], { attr: qs[1].pairs[0].attr, detector: qs[1].pairs[0].detector });
    const seen = new Set();
    qs.forEach(q => q.pairs.forEach(p => { const k = p.attr + '/' + p.detector; assert(!seen.has(k), 'duplicate ' + k); seen.add(k); }));
    qs.forEach(q => { assert(!/\\/.test(q.query)); assert(q.query.length < S.MAX_QUERY_CHARS + 600, `query ${q.query.length}`); });
  });

  await t('scanType combines name and value findings', async () => {
    const log = [];
    const r = await S.scanType(fakeRun(log), 'Log', '1 hour ago');
    const by = Object.fromEntries(r.findings.map(f => [f.attr, f]));
    assert.strictEqual(r.total, 50);
    assert(by.password && by.password.source === 'name' && by.password.category === 'CREDENTIAL');
    assert(by.message && by.message.source === 'value' && by.message.values[0].id === 'email' && by.message.matched === 7);
    assert(!by.host && !by.bytes);
    assert(r.ccu > 0);
  });

  await t('scanAccount skips system types by default, handles empty types, honours the CCU cap', async () => {
    const log = [];
    const res = await S.scanAccount(fakeRun(log), { since: '1 hour ago', includeSystem: false, concurrency: 2 });
    assert.deepStrictEqual(res.types.map(x => x.type).sort(), ['Empty', 'Log']);
    assert(S.allFindings(res.types).length >= 2);
    const sys = await S.scanAccount(fakeRun([]), { since: '1 hour ago', includeSystem: true, concurrency: 1 });
    assert.strictEqual(sys.types.length, 3);
    const capped = await S.scanAccount(fakeRun([]), { since: '1 hour ago', includeSystem: true, concurrency: 1, ccuCap: 0.0015 });
    assert(capped.capHit && capped.skipped.length > 0);
  });

  await t('a timed-out query is split in half and retried, nothing is lost', async () => {
    let calls = 0;
    const run = async query => {
      const usage = { ccu: 0, scannedEvents: 0 };
      if (query.includes('keyset()')) return { results: [{ key: 'a', type: 'string' }, { key: 'b', type: 'string' }, { key: 'c', type: 'string' }], usage };
      calls++;
      const n = (query.match(/ AS d\d+/g) || []).length;
      if (n > 20) throw new Error('NRDB query duration exceeded the set timeout');
      const row = { total: 9 };
      for (const m of query.matchAll(/`([^`]+)` RLIKE '([^']*)'\) AS (d\d+)/g)) row[m[3]] = m[1] === 'c' && m[2].includes('%+-]+@') ? 3 : 0;
      return { results: [row], usage };
    };
    const r = await S.scanType(run, 'Slow', '1 hour ago');
    assert.deepStrictEqual(r.warnings, []);
    assert(calls > 1);
    const f = r.findings.find(x => x.attr === 'c');
    assert(f && f.values[0].id === 'email' && f.matched === 3);
  });

  await t('a huge type is scanned on a proportionally shorter slice and says so', async () => {
    const seen = [];
    const run = async query => {
      seen.push(query);
      const usage = { ccu: 0, scannedEvents: 0 };
      if (query.startsWith('SELECT count(*) AS total FROM `Big`')) return { results: [{ total: 100e6 }], usage };
      if (query.includes('keyset()')) return { results: [{ key: 'm', type: 'string' }], usage };
      return { results: [{ total: 5 }], usage };
    };
    const steps = [];
    const r = await S.scanType(run, 'Big', '1 hour ago', { onStep: s => steps.push(s) }, { windowSecs: 3600, maxEvents: 20e6 });
    assert.strictEqual(r.sampled.secs, 720); // 3600 * 20M / 100M
    assert(seen.filter(q => q.includes('keyset()'))[0].endsWith('SINCE 720 seconds ago'));
    assert(steps.length >= 1 && steps[0].passes >= 1);
    const small = await S.scanType(async q => ({ results: q.includes('keyset') ? [] : [{ total: 10 }], usage: {} }), 'Small', '1 hour ago', {}, { windowSecs: 3600, maxEvents: 20e6 });
    assert(!small.sampled);
  });

  await t('masked samples are captured during the scan, with Luhn results, and never raw', async () => {
    const run = async query => {
      const usage = { ccu: 0, scannedEvents: 0 };
      if (query.includes('keyset()')) return { results: [{ key: 'message', type: 'string' }], usage };
      if (query.includes(' AS v ')) {
        if (query.includes('4[0-9]{3}')) return { results: [{ v: 'pay 4111 1111 1111 1111 now' }, { v: 'ref 4111 1111 1111 1112 x' }], usage };
        return { results: [{ v: 'mail jane.doe@example.com' }], usage };
      }
      const row = { total: 10 };
      for (const m of query.matchAll(/RLIKE '([^']*)'\) AS (d\d+)/g)) row[m[2]] = m[1].includes('4[0-9]{3}') || m[1].includes('%+-]+@') ? 2 : 0;
      return { results: [row], usage };
    };
    const r = await S.scanType(run, 'Log', '1 hour ago');
    const f = r.findings.find(x => x.attr === 'message');
    const card = f.values.find(v => v.id === 'card');
    assert.strictEqual(card.samples.length, 2);
    assert.strictEqual(card.luhnValid, 1);
    assert.strictEqual(card.sampleOf, 2);
    const all = JSON.stringify(r.findings);
    assert(!all.includes('4111 1111 1111 1111') && !all.includes('jane.doe'), 'raw value leaked');
    assert(card.samples[0].text.includes('•••• •••• •••• 1111'));
  });

  await t('event types are grouped into pickable data sources', async () => {
    const g = S.groupTypes(['Log', 'Span', 'SpanEvent', 'Metric', 'Transaction', 'TransactionError', 'PageView', 'MobileCrash', 'SystemSample', 'NrComputeUsage', 'SyntheticCheck', 'OrderPlaced', 'Entity']);
    const by = Object.fromEntries(g.map(x => [x.id, x.types]));
    assert.deepStrictEqual(by.logs, ['Log']);
    assert.deepStrictEqual(by.traces, ['Span', 'SpanEvent']);
    assert.deepStrictEqual(by.apm, ['Transaction', 'TransactionError']);
    assert.deepStrictEqual(by.infra, ['SystemSample']);
    assert.deepStrictEqual(by.synthetics, ['SyntheticCheck']);
    assert.deepStrictEqual(by.system, ['Entity', 'NrComputeUsage']);
    assert.deepStrictEqual(by.custom, ['OrderPlaced']);
    assert.strictEqual(g[g.length - 1].id, 'custom');
    assert.strictEqual(g.reduce((n, x) => n + x.types.length, 0), 13, 'every type lands in exactly one group');
  });

  await t('a selection scans only those types, even system ones, and skips the rest', async () => {
    const asked = [];
    const run = async q => { asked.push(q); return fakeRun([])(q); };
    const only = await S.scanAccount(run, { since: '1 hour ago', includeSystem: true, types: ['Log'], concurrency: 1 });
    assert.deepStrictEqual(only.types.map(x => x.type), ['Log']);
    assert(!asked.some(q => q.includes('`NrDailyUsage`')), 'unselected type was queried');
    const sys = await S.scanAccount(fakeRun([]), { since: '1 hour ago', includeSystem: false, types: ['NrDailyUsage'], concurrency: 1 });
    assert.deepStrictEqual(sys.types.map(x => x.type), ['NrDailyUsage']);
    const none = await S.scanAccount(fakeRun([]), { since: '1 hour ago', includeSystem: true, types: ['Nope'], concurrency: 1 });
    assert.strictEqual(none.types.length, 0);
  });

  await t('identifier attributes are not value-scanned unless their name is sensitive', async () => {
    const seen = [];
    const run = async q => {
      seen.push(q);
      const usage = {};
      if (q.includes('keyset()')) return { results: [{ key: 'span.id', type: 'string' }, { key: 'entity.guid', type: 'string' }, { key: 'message', type: 'string' }, { key: 'password', type: 'string' }], usage };
      return { results: [{ total: 1 }], usage };
    };
    const r = await S.scanType(run, 'Span', '1 hour ago');
    const detail = seen.filter(q => q.includes(' AS d0')).join(' ');
    assert(!detail.includes('`span.id`') && !detail.includes('`entity.guid`'), 'id attrs were scanned');
    assert(detail.includes('`message`') && detail.includes('`password`'));
    assert.strictEqual(r.skippedIds, 2);
  });

  await t('passes run in parallel but never more than asked', async () => {
    let inflight = 0, peak = 0;
    const run = async q => {
      const usage = {};
      if (q.includes('keyset()')) return { results: Array.from({ length: 120 }, (_, i) => ({ key: `attr_${i}`, type: 'string' })), usage };
      if (!q.includes(' AS d0')) return { results: [{ total: 1 }], usage };
      inflight++; peak = Math.max(peak, inflight);
      await new Promise(r => setTimeout(r, 15));
      inflight--;
      return { results: [{ total: 1 }], usage };
    };
    const steps = [];
    await S.scanType(run, 'Wide', '1 hour ago', { onStep: s => steps.push(s) }, { passConcurrency: 3 });
    assert(peak > 1 && peak <= 3, `peak ${peak}`);
    const last = steps[steps.length - 1];
    assert.strictEqual(last.done, last.passes);
  });

  await t('sample queries quote attributes with dots and filter by detector', async () => {
    const q = S.sampleQuery('Log', 'user.email', 'email', '1 hour ago');
    assert(q.includes('`user.email`') && q.includes('RLIKE') && q.endsWith('LIMIT 12'));
    assert(S.sampleQuery('Log', 'x', null, '1 hour ago').includes('IS NOT NULL'));
  });

  console.log(`${n} scan tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
