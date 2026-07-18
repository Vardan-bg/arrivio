import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { getActiveQueues } from '@/lib/api/queues';
import { getMyTickets } from '@/lib/api/tickets';
import type { Tables } from '@/types/database';

type Queue = Tables<'queues'>;

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
};

export default function UserDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, availableRoles, switchView, signOut, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [queues, setQueues] = useState<Queue[]>([]);

  const switchableRoles = useMemo(() => availableRoles.filter((r) => r !== 'operator'), [availableRoles]);
  const [myTickets, setMyTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'browse' | 'my'>('browse');

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoading(true);
      Promise.all([
        getActiveQueues(),
        getMyTickets(user.id),
      ]).then(([q, t]) => { setQueues(q); setMyTickets(t); setLoading(false); });
    }, [user])
  );

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(DASHBOARDS[r] as any);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.header}>
        <ThemedView style={styles.headerRow}>
          <ThemedText type="title">{t('common.appName')}</ThemedText>
          <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            <Pressable onPress={() => { signOut(); router.replace('/sign-in'); }}>
              <ThemedText style={{ color: 'red' }}>{t('auth.signOut')}</ThemedText>
            </Pressable>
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
          data={queues}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<ThemedView style={styles.center}><ThemedText>{t('home.noQueues')}</ThemedText></ThemedView>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/(app)/user/queues/${item.id}` as any)}>
              <ThemedView type="backgroundElement" style={styles.card}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.description && <ThemedText>{item.description}</ThemedText>}
                <ThemedText type="small">{t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}</ThemedText>
              </ThemedView>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={myTickets}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<ThemedView style={styles.center}><ThemedText>{t('home.noTickets')}</ThemedText></ThemedView>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/(app)/user/queues/${item.queue_id}` as any)}>
              <ThemedView type="backgroundElement" style={styles.card}>
                <ThemedText type="subtitle">{item.queue?.name ?? t('queue.unknown')}</ThemedText>
                <ThemedText type="small">{t('queue.positionLabel', { position: item.position ?? '-' })}</ThemedText>
                <ThemedText type="small">{t(`queue.ticketStatus.${item.status}`)}</ThemedText>
              </ThemedView>
            </Pressable>
          )}
        />
      )}

      <Pressable style={styles.signOutBtn} onPress={signOut}>
        <ThemedText style={styles.btnText}>{t('auth.signOut')}</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  header: { padding: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.one },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  tabRow: { flexDirection: 'row', paddingHorizontal: Spacing.four, gap: Spacing.two, marginTop: Spacing.two },
  tab: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16 },
  btnText: { color: '#fff', fontWeight: '600' },
  signOutBtn: { margin: Spacing.four, backgroundColor: '#666', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
});
