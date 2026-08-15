import { mockPaymentProvider } from './mock';
import { createVposProvider, type VposConfig } from './vpos';
import type { PaymentProvider } from './types';

export { calculateFees, type FeeBreakdown } from './fees';
export { mockPaymentProvider } from './mock';
export { createVposProvider, type VposConfig } from './vpos';
export type {
  InitPaymentInput,
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
  ProcessPaymentInput,
} from './types';

export type PaymentProviderName = 'mock' | 'vpos-test' | 'vpos-live';

/** Sandbox credentials published by AmeriaBank in the vPOS 3.1 PDF. */
const TEST_DEFAULTS = {
  baseUrl: 'https://servicestest.ameriabank.am/VPOS',
  clientId: '04bb81c0-cc5f-4953-abd1-304e84948d55',
  username: '3d19541048',
  password: 'lazY2k',
  orderIdMin: 4542001,
  orderIdMax: 4543000,
};

const LIVE_DEFAULT_BASE_URL = 'https://services.ameriabank.am/VPOS';

function envNumber(raw: string | undefined, fallback: number): number {
  const parsed = raw != null && raw !== '' ? Number(raw) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function vposTestConfig(): VposConfig {
  const orderIdMin = envNumber(process.env.EXPO_PUBLIC_VPOS_ORDER_ID_MIN, TEST_DEFAULTS.orderIdMin);
  const orderIdMax = envNumber(process.env.EXPO_PUBLIC_VPOS_ORDER_ID_MAX, TEST_DEFAULTS.orderIdMax);
  const apiBase = process.env.EXPO_PUBLIC_VPOS_TEST_BASE_URL ?? 'http://localhost:8082/VPOS';
  return {
    baseUrl: apiBase,
    // Hosted page must load from the real bank host so its relative assets resolve.
    payPageBaseUrl: process.env.EXPO_PUBLIC_VPOS_TEST_PAY_BASE_URL ?? TEST_DEFAULTS.baseUrl,
    clientId: process.env.EXPO_PUBLIC_VPOS_CLIENT_ID ?? TEST_DEFAULTS.clientId,
    username: process.env.EXPO_PUBLIC_VPOS_USERNAME ?? TEST_DEFAULTS.username,
    password: process.env.EXPO_PUBLIC_VPOS_PASSWORD ?? TEST_DEFAULTS.password,
    orderIdMin,
    orderIdMax,
    lang: (process.env.EXPO_PUBLIC_VPOS_LANG as VposConfig['lang']) ?? 'en',
    testOverride: { currency: '051', amount: 10 },
  };
}

function vposLiveConfig(): VposConfig {
  const orderIdMin = envNumber(process.env.EXPO_PUBLIC_VPOS_ORDER_ID_MIN, 100000000);
  const orderIdMax = envNumber(process.env.EXPO_PUBLIC_VPOS_ORDER_ID_MAX, 1999999999);
  return {
    baseUrl: process.env.EXPO_PUBLIC_VPOS_LIVE_BASE_URL ?? LIVE_DEFAULT_BASE_URL,
    clientId: process.env.EXPO_PUBLIC_VPOS_CLIENT_ID ?? '',
    username: process.env.EXPO_PUBLIC_VPOS_USERNAME ?? '',
    password: process.env.EXPO_PUBLIC_VPOS_PASSWORD ?? '',
    orderIdMin,
    orderIdMax,
    lang: (process.env.EXPO_PUBLIC_VPOS_LANG as VposConfig['lang']) ?? 'en',
  };
}

let cachedProvider: PaymentProvider | null = null;

/**
 * Selects the active payment provider:
 * - `mock` (default): instant in-app payments, 5% random failure.
 * - `vpos-test`: AmeriaBank sandbox (servicestest.ameriabank.am).
 * - `vpos-live`: production gateway.
 *
 * For `vpos-live`, EXPO_PUBLIC_VPOS_CLIENT_ID / USERNAME / PASSWORD are
 * required and should be set server-side instead of in the bundle for real
 * deployments (see vpos.ts note).
 */
export function getPaymentProvider(): PaymentProvider {
  if (cachedProvider) return cachedProvider;

  const name = (process.env.EXPO_PUBLIC_PAYMENT_PROVIDER ?? 'mock') as PaymentProviderName;

  switch (name) {
    case 'vpos-test':
      cachedProvider = createVposProvider(vposTestConfig());
      break;
    case 'vpos-live':
      cachedProvider = createVposProvider(vposLiveConfig());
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
