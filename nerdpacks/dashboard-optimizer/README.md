# Dashboard Optimizer

Finds dashboards that burn CCU, measures the saving from a shorter window, and creates a cheaper copy.

**Problem it solves:** expensive dashboard queries quietly eat compute.

## Setup

Edit `lib/config.js` in the nerdlet and replace the account IDs marked `TODO`, then run `npm install` and deploy with the New Relic One CLI (`nr1 nerdpack:publish`, `nr1 nerdpack:deploy -c STABLE`, `nr1 nerdpack:subscribe -c STABLE`). Generate your own nerdpack id first with `nr1 nerdpack:uuid -gf`.
