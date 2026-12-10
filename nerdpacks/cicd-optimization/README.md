# CI/CD Optimization

Repository-level CI/CD explorer: pipeline executions, failures and median duration from GitLab OpenTelemetry spans.

**Problem it solves:** slow and flaky pipelines are invisible at repository level.

## Setup

Edit `lib/config.js` in the nerdlet and replace the account IDs marked `TODO`, then run `npm install` and deploy with the New Relic One CLI (`nr1 nerdpack:publish`, `nr1 nerdpack:deploy -c STABLE`, `nr1 nerdpack:subscribe -c STABLE`). Generate your own nerdpack id first with `nr1 nerdpack:uuid -gf`.
