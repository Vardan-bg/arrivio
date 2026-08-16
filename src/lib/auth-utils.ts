import { supabase } from '@/lib/supabase';
import { setToken } from '@/lib/token-store';

export async function signOutLocal(): Promise<void> {
  await setToken(null);
  await supabase.auth.signOut({ scope: 'local' });
}