import React from 'react';
import { NerdGraphQuery, AccountsQuery } from 'nr1';
import View from './view';
import { ACCOUNT_KEY, SETTINGS_KEY, HISTORY_LIMIT, DEFAULT_CCU_CAP } from './lib/config';
import { readDoc, writeDoc } from './lib/storage';
import { WINDOWS, scanAccount, allFindings, summarise, fetchSamples } from './lib/scan';
import { compactScan, expandScan, filterFindings, toCsv } from './lib/model';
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

export default class SensitiveDataScanner extends React.Component {
  constructor(props) {
    super(props);
    const s = readSettings();
    this.cancelled = false;
    this.state = {
      accounts: [], accountId: null,
      windowId: WINDOWS.some(w => w.id === s.windowId) ? s.windowId : '1h',
      scope: Array.isArray(s.scope) && s.scope.length ? s.scope : null, // null = every event type
      sourcesOpen: false, available: null, sourceSearch: '',
      ccuCap: s.ccuCap > 0 ? s.ccuCap : DEFAULT_CCU_CAP,
      tab: 'findings',
      scan: null, findings: [], history: [], ignored: {}, fromSaved: false,
      scanning: false, progress: null,
      filters: { severities: new Set(), categories: new Set(), source: 'all', search: '', showIgnored: false },
      open: null, samples: {}, notice: null, error: null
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
    this.onKey = e => { if (e.key === 'Escape' && this.state.open) this.setState({ open: null }); };
    window.addEventListener('keydown', this.onKey);
    this.setState({ accounts }, () => this.selectAccount((accounts.find(a => a.id === saved) || accounts[0]).id));
  }

  componentWillUnmount() { clearInterval(this.tick); this.cancelled = true; window.removeEventListener('keydown', this.onKey); }

  run = async query => {
    const res = await NerdGraphQuery.query({ query: GQL, variables: { id: this.state.accountId, q: query }, fetchPolicyType: NO_CACHE });
    const nrql = res && res.data && res.data.actor && res.data.actor.account && res.data.actor.account.nrql;
    if (!nrql) throw new Error(errorText(res) || 'No data returned');
    return { results: nrql.results || [], usage: (nrql.rawResponse && nrql.rawResponse.queryUsage) || {} };
  };

  selectAccount = async accountId => {
    try { window.localStorage.setItem(ACCOUNT_KEY, String(accountId)); } catch (e) { /* ignore */ }
    this.cancelled = true; // stop a scan of the previous account
    this.setState({ accountId, available: null, scan: null, findings: [], history: [], ignored: {}, open: null, samples: {}, notice: null, scanning: false, progress: null, fromSaved: false });
    const [last, history, ignored] = await Promise.all([readDoc(accountId, 'last'), readDoc(accountId, 'history'), readDoc(accountId, 'ignored')]);
    if (this.state.accountId !== accountId) return;
    const back = expandScan(last);
    this.setState({
      scan: back ? back.scan : null, findings: back ? back.findings : [], fromSaved: !!back,
      history: Array.isArray(history) ? history : [], ignored: ignored && typeof ignored === 'object' && !Array.isArray(ignored) ? ignored : {}
    });
  };

  saveSettings = patch => {
    this.setState(patch, () => {
      const { windowId, scope, ccuCap } = this.state;
      try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ windowId, scope, ccuCap })); } catch (e) { /* ignore */ }
    });
  };

  startScan = async () => {
    const { accountId, windowId, scope, ccuCap } = this.state;
    const win = WINDOWS.find(w => w.id === windowId);
    this.cancelled = false;
    const mine = {}; // identity of this run, so a stale one cannot write into a newer account
    this.current = mine;
    const partial = [];
    let last = { ccu: 0, scanned: 0 };
    const interim = () => ({ since: win.since, windowId, types: partial.slice(), ccu: last.ccu, scanned: last.scanned, skipped: [] });
    this.scanStart = Date.now();
    this.tick = setInterval(() => this.setState({ now: Date.now() }), 1000);
    this.setState({ now: Date.now(), scanStart: this.scanStart, scanning: true, progress: null, notice: null, open: null, samples: {}, scan: null, findings: [], fromSaved: false });
    const stopped = new Promise(resolve => { this.stopNow = () => resolve('stopped'); });
    try {
      const run = scanAccount(this.run, { since: win.since, windowSecs: win.secs, includeSystem: true, types: scope || undefined, ccuCap, concurrency: 3 }, {
        cancelled: () => this.cancelled || this.current !== mine,
        onProgress: p => { last = p; if (this.current === mine) this.setState({ progress: p }); },
        onType: t => { partial.push(t); if (this.current === mine) this.setState({ scan: interim(), findings: allFindings(partial) }); }
      });
      const result = await Promise.race([run, stopped.then(() => ({ ...interim(), cancelled: true }))]);
      if (this.current !== mine || this.state.accountId !== accountId) return;
      if (result.cancelled) this.current = null; // late results from in-flight queries are ignored
      const findings = allFindings(result.types);
      const scan = { ...result, at: Date.now(), windowId, scope: scope || null };
      this.setState({ scan, findings, scanning: false, progress: null, fromSaved: false, notice: this.scanNotice(scan, findings) });
      this.persist(accountId, scan, findings);
    } catch (e) {
      if (this.current === mine) this.setState({ scanning: false, progress: null, notice: { tone: 'bad', text: `Scan failed: ${(e && e.message) || e}` } });
    } finally {
      if (this.current === mine || this.current === null) clearInterval(this.tick);
    }
  };

  scanNotice(scan, findings) {
    if (!scan.types.length && !scan.skipped.length) return { tone: 'warn', text: 'None of the selected data sources have data in this window. Pick other sources or a longer window.' };
    if (scan.cancelled) return { tone: 'warn', text: `Scan stopped. ${scan.types.length} event types were scanned before you stopped it.` };
    if (scan.capHit) return { tone: 'warn', text: `Stopped at the ${this.state.ccuCap} CCU cap. ${scan.skipped.length} event types were not scanned; raise the cap or shorten the window and run again.` };
    return { tone: findings.length ? 'warn' : 'good', text: findings.length ? `Scan complete: ${findings.length} possibly sensitive attributes found.` : 'Scan complete: nothing sensitive was found in the scanned data.' };
  }

  async persist(accountId, scan, findings) {
    const where = await writeDoc(accountId, 'last', compactScan(scan, findings));
    const sum = summarise(findings);
    const history = [...this.state.history, { at: scan.at, windowId: scan.windowId, total: sum.total, bySeverity: sum.bySeverity, ccu: scan.ccu, partial: !!(scan.capHit || scan.cancelled) }].slice(-HISTORY_LIMIT);
    if (this.state.accountId === accountId) this.setState({ history });
    const h = await writeDoc(accountId, 'history', history);
    if (where === 'failed' || h === 'failed') this.setState({ notice: { tone: 'warn', text: 'The scan finished but could not be saved, so it will not be here next time.' } });
  }

  // ---- data source picker
  loadAvailable = async () => {
    const win = WINDOWS.find(w => w.id === this.state.windowId);
    const accountId = this.state.accountId;
    try {
      const r = await this.run(`SHOW EVENT TYPES SINCE ${win.since}`);
      if (this.state.accountId === accountId) this.setState({ available: r.results.map(x => x.eventType).filter(Boolean).sort() });
    } catch (e) { this.setState({ available: [], notice: { tone: 'bad', text: `Could not list event types: ${(e && e.message) || e}` } }); }
  };

  toggleSources = () => {
    const open = !this.state.sourcesOpen;
    this.setState({ sourcesOpen: open });
    if (open && !this.state.available) this.loadAvailable();
  };

  setWindow = windowId => this.setState({ available: null }, () => {
    this.saveSettings({ windowId });
    if (this.state.sourcesOpen) this.loadAvailable();
  });

  /** types: array to select exactly those, or null for everything. */
  setScope = types => {
    const all = this.state.available || [];
    this.saveSettings({ scope: types && all.length && types.length === all.length ? null : types });
  };

  toggleType = (type, force) => {
    const all = this.state.available || [];
    const cur = new Set(this.state.scope || all);
    const on = force === undefined ? !cur.has(type) : force;
    if (on) cur.add(type); else cur.delete(type);
    this.setScope(all.filter(t => cur.has(t)));
  };

  toggleMany = (types, on) => {
    const all = this.state.available || [];
    const cur = new Set(this.state.scope || all);
    types.forEach(t => (on ? cur.add(t) : cur.delete(t)));
    this.setScope(all.filter(t => cur.has(t)));
  };

  stopScan = () => { this.cancelled = true; if (this.stopNow) this.stopNow(); };

  setFilters = patch => this.setState(s => ({ filters: { ...s.filters, ...patch } }));

  toggleIn = (key, value) => this.setState(s => {
    const next = new Set(s.filters[key]);
    if (next.has(value)) next.delete(value); else next.add(value);
    return { filters: { ...s.filters, [key]: next } };
  });

  toggleIgnore = async finding => {
    const ignored = { ...this.state.ignored };
    if (ignored[finding.id]) delete ignored[finding.id]; else ignored[finding.id] = { at: Date.now() };
    this.setState({ ignored });
    const where = await writeDoc(this.state.accountId, 'ignored', ignored);
    if (where === 'failed') this.setState({ notice: { tone: 'bad', text: 'Could not save the ignore list.' } });
  };

  openRow = finding => this.setState(s => ({ open: s.open === finding.id ? null : finding.id }));

  loadSamples = async (finding, detectorId) => {
    const key = `${finding.id}|${detectorId || 'name'}`;
    this.setState(s => ({ samples: { ...s.samples, [key]: { loading: true } } }));
    try {
      const win = WINDOWS.find(w => w.id === (this.state.scan && this.state.scan.windowId)) || WINDOWS[1];
      const r = await fetchSamples(this.run, finding, detectorId, win.since);
      this.setState(s => ({ samples: { ...s.samples, [key]: r } }));
    } catch (e) {
      this.setState(s => ({ samples: { ...s.samples, [key]: { error: (e && e.message) || String(e) } } }));
    }
  };

  exportCsv = () => {
    const rows = filterFindings(this.state.findings, { ...this.state.filters, showIgnored: true }, this.state.ignored);
    const blob = new Blob([toCsv(rows, this.state.ignored)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sensitive-data-findings-${this.state.accountId}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  render() {
    return (
      <View
        {...this.state}
        windows={WINDOWS}
        visible={filterFindings(this.state.findings, this.state.filters, this.state.ignored)}
        on={{
          account: this.selectAccount, setting: this.saveSettings, window: this.setWindow, sources: this.toggleSources, scope: this.setScope, toggleType: this.toggleType, toggleMany: this.toggleMany, sourceSearch: v => this.setState({ sourceSearch: v }), scan: this.startScan, stop: this.stopScan,
          tab: tab => this.setState({ tab }), filters: this.setFilters, toggle: this.toggleIn, ignore: this.toggleIgnore,
          open: this.openRow, samples: this.loadSamples, csv: this.exportCsv, dismiss: () => this.setState({ notice: null })
        }}
      />
    );
  }
}
