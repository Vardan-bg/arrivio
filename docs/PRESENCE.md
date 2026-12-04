# attnd.io presence registry

Single source of truth for **where attnd.io exists online**, what state each
presence is in, who owns the account, and what to do next. Update this file
whenever a listing is created, approved, rejected or removed. SEO strategy,
content planning and outreach should start from this register.

- Last updated: **2026-12-03**
- Owner: Vartan
- Related: `docs/SEO_CATALOG_PLAN.md`, `docs/SEO-GEO-CHECKLIST.md`,
  `docs/search-ai-discoverability-plan.md`

## Status legend

| Status | Meaning |
|---|---|
| `live` | Public page is reachable and indexable (or intentionally noindex). |
| `approved` | Platform approved the listing; public page may take minutes to appear. |
| `pending` | Submitted; waiting for platform review/approval. |
| `draft` | Account/profile created, but the public listing is not submitted. |
| `blocked` | Cannot proceed without captcha, email access, payment or policy change. |
| `planned` | Not started; target for a later batch. |
| `paused` | Deliberately not pursuing now. |

## Owned properties

| Property | URL | Status | Notes |
|---|---|---|---|
| Website | https://attnd.io | `live` | Static Expo export on Cloudflare Pages. 42 locales, sitemap + robots + llms.txt. |
| LinkedIn company page | https://www.linkedin.com/company/attnd-io | `live` | Linked from the site footer and `sameAs`. |
| Telegram channel | https://t.me/attnd_io | `live` | Linked from the site footer and `sameAs`. |
| Crunchbase profile | https://www.crunchbase.com/organization/attnd-io | `live` | Company facts, HQ Yerevan, SaaS/Software. |
| Indie Hackers product | https://www.indiehackers.com/product/attnd-io | `live` | Created under the test Google account; page is public. |
| GitHub | — | `paused` | Source is private; not a public citation target. |

## Software directories and startup listings

| Platform | URL / owner view | Status | Account / verification | Next action |
|---|---|---|---|---|
| Crunchbase | https://www.crunchbase.com/organization/attnd-io | `live` | Vartan account | Keep facts current; add funding/team only when true. |
| AlternativeTo | https://alternativeto.net/software/attnd-io/ | `pending` | `attndio` via Google (`vartan.bg@gmail.com`), email verified | Wait for review. Public page is submitter-only until approved. Paid priority ($19) not purchased. |
| SaaSHub | https://www.saashub.com/attnd-io | `live` (pending approval badge) | `support@attnd.io` (business email), username `attndio`; email confirmed, product verified | Public page live with “Visit the official website” (`nofollow`). Listing still shows pending approval; verified badge is active. |
| Indie Hackers | https://www.indiehackers.com/product/attnd-io | `live` | `tester.vasya.pupkin@gmail.com` via Google | Optionally transfer ownership to a brand account later. |
| BetaList | — (claim link in `.tmp/betalist-submission.txt`) | `blocked` | Agent-created draft; claim expired 2026-12-02 18:15 UTC | No public listing; draft lapsed. Revisit only with a new submission if the launch plan needs it. |
| Product Hunt | https://www.producthunt.com/posts/new/WKCH3MOZVVCIJTAWCEGMICDZ4LJGPO6GLI | `draft` | Signed in via LinkedIn | Draft complete: name, tagline, description, logo, 3 images, pricing (Free Options), launch tags (Tech), maker role and first comment. Launch not scheduled. |
| Uneed | https://www.uneed.best/edit/waiting-line/80412?new=true | `draft` | Signed in via Google (`vartan.bg@gmail.com`) | Auto-submitted and saved. Next free launch date is **2027-07-06**; paid skip-the-line available. Launch not scheduled. |
| G2 | https://www.g2.com/sellers/attnd-io | `live` | `support@attnd.io` seller account | Seller page live with an outbound `nofollow` link to `https://attnd.io/`. Product page: `https://www.g2.com/products/attnd-io/reviews`. Seller portal: `https://my.g2.com/attnd-io/goals_dashboard`; listings at `https://my.g2.com/attnd-io/product_listing`. |
| Capterra | https://www.capterra.com/p/10296389/attnd-io | `live` | Same G2 seller account | **Corrected 2026-12-04:** public copy now describes queue management, appointment booking and event registration (verified live). Two screenshots added; 4/5 listing fields complete (video missing). No reviews yet. |
| GetApp | https://www.getapp.com/all-software/a/attnd-io | `live` | Same G2 seller account | **Corrected 2026-12-04:** long/short description, benefits and tagline now cover queues, bookings and events; two screenshots added; 5/6 fields complete (video missing). Public recheck blocked by Cloudflare. |
| Software Advice | https://www.softwareadvice.com/product/803699-attnd-io/ | `live` | Same G2 seller account | **Corrected 2026-12-04:** public copy now describes queues, appointments and event attendance (verified live); two screenshots added; 2/3 fields complete (video missing). Comparison page with WaitWell exists. |
| SourceForge | https://sourceforge.net/software/vendors/new | `blocked` | reCAPTCHA on the vendor request form | Request form filled (company, software, description, audience, category, logo) but reCAPTCHA blocks submission. Retry in a visible session or solve the captcha. |
| TrustRadius | — | `planned` | Account + vendor claim | B2B reviews; AI citations. |
| GoodFirms | — | `planned` | Account + verification | B2B directory/category pages. |

