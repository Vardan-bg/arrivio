# Queue content, SEO eligibility and minor UI fixes — task report

Branch: `codex/queue-content-seo-fixes`

Worktree: `D:\Users\varta\OneDrive\Documents\Projects\arrivio\.tmp\queue-content-seo-fixes`

## Changes

- Shared queue description and weekly hours presentation is used in the prerendered branch and both live queue/attendance branches. Existing ticket, booking and paid-price controls remain in place.
- SEO now derives organization, queue and event eligibility from current lifecycle, public (`listed`) visibility, parent eligibility and explicit administrative opt-out flags. Entity SEO revalidates cached payloads, isolates responses by entity ID, and defaults to noindex for missing/inaccessible entities.
- Preview, verification and queue-operator entry/auth pages now emit noindex, including loading/redirect branches.
- Booking density waits for `freed_slots`; the clients workspace checks the consumer `clients` feature before requesting the list. Focus/account changes clear prior access and ignore stale responses. Backend authorization is unchanged; stale server-side permission rejection still produces the upsell. Entitlement-load failures have a visible retry state.
- Shared event time-range formatting compares calendar dates in the event timezone. Overnight and multi-day ranges include the end date; same-day ranges keep the compact end time.

## Files changed

Public content and time formatting:

- `src/app/[locale]/queues/[id].tsx`
- `src/components/public/queue-content.tsx` (new)
- `src/components/attendance-page-renderer.tsx`
- `src/lib/datetime.ts`

SEO:

- `src/lib/seo/eligibility.ts` and `src/lib/seo/eligibility.mjs` (new; shared app/sitemap policy)
- `scripts/generate-web-seo.mjs` (entity filtering only; no fallback/export routing changes)
- `src/lib/seo/generator.ts`
- `src/lib/public/entities.ts` (select required lifecycle/eligibility fields)
- `src/components/public/entity-seo.tsx`
- `src/app/[locale]/operations-preview.tsx`
- `src/app/[locale]/verify/[queueId]/[code].tsx`
- `src/app/[locale]/queues/[id]/operator.tsx`
- `src/app/[locale]/queues/[id]/operator/sign-in.tsx`
- `src/app/[locale]/queues/[id]/operator/sign-up.tsx`

Entitlements:

- `src/app/[locale]/queues/[id]/book.tsx`
- `src/app/[locale]/(app)/user/clients.tsx`
- `src/hooks/use-range-watchers.ts`

Regression tests:

- `src/__tests__/public-queue-content.test.tsx` (new)
- `src/__tests__/seo-eligibility.test.ts` (new)
- `src/__tests__/seo-sitemap-eligibility.test.ts` (new)
- `e2e/queue-content-export.spec.ts`, its dedicated config and `e2e/serve-export.mjs` (new; real exported HTML hydration)
- `src/__tests__/entity-seo.test.tsx` (new)
- `src/__tests__/clients-entitlement.test.tsx` (new)
- `src/__tests__/datetime-range.test.ts` (new)
- `src/__tests__/seo-generator.test.ts`
- `src/__tests__/public-routes.test.ts`
- `src/__tests__/use-range-watchers.test.tsx`

Deployment notes:

- `docs/DEPLOYMENT-queue-seo.md` (new, supplements the parallel task's uncommitted `DEPLOYMENT.md`)
- `docs/QUEUE-CONTENT-SEO-REPORT.md` (this report)

## Validation after review fixes

- Full `npm run test:all` passed against local Docker Supabase: **439 client tests passed**, TypeScript and lint, plus **517 backend tests passed / 13 skipped**, and **2 operations demo checks passed**. The complete gate was green before committing/pushing.
- Focused metadata/sitemap review regressions: **26 tests passed**. They cover temporary revalidation failure with/without cached metadata, authoritative missing results, and the full entity eligibility matrix.
- Real static export generated successfully. Dedicated Playwright regression passed with JavaScript disabled and enabled, retaining description/hours after live queue data loaded and reporting no hydration errors.
- `git diff --check` passed. Lint has one pre-existing warning in `src/lib/entity-content.ts` (`FIELDS` used only as a type).
- Existing Playwright manual checks confirmed anonymous description/hours, eligible indexing, and accessible unlisted direct links with noindex. Backend/payment flows and native devices were not fully exercised in a browser.
- Tests used the local data plane with external email disabled. No backend domain logic, migrations, production sends or deployment changed.

## Review findings resolved

1. Temporary client fetch errors previously discarded valid prerendered SEO and emitted noindex. They now retain known metadata; authoritative missing/ineligible responses still update it.
2. Sitemap queries previously omitted parent organization eligibility and complete parent queue checks for event pages. The writer and page metadata now use the exact same predicates and have matrix coverage.
3. The content proof previously covered component branch transitions only. A dedicated export-to-hydration Playwright regression now checks actual static HTML and live rendering.

No routing configuration, `generateStaticParams`, hosting rewrites, robots.txt generation, Spanish hydration behavior or administrative entity flags were changed in this task. Existing unrelated local changes in `main` are preserved separately during integration.

