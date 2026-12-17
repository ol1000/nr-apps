'use strict';
// Pure logic for Alert Quality Manager: no nr1 imports, so it is unit-tested with plain node (npm test).
// Vocabulary follows New Relic's AQM guide: "incident" = one condition breach (NrAiIncident),
// "issue" = the grouped thing responders see and acknowledge (NrAiIssue).

const SHORT_SECS = 300;     // docs: "percent under 5 minutes" marks flapping
const LONG_SECS = 86400;    // open longer than a day
const CHATTY_OPENS = 3;     // docs: noisy = 3+ issues per hour ...
const CHATTY_HOURS = 3;     // ... for at least 3 hours

const WINDOWS = [
  { id: '24h', label: 'Last 24 hours', days: 1, since: '1 day ago', prev: 'SINCE 2 days ago UNTIL 1 day ago', bucket: '1 hour' },
  { id: '7d', label: 'Last 7 days', days: 7, since: '7 days ago', prev: 'SINCE 14 days ago UNTIL 7 days ago', bucket: '1 day' },
  { id: '14d', label: 'Last 14 days', days: 14, since: '14 days ago', prev: 'SINCE 28 days ago UNTIL 14 days ago', bucket: '1 day' },
  { id: '30d', label: 'Last 30 days', days: 30, since: '30 days ago', prev: 'SINCE 60 days ago UNTIL 30 days ago', bucket: '1 day' }
];

const VERDICTS = {
  chatty: { label: 'Chatty', tone: 'bad', order: 1, why: 'Opens 3 or more times an hour, for 3 or more hours a day.' },
  flapping: { label: 'Flapping', tone: 'bad', order: 2, why: 'Half or more of its incidents close within 5 minutes.' },
  stuck: { label: 'Never recovers', tone: 'warn', order: 3, why: 'Half or more of its incidents were force-closed by the time limit, not by recovery.' },
  signal: { label: 'Signal loss', tone: 'warn', order: 4, why: 'A third or more of its incidents closed because the data stopped arriving.' },
  muted: { label: 'Muted', tone: 'warn', order: 5, why: 'Half or more of its incidents are muted: people are silencing it rather than fixing it.' },
  healthy: { label: 'Healthy', tone: 'good', order: 9, why: 'No quality problems detected in this window.' }
};

const n = v => (typeof v === 'number' && isFinite(v) ? v : 0);
const ratio = (a, b) => (b > 0 ? a / b : 0);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** One facet row of the per-condition query -> a plain condition record with derived rates. */
function toCondition(r, windowDays) {
  const opens = n(r.opens);
  const closes = n(r.closes);
  const c = {
    id: String(r.conditionId),
    name: r.name || `Condition ${r.conditionId}`,
    policy: r.policy || '',
    policyId: r.policyId ? String(r.policyId) : '',
    link: r.link || '',
    type: r.type || '',
    opens, closes,
    short: n(r.short), long: n(r.long), expired: n(r.expired), los: n(r.los),
    crit: n(r.crit), muted: n(r.muted),
    secs: n(r.secs),
    entities: n(r.entities),
    chattyHours: n(r.chattyHours),
    cfg: {
      operator: r.operator || '', threshold: r.threshold === undefined || r.threshold === null ? '' : String(r.threshold),
      durationSecs: n(r.thresholdDuration), occurrences: r.occurrences || '',
      limitSecs: n(r.limitSecs), query: r.query || ''
    }
  };
  c.days = windowDays > 0 ? windowDays : 1;
  c.perDay = opens / c.days;
  c.flapPct = ratio(c.short, closes);
  c.expiredPct = ratio(c.expired, closes);
  c.losPct = ratio(c.los, closes);
  c.mutedPct = ratio(c.muted, opens);
  c.avgMins = closes ? c.secs / closes / 60 : 0;
  c.hours = c.secs / 3600;
  c.tags = tagsOf(c);
  c.verdict = c.tags[0] || 'healthy';
  // "Noise points": how much of this condition's volume is probably wasted attention. Explained in the UI popup.
  const w = clamp(c.flapPct + 0.5 * c.expiredPct + (c.tags.includes('chatty') ? 0.25 : 0) + 0.25 * c.mutedPct, 0.05, 1);
  c.noise = Math.round(opens * w);
  return c;
}

