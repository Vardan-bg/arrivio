import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AdminLanguageFix } from '@/components/admin-language-fix';
import { getLanguageResourceData, saveLanguageEntry } from '@/lib/api/seo-admin';
import en from '@/i18n/locales/en.json';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o: Record<string, unknown> = {}) => {
      const dict = jest.requireActual('@/i18n/locales/en.json');
      return String(key.split('.').reduce((n: any, k) => n?.[k], dict) ?? key).replace(
        /\{\{(\w+)\}\}/g,
        (_, k) => String(o[k] ?? ''),
      );
    },
  }),
}));
jest.mock('@/lib/api/seo-admin', () => ({
  getLanguageResourceData: jest.fn(),
  saveLanguageEntry: jest.fn(),
}));

const saveTitle = en.admin.languageFixSave;
const placeholder = en.admin.languageFixValuePlaceholder;

describe('AdminLanguageFix', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(saveLanguageEntry).mockResolvedValue({ ok: true, translated: 1, total: 3 });
  });

  it('lists the strings missing from the draft (everything when no draft)', async () => {
    jest.mocked(getLanguageResourceData).mockRejectedValue(new Error('no draft'));
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(await screen.findByLabelText('common.save')).toBeTruthy();
    expect(screen.getByLabelText('common.loading')).toBeTruthy();
    // legal.* is never machine-translated and must not appear.
    expect(screen.queryByText(/legal\./)).toBeNull();
  });

  it('lists only the keys absent from an existing draft', async () => {
    jest
      .mocked(getLanguageResourceData)
      .mockResolvedValue({ common: { save: 'Պահպանված' } } as never);
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    await screen.findByLabelText('common.loading');
    expect(screen.queryByLabelText('common.save')).toBeNull();
  });

  it('saving a fix removes the key from the missing list and notifies the parent', async () => {
    const onSaved = jest.fn();
    jest
      .mocked(getLanguageResourceData)
      .mockResolvedValue({ common: { save: 'Պահպանված' } } as never);
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );
    const row = await screen.findByLabelText('common.loading');
    await act(async () => {
      fireEvent.press(row);
    });
    const input = await screen.findByPlaceholderText(placeholder);
    await act(async () => {
      fireEvent.changeText(input, 'Բեռնում');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.loading', 'Բեռնում');
    });
    expect(onSaved).toHaveBeenCalled();
    // The fixed key leaves the missing list without a draft reload.
    expect(screen.queryByLabelText('common.loading')).toBeNull();
  });
});
