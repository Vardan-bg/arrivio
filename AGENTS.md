# attnd.io

Cross-platform queue / event-booking / attendance app. One codebase (Expo
Router: iOS + Android + Web). International from day one (i18n, multi-region).
The web build is a static site with no service worker or web app manifest; it
is not an installable PWA.

## Stack

- **App**: Expo Router (React Native + React Native Web), TypeScript strict.
  SDK 57, React 19, RN 0.86.3, New Architecture.
- **Styling**: NativeWind (Tailwind classes via `className`). Config:
  `tailwind.config.js`, `babel.config.js`, `metro.config.js`. Content glob
  covers `src/**/*.{js,jsx,ts,tsx}`.
- **Backend**: Supabase (Postgres + Auth + Realtime + Storage + Edge
  Functions). Local structure under `supabase/` (migrations, functions).
  Client wrapper: `src/lib/supabase.ts`. Env vars: `EXPO_PUBLIC_SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (copy `.env.example` -> `.env`).
- **i18n**: i18next + react-i18next + expo-localization. Only English is bundled
  (`src/i18n/locales/en.json`). Other UI languages, including Spanish, use the
  admin-managed PG drafts and published Storage resources; do not bundle them.
- **Testing**: Jest + jest-expo + @testing-library/react-native for
  unit/component tests (`npm test`). Playwright for web e2e (`npm run
  test:e2e`), config in `playwright.config.ts`, specs in `e2e/`.
  **Note**: `@testing-library/react-native` v14 `render()` returns a
  Promise (React 19 concurrent) — always `await render(...)`.
- **Lint/format**: eslint-config-expo (flat config) + Prettier
  (prettier-plugin-tailwindcss sorts className strings). `npm run lint`.
- **Git checks (mandatory, for humans and AI alike):** verify `git config --get
  core.hooksPath` is `.githooks`; install with `node scripts/install-hooks.mjs`
  if needed. `pre-commit` checks staged support knowledge, then runs
  `npm run check` (knowledge, typecheck, lint and client tests). `pre-push`
  runs `npm run test:all` (the client gate plus backend tests). Let these hooks
  perform their full checks; do not run the same full gate manually immediately
  before the corresponding commit or push. If hooks are unavailable, run the
  equivalent checks manually before the operation. Never bypass hooks with
  `--no-verify` or push a red tree. Backend tests require the local database and
  `backend/.env.local` configuration described below.
- **Per-task regression rule:** before committing, run the smallest focused tests
  covering the change and add or extend tests when appropriate. The pre-commit
  hook supplies the broader client gate; the pre-push hook supplies the full
  gate. Repeat checks when subsequent changes or failures make earlier results
  stale; do not repeat identical full checks merely because a hook will run them.
- **Scratch artifacts** (screenshots, one-off scripts, temp files) go in
  `.tmp/`, which is gitignored — never commit them to the repo root.

- **Support knowledge freshness:** product changes require an explicit knowledge
  impact review. Run `npm run knowledge:check`; update and review affected guides
  in `support/knowledge/guides.json`, then review the overall product impact and
  run `npm run knowledge:build`. Follow `support/knowledge/README.md`. Never refresh
  review stamps automatically to make the gate green. Code, guide reviews and the
  generated backend bundle belong in the same commit. `check`, root build commands,
  pre-commit (including the staged index) and the Support knowledge CI enforce it.
  Hashes signal required review; they do not prove semantic truth. Crisp activation
  uses `CRISP_BOT_MODE` and the admin master switch; knowledge updates never change them.

## Local database (dev / tests)

Backend tests and manual testing should run against the **local Docker
Postgres**, not the hosted Supabase project (which is slow and rate-limited).

- `supabase start` boots the stack (Postgres 17, GoTrue, PostgREST, Storage,
  Realtime, Studio :54323, Mailpit :54324). DB at
  `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
- **`supabase db reset` works** — it applies a single **baseline migration**
  (`supabase/migrations/20260101000000_baseline.sql`). The pre-2026-10 migrations
  were **not** a linear-replayable history (hand-authored against the live DB;
  `queue_monitors`, `account_subscriptions`, and the `ticket_status` label rename
  to `waiting` existed only on live with no migration), so they were moved to
  `supabase/migrations_archive/` (kept for history, not executed). The baseline
  is a `pg_dump` snapshot of the live schema (source of truth) + cross-schema
  bits + reference data. **New changes append as later migrations as normal.**
