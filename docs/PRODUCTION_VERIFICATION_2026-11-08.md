# Production verification — 2026-11-08 (Asia/Yerevan)

Verification timestamps below use UTC (2026-11-07 evening and 2026-11-08 morning). Existing customer
records and production credentials were preserved. No paid plan was enabled.

## Release and administrator analytics

Pulled origin/main with --ff-only. The tree was already current at
0b3dda5b84ec9a2a49bf393aa7eff40157153e56, feat(admin): add service health dashboard.
No dependency changes were present. Deployed the compiled API and matching
collector from this commit; the prior API release is retained at
/opt/attndio/releases/9152944. Current API release is
/opt/attndio/releases/0b3dda5. Site deployed atomically to Cloudflare Pages;
deployment https://31656704.attndio.pages.dev serves the production domain.

- Full client gate: 194 suites, 1116 tests passed; lint had warnings and no errors.
- Full backend gate: 121 files passed, 2 skipped; 1196 tests passed, 13 skipped.
- Additional focused admin/security verification: 21 tests passed.
- Production build: 123 files; no developer-only hosts; entry bundle 3,383,480
  bytes within the 3,500,000-byte budget.
- Authenticated GET /api/admin/health returned 200, a fresh report, host capacity,
  provider usage observations and history. Anonymous access returned 401.
- System health is at https://attnd.io/en/admin/health/; the overview no longer
  loads the monitoring report. Browser validation passed at desktop and 390 px mobile widths: authenticated
  health API read confirmed, 20 SVG elements rendered, no horizontal overflow
  and no JavaScript page errors. A first browser wait used an obsolete heading
  from the prior UI; the check was corrected to the new System health heading.

Provider usage histories start with the first new collector observation; the
page does not invent 24 hours of historical provider data. Some usages are
cached estimates rather than billing meters, as described in SERVICE_MONITORING.md.
The existing unresolved Sentry CSP issue from November 6 remains visible;
this verification does not resolve it or claim a new current outage.

## Cloudflare Free protection

Rule name: attndio-api-flood-300-per-10s. Status: Active. One of the one available
Free rate-limit rules is used. Configuration:

```text
starts_with(http.request.uri.path, "/api/")
and http.request.uri.path ne "/api/payments/ameria/callback"
and http.request.uri.path ne "/api/support/crisp/hooks"
```

IP counter; 300 requests per 10 seconds; Block for 10 seconds. This is a
zone-wide Path rule, including OPTIONS. The threshold remains provisional for
real venue traffic sharing one public IP. Static /health and the home page do
not match it. Callback paths are excluded from this counter; signature/key
validation remains in the application.

At 2026-11-07T20:15:35Z, a bounded probe to a nonexistent /api/ path issued 316
GETs in 1,762 ms: 311 received application 404 and 5 received Cloudflare HTML
429. The probe stopped once a block was observed. CF-Ray for a blocked request:
a56f02c83dda410d-EVN. During the block, GETs to both excluded callback paths
reached application 404, and /health remained 200. These invalid GETs prove
path exclusion, not successful delivery of genuine signed provider callbacks.

Cloudflare Security Settings shows Bot fight mode unchecked (off). Cloudflare
managed ruleset is checked and marked Always active; its switch is disabled
because the Free protection is automatic, not because protection is off.

Rollback: in zone attnd.io → Security → Security rules, disable the rule named
attndio-api-flood-300-per-10s. Preserve the Fastify application limits, managed
protection and Bot Fight Mode OFF. No paid settings are needed for rollback.

## Application and origin checks

- External origin address port 3000 did not connect. The process listens on
  127.0.0.1:3000 only; cloudflared and attndio-api are active; nginx is inactive.
  Public ingress is the named Cloudflare Tunnel. SSH remains separately exposed.
- TRUST_PROXY=1; BODY_LIMIT_BYTES=1048576; exact allowed origins are attnd.io and
  www.attnd.io over HTTPS. Spoofed X-Forwarded-For did not become the audited IP.
