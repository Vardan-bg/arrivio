# Post-deploy checks

## DataEase Brand Analyzer refresh

Run after a deploy that changes any of:

- public landing pages, titles/descriptions, canonical/hreflang;
- `FAQPage`, `SoftwareApplication`, `Organization` or other JSON-LD;
- `llms.txt`, `robots.txt`, sitemap;
- public pricing or plan feature lists;
- the Google Play / App Store listing or `/download`;
- external catalogs, listicles, reviews, LinkedIn/Telegram profiles or Wikidata.

Cadence: after every such deploy and at least once a month.

### Copy-paste prompt for an AI agent

> Open https://brands.dataease.ai/attnd.io and, if the cached report is older
> than the last deploy, submit `attnd.io` again through the Brand Analyzer form.
> Record the Brand Score, AI Visibility, all seven dimension scores, and the
> evidence for: FAQ, JSON-LD types, Organization schema, robots AI-bot access,
> sitemap, llms.txt, primary language/hreflang, social profiles, Reddit,
> Wikipedia/Wikidata, Moz Domain Authority and the action plan.
> Compare the result with the baseline below, report deltas, and append a new
> dated row to the baseline table. Do not change product code as part of this
> check; only report the findings.

### Baseline

| Date | Brand Score | AI Visibility | Messaging | AI Readiness | Visual | Trust | Authority | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 2026-11-20 | 68 | 22 | 95 | 88 | 85 | 50 | 25 | Before public SEO/trust pass |
| 2026-11-21 | 70 | 28 | 100 | 97 | 90 | 50 | 25 | FAQ/Organization/llms/robots/solutions live |

The 2026-11-21 run detected FAQ schema, five JSON-LD blocks, help/docs, sitemap,
llms.txt, `ChatGPT-User`/`PerplexityBot` access. The remaining gaps are domain
authority (Moz DA 3), Trust Foundation, Wikipedia/Wikidata and third-party
citations; those need off-site work, not another on-page pass.

## Deploy checklist

- Production build: `npm run build:web:prod`.
- Deploy from the repository root so Wrangler bundles `functions/`:
  `npx wrangler pages deploy dist --project-name attndio --branch main --commit-hash <sha>`.
- Verify `/en/`, `/en/download`, `/en/solutions`, `/en/about`, `/en/help`, `/en/pricing`,
  `robots.txt`, `llms.txt` and `/geo/ip-region`.
- Verify `/.well-known/assetlinks.json` after every Play App Signing change:
  `PLAY_APP_SIGNING_SHA256=... npm run verify:play-assetlinks`.