- Rarely re-baseline from live with **`node scripts/local-db-snapshot.mjs`**
  (reads `backend/.env` `DATABASE_URL`; regenerates the baseline; then
  `supabase db reset`). Cross-schema bits live in `supabase/local/extras.sql`
  (the `on_auth_user_created` trigger on `auth.users` and the `queue-covers`
  storage bucket/policies — what a `public` dump can't carry).
- To get **realistic data** instead of an empty DB, run
  **`node scripts/local-db-pull-data.mjs`** (after `db reset`): copies live
  `auth.users` + the whole `public` schema into local. It preserves bcrypt
  hashes, so live accounts keep their passwords; the documented dev/test persona
  (`tester.vasya.pupkin@gmail.com`, `is_admin`) is reset to `testpass123` (see
  `DEV_TEST_EMAILS` in the script) so AGENTS.md and the e2e sign-in stay valid.
- **Manual test accounts for external integrations (Crisp, etc.):** use unique
  `+attndio-<purpose>-<suffix>` aliases of the documented developer mailbox
  `tester.vasya.pupkin@gmail.com`. Do not invent unrelated Gmail addresses or
  assume `@attnd.io` / `@*.test` is accepted. Verify the external provider
  actually accepts and restores the supplied email in its server session response
  or saved conversation; a successful SDK call or local getter is not sufficient. Keep synthetic `.test` addresses for isolated automated tests
  that mock external services. Create manual accounts only on the local data
  plane unless hosted creation is explicitly requested; preserve existing users.
  Current verified manual accounts and the checking procedure are documented in
  [docs/MANUAL_TEST_ACCOUNTS.md](docs/MANUAL_TEST_ACCOUNTS.md). Use this convention
  whenever creating or selecting future accounts for manual integration testing.
- Point the backend at it with a gitignored **`backend/.env.local`**
  (`DATABASE_URL` → :54322, `SUPABASE_URL` → :54321, local service-role key, and
  `SUPABASE_JWT_SECRET` = the local GoTrue secret so the backend's HS256 tokens
  are accepted by local PostgREST). `backend/src/config.ts` loads `.env` then
  `.env.local` (override). Delete it to fall back to the hosted project. The
  local JWT secret is `super-secret-jwt-token-with-at-least-32-characters-long`;
  the local service key is `sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz`.
- **Switch the whole data plane in one command** (`scripts/switch-env.mjs`):
  `npm run env:local` (client `.env.local` → local Supabase + API on 127.0.0.1,
  `backend/.env.local` enabled), `npm run env:lan` (same, auto-detected LAN host
  for a device; or `node scripts/switch-env.mjs local <host>` for Tailscale/the
  Android emulator's 10.0.2.2), `npm run env:hosted` (client falls back to
  `.env` = hosted project, `backend/.env.local` renamed `.env.local.disabled`),
  `npm run env:status` (resolved values + mixed-plane warning). **Both sides must
  be on the same plane:** a backend on the local JWT secret issues tokens hosted
  PostgREST rejects (401 on every read), and vice versa. Metro and the backend
  read env at startup — restart both after switching. `env:check` is wired as a
  pre-hook on every start script (client `prestart`/`prestart:client`/`preweb`/
  `preandroid`/`preios`, backend `predev`/`prestart`), so a mixed plane fails the
  boot instead of 401ing later. Start scripts are env-agnostic: `npm start`
  (Expo Go), `npm run start:client` (dev-client), `npm run backend:dev` (root).
- **Remote caveat:** the live project's migration history still lists the old
  versions and does not yet know the baseline. Before any `supabase db push`,
  run `supabase migration repair --status applied 20260101000000` so the baseline
  is not re-applied to production.
- **Restart Metro with `--clear` after a rebase** (or any git rewrite of files)
  while it is running: the Windows/OneDrive watcher can miss the rewrite and keep
  serving a stale transform — seen live as `global.css` custom properties
  (`--color-timelineCursor` et al.) missing from the injected CSS, which silently
  made themed chrome (timeline range handles) invisible while the JS bundle
  referenced the vars correctly.

## Domain model (see chat history / product doc for full detail)

One flexible primitive, three modes, shared backend concepts (org,
categories, operators, verification, notifications, analytics):

1. **Walk-in Queue** — FIFO/priority, live position, no fixed schedule.
2. **Scheduled Booking** — calendar + time slots, capacity per slot.
3. **Attendance/Check-in** — roster/RSVP, QR check-in, no position tracking.

Owner creation flow is a short wizard: pick mode first, then only show
fields relevant to that mode (progressive disclosure) — never expose the
full shared schema to the user directly.

## Conventions

- **Native analytics is opt-in.** Firebase Analytics auto-collection is disabled in `firebase.json`; collection starts only after the first-run app prompt or the Account → Security toggle. `src/lib/firebase-analytics.ts` no-ops on web and Expo Go. Firebase client configs are gitignored: Android uses the `GOOGLE_SERVICES_JSON` EAS secret, iOS the `GOOGLE_SERVICE_INFO_PLIST` file secret; iOS builds use dynamic frameworks via `expo-build-properties`.

- **Navigation uses links.** Give shared `Button` / `components/ui/pressable`
  an `href` for a known destination; keep the existing style and use `replace`
  when the transition replaces history. Web renders a real anchor so browser
  menus, Ctrl/Command-click and middle-click work. A companion `onPress` runs
  only for an ordinary same-tab activation and may cancel navigation with
  `preventDefault()`. Keep submissions, mutations, modal toggles and history-only
  Back controls as actions. Resolve async destinations before enabling a link;
  never wrap other links or action buttons in an anchor. Public/SSG links must
  pass their URL locale explicitly to `lhref`.

- **Button theme contract**: use the shared Button variants. Secondary/ghost actions
  rest transparent; use theme.buttonBorder / theme.buttonText and
  theme.buttonPressedBackground for temporary press feedback. Filled primary/danger
  actions pair their fill/pressed-fill tokens with textOnPrimary/textOnDanger.
  Custom outlined icon actions use buttonBorder too. Never change border, background,
  backgroundElement or backgroundSelected to fix button contrast: they also style
  unrelated surfaces/selections. Keep Colors and global.css variables in sync, and
  document any intentional semantic override near the component.


- Path aliases: `@/*` -> `src/*`, `@/assets/*` -> `assets/*` (see
  `tsconfig.json`).
- Component file names: kebab-case (`themed-text.tsx`, not `ThemedText.tsx`).
- `.web.tsx` suffix for web-specific implementations (platform split),
  matching existing pattern (`animated-icon.web.tsx`, `use-color-scheme.web.ts`).
- Expo's API surface moves fast — when in doubt about a current Expo/RN API,
  use the Context7 MCP (see below) rather than assuming from memory.
- **Layout under a native header:** screens that render inside the stack header
  must use `<SafeAreaView edges={['left','right','bottom']}>` from
  `react-native-safe-area-context`. The full inset double-pads on device (the
  header already applies the top inset) — it looks fine on web because web has
  no inset, which is exactly why this is easy to miss. Screens with
  `headerShown: false` (owner/operator/monitor) keep the default full inset.
- **Two route trees.** `src/app/[locale]/**` is the **public, locale-prefixed, anonymous**
  tree (home, browse, org, queue, event, features — crawlable and prerendered per locale);
  `src/app/[locale]/(app)/**` is the gated app for signed-in users. On a public page
  "not signed in" means an anonymous visitor (the header shows a Sign in button).
- **Queue visibility is not access control.** `queues.visibility='unlisted'` (every
  direct-link queue) means "not in browse/search/SEO", not "private": an `active`
  unlisted queue stays readable by id and by `public_code`, by design (G8). SWEO
  filters use `visibility`; RLS uses `status='active'` plus staff/admin. Do not
  "fix" that by hiding active unlisted rows — the shared link/QR is the product.
- **Git worktrees: edit in exactly one place.** Topic work happens in a worktree
  (`git worktree add ../arrivio-<topic> -b <branch>`) and reaches `main` only by
  merging from it. Rules learned the hard way:
  - **Never hand-edit files in the `main` worktree** while a topic worktree is
    active. Those edits drift from the branch, silently duplicate work already
    committed there, and are then either discarded or lost. Edit in the topic
    worktree; if `main` really needs a change, do it there deliberately and commit.
  - **After merging into `main`, sync its deps** when `package.json` changed: run
    `npm install` **with the `main` worktree as the working directory**. Running
    `npm install --prefix ../arrivio` from inside another package directory makes
    npm add the *current* package as a `file:` dependency of the target and create a
    junction `node_modules/<name>` → the other worktree (this happened; reverted by
    hand).
  - **Check the other worktree first** (`git -C ../arrivio status`) for uncommitted
    drift before you start, and port or discard it deliberately.
  - **Tool roots are a trap.** MCP/editor tools resolve paths against the *workspace
    root*, which is the **main worktree** even when you are working in the linked one —
    Serena's symbol edits land there (this is how the drift above actually happened).
    After any such call, check `git -C ../arrivio status`; prefer `edit`/`write` with
    **absolute paths inside the worktree**, or open the session rooted at the worktree.
  - **Keep worktrees short-lived**: merge, then `git worktree remove <dir>`. A
    worktree doubles `node_modules` (and OneDrive syncs both copies).
  - The pre-push hook runs the full gate **in the worktree you push from**, so a
    stale `node_modules` there blocks the push.

## Build / native config

- `app.config.js` (dynamic) wraps `app.json` so env vars resolve at build time.
  **Static `app.json` does NOT interpolate `${VAR}`** — putting one there made
  EAS try to open a literal `"${GOOGLE_SERVICES_JSON}"` path and the Android
  build failed in prebuild.
- Android push credentials (`google-services.json` + the **FCM V1 service
  account**), Expo Go vs development-build limits, and push verification steps:
  see `docs/DEPLOYMENT.md` → "Native app deployment: push notifications".
- `eas.json` and `app.config.js` are build-critical and must stay committed.

## Web SEO export, runtime UI localization & hosting

The public web build is a **static export** (`expo export --platform web`) plus a
post-export SEO step — **no SSR**. `npm run build:web` runs
`node scripts/switch-env.mjs check --client && node scripts/generate-web-seo.mjs --check &&
node scripts/clean-web-dist.mjs && expo export -p web && node scripts/generate-web-seo.mjs`.
The client check is intentionally separate from `env:check` (which also requires
the Fastify/local backend plane): a static build uses only the client Supabase
plane, and must never route through Fastify. **A deployable artifact must be
built with `npm run build:web:prod`**: it loads only `.env.production*`, runs the
export with `EXPO_NO_DOTENV=1`, and generates the CSP/SEO output from the same
environment. `build:web` is a developer preview; with a local `.env.local` it can
bake a local API/Supabase origin into the CSP while the bundle uses production,
which blocks the deployed API. Output in `dist/`:

- per-locale HTML (`dist/<locale>/...`), prerendered with that locale's isolated
  i18n instance so the chrome is actually localized (not English fallback);
- `dist/app-shell.html` (and the normalized `dist/index.html`) — a non-hydrating,
  noindex client shell for routes with no prerendered HTML; it serializes the
  **actual exported locale set** as `__seo_langs__`, sets document `lang`/`dir`
  from the URL locale, and lets Expo Router resolve the actual path. Hosts must
  serve static files first and send only requests with no matching static file
  to the shell (200). Full deployment contract + Cloudflare/Netlify/Vercel
  recipes: `docs/DEPLOYMENT.md`;
- `dist/sitemaps/<code>.xml` — one per locale, with `xhtml:link` hreflang
  alternates for paths that exist in each locale;
- `dist/sitemap.xml` (sitemap index) + `dist/robots.txt`.

Invariants (do not regress):
- **Export locales are build-resolved, not hardcoded**: enabled DB languages ∩
  (bundled `en` ∪ published UI locales) — `resolveBuildLanguages()` in
  `src/lib/i18n/build.ts`. The build **fails** if the language list or a required
  locale resource cannot be loaded; `SEO_ALLOW_FALLBACK=1` is the only opt-out
  (offline local builds).
- **Legal notices are English-only.** They are excluded from machine
  translation (`UNTRANSLATED_SECTIONS`), so `generateSeo({ englishOnly: true })`
  canonicalizes every locale path to `/en/legal/...`, emits no hreflang
  alternates, and `ENGLISH_ONLY_PATHS` in `scripts/generate-web-seo.mjs` lists
  them only in the `en` sitemap. Do not add them to the translatable feed or a
  non-en sitemap.
- **hreflang/canonical and sitemaps only reference exported pages.** The HTML
  uses the same set via `src/lib/seo/available-locales.ts` (serialized as
  `__seo_langs__` so the client matches the prerendered HTML); sitemaps are
  derived by scanning `dist/` and filtered by `is_indexable`.
- **Hydration payloads are keyed per page (`seoDataId`), never a shared DOM id.**
  `SeoData`/`readInitial`/`readInitialDiscovery` derive the script id from the
  reader's cache key; expo-router keeps the previous screen mounted, so the old
  single `__seo_entity__` element let home parse the org page's entity as its
  feed and crash (`initialFeed.events.length`).
- The export is **hosting-independent** and runs locally today. Weekly/manual
  regeneration is a future scheduling option — **no CI/deploy is configured**.
- **Build env precedence is the same as Expo/backend:** `.env.local` overrides
  `.env`; the postbuild SEO step must read that same client plane, or sitemap/
  hreflang entities can come from a different database than the HTML. The build
  starts with a clean `dist/` so disabled languages/removed entities cannot leave
  stale indexable pages.
- **Translations published ≠ SEO deployed.** Publishing writes the versioned
  locale file + manifest to Storage and makes the UI locale live. SSG/sitemap/
  hreflang/canonical/robots only update at the next `build:web`. Until then,
  runtime-only languages are served by the noindex shell. The future CI/deploy
  hook (documented in `docs/DEPLOYMENT.md`) is not configured; do not build
  inside Fastify.
- **Public pages are SSG; private/action pages use the shell.** Do not add
  `generateStaticParams` to `(app)`, verify, book/watch, or operator routes just
  to make direct links work; that creates stale, unbounded private artifacts.
  Keep the route classes and host rules in sync with `docs/DEPLOYMENT.md`.
- **Runtime vs build locale sets are distinct.** `LocaleProvider.runtimeLocales`
  is bundled UI + the published Storage manifest, intersected with enabled DB
  languages. `availableLocales()`/`__seo_langs__` is the actual exported `dist`
  set. A runtime-only language may render through the shell but must stay
  noindex until a rebuild exports it.
- **Language lifecycle is admin-managed.** The Languages tab can enable/disable
  a language and unpublish its resource. Enable/disable and unpublish call the
  backend, refresh `manifest.json` from enabled published rows, and update the
  manifest cache (other clients see it within the 60s cache TTL); they take
  effect in the runtime switcher without a rebuild. SEO pages/hreflang/sitemap
  still change only at the next `build:web`/deploy. `en` is always required by
  the build export and is not toggleable.
- **The site origin is guarded.** `EXPO_PUBLIC_SITE_URL` is baked into
  canonical/og:url/hreflang, the sitemaps and `robots.txt`, so `build:web` runs
  `generate-web-seo.mjs --check` **before** `expo export` and **fails** on a
  localhost/missing value — a deployable build must never publish canonicals
  pointing at a dev server (and GSC would reject the sitemap). A local preview
  export opts out with `SEO_ALLOW_DEV_SITE_URL=1` (mirrors `SEO_ALLOW_FALLBACK`).

**Runtime UI localization (kept independent of SEO).** Generated locale JSON is
stored in PG (`language_resources`, source) and published by the backend
(`/api/admin/language-resources/...`) to the public `locales` Storage bucket as
`manifest.json` + versioned `<code>.<version>.json` (immutable cache). The PG row
is the **draft**; `published_version`/`published_at` record what is live in
Storage, `GET /api/admin/language-resources` lists draft-vs-published state (and
`/:code` returns one draft's data). The translation worker saves each finished
locale as a PG draft **before marking the job done** — a closed or refreshed
admin screen loses nothing; the panel only marks failed languages and publishes
the checked selection. The app
loads them at runtime (`src/lib/i18n/runtime.ts`, AsyncStorage-cached, bundled
`en` fallback); the static export fetches the same files at build time. A
language can be published for the app before its SEO pages are regenerated.
**Manifest invariant:** the manifest lists only rows with
`published_version = version` — a generated draft has no uploaded file, so
listing it makes the app fetch a 404 and silently fall back to English.
`publishLanguage`/`publishAll` therefore upload the file, **mark published, then
rebuild the manifest**; never build it from all rows. Any test that writes or
publishes `language_resources` must snapshot/restore the rows
(`snapshotLanguageResources`/`restoreLanguageResources`) and call
`refreshManifest()` after restoring published rows — the suite once wiped the
dev `hy` draft, published a 2-key test file and dropped hy from the manifest
(app fell back to English).

**Future static hosting: Cloudflare Pages Free (preferred).** Not configured yet;
deployment architecture, fallback rules, static-file precedence, 404 behavior,
Cloudflare/Netlify/Vercel setup, and the future publish→CI rebuild contract are
documented in `docs/DEPLOYMENT.md`. Admin publishing must eventually call a CI/
deploy hook, never run an SSG build inside Fastify. Benefits: atomic deploys (each
deploy replaces the previous, instant rollback),
global CDN, unlimited requests/bandwidth, free TLS + custom domains, static-only.
Limitations to watch:
- **20,000 files per deployment on Free** (100k on Pro). 40 locales × entities
  approaches this — check the `dist/` file count before enabling more SEO
  languages (per-locale HTML multiplies fast).
- 25 MiB max file size, ~500 builds/month, no server runtime.
- Deployment (when chosen): `npx wrangler pages deploy dist --project-name
  attndio` (or the Git integration). Regeneration = `npm run build:web:prod`
  then deploy; weekly cron / manual trigger is the intended cadence.
Alternatives: Netlify or Vercel (static). Do **not** host the site on Supabase
Storage (non-atomic, no purge) — Storage is only for UI locale files + covers.

## MCP tools available in this project (`opencode.json`)

- **context7** — fetch current, version-accurate docs for a library (Expo,
  Supabase, RN packages) directly into context. Use before writing code
  against an API you're not 100% sure of.
- **playwright** — browser automation. Use to actually load the web build
  and verify a flow/screenshot instead of assuming.
- **serena** — semantic code navigation/editing (symbol-level, via language
  server). Prefer this over reading whole files once the codebase grows
  past a handful of files — jump to/edit a symbol directly instead of
  dumping full file contents.
- **supabase** — direct DB/schema access. **Enabled** in `opencode.json` with
  `--project-ref=fyzchsflflierppheiix` + `SUPABASE_ACCESS_TOKEN` (the production
  project; the old hosted development project `rovtsngskplyehdcfarr` was
  removed, so local development uses the Docker stack via `npm run env:local`).
  Use it for schema inspection, ad-hoc SQL, and `generate_typescript_types`.
- **sentry** — remote MCP (`https://mcp.sentry.dev/mcp/attndio`, OAuth, org
  `attndio`; projects `attndio-app` / `attndio-api`). Configured in the **global**
  `~/.config/opencode/opencode.json`, not this repo's. Use `search_issues` /
  `search_errors` with `is:unresolved !environment:development` for triage;
  `search_logs` covers backend `warn` logs (the API ships Pino `warn` via
  `pinoIntegration`, `error`/`fatal` become issues) — the app still sends only
  error events, never logs.

## SEO mode

When the user says "start seo mode" / "запускай seo mode" / "SEO mode", read
`docs/SEO_MODE.md` and follow its daily cycle: pull GSC/Bing/Yandex/GA data, pick
prioritized actions, implement, verify, log, report. It is the standing
discoverability operator playbook — SEO plus AEO/GEO/LLMO/AIO, Bing AI
Performance and Yandex Webmaster/Alice AI, not just indexed pages. Goal:
organic clicks and AI citations.
Each run starts by executing the previous report's "План на завтра" from
`docs/SEO_DAILY.md`, then does new work and rewrites today/tomorrow. Keep its
state, keyword map, backlog and daily log up to date; re-evaluate strategy
weekly and monthly instead of repeating the same tactics. Prefer bulk APIs and
repeatable scripts over manual work (Bing URL Submission API, IndexNow, Yandex
recrawl UI), research current best practices for each engine, and test
policy-safe new channels. Browser work is allowed in this mode: open any
public/GSC/directory/competitor page and act manually via Playwright or T3
preview, following the guardrails in the playbook.

## Session work

### Multilingual /best guides + exact Languages coverage (2026-11-30)

Two gaps closed: the admin Languages panel could silently lag new `en.json` keys, and the five
2027 buyer guides were hardcoded English with `englishOnly: true` / `ENGLISH_ONLY_PATHS`.

- **Coverage freshness.** `total` still comes from the packaged
  `backend/src/shared/en-locale.generated.json` (releases ship only `backend/dist`), but the
  backend now regenerates it on `predev` and `prebuild`, so a restart/deploy always matches the
  current `en.json`; `npm run check` still fails when the committed copy lags. `translated` stays
  the stored per-draft count, so once new keys land existing drafts immediately report partial
  coverage (`translated < total`) and the Fix dialog lists them as missing. Regression:
  `backend/tests/language-entry.test.ts` — a full draft minus one source key reports
  `translated = total - 1`.
- **Articles are now translatable.** Copy moved from `src/lib/marketing/best.ts` into `en.json`
  under `best.*` (numbered objects, because `flattenLocale` walks plain objects only; table cell
  `href`s stay in `best.ts` as `bestLink` paths, so links are never sent to a translator).
  `[slug].tsx` / `index.tsx` walk the English shape (`bestShape`) and render every leaf via
  `t()` with an English `defaultValue`; `/help` links the guides in every locale. Removed
  `englishOnly` and the `/best*` entries from `ENGLISH_ONLY_PATHS`, so each exported locale gets
  its own canonical, hreflang alternates and sitemap entry. Untranslated locales fall back to
  English until that locale is regenerated/published.
- **Bundle note.** Expo exports every route into the entry chunk, so a separate article JSON did
  not help; the entry grew ~38 KB and `WEB_ENTRY_BUDGET_BYTES` was raised to 3,600,000 (build
  reports 3,557,936 bytes / 982,564 gzip).
- **Build-plane gotcha.** `expo export` (production mode) loads `.env.production.local`, which
  points at the live Supabase project even when `.env.local` is the local stack; the verified
  build therefore read live published locales. Force `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`
  when you need local-only resources, and remember live drafts lack `best.*` until regenerated.

### DB load: per-locale AI checkpoints, job retention, Crisp sweep (2026-11-24)

The Free Supabase instance was swapping during locale jobs. `pg_stat_statements` showed the top
statements were `update ai_jobs set result=..., input=jsonb_set(...)` (285 calls / 614 s) and the
cancel check (223 / 88 s), both detoasting the multi-MB `input`; `crisp_bot_events` also took ~133k
UPDATEs from the 2-second `maintain()` sweep (every old event was re-cleared unconditionally).

- `ai_job_checkpoints(job_id, locale, checkpoint)` (migration `20261124000100`) holds per-locale resume
  state, so a chunk write touches KBs instead of the whole input. `ai_jobs.cancel_requested` replaces
  the input flag. `input.source` keeps the source snapshot; the migration moved existing checkpoints
  and trimmed old inputs and `result.files` bodies.
- `result.files` is codes only (`{code:true}`); drafts remain in `language_resources`.
- `cleanupAiJobs` (hourly from the worker pass) drops the source after 1 day, checkpoints after 7 days
  and old jobs after 30 days. The Fix dialog reads the locale's checkpoint row, falling back to
  `result.progress.failures`.
- Crisp `maintain()` runs every 60 s (not 2 s) and only updates old events that still have a payload
  or response; `processNext` keeps its 2 s cadence.
- Pool `max` stays 10: five `LISTEN` connections (realtime, AI jobs, freed slots) are permanent.
- Tests: `ai-job-cleanup.test.ts`, the Crisp clean-event `xmin` case, and updated
  `translate`/`job-scope`/`locale-job-enqueue`/`ai-job-stop` suites.

### Admin locale egress: stored counts + compact job polling (2026-11-24)

The Languages panel was pulling multi-MB JSON from the live DB every 5 seconds while a
translation job ran (Supabase metered it as network egress): the resource list re-read every
`language_resources.data` and the job poll selected `result.files` (every generated locale file).

- `language_resources.translated_count` (migration `20261124000000`) stores source-key coverage
  on write (`countTranslatedLeaves`); `listLanguageResources` reads one integer per row. The Fix
  dialog reads the locale's `ai_job_checkpoints` row (falling back to the result progress slice)
  instead of the whole job.
- Locale-job polling (`getLatestLocaleJob`) returns `progress` plus file codes rebuilt from
  `progress.completed`; the `result.files` bodies are never selected. `getAiJob(/:id)` keeps the
  full result for the single post-completion read and tests.
- Regression: `backend/tests/ai-job-compact.test.ts` (no file bodies over the poll query),
  extended `locales`/`language-entry` suites (stored count), backend `translate`/`job-scope`.

### SEO image dimensions + sharing on queue/org/event (2026-11-01)

Closed the local half of `TASKS.md` §L; the hosting/GSC and Apple/Play deep-link items stay
external.

- **Structured data image size.** `coverImageObject` in `src/lib/seo/jsonld.ts` runs the stored
  cover through the same `ogImageUrl` 1200×630 Supabase `render/image` crop as `og:image` and
  declares `width`/`height` **only when the render endpoint produced it** — an external cover
  keeps its own URL and no size claim. `OG_IMAGE_SIZE` now lives in
  `src/lib/images/variants.ts` (generator + JSON-LD share it). The brand-card nodes
  (`WebSite.publisher.logo`, `WebPage.primaryImageOfPage`) declare the real 1200×630 asset too.
  Note: `variants.ts` reads `EXPO_PUBLIC_SUPABASE_URL` at module scope, so the dimension test
  uses `jest.isolateModules` with the env set (same pattern as `og-image.test.ts`).
- **ShareRow everywhere.** The events share card now also renders on the loaded queue page
  (before the ticket/booking block) and on the org page (after discovery/FAQ). A native-only
  "More…" chip calls RN `Share.share({ message, url, title })`; web omits it, so SSG and
  hydration match. The event Share block gained a "Show event QR" toggle that renders the public
  event URL via `QRCodeDisplay` for posters/at-venue use — the post-RSVP check-in QR is separate.
- Queue/event SSG preview branches stay as before (crawlable links only); the share/QR controls
  live in the interactive branches, while the org page (which renders its snapshot directly)
  includes ShareRow in the prerendered HTML.
- Regression: `src/__tests__/seo-generator.test.ts` (cover → render URL + 1200/630, external
  cover keeps no dimensions, brand-card nodes), full client suite 956, `tsc`, `eslint`,
  `npm run build:web` (local DB). Knowledge: `app-overview` gained a sharing step; the six
  affected guides + product reviewed; bundle rebuilt.
- **Local build gotcha:** the LAN/Tailscale Supabase host (`pc.tail45dfdb.ts.net:54321`) fails
  the SSG fetch with `self-signed certificate in certificate chain`. Build against
  `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` (process env overrides `.env.local`).

### Personal queues: account analytics, visibility contract, short alias (2026-11-01)

Closed the G6/G8/G9 tails for queues without an organization.

- **G6 — analytics scope is the account.** New
  `GET /api/account/analytics/{free,premium}` report every queue the account owns,
  including direct-link queues; organization endpoints remain the org-only subset.
  The analytics builders are shared in `backend/src/routes/analytics.ts`; premium
  still gates on the account plan (`analytics_premium`). `AnalyticsReport` is one
  component used by `/organizations/[id]/analytics` and the new `/owner/analytics`,
  linked from the owner dashboard and a direct-link queue's management header. The
  free view now shows ticket totals and top queues, and 0..1 rates render as real
  percentages. Invalid `period` values return 400 instead of silently meaning all time.
- **G8 — decided listing-only.** An active unlisted queue stays readable by id (and
  short alias); browse/search/SEO only filter listings. The management screen states
  that unlisted is not an access restriction and copies the public link.
  `backend/tests/queue-visibility.test.ts` proves the anon read by id/alias and that a
  paused queue is not exposed, so a future RLS "tightening" fails loudly.
- **G9 — short public alias.** Migration `20261110000000_queue_public_code.sql` adds
  an immutable, unique `queues.public_code` (`q-` + 12 hex derived from the UUID),
  backfills and exposes it on `queues_with_content` via the established
  `security_invoker` wrapper. `/<locale>/q/<code>` resolves the alias and redirects
  to `/queues/<uuid>`; it is noindex and client-resolved (no alias pages in the
  static export). The UUID remains canonical for SEO/sitemap/analytics.
- Regression: `backend/tests/account-analytics.test.ts` (scope, isolation, premium
  gate, invalid period), `queue-visibility.test.ts` (anon id/alias, non-active,
  immutability), `src/__tests__/analytics-and-short-links.test.ts` (endpoints,
  percentage, alias resolution/URL) and the updated `public-routes` noindex list.

### Backend logs in Sentry via Pino (2026-11-01)

Backend keeps Pino as its only logger and now forwards selected levels to
Sentry (`backend/src/lib/sentry.ts`), so warnings from Resend/AI/realtime/email
work no longer die in stdout.

- `Sentry.pinoIntegration({ error: { levels: ['error','fatal'] }, log: { levels: ['warn'] } })`.
  Levels are pinned deliberately: integration defaults are **all** levels as
  Sentry Logs (one per Fastify request) and **none** as issues.
- Logs are a separate dataset: `dataCollection`/`beforeSend` never apply to
  them. `beforeSendLog` runs the new `scrubLog` in
  `backend/src/shared/observability.ts` — scrubs message + attributes (pino
  repeats the message as `msg`) and **removes** client network identity
  (`req.remoteAddress`/`remotePort`, `ip`, `x-forwarded-for`), which
  `scrubEvent`/`dataCollection` do not cover. Never add `Sentry.setUser`:
  scope `user.email` is copied into log attributes automatically.
- Known caveat: a 5xx is captured twice — `fastifyIntegration` and the pino
  error level (`mechanism auto.log.pino`, `handled: true`). Accept or
  `pinoIntegration.untrackLogger(app.log)`; `flushSentry()` on shutdown covers
  the log buffer.
- `info`/`debug`/`trace` stay on stdout: the API has no file sink or rotation,
  so "kept on the server" means host log retention.
- Regression: `backend/tests/sentry-config.test.ts` (pinned levels + log
  scrubbing), `backend/tests/observability.test.ts` (`scrubLog` units).

### Social sign-in: Google, Apple, Telegram, LinkedIn (2026-11-01)

Added optional third-party sign-in on top of the app's own auth (Fastify signs
the session token; there is no Supabase Auth usage here).

- **Flow is server-side authorization-code.** `GET /api/auth/oauth/<provider>/start`
  stores a hashed, 10-minute state (PKCE verifier, OIDC nonce, platform, locale,
  post-login path, policy versions) and redirects to the provider. The callback
  consumes the state (one-time delete), exchanges the code, verifies the identity
  token/HMAC, and redirects to the app with a **one-time code** (never a token):
  `<APP_WEB_URL>/<locale>/oauth-callback` or `<scheme>://oauth-callback`.
  `POST /api/auth/oauth/exchange` returns the normal login payload (token, user,
  profile, redirect). Codes are single-use, 120 s.
- **Backend**: `src/routes/oauth.ts`, `src/lib/oauth/{providers,jwt,accounts}.ts`,
  `src/lib/auth-session.ts` (token/profile helpers extracted from `routes/auth.ts`).
  Provider HTTP is plain `fetch`; WIF/JWKS verification is `node:crypto` only (no
  new dependency). Apple's `client_secret` is an ES256 JWT minted and cached in the
  API from the `.p8` key. Telegram Login is standard OIDC (PKCE + id_token/JWKS);
  BotFather registers the allowed callback URLs.
- **Config** (backend only, each provider optional; `GET /api/auth/oauth/providers`
  advertises only configured ones): `OAUTH_CALLBACK_BASE_URL` (defaults to
  `PUBLIC_API_URL`), `OAUTH_GOOGLE_*`, `OAUTH_APPLE_{CLIENT_ID,TEAM_ID,KEY_ID,PRIVATE_KEY}`,
  `OAUTH_TELEGRAM_{CLIENT_ID,CLIENT_SECRET}`, `OAUTH_LINKEDIN_*`. Setup walkthrough:
  `docs/AUTH_PROVIDERS.md`. Redirect URI is
  `<OAUTH_CALLBACK_BASE_URL>/api/auth/oauth/<provider>/callback`. One client per
  provider serves local + live where the provider allows multiple callbacks
  (Google, Telegram); Apple/LinkedIn need HTTPS and a tunnel for local testing.
  Apple is still unconfigured (plan in `docs/DEPLOYMENT.md`).
- **Migration** `20261109000000_oauth_login.sql` (applied locally only):
  `auth_oauth_identities` (RLS on, no policies), `oauth_login_states`,
  `oauth_login_codes`. Nothing public; PostgREST cannot touch them.
- **Account rules**: identities are `(provider, subject)`. Linking to an existing
  account requires the provider email to be verified **and** the account to have
  confirmed that email — otherwise `email_conflict` ("use your password").
  Telegram has no email, so Telegram-only accounts have `email = null`. New
  accounts record `account_consents` with the versions sent at start; a stale
  client is refused (`terms_version_mismatch`) rather than recording unseen
  consent. Social-only accounts have `profile.has_password = false`.
- **Passwordless accounts**: `/api/account/delete` no longer requires a password
  when the account has none (typed email still required; a Telegram-only account
  types `delete`). The security screen hides the change-password form and points
  to Forgot password. This keeps App Store self-service deletion working.
- **Client**: `src/lib/api/oauth.ts` (provider discovery, start URL, native
  `openAuthSessionAsync`), `src/components/social-auth-buttons.tsx` (+ brand SVG
  icons), `/[locale]/(auth)/oauth-callback` (`AuthContext.completeOAuth`) and the
  noindex root deep-link forwarder `src/app/oauth-callback.tsx`. Buttons appear on
  sign-in and sign-up; sign-up reuses the existing consent checkbox.
- **Gotchas**: Expo Go cannot receive the custom scheme, so social sign-in needs a
  dev/production build. Provider credentials and app verification (Apple Services
  ID domain, Google consent screen, Telegram Login Widget URLs, LinkedIn product
  approval) are still external — no live round trip was run yet; Google,
  Telegram and LinkedIn credentials are now configured in the local env.
- Regression: `backend/tests/oauth.test.ts` (14: state replay, full Google
  exchange with a locally signed id_token/JWKS, verified/unverified linking,
  Telegram OIDC PKCE + id_token/audience checks, LinkedIn userinfo, passwordless
  deletion, audience rejection, Apple secret), `src/__tests__/oauth-client.test.ts`
  (4). Backend tsc/eslint + client tsc/eslint/jest green; knowledge reviews and
  bundle updated (`account-deletion`, `reset-password`, `app-overview`,
  `app-roles` + product).

### Auth screens redesign (2026-11-01)

- Shared `AuthScreen` (`src/components/auth-screen.tsx`): SafeAreaView +
  KeyboardAvoidingView + ScrollView, so every form scrolls on short screens and
  the keyboard never hides the CTA; on web ≥900px it pairs the form card with a
  brand/aside column instead of a narrow centered box.
- Compact form rules: placeholders only (no field labels), one row of icon-only
  social buttons, text actions on one line (`Forgot password? · Create account`)
  and role switches (`Personal account? Personal sign-in`, `Manage an
  organization? Business sign-in`) through the shared `AuthLinks`/`AuthSwitch`/
  `AuthLink` controls. Every auth screen shares the same primary Button, link
  and social-icon styling; the legal footer is a compact block below the card.
- **Role tabs + same-account business role.** Sign-in and sign-up cards carry
  Personal/Business tabs (`AuthRoleTabs`), and a signed-in visitor sees a panel
  instead of a form that opens the app or business dashboard and explains that
  the business role is added **inside the app** (settings menu → Add business
  tools). `POST /api/account/become-owner` only flips
  `profiles.is_queue_owner` (the `handle_new_queue_owner` trigger creates the
  draft organization); it is idempotent and can never grant admin/reviewer.
  `AuthContext.enableOwnerRole` refreshes the profile and switches the view, so
  no logout or second account is needed. Owner sign-up also offers social
  sign-in: the OAuth redirect carries `intent=owner-signup`
  (`withAuthIntent`/`splitAuthIntent`) and `completeOAuth` upgrades the created
  or linked account in the same session. Regression:
  `backend/tests/account-roles.test.ts`, `src/__tests__/auth-redirect.test.ts`.
- Applied to customer sign-in/sign-up, owner sign-in/register, operator
  sign-in, monitor sign-in, forgot/reset password. Owner sign-in is "Business
  sign-in", owner registration is titled "Create a business account" with a
  "Create account" submit, and owner/operator screens offer social sign-in with
  a role redirect (`/owner`, `/operator`) plus a link back to personal sign-in.
  The sign-in email keeps `autoComplete="username"` (password-manager test
  depends on it); new-account forms use `autoComplete="email"`.
- No-email accounts (Telegram, hidden Apple relay) are supported: push is the
  only reminder channel, no email password recovery, deletion confirms with
  `delete`. Documented in `docs/AUTH_PROVIDERS.md` → "Accounts without email";
  an add-and-verify-email action in Account security is the follow-up.

### Auth/API abuse hardening (O11, 2026-11-01)

- **Rate limits** (`backend/src/lib/rate-limit.ts`) cover login, signup,
  email-exists, password reset/change, account deletion (existing) plus
  `POST /api/invitations/redeem` and guest RSVP/cancel. Keys combine
  `request.ip` with the account/email identity; `sendRateLimited` returns `429`
  with `retryAfter` in the body and a `Retry-After` header. The in-process
  bucket is per replica; the Cloudflare WAF rules in `docs/DEPLOYMENT.md` are
  the edge layer for a scaled deployment.
- **`TRUST_PROXY` is mandatory in production** (hop count, CIDR list, or
  `false`; `true` is refused). `BODY_LIMIT_BYTES` (default 1 MiB) is passed to
  Fastify. Both are checked in `production-config.ts` and documented in
  `backend/.env.production.example`.
- **CORS** stays an exact allowlist (`CORS_ORIGIN=*` fails startup); only
  Accept/Authorization/Content-Type/X-Requested-With are allowed headers.
  `buildApp` takes a `corsOrigin` test seam so the rejection path is tested.
- **API headers** (`backend/src/plugins/security-headers.ts`): restrictive CSP,
  nosniff, frame denial, referrer, permissions, COOP/CORP, production HSTS, and
  `Cache-Control: no-store` for auth/account/invitation/registration paths.
- **Static headers**: `generate-web-seo.mjs` writes `dist/_headers` with HSTS,
  CSP, frame/referrer/permissions/COOP. It **merges `public/_headers`** — do not
  overwrite the file outright or the AASA/assetlinks `application/json` rules
  disappear. CSP allows the Expo inline scripts/styles, API + Supabase
  http/ws origins, CARTO map style/tiles, flag icons and Crisp
  (including the relay socket). IP region detection is same-origin (the Pages
  Function `/geo/ip-region`), so it needs no foreign connect origin. An HTTP
  preview keeps http/ws origins and omits
  `upgrade-insecure-requests`. Rebuild after changing API/Supabase origins.
- **Failed logins** log `auth.login_failed` with reason, hashed email and IP —
  never the password, token or raw email. Request logging already strips query
  strings and headers.
- **Limiter gotcha:** each bucket prunes against its own window. A global sweep
  using the caller's (shorter) window would reset an hour-long signup bucket
  whenever a 15-minute login request ran the prune after 15 minutes — covered by
  `backend/tests/rate-limit.test.ts`.
- Regression: `backend/tests/security.test.ts` (8), `rate-limit.test.ts` (4),
  `production-config.test.ts` (26), `src/__tests__/generate-web-seo.test.ts`;
  full client 933 / backend 1061 green. Live checks: dev `/health` headers,
  static build loads under the CSP with only the expected foreign-origin CORS
  rejection on the `:8443` preview.
- **Still external:** Cloudflare WAF/bot rules for `/api/auth/*`,
  `/api/invitations/redeem`, RSVP and the API overall, plus the deployed-host
  header scan. `npm run knowledge:check` is red for unrelated in-flight slices
  (reset-password, account-deletion, pricing, attendance reminders, editorial);
  review those guides deliberately — do not refresh stamps.

### Observability: Sentry, health probes, worker heartbeats (2026-11-01)

- **Sentry app + API.** `src/lib/sentry.ts` initialises at root-layout module
  scope and wraps the root component; no `EXPO_PUBLIC_SENTRY_DSN` = strict
  no-op (including SSG export/Jest). `backend/src/lib/sentry.ts` initialises
  before Fastify, registers `fastifyIntegration` (5xx/unhandled route errors) and
  captures unhandled rejections/exceptions; `flushSentry()` runs on shutdown.
  `@sentry/react-native` 7.x is added by `expo install` and the
  `@sentry/react-native/expo` plugin (org/project from `SENTRY_ORG`/
  `SENTRY_PROJECT`) is in `app.config.js`.
- **PII.** `backend/src/shared/observability.ts` is shared by both SDKs. The
  app sets `sendDefaultPii: false`; the API pins Sentry v11's restrictive
  `dataCollection` (v11 defaults collect more than v10). Events then lose
  `user`, request headers/cookies/body, query strings, emails, bearer tokens and
  JWTs. Do not add `Sentry.setUser`.
- **Fail-closed.** A production backend without `SENTRY_DSN` refuses to start
  (`productionConfigIssues`). Tests pin `SENTRY_DSN=''` and heartbeat URLs empty
  in `backend/tests/vitest.config.ts`.
- **Health.** `/health` is DB readiness (503 on Postgres failure, used by
  uptime monitors); `/health/live` is process-only. Both are covered by the
  security-headers test.
- **Worker heartbeats.** `backend/src/lib/heartbeat-core.ts` (pure, throttled,
  injectable fetch) + `heartbeat.ts` (config). Reminders/attendance delivery,
  freed slots, subscription payments, AI jobs and the editorial importer ping
  `HEARTBEAT_URL_*` after a successful tick and `<url>/fail` on error. Empty
  values disable reporting.
- **Live-proven 2026-11-01 (EU org `attndio`).** Created `attndio-app` +
  `attndio-api`. A real Fastify 500 produced `ATTNDIO-API-1`; a real Playwright
  error in the exported web bundle produced `ATTNDIO-APP-1` (`sentry.javascript.react-native/7.11.0`
  envelopes, both HTTP 200). Stored events kept `environment`/`release` tags,
  rendered `[email] token=[redacted]`, and had no IP with `user.geo = {}`.
- **GeoIP is server-side.** Sentry extracts country/city from the ingest IP even
  with IP storage off. Both projects need `scrubIPAddresses: true` and the
  Advanced Data Scrubbing rule `[Remove] [Anything] from [$user.geo.**]`
  (`relayPiiConfig`), already applied. Without it, `user.geo` is populated.
- Regression: `backend/tests/observability.test.ts` (scrubber + heartbeat),
  `backend/tests/sentry-config.test.ts` (restrictive v11 `dataCollection`), the
  Sentry-DSN case in `production-config.test.ts`, and
  `src/__tests__/observability.test.ts` (client no-op + shared scrubber). Setup,
  monitor targets, backups/PITR and the restore drill are in
  `docs/DEPLOYMENT.md` → "Observability, alerting and recovery"; O12 status is
  updated in `docs/LAUNCH_READINESS_TASKS.md`. Still external: alert rules,
  uptime/heartbeat monitors, backups and the first restore drill.
- **Concurrency note:** the auth/rate-limit thread was writing the same worktree
  at the same time; it was stopped before finishing. Its uncommitted
  rate-limit/security-header changes remain and are untangled from this slice.

### PWA de-scope, deep-link local prep, Expo 57 patches (2026-10-31)

- **PWA is de-scoped.** `README.md` and `AGENTS.md` no longer claim installable
  PWA support. The web export is a static site with no manifest or service
  worker; do not add either without a new product decision.
- **Deep links, local half done.** `public/_headers` serves AASA and
  `assetlinks.json` as `application/json` on Cloudflare Pages/Netlify.
  `scripts/lib/deep-links.mjs` + `scripts/verify-deep-links.mjs` validate the
  files and Content-Type locally (`npm run verify:deep-links`); live mode
  (`npm run verify:deep-links -- --url https://attnd.io`) fails on placeholders,
  redirects or a non-JSON Content-Type. `scripts/tests/deep-links.test.mjs` is
  wired into `npm run check`. The E2E static server now mirrors the AASA
  Content-Type. **Still blocked externally:** EAS has no Apple team/iOS
  credentials, and no Play app exists, so the real Apple Team ID and Play
  app-signing SHA-256 cannot be filled from this repo.
- **Expo SDK 57 patches only.** `expo` 57.0.31, RN 0.86.3, aligned Expo packages,
  `expo-asset`, `@types/jest` 29.5.14, `jest-expo` 57.0.6,
  `@react-native/jest-preset` 0.86.3 (explicit, otherwise npm ERESOLVE).
  `app.config.js` now uses Expo's `({ config }) => ...` function form; the
  `expo-location` plugin has an iOS when-in-use string. `expo-doctor` is 21/21.
- Regression: `scripts/tests/deep-links.test.mjs`, `src/__tests__/brand.test.ts`,
  `npm run check`, `npx expo-doctor`, `npm run build:web`.

### Legal pages, account lifecycle, pricing control (2026-10-31)

- **Legal pages**: locale-prefixed public routes `/[locale]/legal/{privacy,terms,cookies,registration,subscriptions,account-deletion}` + hub, rendered from `en.json` through one `LegalDocument` component. Linked from signup/sign-in, the account menu, public shells, home and features footers; registered for static export/sitemap. Operator/contact/jurisdiction come from `EXPO_PUBLIC_LEGAL_*`; fact-check/open questions in `docs/LEGAL_REVIEW.md`. Human legal review is still required.
- **Signup consent is enforced** (`acceptedTerms` + current `POLICY_VERSIONS`), recorded in `account_consents` with a one-way email hash. Changing a policy version intentionally breaks old clients until they update.
- **Account lifecycle**: `POST /api/auth/password-reset/request|confirm` (single-use SHA-256 token, 60 min, generic responses, rate-limited), `POST /api/auth/password/change`, `POST /api/account/delete` (password + typed email, blocks admin/reviewer, fails open intents, deletes `email_log`, preserves customer financial history with null user). `profiles.token_version` + JWT `ver` invalidate other sessions on password change/reset (10 s per-process cache in `session-version.ts`). Screens: `(auth)/forgot-password`, `(auth)/reset-password`, `(app)/account/security`; sign-out lands on sign-in with `?deleted=1`.
- **Pricing is data, not code.** `subscription_price_bands` + country map, `subscription_price_overrides` (fixed price, country/window), `subscription_discounts` (percent/fixed, plan/product/country/date/uses, first-purchase), redemption reservations, and a trigger-bumped `subscription_pricing_config.version`. Quotes store `pricing_list_amount`, `pricing_source`, discount snapshot; reconciliation re-quotes the list price and refuses capture if the policy changed. Admin tab **Pricing**: catalog prices, bands/countries, overrides, codes. `subscription_plans` feature lists now qualify the commission as applying only when ticket payments are enabled; the platform does not collect it today.
- **Gotchas**: quota/limit checks run again under a discount advisory lock at reservation; stale `reserved` rows are released after 1 h; a used discount cannot be deleted (disable it) but payment snapshots keep code/amount; a fixed discount >= list price returns `discount_not_applicable` instead of a 1-cent charge; old clients that send only the six original quote fields still match (only provided fields are compared).
- Regression: `backend/tests/account-lifecycle.test.ts`, `subscription-pricing-control.test.ts`, `regional-subscriptions.test.ts`; client `legal-documents.test.ts`, `regional-subscription-screen.test.tsx`.

### Attendance operational updates and recovery privacy (2026-10-19)

- Owner Messages & reminders now has an event-update composer. Preview stores an immutable
  recipient snapshot (selected going/maybe/waitlisted groups), then explicit send atomically
  records the audit and outbox jobs. Preview expires after 15 minutes or event revision changes.
  Cancelled recipients are removed at send time; new registrants are not added to old previews.
  Repeat sends of a preview are idempotent. Limits: 5/event/24h, 5,000 recipients/update.
- `attendance_announcements` is backend-only/RLS locked. No arbitrary test address: a test
  job targets only the owner's profile email and uses the attendance worker without an RSVP
  row. Worker claims by occurrence ID, validates the owner-test context, and never adds pass
  credentials to announcement/test content. The date's diagnostics include owner tests.
- Operational copy is sent as written (email chrome remains recipient-localized); marketing
  opt-in remains a separate feature. Plain-text paragraphs are escaped before email line breaks.
  Migration `20261102000500` is local-only; no production send or deployment occurred.
- `request-logging.ts` omits URL query values and headers. Keep the custom 404 handler:
  Fastify's default 404 logger bypasses request serialization and prints the raw URL.
  `ApiError` similarly strips query values from its path/message/stack, not the actual fetch.
  Recovery credentials must never enter logs or diagnostic error strings.

### Attendance page builder web v1 (2026-10-19)

- `queue-modes.ts` has `pageBuilder` for attendance. Manage opens the owner `/page` route.
  The pure schema/binding registry is in `backend/src/shared/attendance-page.ts`, re-exported
  by the app. Keep it runtime-free: the backend Docker build only includes `backend/`.
- Eight bounded block types, full/half width, three sizes, templates, localized text/FAQ/
  uploaded images, web drag plus keyboard/arrow movement, phone preview and undo/redo.
  Native uses the visible controls; native dragging/bottom-sheet and device proof are open.
- Private `attendance_pages` drafts and `attendance_page_revisions` history use owner-only
  backend APIs. Queue locks + expected revision prevent stale saves/publishes/restores.
  `attendance_page_publications` holds only the current public snapshot. Its collection RLS
  matches listed/active/confirmed event rules; known unlisted links use the attendance API.
- `AttendancePageRenderer` is shared by preview, public runtime and static export, and keeps
  the existing RSVP/confirmation slot. Required title/details/RSVP stay visible; bindings
  cannot access attendees or credentials. Custom images must use the owner's cover folder.
  Event duplication copies only a published design into a new private draft with fresh IDs.
- `primeEventPages`/`getPublicEvent` attach publications in batches of 100. Never cache drafts
  or personal RSVP state in SEO data. Static HTML suppresses remaining-place claims and
  retains per-page `seoDataId`, locale links and authoritative event metadata.
- Migrations `20261102000300`/`20261102000400` applied locally only. Browser checks cover
  drag/keyboard, sizes, en/es content, phone preview and guest RSVP; static en/es HTML works
  without JavaScript and hydrates without errors. Native/RTL/large-font and owner pilot remain.

### Attendance durable delivery (2026-10-19)

- Attendance now uses the shared `notifications` outbox for guests and accounts. Domain
  triggers enqueue confirmation, promotion, cancellation, reschedule/venue-change notices
  and future reminders atomically. Do not reintroduce direct attendance mail sends.
- `backend/src/lib/attendance-delivery.ts` claims `scheduled` jobs with leases, scope and
  version checks; the booking dispatcher excludes attendance jobs. Tests use unique
  `JOB_SCOPE` values. Defaults are 24h/1h; owners can change reminders per occurrence and
  inspect/retry delivery through the date's Messages & reminders panel.
- Guest locale/manage credentials are retained; notification email payloads are encrypted.
  Provider requests are frozen with idempotency keys; retries stop before the provider's
  24h retention window. Mail rate-limit logging uses the worker transaction/savepoints,
  avoiding a second pool reservation while the worker holds its occurrence lock.
- Migrations `20261102000100_attendance_delivery.sql` and
  `20261102000200_attendance_location_notices.sql` are applied locally only. Hosted schema,
  sender verification and real-device delivery remain deployment work. Browser preview
  uses ports 3001/8082 with external delivery disabled.
- Normal attendance admission now requires `going`; Maybe no longer bypasses capacity.
  Check-in rereads cancellation under the occurrence row lock. Regression evidence is in
  `attendance-admission.test.ts`, `attendance-delivery.test.ts`, `email-transaction.test.ts`
  and the owner reminder UI tests. Full client gate: 338 tests. See attendance plan for
  remaining N1/N2 work and N3–N8; the page builder specification is not yet implemented.

### Attendance has no Operations Room + crawlable public chrome links (current session)

**Operations Room is ticket-flow only.** Attendance is roster-only (RSVP + QR check-in), so
it must not offer the room:

- `queue-modes.ts` gained `operationsRoom` (booking + legacy walk-in true, attendance false) —
  screens branch on the flag, never on `mode === 'attendance'` directly.
- `manage.tsx` renders the PremiumButton only when `modeCfg.operationsRoom`.
- The timeline route refuses an explicit attendance `queueId` with 400
  `queue_not_supported` (checked after the org-role/402 gates, before the transaction);
  the screen maps that code to `operations.room.notSupported` (en/es) so a hand-made URL
  or stale bookmark gets an honest message instead of a retry loop.
- Tests: `src/__tests__/queue-modes.test.ts` (flag per mode) and an
  `operations.test.ts` case. **The test deletes its attendance queue inline** — the
  org-wide timeline tests require a single-timezone org, and any extra queue (default
  UTC) would make the shared fixture org mixed-zone and 409 every later unscoped call.

**Public chrome is real links.** Two navigational buttons on indexable pages were
JS-only; both now render `<a href>` on web (design unchanged):

- `PublicLink` gained a `replace` option (the header logo goes home via
  `router.replace`, never stacking history).
- `header-left.tsx` (every public page's logo) and `public-shell.tsx` (brand on
  browse/org/queue/event SSG branches) link to the locale home.
- **The URL locale comes from `usePathname().split('/')[1]`, not from params**: these
  hrefs are baked per locale during the static export, where `lhref`'s client mirror
  would pin `/en/...`. Guarded by a new invariant case in `public-routes.test.ts`; the
  exported `dist/` was spot-checked (es home/browse/features/org pages contain only
  `/es` hrefs, zero `/en`).
- Audited and deliberately left alone: the Sign-in button (auth pages are not
  indexable), the features CTA (`/account/subscription` is gated), "Book now"
  (`/book` is a noindex action page), the locale menu (hreflang alternates already
  cover locale variants), and the My-places cards (targets are indexable but the list
  only renders for signed-in users — zero crawl value — and its nested action buttons
  would double-fire inside a raw `<a>`).

### Platform admin console — metrics, search, health signals (previous session)

Added the platform-operations dashboard (`/[locale]/(app)/admin`, `is_admin` only — the
org-review surface stays `is_admin || is_reviewer`). Replaces "diagnose with manual SQL".

- **Backend** `backend/src/routes/admin.ts` (read-only aggregation, no migrations):
  - `GET /api/admin/dashboard?days=1..90` — one payload: a **continuous zero-filled daily
    series** (`generate_series` span; `days=7` → exactly 7 points, today included) of new
    users/orgs/queues/bookings/RSVPs; all-time totals + 7d/30d booking/RSVP windows;
    subscription conversion per plan (`account_subscriptions ⋈ subscription_plans`,
    `active` = `expires_at is null or > now()`); health **signals**: stuck payment intents
    (pending > 1h), reminder backlog (pending notifications > 1h), failed notifications
    (7d), email failures (`email_log.sent=false`, 7d), unstaffed active queues (no active
    `queue_operators` row).
  - `GET /api/admin/users?q=&limit=&offset=` — `auth.users ⋈ profiles` + org name + ticket
    counts (total/active), `count(*) over()` for total.
  - `GET /api/admin/queues?status=&q=&limit=&offset=` — `queues_with_content` + owner email +
    active tickets + `staffed` flag; invalid status → 400.
- **Client**: `src/lib/api/admin.ts`; `src/lib/chart-bars.ts` (pure `barHeights` /
  `bucketSeries` — a 90-day series buckets to ≤14 bars, summing, label `from–to`; a flat
  all-zero series stays flat); `src/components/bar-chart.tsx` (plain `View` bars, no chart
  dependency, a11y label per bar, tallest bar = `theme.primary`); screen
  `admin/index.tsx` with Segmented tabs **Overview** (KPI grid, metric-chip bar chart,
  subscriptions, signals with warning badges) / **Users** (debounced search, pagination) /
  **Queues** (status chips, search, "No staff" tag). Header menu gained a "Platform
  dashboard" entry above "Organization review" / "Search indexing". i18n `adminDash.*`
  en/es.
- **Tests**: `backend/tests/admin.test.ts` (9 — 403 non-admin/401 anon, series
  continuity, days clamp, stuck-payment delta incl. a fresh intent that must not count,
  unstaffed delta + row `staffed=false`, user search/pagination, queue status/search
  filters + invalid status 400); `src/__tests__/chart-bars.test.ts` (8 — scaling, flat
  series, bucket aggregation preserves totals). Live-verified via Playwright on the local
  plane: KPIs/chart/subscriptions/signals render real data (e.g. 90 active queues, 10 stuck
  intents, 67 unstaffed), user + queue search/filters, es locale.
- **Env gotcha (cost an hour):** a zombie `vitest` from `.tmp/operations-worktree` was
  hammering the same local DB and broke before/after delta assertions (plus AI-job flakes).
  Kill stray `vitest`/`tsx watch` processes from other worktrees before trusting backend
  suite results here.

### Lifecycle notifications: organizer cancel + waitlist promotion + localized email (current session)

Closed the "nobody hears about a cancellation" gap. New `backend/src/lib/event-notify.ts` owns
lifecycle notifications for changes the customer cannot see happen (they are not in the app):

- **`ticket_cancelled`** — staff cancel of someone else's booking (`cancelTicket`,
  `updateTicketStatus('cancelled')` in `backend/src/lib/tickets.ts`). Self-cancel is silent.
