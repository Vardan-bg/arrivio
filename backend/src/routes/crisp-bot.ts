import type { FastifyInstance } from 'fastify';
import { config } from '../config';
import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import { crispBot, crispBotReady, parseCrispEvent, validWebhookKey } from '../lib/crisp-bot';
import { getCrispBotControl, setCrispBotsEnabled } from '../lib/crisp-bot-settings';
import { normalizeSupportLocale, supportLanguageContext } from '../lib/support-language';
import { supportChatIdentity } from '../lib/support-chat-identity';
import {
  readSupportAccountContext,
  signSupportAccountContext,
} from '../lib/support-account-context';

export async function crispBotRoutes(app: FastifyInstance) {
  const adminSettings = async () => ({
    enabled: (await getCrispBotControl(config.crispBot.websiteId)).enabled,
    configured: crispBotReady(config.crispBot),
  });
  app.get(
    '/api/admin/support-bot/settings',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      reply.header('Cache-Control', 'no-store');
      return adminSettings();
    },
  );
  app.patch<{ Body: { enabled: boolean } }>(
    '/api/admin/support-bot/settings',
    {
      preHandler: app.requireAuth,
      bodyLimit: 128,
      schema: {
        body: {
          type: 'object',
          required: ['enabled'],
          additionalProperties: false,
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      reply.header('Cache-Control', 'no-store');
      const control = await setCrispBotsEnabled(config.crispBot.websiteId, request.body.enabled);
      return { enabled: control.enabled, configured: crispBotReady(config.crispBot) };
    },
  );
  const contextRequests = new Map<string, { count: number; until: number }>();
  app.post(
    '/api/support/crisp/identity',
    { preHandler: app.requireAuth, bodyLimit: 128 },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!config.crispBot.websiteId) return reply.code(503).send({ error: 'support_unavailable' });
      const quotaKey = 'identity:' + request.userId;
      const now = Date.now();
      for (const [key, value] of contextRequests)
        if (value.until <= now) contextRequests.delete(key);
      const quota = contextRequests.get(quotaKey) ?? { count: 0, until: now + 60_000 };
      if (quota.count >= 30) return reply.code(429).send({ error: 'support_context_busy' });
      contextRequests.set(quotaKey, { ...quota, count: quota.count + 1 });
      // Only the verified app identity selects a token; ignore client-supplied IDs.
      return supportChatIdentity(request.userId, config.crispBot.websiteId);
    },
  );
  app.post<{ Body: { visitor: string; locale: string } }>(
    '/api/support/crisp/language',
    {
      bodyLimit: 512,
      preHandler: async (request, reply) => {
        if (request.headers.authorization) await app.requireAuth(request, reply);
      },
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['visitor', 'locale'],
          properties: {
            visitor: { type: 'string', pattern: '^[A-Za-z0-9_-]{20,80}$' },
            locale: { type: 'string', maxLength: 35 },
          },
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!crispBotReady(config.crispBot))
        return reply.code(503).send({ error: 'support_unavailable' });
      const locale = normalizeSupportLocale(request.body.locale);
      if (!locale) return reply.code(400).send({ error: 'invalid_support_language' });
      const quotaKey = 'language:' + (request.userId || request.ip),
        now = Date.now();
      for (const [key, value] of contextRequests)
        if (value.until <= now) contextRequests.delete(key);
      const quota = contextRequests.get(quotaKey) ?? { count: 0, until: now + 60_000 };
      if (quota.count >= 30) return reply.code(429).send({ error: 'support_context_busy' });
      contextRequests.set(quotaKey, { ...quota, count: quota.count + 1 });
      return supportLanguageContext(request.userId || null, request.body.visitor, locale);
    },
  );
  app.post<{ Body: { session: string } }>(
    '/api/support/crisp/context',
    {
      preHandler: app.requireAuth,
      bodyLimit: 512,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['session'],
          properties: { session: { type: 'string', pattern: '^session_[a-zA-Z0-9-]{1,100}$' } },
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!crispBotReady(config.crispBot))
        return reply.code(503).send({ error: 'support_unavailable' });
      const now = Date.now();
      for (const [id, value] of contextRequests) if (value.until <= now) contextRequests.delete(id);
      const quota = contextRequests.get(request.userId) ?? { count: 0, until: now + 60_000 };
      if (quota.count >= 20) return reply.code(429).send({ error: 'support_context_busy' });
      contextRequests.set(request.userId, { ...quota, count: quota.count + 1 });
      const context = await readSupportAccountContext(request.userId);
      if (!context) return reply.code(404).send({ error: 'profile_not_found' });
      return {
        token: signSupportAccountContext(
          context,
          config.crispBot.websiteId,
          request.body.session,
          config.crispBot.encryptionKey,
        ),
      };
    },
  );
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
  let lastMaintainAt = 0;
  const tick = () => {
    if (stopped || running) return;
    // New events are claimed every 2s; the recovery/cleanup sweep is
    // intentionally rare — it touches every old event row.
    const maintain = Date.now() - lastMaintainAt >= 60_000;
    if (maintain) lastMaintainAt = Date.now();
    running = (async () => {
      try {
        if (maintain) await crispBot.maintain();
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
