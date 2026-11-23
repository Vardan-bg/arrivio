# Production service inventory

Verified on 2026-11-07; CI, alert routing and Google sign-in updated 2026-11-08. This inventory is the source of truth for the
operations health screen. It records deployed services separately from
integrations merely present in code. Never put credentials or heartbeat ping
URLs in this document.

## Configured infrastructure and operations

| Service | Purpose / resources | Current evidence | Future status source / credentials |
| --- | --- | --- | --- |
| Cloudflare Registrar / DNS / TLS | attnd.io domain and public routing | Website and API reachable | DNS health is observed through external uptime checks; no DNS API probe is part of the health collector |
| Cloudflare Pages / R2 | Static Expo web site; private Standard bucket `attndio-backups` | Pages deployment listing and R2 GraphQL Analytics returned production data | CLOUDFLARE_MONITORING_API_TOKEN; existing token reads Pages deployments and R2 Analytics. R2 results are scoped to the backup bucket. |
| Servitro VPS | API at https://api.attnd.io; deploy@85.93.31.221 | `GET /api/server` returns 1 vCPU, 4096 MB memory, 25 GB disk and a 1000 GB monthly network cap; it does not return current usage | SERVITRO_API_TOKEN; GET /api/account and GET /api/server verified. Provider form has no scope selector: treat as privileged. Live VPS metrics still come from the Linux collector. |
| Supabase production | PostgreSQL, Storage, Realtime; project fyzchsflflierppheiix | Management API project status is available; Metrics API authentication has not been verified | SUPABASE_MONITORING_ACCESS_TOKEN; project health and security advisors verified. Do not display database quotas until the exact project, plan and usage source are verified. |
| Supabase development | Project rovtsngskplyehdcfarr; local Docker stack | Separate development/test plane | Keep production and development status clearly separated |
| Healthchecks.io | Six scheduler checks and daily verified backup | All seven received real production signals; read-only API tested locally and on VPS | HEALTHCHECKS_READONLY_API_KEY; API v3 checks and status history |
| UptimeRobot Free | Site https://attnd.io/en/ and API https://api.attnd.io/health | Five-minute checks; two configured monitors | Monitor IDs 804585772 and 804585787; UPTIMEROBOT_READONLY_API_KEY; current monitor list is read by the collector |
| Sentry | Organization attndio; attndio-app and attndio-api | Real app/API errors verified; production issue list and aggregate 30-day usage API both returned data | SENTRY_MONITORING_AUTH_TOKEN; attndio-monitoring integration, Project/Event/Organization/Alerts Read. EU API https://de.sentry.io/api/0; issue and aggregate stats reads verified. Production high-priority issue alerts for both projects notify member Vardan-bg (primary email tanches.work@gmail.com), throttled to once per issue per five minutes; configured 2026-11-08. Both project email routes explicitly saved to tanches.work@gmail.com and verified after reload; owner confirmed the new-address test receipt. |
| Cloudflare R2 | Private Standard bucket attndio-backups; Restic prefix production | Encrypted daily DB/Storage/config backups; restore and quota-cleanup drill passed | Scoped bucket S3 credentials in /etc/attndio/backup.env; root-only Restic password file; backup status is /var/lib/attndio-backup/status.json |
| Resend | Transactional email and backup alerts | Verified sender noreply@attnd.io; email-list API returned aggregateable timestamps | RESEND_MONITORING_API_KEY reads email listings; the existing key is sufficient. Monthly/daily counts are estimates, not billing exports. |
| Crisp | Support chat and custom bot | Live replies and human handoff verified; production webhook | Workspace a176dee2-7cfc-4d59-875e-a63e3d226d0e; backend CRISP_* credentials; health requires more than script loading |
| Gmail mailbox | Operational account/notification destination | tanches.work@gmail.com receives monitoring and backup mail | No Gmail API/MCP access configured in this session; mailbox access is separate authorization |
| GitHub | Repository, workflow and release source | Local hooks required; deployment automation coverage varies | GITHUB_MONITORING_TOKEN; only Vardan-bg/arrivio, Actions/Commit statuses/Contents/Deployments/Metadata/Pull requests Read. Expires 2026-12-07; renewal required. Actions API verified. |
| Expo / EAS | Native builds, credentials and push integration | Existing project/build configuration; see DEPLOYMENT.md | EXPO_MONITORING_TOKEN; dedicated attndio-monitoring robot with Viewer role under tanches; attndio project API read verified. Native acceptance remains separate. |
| Telegram sign-in | Existing Login Widget client 9203109925 | Production provider enabled; official authorization page accepts the production callback; live return reached terms_required without creating an account | OAUTH_TELEGRAM_CLIENT_ID / SECRET saved locally and in root-only VPS env. User added exact production and local callback paths in BotFather; old paths preserved. |
| LinkedIn sign-in | Existing app 265060688 | Production callback and openid/profile/email scopes verified; live round trip reached the registration-consent guard without creating a user | OAUTH_LINKEDIN_CLIENT_ID / OAUTH_LINKEDIN_CLIENT_SECRET in ignored local production env and root-only VPS env. Existing company association remains Not verified; full new-account registration/sign-in was not exercised. |
| Bing Webmaster Tools | https://attnd.io/ | CNAME ownership verified; sitemap submitted and Processing | API not configured; OAuth Webmaster.read remains future work. See SEO_SERVICES.md. |
| Yandex Webmaster | https://attnd.io; host https:attnd.io:443 | DNS owner vartan-bag verified; provider Sitemaps UI temporarily read-only | SEO reader OAuth app created with webmaster:hostinfo + webmaster:verify; token saved locally and on VPS (0600). Account-scoped access must query only attnd.io. See SEO_SERVICES.md. |
| Google Search Console | Domain property sc-domain:attnd.io; verified owner vartan.bg@gmail.com | DNS ownership verified; sitemap index processed successfully; API property/Search Analytics/Sitemaps reads returned 200; Search Analytics returns rows (re-checked 2026-11-23) | Dedicated attndio-seo-reader@arrivio-2beb4.iam.gserviceaccount.com has Restricted property access and no Google Cloud IAM roles. GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64 + GOOGLE_SEARCH_CONSOLE_SITE_URL saved in ignored local production env and root-only VPS env. Request OAuth scope webmasters.readonly. Local agents use the `google-search-console` MCP (read-only key file outside the repo); no scheduled collector/storage pipeline is installed yet. |
| Google Analytics (GA4) | Property `attnd.io` (properties/555140722) in owner account `tanches`; streams: web `attnd.io Web` (G-GQVTMQTX1L) plus Firebase-linked Android `com.tanches.attndio` and legacy `com.tanches.arrivio` | Property was auto-created by Firebase on 2026-09-20 (it appears as `arrivio-2beb4`, the Firebase project ID); renamed and given a web stream via Analytics Admin API on 2026-11-23; the web build ships a consent-gated GA4 tag (`src/lib/web-analytics.ts`) that loads only after Allow analytics; the Android app can send usage events only after the in-app opt-in (Firebase Analytics, auto-collection off in `firebase.json`; iOS needs `GoogleService-Info.plist` and a new EAS build). | Local agents use the `google-analytics` MCP with ADC from the `attndio-agent-cli` OAuth desktop client (scope analytics.readonly, quota project arrivio-2beb4). Creating properties/streams needs analytics.edit and user-level GA access. |
| Google sign-in | Existing OAuth Web client in arrivio-2beb4 | In production; full production administrator login verified 2026-11-08 | OAUTH_GOOGLE_CLIENT_ID / OAUTH_GOOGLE_CLIENT_SECRET in ignored local production env and root-only VPS env. Exact callback registered; developer notifications include tanches.work@gmail.com. |
| Firebase / Google Cloud | FCM V1 and Android app configuration | Project arrivio-2beb4; configuration described in DEPLOYMENT.md | Google Cloud/Firebase APIs with scoped access; FCM service account is not a generic monitoring token |

