# attnd.io — Multilingual Content & Automated SEO Implementation Plan

> **Status (2026-10): implemented and merged to `main`.** Phases 2–6 are done,
> Phase 7 is partial, Phase 8 shipped in a different shape than planned — see §0.
> §2 ("current repository findings") describes the repo **before** the work and is
> kept as the historical baseline. Phase headers in §13 carry the status.
> Every claim below is tagged **[verified]** (read from the repo / live DB) or
> **[assumption]** (needs confirmation before acting).

---

## 0. Implementation status (what actually shipped)

**The rendering decision changed.** §6.4 recommended `web.output: "server"` (SSR).
We shipped a **static export (SSG)** instead: Expo SDK 57 SSR was not stable enough
and SSR/static cannot coexist in one project. Consequences: no server runtime, the
export is hosting-independent, and `robots.txt` + sitemaps are written by a
post-export script (`scripts/generate-web-seo.mjs`). The export now also contains
`dist/app-shell.html` (and a normalized `dist/index.html`) for direct loads of
private/action routes that have no prerendered HTML; hosting still serves static
files first. Deployment contract: `docs/DEPLOYMENT.md`. Invariants live in AGENTS.md →
"Web SEO export, runtime UI localization & hosting".

**Runtime UI languages and SEO languages are separate states.** A language is
runtime-supported when it is enabled and has bundled or published UI resources
(the Storage manifest); it is build-exported only when `dist/<locale>` exists.
Publishing writes the versioned file + manifest and makes the UI locale live, but
does not regenerate SSG pages, canonical/hreflang, sitemap, or robots. Until the
next `build:web`/deploy, a runtime-only language uses the noindex shell and must
not be advertised as an alternate. The future publish→CI deploy hook is documented
in `docs/DEPLOYMENT.md`; no hosting/CI automation is configured.

**Entity-content translation changed shape (2026-10).** The editor's AI generation is
draft-only: it translates the current (unsaved) canonical fields and fills the target
language's local draft; only Save persists — one atomic batch — stamping each generated
locale's AI origin from its job id (`ai_translated_at`/`ai_model`/`ai_content_hash`).
Freshness tracking (`field_hashes`, `ai_outdated`/`manual_outdated`, `stale_fields`) was
removed by design (migration `20261026000000_drop_translation_source_hashes.sql`). See
AGENTS.md → "Editor AI is draft-only".

| Phase | Status |
| --- | --- |
| 1 Investigation & contracts | done (this doc) |
| 2 i18n foundation | done — locale-prefixed `src/app/[locale]/**`, `resolve-locale`, header switcher, DB language list |
| 3 Multilingual entity data | done — `*_translations` tables, `default_locale`, TranslationEditor, structured + translatable address block |
| 4 Automatic SEO infrastructure | done — `src/lib/seo/*` (`generateSeo`), `<SeoHead>`, JSON-LD, canonical/hreflang, guarded `EXPO_PUBLIC_SITE_URL` |
| 5 Indexing administration | done — `static_route_indexing` + admin indexing panel |
| 6 Sitemap & rendering pipeline | done **as SSG** — per-locale sitemaps + index + `robots.txt`, app shell, static-route robots; **hosting/CI and publish→rebuild automation still not configured** |
| 7 Image optimization | **partial** — `ogImageUrl` (1200×630 OG via Supabase `render/image`) done; thumb/card variants and replaced-image cleanup not done |
| 8 Translation automation | **done for UI locale files** (`en.json` → any language, published to Storage, K1); AI translation of *entity content* still open |

**Left** (full list in `TASKS.md` §L): hosting + Google Search Console, `SearchAction`,
`priceRange`/`sameAs`, deep-link Apple Team ID / Play SHA-256, and the `.well-known`
Content-Type entry for the chosen host. `ImageObject` dimensions, ShareRow on queue/org,
the native share sheet and the event QR are done.

---

## 1. Executive summary

attnd.io today is an **authenticated, single-language, SPA-on-web Expo Router app** with a
separate Fastify + Postgres backend. There is **no SEO code of any kind** and **no
anonymous public route surface** except the event/RSVP page. That is the central fact this
plan is built around: most "SEO" work is not adding meta tags, it is **opening a public,
server-renderable route surface and giving entities translations**, then deriving metadata
from data.

Proposed architecture, in one paragraph: keep the existing `src/i18n` i18next setup as the
source of truth for **UI** strings; add **per-entity translation tables** (canonical columns
stay as the default-language fast path) for user content; introduce a single typed
**`generateSeo(pageType, entity, locale, availableLocales)`** module that produces title,
description, Open Graph, Twitter, canonical, hreflang, robots and JSON-LD deterministically
from existing entity properties; render that metadata into the initial HTML via
`expo-router/head` (`<Head>`); discover public pages through a **typed route registry +
DB enumeration**; and expose a thin admin screen whose only job is a per-page `is_indexable`
toggle. No `seo_pages` table, no manual title/description editing, no AI, no token templates.

The one place we **recommend deviating from the brief** is rendering: because (a) the app
has ~12 internal dynamic routes and (b) sitemap/robots must be served from the site domain,
`web.output: "server"` is the lower-total-complexity target for entity pages. SSG is
feasible and is documented as the alternative; all SEO logic is written to be
rendering-agnostic so the switch is a config flag plus one metadata-API swap. This is called
out explicitly in §6 and §15.

---

## 2. Current repository findings

All paths are relative to the repo root.

### 2.1 Framework & build **[verified]**
- Expo `~57.0.6`, React `19.2.3`, React Native `0.86.0`, `react-native-web ~0.21.0`,
  New Architecture, React Compiler enabled (`app.json` → `experiments.reactCompiler: true`).
- Router: `expo-router ~57.0.6`, `main: "expo-router/entry"`, typed routes enabled.
- Styling: NativeWind 4 + Tailwind; `metro.config.js` wraps with `withNativeWind`,
  `babel.config.js` uses `babel-preset-expo` + `nativewind/babel`, `src/global.css`.
- **`app.json` has no `web.output` → defaults to `single` (SPA).** No `+html.tsx` exists.
- `eas.json` defines `development` / `preview` / `production` **native build profiles only**;
  **no web hosting/deploy config, no CI** (`.github/` absent). Backend has `backend/Dockerfile`.
- `dist/` is gitignored and there is no committed web export.

### 2.2 Route structure **[verified]** (`src/app/**`)
- Root: `src/app/_layout.tsx` wraps everything in `ThemeProvider → AuthProvider →
  LocationProvider`, then `<Slot />`. It imports `@/i18n`, `@/global.css`, and
  `expo-notifications` at module scope.
