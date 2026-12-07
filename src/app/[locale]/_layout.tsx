import { Redirect, Stack, useLocalSearchParams, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { FirstVisitDialog } from '@/components/first-visit-dialog';
import { BottomTabs } from '@/components/bottom-tabs';
import { HeaderLeft } from '@/components/header-left';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { LocationChip } from '@/components/location-chip';
import { StoreBadges } from '@/components/store-badges';
import { NoIndexHead } from '@/components/no-index-head';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useAuth } from '@/contexts/auth';
import { useMobileTabs } from '@/hooks/use-mobile-tabs';
import { USER_TABS, tabScopeForPath } from '@/lib/app-tabs';
import { roleForPath } from '@/lib/role-dashboards';
import { DEFAULT_LOCALE } from '@/lib/i18n/languages';
import { normalizeLocale } from '@/lib/i18n/resolve-locale';
import { getBuildInstance, resolveBuildLanguages } from '@/lib/i18n/build';
import { primePublicDiscovery } from '@/lib/public/discovery';
import { primeEditorialPages } from '@/lib/public/editorial';
import { primeStaticRouteIndexing } from '@/lib/seo/route-indexability';

/**
 * One static page per exportable language: the build-resolved set (enabled DB
 * languages that have published/bundled UI strings), not a hardcoded list.
 * Also primes the public discovery data so the prerendered pages (home,
 * categories, org queues) contain real content instead of a loader.
 */
export async function generateStaticParams() {
  const languages = await resolveBuildLanguages();
  await Promise.all([
    primePublicDiscovery(languages),
    primeStaticRouteIndexing(),
    primeEditorialPages(),
  ]);
  return languages.map((lang) => ({ locale: lang }));
}

/**
 * Public, locale-prefixed tree. Everything here is reachable without signing in
 * (crawlable); signed-in users get the app header, anonymous visitors get a
 * Sign in button. Private screens live in the gated `(app)` group.
 */
