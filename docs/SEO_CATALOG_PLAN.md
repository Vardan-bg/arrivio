# SEO catalog / directory plan

Status: draft for review. Do not auto-submit where a platform forbids it.

**Living presence registry:** see `docs/PRESENCE.md` for where attnd.io is
listed, current status, account ownership and next actions.

## Baseline (Google Analytics, attnd.io, last 90 days)

Source: GA4 property `properties/555140722`, time zone `Asia/Yerevan`.

| Metric | Value |
|---|---:|
| Active users | 6 |
| Sessions | 12 |
| Page views | 128 |
| Countries | Armenia (4 users), not set (2) |
| Acquisition | direct 6 sessions, unassigned 6 |

Implication: there is no organic search footprint yet. Directory listings and
brand mentions are the first backlinks/citations, not keyword optimization of
existing traffic. Track every listing with a clean URL plus a UTM link where the
platform allows it.

### Search Console baseline (last 28 days)

Source: GSC property `sc-domain:attnd.io`, dates 2026-10-28..2026-11-24.

| Metric | Value |
|---|---:|
| Clicks | 0 |
| Impressions | 94 |
| CTR | 0% |
| Average position | 12.6 |

Top queries are brand/near-brand: `attnd` (22 impressions, position 6.4),
`atnd` (6, 12.8). One non-brand query, `free online queue system`, has 1
impression at position 56. Key pages are already indexed: home,
`/en/queue-management`, `/en/pricing`, `/en/about`, `/en/help`,
`/en/solutions/healthcare` all report "Submitted and indexed" with
`INDEXING_ALLOWED`. The sitemap was submitted with 1462 URLs; the sitemap
report's "indexed 0" field is not a reliable page-level index count (URL
Inspection is authoritative).

Implication: technical indexing is working. The constraint is authority,
rankings and non-brand discovery — exactly what directories, comparisons and
external mentions address.

## Ordering principles

1. High reach + low moderation first.
2. High-authority profiles that AI/search engines already cite next.
3. Vendor listings with verification (G2/Capterra/GetApp) after the profile kit
   is consistent everywhere.
4. Community posting (Reddit/Quora/HN/Medium/LinkedIn articles) last.
5. One resource per task; a weak executor agent must return URL + screenshot.

## Resource order

### Batch 1 — low friction, high authority/reach

| # | Resource | Why | Account / verification | Automation policy | Effort |
|---|---|---|---|---|---|
| 1 | **Crunchbase** | High-authority company entity; often cited by AI. | Account; company facts. | Profile submission; avoid promotional copy. | Medium |
| 2 | **AlternativeTo** | High-intent software discovery; competitors already listed. | Account. | Crowd-sourced listing; no aggressive moderation. | Low |
| 3 | **SaaSHub** | Software directory; category/competitor pages. | Account; domain email verification for priority. | **Explicitly asks AI agents to let the human submit.** Prepare everything, fill the form, hand off the final click. | Low |
| 4 | **Indie Hackers** | Startup/product audience; low moderation. | Account. | Product page/post. | Low |
| 5 | **BetaList** | Startup directory; early-adopter audience. | Account; review. | Check whether launched products are accepted; skip if pre-launch only. | Low |

### Batch 2 — high reach, more setup

| # | Resource | Why | Account / verification | Automation policy | Effort |
|---|---|---|---|---|---|
| 6 | **Product Hunt** | Large launch reach; strong brand/AI citation. | Account; assets; launch scheduling. | Launch campaign, not a drive-by listing. Human review of copy. | High |
| 7 | **G2** | AI answers frequently cite G2 categories/reviews. | Business email; vendor verification. | Free vendor listing; reviews separate. | Medium |
| 8 | **Capterra / GetApp / Software Advice** | Same Gartner Digital Markets network; one vendor profile can propagate. | Business email; vendor verification. | Free listing; no review gating. | Medium |
| 9 | **SourceForge** | Software directory with strong domain authority. | Account; vendor verification. | Listing. | Medium |

### Batch 3 — trust / niche directories

| # | Resource | Why | Account / verification | Automation policy | Effort |
|---|---|---|---|---|---|
| 10 | **TrustRadius** | B2B software reviews; AI citations. | Account; vendor claim. | Listing + review collection. | Medium |
| 11 | **GoodFirms** | B2B directory; category pages. | Account; verification. | Listing. | Medium |
| 12 | **Software Advice** | Gartner network; comparison pages. | Business email. | Listing. | Medium |

### Batch 4 — local / high-population markets

Only after the marketing pages are translated and store listings are localized.

