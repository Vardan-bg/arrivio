import { createPublicKey, type KeyObject } from 'node:crypto';

interface Jwk {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  x?: string;
  y?: string;
  crv?: string;
  [key: string]: unknown;
}

interface JwksResponse {
  keys: Jwk[];
}

const CACHE_TTL_MS = 15 * 60 * 1000;

let cached: { fetchedAt: number; keys: Map<string, KeyObject> } | null = null;

async function fetchKeys(jwksUrl: string): Promise<Map<string, KeyObject>> {
  const res = await fetch(jwksUrl, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`JWKS fetch failed: ${res.status} ${res.statusText}`);
  }
  const body = (await res.json()) as JwksResponse;
  const keys = new Map<string, KeyObject>();
  for (const jwk of body.keys) {
    if (!jwk.kid || jwk.kty !== 'EC') {
      continue;
    }
    try {
      keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    } catch {
      // skip unusable keys
    }
  }
  if (keys.size === 0) {
    throw new Error('JWKS contains no usable EC keys');
  }
  return keys;
}

async function getKeys(jwksUrl: string): Promise<Map<string, KeyObject>> {
  if (!cached || Date.now() - cached.fetchedAt > CACHE_TTL_MS) {
    cached = { fetchedAt: Date.now(), keys: await fetchKeys(jwksUrl) };
  }
  return cached.keys;
}

/**
 * Resolve the public key for a token `kid` from the Supabase GoTrue JWKS
 * endpoint. On an unknown kid, the JWKS is refetched once (key rotation).
 * Returns the SPKI PEM, ready for fast-jwt ES256 verification.
 */
export async function getJwkPem(jwksUrl: string, kid: string): Promise<string> {
  let keys = await getKeys(jwksUrl);
  let key = keys.get(kid);
  if (!key) {
    cached = null;
    keys = await getKeys(jwksUrl);
    key = keys.get(kid);
  }
  if (!key) {
    throw new Error(`No JWKS key found for kid ${kid}`);
  }
  return key.export({ type: 'spki', format: 'pem' }).toString();
}
