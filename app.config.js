const fs = require('fs');
const path = require('path');
const os = require('os');

const base = require('./app.json');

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

// Google Maps SDK key (react-native-maps). Free for native map display;
// restricted by app package + SHA-1 (and iOS bundle id) in Google Cloud. Passed
// to Android (required) and to iOS (only used if the Google provider is
// selected — iOS defaults to Apple Maps). Build time: GOOGLE_MAPS_API_KEY.
const googleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY;

// Local development and internal preview builds may use HTTP LAN/Tailscale APIs.
// Store builds retain Android's HTTPS-only default.
const buildProfile = process.env.EAS_BUILD_PROFILE;
const allowCleartextTraffic =
  buildProfile === 'development' ||
  buildProfile === 'preview' ||
  (!buildProfile && process.env.NODE_ENV !== 'production');

module.exports = {
  ...base.expo,
  plugins: [
    ...base.expo.plugins,
    ['expo-build-properties', { android: { usesCleartextTraffic: allowCleartextTraffic } }],
  ],
  android: {
    ...base.expo.android,
    googleServicesFile: resolveGoogleServicesFile(),
    ...(googleMapsApiKey
      ? {
          config: {
            ...(base.expo.android?.config ?? {}),
            googleMaps: { apiKey: googleMapsApiKey },
          },
        }
      : {}),
  },
  ios: {
    ...base.expo.ios,
    ...(googleMapsApiKey
      ? {
          config: {
            ...(base.expo.ios?.config ?? {}),
            googleMapsApiKey,
          },
        }
      : {}),
  },
};
