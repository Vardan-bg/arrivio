import type { FastifyInstance } from 'fastify';

import { sql } from '../db';

/**
 * Device registration for push reminders (J1). A token is unique per install;
 * re-registering the same device (same user or after switching accounts) just
 * updates ownership. Deregistration on sign-out prevents reminders leaking to
 * the previous account's device.
 */
export async function deviceRoutes(app: FastifyInstance) {
  app.post<{ Body: { token?: string; platform?: string } }>(
    '/api/device-tokens',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { token, platform } = request.body ?? {};
      if (!token) return reply.code(400).send({ error: 'token_required' });
      const plat = platform === 'ios' || platform === 'web' ? platform : 'android';
      await sql`
        insert into device_tokens (user_id, token, platform)
        values (${request.userId}, ${token}, ${plat})
        on conflict (token) do update set
          user_id = excluded.user_id,
          platform = excluded.platform,
          updated_at = now()`;
      return { success: true };
    },
  );

  app.delete<{ Body: { token?: string } }>(
    '/api/device-tokens',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { token } = request.body ?? {};
      if (!token) return reply.code(400).send({ error: 'token_required' });
      await sql`
        delete from device_tokens where token = ${token} and user_id = ${request.userId}`;
      return { success: true };
    },
  );
}
