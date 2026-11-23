import { useEffect } from 'react';
import { usePathname } from 'expo-router';

import { installGoogleAnalytics, trackPageView } from '@/lib/web-analytics';

/**
 * Loads Google Analytics and reports client-side route changes only after the
 * visitor allows analytics storage. Installation runs before the first page
 * view in the same commit, so the initial page is counted once.
 */
export function useGoogleAnalytics(allowed: boolean): void {
  const pathname = usePathname() ?? '/';
  useEffect(() => {
    if (allowed) installGoogleAnalytics();
  }, [allowed]);
  useEffect(() => {
    if (allowed) trackPageView(pathname);
  }, [allowed, pathname]);
}
