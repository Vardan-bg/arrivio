import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { AttendanceFunnelTracker } from '@/components/attendance-funnel-tracker';
import { NextAttendanceEvent } from '@/components/next-attendance-event';
import { QRCodeDisplay } from '@/components/qr-code';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import {
  getAttendanceEmbedStatus,
  getAttendanceOccurrence,
  rsvpAttendance,
  type AttendanceOccurrence,
  type AttendanceRegistrationPayload,
} from '@/lib/api/attendance';
import { formatDateTime } from '@/lib/datetime';

/**
 * Minimal public registration page for third-party iframes. It intentionally
 * omits the site header, navigation, support bubble and location prompt; the
 * global overlays also skip `/embed/` routes.
 */
export function AttendanceEmbed({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const { user } = useAuth();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  const [confirmation, setConfirmation] = useState<AttendanceRegistrationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [embedEnabled, setEmbedEnabled] = useState<boolean | null>(null);
  const [canRsvp, setCanRsvp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [rsvpStatus, setRsvpStatus] = useState<'going' | 'maybe'>('going');

  useEffect(() => {
    let active = true;
    void getAttendanceEmbedStatus(eventId).then(
      (enabled) => {
        if (active) setEmbedEnabled(enabled);
      },
      () => {
        // Fail open: a transient status failure must not hide a paid embed.
        if (active) setEmbedEnabled(true);
      },
    );
    return () => {
      active = false;
    };
  }, [eventId]);

  useEffect(() => {
    let active = true;
    void getAttendanceOccurrence(eventId, locale).then(
      (event) => {
        if (!active) return;
        setOccurrence(event);
        setCanRsvp(event.status === 'active' && new Date(event.endsAt).getTime() > Date.now());
        setError(null);
        setLoading(false);
      },
      (reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : t('embed.error'));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [eventId, locale, t]);

  async function handleRsvp() {
    if (!occurrence || submitting) return;
    if (!user && (!firstName.trim() || !email.trim())) {
      setError(t('attendance.guestRequired'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await rsvpAttendance(occurrence.id, {
        rsvpStatus,
        firstName: firstName.trim() || undefined,
        lastName: lastName.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        locale,
      });
      setConfirmation(result);
      setOccurrence((current) =>
        current
          ? {
              ...current,
              goingCount:
                current.goingCount + (result.registration.rsvpStatus === 'going' ? 1 : 0),
            }
          : current,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  }

  const location = occurrence
    ? [occurrence.address, occurrence.city, occurrence.country].filter(Boolean).join(', ')
    : '';

  if (embedEnabled === false) {
    return (
      <View style={[styles.page, { backgroundColor: theme.background }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="subtitle">{t('embed.disabledTitle')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('embed.disabledBody')}
          </ThemedText>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      <AttendanceFunnelTracker occurrenceId={eventId} step="view" source="embed" />
      <AttendanceFunnelTracker
        occurrenceId={eventId}
        step="start"
        source="embed"
        active={canRsvp && !confirmation}
      />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {loading ? (
          <ThemedText>{t('common.loading')}</ThemedText>
        ) : !occurrence ? (
          <ThemedText>{error ?? t('common.notFound')}</ThemedText>
        ) : (
          <View
            style={[
              styles.card,
              { borderColor: theme.border, backgroundColor: theme.backgroundElement },
            ]}
          >
            <ThemedText type="title">{occurrence.queueName}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" suppressHydrationWarning>
              {formatDateTime(occurrence.startsAt, locale)}
            </ThemedText>
            {location ? <ThemedText type="small">{location}</ThemedText> : null}
            <ThemedText type="small" themeColor="textSecondary">
              {occurrence.capacity === null
                ? t('attendance.embed.openRegistration')
                : t('attendance.spotsLeft', {
                    count: Math.max(0, occurrence.capacity - occurrence.goingCount),
                  })}
            </ThemedText>

            {confirmation ? (
              <View style={styles.confirmation}>
                <ThemedText type="subtitle">{t('attendance.confirmed')}</ThemedText>
                <ThemedText>
                  {t(`attendance.rsvp.${confirmation.registration.rsvpStatus}`)}
                </ThemedText>
                {confirmation.qrData && (
                  <View style={styles.qr}>
                    <QRCodeDisplay data={confirmation.qrData} size={180} />
                    <ThemedText type="small">{t('attendance.showQr')}</ThemedText>
                  </View>
                )}
                {confirmation.recoveryCode && (
                  <View style={styles.code}>
                    <ThemedText type="small">{t('attendance.recoveryCode')}</ThemedText>
                    <ThemedText type="title" selectable>
                      {confirmation.recoveryCode}
                    </ThemedText>
                  </View>
                )}
                <ThemedText type="small">{t('attendance.saveCodeHint')}</ThemedText>
              </View>
            ) : !canRsvp ? (
              <View style={styles.confirmation}>
                <ThemedText type="subtitle">
                  {t(
                    occurrence.status === 'cancelled'
                      ? 'attendance.dates.cancelledBadge'
                      : 'attendance.dates.pastBadge',
                  )}
                </ThemedText>
                {occurrence.status !== 'cancelled' && (
                  <ThemedText type="small">{t('attendance.eventPast')}</ThemedText>
                )}
                <NextAttendanceEvent occurrenceId={occurrence.id} />
              </View>
            ) : (
              <View style={styles.form}>
                <ThemedText type="subtitle">{t('attendance.rsvpTitle')}</ThemedText>
                {user ? (
                  <ThemedText type="small">{t('attendance.embed.signedIn')}</ThemedText>
                ) : (
                  <>
                    <ThemedInput
                      value={firstName}
                      onChangeText={setFirstName}
                      placeholder={t('common.firstName')}
                    />
                    <ThemedInput
                      value={lastName}
                      onChangeText={setLastName}
                      placeholder={t('common.lastName')}
                    />
                    <ThemedInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder={t('auth.email')}
                      keyboardType="email-address"
                      autoCapitalize="none"
                    />
                    <ThemedInput
                      value={phone}
                      onChangeText={setPhone}
                      placeholder={t('attendance.phoneOptional')}
                      keyboardType="phone-pad"
                    />
                  </>
                )}
                <View style={styles.choiceRow}>
                  {(['going', 'maybe'] as const).map((value) => (
                    <Button
                      key={value}
                      title={t(`attendance.rsvp.${value}`)}
                      variant={rsvpStatus === value ? 'primary' : 'secondary'}
                      onPress={() => setRsvpStatus(value)}
                    />
                  ))}
                </View>
                {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
                <Button
                  title={submitting ? t('common.loading') : t('attendance.rsvpButton')}
                  loading={submitting}
                  onPress={handleRsvp}
                />
                {!user && <ThemedText type="small">{t('attendance.guestHint')}</ThemedText>}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  scroll: {
    flexGrow: 1,
    padding: Spacing.three,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 640,
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  confirmation: { gap: Spacing.two },
  form: { gap: Spacing.two },
  choiceRow: { flexDirection: 'row', gap: Spacing.two },
  qr: { alignItems: 'center', gap: Spacing.one },
  code: { gap: 2 },
});
