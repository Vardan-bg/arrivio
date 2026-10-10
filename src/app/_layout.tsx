import {
  DarkTheme,
  DefaultTheme,
  Slot,
  ThemeProvider as NavThemeProvider,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Platform } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { AuthProvider } from '@/contexts/auth';
import { LocaleProvider } from '@/contexts/locale';
import { LoadingBar } from '@/components/loading-bar';
import { LocationProvider } from '@/contexts/location';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import { configureForegroundNotifications, useNotificationRouting } from '@/lib/push';
import '@/global.css';
import '@/i18n';

// Native splash is hidden by the animated overlay once the app is ready. On web
// there is no native splash and nothing hides it, so preventing auto-hide would
// leave a blank/black page — only do it on native.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync();
}

// Show reminders as banners even while the app is open (J1); no-op on web.
configureForegroundNotifications();

const navTheme = (scheme: 'light' | 'dark') => {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = Colors[scheme];
  return {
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
};

function RootLayoutInner() {
  const { preference } = useThemeContext();
  useNotificationRouting();
  return (
    <NavThemeProvider value={navTheme(preference)}>
      <Slot />
    </NavThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LocaleProvider>
          <LocationProvider>
            <AnimatedSplashOverlay />
            <RootLayoutInner />
            <LoadingBar />
          </LocationProvider>
        </LocaleProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
