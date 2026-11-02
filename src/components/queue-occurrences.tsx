import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { Button } from '@/components/button';
import { DiscoverabilityLink } from '@/components/discoverability-link';
import { AttendanceMessages } from '@/components/attendance-messages';
import { DateInput } from '@/components/date-input';
import { OccurrenceDatesEditor } from '@/components/occurrence-dates-editor';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TimeInput } from '@/components/time-input';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/contexts/locale';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api-client';
import { lhref } from '@/lib/i18n/href';
import { formatDateTime } from '@/lib/datetime';
import { buildOccurrenceInstant, toLocalDateAndTime } from '@/lib/occurrence-dates';
import {
  cancelAttendanceOccurrence,
  createAttendanceOccurrences,
  getQueueOccurrences,
  updateAttendanceOccurrence,
  type AttendanceOccurrence,
} from '@/lib/api/attendance';

type Props = {
  queueId: string;
  /** Parsed queue capacity applied to newly added dates (null = unlimited). */
  capacity?: number | null;
};

type Schedule = { upcoming: AttendanceOccurrence[]; past: AttendanceOccurrence[] };
type EditDraft = { id: string; date: string; start: string; end: string };

/** Known backend refusals get a human sentence; anything else keeps detail. */
function scheduleErrorMessage(e: unknown, t: (key: string) => string): string {
  if (e instanceof ApiError) {
    if (e.code === 'duplicate') return t('attendance.dates.duplicateDate');
    if (e.code === 'invalid_state') return t('attendance.dates.notEditable');
  }
  return e instanceof Error ? e.message : t('common.error');
}

/**
 * The owner's schedule panel: upcoming dates and the past dates pinned as
 * history (past events stay visible because the public feed hides them), the
 * multi-date add form, per-date editing and cancellation. A cancelled or
 * finished date keeps its row and roster; it just stops being bookable.
 */
