# Contract Consumption

A New Relic One app that shows **how a customer's usage is tracking against their New Relic contract**: what is committed, what has been used, what is overage, what is left, and when it will run out.

You enter the contract terms once. The app reads real usage from New Relic's consumption events and works out the rest, month by month, across the whole term.

**Status:** working prototype.

## What you get

- **Deal cards** with the deal value, how much has been drawn, minimums that went unused, the prepaid top-up remaining, overage billed and what has been invoiced. Each has an **ⓘ** that explains exactly how it is calculated.
- **A status chip per metric and overall**, such as *on track*, *under-using the minimum*, *top-up depletes before term end* or *top-up used up*.
- **Run-out projections**, based on the average of the last three finished months.
- **Metric cards and monthly charts.** Each bar is a month. A line marks the minimum, amber is unused minimum, red is overage, and the month in progress is faded.
- **A month-by-month grid** grouped by **contract year** (starting from the term's start month) or **calendar year**.
- **Tabs** to focus on All, Users, Data or CCU / aCCU.

### Metrics tracked

| Metric | Unit | How it is measured |
|---|---|---|
| Full platform users | users | Monthly peak |
| Core users | users | Monthly peak |
| Basic users | users | Monthly peak |
| Data ingest | GB | Month-to-date total |
| Core CCU | CCU | Month-to-date total |
| Advanced CCU (aCCU) | aCCU | Month-to-date total |

Each metric can be switched on or off with **Track**.

### The three plan types

The plan type changes how the money is calculated. Pick it in **Edit contract**.

- **Volume Plan:** a **monthly minimum per metric**. The deal value is the minimums × plan rates. Usage above a minimum is overage, billed that month at the overage rate, and an optional prepaid top-up is applied as credit against those bills.
- **Savings Plan:** the same monthly minimums, but overage draws on the **prepaid top-up first**, then is billed pay-as-you-go.
- **Advantage Plan:** **one fungible budget per contract year**, with no per-metric minimums. All usage is valued at its plan rate and drawn from the same budget. Optionally unspent budget rolls over; otherwise it lapses.

Under Volume and Savings, minimums are **per metric and not fungible**: using less data cannot offset using more CCU, and one month's slack does not carry to another. Advantage is the only plan where everything draws from one pool.

## Where the numbers come from

Two queries against the organisation's **main account**, faceted by month and by consuming account, with the accounts combined in the browser:

- `NrMTDConsumption`: the latest value in a month is that month's total for data, Core CCU and aCCU (billable and free).
- `NrConsumption`: the monthly peak of full platform, core and basic users. User counts are organisation-wide, so the app takes the highest figure any account reports, never a sum.

The **Basis** setting decides whether free usage counts towards the minimum (billable + free) or only billable usage does.

New Relic's usage history only goes back so far. For earlier months in the term, use the **manual figures** section in Edit contract. Real usage always wins over a manual figure.

## Requirements

- Access to the organisation's **main (parent) account**, because that is where `NrConsumption` and `NrMTDConsumption` live.
- Write access to that account's NerdStorage, which is where the contract inputs are saved. If unavailable, they fall back to this browser only, and the app says so.

## Setup

A step-by-step guide from a clean machine is in [INSTALL.md](INSTALL.md). The short version follows.

The app picks its account at runtime: it lists the accounts you can access **in your own region** (US or EU) and shows an account picker at the top. Choose the organisation's main account. Your choice is remembered in the browser, and contract inputs are saved per account.

A nerdpack is registered separately in each region, with its own UUID. You need the [New Relic One CLI](https://github.com/newrelic/newrelic-cli) (`nr1`) and a profile with an API key for the account you are deploying to.

```bash
npm install

# 1. Give it a UUID registered under YOUR profile (this edits nr1.json)
nr1 nerdpack:uuid -gf --profile=<your-profile>

# 2. Try it locally
nr1 nerdpack:serve

# 3. Or publish and subscribe your account to it
nr1 nerdpack:publish --profile=<your-profile>
nr1 subscription:set -c STABLE --profile=<your-profile>
```

Always pass `--profile` when generating the UUID, or the publish fails with a 403. Bump `version` in `package.json` for every publish.

Then open **Apps → Contract Consumption**, choose the main account, and fill in **Edit contract**:

1. Term start and end, currency and the plan type.
2. Plan rates, and optionally overage and pay-as-you-go rates.
3. Monthly minimums per metric (Volume and Savings), or a yearly budget (Advantage).
4. An optional prepaid top-up.

Until you enter plan rates the cards show units only, with a prompt to add rates "to see the money".

## Known limitations

- **Money is calculated, not read from invoices.** The deal value, overage and pay-as-you-go figures are estimates from the rates you enter. Check them against the contract.
- A metric with a minimum but no plan rate is left out of the money totals.
- The run-out date assumes the next months look like the last three.
- The contract inputs are one document per account, so there is no separate record per customer inside one account.

## Files

```
nerdlets/contract-consumption-nerdlet/
  index.js         account picker, data loading, state
  view.js          cards, grid, tabs
  setup-panel.js   the Edit contract form
  charts.js        monthly charts
  lib/contract.js  the plan maths: months, drawdown, overage, projections
  lib/queries.js   NRQL builders and result parsing (no nr1 imports)
  lib/storage.js   contract inputs in NerdStorage
  lib/tips.js      the text behind every ⓘ pop-up
```
