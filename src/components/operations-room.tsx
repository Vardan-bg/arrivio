import { LoadingIndicator } from '@/components/loading-indicator';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  Check,
  Clock3,
  Info,
  RefreshCw,
  Maximize2,
  Minimize2,
  BriefcaseBusiness,
  Cat,
} from '@/components/icons';
import { Button } from './button';
import { Segmented } from './segmented';
import { OperationsTimelineControls } from './operations-timeline';
import { OperationsTicketSign } from './operations-ticket-sign';
import { OperationsServingTicket } from './operations-serving-ticket';
import { OperatorPressureChart } from './operator-pressure-chart';
import { OperationsWhatIf, type OperationsScenarioDraft } from './operations-what-if';
import { OperationsRangeFields } from './operations-range-fields';
import { OperationsPet, OperationsPetHead } from './operations-pet';
import { OperationsWaitingHeads } from './operations-waiting-heads';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import { storage } from '@/lib/storage';
import {
  assignmentColor,
  operatorPressure,
  overallOperatorPressure,
  operationsWorkingRange,
  operationsRecordedEnd,
  type OperationsRange,
  queueClosingTime,
  queueHistoryCoverage,
  effective,
  ms,
  snapshot,
  scopeOperationsSnapshot,
  summarize,
  type OperationsTimeline,
} from '@/lib/operations';

export type OperationsMode = 'scene' | 'statistics' | 'whatIf';

const MINIFIED_VIEW_KEY = 'operationsRoom.minified';
type Mode = OperationsMode;
function useOperationsData(
  model: OperationsTimeline,
  at: number,
  queueId: string | undefined,
  from: number,
  to: number,
) {
  const organizationState = useMemo(() => snapshot(model, at), [model, at]);
  const state = useMemo(
    () => scopeOperationsSnapshot(organizationState, queueId, at, ms(model.dayEnd)),
    [organizationState, queueId, at, model.dayEnd],
  );
  const stats = useMemo(
    () =>
      Number.isFinite(from) &&
      Number.isFinite(to) &&
      to >= from &&
      queueHistoryCoverage(model, from, to, queueId) === 'complete'
        ? summarize(model, from, to, queueId)
        : null,
    [model, from, to, queueId],
  );
  return { state, stats };
}

