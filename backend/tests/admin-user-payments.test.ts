import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createUser, getApp } from './helpers';
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
let admin: { id: string; token: string },
  customer: { id: string; token: string },
  reviewer: { id: string; token: string };
async function read(userId = customer.id, token = admin.token, query = '') {
  return (await getApp()).inject({
    method: 'GET',
    url: '/api/admin/users/' + userId + '/payments' + query,
    headers: auth(token),
  });
}
beforeAll(async () => {
  admin = await createUser('pay-admin-' + randomUUID() + '@attndio.test');
  customer = await createUser('pay-customer-' + randomUUID() + '@attndio.test');
  reviewer = await createUser('pay-reviewer-' + randomUUID() + '@attndio.test');
  ids.userIds.push(admin.id, customer.id, reviewer.id);
  await sql`update profiles set is_admin=true where id=${admin.id}`;
  await sql`update profiles set is_reviewer=true where id=${reviewer.id}`;
  await sql`insert into account_regions(owner_id,country_code,city,source) values(${customer.id},'AM','Yerevan / Kentron','manual')`;
  await sql`insert into account_billing_countries(owner_id,country_code,source) values(${customer.id},'US','ameria')`;
  await sql`insert into payment_intents(user_id,plan_id,subscription_kind,platform,amount,currency,order_id,payment_id,status,
   payment_flow,authorized_amount,location_country_code,issuer_country,created_at,expires_at,cancel_requested_at,error)
   select ${customer.id},'consumer_premium','consumer','web',2,'USD',nextval('ameria_order_id_seq'),
   'secret-provider-token','authorized','two_step',3,'AM','US',now()-make_interval(mins=>n),now()+interval '30 minutes',now(),
   'private provider error with a secret' from generate_series(1,52) as n`;
});
afterAll(async () => {
  await cleanupFixture(ids);
  await closeApp();
});
describe('admin payment countries and location area', () => {
  it('requires authentication and platform admin, including excluding reviewers', async () => {
    const anon = await (
      await getApp()
    ).inject({ method: 'GET', url: '/api/admin/users/' + customer.id + '/payments' });
    expect(anon.statusCode).toBe(401);
    for (const token of [customer.token, reviewer.token])
      expect((await read(customer.id, token)).statusCode).toBe(403);
  });
  it('returns current location area and distinct bank-country evidence with safe payment snapshots', async () => {
    const response = await read();
    expect(response.statusCode, response.body).toBe(200);
    const body = response.json();
    expect(body.location).toMatchObject({
      country_code: 'AM',
      city: 'Yerevan / Kentron',
      source: 'manual',
    });
    expect(body.bankCountry).toMatchObject({ country_code: 'US', source: 'ameria' });
    expect(body.bankCountry.verified_at).toBeTruthy();
    expect(body.total).toBe(52);
    expect(body.payments).toHaveLength(10);
    expect(body.payments[0]).toMatchObject({
      agreed_amount: 2,
      authorized_amount: 3,
      selected_country: 'AM',
      issuer_country: 'US',
      status: 'authorized',
    });
    expect(body.payments[0].cancel_requested_at).toBeTruthy();
    expect(response.body).not.toContain('secret-provider-token');
    expect(response.body).not.toContain('private provider');
    for (const row of body.payments) {
      expect(row).not.toHaveProperty('payment_id');
      expect(row).not.toHaveProperty('error');
    }
  });
  it('bounds and paginates history while keeping the total on an empty page', async () => {
    const first = (await read(customer.id, admin.token, '?limit=100')).json();
    expect(first.payments).toHaveLength(50);
    const last = (await read(customer.id, admin.token, '?limit=10&offset=50')).json();
    expect(last.payments).toHaveLength(2);
    expect(last.total).toBe(52);
    expect(first.payments.map((p: { id: string }) => p.id)).not.toEqual(
      expect.arrayContaining([last.payments[0].id]),
    );
    expect((await read(customer.id, admin.token, '?offset=100')).json()).toMatchObject({
      payments: [],
      total: 52,
    });
  });
  it('represents missing information without inventing an address', async () => {
    const body = (await read(reviewer.id)).json();
    expect(body).toMatchObject({ location: null, bankCountry: null, payments: [], total: 0 });
    expect(body).not.toHaveProperty('billingAddress');
  });
  it('preserves the simulated evidence label for mock records', async () => {
    await sql`insert into account_billing_countries(owner_id,country_code,source) values(${reviewer.id},'AM','mock')`;
    expect((await read(reviewer.id)).json().bankCountry.source).toBe('mock');
  });
  it('rejects malformed IDs, absent users and invalid pagination', async () => {
    expect((await read('invalid')).statusCode).toBe(400);
    expect((await read(randomUUID())).statusCode).toBe(404);
    for (const query of ['?limit=0', '?limit=1.5', '?offset=-1', '?offset=invalid'])
      expect((await read(customer.id, admin.token, query)).statusCode).toBe(400);
  });
});