## Expanded platform universe (AI answer analysis, 2026-11-25)

Added after reviewing answer-engine source patterns in EN, ES, PT-BR, HI, AR,
ID, TR, VI, RU, JA and DE. Full analysis:
`docs/AI_DISCOVERY_ANALYSIS.md`.

### Global directories and review platforms

| Platform | Market / language | Status | Why / next action |
|---|---|---|---|
| Crozdesk | Global / EN | `planned` | Software discovery and comparison; vendor listing. |
| SaaSworthy | Global / EN | `planned` | SaaS directory; vendor listing. |
| Slant | Global / EN | `planned` | Community "best for X" comparisons; create product entry. |
| StackShare | Global / EN | `planned` | Developer/stack discovery; product profile. |
| Appvizer | EU / ES / FR / IT | `planned` | Multi-language comparison; strong in Spain/France/Italy. |
| OMR Reviews | Germany / DE | `planned` | German review site cited by local answers. |
| ITreview | Japan / JA | `planned` | Japanese SaaS review site. |
| IT Trend | Japan / JA | `planned` | Japanese comparison site cited in top results. |
| ASPIC | Japan / JA | `planned` | Japanese SaaS comparison site. |
| B2B Stack | Brazil / PT-BR | `planned` | Brazilian software marketplace. |
| Techjockey | India / EN-HI | `planned` | Indian software marketplace. |
| SoftwareSuggest | India / EN-HI | `planned` | Indian software directory. |
| ComparaSoftware | Mexico / Spain / LatAm | `planned` | Spanish-language comparison site. |
| Uneed | Global / EN | `planned` | Launch directory. |
| MicroLaunch | Global / EN | `planned` | Launch directory. |
| Peerlist | Global / EN | `planned` | Product/profile listing. |
| Startup Stash | Global / EN | `planned` | Startup directory. |
| TinyStartups | Global / EN | `planned` | Startup directory. |

### Conditional / future

| Platform | Requirement | Status | Why / next action |
|---|---|---|---|
| Zapier | Public Zapier integration | `planned` | Integration directory; build first. |
| Make | Public Make integration | `planned` | Integration directory; build first. |
| Google Workspace Marketplace | Google sign-in / Calendar integration | `planned` | Only with a real integration. |
| Microsoft AppSource | Microsoft 365 / Teams integration | `planned` | Only with a real integration. |
| App Store | iOS app live | `planned` | Submit when the iOS build is live. |
| Google Play | Android app live | `planned` | Submit when the Android build is live. |
| There's An AI For That | AI tool directory | `planned` | Low priority; attnd.io is not AI-first. |
| Futurepedia | AI tool directory | `planned` | Low priority. |
| AI Scout | AI tool directory | `planned` | Low priority. |
| TopAI.tools | AI tool directory | `planned` | Low priority. |

## Local / regional directories

Only after the relevant marketing pages and store listings are localized.

