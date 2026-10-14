import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Segmented } from '@/components/segmented';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { RequireRole } from '@/lib/guards';
import { getFreeAnalytics, getPremiumAnalytics, periodLabel } from '@/lib/api/analytics';
import { getOrganizationById } from '@/lib/api/organizations';
import { getAccountSubscription } from '@/lib/api/account';
import type { Tables } from '@/types/database';
import type { FreeAnalytics, PremiumAnalytics, AnalyticsPeriod } from '@/lib/api/analytics';

const PERIODS: AnalyticsPeriod[] = ['24h', '7d', '30d', '90d', '1y', 'all'];

type SectionState = Record<string, boolean>;

export default function AnalyticsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [free, setFree] = useState<FreeAnalytics | null>(null);
  const [premium, setPremium] = useState<PremiumAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<AnalyticsPeriod>('30d');
  const [expanded, setExpanded] = useState<SectionState>({});

  const fetchData = useCallback((orgId: string, p: AnalyticsPeriod, silent = false) => {
    if (!silent) setLoading(true);
    // H4: premium access comes from the account subscription, not the org.
    return Promise.all([
      getOrganizationById(orgId),
      getAccountSubscription('owner'),
    ]).then(([orgData, account]) => {
      setOrg(orgData);
      if (!orgData) { if (!silent) setLoading(false); return; }
      const premiumTier = account.features.analytics_premium === true;
      setIsPremium(premiumTier);
      return Promise.all([
        getFreeAnalytics(orgId, p),
        premiumTier ? getPremiumAnalytics(orgId, p) : Promise.resolve(null),
      ]).then(([f, prem]) => {
        setFree(f);
        setPremium(prem);
        if (!silent) setLoading(false);
      });
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      void fetchData(id, period);
    }, [id, period, fetchData]),
  );

  const { refreshing, onRefresh } = useRefresh(
    useCallback(() => fetchData(id, period, true), [fetchData, id, period]),
  );

  function toggle(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!org || !free) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const p = premium;

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: t('org.analytics') }} />
        <RefreshableScrollView contentContainerStyle={styles.scroll} refreshing={refreshing} onRefresh={onRefresh}>
          {/* Period selector */}
          <Segmented
            options={PERIODS.map((v) => ({ value: v, label: periodLabel(v) }))}
            value={period}
            onChange={(v) => setPeriod(v as AnalyticsPeriod)}
          />

          {/* === OVERVIEW === */}
          <ThemedText type="title" style={{ marginTop: Spacing.two }}>{t('org.analyticsFreeTitle')}</ThemedText>

          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('org.queueSummary')}</ThemedText>
            <ThemedText type="small">{t('org.totalQueues', { count: free.queues.total })}</ThemedText>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">{t('org.activeQueues', { count: free.queues.active })}</ThemedText>
              <ThemedText type="small">{t('org.pausedQueues', { count: free.queues.paused })}</ThemedText>
              <ThemedText type="small">{t('org.closedQueues', { count: free.queues.closed })}</ThemedText>
            </ThemedView>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">{t('org.modeQueue')}: {free.queues.byMode.queue}</ThemedText>
              <ThemedText type="small">{t('org.modeBooking')}: {free.queues.byMode.booking}</ThemedText>
              <ThemedText type="small">{t('org.modeAttendance')}: {free.queues.byMode.attendance}</ThemedText>
            </ThemedView>
          </ThemedView>

          {/* === PREMIUM SECTION === */}
          {isPremium && p ? (
            <>
              <ThemedText type="title" style={{ marginTop: Spacing.four }}>{t('org.analyticsPremiumTitle')}</ThemedText>
              <ThemedText type="small" style={{ marginBottom: Spacing.one }}>{periodLabel(p.period)}</ThemedText>

              {/* Financial summary */}
              <ThemedView style={styles.statsRow}>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.totalRevenue')}</ThemedText>
                  <ThemedText type="subtitle">${p.revenue.total.toFixed(2)}</ThemedText>
                </ThemedView>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.totalFees')}</ThemedText>
                  <ThemedText type="subtitle">${p.revenue.fees.toFixed(2)}</ThemedText>
                </ThemedView>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.netPayout')}</ThemedText>
                  <ThemedText type="subtitle">${p.revenue.netPayout.toFixed(2)}</ThemedText>
                </ThemedView>
              </ThemedView>

              <ThemedView style={styles.statsRow}>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.ticketVolume')}</ThemedText>
                  <ThemedText type="subtitle">{p.ticketVolume}</ThemedText>
                </ThemedView>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.totalRevenue')}</ThemedText>
                  <ThemedText type="subtitle">${p.revenue.total.toFixed(2)}</ThemedText>
                </ThemedView>
              </ThemedView>

              {/* Trend chart */}
              {p.trends.daily.filter((d) => d.tickets > 0 || d.revenue > 0).length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.dailyTrend')} ({periodLabel(p.period)})</ThemedText>
                  {p.trends.daily.filter((d) => d.tickets > 0 || d.revenue > 0).slice(-30).map((d) => (
                    <ThemedView key={d.date} style={styles.trendRow}>
                      <ThemedText type="small">{d.date.length > 7 ? d.date.slice(5) : d.date}</ThemedText>
                      <ThemedView style={{ flex: 1, flexDirection: 'row', gap: Spacing.two, alignItems: 'center', justifyContent: 'flex-end' }}>
                        <ThemedView style={[styles.bar, { width: Math.max(4, d.tickets * 8), backgroundColor: theme.textSecondary }]} />
                        <ThemedText type="small">{d.tickets}</ThemedText>
                        <ThemedText type="small">${d.revenue.toFixed(0)}</ThemedText>
                      </ThemedView>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {/* === PER-QUEUE DETAILS === */}
              <ThemedText type="title" style={{ marginTop: Spacing.four }}>{t('org.busiestQueues')}</ThemedText>

              {p.queueDetails.map((qd) => {
                const key = `q-${qd.id}`;
                const isOpen = expanded[key];
                return (
                  <ThemedView key={qd.id} style={[styles.queueCard, { borderColor: theme.border }]}>
                    <Pressable onPress={() => toggle(key)} style={styles.queueHeader}>
                      <ThemedText type="subtitle">{qd.name}</ThemedText>
                      <ThemedText type="small">{isOpen ? '▲' : '▼'}</ThemedText>
                    </Pressable>

                    <ThemedView style={styles.statRow}>
                      <ThemedText type="small">{t('org.ticketStatusAll', { count: qd.ticketStats.total })}</ThemedText>
                      <ThemedText type="small">
                        {t('org.statusCompleted')}: {qd.performance.completed}/{qd.ticketStats.total} ({qd.performance.completionRate}%)
                      </ThemedText>
                    </ThemedView>
                    <ThemedText type="small">
                      {t('org.queuePerfRow', {
                        completed: qd.performance.completed,
                        total: qd.ticketStats.total,
                        rate: qd.performance.completionRate,
                        noShow: qd.performance.noShowRate,
                      })}
                    </ThemedText>

                    {isOpen && (
                      <ThemedView style={styles.queueDetails}>
                        <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>{t('org.ticketStatus')}</ThemedText>
                        <ThemedView style={styles.ticketGrid}>
                          <ThemedView style={styles.ticketCell}>
                            <ThemedText type="smallBold">{qd.ticketStats.waiting}</ThemedText>
                            <ThemedText type="small">{t('org.statusWaiting')}</ThemedText>
                          </ThemedView>
                          <ThemedView style={styles.ticketCell}>
                            <ThemedText type="smallBold">{qd.ticketStats.called}</ThemedText>
                            <ThemedText type="small">{t('org.statusCalled')}</ThemedText>
                          </ThemedView>
                          <ThemedView style={styles.ticketCell}>
                            <ThemedText type="smallBold">{qd.ticketStats.inProgress}</ThemedText>
                            <ThemedText type="small">{t('org.statusInProgress')}</ThemedText>
                          </ThemedView>
                          <ThemedView style={styles.ticketCell}>
                            <ThemedText type="smallBold">{qd.ticketStats.cancelled}</ThemedText>
                            <ThemedText type="small">{t('org.statusCancelled')}</ThemedText>
                          </ThemedView>
                          <ThemedView style={styles.ticketCell}>
                            <ThemedText type="smallBold">{qd.ticketStats.noShow}</ThemedText>
                            <ThemedText type="small">{t('org.statusNoShow')}</ThemedText>
                          </ThemedView>
                        </ThemedView>

                        {qd.assignments.length > 0 && (
                          <>
                            <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>{t('org.assignmentPopularity')}</ThemedText>
                            {qd.assignments.map((a) => (
                              <ThemedView key={a.id} style={styles.detailRow}>
                                <ThemedText type="small" style={{ flex: 1 }}>{a.name}</ThemedText>
                                <ThemedText type="smallBold">{a.tickets} tickets</ThemedText>
                              </ThemedView>
                            ))}
                          </>
                        )}

                        {qd.operators.length > 0 && (
                          <>
                            <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>{t('org.operatorWorkload')}</ThemedText>
                            {qd.operators.map((op) => (
                              <ThemedView key={op.operatorId} style={styles.detailRow}>
                                <ThemedText type="small" style={{ flex: 1 }}>{op.name}</ThemedText>
                                <ThemedText type="smallBold">{op.ticketsHandled} tickets</ThemedText>
                              </ThemedView>
                            ))}
                          </>
                        )}
                      </ThemedView>
                    )}
                  </ThemedView>
                );
              })}

              {/* Global assignments */}
              {p.globalAssignments.length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">🌐 {t('org.assignmentPopularity')} (Global)</ThemedText>
                  {p.globalAssignments.map((a) => (
                    <ThemedView key={a.id} style={styles.detailRow}>
                      <ThemedText type="small" style={{ flex: 1 }}>{a.name}</ThemedText>
                      <ThemedText type="smallBold">{a.tickets} tickets · {a.operatorCount} ops</ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {/* Categories */}
              {p.categories.filter((c) => c.tickets > 0).length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.categoryUsage')}</ThemedText>
                  {p.categories.filter((c) => c.tickets > 0).map((c) => (
                    <ThemedView key={c.name} style={styles.detailRow}>
                      <ThemedText type="small">{c.name}</ThemedText>
                      <ThemedText type="smallBold">{c.tickets}</ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}
            </>
          ) : null}

          {/* Premium upgrade prompt */}
          {!isPremium && (
            <ThemedView style={[styles.section, { borderColor: theme.border, alignItems: 'center' }]}>
              <ThemedText style={{ textAlign: 'center' }}>{t('org.analyticsPremium')}</ThemedText>
              <Button title={t('org.upgrade')} onPress={() => {}} />
            </ThemedView>
          )}
        </RefreshableScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.two },
  section: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.one,
  },
  queueCard: {
    borderRadius: Spacing.three,
    borderWidth: 1,
    overflow: 'hidden',
  },
  queueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.three,
    paddingBottom: Spacing.two,
  },
  queueDetails: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.one,
  },
  statsRow: { flexDirection: 'row', gap: Spacing.one, justifyContent: 'space-between' },
  statCard: {
    flex: 1,
    padding: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    alignItems: 'center',
    gap: Spacing.half,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  ticketGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one,
    marginTop: Spacing.half,
  },
  ticketCell: {
    width: '30%',
    alignItems: 'center',
    padding: Spacing.one,
    gap: Spacing.half,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.half,
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: 2,
  },
  bar: {
    height: 8,
    borderRadius: 4,
  },
});
