# SEO provider access

Status: 2026-11-08. Credentials are backend-only and never belong in the static
client, public build environment, committed files or API responses.

| Provider | Verified property | Ownership and sitemap | API access |
| --- | --- | --- | --- |
| Google Search Console | sc-domain:attnd.io | DNS verified for vartan.bg@gmail.com; sitemap index processed successfully | Dedicated attndio-seo-reader service account; **Owner** property access since 2026-11-29; read + write (sitemap submit, Indexing API) verified |
| Bing Webmaster Tools | https://attnd.io/ | CNAME verification passed; sitemap **Success** (1.6K URLs discovered, crawl 23.11); Site Explorer 3 indexed/3 excluded; zero reported errors/warnings | No Bing API credential configured; IndexNow proof file added (pending deploy); separate OAuth Webmaster.read remains future work |
| Yandex Webmaster | https://attnd.io; host ID https:attnd.io:443 | DNS TXT verification passed for vartan-bag | Dedicated attnd.io SEO reader OAuth app created with webmaster:hostinfo + webmaster:verify; token saved locally and on VPS (0600) |

Yandex status (API check 2026-11-29): host `https:attnd.io:443` is verified, but
`host_data_status` is `NOT_LOADED`. `/summary`, `/indexing/history` and
`/search-queries/popular` return `404 HOST_NOT_LOADED`; the detected sitemap list
is empty; diagnostics has no data. Write endpoints `POST /user-added-sitemaps` and
`POST /recrawl/queue` return `504` (provider incident), although the recrawl quota
reads as 50/day. The sitemap remains declared in robots.txt; retry API/UI later.
`YandexBot` and `YandexAdditional` fetch the site with `200`, so access is not
blocked. Search-query scope is not granted; only host/verification reads work.
The UI workaround works: **Индексирование → Переобход страниц** accepts URLs even
while the API returns 504. On 29.11 it accepted **50 URLs** (RU priority + EN core);
on 30.11 those 50 show **«Заявка обработана»** (YandexBot visited) and another
**50 URLs** were queued (browse/entity pages + TR/AR/HI/ID/VI), all «В очереди».
Use the UI daily until the API write path recovers.
No other site in the Yandex account was modified.

Bing status (2026-11-29): `/sitemap.xml` is **Success** with 1.6K URLs discovered
(last crawl 23.11.2026). Site Explorer shows only 6 URLs — **3 indexed, 3 excluded**;
the root `/` is excluded (last crawl 26.10, 114 B; it now 301s to `/en/`). Key pages
report **Discovered but not crawled**. `bingbot` receives 200 for pages and sitemap, so
this is crawl budget/authority, not a block. Search Performance and AI Performance are
both empty. IndexNow was not configured; `public/attndio-indexnow-2026.txt` and
`scripts/indexnow-submit.mjs` are added and require a deploy before submission.

Bing URL Submission API is now configured locally: the Webmaster API key is kept in
`.tmp/bing-api-key.txt` (gitignored) / `BING_WEBMASTER_API_KEY`; do not commit it.
`GetUrlSubmissionQuota` returned **89/day, 189/month**. `scripts/bing-submit.mjs`
submitted **189 priority URLs** in total on 29–30.11 (state kept in
`.tmp/bing-submitted.json`; repeated URLs are skipped). Quota is now
**0/day, 0/month** until the December reset. Run it again after the reset.

IndexNow: the proof file is live at `https://attnd.io/attndio-indexnow-2026.txt`
(HTTP 200). `scripts/indexnow-submit.mjs --priority` submitted **369 URLs**
(EN+RU plus core/top pages for 40 locales) on 29.11; IndexNow returned **200**.
This notifies Bing, Yandex and other participating engines; it does not guarantee
crawling or indexing.

## Stored environment

Ignored local file: backend/.env.production.local. VPS: /etc/attndio/api.env,
mode 0600. Existing encrypted config backups cover the VPS env.

Google:

- GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64: base64-encoded service-account
  JSON, including its private signing key. Base64 is an encoding, not encryption.
- GOOGLE_SEARCH_CONSOLE_SITE_URL=sc-domain:attnd.io.
- The account attndio-seo-reader@arrivio-2beb4.iam.gserviceaccount.com has no
  Google Cloud project IAM roles and has **Owner** Search Console access since
  2026-11-29 (previously Restricted).
- Decode JSON, sign a short-lived OAuth JWT and request `webmasters` (read/write)
  or `indexing` (Indexing API). Sitemap submit returns 204; Indexing API returns
  200 for supported notification types.
