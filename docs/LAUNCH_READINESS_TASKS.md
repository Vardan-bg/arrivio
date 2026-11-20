# Launch readiness tasks (production go-live)

Status as of **2026-11-07**: a production plane exists: Cloudflare Pages serves
`attnd.io`, the Servitro VPS serves `api.attnd.io`, and the dedicated Supabase
project `fyzchsflflierppheiix` has 82 migrations. Administrator login and Crisp
live replies/human handoff are verified. UptimeRobot Free checks the site and API
every five minutes; the working mailbox received a test alert. Encrypted R2 backup
automation and capacity/recovery verification are documented in
[PRODUCTION_BACKUPS.md](PRODUCTION_BACKUPS.md). Keep the unproven acceptance items
below open; this status is not a claim that every go-live gate has passed.

This file is the **go-live backlog**. Each task is sized for one session and is
self-contained. Do one task per session; do not combine tasks. The product
backlog (calendar, attendance growth, personal queues, tech-debt polish) stays in
`TASKS.md` and is not repeated here.

## How to use

Start a new session with:

> Read `docs/LAUNCH_READINESS_TASKS.md` and do **O<N>** only. Follow the
> acceptance criteria, run the relevant tests, update the task status, and do not
> expand scope.

Shared constraints:

- Never commit secrets, production passwords, service keys, or `google-services.json`.
- Production values come from the host/CI secret store, not from a committed file.
- `.env.local` must not exist on a production build/run machine.
- `npm run test:all` is the full gate; at minimum run the tests covering the files
  you touch before committing.
- Product changes require the support-knowledge impact review (`npm run
knowledge:check`, then update/review affected guides and `npm run
knowledge:build` in the same commit).
- Do not deploy from a dirty tree. Current tree has an uncommitted admin
  payment-country slice and `main` is ahead of `origin/main`.

## Task index

| ID  | Task                                                      | Blocks                     |
| --- | --------------------------------------------------------- | -------------------------- |
| O1  | Public origin, DNS, TLS, email DNS                        | Everything public          |
| O2  | Production Supabase project + data plane                  | Backend, web, auth         |
| O3  | Clean-room migration replay + tenant/RLS proof            | Go-live confidence         |
| O4  | Production env inventory + fail-closed guards             | Safe deploy                |
| O5  | Backend production hosting                                | API, realtime, webhooks    |
| O6  | Scheduler/worker deployment mode                          | Reminders, offers, imports |
| O7  | Payment availability + mock guard                         | Subscriptions              |
| O8  | Transactional email production                            | Confirmations/reminders    |
| O9  | Legal pages + store links                                 | Public launch, stores      |
| O10 | Account lifecycle (deletion, password reset, consent)     | Public launch, stores      |
| O11 | Auth/API security hardening                               | Public signups             |
| O12 | Observability, backups, restore drill                     | Operations                 |
| O13 | CI: manual first, then minimal automation                 | Release safety             |
| O14 | Web hosting + static/SEO contract                         | Public site                |
| O15 | Deep links + `.well-known` production proof               | Native links               |
| O16 | Expo SDK 57 tooling/dependency upgrade                    | Native builds              |
| O17 | Native production build, device matrix, store listing     | Native launch              |
| O18 | E2E expansion for critical flows                          | Release confidence         |
| O19 | PWA de-scope                                              | Docs honesty               |
| O20 | First admin bootstrap + production smoke + support config | Admin/support              |

---

## O1 — Public origin, DNS, TLS, email DNS

**Goal:** make the public origin real and DNS-complete.

Current evidence: `attnd.io` returns NXDOMAIN for A/NS/SOA on Cloudflare and
Google DNS. Every canonical, hreflang, sitemap, app link, and email URL points at
it.

**Scope**

- Decide the production origin (`attnd.io` or an alternative).
- Register/renew the domain and set nameservers; add A/AAAA/CNAME for the web
  host and API hostname.
- TLS certificate/activation for web + API.
- Email DNS for Resend: SPF, DKIM, DMARC; decide a sending subdomain if used.
- Update `EXPO_PUBLIC_SITE_URL`, `APP_WEB_URL`, `PUBLIC_API_URL` and any docs.
- Update `public/.well-known` and native associated-domain/intent-filter config if
  the origin changes.
- Add a DNS/HTTPS smoke check to the deploy checklist.

**Acceptance**

- `https://<origin>` resolves and serves a valid certificate.
- `https://<origin>/robots.txt` is reachable once the web host exists.
- Resend domain shows verified with SPF/DKIM/DMARC.
- No committed file contains a dev origin for `EXPO_PUBLIC_SITE_URL`.

**Depends on:** none.

---

## O2 — Production Supabase project + data plane

**Goal:** create the real production database/auth/storage plane.

Current evidence: the configured project `rovtsngskplyehdcfarr.supabase.co` is
NXDOMAIN and the Supabase MCP cannot connect. The workspace env still references
it.

