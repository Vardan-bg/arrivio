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
    vi.stubGlobal('fetch', vi.fn(async () => nominatimResponse([])));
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
    const second = request().then((response) => response);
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
