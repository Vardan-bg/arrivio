import type { FastifyInstance } from 'fastify';
import { config } from '../config';
import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import { crispBot, crispBotReady, parseCrispEvent, validWebhookKey } from '../lib/crisp-bot';

export async function crispBotRoutes(app: FastifyInstance) {
  app.post<{ Querystring: { key?: string } }>(
    '/api/support/crisp/hooks',
    { bodyLimit: 16384 },
    async (request, reply) => {
      if (!validWebhookKey(request.query.key, config.crispBot.webhookKey))
        return reply.code(401).send({ error: 'unauthorized' });
      if (!crispBotReady(config.crispBot)) return { accepted: false, disabled: true };
      const event = parseCrispEvent(request.body, config.crispBot.websiteId);
      if (!event) return reply.code(400).send({ error: 'invalid_event' });
      try {
        // Acknowledge only after the transaction commits. Generation/network sends happen in the worker.
        await crispBot.ingest(event);
        return { accepted: true };
      } catch {
        request.log.warn('crisp webhook persistence failed');
        return reply.code(503).send({ error: 'temporarily_unavailable' });
      }
    },
  );
  app.get(
    '/api/admin/support-bot/conversations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      const conversations = await sql`select session_id, disabled, reason, updated_at
      from crisp_bot_conversations where website_id = ${config.crispBot.websiteId} order by updated_at desc limit 100`;
      return { mode: config.crispBot.mode, conversations };
    },
  );
  app.post<{ Params: { session: string }; Body: { enabled: boolean } }>(
    '/api/admin/support-bot/conversations/:session',
    {
      preHandler: app.requireAuth,
      schema: {
        params: {
          type: 'object',
          required: ['session'],
          properties: { session: { type: 'string', pattern: '^session_[a-zA-Z0-9-]{1,100}$' } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      if (!(await crispBot.setEnabled(request.params.session, request.body.enabled)))
        return reply.code(409).send({ error: 'conversation_unavailable' });
      return { ok: true };
    },
  );
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  let stopped = false;
  const tick = () => {
    if (stopped || running) return;
    running = (async () => {
      try {
        await crispBot.maintain();
        await crispBot.processNext();
      } catch {
        app.log.warn('crisp bot worker failed');
      }
    })().finally(() => {
      running = undefined;
    });
  };
  app.addHook('onReady', async () => {
    // Test apps must not claim real visitors' jobs when the developer env enables live replies.
    if (process.env.NODE_ENV === 'test' || !crispBotReady(config.crispBot)) return;
    timer = setInterval(tick, 2000);
    timer.unref();
  });
  app.addHook('onClose', async () => {
    stopped = true;
    if (timer) clearInterval(timer);
    await running;
  });
}
