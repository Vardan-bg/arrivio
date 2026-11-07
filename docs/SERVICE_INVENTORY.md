# Production service inventory

Verified on 2026-11-07. This is the starting inventory for a future operations
admin screen. It records deployed services separately from integrations merely
present in code. Never put credentials or heartbeat ping URLs in this document.

## Configured infrastructure and operations

| Service | Purpose / resources | Current evidence | Future status source / credentials |
| --- | --- | --- | --- |
| Cloudflare Registrar / DNS / TLS | attnd.io domain and public routing | Website and API reachable | CLOUDFLARE_MONITORING_API_TOKEN; selected account and attnd.io zone, read-only DNS/settings/analytics/Pages/R2/billing |
| Cloudflare Pages | Static Expo web site at https://attnd.io | Production hosting live | Pages deployment API; deployment credentials remain separate from monitoring |
| Servitro VPS | API at https://api.attnd.io; deploy@85.93.31.221 | systemd attndio-api; /opt/attndio/current; loopback port 3000 | SERVITRO_API_TOKEN; GET /api/account verified. Provider form has no scope selector: treat as privileged. VPS resource metrics come from the local collector. |
| Supabase production | PostgreSQL, Storage, Realtime; project fyzchsflflierppheiix | Production database and Storage included in verified backups | SUPABASE_MONITORING_ACCESS_TOKEN; scoped to production project, six read-only capabilities; project health and security advisors verified |
| Supabase development | Project rovtsngskplyehdcfarr; local Docker stack | Separate development/test plane | Keep production and development status clearly separated |
| Healthchecks.io | Six scheduler checks and daily verified backup | All seven received real production signals; read-only API tested locally and on VPS | HEALTHCHECKS_READONLY_API_KEY; API v3 checks and status history |
| UptimeRobot Free | Site https://attnd.io/en/ and API https://api.attnd.io/health | Five-minute checks; test email previously confirmed | Monitor IDs 804585772 and 804585787; UPTIMEROBOT_READONLY_API_KEY verified locally; saved locally and on VPS |
| Sentry | Organization attndio; attndio-app and attndio-api | Real app/API errors verified; backend warnings also instrumented | SENTRY_MONITORING_AUTH_TOKEN; attndio-monitoring internal integration, Project/Event/Organization/Alerts Read. EU API https://de.sentry.io/api/0; project and production issue reads verified. Alert routing remains separate. |
| Cloudflare R2 | Private Standard bucket attndio-backups; Restic prefix production | Encrypted daily DB/Storage/config backups; restore and quota-cleanup drill passed | Scoped bucket S3 credentials in /etc/attndio/backup.env; root-only Restic password file; backup status is /var/lib/attndio-backup/status.json |
| Resend | Transactional email and backup alerts | Verified sender noreply@attnd.io; backup alert received at tanches.work@gmail.com | Backend RESEND_API_KEY; delivery logs/API, quota and DNS status; use separate least-privilege monitoring access where supported |
| Crisp | Support chat and custom bot | Live replies and human handoff verified; production webhook | Workspace a176dee2-7cfc-4d59-875e-a63e3d226d0e; backend CRISP_* credentials; health requires more than script loading |
| Gmail mailbox | Operational account/notification destination | tanches.work@gmail.com receives monitoring and backup mail | No Gmail API/MCP access configured in this session; mailbox access is separate authorization |
| GitHub | Repository, workflow and release source | Local hooks required; deployment automation coverage varies | GITHUB_MONITORING_TOKEN; only Vardan-bg/arrivio, Actions/Commit statuses/Contents/Deployments/Metadata/Pull requests Read. Expires 2026-12-07; renewal required. Actions API verified. |
| Expo / EAS | Native builds, credentials and push integration | Existing project/build configuration; see DEPLOYMENT.md | EXPO_MONITORING_TOKEN; dedicated attndio-monitoring robot with Viewer role under tanches; attndio project API read verified. Native acceptance remains separate. |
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

## Future admin screen requirements

Read provider status server-side and return a sanitized summary to authorized
super-admins. Show service, production/test plane, last successful observation,
incident start, freshness and a plain-language action. Distinguish healthy,
failing, stale, disabled and unconfigured. Preserve raw provider status for
inspection. Do not equate a collector failure with a provider outage.

Start with read-only Healthchecks, UptimeRobot, Sentry and backup status. Add
host capacity, delivery failures/quotas, Supabase, deployment and domain-renewal
signals after obtaining appropriate access. No dashboard, collector, scheduler,
mailbox reader or new paid subscription is implemented by this inventory.

## Monitoring access verification update

All newly created access credentials above are saved in ignored
backend/.env.production.local and /etc/attndio/api.env (0600). No credentials
are embedded in committed files. Existing Crisp and Resend access was tested
with GET website and GET domains (HTTP 200); the existing Resend key was also
preserved in the local production env. These existing keys may have write
permissions; they are not represented as restricted read-only credentials.

Servitro's current user API documentation is at
https://platform.servitro.com/account/api and advertises GET /api/account.
Reading the account is verified; automated provider-side server state or billing
is not claimed. SSH and the VPS resource collector supply host observations.

See [SERVICE_MONITORING.md](SERVICE_MONITORING.md) for the collector and
platform-admin overview. Firebase/Google Cloud private monitoring, mailbox access,
provider billing data beyond available permissions, OAuth and payment-provider
observations remain separate gaps. Existing service configuration is preserved.
