import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ArrivioLogo } from '@/components/arrivio-logo';
import { WatchesList } from '@/components/watches-list';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getMyTickets, cancelTicket } from '@/lib/api/tickets';
import { isArchivedTicket } from '@/lib/ticket-status';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';

export default function UserDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const [myTickets, setMyTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'browse' | 'my' | 'watches'>('browse');
  const [refreshKey, setRefreshKey] = useState(0);
  const [myView, setMyView] = useState<'active' | 'archive'>('active');

  const loadTickets = useCallback(() => {
    if (!user) return;
    setLoading(true);
    getMyTickets(user.id).then((tk) => {
      setMyTickets(tk);
      setLoading(false);
    });
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadTickets();
    }, [loadTickets]),
  );

  // Tabs don't refocus the screen, so reload on switch: tickets here, and the
  // watches list via its `key` (a remount re-runs its focus load).
  function switchTab(next: 'browse' | 'my' | 'watches') {
    setTab(next);
    setRefreshKey((k) => k + 1);
    if (next === 'my') loadTickets();
  }

  async function handleCancelTicket(ticketId: string) {
    if (!user) return;
    await cancelTicket(ticketId);
    const tk = await getMyTickets(user.id);
    setMyTickets(tk);
  }

  const activeTickets = myTickets.filter((tk) => !isArchivedTicket(tk));
  const archivedTickets = myTickets.filter((tk) => isArchivedTicket(tk));
  const shownTickets = myView === 'active' ? activeTickets : archivedTickets;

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
        <FlatList
          key="browse-grid"
          data={QUEUE_CATEGORIES}
          keyExtractor={(c) => c.value}
          numColumns={2}
          columnWrapperStyle={{ gap: Spacing.three }}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Pressable
              style={[styles.categoryCard, { borderColor: theme.border }]}
              onPress={() => router.push(`/(app)/user/browse/${item.value}` as any)}
            >
              <ThemedView style={[styles.categoryDot, { backgroundColor: item.color }]} />
              <ThemedText type="smallBold">{t(item.labelKey)}</ThemedText>
            </Pressable>
          )}
        />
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
          <FlatList
            key={`my-${myView}`}
            data={shownTickets}
            keyExtractor={(i) => i.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <ThemedView style={styles.center}>
                <ThemedText>
                  {t(myView === 'active' ? 'home.noTickets' : 'home.noArchivedTickets')}
                </ThemedText>
              </ThemedView>
            }
            renderItem={({ item }) => (
              <Pressable onPress={() => router.push(`/(app)/user/queues/${item.queue_id}` as any)}>
                <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{item.queue?.name ?? t('queue.unknown')}</ThemedText>
                  {item.ticket_number && (
                    <ThemedText type="smallBold">{item.ticket_number}</ThemedText>
                  )}
                  <ThemedText type="small">
                    {t('queue.positionLabel', { position: item.position ?? '-' })}
                  </ThemedText>
                  <ThemedView style={styles.ticketRow}>
                    <ThemedText type="small">{t(`queue.ticketStatus.${item.status}`)}</ThemedText>
                    {(item.status === 'waiting' || item.status === 'called') && (
                      <Pressable onPress={() => handleCancelTicket(item.id)}>
                        <ThemedText type="small" style={{ color: '#b91c1c' }}>
                          {t('queue.cancelBooking')}
                        </ThemedText>
                      </Pressable>
                    )}
                  </ThemedView>
                </ThemedView>
              </Pressable>
            )}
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
  categoryCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  categoryDot: { width: 28, height: 28, borderRadius: 14 },
});
