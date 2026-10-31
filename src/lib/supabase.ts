import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { SUPABASE_URL } from '@/lib/supabase-url';
import { getToken } from '@/lib/token-store';
import type { Database } from '@/types/database';

const supabaseUrl = SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

let client: SupabaseClient<Database> | null = null;

/**
 * Build the client on first use, never at import.
 *
 * `expo export` (static) renders every route in Node, where supabase-js builds
 * an eager Realtime client that requires a global `WebSocket` (absent before
 * Node 22) and where AsyncStorage/auth are unavailable. Deferring construction
 * keeps server rendering import-safe; the client is only ever realised in the
 * browser/app. Auth is owned by the attnd.io backend: the backend token is
 * injected into every supabase-js request at the fetch layer (GoTrue rejects
 * backend-signed JWTs, so `auth.setSession` must not be used).
 */
function getClient(): SupabaseClient<Database> {
  if (client) return client;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to .env and fill in your Supabase project values.',
    );
  }
  const real = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: async (input, init) => {
        const token = await getToken();
        const headers = new Headers(init?.headers);
        if (token) headers.set('Authorization', `Bearer ${token}`);
        return fetch(input, { ...init, headers });
      },
    },
  });
  client = real;
  return real;
}

// Proxy so every existing `supabase.*` call site works unchanged, while the
// real client is only created on the client at first access. Function values
// are bound to the client so methods relying on `this` keep working.
export const supabase = new Proxy({} as SupabaseClient<Database>, {
  get(_target, prop, receiver) {
    const target = getClient();
    const value = Reflect.get(target as object, prop, receiver);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
