# Sensitive Data Scanner

Scans logs, spans, metrics and every other event type for PII, PCI and credentials, and shows what it found.

**Problem it solves:** sensitive data leaks into telemetry unnoticed.

A read-only New Relic nerdpack that scans the data in an account for PII, PCI, credentials and other sensitive values, and shows what it found in a dashboard. It covers logs, spans, metrics, APM, browser, mobile, infrastructure, synthetics, New Relic system tables and custom events.

Install steps are in [INSTALL.md](INSTALL.md).

## What it does

1. Lists the event types in the account (`SHOW EVENT TYPES`) and the attributes of each (`keyset()`).
2. Flags attributes by **name** (for example `password`, `card.number`, `date_of_birth`).
3. Counts events whose **values** match a detector, using NRQL `RLIKE` on a sampled time window (15 minutes, 1 hour, 6 hours or 1 day).
4. Shows findings ranked by severity, with KPI tiles, a breakdown, and a detail panel per finding.
5. Captures up to 5 **masked** sample values per finding while scanning, so they remain visible after the events age out of the window.
6. Saves the last scan, a history and an ignore list to NerdStorage (account scope).

It never writes to your data. Raw values are never stored or exported. The CSV export has attribute names, detectors and counts only.

## Using it

- **Data sources**: choose which groups to scan (Logs, Traces, Metrics, APM, Browser, Mobile, Infrastructure, Synthetics, New Relic system tables, Custom events). Presets: Everything, Logs only, Traces only, Metrics only, None. The choice is remembered in the browser.
- **Window**: 15 minutes, 1 hour, 6 hours or 1 day.
- **Scan / Stop**: progress, elapsed time and ETA are shown. Stop returns immediately and keeps partial results.
- **KPI tiles**: hover for what was found, click to filter by severity.
- **Findings table**: click a row for the detail panel (masked samples, Luhn result for cards, the NRQL to reproduce the count). Close with the Close button or Escape.
- **Ignore**: hide a finding you have reviewed. Ignored findings can be shown again.
- **(i) icons**: explain every tile, column and term.
- **Export**: CSV of the current findings.

## What it detects

Value detectors (regex, run in NRDB):

| Detector | Category | Severity |
| --- | --- | --- |
| Payment card number (Luhn checked client-side on samples) | PCI | critical |
| JSON Web Token, private key block, AWS key id, New Relic key, GitHub / Slack token | CREDENTIAL | critical |
| Bearer token, credentials in a URL, `password=` / `secret=` / `api_key=` values | CREDENTIAL | high |
| US SSN, UK National Insurance number | PII | high |
| IBAN | FINANCIAL | high |
| Email, phone (international and US) | PII | medium |
| IPv4 address | NETWORK | low |

Attribute-name rules: card, government ID, date of birth, email, phone, person name, postal address, special-category, credential, bank, health, IP address, person identifier and precise location. Names are tokenised, with guard tokens to avoid false positives (for example `apiKeyId`, `uid`, `mobile`, counts and durations).

Identifier attributes (`span.id`, `entity.guid`, trace ids and similar) are not value-scanned, because long digit strings in them look like card numbers. They are still flagged if the name itself is sensitive. The Coverage panel shows how many were skipped.

## Cost and speed

- NRQL cost (CCU) follows events scanned, not the number of filters. A 17-type, 1.4M-event scan cost about 0.001 CCU.
- The real cost is regex CPU time. Each detector has a cheap `LIKE '%literal%'` prefilter that runs before the `RLIKE`, which took a Logs-only scan of a 100K-event hour from 637 s to about 20 s with identical findings.
- Queries are chunked (28,000 characters, 200 selects), run about 6 at a time, and split and retried on timeout.
- A type with more than 20M events in the window is scanned on a proportionally shorter, most-recent slice, and the Coverage panel says so.
- An optional CCU cap stops the scan early.

NRDB limits found: `RLIKE` patterns are capped at 256 characters and are anchored, so patterns are wrapped as `(?s).*(re).*`. Detectors cannot be combined into one regex without losing speed.

## Privacy

- Samples are masked before being stored: cards keep the last 4 digits, emails and IPs are partly masked, other values are shown by shape only.
- NerdStorage documents are kept under 50,000 characters. Samples are dropped from the least severe findings first, then findings.
- Findings reflect a sample window, not a guarantee. A clean scan does not prove an account has no sensitive data.

## Layout

```
nr1.json                          nerdpack manifest
launchers/                        launcher tile
nerdlets/scanner-nerdlet/
  index.js                        container: accounts, scope, scan, persistence
  view.js                         KPI tiles, breakdown, findings, detail, data source picker, help
  styles.scss                     fixed light palette (New Relic inverts dark designs)
  lib/patterns.js                 detectors, name rules, masking, Luhn (pure, CommonJS)
  lib/scan.js                     query building, chunking, parallel passes, scan engine (pure)
  lib/model.js                    save/load compaction, filters, CSV (pure)
  lib/storage.js, lib/config.js   NerdStorage access and constants
tests/                            node tests for the pure libraries
```

The `lib` files for patterns, scan and model have no browser or `nr1` dependencies, so they run under plain node.

## Tests

```
npm test
```

Runs `tests/patterns.test.js`, `tests/scan.test.js` and `tests/model.test.js` (about 34 tests, no network).

## Test data

To see findings on a quiet account, send synthetic logs with fake cards, SSNs, emails, tokens and look-alikes through the Log API. Use only fake or published test values.

## Known limits

- All-digit values in free text can look like card numbers. The Luhn result on samples helps tell them apart.
- Version numbers such as `10.2.3.4` match the IPv4 detector (low severity).
- The remembered data source selection is per browser, not per account.
- Very large tables are sampled on a short recent slice. A quick-sample option is not built yet.
