# Queue content and SEO: go-live additions

These notes supplement `docs/DEPLOYMENT.md`. That file is being authored in the parallel static-hosting task and is intentionally not replaced here. No production deployment, database migration, indexing-flag rewrite, or hosting setup was performed by this task.

## Current starting point

Development currently has a local test database and Supabase configuration. Do not assume that a production database, web host, domain, backend service, mail sender, or deploy automation is ready. The full launch runbook belongs in `DEPLOYMENT.md`; these are the additional launch requirements for this change.

## Sitemap and page eligibility (implemented)

Page metadata and the sitemap writer use the same runtime-free predicates in `src/lib/seo/eligibility.mjs` (the app imports the typed `eligibility.ts` entry point):

- Organization: `status = confirmed` AND `is_indexable = true`.
- Queue: `status = active` AND `visibility = listed` AND `is_indexable = true` AND a parent satisfying the organization rule.
- Event occurrence: `status = active` AND a parent queue satisfying the complete queue rule.
- Existing static-route indexing flags and the actual exported-page/locale intersection remain in place.

The database calls public queues `listed`, not `public`. Administrative flags are opt-outs; do not bulk-rewrite visibility, lifecycle status, or indexing flags.

The sitemap reader selects all required parent fields and filters with the shared policy. Missing parents fail closed. Matrix regressions check excluded queues/events even when HTML exists, so a future change to readable direct links cannot accidentally advertise them in a sitemap.

Client SEO revalidation preserves known prerendered metadata on a temporary transport failure. A successful missing/ineligible result still becomes noindex; a fetch failure must not deindex an otherwise eligible page.

## Repeatable static hydration check

After exporting the web app against a local Supabase plane with a public English queue containing description and weekly hours, run:

```sh
npx playwright test --config e2e/queue-content-export.config.ts
```

This starts a test-only static-file server (no fallback), checks the delivered page with JavaScript disabled, then enables JavaScript and verifies the same content after the live booking action appears. It also rejects hydration errors. Set `QUEUE_CONTENT_EXPORT_DIR` for another artifact folder or `QUEUE_CONTENT_EXPORT_URL` to test an already running server for that same artifact. This test does not configure production hosting or mutate database records.

## Launch sequence for these changes

1. Integrate the tested SEO and static-hosting work, then repeat the static hydration check on the combined artifact.
2. Provision the intended production Supabase project and apply the agreed migration history. If using the existing hosted project, follow the baseline migration-repair caveat in AGENTS.md before any database push; do not replay the baseline blindly.
3. Set the production client Supabase URL/key and public site origin. Keep client and backend on the same data plane, with matching production authentication configuration. Never publish a local test database URL or development canonical origin.
4. Run the repository checks and the production web build after production environment configuration is in place. Page eligibility is derived from production data at build time; local test flags are not a production eligibility audit.
5. Deploy using the hosting runbook and validate the deployed artifact before submitting sitemaps to search engines.

## Deployed acceptance checks

- Open a listed active queue under a confirmed indexable organization with JavaScript disabled: description, enabled weekly opening hours, localized metadata, and structured data must be present. Enable JavaScript and confirm that the same content survives loading live data.
- Repeat as an anonymous visitor and as an account holder. Check the booking action, an existing ticket, paid-queue pricing, and an attendance queue's date links. This task's automated screen regression covers content transition and booking navigation; it does not substitute for deployed booking/payment or native-device testing.
- Check `robots` in delivered HTML and after hydration for each ineligible entity combination. Every excluded entity must say `noindex,follow`; authorized direct links must still open. Do not turn SEO exclusions into access restrictions.
- Confirm `/operations-preview`, `/verify/:queueId/:code`, and all `/queues/:id/operator*` pages emit noindex. Production preview continues its existing redirect behavior.
- Inspect all sitemap files: exclude ineligible entities and include only actually exported localized pages. Submit the sitemap only after this check passes.
- In a free account, open booking and the clients workspace: no slot-density or clients-list request should be sent. Upgrade and revisit the screen to recheck entitlement; downgrade or sign out and verify the gated data disappears. Backend authorization must still reject stale or forged access.
- Test an event crossing midnight in its configured timezone, plus a month/year boundary: the end date must be visible. Same-day ranges should keep a compact end time.

Eligibility changes to existing static pages require a new build/deploy to update their delivered HTML and sitemaps. Client metadata revalidation alone does not replace the published artifact. Automating rebuilds after relevant administrative changes remains part of the deployment task.