**Scope**

- Create (or restore) the production Supabase project and record its ref/URL.
- Link the CLI and apply **every** file in `supabase/migrations/` (64 numbered
  files, including the baseline).
- Apply `supabase/local/extras.sql` (auth-user trigger, `queue-covers` bucket and
  policies) and verify the `locales`, `queue-covers`, and any other required
  buckets.
- Verify reference data: subscription plans/prices, languages, categories, static
  route flags.
- Set the first platform admin (`profiles.is_admin = true`) via a documented
  bootstrap SQL, then verify the admin console.
- Configure Storage, auth redirect URLs, and the production JWT/PostgREST
  compatibility (`SUPABASE_JWT_SECRET` / `AUTH_JWT_SECRET`).
- If reusing the old live project, run the baseline repair before any push
  (`supabase migration repair --status applied 20260101000000`) and reconcile the
  18 locally unrecorded migrations first.

**Acceptance**

- `supabase migration list` shows 64/64 applied on the production project.
- Backend boots against it and `/health` works.
- Public reads work with RLS; private tables are denied to anon/authenticated.
- First admin can open the platform dashboard and org review.
- No localhost/Tailscale URL remains in production configuration.

**Depends on:** O1 for final URLs, but the project can be created before DNS.

---

## O3 — Clean-room migration replay + tenant/RLS proof

**Status: done 2026-10-31.** Evidence and reproduction:
[`docs/MIGRATION_REPLAY_EVIDENCE.md`](MIGRATION_REPLAY_EVIDENCE.md). 64/64
applied from empty via both `db push` and `db reset`; two resets produced the
same schema; tenant/RLS 55 passed; full backend 1025 passed / 10 skipped. The
only dev-vs-chain drift is an unused `ai_jobs.cancel_requested` column and a
primary-key index name on `account_regions`.

**Goal:** prove the migration chain and RLS on a clean database, not on the
current local DB.

Current evidence: local history has **46 recorded versions vs 64 migration
files**; 18 were applied out-of-band. That local DB cannot prove replayability.

**Scope**

- Create a scratch Supabase project (or a fresh local stack) and apply the full
  chain from zero, including `supabase/local/extras.sql`.
- Run the backend integration suite and `npm --prefix backend run test:tenant`
  against the scratch DB.
- Reset and replay a second time to prove idempotence.
- Verify cross-schema objects: `on_auth_user_created`, storage buckets/policies,
  reference rows, enums.
- Compare the resulting schema against the production project (catalog diff or
  the tenant exposure inventory).
- Record any migration that needs a fix; do not edit applied production
  migrations in place.

**Acceptance**

- 64/64 migrations apply from empty with no manual SQL.
- Two consecutive resets produce the same schema.
- Backend integration + tenant/RLS suites pass on the scratch DB.
- A short evidence note is added to `docs/TENANT_ISOLATION_RESULTS.md` or the
  deployment log.

**Depends on:** O2 (or a scratch project with the same migrations).

---

## O4 — Production env inventory + fail-closed guards

**Goal:** make a wrong production build/startup fail instead of shipping dev
configuration.

Current evidence: `.env` has `EXPO_PUBLIC_API_URL=http://pc:3000` and
`EXPO_PUBLIC_PAYMENT_PROVIDER=mock`; backend `.env` has localhost URLs,
`CORS_ORIGIN=*`, sandbox email, `AMERIA_TEST_OVERRIDE=true`. The web export baked
105 `pc.tail45dfdb.ts.net` URLs into JS.

**Scope**

- Produce a production env table per consumer (web build, EAS, backend, CI) with
  source-of-truth and rotation owner; no values in the repo.
- Add a production env template/script (or CI-only variables) that is loaded
  explicitly; never rely on the dev `.env`.
- `build:web` guard: reject `EXPO_PUBLIC_API_URL` that is not HTTPS or is
  localhost/private/Tailscale; reject `mock` unless an explicit local-preview
  opt-out is set; require `EXPO_PUBLIC_SITE_URL` to be the real origin.
- Backend startup guard: if `NODE_ENV=production`, refuse `PAYMENT_PROVIDER=mock`,
  `CORS_ORIGIN=*`, non-HTTPS `PUBLIC_API_URL`/`APP_WEB_URL`, and an existing
  `.env.local`.
- Add tests for each guard.
- Remove the `pc:3000` default from any committed/deploy-facing example.

**Acceptance**

- A localhost/mock build fails before export.
- A production backend with dev values fails fast with an actionable error.
- A correct production env builds and starts.
- `dist` contains no private/Tailscale hosts.

**Depends on:** O1/O2 for the real values; code guards can start now.

---

## O5 — Backend production hosting

**Goal:** deploy the Fastify API to a long-lived host.

**Scope**

- Choose a Docker host with: HTTPS termination, WebSocket support, long-lived
  processes, outbound HTTPS/DNS, and a stable public hostname.
