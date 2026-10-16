import { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Clock3, Info, RefreshCw } from 'lucide-react-native';
import { Button } from './button';
import { Segmented } from './segmented';
import { OperationsTimelineControls } from './operations-timeline';
import { OperationsTicketSign } from './operations-ticket-sign';
import { OperatorPressureChart } from './operator-pressure-chart';
import { OperationsPet } from './operations-pet';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  assignmentColor,
  operatorPressure,
  queueClosingTime,
  queueHistoryCoverage,
  effective,
  ms,
  simulate,
  snapshot,
  scopeOperationsSnapshot,
  summarize,
  type OperationsTimeline,
  type StaffOverride,
} from '@/lib/operations';

export type OperationsMode = 'scene' | 'statistics' | 'whatIf';
type Mode = OperationsMode;
const NO_OVERRIDES: StaffOverride[] = [];
function useOperationsData(
  model: OperationsTimeline,
  at: number,
  queueId: string | undefined,
  from: number,
  until: number,
  overrides: StaffOverride[],
  mode: Mode,
  adjustmentFrom: number,
) {
  const organizationState = useMemo(() => snapshot(model, at), [model, at]);
  const state = useMemo(
    () => scopeOperationsSnapshot(organizationState, queueId, at, ms(model.dayEnd)),
    [organizationState, queueId, at, model.dayEnd],
  );
  const stats = useMemo(
    () =>
      Number.isFinite(from) && queueHistoryCoverage(model, from, at, queueId) === 'complete'
        ? summarize(model, from, at, queueId)
        : null,
    [model, from, at, queueId],
  );
  const baseline = useMemo(
    () => (mode === 'whatIf' ? simulate(model, at, until, NO_OVERRIDES, queueId) : null),
    [model, at, until, queueId, mode],
  );
  const scenario = useMemo(
    () =>
      mode === 'whatIf' && Number.isFinite(adjustmentFrom) && adjustmentFrom < until
        ? simulate(
            model,
            at,
            until,
            overrides.map((o) => ({ ...o, from: adjustmentFrom, to: until })),
            queueId,
          )
        : null,
    [model, at, until, overrides, queueId, mode, adjustmentFrom],
  );
  return { state, stats, baseline, scenario };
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
}: {
  model: OperationsTimeline;
  queueId?: string;
  sample?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  liveNow?: number;
  initialMode?: OperationsMode;
  onModeChange?: (mode: OperationsMode) => void;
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
  const { width, height } = useWindowDimensions();
  const [touchLayout, setTouchLayout] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.matchMedia) return;
    const pointer = window.matchMedia('(pointer: coarse)');
    const update = () => setTouchLayout(pointer.matches);
    update();
    pointer.addEventListener('change', update);
    return () => pointer.removeEventListener('change', update);
  }, []);
  const compact =
    width < 1100 || ((Platform.OS !== 'web' || touchLayout) && Math.min(width, height) < 1100);
  const narrow = width < 500;
  const [mode, setMode] = useState<Mode>(initialMode);
  const historical = !!(model.date && model.today && model.date < model.today);
  const [live, setLive] = useState(!historical);
  const [cursor, setCursor] = useState(
    historical
      ? Math.max(ms(model.dayStart), Math.min(ms(model.now), ms(model.coverageStart)))
      : ms(model.now),
  );
  const [playing, setPlaying] = useState(false);
  const [replayStepEntry, setReplayStepEntry] = useState<string | null>(null);
  const [professional, setProfessional] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const dayMinutes = Math.round((ms(model.dayEnd) - ms(model.dayStart)) / 60000);
  const [rangeDuration, setRangeDuration] = useState(
    `${Math.floor(dayMinutes / 60)
      .toString()
      .padStart(2, '0')}:${(dayMinutes % 60).toString().padStart(2, '0')}`,
  );
  const [horizon, setHorizon] = useState('60');
  const [adjustmentDelay, setAdjustmentDelay] = useState('0');
  const [preciseEntry, setPreciseEntry] = useState<{ day: string; text: string } | null>(null);
  const [scenarioState, setScenarioState] = useState<{ at: number; rows: StaffOverride[] } | null>(
    null,
  );
  const start = Math.max(ms(model.dayStart), Math.min(ms(model.now), ms(model.coverageStart)));
  const end = ms(model.now);
  const at = live ? end : Math.max(start, Math.min(end, cursor));
  const replayQueue = model.config.find(
    (config) =>
      config.kind === 'queue' &&
      (!queueId || config.entity_id === queueId) &&
      effective(config.effective_from, config.effective_to, at),
  );
  // This fallback is a UI playback step, never an assumed analytical service duration.
  const overrides = scenarioState?.at === at ? scenarioState.rows : NO_OVERRIDES;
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
  function setOverrides(rows: StaffOverride[] | ((old: StaffOverride[]) => StaffOverride[])) {
    setScenarioState({ at, rows: typeof rows === 'function' ? rows(overrides) : rows });
  }
  const rangeParts = /^(\d{1,2}):([0-5]\d)$/.exec(rangeDuration.trim());
  const range = rangeParts ? Number(rangeParts[1]) * 60 + Number(rangeParts[2]) : NaN;
  const from =
    Number.isFinite(range) && range > 0 && range <= Math.max(1440, dayMinutes)
      ? Math.max(start, at - range * 60000)
      : NaN;
  const duration = Number(horizon);
  const until =
    Number.isFinite(duration) && duration > 0
      ? Math.min(ms(model.dayEnd), at + Math.min(duration, Math.max(1440, dayMinutes)) * 60000)
      : at;
  const delay = Number(adjustmentDelay);
  const adjustmentFrom =
    adjustmentDelay.trim() && Number.isFinite(delay) && delay >= 0 ? at + delay * 60000 : NaN;
  const { state, stats, baseline, scenario } = useOperationsData(
    model,
    at,
    queueId,
    from,
    until,
    overrides,
    mode,
    adjustmentFrom,
  );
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
        setCursor((old) => {
          if (old + replayMinutes * 60000 >= replayEnd) {
            setPlaying(false);
            return replayEnd;
          }
          return old + replayMinutes * 60000;
        }),
      500,
    );
    return () => clearInterval(timer);
  }, [playing, replayEnd, replayMinutes]);
  const pressureTo = Math.min(at, closingTime ?? at);
  const pressure = useMemo(
    () =>
      mode === 'scene' && start < pressureTo ? operatorPressure(model, start, pressureTo) : null,
    [model, start, pressureTo, mode],
  );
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
  function changeOperator(id: string, assignmentIds: string[], available: boolean) {
    setOverrides((old) => [
      ...old.filter((o) => o.operatorId !== id),
      { operatorId: id, assignmentIds, available },
    ]);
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
      <View style={{ flex: 1 }}>
        <ThemedText style={{ flex: 1, padding: 24 }}>
          {t('operations.room.missingHistory')}
        </ThemedText>
        {timeline}
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: theme.backgroundElement }}>
      <ScrollView
        testID="operations-content"
        style={{ backgroundColor: theme.backgroundElement }}
        contentContainerStyle={[styles.page, compact && styles.compactPage]}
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
              compact ? { gap: 2, flex: 1, minWidth: 0 } : { gap: 6, flexGrow: 1, flexBasis: 260 }
            }
          >
            {!compact && (
              <ThemedText type="small" style={{ color: theme.brand }}>
                ARRIVIO / PRO
              </ThemedText>
            )}
            <ThemedText
              type={compact ? 'smallBold' : 'title'}
              style={{ fontSize: compact ? 14 : 32, lineHeight: compact ? 20 : 40 }}
            >
              {t('operations.room.title')}
            </ThemedText>
            <ThemedText
              type={compact ? 'small' : 'default'}
              numberOfLines={compact ? 1 : undefined}
            >
              {state.queues[0]?.data.name ?? t('operations.room.organization')} · {model.timezone}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('operations.room.info')}
            accessibilityState={{ expanded: showInfo }}
            onPress={() => setShowInfo((visible) => !visible)}
            style={{ padding: compact ? 6 : 10 }}
          >
            <Info size={compact ? 20 : 24} color={theme.text} />
          </Pressable>
          {onRefresh &&
            (compact ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('operations.room.refresh')}
                disabled={refreshing}
                onPress={onRefresh}
                style={{ padding: 6 }}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={theme.text} />
                ) : (
                  <RefreshCw size={20} color={theme.text} />
                )}
              </Pressable>
            ) : (
              <Button
                title={t('operations.room.refresh')}
                variant="secondary"
                textStyle={{ color: theme.text }}
                loading={refreshing}
                onPress={onRefresh}
              />
            ))}
        </View>
        {(!compact || showInfo) && (
          <View
            style={[
              styles.notice,
              compact && { padding: 10 },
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
        {showInfo && (
          <View style={[styles.panel, border]}>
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
            {compact ? (
              <ThemedText type="smallBold">{t('operations.room.compactCategories')}</ThemedText>
            ) : (
              <View style={styles.row}>
                <ThemedText type="subtitle">{t('operations.room.sharedQueues')}</ThemedText>
                <Button
                  variant="secondary"
                  textStyle={{ color: theme.text }}
                  title={t(
                    professional ? 'operations.room.decorative' : 'operations.room.professional',
                  )}
                  onPress={() => setProfessional((p) => !p)}
                />
              </View>
            )}
            <View style={compact ? styles.operatorList : styles.grid}>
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
                        style={{ flex: 1, fontSize: 12 }}
                      >
                        {name(id)}
                      </ThemedText>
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
                    style={[styles.queue, border, { borderWidth: 1 }, selected && selectionOutline]}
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
            <ThemedText type={compact ? 'smallBold' : 'subtitle'}>
              {t(compact ? 'operations.room.compactOperators' : 'operations.room.operators')}
            </ThemedText>

            <View style={compact ? styles.operatorList : styles.grid}>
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
                  const shortStatus =
                    tickets.length && !op.unresolvedServices.length
                      ? tickets.join(', ')
                      : t(
                          `operations.room.${status === 'available' ? 'compactReady' : status === 'paused' ? 'compactPaused' : status}`,
                        );
                  return (
                    <Pressable
                      key={op.id}
                      testID={`operations-compact-operator-${op.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={op.name}
                      accessibilityHint={`${statusText}${tickets.length ? ` · ${tickets.join(', ')}` : ''}`}
                      accessibilityState={{ selected }}
                      onPress={() => setSelection(selection === op.id ? null : op.id)}
                      style={[styles.compactOperator, border, selected && selectionOutline]}
                    >
                      <ThemedText
                        type="smallBold"
                        numberOfLines={1}
                        style={{ width: narrow ? 70 : 120, fontSize: 12, flexShrink: 1 }}
                      >
                        {op.name}
                      </ThemedText>
                      <ThemedText
                        type="small"
                        numberOfLines={1}
                        accessibilityLabel={`${statusText}${tickets.length ? ` · ${tickets.join(', ')}` : ''}`}
                        style={{
                          width: narrow ? 54 : 150,
                          fontSize: 11,
                          flexShrink: 1,
                          color: op.unresolvedServices.length ? theme.warning : theme.textSecondary,
                        }}
                      >
                        {shortStatus}
                      </ThemedText>
                      <View
                        style={styles.compactFigure}
                        accessible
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
                    style={[styles.operator, border, selected && selectionOutline]}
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
                              <View
                                key={session.id}
                                accessible
                                accessibilityLabel={`${t('operations.room.nowServing')} · ${number}`}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                              >
                                <OperationsTicketSign
                                  number={number}
                                  color={assignmentColor(session.assignment_id ?? 'unknown')}
                                />
                                {!professional && (
                                  <OperationsPet
                                    color={assignmentColor(session.assignment_id ?? 'unknown')}
                                  />
                                )}
                              </View>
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
            <View style={styles.row}>
              <ThemedText>{t('operations.room.rangeDuration')}</ThemedText>
              <TextInput
                accessibilityLabel={t('operations.room.rangeDuration')}
                placeholder="HH:mm"
                maxLength={5}
                value={rangeDuration}
                onChangeText={setRangeDuration}
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              />
              <ThemedText>
                {Number.isFinite(from) ? `${clock(from)} – ${clock(at)}` : '—'}
              </ThemedText>
            </View>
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
        {mode === 'whatIf' && (
          <>
            <View style={[styles.notice, { backgroundColor: theme.premiumSoft }]}>
              <ThemedText type="smallBold">{t('operations.room.estimates')}</ThemedText>
              <ThemedText type="small">{t('operations.room.assumptions')}</ThemedText>
            </View>
            <View style={styles.row}>
              <ThemedText>{t('operations.room.horizon')}</ThemedText>
              <TextInput
                accessibilityLabel={t('operations.room.horizon')}
                keyboardType="numeric"
                value={horizon}
                onChangeText={setHorizon}
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              />
              <ThemedText>
                {clock(at)} — {clock(until)}
              </ThemedText>
              <Button
                title={t('operations.room.reset')}
                variant="secondary"
                textStyle={{ color: theme.text }}
                onPress={() => setOverrides([])}
              />
            </View>
            <View style={styles.row}>
              <ThemedText>{t('operations.room.delayChanges')}</ThemedText>
              <TextInput
                accessibilityLabel={t('operations.room.delayChanges')}
                keyboardType="numeric"
                value={adjustmentDelay}
                onChangeText={setAdjustmentDelay}
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              />
              <ThemedText>
                {Number.isFinite(adjustmentFrom) && adjustmentFrom < until
                  ? `${clock(adjustmentFrom)} — ${clock(until)}`
                  : t('operations.room.invalidWindow')}
              </ThemedText>
            </View>
            <View style={styles.grid}>
              {state.operators.map((op) => {
                const current = overrides.find((o) => o.operatorId === op.id) ?? {
                  operatorId: op.id,
                  assignmentIds: op.assignments,
                  available: op.available,
                };
                return (
                  <View key={op.id} style={[styles.operator, border]}>
                    <ThemedText type="smallBold">{op.name}</ThemedText>
                    <Button
                      variant="secondary"
                      textStyle={{ color: theme.text }}
                      title={t(
                        current.available
                          ? 'operations.room.makeUnavailable'
                          : 'operations.room.makeAvailable',
                      )}
                      onPress={() =>
                        changeOperator(op.id, current.assignmentIds, !current.available)
                      }
                    />
                    <View style={styles.row}>
                      {current.assignmentIds
                        .filter((id) => state.assignments.some((a) => a.entity_id === id))
                        .map((id) => (
                          <Pressable
                            key={id}
                            accessibilityRole="checkbox"
                            accessibilityLabel={`${op.name} · ${name(id)}`}
                            accessibilityState={{ checked: true }}
                            accessibilityHint={t('operations.room.removeAssignment')}
                            onPress={() =>
                              changeOperator(
                                op.id,
                                current.assignmentIds.filter((a) => a !== id),
                                current.available,
                              )
                            }
                            style={[
                              styles.chip,
                              {
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 6,
                                borderColor: theme.text,
                                backgroundColor: theme.text,
                              },
                            ]}
                          >
                            <View style={[styles.dot, { backgroundColor: assignmentColor(id) }]} />
                            <ThemedText style={{ color: theme.background }}>
                              {!op.assignments.includes(id) ? '+ ' : ''}
                              {name(id)} ×
                            </ThemedText>
                          </Pressable>
                        ))}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('operations.room.addAssignmentFor', {
                          name: op.name,
                        })}
                        accessibilityState={{ expanded: addingFor === op.id }}
                        onPress={() => setAddingFor(addingFor === op.id ? null : op.id)}
                        style={[styles.chip, { borderColor: theme.textSecondary }]}
                      >
                        <ThemedText>+ {t('operations.room.addAssignment')}</ThemedText>
                      </Pressable>
                    </View>
                    {addingFor === op.id && (
                      <View
                        style={[
                          styles.row,
                          { padding: 8, backgroundColor: theme.backgroundElement, borderRadius: 8 },
                        ]}
                      >
                        {op.assignableAssignments
                          .filter(
                            (id) =>
                              !current.assignmentIds.includes(id) &&
                              state.assignments.some((a) => a.entity_id === id),
                          )
                          .map((id) => (
                            <Pressable
                              key={id}
                              accessibilityRole="button"
                              accessibilityLabel={t('operations.room.addAssignmentTo', {
                                assignment: name(id),
                                name: op.name,
                              })}
                              onPress={() => {
                                changeOperator(
                                  op.id,
                                  [...current.assignmentIds, id],
                                  current.available,
                                );
                                setAddingFor(null);
                              }}
                              style={[
                                styles.chip,
                                {
                                  borderColor: theme.textSecondary,
                                  backgroundColor: theme.background,
                                },
                              ]}
                            >
                              <ThemedText>+ {name(id)}</ThemedText>
                            </Pressable>
                          ))}
                        {!op.assignableAssignments.some(
                          (id) =>
                            !current.assignmentIds.includes(id) &&
                            state.assignments.some((a) => a.entity_id === id),
                        ) && (
                          <ThemedText type="small">
                            {t('operations.room.noMoreAssignments')}
                          </ThemedText>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
            {showInfo && (
              <ThemedText type="small">{t('operations.room.scenarioChipGuide')}</ThemedText>
            )}
            {showInfo && (
              <ThemedText type="small">{t('operations.room.allocationHelp')}</ThemedText>
            )}
            <View style={styles.grid}>
              {metric(t('operations.room.baselineBacklog'), baseline?.backlogMinutes)}
              {metric(t('operations.room.scenarioBacklog'), scenario?.backlogMinutes)}
              {metric(t('operations.room.sharedCapacity'), scenario?.capacityMinutes)}
            </View>
            {baseline && scenario && !baseline.unknown && !scenario.unknown && (
              <View style={[styles.panel, border]}>
                <ThemedText type="subtitle">{t('operations.room.backlogByAssignment')}</ThemedText>
                {scenario.assignments.map((a) => (
                  <View key={a.id} style={styles.row}>
                    <View style={[styles.dot, { backgroundColor: assignmentColor(a.id) }]} />
                    <ThemedText style={{ flex: 1 }}>{name(a.id)}</ThemedText>
                    <ThemedText>
                      {value(
                        baseline.assignments.find((b) => b.id === a.id)?.backlogMinutes ?? null,
                      )}{' '}
                      → {value(a.backlogMinutes)} min
                    </ThemedText>
                  </View>
                ))}
                {showInfo && (
                  <ThemedText type="small">{t('operations.room.backlogComparisonHelp')}</ThemedText>
                )}
              </View>
            )}
            {scenario?.unknown && (
              <ThemedText>{t(`operations.room.${scenario.reason ?? 'noCoverage'}`)}</ThemedText>
            )}
            <ThemedText type="small">{t('operations.room.readOnly')}</ThemedText>
          </>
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
  operatorList: { gap: 6 },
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
