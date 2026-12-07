# attnd.io

Cross-platform queue / event-booking / attendance app. One codebase (Expo Router:
iOS + Android + Web). International from day one (i18n, multi-region).

- **Frontend** — Expo Router (React Native + React Native Web), TypeScript strict.
- **Backend** — Node.js / Fastify 5 → PostgreSQL (Supabase-hosted), own package under `backend/`.

---

## Versions

| | Version |
|---|---|
| Node.js | ≥ 22 (tested on 24.11.1) |
| npm | 11.x (frontend) |
| pnpm | latest (backend) |
| Expo SDK | 57 (`expo ~57.0.31`) |
| React | 19.2.3 |
| React Native | 0.86.3 |
| Expo Router | ~57.0.29 |
| TypeScript | ~6.0.3 (strict) |
| Fastify | ^5.4 (backend) |
| PostgreSQL | Supabase-hosted |

> Frontend uses **npm** (`package-lock.json`); backend uses **pnpm** (`backend/pnpm-lock.yaml`).

---

## Project layout

```
src/            Expo Router app (screens in src/app, components, lib/api, i18n)
assets/         images, sounds
e2e/            Playwright web e2e specs
backend/        Fastify API (src/, tests/, Dockerfile)
supabase/       SQL migrations
app.json        Expo config (scheme: attndio, EAS projectId)
eas.json        EAS build profiles (development / preview / production)
```

---

## Quickstart (local dev)

Pick the data plane once per session, then start both processes in two terminals:

```bash
npm run env:local        # client + backend -> local Docker Supabase + local JWT secret
npm run backend:dev      # terminal 1: Fastify on :3000 (tsx watch)
npm start                # terminal 2: Metro on :8081 (Expo Go)
```

- The switch only writes env files. Every start script runs `env:check` first and
  **refuses to boot on a mixed plane** — a backend on the local JWT secret issues
  tokens hosted PostgREST rejects (401 on every read), and vice versa.
  `npm run env:status` prints the resolved values.
- **Env is decided by the switch, not by the start command.** `npm start` = Expo
  Go, `npm run start:client` = development build (`expo start --dev-client`),
  `npm run web` = web, `npm run android` / `npm run ios` = Metro + open.
- Physical device: re-switch with a reachable host (`npm run env:lan`, or
  `node scripts/switch-env.mjs local <host>` for Tailscale / the emulator's
  `10.0.2.2`), then `npm start`.
- No local stack? `npm run env:hosted` points both sides at the hosted project.

---

## Dev build on real hosts (browser + phone)

Use this when you want the **Metro dev build** (hot reload) at `attnd.io` in the
browser and on the phone, instead of `localhost:8081`.

One-time prerequisites: Docker Desktop, `supabase start`, Tailscale on the PC
and phone. If you have not used the host imitation before, run
`npm run prodlike:certs` and `npm run prodlike:hosts` once (UAC) so
`attnd.io`/`api.attnd.io` map to this PC and the browser trusts the local CA.

```powershell
npm run env:local       # local data plane (backend/.env.local)
npm run dev:host:tls    # dev backend + Metro + HTTPS edge; prints URLs and a QR
```

Open:

- **Browser:** `https://attnd.io/en` — this is the **dev** build while
  `dev:host:tls` is running (the production-like static proxy is stopped).
- **Phone browser:** `https://pc.tail45dfdb.ts.net/en` (Tailscale).
- **Phone app:** a development build, then scan the QR printed by the command
  (or use the printed `exp+attndio://…` URL). Expo Go can use the HTTP profile
  `npm run dev:host` at `exp://pc.tail45dfdb.ts.net:8092`, but native Crisp
  requires a development build.

Both browser and phone use the **same** Metro/backend/local Supabase. The dev
proxy routes `/api` and `/ws` to Fastify, `/rest`, `/storage`, `/auth` and
`/realtime` to local Supabase, and everything else to Metro. The app resolves
API/Supabase from the page origin on dev web; the native app uses the Tailscale
host. No duplicate Metro is needed.

```powershell
npm run dev:host:stop   # stop dev backend/Metro/HTTPS edge (does not restart prod-like)
npm run prodlike:backend
npm run prodlike:serve  # after dev:host:stop, switch attnd.io back to the static build
```

`scripts/restart-attndio.ps1` (no arguments) now starts the same real-host dev
stack as `npm run dev:host:tls`; use `-RealHost:$false` for the old
localhost-only restart panel.

The generated env files `.env.development.local` and
`backend/.env.development.local` are gitignored. Full details and
troubleshooting: [`docs/DEV_HOST.md`](docs/DEV_HOST.md).

---

## 1. Frontend

### Install

```bash
npm install
```

### Environment

Copy the example and fill in values:

```bash
cp .env.example .env
```

Frontend env vars (`EXPO_PUBLIC_*` are embedded in the client bundle — never put secrets here):

