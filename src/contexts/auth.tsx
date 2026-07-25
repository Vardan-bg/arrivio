import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';
import { router } from 'expo-router';

type Profile = Tables<'profiles'>;

export type UserRole = 'owner' | 'operator' | 'user' | 'monitor';

type AuthContextValue = {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  isLoading: boolean;
  activeView: UserRole;
  monitorQueueId: string | null;
  availableRoles: UserRole[];
  switchView: (role: UserRole) => void;
  refreshProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, firstName?: string, lastName?: string, isOwner?: boolean, isOperator?: boolean) => Promise<{ error: Error | null }>;
  signOut: (dest?: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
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

  async function fetchProfile(userId: string, userObj?: User | null) {
    const saved = pendingSavedRole.current;
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (data) {
      setProfile(data);
      setMonitorQueueId(null);
      if (!saved) {
        setActiveView(
          data.is_queue_owner ? 'owner' : data.is_operator ? 'operator' : 'user'
        );
      }
    } else if (userObj?.user_metadata?.app_role === 'monitor') {
      setMonitorQueueId(userObj.user_metadata.queue_id as string);
      setActiveView('monitor');
    } else if (userObj?.email?.endsWith('@arrivio.app')) {
      const { data: mon } = await supabase
        .from('queue_monitors')
        .select('queue_id')
        .eq('email', userObj.email)
        .maybeSingle();
      if (mon) {
        setMonitorQueueId(mon.queue_id);
        setActiveView('monitor');
      }
    }
  }

  const availableRoles = useMemo<UserRole[]>(() => {
    if (!profile) return ['user'];
    const roles: UserRole[] = ['user'];
    if (profile.is_queue_owner) roles.push('owner');
    if (profile.is_operator) roles.push('operator');
    return roles;
  }, [profile]);

  function switchView(role: UserRole) {
    if (availableRoles.includes(role)) {
      setActiveView(role);
      AsyncStorage.setItem('activeView', role);
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id, session.user);
      setIsLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) { setProfile(null); setActiveView('user'); setMonitorQueueId(null); fetchProfile(session.user.id, session.user); }
      else { setProfile(null); setActiveView('user'); setMonitorQueueId(null); pendingSavedRole.current = null; }
    });

    return () => subscription.unsubscribe();
  }, []);

  async function refreshProfile() {
    if (user) await fetchProfile(user.id, user);
  }

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (!error) await refreshProfile();
    return { error };
  }

  async function signUp(email: string, password: string, firstName?: string, lastName?: string, isOwner?: boolean, isOperator?: boolean) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: firstName, last_name: lastName } },
    });
    const uid = data?.user?.id;
    if (!error && uid) {
      if (isOwner) {
        await supabase.from('profiles').update({ is_queue_owner: true }).eq('id', uid);
      }
      if (isOperator) {
        await supabase.from('profiles').update({ is_operator: true }).eq('id', uid);
      }
      if (isOwner || isOperator) {
        await refreshProfile();
      }
    }
    return { error };
  }

  async function signOut(dest?: string) {
    const wasOwner = activeView === 'owner';
    const wasOperator = activeView === 'operator';
    await supabase.auth.signOut();
    setProfile(null);
    setActiveView('user');
    pendingSavedRole.current = null;
    const fallback = wasOwner ? '/(auth)/owner/sign-in' : wasOperator ? '/(auth)/operator/sign-in' : '/(app)';
    router.replace((dest ?? fallback) as any);
  }

  return (
    <AuthContext.Provider value={{ user, profile, session, isLoading, activeView, monitorQueueId, availableRoles, switchView, refreshProfile, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