| Market | Platforms / sources | Status | Notes |
|---|---|---|---|
| India | Techjockey, SoftwareSuggest, Capterra India, GetApp India | `planned` | English + Hindi; WhatsApp-first booking; clinics, salons, government. |
| Brazil | B2B Stack, Capterra Brasil, GetApp Brasil | `planned` | Portuguese; WhatsApp-heavy market. |
| Spain / Mexico / Colombia | Appvizer, ComparaSoftware, Capterra/GetApp España/México | `planned` | Spanish; salons/clinics; VeriFactu/TicketBai context in Spain. |
| Indonesia | Capterra/GetApp Indonesia, local SaaS directories | `planned` | Bahasa; mobile-first; global comparison blogs currently dominate. |
| MENA | Capterra/GetApp UAE/Saudi, local vendor/news sites | `planned` | Arabic; Nifes/PDPL/ZATCA context in Saudi; Arabic-first required. |
| Turkey | Capterra/GetApp Türkiye, Webrazzi, ShiftDelete | `planned` | Turkish; KVKK and WhatsApp are recurring requirements. |
| Vietnam | Capterra/GetApp Vietnam, VINASA, GenK, TechZ | `planned` | Vietnamese; Zalo, BHYT and national prescription portal. |
| Japan | ITreview, IT Trend, ASPIC, BOXIL (check) | `planned` | Japanese; LINE and electronic medical record integration. |
| Germany | OMR Reviews, PraxisSelect, Medizinio, MeinePraxisDigital | `planned` | German; GDPR/DSGVO and PVS integration. |
| France / Italy | Appvizer, Capterra/GetApp FR/IT | `planned` | French/Italian; Appvizer is the common multi-language entry. |
| Russia / CIS | Startpack, Product Radar, Habr, vc.ru | `planned` | Russian; ЕГИСЗ/ФЭР context; Telegram-first. |
| Nigeria / Kenya / Pakistan / Bangladesh | TechCabal, TechJuice, TechShohor, local startup directories | `planned` | English-first; lower priority until local payment/support exists. |

## Social, community and content

| Channel | Handle / URL | Status | Notes |
|---|---|---|---|
| LinkedIn company page | https://www.linkedin.com/company/attnd-io | `live` | Primary B2B channel. |
| Telegram | https://t.me/attnd_io | `live` | Product updates and support. |
| Reddit | — | `planned` | High moderation. Answer real questions; disclose affiliation. |
| Quora | — | `planned` | High moderation; useful for long-tail questions. |
| Hacker News | — | `planned` | Only for genuine launches/stories. |
| Medium / dev.to | — | `planned` | Republish engineering/product posts with canonical links. |
| YouTube | — | `planned` | Short product demos and feature walkthroughs. |
| Podcasts | — | `planned` | Target local-service and SaaS shows. |
| Guest posts | — | `planned` | Only editorially accepted, no paid link schemes. |

## Content and PR targets (not self-serve listings)

These sources appear in AI answers for queue/booking software. They are outreach
targets, not accounts we can simply create. Full list with per-market notes:
`docs/AI_DISCOVERY_ANALYSIS.md`.

- **English:** BoringQMS, ScanQueue, LineMarshal, Entry2Exit, Zenoti, Cal.com,
  eSEOspace, Invental.
- **Spanish:** byclinics, ProClinica, Clínica Abierta, MejorSoftware, Skello,
  aiempire.software.
- **Portuguese:** Cloudia, Apolo, Agendart, Consulta Já, SIAGME, CliniDeck,
  Koalendar.
- **India / Hindi:** Healthcare with AI, SWIQ, Vembase, Bajaj Finserv.
- **Arabic:** Origami, Tabeeb Hub, Fekrait, Rekaz, Circles, Asira.
- **Turkish:** Clineo, Dr. Asistan, Randevilo, Salontik, Self Klinik, DentSoft,
  ClinicCRM, DentRove, Estora.
- **Vietnamese:** tClinic, AVENIX, YHO, MISA AMIS, ClinicPro, DTZSoft, Bookie.
- **Russian:** SQNS, Smart Clinic, Medesk, 1C-Bitrix Medicine, N3.Health,
  MedElement, Bitrix24.
- **Japanese:** IT Trend, ASPIC, DOC WEB, Medimo, Digikar M3, SAi Labs.
- **German:** OMR Reviews, PraxisSelect, Medizinio, MeinePraxisDigital,
  Patientify.

**ChatGPT source-audit additions (2026-11-25):** `cualsistema.com` (Mexico),
`vitels.in` (India), `stayoff.com.br` (Brazil), `tapway.me` (Russia). These
appeared as the independent comparison sources in ChatGPT's localized answers.

**Competitor alternative pages:** build pages for the vendors ChatGPT actually
cited: Waitwhile, Qminder, Plano, Cliniko, Fresha, CliniQ, Serenna, Nimbo-X,
Simplimed, Feegow, iClinic, Amplimed, Practo, Mawid, Vezeeta, Halodoc,
KlikDokter, DoktorTakvimi, Medisoft, KiotViet, ZibaDesk, YCLIENTS, DIKIDI,
Medods. See `docs/AI_DISCOVERY_ANALYSIS.md` for exact URLs.

## Known backlinks / citations

Track every public mention. A listing that is `pending` does not count as a
backlink yet.

