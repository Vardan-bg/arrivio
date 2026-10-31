# Editorial event discovery

Public independent articles live at `/{locale}/news/{id}`. They have no organization,
queue, RSVP, booking, pass, organizer delivery or coordinates. Internal price/free/paid
controls are absent; source-supported pricing can appear in prose. Existing category
illustrations replace third-party posters. Byline and Article JSON-LD author:
**Tanchez V.** The external Event is the subject, not an authored organization.
They use the same event cards, home sections, date/category/city filters and pagination
as attendance events. The public card has no special editorial label, price chip or
participant count. New clients opt into these display-only records with
`includeEditorial=true`; older clients keep the attendance-only response and links.

## Six-month search cycles

Each scope has a fixed `[starts_on, ends_on)` six-calendar-month event window. The
next window starts when this one ends. Country targets remain 1–20 publications.
Reaching a target stops new searches and further AI writing for that country.
Existing articles, including any earlier excess over the target, are retained. New windows have new counters; old
publications and identities remain. Existing articles outside the initial new
window are retained without consuming it. Disabled articles count within their cycle.

Daily limits count **attempts, not posts**. The minimum starts at two. Optional auto
pacing uses `max(configured, min(100, max(2, ceil(remaining targets / days left))))`.
This assumes at least one useful article per attempt, not guaranteed source supply.
A normal attempt examines at most 24 candidates and creates articles up to the
country's remaining target, without an eight-article cutoff;
manual previews and journal overrides write at most one candidate, even on failure,
and create at most one private draft. Bounded repair stays on that same candidate. A source
batch does not consume one attempt per article. The five-minute scheduler spreads
allowance across the UTC day while the backend/master switch are active. Scope
advisory locks serialize workers/manual runs. Publication rereads master/country
controls after model work. The admin's Run one search action explicitly publishes
one search batch while automatic import is paused, without enabling the schedule.
It still respects country controls and the daily allowance. Generate one draft
always creates at most one private article. There is no separate 20-article pilot cap.

## Discovering and learning sources

Initial source: keyless Wikidata. Direct pages support Event JSON-LD, ordinary HTML,
RSS/Atom text and observed ItemList links. Structured facts are preferred; otherwise
existing AI connections extract bounded page text. No paid search/reader service,
browser renderer, CAPTCHA bypass or archive dependency is used.

Up to three ranked existing sources are tried. If none yields an article, the model
may propose three public local/municipal/news/tourism/calendar/feed addresses. This
is URL suggestion followed by real HTTP validation, **not a live general search API**.
The model has no live browsing, so these are guesses until the crawler validates them.
Unreadable, redirecting and JS-only pages are skipped. A proposed page is saved only
after it yields eligible unique facts. Selected or proposed event-detail URLs are
reduced to the nearest event-index/calendar section (for example
`/events/new-year-2026` becomes `/events`); a site root is not assumed to contain
events. A new unavailable/empty proposed path gets one homepage fallback; the working
homepage is saved if it yields useful facts. The reader follows at most two distinct
observed same-origin links, selected from actual page links; it never follows invented
extraction links. It skips unavailable children and tries
the next observed link. Ineligible structured records do not block HTML extraction,
including on child pages and pages with short listing text.

Scores are independent for `(source, country, search language)`: useful facts +3,
empty/unavailable result -1, bounded -20…20. New useful sources are tagged for the
country/search language. The source's actual language may differ from publication
languages. Scores prevent international sources permanently crowding local ones out.

Requests obey robots including redirect targets, reject private/reserved hosts,
pin the checked IP, allow HTTPS only and bound bytes/time/redirects. Extraction
requires observed titles/descriptions/URLs and full-date evidence. Ambiguous numeric
dates are skipped; localized grammatical month forms and CJK dates are supported.
Auto suggestions never grant trusted country fallback: their country evidence must
match. Explicit admin country-scoped sources may permit fallback. Missing times
remain date-only. Source/RSS publication dates are not event dates.

## Identity, decisions and quality

Source identities, official links, facts and conservative edition-title matching
run before generation. Numbered stages/sessions and structured sub-events are
excluded. Whole races are not collapsed into a common season. Shared listing/feed
URLs do not identify all their events as one edition. Disabled identities remain
reserved; consolidated aliases remain hidden and disabled.

Raw source facts, including `facts.title`, `facts.address` and `facts.city`, remain
immutable provenance for source verification, identity markers and duplicate
matching; they are not the public content fields. Like attendance queue
translations, each locale's `translations` entry stores its display title, address
and city alongside the description. Page, cards, SEO and calendar prefer those
translated values and fall back to the raw source facts for older rows. Titles are
translated while preserving proper names, numbers and edition year; locations come
only from the supplied source location, and missing values are never invented.

Decision journal records accepted, duplicate, skipped and failed candidates, source
snapshots, matching article/source/date, criterion and available overlap evidence.
Admins can disable/restore a linked article or explicitly request one draft despite
a duplicate decision. Overrides obey hard eligibility and are idempotent per decision.

