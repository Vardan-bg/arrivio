import { apiFetch } from '@/lib/api-client';
import { completeRedirectBooking, startSubscriptionRedirect } from '@/lib/api/payment';
jest.mock('@/lib/api-client', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error {
    code = 'test';
  },
}));
jest.mock('@/lib/payment', () => ({ isRedirectProvider: () => true }));
beforeEach(() => jest.clearAllMocks());
it('sends the displayed maximum-hold consent separately from the regional quote', async () => {
  jest.mocked(apiFetch).mockResolvedValue({ orderId: 12, redirectUrl: 'https://bank.test/pay' });
  const quote = {
    countryCode: 'AM',
    coefficient: 0.7,
    version: 'regional-2026-10-v2',
    baseAmount: 3,
    listAmount: 2,
    amount: 2,
    currency: 'USD' as const,
    holdAmount: 3,
    priceSource: 'band' as const,
    priceSourceLabel: null,
    discountAmount: 0,
    discountCode: null,
    discountLabel: null,
  };
  await startSubscriptionRedirect({ planId: 'consumer_premium', quote });
  expect(apiFetch).toHaveBeenCalledWith(
    '/api/account/subscription/initiate',
    expect.objectContaining({
      body: expect.objectContaining({ quote, holdConsent: { amount: 3, currency: 'USD' } }),
    }),
  );
});
it('retains authorization and release metadata for polling', async () => {
  jest
    .mocked(apiFetch)
    .mockResolvedValue({
      status: 'authorized',
      code: 'bank_country_mismatch',
      twoStep: true,
      holdReleased: false,
      selectedCountry: 'AM',
      issuerCountry: 'US',
    });
  expect(await completeRedirectBooking('12')).toMatchObject({
    success: false,
    pending: true,
    code: 'bank_country_mismatch',
    holdReleased: false,
  });
});
