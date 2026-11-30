import { AdminServiceMonitoring } from '@/components/admin-service-monitoring';
import { lhref } from '@/lib/i18n/href';
import { signInHref } from '@/lib/auth-redirect';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useFocusEffect, usePathname, router } from 'expo-router';

import { AdminUserCountryTags } from '@/components/admin-user-country-tags';
import { AdminUserPaymentDetails } from '@/components/admin-user-payment-details';
import { AdminPromotions } from '@/components/admin-promotions';
import { AdminPricing } from '@/components/admin-pricing';
import { AdminEditorial } from '@/components/admin-editorial';
import { AdminSupportBots } from '@/components/admin-support-bots';
import { AdminAiSettings } from '@/components/admin-ai-settings';
import { BarChart } from '@/components/bar-chart';
import { Button } from '@/components/button';
import { AdminWorkspace, type AdminSection } from '@/components/admin-workspace';
import AdminSearchTools from '@/components/admin-search-tools';
import { AdminLanguageManager } from '@/components/admin-language-manager';
import { AdminDiscoveryPanel } from '@/components/admin-discovery-panel';
import AdminOrgsScreen from '@/components/admin-org-review';
import { adminSectionPath } from '@/lib/admin-routes';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import {
  getAdminDashboard,
  getAdminHealth,
  getAdminQueues,
  getAdminUsers,
  type AdminDashboard,
  type AdminHealthReport,
  type AdminQueueRow,
  type AdminUserRow,
} from '@/lib/api/admin';

type MetricKey = 'users' | 'orgs' | 'queues' | 'bookings' | 'rsvps';
type QueueStatusFilter = '' | 'active' | 'paused' | 'closed';

const PAGE_SIZE = 20;
const METRICS: MetricKey[] = ['users', 'orgs', 'queues', 'bookings', 'rsvps'];
const QUEUE_FILTERS: QueueStatusFilter[] = ['', 'active', 'paused', 'closed'];

