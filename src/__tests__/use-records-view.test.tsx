import { act, renderHook } from '@testing-library/react-native';

import { useRecordsView } from '@/hooks/use-records-view';

jest.mock('@/lib/storage', () => ({
  storage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() },
}));

const storageMock = () => jest.requireMock('@/lib/storage').storage as {
  get: jest.Mock;
  set: jest.Mock;
};

describe('useRecordsView', () => {
  beforeEach(() => {
    storageMock().get.mockResolvedValue(null);
    storageMock().set.mockResolvedValue(undefined);
  });
  afterEach(() => jest.clearAllMocks());

  it('defaults to list and reads the stored choice for its page', async () => {
    storageMock().get.mockResolvedValue('grid');
    const { result } = await renderHook(() => useRecordsView('recordsView.home'));

    await act(async () => {});

    expect(storageMock().get).toHaveBeenCalledWith('recordsView.home');
    expect(result.current[0]).toBe('grid');
  });

  it('falls back to list for a missing or invalid stored value', async () => {
    storageMock().get.mockResolvedValue('bogus');
    const { result } = await renderHook(() => useRecordsView('recordsView.home'));

    await act(async () => {});

    expect(result.current[0]).toBe('list');
  });

  it('persists the new choice under its page key', async () => {
    const { result } = await renderHook(() => useRecordsView('recordsView.myPlaces'));

    await act(async () => {
      result.current[1]('grid');
    });

    expect(result.current[0]).toBe('grid');
    expect(storageMock().set).toHaveBeenCalledWith('recordsView.myPlaces', 'grid');
  });

  it('does not let a slow stored read undo a user tap', async () => {
    let resolveGet!: (value: string | null) => void;
    storageMock().get.mockReturnValue(new Promise((r) => (resolveGet = r)));
    const { result } = await renderHook(() => useRecordsView('recordsView.home'));

    await act(async () => {
      result.current[1]('grid');
    });
    await act(async () => {
      resolveGet('list');
    });

    expect(result.current[0]).toBe('grid');
  });
});
