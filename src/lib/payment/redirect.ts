import { Platform } from 'react-native';
import * as Linking from 'expo-linking';

/**
 * URL the bank redirects the user back to after the hosted payment page.
 * Web: current origin + route. Native: app deep link (expo-linking scheme).
 */
export function getPaymentBackUrl(): string {
  if (Platform.OS === 'web') {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/payment/callback`;
  }
  return Linking.createURL('payment/callback');
}

/**
 * Sends the user to the hosted payment page. Web: full navigation (the
 * browser leaves the SPA and comes back via BackURL). Native: external URL.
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
