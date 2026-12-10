# Install: Sensitive Data Scanner

Needs Node.js 16 or later and the New Relic One CLI (`nr1`). The app only reads data, so no ingest keys are needed beyond your normal New Relic login.

## 1. Set up the CLI profile

```
npm install -g @newrelic/nr1
nr1 profiles:add --name <profile> --api-key <USER_API_KEY> --region <US|EU>
nr1 profiles:default --name <profile>
```

Use the region the account lives in (EU accounts need `EU`).

## 2. Get the code

```
git clone https://github.com/ol1000/nr-apps.git
cd nr-apps/nerdpacks/sensitive-data-scanner
npm install
npm test
```

No account IDs need editing. The app lists the accounts you can see.

## 3. Give the nerdpack its own id

The id in `nr1.json` belongs to the original author's organisation. Generate a new one for yours:

```
nr1 nerdpack:uuid -gf --profile=<profile>
```

## 4. Try it locally (optional)

```
npm start
```

Open the URL it prints (with `?nerdpacks=local`) and find **Sensitive Data Scanner** in the apps catalogue.

## 5. Publish and deploy

```
nr1 nerdpack:publish --profile=<profile>
nr1 nerdpack:deploy -c STABLE --profile=<profile>
nr1 nerdpack:subscribe -c STABLE --profile=<profile>
```

Bump `version` in `package.json` before each publish. If your CLI version has no `nerdpack:subscribe`, use `nr1 subscription:set -c STABLE --profile=<profile>` instead. Subscribe each account that should see the app.

## 6. First scan

1. Open the app and pick an account.
2. Choose **Data sources** (start with Logs only on a large account).
3. Choose a window (1 hour is a good start) and press **Scan**.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Scan seems stuck | Large tables take longer. Check the ETA and the "Now:" label, or press Stop and scan fewer sources. |
| Query timeouts in Coverage | Heavy type. The scan splits and retries; a shorter window helps. |
| Nothing saved between visits | NerdStorage unavailable for your role; results fall back to browser storage. |
| `RLIKE` too long error | Do not edit patterns beyond 256 characters. |
