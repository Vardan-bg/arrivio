# Tenant isolation audit

Status: **local hardening implemented; hosted database migrations applied and verified;
exhaustive endpoint matrix and future hosted backend deployment remain open**.
Tracks `TASKS.md` I4 / Development Plan Phase E. Scope clarified, local testing and hosted
database verification performed 2026-10-18. See [`TENANT_ISOLATION_RESULTS.md`](./TENANT_ISOLATION_RESULTS.md)
for findings, fixes and verification, and [`TENANT_ACCESS_MATRIX.md`](./TENANT_ACCESS_MATRIX.md)
for the recorded access contract. The following checklist remains the comprehensive roadmap;
unchecked items must not be inferred complete from the passing local regression suites.

## Why this is broader than RLS

`backend/src/db.ts` explicitly uses service-level credentials that bypass RLS. Therefore
successful policy tests do not establish that the backend enforces tenant isolation.
The app also exposes intentional public discovery and supports personal queues without an
organization. An `organization_id` filter everywhere would neither define nor enforce the
actual access model.

Existing evidence:

- `backend/tests/rls.test.ts` checks known policy/function shapes plus authenticated ticket
  insert/update denial. It does not exercise a populated two-tenant identity matrix; its
  write-denial test sets the DB role without JWT claims.
- `backend/tests/operations.test.ts` has a foreign-organization queue case;
  `backend/tests/pro-clients.test.ts` rejects a client belonging to another account.
  These are useful seeds to extend, not proof for every endpoint.
- The baseline includes public organization reads, active queue reads and broad signed-in
  assignment reads. Review allowed **columns** as well as rows against the intended public
  contract; these policies alone do not prove an information leak.
- Views in the later content migrations use `security_invoker`; verify the effective
  schema after all migrations rather than judging the baseline alone.
- `backend/src/plugins/realtime.ts` separately authorizes queue and organization
  subscriptions. Storage policies also live outside the public schema
  (`supabase/local/extras.sql`, locale bucket migrations).

## S1 — Define and inventory the access contract

- [ ] Classify every exposed table/view/function, HTTP route, realtime topic and Storage
  bucket by scope: public, own account, organization, queue, guest capability, or backend-only.
  Include subscription/payment records, notifications/device tokens, translations, exports,
  analytics and operations history, not only queues and tickets.
- [ ] Record a matrix of actor × resource × action, including allowed columns. Actors:
  anonymous, customer, personal queue owner, org owner, assigned operator, monitor,
  removed/inactive staff, reviewer, platform admin, guest with valid/invalid capability,
  and trusted background worker. Explicitly document cross-org staff assignments and the
  intended rights after a shift ends versus after assignment revocation.
- [ ] Distinguish visibility from confidentiality: listed/unlisted controls discovery;
  unlisted is not automatically private. Specify direct-link access, inactive queue access,
  public schedules/capacity and the safe public fields. Keep roster/contact data private.
- [x] Inventory effective grants, RLS flags/policies (including `ALL`, role inheritance and
  permissive OR combinations), view ownership/options, function EXECUTE grants and
  `SECURITY DEFINER` bodies/search paths. Capture tables with no policies and explain
  whether backend-only access is intentional. Include Storage and callable RPCs.

Deliverable: checked-in access matrix and inventory with source references. Any unsettled
product boundary is recorded as a decision, not silently accepted from current behavior.

## S2 — Prove direct database/API isolation

- [x] Build local fixtures with two independent owners/orgs, two queues in one org,
  personal queues, customers and staff scoped to only one queue. Add populated private
  records on both sides so empty reads cannot give false confidence.
- [ ] For each matrix entry exercise SELECT/INSERT/UPDATE/DELETE as applicable under
  `anon` and `authenticated` with the actual JWT subject/claims. Use transaction-local
  roles/claims so pooled connections cannot carry identity between tests. Verify effective
  SQL role switching really applies RLS; privileged fixture setup is not the assertion path.
- [x] Exercise representative PostgREST HTTP reads/writes, views, relationship embeds and
  RPCs using user tokens, never a service key. Test own access succeeds alongside foreign
  access denial; prove denied writes leave rows unchanged (including silent zero-row updates).
- [x] Attempt tenant reassignment and mixed foreign keys: own queue + foreign org/service,
  ticket + foreign client/assignment, registration + foreign occurrence, operator assignment
  + foreign queue. Include changing owner IDs and protected profile role/admin flags.
  Verify intended privileged exceptions separately.

## S3 — Prove backend authorization

- [ ] Map every service-credential route/helper to its authorization check. Cover detail,
  list/search/count, export, bulk, analytics and operations endpoints, plus frozen/legacy
  callable routes; paid entitlement checks alone do not establish ownership.
- [ ] Extend route tests by replacing each path/query/body ID with a real foreign resource,
  including nested IDs and personal queues. Assert allowed own access, denied foreign access,
  no private response fields and no foreign mutation. Document consistent 403/404 behavior.
- [ ] Test staff assignment removal/inactivation with an already-issued token, self-cancel
  versus staff-cancel, monitor scope and reviewer versus platform-admin privileges.
- [ ] Test guest recovery/check-in capabilities for foreign-resource substitution, invalid,
  expired and replayed credentials as applicable to their documented lifecycle. Public
  responses and errors must not disclose roster/contact details or reusable credentials.

## S4 — Cover realtime, Storage and published artifacts

- [x] Test queue and operations subscriptions with foreign IDs, invalid tokens and an
  already-connected socket after access revocation/token expiry. Check both subscription
  acknowledgement and actual delivered messages. Document the required revocation timing;
  public change signals still require an explicit allowed payload contract.
- [x] Test cover upload/overwrite/delete and moving an object's path with another user's
  folder. Keep intended public cover reads. Confirm clients cannot publish locale files.
- [ ] Check public static/SEO payloads, public exports and shared caches for private fields;
  review identity/scope in cache keys. Classify intended public translations and media so
  the audit does not remove required discovery access.

## S5 — Remediate and establish a regression gate

- [x] Record each finding with surface, actor/resource, minimal reproduction, impact,
  expected contract, fix and regression test. Fix reproduced unauthorized access first;
  keep uncertain observations separate from confirmed findings.
- [x] Append corrective migrations after the baseline; do not rewrite historical migrations.
  Check policies, grants, views and helper functions together and preserve intended public
  and backend-only access. Apply and test locally before proposing any hosted change.
- [ ] Add a catalog coverage check that fails for an unclassified exposed relation/function,
  plus behavioral tests for every sensitive access boundary. Retain useful policy-shape
  guards as supplementary checks. Document how new routes/topics/buckets join the matrix.
- [x] Run on local Docker Postgres after `supabase db reset`, never seed or mutate hosted
  customer data for this audit. Verify the backend and PostgREST use the same local plane.
  Clean fixtures reliably; do not share mutable fixtures with unrelated running suites.
  Fresh replay uses a separate disposable Supabase project, preserving the development DB.
- [ ] Run targeted backend regression tests for each fix, explicitly include the optional
  attendance integration suite for attendance changes, and pass `npm run test:all` before
  pushing. Include RLS/HTTP/realtime/Storage checks in the documented full audit command.

Completion requires an agreed matrix, complete inventory, passing allowed/denied behavioral
cases, and no unresolved confirmed unauthorized-access findings. A skipped or unavailable
surface remains open. A local clean-schema result does not establish hosted parity: compare
deployed schema/grants read-only before marking the hosted audit complete, and track any
hosted remediation separately with its own verification evidence.
