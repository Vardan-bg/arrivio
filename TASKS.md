# attnd.io — Task Tracker

> Canonical actionable backlog. Phased narrative lives in `DEVELOPMENT_PLAN.md`;
> detailed attendance scope in `ATTENDANCE_MODE_PLAN.md`; calendar proposal (backlog,
> not started) in `CALENDAR_PLAN.md` — see §M.
> Status: open `[ ]` / done `[x]` / blocked `[!]`. `❓` = decision needed.
> Refines/replaces the `DEVELOPMENT_PLAN.md` Phase F draft.

Legend: each task lists **files** to touch and **acceptance** where useful.

- [x] **Guided launch and workplaces:** public workflow guide and isolated examples;
  mode-specific preparation with atomic solo-service setup; staff/visitor/device
  entry points; optional printer assistant; expiring purpose-bound device pairing,
  read-only displays and per-device revocation. See `docs/GUIDED_LAUNCH.md`.

- [x] **Cookie consent (web):** add a localized cookie consent prompt with a link
  to the cookie policy and persist the visitor's choice. Review actual cookie
  and storage usage; gate any optional tracking on consent and allow the visitor
  to change the choice later. Acceptance: the saved choice survives reloads;
  optional tracking respects acceptance, rejection, and subsequent changes.

- [x] **Queue creation — owner as operator:** add an optional "Add me as an
  operator" checkbox to the queue creation wizard. When selected, assign the
  signed-in owner as an operator of the newly created queue, preserving owner
  permissions. Selected by default for direct-link/unlisted queues; listed
  organization queues default to unselected. Acceptance: selected creates one operator assignment; unselected
  creates none; retries cannot duplicate assignments; the owner can open the
  operator workflow for that queue. Active assigned queues/events show an Operate
  shortcut with an icon in both owner lists. Covered by regression tests.

- [x] **What-if — uneven work without waiting**: independent, guarded balance
  objective; bounded joint category changes; actual/current/trial workload and
  added/removed category chips in one operator report/editor. Same attendance,
  service conservation, backup protection and two-duration verification. Five-demo
  comparison and remaining limitations: OPERATIONS_RECOMMENDATIONS_VALIDATION.md.

- [x] **Operations charts — visible on-time activity**: individual and shared
  timeline curves include a causal busy/idle signal in the green band, keeping
  accumulated overruns separate above it. Same scale in full/compact views;
  missing history remains a gap. No additional queries or simulation changes.

- [x] **Operations demo — uneven utilization without delays**: additive local
  `--workload` fixture; four operators at 80%/80%/14%/14%, on-time services,
  same attendance and lunch. Manual category redistribution verified against
  observed/slower durations. Setup and automatic-selection limitation:
  OPERATIONS_WHAT_IF_FIXTURES.md.

- [x] **Operations Room — history-led configuration review**: full recorded-day default;
  one automatic/manual category configuration with immediate recalculation; recorded
  shifts/breaks fixed; observed category-duration estimates and one weighted slot
  reference; balanced/robust bounded search; shared timeline range handles and recorded
  overall delay line across all three modes. Real Apply is deferred. Implementation:
  OPERATIONS_WHAT_IF_REDESIGN.md; measured validation:
  OPERATIONS_RECOMMENDATIONS_VALIDATION.md.

---

## F — Account ↔ Organization (1:1) + verification

Model: every account owns exactly one organization, created at registration.
Account has no multi-org UI or API surface. Orgs must be confirmed before they
appear in global search.

- [x] **F1 — Auto-create org at registration (1 org per account)**
  - Migration `account_org_1to1`: `status/submitted_at/reviewed_at/review_note`,
    dedupe of multi-org owners, `organizations_owner_id_uidx`, trigger
    `profiles_create_org` creating a draft org when `is_queue_owner` flips true.
  - Existing orgs backfilled to `confirmed`; only multi-org owner (test account) merged.
  - `POST /api/orgs` now 409s `org_exists`; `GET /api/orgs` returns `{ org, orgs }`.
  - Client: `getMyOrganization()`; dashboard passes a single org through.
  - ✅ verified live: signup → draft org auto-created; second create → 409.
- [x] **F2 — Remove multi-org surfaces (core paths)**
  - Backend single-org guards + `DELETE /api/orgs/:id` → 409 `org_not_deletable`.
  - Client: `getMyOrganization()`; **dashboard reworked as a single-account workspace** —
    org strip (name/status → org page) + "Organization queues" and "Direct-link queues"
    sections, single global Create Queue, per-section empty states. "Create Organization" removed.
  - Deprecated multi-org array helper kept for compat.
- [x] **F3 — Org profile + submit for confirmation**
  - `POST /api/orgs/:id/submit` (owner, draft/rejected → pending); `status/submitted_at/
    reviewed_at/review_note` protected from PATCH.
  - Client: status badge + submit box on the org page (`org.status.*` i18n, en/es).
  - Existing confirmed orgs stay confirmed on edit (no forced re-review).
- [x] **F4 — Admin confirmation flow**
  - `GET /api/admin/orgs?status=` + `PATCH /api/admin/orgs/:id/status`, guarded by `is_admin`.
  - Admin review screen `src/app/(app)/admin/orgs.tsx`, gated in the header menu.
  - `is_admin` plumbed through `AuthProfile`/`toProfile` (was hardcoded false).
  - ✅ verified live: pending list, confirm with note, 400 invalid status, 403 non-admin.
- [x] **F5 — Org visibility in global search + "not confirmed" marks**
  - Browse lists only `status='confirmed'` orgs (`getOrgsByCategory`; `getActiveQueues` uses
    an `organizations!inner` filter on `organization.status`).
  - Wizard now derives visibility: `listed` only when the org is confirmed, else `unlisted`
    (with a hint in the org scope option).
  - "Not confirmed" badge on dashboard + org header; pending hint on the dashboard.