function tagsOf(c) {
  const t = [];
  // New Relic's rule is 3+ busy hours within 24. Over a longer window that means 3+ busy hours a day on average.
  if (c.chattyHours >= CHATTY_HOURS * c.days) t.push('chatty');
  if (c.closes >= 5 && c.flapPct >= 0.5) t.push('flapping');
  if (c.closes >= 3 && c.expiredPct >= 0.5) t.push('stuck');
  if (c.closes >= 3 && c.losPct >= 1 / 3) t.push('signal');
  if (c.opens >= 3 && c.mutedPct >= 0.5) t.push('muted');
  return t;
}

/** Totals over a set of conditions, plus each condition's share of volume. */
function annotateShares(conds) {
  const total = conds.reduce((s, c) => s + c.opens, 0);
  conds.forEach(c => { c.share = ratio(c.opens, total); });
  return total;
}

/** KPI rows (now vs previous period) in the order of New Relic's AQM guide. */
function kpis(inc, prevInc, iss, prevIss) {
  const get = (i, s) => {
    const closes = n(i.closes);
    return {
      count: n(i.opens),
      minutes: n(i.secs) / 60,
      mttc: closes ? n(i.secs) / closes / 60 : 0,
      under5: closes ? (n(i.short) / closes) * 100 : 0,
      acked: n(s.created) ? (n(s.acked) / n(s.created)) * 100 : 0,
      mtti: n(s.mtti)
    };
  };
  const a = get(inc, iss);
  const b = get(prevInc, prevIss);
  const defs = [
    { id: 'count', label: 'Alert events', unit: '', lowerBetter: true },
    { id: 'minutes', label: 'Accumulated minutes', unit: ' min', lowerBetter: true },
    { id: 'mttc', label: 'Mean time to close', unit: ' min', lowerBetter: true, dp: 1 },
    { id: 'under5', label: 'Closed in under 5 min', unit: '%', lowerBetter: true, dp: 1 },
    { id: 'acked', label: 'Acknowledged', unit: '%', lowerBetter: false, dp: 1 },
    { id: 'mtti', label: 'Mean time to investigate', unit: ' min', lowerBetter: true, dp: 1 }
  ];
  return defs.map(d => {
    const now = a[d.id];
    const before = b[d.id];
    const delta = before ? ((now - before) / before) * 100 : null;
    let tone = 'flat';
    if (delta !== null && Math.abs(delta) >= 3) tone = (delta < 0) === d.lowerBetter ? 'good' : 'bad';
    return { ...d, now, before, delta, tone };
  });
}

/** Account health score 0-100 with an explained breakdown. Every component is capped, so no single thing hides the rest. */
function healthScore(inc, iss, conds) {
  const closes = n(inc.closes);
  const flap = ratio(n(inc.short), closes);
  const expired = ratio(n(inc.expired), closes);
  const long = ratio(n(inc.long), closes);
  const acked = ratio(n(iss.acked), n(iss.created));
  const firing = conds.length;
  const chatty = firing ? conds.filter(c => c.tags.includes('chatty')).length / firing : 0;
  const parts = [
    { id: 'flap', label: 'Flapping', max: 25, pts: 25 * (1 - clamp(flap / 0.4, 0, 1)), detail: `${pct(flap)} of incidents close in under 5 min (full marks at 0%, none at 40%+)` },
    { id: 'expired', label: 'Force-closed', max: 20, pts: 20 * (1 - clamp(expired / 0.4, 0, 1)), detail: `${pct(expired)} close by time limit instead of recovering (none at 40%+)` },
    { id: 'ack', label: 'Engagement', max: 20, pts: 20 * clamp(acked / 0.4, 0, 1), detail: `${pct(acked)} of issues acknowledged (full marks at 40%+)` },
    { id: 'chatty', label: 'Chatty conditions', max: 20, pts: 20 * (1 - clamp(chatty / 0.3, 0, 1)), detail: `${pct(chatty)} of firing conditions are chatty (none at 30%+)` },
    { id: 'long', label: 'Long-running', max: 15, pts: 15 * (1 - clamp(long / 0.2, 0, 1)), detail: `${pct(long)} of incidents stay open over a day (none at 20%+)` }
  ].map(p => ({ ...p, lost: p.max - p.pts }));
  const score = Math.round(parts.reduce((s, p) => s + p.pts, 0));
  const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'E';
  return { score, grade, parts, worst: parts.slice().sort((a, b) => b.lost - a.lost)[0] };
}

