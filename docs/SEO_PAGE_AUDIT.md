# SEO page audit — title, H1, content and search intent

Date: 2026-11-30; live sweep repeated 2026-12-02. Scope: indexable English public pages
in `sitemaps/en.xml`.
Question: does each page's title, H1 and content match what a customer would search,
and is the page's purpose clear enough to win the click?

## Fixed in this pass

- **Best 2027 guides:** the stack header rendered a second, route-name H1
  (`best/[slug]`, `best/index`) above the real article H1. Registered both routes in
  the locale layout with `headerShown: false`; each page now has one meaningful H1
  (for example `Best queue management apps for 2027`).
- **Browse categories:** the stack header produced an empty H1 and the category name was
  a non-heading `ThemedText`. Hid the header title, promoted the category name to the
  single H1 (`Food & Drink`, `Health & Wellness`, ...).
- **Browse hub:** the stack header still rendered `Browse` as a second H1 above the
  `PublicShell` H1. Removed the header title. A live sweep of all 50 EN sitemap URLs on
  2026-12-02 then reported zero H1 issues.
- **Legal hub canonical:** `/en/legal` 308-redirected to `/en/legal/`, while the sitemap
  and canonical named the redirecting URL. Canonical, sitemap, internal links and
  `_redirects` now use `/en/legal/`.
- **Robots/owner collision:** the broad `Disallow: /*/owner` also matched the public
  `/features/owner` page. GSC URL Inspection reported “Blocked by robots.txt”. Added
  more-specific `Allow: /*/features/owner` and `Allow: /*/features/consumer`; live
  `robots.txt` contains both. GSC may cache robots for up to 24 hours.
- **News:** removed the empty stack-header H1; the editorial page keeps its `Events` H1.
- **Entity pages (org / queue / event):** removed the empty stack-header H1 and changed the
  shared FAQ/section headings from implicit H1s to H2/H3; the entity name remains the only
  H1. Event `Date and time` is now H2.
- **Legal pages:** removed the route-name H1 (`legal/privacy`) and promoted the visible
  document title to H1; the legal hub now has an H1 too.
- **Personal / Business plan pages:** titles and H1s changed from the generic `Personal` /
  `Business` to `Personal plan features — Reminders & Freed-Slot Alerts` /
  `Business plan features — Queues, Analytics & Team Tools`.

## Page-by-page verdict

| Page | Title / H1 intent | Verdict |
|---|---|---|
| `/en/` | Queues, bookings and event registration; free to start. Content mixes product marketing with local discovery feed. | **Mixed but workable.** Title/H1 target organizers; feed serves customers. Do not force one intent without a product decision. |
| `/en/queue-management` | Free queue management app, live monitoring, online queue system. | **Strong.** Title, H1, FAQ and CTA match commercial search intent. |
| `/en/appointment-booking` | Free appointment booking app, services, time slots, staff. | **Strong.** Commercial intent and content match. |
| `/en/event-registration` | Free event registration, QR check-in, capacity, waitlist. | **Strong.** Commercial intent and content match. |
| `/en/pricing` | Pricing for free queue, booking and event app. | **Strong.** Purchase-comparison intent; plans and CTA align. |
| `/en/solutions` | Queue, booking and event solutions by use case. | **Good.** Hub intent clear; industry spokes carry the commercial queries. |
| `/en/solutions/healthcare` | Queue and appointment app for clinics. | **Strong.** Industry search intent and content match. |
| `/en/solutions/beauty` | Queue and booking app for salons and barbershops. | **Strong.** |
| `/en/solutions/restaurants` | Restaurant waitlist and queue app. | **Strong.** |
| `/en/solutions/retail` | Retail queue and service desk app. | **Strong.** |
| `/en/solutions/government` | Queue and appointment app for public services. | **Strong.** |
| `/en/features` | Subscription features for Personal and Business plans. | **Accurate but secondary.** Plan-detail intent, not core product search; hub is fine, spokes now have stronger titles. |
| `/en/features/consumer` | Personal plan features: reminders and freed-slot alerts. | **Fixed.** H1/title now describe the plan, not just “Personal”. |
| `/en/features/owner` | Business plan features: queues, analytics and team tools. | **Fixed.** H1/title now describe the plan, not just “Business”. |
| `/en/how-it-works` | How attnd.io works; roles, flow, no terminal. | **Brand/informational.** Matches a brand-aware visitor; not a first-touch commercial query. Could later add a non-brand “how online queues work” article. |
| `/en/about` | About attnd.io, queues, bookings and events. | **Good.** Brand/trust intent. |
| `/en/download` | Get attnd.io for Android. | **Accurate.** Page is Android-only by product reality (`iOS is coming later`); do not claim iOS. |
| `/en/browse` + category pages | Browse local services and events by category. | **Fixed H1s.** Category pages now have one H1; discovery intent matches the feed. Inventory depth is the remaining constraint. |
| `/en/best/` and 5 guides | 2027 buyer’s guides, comparisons and alternatives. | **Strong after H1 fix.** Commercial comparison intent; table, FAQ and CTA align. Titles are long but keyword-first; monitor CTR. |
| `/en/news/` | Events; independent editorial introduction. | **Soft 404 while empty.** The feed has no editorial events, so Google reports Soft 404; noindex/remove from the sitemap until real articles exist. Do not try to index an empty hub. |
| Org / queue / event entity pages | Entity name, services, date/venue, FAQ. | **Fixed heading hierarchy.** Content matches local discovery/transaction intent; unique inventory copy is the main quality lever. |
| Legal pages | Document title (privacy, terms, etc.). | **Fixed H1s.** Informational/trust pages, not acquisition; canonical English only. |