## Healthchecks configuration

Project: https://healthchecks.io/projects/8e289eb6-8254-4768-b174-5ce7ab6d46a9/checks/
Account and enabled email notification destination: tanches.work@gmail.com.

| Check | Backend configuration | Expected interval | Grace |
| --- | --- | --- | --- |
| Reminders and attendance delivery | HEARTBEAT_URL_REMINDERS | 1 minute | 4 minutes |
| Freed-slot passes / offer expiry | HEARTBEAT_URL_FREED_SLOTS | 1 minute | 4 minutes |
| Subscription payment reconciliation scheduler | HEARTBEAT_URL_SUBSCRIPTION_PAYMENTS | 1 minute | 4 minutes |
| AI job scheduler | HEARTBEAT_URL_AI_JOBS | 1 minute | 4 minutes |
| Editorial scheduler | HEARTBEAT_URL_EDITORIAL | 5 minutes | 10 minutes |
| Webhook delivery | HEARTBEAT_URL_WEBHOOKS | 1 minute | 4 minutes |
| Verified daily backup | systemd attndio-backup.service ExecStartPost drop-in | 24 hours | 6 hours |

A payment/AI/editorial scheduler can be healthy while the external provider or
business feature is disabled. A heartbeat is not proof of a successful payment,
translation, email, or customer transaction. The reminders signal includes
attendance delivery; it is not a separately monitored attendance queue.

