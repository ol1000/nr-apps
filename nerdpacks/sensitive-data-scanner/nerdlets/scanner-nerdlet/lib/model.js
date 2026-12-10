'use strict';
// Pure helpers for saving the last scan, filtering findings and exporting. No raw values are ever stored or exported:
// findings only carry attribute names, detector ids and counts.
const P = require('./patterns');
const { toFinding } = require('./scan');

const MAX_DOC_CHARS = 50000; // NerdStorage documents are limited in size; stay well under

/** Compact a scan result for NerdStorage. Drops the least severe findings first if it would be too large. */
function compactScan(scan, findings) {
  const doc = {
    at: scan.at, since: scan.since, windowId: scan.windowId, ccu: scan.ccu, scanned: scan.scanned,
    scope: scan.scope || null, capHit: !!scan.capHit, cancelled: !!scan.cancelled, skipped: scan.skipped || [], trimmed: 0,
    types: scan.types.map(t => ({ type: t.type, total: t.total, attrs: t.attrs, w: (t.warnings || []).length, tr: !!t.truncated, si: t.skippedIds || 0, ccu: t.ccu, scanned: t.scanned })),
    findings: findings.map(f => ({ t: f.type, a: f.attr, k: f.attrType, n: f.total, nm: f.names.map(h => h.id), v: f.values.map(h => (h.samples ? [h.id, h.count, h.samples.map(x => [x.text, x.luhn ? 1 : 0]), h.sampleOf, h.luhnValid] : [h.id, h.count])) }))
  };
  // Too big: drop samples from the least severe findings first, then the findings themselves (they are sorted worst first).
  while (JSON.stringify(doc).length > MAX_DOC_CHARS && doc.findings.length) {
    const withSamples = doc.findings.slice().reverse().find(f => f.v.some(x => x[2]));
    if (withSamples) withSamples.v.forEach(x => { x.length = 2; });
    else { doc.findings.pop(); doc.trimmed += 1; }
  }
  return doc;
}

/** Rebuild what the UI works with from a saved doc. Unknown ids (rules removed in a later version) are dropped. */
function expandScan(doc) {
  if (!doc || !Array.isArray(doc.findings)) return null;
  const nameOf = id => P.NAME_RULES.find(r => r.id === id);
  const findings = doc.findings.map(f => {
    const names = (f.nm || []).map(nameOf).filter(Boolean).map(r => ({ id: r.id, label: r.label, category: r.category, severity: r.severity }));
    const values = (f.v || []).map(([id, count, smp, of, luhnValid]) => {
      const d = P.detectorById(id);
      return d && { id: d.id, label: d.label, category: d.category, severity: d.severity, count, note: d.note, ...(smp ? { samples: smp.map(([text, l]) => ({ text, luhn: d.id === 'card' ? !!l : null })), sampleOf: of, luhnValid } : {}) };
    }).filter(Boolean);
    return names.length || values.length ? toFinding(f.t, f.a, f.k, f.n, names, values) : null;
  }).filter(Boolean);
  return { scan: { ...doc, types: (doc.types || []).map(t => ({ ...t, warnings: new Array(t.w || 0).fill(''), truncated: t.tr, skippedIds: t.si })) }, findings };
}

const SEARCHABLE = f => `${f.type} ${f.attr} ${f.category} ${f.names.map(n => n.label).join(' ')} ${f.values.map(v => v.label).join(' ')}`.toLowerCase();

/** filters: { severities:Set, categories:Set, source:'all'|'name'|'value'|'both', search, showIgnored } */
function filterFindings(findings, filters, ignored = {}) {
  const q = (filters.search || '').trim().toLowerCase();
  return findings.filter(f => {
    if (filters.severities && filters.severities.size && !filters.severities.has(f.severity)) return false;
    if (filters.categories && filters.categories.size && !filters.categories.has(f.category)) return false;
    if (filters.source && filters.source !== 'all' && f.source !== filters.source) return false;
    if (!filters.showIgnored && ignored[f.id]) return false;
    return !q || SEARCHABLE(f).includes(q);
  });
}

const csvCell = v => { const s = String(v === null || v === undefined ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function toCsv(findings, ignored = {}) {
  const head = ['severity', 'category', 'event_type', 'attribute', 'detected_by', 'detectors', 'matching_events', 'events_scanned', 'match_pct', 'ignored'];
  const rows = findings.map(f => [
    f.severity, f.category, f.type, f.attr, f.source,
    [...f.names.map(n => n.label), ...f.values.map(v => v.label)].join('; '),
    f.matched, f.total, f.total ? ((f.matched / f.total) * 100).toFixed(2) : '', ignored[f.id] ? 'yes' : 'no'
  ]);
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
}

/** The NRQL a user can run to list the events behind a value finding. Returns masked-nothing: it is just the query. */
function reproduceQuery(finding, detectorId, since) {
  const { quote, sampleQuery } = require('./scan');
  const d = P.detectorById(detectorId);
  return d ? `SELECT count(*) FROM ${quote(finding.type)} WHERE ${P.nrqlCondition(quote(finding.attr), d)} SINCE ${since}` : sampleQuery(finding.type, finding.attr, null, since);
}

const sparkline = (values, w = 160, h = 34) => {
  if (values.length < 2) return '';
  const max = Math.max(...values, 1);
  return values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - (v / max) * (h - 8)).toFixed(1)}`).join(' ');
};

module.exports = { MAX_DOC_CHARS, compactScan, expandScan, filterFindings, toCsv, reproduceQuery, sparkline };
