# Deployment

Search & AI visibility is currently an internal platform-admin-only pilot for
organizations, services and attendance dates, including its report/audit APIs.
No subscription plan (Free, Personal or Business) grants access to it. Automation
and future organization subscriber access are tracked in
[SEO-GEO-BACKLOG.md](SEO-GEO-BACKLOG.md);
the local acceptance checklist is [SEO-GEO-CHECKLIST.md](SEO-GEO-CHECKLIST.md).
Keep live configuration and rollout instructions in this deployment document.

Status as of **2026-11-07**: the production web site is on Cloudflare Pages at
`https://attnd.io`, the API is running on the Servitro VPS at `https://api.attnd.io`,
and both use the dedicated production Supabase project. Administrator sign-in,
production Crisp replies/human handoff and UptimeRobot website/API checks are
verified. Other launch gates remain open; deployment does not imply that payments,
OAuth, native delivery or the complete recovery/worker-alert matrix are proven.
The opt-in discovery deployment workflow remains disabled. See
[production backups](PRODUCTION_BACKUPS.md) for the encrypted R2 recovery utility
and its capacity guards; the rest of this document defines the deployment contract.
Post-deploy checks, the DataEase Brand Analyzer refresh prompt and its baseline
live in [POST_DEPLOY.md](POST_DEPLOY.md).

## Cost-conscious launch profile (Cloudflare Free)

Step-by-step operator guide (Russian):
[RackNerd VPS Special + Cloudflare Free](RACKNERD_CLOUDFLARE_GUIDE_RU.md).
Its API ingress recipe uses a named Cloudflare Tunnel to a loopback-only Docker
port; the public website remains on Pages and Supabase remains managed.

The default launch target is **Cloudflare Free + Pages**, with a separately
hosted, always-on Fastify API and the existing Supabase data plane. Registering
a domain does not deploy these services. Configure and verify each one; all live
deployment checkboxes below remain open until that evidence exists.

Provider capabilities reviewed on **2026-11-06**; recheck the linked limits before
activation. Free quotas are separate from temporary trials and startup credits.

| Need | Initial choice | Boundary / upgrade trigger |
| --- | --- | --- |
| Domain | Annual registration; Cloudflare Registrar works on Free | Registration/renewal is paid. Registrar domains use Cloudflare nameservers; site/API/mail may be hosted elsewhere. |
| DNS, TLS, CDN, DDoS | Cloudflare Free | Enable DNSSEC and HTTPS; use the Free Managed Ruleset. Paid WAF/bot features are optional, not launch prerequisites. |
| Public website | Pages Free, static `dist/` | 20,000 total files, 25 MiB/file; 500 monthly Pages builds. Count all locale HTML, Markdown, scripts and assets. Static delivery is free; external CI has its own budget. |
| Incoming support email | Email Routing to an existing verified inbox | Forwarding only: no mailbox, IMAP or general outbound sender. Choose a mailbox provider instead if staff need to reply as the domain; do not configure competing MX services for the same domain. |
| App email | Existing Resend adapter, Free quota initially | 3,000/month and 100/day; plan for signup/reminder bursts. Verify sender DNS, production settings and real delivery. Cloudflare outbound Email Sending is a separate beta/Workers Paid service, not included in free routing. |
| API and schedulers | One always-on Node process to start | A sleeping free web service or ordinary Workers functions do not preserve the current continuous schedulers and PostgreSQL session. No separate scheduler host is needed for the in-process workers. |
| Database and files | Supabase; choose managed backups or prove the self-managed path below | A free project may pause and has no managed daily backups. Daily off-site recovery, Storage copies and key backups remain required regardless of plan. |
| Errors and uptime | Existing Sentry projects; UptimeRobot Free HTTP checks every 5 min | Provider quotas are shared; 60 s HTTP checks are optional paid acceleration. Worker heartbeats and authenticated probes need separately verified provider support. |
| Optional services | Web Analytics, supported Workers AI free allocation; R2 for backup storage | None is enabled merely by buying the domain. R2 needs a backup job; Turnstile needs client/server integration. Leave unused paid products off. |