The backup success signal runs from
/etc/systemd/system/attndio-backup.service.d/heartbeat.conf, after a successful
backup command. Failure to contact the monitoring provider does not fail the
completed backup. Preserve this drop-in when reinstalling backup units. The
existing hourly local backup watchdog remains enabled.

Disposable monitoring tests proved explicit failure, automatic failure after a
missed ping, and recovery. They were removed afterward. Email notification was
enabled, but receipt of the Healthchecks test messages has not been confirmed.
Stopping an actual production worker was not tested.

## Secret locations and API access

HEALTHCHECKS_READONLY_API_KEY is saved first in the ignored local production
configuration backend/.env.production.local, then in /etc/attndio/api.env on
the VPS (root-only, mode 0600). Both environments successfully read seven checks.
Do not copy this credential into EXPO_PUBLIC_* variables, static exports, client
responses, logs, or source control. Saving the variable does not create a
runtime collector or continuous agent monitoring; no API restart is required
until an actual consumer is implemented.

Read statuses with GET https://healthchecks.io/api/v3/checks/ and the X-Api-Key
header. See https://healthchecks.io/docs/api/. The read-only response omits
sensitive mutation/ping URLs. Other service read credentials remain unprovisioned
unless explicitly documented above; do not assume existing write/deploy keys
are suitable for a future dashboard.

## Integrations to inventory before enabling

- Ameria: payment adapter exists; live merchant activation/credentials and real
  checkout acceptance remain separate. Scheduler Up does not mean payments live.
- Google, Telegram, LinkedIn and Apple OAuth: implementation and setup guides
  exist; production availability must be checked provider by provider. Apple
  configuration remains pending in the deployment plan.
- AI/translation providers in configuration include Gemini, Groq, OpenRouter,
  Cloudflare AI, Mistral, Cohere, NVIDIA, ZAI, Google Translate and Azure
  Translator. Presence in an example env file does not mean an account, credit,
  key or live production provider has been configured.
- Google Search Console, Bing Webmaster and IndexNow: SEO verification and
  submissions require separate evidence; do not infer completion from hosting.
- Apple Developer / App Store Connect and Google Play Console: native release,
  signing, deep-link and store gates remain in DEPLOYMENT.md.

## Admin health coverage and remaining gaps

The admin-only `/[locale]/(app)/admin/health` page shows sanitized Healthchecks,
UptimeRobot, Sentry, GitHub Actions, Cloudflare Pages, Supabase project status,
Resend sender-domain, VPS resource, backup and provider-usage signals. R2
Analytics supplies observed bucket storage and Class A/B request counts;
Cloudflare Pages, Resend, Healthchecks and UptimeRobot are compared with their
published Free allowances. Sentry shows its observed log, error and span
aggregates; Servitro shows provisioned VPS capacity only.

These are API observations, not a unified billing ledger. R2 GB-month billing
uses daily peaks and may include other buckets; Pages deployment records proxy
builds; Resend email listings proxy monthly/daily usage; Sentry's rolling
30-day stats do not match an account billing period. Servitro's API does not
expose current network, CPU, memory or disk usage. Supabase usage is not shown
because Metrics API authentication against the production project has not been
confirmed. Mailbox delivery, native build/push delivery, Crisp conversation
health and DNS correctness remain separate gaps. The collector does not mutate
or repair provider state.

## Monitoring access verification update

All newly created access credentials above are saved in ignored
backend/.env.production.local and /etc/attndio/api.env (0600). No credentials
are embedded in committed files. Existing Crisp and Resend access was tested
with GET website and GET domains (HTTP 200); the existing Resend key was also
preserved in the local production env. These existing keys may have write
permissions; they are not represented as restricted read-only credentials.

Servitro's current user API documentation is at
https://platform.servitro.com/account/api. Both GET /api/account and GET
/api/server are verified. The server response exposes provisioned specs and the
network cap, but not usage counters. Read-only calls only are used; the token
has no configurable granular scope in the provider UI.

See [SERVICE_MONITORING.md](SERVICE_MONITORING.md) for the collector and
admin health page. Firebase/Google Cloud private monitoring, mailbox access,
provider billing data beyond available permissions, OAuth and payment-provider
observations remain separate gaps. Existing service configuration is preserved.
