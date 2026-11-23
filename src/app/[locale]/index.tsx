import { lhref } from '@/lib/i18n/href';
import { SeoData, SeoHead } from '@/components/seo-head';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronUp } from '@/components/icons';
import { Heading } from '@/components/heading';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
import { ThemedView } from '@/components/themed-view';
import { ThemedInput } from '@/components/themed-input';
import { EventCard } from '@/components/event-card';
import { PublicLink } from '@/components/public-link';
import { PublicNav } from '@/components/public/public-nav';
import { MyPlacesList } from '@/components/my-places';
import { HomeNavigation, type HomeTab } from '@/components/home-navigation';
import { LegalFooter } from '@/components/legal-footer';
import { RefreshableScrollView } from '@/components/refreshable';
import { RecordGrid } from '@/components/record-grid';
import { SegmentedControl } from '@/components/segmented-control';
import { SubscriptionPromoBanner } from '@/components/subscription-promo-banner';
import { ViewModeToggle } from '@/components/view-mode-toggle';
import { Spacing, contentColumn, MaxWideWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRecordsView } from '@/hooks/use-records-view';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useMobileTabs } from '@/hooks/use-mobile-tabs';
import { useAuth } from '@/contexts/auth';
import { useLocation } from '@/contexts/location';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { readInitialDiscovery, type HomeFeed } from '@/lib/public/discovery';
import { feedRanges } from '@/lib/discovery';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { resolveHomeCategoryLayout } from '@/lib/home-category-layout';

type FeedRange = 'today' | 'weekend' | 'upcoming';

const FEED_RANGES: { value: FeedRange; labelKey: string }[] = [
  { value: 'today', labelKey: 'home.today' },
  { value: 'weekend', labelKey: 'home.thisWeekend' },
  { value: 'upcoming', labelKey: 'home.upcoming' },
];

const FAQ_ITEMS = [1, 2, 3, 4] as const;

