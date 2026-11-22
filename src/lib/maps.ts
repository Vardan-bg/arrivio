import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Whether this build can render the native map picker.
 *
 * iOS uses Apple Maps (MapKit) and needs no key or billing. Android uses the
 * Google Maps SDK, which only renders with a build-time key
 * (`GOOGLE_MAPS_API_KEY`) **and** Cloud Billing (Blaze). Attndio keeps billing on
 * a separate `attndio-maps` project so Firebase stays on Spark. `app.config.js`
 * sets `extra.mapsEnabled` from `GOOGLE_MAPS_BILLING_ENABLED`; without a billed
 * key an Android build would show a black rectangle, so hide the map there and
 * keep the country/city picker — which never depends on the key.
 */
export function mapsEnabled(): boolean {
  if (Platform.OS === 'web' || Platform.OS === 'ios') return true;
  const extra = Constants.expoConfig?.extra as { mapsEnabled?: boolean } | undefined;
  return extra?.mapsEnabled === true;
}
