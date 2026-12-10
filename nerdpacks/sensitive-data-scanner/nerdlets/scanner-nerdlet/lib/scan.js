'use strict';
// Scan engine. Pure code: every NRQL call goes through an injected `run(query) -> { results, usage }`, so tests can fake it.
//
// Cost model (measured on this stack): NRQL cost follows events SCANNED, not the number of filter() terms in a query, so
// one query can test hundreds of attribute/pattern pairs for the price of one pass over the event type. The engine
// therefore works in passes per event type, each pass as few queries as the query-length limit allows:
//   1. keyset()                     - attribute names and types           (1 pass)
//   2. detect: every detector on every string attribute, chunked          (1 pass per ~10 attributes)
// Attribute-name rules (patterns.classifyName) cost nothing. NRDB limits an RLIKE pattern to 256 characters, so detectors
// cannot be merged into one combined regex; they run as separate filters.

const P = require('./patterns');

const WINDOWS = [
  { id: '15m', label: 'Last 15 minutes', since: '15 minutes ago', secs: 900 },
  { id: '1h', label: 'Last hour', since: '1 hour ago', secs: 3600 },
  { id: '6h', label: 'Last 6 hours', since: '6 hours ago', secs: 21600 },
  { id: '1d', label: 'Last day', since: '1 day ago', secs: 86400 }
];
const MAX_QUERY_CHARS = 28000; // NRDB rejected a 73k query and accepted 37k
const MAX_SELECTS = 200;
const MAX_EVENTS_PER_TYPE = 20e6; // above this a type is scanned on a shorter recent slice so one huge table cannot take minutes
const MIN_SLICE_SECS = 60;
const MAX_SAMPLE_QUERIES = 15; // masked-sample captures per event type, worst findings first
const SAMPLES_KEPT = 5;
const MAX_STRING_ATTRS = 200; // ~10 attributes per query, so a type this wide is already ~20 passes
const SYSTEM_TYPE = /^(Nr[A-Z]|Entity|Public_|Relationship|Workload|AwsCloudWatch|Synthetic)/;

// Data sources the user can pick. First matching group wins; anything else is a custom event type.
const GROUPS = [
  { id: 'logs', label: 'Logs', test: t => t === 'Log' },
  { id: 'traces', label: 'Traces (spans)', test: t => /^Span(Event)?$/.test(t) },
  { id: 'metrics', label: 'Metrics', test: t => t === 'Metric' },
  { id: 'apm', label: 'APM', test: t => /^Transaction/.test(t) },
  { id: 'browser', label: 'Browser', test: t => /^(PageView|PageAction|BrowserInteraction|AjaxRequest|JavaScriptError|BrowserTiming|PageViewTiming)$/.test(t) },
  { id: 'mobile', label: 'Mobile', test: t => /^Mobile/.test(t) },
  { id: 'infra', label: 'Infrastructure', test: t => /Sample$/.test(t) || /^Infra/.test(t) },
  { id: 'synthetics', label: 'Synthetics', test: t => /^Synthetic/.test(t) },
  { id: 'system', label: 'New Relic system tables', test: t => SYSTEM_TYPE.test(t) }
];

/** [{ id, label, types }] for the non-empty groups, in a fixed order, custom events last. */
function groupTypes(types) {
  const out = GROUPS.map(g => ({ id: g.id, label: g.label, types: [] }));
  const custom = { id: 'custom', label: 'Custom events', types: [] };
  types.slice().sort((a, b) => a.localeCompare(b)).forEach(t => {
    const i = GROUPS.findIndex(g => g.test(t));
    (i < 0 ? custom : out[i]).types.push(t);
  });
  return [...out, custom].filter(g => g.types.length);
}

// Machine identifiers: always UUID/hex-like, never personal data, and the main source of look-alike card numbers.
// Skipped for value scanning unless their NAME looks sensitive (name rules still apply to them).
const ID_ATTR = /^(id|guid|timestamp|trace\.id|span\.id|parent\.id|process\.id|traceId|spanId|entity\.guid|entityGuid|newrelic\.[a-z.]+|nr\.[a-zA-Z.]+|instrumentation\.[a-z.]+)$/;

