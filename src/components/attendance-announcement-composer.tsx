import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api-client';
import {
  getAttendanceAnnouncements,
  previewAttendanceAnnouncement,
  sendAttendanceAnnouncement,
  testAttendanceAnnouncement,
  type AnnouncementAudience,
  type AnnouncementHistory,
  type AnnouncementPreview,
} from '@/lib/api/attendance-announcements';

export function AttendanceAnnouncementComposer({
  occurrenceId,
  onQueued,
}: {
  occurrenceId: string;
  onQueued: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [subject, setSubject] = useState(''),
    [message, setMessage] = useState('');
  const [audience, setAudience] = useState<AnnouncementAudience[]>(['going']);
  const [preview, setPreview] = useState<AnnouncementPreview | null>(null);
  const [history, setHistory] = useState<AnnouncementHistory[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [testRecipient, setTestRecipient] = useState<string | null>(null),
    [queued, setQueued] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    void getAttendanceAnnouncements(occurrenceId)
      .then((data) => {
        if (active) setHistory(data.announcements);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [occurrenceId]);
  function edited() {
    setPreview(null);
    setError(null);
    setTestRecipient(null);
    setQueued(null);
  }
  function failure(error: unknown) {
    const code = error instanceof ApiError ? error.code : null;
    setError(t(`attendanceAnnouncement.errors.${code}`, { defaultValue: t('common.error') }));
    if (code === 'preview_expired' || code === 'event_not_active') setPreview(null);
  }
  async function showPreview() {
    if (busy || queued !== null) return;
    setBusy(true);
    setError(null);
    try {
      setTestRecipient(null);
      setPreview(
        (await previewAttendanceAnnouncement(occurrenceId, { subject, message, audience })).preview,
      );
    } catch (error) {
      failure(error);
    } finally {
      setBusy(false);
    }
  }
  async function deliver(test: boolean) {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (test)
        setTestRecipient(
          (await testAttendanceAnnouncement(occurrenceId, preview.id)).testRecipient,
        );
      else {
        setQueued((await sendAttendanceAnnouncement(occurrenceId, preview.id)).recipientCount);
        void getAttendanceAnnouncements(occurrenceId)
          .then((data) => setHistory(data.announcements))
          .catch(() => undefined);
      }
      onQueued();
    } catch (error) {
      failure(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      testID="attendance-announcement-composer"
      style={{ gap: 12, borderTopWidth: 1, borderColor: theme.border, paddingTop: 16 }}
    >
      <ThemedText type="smallBold" style={{ fontSize: 20, lineHeight: 26 }}>
        {t('attendanceAnnouncement.title')}
      </ThemedText>
      <ThemedText type="small">{t('attendanceAnnouncement.help')}</ThemedText>
      <ThemedInput
        accessibilityLabel={t('attendanceAnnouncement.subject')}
        placeholder={t('attendanceAnnouncement.subject')}
        value={subject}
        maxLength={200}
        editable={!busy}
        onChangeText={(value) => {
          edited();
          setSubject(value);
        }}
      />
      <ThemedInput
        accessibilityLabel={t('attendanceAnnouncement.message')}
        placeholder={t('attendanceAnnouncement.message')}
        value={message}
        maxLength={4000}
        multiline
        style={{ minHeight: 120 }}
        editable={!busy}
        onChangeText={(value) => {
          edited();
          setMessage(value);
        }}
      />
      <ThemedText type="smallBold">{t('attendanceAnnouncement.audience')}</ThemedText>
      {(['going', 'maybe', 'waitlisted'] as const).map((state) => (
        <View
          key={state}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <ThemedText>{t(`attendance.rsvp.${state}`)}</ThemedText>
          <Switch
            accessibilityLabel={t(`attendance.rsvp.${state}`)}
            value={audience.includes(state)}
            disabled={busy}
            onValueChange={(on) => {
              edited();
              setAudience((current) =>
                on ? [...current, state] : current.filter((value) => value !== state),
              );
            }}
          />
        </View>
      ))}
      <Button
        title={t('attendanceAnnouncement.preview')}
        variant="secondary"
        loading={busy}
        disabled={!subject.trim() || !message.trim() || !audience.length || queued !== null}
        onPress={() => void showPreview()}
      />
      {preview && (
        <View
          testID="announcement-preview"
          style={{
            padding: 12,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: 12,
            gap: 10,
          }}
        >
          <ThemedText type="smallBold">
            {t('attendanceAnnouncement.previewCount', { count: preview.recipientCount })}
          </ThemedText>
          <ThemedText type="small">
            {preview.audience.map((state) => t(`attendance.rsvp.${state}`)).join(' · ')}
          </ThemedText>
          <ThemedText type="smallBold">{preview.subject}</ThemedText>
          <ThemedText>{preview.message}</ThemedText>
          <ThemedText type="small">{t('attendanceAnnouncement.snapshotHint')}</ThemedText>
          <Button
            title={t('attendanceAnnouncement.test')}
            variant="secondary"
            disabled={busy || testRecipient !== null}
            onPress={() => void deliver(true)}
          />
          <Button
            title={t('attendanceAnnouncement.send', { count: preview.recipientCount })}
            disabled={busy || queued !== null || preview.recipientCount === 0}
            onPress={() => void deliver(false)}
          />
        </View>
      )}
      {testRecipient && (
        <ThemedText accessibilityLiveRegion="polite" type="small">
          {t('attendanceAnnouncement.testQueued', { email: testRecipient })}
        </ThemedText>
      )}
      {queued !== null && (
        <ThemedText accessibilityLiveRegion="polite" type="smallBold">
          {t('attendanceAnnouncement.queued', { count: queued })}
        </ThemedText>
      )}
      {error && (
        <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      )}
      {!!history.length && (
        <>
          <ThemedText type="smallBold">{t('attendanceAnnouncement.history')}</ThemedText>
          {history.map((item) => (
            <View key={item.id}>
              <ThemedText type="smallBold">{item.subject}</ThemedText>
              <ThemedText type="small">
                {t('attendanceAnnouncement.queued', { count: item.recipientCount })}
              </ThemedText>
            </View>
          ))}
        </>
      )}
    </View>
  );
}