- **`occurrence_cancelled`** — the organizer calls off one attendance date
  (`cancelOccurrence` in `attendance.ts`): every `going`/`maybe`/`waitlisted` registrant is
  notified. (Deliberately NOT notified: `redirectTicket` — a staff rebalance between services;
  the customer sees the live position anyway.)
- **`waitlist_promoted`** — FIFO promotion after a cancellation (route `POST
  /api/attendance/registrations/:id/cancel` fires it with the `promoted` registration; the
  promotion itself stays in `promoteWaitlisted`).

**Channel split (same rule as reminders):** account holders go through the `notifications` outbox
(`notifyUser`: idempotent `dedupe_key` + immediate `dispatchNotification`, push when a device
token exists, email otherwise). Attendance guests have no account → direct best-effort email in
**English** (no stored locale). Push data routes the tap (`src/lib/push.ts`):
`ticket_cancelled` → queue page, `occurrence_cancelled`/`waitlist_promoted` → event page.

**Email is now localized by `profiles.locale`** (`backend/src/lib/email-copy.ts`: en/es/ru/hy,
English fallback; `normalizeEmailLocale`). All template chrome (subjects, labels, link text) and
outbox content are built in the recipient's language: confirmation/invitation/credentials
emails pass the recipient locale (guests pass the public page locale in the RSVP body), the
reminder scheduler and `promoteNextLocked` build content per user. `notificationEmail` takes a
`locale` for the link label; the email channel of `dispatchNotification` reads it too.