- `src/app/index.tsx` → `<Redirect href="/(app)" />`.
- **`(app)` group is auth-gated**: `src/app/(app)/_layout.tsx` redirects unauthenticated
  users to `/(auth)/sign-in` and renders the main `Stack`. All customer/owner/operator
  screens live under it (~40 route files).
- **Top-level, un-gated:** `src/app/attendance/_layout.tsx` + `src/app/attendance/[id].tsx`
  (public event/RSVP — guests allowed), plus internal `queues/[id]/operator*`,
  `verify/[queueId]/[code].tsx`.
- Dynamic public-intent routes: `(app)/user/queues/[id].tsx`,
  `(app)/user/queues/[id]/book.tsx`, `(app)/user/browse/[category].tsx`,
  `(app)/user/browse/org/[id].tsx`, `(app)/organizations/[id]/index.tsx`,
  `attendance/[id].tsx`.
- Internal dynamic routes that would need handling under static export:
  `organizations/[id]`, `operator/queues/[id]`, `owner/queues/[id]*`, `monitor/[id]*`,
  `queues/[id]/operator*`, `verify/[queueId]/[code]`, `payment/callback`.

### 2.3 Internationalization **[verified]**
- `src/i18n/index.ts`: i18next + `initReactI18next`, `resources = { en, es }`,
  `fallbackLng: 'en'`, language chosen **once** from `expo-localization`
  (`getLocales()[0].languageCode`) at init. **No language switcher, no persistence,
  no `[locale]` routing, no language detector.**
- Locale files: `src/i18n/locales/en.json` (30.9 KB), `es.json` (33.1 KB). **Keys are
  already grouped by feature** (`common`, `auth`, `role`, `home`, `org`, `queue`, `book`,
  `freedSlots`, `features`, `forecast`, `admin`, …) → §4.1 "restructure by feature" is
  **already satisfied**; no restructuring needed.
- `profiles.locale text` column **exists in the DB [verified]**, but:
  - `backend/src/routes/auth.ts` `getProfile()` does **not** select it, and
  - `src/contexts/auth.tsx` `toProfile()` hardcodes `locale: 'en'`.
  - Live data: `distinct_locales = 1`. So persistence is effectively unimplemented.

### 2.4 Domain model & translatable fields **[verified via live DB]**
Key tables (columns abbreviated): 
- `organizations`: `name`, `description`, `address` (text, translatable) + structured
  location (`country/country_code/city/state_region/postcode/latitude/longitude`),
  `category`, `contact_email/phone`, `website`, `logo_svg`, `status`
  (`draft|pending|confirmed|rejected`), `default_locale` **does not exist**.
- `queues`: `name`, `description` (translatable) + `mode` enum(`queue|booking|attendance`),
  `status` enum(`active|paused|closed`), `category`, `visibility`(`listed|unlisted`),
  `address`, structured location, `working_hours jsonb`, `slot_duration`, `is_paid`,
  `ticket_price`, `currency`, `timezone`, `calendar_horizon`, `cover_image_url`,
  `featured_until`, `organization_id` (nullable).
- `queue_assignments` (services): `name`, `description` (translatable) + `scope`,
  `organization_id`, `queue_id`, `parent_id`, `operator_count`.
- `categories` (per-queue): `name`, `description` (translatable).
- `attendance_occurrences`: `starts_at`, `ends_at`, `timezone`, `capacity`,
  `registration_open/close_at`, `status` (`active|closed|cancelled`) — **no translatable
  text** (its name/description come from the parent queue).
- `profiles`: `first_name`, `last_name`, `phone`, `avatar_url`, `locale`, `is_queue_owner`,
  `is_operator`, `is_admin`, `is_reviewer`.
- Enums: `queue_mode(queue,booking,attendance)`, `queue_status(active,paused,closed)`,
  `ticket_status(waiting,called,in_progress,completed,cancelled,no_show)`,
  `verification_method(none,qr,geolocation,otp)`, `invitation_status(pending,accepted,expired,revoked)`.
- Scale **[verified]**: 20 orgs (5 confirmed), 64 queues (59 listed+active), 2 occurrences,
  168 profiles. Small today; plan must not assume it stays small.

### 2.5 RLS / public access **[verified]** (`supabase/migrations/20260101000000_baseline.sql`)
- `organizations_select_public USING (true)` → **anon can read all orgs**.
- `queues_select_public_active USING (status='active' OR staff OR admin)` → **anon can read
  active queues**.
- `queue_assignments_select` **requires `auth.uid() IS NOT NULL`** → **anon cannot read
  services** (blocks a public queue/booking page).
- `attendance_occurrences` / `attendance_registrations`: RLS enabled, **no policies** →
  PostgREST denies; served only through backend (`backend/src/lib/attendance.ts`
  `getPublicOccurrence`, `listOccurrences`).
- `profiles`, `tickets`, `payment_intents`, `account_subscriptions`, `slot_*`: backend-only /
  owner-scoped. `profiles_select_own` is `TO authenticated`.
- Privileged flags (`is_admin`, `is_reviewer`) are protected by a BEFORE UPDATE trigger
  (per project notes) → `is_seo` would slot into that same trigger if ever added.

### 2.6 Backend & data loading **[verified]**
- Fastify 5, postgres.js, own `package.json` under `backend/`. Routes registered in
  `backend/src/app.ts`; auth in `backend/src/plugins/auth.ts` (`requireAuth`, `optionalAuth`
  decorators, JWKS/HS256 verify).
- Public reads today: `GET /api/attendance/occurrences` (feed),
  `GET /api/attendance/occurrences/:id` (single), `GET /api/attendance/queues/:queueId/occurrences/next`.
  Org/queue **reads** on the client go through PostgREST via `src/lib/supabase.ts`
  (`src/lib/api/browse.ts`, `src/lib/api/queues.ts`, `src/lib/api/organizations.ts`).
- `src/lib/api-client.ts` = `apiFetch` for backend calls; attaches `attndio.auth-token`.
- `src/lib/supabase.ts` injects the backend token into every supabase-js request via
  `global.fetch` and **throws at import if `EXPO_PUBLIC_SUPABASE_URL/ANON_KEY` are missing**;
  it calls `getToken()` (AsyncStorage) on every request → **not SSR-safe as-is**.

### 2.7 Images **[verified]**
- `src/lib/upload-image.ts`: pick (native) or file/drag-drop (web,
  `src/components/queue-cover-picker.web.tsx`), resize to **width 1600**, JPEG q0.8, upload
  to public bucket `queue-covers` at `{userId}/{timestamp}.jpg`; returns the public URL.
- `queues.cover_image_url` is the only bitmap cover. `organizations.logo_svg` is the only
  org image (vector). **No small/medium/OG variants, no server-side image processing, no
  cleanup of replaced images.**
