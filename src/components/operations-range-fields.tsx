import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { OperationsTimeField } from './operations-time-field';
import { ThemedText } from './themed-text';
import {
  operationsRangeTime,
  operationsTimeEntry,
  type OperationsRange,
  type OperationsTimeline,
  type OperationsTimeEntry,
} from '@/lib/operations';

/** Keep invalid typing visible without substituting the previous valid period.
 * Dragging an endpoint replaces these drafts with the new exact numeric range. */
export function OperationsRangeFields({
  model,
  value,
  onChange,
}: {
  model: OperationsTimeline;
  value: OperationsRange;
  onChange: (range: OperationsRange) => void;
}) {
  const { t } = useTranslation(),
    key = `${value.from}/${value.to}`;
  const [draft, setDraft] = useState<{
    key: string;
    from: OperationsTimeEntry;
    to: OperationsTimeEntry;
  } | null>(null);
  const entry = (time: number) =>
    Number.isFinite(time) ? operationsTimeEntry(time, model) : { text: '', occurrence: 0 };
  const entries =
    draft?.key === key ? draft : { key, from: entry(value.from), to: entry(value.to) };
  const update = (edge: 'from' | 'to', time: OperationsTimeEntry) => {
    const nextTime = operationsRangeTime(time, model);
    // Unparsable typing keeps its draft visible but never enters the range:
    // a NaN bound silently disables the statistics/what-if estimates and the
    // timeline handles until the user retypes.
    if (!Number.isFinite(nextTime)) {
      setDraft({ ...entries, [edge]: time, key });
      return;
    }
    const next = { ...value, [edge]: nextTime };
    setDraft({ ...entries, [edge]: time, key: `${next.from}/${next.to}` });
    onChange(next);
  };
  return (
    <View style={{ gap: 6 }} testID="operations-range-fields">
      <ThemedText type="smallBold">{t('operations.scenario.comparisonPeriod')}</ThemedText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <OperationsTimeField
          label={t('operations.scenario.start')}
          entry={entries.from}
          onChange={(e) => update('from', e)}
          model={model}
        />
        <OperationsTimeField
          label={t('operations.scenario.end')}
          entry={entries.to}
          onChange={(e) => update('to', e)}
          model={model}
        />
      </View>
    </View>
  );
}
