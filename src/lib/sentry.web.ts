import type { ComponentType } from 'react';

import { scrubEvent } from '../../backend/src/shared/observability';
import { loadSentrySdk } from '@/lib/sentry-loader.web';

/**
 * Web error reporting.
 *
 * Two choices keep the browser entry small:
 *  - This file is selected by platform resolution, so `@sentry/react-native`
 *    (replay/feedback/RN wrapper) never enters the web graph.
 *  - `@sentry/react` itself re-exports the replay/feedback bundles, so it is
 *    loaded as an async chunk once the browser is idle (or immediately on the
 *    first unhandled error). The public entry does not pay for it on load.
 *
 * Errors raised before the chunk loads are buffered and flushed after init; the
 * DSN remains a public write key and every event still goes through scrubEvent.
 */

type SentryModule = typeof import('@sentry/react');
type SentryEvent = Parameters<SentryModule['captureException']>[0];

const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
let sdk: SentryModule | null = null;
let modulePromise: Promise<SentryModule> | null = null;
const pending: SentryEvent[] = [];
let listening = false;
const onError = (event: ErrorEvent) => report(event.error ?? event.message);
const onRejection = (event: PromiseRejectionEvent) => report(event.reason);

function sampleRate(): number {
  const raw = Number(process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0');
  if (!Number.isFinite(raw)) return 0;
  return Math.min(1, Math.max(0, raw));
}

function boot(): void {
  if (!dsn || typeof window === 'undefined' || modulePromise) return;
  modulePromise = loadSentrySdk().then((Sentry) => {
    if (!sdk) {
      Sentry.init({
        dsn,
        environment:
          process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || (__DEV__ ? 'development' : 'production'),
        release: process.env.EXPO_PUBLIC_SENTRY_RELEASE || undefined,
        sendDefaultPii: false,
        attachStacktrace: true,
        tracesSampleRate: sampleRate(),
        beforeSend: (event) => scrubEvent(event),
      });
      sdk = Sentry;
      // The SDK now owns global error capture; retaining our bootstrap
      // listeners would report every subsequent error twice.
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    }
    for (const error of pending.splice(0)) Sentry.captureException(error);
    return Sentry;
  });
  void modulePromise.catch(() => {
    modulePromise = null;
  });
}

function report(error: unknown): void {
  if (sdk) sdk.captureException(error);
  else pending.push(error as SentryEvent);
  boot();
}

export function initClientSentry(): boolean {
  if (!dsn || typeof window === 'undefined') return false;
  if (sdk || listening) return sdk !== null;
  listening = true;
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(() => boot(), { timeout: 4000 });
  } else {
    setTimeout(boot, 2000);
  }
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return false;
}

export function sentryEnabled(): boolean {
  return sdk !== null;
}

/**
 * No root wrapper on web: Expo Router already owns the root boundary. A custom
 * Sentry wrapper would also change the prerendered DOM before the async SDK is
 * available, which is exactly what the hydration contract forbids.
 */
export function wrapRootLayout<P extends Record<string, unknown>>(
  Component: ComponentType<P>,
): ComponentType<P> {
  return Component;
}
