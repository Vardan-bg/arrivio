import crypto from 'node:crypto';

/**
 * Minimal JOSE helpers for provider identity tokens and the Apple client
 * secret. Deliberately dependency-free (`node:crypto` only): the backend needs
 * RS256/ES256 verification against a JWKS and one ES256 signature, which is
 * small enough to own and easier to audit than a transitive JWT stack.
 */

type Jwk = {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
  [key: string]: unknown;
};

type JwtParts = {
  header: { alg?: string; kid?: string; typ?: string };
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
};

const JWKS_TTL_MS = 5 * 60_000;
const jwksCache = new Map<string, { keys: Jwk[]; fetchedAt: number }>();

function decodeBase64Url(part: string): Buffer {
  return Buffer.from(part, 'base64url');
}

function decodeJson<T>(part: string): T {
  return JSON.parse(decodeBase64Url(part).toString('utf8')) as T;
}

export function decodeJwt(token: string): JwtParts {
  const segments = token.split('.');
  if (segments.length !== 3) throw new Error('malformed_jwt');
  return {
    header: decodeJson(segments[0]),
    payload: decodeJson(segments[1]),
    signingInput: `${segments[0]}.${segments[1]}`,
    signature: decodeBase64Url(segments[2]),
  };
}

function claimMatches(value: unknown, expected: string | string[]): boolean {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (typeof value === 'string') return allowed.includes(value);
  if (Array.isArray(value)) return value.some((entry) => allowed.includes(String(entry)));
  return false;
}

async function fetchJwks(url: string): Promise<Jwk[]> {
  const cached = jwksCache.get(url);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) return cached.keys;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`jwks_http_${response.status}`);
  const body = (await response.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  if (keys.length === 0) throw new Error('jwks_empty');
  jwksCache.set(url, { keys, fetchedAt: Date.now() });
  return keys;
}

/** Test hook: drop the process-wide JWKS cache. */
export function clearJwksCache(): void {
  jwksCache.clear();
}

function verifySignature(alg: string, signingInput: string, signature: Buffer, key: Jwk): boolean {
  const publicKey = crypto.createPublicKey({ key, format: 'jwk' });
  const data = Buffer.from(signingInput);
  if (alg === 'RS256') {
    return crypto.verify('sha256', data, publicKey, signature);
  }
  if (alg === 'ES256') {
    return crypto.verify(
      'sha256',
      data,
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signature,
    );
  }
  return false;
}

export type VerifyJwtOptions = {
  jwksUrl: string;
  issuer: string | string[];
  audience: string;
  /** When provided, the token's `nonce` claim must match exactly. */
  nonce?: string | null;
  /** Clock-skew allowance in seconds (default 60). */
  clockSkewSeconds?: number;
};

/**
 * Verify an id_token: signature against the provider JWKS, then `alg`, `iss`,
 * `aud`, `exp` and (when expected) `nonce`. Throws on any mismatch — callers
 * translate the failure into a generic sign-in error.
 */
export async function verifyIdToken(
  token: string,
  options: VerifyJwtOptions,
): Promise<Record<string, unknown>> {
  const parts = decodeJwt(token);
  const alg = parts.header.alg ?? '';
  if (alg !== 'RS256' && alg !== 'ES256') throw new Error('unsupported_alg');

  const keys = await fetchJwks(options.jwksUrl);
  const matches = (list: Jwk[]) => {
    const candidates = parts.header.kid
      ? list.filter((key) => key.kid === parts.header.kid)
      : list;
    return candidates.some((key) =>
      verifySignature(alg, parts.signingInput, parts.signature, key),
    );
  };
  let accepted = matches(keys);
  if (!accepted) {
    // Key rotation after our cache was filled: refetch once before failing.
    jwksCache.delete(options.jwksUrl);
    accepted = matches(await fetchJwks(options.jwksUrl));
  }
  if (!accepted) throw new Error('bad_signature');

  const skew = options.clockSkewSeconds ?? 60;
  const now = Math.floor(Date.now() / 1000);
  const exp = Number(parts.payload.exp);
  if (!Number.isFinite(exp) || exp + skew < now) throw new Error('token_expired');
  const nbf = Number(parts.payload.nbf);
  if (Number.isFinite(nbf) && nbf - skew > now) throw new Error('token_not_yet_valid');
  if (!claimMatches(parts.payload.iss, options.issuer)) throw new Error('bad_issuer');
  if (!claimMatches(parts.payload.aud, options.audience)) throw new Error('bad_audience');
  if (options.nonce && parts.payload.nonce !== options.nonce) throw new Error('bad_nonce');
  return parts.payload;
}

/** Sign a JWT with an EC P-256 key (Apple's `client_secret`). */
export function signEs256(
  claims: Record<string, unknown>,
  privateKeyPem: string,
  keyId: string,
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' })).toString(
    'base64url',
  );
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const key = crypto.createPrivateKey(privateKeyPem);
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${signature.toString('base64url')}`;
}
