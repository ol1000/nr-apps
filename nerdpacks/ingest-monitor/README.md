# Ingest Monitor

Data ingest for every account in the organisation, rate of change, and accounts ingesting above their expected level.

**Problem it solves:** ingest spikes are noticed only on the bill.

## Setup

Edit `lib/config.js` in the nerdlet and replace the account IDs marked `TODO`, then run `npm install` and deploy with the New Relic One CLI (`nr1 nerdpack:publish`, `nr1 nerdpack:deploy -c STABLE`, `nr1 nerdpack:subscribe -c STABLE`). Generate your own nerdpack id first with `nr1 nerdpack:uuid -gf`.
