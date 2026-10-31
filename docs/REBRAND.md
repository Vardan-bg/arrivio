# attnd.io launch configuration

The product name and public origin are `attnd.io` / `https://attnd.io`.
Android package and iOS bundle identifier are `com.tanches.attndio`.
The native scheme is `attndio`; old `arrivio` links and QR codes are not supported.
The existing graphic monogram is retained; the visible wordmark is `attnd.io`.

## Firebase / Google Cloud

1. In the existing Firebase project, Project settings → Your apps → Add app →
   Android, register **com.tanches.attndio**, nickname **attnd.io**. Firebase
   Android package names cannot be edited on an existing app. Keep the old app
   while installed old builds still need push.
2. Download the new `google-services.json`. Replace the gitignored root file
   and the EAS **file** environment variable `GOOGLE_SERVICES_JSON` in each
   environment used by builds (development, preview, production). Do not hand-edit
   the old file's package name: Firebase must issue the matching app ID/config.
3. In Google Cloud → APIs & Services → Credentials, add `com.tanches.attndio`
   plus the actual signing certificate **SHA-1** to the Android restriction of
   `GOOGLE_MAPS_API_KEY`. Include the signing identities used by dev, EAS and
   Play App Signing as applicable. Add the new iOS bundle ID to any iOS Maps key.
4. In `eas credentials` for the new Android application identifier, select/upload
   the FCM V1 service account for this Firebase project. A valid existing service
   account from that same project can be reused; recreating the Cloud/Firebase
   project or rotating its service-account private key is unnecessary for a rename.
5. If Google OAuth clients are configured externally, add the new native package
   - SHA-1 / iOS bundle ID and update the consent-screen name and web domains.
     This repository currently uses its own email/password authentication.

Official references:

- https://firebase.google.com/docs/android/setup
- https://developers.google.com/maps/api-security-best-practices
- https://docs.expo.dev/push-notifications/fcm-credentials/

## Expo / app stores

The local slug is `attndio`, linked to `@tanches/attndio` with EAS project UUID
`df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c`. An existing EAS project's slug cannot be
changed. The new project was created with `eas init`; because this repository
uses dynamic config, its UUID was added to `extra.eas.projectId` in app.json
manually. app.config.js inherits that field from app.json.

Keep the previous remote project for its build history. Configure project-scoped
environment variables and FCM credentials on the new project before building.
Account-scoped variables may already be available; verify rather than overwriting
them blindly.

Reference: https://github.com/expo/fyi/blob/main/eas-project-id.md

Create a new native build and install it. Metro reload / OTA cannot change the
installed app's package, display name or native intent filters. The new Android
package installs alongside the old app and needs its own push-token registration.
If the old package has already shipped to Play, the new package is a separate
store app, not an update. For iOS configure signing, App ID and APNs credentials
for `com.tanches.attndio` before the first device build.

## Domain / hosting / email

- Connect `attnd.io` to the chosen static host with HTTPS, then rebuild/deploy.
  Set `EXPO_PUBLIC_SITE_URL=https://attnd.io` in all web build environments.
- Set production backend `APP_WEB_URL=https://attnd.io`,
  `APP_DEEP_LINK_SCHEME=attndio`, `DISCOVERY_SITE_URL=https://attnd.io` if used,
  and include `https://attnd.io` in `CORS_ORIGIN`. Preserve working localhost /
  Tailscale addresses in development; the backend API origin is a separate setting.
- Serve `/.well-known/assetlinks.json` from `attnd.io` with the real Android
  signing **SHA-256** fingerprints. The new EAS APK certificate is configured;
  add the Play app-signing certificate before Play distribution.
  Set the real Apple Team ID in `apple-app-site-association` and serve it with
  the required JSON content type. Both files use the new app identifier.
- Verify `attnd.io` in Resend, add its DNS records, then use
  `EMAIL_FROM=attnd.io <noreply@attnd.io>`. Until verification, retain the working
  `onboarding@resend.dev` address with display name `attnd.io`.
- Verify the domain in Google Search Console and submit
  `https://attnd.io/sitemap.xml`. Rebuild static HTML so canonical/hreflang,
  JSON-LD, robots and sitemaps use the new origin.

