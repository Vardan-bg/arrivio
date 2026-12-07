import { DarkTheme, DefaultTheme, Slot, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import type { PropsWithChildren } from 'react';
import { ScrollView, Platform } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AuthProvider, useAuth } from '@/contexts/auth';
import { SupportProvider } from '@/contexts/support';
import { SupportBubble } from '@/components/support-bubble';
import { LocaleProvider } from '@/contexts/locale';
import { LoadingBar } from '@/components/loading-bar';
import { LocationProvider } from '@/contexts/location';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CookieConsentProvider, useCookieConsent } from '@/contexts/cookie-consent';
import { CookieConfirmation } from '@/components/cookie-confirmation';
import { useGoogleAnalytics } from '@/hooks/use-google-analytics';
import { AppAnalyticsProvider } from '@/contexts/app-analytics';
import { AppAnalyticsConsent } from '@/components/app-analytics-consent';
import { RegionConfirmation } from '@/components/region-confirmation';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import { useTheme } from '@/hooks/use-theme';
import { configureForegroundNotifications, useNotificationRouting } from '@/lib/push';
import { initClientSentry, wrapRootLayout } from '@/lib/sentry';
import '@/global.css';
import '@/i18n';

// Runs at module scope, before the root component mounts. No DSN = no-op.
initClientSentry();

// Native splash is hidden by the animated overlay once the app is ready. On web
// there is no native splash and nothing hides it, so preventing auto-hide would
// leave a blank/black page — only do it on native.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync();
}

// Show reminders as banners even while the app is open (J1); no-op on web.
configureForegroundNotifications();

// Web-only and gated on the analytics consent purpose inside the hook/provider.
function WebAnalytics() {
  const { analyticsAllowed } = useCookieConsent();
  useGoogleAnalytics(analyticsAllowed);
  return null;
}

function RootLayoutInner() {
  const { scheme } = useThemeContext();
  const colors = useTheme();
  useNotificationRouting();

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.backgroundElement,
      card: colors.background,
      border: colors.border,
      text: colors.text,
    },
  };

  return (
    <NavThemeProvider value={navTheme}>
      <Slot />
    </NavThemeProvider>
  );
}

/**
 * The account's stored UI language participates in the entry-locale resolution
 * (new device, no local choice), so LocaleProvider sits below AuthProvider and
 * receives the profile/en-restore state instead of a second auth fetch.
 */
function LocaleGate({ children }: PropsWithChildren) {
  const { user, profile, isLoading } = useAuth();
  return (
    <LocaleProvider
      accountId={user?.id ?? null}
      accountLocale={profile?.locale ?? null}
      accountReady={!isLoading}
    >
      {children}
    </LocaleProvider>
  );
}

function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LocaleGate>
          <AppAnalyticsProvider>
            <CookieConsentProvider>
            <WebAnalytics />
            <SupportProvider>
              <LocationProvider>
                <AnimatedSplashOverlay />
                <RootLayoutInner />
                <SafeAreaView
                  pointerEvents="box-none"
                  edges={['left', 'right', 'bottom']}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 8,
                    maxHeight: '80%',
                    zIndex: 1100,
                  }}
                >
                  <ScrollView
                    contentContainerStyle={{ alignItems: 'center', gap: 8, paddingHorizontal: 8 }}
                    keyboardShouldPersistTaps="handled"
                  >
                    <RegionConfirmation />
                    <AppAnalyticsConsent />
                    <CookieConfirmation />
                  </ScrollView>
                </SafeAreaView>
                <LoadingBar />
                <SupportBubble />
              </LocationProvider>
            </SupportProvider>
          </CookieConsentProvider>
          </AppAnalyticsProvider>
        </LocaleGate>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default wrapRootLayout(RootLayout);
