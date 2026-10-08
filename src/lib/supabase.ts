import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';

import { getToken } from '@/lib/token-store';
import type { Database } from '@/types/database';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to .env and fill in your Supabase project values.',
  );
}

// Auth is owned by the Arrivio backend (phase 6); supabase-js is only used for
// PostgREST reads/writes and storage. Seeding a GoTrue session is not an
// option: GoTrue rejects backend-signed JWTs on /auth/v1/user, so
// `auth.setSession` discards the session and requests silently downgrade to
// the anon key (owner writes then fail RLS). Instead the backend token is
// injected into every supabase-js request at the fetch layer. Nothing is
// persisted by supabase auth.
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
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