- The site and API return HSTS, CSP, nosniff, framing and referrer protections.
  A foreign Origin received no Access-Control-Allow-Origin on the API.
- A nonexistent developer-mailbox +alias was used for 21 negative login requests;
  no account was created. The first 20 returned 401; the next returned application
  429 with Retry-After=898 and JSON rate_limited. The journal contained 20 matching
  auth.login_failed records with a hashed email; the raw alias and password
  marker were absent. The test does not lock the real administrator account.
- At 2026-11-07T20:22:03Z, a shared-IP protocol smoke sent 60 OAuth-provider GETs
  and 60 allowed-origin login OPTIONS: all returned 200/204, no edge block.
  An app-style request without Origin returned 200. A JSON body above 1 MiB
  returned 413. This is a protocol smoke, not a venue booking/check-in load proof.
- A first shared-IP attempt overlapped the API release restart and did not pass;
  the recorded successful measurement was repeated after readiness returned.

## Sentry production alert ownership

Existing API rule 1440950 and app rule 1440949 now filter environment production,
retain the high-priority new/existing issue triggers, notify member Vardan-bg
(primary email now tanches.work@gmail.com), and throttle each issue to five minutes. These are
high-priority issue alerts, not notifications for every error. No member invite,
new paid plan or broader monitoring-token permission was required.

The API test-notification action confirmed “Notification fired!”; the app test
was requested. The owner confirmed the original test email arrived at
vartan.bg@gmail.com at minute 35. The owner verified tanches.work@gmail.com
and made it primary; account UI confirms the change. Both project email routes were explicitly saved to tanches.work@gmail.com and
verified after reload. The owner confirmed the new-address Sentry test receipt. UptimeRobot,
Healthchecks and backup alerts also use tanches.work@gmail.com.

One controlled API event, 30b9ec44df0a47db8cd5b4a0675cb20a, appeared with
production / release 0b3dda5 and issue ATTNDIO-API-C (159388331). The controlled
issue was resolved after verification. The pre-existing app CSP issue remains
unresolved and requires separate investigation.

## Actual missed-heartbeat drill

At 2026-11-07T20:48:53Z all seven Healthchecks checks were Up. A read-only
preflight found zero active queues and zero waiting tickets. An independent
systemd timer was armed to start the API after 420 seconds before the service
was deliberately stopped at 2026-11-07T20:48:53.880Z. The drill script had its own
finally/start recovery path as well. No credentials or worker configuration changed.

By 20:53:54Z the five fast workers (reminders, freed slots, payments, AI jobs,
webhooks) were Down, matching their 60-second period plus 240-second grace.
The owner received the webhook-delivery DOWN email at tanches.work@gmail.com.
Editorial only entered Grace, as expected for its 300-second period plus
600-second grace; its Down threshold was not exercised. Backup stayed Up.
The static site remained HTTP 200; the stopped API returned edge HTTP 502.

The service restarted at 2026-11-07T20:54:54.818Z; local readiness returned 200 at
2026-11-07T20:54:56.878Z. External readiness also returned 200, and all five fast
worker monitors returned Up with new pings. Editorial returned Up with a new scheduled ping at 20:59:56Z. UptimeRobot
recorded API Down/502 at 20:53:00Z and Up/200 at 20:58:05Z; the site stayed Up. This deliberate
six-minute API interruption was a drill, not an unexplained production incident.

## Hosted CI and web artifact

Application checks on commit 73ed24f completed successfully:
https://github.com/Vardan-bg/arrivio/actions/runs/42414025422 . Both Client gate
and Backend unit gate passed; Support knowledge also passed. The first run
exposed clean-runner dependency/config assumptions; the correction installs
backend dependencies for the root gate, prepares generated Expo ambient types,
and gives backend tests their own backend-derived tsconfig. Local focused
backend proof: 7 files / 91 tests passed with an unavailable database URL.
The pre-push hook again passed all 1116 client and 1196 backend tests.

