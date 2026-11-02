import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams } from 'expo-router';

import { Button } from '@/components/button';
import { AttendanceFeedback } from '@/components/attendance-feedback';
import { AttendanceFunnelTracker } from '@/components/attendance-funnel-tracker';
import { NextAttendanceEvent } from '@/components/next-attendance-event';
import {
  AttendancePageRenderer,
  type AttendancePageContext,
} from '@/components/attendance-page-renderer';
import { attendancePageAnswers } from '@/lib/attendance-page-faq';
import { defaultAttendancePage } from '@/lib/attendance-page';
import { attendancePageMaxWidth } from '@/lib/attendance-page-layout';
import {
  isActiveRegistration,
  showRegistrationCredentials,
} from '@/lib/attendance-registration-view';
import { QRCodeDisplay } from '@/components/qr-code';
import { RefreshableScrollView } from '@/components/refreshable';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import {
  cancelAttendanceRegistration,
  getAttendanceRegistration,
  getAttendanceOccurrence,
  getMyAttendanceRegistration,
  rsvpAttendance,
  type AttendanceOccurrence,
  type AttendanceRegistration,
} from '@/lib/api/attendance';
import { EntitySeo } from '@/components/public/entity-seo';
import { PublicShell } from '@/components/public/public-shell';
import { ShareRow } from '@/components/share-row';
import { localizedUrl } from '@/lib/seo/site';
import {
  localizeByName,
  primeEventPages,
  readInitial,
  eventVenueText,
  type PublicEvent,
} from '@/lib/public/entities';

type Confirmation = {
  registration: AttendanceRegistration;
  qrData?: string;
  recoveryCode?: string;
  manageToken?: string;
};

// Pre-render one HTML file per event per supported locale (SDK 57: `{ params }`).
export async function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = await primeEventPages();
  return pages
    .filter((page) => page.locales.includes(params.locale))
    .map((page) => ({ locale: params.locale, id: page.id }));
}

