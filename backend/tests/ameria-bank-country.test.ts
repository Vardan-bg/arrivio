import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelPayment, confirmPayment, getPaymentDetails } from '../src/lib/ameria';

afterEach(() => vi.unstubAllGlobals());

describe('Ameria issuer country parsing', () => {
  it.each([
    [' am ', 'AM'],
    ['US', 'US'],
    ['IN', 'IN'],
    ['XX', null],
    ['840', null],
    ['USA', null],
    [null, null],
    [42, null],
  ])('accepts only supported explicit country codes: %s', async (country, expected) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              OrderStatus: 2,
              ResponseCode: '00',
              Amount: 20,
              Currency: '840',
              OrderID: '123',
              BankInfo: {
                BankCountryCode: country,
                BankName: 'irrelevant',
                BankCountryName: 'India',
              },
              ProcessingIP: '1.2.3.4',
              CardNumber: 'masked-only',
            }),
            { status: 200 },
          ),
      ),
    );
    const details = await getPaymentDetails('test-payment');
    expect(details).toMatchObject({ paid: true, issuerCountry: expected, orderId: 123 });
    expect(details).not.toHaveProperty('BankInfo');
    expect(details).not.toHaveProperty('CardNumber');
  });
  it('does not mark a contradictory gateway error as paid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              OrderStatus: 2,
              ResponseCode: '550',
              BankInfo: { BankCountryCode: 'IN' },
            }),
            { status: 200 },
          ),
      ),
    );
    expect((await getPaymentDetails('test-payment')).paid).toBe(false);
  });
  it.each([undefined, null, {}])(
    'handles absent BankInfo without guessing from the currency or IP: %s',
    async (BankInfo) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                OrderStatus: 2,
                BankInfo,
                Currency: '051',
                ProcessingIP: '1.2.3.4',
              }),
              { status: 200 },
            ),
        ),
      );
      expect((await getPaymentDetails('test-payment')).issuerCountry).toBeNull();
    },
  );
});

describe('Ameria authorization actions', () => {
  it.each([
    [1, 'payment_approved', true, false, false],
    [2, 'payment_deposited', false, true, false],
    [3, 'payment_reversed', false, false, true],
  ])(
    'distinguishes authorization, deposit and reversal: %s',
    async (OrderStatus, PaymentState, authorized, paid, reversed) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                ResponseCode: '00',
                OrderStatus,
                PaymentState,
                ApprovedAmount: 3,
                DepositedAmount: 2,
                RefundedAmount: 0,
              }),
            ),
        ),
      );
      expect(await getPaymentDetails('payment')).toMatchObject({
        authorized,
        paid,
        reversed,
        approvedAmount: 3,
        depositedAmount: 2,
        refundedAmount: 0,
      });
    },
  );
  it('captures the requested amount and releases without sending an amount', async () => {
    const fetch = vi.fn(
      async (_url: string, _options?: RequestInit) =>
        new Response(JSON.stringify({ ResponseCode: '00' })),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await confirmPayment('payment', 2)).toEqual({ ok: true });
    expect(await cancelPayment('payment')).toEqual({ ok: true });
    expect(fetch.mock.calls[0]?.[0]).toContain('/ConfirmPayment');
    expect(
      JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string),
    ).toMatchObject({ PaymentID: 'payment', Amount: 2 });
    expect(
      JSON.parse((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body as string),
    ).not.toHaveProperty('Amount');
  });
});
