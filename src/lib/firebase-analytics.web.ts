/**
 * Web counterpart of the native Firebase Analytics bridge. The site reports
 * through its own consent-gated GA4 tag (`web-analytics.ts`), so this no-ops.
 */
export function setNativeAnalyticsEnabled(_enabled: boolean): void {}

export function logNativeScreen(_name: string): void {}

export function logNativeEvent(_name: string, _params?: Record<string, string | number>): void {}
