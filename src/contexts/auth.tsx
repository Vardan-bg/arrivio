import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';

import { supabase } from '@/lib/supabase';
import { getToken, setToken } from '@/lib/token-store';
import { registerForPush, unregisterPush } from '@/lib/push';
import {
  login as apiLogin,
  signup as apiSignup,
  me as apiMe,
  type AuthProfile,
  type AuthUser,
} from '@/lib/api/auth';
import type { Tables } from '@/types/database';

type Profile = Tables<'profiles'>;

export type UserRole = 'owner' | 'operator' | 'user' | 'monitor';

type AuthContextValue = {
  user: AuthUser | null;
  profile: Profile | null;
  isLoading: boolean;
  activeView: UserRole;
  monitorQueueId: string | null;
  availableRoles: UserRole[];
  switchView: (role: UserRole) => void;
  refreshProfile: () => Promise<void>;
  signIn: (
    email: string,
    password: string,
    view?: UserRole,
  ) => Promise<{ error: Error | null; profile: AuthProfile | null }>;
  signUp: (
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
    isOwner?: boolean,
    isOperator?: boolean,
  ) => Promise<{ error: Error | null }>;
  signOut: (dest?: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function toProfile(p: { id: string; email: string | null; first_name: string | null; last_name: string | null; is_queue_owner: boolean; is_operator: boolean; is_admin?: boolean }): Profile {
  return {
    id: p.id,
    email: p.email,
    first_name: p.first_name,
    last_name: p.last_name,
    phone: null,
    avatar_url: null,
    locale: 'en',
    is_queue_owner: p.is_queue_owner,
    is_operator: p.is_operator,
    is_admin: p.is_admin ?? false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as Profile;
}

/** Views a profile can open. `user` is always available. */
function availableRolesFor(p: { is_queue_owner: boolean; is_operator: boolean }): UserRole[] {
  const roles: UserRole[] = ['user'];
  if (p.is_queue_owner) roles.push('owner');
  if (p.is_operator) roles.push('operator');
  return roles;
}

async function seedSupabaseSession(token: string): Promise<void> {
  try {
    await supabase.auth.setSession({ access_token: token, refresh_token: 'arrivio' });
  } catch {
    // PostgREST reads are best-effort; backend calls carry the token directly.
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeView, setActiveView] = useState<UserRole>('user');
  const [monitorQueueId, setMonitorQueueId] = useState<string | null>(null);
  const pendingSavedRole = useRef<UserRole | null>(null);

  useEffect(() => {
    AsyncStorage.getItem('activeView').then((saved) => {
      if (saved && ['owner', 'operator', 'user', 'monitor'].includes(saved)) {
        setActiveView(saved as UserRole);
        pendingSavedRole.current = saved as UserRole;
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = await getToken();
      if (token) {
        await seedSupabaseSession(token);
        try {
          const { user: u, profile: p } = await apiMe();
          if (!cancelled) {
            setUser(u);
            setProfile(toProfile(p));
            await detectMonitor(p.email);
            void registerForPush(token);
          }
        } catch {
          await setToken(null);
        }
      }
      if (!cancelled) setIsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function detectMonitor(email: string | null) {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail?.endsWith('@arrivio.app')) {
      setMonitorQueueId(null);
      return;
    }
    const { data: mon } = await supabase
      .from('queue_monitors')
      .select('queue_id')
      .eq('email', normalizedEmail)
      .maybeSingle();
    if (mon) {
      setMonitorQueueId(mon.queue_id);
      setActiveView('monitor');
    } else {
      // Do not carry monitor access from a previous signed-in identity.
      setMonitorQueueId(null);
    }
  }

  async function refreshProfile() {
    if (!user) return;
    try {
      const { profile: p } = await apiMe();
      setProfile(toProfile(p));
      await detectMonitor(p.email);
    } catch {
      // keep current profile
    }
  }

  async function signIn(email: string, password: string, view?: UserRole) {
    try {
      const res = await apiLogin(email, password);
      await setToken(res.token);
      await seedSupabaseSession(res.token);
      setUser(res.user);
      setProfile(toProfile(res.profile));
      // The sign-in entry point chooses the view; the persisted value from a
      // previous session must not leak into this one.
      if (view && availableRolesFor(res.profile).includes(view)) {
        setActiveView(view);
        void AsyncStorage.setItem('activeView', view);
      }
      await detectMonitor(res.profile.email);
      // Pass the token we just stored: AsyncStorage may not be readable yet.
      void registerForPush(res.token);
      return { error: null, profile: res.profile };
    } catch (e) {
      return { error: e as Error, profile: null };
    }
  }

  async function signUp(
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
    isOwner?: boolean,
    isOperator?: boolean,
  ) {
    try {
      const res = await apiSignup({
        email,
        password,
        firstName,
        lastName,
        isOwner,
        isOperator,
      });
      await setToken(res.token);
      await seedSupabaseSession(res.token);
      setUser(res.user);
      setProfile(toProfile(res.profile));
      await detectMonitor(res.profile.email);
      void registerForPush(res.token);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }

  async function signOut(dest?: string) {
    const wasOwner = activeView === 'owner';
    const wasOperator = activeView === 'operator';
    await unregisterPush();
    await setToken(null);
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // ignore
    }
    setUser(null);
    setProfile(null);
    setMonitorQueueId(null);
    setActiveView('user');
    pendingSavedRole.current = null;
    void AsyncStorage.removeItem('activeView');
    const fallback = wasOwner
      ? '/(auth)/owner/sign-in'
      : wasOperator
        ? '/(auth)/operator/sign-in'
        : '/(app)';
    router.replace((dest ?? fallback) as any);
  }

  const availableRoles = useMemo<UserRole[]>(() => {
    if (!profile) return ['user'];
    return availableRolesFor(profile);
  }, [profile]);

  function switchView(role: UserRole) {
    if (availableRoles.includes(role)) {
      setActiveView(role);
      AsyncStorage.setItem('activeView', role);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isLoading,
        activeView,
        monitorQueueId,
        availableRoles,
        switchView,
        refreshProfile,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}