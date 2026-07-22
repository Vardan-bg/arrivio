import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { useLocation } from '@/contexts/location';
import { getMyTickets, cancelTicket } from '@/lib/api/tickets';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import { COUNTRIES } from '@/lib/constants/countries';

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
  monitor: '/(app)/user',
};

export default function UserDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, availableRoles, switchView, signOut, activeView } = useAuth();
  const { location, locating, setManualLocation, detectLocation } = useLocation();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [pickCountry, setPickCountry] = useState<string | null>(null);

  const switchableRoles = useMemo(() => availableRoles.filter((r) => r !== 'operator'), [availableRoles]);
  const [myTickets, setMyTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'browse' | 'my'>('browse');

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoading(true);
      getMyTickets(user.id).then((tk) => { setMyTickets(tk); setLoading(false); });
    }, [user])
  );

  async function handleCancelTicket(ticketId: string) {
    if (!user) return;
    await cancelTicket(ticketId);
    const tk = await getMyTickets(user.id);
    setMyTickets(tk);
  }

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(DASHBOARDS[r] as any);
  }

  const selectedCountry = COUNTRIES.find((c) => c.name === pickCountry) ?? null;

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.header}>
        <ThemedView style={styles.headerRow}>
          <Pressable
            style={[styles.locationChip, { borderColor: theme.border }]}
            onPress={() => { setPickCountry(location.country); setShowLocationPicker(true); }}
          >
            <ThemedText type="smallBold">
              {locating ? t('common.loading') : `${location.country}/${location.city}`} ▽
            </ThemedText>
          </Pressable>
          <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            {switchableRoles.length > 1 && (
              <Pressable style={styles.roleBadge} onPress={() => setShowSwitcher(!showSwitcher)}>
                <ThemedText style={styles.roleBadgeText}>{t('role.user')} ▽</ThemedText>
              </Pressable>
            )}
          </ThemedView>
        </ThemedView>
        <ThemedText>{t('home.welcome')}{profile?.first_name ? `, ${profile.first_name}` : ''}!</ThemedText>

        {showSwitcher && switchableRoles.length > 1 && (
          <ThemedView type="backgroundSelected" style={styles.switcher}>
            {switchableRoles.map((r) => (
              <Pressable
                key={r}
                style={[styles.switcherItem, r === activeView && { backgroundColor: theme.backgroundSelected }]}
                onPress={() => handleSwitch(r)}
              >
                <ThemedText>{t(`role.${r}`)}{r === activeView ? ' ✓' : ''}</ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        )}
      </ThemedView>

      <ThemedView style={styles.tabRow}>
        <Pressable style={[styles.tab, tab === 'browse' && { backgroundColor: theme.backgroundSelected }]} onPress={() => setTab('browse')}>
          <ThemedText>{t('home.browse')}</ThemedText>
        </Pressable>
        <Pressable style={[styles.tab, tab === 'my' && { backgroundColor: theme.backgroundSelected }]} onPress={() => setTab('my')}>
          <ThemedText>{t('home.myTickets')}</ThemedText>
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
      ) : loading ? (
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      ) : (
        <FlatList
          key="my-tickets"
          data={myTickets}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<ThemedView style={styles.center}><ThemedText>{t('home.noTickets')}</ThemedText></ThemedView>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/(app)/user/queues/${item.queue_id}` as any)}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.queue?.name ?? t('queue.unknown')}</ThemedText>
                {item.ticket_number && <ThemedText type="smallBold">{item.ticket_number}</ThemedText>}
                <ThemedText type="small">{t('queue.positionLabel', { position: item.position ?? '-' })}</ThemedText>
                <ThemedView style={styles.ticketRow}>
                  <ThemedText type="small">{t(`queue.ticketStatus.${item.status}`)}</ThemedText>
                  {(item.status === 'waiting' || item.status === 'called') && (
                    <Pressable onPress={() => handleCancelTicket(item.id)}>
                      <ThemedText type="small" style={{ color: '#b91c1c' }}>{t('queue.cancelBooking')}</ThemedText>
                    </Pressable>
                  )}
                </ThemedView>
              </ThemedView>
            </Pressable>
          )}
        />
      )}

      <Button title={t('auth.signOut')} variant="secondary" fullWidth style={{ margin: Spacing.four }} onPress={() => signOut('/(auth)/sign-in')} />

      <Modal visible={showLocationPicker} transparent animationType="fade" onRequestClose={() => setShowLocationPicker(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowLocationPicker(false)}>
          <Pressable onPress={(e) => e.stopPropagation()}>
            <ThemedView type="backgroundElement" style={styles.modalSheet}>
              <ThemedText type="subtitle">{t('location.choose')}</ThemedText>
              <Button title={t('location.useGps')} variant="secondary" onPress={() => { detectLocation(); setShowLocationPicker(false); }} />
              <ScrollView style={{ maxHeight: 300 }}>
                {(selectedCountry ? selectedCountry.cities : COUNTRIES.map((c) => c.name)).map((name) => (
                  <Pressable
                    key={name}
                    style={styles.modalOption}
                    onPress={() => {
                      if (selectedCountry) {
                        setManualLocation(selectedCountry.name, name);
                        setShowLocationPicker(false);
                        setPickCountry(null);
                      } else {
                        setPickCountry(name);
                      }
                    }}
                  >
                    <ThemedText>{name}</ThemedText>
                  </Pressable>
                ))}
              </ScrollView>
              {selectedCountry && (
                <Button title={t('common.back')} variant="ghost" onPress={() => setPickCountry(null)} />
              )}
            </ThemedView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  header: { padding: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.one },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  locationChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
  },
  roleBadge: {
    backgroundColor: '#444',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 16,
  },
  roleBadgeText: { color: '#fff', fontSize: 13 },
  switcher: { padding: Spacing.two, borderRadius: 8, gap: Spacing.one },
  switcherItem: { padding: Spacing.two, borderRadius: 6 },
  list: { padding: Spacing.four, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tabRow: { flexDirection: 'row', paddingHorizontal: Spacing.four, gap: Spacing.two, marginTop: Spacing.two },
  tab: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  categoryCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  categoryDot: { width: 28, height: 28, borderRadius: 14 },
  modalOverlay: { flex: 1, justifyContent: 'center', padding: Spacing.four, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: { borderRadius: 12, padding: Spacing.three, gap: Spacing.two },
  modalOption: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one },
});