- Supabase Storage image transformation availability is **[assumption]** — must be checked
  against the project's plan before relying on `/storage/v1/render/image/...`.

### 2.8 SEO today **[verified]**
- Grep for `expo-router/head`, `<Head`, `og:`, `twitter:`, `sitemap`, `robots`,
  `application/ld+json`, `generateStaticParams`, `generateMetadata`, `canonical`, `hreflang`
  across `src/**` → **zero matches**. Nothing exists.

### 2.9 Tooling / tests **[verified]**
- Client tests: `src/__tests__/*.test.ts(x)` (jest-expo, `maxWorkers:1`, ignores `e2e/`
  and `backend/`). E2E: `e2e/*.spec.ts` (Playwright, `playwright.config.ts`).
- Backend tests: `backend/tests/*.test.ts` (vitest, live/local DB).
- Hooks: `.githooks/pre-commit` (`npm run check`), `.githooks/pre-push` (`npm run test:all`).
- Scripts: `scripts/install-hooks.mjs`, `scripts/local-db-*.mjs`, `scripts/switch-env.mjs`.
- `src/types/database.ts` is generated but stale in places (e.g. `organizations` lacks
  translatable scope; `profiles.locale` present at line ~846).

---

## 3. Requirements & confirmed decisions

### Mandatory (from the brief)
1. App-wide i18n; one shared UI implementation; `src/i18n/locales` stays source of truth.
2. Multilingual **user-generated** content with per-entity default language.
3. Separate **UI language** vs **content/editing language**.
4. **Fully automatic SEO** — no editable titles/descriptions/OG/JSON-LD; no generic
   `seo_pages` table; no `{token}` template editor.
5. Deterministic JSON-LD from typed templates + real entity data; **no AI** for SEO.
6. Admin surface = **indexing control only** (`is_indexable`), auto-discovered page list
   incl. dynamic instances, paginated, server-enforced.
7. Public pages discoverable by crawlers **without auth**; metadata in **initial HTML**.
8. Localized web URLs (`/en/...`, `/hy/...`, `/ru/...`) with canonical + hreflang.
9. Image variants; OG image compatible with crawlers.
10. Sitemap + robots generated automatically; SSG considered, SSR migration path preserved.

### Optional / deferred
- AI translation (Phase 8, separate work) via a replaceable provider.
- Rich-result enhancements beyond Event/Organization/Breadcrumb.
- Knowledge panel / `sameAs` social profiles.

### Decisions we are adopting (and why they fit the codebase)
- **Translation tables + canonical default-language columns** (design (a) in §5), not a
  generic i18n JSON blob and not a `seo_pages` table.
- **`is_indexable` column on `organizations` and `queues`** (events inherit the queue flag),
  plus a **tiny `static_route_indexing` table** for static routes. This is the brief's
  "combination for static and dynamic routes" and avoids a large generic registry.
- **Reuse `is_admin`** for authorization now; design `canSeo() = is_admin || is_seo` so a
  dedicated SEO permission can be added later without a migration to call sites.

---

## 4. Architecture diagram

```
                 ┌─────────────────────────────────────────────────────────┐
   User content  │  organizations (+default_locale)                         │
   (translatable)│  queues (+default_locale)  queue_assignments  categories │
                 │        │                                                 │
                 │        ▼  translation rows (locale, name, description,   │
                 │           field_hashes jsonb)                            │
                 └────────┬─────────────────────────────────────────────────┘
                          │  read: coalesce(translation.col, parent.col)
                          ▼
   UI strings    ┌──────────────────────────┐    locale (URL | pref | device)
   (i18next) ───►│  resolveLocale()/i18n    │◄───────────────────────────────
                 └────────┬─────────────────┘
                          │
   ┌──────────────────────▼───────────────────────┐
   │  generateSeo(pageType, entity, locale,        │   ← single typed module
   │              availableLocales)                │      (rendering-agnostic)
   │   → { title, description, og{}, twitter{},    │
   │       canonical, alternates[], robots,        │
   │       jsonLd[] }                              │
   └───────┬───────────────────────┬───────────────┘
           │                       │
   ┌───────▼────────┐      ┌───────▼──────────────────────────┐
   │ <SeoHead>      │      │ sitemap.xml / robots.txt          │
   │ (expo-router   │      │ built from: public-route registry │
   │  /head) →      │      │ + DB enumeration + is_indexable   │
   │ initial HTML   │      └───────────────────────────────────┘
   └────────────────┘
           ▲
           │ data
   ┌───────┴──────────────────────────────────────────────────┐
   │ public route tree  app/(public)/[locale]/...  (anonymous) │
   │ catalog API        GET /api/seo/catalog (admin)           │
   │ indexing API       PATCH /api/admin/indexing (is_admin)   │
   └───────────────────────────────────────────────────────────┘
```

---

## 5. Database changes

All new tables follow existing conventions: `ENABLE ROW LEVEL SECURITY` + explicit policies
mirroring the parent entity; backend bypasses RLS with the service role; new migrations append
as later files (baseline stays at `20260101000000_baseline.sql`).

### 5.1 Translation storage (design a — canonical columns stay)

> **Superseded (2026-10):** for `organizations`/`queues` the canonical text columns were
> dropped; every locale (the source one included) is now a `*_translations` row and
> `default_locale` marks the source/fallback row. Reads use the `*_with_content` views.
> See AGENTS.md "Translations-only content model" and migration
> `20261027000000_translations_only_content.sql`. The text below is kept as history.

Do **not** move existing text out of `organizations`/`queues`/`queue_assignments`/`categories`.
Instead:
- Canonical text columns remain the **default-language** content (no UI/API rewrite for reads).
- Add `default_locale text NOT NULL DEFAULT 'en'` to `organizations`, `queues`
  (`queue_assignments`, `categories` inherit their queue's default language).
- Add translation tables for **non-default locales only**:

```sql
-- organizations: one row per (org, locale) translation of user-authored text
create table organization_translations (
  organization_id uuid not null references organizations(id) on delete cascade,
  locale text not null,
  name text,
  description text,
  address text,
  -- md5 of the source (default-locale) field values at last successful translation,
  -- used to detect which fields changed without a full translation lifecycle
  field_hashes jsonb not null default '{}',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, locale)
);

-- queues: name/description are the translatable pair (address is structured, not translated)
create table queue_translations (
  queue_id uuid not null references queues(id) on delete cascade,
  locale text not null,
  name text, description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (queue_id, locale)
);

-- services (queue_assignments)
create table queue_assignment_translations (
  assignment_id uuid not null references queue_assignments(id) on delete cascade,
  locale text not null, name text, description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (assignment_id, locale)
);

-- per-queue categories
create table category_translations (
  category_id uuid not null references categories(id) on delete cascade,
  locale text not null, name text, description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (category_id, locale)
);
```

- **Locale format**: BCP-47 language tags (`en`, `hy`, `ru`). Validate at the API boundary
  (same approach as `queues.timezone`), not in a CHECK.
- **Indexes**: PKs above; add `(locale)` if per-locale scans are ever needed (not required now).
- **RLS**: for each table, `SELECT` mirrors the parent's visibility (public for confirmed orgs
  / listed+active queues; staff for their queues). `INSERT/UPDATE/DELETE` require
  `is_queue_owner(parent) OR is_admin()` (and org-owner for org rows), expressed as an
  `EXISTS (select 1 from <parent> p where p.id = <fk> and …)`.
