import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gotrueUpdateUserPassword } from '../src/lib/gotrue';

const { sqlMock } = vi.hoisted(() => ({ sqlMock: vi.fn() }));

vi.mock('../src/db', () => ({ sql: sqlMock }));
vi.mock('../src/config', () => ({
  config: {
    supabaseUrl: 'https://auth.example.test',
    supabaseServiceRoleKey: 'service-key',
  },
}));

describe('GoTrue monitor password update', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    sqlMock.mockReset();
    sqlMock.mockResolvedValue([{ id: 'auth-user-id' }]);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('looks up one Auth user by email in PostgreSQL, then updates by id', async () => {
    await expect(gotrueUpdateUserPassword('qm-queue@arrivio.app', 'new-secret')).resolves.toBe(true);

    expect(sqlMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://auth.example.test/auth/v1/admin/users/auth-user-id',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ password: 'new-secret' }),
      }),
    );
  });

  it('returns false and skips GoTrue when no Auth user matches', async () => {
    sqlMock.mockResolvedValue([]);

    await expect(gotrueUpdateUserPassword('missing@arrivio.app', 'new-secret')).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
