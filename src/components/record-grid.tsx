import { Children, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Spacing } from '@/constants/theme';

export type RecordsView = 'list' | 'grid';

/**
 * Number of grid columns that fit `width` with tiles of at least
 * `minItemWidth` and `gap` between them, capped at `maxColumns`. Returns at
 * least 1 (and 1 while the container is still unmeasured).
 */
export function fitColumns(
  width: number,
  minItemWidth: number,
  gap: number,
  maxColumns: number,
): number {
  if (width <= 0 || minItemWidth <= 0) return 1;
  return Math.max(1, Math.min(Math.floor((width + gap) / (minItemWidth + gap)), maxColumns));
}

type RecordGridProps = {
  /** `list` = a single full-width column; `grid` = auto-wrapping tiles. */
  view: RecordsView;
  /** Minimum tile width in grid mode; columns shrink to fit the container. */
  minItemWidth?: number;
  /** Ceiling on grid columns (the "4 cols, 3, 2…" cap). */
  maxColumns?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Lays out record cards either as a single column (`list`) or as a responsive
 * grid (`grid`) that fits as many tiles of at least `minItemWidth` as the
 * container allows, capped at `maxColumns` — so a phone shows one or two
 * columns and a wide web view up to `maxColumns`. The container width is read
 * from its own layout, so it must not carry the horizontal padding of its
 * parent (padding shrinks the measured content box correctly because the grid
 * is measured after the parent's padding).
 */
export function RecordGrid({
  view,
  minItemWidth = 260,
  maxColumns = 4,
  gap = Spacing.three,
  style,
  children,
}: RecordGridProps) {
  const [width, setWidth] = useState(0);

  function onLayout(event: LayoutChangeEvent) {
    const next = event.nativeEvent.layout.width;
    setWidth((prev) => (Math.abs(prev - next) > 0.5 ? next : prev));
  }

  let columns = 1;
  if (view === 'grid') {
    columns = fitColumns(width, minItemWidth, gap, maxColumns);
  }
  const itemWidth = columns > 1 ? (width - gap * (columns - 1)) / columns : width;

  return (
    <View onLayout={onLayout} style={[view === 'grid' ? styles.grid : styles.list, { gap }, style]}>
      {Children.toArray(children).map((child, index) => (
        <View
          key={index}
          style={view === 'grid' ? { width: columns > 1 ? itemWidth : '100%' } : styles.listItem}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' },
  list: { flexDirection: 'column' },
  listItem: { width: '100%' },
});
