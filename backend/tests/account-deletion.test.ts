import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';
import { sql } from '../src/db';
import { enqueueDueReminders } from '../src/lib/reminders';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('account deletion keeps financial history (I11)', () => {
  let ownerToken = '';
  let queueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-i11-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    const orgId = await createOrg(ownerToken, `org-i11-${Date.now()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'i11' });
    queueId = queue.id;
    ids.queueIds.push(queueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('keeps paid tickets and payment intents with a null user', async () => {
    const app = await getApp();
    const customer = await createUser(`customer-i11-${Date.now()}@attndio.test`);
    ids.userIds.push(customer.id);
    const token = fixtureToken(customer.email);

    const book = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId },
      headers: auth(token),
    });
    expect(book.statusCode).toBe(200);
    const ticketId = (book.json() as { ticket: { id: string } }).ticket.id;

    // What the (frozen) paid checkout writes on a ticket + an intent row.
    await sql`update tickets set payment_status = 'paid', amount_paid = 25, platform_fee = 0.8,
                org_payout = 24.2, currency = 'USD' where id = ${ticketId}`;
    const intents = await sql<{ id: string }[]>`
      insert into payment_intents (user_id, queue_id, amount, currency, order_id, status)
      values (${customer.id}, ${queueId}, 25, 'USD', nextval('ameria_order_id_seq')::bigint, 'completed')
      returning id`;

    // Account deletion goes through auth.users (ops/admin) and cascades the profile.
    await sql`delete from auth.users where id = ${customer.id}`;

    const [ticket] = await sql<{ user_id: string | null; amount_paid: string | null }[]>`
      select user_id, amount_paid from tickets where id = ${ticketId}`;
    expect(ticket.user_id).toBeNull();
    expect(Number(ticket.amount_paid)).toBe(25);

    const [intent] = await sql<{ user_id: string | null; amount: string }[]>`
      select user_id, amount from payment_intents where id = ${intents[0].id}`;
    expect(intent.user_id).toBeNull();
    expect(Number(intent.amount)).toBe(25);
  });

  it('skips reminders for a ticket whose account was deleted', async () => {
    const customer = await createUser(`reminder-i11-${Date.now()}@attndio.test`);
    ids.userIds.push(customer.id);
    // Eligible for reminders before deletion, so the assertion below proves the
    // deleted account is skipped (not merely the free-plan gate).
    await sql`insert into account_subscriptions (owner_id, kind, plan_id, started_at, expires_at)
      values (${customer.id}, 'consumer', 'consumer_premium', now(), now() + interval '30 days')
      on conflict (owner_id, kind) do update set plan_id = 'consumer_premium',
        started_at = now(), expires_at = now() + interval '30 days'`;

    const slot = new Date(Date.now() + 30 * 60_000);
    const inserted = await sql<{ id: string }[]>`
      insert into tickets (queue_id, user_id, status, booking_time, slot_start, slot_end)
      values (${queueId}, ${customer.id}, 'waiting', now(), ${slot.toISOString()},
              ${new Date(slot.getTime() + 30 * 60_000).toISOString()})
      returning id`;
    const ticketId = inserted[0].id;

    await sql`delete from auth.users where id = ${customer.id}`;

    // A notification row needs a non-null recipient; a deleted account can no
    // longer be reminded, so the candidate query must skip the ticket.
    await enqueueDueReminders(new Date());
    const rows = await sql`select 1 from notifications where ticket_id = ${ticketId}`;
    expect(rows.length).toBe(0);
  });
});
