import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import { config } from '../src/config';
import { getBillingCountry, recordBillingCountry } from '../src/lib/subscription-pricing';
import { auth, createUser, getApp, cleanupFixture, closeApp } from './helpers';
const ids = { userIds: [] as string[], orgIds: [] as string[], queueIds: [] as string[] };
let admin: { id: string; token: string },
  reviewer: { id: string; token: string },
  user: { id: string; token: string; email: string };
async function patch(body: unknown, token = admin.token, id = user.id) {
  return (await getApp()).inject({
    method: 'PATCH',
    url: '/api/admin/users/' + id + '/payment-country',
    headers: auth(token),
    payload: body as any,
  });
}
const correction = (countryCode = 'AM', expectedCountryCode: string | null = 'US') => ({
  countryCode,
  expectedCountryCode,
  reason: 'Country verified during support review',
});
beforeAll(async () => {
  admin = await createUser('edit-admin-' + randomUUID() + '@attndio.test');
  reviewer = await createUser('edit-reviewer-' + randomUUID() + '@attndio.test');
  ids.userIds.push(admin.id, reviewer.id);
  await sql`update profiles set is_admin=true where id=${admin.id}`;
  await sql`update profiles set is_reviewer=true where id=${reviewer.id}`;
});
beforeEach(async () => {
  user = await createUser('edit-country-' + randomUUID() + '@attndio.test');
  ids.userIds.push(user.id);
  await sql`insert into account_regions(owner_id,country_code,city,source) values(${user.id},'AM','Yerevan','manual')`;
  await sql`insert into account_billing_countries(owner_id,country_code,source) values(${user.id},'US','ameria')`;
});
afterAll(async () => {
  await sql`delete from account_billing_country_changes where owner_id in ${sql(ids.userIds)}`;
  await cleanupFixture(ids);
  await closeApp();
});
describe('admin country tags and corrections', () => {
  it('lists location then payment country evidence without opening details', async () => {
    const response = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: '/api/admin/users?q=' + encodeURIComponent(user.email),
      headers: auth(admin.token),
    });
    expect(response.json().users).toHaveLength(1);
    expect(response.json().users[0]).toMatchObject({
      location_country_code: 'AM',
      location_area: 'Yerevan',
      payment_country_code: 'US',
      payment_country_source: 'ameria',
    });
  });
  it('enforces admin authorization for writes, excluding reviewers and the customer', async () => {
    for (const token of [user.token, reviewer.token])
      expect((await patch(correction(), token)).statusCode).toBe(403);
    expect(
      (
        await (
          await getApp()
        ).inject({
          method: 'PATCH',
          url: '/api/admin/users/' + user.id + '/payment-country',
          payload: correction(),
        })
      ).statusCode,
    ).toBe(401);
    expect(
      await sql`select id from account_billing_country_changes where owner_id=${user.id}`,
    ).toHaveLength(0);
  });
  it('audits a correction, changes future quotes and preserves location and paid access', async () => {
    await sql`insert into account_subscriptions(owner_id,kind,plan_id,expires_at) values(${user.id},'consumer','consumer_premium',now()+interval '20 days') on conflict(owner_id,kind) do update set plan_id='consumer_premium',expires_at=excluded.expires_at`;
    const before = await sql`select * from account_subscriptions where owner_id=${user.id}`;
    const response = await patch(correction('IN'));
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      changed: true,
      bankCountry: { country_code: 'IN', source: 'admin' },
    });
    expect(await sql`select * from account_subscriptions where owner_id=${user.id}`).toEqual(
      before,
    );
    expect(
      (await sql`select country_code,city from account_regions where owner_id=${user.id}`)[0],
    ).toEqual({ country_code: 'AM', city: 'Yerevan' });
    const [audit] =
      await sql`select * from account_billing_country_changes where owner_id=${user.id}`;
    expect(audit).toMatchObject({
      actor_id: admin.id,
      previous_country_code: 'US',
      previous_source: 'ameria',
      country_code: 'IN',
      reason: correction().reason,
    });
    const original = config.paymentProvider;
    try {
      (config as { paymentProvider: string }).paymentProvider = 'ameria';
      expect(await getBillingCountry(user.id)).toBe('IN');
      const plans = await (
        await getApp()
      ).inject({
        method: 'GET',
        url: '/api/account/plans?kind=consumer',
        headers: auth(user.token),
      });
      expect(
        plans.json().plans.find((p: { id: string }) => p.id === 'consumer_premium').price_monthly,
      ).toBe(1.5);
    } finally {
      (config as { paymentProvider: string }).paymentProvider = original;
    }
    const details = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: '/api/admin/users/' + user.id + '/payments',
      headers: auth(admin.token),
    });
    expect(details.json().lastCountryChange).toMatchObject({
      previous_country_code: 'US',
      country_code: 'IN',
      reason: correction().reason,
    });
  });
  it('does not let later bank evidence overwrite an admin correction', async () => {
    await patch(correction('IN'));
    const [intent] =
      await sql`insert into payment_intents(user_id,plan_id,platform,amount,currency,status,order_id) values(${user.id},'consumer_premium','web',3,'USD','completed',nextval('ameria_order_id_seq')) returning id`;
    await sql.begin(async (tx) => recordBillingCountry(tx, user.id, 'AM', 'ameria', intent.id));
    expect(
      (
        await sql`select country_code,source from account_billing_countries where owner_id=${user.id}`
      )[0],
    ).toEqual({ country_code: 'IN', source: 'admin' });
  });
  it.each(['pending', 'processing', 'authorized'])(
    'refuses changes during an unresolved %s payment',
    async (status) => {
      await sql`insert into payment_intents(user_id,plan_id,platform,amount,currency,status,order_id) values(${user.id},'consumer_premium','web',3,'USD',${status},nextval('ameria_order_id_seq'))`;
      const r = await patch(correction());
      expect(r.statusCode).toBe(409);
      expect(r.json().error).toBe('payment_in_progress');
      expect(
        await sql`select id from account_billing_country_changes where owner_id=${user.id}`,
      ).toHaveLength(0);
    },
  );
  it('serializes competing edits and detects stale countries without duplicate audit records', async () => {
    const results = await Promise.all([patch(correction('AM')), patch(correction('IN'))]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const [saved] =
      await sql`select country_code from account_billing_countries where owner_id=${user.id}`;
    expect((await patch(correction(saved.country_code, saved.country_code))).json().changed).toBe(
      false,
    );
    expect(
      await sql`select id from account_billing_country_changes where owner_id=${user.id}`,
    ).toHaveLength(1);
  });
  it('can establish a missing payment country but validates country, reason, expected value and target', async () => {
    for (const body of [
      { ...correction(), countryCode: 'XX' },
      { ...correction(), reason: '' },
      { ...correction(), reason: 'x'.repeat(501) },
      { countryCode: 'AM', reason: 'missing expected' },
    ])
      expect((await patch(body)).statusCode).toBe(400);
    expect((await patch(correction(), admin.token, randomUUID())).statusCode).toBe(404);
    await sql`delete from account_billing_countries where owner_id=${user.id}`;
    expect((await patch(correction('AM', null))).statusCode).toBe(200);
  });
  it('keeps the correction audit inaccessible to direct customer writes', async () => {
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('request.jwt.claim.sub',${user.id},true)`;
        await tx`set local role authenticated`;
        await tx`insert into account_billing_country_changes(owner_id,actor_id,country_code,reason) values(${user.id},${user.id},'AM','untrusted')`;
      }),
    ).rejects.toThrow(/permission denied|row-level security/);
  });
});
