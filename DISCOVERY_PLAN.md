# Home Discovery, Events & Covers — Implementation Plan

Status: implemented (2026-10-09) — see `TASKS.md` §L and the AGENTS.md session notes.
Plan deviations during implementation:
1. `src/types/database.ts` was hand-edited for the two new columns instead of a full
   regeneration (matching the `calendar_horizon` precedent, avoids churn).
2. The My-tab Upcoming/Past partition is computed when registrations load (React Compiler
   purity rules forbid `Date.now()` in render).
3. Cover upload goes through the Storage REST API with the backend token instead of
   `supabase.storage` (see 4). The same root cause required a transport fix: supabase-js auth
   session seeding was broken (GoTrue 500s `/auth/v1/user` for backend JWTs → `setSession`
   discards the session → PostgREST writes ran as anon). `src/lib/supabase.ts` now injects the
   token via `global.fetch`; `seedSupabaseSession` was removed.
4. Minor UI deviations: the My tab keeps the existing Active/Archive labels (no
   `home.upcoming`/`home.past` rename); the services section shows a one-line empty state
   instead of hiding; the event page shows capacity only (no "N going" line — the public
   occurrence payload has no going count; the card carries it).
Last updated: 2026-10-09
Related: `USE_CASES.md` (who we sell to), `ATTENDANCE_MODE_PLAN.md` (attendance MVP), `TASKS.md` §L

## Decisions locked in (from product discussion)

| # | Decision |
| --- | --- |
| 1 | Categories: one unified list, stored values stable, merge/relabel + 4 new values (see §2) |
| 2 | Home Browse = two sections: **Happening soon** (events, date segments) + **Book nearby** (services) |
| 3 | Cover **image upload now** (Supabase Storage + picker + client resize) |
| 4 | **My tab merges** tickets + attendance registrations (Upcoming / Past) |
| 5 | Featured/paid placement: **prepared in DB + feed ordering + comments only, zero UI trace** |
| 6 | Event cards: thumbnail-left list rows (phone + web). Event page: full-bleed cover with text **below** (padded block), no text-over-image at launch |
| 7 | Registering/opening an event lands on a redesigned, presentable event cover page (`/attendance/[id]`) |

Card rationale (option 6): text-on-image (user suggestion) saves vertical space but needs
a scrim, is fragile with arbitrary user photos (bright images kill contrast), and breaks
down at small sizes. A 104px thumbnail-left row is compact, readable, identical on phone
and web, and scannable in long lists. The "premium" look belongs on the event **detail**
page, where a full-bleed cover + padded title block is safe and doesn't depend on overlay
legibility. Text-over-cover remains a later polish option for the hero only.

## 0. Invariants (must not break)

- Keep every existing route/URL: `/attendance/[id]` (public share target), `/user/browse/[category]`,
  `/user/browse/org/[id]`, `/user/queues/[id]`.
- Category **stored values** never change (`healthcare` … `other`); only labels + additive values.
- Mode branching via `getQueueModeConfig` flags (`src/lib/queue-modes.ts`), never `mode === 'attendance'`
  literals in screens.
- Screens under a native header use `<SafeAreaView edges={['left','right','bottom']}>`.
- No visible trace of featured/promoted anywhere in UI.
- `npm run test:all` green before any push; hooks are installed.

---

## 1. Database & storage

### 1.1 Migration `supabase/migrations/20261009000000_queue_cover_featured.sql`

```sql
alter table queues
  add column if not exists cover_image_url text,
  add column if not exists featured_until timestamptz;

comment on column queues.cover_image_url is
  'Public URL of the queue/event cover image (storage bucket queue-covers).';
comment on column queues.featured_until is
  'Reserved for future paid/premium featured placement in discovery feeds. NULL = not
   featured. NOTHING writes this yet; events feed orders by it so activation needs no
   schema change (see DISCOVERY_PLAN.md §10, TASKS.md §L).';
```

### 1.2 Migration `supabase/migrations/20261009000100_queue_covers_bucket.sql`

