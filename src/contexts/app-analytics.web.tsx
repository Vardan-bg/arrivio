import type { PropsWithChildren } from 'react';

/**
 * Web counterpart: the website uses its own consent-gated GA4 tag, so there is
 * no native analytics prompt or state to expose.
 */
export const APP_ANALYTICS_KEY = 'attndio.app-analytics-consent';

export type AppAnalyticsChoice = 'granted' | 'denied';

export function AppAnalyticsProvider({ children }: PropsWithChildren) {
  return <>{children}</>;
}

export const useAppAnalytics = () => ({
  choice: null as AppAnalyticsChoice | null,
  ready: true,
  enabled: false,
  choose: (_choice: AppAnalyticsChoice) => {},
});
