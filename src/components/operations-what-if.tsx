import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Minus,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import { ThemedText } from './themed-text';
import { OperationsRangeFields } from './operations-range-fields';
import { OperationsWorkloadComparison } from './operations-workload-comparison';
import { OperationsApplyConfiguration } from './operations-apply-configuration';
import { useTheme } from '@/hooks/use-theme';
import {
  assignmentColor,
  balanceBenefit,
  configurationAssignments,
  configurationBenefit,
  durationEstimator,
  effective,
  ms,
  operationsClock,
  operationsRangeTime,
  operationsTimeEntry,
  operationsWorkingRange,
  operationsRecordedEnd,
  simulate,
  slotDurationReference,
  suggestCategoryConfiguration,
  type OperationsTimeline,
  type SimulationComparison,
  type StaffOverride,
  type ConfigurationSuggestion,
  type OperationsRange,
  type OperationsTimeEntry,
  type DurationAssumption,
} from '@/lib/operations';

export { operationsRangeTime as scenarioTime } from '@/lib/operations';
type Change = {
  operatorId: string;
  assignmentIds: string[];
  from?: OperationsTimeEntry;
  to?: OperationsTimeEntry;
};
type Guidance = { result: ConfigurationSuggestion; signature: string };
export type OperationsScenarioDraft = {
  from: OperationsTimeEntry;
  to: OperationsTimeEntry;
  changes: Change[];
  filter: string | null;
  guidance?: Guidance | null;
  editing?: boolean;
  /** Old in-memory fields are accepted during upgrade, but never used in a run. */
  remaining?: string;
  durationAssumption?: DurationAssumption;
};
const signature = (range: OperationsRange, changes: StaffOverride[]) =>
  JSON.stringify([range.from, range.to, changes]);

/** One configuration, filled manually or automatically. All edits recalculate;
 * only opening a fresh draft or pressing the automatic button starts a search. */
