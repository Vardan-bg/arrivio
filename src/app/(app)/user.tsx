import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ArrivioLogo } from '@/components/arrivio-logo';
import { EventCard } from '@/components/event-card';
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
import { listClients } from '@/lib/api/clients';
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
  const [events, setEvents] = useState<DiscoveryOccurrence[]>([]);
  const [eventsAvailable, setEventsAvailable] = useState(false);
  const [services, setServices] = useState<ServiceDiscoverItem[]>([]);
  const [feedRange, setFeedRange] = useState<FeedRange>('today');
  const [feedReady, setFeedReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);
  const [clientNames, setClientNames] = useState<Record<string, string>>({});
  const eventsRequestRef = useRef(0);

  const loadTickets = useCallback(() => {
    if (!user) return;
    setLoading(true);
    getMyTickets(user.id).then((tk) => {
      setMyTickets(tk);
      setLoading(false);
      // J4: label Pro bookings with the client they were made for.
      const ids = tk.filter((row: any) => row.client_id).map((row: any) => row.client_id as string);
      if (ids.length > 0) {
        listClients()
          .then((rows) =>
            setClientNames(Object.fromEntries(rows.map((c) => [c.id, c.name])) as Record<string, string>),
          )
          .catch(() => {});
      }
    });
  }, [user]);

  const loadRegistrations = useCallback(() => {
    getMyAttendanceRegistrations()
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
  }, []);

  const loadEvents = useCallback(async (range: FeedRange) => {
    const window = feedRanges()[range];
    return getOccurrenceFeed({ from: window.from, to: window.to, limit: 30 });
  }, []);

  const loadBrowse = useCallback(async () => {
    const requestId = ++eventsRequestRef.current;
    const [serviceRows, today] = await Promise.all([
      getDiscoverServices(location.latitude, location.longitude, 10).catch(() => []),
      loadEvents('today').catch(() => []),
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
  }, [loadEvents, location.latitude, location.longitude]);

  useFocusEffect(
    useCallback(() => {
      loadTickets();
      loadRegistrations();
      void loadBrowse();
    }, [loadTickets, loadRegistrations, loadBrowse]),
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

  const activeTickets = myTickets.filter((tk) => !isArchivedTicket(tk));
  const archivedTickets = myTickets.filter((tk) => isArchivedTicket(tk));

  type MyItem =
    | { kind: 'ticket'; key: string; ticket: (typeof myTickets)[number] }
    | { kind: 'event'; key: string; registration: MyAttendanceRegistration };

  const shownItems: MyItem[] =
    myView === 'active'
      ? [
          ...upcomingRegistrations.map(
            (r): MyItem => ({ kind: 'event', key: `reg-${r.id}`, registration: r }),
          ),
          ...activeTickets.map(
            (tk): MyItem => ({ kind: 'ticket', key: `tk-${tk.id}`, ticket: tk }),
          ),
        ]
      : [
          ...pastRegistrations.map(
            (r): MyItem => ({ kind: 'event', key: `reg-${r.id}`, registration: r }),
          ),
          ...archivedTickets.map(
            (tk): MyItem => ({ kind: 'ticket', key: `tk-${tk.id}`, ticket: tk }),
          ),
        ];

  return (
    // Top inset is handled by the stack header; adding it again doubled the gap
    // between the header and the tabs on device (web has no inset, so it looked
    // fine there).
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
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
        {/* Subscriber feature: premium-amber outline with the brand mark. */}
        <Pressable
          style={[
            styles.tab,
            styles.watchTab,
            { borderColor: theme.premium },
            tab === 'watches' && { backgroundColor: theme.backgroundSelected },
          ]}
          onPress={() => switchTab('watches')}
        >
          <ArrivioLogo size={16} color={theme.premium} />
          <ThemedText>{t('freedSlots.myWatches')}</ThemedText>
        </Pressable>
      </ThemedView>

      {tab === 'browse' ? (
        <ScrollView
          key="browse-feed"
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {QUEUE_CATEGORIES.map((cat) => (
              <Pressable
                key={cat.value}
                style={[styles.catChip, { borderColor: theme.border }]}
                onPress={() => router.push(`/(app)/user/browse/${cat.value}` as any)}
              >
                <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                <ThemedText type="small">{t(cat.labelKey)}</ThemedText>
              </Pressable>
            ))}
          </ScrollView>

          {feedReady && eventsAvailable && (
            <ThemedView style={styles.section}>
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
                    onPress={() => router.push(`/attendance/${event.id}` as any)}
                  />
                ))
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.noEvents')}
                </ThemedText>
              )}
            </ThemedView>
          )}

          {feedReady && (
            <ThemedView style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{t('home.bookNearby')}</ThemedText>
              {services.length > 0 ? (
                services.map((service) => (
                  <ServiceCard
                    key={service.id}
                    service={service}
                    onPress={() => router.push(`/(app)/user/queues/${service.id}` as any)}
                  />
                ))
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.noServices')}
                </ThemedText>
              )}
            </ThemedView>
          )}
        </ScrollView>
      ) : tab === 'watches' ? (
        <WatchesList key={refreshKey} />
      ) : loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : (
        <ThemedView style={styles.container}>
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
          <FlatList
            key={`my-${myView}`}
            data={shownItems}
            keyExtractor={(i) => i.key}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <ThemedView style={styles.center}>
                <ThemedText>
                  {t(myView === 'active' ? 'home.noTickets' : 'home.noArchivedTickets')}
                </ThemedText>
              </ThemedView>
            }
            renderItem={({ item }) =>
              item.kind === 'event' ? (
                <Pressable
                  onPress={() =>
                    router.push(`/attendance/${item.registration.occurrence.id}` as any)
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
                        <Pressable
                          onPress={() => handleCancelRegistration(item.registration.id)}
                        >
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
                  onPress={() => router.push(`/(app)/user/queues/${item.ticket.queue_id}` as any)}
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
        </ThemedView>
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
  watchTab: { borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  segmentRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    marginTop: Spacing.three,
  },
  segment: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  errorText: { color: '#b91c1c', paddingHorizontal: Spacing.four },
  chipRow: { gap: Spacing.two, paddingVertical: Spacing.one },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
  },
  catDot: { width: 10, height: 10, borderRadius: 5 },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  sectionTitle: { fontWeight: '700' },
});