- **Retrieval**: reads use a view or a join with `coalesce(t.name, p.name)`. Efficient
  single-locale reads are `left join … and t.locale = $1`.
- **Migration of existing data**: backfill `default_locale='en'` on all rows; **no translation
  rows created** (canonical columns already hold English). Existing entities are valid with
  zero translation rows.
- **Rollback**: drop the four tables + two columns — canonical columns are untouched, so the
  app keeps working.

### 5.2 Indexing flags

```sql
-- one flag per dynamic entity; events inherit their queue's flag
alter table organizations add column is_indexable boolean not null default true;
alter table queues        add column is_indexable boolean not null default true;

-- static public routes only (few rows); route_id is the registry key, e.g. 'static:/browse'
create table static_route_indexing (
  route_id text primary key,
  is_indexable boolean not null default true,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
```

- **No** per-language flags (one flag per logical page, per the brief).
- RLS: `static_route_indexing` read = `true`; write = `is_admin()`. The entity columns are
  written through the backend admin route only (the existing privileged-field trigger
  pattern), not through PostgREST.
- **No** `seo_pages`, no duplicated title/description/JSON-LD columns.

### 5.3 Optional additions (only if §8.2 field-mapping gap analysis says so)
- `organizations.same_as text[]` (social/profile URLs) for `Organization.sameAs` — **optional**,
  doesn't justify a migration on its own; add only when the org editor can capture it.
- A rasterized org logo/OG image is an **image-pipeline** concern (§10), not a text column.

### 5.4 Types
Regenerate `src/types/database.ts` after migrations (the project already does this; note it is
currently stale for some tables).

---

## 6. Routing & rendering strategy (the SSG/SSR decision)

### 6.1 Verified framework constraints
- Expo Router `web.output` is **global**: `single | static | server`. **Routes cannot mix
  static and server rendering in one build [verified — Expo docs].**
- `static` requires `generateStaticParams` for every dynamic route; `server` renders dynamic
  routes on demand.
- `static` + `+api.ts` API routes is an SDK 58 capability; on **SDK 57 the API-routes path
  requires `server` output** [verified — Expo migration doc]. Verify with a spike.
- Metadata API differs: `<Head>` (static) vs `generateMetadata` (server).

### 6.2 Consequences for this repo
- Only one existing route is anonymous (`attendance/[id]`). **A public SEO page in this app
  today is redirected to sign-in.** Therefore Phase 2 must create an anonymous public route
  tree; SEO is impossible before that.
- Flipping `output: "static"` affects **all** routes, including ~12 internal dynamic routes
  (`organizations/[id]`, `owner/queues/[id]*`, `monitor/[id]*`, …). Each would need a
  `generateStaticParams` (possibly `[]`) or be excluded → build friction and deep-link 404s
  on the static host.
- Sitemap/robots must be served from the **site domain**. Under `static` they are **build
  artifacts** (`dist/robots.txt`, `dist/sitemap.xml`); under `server` they are `+api.ts`
  route handlers served live.

### 6.3 Recommended route shape (independent of rendering mode)

Keep internal routes untouched. Add a **public subtree** in a group with no auth gate:

```
src/app/
  (public)/
    [locale]/                 # en | hy | ru ; invalid → redirect to default locale
      index.tsx               # anonymous landing/discovery
      browse/[category].tsx
      org/[id].tsx
      queues/[id].tsx         # booking/service page (public read)
      events/[id].tsx         # attendance occurrence (reuse attendance/[id] UI)
  attendance/[id].tsx         # keep as-is (already anonymous) or alias into (public)
  (app)/ ...                  # unchanged, internal, no locale prefix
  (auth)/ ...
```

- Public screens are **thin wrappers that re-export/reuse the existing screen components**
  where possible (e.g. the event page), so we do not duplicate UI. Read-only public data is
  fetched through a **server-safe public client** (see §11), not the authenticated one.
- Locale-prefixed URLs satisfy §4.2/§8 without moving the ~40 internal routes.
- **Risk to spike**: verify Expo Router resolves `/attendance` (static segment) ahead of
  `/[locale]/...` and that `(public)/[locale]` does not swallow other top-level routes.

### 6.4 SSG vs SSR tradeoff (recommendation) — **superseded, see §0**

| Dimension | `static` (SSG) | `server` (SSR) |
|---|---|---|
| Dynamic entity pages | need `generateStaticParams` from DB at build | render on request, no enumeration |
| Internal dynamic routes | friction (stub params / 404 deep links) | none |
| Freshness of listings/events | stale until rebuild | always current |
| Sitemap/robots | build-time files | live `+api.ts` |
| Rebuild pipeline | required (CI + deploy hook + debounce) | not required |
| Metadata API | `<Head>` | `generateMetadata` |
| Hosting | any static host + SPA fallback for private/action routes (`docs/DEPLOYMENT.md`) | Node host / EAS Hosting |
| Build cost at scale | grows with catalog size | constant |

**Recommendation: target `web.output: "server"`** (deployed to EAS Hosting or a Node host) for
the public surface, because the repo has no CI/hosting yet and the entity catalog + sitemap
make SSG's rebuild pipeline the larger total complexity. **SSG remains valid** if the catalog
stays small and a rebuild pipeline is acceptable; the brief asked for SSG-first, so this is
presented as a decision to confirm (§15), not a silent override.

**Either way**, all SEO logic is written rendering-agnostic (`src/lib/seo/*` returns data, not
JSX) so the switch is: change `web.output`, swap `<SeoHead>` → `generateMetadata` per public
route, move sitemap/robots from build files to `+api.ts`.

### 6.5 Rebuild strategy (only if SSG chosen)
- CI (to be created — none exists) runs `expo export` on merge to the release branch.
- Admin "regenerate" button calls a backend endpoint that pings a **host deploy hook**, with
  **debounce/batching** (e.g. coalesce to at most one build per N minutes) and **no synchronous
  rebuild per field edit**.
