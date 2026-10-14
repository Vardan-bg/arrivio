import { lhref } from '@/lib/i18n/href';
import { SeoData, SeoHead } from '@/components/seo-head';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PremiumLock, PremiumMark } from '@/components/premium';
import { EventCard } from '@/components/event-card';
import { PublicLink } from '@/components/public-link';
import { RefreshableFlatList, RefreshableScrollView } from '@/components/refreshable';
import { SegmentedControl } from '@/components/segmented-control';
import { ServiceCard } from '@/components/service-card';
import { WatchesList } from '@/components/watches-list';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useLocation } from '@/contexts/location';
import { getMyTickets, cancelTicket } from '@/lib/api/tickets';
import {
  cancelAttendanceRegistration,
  getMyAttendanceRegistrations,
  getOccurrenceFeed,
  type DiscoveryOccurrence,
  type MyAttendanceRegistration,
} from '@/lib/api/attendance';
import { getDiscoverServices, type ServiceDiscoverItem } from '@/lib/api/browse';
import { readInitialDiscovery, type HomeFeed } from '@/lib/public/discovery';
import { listClients } from '@/lib/api/clients';
import { getAccountSubscription } from '@/lib/api/account';
import { feedRanges } from '@/lib/discovery';
import { isArchivedTicket } from '@/lib/ticket-status';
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
  const [myTickets, setMyTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'browse' | 'my' | 'watches'>('browse');
  const [refreshKey, setRefreshKey] = useState(0);
  const [myView, setMyView] = useState<'active' | 'archive'>('active');
  const [upcomingRegistrations, setUpcomingRegistrations] = useState<MyAttendanceRegistration[]>(
    [],
  );
  const [pastRegistrations, setPastRegistrations] = useState<MyAttendanceRegistration[]>([]);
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
  const [refreshing, setRefreshing] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);
  const [clientNames, setClientNames] = useState<Record<string, string>>({});
  /** Consumer entitlement for the premium freed-slot alerts tab. */
  const [freedUnlocked, setFreedUnlocked] = useState(false);
  const eventsRequestRef = useRef(0);

  const loadTickets = useCallback(() => {
    if (!user) return Promise.resolve();
    setLoading(true);
    return getMyTickets(user.id, locale).then((tk) => {
      setMyTickets(tk);
      setLoading(false);
      // J4: label Pro bookings with the client they were made for.
      const ids = tk.filter((row: any) => row.client_id).map((row: any) => row.client_id as string);
      if (ids.length > 0) {
        listClients()
          .then((rows) =>
            setClientNames(
              Object.fromEntries(rows.map((c) => [c.id, c.name])) as Record<string, string>,
            ),
          )
          .catch(() => {});
      }
    });
  }, [user, locale]);

  const loadRegistrations = useCallback(() => {
    if (!user) return Promise.resolve();
    return getMyAttendanceRegistrations(locale)
      .then((rows) => {
        const now = Date.now();
        const isUpcoming = (r: MyAttendanceRegistration) =>
          (r.rsvpStatus === 'going' || r.rsvpStatus === 'maybe' || r.rsvpStatus === 'waitlisted') &&
          new Date(r.occurrence.startsAt).getTime() >= now;
        setUpcomingRegistrations(
          rows
            .filter(isUpcoming)
            .sort((a, b) => a.occurrence.startsAt.localeCompare(b.occurrence.startsAt)),
        );
        setPastRegistrations(
          rows
            .filter((r) => !isUpcoming(r))
            .sort((a, b) => b.occurrence.startsAt.localeCompare(a.occurrence.startsAt)),
        );
      })
      .catch(() => {
        setUpcomingRegistrations([]);
        setPastRegistrations([]);
      });
  }, [user, locale]);

  const loadEntitlements = useCallback(() => {
    if (!user) return;
    getAccountSubscription('consumer')
      .then(({ features }) => setFreedUnlocked(features.freed_slots === true))
      .catch(() => {});
  }, [user]);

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
      loadTickets();
      loadRegistrations();
      void loadBrowse();
      loadEntitlements();
    }, [loadTickets, loadRegistrations, loadBrowse, loadEntitlements]),
  );

  // Tabs don't refocus the screen, so reload on switch: tickets here, and the
  // watches list via its `key` (a remount re-runs its focus load).
  function switchTab(next: 'browse' | 'my' | 'watches') {
    setTab(next);
    setRefreshKey((k) => k + 1);
    if (next === 'my') {
      loadTickets();
      loadRegistrations();
    }
  }

  async function handleCancelTicket(ticketId: string) {
    if (!user) return;
    try {
      setMyError(null);
      await cancelTicket(ticketId);
      const tk = await getMyTickets(user.id);
      setMyTickets(tk);
    } catch (e) {
      setMyError(e instanceof Error ? e.message : t('common.error'));
    }
  }

  async function handleCancelRegistration(registrationId: string) {
    try {
      setMyError(null);
      await cancelAttendanceRegistration(registrationId);
      loadRegistrations();
    } catch (e) {
      setMyError(e instanceof Error ? e.message : t('common.error'));
    }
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

  async function handleRefreshMy() {
    setRefreshing(true);
    try {
      await Promise.all([loadTickets(), loadRegistrations()]);
    } finally {
      setRefreshing(false);
    }
  }

  const activeTickets = myTickets.filter((tk) => !isArchivedTicket(tk));
  const archivedTickets = myTickets.filter((tk) => isArchivedTicket(tk));

  type MyItem =
    | { kind: 'ticket'; key: string; ticket: (typeof myTickets)[number] }
    | { kind: 'event'; key: string; registration: MyAttendanceRegistration };

  const shownItems: MyItem[] =
    myView === 'active'
      ? [
          ...upcomingRegistrations.map((r): MyItem => ({
            kind: 'event',
            key: `reg-${r.id}`,
            registration: r,
          })),
          ...activeTickets.map((tk): MyItem => ({
            kind: 'ticket',
            key: `tk-${tk.id}`,
            ticket: tk,
          })),
        ]
      : [
          ...pastRegistrations.map((r): MyItem => ({
            kind: 'event',
            key: `reg-${r.id}`,
            registration: r,
          })),
          ...archivedTickets.map((tk): MyItem => ({
            kind: 'ticket',
            key: `tk-${tk.id}`,
            ticket: tk,
          })),
        ];

  const renderCategoryChip = (cat: (typeof QUEUE_CATEGORIES)[number]) => (
    <PublicLink key={cat.value} href={`${lhref('/browse/', locale)}${cat.value}`} label={t(cat.labelKey)}>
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
      {/* Guests have no tickets or watches: show only the browse feed, and no
          tab row (a lone tab would be dead chrome; the header already offers
          Sign in). */}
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
            <ThemedText>{t('home.myTickets')}</ThemedText>
          </Pressable>
          {/* Subscriber feature: marked with the premium badge (not a
              selected-style outline, which made it look like the active tab). */}
          <PremiumLock locked={!freedUnlocked}>
            <Pressable
              style={[
                styles.tab,
                styles.tabWithMark,
                tab === 'watches' && { backgroundColor: theme.backgroundSelected },
              ]}
              onPress={() => switchTab('watches')}
            >
              <PremiumMark locked={!freedUnlocked} size={15} />
              <ThemedText>{t('freedSlots.myWatches')}</ThemedText>
            </Pressable>
          </PremiumLock>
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

          {feedReady && eventsAvailable && (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.happeningSoon')}</ThemedText>
              <SegmentedControl
                options={FEED_RANGES.map((r) => ({ value: r.value, label: t(r.labelKey) }))}
                value={feedRange}
                onChange={(value) => void switchFeedRange(value as FeedRange)}
              />
              {events.length > 0 ? (
                events.map((event) => (
                  <EventCard
                    key={event.id}
                    occurrence={event}
                    href={`${lhref('/events/', locale)}${event.id}`}
                    locale={locale}
                  />
                ))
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
              {popularEvents.map((event) => (
                <EventCard
                  key={event.id}
                  occurrence={event}
                  href={`${lhref('/events/', locale)}${event.id}`}
                  locale={locale}
                />
              ))}
            </View>
          )}

          {feedReady && (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.bookNearby')}</ThemedText>
              {services.length > 0 ? (
                services.map((service) => (
                  <ServiceCard
                    key={service.id}
                    service={service}
                    href={`${lhref('/queues/', locale)}${service.id}`}
                  />
                ))
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.noServices')}
                </ThemedText>
              )}
            </View>
          )}
        </RefreshableScrollView>
      ) : tab === 'watches' ? (
        <WatchesList key={refreshKey} />
      ) : loading ? (
        <View style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </View>
      ) : (
        <View style={styles.container}>
          <ThemedView style={styles.segmentRow}>
            <Pressable
              style={[
                styles.segment,
                myView === 'active' && { backgroundColor: theme.backgroundSelected },
              ]}
              onPress={() => setMyView('active')}
            >
              <ThemedText type="small">{t('home.activeTickets')}</ThemedText>
            </Pressable>
            <Pressable
              style={[
                styles.segment,
                myView === 'archive' && { backgroundColor: theme.backgroundSelected },
              ]}
              onPress={() => setMyView('archive')}
            >
              <ThemedText type="small">{t('home.archivedTickets')}</ThemedText>
            </Pressable>
          </ThemedView>
          {myError && (
            <ThemedText type="small" style={styles.errorText}>
              {myError}
            </ThemedText>
          )}
          <RefreshableFlatList
            key={`my-${myView}`}
            data={shownItems}
            keyExtractor={(i) => i.key}
            refreshing={refreshing}
            onRefresh={handleRefreshMy}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <View style={styles.center}>
                <ThemedText>
                  {t(myView === 'active' ? 'home.noTickets' : 'home.noArchivedTickets')}
                </ThemedText>
              </View>
            }
            renderItem={({ item }) =>
              item.kind === 'event' ? (
                <Pressable
                  onPress={() =>
                    router.push(`${lhref('/events/')}${item.registration.occurrence.id}` as any)
                  }
                >
                  <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedText type="subtitle">
                      {item.registration.occurrence.queueName}
                    </ThemedText>
                    <ThemedText type="small">
                      {new Date(item.registration.occurrence.startsAt).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {item.registration.occurrence.organizationName}
                    </ThemedText>
                    <ThemedView style={styles.ticketRow}>
                      <ThemedText type="small">
                        {t(`attendance.rsvp.${item.registration.rsvpStatus}`)}
                      </ThemedText>
                      {(item.registration.rsvpStatus === 'going' ||
                        item.registration.rsvpStatus === 'maybe' ||
                        item.registration.rsvpStatus === 'waitlisted') && (
                        <Pressable onPress={() => handleCancelRegistration(item.registration.id)}>
                          <ThemedText type="small" style={{ color: '#b91c1c' }}>
                            {t('attendance.cancelRsvp')}
                          </ThemedText>
                        </Pressable>
                      )}
                    </ThemedView>
                  </ThemedView>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => router.push(`${lhref('/queues/')}${item.ticket.queue_id}` as any)}
                >
                  <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedText type="subtitle">
                      {item.ticket.queue?.name ?? t('queue.unknown')}
                    </ThemedText>
                    {item.ticket.ticket_number && (
                      <ThemedText type="smallBold">{item.ticket.ticket_number}</ThemedText>
                    )}
                    {item.ticket.client_id && clientNames[item.ticket.client_id] && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('book.bookingForName', { name: clientNames[item.ticket.client_id] })}
                      </ThemedText>
                    )}
                    <ThemedText type="small">
                      {t('queue.positionLabel', { position: item.ticket.position ?? '-' })}
                    </ThemedText>
                    <ThemedView style={styles.ticketRow}>
                      <ThemedText type="small">
                        {t(`queue.ticketStatus.${item.ticket.status}`)}
                      </ThemedText>
                      {(item.ticket.status === 'waiting' || item.ticket.status === 'called') && (
                        <Pressable onPress={() => handleCancelTicket(item.ticket.id)}>
                          <ThemedText type="small" style={{ color: '#b91c1c' }}>
                            {t('queue.cancelBooking')}
                          </ThemedText>
                        </Pressable>
                      )}
                    </ThemedView>
                  </ThemedView>
                </Pressable>
              )
            }
          />
        </View>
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
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  tab: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  tabWithMark: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  segmentRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    marginTop: Spacing.three,
  },
  segment: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  errorText: { color: '#b91c1c', paddingHorizontal: Spacing.four },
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
});
