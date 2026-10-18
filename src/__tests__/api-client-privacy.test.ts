import { apiFetch, ApiError } from '@/lib/api-client';
jest.mock('@/lib/token-store', () => ({ getToken: jest.fn(async () => null) }));
jest.mock('@/lib/net-activity', () => ({ beginRequest: jest.fn(), endRequest: jest.fn() }));
it('uses a recovery credential for the request without copying it into errors or stacks', async () => {
  const original = global.fetch;
  const fetchMock = jest
    .fn()
    .mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'forbidden' }) });
  global.fetch = fetchMock;
  try {
    let error: unknown;
    try {
      await apiFetch(
        '/api/attendance/registrations/test?manageToken=private-guest-token&locale=es',
      );
    } catch (caught) {
      error = caught;
    }
    expect(fetchMock.mock.calls[0][0]).toContain('manageToken=private-guest-token');
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.path).toBe('/api/attendance/registrations/test');
    expect(apiError.message).not.toContain('private-guest-token');
    expect(apiError.stack).not.toContain('private-guest-token');
  } finally {
    global.fetch = original;
  }
});