function pct(r) { return `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`; }

/**
 * What-if: if the condition had to be breaching for `extraMins` longer before opening, an incident whose whole
 * life was shorter than that would never have opened. durations are seconds of closed incidents.
 */
function whatIf(durations, extraMinsList) {
  const total = durations.length;
  return (extraMinsList || [2, 5, 10, 15, 30]).map(m => {
    const removed = durations.filter(d => d < m * 60).length;
    return { extraMins: m, removed, remaining: total - removed, removedPct: ratio(removed, total) };
  });
}

/** Smallest extra wait that removes at least `target` of incidents, or null. */
function suggestWait(durations, target) {
  const goal = target || 0.6;
  for (const m of [1, 2, 3, 5, 10, 15, 20, 30, 45, 60]) {
    if (ratio(durations.filter(d => d < m * 60).length, durations.length) >= goal) return m;
  }
  return null;
}

const mins = s => Math.round(s / 60);

/** Plain-English next step for one condition, using its real settings. */
function recommend(c, suggested, removedPct) {
  const cur = c.cfg.durationSecs ? `${mins(c.cfg.durationSecs)} min` : 'its current duration';
  const out = [];
  if (c.tags.includes('chatty')) {
    out.push(`Fires ${c.perDay >= 10 ? Math.round(c.perDay) : c.perDay.toFixed(1)} times a day, in bursts. Lengthen the aggregation window or the "for at least" duration so one bad spell is one alert, or raise the threshold${c.entities > 5 ? `. It spans ${c.entities} entities, so check whether one noisy entity is driving it` : ''}.`);
  }
  if (c.tags.includes('flapping')) {
    out.push(suggested
      ? `${pct(c.flapPct)} close within 5 minutes. Require the breach to last about ${suggested} minutes longer (now ${cur}) and about ${pct(removedPct === undefined ? ratio(c.short, c.closes) : removedPct)} of its incidents never open.`
      : `${pct(c.flapPct)} close within 5 minutes. Require the breach to last longer (now ${cur}) or widen the aggregation window so brief spikes do not alert.`);
  }
  if (c.tags.includes('stuck')) {
    out.push(`${pct(c.expiredPct)} are force-closed after the ${c.cfg.limitSecs ? `${Math.round(c.cfg.limitSecs / 3600)} h` : ''} time limit, so the signal never recovers. Either the threshold sits permanently inside normal behaviour (re-baseline it) or a real problem is being ignored. Do not just leave it open.`);
  }
  if (c.tags.includes('signal')) {
    out.push(`${pct(c.losPct)} close because data stopped. Entities are probably short-lived. Scope the query to stable entities, or set loss-of-signal handling so a vanished entity does not leave an alert behind.`);
  }
  if (c.tags.includes('muted')) {
    out.push(`${pct(c.mutedPct)} of incidents are muted. A muting rule that hides most of a condition is a disabled condition in disguise: fix the cause or retire it.`);
  }
  if (!out.length) out.push('No quality problems in this window. Nothing to do.');
  return out;
}

/** The headline action list: worst conditions first, with the volume saved if each were fixed. */
function topActions(conds, limit) {
  const total = conds.reduce((s, c) => s + c.opens, 0);
  return conds.filter(c => c.verdict !== 'healthy').sort((a, b) => b.noise - a.noise).slice(0, limit || 5).map(c => ({
    cond: c, savedPct: ratio(c.noise, total), saved: c.noise
  }));
}

