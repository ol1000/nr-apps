# CCU Tracker

A New Relic One app that shows **who is spending your Compute Capacity Units (CCU and aCCU)**, month by month, user by user.

New Relic's compute usage is easy to see in total and hard to see per person. This app ranks every user by how much CCU or aCCU they consumed, compares each against a budget you set, projects where they will land by month end, and shows what they spent it on.

**Status:** working prototype, in use against a real account.

## What you get

- **Ranked table of users** for the chosen month, heaviest first, with a usage bar, the amount, and the share of the user's budget used.
- **Budget flags** (when a per-user budget is set): `▲ over budget`, `● 80%+ used`, and `↗ on pace to exceed` (current month only, from a straight-line projection).
- **Month-end projection** and **change vs the previous month** for each user, plus a daily sparkline.
- **Product breakdown on hover**: which product capabilities a user's compute went to, and a mini monthly lookback for that user.
- **Lookback chart** of the last 9 months for the named users. Click a bar to jump to that month.
- **CCU and aCCU toggle.** Core CCU and Advanced CCU are tracked separately, each with its own budgets.
- **Active CCU**: compute with no user attached (Synthetics, alert conditions and so on) is shown as a single "Active CCU" row, ranked alongside the users. It is not a person, so it has no budget flag and no access button.
- **Filter, Refresh and Export CSV** (rank, user, usage, budget, % of budget, projection, previous month, and one column per product).

### Budgets

**Budget...** sets a monthly per-user budget and an all-users-combined budget, for CCU and aCCU. Leave a field blank for no budget. Budgets are saved in the account's NerdStorage, so everyone who opens the app sees the same ones.

### Pause access / Restore access: display only

Each named user has a **Pause access** button. It marks the user as paused in this app (the row turns red, and a **Restore access** button appears). The marker is saved in account NerdStorage so the whole team sees it.

**It does not change anyone's access in New Relic.** It is a visual flag for a team to coordinate on, nothing more.

## Where the numbers come from

One NRQL query per month against `NrComputeUsage`, faceted by `dimension_email`, metric and `dimension_productCapability`, plus one daily timeseries query for the selected month. Months use UTC boundaries.

Some compute types are logged in raw units rather than CCU and would swamp every total, so they are excluded:

- `Cloud Rule processing` and `New Relic AI Tokens` (always).
- On aCCU, `Entity Lookups`, `Entity Relationships`, `Entity Writes` and `NRDB Queries` for usage before 1 June 2026, when they were raw counts rather than CCU.

If a month returns 5,000 or more facet rows, the app warns that some small rows are missing.

## Requirements

- A New Relic account that holds `NrComputeUsage` events. This is normally the organisation's **main (parent) account**.
- The viewer needs permission to query that account.
- Write access to the account's NerdStorage, to save budgets and paused markers. If that is unavailable, budgets fall back to the browser (the app says so); the paused list does not, by design, because it would not reach the next admin.

## Setup

A step-by-step guide from a clean machine is in [INSTALL.md](INSTALL.md). The short version follows.

The app picks its account at runtime: it lists the accounts you can access **in your own region** (US or EU) and shows an account picker at the top. Choose the account that holds `NrComputeUsage`. Your choice is remembered in the browser.

A nerdpack is registered separately in each region, with its own UUID. You need the [New Relic One CLI](https://github.com/newrelic/newrelic-cli) (`nr1`) and a profile with an API key for the account you are deploying to.

```bash
npm install

# 1. Give it a UUID registered under YOUR profile (this edits nr1.json)
nr1 nerdpack:uuid -gf --profile=<your-profile>

# 2. Try it locally (opens in New Relic One)
nr1 nerdpack:serve

# 3. Or publish and subscribe your account to it
nr1 nerdpack:publish --profile=<your-profile>
nr1 subscription:set -c STABLE --profile=<your-profile>
```

Always pass `--profile` when generating the UUID. Without it the UUID registers under your default profile and the publish fails with a 403. Bump `version` in `package.json` for every publish.

Then open **Apps → CCU Tracker**.

## Known limitations

- The month-end projection is a straight line from the days elapsed. It is noisy early in the month and for spiky users.
- A user is matched by email. Compute that carries no email goes to Active CCU.
- Pause / Restore is a marker only (see above).

## Files

```
nerdlets/ccu-tracker-nerdlet/
  index.js         data loading, account picker, state
  view.js          table, modals, tooltips
  charts.js        sparkline, lookback and history charts
  lib/data.js      NRQL builders and result parsing (no nr1 imports)
  lib/storage.js   budgets and paused list in NerdStorage
  lib/format.js    number formatting and budget status
```