**Send gate (one place, in `sendMail`):** quiet hours (`EMAIL_QUIET_HOURS`, UTC "22-8" wraps
midnight, default off) + per-recipient rolling-24h cap (`EMAIL_DAILY_LIMIT`, default 20, 0=off)
counted from the new **`email_log`** table (migration `20261031000100_email_log.sql`, applied
local via psql + recorded in `supabase_migrations`; RLS-on/no-policies, backend-only like
`notifications`/`payment_intents`). Recipients are normalized (trim/lowercase); a transaction reserves each attempt under a
recipient advisory lock before contacting Resend, so concurrent sends cannot bypass the cap.
Provider calls time out after 10 seconds. A missing table or a failed reservation
**fails open** — mail never breaks because the limiter cannot count. No live application needed
(no deployed backend).

**Tests:** `backend/tests/event-notify.test.ts` (promotion notify + idempotent re-cancel,
occurrence-cancel fan-out, staff-cancel notify vs silent self-cancel), `email.test.ts` (locale
fallback + ru/es/hy builders + `quietHoursActive` wrap/invalid specs), `reminders.test.ts`
(`profiles.locale='ru'` → Russian content). Regression checks include concurrent send caps, failed attempts, untrusted locales, queue
timezones, cancellation races, and email/push destinations. `attendance.integration.test.ts` stays skipped by default (`ATTENDANCE_INTEGRATION` unset),
and is also run explicitly when reviewing attendance changes; lifecycle flows are covered by
the always-on `event-notify.test.ts`.

**Kiosk/tablet (discussed, not built):** the monitor console (`/[locale]/(app)/monitor/[id]`,
`qm-*@arrivio.app` accounts) already is the kiosk surface (verify/check-in at the door). Ideas
for a follow-up slice: device-bound auto sign-in, no-auth kiosk mode, larger touch targets.

### Transactional email everywhere + legacy categories dropped (previous session)

**Email (Resend) is now the single transactional layer.** `backend/src/lib/email.ts` owns
`emailConfigured()`/`sendMail()` plus pure template builders (`attendanceConfirmationEmail`,
`bookingConfirmationEmail`, `operatorInvitationEmail`, `monitorCredentialsEmail`,
`notificationEmail`) — sending is best-effort, never throws, silent no-op when
`EMAIL_PROVIDER != resend` or the key is absent. Wired flows: attendance confirmation
(existing; times now formatted in the occurrence timezone, not server-local),
**booking confirmation** (`POST /api/tickets/book`), **operator invitation**
(`/api/operators/invite` → link to `/invitations`), **turnstile-console credentials**
(monitor create + password change, emailed to the queue owner — the password is still never
stored), and the **notification outbox `email` channel**: `dispatchNotification` looks up
`profiles.email`; `enqueueDueReminders` picks `email` when the user has no device token
(candidates query gains `has_push`), push stays primary. `backend/.env` has
`EMAIL_PROVIDER=resend` + the key; `.env.example` documents it.
**Deploy caveat:** no domain is verified in the Resend account, so `EMAIL_FROM` currently
uses the sandbox `onboarding@resend.dev`, which only reaches the account owner (`EMAIL_OWNER_ADDRESS`,
`vartan.bg@gmail.com` in local `backend/.env`) — verify a domain (DNS) and switch to
`noreply@attnd.io` for real recipients. While the sender is a `@resend.dev` address,
`sendMailResult` redirects every other recipient to the owner and prefixes the subject with
`[test → <intended>]` instead of failing with Resend's 403 (`EMAIL_SANDBOX_FALLBACK=false`
disables it). Tests pin `EMAIL_PROVIDER=none`/`RESEND_API_KEY=''`/`EMAIL_SANDBOX_FALLBACK='false'`
in `tests/vitest.config.ts` (a live key in `backend/.env` would otherwise make the reminder
test attempt a real send, and the redirect would move its log rows to the owner); template
tests in `backend/tests/email.test.ts`. `email_log.error` stores the provider message for a
failed attempt (migration `20261103000500_email_log_error.sql`, local-only like `email_log`
itself), so the admin dashboard can show *why* a send failed instead of only counting it.

**Legacy `categories` removed** (migration `20261030000000_drop_legacy_categories.sql`,
applied live via MCP + local; version recorded in the local history table). Dropped
`categories`, `category_translations` and `tickets.category_id` (never written by booking —
`assignment_id` replaced it; 0 rows). Premium analytics lost its category block
(`backend/src/routes/analytics.ts`, `src/lib/api/analytics.ts`, analytics screen); the dead
client `src/lib/api/categories.ts` is gone. The `QUEUE_CATEGORIES` constant on
`queues.category` is intentional and stays.

**Product decisions recorded:** geolocation check-in is cancelled (docs updated in
`DEVELOPMENT_PLAN.md`, `TASKS.md` §I, `ATTENDANCE_MODE_PLAN.md`); event visibility stays
inherited from `queues.visibility` (no per-occurrence column); `pending → waiting` was
already done (baseline enum has no `pending`).

### List/grid record layout toggle (previous session)

Added a user-facing **list ⇄ grid** switch for record collections. It never
existed before (the earlier search for one came up empty).

- `src/components/record-grid.tsx` — `RecordGrid` (`view: 'list' | 'grid'`)
  measures its own width via `onLayout` and lays children in a single column
  (list) or a wrapping grid whose column count is the pure, exported
  `fitColumns(width, minItemWidth, gap, maxColumns)` (at least 1, capped;
  unmeasured width = 1, so SSG prerender and first render are list-shaped and
  hydration-safe). Each child is wrapped in a fixed-width `View`.
- `src/components/view-mode-toggle.tsx` — icon switch (`List` / `LayoutGrid`)
  over `RecordsView`; i18n `viewMode.list` / `viewMode.grid` (en/es).
- `src/hooks/use-records-view.ts` — `useRecordsView(pageKey)` remembers the
  choice per page in device storage (`@/lib/storage` → browser localStorage on
  web); defaults to `list` so the first paint matches the SSG prerender, then
  applies the stored value after mount. Keys: `recordsView.home` /
  `recordsView.myPlaces` / `recordsView.operatorTickets`.
- Applied to: the operator queue ticket cards (`operator/queues/[id].tsx`, in
  the history row; card margins moved to a padded `gridWrap`), the public home
  feed (`[locale]/index.tsx` — events, most-attended, services) and the My
  Places tab (`my-places.tsx`). Book-nearby service tiles use a wider
  `minItemWidth` (320) and a 2-line title so text fits.
- Regression: `src/__tests__/record-grid.test.tsx` (`fitColumns` caps + toggle
  callback) and `src/__tests__/use-records-view.test.tsx` (default, stored
  value, persist). Client suite 141 green, tsc/eslint clean.