- Build the existing `backend/Dockerfile`; run one instance (see O6) with a
  Direct Connection or Session Pooler connection on port `5432` (not the
  Transaction Pooler on `6543`) because the backend uses `LISTEN/NOTIFY`,
  prepared statements, and advisory locks, which require a persistent session.
- Set `DATABASE_URL`, Supabase service/JWT values, `ATTENDANCE_ENCRYPTION_KEY`,
  email/payment/AI/Crisp values, `PUBLIC_API_URL`, `APP_WEB_URL`,
  `CORS_ORIGIN`, `JOB_SCOPE=default`.
- Add/verify `/health`, graceful shutdown, request/body limits, proxy timeouts
  long enough for editorial/manual import requests, and `trustProxy` if behind a
  reverse proxy.
- Back up the encryption key and document that changing it strands ciphertext.
- Add a deploy/runbook and a post-deploy smoke script.

**Acceptance**

- `https://<api>/health` is green from the public internet.
- WebSocket ticket signals connect from the web build.
- A booking, cancel, RSVP, and admin read work against production.
- Restarting the process recovers schedulers/listeners without duplicate work.
- The runbook lists every required env var and secret store.

**Depends on:** O2, O4.

---

## O6 — Scheduler/worker deployment mode

**Goal:** make background work safe under the chosen hosting model.

Current evidence: reminders, freed-slot passes, attendance delivery, AI jobs, and
the editorial importer run in-process / on timers. `JOB_SCOPE` separates
dev/test, not replicas.

**Scope**

- Decide and implement: exactly one backend replica, or a leader/advisory-lock
  model that runs schedulers only on the leader.
- Cover: reminder scheduler, freed-slot 30s pass + `pg_notify` listener,
  attendance delivery, AI job worker, editorial importer, discovery publication
  endpoints.
- Ensure a second instance does not duplicate emails/offers/imports.
- Add a heartbeat/log line per worker and a startup log naming the elected leader.
- Document failover behavior.

**Acceptance**

- Two local instances do not duplicate a reminder, slot offer, or import attempt.
- Killing the leader hands over (or fails cleanly) without duplicate sends.
- Worker heartbeats are visible in logs.

**Depends on:** O5 (or can be prototyped against local Docker).

---

## O7 — Payment availability + mock guard

**Goal:** never allow free/mock subscriptions or bookings in production, and show
an honest “not available yet” state.

**Scope**

- Backend: refuse to start with `NODE_ENV=production` and
  `PAYMENT_PROVIDER=mock`.
- Backend: mock endpoints (`/api/account/subscription/mock-pay`,
  `/api/payments/mock-pay`) return a stable `403 payments_unavailable` (or `503`)
  instead of working; no silent 404 that looks like a routing bug.
- Client: subscription screen shows a clear “Subscriptions are not available yet
  — coming soon” banner and disables Subscribe/mock checkout when payments are
  unavailable. Add i18n and tests.
- Decide the launch mode: **free-only** (hide/disable paid plans) or live Ameria
  checkout (two-stage merchant activation, live credentials, `vpos-live`,
  `AMERIA_TEST_OVERRIDE=false`).
- Ticket payments stay frozen; do not re-enable them in this task.
- Add the bank activation checklist and the exact production settings to
  `docs/DEPLOYMENT.md`.

**Acceptance**

- Production cannot enable mock payments.
- A user cannot obtain a paid plan for free via any endpoint.
- The UI explains unavailability instead of failing later.
- If free-only, no paid CTA can start checkout.

**Depends on:** O4 (startup guard), O5 (deployed API), bank answer for live mode.

---

## O8 — Transactional email production

**Goal:** real users receive confirmations, reminders, cancellations, credentials,
and any future password-reset mail.

Current evidence: `EMAIL_FROM=attnd.io <onboarding@resend.dev>`,
`EMAIL_SANDBOX_FALLBACK=true`; the sandbox sender only reaches the account owner.

**Scope**

- Verify the sending domain in Resend (SPF/DKIM/DMARC) and set
  `EMAIL_FROM=attnd.io <noreply@attnd.io>` (or a verified subdomain).
- Set `EMAIL_SANDBOX_FALLBACK=false`, remove `EMAIL_OWNER_ADDRESS` from
  production, and choose `EMAIL_DAILY_LIMIT`/`EMAIL_QUIET_HOURS` deliberately.
- Test real recipients for: booking confirmation, attendance confirmation,
  booking reminder, organizer cancellation, waitlist promotion, operator invite,
  monitor credentials, password reset (after O10).
- Check `email_log` failures and decide on bounce/complaint handling.
- Configure Supabase SMTP only if Supabase auth emails are actually used; the
  current app issues its own JWTs.
- Confirm links use `APP_WEB_URL=https://<origin>` and no `attndio://` in email.

**Acceptance**

