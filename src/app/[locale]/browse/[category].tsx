import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Building2 from 'lucide-react-native/icons/building';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { EventCard } from '@/components/event-card';
import { Button } from '@/components/button';
import { EntityCover } from '@/components/entity-cover';
import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicNav } from '@/components/public/public-nav';
import { RefreshableFlatList } from '@/components/refreshable';
import { SegmentedControl } from '@/components/segmented-control';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn, MaxWideWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocation } from '@/contexts/location';
import { getOrgsByCategory, type OrgWithDistance } from '@/lib/api/browse';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { readInitialDiscovery, type CategoryFeed } from '@/lib/public/discovery';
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
  const { location, regionConfirmed } = useLocation();
  const latitude = regionConfirmed ? location.latitude : null;
  const longitude = regionConfirmed ? location.longitude : null;
  const countryCode = regionConfirmed ? (location.countryCode ?? '').trim().toUpperCase() : '';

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
  const [period, setPeriod] = useState<'upcoming' | 'past'>('upcoming');
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestId = useRef(0);
  const [loading, setLoading] = useState(initialFeed == null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!category) return;
    const current = ++requestId.current;
    setError(false);
    setLoadingMore(false);
    const [orgRows, eventRows] = await Promise.all([
      getOrgsByCategory(category, latitude, longitude, locale, countryCode || null),
      getOccurrenceFeed({
        category,
        period,
        limit: 30,
        locale,
        ...(countryCode ? { country: countryCode } : {}),
      }),
    ]);
    if (current !== requestId.current) return;
    setOrgs(orgRows);
    setEvents(eventRows);
    setMore(eventRows.length === 30);
  }, [category, countryCode, latitude, longitude, locale, period]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      let active = true;
      void load()
        .catch(() => {
          if (active) setError(true);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
        requestId.current += 1;
      };
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } catch {
      setError(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const loadMore = async () => {
    const current = requestId.current;
    setLoadingMore(true);
    setError(false);
    try {
      const rows = await getOccurrenceFeed({
        category,
        period,
        locale,
        offset: events.length,
        limit: 30,
        ...(countryCode ? { country: countryCode } : {}),
      });
      if (current !== requestId.current) return;
      setEvents((previous) => [...previous, ...rows]);
      setMore(rows.length === 30);
    } catch {
      if (current === requestId.current) setError(true);
    } finally {
      if (current === requestId.current) setLoadingMore(false);
    }
  };

  const catMeta = category ? getCategory(category) : undefined;
  const title = catMeta ? t(catMeta.labelKey) : (category ?? '');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{ headerTitle: () => null, headerBackTitle: t('common.back') }}
      />
      <SeoHead meta={seoMeta} />
      {initialFeed ? (
        <SeoData cacheKey={`category:${category}:${locale}`} data={initialFeed} />
      ) : null}
      <PublicNav />
      <View style={styles.heading}>
        <View style={styles.headingRow}>
          <EntityCover category={category} size="sm" style={styles.categoryCover} />
          <View style={styles.headingText}>
            <Heading level={1} type="subtitle">
              {title}
            </Heading>
            <ThemedText type="small" themeColor="textSecondary">
              {countryCode
                ? t('browse.categoryCountryHint', {
                    country: location.country?.trim() || countryCode,
                  })
                : t('browse.categoryHint')}
            </ThemedText>
          </View>
        </View>
        <SegmentedControl
          options={[
            { value: 'bookings', label: t('home.bookings') },
            { value: 'events', label: t('home.events') },
          ]}
          value={view}
          onChange={(value) => setView(value as CategoryView)}
        />
        {view === 'events' ? (
          <SegmentedControl
            options={[
              { value: 'upcoming', label: t('browse.upcoming') },
              { value: 'past', label: t('browse.pastEvents') },
            ]}
            value={period}
            onChange={(value) => {
              if (value === period) return;
              setEvents([]);
              setMore(false);
              setPeriod(value as 'upcoming' | 'past');
            }}
          />
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {t('browse.chooseOrg')}
          </ThemedText>
        )}
      </View>
      {error ? (
        <View style={styles.notice}>
          <ThemedText type="small">{t('browse.loadError')}</ThemedText>
          <Button title={t('common.retry')} variant="secondary" onPress={onRefresh} />
        </View>
      ) : null}
      {loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : view === 'events' ? (
        <RefreshableFlatList
          ListFooterComponent={
            more ? (
              <Button
                title={t('browse.loadMore')}
                variant="secondary"
                loading={loadingMore}
                onPress={loadMore}
              />
            ) : null
          }
          data={events}
          keyExtractor={(e) => e.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>
                {t(period === 'past' ? 'browse.noPastEvents' : 'browse.noEvents')}
              </ThemedText>
            </ThemedView>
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
          renderItem={({ item }) => (
            <PublicLink href={`${lhref('/org/', locale)}${item.id}`} label={item.name ?? ''}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <View style={[styles.orgIcon, { backgroundColor: theme.backgroundElement }]}>
                  <Building2 size={24} color={theme.primary} />
                </View>
                <View style={styles.orgBody}>
                  <ThemedText type="smallBold">{item.name}</ThemedText>
                  {item.address && <ThemedText type="small">{item.address}</ThemedText>}
                  <ThemedView style={styles.metaRow}>
                    {item.distanceKm != null && (
                      <ThemedText type="small">
                        {item.distanceKm < 1
                          ? `${Math.round(item.distanceKm * 1000)} m`
                          : `${item.distanceKm.toFixed(1)} km`}
                      </ThemedText>
                    )}
                  </ThemedView>
                </View>
                <ChevronRight size={20} color={theme.textSecondary} />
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
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn(MaxWideWidth) },
  heading: { padding: Spacing.four, gap: Spacing.three, ...contentColumn(MaxWideWidth) },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headingText: { flex: 1, gap: Spacing.one },
  categoryCover: { width: 56, height: 56, borderRadius: 16 },
  orgIcon: { padding: Spacing.three, borderRadius: 16 },
  orgBody: { flex: 1, gap: Spacing.one },
  notice: { padding: Spacing.three, gap: Spacing.two, alignItems: 'center' },
  segments: { marginBottom: Spacing.one },
  card: {
    padding: Spacing.four,
    borderRadius: Spacing.three,
    gap: Spacing.three,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
