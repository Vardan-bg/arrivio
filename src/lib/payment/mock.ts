import type {
  InitPaymentInput,
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
  ProcessPaymentInput,
} from './types';

const MOCK_DELAY_MS = 800;
const MOCK_FAILURE_RATE = 0.05; // 5% chance of failure for testing

function generateMockPaymentId(): string {
  return `pay_mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notSupported(method: string): never {
  throw new Error(`MockPaymentProvider.${method} is only available on redirect providers`);
}

export const mockPaymentProvider: PaymentProvider = {
  mode: 'sync',

  async processPayment(_input: ProcessPaymentInput): Promise<PaymentResult> {
    await delay(MOCK_DELAY_MS);

    const shouldFail = Math.random() < MOCK_FAILURE_RATE;

    if (shouldFail) {
      return { success: false, paymentId: '', error: 'Payment declined (mock test failure)' };
    }

    return {
      success: true,
      paymentId: generateMockPaymentId(),
    };
  },

  initiatePayment(_input: InitPaymentInput): Promise<InitPaymentResult> {
    return notSupported('initiatePayment');
  },

  getPaymentDetails(_paymentId: string): Promise<PaymentDetails> {
    return notSupported('getPaymentDetails');
  },

  async refundPayment(paymentId: string): Promise<PaymentResult> {
    await delay(MOCK_DELAY_MS);
    return {
      success: true,
      paymentId,
    };
  },
};
