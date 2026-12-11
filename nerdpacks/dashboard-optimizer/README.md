# Dashboard Optimizer

A New Relic One app that finds **the dashboards that burn the most CCU**, shows why, proves how much a fix would save, and builds a cheaper copy for you.

**Status:** working prototype.

## The idea

CCU depends on **how many events a query scans**, not on how many rows it returns. A tighter `WHERE`, a `LIMIT` or `SELECT *` vs one column cost exactly the same. What does change the cost is the **time window** (linearly), `FACET` (about 2×), `COMPARE WITH` (about 2×), and how often the query runs.

So this app does not nag about style. It looks for the things that actually move CCU, and ranks dashboards by what they **really cost**, taken from New Relic's own usage records.

## What you get

- **A ranked list of dashboards** for a chosen month, or the last 3 or 6 months, grouped as:
  - **Candidates:** used CCU *and* have a high or medium finding. Worth fixing.
  - **Heavy, nothing to fix:** 2% or more of all dashboard CCU with clean queries. The cost is how often it runs, so check auto-refresh and TV mode.
  - **Latent risk:** flagged high but no CCU recorded in the period.
  - **All dashboards.**
- **A risk score (0 to 100)** that combines how a dashboard is written (up to 70, from severity-weighted findings) with how much CCU it actually used (up to 30, scaled to the biggest spender).
- **Findings per widget**, with the exact query, why it is expensive and what to do. Page-level findings too, such as a page that runs many heavy widgets at once.
- **Observed numbers per dashboard:** CCU used, number of runs and the typical window it was run over, which can reveal a long time-picker range that the query text does not show.
- **Measure:** runs a query for real, then the same query over a shorter window, and reads the CCU New Relic reports for each. You see the **verified saving per run**, not an estimate. It costs about one dashboard load, so it only runs when you click.
- **Create optimised copy:** builds a new dashboard named `<original> (CCU optimized)` where long relative windows are shortened to one you choose (1 hour, 6 hours, 1, 3 or 7 days).
- **A "How this works" page** inside the app with the measured cost table, the score formula and what is *not* worth optimising.

## What the copy does and does not change

- The **only** edit is the `SINCE` window of a query. Pages, widget order and layout, visualisations, thresholds and everything else are copied as they were.
- Only **relative** windows (`SINCE 7 days ago`) are rewritten. Queries with dashboard variables, an `UNTIL`, or a fixed date range are left exactly as they are, because rewriting them would change what they show.
- **The original dashboard is never touched.** The app only ever creates (`dashboardCreate`), never updates.

## Where the numbers come from

- **Dashboards and widgets:** NerdGraph entity search lists every dashboard the signed-in user can see, then fetches each one's pages and widget NRQL.
- **Observed CCU:** `NrComputeUsage` records for `NRDB Queries` run from a dashboard (`CoreCCU`), matched to the dashboard by its ID.
- **Findings:** rules in `lib/lint.js`, derived from measured behaviour (`scannedEvents` and `queryUsage.ccu` on real queries), not guesswork.

## Requirements

- An account that holds `NrComputeUsage`, normally the organisation's **main (parent) account**.
- Permission to view the dashboards you want scanned. You only see findings for dashboards your user can read.
- Permission to **create dashboards** in the target account, if you want to use *Create optimised copy*.

## Setup

A step-by-step guide from a clean machine is in [INSTALL.md](INSTALL.md). The short version follows.

You need the [New Relic One CLI](https://github.com/newrelic/newrelic-cli) (`nr1`) and a profile with an API key for the account you are deploying to.

1. **Point it at your account.** In `nerdlets/dashboard-optimizer-nerdlet/lib/config.js` set `ACCOUNT_ID` (the account holding `NrComputeUsage`) and `ACCOUNT_NAME`.
2. Deploy:

```bash
npm install

# Give it a UUID registered under YOUR profile (this edits nr1.json)
nr1 nerdpack:uuid -gf --profile=<your-profile>

nr1 nerdpack:serve                                   # try it locally
nr1 nerdpack:publish --profile=<your-profile>        # or publish it
nr1 subscription:set -c STABLE --profile=<your-profile>
```

Always pass `--profile` when generating the UUID, or the publish fails with a 403. Bump `version` in `package.json` for every publish. Then open **Apps → Dashboard Optimizer**.

## Known limitations

- **The account is hardcoded** in `lib/config.js`, and the help text names the original account. The same applies across regions: it must be edited for each. Contract Consumption and CCU Tracker in this org pick the account at runtime; this one has not been converted yet.
- Flags are heuristics: *worth a look*, not *wrong*. A long window can be exactly what a report needs.
- The cost measurements were taken in October 2026 on one account. The per-event cost looked the same on every table, but re-measure before quoting figures elsewhere. Refresh frequency, 5-minute windows and the APM overview metric come from New Relic's compute guide and have not been measured here.
- Dashboard CCU is a small share of total CCU. Most of it is elsewhere (users' queries, Synthetics, alerts). This app covers the dashboard part only.
- **Measure** cannot run queries that use dashboard variables.

## Files

```
nerdlets/dashboard-optimizer-nerdlet/
  index.js            month picker and state
  view.js             tables, findings, Measure, copy dialog
  help.js             the "How this works" page
  lib/lint.js         the rules, severities and risk score (no nr1 imports)
  lib/rewrite.js      builds the cheaper copy (no nr1 imports)
  lib/dashboards.js   NerdGraph: scan dashboards, fetch observed CCU, create the copy
  lib/data.js         month maths
```
