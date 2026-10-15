import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { operationsTimeCandidates } from '@/lib/operations';
export { operationsTimeCandidates } from '@/lib/operations';

export function operationTimelineTicks(
  start: number,
  end: number,
  dayStart: number,
  closingTime?: number,
) {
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

/** Docked today-only playback controls; detail controls expand without crowding phones. */
export function OperationsTimelineControls({
  start,
  end,
  at,
  live,
  monitoring,
  playing,
  precise,
  dayStart,
  dayEnd,
  timezone,
  closingTime,
  clock,
  onPrecise,
  onMove,
  onReplay,
  onLive,
}: {
  start: number;
  end: number;
  at: number;
  live: boolean;
  monitoring: boolean;
  playing: boolean;
  precise: string;
  dayStart: number;
  dayEnd: number;
  timezone: string;
  closingTime?: number;
  clock: (time: number) => string;
  onPrecise: (text: string) => void;
  onMove: (time: number) => void;
  onReplay: () => void;
  onLive: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [occurrence, setOccurrence] = useState(0);
  const candidates = useMemo(
    () =>
      operationsTimeCandidates(precise, dayStart, dayEnd, timezone).filter(
        (time) => time >= start && time <= end,
      ),
    [precise, dayStart, dayEnd, timezone, start, end],
  );
  const axisEnd = Math.max(end, closingTime ?? dayEnd);
  const label = (time: number) => (time === dayEnd ? '24:00' : clock(time));
  return (
    <View
      testID="operations-timeline-dock"
      style={{ backgroundColor: theme.background, borderTopWidth: 1, borderColor: theme.border }}
    >
      <View style={styles.dock}>
        <View style={styles.row}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            {t(
              live
                ? monitoring
                  ? 'operations.room.liveMonitoring'
                  : 'operations.room.latest'
                : 'operations.room.recorded',
            )}{' '}
            · {clock(at)}
          </ThemedText>
          <Button
            title={t(playing ? 'operations.room.pause' : 'operations.room.replay')}
            variant="secondary"
            textStyle={{ color: theme.text }}
            onPress={onReplay}
          />
          <Button
            title={t('operations.room.live')}
            variant="secondary"
            textStyle={{ color: theme.text }}
            onPress={onLive}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={t('operations.room.timelineControls')}
            onPress={() => setExpanded(!expanded)}
            style={styles.more}
          >
            <ThemedText>{expanded ? '⌄' : '⌃'}</ThemedText>
          </Pressable>
        </View>
        {expanded && (
          <>
            <ThemedText type="small">
              {t('operations.room.coverage', { time: clock(start) })}
            </ThemedText>
            <View style={styles.row}>
              <Button
                title="−15 min"
                variant="secondary"
                textStyle={{ color: theme.text }}
                onPress={() => onMove(at - 900000)}
                disabled={at <= start}
              />
              <Button
                title="+15 min"
                variant="secondary"
                textStyle={{ color: theme.text }}
                onPress={() => onMove(at + 900000)}
                disabled={at >= end}
              />
              <TextInput
                accessibilityLabel={t('operations.room.precise')}
                placeholder="13:15"
                maxLength={5}
                autoCapitalize="none"
                autoCorrect={false}
                value={precise}
                onChangeText={onPrecise}
                style={{
                  padding: 8,
                  width: 72,
                  borderRadius: 8,
                  borderWidth: 1,
                  color: theme.text,
                  borderColor: theme.textSecondary,
                }}
              />
              <Button
                title={t('operations.room.go')}
                variant="secondary"
                textStyle={{ color: theme.text }}
                disabled={!candidates.length}
                onPress={() => onMove(candidates[Math.min(occurrence, candidates.length - 1)])}
              />
            </View>
            <ThemedText type="small">{t('operations.room.precise')}</ThemedText>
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
                      index
                        ? 'operations.room.secondOccurrence'
                        : 'operations.room.firstOccurrence',
                    )}
                    variant="secondary"
                    textStyle={{ color: theme.text }}
                    onPress={() => setOccurrence(index)}
                    accessibilityState={{ selected: occurrence === index }}
                  />
                ))}
              </View>
            )}
          </>
        )}
        <View
          accessibilityLabel={t('operations.room.timeline')}
          style={{ flexDirection: 'row', gap: 3 }}
        >
          {operationTimelineTicks(start, axisEnd, dayStart, closingTime).map((time) => {
            return (
              <Pressable
                key={time}
                accessibilityRole="button"
                accessibilityLabel={
                  time <= end ? label(time) : t('operations.room.futureTick', { time: label(time) })
                }
                disabled={time > end}
                onPress={() => onMove(time)}
                style={{
                  flex: 1,
                  minHeight: 20,
                  borderRadius: 3,
                  backgroundColor: time <= at ? theme.brand : theme.backgroundSelected,
                  opacity: time > end ? 0.4 : 1,
                }}
              />
            );
          })}
        </View>
        <ThemedText type="small">
          {clock(start)} — {label(axisEnd)} · {t('operations.room.todayOnly')}
        </ThemedText>
        <ThemedText type="small">
          {closingTime
            ? t('operations.room.closingAt', { time: label(closingTime) })
            : t('operations.room.dayBoundary')}
        </ThemedText>
        <ThemedText type="small">{t('operations.room.futureLegend')}</ThemedText>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  dock: { padding: 12, gap: 8, width: '100%', maxWidth: 1250, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  more: { padding: 8, minWidth: 32, alignItems: 'center' },
});