## Remaining decisions (not changed)

- **Home intent is deliberately split.** The title sells the product; the page also
  exposes local events/services. Changing it is a product/positioning decision, not a
  title tweak.
- **`/features` is plan detail, not a feature catalogue.** If we want to chase
  “queue app features” searches, build a separate product-features page; don’t overload
  the subscription hub.
- **Entity pages win on inventory depth.** Titles and H1s are now clean; the next gain is
  unique, localized org/queue/event copy and real bookings, not more heading edits.
- **Best-guide CTR watch.** Titles are keyword-rich but long; after indexing, compare CTR
  at positions 1–10 and shorten only if the snippet truncates badly.
- **Locale fallback is a translation-publishing gap, not an H1 bug.** The 2027 guide
  pages are now localized in every exported locale. The four exact plan strings
  (`features.owner.h1/seoTitle`, `features.consumer.h1/seoTitle`) are still unpublished
  in 40 locales, so those pages use a localized fallback: the translated plan name plus
  the translated `Subscription features` heading. Publishing the four strings upgrades
  the copy automatically. Do not hardcode non-English copy in the client bundle.

## Verification

- Static export: `/en/best/*`, `/en/browse/food`, `/en/news/`, org/queue/event, legal and
  plan pages now expose exactly one H1 (the event page: H1 event name + H2 date).
- Live sweep 2026-12-02: all 50 URLs in `sitemaps/en.xml` returned 200 with exactly one
  H1, indexable robots and a self-canonical. `/en/browse` was the last duplicate-H1 page
  and is fixed; production deploy `https://f31699ab.attndio.pages.dev`.
- Full export audit: 1730/1730 sitemap URLs have a matching HTML file, one H1,
  self-canonical and `index,follow`; 0 missing or mismatched.
- Locale audit: 205 live key pages (41 locales × home, queue-management, both plan pages
  and the 2027 hub) have 0 English title/H1 fallbacks and 0 structural errors. Spot checks
  on RU/ES/PT plan pages confirm localized titles and H1s.
- Crawl-history control: 336 localized best/plan URLs inspected. 108 were already indexed
  with a `lastCrawlTime` before the localized build (101 non-EN); 175 were unknown to
  Google and 53 had other non-indexed states. All 1730 URLs were resubmitted through
  IndexNow (Bing/Yandex 200), the sitemap was resubmitted in GSC, and priority Request
  indexing was queued for RU best/event guide/features consumer and ES/PT/DE/FR best.
  Recheck `lastCrawlTime` after 24–48 hours.
- Focused tests: `public-routes`, `seo-generator`, `organization-profile`,
  `discovery-content`, `entity-seo`, `legal-pages`, `attendance-page-renderer`.
- Build: `npm run build:web` and production Pages deploy completed. Live checks on
  `/en/best/queue-management-2027`, `/en/browse/food`, `/en/org/...`, `/en/events/...`,
  `/en/legal/privacy` and `/en/features/owner` show exactly one H1 each.
