# nr-apps

New Relic apps and nerdpacks for compute (CCU) and ingest cost visibility, plus data governance.

| Path | What it is |
| --- | --- |
| `apps/ccu-tracker` | Zero-dependency local web app: per-user CCU/aCCU usage, budgets, month-end pace |
| `nerdpacks/ccu-tracker` | Nerdpack version of the CCU tracker |
| `nerdpacks/cicd-optimization` | CI/CD explorer nerdlet |
| `nerdpacks/contract-consumption` | Contract consumption vs. plan (Volume, Savings, Advantage). Full setup: [INSTALL.md](nerdpacks/contract-consumption/INSTALL.md) |
| `nerdpacks/dashboard-optimizer` | Dashboard query cost linting and rewrites |
| `nerdpacks/ingest-monitor` | Ingest monitor |
| `nerdpacks/sensitive-data-scanner` | Scans every event type for PII, PCI and credentials. Docs: [README](nerdpacks/sensitive-data-scanner/README.md), [INSTALL](nerdpacks/sensitive-data-scanner/INSTALL.md) |

## Configuration

Account-specific values were removed from this copy. Before use:

- **`apps/ccu-tracker`**: set `NEWRELIC_API_KEY` and `NEWRELIC_ACCOUNT_ID` (optionally `NEWRELIC_ACCOUNT_NAME`, `NEWRELIC_GRAPHQL_URL` for EU) in the environment or a `.mcp.env` two folders up, then run `node server.js`.
- **Nerdpacks**: edit `lib/config.js` in each nerdlet and replace the `0` account IDs marked `TODO`, then deploy with the New Relic One CLI (`nr1`).

## What each nerdpack is for

| Nerdpack | What it does | Problem it solves |
| --- | --- | --- |
| `ccu-tracker` | Shows CCU and aCCU usage per user by month, with budgets | Nobody knows who is driving compute spend |
| `cicd-optimization` | Explores CI/CD pipeline runs, failures and durations from GitLab OpenTelemetry spans | Slow and flaky pipelines are invisible at repository level |
| `contract-consumption` | Compares users, data and CCU use with your contract plan and forecasts the run rate | Surprise overage or unused commitment at renewal |
| `dashboard-optimizer` | Finds dashboards that burn CCU and creates a cheaper copy | Expensive dashboard queries quietly eat compute |
| `ingest-monitor` | Tracks ingest for every account and flags accounts above expected level | Ingest spikes are noticed only on the bill |
| `sensitive-data-scanner` | Scans logs, spans, metrics and other event types for PII, PCI and credentials | Sensitive data leaks into telemetry unnoticed |
