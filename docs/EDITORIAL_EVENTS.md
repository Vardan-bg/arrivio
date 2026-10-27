# Editorial events

Independent, public editorial articles live at `/{locale}/news/{id}`. They do
not create a queue, organization, booking, RSVP, QR pass or organizer notice.
There are no price fields, admission labels, coordinates or external images.
The home page links to the editorial catalog; it supports country, city,
category, localized topic and date filters. The existing category vector covers
are reused consistently across translations.

## Operation

Platform dashboard → Event import. Automatic publication starts **disabled**.
The platform workspace has one Settings-menu entry, a grouped desktop sidebar
and a section selector on smaller screens. SEO, Languages, Organizations,
Discovery health, Promotions and Support bots share that workspace. Old SEO
and discovery routes are removed without redirects. Direct section URLs include
`/admin/editorial`, `/admin/languages` and `/admin/indexing`; organization-only
reviewers retain their previous protected review screen.

Event import is split into Overview, Articles, Countries, Sources and AI
connections. Overview contains only the operating controls, estimate and
one-event test. Articles has server-backed search/status filters and pagination;
its separate editor dialog keeps language edits together and shows a preview.
Source and connection forms appear only after Add. Country editing also uses
a dialog. Mobile counters are compact so the daily controls remain prominent.

Configure an enabled AI connection, or select system models when no custom
connection is enabled. Connection keys are encrypted using the existing server
secret envelope; keep its encryption key stable. Keys never enter a client
response. Custom connections do not fall back to the system chain on failure.

Daily throughput is editable from 1–100, initially 2. The adjacent estimate is
`ceil(sum(max(0, quota - first_publications)) / daily_limit)` for enabled
countries. Disabled publications still count and retain their identities.
This is a capacity estimate, conditional on sufficient eligible sources, not
a guaranteed delivery date. Quotas do not reset monthly.

The supplied 193-country list has 2,304 initial places using World Bank 2024
SP.POP.TOTL data, snapshotted with provenance in
`backend/src/shared/editorial-countries.json`. Vatican has no World Bank row;
its quota is 1, with no invented population. Initial language choices are
editable editorial defaults, not a complete list of official languages.

The worker considers events from today through one year ahead. It checks
every five minutes, handles at most one new article per pass, spreads the
daily allowance over two UTC windows, and limits attempts to four times the
daily publication allowance. Manual preview/publish runs also create at most
one event and consume the attempt budget. Preview creates a private draft;
publishing it later respects enabled settings and current country/daily quotas.
An advisory lock serializes replicas. Runs and outcomes persist in Postgres.

## Free discovery

Wikidata is the default keyless, free source (CC0 structured facts). Country
entities are resolved and checked by ISO code; bounded text-index searches for
the current and following year precede entity reads and bounded event-class
checks. Year/month-precision dates are never promoted to exact days. English
labels are preferred, then the country's selected content languages.

Direct HTTPS Event JSON-LD pages and ItemList listing pages can be added to
the source list, with an optional country. International sources precede local
ones. Direct crawling respects robots allow/disallow, refuses cross-origin
redirects, pins validated public DNS addresses, and caps time, bytes, depth
and linked-page requests. Unknown HTML formats are skipped, not guessed.
No paid search service or paid discovery fallback is used.

Coverage is limited: the initial open-data source does not contain every
local event. Country/source shortfalls are visible as skipped runs. Adding
local official calendars with structured pages expands coverage without
needing an API for each UI language. This version does not bypass access
controls, run a general browser crawler, or parse arbitrary RSS/ICS feeds.

## Content and quality

Source facts, URLs and external IDs are kept separately from editorial text.
Canonical URL markers, provider IDs, fact fingerprints and conservative edition-title
matching run before model calls. Numbered stages/sessions and structured sub-events
are hard exclusions. Wikidata stage classes use P361 to identify their edition;
whole races remain independent of their season. Same-name date/venue changes and
close edition subtitles favour rejection. Different years remain separate.
Consolidated aliases use `merged_into`, remain disabled, retain their history and
are excluded from the library and quotas. Multiple source records attach to one article.
Disabled identities stay reserved. Translations are versions of one event,
not additional quota entries. Reused annual URLs include the edition year.

The Curious Observer prompt uses the byline **Tanchez V.**, generates up to three
sentence entries and automatically appends a first-person author opinion and
audience suggestion. Admins can edit or remove the commentary. Article JSON-LD
uses a Person author; the external Event is the article subject. Sparse Wikidata
sources are restricted to one factual sentence without highlights. Output is validated and a separate model call (another configured model when
available) must approve it against source facts. Rejected assertions are supplied to a bounded
repair attempt; unresolved factual issues prevent storage/publication. This
automated review reduces hallucinations but does not establish that the source
itself is true. The local Tour de France examples have been consolidated into
one article, preserving the published address and source identities.

Country-only locations, unknown times and single-source open data are permitted
and flagged for admin attention. Admins can edit/remove editorial fields or
disable a publication. Automated updates preserve their text. A due future
publication is rechecked per scheduler pass; date changes update factual
metadata/calendar and flag attention, while confirmed cancellation disables
the article. Failed rechecks remain visible as warnings.

## SEO and deployment

Only published safe columns are readable through anonymous/authenticated
PostgREST. Import controls, keys, run diagnostics, identities and raw snapshots
are backend-only. Published articles have Article + Event facts, actual
publication/modification timestamps and localized canonical/hreflang. There
are no offers, prices or geographic coordinates in structured data. Date-only
events stay date-only in calendar exports. Hydration keys differ by article
and list page.

`generateStaticParams` exports only existing article translations intersected
with the build's locale set. Sitemaps only include actual exported pages.
Runtime-only pages use the existing noindex shell until the next web export.
Publishing/disabling a DB row does not replace already deployed static HTML:
run the ordinary web build and deploy separately. No production migration,
hosting deployment or scheduled build hook is part of this change.

Migrations: `20261106000100_editorial_events.sql` and
`20261106000200_editorial_merged_duplicates.sql`. Apply the additive schema before
the new application code. For rollback, restore the previous application while
leaving aliases disabled and the additive column/constraint in place; retain
the source audit. Apply locally before tests;
do not reset or migrate hosted data as part of a development smoke test.
