# CCU Tracker

CCU and aCCU usage per user by month, ranked heaviest first, with budgets, a product breakdown on hover and a lookback.

**Problem it solves:** nobody knows who is driving compute spend.

## Setup

Edit `lib/config.js` in the nerdlet and replace the account IDs marked `TODO`, then run `npm install` and deploy with the New Relic One CLI (`nr1 nerdpack:publish`, `nr1 nerdpack:deploy -c STABLE`, `nr1 nerdpack:subscribe -c STABLE`). Generate your own nerdpack id first with `nr1 nerdpack:uuid -gf`.
