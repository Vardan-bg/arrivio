import { useCallback, useEffect, useRef, useState } from 'react';

import { storage } from '@/lib/storage';

import type { RecordsView } from '@/components/record-grid';

/**
 * Remembers a record collection's list/grid choice per page: the value is
 * seeded from device storage on mount (so the choice survives reloads and, on
 * web, is stored in the browser) and written back on every change. Starts as
 * `list` so the first paint matches the SSG prerender; the stored value is
 * applied after mount, unless the user has already switched (a slow read must
 * not undo a tap).
 */
export function useRecordsView(storageKey: string): [RecordsView, (view: RecordsView) => void] {
  const [view, setView] = useState<RecordsView>('list');
  const touched = useRef(false);

  useEffect(() => {
    let active = true;
    void storage.get(storageKey).then((stored) => {
      if (active && !touched.current && (stored === 'list' || stored === 'grid')) {
        setView(stored);
      }
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  const update = useCallback(
    (next: RecordsView) => {
      touched.current = true;
      setView(next);
      void storage.set(storageKey, next);
    },
    [storageKey],
  );

  return [view, update];
}
