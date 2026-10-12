import { renderHook, waitFor } from '@testing-library/react-native';

import { useLocalizedEntityName } from '@/hooks/use-localized-entity-name';

jest.mock('@/contexts/locale', () => ({
  useLocale: () => ({ locale: 'en' }),
}));

jest.mock('@/lib/api/translations', () => ({
  getQueueTranslations: jest.fn(),
  getOrgTranslations: jest.fn(),
}));

const api = () => jest.requireMock('@/lib/api/translations');

function bundle(
  translations: { locale: string; name: string | null; description: string | null }[],
) {
  return {
    defaultLocale: 'hy',
    canonical: { locale: 'hy', name: 'Հերթի անունը', description: null },
    translations,
  };
}

/**
 * Regression: owner pages used to render the raw canonical column, so an
 * English page showed the name in the language it was created in. The title
 * must render the page language, falling back to the source text.
 */
describe('useLocalizedEntityName', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the source name until the translation loads, then the page-language name', async () => {
    let resolve!: (value: unknown) => void;
    api().getQueueTranslations.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { result } = await renderHook(() =>
      useLocalizedEntityName('queue', 'q1', 'Հերթի անունը'),
    );
    expect(result.current).toBe('Հերթի անունը');

    resolve(bundle([{ locale: 'en', name: 'The name of the queue', description: null }]));
    await waitFor(() => expect(result.current).toBe('The name of the queue'));
  });

  it('resolves the org name for the page language too', async () => {
    api().getOrgTranslations.mockResolvedValue(
      bundle([{ locale: 'en', name: 'Sunrise Cafe', description: null }]),
    );
    const { result } = await renderHook(() => useLocalizedEntityName('org', 'o1', 'Անուն'));
    await waitFor(() => expect(result.current).toBe('Sunrise Cafe'));
  });

  it('falls back to the source name when the page language has no translation', async () => {
    api().getQueueTranslations.mockResolvedValue(bundle([]));
    const { result } = await renderHook(() =>
      useLocalizedEntityName('queue', 'q2', 'Հերթի անունը'),
    );
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalledWith('q2'));
    expect(result.current).toBe('Հերթի անունը');
  });

  it('keeps the source name when the lookup fails', async () => {
    api().getQueueTranslations.mockRejectedValue(new Error('offline'));
    const { result } = await renderHook(() => useLocalizedEntityName('queue', 'q3', 'Source'));
    await waitFor(() => expect(api().getQueueTranslations).toHaveBeenCalledWith('q3'));
    expect(result.current).toBe('Source');
  });
});
