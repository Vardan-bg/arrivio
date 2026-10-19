# Web deployment

Status: the deployment **architecture is implemented and tested**, but **no host
is configured and nothing is deployed**. This document defines the contract the
chosen host must satisfy. It does not add a server or deploy config.

## Architecture

The web build is a static export with two page classes:

| Class | Examples | Output |
|---|---|---|
| Public SEO pages (SSG) | `/{locale}`, `/{locale}/browse`, `/{locale}/browse/{category}`, `/{locale}/browse/org/{id}`, `/{locale}/org/{id}`, `/{locale}/queues/{id}`, `/{locale}/events/{id}`, `/{locale}/features`, `/{locale}/features/{kind}` | real HTML per locale, generated at build time |
| Client-only routes | private `(app)` routes, `/{locale}/owner/queues/{id}/*`, `/{locale}/operator/queues/{id}/*`, `/{locale}/organizations/{id}/*`, `/{locale}/monitor/{id}/*`, `/{locale}/verify/{queueId}/{code}`, `/{locale}/queues/{id}/book`, `/{locale}/queues/{id}/watch`, `/{locale}/queues/{id}/operator/*`, `/{locale}/user/clients/{id}`, legacy `/attendance/{id}` | `dist/app-shell.html`, rendered client-side |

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

| State | Source | Immediate effect |
|---|---|---|
| **Translations published** | `language_resources.published_version = version` + versioned Storage file + `manifest.json` | Runtime UI can fetch/use the language |
| **SEO deployed** | `npm run build:web` + deployment of `dist/` | Prerendered locale pages, canonical/hreflang, sitemap, robots, and shell `__seo_langs__` exist |

A language must be **enabled and published** to be runtime-supported. A
**build-exported** language is the subset present in `dist/` after `build:web`.
Runtime-only languages use the noindex shell until the next export; they must
never be advertised in canonical, hreflang, or the sitemap.

`resolveBuildLanguages()` is the synchronization seam: enabled DB languages ∩
(bundled `en`/`es` ∪ published UI locales). The SEO postbuild derives the actual
build set from `dist/` and injects it into every HTML document; it never falls
back to the full default language registry.

## Build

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

## Future publish → CI/CD rebuild

Not configured yet. When hosting is chosen, the simplest flow is:

```text
Admin: Generate translation drafts
  -> Publish selected languages
  -> versioned Storage file + manifest updated
  -> backend admin endpoint calls a deploy hook (or GitHub repository_dispatch)
  -> CI runs npm run build:web with the hosted client env
  -> CI deploys dist/ atomically
```

Rules:

- Fastify only validates/records the admin action and calls the hook; it must
  **not** run Expo/Metro or a full SSG build.
- The hook URL/token are backend-only environment values (planned names:
  `SEO_DEPLOY_HOOK_URL`, optional `SEO_DEPLOY_HOOK_TOKEN`); no client secret.
- CI concurrency/debounce is preferable to a new job queue for the first version.
- If no hook is configured, publishing still updates runtime UI and the admin
  reports “SEO rebuild not configured”; a developer runs `npm run build:web`.
- Publishing is eventually consistent: runtime UI may update first, while SEO
  remains on the noindex shell until the rebuild deploys.
- A clean/atomic deployment is required so disabling a language or removing an
  entity removes its old static pages and hreflang links.

Implementation steps for a future agent:

1. Add a backend admin-only rebuild request (for example
   `POST /api/admin/seo/rebuild`) that validates `is_admin` and POSTs
   `SEO_DEPLOY_HOOK_URL`; do not spawn Expo/Metro.
2. Call the same hook from successful language publish/enable/disable/unpublish
   actions, after the manifest upload completes.
3. Add a CI workflow (or host build hook) that checks out the repo, installs
   dependencies, runs `npm run build:web` with hosted env, and deploys `dist/`.
4. Configure CI concurrency/debounce; return `queued` or `not_configured` to the
   admin. A build-status table is optional; add one only if operators need
   durable history.
5. Verify the launch checklist above before enabling the hook in production.
- Admin enable/disable/unpublish is implemented in the Languages tab
  (`PATCH /api/admin/languages/:code`, `POST
  /api/admin/language-resources/:code/unpublish`). These update the manifest
  immediately (the active admin session refreshes it fresh; other clients pick
  it up within the 60s manifest cache), so the runtime switcher changes without
  an SSG rebuild. Prerendered pages/hreflang/sitemap still require the next
  `build:web`/deploy.

Locally, keep it manual: `npm run env:local` (or `env:lan`), publish against the
local stack, then `npm run build:web`; no deploy hook is used. With hosted
hosting, set the hook only after the CI build and atomic deploy are verified.

### Prerequisites for the deferred deployment work

- Hosting project selected; production domain and TLS ready.
- `EXPO_PUBLIC_SITE_URL` is the real public origin.
- Hosted Supabase URL/anon key available to CI; no `.env.local` in CI.
- A static deploy target exists and deploys `dist/` atomically.
- The `locales` Storage bucket and backend service credentials work in the
  hosted project.
- CI concurrency configured so repeated publishes coalesce.
- Backend-only deploy hook secret (`SEO_DEPLOY_HOOK_URL`, optional token) is
  stored outside the client bundle.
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
- [ ] Deploy hook (when implemented) reports queued/failed state to the admin; Fastify never runs the build.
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