| Source | Public URL | Status | Outbound link to attnd.io | `rel` / notes | First seen |
|---|---|---|---|---|---|
| Crunchbase | https://www.crunchbase.com/organization/attnd-io | `live` | Yes (`https://attnd.io/`) | `nofollow noopener noreferrer` | 2026-11-25 |
| Indie Hackers | https://www.indiehackers.com/product/attnd-io | `live` | Yes (`?ref=indiehackers.com`) | `nofollow noopener` | 2026-11-25 |
| SaaSHub | https://www.saashub.com/attnd-io | `live` (pending approval badge) | Yes (`https://attnd.io/`) | `nofollow`; email verified | 2026-11-25 |
| G2 seller page | https://www.g2.com/sellers/attnd-io | `live` | Yes (`https://attnd.io/`) | `nofollow`; product page: `https://www.g2.com/products/attnd-io/reviews` | 2026-11-25 |
| Capterra | https://www.capterra.com/p/10296389/attnd-io | `live` | Yes (vendor profile) | `nofollow`; wrong “attendance tracking” copy | 2026-12-03 |
| GetApp | https://www.getapp.com/all-software/a/attnd-io | `live` | Yes (vendor profile) | `nofollow`; wrong “attendance tracking” copy | 2026-12-03 |
| Software Advice | https://www.softwareadvice.com/product/803699-attnd-io/ | `live` | Yes (vendor profile) | `nofollow`; wrong “attendance tracking” copy | 2026-12-03 |
| AlternativeTo | Private until review: https://alternativeto.net/software/attnd-io/ | `pending` | No public link yet | “Only you can see this app right now” | 2026-11-25 |
| Product Hunt | Draft only (no public URL) | `draft` | No | Not launched | 2026-11-25 |
| Uneed | Draft only: https://www.uneed.best/edit/waiting-line/80412 | `draft` | No | Launch not scheduled; next free date 2027-07-06 | 2026-11-25 |
| BetaList | Claim link only in `.tmp/betalist-submission.txt` | `blocked` | No | Claim expired 2026-12-02; draft lapsed | 2026-11-25 |

All seven live directory/profile links (Crunchbase, Indie Hackers, SaaSHub, G2,
Capterra, GetApp, Software Advice) are currently `nofollow`. They help discovery
and AI citations but do **not** pass PageRank. For authority, the next layer must
be dofollow editorial links (local comparison articles, guest posts, partner
pages) — see `docs/AI_DISCOVERY_ANALYSIS.md`.

## Measurement baseline

| Source | What it tells us | Current baseline |
|---|---|---|
| GA4 `properties/555140722` | Traffic, acquisition, engaged sessions | 28d: 27 sessions, 2 organic (Google Play); Armenia/direct |
| Search Console `sc-domain:attnd.io` | Queries, impressions, indexation | 28d: 290 impressions, 0 clicks, avg position 16.5 |
| Bing Webmaster | Search performance + AI Performance | 3M: 0 clicks/0 impressions; 0 AI citations |
| Yandex Webmaster | Pages in search, queries, ИКС, Alice AI | Host verified, `NOT_LOADED`; 0 data |
| DataEase | Brand Score / AI Visibility | 71/100 overall; AI Visibility 28/100 |
| GSC sitemap | Indexable URL coverage | 1724 URLs submitted |
| Backlink checks | New citations and authority | Capterra/GetApp/Software Advice now live (nofollow) |

## Account ownership and access

| Account | Used for | Owner | Notes |
|---|---|---|---|
| `vartan.bg@gmail.com` | Google, GSC, GA, Crunchbase, AlternativeTo | Vartan | Primary brand owner. |
| `tester.vasya.pupkin@gmail.com` | Indie Hackers (temporary) | Dev/test persona | Public page only; email not shown. Consider transferring later. |
| `support@attnd.io` | SaaSHub, G2, directory verification | Brand mailbox | Confirmed and actively used for vendor verification. |
| Product Hunt | Draft launch | LinkedIn session | Signed in via LinkedIn; no separate password stored. |
| Uneed | Launch listing `attndio` | Google `vartan.bg@gmail.com` | Auto-generated listing; launch unscheduled. |
| `.tmp/saashub-account.txt` | SaaSHub local credential note | Local only | Gitignored. Never commit. |

Passwords are **not** stored in this document. The known login/password pairs
and OAuth notes live in the local, gitignored vault
`.tmp/presence-credentials.md`. Do not commit that file or copy its contents
into this register. Use a password manager as the long-term source of truth and
the secret flow for sharing.

## Open issues

