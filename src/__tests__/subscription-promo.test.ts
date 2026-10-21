import type { TFunction } from 'i18next';

import type { SubscriptionPromotion } from '@/lib/api/account';
import {
  daysUntil,
  promoCopy,
  promoPhase,
  visiblePromotion,
} from '@/lib/subscription-promo';

const DAY = 86400000;
const now = Date.UTC(2026, 9, 21, 12, 0, 0);

function promo(overrides: Partial<SubscriptionPromotion> = {}): SubscriptionPromotion {
  return {
    owner_id: 'u1',
    kind: 'consumer',
    plan_id: 'consumer_pro',
    plan_name: 'Pro',
    campaign_id: 'campaign-1',
    campaign_label: 'Welcome gift',
    custom_title: null,
    custom_body: null,
    duration_days: 50,
    grant_at: new Date(now + 3 * DAY).toISOString(),
    granted_at: null,
    expires_at: null,
    cancelled_at: null,
    ...overrides,
  };
}

describe('subscription promo phases', () => {
  it('is pending during the 3-day wait, then active, then ended', () => {
    expect(promoPhase(promo(), now)).toBe('pending');
    expect(
      promoPhase(
        promo({
          granted_at: new Date(now - DAY).toISOString(),
          expires_at: new Date(now + 49 * DAY).toISOString(),
        }),
        now,
      ),
    ).toBe('active');
    expect(
      promoPhase(
        promo({
          granted_at: new Date(now - 51 * DAY).toISOString(),
          expires_at: new Date(now - DAY).toISOString(),
        }),
        now,
      ),
    ).toBe('ended');
  });

  it('hides a gift cancelled by a paid plan', () => {
    expect(
      promoPhase(promo({ cancelled_at: new Date(now).toISOString() }), now),
    ).toBe('cancelled');
  });

  it('rounds whole days up and never goes negative', () => {
    expect(daysUntil(new Date(now + 3 * DAY).toISOString(), now)).toBe(3);
    expect(daysUntil(new Date(now + DAY / 2).toISOString(), now)).toBe(1);
    expect(daysUntil(new Date(now - DAY).toISOString(), now)).toBe(0);
  });

  it('prefers the active gift over a pending one for the same kind', () => {
    const active = promo({
      kind: 'owner',
      plan_id: 'premium',
      plan_name: 'Premium',
      granted_at: new Date(now - DAY).toISOString(),
      expires_at: new Date(now + 10 * DAY).toISOString(),
    });
    const pending = promo({ kind: 'consumer' });
    expect(visiblePromotion([pending, active], 'owner', now)).toBe(active);
    expect(visiblePromotion([pending, active], 'consumer', now)).toBe(pending);
    expect(visiblePromotion([active], 'consumer', now)).toBeNull();
  });

  it('builds pending copy with the day count and plan name', () => {
    const t = ((key: string, opts?: Record<string, unknown>) =>
      `${key}:${JSON.stringify(opts ?? {})}`) as unknown as TFunction;
    const copy = promoCopy(promo(), t, now);
    expect(copy?.title).toBe('promo.pendingTitle:{}');
    expect(copy?.body).toContain('promo.pendingBody');
    expect(copy?.body).toContain('"count":3');
    expect(copy?.body).toContain('"plan":"Pro"');
    expect(copy?.footnote).toContain('promo.pendingFootnote');
  });

  it('builds active copy with the remaining days', () => {
    const t = ((key: string, opts?: Record<string, unknown>) =>
      `${key}:${JSON.stringify(opts ?? {})}`) as unknown as TFunction;
    const copy = promoCopy(
      promo({
        granted_at: new Date(now - DAY).toISOString(),
        expires_at: new Date(now + 49 * DAY).toISOString(),
      }),
      t,
      now,
    );
    expect(copy?.title).toContain('"plan":"Pro"');
    expect(copy?.body).toContain('"count":49');
    expect(copy?.footnote).toContain('promo.activeFootnote');
  });

  it('uses admin copy and interpolates its placeholders', () => {
    const t = (() => 'default') as unknown as TFunction;
    const copy = promoCopy(
      promo({
        custom_title: 'Welcome to {{plan}}',
        custom_body: '{{count}} days to go, then {{duration}} free days',
      }),
      t,
      now,
    );
    expect(copy?.title).toBe('Welcome to Pro');
    expect(copy?.body).toBe('3 days to go, then 50 free days');
    // The non-renewal disclosure is always the app's, never admin copy.
    expect(copy?.footnote).toBe('default');
  });

  it('shows nothing for a cancelled gift', () => {
    const t = (() => 'x') as unknown as TFunction;
    expect(promoCopy(promo({ cancelled_at: new Date(now).toISOString() }), t, now)).toBeNull();
  });
});
