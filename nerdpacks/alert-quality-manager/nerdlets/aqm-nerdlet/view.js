import React from 'react';
import Guide from './guide';
import { VERDICTS, explain, explainCleanup, whatIf, suggestWait, recommend, topActions, filterConditions, tuningImpact } from './lib/model';

const num = v => (v === null || v === undefined || !isFinite(v) ? '–' : Math.round(v).toLocaleString('en-GB'));
const dp = (v, d) => (v === null || v === undefined || !isFinite(v) ? '–' : Number(v).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }));
const p0 = r => `${Math.round((r || 0) * 100)}%`;
const span = mins => {
  if (!isFinite(mins) || mins <= 0) return '–';
  if (mins < 1) return '<1 min';
  if (mins < 90) return `${Math.round(mins)} min`;
  if (mins < 2880) return `${dp(mins / 60, 1)} h`;
  return `${dp(mins / 1440, 1)} d`;
};
const ago = ms => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

const CAUSES = { EVALUATOR: 'Recovered normally', EXPIRED: 'Force-closed by time limit', LOSS_OF_SIGNAL: 'Data stopped arriving', POLICY_DELETED: 'Policy deleted', CONDITION_MODIFIED: 'Condition edited', closeTtl: 'Issue timed out' };
const STATUSES = [
  { id: 'investigating', label: 'Investigating' },
  { id: 'tuned', label: 'Tuned' },
  { id: 'accepted', label: 'Accepted as is' }
];

