# Deploy SmartFarm AI

## Free portfolio showcase

Preview the static site locally in PowerShell from the repository root.

```powershell
npm run build:contracts
$env:VITE_PORTFOLIO_DEMO = 'true'
npm run build -w @smartfarm/web -- --base=/SmartFarmAI/
Remove-Item Env:VITE_PORTFOLIO_DEMO
npm run preview -w @smartfarm/web -- --base=/SmartFarmAI/
```

Open http://localhost:5173/SmartFarmAI/ or run `npm run test:portfolio` in a second terminal. The smoke test uses Edge by default. Set `BROWSER_CHANNEL=chrome` to use Chrome.

Run **Deploy dashboard to GitHub Pages** in Actions with the default **portfolio** mode. The build serves sample telemetry, an interactive alert scenario, charts, and deterministic example answers based on the selected scenario directly from GitHub Pages. It needs no Docker containers, Supabase credentials, or OpenAI key. The application code and hosted Supabase setup remain available for a future live deployment.

For local preview without Docker, set `VITE_PORTFOLIO_DEMO=true` in your shell and run `npm run dev:web`. The remainder of this guide covers the **live** mode.

Use **GitHub Pages** for the compiled React dashboard and **hosted Supabase** for Auth, PostgreSQL, and Realtime. Run the Express API, persistent MQTT subscriber, and Mosquitto on an always-on Docker host. GitHub Pages serves static assets. Supabase Edge Functions have bounded execution time, so the MQTT subscriber remains a separate process. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages), [Supabase Edge Function limits](https://supabase.com/docs/guides/functions/limits).

## 1. Set up hosted Supabase

1. Create a Supabase project. Keep the Data API and Realtime available, and set the Auth Site URL to your GitHub Pages URL, including the repository path. Disable public signups if this is an invite-only portfolio demo.
2. Link the CLI and apply the versioned migrations. Use this command against the intended project. The public demo uses its own accounts and greenhouse, so omit the local seed.

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push --remote
   ```

3. In Supabase Auth, provision a demo user with a unique password. Copy its user UUID. Run the following once in the Supabase SQL Editor with that UUID to create a dedicated greenhouse compatible with the broker ACL.

   ```sql
   with greenhouse as (
     insert into public.greenhouses (name, timezone)
     values ('Portfolio Greenhouse', 'UTC') returning id
   ), member as (
     insert into public.greenhouse_members (greenhouse_id, user_id, role)
     select id, 'REPLACE-WITH-AUTH-USER-UUID'::uuid, 'owner' from greenhouse
   )
   insert into public.devices (greenhouse_id, mqtt_identity, name)
   select id, 'north-01', 'Portfolio sensor' from greenhouse;
   ```

4. Connect as the database administrator with `psql`, use `\password smartfarm_ingestion` to set a unique password, and run `alter role smartfarm_ingestion login;`. Use this role for the worker connection. Use the project's direct connection on a compatible host or a Supabase session pooler connection with its required username format. Use TLS with certificate verification and URL-encode the password. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres).
5. Keep the project URL and publishable key for the frontend. Set a Supabase secret key and OpenAI project key on the backend host. The OpenAI model must support Responses Structured Outputs. The API example uses `gpt-6.1-terra`.

## 2. Deploy the backend and broker

1. Put this checkout on the Docker host. Point your API and MQTT DNS names to that host. Allow inbound TCP 80 and 443 for the API proxy and TCP 8883 for TLS MQTT when devices connect over the internet.
2. In `infra/deploy`, copy `deploy.env.example` to `.env`, `api.env.example` to `.env.api`, and `worker.env.example` to `.env.worker`. Copy `infra/mosquitto/.env.example` to `infra/deploy/.env.broker`. Set the actual origins, URLs, and credentials in those ignored files. Set `CORS_ORIGIN` to the Pages **origin**, such as `https://your-account.github.io`, without the repository path. Match the worker MQTT password to the broker worker password.
3. Put the broker's server certificate chain and private key at `infra/deploy/secrets/mqtt/server.pem` and `server-key.pem`. Put the trusted CA bundle at `ca.pem`. With a private CA, set `MQTT_CA_FILE=/run/mqtt-ca.pem` in `.env.worker` and supply the public CA to devices. Use a certificate whose SAN includes the MQTT DNS name and set `MQTT_TLS_HOSTNAME` to that name. Restart Mosquitto after rotating its TLS files.
4. Start the stack. Caddy obtains the API's HTTPS certificate when DNS and inbound ports are ready. Mosquitto persists its MQTT sessions and queues in a named volume. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https).

   ```sh
   docker compose --env-file infra/deploy/.env -f infra/deploy/compose.yml up -d --build --wait
   curl -f https://api.example.com/api/health
   ```

Check `docker compose --env-file infra/deploy/.env -f infra/deploy/compose.yml logs worker` for `Ingestion MQTT subscriptions ready`.

## 3. Publish the frontend to GitHub Pages

1. Push this checkout to your GitHub repository. Enable **Settings → Pages → Source → GitHub Actions**.
2. Add three **Actions repository variables** under **Settings → Secrets and variables → Actions → Variables**.

   | Variable                        | Value                                                     |
   | ------------------------------- | --------------------------------------------------------- |
   | `VITE_API_BASE_URL`             | HTTPS API origin, for example `https://api.example.com`   |
   | `VITE_SUPABASE_URL`             | Hosted Supabase HTTPS origin                              |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key beginning with `sb_publishable_` |

3. Run **Deploy dashboard to GitHub Pages** from the Actions tab on the default branch and choose **live**. The workflow uses the configured Pages path for Vite assets and uploads only `apps/web/dist`. Open the Pages URL from the deployment job. [GitHub Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

Keep database logins, Supabase secret keys, OpenAI keys, and broker passwords on their respective hosts. The Pages bundle contains only public configuration. Continue with the [portfolio demo](portfolio-demo.md).
