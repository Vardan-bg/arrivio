import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from '../db';
import { tokenHash } from '../lib/auth-session';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';
import { attendanceCheckInWebhookData } from '../lib/attendance-webhook-data';
import { checkIn } from '../lib/attendance';
import { verifyTicket, registerWalkin } from '../lib/tickets';
import { emitOccurrenceWebhook } from '../lib/webhooks';

type Scope = 'terminal' | 'display';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scopeValid = (value: unknown): value is Scope => value === 'terminal' || value === 'display';
function limited(request: FastifyRequest, reply: FastifyReply, action: string, count: number) {
  const limit = consumeRateLimit(`queue-device:${action}:${request.ip}`, count, 60_000);
  if (!limit.ok) {
    sendRateLimited(reply, limit.retryAfter);
    return true;
  }
  return false;
}

// Every request checks live revocation, expiry, owner identity and token version.
// No account JWT is minted or forwarded to a client or PostgREST.
async function device(request: FastifyRequest, reply: FastifyReply, write = false) {
  const token = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
  if (!/^[a-f0-9]{64}$/.test(token)) {
    reply.code(401).send({ error: 'device_expired' });
    return null;
  }
  const [session] = await sql`select d.id, d.queue_id, d.scope, d.approved_by, q.mode, q.status,
      q.name as queue_name, q.monitor_auto_print, q.monitor_qr_scanner, q.timezone, q.monitor_theme, q.monitor_sound
    from queue_device_sessions d join queues_with_content q on q.id=d.queue_id
    join profiles p on p.id=d.approved_by
    where d.secret_hash=${tokenHash(token)} and d.revoked_at is null and (d.expires_at is null or d.expires_at > now())
      and q.owner_id=d.approved_by and p.token_version=d.token_version`;
  if (!session) {
    reply.code(401).send({ error: 'device_expired' });
    return null;
  }
  if (write && session.scope !== 'terminal') {
    reply.code(403).send({ error: 'display_read_only' });
    return null;
  }
  if (write && session.status !== 'active') {
    reply.code(409).send({ error: 'queue_inactive' });
    return null;
  }
  const limit = consumeRateLimit(
    `device-session:${write ? 'write' : 'read'}:${session.id}`,
    write ? 30 : 120,
    60_000,
  );
  if (!limit.ok) {
    sendRateLimited(reply, limit.retryAfter);
    return null;
  }
  await sql`update queue_device_sessions set last_seen_at=now() where id=${session.id}`;
  reply.header('Cache-Control', 'no-store');
  return session;
}

