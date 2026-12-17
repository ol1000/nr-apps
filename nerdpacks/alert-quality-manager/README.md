# Alert Quality Manager v2

![logo](logo/alert-quality-manager-logo.png)

A nerdlet that turns New Relic's alert quality management (AQM) guidance into a working tool: find the conditions
that waste attention, see exactly what to change, and track whether the change worked.

Docs it implements: <https://docs.newrelic.com/docs/tutorial-create-alerts/manage-alert-quality/> and
<https://docs.newrelic.com/docs/alerts/smart-alerts-quality/>.

## What it does

| Tab | Purpose |
|---|---|
| **Overview** | Health score (0-100, with the five parts visible), the six AQM KPIs against the previous period, volume trend, and a ranked **Fix these first** list with the volume each fix would remove. |
| **Conditions** | Worklist of every condition that fired. Filter by verdict, policy, search. Sort by noise points. Export CSV. |
| **Engagement** | Per policy: issues, acknowledged, mean time to ack, force-closed, never touched. |
| **Cleanup** | Disabled conditions, and enabled conditions that have not fired in 90 days (NRQL conditions). |

Click any condition for the drill-down: a plain-English recommendation using its real settings, a **what-if** table
(how many alerts would never open if it had to breach for N minutes longer), where it fires, how it closes, and the
**tuning log** (mark Investigating / Tuned / Accepted with a note). Marking Tuned stores today's alert rate, so the
Overview shows how many alerts a day your tuning removed.

**Copy summary** puts a short Slack-ready write-up on the clipboard.

## Verdicts

- **Chatty**: 3+ opens an hour for 3+ hours a day on average (New Relic's noisy definition).
- **Flapping**: half or more of incidents close within 5 minutes.
- **Never recovers**: half or more are force-closed by the condition's time limit (`closeCause = EXPIRED`).
- **Signal loss**: a third or more close because data stopped (`LOSS_OF_SIGNAL`).
- **Muted**: half or more are muted.

**Noise points** = incidents weighted by how much of them look wasted (flapping, force-closed, chatty, muted),
floor 5%. It ranks; it does not count.

## Data and cost

Reads `NrAiIncident` and `NrAiIssue` only, plus NerdGraph for the condition inventory. Nothing is written to New Relic.
The tuning log is stored in the account's NerdStorage (collection `alert-quality-manager`), falling back to this browser.
Cost follows events scanned, so the window is the lever: 7 days is about 8 small queries (one is faceted). The footer
shows the CCU used this session. The Cleanup tab reads 90 days of incidents, once, when first opened.

Acknowledgement KPIs only mean something if your paging tool sends the acknowledge back to New Relic when work starts.
The app says so when it sees none.

## Develop

```
npm install
npm test        # model logic, no New Relic needed
nr1 nerdpack:serve
```
Deploy per the other nerdpacks: `nr1 nerdpack:publish --profile=ca_emea`, then `nr1 subscription:set -c STABLE --profile=ca_emea`.
