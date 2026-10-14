import { useCallback, useState } from 'react';

/**
 * Pull-to-refresh state for a screen's loader: `refreshing` drives the spinner,
 * `onRefresh` awaits the loader so the indicator clears exactly when the data has
 * landed. Pair with `RefreshableScrollView` / `RefreshableFlatList`.
 *
 * A loader that rejects does not leave an unhandled rejection — the screen owns
 * its own error UI (most loaders set an error state internally), so the failure
 * is swallowed here and the spinner is always cleared.
 */
export function useRefresh(load: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } catch {
      /* the screen's loader reports its own errors */
    } finally {
      setRefreshing(false);
    }
  }, [load]);
  return { refreshing, onRefresh };
}