/** Run fn over items with at most n in flight. */
async function pool(items, n, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

const quote = name => '`' + String(name).replace(/`/g, '') + '`';

/** Split select expressions into groups that fit one query. */
function chunk(exprs, maxChars = MAX_QUERY_CHARS, maxCount = MAX_SELECTS) {
  const groups = [];
  let cur = [];
  let len = 0;
  exprs.forEach(e => {
    if (cur.length && (len + e.length > maxChars || cur.length >= maxCount)) { groups.push(cur); cur = []; len = 0; }
    cur.push(e);
    len += e.length + 2;
  });
  if (cur.length) groups.push(cur);
  return groups;
}

const filterExpr = (attr, detector, alias) => `filter(count(*), WHERE ${P.nrqlCondition(quote(attr), detector)}) AS ${alias}`;

const detailPairs = attrs => {
  const pairs = [];
  attrs.forEach(a => P.VALUE_DETECTORS.forEach(d => pairs.push({ attr: a, detector: d.id })));
  return pairs;
};
const pairText = (p, alias) => filterExpr(p.attr, P.detectorById(p.detector), alias);

/** One query for a list of { attr, detector } pairs. aliases map alias -> pair. */
function detailQuery(type, pairs, since) {
  const aliases = {};
  const texts = pairs.map((p, i) => { aliases[`d${i}`] = p; return pairText(p, `d${i}`); });
  return { query: `SELECT count(*) AS total, ${texts.join(', ')} FROM ${quote(type)} SINCE ${since}`, aliases, pairs };
}

/** Every detector on each attribute in `attrs`, chunked into queries that fit the length limit. */
function detailQueries(type, attrs, since) {
  const pairs = detailPairs(attrs);
  const sizes = chunk(pairs.map((p, i) => pairText(p, `d${i}`))).map(g => g.length);
  let at = 0;
  return sizes.map(n => { const q = detailQuery(type, pairs.slice(at, at + n), since); at += n; return q; });
}

const sampleQuery = (type, attr, detectorId, since, limit = 12) => {
  const d = detectorId ? P.detectorById(detectorId) : null;
  const where = d ? P.nrqlCondition(quote(attr), d) : `${quote(attr)} IS NOT NULL`;
  return `SELECT ${quote(attr)} AS v FROM ${quote(type)} WHERE ${where} SINCE ${since} LIMIT ${limit}`;
};

/** Raw query rows -> masked samples. Raw values never leave this function. */
const toSamples = (results, detectorId) => {
  const vals = (results || []).map(x => x.v).filter(v => v !== null && v !== undefined);
  const rows = vals.map(v => (detectorId ? { text: P.maskValue(v, 90), luhn: detectorId === 'card' ? P.hasLuhnCard(v) : null } : { text: P.shape(v) }));
  return { rows, luhnValid: rows.filter(x => x.luhn).length };
};

const toFinding = (type, attr, attrType, total, names, values) => {
  const all = [...names, ...values];
  const severity = P.worstSeverity(all.map(h => h.severity));
  const lead = values.find(h => h.severity === severity) || names.find(h => h.severity === severity) || all[0];
  return {
    id: `${type}::${attr}`, type, attr, attrType, total,
    names, values,
    category: lead.category, severity,
    source: names.length && values.length ? 'both' : values.length ? 'value' : 'name',
    // events behind the headline severity, not the noisiest low-severity detector
    matched: values.filter(v => v.severity === severity).reduce((m, v) => Math.max(m, v.count), 0) || values.reduce((m, v) => Math.max(m, v.count), 0)
  };
};

/** Scan one event type. Never throws for query problems: they come back in `warnings`. */
async function scanType(run, type, sinceIn, hooks = {}, opts = {}) {
  let since = sinceIn;
  const out = { type, total: 0, attrs: 0, truncated: false, findings: [], warnings: [], ccu: 0, scanned: 0 };
  const call = async query => {
    const r = await run(query);
    out.ccu += (r.usage && r.usage.ccu) || 0;
    out.scanned += (r.usage && r.usage.scannedEvents) || 0;
    if (hooks.onUsage) hooks.onUsage(r.usage);
    return r.results || [];
  };
  const stopped = () => hooks.cancelled && hooks.cancelled();

  // Very large types: count first, and if over the cap scan only the most recent slice, in proportion.
  const maxEvents = opts.maxEvents || MAX_EVENTS_PER_TYPE;
  if (opts.windowSecs) {
    try {
      const n = ((await call(`SELECT count(*) AS total FROM ${quote(type)} SINCE ${since}`))[0] || {}).total || 0;
      if (n > maxEvents) {
        const secs = Math.max(MIN_SLICE_SECS, Math.floor((opts.windowSecs * maxEvents) / n));
        since = `${secs} seconds ago`;
        out.sampled = { secs, ofSecs: opts.windowSecs, events: n };
      }
    } catch (e) { /* the scan below reports its own errors */ }
  }

  let keys;
  try {
    const seen = new Set();
    keys = (await call(`SELECT keyset() FROM ${quote(type)} SINCE ${since}`)).filter(k => k && k.key && !seen.has(k.key) && seen.add(k.key));
  } catch (e) { out.warnings.push(`keyset: ${e.message}`); return out; }
  out.attrs = keys.length;

  const nameHits = {};
  keys.forEach(k => { const h = P.classifyName(k.key, k.type); if (h.length) nameHits[k.key] = h; });

  let strKeys = keys.filter(k => k.type === 'string' && (nameHits[k.key] || !ID_ATTR.test(k.key))).map(k => k.key);
  out.skippedIds = keys.filter(k => k.type === 'string').length - strKeys.length;
  strKeys.sort((a, b) => (nameHits[b] ? 1 : 0) - (nameHits[a] ? 1 : 0)); // name-flagged attributes survive the cap
  if (strKeys.length > MAX_STRING_ATTRS) { strKeys = strKeys.slice(0, MAX_STRING_ATTRS); out.truncated = true; }

  const values = {}; // attr -> [{ detector hit + count }]
  if (strKeys.length) {
    // NRDB can time out on a heavy event type. Split the failing query in half and retry, down to a single pair.
    const detect = async pairs => {
      if (stopped()) return;
      const dq = detailQuery(type, pairs, since);
      try {
        const row = (await call(dq.query))[0] || {};
        out.total = Math.max(out.total, row.total || 0);
        Object.keys(dq.aliases).forEach(al => {
          if (!(row[al] > 0)) return;
          const { attr, detector } = dq.aliases[al];
          const d = P.detectorById(detector);
          (values[attr] = values[attr] || []).push({ id: d.id, label: d.label, category: d.category, severity: d.severity, count: row[al], note: d.note });
        });
      } catch (e) {
        if (/timeout|timed out/i.test(e.message) && pairs.length > 1) {
          const mid = Math.ceil(pairs.length / 2);
          await detect(pairs.slice(0, mid));
          await detect(pairs.slice(mid));
        } else out.warnings.push(`detect: ${e.message.slice(0, 160)}`);
      }
    };
    const plan = detailQueries(type, strKeys, since);
    let finished = 0;
    if (hooks.onStep) hooks.onStep({ type, done: 0, passes: plan.length });
    await pool(plan, opts.passConcurrency || 4, async dq => {
      await detect(dq.pairs);
      finished += 1;
      if (hooks.onStep) hooks.onStep({ type, done: finished, passes: plan.length });
    });
  } else {
    try { out.total = ((await call(`SELECT count(*) AS total FROM ${quote(type)} SINCE ${since}`))[0] || {}).total || 0; } catch (e) { out.warnings.push(`count: ${e.message}`); }
  }

  // Capture masked samples NOW. Events age out of the window, so asking again later often finds nothing.
  const hits = [];
  Object.keys(values).forEach(a => values[a].forEach(v => hits.push({ attr: a, v })));
  hits.sort((x, y) => P.sevRank(x.v.severity) - P.sevRank(y.v.severity) || y.v.count - x.v.count);
  if (hits.length && hooks.onStep) hooks.onStep({ type, label: 'capturing samples', done: 1, passes: 1 });
  await pool(hits.slice(0, MAX_SAMPLE_QUERIES), opts.passConcurrency || 4, async h => {
    if (stopped()) return;
    try {
      const sm = toSamples(await call(sampleQuery(type, h.attr, h.v.id, since)), h.v.id);
      h.v.samples = sm.rows.slice(0, SAMPLES_KEPT);
      h.v.sampleOf = sm.rows.length;
      h.v.luhnValid = sm.luhnValid;
    } catch (e) { /* samples are a bonus; the finding stands without them */ }
  });

  const typeOf = {};
  keys.forEach(k => { typeOf[k.key] = k.type; });
  const attrsWithFindings = new Set([...Object.keys(nameHits), ...Object.keys(values).filter(a => (values[a] || []).length)]);
  attrsWithFindings.forEach(a => {
    out.findings.push(toFinding(type, a, typeOf[a], out.total, nameHits[a] || [], (values[a] || []).sort((x, y) => P.sevRank(x.severity) - P.sevRank(y.severity))));
  });
  return out;
}

/**
 * Scan every event type in the account.
 * hooks: { onProgress({ done, total, current, ccu, scanned }), onType(result), cancelled() }
 * opts:  { since, includeSystem, types?, ccuCap, concurrency }
 */
async function scanAccount(run, opts, hooks = {}) {
  const since = opts.since;
  const listed = await run(`SHOW EVENT TYPES SINCE ${since}`);
  let types = (listed.results || []).map(r => r.eventType).filter(Boolean); // rows of { eventType }
  if (opts.types) types = types.filter(t => opts.types.includes(t)); // an explicit selection wins, system tables included
  else if (!opts.includeSystem) types = types.filter(t => !SYSTEM_TYPE.test(t));
  const active = {};
  const fraction = {};
  const typeConc = Math.max(1, Math.min(opts.concurrency || 3, types.length));
  const passConc = Math.max(2, Math.floor(6 / typeConc)); // about 6 queries in flight overall
  const startedAt = Date.now();
  const totals = { done: 0, total: types.length, current: [], ccu: (listed.usage && listed.usage.ccu) || 0, scanned: 0 };
  const results = [];
  const skipped = [];
  let capHit = false;
  const queue = types.slice();
  const emit = () => hooks.onProgress && hooks.onProgress({ ...totals, startedAt, fraction: Object.keys(fraction).reduce((n, t) => n + fraction[t], 0), current: Object.keys(active).map(t => (active[t] ? `${t} (${active[t]})` : t)) });
  emit();

  const worker = async () => {
    while (queue.length) {
      if (hooks.cancelled && hooks.cancelled()) return;
      if (opts.ccuCap && totals.ccu >= opts.ccuCap) { capHit = true; return; }
      const type = queue.shift();
      active[type] = 'starting';
      emit();
      let res;
      try {
        res = await scanType(run, type, since, {
          cancelled: hooks.cancelled,
          onStep: st => { active[type] = st.label || `${st.done} of ${st.passes} passes`; fraction[type] = st.passes ? st.done / st.passes : 0; emit(); },
          onUsage: u => { totals.ccu += (u && u.ccu) || 0; totals.scanned += (u && u.scannedEvents) || 0; }
        }, { windowSecs: opts.windowSecs, maxEvents: opts.maxEvents, passConcurrency: passConc });
      } catch (e) { res = { type, total: 0, attrs: 0, findings: [], warnings: [e.message], ccu: 0, scanned: 0 }; }
      delete active[type]; delete fraction[type];
      totals.done += 1;
      results.push(res);
      if (hooks.onType) hooks.onType(res);
      emit();
    }
  };
  await Promise.all(Array.from({ length: typeConc }, worker));
  skipped.push(...queue);
  return { since, types: results, skipped, capHit, cancelled: !!(hooks.cancelled && hooks.cancelled()), ccu: totals.ccu, scanned: totals.scanned };
}

/** Flatten per-type results into one finding list, worst first. */
function allFindings(typeResults) {
  const list = [];
  typeResults.forEach(t => t.findings.forEach(f => list.push(f)));
  return list.sort((a, b) => P.sevRank(a.severity) - P.sevRank(b.severity) || b.matched - a.matched || a.id.localeCompare(b.id));
}

function summarise(findings) {
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  const byCategory = {};
  findings.forEach(f => {
    bySeverity[f.severity] += 1;
    byCategory[f.category] = (byCategory[f.category] || 0) + 1;
  });
  return { total: findings.length, bySeverity, byCategory };
}

/** Masked samples for one finding (never raw values). detectorId null = attribute-name finding, shown as value shapes. */
async function fetchSamples(run, finding, detectorId, since) {
  const r = await run(sampleQuery(finding.type, finding.attr, detectorId, since));
  const sm = toSamples(r.results, detectorId);
  return { ...sm, of: sm.rows.length, ccu: (r.usage && r.usage.ccu) || 0 };
}

module.exports = { WINDOWS, SYSTEM_TYPE, GROUPS, groupTypes, MAX_QUERY_CHARS, quote, chunk, detailQuery, detailQueries, sampleQuery, scanType, scanAccount, allFindings, summarise, fetchSamples, toFinding };
