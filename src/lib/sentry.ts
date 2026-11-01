import type { ComponentType } from 'react';
import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';

import { scrubEvent } from '../../backend/src/shared/observability';

/**
 * App error reporting.
 *
 * The DSN is a public write key (`EXPO_PUBLIC_SENTRY_DSN`), so it is safe in
 * the JS bundle. Nothing is initialised without it: local dev, tests and a
 * DSN-less build keep the previous behavior. `sendDefaultPii` is off and every
 * event passes through the shared scrubber, so emails, query credentials and
 * user identity never leave the device.
 *
 * The static web export evaluates this module in Node; only a real browser (or
 * a native app) initialises the SDK. The root wrapper, however, is chosen from
 * the build-time DSN on both sides: a client-only wrapper adds a View to the
 * tree and makes every prerendered page fail hydration (React #418).
 */

const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
const shouldWrapRoot = dsn.length > 0;
let initialised = false;

function sampleRate(): number {
  const raw = Number(process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0');
  if (!Number.isFinite(raw)) return 0;
  return Math.min(1, Math.max(0, raw));
}

export function initClientSentry(): boolean {
  if (initialised) return true;
  if (!dsn) return false;
  if (Platform.OS === 'web' && typeof window === 'undefined') return false;

  Sentry.init({
    dsn,
    environment:
      process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || (__DEV__ ? 'development' : 'production'),
    release: process.env.EXPO_PUBLIC_SENTRY_RELEASE || undefined,
    sendDefaultPii: false,
    enableAutoSessionTracking: true,
    attachStacktrace: true,
    tracesSampleRate: sampleRate(),
    beforeSend: (event) => scrubEvent(event),
  });

  initialised = true;
  return true;
}

export function sentryEnabled(): boolean {
  return initialised;
}

/**
 * Wrap the root component when reporting is configured.
 *
 * The decision must not depend on `initialised`: that flag is false during the
 * static export, so using it would grow the client tree by Sentry's wrapper
 * View and mismatch the prerendered HTML.
 */
export function wrapRootLayout<P extends Record<string, unknown>>(
  Component: ComponentType<P>,
): ComponentType<P> {
  return shouldWrapRoot ? Sentry.wrap(Component) : Component;
}
