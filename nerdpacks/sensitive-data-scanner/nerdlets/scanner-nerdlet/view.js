import React from 'react';
import { CATEGORIES, SEVERITIES, detectorById, VALUE_DETECTORS, NAME_RULES } from './lib/patterns';
import { summarise, groupTypes } from './lib/scan';
import { reproduceQuery, sparkline } from './lib/model';

const num = n => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-GB'));
const ccuText = n => (n === null || n === undefined ? '–' : n < 0.001 ? n.toExponential(2) : n.toFixed(3));
const ago = ms => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const pct = (a, b) => (b ? `${a / b >= 0.1 ? Math.round((a / b) * 100) : ((a / b) * 100).toFixed(2)}%` : '–');
const sinceOf = (windows, id) => (windows.find(w => w.id === id) || windows[1]).since;

// Plain-English help shown in the (i) popups. d is a string or a list of paragraphs.
const INFO = {
  window: { t: 'Scan window', d: ['How far back the scan reads. The result is a sample of this period: data that appears rarely may not be in it.', 'Cost grows in proportion to the window, so start with 15 minutes or an hour.'] },
  sources: { t: 'Data sources', d: ['Choose which data gets scanned. "All" covers every event type in the account. Pick "Logs only" for a quick, cheap scan of just your logs.', 'New Relic system tables (NrComputeUsage, Entity and so on) are their own group. They are not your telemetry, but they do hold user emails and API-key IDs.', 'Your choice is remembered for next time.'] },
  cap: { t: 'CCU cap', d: 'The scan stops cleanly once it has used this much compute (CCU). Anything not reached is listed in Coverage as "not scanned". A typical account costs a few thousandths of a CCU.' },
  critical: { t: 'Critical', d: 'Data that is directly usable by an attacker if it leaks: payment card numbers, API keys, access tokens, JWTs and private keys. Fix these first, and rotate any real credentials.' },
  high: { t: 'High', d: 'Strongly identifying or access-granting data: national ID numbers (SSN, NI), bank accounts (IBAN), date of birth, passwords, bearer tokens and credentials in URLs, and health data.' },
  medium: { t: 'Medium', d: 'Personal data that identifies a person on its own or combined with other data: email addresses, phone numbers, names and postal addresses. Usually a GDPR concern.' },
  low: { t: 'Low', d: 'Weaker identifiers: IP addresses, user and customer IDs, precise location. Often fine on purpose, but worth knowing about. Dotted version numbers can look like IPs.' },
  types: { t: 'Event types scanned', d: ['An event type is a New Relic data table: Log, Span, Metric, Transaction, PageView, custom events and so on.', 'Hover the tile to see which have findings. "Events read" is how many events the scan looked at in total, and it counts a type once for each pass over it.'] },
  cost: { t: 'Scan cost', d: 'Compute (CCU) the scan itself used. New Relic charges by events scanned, so this follows the window and the size of your data, not how many patterns were tested. Hover the tile for the heaviest event types.' },
  category: { t: 'Categories', d: ['PCI: payment card data.', 'Credentials & secrets: keys, tokens, passwords.', 'PII: personal data about people.', 'Financial: bank account details.', 'Health: medical information.', 'Network identifiers: IP addresses.'] },
  trend: { t: 'Findings per scan', d: 'Total findings in each saved scan, oldest to newest, so you can see whether things are getting better. Partial (stopped) scans count too, so a dip may only mean the scan was cut short.' },
  findings: { t: 'Findings', d: 'Each row is one attribute of one event type, such as Log.message. Click a row to see why it was flagged, a query to find the events, and masked samples. A finding is a lead to review, not proof of a breach.' },
  severity: { t: 'Severity', d: 'The most serious thing detected on this attribute. If several patterns match, the worst one sets the severity.' },
  cat: { t: 'Category', d: 'The kind of sensitive data, taken from the detector that set the severity.' },
  type: { t: 'Event type', d: 'The New Relic table the attribute belongs to (Log, Span, Metric, Transaction and so on).' },
  attr: { t: 'Attribute', d: 'The field inside that event type. Dots are part of the name, for example http.request.header.authorization.' },
  source: { t: 'Detected by', d: ['Values: the data itself matched a pattern, for example a card-shaped number. Most reliable.', 'Name only: the attribute is called something like "password" or "dob", but no value matched a pattern. It may be empty, hashed, a reference, or a harmless field with an unlucky name.', 'Name + values: both agree. Highest confidence.'] },
  matched: { t: 'Matching events', d: 'How many events had a value matching the pattern that set the severity, out of all events scanned for that event type, with the percentage. Very small percentages are often false positives, such as an ID that looks like a card number.' },
  ignore: { t: 'Ignore', d: 'Hides this finding for everyone using this account, after you have judged it safe. It is saved in NerdStorage and can be restored with "show ignored". It does not change any data.' }
};