export function OperationsWhatIf({
  model,
  queueId,
  at,
  active,
  showInfo,
  onInterval,
  savedDraft,
  onDraft,
  range: controlledRange,
  onRangeChange,
  hideRangeFields = false,
  onApplied,
}: {
  model: OperationsTimeline;
  queueId?: string;
  at: number;
  active: boolean;
  showInfo: boolean;
  onInterval?: (range: OperationsRange | null) => void;
  savedDraft?: OperationsScenarioDraft | null;
  onDraft?: (draft: OperationsScenarioDraft) => void;
  range?: OperationsRange;
  onRangeChange?: (range: OperationsRange) => void;
  hideRangeFields?: boolean;
  onApplied?: () => void;
}) {
  const { t } = useTranslation(),
    theme = useTheme();
  const key = (name: string) => t(`operations.scenario.${name}`);
  const initial = operationsWorkingRange(model, queueId);
  const [localRange, setLocalRange] = useState<OperationsRange>(() =>
    savedDraft
      ? {
          from: operationsRangeTime(savedDraft.from, model),
          to: operationsRangeTime(savedDraft.to, model),
        }
      : initial,
  );
  const range = controlledRange ?? localRange,
    { from, to } = range;
  const setRange = (value: OperationsRange) => {
    setLocalRange(value);
    onRangeChange?.(value);
  };
  const [changes, setChanges] = useState<Change[]>(
    () =>
      savedDraft?.changes.map((c) => ({
        operatorId: c.operatorId,
        assignmentIds: [...c.assignmentIds],
      })) ?? [],
  );
  const [filter, setFilter] = useState<string | null>(savedDraft?.filter ?? null);
  const [expandedOperator, setExpandedOperator] = useState<string | null>(null);
  const [impactDetails, setImpactDetails] = useState(false);
  const [guidance, setGuidance] = useState<Guidance | null>(savedDraft?.guidance ?? null);
  const attempted = useRef(!!savedDraft);
  const evidence = useRef(model);
  useEffect(() => {
    const previous = evidence.current;
    if (
      ['config', 'events', 'sessions', 'eligibility', 'shifts', 'availability', 'operators'].some(
        (field) =>
          previous[field as keyof OperationsTimeline] !== model[field as keyof OperationsTimeline],
      )
    )
      setGuidance(null);
    evidence.current = model;
  }, [model]);
  const valid =
    Number.isFinite(from) &&
    Number.isFinite(to) &&
    from >= ms(model.coverageStart) &&
    from < to &&
    to <= operationsRecordedEnd(model);
  const overrides = useMemo<StaffOverride[]>(
    () =>
      changes.map((c) => ({ operatorId: c.operatorId, assignmentIds: c.assignmentIds, queueId })),
    [changes, queueId],
  );
  useEffect(() => {
    if (active) onInterval?.(valid ? { from, to } : null);
  }, [active, valid, from, to, onInterval]);
  useEffect(() => {
    onDraft?.({
      from: Number.isFinite(from) ? operationsTimeEntry(from, model) : { text: '', occurrence: 0 },
      to: Number.isFinite(to) ? operationsTimeEntry(to, model) : { text: '', occurrence: 0 },
      changes,
      filter,
      guidance,
    });
  }, [model, from, to, changes, filter, guidance, onDraft]);
  const eligible =
    valid &&
    changes.every(
      (c) =>
        model.operators.some((o) => o.id === c.operatorId) &&
        c.assignmentIds.every((id) =>
          configurationAssignments(model, c.operatorId, from, to).includes(id),
        ),
    );
  const profiles = useMemo(
    () =>
      valid
        ? {
            adaptive: durationEstimator(model, Math.min(to, ms(model.now)), 'adaptive', {
              retrospective: true,
            }),
            conservative: durationEstimator(model, Math.min(to, ms(model.now)), 'conservative', {
              retrospective: true,
            }),
          }
        : null,
    [model, to, valid],
  );
  const run = useCallback(
    (staff: StaffOverride[], mode: 'adaptive' | 'conservative') =>
      active && valid && profiles
        ? simulate(model, from, to, staff, queueId, {
            recordedArrivals: true,
            retrospective: true,
            configuration: true,
            durationAssumption: mode,
            durationEstimates: profiles[mode],
          })
        : null,
    [active, valid, profiles, model, from, to, queueId],
  );
  const baseline = useMemo(() => run([], 'adaptive'), [run]);
  const scenario = useMemo(
    () => (eligible ? (changes.length ? run(overrides, 'adaptive') : baseline) : null),
    [eligible, changes.length, run, overrides, baseline],
  );
  const slower = useMemo(
    () =>
      eligible && changes.length
        ? { before: run([], 'conservative'), after: run(overrides, 'conservative') }
        : null,
    [eligible, changes.length, run, overrides],
  );
  const requestSuggestion = useCallback(() => {
    if (!valid) return;
    const result = suggestCategoryConfiguration(model, from, to, queueId);
    if (result.status === 'unknown' || result.status === 'limited') {
      setGuidance({ result, signature: signature({ from, to }, overrides) });
      return;
    }
    const staff = result.status === 'suggested' ? result.changes : [];
    setChanges(staff.map((c) => ({ operatorId: c.operatorId, assignmentIds: c.assignmentIds })));
    setFilter(null);
    setGuidance({ result, signature: signature({ from, to }, staff) });
  }, [valid, model, from, to, queueId, overrides]);
  useEffect(() => {
    if (active && valid && !attempted.current) {
      attempted.current = true;
      requestSuggestion();
    }
  }, [active, valid, requestSuggestion]);
  const currentGuidance =
    guidance?.signature === signature(range, overrides) ? guidance.result : null;
  const currentTier = configurationBenefit(baseline, scenario, queueId),
    currentSlowTier = configurationBenefit(slower?.before ?? null, slower?.after ?? null, queueId);
  const balanceVerified = !!(
    baseline &&
    scenario &&
    slower?.before &&
    slower.after &&
    balanceBenefit(baseline, scenario) &&
    balanceBenefit(slower.before, slower.after)
  );
  const waitingVerified =
    !!currentTier &&
    currentTier !== 'balance' &&
    !!currentSlowTier &&
    currentSlowTier !== 'balance';
  const robust = balanceVerified || waitingVerified;
  const verified = currentGuidance?.status === 'suggested' && robust;
  const balanceObjective = balanceVerified && !waitingVerified;
  const displayedGuidance =
    currentGuidance?.status === 'suggested' && !verified ? null : currentGuidance;
  const automaticShown =
    displayedGuidance?.status === 'suggested' ||
    (changes.length === 0 &&
      ['no_demand', 'no_improvement'].includes(displayedGuidance?.status ?? ''));
  const reference = useMemo(
    () => (active && valid ? slotDurationReference(model, from, to, queueId) : null),
    [active, valid, model, from, to, queueId],
  );
  const periodConfig = model.config.filter(
    (c) => ms(c.effective_from) < to && (!c.effective_to || ms(c.effective_to) > from),
  );
  const periodAssignments = [
    ...new Map(
      periodConfig
        .filter(
          (c) =>
            c.kind === 'assignment' &&
            (!queueId || c.data.queueId === queueId) &&
            !c.data.archived_at &&
            !periodConfig.some(
              (child) => child.kind === 'assignment' && child.data.parent_id === c.entity_id,
            ),
        )
        .map((c) => [c.entity_id, c]),
    ).values(),
  ];
  const ids = new Set(periodAssignments.map((c) => c.entity_id));
  const recorded = (operatorId: string) => [
    ...new Set(
      model.eligibility
        .filter(
          (e) =>
            e.operator_id === operatorId &&
            ids.has(e.assignment_id) &&
            ms(e.effective_from) < to &&
            (!e.effective_to || ms(e.effective_to) > from),
        )
        .map((e) => e.assignment_id),
    ),
  ];
  // Refresh evidence with the model; an unchanged draft is not proof that its
  // original confidence or trade-off classification is still valid.
  const confidence =
    changes.some((c) => c.assignmentIds.some((id) => !recorded(c.operatorId).includes(id))) ||
    scenario?.durationEvidence?.some((e) => e.source === 'planned')
      ? 'limited'
      : 'moderate';
  const name = (id: string | null, queue = false) =>
    model.config.find(
      (c) =>
        c.kind === (queue ? 'queue' : 'assignment') &&
        c.entity_id === id &&
        effective(c.effective_from, c.effective_to, from),
    )?.data.name ??
    periodConfig.find((c) => c.kind === (queue ? 'queue' : 'assignment') && c.entity_id === id)
      ?.data.name ??
    t('operations.room.unassigned');
  const display = (n: number | null | undefined) =>
    n == null ? '—' : String(Math.round(n * 10) / 10);
  const clock = (value: number) => operationsClock(value, model);
  const panel = [styles.panel, { borderColor: theme.border, backgroundColor: theme.background }];
  const a = baseline?.comparison,
    b = scenario?.comparison;
  const impacts = b?.impacts
    .map((row) => ({
      ...row,
      baseline: a?.impacts.find(
        (r) => r.queueId === row.queueId && r.assignmentId === row.assignmentId,
      ),
    }))
    .filter(
      (row) =>
        !queueId ||
        row.queueId === queueId ||
        Math.abs(
          row.waitingTicketMinutes -
            (row.baseline?.waitingTicketMinutes ?? row.waitingTicketMinutes),
        ) > 0.01,
    );
  const improved = impacts?.filter(
      (r) => r.baseline && r.waitingTicketMinutes < r.baseline.waitingTicketMinutes - 0.01,
    ),
    worsened = impacts?.filter((r) => {
      const before = r.baseline;
      const slowBefore = slower?.before?.comparison?.impacts.find(
        (p) => p.queueId === r.queueId && p.assignmentId === r.assignmentId,
      );
      const slowAfter = slower?.after?.comparison?.impacts.find(
        (p) => p.queueId === r.queueId && p.assignmentId === r.assignmentId,
      );
      return (
        (before &&
          (r.waitingTicketMinutes > before.waitingTicketMinutes + 0.01 ||
            r.maxDelayMinutes > before.maxDelayMinutes + 0.01 ||
            r.waiting > before.waiting ||
            r.completed < before.completed)) ||
        (slowBefore &&
          slowAfter &&
          (slowAfter.waitingTicketMinutes > slowBefore.waitingTicketMinutes + 0.01 ||
            slowAfter.maxDelayMinutes > slowBefore.maxDelayMinutes + 0.01 ||
            slowAfter.waiting > slowBefore.waiting ||
            slowAfter.completed < slowBefore.completed))
      );
    });

  const renderChange = (operatorId: string) => {
    const change = changes.find((c) => c.operatorId === operatorId);
    const operator = model.operators.find((o) => o.id === operatorId);
    const original = recorded(operatorId);
    const allowed = configurationAssignments(model, operatorId, from, to).filter((id) =>
      ids.has(id),
    );
    if (!change)
      return allowed.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={operator?.name + ' · ' + key('editCategories')}
          disabled={!valid}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          onPress={() => setChanges((rows) => [...rows, { operatorId, assignmentIds: original }])}
        >
          <Pencil size={18} color={theme.buttonText} aria-hidden />
        </Pressable>
      ) : null;
    const expanded = expandedOperator === operatorId;
    const visible = [...new Set([...(expanded ? allowed : original), ...change.assignmentIds])];
    return (
      <View testID={'scenario-change-' + operatorId} style={{ gap: 8 }}>
        <View style={styles.row}>
          {visible.map((id) => {
            const checked = change.assignmentIds.includes(id);
            const added = checked && !original.includes(id);
            const removed = !checked && original.includes(id);
            const Icon = added ? Plus : removed ? Minus : checked ? Check : Plus;
            const color = added ? theme.brand : removed ? theme.danger : theme.text;
            return (
              <Pressable
                key={id}
                testID={'scenario-category-' + operatorId + '-' + id}
                accessibilityRole="checkbox"
                accessibilityLabel={operator?.name + ' · ' + name(id)}
                accessibilityHint={key(
                  added
                    ? 'categoryAdded'
                    : removed
                      ? 'categoryRemoved'
                      : checked
                        ? 'categoryKept'
                        : 'categoryAvailable',
                )}
                accessibilityState={{ checked }}
                aria-checked={checked}
                onPress={() =>
                  setChanges((rows) =>
                    rows.map((c) =>
                      c.operatorId === operatorId
                        ? {
                            ...c,
                            assignmentIds: checked
                              ? c.assignmentIds.filter((a) => a !== id)
                              : [...c.assignmentIds, id],
                          }
                        : c,
                    ),
                  )
                }
                style={[
                  styles.chip,
                  {
                    borderColor: added ? theme.brand : removed ? theme.danger : theme.buttonBorder,
                    borderWidth: added || removed ? 2 : 1,
                    backgroundColor:
                      checked && !added ? theme.backgroundSelected : theme.background,
                  },
                ]}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: assignmentColor(id),
                  }}
                />
                <Icon size={14} color={color} aria-hidden />
                <ThemedText
                  style={{ color, textDecorationLine: removed ? 'line-through' : 'none' }}
                >
                  {name(id)}
                </ThemedText>
              </Pressable>
            );
          })}
          {allowed.some((id) => !visible.includes(id)) || expanded ? (
            <Button
              accessibilityRole="button"
              title={key(expanded ? 'hideCategories' : 'addCategory')}
              accessibilityLabel={
                operator?.name + ' · ' + key(expanded ? 'hideCategories' : 'addCategory')
              }
              icon={expanded ? ChevronUp : Plus}
              variant="ghost"
              accessibilityState={{ expanded }}
              onPress={() => setExpandedOperator(expanded ? null : operatorId)}
            />
          ) : null}
          <Button
            accessibilityRole="button"
            title={key('resetOperator')}
            accessibilityLabel={operator?.name + ' · ' + key('resetOperator')}
            icon={RotateCcw}
            variant="ghost"
            onPress={() => setChanges((rows) => rows.filter((c) => c.operatorId !== operatorId))}
          />
        </View>
        {model.eligibility.some(
          (e) =>
            e.operator_id === operatorId &&
            original.includes(e.assignment_id) &&
            ms(e.effective_from) < to &&
            (!e.effective_to || ms(e.effective_to) > from) &&
            (ms(e.effective_from) > from || (e.effective_to && ms(e.effective_to) < to)),
        ) && <ThemedText type="small">{key('recordedChanging')}</ThemedText>}
      </View>
    );
  };
  const recommendation = displayedGuidance ? (
    <View style={{ gap: 10 }} testID="scenario-suggestion">
      <ThemedText type="smallBold">
        {key(
          displayedGuidance.status === 'suggested' && balanceObjective
            ? 'suggestion.balanced'
            : `suggestion.${displayedGuidance.status}`,
        )}
      </ThemedText>
      {displayedGuidance.status === 'suggested' && a && b && (
        <>
          {!balanceObjective && (
            <ThemedText type="smallBold">
              {t('operations.scenario.suggestion.benefit', {
                minutes: display(a.waitingTicketMinutes - b.waitingTicketMinutes),
                percent: display(
                  a.waitingTicketMinutes > 0
                    ? (100 * (a.waitingTicketMinutes - b.waitingTicketMinutes)) /
                        a.waitingTicketMinutes
                    : 0,
                ),
                completed: display(b.completed - a.completed),
              })}
            </ThemedText>
          )}
          <ThemedText type="small">{key(`suggestion.confidence.${confidence}`)}</ThemedText>
          <ThemedText type="small">{key('durationRobust')}</ThemedText>
          {changes.some((c) =>
            c.assignmentIds.some((id) => !recorded(c.operatorId).includes(id)),
          ) && (
            <ThemedText type="small" style={{ color: theme.warning }}>
              {key('qualification')}
            </ThemedText>
          )}
          {(currentTier === 'tradeoff' || currentSlowTier === 'tradeoff') && (
            <ThemedText type="small" style={{ color: theme.warning }}>
              {key('strongTradeoff')}
            </ThemedText>
          )}
          {!balanceObjective && (
            <ThemedText type="small">
              {key('suggestion.better')}:{' '}
              {improved?.map((r) => name(r.assignmentId)).join(', ') || '—'}
            </ThemedText>
          )}
          <ThemedText type="small" style={worsened?.length ? { color: theme.warning } : undefined}>
            {key('suggestion.worse')}:{' '}
            {worsened?.map((r) => name(r.assignmentId)).join(', ') ||
              key('suggestion.noRegressions')}
          </ThemedText>
          {showInfo && slower?.before?.comparison && slower.after?.comparison && (
            <ThemedText type="small">
              {t('operations.scenario.suggestion.slower', {
                minutes: display(
                  slower.before.comparison.waitingTicketMinutes -
                    slower.after.comparison.waitingTicketMinutes,
                ),
                completed: display(
                  slower.after.comparison.completed - slower.before.comparison.completed,
                ),
                delay: display(
                  slower.after.comparison.maxDelayMinutes -
                    slower.before.comparison.maxDelayMinutes,
                ),
              })}
            </ThemedText>
          )}
        </>
      )}
      {displayedGuidance.status === 'no_improvement' &&
      a &&
      a.waiting > 0 &&
      baseline?.accounting &&
      baseline.capacityMinutes &&
      baseline.accounting.operatorBusyMinutes >= baseline.capacityMinutes * 0.95 ? (
        <ThemedText type="small">{key('suggestion.capacityBound')}</ThemedText>
      ) : null}
      {showInfo && (
        <ThemedText type="small">
          {t('operations.scenario.configurationsTested', { count: displayedGuidance.tested })}
        </ThemedText>
      )}
    </View>
  ) : null;
  const comparisonFooter = (
    <>
      {displayedGuidance?.status !== 'suggested' &&
        changes.some((c) => c.assignmentIds.some((id) => !recorded(c.operatorId).includes(id))) && (
          <ThemedText type="small" style={{ color: theme.warning }}>
            {key('qualification')}
          </ThemedText>
        )}
      {!eligible && <ThemedText>{key('invalidChanges')}</ThemedText>}
      {(baseline?.unknown || scenario?.unknown) && (
        <ThemedText>
          {t(`operations.room.${baseline?.reason ?? scenario?.reason ?? 'noCoverage'}`)}
        </ThemedText>
      )}
      {displayedGuidance?.status !== 'suggested' && (
        <ThemedText type="smallBold">
          {!changes.length
            ? key('noChanges')
            : !a || !b
              ? key('cannotCompare')
              : improved?.length && worsened?.length
                ? key('tradeoff')
                : improved?.length
                  ? key('improved')
                  : worsened?.length
                    ? key('worse')
                    : balanceObjective
                      ? key('balancedResult')
                      : a.waitingTicketMinutes === 0 && b.waitingTicketMinutes === 0
                        ? key('noWaiting')
                        : key('noEffect')}
        </ThemedText>
      )}
      {changes.length > 0 && a && b && displayedGuidance?.status !== 'suggested' && (
        <ThemedText
          testID="scenario-reliability"
          type="small"
          style={!robust ? { color: theme.warning } : undefined}
        >
          {robust
            ? key('durationRobust')
            : slower?.before?.unknown || slower?.after?.unknown
              ? key('robustUnknown')
              : key('notRobust')}
        </ThemedText>
      )}
      {!!scenario?.accounting?.backupLossMinutes && (
        <ThemedText type="small" style={{ color: theme.warning }}>
          {key('backupWarning')}
        </ThemedText>
      )}
      <View style={styles.row}>
        {[
          ['delay', a?.maxDelayMinutes, b?.maxDelayMinutes],
          ['waiting', a?.waiting, b?.waiting],
          ['completed', a?.completed, b?.completed],
        ].map(([label, original, proposed]) => (
          <View
            key={label}
            testID={`scenario-metric-${label}`}
            style={[...panel, { flex: 1, minWidth: 145 }]}
          >
            <ThemedText type="smallBold">{key(String(label))}</ThemedText>
            <ThemedText type="small">
              {key('same')}: {display(original as number | undefined)}
            </ThemedText>
            <ThemedText>
              {key('yours')}: {display(proposed as number | undefined)}
            </ThemedText>
          </View>
        ))}
      </View>
    </>
  );
  return (
    <View style={{ gap: 14 }}>
      {!hideRangeFields && (
        <OperationsRangeFields model={model} value={range} onChange={setRange} />
      )}
      {!valid && <ThemedText>{key('invalidRecordedPeriod')}</ThemedText>}
      <ThemedText type="small">{key('historyReview')}</ThemedText>
      <View style={styles.row}>
        <Button
          accessibilityRole="button"
          title={key(automaticShown ? 'automaticConfiguration' : 'chooseAutomatically')}
          icon={automaticShown ? Check : Sparkles}
          variant="secondary"
          disabled={!valid || automaticShown}
          aria-disabled={!valid || automaticShown}
          onPress={requestSuggestion}
        />
        {changes.length > 0 && (
          <Button
            accessibilityRole="button"
            title={t('operations.room.reset')}
            icon={RotateCcw}
            variant="ghost"
            onPress={() => {
              setChanges([]);
              setGuidance(null);
            }}
          />
        )}
      </View>
      <ThemedText type="small">{key('automatic')}</ThemedText>
      {onApplied && queueId && (
        <OperationsApplyConfiguration
          queueId={queueId}
          onApplied={onApplied}
          changes={
            valid && eligible && baseline && !baseline.unknown && scenario && !scenario.unknown
              ? changes
                  .map((c) => {
                    const original = recorded(c.operatorId);
                    return {
                      operatorId: c.operatorId,
                      add: c.assignmentIds.filter((id) => !original.includes(id)),
                      remove: original.filter((id) => !c.assignmentIds.includes(id)),
                    };
                  })
                  .filter((c) => c.add.length || c.remove.length)
              : []
          }
        />
      )}

      <OperationsWorkloadComparison
        model={model}
        from={from}
        to={to}
        queueId={queueId}
        before={baseline}
        after={scenario}
        slower={slower}
        changed={changes.length > 0}
        showInfo={showInfo}
        summary={recommendation}
        footer={comparisonFooter}
        renderChange={renderChange}
        changedOperators={changes.map((c) => ({
          id: c.operatorId,
          name: model.operators.find((o) => o.id === c.operatorId)?.name ?? key('operator'),
        }))}
      />

      <View style={{ gap: 6 }} testID="scenario-slot-reference">
        <ThemedText type="smallBold">
          {reference?.suggestedMinutes == null
            ? key('slotUnknown')
            : t('operations.scenario.slotReference', { minutes: reference.suggestedMinutes })}
        </ThemedText>
        {showInfo && (
          <>
            <ThemedText type="small">{key('slotHelp')}</ThemedText>
            <ThemedText type="small">
              {key('recordedSlot')}:{' '}
              {[
                ...new Set(
                  periodConfig
                    .filter((c) => c.kind === 'queue' && (!queueId || c.entity_id === queueId))
                    .map((c) => c.data.slot_duration)
                    .filter((n) => n != null),
                ),
              ].join(' → ') || '—'}{' '}
              min
            </ThemedText>
            {reference?.rows.map((r) => (
              <ThemedText key={`${r.queueId}:${r.assignmentId}`} type="small">
                {name(r.assignmentId)} ·{' '}
                {r.evidence.mean === null
                  ? key('durations.fallback')
                  : t('operations.scenario.durations.sample', {
                      assignment: name(r.assignmentId),
                      minutes: display(r.evidence.mean),
                      count: r.evidence.samples,
                    })}
              </ThemedText>
            ))}
          </>
        )}
      </View>
      {a && b && (
        <View style={panel}>
          <ThemedText type="subtitle">{key('chart')}</ThemedText>
          {a.waitingTicketMinutes === 0 && b.waitingTicketMinutes === 0 ? (
            <ThemedText testID="scenario-no-waiting" type="small">
              {key('noWaitingChart')}
            </ThemedText>
          ) : (
            <>
              <View style={styles.row}>
                <Button
                  accessibilityRole="button"
                  title={key('allAssignments')}
                  icon={Check}
                  variant="secondary"
                  accessibilityState={{ selected: filter === null }}
                  style={filter === null ? { borderColor: theme.brand, borderWidth: 2 } : undefined}
                  onPress={() => setFilter(null)}
                />
                {periodAssignments.map((c) => (
                  <Button
                    key={c.entity_id}
                    accessibilityRole="button"
                    title={name(c.entity_id)}
                    variant="secondary"
                    accessibilityState={{ selected: filter === c.entity_id }}
                    style={
                      filter === c.entity_id
                        ? { borderColor: theme.brand, borderWidth: 2 }
                        : undefined
                    }
                    onPress={() => setFilter(c.entity_id)}
                  />
                ))}
              </View>
              <WaitingChart a={a} b={b} from={from} to={to} at={at} filter={filter} />
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <ThemedText type="small">{clock(from)}</ThemedText>
                <ThemedText type="small">{clock(to)}</ThemedText>
              </View>
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                {key('same')} ┄
              </ThemedText>
              <ThemedText type="small" style={{ color: theme.brand }}>
                {key('yours')} ━
              </ThemedText>
              {at >= from && at <= to && (
                <ThemedText type="small">
                  {key('inspection')}: {clock(at)} · {key('same')}:{' '}
                  {display(
                    filter
                      ? (a.trace.filter((p) => p.at <= at).at(-1)?.assignments[filter] ?? 0)
                      : a.trace.filter((p) => p.at <= at).at(-1)?.waiting,
                  )}{' '}
                  → {key('yours')}:{' '}
                  {display(
                    filter
                      ? (b.trace.filter((p) => p.at <= at).at(-1)?.assignments[filter] ?? 0)
                      : b.trace.filter((p) => p.at <= at).at(-1)?.waiting,
                  )}
                </ThemedText>
              )}
            </>
          )}
        </View>
      )}
      {impacts && (
        <View style={panel}>
          <ThemedText type="subtitle">{key('impacts')}</ThemedText>
          {!!worsened?.length && (
            <ThemedText type="small" style={{ color: theme.warning }}>
              {key('suggestion.worse')}: {worsened.map((r) => name(r.assignmentId)).join(', ')}
            </ThemedText>
          )}
          <Button
            accessibilityRole="button"
            title={key(impactDetails ? 'hideImpacts' : 'showImpacts')}
            icon={impactDetails ? ChevronUp : ChevronDown}
            variant="ghost"
            accessibilityState={{ expanded: impactDetails }}
            onPress={() => setImpactDetails(!impactDetails)}
          />
          {impactDetails &&
            impacts.map((row) => {
              const delta = row.waitingTicketMinutes - (row.baseline?.waitingTicketMinutes ?? 0);
              return (
                <View key={`${row.queueId}:${row.assignmentId}`} style={styles.row}>
                  <ThemedText style={{ flex: 1 }}>
                    {name(row.assignmentId)}
                    {queueId && row.queueId !== queueId ? ` · ${name(row.queueId, true)}` : ''}
                  </ThemedText>
                  <ThemedText style={{ color: delta > 0.01 ? theme.danger : theme.text }}>
                    {Math.abs(delta) < 0.01
                      ? key('unchanged')
                      : key(delta > 0 ? 'moreWaiting' : 'lessWaiting')}
                  </ThemedText>
                  <ThemedText type="small">
                    {key('assignmentDelay')}: {display(row.baseline?.maxDelayMinutes)} →{' '}
                    {display(row.maxDelayMinutes)} min · {key('assignmentWaiting')}:{' '}
                    {display(row.baseline?.waiting)} → {row.waiting}
                  </ThemedText>
                </View>
              );
            })}
        </View>
      )}
      {showInfo && (
        <>
          <ThemedText type="small">{key('metricHelp')}</ThemedText>
          <ThemedText type="small">{key('mixedDispatch')}</ThemedText>
          <ThemedText type="small">{key('workloadHelp')}</ThemedText>
          <ThemedText type="small">{key('historyAssumptions')}</ThemedText>
          <ThemedText type="small">{key('suggestion.help')}</ThemedText>
          {changes.length > 0 && (
            <>
              <ThemedText type="small">{key('wholeRangeAllocation')}</ThemedText>
              <ThemedText type="small">{key('coverHelp')}</ThemedText>
            </>
          )}
        </>
      )}
      <ThemedText type="small">{t('operations.room.readOnly')}</ThemedText>
    </View>
  );
}

