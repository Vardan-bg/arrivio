import { detectIpRegion } from '@/lib/ip-region';

describe('IP region detection', () => {
  const originalFetch = global.fetch;
  const originalSiteUrl = process.env.EXPO_PUBLIC_SITE_URL;
  const ok = (body: unknown) =>
    jest.fn().mockResolvedValue({ ok: true, json: async () => body }) as unknown as typeof fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.EXPO_PUBLIC_SITE_URL = originalSiteUrl;
    jest.useRealTimers();
  });

  it('reads the same-origin edge endpoint without an app token and keeps only approximate data', async () => {
    const fetchMock = ok({
      success: true,
      countryCode: 'DE',
      city: 'Berlin',
      region: 'Berlin',
      latitude: 52.520008,
      longitude: 13.404954,
    });
    global.fetch = fetchMock;
    const result = await detectIpRegion();
    const [url, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toMatch(/\/geo\/ip-region$/);
    expect(init).toEqual(
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    );
    expect(init.headers).toBeUndefined();
    expect(result).toMatchObject({
      country: 'Germany',
      countryCode: 'DE',
      city: 'Berlin',
      latitude: 52.52,
      longitude: 13.4,
      source: 'ip',
      confirmed: false,
    });
    expect(result).not.toHaveProperty('ip');
    expect(result).not.toHaveProperty('address');
  });

  it('uses the configured site URL on native builds', async () => {
    process.env.EXPO_PUBLIC_SITE_URL = 'https://attnd.io/';
    const fetchMock = ok({ success: false, reason: 'unavailable' });
    global.fetch = fetchMock;
    await detectIpRegion();
    const [url] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toMatch(/^https?:\/\/attnd\.io\/geo\/ip-region$/);
  });

  it.each([
    { success: false, reason: 'unavailable' },
    { success: true, countryCode: 'XX' },
    { success: true },
    null,
  ])('does not invent a country for an invalid response: %j', async (data) => {
    global.fetch = ok(data);
    expect(await detectIpRegion()).toBeNull();
  });

  it('falls back to an area name and discards invalid coordinates', async () => {
    global.fetch = ok({
      success: true,
      countryCode: 'US',
      city: '',
      region: 'California',
      latitude: 1000,
      longitude: 'unknown',
    });
    expect(await detectIpRegion()).toMatchObject({
      country: 'United States',
      countryCode: 'US',
      city: 'California',
      latitude: null,
      longitude: null,
    });
  });

  it('returns no region after HTTP, network and parsing failures', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: false, status: 429 }) as unknown as typeof fetch;
    expect(await detectIpRegion()).toBeNull();
    global.fetch = jest.fn().mockRejectedValue(new Error('Offline')) as unknown as typeof fetch;
    expect(await detectIpRegion()).toBeNull();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => {
        throw new Error('Bad JSON');
      },
    }) as unknown as typeof fetch;
    expect(await detectIpRegion()).toBeNull();
  });

  it('aborts a stalled lookup after five seconds', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    ) as unknown as typeof fetch;
    const pending = detectIpRegion();
    await jest.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
  });
});
