import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';
import { Clock3 } from 'lucide-react-native';
import { Button } from './button';
import { Segmented } from './segmented';
import { OperationsTimelineControls } from './operations-timeline';
import { OperationsTicketSign } from './operations-ticket-sign';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  assignmentColor,
  operatorDemand,
  operatorLoadColor,
  queueClosingTime,
  effective,
  ms,
  simulate,
  snapshot,
  scopeOperationsSnapshot,
  summarize,
  type OperationsTimeline,
  type StaffOverride,
} from '@/lib/operations';

type Mode = 'scene' | 'statistics' | 'whatIf';
const CAT = [
  '10000001',
  '11000011',
  '11111111',
  '11211211',
  '11133111',
  '01111110',
  '00111100',
  '01100110',
];
const DOG = [
  '11000011',
  '11111111',
  '41111114',
  '41211214',
  '41133114',
  '01111110',
  '00144100',
  '01100110',
];
function PixelPet({ dog = false, color }: { dog?: boolean; color: string }) {
  const palette = ['transparent', dog ? '#d5ab79' : '#e6caa5', '#25334a', '#a85f50', color];
  const paths = ['', '', '', '', ''];
  (dog ? DOG : CAT).forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '0') paths[Number(c)] += `M${x} ${y}h1v1h-1z`;
    }),
  );
  return (
    <Svg aria-hidden={true} width={32} height={32} viewBox="0 0 8 8">
      {paths.map((d, i) => (d ? <Path key={i} fill={palette[i]} d={d} /> : null))}
    </Svg>
  );
}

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
    () => (Number.isFinite(from) ? summarize(model, from, at, queueId) : null),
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
  const staffLoad = useMemo(
    () => (mode === 'scene' ? operatorDemand(model, at, queueId, organizationState) : null),
    [model, at, queueId, mode, organizationState],
  );
  return { state, stats, baseline, scenario, staffLoad };
}

