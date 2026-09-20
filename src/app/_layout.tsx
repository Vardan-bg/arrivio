import { DarkTheme, DefaultTheme, Slot, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { AuthProvider } from '@/contexts/auth';
import { LocationProvider } from '@/contexts/location';
import { ThemeProvider, useThemeContext } from '@/contexts/theme';
import '@/global.css';
import '@/i18n';

SplashScreen.preventAutoHideAsync();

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
