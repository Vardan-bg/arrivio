import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { operationsTimeCandidates } from '@/lib/operations';
import { Pause, Play } from 'lucide-react-native';
export { operationsTimeCandidates } from '@/lib/operations';
type SlotInterval = { from: number; to: number; minutes: number };

export function operationTimelineTicks(
  start: number,
  end: number,
  dayStart: number,
  closingTime?: number,
  slotHistory: SlotInterval[] = [],
) {
  const configured = slotHistory.filter(
    (slot) =>
      Number.isFinite(slot.minutes) && slot.minutes >= 1 && slot.to > start && slot.from < end,
  );
  if (configured.length) {
    const ticks = new Set<number>([start, end]);
    for (const slot of configured) {
      const first = Math.max(start, slot.from);
      const last = Math.min(end, slot.to);
      ticks.add(first);
      ticks.add(last);
      const step = slot.minutes * 60000;
      for (let time = first + step; time < last; time += step) ticks.add(time);
    }
    return [...ticks].sort((a, b) => a - b);
  }
  const span = end - start;
  const step = (span <= 6 * 3600000 ? 15 : span <= 12 * 3600000 ? 30 : 60) * 60000;
  const ticks: number[] = [];
  for (let time = dayStart + Math.ceil((start - dayStart) / step) * step; time <= end; time += step)
    ticks.push(time);
  // Keep the configured closing instant selectable even when it is off the regular grid.
  if (closingTime !== undefined && closingTime >= start && closingTime <= end) {
    if (!ticks.includes(closingTime)) ticks.push(closingTime);
    ticks.sort((a, b) => a - b);
  }
  // A newly opened recording may not yet contain any regular tick.
  return ticks.length ? ticks : [start];
}

