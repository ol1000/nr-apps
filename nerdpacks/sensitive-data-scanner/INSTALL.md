# Install: Sensitive Data Scanner

Sensitive Data Scanner scans logs, spans, metrics and every other event type for PII, PCI and credentials, and shows what it found.

This guide takes you from a machine with nothing installed to the app running in New Relic. Do the **Check** after each step before moving on. For what the app does and how it works, see [README.md](README.md).

## What you need

| You need | Why |
| --- | --- |
| A computer with Terminal (macOS or Linux) or PowerShell (Windows) | To run the commands |
| A GitHub account invited to the private `ol1000/nr-apps` repository | To get the code |
| A New Relic **user API key** | To register and publish the app (`nr1` uses it) |
| Permission to query the accounts you want scanned | The scanner is read-only and lists the accounts you can see. |
| Write access to the account's NerdStorage | Optional. It saves the last scan, history and ignore list. Without it, they stay in your browser. |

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
cd nr-apps/nerdpacks/sensitive-data-scanner
npm install
```

The repository is private: ask the owner (`ol1000`) to invite your GitHub username, and sign in with a personal access token or SSH key.

**Check:** `npm install` finishes without errors and `ls` shows `nr1.json`.

## 4. Configuration

Nothing to edit. The app lists the accounts you can access and has no account IDs in the code.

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

Open the URL it prints (it ends in `?nerdpacks=local`) and find **Sensitive Data Scanner** under **Apps**. Stop with Ctrl+C.

## 7. Publish and subscribe

```bash
nr1 nerdpack:publish --profile=<profile>
nr1 subscription:set -c STABLE --profile=<profile>
```

Increase `version` in `package.json` before every publish, or the publish is rejected. Subscribe each account that should see the app.

**Check:** in New Relic, open **Apps** and click **Sensitive Data Scanner**. It may take a minute to appear.

## 8. First use

Pick an account, open **Data sources** and choose what to scan (start with Logs only on a large account), choose a window (1 hour is a good start) and press **Scan**. Progress, elapsed time and an estimate are shown, and **Stop** keeps partial results.

**Check:** findings appear ranked by severity with KPI tiles above. Hover a tile to see what it found. A clean result does not prove the account has no sensitive data, because a sample window is scanned.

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
| Scan seems stuck | Large tables take longer. Check the elapsed time and the Now: label, or press Stop and scan fewer sources. |
| Query timeouts in Coverage | A heavy type. The scan splits and retries; a shorter window helps. |
| Nothing saved between visits | NerdStorage is not writable for your role, so results fall back to browser storage. |
| Publish fails with 403 | The id was generated without `--profile`, or under a different region. Run step 5 again with the right profile |
| Publish says the version exists | Increase `version` in `package.json` |
| App does not appear under Apps | The account is not subscribed. Run `nr1 subscription:set -c STABLE --profile=<profile>` |
| `nr1: command not found` | Reopen the terminal after installing, or check that npm's global bin folder is on your PATH |
| Clone fails with 404 or permission denied | Your GitHub account has not been invited to `ol1000/nr-apps`, or you are not signed in |
