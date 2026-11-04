import { lhref } from '@/lib/i18n/href';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Building2, ChevronRight } from '@/components/icons';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { OwnerQueueSections } from '@/components/owner-queues';
import { RefreshableScrollView } from '@/components/refreshable';
import { StatCard } from '@/components/stat-card';
import { SubscriptionPromoBanner } from '@/components/subscription-promo-banner';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useOwnerQueues } from '@/hooks/use-owner-queues';
import { RequireRole } from '@/lib/guards';

export default function OwnerDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile } = useAuth();
  const bottomInset = useBottomTabsContentInset();
  const { org, queues, counts, operatorQueueIds, loading, refreshing, refresh } = useOwnerQueues();

  const orgQueueCount = useMemo(
    () => (org ? queues.filter((q) => q.organization_id === org.id).length : 0),
    [org, queues],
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

  const openQueue = useCallback((id: string) => {
    router.push(`${lhref('')}/owner/queues/${id}` as any);
  }, []);

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <RefreshableScrollView
          contentContainerStyle={[
            styles.list,
            bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
          ]}
          refreshing={refreshing}
          onRefresh={refresh}
        >
          <SubscriptionPromoBanner kind="owner" />

          <View style={styles.headerRow}>
            <View style={styles.greetingBlock}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('home.welcome')}
              </ThemedText>
              <ThemedText style={styles.greeting}>
                {profile?.first_name || t('role.owner')}
              </ThemedText>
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
              <Button
                title={t('queue.create')}
                onPress={() => router.push(`${lhref('')}/queues/create` as any)}
              />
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
              style={[
                styles.orgStrip,
                { borderColor: theme.border, backgroundColor: theme.backgroundElement },
              ]}
            >
              <Building2 size={18} color={theme.text} />
              <View style={styles.orgStripBody}>
                <ThemedText style={styles.orgName} numberOfLines={1}>
                  {org.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                  {org.status === 'confirmed'
                    ? [org.address, t('browse.queueCount', { count: orgQueueCount })]
                        .filter(Boolean)
                        .join(' · ')
                    : t(`org.status.${org.status}`)}
                </ThemedText>
              </View>
              {org.status !== 'confirmed' && (
                <View style={[styles.badge, { borderColor: theme.warning }]}>
                  <ThemedText type="small" style={{ color: theme.warning }}>
                    {t('org.statusBadge')}
                  </ThemedText>
                </View>
              )}
              <ChevronRight size={18} color={theme.textSecondary} />
            </Pressable>
          )}

          {org && org.status !== 'confirmed' && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.orgPendingHint')}
            </ThemedText>
          )}

          {queues.length === 0 ? (
            <ThemedView style={[styles.emptyCard, { borderColor: theme.border }]}>
              <ThemedText>{t('home.noQueues')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('home.noQueuesDesc')}
              </ThemedText>
              <Button
                title={t('launch.how')}
                variant="secondary"
                onPress={() => router.push(lhref('/how-it-works') as never)}
              />
              <Button
                title={t('queue.create')}
                onPress={() => router.push(`${lhref('')}/queues/create` as any)}
              />
            </ThemedView>
          ) : (
            <OwnerQueueSections
              org={org}
              queues={queues}
              counts={counts}
              operatorQueueIds={operatorQueueIds}
              onOpenQueue={openQueue}
            />
          )}
        </RefreshableScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
  },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    flexShrink: 1,
    maxWidth: '100%',
    gap: Spacing.two,
  },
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
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
});
