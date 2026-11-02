import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { PremiumLabel, PremiumLock } from '@/components/premium';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import {
  getAttendanceFeedbackSummary,
  getAttendanceOccurrence,
  getNextAttendanceOccurrenceAfter,
  inviteOptedInGuestsToNextEvent,
  type AttendanceFeedbackSummary,
  type AttendanceOccurrence,
  type NextEventInvitationResult,
} from '@/lib/api/attendance';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/datetime';

/** Owner/staff view of post-event ratings, comments and future-event opt-ins. */
export function AttendanceFeedbackReport({ occurrenceId }: { occurrenceId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  const [summary, setSummary] = useState<AttendanceFeedbackSummary | null>(null);
  const [nextEvent, setNextEvent] = useState<AttendanceOccurrence | null>(null);
  const [inviteResult, setInviteResult] = useState<NextEventInvitationResult | null>(null);
  const [confirmInvite, setConfirmInvite] = useState(false);
  const [sending, setSending] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAttendanceOccurrence(occurrenceId).then(
      (value) => {
        if (active) setOccurrence(value);
      },
      () => undefined,
    );
    void getAttendanceFeedbackSummary(occurrenceId).then(
      (value) => {
        if (active) setSummary(value);
      },
      (reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiError && reason.code === 'premium_required') {
          setPremiumRequired(true);
          return;
        }
        setError(reason instanceof Error ? reason.message : t('common.error'));
      },
    );
    void getNextAttendanceOccurrenceAfter(occurrenceId, locale).then(
      (value) => {
        if (active) setNextEvent(value);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [occurrenceId, locale, t]);

  async function handleInvite() {
    if (!confirmInvite) {
      setConfirmInvite(true);
      return;
    }
    setSending(true);
    setInviteError(null);
    try {
      setInviteResult(await inviteOptedInGuestsToNextEvent(occurrenceId));
      setConfirmInvite(false);
    } catch (reason) {
      setInviteError(reason instanceof Error ? reason.message : t('common.error'));
    } finally {
      setSending(false);
    }
  }

  const distributionRows = summary
    ? (['5', '4', '3', '2', '1'] as const).map((key) => ({
        key,
        count: summary.distribution[key],
      }))
    : [];
  const maxDistribution = Math.max(1, ...distributionRows.map((row) => row.count));

  if (premiumRequired) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="title">{t('attendance.feedbackOwner.title')}</ThemedText>
          {occurrence && (
            <ThemedText type="small" themeColor="textSecondary">
              {occurrence.queueName} · {formatDateTime(occurrence.startsAt, locale)}
            </ThemedText>
          )}
          <PremiumLabel locked>{t('premium.feedbackTitle')}</PremiumLabel>
          <PremiumLock locked>
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('premium.feedbackBody')}
              </ThemedText>
              <View style={styles.stats}>
                <View style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">—</ThemedText>
                  <ThemedText type="small">
                    {t('attendance.feedbackOwner.count', { count: '—' })}
                  </ThemedText>
                </View>
                <View style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">—</ThemedText>
                  <ThemedText type="small">
                    {t('attendance.feedbackOwner.average', { average: '—' })}
                  </ThemedText>
                </View>
                <View style={[styles.statCard, { borderColor: theme.border }]}>
                  <ThemedText type="subtitle">—</ThemedText>
                  <ThemedText type="small">
                    {t('attendance.feedbackOwner.optIn', { count: '—' })}
                  </ThemedText>
                </View>
              </View>
              <ThemedText type="subtitle">{t('attendance.feedbackOwner.comments')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('attendance.feedbackOwner.empty')}
              </ThemedText>
            </ThemedView>
          </PremiumLock>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
      <ThemedText type="title">{t('attendance.feedbackOwner.title')}</ThemedText>
      {occurrence && (
        <ThemedText type="small" themeColor="textSecondary">
          {occurrence.queueName} · {formatDateTime(occurrence.startsAt, locale)}
        </ThemedText>
      )}
      {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
      {summary && summary.count === 0 && (
        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.feedbackOwner.empty')}
          </ThemedText>
        </ThemedView>
      )}
      {summary && summary.count > 0 && (
        <>
          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <View style={styles.stats}>
              <View style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">
                  {t('attendance.feedbackOwner.count', { count: summary.count })}
                </ThemedText>
              </View>
              <View style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">
                  {t('attendance.feedbackOwner.average', {
                    average: summary.average.toFixed(1),
                  })}
                </ThemedText>
              </View>
              <View style={[styles.statCard, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">
                  {t('attendance.feedbackOwner.optIn', { count: summary.optInCount })}
                </ThemedText>
              </View>
            </View>
            {distributionRows.map((row) => (
              <View key={row.key} style={styles.distributionRow}>
                <ThemedText type="small" style={styles.ratingLabel}>
                  {t('attendance.feedbackOwner.ratingLine', { rating: row.key })}
                </ThemedText>
                <View style={[styles.track, { backgroundColor: theme.border }]}>
                  <View
                    style={[
                      styles.bar,
                      {
                        width: row.count
                          ? `${Math.max(2, (row.count / maxDistribution) * 100)}%`
                          : 0,
                        backgroundColor: theme.primary,
                      },
                    ]}
                  />
                </View>
                <ThemedText type="smallBold">{row.count}</ThemedText>
              </View>
            ))}
          </ThemedView>
          {summary.optInCount > 0 && nextEvent && (
            <ThemedView style={[styles.section, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">
                {t('attendance.feedbackOwner.nextInviteTitle')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('attendance.feedbackOwner.nextInviteHelp', {
                  event: nextEvent.queueName,
                  date: formatDateTime(nextEvent.startsAt, locale),
                })}
              </ThemedText>
              {inviteResult ? (
                <>
                  <ThemedText type="small">
                    {t('attendance.feedbackOwner.nextInviteSent', {
                      queued: inviteResult.queued,
                    })}
                  </ThemedText>
                  {inviteResult.skippedNoEmail > 0 && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('attendance.feedbackOwner.nextInviteSkipped', {
                        count: inviteResult.skippedNoEmail,
                      })}
                    </ThemedText>
                  )}
                </>
              ) : confirmInvite ? (
                <>
                  <ThemedText type="small">
                    {t('attendance.feedbackOwner.nextInviteConfirm', {
                      count: summary.optInCount,
                    })}
                  </ThemedText>
                  <View style={styles.actionsRow}>
                    <Button
                      title={t('attendance.feedbackOwner.nextInviteSend')}
                      loading={sending}
                      disabled={sending}
                      onPress={handleInvite}
                    />
                    <Button
                      title={t('attendance.feedbackOwner.nextInviteCancel')}
                      variant="secondary"
                      disabled={sending}
                      onPress={() => setConfirmInvite(false)}
                    />
                  </View>
                </>
              ) : (
                <Button
                  title={t('attendance.feedbackOwner.nextInviteButton', {
                    count: summary.optInCount,
                  })}
                  variant="secondary"
                  disabled={sending}
                  onPress={handleInvite}
                />
              )}
              {inviteError && (
                <ThemedText style={{ color: theme.danger }}>{inviteError}</ThemedText>
              )}
            </ThemedView>
          )}
          <ThemedText type="subtitle">{t('attendance.feedbackOwner.comments')}</ThemedText>
          {summary.comments.map((entry, index) => (
            <ThemedView
              key={`${entry.createdAt}-${index}`}
              style={[styles.section, { borderColor: theme.border }]}
            >
              <View style={styles.commentHeader}>
                <ThemedText type="smallBold">
                  {entry.guestName ?? t('attendance.feedbackOwner.anonymous')}
                </ThemedText>
                <ThemedText type="smallBold">
                  {t('attendance.feedbackOwner.ratingLine', { rating: entry.rating })}
                </ThemedText>
              </View>
              <ThemedText type="small">{entry.comment}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {formatDateTime(entry.createdAt, locale)}
              </ThemedText>
            </ThemedView>
          ))}
        </>
      )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
  section: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  statCard: {
    flexGrow: 1,
    minWidth: 120,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.two,
  },
  distributionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  ratingLabel: { width: 44 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  commentHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
