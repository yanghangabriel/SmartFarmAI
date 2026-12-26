# SmartFarm AI

SmartFarm AI is a greenhouse monitoring platform. It shows live and historical MQTT readings, device status, Recharts analytics, and greenhouse alerts, with access controlled by Supabase Auth and PostgreSQL.

## Deployment and demo

- [Open the interactive GitHub Pages showcase](https://yanghangabriel.github.io/SmartFarmAI/)
- [Deploy to GitHub Pages and hosted Supabase](docs/deployment.md)
- [Run the repeatable portfolio demo and smoke test](docs/portfolio-demo.md)

## Local development

Use Node.js 24 LTS and npm 10 or later. Node.js 22.13+ is also supported within the Node.js 22 release line.

```sh
npm ci
npx supabase start -x storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
npx supabase migration up
npx supabase status
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

With Docker running, copy the local API URL and **publishable** key from the CLI status into the two workspace environment files. Uncomment the Supabase lines in each file and use the variable names shown there. Then run:

```sh
npm run dev
```

Open [the dashboard](http://localhost:5173) or [the health endpoint](http://127.0.0.1:3000/api/health). Use `npm run dev:web` and `npm run dev:api` to run them separately. Restart the development command after changing shared contracts so it rebuilds the workspace package.

The health endpoint and app shell work without Supabase environment variables. Use a literal HTTP(S) origin for `CORS_ORIGIN` and update it if the dashboard is served from a different origin. The frontend exposes the API origin and Supabase public configuration through an explicit allowlist. Local environment files are ignored by Git.

### Live telemetry

1. Copy the environment templates in `infra/mosquitto`, `apps/ingestion`, and `tools/simulator` to `.env` in their respective directories. Set distinct broker passwords. In the worker and simulator files, use the passwords configured for their respective broker usernames.
2. Provision the local PostgreSQL login with `docker exec -it supabase_db_smartfarm-ai psql -U postgres -d postgres`. Run `\password smartfarm_ingestion` to set a password, then run `alter role smartfarm_ingestion login;` and exit with `\q`. Use that account in `INGESTION_DATABASE_URL` and URL-encode its password if needed. The migration gives this role execute access to two ingestion functions.
3. Start the broker, then run the worker and simulator in separate terminals.

```sh
docker compose --env-file infra/mosquitto/.env -f infra/mosquitto/compose.yaml up -d
npm run dev:ingestion
npm run simulate
```

Sign in as a North Greenhouse user to watch `north-01` report readings. Use `npm run simulate -- --once` for a single sample and heartbeat. Switch the simulator username and password to `south-01` to publish to the other greenhouse.

- Devices publish versioned JSON to `smartfarm/v1/devices/{identity}/telemetry` and `smartfarm/v1/devices/{identity}/status` at QoS 1. Telemetry carries a UUID and observation time. Heartbeats carry their send time. Passwords and broker ACLs restrict device publishes to their topics. The local broker listens on loopback. Use TLS for remote MQTT connections.
- The worker writes a sample and its latest snapshot in one database transaction before acknowledging MQTT delivery. Duplicate IDs leave the stored sample unchanged. Delayed readings are stored in history and the latest snapshot keeps the newest observation. Invalid messages are logged and acknowledged so they do not block the queue.
- When a database write fails, the worker disconnects without acknowledging the packet. Mosquitto redelivers it when the worker resumes its persistent session. The local broker retains sessions for up to one day and queues up to 1,000 messages or 2 MB per client, whichever limit comes first.
- The dashboard refetches its snapshot on authorized Supabase Realtime events and after reconnection, with a 15-second polling fallback. An enabled device goes offline after 30 seconds without a fresh heartbeat. Readings become stale after 60 seconds based on their observation time.

### Demo accounts

The local seed creates these accounts with the shared demo password `SmartFarmDemo!2026`. Seed data is intended for local development and testing.

| Email                              | Greenhouse       | Role     |
| ---------------------------------- | ---------------- | -------- |
| `owner.north@smartfarm.example`    | North Greenhouse | Owner    |
| `operator.north@smartfarm.example` | North Greenhouse | Operator |
| `viewer.north@smartfarm.example`   | North Greenhouse | Viewer   |
| `owner.south@smartfarm.example`    | South Greenhouse | Owner    |

The local Auth configuration uses provisioned accounts with self-signup disabled. Each role can view its own greenhouse and readings. Owners and operators can rename their greenhouse. RLS and column grants enforce these permissions on the database.

### Sensor history, analytics, and devices

- **Sensor history** filters by observation date and device. The UI uses UTC calendar days and includes the full **Through** day. The API includes `from` and excludes `to`. Results are ordered by observation time and reading ID so pagination handles timestamp ties.
- **Analytics** shows the number of readings and the average temperature, humidity, soil moisture, and light intensity per UTC hour or day. Empty buckets contribute zero readings and leave gaps in the averages. History and daily analytics accept up to 90 days. Hourly analytics accepts up to 31 days.
- **Devices** lets owners and operators register a device, edit its display name, and enable or disable telemetry. Viewers can see the device list. MQTT identities are fixed after registration so readings and existing broker credentials stay linked to the same device. Configure new MQTT credentials and ACLs in the broker.

### Thresholds and in-app alerts

- In **Settings**, owners and operators can enable rules for temperature, humidity, soil moisture, and light. Set one or both limits, a breach duration, and a recovery margin. Rules start disabled. Viewers can read the settings.
- An alert opens after consecutive fresh readings stay beyond the same limit for the configured duration. A gap longer than 30 seconds restarts the timer. Backfilled, duplicate, and future-dated readings do not affect alert state. A zero duration applies the threshold on the first fresh breach.
- **Alerts** shows active and resolved incidents. Owners and operators can acknowledge an active alert. Acknowledgment records the user and time while the alert stays active. A fresh reading that returns inside the configured recovery margin resolves it. A rule change clears pending breaches and closes its active alerts with a rule-change reason.

### AI Farming Assistant

Set `SUPABASE_SECRET_KEY`, `OPENAI_API_KEY`, and `OPENAI_MODEL` in `apps/api/.env`. The Supabase secret can be copied from the local CLI status. Use an OpenAI project key with access to the configured Responses API model. The example uses `gpt-6.1-terra`. Keep both keys in the API workspace. `OPENAI_TIMEOUT_MS` defaults to 20 seconds.

Owners and operators can run an analysis from **AI Assistant**. It uses the last 24 hours and requires at least three readings across two hourly buckets. A sparse window is reported immediately without calling the provider or adding a history item. The request sends hourly aggregates and enabled thresholds, and each recommendation references verified evidence from that window. Recommendations are advisory.

The most recent 20 completed analyses are available to greenhouse members. A greenhouse can make one provider attempt every 30 seconds and five per rolling hour. Timeouts and unusable provider responses show a retryable error and stay out of analysis history.

| Route                                | Purpose                                            |
| ------------------------------------ | -------------------------------------------------- |
| `GET /api/greenhouses/:id/analyses`  | Read completed analysis history                    |
| `POST /api/greenhouses/:id/analyses` | Analyze a 24-hour window or report sparse coverage |

### API

| Route                                | Purpose                                                              |
| ------------------------------------ | -------------------------------------------------------------------- |
| `GET /api/health`                    | Public liveness check                                                |
| `GET /api/greenhouses`               | Greenhouses and roles for the signed-in user                         |
| `GET /api/greenhouses/:id/dashboard` | Greenhouse and devices with each device’s latest reading, if present |
| `PATCH /api/greenhouses/:id`         | Rename with a JSON body containing `name`                            |

Additional greenhouse routes use the same access token.

| Route                                          | Purpose                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /api/greenhouses/:id/readings`            | Filter with `from`, `to`, and optional `deviceId`. Pass `beforeObservedAt` and `beforeId` from `nextCursor` to advance. |
| `GET /api/greenhouses/:id/analytics`           | Filter with `from`, `to`, optional `deviceId`, and `bucket=day` or `bucket=hour`.                                       |
| `GET /api/greenhouses/:id/devices`             | List greenhouse devices                                                                                                 |
| `POST /api/greenhouses/:id/devices`            | Register with `name`, `mqttIdentity`, and optional `enabled`                                                            |
| `PATCH /api/greenhouses/:id/devices/:deviceId` | Update `name`, `enabled`, or both                                                                                       |

Greenhouse routes require a Supabase access token in the `Authorization: Bearer <token>` header. Greenhouses outside the caller's memberships return HTTP 404. Viewers attempting to rename their greenhouse or change its devices receive HTTP 403. Registering a duplicate MQTT identity returns HTTP 409.

| Route                                                   | Purpose                                                                           |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /api/greenhouses/:id/thresholds`                   | List the greenhouse threshold rules                                               |
| `PUT /api/greenhouses/:id/thresholds/:metric`           | Save `enabled`, `lowerBound`, `upperBound`, `breachSeconds`, and `recoveryMargin` |
| `GET /api/greenhouses/:id/alerts`                       | List the most recent 100 alerts in the `active` or `resolved` state               |
| `POST /api/greenhouses/:id/alerts/:alertId/acknowledge` | Acknowledge an active alert. Retrying preserves the first acknowledgment.         |

## Checks and build

```sh
npm run typecheck
npm run lint
npm run format:check
npm run build
npm run test:stage2
npm run test:stage3
npm run test:stage4
npm run test:stage5
npm run test:stage6
npm run start:api
```

Run the Stage 2 integration tests against the running local Supabase stack with the demo seed loaded. The tests use real Auth sessions and exercise both Express and the Supabase Data API, including denied cross-greenhouse reads and writes. To preview the compiled dashboard while the API runs, use `npm run preview -w @smartfarm/web`.

Run the Stage 3 test with Mosquitto and local Supabase running, and stop the regular ingestion worker and simulator first. The test runs a worker, publishes to the seeded South device, and interrupts that worker’s database connection. It verifies broker redelivery, stored history, and the latest snapshot using the seeded South account.

The Stage 4 test runs against the same local Supabase stack with all migrations applied. It creates and removes isolated fixtures to verify date boundaries, stable pagination, known chart totals, and device permissions through both the API and Supabase.

The Stage 5 test uses the local ingestion login from `apps/ingestion/.env` to write readings through the same database function as the MQTT worker. It verifies sustained breaches, acknowledgment, recovery, and settings permissions with isolated local fixtures.

The Stage 6 tests use the local Supabase secret and ingestion login with isolated fixtures. They run the OpenAI SDK against a simulated transport. An OpenAI key is needed only to call the live provider from the app.

## Workspaces

- `apps/web` contains the React application, Tailwind setup, and dashboard health check.
- `apps/api` contains environment validation, the Express app, and the HTTP server entry point.
- `apps/ingestion` consumes MQTT messages and persists validated readings and heartbeats.
- `packages/contracts` contains shared API types, runtime schemas, and route constants.
- `tools/simulator` publishes telemetry on a configured demo device identity.
