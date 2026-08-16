import { supabase } from '@/lib/supabase';

/**
 * HTTP client for the Arrivio backend (Fastify). Sends the Supabase Auth
 * access token as a Bearer token; the backend verifies it server-side.
 * Business-critical operations (payments, booking writes) go through here,
 * not through PostgREST.
 */
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type ApiFetchOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
};

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const hasBody = options.body !== undefined;
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
  });

  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new ApiError(json?.error ?? `Request failed (HTTP ${res.status})`, res.status);
  }
  return json as T;
}
