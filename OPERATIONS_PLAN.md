# Operations Overview — Implementation Plan

Owner **Pro** feature. A per-queue (plus org roll-up) view of how a queue is
organized over time: demand per assignment, staffing per assignment, how
operators are **shared** across assignments, who served what, and whether the
current roster was enough. Two renderers over **one** time-series payload:

- **Stats** — dry tables/numbers, with a time range + granularity control.
- **Scene** — playful pixel visualization (cats = customers, puppies =
  operators, colored signs = assignments), with a scrubber over the same
  buckets.

Live version of `organizations/[id]/analytics` (existing premium dashboard),
specialized to assignment/operator topology and time.

---

## 0. Summary & recommended decisions

| # | Decision | Recommendation |
|---|----------|----------------|
| D1 | Operator staffing **history** | Add append-only history (soft-delete `operator_assignments.released_at` + partial unique index). Past staffing is otherwise unreconstructable → the operator series would be silently biased. |
| D2 | Entitlement flag | New `operations_overview` (owner premium), **not** reused `analytics_premium` — it is a separate Pro capability. Seed on owner `premium`. |
| D3 | Scope | **Per-queue** primary (assignments/tickets are queue-scoped); org-global (`scope='org'`) assignments surface as "shared" chips + an org roll-up panel. |
| D4 | Attendance mode | **Defer** to v1.5. No per-operator staffing model for attendance; include booking + queue modes first. |
| D5 | Scene window | Scene renderer only when `buckets ≤ MAX_SCENE_BUCKETS` (48). Longer ranges are stats-only, with a notice. |
| D6 | Server-side gate | Gate the new endpoint via `getEntitlements`, and **also close the existing hole**: `/analytics/premium` currently returns premium data to any org owner regardless of subscription (UI-only gate). |

D1 and D2 are the only choices that touch write semantics / billing surface;
both are reversible but D1 is cheapest to adopt before the feature has data.

---

## 1. What already exists (reuse map)

| Need | Reuse | Notes |
|------|-------|-------|
| Owner authz | `getOrgRole(orgId, userId) === 'owner'` | same as `backend/src/routes/analytics.ts` |
| Premium gate | `getEntitlements(userId, 'owner')` (`backend/src/lib/entitlements.ts`) | used by account routes; not yet used by analytics |
| Feature flag storage | `subscription_plans.features` (jsonb boolean map) | add `operations_overview` |
| Per-assignment ticket volume | `tickets.assignment_id` GROUP BY | already computed in `analytics.ts` |
| Operator↔assignment | `operator_assignments`, `queue_assignments.operator_count` | leaf-only assignment |
| Queue timezone | `queues.timezone` | bucket with `date_trunc(... at time zone q.tz)` |
| Service duration | `tickets.service_start_time`/`completion_time`, fallback `queues.slot_duration` | same inputs as `src/lib/schedule-delay.ts` |
| Premium UI accent | `theme.premium` / `PremiumButton` / `PremiumLabel` (`src/components/premium.tsx`) | Pro entry point + gating |
| Segmented control | `src/components/segmented.tsx` | queue / granularity / mode switch |
| Bars / stat blocks | `stat-card.tsx`, trend rows in the analytics screen | stats view |
| Drag/scrub UX | `src/components/slot-range-picker.tsx` | proven web+native responder pattern for the scrubber |
| Platform split | `*.web.tsx` convention (`queue-cover-picker.web.tsx`) | scene (web) vs heads (native) |

Dead/incorrect to note (not blocking): `getOperatorEfficiency(queueId, operatorId)`
in `src/lib/analytics.ts` **ignores `operatorId`** — queue-wide, not per-operator.
Candidate for removal once the operations view supersedes it.

---

## 2. Data model & the attribution problem

### Facts
- `tickets` has `assignment_id` but **no `operator_id`**. The platform never
  records which operator served a given ticket.
- Assignment is per **service** (`queue_assignments`, leaf rows hold
  `operator_count`); `operator_assignments` links operators to leaf
  assignments. `queue_operators` is queue membership.
