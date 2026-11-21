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
  The owner account also holds a demo booking (`TKT-002`, position #2) so the
  localized ticket screenshot in My Places is reproducible.
- **Open Day** — attendance event with one dated occurrence and capacity.
  Queue/event/organization text is translated into the 41 published UI locales;
  the custom service name remains “Consultation”.

In Play Console → App access, instruct the reviewer to sign in with the owner
account and open the owner dashboard → Queues. Do not paste the password into a
public document or chat.

## Package and signing

- Package: `com.tanches.attndio` (permanent; comes from `app.json`).
- Production build: `npx eas-cli build -p android --profile production` (AAB).
  `autoIncrement` uses the local app config; commit the bumped
  `expo.android.versionCode` after a successful build. Release builds enable
  R8 minification and resource shrinking (`expo-build-properties`); smoke-test a
  release APK after changing native dependencies. The Play Console AGP 9
  suggestion is not actionable here because AGP is managed by Expo SDK 57.
- Sentry source-map upload is currently disabled in EAS production
  (`SENTRY_DISABLE_AUTO_UPLOAD=true`) because no `SENTRY_AUTH_TOKEN` is stored.
  Add the token, remove the disable variable and rebuild to symbolicate native
  crashes. JS errors still reach Sentry without it.
- Play App Signing SHA-256:
  `99:ED:4D:91:46:31:1C:54:93:7F:37:93:C3:C5:EE:EE:36:98:81:1B:5A:02:50:9F:2F:C4:83:7A:DE:E8:4F:D8`
  (published in `public/.well-known/assetlinks.json` and verified live).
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

- **Name (30):** `attnd.io: Queue & Booking` for en-US; the descriptor is
  translated in every locale and falls back to “Queues”/“Bookings”/`attnd.io`
  when the 30-character limit would be exceeded.
- **Short description (80):** `Queues, bookings and event check-in.`
- **Full description:** customer and team benefits, QR check-in, staff roles,
  analytics, public page, supported segments, free account.
- **Store graphics:** `attndio-icon` (512×512), a localized 1,024×500 feature
  graphic per locale, and four 1080×1920 dark-theme phone screenshots per locale:
  owner queues, event page, public booking page and a ticket in My Places. The
  screenshots are captured natively from the Android emulator with each locale's
  per-app language; the ticket screen proves queue position/status.
- **AI asset declaration:** Don't label assets.

The default listing is en-US. The listing is also localized into the app's
published UI languages: am, ar, bn-BD, cs-CZ, da-DK, de-DE, el-GR, es-ES,
es-419, fa-IR, fi-FI, fil, fr-FR, gu, iw-IL, hi-IN, hu-HU, hy-AM, id, it-IT,
ja-JP, kn-IN, ko-KR, mr-IN, ms, nl-NL, no-NO, pl-PL, pt-BR, pt-PT, ro, ru-RU,
sv-SE, sw, ta-IN, te-IN, th, tr-TR, uk, ur, vi and zh-CN.

To change the store copy and graphics later:

```sh
npm run play:store-copy       # refresh translated text + localized app names
npm run play:store-graphics   # render localized feature graphics
npm run play:store-upload     # text + 4 screenshots + feature graphic, then commit
npm run play:store-verify     # titles, lengths and image counts for every locale
npm run play:store-notes      # localize internal-testing release notes
npm run play:store-bundle -- <.aab> "<release name>"  # upload AAB draft
```

Release notes are localized for all 43 listing languages, not only en-US.
The current internal draft is `1.0.0 (4)` with R8 minification and resource
shrinking enabled; the release APK was smoke-tested on the emulator before the
AAB upload.

`play:store-upload` uses the Google Play Developer API and needs
`.tmp/play-service-account.json` (service account
`play-store-uploader@arrivio-2beb4.iam.gserviceaccount.com`, Android Publisher
API enabled, invited in Play Console → Users and permissions with app access).
It replaces each locale's image set atomically (`deleteall` then upload), so it
also repairs partial mobile UI uploads. The default en-US listing is the same
four screenshots in English.

`pt-PT` reuses the `pt` translation and `es-419` reuses `es`; refine those two
later if regional conversion matters. Hausa is not offered as a Play
store-listing locale, so the app's `ha` UI falls back to the default English
store text.

Store-listing languages are separate from SEO export languages. Publishing a UI
language updates the runtime manifest; it does not rebuild the static site until
the next `build:web`.

### Play Console optimization messages

- **“Your app text is not automatically translated”** is Play's Gemini
  app-strings translation, which only applies to Android `strings.xml`. attnd.io
  ships its own runtime translations, so this stays off; store-listing text is
  localized separately.
- **“Play isn't generating optimized APKs”** is expected for a draft release
  with no testers installed. Play generates device splits when a release is
  actually served to testers/users; it is not a code defect.

## Release sequence

1. Internal testing: **live** as `1.0.0 (4)` (R8, 28.4 MB new install) at
   `https://play.google.com/apps/internaltest/4700172436097601672`. Current
   tester list: `vartan.bg@gmail.com` and `tester.vasya.pupkin@gmail.com`
   (both need to accept the invite). Temporary app name
   `com.tanches.attndio (unreviewed)` is expected until Play reviews the app.
2. Closed testing: create a closed track and tester list; this personal
   developer account needs **12 testers opted in for 14 days** before applying
   for production access.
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
