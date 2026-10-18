import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { OperatorPressureChart } from './operator-pressure-chart';
import { OperationsRangeHandle } from './operations-range-handle';
import {
  operationsTimeCandidates,
  moveOperationsBoundary,
  type PressurePoint,
  type OperationsRange,
} from '@/lib/operations';
import { Pause, Play, ArrowRight } from 'lucide-react-native';
export { operationsTimeCandidates } from '@/lib/operations';
type SlotInterval = { from: number; to: number; minutes: number };
const TRACK_HEIGHT = 44;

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
  scenarioInterval,
  clock,
  onPrecise,
  onMove,
  onReplay,
  onRangeChange,
  pressure,
  rangeLimit,
  onRangeDragStart,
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
  scenarioInterval?: { from: number; to: number };
  clock: (time: number) => string;
  onPrecise: (text: string) => void;
  onMove: (time: number) => void;
  onReplay: () => void;
  onRangeChange?: (range: OperationsRange) => void;
  pressure?: PressurePoint[];
  rangeLimit?: number;
  onRangeDragStart?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [occurrence, setOccurrence] = useState(0);
  const [trackWidth, setTrackWidth] = useState(0);
  const [preview, setPreview] = useState<OperationsRange | null>(null);
  const drag = useRef<{
    range: OperationsRange;
    edge: 'from' | 'to';
    value: OperationsRange;
  } | null>(null);
  const candidates = useMemo(
    () =>
      operationsTimeCandidates(precise, dayStart, dayEnd, timezone).filter(
        (time) => time >= start && time <= end,
      ),
    [precise, dayStart, dayEnd, timezone, start, end],
  );
  const axisEnd = Math.max(start, timelineEnd ?? closingTime ?? dayEnd);
  const ticks = operationTimelineTicks(start, axisEnd, dayStart, closingTime, slotHistory);
  const selected = preview ?? scenarioInterval;
  const validRange =
    selected &&
    Number.isFinite(selected.from) &&
    Number.isFinite(selected.to) &&
    selected.from < selected.to;
  const position = (time: number) =>
    Math.max(0, Math.min(100, (100 * (time - start)) / Math.max(1, axisEnd - start)));
  const bounds = { from: start, to: Math.min(rangeLimit ?? end, axisEnd) };
  const adjust = (edge: 'from' | 'to', value: number) => {
    if (scenarioInterval)
      onRangeChange?.(moveOperationsBoundary(scenarioInterval, edge, value, bounds));
  };
  const step = Number(replayStep);
  const validStep = replayStep.trim() !== '' && Number.isFinite(step) && step > 0 && step <= 1440;
  const label = (time: number) =>
    time === dayEnd && clock(time) === '00:00' ? '24:00' : clock(time);
  return (
    <View
      testID="operations-timeline-dock"
      style={{ backgroundColor: theme.background, borderTopWidth: 1, borderColor: theme.border }}
    >
      <View style={styles.dock}>
        <View
          style={{ position: 'relative', marginHorizontal: 12 }}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          testID="operations-timeline-track"
        >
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
                      : t(
                          time > end ? 'operations.room.futureTick' : 'operations.room.missingTick',
                          {
                            time: label(time),
                          },
                        )
                  }
                  disabled={!available}
                  accessibilityState={{
                    disabled: !available,
                    selected:
                      available &&
                      time <= at &&
                      (index === ticks.length - 1 || at < ticks[index + 1]),
                  }}
                  hitSlop={{ top: 6, bottom: 6 }}
                  onPress={() => onMove(time)}
                  style={{
                    flex: index < ticks.length - 1 ? ticks[index + 1] - time : 0,
                    width: index === ticks.length - 1 ? 3 : undefined,
                    borderRightWidth: index < ticks.length - 1 ? 1 : 0,
                    borderRightColor: theme.background,
                    minHeight: TRACK_HEIGHT,
                    borderRadius: 3,
                    backgroundColor: time <= at ? theme.timelineProgress : theme.backgroundSelected,
                    opacity: available ? 1 : 0.25,
                  }}
                />
              );
            })}
          </View>
          {pressure && (
            <View
              pointerEvents="none"
              testID="operations-timeline-chart-overlay"
              style={StyleSheet.absoluteFill}
            >
              <OperatorPressureChart
                name={t('operations.room.overallPressure')}
                points={pressure}
                from={start}
                to={axisEnd}
                clock={clock}
                compact
                height={TRACK_HEIGHT}
                axis={false}
                guides={false}
                edgeToEdge
                testID="operations-overall-pressure"
              />
            </View>
          )}
          <View
            pointerEvents="none"
            testID="operations-timeline-axis"
            style={{
              position: 'absolute',
              top: 2,
              zIndex: 1,
              left: 16,
              right: 16,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            <ThemedText type="small" style={styles.edgeTime}>
              {clock(start)}
            </ThemedText>
            <ThemedText type="small" style={styles.edgeTime}>
              {label(axisEnd)}
            </ThemedText>
          </View>
          <View
            pointerEvents="none"
            testID="operations-timeline-cursor"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${position(at)}%`,
              borderLeftWidth: 2,
              borderColor: theme.timelineCursor,
            }}
          />
          {validRange && selected.to > start && selected.from < axisEnd && (
            <View
              testID="scenario-timeline-interval"
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: -3,
                bottom: -3,
                left: `${position(selected.from)}%`,
                width: `${Math.max(0, position(selected.to) - position(selected.from))}%`,
                borderTopWidth: 2,
                borderBottomWidth: 2,
                borderLeftWidth: 0,
                borderRightWidth: 0,
                borderColor: theme.timelineCursor,
              }}
            />
          )}
          {validRange &&
            onRangeChange &&
            (['from', 'to'] as const).map((edge) => (
              <View
                key={edge}
                testID={`operations-range-handle-${edge}`}
                style={{
                  position: 'absolute',
                  left: `${position(selected[edge])}%`,
                  top: 0,
                  bottom: 0,
                  width: 44,
                  justifyContent: 'center',
                  marginLeft: -22,
                }}
              >
                {preview && (
                  <ThemedText
                    type="small"
                    style={{
                      position: 'absolute',
                      bottom: 46,
                      left: edge === 'from' ? 0 : undefined,
                      right: edge === 'to' ? 0 : undefined,
                      minWidth: 45,
                      backgroundColor: theme.background,
                    }}
                  >
                    {label(selected[edge])}
                  </ThemedText>
                )}
                <OperationsRangeHandle
                  label={t(
                    edge === 'from'
                      ? 'operations.room.rangeStartHandle'
                      : 'operations.room.rangeEndHandle',
                  )}
                  value={selected[edge]}
                  minimum={bounds.from}
                  maximum={bounds.to}
                  text={label(selected[edge])}
                  onStart={() => {
                    onRangeDragStart?.();
                    // The custom handle invokes this only on pointer/native grant,
                    // never while rendering; the ref holds the gesture's origin.
                    // eslint-disable-next-line react-hooks/refs
                    drag.current = { range: { ...selected }, edge, value: { ...selected } };
                  }}
                  onDrag={(dx) => {
                    const current = drag.current;
                    if (!current || !trackWidth) return;
                    const target = current.range[edge] + (dx / trackWidth) * (axisEnd - start);
                    const nearest = ticks.reduce(
                      (best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best),
                      ticks[0] ?? target,
                    );
                    const snapped =
                      (Math.abs(nearest - target) * trackWidth) / (axisEnd - start) <= 5
                        ? nearest
                        : target;
                    current.value = moveOperationsBoundary(current.range, edge, snapped, bounds);
                    setPreview(current.value);
                  }}
                  onEnd={() => {
                    const current = drag.current;
                    drag.current = null;
                    setPreview(null);
                    if (current) onRangeChange(current.value);
                  }}
                  onCancel={() => {
                    drag.current = null;
                    setPreview(null);
                  }}
                  onStep={(minutes) => adjust(edge, selected[edge] + minutes * 60000)}
                />
              </View>
            ))}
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
              icon={ArrowRight}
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
  edgeTime: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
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
