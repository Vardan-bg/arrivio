import { API_URL } from '@/lib/api-url';
import { beginRequest, endRequest } from '@/lib/net-activity';
import { getToken } from '@/lib/token-store';

/**
 * HTTP client for the attnd.io backend (Fastify). Sends the Supabase Auth
 * access token as a Bearer token; the backend verifies it server-side.
 * Business-critical operations (payments, booking writes) go through here,
 * not through PostgREST.
 */
export class ApiError extends Error {
  status: number;
  path: string;
  /** Stable machine code from the backend response body (`{ error: '...' }`). */
  code?: string;
  /** Full parsed error body (e.g. `{ error, missing }`), when present. */
  details?: unknown;

  constructor(message: string, status: number, path: string, code?: string, details?: unknown) {
    // Recovery URLs contain credentials. Error messages/stacks may be copied
    // into diagnostics, so preserve only the route path while fetching the full URL.
    const safePath = path.split('?')[0];
    super(path.includes('?') ? message.split(path).join(safePath) : message);
    this.name = 'ApiError';
    this.status = status;
    this.path = safePath;
    this.code = code;
    this.details = details;
  }
}

type ApiFetchOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Use this token instead of the stored one (e.g. right after sign-in, when
   *  AsyncStorage may not have hydrated yet). */
  token?: string | null;
};

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const token = options.token !== undefined ? options.token : await getToken();

  const hasBody = options.body !== undefined;
  beginRequest();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      signal: options.signal,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
    });
  } finally {
    endRequest();
  }

  const json = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  if (!res.ok) {
    const method = options.method ?? 'GET';
    throw new ApiError(
      `${method} ${path} → ${json?.error ?? 'request failed'} (HTTP ${res.status})`,
      res.status,
      path,
      json?.code ?? json?.error,
      json,
    );
  }
  return json as T;
}

/**
 * Like apiFetch but returns the raw response body (e.g. a CSV export). Errors
 * still come back as JSON `{ error }`, so they are parsed the same way.
 */
export async function apiFetchText(path: string, options: ApiFetchOptions = {}): Promise<string> {
  const token = options.token !== undefined ? options.token : await getToken();
  beginRequest();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } finally {
    endRequest();
  }
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    const method = options.method ?? 'GET';
    throw new ApiError(
      `${method} ${path} → ${json?.error ?? 'request failed'} (HTTP ${res.status})`,
      res.status,
      path,
      json?.code ?? json?.error,
    );
  }
  return res.text();
}
