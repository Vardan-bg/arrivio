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

import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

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
  signIn: (email: string, password: string, asRole?: 'user' | 'admin') => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, firstName?: string, lastName?: string, isOwner?: boolean) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeView, setActiveView] = useState<UserRole>('user');
  const defaultToAdminRef = useRef(false);

  async function fetchProfile(userId: string) {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (data) {
      setProfile(data);
      setActiveView(
        defaultToAdminRef.current
          ? data.is_queue_owner ? 'owner' : data.is_operator ? 'operator' : 'user'
          : 'user'
      );
      defaultToAdminRef.current = false;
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
      if (session?.user) fetchProfile(session.user.id);
      else { setProfile(null); setActiveView('user'); }
    });

    return () => subscription.unsubscribe();
  }, []);

  async function refreshProfile() {
    if (user) fetchProfile(user.id);
  }

  async function signIn(email: string, password: string, asRole?: 'user' | 'admin') {
    if (asRole === 'admin') defaultToAdminRef.current = true;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  }

  async function signUp(email: string, password: string, firstName?: string, lastName?: string, isOwner?: boolean) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: firstName, last_name: lastName } },
    });
    const uid = data?.user?.id;
    if (!error && uid && isOwner) {
      await supabase.from('profiles').update({ is_queue_owner: true }).eq('id', uid);
      await refreshProfile();
    }
    return { error };
  }

  async function signOut() {
    await supabase.auth.signOut();
    setProfile(null);
    setActiveView('user');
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
