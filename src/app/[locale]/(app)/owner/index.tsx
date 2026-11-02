import { lhref } from '@/lib/i18n/href';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Building2, ChevronDown, ChevronRight, CreditCard, Info, Link2 } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { StatCard } from '@/components/stat-card';
import { SubscriptionPromoBanner } from '@/components/subscription-promo-banner';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getMyOrganization } from '@/lib/api/organizations';
import { getMyQueues, getQueuesLiveCounts, type QueueLiveCounts } from '@/lib/api/queues';
import { RequireRole } from '@/lib/guards';
import type { Organization, Queue } from '@/types/entities';

const STATUS_RANK: Record<string, number> = { active: 0, paused: 1, closed: 2 };

function statusColor(status: string, theme: ReturnType<typeof useTheme>) {
  if (status === 'active') return theme.success;
  if (status === 'paused') return theme.warning;
  return theme.textSecondary;
}

/**
 * One queue tile. Grows to fill the row (up to `maxWidth`) so long names show
 * without the old fixed 150px cap, with the live indicators pinned right.
 */
function QueueChip({
  queue,
  live,
  onPress,
}: {
  queue: Queue;
  live?: QueueLiveCounts;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const waiting = live?.waiting ?? 0;
  const serving = (live?.called ?? 0) + (live?.inProgress ?? 0);
  const statusLabel = t(`queue.statusName.${queue.status}`);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[queue.name, statusLabel].filter(Boolean).join(', ')}
      style={[styles.chip, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
    >
      <View style={[styles.dot, { backgroundColor: statusColor(queue.status, theme) }]} />
      <ThemedText type="small" numberOfLines={1} style={styles.chipName}>
        {queue.name}
      </ThemedText>
      <View style={styles.chipMeta}>
        {!queue.organization_id && <Link2 size={13} color={theme.textSecondary} />}
        {queue.is_paid && <CreditCard size={13} color={theme.textSecondary} />}
        {serving > 0 && (
          <View style={[styles.chipBadge, { backgroundColor: theme.info }]}>
            <ThemedText style={styles.chipBadgeText}>{serving}</ThemedText>
          </View>
        )}
        {waiting > 0 && (
          <View style={[styles.chipBadge, { backgroundColor: theme.warning }]}>
            <ThemedText style={styles.chipBadgeText}>{waiting}</ThemedText>
          </View>
        )}
      </View>
    </Pressable>
  );
}

/** Collapsible key for the chip indicators (status, link, paid, live counts). */
function ChipLegend({ serving, waiting }: { serving: number; waiting: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const legendDot = (color: string) => (
    <View style={[styles.dot, { backgroundColor: color }]} />
  );
  const legendBadge = (color: string, sample: string) => (
    <View style={[styles.chipBadge, { backgroundColor: color }]}>
      <ThemedText style={styles.chipBadgeText}>{sample}</ThemedText>
    </View>
  );

  return (
    <View style={[styles.legend, { borderColor: theme.border }]}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.legendHead}
      >
        <Info size={15} color={theme.textSecondary} />
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.legendHeadText}>
          {t('home.legendHint')}
        </ThemedText>
        <ChevronDown
          size={16}
          color={theme.textSecondary}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      {open && (
        <View style={styles.legendItems}>
          <View style={styles.legendItem}>
            {legendDot(theme.success)}
            <ThemedText type="small" themeColor="textSecondary">{t('queue.statusName.active')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendDot(theme.warning)}
            <ThemedText type="small" themeColor="textSecondary">{t('queue.statusName.paused')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendDot(theme.textSecondary)}
            <ThemedText type="small" themeColor="textSecondary">{t('queue.statusName.closed')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            <Link2 size={13} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary">{t('home.legendDirect')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            <CreditCard size={13} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary">{t('home.legendPaid')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendBadge(theme.info, String(serving))}
            <ThemedText type="small" themeColor="textSecondary">{t('home.legendServing')}</ThemedText>
          </View>
          <View style={styles.legendItem}>
            {legendBadge(theme.warning, String(waiting))}
            <ThemedText type="small" themeColor="textSecondary">{t('home.legendWaiting')}</ThemedText>
          </View>
        </View>
      )}
    </View>
  );
}

function SectionHead({ label, count }: { label: string; count: number }) {
  const theme = useTheme();
  return (
    <View style={styles.sectionHead}>
      <ThemedText type="smallBold" themeColor="textSecondary">{label}</ThemedText>
      <View style={[styles.sectionCount, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.sectionCountText}>
          {count}
        </ThemedText>
      </View>
    </View>
  );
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

  const openQueue = useCallback((id: string) => {
    router.push(`${lhref('')}/owner/queues/${id}` as any);
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load()
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, [load]);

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
        <RefreshableScrollView
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={onRefresh}
        >
        <SubscriptionPromoBanner kind="owner" />

        <View style={styles.headerRow}>
          <View style={styles.greetingBlock}>
            <ThemedText type="small" themeColor="textSecondary">{t('home.welcome')}</ThemedText>
            <ThemedText style={styles.greeting}>{profile?.first_name || t('role.owner')}</ThemedText>
          </View>
          <View style={styles.headerActions}>
            {queues.length > 0 && (
              <Button
                title={t('org.analytics')}
                variant="secondary"
                onPress={() => router.push(`${lhref('')}/owner/analytics` as any)}
              />
            )}
            <Button
              title={t('webhooks.title')}
              variant="secondary"
              onPress={() => router.push(`${lhref('')}/owner/webhooks` as any)}
            />
            <Button title={t('queue.create')} onPress={() => router.push(`${lhref('')}/queues/create` as any)} />
          </View>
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

        {org && (
          <Pressable
            onPress={() => router.push(`${lhref('')}/organizations/${org.id}` as any)}
            accessibilityRole="button"
            style={[styles.orgStrip, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}
          >
            <Building2 size={18} color={theme.text} />
            <View style={styles.orgStripBody}>
              <ThemedText style={styles.orgName} numberOfLines={1}>{org.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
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
            <ChipLegend serving={totals.serving} waiting={totals.waiting} />

            {org && (
              <View style={styles.section}>
                <SectionHead label={t('home.sectionOrgQueues')} count={orgQueues.length} />
                <View style={styles.chipsRow}>
                  {orgQueues.map((q) => (
                    <QueueChip key={q.id} queue={q} live={counts[q.id]} onPress={() => openQueue(q.id)} />
                  ))}
                </View>
                {orgQueues.length === 0 && (
                  <ThemedText type="small" themeColor="textSecondary">{t('home.noOrgQueues')}</ThemedText>
                )}
              </View>
            )}

            <View style={styles.section}>
              <SectionHead label={t('home.sectionDirectQueues')} count={directQueues.length} />
              <ThemedText type="small" themeColor="textSecondary">{t('home.directHint')}</ThemedText>
              <View style={styles.chipsRow}>
                {directQueues.map((q) => (
                  <QueueChip key={q.id} queue={q} live={counts[q.id]} onPress={() => openQueue(q.id)} />
                ))}
              </View>
              {directQueues.length === 0 && (
                <ThemedText type="small" themeColor="textSecondary">{t('home.noDirectQueues')}</ThemedText>
              )}
            </View>
          </>
        )}
      </RefreshableScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.two, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  greetingBlock: { flexShrink: 1, gap: Spacing.half },
  greeting: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  orgStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  orgStripBody: { flex: 1, gap: Spacing.half },
  orgName: { fontSize: 17, fontWeight: '700', lineHeight: 22 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 999, borderWidth: 1 },
  legend: { borderRadius: Spacing.three, borderWidth: 1, overflow: 'hidden' },
  legendHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  legendHeadText: { flex: 1 },
  legendItems: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.three, rowGap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  section: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sectionCount: { minWidth: 22, paddingHorizontal: Spacing.one, paddingVertical: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  sectionCountText: { fontSize: 12, lineHeight: 16 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: 999, borderWidth: 1, flexGrow: 1, flexBasis: 190, maxWidth: 400 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipName: { flexShrink: 1 },
  chipMeta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, marginLeft: 'auto' },
  chipBadge: { minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 999, alignItems: 'center' },
  chipBadgeText: { color: '#ffffff', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  emptyCard: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two, alignItems: 'flex-start' },
});
