'use strict';
const assert = require('assert');
const M = require('../nerdlets/aqm-nerdlet/lib/model');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const cond = (o) => M.toCondition({ conditionId: 1, name: 'c', policy: 'p', opens: 100, closes: 100, ...o }, 7);
// chattyHours is over the whole 7-day window, so 3 busy hours a day = 21

t('flapping needs 5+ closes and 50%+ under 5 min', () => {
  assert.deepStrictEqual(cond({ short: 60 }).tags, ['flapping']);
  assert.deepStrictEqual(cond({ closes: 4, opens: 4, short: 4 }).tags, []);
  assert.strictEqual(cond({ short: 49 }).verdict, 'healthy');
});
t('chatty outranks flapping as the primary verdict', () => {
  const c = cond({ short: 90, chattyHours: 25 });
  assert.deepStrictEqual(c.tags, ['chatty', 'flapping']);
  assert.strictEqual(c.verdict, 'chatty');
});
t('chatty needs 3+ busy hours a day on average, not 3 in a week', () => {
  assert.ok(!cond({ chattyHours: 20 }).tags.includes('chatty'));
  assert.ok(cond({ chattyHours: 21 }).tags.includes('chatty'));
  assert.ok(M.toCondition({ conditionId: 1, opens: 5, chattyHours: 3 }, 1).tags.includes('chatty'));
});
t('force-closed, signal loss and muted are detected', () => {
  assert.ok(cond({ expired: 60 }).tags.includes('stuck'));
  assert.ok(cond({ los: 40 }).tags.includes('signal'));
  assert.ok(cond({ muted: 80 }).tags.includes('muted'));
});
t('noise points are bounded by volume and floor at 5%', () => {
  assert.strictEqual(cond({}).noise, 5);
  assert.ok(cond({ short: 100 }).noise <= 100);
  assert.ok(cond({ short: 100, chattyHours: 90, muted: 100 }).noise === 100);
});
t('per-day uses the window length', () => assert.strictEqual(M.toCondition({ conditionId: 1, opens: 70 }, 7).perDay, 10));
t('a zero-close condition does not divide by zero', () => {
  const c = M.toCondition({ conditionId: 2, opens: 3 }, 7);
  assert.strictEqual(c.flapPct, 0);
  assert.strictEqual(c.avgMins, 0);
});
t('shares sum to 1', () => {
  const cs = [cond({ opens: 30 }), cond({ opens: 70 })];
  M.annotateShares(cs);
  assert.ok(Math.abs(cs[0].share + cs[1].share - 1) < 1e-9);
});
t('kpi direction: fewer events is good, fewer acks is bad, flat is flat', () => {
  const k = M.kpis({ opens: 50, closes: 50, secs: 3000, short: 5 }, { opens: 100, closes: 100, secs: 6000, short: 10 },
    { created: 10, acked: 2, mtti: 5 }, { created: 10, acked: 5, mtti: 5 });
  const by = id => k.find(x => x.id === id);
  assert.strictEqual(by('count').tone, 'good');
  assert.strictEqual(by('acked').tone, 'bad');
  assert.strictEqual(by('mtti').tone, 'flat');
  assert.strictEqual(M.kpis({ opens: 1 }, {}, {}, {})[0].delta, null);
});
t('health: perfect account is 100/A, worst is E, no ack costs 20 points', () => {
  const perfect = M.healthScore({ closes: 100, short: 0, expired: 0, long: 0 }, { created: 10, acked: 10 }, []);
  assert.strictEqual(perfect.score, 100); assert.strictEqual(perfect.grade, 'A');
  const bad = M.healthScore({ closes: 100, short: 90, expired: 90, long: 90 }, { created: 10, acked: 0 }, [cond({ chattyHours: 90 })]);
  assert.strictEqual(bad.score, 0); assert.strictEqual(bad.grade, 'E');
  const noAck = M.healthScore({ closes: 100, short: 0, expired: 0, long: 0 }, { created: 10, acked: 0 }, []);
  assert.strictEqual(noAck.score, 80); assert.strictEqual(noAck.worst.id, 'ack');
});
t('what-if removes incidents shorter than the extra wait', () => {
  const d = [30, 60, 120, 240, 400, 4000];
  const w = M.whatIf(d, [2, 5]);
  assert.strictEqual(w[0].removed, 2); assert.strictEqual(w[1].removed, 4);
  assert.strictEqual(w[1].remaining, 2);
  assert.strictEqual(M.suggestWait(d, 0.6), 5);
  assert.strictEqual(M.suggestWait([4000, 5000], 0.6), null);
  assert.deepStrictEqual(M.whatIf([], [2])[0].removedPct, 0);
});
t('recommendations use the real settings and never come back empty', () => {
  const c = cond({ short: 90, thresholdDuration: 300 });
  assert.ok(M.recommend(c, 10)[0].includes('10 minutes'));
  assert.ok(M.recommend(c, 10)[0].includes('5 min'));
  assert.ok(M.recommend(c, 10, 0.83)[0].includes('83%'));
  assert.strictEqual(M.recommend(cond({}))[0], 'No quality problems in this window. Nothing to do.');
});
t('top actions skip healthy conditions and rank by noise', () => {
  const a = cond({ short: 90, opens: 100 }); a.id = 'a';
  const b = cond({ short: 450, opens: 500, closes: 500 }); b.id = 'b';
  const h = cond({ opens: 900, closes: 900 }); h.id = 'h';
  const acts = M.topActions([a, b, h], 5);
  assert.deepStrictEqual(acts.map(x => x.cond.id), ['b', 'a']);
  assert.ok(acts[0].savedPct > 0 && acts[0].savedPct < 1);
});
t('filters: problem, tag, search, policy, hide accepted, sort', () => {
  const a = cond({ short: 90, name: 'Alpha' }); a.id = 'a';
  const b = cond({ name: 'Beta', policy: 'Other', opens: 200, closes: 200 }); b.id = 'b';
  assert.deepStrictEqual(M.filterConditions([a, b], { verdict: 'problem' }).map(c => c.id), ['a']);
  assert.deepStrictEqual(M.filterConditions([a, b], { verdict: 'flapping' }).map(c => c.id), ['a']);
  assert.deepStrictEqual(M.filterConditions([a, b], { search: 'bet' }).map(c => c.id), ['b']);
  assert.deepStrictEqual(M.filterConditions([a, b], { policy: 'Other' }).map(c => c.id), ['b']);
  assert.deepStrictEqual(M.filterConditions([a, b], { hideAccepted: true, reviews: { a: { status: 'accepted' } } }).map(c => c.id), ['b']);
  assert.deepStrictEqual(M.filterConditions([a, b], { sort: 'opens', dir: 'desc' }).map(c => c.id), ['b', 'a']);
  assert.deepStrictEqual(M.filterConditions([a, b], { sort: 'name', dir: 'asc' }).map(c => c.id), ['a', 'b']);
});
t('engagement parses JSON policy arrays and ranks by untouched volume', () => {
  const rows = M.toEngagement([{ policyNames: '["A"]', created: 10, acked: 10 }, { policyNames: '["B","C"]', created: 50, acked: 0, closed: 4, forced: 2 }]);
  assert.strictEqual(rows[0].policy, 'B, C'); assert.strictEqual(rows[0].untouched, 50); assert.strictEqual(rows[0].forcedPct, 0.5);
});
t('cleanup separates disabled from never-fired', () => {
  const inv = [{ id: '1', name: 'a', enabled: false, policyId: '9' }, { id: '2', name: 'b', enabled: true, policyId: '9' }, { id: '3', name: 'c', enabled: true, policyId: '9' }];
  const r = M.cleanup(inv, [3], { 9: 'Pol' });
  assert.deepStrictEqual(r.disabled.map(c => c.id), ['1']);
  assert.deepStrictEqual(r.quiet.map(c => c.id), ['2']);
  assert.strictEqual(r.quiet[0].policy, 'Pol');
});
t('tuning impact credits conditions that went quiet', () => {
  const c = cond({ opens: 7 }); c.id = 'x';
  const r = M.tuningImpact({ x: { status: 'tuned', baseline: { perDay: 20 } }, y: { status: 'tuned', baseline: { perDay: 10 } }, z: { status: 'accepted' } }, [c]);
  assert.strictEqual(r.count, 2); assert.strictEqual(r.saved, 29);
});
t('csv quotes commas and quotes; summary mentions the top fix', () => {
  const c = cond({ short: 90, name: 'a,"b"' }); M.annotateShares([c]);
  assert.ok(M.toCsv([c]).includes('"a,""b"""'));
  const kp = M.kpis({ opens: 5 }, { opens: 10 }, {}, {});
  const s = M.summaryText({ account: 'Acct', windowLabel: 'Last 7 days', health: { score: 50, grade: 'C', worst: { label: 'Flapping' } }, kp, actions: M.topActions([c], 1) });
  assert.ok(s.includes('Fix first') && s.includes('50/100'));
});
t('config history flags settings first seen after the review', () => {
  const rows = [{ facet: ['95.0', '<', '120', '60', 'all'], first: 100, last: 900, n: 5 }, { facet: ['90.0', '<', '300', '60', 'all'], first: 500, last: 900, n: 2 }];
  const h = M.configHistory(rows, 300);
  assert.strictEqual(h.list.length, 2); assert.strictEqual(h.changed.length, 1); assert.strictEqual(h.changed[0].durationSecs, 300);
  assert.strictEqual(M.configHistory(rows, 0).changed.length, 0); assert.deepStrictEqual(M.configHistory(null, 5).list, []);
});
t('explain: optimise, delete-leaning and keep each argue from the data', () => {
  const o = M.explain(cond({ short: 90, chattyHours: 30 }));
  assert.strictEqual(o.action, 'optimise');
  assert.ok(o.sections.map(s => s.title).includes('What to do'));
  assert.ok(o.sections[0].text.includes('90 of 100') || o.sections[0].text.includes('90%'));
  assert.strictEqual(M.explain(cond({ los: 70 })).action, 'delete');
  assert.ok(M.explain(cond({ los: 70 })).sections.some(s => s.title === 'Before you delete it'));
  assert.strictEqual(M.explain(cond({ muted: 90 })).action, 'delete');
  assert.strictEqual(M.explain(cond({ los: 2, closes: 3, opens: 3 })).action, 'optimise'); // tiny sample: never advise deleting
  assert.strictEqual(M.explain(cond({})).action, 'keep');
  assert.strictEqual(M.explainCleanup('disabled', { name: 'x' }).action, 'delete');
  assert.strictEqual(M.explainCleanup('quiet', { name: 'x' }).action, 'review');
});
t('every component used in the views is defined (catches deleted helpers)', () => {
  const fs = require('fs');
  ['view.js', 'guide.js'].forEach(f => {
    const src = fs.readFileSync(require('path').join(__dirname, '../nerdlets/aqm-nerdlet', f), 'utf8');
    const used = new Set([...src.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map(m => m[1]));
    used.delete('React');
    used.forEach(name => {
      const defined = new RegExp(`(const|class|function)\\s+${name}\\b`).test(src) || new RegExp(`import\\s+${name}\\b`).test(src);
      assert.ok(defined, `${f} uses <${name}> but never defines it`);
    });
  });
});
console.log(`\n${n} passed`);