- Sitemap and page HTML are produced in the **same build** so they cannot drift.

---

## 7. Internationalization architecture

### 7.1 UI language (i18next) **[existing infra reused]**
- Keep `src/i18n/locales/*.json` and `src/i18n/index.ts`. Keys already feature-grouped.
- Add a **language switcher** writing to a persisted preference and calling `i18n.changeLanguage`.
- **Persistence**: use the existing `profiles.locale` for signed-in users (wire it through
  `backend/src/routes/auth.ts#getProfile` and `src/contexts/auth.tsx#toProfile`, replacing the
  hardcoded `'en'`) and AsyncStorage for anonymous/device preference. Store one key, e.g.
  `attndio.uiLocale`.
- **Resolution order** (deterministic, documented):
  1. explicit `?`/URL locale (public web pages) — wins that page;
  2. persisted preference (profile.locale / AsyncStorage);
  3. device/browser language via `expo-localization`;
  4. `en` fallback (unsupported → `en`, never crash).
- **New file**: `src/lib/i18n/locale.test.ts`-adjacent resolver,
  `src/lib/i18n/resolve-locale.ts` exporting `resolveLocale(...)`, `isSupportedLocale(...)`,
  `SUPPORTED_LOCALES`, and the i18next `languageDetector` config. One comment line: shared
  order for web URL / preference / device.

### 7.2 Content language (entity editing)
- Add a second, **independent** language selector in entity editors
  (`src/components/org-form.tsx`, queue create `src/app/(app)/queues/create.tsx`, queue manage
  `src/app/(app)/owner/queues/[id]/manage.tsx`). It selects which translation of the entity is
  being viewed/edited **without touching the UI language**.
- When the selected content language == the entity's `default_locale`, edits write the
  canonical columns. Otherwise they upsert a `*_translations` row.
- A small `default_locale` chooser for the entity's source language (per §5.1).

### 7.3 Language on web URLs
- Public URLs are `/{locale}/...` where `{locale} ∈ SUPPORTED_LOCALES`.
- `/` redirects to the resolved locale (preference → device → `en`).
- Changing language preserves the current entity/route when a translation exists; otherwise
  falls back to the entity's default-locale URL (and does **not** advertise a missing hreflang).
- `x-default` handled per §12.4.

---

## 8. Automatic SEO generation

### 8.1 Page-type classification (typed, derived not stored)
- **New**: `src/lib/seo/page-types.ts` — union `'organization' | 'queue' | 'event' | 'category' | 'static'`.
- Derived from route + entity, not from a DB column:
  - `org/[id]` → `organization`
  - `queues/[id]` → `queue` (non-attendance modes)
  - `events/[id]` → `event` (attendance occurrence)
  - `browse/[category]` → `category`
  - registered static routes → `static`
- Each page type declares its metadata rule and JSON-LD template (§8.4). New public route
  types must be added to the registry (§11.4) — that is the integration contract.

### 8.2 Metadata fields (all derived)
| Field | Source |
|---|---|
| document title | `formatTitle(pageType, entity, locale)` — entity name + deterministic suffix (e.g. `"{name} · {city} · attnd.io"`) |
| meta description | translated `description`; fallback: deterministic template from category/city/mode |
| og:title / og:description | same as title/description |
| og:image | image variant (§10): entity cover → org logo raster → generated brand card |
| og:url | canonical site URL + localized path (`EXPO_PUBLIC_SITE_URL`, new env) |
| og:type | `website` (organization/queue/category/static), `article`/`event` not standard → use `website` for events too (OG has no event type) |
| twitter:card | `summary_large_image` (with `og:image`) else `summary` |
| canonical | self URL for the current locale |
| hreflang alternates | one `<link rel="alternate" hreflang>` per **existing** translation + `x-default` |
| html lang | current locale |
| robots | `index,follow` if `is_indexable` else `noindex,follow` |
| JSON-LD | §8.4 |

- **No DB duplication** of any of these.
- All values **escaped/serialized safely** (React escapes text; JSON-LD serialized with
  `<script type="application/ld+json">` and `\u003c` escaping for `<`).
- Missing translation → default-locale content is served, canonical points to the URL for the
  requested locale **only if it is a real localized page**; otherwise canonical → default-locale
  URL (avoids duplicate content).

### 8.3 Shared generator
- **New**: `src/lib/seo/types.ts`, `src/lib/seo/generator.ts`
  ```ts
  // Rendering-agnostic: returns plain data, has no React and no data fetching,
  // so the same function drives SSG <Head>, SSR generateMetadata, and tests.
  export function generateSeo(input: {
    pageType: PageType;
    entity: SeoEntity;            // discriminated union per page type
    locale: string;
    availableLocales: string[];   // locales that actually exist for this entity
    siteUrl: string;
  }): SeoMeta; // { title, description, og, twitter, canonical, alternates, robots, jsonLd }
  ```
- **New**: `src/lib/seo/head.tsx` — `<SeoHead meta={SeoMeta} />` using `expo-router/head`.
  Thin, no logic.
- Later SSR adapter: `generateMetadata` calls the same `generateSeo`.

### 8.4 JSON-LD templates (typed, real data only)
- `organization` → **`Organization`** with `name`, `description`, `url`, `image`(if raster
  variant exists), `address`(`PostalAddress` from structured location), `geo`
  (`GeoCoordinates`), `telephone`, `email`. **Do not** emit `LocalBusiness` automatically
  (not every org is a business); optionally map a whitelist of `category` values to a
  `LocalBusiness` subtype in a later enhancement.
- `queue` (booking/service) → **`Service`** with `name`, `description`, `provider`
  (`Organization` ref), `areaServed`/`address`. Not an `Event`.
- `event` (attendance occurrence) → **`Event`** with `name` (queue name), `startDate`,
  `endDate`, `location` (`Place` + `PostalAddress`, or `VirtualLocation` if we add online
  events later), `organizer`, `image`, `eventAttendanceMode: offline`,
  `offers` **only if `is_paid`** (`Offer` with `price`, `priceCurrency`, `availability`).
- `category` → optional **`CollectionPage`/`ItemList`** (low value; include only if cheap).
- All public pages → **`BreadcrumbList`**.
- **No invented values.** If a required property is absent (e.g. no coordinates), omit it.
- Files: `src/lib/seo/jsonld/organization.ts`, `event.ts`, `service.ts`, `breadcrumb.ts`,
  each exporting a pure builder.

### 8.5 Rendering requirement
- Metadata must be in the **initial HTML**. SSG: `<Head>` is rendered at export. SSR:
  `generateMetadata` at request. **A client-side fetch after hydration is not acceptable** and
  is explicitly avoided.

---

## 9. Route discovery & indexing controls