### Live slot-delay forecast (current session)

Replaced the retired historical drift line (`~83 min due to load`) with a prediction of how far
each **future slot of the selected day** may slip, computed on the client and shown as per-slot
dots plus a colored label under the booking time grid (`book.tsx` step 3; labels
`delay.onSchedule` / `delay.expected`; bands 5/20 min → success/warning/danger). Deleted:
`backend/src/lib/forecast.ts`, `backend/src/routes/forecast.ts`, `src/lib/api/forecast.ts`,
`src/components/queue-forecast-card.tsx`, the `forecast` queue-mode flag, and the old
`forecast.*` locale keys. Do not resurrect the historical version — J3 density uses live
watchers, not the old buckets.

- Data: `GET /api/queues/:queueId/day-schedule?assignmentId&before` (`requireAuth`, like the
  occupancy routes) returns **anonymized** open bookings (slotStart, status, position,
  serviceStartTime) of one service up to the day's end — never a user reference/name/contact
  (`backend/src/lib/schedule.ts` + `routes/schedule.ts`, payload cap 500).
- Math: pure `forecastSlotDelays` (`src/lib/schedule-delay.ts`) simulates C fungible operators
  (leaf `operator_count`, queue-wide RPC fallback) FIFO by (slot, position). `in_progress`
  occupies until `max(now, serviceStart + slotDuration)` (an overrun never adds duration and is
  never assumed finished); waiting/called take the earliest operator but never before their
  slot; completed/cancelled are absent (capacity freed); `delay(S) = max(0, earliestFree(S) − S)`
  over bookings **before** S only. Booking creation time is never used. No capacity/duration →
  `[]` and the UI shows nothing (neutral), never a fabricated number.
- Refresh: selection change, the shared WS ticket signal, and a 60 s tick while on step 3 (anchor
  re-read on entry). No polling, no jobs, no migrations.
- Regression: `backend/tests/day-schedule.test.ts` (privacy key-set, filters, auth),
  `src/__tests__/schedule-delay.test.ts` (12 scenarios), picker `cellDot` test. Leftover: plan
  copy (`feature_list` "Personal forecast windows", `forecast_basic`/`forecast_personal` flags)
  still names the retired feature; no code enforces those flags now.

### PostgREST ticket writes closed (same session)

Dropped `tickets_insert` / `tickets_update` / `tickets_delete` (migration
`20261029000000_tickets_backend_only_writes.sql`, applied local + live). RLS carried no
capacity or state guard, so any signed-in user could POST a ticket straight to PostgREST —
proved live: a customer inserted an over-capacity ticket into a full slot (HTTP 201) while
`POST /api/tickets/book` correctly returned `slot_full`. The policies only existed for the
pre-Fastify client; the last consumer was the operator console's "redirect to another
operator" (`assignment_id` update), now `POST /api/tickets/:id/redirect` (staff-gated,
per-queue advisory lock, drains the freed slot's release in the same commit). `tickets_select`
stays policy-scoped. Regression: `backend/tests/rls.test.ts` (no write policies + authenticated
role insert/update attempts) and the redirect cases in `tickets.test.ts`.

### I11 — financial history on account deletion (previous session)

`tickets.user_id` / `payment_intents.user_id` are now `ON DELETE SET NULL`
(migration `20261028000000_financial_history_set_null.sql`, applied local + live):
deleting an account no longer erases paid tickets bought in other orgs' queues or payment
audit rows. Amounts/dates and the queue/org link survive; the user reference is blanked
(`attendance_registrations.user_id` pattern).

- Backend guards: the reminder scheduler skips null-user tickets (`notifications.user_id`
  stays NOT NULL); the Ameria callback refunds and fails the intent when the account was
  deleted between initiate and callback, instead of finalizing against a dead account.
- Client: db types updated; the operator ticket card renders `queue.deletedUser`.
- Regression: `backend/tests/account-deletion.test.ts` (schema + reminder skip) and the
  deleted-mid-checkout callback case in `payments.test.ts`.

### Translations-only content model (previous session)

Entity text is **only** stored in `organization_translations` / `queue_translations`
(one row per locale, the source locale included). The canonical `name`,
`description` and structured-address columns were **dropped** from
`organizations`/`queues` (migration `20261027000000_translations_only_content.sql`,
applied live via MCP + local); `latitude`/`longitude` stay on the entity.
`default_locale` on the entity is the **source-language marker**: it names the
row AI translation reads from, the row every missing-locale read falls back to,
and it is fixed at creation (PATCH `PROTECTED`).

- **Reads** go through `organizations_with_content` / `queues_with_content`
  (`security_invoker` views joining the source row; the queue view also exposes
  `organization_name`/`organization_status`). Backend SQL and client PostgREST
  read these views; app types live in `src/types/entities.ts`
  (`Organization`/`Queue` = base row + resolved content). Do not select parent
  text columns — they no longer exist.
- **Writes**: `POST /api/orgs` + `PATCH /api/orgs/:id` (backend) write the
  source row in the same transaction; queue creation moved to the backend
  (`POST /api/queues`, `backend/src/routes/queues.ts`) so the queue and its
  source row land atomically — authz mirrors the RLS insert policy (queue owner
  + org owner when attached). Text edits go through the translations batch/PUT
  endpoints; the **default locale is just another row** now (no canonical
  branch). A source-locale save bumps the entity's `updated_at` so sitemap
  lastmod still tracks content edits.
- **Resolution** is per-field with source fallback, implemented once per plane
  and kept in sync: `localizeByName(translations, locale, defaultLocale)` in
  `src/lib/public/entities.ts`, `resolveEntityContent`/`localizedQueue`/
  `localizedOrganization` in `src/lib/entity-content.ts` (client API layer), and
  `resolveTranslationContent` in `backend/src/lib/translations.ts`.
- **Feeds and lists are localized, not source-only.** The views also expose
  every translation row as JSON (`translations`, plus `organization_translations`
  and `organization_default_locale` on the queue view) so a reader resolves for
  any locale from one read (migration `20261027000100_entity_translations_in_views.sql`).
  Client API functions map view rows through `localizedQueue`/`localizedOrganization`
  (UI locale default, public pages pass the URL locale); `GET /api/attendance/*`
  takes a `locale` param and resolves in the backend; the SSG discovery cache is
  keyed per locale (`home:<locale>`, `category:<cat>:<locale>`, `orgqueues:<id>:<locale>`)
  and `primePublicDiscovery(locales)` builds one payload per build language.
- **Invariant**: every create path writes the source-locale row (org POST,
  queue POST, the `handle_new_queue_owner` trigger inserts org + row,
  `backend/tests/helpers.ts`); `get_pending_invitations` reads queue/org names
  from the source rows.
- Regression: `backend/tests/queue-create.test.ts` (create atomicity, non-owner
  403, foreign-org 403, unknown locale, source-row save), plus updated
  translations/discovery/org-review/entity-ai-translate tests.
- **SSG link/date locale invariant.** `lhref(path, locale?)` takes an explicit
  locale; pages whose hrefs are *rendered* into prerendered HTML pass the URL
  locale (home, browse, category, browse-org, org, queue, event, features) —
  the module mirror only tracks the client, so before this every non-en export
  baked `/en/...` links (ru home was 39/39 `/en`). `EventCard` takes `locale`
  and dates format with it (event page too), replacing `toLocaleString([])`
  (Node's default locale at export). Regressions: `href.test.ts` (explicit
  locale) and `public-routes.test.ts` (rendered public links must bind `locale`).

### Entity-content AI translate + shared AI layer (previous session)

Backend AI layer — `backend/src/lib/ai.ts` (OpenAI-compatible provider registry: env
`AI_<PROVIDER>_API_KEY` + `AI_<PROVIDER>_MODEL`, `AI_PROVIDER_ORDER` fallback, custom endpoint
via `AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL`; free tiers gemini/groq/openrouter/cloudflare/
mistral/cohere/nvidia/zai), `aiPurposes.ts` (per-goal instruction registry: `translate.locales`,
`translate.entity`; chat later), `aiJobs.ts` (shared `ai_jobs` queue: routes enqueue, backend
worker claims serially with `for update skip locked`, attempts/requeue, 30-min stale-running
requeue, instant `pg_notify('attndio_ai_job')` + 5s interval safety net). Poll
`GET /api/ai/jobs/:id` (owner or admin).

Entity translation — `POST /api/orgs|queues/:id/translations/ai`
`{locales, useAi, draftOnly?, source?}`: owner-gated, `aiConfigured()` => 503 for the AI path,
per-account weekly quota (enforced only when `AI_ENFORCE_LIMITS` / NODE_ENV=production;
`AI_ENTITY_TRANSLATE_WEEKLY_LIMIT=1`, 0=off) → 429 `translate_limit` + `retryAt`. Two modes:
**apply** (create-time) translates the stored canonical content and writes each locale's row
(`ai_translated_at`/`ai_model`/`ai_content_hash`, clearing `manual_edited_at`); **draftOnly**
(the editor) translates the client's `source` snapshot and returns the text in the job
result — nothing is persisted until Save. PUT translations merges absent fields, no-ops on
identical content (no `updated_at` bump, no manual marker) and sets/clears `manual_edited_at`
by comparing the content hash vs `ai_content_hash`; the editor's Save uses the atomic batch
endpoint instead. GET translations adds per-row `status` (`ai` | `manual` | `empty`). Editor
shows the status, an AI translate button (re-translate label when manual), picker markers,
and locks the whole block while a generation runs.
Admin `/api/admin/translate-locales` runs through the same queue (returns `{jobId}`); the
worker persists each finished locale as a `language_resources` draft itself (the admin
screen only polls for progress/messages and reloads — refresh-safe), and the
`TRANSLATE_*` env vars were replaced by `AI_*` (provider seam deleted).

Gotchas: `ai_jobs.scope` isolates workers sharing one database — a worker claims and requeues
only jobs in its own scope (`JOB_SCOPE`; dev defaults `dev`, production `default`, tests get a
unique per-worker scope from `tests/setup.ts`), so a live dev backend and a test run can use
the local DB at the same time. Migrations `20261025000000_ai_translate_jobs.sql` +
`20261025000100_ai_job_scope.sql` (applied live + local). Tests: `ai.test.ts` (provider HTTP
contract), `translate.test.ts` + `ai-quota.test.ts` + `entity-ai-translate.test.ts` +
`job-scope.test.ts` (queue/status/quota/scope flows, `vi.mock` of `lib/ai`), plus
change-detection cases in `translations.test.ts`.

Translation feed: locale files are flattened to string leaves and sent keyed by their
dot-joined path (`{"book.title":"Book"}` chunks, ~6000 chars; keys give the model
disambiguation context — a quality fix, not a token optimization), `temperature: 0.3`,
rehydrated by path. The system prompt sets the product context (booking/queue app), demands
native-speaker naturalness, translation of every word, single-script output, and lists the
tokens that stay Latin (attnd.io, RSVP, QR, AI, UI, URL, YYYY-MM-DD…). Entity content stays a
small JSON object (temperature 0). Reasoning is explicitly off per provider (`providerOptions`
in `ai.ts`): groq qwen
`reasoning_effort:'none'` (true off) / gpt-oss `'low'` (cannot disable), zai
`thinking:{type:'disabled'}`, openrouter `reasoning:{enabled:false}`; Cloudflare's
OpenAI-compat endpoint **ignores** thinking-off knobs for Qwen3 (probed — reasoning eats the
whole budget, empty content), so its default is non-reasoning Llama 3.3 + `max_tokens: 8192`.
Benchmark on a real 6KB chunk (92 strings, 2026-10-20): groq gpt-oss-20b (low)
~1.7–1.9s · groq qwen3.8-27b (none) ~3.7s · gemini-3.1-flash-lite ~11–27s ·
gemini-3.5-flash-lite ~25–40s · openrouter nemotron-lightning:free ~12–18s
(occasionally misses a key) · cf qwen3-30b ~33s · cf llama-3.3 ~47s · zai
glm-4.7-flash ~46s. Groq's free tier is 8k TPM (one 6KB chunk ≈ 2.8k tokens), so
a full locale is rate-limited and Gemini takes over; parallel chunks did not beat
TPM and made Gemini slower (3 in parallel: 47s vs 34s sequential).
`reasoning_effort:'none'` is rejected by Gemini 3.5 (400) and gave no measurable
gain on 3.1, so leave Gemini at its default. Defaults: groq gpt-oss-20b →
gemini-3.1-flash-lite → openrouter tiers → cf llama-3.3-70b-fp8-fast → zai
glm-4.7-flash. Full en.json (1505 strings, 17 × 6KB chunks) is ~4–8 min per locale
on these free tiers. Admin locale jobs are partial-safe: accepted strings and per-key validation
failures are checkpointed, later chunks/languages continue after a failure, and unfinished locales
are saved as partial drafts (`result: { files, errors }`). A first-pass chunk failure (validation or
provider) is deferred instead of repaired in place: later chunks keep translating, then one shared
final repair pass retries only the deferred gaps before the locale is reported incomplete. AI repairs
use bounded, category-specific feedback and the dedicated text APIs as fallback. A rejected AI
response carries the key, rejected candidate and reason into the next repair; HTTP/network failures
are not recorded as language errors.
Dedicated text-only generation validates partial batches and continues, but does not immediately
repeat rejected strings (its existing provider fallback and protected-placeholder repair still apply).
The admin diagnostics group unresolved keys by category and show the key, rejection count and last
provider. A non-Force retry resumes a failed job, or only the failed locales of a partial-done job,
and translates only the remaining gaps; Force starts a fresh job and bypasses the old checkpoint/cache.
`MAX_LOCALES_PER_JOB = 50` covers "select all". Every AI attempt logs
`ai call ok|failed` (purpose/provider/model/ms/err) via the job logger.

**Manual fixes (Fix dialog) are the single admin tool for bad locale strings.**
The admin-pinned terminology feature (`language_terms`, migration
`20261122000000_language_terms.sql`) was removed — table dropped by
`20261123000000_drop_language_terms.sql`, routes/prompt injection/UI deleted. The Fix
dialog (`src/components/admin-language-fix.tsx`) is the only manual tool: its missing/saved
lists are computed by the backend (`GET /api/admin/language-resources/:code` returns
`missing`/`manual`/`translated`/`total` against the same English source the manager row
counts — never compute key lists client-side, or the counts diverge). `PUT .../entry`
validates and saves a fix (cache provider `manual`); `DELETE .../entry` removes the draft
leaf **and** purges the `locale_translation_cache` row so the next generation re-translates
the string.

Purpose groups split translation from chat: `AI_CHAT_PROVIDER_ORDER` and
`AI_<PROVIDER>_CHAT_MODEL` let chat use stronger/reasoning models while translation keeps the
fast ones (chat purposes do not get the thinking-off options). OpenRouter only ever gets free
models (`openrouter/free` or a `:free` id — enforced in `resolveAiProviders`, not just env).
Providers accept `AI_<PROVIDER>_BASE_URL`; the Z.ai international key uses
`https://api.z.ai/api/paas/v4`.

**Order is "Use AI" (ON = AI first).** A locale/entity translation job with `useAi` true
(the route default; the admin screen's toggle starts off) runs the AI chain first and falls back
to the dedicated text-translation APIs when every AI provider fails; `useAi: false` pins the
job to the text APIs (no AI tokens) and fails the locale when they are down. The route only
refuses a job when *neither* path is available (`409 text_translate_not_configured` /
`503 ai_not_configured`). Dedicated text-translation APIs (`lib/textTranslate.ts`), in
priority order (`resolveTextTranslators` → Google Cloud Translation v2
`GOOGLE_TRANSLATE_API_KEY`, 500k chars/mo free, then Azure Translator F0
`AZURE_TRANSLATOR_KEY`/`AZURE_TRANSLATOR_REGION`, 2M chars/mo free); `translateTexts`
returns the first success, `null` when none is configured, and throws (all provider errors
joined) only when every configured one fails. Values-only batches (~100 strings/request,
20k chars), order-preserving, empties skipped, provider code quirks mapped (`zh-CN`→`zh-Hans`
on Azure, `fil`→`tl` on Google). This chain serves **both** the UI locale file
(`translate.locales`) and entity content (`translate.entity`); on the entity path the
human-text fields are translated and the code fields (`UNTRANSLATED_FIELDS` = `postcode`,
`country_code`) are carried over untranslated. Admin `/admin/seo` has
Indexing | Languages tabs; language drafts render as a wrapping grid with `Draft`/`Published`
status and a single "Publish selected" (published rows are not re-selectable). Because
`version` is a content hash, regenerating unchanged source through the same provider yields
no new version: the screen then says "nothing to publish — identical to the published
version" (`partitionGeneratedLocales` in `src/lib/api/seo-admin.ts`) instead of silently
showing a Published row.

**Placeholder protection (both paths; a bad `hi.json` from the text APIs motivated it).**
Live probes on the real Google/Azure endpoints: both translate the *name inside* the braces
(`{{count}}` → `{{संख्या}}`/`{{गिनती}}`), sometimes rename only some of them, drop others
entirely or mangle the braces, and Google **strips private-use sentinels** / Azure corrupts
them — so PUA masking is not viable and HTML mode is worse (Azure translates tag *attributes*,
e.g. `class` → `क्लास`). The working mask is numeric: each `{{...}}` is sent as `{{0}}`,
`{{1}}`… (digits are copied verbatim by both engines; verified end-to-end on hi/es/ar) and
restored from the collected tokens afterwards; per-string, so indexes restart per value.
`restorePlaceholders` fails the batch when a mask is missing, duplicated or out of range
(digits localized to any script are still accepted — `numericValue` walks the Unicode Nd
block, NFKC does **not** cover Arabic-Indic/Devanagari), so `translateTexts` falls through to
the next provider, then the AI chain (Use AI on) or the per-locale error, instead of
shipping broken text. AI path: the `translate.locales`
prompt *already* required verbatim placeholders (verified live with gemini-3.5-flash-lite on
hi/ar — all tokens kept, so not an accident); the worker now also re-validates every returned
string with `placeholdersMatch` (shared with `placeholderTokens` in `lib/translate.ts`) and
fails the whole locale into `result.errors` on a rename/drop/duplicate — position may change
with word order. The worker also runs `scriptIssue` (`lib/translate.ts`) per returned string:
a char outside the locale's expected script set (per-language seed table, Latin/Common always
allowed) or a Latin word not in the technical allowlist fails the locale into `result.errors`
— catches `नudge` and Cyrillic-in-Devanagari mechanically. Tests: masking/restore/corruption/
script-digit cases in `textTranslate.test.ts` (plus the chain fallback on a lost placeholder)
and placeholder-mangling + English-leak AI locale cases in `translate.test.ts`, script-guard
units in `ai.test.ts`.

