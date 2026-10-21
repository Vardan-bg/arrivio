# Web deployment

Search & AI visibility is currently an internal platform-admin-only pilot for
organizations, services and attendance dates, including its report/audit APIs.
Current subscriptions do not grant access. Automation and future organization
subscriber access are tracked in [SEO-GEO-BACKLOG.md](SEO-GEO-BACKLOG.md);
the local acceptance checklist is [SEO-GEO-CHECKLIST.md](SEO-GEO-CHECKLIST.md).
Keep live configuration and rollout instructions in this deployment document.

Status: the deployment **architecture is implemented and tested**, but **no host
is configured and nothing is deployed**. This document defines the contract the
chosen host must satisfy. An opt-in discovery workflow is now included, disabled
until explicitly configured. No production domain, account, or CI secrets exist.

## Architecture

The web build is a static export with two page classes:

| Class                  | Examples                                                                                                                                                                                                                                                                                                                                                  | Output                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Public SEO pages (SSG) | `/{locale}`, `/{locale}/browse`, `/{locale}/browse/{category}`, `/{locale}/org/{id}`, `/{locale}/queues/{id}`, `/{locale}/events/{id}`, `/{locale}/features`, `/{locale}/features/{kind}`                                                                                                                                                                 | real HTML per locale, generated at build time |
| Client-only routes     | private `(app)` routes, `/{locale}/owner/queues/{id}/*`, `/{locale}/operator/queues/{id}/*`, `/{locale}/organizations/{id}/*`, `/{locale}/monitor/{id}/*`, `/{locale}/verify/{queueId}/{code}`, `/{locale}/queues/{id}/book`, `/{locale}/queues/{id}/watch`, `/{locale}/queues/{id}/operator/*`, `/{locale}/user/clients/{id}`, legacy `/attendance/{id}` | `dist/app-shell.html`, rendered client-side   |