- The Indexing API is documented only for JobPosting and
  BroadcastEvent-in-VideoObject. Do not use it as a recrawl shortcut for normal
  marketing pages; use sitemaps, internal links and Request indexing in GSC UI.
- Verified API property, Search Analytics and Sitemaps reads all returned 200.
  Search Analytics returned zero rows while the new property was processing;
  do not render this as measured zero traffic or invent historical observations.

Yandex:

- App ClientID: 28df166dd43949e3808806a11c7f517c.
- Approved scopes: webmaster:hostinfo + webmaster:verify (account-wide management capability explicitly approved by the owner).
- Expected env names: YANDEX_WEBMASTER_OAUTH_TOKEN, YANDEX_WEBMASTER_CLIENT_ID,
  YANDEX_WEBMASTER_HOST_ID. Token saved locally and on VPS (0600). Host/verification API reads return 200; summary returns HOST_NOT_LOADED while Yandex processes the new site.
- The token is account-scoped, not cryptographically limited to attnd.io. Future
  collection must select only the fixed attnd.io host and must not gather other
  properties in the account.
- Renewal is required according to provider expiry; the documented OAuth token
  lifetime is six months. Do not log tokens or authorization headers.

## Future collection

The current operations collector does not collect SEO data. No scheduled
collection, new database schema or admin SEO dashboard was installed here.
Use this access for dated observations of clicks, impressions, CTR, position,
queries, pages and provider-supported country/device breakdowns, plus sitemap
and indexing status where the provider API permits it. Empty/pending/error data
must stay distinct from numerical zero. Provider data and quotas are delayed;
record observation time and period with each snapshot.

Sources: [Google authorization](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing),
[Bing OAuth scopes](https://learn.microsoft.com/en-gb/bingwebmaster/oauth2),
[Yandex authorization](https://www.yandex.ru/dev/webmaster/doc/ru/tasks/how-to-get-oauth).

## Agent access (MCP, 2026-11-23)

Two local MCP servers in `opencode.json` expose this data to coding agents. Credentials
stay outside the repository; nothing is added to the static client or API responses.

| MCP server | Auth | Scope |
| --- | --- | --- |
| `google-search-console` | `@infinitnet/google-search-console-gsc-mcp-server` with the dedicated service-account key (`GSC_KEY_FILE`, stored under `~/.config/opencode/secrets/`) | `webmasters` + `indexing`; Search Console permission is **Owner**; write tools enabled (sitemap submit, Indexing API) |
| `google-analytics` | Official `analytics-mcp` (`uvx --from analytics-mcp google-analytics-mcp`) with Application Default Credentials from the `attndio-agent-cli` OAuth desktop client | `analytics.readonly`, quota project `arrivio-2beb4` |

The service account key is a base64 field in `backend/.env.production.local`; decode it to
the secrets path rather than committing it. ADC is refreshed with:

```sh
gcloud auth application-default login \
  --client-id-file="$HOME/.config/opencode/secrets/attndio-agent-oauth-client.json" \
  --scopes="https://www.googleapis.com/auth/analytics.readonly,https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform"
```

Add `https://www.googleapis.com/auth/analytics.edit` only when an agent must create or
change GA resources. The default gcloud client ID is blocked for the Analytics scopes, which
is why the dedicated desktop client exists; re-run the command with `analytics.edit` when
creating properties or data streams.

Google Analytics is not an SEO provider, but it shares the same Google identity: GA4
property `attnd.io` (`properties/555140722`, formerly displayed as `arrivio-2beb4`) lives in
the owner's `tanches` account and was auto-created by Firebase on 2026-09-20. A web stream
`attnd.io Web` (`G-GQVTMQTX1L`) was added on 2026-11-23. The web build loads the GA4 tag only
after the visitor allows analytics in Cookie settings (`src/lib/web-analytics.ts`,
`src/hooks/use-google-analytics.ts`), so visitors who keep only necessary storage send nothing.

## Bing AI Performance (2026-11-29)

Bing Webmaster Tools has an **AI Performance** report in public preview. It is a manual
browser surface: a Microsoft account login is required (separate from Google), and no Bing
API credential is configured. The report shows citations, grounding queries and cited pages
for supported AI surfaces; it does not cover every AI chat. Do not treat missing rows as zero.

Future automation: Bing Webmaster API OAuth with `Webmaster.read`. Until then, the weekly
AI check in `docs/SEO_MODE.md` records the dated snapshot manually.

