# Tenant isolation audit — results

2026-10-18. **Hardening implemented and verified locally. All three database migrations
applied and verified on hosted Supabase with user approval.** Backend source changes are
versioned separately; there is no configured hosted backend deployment in this repository.
Tracks `TASKS.md` I4. Contract: [`TENANT_ACCESS_MATRIX.md`](./TENANT_ACCESS_MATRIX.md).
Comprehensive remaining checklist: [`TENANT_ISOLATION_AUDIT.md`](./TENANT_ISOLATION_AUDIT.md).

## Findings and fixes

The initial two-tenant suite failed on profile email mutation, legacy RPC access, foreign
service IDs/parents, mixed org/queue parameters, and repeated guest RSVP credential rotation.
Additional tests exposed owner self-review and wrong-account invitation redemption. The
table distinguishes these access paths from preventative checks identified during review;
no hosted exploit attempt or production test-fixture insertion was performed. The approved
hosted rollout changed only the three audit migrations and their migration-history records.

| Finding / impact | Reproduction or review evidence | Local fix / regression |
| --- | --- | --- |
| **Critical: legacy privileged RPC surface.** Foreign service links could be replaced without ownership checks; invitation tokens could be enumerated for an email. Operator-add RPC also lacked authorization and was executable by client roles. | `set_operator_assignments` succeeded under a client role; `get_pending_invitations` returned the fixture invitation. The operator-add test initially hit the protected role-flag trigger for a non-operator; the function body still permitted existing operators and had no scope check. | Revoke PUBLIC/anon/authenticated EXECUTE on obsolete RPCs, retaining trusted execution and the public staff-count API. SQL and real PostgREST denial tests; catalog allowlist. |
| **High: mutable profile email was an authorization identity.** A customer could impersonate a monitor/invite recipient through profile edits. | Own-row email update succeeded; staff/RLS membership lookups use profile email. | Direct client email mutation blocked; role flags already protected. Tests confirm denied email change, no resulting monitor access and preserved ordinary profile edits. |
| **High: nested IDs escaped authorized service scope.** Foreign services could be linked, and foreign parent links could cause cascading deletion across tenants. | PUT with own queue + foreign service IDs returned success; own org + foreign queue bypassed the queue check; foreign parent creation and mixed direct link insertion succeeded. | Validate all IDs and both queue/org scopes before mutation. DB triggers enforce parent/link consistency and immutable service scope. Same-org legacy queue-specific links remain valid. |
| **High: public guest RSVP could take over an existing registration.** Knowing an email rotated and returned fresh QR, recovery and management credentials. | Repeat fixture RSVP with the same email returned 200 and new credentials. | Existing guest email returns conflict without modifying credentials. Own-account RSVP updates remain supported; guests use capability-protected recovery/cancel. Wrong-registration capability and idempotent cancellation assertions added. |
| **High: owner could approve their own organization directly.** Backend moderation restrictions were bypassed through PostgREST. | Authenticated owner updated status to confirmed and supplied review fields. | DB guard protects review state/timestamps/notes on insert/update; normal draft insert remains allowed. Backend owner/reviewer flow passes regression. |
| **Medium: administrative language drafts were publicly readable by policy.** Published Storage resources are the intended public surface. | Catalog exposed `language_resources_select_public`. No existing draft data was mutated to demonstrate it. | Remove draft read policy; keep published locale Storage reads. Catalog asserts backend-only tables have no client policies. |
| **High: invitation token was not bound to its intended account.** Concurrent redemption also lacked a lock around the status check. | A different fixture account redeemed the invitation. | Compare authenticated account email, lock pending invitation in the transaction; wrong account denied, rightful concurrent redemption succeeds once. |
| **High: check-in idempotency replay could return another occurrence's registration.** Staff authorization for one date did not authorize the earlier operation's date. | Code review found global operation-ID lookup before occurrence validation in the replay branch; regression supplies a valid operation ID from the foreign date. | Reject mismatched occurrence before loading/returning the prior registration. Cross-org replay test returns conflict and no registration/guest details. |
| **Medium: already-connected sockets retained stale access.** Broadcasts did not reauthorize, and public ticket change signals included ticket IDs. | Broadcast code only checked socket state. | Recheck token expiry, membership and Operations entitlement before delivery; fail closed on errors. Tests revoke active staff/paid entitlement and expire a JWT on already-connected sockets. Signals omit ticket IDs and PII. |
| **High: public organization rows included internal fields.** Review notes, registration IDs and account/fee fields were accessible through raw tables/content views. | Public SELECT policy and broad table grants exposed all columns. | Revoke broad SELECT, grant public columns, preserve invoker view shape with a caller-authorized narrow accessor. Public/unrelated fields become null; owner/reviewer reads remain. Backend staff org response is redacted too. SQL, RPC, HTTP and embed tests pass. |

Further hardening: pin the public `is_org_owner` definer search path; remove client EXECUTE
from trigger functions and the unused legacy global-owner helper; restrict both schema and
global default function grants. A rolled-back function-creation probe proves new functions
created by the migration role do not silently inherit client EXECUTE. Inactive operators
also lose monitor-identity RLS reads.