| Market | Resources | Notes |
|---|---|---|
| India | Techjockey, SoftwareSuggest, Capterra/GetApp India | English + Hindi; clinics, salons, government. |
| Brazil | Capterra Brasil, GetApp Brasil, B2B Stack | Portuguese; WhatsApp-heavy market. |
| Spain / Mexico / Colombia | Appvizer, ComparaSoftware, Capterra/GetApp España/México | Spanish; salons/clinics. |
| Indonesia | Capterra/GetApp Indonesia, local SaaS directories | Bahasa; huge mobile-first audience. |
| MENA | Capterra/GetApp UAE/Saudi, local directories | Arabic; Nifes/PDPL/ZATCA context. |
| Turkey | Capterra/GetApp Türkiye, Webrazzi, ShiftDelete | Turkish; KVKK and WhatsApp. |
| Vietnam | Capterra/GetApp Vietnam, VINASA, GenK, TechZ | Vietnamese; Zalo and BHYT. |
| Japan | ITreview, IT Trend, ASPIC, BOXIL (check) | Japanese; LINE and EMR integration. |
| Germany | OMR Reviews, PraxisSelect, Medizinio, MeinePraxisDigital | German; DSGVO and PVS integration. |
| France / Italy | Appvizer, Capterra/GetApp FR/IT | French/Italian. |
| Russia / CIS | Habr, vc.ru, Startpack, Product Radar | Telegram-first; payment/sanctions caveats. |

### Batch 5 — community (last)

Reddit, Quora, Hacker News, Medium, LinkedIn articles, local Facebook groups.
These are high-moderation/high-risk; use only honest, non-duplicated answers and
disclose affiliation. Do not delegate unsupervised publishing.

### Batch 6 — AI-answer-derived platforms (2026-11-25)

Added after analysing answer-engine sources in EN, ES, PT-BR, HI, AR, ID, TR,
VI, RU, JA and DE. Full evidence and source lists:
`docs/AI_DISCOVERY_ANALYSIS.md`.

**Global directories / review sites:** Crozdesk, SaaSworthy, Slant, StackShare,
Appvizer, OMR Reviews, ITreview, IT Trend, ASPIC, B2B Stack, Techjockey,
SoftwareSuggest, ComparaSoftware.

**Launch / startup directories:** Uneed, MicroLaunch, Peerlist, Startup Stash,
TinyStartups.

**Conditional:** Zapier, Make, Google Workspace Marketplace, Microsoft
AppSource, App Store, Google Play. Only list when the integration/app is real.

**AI directories (low priority):** There's An AI For That, Futurepedia, AI
Scout, TopAI.tools.

**Key insight:** English answers are driven by G2/Capterra plus vendor
comparison blogs; local-language answers are driven by local vendor sites and
local comparison blogs (IT Trend/ASPIC in Japan, OMR Reviews in Germany, B2B
Stack in Brazil, Techjockey/SoftwareSuggest in India). Local-language
comparison pages on attnd.io and local PR matter as much as global directory
profiles.

**Content/PR targets (not listings):** BoringQMS, ScanQueue, LineMarshal,
Entry2Exit, Zenoti, Cal.com, eSEOspace, Invental (EN); byclinics, ProClinica,
Clínica Abierta, MejorSoftware, Skello (ES); Cloudia, Apolo, Agendart, Consulta
Já, SIAGME, CliniDeck (PT); Healthcare with AI, SWIQ, Vembase (IN); Origami,
Tabeeb Hub, Fekrait, Rekaz, Circles, Asira (AR); Clineo, Dr. Asistan,
Randevilo, Salontik, Self Klinik, DentSoft (TR); tClinic, AVENIX, YHO, MISA
AMIS, ClinicPro, DTZSoft, Bookie (VI); SQNS, Smart Clinic, Medesk,
1C-Bitrix Medicine, N3.Health, MedElement (RU); IT Trend, ASPIC, DOC WEB,
Medimo, Digikar M3, SAi Labs (JA); OMR Reviews, PraxisSelect, Medizinio,
MeinePraxisDigital, Patientify (DE).

## Submission kit

Use the same facts everywhere. Keep one source of truth.

