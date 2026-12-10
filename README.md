# RescueSwarm AI

RescueSwarm AI is an exercise platform for coordinating emergency relief in a fictional Hyderabad flood. It links requests, available supplies, vehicles, weather observations, and road constraints in one workspace.

## Problem and solution

A disruption can invalidate a delivery plan while crews are still reviewing it. Responders need to see which requests remain unmet, which vehicles and supplies are available, and which routes have changed. RescueSwarm maintains those records in Supabase, generates revised proposals from current inputs, and gives administrators a separate approval and dispatch workflow.

## Key features

- A map-first Command Center with connection status, alerts, affected areas and the approval queue.
- Leaflet maps with OpenStreetMap attribution, clustered incident markers, approximate exercise boundaries, asset search, fullscreen, and selectable closures, candidate routes and saved mission paths. Route details compare the current estimate with a simulated baseline before reported closures.
- An agent network that shows actual recorded decisions, execution timestamps and durations, and structured outputs on demand. The network remains visible in offline mode with no recorded executions.
- Request and mission detail drawers, a searchable warehouse stock ledger, a connected vehicle register, and a map alongside the simulator’s event controls and before-and-after metrics.
- Relief request intake, inventory and fleet management, and resource reservation and release.
- Six planning agents with timestamped decisions, Gemini structured output, and deterministic fallback.
- Six isolated disaster scenarios with timeline comparisons, metrics, and a confirmed reset.
- Administrator and operator access enforced in PostgreSQL through Supabase Auth and row-level policies.

## Architecture

```mermaid
flowchart LR
  UI[React workspace] <-->|Auth, scoped reads, Realtime| DB[(Supabase PostgreSQL)]
  DB -->|Durable job queue| Worker[Node agent worker]
  Worker --> Inputs[Weather, Inventory, Fleet, Priority]
  Inputs --> Route[Route agent and Dijkstra]
  Inputs --> Coordinator[Relief Coordination agent]
  Route --> Coordinator
  Worker <-->|Structured decisions| Gemini[Gemini API]
  Coordinator -->|Proposal and decisions| DB
  UI -->|Approval and dispatch| DB
  Weather[Node weather service] <-->|Conditions and alerts| OpenWeather
  Weather -->|Timestamped observations| DB
```

Weather, Inventory, Fleet, and Priority evaluate the same scoped planning snapshot. Route uses simulated road constraints and shared Dijkstra logic. Relief Coordination combines feasible options. Approval rechecks current inventory, vehicle availability, and the exact route before reserving stock. Starting dispatch is a separate administrator action.

**Stack** — React, TypeScript, Vite, Tailwind CSS, React Router, Recharts, Leaflet, Node.js, Supabase PostgreSQL/Auth/Realtime, Google Gen AI SDK, and OpenWeather.

## Installation

Use Node.js 22.15 or later. Run from the project directory.

```powershell
cd rescue-swarm-ai
npm ci
npm run dev
```

The browser-only demo works with both public Supabase settings empty. It keeps demonstration requests in local browser storage.

## Configuration reference

| Variable | Where it belongs | Purpose |
| --- | --- | --- |
| `VITE_APP_NAME` | Browser build | Optional UI title |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser build | Set together to enable database mode |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Agent and weather hosts | Server database and auth access |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Agent host | Optional model access and override. A blank key selects fallback mode. |
| `OPENWEATHER_API_KEY`, `OPENWEATHER_ONE_CALL_ALERTS` | Weather host | Current weather access and optional subscribed alert feed |
| `WEATHER_HOST`, `WEATHER_PORT`, `PORT` | Weather host | Bind address and port. `WEATHER_PORT` takes precedence over the platform-provided `PORT`. |
| `WEATHER_PROXY_TARGET` | Local Vite process | Optional local weather proxy destination |
| `WEATHER_SERVICE_ORIGIN` | Vercel function environment | Origin of the hosted HTTPS weather service |

The frontend build only exposes the three listed public fields. Keep production secrets in your hosting platform’s private environment settings.

Copy `.env.example` to `.env.local` to override the application name or connect Supabase.

| Workspace | Route |
| --- | --- |
| Command Center | `/` |
| Disaster Map | `/disaster-map` |
| Relief Requests | `/relief-requests` |
| Inventory Management | `/inventory` |
| Fleet Management | `/fleet` |
| AI Agent Control Center | `/ai-agents` |
| Relief Operations | `/relief-operations` |
| Disaster Simulator | `/disaster-simulator` |

