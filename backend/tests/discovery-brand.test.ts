import { beforeEach, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({ sql: vi.fn() }));
vi.mock('../src/db', () => database);

import { completeDiscoveryPublication } from '../src/lib/discovery-publication';

beforeEach(() => database.sql.mockReset());

it('verifies the manifest at the same attnd.io path produced by the web export', async () => {
  database.sql.mockResolvedValueOnce([{ status: 'building' }]);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));

  await expect(
    completeDiscoveryPublication('publication-id', 'https://attnd.io', fetcher),
  ).rejects.toThrow('manifest_unavailable');

  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://attnd.io/.well-known/attndio-discovery.json',
    expect.objectContaining({ redirect: 'error' }),
  );
});

it('keeps completion idempotent without refetching an already deployed publication', async () => {
  database.sql.mockResolvedValueOnce([{ status: 'deployed' }]);
  const fetcher = vi.fn<typeof fetch>();

  await expect(
    completeDiscoveryPublication('publication-id', 'https://attnd.io', fetcher),
  ).resolves.toEqual({ id: 'publication-id', status: 'deployed' });
  expect(fetcher).not.toHaveBeenCalled();
});
