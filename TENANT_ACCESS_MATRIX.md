# Tenant access contract

Local audit contract recorded 2026-10-18. This is the basis for regression coverage, not a
claim that every combination below has an individual behavioral test. See
[`TENANT_ISOLATION_RESULTS.md`](./TENANT_ISOLATION_RESULTS.md) for evidence and limitations.

## Boundaries and actors

An account owns its personal queues and private client book. An organization owns shared
business resources; a queue owner and explicitly assigned staff have queue-scoped access.
Being staff on one queue does not confer staff access to sibling queues. Explicit assignment
across organizations is allowed; a global profile role flag alone never grants membership.
Ending a shift is operational state; removing/inactivating the staff assignment revokes
staff reads. Operations Room requires organization ownership and the paid entitlement.

| Resource / action | Anonymous / unrelated account | Own account / customer | Queue operator / monitor | Organization owner | Reviewer / platform admin |
| --- | --- | --- | --- | --- | --- |
| Public business details and authored translations | Public metadata | Same public metadata | Same public metadata | Edit owned entity | Moderation via authorized routes |
| Active queue and public attendance date | Public direct-link details; listing filters discovery | Same | Assigned queue's staff surface too | Owned queues | Explicit privileged surfaces |
| Internal org notes, registration ID, subscription/fee fields | Hidden / null through public view | Only own org through accessor/backend | Hidden through staff org read | Own org | Authorized review/admin reads |
| Profile | No foreign rows | Own row; edit contact name/locale, never email identity or role flags | Same own-row restriction | Same | Admin RLS read exception; backend role changes only |
| Tickets | No private rows | Own tickets; backend-mediated booking/cancel | Assigned queue reads/actions; monitor action restrictions apply | Owned queues | Admin RLS read exception; route privileges checked separately |
| Registration detail / credentials | Matching manage capability only | Own registration or matching capability | Use roster/check-in routes, not guest credentials endpoint | Roster/check-in routes | No implicit guest-capability bypass |
| Roster / CSV / check-in / analytics | Denied | No foreign roster | Assigned queue, relevant action | Owned queues/org analytics | Explicit admin/review actions only |
| Organization service tree | Public service metadata | Public service metadata | Existing org-staff service-management rules | Own org | Explicit authorized actions |
| Operator membership / invitations | Denied, except public invitation-presence boolean | Own invitation list; redeem only for account email | Existing assigned-queue staff-management rules | Owned queue | Explicit authorized actions |
| Private clients, exports, device tokens, subscriptions, AI jobs | Denied | Own account via backend; entitlement where required | No unrelated account access | No unrelated account access | Explicit admin routes, not a universal route override |
| Notifications | Denied | Own outbox reads | No additional recipient access | No additional recipient access | Admin RLS read exception |
| Queue socket | Denied unless signed-in and eligible | Active ticket/watch or listed active public queue | Assigned queue | Owned queue | No implicit global override |
| Operations socket | Denied | Denied | Denied | Own org plus current entitlement | No implicit global override |
| Public covers / published locale files | Read | Read; write covers in own account folder only | Same folder boundary | Same folder boundary | Locale publication through backend |
| Language drafts / email logs / history ledgers | No direct client access | Authorized backend APIs only | Authorized backend APIs only | Authorized backend APIs only | Authorized backend APIs only |

Guest manage tokens are per-registration capabilities, not time-limited account sessions.
Wrong-registration token substitution is denied; cancellation replay is idempotent. A public
RSVP with an existing guest email is a conflict and must never rotate/disclose credentials.
Check-in operation IDs are idempotency keys, not authorization; replay cannot cross dates.
Invitation tokens expire and can be redeemed once, by the intended account.

Unlisted means excluded from discovery, not private. Authored translations/service metadata
are public today, including their public read tables; inactive queue row visibility is a
separate RLS rule. Do not treat a draft/paused queue's authored text as confidential. A future
private-entity mode needs an explicit visibility contract and its own policies/tests.

