import { describe, expect, it } from 'vitest';

import {
  BILLING_COUNTRY_CODES,
  matchesSubscriptionQuote,
  normalizeBillingCountry,
  quoteSubscriptionPrice,
} from '../src/shared/subscription-pricing';

describe('regional subscription price policy', () => {
  it.each([
    ['US', 1, 9],
    ['DE', 1, 9],
    ['RU', 1, 9],
    ['AM', 0.7, 6.3],
    ['GE', 0.7, 6.3],
    ['BR', 0.7, 6.3],
    ['IN', 0.5, 4.5],
    ['EG', 0.5, 4.5],
    ['NG', 0.5, 4.5],
    ['ET', 0.35, 3.15],
    ['RW', 0.35, 3.15],
    [null, 1, 9],
    ['ZZ', 1, 9],
    ['AQ', 1, 9],
  ])('quotes %s with coefficient %s', (country, coefficient, amount) => {
    expect(quoteSubscriptionPrice('9.00', country as string | null)).toMatchObject({
      amount,
      coefficient,
      currency: 'USD',
      baseAmount: 9,
    });
  });

  it('rounds half cents up, keeps free free, and never makes a paid price zero', () => {
    expect(quoteSubscriptionPrice('9.99', 'AM').amount).toBe(6.99);
    expect(quoteSubscriptionPrice('9.99', 'ET').amount).toBe(3.5);
    expect(quoteSubscriptionPrice('0.05', 'IN').amount).toBe(0.03);
    expect(quoteSubscriptionPrice('0.01', 'ET').amount).toBe(0.01);
    for (const country of BILLING_COUNTRY_CODES) {
      expect(quoteSubscriptionPrice(0, country).amount).toBe(0);
    }
  });

  it('normalizes ISO country declarations and rejects fabricated regions', () => {
    expect(new Set(BILLING_COUNTRY_CODES).size).toBe(BILLING_COUNTRY_CODES.length);
    expect(normalizeBillingCountry(' am ')).toBe('AM');
    for (const value of [null, undefined, 42, {}, 'XX', 'en', 'USA', '']) {
      expect(normalizeBillingCountry(value)).toBeNull();
    }
  });

  it('fails on invalid catalog prices', () => {
    for (const value of [-1, NaN, Infinity, 'not-a-price']) {
      expect(() => quoteSubscriptionPrice(value, 'AM')).toThrow('Invalid subscription base price');
    }
  });

  it('accepts legacy clients, but rejects changed or forged quote fields', () => {
    const quote = quoteSubscriptionPrice(9, 'AM');
    expect(matchesSubscriptionQuote(undefined, quote)).toBe(true);
    expect(matchesSubscriptionQuote({ ...quote }, quote)).toBe(true);
    for (const changed of [
      { amount: 0.01 },
      { baseAmount: 1 },
      { coefficient: 0.01 },
      { countryCode: 'ET' },
      { currency: 'AMD' },
      { version: 'old' },
    ]) {
      expect(matchesSubscriptionQuote({ ...quote, ...changed }, quote)).toBe(false);
    }
    expect(matchesSubscriptionQuote(null, quote)).toBe(false);
  });
});