export function QueueOccurrencesSection({ queueId, capacity = null }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale } = useLocale();
  const [schedule, setSchedule] = useState<Schedule>({ upcoming: [], past: [] });
  const [draftDates, setDraftDates] = useState<string[]>([]);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:00');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [messagesId, setMessagesId] = useState<string | null>(null);
  // The clock is read when the schedule loads, never during render (React
  // Compiler purity); rows (and forward-only validation) compare against it.
  const [nowMs, setNowMs] = useState(0);

  const load = useCallback(async () => {
    const now = Date.now();
    setNowMs(now);
    try {
      const occurrences = await getQueueOccurrences(queueId, locale);
      const upcoming = occurrences
        .filter((occurrence) => new Date(occurrence.endsAt).getTime() >= now)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const past = occurrences
        .filter((occurrence) => new Date(occurrence.endsAt).getTime() < now)
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
      setSchedule({ upcoming, past });
    } catch (e) {
      setError(scheduleErrorMessage(e, t));
    }
  }, [queueId, locale, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Instants for the draft fields; null + message when they are not usable. */
  function draftInstants(date: string, start: string, end: string) {
    const startsAt = buildOccurrenceInstant(date, start);
    const endsAt = buildOccurrenceInstant(date, end);
    if (!startsAt || !endsAt || new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setError(t('attendance.dates.endAfterStart'));
      return null;
    }
    if (nowMs > 0 && new Date(startsAt).getTime() <= nowMs) {
      setError(t('attendance.dates.pastDate'));
      return null;
    }
    return { startsAt, endsAt };
  }

  async function handleAdd() {
    if (draftDates.length === 0) return;
    setError(null);
    setNotice(null);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const occurrences = [];
    for (const date of draftDates) {
      const instants = draftInstants(date, startTime, endTime);
      if (!instants) return; // draftInstants reported why
      occurrences.push({ ...instants, timezone, capacity });
    }
    setAdding(true);
    try {
      const result = await createAttendanceOccurrences(queueId, occurrences, locale);
      setNotice(
        result.skipped > 0
          ? t('attendance.dates.addedSkipped', {
              added: result.occurrences.length,
              skipped: result.skipped,
            })
          : t('attendance.dates.added', { added: result.occurrences.length }),
      );
      setDraftDates([]);
      await load();
    } catch (e) {
      setError(scheduleErrorMessage(e, t));
    } finally {
      setAdding(false);
    }
  }

  function startEdit(occurrence: AttendanceOccurrence) {
    const start = toLocalDateAndTime(occurrence.startsAt);
    const end = toLocalDateAndTime(occurrence.endsAt);
    setError(null);
    setNotice(null);
    setEditing({ id: occurrence.id, date: start.date, start: start.time, end: end.time });
  }

  async function handleSaveEdit(occurrence: AttendanceOccurrence) {
    if (!editing) return;
    setError(null);
    setNotice(null);
    const instants = draftInstants(editing.date, editing.start, editing.end);
    if (!instants) return;
    setSavingEdit(true);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      await updateAttendanceOccurrence(occurrence.id, { ...instants, timezone });
      setEditing(null);
      setNotice(t('attendance.dates.edited'));
      await load();
    } catch (e) {
      setError(scheduleErrorMessage(e, t));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleCancel(occurrence: AttendanceOccurrence) {
    setCancellingId(occurrence.id);
    setError(null);
    setNotice(null);
    try {
      await cancelAttendanceOccurrence(occurrence.id);
      await load();
    } catch (e) {
      setError(scheduleErrorMessage(e, t));
    } finally {
      setCancellingId(null);
    }
  }

  function renderRow(occurrence: AttendanceOccurrence, isPast: boolean) {
    const cancelled = occurrence.status === 'cancelled';
    // A date that already started is frozen (the backend refuses it too).
    const editable =
      nowMs > 0 && !isPast && !cancelled && new Date(occurrence.startsAt).getTime() > nowMs;
    if (editing?.id === occurrence.id) {
      return (
        <View
          key={occurrence.id}
          style={[styles.row, styles.editRow, { borderColor: theme.border }]}
        >
          <View style={styles.editField}>
            <DateInput value={editing.date} onChange={(date) => setEditing({ ...editing, date })} />
          </View>
          <View style={styles.timeRow}>
            <TimeInput
              value={editing.start}
              onChange={(start) => setEditing({ ...editing, start })}
            />
            <ThemedText>–</ThemedText>
            <TimeInput value={editing.end} onChange={(end) => setEditing({ ...editing, end })} />
          </View>
          <View style={styles.actionsRow}>
            <Button
              title={t('common.save')}
              loading={savingEdit}
              disabled={savingEdit}
              onPress={() => handleSaveEdit(occurrence)}
            />
            <Button
              title={t('common.cancel')}
              variant="secondary"
              disabled={savingEdit}
              onPress={() => setEditing(null)}
            />
          </View>
        </View>
      );
    }
    return (
      <View key={occurrence.id} style={{ gap: Spacing.one }}>
        <View style={[styles.row, { borderColor: theme.border }, isPast && styles.pastRow]}>
          <View style={styles.rowInfo}>
            <ThemedText style={isPast ? { opacity: 0.6 } : undefined}>
              {formatDateTime(occurrence.startsAt, locale)}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('attendance.dates.going', { count: occurrence.goingCount })}
              {cancelled ? ` · ${t('attendance.dates.cancelledBadge')}` : ''}
              {isPast && !cancelled ? ` · ${t('attendance.dates.pastBadge')}` : ''}
            </ThemedText>
          </View>
          {editable && (
            <View style={styles.actionsRow}>
              <Button
                title={t('common.edit')}
                variant="secondary"
                disabled={editing !== null || cancellingId !== null}
                onPress={() => startEdit(occurrence)}
              />
              <Button
                title={t('attendance.dates.cancelDate')}
                variant="secondary"
                loading={cancellingId === occurrence.id}
                disabled={editing !== null || cancellingId !== null}
                onPress={() => handleCancel(occurrence)}
              />
            </View>
          )}
        </View>
        <View style={styles.actionsRow}>
          <Button
            title={t('common.open')}
            variant="ghost"
            onPress={() => router.push(lhref(`/events/${occurrence.id}`, locale) as never)}
          />
          <DiscoverabilityLink kind="event" id={occurrence.id} variant="ghost" />
        </View>
        <Button
          title={t('attendanceMessages.title')}
          variant="ghost"
          onPress={() => setMessagesId((id) => (id === occurrence.id ? null : occurrence.id))}
        />
        {!isPast && !cancelled && (
          <View style={styles.actionsRow}>
            <Button
              title={t('attendance.importParticipants')}
              variant="ghost"
              onPress={() =>
                router.push(
                  lhref(
                    `/owner/queues/${queueId}/attendees/import?occurrenceId=${occurrence.id}`,
                    locale,
                  ) as never,
                )
              }
            />
            <Button
              title={t('embed.action')}
              variant="ghost"
              onPress={() =>
                router.push(
                  lhref(
                    `/owner/queues/${queueId}/embed?occurrenceId=${occurrence.id}`,
                    locale,
                  ) as never,
                )
              }
            />
          </View>
        )}
        {isPast && !cancelled && (
          <Button
            title={t('attendance.feedbackOwner.open')}
            variant="ghost"
            onPress={() =>
              router.push(
                lhref(
                  `/owner/queues/${queueId}/feedback?occurrenceId=${occurrence.id}`,
                  locale,
                ) as never,
              )
            }
          />
        )}
        {!cancelled && (
          <Button
            title={t('funnel.open')}
            variant="ghost"
            onPress={() =>
              router.push(
                lhref(
                  `/owner/queues/${queueId}/funnel?occurrenceId=${occurrence.id}`,
                  locale,
                ) as never,
              )
            }
          />
        )}
        {messagesId === occurrence.id && (
          <AttendanceMessages occurrenceId={occurrence.id} editable={editable} />
        )}
      </View>
    );
  }

  return (
    <ThemedView style={styles.container}>
      {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
      {notice && (
        <ThemedText type="small" themeColor="textSecondary">
          {notice}
        </ThemedText>
      )}

      {schedule.upcoming.length === 0 && schedule.past.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('attendance.dates.empty')}
        </ThemedText>
      ) : null}

      {schedule.upcoming.length > 0 && (
        <ThemedText type="smallBold">{t('attendance.dates.upcoming')}</ThemedText>
      )}
      {schedule.upcoming.map((occurrence) => renderRow(occurrence, false))}

      {schedule.past.length > 0 && (
        <ThemedText type="smallBold">{t('attendance.dates.past')}</ThemedText>
      )}
      {schedule.past.map((occurrence) => renderRow(occurrence, true))}

      <ThemedView style={[styles.addBox, { borderColor: theme.border }]}>
        <ThemedText type="smallBold">{t('attendance.dates.addDates')}</ThemedText>
        <OccurrenceDatesEditor dates={draftDates} onChange={setDraftDates} disabled={adding} />
        <View style={styles.timeRow}>
          <ThemedText type="small">{t('attendance.dates.startTime')}</ThemedText>
          <TimeInput value={startTime} onChange={setStartTime} />
          <ThemedText type="small">{t('attendance.dates.endTime')}</ThemedText>
          <TimeInput value={endTime} onChange={setEndTime} />
        </View>
        <Button
          title={t('attendance.dates.addDates')}
          loading={adding}
          disabled={adding || draftDates.length === 0}
          onPress={handleAdd}
        />
      </ThemedView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.two, backgroundColor: 'transparent' },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.two,
    backgroundColor: 'transparent',
  },
  editRow: { flexDirection: 'column', alignItems: 'stretch' },
  editField: { alignSelf: 'stretch' },
  pastRow: { backgroundColor: 'transparent' },
  rowInfo: { flex: 1, minWidth: 160, gap: 2, backgroundColor: 'transparent' },
  actionsRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  addBox: {
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.two,
    backgroundColor: 'transparent',
  },
  timeRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' },
});
