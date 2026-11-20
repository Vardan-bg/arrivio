# Google Play launch checklist

This is the operational companion to the Android app launch. It does not
replace the Play Console; it records the repo-side facts and the decisions that
must be entered there.

## Demo account for app review

Created through the production signup API and stored outside git:

- Owner: `tester.vasya.pupkin+attndio-play-owner-playreview@gmail.com`
- Guest: `tester.vasya.pupkin+attndio-play-guest-playreview@gmail.com`
- Password and sample-data URLs: `.tmp/play-demo-account.json` (gitignored)

The owner account controls **Demo Clinic** with:

- **Consultations** — booking queue, 30-minute slots, one staffed service.
- **Open Day** — attendance event with one dated occurrence and capacity.

In Play Console → App access, instruct the reviewer to sign in with the owner
account and open the owner dashboard → Queues. Do not paste the password into a
public document or chat.

## Package and signing

- Package: `com.tanches.attndio` (permanent; comes from `app.json`).
- Production build: `npx eas-cli build -p android --profile production` (AAB).
- After the first upload, copy the **Play App Signing key certificate SHA-256**
  from Play Console → App integrity and replace the fingerprint in
  `public/.well-known/assetlinks.json`.
- Verify the deployed statement:
  `PLAY_APP_SIGNING_SHA256=... npm run verify:play-assetlinks`
- Verify App Links on a device:
  `adb shell pm get-app-links com.tanches.attndio`
  `adb shell am start -a android.intent.action.VIEW -d "https://attnd.io/en/queues/<id>"`

## Play Console creation

- App name: `attnd.io`
- Default language: English
- App or game: App
- Free or paid: Free
- Ads: No
- In-app purchases: No (Android paid checkout is disabled; Play Billing is not
  implemented)
- Category: Business
- Tags: Business, Productivity, Events
- Target audience: 16+ (not designed for children)
- Privacy policy: `https://attnd.io/en/legal/privacy`
- Account deletion: `https://attnd.io/en/legal/account-deletion`

### Billing choice

The **Billing choice** page is about alternative billing programs, not a switch
for disabling checkout. A free-only Android app does not need to enroll. Paid
digital subscriptions on Android would require Google Play Billing or an
approved alternative billing program. Do not link Android users to the web
checkout for digital subscriptions.

## Data safety answers

Review against the privacy policy before submitting:

| Data type | Collected | Purpose |
| --- | --- | --- |
| Email address, name, user IDs | Yes | Account, app functionality |
| Approximate location | Yes (edge/IP suggestion) | Regional discovery and pricing |
| Precise location | Only when the user taps “Use my current location” | Region selection |
| Photos | Organizer-uploaded covers/logos | App functionality |
| Files and docs | Organizer CSV guest-list import | App functionality |
| App interactions / other UGC | Bookings, queue joins, RSVPs, event pages | App functionality |
| Support messages | Optional Crisp chat | Support |
| Crash logs / diagnostics | Sentry | Security and diagnostics |
| Device or other IDs | Push token | Notifications |

- Data sold: No. Ads: No. Encrypted in transit: Yes.
- Deletion: in-app (Settings → Account security → Delete account) and the
  Account Deletion Policy URL above.
- Sharing: service providers for hosting, email, push, diagnostics, support and
  AI translation; no advertising.

**Privacy copy gap to review with legal:** the public privacy policy mentions
diagnostics and images but not Sentry by name, camera/QR processing, or CSV
guest-list import. Add those lines before submission if the policy is expected
to enumerate every processor.

## Store listing copy

- **Name (30):** `attnd.io: Queue & Booking`
- **Short description (80):**
  `Run live queues, bookings and event check-in from your phone. Free to start.`
- **Full description:** see the launch plan; keep queue management, virtual
  queue, waitlist, appointment booking, event registration, QR check-in and the
  free plan in the first half.
- **Screenshots:** queue dashboard, customer queue page, booking slots, event
  check-in, free plan. Localize captions later.
- **Feature graphic:** logo + “Queues, bookings & event check-in” + phone mockup
  + “Free to start”.
- **Localize first:** EN, ES, PT-BR, HI, AR, ID, RU, TR, VI; then FR, DE, IT, JA,
  KO, ZH-CN.

## Release sequence

1. Internal testing: AAB, pre-launch report, crash/ANR fixes.
2. Closed testing: if the developer account is personal, verify the current
   Google requirement (historically 12 testers for 14 days); organization
   accounts may be exempt.
3. Production staged rollout: 20% → 50% → 100%.
4. Watch Android vitals (crash-free, ANR), ratings and store-listing conversion.

## After publish

- Keep `EXPO_PUBLIC_ANDROID_STORE_URL` pointed at the real listing.
- `Organization.sameAs` and `SoftwareApplication.installUrl` already include the
  Play URL; rebuild the web export after the listing is live.
- Add the Play URL to `llms.txt` and the `/download` page.
- Add a Wikidata entity with official website, Google Play ID, LinkedIn,
  Telegram and (later) App Store ID.
- Submit to G2, Capterra, GetApp, Software Advice, Product Hunt, AlternativeTo,
  SaaSHub, Crunchbase, Trustpilot and AppBrain. Do not use APK mirror sites.

## Advertising

Start after 20+ reviews, a stable crash-free rate and a listing conversion above
roughly 25–30%. Use Google App Campaigns for installs/activation, then
Meta/TikTok for salon, clinic and restaurant owners. Prioritize English-friendly
high-population markets first (India, Indonesia, Philippines, Nigeria, Pakistan,
Bangladesh), then Brazil, Mexico/Spain, MENA, Turkey and Vietnam.
