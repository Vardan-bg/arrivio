/** Separate async boundary so the web entry never eagerly imports the SDK. */
export const loadSentrySdk = () => import('@sentry/react');
