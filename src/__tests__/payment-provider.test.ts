describe('client payment provider selection', () => {
  const original = process.env.EXPO_PUBLIC_PAYMENT_PROVIDER;

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_PAYMENT_PROVIDER;
    else process.env.EXPO_PUBLIC_PAYMENT_PROVIDER = original;
  });

  it('treats disabled as a redirect provider, never as mock', () => {
    process.env.EXPO_PUBLIC_PAYMENT_PROVIDER = 'disabled';
    jest.isolateModules(() => {
      const payment = require('@/lib/payment') as typeof import('@/lib/payment');
      expect(payment.getPaymentProviderName()).toBe('disabled');
      expect(payment.getPaymentProvider().mode).toBe('redirect');
      expect(payment.isRedirectProvider()).toBe(true);
    });
  });
});
