# Install: CI/CD Optimization

CI/CD Optimization shows which repositories have slow or flaky CI/CD pipelines, from GitLab OpenTelemetry pipeline spans.

This guide takes you from a machine with nothing installed to the app running in New Relic. Do the **Check** after each step before moving on. For what the app does and how it works, see [README.md](README.md).

## What you need

| You need | Why |
| --- | --- |
| A computer with Terminal (macOS or Linux) or PowerShell (Windows) | To run the commands |
| A GitHub account invited to the private `ol1000/nr-apps` repository | To get the code |
| A New Relic **user API key** | To register and publish the app (`nr1` uses it) |
| GitLab sending OpenTelemetry pipeline spans to New Relic | The app reads `Span` events with `cicd.pipeline.run.id`, `cicd.pipeline.result`, `service.name`, `gitlab.pipeline.source`, `vcs.ref.head.name` and `duration.ms`. |
| The ID of the account that receives those spans | You put it in one file in step 4. |
| Permission to query that account | Needed to read spans. |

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
cd nr-apps/nerdpacks/cicd-optimization
npm install
```

The repository is private: ask the owner (`ol1000`) to invite your GitHub username, and sign in with a personal access token or SSH key.

**Check:** `npm install` finishes without errors and `ls` shows `nr1.json`.

## 4. Point it at your account

Open `nerdlets/cicd-explorer-nerdlet/lib/queries.js` and change two things:

1. `ACCOUNT_ID` to the account that holds your GitLab spans. It is currently a demo account.
2. `DATA_FILTER = "demo.batch = 'clean'"` limits results to a replayed demo dataset. Set it to an empty filter, or remove it from the `where` list in `buildGroupQuery`, to see real data.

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

Open the URL it prints (it ends in `?nerdpacks=local`) and find **CI/CD Optimization** under **Apps**. Stop with Ctrl+C.

## 7. Publish and subscribe

```bash
nr1 nerdpack:publish --profile=<profile>
nr1 subscription:set -c STABLE --profile=<profile>
```

Increase `version` in `package.json` before every publish, or the publish is rejected. Subscribe each account that should see the app.

**Check:** in New Relic, open **Apps** and click **CI/CD Optimization**. It may take a minute to appear.

## 8. First use

The app follows the platform time picker at the top. Choose the last 7 days, then group by Repository. You should see executions, failures, median duration and a Change column against the previous period. Use **Columns** to add failure rate and p95.

**Check:** the table lists your repositories. If it is empty, run `SELECT count(*) FROM Span WHERE cicd.pipeline.run.id IS NOT NULL SINCE 7 days ago` in the query builder against the account you configured.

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
| Table is empty | Wrong `ACCOUNT_ID`, the demo filter is still in place, or GitLab is not sending spans with the attributes above. |
| Works in one region only | The account ID is hard-coded, so each region needs its own edit and publish. |
| Only default branches show | The Branch filter defaults to main, master, develop, development and qa. Switch it to All or Others. |
| Publish fails with 403 | The id was generated without `--profile`, or under a different region. Run step 5 again with the right profile |
| Publish says the version exists | Increase `version` in `package.json` |
| App does not appear under Apps | The account is not subscribed. Run `nr1 subscription:set -c STABLE --profile=<profile>` |
| `nr1: command not found` | Reopen the terminal after installing, or check that npm's global bin folder is on your PATH |
| Clone fails with 404 or permission denied | Your GitHub account has not been invited to `ol1000/nr-apps`, or you are not signed in |