- `operator_assignments` rows are **deleted** on unassign (see
  `backend/src/routes/operators.ts` PUT `/api/operators/:operatorId/assignments`)
  → no history.

### Therefore
1. **Assignment volume is real** (`T(a)` = tickets with `assignment_id = a`).
2. **Per-operator volume is an apportionment, not a measurement.** The honest
   rule when `n` operators share assignment `a`:

   ```
   attributed(o) = Σ_{a ∋ o}  T(a) / n(a)      n(a) = #operators on a
   exposure(o)   = Σ_{a ∋ o}  T(a)              raw (may exceed reality)
   ```

   **Conservation invariant:** `Σ_o attributed(o) = Σ_a T(a)` = every ticket
   with a non-null assignment, counted once. (The current
   `analytics.ts` `ticketsHandled` sums whole assignments per operator →
   double-counts shared work and inflates totals; this feature replaces it.)
3. Tickets with `assignment_id IS NULL` (service-less flows) are reported as a
   separate **Unassigned** bucket, never spread.
4. Flags that answer the user's question directly:
   - `shared(a)` = `n(a) > 1` — assignment spread across operators.
   - `multi(o)`  = `|assignments(o)| > 1` — operator pulled across services.
5. **Sharing matrix** (assignment × operator), cell = `T(a)/n(a)` when the
   operator holds `a`. This is the clearest picture of "how operators are
   shared"; it drives both the stats table and the scene's split bars.

### Operator staffing over time (D1)
- **Without history:** count `operator_assignments` with
  `created_at <= bucket_end` → only correct for buckets *after* the roster last
  changed; earlier buckets under-count removed operators. Must be labelled
  "current roster, projected back" — not silently trusted.
- **With history (recommended):** migration adds
  `released_at timestamptz null`; the PUT route sets `released_at = now()`
  instead of `DELETE`; add partial unique index
  `(operator_id, assignment_id) where released_at is null`. "Staffed at t" =
  `created_at <= t and (released_at is null or released_at > t)`. History
  begins at migration; earlier buckets keep the projected-back caveat.
- Re-assignment is just a new active row; the partial index keeps it unique.
- Data-loss safety: the migration is additive; the write change is behind the
  same route already used today; existing rows become active rows (`released_at
  null`), so current behaviour is unchanged.

---

## 3. Backend

### 3.1 Endpoint

`GET /api/orgs/:orgId/operations/timeline`
Query: `queueId` (required), `from`, `to` (ISO, default: last 24h/30d by
granularity), `granularity` = `hour|day|week`, optional `tz` override.

PreHandler `app.requireAuth`; then:
1. `getOrgRole(orgId, userId) === 'owner'` → else 403.
2. `getEntitlements(userId, 'owner').features.operations_overview === true` →
   else 402 `{ error: 'premium_required' }` (client shows upgrade CTA).
3. `queueId` must belong to `orgId` → else 404.

Registered in `backend/src/app.ts` and new `backend/src/routes/operations.ts`.

### 3.2 Response (typed, aggregate-only)

```ts
type OperationsTimeline = {
  queueId: string; from: string; to: string;
  granularity: 'hour' | 'day' | 'week'; timezone: string;
  avgServiceMinutes: number | null;      // median completed, fallback slot_duration
  buckets: OperationsBucket[];
  summary: OperationsSummary;            // whole-range totals + per-op / per-asgn
  assignments: AssignmentLegendEntry[];  // id, name, scope, queueId, operatorCount, shared
  unassigned: { tickets: number; served: number };
};
type OperationsBucket = {
  t: string;                              // bucket start, UTC
  users: number; served: number; noShow: number;
  operators: number;                      // staffed at t
  demandMinutes: number; supplyMinutes: number;
  utilization: number | null;             // null => neutral, no claim
  assignments: { id: string; users: number; served: number; operators: number; utilization: number | null }[];
  // present only when granularity==='hour' && span<=48h (scene window):
  operatorLoad?: { id: string; name: string; attributed: number; assignments: string[] }[];
};
type OperationsSummary = {
  users: number; served: number; noShow: number;
  attributedTickets: number; unassignedTickets: number;
  operators: { id: string; name: string; attributed: number; exposure: number;
               assignments: string[]; sharedCount: number; utilization: number | null }[];
  assignments: { id: string; name: string; tickets: number; served: number;
                 operators: string[]; shared: boolean; utilization: number | null }[];
};
```

