import { mockPaymentProvider } from './mock';
import { backendVposProvider } from './vpos';
import type { PaymentProvider } from './types';

export { mockPaymentProvider } from './mock';
export { backendVposProvider } from './vpos';
export type {
  InitPaymentInput,
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
  ProcessPaymentInput,
} from './types';

export type PaymentProviderName = 'mock' | 'vpos-test' | 'vpos-live' | 'disabled';

let cachedProvider: PaymentProvider | null = null;

/**
 * Selects the active payment provider:
 * - `mock` (default): instant in-app payments (dev only; booked on the
 *    backend via /api/payments/mock-pay, enabled when PAYMENT_PROVIDER=mock).
 * - `vpos-test` / `vpos-live`: AmeriaBank hosted page via OUR BACKEND
 *   (backend/src/routes/payments.ts). No credentials in the client bundle.
 * - `disabled`: free-only launch. Checkout is refused by the backend; keep the
 *   redirect provider so a stale screen still gets the honest
 *   `payments_unavailable` answer instead of the mock path.
 */
export function getPaymentProvider(): PaymentProvider {
  if (cachedProvider) return cachedProvider;

  const name = getPaymentProviderName();

  switch (name) {
    case 'vpos-test':
    case 'vpos-live':
    case 'disabled':
      cachedProvider = backendVposProvider;
      break;
    case 'mock':
    default:
      cachedProvider = mockPaymentProvider;
      break;
  }
  return cachedProvider;
}

export function getPaymentProviderName(): PaymentProviderName {
  return (process.env.EXPO_PUBLIC_PAYMENT_PROVIDER ?? 'mock') as PaymentProviderName;
}

/** Convenience: true when the active provider requires a hosted-page redirect. */
export function isRedirectProvider(): boolean {
  return getPaymentProvider().mode === 'redirect';
}
