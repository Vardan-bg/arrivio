# Production-like local rehearsal

This document describes the local production plane used to verify the deployable
build without touching real hosting, DNS, TLS or payment credentials. It is a
**verification harness**, not a production server.

Status: implemented and exercised on Windows against the local Docker Supabase
stack. No real deployment was performed. For the **development build** on a real
host (phone dev client + browser), see [`DEV_HOST.md`](./DEV_HOST.md).

## What is simulated

| Production URL            | Local target                              | Purpose                                  |
| ------------------------- | ----------------------------------------- | ---------------------------------------- |
| `https://attnd.io`        | `dist/` via the HTTPS proxy               | public SSG pages + SPA shell             |
| `https://www.attnd.io`    | same                                      | canonical host alias                     |
| `https://api.attnd.io`    | Fastify on `127.0.0.1:3001`               | API + `/ws` WebSocket                    |
| `https://supabase.attnd.io` | local Supabase Kong on `127.0.0.1:54321` | PostgREST, Storage, GoTrue admin         |
| `http://<same host>`      | 301 to HTTPS                              | redirect behavior                        |

All hostnames resolve to `127.0.0.1` through a marked Windows hosts block and
use a private CA trusted only by the current Windows user. The app therefore
loads the real HTTPS origin, not `localhost:port`.

While `npm run dev:host:tls` is active it deliberately takes over
`127.0.0.1:443` to serve the **Metro dev build** at `attnd.io`; the
production-like static proxy must be stopped for that (the dev command does it).
Run `npm run dev:host:stop` and then `npm run prodlike:serve` to put the static
export back at `attnd.io`. See [`DEV_HOST.md`](./DEV_HOST.md).

The proxy implements the hosting contract from `docs/DEPLOYMENT.md`: static
files win, a request with no matching file receives `app-shell.html` with HTTP
200 and `noindex,follow`, the legacy `/browse/org/:id` alias returns 301, and
`/.well-known/apple-app-site-association` is served as `application/json`.

## Prerequisites

- Windows 10/11 with PowerShell 5.1 and the ability to approve a UAC prompt.
- Docker Desktop and `supabase start` (local DB/Auth/Storage).
- Node.js 22+.
- No other process on ports 80/443 (Stop any IIS/other dev proxy first).

## One-time local setup

```powershell
# 1. Private CA + certificate for attnd.io, www, api and supabase hosts.
npm run prodlike:certs

# 2. Add the marked block to C:\Windows\System32\drivers\etc\hosts (UAC).
npm run prodlike:hosts

# 3. Create the local rehearsal overrides (both are gitignored).
#    Copy the templates and fill the local Supabase URL/keys:
#      .env.production.example          -> .env.production.local
#      backend/.env.production.example  -> backend/.env.production.local
```

The rehearsal overrides are not production values. Use the local values printed
by `supabase status`:

- `EXPO_PUBLIC_SITE_URL=https://attnd.io`
- `EXPO_PUBLIC_API_URL=https://api.attnd.io`
- `EXPO_PUBLIC_SUPABASE_URL=https://supabase.attnd.io`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY=<local anon/publishable key>`
- `EXPO_PUBLIC_PAYMENT_PROVIDER=vpos-live` (the client value; the backend runs
  `PAYMENT_PROVIDER=disabled` for free-only in the rehearsal)

Backend rehearsal overlay (`backend/.env.production.local`):

- `NODE_ENV=production`, `PORT=3001`, `HOST=127.0.0.1`
- `PUBLIC_API_URL=https://api.attnd.io`
- `APP_WEB_URL=https://attnd.io`
- `CORS_ORIGIN=https://attnd.io,https://www.attnd.io`
- `TRUST_PROXY=1` (the rehearsal edge is one proxy hop; required in production)
- `BODY_LIMIT_BYTES=1048576`
- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`
- local `SUPABASE_JWT_SECRET` / `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_URL=https://supabase.attnd.io`, empty `SUPABASE_JWKS_URL`
- `PAYMENT_PROVIDER=disabled`, `AMERIA_TEST_OVERRIDE=false`
- `EMAIL_PROVIDER=none` (no external mail in the rehearsal)
- `PUSH_PROVIDER=noop`, `JOB_SCOPE=default`
- stable `ATTENDANCE_ENCRYPTION_KEY`
- `DISCOVERY_DEPLOY_ENABLED=false`

The backend needs the private CA for Node's HTTPS fetches:

