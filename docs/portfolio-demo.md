# SmartFarm AI portfolio demo

Use a dedicated greenhouse and a demo account that can edit thresholds and run AI analyses. The smoke script restores the temperature rule after the run. It leaves the test telemetry, resolved alert, and successful analysis in that greenhouse so they can be shown during a walkthrough.

## Launch the local release rehearsal

Start the existing local Supabase stack with Realtime and apply all migrations. Set up the local workspace credentials and restricted ingestion role as described in the [README](../README.md). The Docker setup reads those local files, creates a loopback deployment configuration and TLS certificate, and preserves files already present.

```sh
node tools/setup-local-deploy.mjs
docker compose --env-file infra/deploy/.env -f infra/deploy/compose.yml -f infra/deploy/compose.smoke.yml up -d --build --wait
npm run build:contracts
```

Build with the Pages-style base path and the local API origin. In PowerShell, run:

```powershell
$env:VITE_API_BASE_URL = "http://localhost:8080"
npm run build -w @smartfarm/web -- --base=/SmartFarmAI/
npm run preview -w @smartfarm/web -- --base=/SmartFarmAI/
```

The smoke override explicitly uses a simulated OpenAI transport and marks the returned model as `local-smoke-simulated`. For a local run with real OpenAI, put the project key and model in `infra/deploy/.env.api` and start Compose with only `compose.yml`.

## Run the demo

On Windows, the smoke script uses installed Microsoft Edge if available. For other environments, run `npx playwright-core install chromium` or set `SMOKE_BROWSER_EXECUTABLE`. In a separate PowerShell terminal, run:

```powershell
$env:SMOKE_AI_MODE = "simulated"
npm run test:deployment
```

For the deployed site, set these environment variables using credentials for the isolated portfolio greenhouse, and set `SMOKE_AI_MODE=live`.

| Variable                                     | Value                                        |
| -------------------------------------------- | -------------------------------------------- |
| `SMOKE_SITE_URL`                             | Published Pages URL with its repository path |
| `SMOKE_EMAIL`, `SMOKE_PASSWORD`              | Demo owner or operator login                 |
| `SMOKE_GREENHOUSE`, `SMOKE_DEVICE_NAME`      | Names displayed in the dashboard             |
| `SMOKE_MQTT_URL`                             | TLS broker URL                               |
| `SMOKE_MQTT_USERNAME`, `SMOKE_MQTT_PASSWORD` | Registered device identity and password      |
| `SMOKE_MQTT_CA_FILE`                         | CA file for private broker certificates      |

The smoke script checks these steps in the browser:

1. Save a 30 °C upper limit with a three-second breach duration and a two-degree recovery margin.
2. Publish two earlier samples through the simulator so AI has observations in different hours. The simulator then sends a fresh heartbeat and a 33 °C reading. The dashboard updates and the device shows **Online**.
3. Publish 34 °C after the breach duration. Verify that just one temperature alert opens. Acknowledge it, publish 27 °C, and verify that the alert moves to **Resolved**.
4. Run **AI Assistant**. Verify a recommendation shows supporting evidence and a saved report appears in **Analysis history**.

Wait at least 30 seconds between analyses on the same greenhouse. The application allows five provider attempts per greenhouse per rolling hour. If a run times out, check the worker's broker subscription, the greenhouse and device names, the API origin, and the AI mode.