const Info = ({ id, align }) => {
  const i = INFO[id];
  const lines = Array.isArray(i.d) ? i.d : [i.d];
  return (
    <span className={`info${align ? ` ${align}` : ''}`} tabIndex={0} role="img" aria-label={`${i.t}: ${lines.join(' ')}`} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      i
      <span className="infopop" role="tooltip"><strong>{i.t}</strong>{lines.map((l, n) => <span className="ip" key={n}>{l}</span>)}</span>
    </span>
  );
};

const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`; };
const elapsedText = (start, now, progress) => {
  if (!start || !now) return '';
  const el = now - start;
  const doneUnits = progress ? progress.done + (progress.fraction || 0) : 0;
  const eta = progress && progress.total && doneUnits > 0.05 && doneUnits < progress.total ? ` About ${mmss((el / doneUnits) * (progress.total - doneUnits))} to go.` : '';
  return `Elapsed ${mmss(el)}.${eta}`;
};

const Sev = ({ s }) => <span className={`sev ${s}`}>{s}</span>;
const Cat = ({ c }) => <span className="cat"><i style={{ background: (CATEGORIES[c] || {}).color }} />{(CATEGORIES[c] || {}).label || c}</span>;

const why = f => [...f.values.map(v => v.label), ...f.names.map(n => n.label)].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 2).join(', ');

function Pop({ title, rows, more, empty }) {
  return (
    <div className="kpipop" role="tooltip">
      <h3>{title}</h3>
      {rows.length ? rows.map((r, i) => (
        <div className="pr" key={i}><span className="mono">{r.name}</span><span className="pd">{r.detail}</span></div>
      )) : <p className="muted small">{empty}</p>}
      {more > 0 ? <div className="muted small">+ {more} more in the table below</div> : null}
    </div>
  );
}

function Kpis({ scan, findings, filters, on }) {
  const sum = summarise(findings);
  const types = scan ? scan.types.length : 0;
  const warned = scan ? scan.types.filter(t => (t.warnings || []).length).length : 0;
  const SUB = { critical: 'card data, keys, tokens', high: 'national IDs, bank, passwords', medium: 'emails, phones, names', low: 'IPs, user IDs' };
  const LIMIT = 8;
  const typeRows = scan ? scan.types.map(t => ({ t, n: findings.filter(f => f.type === t.type).length })) : [];
  const withFindings = typeRows.filter(r => r.n).sort((a, b) => b.n - a.n);
  const costly = scan ? scan.types.slice().sort((a, b) => (b.ccu || 0) - (a.ccu || 0)).filter(t => t.ccu > 0) : [];
  return (
    <div className="kpis">
      {SEVERITIES.map(s => {
        const list = findings.filter(f => f.severity === s);
        const on_ = filters.severities.has(s);
        return (
          <div className={`kpi sevkpi ${s}${on_ ? ' picked' : ''}`} key={s} tabIndex={0} role="button" aria-pressed={on_}
            onClick={() => on.toggle('severities', s)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.toggle('severities', s); } }}>
            <div className="label">{s}<Info id={s} /></div>
            <p className="value">{num(sum.bySeverity[s])}</p>
            <div className="sub">{on_ ? 'filtering the table · click to clear' : SUB[s]}</div>
            <Pop title={`${s} findings · click to filter`} empty={scan ? `No ${s} findings.` : 'Run a scan first.'} more={list.length - LIMIT}
              rows={list.slice(0, LIMIT).map(f => ({ name: `${f.type}.${f.attr}`, detail: `${why(f)}${f.source !== 'name' ? ` · ${num(f.matched)} events` : ''}` }))} />
          </div>
        );
      })}
      <div className="kpi tip" tabIndex={0}>
        <div className="label">Event types scanned<Info id="types" /></div>
        <p className="value">{num(types)}</p>
        <div className="sub">{scan ? `${warned ? `${warned} with errors · ` : ''}${num(scan.scanned)} events read` : 'not scanned yet'}</div>
        <Pop title="Event types with findings" empty={scan ? 'No event type has findings.' : 'Run a scan first.'} more={withFindings.length - LIMIT}
          rows={withFindings.slice(0, LIMIT).map(r => ({ name: r.t.type, detail: `${r.n} finding${r.n === 1 ? '' : 's'} · ${num(r.t.total)} events` }))} />
      </div>
      <div className="kpi tip" tabIndex={0}>
        <div className="label">Scan cost<Info id="cost" /></div>
        <p className="value">{scan ? ccuText(scan.ccu) : '–'}</p>
        <div className="sub">CCU{scan && scan.since ? ` · ${scan.since.replace(' ago', '')}` : ''}</div>
        <Pop title="Most expensive event types" empty="No cost recorded." more={costly.length - 5}
          rows={costly.slice(0, 5).map(t => ({ name: t.type, detail: `${ccuText(t.ccu)} CCU · ${num(t.scanned)} events` }))} />
      </div>
    </div>
  );
}

function Breakdown({ findings, history }) {
  const sum = summarise(findings);
  const rows = Object.keys(CATEGORIES).map(c => ({ c, n: sum.byCategory[c] || 0 })).filter(r => r.n);
  const max = Math.max(1, ...rows.map(r => r.n));
  const series = history.map(h => h.total);
  return (
    <div className="top">
      <div className="card">
        <h2>By category<Info id="category" /></h2>
        {rows.length ? rows.map(r => (
          <div className="catrow" key={r.c}>
            <span className="n"><Cat c={r.c} /></span>
            <div className="bar"><span style={{ width: `${(r.n / max) * 100}%`, background: CATEGORIES[r.c].color }} /></div>
            <span className="v">{r.n}</span>
          </div>
        )) : <p className="muted pad">No findings.</p>}
      </div>
      <div className="card">
        <h2>Findings per scan <span className="hint">last {history.length || 0}</span><Info id="trend" align="right" /></h2>
        {series.length > 1 ? (
          <svg className="spark" viewBox="0 0 160 34" preserveAspectRatio="none" role="img" aria-label={`Findings per scan: ${series.join(', ')}`}>
            <path d={sparkline(series)} fill="none" stroke="#0b6ef3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : <p className="muted pad">Run at least two scans to see a trend.</p>}
        {history.length ? <div className="muted small">Latest {history[history.length - 1].total} · {ago(history[history.length - 1].at)}{history[history.length - 1].partial ? ' (partial scan)' : ''}</div> : null}
      </div>
    </div>
  );
}

function Samples({ state, note }) {
  if (!state) return null;
  if (state.loading) return <div className="muted small">Loading samples…</div>;
  if (state.error) return <div className="errText small">{state.error}</div>;
  if (!state.rows.length) return <div className="muted small">No events matched in this window any more, and none were captured during the scan.</div>;
  return (
    <div className="samples">
      {note ? <div className="muted small">{note}</div> : null}
      {state.luhnValid !== undefined && state.rows.some(r => r.luhn !== null) ? (
        <div className="small">{state.luhnValid} of {state.of || state.rows.length} sampled values pass the Luhn check{state.luhnValid ? ': likely real card numbers.' : ': probably order or tracking IDs.'}</div>
      ) : null}
      <ul>{state.rows.map((r, i) => <li key={i}><code>{r.text}</code>{r.luhn ? <span className="tag over">Luhn valid</span> : null}</li>)}</ul>
    </div>
  );
}

function Detail({ f, samples, since, on, scan }) {
  const when = scan && scan.at ? ago(scan.at) : 'earlier';
  return (
    <div className="detail">
      <div className="detailhead"><span className="muted small">{f.type}.{f.attr}</span><button type="button" className="btn small" onClick={() => on.open(f)}>Close ✕</button></div>
      {f.names.length ? (
        <React.Fragment>
          <h3>Flagged by attribute name</h3>
          <ul className="plain">{f.names.map(n => <li key={n.id}><Sev s={n.severity} /> {n.label} <span className="muted">· the name suggests this holds {(CATEGORIES[n.category] || {}).label}</span></li>)}</ul>
          <button type="button" className="btn small" onClick={() => on.samples(f, null)}>Show value shapes</button>
          <Samples state={samples[`${f.id}|name`]} />
          <p className="muted small">Shapes replace letters with a/A and digits with 9, so you can judge the data without seeing it.</p>
        </React.Fragment>
      ) : null}
      {f.values.length ? <h3>Matched in the values</h3> : null}
      {f.values.map(v => (
        <div className="qrow" key={v.id}>
          <div className="qmeta"><Sev s={v.severity} /> <strong>{v.label}</strong> · {num(v.count)} of {num(f.total)} events ({pct(v.count, f.total)}){v.note ? <span className="muted"> · {v.note}</span> : null}</div>
          <code>{reproduceQuery(f, v.id, since)}</code>
          {(() => {
            const fresh = samples[`${f.id}|${v.id}`];
            const stored = v.samples && v.samples.length ? { rows: v.samples, luhnValid: v.luhnValid, of: v.sampleOf } : null;
            const live = fresh && fresh.rows && fresh.rows.length ? fresh : null;
            const shown = fresh && (fresh.loading || fresh.error) ? fresh : live || stored || fresh;
            const note = live ? 'Fresh from the data now.' : stored ? `Captured during the scan (${when}).${fresh && fresh.rows ? ' Those events are older than the window now.' : ''}` : null;
            return (
              <React.Fragment>
                <button type="button" className="btn small" onClick={() => on.samples(f, v.id)}>{stored ? 'Refresh samples' : 'Show masked samples'}</button>
                <Samples state={shown} note={note} />
              </React.Fragment>
            );
          })()}
        </div>
      ))}
      <p className="muted small">Samples are masked before they are shown. The scan keeps up to 5 masked samples per finding in this account's NerdStorage so they are still here after the data ages out. Masked text can still include surrounding words, so treat this view as sensitive.</p>
    </div>
  );
}

const scopeLabel = (scope, available) => {
  if (!scope) return 'All';
  if (scope.length === 1) return scope[0];
  const g = groupTypes(available || []).find(x => x.types.length === scope.length && x.types.every(t => scope.includes(t)));
  return g ? g.label : `${scope.length} selected`;
};

function Sources({ available, scope, search, on }) {
  if (!available) return <div className="card"><p className="muted pad">Listing data sources…</p></div>;
  if (!available.length) return <div className="card"><p className="muted pad">No event types have data in this window.</p></div>;
  const sel = scope ? new Set(scope) : null;
  const isOn = t => !sel || sel.has(t);
  const q = search.trim().toLowerCase();
  const groups = groupTypes(available);
  const idsOf = id => (groups.find(g => g.id === id) || { types: [] }).types;
  const chosen = available.filter(isOn).length;
  const preset = (label, types) => <button type="button" className="chip" aria-pressed={!!types && chosen === types.length && types.every(isOn)} disabled={!types || !types.length} onClick={() => on.scope(types)}>{label}</button>;
  return (
    <div className="card sources">
      <div className="toolbar">
        <h2>Data sources <span className="hint">{chosen} of {available.length} event types selected</span></h2>
        <div className="chips" role="group" aria-label="Presets">
          <button type="button" className="chip" aria-pressed={!scope} onClick={() => on.scope(null)}>Everything</button>
          {preset('Logs only', idsOf('logs'))}
          {preset('Traces only', idsOf('traces'))}
          {preset('Metrics only', idsOf('metrics'))}
          <button type="button" className="chip" aria-pressed={chosen === 0} onClick={() => on.scope([])}>None</button>
        </div>
        <span className="spacer" />
        <input type="search" placeholder="Find an event type" value={search} onChange={e => on.sourceSearch(e.target.value)} />
        <button type="button" className="btn small" onClick={on.sources}>Done</button>
      </div>
      <div className="srcgroups">
        {groups.map(g => {
          const types = g.types.filter(t => !q || t.toLowerCase().includes(q) || g.label.toLowerCase().includes(q));
          if (!types.length) return null;
          const allOn = g.types.every(isOn);
          const some = g.types.some(isOn);
          return (
            <div className="srcgroup" key={g.id}>
              <label className="check grouphead"><input type="checkbox" checked={allOn} ref={el => { if (el) el.indeterminate = some && !allOn; }} onChange={e => on.toggleMany(g.types, e.target.checked)} /> <strong>{g.label}</strong> <span className="muted small">{g.types.length}</span></label>
              <div className="srctypes">{types.map(t => <label className="check" key={t}><input type="checkbox" checked={isOn(t)} onChange={() => on.toggleType(t)} /> <span className="mono">{t}</span></label>)}</div>
            </div>
          );
        })}
      </div>
      {chosen === 0 ? <p className="warnText small">Nothing is selected, so Scan is disabled.</p> : <p className="muted small">The list shows event types with data in the selected window. A scan reads only the ticked ones.</p>}
    </div>
  );
}

function Findings({ visible, findings, scan, ignored, filters, open, samples, windows, on }) {
  const since = sinceOf(windows, scan && scan.windowId);
  const catKeys = Object.keys(CATEGORIES).filter(c => findings.some(f => f.category === c));
  const ignoredCount = findings.filter(f => ignored[f.id]).length;
  return (
    <div className="card">
      <div className="toolbar">
        <h2>Findings <span className="hint">{visible.length} of {findings.length}</span><Info id="findings" /></h2>
        <input type="search" placeholder="Search event type, attribute, detector" value={filters.search} onChange={e => on.filters({ search: e.target.value })} />
        <div className="chips" role="group" aria-label="Severity">
          {SEVERITIES.map(s => <button type="button" key={s} className={`chip ${s}`} aria-pressed={filters.severities.has(s)} onClick={() => on.toggle('severities', s)}>{s}</button>)}
        </div>
        <select value={filters.source} onChange={e => on.filters({ source: e.target.value })} aria-label="Detected by">
          <option value="all">Any detection</option><option value="value">Matched in values</option><option value="name">Attribute name only</option><option value="both">Name and values</option>
        </select>
        <span className="spacer" />
        {ignoredCount ? <label className="check"><input type="checkbox" checked={filters.showIgnored} onChange={e => on.filters({ showIgnored: e.target.checked })} /> show {ignoredCount} ignored</label> : null}
        <button type="button" className="btn small" disabled={!findings.length} onClick={on.csv}>Export CSV</button>
      </div>
      {catKeys.length > 1 ? (
        <div className="chips cats" role="group" aria-label="Category">
          {catKeys.map(c => <button type="button" key={c} className="chip" aria-pressed={filters.categories.has(c)} onClick={() => on.toggle('categories', c)}><Cat c={c} /></button>)}
        </div>
      ) : null}
      {!visible.length ? <p className="muted pad">{findings.length ? 'Nothing matches these filters.' : scan ? 'Nothing sensitive found in the scanned data.' : 'Run a scan to see findings.'}</p> : (
        <table>
          <thead><tr><th>Severity<Info id="severity" /></th><th>Category<Info id="cat" /></th><th>Event type<Info id="type" /></th><th>Attribute<Info id="attr" /></th><th>Detected by<Info id="source" /></th><th className="num">Matching events<Info id="matched" align="right" /></th><th className="num"><Info id="ignore" align="right" /></th></tr></thead>
          <tbody>
            {visible.map(f => [
              <tr key={f.id} tabIndex={0} aria-expanded={open === f.id} onKeyDown={e => { if (e.key === 'Enter') on.open(f); }} className={`frow${open === f.id ? ' open' : ''}${ignored[f.id] ? ' ignored' : ''}`} onClick={() => on.open(f)}>
                <td><span className="caret" aria-hidden="true">{open === f.id ? '▾' : '▸'}</span> <Sev s={f.severity} /></td>
                <td><Cat c={f.category} /></td>
                <td className="mono">{f.type}</td>
                <td className="mono">{f.attr}</td>
                <td>{f.source === 'both' ? 'name + values' : f.source === 'value' ? 'values' : 'name only'}</td>
                <td className="num">{f.source === 'name' ? <span className="muted">{f.attrType === 'string' ? 'no values matched' : 'number: name only'}</span> : <React.Fragment>{num(f.matched)} <span className="muted">of {num(f.total)} · {pct(f.matched, f.total)}</span></React.Fragment>}</td>
                <td className="num" onClick={e => e.stopPropagation()}><button type="button" className="btn small" onClick={() => on.ignore(f)}>{ignored[f.id] ? 'Restore' : 'Ignore'}</button></td>
              </tr>,
              open === f.id ? <tr key={`${f.id}-d`} className="detailrow"><td colSpan={7}><Detail f={f} samples={samples} since={since} on={on} scan={scan} /></td></tr> : null
            ])}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Coverage({ scan }) {
  if (!scan) return <div className="card"><p className="muted pad">Run a scan to see what was covered.</p></div>;
  const rows = scan.types.slice().sort((a, b) => b.total - a.total);
  return (
    <div className="card">
      <h2>Coverage <span className="hint">{rows.length} event types{scan.skipped && scan.skipped.length ? ` · ${scan.skipped.length} not scanned` : ''}</span></h2>
      <table>
        <thead><tr><th>Event type</th><th className="num">Events in window</th><th className="num">Attributes</th><th className="num">Scan CCU</th><th>Notes</th></tr></thead>
        <tbody>
          {rows.map(t => (
            <tr key={t.type}>
              <td className="mono">{t.type}</td><td className="num">{num(t.total)}</td><td className="num">{num(t.attrs)}</td><td className="num">{ccuText(t.ccu)}</td>
              <td className="small">
                {t.attrs === 0 ? <span className="muted">no data in window</span> : null}
                {t.sampled ? <span className="warnText">{num(t.sampled.events)} events in the window, so only the most recent {Math.round(t.sampled.secs / 60)} min of {Math.round(t.sampled.ofSecs / 60)} min was scanned. </span> : null}
                {t.skippedIds ? <span className="muted">{t.skippedIds} ID attributes (span.id, entity.guid…) not value-scanned. </span> : null}
                {t.truncated ? <span className="warnText">only the first 200 string attributes were value-scanned</span> : null}
                {(t.warnings || []).length ? <span className="errText">{t.warnings.length} queries failed{t.warnings[0] ? `: ${t.warnings[0]}` : ''}</span> : null}
              </td>
            </tr>
          ))}
          {(scan.skipped || []).map(t => <tr key={t} className="skipped"><td className="mono">{t}</td><td colSpan={4} className="warnText small">not scanned (stopped early)</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Help() {
  return (
    <div className="card helppage">
      <h2>How the scan works</h2>
      <p>For every event type in the account (logs, spans, metrics, transactions, custom events and New Relic system tables), the scanner makes two kinds of check. Nothing is written to your telemetry; the app only reads. It saves counts, and up to 5 masked samples per finding, to this account's NerdStorage.</p>
      <ol>
        <li><strong>Attribute names.</strong> Names such as <code>email</code>, <code>card_number</code>, <code>password</code> or <code>dob</code> are flagged without reading any values.</li>
        <li><strong>Attribute values.</strong> Every string attribute is tested with NRQL <code>RLIKE</code> patterns for the formats below. Each hit is a count of events, never the value.</li>
      </ol>
      <h3>What the value patterns look for</h3>
      <table className="helptable wide">
        <thead><tr><th>Detector</th><th>Category</th><th>Severity</th></tr></thead>
        <tbody>{VALUE_DETECTORS.map(d => <tr key={d.id}><td>{d.label}{d.note ? <div className="muted small">{d.note}</div> : null}</td><td><Cat c={d.category} /></td><td><Sev s={d.severity} /></td></tr>)}</tbody>
      </table>
      <h3>Attribute-name rules</h3>
      <p className="small">{NAME_RULES.map(r => r.label).join(' · ')}.</p>
      <h3>Cost</h3>
      <p>NRQL cost follows the events <em>scanned</em>, so testing many patterns in one query costs the same as one. A scan reads each event type about once per ten attributes. Use a shorter window and the CCU cap to bound it; the scan stops cleanly at the cap and tells you what it skipped. Measured on a small account, 17 event types and 1.4 million events cost about 0.001 CCU.</p>
      <h3>Limits</h3>
      <ul>
        <li>Pattern matching finds <em>formats</em>, so expect false positives (a 16-digit order ID, a dotted version number read as an IP) and misses (free-text names and addresses have no pattern). Treat results as leads to review. Use Ignore to suppress ones you have judged safe.</li>
        <li>Card numbers cannot be Luhn-checked in NRQL; the masked sample view checks the sampled values for you.</li>
        <li>A window is a sample. Data that appears rarely may not be in it; a longer window costs proportionally more.</li>
        <li>Only the first 200 string attributes of an event type are value-scanned. Wide types are marked in Coverage.</li>
        <li>Not covered yet: entity tags and metadata beyond the <code>Entity</code> event, dashboards, alert conditions, saved NRQL and NerdStorage.</li>
      </ul>
    </div>
  );
}

export default function View(p) {
  const { now, scanStart, accounts, accountId, windows, windowId, scope, available, sourcesOpen, sourceSearch, ccuCap, tab, scan, findings, history, scanning, progress, notice, error, fromSaved, on } = p;
  if (error) return <div className="sds"><div className="err">{error}</div></div>;
  return (
    <div className="sds">
      <div className="topbar">
        <div className="brand">
          <h1>Sensitive Data Scanner <small>PII · PCI · credentials</small></h1>
          <div className="tabs" role="tablist">
            {[['findings', 'Findings'], ['coverage', 'Coverage'], ['help', 'How it works']].map(([id, label]) => (
              <button type="button" key={id} role="tab" aria-selected={tab === id} onClick={() => on.tab(id)}>{label}</button>
            ))}
          </div>
        </div>
        <div className="controls">
          <select value={accountId || ''} onChange={e => on.account(Number(e.target.value))} disabled={scanning} aria-label="Account">
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
          </select>
          <select value={windowId} onChange={e => on.window(e.target.value)} disabled={scanning} aria-label="Scan window">
            {windows.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
          <Info id="window" />
          <button type="button" className={`btn${sourcesOpen ? ' on' : ''}`} disabled={scanning} aria-expanded={sourcesOpen} onClick={on.sources}>Data sources: <strong>{scopeLabel(scope, available)}</strong> ▾</button>
          <Info id="sources" />
          <label className="check" title="The scan stops cleanly once it has used this much">cap <input type="number" min="0.001" step="0.5" value={ccuCap} disabled={scanning} onChange={e => on.setting({ ccuCap: Number(e.target.value) })} /> CCU<Info id="cap" align="right" /></label>
          {scanning ? <button type="button" className="btn" onClick={on.stop}>Stop</button> : <button type="button" className="btn primary" disabled={!accountId || (scope && !scope.length)} onClick={on.scan}>{scan ? 'Scan again' : 'Scan'}</button>}
        </div>
      </div>

      {notice ? <div className={`notice ${notice.tone}`}><span>{notice.text}</span><button type="button" className="btn small" onClick={on.dismiss}>Dismiss</button></div> : null}

      {sourcesOpen && !scanning ? <Sources available={available} scope={scope} search={sourceSearch} on={on} /> : null}

      {scanning ? (
        <div className="card">
          <div className="scanline"><strong>Scanning</strong> {progress ? `${progress.done} of ${progress.total} event types` : 'listing event types…'}
            {progress ? <span className="muted"> · {ccuText(progress.ccu)} CCU · {num(progress.scanned)} events read</span> : null}</div>
          <div className="progress"><span style={{ width: `${progress && progress.total ? Math.max(2, ((progress.done + (progress.fraction || 0)) / progress.total) * 100) : 3}%` }} /></div>
          {progress && progress.current.length ? <div className="muted small">Working on: {progress.current.join(' · ')}</div> : null}
          <div className="muted small">{elapsedText(scanStart, now, progress)} Wide tables such as Log can take a few minutes. Stop returns what has been found so far.</div>
        </div>
      ) : null}

      {tab === 'help' ? <Help /> : tab === 'coverage' ? <Coverage scan={scan} /> : (
        <React.Fragment>
          {scan && fromSaved ? <p className="scopenote">Showing the saved scan from {ago(scan.at)} ({(windows.find(w => w.id === scan.windowId) || {}).label || scan.since}){scan.scope ? `, scope: ${scan.scope.length <= 3 ? scan.scope.join(', ') : `${scan.scope.length} selected event types`}` : ', all event types'}. Scan again to refresh; opening this page costs nothing.</p> : null}
          {!scan && !scanning ? <div className="card intro"><h2>Find sensitive data in your telemetry</h2><p>Pick an account and a window, then Scan. The app checks every event type for attribute names and values that look like card numbers, national IDs, emails, phone numbers, keys and passwords. It only reads, and it never shows or stores a raw value.</p></div> : null}
          <Kpis scan={scan} findings={findings} filters={p.filters} on={on} />
          <Breakdown findings={findings} history={history} />
          <Findings {...p} />
        </React.Fragment>
      )}
    </div>
  );
}
