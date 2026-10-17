import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { DateInput } from '@/components/date-input';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  MAX_REPEAT_COUNT,
  addDays,
  expandRepeat,
  mergeDates,
  normalizeDates,
  todayString,
  type RepeatUnit,
} from '@/lib/occurrence-dates';

const UNITS: RepeatUnit[] = ['week', 'month', 'year'];

const DEFAULT_COUNT: Record<RepeatUnit, string> = { week: '4', month: '3', year: '2' };

type Props = {
  dates: string[];
  onChange: (dates: string[]) => void;
  disabled?: boolean;
  /** Earliest selectable date; defaults to today. */
  minDate?: string;
};

/**
 * The schedule editor behind multi-date attendance events: an explicit list of
 * dates plus a recurrence helper (weekly/monthly/yearly x N) that appends
 * generated dates to the same list, where every date stays individually
 * removable. Controlled and pure — the host owns the list.
 */
export function OccurrenceDatesEditor({ dates, onChange, disabled = false, minDate }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [unit, setUnit] = useState<RepeatUnit>('week');
  const [count, setCount] = useState(DEFAULT_COUNT.week);
  const minimum = minDate ?? todayString();

  const sorted = normalizeDates(dates);
  const anchor = sorted[0];

  function emit(next: string[]) {
    onChange(normalizeDates(next));
  }

  function addDate() {
    const last = sorted[sorted.length - 1];
    const next = last ? (addDays(last, 1) ?? minimum) : minimum;
    emit([...sorted, next]);
  }

  function removeDate(date: string) {
    emit(sorted.filter((entry) => entry !== date));
  }

  function addRepeats() {
    if (!anchor) return;
    const parsed = Math.min(Math.max(parseInt(count, 10) || 1, 1), MAX_REPEAT_COUNT);
    emit(mergeDates(sorted, expandRepeat(anchor, unit, parsed)));
  }

  return (
    <ThemedView style={styles.container}>
      {sorted.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('attendance.dates.empty')}
        </ThemedText>
      ) : (
        sorted.map((date) => (
          <View key={date} style={styles.dateRow}>
            <View style={styles.dateField}>
              <DateInput
                value={date}
                onChange={(next) => emit([...sorted.filter((entry) => entry !== date), next])}
              />
            </View>
            <Pressable
              accessibilityLabel={t('attendance.dates.removeDate')}
              disabled={disabled}
              onPress={() => removeDate(date)}
              style={[styles.removeBtn, { borderColor: theme.border }]}
            >
              <ThemedText>✕</ThemedText>
            </Pressable>
          </View>
        ))
      )}

      <Button
        title={t('attendance.dates.addDate')}
        variant="secondary"
        disabled={disabled}
        onPress={addDate}
      />

      <ThemedView style={[styles.repeatBox, { borderColor: theme.border }]}>
        <ThemedText type="smallBold">{t('attendance.dates.repeatUnit')}</ThemedText>
        <View style={styles.chipRow}>
          {UNITS.map((option) => (
            <Pressable
              key={option}
              accessibilityLabel={t(`attendance.dates.unit.${option}`)}
              disabled={disabled}
              onPress={() => {
                setUnit(option);
                setCount(DEFAULT_COUNT[option]);
              }}
              style={[
                styles.chip,
                { borderColor: theme.border },
                unit === option && { backgroundColor: theme.backgroundSelected },
              ]}
            >
              <ThemedText>{t(`attendance.dates.unit.${option}`)}</ThemedText>
            </Pressable>
          ))}
        </View>
        <View style={styles.repeatRow}>
          <ThemedText type="small">{t('attendance.dates.repeatCount')}</ThemedText>
          <View style={styles.countField}>
            <ThemedInput
              value={count}
              onChangeText={setCount}
              keyboardType="number-pad"
              editable={!disabled}
              accessibilityLabel={t('attendance.dates.repeatCount')}
            />
          </View>
          <Button
            title={t('attendance.dates.addRepeats')}
            variant="secondary"
            disabled={disabled || !anchor}
            onPress={addRepeats}
          />
        </View>
        {anchor ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.dates.repeatHint', { date: anchor })}
          </ThemedText>
        ) : null}
      </ThemedView>

      {sorted.length > 1 ? (
        <ThemedText type="small">{t('attendance.dates.selected', { count: sorted.length })}</ThemedText>
      ) : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.two, backgroundColor: 'transparent' },
  dateRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  dateField: { flex: 1 },
  removeBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  repeatBox: {
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.two,
    backgroundColor: 'transparent',
  },
  chipRow: { flexDirection: 'row', gap: Spacing.one, flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 20,
    borderWidth: 1,
  },
  repeatRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  countField: { width: 72 },
});
