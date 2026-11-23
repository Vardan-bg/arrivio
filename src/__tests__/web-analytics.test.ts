import { Platform } from 'react-native';

import {
  gaScriptUrl,
  installGoogleAnalytics,
  isGaConfigured,
  shouldTrackHost,
  shouldTrackPath,
  trackPageView,
} from '@/lib/web-analytics';

const originalOS = Platform.OS;
const originalDev = (globalThis as { __DEV__?: boolean }).__DEV__;
const originalWindow = (globalThis as { window?: unknown }).window;
const originalDocument = (globalThis as { document?: unknown }).document;

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  (globalThis as { __DEV__?: boolean }).__DEV__ = originalDev;
  (globalThis as { window?: unknown }).window = originalWindow;
  (globalThis as { document?: unknown }).document = originalDocument;
});

describe('analytics configuration', () => {
  it('accepts only GA4 measurement IDs', () => {
    expect(isGaConfigured('G-GQVTMQTX1L')).toBe(true);
    expect(isGaConfigured('g-abc123')).toBe(true);
    expect(isGaConfigured('')).toBe(false);
    expect(isGaConfigured('UA-123-1')).toBe(false);
    expect(isGaConfigured('G-')).toBe(false);
  });

  it('builds the gtag loader URL from the measurement ID', () => {
    expect(gaScriptUrl('G-ABC123')).toBe(
      'https://www.googletagmanager.com/gtag/js?id=G-ABC123',
    );
  });

  it('reports only from the deployable site host', () => {
    expect(shouldTrackHost('attnd.io', 'https://attnd.io')).toBe(true);
    expect(shouldTrackHost('localhost', 'https://attnd.io')).toBe(false);
    expect(shouldTrackHost('abc.attndio.pages.dev', 'https://attnd.io')).toBe(false);
    expect(shouldTrackHost('attnd.io')).toBe(true);
  });

  it('skips embedded terminal and device frames', () => {
    expect(shouldTrackPath('/en')).toBe(true);
    expect(shouldTrackPath('/en/queues/abc')).toBe(true);
    expect(shouldTrackPath('/en/embed/queue/abc')).toBe(false);
    expect(shouldTrackPath('/device/abc')).toBe(false);
    expect(shouldTrackPath('/en/embedded-content')).toBe(true);
  });
});

describe('gtag installation and page views', () => {
  function stubWeb() {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    const appended: unknown[] = [];
    const win = {
      location: { origin: 'https://attnd.io', hostname: 'attnd.io' },
      dataLayer: [] as unknown[],
      gtag: undefined as ((...args: unknown[]) => void) | undefined,
    };
    const doc = {
      title: 'attnd.io',
      createElement: () => ({ async: false, src: '' }),
      head: { appendChild: (node: unknown) => appended.push(node) },
    };
    (globalThis as { window?: unknown }).window = win;
    (globalThis as { document?: unknown }).document = doc;
    return { win, appended };
  }

  it('does nothing in development or off the web', () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    expect(installGoogleAnalytics('G-TEST123')).toBe(false);

    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    expect(installGoogleAnalytics('G-TEST123')).toBe(false);
  });

  it('does not report from a preview or dev host', () => {
    const { win, appended } = stubWeb();
    win.location.hostname = 'abc.attndio.pages.dev';
    expect(installGoogleAnalytics('G-TEST123')).toBe(false);
    expect(appended).toHaveLength(0);
    win.location.hostname = 'attnd.io';
    expect(installGoogleAnalytics('G-TEST123')).toBe(true);
  });

  it('loads gtag once and reports explicit page views', () => {
    const { win, appended } = stubWeb();
    expect(installGoogleAnalytics('G-TEST123')).toBe(true);
    expect(installGoogleAnalytics('G-TEST123')).toBe(true);
    expect(appended).toHaveLength(1);
    expect(win.dataLayer).toHaveLength(2);

    expect(trackPageView('/en/queues/abc', 'G-TEST123')).toBe(true);
    expect(Array.from(win.dataLayer?.at(-1) as ArrayLike<unknown>)).toEqual([
      'event',
      'page_view',
      { page_path: '/en/queues/abc', page_location: 'https://attnd.io/en/queues/abc', page_title: 'attnd.io' },
    ]);
  });

  it('refuses page views before the loader ran or inside embed frames', () => {
    const { win } = stubWeb();
    expect(trackPageView('/en', 'G-TEST123')).toBe(false);
    installGoogleAnalytics('G-TEST123');
    const before = win.dataLayer?.length;
    expect(trackPageView('/en/embed/queue/abc', 'G-TEST123')).toBe(false);
    expect(win.dataLayer?.length).toBe(before);
  });
});

