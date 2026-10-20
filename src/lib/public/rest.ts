const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Minimal PostgREST reader for public/anon data.
 *
 * Deliberately not supabase-js: the public data layer must run in Node during
 * static export, and supabase-js builds an eager Realtime client (needs a global
 * WebSocket) that aborts the export on Node <22. A plain fetch + anon key uses
 * the same RLS surface as the app's public reads and works in every runtime.
 */
export async function restGet<T>(
  resource: string,
  params: Record<string, string | undefined> = {},
): Promise<T> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY');
  }
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`)
    .join('&');
  const url = `${SUPABASE_URL}/rest/v1/${resource}${query ? `?${query}` : ''}`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`REST ${resource} -> ${res.status}`);
  }
  return (await res.json()) as T;
}

/** Keyset pagination does not assume the server honours a requested page size. */
export async function restGetAll<T extends { id: string }>(
  resource: string,
  params: Record<string, string | undefined> = {},
): Promise<T[]> {
  const rows: T[] = [];
  let cursor = '';
  for (;;) {
    const page = await restGet<T[]>(resource, {
      ...params,
      order: 'id.asc',
      limit: '500',
      ...(cursor ? { id: `gt.${cursor}` } : {}),
    });
    if (!page.length) return rows;
    const next = page[page.length - 1].id;
    if (!next || next <= cursor) throw new Error(`REST ${resource}: pagination did not advance`);
    rows.push(...page);
    cursor = next;
  }
}