1. `support@attnd.io` is confirmed and in use for SaaSHub; use it for G2/Capterra
   and other vendor accounts.
2. G2 profile is **approved and live**; Capterra, GetApp and Software Advice are
   live via cross-publish. Descriptions were corrected on 2026-12-04; GetApp
   public copy still needs a post-Cloudflare recheck.
3. AlternativeTo is pending review; SaaSHub is live with a pending approval
   badge. Do not submit duplicates.
4. Indie Hackers is owned by the test Google account; transfer if a brand
   account is created.
5. BetaList claim expired 2026-12-02; draft lapsed. No public listing.
6. Product Hunt draft is ready but not scheduled; decide launch timing.
7. G2 seller edits can work in a visible browser session; DataDome may still
   block automated access.
8. No backlink monitoring tool is configured; check GSC Links and DataEase
   monthly.

## Next 10 actions

1. Recheck the GetApp public page after Cloudflare clears; then add screenshots
   or missing fields requested by any of the four marketplaces.
2. Add Appvizer (EU), OMR Reviews (DE), ITreview/IT Trend/ASPIC (JP), B2B Stack
   (BR), Techjockey/SoftwareSuggest (IN), ComparaSoftware (MX/ES).
3. Publish local-language comparison pages for ES, PT-BR, HI, AR and ID; add
   TR/VI/RU/JA/DE as capacity allows.
4. Schedule or launch the Product Hunt draft when the launch plan is ready
   (draft already has assets, pricing, tags and first comment).
5. BetaList claim expired; resubmit only if the launch plan needs a new draft.
6. Create SourceForge, Crozdesk, SaaSworthy, Slant and StackShare profiles.
7. Outreach to the content targets in `docs/AI_DISCOVERY_ANALYSIS.md`; no paid
   undisclosed links.
8. Add local trust signals where true: WhatsApp/Zalo/LINE/Telegram reminders and
   local compliance notes (KVKK, PDPL, VeriFactu, BHYT, ЕГИСЗ).
9. Collect the first 5 honest G2/Capterra reviews; they unlock category grids,
   badges and buyer trust.
10. Review GA4/GSC/DataEase/directory referrals monthly and update this register.

## Change log

| Date | Change |
|---|---|
| 2026-11-25 | Register created. Crunchbase and Indie Hackers live; AlternativeTo and SaaSHub pending; SaaSHub profile, pricing, 10 features, platforms, logo, screenshot and Q&A completed. |
| 2026-11-25 | Added AI answer/source analysis (`docs/AI_DISCOVERY_ANALYSIS.md`) and expanded the platform universe: global directories, regional directories (EU, DE, JP, BR, IN, MX), launch directories, integration/app marketplaces and AI directories. |
| 2026-11-25 | Created an unclaimed BetaList draft via the agent API. Claim link is local-only in `.tmp/betalist-submission.txt`; payment and review are human steps. |
| 2026-11-25 | Audited ChatGPT's live citations (`utm_source=chatgpt.com`): localized recommendations are vendor-site-driven, with only a few independent comparison blogs. Added exact URLs and competitor-alternative targets. |
| 2026-11-25 | Product Hunt draft created and completed (assets, pricing, tags, maker, first comment). Uneed auto-submitted and saved; next free launch 2027-07-06. |
| 2026-11-25 | SaaSHub email confirmed and product verified. G2 profile submitted, **approved** and live; cross-publish to Capterra/GetApp/Software Advice requested and pending verification. SourceForge vendor request filled but blocked by reCAPTCHA. |
| 2026-11-25 | Backlink audit: Crunchbase, Indie Hackers, SaaSHub and the G2 seller page have public pages and outbound links (all `nofollow`). G2 product page: `https://www.g2.com/products/attnd-io/reviews`. AlternativeTo is private until review; Product Hunt/Uneed/BetaList are drafts. |
| 2026-12-03 | Capterra, GetApp and Software Advice are now **live** via G2 cross-publish, but all three describe attnd.io as attendance/workforce tracking, not queues/bookings/events. URLs added; copy correction is the next action. BetaList claim expired 2026-12-02 and the draft lapsed. |
| 2026-12-04 | G2 seller portal access confirmed. Corrected Capterra, GetApp and Software Advice descriptions to queue management, appointment booking and event registration; added queue/booking/event benefits and tagline on GetApp. Added two product screenshots to each marketplace. Capterra and Software Advice verified live; GetApp saved in the portal, public recheck blocked by Cloudflare. Listings now 4/5, 5/6 and 2/3 complete; only video remains on each. |