Sources: [Registrar](https://developers.cloudflare.com/registrar/),
[Cloudflare plans](https://www.cloudflare.com/plans/),
[Pages limits](https://developers.cloudflare.com/pages/platform/limits/),
[Email Service](https://developers.cloudflare.com/email-service/),
[Resend quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits),
[Supabase plans](https://supabase.com/pricing),
[Sentry plans](https://sentry.io/pricing/),
[UptimeRobot plans](https://uptimerobot.com/pricing/).
The exact Free API protection recipe is in
[API security](#api-security-cors-rate-limits-and-edge-rules); do not substitute
the paid four-rule/regex recipe or enable zone-wide Bot Fight Mode.

Other free services can be used within their separate quotas: Expo builds/Updates
and push, FCM, Azure/Google translation, and Crisp with the existing custom bot.
An AI provider's free model entitlement and data-use terms must be checked before
sending customer data. Search Console, Bing Webmaster Tools and IndexNow do not
require a paid SEO subscription. Apple/Play distribution and live bank acquiring
remain separate onboarding/cost decisions.

Cloudflare's [Startup Program](https://www.cloudflare.com/startups/) may provide
time-limited credits and plan benefits after approval. A live website and business
email are among its requirements. Do not budget unapproved credits as permanent
Free capacity; domain registration/renewal is excluded.

### Small VPS sizing

For the architecture above, **2 GB RAM is a reasonable initial API-host budget**:
one production Node/Fastify process owns the API and in-process schedulers, with
a small reverse proxy and the OS. The static site stays on Pages; PostgreSQL,
PostgREST, Realtime and Storage stay on managed Supabase. AI requests use external
providers rather than local model inference. This is a sizing estimate, not a
measured concurrency guarantee: prove booking/check-in bursts, worker overlap,
memory headroom and restart recovery before opening production.

Build the web export and backend image in CI or on a separate build machine;
avoid competing builds, dev servers and test suites on the small production VPS.
Monitor memory/OOMs, disk/log growth, CPU and API-to-database latency. Select the
API location near the database and intended users; a low annual price alone does
not establish suitable latency. Keep backups outside this VPS.

Running **Supabase itself on the VPS is a different deployment**. Its official
Docker minimum is 4 GB RAM, 2 CPU cores and 40 GB SSD; the recommendation is 8 GB+
RAM, 4 cores+ and 80 GB+ SSD. For Supabase plus our API, start evaluation at 8 GB
with adequate disk, then load-test. A self-hosted setup also requires deliberate
public endpoints/TLS, compatible JWT/key configuration, upgrades, monitoring and
tested off-site DB/Storage recovery; buying a larger VPS does not perform that
migration. See [Supabase Docker requirements](https://supabase.com/docs/guides/self-hosting/docker).

## Production credentials and service configuration

This inventory covers services wired into this repository, plus conditional store,
CI and authentication credentials. It records variable names and public identifiers,
never actual passwords, API key values, private keys or service-account JSON.
Use `.env.example`, `backend/.env.example`, `app.config.js`,
`backend/src/config.ts` and `.github/workflows/discoverability.yml` as the code
references when adding a provider. Add its production setup here in the same change.

### Storage, visibility and environments

| Destination | What belongs there | What must stay out |
| --- | --- | --- |
| Web build / Expo JS bundle | `EXPO_PUBLIC_*` URLs, public Supabase client key, payment mode | Database passwords, service-role keys, mail/payment/AI credentials |
| EAS project environment | Public app settings; `GOOGLE_SERVICES_JSON` as a secret **file**; `GOOGLE_MAPS_API_KEY` as a sensitive string | Backend credentials the native build does not use |
| EAS credentials | Android keystore, FCM V1 service account, Apple signing/APNs and optional store submission credentials | These are not ordinary environment variables |
| Backend host secret store | Database, JWT/encryption, Resend, payment, translation/AI and discovery worker secrets | Never copy these into the static site or app bundle |
| GitHub Actions secrets | CI worker and Cloudflare tokens; optional build proof key | Native/backend secrets unrelated to web publication |
| Provider dashboards / DNS | API restrictions, sender verification, OAuth callbacks, store signing identities | Do not assume a local variable changes dashboard settings |

`EXPO_PUBLIC_*` values are public even if stored with secret visibility in CI.
Maps keys and Firebase app configuration are extractable from a native app too;
their protection comes from provider restrictions. EAS visibility controls access
to the build input, not secrecy after installation. A Firebase service-account
JSON **does** contain a private key and must never be bundled.

Configure `development`, `preview` and `production` explicitly. A newly created EAS
project does not inherit the old project's variables or credential associations.
Local `.env` is not a substitute for EAS/host configuration. Remove development
`.env.local` overrides from production build/runtime machines; the backend loads
its `.env.local` with override enabled. EAS environments do not configure the
backend host, and GitHub web-build variables do not configure EAS.

### Current attnd.io identity and native setup

Recorded during setup on 2026-10-22; verify against EAS and Play before release:

| Item | Expected value / status |
| --- | --- |
| Public origin / app name | `https://attnd.io` / `attnd.io` |
| EAS project / slug | `@tanches/attndio` / `attndio` |
| `extra.eas.projectId` | `df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c` |
| Android package / iOS bundle ID | `com.tanches.attndio` |
| Custom URL scheme | `attndio` |
| Firebase / Google Cloud project | `arrivio-2beb4` (retained resource ID, not a user-facing brand) |
| Android EAS keystore configuration | `Eizb3mVFJH` (Default) |
| EAS certificate SHA-1 | `24:DA:4E:D2:FC:ED:44:66:95:7B:BF:4C:D3:CF:91:4A:40:9F:86:4C` |
| EAS certificate SHA-256 | `D8:F7:7E:DE:0D:55:E8:2E:D2:9B:2E:F4:02:6A:33:A8:D2:1E:33:01:3F:11:44:21:89:D0:06:57:96:80:1E:6C` |
| Play app-signing SHA-1 | `EE:16:E7:3A:13:16:51:D7:2F:C0:38:2B:C0:64:4F:25:6C:D0:BC:8C` |
| Play app-signing SHA-256 | `99:ED:4D:91:46:31:1C:54:93:7F:37:93:C3:C5:EE:EE:36:98:81:1B:5A:02:50:9F:2F:C4:83:7A:DE:E8:4F:D8` |
| Firebase app configuration | New Android client registered; `GOOGLE_SERVICES_JSON` uploaded to all three EAS environments (operator reported) |
| FCM V1 | Existing Firebase service account assigned to the new EAS project/application |
| Maps project / key | Separate Google Cloud project `attndio-maps` (number `268835367557`) with Cloud Billing, Maps SDK for Android and the `attndio Android Maps` key restricted to package `com.tanches.attndio` + EAS/Play/debug SHA-1s + Maps SDK only. Firebase `arrivio-2beb4` stays on Spark. |

Keep `app.json` and the effective dynamic `app.config.js` aligned with that
identity. Firebase project IDs/storage bucket names do not need a branding rename.
Android Firebase package names cannot be edited: register the new app, download
its configuration, then replace the local file and EAS file variable. Do not
manually rewrite its app ID or project number. Old-brand QR compatibility is not
required. The `google-services.json` download and FCM account must reference the
same Firebase project; the file must contain a matching `com.tanches.attndio` client.

For each required environment, run from this project (CLI prompts for values
when `--value` is omitted; avoid pasting private values into shell history):

```sh
npx eas-cli@latest env:set --environment production --name GOOGLE_SERVICES_JSON --type file --visibility secret --value ./google-services.json
npx eas-cli@latest env:set --environment production --name GOOGLE_MAPS_API_KEY --type string --visibility sensitive
npx eas-cli@latest credentials -p android
```

Repeat environment setup for `development` and `preview` as needed. In credentials,
select each intended build profile and confirm the application ID, keystore and
FCM V1 assignment. Use **Google Service Account → Select an existing Google Service
Account Key for Push Notifications (FCM V1)** when reusing the existing account.
The account needs the Firebase Cloud Messaging API Admin role on the sending
project and the FCM API enabled. Legacy FCM credentials are not needed. A Play
submission service account is a separate permission/use case, not the FCM key.

Back up the Android JKS, alias and passwords in an encrypted credential store;
do not generate another keystore casually for an already distributed app.
With Play App Signing, the EAS key normally signs uploads, while Google Play's
**app signing certificate** signs installed store builds. Obtain its SHA-1 and
SHA-256 from Play Console → App integrity and register those fingerprints too.
Use EAS fingerprints for directly installed EAS APKs. A production AAB is uploaded
to Play; use the preview APK when testing a directly installable release build.

### Google Maps, Firebase API keys and app links

Create a dedicated Android Maps key in Google Cloud Credentials. Enable only
**Maps SDK for Android** for this usage; do not enable all Maps APIs. Set:

- Application restriction: **Android apps**, package `com.tanches.attndio` plus
  each actual signing certificate's SHA-1 (EAS APK and Play distribution as above).
- API restriction: **Maps SDK for Android** only.
- Billing/quota monitoring for that project; billing alerts do not themselves
  impose a hard spending cap.

`GOOGLE_MAPS_API_KEY` is read by `app.config.js` and baked into native config.
Changing it requires a new native build/install; restarting Metro or publishing
an OTA JS update cannot replace the installed native key. The current iOS picker
uses Apple Maps and the web picker uses MapLibre, so neither needs this Android
Maps key. If switching iOS to the Google provider, first add a separate iOS key
restricted by bundle ID and Maps SDK for iOS, and split the current shared config
input; one Android-restricted key cannot serve iOS. Google Translation and Gemini
need separate backend keys, not this Maps key.

**A black map on an Android Play-installed build is an authorization failure, not
an app bug.** Play re-signs the AAB with the app-signing certificate, so the key's
Android restriction must include the Play app-signing SHA-1
`EE:16:E7:3A:13:16:51:D7:2F:C0:38:2B:C0:64:4F:25:6C:D0:BC:8C` (Play Console → App
integrity; also add the EAS keystore SHA-1 used by directly installed APKs). The
key must also have **Cloud Billing (Blaze)** linked; Maps SDK for Android renders
tiles only for an authorized, billable request. On 2026-11-22 the v7
closed-testing build showed the Google logo on a black rectangle: billing was
disabled and the key allowed only the EAS keystore SHA-1. Billing was linked for
diagnosis, the Play/debug SHA-1s were added, and both builds rendered the map; the
billing link was then **unlinked again** to keep the Firebase project on the free
Spark plan. The map was later moved to the separate `attndio-maps` project below,
so billing stays off `arrivio-2beb4` while the map remains enabled.

**Maps live in their own Google Cloud project.** Billing, Maps SDK for Android
and the `attndio Android Maps` key belong to `attndio-maps`, not the Firebase
project. Linking billing there does not upgrade `arrivio-2beb4` to Blaze.
`GOOGLE_MAPS_API_KEY` in all EAS environments points to the new key, and
`GOOGLE_MAPS_BILLING_ENABLED=true` enables the native map at build time. Mobile
Maps SDK usage is unlimited/no-charge, but Google still requires billing on the
project to authorize the SDK; keep only Maps SDK for Android enabled in that
project and set a budget alert. If the maps project or key is deleted, or billing
is unlinked, the Android map falls back to the black authorization failure; set
`GOOGLE_MAPS_BILLING_ENABLED=false` or rebuild with the country/city picker.

The old key in `arrivio-2beb4` remains but is unused. The installed v7 Play build
still contains the old key and will stay black until a new AAB/APK with the new
key is installed. The country/city picker does not need a map and remains the
fallback on every platform.

If a free Android map without Google billing is preferred later, replace the
native Google provider with MapLibre/OSM instead of moving billing again.

The `attndio-maps` key has billing enabled and allows all three SHA-1s:

- EAS keystore: `24:DA:4E:D2:FC:ED:44:66:95:7B:BF:4C:D3:CF:91:4A:40:9F:86:4C`
- Play app signing: `EE:16:E7:3A:13:16:51:D7:2F:C0:38:2B:C0:64:4F:25:6C:D0:BC:8C`
- Android debug keystore: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`

Firebase's auto-created Android/browser keys are app configuration keys, separate
from the FCM service account. Review their permitted APIs against the Firebase
features actually used before changing restrictions; copying Maps-only restrictions
onto a Firebase key can break Firebase services. See
[Maps security guidance](https://developers.google.com/maps/api-security-best-practices)
and [Firebase Android setup](https://firebase.google.com/docs/android/setup).

App-link proof files are public, not secrets. `public/_headers` is committed
with the `application/json` Content-Type for both files. Before domain launch:

- `public/.well-known/assetlinks.json` now contains the new EAS keystore SHA-256
  for direct APKs. Add the Play app-signing SHA-256 before distributing through
  Play; it is a separate certificate. The Android package must match.
- Replace `REPLACE_WITH_APPLE_TEAM_ID` in
  `public/.well-known/apple-app-site-association` with the actual Apple Team ID.
  EAS has no Apple team or iOS credentials for this project; the value must come
  from the Apple Developer portal.
- Serve both files over HTTPS from `attnd.io/.well-known/` as JSON, without
  authentication, redirects or SPA fallback. `public/_headers` covers
  Cloudflare Pages/Netlify; other hosts need the equivalent rule.
- Local harness: `npm run verify:deep-links` serves `public/` with the same
  Content-Type and validates both files. It reports the missing Apple Team ID
  and single Android fingerprint as blockers/warnings. After deployment run
  `npm run verify:deep-links -- --url https://attnd.io`; a live run fails on
  placeholders or a wrong Content-Type.

### Apple and store credentials (when distributing iOS / publishing to stores)

EAS needs the Apple Developer team, signing certificate and provisioning profile
for `com.tanches.attndio`; remote push additionally needs an APNs auth key (`.p8`,
key ID, team ID) or supported push certificate. A simulator build does not prove
physical-device signing or push. Configure a device build before testing iOS delivery.
Store APNs private material in EAS credentials / an encrypted backup, not app env.

For automated submissions, configure a Google Play service account with access to
the intended Play application, or an App Store Connect API key with the necessary
app submission permissions. These credentials are optional until submission is used.
If EAS is later invoked from CI, use an `EXPO_TOKEN` secret in that CI environment;
the current web discovery workflow does not require it.

See [Expo managed credentials](https://docs.expo.dev/app-signing/managed-credentials/)
and [FCM V1 setup](https://docs.expo.dev/push-notifications/fcm-credentials/).

### Backend data, authentication and encryption

| Variable / setting | Production requirement |
| --- | --- |
| `DATABASE_URL` | Hosted Postgres connection and password, backend only; must use the **Direct Connection** or **Session Pooler** (port `5432`), never the Transaction Pooler (port `6543`) — see below; confirm TLS |
| `SUPABASE_URL` | Same hosted project as the client, not the local Docker URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend admin/Storage credential; never use it as the public client key |
| `SUPABASE_JWT_SECRET` | Required by current backend config; legacy HS256 verification/signing compatibility |
| `SUPABASE_JWKS_URL` | Public JWKS endpoint for ES256 verification when those Supabase tokens are used |
| `AUTH_JWT_SECRET` | App-issued token signing secret; currently falls back to `SUPABASE_JWT_SECRET` |
| `ATTENDANCE_ENCRYPTION_KEY` | Stable encryption input for stored attendance/recovery and delivery secrets; currently falls back to auth/Supabase secret |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Public hosted client configuration, also required by web CI/SSG; RLS remains essential |
| `CORS_ORIGIN` | Exact comma-separated HTTPS web origins; `*` fails the production startup guard |
| `TRUST_PROXY` | Required explicitly: proxy hop count (usually `1`) or CIDRs behind an edge, `false` for direct exposure; `true` is refused. `request.ip` drives auth/RSVP rate limits |
| `BODY_LIMIT_BYTES` | Max JSON body (default `1048576`); do not raise it for public routes |

**Production must use a Direct Connection or the Session Pooler (port `5432`),
not the Transaction Pooler (port `6543`).** The backend uses `LISTEN/NOTIFY`
(realtime ticket signals, freed-slot and AI-job wake-ups), prepared statements
and session-level advisory locks, all of which require a persistent session that
transaction pooling cannot provide. A `DATABASE_URL` pointing at `:6543` can
appear to work for plain queries while realtime events silently stop arriving.

This app issues its own JWTs and also accesses Supabase PostgREST. Do not randomly
change `AUTH_JWT_SECRET` independently: verification in Fastify and acceptance by
PostgREST must both be tested. Do not disable the Data API: the app/SSG use it.
Supabase now also offers publishable/secret API keys, but migrating key formats or
JWT signing is separate work; prove the custom auth, admin API, Storage and public
REST paths before replacing existing values. See
[Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) and
[JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys).

Generate encryption secrets with a cryptographically secure random generator and
keep encrypted backups. Changing the effective `ATTENDANCE_ENCRYPTION_KEY` makes
existing ciphertext unreadable: there is no multi-key rotation/re-encryption path
in the current implementation. If currently using the fallback, preserve its exact
effective value as the dedicated key before rotating the auth secret. Database
backups must be recoverable together with their encryption keys.

Supabase Auth dashboard URLs/redirect allowlists, custom SMTP credentials and OAuth
provider client IDs/secrets are separate from API keys. If those features are used,
configure the production HTTPS origin and actual callback/deep-link URLs, then test
confirmation, password reset and sign-in on web/device. Do not invent a Google OAuth
client merely for Maps, FCM or Translation; these integrations do not require one.

### Transactional email and push runtime

Resend needs `RESEND_API_KEY` in the backend host and `EMAIL_PROVIDER=resend`.
Verify the sending domain in Resend using its exact DNS records (SPF/DKIM), then
set `EMAIL_FROM=attnd.io <noreply@attnd.io>` (or a verified sending subdomain).
Use a sending-only API key scoped to that domain where possible. Set
`EMAIL_SANDBOX_FALLBACK=false` for production and choose `EMAIL_DAILY_LIMIT` and
`EMAIL_QUIET_HOURS` deliberately; avoid the sandbox sender/recipient redirect.
`EMAIL_OWNER_ADDRESS` is a sandbox fallback address, not a production delivery key.
Auth emails sent by Supabase require its own SMTP setup if used; setting the
backend Resend key does not configure Supabase SMTP. See
[Resend domains](https://resend.com/docs/dashboard/domains/introduction) and
[API key permissions](https://resend.com/changelog/new-api-key-permissions).

Set `PUSH_PROVIDER=expo` on the backend only after FCM/APNs credentials are assigned
and real device delivery is proven. `noop` is intentionally inert and can return
success without delivery. The current sender does **not** read `EXPO_ACCESS_TOKEN`
or attach an Expo bearer token. Do not enable Expo enhanced push security until
backend token/header support is implemented and verified; adding an env var alone
will not enable that support. See
[Expo push security](https://docs.expo.dev/push-notifications/sending-notifications/).
`SMS_PROVIDER`/WhatsApp are stubs: no production provider or credential integration
exists, so setting a non-noop value does not implement SMS delivery.

### Payments: Ameriabank vPOS

**Launch mode is explicit (`PAYMENT_PROVIDER`).**

- `ameria` — live checkout; requires the merchant credentials below and the
  bank's two-stage activation.
- `disabled` — free-only launch. Plans stay visible; the app shows
  "Subscriptions are not available yet — coming soon" and no paid CTA can
  start checkout. Every subscription checkout (`/api/account/subscription/
  initiate`, mock checkout) returns `403 { error: "payments_unavailable" }`.
  Use this until Ameria activation is complete.
- `mock` — local dev/tests only. **A process with `NODE_ENV=production` refuses
  to start when `PAYMENT_PROVIDER=mock`**, so a deployed backend can never hand
  out paid plans for free. The mock endpoints also return
  `403 payments_unavailable` whenever the mode is not `mock` (no misleading
  404). Pair production with client `EXPO_PUBLIC_PAYMENT_PROVIDER=vpos-live`.

Ticket payments remain frozen/informational in every mode; paid queues are
paid at the venue.

Store `AMERIA_VPOS_CLIENT_ID`, `AMERIA_VPOS_USERNAME` and
`AMERIA_VPOS_PASSWORD` only on the backend. Obtain live merchant credentials and
the approved callback/domain configuration from Ameriabank; sandbox credentials
are not production credentials. Configure both `AMERIA_VPOS_BASE_URL` and
`AMERIA_VPOS_PAY_PAGE_BASE_URL` for the live service, and set
`AMERIA_TEST_OVERRIDE=false`, backend `PAYMENT_PROVIDER=ameria` and client
`EXPO_PUBLIC_PAYMENT_PROVIDER=vpos-live`. Check current merchant onboarding
instructions before activation; do not validate production by making an
unapproved real charge.

`PUBLIC_API_URL` must be the public HTTPS backend callback origin;
`APP_WEB_URL=https://attnd.io`, `APP_DEEP_LINK_SCHEME=attndio`, and
`EXPO_PUBLIC_API_URL` must point at that same intended backend. Set `CORS_ORIGIN`
to the permitted web origins rather than copying the development `*` default.
The three merchant variables are required only when `PAYMENT_PROVIDER=ameria`.
A free-only launch (`PAYMENT_PROVIDER=disabled`) boots without them, so never
copy test credentials into a live deployment just to satisfy a startup check.

#### Two-stage subscription payments and bank country

New subscription checkouts assume this Ameria merchant client is configured by the
bank for **two-stage** payments. This is a merchant setting, not a request toggle;
do not infer undocumented PaymentServiceType values. Drain existing one-stage
checkouts before switching that client. Frozen ticket payments are not enabled.

The catalog prefers an established bank country, then the confirmed account region,
then a detected-country display hint. A hint never confirms the region. Checkout
requires confirmation and explicit consent to the **base-price temporary hold**,
shown separately from the regional price. An Armenian Personal example holds up to
USD 3 and collects USD 2 after verification. The server checks the consent, freezes
the chosen country, base amount and regional quote, and sends the base amount to
InitPayment. Changing location or catalog data cannot increase a saved quote.

The server reads GetPaymentDetails using the saved payment ID. It verifies order,
currency and amount; OrderStatus 1/payment_approved is authorization, while
2/payment_deposited is collection. BankInfo.BankCountryCode identifies the **card
issuer country**, not residence or a street/billing address. Normalize valid ISO
alpha-2 codes only; absent, numeric or invalid values never become bank evidence.

For an authorized payment:
- Matching selected and pricing countries: compute the regional price from the
  saved base, require it to match the accepted quote and be no higher than the hold,
  then persist capture_requested_at **before** ConfirmPayment. Re-read bank status
  and verify the deposited amount before granting subscription access.
- Country mismatch, unavailable country, changed price, invalid hold, deleted
  account or expiry: persist cancellation intent, call CancelPayment, and verify
  reversal before marking the hold released. The mismatch screen offers the shared
  country picker, a fresh price review/purchase, and support. It never calls an
  issuer-country mismatch a billing-address mismatch.
- An established account bank country remains fixed; a later card does not silently
  replace it. Support must review any request to change that record.

A durable worker runs at startup and every 15 seconds, serializing with callbacks
through committed leases. It discovers abandoned checkouts and releases outstanding
holds after the 30-minute checkout deadline. An uncertain capture is **not sent
again**: poll status, fulfill a verified deposit, or cancel an authorization still
outstanding at expiry. A cancelled hold is not a settled-charge refund.

If a merchant unexpectedly collects the maximum in one stage, or money is collected
without a deliverable subscription, request RefundPayment once and reconcile its
outcome. Unknown refund results stay visible for support; never blindly repeat a
refund. A database error after capture is reconciled as fulfillment, not an assumed
refund. Reversal/refund messaging requires bank confirmation. Issuers control when
pending holds disappear. The admin stuck-payment signal includes authorization and
processing states. No bank response, PAN, billing address or credentials are logged.

Migration: apply 20261107000400_subscription_authorizations.sql after the prior
bank-country migration. Old rows default to payment_flow=single and keep their
accepted-quote finalization path, including old rounding snapshots. An unexpected
legacy authorization is released rather than stranded. New starts explicitly use
two_step. Deploy without overlapping old checkout servers after the merchant mode
switch; older servers do not know how to recover new holds. To roll back, stop new
starts, drain/reconcile all outstanding two-step intents, and retain audit columns.
No destructive down migration is required. Admin correction additionally requires
20261107000500_admin_payment_country.sql. Apply it before the new admin reader/writer.
Before rolling back to code without source=admin support, explicitly reconcile
admin-sourced countries; retain the correction audit.

AMERIA_TEST_OVERRIDE=true fixes payments to 10 AMD and cannot verify USD holds;
new bank checkout rejects that combination. Use mock checkout for ordinary local
UI development. The two-step automated suites mock Ameria and use local Docker
Postgres; they do not create bank transactions. Before production, exercise the
merchant connection's approval, BankInfo availability before capture, partial
capture, reversal and ambiguous network outcomes. This implementation assumes the
requested two-stage authority; it does not enable the merchant setting at Ameria.

References: [Ameria GetPaymentDetails](https://servicestest.ameriabank.am/VPOS/Help/Api/POST-api-VPOS-GetPaymentDetails),
[ConfirmPayment](https://servicestest.ameriabank.am/VPOS/Help/Api/POST-api-VPOS-ConfirmPayment),
[CancelPayment](https://servicestest.ameriabank.am/VPOS/Help/Api/POST-api-VPOS-CancelPayment),
[RefundPayment](https://servicestest.ameriabank.am/VPOS/Help/Api/POST-api-VPOS-RefundPayment).

### Translation and AI providers

All these inputs belong **only on the backend host**. Configure only providers
actually enabled for production; an absent key skips a provider.

| Service | Credential variables | Production setup |
| --- | --- | --- |
| Google Cloud Translation v2 | `GOOGLE_TRANSLATE_API_KEY` | Enable Cloud Translation API and required billing; restrict the key to that API, and server egress IPs when fixed |
| Azure Translator | `AZURE_TRANSLATOR_KEY`, `AZURE_TRANSLATOR_REGION` | Key and region must refer to the intended Azure Translator resource |
| Gemini / AI Studio | `AI_GEMINI_API_KEY` | Dedicated Gemini credential, separate from Maps/Translation |
| Groq | `AI_GROQ_API_KEY` | Production provider account and quota |
| OpenRouter | `AI_OPENROUTER_API_KEY` | Current code permits only free-model routes; a funded key does not remove that guard |
| Cloudflare Workers AI | `AI_CLOUDFLARE_API_KEY`, `AI_CLOUDFLARE_ACCOUNT_ID` | Account-scoped token granting Workers AI access; separate from the Pages deploy token |
| Mistral | `AI_MISTRAL_API_KEY` | Production provider account and quota |
| Cohere | `AI_COHERE_API_KEY` | Check production entitlement; do not assume a trial key is production-ready |
| NVIDIA NIM | `AI_NVIDIA_API_KEY` | Production provider account and quota |
| Z.ai | `AI_ZAI_API_KEY` | Key must match the configured regional endpoint |
| Custom OpenAI-compatible service | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Trusted HTTPS endpoint and compatible model |

`AI_PROVIDER_ORDER`, optional `AI_CHAT_PROVIDER_ORDER`, `AI_<PROVIDER>_MODEL`,
`AI_<PROVIDER>_CHAT_MODEL` and `AI_<PROVIDER>_BASE_URL` select the actual requests.
Check the configured model is available before launch; do not assume documented
free quotas/model names remain current. Set provider budgets/quotas and
`AI_ENFORCE_LIMITS=true`; review application limits and worker scope. Do not disable
Google key restrictions globally to repair an unrelated service. The maps/geocoding
paths also use MapLibre/OpenStreetMap/Nominatim without a configured Google key;
changing Maps credentials does not change those providers or their usage policies.

### Hosting, CI and discovery

The exact repository variable/secret mapping is in
[Opt-in CI and hosting](#opt-in-ci-and-hosting). `DISCOVERY_WORKER_TOKEN` is a
backend/CI shared secret; generate a long random value and update both sides.
`CLOUDFLARE_API_TOKEN` should grant **Account → Cloudflare Pages → Edit** on
the deployment account, not unrestricted account access. `CLOUDFLARE_ACCOUNT_ID`
is an identifier; the workflow stores it as a secret by convention. The
`AI_CLOUDFLARE_API_KEY` is a different token for a different service. See
[Cloudflare CI upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

`INDEXNOW_KEY` is a public ownership proof served with the static artifact; it is
not the worker authorization secret. Keep build/backend values aligned. Search
Console/Bing ownership uses the chosen DNS/HTML verification; no Google Search
Console service-account credential is currently consumed by this app. Domain/DNS
and TLS setup are required separately. Registrar credentials stay in the operator's
credential store, not the app. For alternative hosts, configure their deploy token
only when a deployment integration is implemented; the checked-in worker targets
Cloudflare. `SUPABASE_ACCESS_TOKEN` is an operator/CLI/MCP management credential
when used, not a runtime app key and not a public build input.

### Release verification, backup and rotation

Before enabling production traffic, verify the effective environment and service
account permissions rather than only the existence of variable names:

1. Confirm hosted client/backend plane, HTTPS origins, JWT/PostgREST compatibility,
   RLS and required production migrations; no localhost, Tailscale or Docker endpoints.
2. Check native package, EAS project, Firebase client, FCM project and distribution
   certificate. Install a build and test Maps, notification permission/background
   delivery and app-link handoff; repeat through Play internal testing for Play signing.
3. Test mail to a real authorized recipient from the verified domain, payment
   sandbox/live transition with the bank's procedure, and configured translation
   fallbacks. Confirm no sandbox redirect, mock payment or noop push is active.
4. Verify a web artifact and private-route fallback before enabling discovery CI.
   Native builds do not deploy the backend/site; web deploys do not update native keys.
5. Keep a credential inventory in the password manager: provider/project, owner,
   purpose, restrictions, storage location, expiry and rotation date. Never put values
   in this document, screenshots, logs, tickets or committed credential files.
6. Run the release gate `npm run test:all`: knowledge freshness, the script
   suites (production env, deep links, knowledge), typecheck, lint, client jest
   and backend vitest. For any product change, review the affected support
   guides, run `npm run knowledge:review -- --guide=<id>` and
   `npm run knowledge:review -- --product`, then `npm run knowledge:build`;
   commit code, guide reviews and the generated bundle together. Never refresh
   review stamps to make the gate green.

For ordinary provider keys, create a replacement, apply restrictions, update the
appropriate host/EAS/CI store, rebuild or restart the affected consumer, verify,
then revoke the old key. For a confirmed leak, revoke promptly and recover delivery.
Do not treat JWT/encryption or signing-key changes as ordinary API-key replacement:
they can invalidate sessions, strand ciphertext or prevent application updates.
Coordinate those migrations and preserve recovery material before revocation.

### Social sign-in providers

Code: `backend/src/routes/oauth.ts`, `backend/src/lib/oauth/*`,
`docs/AUTH_PROVIDERS.md`. Each provider is optional and its button appears only
when the backend advertises it (`GET /api/auth/oauth/providers`), so an empty
configuration hides the button instead of failing at the provider.

**One app per provider serves both planes where the provider allows it.** Keep
the same client ID/secret in `backend/.env` (live) and `backend/.env.local`
(local); only `OAUTH_CALLBACK_BASE_URL` differs (`https://api.attnd.io` vs
`http://localhost:3000`). Register both callbacks in the provider dashboard:

| Provider | Live callback | Local callback | One app for both? |
| --- | --- | --- | --- |
| Google | `https://api.attnd.io/api/auth/oauth/google/callback` | `http://localhost:3000/api/auth/oauth/google/callback` | **Yes** — add both redirect URIs to the same Web client (Google allows `http` for localhost) |
| LinkedIn | `https://api.attnd.io/api/auth/oauth/linkedin/callback` | none (HTTPS required) | **Partly** — the same app can hold both, but the local callback must be an HTTPS tunnel host; `http://localhost` is not accepted |
| Apple | `https://api.attnd.io/api/auth/oauth/apple/callback` | none (HTTPS, no localhost/IP) | **Partly** — the same Services ID can hold up to 100 website URLs (10 for individuals); add a tunnel return URL if local testing is required |
| Telegram | `https://api.attnd.io/api/auth/oauth/telegram/callback` | `http://localhost:3000/api/auth/oauth/telegram/callback` (add it in BotFather if accepted) | **Yes** — Telegram Login is OpenID Connect and BotFather registers a list of allowed URLs on one bot |

**Production evidence (2026-11-08):** Google is configured, Google Cloud audience
is In production, and a complete sign-in with the existing production administrator
returned to System health. The identity linked to the existing admin; permissions
were preserved. LinkedIn is also configured; its production OAuth callback
completed and correctly required registration consent for an unmatched LinkedIn
member. No new profile was created for that test. Telegram is configured in production; the official login page accepts the callback,
and the live round trip reached the expected registration-consent guard;
Apple is unconfigured.
Details and rollback: [PRODUCTION_VERIFICATION_2026-11-08.md](PRODUCTION_VERIFICATION_2026-11-08.md).

Notes that are easy to forget:

- **Google**: publishing status is now In production. For identity-only
  openid/email/profile scopes, Google documents an exception to the Testing
  allowlist; do not treat the displayed 100-user cap as a universal sign-in cap.
  See [Google app states](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview).
  No JavaScript origin is needed — the exchange is server-side.
- **Apple**: requires an existing App Store app using Sign in with Apple, a
  Services ID (the `client_id`), the `.p8` key (downloadable once), the Team ID
  and the Key ID. Return URLs must be `https` and the domain must be verified in
  the Services ID configuration.
- **LinkedIn**: create the app, attach the company page, add the
  *Sign In with LinkedIn using OpenID Connect* product, then copy the Client ID
  and **Primary** Client Secret. Redirect URLs are exact-match and HTTPS.
- **Telegram**: Telegram Login is OIDC. In BotFather → your bot → **Login
  Widget**, add every allowed redirect URL and copy the **Client ID** (the
  numeric bot id) and **Client Secret**. There is no `/setdomain` step anymore.
  Without the exact callback URL in that list Telegram refuses to redirect.
- `APP_WEB_URL` decides where the browser lands after the callback
  (`/<locale>/oauth-callback`). Test the round trip at the same origin the app is
  served from; a phone/dev-client on a LAN host needs an HTTPS tunnel for Google
  because Google only accepts `http` for `localhost`.
- After editing env files, **restart the backend** (config is read at startup),
  then verify `curl -s https://api.attnd.io/api/auth/oauth/providers` lists
  exactly the intended providers. The app reload is required too: the provider
  list is cached for the session.
- Never commit the client secrets. They live only in the gitignored
  `backend/.env` / `backend/.env.local` locally and in the host's secret store in
  production. Rotate a leaked secret in the provider dashboard first.

#### Apple: credentials plan (not configured yet)

Apple is the only provider without credentials today; its button stays hidden
until all four values are present. When the App Store app exists:

1. Paid Apple Developer Program membership (Account Holder or Admin role).
2. **Certificates, Identifiers & Profiles → Identifiers → + → Services ID**
   (e.g. `io.attnd.signin`). Enable **Sign in with Apple** → Configure:
   Primary App ID = the iOS App ID for `com.tanches.attndio`; Domains =
   `api.attnd.io`; Return URLs =
   `https://api.attnd.io/api/auth/oauth/apple/callback`. Add a tunnel return URL
   only if local Apple testing is needed — Apple rejects `http` and localhost.
3. **Keys → +** → enable Sign in with Apple → download the `.p8` once; record the
   **Key ID**.
4. Record the **Team ID** and set
   `OAUTH_APPLE_{CLIENT_ID,TEAM_ID,KEY_ID,PRIVATE_KEY}` in the host secret store
   and in `backend/.env.local`. The API mints the ES256 `client_secret` itself.
5. Verify `/api/auth/oauth/providers` lists `apple`, complete one web sign-in,
   and confirm the identity and consent rows. Apple requires an App Store app
   that already uses Sign in with Apple; the Services ID cannot be configured
   before that app exists.

#### Native login for mobile apps (plan)

The app currently uses `WebBrowser.openAuthSessionAsync` and the same server-side
code flow on web and native. That is deliberate: provider secrets stay on the
server, there is one audit surface, and account/consent rules are identical. The
native-SDK upgrade is a separate slice, not a config change:

1. **Apple**: add `expo-apple-authentication`. The native sheet returns an
   identity token/authorization code; send the authorization code to a new
   backend endpoint that reuses the existing Apple exchange and verification.
   Requires the Sign in with Apple capability on the iOS App ID and a new build.
2. **Google**: add a native Google Sign-In SDK. It needs the iOS URL scheme
   (reversed client ID), an Android OAuth client for package
   `com.tanches.attndio` with the EAS signing SHA-1/SHA-256, and
   `serverClientId`. The app posts the `idToken` to a new backend endpoint that
   verifies it through the existing Google JWKS path.
3. **Telegram**: use the official Telegram Login iOS/Android SDKs, or keep the
   browser flow. Any native result still goes through a one-time code exchange
   with the same state/consent rules. LinkedIn has no native SDK: keep the
   browser flow.
4. Every native path must keep: a one-time code (never a token) returned to the
   app, consent recorded only for new accounts, the verified-email linking rule,
   `/api/auth/me` parity, and tests that stub provider verification without a
   real device.
5. Acceptance: real iOS and Android builds sign in with each configured
   provider; the same provider identity resolves to the same account on
   web/native; App Store guideline 4.8 and self-service deletion still pass.

Native SDK work adds dependencies and requires native rebuilds, so schedule it
as its own change with the store checklist.

## Observability, alerting and recovery

This section is the operational half of the deployment: how a broken production
is noticed and how it is recovered. Code support is in place; creating the two
Sentry projects, the uptime monitors and the backup policy are account-level
actions performed once per production plane.

### Sentry: app and API projects

Create **two** Sentry projects so releases and ownership stay separate. Free-plan
usage quotas are shared at organization level, not doubled by two projects;
start with the existing plan and upgrade only for measured quota/team needs:

| Project | Consumer | Key variables |
| --- | --- | --- |
| app | Expo native + web bundle | `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_ENVIRONMENT`, `EXPO_PUBLIC_SENTRY_RELEASE`, `EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`; build-only `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_URL`, `SENTRY_AUTH_TOKEN` |
| api | Fastify backend | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE` |

`EXPO_PUBLIC_*` values are public write keys (they ship in the JS bundle). The
backend DSN and the Sentry auth token are secrets and live only in the backend
host/EAS secret store, never in a committed file.

Behavior implemented in this repository:

- The app initialises the SDK at the root layout (`src/lib/sentry.ts`) and wraps
  the root component. With no DSN it is a strict no-op, including during the
  static export and Jest.
- The API initialises before Fastify is constructed (`backend/src/lib/sentry.ts`)
  and registers `fastifyIntegration` so unhandled route errors and 5xx responses
  are captured. Unhandled rejections/exceptions are captured in
  `backend/src/server.ts`, and queued events are flushed on shutdown.
- **PII**: the app uses `sendDefaultPii: false`; the API pins Sentry v11's
  restrictive `dataCollection` (no user info, cookies, headers, bodies,
  database/GenAI payloads) because v11's defaults collect more than v10 did.
  Both SDKs also run the shared `backend/src/shared/observability.ts` scrubber,
  which removes user identity, request headers/cookies/bodies, query strings,
  emails, bearer tokens and JWT shapes from messages. Do not add
  `Sentry.setUser` or attach emails/IDs.
- **Backend logs → Sentry Logs (Pino).** The API keeps Pino as its only logger
  (Fastify's default) and registers `pinoIntegration` with pinned levels:
  `warn` → a Sentry Log, `error`/`fatal` → an issue, `info`/`debug`/`trace`
  stay on stdout. Do not drop those level lists — the integration default is
  *every* level as a log (one line per request) and *no* level as an issue.
  Logs are a separate dataset from events, so `dataCollection` and
  `beforeSend` do not apply: `beforeSendLog` runs the shared `scrubLog`, which
  also removes Fastify's `req.remoteAddress`/`remotePort` and `ip` bindings
  (raw IPs are PII in log text). Expect duplicate capture of 5xx (once from
  `fastifyIntegration`, once from the pino error level, marked
  `auto.log.pino`/`handled`); untrack the Fastify logger if that becomes
  noisy. `info` is never persisted by the API itself (stdout only) — host log
  retention is a separate decision.
- **Server-side geo scrubbing (required, project setting).** Sentry extracts
  geo/country/city from the *ingest* IP even when IP storage is disabled
  (documented behavior), so SDK options alone are not enough. On **both**
  projects enable *Prevent Storing of IP Addresses* (`scrubIPAddresses`) and add
  an Advanced Data Scrubbing rule `[Remove] [Anything] from [$user.geo.**]`
  (API: `relayPiiConfig` with an `anything/remove` rule for `$user.geo.**`).
  Verified live: the stored event has `user.geo = {}` and no IP.
- **Env placement.** Client Sentry dev values belong in `.env` (gitignored), not
  `.env.local`: `npm run env:local|lan|hosted` rewrites `.env.local` and would
  drop them. Backend values stay in `backend/.env.local` for local dev and in
  the host secret store for production.
- The EU organization `attndio` already has the `attndio-app` and `attndio-api`
  projects. Copy their DSNs from the Sentry project settings into the
  production stores; the local gitignored env currently holds working keys.
- `SENTRY_RELEASE`/`EXPO_PUBLIC_SENTRY_RELEASE` must identify the deployed build
  (git SHA or image tag). Set them in CI/EAS so events resolve to a release.
- A production backend **fails startup** when `SENTRY_DSN` is empty; this is
  enforced by `backend/src/lib/production-config.ts`. The production-like
  rehearsal also runs `NODE_ENV=production`, so it needs a non-empty DSN too
  (see "Local verification → Production-like rehearsal").
- Source maps/dSYMs: the `@sentry/react-native/expo` plugin is added by
  `app.config.js` when `SENTRY_ORG`/`SENTRY_PROJECT` are present. Set
  `SENTRY_AUTH_TOKEN` in EAS for native builds, and upload the web bundle maps
  with `npx sentry-expo-upload-sourcemaps dist` after `npm run build:web:prod`
  (the `sentry-expo-upload-sourcemaps` bin ships with `@sentry/react-native` 7.x).
- Alert rules to create: new issue in `api` and `app`; error-rate spike above
  the free-tier noise floor; release regression. Route to the on-call
  email/phone. Set the project's data retention deliberately (free plan is
  short; the retention window is the triage window).

Verify: deploy a build with the DSN set, throw a deliberate error behind a
temporary route or test button, and confirm it appears with the expected
`environment`, `release` and no PII. Remove the probe afterwards.

### Uptime and cron monitoring

Use **UptimeRobot Free** for the initial public HTTP checks (commercial use is
permitted): the baseline polling interval is **5 minutes**, not 60 seconds.
Record this detection delay plus provider confirmation/notification latency in
the runbook. A 60 s plan is an optional upgrade when a shorter response target is
needed. Create these checks:

| Check | Target | Interval | Notes |
| --- | --- | --- | --- |
| API readiness | `https://<api>/health` | 5 min | Returns 503 when Postgres is unreachable |
| API liveness (optional) | `https://<api>/health/live` | 5 min | Process-only; separates process death from DB outage |
| Public site | `https://<origin>/` | 5 min | Confirms the static host + TLS |
| Booking smoke | one stable public queue/event page | 5 min | Prefer a dedicated unlisted test entity; avoid production customer data |
| Authenticated path | one read-only endpoint with a dedicated test account | 15 min | Separate runner or provider with authenticated checks; do not assume Free supports Authorization headers. Never put the token in the URL. |

`/health` proving the database matters: the process can stay alive while every
API call fails. `/health` is the alerting probe; `/health/live` is for
diagnosis.

**Worker deployment mode.** The in-process schedulers run on exactly one
replica: the process that holds the PostgreSQL advisory lock
`attndio:workers`. Followers serve HTTP only and retry the lock, taking over
automatically if the leader exits or loses its database session. No extra
table or environment flag is needed; do not run a second scheduler process
outside this lock (for example a one-off script that imports the worker
helpers).

AI translation shutdown is cooperative: stop scheduling, drain the active request
and checkpoint writes, then close the database pool. Install
`scripts/ops/attndio-api-drain.conf` as
`/etc/systemd/system/attndio-api.service.d/20-ai-drain.conf` and run
`systemctl daemon-reload`. Its 120-second stop budget covers the current
60-second AI deadline plus checkpoint/connection cleanup; increase it if the
configured provider deadline grows. A completed request must not write after
`sql.end()`. An independent AI heartbeat checks DB access and worker activity
while a long translation pass runs; it does not imply every translation succeeded.

**Worker heartbeats.** Each in-process scheduler pings a per-worker heartbeat
URL after a successful tick, and `<url>/fail` after a failed tick. Worker tick
frequency is distinct from monitoring frequency: the sender throttles pings to
`HEARTBEAT_MIN_INTERVAL_MS` (default 60 s). Start fast-worker monitors at a
60 s expected ping period with at least 120 s grace; allow tick jitter, network
delay and deploy restarts, and prove an actual stopped-worker alert.

| Worker | Env variable | Worker tick | Expected ping period / initial grace |
| --- | --- | --- | --- |
| Reminders + attendance delivery | `HEARTBEAT_URL_REMINDERS` | 60 s | 60 s / 120 s |
| Freed-slot passes + offer expiry | `HEARTBEAT_URL_FREED_SLOTS` | 30 s | 60 s / 120 s |
| Subscription payment reconciliation | `HEARTBEAT_URL_SUBSCRIPTION_PAYMENTS` | 15 s | 60 s / 120 s |
| AI job worker | `HEARTBEAT_URL_AI_JOBS` | 5 s | 60 s / 120 s |
| Editorial importer | `HEARTBEAT_URL_EDITORIAL` | 5 min | 5 min / 5 min |
| Webhook delivery | `HEARTBEAT_URL_WEBHOOKS` | 15 s | 60 s / 120 s |

Empty values disable that worker's reporting. Enable a heartbeat in the
provider only when the corresponding feature is enabled in this deployment (for
example, the editorial monitor is useful only when `DISCOVERY_DEPLOY_ENABLED` /
editorial settings are on). A heartbeat miss must page the same on-call route as
Sentry.

For heartbeats, choose a hosted provider whose current plan permits commercial
use and supports the success URL plus `/fail` contract, or
[self-host Healthchecks](https://healthchecks.io/docs/self_hosted/) (BSD-licensed)
on independent existing infrastructure. Self-hosted software has no license fee;
hosting and alert delivery are still operational costs. Do not assume free HTTP
checks include heartbeat monitoring, or that a personal/hobby plan covers this
commercial deployment. Keep monitor credentials in the provider/runner secret
store. An unconfigured heartbeat or authenticated probe remains an open launch
gate, not a reason to mark observability complete.

### Supabase backups, PITR and restore drill

- Before inviting users, choose and prove **daily recovery**. The managed path is
  Supabase Pro daily database backups (7-day retention). The free-plan alternative
  requires an automated daily logical export to encrypted off-site storage,
  failure/missed-run alerts, at least 7 daily copies and a successful restore
  drill. A manual download or a copy on the API host alone does not satisfy this.
  Record the owner, schedule, retention and actual RPO/RTO; daily copies can lose
  up to a day's changes. A free project can pause, which must be accounted for.
- **PITR is optional, separately billed**, and must be selected when the accepted
  data-loss window requires it; it is not included in the basic daily-backup
  profile. Do not describe a daily SQL dump as equivalent to PITR.
- **Copy Storage objects separately** (covers, published locale JSON/manifest,
  and other used buckets). Database backups contain object metadata, not the
  file contents. R2 Standard's free allocation can hold a small encrypted archive,
  but copying, retention, quotas and restore are our responsibility. See
  [Supabase backups](https://supabase.com/docs/guides/platform/backups) and
  [R2 pricing](https://developers.cloudflare.com/r2/pricing/).
- Back up `ATTENDANCE_ENCRYPTION_KEY` and the auth/JWT secrets outside the
  database. A restore without the same encryption key leaves attendance and
  editorial ciphertext unreadable.
- Alert on Supabase project health, disk, connections and failed backups.
- **Restore drill** (repeat after the first production backup and at least
  quarterly): restore the latest backup into a scratch project, apply
  `supabase/local/extras.sql` if the restore omits cross-schema objects, point a
  local backend at it, and verify row counts for the critical tables
  (`profiles`, `organizations`, `queues`, `tickets`, `attendance_*`,
  `payment_intents`, `email_log`, `language_resources`), a Storage object from
  each bucket, and one encrypted attendance credential with the production key.
  Record date, backup timestamp, restore duration (RTO), newest recovered row
  (RPO) and any failures. Never restore over production.

### Recovery evidence and ownership

Keep the Sentry project owners, uptime monitor owners, on-call rotation and the
last restore-drill result in the operator runbook/password manager. The O12
acceptance evidence is: a deliberate test error in both Sentry projects with the
right release/environment, a forced `/health` failure that alerts, a stopped
worker that trips its heartbeat, and a dated restore-drill record.

### Observability deployment TODO

Check these off as the live deployment is completed. The first block is already
done on 2026-11-01; the rest needs the hosting/monitoring accounts.

**Done (Sentry)**

- [x] Create Sentry projects `attndio-app` (React Native/web) and `attndio-api`
      (Node/Fastify) in EU org `attndio`.
- [x] Wire both SDKs (root layout + Fastify), with `environment`/`release` tags.
- [x] Verify live delivery: API issue `ATTNDIO-API-1`, app issue
      `ATTNDIO-APP-1`; envelopes returned HTTP 200.
- [x] PII + GeoIP: `dataCollection` restricted (API), `sendDefaultPii: false`
      (app), `scrubIPAddresses=true`, and the `$user.geo.**` removal rule on both
      projects. Stored events show `[email] token=[redacted]`, no IP,
      `user.geo = {}`.
- [ ] Review, then resolve/delete the two smoke issues (`ATTNDIO-API-1`,
      `ATTNDIO-APP-1`) in the Sentry projects.

**Sentry alerts and releases**

- [ ] Create alert rules in **both** projects: new issue, error-rate spike, and
      release regression. Route them to the on-call email/Slack.
- [ ] Decide and record alert ownership + on-call rotation in the runbook.
- [ ] Set `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_URL`, `SENTRY_AUTH_TOKEN` in
      EAS for native builds (auth token is a secret, never committed).
- [ ] Set `EXPO_PUBLIC_SENTRY_RELEASE`/`SENTRY_RELEASE` to the deployed git SHA
      or image tag in CI/EAS; confirm the tag appears on a production event.
- [ ] Upload native source maps/dSYMs and verify a symbolicated native stack
      trace (not just a JS trace).
- [ ] After `npm run build:web:prod`, upload web maps with
      `npx sentry-expo-upload-sourcemaps dist` and verify a stack trace.
- [ ] Set `SENTRY_DSN` on the production API host and `EXPO_PUBLIC_SENTRY_DSN`
      in the production web/EAS build; confirm the backend refuses to boot
      without the API DSN.

**Uptime checks (Free HTTP baseline)**

- [ ] API readiness: `https://<api>/health`, 5 min, alerts on 503.
- [ ] API liveness: `https://<api>/health/live`, 5 min (optional, for diagnosis).
- [ ] Public site: `https://<origin>/`, 5 min (host + TLS); record detection delay.
- [ ] Booking smoke: one stable public queue/event page, 5 min, dedicated
      unlisted test entity.
- [ ] Authenticated read-only path with a dedicated test account, 15 min, using a
      runner/provider that supports secret headers; token outside this repo/URL.
- [ ] Force one `/health` failure (or stop Postgres briefly) and confirm an
      alert fires; record who received it.

**Worker heartbeats**

- [ ] Create a heartbeat monitor per enabled worker and set the URL:
      `HEARTBEAT_URL_REMINDERS`, `HEARTBEAT_URL_FREED_SLOTS`,
      `HEARTBEAT_URL_SUBSCRIPTION_PAYMENTS`, `HEARTBEAT_URL_AI_JOBS`,
      `HEARTBEAT_URL_EDITORIAL`, `HEARTBEAT_URL_WEBHOOKS`.
- [ ] Confirm only one replica holds the `attndio:workers` advisory lock; a
      second replica must serve HTTP without starting schedulers, and must take
      over after the leader stops.
- [ ] Verify heartbeat provider entitlement and success/`/fail` delivery.
- [ ] Use the ping periods/grace in the table, not the sub-minute worker ticks;
      keep `HEARTBEAT_MIN_INTERVAL_MS=60000` unless deliberately adjusted.
- [ ] Stop one worker and confirm its heartbeat trips; restart and confirm it
      recovers.
- [ ] Enable the editorial monitor only when the editorial importer is enabled.

**Supabase backups and recovery**

- [ ] Prove managed or automated off-site daily database backups, at least 7
      copies, missed/failed-run alerts and the accepted RPO/RTO; record the owner
      and schedule. Record whether separately billed PITR is needed.
- [ ] Copy Storage file contents separately and prove archive retention/restore.
- [ ] Back up `ATTENDANCE_ENCRYPTION_KEY`, `SUPABASE_JWT_SECRET`/
      `AUTH_JWT_SECRET` and the service-role key outside the database.
- [ ] Configure Supabase health, disk, connection and failed-backup alerts.
- [ ] Run the first restore drill: restore to a scratch project, verify critical
      table row counts, one Storage object per bucket, and an encrypted
      attendance credential; record date, backup timestamp, RTO, RPO and
      failures.
- [ ] Schedule the next drill (quarterly) and put the result in the runbook.

**Final production proof**

- [ ] Deploy with the real DSNs/releases; send one deliberate production error
      and confirm environment/release and PII/geo scrubbing on the stored event.
- [ ] Confirm the uptime monitors and heartbeat monitors are green, then archive
      the evidence in the runbook.

## Architecture

The web build is a static export with two page classes:

| Class                  | Examples                                                                                                                                                                                                                                                                                                                                                  | Output                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Public SEO pages (SSG) | `/{locale}`, `/{locale}/browse`, `/{locale}/browse/{category}`, `/{locale}/org/{id}`, `/{locale}/queues/{id}`, `/{locale}/events/{id}`, `/{locale}/features`, `/{locale}/features/{kind}`                                                                                                                                                                 | real HTML per locale, generated at build time |
| Client-only routes     | private `(app)` routes, `/{locale}/owner/queues/{id}/*`, `/{locale}/operator/queues/{id}/*`, `/{locale}/organizations/{id}/*`, `/{locale}/monitor/{id}/*`, `/{locale}/verify/{queueId}/{code}`, `/{locale}/queues/{id}/book`, `/{locale}/queues/{id}/watch`, `/{locale}/queues/{id}/operator/*`, `/{locale}/user/clients/{id}`, `/{locale}/q/{code}` (short alias), legacy `/attendance/{id}` | `dist/app-shell.html`, rendered client-side   |

`dist/index.html` is also normalized to the same shell. It is the root
`<Redirect>` page, so it has no route content and is safe to use as a generic
fallback. The build intentionally removes Expo Router's hydration flag for the
fallback: the shell was rendered for `/`, not for the requested private route,
so hydrating it would mismatch (React error #418). Full client rendering is the
correct behavior for fallback loads.

Because the shell is `noindex`, the bare domain must never be served as its
document. On Cloudflare Pages, `functions/index.ts` handles `/` with a
language-negotiating 302 (cookie -> `Accept-Language` -> `/en/`); on hosts
without Pages Functions the host must answer `/` with a 301 to the
default-locale home (`/en/`, see the `_redirects` rules below). Otherwise
crawlers see `noindex` for the main page. The root shell stays only as the
fallback for paths with no static file and no rule.

The shell is `noindex,follow`, sets `<html lang>` / `dir` from the URL's locale
before the bundle runs, serializes the **actual exported locale set** as
`__seo_langs__`, and keeps the normal app entry/assets. The app keeps `lang`/`dir`
in sync on later client-side language switches.

**Hosting-independent rule:** serve static files first. Only a request with no
matching file may receive `app-shell.html` (HTTP 200). Never send frontend
traffic through Fastify, and never rewrite a path that already has a generated
HTML file. Do not use a forced rewrite that shadows static files.

### Published UI vs SEO deployed

These are two different states:

| State                      | Source                                                                                      | Immediate effect                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Translations published** | `language_resources.published_version = version` + versioned Storage file + `manifest.json` | Runtime UI can fetch/use the language                                                          |
| **SEO deployed**           | `npm run build:web:prod` + deployment of `dist/`                                                 | Prerendered locale pages, canonical/hreflang, sitemap, robots, and shell `__seo_langs__` exist |

A language must be **enabled and published** to be runtime-supported. A
**build-exported** language is the subset present in `dist/` after `build:web:prod`.
Runtime-only languages use the noindex shell until the next export; they must
never be advertised in canonical, hreflang, or the sitemap.

`resolveBuildLanguages()` is the synchronization seam: enabled DB languages ∩
(bundled `en` ∪ published UI locales). The SEO postbuild derives the actual
build set from `dist/` and injects it into every HTML document; it never falls
back to the full default language registry.

### UI translation generation

The admin Languages toolbar exposes **Force regenerate** for row, bulk and retry
actions. Leave it unchecked to reuse validated translations and resume a failed
job with the same English source and language set. Check it to create a fresh job
and bypass cached translations. This creates drafts; publishing stays explicit.

Accepted strings and the English source snapshot are checkpointed in `ai_jobs`.
The optional `locale_translation_cache` table (migration
`20261104000200_locale_translation_cache.sql`) reuses validated strings across
jobs, keyed by locale, translation path and English source hash. Cache reads and
writes are best-effort: without that migration generation still runs, but only
job checkpoints are reusable. `AI_LOCALE_CACHE=false` disables this cache.

Google/Azure translation repairs damaged interpolation placeholders with a
bounded HTML request for the affected string, then checks every placeholder.
Provider quotas still apply; Force does not bypass rate limits. With Use AI off,
failed text providers never trigger AI requests.

## Build

### One organization page

`/{locale}/org/{id}` is the sole public organization profile, including its
listed booking services and FAQ. Events are discovered as individual dates in
the flat events feed, never as offerings in the booking organization catalog. The retired
`/{locale}/browse/org/{id}` route has no `generateStaticParams` and no entity
SEO. Postbuild also prunes any stale alias HTML and excludes its path even if
an old indexing flag survives in the database. The sitemap, hreflang,
discovery manifest, `llms.txt` and IndexNow targets contain only canonical pages.
The admin cannot enable indexing for this retired address.

The committed `public/_redirects`, copied to `dist/_redirects`, supplies the
permanent alias redirect for Cloudflare Pages and Netlify:

```text
/:locale/browse/org/:id /:locale/org/:id 301
```

Keep this rule before fallback rules. It uses named placeholders described in
the [Cloudflare Pages redirect documentation](https://developers.cloudflare.com/pages/configuration/redirects/).
Hosts must apply the redirect before serving the app shell. The client also
redirects old bookmarks, with noindex on that route. Vercel needs the equivalent
`redirects` entry shown below; it does not read `_redirects`.

`/queues/{id}` is a service page for booking or retained walk-in queues only.
Attendance has only `/events/{occurrenceId}` public pages with RSVP/confirmation;
its series remains an internal scheduling entity. No attendance queue HTML,
service schema, canonical/hreflang, sitemap or discovery-manifest entry is
generated. The admin catalog lists attendance dates as events, and refuses a
queue-page indexing action for their parent series. Owner GEO controls are on
each date in the schedule panel.

Old attendance `/queues/{id}` bookmarks, including `/book` and `/watch`, use the
noindex client shell and resolve to the next active event or most recent
historical event. This compatibility redirect requires JavaScript and is not
a second public view. With no dates, it offers browse without inventing a target.
Do not add a blanket host redirect for `/queues/*`: valid booking services use
that path. Normal booking `/book` includes public service facts but remains a
noindex action screen without its own static export or sitemap entry.

From the repository root:

```sh
npm run build:web:prod
```

`build:web` is the developer preview: it follows `.env.local` precedence, so a
machine switched to the local stack can bake a local API/Supabase origin (and a
matching too-narrow CSP) into the artifact. A deployable build must use
`build:web:prod`, which loads only the production env, runs the export with
`EXPO_NO_DOTENV=1`, reuses the same env for the SEO/CSP postbuild, and scans the
artifact for developer-only hosts.

`build:web` runs, in order:

1. `node scripts/switch-env.mjs check --client` — validates the client/Supabase
   plane; Fastify is not part of a static build.
2. `node scripts/generate-web-seo.mjs --check` — refuses a localhost/missing
   `EXPO_PUBLIC_SITE_URL`.
3. `node scripts/clean-web-dist.mjs` — removes the previous export so disabled
   languages/removed entities cannot leave stale indexable files.
4. `expo export --platform web` — writes prerendered HTML and the client bundle
   to `dist/`.
5. `node scripts/generate-web-seo.mjs` — prunes non-URL artifacts (`(app)`,
   `(auth)`, literal `[param]` files), writes `dist/app-shell.html`, normalizes
   `dist/index.html`, injects the exported locale/static-index maps, writes
   per-locale sitemaps, the sitemap index, and `robots.txt`.

Environment precedence is the same as Expo/backend: `.env.local` overrides
`.env`; CI should provide hosted values and must not contain a stale `.env.local`.
Use the existing commands:

```text
npm run env:local     # local client + backend plane
npm run env:lan       # local plane with a reachable LAN host
npm run env:hosted    # hosted client plane; backend local profile disabled
npm run env:status    # inspect resolved plane
npm run env:check     # full client/backend plane check (start scripts)
```

`build:web` uses `check --client` because the export does not call Fastify.

For a local preview export only, use the existing escape hatch:

```sh
# PowerShell
$env:SEO_ALLOW_DEV_SITE_URL='1'; npm run build:web
```

Required public env is documented in `README.md` §1; the key build variable is
`EXPO_PUBLIC_SITE_URL`.

### Generated output

```
dist/
  index.html                 # normalized SPA shell (root redirect + fallback)
  app-shell.html             # same shell; explicit rewrite target
  <locale>/...               # prerendered public HTML
  sitemaps/<locale>.xml
  sitemap.xml
  robots.txt
  _headers                   # generated security headers + public/_headers rules
  _redirects                 # copied from public/_redirects
```

`app-shell.html` is not linked and is disallowed in `robots.txt`; it is never
added to a sitemap. The root shell is likewise a redirect/fallback, not an SEO
landing page. `__seo_langs__` and `__seo_static_index__` are injected into every
HTML document by the postbuild step, outside React Head, so client hydration
cannot replace a build value with an empty runtime fallback.

The build also serializes `static_route_indexing` so admin static-page index
toggles affect the HTML robots meta, not only the sitemap. Changing that state
requires a rebuild.

`dist/_headers` is generated by `scripts/generate-web-seo.mjs` from two parts:
the site-wide security block (`/*`) and the path rules committed in
`public/_headers` (the AASA/assetlinks `application/json` and cache rules).
Add new path-specific rules to `public/_headers`, never directly to
`dist/_headers`; the postbuild step merges both so regenerating the file cannot
drop the deep-link rules. Rebuild after changing the API or Supabase origin so
the CSP matches the exported bundle. Deploy only the output of `npm run
build:web`: a raw `expo export` copies `public/_headers` but does not add the
security block.

## Host configuration

The three supported host shapes below all preserve public SSG pages. The
important difference is **how static-file precedence is expressed**.

### Cloudflare Pages

Cloudflare Pages serves a static asset when one exists. If the project has no
top-level `404.html`, unmatched paths are served from the root `/` (SPA
fallback). Since `dist/index.html` is now the safe non-hydrating shell, the
default behavior is enough:

1. Build with `npm run build:web:prod`.
2. Deploy `dist` (Git integration or `npx wrangler pages deploy dist`).
3. **Do not add a top-level `404.html`** — it disables the default SPA fallback.
4. Verify `/en/owner/queues/<id>` and `/en/verify/<queueId>/<code>` directly
   (not only by client navigation) and refresh the page.

**Pages Functions.** The repo keeps `functions/` at the project root:
`functions/index.ts` negotiates the bare-domain interface language and
`functions/geo/ip-region.ts` returns the visitor's edge region. Run
`npx wrangler pages deploy dist` **from the repository root** so Wrangler
bundles that folder with the deployment; drag-and-drop uploads from the
dashboard cannot compile it. The root function sends `/` to the saved
`attndio_lang` cookie, otherwise the first supported `Accept-Language`, otherwise
`/en/` (302, `Cache-Control: no-store`, `Vary: Accept-Language, Cookie`). It reads
the exported allowlist from `dist/_i18n/root-locales.json` through `env.ASSETS`,
so it cannot redirect to a language directory the build did not produce.
Canonical/hreflang stay on the `/<locale>/...` pages; the root is a temporary
per-visitor redirect, never a 301. Pages Functions take over the routes they
match, so on Cloudflare the `/ /en/ 301` rule below is bypassed for `/`; keep it
for static-only hosts. The geo function reads `request.cf` (country, city,
region, rounded latitude/longitude) and returns JSON with
`Cache-Control: no-store`. `request.cf` is available on the Free plan and needs
no API key or external service, so region suggestions have no third-party quota.
Verify `https://attnd.io/geo/ip-region` returns a 2xx JSON payload after deploy
(it returns `{"success":false}` when the country is unknown, which is expected
for some VPN/Tor exits), and that `https://attnd.io/` lands on the language
matching the browser after a fresh visit.

Explicit rules are only needed if you do not want the default SPA behavior.
Cloudflare `_redirects` rules are applied even when a static asset matches, so
never use a broad rule that covers public pages. Use exact patterns for routes
that have no prerendered file. On Cloudflare Pages, `functions/index.ts` serves
`/` itself and `_redirects` are not applied to that request; the first rule below
is therefore the fallback for hosts without Pages Functions (and the local e2e
static server). The bare-domain redirect comes first — it must fire even though
`dist/index.html` exists:

```text
/ /en/ 301
/:locale/browse/org/:id /:locale/org/:id 301
/:locale/owner/queues/:id        /app-shell.html 200
/:locale/owner/queues/:id/*      /app-shell.html 200
/:locale/operator/queues/:id     /app-shell.html 200
/:locale/operator/queues/:id/*   /app-shell.html 200
/:locale/organizations/:id       /app-shell.html 200
/:locale/organizations/:id/*     /app-shell.html 200
/:locale/monitor/:id             /app-shell.html 200
/:locale/monitor/:id/*           /app-shell.html 200
/:locale/verify/:queueId/:code   /app-shell.html 200
/:locale/queues/:id/book         /app-shell.html 200
/:locale/queues/:id/watch        /app-shell.html 200
/:locale/queues/:id/operator     /app-shell.html 200
/:locale/queues/:id/operator/*   /app-shell.html 200
/:locale/user/clients/:id        /app-shell.html 200
/attendance/:id                  /app-shell.html 200
```

A top-level `404.html` + explicit rules gives real 404 status for unknown
paths, but new public entity URLs then 404 until the next export. The default
SPA fallback instead returns 200 and lets Expo Router render its not-found
screen. Choose deliberately; the default is simpler for an app with dynamic
links.

`public/_headers` (copied into `dist/_headers`) overrides the Content-Type for
the extensionless Apple file. Keep it deployed even when the host is not
Cloudflare:

```text
/.well-known/apple-app-site-association
  Content-Type: application/json
  Cache-Control: public, max-age=3600
  X-Content-Type-Options: nosniff

/.well-known/assetlinks.json
  Content-Type: application/json
  Cache-Control: public, max-age=3600
  X-Content-Type-Options: nosniff
```

Netlify reads the same file. Vercel does not; add equivalent `headers` entries
in `vercel.json` before relying on Universal/App Links there.

### Netlify

Netlify rewrites do **not** shadow existing files unless the rule ends in `!`.
Use a broad rewrite and leave static precedence intact:

`public/_redirects` (copied into `dist` by Expo) or `dist/_redirects`:

```text
/ /en/ 301
/:locale/browse/org/:id /:locale/org/:id 301
/*    /app-shell.html    200
```

The first rule keeps the bare domain (whose `index.html` is the noindex shell)
off the crawlable surface: `/` answers 301 to the indexable `/en/` home on
static-only hosts. Cloudflare Pages instead serves `/` from
`functions/index.ts` (302 into the visitor's language); the rule remains the
fallback there for every other host.

Do not add `200!`. Do not add a top-level `404.html` if you want unmatched paths
to reach the SPA shell. Netlify serves the matching prerendered HTML first;
`app-shell.html` is used only when no file exists.

Deploy the `dist` directory after `npm run build:web:prod`.

### Vercel

Vercel gives filesystem precedence to existing files before applying
`vercel.json` rewrites. Put this at the repository root:

```json
{
  "buildCommand": "npm run build:web:prod",
  "outputDirectory": "dist",
  "framework": null,
  "cleanUrls": true,
  "redirects": [
    { "source": "/", "destination": "/en/", "permanent": true },
    { "source": "/:locale/browse/org/:id", "destination": "/:locale/org/:id", "permanent": true }
  ],
  "rewrites": [{ "source": "/(.*)", "destination": "/app-shell" }]
}
```

With `cleanUrls: true`, the destination is `/app-shell` (Vercel resolves it to
`app-shell.html`). If `cleanUrls` is omitted, use `/app-shell.html` instead.
Existing prerendered HTML wins over the rewrite. Do not use a route that can
override generated files.

### Static hosts with no fallback or rewrite support

There is no way to serve arbitrary IDs from a static-only file set without one
of:

- host rewrite/fallback support (Cloudflare Pages, Netlify, Vercel, nginx
  `try_files`, S3 + CloudFront function, etc.);
- a custom 404 response that serves the shell (works, but the response status
  is 404; acceptable only for private/noindex routes, not for public SEO pages);
- changing private URLs to query/hash form (not recommended: breaks existing
  deep links, push links, and URL semantics).

If the chosen host has none of these, change the host. Do not add a Fastify
frontend route to work around it.

## API security: CORS, rate limits and edge rules

Status (2026-11-08, Asia/Yerevan): application security and the Free edge rate
rule are live. The rule is 300 requests per IP per 10 seconds, Block for 10
seconds, with bank and Crisp callback paths excluded. A controlled edge probe
returned Cloudflare 429; normal mixed GET/OPTIONS traffic, body limits, CORS,
proxy-IP handling and audit scrubbing passed. Bot Fight Mode is off; the
Cloudflare managed ruleset is always active. Real venue booking/check-in bursts
and signed provider callback delivery remain separate acceptance items. Dated
evidence and rollback: [PRODUCTION_VERIFICATION_2026-11-08.md](PRODUCTION_VERIFICATION_2026-11-08.md).

**Application layer (implemented).**

- `CORS_ORIGIN` is an exact comma-separated allowlist. A production start
  refuses `*`, so a foreign `Origin` gets no `Access-Control-Allow-Origin`.
  Only `Accept`, `Authorization`, `Content-Type` and `X-Requested-With` are
  allowed headers.
- `backend/src/lib/rate-limit.ts` is an in-process sliding window used by login,
  signup, email-exists, password reset/change, account deletion, invitation
  redemption and guest RSVP/cancel. Keys combine `request.ip` with the
  account/email identity; a full bucket returns `429` with `Retry-After`. This
  is the brute-force backoff; there is deliberately no hard account lockout, so
  a third party cannot lock a real user out by guessing passwords.
- `TRUST_PROXY` is required in production. Behind Cloudflare/nginx set the hop
  count (usually `1`) or the proxy CIDRs; use `false` only when the API is
  directly exposed. `true` is refused because it trusts a spoofable
  `X-Forwarded-For`. With trustProxy off, every client shares the edge address
  and the per-IP buckets become one global bucket.
- `BODY_LIMIT_BYTES` bounds request bodies (default 1 MiB). Request duration is
  bounded by the edge/proxy: keep its idle/origin timeout above the slowest
  legitimate admin call (editorial/manual import) and short enough to cut off
  abusive connections. Do not raise `BODY_LIMIT_BYTES` for a public route.
- API responses carry a restrictive CSP plus nosniff, frame denial, referrer,
  permissions, COOP/CORP and production HSTS; credential-bearing paths are
  `Cache-Control: no-store`.
- The static export writes `dist/_headers` (Cloudflare Pages/Netlify format)
  with HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy`, `Permissions-Policy` and COOP. Vercel needs the same
  values in `vercel.json`; nginx needs the equivalent `add_header` lines.
  The CSP includes the configured `EXPO_PUBLIC_SENTRY_DSN` origin, including
  regional ingestion hosts, and permits the Cloudflare Web Analytics script
  and beacon endpoint. Rebuild after changing the API/Supabase origins or
  Sentry DSN so the CSP matches.

**Edge layer (Cloudflare Free deployment task).** Keep the existing application
limiters; the edge adds coarse flood protection that survives API restarts.
Cloudflare Free supports **one rate-limit rule**, an IP counter, a **10 s counting
window** and **10 s Block duration**. Its rate-limit expression fields are limited
to Path and Verified Bot: do not copy `http.host` or Method conditions from a
normal WAF custom rule into this Free rate-limit rule.

The Rules language supports `eq`, `ne`, `contains`, `wildcard`, literal-set `in`,
`and`/`or`/`not` and functions such as `starts_with`/`ends_with` without regex.
`matches` specifically requires Business/Enterprise. Several paths joined with
`or` still share **one counter and one threshold**, not independent route limits.
The former four-rule/minute-window recipe is not the Free launch contract.
Sources: [rate-limit availability](https://developers.cloudflare.com/waf/rate-limiting-rules/),
[parameters](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/),
[operators](https://developers.cloudflare.com/ruleset-engine/rules-language/operators/).

In zone → Security → WAF → Rate limiting rules, create one rule:

```text
starts_with(http.request.uri.path, "/api/")
and http.request.uri.path ne "/api/payments/ameria/callback"
and http.request.uri.path ne "/api/support/crisp/hooks"
```

| Setting | Initial value |
| --- | --- |
| Counter | IP (Free default) |
| Requests / counting window | 300 / 10 s, **provisional until venue/NAT load testing** |
| Action / mitigation duration | Block / 10 s |
| Expected edge status | 429; verify live, do not assume an application JSON body or `Retry-After` |

This is a **zone-wide Path rule**. Our static site has no `/api/` routes; review
other proxied hostnames before enabling it. If strict API-host scoping is needed,
use a separate Free WAF custom rule `http.host ne "api.attnd.io"` with Skip of
**all rate limiting rules only** (not managed WAF), following
[Skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/).
Verify the saved rule and actual requests; do not assume all WAF fields are
available in every Cloudflare product.

All matching methods, including browser OPTIONS/preflight, share the IP bucket;
many attendees/operators on one venue Wi-Fi can share that IP. Measure the
expected simultaneous check-in/booking traffic before accepting the threshold.
300/10 s is deliberately not the old 300/min policy or a substitute for the
stricter auth/invitation/RSVP limits already implemented in Fastify.

The bank and Crisp callbacks are excluded from this **user-traffic bucket**:
provider IPs can carry events for many customers. Keep origin payment/key
validation and body limits; no new callback flood limiter is implemented by this
document. Verify delivery/retries and any WAF false positives with the providers.

**Bot Fight Mode stays OFF for the entire `attnd.io` zone on Free.** Free BFM is
zone-wide, can challenge API/mobile traffic, and cannot be bypassed by path,
Allow, Page Rules or WAF Skip. There is no supported "BFM on except callbacks"
configuration on Free. Keep DDoS protection and the **Free Managed Ruleset**
active, and use targeted Free WAF custom rules only when justified. Do not require
the paid full managed/OWASP rulesets. A UA string is spoofable; never use it as an
authorization allowlist. Do not add browser challenges to native/API, provider
callbacks, static assets, sitemap or app-link proof files. Optional Super Bot
Fight Mode with supported Skip exceptions requires a paid plan and a separate
live compatibility check.
[BFM limitations](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/),
[managed rules availability](https://developers.cloudflare.com/waf/managed-rules/).

### Before public signups (deployment gates)

The application layer is implemented and covered by
`backend/tests/security.test.ts`, `backend/tests/rate-limit.test.ts` and
`src/__tests__/generate-web-seo.test.ts`. The remaining work is configuration
and proof on the deployed hosts:

- [ ] `TRUST_PROXY` matches the real edge shape. Confirm a request through the
  edge logs the client IP (not the edge IP) and that a forged
  `X-Forwarded-For` from a direct client cannot change the bucket key.
- [ ] `BODY_LIMIT_BYTES` reviewed against the largest legitimate admin request.
- [ ] API hostname is proxied through Cloudflare; origin access/proxy trust is
  restricted so a direct request cannot bypass the edge or spoof client identity.
- [ ] The one Free rate-limit rule above is saved and active; record the final
  measured threshold, 10 s window and 10 s block. Free Managed Ruleset is active;
  zone-wide Bot Fight Mode is OFF.
- [ ] Venue/shared-IP mobile/web traffic, including OPTIONS, passes normally;
  a controlled edge flood on a non-mutating API path produces an edge 429.
- [ ] Bank callbacks and Crisp hooks avoid the common user bucket and browser
  challenges; real integration delivery/retries succeed. Do not send synthetic
  bursts to payment or support hooks.
- [ ] After a build, `dist/_headers` contains both the `/*` security block and
  the `public/_headers` AASA/assetlinks rules; the host applies them (a proxy or
  WAF must not strip them).
- [ ] A login burst that reaches the application limiter returns `429` with a
  `Retry-After` header and body hint. Verify this separately from an edge block,
  whose response/body/headers are controlled by Cloudflare.
- [ ] A request with a foreign `Origin` receives no
  `Access-Control-Allow-Origin`; the configured origin does.
- [ ] A header scan (securityheaders.com or `curl -sI`) shows HSTS, CSP,
  nosniff, frame denial, referrer and permissions policies on both the site and
  the API; the site CSP includes the production API/Supabase origins and no
  `localhost`/private host.
- [ ] A failed login logs `auth.login_failed` with a hashed email and client IP
  only; the password, token, raw email, query string and Authorization header
  are absent.
- [ ] No secret or provider credential appears in API error bodies or logs.

Quick checks (replace the hosts with the deployed ones):

```sh
# Application burst: expect app JSON 429 + Retry-After; use an authorized test identity
for i in $(seq 1 60); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api.attnd.io/api/auth/login \
    -H 'Content-Type: application/json' -d '{"email":"burst@example.invalid","password":"wrong"}'
done

# CORS: no ACAO for the foreign origin, ACAO for the real one
curl -sI -H 'Origin: https://evil.example' https://api.attnd.io/health
curl -sI -H 'Origin: https://attnd.io' https://api.attnd.io/health

# Headers: site and API
curl -sI https://attnd.io/en
curl -sI https://api.attnd.io/health

# Deep links: the merged _headers must keep JSON content type
curl -sI https://attnd.io/.well-known/apple-app-site-association
```

The Free launch starts with **one API replica**. In-process route limits reset
on restart; the coarse edge bucket does not preserve their per-account windows.
Before horizontal scaling, implement/prove a shared route-limit store or another
equivalent common limiter; the one Free edge rule alone does not enforce global
auth/RSVP policies. Both layers remain necessary.

## 404 behavior and caching

- **Broad SPA fallback:** unknown paths return the shell with HTTP 200 and the
  client router shows Expo Router's not-found screen. Public pages that were
  exported still return their prerendered HTML. This is the default recommendation
  for an app with many dynamic links.
- **Explicit dynamic rewrites:** only listed app/action prefixes fall back;
  unknown paths get the host's normal 404 (or a `404.html`). This gives correct
  status codes but requires maintaining the route list and makes new public
  entities 404 until the next build.
- Never serve the shell with a 404 status for a public SEO page.
- Cache HTML with a short TTL or `no-cache` so a new deployment's hashed bundles
  are picked up. `/_expo/static/*` files are content-hashed and can be cached
  immutably. If using Cloudflare `_headers`, set the shell and prerendered HTML
  to revalidate rather than long-cache.
- `robots.txt` disallows internal prefixes for every exported locale (for
  example `/en/owner`, `/es/verify`) plus `/_sitemap`, `/+not-found`,
  `/app-shell`, and localized operations-preview/operator paths; the shell also
  carries `noindex,follow`.

## Publish → CI/CD rebuild

The durable change queue and opt-in workflow are implemented locally. Live
execution is disabled. After hosting and credentials are configured, the flow is:

```text
Admin: Generate translation drafts
  -> Publish selected languages
  -> versioned Storage file + manifest updated
  -> database trigger records a durable change
  -> the scheduled or manually dispatched CI worker claims a batch
  -> CI runs npm run build:web:prod with the hosted client env
  -> CI deploys dist/ atomically
```

Rules:

- Fastify only validates/records the admin action and serves worker endpoints; it must
  **not** run Expo/Metro or a full SSG build.
- Worker authentication stays in backend/CI environment values; no client secret.
- The database claim and CI concurrency coalesce changes and retain durable history.
- Without live configuration, publishing still updates runtime UI and the GEO
  panel reports “not configured”; a developer runs `npm run build:web` locally.
- Publishing is eventually consistent: runtime UI may update first, while SEO
  remains on the noindex shell until the rebuild deploys.
- A clean/atomic deployment is required so disabling a language or removing an
  entity removes its old static pages and hreflang links.

Follow the discovery-engine configuration below before enabling the workflow.
An optional future dispatch hook may reduce the wait after publishing; it must
call this same pipeline rather than creating a second deployment path.

- Admin enable/disable/unpublish is implemented in the Languages tab
  (`PATCH /api/admin/languages/:code`, `POST
/api/admin/language-resources/:code/unpublish`). These update the manifest
  immediately (the active admin session refreshes it fresh; other clients pick
  it up within the 60s manifest cache), so the runtime switcher changes without
  an SSG rebuild. Prerendered pages/hreflang/sitemap still require the next
  `build:web:prod`/deploy.

Locally, keep it manual: `npm run env:local` (or `env:lan`), publish against the
local stack, then `npm run build:web`; no deploy hook is used. Enable hosted
execution only after the CI build and atomic deploy are verified.

### Prerequisites for the deferred deployment work

- Hosting project selected; production domain and TLS ready.
- `EXPO_PUBLIC_SITE_URL` is the real public origin.
- Hosted Supabase URL/anon key available to CI; no `.env.local` in CI.
- A static deploy target exists and deploys `dist/` atomically.
- The `locales` Storage bucket and backend service credentials work in the
  hosted project.
- CI concurrency configured so repeated publishes coalesce.
- Backend-only `DISCOVERY_WORKER_TOKEN` is stored outside the client bundle.
- Google Search Console access for domain verification and sitemap submission.

### Launch checklist

- [ ] `npm run env:hosted` resolved and `env:status` shows the hosted client plane.
- [ ] CI runs `npm run build:web:prod`; it fails on a localhost/missing site URL.
- [ ] Deploy uploads the complete `dist/` atomically; old locale directories are removed.
- [ ] A public prerendered URL returns its HTML with `index,follow`, self canonical, and valid hreflang.
- [ ] A private/action URL loads through the shell with `noindex,follow`.
- [ ] A runtime-only published language opens through the shell, remains noindex, and has build-locale-only alternates.
- [ ] A disabled/unpublished language disappears from the runtime switcher after a manifest refresh; direct URLs redirect/404.
- [ ] After a build, enabled published languages have pages, sitemap entries, canonical/hreflang, and `__seo_langs__`.
- [ ] After a disable/unpublish + build, old language pages and sitemap/hreflang entries are gone.
- [ ] `robots.txt` blocks locale-prefixed private routes, `/_sitemap`, `/+not-found`, and `/app-shell`.
- [ ] Admin indexability toggles are reflected in page robots and the next sitemap build.
- [ ] Google Search Console verifies the domain and accepts the sitemap index.
- [ ] Discovery worker reports pending/building/failed/deployed state to the admin; Fastify never runs the build.
- [ ] Rollback uses the host’s atomic previous deployment; no partial deploy is left serving stale HTML.
- [ ] `npm run test:all` is green (typecheck, lint, client jest, backend vitest).
- [ ] Auth/API security gates pass: the Free edge rule + Free Managed Ruleset are active, BFM is off, callbacks/mobile/shared-NAT work, app login burst returns `429` + retry hint, edge flood is separately blocked, foreign `Origin` is rejected, headers pass, and logs contain no credentials (see "API security").
- [ ] `npm run knowledge:check` is green after deliberate guide reviews and `npm run knowledge:build`; code, reviews and the generated bundle are in the same commit.
- [ ] App and API Sentry projects receive a deliberate test error with the correct environment/release and no PII (see "Observability, alerting and recovery").
- [ ] Uptime checks cover `https://<api>/health`, the public home page and one read-only authenticated path; a forced DB outage alerts.
- [ ] Every enabled worker has a heartbeat monitor; stopping the worker trips it.
- [ ] Managed or automated off-site daily DB backups and separate Storage copies are proven, the encryption key is backed up, PITR need/RPO is recorded, and a dated restore drill succeeds.
- [ ] Sentry, uptime and Supabase alert ownership/on-call routing is written in the runbook.

## Maintaining this setup (for future humans and AI agents)

When adding or changing routes:

- **Public, indexable route:** add it under `src/app/[locale]/**`; if dynamic,
  export `generateStaticParams` and make sure the page has an SSG preview branch
  with real metadata/links. No host fallback rule is needed for a normal deploy
  with a broad fallback; with explicit rules, do not add it to the fallback list.
  Static/category pages must be generated for every build locale, or their
  hreflang must be derived from the actual exported paths.
- **Private or action route:** keep it under `(app)` or the existing noindex
  action tree; do **not** add `generateStaticParams` just to make direct links
  work. It is covered by the shell. If the host uses explicit rewrites, update
  the list in this document and in the host config.
- **New dynamic public entity:** it is exported only for entities present at
  build time. A broad fallback lets the URL open client-side, but crawlers get
  no prerendered content until the next `build:web`; the shell is noindex. If
  immediate indexing is required, trigger a rebuild on publish (or move the
  public surface to a server renderer); do not add a private-style shell route.
- **Language state:** enabled is admin intent; `published_version = version` is
  the runtime UI gate; `dist/<locale>` is the SEO/build set. Do not use the
  enabled list for canonical/hreflang or runtime URL validation without the
  published/exported intersection.
- **Build changes:** `createAppShell()` in `scripts/generate-web-seo.mjs` is the
  only place that builds the fallback. If Expo changes the root HTML shape or the
  hydration flag, the build fails with a clear error instead of silently shipping
  a mismatched shell. Update the function and its tests together.
- **Keep the root entry minimal.** The shell is cloned from `dist/index.html`
  (the root `<Redirect>`). If the root ever gains visible content or SEO markup,
  change the shell source deliberately so fallback loads do not flash stale
  content.
- **Do not switch `web.output` to `"single"`** (kills public SSG) **or to
  `"server"`** (adds a runtime) without revisiting this document.
- **Build environment:** run `npm run env:local`/`env:hosted` deliberately; the
  developer-preview `build:web` uses `.env.local` over `.env`. A deployable
  artifact must use `build:web:prod` with production values, `EXPO_NO_DOTENV=1`
  and no stale local override. Both preflight the client plane and start from a
  clean `dist/`.
- Run at least `npm test -- generate-web-seo` after changing the generator.
  Before deploying, rebuild and spot-check a direct load/refresh of a private
  route, a public queue page, and a non-default locale.

## Local verification

After `npm run build:web`, a simple static server with SPA fallback is enough:

```sh
npx serve dist --single
```

Then open both a prerendered page (e.g. `/en/queues/<id>`) and a client-only
page (e.g. `/en/owner/queues/<id>`), refresh both, and switch locale. The
client-only page must render the app without a React hydration error, and the
prerendered page must still contain real content in the HTML source.

### Production-like rehearsal

`docs/PRODUCTION_REHEARSAL.md` reproduces the production URL shape locally
(HTTPS hosts, static site, API and Supabase through one edge). That backend runs
with `NODE_ENV=production`, so its overlay must pass the full production gate:

- `TRUST_PROXY=1` — the rehearsal edge is one proxy hop and appends
  `X-Forwarded-For`; without it every rate-limit bucket keys on the proxy.
- `BODY_LIMIT_BYTES` set deliberately (default 1 MiB).
- `SENTRY_DSN` non-empty — the backend refuses to start in production without
  error reporting. Use a dedicated staging/test Sentry project (or accept that
  deliberate errors in the rehearsal reach that project); an empty DSN cannot
  boot. The same applies to any local `NODE_ENV=production` run.
- After the build, request the site and confirm `dist/_headers` is applied: the
  CSP must allow the configured API/Supabase origins (http/ws for an HTTP
  preview, and no `upgrade-insecure-requests` on a plain-HTTP preview).

## Native app deployment: push notifications

Remote push is **native only**; the web build has no push (`src/lib/push.web.ts`
is a no-op). The backend sends through the Expo Push API
(`backend/src/lib/notify.ts`), gated by `PUSH_PROVIDER`:

- `PUSH_PROVIDER=expo` — real sends through `https://exp.host/--/api/v2/push/send`.
- `PUSH_PROVIDER=noop` (default) — records the attempt and sends nothing (dev/CI).

The client registers an Expo push token on sign-in/app restore and posts it to
`POST /api/device-tokens`; sign-out removes it. Android needs the `freed-slots`
notification channel before the token request (created by `ensureAlarmChannel`),
because Android 13 shows the permission prompt only after a channel exists.

### Credentials (Android)

Two **different** artifacts are required — do not confuse them:

1. **`google-services.json`** — app build configuration. Gitignored; supplied to
   EAS as a **file** env var named `GOOGLE_SERVICES_JSON`
   (`eas env:set --type file`). `app.config.js` accepts either a path or the
   contents. Do not put `${VAR}` in static `app.json`: it is not interpolated and
   prebuild fails trying to open a literal path.
2. **FCM V1 service-account key** — the server credential uploaded to Expo via
   `eas credentials` → Android → **Google Service Account**. Expo's push service
   will not relay to Android without it ("Unable to retrieve the FCM server
   key"). This is not the same file as `google-services.json`.

iOS push uses the APNs key/certificate in EAS credentials for the bundle id.

### Expo Go vs development builds

Remote push is **unavailable in Expo Go on Android from SDK 53** (SDK 57 here);
use a development build (`npm run start:client`) or a preview/production build.
Local notifications still work in Expo Go. Simulators/emulators cannot receive
remote push; use a physical device.

Android development and internal preview builds allow HTTP for local/LAN/Tailscale
API connections through `expo-build-properties` in `app.config.js`. Production
builds keep cleartext traffic disabled and require HTTPS endpoints. Changing this
native setting requires rebuilding the app; restarting Metro is insufficient.

### Verification

- Sign in once on a physical device and confirm a fresh `device_tokens` row.
- Trigger a push; the outbox row in `notifications` must reach `status='sent'`
  (failures keep `sent_error`, e.g. `DeviceNotRegistered`).
- Test with the app backgrounded: delivery is handled by the OS, not the app.
  Swiping the app away is fine; **Android Force stop** blocks notifications
  until the app is opened again. Disable battery optimization / allow autostart
  on aggressive OEM skins (Xiaomi, Huawei, Samsung, OnePlus).
- Tap routing: `freed_slot` → queue watch (requires `assignmentId`),
  `ticket_cancelled` → queue page, attendance types → event page.
  `booking_reminder` rows currently carry only `queueId` (no `type`), so their
  tap is a no-op — known gap.

### Email links and app handoff

Transactional emails build absolute links with `webUrl()` from `APP_WEB_URL`;
never hardcode a host. Dev uses the Tailscale web origin
(`http://pc.tail45dfdb.ts.net:8081`). Production must use the public HTTPS
origin (`https://attnd.io`) so iOS Universal Links / Android App Links open
the installed app and fall back to the web page. That requires the `.well-known`
files (Apple Team ID, Play SHA-256), `public/_headers` (or the host's equivalent
AASA `Content-Type` rule), and a native build with the domain associated. Run
`npm run verify:deep-links -- --url https://attnd.io` after deployment; it
fails on placeholders, redirects, a non-JSON Content-Type, or a package mismatch.
Do not use `attndio://` in email — mail clients do not reliably link custom
schemes. See `TASKS.md` → Deep links.

## Editorial event import: release and operations

The importer is a background task inside the long-lived Fastify process, started
by `backend/src/server.ts`. The static website alone cannot run it. Keep the backend
awake; there is no separate cron service or browser-rendering service to install.
The current Docker image uses Node 22. Allow outbound DNS and HTTPS to the configured
AI providers and public event sources. The reader obeys robots, pins public IPs and
rejects private addresses, non-HTTPS sources and cross-origin redirects.

### Database, scope and secrets

Apply these additive migrations before starting this backend version against a
hosted database, after reconciling the baseline/history as described in AGENTS.md:

- `20261105000500_gujarati_kannada_languages.sql`: language registry metadata.
- `20261106000100_editorial_events.sql`: publications, identities, sources,
  encrypted provider credentials, attempt logs, RLS and initial country targets.
- `20261106000200_editorial_merged_duplicates.sql`: retained duplicate aliases.
- `20261106000300_editorial_search_cycles.sql`: six-month windows, attempt pacing,
  source affinities, decision journal and article indexing flags.
- `20261106000400_editorial_country_languages.sql`: corrected defaults; explicit
  array guards preserve administrator overrides.
- `20261106000500_editorial_india_languages.sql`: expands India's previous default
  to en/hi/bn/te/mr/ta/ur/gu/kn without replacing customized selections.
- `20261106000600_editorial_discovery_publication.sql`: queues static-site updates
  for publication, removal and indexing changes, including existing publications.
- `20261106000700_editorial_population_bands.sql`: corrects only former generated
  targets to the 1 / 2–19 / 20 population boundaries; differing manual overrides remain.

These migrations have been exercised locally; a Git merge/push does not apply them
to hosted Supabase. Do not expose the new app code before the schema is present.
Only approved public article columns are readable through PostgREST. Credentials,
drafts, source snapshots and decision/attempt records remain backend-admin data.

Use a **direct or session-mode database connection** on port `5432`, never the
transaction pooler on port `6543`. The importer holds a
session-level advisory lock while external requests run; the backend also uses
prepared statements and LISTEN/NOTIFY. Transaction pooling does not preserve the
required session state, so realtime events stop firing. See
[Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres#transaction-mode-limitations).
Budget connections per backend replica: the application pool is configured with
`max: 10`, and an active import reserves a connection for its scope lock.

Set a stable `JOB_SCOPE` for the environment, shared by its backend replicas.
Production defaults to `default`; development defaults to `dev`. This scope owns
import settings, providers, source rankings, identities, attempts and cycle progress.
Changing it starts a separate import state and can generate overlapping public
articles. It is **not** a public-data or tenant boundary: use separate databases
for production, staging and tests.

Set and securely back up `ATTENDANCE_ENCRYPTION_KEY` before adding AI connections.
It also encrypts `editorial_providers.encrypted_key`. Its auth/JWT fallback is not a
rotation mechanism: changing the effective key strands saved provider credentials
as well as existing attendance secrets. Preserve the effective value before rotating
auth keys. Never put provider keys in `EXPO_PUBLIC_*`, exported HTML or this document.

### Enablement and one-step checks

The first admin read creates paused settings and the keyless Wikidata source for
that scope. Configuration is in **Platform dashboard → Event import**; there is no
separate editorial enablement environment variable.

1. Configure an enabled AI connection, or enable the existing system-model chain.
   Enabled custom connections take priority; their failure does not switch to the
   system chain. System fallback uses the existing translation-provider settings
   documented above. Provider quotas and model availability must be checked on the
   actual account; the attempt limit is not a token/spending limit.
2. Use **Generate one draft** to check one candidate without publishing. Bounded
   repair requests can retry that same candidate; failure does not start writing
   another article in this test. Check its dates, source, commentary and configured
   language versions. India has nine default content languages.
3. **Run one search** performs one publishing attempt even while automatic search
   is off. It does not enable the schedule. Manual actions count toward the daily
   attempt allowance, and one normal attempt can yield several articles.
4. Enable **automatic search and publication** when ready. The in-process timer
   checks every five minutes and spreads the effective allowance across the UTC
   day. Keep the country targets, minimum attempts and optional automatic pacing
   deliberate. Source shortages can prevent completion within the estimated time.

An attempt examines at most 24 candidates. Writing stops when the country's 1–20
target is filled; existing excess publications are retained. A new six-month event
window starts with new counters, and old articles and duplicate identities remain.
Published facts/text are snapshots: there are no automatic reschedule, cancellation
or venue refreshes and no organizer notifications.
Article search and writing/review durations are retained in the existing private
`usage.timings` JSON and shown in Event import. No timing migration is needed. A shared
search duration belongs to a successful batch; do not sum it across that batch's articles.
The unified public event feed uses `includeEditorial=true` only from capable clients,
so an older installed app will not receive editorial IDs as attendance RSVP links.

Manual runs are synchronous HTTP requests and can take longer than ordinary admin
reads. Set the reverse proxy timeout appropriately for the chosen provider chain;
closing a tab does not cancel an already running attempt. Inspect Recent runs and
the Decision journal before retrying. Scope locks prevent simultaneous import runs.
Graceful shutdown should allow in-flight work to finish. After a crash, committed
articles retain their identities, accepted journal entry and incremental run count;
an old running log is marked interrupted by a later attempt after 20 minutes.

### Static publication, monitoring and rollback

Editorial publication/moderation/indexing changes enqueue the existing discovery
publication mechanism. Enabling the import does not configure hosting or CI: follow
[Opt-in CI and hosting](#opt-in-ci-and-hosting) separately. Fastify never runs the
web build. With that integration off, rebuild/deploy manually. New/removal/indexing
changes reach deployed HTML, sitemap and IndexNow only after a verified deployment.
The manifest allowlist includes locale-prefixed `/news` and `/news/<id>`; editorial
reads are paginated so a response cap cannot silently drop articles after 1,000.
The publication worker also detects when an article's start day passes, using UTC
days like the public upcoming lists. It rebuilds those lists without editing the
article or fetching updated source facts.

UI language publishing is independent of content generation. Unpublished UI locales
may have stored article translations, but static locale pages still require the
normal enabled/published language intersection and a rebuild. Keep source/registry
data and all configured content versions when rolling back a web artifact.

Monitor recent attempt outcomes, accepted counts, provider failures, decision reasons,
country progress, source rankings and discovery publication failures. Before an app
rollback, pause automatic import and drain active work. Retain editorial tables,
identities, source evidence and encrypted credentials; do not truncate them to retry
an import. Restore the previous static deployment through the existing verified
rollback procedure. Do not restart an older worker that refreshes published facts
or uses the former publication-count budget with automatic import enabled.

## Discovery engine: launch configuration and operations

This section is the source of truth for all remaining live work. The implementation
has only been exercised locally. Do not infer hosting, production migrations, real
search inclusion, provider visits, or external citation improvements from unit tests.

### Database and service

Apply these migrations after the existing baseline/history is reconciled:

- `20261103000100_discoverability_lifecycle.sql`: reschedule/cancellation history
  and a frozen public venue when a date is cancelled.
- `20261103000200_discoverability_engine.sql`: transactional public-change queue,
  publications, notification retries, immutable audit cohorts and observations.
- `20261103000300_discovery_channel_checks.sql`: rollback state and simulated
  access checks.
- `20261103000400_admin_indexing_flags.sql`: protect organization/service
  indexing flags from direct owner writes, including custom values on insert.

They have been applied to the local Docker database only. Follow the baseline
migration repair procedure in AGENTS.md before any hosted migration operation.
The new internal tables are backend-only with RLS and revoked anonymous/client
grants. Public facts never contain RSVP identities, recovery links or credentials.

Only the platform-admin endpoint (`PATCH /api/admin/indexing`) changes indexing
flags. Owners can change listing/publication state; that also affects search
eligibility, but does not grant access to the indexing switch. Events inherit
their service/series flag. The database guard permits normal detail edits and
backend-authorized admin changes; apply it before exposing PostgREST in production.
Static pages and search-engine removals still depend on the verified rebuild/deploy
and external recrawl process described below.

Backend-only settings:

| Setting                         | Purpose                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `DISCOVERY_DEPLOY_ENABLED=true` | Enable worker endpoints and honest publication status after setup        |
| `DISCOVERY_SITE_URL`            | Exact HTTPS origin of the deployed site; must match the build origin     |
| `DISCOVERY_WORKER_TOKEN`        | Long random secret shared only with CI; rotate in both places            |
| `INDEXNOW_KEY`                  | Optional 8–128 character proof-file key; same value at build and backend |

The backend needs its normal hosted database/auth settings. Client and backend must
use the same Supabase plane. Keep service keys, worker token, hosting token and
AI-provider keys out of every `EXPO_PUBLIC_*` variable and static artifact.

### Opt-in CI and hosting

`.github/workflows/discoverability.yml` is disabled until the repository variable
`DISCOVERY_DEPLOY_ENABLED` equals `true`. First create the domain/TLS and Cloudflare
Pages project, prove the static-first shell rules above, and configure:

- Repository variables: `DISCOVERY_API_URL` (backend origin),
  `EXPO_PUBLIC_SITE_URL`, `EXPO_PUBLIC_API_URL`,
  `EXPO_PUBLIC_SUPABASE_URL`, `CLOUDFLARE_PAGES_PROJECT`.
- Repository secrets: `DISCOVERY_WORKER_TOKEN`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public client key, never service role),
  `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, optionally `INDEXNOW_KEY`.
- Backend settings from the table above, matching those CI values.

The checked-in worker targets Cloudflare Pages. Select a currently supported
Node release compatible with the installed Expo and testing dependencies before
enabling CI; the current workflow uses Node 20 for export only. A different host
needs a deliberate replacement of the deploy command, retaining the contract.
No build runs inside Fastify.

The workflow checks **hourly at minute 17 UTC**, also on main pushes, manual runs and
`repository_dispatch: discovery-publish`. It claims pending changes before
installing dependencies, so an idle timer run does not build. Public changes
coalesce; counters, private designs and unpublished locale drafts do not trigger
exports. A timed reconciliation handles event end/horizon boundaries. New commits
and manual triggers force a publication even without a data change.

Only one publication is building at once, enforced by the DB and workflow
concurrency. A claim leases for 30 minutes; a failed/expired claim releases its
specific change IDs. Changes arriving during a build remain pending. CI must
finish within that lease (current job timeout: 25 minutes). Never enable a second
independent deploy pipeline for the same origin.

The hourly timer adds up to roughly an hour before a change is picked up, plus
build/deploy time; it is best-effort, not a publication or urgent withdrawal SLA,
and GitHub scheduling can be late. Cancellation and delisting changes have priority in the queue but still
require a full build/deploy. Manually dispatch for urgent corrections. If a
business requires immediate removal, use an edge deny/purge or reconsider SSR.
At one scheduled job/hour there are 720 scheduled starts in 30 days (744 in 31),
instead of 2,160/2,232 with the former 20-minute timer. Idle jobs do not build or
deploy but still consume runner time. Private-repository jobs round up to whole
minutes, so count at least one minute per actual scheduled start, plus longer
build jobs, pushes, dispatches, tests and retries. GitHub Free's included usage
is shared with the account's other eligible workflows; hourly polling reduces
the baseline cost but does not guarantee a free month.
[GitHub billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
[job time rounding](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-job-execution-time).

Before enabling, set/review account spending controls and estimate actual build
duration/frequency. Keep claim-before-install and use manual/dispatch publication
for urgent changes; do not enable a second pipeline. Pages documents 500 monthly
Free builds and 20,000 files/site. This workflow builds in GitHub and uploads with
Wrangler; budget GitHub minutes and the applicable Pages upload/deployment limits
separately, not as if they were a single shared build quota. Count the complete
`dist/` file set before adding SEO locales or entities.

### Published artifact contract

After export the same sitemap-derived URL set produces:

- HTML with locale-appropriate visible facts and matching JSON-LD/FAQ.
- Sitemap index and locale sitemaps containing only eligible exported pages.
- `robots.txt`, a small experimental `llms.txt`, optional IndexNow proof file.
- Public entity `.md` counterparts derived from the same allowlisted facts as
  the canonical HTML. The `llms.txt` index links directly to selected Markdown
  documents; public pages link to the index with `rel="describedby"`.
  The index curates exported overview/policy pages and a
  small set of informative entity examples; the publication manifest and
  sitemap remain the complete catalog. Markdown snapshots do not contain live
  ticket/account data and do not confirm bookings. Serve `.md` as
  `text/markdown; charset=utf-8`, with revalidation and `X-Robots-Tag: noindex`
  (the HTML remains the search page), as in `public/_headers`. Count these files
  toward the host's deployment limit and serve them before any shell fallback.
- Published, indexable editorial articles use that same Markdown publisher and
  receive their own section in `llms.txt`. Their allowlisted snapshot contains
  the displayed narrative, author, dates, location and original-source links;
  it keeps the independent-article distinction and does not claim registration
  or ticket prices. The entity-audit `document` contract in the publication
  manifest stays unchanged. Organization descriptions are taken from their
  existing translations, including source-language fallback for empty fields,
  and stay consistent across the visible profile, metadata, JSON-LD and facts.
  Missing prose is an improvement warning, not an automatic indexing ban.
  Organizations with real location/contact facts can still have useful
  Markdown; name-only profiles get neither empty Markdown nor a curated
  `llms.txt` example. Their admin-controlled indexing flag is unchanged.
- `/.well-known/attndio-discovery.json`, with publication ID, locale set, public
  fact snapshots and SHA-256 hashes of the actual HTML.

The worker checks audit errors, 20,000 total files and 25 MiB per file before
deploying. The manifest itself also has a 25 MiB acceptance limit. Serve the
sidecar and proof file as static files, not shell rewrites. Disable HTML
minification/rewriting features which alter bytes after export; hash verification
will reject them. Use CDN caching that revalidates the sidecar and HTML on deploy.

A build/deploy command returning success is insufficient: the completion endpoint
fetches the sidecar from the configured site origin and verifies a bounded sample
of actual HTML hashes. Only then are the claimed changes acknowledged and URL
deltas queued for IndexNow. Full site crawling is not claimed by this sample.
The admin displays pending/building/failed/deployed separately from external
search indexing. A manual local build with a generated ID is not a publication.

Scheduled notification retries survive restarts. IndexNow verifies the public
key proof, submits only changed/removed public URLs in bounded batches and backs
off failures. HTTP 200/202 means accepted submission, never proven indexing or
AI citation. Test this with the selected domain before switching it on.

### Search, training and WAF

The versioned crawler registry is `backend/src/shared/discovery-crawlers.json`.
Recheck its linked first-party documentation before launch and periodically
afterwards; tokens and provider rules evolve. No hardcoded UA version or IP list
is used.

`DISCOVERY_TRAINING_POLICY` is a build setting: `inherit` (default, no new
training opt-out) or `deny`. Choose it deliberately before launch. Search/fetch
agents keep the same private-route restrictions as the wildcard group: a specific
allow rule must not silently open action paths. Robots rules guide cooperative
crawlers; authentication/RLS enforce privacy.

Some controls combine training with other usage. In particular Google-Extended
also controls specified Gemini/Vertex grounding uses; rejecting it is not a
pure training-only change. Applebot-Extended is likewise a product token rather
than a separate HTTP crawler. User-triggered fetches have provider-specific
robots behavior. Do not promise that a blanket deny preserves every AI surface.
This project's policy does not bypass consent, paywalls or access controls.

Configure WAF/CDN from each provider's current official IP or verification
instructions. A user-agent string is spoofable: never turn a UA-only match into
a firewall allowlist or label it a verified provider visit. The admin probe sends
an explicitly simulated UA from our backend; its result means only that sample
requests returned the expected bytes. Real crawler visits require trusted edge
logs plus official IP/rDNS validation. Edge log ingestion and a verified-visit
metric are not configured in this MVP.

Verify domain ownership in Google Search Console and Bing Webmaster Tools, submit
the sitemap index, inspect representative en/es entity URLs, confirm robots/WAF
access with the providers' tools and record actual coverage/crawl evidence.
There is no universal sitemap submission endpoint for every AI product.
`llms.txt` is experimental and conveys no ranking/citation guarantee.

### Failure, retry and rollback

Keep the previous atomic deployment on build/check failure. The queue remains
pending or returns to retry, and the admin shows failure. If deploy succeeded but
verification failed, inspect origin/cache/rules and retry completion while its
claim remains active; otherwise publish a fresh build. Do not acknowledge an
unverified artifact manually in SQL.

For rollback:

1. Disable/stop the workflow and wait for any in-flight publication to finish or
   fail; a rollback callback refuses a concurrent build.
2. Restore the previous complete Cloudflare deployment atomically, including
   its original sidecar and proof file. Confirm the site origin serves that ID.
3. A trusted backend/CI operator sends an authenticated
   `POST /api/internal/discoverability/rollback` with `{"id":"RESTORED_PUBLICATION_UUID"}`.
   The normal complete endpoint is idempotent and does not perform rollback.
4. The rollback endpoint re-fetches and verifies the restored artifact, records
   it as current, resets changed/removed URL notifications and queues reconciliation.
5. Correct the code/data that caused the failure before re-enabling the workflow;
   otherwise the next build can immediately reintroduce the bad version.

Keep sufficient publication manifests/CI logs for the pilot and rollback window.
Establish a retention job and storage budget before sustained production use:
there is no automatic retention deletion yet. Store answer observations only for
authorized owners/admins; do not paste private customer data into manual audits.

### Public GEO pilot

Choose representative organizations and events/locales, including a cancellation,
and complete one baseline plus a follow-up after a concrete content improvement.
Use the owner panel's frozen question cohort across the same selected products.
Record the actual product/version, date, answer, source links, and explicit fact
checks; record unavailable/error outcomes too. Repeating reuses the original
queries, even if page facts change. A new topic requires a new cohort.

The default topic is a description excerpt, not automatic keyword research.
Enter a natural, neutral subject without the brand for meaningful discovery
tests. Evaluate branded, discovery and direct-URL extraction separately; the
headline citation rate uses discovery queries only. Compare exact-entity and
site citations; missing checks stay unknown, and competitor share needs a declared
reference set. No local synthetic test demonstrates a real citation lift.
Use analytics to verify referral attribution independently of answer observations.

Before launch prove: origin/plane guards; migrations/RLS; private direct-link
noindex shell; static-file precedence; actual export/hash verification;
language disable/delist removal; concurrent changes; failed build/retry; IndexNow
proof/acceptance; rollback; simulated-vs-verified crawl labeling; and the live
baseline/follow-up. Native owner-screen device review remains required separately.

## Service inventory

See [SERVICE_INVENTORY.md](SERVICE_INVENTORY.md) for configured providers, monitoring coverage, credential locations and pending access for a future operations admin screen.