function buildCalendarText(occurrence: AttendanceOccurrence): string {
  const stamp = (value: string) =>
    new Date(value)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//attnd.io//Attendance//EN',
    'BEGIN:VEVENT',
    `UID:${occurrence.id}@attnd.io`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(occurrence.startsAt)}`,
    `DTEND:${stamp(occurrence.endsAt)}`,
    `SUMMARY:${occurrence.queueName.replace(/[,;\\]/g, '\\$&')}`,
    occurrence.address
      ? `LOCATION:${[occurrence.address, occurrence.city, occurrence.country]
          .filter(Boolean)
          .join(', ')
          .replace(/[,;\\]/g, '\\$&')}`
      : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

export default function AttendanceEventScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    registrationId,
    manageToken,
    locale = 'en',
  } = useLocalSearchParams<{
    id: string;
    registrationId?: string;
    manageToken?: string;
    locale: string;
  }>();
  const { user, isLoading: authLoading } = useAuth();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  /** RSVP/attend actions are only offered for a live, future date. A past or
   *  cancelled date still opens (history) but with no actions. Computed at
   *  load — `Date.now()` is impure in render under the React Compiler. */
  const [canRsvp, setCanRsvp] = useState(true);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [rsvpStatus, setRsvpStatus] = useState<'going' | 'maybe'>('going');
  const [refreshing, setRefreshing] = useState(false);
  const [showShareQr, setShowShareQr] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const event = await getAttendanceOccurrence(id, locale);
      setOccurrence(event);
      setCanRsvp(event.status === 'active' && new Date(event.endsAt).getTime() > Date.now());
      const restored = registrationId
        ? await getAttendanceRegistration(registrationId, manageToken, locale)
        : user
          ? await getMyAttendanceRegistration(event.id, locale)
          : null;
      if (!restored) return;
      setConfirmation({
        registration: restored.registration,
        qrData: restored.qrData,
        recoveryCode: restored.recoveryCode,
        manageToken,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [id, locale, registrationId, manageToken, t, user]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; refreshed later via `load`
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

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
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  }

  async function shareCalendar() {
    if (!occurrence) return;
    await Share.share({ message: buildCalendarText(occurrence) });
  }

  async function handleCancel() {
    if (!confirmation || confirmation.registration.rsvpStatus === 'cancelled') return;
    try {
      await cancelAttendanceRegistration(confirmation.registration.id, confirmation.manageToken);
      setConfirmation((current) =>
        current
          ? {
              ...current,
              registration: { ...current.registration, rsvpStatus: 'cancelled' },
            }
          : current,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    }
  }

  // Static export / first client render: render the public event from the build
  // cache (SSG) or the serialized hydration payload so the prerendered HTML is
  // crawlable instead of a loader.
  const publicEvent = readInitial<PublicEvent>(`event:${id}`);
  if (!occurrence && publicEvent) {
    const q = publicEvent.queues;
    const qText = q ? localizeByName(q.queue_translations, locale, q.default_locale) : null;
    const venueText = eventVenueText(publicEvent, locale);
    const name = qText?.name || t('common.appName');
    const org = q?.organizations;
    const orgText = org
      ? localizeByName(org.organization_translations, locale, org.default_locale)
      : null;
    const context: AttendancePageContext = {
      queueId: publicEvent.queue_id,
      title: name,
      description: qText?.description,
      category: q?.category,
      coverImageUrl: q?.cover_image_url,
      organizer: orgText?.name,
      venue: [
        venueText?.address,
        venueText?.city,
        venueText?.state_region,
        venueText?.postcode,
        venueText?.country,
      ]
        .filter(Boolean)
        .join(', '),
      startsAt: publicEvent.starts_at,
      endsAt: publicEvent.ends_at,
      timezone: publicEvent.timezone,
      capacity: publicEvent.capacity,
      goingCount: publicEvent.going_count ?? 0,
      status: publicEvent.status,
      isPaid: q?.is_paid,
      ticketPrice: q?.ticket_price,
      currency: q?.currency,
    };
    return (
      <PublicShell
        title={name}
        hideTitle
        contentMaxWidth={
          attendancePageMaxWidth(publicEvent.page?.document ?? defaultAttendancePage()) +
          Spacing.four * 2
        }
      >
        <AttendancePageRenderer
          document={publicEvent.page?.document ?? defaultAttendancePage()}
          showAvailability={false}
          locale={locale}
          context={context}
          rsvpSlot={<ThemedText>{t('attendance.rsvpTitle')}</ThemedText>}
        />
        <EntitySeo
          kind="event"
          id={id}
          locale={locale}
          answers={attendancePageAnswers(context, locale, t)}
        />
      </PublicShell>
    );
  }

  if (authLoading || loading) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.background }]}
        edges={['left', 'right', 'bottom']}
      >
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (!occurrence) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.background }]}
        edges={['left', 'right', 'bottom']}
      >
        <ThemedView style={styles.center}>
          <ThemedText>{error ?? t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  const location = [
    occurrence.address,
    occurrence.city,
    occurrence.stateRegion,
    occurrence.postcode,
    occurrence.country,
  ]
    .filter(Boolean)
    .join(', ');
  const context: AttendancePageContext = {
    queueId: occurrence.queueId,
    title: occurrence.queueName,
    description: occurrence.description,
    category: occurrence.category,
    coverImageUrl: occurrence.coverImageUrl,
    organizer: occurrence.organizationName,
    venue: location,
    startsAt: occurrence.startsAt,
    endsAt: occurrence.endsAt,
    timezone: occurrence.timezone,
    capacity: occurrence.capacity,
    goingCount: occurrence.goingCount,
    status: occurrence.status,
    isPaid: occurrence.isPaid,
    ticketPrice: occurrence.ticketPrice,
    currency: occurrence.currency,
  };

  const registrationActive = confirmation
    ? isActiveRegistration(confirmation.registration.rsvpStatus)
    : false;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: occurrence.queueName }} />
      <AttendanceFunnelTracker occurrenceId={occurrence.id} step="view" source="event_page" />
      <AttendanceFunnelTracker
        occurrenceId={occurrence.id}
        step="start"
        source="event_page"
        active={canRsvp && !confirmation}
      />

      <RefreshableScrollView
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={[
          styles.scroll,
          {
            maxWidth:
              attendancePageMaxWidth(occurrence.page?.document ?? defaultAttendancePage()) +
              Spacing.four * 2,
          },
        ]}
      >
        <AttendancePageRenderer
          document={occurrence.page?.document ?? defaultAttendancePage()}
          locale={locale}
          context={context}
          rsvpSlot={
            confirmation ? (
              <View style={{ gap: Spacing.two }}>
                <ThemedText type="subtitle">
                  {t(registrationActive ? 'attendance.confirmed' : 'attendance.rsvp.cancelled')}
                </ThemedText>
                <ThemedText>
                  {t(`attendance.rsvp.${confirmation.registration.rsvpStatus}`)}
                </ThemedText>
                {showRegistrationCredentials(
                  canRsvp,
                  confirmation.registration.rsvpStatus,
                ) &&
                  confirmation.qrData && (
                    <ThemedView style={styles.qrBlock}>
                      <QRCodeDisplay data={confirmation.qrData} size={220} />
                      <ThemedText type="small">{t('attendance.showQr')}</ThemedText>
                    </ThemedView>
                  )}
                {showRegistrationCredentials(
                  canRsvp,
                  confirmation.registration.rsvpStatus,
                ) &&
                  confirmation.recoveryCode && (
                    <ThemedView style={styles.recovery}>
                      <ThemedText type="small">{t('attendance.recoveryCode')}</ThemedText>
                      <ThemedText type="title" selectable>
                        {confirmation.recoveryCode}
                      </ThemedText>
                    </ThemedView>
                  )}
                {canRsvp && registrationActive ? (
                  <>
                    <Button
                      title={t('attendance.addCalendar')}
                      variant="secondary"
                      onPress={shareCalendar}
                    />
                    <Button
                      title={t('attendance.cancelRsvp')}
                      variant="danger"
                      onPress={handleCancel}
                    />
                    <ThemedText type="small">{t('attendance.saveCodeHint')}</ThemedText>
                  </>
                ) : !canRsvp ? (
                  <View style={{ gap: Spacing.two }}>
                    <ThemedText type="small">{t('attendance.eventPast')}</ThemedText>
                    {occurrence.status !== 'cancelled' &&
                      (confirmation.registration.attendanceStatus === 'checked_in' ||
                        confirmation.registration.attendanceStatus === 'checked_out') && (
                        <AttendanceFeedback
                          registrationId={confirmation.registration.id}
                          manageToken={confirmation.manageToken}
                        />
                      )}
                  </View>
                ) : null}
              </View>
            ) : !canRsvp ? (
              <View style={{ gap: Spacing.two }}>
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
              </View>
            ) : (
              <View style={{ gap: Spacing.two }}>
                <ThemedText type="subtitle">{t('attendance.rsvpTitle')}</ThemedText>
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
                {!user && (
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
                {error && <ThemedText style={styles.error}>{error}</ThemedText>}
                <Button
                  title={submitting ? t('common.loading') : t('attendance.rsvpButton')}
                  onPress={handleRsvp}
                  loading={submitting}
                />
                {!user && <ThemedText type="small">{t('attendance.guestHint')}</ThemedText>}
              </View>
            )
          }
        />
        {!canRsvp && occurrence.status !== 'cancelled' && (
          <NextAttendanceEvent occurrenceId={occurrence.id} />
        )}
        <View style={styles.shareBlock}>
          <ShareRow
            url={localizedUrl(locale, `/events/${occurrence.id}`)}
            title={occurrence.queueName}
            description={occurrence.description}
          />
          <Button
            title={t('attendance.shareQr')}
            variant="secondary"
            onPress={() => setShowShareQr((value) => !value)}
          />
          {showShareQr && (
            <ThemedView style={styles.qrBlock}>
              <QRCodeDisplay data={localizedUrl(locale, `/events/${occurrence.id}`)} size={220} />
              <ThemedText type="small">{t('attendance.scanToOpen')}</ThemedText>
            </ThemedView>
          )}
        </View>
        <EntitySeo
          kind="event"
          id={id}
          locale={locale}
          answers={attendancePageAnswers(context, locale, t)}
        />
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  hero: { borderRadius: Spacing.three, overflow: 'hidden' },
  heroImage: { width: '100%', height: 220 },
  titleBlock: { gap: Spacing.half },
  choiceRow: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  qrBlock: { alignItems: 'center', gap: Spacing.one },
  shareBlock: { gap: Spacing.two },
  recovery: { alignItems: 'center', gap: Spacing.half },
  error: { color: '#b91c1c' },
});
