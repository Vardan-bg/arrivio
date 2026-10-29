import { detectIpRegion } from '@/lib/ip-region';

describe('IP region detection', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('uses the device IP without an app token and retains only approximate region data', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        ip: '203.0.113.7',
        country_code: 'de',
        country: 'Germany',
        city: 'Berlin',
        latitude: 52.520008,
        longitude: 13.404954,
      }),
    });
    global.fetch = fetchMock;
    const result = await detectIpRegion();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/ipwho\.is\//),
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    );
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
    expect(result).toMatchObject({
      countryCode: 'DE',
      country: 'Germany',
      city: 'Berlin',
      latitude: 52.52,
      longitude: 13.4,
      source: 'ip',
    });
    expect(result).not.toHaveProperty('ip');
    expect(result).not.toHaveProperty('address');
  });

  it.each([
    { success: false, message: 'Rate limited' },
    { success: true, country_code: 'XX' },
    { country_code: 'AM' },
    null,
  ])('does not invent a country for an invalid response: %j', async (data) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => data });
    expect(await detectIpRegion()).toBeNull();
  });

  it('falls back to an area name and discards invalid coordinates', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        country_code: 'US',
        country: 'United States',
        city: '',
        region: 'California',
        latitude: 1000,
        longitude: 'unknown',
      }),
    });
    expect(await detectIpRegion()).toMatchObject({
      countryCode: 'US',
      city: 'California',
      latitude: null,
      longitude: null,
    });
  });

  it('returns no region after HTTP, network and parsing failures', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 });
    expect(await detectIpRegion()).toBeNull();
    global.fetch = jest.fn().mockRejectedValue(new Error('Offline'));
    expect(await detectIpRegion()).toBeNull();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => {
        throw new Error('Bad JSON');
      },
    });
    expect(await detectIpRegion()).toBeNull();
  });

  it('aborts a stalled lookup after five seconds', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    );
    const pending = detectIpRegion();
    await jest.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
  });
});