| Var | Meaning |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (public) |
| `EXPO_PUBLIC_API_URL` | Backend base URL, e.g. `http://localhost:3000` |
| `EXPO_PUBLIC_PAYMENT_PROVIDER` | `mock` \| `vpos-test` \| `vpos-live` |
| `EXPO_PUBLIC_SITE_URL` | Public origin of the web build — baked into canonical/og:url/hreflang, the sitemaps and `robots.txt`, and used by native builds to reach the `/geo/ip-region` Pages Function. `npm run build:web` **refuses** a localhost/missing value; set `SEO_ALLOW_DEV_SITE_URL=1` for a local preview export |
| `SEO_ALLOW_DEV_SITE_URL` | `1` opts a local preview export out of the origin guard above |

Build-time-only (read by `app.config.js`, never in the JS bundle):

| Var | Meaning |
|---|---|
| `GOOGLE_MAPS_API_KEY` | Google Maps SDK key for the native map picker (Android required, iOS only if the Google provider is used). Restrict it by package + SHA-1 in Google Cloud. Android also requires `GOOGLE_MAPS_BILLING_ENABLED=true` and Cloud Billing on the key's project (attndio uses a separate `attndio-maps` project so Firebase can stay on Spark); false uses the country/city picker |

### Run

| Command | What it does |
|---|---|
| `npm start` | Metro for **Expo Go** (`expo start --go`) → prints `exp://<LAN-IP>:8081` |
| `npm run start:client` | Metro for a **development build** (`expo start --dev-client`) |
| `npm run web` | Web app at `http://localhost:8081` |
| `npm run android` | Metro + open Android (`expo start --android`); add `-- --go` to force Expo Go |
| `npm run ios` | Metro + open iOS simulator |
| `npm start -- --port 8081` | Custom port |

Force the LAN host if Metro shows `localhost` (physical device):

```powershell
$env:REACT_NATIVE_PACKAGER_HOSTNAME="192.168.10.14"
npm start
```

While the CLI is running, press **`s`** to switch between Expo Go and the dev build.

### Expo Go vs development build

| Client on phone | `npm start` (`--go`) | `npm run start:client` (`--dev-client`) | Push notifications |
|---|---|---|---|
| Expo Go | ✅ | ❌ | ❌ |
| Development build | ❌ | ✅ | ✅ |

- Expo Go is limited to JS/UI work.
- **Remote push does not work in Expo Go** (removed in SDK 53) — it needs a development build + a physical device.
- `expo-dev-client` is installed, so a **no-flag** `expo start` would auto-select dev-client; use `npm start` (which passes `--go`) for Expo Go.

---

## 2. Backend

### Install

```bash
cd backend
pnpm install
```

### Environment

```bash
cp backend/.env.example backend/.env
```

Key backend-only vars (never ship to the client):

| Var | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection (service-level; backend bypasses RLS and enforces authz itself). Must use Direct Connection/Session Pooler on port `5432`, not the Transaction Pooler (`6543`) — `LISTEN/NOTIFY` needs a persistent session |
| `SUPABASE_JWT_SECRET` | Supabase JWT secret (verifies user tokens) |
| `AUTH_JWT_SECRET` | Signs app-issued tokens (defaults to `SUPABASE_JWT_SECRET`) |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | GoTrue admin API (monitor accounts) |
| `PUBLIC_API_URL` / `CORS_ORIGIN` / `APP_WEB_URL` | Redirect + CORS config |
| `EMAIL_PROVIDER` | `none` \| `resend` |
| `PUSH_PROVIDER` | `noop` \| `expo` |
| `REMINDER_OFFSETS_MINUTES` | Booking reminder offsets (default `60,30,10`) |
| `AMERIA_VPOS_*` | Ameria vPOS merchant creds (backend-only) |

See `backend/.env.example` for the full annotated list.

### Run

```bash
pnpm dev        # tsx watch (hot reload) on PORT=3000
pnpm build      # tsc → dist/
pnpm start      # node dist/server.js
pnpm typecheck  # tsc --noEmit
pnpm test       # vitest (unit + integration, local Docker DB)
```

From the repo root: `npm run backend:dev` / `backend:build` / `backend:start`.
`dev` and `start` run `env:check` first, so a mixed data plane fails the boot.

Health check: `GET http://localhost:3000/health`.

### Docker

```bash
docker build -t attndio-backend backend
docker run --env-file backend/.env -p 3000:3000 attndio-backend
```

---

## 3. Build & install (Android / iOS) via EAS

One-time setup:

```bash
npx eas-cli login      # log in with your Expo account
npx eas-cli init       # links the project, writes extra.eas.projectId into app.json
```

Build profiles are in `eas.json`.

### Android (no Apple account needed)

```bash
npx eas-cli build --profile development --platform android   # dev client, APK
```

