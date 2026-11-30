import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import cors from '@fastify/cors';

import { config, envFiles } from './config';
import { sql } from './db';
import { assertProductionPaymentConfig, currentPaymentMode } from './lib/payment-availability';
import { assertProductionConfig } from './lib/production-config';
import { requestLogger } from './lib/request-logging';
import { initSentry } from './lib/sentry';
import { authPlugin } from './plugins/auth';
import { securityHeaders } from './plugins/security-headers';
import { paymentRoutes } from './routes/payments';
import { ticketRoutes } from './routes/tickets';
import { orgRoutes } from './routes/orgs';
import { queueLaunchRoutes } from './routes/queue-launch';
import { queueDeviceSessionRoutes } from './routes/queue-device-sessions';
import { queueRoutes } from './routes/queues';
import { accountRoutes } from './routes/account';
import { operatorRoutes } from './routes/operators';
import { monitorRoutes } from './routes/monitors';
import { analyticsRoutes } from './routes/analytics';
import { authRoutes } from './routes/auth';
import { oauthRoutes } from './routes/oauth';
import { scheduleRoutes } from './routes/schedule';
import { freedSlotRoutes } from './routes/freed-slots';
import { deviceRoutes } from './routes/devices';
import { clientRoutes } from './routes/clients';
import { geoRoutes } from './routes/geo';
import { seoRoutes } from './routes/seo';
import { translationRoutes } from './routes/translations';
import { translateRoutes } from './routes/translate';
import { translateTextRoutes } from './routes/translate-text';
import { localeRoutes } from './routes/locales';
import { aiJobRoutes } from './routes/ai-jobs';
import { realtime } from './plugins/realtime';
import { attendanceRoutes } from './routes/attendance';
import { webhookRoutes } from './routes/webhooks';
import { attendancePageRoutes } from './routes/attendance-page';
import { attendanceAnnouncementRoutes } from './routes/attendance-announcements';
import { placeRoutes } from './routes/places';
import { operationsRoutes } from './routes/operations';
import { adminRoutes } from './routes/admin';
import { adminAiRoutes } from './routes/admin-ai';
import { pricingAdminRoutes } from './routes/pricing';
import { supportBotRoutes } from './routes/support-bot';
import { crispBotRoutes } from './routes/crisp-bot';
import { discoverabilityRoutes } from './routes/discoverability';
import { editorialRoutes } from './routes/editorial';

export async function buildApp(
  options: {
    logger?: boolean;
    logStream?: { write(message: string): void };
    /** Test seam: exercise the strict allowlist without reloading `config`. */
    corsOrigin?: string;
  } = {},
): Promise<FastifyInstance> {
  // Fail fast before binding a port: a production process must never expose
  // the development mock checkout (it would hand out paid plans for free) or
  // serve traffic with dev origins/CORS/email/payment overrides.
  assertProductionPaymentConfig(currentPaymentMode());
  assertProductionConfig({
    nodeEnv: process.env.NODE_ENV,
    publicApiUrl: config.publicApiUrl,
    appWebUrl: config.appWebUrl,
    corsOrigin: config.corsOrigin,
    paymentMode: currentPaymentMode(),
    emailProvider: config.email.provider,
    emailSandboxFallback: config.email.sandboxFallback,
    ameriaTestOverride: config.ameria.testOverride,
    attendanceEncryptionKey: config.attendanceEncryptionKey,
    attendanceEncryptionKeyDedicated: Boolean(process.env.ATTENDANCE_ENCRYPTION_KEY),
    databaseUrl: config.databaseUrl,
    supabaseUrl: config.supabaseUrl,
    discoveryEnabled: config.discovery.enabled,
    discoverySiteUrl: config.discovery.siteUrl,
    trustProxyConfigured: config.trustProxyConfigured,
    trustProxy: config.trustProxy,
    bodyLimitBytes: config.bodyLimitBytes,
    sentryDsn: config.sentry.dsn,
    envFiles,
  });

  // Must precede Fastify so the integration instruments the instance and
  // captures 5xx responses automatically. No-op without a DSN.
  initSentry();

  const app = Fastify({
    logger: options.logger === false ? false : requestLogger(options.logStream),
    // `request.ip` feeds every rate-limit key. Without trustProxy a proxied
    // deployment sees only the edge address (one shared bucket for everyone);
    // with a blind `true` a direct client can spoof X-Forwarded-For.
    trustProxy: config.trustProxy,
    bodyLimit: config.bodyLimitBytes,
  });
  // Fastify's default 404 message logs the full URL, bypassing req serialization.
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));

  await app.register(securityHeaders);

  const corsOrigin = options.corsOrigin ?? config.corsOrigin;
  const allowedOrigins = corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  await app.register(cors, {
    // An explicit list is an exact-match allowlist: a foreign Origin receives
    // no Access-Control-Allow-Origin, so the browser blocks the response.
    origin: corsOrigin === '*' ? true : allowedOrigins,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Sentry tracing may add these to cross-origin API requests; missing
    // entries would make the browser preflight fail.
    allowedHeaders: [
      'Accept',
      'Authorization',
      'Content-Type',
      'X-Requested-With',
      'sentry-trace',
      'baggage',
    ],
    maxAge: 600,
  });
  await app.register(authPlugin);

  // Liveness is process-only; readiness proves the database answers, because an
  // API that cannot reach Postgres is broken even if the event loop is alive.
  // Uptime monitors use /health; orchestrators use /health/ready.
  app.get('/health/live', async () => ({ ok: true, service: 'attndio-api' }));

  // The API host shares the attnd.io domain property. Keep crawlers out of its
  // JSON endpoints; OAuth start redirects were discovered as pages.
  app.get('/robots.txt', async (_request, reply) =>
    reply.type('text/plain').send('User-agent: *\nDisallow: /\n'),
  );

  const readiness = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await sql`select 1`;
      return { ok: true, service: 'attndio-api', uptimeSeconds: Math.round(process.uptime()) };
    } catch (error) {
      request.log.error({ err: error }, 'health check failed');
      return reply.code(503).send({ ok: false, service: 'attndio-api' });
    }
  };
  app.get('/health', readiness);
  app.get('/health/ready', readiness);

  await app.register(paymentRoutes);
  await app.register(ticketRoutes);
  await app.register(orgRoutes);
  await app.register(queueRoutes);
  await app.register(queueLaunchRoutes);
  await app.register(queueDeviceSessionRoutes);
  await app.register(accountRoutes);
  await app.register(operatorRoutes);
  await app.register(monitorRoutes);
  await app.register(analyticsRoutes);
  await app.register(authRoutes);
  await app.register(oauthRoutes);
  await app.register(scheduleRoutes);
  await app.register(freedSlotRoutes);
  await app.register(deviceRoutes);
  await app.register(clientRoutes);
  await app.register(geoRoutes);
  await app.register(seoRoutes);
  await app.register(translationRoutes);
  await app.register(translateRoutes);
  await app.register(translateTextRoutes);
  await app.register(localeRoutes);
  await app.register(aiJobRoutes);
  await app.register(attendanceRoutes);
  await app.register(webhookRoutes);
  await app.register(attendancePageRoutes);
  await app.register(attendanceAnnouncementRoutes);
  await app.register(placeRoutes);
  await app.register(operationsRoutes);
  await app.register(adminRoutes);
  await app.register(adminAiRoutes);
  await app.register(pricingAdminRoutes);
  await app.register(supportBotRoutes);
  await app.register(crispBotRoutes);
  await app.register(discoverabilityRoutes);
  await app.register(editorialRoutes);
  await app.register(realtime);

  return app;
}