## Database / RPC inventory

The checked-in inventory is `backend/tests/fixtures/tenant-contract.ts`: 38 public base tables,
2 invoker-security views, and 43 functions. The metadata tool also inventories 10 internal
Storage relations, their policies, role inheritance, effective grants, defaults and constraints.

- **Backend-only (no client policies):** account subscriptions, AI jobs, attendance
  registrations/check-in events, clients, device tokens, email log, language drafts,
  operations config/eligibility/history/sessions/events, shifts/availability, payment
  intents, slot offers/releases/watches. HTTP access still requires route authorization.
- **Public metadata:** attendance dates, languages, organization/queue/service translations,
  public business fields, public service trees, index settings and subscription plan catalog.
  Queue visibility/status and organization confirmation still control their listing/read rules.
- **Scoped:** analytics snapshots, notifications, operator/service links, invitations,
  legacy payout records, profiles, monitors, operators and tickets. Existing payout writes
  remain owner-scoped; the frozen ticket-payment model is not redesigned by this audit.
- **Client-callable functions:** current-actor membership helpers, public staff counts and
  `organization_private_fields(uuid)` (empty object for unrelated/anonymous callers).
  Legacy mutation/invitation enumeration RPCs and trigger functions have no client EXECUTE.
- New functions created by the PostgreSQL migration role have no implicit client EXECUTE.
  Other deployment roles' defaults require separate verification on the target environment.

Queue service parents stay in the same queue; organization service parents stay in the
same organization. A queue-service staff link must match that queue. An organization-service
link may be global (`queue_id=null`) or explicitly tied to a queue in that same organization;
the latter preserves an existing valid legacy representation. Service scope is immutable.

## Backend authorization inventory by route family

Each row identifies the enforcement surface to review when changing that family. This is
not a substitute for the still-open exhaustive per-endpoint actor/action matrix.

| Route modules (`backend/src/routes/`) | Boundary / primary regression evidence |
| --- | --- |
| `auth`, `account`, `devices`, `clients`, `places` | Caller identity / own account; auth, subscription, Pro clients, places, tenant tests |
| `orgs`, `queues` | Public projections vs owner mutations; separate reviewer actions; org-review, queue-create, tenant tests |
| `operators`, `monitors` | Actual queue membership, matching org and nested service IDs; operator-queues, session-fixes, tenant tests |
| `tickets`, `schedule`, `freed-slots` | Own ticket vs actual staff; public anonymized availability; tickets, day-schedule, freed-slots, tenant tests |
| `attendance` | Public dates/RSVP; own/manage capability; queue staff roster/check-in; attendance integration/schedule, event-notify, tenant tests |
| `operations`, `analytics` | Org ownership/entitlement plus queue belongs to org; operations, analytics-participation, tenant tests |
| `translations`, `ai-jobs` | Entity ownership / own job / admin exception; translations, entity-ai-translate, tenant tests |
| `admin`, `seo`, `locales`, `translate`, `translate-text` | Explicit admin/reviewer scope or authenticated shared translation utility; admin, SEO, locales, translation suites |
| `payments` | Payer-owned status, queue/org-owner refunds, bank-verified callback; payments suite. Frozen ticket routes remain callable and are not newly enabled here |
| `geo` | Authenticated external utility; no tenant-owned DB records; geo suite |

Backend database access bypasses RLS. A policy exception never implies a matching HTTP
exception: every route needs its own checks. Realtime rechecks current access and token
expiry before the next delivery; it sends change signals, not ticket identifiers or PII.

Public build-time caches in `src/lib/public/entities.ts` contain explicit public projections,
keyed by entity kind/ID; serialized hydration IDs derive from each page's cache key. Scoped
backend responses are not placed in those shared public caches. No static export was rebuilt
in this audit; public REST projections and existing SEO/hydration regression suites were checked.