**Contract invariant:** the scene needs `operatorLoad` (per bucket × operator,
bounded by the 48h window); longer ranges omit it and stats use `summary`.
This keeps payloads bounded and means scene and stats are provably the same
numbers.

### 3.3 Aggregation (SQL + pure lib)

- Bucketing in the queue timezone:
  `date_trunc($granularity, coalesce(slot_start, booking_time) at time zone q.timezone)`.
- `served`/durations from `completion_time` in-bucket; `avgServiceMinutes` =
  `percentile_cont(0.5)` over completed durations in range, fallback
  `queues.slot_duration` (number), else `null`.
- `operators` per bucket from `operator_assignments` (history-aware) joined to
  the queue's assignments.
- `demandMinutes = served * avgServiceMinutes`; `supplyMinutes = operators *
  bucketMinutes`; `utilization = supplyMinutes ? demandMinutes/supplyMinutes : null`.
- Apportionment, conservation, shared/multi flags, median, matrix → pure
  functions in **`backend/src/lib/operations.ts`** (unit-tested, no DB).

### 3.4 Privacy

Aggregate only. No ticket `user_id`, no customer name/contact/position ever
leaves the endpoint — same rule as `GET /queues/:id/day-schedule`. Operator
names are staff and visible to the org owner. The scene's "cats" are counts,
not identities.

### 3.5 "Enough operators?" bands (documented heuristic)

`utilization = demandMinutes / supplyMinutes`, requiring `avgServiceMinutes`
and `operators > 0` and some demand; otherwise `null` (neutral — no fabricated
claim, mirroring `forecastSlotDelays` returning `[]`):

| u | band |
|---|------|
| < 0.5 | oversupplied |
| 0.5 – 0.9 | healthy |
| 0.9 – 1.1 | tight |
| > 1.1 | understaffed |

Bands are **presentation** (`src/lib/operations.ts`) so a single threshold table
governs colour in both renderers; the backend only emits the raw ratio.

---

## 4. Frontend

### 4.1 Route & entry

- `src/app/[locale]/(app)/organizations/[id]/operations/index.tsx` — `RequireRole
  role="owner"`, `SafeAreaView edges={['left','right','bottom']}`, Stack title.
- Entry: new `ActionChip` (premium-styled) on the org page
  (`organizations/[id]/index.tsx`), next to the existing Analytics chip; plus a
  link from the analytics screen. Uses `lhref('')` inline (never module-level —
  locale routing gotcha).
- Controls: queue `Segmented` (or picker if many queues), granularity
  `Segmented` (Hour/Day/Week), mode `Segmented` (Stats/Scene), and the
  `TimeScrubber`.
- Default mode **Stats** with no scrubber position (deterministic, list-shaped;
  hydrated safely behind auth).

### 4.2 Components

```
src/components/operations/
  operations-overview.tsx     orchestration: load, controls, mode switch
  time-scrubber.tsx           range+point slider over buckets (shared platform)
  operations-stats.tsx        dry numbers: StatCards, trends, per-assignment,
                              per-operator (segmented bars), sharing matrix
  operations-scene.tsx        NATIVE: heads list (see 5.3)
  operations-scene.web.tsx    WEB: interior scene (see 5.2)
  pixel-sprite.tsx            pure grid→Views renderer (memoized)
src/lib/api/operations.ts     typed apiFetch client + period helpers
src/lib/operations.ts         pure: utilizationBand, sprite clamp, fmt
src/lib/constants/assignment-colors.ts   hash(id) → palette index
```

- `operations-scene.tsx` / `.web.tsx` consume **exactly** the same
  `OperationsBucket[]`; no view-specific data shaping beyond legend colouring.