// Plain-English help for the (i) popups.
const INFO = {
  health: { t: 'Health score', d: ['A 0 to 100 score for how useful your alerting is, built from five parts you can see on the right. It is a guide for where to look, not a target to chase.', 'Flapping 25, force-closed 20, engagement 20, chatty conditions 20, long-running 15. Each part has its own cut-off, shown beside it.'] },
  count: { t: 'Alert events', d: 'How many times a condition opened an incident. Treat it like a task queue: each one should cause someone to do something. Compared with the previous period of the same length.' },
  minutes: { t: 'Accumulated minutes', d: 'Total time incidents were open. Goes down when alerts are fixed, or when they are closed by hand, so avoid closing alerts manually.' },
  mttc: { t: 'Mean time to close', d: 'Average time an incident stayed open. Force-closed incidents (time limit) pull this up and hide real recovery time.' },
  under5: { t: 'Closed in under 5 minutes', d: 'The share of incidents that closed within 5 minutes. High means flapping: the condition keeps opening and closing, which hides the real cause and trains people to ignore it.' },
  acked: { t: 'Acknowledged', d: ['The share of issues someone acknowledged. An alert nobody engages with is probably noise.', 'It only counts if your tool sends the acknowledge back to New Relic when work starts. If this is 0% everywhere, check that integration first.'] },
  mtti: { t: 'Mean time to investigate', d: 'Average time from an issue activating to someone acknowledging it. Only measured for acknowledged issues.' },
  noise: { t: 'Noise points', d: ['An estimate of the alerts from this condition that were probably wasted: its incidents, weighted up for flapping, force-closing, chatty bursts and muting, with a floor of 5%.', 'Use it to rank, not to count. It is the order to fix things in.'] },
  verdict: { t: 'Verdicts', d: ['Chatty: opens 3+ times an hour for 3+ hours a day on average (New Relic\'s own noisy definition).', 'Flapping: half or more close within 5 minutes.', 'Never recovers: half or more are force-closed by the time limit.', 'Signal loss: a third or more close because data stopped.', 'Muted: half or more are muted.', 'A condition can have several; the worst one is shown first.'] },
  share: { t: 'Share of volume', d: 'This condition\'s incidents as a share of all incidents in the window. The bar shows who is generating the volume.' },
  whatif: { t: 'What if it waited longer?', d: ['If the condition had to be breaching for a bit longer before opening, any incident that was shorter than that would never have opened. This counts those, using the closed incidents in this window.', 'The cost is the same delay on detecting a real problem, so pick the smallest wait that removes most of the noise.'] },
  engagement: { t: 'Engagement', d: 'Per policy: how many issues were created, how many someone acknowledged, and how many were never touched. A policy with plenty of issues and no acknowledgements is the first place to ask whether anyone needs those alerts.' },
  quiet: { t: 'Never fired', d: 'Enabled conditions with no incident for 90 days. Some are healthy guards on stable systems and should stay. Others watch things that no longer exist. Check what each one protects before deleting it.' },
  configs: { t: 'Settings history', d: 'Each combination of threshold and duration this condition has fired with in the last 60 days, from its incidents. Critical and warning thresholds show as separate rows. A new row after your review means someone edited it.' },
  p_flap: { t: 'Flapping (25 points)', d: 'Share of incidents that closed within 5 minutes. Full marks at 0%, nothing at 40% or more. Quick open-and-close cycles are the classic sign of a threshold or duration that is too twitchy.' },
  p_expired: { t: 'Force-closed (20 points)', d: 'Share of incidents closed by the time limit instead of recovering (or by lost signal). Full marks at 0%, nothing at 40% or more. These never really ended, so they distort every duration figure.' },
  p_ack: { t: 'Engagement (20 points)', d: 'Share of issues someone acknowledged. Full marks at 40% or more. Zero usually means acknowledgements never reach New Relic, not that nobody cares.' },
  p_chatty: { t: 'Chatty conditions (20 points)', d: 'Share of the conditions that fired which are chatty (3+ alerts an hour for 3+ hours a day, on average). Full marks at none, nothing at 30% or more.' },
  p_long: { t: 'Long-running (15 points)', d: 'Share of incidents open for more than a day. Full marks at 0%, nothing at 20% or more. Very long incidents are usually forgotten or stuck.' },
  trend: { t: 'Alert events over time', d: 'Incidents opened per bucket (hourly for 24 hours, daily otherwise). The darker part of each bar closed within 5 minutes. Hover a bar for exact numbers. Look for spikes after a change, or a steady baseline that never drops.' },
  fixfirst: { t: 'Fix these first', d: ['The conditions where a change would remove the most wasted alerts, ranked by noise points.', 'The percentage is an estimate of your total alert volume that would go away if these were fixed. Click one for exactly what to change.'] },
  tuning: { t: 'Tuning impact', d: 'Conditions you marked Tuned, compared with the alert rate recorded when you marked them. It shows whether your changes actually worked.' },
  c_opens: { t: 'Alerts', d: 'Incidents this condition opened in the window, with the average per day underneath.' },
  c_flap: { t: 'Flapping', d: 'Share of its incidents that closed within 5 minutes. 50% or more (with at least 5 closes) is flagged as flapping.' },
  c_expired: { t: 'Force-closed', d: 'Share of its incidents that ended because of the time limit (or lost signal) and not because the problem cleared. 50% or more is flagged as never recovers.' },
  c_mean: { t: 'Mean open', d: 'Average time its incidents stayed open. Long averages with a high force-closed share mostly reflect the time limit, not real problems.' },
  c_hours: { t: 'Hours open', d: 'Total time all of this condition\'s incidents were open, added up. A rough measure of how much attention it demanded.' },
  c_status: { t: 'Status', d: 'Your decision from the tuning log: Investigating, Tuned or Accepted as is. A dash means you haven\'t reviewed it.' },
  f_chips: { t: 'Filters', d: 'Narrow the list by verdict. "All problems" shows every condition with at least one quality problem; "Everything" includes healthy ones too.' },
  f_hide: { t: 'Hide accepted', d: 'Hides conditions you marked "Accepted as is", so the list only shows what still needs a decision.' },
  e_issues: { t: 'Issues', d: 'Issues created for the policy. An issue groups related incidents, so this is closer to what people get notified about.' },
  e_acked: { t: 'Acknowledged', d: 'Issues where someone acknowledged in New Relic, or through an integration that sends the acknowledge back.' },
  e_rate: { t: 'Ack rate', d: 'Acknowledged issues divided by issues created. Red when a policy had 20+ issues and none were acknowledged.' },
  e_mtta: { t: 'Mean time to ack', d: 'Average time from an issue activating to its first acknowledgement. Only counts issues that were acknowledged.' },
  e_forced: { t: 'Force-closed', d: 'Share of closed issues that were closed by the time limit instead of recovering. Red at 50% or more.' },
  e_mean: { t: 'Mean open', d: 'Average time issues for this policy stayed open.' },
  e_untouched: { t: 'Never touched', d: 'Issues nobody acknowledged. The best guide to which policies people ignore, and the sort order for this table.' },
  disabled: { t: 'Disabled conditions', d: 'Conditions that are switched off. They still clutter the policy and make it look like something is watching when nothing is.' },
  d_todo: { t: 'What to do', d: 'Suggestions built from this condition\'s real settings and history. They are starting points: check what the condition protects before changing it.' },
  d_alerts: { t: 'Alerts', d: 'Incidents opened in the window, the daily rate, and this condition\'s share of all incidents.' },
  d_flap: { t: 'Close in under 5 min', d: 'Closed incidents that were open less than 5 minutes, out of all closed incidents. High means it keeps tripping and recovering.' },
  d_forced: { t: 'Force-closed', d: 'Incidents ended by the time limit, and the limit configured on the condition if known. A high share means the problem never recovered on its own.' },
  d_mean: { t: 'Mean open', d: 'Average time an incident stayed open, and the total across all of them.' },
  d_entities: { t: 'Entities', d: 'How many distinct entities (hosts, services, monitors) this condition fired for, and how many of those reached critical.' },
  d_fires: { t: 'Fires when', d: 'The threshold, duration and occurrence rule from the condition\'s most recent incident. "At least once" fires on a single bad point, "all" needs the whole duration.' },
  d_trend: { t: 'Alert events over time', d: 'This condition\'s incidents per bucket. A sudden jump often lines up with a settings or deploy change.' },
  d_where: { t: 'Where it fires', d: 'The entities that opened the most incidents. If one entity dominates, fix or exclude it rather than loosening the whole condition.' },
  d_causes: { t: 'How it closes', d: 'Why its incidents ended. Recovered (evaluator) is healthy. Force-closed, lost signal and condition-changed deserve a look.' },
  d_query: { t: 'Condition query', d: 'The NRQL the condition evaluates, taken from its latest incident. Check the filters and the aggregation window.' },
  d_status: { t: 'Status choices', d: ['Investigating: you are looking at it.', 'Tuned: you changed it. Stores today\'s rate as a baseline.', 'Accepted as is: noisy by design. Hidden from the worklist by default.'] },
  review: { t: 'Tuning log', d: 'Mark what you decided and why. "Tuned" stores today\'s alert rate so the next review can show how much it dropped. "Accepted" hides it from the worklist by default.' }
};