Tanchez V. writes the complete description in the first person as one continuous
paragraph of 2–3 sentences total, including personal observations and any reader
recommendation. This limit covers the whole paragraph, not just the introduction.
There is no perspective heading, repeated author name or labelled follow-up section
in the prose. Optional editorial details (significance, category, topic and
source-grounded highlights) appear after it as compact bold-labelled rows; fields
that are empty or already covered by the description are omitted.
The prompt includes a first-person checklist and good/bad examples for all requested
languages. English introductions also have a deterministic first-person check before
the model review; implicit first-person grammar is valid in other languages.
Translated address and city come from the supplied source location (numbers and
proper names preserved); if the writer omits them, the configured text-translation
chain fills them without changing the source facts.
Short or empty source descriptions are accepted when a title, country and date are
known, with a limited-source marker. They still allow a personal observation without
forcing a one-sentence date announcement. Missing facts are not invented.
Older stored introduction/context fields are composed into the same bounded paragraph
for display and SEO; published source text is not rewritten. Local phrase checks compare source wording and same-language opinions
within the last 20 published articles, including CJK text. Recent openings are supplied to the writer. A separate
configured model checks factual claims when available. These are not a web-wide
plagiarism guarantee or a guarantee against all model mistakes.

Each new article stores `usage.timings` with search milliseconds and generation
milliseconds (including translations, retries and review). The admin article list and
detail view expose only these measurements, not the private provider usage object.
If one successful batch produces several articles, their common search time is marked
as shared; writing time is measured separately for each article. Failed searches remain
in the run journal. Older articles show that timing was not recorded; no estimates
are backfilled. This uses existing private JSON storage and requires no new migration.

Drafts are editable. **Published facts, text, dates and venue are immutable and are
not automatically rechecked**, including reschedules and cancellations. An admin may
explicitly publish a past draft: it receives an `outdated` warning marker and an
admin-only Outdated label, while all other hard eligibility failures still block publication.
Visibility and indexing remain admin controls. No publication-rights verification is
claimed.

## Languages

193 countries retain the World Bank 2024 snapshot and 2,374 default targets. Vatican has no
invented population. Country generation defaults use actual system codes, including
unpublished languages: every configured enabled system language, with English required.
India defaults to en/hi/bn/te/mr/ta/ur/gu/kn; the four-language cutoff is removed
from generation, country settings and draft editing. Generation response allowance
scales with the number of requested languages. Guarded data
migration preserves admin overrides. JSON provenance lists unsupported omissions;
English-only output is a fallback, not an assertion about local/official languages.
Source language and publication language are independent.

Only English UI labels are bundled. Other UI resources must be regenerated and
published through Languages; adding English feature strings does not overwrite
published locale resources. Article and interface translations are separate.

## Admin, calendar, SEO and rollout

Direct `/admin/editorial`, `/admin/languages`, `/admin/indexing` etc; obsolete routes
have no redirects. Import tabs: Overview, Articles, Countries, Sources, AI connections,
Decision journal. Keys are encrypted server-side and never returned. Enabled custom
connections take priority; the system chain is used only when none is enabled.

Calendar choices open Google Calendar or Outlook's editor, or download `.ics`.
Native links use the existing external-browser behavior; calendar-app handoff depends
on the device. Unknown times remain all-day dates.

Search indexing includes Editorial, individual switches, and a bulk switch for
existing articles/default for future imports. Non-indexable articles remain public.
Canonical/hreflang use exported locales; sitemaps only include published indexable
articles. Changes require the normal build/deployment to replace deployed HTML.
No hosted migration, production deployment or rebuild hook occurred.

Migrations: `20261106000100` through `20261106000700`; additive schema before code.
The fifth migration expands only India's previous default and preserves customized selections.
The sixth queues public editorial changes for the existing static deployment worker.
The seventh corrects former population-derived defaults: 1 below 100,000,
2–19 from 100,000 to below 100 million, and 20 at or above 100 million.
Explicit edition years survive cross-year postponements; calendar-year changes alone
do not permit republishing the same named edition. Disabled source URLs stay disabled
when rediscovered. Redirected directory URLs provide the base for relative links, and
robots wildcard matching uses ordered literal searches without backtracking regexes.
Publishing a draft saves its visible edits atomically; competing saves receive a
conflict after publication. Accepted audit entries commit with each generated article.
The deployment manifest and IndexNow allow public news paths; post-export metadata
reads paginate all articles, and primed discovery feeds select newest publications.
Sitemap validation accepts both `news.html` and Expo's `news/index.html` export.
Server rollout requirements are in [DEPLOYMENT.md](DEPLOYMENT.md#editorial-event-import-release-and-operations).
Rollback: pause worker, retain new columns/tables/audit. Previous workers use post
limits and can recheck sources; do not restart them with automatic import enabled.
