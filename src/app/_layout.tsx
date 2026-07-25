import { DarkTheme, DefaultTheme, Slot, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AuthProvider } from '@/contexts/auth';
import { LocationProvider } from '@/contexts/location';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import '@/global.css';
import '@/i18n';

SplashScreen.preventAutoHideAsync();

function RootLayoutInner() {
  const { preference } = useThemeContext();
  return (
    <NavThemeProvider value={preference === 'dark' ? DarkTheme : DefaultTheme}>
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