/** Docked selected-day playback controls with a compact, always-visible time entry. */
export function OperationsTimelineControls({
  start,
  end,
  at,
  playing,
  replayStep,
  onReplayStep,
  precise,
  dayStart,
  dayEnd,
  timezone,
  closingTime,
  slotHistory,
  timelineEnd,
  availableIntervals,
  clock,
  onPrecise,
  onMove,
  onReplay,
}: {
  start: number;
  end: number;
  at: number;
  playing: boolean;
  replayStep: string;
  onReplayStep: (text: string) => void;
  precise: string;
  dayStart: number;
  dayEnd: number;
  timezone: string;
  closingTime?: number;
  slotHistory?: SlotInterval[];
  timelineEnd?: number;
  availableIntervals?: { from: number; to: number }[];
  clock: (time: number) => string;
  onPrecise: (text: string) => void;
  onMove: (time: number) => void;
  onReplay: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [occurrence, setOccurrence] = useState(0);
  const candidates = useMemo(
    () =>
      operationsTimeCandidates(precise, dayStart, dayEnd, timezone).filter(
        (time) => time >= start && time <= end,
      ),
    [precise, dayStart, dayEnd, timezone, start, end],
  );
  const axisEnd = Math.max(start, timelineEnd ?? closingTime ?? dayEnd);
  const ticks = operationTimelineTicks(start, axisEnd, dayStart, closingTime, slotHistory);
  const step = Number(replayStep);
  const validStep = replayStep.trim() !== '' && Number.isFinite(step) && step > 0 && step <= 1440;
  const label = (time: number) => (time === dayEnd ? '24:00' : clock(time));
  return (
    <View
      testID="operations-timeline-dock"
      style={{ backgroundColor: theme.background, borderTopWidth: 1, borderColor: theme.border }}
    >
      <View style={styles.dock}>
        <View accessibilityLabel={t('operations.room.timeline')} style={{ flexDirection: 'row' }}>
          {ticks.map((time, index) => {
            const available =
              time <= end &&
              (!availableIntervals ||
                availableIntervals.some((row) => row.from <= time && time < row.to));
            return (
              <Pressable
                key={time}
                accessibilityRole="button"
                accessibilityLabel={
                  available
                    ? label(time)
                    : t(time > end ? 'operations.room.futureTick' : 'operations.room.missingTick', {
                        time: label(time),
                      })
                }
                disabled={!available}
                onPress={() => onMove(time)}
                style={{
                  flex: index < ticks.length - 1 ? ticks[index + 1] - time : 0,
                  width: index === ticks.length - 1 ? 3 : undefined,
                  borderRightWidth: index < ticks.length - 1 ? 1 : 0,
                  borderRightColor: theme.background,
                  minHeight: 20,
                  borderRadius: 3,
                  backgroundColor: time <= at ? theme.brand : theme.backgroundSelected,
                  opacity: available ? 1 : 0.25,
                }}
              />
            );
          })}
        </View>
        <View
          testID="operations-timeline-axis"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <ThemedText type="small">{clock(start)}</ThemedText>
          <ThemedText type="small">{label(axisEnd)}</ThemedText>
        </View>
        <View
          testID="operations-timeline-actions"
          style={[styles.row, { justifyContent: 'space-between' }]}
        >
          <View style={styles.group}>
            <ThemedText type="small">{t('operations.room.replayStep')}</ThemedText>
            <TextInput
              accessibilityLabel={t('operations.room.replayStep')}
              value={replayStep}
              onChangeText={onReplayStep}
              keyboardType="decimal-pad"
              style={[styles.stepInput, { color: theme.text, borderColor: theme.border }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(playing ? 'operations.room.pause' : 'operations.room.replay')}
              disabled={!playing && (!validStep || Math.min(end, axisEnd) <= start)}
              onPress={onReplay}
              style={[
                styles.icon,
                { borderColor: theme.buttonBorder, opacity: playing || validStep ? 1 : 0.4 },
              ]}
            >
              {playing ? (
                <Pause size={20} color={theme.text} />
              ) : (
                <Play size={20} color={theme.text} />
              )}
            </Pressable>
          </View>
          <View style={styles.group}>
            <Button
              title={t('operations.room.go')}
              accessibilityRole="button"
              variant="secondary"
              style={{ paddingHorizontal: 10, minHeight: 40 }}
              textStyle={{ fontSize: 13 }}
              disabled={!candidates.length}
              onPress={() => onMove(candidates[Math.min(occurrence, candidates.length - 1)])}
            />
            <TextInput
              accessibilityLabel={t('operations.room.precise')}
              placeholder="13:15"
              maxLength={5}
              autoCapitalize="none"
              autoCorrect={false}
              value={precise}
              onChangeText={onPrecise}
              onSubmitEditing={() => {
                if (candidates.length)
                  onMove(candidates[Math.min(occurrence, candidates.length - 1)]);
              }}
              style={{
                padding: 8,
                width: 64,
                minHeight: 40,
                borderRadius: 8,
                borderWidth: 1,
                color: theme.text,
                borderColor: theme.textSecondary,
              }}
            />
          </View>
        </View>
        {!validStep && (
          <ThemedText type="small">{t('operations.room.invalidReplayStep')}</ThemedText>
        )}
        {!candidates.length && (
          <ThemedText type="small">
            {t('operations.room.invalidTime', { start: clock(start), end: clock(end) })}
          </ThemedText>
        )}
        {candidates.length > 1 && (
          <View style={styles.row}>
            <ThemedText type="small">{t('operations.room.repeatedTime')}</ThemedText>
            {[0, 1].map((index) => (
              <Button
                key={index}
                title={t(
                  index ? 'operations.room.secondOccurrence' : 'operations.room.firstOccurrence',
                )}
                variant="secondary"
                textStyle={{ color: theme.text }}
                onPress={() => setOccurrence(index)}
                accessibilityState={{ selected: occurrence === index }}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  dock: { padding: 12, gap: 8, width: '100%', maxWidth: 1250, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepInput: { width: 44, minHeight: 40, padding: 6, borderWidth: 1, borderRadius: 8 },
  icon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
  },
});
