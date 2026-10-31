# Migration replay evidence (O3)

**Date:** 2026-10-31 · **Scope:** prove that a clean, empty database can be built
from `supabase/migrations/` alone, that two replays are identical, and that the
backend/tenant suites pass on the result.

No production project exists yet (see `docs/LAUNCH_READINESS_TASKS.md` O2), so
the proof ran on disposable local Supabase stacks with fresh volumes. They
reproduce the shape of a fresh hosted project: `auth`/`storage` schemas exist,
the application schema does not.

## Setup

Two throwaway stacks were created under `.tmp/migration-proof/` (gitignored),
each with its own `project_id` and ports so the dev stack on 54321/54322 was
never touched:

| Stack | API/DB ports | Migrations present at start | Role in the proof |
| ----- | ------------ | --------------------------- | ----------------- |
| `arrivio-migration-proof` | 55321 / 55322 | 64 files | `db reset` twice + integration/tenant suites |
| `arrivio-migration-proof-push` | 56321 / 56322 | none (only `.gitkeep`) | `db push` onto an empty application schema |

`supabase/local/extras.sql` is embedded in the baseline by
`scripts/local-db-snapshot.mjs`, so no separate manual extras step was needed
(the `on_auth_user_created` trigger and `queue-covers` bucket/policies are in
`20260101000000_baseline.sql`).

## Results

### 1. `db push` from empty (the production path)

`supabase start` on the empty stack initialized `auth`/`storage` and recorded
zero migrations. The 64 files were then copied in and pushed:

```
supabase --workdir .tmp/migration-proof/push-stack \
  db push --db-url postgresql://postgres:postgres@127.0.0.1:56322/postgres
```

- 64/64 applied, no manual SQL, `schema_migrations` = 64 rows
  (`20260101000000` … `20261107000500`), no duplicate versions.
- A re-run reports: `Local database is up to date.`

### 2. Two consecutive `db reset`s

```
supabase --workdir .tmp/migration-proof/stack db reset   # run 1
supabase --workdir .tmp/migration-proof/stack db reset   # run 2
```

Both completed with 64/64 migrations. Full `pg_dump --schema-only` fingerprints
are byte-identical after excluding pg_dump 17's random `\restrict`/`\unrestrict`
tokens:

```
reset1: 1416D37F…390F3E6
reset2: 1416D37F…390F3E6   (equal)
push  : 1416D37F…390F3E6   (equal to both resets)
```

`db push` and `db reset` therefore converge on the same schema.

### 3. Cross-schema objects and reference data

On the replayed database:

- `on_auth_user_created` trigger on `auth.users`: present (1).
- Storage buckets: `queue-covers`, `locales`; 5 storage policies
  (`queue covers *` ×4, `locales public read`).
- `public` inventory: 73 tables, 55 functions, 63 triggers, 48 policies.
- Enums intact: `invitation_status`, `queue_mode`, `queue_status`,
  `ticket_status`, `verification_method`.
- Reference rows: 5 `subscription_plans`, 42 `languages` (all enabled).
- `backend/scripts/seed-local.mjs` runs on the clean replay (28 users, 17 orgs,
  20 queues) — the dev bootstrap does not depend on pulled-live rows.

### 4. Test suites against the replayed DB

Run with `DATABASE_URL`/`SUPABASE_URL` pointed at the scratch stack:

| Suite | Result |
| ----- | ------ |
| Tenant/RLS (`tenant-isolation`, `tenant-catalog`, `tenant-transport`, `rls`, `attendance.integration`) | 5 files / **55 passed** |
| Full backend vitest | **99 files passed, 1 skipped; 1025 passed, 10 skipped** |

## Drift found: dev DB vs the replay chain

The dev DB still records only 46 versions (18 applied out-of-band). A catalog
comparison against the replayed schema shows exactly two differences, both
inert:

1. `public.ai_jobs.cancel_requested` (`boolean not null default false`) exists
   **only** in the dev DB. It is not in any migration and no backend, test or
   client code references `ai_jobs.cancel_requested` (the `cancel_requested`
   references in `subscription-payments.ts`/`payments.ts` are on
   `payment_intents`/subscription authorizations). Leftover from an abandoned
   live-only change. No migration was added: the column is dead, and production
   does not need it. Dev converges by dropping it (or by a reset) whenever
   convenient.
2. `account_regions` primary-key index name: `account_billing_regions_pkey` on
   dev (table was renamed in place) vs `account_regions_pkey` on replay. Naming
   only, no behavioural impact.

No table, view, function, trigger, enum or policy exists only in dev, and none
exists only in the chain — the chain is complete for everything the app uses.

## Caveat

`supabase/config.toml` enables seeding with `sql_paths = ["./seed.sql"]` but the
file does not exist. `db reset` only prints
`WARN: no files matched pattern: supabase/seed.sql` and succeeds; nothing is
missing. A dedicated seed file can be added later if a reset should also load
data.

## Reproduce

```powershell
# fresh stack with an empty migrations dir, then push
supabase --workdir <scratch> db push --db-url postgresql://postgres:postgres@127.0.0.1:<port>/postgres

# replay twice and fingerprint
supabase --workdir <scratch> db reset
docker exec <db-container> pg_dump -U postgres -d postgres --schema-only -f /tmp/s1.sql

# suites (process env wins over backend/.env/.env.local)
$env:DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:<port>/postgres'
$env:SUPABASE_URL='http://127.0.0.1:<api-port>'
$env:SUPABASE_JWT_SECRET='super-secret-jwt-token-with-at-least-32-characters-long'
$env:SUPABASE_SERVICE_ROLE_KEY='<local-service-role-key>'
$env:TENANT_AUDIT_ANON_KEY='<local-anon-or-publishable-key>'
npm --prefix backend exec vitest run --config tests/vitest.config.ts
```
