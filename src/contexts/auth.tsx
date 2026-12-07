import { lhref } from '@/lib/i18n/href';
import { getCurrentLocale } from '@/lib/i18n/current';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { router } from 'expo-router';

import { supabase } from '@/lib/supabase';
import { storage } from '@/lib/storage';
import { getToken, setToken } from '@/lib/token-store';
import { registerForPush, unregisterPush } from '@/lib/push';
import {
  changePassword as apiChangePassword,
  deleteAccount as apiDeleteAccount,
  exchangeOAuthCode,
  login as apiLogin,
  signup as apiSignup,
  me as apiMe,
  type AuthProfile,
  type AuthUser,
} from '@/lib/api/auth';
import type { Tables } from '@/types/database';
import { availableRolesFor } from '@/lib/role-dashboards';
import { POLICY_VERSIONS } from '@/lib/legal';
import { becomeOwner as apiBecomeOwner } from '@/lib/api/account';
import { splitAuthIntent } from '@/lib/auth-redirect';

type Profile = Tables<'profiles'> & { has_password?: boolean };

export type UserRole = 'owner' | 'operator' | 'user' | 'monitor' | 'reviewer';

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
  ) => Promise<{
    error: Error | null;
    profile: AuthProfile | null;
    monitorQueueId: string | null;
  }>;
  signUp: (
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
    isOwner?: boolean,
    isOperator?: boolean,
    acceptedTerms?: boolean,
  ) => Promise<{ error: Error | null }>;
  /** Finish a social sign-in: exchange the one-time callback code. */
  completeOAuth: (code: string) => Promise<{
    error: Error | null;
    profile: AuthProfile | null;
    monitorQueueId: string | null;
    redirect: string;
  }>;
  /** Add the business role to the signed-in account (no re-login). */
  enableOwnerRole: () => Promise<{ error: Error | null; profile: AuthProfile | null }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  deleteAccount: (password: string, confirmation: string) => Promise<void>;
  signOut: (dest?: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function toProfile(p: {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  locale?: string | null;
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin?: boolean;
  is_reviewer?: boolean;
  has_password?: boolean;
}): Profile {
  return {
    id: p.id,
    email: p.email,
    first_name: p.first_name,
    last_name: p.last_name,
    phone: null,
    avatar_url: null,
    locale: p.locale ?? 'en',
    is_queue_owner: p.is_queue_owner,
    is_operator: p.is_operator,
    is_admin: p.is_admin ?? false,
    is_reviewer: p.is_reviewer ?? false,
    has_password: p.has_password ?? true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as Profile;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeView, setActiveView] = useState<UserRole>('user');
  const [monitorQueueId, setMonitorQueueId] = useState<string | null>(null);
  const pendingSavedRole = useRef<UserRole | null>(null);

  useEffect(() => {
    storage.get('activeView').then((saved) => {
      if (saved && ['owner', 'operator', 'user', 'monitor', 'reviewer'].includes(saved)) {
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

  async function detectMonitor(email: string | null): Promise<string | null> {
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail || !/^qm-[^@]+@(attnd\.io|arrivio\.app)$/.test(normalizedEmail)) {
      setMonitorQueueId(null);
      return null;
    }
    const { data: mon } = await supabase
      .from('queue_monitors')
      .select('queue_id')
      .eq('email', normalizedEmail)
      .maybeSingle();
    if (mon) {
      setMonitorQueueId(mon.queue_id);
      setActiveView('monitor');
      void storage.set('activeView', 'monitor');
      return mon.queue_id;
    }
    // Do not carry monitor access from a previous signed-in identity.
    setMonitorQueueId(null);
    return null;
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
      // Resolve the authoritative queue binding before publishing the signed-in
      // user, so route guards never need to infer access from an email prefix.
      const monitorQueueId = await detectMonitor(res.profile.email);
      setUser(res.user);
      setProfile(toProfile(res.profile));
      // The sign-in entry point chooses the view for non-monitor accounts.
      if (!monitorQueueId && view && availableRolesFor(res.profile).includes(view)) {
        setActiveView(view);
        void storage.set('activeView', view);
      }
      // Pass the token we just stored: AsyncStorage may not be readable yet.
      void registerForPush(res.token);
      return { error: null, profile: res.profile, monitorQueueId };
    } catch (e) {
      return { error: e as Error, profile: null, monitorQueueId: null };
    }
  }

  async function signUp(
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
    isOwner?: boolean,
    isOperator?: boolean,
    acceptedTerms = false,
  ) {
    try {
      if (!acceptedTerms) throw new Error('terms_required');
      const res = await apiSignup({
        email,
        password,
        firstName,
        lastName,
        isOwner,
        isOperator,
        acceptedTerms,
        termsVersion: POLICY_VERSIONS.terms,
        privacyVersion: POLICY_VERSIONS.privacy,
        // The account starts in the language the person signed up in, so a new
        // device and localized email do not fall back to English.
        locale: getCurrentLocale(),
      });
      await setToken(res.token);
      setUser(res.user);
      setProfile(toProfile(res.profile));
      await detectMonitor(res.profile.email);
      void registerForPush(res.token);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }

  /**
   * Finish a social sign-in. Mirrors `signIn` (monitor binding before the
   * signed-in state is published) and returns the destination saved when the
   * round trip started.
   */
  async function completeOAuth(code: string) {
    try {
      const res = await exchangeOAuthCode(code);
      await setToken(res.token);
      const { path: redirect, intent } = splitAuthIntent(res.redirect);
      let profile = res.profile;
      // Signing up from the Business tab must land in the business dashboard.
      // The role stays on the same account; a failure here must not block the
      // sign-in (the in-app menu action can retry).
      if (intent === 'owner-signup' && !profile.is_queue_owner) {
        try {
          profile = await apiBecomeOwner();
        } catch {
          // keep the customer account
        }
      }
      const monitorQueueId = await detectMonitor(profile.email);
      setUser(res.user);
      setProfile(toProfile(profile));
      if (!monitorQueueId) {
        const view = profile.is_queue_owner && intent === 'owner-signup' ? 'owner' : 'user';
        setActiveView(view);
        void storage.set('activeView', view);
      }
      void registerForPush(res.token);
      return { error: null, profile, monitorQueueId, redirect };
    } catch (e) {
      return {
        error: e as Error,
        profile: null,
        monitorQueueId: null,
        redirect: '/',
      };
    }
  }

  /**
   * Give the current account the business role. The backend creates the draft
   * organization through a trigger; the customer role stays, so switching views
   * later needs no new login and no second account.
   */
  async function enableOwnerRole() {
    try {
      const p = await apiBecomeOwner();
      setProfile(toProfile(p));
      setActiveView('owner');
      void storage.set('activeView', 'owner');
      return { error: null, profile: p };
    } catch (e) {
      return { error: e as Error, profile: null };
    }
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    const token = await apiChangePassword(currentPassword, newPassword);
    await setToken(token);
  }

  async function deleteAccount(password: string, confirmation: string) {
    await apiDeleteAccount(password, confirmation);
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
    void storage.remove('activeView');
  }

  async function signOut(dest?: string) {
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
    void storage.remove('activeView');
    // Destination is area-scoped by the caller (the header knows the current
    // route). Default to the public home — never the owner/operator entry point
    // just because the account happens to hold that role.
    router.replace((dest ?? lhref('/')) as any);
  }

  const availableRoles = useMemo<UserRole[]>(() => {
    if (!profile) return ['user'];
    return availableRolesFor(profile);
  }, [profile]);

  const switchView = useCallback(
    (role: UserRole) => {
      if (availableRoles.includes(role)) {
        setActiveView(role);
        void storage.set('activeView', role);
      }
    },
    [availableRoles],
  );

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
        completeOAuth,
        enableOwnerRole,
        changePassword,
        deleteAccount,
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
