import { analyticsScreenName } from '@/lib/analytics-screen';

describe('analyticsScreenName', () => {
  it('strips the locale and replaces ids', () => {
    expect(analyticsScreenName('/en', 'en')).toBe('home');
    expect(analyticsScreenName('/hy/queues/550e8400-e29b-41d4-a716-446655440000', 'hy')).toBe(
      'queues/:id',
    );
    expect(analyticsScreenName('/en/browse/food', 'en')).toBe('browse/food');
    expect(analyticsScreenName('/ru/events/42', 'ru')).toBe('events/:id');
  });

  it('keeps the path when no locale is supplied', () => {
    expect(analyticsScreenName('/queues/abc')).toBe('queues/abc');
    expect(analyticsScreenName('/')).toBe('home');
  });
});
