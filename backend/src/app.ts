import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';

import { config } from './config';
import { requestLogger } from './lib/request-logging';
import { authPlugin } from './plugins/auth';
import { paymentRoutes } from './routes/payments';
import { ticketRoutes } from './routes/tickets';
import { orgRoutes } from './routes/orgs';
import { queueRoutes } from './routes/queues';
import { accountRoutes } from './routes/account';
import { operatorRoutes } from './routes/operators';
import { monitorRoutes } from './routes/monitors';
import { analyticsRoutes } from './routes/analytics';
import { authRoutes } from './routes/auth';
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
import { attendancePageRoutes } from './routes/attendance-page';
import { attendanceAnnouncementRoutes } from './routes/attendance-announcements';
import { placeRoutes } from './routes/places';
import { operationsRoutes } from './routes/operations';
import { adminRoutes } from './routes/admin';
import { supportBotRoutes } from './routes/support-bot';
import { crispBotRoutes } from './routes/crisp-bot';
import { discoverabilityRoutes } from './routes/discoverability';
import { editorialRoutes } from './routes/editorial';

export async function buildApp(
  options: { logger?: boolean; logStream?: { write(message: string): void } } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger === false ? false : requestLogger(options.logStream),
  });
  // Fastify's default 404 message logs the full URL, bypassing req serialization.
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));

  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(authPlugin);

  app.get('/health', async () => ({ ok: true }));

  await app.register(paymentRoutes);
  await app.register(ticketRoutes);
  await app.register(orgRoutes);
  await app.register(queueRoutes);
  await app.register(accountRoutes);
  await app.register(operatorRoutes);
  await app.register(monitorRoutes);
  await app.register(analyticsRoutes);
  await app.register(authRoutes);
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
  await app.register(attendancePageRoutes);
  await app.register(attendanceAnnouncementRoutes);
  await app.register(placeRoutes);
  await app.register(operationsRoutes);
  await app.register(adminRoutes);
  await app.register(supportBotRoutes);
  await app.register(crispBotRoutes);
  await app.register(discoverabilityRoutes);
  await app.register(editorialRoutes);
  await app.register(realtime);

  return app;
}