Manual Production web artifact completed on a8f0177:
https://github.com/Vardan-bg/arrivio/actions/runs/42413192378 . The downloaded
artifact contains the production canonical https://attnd.io/en, sitemap,
app-shell and .well-known files. Entry bundle is 3,375,933 bytes under the
3,500,000-byte budget. Artifact size is 4,261,692 bytes; expires November 10
20:56:31 UTC (three-day retention). This job has no deploy token and did not
publish the artifact. No automatic deployment was enabled. Required-check
branch protection returned 403 on the current private-repository plan; no paid
upgrade or repository visibility change was made.

## Google production sign-in

Existing client in Google Cloud project arrivio-2beb4 matched backend dev config
and already included the exact production callback. Filled the existing consent
branding links to attnd.io/en, /en/legal/privacy and /en/legal/terms, added
tanches.work@gmail.com to developer notifications, and changed publishing status
to In production. The user-support dropdown remains vartan.bg@gmail.com.
No new client, billing product or broader scope was added; login uses only
openid/email/profile. Other registered local callbacks were preserved.

Copied the existing Google client ID/secret into ignored local production env
and root-only /etc/attndio/api.env. Backup:
/etc/attndio/api.env.before-google-20261108. Restart recovered readiness 200;
providers endpoint now lists only google. Temporary credential transfer files
were removed locally and remotely. No static rebuild was needed for this
backend-advertised capability.

A complete Google login with existing tester.vasya.pupkin@gmail.com returned
to /en/admin/health and displayed the protected dashboard. A read-only DB check
confirmed one Google identity linked to that existing administrator, is_admin
preserved and provider email_verified true. No new manual account was created.
A first hand-built start URL omitted mandatory policy-version parameters and
correctly returned terms_required; the completed round trip included the same
versions as the client, without granting registration consent.
Rollback: restore the root-only before-google env backup and restart the API;
the backend will hide the Google provider again. Preserve the identity row.

Knowledge impact: configuration and operations only; the existing optional
social-sign-in product behavior was already documented. No guide review stamp
was changed to satisfy the gate.

## LinkedIn production configuration

Existing LinkedIn app 265060688 matched the locally configured client. Its Auth
page already registered the exact production callback and granted only
openid/profile/email scopes. Privacy policy already pointed to the real site.
Company association still displays Not verified; it was not silently marked done.

Copied the existing client ID/secret locally first, then into root-only VPS env;
backup /etc/attndio/api.env.before-linkedin-20261108. Restart readiness returned
200; providers now lists google and linkedin. Credential transfer files were
removed on both machines. Existing Google config and local callbacks preserved.

The live LinkedIn authorization returned to /en/oauth-callback?error=terms_required:
provider verification completed, but this LinkedIn member did not match an
existing app account and registration consent had not been supplied. This is the
expected guard, not an end-to-end registered-user login proof. No new manual
production account was created. To prove registration, a person must explicitly
accept the current policies through the normal signup flow. Rollback: remove
only OAUTH_LINKEDIN_CLIENT_ID/SECRET and restart; restoring the dated backup also
preserves the prior Google configuration.

## Telegram production configuration

The user added the exact callbacks in BotFather:
https://api.attnd.io/api/auth/oauth/telegram/callback and
https://pc.tail45dfdb.ts.net/api/auth/oauth/telegram/callback . Older redirect
entries were preserved. Existing client 9203109925 matched local configuration.
Keys were saved locally first, then into root-only VPS env; temporary transfer
files were removed. Providers now lists google, telegram and linkedin;
readiness returned HTTP 200. The official Telegram authorization page showed
Log in with Telegram without a redirect mismatch. The user completed Telegram authorization; the callback returned terms_required
because this Telegram identity has no app account and registration consent was
not supplied. This proves the provider round trip and registration guard, not
a registered-user session. No new manual production account was created.

