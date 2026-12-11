# Ingest Monitor

A New Relic One app that shows **data ingest for every account in the organisation**, how fast it is changing, and **which accounts are ingesting more than they normally do**.

Ingest spikes are usually noticed on the bill. This app compares each account's recent ingest with what is normal for that account, so a runaway source shows up within a day.

**Status:** working prototype. Install steps: [INSTALL.md](INSTALL.md).

## What you get

- **Summary cards:** total ingest for the window, change against the previous window of the same length, and the number of accounts above expected.
- **A table with one row per account:** status, ingest, expected ingest, how far above or below expected (in normal spreads), change against the previous window, and a daily trend for the last 35 days.
- **Status per account:**
  - **Over expected** (red): ingest is at least 4 normal spreads above what is expected.
  - **Elevated** (amber): at least 2.5 normal spreads above.
  - **Below expected:** at least 4 spreads below, for accounts that normally ingest a meaningful amount.
  - **New / no history:** fewer than 5 days of ingest in the baseline, so no verdict yet.
  - **Normal** and **Idle** otherwise.
- **Filter** between **All accounts** and **Needs attention** (Over, Elevated, New or Below).
- **Search** by account name or ID, sortable columns and paging.
- It follows the **platform time picker**. The window is mapped onto 1 to 7 days, and the newest day is "the last 24 hours".

## How "expected" is worked out

For each account the app takes the daily ingest (GB) for the days **before** the selected window, by default 14 of them, and uses:

- the **median** day as the expected daily ingest, so expected for the window is median x window days;
- a **robust spread** (median absolute deviation, scaled), floored so that a perfectly flat account is not flagged for tiny wobbles.

The score is `(ingest - expected) / spread`. A deviation is only flagged when it is also at least 0.1 GB per day of excess, so tiny accounts do not raise alerts. Percentages are hidden for trivially small accounts, because they are meaningless noise.

All thresholds are in `lib/config.js` (see [INSTALL.md](INSTALL.md)).

## Where the numbers come from

One NRQL query against the organisation's **main account**:

```sql
SELECT sum(GigabytesIngested) AS gb FROM NrConsumption
WHERE productLine = 'DataPlatform'
FACET consumingAccountId, consumingAccountName
TIMESERIES 1 day SINCE <35 days ago> UNTIL <now> LIMIT 300
```

Buckets are exactly 24 hours wide and end now. Up to 300 accounts are returned.

## Requirements

- Access to the organisation's **main (parent) account**, because `NrConsumption` holds every account's usage only there.
- Permission to query that account.

## Setup

Set `USAGE_ACCOUNT_ID` in `nerdlets/ingest-monitor-nerdlet/lib/config.js`, then follow [INSTALL.md](INSTALL.md) from a clean machine to a published app.

```bash
npm install
nr1 nerdpack:uuid -gf --profile=<your-profile>
nr1 nerdpack:serve                                   # try it locally
nr1 nerdpack:publish --profile=<your-profile>        # or publish it
nr1 subscription:set -c STABLE --profile=<your-profile>
```

Then open **Apps -> Ingest Monitor**.

## Known limitations

- **The usage account is hard-coded** in `lib/config.js`, so each region and organisation needs its own edit and publish. Contract Consumption and CCU Tracker pick the account at runtime; this one has not been converted yet.
- Only `DataPlatform` ingest is counted.
- More than 300 accounts are cut off by the query's `LIMIT`.
- Verdicts need history. New accounts and accounts with fewer than 5 baseline days of ingest get no verdict.
- A long, steady increase becomes the new normal once it is older than the baseline, so it stops being flagged.
- The app reports and ranks only. It does not alert, so pair it with an alert condition for notification.

## Files

```
nerdlets/ingest-monitor-nerdlet/
  index.js           state, time range, query
  monitor-view.js    cards, table, filters, trend charts
  styles.scss        styles
  lib/config.js      account and thresholds
  lib/queries.js     the NRQL query (no nr1 imports)
  lib/stats.js       baseline, spread, status per account (no nr1 imports)
  lib/format.js      number formatting
```
