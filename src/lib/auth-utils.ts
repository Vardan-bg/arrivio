import { ApiError } from '@/lib/api-client';
import { supabase } from '@/lib/supabase';
import { setToken } from '@/lib/token-store';

export async function signOutLocal(): Promise<void> {
  await setToken(null);
  await supabase.auth.signOut({ scope: 'local' });
}

const AUTH_ERROR_KEYS: Record<string, string> = {
  email_taken: 'auth.errEmailTaken',
  invalid_email: 'auth.errInvalidEmail',
  invalid_credentials: 'auth.errInvalidCredentials',
  password_too_short: 'auth.errPasswordTooShort',
  email_and_password_required: 'auth.errRequired',
  password_required: 'auth.errRequired',
  password_unchanged: 'auth.errPasswordUnchanged',
  terms_required: 'auth.errTermsRequired',
  terms_version_mismatch: 'auth.errTermsRequired',
  session_expired: 'auth.errSessionExpired',
  confirmation_mismatch: 'auth.errConfirmationMismatch',
  invalid_token: 'auth.errInvalidToken',
  rate_limited: 'auth.errRateLimited',
  admin_account_requires_support: 'auth.errAdminDelete',
  // Social sign-in
  provider_not_available: 'auth.errProviderUnavailable',
  access_denied: 'auth.errOauthDenied',
  provider_error: 'auth.errOauthFailed',
  provider_unreachable: 'auth.errOauthFailed',
  provider_verification_failed: 'auth.errOauthFailed',
  email_conflict: 'auth.errOauthEmailConflict',
  invalid_code: 'auth.errOauthExpired',
  state_expired: 'auth.errOauthExpired',
};

/** Same mapping, for a bare code coming from a redirect URL. */
export function authErrorCodeMessage(
  code: string | null | undefined,
  t: (key: string) => string,
): string {
  if (code && AUTH_ERROR_KEYS[code]) return t(AUTH_ERROR_KEYS[code]);
  return t('common.error');
}

/**
 * Maps a raw API error from the auth endpoints to a user-facing, localized
 * message, instead of leaking the debug string
 * "POST /api/auth/signup → email_taken (HTTP 409)" into the UI.
 */
export function authErrorMessage(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError && error.code && AUTH_ERROR_KEYS[error.code]) {
    return t(AUTH_ERROR_KEYS[error.code]);
  }
  return t('common.error');
}