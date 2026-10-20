describe('public export keyset pagination', () => {
  const oldFetch = global.fetch;
  const oldUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  beforeEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'public-test-key';
  });
  afterEach(() => {
    global.fetch = oldFetch;
    jest.resetModules();
    if (oldUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = oldKey;
  });

  it('continues when the server caps pages below the requested limit', async () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'public-test-key';
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'a' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'b' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [] });
    global.fetch = fetcher;
    const { restGetAll } =
      jest.requireActual<typeof import('@/lib/public/rest')>('@/lib/public/rest');
    expect(await restGetAll('organizations', { status: 'eq.confirmed' })).toEqual([
      { id: 'a' },
      { id: 'b' },
    ]);
    expect(new URL(fetcher.mock.calls[1][0]).searchParams.get('id')).toBe('gt.a');
    expect(new URL(fetcher.mock.calls[1][0]).searchParams.get('status')).toBe('eq.confirmed');
  });

  it('fails closed when a server ignores the cursor instead of looping or truncating silently', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => [{ id: 'same' }] });
    const { restGetAll } =
      jest.requireActual<typeof import('@/lib/public/rest')>('@/lib/public/rest');
    await expect(restGetAll('organizations')).rejects.toThrow('pagination did not advance');
  });
});