- Every template arrives at a non-owner address from the verified domain.
- No sandbox redirect/prefix appears.
- SPF/DKIM/DMARC pass in the received headers.
- `email_log` shows sent rows and no quiet-hours surprises in the test window.

**Depends on:** O1 (domain DNS), O5 (backend), O10 for reset mail.

---

## O9 — Legal pages + store links

**Goal:** publish the policies a public web app and the stores require.

Current evidence: no privacy/terms/cookie routes exist in `src/app/**`.

**Implementation status (in-app, pending human review):** the locale-prefixed
routes exist under `src/app/[locale]/legal/*` (Privacy, Terms, Cookies,
Registration, Subscriptions, Account deletion), are linked from signup, sign-in,
the account menu, public shells and the home/features footers, and are registered
for static export/sitemap. They are configured by `EXPO_PUBLIC_LEGAL_*`. The
fact-check sheet and open questions are in `docs/LEGAL_REVIEW.md`. Do not treat
this as legal advice or publish without the review in that checklist.

**Scope**

- Privacy Policy, Terms of Service, cookie/analytics notice (if Sentry/Crisp/
  analytics set cookies), and a support/contact page.
- Describe the actual data flows: Supabase, Cloudflare (hosting and edge
  geolocation), Resend, Crisp, Sentry, maps/geocoding, AI translation, payment
  provider, attendance/RSVP data.
- Add locale-prefixed public routes (e.g. `/[locale]/privacy`, `/terms`,
  `/cookies`, `/support`), footer/auth/signup links, and store-listing URLs.
- Keep them indexable or noindex deliberately; document the choice.
- Human legal review before publication (this task is not legal advice).

**Acceptance**

- Pages render on web, are linked from signup/sign-in/footer, and are reachable
  without auth.
- Store listing fields have the final URLs.
- The policies match the actual vendors/data retained.

**Depends on:** O1 (final origin).

---

## O10 — Account lifecycle: deletion, password reset, consent

**Goal:** meet basic account/store requirements and reduce support load.

Current evidence: no self-service account deletion, no password reset/change for
normal users, no signup consent. Only an admin user-delete exists.

**Implementation status:** `POST /api/account/delete` (password + typed email,
admin/reviewer block, financial-history preservation, subscription/pending
checkout cancellation), single-use hashed password reset (60 min), signed-in
password change with session-version invalidation, and versioned signup consent
are implemented. Screens: `/account/security`, `/forgot-password`,
`/reset-password`, plus the signup consent gate. See
`backend/tests/account-lifecycle.test.ts`. The real-inbox round trip still depends
on O8 (verified Resend domain), and owner deletion intentionally removes the
organization and its queues.

**Scope**

- Self-service account deletion with re-authentication/confirmation, cancellation
  of subscriptions (no refund), and the existing `ON DELETE SET NULL` financial
  history behavior. Document retention and support/audit data handling.
- Password reset: request form, single-use hashed token with expiry, email
  delivery, reset page, and rate limits. Also add a signed-in password change.
- Signup consent checkbox linking privacy/terms; record consent version/time.
- Tests: authz, token expiry/reuse, deletion cascade, financial retention,
  subscription cancellation, rate limits.
- Add the deletion/reset steps to the store reviewer notes.

**Acceptance**

- A user can delete their account from web and native and receives confirmation.
- A user can reset a forgotten password end-to-end from a real inbox.
- A signed-in user can change their password.
- Signup stores the accepted policy version.

**Depends on:** O8 (email), O9 (policy URLs).

---

## O11 — Auth/API security hardening

**Goal:** survive public signup/login traffic.

Status (2026-11-08): **application layer and Free edge rule are deployed and
verified with controlled traffic.** Full venue booking/check-in load and actual
signed callback delivery remain open. See
[PRODUCTION_VERIFICATION_2026-11-08.md](PRODUCTION_VERIFICATION_2026-11-08.md).

- Rate limits: in-process sliding window (`backend/src/lib/rate-limit.ts`) on
  login, signup, email-exists, password reset/change, account deletion,
  invitation redemption and public RSVP/cancel. Keys combine client IP with the
  account/email identity; a full bucket returns `429` with `Retry-After`.
  `TRUST_PROXY` is mandatory in production so `request.ip` is the real client,
  not the edge address. The Free launch uses one API replica; horizontal scaling
  needs shared route counters, not just a coarse edge flood rule.
- CORS is an exact allowlist; `CORS_ORIGIN=*` fails the production startup
  guard. API security headers (CSP, nosniff, frame denial, referrer,
  permissions, COOP/CORP, production HSTS) are set in
  `backend/src/plugins/security-headers.ts`; credential-bearing paths are
  `no-store`. `BODY_LIMIT_BYTES` bounds request bodies (default 1 MiB).
- The static export writes `dist/_headers` (Cloudflare Pages/Netlify) with HSTS,
  CSP, frame/referrer/permissions headers. Vercel needs the equivalent config.
