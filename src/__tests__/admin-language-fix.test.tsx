import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AdminLanguageFix } from '@/components/admin-language-fix';
import {
  deleteLanguageEntry,
  getLanguageResourceData,
  saveLanguageEntry,
} from '@/lib/api/seo-admin';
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
  deleteLanguageEntry: jest.fn(),
}));

const saveTitle = en.admin.languageFixSave;
const placeholder = en.admin.languageFixValuePlaceholder;

function payload(overrides: Partial<Awaited<ReturnType<typeof getLanguageResourceData>>> = {}) {
  return {
    data: {},
    missing: [] as { key: string; source: string }[],
    manual: [] as { key: string; value: string }[],
    translated: 0,
    total: 3,
    ...overrides,
  };
}

describe('AdminLanguageFix', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(saveLanguageEntry).mockResolvedValue({ ok: true, translated: 1, total: 3 });
    jest.mocked(deleteLanguageEntry).mockResolvedValue({ ok: true, translated: 0, total: 3 });
  });

  it('renders the backend-provided missing list', async () => {
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({
        missing: [
          { key: 'common.save', source: 'Save' },
          { key: 'common.loading', source: 'Loading' },
        ],
      }),
    );
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(await screen.findByLabelText('common.save')).toBeTruthy();
    expect(screen.getByLabelText('common.loading')).toBeTruthy();
    expect(screen.getByText(en.admin.languageFixRemaining.replace('{{count}}', '2'))).toBeTruthy();
  });

  it('saving a fix moves the key from missing to the saved section', async () => {
    const onSaved = jest.fn();
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({ missing: [{ key: 'common.loading', source: 'Loading' }] }),
    );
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
    // The fixed key leaves the missing list and shows in the saved section.
    expect(screen.queryByLabelText('common.loading')).toBeNull();
    expect(screen.getByText(/✓ common\.loading: Բեռնում/)).toBeTruthy();
  });

  it('deleting a saved fix removes it and refreshes the missing list', async () => {
    const onSaved = jest.fn();
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({ manual: [{ key: 'common.save', value: 'Պահպանված' }] }),
    );
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );
    const deleteButton = await screen.findByLabelText(
      en.admin.languageFixDelete.replace('{{key}}', 'common.save'),
    );
    await act(async () => {
      fireEvent.press(deleteButton);
    });
    await waitFor(() => {
      expect(deleteLanguageEntry).toHaveBeenCalledWith('hy', 'common.save');
    });
    // The dialog reloaded from the backend after the delete.
    expect(getLanguageResourceData).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalled();
  });

  it('editing a saved fix loads its value into the form', async () => {
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({ manual: [{ key: 'common.save', value: 'Պահպանված' }] }),
    );
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    const editButton = await screen.findByLabelText(
      en.admin.languageFixEdit.replace('{{key}}', 'common.save'),
    );
    await act(async () => {
      fireEvent.press(editButton);
    });
    const input = await screen.findByPlaceholderText(placeholder);
    expect(input.props.value).toBe('Պահպանված');
    await act(async () => {
      fireEvent.changeText(input, 'Պահել');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.save', 'Պահել');
    });
  });
});
