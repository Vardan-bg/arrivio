import { describe, expect, it } from 'vitest';

import {
  assertProductionPaymentConfig,
  paymentsAvailable,
  resolvePaymentMode,
} from '../src/lib/payment-availability';

describe('payment availability guards', () => {
  it('normalizes the supported payment modes', () => {
    expect(resolvePaymentMode('ameria')).toBe('ameria');
    expect(resolvePaymentMode(' MOCK ')).toBe('mock');
    expect(resolvePaymentMode('disabled')).toBe('disabled');
    expect(resolvePaymentMode(undefined)).toBe('ameria');
  });

  it('refuses an unknown mode instead of silently falling back', () => {
    expect(() => resolvePaymentMode('stripe')).toThrow(/PAYMENT_PROVIDER/);
  });

  it('treats disabled as free-only (no paid checkout)', () => {
    expect(paymentsAvailable('disabled')).toBe(false);
    expect(paymentsAvailable('mock')).toBe(true);
    expect(paymentsAvailable('ameria')).toBe(true);
  });

  it('refuses production startup with the mock checkout', () => {
    expect(() => assertProductionPaymentConfig('mock', 'production')).toThrow(
      /PAYMENT_PROVIDER=mock.*must not run in production/,
    );
  });

  it('allows mock outside production and the real modes in production', () => {
    expect(() => assertProductionPaymentConfig('mock', 'development')).not.toThrow();
    expect(() => assertProductionPaymentConfig('mock', 'test')).not.toThrow();
    expect(() => assertProductionPaymentConfig('ameria', 'production')).not.toThrow();
    expect(() => assertProductionPaymentConfig('disabled', 'production')).not.toThrow();
  });
});