- Failed logins are audited with `auth.login_failed`, a hashed email and the
  client IP — never the password, token or raw email. Request logging already
  strips query strings and headers.
- The **Cloudflare Free** profile is live: one Path-based IP rate-limit rule
  (300 requests / 10 s, Block for 10 s), managed ruleset active, zone-wide
  **Bot Fight Mode OFF**. Controlled edge and app bursts, protocol/shared-IP
  OPTIONS traffic, CORS, headers, log scrubbing and origin protection passed.
  Before accepting the threshold for venue traffic, still prove real booking/
  check-in peaks and actual signed bank/Crisp callback delivery. Keep exact
  route limits in Fastify; the edge counter is shared per IP.

**Acceptance**

- A burst test returns 429 with a retry hint. ✅ app layer (`security.test.ts`)
- Controlled edge flood and ordinary shared-IP protocol smoke pass with BFM off.
  Actual venue workload and signed provider callback delivery remain open.
- A foreign Origin is rejected by CORS. ✅ (`security.test.ts`)
- Live header checks pass for the web origin and API. ✅ dated verification record.
- Logs contain no credentials or query strings. ✅ (`security.test.ts`)

**Depends on:** O5 (deployed API), O14 (host/WAF if using Cloudflare).

---

## O12 — Observability, backups, restore drill

**Implementation status (Sentry, HTTP monitors and encrypted backups live;
worker alerts and a bounded outage drill verified).** Sentry is
wired for the app (`src/lib/sentry.ts`, root-layout wrap, Expo plugin) and the
API (`backend/src/lib/sentry.ts`, Fastify integration, unhandled-rejection
capture, shutdown flush); both use the shared PII scrubber
(`backend/src/shared/observability.ts`). A production backend refuses to start
without `SENTRY_DSN`. `/health` is a database readiness probe (503 on failure)
and `/health/live` is process-only. Every scheduler reports to a Better
Stack/UptimeRobot heartbeat (`backend/src/lib/heartbeat*.ts`).

**Live evidence (2026-11-01, EU org `attndio`):** created `attndio-app` and
`attndio-api`; a real Fastify 500 produced issue `ATTNDIO-API-1` and a real web
bundle error produced `ATTNDIO-APP-1`. Stored events had `environment` and
`release` tags, `user.geo = {}` (after the server-side scrubbing rule), no IP,
and the message rendered as `[email] token=[redacted]`. Details in
`docs/DEPLOYMENT.md` → "Observability, alerting and recovery".

**Live evidence (2026-11-07):** UptimeRobot Free checks `attnd.io/en/` and
`api.attnd.io/health` every five minutes; both report Up and the working mailbox
received a test notification. Daily encrypted database/Storage/config backups to
private R2 are installed with 5 GB threshold cleanup, a seven-day recovery floor,
an 8 GB pre-upload guard and an hourly freshness watchdog. A low-threshold R2
cleanup test and a dated isolated database/application restore passed. The mailbox
also received the isolated stale-backup alert. See
[PRODUCTION_BACKUPS.md](PRODUCTION_BACKUPS.md) for measured evidence and limits.

**Live evidence (2026-11-08):** both Sentry high-priority issue rules are scoped
 to production, notify Vardan-bg (primary email now tanches.work@gmail.com), and throttle each issue
 to five minutes. A controlled API event carried production/release 0b3dda5;
 the test issue was resolved. API test notification was accepted by Sentry;
 both project email routes were saved to tanches.work@gmail.com and the owner
 confirmed receipt of a new test there. See
 [PRODUCTION_VERIFICATION_2026-11-08.md](PRODUCTION_VERIFICATION_2026-11-08.md).

**Actual missed-heartbeat drill (2026-11-08):** a bounded six-minute API stop
with independent timed recovery moved all five fast worker checks to Down;
the owner received the webhook DOWN email. API readiness recovered to 200 and
the fast checks returned Up. Editorial has a longer grace and did not reach Down.
See the dated production verification record for timestamps and limits.

Still external: slower editorial Down-threshold proof, authenticated probes, explicit acceptance of the daily-copy RPO versus separately billed PITR,
and repeat restore drills as real attendance/payment data accumulates. The initial
restore had one account and no attendance, queue or payment records.

**Goal:** know when production is broken and be able to recover.

**Initial profile:** existing **Sentry** projects (organization quota shared),
**UptimeRobot Free** HTTP checks every 5 minutes, and a separately verified
heartbeat/authenticated-probe provider or independent runner. A 60 s HTTP plan is
an optional upgrade. Do not assume a free HTTP plan includes heartbeats/custom
Authorization headers or that personal-only offers permit commercial use.

**Scope**

- Sentry projects for app and backend; environment/release tags; source maps;
  PII scrubbing (`sendDefaultPii: false`, no query strings, no emails/tokens);
  alert rules and ownership.
- Uptime checks: `/health` and public home every 5 minutes; authenticated smoke
  every 15 minutes using a runner/provider with secret-header support.
