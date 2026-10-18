import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch, View } from 'react-native';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { AttendanceAnnouncementComposer } from '@/components/attendance-announcement-composer';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getAttendanceMessages,
  retryAttendanceDelivery,
  setAttendanceReminders,
} from '@/lib/api/attendance';

const PRESETS = [10080, 1440, 60, 15];

/** Owner-only settings; the backend separately enforces ownership on every call. */
export function AttendanceMessages({
  occurrenceId,
  editable = true,
}: {
  occurrenceId: string;
  editable?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [data, setData] = useState<Awaited<ReturnType<typeof getAttendanceMessages>> | null>(null);
  const [offsets, setOffsets] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDeliveries, setShowDeliveries] = useState(false);
  const [showComposer, setShowComposer] = useState(false);
  const load = useCallback(async () => {
    try {
      const result = await getAttendanceMessages(occurrenceId);
      setData(result);
      setOffsets(result.offsetsMinutes);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '');
    }
  }, [occurrenceId]);
  useEffect(() => {
    let active = true;
    void getAttendanceMessages(occurrenceId).then(
      (result) => {
        if (!active) return;
        setData(result);
        setOffsets(result.offsetsMinutes);
        setError(null);
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '');
      },
    );
    return () => {
      active = false;
    };
  }, [occurrenceId]);
  async function save() {
    setBusy(true);
    try {
      await setAttendanceReminders(occurrenceId, offsets);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }
  async function retry(id: string) {
    setBusy(true);
    try {
      await retryAttendanceDelivery(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      testID="attendance-messages"
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 8,
        padding: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <ThemedText type="smallBold" style={{ fontSize: 20, lineHeight: 26 }}>
        {t('attendanceMessages.title')}
      </ThemedText>
      <ThemedText type="small">{t('attendanceMessages.help')}</ThemedText>
      {data &&
        [...new Set([...PRESETS, ...offsets])]
          .sort((a, b) => b - a)
          .map((offset) => (
            <View
              key={offset}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: Spacing.two,
              }}
            >
              <ThemedText>
                {t(`attendanceMessages.offset.${offset}`, {
                  defaultValue: t('attendanceMessages.minutes', { count: offset }),
                })}
              </ThemedText>
              <Switch
                accessibilityLabel={t('attendanceMessages.minutes', { count: offset })}
                value={offsets.includes(offset)}
                disabled={busy || !editable || (!offsets.includes(offset) && offsets.length >= 4)}
                onValueChange={(on) =>
                  setOffsets((current) =>
                    on ? [...current, offset] : current.filter((v) => v !== offset),
                  )
                }
              />
            </View>
          ))}
      {data && editable && (
        <Button title={t('common.save')} variant="secondary" loading={busy} onPress={save} />
      )}
      {editable && (
        <Button
          title={t('attendanceAnnouncement.open')}
          variant="secondary"
          onPress={() => setShowComposer((value) => !value)}
        />
      )}
      {editable && showComposer && (
        <AttendanceAnnouncementComposer occurrenceId={occurrenceId} onQueued={() => void load()} />
      )}
      <Button
        title={t('attendanceMessages.refresh')}
        variant="ghost"
        disabled={busy}
        onPress={() => void load()}
      />
      {error !== null && (
        <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
          {error || t('common.error')}
        </ThemedText>
      )}
      {data && (
        <ThemedText type="small">
          {t('attendanceMessages.recent', { count: data.deliveries.length })}
        </ThemedText>
      )}
      {data && (
        <Button
          title={t('attendanceMessages.details')}
          variant="ghost"
          onPress={() => setShowDeliveries((value) => !value)}
        />
      )}
      {showDeliveries &&
        data?.deliveries.slice(0, 20).map((d) => (
          <View key={d.id} style={{ gap: Spacing.one }}>
            <ThemedText type="smallBold">
              {d.recipientName || d.recipientEmail || t('attendance.unnamedGuest')}
            </ThemedText>
            <ThemedText type="small">
              {t(`attendanceMessages.kind.${d.type}`, {
                defaultValue: t('attendanceMessages.message'),
              })}{' '}
              ·{' '}
              {t(`attendanceMessages.status.${d.status}`, {
                defaultValue: t('attendanceMessages.message'),
              })}
            </ThemedText>
          </View>
        ))}
      {data?.deliveries
        .filter((d) => ['failed', 'suppressed'].includes(d.status))
        .map((d) => (
          <View key={d.id} style={{ gap: Spacing.one }}>
            <ThemedText type="small">
              {d.recipientName || d.recipientEmail}:{' '}
              {t(`attendanceMessages.kind.${d.type}`, {
                defaultValue: t('attendanceMessages.message'),
              })}{' '}
              ·{' '}
              {t(`attendanceMessages.reason.${d.reason}`, {
                defaultValue: t('attendanceMessages.failed'),
              })}
            </ThemedText>
            <Button
              title={t('attendanceMessages.retry')}
              variant="secondary"
              disabled={busy}
              onPress={() => void retry(d.id)}
            />
          </View>
        ))}
    </View>
  );
}