## Evidence

- Local catalog: **50 relations** (38 public base tables, 2 invoker views, 10 Storage tables),
  **51 policies**, **43 public functions**. Checked-in classifications fail on unclassified
  public relations/functions and unexpected effective client function grants.
- `npm --prefix backend run test:tenant`: **55 tests**, including attendance integration,
  actual PostgREST reads/writes/RPC/relationship embeds, Storage object operations and live
  queue/organization WebSockets. This command enables the transport suite explicitly and
  requires the local Docker plane and a public/anon key, never a service key for assertions.
- Full `npm run test:all`: **307 client tests**, **484 backend tests**, and **2 backend demo
  checks** passed at the initial full gate. Standard backend execution skipped the opt-in
  attendance/transport cases; those were run by the dedicated audit command. Subsequent
  changes extend audit assertions and preserve the same-org legacy link representation;
  the dedicated audit suite, typechecks and relevant lint were rerun afterward.
- All migrations replayed from baseline on a **separate disposable Supabase project**;
  the audit suite also ran there. The existing development DB was not reset. The disposable
  stack is stopped and removed after verification.
- Aggregate local integrity checks: **0** mixed parents, **0** foreign-scope staff/service
  links, **0** profile/account email drift, **0** queue/org owner drift. One existing
  queue-specific org-service link was confirmed same-org and preserved, not deleted.
- Typechecks and changed-file lint pass. Existing unused-import/variable warnings remain;
  they are unrelated to the access-control changes. No external mail or payment call was
  needed; tests use the configured mocks/no-op providers.

The exposure inventory tool is read-only and local-only:
`cd backend && node scripts/tenant-audit-inventory.mjs` writes metadata to `.tmp/`, including
view definitions, effective role grants, role inheritance, defaults and constraints. It never
exports customer rows. Tests populate only disposable fixtures and clean their own records.

## Hosted comparison and approved rollout

The configured hosted project was inspected in a transaction with
`transaction_read_only=on`, using catalog queries and aggregate consistency counts only.

- Hosted has **32 public relations**, while the local working schema has 40; independent
  Operations Room schema changes have not all reached hosted. Do not equate the environments.
- Before rollout, none of the three audit migration versions was recorded as applied there.
- `add_queue_operator`, `set_operator_assignments`, and `get_pending_invitations` are
  were executable by client roles on hosted before rollout. The public language-draft policy
  was also present. These findings prompted the explicitly approved hosted application.
- Ticket write policies are already absent on hosted, as intended.
- Hosted aggregate checks found no mixed parents, foreign-scope staff/service links or
  profile/account email drift. These counts do not establish absence of historical abuse.

All three audit migrations were then applied **in a single transaction**, with migration
versions recorded. No unrelated pending migrations or baseline replay was applied to hosted.
Verification inside the transaction confirmed ten legacy RPCs denied to client roles, draft
policies absent, all nine private org columns denied, invoker views preserved, four guards
enabled, trusted booking/public staff-count execution preserved, anonymous view redaction,
public queue projection and owner private-field access. A subsequent independent read-only
catalog check confirmed all three versions present and no remaining exposed legacy RPCs.

Seven real anonymous API checks also passed: public organization and queue reads (200), raw
private-column and legacy mutation RPC denial (401), redacted content-view fields (200),
invisible draft rows (200 with empty array), and empty anonymous private-field accessor (200).
Only schema metadata and assertion summaries were saved, not customer rows. Recovery metadata
and rollout verification are in the root worktree's ignored `.tmp/tenant-audit-rollout/`.

## Rollout boundary and remaining work

Applied appended migrations, in order:

1. `supabase/migrations/20261101000000_tenant_isolation.sql`
2. `supabase/migrations/20261101000100_tenant_moderation_and_drafts.sql`
3. `supabase/migrations/20261101000200_private_organization_fields.sql`

Coordinate backend rollout for the guest/invitation/replay/scope/socket fixes. Database-only
changes do not deploy backend source. Preserve an authorized owner/reviewer path to private
org fields; consumers requesting raw `organizations.select('*')` must use a public projection,
the content view or an authorized backend endpoint. Repository consumers were checked.

Do not blindly `supabase db push` the whole local migration set: hosted still has the archived
history and does not know the baseline. Follow the baseline repair instruction in `AGENTS.md`
and review unrelated pending migrations before any full-history push. A scoped audit rollout
must apply only the three reviewed migrations, transactionally, and record their versions.
Verify effective grants/views read-only afterward; do not run destructive fixture suites on
hosted customer data.

Still open: any future hosted backend source deployment (not currently configured); a fully enumerated
endpoint × actor × action behavioral matrix, beyond the route-family map and existing suites;
extension of the classification gate to every newly exposed HTTP route/topic/bucket; a fresh
static export inspection; and performance measurement of per-delivery socket authorization.
Legacy ticket-payment routes remain frozen but callable under their existing authorization;
this audit neither enables them in the product nor redesigns the payout model.

This report closes the hardening slice and its hosted database rollout. It does not mark
the complete multi-tenant security roadmap or a hosted backend deployment finished.
