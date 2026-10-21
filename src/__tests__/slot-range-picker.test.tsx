import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { SlotRangePicker } from '@/components/slot-range-picker';

// Expose gesture callbacks to test movement without RN touch history internals.
jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  jest.spyOn(rn.PanResponder, 'create').mockImplementation((config: any) => ({
    panHandlers: { onTestGrant: config.onPanResponderGrant, onTestMove: config.onPanResponderMove },
  }));
  return rn;
});

// The picker only needs the palette; skip the theme provider.
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

const DAY = new Date(2026, 8, 28, 9, 0, 0);
const at = (minutes: number) => new Date(DAY.getTime() + minutes * 60000);

const columns = [{ label: 'Fri', key: 'fri' }];
const rows = ['09:00', '09:20'];
const slotAt = (_col: number, row: number) =>
  row === 0 ? { start: at(0), end: at(20) } : row === 1 ? { start: at(20), end: at(40) } : null;

async function renderPicker(props: Record<string, unknown> = {}) {
  const onChange = jest.fn();
  const utils = await render(
    <SlotRangePicker
      columns={columns}
      rows={rows}
      slotAt={slotAt}
      value={null}
      onChange={onChange}
      {...(props as object)}
    />,
  );
  return { onChange, ...utils };
}

/**
 * The picker is shared by the booking flow and the watch/claim views. These
 * cover the behaviour that broke: the claim views must pick a single cell (a
 * click on web once emitted a whole range because the interaction layer ignored
 * `singleCell`), while the booking flow still builds a range.
 *
 * Visual states (taken = grey block, offer = amber, selected = brand border)
 * are covered by the shared component + the live Playwright checks; asserting
 * memoised cell styles in jest proved unreliable here.
 */
describe('SlotRangePicker', () => {
  it('single-cell mode selects exactly one cell, never a range', async () => {
    const { onChange, getByTestId } = await renderPicker({ singleCell: true });
    await fireEvent.press(getByTestId('cell-0-0'));
    expect(onChange).toHaveBeenCalledWith({ start: { col: 0, row: 0 }, end: { col: 0, row: 0 } });
  });

  it('clicking another cell replaces the selection instead of moving a corner', async () => {
    const { onChange, getByTestId } = await renderPicker();
    await fireEvent.press(getByTestId('cell-0-0'));
    await fireEvent.press(getByTestId('cell-0-1'));
    const last = onChange.mock.calls.at(-1)?.[0];
    expect(last.start).toEqual({ col: 0, row: 1 });
    expect(last.end).toEqual({ col: 0, row: 1 });
  });

  it('single-cell mode hides both range handles', async () => {
    const { queryByTestId } = await renderPicker({
      singleCell: true,
      value: { start: { col: 0, row: 0 }, end: { col: 0, row: 0 } },
    });
    expect(queryByTestId('range-start-handle')).toBeNull();
    expect(queryByTestId('range-end-handle')).toBeNull();
  });

  it('dragging a corner extends a range of busy slots', async () => {
    const { getByTestId, onChange } = await renderPicker({
      busyRangesOnly: true,
      taken: new Set([at(0).toISOString(), at(20).toISOString()]),
      value: { start: { col: 0, row: 0 }, end: { col: 0, row: 0 } },
    });
    await fireEvent(getByTestId('range-end-handle'), 'testGrant', { nativeEvent: {} }, {});
    await fireEvent(
      getByTestId('range-end-handle'),
      'testMove',
      {
        nativeEvent: { touches: [], changedTouches: [] },
      },
      { dx: 0, dy: 31 },
    );
    expect(onChange).toHaveBeenLastCalledWith({
      start: { col: 0, row: 0 },
      end: { col: 0, row: 1 },
    });
  });

  it('rejects a dragged range containing an open slot', async () => {
    const { getByTestId, onChange } = await renderPicker({
      busyRangesOnly: true,
      taken: new Set([at(0).toISOString()]),
      value: { start: { col: 0, row: 0 }, end: { col: 0, row: 0 } },
    });
    await fireEvent(getByTestId('range-end-handle'), 'testGrant', {}, {});
    await fireEvent(getByTestId('range-end-handle'), 'testMove', {}, { dx: 0, dy: 31 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not select cells before availability is loaded', async () => {
    const { getByTestId, onChange } = await renderPicker({ loading: true });
    await fireEvent.press(getByTestId('cell-0-0'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders a per-cell dot only where the indicator provides one', async () => {
    const { getByTestId, queryByTestId } = await renderPicker({
      cellDot: (_col: number, row: number) => (row === 0 ? '#22c55e' : null),
    });
    const dot = getByTestId('cell-dot-0-0');
    expect(StyleSheet.flatten(dot.props.style)).toMatchObject({ backgroundColor: '#22c55e' });
    expect(queryByTestId('cell-dot-0-1')).toBeNull();
  });
});
