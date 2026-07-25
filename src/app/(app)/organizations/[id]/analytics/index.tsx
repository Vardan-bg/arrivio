import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { RequireRole } from '@/lib/guards';
import { getOrgAnalytics } from '@/lib/api/payment';
import { getOrganizationById } from '@/lib/api/organizations';
import type { Tables } from '@/types/database';
import type { OrgAnalytics } from '@/lib/api/payment';

export default function AnalyticsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null);
  const [analytics, setAnalytics] = useState<OrgAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([
        getOrganizationById(id),
        getOrgAnalytics(id),
      ]).then(([orgData, a]) => {
        setOrg(orgData);
        setAnalytics(a);
        setLoading(false);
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

  if (!org) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const isPremium = org.subscription_tier === 'premium';

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: t('org.analytics') }} />
        {isPremium ? (
          <ScrollView contentContainerStyle={styles.scroll}>
            <ThemedText type="title">{t('org.analytics')}</ThemedText>

            <ThemedView style={styles.statsRow}>
              <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="small">{t('org.revenue')}</ThemedText>
                <ThemedText type="subtitle">${(analytics?.totalRevenue ?? 0).toFixed(2)}</ThemedText>
              </ThemedView>
              <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="small">{t('org.totalFees')}</ThemedText>
                <ThemedText type="subtitle">${(analytics?.totalFees ?? 0).toFixed(2)}</ThemedText>
              </ThemedView>
              <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="small">{t('org.netPayout')}</ThemedText>
                <ThemedText type="subtitle">${(analytics?.netPayout ?? 0).toFixed(2)}</ThemedText>
              </ThemedView>
            </ThemedView>

            <ThemedView style={[styles.sectionCard, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('org.last7Days')}</ThemedText>
              {analytics && analytics.last7.tickets > 0 ? (
                <ThemedView style={styles.periodRow}>
                  <ThemedText type="small">{t('org.ticketVolume')}: {analytics.last7.tickets}</ThemedText>
                  <ThemedText type="small">{t('org.revenue')}: ${analytics.last7.revenue.toFixed(2)}</ThemedText>
                </ThemedView>
              ) : (
                <ThemedText type="small">{t('org.analyticsNoData')}</ThemedText>
              )}
            </ThemedView>

            <ThemedView style={[styles.sectionCard, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('org.last30Days')}</ThemedText>
              {analytics && analytics.last30.tickets > 0 ? (
                <ThemedView style={styles.periodRow}>
                  <ThemedText type="small">{t('org.ticketVolume')}: {analytics.last30.tickets}</ThemedText>
                  <ThemedText type="small">{t('org.revenue')}: ${analytics.last30.revenue.toFixed(2)}</ThemedText>
                </ThemedView>
              ) : (
                <ThemedText type="small">{t('org.analyticsNoData')}</ThemedText>
              )}
            </ThemedView>

            <ThemedView style={[styles.sectionCard, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{t('org.reportTotal', { count: analytics?.totalTickets ?? 0 })}</ThemedText>
            </ThemedView>
          </ScrollView>
        ) : (
          <ThemedView style={styles.center}>
            <ThemedText>{t('org.analyticsPremium')}</ThemedText>
          </ThemedView>
        )}
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.two },
  statsRow: { flexDirection: 'row', gap: Spacing.one, justifyContent: 'space-between' },
  statCard: {
    flex: 1,
    padding: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    alignItems: 'center',
    gap: Spacing.half,
  },
  sectionCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.one,
  },
  periodRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
});
