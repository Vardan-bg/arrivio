import { lhref } from '@/lib/i18n/href';
import { SeoData, SeoHead } from '@/components/seo-head';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { EventCard } from '@/components/event-card';
import { PublicLink } from '@/components/public-link';
import { MyPlacesList } from '@/components/my-places';
import { RefreshableScrollView } from '@/components/refreshable';
import { RecordGrid } from '@/components/record-grid';
import { SegmentedControl } from '@/components/segmented-control';
import { ServiceCard } from '@/components/service-card';
import { ViewModeToggle } from '@/components/view-mode-toggle';
import { Spacing, contentColumn, MaxWideWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRecordsView } from '@/hooks/use-records-view';
import { useAuth } from '@/contexts/auth';
import { useLocation } from '@/contexts/location';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { getDiscoverServices, type ServiceDiscoverItem } from '@/lib/api/browse';
import { readInitialDiscovery, type HomeFeed } from '@/lib/public/discovery';
import { feedRanges } from '@/lib/discovery';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';

type FeedRange = 'today' | 'weekend' | 'upcoming';

const FEED_RANGES: { value: FeedRange; labelKey: string }[] = [
  { value: 'today', labelKey: 'home.today' },
  { value: 'weekend', labelKey: 'home.thisWeekend' },
  { value: 'upcoming', labelKey: 'home.upcoming' },
];