### 9.1 Public route registry (static routes)
- **New**: `src/lib/seo/public-routes.ts` — a typed array, single source of truth:
  ```ts
  // Declares every PUBLIC static route once. Route files read from here so the
  // admin list, sitemap and <SeoHead> never drift from the actual routes.
  export const PUBLIC_STATIC_ROUTES = [
    { id: 'static:/',              path: '/',                 pageType: 'static' },
    { id: 'static:/browse',        path: '/browse',           pageType: 'category' },
    // ...one entry per public static route
  ] as const;
  ```
- Route files import their entry (or assert coverage in a test) so a new public page
  registers itself. A test asserts every `(public)` static route file has a registry entry.

### 9.2 Dynamic enumeration
- **New**: `src/lib/seo/catalog.ts` — enumerates concrete pages from the DB:
  - organizations: `status='confirmed'`
  - queues: `status='active' AND visibility='listed' AND organization_id IS NOT NULL`
  - events: `attendance_occurrences.status='active' AND ends_at > now()`
  - Returns `{ pageType, id, path(no locale), name, isIndexable, updatedAt }`.
- Backend **`GET /api/seo/catalog`** (admin, `is_admin`) wraps the same queries **paginated**
  (`limit`/`offset`/`q`/`pageType`/`indexable` filters), returning `total`. The admin UI must
  not load all entities at once.
- `generateStaticParams` (SSG only) and the sitemap generator both consume `catalog.ts` in
  Node at build time.

### 9.3 Public vs internal classification
- Public = the `(public)/[locale]` tree + `attendance/[id]` + registry entries only.
- Internal (never in admin list or sitemap; `noindex` emitted): `(app)/*`, `(auth)/*`,
  `payment/callback`, `verify/*`, `queues/[id]/operator*`, `monitor/*`, admin screens.
- Enforced by construction (registry + `(public)` group), **not** by guessing from filenames.

### 9.4 New public route contract (developer steps)
1. Add the route file under `src/app/(public)/[locale]/...`.
2. Add one entry to `PUBLIC_STATIC_ROUTES` **or** add the entity to `catalog.ts` if dynamic.
3. Call `<SeoHead meta={generateSeo(...)} />` (or export `generateMetadata` under SSR).
4. That's it — the admin list, sitemap, canonical/hreflang and `noindex` all follow.

### 9.5 Indexing admin UI
- Route `src/app/(app)/admin/seo.tsx` (mirrors `src/app/(app)/admin/orgs.tsx`), entered from
  `src/components/header-right.tsx` when `profile.is_admin`.
- Shows: name/title, page type, representative URL, index toggle; search, filter by type and
  by indexable state; pagination (server-driven).
- Writes go to backend `PATCH /api/admin/indexing` (body `{ pageType, id, isIndexable }`),
  which checks `is_admin` **server-side** and updates the entity column / `static_route_indexing`.
- `noindex` is reflected on the next render (SSG → next build; SSR → immediately).

---

## 10. Image processing strategy

- **New**: a small, fixed variant set, no more:
  - `thumb` 320×320 (lists/avatars),
  - `card` 640×360 (in-app cards) — **reuse for multiple contexts**,
  - `og` 1200×630 (Open Graph/Twitter).
- **Preferred path**: Supabase Storage image transformations
  (`/storage/v1/render/image/public/...?width=&height=&resize=cover&format=webp`) if the
  project plan supports them **[assumption — verify]**. Zero new processing code, cached by CDN.
- **Fallback**: generate `og` at upload via `expo-image-manipulator` (already a dependency)
  and upload a second object; keep `thumb`/`card` as transform URLs.
- **OG format**: **JPEG or PNG at a stable absolute URL** (no WebP-only; some crawlers are
  conservative), 1200×630, `<img>`-compatible content type. `cover_image_url` is already an
  absolute Storage URL — good.
- **Org pages** have only `logo_svg`; SVG is unreliable as `og:image`. Fallback chain:
  queue cover (if the org page is a queue page) → rasterized logo → a **generated brand card**
  (deterministic; can be a pre-rendered static asset, not a service).
- **Lifecycle**: on cover replace/delete, remove obsolete variant objects (backend hook or
  storage policy); variants are derived, so they are safe to regenerate. Processing must not
  block page render — do it on upload or on demand with cache.
- **New file**: `src/lib/images/variants.ts` — one function mapping a base storage URL to each
  variant URL, used by both the UI and `generateSeo`.

---

## 11. API & data loading

- **One server-safe public data layer**: `src/lib/public-api.ts` (or extend
  `src/lib/api/browse.ts` with `createPublicClient()`), using a supabase-js client **without**
  the token-injecting fetch wrapper and **without** `getToken()` — so it works in Node during
  SSG and in the browser for public pages.
  - Reason: `src/lib/supabase.ts` throws without env and calls `getToken()` (AsyncStorage) on
    every request → unusable during static export.
- Public pages fetch **all** their data through this layer; the **same fetched object** feeds
  visible content, `generateSeo`, and `availableLocales` (no duplicate requests).
- **Backend public endpoints** (authoritative, RLS-consistent) — add where RLS blocks anon:
  - `GET /api/public/orgs/:id` (org + its public queues + services)
  - `GET /api/public/queues/:id` (queue + services) — needed because
    `queue_assignments_select` requires auth **[verified]**.
  - Events already exist: `GET /api/attendance/occurrences/:id`.
  - These endpoints whitelist fields (like `getPublicOccurrence` does) and never require auth.
- **Caching/invalidation**: public reads are cacheable (`Cache-Control: public, s-maxage=…`);
  entity mutations bump an `updated_at` that the catalog/sitemap use. Under SSR, invalidate via
  short TTL; under SSG, the rebuild covers it.
- SEO generation must **not** depend on authenticated browser state. Confirmed by design:
  `generateSeo` is pure and the public data layer is anonymous.

---

## 12. Sitemap, robots.txt, canonical, hreflang

### 12.1 Sitemap
- Generate from the **route registry + catalog**, filtered to `is_indexable`, with one URL per
  existing localization (`/{locale}/...`).
- Under SSR: `src/app/sitemap.xml+api.ts` (or `+api.ts` route) streams XML.
- Under SSG: `scripts/generate-sitemap.mjs` writes `dist/sitemap.xml` during export.
- Scale: ≤50k URLs and ≤50 MB per file, ≤1000 files per index. At 64 queues this is trivial;
  implement a **sitemap index** generator now (cheap) so it scales, and paginate by entity type.
- Never download all entities into a browser; generation is a Node task.

### 12.2 robots.txt
- Allow public routes; **`Disallow`** only genuine internal crawler paths
  (`/(app)`, `/(auth)`, `/verify`, `/payment`, `/operator`, `/monitor`, `/admin`).