export async function queueDeviceSessionRoutes(app: FastifyInstance) {
  app.post<{ Body: { scope?: unknown } }>('/api/device-pairings', async (request, reply) => {
    if (limited(request, reply, 'start', 10)) return;
    if (!scopeValid(request.body?.scope)) return reply.code(400).send({ error: 'invalid_scope' });
    await sql`delete from queue_device_pairings where expires_at < now()`;
    const code = randomBytes(5).toString('hex').toUpperCase();
    const pairingToken = randomBytes(32).toString('hex');
    const [row] = await sql`insert into queue_device_pairings(code_hash,secret_hash,scope)
      values (${tokenHash(code)},${tokenHash(pairingToken)},${request.body.scope}) returning expires_at`;
    reply.header('Cache-Control', 'no-store');
    return { code, pairingToken, expiresAt: row.expires_at };
  });
  app.post<{ Params: { id: string }; Body: { code?: string; name?: string; scope?: unknown } }>(
    '/api/queues/:id/device-pairings',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (limited(request, reply, `approve:${request.userId}`, 10)) return;
      const code =
        typeof request.body?.code === 'string'
          ? request.body.code.replace(/[\s-]/g, '').toUpperCase()
          : '';
      const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
      const scope = request.body?.scope;
      if (
        !uuid.test(request.params.id) ||
        !/^[A-F0-9]{10}$/.test(code) ||
        !name ||
        name.length > 80 ||
        !scopeValid(scope)
      )
        return reply.code(400).send({ error: 'invalid_pairing' });
      const [queue] =
        await sql`select q.id, q.mode, p.token_version from queues q join profiles p on p.id=q.owner_id where q.id=${request.params.id} and q.owner_id=${request.userId}`;
      if (!queue) return reply.code(403).send({ error: 'forbidden' });
      if (scope === 'display' && queue.mode === 'attendance')
        return reply.code(400).send({ error: 'wrong_mode' });
      const rows =
        await sql`update queue_device_pairings set queue_id=${queue.id}, approved_by=${request.userId}, approved_token_version=${queue.token_version}, name=${name}
        where code_hash=${tokenHash(code)} and scope=${scope} and queue_id is null and expires_at>now() returning id`;
      if (!rows[0]) return reply.code(400).send({ error: 'pairing_unavailable' });
      return { approved: true };
    },
  );
  app.post<{ Body: { pairingToken?: string } }>(
    '/api/device-pairings/exchange',
    async (request, reply) => {
      if (limited(request, reply, 'exchange', 120)) return;
      const token = request.body?.pairingToken;
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
        return reply.code(400).send({ error: 'invalid_pairing' });
      const result = await sql.begin(async (tx) => {
        const [pair] =
          await tx`select * from queue_device_pairings where secret_hash=${tokenHash(token)} and expires_at>now() for update`;
        if (!pair) return null;
        if (!pair.queue_id) return { pending: true };
        const [owner] =
          await tx`select p.token_version from profiles p join queues q on q.owner_id=p.id where q.id=${pair.queue_id} and p.id=${pair.approved_by}`;
        if (!owner || owner.token_version !== pair.approved_token_version) return null;
        const sessionToken = randomBytes(32).toString('hex');
        const [session] =
          await tx`insert into queue_device_sessions(queue_id, approved_by, token_version, secret_hash, scope, name)
        values (${pair.queue_id},${pair.approved_by},${owner.token_version},${tokenHash(sessionToken)},${pair.scope},${pair.name}) returning expires_at`;
        await tx`delete from queue_device_pairings where id=${pair.id}`;
        return {
          sessionToken,
          expiresAt: session.expires_at,
          scope: pair.scope,
          queueId: pair.queue_id,
        };
      });
      reply.header('Cache-Control', 'no-store');
      if (!result) return reply.code(410).send({ error: 'pairing_expired' });
      return result;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/queues/:id/device-sessions',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const [owner] =
        await sql`select id from queues where id=${request.params.id} and owner_id=${request.userId}`;
      if (!owner) return reply.code(403).send({ error: 'forbidden' });
      const sessions =
        await sql`select id, name, scope, created_at, expires_at, last_seen_at, revoked_at
      from queue_device_sessions where queue_id=${owner.id} order by created_at desc limit 100`;
      return { sessions };
    },
  );
  app.patch<{Params:{id:string;sessionId:string};Body:{duration?:string}}>(
    '/api/queues/:id/device-sessions/:sessionId', {preHandler:app.requireAuth}, async(request,reply)=>{
      if (![request.params.id,request.params.sessionId].every(id=>uuid.test(id))) return reply.code(404).send({error:'not_found'});
      const duration=request.body?.duration;
      if (!duration || !['7','30','never'].includes(duration)) return reply.code(400).send({error:'invalid_duration'});
      const [session]=await sql`update queue_device_sessions d set expires_at=case when ${duration}='never' then null else greatest(now(),coalesce(d.expires_at,now())) + (${duration==='30'?30:7} * interval '1 day') end
        from queues q, profiles p where d.id=${request.params.sessionId} and d.queue_id=${request.params.id}
        and q.id=d.queue_id and q.owner_id=${request.userId} and d.approved_by=q.owner_id
        and p.id=q.owner_id and p.token_version=d.token_version
        and d.revoked_at is null and (d.expires_at is null or d.expires_at>now()) returning d.id,d.expires_at`;
      if (!session) return reply.code(403).send({error:'device_unavailable'});
      return {session};
    });
  app.delete<{ Params: { id: string; sessionId: string } }>(
    '/api/queues/:id/device-sessions/:sessionId',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (![request.params.id, request.params.sessionId].every((id) => uuid.test(id)))
        return reply.code(404).send({ error: 'not_found' });
      const rows =
        await sql`update queue_device_sessions d set revoked_at=coalesce(revoked_at,now()) from queues q
      where d.id=${request.params.sessionId} and d.queue_id=${request.params.id} and q.id=d.queue_id and q.owner_id=${request.userId} returning d.id`;
      if (!rows[0]) return reply.code(403).send({ error: 'forbidden' });
      return { revoked: true };
    },
  );
  app.get('/api/device-session', async (request, reply) => {
    const session = await device(request, reply);
    if (!session) return;
    // Display contains numbers/status only: no roster, names or credentials.
    if (session.scope === 'display') {
      const tickets =
        session.status === 'active'
          ? await sql`select id, ticket_number, status, updated_at, position from tickets
        where queue_id=${session.queue_id} and status in ('waiting','called','in_progress','completed')
          and (coalesce(slot_start,created_at) at time zone ${session.timezone ?? 'UTC'})::date=(now() at time zone ${session.timezone ?? 'UTC'})::date
        order by case status when 'called' then 0 when 'in_progress' then 1 else 2 end, position nulls last, created_at limit 100`
          : [];
      return {
        scope: session.scope,
        queueId: session.queue_id,
        queueName: session.queue_name,
        mode: session.mode,
        status: session.status,
        tickets,
        monitorTheme: session.monitor_theme,
        monitorSound: session.monitor_sound,
      };
    }
    const occurrences =
      await sql`select id, starts_at, ends_at from attendance_occurrences where queue_id=${session.queue_id}
      and status='active' and ends_at>now() - interval '1 day' order by starts_at limit 50`;
    const services =
      await sql`select id, name, parent_id, sort_order from queue_assignments where (queue_id=${session.queue_id} or (scope='org' and organization_id=(select organization_id from queues where id=${session.queue_id}))) order by sort_order`;
    const [waiting] =
      await sql`select count(*)::int as count from tickets where queue_id=${session.queue_id} and status='waiting'
      and (coalesce(slot_start,created_at) at time zone ${session.timezone ?? 'UTC'})::date=(now() at time zone ${session.timezone ?? 'UTC'})::date`;
    return {
      scope: session.scope,
      queueId: session.queue_id,
      queueName: session.queue_name,
      mode: session.mode,
      status: session.status,
      waitingCount: waiting?.count ?? 0,
      autoPrint: session.monitor_auto_print,
      scannerEnabled: session.monitor_qr_scanner,
      occurrences,
      services,
    };
  });
  app.post<{
    Body: { code?: string; occurrenceId?: string; qrSecret?: string; operationId?: string };
  }>('/api/device-session/check-in', async (request, reply) => {
    const session = await device(request, reply, true);
    if (!session) return;
    const input = request.body ?? {};
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    if (
      (input.operationId !== undefined &&
        (typeof input.operationId !== 'string' || input.operationId.length > 128)) ||
      code.length > 128 ||
      (input.qrSecret && (typeof input.qrSecret !== 'string' || input.qrSecret.length > 256))
    )
      return reply.code(400).send({ error: 'invalid' });
    request.log.info({ deviceSessionId: session.id, action: 'check-in' }, 'Device admission');
    if (session.mode === 'attendance') {
      if (!input.occurrenceId || !uuid.test(input.occurrenceId))
        return reply.code(400).send({ error: 'invalid' });
      const [occurrence] =
        await sql`select id from attendance_occurrences where id=${input.occurrenceId} and queue_id=${session.queue_id}`;
      if (!occurrence) return reply.code(403).send({ error: 'forbidden' });
      const result = await checkIn(occurrence.id, session.approved_by, {
        recoveryCode: code || undefined,
        qrSecret: input.qrSecret,
        operationId: input.operationId,
      });
      if (!result.ok) return reply.code(400).send({ error: result.code });
      if (!result.duplicate)
        await emitOccurrenceWebhook(
          occurrence.id,
          'attendance.checked_in',
          attendanceCheckInWebhookData(result, input.qrSecret ? 'qr' : 'recovery_code'),
        ).catch((error) => request.log.error({ err: error }, 'device webhook enqueue failed'));
      return {
        admitted: true,
        duplicate: result.duplicate,
        attendeeName: result.attendeeName ?? '',
        number: result.registration.id.slice(0, 8),
      };
    }
    if (!code) return reply.code(400).send({ error: 'invalid' });
    const result = await verifyTicket(session.queue_id, code, session.approved_by);
    if (!result.ok) return reply.code(400).send({ error: result.code });
    return {
      admitted: true,
      number: result.ticket.ticket_number,
      ticket: terminalTicket(result.ticket),
    };
  });
  app.post<{ Body: { serviceId?: string; operationKey?: string } }>(
    '/api/device-session/walk-in',
    async (request, reply) => {
      const session = await device(request, reply, true);
      if (!session) return;
      if (session.mode === 'attendance') return reply.code(400).send({ error: 'wrong_mode' });
      const operationKey = request.body?.operationKey;
      if (typeof operationKey !== 'string' || !/^[a-zA-Z0-9_-]{12,100}$/.test(operationKey))
        return reply.code(400).send({ error: 'invalid_operation' });
      const serviceId = request.body?.serviceId;
      if (serviceId && !uuid.test(serviceId)) return reply.code(400).send({ error: 'invalid' });
      const [service] =
        await sql`select qa.id from queue_assignments qa join queues q on q.id=${session.queue_id}
      where qa.id=${serviceId ?? null} and (qa.queue_id=q.id or (qa.scope='org' and qa.organization_id=q.organization_id))`;
      if (serviceId && !service) return reply.code(403).send({ error: 'forbidden' });
      if (!serviceId) {
        const [assignment] =
          await sql`select id from queue_assignments where queue_id=${session.queue_id} or (scope='org' and organization_id=(select organization_id from queues where id=${session.queue_id})) limit 1`;
        if (assignment) return reply.code(400).send({ error: 'service_required' });
      }
      const result = await registerWalkin(
        session.queue_id,
        null,
        serviceId ?? null,
        session.approved_by,
        {
          sessionId: session.id,
          key: operationKey,
        },
      );
      if (!result.ok) return reply.code(400).send({ error: result.code });
      request.log.info({ deviceSessionId: session.id, action: 'walk-in' }, 'Device admission');
      return {
        admitted: true,
        number: result.ticket.ticket_number,
        duplicate: result.duplicate ?? false,
        ticket: terminalTicket(result.ticket),
      };
    },
  );
}

// Only receipt fields cross the device boundary; never return ticket credentials or customer ids.
function terminalTicket(ticket: {
  id: string;
  ticket_number: string | null;
  position: number | null;
  assignment_id: string | null;
  created_at: string | null;
}) {
  const { id, ticket_number, position, assignment_id, created_at } = ticket;
  return { id, ticket_number, position, assignment_id, created_at };
}
