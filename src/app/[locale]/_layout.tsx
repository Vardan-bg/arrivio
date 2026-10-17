import { Stack, useLocalSearchParams, usePathname } from 'expo-router';
import { Fragment, useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { HeaderLeft } from '@/components/header-left';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { LocationChip } from '@/components/location-chip';
import { NoIndexHead } from '@/components/no-index-head';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useAuth } from '@/contexts/auth';
import { roleForPath } from '@/lib/role-dashboards';
import { getBuildInstance, resolveBuildLanguages } from '@/lib/i18n/build';
import { primePublicDiscovery } from '@/lib/public/discovery';

/**
 * One static page per exportable language: the build-resolved set (enabled DB
 * languages that have published/bundled UI strings), not a hardcoded list.
 * Also primes the public discovery data so the prerendered pages (home,
 * categories, org queues) contain real content instead of a loader.
 */
export async function generateStaticParams() {
  const languages = await resolveBuildLanguages();
  await primePublicDiscovery(languages);
  return languages.map((lang) => ({ locale: lang }));
}

/**
 * Public, locale-prefixed tree. Everything here is reachable without signing in
 * (crawlable); signed-in users get the app header, anonymous visitors get a
 * Sign in button. Private screens live in the gated `(app)` group.
 */
export default function LocaleLayout() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  const { setLocale } = useLocale();
  const pathname = usePathname();
  const { user, activeView, availableRoles, switchView } = useAuth();
  // Location control belongs to the main home only (it decides the feed).
  const isHome = /^\/[^/]+\/?$/.test(pathname);
  // Booking/watch are user actions — keep them out of search results.
  const isAction = /\/(book|watch)(\/|$)/.test(pathname);

  // URL locale wins on public pages and must not overwrite the saved preference.
  useEffect(() => {
    if (locale) setLocale(locale, { persist: false });
  }, [locale, setLocale]);

  // Keep the active view in step with the area the visitor actually opened: a
  // non-user role landing on the user home (`/en`) must show the user view, and
  // a persisted value from a previous area must not leak across areas.
  useEffect(() => {
    if (!user) return;
    const role = roleForPath(pathname);
    if (role !== activeView && availableRoles.includes(role)) switchView(role);
  }, [user, pathname, activeView, availableRoles, switchView]);

  const tree = (
    <Fragment>
      {isAction ? <NoIndexHead /> : null}
      <Stack
        screenOptions={{
          headerLeft: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: Spacing.three }}>
              <HeaderLeft />
              <ThemedText style={styles.brand}>Arrivio</ThemedText>
              {isHome ? <LocationChip /> : null}
            </View>
          ),
          headerRight: () => <HeaderLocaleAuth />,
        }}
      >
        <Stack.Screen name="index" options={{ title: '' }} />
        <Stack.Screen name="browse" options={{ title: 'Browse' }} />
        <Stack.Screen name="browse/[category]" options={{ title: '' }} />
        <Stack.Screen name="browse/org/[id]" options={{ title: '' }} />
        <Stack.Screen name="org/[id]" options={{ title: '' }} />
        <Stack.Screen name="queues/[id]" options={{ title: '' }} />
        <Stack.Screen name="queues/[id]/book" options={{ title: '' }} />
        <Stack.Screen name="queues/[id]/watch" options={{ title: '' }} />
        <Stack.Screen name="events/[id]" options={{ title: '' }} />
        {/* Private group keeps its own header; hide this outer one to avoid two. */}
        <Stack.Screen name="(app)" options={{ headerShown: false }} />
        {/* Auth + technical routes manage their own chrome. */}
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="verify/[queueId]/[code]" options={{ headerShown: false }} />
        <Stack.Screen name="queues/[id]/operator" options={{ headerShown: false }} />
        <Stack.Screen name="queues/[id]/operator/sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="queues/[id]/operator/sign-up" options={{ headerShown: false }} />
      </Stack>
    </Fragment>
  );

  // Static export: render each locale with its own isolated i18n instance so
  // concurrent route rendering cannot bleed languages. The client keeps the
  // global instance (runtime localization).
  const instance = typeof window === 'undefined' ? getBuildInstance(locale) : null;
  return instance ? <I18nextProvider i18n={instance}>{tree}</I18nextProvider> : tree;
}

const styles = StyleSheet.create({
  // Match the native header title size (the wordmark replaces the centered title).
  brand: { fontSize: 17, fontWeight: '600' },
});
