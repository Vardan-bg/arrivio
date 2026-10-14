import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Range picker grid with two corner handles (J3).
 *
 * `order` defines the linear reading order of the grid, which is what a "range"
 * spans:
 *   - 'col' (default): columns are chronological (days across), rows secondary
 *     (times down) — the time step.
 *   - 'row': rows are chronological (weeks down), columns are the weekdays —
 *     the calendar-style day step.
 *
 * Interaction:
 *   - press a cell → it highlights; drag → both corners collapse onto the
 *     pointer (a single cell follows the finger); double-tap/double-click →
 *     collapse the range to that cell; single click/tap → move the active
 *     handle (end by default; tapping a corner handle makes it active).
 *   - On web a transparent layer owns the mouse gesture; on native the cells'
 *     long-press arms the drag so a plain swipe still scrolls.
 * Corner handles can also be dragged directly. Cells that are full are still
 * selectable (that is what the watch is for) but drawn greyed.
 */

export type SlotCell = { start: Date; end: Date } | null;
export type SlotColumn = { label: string; key: string };
export type GridPos = { col: number; row: number };
export type SlotRange = { start: GridPos; end: GridPos };
/** A label centred across a span of rows (a month in the calendar grid). */
export type SlotWatermark = { key: string; label: string; fromRow: number; toRow: number };

const CELL_W = 66;
const CELL_H = 28;
const GAP = 3;
const LABEL_W = 52;
const HEADER_H = 26;
const HANDLE = 21;
/** Invisible touch target around each triangle (the triangle itself is a
 *  zero-size view, which native hit-testing barely registers). */
const HANDLE_TOUCH = 44;
const HANDLE_PAD = HANDLE_TOUCH - HANDLE;
const DOUBLE_TAP_MS = 300;
const LONG_PRESS_MS = 150;