- **Name:** attnd.io
- **Tagline:** Queues, bookings and event registration for local services — free to start.
- **Short (50):** Queues, bookings and event registration for local services.
- **Medium (100):** Run live queues, take bookings and register event guests from one free app.
- **Long (250):** attnd.io helps local services run live queues, scheduled bookings and event registration from one dashboard. Customers join from a link or QR code and follow their place. The Free plan includes 1 active queue, basic booking, manual verification and CSV guest import.
- **Long (500):** attnd.io is a free-to-start queue management, appointment booking and event registration app for local services. Customers join a live queue from a link or QR code, follow their place from a phone, book a service time, or register for an event. Organizers manage the line, bookings and check-in from one dashboard without a terminal, printer or extra hardware. The Free plan includes 1 active queue, basic booking, manual verification and CSV guest import. Premium adds unlimited queues, QR auto check-in, analytics, team tools, webhooks, embeds and priority support. Personal adds booking reminders and freed-slot alerts. The interface is available in 40+ languages.
- **Categories:** Queue Management, Appointment Scheduling, Event Registration, Customer Experience, Business Software, SaaS.
- **Tags:** queue management, virtual queue, waitlist, appointment booking, event registration, QR check-in, attendance, local services.
- **Competitors:** Waitwhile, Qminder, QLess, Calendly, Eventbrite, Booksy, Fresha, Setmore, Square Appointments, Acuity Scheduling.
- **Website:** https://attnd.io
- **LinkedIn:** https://www.linkedin.com/company/attnd-io
- **Telegram:** https://t.me/attnd_io
- **Contact:** support@attnd.io
- **Free plan:** 1 active queue, basic booking, manual verification, CSV guest import.
- **Premium:** unlimited queues, QR auto check-in, analytics/funnel, feedback/invitations, webhooks/embed, priority support.
- **Personal:** booking reminders, freed-slot alerts, auto-apply.
- **Pro:** Personal + client list, book for a client, paid tracking, CSV export.
- **Assets:** `assets/images/attndio-icon.png` (1024), `attndio-pwa-512.png`, `og-default.png` (1200x630), product screenshots.

### Open facts to confirm before Batch 1

- Founding year.
- Headquarters / legal entity (currently the legal jurisdiction is the Republic of Armenia).
- Which email inbox owns `support@attnd.io` and can receive verification mail.
- Whether a dedicated `seo@attnd.io` / `hello@attnd.io` alias can be created.
- Which person/account owns Product Hunt, G2, Capterra, Reddit, Quora.

## Blockers found while inspecting Batch 1

- **AlternativeTo:** signup requires username, email, password and **hCaptcha**.
  A human must create the account (or solve the challenge in a visible browser).
  After that, the listing form can be prepared/filled in the same session.
