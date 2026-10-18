import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from '@/components/themed-text';
import { barHeights, bucketSeries, type ChartBar } from '@/lib/chart-bars';

type BarChartProps = {
  /** One bar per point, oldest first. */
  points: ChartBar[];
  /** Cap the rendered bar count (bucketed, not dropped). */
  maxBars?: number;
  height?: number;
  /** Format the value shown in the accessibility label. */
  formatValue?: (value: number) => string;
};

/**
 * Minimal bar chart built from plain Views (native + web, no charting
 * dependency). Heights come from the pure `barHeights`; buckets from
 * `bucketSeries`. Each bar carries an accessibility label so a screen reader
 * can read the series.
 */
export function BarChart({ points, maxBars = 14, height = 120, formatValue }: BarChartProps) {
  const theme = useTheme();
  const bars = bucketSeries(points, maxBars);
  const heights = barHeights(
    bars.map((b) => b.value),
    height,
  );
  const max = Math.max(0, ...bars.map((b) => b.value));

  return (
    <View style={styles.wrap}>
      <View style={[styles.plot, { height }]}>
        {bars.map((bar, i) => (
          <View
            key={`${bar.label}-${i}`}
            accessibilityRole="image"
            accessibilityLabel={`${bar.label}: ${formatValue ? formatValue(bar.value) : bar.value}`}
            style={[
              styles.bar,
              {
                height: Math.max(heights[i], 2),
                backgroundColor: bar.value === max && max > 0 ? theme.primary : theme.brand,
              },
            ]}
          />
        ))}
      </View>
      <View style={styles.labels}>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {bars[0]?.label ?? ''}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {bars[bars.length - 1]?.label ?? ''}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4 },
  plot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  bar: {
    flex: 1,
    minWidth: 3,
    borderRadius: 2,
  },
  labels: { flexDirection: 'row', justifyContent: 'space-between' },
});