- Worker cron/heartbeat monitoring for reminders, freed slots, attendance
  delivery, AI jobs, and the editorial importer. Match actual throttled ping
  periods (normally >=60 s) with grace, not the 5/15/30 s worker ticks.
- Supabase logs/alerts; managed daily backups or automated encrypted off-site
  exports with failed/missed-run alerts and at least 7 daily copies. PITR is
  optional and separately billed, based on the accepted data-loss window.
- Separate backup of Storage file contents; DB backups contain only metadata.
- Restore drill: restore a backup to a scratch project, verify row counts,
  Storage objects, and encrypted attendance fields (same `ATTENDANCE_ENCRYPTION_KEY`).
- Document retention, on-call routing, and key backup.

**Acceptance**

- A deliberate test error appears in Sentry with the correct release/environment.
- A failed `/health` triggers an alert.
- A missed worker heartbeat triggers an alert.
- A restore drill is recorded with date, RTO/RPO, and verification results.

**Depends on:** O5.

---

## O13 — CI: manual first, then minimal automation

**Goal:** stop shipping regressions without overbuilding CI.

**Prepared 2026-11-08:** Application checks runs on PRs, main pushes and manual
dispatch. Client: npm ci + npm run check. Backend: pnpm 10.22.0 frozen install,
typecheck and the eight-file unit subset (93 tests passed locally with
an unavailable database URL). Both use Node 22, read-only repository permissions
and no production secrets; superseded check runs are cancelled.

Production web artifact is manual-only. It uses the existing public production
config, validates production origins and bundle size, and uploads dist including
.well-known with three-day retention. It has no deployment credential. Public
build variables and the masked public anon key have been saved in GitHub.
Actionlint 1.7.12 accepted all three changed/new workflows. The first hosted
checks exposed missing backend dependencies/Expo ambient types in the root
gate and test files inheriting the parent Expo tsconfig. The CI installs both
dependency sets, prepares Expo ambient types, and backend tests now have their
own backend-derived tsconfig. Hosted rerun on 73ed24f passed both jobs:
https://github.com/Vardan-bg/arrivio/actions/runs/42414025422 .

Manual web artifact run 42413192378 also passed; downloaded output includes
production canonical, sitemap, app-shell and .well-known. Entry: 3,375,933 bytes
under the 3,500,000-byte budget. Retention is three days; no deploy occurred.
Required-check branch protection is
unavailable on the current private-repository plan: GitHub returned 403 requiring
Pro or a public repository; neither change was made. Local hooks remain required.
Manual deployment and full integration CI remain open; these workflows do not
deploy the site or API.

**Phase 1 — manual (acceptable for first deploy)**

- Release checklist: clean tree, `npm run test:all`, `npm run build:web`, deploy
  manually, run the smoke script.
- Keep the existing pre-push hook as the local gate.

**Phase 2 — before inviting users**

- PR/main workflow: `npm ci`, `npm run check` (knowledge + typecheck + lint +
  Jest), and backend `pnpm install`/typecheck/`test:unit`.
- Main build workflow: `npm run build:web` with the hosted test/prod env; upload
  `dist` as an artifact; fail on dev URLs.
- Manual `workflow_dispatch` deploy job after the first successful manual deploy;
  no auto-deploy until proven.
- Full backend integration: nightly/manual job against a dedicated test Supabase
  project (not production), with secrets.
- Node 22 update is prepared; verify the first hosted discovery run before enabling publication.

**Acceptance**

- A red client/backend check blocks merge.
- Main produces a deployable artifact.
- A manual deploy job completes and the smoke check passes.
- No secrets appear in logs or artifacts.

**Depends on:** O2/O4 for test env values; Phase 2 can follow the first deploy.

---

## O14 — Web hosting + static/SEO contract

**Live evidence 2026-11-08:** Search Console domain property sc-domain:attnd.io
verified via DNS for vartan.bg@gmail.com. Submitted sitemap index; the detailed
report shows processed successfully. Dedicated SEO reader credentials are saved
locally and on the VPS; Restricted permission and webmasters.readonly reads were
verified (property, Search Analytics, sitemaps HTTP 200). Traffic/indexing data is
still processing. Bing and Yandex ownership are also verified. Bing sitemap is
submitted/Processing; Yandex currently disables sitemap additions during a
provider incident. Yandex token is saved locally/on VPS; host verified via API, summary HOST_NOT_LOADED. Scheduled
SEO data collection and Bing API access remain open. See SEO_SERVICES.md.
See the dated production verification record and SERVICE_INVENTORY.md.

**Goal:** serve the exported site on the real origin without breaking the SSG
contract.

**Scope**

- Choose a host with static-file precedence and SPA fallback (Cloudflare Pages is
  the documented preference; Netlify/Vercel alternatives are in
  `docs/DEPLOYMENT.md`).
