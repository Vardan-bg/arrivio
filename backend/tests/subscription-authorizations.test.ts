import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from '../src/db';
import {
  cancelPayment,
  confirmPayment,
  getPaymentDetails,
  initPayment,
  refundPayment,
  type PaymentDetails,
} from '../src/lib/ameria';
import {
  reconcileSubscriptionPayment,
  sweepSubscriptionPayments,
} from '../src/lib/subscription-payments';
import { auth, cleanupFixture, closeApp, createUser, getApp } from './helpers';
vi.mock('../src/lib/ameria', () => ({
  initPayment: vi.fn(),
  getPaymentDetails: vi.fn(),
  confirmPayment: vi.fn(),
  cancelPayment: vi.fn(),
  refundPayment: vi.fn(),
}));
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
let user: { id: string; token: string };
let gateway: PaymentDetails;
let intent: { id: string; order_id: number };
async function start(consent: unknown = { amount: 3, currency: 'USD' }) {
  return (await getApp()).inject({
    method: 'POST',
    url: '/api/account/subscription/initiate',
    headers: auth(user.token),
    payload: { planId: 'consumer_premium', holdConsent: consent },
  });
}
async function fresh() {
  return (await sql`select * from payment_intents where id=${intent.id}`)[0];
}
async function run() {
  await sql`update payment_intents set reconcile_after=null where id=${intent.id}`;
  await reconcileSubscriptionPayment(intent.id);
}
async function callback() {
  return (await getApp()).inject({
    method: 'GET',
    url:
      '/api/payments/ameria/callback?orderID=' +
      intent.order_id +
      '&resposneCode=00&paymentID=forged',
  });
}
async function status(token = user.token) {
  return (await getApp()).inject({
    method: 'GET',
    url: '/api/payments/status/' + intent.order_id,
    headers: auth(token),
  });
}
async function noAccess() {
  expect(
    (
      await sql`select plan_id from account_subscriptions where owner_id=${user.id} and kind='consumer'`
    )[0]?.plan_id,
  ).not.toBe('consumer_premium');
}
beforeEach(async () => {
  vi.resetAllMocks();
  user = await createUser('hold-' + randomUUID() + '@attndio.test');
  ids.userIds.push(user.id);
  await (
    await getApp()
  ).inject({
    method: 'PUT',
    url: '/api/account/region',
    headers: auth(user.token),
    payload: { countryCode: 'AM', source: 'manual', confirmed: true },
  });
  vi.mocked(initPayment).mockResolvedValue({
    ok: true,
    paymentId: 'bank-' + user.id,
    redirectUrl: 'https://bank.test/pay',
  });
  expect((await start()).statusCode).toBe(200);
  intent = (
    await sql`select id,order_id from payment_intents where user_id=${user.id}`
  )[0] as typeof intent;
  gateway = {
    paid: false,
    authorized: true,
    orderStatus: 1,
    amount: 3,
    approvedAmount: 3,
    currency: '840',
    orderId: Number(intent.order_id),
    issuerCountry: 'AM',
    state: 'payment_approved',
  };
  vi.mocked(getPaymentDetails).mockImplementation(async () => ({ ...gateway }));
  vi.mocked(confirmPayment).mockImplementation(async (_id, amount) => {
    gateway = {
      ...gateway,
      paid: true,
      authorized: false,
      orderStatus: 2,
      depositedAmount: amount,
      state: 'payment_deposited',
    };
    return { ok: true };
  });
  vi.mocked(cancelPayment).mockImplementation(async () => {
    gateway = {
      ...gateway,
      authorized: false,
      reversed: true,
      orderStatus: 3,
      state: 'payment_reversed',
    };
    return { ok: true };
  });
  vi.mocked(refundPayment).mockImplementation(async (_id, amount) => {
    gateway = { ...gateway, refundedAmount: amount };
    return { ok: true };
  });
});
afterAll(async () => {
  await cleanupFixture(ids);
  await closeApp();
});
describe('two-stage subscription payments', () => {
  it('requires explicit maximum-hold consent and authorizes the base price', async () => {
    expect(initPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 3, currency: 'USD' }),
    );
    const row = await fresh();
    expect(Number(row.amount)).toBe(2);
    expect(Number(row.authorized_amount)).toBe(3);
    expect(row.payment_flow).toBe('two_step');
    expect(row.location_country_code).toBe('AM');
    await sql`update payment_intents set status='failed' where id=${intent.id}`;
    for (const consent of [
      null,
      {},
      { amount: 2, currency: 'USD' },
      { amount: 3, currency: 'AMD' },
    ])
      expect((await start(consent)).json().error).toBe('hold_consent_required');
  });
  it('captures the Armenian price once and finalizes only after a verified deposit', async () => {
    expect(new URL((await callback()).headers.location!).searchParams.get('status')).toBe(
      'success',
    );
    expect(confirmPayment).toHaveBeenCalledExactlyOnceWith('bank-' + user.id, 2);
    const row = await fresh();
    expect(row.status).toBe('completed');
    expect(row.confirmed_at).toBeTruthy();
    const [paid] =
      await sql`select * from account_subscriptions where owner_id=${user.id} and kind='consumer'`;
    expect(paid.paid_pricing).toMatchObject({ amount: 2, countryCode: 'AM' });
    await Promise.all([callback(), callback(), run()]);
    expect(confirmPayment).toHaveBeenCalledTimes(1);
    expect(
      (
        await sql`select * from account_subscriptions where owner_id=${user.id} and kind='consumer'`
      )[0].expires_at,
    ).toEqual(paid.expires_at);
  });
  it.each(['US', null, 'XX'])(
    'releases the hold on mismatching or absent bank country %s',
    async (country) => {
      gateway.issuerCountry = country;
      await run();
      expect(confirmPayment).not.toHaveBeenCalled();
      expect(cancelPayment).toHaveBeenCalledTimes(1);
      const row = await fresh();
      expect(row.status).toBe('failed');
      expect(row.released_at).toBeTruthy();
      expect(row.error).toBe(
        country === 'US' ? 'bank_country_mismatch' : 'bank_country_unavailable',
      );
      await noAccess();
      expect(
        await sql`select * from account_billing_countries where owner_id=${user.id}`,
      ).toHaveLength(0);
      const result = (await status()).json();
      expect(result.holdReleased).toBe(true);
      expect(result.selectedCountry).toBe('AM');
    },
  );
  it('does not capture an expired authorization and lets a later checkout start only after release', async () => {
    await sql`update payment_intents set expires_at=now()-interval '1 minute',created_at=now()-interval '1 hour' where id=${intent.id}`;
    expect((await start()).json().error).toBe('checkout_in_progress');
    await run();
    expect((await fresh()).error).toBe('hold_expired');
    expect(confirmPayment).not.toHaveBeenCalled();
    expect((await start()).statusCode).toBe(200);
  });
  it('recovers an abandoned hold without a callback', async () => {
    await sql`update payment_intents set expires_at=now()-interval '1 minute' where id=${intent.id}`;
    await sweepSubscriptionPayments();
    expect((await fresh()).status).toBe('failed');
    expect(cancelPayment).toHaveBeenCalled();
  });
  it('never repeats a timed-out capture that succeeded at the bank', async () => {
    vi.mocked(confirmPayment).mockImplementationOnce(async () => {
      gateway = { ...gateway, paid: true, authorized: false, orderStatus: 2, depositedAmount: 2 };
      throw Error('timeout');
    });
    await run();
    await noAccess();
    await run();
    expect((await fresh()).status).toBe('completed');
    expect(confirmPayment).toHaveBeenCalledTimes(1);
  });
  it('does not retry an uncertain capture still showing approved; releases it after TTL', async () => {
    vi.mocked(confirmPayment).mockResolvedValue({ ok: false, error: 'unknown' });
    await run();
    await run();
    await noAccess();
    expect(confirmPayment).toHaveBeenCalledTimes(1);
    await sql`update payment_intents set expires_at=now()-interval '1 minute' where id=${intent.id}`;
    await run();
    expect(cancelPayment).toHaveBeenCalledTimes(1);
    expect((await fresh()).status).toBe('failed');
  });
  it('keeps failed releases pending until bank status confirms reversal', async () => {
    gateway.issuerCountry = 'US';
    vi.mocked(cancelPayment).mockResolvedValueOnce({ ok: false, error: 'unknown' });
    await run();
    expect((await fresh()).released_at).toBeNull();
    expect((await fresh()).status).toBe('authorized');
    await noAccess();
    await run();
    expect((await fresh()).released_at).toBeTruthy();
    expect((await fresh()).status).toBe('failed');
  });
  it('observes reversal after a cancellation response is lost without repeating it', async () => {
    gateway.issuerCountry = 'US';
    vi.mocked(cancelPayment).mockImplementationOnce(async () => {
      gateway = { ...gateway, authorized: false, reversed: true, orderStatus: 3 };
      throw Error('timeout');
    });
    await run();
    await run();
    expect(cancelPayment).toHaveBeenCalledTimes(1);
    expect((await fresh()).released_at).toBeTruthy();
  });
  it('refunds an unexpected single-stage deposit and never grants access or refunds twice', async () => {
    gateway = { ...gateway, paid: true, authorized: false, orderStatus: 2, depositedAmount: 3 };
    await run();
    expect(refundPayment).toHaveBeenCalledExactlyOnceWith('bank-' + user.id, 3);
    await noAccess();
    await run();
    expect((await fresh()).status).toBe('failed');
    expect((await fresh()).released_at).toBeTruthy();
    await run();
    expect(refundPayment).toHaveBeenCalledTimes(1);
  });
  it('does not repeat a refund whose outcome is unknown', async () => {
    gateway = { ...gateway, paid: true, authorized: false, orderStatus: 2, depositedAmount: 3 };
    vi.mocked(refundPayment).mockResolvedValue({ ok: false, error: 'unknown' });
    await run();
    await run();
    expect(refundPayment).toHaveBeenCalledTimes(1);
    expect((await fresh()).status).toBe('pending');
    expect((await status()).json().code).toBe('refund_pending');
  });
  it('serializes competing callbacks and sweep claims', async () => {
    await Promise.all([callback(), callback(), reconcileSubscriptionPayment(intent.id)]);
    expect(confirmPayment).toHaveBeenCalledTimes(1);
    expect((await fresh()).status).toBe('completed');
  });
  it('does not operate on a mismatched payment identity', async () => {
    gateway.orderId = Number(intent.order_id) + 1;
    await run();
    expect(confirmPayment).not.toHaveBeenCalled();
    expect(cancelPayment).not.toHaveBeenCalled();
    expect((await fresh()).error).toBe('payment_identity_unverified');
  });
  it('releases an invalid hold amount', async () => {
    gateway.approvedAmount = 1;
    await run();
    expect(confirmPayment).not.toHaveBeenCalled();
    expect((await fresh()).error).toBe('hold_amount_mismatch');
    expect((await fresh()).released_at).toBeTruthy();
  });
  it('does not change a frozen quote when the chosen location changes during authorization', async () => {
    await sql`update account_regions set country_code='US' where owner_id=${user.id}`;
    await run();
    expect(confirmPayment).toHaveBeenCalledWith('bank-' + user.id, 2);
  });
  it('isolates status details from other accounts', async () => {
    const other = await createUser('hold-other-' + randomUUID() + '@attndio.test');
    ids.userIds.push(other.id);
    expect((await status(other.token)).statusCode).toBe(404);
  });
  it('releases an unexpected legacy authorization after a bank mode change', async () => {
    await sql`update payment_intents set payment_flow='single', authorized_amount=null, expires_at=null where id=${intent.id}`;
    gateway.amount = 1;
    gateway.approvedAmount = 1;
    await callback();
    expect(confirmPayment).not.toHaveBeenCalled();
    expect(cancelPayment).toHaveBeenCalledTimes(1);
    expect((await fresh()).status).toBe('failed');
    expect((await fresh()).released_at).toBeTruthy();
  });
  it('does not grant access after a wrong capture amount and reconciles its refund', async () => {
    vi.mocked(confirmPayment).mockImplementationOnce(async () => {
      gateway = { ...gateway, paid: true, authorized: false, orderStatus: 2, depositedAmount: 3 };
      return { ok: true };
    });
    await run();
    await noAccess();
    await run();
    expect(refundPayment).toHaveBeenCalledExactlyOnceWith('bank-' + user.id, 3);
    await run();
    expect((await fresh()).status).toBe('failed');
  });
  it('retains country evidence from the authorization when the deposit response omits it', async () => {
    vi.mocked(confirmPayment).mockImplementationOnce(async () => {
      gateway = {
        ...gateway,
        paid: true,
        authorized: false,
        orderStatus: 2,
        depositedAmount: 2,
        issuerCountry: null,
      };
      throw Error('timeout');
    });
    await run();
    await run();
    expect((await fresh()).status).toBe('completed');
    expect(refundPayment).not.toHaveBeenCalled();
  });
  it('routes a saved account-country discrepancy to support without mislabelling the chosen country', async () => {
    await sql`update payment_intents set billing_country_code='US',amount=3,pricing_coefficient=1 where id=${intent.id}`;
    await run();
    expect((await fresh()).error).toBe('billing_country_review_required');
    expect((await fresh()).released_at).toBeTruthy();
  });
});