- [x] **F6 — Org deletion policy — DECIDED**
  - Organizations are never deleted on their own (endpoint returns 409 `org_not_deletable`);
    they go away only together with the account. Account deletion cascades (verified live:
    profile, org, queues, subscription all removed).
  - Subscription policy on account deletion: cancel, **no refund** (the decision not to use
    the remaining period is the customer's).
  - ✅ I11 done: `tickets.user_id` / `payment_intents.user_id` are now `ON DELETE SET NULL`,
    so account deletion keeps financial rows (amounts/dates) with a null user.

---

## G — Personal (org-less) queues + visibility

"Everyone can create a queue" is a base capability. Discovery is a separate,
earned state. First wizard step chooses scope, with inline descriptions.

- [x] **G1 — Remove creation gates** *(REVERSED — see G1-REV below)*
  - RLS insert policy replaced by `queues_insert_authenticated` (`auth.uid() = owner_id`
    only); `is_queue_owner` no longer required.
  - Wizard wrapped in `RequireRole role="authenticated"` (new guard mode).
  - ✅ verified: non-owner account inserted a queue via PostgREST (201); spoofed
    `owner_id` rejected (403 RLS).
- [x] **G1-REV — Queue creation is owner-only again (this session)**
  - Product decision reversed G1: Create Queue lives only in the owner area, so the
    database must agree or the guard is cosmetic.
  - Migration `20260903000000_queue_insert_owner_role.sql` (applied live): policy
    `queues_insert_authenticated` dropped; `queues_insert_owner_role` requires
    `auth.uid() = owner_id` **and** `profiles.is_queue_owner` (or admin), plus org ownership.
  - Client: `queues/create.tsx` guard `authenticated` → `owner`; `owner/index.tsx`
    wrapped in `RequireRole role="owner"`; Create Queue entry removed from the user page.
  - Guarded by `backend/tests/rls.test.ts` — asserts the policy name and that it
    mentions `is_queue_owner`, so a silent re-broadening fails the suite.
  - ⚠️ Consequence: an account must have `profiles.is_queue_owner` to create a queue.
    Flipping that flag is currently what "becoming an owner" means.
- [x] **G2 — Wizard step 1 = scope chooser (replaces org picker)**
  - Two cards with descriptions: **My organization** (listed when confirmed) vs
    **Direct link only** (instant, link/QR only).
  - Removed the silent auto-skip; Next is explicit (`disabled` until a scope is valid).
  - ✅ verified in browser.
- [x] **G3 — Schema for scope + visibility**
  - `queues.organization_id` nullable; FK `on delete set null`; `visibility`
    (`listed`|`unlisted`, default `listed`); `listed → organization_id NOT NULL`.
  - ✅ verified: unlisted + null org works; listed + null org → 400 check violation.
- [x] **G4 — Personal queue public page + branding (partial)**
  - Browse excludes unlisted/org-less (`getActiveQueues` confirmed-org filter, `getOrgsByCategory` confirmed-only).
  - User home header now offers **Create Queue**, so non-owners can reach the wizard.
  - ⬜ remaining: public queue page branding fallback; audit other `organization_id` reads.
- [x] **G5 — Attach a personal queue to the org later**
  - Queue manage screen gained a **Scope & visibility** section: attach to the account org
    (`unlisted`→`listed` only when the org is confirmed) or make it direct-link only.
  - RLS hardening migration `queue_org_ownership_guard`: insert/update now require
    `is_org_owner(organization_id)` (or admin), closing an org-injection hole.
  - ✅ verified via PostgREST: own-org attach 200, foreign-org attach 403, detach 200,
    `listed` without org 400; browser round-trip attach → detach.
- [x] **G6 — Personal-queue analytics scope**
  - **Decided: the account is the scope.** A personal queue has no organization,
    and the owner subscription already belongs to the account (H4), so a second
    scope would be a second entitlement source for the same plan.
  - Backend `GET /api/account/analytics/{free,premium}` reports every queue the
    account owns (organization and direct-link); the organization endpoints
    stay the org-only subset. Premium still gates on the account plan.
  - Client `AnalyticsReport` is shared by `/organizations/[id]/analytics` and the
    new `/owner/analytics`; the owner dashboard and a direct-link queue's
    management header link to it. A 0..1 completion ratio is now rendered as a
    percentage, and the free report shows ticket totals/top queues instead of
    only the queue counts.
- [ ] **G7 — Paid queues for personal scope — CANCELLED / moot**
  - The platform no longer collects ticket money at all: a paid queue is an informational
    flag ("pay at the venue"), so there is nothing to pay out and no org requirement.
  - Replaced by the payout-model discussion in §J; `payouts`, per-ticket fees and refunds
    are frozen until a sub-merchant/holdback decision is made.
- [x] **G8 — Unlisted = listing-only (decided)**
  - **Decision: listing-only.** "Direct link only" is a product promise: the link/QR
    is the distribution channel, so an active unlisted queue stays readable by id
    and by its short alias. Hiding it at RLS would break every shared link.
  - Browse, discovery, sitemap/hreflang and robots already filter on `visibility`;
    visibility is never treated as authorization. The management screen says so
    explicitly and offers a copy-link action for the direct-link case.
  - Guarded by `backend/tests/queue-visibility.test.ts` (anon read by id/alias,
    non-active queue absent) so a future RLS "tightening" cannot silently break links.
- [x] **G9 — Short public identifier**
  - `queues.public_code` (`q-` + 12 hex, derived from the UUID) is generated by a
    trigger, immutable after insert, unique and exposed on `queues_with_content`.
    The UUID stays canonical for SEO/sitemap/analytics.
  - `/<locale>/q/<code>` resolves the alias and redirects to `/queues/<uuid>`
    (noindex; client-resolved only, so the static export has no alias pages).
    Copied direct-link shares use the short form.
- [ ] **G10 — Pinned direct-link items (concept, not approved)**
  - Problem: an unlisted queue/event is reachable only by its link/QR. After the
    visitor leaves, there is no in-app way back. Public discovery deliberately
    excludes it, so the shared link is lost unless the visitor keeps it.
  - Concept: when someone opens a direct-link queue/event, offer **Pin** (or
    auto-pin with Undo). Pinned items appear on a separate “Pinned” page under
    My/My Places. Each row shows the item, owner/org, active/paused/ended state,
    and **Unpin**. A pin is a private bookmark only — never discovery, access
    control, follow, notification consent or proof of attendance.
  - First-open prompt vs explicit pin; dedupe by canonical id/alias; pin public
    items too or direct-link only; local device storage vs account sync; how
    ended/deleted/paused items look; deep link back to the canonical public URL;
    no PII in analytics; unpin only removes the bookmark.
  - Design exploration: compare pinned items, recent links, QR scan history,
    “continue where you left off” and saved places. Decide whether the right
    primitive is a local bookmark or an account-synced saved place; do not
    silently turn a pin into a follow. This is a concept, not an accepted
    product requirement.

---

## H — Subscription moves from org → account

Plan applies to every queue in the account.

- [x] **H1 — Move subscription state to the account**
  - New `account_subscriptions` (owner_id PK, plan_id, tier, commission_rate, flat_fee,
    started_at, expires_at); RLS on with no policies (backend-only, read via API).
  - Trigger `profiles_create_subscription` gives every account a free row; backfilled from
    each owner's org subscription (premium rates carried over).
- [x] **H2 — API surface**
  - New `backend/src/routes/account.ts`: `GET /api/account/subscription`,
    `POST /api/account/subscription` (free switch; 400 `payment_required` for paid),
    `/initiate` (hosted pay page), `/mock-pay` (dev).
  - Removed the org-scoped subscription endpoints; `payment_intents_kind_check` extended so
    an intent can be an account subscription (`org_id null + plan_id`).
  - Callback finalizes account subscriptions (was `if (current.org_id)`), redirect carries `planId`.
- [x] **H3 — Fees from account, not org**
  - `payments.ts` reads rates from `account_subscriptions` via the queue **owner**
    (`accountRates()`), so personal queues are covered; refund join is now a LEFT JOIN so
    org-less queues are refundable by their owner.
- [x] **H4 — Premium gating from account**
  - Analytics screen reads `getAccountSubscription()` instead of `org.subscription_tier`.
- [x] **H5 — Subscription UI relocation**
  - New `src/app/(app)/account/subscription.tsx`; entry in the header menu; org page
    Subscription chip removed; old org route deleted; `payment/callback` → account screen.
- [x] **H6 — Payouts — CANCELLED (no payouts exist any more)**
  - The platform is not in the ticket money flow, so per-ticket fees/payout rows are unused.
    `payouts` stays in the schema but nothing writes to it; the org payments screen was
    removed. If a payout model returns (sub-merchant/holdback), re-open this as a new task.
- [x] **H7 — Tier/plan data cleanup**
  - `tier` dropped from `account_subscriptions` (`20260904000000_drop_subscription_tier.sql`);
    `plan_id` is now the single source of truth. `subscription_plans.tier` was already gone.
    Premium analytics gates on the `analytics_premium` feature flag instead of `plan_id`.
  - Subscription product is now chosen by the area the user opens it from
    (`/account/subscription?kind=owner|consumer`), not by the persisted `activeView` role —
    a reload could leave the role stale and show owner plans on a user page.

**Tests:** `backend/tests/subscription.test.ts` (4) covers free default, paid-without-payment
guard, premium checkout + premium fee application ($25 → $0.80 fee), and downgrade.

---

## I — Carry-over / existing open work

- [ ] **I1 — Attendance pending items** (`ATTENDANCE_MODE_PLAN.md`)
  - ✅ Email wired: `EMAIL_PROVIDER=resend` + key in `backend/.env`; attendance confirmations,
    booking confirmations, operator invitations, monitor credentials and the notification
    outbox all send through `backend/src/lib/email.ts`. **Deploy step left: verify a domain in
    Resend (DNS)** — until then the sandbox sender `onboarding@resend.dev` only reaches the
    account owner; then switch `EMAIL_FROM` to `noreply@attnd.io`.
  - ✅ Legacy direct client writes removed; atomic queue+initial dates, explicit multi-date
    repeat helper, individual date edits/cancellation and occurrence-timezone email formatting
    are implemented. Full series edit scopes remain backlog.
  - ✅ Cancellation, promotion, reschedule and venue-change notices now use a durable shared
    guest/account outbox; guests retain their page locale. Attendance reminders, owner settings,
    delivery diagnostics and safe retries are implemented locally (2026-10-19).
  - ⬜ Staff-action web E2E, device/production delivery proof and waitlist acceptance deadlines
    remain open. Operational announcements are a separate remaining N2 slice.
  - ✅ Visibility decision: inherit queue `listed|unlisted`; unlisted is reachable by link.
    True invite-only/approval access is a separate proposed capability, not a third visibility
    state silently assumed to exist.
  - **Prioritized follow-up:** see §N and the 2026-10-18 source review / competitive priorities
    in `ATTENDANCE_MODE_PLAN.md`. Small owner page builder requested; detailed scope in
    `ATTENDANCE_PAGE_BUILDER_PLAN.md`. New items are planned, not implemented.
  - ⚰️ Geolocation check-in — **cancelled by product** (see `ATTENDANCE_MODE_PLAN.md`).
- [~] **I2 — Phase B leftovers** (`DEVELOPMENT_PLAN.md:19-28`) — **closed/obsolete**:
  - ✅ Operator duty actions (`operator/queues/[id].tsx`), WS realtime (phase 7), staff
    walk-in registration (`monitor` console), double-book guard (`active_ticket`),
    per-service capacity, position recompute (`backend/src/lib/tickets.ts` `row_number()`).
  - ⚰️ Category-filtered duty view and customer one-tap walk-in: both belonged to the retired
    legacy `categories`/walk-in FIFO — operator filtering is by assignment (service).
- [~] **I3 — Phase C** (`DEVELOPMENT_PLAN.md:30-36`) — **mostly closed**:
  - ✅ QR check-in on both planes (attendance console + queue ticket QR / monitor verify).
  - ✅ Notifications infra (J1) and now an email channel: reminders fall back to email when
    the user has no device token; `dispatchNotification` supports `channel='email'`.
  - ⚰️ Geolocation check-in — cancelled by product.
  - OTP fallback: the attendance check-in code is delivered in the confirmation email
    (manual staff lookup by code/name/email already exists).
- [ ] **I4 — Phase E** (`DEVELOPMENT_PLAN.md:48-54`):
  - ⛔ Payments hardening — frozen with the no-ticket-money decision (§J); only subscription
    checkout uses Ameria. Blocked on the bank answer (I7).
  - 🔶 **Tenant isolation audit (RLS + backend authorization)** — database hardening applied
    and verified locally + hosted (2026-10-18); backend fixes implemented in source.
    Exhaustive per-endpoint coverage and any future hosted backend deployment remain open. Findings/fixes in
    [`TENANT_ISOLATION_RESULTS.md`](./TENANT_ISOLATION_RESULTS.md), access contract in
    [`TENANT_ACCESS_MATRIX.md`](./TENANT_ACCESS_MATRIX.md), remaining scope in
    [`TENANT_ISOLATION_AUDIT.md`](./TENANT_ISOLATION_AUDIT.md). Closed privileged legacy
    RPCs, profile-email impersonation, mixed service scopes, guest RSVP credential takeover,
    owner self-review, public language drafts, invitation identity/replay gaps, cross-event
    check-in replay, stale socket access and public organization internals. Three appended
    migrations; local catalog + two-tenant + PostgREST/Storage/WebSocket tests via
    `npm --prefix backend run test:tenant` (55 passing). Hosted catalog checks + seven
    anonymous API checks confirm RPC denial, draft isolation, private-field redaction and
    preserved public reads. Backend source changes are separate from database deployment.
  - ❌ Offline/PWA + kiosk/tablet — not started.
  - ❌ Print service — not started (owner-side concern; see the decision note in §J/§L).
  - 🔶 Platform admin dashboard — org review (F4) + SEO/languages (§K) exist; platform-wide
    (users/queues/revenue) is not built.
- [ ] **I5 — Tech debt** (`DEVELOPMENT_PLAN.md:56-64`):
  - ✅ Legacy `categories` dropped: migration `20261030000000_drop_legacy_categories.sql`
    (applied live + local) removed `categories`, `category_translations` and
    `tickets.category_id` (never written, 0 rows); premium analytics category block and the
    dead client `src/lib/api/categories.ts` removed. **Keep** the `QUEUE_CATEGORIES`
    constant on `queues.category` (org/queue classification).
  - ✅ `pending` → `waiting` — already done: the baseline `ticket_status` enum has no
    `pending`, i18n `queue.ticketStatus` matches.
  - ⬜ Unify dashboard headers (owner/operator/monitor use `headerShown:false` + inline
    headers) — open, needs the agreed direction.
  - 🔶 E2E coverage: added `e2e/staff.spec.ts` (2026-11-02) — operator call/start/complete,
    walk-in Call Next, monitor keypad verification, customer/admin dashboard guard. Still
    missing: customer browse→book→cancel through the UI, scan/undo/no-show, password reset
    and account deletion. The staff run exposed and fixed a real walk-in bug: tickets with
    no `slot_start` were filtered out of the operator console, so checked-in walk-ins could
    never be called (`isOperatorVisibleTicket` now falls back to the creation day).
- [x] **I6 — Root Jest picks up backend vitest specs (fixed this month)**
  - `/backend/` added to root jest `testPathIgnorePatterns`, so `npm test` runs only client specs.
- [x] **I10 — Backend payments test env dependency (fixed)**
  - Pinned `AMERIA_TEST_OVERRIDE: 'false'` in `tests/vitest.config.ts` `env`; suite now
    deterministic (35 passed / 3 skipped) regardless of `backend/.env`.
  - `payments.test.ts` cleans its intents in `afterEach` (leaked pending intents could
    finalize against the wrong queue).
- [ ] **I7 — vPOS/Ameria sandbox (blocked)** — awaiting merchant activation from the bank; then 1–2 sandbox calls. Only the **subscription** checkout uses it now.
- [x] **I11 — Keep financial history on account deletion**
  - `tickets.user_id` and `payment_intents.user_id` were `ON DELETE CASCADE` → deleting an
    account removed paid tickets (even in other orgs' queues) and payment audit rows.
  - Now `ON DELETE SET NULL` (columns nullable, migration
    `20261028000000_financial_history_set_null.sql`, applied live + local); amounts/dates and
    the queue/org link stay, the operator ticket card renders `queue.deletedUser` when the
    user is gone. `attendance_registrations.user_id` already used this pattern.
  - Follow-ups handled: the reminder scheduler skips null-user tickets
    (`notifications.user_id` stays NOT NULL) and the payment callback refunds instead of
    finalizing when the account was deleted mid-checkout.
  - Regression: `backend/tests/account-deletion.test.ts` (paid ticket + intent survive with
    `user_id = null`; no reminder enqueued for a deleted account).
- [ ] **I8 — Token cleanup** — ~47 hardcoded colors remain (`'red'` errors, `#333` buttons/`#fff` labels in auth/operator screens, monitor console theme by design).
- [ ] **I9 — Styling system decision** — NativeWind installed but used in 2 files; either adopt (tailwind tokens mirroring `Colors`) or remove the dependency.
- [ ] **I12 — Timezone-aware aggregation (`queues.timezone`)**
  - Add `queues.timezone` (IANA, default `'UTC'`); value from location at creation
    (single-zone country, else lat/lng lookup; fallback UTC). Show country + tz on the queue card.
  - Analytics buckets each queue in its **own** tz; org charts sum by **local** day /
    hour-of-day, not absolute UTC (no `organizations.timezone`). Attendance-occurrence tz
    defaults to the queue tz (currently device tz).
  - Backend: replace the JS `toISOString()` bucketing in `routes/analytics.ts` with SQL
    (`created_at AT TIME ZONE q.timezone`). Exact queries to re-check at implementation time.
  - Related, separate: booking slots in `book.tsx` are built from device-local hours — same root cause.
- [x] **I13 — Knowledge-base content guard (nothing internal reaches the AI/Crisp)**
  - **Implemented 2026-11-02.** `prepareKnowledge` now runs every AI-bound field
    (`title`, `summary`, `keywords`, `prerequisites`, `steps`, `outcome`, `cautions`,
    explanation `questions`) through `aiContentIssues` after label binding and throws on
    external URLs (only `https://attnd.io` + `*.attnd.io` allowed), emails, IPv4/IPv6,
    repo paths, env-var names, credential-shaped tokens and backend-only provider names.
    Errors name the guide/field/category but never echo the matched value. Crisp/Ameria
    stay allowed as product-visible partners. Keep `sources`/`evidence` as internal
    metadata (never sent to the provider or Crisp). Regression: 2 tests in
    `scripts/support-knowledge.test.mjs`; `npm run knowledge:check` green on 26 guides.
  - **Original finding (audited 2026-11-01): no content guard existed.** `scripts/support-knowledge.mjs`
    validates schema, ids, source existence and review hashes only. Nothing rejects internal
    data in authored text (`title`/`summary`/`steps`/`cautions`/`questions`): internal host
    names/URLs, admin-only routes or behavior, env var names, emails, IPs, staff-only
    diagnostics. Confirmed by inspection: current `guides.json` text has no URLs, emails or
    paths, but the only thing stopping a future entry from leaking is the reviewer.
  - **What is already safe (do not regress):** `backend/src/lib/support-bot.ts` builds provider
    prompts from an explicit field map that omits `evidence`; `supportBotInfo` returns only
    `id`/`title`/`summary`; `renderGuide` picks `{id,title,locale,prerequisites,steps,outcome,
    cautions}`; `crispReplyText` renders text + resolved hrefs only. Visitor-side protection is
    `containsSupportSecret` (`support-intent.ts`) plus history filtering — it does NOT scan guide
    content. Internal metadata by design: `sources` in `guides.json` and `evidence` in
    `backend/src/shared/support-knowledge.generated.json` (repo-relative paths; shipped inside
    the backend image but never sent to the provider or Crisp).
  - **Decision:** `sources`/`evidence` stay in the backend bundle for review traceability;
    they are never included in provider prompts, `supportBotInfo` or Crisp replies.
- [x] **I14 — Mobile bottom tab navigation (user + owner)**
  - **Idea (2026-11-02):** on phones, expose the primary sections as a persistent bottom tab
    bar, the way native apps do. Today navigation is a stack plus the header menu and role
    dashboards, so the main destinations cost extra taps and are hard to discover.
  - **Proposed layout.** User: **Обзор** (current Browse), **Мои места** (tickets +
    registrations), **Оповещения** (reuse `/user/watches` — offers + watches, badge when an
    offer is live; no new page), **Аккаунт** (new hub replacing most of the gear menu).
    Owner: **Обзор** (`/owner` KPIs + org), **Очереди** (new list page extracted from the
    dashboard sections), **Аналитика** (`/owner/analytics`), **Ещё** (org, webhooks,
    operators/assignments, subscription, security, role switch).
  - **Do not put in tabs:** queue manage, assignments, webhooks, subscription, legal, admin —
    deep or destructive screens stay in stacks / the "More" hub. Operator and monitor stay out
    of v1 (kiosk/console); a later operator pair could be "My queues / Scan".
  - **Top bar:** keep it for context only — back, logo, location, language. On native the
    current in-content Browse | My Places row is replaced by the bottom bar (web keeps the
    current layout to protect SSG/hydration); the gear menu can stay on web and collapse into
    the Account/More tab on phones.
  - **Pick destinations, not every screen.** Only promote a function here if it is a top-level
    destination (e.g. "create queue" stays an action inside Dashboard, not a fifth tab).
    Attendance/operator check-in may warrant a dedicated tab where it is the main job.
  - **Constraints:** keep the web/static export unchanged (native-only tab bar, or a responsive
    variant without breaking SSG/hydration); role switching (consumer/owner/operator/monitor)
    must not leak tabs across trees; build hrefs with `lhref()` per call (never module-level);
    respect the bottom safe-area inset (screens under the tab bar need
    `edges={['left','right']}` and no double bottom padding); keep `headerShown:false` screens
    and the header menu for secondary actions; verify large-font and RTL; active-tab state and
    native back behavior must be sane and must not push the same route twice.
  - Acceptance: tab bar renders on the native user and owner trees with localized labels
    (en/es), active state, no duplicate history entries, web build unchanged, `tsc`/`eslint`/
    jest green.
  - **Implemented (2026-11-02).** User tabs are Explore, My places, Alerts, Account; owner
    tabs are Overview, Queues, Analytics, More. `pathWithoutLocale`/`tabScopeForPath` decide
    visibility, so detail/action screens keep the stack. New routes: `/my`, `/account`,
    `/owner/queues`, `/owner/more`; `AnalyticsReport` takes an `edges` prop for the tab root.
    Desktop web keeps the top navigation and the inline Browse | My places switch; the bar is
    native + mobile web only (`useMobileTabs`, SSG server snapshot = desktop). The Crisp web
    launcher is lifted above the bar via `html.has-bottom-tabs` CSS; the native support bubble
    gets the same offset. `BottomTabs` uses `replace`, so switching tabs does not stack history.
    Regression: `app-tabs.test.ts`, `bottom-tabs.test.tsx`, full client 985 green, `tsc`/`eslint`
    clean. Knowledge: `app-overview`, `app-roles`, `find-my-bookings`, `find-management-page`,
    `view-analytics`, `create-booking-or-event`, `manage-webhooks`, `support-history` reviewed.
    **Not verified on a native device yet** (large-font/RTL/back-gesture proof remains); web
    desktop and 390 px mobile were checked in Playwright. The unrelated in-flight attendance
    delivery changes keep `knowledge:check` red for two attendance guides + product review.

---

## J — Monetization (decided) + user-facing (B2C) ideas

**Decided model (current):**
- Paid queues are **informational only**: the customer sees the price and pays the organizer
  at the venue. The platform collects nothing per ticket → no chargebacks, no KYC, no payouts,
  no third-party APIs. `queues.is_paid` + `ticket_price` are display fields; booking never
  charges (implemented: `/api/tickets/book` accepts paid queues, `book.tsx` no longer calls
  payments, price shown as "pay at the venue").
- Platform revenue = **organization/account subscriptions only** (account-scoped, H1–H5).
- Frozen/unused for tickets: `/api/payments/initiate`, `/api/payments/mock-pay`, ticket
  refunds, `payouts`, commission fields in plans. Re-enable only if a payout model lands
  (sub-merchant / holdback — see Open decisions).
- Never sell: queue priority / "pay to skip the line" (that is splitting value with orgs).

**B2C service ideas (platform sells its own value, never splits money with orgs):**

- [x] **J1 — Smart reminders ("time to leave")** ★★★★★ / hard
  - **Implemented (booking offsets).** Backend scheduler (`backend/src/lib/reminders.ts`)
    scans active booking tickets and enqueues a reminder at each configured offset before
    `slot_start` (default 60/30/10 min); idempotent via `notifications.dedupe_key`; a
    single pass enqueues then dispatches.
  - `notifications` extended into an outbox (title, channel, status, dispatched_at,
    sent_error, dedupe_key); `device_tokens` added (Expo push token per install,
    backend-only RLS). `backend/src/lib/notify.ts` is the provider seam: `push` (Expo Push
    API) + SMS/WhatsApp no-op stubs. `POST/DELETE /api/device-tokens`.
  - Client: `expo-notifications`, `src/lib/push.ts` registers on sign-in / app restore,
    unregisters on sign-out; foreground handler in `_layout.tsx`.
  - Verified: 3 backend tests (offset selection, device route, idempotent enqueue +
    no-device → skipped); live smoke confirmed the backend reached the Expo Push API.
  - **Not done:** SMS/WhatsApp fallback (no-op until a paid provider is chosen);
    walk-in "you are #3, leave now" alerts (J3); the scheduler is in-process (a single
    backend instance) — revisit if the backend is ever scaled horizontally.
- [x] **J2 — Wait-time history → drift estimate** ★★★★★ / cheap *(retired; replaced by the live day-schedule forecast)*
  - **Scope correction:** the original "best time to come" idea assumed **walk-in** queues. The
    product has no walk-in mode (only scheduled booking + attendance), so a customer holds a
    fixed slot and a "come later" suggestion is wrong. It became a subscriber **drift line**
    (`avgServiceSeconds` from a 90-day history), which showed misleading numbers on thin data —
    **the historical lib (`backend/src/lib/forecast.ts`), the `GET /api/queues/:id/forecast`
    route, the card and the `forecast` mode flag were deleted.** Do not resurrect them.
  - **What replaced it:** a **live slot-delay forecast for the selected day**, computed on the
    client (`src/lib/schedule-delay.ts`) from an anonymized snapshot of the service's open
    bookings (`GET /api/queues/:id/day-schedule`, `backend/src/lib/schedule.ts`), rendered as
    per-slot dots + a colored label in the booking time step. No history, no statistics, no
    subscription gate, no migrations.
  - `queues.timezone` (IANA, migration `20260901000000`) stays.
  - Product split landed here: `subscription_plans.kind ('owner'|'consumer')`,
    `account_subscriptions` PK `(owner_id, kind)`, boolean `features` gates
    (`forecast_basic`, `forecast_personal`, …) with display strings in `feature_list`
    (migration `20260901000100`). Entitlements: `backend/src/lib/entitlements.ts`. The forecast
    flags are now unused (the delay indicator is free); the plan display strings still mention
    the retired feature.
  - **Still open:** the estimate is a model over expected durations, not a reservation; per-operator
    service times and operator↔booking assignment remain unimplemented.
- [x] **J3 — "Slot freed" alerts + subscriber range picker** ★★★★☆ / medium
  - **Implemented.** Consumer subscribers (`freed_slots`, `freed_slots_auto`) set a watch: a
    contiguous range of slot instants they would accept. When a booked slot is given up the
    server opens a FIFO cascade of offers; a pending offer holds the slot (normal bookings get
    `slot_reserved`), decline/expiry promotes the next watcher, and if all decline the slot
    unlocks. `auto_apply` claims on the user's behalf. Claiming with an existing ticket **swaps**
    it to the freed slot; the old spot then frees and is re-drawn to the next subscriber.
  - **DB** (`20260905000000_freed_slots.sql`, applied live): `slot_watches` (one active range per
    queue+user, FIFO by `created_at`), `slot_offers` (partial unique index = one pending offer per
    slot), `slot_releases` outbox written by the `tickets_release_slot` trigger, which also
    `pg_notify`s `arrivio_slot_freed` for instant handling. All backend-only (RLS on, no policies).
  - **Backend** `src/lib/freedSlots.ts`: occupancy, density (`users applied / selected slots`),
    save/deactivate watch, `promoteNextLocked` cascade (entitlement-aware), atomic claim/decline
    (`pg_advisory_xact_lock` + `for update`), `runFreedSlotPass` (releases + expiry), scheduler
    started in `server.ts` (30s safety net + instant pg_notify listener). `src/routes/freed-slots.ts`
    exposes watch/occupancy/density/offers/claim/decline. `bookTicketTx` gained the reservation
    guard.
  - **Client**: `src/lib/api/freed-slots.ts`, `src/components/slot-range-picker.tsx` (grid with
    two draggable corner handles; taken slots greyed live), screen
    `src/app/(app)/user/queues/[id]/watch.tsx`, entry points on the booking time step and the queue
    page. WS transport extracted to `src/hooks/use-queue-realtime.ts`; the picker re-reads
    occupancy + offers on every ticket signal.
  - **Verified**: `backend/tests/freed-slots.test.ts` (5) — gate, density, FIFO cascade + reserve +
    unlock, swap-on-claim, auto-apply; suite 52 passed / 3 skipped. tsc, eslint, jest clean. Live
    Playwright: grid + handles, density recalc, save persisted, cancel → instant offer → claim →
    ticket moved + watch fulfilled.
  - **Not done:** density uses live watchers, not the `forecast.ts` `buckets` hourly load (buckets
    kept, still unused); the watch is not itself a reservation; per-operator service times still
    open (J2 note).
  - **Follow-up (same session) — calendar horizon + in-flow pickers.** The booking date step no
    longer hard-codes 14 days: owners choose a `queues.calendar_horizon` (`month` 30d / `quarter`
    90d / `year` 365d) in the create wizard and the manage screen (migration
    `20260906000000_queue_calendar_horizon.sql`, applied live). The date step is a **calendar grid**
    (weekday columns, one row per week, day-of-month cells, a faint month-name watermark centred
    across each month's rows) and the time step a single-day **slot** grid, each with an
    adaptive CTA — a free cell in the selected range shows "Select this day" / "Book HH:MM" (first
    free cell); an all-locked range shows "Save alert", which saves the watch inline (403 →
    subscription CTA) and relies on the existing freed-slot notify. `POST
    /api/queues/:id/day-occupancy` feeds the day cells so a year-long horizon stays one query.
  - **Follow-up 2 (this session) — one watch screen + slimmer alerts menu.** `/watch` is now a
    single page with two states: **claim** (single-cell picker; Remove / Edit / Claim) and
    **edit** (range picker with both handles; Remove / Update); a fresh service with no alert
    opens the editor. Editing a range no longer regressed to a single cell, and the grid extends
    to cover an existing alert so re-saving can't silently shrink it. The alerts list dropped its
    separate "Open offers" card (offers are claimed inside the watch page); each alert row is
    **View** (claim page) / **Remove**. CTA labels shortened (Remove / Update / Claim).
- [x] **J4 — Pro users (assistants, drivers, agents)** ★★★★★ / high
  - **Implemented (first slice).** A new consumer tier **Pro** (`consumer_pro`, $9.99) lets
    a subscriber keep a private **client list** and **book on their behalf**. The booking
    still belongs to the account (`tickets.user_id` = the pro); the client is a nullable
    reference plus an off-platform **"paid / not paid"** note the pro toggles.
  - **DB** (`20261010000000_pro_clients.sql`, applied live): `clients` (owner_id → profiles,
    name/phone/email/note; RLS on, no policies = backend-only), `tickets.client_id`
    (`on delete set null`) + `tickets.client_paid`, partial index
    `tickets_active_client_idx`, and the `consumer_pro` plan seed (feature flags
    `clients` + `client_export`). The plan's `feature_list` repeats the Personal items so
    the subscription screen's union checklist marks them on this tier too.
  - **Backend**: `src/routes/clients.ts` — CRUD (`GET/POST/PATCH/DELETE /api/clients`),
    detail (`GET /api/clients/:id` = client + their bookings), and a bookings CSV
    (`GET /api/clients/export`, `text/csv`). Every route is gated on the Pro feature
    (403 `upgrade_required`). `POST /api/tickets/book` accepts `clientId` (feature + client
    ownership checked before the queue lookup); `bookTicketTx`'s double-book guard is now
    **per (user, client)** so a pro may hold one active ticket per client *and* one for
    themselves. `POST /api/tickets/:id/client-paid` (ticket owner only) flips the note.
    Reminders include the client name when the ticket is a client booking.
  - **Client**: `src/lib/api/clients.ts`; Pro workspace screens `src/app/(app)/user/clients.tsx`
    (list + inline add + CSV export) and `.../clients/[id].tsx` (edit + bookings + paid
    toggle + delete); a "Clients" entry in the consumer header menu; a **"Booking for"**
    selector on the booking time step (`book.tsx`) shown only to Pro accounts; the My-tab
    ticket card labels client bookings. CSV download on web / share sheet on native
    (`src/lib/export.ts`, no new deps).
  - **Verified**: `backend/tests/pro-clients.test.ts` (7) — gate, CRUD, book-for-client,
    per-client double-book, foreign-client rejection, paid toggle authz, detail + CSV
    export. Suite 87 passed / 3 skipped. tsc (client+backend), eslint, jest clean. Live
    Playwright: add client → book for them (ticket got `client_id`) → mark paid
    (`client_paid=true`); subscription page renders all three consumer tiers.
  - **Not done:** client-facing reminders (the pro, not the client, is notified); export is
    bookings-only; no client-side aggregation/dashboard. `clients` reads go through the
    backend (not PostgREST), so the My-tab names are fetched separately.
- [x] **J5 — "All my places" panel** ★★★☆☆ / cheap — one list of active queues/bookings;
  strengthens J1/J3, not a product on its own.
  - **Implemented.** Merged the "My" and "Alerts" home tabs into one **My Places** tab. New
    aggregate `GET /api/me/places` (`backend/src/lib/places.ts`) unifies the account's booking
    tickets, upcoming attendance registrations and freed-slot watches into one ordered,
    typed list; identity is never merged (a booking and a watch at the same queue are two
    entries). Entries carry `kind`, raw `status`, `archived`, `reminder`, any live `offer`
    and up to two contextually chosen `actions`.
  - **Ordering:** live offers first (soonest deadline), then upcoming bookings/events by time,
    then watches without a fixed slot; archived bookings/registrations are flagged and pushed
    to the tail (shown behind a "Show past" toggle).
  - **Client:** `src/components/my-places.tsx` (filters All/Bookings/Events/Alerts, inline
    claim / cancel / manage / remove, offer countdown, loading/empty/error/refresh, 10s poll
    while focused); renders inside the existing home route (no new navigation layer). Reuses
    the existing action APIs (`cancelTicket`, `cancelAttendanceRegistration`, `claimFreedSlot`,
    `removeSlotWatch`). Past bookings/registrations stay reachable; the standalone Alerts
    screen + header entry remain.
  - **Tests:** `backend/tests/places.test.ts` (3) + `src/__tests__/my-places.test.tsx` (4).
    Client 123 / backend 219 green; tsc + eslint clean.
  - **Not done:** watch queue names use the source locale (unchanged from the Alerts screen) —
    a localized watch read was left out of scope.
- [ ] **J9 — Subscription promise & clarity audit** ★★★★★ / medium
  - Review **every** plan row (`subscription_plans`: consumer free/premium/pro, owner free/premium)
    end to end: what each `feature_list` line *promises*, whether that promise is **true** in the
    code today (feature flag enforced? gated path exists? works on native + web?), and how well it
    is presented/explained on the subscription screen, the features page and the legal
    subscriptions page (en + es).
  - Known suspects to confirm, not assume: retired feature copy (`forecast_basic` /
    `forecast_personal` "Personal forecast windows" — the drift line is gone, the live slot-delay
    dots are free and ungated), the docs statement "Current subscriptions do not grant access"
    (`docs/DEPLOYMENT.md`), commission wording that only applies if ticket payments exist, and the
    union checklist that repeats Personal items on Pro.
  - Deliverable: one matrix (plan × advertised feature → enforceable? gate location → verdict
    true / overstated / dead), then fix or remove every untrue line, rewrite the copy so each tier
    says plainly what it unlocks and what it does not, and add/extend a regression test that pins
    each advertised feature to a real entitlement check.
- **J6 — Account-wide entitlement** (not a feature to sell): premium applies to the *person*
  everywhere, which is exactly why the subscription is account-scoped, not per queue.
- Free (do not sell): personal archive/receipts (J7), family profiles (J8) — they improve
  retention, but charging for them is not worth the friction.

_Order: J2 done → J1 done → J3 done → J4 done → J5 done._

---

## Branding & premium surface (done)

- [x] **K1 — attnd.io logo + app/brand assets**
  - Vector `AttndioLogo` (gradient header mark); icon / splash / favicon / PWA / Apple-touch /
    notification set regenerated from the logo and wired into `app.json`; every Expo default
    branding asset removed (native splash overlay now shows the attnd.io mark).
- [x] **K2 — Premium accent + primitives**
  - `theme.premium` (amber, light/dark) + `theme.premiumSoft`; `PremiumButton` / `PremiumLabel`
    in `src/components/premium.tsx`, applied to the subscription page, the freed-slot entry/CTA
    and the forecast drift label.
- [x] **K3 — Features info page**
  - `src/app/(app)/account/features.tsx` describes what the Personal (consumer) and Business
    (owner) plans include; reached from the mark on any premium button/label.
- [x] **K4 — Web availability polish**
  - Booking / freed-slot grids stay locked until availability lands (no optimistic open cells);
    nav progress bar for in-flight requests.

---

## Home discovery, events & covers (done)

Plan: `DISCOVERY_PLAN.md`. Locked decisions: unified categories (relabel + sports/hobbies/
business/community; stored values stable), two-section Browse (Happening soon + Book nearby),
cover image upload now, My-tab merge, featured placement prepared with **no UI trace**.

Outcome (2026-10-09): shipped and verified live (Playwright): categories, home feed with both
sections, event cover page + RSVP, My-tab merge, cover upload end-to-end, category segments.
Client 31 tests / 10 suites; backend 79 passed / 3 skipped.

Post-review fixes (same day): stale-response guard on feed segment switches; cancel handlers
surface errors instead of swallowing them; category page keeps the old `noOrgs` empty state
when both sides are empty; event page uses the header-safe `SafeAreaView` edges; attendance
queries now LEFT JOIN organizations so **direct-link (org-less) events work end-to-end**
(public page, RSVP, My) while the feed still requires a confirmed org. New tests: paused-queue
exclusion and org-less end-to-end (`discovery.test.ts` now 6).

- [x] **L1** — DB: `queues.cover_image_url` + `featured_until`; storage bucket `queue-covers`
  (public read, owner-folder writes); types hand-updated (see plan deviations).
- [x] **L2** — Categories relabel + 4 new values (i18n en/es); no value migration.
- [x] **L3** — Cover upload: `expo-image-picker` + `expo-image-manipulator` + picker component
  in create wizard + manage screen; app.json photos permission.
- [x] **L4** — Backend: public `GET /api/attendance/occurrences` feed (category/city/from/to,
  featured-first ordering placeholder) + `GET /api/attendance/my-registrations`; integration tests.
- [x] **L5** — Home Browse: category chips + Happening soon (Today/Weekend/Upcoming) +
  Book nearby; `EventCard` / `ServiceCard` / `SegmentedControl`.
- [x] **L6** — Category page `[Bookings | Events]` segments (hidden when one side is empty).
- [x] **L7** — Event page redesign (cover hero + padded title block; same route/params).
- [x] **L8** — My tab merge (tickets + registrations, Upcoming/Past).
- [x] **L9** — Featured placement prep: column + feed ordering + code comments only; no UI.
  Future (documented in plan §10): owner-premium `featured_discovery` sets `featured_until`.

**Root-cause fix found during live verification:** supabase-js never held a GoTrue session —
GoTrue 500s `/auth/v1/user` for backend-signed JWTs, so `auth.setSession` discards the session
and every PostgREST write silently ran as anon (owner saves failed with 406). `src/lib/supabase.ts`
now injects `attndio.auth-token` via a `global.fetch` wrapper; `seedSupabaseSession` removed from
`contexts/auth.tsx`. Do not reintroduce `supabase.auth.setSession` for auth.

**Also fixed:** stale `session-fixes` activation-guard test (pauses the queue first — the
20261008 migration guards only the →`active` transition).

**Live demo seed (dev DB):** owner `discovery-live-*@arrivio.test` (testpass123) with queue
"Live Jazz Night" (+ occurrence + uploaded cover) and "Fresh Cuts Barbershop".

### Home discovery — backlog

- [ ] **Reconsider "Book nearby"** — the service-tiles section may be removed and replaced
  with something more engaging (plausibly another **events-led** block rather than service
  tiles). Undecided; keep as-is until a replacement is designed. Service tiles were widened
  meanwhile so their text fits.

---

## Next up

Model/creation/monetization work is done (F1–F5, G1–G5, H1–H5; ticket money removed), and
the public SEO surface is done too (see §K/§L). Remaining is product work, hosting and hygiene.

- **SEO / public site — biggest remaining chunk (§L):** pick hosting (Cloudflare Pages Free
  is the documented choice; deployment/SPA-fallback contract is in `docs/DEPLOYMENT.md`),
  then Google Search Console verify + submit the sitemap; fill the Apple Team ID + Play App
  Signing SHA-256 for deep links; add the `.well-known` Content-Type header for the host;
  then `SearchAction`, `ImageObject` dimensions, `priceRange`/`sameAs`, ShareRow on
  queue/org pages, native share sheet, event QR.
- **Money model (blocked on the bank, I7):** ask Ameria about **sub-merchants / marketplace
  split payments** and **mass payouts / Visa Direct**. That single answer decides whether we
  ever re-enable ticket payments (split at sale, org refunds itself — recommended) or keep
  the current "pay at the venue" model forever.
- **Product (B2C monetization):** J1–J5 done ("My places" panel shipped).
- **Calendar (backlog, not started):** proposal in `CALENDAR_PLAN.md`, tasks in §M.
  Order: native `/calendar` page (M1) → add-to-calendar (M2) → ICS feeds (M3) → optional
  Google OAuth sync (M4). attnd.io stays the source of truth; external calendars are mirrors.
- **Attendance (§N):** release proof → durable guest/account notices and attendance reminders;
  then waitlist claim windows, the small owner page builder, custom questions, fuller series
  management and native offline entry. The builder can follow release proof independently of
  forms/series work. See `ATTENDANCE_MODE_PLAN.md` for competitive evidence and sequencing.
- **Cheap wins / hygiene:** I8 (hardcoded colors), I9
  (NativeWind decision), I12 (timezone-aware analytics). I11 done; I5: legacy `categories`
  dropped and `pending`→`waiting` confirmed done — header unification + e2e gaps remain.
  G6/G8/G9 done (account-scoped analytics, listing-only visibility contract, short queue alias).
  Email is wired end-to-end (Resend); verify the sending domain before production.
- **J1 activation:** `PUSH_PROVIDER` defaults to `noop`; set it to `expo` in `backend/.env`
  to deliver real reminders (done locally). SMS/WhatsApp remain no-op until a provider is
  chosen. Android push needs `google-services.json` (gitignored; supplied via the
  `GOOGLE_SERVICES_JSON` EAS **file** env var read by `app.config.js`) and the FCM V1
  service-account key uploaded to EAS.
- **Public surface:** the public tree (`src/app/[locale]/**`) is now genuinely anonymous
  (AGENTS.md → Conventions), so the old "no anonymous route yet" caveat no longer applies to
  the SEO pages. Booking/watch are action pages and are `noindex`.

## O — Launch readiness (production go-live)

**Detailed, session-sized specs: [`docs/LAUNCH_READINESS_TASKS.md`](./docs/LAUNCH_READINESS_TASKS.md).**
Do one task per session; do not combine. Product backlog stays in §F–N above.

- [ ] **O1 — Public origin, DNS, TLS, email DNS.** `attnd.io` is NXDOMAIN today.
- [ ] **O2 — Production Supabase project + data plane.** All 64 migrations,
  `supabase/local/extras.sql`, buckets, reference data, first admin.
- [ ] **O3 — Clean-room migration replay + tenant/RLS proof.** Local history is
  46 recorded vs 64 files; prove from empty twice on a scratch project.
- [ ] **O4 — Production env + fail-closed guards.** No `.env.local`, no
  localhost/Tailscale API, no `mock` payment; fail the build/startup instead.
- [ ] **O5 — Backend production hosting.** Docker, HTTPS, WebSocket, session-mode
  DB, health, graceful shutdown, proxy timeouts, runbook.
- [ ] **O6 — Scheduler/worker deployment mode.** One replica or leader lock;
  reminders/freed slots/attendance/AI/editorial must not duplicate.
- [ ] **O7 — Payment availability + mock guard.** Production cannot use mock;
  clear "not available yet" UI; free-only or live Ameria decision.
- [ ] **O8 — Transactional email production.** Verify Resend domain, disable
  sandbox fallback, test all templates to real recipients.
- [ ] **O9 — Legal pages + store links.** Privacy, terms, cookies, support,
  linked from signup/auth/footer and store listings. *In-app pages, links,
  SSG/sitemap and the fact-check sheet (`docs/LEGAL_REVIEW.md`) are implemented;
  human legal review, final entity/contact values and store URLs remain.*
- [ ] **O10 — Account lifecycle.** Self-service deletion, password reset/change,
  signup consent, store reviewer notes. *API, screens and regression tests are
  implemented; real-inbox reset depends on O8 and owner-deletion consequences
  need product sign-off.*
- [ ] **O11 — Auth/API security hardening.** App layer done: sliding-window
  limits (login/signup/reset/invite/RSVP), strict CORS allowlist, security
  headers (API + `dist/_headers`), `TRUST_PROXY`/body limits, hashed failed-login
  audit. Remaining: the Cloudflare Free profile (one 10 s edge rule, Free Managed
  Ruleset, zone-wide BFM off), venue/mobile/callback proof and deployed-host scan;
  shared app counters are required before horizontal scaling.
- [ ] **O12 — Observability, backups, restore drill.** Sentry + uptime/cron
  monitoring (Free HTTP baseline: 5 min), Supabase alerts, daily DB + separate
  Storage backups, explicit PITR/RPO decision, tested restore with the encryption key.
- [ ] **O13 — CI: manual first, then minimal automation.** PR checks, main build
  artifact, manual deploy; full backend integration nightly/manual.
- [ ] **O14 — Web hosting + static/SEO contract.** Cloudflare Pages/alternative,
  production `dist`, shell/redirects/`_headers`, GSC/Bing sitemap; Free quota/file
  checks and opt-in hourly reconciliation with push/manual/dispatch publication.
- [~] **O15 — Deep links + `.well-known` production proof.** Local prep done:
  `public/_headers`, `verify:deep-links`, tests. Still blocked on the real Apple
  Team ID, Play app-signing SHA-256, live validators and device handoff.
- [x] **O16 — Expo SDK 57 tooling upgrade.** Patches only, `expo-asset`,
  RN 0.86.3, `expo-doctor` 21/21. *Dependency/config scope done; native device
  boot remains in O17.*
- [ ] **O17 — Native production build/device/store.** EAS build, push/camera/
  maps/printing/deep-link matrix, store listings.
- [ ] **O18 — E2E expansion.** Booking→cancel, operator, monitor, admin guards,
  payment/reset/deletion flows.
- [x] **O19 — PWA de-scope.** Removed installable-PWA claims; no manifest/service
  worker.
- [ ] **O20 — First admin bootstrap + production smoke + support config.**
  Admin SQL, smoke script, Crisp production env, knowledge publish.

## Open decisions summary

1. ~~Editing a confirmed org → re-review?~~ **Decided:** confirmed stays confirmed on edit.
2. How admins are created / who confirms orgs. — currently manual (`is_admin` in SQL). (F4)
3. ~~Pending orgs: direct-link reachable or hidden?~~ **Decided:** reachable by link, never listed.
4. ~~Org delete policy~~ **Decided:** never deleted standalone; only with the account (F6).
5. ~~`queues.organization_id` FK on delete~~ **Decided:** `on delete set null`.
6. ~~Explicit `visibility` column vs derive from org~~ **Decided:** explicit `visibility` column.
7. ~~Paid queues / payouts~~ **Decided:** platform takes no ticket money; paid = informational
   flag; revenue is account subscriptions only. Payout model deferred to the bank answer (§J).
8. ~~Unlisted = not-listed-only vs truly private.~~ **Decided:** listing-only — direct links
   and short aliases stay readable for active queues; visibility only hides listings/SEO. (G8)
9. ~~Short public queue id (`q-xxxx`) vs UUID.~~ **Decided:** both — UUID is canonical,
   `queues.public_code` is an immutable short alias for share/QR links. (G9)
10. ~~Canonical `plan_id` vs `tier` storage.~~ **Decided:** `plan_id` is canonical; `tier` dropped
    (H7). Product split via `subscription_plans.kind`; capability gates via `features` booleans.
11. ~~Owner vs consumer subscription storage~~ **Decided:** one table,
    `account_subscriptions` PK `(owner_id, kind)`, separated by `kind` — not a second table.
12. ~~Freed-slot fairness~~ **Decided:** FIFO by subscription time + claim window + cascade;
    "auto-apply" opt-in. (J3)
13. Calendar read model: backend aggregation endpoint vs client fan-out — recommended
    backend (`CALENDAR_PLAN.md` §5.1). Decide at M1.
14. Personal ICS feed token: nullable `profiles.calendar_feed_token` vs stateless signed
    token; rotation policy. (`CALENDAR_PLAN.md` §6.2, §10.2)
15. Organization follow/subscribe model: build or not — new concept, needs a privacy
    decision before it gets a table. (`CALENDAR_PLAN.md` §11)
16. Google Calendar OAuth tier: build ever? Premium-gated or free convenience? Decides
    whether the verification budget is on the roadmap. (`CALENDAR_PLAN.md` §6.3, §10.4)

## K — i18n & SEO follow-ups (all done)

Shipped in the multilingual-SEO sessions; architecture + invariants in AGENTS.md →
"Web SEO export, runtime UI localization & hosting", per-phase status in
`docs/i18n-seo-implementation-plan.md` §0.

- [x] **K1 — AI translation of UI locale files.** The backend translates the English
  locale file into the selected languages via a replaceable AI provider; the admin picks
  languages and **publishes** them (`language_resources` in PG → public `locales` Storage
  bucket as `manifest.json` + versioned `<code>.<version>.json`), which the app loads at
  runtime and the static export fetches at build time. Routes:
  `/api/admin/language-resources/:code`, `/publish`, `/publish-all`.
- [x] **K2 — Org address parity with queue.** The org editor uses the same structured
  address + map as the queue (country/city pickers, geocode "use this location") and the
  fields are translatable.
- [x] **K3 — "Use this location" fills the current content language AND English.** Single
  button; the structured fields are written for the current language and for English.
- [x] **K4 — De-duplicate default-language text fields.** On edit screens the canonical
  `name`/`description`/`address` fields are no longer shown next to the TranslationEditor,
  which owns text (the create flow still needs `name`). See the comments in
  `src/components/org-form.tsx` and `owner/queues/[id]/manage.tsx`.
- [x] **K5 — Worldwide "most-attended events"** section on the home page
  (`home.mostAttended`) — the public occurrences feed without a city filter, ordered by
  registration count.
- [x] **K6 — Org address block redesign.** The translatable address block has the same
  language dropdown as name/description; "Use this location" switches the editor to
  English and fills the structured fields (extra `organization_translations` columns); org
  no longer has a standalone `address` column (done: `ccc8bbf`).
- [x] **K7 — Entity-content AI translate + shared AI layer.** Org/queue text translates from
  the canonical/default locale through the shared AI job queue (`ai_jobs` + backend worker,
  instant `pg_notify` kick, retries, provider fallback across free OpenAI-compatible
  endpoints). Editor AI is **draft-only**: it translates the current (unsaved) canonical
  fields and fills the target language's local draft; nothing persists until Save, which is
  one **atomic batch** carrying each generated locale's `aiJobId` so the backend stamps the
  AI origin. Per-row state (`ai_translated_at`, `ai_model`, `ai_content_hash`,
  `manual_edited_at`) drives the simple `ai` | `manual` | `empty` status; an identical save
  is a no-op. Freshness tracking was removed by design (`field_hashes` dropped,
  migration `20261026000000`). Weekly quota per account (`AI_ENTITY_TRANSLATE_WEEKLY_LIMIT`,
  off in dev/test). K1's `/api/admin/translate-locales` runs through the same queue and
  returns `{ jobId }` (poll `GET /api/ai/jobs/:id`).
  **Left (editor follow-ups):** bulk "generate all missing languages" in one action; optional
  per-row progress in the picker (today the whole block locks per generation); no draft
  recovery after reload (accepted).
- [x] **K8 — Translations-only content model.** The canonical org/queue text columns are gone;
  every locale (the source one included) is a `*_translations` row and `default_locale` marks
  the translation source/fallback. Reads use `organizations_with_content`/`queues_with_content`
  views, queue creation moved to `POST /api/queues` (atomic queue + source row), and
  `localizeByName(translations, locale, defaultLocale)` resolves per-field with source fallback.
  Migration `20261027000000_translations_only_content.sql` (applied live + local). See AGENTS.md
  "Translations-only content model".
  **Follow-up:** feeds/lists now resolve per locale too — the views expose all translation rows
  as JSON (`20261027000100_entity_translations_in_views.sql`), the attendance feed takes `locale`,
  client reads map through `src/lib/entity-content.ts`, and SSG discovery caches are per locale
  (the home feed rendered the source language before this).

## L — SEO & share ideas (leftovers only)

Context: the SSG export, per-language sitemaps (lastmod + images), rich JSON-LD, brand OG
fallback, runtime UI localization and social share row landed in the multilingual-SEO sessions
(see AGENTS.md → "Web SEO export, runtime UI localization & hosting").

**Discovery / indexing**
- ~~**Real `<a href>` internal links**~~ **Done.** Every indexable page type now ships real anchors
  (verified in `dist/`): home 39, `/browse` 14 (category list), category → org cards, org list →
  queue cards, `/org/<id>` → its queues + browse, queue → org + category, event title → its queue,
  `/features` → both plan pages, plan page → hub + the other plan. `PublicShell` gained
  `titleHref`. **Gotcha:** the **SSG preview branch** (`if (!entity && publicEntity)`) is what is
  written into the exported HTML — links must live there, not only in the interactive branch.
- **`SearchAction`** (sitelinks search box) — needs a public search page.
- ~~**`FAQPage`** on `/features`~~ **Done.** Four Q&A (`features.faq.*`, en + es) are rendered on
  the page **and** emitted as FAQPage JSON-LD — the markup must match visible content or Google
  ignores it. `generateSeo`'s `static` entity takes an optional `faq` array.
- ~~**`openingHoursSpecification`**~~ **Done.** `working_hours` added to the public queue select;
  `openingHours()` maps `Record<'mon'..'sun', { enabled, start, end }>` (the `overrides` key is
  ignored, disabled days and malformed times are dropped) to `OpeningHoursSpecification`. Emitted
  as **`hoursAvailable`** on the queue's `Service` — schema.org allows
  `openingHoursSpecification` only on `Place`, while `hoursAvailable` is `Service`'s own property —
  and as `openingHoursSpecification` on the event's `Place` location. Live: 16/72 queues have
  hours set; the rest emit nothing.
- ~~**`ImageObject` width/height**~~ **Done.** Queue and event structured data now use the same
  1200×630 Supabase `render/image` crop as `og:image` (emitted only when Storage produced it, so
  an external cover keeps its own URL and no declared size), and the nodes carry
  `width`/`height`. The brand card nodes (WebPage `primaryImageOfPage`, WebSite publisher logo)
  declare the real 1200×630 asset size too. `OG_IMAGE_SIZE` lives in
  `src/lib/images/variants.ts` so generator and JSON-LD cannot drift.
- **`priceRange`** on orgs/services; **`sameAs`** social profiles (need fields).
- **Google Search Console**: verify the domain, submit `sitemap.xml`, validate with the Rich
  Results Test. **Prerequisite done:** `build:web` now refuses to export with a localhost/missing
  `EXPO_PUBLIC_SITE_URL` (it was baking `http://localhost:8081` into canonical/og:url/hreflang/
  sitemap/robots — 757 occurrences), so a production export must be built with the real origin
  (`SEO_ALLOW_DEV_SITE_URL=1` is the local-preview opt-out). The SSG + app-shell deployment
  contract is documented in `docs/DEPLOYMENT.md`; publishing and SEO deployment are
  intentionally separate until the future CI/deploy hook is configured. Still needs hosting
  + the live domain. Admin language enable/disable/unpublish now refresh the runtime manifest;
  SEO still requires a rebuild/deploy. Automatic entity-triggered rebuilds and the publish→CI
  hook remain future work.

**Social sharing**
- ~~**Preview cards for chat apps**~~ **Done.** Every page emits
  `og:title/description/url/type/site_name/image` — the cover through Supabase's `render/image`
  endpoint (cropped to 1200×630, CDN-cached) or the brand card (`public/og-default.png`, a real
  1200×630 asset) — plus `og:image:width/height` **only when the size is known** (brand card, or a
  Storage-resized cover; an external cover URL keeps its own unknown size) and
  `twitter:card: summary_large_image`. WhatsApp/Telegram cache previews, so a replaced cover needs
  a re-scrape before it shows.
- ~~**ShareRow on queue and org pages**~~ **Done.** The same card used by events now renders on
  the loaded queue page (next to the booking/ticket block) and on the organization page (after
  the FAQ/discovery block). The org page is prerendered, so the share card is in the SSG HTML;
  the queue SSG preview branch stays link-only because the interactive page replaces it once
  data loads.
- ~~**Native system share sheet**~~ **Done.** `ShareRow` gained a native-only "More…" chip using
  React Native's `Share.share({ message, url, title })`, covering networks without a share-URL
  intent (Instagram, TikTok). Web never renders it (`Platform.OS` check), so SSG/hydration match.
- ~~**Event QR**~~ **Done.** The event page's Share block has a "Show event QR" toggle that renders
  the public event URL through `QRCodeDisplay` for printed posters / at-venue sharing. The
  existing post-RSVP check-in QR is unchanged.

**Deep links (started)**
- `app.json` has iOS `associatedDomains` (`applinks:attnd.io`) and Android `intentFilters`
  (autoVerify, host `attnd.io`); the verification files live in `public/.well-known/`
  (`assetlinks.json`, `apple-app-site-association`) and are copied into `dist/` on export.
- **Fill in before it works**: the Apple **Team ID** in `apple-app-site-association`, and the
  **Play App Signing** SHA-256 in `assetlinks.json` (currently the EAS *development* keystore's
  fingerprint). Verify with Apple's AASA validator and Google's assetlinks tester. Requires a new
  native build (config change).
- **Content-Type caveat:** `assetlinks.json` is fine (`.json`), but `apple-app-site-association`
  has no extension and Apple requires it served as `application/json`. Cloudflare Pages (the
  planned host) would serve it as `application/octet-stream` — add a `public/_headers` entry
  (`/.well-known/apple-app-site-association` → `Content-Type: application/json`) when hosting is
  chosen. Other hosts may need the equivalent.
- **Email links:** transactional email URLs must use the public https origin
  (`APP_WEB_URL=https://attnd.io`) once hosting is live, so iOS Universal Links / Android App
  Links open the installed app and fall back to the web page otherwise. Until then dev uses the
  Tailscale web origin (`http://pc.tail45dfdb.ts.net:8081`). Do not put `attndio://` in email —
  mail clients do not reliably make custom schemes clickable. Every link must stay on the verified
  host and point at a route the app handles.

**Known limitations / deliberate calls**
- `going_count` is trigger-maintained on `attendance_registrations`; the trigger recomputes only
  the row's own occurrence, so an `UPDATE ... SET occurrence_id` (manual SQL — no app path does
  this) would leave the old occurrence stale.
- Structured data `image` now uses the same **Supabase `render/image` 1200×630 crop** as
  `og:image`, with declared `width`/`height`. External covers stay unmodified (their actual size
  is unknown, so no dimensions are claimed). Schema image search gets a predictable crop instead
  of an arbitrary original.

---

## M — attnd.io Calendar (backlog — plan: `CALENDAR_PLAN.md`)

Proposal doc holds the vision, architecture findings, data model, external tiers, risks and
open decisions. **Nothing started: no code, no migrations, no dependencies.** attnd.io owns
the calendar and stays the source of truth; external calendars are optional mirrors.

- [ ] **M1 — Native calendar MVP (C1)** — plan §5, §8.
  - Backend `GET /api/calendar/items` read model: window params + kinds filter + locale;
    sources = `tickets` (+ queue content/tz), `attendance_registrations`×`attendance_occurrences`,
    `slot_watches`/`slot_offers` (deadline items), pending `notifications`, public discovery feed.
  - Client `/calendar` page: month + agenda (week view deferred), kind filters, kind-distinct
    styling, entries deep-link into existing screens; actions call existing routes only
    (cancel/postpone/claim/decline/manage watch/RSVP). Upcoming/Past partition at load
    (React Compiler purity rule).
  - Home "Upcoming" strip + header menu entry; i18n en/es.
  - **Zero migrations expected.** Absorb timezone correctness (I12 + occurrence-tz) for
    anything rendering across queues.
  - Acceptance: range query returns only the caller's items + pure-public layer; item
    timezone renders in the entity's tz; existing mutation routes are reused unchanged.
- [ ] **M2 — Add-to-calendar (C2)** — plan §6.1.
  - Google TEMPLATE deep link; single-item `.ics` download route; native device calendar
    (`expo-calendar` — new dep, decide §10.10 of the plan); surfaces: booking confirmation,
    ticket detail, event page, registration confirmation; optionally attach `.ics` to the
    existing confirmation emails.
  - No OAuth.
- [ ] **M3 — ICS subscription feeds (C3)** — plan §6.2.
  - Personal (capability token) / org / city / country feeds; `ETag` + `Cache-Control` +
    window and size caps; stable UIDs; UTC instants; localized `X-WR-CALNAME`; token reset.
  - Extend `listOccurrences` with a country filter (missing today); feeds reuse discovery
    visibility rules; **no PII in public feeds**.
  - First migration: feed token storage (see open decision 14).
- [ ] **M4 — Google Calendar OAuth sync (optional, C4)** — plan §6.3.
  - Dedicated secondary calendar (`calendar.app.created`-class scope), mirror create/update/
    delete on state transitions, native reminders, watcher live-status events, optional
    free/busy read.
  - Requires OAuth verification (sensitive scopes; 100 test-user cap + 7-day refresh tokens
    until verified), encrypted refresh-token storage, revoke on disconnect/account deletion,
    reconciliation sweep, sync-failure states.
  - **Never two-way:** external edits/deletions never cancel bookings; attnd.io wins.
  - Gated on open decision 16.
- [ ] **M5 — Later engagement (C5)** — plan §11: organization follow/subscribe (needs privacy
  decision), week view, owner operational calendar, availability overlay, digest email,
  shareable class/group calendar link.
- [ ] **M6 — Resolve open decisions** (plan §10): read model shape · feed-token storage ·
  org follow · Google tier · free/busy · week view · cancelled-item visibility · feed locale ·
  expo-calendar dep. None of these block M1.

## N — Attendance growth and page builder

Source review and priorities: [`ATTENDANCE_MODE_PLAN.md`](./ATTENDANCE_MODE_PLAN.md).
Builder specification: [`ATTENDANCE_PAGE_BUILDER_PLAN.md`](./ATTENDANCE_PAGE_BUILDER_PLAN.md).
Reviewed 2026-10-18. These are open product proposals; N4 is explicitly requested. Existing
RSVP/QR/capacity/roster, explicit dates/repeat helper, atomic initial creation and lifecycle
notices are foundations, not new tasks. No ticket payments or attendance Operations Room.

- [ ] **N1 — Release reliability:** verify production sender delivery; full web staff-action
  E2E and iOS/Android camera/manual/recovery proof; timezone/DST/device mismatch cases;
  preserve capacity/cancel/atomic-create/tenant race tests; organizer readiness checks.
  Web staff half is implemented locally (2026-11-02, `e2e/staff.spec.ts`): operator ticket
  call/start/complete, walk-in Call Next, monitor keypad verify, admin/customer guard.
  Production sender + native camera/manual/recovery proof remain external.
- [ ] **N2 — Durable attendance communications:** guest-capable outbox, stored guest locale,
  retry/dedupe/delivery status; configurable event reminders; cancellation, reschedule/location
  changes and operational announcements. Domain change and delivery intent commit together;
  cancelled/revised occurrences invalidate stale reminders. Keep marketing opt-in separate.
  Delivery/reminders/settings/diagnostics and reviewed operational announcements with
  owner-only tests are implemented locally (2026-10-19). Production delivery proof remains open.
- [ ] **N3 — Empty-place recovery:** optional FIFO offers with acceptance deadline/cascade,
  reserved-offer capacity, reconfirmation with an explicit release policy; concurrency tests
  for accept/expire/cancel and capacity changes. Keep immediate auto-promotion as default.
- [ ] **N4 — Small owner page builder:** B0 typed bindings + shared default renderer → B1
  move/resize/preview/undo editor → B2 private drafts, revisions, publish/restore/conflicts →
  B3 static-export/hydration + RSVP integration → B4 three designs and reuse for next event.
  Nine block types (cover and title separate); flexible shared rows with responsive wrapping and a centered maximum
  page width; title/date/RSVP bound to existing fields;
  no arbitrary code or public attendee-data bindings. Acceptance and per-slice proof are in
  `ATTENDANCE_PAGE_BUILDER_PLAN.md`.
  Web v1 implemented and locally browser/export verified 2026-10-19. Native-device,
  large-font/RTL usability and the first-owner pilot remain open; do not treat web proof
  as a completed native release gate.
- [ ] **N5 — Event-fit registration:** typed questions and versioned consents; then simple
  conditional questions, invitation/approval access and groups/plus-ones as separate slices.
  Group capacity counts every person; roles limit sensitive answers; invite-only access is
  enforced at the backend/direct URL, separately from discovery visibility.
- [ ] **N6 — Repeat-event operations:** extend current explicit dates with series identity,
  bounded generation/exclusions and this/future/all change preview; preserve history and
  occurrence overrides. One-date signup first; course/series enrollment requires per-date
  availability semantics. Coordinate with §M without duplicating recurrence state.
- [ ] **N7 — Door reliability:** continuous scan UX + manual fallback; native encrypted
  event cache, idempotent offline outbox, pending/conflict UI and reconnection proof;
  device pairing/revocation before private kiosk sessions. Disconnected scanners cannot
  guarantee global duplicate prevention. No occupancy claims without exit/re-entry data.
- [ ] **N8 — Migration and outcomes:** stage 1 adds premium show-up,
  waitlist-recovery and arrival reports for ended, non-cancelled attendance dates, using
  confirmed RSVPs and recorded check-ins/promotions rather than inferred attendance.
  Stage 2 adds CSV import with explicit mapping/preview, skip-or-fill-empty duplicate handling,
  capacity-safe commit and one explicit invitation per imported guest. Import creates guest
  attendance records only: it never creates or links accounts, sends nothing automatically and
  suppresses the imported rows' automatic delivery. Participant fields, safe account matching and
  future premium segments stay specified in `ATTENDANCE_MODE_PLAN.md`.
  Stage 3 adds post-event feedback for checked-in guests with a separate, revocable future-event
  opt-in, an owner feedback report with comments and opt-in counts, and a next-event card on
  finished events. Personalised recommendations remain a later increment.
  Stage 4 adds owner-managed signed webhooks for booking, attendance and waitlist events with
  HMAC-SHA256 signatures, retries, a delivery log and endpoint pause/rotate controls.
  Stage 5 adds an embeddable attendance registration page with a one-time-copy iframe snippet;
  embedded pages hide site navigation, the support bubble and the location prompt. Booking
  embeds, an auto-resizing JS widget and styling controls remain demand-led.
  Stage 6 adds anonymous, session-deduplicated view/start funnel instrumentation and an owner
  funnel report; registrations and attendance remain server-authoritative.
  Stage 7 adds an explicit owner action that emails opted-in guests about the next active date,
  one invitation per guest and source date, excluded after consent withdrawal.
  Subscription packaging: CSV guest import stays in Free; attendance outcomes/funnel, post-event
  feedback + next-event invitations, signed webhooks and website embeds are Business/Premium.
  Post-production hardening (webhook DNS rebinding first, then secret rotation/at-least-once/embed
  framing) is tracked in `docs/POST_PRODUCTION_HARDENING.md`.
  Wallets, sessions, badges, video links, SMS/WhatsApp and enterprise/engagement modules
  remain customer-evidence driven.

Sequence: N1 → N2; N4 can follow N1 independently; N3 follows N2. Then basic N5 → N6 → N7
(move offline earlier for unreliable pilot venues), with N8 based on adoption. Each slice
requires focused regression proof before commit; full `npm run test:all` before push.
Pilot targets and success measures are in the attendance plan; none are claimed as achieved.

## Operations Room

Owner Pro, today-only Scene / Statistics / What-if with temporal staffing and measured workload. See [OPERATIONS_PLAN.md](OPERATIONS_PLAN.md) for findings, five phases and acceptance gates. History retained indefinitely; no historical-day UI in v1.

Confirmed: service requires an active, unpaused shift; today follows the queue time zone. Shift controls and server guards delivered in the second checkpoint; dashboard phases remain open.

Progress page: queue Manage → Operations Room. Development sample: `/en/operations-preview`. Scene, Statistics and experimental read-only What-if are connected; see the third checkpoint in OPERATIONS_PLAN.md for tested behavior and remaining work.

Populated owner/queue and local ports: [OPERATIONS_DEMO.md](OPERATIONS_DEMO.md). Fourth checkpoint adds event-driven temporal scenarios, deferred staffing intervals, org-wide live refresh and measured availability indexing; full regression gate green.

Fifth checkpoint: completed-ticket participation per operator, measured busy-share bars excluding pauses, per-assignment service minutes, and membership-scoped hypothetical assignment additions with backlog comparison. See OPERATIONS_PLAN.md for semantics, management restrictions, regression proof and remaining phases.

Sixth checkpoint: read-time closure at the configured daily closing span (no automation or stored-status rewrite), due/future demand separation, operator/category averages, corrected general-report employee attribution, coloured serving tickets, schematic scene and bottom HH:mm timeline. Full gate: 167 client / 273 backend tests; measured queries and remaining scope in OPERATIONS_PLAN.md.

Seventh checkpoint: replay/pause icons, slot-duration-based editable replay step every 500 ms, passed-scheduled-start clock marks, and visible required service-duration editing for booking/legacy walk-in queues. Removed duplicate due/called labels and “Faded time” copy. Full gate: 172 client / 274 backend tests; remaining scope unchanged.

Eighth checkpoint: duration moved into Working hours; late means the recorded booked slot has ended, with unknown ends left unknown. Scene puts normal cats first and dimmed late cats last. Requested local demo regeneration now shows realistic operator flow: 27 completions, 3 cancellations, 2 no-shows and 4 unresolved closures. Full gate: 172 client / 275 backend tests plus 2 demo tests; local slot-end migration only.

Ninth checkpoint: recorded completed counts in puppy titles; relative planned-work bars and estimated shared waiting counts. Green-to-dark-red delay uses unfinished work only and resets after clearance. Reuses the existing snapshot; no query/schema changes. Full gate: 173 client / 284 backend tests plus 2 demo tests. Semantics, performance and remaining scope: OPERATIONS_PLAN.md.

Tenth checkpoint supersedes Scene load bars with per-operator service-pressure curves. Scene opens by default; charts stop at configured closing, with times directly below and green-to-red peaks. Completed counts and completed-service averages remain; estimated waiting/planned-load and combined busy-minute copy removed. Historical replay duration retained. Semantics, regression coverage and measured calculation cost: OPERATIONS_PLAN.md.

Scene explanations and extra counts now expand under the circled information icon. Timeline steps follow recorded slot-duration changes, with proportional widths and an exact closing endpoint; no historical records are changed.

Historical-date navigation approved: compact previous/date/next, today-only Live, one-day API queries, synchronized Scene/Statistics/What-if and explicit coverage gaps. Supersedes today-only scope; implementation and validation in OPERATIONS_PLAN.md.

Historical date navigation implemented and verified on the retained 15 October demo. Full gate: 201 client / 290 backend tests plus 2 demo checks. DST ranges, short partial replay, missing history and one-day query measurements are documented in OPERATIONS_PLAN.md.

Before opening, default to the latest started day and disable the unopened date; advance the default view at queue-local opening. Partial-history text now distinguishes the initial recording start from configuration gaps.

Compact timeline footer: edge time labels and persistent Go to moment input; expansion, ±minute buttons and duplicate captions removed.

Button contrast uses isolated theme tokens with code/AGENTS guidance; shared backgrounds stay unchanged. Pressure gradient retained, softer dark outline, and split-shift idle/gap semantics verified.

Operator cards: name first, then puppy → active ticket → kitten, processed count at right; visible Now serving label removed.

Queue kitten rows use tighter spacing, clocks beside portraits and fixed height for populated/empty cards; larger groups scroll horizontally.

What-if core redesign implemented: independent HH:mm Start/End and timed staffing changes, outlined timeline interval, waiting/delay curves, unique completions and shared-queue trade-offs. Historical arrivals, fixed withdrawals and explicit remaining-service assumptions reuse the existing pure engine. Full gate green (226 client / 314 backend tests). Semantics, measured runtime and optional future tools: OPERATIONS_WHAT_IF_REDESIGN.md.

Scene presentation: manual Minified / Full view toggle; minified rows use two columns
from 720px and one below. Width defaults apply until manually overridden; resizing
preserves the choice and analytical evidence. Details in OPERATIONS_PLAN.md.

What-if now prefills a verified single-operator suggestion for untouched drafts,
preserves owner edits, and offers an explicit retry. Uses recorded qualifications,
shared-capacity comparisons and clearly disclosed pause assumptions; no real writes.
Rules, limits and measured search cost: OPERATIONS_WHAT_IF_REDESIGN.md.

Recommendation reliability revision: uninterrupted services, ID-independent matching,
observed-duration evidence and slower sensitivity, meaningful benefit/assignment-harm
gates, bounded short interventions, and three deliberately unbalanced local demos.
Implemented Scene/Statistics/What-if clarity and accessibility improvements. Outcomes,
measurements and remaining limitations: OPERATIONS_RECOMMENDATIONS_VALIDATION.md.
# Operations Room clarification (16 October 2026)

What-if optimizes category distribution with fixed recorded shifts/pauses, mixed
equal-time dispatch, backup protection and workload-balance preference. Simpler
comparison/change intervals, expandable assumptions and labelled action icons are
described in OPERATIONS_WHAT_IF_REDESIGN.md. Pause-return suggestions are superseded.

Operations Room (18 October): Statistics has draggable timeline range controls;
What-if can explicitly review/apply live category deltas atomically, preserving
ongoing service and bookings, checking stale revisions and cross-queue coverage.
See OPERATIONS_PLAN.md and OPERATIONS_RECOMMENDATIONS_VALIDATION.md.