export default function UserDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { user } = useAuth();
  const mobileTabs = useMobileTabs();
  const bottomInset = useBottomTabsContentInset();
  const [tab, setTab] = useState<HomeTab>('browse');
  // Mobile uses the bottom bar: the home route is always the Explore feed and
  // "My places" is its own `/my` route. Desktop keeps the inline switch.
  const effectiveTab: HomeTab = mobileTabs ? 'browse' : tab;
  const [refreshKey, setRefreshKey] = useState(0);
  const { location, regionConfirmed } = useLocation();
  const countryCode = regionConfirmed ? (location.countryCode ?? '').trim().toUpperCase() : '';
  // Prerendered discovery feed (build cache during SSG, serialized payload on
  // hydration) so the static home has real content; the client effect below
  // then refines it with the user's location.
  const initialFeed = readInitialDiscovery<HomeFeed>(`home:${locale}`);
  const [events, setEvents] = useState<DiscoveryOccurrence[]>(initialFeed?.events ?? []);
  const [eventsAvailable, setEventsAvailable] = useState((initialFeed?.events.length ?? 0) > 0);
  const [popularEvents, setPopularEvents] = useState<DiscoveryOccurrence[]>(
    initialFeed?.popular ?? [],
  );
  const [feedRange, setFeedRange] = useState<FeedRange>(initialFeed?.range ?? 'today');
  const [feedReady, setFeedReady] = useState(initialFeed != null);
  const [showAllCats, setShowAllCats] = useState(false);
  const [search, setSearch] = useState('');
  // Web keeps one DOM tree: CSS picks the viewport layout before hydration.
  // Every category remains crawlable without collapsing a server-rendered grid
  // after mount (which shifted the feed by several rows on phones).
  const categoryLayout = resolveHomeCategoryLayout({
    isWeb: Platform.OS === 'web',
    desktopWeb: Platform.OS === 'web',
    showAll: showAllCats,
  });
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

  /**
   * Events and popular items do not depend on the visitor's coordinates. Keep
   * them on their own request so resolving the location does not re-fetch the
   * same feed (the old combined loader fired duplicate occurrence requests).
   */
  const loadEventsFeed = useCallback(async () => {
    const requestId = ++eventsRequestRef.current;
    const [today, countryPopular, globalPopular] = await Promise.all([
      regionConfirmed ? loadEvents('today').catch(() => []) : Promise.resolve([]),
      // Country-scoped list first; keep the global list as the fallback when
      // the current country has no popular public events.
      countryCode
        ? getOccurrenceFeed({ sort: 'popular', limit: 10, country: countryCode, locale }).catch(
            () => null,
          )
        : Promise.resolve(null),
      getOccurrenceFeed({ sort: 'popular', limit: 10, locale }).catch(() => null),
    ]);
    let range: FeedRange = 'today';
    let rows = today;
    let any = today.length > 0;
    // Cold start: fall back to the next non-empty segment so the first event
    // is visible without the user hunting through tabs.
    if (regionConfirmed && rows.length === 0) {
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
    setFeedReady(true);
    // A segment tap that happened while this load was in flight wins.
    if (eventsRequestRef.current !== requestId) return;
    setEvents(rows);
    setFeedRange(range);
    setEventsAvailable(any);
    const popular = countryPopular?.length ? countryPopular : globalPopular;
    if (popular !== null) setPopularEvents(popular);
  }, [countryCode, loadEvents, locale, regionConfirmed]);

  useFocusEffect(
    useCallback(() => {
      void loadEventsFeed();
    }, [loadEventsFeed]),
  );
  // Tabs don't refocus the screen, so remount the places list on switch (a
  // remount re-runs its focus load).
  function switchTab(next: HomeTab) {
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
    await loadEventsFeed();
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

  const faq = FAQ_ITEMS.map((n) => ({
    question: t(`home.faq${n}q`),
    answer: t(`home.faq${n}a`),
  }));
  function goSearch() {
    const value = search.trim();
    if (!value) return;
    router.push(`${lhref('/browse/search', locale)}?q=${encodeURIComponent(value)}` as never);
  }

  const homeSeo = generateSeo({
    entity: {
      kind: 'static',
      path: '/',
      name: t('home.seoTitle'),
      description: t('home.seoDescription'),
      faq,
      brandOrganization: true,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    // Top inset is handled by the stack header; adding it again doubled the gap
    // between the header and the tabs on device (web has no inset, so it looked
    // fine there).
    <SafeAreaView
      style={styles.container}
      edges={user && mobileTabs ? ['left', 'right'] : ['left', 'right', 'bottom']}
    >
      <SeoHead meta={homeSeo} />
      {initialFeed ? <SeoData cacheKey={`home:${locale}`} data={initialFeed} /> : null}
      <PublicNav />
      {/* Guests have no places: show only the browse feed, and no tab row (a
          lone tab would be dead chrome; the header already offers Sign in).
          Native and mobile web move this switch to the bottom bar. */}
      {user && !mobileTabs && (
        <HomeNavigation value={tab} onChange={switchTab} locale={locale} />
      )}

      {!user || effectiveTab === 'browse' ? (
        <RefreshableScrollView
          key="browse-feed"
          contentContainerStyle={[
            styles.list,
            bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
          ]}
          refreshing={refreshing}
          onRefresh={handleRefresh}
        >
          {user && <SubscriptionPromoBanner kind="consumer" />}

          {/* The home is both a working feed and the public landing page. Keeping
              this copy in the prerendered HTML gives search engines and AI
              crawlers a real product statement before the (sometimes empty)
              catalog. */}
          <View style={styles.hero}>
            <Heading level={1} type="subtitle">
              {t('home.heroTitle')}
            </Heading>
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.heroSubtitle')}
            </ThemedText>
          </View>

          <View style={styles.searchBlock}>
            <View style={styles.searchRow}>
              <ThemedInput
                placeholder={t('home.searchPlaceholder')}
                value={search}
                onChangeText={setSearch}
                onSubmitEditing={goSearch}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={styles.searchInput}
              />
              <Button
                title={t('home.searchButton')}
                onPress={goSearch}
                disabled={!search.trim()}
              />
            </View>
          </View>
            <>
              <View style={styles.catBlock}>
                <View style={styles.sectionHeader}>
                  <ThemedText style={styles.sectionTitle}>{t('home.categoriesTitle')}</ThemedText>
                  {categoryLayout.showToggle ? (
                    <Pressable
                      testID="home-category-toggle"
                      accessibilityRole="button"
                      accessibilityState={{ expanded: showAllCats }}
                      style={[styles.catToggle, { borderColor: theme.buttonBorder }]}
                      onPress={() => setShowAllCats((open) => !open)}
                    >
                      <ThemedText type="small" themeColor="link">
                        {t(showAllCats ? 'home.showFewerCategoriesShort' : 'home.showAllCategoriesShort')}
                      </ThemedText>
                      {showAllCats ? (
                        <ChevronUp size={14} color={theme.link} />
                      ) : (
                        <ChevronDown size={14} color={theme.link} />
                      )}
                    </Pressable>
                  ) : null}
                </View>
                {/* Every platform starts with a single compact row; the toggle
                    expands it into the wrapped grid. */}
                {categoryLayout.expanded ? (
                  <View
                    testID={showAllCats ? 'home-categories-expanded' : 'home-categories'}
                    style={styles.chipWrap}
                  >
                    {QUEUE_CATEGORIES.map(renderCategoryChip)}
                  </View>
                ) : (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipRow}
                  >
                    {QUEUE_CATEGORIES.map(renderCategoryChip)}
                  </ScrollView>
                )}
              </View>

              {feedReady && (regionConfirmed ? eventsAvailable : popularEvents.length > 0) && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <ThemedText style={styles.sectionTitle}>
                      {t(regionConfirmed ? 'home.happeningSoon' : 'home.mostAttended')}
                    </ThemedText>
                    <ViewModeToggle value={view} onChange={setView} />
                  </View>
                  {!regionConfirmed ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('home.worldwideEvents')}
                    </ThemedText>
                  ) : null}
                  {regionConfirmed ? (
                    <SegmentedControl
                      options={FEED_RANGES.map((r) => ({ value: r.value, label: t(r.labelKey) }))}
                      value={feedRange}
                      onChange={(value) => void switchFeedRange(value as FeedRange)}
                    />
                  ) : null}
                  {(regionConfirmed ? events : popularEvents).length > 0 ? (
                    <RecordGrid view={view} minItemWidth={300} gap={Spacing.two}>
                      {(regionConfirmed ? events : popularEvents).map((event) => (
                        <EventCard
                          key={event.id}
                          occurrence={event}
                          href={`${lhref('/events/', locale)}${event.id}`}
                          locale={locale}
                          showDescription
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

              {feedReady && regionConfirmed && popularEvents.length > 0 && (
                <View style={styles.section}>
                  <ThemedText style={styles.sectionTitle}>{t('home.mostAttended')}</ThemedText>
                  <RecordGrid view={view} minItemWidth={300} gap={Spacing.two}>
                    {popularEvents.map((event) => (
                      <EventCard
                        key={event.id}
                        occurrence={event}
                        href={`${lhref('/events/', locale)}${event.id}`}
                        locale={locale}
                        showDescription
                      />
                    ))}
                  </RecordGrid>
                </View>
              )}
            </>
          <View style={styles.section}>
            <Heading level={2} type="subtitle">
              {t('home.faqTitle')}
            </Heading>
            {faq.map((item) => (
              <View key={item.question} style={styles.faqItem}>
                <Heading level={3} type="smallBold">
                  {item.question}
                </Heading>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.answer}
                </ThemedText>
              </View>
            ))}
          </View>
          <LegalFooter locale={locale} />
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
  hero: { gap: Spacing.two },
  searchBlock: { gap: Spacing.one },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  searchInput: { flex: 1 },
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
    flexShrink: 0,
    alignItems: 'center',
    gap: Spacing.one,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
  },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  faqItem: { gap: Spacing.half },
  sectionTitle: { fontWeight: '700' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: Spacing.two,
    rowGap: Spacing.one,
  },
});