export default function PlatformAdminPage({ section: tab }: { section: AdminSection }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const compact = useWindowDimensions().width < 600;
  const { profile, user, isLoading } = useAuth();
  const pathname = usePathname();

  function setTab(next: AdminSection) {
    router.navigate(lhref(adminSectionPath(next), pathname.split('/')[1]) as never);
  }
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [health, setHealth] = useState<AdminHealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState(false);
  const [metric, setMetric] = useState<MetricKey>('users');

  const [userSearch, setUserSearch] = useState('');
  const [debouncedUserSearch, setDebouncedUserSearch] = useState('');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userPage, setUserPage] = useState(0);

  const [queueStatus, setQueueStatus] = useState<QueueStatusFilter>('');
  const [queueSearch, setQueueSearch] = useState('');
  const [debouncedQueueSearch, setDebouncedQueueSearch] = useState('');
  const [queues, setQueues] = useState<AdminQueueRow[]>([]);
  const [queuesTotal, setQueuesTotal] = useState(0);
  const [queuePage, setQueuePage] = useState(0);

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedUserSearch(userSearch.trim());
      setUserPage(0);
    }, 300);
    return () => clearTimeout(id);
  }, [userSearch]);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedQueueSearch(queueSearch.trim());
      setQueuePage(0);
    }, 300);
    return () => clearTimeout(id);
  }, [queueSearch]);

  const loadDashboard = useCallback(async () => {
    try {
      setDashboard(await getAdminDashboard(30));
    } catch {
      setDashboard(null);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(false);
    try {
      setHealth(await getAdminHealth());
    } catch {
      setHealthError(true);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const res = await getAdminUsers({
        q: debouncedUserSearch || undefined,
        limit: PAGE_SIZE,
        offset: userPage * PAGE_SIZE,
      });
      setUsers(res.users);
      setUsersTotal(res.total);
    } catch {
      setUsers([]);
      setUsersTotal(0);
    }
  }, [debouncedUserSearch, userPage]);

  const loadQueues = useCallback(async () => {
    try {
      const res = await getAdminQueues({
        status: queueStatus || undefined,
        q: debouncedQueueSearch || undefined,
        limit: PAGE_SIZE,
        offset: queuePage * PAGE_SIZE,
      });
      setQueues(res.queues);
      setQueuesTotal(res.total);
    } catch {
      setQueues([]);
      setQueuesTotal(0);
    }
  }, [queueStatus, debouncedQueueSearch, queuePage]);

  const loadAll = useCallback(async () => {
    if (tab === 'overview') await loadDashboard();
    if (tab === 'health') await loadHealth();
    if (tab === 'users') await loadUsers();
    if (tab === 'queues') await loadQueues();
  }, [tab, loadDashboard, loadHealth, loadUsers, loadQueues]);

  useFocusEffect(
    useCallback(() => {
      if (!profile?.is_admin) return;
      let cancelled = false;
      loadAll()
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [loadAll, profile]),
  );

  if (isLoading) return null;
  if (!user) return <Redirect href={signInHref(pathname) as any} />;
  if (!profile?.is_admin) return <Redirect href={lhref('/') as any} />;

  const seriesPoints = (dashboard?.series ?? []).map((p) => ({
    label: p.date.slice(5),
    value: p[metric],
  }));

  const signals = dashboard?.signals;
  const signalItems: {
    key: keyof NonNullable<AdminDashboard['signals']>;
    label: string;
    hint: string;
  }[] = [
    {
      key: 'stuck_payments',
      label: t('adminDash.signalStuckPayments'),
      hint: t('adminDash.signalStuckPaymentsHint'),
    },
    {
      key: 'notification_backlog',
      label: t('adminDash.signalBacklog'),
      hint: t('adminDash.signalBacklogHint'),
    },
    {
      key: 'failed_notifications',
      label: t('adminDash.signalFailedNotifications'),
      hint: t('adminDash.signalFailedNotificationsHint'),
    },
    {
      key: 'email_failures',
      label: t('adminDash.signalEmailFailures'),
      hint: t('adminDash.signalEmailFailuresHint'),
    },
    {
      key: 'unstaffed_queues',
      label: t('adminDash.signalUnstaffed'),
      hint: t('adminDash.signalUnstaffedHint'),
    },
  ];

  const userPages = Math.max(1, Math.ceil(usersTotal / PAGE_SIZE));
  const queuePages = Math.max(1, Math.ceil(queuesTotal / PAGE_SIZE));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: t(compact ? 'adminWorkspace.title' : 'adminDash.title'),
          headerBackTitle: t('common.back'),
        }}
      />
      <AdminWorkspace
        section={tab}
        onSelect={setTab}
        sectionHref={(next) => lhref(adminSectionPath(next), pathname.split('/')[1])}
      >
        <View style={[{ flex: 1 }, tab === 'languages' && { display: 'none' }]}>
          {tab === 'indexing' ? (
            <AdminSearchTools section="indexing" />
          ) : tab === 'orgs' ? (
            <AdminOrgsScreen embedded />
          ) : (
            <ScrollView contentContainerStyle={styles.list}>
              {tab === 'overview' && (
                <>
                  <View style={styles.kpiGrid}>
                    <Kpi label={t('adminDash.kpiUsers')} value={dashboard?.totals.users} />
                    <Kpi label={t('adminDash.kpiOrgs')} value={dashboard?.totals.orgs} />
                    <Kpi label={t('adminDash.kpiQueues')} value={dashboard?.totals.queues} />
                    <Kpi
                      label={t('adminDash.kpiActiveQueues')}
                      value={dashboard?.totals.active_queues}
                    />
                    <Kpi
                      label={t('adminDash.kpiBookings7d')}
                      value={dashboard?.totals.bookings_7d}
                    />
                    <Kpi
                      label={t('adminDash.kpiBookings30d')}
                      value={dashboard?.totals.bookings_30d}
                    />
                    <Kpi label={t('adminDash.kpiRsvps7d')} value={dashboard?.totals.rsvps_7d} />
                    <Kpi label={t('adminDash.kpiRsvps30d')} value={dashboard?.totals.rsvps_30d} />
                  </View>

                  <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedText type="smallBold">{t('adminDash.chartTitle')}</ThemedText>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipsRow}
                    >
                      {METRICS.map((key) => (
                        <Pressable
                          key={key}
                          accessibilityRole="button"
                          onPress={() => setMetric(key)}
                          style={[
                            styles.chip,
                            { borderColor: theme.border },
                            metric === key && {
                              backgroundColor: theme.primary,
                              borderColor: theme.primary,
                            },
                          ]}
                        >
                          <ThemedText
                            type="small"
                            style={metric === key ? styles.chipActiveText : undefined}
                          >
                            {t(`adminDash.metric.${key}`)}
                          </ThemedText>
                        </Pressable>
                      ))}
                    </ScrollView>
                    {loading && !dashboard ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('common.loading')}
                      </ThemedText>
                    ) : (
                      <BarChart points={seriesPoints} />
                    )}
                  </ThemedView>

                  <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedText type="smallBold">{t('adminDash.subscriptionsTitle')}</ThemedText>
                    {(dashboard?.subscriptions ?? []).map((row) => (
                      <View key={row.plan_id} style={styles.subRow}>
                        <ThemedText style={styles.subName} numberOfLines={1}>
                          {row.name}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary" style={styles.subKind}>
                          {t(`adminDash.kind.${row.kind}`)}
                        </ThemedText>
                        <ThemedText type="small">
                          {t('adminDash.subActive', { active: row.active, total: row.total })}
                        </ThemedText>
                      </View>
                    ))}
                  </ThemedView>

                  <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedText type="smallBold">{t('adminDash.signalsTitle')}</ThemedText>
                    {signalItems.map((item) => {
                      const value = signals?.[item.key] ?? 0;
                      return (
                        <View key={item.key} style={styles.signalRow}>
                          <View style={styles.signalText}>
                            <ThemedText type="smallBold">{item.label}</ThemedText>
                            <ThemedText type="small" themeColor="textSecondary">
                              {item.hint}
                            </ThemedText>
                          </View>
                          <View
                            style={[
                              styles.signalBadge,
                              {
                                borderColor: value > 0 ? theme.warning : theme.border,
                                backgroundColor: value > 0 ? theme.premiumSoft : 'transparent',
                              },
                            ]}
                          >
                            <ThemedText
                              type="smallBold"
                              style={value > 0 ? { color: theme.premium } : undefined}
                            >
                              {value}
                            </ThemedText>
                          </View>
                        </View>
                      );
                    })}
                  </ThemedView>
                </>
              )}

              {tab === 'health' && (
                <AdminServiceMonitoring
                  data={health}
                  loading={healthLoading}
                  error={healthError}
                  onRefresh={loadHealth}
                />
              )}

              {tab === 'users' && (
                <>
                  <ThemedInput
                    value={userSearch}
                    onChangeText={setUserSearch}
                    placeholder={t('adminDash.searchUser')}
                  />
                  {users.length === 0 && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {loading ? t('common.loading') : t('adminDash.noUsers')}
                    </ThemedText>
                  )}
                  {users.map((row) => (
                    <ThemedView key={row.id} style={[styles.card, { borderColor: theme.border }]}>
                      <View style={styles.rowBetween}>
                        <ThemedText style={styles.rowTitle} numberOfLines={1}>
                          {row.email}
                        </ThemedText>
                        {row.is_admin && (
                          <View style={[styles.tag, { borderColor: theme.premium }]}>
                            <ThemedText type="small" style={{ color: theme.premium }}>
                              {t('adminDash.tagAdmin')}
                            </ThemedText>
                          </View>
                        )}
                      </View>
                      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                        {[row.first_name, row.last_name].filter(Boolean).join(' ') || '—'}
                        {row.org_name ? ` · ${row.org_name}` : ''}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('adminDash.userTickets', {
                          total: row.ticket_count,
                          active: row.active_tickets,
                        })}
                      </ThemedText>
                      <AdminUserCountryTags
                        locationCountry={row.location_country_code}
                        paymentCountry={row.payment_country_code}
                      />
                      <AdminUserPaymentDetails
                        userId={row.id}
                        onCountryUpdated={() => void loadUsers()}
                      />
                    </ThemedView>
                  ))}
                  <View style={styles.pagination}>
                    <Button
                      title={t('admin.prev')}
                      variant="secondary"
                      onPress={() => setUserPage((p) => Math.max(0, p - 1))}
                      disabled={userPage === 0}
                    />
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('admin.pageInfo', { page: userPage + 1, pages: userPages })}
                    </ThemedText>
                    <Button
                      title={t('admin.next')}
                      variant="secondary"
                      onPress={() => setUserPage((p) => Math.min(userPages - 1, p + 1))}
                      disabled={userPage >= userPages - 1}
                    />
                  </View>
                </>
              )}

              {tab === 'queues' && (
                <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipsRow}
                  >
                    {QUEUE_FILTERS.map((status) => (
                      <Pressable
                        key={status || 'all'}
                        accessibilityRole="button"
                        onPress={() => setQueueStatus(status)}
                        style={[
                          styles.chip,
                          { borderColor: theme.border },
                          queueStatus === status && {
                            backgroundColor: theme.primary,
                            borderColor: theme.primary,
                          },
                        ]}
                      >
                        <ThemedText
                          type="small"
                          style={queueStatus === status ? styles.chipActiveText : undefined}
                        >
                          {status
                            ? t(`adminDash.queueStatus.${status}`)
                            : t('adminDash.allStatuses')}
                        </ThemedText>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <ThemedInput
                    value={queueSearch}
                    onChangeText={setQueueSearch}
                    placeholder={t('adminDash.searchQueue')}
                  />
                  {queues.length === 0 && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {loading ? t('common.loading') : t('adminDash.noQueues')}
                    </ThemedText>
                  )}
                  {queues.map((row) => (
                    <ThemedView key={row.id} style={[styles.card, { borderColor: theme.border }]}>
                      <View style={styles.rowBetween}>
                        <ThemedText style={styles.rowTitle} numberOfLines={1}>
                          {row.name}
                        </ThemedText>
                        {!row.staffed && (
                          <View style={[styles.tag, { borderColor: theme.warning }]}>
                            <ThemedText type="small" style={{ color: theme.warning }}>
                              {t('adminDash.tagUnstaffed')}
                            </ThemedText>
                          </View>
                        )}
                      </View>
                      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                        {row.owner_email}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {[
                          t(`queue.modeName.${row.mode}`),
                          t(`adminDash.queueStatus.${row.status}`),
                          row.city,
                          t('adminDash.queueActiveTickets', { count: row.active_tickets }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </ThemedText>
                    </ThemedView>
                  ))}
                  <View style={styles.pagination}>
                    <Button
                      title={t('admin.prev')}
                      variant="secondary"
                      onPress={() => setQueuePage((p) => Math.max(0, p - 1))}
                      disabled={queuePage === 0}
                    />
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('admin.pageInfo', { page: queuePage + 1, pages: queuePages })}
                    </ThemedText>
                    <Button
                      title={t('admin.next')}
                      variant="secondary"
                      onPress={() => setQueuePage((p) => Math.min(queuePages - 1, p + 1))}
                      disabled={queuePage >= queuePages - 1}
                    />
                  </View>
                </>
              )}

              {tab === 'promotions' && <AdminPromotions />}
              {tab === 'pricing' && <AdminPricing />}
              {tab === 'editorial' && <AdminEditorial />}
              {tab === 'discovery' ? <AdminDiscoveryPanel /> : null}
              {tab === 'support' ? <AdminSupportBots /> : null}
              {tab === 'ai' ? <AdminAiSettings /> : null}
            </ScrollView>
          )}
        </View>
        {tab === 'languages' ? (
          <ScrollView
            style={tab === 'languages' ? { flex: 1 } : { display: 'none' }}
            contentContainerStyle={styles.list}
          >
            <AdminLanguageManager />
          </ScrollView>
        ) : null}
      </AdminWorkspace>
    </SafeAreaView>
  );
}

function Kpi({ label, value }: { label: string; value: number | undefined }) {
  const theme = useTheme();
  return (
    <ThemedView style={[styles.kpi, { borderColor: theme.border }]}>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
      <ThemedText style={styles.kpiValue}>{value ?? '—'}</ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn(1120) },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  kpi: {
    flexGrow: 1,
    flexBasis: 100,
    padding: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    gap: 2,
  },
  kpiValue: { fontSize: 20, fontWeight: '700' },
  card: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two },
  chipsRow: { gap: Spacing.one, paddingVertical: 2 },
  chip: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipActiveText: { color: '#fff' },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  subName: { flex: 1 },
  subKind: { width: 72 },
  signalRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  signalText: { flex: 1, gap: 2 },
  signalBadge: {
    minWidth: 40,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  rowTitle: { flex: 1, fontWeight: '700' },
  tag: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
});