export default function UserDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { user } = useAuth();
  const [tab, setTab] = useState<'browse' | 'my'>('browse');
  const [refreshKey, setRefreshKey] = useState(0);
  const { location } = useLocation();
  // Prerendered discovery feed (build cache during SSG, serialized payload on
  // hydration) so the static home has real content; the client effect below
  // then refines it with the user's location.
  const initialFeed = readInitialDiscovery<HomeFeed>(`home:${locale}`);
  const [events, setEvents] = useState<DiscoveryOccurrence[]>(initialFeed?.events ?? []);
  const [eventsAvailable, setEventsAvailable] = useState((initialFeed?.events.length ?? 0) > 0);
  const [popularEvents, setPopularEvents] = useState<DiscoveryOccurrence[]>(
    initialFeed?.popular ?? [],
  );
  const [services, setServices] = useState<ServiceDiscoverItem[]>(initialFeed?.services ?? []);
  const [feedRange, setFeedRange] = useState<FeedRange>(initialFeed?.range ?? 'today');
  const [feedReady, setFeedReady] = useState(initialFeed != null);
  const [showAllCats, setShowAllCats] = useState(false);
  const [view, setView] = useRecordsView('recordsView.home');
  const [refreshing, setRefreshing] = useState(false);
  const eventsRequestRef = useRef(0);

  const loadEvents = useCallback(
    async (range: FeedRange) => {
      const window = feedRanges()[range];
      return getOccurrenceFeed({ from: window.from, to: window.to, limit: 30, locale });
    },
    [locale],
  );

  const loadBrowse = useCallback(async () => {
    const requestId = ++eventsRequestRef.current;
    const [serviceRows, today, popular] = await Promise.all([
      getDiscoverServices(location.latitude, location.longitude, 10, locale).catch(() => []),
      loadEvents('today').catch(() => []),
      // K5: worldwide most-attended events (no city filter, by registration count).
      getOccurrenceFeed({ sort: 'popular', limit: 10, locale }).catch(() => []),
    ]);
    let range: FeedRange = 'today';
    let rows = today;
    let any = today.length > 0;
    // Cold start: fall back to the next non-empty segment so the first event
    // is visible without the user hunting through tabs.
    if (rows.length === 0) {
      const weekend = await loadEvents('weekend').catch(() => []);
      any = any || weekend.length > 0;
      if (weekend.length > 0) {
        range = 'weekend';
        rows = weekend;
      } else {
        const upcoming = await loadEvents('upcoming').catch(() => []);
        any = any || upcoming.length > 0;
        if (upcoming.length > 0) {
          range = 'upcoming';
          rows = upcoming;
        }
      }
    }
    setServices(serviceRows);
    setFeedReady(true);
    // A segment tap that happened while this load was in flight wins.
    if (eventsRequestRef.current !== requestId) return;
    setEvents(rows);
    setFeedRange(range);
    setEventsAvailable(any);
    setPopularEvents(popular);
  }, [loadEvents, location.latitude, location.longitude, locale]);

  useFocusEffect(
    useCallback(() => {
      void loadBrowse();
    }, [loadBrowse]),
  );

  // Tabs don't refocus the screen, so remount the places list on switch (a
  // remount re-runs its focus load).
  function switchTab(next: 'browse' | 'my') {
    setTab(next);
    setRefreshKey((k) => k + 1);
  }

  async function switchFeedRange(range: FeedRange) {
    setFeedRange(range);
    const requestId = ++eventsRequestRef.current;
    const rows = await loadEvents(range).catch(() => []);
    if (eventsRequestRef.current !== requestId) return;
    setEvents(rows);
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadBrowse();
    setRefreshing(false);
  }

  const renderCategoryChip = (cat: (typeof QUEUE_CATEGORIES)[number]) => (
    <PublicLink
      key={cat.value}
      href={`${lhref('/browse/', locale)}${cat.value}`}
      label={t(cat.labelKey)}
    >
      <ThemedView
        style={[
          styles.catChip,
          { borderColor: theme.border, backgroundColor: theme.backgroundElement },
        ]}
      >
        <cat.icon size={18} color={cat.color} strokeWidth={2.2} />
        <ThemedText type="small">{t(cat.labelKey)}</ThemedText>
      </ThemedView>
    </PublicLink>
  );

  const homeSeo = generateSeo({
    entity: {
      kind: 'static',
      path: '/',
      name: t('home.seoTitle'),
      description: t('home.seoDescription'),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    // Top inset is handled by the stack header; adding it again doubled the gap
    // between the header and the tabs on device (web has no inset, so it looked
    // fine there).
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <SeoHead meta={homeSeo} />
      {initialFeed ? <SeoData cacheKey={`home:${locale}`} data={initialFeed} /> : null}
      {/* Guests have no places: show only the browse feed, and no tab row (a
          lone tab would be dead chrome; the header already offers Sign in). */}
      {user && (
        <ThemedView style={styles.tabRow}>
          <Pressable
            style={[styles.tab, tab === 'browse' && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => switchTab('browse')}
          >
            <ThemedText>{t('home.browse')}</ThemedText>
          </Pressable>
          <Pressable
            style={[styles.tab, tab === 'my' && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => switchTab('my')}
          >
            <ThemedText>{t('places.title')}</ThemedText>
          </Pressable>
        </ThemedView>
      )}

      {!user || tab === 'browse' ? (
        <RefreshableScrollView
          key="browse-feed"
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={handleRefresh}
        >
          <View style={styles.catBlock}>
            {/* Web has no familiar horizontal-scroll gesture, so show the
                wrapped grid there; phones keep the compact scrollable row. */}
            {showAllCats || Platform.OS === 'web' ? (
              <View style={styles.chipWrap}>{QUEUE_CATEGORIES.map(renderCategoryChip)}</View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {QUEUE_CATEGORIES.map(renderCategoryChip)}
              </ScrollView>
            )}
            {Platform.OS !== 'web' && (
              <Pressable style={styles.catToggle} onPress={() => setShowAllCats((open) => !open)}>
                <ThemedText type="small" themeColor="primary">
                  {t(showAllCats ? 'home.showFewerCategories' : 'home.showAllCategories')}
                </ThemedText>
                {showAllCats ? (
                  <ChevronUp size={14} color={theme.primary} />
                ) : (
                  <ChevronDown size={14} color={theme.primary} />
                )}
              </Pressable>
            )}
          </View>

          {feedReady && (
            <View style={styles.viewToggleRow}>
              <ViewModeToggle value={view} onChange={setView} />
            </View>
          )}

          {feedReady && eventsAvailable && (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.happeningSoon')}</ThemedText>
              <SegmentedControl
                options={FEED_RANGES.map((r) => ({ value: r.value, label: t(r.labelKey) }))}
                value={feedRange}
                onChange={(value) => void switchFeedRange(value as FeedRange)}
              />
              {events.length > 0 ? (
                <RecordGrid view={view} minItemWidth={300} gap={Spacing.two}>
                  {events.map((event) => (
                    <EventCard
                      key={event.id}
                      occurrence={event}
                      href={`${lhref('/events/', locale)}${event.id}`}
                      locale={locale}
                    />
                  ))}
                </RecordGrid>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.noEvents')}
                </ThemedText>
              )}
            </View>
          )}

          {feedReady && popularEvents.length > 0 && (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.mostAttended')}</ThemedText>
              <RecordGrid view={view} minItemWidth={300} gap={Spacing.two}>
                {popularEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    occurrence={event}
                    href={`${lhref('/events/', locale)}${event.id}`}
                    locale={locale}
                  />
                ))}
              </RecordGrid>
            </View>
          )}

          {feedReady && (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.bookNearby')}</ThemedText>
              {services.length > 0 ? (
                <RecordGrid view={view} minItemWidth={320} maxColumns={4} gap={Spacing.two}>
                  {services.map((service) => (
                    <ServiceCard
                      key={service.id}
                      service={service}
                      href={`${lhref('/queues/', locale)}${service.id}`}
                    />
                  ))}
                </RecordGrid>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.noServices')}
                </ThemedText>
              )}
            </View>
          )}
        </RefreshableScrollView>
      ) : (
        <MyPlacesList key={refreshKey} locale={locale} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn(MaxWideWidth) },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
    marginTop: Spacing.two,
    ...contentColumn(MaxWideWidth),
  },
  tab: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  chipRow: { gap: Spacing.two, paddingVertical: Spacing.one },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  catBlock: { gap: Spacing.one },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 22,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  catToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  sectionTitle: { fontWeight: '700' },
  viewToggleRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: Spacing.two },
});
