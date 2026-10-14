import { act, renderHook } from '@testing-library/react-native';

import { useRefresh } from '@/hooks/use-refresh';

describe('useRefresh', () => {
  it('toggles refreshing around the loader and awaits it', async () => {
    let resolve!: () => void;
    const load = () => new Promise<void>((r) => (resolve = r));
    const { result } = await renderHook(() => useRefresh(load));

    expect(result.current.refreshing).toBe(false);
    let done: Promise<void>;
    await act(async () => {
      done = result.current.onRefresh();
    });
    expect(result.current.refreshing).toBe(true);

    await act(async () => {
      resolve();
      await done;
    });
    expect(result.current.refreshing).toBe(false);
  });

  it('clears refreshing even when the loader rejects (no unhandled rejection)', async () => {
    const load = () => Promise.reject(new Error('boom'));
    const { result } = await renderHook(() => useRefresh(load));

    await act(async () => {
      await result.current.onRefresh();
    });
    expect(result.current.refreshing).toBe(false);
  });
});