- `pixel-sprite.tsx`: sprites are string-art (`'.'` transparent, palette
  letters), rendered as nested `View`s — identical on native and web, no binary
  assets, themeable. If web perf needs it, swap the web leaf for a data-URI PNG
  `<Image>` with `image-rendering: pixelated`; sprite *data* stays pure/testable.
- Sprite counts are clamped (`MAX_SPRITES_PER_ROW`, overflow → `+N`). Memoize
  per (sprite, palette, scale).
- `time-scrubber.tsx` reuses the `slot-range-picker` responder approach
  (transparent interaction layer on web; armed long-press drag on native),
  with `accessibilityRole="adjustable"` + increment/decrement actions so the
  whole scene has a keyboard/screen-reader path.

### 4.3 Data flow

```
focus / control change
  → GET operations/timeline (queue, from, to, granularity)
  → setBuckets(payload.buckets) / setSummary(payload.summary)
  → scrubber index picks buckets[i]
  → Stats renders summary + buckets[i]
  → Scene renders buckets[i] (or summary when scene unavailable)
```
No polling. Optional: reuse `use-queue-realtime.ts` ticket signal to refresh
only when the selected bucket is the live one.

---

## 5. Visual design

### 5.1 Assignment colours

Fixed 10-colour palette (`assignment-colors.ts`), index = stable hash of
assignment id. Same colour is used in stats chips, legend, operator split bars,
and scene signs. `shared` assignments get a diagonal hatch or a `⧉` badge;
`multi` operators show multiple chips.

### 5.2 Web scene — "the interior"

Horizontal strip, one **desk** per operator, left→right; cats queue in front of
the whole row; a **terminal** (queue monitor) anchors the left.

| Element | Data-driven by |
|---------|----------------|
| Puppy (operator) | presence in `bucket.operatorLoad` |
| Desk + **retractable belt barrier** | belt length ∝ that operator's load share this bucket |
| Coloured **sign(s)** on the puppy | assignments the operator holds (1 sign per assignment) |
| Counter above the desk | attributed served this bucket |
| Cats (customers) | `bucket.users` (clamped, overflow `+N`) |
| Terminal screen | `bucket.users` / `bucket.served` |
| Background tint | `utilizationBand(bucket.utilization)` |

Fully deterministic from the bucket → snapshot-testable and SSG-safe.

### 5.3 Mobile scene — "animal heads"

A phone cannot show the interior. Native renders a **stacked list** over the
same bucket:

- Top strip: `🐱 × N` cat heads for `bucket.users` (clamped).
- One row per operator: pixel **puppy head** + name + coloured assignment chips
  + `served` number + a horizontal load bar (the belt barrier, condensed).
- Header: utilization band colour + `users / operators` ratio.

So "animal heads" is the native composition of the identical data — not a
second model.

### 5.4 Stats view (both platforms)

- StatCards: Users, Served, No-show, Operators, Utilization (band-coloured).
- Demand trend bars per bucket (reuse analytics trend-row style).
- **Per-assignment** table: tickets, served, operators, shared badge,
  utilization.
- **Per-operator** table: attributed served (exposure in sub-text),
  assignment chips, multi badge, utilization.
- **Sharing matrix**: rows = operators, columns = assignments, cell = attributed
  share; the topology of sharing at a glance.
- Unassigned bucket shown explicitly.

---

## 6. Invariants & non-goals

**Invariants**
- Aggregate-only responses (no customer PII).
- `Σ operator attributed = assigned tickets` (conservation).
- One payload, two renderers; scene ⇄ stats pick the same bucket.
- `utilization = null` → neutral everywhere; never a fabricated "enough" colour.
- Buckets computed in the queue's timezone.
- Entitlement enforced **server-side** (`operations_overview`), not just UI.
- Scene limited to `MAX_SCENE_BUCKETS`; longer ranges stats-only with a notice.
- No module-level `lhref()`.

**Non-goals (v1)**
- Attendance/check-in mode (D4).
- Per-ticket operator attribution (not recorded anywhere; would need a schema +
  console change first).
- Shift rosters / availability scheduling.
- Any ticket-money analytics (frozen; subscriptions-only model).

---

## 7. Tests

