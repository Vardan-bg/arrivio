import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PremiumLabel, PremiumLock } from '@/components/premium';
import { Spacing, contentColumn } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api-client';
import { getAttendanceFunnel, type AttendanceFunnel } from '@/lib/api/attendance';
import { formatDateTime } from '@/lib/datetime';

const RATE_ROWS = ['startRate', 'registrationRate', 'attendanceRate'] as const;

/** Owner/staff view of client-side views/starts plus authoritative registrations. */
export function AttendanceFunnelReport({ occurrenceId }: { occurrenceId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [funnel, setFunnel] = useState<AttendanceFunnel | null>(null);
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAttendanceFunnel(occurrenceId).then(
      (value) => {
        if (active) setFunnel(value);
      },
      (reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiError && reason.code === 'premium_required') {
          setPremiumRequired(true);
          return;
        }
        setError(reason instanceof Error ? reason.message : t('funnel.error'));
      },
    );
    return () => {
      active = false;
    };
  }, [occurrenceId, t]);

  if (premiumRequired) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="title">{t('funnel.title')}</ThemedText>
          <PremiumLabel locked>{t('premium.funnelTitle')}</PremiumLabel>
          <PremiumLock locked>
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('premium.funnelBody')}
              </ThemedText>
              <View style={styles.stats}>
                {(['views', 'starts', 'registrations', 'attended'] as const).map((key) => (
                  <View key={key} style={[styles.statCard, { borderColor: theme.border }]}>
                    <ThemedText type="subtitle">—</ThemedText>
                    <ThemedText type="small">{t(`funnel.${key}`)}</ThemedText>
                  </View>
                ))}
              </View>
              {RATE_ROWS.map((key) => (
                <View key={key} style={styles.rateRow}>
                  <ThemedText type="small" style={styles.rateLabel}>
                    {t(`funnel.${key}`)}
                  </ThemedText>
                  <View style={[styles.track, { backgroundColor: theme.border }]} />
                  <ThemedText type="smallBold">—</ThemedText>
                </View>
              ))}
            </ThemedView>
          </PremiumLock>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText type="title">{t('funnel.title')}</ThemedText>
        {funnel && (
          <ThemedText type="small" themeColor="textSecondary">
            {funnel.occurrence.queueName} · {formatDateTime(funnel.occurrence.startsAt, locale)}
          </ThemedText>
        )}
        {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
        {funnel && (
          <>
            <View style={styles.stats}>
              {(['views', 'starts', 'registrations', 'attended'] as const).map((key) => (
                <View key={key} style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">{funnel.counts[key]}</ThemedText>
                  <ThemedText type="small">{t(`funnel.${key}`)}</ThemedText>
                </View>
              ))}
            </View>
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              {RATE_ROWS.map((key) => {
                const rate = funnel.rates[key];
                return (
                  <View key={key} style={styles.rateRow}>
                    <ThemedText type="small" style={styles.rateLabel}>
                      {t(`funnel.${key}`)}
                    </ThemedText>
                    <View style={[styles.track, { backgroundColor: theme.border }]}>
                      <View
                        style={[
                          styles.bar,
                          {
                            width: `${Math.min(100, Math.max(0, rate * 100))}%`,
                            backgroundColor: theme.primary,
                          },
                        ]}
                      />
                    </View>
                    <ThemedText type="smallBold">{Math.round(rate * 100)}%</ThemedText>
                  </View>
                );
              })}
            </ThemedView>
            <ThemedText type="small" themeColor="textSecondary">
              {t('funnel.clientNote')}
            </ThemedText>
            {funnel.instrumentedAt ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('funnel.instrumentedAt', {
                  time: formatDateTime(funnel.instrumentedAt, locale),
                })}
              </ThemedText>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                {t('funnel.notInstrumented')}
              </ThemedText>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  statCard: {
    flexGrow: 1,
    minWidth: 120,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.two,
    gap: 2,
  },
  section: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rateLabel: { width: 150 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
});
