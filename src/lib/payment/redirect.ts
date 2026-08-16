import { Platform } from 'react-native';
import * as Linking from 'expo-linking';

/**
 * Sends the user to the hosted payment page. Web: full navigation (the
 * browser leaves the SPA; the bank redirects to the backend callback, which
 * redirects back into the app). Native: external browser; the backend
 * callback deep-links back into the app.
 */
export function openPaymentUrl(url: string): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.location.assign(url);
    }
    return;
  }
  Linking.openURL(url).catch(() => {});
}