export function OperationsRoom({
  model: recordedModel,
  queueId,
  sample = false,
  onRefresh,
  refreshing = false,
  liveNow,
}: {
  model: OperationsTimeline;
  queueId?: string;
  sample?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  liveNow?: number;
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
  const [mode, setMode] = useState<Mode>('statistics');
  const [live, setLive] = useState(true);
  const [cursor, setCursor] = useState(ms(model.now));
  const [playing, setPlaying] = useState(false);
  const [replayStepEntry, setReplayStepEntry] = useState<string | null>(null);
  const [professional, setProfessional] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [rangeMinutes, setRangeMinutes] = useState('1440');
  const [horizon, setHorizon] = useState('60');
  const [adjustmentDelay, setAdjustmentDelay] = useState('0');
  const [preciseEntry, setPreciseEntry] = useState<{ day: string; text: string } | null>(null);
  const [scenarioState, setScenarioState] = useState<{ at: number; rows: StaffOverride[] } | null>(
    null,
  );
  const start = Math.max(ms(model.dayStart), ms(model.coverageStart));
  const end = ms(model.now);
  const at = live ? end : Math.max(start, Math.min(end, cursor));
  const replayQueue = model.config.find(
    (config) =>
      config.kind === 'queue' &&
      (!queueId || config.entity_id === queueId) &&
      effective(config.effective_from, config.effective_to, at),
  );
  // This fallback is a UI playback step, never an assumed analytical service duration.
  const replayStep = replayStepEntry ?? String(replayQueue?.data.slot_duration || 30);
  const replayMinutes = Number(replayStep);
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
  useEffect(() => {
    if (!playing || !Number.isFinite(replayMinutes) || replayMinutes <= 0 || replayMinutes > 1440)
      return;
    const timer = setInterval(
      () =>
        setCursor((old) => {
          if (old + replayMinutes * 60000 >= end) {
            setPlaying(false);
            return end;
          }
          return old + replayMinutes * 60000;
        }),
      500,
    );
    return () => clearInterval(timer);
  }, [playing, end, replayMinutes]);
  const range = Number(rangeMinutes);
  const from = Number.isFinite(range) && range > 0 ? Math.max(start, at - range * 60000) : NaN;
  const duration = Number(horizon);
  const until =
    Number.isFinite(duration) && duration > 0
      ? Math.min(ms(model.dayEnd), at + Math.min(duration, 1440) * 60000)
      : at;
  const delay = Number(adjustmentDelay);
  const adjustmentFrom =
    adjustmentDelay.trim() && Number.isFinite(delay) && delay >= 0 ? at + delay * 60000 : NaN;
  const { state, stats, baseline, scenario, staffLoad } = useOperationsData(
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
  const sceneOperatorIds = new Set(sceneOperators.map((operator) => operator.id));
  const maxLoad = Math.max(
    0,
    ...(staffLoad?.operators
      .filter((operator) => sceneOperatorIds.has(operator.id))
      .map((operator) => operator.plannedMinutes ?? 0) ?? []),
  );
  const overdueIds = new Set(state?.demand.pastScheduled.map((ticket) => ticket.ticket_id));
  const closingTime =
    selectedQueue?.data.working_hours && Object.keys(selectedQueue.data.working_hours).length
      ? (queueClosingTime(
          { ...selectedQueue.data, timezone: selectedQueue.data.timezone ?? model.timezone },
          ms(model.now),
        ) ?? undefined)
      : undefined;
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
  if (!state) return <ThemedText>{t('operations.room.noCoverage')}</ThemedText>;
  return (
    <View style={{ flex: 1, backgroundColor: theme.backgroundElement }}>
      <ScrollView
        testID="operations-content"
        style={{ backgroundColor: theme.backgroundElement }}
        contentContainerStyle={styles.page}
      >
        <View style={styles.heading}>
          <View style={{ gap: 6, flex: 1 }}>
            <ThemedText type="small" style={{ color: theme.brand }}>
              ARRIVIO / PRO
            </ThemedText>
            <ThemedText type="title" style={{ fontSize: 32, lineHeight: 40 }}>
              {t('operations.room.title')}
            </ThemedText>
            <ThemedText>
              {state.queues[0]?.data.name ?? t('operations.room.organization')} · {model.timezone}
            </ThemedText>
          </View>
          {onRefresh && (
            <Button
              title={t('operations.room.refresh')}
              variant="secondary"
              textStyle={{ color: theme.text }}
              loading={refreshing}
              onPress={onRefresh}
            />
          )}
        </View>
        <View style={[styles.notice, { backgroundColor: theme.premiumSoft }]}>
          <ThemedText type="smallBold">
            {t(sample ? 'operations.room.sample' : 'operations.room.preview')}
          </ThemedText>
          <ThemedText type="small">{t('operations.room.progress')}</ThemedText>
        </View>
        <Segmented<Mode>
          contrast
          value={mode}
          onChange={(next) => {
            setMode(next);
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
        {showClosed && (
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
            <ThemedText type="small">{t('operations.room.sceneGuide')}</ThemedText>
            {state.demand.pastScheduled.length > 0 && (
              <ThemedText type="small">{t('operations.room.pastScheduledHelp')}</ThemedText>
            )}
            <ThemedText type="small">
              {t('operations.room.workRange', {
                from: Number.isFinite(from) ? clock(from) : '—',
                to: clock(at),
              })}
            </ThemedText>
            <View style={styles.grid}>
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
                    {state.demand.pastScheduled.some((ticket) => ticket.assignment_id === id) && (
                      <ThemedText type="small" style={{ color: theme.warning }}>
                        {t('operations.room.pastScheduled')}:{' '}
                        {
                          state.demand.pastScheduled.filter((ticket) => ticket.assignment_id === id)
                            .length
                        }
                      </ThemedText>
                    )}
                    {later > 0 && (
                      <ThemedText type="small">
                        {t('operations.room.laterToday')}: {later}
                      </ThemedText>
                    )}
                    {!professional && (
                      <View style={styles.cats}>
                        {waiting.slice(0, 12).map((ticket) => (
                          <View key={ticket.ticket_id} style={{ alignItems: 'center', gap: 3 }}>
                            <View
                              style={{ opacity: overdueIds.has(ticket.ticket_id) ? 0.5 : 1 }}
                              testID={`operations-cat-${ticket.ticket_number}`}
                            >
                              <PixelPet color={color} />
                            </View>
                            <OperationsTicketSign number={ticket.ticket_number} color={color} />
                            {overdueIds.has(ticket.ticket_id) && ticket.slot_end && (
                              <View
                                accessible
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
                      </View>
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
            <ThemedText type="subtitle">{t('operations.room.operators')}</ThemedText>
            <ThemedText type="small">{t('operations.room.currentLoadHelp')}</ThemedText>
            <View style={styles.row}>
              {[0, 1, 3].map((slots) => (
                <View key={slots} style={styles.row}>
                  <View
                    style={{
                      width: 18,
                      height: 10,
                      borderRadius: 3,
                      backgroundColor: operatorLoadColor(slots),
                      borderWidth: 1,
                      borderColor: theme.textSecondary,
                    }}
                  />
                  <ThemedText type="small">
                    {t('operations.room.delayBand', { slots: slots === 3 ? '3+' : slots })}
                  </ThemedText>
                </View>
              ))}
            </View>
            {!!staffLoad?.unstaffedTickets && (
              <ThemedText type="small">
                {t('operations.room.unstaffedLoad', { count: staffLoad.unstaffedTickets })}
              </ThemedText>
            )}
            <View style={styles.grid}>
              {sceneOperators.map((op) => {
                const selected = selection === op.id || op.assignments.includes(selection ?? '');
                const measured = stats?.operators.find((o) => o.id === op.id);
                const load = staffLoad?.operators.find((operator) => operator.id === op.id);
                return (
                  <Pressable
                    key={op.id}
                    accessibilityRole="button"
                    accessibilityLabel={op.name}
                    accessibilityState={{ selected }}
                    onPress={() => setSelection(selection === op.id ? null : op.id)}
                    style={[styles.operator, border, selected && selectionOutline]}
                  >
                    <View style={styles.row}>
                      <ThemedText
                        style={styles.number}
                        testID={`operations-processed-${op.id}`}
                        accessibilityLabel={t('operations.room.processedTitle', {
                          count: value(measured?.completedParticipations),
                        })}
                      >
                        {value(measured?.completedParticipations)}
                      </ThemedText>
                      {!professional && <PixelPet dog color={theme.brand} />}
                      <ThemedText type="smallBold">{op.name}</ThemedText>
                    </View>
                    <ThemedText type="small">
                      {t(
                        `operations.room.${op.unresolvedServices.length ? 'serviceEndUnknown' : op.serving.length ? 'serving' : !op.onShift ? 'offShift' : op.available ? 'available' : 'paused'}`,
                      )}
                    </ThemedText>
                    <View
                      accessible
                      accessibilityRole="progressbar"
                      accessibilityLabel={t('operations.room.currentLoadFor', { name: op.name })}
                      accessibilityValue={
                        load?.plannedMinutes == null
                          ? { text: t('operations.room.unknown') }
                          : {
                              min: 0,
                              max: maxLoad || 1,
                              now: load.plannedMinutes,
                              text: t('operations.room.loadMinutes', {
                                minutes: value(load.plannedMinutes),
                              }),
                            }
                      }
                      style={{
                        height: 12,
                        borderRadius: 6,
                        overflow: 'hidden',
                        backgroundColor: theme.backgroundElement,
                        borderWidth: 1,
                        borderColor: theme.textSecondary,
                      }}
                    >
                      <View
                        testID={`operations-load-${op.id}`}
                        style={{
                          height: '100%',
                          width: `${load?.plannedMinutes == null || !maxLoad ? 0 : Math.min(100, (load.plannedMinutes / maxLoad) * 100)}%`,
                          backgroundColor: operatorLoadColor(load?.lateSlots ?? null),
                        }}
                      />
                    </View>
                    <ThemedText type="small">
                      {t('operations.room.waitingLoad', {
                        count: load?.waitingShare == null ? '—' : '~' + value(load.waitingShare),
                        minutes:
                          load?.plannedMinutes == null ? '—' : '~' + value(load.plannedMinutes),
                      })}
                    </ThemedText>
                    <ThemedText type="small">
                      {t('operations.room.currentDelay', { minutes: value(load?.lateMinutes) })}
                    </ThemedText>
                    <ThemedText type="small">
                      {t('operations.room.cardOperatorWork', {
                        count: value(measured?.completedParticipations),
                        minutes: value(measured?.busyMinutes, measured?.busyMinutesIncomplete),
                      })}
                    </ThemedText>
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
                            style={[
                              styles.row,
                              {
                                padding: 8,
                                borderRadius: 8,
                                backgroundColor: theme.backgroundElement,
                              },
                            ]}
                          >
                            {!professional && (
                              <PixelPet
                                color={assignmentColor(session.assignment_id ?? 'unknown')}
                              />
                            )}
                            <ThemedText type="smallBold">
                              {t('operations.room.nowServing')}:
                            </ThemedText>
                            <OperationsTicketSign
                              number={number}
                              color={assignmentColor(session.assignment_id ?? 'unknown')}
                            />
                          </View>
                        );
                      })}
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
            <ThemedText type="small">{t('operations.room.topology')}</ThemedText>
          </>
        )}
        {mode === 'statistics' && (
          <>
            <View style={styles.row}>
              <ThemedText>{t('operations.room.lastMinutes')}</ThemedText>
              <TextInput
                accessibilityLabel={t('operations.room.lastMinutes')}
                keyboardType="numeric"
                value={rangeMinutes}
                onChangeText={setRangeMinutes}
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
                <ThemedText type="small">{t('operations.room.statsActivityHelp')}</ThemedText>
                {stats.serviceMinutesIncomplete && (
                  <ThemedText type="small">{t('operations.room.lowerBoundHelp')}</ThemedText>
                )}
                <View style={[styles.panel, border]}>
                  <ThemedText type="subtitle">{t('operations.room.workload')}</ThemedText>
                  <ThemedText type="small">{t('operations.room.workloadHelp')}</ThemedText>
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
                  <ThemedText type="small">{t('operations.room.durationHelp')}</ThemedText>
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
            <ThemedText type="small">{t('operations.room.scenarioChipGuide')}</ThemedText>
            <ThemedText type="small">{t('operations.room.allocationHelp')}</ThemedText>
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
                <ThemedText type="small">{t('operations.room.backlogComparisonHelp')}</ThemedText>
              </View>
            )}
            {scenario?.unknown && (
              <ThemedText>{t(`operations.room.${scenario.reason ?? 'noCoverage'}`)}</ThemedText>
            )}
            <ThemedText type="small">{t('operations.room.readOnly')}</ThemedText>
          </>
        )}
      </ScrollView>
      <OperationsTimelineControls
        start={start}
        end={end}
        at={at}
        live={live}
        monitoring={liveNow !== undefined}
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
        clock={clock}
        onPrecise={setPreciseTime}
        onMove={move}
        onReplay={() => {
          setPreciseEntry(null);
          setLive(false);
          setCursor(at >= end ? start : at);
          setPlaying((p) => !p);
        }}
        onLive={() => {
          setPreciseEntry(null);
          setPlaying(false);
          setLive(true);
          onRefresh?.();
        }}
      />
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
  heading: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  notice: { padding: 16, borderRadius: 12, gap: 6 },
  panel: { padding: 16, borderWidth: 1, borderRadius: 14, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  metric: { flexGrow: 1, flexBasis: 180, padding: 18, borderWidth: 1, borderRadius: 14, gap: 10 },
  number: { fontSize: 30, fontWeight: '700', lineHeight: 38 },
  queue: { flexGrow: 1, flexBasis: 290, padding: 18, borderRadius: 14, gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  cats: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingVertical: 14, minHeight: 80 },
  operator: { flexGrow: 1, flexBasis: 220, borderWidth: 2, borderRadius: 12, padding: 16, gap: 10 },
  timeline: { flexDirection: 'row', gap: 3 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, width: 80, fontSize: 16 },
  chip: { borderWidth: 1, borderRadius: 8, padding: 8 },
});