// The popup is position: fixed and placed on hover, so table wrappers and the drawer cannot clip it.
const placePop = (e) => {
  const el = e.currentTarget;
  const pop = el.querySelector('.infopop');
  if (!pop) return;
  const r = el.getBoundingClientRect();
  const w = Math.min(300, window.innerWidth - 16);
  let left = el.classList.contains('right') ? r.right - w + 6 : r.left - 6;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  pop.style.width = `${w}px`;
  pop.style.left = `${left}px`;
  const below = r.bottom + 6;
  pop.style.top = `${below}px`;
  const h = pop.offsetHeight;
  if (below + h > window.innerHeight - 8 && r.top - 6 - h > 8) pop.style.top = `${r.top - 6 - h}px`;
};

const Info = ({ id, align }) => {
  const i = INFO[id];
  if (!i) return null;
  const lines = Array.isArray(i.d) ? i.d : [i.d];
  return (
    <span className={`ihelp${align ? ` ${align}` : ''}`} tabIndex={0} role="img" aria-label={`${i.t}: ${lines.join(' ')}`} onMouseEnter={placePop} onFocus={placePop} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      i
      <span className="infopop" role="tooltip"><strong>{i.t}</strong>{lines.map((l, n) => <span className="ip" key={n}>{l}</span>)}</span>
    </span>
  );
};

const Chip = ({ tone, children, title }) => <span className={`vchip ${tone}`} title={title}>{children}</span>;
const Verdicts = ({ c }) => (c.tags.length
  ? <span className="vchips">{c.tags.map(t => <Chip key={t} tone={VERDICTS[t].tone} title={VERDICTS[t].why}>{VERDICTS[t].label}</Chip>)}</span>
  : <Chip tone="good" title={VERDICTS.healthy.why}>Healthy</Chip>);

// Click-to-open "why does this need work" popup. Fixed position so tables and the drawer cannot clip it.
class Why extends React.Component {
  state = { open: false, top: 0, left: 0, w: 420 };

  componentWillUnmount() { this.close(); }

  onDoc = (e) => { if (this.pop && this.pop.contains(e.target)) return; this.close(); };

  onKey = (e) => { if (e.key === 'Escape') this.close(); };

  close = () => {
    document.removeEventListener('mousedown', this.onDoc);
    document.removeEventListener('keydown', this.onKey);
    if (this.state.open) this.setState({ open: false });
  };

  toggle = (e) => {
    e.stopPropagation();
    if (this.state.open) { this.close(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const w = Math.min(420, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const spaceBelow = window.innerHeight - r.bottom;
    const top = spaceBelow < 260 && r.top > spaceBelow ? Math.max(8, r.top - 6 - Math.min(window.innerHeight * 0.7, 420)) : r.bottom + 6;
    this.setState({ open: true, top, left, w });
    document.addEventListener('mousedown', this.onDoc);
    document.addEventListener('keydown', this.onKey);
  };

  render() {
    const { e, label } = this.props;
    const { open, top, left, w } = this.state;
    return (
      <span className="whywrap" onClick={ev => ev.stopPropagation()} onKeyDown={ev => ev.stopPropagation()}>
        <span className={`whybtn ${e.action}`} role="button" tabIndex={0} aria-expanded={open} onClick={this.toggle} onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.toggle(ev); } }}>{label || 'Why?'}</span>
        {open && (
          <div className="whypop" ref={n => { this.pop = n; }} style={{ top, left, width: w }} role="dialog" aria-label="Why this needs work">
            <div className="whyhead">
              <span className={`whytag ${e.action}`}>{e.label}</span>
              <button className="whyx" onClick={this.close} aria-label="Close">×</button>
            </div>
            <p className="whyline">{e.headline}</p>
            {e.sections.map(s => <div className="whysec" key={s.title}><strong>{s.title}</strong><p>{s.text}</p></div>)}
          </div>
        )}
      </span>
    );
  }
}

// ---- Charts: plain SVG bars, one hue, values in the tooltip ------------------------------------------------
const Bars = ({ points, height }) => {
  const h = height || 90;
  const max = Math.max(1, ...points.map(p => p.a));
  const w = 100 / Math.max(points.length, 1);
  return (
    <div className="barwrap">
    <svg className="bars" viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" role="img" aria-label="Alert events over time">
      {points.map((p, i) => {
        const bh = (p.a / max) * (h - 4);
        const fh = Math.min(bh, (p.b / max) * (h - 4));
        return (
          <g key={i}>
            <title>{`${p.label}: ${num(p.a)} opened${p.b ? `, ${num(p.b)} closed in under 5 min` : ''}`}</title>
            <rect x={i * w + w * 0.12} y={h - bh} width={w * 0.76} height={Math.max(bh, p.a ? 1 : 0)} className="bar" />
            {fh > 0 && <rect x={i * w + w * 0.12} y={h - fh} width={w * 0.76} height={fh} className="bar flap" />}
          </g>
        );
      })}
    </svg>
    {points.length > 1 && <div className="baxis"><span>{points[0].label}</span><span>{points[points.length - 1].label}</span></div>}
    </div>
  );
};

const fmtTime = (secs, bucket) => {
  const d = new Date(secs * 1000);
  return bucket === '1 hour' ? d.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};
const trendPoints = (rows, bucket, a, b) => (rows || []).map(r => ({ a: r[a] || 0, b: b ? r[b] || 0 : 0, label: fmtTime(r.beginTimeSeconds, bucket) }));