`src/app` defines routes, `src/layout` owns navigation and the responsive shell, `src/components` holds shared UI, `src/config` holds navigation and environment settings, and `src/features` holds the workspaces.

All operational data belongs to a fictional Hyderabad flood exercise. The Leaflet map uses local schematic geometry and the simulator uses predefined multipliers. With both Supabase settings blank, the original offline demo remains available and new requests stay in the current browser. In database mode, requests are shared through Supabase. Offline requests are stored separately and are never uploaded automatically. The AI activity views show only recorded worker executions.

## Configure Supabase

1. Create a Supabase project with the Data API enabled for the `public` schema. Copy the project reference, project URL, and **publishable** key from the project dashboard. The key starts with `sb_publishable_`.
2. From the `rescue-swarm-ai` directory, authenticate the CLI, link the project, and apply the migrations in order. Use the new project's database password if the CLI prompts for it.

   ```powershell
   if (-not (Test-Path supabase/config.toml)) { npx supabase init }
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

   The [schema migration](supabase/migrations/20261210000100_response_schema.sql) creates the nine tables, constraints, RLS policies, and private Realtime channel support. The [seed migration](supabase/migrations/20261210000200_hyderabad_exercise.sql) inserts three Hyderabad zones, two warehouses, five vehicles, four stock lines, and related requests, routes, deliveries, alerts, and scripted logs. Seed data is applied once as part of the migrations.

   The [agent migration](supabase/migrations/20261210000300_agent_orchestration.sql) adds the durable queue, simulated conditions, capacity and route fields, execution audit fields, and approval workflow. Apply it before deploying the updated frontend and worker.

   The [weather and routing migration](supabase/migrations/20261210000400_weather_routing.sql) adds private OpenWeather observations, warehouse coordinates, simulated road graphs, and database validation of each approved path.

   The [disaster simulation migration](supabase/migrations/20261210000500_disaster_simulation.sql) adds administrator-owned exercises, timeline snapshots, and transactional event and reset operations. Apply it before running the updated frontend, agent worker, or weather service.

   The [audit migration](supabase/migrations/20261210000600_audit_hardening.sql) adds scoped dashboard and agent snapshot reads, protects request timestamps and worker leases, and rejects out-of-order weather updates.

3. In Supabase Authentication, enable the Email provider. Under **Authentication → Users**, add and confirm one user for each role you want to test. Disable public signups for an invite-only project. Copy each user's UUID and assign its role in the dashboard SQL Editor as a project administrator:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
       || jsonb_build_object('rescueswarm_role', 'admin')
   where id = 'PASTE_ADMIN_USER_UUID_HERE'::uuid;

   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
       || jsonb_build_object('rescueswarm_role', 'operator')
   where id = 'PASTE_OPERATOR_USER_UUID_HERE'::uuid;
   ```

   Administrators have CRUD access to all nine tables through **Data administration**. Operators can view shared exercise records and create pending requests in active zones. Accounts without a workspace role have no access to exercise records. Assign roles before signing in, or sign out and back in after a role changes to get fresh JWT claims.

4. Create `.env.local` inside `rescue-swarm-ai` and restart Vite. Keep database passwords, personal access tokens, and service-role or secret API keys out of frontend environment files.

   ```dotenv
   VITE_APP_NAME=RescueSwarm AI
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
   ```

   ```powershell
   npm install
   npm run dev
   ```

5. Sign in and confirm that the Command Center shows **11,680 affected people**, **3 active zones**, **2 available vehicles**, and **2 pending requests**. Submit a simulated request and verify that it appears in Relief Requests after a reload. For a Realtime check, open a second signed-in window, update an inventory record in **Data administration**, and confirm the supply chart updates in the other window. Changes send an empty notification over an authorized private channel, then the app rereads records through RLS. The app retries reads when Realtime reports a disruption.

