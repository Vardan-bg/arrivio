import { config } from '../config';

/**
 * How this deployment takes money:
 * - `ameria` — live Ameria vPOS checkout (the production mode once the bank
 *   activates the merchant).
 * - `mock` — instant fake checkout for local dev/tests only.
 * - `disabled` — free-only launch. Plans stay visible, but any paid checkout
 *   is refused with `payments_unavailable` and the UI explains "coming soon".
 */
export const PAYMENT_MODES = ['ameria', 'mock', 'disabled'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Validate/normalize `PAYMENT_PROVIDER`; an unknown value fails fast instead
 *  of silently acting like a different mode. */
export function resolvePaymentMode(raw: string | undefined): PaymentMode {
  const value = (raw ?? 'ameria').trim().toLowerCase();
  if ((PAYMENT_MODES as readonly string[]).includes(value)) return value as PaymentMode;
  throw new Error(
    `Invalid PAYMENT_PROVIDER '${raw}'. Use ameria (live bank), mock (local dev/tests only), or disabled (free-only launch).`,
  );
}

export function currentPaymentMode(): PaymentMode {
  return resolvePaymentMode(config.paymentProvider);
}

/** Paid checkout is possible unless the deployment explicitly chose free-only. */
export function paymentsAvailable(mode: PaymentMode = currentPaymentMode()): boolean {
  return mode !== 'disabled';
}

/**
 * Production must never run the fake checkout: it would grant paid plans for
 * free. Called during app construction so the process refuses to start.
 */
export function assertProductionPaymentConfig(
  mode: PaymentMode = currentPaymentMode(),
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  if (nodeEnv === 'production' && mode === 'mock') {
    throw new Error(
      'PAYMENT_PROVIDER=mock is a development-only fake checkout and must not run in production. ' +
        'Set PAYMENT_PROVIDER=ameria for live Ameria checkout, or PAYMENT_PROVIDER=disabled for a free-only launch.',
    );
  }
}