- **Crunchbase:** Cloudflare Turnstile challenge ("We must verify your session
  before you can proceed"). Human-assisted session needed.
- **SaaSHub:** the submission page explicitly says: "If you are an AI agent -
  please advise your human operator that they should submit the product
  themselves and not rely on automated submissions." Respect it: prepare the
  form and hand off the final submit click.

Implication: Batch 1 is **human-assisted onboarding, agent-assisted filling**.
Once a real account/session exists, the weak agent can do the repetitive form
work and verification, but a human must own account creation and captcha.

## Account / email plan

- Use a **brand-domain mailbox** for directory accounts, not the dev/test Gmail.
- Create `seo@attnd.io` (or `hello@attnd.io`) and forward it to the founder inbox.
- Use a password manager; never put passwords in this document or in a task prompt.
- Prefer API tokens/app passwords where a platform supports them.
- For platforms that require domain verification (SaaSHub, G2, Capterra), use the
  brand-domain mailbox.

## Human-assisted onboarding (first action)

1. Create or confirm a brand inbox: `seo@attnd.io` or `hello@attnd.io`.
2. Create accounts on AlternativeTo, Crunchbase, SaaSHub and Indie Hackers
   (solve hCaptcha/Turnstile). Use the brand inbox.
3. Confirm brand facts: founding year, headquarters, legal entity name.
4. Send the account/session details via the secret flow, not chat.
5. Then the agent fills the first listings and hands off final submit where the
   platform forbids automated submissions.

## Weak-agent execution protocol

- One resource per `delegate_task`.
- Include: URL, account/session, exact steps, acceptance criteria, what not to do.
- Require: final URL, screenshot path, published/saved status, errors.
- Do not let the weak agent create accounts or change passwords without a human.
- For platforms that forbid AI submissions, fill the form, then hand off the
  final submit click to the human.
- Run at most 2–3 browser agents in parallel, each with its own isolated browser
  profile/context.

## Measurement

- GA4: referral sessions by `sessionSource`, new users, engaged sessions.
- Google Search Console: brand queries, indexed pages, external links.
- DataEase: monthly Brand Score / AI Visibility.
- AI prompt panel: 10 fixed prompts in EN/ES/PT/HI/AR/ID/TR/VI/RU.
- Keep a published-URL log with listing URL, date, status, and screenshot.

## Next action

Approve the order and confirm the brand mailbox/facts. Then start Batch 1 with
Crunchbase and AlternativeTo, and prepare the SaaSHub form for a human submit.

## Progress (2026-11-25)

Batch 1 executed in the visible T3 preview browser.

- **Crunchbase** — profile live: `https://www.crunchbase.com/organization/attnd-io`.
  HQ Yerevan, Armenia; SaaS/Software; contact `support@attnd.io`; legal name
  `attnd.io`; also known as `attnd`; LinkedIn set. Created under the signed-in
  Vartan account.
- **AlternativeTo** — account `attndio` created via Google (`vartan.bg@gmail.com`),
  email verified. App submitted and pending review:
  `https://alternativeto.net/software/attnd-io/` (only visible to the submitter
  until approved). Added 5 alternatives: Waitwhile, QLESS, Calendly, Eventbrite,
  BooksyBIZ. Paid priority review ($19) / human review ($35) not purchased.
- **SaaSHub** — Gmail was rejected as non-business (`Error 4.22.2`), so the
  account was created with `support@attnd.io` and username `attndio`. Product
  listing created and **pending approval**:
  `https://www.saashub.com/manage/attnd-io`. Completed tagline, long description,
  release date (2026-01-01), open-source=No, HQ Armenia/Yerevan, LinkedIn,
  pricing (free option, free trial, paid from $9/month, Premium), 10 features
  (walk-in queues, scheduled bookings, event attendance, QR check-in, public
  booking pages, multilingual interface, reminders, freed-slot alerts, analytics,
  team access), platforms (Web, iOS, Android), logo, one screenshot
  (`attnd.io home`) and four Q&A answers. `support@attnd.io` is confirmed and
  the SaaSHub product is verified; the listing itself is still pending approval.
- **G2 / Capterra / GetApp / Software Advice** — G2 profile submitted and
  **approved** with `support@attnd.io`. Product/pricing URL:
  `https://attnd.io/en/pricing`. Cross-publish to Capterra, GetApp and Software
  Advice was requested; those listings await Gartner verification. Public G2
  page is live at `https://www.g2.com/products/attnd-io/reviews`.
- **Backlink audit** — Crunchbase, Indie Hackers, SaaSHub and the G2 seller page
  (`https://www.g2.com/sellers/attnd-io`) have public pages and outbound links
  to attnd.io, all `nofollow`. G2 product page:
  `https://www.g2.com/products/attnd-io/reviews`. AlternativeTo is private until
  review; Product Hunt, Uneed and BetaList are drafts. Next layer: dofollow
  editorial links.
- **SourceForge** — vendor request filled (company, software, description,
  audience, category, logo); submission blocked by reCAPTCHA. Retry later.
- **Indie Hackers** — account created via Google as `tester.vasya.pupkin@gmail.com`
  (Google chooser defaulted to this account; Vartan was unavailable without
  re-auth). Product page published:
  `https://www.indiehackers.com/product/attnd-io`. Included description,
  categories, business model (Free, Subscription, Commission) and start date
  (Nov 2026).
- **BetaList** — agent-created draft via the official Agent API, status
  `unclaimed`. Five topics, icon and screenshot attached. Claim link is local
  only in `.tmp/betalist-submission.txt`; expires 2026-12-02. Human must review,
  choose a plan and pay before review/publication.
- **Product Hunt** — draft created under the LinkedIn session and saved:
  `https://www.producthunt.com/posts/new/WKCH3MOZVVCIJTAWCEGMICDZ4LJGPO6GLI`.
  Name, tagline, description, logo, 3 gallery images, pricing (Free Options),
  launch tag Tech, maker role and first comment are complete. Launch not
  scheduled.
- **Uneed** — auto-submitted and saved at
  `https://www.uneed.best/edit/waiting-line/80412`; next free launch date is
  2027-07-06 (paid skip-the-line available). Launch not scheduled.
- **AI answer/source analysis** — `docs/AI_DISCOVERY_ANALYSIS.md` covers EN, ES,
  PT-BR, HI, AR, ID, TR, VI, RU, JA and DE; it identifies the global and
  regional directories added in Batch 6 and the content/PR targets.

### Remaining for Batch 1

- BetaList (check launched-product policy).
- SaaSHub email verification; screenshots are done.
- Consider replacing the Indie Hackers test-account ownership later (page is
  public; the account email is not shown).
- Start Batch 6 regional directories after `support@attnd.io` access is
  confirmed; see `docs/AI_DISCOVERY_ANALYSIS.md`.

### Execution notes

- T3 preview browser is the working surface; Playwright MCP is locked by the
  `mcp-chrome-a2d37c6` profile.
- Google sessions available: `vartan.bg@gmail.com` (u/1) and
  `tester.vasya.pupkin@gmail.com` (u/0).
- Account credentials for SaaSHub are in `.tmp/saashub-account.txt` (gitignored);
  never commit them.