Backend (`backend/tests/operations.test.ts`):
- owner-only; non-owner 403; **free owner 402** (`premium_required`).
- queue not in org → 404.
- apportionment conserves tickets; shared/multi flags; unassigned separation.
- timezone bucketing (a queue with a non-UTC `timezone`).
- no `user_id`/customer fields in the response (privacy key-set assertion).
- empty queue / no operators / no durations → neutral (`utilization: null`).
- `operatorLoad` present only in the 48h hour window.

Backend lib (`backend/tests/operations-unit.test.ts` or inline): pure
apportionment/median/matrix.

Client (`src/__tests__/operations.test.ts`):
- `utilizationBand` thresholds; sprite clamp/overflow; `assignmentColors`
  deterministic; scrubber index↔bucket math; scene payload maps counts→sprites.

Regression: the compulsory gate — `npm run typecheck`, `npm run lint`, client
jest, backend vitest. If D1 ships, extend `backend/tests/rls.test.ts`-style
write-path assertions for soft-delete (no hard delete; partial index holds).

---

## 8. Phases

| Phase | Deliverable | MVP? |
|-------|-------------|------|
| P0 | Entitlement `operations_overview` seed; server gate; close `/analytics/premium` hole | yes |
| P1 | D1 history migration + PUT-route soft-delete (if accepted) | yes (D1) |
| P2 | `backend/src/lib/operations.ts` (pure) + `routes/operations.ts` + tests | yes |
| P3 | `src/lib/api/operations.ts` + `src/lib/operations.ts` + colors + tests | yes |
| P4 | Route + controls + **Stats** view + org-page entry chip | yes |
| P5 | `time-scrubber.tsx` wired to both views | yes |
| P6 | `pixel-sprite.tsx` + native "animal heads" scene | yes |
| P7 | Web interior scene (`operations-scene.web.tsx`) | later |
| P8 | i18n `operations.*` (en/es) + a11y pass + full gate | yes |

MVP = P0–P6, P8 (stats + native heads + scrubber). Web interior scene (P7) lands
after the data contract is proven in production.

---

## 9. Open decisions / risks

- **D1 history** — without it the past-staffing series is biased; the plan
  labels it but the numbers can mislead. Cheapest before data accumulates.
- **Attribution is an apportionment** — equal split is the only defensible rule
  with no per-ticket operator. Time-weighting by assignment tenure is possible
  once D1 exists but adds complexity; keep equal split for v1 and document it in
  the UI legend ("shared work split equally").
- **Scene perf** — many sprites/window divide on low-end devices; mitigation is
  the sprite clamp + memoization + stats-default. Verified on device before P7.
- **Payload size** — bounded by `operatorLoad` only in the 48h window; long
  ranges use summary. Re-check with a 1y range against a busy org.
- **Entitlement drift** — `src/types/database.ts` and plan `features` seeds are
  hand-maintained; add the flag in the migration seed and regenerate types.

## 10. File manifest

**New — backend**
- `backend/src/routes/operations.ts`
- `backend/src/lib/operations.ts`
- `backend/tests/operations.test.ts`
- migration `supabase/migrations/<ts>_operations_overview.sql`
  (feature seed + optional D1 `released_at`/index)

**New — client**
- `src/app/[locale]/(app)/organizations/[id]/operations/index.tsx`
- `src/components/operations/{operations-overview,time-scrubber,operations-stats,operations-scene,operations-scene.web,pixel-sprite}.tsx`
- `src/lib/api/operations.ts`
- `src/lib/operations.ts`
- `src/lib/constants/assignment-colors.ts`
- `src/__tests__/operations.test.ts`

**Edit**
- `backend/src/app.ts` (register route)
- `backend/src/routes/analytics.ts` (D6 premium gate)
- `backend/src/routes/operators.ts` (D1 soft-delete, if accepted)
- `src/app/[locale]/(app)/organizations/[id]/index.tsx` (entry chip)
- `src/app/[locale]/(app)/organizations/[id]/analytics/index.tsx` (cross-link)
- `src/i18n/locales/{en,es}.json` (`operations.*`)
