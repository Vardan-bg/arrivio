import { DarkTheme, DefaultTheme, Slot, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { AuthProvider } from '@/contexts/auth';
import { LocationProvider } from '@/contexts/location';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import '@/global.css';
import '@/i18n';

SplashScreen.preventAutoHideAsync();

// Show reminders as banners even while the app is open (J1); Expo hides
// foreground notifications by default.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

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
        <LocationProvider>
          <AnimatedSplashOverlay />
          <RootLayoutInner />
        </LocationProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