export function OperationsRoom({
  model: recordedModel,
  queueId,
  sample = false,
  onRefresh,
  refreshing = false,
  liveNow,
  initialMode = 'scene',
  onModeChange,
  allowApply = false,
}: {
  model: OperationsTimeline;
  queueId?: string;
  sample?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  liveNow?: number;
  initialMode?: OperationsMode;
  onModeChange?: (mode: OperationsMode) => void;
  allowApply?: boolean;
}) {
  const model = useMemo(
    () =>
      liveNow === undefined
        ? recordedModel
        : { ...recordedModel, now: new Date(liveNow).toISOString() },
    [recordedModel, liveNow],
  );
  const { t } = useTranslation();
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const width = containerWidth ?? windowWidth;
  // Layout follows available width, including split views and resized windows.
  // Platform, touch/pointer type and shortest screen edge must not select a layout.
  const layout = width < 600 ? 'phone' : width < 1200 ? 'tablet' : 'desktop';
  // Size chooses the initial view; an explicit choice survives window resizing
  // and is remembered in device storage across reloads.
  const [minifiedOverride, setMinifiedOverride] = useState<boolean | null>(null);
  const minifiedTouched = useRef(false);
  useEffect(() => {
    void storage.get(MINIFIED_VIEW_KEY).then((stored) => {
      if (minifiedTouched.current) return;
      if (stored === 'minified' || stored === 'full') setMinifiedOverride(stored === 'minified');
    });
  }, []);
  // Landscape phones need compact rows too; wide tablet/full cards remain available manually.
  const compact = minifiedOverride ?? width < 1100;
  const toggleMinified = () => {
    minifiedTouched.current = true;
    const next = !compact;
    setMinifiedOverride(next);
    void storage.set(MINIFIED_VIEW_KEY, next ? 'minified' : 'full');
  };
  const miniColumns = compact && width >= 720 ? 2 : 1;
  const tablet = layout === 'tablet';
  const condensed = layout !== 'desktop' || compact;
  const narrow = (Math.min(width, 1250) - 24 - (miniColumns - 1) * 12) / miniColumns < 500;
  const measureContainer = (event: { nativeEvent: { layout: { width: number } } }) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setContainerWidth(next);
  };
  const [mode, setMode] = useState<Mode>(initialMode);
  // Recording may begin before opening (configuration/shift preparation). Use
  // the same historical working-day start as the default analysis interval.
  const workingRange = useMemo(() => operationsWorkingRange(model, queueId), [model, queueId]);
  const start = Math.max(ms(model.dayStart), Math.min(ms(model.now), workingRange.from));
  const historical = !!(model.date && model.today && model.date < model.today);
  const [live, setLive] = useState(!historical);
  const [cursor, setCursor] = useState(historical ? start : ms(model.now));
  const [playing, setPlaying] = useState(false);
  const [replayStepEntry, setReplayStepEntry] = useState<string | null>(null);
  const [professional, setProfessional] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [scenarioDraft, setScenarioDraft] = useState<OperationsScenarioDraft | null>(null);
  const [scenarioOpened, setScenarioOpened] = useState(initialMode === 'whatIf');
  const rangeKey = `${model.dayStart}/${queueId ?? ''}`;
  const [rangeChoice, setRangeChoice] = useState<{ key: string; value: OperationsRange } | null>(
    null,
  );
  const selectedRange = rangeChoice?.key === rangeKey ? rangeChoice.value : workingRange;
  const changeRange = (value: OperationsRange) => {
    setPlaying(false);
    setRangeChoice({ key: rangeKey, value });
  };
  const [showClosed, setShowClosed] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [preciseEntry, setPreciseEntry] = useState<{ day: string; text: string } | null>(null);
  const end = ms(model.now);
  const at = live ? end : Math.max(start, Math.min(end, cursor));
  const replayQueue = model.config.find(
    (config) =>
      config.kind === 'queue' &&
      (!queueId || config.entity_id === queueId) &&
      effective(config.effective_from, config.effective_to, at),
  );
  // This fallback is a UI playback step, never an assumed analytical service duration.
  const preciseTime =
    preciseEntry?.day === model.dayStart
      ? preciseEntry.text
      : new Intl.DateTimeFormat('en-GB', {
          timeZone: model.timezone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(at);
  function setPreciseTime(text: string) {
    setPreciseEntry({ day: model.dayStart, text });
  }
  // Scene follows replay from the recorded timeline start. Analysis edits must
  // never hide earlier work or cap Scene totals at the What-if interval's end.
  const from = mode === 'scene' ? start : selectedRange.from;
  const statsTo = mode === 'scene' ? at : selectedRange.to;
  const { state, stats } = useOperationsData(model, at, queueId, from, statsTo);
  const clock = (value: number) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone: model.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(value);
  const value = (n: number | null | undefined, incomplete = false) =>
    n == null ? '—' : (incomplete ? '≥' : '') + (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const name = (id: string | null, time = at) =>
    model.config.find(
      (a) =>
        a.kind === 'assignment' &&
        a.entity_id === id &&
        effective(a.effective_from, a.effective_to, time),
    )?.data.name ?? t('operations.room.unassigned');
  const border = { borderColor: theme.border, backgroundColor: theme.background };
  const selectedQueue = state?.queues.find((q) => q.entity_id === queueId);
  const sceneOperators =
    state?.operators.filter(
      (operator) =>
        operator.assignments.some((id) =>
          state.assignments.some((assignment) => assignment.entity_id === id),
        ) ||
        operator.serving.some((session) => !queueId || session.queue_id === queueId) ||
        operator.unresolvedServices.some((session) => !queueId || session.queue_id === queueId),
    ) ?? [];
  const overdueIds = new Set(state?.demand.pastScheduled.map((ticket) => ticket.ticket_id));
  const closingTime =
    selectedQueue?.data.working_hours && Object.keys(selectedQueue.data.working_hours).length
      ? (queueClosingTime(
          { ...selectedQueue.data, timezone: selectedQueue.data.timezone ?? model.timezone },
          ms(model.now),
        ) ?? undefined)
      : undefined;
  const lastChange = useMemo(() => {
    const values = [
      ...model.events.map((row) => row.at),
      ...model.config.flatMap((row) => [row.effective_from, row.effective_to]),
      ...model.eligibility.flatMap((row) => [row.effective_from, row.effective_to]),
      ...model.shifts.flatMap((row) => [row.started_at, row.ended_at]),
      ...model.availability.flatMap((row) => [row.started_at, row.ended_at]),
      ...model.sessions.flatMap((row) => [row.started_at, row.ended_at]),
    ];
    return values.reduce((latest, value) => {
      const time = value ? ms(value) : NaN;
      return time >= ms(model.dayStart) && time < ms(model.dayEnd) && time <= ms(model.now)
        ? Math.max(latest, time)
        : latest;
    }, ms(model.dayStart));
  }, [model]);
  const timelineEnd = Math.max(closingTime ?? ms(model.dayEnd), lastChange);
  const replayEnd = Math.max(start, Math.min(end, timelineEnd));
  const nominalStep = replayQueue?.data.slot_duration || 30;
  const automaticStep =
    historical && replayEnd - start < nominalStep * 60000
      ? Math.min(nominalStep, Math.max(1, Math.floor((replayEnd - start) / 60000 / 5)))
      : nominalStep;
  const replayStep = replayStepEntry ?? String(automaticStep);
  const replayMinutes = Number(replayStep);
  useEffect(() => {
    if (!playing || !Number.isFinite(replayMinutes) || replayMinutes <= 0 || replayMinutes > 1440)
      return;
    const timer = setInterval(
      () =>
        // Pure updater: reaching the end is observed by the effect below, so a
        // StrictMode double-invocation cannot double-fire the stop.
        setCursor((old) =>
          old + replayMinutes * 60000 >= replayEnd ? replayEnd : old + replayMinutes * 60000,
        ),
      500,
    );
    return () => clearInterval(timer);
  }, [playing, replayEnd, replayMinutes]);
  useEffect(() => {
    // Derived stop: the cursor reaching the replay end ends playback. Kept out
    // of the setCursor updater so that function stays pure.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (playing && cursor >= replayEnd) setPlaying(false);
  }, [playing, cursor, replayEnd]);
  const pressureTo = Math.min(at, closingTime ?? at);
  const pressure = useMemo(
    () =>
      mode === 'scene' && start < pressureTo ? operatorPressure(model, start, pressureTo) : null,
    [model, start, pressureTo, mode],
  );
  const overallPressure = useMemo(() => {
    const until = Math.min(end, timelineEnd);
    return start < until ? overallOperatorPressure(model, start, until, queueId) : [];
  }, [model, start, end, timelineEnd, queueId]);
  const selectionOutline = {
    outlineStyle: 'solid' as const,
    outlineColor: theme.text,
    outlineWidth: 2,
    outlineOffset: 3,
  };
  function move(time: number) {
    setPreciseEntry(null);
    setLive(false);
    setPlaying(false);
    setCursor(Math.max(start, Math.min(end, time)));
  }
  function metric(label: string, n: number | null | undefined, incomplete = false) {
    return (
      <View key={label} style={[styles.metric, border]}>
        <ThemedText type="small">{label}</ThemedText>
        <ThemedText style={styles.number}>{value(n, incomplete)}</ThemedText>
      </View>
    );
  }
  const timeline = (
    <OperationsTimelineControls
      start={start}
      end={end}
      at={at}
      timelineEnd={timelineEnd}
      scenarioInterval={mode !== 'scene' ? selectedRange : undefined}
      onRangeChange={mode !== 'scene' ? changeRange : undefined}
      onRangeDragStart={() => setPlaying(false)}
      pressure={overallPressure}
      rangeLimit={operationsRecordedEnd(model)}
      availableIntervals={model.config
        .filter((row) => row.kind === 'queue' && (!queueId || row.entity_id === queueId))
        .map((row) => ({
          from: Math.max(ms(row.effective_from), ms(model.coverageStart)),
          to: row.effective_to ? ms(row.effective_to) : ms(model.dayEnd),
        }))}
      playing={playing}
      replayStep={replayStep}
      onReplayStep={(text) => {
        setPlaying(false);
        setReplayStepEntry(text);
      }}
      precise={preciseTime}
      dayStart={ms(model.dayStart)}
      dayEnd={ms(model.dayEnd)}
      timezone={model.timezone}
      closingTime={closingTime}
      slotHistory={model.config
        .filter(
          (row) => row.kind === 'queue' && row.entity_id === (queueId ?? replayQueue?.entity_id),
        )
        .map((row) => ({
          from: ms(row.effective_from),
          to: row.effective_to ? ms(row.effective_to) : ms(model.dayEnd),
          minutes: row.data.slot_duration ?? 0,
        }))}
      clock={clock}
      onPrecise={setPreciseTime}
      onMove={move}
      onReplay={() => {
        setPreciseEntry(null);
        setLive(false);
        setCursor(playing ? at : at >= replayEnd ? start : at);
        setPlaying((p) => !p);
      }}
    />
  );
  if (
    !state ||
    !state.queues.some((row) => !queueId || row.entity_id === queueId) ||
    model.historyStatus === 'missing'
  )
    return (
      <View testID={`operations-layout-${layout}`} onLayout={measureContainer} style={{ flex: 1 }}>
        <ThemedText style={{ flex: 1, padding: 24 }}>
          {t('operations.room.missingHistory')}
        </ThemedText>
        {model.historyStatus !== 'missing' && timeline}
      </View>
    );
  return (
    <View
      testID={`operations-layout-${layout}`}
      onLayout={measureContainer}
      style={{ flex: 1, backgroundColor: theme.backgroundElement }}
    >
      <ScrollView
        testID="operations-content"
        style={{ backgroundColor: theme.backgroundElement }}
        contentContainerStyle={[
          styles.page,
          tablet && styles.tabletPage,
          compact && styles.compactPage,
        ]}
      >
        {model.historyStatus === 'partial' && (
          <ThemedText type="smallBold" style={{ color: theme.warning }}>
            {ms(model.coverageStart) > ms(model.dayStart) &&
            queueHistoryCoverage(model, ms(model.coverageStart), end, queueId) === 'complete'
              ? t('operations.room.historyBegins', { time: clock(ms(model.coverageStart)) })
              : t('operations.room.partialHistory')}
          </ThemedText>
        )}
        <View style={styles.heading}>
          <View
            style={
              condensed ? { gap: 2, flex: 1, minWidth: 0 } : { gap: 6, flexGrow: 1, flexBasis: 260 }
            }
          >
            {!condensed && (
              <ThemedText type="small" style={{ color: theme.brand }}>
                attnd.io / PRO
              </ThemedText>
            )}
            <ThemedText
              type={compact || layout === 'phone' ? 'smallBold' : 'title'}
              style={{
                fontSize: compact || layout === 'phone' ? 14 : tablet ? 24 : 32,
                lineHeight: compact || layout === 'phone' ? 20 : tablet ? 32 : 40,
              }}
            >
              {t('operations.room.title')}
            </ThemedText>
            <ThemedText
              type={condensed ? 'small' : 'default'}
              numberOfLines={condensed ? 1 : undefined}
            >
              {state.queues[0]?.data.name ?? t('operations.room.organization')} · {model.timezone}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('operations.room.info')}
            accessibilityState={{ expanded: showInfo }}
            onPress={() => setShowInfo((visible) => !visible)}
            style={{ padding: condensed ? 6 : 10 }}
          >
            <Info size={condensed ? 20 : 24} color={theme.text} />
          </Pressable>
          {onRefresh &&
            (condensed ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('operations.room.refresh')}
                disabled={refreshing}
                onPress={onRefresh}
                style={{ padding: 6 }}
              >
                {refreshing ? (
                  <LoadingIndicator size="small" color={theme.text} />
                ) : (
                  <RefreshCw size={20} color={theme.text} />
                )}
              </Pressable>
            ) : (
              <Button
                title={t('operations.room.refresh')}
                icon={RefreshCw}
                variant="secondary"
                textStyle={{ color: theme.text }}
                loading={refreshing}
                onPress={onRefresh}
              />
            ))}
        </View>
        {(!condensed || showInfo) && (
          <View
            style={[
              styles.notice,
              condensed && { padding: 10 },
              { backgroundColor: theme.premiumSoft },
            ]}
          >
            <ThemedText type="smallBold">
              {t(sample ? 'operations.room.sample' : 'operations.room.preview')}
            </ThemedText>
            {showInfo && <ThemedText type="small">{t('operations.room.progress')}</ThemedText>}
          </View>
        )}
        <Segmented<Mode>
          contrast
          value={mode}
          onChange={(next) => {
            setMode(next);
            onModeChange?.(next);
            if (next === 'whatIf') {
              setScenarioOpened(true);
              setLive(false);
              setCursor(at);
              setPlaying(false);
            }
          }}
          options={(['scene', 'statistics', 'whatIf'] as const).map((value) => ({
            value,
            label: t(`operations.room.${value}`),
          }))}
        />
        <View style={{ display: mode === 'scene' ? 'none' : 'flex' }}>
          <OperationsRangeFields model={model} value={selectedRange} onChange={changeRange} />
        </View>
        {showInfo && (
          <View style={[styles.panel, border]}>
            <ThemedText type="small">{t('operations.room.overallPressureHelp')}</ThemedText>
            <View style={styles.row}>
              {state.demand.pastScheduled.length > 0 && (
                <ThemedText type="small" style={{ color: theme.warning }}>
                  {t('operations.room.pastScheduled')}: {state.demand.pastScheduled.length}
                </ThemedText>
              )}
              <ThemedText type="small">
                {t('operations.room.laterToday')}: {state.demand.laterToday.length}
              </ThemedText>
              <ThemedText type="small">
                {t('operations.room.otherDayBookings')}: {state.demand.otherDay.length}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('operations.room.showClosed')}
                accessibilityState={{ expanded: showClosed }}
                onPress={() => setShowClosed(!showClosed)}
              >
                <ThemedText type="small" style={{ textDecorationLine: 'underline' }}>
                  {t('operations.room.derivedClosed')}:{' '}
                  {state.tickets.filter((ticket) => ticket.derived_closed).length}
                </ThemedText>
              </Pressable>
              {state.demand.unknown.length > 0 && (
                <ThemedText type="small">
                  {t('operations.room.unknownTiming')}: {state.demand.unknown.length}
                </ThemedText>
              )}
            </View>
            {mode === 'scene' && (
              <>
                <ThemedText type="small">{t('operations.room.sceneGuide')}</ThemedText>
                <ThemedText type="small">{t('operations.room.pastScheduledHelp')}</ThemedText>
                <ThemedText type="small">
                  {t('operations.room.workRange', {
                    from: Number.isFinite(from) ? clock(from) : '—',
                    to: clock(at),
                  })}
                </ThemedText>
                <ThemedText type="small">{t('operations.room.pressureHelp')}</ThemedText>
                <ThemedText type="small">{t('operations.room.topology')}</ThemedText>
              </>
            )}
          </View>
        )}
        {showInfo && showClosed && (
          <View style={[styles.panel, border]}>
            <ThemedText type="subtitle">{t('operations.room.derivedClosed')}</ThemedText>
            <ThemedText type="small">{t('operations.room.derivedClosureHelp')}</ThemedText>
            {state.operators.some((op) => op.unresolvedServices.length) && (
              <ThemedText type="small">{t('operations.room.unresolvedServiceHelp')}</ThemedText>
            )}
            {state.tickets
              .filter((ticket) => ticket.derived_closed)
              .slice(0, 50)
              .map((ticket) => (
                <View key={ticket.ticket_id} style={styles.row}>
                  <OperationsTicketSign
                    number={ticket.ticket_number}
                    color={assignmentColor(ticket.assignment_id ?? 'unknown')}
                  />
                  <ThemedText type="small">
                    {name(ticket.assignment_id)} ·{' '}
                    {t(
                      ticket.service_end_unknown
                        ? 'operations.room.serviceEndUnknown'
                        : ticket.recorded_status === 'called'
                          ? 'org.statusCalled'
                          : 'org.statusWaiting',
                    )}{' '}
                    · {ticket.derived_close_at ? clock(ms(ticket.derived_close_at)) : '—'}
                  </ThemedText>
                </View>
              ))}
            {state.tickets.filter((ticket) => ticket.derived_closed).length > 50 && (
              <ThemedText type="small">{t('operations.room.closedLimit')}</ThemedText>
            )}
          </View>
        )}
        {mode === 'scene' && (
          <>
            <View style={[styles.row, styles.panel, border]} testID="operations-scene-summary">
              <ThemedText type="smallBold">{t('operations.room.recordedMoment')}</ThemedText>
              <ThemedText type="small">
                {t('operations.room.demandSummary', {
                  waiting: state.demand.due.length,
                  serving: state.tickets.filter((t) => t.status === 'in_progress').length,
                  ready: sceneOperators.filter((o) => o.onShift && o.available && !o.serving.length)
                    .length,
                })}
              </ThemedText>
            </View>
            {state.assignments
              .filter(
                (a) =>
                  state.demand.due.some((t) => t.assignment_id === a.entity_id) &&
                  !sceneOperators.some(
                    (o) => o.onShift && o.available && o.assignments.includes(a.entity_id),
                  ),
              )
              .map((a) => (
                <ThemedText key={a.entity_id} type="smallBold" style={{ color: theme.warning }}>
                  {t('operations.room.unstaffedWaiting', { assignment: name(a.entity_id) })}
                </ThemedText>
              ))}
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              {compact ? (
                <ThemedText type="smallBold">{t('operations.room.compactCategories')}</ThemedText>
              ) : (
                <View style={[styles.row, { maxWidth: '100%', flexShrink: 1 }]}>
                  <ThemedText
                    type="subtitle"
                    style={[tablet && styles.tabletSectionTitle, { maxWidth: '100%' }]}
                  >
                    {t('operations.room.sharedQueues')}
                  </ThemedText>
                  <Button
                    variant="secondary"
                    textStyle={{ color: theme.text }}
                    icon={professional ? Cat : BriefcaseBusiness}
                    title={t(
                      professional ? 'operations.room.decorative' : 'operations.room.professional',
                    )}
                    onPress={() => setProfessional((p) => !p)}
                  />
                </View>
              )}
              <Button
                accessibilityRole="button"
                accessibilityLabel={t('operations.room.toggleMinified')}
                variant="secondary"
                title={t(compact ? 'operations.room.fullView' : 'operations.room.minifiedView')}
                icon={compact ? Maximize2 : Minimize2}
                onPress={toggleMinified}
              />
            </View>
            <View
              testID="operations-category-grid"
              style={
                compact ? [styles.operatorList, miniColumns === 2 && styles.miniGrid] : styles.grid
              }
            >
              {[
                ...new Set([
                  ...state.assignments.map((a) => a.entity_id),
                  ...state.demand.due.map((t) => t.assignment_id ?? 'unassigned'),
                ]),
              ].map((id) => {
                const waiting = state.demand.due
                  .filter((t) => (t.assignment_id ?? 'unassigned') === id)
                  .sort(
                    (a, b) =>
                      Number(overdueIds.has(a.ticket_id)) - Number(overdueIds.has(b.ticket_id)),
                  );
                const later = state.demand.laterToday.filter(
                  (t) => (t.assignment_id ?? 'unassigned') === id,
                ).length;
                const color = assignmentColor(id);
                const measured = stats?.assignments.find((a) => (a.id ?? 'unassigned') === id);
                const selected =
                  selection === id ||
                  state.operators.some((o) => o.id === selection && o.assignments.includes(id));
                if (compact)
                  return (
                    <Pressable
                      key={id}
                      testID={`operations-compact-category-${id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${name(id)} · ${waiting.length}`}
                      accessibilityState={{ selected }}
                      onPress={() => setSelection(selection === id ? null : id)}
                      style={[
                        styles.compactOperator,
                        miniColumns === 2 && styles.miniColumn,
                        { minHeight: 40 },
                        border,
                        selected && selectionOutline,
                      ]}
                    >
                      <View
                        style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }}
                      />
                      <ThemedText
                        type="smallBold"
                        numberOfLines={1}
                        style={{ flex: 2, fontSize: 12 }}
                      >
                        {name(id)}
                      </ThemedText>
                      <OperationsWaitingHeads count={waiting.length} assignmentId={id} />
                      <ThemedText type="small" style={{ fontSize: 12 }}>
                        {t('operations.room.compactWaiting', { count: waiting.length })}
                      </ThemedText>
                      <View
                        style={styles.compactFigure}
                        accessible
                        accessibilityLabel={`${t('operations.room.completed')}: ${value(measured?.completed)}`}
                      >
                        <Check size={12} color={theme.textSecondary} />
                        <ThemedText type="small" style={{ fontSize: 12 }}>
                          {value(measured?.completed)}
                        </ThemedText>
                      </View>
                      <View
                        style={styles.compactFigure}
                        accessible
                        accessibilityLabel={`${t('operations.room.averageShort')}: ${value(measured?.averageMinutes)} min`}
                      >
                        <Clock3 size={12} color={theme.textSecondary} />
                        <ThemedText type="small" style={{ fontSize: 12 }}>
                          {measured?.averageMinutes == null
                            ? '—'
                            : t('operations.room.compactMinutes', {
                                minutes: value(measured.averageMinutes),
                              })}
                        </ThemedText>
                      </View>
                    </Pressable>
                  );
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityLabel={`${name(id)} · ${waiting.length}`}
                    accessibilityState={{ selected }}
                    onPress={() => setSelection(selection === id ? null : id)}
                    testID={`operations-category-card-${id}`}
                    style={[
                      styles.queue,
                      tablet && styles.tabletCard,
                      layout === 'phone' && styles.fullPhoneCard,
                      border,
                      { borderWidth: 1 },
                      selected && selectionOutline,
                    ]}
                  >
                    <View style={styles.row}>
                      <View style={[styles.dot, { backgroundColor: color }]} />
                      <ThemedText type="smallBold">{name(id)}</ThemedText>
                      <ThemedText style={styles.number}>{waiting.length}</ThemedText>
                    </View>
                    {showInfo &&
                      state.demand.pastScheduled.some((ticket) => ticket.assignment_id === id) && (
                        <ThemedText type="small" style={{ color: theme.warning }}>
                          {t('operations.room.pastScheduled')}:{' '}
                          {
                            state.demand.pastScheduled.filter(
                              (ticket) => ticket.assignment_id === id,
                            ).length
                          }
                        </ThemedText>
                      )}
                    {showInfo && later > 0 && (
                      <ThemedText type="small">
                        {t('operations.room.laterToday')}: {later}
                      </ThemedText>
                    )}
                    {!professional && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        testID={`operations-queue-cats-${id}`}
                        style={{ height: 76, flexGrow: 0 }}
                        contentContainerStyle={styles.cats}
                      >
                        {waiting.slice(0, 12).map((ticket) => (
                          <View
                            key={ticket.ticket_id}
                            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 2 }}
                          >
                            <View style={{ alignItems: 'center', gap: 2 }}>
                              <View
                                style={{ opacity: overdueIds.has(ticket.ticket_id) ? 0.5 : 1 }}
                                testID={`operations-cat-${ticket.ticket_number}`}
                              >
                                <OperationsPet color={color} />
                              </View>
                              <OperationsTicketSign number={ticket.ticket_number} color={color} />
                            </View>
                            {overdueIds.has(ticket.ticket_id) && ticket.slot_end && (
                              <View
                                accessible
                                style={{ paddingTop: 18 }}
                                accessibilityLabel={t('operations.room.pastScheduledTicket', {
                                  time: clock(ms(ticket.slot_end)),
                                })}
                              >
                                <Clock3 size={12} color={theme.warning} />
                              </View>
                            )}
                          </View>
                        ))}
                        {waiting.length > 12 && (
                          <ThemedText>
                            {t('operations.room.moreWaiting', { count: waiting.length - 12 })}
                          </ThemedText>
                        )}
                      </ScrollView>
                    )}
                    <ThemedText type="small">
                      {t('operations.room.cardAssignmentWork', {
                        count: value(measured?.completed),
                        minutes: value(
                          measured?.serviceMinutes,
                          measured?.serviceMinutesIncomplete,
                        ),
                      })}
                    </ThemedText>
                    <ThemedText type="small">
                      {t('operations.room.averageShort')}: {value(measured?.averageMinutes)} min
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <ThemedText
              type={compact ? 'smallBold' : 'subtitle'}
              style={tablet ? styles.tabletSectionTitle : undefined}
            >
              {t(compact ? 'operations.room.compactOperators' : 'operations.room.operators')}
            </ThemedText>

            <View
              testID="operations-operator-grid"
              style={
                compact ? [styles.operatorList, miniColumns === 2 && styles.miniGrid] : styles.grid
              }
            >
              {sceneOperators.map((op) => {
                const selected = selection === op.id || op.assignments.includes(selection ?? '');
                const measured = stats?.operators.find((o) => o.id === op.id);
                if (compact) {
                  const serving = op.serving.filter(
                    (session) => !queueId || session.queue_id === queueId,
                  );
                  const tickets = serving.map(
                    (session) =>
                      state.tickets.find((ticket) => ticket.ticket_id === session.ticket_id)
                        ?.ticket_number ?? '—',
                  );
                  const status = op.unresolvedServices.length
                    ? 'serviceEndUnknown'
                    : op.serving.length
                      ? serving.length
                        ? 'serving'
                        : 'servingElsewhere'
                      : !op.onShift
                        ? 'offShift'
                        : op.available
                          ? 'available'
                          : 'paused';
                  const statusText = t(`operations.room.${status}`);
                  const shortStatus = t(
                    `operations.room.${status === 'available' ? 'compactReady' : status === 'paused' ? 'compactPaused' : status}`,
                  );
                  return (
                    <Pressable
                      key={op.id}
                      testID={`operations-compact-operator-${op.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={op.name}
                      accessibilityHint={`${statusText}${tickets.length ? ` · ${tickets.join(', ')}` : ''} · ${op.assignments
                        .filter((id) => state.assignments.some((a) => a.entity_id === id))
                        .map((id) => name(id))
                        .join(', ')}`}
                      accessibilityState={{ selected }}
                      onPress={() => setSelection(selection === op.id ? null : op.id)}
                      style={[
                        styles.compactOperator,
                        miniColumns === 2 && styles.miniColumn,
                        border,
                        selected && selectionOutline,
                      ]}
                    >
                      {/* Category marks are absolute chrome, not a second row.
                          Keep compact card height and useful content unchanged. */}
                      <View
                        pointerEvents="none"
                        testID={`operations-compact-categories-${op.id}`}
                        style={{
                          position: 'absolute',
                          left: 10,
                          right: 10,
                          bottom: 3,
                          height: 2,
                          flexDirection: 'row',
                          gap: 3,
                        }}
                      >
                        {op.assignments
                          .filter((id) => state.assignments.some((a) => a.entity_id === id))
                          .map((id) => (
                            <View
                              key={id}
                              testID={`operations-compact-category-mark-${op.id}-${id}`}
                              style={{
                                flex: 1,
                                maxWidth: 20,
                                minWidth: 0,
                                height: 2,
                                borderRadius: 1,
                                backgroundColor: assignmentColor(id),
                              }}
                            />
                          ))}
                      </View>
                      <OperationsPetHead dog />
                      <ThemedText
                        type="smallBold"
                        numberOfLines={1}
                        style={{ width: narrow ? 70 : 120, fontSize: 12, flexShrink: 1 }}
                      >
                        {op.name}
                      </ThemedText>
                      <View style={{ width: narrow ? 54 : 80, minWidth: 0, flexShrink: 1 }}>
                        {serving.length ? (
                          serving.map((session) => (
                            <OperationsServingTicket
                              key={session.id}
                              serviceId={session.id}
                              number={
                                state.tickets.find(
                                  (ticket) => ticket.ticket_id === session.ticket_id,
                                )?.ticket_number ?? null
                              }
                              category={name(session.assignment_id)}
                              color={
                                session.assignment_id
                                  ? assignmentColor(session.assignment_id)
                                  : theme.textSecondary
                              }
                              compact
                            />
                          ))
                        ) : (
                          <ThemedText
                            type="small"
                            numberOfLines={1}
                            accessibilityLabel={statusText}
                            style={{
                              fontSize: 11,
                              color: op.unresolvedServices.length
                                ? theme.warning
                                : theme.textSecondary,
                            }}
                          >
                            {shortStatus}
                          </ThemedText>
                        )}
                      </View>
                      <View
                        style={styles.compactFigure}
                        accessible
                        testID={`operations-compact-processed-${op.id}`}
                        accessibilityLabel={t('operations.room.processedTitle', {
                          count: value(measured?.completedParticipations),
                        })}
                      >
                        <Check size={12} color={theme.textSecondary} />
                        <ThemedText type="small" style={{ fontSize: 12 }}>
                          {value(measured?.completedParticipations)}
                        </ThemedText>
                      </View>
                      <View
                        style={styles.compactFigure}
                        accessible
                        accessibilityLabel={`${t('operations.room.averageShort')}: ${value(measured?.averageMinutes)} min`}
                      >
                        <Clock3 size={12} color={theme.textSecondary} />
                        <ThemedText type="small" style={{ fontSize: 12 }}>
                          {measured?.averageMinutes == null
                            ? '—'
                            : t('operations.room.compactMinutes', {
                                minutes: value(measured.averageMinutes),
                              })}
                        </ThemedText>
                      </View>
                      <View style={{ flex: 1, minWidth: 56 }}>
                        {start < pressureTo ? (
                          <OperatorPressureChart
                            compact
                            name={op.name}
                            points={pressure?.find((row) => row.id === op.id)?.points ?? []}
                            from={start}
                            to={pressureTo}
                            clock={clock}
                          />
                        ) : (
                          <ThemedText
                            type="small"
                            accessibilityLabel={t('operations.room.pressureUnknown')}
                          >
                            —
                          </ThemedText>
                        )}
                      </View>
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    key={op.id}
                    accessibilityRole="button"
                    accessibilityLabel={op.name}
                    accessibilityState={{ selected }}
                    onPress={() => setSelection(selection === op.id ? null : op.id)}
                    testID={`operations-operator-card-${op.id}`}
                    style={[
                      styles.operator,
                      tablet && styles.tabletCard,
                      layout === 'phone' && styles.fullPhoneCard,
                      border,
                      selected && selectionOutline,
                    ]}
                  >
                    <ThemedText type="smallBold" testID={`operations-operator-name-${op.id}`}>
                      {op.name}
                    </ThemedText>
                    <View
                      testID={`operations-operator-activity-${op.id}`}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                    >
                      {!professional && <OperationsPet dog color={theme.brand} />}
                      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                        {op.serving
                          .filter((session) => !queueId || session.queue_id === queueId)
                          .map((session) => {
                            const number =
                              state.tickets.find((ticket) => ticket.ticket_id === session.ticket_id)
                                ?.ticket_number ?? '—';
                            return (
                              <OperationsServingTicket
                                key={session.id}
                                serviceId={session.id}
                                number={number}
                                category={name(session.assignment_id)}
                                color={
                                  session.assignment_id
                                    ? assignmentColor(session.assignment_id)
                                    : theme.textSecondary
                                }
                                decorative={!professional}
                              />
                            );
                          })}
                      </View>
                      <ThemedText
                        style={[styles.number, { alignSelf: 'flex-start' }]}
                        testID={`operations-processed-${op.id}`}
                        accessibilityLabel={t('operations.room.processedTitle', {
                          count: value(measured?.completedParticipations),
                        })}
                      >
                        {value(measured?.completedParticipations)}
                      </ThemedText>
                    </View>
                    <ThemedText type="small">
                      {t(
                        `operations.room.${op.unresolvedServices.length ? 'serviceEndUnknown' : op.serving.length ? 'serving' : !op.onShift ? 'offShift' : op.available ? 'available' : 'paused'}`,
                      )}
                    </ThemedText>
                    {start < pressureTo ? (
                      <OperatorPressureChart
                        name={op.name}
                        points={pressure?.find((row) => row.id === op.id)?.points ?? []}
                        from={start}
                        to={pressureTo}
                        clock={clock}
                      />
                    ) : (
                      <ThemedText type="small">{t('operations.room.unknown')}</ThemedText>
                    )}
                    <ThemedText type="small">
                      {t('operations.room.averageShort')}: {value(measured?.averageMinutes)} min
                    </ThemedText>
                    <View style={styles.row}>
                      {op.assignments.map((id) => (
                        <View
                          key={id}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                        >
                          <View
                            style={{ width: 7, height: 7, backgroundColor: assignmentColor(id) }}
                          />
                          <ThemedText style={{ fontSize: 12 }}>{name(id)}</ThemedText>
                        </View>
                      ))}
                    </View>
                    {op.serving.length > 0 &&
                      !op.serving.some((session) => !queueId || session.queue_id === queueId) && (
                        <ThemedText type="small">
                          {t('operations.room.servingElsewhere')}
                        </ThemedText>
                      )}
                    {op.unresolvedServices
                      .filter((session) => !queueId || session.queue_id === queueId)
                      .map((session) => (
                        <View key={session.id} style={styles.row}>
                          <ThemedText type="small">{t('operations.room.closedRecord')}:</ThemedText>
                          <OperationsTicketSign
                            number={
                              state.tickets.find((ticket) => ticket.ticket_id === session.ticket_id)
                                ?.ticket_number ?? null
                            }
                            color={assignmentColor(session.assignment_id ?? 'unknown')}
                          />
                        </View>
                      ))}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
        {mode === 'statistics' && (
          <>
            <ThemedText type="smallBold">{t('operations.room.recordedStatistics')}</ThemedText>
            {!stats ? (
              <ThemedText>{t('operations.room.noCoverage')}</ThemedText>
            ) : (
              <>
                <View style={styles.grid}>
                  {metric(t('operations.room.completed'), stats.completed)}
                  {metric(t('operations.room.cancelled'), stats.cancelled)}
                  {metric(
                    t('operations.room.serviceMinutes'),
                    stats.serviceMinutes,
                    stats.serviceMinutesIncomplete,
                  )}
                  {metric(t('operations.room.average'), stats.averageMinutes)}
                  {metric(t('operations.room.median'), stats.medianMinutes)}
                  {metric(
                    t('operations.room.rate'),
                    stats.cancellationRate == null ? null : 100 * stats.cancellationRate,
                  )}
                </View>
                <ThemedText type="small">
                  {t('operations.room.denominator', { count: stats.exposed })} ·{' '}
                  {t('operations.room.expired')}: {stats.expired} · {t('operations.room.noShow')}:{' '}
                  {stats.noShow}
                </ThemedText>
                {showInfo && (
                  <ThemedText type="small">{t('operations.room.statsActivityHelp')}</ThemedText>
                )}
                {showInfo && stats.serviceMinutesIncomplete && (
                  <ThemedText type="small">{t('operations.room.lowerBoundHelp')}</ThemedText>
                )}
                <View style={[styles.panel, border]}>
                  <ThemedText type="subtitle">{t('operations.room.workload')}</ThemedText>
                  {showInfo && (
                    <ThemedText type="small">{t('operations.room.workloadHelp')}</ThemedText>
                  )}
                  {stats.operators.map((op) => (
                    <View key={op.id} style={[styles.panel, border]}>
                      <View style={styles.row}>
                        <ThemedText type="smallBold" style={{ minWidth: 110 }}>
                          {op.name}
                        </ThemedText>
                        <ThemedText>
                          {t('operations.room.participations')}: {value(op.completedParticipations)}
                        </ThemedText>
                      </View>
                      <View style={styles.row}>
                        <View
                          accessible
                          accessibilityRole="progressbar"
                          accessibilityLabel={t('operations.room.busyShare', { name: op.name })}
                          accessibilityValue={
                            op.busyShare == null
                              ? { text: t('operations.room.unknown') }
                              : { min: 0, max: 100, now: Math.round(op.busyShare * 100) }
                          }
                          style={{
                            flex: 1,
                            minWidth: 60,
                            height: 10,
                            backgroundColor: theme.backgroundElement,
                            borderRadius: 5,
                          }}
                        >
                          <View
                            style={{
                              width: `${(op.busyShare ?? 0) * 100}%`,
                              height: 10,
                              backgroundColor: theme.brand,
                              borderRadius: 5,
                            }}
                          />
                        </View>
                        <ThemedText>
                          {op.busyShare == null
                            ? value(null)
                            : `${Math.round(op.busyShare * 100)}%`}
                        </ThemedText>
                      </View>
                      <ThemedText type="small">
                        {t('operations.room.queueBusy')}:{' '}
                        {value(op.busyMinutes, op.busyMinutesIncomplete)} min ·{' '}
                        {t('operations.room.availableTime')}: {value(op.availableMinutes)} min
                      </ThemedText>
                      {op.otherQueueMinutes != null && op.otherQueueMinutes > 0 && (
                        <ThemedText type="small">
                          {t('operations.room.otherQueues')}: {value(op.otherQueueMinutes)} min
                        </ThemedText>
                      )}
                      <ThemedText type="small">
                        {t('operations.room.durationSummary', {
                          average: value(op.averageMinutes),
                          median: value(op.medianMinutes),
                          count: op.durationSamples,
                        })}
                      </ThemedText>
                      <View style={styles.row}>
                        {op.assignments
                          .filter((a) => (a.minutes ?? 0) > 0 || a.durationSamples > 0)
                          .map((a) => (
                            <View
                              key={a.id ?? 'unknown'}
                              style={[
                                styles.chip,
                                { borderColor: assignmentColor(a.id ?? 'unknown') },
                              ]}
                            >
                              <ThemedText type="small">
                                {name(a.id)}: {value(a.minutes, a.minutesIncomplete)} min
                              </ThemedText>
                              <ThemedText type="small">
                                {t('operations.room.durationSummary', {
                                  average: value(a.averageMinutes),
                                  median: value(a.medianMinutes),
                                  count: a.durationSamples,
                                })}
                              </ThemedText>
                            </View>
                          ))}
                      </View>
                    </View>
                  ))}
                  <ThemedText type="small">{t('operations.room.unknown')}</ThemedText>
                </View>
                <View style={[styles.panel, border]}>
                  <ThemedText type="subtitle">{t('operations.room.byAssignment')}</ThemedText>
                  {showInfo && (
                    <ThemedText type="small">{t('operations.room.durationHelp')}</ThemedText>
                  )}
                  {stats.assignments.map((a) => (
                    <View key={a.id ?? 'unknown'} style={{ gap: 6 }}>
                      <View style={styles.row}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: assignmentColor(a.id ?? 'unknown') },
                          ]}
                        />
                        <ThemedText style={{ flex: 1 }}>{name(a.id)}</ThemedText>
                        <ThemedText>
                          {t('operations.room.assignmentSummary', {
                            completed: a.completed,
                            cancelled: a.cancelled,
                            minutes: value(a.serviceMinutes, a.serviceMinutesIncomplete),
                          })}
                        </ThemedText>
                      </View>
                      <ThemedText type="small">
                        {t('operations.room.durationSummary', {
                          average: value(a.averageMinutes),
                          median: value(a.medianMinutes),
                          count: a.durationSamples,
                        })}
                      </ThemedText>
                    </View>
                  ))}
                </View>
                <View style={[styles.panel, border]}>
                  <ThemedText type="subtitle">{t('operations.room.cancellations')}</ThemedText>
                  {stats.cancellations.length === 0 ? (
                    <ThemedText>{t('operations.room.none')}</ThemedText>
                  ) : (
                    stats.cancellations.map((e) => (
                      <ThemedText key={e.id}>
                        {clock(ms(e.at))} · {name(e.assignment_id, ms(e.at))} ·{' '}
                        {t(e.service_start ? 'operations.room.during' : 'operations.room.before')}
                        {' · '}
                        {e.actor_id
                          ? (model.operators.find((o) => o.id === e.actor_id)?.name ??
                            t('operations.room.staff'))
                          : t(
                              e.actor_kind === 'customer'
                                ? 'operations.room.customer'
                                : 'operations.room.unknownActor',
                            )}
                        {e.reason === 'cancelled_by_user'
                          ? ` · ${t('operations.room.voluntary')}`
                          : ''}
                      </ThemedText>
                    ))
                  )}
                </View>
              </>
            )}
          </>
        )}
        {scenarioOpened && (
          <View style={{ display: mode === 'whatIf' ? 'flex' : 'none' }}>
            <OperationsWhatIf
              model={model}
              queueId={queueId}
              at={at}
              active={mode === 'whatIf'}
              showInfo={showInfo}
              range={selectedRange}
              onRangeChange={changeRange}
              hideRangeFields
              savedDraft={scenarioDraft}
              onDraft={setScenarioDraft}
              onApplied={allowApply && !sample ? onRefresh : undefined}
            />
          </View>
        )}
      </ScrollView>
      {timeline}
    </View>
  );
}
const styles = StyleSheet.create({
  page: {
    padding: 20,
    gap: 20,
    maxWidth: 1250,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: 60,
  },
  heading: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center' },
  compactPage: { padding: 12, gap: 8, paddingBottom: 12 },
  tabletPage: { padding: 16, gap: 14, paddingBottom: 24 },
  tabletSectionTitle: { fontSize: 20, lineHeight: 28 },
  // Cap the last tile as well, so odd tablet grids retain two aligned columns.
  tabletCard: { flexBasis: '48%', maxWidth: '49%', flexGrow: 1, padding: 14 },
  operatorList: { gap: 6 },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  miniColumn: { flexBasis: '48%', maxWidth: '49%', flexGrow: 1 },
  fullPhoneCard: { flexBasis: '100%', maxWidth: '100%', flexShrink: 1 },
  compactOperator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    minHeight: 52,
  },
  compactFigure: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  notice: { padding: 16, borderRadius: 12, gap: 6 },
  panel: { padding: 16, borderWidth: 1, borderRadius: 14, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  metric: { flexGrow: 1, flexBasis: 180, padding: 18, borderWidth: 1, borderRadius: 14, gap: 10 },
  number: { fontSize: 30, fontWeight: '700', lineHeight: 38 },
  queue: { flexGrow: 1, flexBasis: 290, padding: 18, borderRadius: 14, gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  // A fixed one-row viewport preserves empty/populated card height. Long queues
  // scroll horizontally; the header count and existing aggregate remain exact.
  cats: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 2,
    minHeight: 76,
  },
  operator: { flexGrow: 1, flexBasis: 220, borderWidth: 2, borderRadius: 12, padding: 16, gap: 10 },
  timeline: { flexDirection: 'row', gap: 3 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, width: 80, fontSize: 16 },
  chip: { borderWidth: 1, borderRadius: 8, padding: 8 },
});