Published translations and cached UI resources normalize the old brand on read,
in both runtime and static export. No locale drafts are overwritten or published.
Existing monitor accounts keep their old email identities and continue to sign
in; newly created monitors use `@attnd.io`. New persistent storage uses `attndio`
keys; the shared storage adapter migrates old values when first read, and removes
both token namespaces on sign-out. Internal Postgres trigger channels/settings,
local Supabase project/container IDs and seed fixture identities stay stable to
avoid database protocol mismatches and duplicated/deleted demo data.

The remaining stable names above are protocol/data identifiers, not product copy.
Do not globally replace them: SQL notification channels/settings must match the
installed database functions, seed identities must keep their cleanup boundaries,
and the storage migration must preserve existing sessions. Historical migrations and
tests of legacy resource normalization intentionally retain the former spelling.
The Firebase project ID, actual workspace folder and historical worktree paths
also retain their real names. None is a reason to create another Firebase project.

Release surfaces use the current name, including kiosk profiles and environment
overrides (`ATTNDIO_CHROME`), calendar UID domain, drag payload type, static shell
flag and `/.well-known/attndio-discovery.json` (writer and backend verifier together).
Existing kiosk users should select their printer and sign in in the new profile.
Deploy the web export and matching backend together when enabling discovery.
The Apple Team ID is not present in the checked-in configuration or this setup;
iOS Universal Links remain pending until the real team value is supplied.
`public/_headers` and `npm run verify:deep-links` are ready for local and live
verification once that value and the Play app-signing fingerprint are available.

## Local restart command

Run `powershell -NoProfile -File scripts/restart-attndio.ps1` from the project.
The old local restart entry point delegates to this maintained script. It starts
Supabase and waits up to 180 seconds for database readiness and successful CLI
status before stopping any app server. An already-starting database is retried;
failure leaves the existing servers running. Diagnostics are in
`.tmp/supabase-start.log` and `.tmp/docker-start.log`. The local Supabase project
ID is read from `supabase/config.toml`; renaming that ID would select different
Docker containers/volumes and is not part of a branding change.

The launcher shows four startup stages, per-service colored HTTP readiness and
the last log lines when startup fails. Backend readiness uses `/health`; frontend
readiness uses Metro's `/status` response, without triggering a cold page render.
The frontend status is labeled Metro: it proves the development server is ready,
while the browser still builds/loads the requested page. In a normal console it
then follows both logs live, prefixing each line with its service (`[backend]`,
`[frontend]`, `[frontend:err]`): `1`/`2`/`3` switch between backend, frontend and
both, `R`/`B`/`F` restart both or one service, and `Q` (or Escape) returns to the
command panel. ANSI color codes and `\r` progress redraws are collapsed so Metro's
bundling output stays readable; a log recreated by a restart resets the read offset.
The panel offers
`R` restarts both services, `B` only the backend, `F` only the frontend, `1`/`2`
show their latest logs, `S` refreshes status, `O` opens the website and `L` returns
to the live view. Enter the letter/number and press Enter. `Q` returns to the
regular shell while the servers keep running. Hidden workers receive empty
redirected stdin so Expo/tsx cannot consume input intended for the live view, the
panel or the shell.

Use `-Target backend` or `-Target frontend` to restart only that service on the
first launch. Use `-NoInteractive` for a one-shot restart that returns immediately
after readiness checks (exit code 1 on failure); redirected input/output also
disables the menu automatically. `-Mode backend` and `-Mode frontend` are internal
foreground worker modes, rather than service selection options. Logs remain in
`.tmp/backend-restart.log`, `.tmp/frontend-restart.log` and matching `.err.log`
files. Regression checks: `powershell -NoProfile -File
scripts/tests/restart-console.test.ps1` and `scripts/tests/local-supabase.test.ps1`.

Remaining former-name references are limited to these explicit purposes:

- Existing database trigger channels, session settings and advisory-lock names;
  changing these requires a coordinated database/worker migration.
- Legacy monitor identities, storage migration and published-resource cleanup,
  plus tests that prove those compatibility paths.
- Deterministic seed namespaces, historical migrations and real workspace paths.
- The retained Firebase resource ID. Local backups, dependencies, caches and Git
  history can also contain old text; they are not current release artifacts.

Ordinary test email domains and temporary test directory prefixes use `attndio`.
AI job wakeups now use `attndio_ai_job` on both producer and consumer; restart all
backend workers together after updating (the worker also polls as a fallback).
