import { lhref } from '@/lib/i18n/href';
import { useEffect } from 'react';
import {
  DarkTheme,
  DefaultTheme,
  Slot,
  ThemeProvider as NavThemeProvider,
  router,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { AuthProvider } from '@/contexts/auth';
import { LocaleProvider } from '@/contexts/locale';
import { LoadingBar } from '@/components/loading-bar';
import { LocationProvider } from '@/contexts/location';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import '@/global.css';
import '@/i18n';

/** Open the screen a notification points at (currently freed-slot offers). */
function routeFromNotification(data: Record<string, unknown> | undefined | null): string | null {
  if (!data || data.type !== 'freed_slot' || typeof data.queueId !== 'string') return null;
  const assignment =
    typeof data.assignmentId === 'string' ? `?assignment=${data.assignmentId}` : '';
  return `${lhref('/queues/')}${data.queueId}/watch${assignment}`;
}

// Native splash is hidden by the animated overlay once the app is ready. On web
// there is no native splash and nothing hides it, so preventing auto-hide would
// leave a blank/black page — only do it on native.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync();
}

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

function useNotificationRouting() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const route = routeFromNotification(
        response?.notification.request.content.data as Record<string, unknown> | undefined,
      );
      if (route) router.push(route as never);
    };
    // Tapping while the app is running.
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    // Cold start: the tap that launched the app.
    void Notifications.getLastNotificationResponseAsync().then(open);
    return () => sub.remove();
  }, []);
}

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