export default function LocaleLayout() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  const { setLocale, runtimeLocales, isLocaleReady } = useLocale();
  const pathname = usePathname();
  const { user, activeView, availableRoles, switchView } = useAuth();
  const mobileTabs = useMobileTabs();
  // The bottom bar owns signed-in user screens on native and mobile web only;
  // focused workspaces and a few action/marketing routes opt out in app-tabs.
  // Desktop web keeps the existing header/in-content navigation.
  const showUserTabs = Boolean(user) && mobileTabs && tabScopeForPath(pathname) === 'user';
  // Location control belongs to the home and browse surfaces because it
  // changes what the discovery feeds and category pages show.
  const isHome = /^\/[^/]+\/?$/.test(pathname);
  const isBrowse = /^\/[^/]+\/browse(\/|$)/.test(pathname);
  const showsLocationChip = isHome || isBrowse;
  // Booking/watch are user actions — keep them out of search results.
  const isAction = /\/(book|watch)(\/|$)/.test(pathname);

  // URL locale wins on public pages and must not overwrite the saved preference.
  useEffect(() => {
    if (locale) setLocale(locale, { persist: false, url: true });
  }, [locale, setLocale]);

  // Keep the active view in step with the area the visitor actually opened: a
  // non-user role landing on the user home (`/en`) must show the user view, and
  // a persisted value from a previous area must not leak across areas.
  useEffect(() => {
    if (!user) return;
    const role = roleForPath(pathname);
    if (role !== activeView && availableRoles.includes(role)) switchView(role);
  }, [user, pathname, activeView, availableRoles, switchView]);

  // The `[locale]` segment is a catch-all for one path segment. Reject/redirect
  // URLs that are not a published runtime language (including case variants)
  // instead of rendering the public home page at an arbitrary prefix.
  if (isLocaleReady && locale) {
    const normalized = normalizeLocale(locale, runtimeLocales);
    if (normalized !== locale) {
      const rest = pathname.split('/').slice(2).join('/');
      const target = `/${normalized ?? DEFAULT_LOCALE}${rest ? `/${rest}` : ''}`;
      return <Redirect href={target as never} />;
    }
  }

  const tree = (
    <View style={{ flex: 1 }}>
      {isAction ? <NoIndexHead /> : null}
      <FirstVisitDialog locale={locale} eligible={isHome} />
      <View style={{ flex: 1 }}>
        <Stack
          screenOptions={{
            headerLeft: () => (
              <View testID="public-header-leading" style={styles.headerLeading}>
                <HeaderLeft />
                {showsLocationChip ? <LocationChip /> : null}
                {isHome ? <StoreBadges variant="compact" /> : null}
              </View>
            ),
            headerRight: () => <HeaderLocaleAuth />,
          }}
        >
          {/* No header title: React Navigation renders an empty <h1> otherwise. */}
          <Stack.Screen name="index" options={{ headerTitle: () => null }} />
          <Stack.Screen name="browse" options={{ headerTitle: () => null }} />
          <Stack.Screen name="queue-management" options={{ headerShown: false }} />
          <Stack.Screen name="appointment-booking" options={{ headerShown: false }} />
          <Stack.Screen name="event-registration" options={{ headerShown: false }} />
          <Stack.Screen name="pricing" options={{ headerShown: false }} />
          <Stack.Screen name="solutions" options={{ headerShown: false }} />
          <Stack.Screen name="solutions/[industry]" options={{ headerShown: false }} />
          <Stack.Screen name="about" options={{ headerShown: false }} />
          <Stack.Screen name="help" options={{ headerShown: false }} />
          <Stack.Screen name="download" options={{ headerShown: false }} />
          <Stack.Screen name="how-it-works" options={{ headerShown: false }} />
          <Stack.Screen name="features" options={{ headerTitle: () => null }} />
          <Stack.Screen name="features/[kind]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="browse/search" options={{ title: '' }} />
          <Stack.Screen name="browse/[category]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="browse/org/[id]" options={{ title: '' }} />
          <Stack.Screen name="org/[id]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="queues/[id]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="queues/[id]/book" options={{ headerTitle: () => null }} />
          <Stack.Screen name="queues/[id]/watch" options={{ headerTitle: () => null }} />
          <Stack.Screen name="events/[id]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="embed/event" options={{ headerShown: false }} />
          <Stack.Screen name="news/index" options={{ headerTitle: () => null }} />
          <Stack.Screen name="news/[id]" options={{ headerTitle: () => null }} />
          <Stack.Screen name="best/index" options={{ headerShown: false }} />
          <Stack.Screen name="best/[slug]" options={{ headerShown: false }} />
          <Stack.Screen name="legal/index" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/privacy" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/terms" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/cookies" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/registration" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/subscriptions" options={{ headerTitle: () => null }} />
          <Stack.Screen name="legal/account-deletion" options={{ headerTitle: () => null }} />
          {/* Private group keeps its own header; hide this outer one to avoid two. */}
          <Stack.Screen name="(app)" options={{ headerShown: false }} />
          {/* Auth + technical routes manage their own chrome. */}
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="verify/[queueId]/[code]" options={{ headerShown: false }} />
          <Stack.Screen name="queues/[id]/operator" options={{ headerShown: false }} />
          <Stack.Screen name="queues/[id]/operator/sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="queues/[id]/operator/sign-up" options={{ headerShown: false }} />
        </Stack>
      </View>
      {showUserTabs ? <BottomTabs tabs={USER_TABS} testID="user-tabs" /> : null}
    </View>
  );

  // Static export: render each locale with its own isolated i18n instance so
  // concurrent route rendering cannot bleed languages. The client keeps the
  // global instance (runtime localization).
  const instance = typeof window === 'undefined' ? getBuildInstance(locale) : null;
  return instance ? <I18nextProvider i18n={instance}>{tree}</I18nextProvider> : tree;
}

const styles = StyleSheet.create({
  headerLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
  },
});