Create-time translation UX: creating an org/queue enqueues the unmetered text-API entity
job and **redirects immediately** (no post-create status screen / Continue button). The job
row is the pending marker: `GET /api/ai/jobs?entity=org|queue&id=` (same owner/admin gate as
the translate route, `canTranslateEntity`; result filtered to the worker's `JOB_SCOPE`)
returns the newest entity job, so `EntityTranslationsStatus` on the org/queue page survives a
refresh — spinner + count while queued/running, then a brief done/failed line. Nothing is
stored on the entity; `create-translations-note.tsx` was deleted. Draft-only jobs (the
editor's generation) are **excluded** from that marker query — they persist nothing, so the
"Translations generated…" banner must not report them.

**Editor AI is draft-only.** `translation-editor.tsx` generates into local fields and never
persists: the editor sends the current canonical fields (unsaved edits included) as
`draftOnly: true` + `source`, the worker returns the generated content (with its
`contentHash`) in `result.translations[<locale>]`, and only the host's Save writes. Freshness
tracking is gone by design (`ai_outdated`/`stale_fields`/source `field_hashes` removed —
migration `20261026000000_drop_translation_source_hashes.sql`); `ai_content_hash` stays as
the AI-output hash behind the simple ai/manual origin. Save is one **atomic batch**
(`POST /api/orgs|queues/:id/translations/batch`, all-or-none via `sql.begin`, helpers take a
`TranslationDb` tx handle) and each AI-generated entry carries its `aiJobId`; the backend
validates the job (owner, done, draftOnly, same entity+locale) and stamps
`ai_translated_at`/`ai_model`/`ai_content_hash`, deriving `manual_edited_at` by hash
comparison. A generation whose target was edited while the job ran is discarded (per-language
revision counter) with an `aiDiscarded` message. While a generation runs the whole block
(trigger, fields, location picker) is disabled and dimmed — typing into the target would only
make the result get discarded, and switching language would hide the generated language. The
manage screen's Save exits to the previous view on success (it had no visible feedback). Cancellation: `waitForAiJob` takes
`stopped` so unmounting stops the poll (visits used to stack request loops); the scheduler
requeues this scope's stale 'running' jobs immediately on startup for non-default scopes
(dev restarts no longer strand the UI for 30 min; the default scope keeps the 30-min
multi-replica rule). Create-time auto-translation keeps the apply mode (writes rows).

**Locale routing gotcha:** never call `lhref()` in a module-level constant — it runs at import
time, freezes the default locale and pins every role switch to `/en/...`; the `[locale]`
layout then treats the URL segment as the app language, so the whole UI flips to English
(that is exactly what "select owner → page in English" was). Build routes per call
(`dashboardForRole()` in `src/lib/role-dashboards.ts`) or inline `lhref()` in the handler:
previously frozen in `header-right.tsx`, `operator/index.tsx`, `premium.tsx`'s
`FEATURES_ROUTE`, and the legacy `owner/queues/[id].tsx` redirect. Regression:
`src/__tests__/role-dashboards.test.ts`.

Also this session: `SeoHead data=` was removed and every page serializes its
hydration payload through `<SeoData cacheKey=…>`; readers derive the DOM id with
`seoDataId` (`src/lib/seo/data-id.ts`). Regression: `src/__tests__/seo-data-id.test.ts`.
Admin Languages tab: a regenerate that is byte-identical to the published
version now says "nothing to publish" instead of silently doing nothing
(`partitionGeneratedLocales`, `src/lib/api/seo-admin.ts`).

### Multilingual SEO + i18n — SSG export, internal links, structured data (previous session)

Shipped the public-SEO surface and merged it to `main`. Architecture + invariants:
"Web SEO export, runtime UI localization & hosting" above; per-phase status:
`docs/i18n-seo-implementation-plan.md` §0.

**Done (merged):** locale-prefixed public routes + static (SSG) export; per-language
sitemaps (hreflang, `<lastmod>`, image entries) + sitemap index + `robots.txt`;
`generateSeo` + JSON-LD (Organization/Service/Event/WebPage/CollectionPage/AboutPage/
FAQPage/BreadcrumbList); admin indexing panel; runtime UI localization
(`language_resources` → Storage, versioned files); translatable org/queue content incl.
the structured address block; `/features` marketing pages; **real `<a href>` internal
links on every indexable page**; OG previews (brand card, Supabase 1200×630 crops,
`og:image:width/height`); **FAQPage** on `/features`; **opening hours** (`hoursAvailable`
on the queue `Service`, `openingHoursSpecification` on the event `Place`); deep-link
config + `.well-known`; **`build:web` origin guard** (refuses a localhost/missing
`EXPO_PUBLIC_SITE_URL`); event `going_count` → "spots left" + `remainingAttendeeCapacity`.

**Left:** hosting + Google Search Console; `SearchAction`; `ImageObject` dimensions;
`priceRange`/`sameAs`; ShareRow on queue/org pages; native share sheet; event QR; fill
the Apple Team ID + Play App Signing SHA-256 and run the live deep-link verifier.
`public/_headers` and `npm run verify:deep-links` now cover the local Content-Type
proof. Full list: `TASKS.md` §L.

**Gotchas to keep:** the exported HTML comes from each page's **SSG preview branch**
(`if (!entity && publicEntity)`) — links/metadata must live there, not only in the
interactive branch; `PublicLink` renders a bare `<a>` on web (a raw anchor takes no RN
style props) and a Pressable on native.

### Organization review — reviewer role, richer org profile, geocoding (previous session)

Confirming an org is the **publish gate**: browse/search filter on `organizations.status='confirmed'`,
so the reviewer decides whether an owner's queues become publicly discoverable. Made the submit
carry enough identity + accountability + content for that call.

- **DB** (`20261014000000_org_review.sql`, applied live): `organizations` gained `category`,
  structured location (`country`, `country_code`, `city`, `state_region`, `postcode`, `latitude`,
  `longitude`), `contact_email`, `contact_phone`, `website`, `registration_id` (optional, future);
  `profiles.is_reviewer`; the role-flag trigger now also protects `is_admin`/`is_reviewer`.
- **Category model:** org `category` is the default; queue `category` stays and can be overridden
  per queue (no second org — would break the 1:1 account↔org model).
- **Backend:** `canReview` = `is_admin || is_reviewer` (`lib/orgs.ts`); `/api/admin/orgs` (list with
  `queue_count`, plus `status`/`category`/`q` filters and `limit`/`offset` pagination returning
  `total`) and `PATCH /api/admin/orgs/:id/status` now allow reviewers; new
  `GET /api/admin/orgs/:id` returns the review bundle (org + queues + `nearby` orgs within 1 km by
  haversine). `POST /api/orgs/:id/submit` now validates required fields, rejects placeholder names
  (the trigger's `<first name> organization`), and requires **≥1 queue** — 400 `{error:'org_incomplete',missing}`.
  `POST /api/geo/geocode` proxies **Nominatim** (free, no key; serialized to ≤1 req/s, backend-only).
- **Client:** `UserRole 'reviewer'` (available when `is_admin||is_reviewer`; dashboard
  `/(app)/admin/orgs`); shared `src/components/org-form.tsx` (structured fields, category chips,
  "Find coordinates" via the geocoder) used by the org detail edit; submit surfaces
  the missing-field list; reviewer screen has **Pending / Approved** tabs, a name search (300 ms
  debounce), a category chip row, and pagination (10/page), shows org fields, queue preview
  (cover/mode/category/city), nearby-org duplicates, and note + Confirm/Reject on pending rows
  only. `ApiError` now carries `details` (full error body).
- **Tests:** `backend/tests/org-review.test.ts` (7, incl. filters/pagination) + `backend/tests/geo.test.ts`
  (5, fetch stubbed); client 35 green. Live-verified: submit gate → reviewer queue → confirm →
  queue appears in browse; approved tab + search + category filter verified live.
- **Follow-ups (same session):** queue create wizard pre-fills `category` from the org's category
  (owner can still override); cover picker placeholder is now 220×124 (was full-width 16:9) and
  the **web** picker is a platform split (`queue-cover-picker.web.tsx`) with a real
  `<input type=file>` plus drag & drop, sharing `uploadCoverData` with the native path in
  `src/lib/upload-image.ts`. Live-verified: prefill (org `food` → Food & Drink chip active),
  file chooser upload, and a synthetic DataTransfer drop.

### Home discovery, events & covers (previous session)

Categories unified in `src/lib/constants/categories.ts` (stored values stable; labels
relabeled; new `sports`/`hobbies`/`business`/`community`). `USE_CASES.md` is the outreach
catalog; `DISCOVERY_PLAN.md` is the implementation plan.

- Backend: public `GET /api/attendance/occurrences` feed (category/city/from/to/limit,
  featured-first ordering placeholder) + `GET /api/attendance/my-registrations`
  (`backend/src/lib/attendance.ts`).
- Home Browse (`src/app/(app)/user.tsx`): category chips + "Happening soon"
  (Today/This weekend/Upcoming, auto-falls back to the first non-empty range) + "Book nearby"
  services (`getDiscoverServices`). `EventCard`/`ServiceCard`/`SegmentedControl` components.
- Category page has `[Bookings | Events]` segments (hidden when one side is empty). Event page
  `/attendance/[id]` redesigned (cover hero, info card, RSVP/confirmation) — same route/params.
  My tab merges tickets + registrations (Upcoming/Past; partition computed at load because
  React Compiler purity forbids `Date.now()` in render).
- Covers: `queues.cover_image_url` (+ `featured_until` placeholder, migration 20261009000000);
  public `queue-covers` bucket with owner-folder write policies (20261009000100);
  `QueueCoverPicker` + `pickAndUploadCover` (picker → 1600px JPEG → Storage REST with the
  backend token). `src/types/database.ts` hand-edited for the two columns (calendar_horizon
  precedent). Featured placement stays prepared-only: column + ordering + comments, no UI.

**Important transport fix:** supabase-js auth session seeding was silently broken — GoTrue
returns 500 on `/auth/v1/user` for backend-signed JWTs, `auth.setSession` discards the session,
and every PostgREST write ran as anon (owner saves failed with 406). `src/lib/supabase.ts` now
wraps `global.fetch` and injects `attndio.auth-token` as the Authorization header on every
supabase-js request; `seedSupabaseSession` was removed from `contexts/auth.tsx`. Do not
reintroduce `supabase.auth.setSession` for auth.

Tests: `backend/tests/discovery.test.ts` (6), `src/__tests__/categories.test.ts`,
`src/__tests__/feed-ranges.test.ts`; full suites green (client 31, backend 80 / 3 skipped).
Also fixed a stale activation-guard test in `backend/tests/session-fixes.test.ts` (pause the
queue before activating — the 20261008 migration guards only the →`active` transition).

Post-review hardening: feed segment switches ignore stale responses; cancel handlers surface
errors; the attendance public page uses `SafeAreaView` edges; **attendance occurrence queries
LEFT JOIN organizations**, so direct-link (org-less) events work end-to-end (public page, RSVP,
My) while the discovery feed still requires a confirmed org. Feed tests cover unlisted queues,
draft orgs, paused queues, ended occurrences and org-less direct-link events.

### Per-service slots + assignment-scoped freed slots (previous session)

Capacity is **per service**, not per queue. `get_assignment_operator_count(assignment_id)` =
operators assigned to that **leaf** assignment; `queue_assignments.operator_count` is a
trigger-maintained denormalized copy (operator changes are rare). No tree inheritance — the operator
assignment UI already stores **leaf ids only** (a parent checkbox is derived). Deleting a leaf
cascades its `operator_assignments` away, by design.

- `bookTicketTx`: when an `assignmentId` is given, capacity = that service's operators and the slot
  count is filtered by `assignment_id` (index `tickets_active_assignment_slot_idx`); a service with
  0 operators is `unstaffed` (409). Service-less queues keep the queue-wide fallback.
- `queues.slot_capacity` was **dropped** (one operator = one slot = one slot duration); removed from
  create/manage UI, i18n and `types/database.ts`.
- Freed slots are **assignment-scoped**: `slot_watches` / `slot_offers` / `slot_releases` gained
  `assignment_id`; unique indexes are `NULLS NOT DISTINCT` (PG17). The release trigger carries the
  freed ticket's assignment. Watch/offer/occupancy/density routes take `assignmentId`.
- **Offer window = the slot's duration** (was a fixed 10 min). Watch quota: **1 active per service,
  3 consumed per calendar month**; a watch counts while active or once fulfilled (`fulfilled_at`),
  and cancelling does not count.
- **Guards**: booking queues cannot be `active` without a staffed service (`enforce_queue_activation`
  trigger; new booking queues are created `paused`); customers only see services with an operator
  (booking filter); operators/assignments can be **added** but not **removed** while the queue has
  active tickets (backend 409 `queue_has_active_tickets`).
- The freed-slot entry moved out of the queue page into the booking flow **after the service step**
  (`/watch?assignment=<leaf>`); the watch screen is gated on a service (shows a picker otherwise).
  The picker renders **non-selectable "closed" cells** for out-of-hours positions; a range may span
  them.

### Premium branding — logo, amber accent, features page (previous session)

- **Logo**: the attnd.io mark is now a vector component `src/components/attndio-logo.tsx`
  (`AttndioLogo`, `gradient` = brand teal→green for the home icon, `color` = tinted glyph). The
  header home icon (`header-left.tsx`) is this gradient logo. Source assets copied to
  `assets/images/attndio-logo.svg` (+ `-color.jpg`/`-black.jpg` raster references). App/brand raster
  set generated from the colored logo (`attndio-icon.png` 1024, `-icon-foreground.png`,
  `-icon-monochrome.png`, `-splash.png`, transparent `-favicon.png` 196 + `-favicon-48/32.png` +
  `-favicon.ico` (16/32/48, PNG-in-ICO), `-apple-touch-180.png`, `-pwa-192/512.png`,
  `-pwa-maskable-512.png`, `-android-legacy-512.png`, `-notification-96.png`) and wired into
  `app.json` (icon, iOS icon, Android adaptive, web favicon, splash, notification icon). Every Expo
  default icon/branding asset was removed (`assets/expo.icon`, `icon.png`, `android-icon-*`,
  `expo-logo/badge`, `react-logo`, `tabIcons`, `ico/*`) along with the dead `app-tabs`,
  `web-badge`, `explore` screen; the native splash overlay (`animated-icon.tsx`) now shows the
  attnd.io mark on `#272528`. Regeneration is scripted with System.Drawing (crop → 60% + 20% margins
  → alpha matte; source rasters in `assets/images/attndio-logo-*`).
- **Premium accent**: `theme.premium` (amber — light `#D97706`, dark `#FBBF24`) + `theme.premiumSoft`
  in `src/constants/theme.ts`. Everything a paid plan unlocks wears it.
- **Primitives** `src/components/premium.tsx`: `PremiumButton` (amber-outlined, carries the mark;
  tapping the mark opens the info page) and `PremiumLabel` (amber-bordered chip for subscriber-
  feature text). Applied to the subscription page (amber plan cards, "What's included", upgrade
  CTA), the queue page + book "freed-slot" entry/CTA, and the forecast drift label.
- **Info page** `src/app/(app)/account/features.tsx` (route `account/features`): describes what
  Personal (consumer) and Business (owner) plans include; reached from the mark on any premium
  button/label and from the subscription page. i18n `features.*`.

### J3 — subscriber freed-slot alerts + range picker (previous session)

Consumer subscribers watch a **range of slots** and get the first offer when a slot frees.

**DB (`20260905000000_freed_slots.sql`, applied live):** `slot_watches` (one active range per
queue+user; FIFO by `created_at` — re-saving updates in place, preserving position),
`slot_offers` (partial unique index `(queue_id, slot_start) where status='pending'` = one live
claim per slot), `slot_releases` outbox written by the `tickets_release_slot` trigger (fires when
an active ticket is cancelled / no-showed / moved to another slot; also `pg_notify`s
`arrivio_slot_freed`). All three RLS-on/no-policies (backend-only). Entitlements:
`freed_slots` (use the watch) and `freed_slots_auto` (hands-off claim), both already seeded on
`consumer_premium`.

**Backend** `src/lib/freedSlots.ts`: `getOccupancy`, `getDensity` (`users applied / selected
slots`), `saveWatch`/`deactivateWatch`, `promoteNextLocked` (FIFO cascade, entitlement-aware,
auto-claims when `freed_slots_auto`), `claimOffer`/`declineOffer` (atomic: `pg_advisory_xact_lock`
+ `for update`), `runFreedSlotPass` (releases + offer expiry). A claim **swaps** an existing
ticket to the freed slot (its old slot's release is re-drawn to the next watcher) and deactivates
the fulfilled watch. Scheduler in `server.ts`: 30s interval safety net + instant `sql.listen(
'arrivio_slot_freed')`. `src/routes/freed-slots.ts`: `GET/PUT/DELETE /api/queues/:id/slot-watch`,
`POST .../occupancy`, `POST .../slot-density`, `GET /api/offers`, `POST /api/offers/:id/claim|
decline`. `bookTicketTx` now refuses a slot with a pending offer for another user (`slot_reserved`,
409).

**Client:** `src/lib/api/freed-slots.ts`; `src/components/slot-range-picker.tsx` (calendar + time
grid, two draggable triangular corner handles with an active-handle state — the active one is full
opacity and clicking a cell moves it; taken cells greyed; month watermarks; text-selection off; on
web a transparent interaction layer above the cells handles mouse press-highlight, drag (both
corners collapse onto the pointer; both handles show passive while pressed, cursor `grabbing`) and
double-click-to-collapse, while the handles stay above it — on native the same is reachable via
long-press to arm a drag (a plain swipe still scrolls; the grid responder only claims once armed)
and double-tap to collapse). Cells are **memoised** (a year calendar is ~370 cells, so a drag must
not re-render them all — this was the on-device lag) and each corner handle sits in a 44px touch
target that captures and blocks the native responder so the ScrollView cannot steal it; screen
`src/app/(app)/user/queues/[id]/watch.tsx` (density debounced, auto-apply switch, offer
claim/decline, subscription gate); entry points on the booking time step and the queue page. WS
boilerplate extracted to `src/hooks/use-queue-realtime.ts`; `useQueueTicketsRealtime` now consumes
it, and the picker re-reads occupancy + offers on each ticket signal. i18n `freedSlots.*` en/es.

**Tests:** `backend/tests/freed-slots.test.ts` (6) — free gate, density, FIFO cascade + reserve +
unlock, swap-on-claim, auto-apply, day-occupancy. Suite 52 passed / 3 skipped; tsc/eslint/jest
clean. Live Playwright confirmed grid + handles, save, and cancel → instant offer → claim.

**Calendar horizon + in-flow pickers (follow-up).** `queues.calendar_horizon`
(`month`|`quarter`|`year` = 30/90/365 days, migration `20260906000000`, applied live) is chosen in
the create wizard + manage screen. `book.tsx` now uses the range picker on both steps: the date
step is a **calendar grid** (weekday columns, one row per week, day-of-month in each cell, a faint
month-name watermark centred across each month's block of rows) and the time step a single-day grid of **slot**
cells. `SlotRangePicker` gained `order` (`'row'` for the calendar's row-major range vs the default
column-major), `cellLabel` and `watermarks`. The CTA
adapts: free cell in range → "Select this day" / "Book HH:MM" (books the first free slot); all
locked → "Save alert" (inline `saveSlotWatch`, 403 → subscription CTA). `POST
/api/queues/:id/day-occupancy` (comma-joined day list + `unnest`, not jsonb — postgres.js
double-encodes a jsonb param) feeds day cells so a year horizon is one query. `horizonDays()` in
`src/lib/calendar-horizon.ts`; `calendar_horizon` added to `src/types/database.ts` by hand.

**Gotchas:** the `tickets_release_slot` trigger must cast `status::text` (enum vs text param);
the backend process must be started detached (WMI `Win32_Process Create`) — `Start-Process` from
the tool is killed when the shell command times out. `forecast.ts` `buckets` is still kept but
unused (density uses live watchers, not hourly load). The `arrivio_slot_freed` listener
**coalesces** passes (one running + at most one queued): a bulk cancellation fires one notify per
slot, and an unguarded pass-per-notify stampedes the connection pool (login requests hang). Clear a
stale `slot_releases` backlog directly if a bulk delete was done outside the app.

### B2C subscription + queue drift estimate (J2) — previous session

Product decision: besides the **owner** subscription (queues/analytics, commission rates),
there is now a **consumer** (B2C) subscription selling platform value to ordinary people:
personal windows, reminders, freed-slot claims. Same account can hold both.

**J2 scope was corrected mid-session.** The original "best time to come" forecast assumed
**walk-in** queues. The product has no walk-in mode (only scheduled booking + attendance), so
the customer holds a fixed slot and a "come later" suggestion is wrong. The feature is now a
subscriber-only **drift line** — "Queue may shift by ~N min due to load" — where N is the
typical visit duration (`avgServiceSeconds`). The hourly `buckets` dataset is retained and
documented in `backend/src/lib/forecast.ts` because the **J3 range picker needs it** for its
density figure (`users applied / selected slots`). Do not delete `buckets`.

**DB (applied live via supabase MCP + migration files):**
- `20260901000000_queue_timezone.sql` — `queues.timezone` (IANA text, default 'UTC'). Postgres
  forbids a subquery in CHECK, so IANA validity is enforced at the backend boundary; the
  forecast query falls back to UTC.
- `20260901000100_subscription_kinds.sql` — `subscription_plans.kind ('owner'|'consumer')`;
  boolean feature gates in `features` (the old display array moved to `feature_list`);
  `commission_rate`/`flat_fee` made nullable (consumer plans have none); seeds
  `consumer_free` + `consumer_premium`; `account_subscriptions` gains `kind` and PK becomes
  `(owner_id, kind)`; `handle_new_profile_subscription` now creates both free rows;
  `payment_intents.subscription_kind` so a checkout intent knows which product it buys.
- **Note:** `account_subscriptions` and its trigger had been created ad-hoc on the live DB with
  no migration file; that migration now documents/extends them.

**Backend:**
- `src/lib/forecast.ts` — buckets completed tickets by (ISO weekday, hour) **in the queue's
  timezone**; wait = `completion_time - coalesce(booking_time, slot_start)`; `MIN_SAMPLES = 3`;
  90-day trailing window. Returns live estimate, best upcoming windows (next 24h), samples.
- `src/lib/entitlements.ts` — `getEntitlements(userId, kind)` merges the plan's boolean
  `features`; expired paid plans degrade to free; missing rows are treated as free.
- `src/routes/forecast.ts` — public `GET /api/queues/:id/forecast` with `optionalAuth`: basic
  block to everyone, `personal` windows only with `forecast_personal`, else `personalLocked`.
- `src/plugins/auth.ts` — new `optionalAuth` decorator (sets empty `userId`, never rejects).
- `src/routes/account.ts` — every route kind-aware (`?kind=`, `kind` from the chosen plan),
  new `GET /api/account/plans?kind=`.
- `src/routes/payments.ts` — `accountRates` filters `kind='owner'`; callback finalizes the
  subscription row of `subscription_kind`.

**Client:**
- `src/lib/api/account.ts` — `getAccountSubscription(kind)` / `getAccountPlans(kind)`;
  `AccountSubscription` gains `kind`.
- `src/lib/api/forecast.ts` + `src/components/queue-forecast-card.tsx` — free block +
  "Get Personal" CTA when locked; rendered on the queue page and the booking date step.
- `src/types/database.ts` regenerated (now includes `account_subscriptions`, `kind`,
  `subscription_kind`, `queues.timezone`).
- i18n `forecast.*` in en/es.

**Tests:** `backend/tests/forecast.test.ts` (3) + a consumer-separation test in
`subscription.test.ts`; suite 43 passed / 3 skipped. Root jest now ignores `/backend/`
(fixed I6). tsc (client+backend), eslint, jest clean. Verified live with a seeded
slow(10:00)/fast(11:00) pattern: the fast window ranks first; Playwright confirms free
account sees the CTA and a consumer subscriber sees personal windows.

**Not done:** the window is a prediction, not a reservation — drift re-estimation and
per-operator service times remain open. Public *anonymous* page does not exist yet (app has
no un-authed route), so the free block is currently seen by signed-in users only.

### J1 — smart reminders ("time to leave") — same session

Booking reminders: at each configured offset before `slot_start` (default 60/30/10 min) a
push goes out. Scoped to booking offsets; the walk-in "you are #3" alert belongs to J3.

**DB (`20260902000000_reminders.sql`, applied live):**
- `device_tokens` (user_id, token unique, platform; backend-only RLS) — where to reach a
  closed app. Expo push token per install.
- `notifications` (which already existed, empty) extended into an outbox: `title`, `channel`,
  `dispatched_at`, `sent_error`, `dedupe_key` (unique — makes enqueue idempotent), plus
  status/channel checks. **Gotcha:** the unique index on `dedupe_key` must be non-partial —
  `on conflict (dedupe_key)` cannot infer a partial index (`where dedupe_key is not null`).

**Backend:**
- `src/lib/notify.ts` — provider seam: `sendPush` (Expo Push API `exp.host/--/api/v2/push/send`)
  and SMS/WhatsApp no-op stubs; `dispatchNotification` records sent/failed/skipped per row.
  A user with no token is `skipped`, not failed.
- `src/lib/reminders.ts` — `dueOffsets` (pure, tested), `enqueueDueReminders` (idempotent),
  `dispatchPending`, `runReminderPass`; in-process `setInterval` scheduler started from
  `server.ts`. **Never use `sql.array(...)` with built-in element types:** postgres.js only
  fills `typeArrayMap` for custom types, so `sql.array(['waiting','called'])` is sent as
  `text` (oid 25) and Postgres rejects it with `42809 op ANY/ALL (array) requires array on
  right side`. Use a dynamic list instead — `t.status::text in ${sql(ACTIVE_STATUSES)}`
  (posted as `($1,$2)`); a bare JS array param also works.
- `src/routes/devices.ts` — `POST/DELETE /api/device-tokens` (requireAuth).
- `config`: `push.provider` (expo|noop, default noop), `sms.provider` (noop),
  `reminderOffsetsMinutes` from `REMINDER_OFFSETS_MINUTES`.

**Client:** `expo-notifications` (plugin added in `app.json`); `src/lib/push.ts` registers the
token on sign-in/app-restore and unregisters on sign-out (called from `contexts/auth.tsx`);
foreground banner handler in `app/_layout.tsx`.

**Tests:** `backend/tests/reminders.test.ts` (3). Suite 46 passed / 3 skipped. Verified the
live pipeline with a one-off script: the backend reached Expo and got a structured rejection
for a fake token (proving the call goes out). To deliver to a real phone, set
`PUSH_PROVIDER=expo` in `backend/.env` (done locally) and open the app in Expo Go.

Reminder text (same session): every offset now says **"Time to attend: your booking is at
HH:MM. N ahead of you in the queue."** — the people-ahead count replaced the vague "You are
next". Computed with a correlated count over active tickets in the same queue.

### UI/UX + security fixes (same session)

- **Top bar** is now `home | location | ⚙`. The role label and the screen title were removed
  (the title was `Stack.Screen options={{ title: t('role.user') }}`). The settings menu trigger
  is a gear icon; the **signed-in email is the first line** of the menu.
- The location chip lives **only on the main dashboard** (`showsLocationChip` = exact path
  match). It truncates at 264px with the full `country / city` shown in the picker dialog.
- The settings dropdown was an absolutely-positioned view inside the header and was invisible
  on Android (separate native layer). It is now a **`Modal`**; backdrop is a *sibling* of the
  menu because RN's `Pressable` `stopPropagation` is unreliable.
- **Booking stepper:** only the final Confirm has a button; picking a service or a date
  auto-advances; a queue with no service list skips step 1.
- **Cancel booking** refreshes immediately (via the realtime hook's `refresh`) and scrolls to
  top, instead of waiting for the WS echo.
- **Subscription page** is kind-aware by **active UI** (`activeView`): user area → consumer
  plans, owner area → owner plans, operator → no entry. Fixed a latent bug where the current
  plan was detected by comparing a tier string to a plan id.
- **Queue creation is owner-only again** — see TASKS.md G1-REV. Migration
  `20260903000000_queue_insert_owner_role.sql`; guarded by `backend/tests/rls.test.ts`.
- **Fixed a real 403 bug:** the booking and queue screens called staff-only assignment
  endpoints, so ordinary customers got `forbidden`. Both assignment *reads* are now
  `optionalAuth` (service list is public data); mutations stay staff-gated.
- `ApiError` now carries `METHOD path → error (HTTP n)` — this is what made the 403 findable.
- **`SafeAreaView` sweep:** screens under a native header use
  `edges={['left','right','bottom']}`. Two screens imported `SafeAreaView` from `react-native`
  (no `edges` prop) and had to switch to `react-native-safe-area-context`.

### Backend migration: Supabase → Node.js/Fastify (earlier sessions)

Goal: Expo → Node.js/Fastify → PostgreSQL (Supabase-hosted) → Ameria vPOS.
Supabase Auth kept temporarily (backend verifies GoTrue HS256 JWTs via
SUPABASE_JWT_SECRET); Supabase DB kept as PostgreSQL host; business logic +
payments move to `backend/`.

**Backend** (`backend/`, own package.json, pnpm, TS strict, CJS, Fastify 5):
- `src/config.ts` env (DATABASE_URL, SUPABASE_JWT_SECRET, AMERIA_VPOS_* —
  creds backend-only), `src/db.ts` (postgres.js, service creds, RLS bypassed
  → authz enforced in routes), `src/plugins/auth.ts` (@fastify/jwt,
  `requireAuth` preHandler, userId from `sub`), `src/app.ts`/`server.ts`,
  Dockerfile (node:22-alpine multi-stage, pnpm).
- `src/lib/ameria.ts` — InitPayment/GetPaymentDetails/RefundPayment, creds
  from env, AMERIA_TEST_OVERRIDE for sandbox (amount 10 AMD).
- `src/lib/booking.ts` — `bookTicketTx` (port of client bookTicket) runs in
  caller's transaction + `pg_advisory_xact_lock(hashtextextended(queue_id,0))`
  serializes per-queue bookings (fixes overbooking race). Uses existing RPCs
  `get_queue_operator_count` / `get_next_ticket_number`.
- `src/routes/payments.ts`:
  - `POST /api/payments/initiate` (auth): price/currency read from queues
    server-side; order_id from `ameria_order_id_seq`; inserts payment_intents;
    returns Ameria redirectUrl. platform web|native stored for callback redirect.
  - `GET /api/payments/ameria/callback` (Ameria BackURL): idempotent
    (pending→processing claim), GetPaymentDetails verify, amount check,
    finalize in one tx (fees + bookTicketTx + payment cols + intent), auto
    compensating refund on booking failure; 302 → app (web URL or
    `attndio://` deep link) with status/orderId/queueId/error.
  - `GET /api/payments/status/:orderId` (auth, owner-only).
  - `POST /api/payments/refund` (auth): server-side org/queue-owner check.
- `src/lib/tickets.ts` — server-side ticket ops: `getStaffRole` (port of RLS
  `is_queue_staff`: queue owner or active operator), `cancelTicket`,
  `updateTicketStatus`, `verifyTicket` (code lookup server-side),
  `registerWalkin` (slot scan + advisory lock + bookTicketTx),
  `extendCheckInDeadline`, position recompute as single row_number() UPDATE.
- `src/routes/tickets.ts` — `POST /api/tickets/book` (free queues only;
  paid refused → cannot bypass payment), `/walkin`, `/verify`, `/:id/cancel`,
  `/:id/status`, `/:id/extend`. All requireAuth; authz enforced server-side.
- `POST /api/payments/mock-pay` (PAYMENT_PROVIDER=mock only) — dev mock
  payment + atomic bookTicketTx + payment columns; refund route skips the
  bank call under mock.
- Migration `20260815000000_payment_intents.sql`: payment_intents table (RLS
  enabled, NO policies → PostgREST denied; backend-only) +
  `ameria_order_id_seq` (start 4542001 sandbox range). **Must be applied to
  live DB** (`supabase db push` or paste in SQL editor).

**Client**:
- `src/lib/api-client.ts` — fetch wrapper, attaches Supabase access_token,
  base `EXPO_PUBLIC_API_URL`.
- `src/lib/api/payment.ts` — `startRedirectBooking(queueId/slot/assignment)`
  → backend initiate; `completeRedirectBooking(orderId)` → backend status;
  `payAndBook` (mock) → backend `/api/payments/mock-pay`; `refundTicket` →
  backend refund for ALL providers (mock skips bank call server-side).
  finalizePaidBooking/getOrgRates deleted.
- `src/lib/api/tickets.ts` — mutations (bookTicket/cancelTicket/
  updateTicketStatus/verifyTicket/registerWalkin/extendCheckInDeadline) are
  now backend calls via apiFetch; only reads (getQueueTickets/getMyTickets/
  checkActiveTicket) stay on PostgREST. verifyTicket now takes
  (queueId, code) — lookup is server-side. Dead `joinQueue` deleted.
- `src/lib/payment/vpos.ts` — now `backendVposProvider` placeholder (throws);
  all Ameria code removed from client. `index.ts` — hardcoded sandbox creds
  + EXPO_PUBLIC_VPOS_* config deleted.
- `callback.tsx` — consumes backend redirect params (status/orderId/queueId/
  error), polls status endpoint only as fallback. `book.tsx` passes no
  price/userId/backUrl. `redirect.ts` — getPaymentBackUrl removed.
  `pending-booking.ts` + `scripts/vpos-proxy.mjs` deleted.
- verify deep-link + monitor VerifyTab no longer pre-query tickets by code —
  single backend verify call.
- `.env.example`: EXPO_PUBLIC_API_URL added; all VPOS creds removed.

- `src/routes/orgs.ts` — POST/GET /api/orgs, GET/PATCH/DELETE /api/orgs/:id. `getOrgRole` in
  `src/lib/orgs.ts` (owner|staff|null). PATCH whitelist — protected: commission_rate,
  flat_fee, subscription fields (403 field_not_editable). DELETE 409 on FK.
- `src/routes/operators.ts` — operators list (GET /api/queues/:queueId/operators?orgId=),
  invite (409 already_invited), pending list, PUT /api/operators/:operatorId/assignments,
  PATCH queue-operators/:id/status, DELETE queue-operators/:id + invitations/:id,
  invitations mine (enriched queue_name/org_name/invited_by_name)/check/redeem,
  assignments GET (queue/org/all with global+local) + POST/PATCH/DELETE (409
  assignment_in_use). All requireAuth; authz via orgRole/getStaffRole.
- Client rewired: `src/lib/api/organizations.ts`, `operators.ts`, `invitations.ts`,
  `queue-assignments.ts` → backend apiFetch (reads+mutations). inviteOperator returns
  PendingInvitation, call sites try/catch.
- **Fixes found in verify**: `src/lib/api-client.ts` only sends Content-Type when body
  present (Fastify v5 400 FST_ERR_CTP_EMPTY_JSON_BODY on bodyless DELETE); ApiFetchOptions
  method gained 'PUT'; @fastify/cors v11 default methods GET,HEAD,POST → explicit
  GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS in `backend/src/app.ts`; jwks.ts JsonWebKey
  import (node:crypto has none) → local interface.

- src/routes/monitors.ts — GET /api/queues/:queueId/monitors (staff), POST (owner, 409
  already_exists, creates GoTrue user via src/lib/gotrue.ts admin API, returns
  email+password ONCE), PATCH .../monitors/password (owner, min 6 chars). Password
  NEVER stored — migration 20260816000000_monitor_credentials.sql dropped
  queue_monitors.password + get_queue_monitor_credentials RPC (plaintext leak fix).
  Requires SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (backend-only env). Gotrue quirk:
  admin ?email= and ?filter=email&keyword= return wrong/empty results — fetch
  per_page=1000 + exact match in JS.
- `src/routes/analytics.ts` — GET /api/orgs/:orgId/analytics/free|premium (owner-only,
  period 24h|7d|30d|90d|1y|all). Free: queue summary + ticket status counts + top 5
  queues. Premium: revenue/fees/netPayout, ticket volume, daily/weekly trends, category
  stats, global + per-queue assignment stats (tickets via ticketCountByAssignment),
  per-operator ticketsHandled (assignment-based — tickets table has NO operator_id).
  `countStats` returns Omit<TicketStats,'total'> (spread + explicit total).
- `POST /api/orgs/:id/subscription` — owner-only, planId must exist in
  subscription_plans; sets subscription_tier/start/end AND commission_rate/flat_fee
  from plan row; free → end=null. Invalid plan → 400 invalid_plan.
- Client rewired: `src/lib/api/analytics.ts` (getFreeAnalytics/getPremiumAnalytics via
  apiFetch, periodLabel attached client-side), `changeSubscription` in organizations.ts,
 hashes, bcryptjs), GET /api/auth/me,
  POST /api/auth/email-exists. Signup inserts auth.users (on_auth_user_created
  trigger auto-creates profiles row) + sets is_queue_owner/is_operator. Tokens:
  HS256 signed with AUTH_JWT_SECRET (defaults to SUPABASE_JWT_SECRET) — same secret
  means PostgREST still accepts them for reads; exp 7d.
- Client auth off Supabase: `src/lib/token-store.ts` (AsyncStorage token +
  getAuthUserId JWT sub decode), `src/lib/api/auth.ts` (login/signup/me/emailExists),
  `src/contexts/auth.tsx` rewritten (backend calls; `supabase.auth.setSession` seeds
  the PostgREST session with the backend token; autoRefreshToken now false in
  supabase.ts; signOutLocal() = clear token + local supabase signout). monitor
  detection by `qm-*@arrivio.app` email only (user_metadata gone). operator.tsx
  email check via backend. Test users' passwords were reset to `testpass123`
  (dev only). Real-time hook still uses supabase.channel (phase 7 will replace).
- Backend tsconfig: module/moduleResolution node16 (TS6 hoisted from root
  deprecated node10).
Migration plan phases: 0 skeleton ✅, 1 payments ✅, 2 booking/ticket writes ✅,
2 booking/ticket writes ✅, 3 org/operator mgmt + invitations ✅ (smoke-tested via
minted HS256 token + Playwright UI: owner dashboard reads, invite→pending→remove),
4 monitors ✅ (kill Edge Functions), 5 analytics/subscriptions ✅,
6 auth off Supabase ✅ (backend login/signup/me/email-exists; UI login/signout
round-trip verified via Playwright), 7 realtime → WS ✅ (pg_notify trigger on
tickets → backend sql.listen → ws server on /ws, subscribe msg with Bearer token,
change signal only — clients refetch via RLS-filtered PostgREST; client hook
useQueueTicketsRealtime rewritten (WS + reconnect, no supabase.channel); live
UI update verified via Playwright: external booking appeared without reload).
Phase 8 hardening (security holes closed):
- Migration `20260816130000_harden_privileged_fields.sql` — BEFORE UPDATE triggers on
  profiles (is_queue_owner/is_operator) and organizations (commission_rate, flat_fee,
  subscription_*) raise for PostgREST roles (authenticated/anon); backend service-role
  connections exempt (current_setting('role')). Verified live: self-grant 400 P0001,
  self-edit rates 400, benign profile edits + backend subscription route still 200.
- Migration 20260816140000_narrow_rls_read_leaks.sql (applied live): profiles select policy narrowed to own row (+is_admin); any_queue_access rewritten - ticket-holder clause dropped (was: any customer could read the whole queue's tickets), global is_queue_owner flag replaced with per-queue check; monitors keep ticket reads (verify screen). Guarded by backend/tests/rls.test.ts (policy qual + function body assertions).
- Edge Functions: already removed from repo (only supabase/functions/.gitkeep left);
  queue_monitors plaintext passwords already dropped in phase 4.
- e2e/home.spec.ts: real sign-in round-trip smoke (needs backend + test user);
  test.setTimeout(120s) because Metro dev bundle rebuilds on first hit.

**Backend tests** (`backend/tests/`, vitest 4, `npm test` in `backend/`):
- Integration tests via Fastify `app.inject()` against the LIVE DB - fixtures created through real routes (signup/login) + direct SQL for queues; cleaned up in afterAll (tickets -> payment_intents -> assignments -> queues -> orgs -> auth.users).
- `tests/helpers.ts` - `getApp`/`closeApp` (app singleton), `createUser`/`login`/`createOrg` (real routes), `createQueue` (direct SQL), `auth()` header helper, `freshUser` per-test pattern (one active ticket per user!), `cleanupFixture`.
- `auth.test.ts` (7) - signup/login/me/email-exists incl. 401/400/409/duplicates.
- `tickets.test.ts` (10) - book (auth/closed/paid-bypass/double-book 409), cancel authz, status transitions, verify, walkin staff-only, extend.
- `payments.test.ts` (13) - ameria lib mocked (vi.mock) with `paid: true` + amount; initiate (free-queue 400, provider failure 502, intent row + seq), mock-pay atomic fees (25 -> 1.25 fee / 23.75 payout), callback (paid/amount-mismatch/idempotent/unknown 404), status (payer-only, 404 others), refund authz.
- Gotchas: numerics come back as STRINGS from postgres.js - `Number()` before assertions; mock-pay response ticket lacks payment cols (query DB instead); status/:orderId is payer-only (404 for everyone else); duplicate pending intents are ALLOWED (409 only on active tickets); `logger: true` pino output pollutes test stdout (expected).
- Config `tests/vitest.config.ts`: root resolved to backend, `pool: forks`, `fileParallelism: false`, PAYMENT_PROVIDER=mock. ~100s (bcrypt hashing dominates).

Verify status: backend tsc build ✅, boots + /health ✅, client tsc ✅,
eslint ✅, jest ✅. Phase 3-5 smoke-tested live via minted HS256 token +
Playwright UI. Backend running: `backend/server.pid` (dist/server.js,
localhost:3000). Web dev: expo start port 8081.

### Monetization model decided: subscriptions only, no ticket money (previous session)

Decision (pre-launch, breaking changes allowed):
- **Paid queue = informational flag.** The customer sees the price and pays the organizer at
  the venue; the platform collects nothing → no chargebacks, no KYC, no payouts, no
  third-party payment APIs. `queues.is_paid` + `ticket_price` are display fields.
- **Revenue = account subscriptions only** (account-scoped, H1–H5).
- Org delete policy: never standalone (409 `org_not_deletable`); only with the account.
  On account deletion the subscription is cancelled with **no refund**.

Implemented:
- `book.tsx` no longer calls any payment API — always `bookTicket`; price is shown as
  "pay at the venue" (`book.payAtVenue`) and the public queue page shows
  `queue.paidPrice` ("Paid · 10.00 USD — pay at the venue").
- Backend `POST /api/tickets/book` accepts paid queues (removed `Queue requires payment`).
- Ticket payments FROZEN with a header note in `backend/src/routes/payments.ts`:
  `/api/payments/initiate`, `/api/payments/mock-pay`, `/api/payments/refund` are unused by the
  app but kept green (tests) for a future sub-merchant/holdback model. Live there:
  `/ameria/callback` (subscription finalize) + `/status/:orderId` (subscription polling).

Cleanup done in the same pass:
- Deleted `organizations/[id]/payments` screen (payouts/paid tickets/refund), its org-page
  ActionChip and its i18n keys; client `payAndBook` / `startRedirectBooking` /
  `refundTicket` / `getOrgPayoutHistory` / `getOrgPaidTickets` / `getOrgAnalytics` removed;
  client `fees.ts` removed; dead `deleteQueue` + `queue.manage.sectionDanger` /
  `deleteQueue` / `book.payNow` keys removed.
- `TASKS.md` §J holds the payout-model options, the B2C monetization ideas and the two open
  policies (freed-slot allocation, forecast drift/slot-shift). I11 tracks the
  `tickets.user_id` / `payment_intents.user_id` CASCADE → SET NULL fix.

Tests: backend 39 passed / 3 skipped (the paid-queue test now asserts booking works without
payment); tsc (client+backend), eslint, jest clean.

### Subscription on the account + queue scope switching (previous session)

Follows the account↔org model work. Implemented G5, H1–H6 from `TASKS.md`.

**DB (applied live + migration files):**
- `queue_org_ownership_guard`: `queues_insert_authenticated` / `queues_update_owner` now also
  require `is_org_owner(organization_id)` (or `is_admin()`), so a queue owner can no longer
  attach a queue to someone else's org.
- `account_subscriptions` (H1): `owner_id` PK → profiles, `plan_id`, `tier`,
  `commission_rate`, `flat_fee`, `started_at`, `expires_at`; RLS on, **no policies**
  (backend-only, like `payment_intents`). Trigger `profiles_create_subscription` seeds a
  free row per account; backfilled from each owner's org subscription.
- `payment_intent_account_subscription_kind`: `payment_intents_kind_check` now also allows
  `queue_id null + org_id null + plan_id not null` (account subscription intents).
- `queues.organization_id` may be NULL + `queues.visibility` (see previous session).

**Backend:**
- New `src/routes/account.ts`: `GET /api/account/subscription` (creates a free row if
  missing), `POST /api/account/subscription` (free switch; paid → 400 `payment_required`),
  `POST /api/account/subscription/initiate`, `POST /api/account/subscription/mock-pay`.
  Registered in `app.ts`.
- `routes/orgs.ts`: all three org-scoped subscription endpoints **removed** (H2/H5), along
  with their now-unused imports.
- `routes/payments.ts`: `accountRates(ownerId)` helper — **fees come from the queue owner's
  account subscription** (H3), used by both `/initiate` and `/mock-pay`; callback finalizes
  account subscriptions via `if (current.plan_id && !current.queue_id)` and redirects with
  `planId`; refund query uses a **LEFT JOIN** on organizations so personal queues are
  refundable by their owner (H6 partial).

**Client:**
- `src/lib/api/account.ts` — `getAccountSubscription` / `applyAccountSubscription`
  (local `AccountSubscription` type; the table post-dates the last type generation).
- `src/lib/api/payment.ts` — subscription helpers are account-scoped (`{ planId }`), and
  `completeRedirectBooking` reports `planId` for subscription checkouts.
- `src/app/(app)/account/subscription.tsx` — moved from `organizations/[id]/subscription`
  (deleted); menu entry in `header-right.tsx`; org page Subscription chip removed; callback
  redirects there.
- Analytics screen gates premium on the **account** subscription (H4).
- Queue manage screen: **Scope & visibility** section (attach/detach org, shows listed state) — G5.

**Tests:** new `backend/tests/subscription.test.ts` (4) — free default, paid-without-payment
guard, premium mock checkout, and premium fee application on a $25 ticket (0.80 fee with
2% + $0.30, proving fees come from the account). Suite: 39 passed / 3 skipped.

**Note:** `src/types/database.ts` does not yet include `account_subscriptions`; regenerate
when convenient (H7).

### Account ↔ Organization 1:1 + personal queues (previous session)

Model change: one account = one organization (auto-created, verification-gated),
and anyone can create queues. Implemented F1–F4 + G1–G3 from `TASKS.md`.

**DB (applied live + migration files):**
- `account_org_1to1`: `organizations.status ('draft'|'pending'|'confirmed'|'rejected')`,
  `submitted_at`, `reviewed_at`, `review_note`; multi-org owners deduped (oldest org kept,
  queues/assignments/payouts re-pointed); unique `organizations_owner_id_uidx`; trigger
  `profiles_create_org` creates a draft org (`<first name> organization`) when
  `profiles.is_queue_owner` flips true; pre-existing orgs backfilled to `confirmed`.
- `queue_visibility_optional_org`: `queues.organization_id` nullable, FK `on delete set null`,
  `queues.visibility ('listed'|'unlisted')`, check `listed → organization_id IS NOT NULL`.
- RLS: `queues_insert_owner` (required `is_queue_owner`) replaced by
  `queues_insert_authenticated` (`auth.uid() = owner_id` only).
- Regenerated `src/types/database.ts` (also picked up the previously-missing
  `get_queue_operator_count` / `get_next_ticket_number` RPCs → old book.tsx tsc errors gone).

**Backend:**
- `auth.ts`: `GET /api/auth/me` + getProfile now return `is_admin`; signup comment notes the
  org trigger.
- `orgs.ts`: `POST /api/orgs` 409 `org_exists`; `GET /api/orgs` → `{ org, orgs }`;
  `POST /api/orgs/:id/submit` (owner, draft/rejected → pending, 409 already_confirmed/pending);
  `GET /api/admin/orgs?status=` + `PATCH /api/admin/orgs/:id/status` (is_admin);
  `DELETE /api/orgs/:id` → 409 `org_not_deletable`; status/review fields in `PROTECTED`.
- `lib/orgs.ts`: `getMyOrganization`, `isAdmin`.

**Client:**
- `getMyOrganization()` (+ deprecated array helper), `submitOrganizationForConfirmation`,
  `getPendingOrganizations`, `reviewOrganization`; `deleteOrganization` documented as blocked.
- `guards.tsx` gains `role="authenticated"`.
- Wizard `queues/create.tsx`: step 1 is now a **scope chooser** (My organization vs Direct link
  only, with descriptions), no org list/auto-skip; writes `organization_id` + `visibility`;
  wrapped in `RequireRole role="authenticated"`.
- Org page: status badge + submit-for-confirmation box (`org.status.*`, en/es).
- Dashboard: "Not confirmed" badge; single org.
- New admin screen `src/app/(app)/admin/orgs.tsx`, entry in the header menu for admins.
- Browse (`getActiveQueues`, `getOrgsByCategory`) filters `visibility='listed'` + non-null org.

**Verified:** tsc (client+backend), eslint, jest, backend vitest 35 passed/3 skipped.
Live: signup→draft org; 409 second org; submit→pending; admin confirm/reject; non-owner can
insert an unlisted org-less queue (PostgREST 201), spoofed owner_id 403, `listed`+no-org 400,
unlisted hidden from browse but readable by id.

**Test suite fix:** `tests/vitest.config.ts` pins `AMERIA_TEST_OVERRIDE=false` (backend/.env
sets true, which skips the amount check and broke the mismatch test). `payments.test.ts` now
cleans intents in `afterEach` (leaked pending intents could finalize the wrong queue).

### Monetization + Analytics + Global Assignments + vPOS (earlier session)

**Objectives**: paid queues (commission per ticket), premium subscription (lower
rates), mock payment service (swappable), refund flow, analytics dashboard
(free/premium), global org-scoped assignments, payment-provider abstraction
(`EXPO_PUBLIC_PAYMENT_PROVIDER` = `mock` | `vpos-test` | `vpos-live`).

**Current truth:**
- Paid queues became **informational only** — the platform collects no ticket money
  (see "Monetization model decided" above). The ticket-payment routes are frozen but
  kept green for a possible sub-merchant model: `/api/payments/initiate`, `/mock-pay`,
  `/refund`. Live: the Ameria callback (subscription finalize) and `/status/:orderId`.
- Analytics dashboard, global/org-scoped assignments, the operators screen and the mock
  payment service shipped and are in use.
- **vPOS/Ameria sandbox is still blocked** on merchant activation at the bank (the test
  gateway 500s on InitPayment even with deliberately wrong credentials). Tracked as `I7`
  in `TASKS.md`; do not burn sandbox requests until the bank confirms.
- Deleted in the later subscription/monetization cleanup — **do not look for them**: the
  org payments screen, `src/lib/payment/fees.ts`, and the org-scoped subscription page
  (now `/account/subscription`).
- Migrations from that session: `20260725221700_paid_queues.sql`,
  `20260725233800_global_assignments.sql`.
