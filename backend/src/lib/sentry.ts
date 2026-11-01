import * as Sentry from '@sentry/node';

import { scrubEvent, scrubLog } from '../shared/observability';
import { config } from '../config';

/**
 * Backend error reporting.
 *
 * Initialised before Fastify is constructed so `fastifyIntegration` can capture
 * 5xx responses and unhandled route errors. Without a DSN this is a no-op, so
 * local dev and the test suite never contact Sentry.
 *
 * PII collection is off by default and every event goes through the shared
 * scrubber: request headers/cookies/bodies and user identity never leave the
 * process.
 */

let initialised = false;

export function sentryEnabled(): boolean {
  return initialised;
}

export function initSentry(): boolean {
  if (initialised) return true;
  if (!config.sentry.dsn) return false;

  const tracesSampleRate = Number.isFinite(config.sentry.tracesSampleRate)
    ? Math.min(1, Math.max(0, config.sentry.tracesSampleRate))
    : 0;

  Sentry.init({
    dsn: config.sentry.dsn,
    environment: config.sentry.environment,
    release: config.sentry.release || undefined,
    // v11 replaced `sendDefaultPii` with `dataCollection`, and its DEFAULTS NOW
    // COLLECT MORE (user info, cookies, headers, bodies, DB/GenAI payloads).
    // Pin the restrictive v10 behavior explicitly; the shared scrubber is the
    // second layer, not the only one.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
        response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
    },
    tracesSampleRate,
    integrations: [
      Sentry.fastifyIntegration({
        shouldHandleError: (_error, _request, reply) => reply.statusCode >= 500,
      }),
      // Pino is the API's only logger (Fastify's default). Levels are pinned
      // explicitly: the integration default captures EVERY pino level as a
      // Sentry Log (one per request), while `error.levels` defaults to `[]`, so
      // without this block 5xx/worker failures would produce no issues at all.
      // warn → log, error/fatal → issue, info/debug/trace stay on stdout.
      Sentry.pinoIntegration({
        error: { levels: ['error', 'fatal'] },
        log: { levels: ['warn'] },
      }),
    ],
    beforeSend: (event) => scrubEvent(event),
    // `beforeSend` and `dataCollection` do not apply to logs; the scrubber is
    // the only thing standing between pino bindings and Sentry Logs.
    beforeSendLog: (log) => scrubLog(log),
  });

  initialised = true;
  return true;
}

/** Report an error the route/integration could not attach to a request. */
export function captureException(error: unknown): void {
  if (initialised) Sentry.captureException(error);
}

/** Flush queued events on shutdown; never block exit longer than `timeoutMs`. */
export async function flushSentry(timeoutMs = 2_000): Promise<void> {
  if (!initialised) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
    /* best effort */
  }
}
