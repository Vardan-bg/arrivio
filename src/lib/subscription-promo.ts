import type { TFunction } from 'i18next';

import type { SubscriptionKind, SubscriptionPromotion } from '@/lib/api/account';

export type PromoPhase = 'pending' | 'active' | 'ended' | 'cancelled';

const DAY_MS = 86400000;

/**
 * One gift row is one phase:
 * - pending: the 3-day wait is still running;
 * - active: the highest plan is applied for its 50 days;
 * - ended: the gift ran out (the backend puts the subscription back to free);
 * - cancelled: a paid plan already covered this kind, so no gift is due.
 */
export function promoPhase(
  promo: SubscriptionPromotion,
  now: number = Date.now(),
): PromoPhase {
  if (promo.cancelled_at) return 'cancelled';
  if (!promo.granted_at) return 'pending';
  if (promo.expires_at && new Date(promo.expires_at).getTime() <= now) return 'ended';
  return 'active';
}

/** Whole days until an instant, rounded up, never negative. */
export function daysUntil(iso: string, now: number = Date.now()): number {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.max(0, Math.ceil((target - now) / DAY_MS));
}

/** The gift row worth showing for a product kind: active, else pending. */
export function visiblePromotion(
  promotions: SubscriptionPromotion[],
  kind: SubscriptionKind,
  now: number = Date.now(),
): SubscriptionPromotion | null {
  const forKind = promotions.filter((p) => p.kind === kind);
  return (
    forKind.find((p) => promoPhase(p, now) === 'active') ??
    forKind.find((p) => promoPhase(p, now) === 'pending') ??
    null
  );
}

/** Interpolate the two placeholders an admin may use in custom copy. */
function fill(
  template: string,
  values: { plan: string; count: number; duration: number },
): string {
  return template.replace(/\{\{(plan|count|duration)\}\}/g, (_, key: string) =>
    String(values[key as keyof typeof values]),
  );
}

/**
 * Human copy for the banner, kept out of the component so it is unit-testable.
 * Admin-authored title/body win when present; the non-recurring disclosure
 * footnote always comes from the app so a campaign cannot imply auto-renewal.
 */
export function promoCopy(
  promo: SubscriptionPromotion,
  t: TFunction,
  now: number = Date.now(),
): { title: string; body: string; footnote: string } | null {
  const phase = promoPhase(promo, now);
  const plan = promo.plan_name;
  const duration = promo.duration_days ?? 50;
  if (phase === 'pending') {
    const count = daysUntil(promo.grant_at, now);
    const values = { plan, count, duration };
    return {
      title: promo.custom_title
        ? fill(promo.custom_title, values)
        : t('promo.pendingTitle'),
      body: promo.custom_body
        ? fill(promo.custom_body, values)
        : t('promo.pendingBody', { count, plan, duration }),
      footnote: t('promo.pendingFootnote'),
    };
  }
  if (phase === 'active') {
    const count = promo.expires_at ? daysUntil(promo.expires_at, now) : 0;
    const values = { plan, count, duration };
    return {
      title: promo.custom_title
        ? fill(promo.custom_title, values)
        : t('promo.activeTitle', { plan }),
      body: promo.custom_body
        ? fill(promo.custom_body, values)
        : t('promo.activeBody', { count, plan }),
      footnote: t('promo.activeFootnote'),
    };
  }
  return null;
}
