import { act, renderHook } from '@testing-library/react-native';

import { useRangeWatchers } from '@/hooks/use-range-watchers';

jest.mock('@/lib/api/freed-slots', () => ({
  getSlotDensity: jest.fn(),
}));

const api = () => jest.requireMock('@/lib/api/freed-slots');

const range = {
  start: new Date('2026-10-01T09:00:00.000Z'),
  end: new Date('2026-10-01T10:00:00.000Z'),
};

describe('useRangeWatchers', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    api().getSlotDensity.mockResolvedValue({ applied: 3, slots: 2, density: 1.5 });
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('reports the overlapping watcher count after the debounce', async () => {
    const { result } = await renderHook(() => useRangeWatchers('q1', null, range));
    expect(result.current).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(api().getSlotDensity).toHaveBeenCalledWith('q1', null, [range.start, range.end]);
    expect(result.current).toBe(3);
  });

  it('does not query without a range', async () => {
    const { result } = await renderHook(() => useRangeWatchers('q1', null, null));

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(api().getSlotDensity).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });
});

it('does not query when denied and cancels pending requests on revocation', async () => {
  jest.useFakeTimers();
  api().getSlotDensity.mockClear();
  const { rerender, result } = await renderHook<number | null, { enabled: boolean }>(
    ({ enabled }) => useRangeWatchers('q1', null, range, enabled),
    { initialProps: { enabled: false } },
  );
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  expect(api().getSlotDensity).not.toHaveBeenCalled();
  await rerender({ enabled: true });
  await rerender({ enabled: false });
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  expect(api().getSlotDensity).not.toHaveBeenCalled();
  expect(result.current).toBeNull();
  jest.useRealTimers();
});
