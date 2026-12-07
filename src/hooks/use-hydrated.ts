import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * True after the client has mounted on web, and from the start on native.
 *
 * Static-exported pages are rendered once without a browser viewport or device
 * storage. A component that branches on `useWindowDimensions` (or reads browser
 * state synchronously) must use this flag so its first client render matches
 * the prerendered HTML; the real layout can then be applied after hydration.
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration flag, intentional
    setHydrated(true);
  }, []);

  return hydrated;
}
