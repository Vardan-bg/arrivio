# Local discoverability audit — 20 October 2026

Baseline: commit `e0b97bb`, local Docker data, en/es static export, no production host.
Build duration: **92.49 seconds**. The benchmark measures one local build, not a
load test or a public crawler visit.

| Measurement                                       | Before implementation |
| ------------------------------------------------- | --------------------: |
| Files                                             |                   246 |
| HTML files, including nonindexable routes/aliases |                   199 |
| Total bytes                                       |            16,723,906 |
| Largest file                                      |       4,750,194 bytes |
| Unique sitemap URLs                               |                    93 |
| HTML with indexable metadata (includes aliases)   |                   115 |
| Organization / Service / Event documents          |           42 / 27 / 7 |

Confirmed gaps: seven static event documents asserted remaining capacity;
Expo's internal sitemap HTML lacked canonical/title/description; cancellation
history and durable publish acknowledgements were missing. These were addressed
in the local implementation.

## Verified implementation

Final local export: **14.97 seconds with warmed caches**, 253 files,
17,203,877 bytes, largest file 4,784,608 bytes, 204 HTML files,
92 sitemap URLs and **zero strict-audit issues**. Warm-cache time is not a
controlled performance comparison with the initial build. One earlier event
expired during the session and correctly left the export.

The manifest contains 54 canonical entity documents: 21 organizations,
27 services/series and six dates. The HTML audit also counts organization browse
aliases (42 Organization nodes); these are not extra canonical entities.
No static remaining-capacity or fixed InStock claim remains.

Regression proof: the full gate passed 477 client tests, 530 backend Vitest tests
and two data-generator tests. Thirteen existing backend tests are skipped.
The final formatting/access-validation corrections also passed their focused
checks. The commit hook repeats the client/type/lint gate.

Real exported HTML browser checks: **11 passed, two skipped**. English
organization/queue/event and Spanish queue/event facts and matching FAQs work
both without JavaScript and after hydration. Every one of the 92 manifest URLs
returned the expected HTML hash. The two Spanish-organization cases have no
eligible fully translated organization fixture in the local dataset; this is a
coverage gap, not a successful Spanish-organization browser test. Partial content
translations do not become indexable fallback-language duplicates.

Browser checks also exercised sign-in, the protected owner report, an explicit
search topic, audit creation, observation persistence, frozen-cohort repeat,
Spanish owner copy and the admin panel. The synthetic observation and both
temporary runs were deleted afterwards. Desktop and 390px phone screenshots
were inspected locally. A real Spanish date hydration mismatch was found and
fixed by avoiding ICU-dependent date/time connectors.
Fee copy and Offer names refer specifically to registration: a free queue booking
does not imply a free underlying professional service.

The automated export regression is reproducible with
`npx playwright test --config e2e/discovery-export.config.ts` after a local build
and preview API are available. It uses installed Chrome by default; override
`PLAYWRIGHT_CHANNEL` when needed. Runtime/test logs and screenshots stay ignored
under `.tmp/`.

Static-first remains the initial architecture: the measured build is small
enough for a coalesced external worker and atomic static deployment. Every
additional locale multiplies entity HTML; no claim has been made that this
benchmark proves capacity at 40 locales or thousands of events.

## Evaluation contract

The initial question cohort is deterministic and generated per entity/locale:
branded questions, discovery questions, and direct-URL extraction questions.
Missing dates/locations omit dependent questions. A neutral topic can replace the
description excerpt. Questions and expected facts are persisted at run creation;
follow-up runs retain the original cohort. Discovery citation rates are kept
separate from the easier direct-URL extraction tests. An unanswered or failed
attempt remains visible in coverage. Unknown fact accuracy/mentions stay unknown.

Public-product observations are entered by a person in the owner panel. No API
experiment is represented as a ChatGPT/Claude/Perplexity consumer-product result.
No external response baseline or improvement claim exists yet: a public domain
has not been selected. Requirements and the live pilot procedure belong in
[DEPLOYMENT.md](DEPLOYMENT.md).
