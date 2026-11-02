import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { hasFeature } from '../lib/entitlements';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  queueWebhookTest,
  rotateWebhookSecret,
  updateWebhookEndpoint,
  WEBHOOK_EVENT_TYPES,
} from '../lib/webhooks';

type EndpointBody = {
  url?: string;
  description?: string | null;
  events?: unknown;
  status?: string;
};

function errorStatus(code: string): number {
  if (code === 'not_found') return 404;
  if (code === 'limit') return 409;
  return 400;
}

async function isQueueOwner(userId: string): Promise<boolean> {
  const [profile] = await sql<{ is_queue_owner: boolean }[]>`
    select is_queue_owner from profiles where id = ${userId}`;
  return profile?.is_queue_owner === true;
}

function webhookPlanError() {
  return { error: 'Webhooks are a Premium feature.', code: 'premium_required' };
}

export async function webhookRoutes(app: FastifyInstance) {
  app.get('/api/webhooks', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await isQueueOwner(request.userId))) {
      return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
    }
    if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
      return reply.code(403).send(webhookPlanError());
    }
    return {
      events: WEBHOOK_EVENT_TYPES,
      endpoints: await listWebhookEndpoints(request.userId),
    };
  });

  app.post<{ Body: EndpointBody }>(
    '/api/webhooks',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const limit = consumeRateLimit(`webhooks:create:${request.userId}`, 20, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const result = await createWebhookEndpoint(request.userId, {
        url: String(request.body?.url ?? ''),
        description: request.body?.description ?? null,
        events: request.body?.events,
      });
      if (!result.ok) {
        return reply.code(errorStatus(result.code)).send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.patch<{ Params: { id: string }; Body: EndpointBody }>(
    '/api/webhooks/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const result = await updateWebhookEndpoint(request.userId, request.params.id, {
        url: request.body?.url,
        description: request.body?.description,
        events: request.body?.events,
        status: request.body?.status,
      });
      if (!result.ok) {
        return reply.code(errorStatus(result.code)).send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/webhooks/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const result = await deleteWebhookEndpoint(request.userId, request.params.id);
      if (!result.ok) return reply.code(404).send({ error: 'Webhook endpoint not found.' });
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/webhooks/:id/rotate',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const limit = consumeRateLimit(`webhooks:rotate:${request.userId}`, 20, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const result = await rotateWebhookSecret(request.userId, request.params.id);
      if (!result.ok) {
        return reply.code(errorStatus(result.code)).send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/webhooks/:id/test',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const limit = consumeRateLimit(`webhooks:test:${request.userId}`, 30, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const result = await queueWebhookTest(request.userId, request.params.id);
      if (!result.ok) {
        return reply.code(errorStatus(result.code)).send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/api/webhooks/:id/deliveries',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isQueueOwner(request.userId))) {
        return reply.code(403).send({ error: 'Only queue owners can manage webhooks.' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'webhooks'))) {
        return reply.code(403).send(webhookPlanError());
      }
      const parsed = request.query.limit ? Number(request.query.limit) : 20;
      const deliveries = await listWebhookDeliveries(
        request.userId,
        request.params.id,
        Number.isFinite(parsed) ? parsed : 20,
      );
      if (!deliveries) return reply.code(404).send({ error: 'Webhook endpoint not found.' });
      return { deliveries };
    },
  );
}