`dist/index.html` is also normalized to the same shell. It is the root
`<Redirect>` page, so it has no route content and is safe to use as a generic
fallback. The build intentionally removes Expo Router's hydration flag for the
fallback: the shell was rendered for `/`, not for the requested private route,
so hydrating it would mismatch (React error #418). Full client rendering is the
correct behavior for fallback loads.

The shell is `noindex,follow`, sets `<html lang>` / `dir` from the URL's locale
before the bundle runs, serializes the **actual exported locale set** as
`__seo_langs__`, and keeps the normal app entry/assets. The app keeps `lang`/`dir`
in sync on later client-side language switches.

**Hosting-independent rule:** serve static files first. Only a request with no
matching file may receive `app-shell.html` (HTTP 200). Never send frontend
traffic through Fastify, and never rewrite a path that already has a generated
HTML file. Do not use a forced rewrite that shadows static files.

### Published UI vs SEO deployed

These are two different states:

| State                      | Source                                                                                      | Immediate effect                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Translations published** | `language_resources.published_version = version` + versioned Storage file + `manifest.json` | Runtime UI can fetch/use the language                                                          |
| **SEO deployed**           | `npm run build:web` + deployment of `dist/`                                                 | Prerendered locale pages, canonical/hreflang, sitemap, robots, and shell `__seo_langs__` exist |

A language must be **enabled and published** to be runtime-supported. A
**build-exported** language is the subset present in `dist/` after `build:web`.
Runtime-only languages use the noindex shell until the next export; they must
never be advertised in canonical, hreflang, or the sitemap.

`resolveBuildLanguages()` is the synchronization seam: enabled DB languages ∩
(bundled `en` ∪ published UI locales). The SEO postbuild derives the actual
build set from `dist/` and injects it into every HTML document; it never falls
back to the full default language registry.

### UI translation generation

The admin Languages toolbar exposes **Force regenerate** for row, bulk and retry
actions. Leave it unchecked to reuse validated translations and resume a failed
job with the same English source and language set. Check it to create a fresh job
and bypass cached translations. This creates drafts; publishing stays explicit.

Accepted strings and the English source snapshot are checkpointed in `ai_jobs`.
The optional `locale_translation_cache` table (migration
`20261104000200_locale_translation_cache.sql`) reuses validated strings across
jobs, keyed by locale, translation path and English source hash. Cache reads and
writes are best-effort: without that migration generation still runs, but only
job checkpoints are reusable. `AI_LOCALE_CACHE=false` disables this cache.

Google/Azure translation repairs damaged interpolation placeholders with a
bounded HTML request for the affected string, then checks every placeholder.
Provider quotas still apply; Force does not bypass rate limits. With Use AI off,
failed text providers never trigger AI requests.

## Build

### One organization page

`/{locale}/org/{id}` is the sole public organization profile, including its
listed booking services and FAQ. Events are discovered as individual dates in
the flat events feed, never as offerings in the booking organization catalog. The retired
`/{locale}/browse/org/{id}` route has no `generateStaticParams` and no entity
SEO. Postbuild also prunes any stale alias HTML and excludes its path even if
an old indexing flag survives in the database. The sitemap, hreflang,
discovery manifest, `llms.txt` and IndexNow targets contain only canonical pages.
The admin cannot enable indexing for this retired address.

The committed `public/_redirects`, copied to `dist/_redirects`, supplies the
permanent alias redirect for Cloudflare Pages and Netlify:

```text
/:locale/browse/org/:id /:locale/org/:id 301
```

Keep this rule before fallback rules. It uses named placeholders described in
the [Cloudflare Pages redirect documentation](https://developers.cloudflare.com/pages/configuration/redirects/).
Hosts must apply the redirect before serving the app shell. The client also
redirects old bookmarks, with noindex on that route. Vercel needs the equivalent
`redirects` entry shown below; it does not read `_redirects`.

`/queues/{id}` is a service page for booking or retained walk-in queues only.
Attendance has only `/events/{occurrenceId}` public pages with RSVP/confirmation;
its series remains an internal scheduling entity. No attendance queue HTML,
service schema, canonical/hreflang, sitemap or discovery-manifest entry is
generated. The admin catalog lists attendance dates as events, and refuses a
queue-page indexing action for their parent series. Owner GEO controls are on
each date in the schedule panel.

Old attendance `/queues/{id}` bookmarks, including `/book` and `/watch`, use the
noindex client shell and resolve to the next active event or most recent
historical event. This compatibility redirect requires JavaScript and is not
a second public view. With no dates, it offers browse without inventing a target.
Do not add a blanket host redirect for `/queues/*`: valid booking services use
that path. Normal booking `/book` includes public service facts but remains a
noindex action screen without its own static export or sitemap entry.

From the repository root:

```sh
npm run build:web
```

`build:web` runs, in order:

1. `node scripts/switch-env.mjs check --client` — validates the client/Supabase
   plane; Fastify is not part of a static build.
2. `node scripts/generate-web-seo.mjs --check` — refuses a localhost/missing
   `EXPO_PUBLIC_SITE_URL`.
3. `node scripts/clean-web-dist.mjs` — removes the previous export so disabled
   languages/removed entities cannot leave stale indexable files.
4. `expo export --platform web` — writes prerendered HTML and the client bundle
   to `dist/`.
5. `node scripts/generate-web-seo.mjs` — prunes non-URL artifacts (`(app)`,
   `(auth)`, literal `[param]` files), writes `dist/app-shell.html`, normalizes
   `dist/index.html`, injects the exported locale/static-index maps, writes
   per-locale sitemaps, the sitemap index, and `robots.txt`.

Environment precedence is the same as Expo/backend: `.env.local` overrides
`.env`; CI should provide hosted values and must not contain a stale `.env.local`.
Use the existing commands:

```text
npm run env:local     # local client + backend plane
npm run env:lan       # local plane with a reachable LAN host
npm run env:hosted    # hosted client plane; backend local profile disabled
npm run env:status    # inspect resolved plane
npm run env:check     # full client/backend plane check (start scripts)
```

`build:web` uses `check --client` because the export does not call Fastify.

For a local preview export only, use the existing escape hatch:

```sh
# PowerShell
$env:SEO_ALLOW_DEV_SITE_URL='1'; npm run build:web
```

Required public env is documented in `README.md` §1; the key build variable is
`EXPO_PUBLIC_SITE_URL`.

### Generated output

```
dist/
  index.html                 # normalized SPA shell (root redirect + fallback)
  app-shell.html             # same shell; explicit rewrite target
  <locale>/...               # prerendered public HTML
  sitemaps/<locale>.xml
  sitemap.xml
  robots.txt
```

`app-shell.html` is not linked and is disallowed in `robots.txt`; it is never
added to a sitemap. The root shell is likewise a redirect/fallback, not an SEO
landing page. `__seo_langs__` and `__seo_static_index__` are injected into every
HTML document by the postbuild step, outside React Head, so client hydration
cannot replace a build value with an empty runtime fallback.

The build also serializes `static_route_indexing` so admin static-page index
toggles affect the HTML robots meta, not only the sitemap. Changing that state
requires a rebuild.

## Host configuration

The three supported host shapes below all preserve public SSG pages. The
important difference is **how static-file precedence is expressed**.

### Cloudflare Pages

Cloudflare Pages serves a static asset when one exists. If the project has no
top-level `404.html`, unmatched paths are served from the root `/` (SPA
fallback). Since `dist/index.html` is now the safe non-hydrating shell, the
default behavior is enough:

1. Build with `npm run build:web`.
2. Deploy `dist` (Git integration or `npx wrangler pages deploy dist`).
3. **Do not add a top-level `404.html`** — it disables the default SPA fallback.
4. Verify `/en/owner/queues/<id>` and `/en/verify/<queueId>/<code>` directly
   (not only by client navigation) and refresh the page.

Explicit rules are only needed if you do not want the default SPA behavior.
Cloudflare `_redirects` rules are applied even when a static asset matches, so
never use a broad rule that covers public pages. Use exact patterns for routes
that have no prerendered file:

```text
/:locale/owner/queues/:id        /app-shell.html 200
/:locale/owner/queues/:id/*      /app-shell.html 200
/:locale/operator/queues/:id     /app-shell.html 200
/:locale/operator/queues/:id/*   /app-shell.html 200
/:locale/organizations/:id       /app-shell.html 200
/:locale/organizations/:id/*     /app-shell.html 200
/:locale/monitor/:id             /app-shell.html 200
/:locale/monitor/:id/*           /app-shell.html 200
/:locale/verify/:queueId/:code   /app-shell.html 200
/:locale/queues/:id/book         /app-shell.html 200
/:locale/queues/:id/watch        /app-shell.html 200
/:locale/queues/:id/operator     /app-shell.html 200
/:locale/queues/:id/operator/*   /app-shell.html 200
/:locale/user/clients/:id        /app-shell.html 200
/attendance/:id                  /app-shell.html 200
```

A top-level `404.html` + explicit rules gives real 404 status for unknown
paths, but new public entity URLs then 404 until the next export. The default
SPA fallback instead returns 200 and lets Expo Router render its not-found
screen. Choose deliberately; the default is simpler for an app with dynamic
links.

### Netlify

Netlify rewrites do **not** shadow existing files unless the rule ends in `!`.
Use a broad rewrite and leave static precedence intact:

`public/_redirects` (copied into `dist` by Expo) or `dist/_redirects`:

```text
/:locale/browse/org/:id /:locale/org/:id 301
/*    /app-shell.html    200
```

Do not add `200!`. Do not add a top-level `404.html` if you want unmatched paths
to reach the SPA shell. Netlify serves the matching prerendered HTML first;
`app-shell.html` is used only when no file exists.

Deploy the `dist` directory after `npm run build:web`.

### Vercel

Vercel gives filesystem precedence to existing files before applying
`vercel.json` rewrites. Put this at the repository root:

```json
{
  "buildCommand": "npm run build:web",
  "outputDirectory": "dist",
  "framework": null,
  "cleanUrls": true,
  "redirects": [
    { "source": "/:locale/browse/org/:id", "destination": "/:locale/org/:id", "permanent": true }
  ],
  "rewrites": [{ "source": "/(.*)", "destination": "/app-shell" }]
}
```

With `cleanUrls: true`, the destination is `/app-shell` (Vercel resolves it to
`app-shell.html`). If `cleanUrls` is omitted, use `/app-shell.html` instead.
Existing prerendered HTML wins over the rewrite. Do not use a route that can
override generated files.

### Static hosts with no fallback or rewrite support

There is no way to serve arbitrary IDs from a static-only file set without one
of:

- host rewrite/fallback support (Cloudflare Pages, Netlify, Vercel, nginx
  `try_files`, S3 + CloudFront function, etc.);
- a custom 404 response that serves the shell (works, but the response status
  is 404; acceptable only for private/noindex routes, not for public SEO pages);
- changing private URLs to query/hash form (not recommended: breaks existing
  deep links, push links, and URL semantics).

If the chosen host has none of these, change the host. Do not add a Fastify
frontend route to work around it.

## 404 behavior and caching

- **Broad SPA fallback:** unknown paths return the shell with HTTP 200 and the
  client router shows Expo Router's not-found screen. Public pages that were
  exported still return their prerendered HTML. This is the default recommendation
  for an app with many dynamic links.
- **Explicit dynamic rewrites:** only listed app/action prefixes fall back;
  unknown paths get the host's normal 404 (or a `404.html`). This gives correct
  status codes but requires maintaining the route list and makes new public
  entities 404 until the next build.
- Never serve the shell with a 404 status for a public SEO page.
- Cache HTML with a short TTL or `no-cache` so a new deployment's hashed bundles
  are picked up. `/_expo/static/*` files are content-hashed and can be cached
  immutably. If using Cloudflare `_headers`, set the shell and prerendered HTML
  to revalidate rather than long-cache.
- `robots.txt` disallows internal prefixes for every exported locale (for
  example `/en/owner`, `/es/verify`) plus `/_sitemap`, `/+not-found`,
  `/app-shell`, and localized operations-preview/operator paths; the shell also
  carries `noindex,follow`.

## Publish → CI/CD rebuild

The durable change queue and opt-in workflow are implemented locally. Live
execution is disabled. After hosting and credentials are configured, the flow is:

```text
Admin: Generate translation drafts
  -> Publish selected languages
  -> versioned Storage file + manifest updated
  -> database trigger records a durable change
  -> the scheduled or manually dispatched CI worker claims a batch
  -> CI runs npm run build:web with the hosted client env
  -> CI deploys dist/ atomically
```

Rules:

- Fastify only validates/records the admin action and serves worker endpoints; it must
  **not** run Expo/Metro or a full SSG build.
- Worker authentication stays in backend/CI environment values; no client secret.
- The database claim and CI concurrency coalesce changes and retain durable history.
- Without live configuration, publishing still updates runtime UI and the GEO
  panel reports “not configured”; a developer runs `npm run build:web` locally.
- Publishing is eventually consistent: runtime UI may update first, while SEO
  remains on the noindex shell until the rebuild deploys.
- A clean/atomic deployment is required so disabling a language or removing an
  entity removes its old static pages and hreflang links.

Follow the discovery-engine configuration below before enabling the workflow.
An optional future dispatch hook may reduce the wait after publishing; it must
call this same pipeline rather than creating a second deployment path.

- Admin enable/disable/unpublish is implemented in the Languages tab
  (`PATCH /api/admin/languages/:code`, `POST
/api/admin/language-resources/:code/unpublish`). These update the manifest
  immediately (the active admin session refreshes it fresh; other clients pick
  it up within the 60s manifest cache), so the runtime switcher changes without
  an SSG rebuild. Prerendered pages/hreflang/sitemap still require the next
  `build:web`/deploy.

Locally, keep it manual: `npm run env:local` (or `env:lan`), publish against the
local stack, then `npm run build:web`; no deploy hook is used. Enable hosted
execution only after the CI build and atomic deploy are verified.

### Prerequisites for the deferred deployment work

- Hosting project selected; production domain and TLS ready.
- `EXPO_PUBLIC_SITE_URL` is the real public origin.
- Hosted Supabase URL/anon key available to CI; no `.env.local` in CI.
- A static deploy target exists and deploys `dist/` atomically.
- The `locales` Storage bucket and backend service credentials work in the
  hosted project.
- CI concurrency configured so repeated publishes coalesce.
- Backend-only `DISCOVERY_WORKER_TOKEN` is stored outside the client bundle.
- Google Search Console access for domain verification and sitemap submission.

### Launch checklist

- [ ] `npm run env:hosted` resolved and `env:status` shows the hosted client plane.
- [ ] CI runs `npm run build:web`; it fails on a localhost/missing site URL.
- [ ] Deploy uploads the complete `dist/` atomically; old locale directories are removed.
- [ ] A public prerendered URL returns its HTML with `index,follow`, self canonical, and valid hreflang.
- [ ] A private/action URL loads through the shell with `noindex,follow`.
- [ ] A runtime-only published language opens through the shell, remains noindex, and has build-locale-only alternates.
- [ ] A disabled/unpublished language disappears from the runtime switcher after a manifest refresh; direct URLs redirect/404.
- [ ] After a build, enabled published languages have pages, sitemap entries, canonical/hreflang, and `__seo_langs__`.
- [ ] After a disable/unpublish + build, old language pages and sitemap/hreflang entries are gone.
- [ ] `robots.txt` blocks locale-prefixed private routes, `/_sitemap`, `/+not-found`, and `/app-shell`.
- [ ] Admin indexability toggles are reflected in page robots and the next sitemap build.
- [ ] Google Search Console verifies the domain and accepts the sitemap index.
- [ ] Discovery worker reports pending/building/failed/deployed state to the admin; Fastify never runs the build.
- [ ] Rollback uses the host’s atomic previous deployment; no partial deploy is left serving stale HTML.

## Maintaining this setup (for future humans and AI agents)

When adding or changing routes:

- **Public, indexable route:** add it under `src/app/[locale]/**`; if dynamic,
  export `generateStaticParams` and make sure the page has an SSG preview branch
  with real metadata/links. No host fallback rule is needed for a normal deploy
  with a broad fallback; with explicit rules, do not add it to the fallback list.
  Static/category pages must be generated for every build locale, or their
  hreflang must be derived from the actual exported paths.
- **Private or action route:** keep it under `(app)` or the existing noindex
  action tree; do **not** add `generateStaticParams` just to make direct links
  work. It is covered by the shell. If the host uses explicit rewrites, update
  the list in this document and in the host config.
- **New dynamic public entity:** it is exported only for entities present at
  build time. A broad fallback lets the URL open client-side, but crawlers get
  no prerendered content until the next `build:web`; the shell is noindex. If
  immediate indexing is required, trigger a rebuild on publish (or move the
  public surface to a server renderer); do not add a private-style shell route.
- **Language state:** enabled is admin intent; `published_version = version` is
  the runtime UI gate; `dist/<locale>` is the SEO/build set. Do not use the
  enabled list for canonical/hreflang or runtime URL validation without the
  published/exported intersection.
- **Build changes:** `createAppShell()` in `scripts/generate-web-seo.mjs` is the
  only place that builds the fallback. If Expo changes the root HTML shape or the
  hydration flag, the build fails with a clear error instead of silently shipping
  a mismatched shell. Update the function and its tests together.
- **Keep the root entry minimal.** The shell is cloned from `dist/index.html`
  (the root `<Redirect>`). If the root ever gains visible content or SEO markup,
  change the shell source deliberately so fallback loads do not flash stale
  content.
- **Do not switch `web.output` to `"single"`** (kills public SSG) **or to
  `"server"`** (adds a runtime) without revisiting this document.
- **Build environment:** run `npm run env:local`/`env:hosted` deliberately;
  the static build uses `.env.local` over `.env`. CI uses hosted values and no
  stale local override. `build:web` preflights the client plane and starts from
  a clean `dist/`.
- Run at least `npm test -- generate-web-seo` after changing the generator.
  Before deploying, rebuild and spot-check a direct load/refresh of a private
  route, a public queue page, and a non-default locale.

## Local verification

After `npm run build:web`, a simple static server with SPA fallback is enough:

```sh
npx serve dist --single
```

Then open both a prerendered page (e.g. `/en/queues/<id>`) and a client-only
page (e.g. `/en/owner/queues/<id>`), refresh both, and switch locale. The
client-only page must render the app without a React hydration error, and the
prerendered page must still contain real content in the HTML source.

## Native app deployment: push notifications

Remote push is **native only**; the web build has no push (`src/lib/push.web.ts`
is a no-op). The backend sends through the Expo Push API
(`backend/src/lib/notify.ts`), gated by `PUSH_PROVIDER`:

- `PUSH_PROVIDER=expo` — real sends through `https://exp.host/--/api/v2/push/send`.
- `PUSH_PROVIDER=noop` (default) — records the attempt and sends nothing (dev/CI).

The client registers an Expo push token on sign-in/app restore and posts it to
`POST /api/device-tokens`; sign-out removes it. Android needs the `freed-slots`
notification channel before the token request (created by `ensureAlarmChannel`),
because Android 13 shows the permission prompt only after a channel exists.

### Credentials (Android)

Two **different** artifacts are required — do not confuse them:

1. **`google-services.json`** — app build configuration. Gitignored; supplied to
   EAS as a **file** env var named `GOOGLE_SERVICES_JSON`
   (`eas env:set --type file`). `app.config.js` accepts either a path or the
   contents. Do not put `${VAR}` in static `app.json`: it is not interpolated and
   prebuild fails trying to open a literal path.
2. **FCM V1 service-account key** — the server credential uploaded to Expo via
   `eas credentials` → Android → **Google Service Account**. Expo's push service
   will not relay to Android without it ("Unable to retrieve the FCM server
   key"). This is not the same file as `google-services.json`.

iOS push uses the APNs key/certificate in EAS credentials for the bundle id.

### Expo Go vs development builds

Remote push is **unavailable in Expo Go on Android from SDK 53** (SDK 57 here);
use a development build (`npm run start:client`) or a preview/production build.
Local notifications still work in Expo Go. Simulators/emulators cannot receive
remote push; use a physical device.

### Verification

- Sign in once on a physical device and confirm a fresh `device_tokens` row.
- Trigger a push; the outbox row in `notifications` must reach `status='sent'`
  (failures keep `sent_error`, e.g. `DeviceNotRegistered`).
- Test with the app backgrounded: delivery is handled by the OS, not the app.
  Swiping the app away is fine; **Android Force stop** blocks notifications
  until the app is opened again. Disable battery optimization / allow autostart
  on aggressive OEM skins (Xiaomi, Huawei, Samsung, OnePlus).
- Tap routing: `freed_slot` → queue watch (requires `assignmentId`),
  `ticket_cancelled` → queue page, attendance types → event page.
  `booking_reminder` rows currently carry only `queueId` (no `type`), so their
  tap is a no-op — known gap.

### Email links and app handoff

Transactional emails build absolute links with `webUrl()` from `APP_WEB_URL`;
never hardcode a host. Dev uses the Tailscale web origin
(`http://pc.tail45dfdb.ts.net:8081`). Production must use the public HTTPS
origin (`https://arrivio.app`) so iOS Universal Links / Android App Links open
the installed app and fall back to the web page. That requires the `.well-known`
files (Apple Team ID, Play SHA-256), the host's AASA `Content-Type` rule, and a
native build with the domain associated. Do not use `arrivio://` in email —
mail clients do not reliably link custom schemes. See `TASKS.md` → Deep links.

## Discovery engine: launch configuration and operations

This section is the source of truth for all remaining live work. The implementation
has only been exercised locally. Do not infer hosting, production migrations, real
search inclusion, provider visits, or external citation improvements from unit tests.

### Database and service

Apply these migrations after the existing baseline/history is reconciled:

- `20261103000100_discoverability_lifecycle.sql`: reschedule/cancellation history
  and a frozen public venue when a date is cancelled.
- `20261103000200_discoverability_engine.sql`: transactional public-change queue,
  publications, notification retries, immutable audit cohorts and observations.
- `20261103000300_discovery_channel_checks.sql`: rollback state and simulated
  access checks.
- `20261103000400_admin_indexing_flags.sql`: protect organization/service
  indexing flags from direct owner writes, including custom values on insert.

They have been applied to the local Docker database only. Follow the baseline
migration repair procedure in AGENTS.md before any hosted migration operation.
The new internal tables are backend-only with RLS and revoked anonymous/client
grants. Public facts never contain RSVP identities, recovery links or credentials.

Only the platform-admin endpoint (`PATCH /api/admin/indexing`) changes indexing
flags. Owners can change listing/publication state; that also affects search
eligibility, but does not grant access to the indexing switch. Events inherit
their service/series flag. The database guard permits normal detail edits and
backend-authorized admin changes; apply it before exposing PostgREST in production.
Static pages and search-engine removals still depend on the verified rebuild/deploy
and external recrawl process described below.

Backend-only settings:

| Setting                         | Purpose                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `DISCOVERY_DEPLOY_ENABLED=true` | Enable worker endpoints and honest publication status after setup        |
| `DISCOVERY_SITE_URL`            | Exact HTTPS origin of the deployed site; must match the build origin     |
| `DISCOVERY_WORKER_TOKEN`        | Long random secret shared only with CI; rotate in both places            |
| `INDEXNOW_KEY`                  | Optional 8–128 character proof-file key; same value at build and backend |

The backend needs its normal hosted database/auth settings. Client and backend must
use the same Supabase plane. Keep service keys, worker token, hosting token and
AI-provider keys out of every `EXPO_PUBLIC_*` variable and static artifact.

### Opt-in CI and hosting

`.github/workflows/discoverability.yml` is disabled until the repository variable
`DISCOVERY_DEPLOY_ENABLED` equals `true`. First create the domain/TLS and Cloudflare
Pages project, prove the static-first shell rules above, and configure:

- Repository variables: `DISCOVERY_API_URL` (backend origin),
  `EXPO_PUBLIC_SITE_URL`, `EXPO_PUBLIC_API_URL`,
  `EXPO_PUBLIC_SUPABASE_URL`, `CLOUDFLARE_PAGES_PROJECT`.
- Repository secrets: `DISCOVERY_WORKER_TOKEN`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public client key, never service role),
  `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, optionally `INDEXNOW_KEY`.
- Backend settings from the table above, matching those CI values.

The checked-in worker targets Cloudflare Pages. Select a currently supported
Node release compatible with the installed Expo and testing dependencies before
enabling CI; the current workflow uses Node 20 for export only. A different host
needs a deliberate replacement of the deploy command, retaining the contract.
No build runs inside Fastify.

The workflow checks every 20 minutes, also on main pushes, manual runs and
`repository_dispatch: discovery-publish`. It claims pending changes before
installing dependencies, so an idle timer run does not build. Public changes
coalesce; counters, private designs and unpublished locale drafts do not trigger
exports. A timed reconciliation handles event end/horizon boundaries. New commits
and manual triggers force a publication even without a data change.

Only one publication is building at once, enforced by the DB and workflow
concurrency. A claim leases for 30 minutes; a failed/expired claim releases its
specific change IDs. Changes arriving during a build remain pending. CI must
finish within that lease (current job timeout: 25 minutes). Never enable a second
independent deploy pipeline for the same origin.

The timer is best-effort, not an urgent withdrawal SLA: GitHub scheduling can be
late. Cancellation and delisting changes have priority in the queue but still
require a full build/deploy. Manually dispatch for urgent corrections. If a
business requires immediate removal, use an edge deny/purge or reconsider SSR.
Estimate monthly usage from actual changed builds, main pushes and retries;
20-minute checks can run 2,160 times/month but idle checks do not deploy. Cloudflare
build quotas and the account's CI-minute budget must be checked before launch.

### Published artifact contract

After export the same sitemap-derived URL set produces:

- HTML with locale-appropriate visible facts and matching JSON-LD/FAQ.
- Sitemap index and locale sitemaps containing only eligible exported pages.
- `robots.txt`, a small experimental `llms.txt`, optional IndexNow proof file.
- `/.well-known/arrivio-discovery.json`, with publication ID, locale set, public
  fact snapshots and SHA-256 hashes of the actual HTML.

The worker checks audit errors, 20,000 total files and 25 MiB per file before
deploying. The manifest itself also has a 25 MiB acceptance limit. Serve the
sidecar and proof file as static files, not shell rewrites. Disable HTML
minification/rewriting features which alter bytes after export; hash verification
will reject them. Use CDN caching that revalidates the sidecar and HTML on deploy.

A build/deploy command returning success is insufficient: the completion endpoint
fetches the sidecar from the configured site origin and verifies a bounded sample
of actual HTML hashes. Only then are the claimed changes acknowledged and URL
deltas queued for IndexNow. Full site crawling is not claimed by this sample.
The admin displays pending/building/failed/deployed separately from external
search indexing. A manual local build with a generated ID is not a publication.

Scheduled notification retries survive restarts. IndexNow verifies the public
key proof, submits only changed/removed public URLs in bounded batches and backs
off failures. HTTP 200/202 means accepted submission, never proven indexing or
AI citation. Test this with the selected domain before switching it on.

### Search, training and WAF

The versioned crawler registry is `backend/src/shared/discovery-crawlers.json`.
Recheck its linked first-party documentation before launch and periodically
afterwards; tokens and provider rules evolve. No hardcoded UA version or IP list
is used.

`DISCOVERY_TRAINING_POLICY` is a build setting: `inherit` (default, no new
training opt-out) or `deny`. Choose it deliberately before launch. Search/fetch
agents keep the same private-route restrictions as the wildcard group: a specific
allow rule must not silently open action paths. Robots rules guide cooperative
crawlers; authentication/RLS enforce privacy.

Some controls combine training with other usage. In particular Google-Extended
also controls specified Gemini/Vertex grounding uses; rejecting it is not a
pure training-only change. Applebot-Extended is likewise a product token rather
than a separate HTTP crawler. User-triggered fetches have provider-specific
robots behavior. Do not promise that a blanket deny preserves every AI surface.
This project's policy does not bypass consent, paywalls or access controls.

Configure WAF/CDN from each provider's current official IP or verification
instructions. A user-agent string is spoofable: never turn a UA-only match into
a firewall allowlist or label it a verified provider visit. The admin probe sends
an explicitly simulated UA from our backend; its result means only that sample
requests returned the expected bytes. Real crawler visits require trusted edge
logs plus official IP/rDNS validation. Edge log ingestion and a verified-visit
metric are not configured in this MVP.

Verify domain ownership in Google Search Console and Bing Webmaster Tools, submit
the sitemap index, inspect representative en/es entity URLs, confirm robots/WAF
access with the providers' tools and record actual coverage/crawl evidence.
There is no universal sitemap submission endpoint for every AI product.
`llms.txt` is experimental and conveys no ranking/citation guarantee.

### Failure, retry and rollback

Keep the previous atomic deployment on build/check failure. The queue remains
pending or returns to retry, and the admin shows failure. If deploy succeeded but
verification failed, inspect origin/cache/rules and retry completion while its
claim remains active; otherwise publish a fresh build. Do not acknowledge an
unverified artifact manually in SQL.

For rollback:

1. Disable/stop the workflow and wait for any in-flight publication to finish or
   fail; a rollback callback refuses a concurrent build.
2. Restore the previous complete Cloudflare deployment atomically, including
   its original sidecar and proof file. Confirm the site origin serves that ID.
3. A trusted backend/CI operator sends an authenticated
   `POST /api/internal/discoverability/rollback` with `{"id":"RESTORED_PUBLICATION_UUID"}`.
   The normal complete endpoint is idempotent and does not perform rollback.
4. The rollback endpoint re-fetches and verifies the restored artifact, records
   it as current, resets changed/removed URL notifications and queues reconciliation.
5. Correct the code/data that caused the failure before re-enabling the workflow;
   otherwise the next build can immediately reintroduce the bad version.

Keep sufficient publication manifests/CI logs for the pilot and rollback window.
Establish a retention job and storage budget before sustained production use:
there is no automatic retention deletion yet. Store answer observations only for
authorized owners/admins; do not paste private customer data into manual audits.

### Public GEO pilot

Choose representative organizations and events/locales, including a cancellation,
and complete one baseline plus a follow-up after a concrete content improvement.
Use the owner panel's frozen question cohort across the same selected products.
Record the actual product/version, date, answer, source links, and explicit fact
checks; record unavailable/error outcomes too. Repeating reuses the original
queries, even if page facts change. A new topic requires a new cohort.

The default topic is a description excerpt, not automatic keyword research.
Enter a natural, neutral subject without the brand for meaningful discovery
tests. Evaluate branded, discovery and direct-URL extraction separately; the
headline citation rate uses discovery queries only. Compare exact-entity and
site citations; missing checks stay unknown, and competitor share needs a declared
reference set. No local synthetic test demonstrates a real citation lift.
Use analytics to verify referral attribution independently of answer observations.

Before launch prove: origin/plane guards; migrations/RLS; private direct-link
noindex shell; static-file precedence; actual export/hash verification;
language disable/delist removal; concurrent changes; failed build/retry; IndexNow
proof/acceptance; rollback; simulated-vs-verified crawl labeling; and the live
baseline/follow-up. Native owner-screen device review remains required separately.