- Start with Pages Free; domain purchase does not deploy the site/API. Count all
  `dist/` files against the 20,000-file limit and check CI/provider quotas.
- The opt-in publication workflow reconciles hourly (minute 17 UTC); pushes and
  manual/dispatch publication remain available. Budget idle runner minutes too
  and accept the hourly discovery delay before enabling the workflow.
- Build with the production env and **no `.env.local`**; deploy the complete
  `dist` atomically.
- Ensure: static files win over the shell; no top-level `404.html` on Cloudflare;
  alias redirect for `/browse/org/:id`; `_headers` for
  `/.well-known/apple-app-site-association` as `application/json` and sane cache
  headers; shell `noindex,follow`.
- Verify direct load/refresh for a public queue/org/event page, a private route
  (owner/operator/monitor/verify), and a non-default locale.
- Verify sitemap/robots/`llms.txt` use the real origin.
- Google Search Console + Bing Webmaster verification and sitemap submission;
  optional IndexNow.

**Acceptance**

- `docs/DEPLOYMENT.md` launch checklist is fully checked.
- `dist` has no localhost/Tailscale hosts.
- Public page = prerendered HTML with self canonical/hreflang; private page =
  shell; locale switch works.
- GSC accepts the sitemap index.

**Depends on:** O1, O2, O4.

---

## O15 — Deep links + `.well-known` production proof

**Status: local preparation done 2026-10-31; live proof blocked.** Added
`public/_headers` (AASA + assetlinks as `application/json`), a local
verification harness (`npm run verify:deep-links`) and its regression tests.
The two remaining values are external: EAS has no Apple team or iOS credentials
for this project, and there is no Play submission/app-signing certificate yet.
Both must be filled from the Apple Developer portal and Play Console, then the
strict live check is `npm run verify:deep-links -- --url https://attnd.io`.
Run that from a machine without the local `prodlike:hosts` mapping; otherwise
`attnd.io` resolves to the local rehearsal proxy and its self-signed certificate.

**Goal:** make `https://<origin>/...` open the installed app when appropriate and
fall back to web.

Current evidence: `apple-app-site-association` still has
`REPLACE_WITH_APPLE_TEAM_ID`; `assetlinks.json` has only the EAS development
SHA-256; `public/_headers` was missing and is now present.

**Scope**

- Fill the Apple Team ID and the Play app-signing SHA-256 (plus the EAS
  fingerprint for direct APKs).
- Add `public/_headers` for AASA `Content-Type: application/json` and verify the
  host applies it.
- Prepare and test locally with a static server that sets the correct
  Content-Type; use Apple's AASA validator and Google's assetlinks tester after
  the domain is live.
- Build a native preview with the associated domain and test universal/app links
  on a device; verify the web fallback.
- Ensure emails use the public HTTPS origin, not `attndio://`.

**Acceptance**

- Both validators pass on the live origin.
- A tapped `https://<origin>/...` link opens the app or the web page correctly.
- No placeholder remains in `public/.well-known`.

**Depends on:** O1, O14, O17 (native build).

---

## O16 — Expo SDK 57 tooling/dependency upgrade

**Rechecked 2026-11-08:** SDK 57 patch dependencies aligned to Expo 57.0.32; expo-doctor 21/21. Live deep-link check still reports the Apple Team ID placeholder and missing Play signing fingerprint. No native build or device acceptance is inferred.

**Status: dependency/tooling done 2026-10-31; native device boot still requires
a build (O17).** `expo` 57.0.31, RN 0.86.3, Expo packages aligned by
`expo install --fix`, `expo-asset` added, `@types/jest` 29.5.14,
`jest-expo` 57.0.6, `expo-location` config plugin added, and the dynamic
`app.config.js` now uses Expo's `{ config }` function form. `expo-doctor`
reports 21/21 checks passed.

**Goal:** ship a native build without known runtime regressions.

Current evidence from `expo-doctor`: missing `expo-asset` peer for `expo-audio`;
Hermes memory regression in Expo 57.0.6/RN 0.86.0; 27 packages out of date;
`@types/jest` major mismatch; `react-native-screens` minor mismatch.

**Scope**

- Stay on SDK **57**; do not jump to a newer SDK in this task.
- `npx expo install --fix` to align Expo packages, React Native 0.86.3, and
  `react-native-screens`; add `expo-asset`.
- Align `@types/jest` with the installed Jest major (29.5.14 unless you also
  upgrade Jest).
- Re-check `expo-location` iOS permission strings on a production prebuild
  (`expo-location` is not listed in `app.json` plugins).
- Run `expo-doctor` until 21/21; investigate the `app.config.js`/`app.json`
  warning.
- Re-run `npm run check`, backend tests, and `npm run build:web`.

**Acceptance**

- `expo-doctor` is clean (or every remaining item is explicitly waived with a
  reason).
- Client/backend gates and the web export stay green.
- A native development build boots and location/camera/photo flows work.

**Depends on:** none; do before O17.

