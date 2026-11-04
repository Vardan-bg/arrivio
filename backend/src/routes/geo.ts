import type { FastifyInstance } from 'fastify';

import { config } from '../config';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';

/**
 * Free geocoding via Nominatim (OpenStreetMap). No API key, but the usage
 * policy requires a descriptive User-Agent and at most one request per second —
 * Nominatim must never be called from the client, only through this proxy.
 */
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = `attnd.io/1.0 (${config.corsOrigin === '*' ? 'dev' : config.corsOrigin})`;

type NominatimResult = {
  lat: string;
  lon: string;
  display_name: string;
  address?: Record<string, string>;
};

// Serialize calls so a burst cannot exceed 1 req/s.
let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = 1100 - (Date.now() - lastCall);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return fn();
  });
  queue = run.catch(() => {});
  return run as Promise<T>;
}

export async function geoRoutes(app: FastifyInstance) {
  // Public: anonymous visitors also choose their discovery region on the map.
  // Both geocoding directions share the upstream's serialized request budget.
  app.post<{ Body: { latitude?: number; longitude?: number; language?: string } }>(
    '/api/geo/reverse',
    async (request, reply) => {
      const { latitude, longitude, language } = request.body ?? {};
      if (
        typeof latitude !== 'number' ||
        !Number.isFinite(latitude) ||
        Math.abs(latitude) > 90 ||
        typeof longitude !== 'number' ||
        !Number.isFinite(longitude) ||
        Math.abs(longitude) > 180
      )
        return reply.code(400).send({ error: 'invalid_coordinates' });
      const limit = consumeRateLimit(`geo-reverse:ip:${request.ip}`, 30, 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      try {
        const result = await throttled(async () => {
          const url = new URL('https://nominatim.openstreetmap.org/reverse');
          url.search = new URLSearchParams({
            format: 'jsonv2',
            addressdetails: '1',
            lat: String(latitude),
            lon: String(longitude),
          }).toString();
          if (typeof language === 'string') url.searchParams.set('accept-language', language);
          const response = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) throw new Error(`nominatim ${response.status}`);
          return (await response.json()) as NominatimResult;
        });
        if (!result.address) return reply.code(404).send({ error: 'not_found' });
        const a = result.address;
        return {
          address: {
            address: [a.road, a.house_number].filter(Boolean).join(' '),
            city: a.city || a.town || a.village || a.municipality || '',
            postcode: a.postcode || '',
            stateRegion: a.state || a.region || a.county || '',
            country: a.country || '',
            countryCode: a.country_code?.toUpperCase() || '',
          },
        };
      } catch {
        return reply.code(502).send({ error: 'geocode_failed' });
      }
    },
  );

  app.post<{ Body: { query?: string } }>(
    '/api/geo/geocode',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const query = request.body?.query?.trim();
      if (!query || query.length < 5) {
        return reply.code(400).send({ error: 'query_too_short' });
      }
      let result: NominatimResult | undefined;
      try {
        result = await throttled(async () => {
          const url = `${NOMINATIM_URL}?format=jsonv2&addressdetails=1&limit=1&q=${encodeURIComponent(query)}`;
          const res = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw new Error(`nominatim ${res.status}`);
          const rows = (await res.json()) as NominatimResult[];
          return rows[0];
        });
      } catch {
        return reply.code(502).send({ error: 'geocode_failed' });
      }
      if (!result) return reply.code(404).send({ error: 'not_found' });
      const a = result.address ?? {};
      return {
        result: {
          label: result.display_name,
          latitude: Number(result.lat),
          longitude: Number(result.lon),
          country: a.country ?? null,
          country_code: a.country_code ? a.country_code.toUpperCase() : null,
          city: a.city ?? a.town ?? a.village ?? a.municipality ?? null,
          state_region: a.state ?? a.region ?? a.county ?? null,
          postcode: a.postcode ?? null,
        },
      };
    },
  );
}
