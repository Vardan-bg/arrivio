import { lhref } from '@/lib/i18n/href';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Building2, ChevronRight, CreditCard, Link2 } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { StatCard } from '@/components/stat-card';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getMyOrganization } from '@/lib/api/organizations';
import { getMyQueues, getQueuesLiveCounts, type QueueLiveCounts } from '@/lib/api/queues';
import { RequireRole } from '@/lib/guards';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;
type Queue = Tables<'queues'>;

const STATUS_RANK: Record<string, number> = { active: 0, paused: 1, closed: 2 };

function statusColor(status: string, theme: ReturnType<typeof useTheme>) {
  if (status === 'active') return theme.success;
  if (status === 'paused') return theme.warning;
  return theme.textSecondary;
}

export default function OwnerDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile } = useAuth();
  const [org, setOrg] = useState<Organization | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [counts, setCounts] = useState<Record<string, QueueLiveCounts>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [orgData, queuesData] = await Promise.all([
      getMyOrganization(),
      getMyQueues(user.id),
    ]);
    setOrg(orgData);
    setQueues(queuesData);
    if (queuesData.length > 0) {
      setCounts(await getQueuesLiveCounts(queuesData.map((q) => q.id)));
    } else {
      setCounts({});
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      load()
        .catch(() => {})
        .finally(() => setLoading(false));
    }, [user, load])
  );

  const totals = useMemo(() => {
    const active = queues.filter((q) => q.status === 'active').length;
    let waiting = 0;
    let serving = 0;
    for (const q of queues) {
      const c = counts[q.id];
      if (!c) continue;
      waiting += c.waiting;
      serving += c.called + c.inProgress;
    }
    return { active, waiting, serving };
  }, [queues, counts]);

  const orgQueues = useMemo(
    () =>
      queues
        .filter((q) => org && q.organization_id === org.id)
        .sort((a, b) => (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3)),
    [queues, org]
  );
  const directQueues = useMemo(
    () =>
      queues
        .filter((q) => !q.organization_id)
        .sort((a, b) => (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3)),
    [queues]
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load()
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, [load]);

  function renderQueueChip(queue: Queue) {
    const live = counts[queue.id];
    const waitingNow = live?.waiting ?? 0;
    const servingNow = (live?.called ?? 0) + (live?.inProgress ?? 0);
    return (
      <Pressable
        key={queue.id}
        onPress={() => router.push(`${lhref('')}/owner/queues/${queue.id}` as any)}
        accessibilityRole="button"
        style={[styles.chip, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
      >
        <View style={[styles.dot, { backgroundColor: statusColor(queue.status, theme) }]} />
        <ThemedText type="small" numberOfLines={1} style={styles.chipName}>{queue.name}</ThemedText>
        {!queue.organization_id && <Link2 size={13} color={theme.textSecondary} />}
        {queue.is_paid && <CreditCard size={13} color={theme.textSecondary} />}
        {servingNow > 0 && (
          <View style={[styles.chipBadge, { backgroundColor: theme.info }]}>
            <ThemedText style={styles.chipBadgeText}>{servingNow}</ThemedText>
          </View>
        )}
        {waitingNow > 0 && (
          <View style={[styles.chipBadge, { backgroundColor: theme.warning }]}>
            <ThemedText style={styles.chipBadgeText}>{waitingNow}</ThemedText>
          </View>
        )}
      </Pressable>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
        <View style={styles.headerRow}>
          <View style={styles.greetingBlock}>
            <ThemedText type="small" themeColor="textSecondary">{t('home.welcome')}</ThemedText>
            <ThemedText style={styles.greeting}>{profile?.first_name || t('role.owner')}</ThemedText>
          </View>
          <Button title={t('queue.create')} onPress={() => router.push(`${lhref('')}/queues/create` as any)} />
        </View>

        <View style={styles.statsRow}>
          <StatCard
            value={queues.length}
            label={t('home.statsQueues', { count: queues.length })}
            sub={t('home.activeCount', { count: totals.active })}
          />
          <StatCard value={totals.waiting} label={t('home.statsWaiting')} />
          <StatCard value={totals.serving} label={t('home.statsServing')} />
        </View>

        {org ? (
          <Pressable
            onPress={() => router.push(`${lhref('')}/organizations/${org.id}` as any)}
            accessibilityRole="button"
            style={[styles.orgStrip, { borderColor: theme.border }]}
          >
            <Building2 size={18} color={theme.text} />
            <View style={styles.orgStripBody}>
              <ThemedText style={styles.orgName} numberOfLines={1}>{org.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {org.status === 'confirmed'
                  ? [org.address, t('browse.queueCount', { count: orgQueues.length })].filter(Boolean).join(' · ')
                  : t(`org.status.${org.status}`)}
              </ThemedText>
            </View>
            {org.status !== 'confirmed' && (
              <View style={[styles.badge, { borderColor: theme.warning }]}>
                <ThemedText type="small" style={{ color: theme.warning }}>{t('org.statusBadge')}</ThemedText>
              </View>
            )}
            <ChevronRight size={18} color={theme.textSecondary} />
          </Pressable>
        ) : (
          <ThemedView style={[styles.orgStrip, { borderColor: theme.warning }]}>
            <Building2 size={18} color={theme.warning} />
            <View style={styles.orgStripBody}>
              <ThemedText style={styles.orgName}>{t('home.noOrgTitle')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">{t('home.noOrgDesc')}</ThemedText>
            </View>
            <Button title={t('org.create')} variant="secondary" onPress={() => router.push(`${lhref('')}/create-org` as any)} />
          </ThemedView>
        )}

        {org && org.status !== 'confirmed' && (
          <ThemedText type="small" themeColor="textSecondary">{t('home.orgPendingHint')}</ThemedText>
        )}

        {queues.length === 0 ? (
          <ThemedView style={[styles.emptyCard, { borderColor: theme.border }]}>
            <ThemedText>{t('home.noQueues')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">{t('home.noQueuesDesc')}</ThemedText>
            <Button title={t('queue.create')} onPress={() => router.push(`${lhref('')}/queues/create` as any)} />
          </ThemedView>
        ) : (
          <>
            {org && (
              <View style={styles.section}>
                <ThemedText type="smallBold" themeColor="textSecondary">{t('home.sectionOrgQueues')}</ThemedText>
                <View style={styles.chipsRow}>
                  {orgQueues.map(renderQueueChip)}
                </View>
                {orgQueues.length === 0 && (
                  <ThemedText type="small" themeColor="textSecondary">{t('home.noOrgQueues')}</ThemedText>
                )}
              </View>
            )}

            <View style={styles.section}>
              <ThemedText type="smallBold" themeColor="textSecondary">{t('home.sectionDirectQueues')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">{t('home.directHint')}</ThemedText>
              <View style={styles.chipsRow}>
                {directQueues.map(renderQueueChip)}
              </View>
              {directQueues.length === 0 && (
                <ThemedText type="small" themeColor="textSecondary">{t('home.noDirectQueues')}</ThemedText>
              )}
            </View>
          </>
        )}
      </ScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.two, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  greetingBlock: { flexShrink: 1 },
  greeting: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  orgStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  orgStripBody: { flex: 1, gap: Spacing.half },
  orgName: { fontSize: 17, fontWeight: '700', lineHeight: 22 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 999, borderWidth: 1 },
  section: { gap: Spacing.two },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.two, paddingVertical: Spacing.one, borderRadius: 999, borderWidth: 1, maxWidth: '100%' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipName: { maxWidth: 150 },
  chipBadge: { minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 999, alignItems: 'center' },
  chipBadgeText: { color: '#ffffff', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  emptyCard: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two, alignItems: 'flex-start' },
});
