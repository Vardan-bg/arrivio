import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPaymentDetails } from '../src/lib/ameria';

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
