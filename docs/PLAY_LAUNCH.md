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
  `autoIncrement` uses the local app config; commit the bumped
  `expo.android.versionCode` after a successful build.
- Sentry source-map upload is currently disabled in EAS production
  (`SENTRY_DISABLE_AUTO_UPLOAD=true`) because no `SENTRY_AUTH_TOKEN` is stored.
  Add the token, remove the disable variable and rebuild to symbolicate native
  crashes. JS errors still reach Sentry without it.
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
- Target audience: 18+ (not designed for children)
- Privacy policy: `https://attnd.io/en/legal/privacy`
- Account deletion: `https://attnd.io/en/legal/account-deletion`

### Current App content declarations (2026-11-21)

These are the answers saved for app ID `4975079706117554955` under developer
account `8231594919762305500`. Play Console remains the source of truth; this
table exists so a later product change can be checked against what was declared.

| Section | Saved answer |
| --- | --- |
| Privacy policy | `https://attnd.io/en/legal/privacy` |
| App access | Restricted; owner demo account + sign-in instructions |
| Ads | No ads |
| Content rating | IARC questionnaire completed; ESRB Everyone, PEGI 3, USK All ages, ClassInd All ages, Generic 3+ |
| Target audience | 18 and over; not designed for children |
| Data safety | Collected: name, email, user IDs, phone (optional), approximate and precise location (optional), support messages (optional), photos (optional), files/docs (optional), app interactions, other UGC (optional), crash logs, diagnostics, device IDs. No data shared, encrypted in transit, account deletion URL |
| Government apps | No |
| Financial features | My app doesn't provide any financial features |
| Health | My app does not have any health features |
| Trader status | Trader applies to this app; Terms URL `https://attnd.io/en/legal/terms` |
| Category | Business |
| Store listing contact | `support@attnd.io`, `https://attnd.io` |
| AI asset declaration | Don't label assets (brand icon, generated brand graphic and real screenshots; not AI-generated content) |

Revisit these declarations in the same change whenever product behavior changes:

- adding payments, ads, subscriptions, health/medical features, child-directed
  content, government affiliation or user-generated public content;
- adding a permission, SDK, data type or retention/deletion behavior;
- changing the privacy policy, account deletion or sign-in flow;
- changing the app name, icon, category, target audience or store graphics;
- adding or removing a published UI language (also update the store copy set).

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
| Phone number | Optional | Account and booking contact |
| Approximate location | Yes (edge/IP suggestion) | Regional discovery and pricing |
| Precise location | Optional; only when the user taps “Use my current location” | Region selection |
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

## Store listing copy and languages

The source copy lives in `scripts/play-store-listing-translations.mjs`:

- **Name (30):** `attnd.io: Queue & Booking` (unchanged in every language)
- **Short description (80):** `Queues, bookings and event check-in.`
- **Full description:** customer and team benefits, QR check-in, staff roles,
  analytics, public page, supported segments, free account.
- **Store graphics:** `attndio-icon` (512×512), brand feature graphic
  (1,024×500), and six 1080×1920 phone screenshots (event page, owner dashboard,
  booking date picker, My places, public queue page, preparation & launch).
- **AI asset declaration:** Don't label assets.

The default listing is en-US. The listing is also localized into the app's
published UI languages: am, ar, bn-BD, cs-CZ, da-DK, de-DE, el-GR, es-ES,
es-419, fa-IR, fi-FI, fil, fr-FR, gu, iw-IL, hi-IN, hu-HU, hy-AM, id, it-IT,
ja-JP, kn-IN, ko-KR, mr-IN, ms, nl-NL, no-NO, pl-PL, pt-BR, pt-PT, ro, ru-RU,
sv-SE, sw, ta-IN, te-IN, th, tr-TR, uk, ur, vi and zh-CN.

To change the store copy later:

```sh
npm run play:store-copy
```

Then Play Console → Store listing → language menu → **Import translations with
AI** → upload `.tmp/play-store/store-listing-translations.csv` → review the
detected languages → overwrite existing languages when prompted. App names stay
untranslated on purpose. `pt-PT` reuses the `pt` translation and `es-419` reuses
`es`; refine those two later if regional conversion matters. Hausa is not offered
as a Play store-listing locale, so the app's `ha` UI falls back to the default
English store text.

Store-listing languages are separate from SEO export languages. Publishing a UI
language updates the runtime manifest; it does not rebuild the static site until
the next `build:web`.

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