- Reference the sitemap: `Sitemap: {siteUrl}/sitemap.xml`.
- **Noindex is the primary mechanism** for excluding a public page from results; `robots.txt`
  must not `Disallow` pages we want crawled-but-not-indexed (per the brief).

### 12.3 Canonical
- Canonical = the self URL for the current locale **when that locale page exists and is
  indexable**.
- Never canonicalize all locales to English.
- If the requested locale has no translation, canonical → default-locale URL and no hreflang
  for that locale.

### 12.4 Hreflang
- One `<link rel="alternate" hreflang="{locale}">` per **existing** localization, plus
  `x-default` pointing at the default-locale URL.
- Consistent and reciprocal; **never advertise a variant that doesn't exist**.

---

## 13. Implementation phases

Each phase is independently reviewable. "Complexity" is rough (S/M/L).
Dependencies noted; parallelizable work flagged.

### Phase 1 — Investigation & contracts **(done — this document)**
- Objective: lock page types, route shape, DB design, rendering decision.
- Files: this doc; spikes for `(public)/[locale]` routing and `output` mode.
- Deliverable: approved plan + open questions answered.
- Complexity: S.

### Phase 2 — i18n foundation **(done)**
- Objective: UI language switcher, persistence, locale resolution, localized public URLs.
- Files: `src/lib/i18n/resolve-locale.ts` (new), `src/i18n/index.ts`,
  `backend/src/routes/auth.ts` (return `locale`), `src/contexts/auth.tsx` (use it),
  `src/components/header-right.tsx` (switcher entry), `src/app/(public)/[locale]/**` (new tree),
  `src/app/_layout.tsx` (SSR-safe imports).
- DB/API: none required (uses existing `profiles.locale`); optional backend
  `PATCH /api/account/locale`.
- Dependencies: Phase 1 routing spike.
- Breaking: root `_layout.tsx` must become SSR/Node-safe (guard `expo-localization`,
  AsyncStorage, `window`, `expo-notifications`).
- Tests: locale resolution unit tests; switcher persists; `/hy/...` renders Armenian UI;
  unsupported locale → `en`.
- DoD: an anonymous `/{locale}/` page renders with the correct UI language and persists.
- Complexity: M.

### Phase 3 — Multilingual entity data **(done)**
- Objective: translation tables + default_locale + content-language editor.
- Files: new migrations (§5.1), `src/lib/api/translations.ts`,
  `src/components/org-form.tsx`, `src/app/(app)/queues/create.tsx`,
  `src/app/(app)/owner/queues/[id]/manage.tsx`, `src/lib/public-api.ts` (coalesce reads).
- DB/API: `*_translations` tables, `default_locale`; backend read/write endpoints for
  translations with ownership checks.
- Dependencies: Phase 2 (content-language selector UI).
- Breaking: none (canonical columns unchanged).
- Tests: write a translation, read it back by locale; missing translation falls back;
  RLS denies cross-owner writes; existing rows still read.
- DoD: an owner can add/remove an Armenian name/description for a queue independently of UI.
- Complexity: L.

### Phase 4 — Automatic SEO infrastructure **(done)**
- Objective: page types, generator, `<SeoHead>`, canonical/hreflang, JSON-LD, initial HTML.
- Files: `src/lib/seo/*` (new), public route wrappers call `<SeoHead>`,
  `src/lib/seo/jsonld/*`, `EXPO_PUBLIC_SITE_URL` wiring (`app.config.js`, `.env.example`).
- DB/API: none (derives from existing data); backend public endpoints from §11.
- Dependencies: Phase 2 (locale) + Phase 3 (translations for description/hreflang).
- Tests: generator unit tests per page type; raw-HTML test asserts `<title>`, og, canonical,
  hreflang, JSON-LD present without JS.
- DoD: `curl`-ing a public page returns full, correct metadata in the HTML.
- Complexity: L.

### Phase 5 — Indexing administration **(done)**
- Objective: `is_indexable`, auto catalog, admin toggle, server enforcement, noindex output.
- Files: migration (§5.2); `backend/src/routes/seo-admin.ts`
  (`GET /api/seo/catalog`, `PATCH /api/admin/indexing`); `src/lib/api/seo-admin.ts`;
  `src/app/(app)/admin/seo.tsx`; `src/lib/seo/public-routes.ts` + `catalog.ts`.
- Dependencies: Phase 4 (noindex rendering) + `catalog.ts`.
- Tests: toggle → `noindex` in HTML and exclusion from sitemap; non-admin gets 403;
  pagination/search/filter; private routes absent from catalog.
- DoD: admin can index/deindex any public page (incl. dynamic instances), enforced server-side.
- Complexity: M.

### Phase 6 — Sitemap & rendering pipeline **(done — shipped as SSG, not SSR)**
- Objective: sitemap/robots generation, chosen rendering mode, rebuild/invalidation, deploy.
- Files: `scripts/generate-sitemap.mjs` (SSG) **or** `src/app/sitemap.xml+api.ts` +
  `robots.txt+api.ts` (SSR); hosting/CI config; `app.json` `web.output`.
- Dependencies: Phase 5.
- Tests: sitemap excludes `noindex`; includes all locales; robots references sitemap;
  build/rebuild works; deep links resolve.
- DoD: crawler can fetch `sitemap.xml` + `robots.txt` on the site domain; pages render.
- Complexity: M–L (M under SSR, L under SSG with the rebuild pipeline).

### Phase 7 — Image optimization **(partial — OG only)**
- Objective: `thumb`/`card`/`og` variants, OG selection, cleanup.
- Files: `src/lib/images/variants.ts`, `src/lib/upload-image.ts`,
  `src/components/queue-cover-picker*.tsx`, `generateSeo` image fallback chain.
- Dependencies: Phase 4.
- Tests: variant URLs valid; og:image is absolute and crawler-compatible; replaced image
  cleanup.
- DoD: public pages reference a 1200×630 OG image that loads without auth.
- Complexity: M.