Public-read bucket, owner-scoped writes (`<auth.uid()>/...` path convention):

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('queue-covers', 'queue-covers', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create policy "queue covers public read"
  on storage.objects for select using (bucket_id = 'queue-covers');

create policy "queue covers insert own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "queue covers update own folder"
  on storage.objects for update to authenticated
  using (bucket_id = 'queue-covers'
         and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "queue covers delete own folder"
  on storage.objects for delete to authenticated
  using (bucket_id = 'queue-covers'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
```

Apply both live via the supabase MCP (`apply_migration`), then `generate_typescript_types`
and update `src/types/database.ts`. **Check the regenerated file for hand-added fields
(`calendar_horizon` was added by hand in a previous session) and restore anything the
generator drops.** Run `supabase_get_advisors` (security) after DDL.

Note: the backend JWT is HS256 signed with `SUPABASE_JWT_SECRET`, and the client seeds the
supabase-js session with it (`supabase.auth.setSession`), so `storage.objects` policies
see the right `auth.uid()`. Verify the first upload end-to-end on web and native.

---

## 2. Categories (client constants + labels only)

`src/lib/constants/categories.ts` — keep `value`s, update `labelKey`s as below, **add** 4 entries:

| value | new label (en) | es |
| --- | --- | --- |
| healthcare | Health & Wellness | Salud y bienestar |
| government | Government & Public Services | Gobierno y servicios públicos |
| finance | Finance & Insurance | Finanzas y seguros |
| education | Education & Classes | Educación y clases |
| retail | Shopping & Retail | Compras y comercio |
| food | Food & Drink | Comida y bebida |
| entertainment | Music, Arts & Nightlife | Música, arte y vida nocturna |
| transport | Transport | Transporte |
| customer_service | Customer Service & Repairs | Atención al cliente y reparaciones |
| other | Other | Otros |
| **sports** (new) | Sports & Outdoors | Deportes y aire libre |
| **hobbies** (new) | Hobbies & Games | Pasatiempos y juegos |
| **business** (new) | Business & Networking | Negocios y networking |
| **community** (new) | Community & Seasonal | Comunidad y temporada |

- Labels live in `queue.category.*` in `src/i18n/locales/en.json` / `es.json`.
- No DB migration: existing rows keep their value; new values are additive; `getCategory()`
  already tolerates unknown values (falls back to raw value in the category screen title).
- Wizard (`queues/create.tsx`) and manage (`owner/queues/[id]/manage.tsx`) pick up the new
  entries automatically. Same list for both modes — no mode-specific lists.
- Suggested chip colors/icons for the 4 new values: sports `#0EA5E9` `trophy`,
  hobbies `#8B5CF6` `gamepad`, business `#0F766E` `briefcase`, community `#F59E0B` `users`
  (icons currently only used as metadata; dots render in UI).

---

## 3. Cover upload (client)

### 3.1 Dependencies & native config

- `npx expo install expo-image-picker expo-image-manipulator expo-file-system`
  (both picker and manipulator are included in Expo Go; a dev-client rebuild is needed for
  the native build to pick up the plugin).
- `app.json` plugins: add
  `["expo-image-picker", { "photosPermission": "Allow attnd.io to choose a cover image for your queue or event." }]`.
  Camera is not used for covers — do not add camera permission strings.

### 3.2 Helper `src/lib/upload-image.ts`

`pickAndUploadCover(userId: string): Promise<string | null>` — returns public URL or null
(picker cancelled); throws `Error` on upload failure.

1. `ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1 })`.
   Must be invoked directly from a press handler (mobile web blocks otherwise).
2. Resize/compress: `ImageManipulator.manipulate(asset.uri).resize({ width: 1600 }).renderAsync()`
   then `imageRef.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })`.
3. Read bytes:
   - web: `const blob = await (await fetch(uri)).blob()` (upload accepts Blob);
   - native: `await new File(uri).bytes()` from `expo-file-system` (new File API), pass
     `bytes.buffer` as ArrayBuffer if the typings demand it.
4. `supabase.storage.from('queue-covers').upload(`${userId}/${Date.now()}.jpg`, data, { contentType: 'image/jpeg' })`.
5. `supabase.storage.from('queue-covers').getPublicUrl(path)` → return `publicUrl`.
6. Verify the exact `expo-image-manipulator` save call and `expo-file-system` API against
   Context7 at implementation time (docs move; the calls above are the expected SDK 57 shape).

Orphans: an upload whose queue creation is abandoned leaves one unused object. Accepted for
now (cheap); cleanup job is future work, note in TASKS §L.

### 3.3 Component `src/components/queue-cover-picker.tsx`

- Props: `value: string | null`, `onChange(url: string | null)`, optional `label`.
- Renders: 16:9 preview (expo-image `Image`, `contentFit="cover"`) or empty dashed
  placeholder with category-colored gradient/initial fallback; buttons Add/Change/Remove;
  inline uploading state + error text.
- A11y: `accessibilityRole="button"`, labels via i18n.

### 3.4 Wire-up

- `queues/create.tsx`: optional cover section in the details step (name/description/category).
  Upload on pick; include `cover_image_url` in the insert payload. Non-blocking: create
  proceeds without a cover.
- `owner/queues/[id]/manage.tsx`: same control; save through `updateQueue`.

---

## 4. Backend

### 4.1 Events feed — `GET /api/attendance/occurrences` (public)

Add to `backend/src/routes/attendance.ts` (same file as the other occurrence queries). Query
params (all optional): `category`, `city`, `from` (ISO), `to` (ISO), `limit` (default 50, max 100).

SQL shape (postgres.js):

```sql
select
  ao.id, ao.queue_id, ao.starts_at, ao.ends_at, ao.timezone, ao.capacity,
  q.name as queue_name, q.description, q.category,
  q.address, q.city, q.country, q.latitude, q.longitude, q.cover_image_url,
  o.name as organization_name,
  (select count(*) from attendance_registrations r
    where r.occurrence_id = ao.id and r.rsvp_status = 'going') as going_count
from attendance_occurrences ao
join queues q on q.id = ao.queue_id
join organizations o on o.id = q.organization_id
where ao.status = 'active'
  and q.status = 'active'
  and q.visibility = 'listed'
  and o.status = 'confirmed'
  and ao.ends_at >= now()
  -- optional filters: q.category = $, q.city = $
  --                   ao.starts_at >= from, ao.starts_at < to
order by
  -- Featured placement prep (no writer yet; see DISCOVERY_PLAN §10):
  (q.featured_until is not null and q.featured_until > now()) desc,
  ao.starts_at asc
limit $n
```

- Public, no auth (same exposure level as the existing public occurrence fetch).
- Return `{ occurrences: [...] }` with camelCase keys.
- Numeric `going_count` comes back as a string from postgres.js — `Number()` it.

### 4.2 My registrations — `GET /api/attendance/my-registrations` (`requireAuth`)

The user's registrations joined to occurrence + queue, ordered by `starts_at` asc. Return
`{ registrations: [...] }` with: `id`, `occurrenceId`, `rsvpStatus`, `attendanceStatus`,
`occurrence: { id, startsAt, endsAt, queueId, queueName, queueCategory,
coverImageUrl, city, address, organizationName }`. Backing helper in
`backend/src/lib/attendance.ts` next to the existing registration lookups.

### 4.3 Tests (`backend/tests/attendance.integration.test.ts` or new `discovery.test.ts`)

- Feed: listed+confirmed+active occurrence appears; unlisted queue hidden; non-confirmed org
  hidden; `category`, `city`, `from`/`to` filters; `ends_at < now()` hidden; `going_count`
  correct; `limit` respected.
- My registrations: returns only the caller's rows, ordered; cancelled RSVPs still listed
  (client decides grouping).
- Fixtures: `createQueue` direct-SQL helper must set `visibility='listed'` and confirm the
  org (`organizations.status='confirmed'`) — extend helpers or do it in-test.

---

## 5. Client API & helpers

- `src/lib/api/attendance.ts`:
  - types `DiscoveryOccurrence` (feed row) and `MyAttendanceRegistration`;
  - `getOccurrenceFeed(params: { category?, city?, from?, to?, limit? })`;
  - `getMyAttendanceRegistrations()`.
- `src/lib/api/browse.ts`:
  - `getDiscoverServices(params: { limit? }): Promise<ServiceDiscoverItem[]>` — PostgREST
    query (client-side, consistent with existing browse): queues where
    `status='active'`, `visibility='listed'`, `organization_id not null`, mode in
    (`booking`,`queue`) — legacy walk-in rows keep working; org confirmed; then one
    `tickets` read for active counts per queue (same pattern as `getOrgActiveQueues`).
    Sort: distance (if coords) → waiting count desc → created desc. Limit 10 by default.
- `src/lib/discovery.ts` (pure, unit-testable): `feedRanges(now: Date)` returning
  `{ today: {from,to}, weekend: {from,to}, upcoming: {from,to} }` in local time —
  today = local day; weekend = Saturday 00:00 → Sunday 23:59:59 (if today is Sat/Sun,
  includes today; Mon–Fri → the next Sat/Sun); upcoming = now → +60 days.
  Add `src/lib/__tests__/discovery.test.ts` (jest) covering Wed/Sat/Sun cases.

---

## 6. Home Browse redesign (`src/app/(app)/user.tsx`)

Keep tabs `Browse | My | Watches`. Inside Browse (ScrollView + `RefreshControl`; capped
lists, no nested FlatList):

1. **Category chips** — horizontal scroll row of all 14 categories (dot + label), each
   pushes `/(app)/user/browse/[category]`. (Replaces the 2-column grid; the grid's
   colored tiles move into chips. Category pages remain the deep browse path.)
2. **Happening soon** — section header + segmented control
   `[Today | This weekend | Upcoming]` (default Today; if Today is empty, auto-select the
   first non-empty range on load). Data: `getOccurrenceFeed` with `feedRanges(now)`;
   `EventCard` rows. Hidden entirely when the Upcoming range returns zero events
   (cold start); show a one-line empty text when only the selected range is empty.
   "See all" pushes nothing at launch (no all-events page) — omit.
3. **Book nearby** — section header + `ServiceCard` rows (`getDiscoverServices`).
   Hidden when empty.

Window: events horizon = 60 days (v1); services limit 10.
Reload on focus (existing `useFocusEffect` pattern); pull-to-refresh both sections.

### 6.1 `src/components/event-card.tsx`

- Row card: 104×104 rounded cover (expo-image) left; right: title (2 lines), date/time
  (`starts_at`, localized short date + time), venue line (`city` / `address`), org name
  (small), price/going chip: `Free` (attendance has no price today) + `N going` when > 0.
- Fallback when no cover: solid category color block + centered white initial (no new
  gradient dependency; `expo-linear-gradient` not installed and not worth it now).
- Press → `router.push('/attendance/{id}')` (existing public route; keep share links identical).
- `accessibilityLabel` = title + date.

### 6.2 `src/components/service-card.tsx`

- Row card: small cover thumb (if any) or category dot block; title (queue name), org name,
  category label, status chip: `N waiting` when > 0, else `Free slots today`-style copy only
  if cheap — otherwise just distance (`1.2 km`) when coords exist. Press → `/user/queues/{id}`.

### 6.3 `src/components/segmented-control.tsx`

Small reusable segmented control (`options: {value,label}[]`, `value`, `onChange`) used by
home + category page. Do not refactor existing inline segments elsewhere.

---

## 7. Category page (`src/app/(app)/user/browse/[category].tsx`)

- Load **both**: `getOrgsByCategory(category, lat, lng)` and `getOccurrenceFeed({ category })`.
- When both non-empty: segmented `[Bookings | Events]`, default Bookings.
- When one is empty: render that one's content with no segment row.
- Events tab: `EventCard` list (same component as home); Bookings tab: existing org list
  unchanged.
- Keep `Stack.Screen` title = category label; keep the existing empty state (`browse.noOrgs`)
  per tab.

---

## 8. Event cover page redesign (`src/app/attendance/[id].tsx`)

Same logic/handlers; new presentation:

1. **Hero** — full-bleed cover (`expo-image`, height ~220 phone / ~280 web max-width
   container), or category-colored fallback block with the queue initial. No text overlay.
2. **Title block** (padded from top/left): event name (large), organization name, category
   label chip.
3. **Info card**: date/time range (localized), location (`address, city, country`),
   capacity/`N going` line when capacity set.
4. **Description** — own block, only when present.
5. **RSVP card** — existing form/handlers; guest fields only when signed out; confirmation
   state (QR, recovery code, add to calendar, cancel) restyled with the same structure.
6. Still the same route + query params (`registrationId`, `manageToken`) so email links work.
7. Web: `maxWidth: 720` centered (existing `scroll` style pattern); native full width.

---

## 9. My tab merge (`user.tsx`)

- Also fetch `getMyAttendanceRegistrations()` next to `getMyTickets(user.id)`.
- Segments stay `Active / Archive`:
  - **Active**: registrations with `rsvpStatus in (going, maybe, waitlisted)` and
    `starts_at >= now` → rendered as compact event rows (title, date, status) → tap opens
    `/attendance/{occurrenceId}`; plus today's ticket rows (existing).
  - **Archive**: past/cancelled/declined registrations + archived tickets.
- Sort: unified by date asc where available (registrations by `startsAt`; tickets keep
  existing order after them). Cancel action: event rows get "Cancel RSVP"
  (`cancelAttendanceRegistration(id)` — the backend accepts the owner's JWT, no manage
  token needed).
- Labels: reuse `home.activeTickets`/`home.archivedTickets`? Rename to generic
  `home.upcoming` / `home.past` in i18n to cover both content types.
- Copy: `home.noTickets` / `home.noArchivedTickets` stay for empty states, or add
  `home.nothingUpcoming`; keep it simple — reuse existing keys where text still fits.

---

## 10. Featured placement (prepared, invisible)

Implemented now (no UI, no API surface):
- `queues.featured_until timestamptz` + column comment (§1.1).
- Events feed orders featured-first (§4.1); with the column always NULL behavior is
  identical to plain `starts_at asc`.
- Comment in the feed query marks the placeholder; TASKS §L documents the future path.

Future path (documented, not built): owner **premium** plan gains a
`featured_discovery` boolean in `subscription_plans.features`; on subscribe/renew the
backend sets `featured_until = now() + interval '30 days'`; expiry is lazy (the ordering
predicate ignores stale dates). No bidding/ads system. Services feed gets the same
ordering when it moves server-side.

---

## 11. i18n inventory (en + es)

- `queue.category.*` — 9 relabels + 4 new values (§2).
- `queue.coverLabel`, `queue.coverAdd`, `queue.coverChange`, `queue.coverRemove`,
  `queue.coverUploading`, `queue.coverError`.
- `home.happeningSoon`, `home.bookNearby`, `home.today`, `home.thisWeekend`,
  `home.upcoming`, `home.noEvents`, `home.noServices`, `home.bookings`, `home.events`,
  `home.going` (`{{count}} going`), `home.free`.
- Segments rename `home.activeTickets` → `home.upcoming`, `home.archivedTickets` →
  `home.past` (update all usages; keep old keys only if referenced elsewhere — grep
  first).
- `attendance.capacity` exists; add `attendance.goingCount` if not folded into `home.going`.
- `browse.noEvents` for the category events tab empty state.

---

## 12. Tests & verification

- **Jest**: `discovery.test.ts` (feedRanges) + any pure helper added.
- **Backend vitest**: §4.3. Suite currently 52 passed / 3 skipped; keep green.
- **tsc + eslint**: `npm run test:all` (includes backend) — mandatory.
- **Manual (Playwright / web dev + backend)**:
  1. Create a booking queue with a cover as owner → card shows the image in browse.
  2. Create/confirm a listed attendance event → appears in Happening soon under Today/Weekend
     segments; tap → redesigned cover page; RSVP as guest → confirmation QR.
  3. RSVP as signed-in user → appears in My → Active; cancel from My → moves to Archive.
  4. Category page shows both segments when the category has orgs + events; segment hides
     when only one side exists.
  5. Old deep links still work: `/attendance/{id}?registrationId=…&manageToken=…`.
- **Advisors**: security advisor after storage policies.

## 13. Phases (order of work)

| Phase | Deliverable | Files |
| --- | --- | --- |
| P0 | Deps + app.json plugin; migrations applied live; types regenerated | `package.json`, `app.json`, migrations, `src/types/database.ts` |
| P1 | Categories relabel + 4 new + i18n | `categories.ts`, `en.json`, `es.json` |
| P2 | Upload helper + cover picker + wizard/manage wiring | `upload-image.ts`, `queue-cover-picker.tsx`, `create.tsx`, `manage.tsx` |
| P3 | Feed + my-registrations backend + tests | `attendance.ts` (route), `lib/attendance.ts`, tests |
| P4 | Client API functions + discovery ranges + jest test | `api/attendance.ts`, `api/browse.ts`, `discovery.ts` |
| P5 | Home browse redesign + EventCard/ServiceCard/SegmentedControl | `user.tsx`, new components |
| P6 | Category page segments | `browse/[category].tsx` |
| P7 | Event page redesign | `attendance/[id].tsx` |
| P8 | My tab merge | `user.tsx` |
| P9 | i18n sweep, `npm run test:all`, live Playwright pass, TASKS update | — |

Suggested commit slices: P0–P2 (covers), P3–P4 (data), P5–P6 (discovery UI), P7–P8 (event +
my), P9 (polish). Each slice must keep the tree green.

## 14. Risks & gotchas

- **Type-file regeneration** may drop hand-added fields (`calendar_horizon`); diff before commit.
- **Native upload path**: exact `renderAsync`/`saveAsync`/`File.bytes()` calls verified via
  Context7 during implementation; web and native branches tested separately.
- **Storage JWT**: covers policies depend on `auth.uid()`; if the storage session is not
  seeded on a cold start, uploads fail before first auth refresh — verify on app restart.
- **Cold-start feed**: with no events, the section hides; services carry the page. Seed
  content matters (USE_CASES.md beachhead).
- **Cover is queue-level**: recurring occurrences share one cover; per-occurrence covers
  are a later extension (would move the column or add `attendance_occurrences.cover_image_url`).
- **`going_count` subquery** per row is fine at feed limits; if the feed grows, switch to a
  lateral join.
- **Orphan uploads** on abandoned creation: accepted, cleanup deferred.
- **Weekend/today boundaries** are reviewed against the queue timezone only for display;
  feed filtering uses absolute instants computed client-side.