// ---- Overview ---------------------------------------------------------------------------------------------
const Health = ({ h }) => (
  <div className="card health">
    <h2>Alert health <Info id="health" /></h2>
    <div className="scoreRow">
      <div className={`grade g${h.grade}`}><span className="gl">{h.grade}</span><span className="gs">{h.score}</span><span className="gt">out of 100</span></div>
      <div className="parts">
        {h.parts.map(p => (
          <div className="part" key={p.id} title={p.detail}>
            <span className="pl">{p.label}<Info id={`p_${p.id}`} /></span>
            <span className="pbar"><span style={{ width: `${(p.pts / p.max) * 100}%` }} className={p.lost / p.max > 0.5 ? 'bad' : p.lost / p.max > 0.2 ? 'warn' : 'good'} /></span>
            <span className="pv">{Math.round(p.pts)}/{p.max}</span>
          </div>
        ))}
      </div>
    </div>
    <p className="small muted dragline">Biggest drag: <strong>{h.worst.label.toLowerCase()}</strong>. {h.worst.detail}.</p>
  </div>
);

const Kpi = ({ k, last }) => {
  const unit = k.unit === '%' ? '%' : '';
  const val = k.id === 'count' ? num(k.now) : k.id === 'minutes' ? num(k.now) : dp(k.now, k.dp || 0);
  const u = k.unit && k.unit !== '%' ? k.unit : '';
  return (
    <div className="kpi">
      <div className="kl">{k.label}<Info id={k.id} align={last ? 'right' : ''} /></div>
      <div className="kv">{val}<span className="ku">{unit}{u}</span></div>
      <div className={`kd ${k.tone}`}>
        {k.delta === null ? <span className="muted">no earlier data</span> : <>{k.delta > 0 ? '▲' : k.delta < 0 ? '▼' : '='} {Math.abs(k.delta).toFixed(0)}% <span className="muted">vs previous</span></>}
      </div>
    </div>
  );
};

const Banner = ({ tone, children }) => <div className={`banner ${tone}`}>{children}</div>;

const Overview = ({ data, reviews, onOpen, onTab }) => {
  const actions = topActions(data.conds, 6);
  const savedPct = actions.reduce((s, a) => s + a.savedPct, 0);
  const impact = tuningImpact(reviews, data.conds);
  const { inc, iss } = data;
  const closes = inc.closes || 0;
  const flags = [];
  if (closes > 20 && (inc.expired || 0) / closes >= 0.3) flags.push({ tone: 'bad', text: `${p0((inc.expired || 0) / closes)} of incidents (${num(inc.expired)}) never recovered: they were force-closed by their time limit. That inflates every duration number and usually means a threshold that sits inside normal behaviour.` });
  if ((iss.created || 0) >= 20 && !(iss.acked > 0)) flags.push({ tone: 'warn', text: 'No acknowledgements were recorded. Either nobody triages from New Relic, or your paging tool does not send the acknowledge back. Until it does, engagement cannot be measured.', go: 'engagement' });
  if (!data.chattyKnown) flags.push({ tone: 'warn', text: 'Chatty detection was skipped (its query failed), so the chatty verdict is missing.' });
  return (
    <>
      {flags.map((f, i) => (
        <Banner key={i} tone={f.tone}>{f.text}{f.go && <button className="link" onClick={() => onTab(f.go)}>See engagement</button>}</Banner>
      ))}
      <div className="grid2">
        <Health h={data.health} />
        <div className="card">
          <div className="kpis">{data.kpis.map((k, i) => <Kpi k={k} key={k.id} last={i % 3 === 2} />)}</div>
        </div>
      </div>
      <div className="grid2">
        <div className="card">
          <h2>Alert events over time <Info id="trend" /> <span className="hint">dark part closed in under 5 minutes</span></h2>
          {data.trend.length ? <Bars points={trendPoints(data.trend, data.win.bucket, 'opens', 'flapped')} /> : <p className="muted">No alerts in this window.</p>}
        </div>
        <div className="card">
          <h2>Tuning impact <Info id="tuning" /></h2>
          {impact.count
            ? (
              <>
                {impact.saved > 0.05
                  ? <p className="bigline"><strong>{impact.saved >= 10 ? Math.round(impact.saved) : impact.saved.toFixed(1)}</strong> fewer alerts a day</p>
                  : <p className="bigline neutral">No reduction yet</p>}
                <p className="small muted">Across {impact.count} condition{impact.count === 1 ? '' : 's'} you marked tuned, compared with the rate recorded when you did.</p>
                <table className="mini"><tbody>{impact.rows.slice(0, 4).map(r => (
                  <tr key={r.id}><td>{r.name}</td><td className="num">{dp(r.base, 1)} → {dp(r.now, 1)} /day</td></tr>
                ))}</tbody></table>
              </>
            )
            : <p className="muted">Nothing tuned yet. Open a condition below, change it in New Relic, then mark it Tuned here. The drop shows up on this card.</p>}
        </div>
      </div>
      <div className="card">
        <h2>Fix these first <Info id="fixfirst" /></h2>
        {actions.length ? (
          <>
            <p className="small muted">Ranked by estimated wasted alerts. Fixing these {actions.length} would remove roughly <strong>{p0(Math.min(savedPct, 1))}</strong> of your alert volume.</p>
            <div className="actions">
              {actions.map((a, i) => {
                const c = a.cond;
                const st = reviews[c.id];
                return (
                  <button className="action" key={c.id} onClick={() => onOpen(c.id)}>
                    <span className="rank">{i + 1}</span>
                    <span className="abody">
                      <span className="aname">{c.name} {st && <span className={`status ${st.status}`}>{STATUSES.find(s => s.id === st.status).label}</span>}</span>
                      <span className="asub">{c.policy} · {num(c.opens)} alerts ({dp(c.perDay, c.perDay >= 10 ? 0 : 1)}/day)</span>
                      <span className="arec">{recommend(c)[0]}</span>
                    </span>
                    <span className="aside"><span><Verdicts c={c} /> <Why e={explain(c)} /></span><span className="asave">~{num(a.saved)} wasted · {p0(a.savedPct)} of volume</span></span>
                  </button>
                );
              })}
            </div>
          </>
        ) : <p className="muted">No conditions have quality problems in this window. Nice.</p>}
      </div>
    </>
  );
};