### Phase 8 — Translation automation **(UI locale files done; entity content open)**
- Objective: AI translation via a replaceable backend provider.
- Files: backend `src/lib/translate/*` + `src/routes/translations.ts`; editor actions in
  `org-form.tsx` / manage screens ("translate all", "translate changed", "regenerate this
  language" with overwrite warning).
- Dependencies: Phase 3 (data model already supports `field_hashes`).
- Complexity: L.
- **Not** part of this plan's initial delivery.

---

## 14. Testing & acceptance criteria

- **UI language**: switcher changes UI; persists across reload/session; profile.locale
  round-trips; unsupported → `en`.
- **Localized routing**: `/en|hy|ru/org/:id` each render; changing language preserves the
  entity when a translation exists.
- **Content editing**: default-language edits write canonical columns; other-language edits
  upsert translation rows; RLS blocks non-owner writes.
- **Missing translation**: falls back to default content; hreflang omits the missing locale.
- **SEO output (raw HTML)**: a test fetches built/served HTML **without executing JS** and
  asserts `<title>`, `meta[name=description]`, `og:*`, `twitter:*`, `link[rel=canonical]`,
  `link[rel=alternate][hreflang]`, `html[lang]`, and `script[type="application/ld+json"]`.
- **JSON-LD**: parse and assert required properties per type; assert no invented values;
  escaping test (`</script>` in a description).
- **Canonical/hreflang**: correct per locale; `x-default` present; no phantom variants.
- **Sitemap**: excludes `is_indexable=false`; includes all existing locales; valid XML;
  index file when large.
- **Indexing flag**: toggle → `noindex` in HTML + sitemap removal; page still opens.
- **Private-route exclusion**: `/(app)`, `/(auth)`, verify, payment, admin never in catalog
  or sitemap.
- **Authorization/RLS**: non-admin `PATCH` → 403; anon cannot write translations.
- **Large catalog**: catalog pagination works; generator/sitemap handle N entities (Node task).
- **Migration**: pre-existing single-language entities render unchanged after migrations.
- **Build/rebuild** (if SSG): export succeeds; sitemap matches page HTML set.
- **SSG↔SSR boundary**: `generateSeo` output identical under both; only the head adapter and
  sitemap delivery differ.
- **Images**: variants generate; cleanup of replaced images; og:image accessible anonymously.
- Automate the raw-HTML checks in `e2e/` (Playwright fetches the raw response) and the pure
  logic in `src/__tests__/`.

---

## 15. Risks & edge cases

1. **No anonymous public surface** — the biggest blocker; everything SEO waits on Phase 2's
   public tree + the SSR-safe root layout.
2. **Root layout SSR-unsafety** — `src/app/_layout.tsx` imports `expo-notifications`,
   `expo-localization`, `AuthProvider` (AsyncStorage), and `src/lib/supabase.ts` (throws
   without env, calls `getToken`) at module load. Must be guarded before any Node render.
3. **RLS blocks anon services** — `queue_assignments_select` requires `auth.uid()`; public
   queue pages need a backend endpoint or a new anon policy.
4. **`output` is global** — cannot mix SSG/SSR per route [verified]; the internal dynamic
   routes create real friction under `static`.
5. **SDK 57 static + API routes** — verify with a spike before committing (SDK 58 changed this).
6. **Duplicate-content across locales** — canonical/hreflang and fallback rules must be exact.
7. **`logo_svg` as OG image** — SVG is unreliable; need a raster fallback/chained default.
8. **Site URL config missing** — canonical/og:url/sitemap need a new `EXPO_PUBLIC_SITE_URL`.
9. **Translation concurrency** — per-locale rows are independent; last-write-wins per field;
   low risk, but "translate changed fields" must compare against `field_hashes` to avoid
   clobbering manual edits.
10. **Changing an entity's `default_locale`** — must not delete existing rows; canonical text
    becomes the new default and old default becomes a translation (or is discarded) — decide
    explicitly (§16).
11. **`reactCompiler` + static rendering** — validate compatibility in the spike.
12. **`src/types/database.ts` staleness** — regenerate; add translation tables/columns.
13. **Sitemap growth** — implement index files early.
14. **Offline/echo behaviour** — public pages must not depend on the realtime WS.

---

## 16. Open questions (need a product/architecture decision)

1. **Rendering target**: commit to `server` (recommended) or stay `static` + rebuild pipeline?
   This changes Phase 6 substantially.
2. **Site domain & hosting**: what is the production web host/domain? (Needed for canonical,
   og:url, sitemap, and the deploy hook.)
3. **Supported locales**: confirm the initial set (`en`, `hy`, `ru`?) and the `x-default`.
4. **SEO role**: reuse `is_admin` (recommended, per brief) or add a dedicated `is_seo`
   permission now (earlier product ask)? Design already supports `canSeo = is_admin || is_seo`.
5. **Event indexing granularity**: one flag per queue (events inherit) vs per occurrence?
6. **Changing `default_locale`** semantics: convert old default to a translation, or drop it?
7. **Supabase Storage image transforms** availability on the current plan (decides §10 path).
8. **Admin screens on mobile**: keep `admin/seo` in-app (consistent, small) or move all
   admin/reviewer/SEO screens to a web-only surface later? (Affects bundle size only.)

---

## 17. Out of scope (deferred)

- AI translation and any translation lifecycle statuses (outdated/reviewed/approved).
- AI-generated SEO of any kind.
- Rich-result features beyond Event/Organization/Breadcrumb; knowledge panels.
- A database editor for static UI strings (locale JSON files stay authoritative).
- A generic `seo_pages` table, manual title/description editors, `{token}` templates.
- Multi-currency/price localization beyond existing fields.
- Moving all admin screens off mobile (tracked as open question, not implemented here).
- Dynamic per-entity OG image generation service (static variant is enough for now).

---

## 18. Recommended implementation order & parallelism

```
Phase 1 (contracts) ──► Phase 2 (i18n + public tree) ──► Phase 3 (entity translations)
                                                              │
                                                              ▼
                                            Phase 4 (SEO generation + <SeoHead>)
                                                              │
                              ┌───────────────────────────────┼───────────────────────────┐
                              ▼                               ▼                           ▼
                    Phase 5 (indexing admin)        Phase 7 (images)          (parallel, independent)
                              │
                              ▼
                    Phase 6 (sitemap/robots/rendering + deploy)
```

- **Independent/parallel after Phase 2**: Phase 7 (images) can proceed alongside Phases 3–5.
- **Hard dependencies**: 4→3→2; 5→4; 6→5.
- **Do first as spikes (before Phase 2)**: (a) `(public)/[locale]` routing precedence,
  (b) chosen `web.output` with the real internal dynamic-route set, (c) SSR-safe root layout.

---

## 19. Implementation notes / conventions

- **Comments**: every new module gets a one-line header comment stating its single
  responsibility (matching the existing codebase style, e.g. `src/lib/upload-image.ts`),
  and non-obvious invariants (locale resolution order, `coalesce` fallback, noindex vs
  robots) get a one-line inline comment. No narration comments.
- **No comments required** on trivial data/type files.
- Follow existing patterns: backend route registration in `backend/src/app.ts`, RLS-on with
  no policies for backend-only tables, `EXISTS(parent …)` policies for entity-scoped tables,
  kebab-case components, `@/` path alias, `SafeAreaView edges={[...]}` on headed screens.
