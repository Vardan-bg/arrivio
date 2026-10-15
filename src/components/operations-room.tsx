import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';
import { Button } from './button';
import { Segmented } from './segmented';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  assignmentColor,
  effective,
  ms,
  simulate,
  snapshot,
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
  const state = useMemo(() => snapshot(model, at, queueId), [model, at, queueId]);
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
  return { state, stats, baseline, scenario };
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
  const [professional, setProfessional] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [rangeMinutes, setRangeMinutes] = useState('1440');
  const [horizon, setHorizon] = useState('60');
  const [adjustmentDelay, setAdjustmentDelay] = useState('0');
  const [preciseEntry, setPreciseEntry] = useState<{ at: number; text: string } | null>(null);
  const [scenarioState, setScenarioState] = useState<{ at: number; rows: StaffOverride[] } | null>(
    null,
  );
  const start = Math.max(ms(model.dayStart), ms(model.coverageStart));
  const end = ms(model.now);
  const at = live ? end : Math.max(start, Math.min(end, cursor));
  const overrides = scenarioState?.at === at ? scenarioState.rows : NO_OVERRIDES;
  const preciseMinutes =
    preciseEntry?.at === at
      ? preciseEntry.text
      : String(Math.round((at - ms(model.dayStart)) / 60000));
  function setPreciseMinutes(text: string) {
    setPreciseEntry({ at, text });
  }
  function setOverrides(rows: StaffOverride[] | ((old: StaffOverride[]) => StaffOverride[])) {
    setScenarioState({ at, rows: typeof rows === 'function' ? rows(overrides) : rows });
  }
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () =>
        setCursor((old) => {
          if (old + 60000 >= end) {
            setPlaying(false);
            return end;
          }
          return old + 60000;
        }),
      400,
    );
    return () => clearInterval(timer);
  }, [playing, end]);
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
    }).format(value);
  const value = (n: number | null | undefined) =>
    n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1);
  const name = (id: string | null, time = at) =>
    model.config.find(
      (a) =>
        a.kind === 'assignment' &&
        a.entity_id === id &&
        effective(a.effective_from, a.effective_to, time),
    )?.data.name ?? t('operations.room.unassigned');
  const border = { borderColor: theme.border, backgroundColor: theme.background };
  function move(time: number) {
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
  function metric(label: string, n: number | null | undefined) {
    return (
      <View key={label} style={[styles.metric, border]}>
        <ThemedText type="small">{label}</ThemedText>
        <ThemedText style={styles.number}>{value(n)}</ThemedText>
      </View>
    );
  }
  if (!state) return <ThemedText>{t('operations.room.noCoverage')}</ThemedText>;
  return (
    <ScrollView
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
      <View style={[styles.panel, border]}>
        <View style={styles.row}>
          <ThemedText type="smallBold">
            {t(
              live
                ? liveNow === undefined
                  ? 'operations.room.latest'
                  : 'operations.room.liveMonitoring'
                : 'operations.room.recorded',
            )}{' '}
            · {clock(at)}
          </ThemedText>
          <ThemedText type="small">
            {t('operations.room.coverage', { time: clock(start) })}
          </ThemedText>
        </View>
        <View style={styles.row}>
          <Button
            title="−15 min"
            variant="secondary"
            onPress={() => move(at - 900000)}
            disabled={at <= start}
          />
          <Button
            title="+15 min"
            variant="secondary"
            onPress={() => move(at + 900000)}
            disabled={at >= end}
          />
          <Button
            title={t(playing ? 'operations.room.pause' : 'operations.room.replay')}
            variant="secondary"
            onPress={() => {
              setLive(false);
              setCursor(at >= end ? start : at);
              setPlaying((p) => !p);
            }}
          />
          <Button
            title={t('operations.room.live')}
            onPress={() => {
              setPlaying(false);
              setLive(true);
              onRefresh?.();
            }}
          />
        </View>
        <View style={styles.row}>
          <ThemedText type="small">{t('operations.room.precise')}</ThemedText>
          <TextInput
            accessibilityLabel={t('operations.room.precise')}
            keyboardType="numeric"
            value={preciseMinutes}
            onChangeText={setPreciseMinutes}
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />
          <Button
            title={t('operations.room.go')}
            variant="secondary"
            disabled={!preciseMinutes.trim() || !Number.isFinite(Number(preciseMinutes))}
            onPress={() => move(ms(model.dayStart) + Number(preciseMinutes) * 60000)}
          />
        </View>
        <View accessibilityLabel={t('operations.room.timeline')} style={styles.timeline}>
          {Array.from({ length: 25 }, (_, i) => {
            const time = start + ((end - start) * i) / 24;
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={clock(time)}
                onPress={() => move(time)}
                style={{
                  flex: 1,
                  minHeight: 34,
                  backgroundColor: time <= at ? theme.brand : theme.backgroundSelected,
                  borderRadius: 3,
                }}
              />
            );
          })}
        </View>
        <ThemedText type="small">
          {clock(start)} — {clock(end)} · {t('operations.room.todayOnly')}
        </ThemedText>
      </View>
      <Segmented<Mode>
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
      {mode === 'scene' && (
        <>
          <View style={styles.row}>
            <ThemedText type="subtitle">{t('operations.room.sharedQueues')}</ThemedText>
            <Button
              variant="secondary"
              title={t(
                professional ? 'operations.room.decorative' : 'operations.room.professional',
              )}
              onPress={() => setProfessional((p) => !p)}
            />
          </View>
          <View style={styles.grid}>
            {[
              ...new Set([
                ...state.assignments.map((a) => a.entity_id),
                ...state.tickets
                  .filter((t) => ['waiting', 'called'].includes(t.status))
                  .map((t) => t.assignment_id ?? 'unassigned'),
              ]),
            ].map((id) => {
              const waiting = state.tickets.filter(
                (t) =>
                  (t.assignment_id ?? 'unassigned') === id &&
                  ['waiting', 'called'].includes(t.status),
              );
              const color = assignmentColor(id);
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
                  style={[
                    styles.queue,
                    border,
                    { borderColor: selected ? color : theme.border, borderWidth: selected ? 3 : 1 },
                  ]}
                >
                  <View style={styles.row}>
                    <View style={[styles.dot, { backgroundColor: color }]} />
                    <ThemedText type="smallBold">{name(id)}</ThemedText>
                    <ThemedText style={styles.number}>{waiting.length}</ThemedText>
                  </View>
                  <ThemedText type="small">{t('operations.room.waiting')}</ThemedText>
                  {!professional && (
                    <View style={styles.cats}>
                      {waiting.slice(0, 12).map((ticket) => (
                        <View key={ticket.ticket_id} style={{ alignItems: 'center', gap: 3 }}>
                          <PixelPet color={color} />
                          <View
                            style={{
                              borderColor: color,
                              borderWidth: 1,
                              borderLeftWidth: 4,
                              borderRadius: 3,
                              paddingHorizontal: 4,
                              backgroundColor: theme.backgroundElement,
                            }}
                          >
                            <ThemedText style={{ fontSize: 10 }}>
                              {ticket.ticket_number ?? '·'}
                            </ThemedText>
                          </View>
                        </View>
                      ))}
                      {waiting.length > 12 && <ThemedText>+{waiting.length - 12}</ThemedText>}
                    </View>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
                    <View style={{ height: 18, width: 4, backgroundColor: theme.textSecondary }} />
                    <View style={{ height: 4, flex: 1, backgroundColor: color }} />
                    <View style={{ height: 18, width: 4, backgroundColor: theme.textSecondary }} />
                  </View>
                </Pressable>
              );
            })}
          </View>
          <ThemedText type="subtitle">{t('operations.room.operators')}</ThemedText>
          <View style={styles.grid}>
            {state.operators
              .filter(
                (o) =>
                  o.assignments.some((id) => state.assignments.some((a) => a.entity_id === id)) ||
                  o.serving.some((s) => !queueId || s.queue_id === queueId),
              )
              .map((op) => {
                const selected = selection === op.id || op.assignments.includes(selection ?? '');
                return (
                  <Pressable
                    key={op.id}
                    accessibilityRole="button"
                    accessibilityLabel={op.name}
                    accessibilityState={{ selected }}
                    onPress={() => setSelection(selection === op.id ? null : op.id)}
                    style={[
                      styles.operator,
                      border,
                      { borderColor: selected ? theme.brand : theme.border },
                    ]}
                  >
                    {!professional && <PixelPet dog color={theme.brand} />}
                    <ThemedText type="smallBold">{op.name}</ThemedText>
                    <ThemedText type="small">
                      {t(
                        `operations.room.${op.serving.length ? 'serving' : !op.onShift ? 'offShift' : op.available ? 'available' : 'paused'}`,
                      )}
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
                    {!professional && (
                      <View
                        style={{
                          padding: 8,
                          borderTopWidth: 5,
                          borderColor: theme.brand,
                          backgroundColor: theme.backgroundElement,
                          borderRadius: 3,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <View
                          style={{
                            width: 24,
                            height: 18,
                            borderWidth: 3,
                            borderColor: theme.textSecondary,
                            backgroundColor: theme.background,
                          }}
                        />
                        <ThemedText type="small">
                          {op.serving
                            .map(
                              (s) =>
                                state.tickets.find((ticket) => ticket.ticket_id === s.ticket_id)
                                  ?.ticket_number,
                            )
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </ThemedText>
                      </View>
                    )}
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
            <ThemedText>{Number.isFinite(from) ? `${clock(from)} – ${clock(at)}` : '—'}</ThemedText>
          </View>
          {!stats ? (
            <ThemedText>{t('operations.room.noCoverage')}</ThemedText>
          ) : (
            <>
              <View style={styles.grid}>
                {metric(t('operations.room.completed'), stats.completed)}
                {metric(t('operations.room.cancelled'), stats.cancelled)}
                {metric(t('operations.room.serviceMinutes'), stats.serviceMinutes)}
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
                        {op.busyShare == null ? value(null) : `${Math.round(op.busyShare * 100)}%`}
                      </ThemedText>
                    </View>
                    <ThemedText type="small">
                      {t('operations.room.queueBusy')}: {value(op.busyMinutes)} min ·{' '}
                      {t('operations.room.availableTime')}: {value(op.availableMinutes)} min
                    </ThemedText>
                    {op.otherQueueMinutes != null && op.otherQueueMinutes > 0 && (
                      <ThemedText type="small">
                        {t('operations.room.otherQueues')}: {value(op.otherQueueMinutes)} min
                      </ThemedText>
                    )}
                    <View style={styles.row}>
                      {op.assignments
                        .filter((a) => a.minutes > 0)
                        .map((a) => (
                          <View
                            key={a.id ?? 'unknown'}
                            style={[
                              styles.chip,
                              { borderColor: assignmentColor(a.id ?? 'unknown') },
                            ]}
                          >
                            <ThemedText type="small">
                              {name(a.id)}: {value(a.minutes)} min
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
                {stats.assignments.map((a) => (
                  <View key={a.id ?? 'unknown'} style={styles.row}>
                    <View
                      style={[styles.dot, { backgroundColor: assignmentColor(a.id ?? 'unknown') }]}
                    />
                    <ThemedText style={{ flex: 1 }}>{name(a.id)}</ThemedText>
                    <ThemedText>
                      {t('operations.room.assignmentSummary', {
                        completed: a.completed,
                        cancelled: a.cancelled,
                        minutes: value(a.serviceMinutes),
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
                    title={t(
                      current.available
                        ? 'operations.room.makeUnavailable'
                        : 'operations.room.makeAvailable',
                    )}
                    onPress={() => changeOperator(op.id, current.assignmentIds, !current.available)}
                  />
                  <View style={styles.row}>
                    {op.assignableAssignments
                      .filter((id) => state.assignments.some((a) => a.entity_id === id))
                      .map((id) => (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityLabel={`${op.name} · ${name(id)}`}
                          accessibilityState={{ checked: current.assignmentIds.includes(id) }}
                          key={id}
                          onPress={() =>
                            changeOperator(
                              op.id,
                              current.assignmentIds.includes(id)
                                ? current.assignmentIds.filter((a) => a !== id)
                                : [...current.assignmentIds, id],
                              current.available,
                            )
                          }
                          style={[
                            styles.chip,
                            {
                              borderColor: assignmentColor(id),
                              backgroundColor: current.assignmentIds.includes(id)
                                ? theme.backgroundSelected
                                : theme.background,
                            },
                          ]}
                        >
                          <ThemedText>
                            {name(id)}
                            {!op.assignments.includes(id)
                              ? ` · ${t('operations.room.hypotheticalAddition')}`
                              : ''}
                          </ThemedText>
                        </Pressable>
                      ))}
                  </View>
                </View>
              );
            })}
          </View>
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
                    {value(baseline.assignments.find((b) => b.id === a.id)?.backlogMinutes ?? null)}{' '}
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