```powershell
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path .tmp/production-like/tls/ca.pem).Path
```

`npm run prodlike:backend` sets this automatically when the file exists.

## Environment separation

The deployable build and the production backend never read developer env files:

- `npm run build:web:prod` loads **only** `.env.production` and
  `.env.production.local` (plus the process environment) and runs `expo export`
  with `EXPO_NO_DOTENV=1`. `.env` and `.env.local` are ignored.
- In `NODE_ENV=production` the backend loads **only**
  `.env.production.local` (or an explicit `ENV_FILE`). It never reads `.env`
  or `.env.local`. Precedence is: injected environment > production file.
- `resolveApiUrl` has no localhost fallback: a missing `EXPO_PUBLIC_API_URL`
  fails instead of silently calling a developer machine. `.env.example` remains
  the development template; `.env.production.example` is the production one.

The client build refuses (before exporting) a missing/HTTP/localhost/private/
Tailscale origin, a missing anon key, the `mock` payment provider, a shared API
and site host, or a path prefix on an origin. The backend refuses to start in
production with dev origins, wildcard CORS, `PAYMENT_PROVIDER=mock`,
`AMERIA_TEST_OVERRIDE=true`, the Resend sandbox redirect, a missing encryption
key, a non-HTTPS `SUPABASE_URL`, an enabled discovery worker without a public
site origin, an unset/`true` `TRUST_PROXY` (rate limits key on the client IP),
or a missing `SENTRY_DSN` (production must report errors). It also refuses if
`.env.local` ever participates. For a local rehearsal without a Sentry project,
use a syntactically valid placeholder DSN; it will not deliver events. Monitor
`https://<api>/health` (DB readiness) and `/health/live` (process only).

## Build and run

```powershell
# Terminal 1: local data plane
supabase start

# Terminal 2: backend (compiled production mode)
npm --prefix backend run build
npm run prodlike:backend

# Terminal 3: HTTPS edge / static site
npm run prodlike:serve

# Build the deployable artifact (can be done before starting the proxy; the SEO
# postbuild fetches Supabase over the HTTPS origin, so the proxy must be up).
npm run build:web:prod
```

To validate only the environment, without exporting:

```powershell
npm run prodlike:check
```

`build:web:prod` (like `build:web`) first runs `knowledge:check`. On a shared
worktree with unreviewed product edits it stops before exporting; run
`node scripts/build-web-production.mjs` directly only for a local rehearsal of
such a tree, and complete the knowledge review before committing/deploying.

The export refuses to ship developer-only hosts. It scans the artifact for the
dev origins present in `.env`/`.env.local` and for private URLs in HTML/JSON/XML.
JavaScript bundles are checked for the configured dev origins only, because
libraries legitimately contain internal constants such as GoTrue's
`http://localhost:9999`.

## Local run evidence (2026-10-31)

- `node scripts/build-web-production.mjs` exported 40 locales / 1162 URLs /
  2120 files; the post-export scan found no developer-only hosts in HTML/data.
- Re-run 2026-11-01 after the launch-readiness fixes: Client 160 Jest suites /
  934 tests passed; `tsc --noEmit` passed; ESLint reported 0 errors (8 existing
  warnings). Backend 1065 passed / 13 skipped. The export figures above are from
  the 2026-10-31 run; the full export was not repeated on 2026-11-01.
- `knowledge:check` was blocked by reviews for other concurrently edited product
  guides; complete those reviews (and rebuild the bundle) before a deployable
  commit. A rehearsal build can be run directly with
  `node scripts/build-web-production.mjs` while those edits are in progress.

## Verified scenarios

Performed against the local production plane:

- Public home, browse/category, organization, queue, event, features and news
  pages load as prerendered HTML with `lang`/`dir`, self canonical and hreflang.
- Direct load and refresh of a private route (owner manage, admin dashboard)
  returns the shell with `noindex,follow`; the client renders after auth.
- Anonymous access to a private route redirects to sign-in with a redirect
  parameter; sign-in returns to the app.
- Booking: service -> date -> slot -> confirmation (ticket number, waiting
  status, confirmation code) and cancel.
- Attendance: RSVP -> registration confirmation with QR/recovery code and cancel.
- Admin dashboard, users/queues/subscriptions/health data and org review render.
- WebSocket `/ws` through the HTTPS proxy: subscribe -> booking insert signal ->
  cancel; sign-in token accepted.
