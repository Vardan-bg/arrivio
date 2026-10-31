import { DarkTheme, DefaultTheme, Slot, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Platform } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AuthProvider } from '@/contexts/auth';
import { SupportProvider } from '@/contexts/support';
import { SupportBubble } from '@/components/support-bubble';
import { LocaleProvider } from '@/contexts/locale';
import { LoadingBar } from '@/components/loading-bar';
import { LocationProvider } from '@/contexts/location';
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

function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LocaleProvider>
          <SupportProvider>
            <LocationProvider>
              <AnimatedSplashOverlay />
              <RootLayoutInner />
              <RegionConfirmation />
              <LoadingBar />
              <SupportBubble />
            </LocationProvider>
          </SupportProvider>
        </LocaleProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default wrapRootLayout(RootLayout);
