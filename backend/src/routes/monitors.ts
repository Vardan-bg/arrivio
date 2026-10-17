import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { emailConfigured, monitorCredentialsEmail, sendMail } from '../lib/email';
import { webUrl } from '../lib/urls';
import { getStaffRole } from '../lib/tickets';
import { gotrueCreateUser, gotrueDeleteUser, gotrueUpdateUserPassword } from '../lib/gotrue';

const MONITOR_DOMAIN = '@arrivio.app';

function monitorEmail(queueId: string): string {
  return `qm-${queueId.slice(0, 8)}${MONITOR_DOMAIN}`;
}

/**
 * Send the (one-time visible) console credentials to the queue owner, who
 * hands them to the door staff. The password is never stored anywhere.
 */
async function emailCredentials(queueId: string, email: string, password: string): Promise<void> {
  if (!emailConfigured()) return;
  const [row] = await sql<
    { queue_name: string; owner_email: string | null; owner_locale: string | null; default_locale: string | null }[]
  >`
    select qw.name as queue_name, p.email as owner_email, p.locale as owner_locale, qw.default_locale
    from queues_with_content qw
    join profiles p on p.id = qw.owner_id
    where qw.id = ${queueId}`;
  if (!row?.owner_email) return;
  await sendMail(
    monitorCredentialsEmail({
      to: row.owner_email,
      locale: row.owner_locale,
      queueName: row.queue_name,
      monitorEmail: email,
      password,
      signInUrl: webUrl(row.default_locale, `/monitor/${queueId}/sign-in`),
    }),
  );
}

async function ownerOnQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) === 'owner';
}

async function staffOnQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) !== null;
}

export async function monitorRoutes(app: FastifyInstance) {
  app.get<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/monitors',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await staffOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const row = await sql<{ email: string }[]>`
        select email from queue_monitors where queue_id = ${queueId}`;
      return { monitor: row[0] ?? null };
    },
  );

  app.post<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/monitors',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await ownerOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const existing = await sql`select email from queue_monitors where queue_id = ${queueId}`;
      if (existing[0]) {
        return reply.code(409).send({ error: 'already_exists' });
      }
      const email = monitorEmail(queueId);
      const password = randomBytes(8).toString('base64url').slice(0, 12);
      const created = await gotrueCreateUser(email, password);
      try {
        await sql`insert into queue_monitors (queue_id, email) values (${queueId}, ${email})`;
      } catch (err) {
        await gotrueDeleteUser(created.id);
        throw err;
      }
      void emailCredentials(queueId, email, password).catch(() => {});
      return { email, password };
    },
  );

  app.patch<{ Params: { queueId: string }; Body: { password?: string } }>(
    '/api/queues/:queueId/monitors/password',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await ownerOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const row = await sql<{ email: string }[]>`
        select email from queue_monitors where queue_id = ${queueId}`;
      if (!row[0]) {
        return reply.code(404).send({ error: 'no_monitor' });
      }
      const password = request.body?.password;
      if (!password || password.length < 6) {
        return reply.code(400).send({ error: 'password too short' });
      }
      try {
        const updated = await gotrueUpdateUserPassword(row[0].email, password);
        if (!updated) return reply.code(404).send({ error: 'monitor_user_not_found' });
      } catch (error) {
        request.log.error({ err: error, queueId }, 'monitor password update failed');
        return reply.code(502).send({ error: 'monitor_password_update_failed' });
      }
      void emailCredentials(queueId, row[0].email, password).catch(() => {});
      return { email: row[0].email, password };
    },
  );
}