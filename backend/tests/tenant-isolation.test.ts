import { randomUUID } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
type User = Awaited<ReturnType<typeof createUser>>;

async function asUser<T>(
  userId: string | null,
  work: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    if (userId) await tx`set local role authenticated`;
    else await tx`set local role anon`;
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: userId ? 'authenticated' : 'anon' })}, true)`;
    return work(tx);
  }) as Promise<T>;
}

describe('tenant isolation: two organizations and personal resources', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let a: User;
  let b: User;
  let customer: User;
  let operator: User;
  let orgA = '';
  let orgB = '';
  let queueA = '';
  let queueB = '';
  let sibling = '';
  let personal = '';
  let serviceA = '';
  let serviceB = '';
  let globalB = '';
  let ticketA = '';
  let ticketB = '';
  let occurrence = '';
  let guest: { registration: { id: string }; manageToken: string; qrData: string };
  const guestEmail = `tenant-guest-${randomUUID()}@attndio.test`;

  beforeAll(async () => {
    // This audit mutates only disposable fixtures on the local Docker plane.
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(new URL(config.databaseUrl).hostname);
    app = await getApp();
    a = await createUser(`tenant-a-${randomUUID()}@attndio.test`, { isOwner: true });
    b = await createUser(`tenant-b-${randomUUID()}@attndio.test`, { isOwner: true });
    customer = await createUser(`tenant-customer-${randomUUID()}@attndio.test`);
    operator = await createUser(`tenant-operator-${randomUUID()}@attndio.test`, {
      isOperator: true,
    });
    ids.userIds.push(a.id, b.id, customer.id, operator.id);
    orgA = await createOrg(a.token, 'Tenant A');
    orgB = await createOrg(b.token, 'Tenant B');
    ids.orgIds.push(orgA, orgB);
    queueA = (await createQueue(orgA, a.id, { name: 'A' })).id;
    queueB = (await createQueue(orgB, b.id, { name: 'B' })).id;
    sibling = (await createQueue(orgA, a.id, { name: 'A sibling' })).id;
    personal = (await createQueue(orgB, b.id, { name: 'B personal' })).id;
    ids.queueIds.push(queueA, queueB, sibling, personal);
    await sql`update queues set organization_id=null, visibility='unlisted' where id=${personal}`;
    const [sa] =
      await sql`insert into queue_assignments(queue_id,name,scope) values(${queueA},'A service','queue') returning id`;
    const [sb] =
      await sql`insert into queue_assignments(queue_id,name,scope) values(${queueB},'B service','queue') returning id`;
    const [gb] =
      await sql`insert into queue_assignments(organization_id,name,scope) values(${orgB},'B global','org') returning id`;
    serviceA = sa.id;
    serviceB = sb.id;
    globalB = gb.id;
    await sql`insert into queue_operators(queue_id,operator_id,invited_by,status) values(${queueA},${operator.id},${a.id},'active')`;
    await sql`insert into queue_monitors(queue_id,email) values(${queueA},${b.email})`;
    const [ta] =
      await sql`insert into tickets(queue_id,user_id,status,position) values(${queueA},${customer.id},'waiting',1) returning id`;
    const [tb] =
      await sql`insert into tickets(queue_id,user_id,status,position) values(${queueB},${b.id},'waiting',1) returning id`;
    ticketA = ta.id;
    ticketB = tb.id;
    const eventQueue = (await createQueue(orgB, b.id, { name: 'B event', mode: 'attendance' })).id;
    ids.queueIds.push(eventQueue);
    const date = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${eventQueue}/occurrences`,
      headers: auth(b.token),
      payload: {
        startsAt: new Date(Date.now() + 86400000).toISOString(),
        endsAt: new Date(Date.now() + 90000000).toISOString(),
        capacity: 10,
      },
    });
    expect(date.statusCode, date.body).toBe(200);
    occurrence = date.json().occurrence.id;
    const rsvp = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/rsvp`,
      payload: { firstName: 'Guest', email: guestEmail },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);
    guest = rsvp.json();
  });

  afterAll(async () => {
    try {
      if (ids.orgIds.length)
        await sql`delete from queue_assignments where organization_id in ${sql(ids.orgIds)}`;
      await cleanupFixture(ids);
    } finally {
      await closeApp();
    }
  });

  it('actually assumes a non-bypass role and binds the JWT subject', async () => {
    const [row] = await asUser(
      a.id,
      (tx) =>
        tx`select current_user, auth.uid() as uid, rolbypassrls from pg_roles where rolname=current_user`,
    );
    expect(row).toMatchObject({ current_user: 'authenticated', uid: a.id, rolbypassrls: false });
    const [anonymous] = await asUser(null, (tx) => tx`select current_user, auth.uid() as uid`);
    expect(anonymous).toMatchObject({ current_user: 'anon', uid: null });
  });

  it('reads own profile but hides foreign profiles from signed-in and anonymous callers', async () => {
    expect(
      await asUser(a.id, (tx) => tx`select id from profiles where id in (${a.id},${b.id})`),
    ).toEqual([{ id: a.id }]);
    expect(await asUser(null, (tx) => tx`select id from profiles where id=${b.id}`)).toEqual([]);
    expect(
      await asUser(
        a.id,
        (tx) => tx`update profiles set first_name='foreign edit' where id=${b.id} returning id`,
      ),
    ).toEqual([]);
    const [own] = await asUser(
      a.id,
      (tx) => tx`update profiles set first_name='Own edit' where id=${a.id} returning first_name`,
    );
    expect(own.first_name).toBe('Own edit');
  });

  it.each(['is_admin', 'is_reviewer', 'is_operator'])(
    'rejects self-escalation through profiles.%s',
    async (field) => {
      await expect(
        asUser(
          customer.id,
          (tx) => tx`update profiles set ${tx({ [field]: true })} where id=${customer.id}`,
        ),
      ).rejects.toThrow(/role flags/i);
    },
  );

  it('prevents changing the email used to authorize monitor and invitation access', async () => {
    await expect(
      asUser(customer.id, (tx) => tx`update profiles set email=${b.email} where id=${customer.id}`),
    ).rejects.toThrow(/email|identity/i);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/queues/${queueA}/operators`,
          headers: auth(customer.token),
        })
      ).statusCode,
    ).toBe(403);
  });

  it('keeps customer ticket reads own-row, queue staff queue-scoped, and foreign writes ineffective', async () => {
    const target = [ticketA, ticketB];
    expect(
      await asUser(customer.id, (tx) => tx`select id from tickets where id in ${tx(target)}`),
    ).toEqual([{ id: ticketA }]);
    expect(
      await asUser(operator.id, (tx) => tx`select id from tickets where id in ${tx(target)}`),
    ).toEqual([{ id: ticketA }]);
    expect(await asUser(a.id, (tx) => tx`select id from tickets where id=${ticketB}`)).toEqual([]);
    expect(
      await asUser(null, (tx) => tx`select id from tickets where id in ${tx(target)}`),
    ).toEqual([]);
    expect(
      await asUser(
        customer.id,
        (tx) => tx`update tickets set status='completed' where id=${ticketA} returning id`,
      ),
    ).toEqual([]);
    expect(
      await asUser(a.id, (tx) => tx`delete from tickets where id=${ticketB} returning id`),
    ).toEqual([]);
    const [unchanged] = await sql`select status from tickets where id=${ticketB}`;
    expect(unchanged.status).toBe('waiting');
  });

  it('does not let an owner attach a queue to another organization', async () => {
    await expect(
      asUser(a.id, (tx) => tx`update queues set organization_id=${orgB} where id=${queueA}`),
    ).rejects.toThrow(/row-level security/i);
    const response = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(a.token),
      payload: { name: 'Foreign', mode: 'attendance', organization_id: orgB },
    });
    expect(response.statusCode).toBe(403);
  });

  it('prevents an organization owner from approving their own review directly', async () => {
    await expect(
      asUser(
        a.id,
        (tx) =>
          tx`update organizations set status='confirmed', reviewed_at=now(), review_note='self approved' where id=${orgA}`,
      ),
    ).rejects.toThrow(/review|moderation/i);
  });

  it('keeps internal organization fields out of public rows, views and accessor RPCs', async () => {
    await sql`update organizations set review_note='B private moderation', registration_id='B private registration' where id=${orgB}`;
    for (const userId of [null, a.id]) {
      await expect(
        asUser(userId, (tx) => tx`select review_note from organizations where id=${orgB}`),
      ).rejects.toThrow(/permission denied/i);
      const [view] = await asUser(
        userId,
        (tx) =>
          tx`select review_note,registration_id,commission_rate from organizations_with_content where id=${orgB}`,
      );
      expect(view).toEqual({ review_note: null, registration_id: null, commission_rate: null });
      const [accessor] = await asUser(
        userId,
        (tx) => tx`select organization_private_fields(${orgB}) as fields`,
      );
      expect(accessor.fields).toEqual({});
    }
    const [own] = await asUser(
      b.id,
      (tx) =>
        tx`select review_note,registration_id from organizations_with_content where id=${orgB}`,
    );
    expect(own).toEqual({
      review_note: 'B private moderation',
      registration_id: 'B private registration',
    });
    const backend = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgB}`,
      headers: auth(b.token),
    });
    expect(backend.statusCode).toBe(200);
    expect(backend.json().org.review_note).toBe('B private moderation');
    await sql`update organizations set review_note='A private moderation' where id=${orgA}`;
    const staff = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgA}`,
      headers: auth(operator.token),
    });
    expect(staff.statusCode).toBe(200);
    expect(staff.json().org.review_note).toBeNull();
    await sql`update profiles set is_reviewer=true where id=${a.id}`;
    try {
      const [review] = await asUser(
        a.id,
        (tx) => tx`select organization_private_fields(${orgB}) as fields`,
      );
      expect(review.fields.review_note).toBe('B private moderation');
    } finally {
      await sql`update profiles set is_reviewer=false where id=${a.id}`;
    }
  });

  it('does not expose administrative language drafts through PostgREST roles', async () => {
    // Do not mutate the shared language drafts: catalog privileges/policy behavior
    // must deny reads even when the local DB happens to have no draft rows.
    for (const userId of [null, a.id]) {
      const rows = await asUser(userId, (tx) => tx`select code from language_resources`);
      expect(rows).toEqual([]);
    }
    expect(
      await sql`select policyname from pg_policies where schemaname='public' and tablename='language_resources'`,
    ).toEqual([]);
  });

  it('only lets the intended account redeem an invitation, once', async () => {
    const [invite] =
      await sql`insert into operator_invitations(queue_id,email,invited_by) values(${sibling},${customer.email},${a.id}) returning token`;
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: auth(b.token),
      payload: { token: invite.token },
    });
    expect(wrong.statusCode, wrong.body).toBe(403);
    const responses = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/invitations/redeem',
          headers: auth(customer.token),
          payload: { token: invite.token },
        }),
      ),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    expect(await sql`select operator_id from queue_operators where queue_id=${sibling}`).toEqual([
      { operator_id: customer.id },
    ]);
  });

  it.each(['add_queue_operator', 'set_operator_assignments'])(
    'denies direct legacy mutation RPC %s to both client roles',
    async (name) => {
      for (const userId of [null, a.id]) {
        await expect(
          asUser(userId, (tx) =>
            tx.unsafe(`select public.${name}($1,$2,$3::uuid[])`, [queueB, operator.id, []]),
          ),
        ).rejects.toThrow(/permission denied/i);
      }
    },
  );

  it('does not expose invitation tokens for an arbitrary email through the legacy RPC', async () => {
    await sql`insert into operator_invitations(queue_id,email,invited_by) values(${queueB},${b.email},${b.id})`;
    for (const userId of [null, a.id]) {
      await expect(
        asUser(userId, (tx) => tx`select * from public.get_pending_invitations(${b.email})`),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it('rejects foreign assignment IDs without deleting the current own assignments', async () => {
    await sql`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueA},${operator.id},${serviceA})`;
    const response = await app.inject({
      method: 'PUT',
      url: `/api/operators/${operator.id}/assignments`,
      headers: auth(a.token),
      payload: { queueId: queueA, assignmentIds: [serviceA, serviceB, globalB] },
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(
      await sql`select assignment_id from operator_assignments where operator_id=${operator.id}`,
    ).toEqual([{ assignment_id: serviceA }]);
  });

  it('rejects using an authorized orgId to bypass authorization of a foreign queueId', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: `/api/operators/${operator.id}/assignments`,
      headers: auth(a.token),
      payload: { orgId: orgA, queueId: queueB, assignmentIds: [serviceB] },
    });
    expect(response.statusCode, response.body).toBe(400);
  });

  it('rejects cross-tenant assignment parents through HTTP and direct writes', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/assignments',
      headers: auth(a.token),
      payload: { queueId: queueA, name: 'foreign parent', parentId: serviceB },
    });
    expect(created.statusCode, created.body).toBe(400);
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/assignments/${serviceA}`,
      headers: auth(a.token),
      payload: { parent_id: serviceB },
    });
    expect(patched.statusCode, patched.body).toBe(400);
    await expect(
      asUser(
        a.id,
        (tx) => tx`update queue_assignments set parent_id=${serviceB} where id=${serviceA}`,
      ),
    ).rejects.toThrow(/scope|parent/i);
  });

  it('rejects mixing own queue with a foreign service in direct operator assignment writes', async () => {
    await expect(
      asUser(
        a.id,
        (tx) =>
          tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueA},${customer.id},${serviceB})`,
      ),
    ).rejects.toThrow(/scope|assignment/i);
    await expect(
      asUser(
        a.id,
        (tx) =>
          tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueA},${customer.id},${globalB})`,
      ),
    ).rejects.toThrow(/scope|assignment/i);
  });

  it('preserves a queue-specific link to an organization service inside the same organization', async () => {
    const [global] =
      await sql`insert into queue_assignments(organization_id,name,scope) values(${orgA},'Own global service','org') returning id`;
    const [link] = await asUser(
      a.id,
      (tx) =>
        tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values(${queueA},${customer.id},${global.id}) returning assignment_id`,
    );
    expect(link.assignment_id).toBe(global.id);
  });

  it('rejects foreign org substitution in the queue operator read', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueA}/operators?orgId=${orgB}`,
      headers: auth(a.token),
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/queues/${queueA}/operators?orgId=${orgA}`,
          headers: auth(a.token),
        })
      ).statusCode,
    ).toBe(200);
  });

  it('denies foreign and sibling staff endpoints while preserving own access', async () => {
    for (const queueId of [queueB, sibling, personal]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/queues/${queueId}/operators`,
        headers: auth(operator.token),
      });
      expect(response.statusCode).toBe(403);
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/queues/${queueA}/operators`,
          headers: auth(operator.token),
        })
      ).statusCode,
    ).toBe(200);
    const denied = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketB}/cancel`,
      headers: auth(a.token),
    });
    expect(denied.statusCode).toBe(403);
  });

  it('does not give guest credentials to someone repeating the same email', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/rsvp`,
      payload: { firstName: 'Impostor', email: guestEmail.toUpperCase(), rsvpStatus: 'maybe' },
    });
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).not.toHaveProperty('manageToken');
    const original = await app.inject({
      method: 'GET',
      url: `/api/attendance/registrations/${guest.registration.id}?manageToken=${guest.manageToken}`,
    });
    expect(original.statusCode).toBe(200);
    expect(original.json().qrData).toBe(guest.qrData);
  });

  it('requires the matching guest capability or queue staff for private registration data', async () => {
    const second = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/rsvp`,
      payload: { firstName: 'Other guest', email: `other-${guestEmail}` },
    });
    expect(second.statusCode, second.body).toBe(200);
    const other = second.json();
    const substituted = await app.inject({
      method: 'GET',
      url: `/api/attendance/registrations/${guest.registration.id}?manageToken=${other.manageToken}`,
    });
    expect(substituted.statusCode).toBe(403);
    const wrongCancel = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${other.registration.id}/cancel`,
      payload: { manageToken: guest.manageToken },
    });
    expect(wrongCancel.statusCode).toBe(403);
    for (let replay = 0; replay < 2; replay++) {
      const cancelled = await app.inject({
        method: 'POST',
        url: `/api/attendance/registrations/${other.registration.id}/cancel`,
        payload: { manageToken: other.manageToken },
      });
      expect(cancelled.statusCode, cancelled.body).toBe(200);
      expect(cancelled.json().registration.rsvpStatus).toBe('cancelled');
      expect(cancelled.json().promoted).toBeNull();
    }
    for (const headers of [{}, auth(a.token), auth(customer.token)]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/attendance/registrations/${guest.registration.id}?manageToken=invalid`,
        headers,
      });
      expect(response.statusCode).toBe(403);
      expect(response.body).not.toContain(guestEmail);
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/attendance/occurrences/${occurrence}/roster`,
          headers: auth(a.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/attendance/occurrences/${occurrence}/roster`,
          headers: auth(b.token),
        })
      ).statusCode,
    ).toBe(200);
  });

  it('does not replay a foreign occurrence check-in result through an operation ID', async () => {
    const operationId = `tenant-operation-${randomUUID()}`;
    const checked = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrence}/check-in`,
      headers: auth(b.token),
      payload: { qrSecret: guest.qrData.split('/').pop(), operationId },
    });
    expect(checked.statusCode, checked.body).toBe(200);
    const ownQueue = (await createQueue(orgA, a.id, { name: 'Own event', mode: 'attendance' })).id;
    ids.queueIds.push(ownQueue);
    const date = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${ownQueue}/occurrences`,
      headers: auth(a.token),
      payload: {
        startsAt: new Date(Date.now() + 86400000).toISOString(),
        endsAt: new Date(Date.now() + 90000000).toISOString(),
      },
    });
    expect(date.statusCode, date.body).toBe(200);
    const replay = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${date.json().occurrence.id}/check-in`,
      headers: auth(a.token),
      payload: { qrSecret: 'not-a-foreign-capability', operationId },
    });
    expect(replay.statusCode, replay.body).toBe(409);
    expect(replay.body).not.toContain(guestEmail);
    expect(replay.json()).not.toHaveProperty('registration');
  });

  it('preserves the normal combined queue/org assignment edit used by the owner screen', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: `/api/operators/${operator.id}/assignments`,
      headers: auth(a.token),
      payload: { queueId: queueA, orgId: orgA, assignmentIds: [serviceA] },
    });
    expect(response.statusCode, response.body).toBe(200);
  });

  it('scopes notifications to the recipient and keeps populated device/client data backend-only', async () => {
    const [own] =
      await sql`insert into notifications(user_id,type,content) values(${a.id},'audit','A private') returning id`;
    const [foreign] =
      await sql`insert into notifications(user_id,type,content) values(${b.id},'audit','B private') returning id`;
    await sql`insert into device_tokens(user_id,token) values(${b.id},${`audit-${randomUUID()}`})`;
    await sql`insert into clients(owner_id,name,email) values(${b.id},'Private client',${b.email})`;
    expect(
      await asUser(
        a.id,
        (tx) => tx`select id from notifications where id in (${own.id},${foreign.id})`,
      ),
    ).toEqual([{ id: own.id }]);
    for (const userId of [null, a.id, b.id]) {
      expect(
        await asUser(userId, (tx) => tx`select id from clients where owner_id=${b.id}`),
      ).toEqual([]);
      expect(
        await asUser(userId, (tx) => tx`select id from device_tokens where user_id=${b.id}`),
      ).toEqual([]);
    }
  });

  it('revokes staff reads with the same already-issued token', async () => {
    expect(
      await asUser(
        operator.id,
        (tx) => tx`select email from queue_monitors where queue_id=${queueA}`,
      ),
    ).toEqual([{ email: b.email }]);
    await sql`update queue_operators set status='inactive' where queue_id=${queueA} and operator_id=${operator.id}`;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/queues/${queueA}/operators`,
          headers: auth(operator.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      await asUser(operator.id, (tx) => tx`select id from tickets where id=${ticketA}`),
    ).toEqual([]);
    expect(
      await asUser(
        operator.id,
        (tx) => tx`select email from queue_monitors where queue_id=${queueA}`,
      ),
    ).toEqual([]);
  });
});