- Storage through the proxy: upload, public read and delete of a cover object.
- Static host contract: `/` shell, unknown path shell 200, SSG page 200,
  `/en/browse/org/:id` 301, HTTP -> HTTPS 301, AASA `application/json`.
- SEO: `robots.txt`, sitemap index + per-locale sitemaps, hreflang alternates,
  JSON-LD/FAQ, Spanish and RTL Arabic pages.
- CORS: `Origin: https://attnd.io` is allowed; an unknown origin receives no
  `Access-Control-Allow-Origin`.
- Security headers: `dist/_headers` is written by the SEO post-build step and
  served by the rehearsal edge; HTML has HSTS, CSP, `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and COOP. API
  responses carry the JSON CSP plus the same base headers and `Cache-Control:
  no-store` on auth/account/invitation/registration paths.
- Abuse limits: a login burst returns `429` with `Retry-After`; guest RSVP and
  invitation redemption are limited per identity and per IP; failed logins are
  audited with an email hash only (no password, token or query string).
- No `pc.tail...`, `localhost:port` or other dev origins in the exported HTML;
  stored Storage URLs are normalized to `https://supabase.attnd.io`.

## Known findings and limits

- **Crisp is configured on both host imitations.** The production-like backend
  deliberately reads only `.env.production.local`; the local imitation has the
  workspace `CRISP_*` block copied from `backend/.env.local` (the committed
  template keeps placeholders). With the keys present, the chat settings,
  `/language`, `/identity` and `/context` return 200 and the chat window opens.
  Real bot replies still depend on the admin master switch. Re-copy the block
  if `.env.production.local` is regenerated from the template.
- **Supabase image transformations** (`/storage/v1/render/image/...`, used for
  1200x630 OG crops) are disabled in the local stack and are a **Supabase Pro**
  feature on hosted. The object URL works. Before launch, either enable image
  transformations on the hosted plan or change `ogImageUrl` to use object URLs
  (then OG dimensions become unknown).
- Real email delivery, push, Ameria live checkout, APNs/FCM, universal links,
  hosting/CDN rules, DNS/TLS, backups and a production Supabase migration replay
  cannot be proven locally. They remain deployment tasks (see
  `docs/DEPLOYMENT.md` and `docs/LAUNCH_READINESS_TASKS.md`).
- The local edge is HTTP/1.1 with no compression, caching policy tuning or rate
  limiting. Do not treat its performance as production performance.
- The private CA is trusted only by the current Windows user. Browsers may need
  a restart after `prodlike:certs`; Node processes need `NODE_EXTRA_CA_CERTS`.

## Replacing rehearsal values with production

No application code changes are required:

1. Create `.env.production.local` (or CI variables) with the real
   `EXPO_PUBLIC_SITE_URL`, `EXPO_PUBLIC_API_URL`, Supabase project URL and anon
   key, and `vpos-live` (the backend may run `PAYMENT_PROVIDER=disabled`).
2. Create the backend production environment from
   `backend/.env.production.example`: real database (session mode), JWT/service
   keys, stable encryption key, Resend verified sender, CORS origins, Ameria
   credentials or `PAYMENT_PROVIDER=disabled`, `SENTRY_DSN`/`SENTRY_RELEASE`,
   any `HEARTBEAT_URL_*` monitors, and `JOB_SCOPE=default`.
3. Run `npm run build:web:prod` on a machine with no `.env.local` influence
   (it is ignored regardless), then deploy the complete `dist/` atomically.
4. Start the backend with `NODE_ENV=production` and either the injected
   environment or `ENV_FILE=/path/to/production.env`; never ship `.env` or
   `.env.local`.
5. Remove the rehearsal hosts block and certificates:
   `npm run prodlike:hosts:off` and `npm run prodlike:certs:off`.
6. Verify the real `https://api.attnd.io/health`, WebSocket, sign-in, booking,
   RSVP, admin, sitemap and a real email recipient. Check that the hosted
   Supabase plan supports every Storage feature the build uses. Send one
   deliberate test error to both Sentry projects (wrong environment/release is a
   failure) and confirm a stopped worker trips its heartbeat.

## Teardown

```powershell
# Ctrl+C the proxy and backend processes first.
npm run prodlike:hosts:off
npm run prodlike:certs:off
supabase stop            # optional
```

The hosts script removes only its marked block and leaves the pre-change backup
in `.tmp/production-like/hosts.backup`. The certificate script removes the
trusted CA and generated `.pfx`/`.pem` files from the current user store.
