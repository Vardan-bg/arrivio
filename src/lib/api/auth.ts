import { apiFetch } from '@/lib/api-client';

export type AuthUser = { id: string; email: string | null };
export type AuthProfile = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin: boolean;
  is_reviewer: boolean;
};
export type AuthResponse = { token: string; user: AuthUser; profile: AuthProfile };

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
}): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/signup', { method: 'POST', body: params });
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