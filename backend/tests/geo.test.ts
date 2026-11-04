import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupFixture, closeApp, createUser, getApp, fixtureToken, auth } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

function nominatimResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('geocoder proxy (Nominatim)', () => {
  let token = '';
  let clock = Date.now();

  beforeAll(async () => {
    await getApp();
    const user = await createUser(`geo-${Date.now()}@attndio.test`, {});
    ids.userIds.push(user.id);
    token = fixtureToken(user.email);
  });

  beforeEach(() => {
    // Each case starts beyond the previous throttle window. Only Date.now is
    // mocked, so auth and the database keep their normal asynchronous behavior.
    clock += 1100;
    vi.spyOn(Date, 'now').mockReturnValue(clock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await cleanupFixture(ids);
    await closeApp();
  });

  it('requires authentication', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/geo/geocode',
      payload: { query: '1 Main St, Yerevan, Armenia' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('reverse-geocodes for anonymous map visitors through the server', async () => {
    const upstream = vi.fn(async (_url: unknown) =>
      nominatimResponse({
        address: {
          road: 'Main Street',
          house_number: '1',
          village: 'A village',
          country: 'Armenia',
          country_code: 'am',
          state: 'Region',
          postcode: '0001',
        },
      }),
    );
    vi.stubGlobal('fetch', upstream);
    const response = await (
      await getApp()
    ).inject({
      method: 'POST',
      url: '/api/geo/reverse',
      payload: { latitude: 40, longitude: 44, language: 'en' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().address).toEqual({
      address: 'Main Street 1',
      city: 'A village',
      country: 'Armenia',
      countryCode: 'AM',
      stateRegion: 'Region',
      postcode: '0001',
    });
    expect(String(upstream.mock.calls[0]?.[0])).toContain('nominatim.openstreetmap.org/reverse?');
  });

  it.each([
    { latitude: 91, longitude: 44 },
    { latitude: 40, longitude: -181 },
    { latitude: '40', longitude: 44 },
    {},
  ])('rejects invalid reverse coordinates %j', async (payload) => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const response = await (
      await getApp()
    ).inject({ method: 'POST', url: '/api/geo/reverse', payload });
    expect(response.statusCode).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'returns a controlled error for missing reverse address or upstream failure (%s)',
    async (fails) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          if (fails) throw new Error('Offline');
          return nominatimResponse({});
        }),
      );
      const response = await (
        await getApp()
      ).inject({
        method: 'POST',
        url: '/api/geo/reverse',
        payload: { latitude: 40, longitude: 44 },
      });
      expect(response.statusCode).toBe(fails ? 502 : 404);
    },
  );

  it('limits anonymous reverse lookups before calling upstream', async () => {
    const upstream = vi.fn(async () => nominatimResponse({ address: { country: 'Armenia' } }));
    vi.stubGlobal('fetch', upstream);
    const app = await getApp();
    for (let index = 0; index < 31; index++) {
      clock += 1100;
      vi.spyOn(Date, 'now').mockReturnValue(clock);
      const response = await app.inject({
        method: 'POST',
        url: '/api/geo/reverse',
        remoteAddress: '192.0.2.44',
        payload: { latitude: 40, longitude: 44 },
      });
      expect(response.statusCode).toBe(index === 30 ? 429 : 200);
      if (index === 30) expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    }
    expect(upstream).toHaveBeenCalledTimes(30);
  });

  it('rejects a too-short query', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/geo/geocode',
      headers: auth(token),
      payload: { query: 'abc' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('maps a Nominatim result into org fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        nominatimResponse([
          {
            lat: '40.1811',
            lon: '44.5136',
            display_name: '1 Main St, Yerevan, Armenia',
            address: {
              country: 'Armenia',
              country_code: 'am',
              city: 'Yerevan',
              state: 'Yerevan',
              postcode: '0001',
            },
          },
        ]),
      ),
    );
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/geo/geocode',
      headers: auth(token),
      payload: { query: '1 Main St, Yerevan, Armenia' },
    });
    expect(res.statusCode).toBe(200);
    const { result } = res.json() as {
      result: { latitude: number; country_code: string; city: string; display?: string };
    };
    expect(result.latitude).toBeCloseTo(40.1811);
    expect(result.country_code).toBe('AM');
    expect(result.city).toBe('Yerevan');
  });

  it('404 when nothing is found', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => nominatimResponse([])),
    );
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/geo/geocode',
      headers: auth(token),
      payload: { query: 'nowhere at all, nowhere' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('502 when the upstream call fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/geo/geocode',
      headers: auth(token),
      payload: { query: '2 Other St, Yerevan, Armenia' },
    });
    expect(res.statusCode).toBe(502);
  });

  it('spaces queued requests by 1100 ms and continues after an upstream failure', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const upstream = vi
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockImplementation(async () => nominatimResponse([]));
    vi.stubGlobal('fetch', upstream);
    const app = await getApp();
    const request = () =>
      app.inject({
        method: 'POST',
        url: '/api/geo/geocode',
        headers: auth(token),
        payload: { query: '1 Main St, Yerevan, Armenia' },
      });

    expect((await request()).statusCode).toBe(502);
    const second = app
      .inject({
        method: 'POST',
        url: '/api/geo/reverse',
        payload: { latitude: 40, longitude: 44 },
      })
      .then((response) => response);
    const third = request().then((response) => response);
    // Let injection and authentication finish before advancing the throttle.
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(upstream).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1099);
    expect(upstream).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await second).statusCode).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1100);
    expect((await third).statusCode).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(3);
  });
});
