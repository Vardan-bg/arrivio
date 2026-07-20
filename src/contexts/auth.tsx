import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';
import { router } from 'expo-router';

type Profile = Tables<'profiles'>;

export type UserRole = 'owner' | 'operator' | 'user';

type AuthContextValue = {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  isLoading: boolean;
  activeView: UserRole;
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

  async function fetchProfile(userId: string) {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (data) {
      setProfile(data);
      setActiveView(
        data.is_queue_owner ? 'owner' : data.is_operator ? 'operator' : 'user'
      );
    }
  }

  const availableRoles = useMemo<UserRole[]>(() => {
    if (!profile) return [];
    const roles: UserRole[] = ['user'];
    if (profile.is_queue_owner) roles.push('owner');
    if (profile.is_operator) roles.push('operator');
    return roles;
  }, [profile]);

  function switchView(role: UserRole) {
    if (availableRoles.includes(role)) setActiveView(role);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id);
      setIsLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) { setProfile(null); setActiveView('user'); fetchProfile(session.user.id); }
      else { setProfile(null); setActiveView('user'); }
    });

    return () => subscription.unsubscribe();
  }, []);

  async function refreshProfile() {
    if (user) fetchProfile(user.id);
  }

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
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
    await supabase.auth.signOut();
    setProfile(null);
    setActiveView('user');
    router.replace((dest ?? (activeView === 'owner' ? '/(auth)/business/sign-in' : '/(auth)/sign-in')) as any);
  }

  return (
    <AuthContext.Provider value={{ user, profile, session, isLoading, activeView, availableRoles, switchView, refreshProfile, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

// touch 2026-07-18T23:38:07

