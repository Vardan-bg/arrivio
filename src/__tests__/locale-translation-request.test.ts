import { apiFetch } from '@/lib/api-client';
import { requestLocaleTranslations } from '@/lib/api/seo-admin';

jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

beforeEach(() => {
  jest.mocked(apiFetch).mockReset().mockResolvedValue({ jobId: 'job-1' });
});

it('sends Force to the backend and defaults to reusing saved work', async () => {
  await expect(requestLocaleTranslations(['zh-CN'], false)).resolves.toBe('job-1');
  expect(apiFetch).toHaveBeenLastCalledWith('/api/admin/translate-locales', {
    method: 'POST',
    body: { locales: ['zh-CN'], useAi: false, force: false },
  });
  await requestLocaleTranslations(['zh-CN', 'hy'], true, true);
  expect(apiFetch).toHaveBeenLastCalledWith('/api/admin/translate-locales', {
    method: 'POST',
    body: { locales: ['zh-CN', 'hy'], useAi: true, force: true },
  });
});