// ---- Conditions worklist ----------------------------------------------------------------------------------
const SORTS = [['name', 'Condition', 'left'], ['verdict', 'Verdict', 'left'], ['opens', 'Alerts', 'num'], ['share', 'Share', 'num'], ['flapPct', 'Flapping', 'num'], ['expiredPct', 'Force-closed', 'num'], ['avgMins', 'Mean open', 'num'], ['hours', 'Hours open', 'num'], ['noise', 'Noise points', 'num']];
const VERDICT_CHIPS = [['problem', 'All problems'], ['chatty', 'Chatty'], ['flapping', 'Flapping'], ['stuck', 'Never recovers'], ['signal', 'Signal loss'], ['muted', 'Muted'], ['healthy', 'Healthy'], ['all', 'Everything']];

const HEAD_INFO = { verdict: 'verdict', noise: 'noise', share: 'share', opens: 'c_opens', flapPct: 'c_flap', expiredPct: 'c_expired', avgMins: 'c_mean', hours: 'c_hours' };

const Conditions = ({ data, filters, reviews, policies, onFilter, onOpen, onCsv, limit, onMore }) => {
  const rows = filterConditions(data.conds, { ...filters, reviews });
  const shown = rows.slice(0, limit);
  const head = ([k, label, cls]) => (
    <th key={k} className={`${cls} sortable`} onClick={() => onFilter({ sort: k, dir: filters.sort === k && filters.dir === 'desc' ? 'asc' : 'desc' })} aria-sort={filters.sort === k ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {label}{filters.sort === k ? (filters.dir === 'asc' ? ' ▲' : ' ▼') : ''}
      {HEAD_INFO[k] && <Info id={HEAD_INFO[k]} align={cls === 'num' ? 'right' : ''} />}
    </th>
  );
  return (
    <div className="card">
      <div className="toolbar">
        <input type="search" placeholder="Search condition, policy or id" value={filters.search} onChange={e => onFilter({ search: e.target.value })} aria-label="Search conditions" />
        <select value={filters.policy} onChange={e => onFilter({ policy: e.target.value })} aria-label="Policy">
          <option value="all">All policies</option>
          {policies.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={filters.hideAccepted} onChange={e => onFilter({ hideAccepted: e.target.checked })} /> Hide “accepted”<Info id="f_hide" /></label>
        <span className="spacer" />
        <button className="btn" onClick={onCsv}>Export CSV</button>
      </div>
      <div className="chips"><span className="chiplabel">Show<Info id="f_chips" /></span>
        {VERDICT_CHIPS.map(([id, label]) => <button key={id} className="chip" aria-pressed={filters.verdict === id} onClick={() => onFilter({ verdict: id })}>{label}</button>)}
      </div>
      <p className="scopenote">{num(rows.length)} of {num(data.conds.length)} conditions that fired in this window. Click a row for what to change and a what-if.</p>
      <div className="tablewrap">
        <table>
          <thead><tr>{SORTS.map(head)}<th className="left">Status<Info id="c_status" align="right" /></th><th className="left">Why</th></tr></thead>
          <tbody>
            {shown.map(c => {
              const st = reviews[c.id];
              return (
                <tr className="frow" key={c.id} onClick={() => onOpen(c.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onOpen(c.id); }}>
                  <td className="left cname"><span className="nm">{c.name}</span><span className="muted small">{c.policy}</span></td>
                  <td className="left"><Verdicts c={c} /></td>
                  <td className="num">{num(c.opens)}<span className="muted small block">{dp(c.perDay, c.perDay >= 10 ? 0 : 1)}/day</span></td>
                  <td className="num"><span className="sharebar"><span style={{ width: `${Math.min(c.share * 100, 100)}%` }} /></span>{(c.share * 100).toFixed(c.share < 0.1 ? 1 : 0)}%</td>
                  <td className={`num ${c.flapPct >= 0.5 ? 'hot' : ''}`}>{p0(c.flapPct)}</td>
                  <td className={`num ${c.expiredPct >= 0.5 ? 'hot' : ''}`}>{p0(c.expiredPct)}</td>
                  <td className="num">{span(c.avgMins)}</td>
                  <td className="num">{dp(c.hours, c.hours < 10 ? 1 : 0)}</td>
                  <td className="num strong">{num(c.noise)}</td>
                  <td className="left">{st ? <span className={`status ${st.status}`}>{STATUSES.find(s => s.id === st.status).label}</span> : <span className="muted">–</span>}</td>
                  <td className="left"><Why e={explain(c)} /></td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={SORTS.length + 2} className="muted pad">Nothing matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length && <div className="more"><button className="btn" onClick={onMore}>Show {Math.min(100, rows.length - shown.length)} more</button></div>}
    </div>
  );
};

// ---- Engagement -------------------------------------------------------------------------------------------
const Engagement = ({ data }) => {
  const rows = data.engagement;
  const created = rows.reduce((s, r) => s + r.created, 0);
  const acked = rows.reduce((s, r) => s + r.acked, 0);
  return (
    <div className="card">
      <h2>Who engages with alerts <Info id="engagement" /></h2>
      {created > 0 && acked === 0 && (
        <Banner tone="warn">No issue was acknowledged in this window, across {num(created)} issues. The acknowledge has to reach New Relic when work <em>starts</em> (not when the page is sent) for this to be measurable. Until then, use “never touched” below as a rough guide to which policies nobody acts on.</Banner>
      )}
      <div className="tablewrap">
        <table>
          <thead><tr><th className="left">Policy</th><th className="num">Issues<Info id="e_issues" align="right" /></th><th className="num">Acknowledged<Info id="e_acked" align="right" /></th><th className="num">Ack rate<Info id="e_rate" align="right" /></th><th className="num">Mean time to ack<Info id="e_mtta" align="right" /></th><th className="num">Force-closed<Info id="e_forced" align="right" /></th><th className="num">Mean open<Info id="e_mean" align="right" /></th><th className="num">Never touched<Info id="e_untouched" align="right" /></th></tr></thead>
          <tbody>
            {rows.slice(0, 100).map(r => (
              <tr key={r.policy}>
                <td className="left">{r.policy}</td>
                <td className="num">{num(r.created)}</td>
                <td className="num">{num(r.acked)}</td>
                <td className={`num ${r.created >= 20 && r.ackPct === 0 ? 'hot' : ''}`}>{p0(r.ackPct)}</td>
                <td className="num">{r.acked ? span(r.mtti) : '–'}</td>
                <td className={`num ${r.forcedPct >= 0.5 && r.closed >= 5 ? 'hot' : ''}`}>{r.closed ? p0(r.forcedPct) : '–'}</td>
                <td className="num">{span(r.avgMins)}</td>
                <td className="num strong">{num(r.untouched)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="muted pad">No issues in this window.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ---- Cleanup ----------------------------------------------------------------------------------------------
class CleanupList extends React.Component {
  state = { limit: 50 };

  render() {
    const { title, hint, rows, id, empty, kind } = this.props;
    const { limit } = this.state;
    return (
      <div className="card">
        <h2>{title} <span className="count">{num(rows.length)}</span>{id && <Info id={id} />}</h2>
        <p className="small muted">{hint}</p>
        <div className="tablewrap">
          <table>
            <thead><tr><th className="left">Condition</th><th className="left">Policy</th><th className="left">Type</th><th className="left">Id</th><th className="left">Why</th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map(c => <tr key={c.id}><td className="left">{c.name}</td><td className="left">{c.policy}</td><td className="left muted">{c.type || '–'}</td><td className="left mono">{c.id}</td><td className="left"><Why e={explainCleanup(kind, c)} label="Why?" /></td></tr>)}
              {!rows.length && <tr><td colSpan={5} className="muted pad">{empty}</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > limit && <div className="more"><button className="btn" onClick={() => this.setState({ limit: limit + 100 })}>Show more</button></div>}
      </div>
    );
  }
}

const Cleanup = ({ cleanup, loading, onReload }) => {
  if (loading || !cleanup) return <div className="card"><p className="muted">Reading every alert condition in the account and the last 90 days of incidents…</p></div>;
  if (cleanup.error) return <div className="card"><p className="err">Could not read the condition list: {cleanup.error}</p><button className="btn" onClick={onReload}>Try again</button></div>;
  return (
    <>
      <Banner tone="info">Covers NRQL conditions ({num(cleanup.total)} found). Infrastructure and other legacy condition types are not listed here. Read {ago(cleanup.at)}.</Banner>
      <CleanupList kind="disabled" title="Disabled" id="disabled" hint="Switched off but still there. If nobody plans to turn them back on, delete them so the policy shows what is really watching." rows={cleanup.disabled} empty="No disabled conditions." />
      <CleanupList kind="quiet" title="Enabled but never fired in 90 days" id="quiet" hint="Either a healthy guard on something stable, or a condition watching something that has gone. Check what each protects before removing it." rows={cleanup.quiet} empty="Every enabled condition has fired recently." />
    </>
  );
};

// ---- Drill-down drawer ------------------------------------------------------------------------------------
class Review extends React.Component {
  constructor(props) {
    super(props);
    const e = props.existing;
    this.state = { status: (e && e.status) || 'investigating', note: (e && e.note) || '' };
  }

  render() {
    const { cond, existing, detail, onSave, onClear } = this.props;
    const { status, note } = this.state;
    let effect = null;
    if (existing && existing.status === 'tuned' && existing.baseline && detail && typeof detail.since === 'number') {
      const days = Math.max((Date.now() - existing.at) / 86400000, 0);
      if (days >= 0.25) {
        const now = detail.since / days;
        const base = existing.baseline.perDay;
        effect = { now, base, change: base ? ((now - base) / base) * 100 : 0, days };
      }
    }
    return (
      <div className="dsec">
        <h3>Your decision <Info id="review" /></h3>
        {existing && detail && detail.configs && detail.configs.changed.length > 0 && (
          <Banner tone="info">Its settings changed after you reviewed it ({detail.configs.changed.map(c => `${c.operator} ${c.threshold} for ${span(c.durationSecs / 60)}`).join('; ')}, first seen {ago(detail.configs.changed[0].first)}).{existing.status !== 'tuned' && ' If that was your fix, mark it Tuned to start measuring the drop.'}</Banner>
        )}
        {existing && <p className="small muted">Marked <strong>{STATUSES.find(s => s.id === existing.status).label.toLowerCase()}</strong> {ago(existing.at)}. Rate then: {dp(existing.baseline ? existing.baseline.perDay : 0, 1)}/day.</p>}
        {effect && <Banner tone={effect.change <= -20 ? 'good' : effect.change >= 20 ? 'bad' : 'info'}>Since you tuned it {dp(effect.days, 1)} days ago it fires <strong>{dp(effect.now, 1)}/day</strong>, against {dp(effect.base, 1)}/day before ({effect.change > 0 ? '+' : ''}{effect.change.toFixed(0)}%).</Banner>}
        <div className="reviewform">
          <select value={status} onChange={e => this.setState({ status: e.target.value })} aria-label="Status">{STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select><Info id="d_status" />
          <input type="search" placeholder="Note: what changed, or why it is fine" value={note} onChange={e => this.setState({ note: e.target.value })} aria-label="Note" />
          <button className="btn primary" onClick={() => onSave(cond, status, note)}>Save</button>
          {existing && <button className="btn" onClick={() => onClear(cond)}>Clear</button>}
        </div>
      </div>
    );
  }
}

const Drawer = ({ cond, detail, review, bucket, onClose, onSave, onClear }) => {
  const d = detail || { loading: true };
  const durations = d.durations || [];
  const suggested = durations.length ? suggestWait(durations, 0.6) : null;
  const scen = durations.length ? whatIf(durations) : [];
  const at = suggested ? whatIf(durations, [suggested])[0] : null;
  const recs = recommend(cond, suggested, at ? at.removedPct : undefined);
  const pick = suggested ? scen.findIndex(s => s.extraMins >= suggested) : -1;
  const ents = d.entities || [];
  return (
    <div className="drawerwrap" role="dialog" aria-label={`Condition ${cond.name}`}>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer">
        <div className="dhead">
          <div><h2 className="dtitle">{cond.name}</h2><div className="muted small">{cond.policy} · id {cond.id}{cond.type ? ` · ${cond.type}` : ''}</div></div>
          <button className="btn" onClick={onClose} aria-label="Close">Close</button>
        </div>
        <div><Verdicts c={cond} /> <Why e={explain(cond)} label="Why does this need work?" /></div>
        <div className="dsec">
          <h3>What to do <Info id="d_todo" /></h3>
          <ul className="recs">{recs.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
        <div className="dgrid">
          <div><span className="muted small">Alerts<Info id="d_alerts" /></span><strong>{num(cond.opens)}</strong><span className="muted small">{dp(cond.perDay, 1)}/day · {(cond.share * 100).toFixed(1)}% of all</span></div>
          <div><span className="muted small">Close in under 5 min<Info id="d_flap" /></span><strong>{p0(cond.flapPct)}</strong><span className="muted small">{num(cond.short)} of {num(cond.closes)}</span></div>
          <div><span className="muted small">Force-closed<Info id="d_forced" /></span><strong>{p0(cond.expiredPct)}</strong><span className="muted small">{cond.cfg.limitSecs ? `limit ${span(cond.cfg.limitSecs / 60)}` : 'by time limit'}</span></div>
          <div><span className="muted small">Mean open<Info id="d_mean" /></span><strong>{span(cond.avgMins)}</strong><span className="muted small">{dp(cond.hours, 1)} h in total</span></div>
          <div><span className="muted small">Entities<Info id="d_entities" /></span><strong>{num(cond.entities)}</strong><span className="muted small">{num(cond.crit)} critical</span></div>
          <div><span className="muted small">Fires when<Info id="d_fires" /></span><strong>{cond.cfg.operator ? `${cond.cfg.operator} ${cond.cfg.threshold}` : '–'}</strong><span className="muted small">{cond.cfg.durationSecs ? `for ${span(cond.cfg.durationSecs / 60)}` : ''}{cond.cfg.occurrences ? ` (${String(cond.cfg.occurrences).toLowerCase().replace(/_/g, ' ')})` : ''}</span></div>
        </div>
        {d.loading && <p className="muted">Loading detail…</p>}
        {d.error && <p className="err">Could not load detail: {d.error}</p>}
        {!d.loading && !d.error && (
          <>
            {scen.length > 0 && (
              <div className="dsec">
                <h3>What if it waited longer before opening? <Info id="whatif" /></h3>
                <table className="mini what"><thead><tr><th className="left">Wait extra</th><th className="num">Alerts that never open</th><th className="num">Of {num(durations.length)}</th><th className="num">Left</th></tr></thead>
                  <tbody>{scen.map((s, i) => (
                    <tr key={s.extraMins} className={i === pick ? 'pick' : ''}><td className="left">+{s.extraMins} min{i === pick && <span className="suggest"> suggested</span>}</td><td className="num strong">{num(s.removed)}</td><td className="num">{p0(s.removedPct)}</td><td className="num">{num(s.remaining)}</td></tr>
                  ))}</tbody></table>
                <p className="small muted">The price is the same delay in hearing about a real problem.{d.sampled ? ' Based on the latest 2,000 closed incidents.' : ''}</p>
              </div>
            )}
            <div className="dsec">
              <h3>Alert events over time <Info id="d_trend" /></h3>
              {d.trend && d.trend.length ? <Bars points={trendPoints(d.trend, bucket, 'opens')} height={70} /> : <p className="muted">No data.</p>}
            </div>
            <div className="split">
              <div className="dsec">
                <h3>Where it fires <Info id="d_where" /></h3>
                <table className="mini"><tbody>{ents.map(e => <tr key={e['entity.name'] || e.facet}><td>{e['entity.name'] || e.facet || '(no entity)'}</td><td className="num">{num(e.opens)}</td></tr>)}
                  {!ents.length && <tr><td className="muted">No entity data.</td></tr>}</tbody></table>
              </div>
              <div className="dsec">
                <h3>How it closes <Info id="d_causes" /></h3>
                <table className="mini"><tbody>{(d.causes || []).sort((a, b) => b.count - a.count).map(c => <tr key={c.closeCause || c.facet}><td>{CAUSES[c.closeCause] || c.closeCause || c.facet}</td><td className="num">{num(c.count)}</td></tr>)}
                  {!(d.causes || []).length && <tr><td className="muted">No closed incidents.</td></tr>}</tbody></table>
              </div>
            </div>
          </>
        )}
        {!d.loading && !d.error && d.configs && d.configs.list.length > 0 && (
          <div className="dsec">
            <h3>Settings it has run with <Info id="configs" /></h3>
            <table className="mini"><thead><tr><th className="left">Fires when</th><th className="num">Window</th><th className="num">First seen</th><th className="num">Last seen</th></tr></thead>
              <tbody>{d.configs.list.slice(0, 6).map((c, i) => <tr key={i}><td className="left">{c.operator} {c.threshold} for {span(c.durationSecs / 60)}</td><td className="num">{span(c.aggSecs / 60)}</td><td className="num">{ago(c.first)}</td><td className="num">{ago(c.last)}</td></tr>)}</tbody></table>
          </div>
        )}
        <Review key={cond.id} cond={cond} existing={review} detail={d} onSave={onSave} onClear={onClear} />
        {cond.cfg.query && <div className="dsec"><h3>Condition query <Info id="d_query" /></h3><pre className="mono query">{cond.cfg.query}</pre></div>}
        {cond.link && <p><a href={cond.link} target="_blank" rel="noopener noreferrer">Open the latest incident in New Relic ↗</a></p>}
      </aside>
    </div>
  );
};

// ---- Page -------------------------------------------------------------------------------------------------
const TABS = [['overview', 'Overview'], ['conditions', 'Conditions'], ['engagement', 'Engagement'], ['cleanup', 'Cleanup']];

export default class View extends React.Component {
  state = { limit: 100, guide: false };

  render() {
    const p = this.props;
    const { data, accounts, accountId, windows, windowId, prio, tab, loading, progress, error, ccu } = p;
    const cond = data && p.openId ? data.conds.find(c => c.id === p.openId) : null;
    return (
      <div className="aqm">
        <div className="topbar">
          <div className="brand"><h1>Alert Quality Manager v2</h1></div>
          <div className="controls">
            <select value={accountId || ''} onChange={e => p.onAccount(Number(e.target.value))} aria-label="Account">
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <select value={windowId} onChange={e => p.onWindow(e.target.value)} aria-label="Time window">
              {windows.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
            <select value={prio} onChange={e => p.onPrio(e.target.value)} aria-label="Priority">
              <option value="all">All priorities</option><option value="critical">Critical only</option>
            </select>
            <button className="btn" onClick={p.onRefresh} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
            <button className="btn" onClick={p.onCopy} disabled={!data}>Copy summary</button>
            <button className="btn" onClick={() => this.setState({ guide: true })}>Instructions</button>
          </div>
        </div>
        <div className="tabs" role="tablist">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => p.onTab(id)}>{label}</button>)}
        </div>
        {p.notice && <div className={`notice ${p.notice.tone}`}><span>{p.notice.text}</span><button className="btn small" onClick={p.onDismiss}>Dismiss</button></div>}
        {p.summary && (
          <div className="card"><h2>Summary <span className="hint">select and copy</span></h2><textarea className="summary" readOnly value={p.summary} onFocus={e => e.target.select()} /><button className="btn small" onClick={p.onDismiss}>Done</button></div>
        )}
        {error && <div className="card"><p className="err">{error}</p></div>}
        {loading && <div className="progress"><span style={{ width: `${(progress / 8) * 100}%` }} /></div>}
        {!data && !error && !loading && tab !== 'cleanup' && <div className="card"><p className="muted">Pick an account to begin.</p></div>}
        {data && tab === 'overview' && <Overview data={data} reviews={p.reviews} onOpen={p.onOpen} onTab={p.onTab} />}
        {data && tab === 'conditions' && <Conditions data={data} filters={p.filters} reviews={p.reviews} policies={p.policies || []} onFilter={p.onFilter} onOpen={p.onOpen} onCsv={p.onCsv} limit={this.state.limit} onMore={() => this.setState({ limit: this.state.limit + 100 })} />}
        {data && tab === 'engagement' && <Engagement data={data} />}
        {tab === 'cleanup' && <Cleanup cleanup={p.cleanup} loading={p.cleanupLoading} onReload={p.onCleanup} />}
        {data && <p className="foot small muted">Read from NrAiIncident and NrAiIssue, {data.win.label.toLowerCase()}{data.prio === 'critical' ? ', critical only' : ''}. Query cost this session: {ccu < 0.001 ? ccu.toExponential(2) : ccu.toFixed(3)} CCU. Updated {ago(data.at)}.</p>}
        {this.state.guide && <Guide onClose={() => this.setState({ guide: false })} />}
        {cond && <Drawer cond={cond} detail={p.detail} review={p.reviews[cond.id]} bucket={data.win.bucket} onClose={p.onClose} onSave={p.onSaveReview} onClear={p.onClearReview} />}
      </div>
    );
  }
}
