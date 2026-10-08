import { config } from '../config';
import { sql } from '../db';

function adminHeaders(): Record<string, string> {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for monitor management');
  }
  return {
    apikey: config.supabaseServiceRoleKey,
    Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
    'Content-Type': 'application/json',
  };
}

export async function gotrueCreateUser(email: string, password: string): Promise<{ id: string }> {
  const res = await fetch(`${config.supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) {
    throw new Error(`GoTrue createUser failed (${res.status}): ${await res.text()}`);
  }
  const body = (await res.json()) as { id: string };
  return body;
}

export async function gotrueDeleteUser(id: string): Promise<void> {
  await fetch(`${config.supabaseUrl}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
}

export async function gotrueUpdateUserPassword(email: string, password: string): Promise<boolean> {
  // Avoid listing every Auth user through GoTrue's admin endpoint (that endpoint
  // can fail with 500 on large projects). The backend's service DB connection is
  // privileged; keep this lookup server-side and update only exact email match.
  const rows = await sql<{ id: string }[]>`
    select id from auth.users where lower(email) = lower(${email}) limit 1`;
  const user = rows[0];
  if (!user) return false;

  const upd = await fetch(`${config.supabaseUrl}/auth/v1/admin/users/${user.id}`, {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ password }),
  });
  if (!upd.ok) {
    throw new Error(`GoTrue updateUser failed (${upd.status}): ${await upd.text()}`);
  }
  return true;
}