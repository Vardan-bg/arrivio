import { apiFetch } from '@/lib/api-client';

export type AuthUser = { id: string; email: string | null };
export type AuthProfile = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  /** Stored UI locale (`profiles.locale`), used across devices and in email. */
  locale?: string | null;
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin: boolean;
  is_reviewer: boolean;
  /** False for accounts created through a social provider (no password). */
  has_password?: boolean;
};
export type AuthResponse = { token: string; user: AuthUser; profile: AuthProfile };

/** Login result after a social callback; `redirect` is the path saved at start. */
export type OAuthAuthResponse = AuthResponse & { redirect: string };

export async function login(email: string, password: string): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/login', { method: 'POST', body: { email, password } });
}

export async function signup(params: {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  isOwner?: boolean;
  isOperator?: boolean;
  acceptedTerms: boolean;
  termsVersion: string;
  privacyVersion: string;
  /** Current UI locale; stored so a new account starts in the language it was created in. */
  locale?: string;
}): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/signup', { method: 'POST', body: params });
}

/**
 * Exchange the one-time code returned by a social sign-in callback for the
 * session. The code is single-use and expires in two minutes.
 */
export async function exchangeOAuthCode(code: string): Promise<OAuthAuthResponse> {
  return apiFetch<OAuthAuthResponse>('/api/auth/oauth/exchange', {
    method: 'POST',
    body: { code },
  });
}

/** Always resolves for a well-formed address; never reveals whether it exists. */
export async function requestPasswordReset(email: string): Promise<void> {
  await apiFetch('/api/auth/password-reset/request', { method: 'POST', body: { email } });
}

export async function confirmPasswordReset(token: string, password: string): Promise<void> {
  await apiFetch('/api/auth/password-reset/confirm', {
    method: 'POST',
    body: { token, password },
  });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<string> {
  const { token } = await apiFetch<{ token: string }>('/api/auth/password/change', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
  return token;
}

export async function deleteAccount(password: string, confirmation: string): Promise<void> {
  await apiFetch('/api/account/delete', {
    method: 'POST',
    body: { password, confirmation },
  });
}

export async function me(): Promise<{ user: AuthUser; profile: AuthProfile }> {
  return apiFetch<{ user: AuthUser; profile: AuthProfile }>('/api/auth/me');
}

export async function emailExists(email: string): Promise<boolean> {
  const { exists } = await apiFetch<{ exists: boolean }>('/api/auth/email-exists', {
    method: 'POST',
    body: { email },
  });
  return exists;
}