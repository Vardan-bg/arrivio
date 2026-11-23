# SEO provider access

Status: 2026-11-08. Credentials are backend-only and never belong in the static
client, public build environment, committed files or API responses.

| Provider | Verified property | Ownership and sitemap | API access |
| --- | --- | --- | --- |
| Google Search Console | sc-domain:attnd.io | DNS verified for vartan.bg@gmail.com; sitemap index processed successfully | Dedicated attndio-seo-reader service account; Restricted property access; webmasters.readonly requests verified locally and on VPS |
| Bing Webmaster Tools | https://attnd.io/ | CNAME verification passed; sitemap submitted, Processing; zero reported errors/warnings | No Bing API credential configured in this session; separate OAuth Webmaster.read access remains future work |
| Yandex Webmaster | https://attnd.io; host ID https:attnd.io:443 | DNS TXT verification passed for vartan-bag | Dedicated attnd.io SEO reader OAuth app created with webmaster:hostinfo + webmaster:verify; token saved locally and on VPS (0600) |

Yandex currently displays a provider incident: the Sitemaps tool is read-only and
cannot add or resubmit maps. Our sitemap remains declared in robots.txt; explicit
Yandex submission must be retried after the provider restores that operation.
No other site in the Yandex account was modified.

## Stored environment

Ignored local file: backend/.env.production.local. VPS: /etc/attndio/api.env,
mode 0600. Existing encrypted config backups cover the VPS env.

Google:

- GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64: base64-encoded service-account
  JSON, including its private signing key. Base64 is an encoding, not encryption.
- GOOGLE_SEARCH_CONSOLE_SITE_URL=sc-domain:attnd.io.
- The account attndio-seo-reader@arrivio-2beb4.iam.gserviceaccount.com has no
  Google Cloud project IAM roles and only Restricted Search Console access.
- Decode JSON, sign a short-lived OAuth JWT and request webmasters.readonly.
  This access can read Search Analytics and sitemap state; no write scope is used.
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
| `google-search-console` | `@infinitnet/google-search-console-gsc-mcp-server` with the dedicated service-account key (`GSC_KEY_FILE`, stored under `~/.config/opencode/secrets/`) | `webmasters.readonly`; Search Console permission is Restricted, so write tools cannot act |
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