- First run offers to generate an Android keystore → accept (stored on Expo's servers).
- When done, EAS gives a URL/QR. Open it on the phone, download the **APK**, allow "install unknown apps", install.
- Then run `npm run start:client` and open the installed **attnd.io** app.

Other profiles:

```bash
npx eas-cli build --profile preview     --platform android   # internal preview APK
npx eas-cli build --profile production  --platform android   # store build (AAB)
```

### iOS

Requires an **Apple Developer account** ($99/yr) for a physical device. The `development`
profile builds for the **simulator** only (no Apple account, but **no push**).

```bash
npx eas-cli build --profile development --platform ios       # simulator build
```

For a real iPhone, register the device UDID when EAS prompts and build with a device
profile (adjust `eas.json` / add a `device` profile).

### Local native builds (alternative to EAS)

Needs Android Studio/SDK + JDK (Android) or Xcode (iOS):

```bash
npx expo run:android
npx expo run:ios
```

### Rebuild rule

Any change to native code or native dependencies (adding/removing a package like
`expo-audio`, `expo-notifications`, permissions) requires a **new development build** —
JS-only changes do not.

---

## 4. Testing & quality

| Command | Scope |
|---|---|
| `npm run test:all` | **The gate before pushing** — typecheck → lint → client jest → backend vitest |
| `npm run check` | typecheck + lint + client jest (what the pre-commit hook runs) |
| `npm test` | Frontend unit/component (Jest + jest-expo) |
| `npm run test:e2e` | Web e2e (Playwright; starts `npm run web`) |
| `npm run lint` | ESLint (expo) |
| `npx tsc --noEmit` | Frontend typecheck |
| `npm run build:web` | **Developer preview** export: client-plane preflight, clean export, static web export + SEO step (per-locale HTML, `app-shell.html`, sitemaps, `robots.txt`). Follows `.env.local`, so it is not a deployable artifact. **Refuses** to run with a localhost/missing `EXPO_PUBLIC_SITE_URL` — see §1 Environment and `docs/DEPLOYMENT.md` |
| `npm run build:web:prod` | **Deployable** web export: loads only `.env.production*`, exports with `EXPO_NO_DOTENV=1`, generates SEO/CSP from the same environment, and rejects private origins |
| `cd backend && pnpm test` | Backend unit + integration tests (Vitest, local Docker DB) |
| `npm --prefix backend run test:unit` | Backend unit tests with mocked dependencies; no database access |

Jest scans `src/`, uses up to four workers, and keeps compiled dependencies in
the gitignored `.tmp/jest/` cache across commands. Its 15-second test limit allows
React Native's initial render on a cold cache under parallel load. Passing tests
finish as soon as their assertions complete.

Backend integration tests use **local Docker Postgres** (`npm run env:local`
with the local stack running). Files stay isolated and serial because some
tests share locale rows and storage manifests. `createUser` inserts a fresh
fixture with a pregenerated password hash; `fixtureToken` reuses its signed token.
Auth tests use `registerUser` and `login` to exercise the real endpoints and real
bcrypt at its minimum cost of 4. Other environments keep cost 10. Unit tests mock
database, provider configuration, and external HTTP dependencies where relevant.

---

## 5. Notes & gotchas

- **Route trees:** `src/app/[locale]/**` is the **public, anonymous, prerendered** tree
  (home, browse, org, queue, event, features); `src/app/[locale]/(app)/**` is the gated
  app. The exported HTML for a public page comes from that page's **SSG preview branch**
  (`if (!entity && publicEntity)`) — anything only in the interactive branch (links,
  metadata) will NOT be in the HTML a crawler sees.
- **Web deployment is hybrid SSG + SPA shell:** public pages keep prerendered HTML;
  private/action routes are served from `dist/app-shell.html` when no file exists.
  Hosts must serve static files first and rewrite only misses to the shell (200).
  See `docs/DEPLOYMENT.md` for Cloudflare Pages, Netlify, Vercel, 404 and caching
  rules. Do not route frontend traffic through Fastify.
- **Publishing translations is not an SEO deploy:** the UI language becomes live
  from the Storage manifest, but sitemap/hreflang/canonical pages update only on
  the next `npm run build:web` (or the future CI deploy hook). A runtime-only
  language uses the noindex shell until then.

- **Payments:** ticket money is informational only — the customer pays the organizer at the
  venue. Platform revenue = account subscriptions. The Ameria vPOS flow is used only for
  subscription checkout (and is frozen for tickets).
- **Push:** `PUSH_PROVIDER=expo` sends via the Expo Push API (no APNs/FCM keys needed);
  `noop` logs and marks sent. SMS/WhatsApp are no-op stubs until a provider is chosen.
- **Audio:** uses `expo-audio` (SDK 57). `expo-av` is deprecated/unsupported on SDK 57 and
  was removed — do not re-add it.
- **Lockfile:** keep `package-lock.json` committed. Regenerating it on Windows can drop
  optional peer deps (`@emnapi/*`), which breaks EAS's `npm ci`; `@emnapi/core` and
  `@emnapi/runtime` are pinned in `devDependencies` to prevent this.
- **Timezone:** per-queue timezone for analytics/aggregation is tracked as task **I12**
  (`queues.timezone`); aggregation is currently UTC.

Brand/domain and native build setup: [docs/REBRAND.md](docs/REBRAND.md).