function cellLeft(col: number): number {
  return LABEL_W + col * (CELL_W + GAP);
}
function cellTop(row: number): number {
  return HEADER_H + row * (CELL_H + GAP);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Wrapped so the React Compiler purity lint does not flag the event handler. */
function nowMs(): number {
  return Date.now();
}

// RN's CursorValue type only allows 'auto' | 'pointer'; react-native-web passes
// any CSS cursor through, so the drag cursor is cast.
const DRAG_CURSOR = { cursor: 'grabbing' } as unknown as ViewStyle;

type CellProps = {
  col: number;
  row: number;
  left: number;
  top: number;
  selected: boolean;
  pressed: boolean;
  full: boolean;
  active: boolean;
  label: string | null;
  dot: string | null;
  border: string;
  baseBg: string;
  fullBg: string;
  accent: string;
  activeBg: string;
  onPress: (col: number, row: number) => void;
  onPressIn: (col: number, row: number) => void;
  onLongPress: (col: number, row: number) => void;
  onPressOut: (col: number, row: number) => void;
};

/**
 * A single grid cell. Memoised so a drag only re-renders the cells whose
 * selected/pressed state actually changed — without this a year-long calendar
 * (~370 cells) re-renders on every pointer move and the drag feels laggy.
 */
const Cell = memo(function Cell({
  col,
  row,
  left,
  top,
  selected,
  pressed,
  full,
  active,
  label,
  dot,
  border,
  baseBg,
  fullBg,
  accent,
  activeBg,
  onPress,
  onPressIn,
  onLongPress,
  onPressOut,
}: CellProps) {
  return (
    <Pressable
      testID={`cell-${col}-${row}`}
      delayLongPress={LONG_PRESS_MS}
      onPressIn={() => onPressIn(col, row)}
      onLongPress={() => onLongPress(col, row)}
      onPressOut={() => onPressOut(col, row)}
      onPress={() => onPress(col, row)}
      style={[
        styles.cell,
        {
          left,
          top,
          // Selection = accent border (no background change). The reserved
          // ("active") cell wears a gold tint instead of a border, so picking it
          // still shows the border; it is counted "full" by occupancy but is the
          // user's own offer, so it must not read as a locked/grey block.
          borderColor: selected || pressed ? accent : border,
          borderWidth: selected || pressed ? 2 : 1,
          backgroundColor: active ? activeBg : full ? fullBg : baseBg,
          opacity: full && !active ? 0.7 : 1,
        },
      ]}
    >
      {label ? <ThemedText style={styles.cellLabel}>{label}</ThemedText> : null}
      {dot ? (
        <View testID={`cell-dot-${col}-${row}`} style={[styles.cellDot, { backgroundColor: dot }]} />
      ) : null}
    </Pressable>
  );
});

type Props = {
  columns: SlotColumn[];
  rows: string[];
  slotAt: (col: number, row: number) => SlotCell;
  /** ISO start instants of slots that are currently full. */
  taken?: Set<string>;
  value: SlotRange | null;
  onChange: (range: SlotRange) => void;
  /** Linear reading order of the grid (see the module comment). */
  order?: 'row' | 'col';
  /** Small label drawn inside a cell (e.g. the day of the month). */
  cellLabel?: (col: number, row: number) => string | null;
  /** Tiny coloured dot in a cell's corner (e.g. the slot's delay colour);
   *  null draws none. */
  cellDot?: (col: number, row: number) => string | null;
  /** Faint labels painted across their block of cells (month watermarks). */
  watermarks?: SlotWatermark[];
  /** Render positions with no slot (closed / past) as non-selectable cells so
   *  the gap reads as "closed" instead of looking like a missing cell. A range
   *  can still span across them; they are never part of the selection. */
  showClosed?: boolean;
  /** Only one cell may be selected at a time (no handles, no range drag). Used
   *  by the watch view to pick a single offered slot. */
  singleCell?: boolean;
  /** ISO starts of "active" cells (e.g. slots with a pending freed-slot offer):
   *  drawn with a primary border so they stand out from the plain grid. */
  activeCells?: Set<string>;
  /** While true there is no availability data yet, so every cell reads as
   *  locked instead of optimistically open (booking/claim only after the
   *  server answers). */
  loading?: boolean;
  /** Border colour of the selected cell(s). Defaults to the theme primary. */
  accent?: string;
  /** Background tint of the reserved/"active" cell (a pending offer). Defaults
   *  to the soft premium gold. */
  activeBg?: string;
};

export function SlotRangePicker({
  columns,
  rows,
  slotAt,
  taken,
  value,
  onChange,
  order = 'col',
  cellLabel,
  cellDot,
  watermarks,
  showClosed = false,
  singleCell = false,
  activeCells,
  loading = false,
  accent,
  activeBg,
}: Props) {
  const theme = useTheme();
  const accentColor = accent ?? theme.primary;
  const activeTint = activeBg ?? theme.premiumSoft;
  // Which handle the next single click moves; the end handle is active by
  // default so the first click extends the range.
  const [active, setActive] = useState<'start' | 'end'>('end');
  const [pressed, setPressed] = useState<GridPos | null>(null);

  // Latest values read from stable callbacks/responders.
  const valueRef = useRef<SlotRange | null>(value);
  useEffect(() => {
    valueRef.current = value;
  });
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  });
  const orderRef = useRef(order);
  useEffect(() => {
    orderRef.current = order;
  });
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // Render-time comparison uses the prop directly (reading a ref during render
  // is disallowed); the stable callbacks read `orderRef` instead.
  const cmp = (a: GridPos, b: GridPos): number =>
    order === 'row' ? a.row - b.row || a.col - b.col : a.col - b.col || a.row - b.row;

  // Stable: reads order/onChange through refs, so the memoised cells and the
  // responders never capture a stale closure.
  const emit = useCallback((next: SlotRange) => {
    const c = (a: GridPos, b: GridPos) =>
      orderRef.current === 'row' ? a.row - b.row || a.col - b.col : a.col - b.col || a.row - b.row;
    const ordered =
      c(next.start, next.end) <= 0
        ? { start: next.start, end: next.end }
        : { start: next.end, end: next.start };
    valueRef.current = ordered;
    onChangeRef.current(ordered);
  }, []);

  const dragOrigin = useRef<GridPos>({ col: 0, row: 0 });
  const cellDrag = useRef<{ start: GridPos; moved: boolean } | null>(null);
  const layerOrigin = useRef({ x: 0, y: 0 });
  const lastTap = useRef(0);
  const lastTapCell = useRef<GridPos | null>(null);
  // Native touch: a long-press arms the drag (so a plain swipe still scrolls).
  const holdCell = useRef<GridPos | null>(null);
  const longPressed = useRef(false);

  const cellFromPoint = useCallback(
    (x: number, y: number): GridPos | null => {
      const col = Math.floor((x - LABEL_W) / (CELL_W + GAP));
      const row = Math.floor((y - HEADER_H) / (CELL_H + GAP));
      if (col < 0 || row < 0 || col >= columns.length || row >= rows.length) return null;
      return { col, row };
    },
    [columns.length, rows.length],
  );

  // Stable cell handlers (used by the memoised cells).
  const onCellPress = useCallback(
    (col: number, row: number) => {
      if (longPressed.current) {
        longPressed.current = false;
        return;
      }
      if (singleCell) {
        emit({ start: { col, row }, end: { col, row } });
        return;
      }
      const now = nowMs();
      const isDouble =
        now - lastTap.current < DOUBLE_TAP_MS &&
        lastTapCell.current?.col === col &&
        lastTapCell.current?.row === row;
      if (isDouble) {
        lastTap.current = 0;
        lastTapCell.current = null;
        emit({ start: { col, row }, end: { col, row } });
        return;
      }
      lastTap.current = now;
      lastTapCell.current = { col, row };
      const current = valueRef.current;
      if (!current) {
        emit({ start: { col, row }, end: { col, row } });
      } else if (activeRef.current === 'start') {
        emit({ start: { col, row }, end: current.end });
      } else {
        emit({ start: current.start, end: { col, row } });
      }
    },
    [emit, singleCell],
  );

  const onCellPressIn = useCallback(() => {
    longPressed.current = false;
    holdCell.current = null;
  }, []);

  const onCellLongPress = useCallback((col: number, row: number) => {
    // Arm the touch drag; the grid responder takes over on the next move.
    longPressed.current = true;
    holdCell.current = { col, row };
    setPressed({ col, row });
  }, []);

  const onCellPressOut = useCallback(() => {
    setPressed(null);
    // Keep holdCell when a long-press armed the drag so the grid can still
    // claim the gesture (cleared on the next touch start / on release).
    if (!longPressed.current) holdCell.current = null;
  }, []);

  const startResponder = useMemo(
    () =>
      // The refs are only read inside gesture handlers, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Capture + block the native responder so the surrounding ScrollView
        // cannot swallow the drag (the slow/no-response corner on device).
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          setActive('start');
          dragOrigin.current = valueRef.current?.start ?? { col: 0, row: 0 };
        },
        onPanResponderMove: (_e, g) => {
          const current = valueRef.current;
          if (!current) return;
          const origin = dragOrigin.current;
          const next = {
            col: clamp(origin.col + Math.round(g.dx / (CELL_W + GAP)), 0, columns.length - 1),
            row: clamp(origin.row + Math.round(g.dy / (CELL_H + GAP)), 0, rows.length - 1),
          };
          emit({ start: next, end: current.end });
        },
      }),
    [columns.length, rows.length, emit],
  );

  const endResponder = useMemo(
    () =>
      // The refs are only read inside gesture handlers, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          setActive('end');
          dragOrigin.current = valueRef.current?.end ?? { col: 0, row: 0 };
        },
        onPanResponderMove: (_e, g) => {
          const current = valueRef.current;
          if (!current) return;
          const origin = dragOrigin.current;
          const next = {
            col: clamp(origin.col + Math.round(g.dx / (CELL_W + GAP)), 0, columns.length - 1),
            row: clamp(origin.row + Math.round(g.dy / (CELL_H + GAP)), 0, rows.length - 1),
          };
          emit({ start: current.start, end: next });
        },
      }),
    [columns.length, rows.length, emit],
  );

  // Web-only interaction layer: press highlight, drag-select, double-click.
  // It is a sibling above the cells but below the handles, so the corner
  // handles still receive their own touches.
  const layerResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const ne = evt.nativeEvent;
          layerOrigin.current = { x: ne.pageX - ne.locationX, y: ne.pageY - ne.locationY };
          const pos = cellFromPoint(ne.locationX, ne.locationY);
          cellDrag.current = pos ? { start: pos, moved: false } : null;
          setPressed(pos);
        },
        onPanResponderMove: (_evt, g) => {
          const drag = cellDrag.current;
          if (!drag) return;
          const pos = cellFromPoint(g.moveX - layerOrigin.current.x, g.moveY - layerOrigin.current.y);
          if (!pos) return;
          if (!drag.moved && pos.col === drag.start.col && pos.row === drag.start.row) return;
          // Both corners follow the pointer: the selection is a single cell that
          // moves with the mouse (ranges are set with the corner handles).
          drag.moved = true;
          setPressed(pos);
          emit({ start: pos, end: pos });
        },
        onPanResponderRelease: () => {
          setPressed(null);
          const drag = cellDrag.current;
          cellDrag.current = null;
          if (!drag || drag.moved) return;
          // Single-cell mode: a click is a pick, never a range (the cells'
          // own onPress is unreachable on web — the layer sits above them).
          if (singleCell) {
            emit({ start: drag.start, end: drag.start });
            return;
          }
          const now = nowMs();
          const isDouble =
            now - lastTap.current < DOUBLE_TAP_MS &&
            lastTapCell.current?.col === drag.start.col &&
            lastTapCell.current?.row === drag.start.row;
          if (isDouble) {
            lastTap.current = 0;
            lastTapCell.current = null;
            emit({ start: drag.start, end: drag.start });
            return;
          }
          lastTap.current = now;
          lastTapCell.current = drag.start;
          const current = valueRef.current;
          if (!current) {
            emit({ start: drag.start, end: drag.start });
          } else if (activeRef.current === 'start') {
            emit({ start: drag.start, end: current.end });
          } else {
            emit({ start: current.start, end: drag.start });
          }
        },
      }),
    [cellFromPoint, emit, singleCell],
  );

  // Native touch drag: only claims the gesture once a long-press has armed it
  // (`holdCell`), so a normal swipe on the grid still scrolls the page.
  const gridTouch = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: () => holdCell.current != null,
        onMoveShouldSetPanResponderCapture: () => holdCell.current != null,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          const start = holdCell.current;
          if (!start) return;
          cellDrag.current = { start, moved: false };
          setPressed(start);
        },
        onPanResponderMove: (_evt, g) => {
          const drag = cellDrag.current;
          if (!drag) return;
          // Cell pitch is fixed, so the hovered cell is the armed cell plus the
          // gesture delta in cells — no measuring needed (works under scroll).
          const pos = {
            col: clamp(drag.start.col + Math.round(g.dx / (CELL_W + GAP)), 0, columns.length - 1),
            row: clamp(drag.start.row + Math.round(g.dy / (CELL_H + GAP)), 0, rows.length - 1),
          };
          if (!drag.moved && pos.col === drag.start.col && pos.row === drag.start.row) return;
          drag.moved = true;
          setPressed(pos);
          emit({ start: pos, end: pos });
        },
        onPanResponderRelease: () => {
          cellDrag.current = null;
          holdCell.current = null;
          setPressed(null);
        },
        onPanResponderTerminate: () => {
          cellDrag.current = null;
          holdCell.current = null;
          setPressed(null);
        },
      }),
    [columns.length, rows.length, emit],
  );

  const inRange = (pos: GridPos): boolean => {
    if (!value) return false;
    return cmp(value.start, pos) <= 0 && cmp(pos, value.end) <= 0;
  };

  const gridSize = {
    width: cellLeft(columns.length) + HANDLE,
    height: cellTop(rows.length) + HANDLE,
  };

  return (
    <View style={styles.wrapper}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator
        contentContainerStyle={styles.scrollContent}
      >
        <View style={gridSize} {...gridTouch.panHandlers}>
          {columns.map((c, col) => (
            <View key={c.key} style={[styles.headerCell, { left: cellLeft(col) }]}>
              <ThemedText type="smallBold" numberOfLines={1}>
                {c.label}
              </ThemedText>
            </View>
          ))}

          {rows.map((label, row) => (
            <View key={`label:${row}`} style={[styles.rowLabel, { top: cellTop(row) }]}>
              <ThemedText type="small" themeColor="textSecondary">
                {label}
              </ThemedText>
            </View>
          ))}

          {rows.map((_label, row) =>
            columns.map((c, col) => {
              const slot = slotAt(col, row);
              if (!slot) {
                if (!showClosed) return null;
                return (
                  <View
                    key={`${c.key}:${row}:closed`}
                    style={[
                      styles.cell,
                      styles.closed,
                      { left: cellLeft(col), top: cellTop(row), borderColor: theme.border },
                    ]}
                  />
                );
              }
              return (
                <Cell
                  key={`${c.key}:${row}`}
                  col={col}
                  row={row}
                  left={cellLeft(col)}
                  top={cellTop(row)}
                  selected={inRange({ col, row })}
                  pressed={pressed?.col === col && pressed?.row === row}
                  full={loading || (taken?.has(slot.start.toISOString()) ?? false)}
                  active={activeCells?.has(slot.start.toISOString()) ?? false}
                  label={cellLabel?.(col, row) ?? null}
                  dot={cellDot?.(col, row) ?? null}
                  border={theme.border}
                  baseBg={theme.backgroundElement}
                  fullBg={theme.backgroundSelected}
                  accent={accentColor}
                  activeBg={activeTint}
                  onPress={onCellPress}
                  onPressIn={onCellPressIn}
                  onLongPress={onCellLongPress}
                  onPressOut={onCellPressOut}
                />
              );
            }),
          )}

          {/* Watermarks are centred across the full grid width and vertically
              between the first and last row of their span, faint enough to read
              as being behind the cells. */}
          {watermarks?.map((w) => {
            const top = cellTop(w.fromRow);
            const height = cellTop(w.toRow) + CELL_H - top;
            return (
              <View
                key={`wm:${w.key}`}
                style={[
                  styles.watermark,
                  { left: LABEL_W, top, width: cellLeft(columns.length) - GAP - LABEL_W, height },
                ]}
              >
                <Text numberOfLines={1} style={[styles.watermarkText, { color: theme.text }]}>
                  {w.label}
                </Text>
              </View>
            );
          })}

          {Platform.OS === 'web' && (
            <View
              style={[styles.interactionLayer, pressed ? DRAG_CURSOR : null]}
              {...layerResponder.panHandlers}
            />
          )}

          {/* Right-triangle handles: legs = HANDLE, the 90° vertex sits exactly
              on the start cell's top-left / end cell's bottom-right corner, so
              the two hypotenuses face each other across the selected range. */}
          {!singleCell && value && (
            <>
              <View
                {...startResponder.panHandlers}
                style={[
                  styles.handleTouch,
                  {
                    left: cellLeft(value.start.col) - HANDLE_PAD,
                    top: cellTop(value.start.row) - HANDLE_PAD,
                  },
                ]}
              >
                <View
                  style={[
                    styles.handle,
                    {
                      left: HANDLE_PAD,
                      top: HANDLE_PAD,
                      borderTopWidth: HANDLE,
                      borderTopColor: theme.primary,
                      borderRightWidth: HANDLE,
                      borderRightColor: 'transparent',
                      // While a cell drag is in progress both corners are passive.
                      opacity: pressed ? 0.4 : active === 'start' ? 1 : 0.4,
                    },
                  ]}
                />
              </View>
              <View
                {...endResponder.panHandlers}
                style={[
                  styles.handleTouch,
                  {
                    // Biased outward (down-right) so it only intrudes into the
                    // cell by the triangle's own size — the cell's middle stays
                    // holdable. The start handle is biased outward (up-left)
                    // the same way.
                    left: cellLeft(value.end.col) + CELL_W - HANDLE,
                    top: cellTop(value.end.row) + CELL_H - HANDLE,
                  },
                ]}
              >
                <View
                  style={[
                    styles.handle,
                    {
                      left: 0,
                      top: 0,
                      borderBottomWidth: HANDLE,
                      borderBottomColor: theme.primary,
                      borderLeftWidth: HANDLE,
                      borderLeftColor: 'transparent',
                      // While a cell drag is in progress both corners are passive.
                      opacity: pressed ? 0.4 : active === 'end' ? 1 : 0.4,
                    },
                  ]}
                />
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%', userSelect: 'none' },
  // Keep a narrow grid (the 7-column calendar, the single-day time grid)
  // centred inside the card instead of hugging the left edge.
  scrollContent: { flexGrow: 1, justifyContent: 'center' },
  headerCell: {
    position: 'absolute',
    top: 0,
    width: CELL_W,
    height: HEADER_H - GAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    position: 'absolute',
    left: 0,
    width: LABEL_W,
    height: CELL_H,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: Spacing.one,
  },
  cell: {
    position: 'absolute',
    width: CELL_W,
    height: CELL_H,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellLabel: { fontSize: 11, opacity: 0.7 },
  cellDot: { position: 'absolute', top: 3, right: 3, width: 6, height: 6, borderRadius: 3 },
  closed: { opacity: 0.3, borderStyle: 'dashed' },
  watermark: {
    position: 'absolute',
    zIndex: 2,
    pointerEvents: 'none',
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermarkText: { fontSize: 34, fontWeight: '700', opacity: 0.1, letterSpacing: 1 },
  interactionLayer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 1 },
  handleTouch: {
    position: 'absolute',
    width: HANDLE_TOUCH,
    height: HANDLE_TOUCH,
    zIndex: 5,
    cursor: 'pointer',
  },
  handle: { position: 'absolute', width: 0, height: 0 },
});
