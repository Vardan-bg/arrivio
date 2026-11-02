import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Pressable } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Segmented } from '@/components/segmented';
import { Spacing, contentColumn } from '@/constants/theme';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { RequireRole } from '@/lib/guards';
import { lhref } from '@/lib/i18n/href';
import {
  getAccountFreeAnalytics,
  getAccountPremiumAnalytics,
  getFreeAnalytics,
  getPremiumAnalytics,
  periodLabel,
  ratePercent,
} from '@/lib/api/analytics';
import { getOrganizationById } from '@/lib/api/organizations';
import { getAccountSubscription } from '@/lib/api/account';
import type { Tables } from '@/types/database';
import type { FreeAnalytics, PremiumAnalytics, AnalyticsPeriod } from '@/lib/api/analytics';

const PERIODS: AnalyticsPeriod[] = ['24h', '7d', '30d', '90d', '1y', 'all'];

type SectionState = Record<string, boolean>;

/**
 * One report screen for both scopes:
 * - `orgId` set → the organization page's report (its queues only);
 * - `orgId` omitted → the account report (G6), covering every queue the
 *   account owns, including direct-link queues with no organization.
 */
export function AnalyticsReport({
  orgId,
  edges = ['left', 'right', 'bottom'],
}: {
  orgId?: string;
  /** Bottom-tab roots pass left/right so the tab bar owns the bottom inset. */
  edges?: readonly Edge[];
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const bottomInset = useBottomTabsContentInset();
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [free, setFree] = useState<FreeAnalytics | null>(null);
  const [premium, setPremium] = useState<PremiumAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<AnalyticsPeriod>('30d');
  const [expanded, setExpanded] = useState<SectionState>({});

  const fetchData = useCallback(
    async (p: AnalyticsPeriod, silent = false) => {
      if (!silent) setLoading(true);
      try {
        // Premium access comes from the account subscription, not the org.
        const account = await getAccountSubscription('owner');
        const premiumTier = account.features.analytics_premium === true;
        setIsPremium(premiumTier);
        if (orgId) {
          const orgData = await getOrganizationById(orgId);
          setOrg(orgData);
          if (!orgData) return;
        }
        const [f, prem] = await Promise.all([
          orgId ? getFreeAnalytics(orgId, p) : getAccountFreeAnalytics(p),
          premiumTier
            ? orgId
              ? getPremiumAnalytics(orgId, p)
              : getAccountPremiumAnalytics(p)
            : Promise.resolve(null),
        ]);
        setFree(f);
        setPremium(prem);
      } catch {
        // A failed first load is a not-found for the caller (or a transient
        // network error); keep the last good report on a silent refresh.
        if (!silent) {
          setFree(null);
          if (orgId) setOrg(null);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [orgId],
  );

  useFocusEffect(
    useCallback(() => {
      void fetchData(period);
    }, [period, fetchData]),
  );

  const { refreshing, onRefresh } = useRefresh(
    useCallback(() => fetchData(period, true), [fetchData, period]),
  );

  function toggle(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={edges}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if ((orgId && !org) || !free) {
    return (
      <SafeAreaView style={styles.container} edges={edges}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  const p = premium;
  const attendance = p?.attendance ?? null;
  const averageArrival = attendance?.arrival.averageOffsetMinutes ?? null;
  const maxArrival = Math.max(
    1,
    ...(attendance?.arrival.buckets.map((bucket) => bucket.count) ?? []),
  );

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={edges}>
        <Stack.Screen options={{ title: t('org.analytics') }} />
        <RefreshableScrollView
          contentContainerStyle={[
            styles.scroll,
            bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
          ]}
          refreshing={refreshing}
          onRefresh={onRefresh}
        >
          {/* Period selector */}
          <Segmented
            options={PERIODS.map((v) => ({ value: v, label: periodLabel(v) }))}
            value={period}
            onChange={(v) => setPeriod(v as AnalyticsPeriod)}
          />

          {/* === OVERVIEW === */}
          <ThemedText type="title" style={{ marginTop: Spacing.two }}>
            {t('org.analyticsFreeTitle')}
          </ThemedText>
          {!orgId && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('org.analyticsAccountScope')}
            </ThemedText>
          )}

          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('org.queueSummary')}</ThemedText>
            <ThemedText type="small">
              {t('org.totalQueues', { count: free.queues.total })}
            </ThemedText>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">
                {t('org.activeQueues', { count: free.queues.active })}
              </ThemedText>
              <ThemedText type="small">
                {t('org.pausedQueues', { count: free.queues.paused })}
              </ThemedText>
              <ThemedText type="small">
                {t('org.closedQueues', { count: free.queues.closed })}
              </ThemedText>
            </ThemedView>
            <ThemedView style={styles.statRow}>
              <ThemedText type="small">
                {t('org.modeQueue')}: {free.queues.byMode.queue}
              </ThemedText>
              <ThemedText type="small">
                {t('org.modeBooking')}: {free.queues.byMode.booking}
              </ThemedText>
              <ThemedText type="small">
                {t('org.modeAttendance')}: {free.queues.byMode.attendance}
              </ThemedText>
            </ThemedView>
          </ThemedView>

          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('org.ticketStatus')}</ThemedText>
            <ThemedText type="small">
              {t('org.ticketStatusAll', { count: free.tickets.total })}
            </ThemedText>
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

          {free.topQueues.length > 0 && (
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('org.topQueues')}</ThemedText>
              {free.topQueues.map((q) => (
                <ThemedView key={q.id} style={styles.detailRow}>
                  <ThemedText type="small" style={{ flex: 1 }} numberOfLines={1}>
                    {q.name}
                  </ThemedText>
                  <ThemedText type="smallBold">
                    {t('org.ticketCount', { count: q.tickets })}
                  </ThemedText>
                </ThemedView>
              ))}
            </ThemedView>
          )}

          {/* === PREMIUM SECTION === */}
          {isPremium && p ? (
            <>
              <ThemedText type="title" style={{ marginTop: Spacing.four }}>
                {t('org.analyticsPremiumTitle')}
              </ThemedText>
              <ThemedText type="small" style={{ marginBottom: Spacing.one }}>
                {periodLabel(p.period)}
              </ThemedText>

              {attendance && attendance.occurrences > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.attendanceOutcomes')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('org.attendanceOutcomesHelp')}
                  </ThemedText>
                  <ThemedView style={styles.statsRow}>
                    <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                      <ThemedText type="small">{t('org.showUpRate')}</ThemedText>
                      <ThemedText type="subtitle">{ratePercent(attendance.showUpRate)}%</ThemedText>
                    </ThemedView>
                    <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                      <ThemedText type="small">{t('org.waitlistRecovered')}</ThemedText>
                      <ThemedText type="subtitle">{attendance.waitlist.promoted}</ThemedText>
                    </ThemedView>
                    <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                      <ThemedText type="small">{t('org.endedDates')}</ThemedText>
                      <ThemedText type="subtitle">{attendance.occurrences}</ThemedText>
                    </ThemedView>
                  </ThemedView>
                  <ThemedText type="small">
                    {t('org.showUpDetail', {
                      attended: attendance.attended,
                      confirmed: attendance.confirmed,
                      notAttended: attendance.notAttended,
                    })}
                  </ThemedText>
                  <ThemedText type="smallBold">{t('org.waitlistRecovery')}</ThemedText>
                  <ThemedText type="small">
                    {t('org.waitlistRecoveryDetail', {
                      waiting: attendance.waitlist.stillWaiting,
                      rate: ratePercent(attendance.waitlist.recoveryRate),
                      attended: attendance.waitlist.attendedAfterPromotion,
                    })}
                  </ThemedText>

                  <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                    {t('org.arrival')}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('org.arrivalHelp')}
                  </ThemedText>
                  <ThemedView style={styles.statRow}>
                    <ThemedText type="small">
                      {t('org.arrivalEarly')}: {attendance.arrival.early}
                    </ThemedText>
                    <ThemedText type="small">
                      {t('org.arrivalOnTime')}: {attendance.arrival.onTime}
                    </ThemedText>
                    <ThemedText type="small">
                      {t('org.arrivalLate')}: {attendance.arrival.late}
                    </ThemedText>
                  </ThemedView>
                  {averageArrival !== null && (
                    <ThemedText type="small">
                      {averageArrival === 0
                        ? t('org.arrivalAverageAtStart')
                        : t(
                            averageArrival < 0
                              ? 'org.arrivalAverageEarly'
                              : 'org.arrivalAverageLate',
                            {
                              minutes: Math.abs(averageArrival),
                            },
                          )}
                    </ThemedText>
                  )}
                  {attendance.arrival.buckets.map((bucket) => (
                    <ThemedView key={bucket.key} style={styles.trendRow}>
                      <ThemedText type="small" style={styles.arrivalLabel}>
                        {t(`org.arrivalBucket.${bucket.key}`)}
                      </ThemedText>
                      <ThemedView style={[styles.arrivalTrack, { backgroundColor: theme.border }]}>
                        <ThemedView
                          style={[
                            styles.bar,
                            {
                              width: bucket.count
                                ? `${Math.max(2, (bucket.count / maxArrival) * 100)}%`
                                : 0,
                              backgroundColor: theme.primary,
                            },
                          ]}
                        />
                      </ThemedView>
                      <ThemedText type="smallBold">{bucket.count}</ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}

              {attendance && attendance.occurrences === 0 && free.queues.byMode.attendance > 0 && (
                <ThemedView style={[styles.section, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{t('org.attendanceOutcomes')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('org.attendanceOutcomesEmpty')}
                  </ThemedText>
                </ThemedView>
              )}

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
                  <ThemedText type="subtitle">
                    {t('org.dailyTrend')} ({periodLabel(p.period)})
                  </ThemedText>
                  {p.trends.daily
                    .filter((d) => d.tickets > 0 || d.revenue > 0)
                    .slice(-30)
                    .map((d) => (
                      <ThemedView key={d.date} style={styles.trendRow}>
                        <ThemedText type="small">
                          {d.date.length > 7 ? d.date.slice(5) : d.date}
                        </ThemedText>
                        <ThemedView
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            gap: Spacing.two,
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                          }}
                        >
                          <ThemedView
                            style={[
                              styles.bar,
                              {
                                width: Math.max(4, d.tickets * 8),
                                backgroundColor: theme.textSecondary,
                              },
                            ]}
                          />
                          <ThemedText type="small">{d.tickets}</ThemedText>
                          <ThemedText type="small">${d.revenue.toFixed(0)}</ThemedText>
                        </ThemedView>
                      </ThemedView>
                    ))}
                </ThemedView>
              )}

              {/* === PER-QUEUE DETAILS === */}
              <ThemedText type="title" style={{ marginTop: Spacing.four }}>
                {t('org.busiestQueues')}
              </ThemedText>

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
                      <ThemedText type="small">
                        {t('org.ticketStatusAll', { count: qd.ticketStats.total })}
                      </ThemedText>
                      <ThemedText type="small">
                        {t('org.statusCompleted')}: {qd.performance.completed}/
                        {qd.ticketStats.total} ({ratePercent(qd.performance.completionRate)}%)
                      </ThemedText>
                    </ThemedView>
                    <ThemedText type="small">
                      {t('org.queuePerfRow', {
                        completed: qd.performance.completed,
                        total: qd.ticketStats.total,
                        rate: ratePercent(qd.performance.completionRate),
                        noShow: ratePercent(qd.performance.noShowRate),
                      })}
                    </ThemedText>

                    {isOpen && (
                      <ThemedView style={styles.queueDetails}>
                        <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                          {t('org.ticketStatus')}
                        </ThemedText>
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
                            <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                              {t('org.assignmentPopularity')}
                            </ThemedText>
                            {qd.assignments.map((a) => (
                              <ThemedView key={a.id} style={styles.detailRow}>
                                <ThemedText type="small" style={{ flex: 1 }}>
                                  {a.name}
                                </ThemedText>
                                <ThemedText type="smallBold">
                                  {t('org.ticketCount', { count: a.tickets })}
                                </ThemedText>
                              </ThemedView>
                            ))}
                          </>
                        )}

                        {qd.operators.length > 0 && (
                          <>
                            <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                              {t('org.operatorWorkload')}
                            </ThemedText>
                            <ThemedText type="small">
                              {t('operations.room.legacyParticipationHelp')}
                            </ThemedText>
                            {qd.operators.map((op) => (
                              <ThemedView key={op.operatorId} style={styles.detailRow}>
                                <ThemedText type="small" style={{ flex: 1 }}>
                                  {op.name}
                                </ThemedText>
                                <ThemedText type="smallBold">{op.ticketsHandled ?? '—'}</ThemedText>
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
                  <ThemedText type="subtitle">
                    🌐 {t('org.assignmentPopularity')} (Global)
                  </ThemedText>
                  {p.globalAssignments.map((a) => (
                    <ThemedView key={a.id} style={styles.detailRow}>
                      <ThemedText type="small" style={{ flex: 1 }}>
                        {a.name}
                      </ThemedText>
                      <ThemedText type="smallBold">
                        {t('org.ticketCount', { count: a.tickets })} · {a.operatorCount}
                      </ThemedText>
                    </ThemedView>
                  ))}
                </ThemedView>
              )}
            </>
          ) : null}

          {/* Premium upgrade prompt */}
          {!isPremium && (
            <ThemedView
              style={[styles.section, { borderColor: theme.border, alignItems: 'center' }]}
            >
              <ThemedText style={{ textAlign: 'center' }}>{t('org.analyticsPremium')}</ThemedText>
              <Button
                title={t('org.upgrade')}
                onPress={() => router.push(`${lhref('')}/account/subscription?kind=owner` as never)}
              />
            </ThemedView>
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
    gap: Spacing.three,
    padding: Spacing.four,
  },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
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
  arrivalLabel: { width: 132 },
  arrivalTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  bar: {
    height: 8,
    borderRadius: 4,
  },
});
