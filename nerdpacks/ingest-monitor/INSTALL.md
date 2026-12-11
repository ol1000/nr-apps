# Install: Ingest Monitor

Ingest Monitor shows data ingest for every account in the organisation, how fast it is changing, and which accounts are ingesting more than expected.

This guide takes you from a machine with nothing installed to the app running in New Relic. Do the **Check** after each step before moving on. For what the app does and how it works, see [README.md](README.md).

## What you need

| You need | Why |
| --- | --- |
| A computer with Terminal (macOS or Linux) or PowerShell (Windows) | To run the commands |
| A GitHub account invited to the private `ol1000/nr-apps` repository | To get the code |
| A New Relic **user API key** | To register and publish the app (`nr1` uses it) |
| The organisation's **main (parent) account** | `NrConsumption` holds every account's usage only there. You put its ID in step 4. |
| Permission to query that account | Needed to read usage. |

## 1. Install Node.js, git and the New Relic CLI

1. Install Node.js 16 or later from https://nodejs.org and git from https://git-scm.com.
2. Install the New Relic One CLI:

```bash
npm install -g @newrelic/nr1
```

**Check:** `node --version` prints v16 or higher, and `nr1 --version` prints a version.

## 2. Create a CLI profile

Create a user API key in New Relic (profile menu, **API keys**, **Create a key**, type **User**), then:

```bash
nr1 profiles:add --name <profile> --api-key <USER_API_KEY> --region <US|EU>
nr1 profiles:default --name <profile>
```

Use the region your account lives in. A nerdpack is registered separately in each region, with its own id.

**Check:** `nr1 profiles:list` shows your profile.

## 3. Get the code

```bash
git clone https://github.com/ol1000/nr-apps.git
cd nr-apps/nerdpacks/ingest-monitor
npm install
```

The repository is private: ask the owner (`ol1000`) to invite your GitHub username, and sign in with a personal access token or SSH key.

**Check:** `npm install` finishes without errors and `ls` shows `nr1.json`.

## 4. Point it at your account

Open `nerdlets/ingest-monitor-nerdlet/lib/config.js` and set `USAGE_ACCOUNT_ID` to your organisation's main account ID.

Optional tuning in the same file:

| Setting | Default | Meaning |
| --- | --- | --- |
| `HISTORY_DAYS` | 35 | Days of daily history requested. Keep at least 2 x the longest window plus the baseline |
| `BASELINE_DAYS` | 14 | Days before the window used to learn "normal" ingest |
| `MAX_WINDOW_DAYS` | 7 | Longest selectable window |
| `Z_ELEVATED` / `Z_OVER` | 2.5 / 4 | How many normal spreads above expected is amber / red |
| `MIN_EXCESS_GB_PER_DAY` | 0.1 | Ignore deviations smaller than this, so tiny accounts do not alert |
| `MIN_HISTORY_DAYS` | 5 | Fewer baseline days with ingest means "New / no history" |

This is currently set for one account in one region. Each region needs its own edit and publish.

## 5. Give it your own nerdpack id

The id in `nr1.json` belongs to the original author's profile. Generate one registered under yours:

```bash
nr1 nerdpack:uuid -gf --profile=<profile>
```

Always pass `--profile`. Without it the id registers under your default profile and publishing fails with a 403.

**Check:** `nr1.json` now has a new `id`.

## 6. Try it locally (optional)

```bash
nr1 nerdpack:serve
```

Open the URL it prints (it ends in `?nerdpacks=local`) and find **Ingest Monitor** under **Apps**. Stop with Ctrl+C.

## 7. Publish and subscribe

```bash
nr1 nerdpack:publish --profile=<profile>
nr1 subscription:set -c STABLE --profile=<profile>
```

Increase `version` in `package.json` before every publish, or the publish is rejected. Subscribe each account that should see the app.

**Check:** in New Relic, open **Apps** and click **Ingest Monitor**. It may take a minute to appear.

## 8. First use

The app follows the platform time picker (1 to 7 days). You should see total ingest, change against the previous period and a count of accounts above expected, then a table per account with status, ingest, expected and change. Switch the filter to **Needs attention** to see only accounts that are Over, Elevated, New or Below.

**Check:** every account in the organisation is listed. If the list is empty or short, the configured account is not the main account.

## Updating

```bash
git pull
npm install
# bump "version" in package.json
nr1 nerdpack:publish --profile=<profile>
nr1 subscription:set -c STABLE --profile=<profile>
```

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Only some accounts appear | The configured account is not the main account. `NrConsumption` shows all accounts only from there. |
| Many accounts say New / no history | Fewer than 5 baseline days of ingest. They get a verdict once history builds up. |
| A query times out | Lower `HISTORY_DAYS` or `MAX_WINDOW_DAYS`. |
| Publish fails with 403 | The id was generated without `--profile`, or under a different region. Run step 5 again with the right profile |
| Publish says the version exists | Increase `version` in `package.json` |
| App does not appear under Apps | The account is not subscribed. Run `nr1 subscription:set -c STABLE --profile=<profile>` |
| `nr1: command not found` | Reopen the terminal after installing, or check that npm's global bin folder is on your PATH |
| Clone fails with 404 or permission denied | Your GitHub account has not been invited to `ol1000/nr-apps`, or you are not signed in |