function WaitingChart({
  a,
  b,
  from,
  to,
  at,
  filter,
}: {
  a: SimulationComparison;
  b: SimulationComparison;
  from: number;
  to: number;
  at: number;
  filter: string | null;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const count = (point: SimulationComparison['trace'][number]) =>
    filter ? (point.assignments[filter] ?? 0) : point.waiting;
  const maximum = Math.max(1, ...a.trace.map(count), ...b.trace.map(count));
  const x = (time: number) => 16 + ((time - from) / (to - from)) * 568;
  const path = (data: SimulationComparison) =>
    data.trace
      .map(
        (p, i) =>
          `${i ? 'H' : 'M'}${x(p.at).toFixed(2)}${i ? 'V' : ' '}${(142 - (count(p) / maximum) * 126).toFixed(2)}`,
      )
      .join(' ');
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('operations.scenario.chartSummary', { maximum })}
      testID="scenario-waiting-chart"
    >
      <ThemedText type="small">{maximum}</ThemedText>
      <Svg width="100%" height={160} viewBox="0 0 600 160">
        <Line x1={16} x2={584} y1={142} y2={142} stroke={theme.border} />
        <Path
          testID="scenario-baseline-line"
          d={path(a)}
          fill="none"
          stroke={theme.textSecondary}
          strokeWidth={3}
          strokeDasharray="6 4"
        />
        <Path
          testID="scenario-changed-line"
          d={path(b)}
          fill="none"
          stroke={theme.brand}
          strokeWidth={3}
        />
        {at >= from && at <= to && (
          <Line x1={x(at)} x2={x(at)} y1={8} y2={150} stroke={theme.text} strokeDasharray="2 3" />
        )}
      </Svg>
      <ThemedText type="small">0</ThemedText>
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  periodRow: { alignItems: 'flex-end' },
  periodAction: { minHeight: 42 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  time: { borderWidth: 1, borderRadius: 8, padding: 10, width: 84, minHeight: 42 },
  chip: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
