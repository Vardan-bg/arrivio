import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { RequireRole } from '@/lib/guards';
import { getFreeAnalytics, getPremiumAnalytics } from '@/lib/api/analytics';
import { getOrganizationById } from '@/lib/api/organizations';
import type { Tables } from '@/types/database';
import type { FreeAnalytics, PremiumAnalytics } from '@/lib/api/analytics';

export default function AnalyticsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null);
  const [free, setFree] = useState<FreeAnalytics | null>(null);
  const [premium, setPremium] = useState<PremiumAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      getOrganizationById(id).then((orgData) => {
        setOrg(orgData);
        if (!orgData) { setLoading(false); return; }
        const isPremium = orgData.subscription_tier === 'premium';
        Promise.all([
          getFreeAnalytics(id),
          isPremium ? getPremiumAnalytics(id) : Promise.resolve(null),
        ]).then(([f, p]) => {
          setFree(f);
          setPremium(p);
          setLoading(false);
        });
      });
    }, [id]),
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!org || !free) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const isPremium = org.subscription_tier === 'premium';
  const p = premium; // shorthand

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: t('org.analytics') }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          {/* === FREE SECTION === */}
          <ThemedText type="title">{t('org.analyticsFreeTitle')}</ThemedText>

          {/* Queue Summary */}
          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('org.queueSummary')}</ThemedText>
            <ThemedText type="small">{t('org.totalQueues', { count: free.queues.total })}</ThemedText>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">{t('org.activeQueues', { count: free.queues.active })}</ThemedText>
              <ThemedText type="small">{t('org.pausedQueues', { count: free.queues.paused })}</ThemedText>
              <ThemedText type="small">{t('org.closedQueues', { count: free.queues.closed })}</ThemedText>
            </ThemedView>
            <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>{t('org.modeBreakdown')}</ThemedText>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">{t('org.modeQueue')}: {free.queues.byMode.queue}</ThemedText>
              <ThemedText type="small">{t('org.modeBooking')}: {free.queues.byMode.booking}</ThemedText>
              <ThemedText type="small">{t('org.modeAttendance')}: {free.queues.byMode.attendance}</ThemedText>
            </ThemedView>
          </ThemedView>

          {/* Ticket Status */}
          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('org.ticketStatus')}</ThemedText>
            <ThemedText type="small">{t('org.ticketStatusAll', { count: free.tickets.total })}</ThemedText>
            <ThemedView style={styles.ticketGrid}>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.waiting}</ThemedText>
                <ThemedText type="small">{t('org.statusWaiting')}</ThemedText>
              </ThemedView>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.called}</ThemedText>
                <ThemedText type="small">{t('org.statusCalled')}</ThemedText>
              </ThemedView>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.inProgress}</ThemedText>
                <ThemedText type="small">{t('org.statusInProgress')}</ThemedText>
              </ThemedView>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.completed}</ThemedText>
                <ThemedText type="small">{t('org.statusCompleted')}</ThemedText>
              </ThemedView>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.cancelled}</ThemedText>
                <ThemedText type="small">{t('org.statusCancelled')}</ThemedText>
              </ThemedView>
              <ThemedView style={styles.ticketCell}>
                <ThemedText type="smallBold">{free.tickets.noShow}</ThemedText>
                <ThemedText type="small">{t('org.statusNoShow')}</ThemedText>
              </ThemedView>
            </ThemedView>
          </ThemedView>

          {/* Top Queues */}
          {free.topQueues.length > 0 && (
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('org.topQueues')}</ThemedText>
              {free.topQueues.map((q, i) => (
                <ThemedView key={q.id} style={styles.topQueueRow}>
                  <ThemedText type="small">{i + 1}. {q.name}</ThemedText>
                  <ThemedText type="smallBold">{q.tickets}</ThemedText>
                </ThemedView>
              ))}
            </ThemedView>
          )}

          {/* === PREMIUM SECTION === */}
          {isPremium && p ? (
            <>
              <ThemedText type="title" style={{ marginTop: Spacing.four }}>{t('org.analyticsPremiumTitle')}</ThemedText>

              {/* Financial Stats */}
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

              {/* Period cards */}
              <ThemedView style={styles.statsRow}>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.last7Days')}</ThemedText>
                  <ThemedText type="smallBold">{t('org.ticketVolume')}: {p.trends.last7.tickets}</ThemedText>
                  <ThemedText type="smallBold">{t('org.revenue')}: ${p.trends.last7.amount.toFixed(2)}</ThemedText>
                </ThemedView>
                <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="small">{t('org.last30Days')}</ThemedText>
                  <ThemedText type="smallBold">{t('org.ticketVolume')}: {p.trends.last30.tickets}</ThemedText>
                  <ThemedText type="smallBold">{t('org.revenue')}: ${p.trends.last30.amount.toFixed(2)}</ThemedText>
                </ThemedView>
              </ThemedView>

              {/* Daily Trend */}
              {p.trends.daily.length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.dailyTrend')}</ThemedText>
                  {p.trends.daily.filter((d) => d.tickets > 0 || d.revenue > 0).slice(-14).map((d) => (
                    <ThemedView key={d.date} style={styles.trendRow}>
                      <ThemedText type="small">{d.date.slice(5)}</ThemedText>
                      <ThemedView style={{ flex: 1, flexDirection: 'row', gap: Spacing.two, alignItems: 'center', justifyContent: 'flex-end' }}>
                        <ThemedView style={[styles.bar, { width: Math.max(4, d.tickets * 8), backgroundColor: theme.textSecondary }]} />
                        <ThemedText type="small">{d.tickets}</ThemedText>
                        <ThemedText type="small">${d.revenue.toFixed(0)}</ThemedText>
                      </ThemedView>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {/* Check-in + Avg Times */}
              <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{t('org.checkInRate')}</ThemedText>
                {p.operations.completedTotal > 0 ? (
                  <>
                    <ThemedText type="small">
                      {t('org.checkInDetail', {
                        checked: p.operations.completedWithCheckIn,
                        total: p.operations.completedTotal,
                        rate: ((p.operations.checkInRate ?? 0) * 100).toFixed(0),
                      })}
                    </ThemedText>
                    {p.operations.avgBookingToCheckinMin !== null && (
                      <ThemedText type="small">{t('org.avgBookingToCheckin', { min: p.operations.avgBookingToCheckinMin })}</ThemedText>
                    )}
                    {p.operations.avgCheckinToServiceMin !== null && (
                      <ThemedText type="small">{t('org.avgCheckinToService', { min: p.operations.avgCheckinToServiceMin })}</ThemedText>
                    )}
                  </>
                ) : (
                  <ThemedText type="small">{t('org.analyticsNoData')}</ThemedText>
                )}
              </ThemedView>

              {/* Service/Assignment Popularity */}
              {p.assignments.length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.assignmentPopularity')}</ThemedText>
                  {p.assignments.slice(0, 5).filter((a) => a.tickets > 0).map((a) => (
                    <ThemedView key={a.id} style={styles.topQueueRow}>
                      <ThemedText type="small">{a.name} ({a.queueName})</ThemedText>
                      <ThemedText type="smallBold">{a.tickets} ({a.operatorCount} ops)</ThemedText>
                    </ThemedView>
                  ))}
                  {p.assignments.filter((a) => a.tickets === 0).length > 0 && (
                    <>
                      <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>{t('org.unusedAssignments')}</ThemedText>
                      {p.assignments.filter((a) => a.tickets === 0).map((a) => (
                        <ThemedText key={a.id} type="small">{a.name} ({a.queueName})</ThemedText>
                      ))}
                    </>
                  )}
                </ThemedView>
              )}

              {/* Operator Workload */}
              {p.operators.length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.operatorWorkload')}</ThemedText>
                  {p.operators.map((op) => (
                    <ThemedView key={op.operatorId} style={styles.topQueueRow}>
                      <ThemedView style={{ flex: 1 }}>
                        <ThemedText type="smallBold">{op.name}</ThemedText>
                        <ThemedText type="small">{op.queueNames.join(', ')}</ThemedText>
                      </ThemedView>
                      <ThemedText type="small">{op.ticketsHandled} tickets</ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {/* Queue Performance */}
              {p.queuePerformance.length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.queuePerformance')}</ThemedText>
                  {p.queuePerformance.map((qp) => (
                    <ThemedView key={qp.id} style={styles.topQueueRow}>
                      <ThemedText type="smallBold">{qp.name}</ThemedText>
                      <ThemedText type="small">
                        {t('org.queuePerfRow', { completed: qp.completed, total: qp.total, rate: qp.completionRate, noShow: qp.noShowRate })}
                      </ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {/* Category Usage */}
              {p.categories.filter((c) => c.tickets > 0).length > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.categoryUsage')}</ThemedText>
                  {p.categories.filter((c) => c.tickets > 0).map((c) => (
                    <ThemedView key={c.name} style={styles.topQueueRow}>
                      <ThemedText type="small">{c.name}</ThemedText>
                      <ThemedText type="smallBold">{c.tickets}</ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}
            </>
          ) : null}

          {/* Premium upgrade prompt (visible on free) */}
          {!isPremium && (
            <ThemedView style={[styles.section, { borderColor: theme.border, alignItems: 'center' }]}>
              <ThemedText style={{ textAlign: 'center' }}>{t('org.analyticsPremium')}</ThemedText>
              <Button title={t('org.upgrade')} onPress={() => {}} />
            </ThemedView>
          )}
        </ScrollView>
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
    marginTop: Spacing.one,
  },
  ticketCell: {
    width: '30%',
    alignItems: 'center',
    padding: Spacing.one,
    gap: Spacing.half,
  },
  topQueueRow: {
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
