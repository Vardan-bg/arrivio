import type { FastifyInstance, FastifyReply } from 'fastify';

import { sql } from '../db';
import { hasFeature } from '../lib/entitlements';

type ClientRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

type ClientTicketRow = {
  id: string;
  ticket_number: string | null;
  queue_id: string;
  queue_name: string | null;
  slot_start: string | null;
  status: string;
  client_paid: boolean | null;
};

/** CSV cell: neutralise formula injection, then quote when needed. */
function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  // A leading = + - @ (or tab/CR) makes spreadsheet apps treat the cell as a
  // formula; prefix with a single quote so a hostile client name cannot run.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * J4 — the Pro workspace. A consumer "Pro" subscriber keeps a private client
 * address book and books slots on their behalf. Everything is backend-only
 * (the `clients` table has no RLS policies), so the paid-plan gate below is the
 * single choke point.
 */
export async function clientRoutes(app: FastifyInstance) {
  /** 403 `upgrade_required` when the account has not unlocked the Pro feature. */
  async function gate(
    userId: string,
    feature: 'clients' | 'client_export',
    reply: FastifyReply,
  ): Promise<boolean> {
    if (await hasFeature(userId, 'consumer', feature)) return true;
    reply.code(403).send({ error: 'upgrade_required' });
    return false;
  }

  app.get('/api/clients', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await gate(request.userId, 'clients', reply))) return;
    const clients = await sql<ClientRow[]>`
      select id, name, phone, email, note, created_at, updated_at
      from clients where owner_id = ${request.userId} order by name asc`;
    return { clients };
  });

  app.post<{
    Body: { name?: string; phone?: string; email?: string; note?: string };
  }>('/api/clients', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await gate(request.userId, 'clients', reply))) return;
    const { name, phone, email, note } = request.body ?? {};
    if (!name?.trim()) return reply.code(400).send({ error: 'name_required' });
    const created = await sql<ClientRow[]>`
      insert into clients (owner_id, name, phone, email, note)
      values (${request.userId}, ${name.trim()}, ${phone?.trim() || null},
              ${email?.trim() || null}, ${note?.trim() || null})
      returning id, name, phone, email, note, created_at, updated_at`;
    return reply.code(201).send({ client: created[0] });
  });

  app.patch<{
    Params: { id: string };
    Body: { name?: string; phone?: string; email?: string; note?: string };
  }>('/api/clients/:id', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await gate(request.userId, 'clients', reply))) return;
    const { name, phone, email, note } = request.body ?? {};
    if (name !== undefined && !name.trim()) {
      return reply.code(400).send({ error: 'name_required' });
    }
    const updated = await sql<ClientRow[]>`
      update clients set
        name = coalesce(${name?.trim() ?? null}, name),
        phone = ${phone === undefined ? sql`phone` : phone?.trim() || null},
        email = ${email === undefined ? sql`email` : email?.trim() || null},
        note = ${note === undefined ? sql`note` : note?.trim() || null},
        updated_at = now()
      where id = ${request.params.id} and owner_id = ${request.userId}
      returning id, name, phone, email, note, created_at, updated_at`;
    if (!updated[0]) return reply.code(404).send({ error: 'not_found' });
    return { client: updated[0] };
  });

  app.delete<{ Params: { id: string } }>(
    '/api/clients/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await gate(request.userId, 'clients', reply))) return;
      const deleted = await sql`
        delete from clients where id = ${request.params.id} and owner_id = ${request.userId}
        returning id`;
      if (!deleted[0]) return reply.code(404).send({ error: 'not_found' });
      return { success: true };
    },
  );

  /** A client with the bookings the pro made for them (detail screen). */
  app.get<{ Params: { id: string } }>(
    '/api/clients/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await gate(request.userId, 'clients', reply))) return;
      const clients = await sql<ClientRow[]>`
        select id, name, phone, email, note, created_at, updated_at
        from clients where id = ${request.params.id} and owner_id = ${request.userId}`;
      if (!clients[0]) return reply.code(404).send({ error: 'not_found' });
      const tickets = await sql<ClientTicketRow[]>`
        select t.id, t.ticket_number, t.queue_id, q.name as queue_name,
               t.slot_start, t.status::text as status, t.client_paid
        from tickets t
        left join queues_with_content q on q.id = t.queue_id
        where t.client_id = ${request.params.id} and t.user_id = ${request.userId}
        order by t.slot_start desc nulls last, t.created_at desc`;
      return { client: clients[0], tickets };
    },
  );

  /** CSV of every booking the pro made on a client's behalf. */
  app.get('/api/clients/export', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await gate(request.userId, 'client_export', reply))) return;
    const rows = await sql<
      {
        client_name: string | null;
        queue_name: string | null;
        slot_start: string | null;
        status: string;
        client_paid: boolean | null;
        ticket_number: string | null;
      }[]
    >`
      select c.name as client_name, q.name as queue_name, t.slot_start,
             t.status::text as status, t.client_paid, t.ticket_number
      from tickets t
      join clients c on c.id = t.client_id
      left join queues_with_content q on q.id = t.queue_id
      where t.user_id = ${request.userId} and t.client_id is not null
      order by t.slot_start desc nulls last, t.created_at desc`;
    const header = ['client', 'queue', 'slot_start', 'status', 'paid', 'ticket_number'];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          csvCell(r.client_name),
          csvCell(r.queue_name),
          csvCell(r.slot_start),
          csvCell(r.status),
          csvCell(r.client_paid === true ? 'paid' : r.client_paid === false ? 'unpaid' : ''),
          csvCell(r.ticket_number),
        ].join(','),
      ),
    ];
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="arrivio-bookings.csv"');
    return lines.join('\n');
  });
}
