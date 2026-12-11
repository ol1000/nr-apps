# CI/CD Optimization

A New Relic One app that answers **"which repositories have slow or flaky CI/CD pipelines?"** from GitLab pipeline telemetry.

It reads GitLab's OpenTelemetry spans, rolls each pipeline run up to one row, and shows per repository (or trigger, or branch) how many runs there were, how many failed, and how long they took, compared with the previous period.

**Status:** working prototype. It currently reads a demo dataset (see *Known limitations*), so it needs a small change before it shows your own data.

## What you get

- **A table grouped by** Repository, Trigger (`gitlab.pipeline.source`) or Branch (`vcs.ref.head.name`).
- **Columns:** executions, failures, median duration and a **Change** column (median now vs the previous period of the same length).
- **Optional columns** via the **Columns** menu: failure rate, p95 duration, average duration.
- **Branch filter:** *Default* (`main`, `master`, `develop`, `development`, `qa`), *Others*, or *All*. Pipelines on default branches are usually the ones you care about.
- **Display modes:** values, rates, or combined.
- **Search** by repository, sortable columns and paging.
- It follows the **platform time picker**, so the period is whatever you pick at the top of New Relic One.

## How a pipeline run is counted

Each GitLab pipeline run produces many spans. The app first collapses them to **one row per run** (`cicd.pipeline.run.id`):

- **Duration** is the longest span in the run.
- **Failed** means any span in the run has `cicd.pipeline.result = 'failed'`.

It then aggregates those rows per group: count, failures, median, p95 and average duration. The previous period is queried in parallel for the Change column.

## Requirements

- GitLab sending **OpenTelemetry pipeline spans** to a New Relic account. The app expects these attributes on `Span` events: `cicd.pipeline.run.id`, `cicd.pipeline.result`, `service.name` (the repository), `gitlab.pipeline.source`, `vcs.ref.head.name` and `duration.ms`.
- The viewer needs permission to query that account.

## Setup

A step-by-step guide from a clean machine is in [INSTALL.md](INSTALL.md). The short version follows.

You need the [New Relic One CLI](https://github.com/newrelic/newrelic-cli) (`nr1`) and a profile with an API key for the account you are deploying to.

1. **Point it at your account.** In `nerdlets/cicd-explorer-nerdlet/lib/queries.js` change `ACCOUNT_ID` to the account that holds your GitLab spans.
2. **Remove the demo filter.** In the same file, `DATA_FILTER = "demo.batch = 'clean'"` limits results to a replayed demo dataset. Set it to an empty filter (or remove it from the `where` list in `buildGroupQuery`) to see real data.
3. Deploy:

```bash
npm install

# Give it a UUID registered under YOUR profile (this edits nr1.json)
nr1 nerdpack:uuid -gf --profile=<your-profile>

nr1 nerdpack:serve                                   # try it locally
nr1 nerdpack:publish --profile=<your-profile>        # or publish it
nr1 subscription:set -c STABLE --profile=<your-profile>
```

Always pass `--profile` when generating the UUID, or the publish fails with a 403. Bump `version` in `package.json` for every publish. Then open **Apps → CI/CD Optimization**.

## Known limitations

- **The account is hardcoded** (`ACCOUNT_ID = <usage-account-id>` in the original deployment), so anyone else who deploys it must edit it, and it will not work across regions as it stands. Other packs in this org now pick the account at runtime; this one has not been converted yet.
- **The demo filter** described above.
- The "default branch" list is fixed in code (`DEFAULT_BRANCHES`).
- Only repository search is supported, not trigger or branch search.

## Files

```
nerdlets/cicd-explorer-nerdlet/
  index.js          state, queries, time range
  explorer-view.js  table, controls, column menu
  lib/queries.js    NRQL builders and result mapping (no nr1 imports)
  lib/format.js     durations and change formatting
```
