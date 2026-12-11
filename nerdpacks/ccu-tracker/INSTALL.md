# Install: CCU Tracker

CCU Tracker shows who is spending your Compute Capacity Units (CCU and aCCU), month by month, user by user.

This guide takes you from a machine with nothing installed to the app running in New Relic. Do the **Check** after each step before moving on. For what the app does and how it works, see [README.md](README.md).

## What you need

| You need | Why |
| --- | --- |
| A computer with Terminal (macOS or Linux) or PowerShell (Windows) | To run the commands |
| A GitHub account invited to the private `ol1000/nr-apps` repository | To get the code |
| A New Relic **user API key** | To register and publish the app (`nr1` uses it) |
| The organisation's **main (parent) account** | `NrComputeUsage` events live there, so it is the account you pick in the app. |
| Permission to query that account | Needed to read usage. |
| Write access to that account's NerdStorage | Optional. It saves budgets for everyone. Without it, budgets stay in your browser. |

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
cd nr-apps/nerdpacks/ccu-tracker
npm install
```

The repository is private: ask the owner (`ol1000`) to invite your GitHub username, and sign in with a personal access token or SSH key.

**Check:** `npm install` finishes without errors and `ls` shows `nr1.json`.

## 4. Configuration

Nothing to edit. The app lists the accounts you can access in your region (US or EU) and shows an account picker at the top.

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

Open the URL it prints (it ends in `?nerdpacks=local`) and find **CCU Tracker** under **Apps**. Stop with Ctrl+C.

## 7. Publish and subscribe

```bash
nr1 nerdpack:publish --profile=<profile>
nr1 subscription:set -c STABLE --profile=<profile>
```

Increase `version` in `package.json` before every publish, or the publish is rejected. Subscribe each account that should see the app.

**Check:** in New Relic, open **Apps** and click **CCU Tracker**. It may take a minute to appear.

## 8. First use

Choose the account that holds `NrComputeUsage` (normally the main account). Pick a month. You should see a ranked table of users, with a lookback chart above it. Click **Budget...** to set per-user and combined budgets.

**Check:** the table lists users with usage bars. If it is empty, the chosen account holds no `NrComputeUsage` data: try the main account.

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
| Table is empty | You picked a child account. Choose the organisation's main account. |
| A warning says some small rows are missing | A month returned 5,000 or more rows. Small users are cut off; this is a known limit. |
| Publish fails with 403 | The id was generated without `--profile`, or under a different region. Run step 5 again with the right profile |
| Publish says the version exists | Increase `version` in `package.json` |
| App does not appear under Apps | The account is not subscribed. Run `nr1 subscription:set -c STABLE --profile=<profile>` |
| `nr1: command not found` | Reopen the terminal after installing, or check that npm's global bin folder is on your PATH |
| Clone fails with 404 or permission denied | Your GitHub account has not been invited to `ol1000/nr-apps`, or you are not signed in |
