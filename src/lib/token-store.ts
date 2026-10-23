import { storage } from '@/lib/storage';

const TOKEN_KEY = 'attndio.auth-token';

export async function getToken(): Promise<string | null> {
  return storage.get(TOKEN_KEY);
}

export async function setToken(token: string | null): Promise<void> {
  if (token) {
    await storage.set(TOKEN_KEY, token);
  } else {
    await storage.remove(TOKEN_KEY);
  }
}

/** Decodes the `sub` claim from the stored backend JWT (HS256, no verification needed). */
export async function getAuthUserId(): Promise<string | null> {
  const token = await getToken();
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}
