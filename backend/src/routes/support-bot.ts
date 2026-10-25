import type { FastifyInstance } from 'fastify';
import { isAdmin } from '../lib/orgs';
import { supportBotInfo, supportBotReply } from '../lib/support-bot';
import type { SupportBotRequest } from '../shared/support-bot';

/** Admin-only preview. No Crisp sends, account reads, or domain writes. */
export async function supportBotRoutes(app: FastifyInstance) {
  const requests = new Map<string, { count: number; until: number }>();
  const active = new Set<string>();
  app.get('/api/admin/support-bot', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
    return supportBotInfo();
  });
  app.post<{ Body: SupportBotRequest }>(
    '/api/admin/support-bot/reply',
    {
      preHandler: app.requireAuth,
      bodyLimit: 8192,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['message', 'context'],
          properties: {
            message: { type: 'string', minLength: 1, maxLength: 2000, pattern: '\\S' },
            guideId: { type: 'string', maxLength: 100 },
            previousGuideId: { type: 'string', maxLength: 100 },
            previousSourceIds: {
              type: 'array',
              maxItems: 3,
              items: { type: 'string', maxLength: 100 },
            },
            context: {
              type: 'object',
              additionalProperties: false,
              required: ['locale'],
              properties: {
                locale: {
                  type: 'string',
                  maxLength: 30,
                  pattern: '^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$',
                },
                role: { type: 'string', enum: ['user', 'owner', 'operator', 'admin'] },
                mode: { type: 'string', enum: ['booking', 'attendance', 'queue'] },
                platform: { type: 'string', enum: ['web', 'ios', 'android'] },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      const now = Date.now();
      for (const [id, value] of requests) if (value.until <= now) requests.delete(id);
      const quota = requests.get(request.userId) ?? { count: 0, until: now + 60_000 };
      if (active.has(request.userId) || quota.count >= 20)
        return reply.code(429).send({ error: 'support_bot_busy' });
      requests.set(request.userId, { ...quota, count: quota.count + 1 });
      active.add(request.userId);
      try {
        const result = await supportBotReply(request.body);
        request.log.info(
          {
            decision: result.kind,
            guideId: result.guide?.id,
            engine: result.engine,
            ms: Date.now() - now,
          },
          'support preview decision',
        );
        return result;
      } finally {
        active.delete(request.userId);
      }
    },
  );
}
