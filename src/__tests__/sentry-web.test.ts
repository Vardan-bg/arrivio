const mockSdk = { init: jest.fn(), captureException: jest.fn() };

jest.mock('@/lib/sentry-loader.web', () => ({ loadSentrySdk: jest.fn(async () => mockSdk) }));

const originalDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const listeners = new Map<string, (event: any) => void>();
const idle: Array<() => void> = [];
let sentry: typeof import('@/lib/sentry.web');

beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  idle.length = 0;
  process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@example.ingest.sentry.io/1';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    requestIdleCallback: (callback: () => void) => idle.push(callback),
    addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
  } });
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sentry = require('@/lib/sentry.web');
  });
});

afterEach(() => {
  if (originalDsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  else process.env.EXPO_PUBLIC_SENTRY_DSN = originalDsn;
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
});

it('initializes once and gives global capture to the SDK after flushing early errors', async () => {
  expect(sentry.initClientSentry()).toBe(false);
  sentry.initClientSentry();
  expect(idle).toHaveLength(1);
  const early = new Error('early');
  listeners.get('error')!({ error: early });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(mockSdk.init).toHaveBeenCalledTimes(1);
  expect(mockSdk.captureException).toHaveBeenCalledWith(early);
  expect(listeners.size).toBe(0);
  expect(sentry.initClientSentry()).toBe(true);
  idle[0]();
  expect(mockSdk.init).toHaveBeenCalledTimes(1);
  expect(mockSdk.init).toHaveBeenCalledWith(expect.objectContaining({ sendDefaultPii: false, beforeSend: expect.any(Function) }));
});

it('keeps the root identical before and after web initialization', async () => {
  const root = () => null;
  expect(sentry.wrapRootLayout(root)).toBe(root);
  sentry.initClientSentry();
  idle[0]();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(sentry.wrapRootLayout(root)).toBe(root);
});

it('does nothing without a DSN', () => {
  delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const disabled = require('@/lib/sentry.web');
    expect(disabled.initClientSentry()).toBe(false);
  });
  expect(idle).toHaveLength(0);
  expect(listeners.size).toBe(0);
});
