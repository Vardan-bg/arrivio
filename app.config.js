const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Dynamic app config so EAS environment variables can be resolved at build
 * time. Static app.json does NOT interpolate ${VARS} — using one there made the
 * Android build try to open a literal "$...{GOOGLE_SERVICES_JSON}" path.
 *
 * `GOOGLE_SERVICES_JSON` is an EAS *file* environment variable. Depending on the
 * EAS CLI version it is exposed either as a path on disk or as the file
 * contents, so both shapes are accepted here.
 */

const LOCAL_FALLBACK = './google-services.json';

function resolveGoogleServicesFile() {
  const raw = process.env.GOOGLE_SERVICES_JSON;
  if (!raw) return LOCAL_FALLBACK;

  const trimmed = raw.trim();
  // Already a path to an existing file — use it as-is.
  if (!trimmed.startsWith('{') && fs.existsSync(trimmed)) return trimmed;

  // Contents were injected: write them to a temp file and point the plugin there.
  const target = path.join(os.tmpdir(), 'google-services.json');
  fs.writeFileSync(target, trimmed);
  return target;
}

/**
 * iOS equivalent. Firebase client configs are not committed (`.gitignore` keeps
 * both platform files out); EAS supplies a secret file whose path lands in this
 * variable, or the raw plist contents when provided inline.
 */
function resolveGoogleServiceInfoFile() {
  const raw = process.env.GOOGLE_SERVICE_INFO_PLIST;
  if (!raw) return './GoogleService-Info.plist';

  const trimmed = raw.trim();
  if (!trimmed.startsWith('<') && fs.existsSync(trimmed)) return trimmed;

  const target = path.join(os.tmpdir(), 'GoogleService-Info.plist');
  fs.writeFileSync(target, raw);
  return target;
}

// Google Maps SDK key (react-native-maps). The Android Maps SDK requires a
// Cloud Billing account (Blaze). Attndio uses a separate billed maps project
// (`attndio-maps`) so the Firebase project can stay on Spark;
// GOOGLE_MAPS_BILLING_ENABLED must be true for builds that include the map.
// Restricted by app package + SHA-1 (and iOS bundle id) in Google Cloud.
// Passed to Android (required) and to iOS (only used if the Google provider is
// selected — iOS defaults to Apple Maps and needs no billing). Build time:
// GOOGLE_MAPS_API_KEY.
const googleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY;
const googleMapsBillingEnabled = process.env.GOOGLE_MAPS_BILLING_ENABLED === 'true';

// Local development and internal preview builds may use HTTP LAN/Tailscale APIs.
// Store builds retain Android's HTTPS-only default.
const buildProfile = process.env.EAS_BUILD_PROFILE;
const allowCleartextTraffic =
  buildProfile === 'development' ||
  buildProfile === 'preview' ||
  (!buildProfile && process.env.NODE_ENV !== 'production');

// Firebase Analytics runs on Android and iOS now that both app configs exist.
const firebasePlugins = ['@react-native-firebase/app'];

// Sentry native config (source maps / native crashes). Organization and project
// are build-time values supplied by EAS/the shell; the auth token is only read
// by the Sentry CLI and must never be committed or bundled.
const sentryPlugin = [
  '@sentry/react-native/expo',
  {
    ...(process.env.SENTRY_URL ? { url: process.env.SENTRY_URL } : {}),
    ...(process.env.SENTRY_ORG ? { organization: process.env.SENTRY_ORG } : {}),
    ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
  },
];

module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    // Read by `src/lib/maps.ts`: without a key and billing the Android map
    // would render black. Default off keeps the project on the free plan.
    mapsEnabled: Boolean(googleMapsApiKey) && googleMapsBillingEnabled,
  },
  plugins: [
    ...(config.plugins ?? []),
    './plugins/with-optional-screen-portrait',
    sentryPlugin,
    ...firebasePlugins,
    [
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: allowCleartextTraffic,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
        // React Native Firebase requires dynamic frameworks on iOS.
        ios: {
          useFrameworks: 'dynamic',
        },
      },
    ],
  ],
  android: {
    ...config.android,
    googleServicesFile: resolveGoogleServicesFile(),
    ...(googleMapsApiKey
      ? {
          config: {
            ...(config.android?.config ?? {}),
            googleMaps: { apiKey: googleMapsApiKey },
          },
        }
      : {}),
  },
  ios: {
    ...config.ios,
    googleServicesFile: resolveGoogleServiceInfoFile(),
    ...(googleMapsApiKey
      ? {
          config: {
            ...(config.ios?.config ?? {}),
            googleMapsApiKey,
          },
        }
      : {}),
  },
});
