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
    manual: [] as { key: string; value: string; source: string }[],
    failed: [] as { key: string; issue: string; previous: string | null }[],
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
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.loading', 'Բեռնում', false);
    });
    expect(onSaved).toHaveBeenCalled();
    // The fixed key leaves the missing list and shows in the saved section.
    expect(screen.queryByLabelText('common.loading')).toBeNull();
    expect(screen.getByText(/✓ common\.loading: Բեռնում/)).toBeTruthy();
  });

  it('deleting a saved fix removes it and refreshes the missing list', async () => {
    const onSaved = jest.fn();
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({
        manual: [{ key: 'common.save', value: 'Պահպանված', source: 'Save' }],
      }),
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
      payload({
        manual: [{ key: 'common.save', value: 'Պահպանված', source: 'Save' }],
      }),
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
    // The English source stays visible while editing a saved fix.
    expect(screen.getByText('Save')).toBeTruthy();
    await act(async () => {
      fireEvent.changeText(input, 'Պահել');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.save', 'Պահել', false);
    });
  });

  it('shows rejected candidates pre-filled and moves them to saved on fix', async () => {
    const onSaved = jest.fn();
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({
        missing: [
          { key: 'common.open', source: 'Open' },
          { key: 'common.save', source: 'Save' },
        ],
        failed: [
          {
            key: 'common.open',
            issue: 'untranslated Latin words: web',
            previous: 'web բացել',
          },
        ],
      }),
    );
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );
    const row = await screen.findByLabelText('common.open');
    expect(screen.getByText(en.admin.languageFixFailedLabel)).toBeTruthy();
    await act(async () => {
      fireEvent.press(row);
    });
    const input = await screen.findByPlaceholderText(placeholder);
    // The rejected candidate is the starting value; the English source shows.
    expect(input.props.value).toBe('web բացել');
    expect(screen.getByText('Open')).toBeTruthy();
    await act(async () => {
      fireEvent.changeText(input, 'Բացել');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenCalledWith('hy', 'common.open', 'Բացել', false);
    });
    // The key leaves the rejected and missing lists and shows under saved.
    expect(screen.queryByLabelText('common.open')).toBeNull();
    expect(screen.getByText(/✓ common\.open: Բացել/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it('offers save-anyway when the backend flags an overridable guard warning', async () => {
    jest.mocked(getLanguageResourceData).mockResolvedValue(
      payload({ missing: [{ key: 'common.loading', source: 'Loading' }] }),
    );
    const overridable = Object.assign(new Error('invalid_translation'), {
      details: { issue: 'untranslated Latin words: zebra', overridable: true },
    });
    jest
      .mocked(saveLanguageEntry)
      .mockRejectedValueOnce(overridable)
      .mockResolvedValueOnce({ ok: true, translated: 1, total: 3 });
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    const row = await screen.findByLabelText('common.loading');
    await act(async () => {
      fireEvent.press(row);
    });
    const input = await screen.findByPlaceholderText(placeholder);
    await act(async () => {
      fireEvent.changeText(input, 'zebra Բեռնում');
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: saveTitle }));
    });
    // The warning shows with the override action; nothing is saved yet.
    expect(await screen.findByText('untranslated Latin words: zebra')).toBeTruthy();
    expect(saveLanguageEntry).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: en.admin.languageFixSaveAnyway }));
    });
    await waitFor(() => {
      expect(saveLanguageEntry).toHaveBeenLastCalledWith(
        'hy',
        'common.loading',
        'zebra Բեռնում',
        true,
      );
    });
    expect(screen.getByText(/✓ common\.loading: zebra Բեռնում/)).toBeTruthy();
  });

  it('closes via the localized close button', async () => {
    const onClose = jest.fn();
    jest.mocked(getLanguageResourceData).mockResolvedValue(payload());
    await render(
      <AdminLanguageFix
        target={{ code: 'hy', name: 'Armenian' }}
        onClose={onClose}
        onSaved={() => {}}
      />,
    );
    const close = await screen.findByRole('button', { name: en.common.close });
    await act(async () => {
      fireEvent.press(close);
    });
    expect(onClose).toHaveBeenCalled();
  });
});