---

## O17 — Native production build, device matrix, store listing

**Goal:** produce installable, store-ready builds.

**Scope**

- EAS production build (AAB/IPA) with production env, signing, Maps key, Firebase
  and FCM V1/APNs credentials.
- Device matrix: iOS + Android; cold start; sign-in; booking; RSVP/QR; operator/
  monitor; push foreground/background; camera/QR; maps; photo picker; audio;
  printing; deep links.
- Store listings: screenshots, description, privacy policy URL, data safety,
  content rating, account-deletion instructions.
- Verify `PUSH_PROVIDER=expo` and real delivery; confirm no `noop`/mock in
  production.
- Re-run the release checklist after any native config change (many need a new
  build).

**Acceptance**

- Signed builds install on physical devices and pass the checklist.
- Push works with the app backgrounded and tap routing lands on the right screen.
- Store submission is complete or the remaining reviewer blockers are listed.

**Depends on:** O1, O9, O10, O15, O16.

---

## O18 — E2E expansion for critical flows

**Status: staff half done 2026-11-02.** `e2e/staff.spec.ts` covers operator
call → start → complete, walk-in Call Next, monitor keypad verification, and
the customer/admin dashboard guard against the seeded local stack. It runs
repeatedly (5/5 twice) and exposed a real walk-in bug: tickets without
`slot_start` were hidden from the operator console, so checked-in walk-ins
could never be called. `isOperatorVisibleTicket` now scopes slot-less tickets
by their creation day. Remaining: customer browse → book → cancel through the
UI, scan/undo/no-show, and password reset/account deletion once O10 lands.

**Goal:** protect the revenue and check-in paths, not just sign-in.

Current evidence: `e2e/` has `home.spec.ts`, `attendance.spec.ts`,
`support-bot.spec.ts`, and two export specs.

**Scope**

- Add: browse → book → cancel; operator call/next/status; monitor verify/manual
  check-in/no-show; admin guard/review; payment unavailable/mock guard; password
  reset and account deletion once O10 lands.
- Use seeded local fixtures and stable test accounts; avoid production data.
- Add the suite to CI (or a documented nightly/manual run if the local stack is
  too heavy for PRs).

**Acceptance**

- Critical flows pass repeatedly without flake.
- Failures identify the flow and screenshot/trace.
- The suite is documented in `README`/`docs/DEPLOYMENT.md`.

**Depends on:** O10/O7 for the new states; can start with existing flows.

---

## O19 — PWA de-scope

**Status: done 2026-10-31.** `README.md` and `AGENTS.md` no longer claim
installable-PWA support; the web export contains no manifest or service worker.

**Goal:** remove the “installable PWA” claim because it is not implemented.

**Scope**

- Remove “installable PWA” from `README.md` and `AGENTS.md`.
- Confirm no manifest/service worker is shipped; keep favicons/app icons.
- Do not add a manifest/service worker in this task.

**Acceptance**

- Docs no longer claim PWA installability.
- No build artifact promises offline/install behavior.

**Depends on:** none.

---

## O20 — First admin bootstrap + production smoke + support config

**Goal:** make the production environment operable on day one.

**Scope**

- Document the first-admin SQL and verify the platform dashboard, org review,
  language resources, discovery settings, and user/queue search.
- Production smoke script: `/health`, public home, browse, a queue page, sign-in,
  booking, RSVP, admin login, sitemap.
- Crisp production configuration: website ID, token/webhook/encryption keys,
  `CRISP_BOT_MODE`, allowlist; verify web + native loading and handoff.
- Publish the support knowledge bundle and verify the bot reads it.
- Document support ownership and escalation.

**Acceptance**

- The first admin can operate the console after a fresh production deploy.
- The smoke script is green and stored in the runbook.
- Crisp loads on web and device, and a test handoff creates a conversation.
- No PII or secret is exposed in logs or bot responses.

**Depends on:** O2, O5, O14.

---

## Deferred product backlog (already tracked in `TASKS.md`)

These are **not** launch blockers and should not be pulled into the go-live
sessions:

- `TASKS.md` §M — Calendar M1–M6 (not started).
- `TASKS.md` §N — Attendance N1–N8 (native/device proof, offline door, waitlist
  deadlines, forms, series, migration/outcomes).
- `TASKS.md` §G — G6 personal-queue analytics, G8 unlisted privacy, G9 short IDs.
- `TASKS.md` §I — I8 hardcoded colors, I9 NativeWind decision, I12 timezone-aware
  analytics, I5 header unification / E2E gaps.
- `TASKS.md` §L — `SearchAction`, `ImageObject` dimensions, `priceRange`/`sameAs`,
  ShareRow on queue/org, native share sheet, event QR.
- Operations Room remaining phases (`OPERATIONS_PLAN.md`).
- Attendance page builder native/RTL/large-font pilot (`ATTENDANCE_PAGE_BUILDER_PLAN.md`).
