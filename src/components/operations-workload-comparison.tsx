import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import {
  hasBalanceOpportunity,
  summarize,
  workloadBalance,
  type OperationsTimeline,
  type SimulationResult,
} from '@/lib/operations';
import { ThemedText } from './themed-text';

/** Compare identified people, not invented category ticket shares. Percentages
 * are busy / recorded available minutes, across the connected staffing pool.
 * The factual column is independent of both simulated dispatch runs. */
export function OperationsWorkloadComparison({
  model,
  from,
  to,
  queueId,
  before,
  after,
  slower,
  changed,
  showInfo,
  summary,
  footer,
  renderChange,
  changedOperators = [],
}: {
  model: OperationsTimeline;
  from: number;
  to: number;
  queueId?: string;
  before: SimulationResult | null;
  after: SimulationResult | null;
  slower: { before: SimulationResult | null; after: SimulationResult | null } | null;
  changed: boolean;
  showInfo: boolean;
  summary?: ReactNode;
  footer?: ReactNode;
  renderChange?: (id: string) => ReactNode;
  changedOperators?: { id: string; name: string }[];
}) {
  const { t } = useTranslation(),
    theme = useTheme();
  const key = (name: string) => t(`operations.scenario.review.${name}`);
  const actual = useMemo(() => summarize(model, from, to, queueId), [model, from, to, queueId]);
  const a = workloadBalance(before),
    b = workloadBalance(after);
  const panel = [styles.panel, { borderColor: theme.border, backgroundColor: theme.background }];
  if (!a || !b)
    return (
      <View style={panel}>
        {summary}
        {model.operators.map((op) => {
          const editor = renderChange?.(op.id);
          if (!editor) return null;
          const editing = changedOperators.some((c) => c.id === op.id);
          return (
            <View key={op.id}>
              <View style={styles.row}>
                <ThemedText type="smallBold" style={{ flex: 1 }}>
                  {op.name}
                </ThemedText>
                {!editing && editor}
              </View>
              {editing && editor}
            </View>
          );
        })}
        {footer}
      </View>
    );
  const percent = (value: number | null | undefined) =>
    value == null ? '—' : `${Math.round(value * 1000) / 10}%`;
  const duration = (value: number) => String(Math.round(value * 10) / 10);
  const rows = a.rows
    .map((r) => ({
      ...r,
      next: b.rows.find((n) => n.operatorId === r.operatorId),
      actual: actual?.operators.find((o) => o.id === r.operatorId),
      name: model.operators.find((o) => o.id === r.operatorId)?.name ?? key('unknownOperator'),
    }))
    .sort((x, y) => y.busy / y.available - x.busy / x.available || x.name.localeCompare(y.name));
  const slowA = workloadBalance(slower?.before ?? null),
    slowB = workloadBalance(slower?.after ?? null);
  const shares = rows.map((r) => r.actual?.busyShare);
  const recordedImbalance =
    shares.every((n) => n != null) &&
    Math.max(...(shares as number[])) - Math.min(...(shares as number[])) >= 0.25;
  return (
    <View testID="scenario-workload-report" style={panel}>
      {summary}
      <ThemedText type="subtitle">{key('title')}</ThemedText>
      <ThemedText type="small">
        {recordedImbalance
          ? key('recordedImbalance')
          : hasBalanceOpportunity(before)
            ? key('imbalance')
            : key('compare')}
      </ThemedText>
      <View style={styles.row}>
        <View style={styles.metric}>
          <ThemedText type="smallBold">{key('busiest')}</ThemedText>
          <ThemedText>
            {percent(a.maximum)} → {percent(b.maximum)}
          </ThemedText>
        </View>
        <View style={styles.metric}>
          <ThemedText type="smallBold">{key('gap')}</ThemedText>
          <ThemedText>
            {t('operations.scenario.review.points', {
              before: duration(a.spread * 100),
              after: duration(b.spread * 100),
            })}
          </ThemedText>
        </View>
      </View>
      <ThemedText type="small">{key('estimated')}</ThemedText>
      <View style={[styles.row, { justifyContent: 'flex-end' }]}>
        <ThemedText type="small" style={styles.column}>
          {key('recorded')}
        </ThemedText>
        <ThemedText type="small" style={styles.column}>
          {key('same')}
        </ThemedText>
        <ThemedText type="small" style={styles.column}>
          {key('trial')}
        </ThemedText>
      </View>
      {rows.map((r) => (
        <View testID={`scenario-workload-${r.operatorId}`} key={r.operatorId} style={{ gap: 5 }}>
          <View style={styles.row}>
            <ThemedText type="smallBold" style={{ flexGrow: 1, flexBasis: 160 }}>
              {r.name}
            </ThemedText>
            {!changedOperators.some((op) => op.id === r.operatorId) && renderChange?.(r.operatorId)}
            <View style={[styles.row, { justifyContent: 'flex-end' }]}>
              <ThemedText type="small" style={styles.column}>
                {percent(r.actual?.busyShare)}
              </ThemedText>
              <ThemedText type="small" style={styles.column}>
                {percent(r.busy / r.available)}
              </ThemedText>
              <ThemedText type="smallBold" style={styles.column}>
                {percent(r.next && r.next.available > 0 ? r.next.busy / r.next.available : null)}
              </ThemedText>
            </View>
          </View>
          {/* Shared 0–100% axis. Two rows compare utilization, never red/green
              employee ratings. Values above 100% stay visible in text. */}
          <View
            style={{ gap: 3 }}
            accessible
            accessibilityLabel={t('operations.scenario.review.operatorSummary', {
              name: r.name,
              before: percent(r.busy / r.available),
              after: percent(
                r.next && r.next.available > 0 ? r.next.busy / r.next.available : null,
              ),
            })}
          >
            <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
              <View
                style={{
                  height: 4,
                  width: `${Math.min(100, (100 * r.busy) / r.available)}%`,
                  backgroundColor: theme.textSecondary,
                }}
              />
            </View>
            <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
              <View
                style={{
                  height: 4,
                  width: `${Math.min(100, r.next && r.next.available > 0 ? (100 * r.next.busy) / r.next.available : 0)}%`,
                  backgroundColor: theme.brand,
                }}
              />
            </View>
          </View>
          {showInfo && (
            <ThemedText type="small">
              {t('operations.scenario.review.minutes', {
                recorded:
                  r.actual?.totalBusyMinutes == null ? '—' : duration(r.actual.totalBusyMinutes),
                before: duration(r.busy),
                after: r.next ? duration(r.next.busy) : '—',
                available: duration(r.available),
              })}
            </ThemedText>
          )}
          {changedOperators.some((op) => op.id === r.operatorId) && renderChange?.(r.operatorId)}
        </View>
      ))}
      {changedOperators
        .filter((op) => !rows.some((r) => r.operatorId === op.id))
        .map((op) => (
          <View key={op.id}>
            <ThemedText type="smallBold">{op.name}</ThemedText>
            {renderChange?.(op.id)}
          </View>
        ))}
      {changed && slowA && slowB && (
        <ThemedText testID="scenario-slower-workload" type="small">
          {t('operations.scenario.review.slower', {
            before: percent(slowA.maximum),
            after: percent(slowB.maximum),
          })}
        </ThemedText>
      )}
      {showInfo && <ThemedText type="small">{key('help')}</ThemedText>}
      {footer}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  metric: { flexGrow: 1, flexBasis: 140, gap: 4 },
  column: { width: 78, textAlign: 'right' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
});