The first installer used a 30-second restart timeout while systemd allowed
45 seconds to stop. Journal showed SIGTERM and background workers stopped,
then systemd killed the old process after 45 seconds; installer rolled back env.
The underlying shutdown stall is not yet localized to a particular await.
Retry used a 120-second installer deadline, preserved rollback, and restarted
successfully without reaching the extended deadline. Backup:
/etc/attndio/api.env.before-telegram-retry-20261108. No product code was changed
to conceal the shutdown issue.

## Shutdown regression fix and production proof

The shutdown stall was reproduced locally: an open WebSocket prevented HTTP
close from completing. Realtime now terminates upgraded connections in preClose
and clears its reference when the WebSocket server has already closed. The first
full gate exposed repeated-close failures in three existing suites; the fix was
extended before any production deployment. Focused proof: four files / 42 tests.
Final full pre-push gate: 122 backend files passed, 2 skipped; 1198 tests passed,
13 skipped. All 1116 client tests passed. Typecheck and backend build passed.

API release /opt/attndio/releases/ae68c72 replaces 0b3dda5, which is retained
for rollback. A live unresponsive WebSocket was deliberately held open during
restart at 2026-11-08T01:33:49Z: restart took 1330 ms; readiness returned 200.
Systemd reports Result=success, ExecMainStatus=0 and ActiveState=active. No
45-second SIGKILL fallback was needed for this proof. Google/Telegram/LinkedIn
configuration and root monitoring credentials were preserved. Only the compiled
realtime module, its map/source and reviewed knowledge bundle were overlaid in
the copied release; no unrelated application files were deployed.

## Search Console and future SEO analytics access

Verified sc-domain:attnd.io for vartan.bg@gmail.com using a one-time Cloudflare
Domain Connect TXT authorization. The Cloudflare action explicitly grants no
future DNS-change permission. The automated Google return showed 401, but the
TXT record was publicly present and Search Console then auto-verified ownership.
Keep the verification TXT record to preserve ownership.

Created attndio-seo-reader@arrivio-2beb4.iam.gserviceaccount.com with no Google
Cloud project IAM roles. Granted Restricted access to this property and enabled
Search Console API. A dedicated JSON private key is encoded in
GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64; property is in
GOOGLE_SEARCH_CONSOLE_SITE_URL=sc-domain:attnd.io. Both are stored locally in
ignored backend/.env.production.local and in /etc/attndio/api.env (0600).
The raw browser download and both transfer files were removed after verification.
No private key, access token or credential base64 was printed or committed.

Verified the credentials both locally and from the VPS using a service-account
JWT exchanged for webmasters.readonly OAuth scope. Property GET, Search Analytics
query and Sitemaps list all returned 200; permission was siteRestrictedUser.
Search Analytics currently returns no rows; this is a newly processing property,
not evidence of measured zero traffic. Future collection can read dates, queries,
pages, countries/devices and click/impression/CTR/position metrics through this
access; no scheduled collection or database history pipeline was installed.

Submitted https://attnd.io/sitemap.xml. Initial list showed Couldn't fetch, while
the public endpoint returned 200/application+xml and referenced the correct
/en sitemap. The detailed Google report subsequently showed Sitemap index
processed successfully and a Last read date of November 8. API reports zero
sitemap errors. Search indexing and traffic data remain asynchronous, not proven
by a successful submission. Bing remains separate.

## Remaining gates

- Real venue booking/check-in workload and peak shared-NAT sizing.
- Actual signed bank and Crisp delivery/retry evidence under the new edge rule;
  bank production activation is not inferred from an excluded path.
- Authenticated external uptime probing, the slower editorial Down threshold,
  and next backup restore-drill scheduling.
- Legal review, live payment/OAuth configuration, native release/store gates and
  other open deployment tasks remain separate. This record does not mark the
  complete launch checklist as passed.
