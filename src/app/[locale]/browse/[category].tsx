import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { EventCard } from '@/components/event-card';
import { PublicLink } from '@/components/public-link';
import { RefreshableFlatList } from '@/components/refreshable';
import { SegmentedControl } from '@/components/segmented-control';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocation } from '@/contexts/location';
import { getOrgsByCategory, type OrgWithDistance } from '@/lib/api/browse';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { readInitialDiscovery, type CategoryFeed } from '@/lib/public/discovery';
import { feedRanges } from '@/lib/discovery';
import { getCategory, QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { SeoData, SeoHead } from '@/components/seo-head';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';

type CategoryView = 'bookings' | 'events';

// Pre-render one HTML page per category per supported locale.
export function generateStaticParams({ params }: { params: { locale: string } }) {
  return QUEUE_CATEGORIES.map((c) => ({ locale: params.locale, category: c.value }));
}

export default function CategoryOrgsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { category, locale = 'en' } = useLocalSearchParams<{ category: string; locale: string }>();
  const { location } = useLocation();

  const seoMeta = generateSeo({
    entity: {
      kind: 'category',
      path: `/browse/${category ?? ''}`,
      name: t(getCategory(category ?? '')?.labelKey ?? 'browse.title'),
      description: t('browse.categorySeoDescription', {
        category: t(getCategory(category ?? '')?.labelKey ?? 'browse.seoTitle'),
      }),
    },
    locale,
    availableLocales: availableLocales(),
  });

  // Prerendered category feed (build cache / serialized payload); the effect
  // below refines it with the user's location.
  const initialFeed = readInitialDiscovery<CategoryFeed>(`category:${category}:${locale}`);
  const [orgs, setOrgs] = useState<OrgWithDistance[]>(initialFeed?.orgs ?? []);
  const [events, setEvents] = useState<DiscoveryOccurrence[]>(initialFeed?.events ?? []);
  const [view, setView] = useState<CategoryView>('bookings');
  const [loading, setLoading] = useState(initialFeed == null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!category) return;
    const window = feedRanges().upcoming;
    const [orgRows, eventRows] = await Promise.all([
      getOrgsByCategory(category, location.latitude, location.longitude, locale).catch(() => []),
      getOccurrenceFeed({ category, from: window.from, to: window.to, limit: 30, locale }).catch(
        () => [],
      ),
    ]);
    setOrgs(orgRows);
    setEvents(eventRows);
  }, [category, location.latitude, location.longitude, locale]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const catMeta = category ? getCategory(category) : undefined;
  const title = catMeta ? t(catMeta.labelKey) : (category ?? '');
  const showSegments = orgs.length > 0 && events.length > 0;
  const effectiveView: CategoryView = showSegments
    ? view
    : events.length > 0
      ? 'events'
      : 'bookings';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title, headerBackTitle: t('common.back') }} />
      <SeoHead meta={seoMeta} />
      {initialFeed ? (
        <SeoData cacheKey={`category:${category}:${locale}`} data={initialFeed} />
      ) : null}
      {loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : effectiveView === 'events' ? (
        <RefreshableFlatList
          data={events}
          keyExtractor={(e) => e.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noEvents')}</ThemedText>
            </ThemedView>
          }
          ListHeaderComponent={
            showSegments ? (
              <ThemedView style={styles.segments}>
                <SegmentedControl
                  options={[
                    { value: 'bookings', label: t('home.bookings') },
                    { value: 'events', label: t('home.events') },
                  ]}
                  value={view}
                  onChange={(value) => setView(value as CategoryView)}
                />
              </ThemedView>
            ) : null
          }
          renderItem={({ item }) => (
            <EventCard
              occurrence={item}
              href={`${lhref('/events/', locale)}${item.id}`}
              locale={locale}
            />
          )}
        />
      ) : (
        <RefreshableFlatList
          data={orgs}
          keyExtractor={(o) => o.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noOrgs')}</ThemedText>
            </ThemedView>
          }
          ListHeaderComponent={
            showSegments ? (
              <ThemedView style={styles.segments}>
                <SegmentedControl
                  options={[
                    { value: 'bookings', label: t('home.bookings') },
                    { value: 'events', label: t('home.events') },
                  ]}
                  value={view}
                  onChange={(value) => setView(value as CategoryView)}
                />
              </ThemedView>
            ) : null
          }
          renderItem={({ item }) => (
            <PublicLink
              href={`${lhref('/browse/org/', locale)}${item.id}?category=${category}`}
              label={item.name ?? ''}
            >
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.address && <ThemedText type="small">{item.address}</ThemedText>}
                <ThemedView style={styles.metaRow}>
                  <ThemedText type="small">
                    {t('browse.queueCount', { count: item.queueCount })}
                  </ThemedText>
                  {item.distanceKm != null && (
                    <ThemedText type="small">
                      {item.distanceKm < 1
                        ? `${Math.round(item.distanceKm * 1000)} m`
                        : `${item.distanceKm.toFixed(1)} km`}
                    </ThemedText>
                  )}
                </ThemedView>
              </ThemedView>
            </PublicLink>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  list: { padding: Spacing.four, gap: Spacing.three },
  segments: { marginBottom: Spacing.one },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