Supabase references for [migrations](https://supabase.com/docs/guides/deployment/database-migrations), [API keys](https://supabase.com/docs/guides/getting-started/api-keys), and [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization).

## Start the agent worker

Run from the `rescue-swarm-ai` directory after applying all migrations. Use Node.js 22.15 or newer.

```powershell
if (-not (Test-Path .env.server)) { Copy-Item .env.server.example .env.server }
```

Set the project URL and the server-only Supabase secret in `.env.server`. Obtain the Gemini API key from Google AI Studio if you want Gemini generation. An empty Gemini key enables deterministic planning from the same database records. To choose another supported model, update `GEMINI_MODEL`.

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=sb_secret_YOUR_KEY
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
```

```powershell
npm run agents
```

Keep this worker running in a separate process from Vite. For deployment, configure the same variables in the private environment of an always-on Node worker. Store the frontend publishable key in `.env.local` and the worker secrets in `.env.server` or the host's secret store. `npm run agents -- --once` drains currently queued work and exits. `npm run test:agents` runs the deterministic and structured-model regression tests.

### Exercise workflow

1. Open **AI Agent Control Center**, then select **Run AI Agents** or submit a request. The database queues pending requests for active zones with no active delivery. The seeded Amberpet medical request should produce a proposal for seven medical kits via the clinic approach if its ambulance and stock are still available.
2. Inspect the proposed warehouse, stock allocation, vehicle, and route. Expand **Agent decisions** to see execution timestamps and explanations. Weather, Inventory, Fleet, and Priority run concurrently, Route checks the Weather output, and Relief Coordination joins all eligible alternatives. Gemini chooses only among validated candidates. Missing inputs, invalid model responses, and API failures fall back to deterministic rules or yield an unfulfilled result when no complete assignment is possible.
3. As an admin, select **Review for approval** and confirm. PostgreSQL checks that the proposal is current and atomically revalidates the request, route, inventory, and vehicle capacity before reserving resources and creating a planned delivery. Select **Start dispatch** separately to move an approved delivery to In progress. These actions update exercise records.
4. In **Simulated weather and road conditions**, choose Amberpet and add `amberpet-clinic-road` to the blocked segments before dispatch. The planned assignment is cancelled, the reservation is released, and the worker proposes a detour for fresh approval. Also blocking `malakpet-high-road-detour` makes the clinic corridor unavailable. An underway delivery that encounters a changed route is flagged for dispatcher review.

Each proposal covers one full request with one vehicle and one warehouse. Stock demand uses exercise rules: two water bottles per person, one food kit per person, one medical kit per ten people rounded up, or one shelter kit per four people rounded up. Evacuation uses passenger capacity. Dijkstra minimizes estimated travel time across the remaining directed segments after applying simulated closures and standing-water limits. The coordinator considers travel time, distance, and vehicle proximity across feasible assignments. Approvals resolve competing proposals against current resources.

Gemini reference: [Google Gen AI SDK and Gemini API](https://ai.google.dev/gemini-api/docs).

## Enable OpenWeather

After applying the migrations, extend `.env.server` with these settings. OpenWeather One Call 3.0 alert access depends on your OpenWeather subscription. Leave the alert setting false when you have only Current Weather access.

```dotenv
OPENWEATHER_API_KEY=YOUR_OPENWEATHER_API_KEY
OPENWEATHER_ONE_CALL_ALERTS=false
WEATHER_HOST=127.0.0.1
WEATHER_PORT=8788
```

```powershell
npm run weather
```

The service polls active zones every five minutes. Vite proxies `/api/weather` to `http://127.0.0.1:8788` in development. If you change the port, set `WEATHER_PROXY_TARGET` in the Vite process to the new server origin. For production, reverse-proxy same-origin `/api/weather` to the private weather service and forward the Authorization header. A workspace user can retrieve persisted observations with `GET /api/weather` or request a rate-limited refresh with `POST /api/weather`. Keep OpenWeather credentials in the server environment.

The dashboard labels weather older than one hour as stale. The Weather Agent falls back to simulated observations when fresh OpenWeather data is unavailable. Material risk or alert changes queue new proposals. New severe readings or alerts hold pre-dispatch deliveries for review and release their reservations. Road eligibility comes from the simulated network and conditions, and the map and worker share the route calculator. The OpenStreetMap raster basemap provides geographic context and falls back to a schematic if tiles fail. Distances, travel times, closures, warehouse locations, and vehicle positions belong to the exercise.

Provider references for [OpenWeather current conditions](https://openweathermap.org/api/current), [One Call 3.0 alerts](https://openweathermap.org/api/one-call-3), and [OpenStreetMap tile usage](https://operations.osmfoundation.org/policies/tiles/).

## Run the interactive disaster simulation

After `npx supabase db push`, restart the frontend and `npm run agents`. Sign in as an administrator, go to **Disaster Simulator**, and select **Start simulation**. The exercise starts with its own Amberpet request, two depots, three vehicles, stock, and a road network. The existing rainfall calculator also remains available.

The amber workspace banner identifies the exercise. Command Center, Disaster Map, Relief Requests, Inventory, Fleet, Relief Operations, and AI Agent Control Center use exercise records while the banner is visible. Use **Return to operational workspace** to switch views. Reopen your saved exercise from the simulator. The OpenWeather service polls operational zones, and the exercise uses simulated observations.

| Event | Exercise action |
| --- | --- |
| Flash Flood | Enter the affected population. The event creates a Musi flood zone, a water request, and an evacuation request. |
| Road Blockage | Select the exercise Amberpet zone and block `amberpet-clinic-road`. The worker can plan a detour while it remains feasible. |
| Road Reopening | Reopen the segment. An affected planned assignment returns for fresh review and the worker can propose the restored path. |
| Vehicle Breakdown | Approve a proposal first, then select its assigned vehicle. The vehicle goes into maintenance and the request returns for a replacement plan. |
| Warehouse Shortage | Select the exercise Malakpet medical-kit stock and reduce it to zero. If available, the Uppal reserve depot can supply the request. |
| Medical Emergency | Enter the patient count and select a zone. The critical request takes priority and lower-priority planned medical deliveries from that zone return for review. |

The timeline compares plans as they were recorded immediately before each event and immediately before the next event. The latest event compares against current data. The simulator displays completed worker decisions and tracks delivered requests, people on pending requests, average open-plan ETA, and requests with distinct proposed paths. Approve revised plans in **AI Agent Control Center** before choosing dispatch.

**Reset simulation** asks for confirmation and atomically replaces only the selected administrator’s exercise records, including its timeline, with the Amberpet baseline. The operational seed and other administrators’ exercises are outside the reset scope.

## Verification

```powershell
npm run lint
npm test
npm run typecheck
npm run build
npm audit
```

The database suite runs the actual migrations against isolated PostgreSQL using PGlite. It models Supabase session claims and Realtime authorization locally. SDK and provider tests use fixtures so they can run without secrets. Use a staging Supabase project and authorized API credentials for hosted smoke testing.

## Judge demonstration

Allow about six minutes. Before presenting, apply the migrations to your dedicated database, sign in as a confirmed administrator, and run `npm run dev`, `npm run agents`, and `npm run weather` in separate terminals. Check the dashboard for a fresh **Live · OpenWeather** reading and the Agent Control Center for a completed run. If Gemini access is unavailable, disclose **Deterministic fallback** before the demonstration. With Supabase unavailable, use the offline screens and explain that the connected simulation and approval steps require a database.

| Time | Show |
| --- | --- |
| 0:00–0:45 | Open the Command Center and explain the six-agent workflow. Open the Disaster Map and toggle zones, depots, vehicles, and routes. Call out the simulated markers and live weather source separately. |
| 0:45–2:00 | Start an isolated exercise under **Disaster Simulator**. Open **Relief Requests** and submit a critical medical request for 30 people in Amberpet. In **AI Agent Control Center**, expand its six recorded decisions and show the proposed inventory, vehicle, path, and ETA. |
| 2:00–3:00 | Approve the critical proposal, show the reservation in Inventory Management, and start simulated dispatch. The workflow never dispatches automatically. |
| 3:00–4:30 | Apply **Vehicle Breakdown** to the assigned vehicle. Show the simulator’s before/after plans and the Fleet Maintenance status. The replacement remains a proposal until approved. Approve it, then dispatch and mark it delivered. |
| 4:30–6:00 | Apply **Road Blockage** and **Road Reopening** to `amberpet-clinic-road` for a pending request. Show how the map and new proposals change as each run finishes. Review the timeline and use **Reset simulation** to restore just the exercise. |

The Amberpet baseline is a separate 65-person request that should propose seven medical kits when the seeded resources are available. The new 30-person request proposes three. A breakdown after dispatch keeps the first cargo debit because the exercise has no cargo recovery step.

## Deploy the frontend to Vercel

1. Import the standalone RescueSwarm repository into Vercel. Set **Root Directory** to the repository root (`.`), **Framework Preset** to Vite, and **Node.js Version** to 22.x. [vercel.json](vercel.json) runs `npm ci` and `npm run build`, publishes `dist`, and preserves the API route alongside SPA deep links.
2. Apply all six migrations and create confirmed admin and operator users for each connected Supabase environment. Set the Supabase Auth Site URL to the production application URL. Allow only your chosen preview URLs if you use email-based redirects. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
3. Enter these variables under **Settings → Environment Variables**. Use the staging project and weather service for Preview, and the production equivalents for Production. Redeploy after changing a variable.

   | Vercel variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | The Supabase Project URL, such as `https://YOUR_PROJECT_REF.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | The matching Supabase **publishable** key |
   | `VITE_APP_NAME` | Optional. Defaults to RescueSwarm AI. |
   | `WEATHER_SERVICE_ORIGIN` | The trusted weather service HTTPS origin, with no path or query. Required for the Vercel weather API. |

4. Deploy the two background services below. Keep `SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`, and `OPENWEATHER_API_KEY` in their respective service environments.
5. On the Vercel preview, open a deep link directly and sign in as admin and operator. Confirm the operator cannot approve a plan, the worker completes a new request with six execution records, weather shows a fresh OpenWeather observation, and the admin can approve, dispatch, and mark delivery complete. Trigger a scenario, verify revised plans require approval, and reset the exercise. A direct unauthenticated GET to `/api/weather` should return JSON with HTTP 401.

See [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) and [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js).

### Deploy the persistent worker and weather service

For example, use Render with two always-on services connected to the same repository and branch. Keep the root at `.`, choose the Node runtime, and set `NODE_VERSION=22.x` for both services. Use a service plan that stays running so queued jobs and scheduled weather updates continue when no browser is open.

| Setting | AI worker | Weather backend |
| --- | --- | --- |
| Service type | Background Worker | Web Service |
| Build command | `npm ci --omit=dev` | `npm ci --omit=dev` |
| Start command | `npm run agents` | `npm run weather` |
| Health check path | No HTTP listener | `/healthz` |
| Private environment | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash` | `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OPENWEATHER_API_KEY`, `OPENWEATHER_ONE_CALL_ALERTS=false`, `WEATHER_HOST=0.0.0.0` |

Apply migrations before starting either service. The weather service uses Render’s provided `PORT` when `WEATHER_PORT` is unset. Copy its published HTTPS origin into Vercel. `/healthz` reports process liveness. Verify provider connectivity by refreshing weather while signed in and checking the observation timestamp. For the worker, queue a new request and inspect its six recorded executions. A worker startup message alone only confirms that the process started. A blank Gemini key deliberately enables deterministic fallback.

See [Render Background Workers](https://render.com/docs/background-workers), [Render Web Services](https://render.com/docs/web-services), and [Render Node.js versions](https://render.com/docs/node-version).

## Publish to GitHub

Use a new, empty GitHub repository for RescueSwarm AI. Run these commands from the RescueSwarm directory. Confirm that the repository root printed by Git ends in `rescue-swarm-ai` before staging any files.

```powershell
git rev-parse --show-toplevel
git status --short
git check-ignore .env.local .env.server node_modules/ dist/ tmp/ temp/ local.tmp private.pem
git add --dry-run --all
git add --all
git diff --cached --name-status
git commit -m "Finalize RescueSwarm AI hackathon project"
git branch -M main
git remote add origin https://github.com/YOUR_ACCOUNT/rescue-swarm-ai.git
git push -u origin main
```

Inspect the staged list before committing. Publish the source, templates, and migrations. Environment values, dependencies, and built output stay local. GitHub Actions runs lint, automated tests, and a production build.

## Known limitations

- The Hyderabad incidents, closures, vehicle locations, and delivery times are fictional or simulated. Live weather and the basemap provide context. Operational decisions require a verified road and fleet data source.
- One proposal covers one request, one vehicle, and one warehouse. Multi-stop scheduling, split deliveries, live vehicle telemetry, and live road verification are outside the current workflow.
- Dashboard snapshots contain the authorized exercise dataset and are intended for demonstration-scale usage. Load and multi-user stress testing are needed before larger deployments.
- OpenWeather alerts depend on the configured subscription. Provider quotas and connectivity can delay updates. The planner can continue with deterministic rules when Gemini is unavailable.
- Hosted Supabase, authorized live provider calls, and an actual Vercel preview require separately configured environments.