/** Sort + filter used by the conditions table. */
function filterConditions(conds, f) {
  const q = (f.search || '').trim().toLowerCase();
  let rows = conds.filter(c => {
    if (f.verdict && f.verdict !== 'all') {
      if (f.verdict === 'problem' ? c.verdict === 'healthy' : !c.tags.includes(f.verdict) && !(f.verdict === 'healthy' && c.verdict === 'healthy')) return false;
    }
    const st = f.reviews && f.reviews[c.id];
    if (f.hideAccepted && st && st.status === 'accepted') return false;
    if (f.policy && f.policy !== 'all' && c.policy !== f.policy) return false;
    if (q && !`${c.name} ${c.policy} ${c.id}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const key = f.sort || 'noise';
  const dir = f.dir === 'asc' ? 1 : -1;
  const val = c => (key === 'name' ? c.name.toLowerCase() : key === 'verdict' ? VERDICTS[c.verdict].order : c[key]);
  rows = rows.slice().sort((a, b) => {
    const x = val(a); const y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
  return rows;
}

/** Engagement rows from the per-policy issue query. policyNames arrives as a JSON-array string. */
function toEngagement(rows) {
  const parseName = v => {
    if (Array.isArray(v)) return v.join(', ');
    try { const a = JSON.parse(v); return Array.isArray(a) ? a.join(', ') : String(v); } catch (e) { return String(v || '(no policy)'); }
  };
  return rows.map(r => {
    const created = n(r.created);
    const acked = n(r.acked);
    const forced = n(r.forced);
    const closed = n(r.closed);
    return {
      policy: parseName(r.policyNames || r.facet), created, acked,
      ackPct: ratio(acked, created), mtti: n(r.mtti), closed, forced,
      forcedPct: ratio(forced, closed), avgMins: n(r.avgMins),
      // Untouched = never acknowledged. Ranked by volume so the biggest ignored sources float up.
      untouched: Math.max(created - acked, 0)
    };
  }).sort((a, b) => b.untouched - a.untouched);
}

/** Cleanup lists: conditions that exist but are dead weight. */
function cleanup(inventory, firedIds, policyNames) {
  const fired = new Set(firedIds.map(String));
  const row = c => ({ ...c, policy: policyNames[c.policyId] || `Policy ${c.policyId}` });
  const disabled = inventory.filter(c => !c.enabled).map(row);
  const quiet = inventory.filter(c => c.enabled && !fired.has(String(c.id))).map(row);
  return { disabled, quiet, total: inventory.length };
}

/** Estimated alerts/day removed by tuning, from the baseline stored when the user marked a condition tuned. */
function tuningImpact(reviews, conds) {
  const byId = {};
  conds.forEach(c => { byId[c.id] = c; });
  const rows = Object.keys(reviews || {}).filter(id => reviews[id].status === 'tuned' && reviews[id].baseline).map(id => {
    const base = reviews[id].baseline.perDay;
    const now = byId[id] ? byId[id].perDay : 0;
    return { id, name: reviews[id].name || id, base, now, saved: base - now, at: reviews[id].at };
  });
  const saved = rows.reduce((s, r) => s + Math.max(r.saved, 0), 0);
  return { rows, saved, count: rows.length };
}

/** Settings combinations seen in NrAiIncident -> rows, and which ones first appeared after `at` (an edit since the review). */
function configHistory(rows, at) {
  const list = (rows || []).map(r => {
    const f = Array.isArray(r.facet) ? r.facet : [];
    return { threshold: f[0], operator: f[1], durationSecs: Number(f[2]) || 0, aggSecs: Number(f[3]) || 0, occurrences: f[4], first: n(r.first), last: n(r.last), n: n(r.n) };
  }).sort((a, b) => b.first - a.first);
  const changed = at ? list.filter(c => c.first > at) : [];
  return { list, changed };
}

function toCsv(conds) {
  const q = v => `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
  const head = ['Condition', 'Policy', 'Verdict', 'Tags', 'Incidents', 'Per day', 'Share of volume %', 'Flapping %', 'Force-closed %', 'Signal loss %', 'Muted %', 'Mean mins open', 'Hours open', 'Noise points', 'Condition id'];
  const lines = conds.map(c => [c.name, c.policy, VERDICTS[c.verdict].label, c.tags.join('+'), c.opens, c.perDay.toFixed(2), (c.share * 100).toFixed(1), (c.flapPct * 100).toFixed(0), (c.expiredPct * 100).toFixed(0), (c.losPct * 100).toFixed(0), (c.mutedPct * 100).toFixed(0), c.avgMins.toFixed(1), c.hours.toFixed(1), c.noise, c.id].map(q).join(','));
  return [head.map(q).join(','), ...lines].join('\n');
}

/** Short paste-into-Slack summary of the current state. */
function summaryText(ctx) {
  const { account, windowLabel, health, kp, actions } = ctx;
  const k = id => kp.find(x => x.id === id);
  const arrow = x => (x.delta === null ? '' : ` (${x.delta > 0 ? '+' : ''}${x.delta.toFixed(0)}% vs previous)`);
  const lines = [
    `*Alert quality: ${account}, ${windowLabel.toLowerCase()}*`,
    `Health ${health.score}/100 (grade ${health.grade}). Biggest drag: ${health.worst.label.toLowerCase()}.`,
    `• ${Math.round(k('count').now).toLocaleString('en-GB')} alert events${arrow(k('count'))}`,
    `• ${k('under5').now.toFixed(0)}% close in under 5 minutes${arrow(k('under5'))}`,
    `• ${k('acked').now.toFixed(0)}% acknowledged${arrow(k('acked'))}`
  ];
  if (actions.length) {
    lines.push('', '*Fix first:*');
    actions.forEach((a, i) => lines.push(`${i + 1}. ${a.cond.name} (${a.cond.policy}): ${VERDICTS[a.cond.verdict].label.toLowerCase()}, ~${a.saved.toLocaleString('en-GB')} noisy alerts, ${(a.savedPct * 100).toFixed(0)}% of volume`));
  }
  return lines.join('\n');
}

// ---- "Why does this need work?" explanations --------------------------------------------------------------
// Returns { action: 'delete' | 'optimise' | 'keep', label, headline, sections: [{ title, text }] }, built from the
// condition's own numbers so the popup argues from evidence, not generalities.
const perDayText = c => (c.perDay >= 10 ? Math.round(c.perDay) : c.perDay.toFixed(1));
const hoursText = h => (h >= 10 ? `${Math.round(h)} hours` : `${h.toFixed(1)} hours`);

function explain(c) {
  const sec = [];
  const evidence = [];
  const why = [];
  if (c.tags.includes('chatty')) {
    evidence.push(`It opens about ${perDayText(c)} times a day and has ${c.chattyHours} hours in this window with 3 or more alerts an hour. That is the pattern New Relic itself calls noisy.`);
    why.push('Bursts of repeat alerts teach people to dismiss the whole condition, so the one alert that matters gets the same shrug as the other 40.');
  }
  if (c.tags.includes('flapping')) {
    evidence.push(`${pct(c.flapPct)} of its closed incidents (${c.short} of ${c.closes}) were over in under 5 minutes. The problem fixed itself before anyone could have acted.`);
    why.push('An alert that clears before a person can open it is interruption without value. It also inflates alert counts and hides real, longer problems.');
  }
  if (c.tags.includes('stuck')) {
    evidence.push(`${pct(c.expiredPct)} of its incidents (${c.expired} of ${c.closes}) never recovered and were force-closed${c.cfg.limitSecs ? ` after the ${Math.round(c.cfg.limitSecs / 3600)} hour limit` : ' by the time limit'}.`);
    why.push('Either the threshold sits inside normal behaviour so it can never clear, or a real problem is being ignored. In both cases the alert says nothing useful, and it distorts every duration figure.');
  }
  if (c.tags.includes('signal')) {
    evidence.push(`${pct(c.losPct)} of its incidents (${c.los} of ${c.closes}) ended because the data stopped arriving, not because anything recovered.`);
    why.push('It is watching something that comes and goes, or something that no longer exists. Each disappearance leaves an alert behind that nobody can resolve.');
  }
  if (c.tags.includes('muted')) {
    evidence.push(`${pct(c.mutedPct)} of its incidents (${c.muted} of ${c.opens}) were muted by a muting rule.`);
    why.push('Muting most of a condition is a disabled condition in disguise, and it hides the decision. If nobody wants these alerts, say so and remove them.');
  }

  const share = typeof c.share === 'number' ? ` It makes up ${pct(c.share)} of all alerts in the window.` : '';
  const cost = `${c.opens} alerts (${perDayText(c)} a day), about ${c.noise} of them probably wasted, and ${hoursText(c.hours)} of incident time.${share}`;

  const deleteLeaning = (c.closes >= 5 && c.losPct >= 0.6) || (c.opens >= 5 && c.mutedPct >= 0.8);
  let action = 'keep'; let label = 'Leave it'; let headline = 'No quality problems were found in this window.';
  if (c.tags.length) { action = 'optimise'; label = 'Optimise'; headline = `${VERDICTS[c.verdict].label}: ${VERDICTS[c.verdict].why}`; }
  if (deleteLeaning) {
    action = 'delete'; label = 'Consider deleting';
    headline = c.losPct >= 0.6
      ? 'Most of its incidents end because its data vanished. It is probably watching something that is gone.'
      : 'Most of its incidents are muted. People have already decided they do not want it.';
  }

  if (action === 'keep') {
    sec.push({ title: 'Why it is fine', text: `${c.opens} alerts in the window, ${pct(c.flapPct)} closed in under 5 minutes, ${pct(c.expiredPct)} force-closed. Nothing here suggests wasted attention, so leave it alone.` });
    return { action, label, headline, sections: sec };
  }
  sec.push({ title: 'What the data shows', text: evidence.join(' ') });
  sec.push({ title: 'Why that is a problem', text: why.join(' ') });
  sec.push({ title: 'What it costs you', text: cost });
  if (action === 'delete') {
    sec.push({ title: 'Before you delete it', text: 'Check what the condition was meant to protect. If that service or entity has been retired, or another condition already covers it, delete it. If it still matters, fix the scope or the muting rule instead so it fires only when someone should act. Record your decision in the tuning log either way.' });
  } else {
    sec.push({ title: 'What to do', text: recommend(c).join(' ') });
    sec.push({ title: 'How you will know it worked', text: `Its alerts should fall well below ${perDayText(c)} a day without real incidents being missed. Mark it Tuned in the tuning log to save today's rate, then check the Overview after a week.` });
  }
  return { action, label, headline, sections: sec };
}

// Cleanup rows: kind is 'disabled' or 'quiet'.
function explainCleanup(kind, c) {
  const name = c.name || `condition ${c.id}`;
  if (kind === 'disabled') {
    return {
      action: 'delete', label: 'Consider deleting', headline: 'Switched off, but still listed in its policy.',
      sections: [
        { title: 'What the data shows', text: `"${name}" is disabled. It cannot raise alerts, so it adds nothing today.` },
        { title: 'Why that is a problem', text: 'Disabled conditions make a policy look better covered than it is, hide the real set of rules, and get re-enabled by accident. Nobody remembers why they were turned off.' },
        { title: 'What to do', text: 'If nobody plans to turn it back on, delete it. If it was switched off during an incident or a migration, decide now whether it is still needed. If you keep it, put the reason in the condition name or your tuning log.' }
      ]
    };
  }
  return {
    action: 'review', label: 'Review, then maybe delete', headline: 'Enabled, but it has not opened one incident in 90 days.',
    sections: [
      { title: 'What the data shows', text: `"${name}" is enabled and has not fired for 90 days.` },
      { title: 'Two possible reasons', text: 'It may be a healthy guard on something stable, which is fine and worth keeping. Or its query may match nothing any more (entity renamed, service retired, attribute changed), so it can never fire and gives false comfort.' },
      { title: 'How to tell', text: 'Run its NRQL in the query builder over a long window. If it returns data, the condition is working and quiet. If it returns nothing, it is broken or watching something that is gone: fix or delete it.' },
      { title: 'What to do', text: 'Keep the working ones. Delete the ones that return no data, so your policy shows only rules that can actually fire.' }
    ]
  };
}

module.exports = {
  WINDOWS, VERDICTS, SHORT_SECS, LONG_SECS, CHATTY_OPENS, CHATTY_HOURS,
  toCondition, tagsOf, annotateShares, explain, explainCleanup, kpis, healthScore, whatIf, suggestWait, recommend, topActions,
  filterConditions, configHistory, toEngagement, cleanup, tuningImpact, toCsv, summaryText, pct
};
