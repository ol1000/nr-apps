import React from 'react';
import { NerdGraphQuery, AccountsQuery } from 'nr1';
import View from './view';
import { ACCOUNT_KEY, SETTINGS_KEY, CLEANUP_LOOKBACK } from './lib/config';
import { readDoc, writeDoc } from './lib/storage';
import * as Q from './lib/queries';
import * as M from './lib/model';
import './styles.scss';

const GQL = `query($id: Int!, $q: Nrql!) {
  actor { account(id: $id) { nrql(query: $q, timeout: 120) { results rawResponse } } }
}`;
const NO_CACHE = NerdGraphQuery.FETCH_POLICY_TYPE && NerdGraphQuery.FETCH_POLICY_TYPE.NO_CACHE;

const errorText = res => {
  const errs = res && (res.errors || res.error);
  if (!errs) return null;
  return Array.isArray(errs) ? errs.map(e => e.message || String(e)).join('; ') : errs.message || String(errs);
};
const readSettings = () => { try { return JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { return {}; } };
const winOf = id => M.WINDOWS.find(w => w.id === id) || M.WINDOWS[1];
const first = rows => (rows && rows[0]) || {};

export default class AlertQualityManager extends React.Component {
  constructor(props) {
    super(props);
    const s = readSettings();
    this.token = 0;
    this.state = {
      accounts: [], accountId: null,
      windowId: M.WINDOWS.some(w => w.id === s.windowId) ? s.windowId : '7d',
      prio: s.prio === 'critical' ? 'critical' : 'all',
      tab: 'overview',
      loading: false, progress: 0, error: null, data: null, ccu: 0,
      filters: { search: '', verdict: 'problem', policy: 'all', sort: 'noise', dir: 'desc', hideAccepted: true },
      reviews: {}, reviewNote: null,
      openId: null, detail: null,
      cleanup: null, cleanupLoading: false,
      notice: null, summary: null
    };
  }

  async componentDidMount() {
    let accounts = [];
    try {
      const res = await AccountsQuery.query();
      accounts = ((res && res.data) || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    } catch (e) { /* handled below */ }
    if (!accounts.length) { this.setState({ error: 'No accessible accounts found in this region.' }); return; }
    let saved = null;
    try { saved = Number(window.localStorage.getItem(ACCOUNT_KEY)); } catch (e) { /* ignore */ }
    this.onKey = e => { if (e.key === 'Escape') this.setState({ openId: null, summary: null }); };
    window.addEventListener('keydown', this.onKey);
    this.setState({ accounts }, () => this.selectAccount((accounts.find(a => a.id === saved) || accounts[0]).id));
  }

  componentWillUnmount() { window.removeEventListener('keydown', this.onKey); this.token = -1; }

  // ---- data access ---------------------------------------------------------------------------------------
  run = async (accountId, nrql) => {
    const res = await NerdGraphQuery.query({ query: GQL, variables: { id: accountId, q: nrql }, fetchPolicyType: NO_CACHE });
    const out = res && res.data && res.data.actor && res.data.actor.account && res.data.actor.account.nrql;
    if (!out) throw new Error(errorText(res) || 'No data returned');
    const usage = (out.rawResponse && out.rawResponse.queryUsage) || {};
    if (usage.ccu) this.setState(s => ({ ccu: s.ccu + usage.ccu }));
    return out.results || [];
  };

  graph = async (query, variables) => {
    const res = await NerdGraphQuery.query({ query, variables, fetchPolicyType: NO_CACHE });
    const e = errorText(res);
    if (!(res && res.data) && e) throw new Error(e);
    return res.data;
  };

  selectAccount = async accountId => {
    try { window.localStorage.setItem(ACCOUNT_KEY, String(accountId)); } catch (e) { /* ignore */ }
    this.setState({ accountId, data: null, cleanup: null, openId: null, detail: null, reviews: {}, ccu: 0, error: null, notice: null }, () => this.load());
    const doc = await readDoc(accountId, 'reviews');
    if (this.state.accountId === accountId && doc && typeof doc === 'object' && !Array.isArray(doc)) this.setState({ reviews: doc });
  };

  load = async () => {
    const { accountId, windowId, prio } = this.state;
    const win = winOf(windowId);
    const mine = ++this.token;
    this.setState({ loading: true, progress: 0, error: null, notice: null });
    let done = 0;
    const step = p => p.then(v => { done++; if (this.token === mine) this.setState({ progress: done }); return v; });
    try {
      const [incNow, incPrev, issNow, issPrev, trend, rows, chatty, engagement] = await Promise.all([
        step(this.run(accountId, Q.incidentTotals(win, prio, 'now'))),
        step(this.run(accountId, Q.incidentTotals(win, prio, 'prev'))),
        step(this.run(accountId, Q.issueTotals(win, prio, 'now'))),
        step(this.run(accountId, Q.issueTotals(win, prio, 'prev'))),
        step(this.run(accountId, Q.trend(win, prio))),
        step(this.run(accountId, Q.conditions(win, prio))),
        step(this.run(accountId, Q.chattyHours(win, prio)).catch(() => [])), // optional: without it chatty detection is skipped
        step(this.run(accountId, Q.engagement(win, prio)))
      ]);
      if (this.token !== mine) return;
      const chattyBy = {};
      chatty.forEach(r => { chattyBy[String(r.conditionId)] = r.chattyHours; });
      const conds = rows.filter(r => r.conditionId !== null && r.conditionId !== undefined)
        .map(r => M.toCondition({ ...r, chattyHours: chattyBy[String(r.conditionId)] }, win.days));
      M.annotateShares(conds);
      const inc = first(incNow); const iss = first(issNow);
      const data = {
        win, prio, conds, inc, iss, trend,
        kpis: M.kpis(inc, first(incPrev), iss, first(issPrev)),
        health: M.healthScore(inc, iss, conds),
        engagement: M.toEngagement(engagement),
        chattyKnown: chatty.length > 0 || conds.length === 0,
        at: Date.now()
      };
      const policies = Array.from(new Set(conds.map(c => c.policy))).sort();
      this.setState({ data, policies, loading: false });
    } catch (e) {
      if (this.token === mine) this.setState({ loading: false, error: `Could not load alert data: ${(e && e.message) || e}` });
    }
  };

  loadCleanup = async () => {
    const { accountId } = this.state;
    this.setState({ cleanupLoading: true });
    const page = async (query, path) => {
      let cursor = null; let out = []; let pages = 0;
      do {
        const d = await this.graph(query, { id: accountId, cursor });
        const s = d.actor.account.alerts[path[0]];
        out = out.concat(s[path[1]] || []);
        cursor = s.nextCursor; pages++;
      } while (cursor && pages < 40);
      return out;
    };
    try {
      const [inv, pols, fired] = await Promise.all([
        page(Q.NG_CONDITIONS, ['nrqlConditionsSearch', 'nrqlConditions']),
        page(Q.NG_POLICIES, ['policiesSearch', 'policies']),
        this.run(accountId, Q.firedConditions(CLEANUP_LOOKBACK))
      ]);
      if (this.state.accountId !== accountId) return;
      const names = {}; pols.forEach(p => { names[p.id] = p.name; });
      const res = M.cleanup(inv, fired.map(r => r.conditionId), names);
      this.setState({ cleanup: { ...res, at: Date.now() }, cleanupLoading: false });
    } catch (e) {
      this.setState({ cleanupLoading: false, cleanup: { error: (e && e.message) || String(e) } });
    }
  };

  // ---- drill-down ----------------------------------------------------------------------------------------
  openCondition = async id => {
    const { accountId, data, reviews } = this.state;
    if (!data) return;
    this.setState({ openId: id, detail: { loading: true } });
    const win = data.win;
    const rev = reviews[id];
    try {
      const [dur, trend, ents, causes, since, cfgs] = await Promise.all([
        this.run(accountId, Q.condDurations(win, id)),
        this.run(accountId, Q.condTrend(win, id)),
        this.run(accountId, Q.condEntities(win, id)),
        this.run(accountId, Q.condCauses(win, id)),
        rev && rev.status === 'tuned' ? this.run(accountId, Q.condSince(id, rev.at)) : Promise.resolve(null),
        this.run(accountId, Q.condConfigs(id)).catch(() => [])
      ]);
      if (this.state.openId !== id) return;
      const durations = dur.map(r => r.durationSeconds).filter(v => typeof v === 'number');
      this.setState({ detail: { loading: false, durations, sampled: dur.length >= 2000, trend, entities: ents, causes, since: since ? first(since).opens : null, configs: M.configHistory(cfgs, rev && rev.at) } });
    } catch (e) {
      if (this.state.openId === id) this.setState({ detail: { loading: false, error: (e && e.message) || String(e) } });
    }
  };

  // ---- tuning log ----------------------------------------------------------------------------------------
  saveReview = async (cond, status, note) => {
    const { accountId, reviews } = this.state;
    const next = { ...reviews, [cond.id]: {
      status, note: note || '', at: Date.now(), name: cond.name, policy: cond.policy,
      baseline: { perDay: Number(cond.perDay.toFixed(2)), flapPct: Number(cond.flapPct.toFixed(3)), windowId: this.state.windowId }
    } };
    this.setState({ reviews: next });
    const where = await writeDoc(accountId, 'reviews', next);
    this.setState({ notice: where === 'failed' ? { tone: 'bad', text: 'Could not save the review.' } : { tone: 'good', text: where === 'account' ? 'Saved for everyone using this account.' : 'Saved in this browser only (account storage was not available).' } });
  };

  clearReview = async cond => {
    const { accountId, reviews } = this.state;
    const next = { ...reviews }; delete next[cond.id];
    this.setState({ reviews: next });
    await writeDoc(accountId, 'reviews', next);
  };

  // ---- ui state ------------------------------------------------------------------------------------------
  setSetting = patch => {
    this.setState(patch, () => {
      const { windowId, prio } = this.state;
      try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ windowId, prio })); } catch (e) { /* ignore */ }
      this.load();
    });
  };

  setTab = tab => {
    this.setState({ tab });
    if (tab === 'cleanup' && !this.state.cleanup && !this.state.cleanupLoading) this.loadCleanup();
  };

  setFilter = patch => this.setState(s => ({ filters: { ...s.filters, ...patch } }));

  exportCsv = () => {
    const { data, filters, reviews } = this.state;
    const rows = M.filterConditions(data.conds, { ...filters, reviews });
    const blob = new Blob([M.toCsv(rows)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `alert-quality-${data.win.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  copySummary = () => {
    const { data, accounts, accountId } = this.state;
    const acct = (accounts.find(a => a.id === accountId) || {}).name || String(accountId);
    const text = M.summaryText({ account: acct, windowLabel: data.win.label, health: data.health, kp: data.kpis, actions: M.topActions(data.conds, 5) });
    const fallback = () => this.setState({ summary: text });
    try {
      navigator.clipboard.writeText(text).then(() => this.setState({ notice: { tone: 'good', text: 'Summary copied. Paste it into Slack or an email.' } }), fallback);
    } catch (e) { fallback(); }
  };

  render() {
    return (
      <View
        {...this.state}
        windows={M.WINDOWS}
        onAccount={this.selectAccount}
        onWindow={windowId => this.setSetting({ windowId })}
        onPrio={prio => this.setSetting({ prio })}
        onRefresh={this.load}
        onTab={this.setTab}
        onFilter={this.setFilter}
        onOpen={this.openCondition}
        onClose={() => this.setState({ openId: null, detail: null })}
        onSaveReview={this.saveReview}
        onClearReview={this.clearReview}
        onCleanup={this.loadCleanup}
        onCsv={this.exportCsv}
        onCopy={this.copySummary}
        onDismiss={() => this.setState({ notice: null, summary: null })}
      />
    );
  }
}
