# nr-apps

New Relic apps and nerdpacks for compute (CCU) and ingest cost visibility, plus data governance.

| Path | What it is |
| --- | --- |
| `apps/ccu-tracker` | Zero-dependency local web app: per-user CCU/aCCU usage, budgets, month-end pace |
| `nerdpacks/ccu-tracker` | Nerdpack version of the CCU tracker. [README](nerdpacks/ccu-tracker/README.md), [INSTALL](nerdpacks/ccu-tracker/INSTALL.md) |
| `nerdpacks/cicd-optimization` | CI/CD explorer nerdlet. [README](nerdpacks/cicd-optimization/README.md), [INSTALL](nerdpacks/cicd-optimization/INSTALL.md) |
| `nerdpacks/contract-consumption` | Contract consumption vs. plan (Volume, Savings, Advantage). [README](nerdpacks/contract-consumption/README.md), full setup: [INSTALL.md](nerdpacks/contract-consumption/INSTALL.md) |
| `nerdpacks/dashboard-optimizer` | Dashboard query cost linting and rewrites. [README](nerdpacks/dashboard-optimizer/README.md), [INSTALL](nerdpacks/dashboard-optimizer/INSTALL.md) |
| `nerdpacks/ingest-monitor` | Ingest monitor. [README](nerdpacks/ingest-monitor/README.md), [INSTALL](nerdpacks/ingest-monitor/INSTALL.md) |
| `nerdpacks/sensitive-data-scanner` | Scans every event type for PII, PCI and credentials. Docs: [README](nerdpacks/sensitive-data-scanner/README.md), [INSTALL](nerdpacks/sensitive-data-scanner/INSTALL.md) |
| `nerdpacks/alert-quality-manager` | Finds noisy, flapping and ignored alert conditions and says what to change. Docs: [README](nerdpacks/alert-quality-manager/README.md), [INSTALL](nerdpacks/alert-quality-manager/INSTALL.md) |

## Configuration

Account-specific values were removed from this copy. Before use:

- **`apps/ccu-tracker`**: set `NEWRELIC_API_KEY` and `NEWRELIC_ACCOUNT_ID` (optionally `NEWRELIC_ACCOUNT_NAME`, `NEWRELIC_GRAPHQL_URL` for EU) in the environment or a `.mcp.env` two folders up, then run `node server.js`.
- **Nerdpacks**: each has an `INSTALL.md` with step-by-step setup. `ccu-tracker`, `contract-consumption`, `sensitive-data-scanner` and `alert-quality-manager` pick the account at runtime. `cicd-optimization`, `dashboard-optimizer` and `ingest-monitor` need the `0` account IDs marked `TODO` replaced in `lib/config.js` (or `lib/queries.js`) first. Then deploy with the New Relic One CLI (`nr1`).

## What each nerdpack is for

| Nerdpack | What it does | Problem it solves |
| --- | --- | --- |
| `ccu-tracker` | Shows CCU and aCCU usage per user by month, with budgets | Nobody knows who is driving compute spend |
| `cicd-optimization` | Explores CI/CD pipeline runs, failures and durations from GitLab OpenTelemetry spans | Slow and flaky pipelines are invisible at repository level |
| `contract-consumption` | Compares users, data and CCU use with your contract plan and forecasts the run rate | Surprise overage or unused commitment at renewal |
| `dashboard-optimizer` | Finds dashboards that burn CCU and creates a cheaper copy | Expensive dashboard queries quietly eat compute |
| `ingest-monitor` | Tracks ingest for every account and flags accounts above expected level | Ingest spikes are noticed only on the bill |
| `sensitive-data-scanner` | Scans logs, spans, metrics and other event types for PII, PCI and credentials | Sensitive data leaks into telemetry unnoticed |
| `alert-quality-manager` | Ranks alert conditions by wasted alerts, shows what to change, and tracks whether your tuning worked | Noisy alerts get ignored, and nobody knows which conditions to fix first |
